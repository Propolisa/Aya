// The pose output: a Frame's bone turns written to a model glTFast made. The runtime's local turns are in glTF bone space
// ([x, y, z, w] four to a bone) and the hips' place in its parent's; glTFast mirrors a glTF's x, so each is mirrored
// as it mirrors a node's. Bones are found by name once.
#nullable enable
using System.Linq;
using UnityEngine;

namespace Aya
{
    public sealed class UnityPose
    {
        readonly Transform?[] bones;
        readonly Transform? hips;

        // placed, places: the bones that sit elsewhere than the model's file has them, and where, three numbers each
        public UnityPose(Transform model, string[] names, string hipsName, string[] placed, System.ReadOnlySpan<float> places)
        {
            var byName = model.GetComponentsInChildren<Transform>(true).GroupBy((t) => t.name).ToDictionary((g) => g.Key, (g) => g.First());
            Transform? Find(string name) => byName.TryGetValue(name, out var t) ? t : byName.TryGetValue(name.Replace(':', '_').Replace('/', '_'), out t) ? t : null;
            bones = names.Select(Find).ToArray();
            hips = Find(hipsName);
            for (var i = 0; i < placed.Length; i++)
                if (Find(placed[i]) is Transform bone) bone.localPosition = new Vector3(-places[3 * i], places[3 * i + 1], places[3 * i + 2]);
        }

        // turns: four numbers a bone in the order of names; hipsAt: the hips' place in their parent's space
        public void Write(double[] turns, Vec3 hipsAt)
        {
            for (var i = 0; i < bones.Length; i++)
            {
                var k = 4 * i;
                if (bones[i] is Transform bone) bone.localRotation = new Quaternion((float)turns[k], (float)-turns[k + 1], (float)-turns[k + 2], (float)turns[k + 3]);
            }
            Place(hipsAt);
        }

        // (a Played's own floats, as the runtime keeps them: nothing copied)
        public void Write(System.ReadOnlySpan<float> turns, Vec3 hipsAt)
        {
            for (var i = 0; i < bones.Length; i++)
                if (bones[i] is Transform bone) bone.localRotation = new Quaternion(turns[4 * i], -turns[4 * i + 1], -turns[4 * i + 2], turns[4 * i + 3]);
            Place(hipsAt);
        }

        void Place(Vec3 hipsAt)
        {
            if (hips != null) hips.localPosition = new Vector3((float)-hipsAt.X, (float)hipsAt.Y, (float)hipsAt.Z);
        }
    }

    // Camera placement: the runtime's view (an eye looking at a target, in the engine's axes, Unity's) set on a Camera
    public static class UnityCamera
    {
        // fov: radians across the view's height
        public static void Place(Camera camera, Vec3 eye, Vec3 target, double fov)
        {
            var at = new Vector3((float)eye.X, (float)eye.Y, (float)eye.Z);
            var to = new Vector3((float)target.X, (float)target.Y, (float)target.Z);
            camera.transform.position = at;
            if (to != at) camera.transform.rotation = Quaternion.LookRotation(to - at, Vector3.up);
            camera.fieldOfView = (float)(fov * 180 / System.Math.PI);
        }
    }
}
