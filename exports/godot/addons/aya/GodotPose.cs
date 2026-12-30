// The pose output: a Frame's bone turns written to a Skeleton3D. Godot's axes are the canonical ones, so the runtime's
// local turns (glTF bone space, [x, y, z, w] four to a bone) go to the bones as they are. Bone indices are found once.
#nullable enable
using Godot;

namespace Aya
{
    public sealed class GodotPose
    {
        readonly Skeleton3D skeleton;
        readonly int[] bones;
        readonly int hips;

        // placed, places: the bones that sit elsewhere than the model's file has them, and where, three numbers each
        public GodotPose(Skeleton3D skeleton, string[] names, string hipsName, string[] placed, System.ReadOnlySpan<float> places)
        {
            this.skeleton = skeleton;
            bones = System.Array.ConvertAll(names, Find);
            hips = Find(hipsName);
            for (var i = 0; i < placed.Length; i++)
                if (Find(placed[i]) is var bone and >= 0) skeleton.SetBonePosePosition(bone, new Vector3(places[3 * i], places[3 * i + 1], places[3 * i + 2]));
        }

        // (Godot's glTF import writes a bone's ':' and '/' as '_', so mixamorig:Hips is found as mixamorig_Hips)
        int Find(string name) => skeleton.FindBone(name) is var at and >= 0 ? at : skeleton.FindBone(name.Replace(':', '_').Replace('/', '_'));

        // turns: four numbers a bone in the order of names; hipsAt: the hips' place in their parent's space
        public void Write(System.ReadOnlySpan<double> turns, Vec3 hipsAt)
        {
            for (var i = 0; i < bones.Length; i++)
                if (bones[i] >= 0) skeleton.SetBonePoseRotation(bones[i], new Quaternion((float)turns[4 * i], (float)turns[4 * i + 1], (float)turns[4 * i + 2], (float)turns[4 * i + 3]));
            Place(hipsAt);
        }

        // (a Played's own floats, as the runtime keeps them: nothing copied)
        public void Write(System.ReadOnlySpan<float> turns, Vec3 hipsAt)
        {
            for (var i = 0; i < bones.Length; i++)
                if (bones[i] >= 0) skeleton.SetBonePoseRotation(bones[i], new Quaternion(turns[4 * i], turns[4 * i + 1], turns[4 * i + 2], turns[4 * i + 3]));
            Place(hipsAt);
        }

        void Place(Vec3 hipsAt)
        {
            if (hips >= 0) skeleton.SetBonePosePosition(hips, new Vector3((float)hipsAt.X, (float)hipsAt.Y, (float)hipsAt.Z));
        }
    }
}
