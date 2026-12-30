# Mocap: the Design

Motion capture from one camera or several, in the browser, with MediaPipe's Pose and Hand Landmarkers (Apache 2.0). Live, a
Mocap layer lays the camera's pose over the Character while the player drives it: wave and make an OK sign and the
Character's arm and fingers do the same as it walks. Recorded or read from a video, a take becomes a clip on the
corpus skeleton, judged by the clip checks in the Data workspace. The research behind the choices is in
`mocap-research.md`.

![The Mocap workspace live: the camera with its landmarks, the Character waving](media/mocap-live.png)

## Live

1. Open the Mocap workspace and press Camera. Pick the camera, its resolution and, under Engines, what reads each part
   of you (see Engines). The Hand and Face Landmarkers run beside the pose, each in a worker of its own, and the
   face plays live on the followed Character through its face cage, as the body does through a Mocap layer. The Face
   editor under the 3D Viewport shows that cage beside As Played, the face it plays.
2. Press Add Mocap Layer (the sidebar's Layer tab). The playing Character gets a Mocap layer from the Wave and Gestures preset: the arms by
   angles, the hands and fingers by positions. Body Match (in the header, and in the layer's panel) shows the body
   from the front, a slider per part from Animation through Your pose to Your touches; the part under the pointer lights up on the Character.
   Your pose copies each bone's direction and keeps the Character's proportions; Positions places a hand from the body
   part nearest it (chest, face, pelvis), scaled to the Character's shoulders, and lets the motion's covariance bend
   the joints between. A palm the camera sees on the chest or face, facing it, lands on the Character's; palms
   together stay together. The presets are
   Wave and Gestures, Full Body, Hands Only and Face. Root, under the parts, is Recorded (the Character walks where you walk,
   your place in the picture scaled by its legs over yours) or In Place; Full Body is Recorded. Weight, blend, smoothing
   (One Euro), Unseen Joints and Balance (yours, so your knees and feet lift freely, or the Character's) are in
   Properties.
3. Walk the Character as usual. The footer shows frames a second, inference and the time from the camera's frame to
   the pose laid on the Character, and "hand not seen" while the camera finds no hand.
4. The Eyes button gives the Character Procedural Eyes (Characters manual), which follow your tracked irises. An
   arrow from each of your irises in the view shows the way it has moved in its opening. The Character's two eyes turn
   together by the two arrows averaged.

## Several cameras

The Cameras tab of the Mocap sidebar (N) sets up more cameras: others on the computer, or phones. It takes four steps:

1. Cameras: tick the cameras to use beside the main one (the one picked in the header). Each shows in a thumbnail
   under the video with its body drawn, and says whether it sees you. Add Phone shows a QR code: scan it with a phone
   on the same network, and its camera joins the list. Prop the phone still.
2. Place them about 90° apart around where you stand, at chest height or higher, 2 to 4 m away, each seeing you
   from head to feet. For exact size, Print Floor Markers, each where two or more cameras see it. Higher cameras
   read sheets on the floor; chest-height ones read sheets taped upright facing them (a wall, a door, a chair back).
   Each camera lists the sheets it sees. With no one in view and sheets linking every camera, the prompt says the
   sheets place the cameras.
3. Check that every camera says it sees you. Brighter is better: a camera whose picture of you is dim or blurred is
   named, as dim light blurs every move.
4. Set Your Height, then Calibrate and follow the prompts, shown large over the video, for 20 s: stand still with your
   arms out at 5 spots, walking and turning a quarter between them. Your height sets the size of everything the cameras
   place, such as the floor and how far you move.

While you move, each camera runs at its highest mode and keeps 3 frames a second as crops round you, in memory only.
Afterwards the crops are read again with the heavy pose model, each averaged over the crop mirrored, shifted and
scaled, and the face read from a crop of the head; a progress bar shows it. The rig is then solved in a worker, so the
page never stalls. It is a bundle adjustment over each camera's place, turn, focal length, lens (radial distortion and
picture centre, held near none unless the views clearly ask) and clock: how much later the camera stamps its frames,
each camera's points read at that time from a short curve through its samples. Ankles, wrists, eyes, ears and the nose
count more than hips and shoulders, which lie somewhere inside you; moments you stood still count more; face mesh
points count where two cameras saw your face while you stood still. The scale comes from your height and the floor
from your ankles wherever a foot stood planted on it, unless marker sheets give them. It reports the error in pixels, how much of the time each
camera saw you, how late each is, and a hint when the fit is poor.

The prompts also show as large as fits on every phone or laptop sending a camera, so you read them on the one nearest
you. Show prompts on every camera device, in Cameras, turns that off.

### A camera moved

Calibrated cameras also map their surroundings: every few seconds each finds corners in its picture (FAST corners
with rotated BRIEF descriptors, as ORB), you masked out, and corners two cameras agree on, in descriptor and in where
they lie, become landmarks once they stay put over several looks. No shape of space is assumed, indoors or out;
anything that moves stops agreeing and is dropped. The landmarks are kept with the calibration. A camera that misses
them past what it did while still has moved, even facing little else, and one set aside is placed again from them
alone, with no one in view and no sheet, wherever it was put. A textured floor gives every camera landmarks in common.

Footage, room pictures and landmarks are personal data: see [Personal data](personal-data.md).

Once calibrated, Room, at the top right of the Mocap editor, shows the cameras, sheets and landmarks around your skeleton,
on the floor, in place of the camera's picture: drag to turn, wheel to zoom, double-click to go back. A camera set aside
after a move shows in amber.

Each calibrated camera keeps a small view of the room, you masked out, and compares it every second. With three or
more cameras each is also checked against the others on your joints; the one that disagrees most, past what the
cameras' own disagreement allows, has moved. That one is set aside after 2 s and the others carry on placing you.
A view too plain to tell a move by, such as a bare wall, relies on the joints alone.

Once still it is placed again afresh, wherever it was put: from each known marker sheet it sees (the sheet's
homography) and from your joints as two other cameras place them (the direct linear transform over the samples that
fit best), then fitted to all of them. It is kept once its place is surely known across the space you move in: its
uncertainty, through the fit, shows your joints no less surely than the cameras see them. With only one other camera
it is fitted to your joints as both see them (their epipolar geometry), which gives its turn and the way to the other
camera; its distance from it, which two cameras cannot tell, is kept as it was. A camera that shows the same room
starts from how far the room slid. Its device and the Mocap editor say which camera moved and what helps. One camera is
placed again at a time.

The moved camera's own device shows its picture with a faint copy of where it was over it, to line it up by. The Mocap
view's message offers Calibrate Again, and Leave Out to capture on without it until the cameras are calibrated again.
A covered or dark camera is one that cannot see for now, not one that moved.

Sheets are printed once and belong to no camera: put none or any of them anywhere. A sheet put down or moved after
calibrating is placed once two placed cameras see it, and from then on places any camera that moves.

### Floor marker sheets

Print Floor Markers opens a page to print: one marker a sheet at 16 cm, the sheet's number, and a ruler that measures
10 cm when printed at 100%. The paper is A4 or Letter by your region, switchable on the page, with up to 8 sheets, each
with its own marker (OpenCV's ArUco 4x4 codes, so other tools read them too). While calibrating, each camera's whole
picture is grabbed 5 times at its highest mode and looked over for sheets in a worker; a sheet's corners are the median
over the grabs. A sheet two or more cameras see joins the bundle adjustment as a square of known size, so it fixes the
size, and sheets that link every camera place the cameras without you. A sheet only one camera sees gives the size
from that camera's height above it. The floor is the floor sheet the most cameras see and every sheet level with it;
a sheet taped upright gives size and places but never the floor, which then comes from your feet. A sheet that moved between grabs or does not lie flat is left out and named,
a camera that sees no sheet while others do is named, and when the sheets and your height disagree by more than 8% the
hint asks you to check the ruler. The popover draws the rig from above with its cameras and sheets. Desk and laptop
cameras at chest height see the floor at a slant, too thin to read, so tape sheets upright facing them; a sheet needs
to look at least 18 px across.

The calibration is kept on this device, so it is done once while the cameras stay put. While cameras run together,
each is read by the engines picked (see Engines), and each other camera's body is read at the main camera's moment on
its own clock, between its samples on a curve through the four nearest, so a fast swing is not cut short. Live, the
other cameras answer later than the main one, so each is carried past its newest sample along that curve, trusted less
the further it reaches, to none at 150 ms: the body never waits for them. Cameras drift
by tens of ms over a session, so every 1.5 s each clock is fitted again over the last 5 s, to where its rays best meet
the main camera's, within 80 ms of the calibrated one; the clock follows the fit on a spring and never jumps.
Every joint two or more cameras see is triangulated, weighted by how sure each is, and a view that disagrees is left
out. A joint only one camera sees lies on that camera's ray, at the depth its own 3D body gives. With the floor found,
the body is turned level and a take's root is placed on the floor. The body then feeds the Mocap layer, takes and
recordings as one camera's does. Hands and the face still come from the main camera. The footer
lights a dot per camera while it sees you, with the calibration's error beside them. With one camera, or none
calibrated, nothing changes.

The resolution (the sidebar's Capture tab) defaults to Auto: the lowest mode that keeps the pose model's crop of you at least 256 px and,
with fingers on, each hand's at least 224 px, up to 1080 lines with several cameras too: there the face across a room
is found in nearly every frame at 1080 lines and missed in a quarter at 720, at the same frame rate. The footer shows
the crop sizes beside the frame rate.

A phone's stream stays private. The pairing code is random, works once, for one phone, for 5 minutes, and only over
HTTPS from addresses on your network; the dev server only passes the two pages' connection offers, small and few. The
video goes straight from the phone to this page over WebRTC, encrypted (DTLS-SRTP), on the network only (host
candidates, no STUN or TURN server), and Aya refuses a connection whose media is unencrypted or whose certificate does
not match the fingerprint it paired with. Frames are read in memory and never saved, unless you record a take. The phone
shows a red bar while it sends; Stop, locking it, closing either page or Disconnect here ends the stream and the
pairing.

## Engines

Engines, in the Capture tab of the Mocap sidebar, picks what reads your body, hands and face: a model of MediaPipe's or of RTMPose's.

- MediaPipe gives 3D from one camera. Its Pose model comes as lite (fastest), full and heavy (the most accurate). Its
  face mesh also gives the face's expression and your eyes, so it is the face's engine for the Character's face.
- RTMPose finds points in the picture only, so its models need two or more calibrated cameras to place them in 3D. A
  choice that needs more cameras than are calibrated shows greyed, with why, and MediaPipe runs until then. RTMPose
  runs live only on WebGPU; where the browser cannot give it, MediaPipe runs.
- With two or more calibrated cameras the body defaults to RTMPose m (17 points) on the other cameras. The main camera
  keeps MediaPipe's pose for the depth one camera gives.
- RTMPose's hand model reads each hand from a crop round its wrist; every camera reads the hands, and each finger point
  is placed from the cameras that agree on it. The other cameras need only points in the picture, so with RTMPose's
  body they read the hands with RTMPose too: one worker for all of them reads each camera's newest frame together,
  every crop cut on the GPU straight into the model, and the main camera's parts each run at their own pace.
  RTMPose's face models give the face's points for contacts, not its expression. Whole-body models (RTMW, DWPose) read
  the body, hands and face in one pass.

The face is read from a crop round your head, placed from the body, so a face across a room is still found.

Aya never ships a model. Each RTMPose model is fetched once from OpenMMLab when first picked, with its progress shown,
and kept in Aya's model cache; onnxruntime-web, which runs it on WebGPU (else on the CPU), loads only then. Each choice
links its licence. Every engine's keypoints are named once in `src/mocap/keypoints.js`, with the maps to the layouts
Aya reads.

### Accuracy on real video

Measured on CMU Panoptic's 171204_pose1, a person in its dome seen by HD cameras with its own calibration and 3D
truth. Three of its cameras, 72 degrees apart, were played to Aya as the camera and two phones on their true rig, each
lens undistorted and cropped to 1280 wide; each read is a 12 s take of a 5 s loop. mm off the truth for the body's ten
joints every camera sees (shoulders, elbows, wrists, hips, knees), about the hips' middle: MPJPE after one rotation
over the take, PA-MPJPE after each frame is aligned by rotation, scale and shift.

| Read | MPJPE | PA-MPJPE |
|---|---|---|
| Three cameras, Best | 35 | 27 |
| Three cameras, Live | 36 | 31 |
| One camera, MediaPipe Pose full | 92 | 79 |
| One camera, MediaPipe Pose heavy | 102 | 89 |
| One camera, MediaPipe Pose lite | 102 | 87 |

One camera is the mean over five cameras by three 150-frame segments, from the models' own 3D. Full beats heavy
there in 11 of the 15, though heavy is nearer on the rendered Sophie, so Best reads one camera with full.

Published multi-view methods trained on Panoptic do better there: MvP reports 15.8 mm MPJPE from five cameras
(github.com/sail-sg/mvp). This is not like for like. MvP trains on Panoptic, uses five cameras on its test sequences
(171204_pose1 is in its training split), and scores all 15 of its joints. Aya uses no Panoptic training and three
cameras.

## Gesture first

A gesture reads by what the hand touches: hands over the eyes, a finger on the lips, a hand to the ear, a salute, palms
together, hands on the hips. The Mocap layer finds targets on the person: the whole face mesh where the Face Landmarker
sees a face (else eyes, brows, cheeks, mouth and chin from the Pose Landmarker's face points), and the ears, back of the
head, chest, belly, shoulders, hips and the other hand. A hand is read against every target near it, its palm and its
index tip each, as a field: each target counts by how near it is, and the hand is drawn onto the body as it nears it,
not at all over 1.1 hand lengths away and fully under 0.3. There is no snap: the hold grows smoothly with nearness, and
the hand lands where the person's does relative to the face, not on a fixed point. The face's targets take the Hand
Landmarker's hand, as the Pose Landmarker's wrist is often far off near the face. The picture gives no depth, so the
hand's depth comes from the Pose Landmarker's wrist: a hand passing in front of the face is not read as on it.

On the Character the same targets come from its own skeleton: the head bone and the height to the top of its head for
the face (the face mesh set on its eyes), its joints and shoulder width for the body. A held hand keeps its offset from
each target along the Character's skin and its distance out of it, closing to just off the surface only within 0.3 hand
lengths, turned as the person's hand is, so the gesture reads the
same on any proportions; the retarget holds it on the model's own head and hands.

Body Match's slider for each part, from Your pose to Your touches, sets how strongly a hand is drawn onto what it
touches. A hand at Your touches holds its contacts fully; at Your pose its bones follow the camera as before. The arms, torso and head at
Your touches give way to the hands under the motion's prior; at Your pose they hold their own pose. While mocap runs
the footer lists the contacts
("right hand: mouth"); hover one to see its target ringed on the camera's picture and enlarged on the Character, where
each contact shows as a small labelled marker.

![A hand over the mouth held on the Character: the contact in the header, its target ringed on the camera and marked on the Character](media/mocap-gesture.png)

Unseen Joints says what a joint the camera loses does, blended by how sure the camera is of it: Infer (the most likely
place given the joints seen, from the motion's covariance), Runtime (back to the motion's pose) or Hold (where it was
last seen). Each finger bends at its three joints as the person's does, within a hand's range, so a fist closes; a
finger lost rests as the neutral hand has it. A thumb and index the camera sees touching are held
together on the Character's own hand (an OK sign, a pinch).

Your right hand always drives the Character's right hand. Mirror, in the Capture tab of the Mocap sidebar, only flips how the camera picture
is shown: on by default, as a mirror (a selfie view) shows you.

## Takes

- Record, in the Clip editor under the video, keeps the camera's video (MediaRecorder, H.264 in MP4 where the browser records
  it, else VP9 in WebM) and every sample solved while recording. With three cameras recording, H.264 keeps the main
  camera at 30 fps where VP9 dropped it to 22, in half the bytes.
- Open Video, or videos dropped on the Mocap editor, decodes each video frame by frame and reads it with the heavy model,
  every frame answered before the next. One take's cameras are read together, placed by the rig on this device.

A recording, a take read again and videos opened are one pipeline: each is Footage (a take's videos, the main camera's
first, with when each began), read, synced, placed by the rig, solved, judged and kept. A recording names any camera
picked but not recording, at Record and in the take; a camera that opens mid-take joins from then.

### Importing videos

Videos named as Aya names a take's videos are grouped into takes for you:

- `<take>.<ext>`: the main camera;
- `<take>-<n>.<ext>`: camera n beside it (1 to 99);
- `<take>_<camera>.<ext>`: a camera by the rig's label, id or index (0 the main one).

Others open the Import Videos dialog, grouped by when their files were made (within 30 s) and how long they run (within
2 s). Drag a video to another take, or below them all for a take of its own; Split Here and Merge Up split and join
takes. A take's order is its cameras', the main one first. Each video shows its first frame and length, and a take
whose videos run different lengths or name one camera twice is flagged. One setup reads every take in turn, as one
job; a camera whose start is unknown is put on the main camera's clock from what both see (within 3 s). A take of one
camera, or with no rig on this device, is read from its main camera alone; its other videos are kept, to read again
once the cameras are calibrated.

Each lands as one Clip, `mocap/<take>` in Global's Clips, a strip of the Clip shown at the playhead, holding the
body and the face as the camera saw them: every channel as captured (`raw`) and the compressed copy it plays and
edits (`data`), each Motion Quality made from the captured channels. It is saved as it is kept, as its video is, so a reload never loses it. The
Clip keeps the take's record (its videos and their project, when each began, the rig, the settings), so the take is
found and read again from any project, an example's included. Its body is solved onto the corpus skeleton at 30 frames a second, its root
placed from the picture (a 60 degree camera), and kept as a Take with its video in the project's `media/` folder, its
settings and its licence ("own capture" for the camera). It shows in the Data workspace as set `mocap`, with its
checks, foot slide, jitter and floating, and in the Library's Project Motions.

Keep Video, beside Record and on by default, keeps the video with each take; a take kept without it cannot be read
again. Re-read from Footage..., in the Clip menu of the Clip editor and of the Data workspace, reads a take again from its video
in place, so its Clip, strips and links stay: at Live (what it was recorded with), Balanced, Best, or Custom (the
engines and settings yours). Best reads one camera with MediaPipe Pose full, and several with RTMPose l beside
MediaPipe Pose full. Balanced and Best filter the joints and the root forward and backward over the take, so they
lag neither way: on Sophie and Adam seen by three cameras the root jitters 15 to 20% less and the feet slide 20% less,
just as near the truth. A take keeps what it was recorded with, so Live stays Live after other reads. A read decodes every frame of
every camera's video at once, however long each takes, so the same take read the same way gives the same Clip.
A take keeps the cameras' places as they changed while it recorded, a camera set aside after a move and placed again,
so a read places each frame with the cameras as they stood then. A read also looks for moves in the footage itself, two
pictures a second of each camera: it times a move to the picture it began at, rather than when live noticed it, and
places the camera again from every frame after it settled, so it finds moves live missed and places them more surely.
What it finds is kept with the take. A read also reads every frame live had to skip.
Reading the cameras at once took a three-camera take from 35 s to 29 s, as the GPU is then nearly full, so a video is
not also split into parts read at once. Its dialog shows the take's quality now and what will read each part; Esc stops a read
and leaves the take as it was. The redo panel then shows the quality before and after, and Ctrl Z takes it back.
OK closes the dialog and the read runs as a job in the status bar, its progress the mean of every camera's, with Cancel.
The Mocap workspace opens on the take's Clip and shows each camera's frames as they are read; a toast tells the quality
before and after. A video a phone kept turned is read upright, as it is shown.

A read keeps what it found beside the take's videos (`<take>.read.json`, about 2 MB for 45 s of three cameras): each
moment's points in each camera's picture and the body placed in the room. With a take's Clip shown and no camera on, the
Mocap editor reviews it: the main camera's video and each camera's beside it follow the Clip's playhead, seeked as it is
scrubbed and played along as it plays, each with its landmarks drawn over it, and Room shows the take's rig with the
body at that moment. A take read before keeps its footage without landmarks until it is read again.

While it records, Auto resolution holds each camera's size: a recorder's H.264 cannot follow a change of size, and
the rest of its video came out garbled.

![A recorded take in the Data workspace](media/mocap-take.png)
