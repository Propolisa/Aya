"""GEM-X Body Motion for the capture backend (backend/gemx.mjs): frames in, every tracked person's body out, in order.

Run in a GEM-X environment: python runner.py <GEM-X checkout>. On stdin each frame is a 4-byte little-endian length,
then a frame as Aya packs it (src/mocap/backend.js packFrame); on stdout one JSON line answers each, after a first line
saying it is ready. Each camera keeps its people's tracks and their last WINDOW frames, so a person's pose is read over
time (causally: from the frames so far) and in the world as the camera turns.
"""
import io, json, struct, sys
from pathlib import Path

import cv2, numpy as np, torch
import onnxruntime  # noqa: F401 (after torch, so it finds torch's CUDA)

GEMX = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(GEMX))
from gem.common.detectors import YOLOXONNX
from gem.common.detectors.bytetrack import ByteTracker
from gem.common.geometry.rotations import matrix_to_rotation_6d
from gem.common.pose2d import load_native77_detector
from gem.common.pose2d.native77 import crop_native77_inputs, decode_native77_heatmaps, flip_native77_heatmaps
from gem.inference.body_video import body_release, load_body_video_config, motion_intrinsics
from gem.inference.camera_motion import rotation_from_homography
from gem.inference.motion import load_predictor, run_motion
from gem.motion.geometry import MotionGeometry
from gem.pose.api import load_pose_checkpoint
from gem.pose.data.crop import prepare_pose_batch

# (frames of a person read together, as the model was trained; frames a track may miss before it starts again)
WINDOW, GAP, SURE = 120, 90, 0.3
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
config = load_body_video_config(GEMX / "docs/configs/body_video_native77.yaml")
detector_options = {**config["detector"], "device": DEVICE, "score_thr": SURE}
detector = YOLOXONNX(detector_options.pop("checkpoint"), **detector_options)
observations = config["observations"]
# (weights kept in bf16, as they run: both fit beside a browser on a 12 GB GPU)
keypoints_model = load_native77_detector(observations["checkpoint"], release_id=observations["release_id"], device=DEVICE).to(torch.bfloat16)
pose = load_pose_checkpoint(config["pose"]["checkpoint"], body_release(config), device=DEVICE).to(torch.bfloat16)
predictor = load_predictor(config["motion"]["checkpoint"], config["motion"], stats_path=config["motion"].get("stats"), device=DEVICE)
geometry = MotionGeometry(GEMX / "assets/soma", device=DEVICE, chunk_size=256)
spec = config["motion"]["condition_spec"]
sift, matcher = cv2.SIFT_create(), cv2.FlannBasedMatcher(dict(algorithm=1, trees=5), dict(checks=50))


def say(message):
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


def read_exactly(n):
    data = sys.stdin.buffer.read(n)
    if len(data) < n:
        sys.exit(0)
    return data


def frame_in():
    """The next frame: its header and RGB pixels."""
    data = read_exactly(struct.unpack("<I", read_exactly(4))[0])
    n = struct.unpack("<I", data[:4])[0]
    header, picture = json.loads(data[4:4 + n]), data[4 + n:]
    width, height = header["size"]
    if header.get("format") == "rgba":
        return header, np.frombuffer(picture, np.uint8).reshape(height, width, 4)[..., :3].copy()
    return header, cv2.cvtColor(cv2.imdecode(np.frombuffer(picture, np.uint8), cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB)


@torch.inference_mode()
def observed(frames, crops, K):
    """Each crop's 77 points (with its mirror, as trained) and pose features, in bf16: as exact as fp32 here, 3.5x faster."""
    with torch.autocast(DEVICE, dtype=torch.bfloat16):
        x = crop_native77_inputs(frames, crops).to(DEVICE)
        o, f = keypoints_model.model(torch.cat((x, x.flip(-1)))).chunk(2)
        points = decode_native77_heatmaps(((o + flip_native77_heatmaps(f)) * 0.5).float(), crops)
        tokens = pose.encode(prepare_pose_batch(frames, crops, K, device=DEVICE, crop_convention="motion_training")).pose_tokens.float().cpu()
    return points, tokens


def square(box, enlarge=1.2):
    x0, y0, x1, y1 = box
    return [(x0 + x1) / 2, (y0 + y1) / 2, max(x1 - x0, y1 - y0) * enlarge]


class Camera:
    """One camera's tracker, turn and people."""

    def __init__(self, width, height):
        self.size, self.K = (width, height), motion_intrinsics(width, height)
        self.tracker, self.people, self.frame = ByteTracker(high_thr=SURE, match_thr=0.1, max_lost=GAP), {}, 0
        self.R, self.turn, self.background = np.eye(3), np.eye(3), None

    def turned(self, rgb, boxes):
        """The camera's turn since the last frame, from the background's features with every person masked."""
        scale = 960 / max(self.size)
        grey = cv2.resize(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY), None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        mask = np.full(grey.shape, 255, np.uint8)
        for x0, y0, x1, y1 in boxes * scale:
            pad_x, pad_y = (x1 - x0) * 0.05, (y1 - y0) * 0.05
            cv2.rectangle(mask, (int(x0 - pad_x), int(y0 - pad_y)), (int(x1 + pad_x), int(y1 + pad_y)), 0, -1)
        seen = sift.detectAndCompute(grey, mask)
        previous, self.background = self.background, seen if seen[1] is not None and len(seen[0]) >= 8 else self.background
        if previous is None or self.background is not seen:
            return
        good = [a for pair in matcher.knnMatch(previous[1], seen[1], k=2) if len(pair) == 2 for a, b in [pair] if a.distance < 0.7 * b.distance]
        if len(good) < 8:
            return
        H, inliers = cv2.findHomography(np.float32([previous[0][m.queryIdx].pt for m in good]), np.float32([seen[0][m.trainIdx].pt for m in good]), cv2.RANSAC, 2.0)
        if H is not None and inliers.sum() >= 8:
            K = self.K.numpy().astype(np.float64).copy()
            K[:2] *= scale
            self.turn = rotation_from_homography(H, K)
            self.R = self.turn @ self.R

    def read(self, rgb):
        boxes, scores = detector.detect(rgb[..., ::-1].copy())
        boxes, scores = np.asarray(boxes, np.float32).reshape(-1, 4), np.asarray(scores, np.float32)
        ok = (boxes[:, 2:] >= boxes[:, :2]).all(-1)
        tracked = self.tracker.update(boxes[ok], scores[ok])
        self.turned(rgb, np.asarray([b for b, _, _ in tracked]).reshape(-1, 4))
        angvel = matrix_to_rotation_6d(torch.as_tensor(self.turn, dtype=torch.float32))
        for tid in [t for t, p in self.people.items() if self.frame - p["last"] > GAP]:
            del self.people[tid]
        if not tracked:
            self.frame += 1
            return []
        crops = torch.tensor([square(b) for b, _, _ in tracked], dtype=torch.float32)
        kp2d, tokens = observed([rgb] * len(tracked), crops, self.K)
        reads = []
        for k, (box, tid, score) in enumerate(tracked):
            person = self.people.setdefault(tid, {"rows": []})
            person["last"] = self.frame
            # (a frame's turn is the step to the next, so the turn into this frame is its previous frame's; the newest repeats it)
            if person["rows"]:
                person["rows"][-1][3] = angvel
            person["rows"] = (person["rows"] + [[tokens[k], kp2d[k], crops[k], angvel]])[-WINDOW:]
            reads.append(self.newest(person["rows"]))
        self.frame += 1
        # (every person's pose in the camera and in the world, posed in one call)
        params = {key: torch.cat([r[0][key] for r in reads] + [r[1][key] for r in reads], 1) for key in reads[0][0]}
        joints = torch.cat([c["joints"][0] for _, c in geometry.iter_chunks(params)]).numpy()
        n = len(reads)
        return [self.actor(tid, box, score, joints[k], joints[n + k], kp2d[k, :, 2].numpy(), len(self.people[tid]["rows"]))
                for k, (box, tid, score) in enumerate(tracked)]

    def newest(self, rows):
        """A person's newest pose in the camera and in the world, read over their window, as one frame of SOMA parameters."""
        tokens, kp2d, crops, angvel = (torch.stack(c).unsqueeze(0) for c in zip(*rows))
        n = tokens.shape[1]
        result = run_motion(predictor, {
            "condition_spec": spec, "length": torch.tensor([n]), "f_imgseq": tokens, "kp2d_native77": kp2d, "bbx_xys": crops,
            "K_fullimg": self.K.expand(n, 3, 3).unsqueeze(0).clone(), "cam_angvel": angvel,
            "frame_times": (torch.arange(n, dtype=torch.float64) / 30).unsqueeze(0), "sampling_fps": 30.0,
        }, device=DEVICE)
        last = lambda params: {k: v[:, -1:] if v.ndim > 2 else v[:, None] for k, v in params.items()}
        return last(result["pred_soma_params_incam"]), last(result["pred_soma_params_global"])

    def actor(self, tid, box, score, joints, world, seen, n):
        K, (width, height) = self.K.numpy(), self.size
        image = np.stack([(K[0, 0] * joints[:, 0] / joints[:, 2] + K[0, 2]) / width, (K[1, 1] * joints[:, 1] / joints[:, 2] + K[1, 2]) / height], 1)
        return {
            "id": int(tid), "score": float(score), "box": [float(box[0]) / width, float(box[1]) / height, float(box[2] - box[0]) / width, float(box[3] - box[1]) / height],
            "body": {"layout": "soma77", "camera": joints.round(4).tolist(), "world": world.round(4).tolist(), "image": image.round(5).tolist(), "seen": seen.round(3).tolist(), "frames": n},
        }


cameras = {}
say({"ready": True, "renderer": torch.cuda.get_device_name() if DEVICE == "cuda" else "CPU", "delegate": "GPU" if DEVICE == "cuda" else "CPU"})
while True:
    header, rgb = frame_in()
    cam = cameras.get(header.get("cam"))
    if cam is None or cam.size != tuple(header["size"]):
        cam = cameras[header.get("cam")] = Camera(*header["size"])
    actors = cam.read(rgb)
    say({"actors": actors, "size": header["size"]})
