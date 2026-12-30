// The crossing from the game API's axes into Godot's, as handedness.js crosses a place (x mirrored): places, the basis
// that crosses vertices on the GPU and a camera's view set on a Camera3D
#nullable enable
using System;
using Godot;

namespace Aya
{
    public static class GodotCamera
    {
        public static Vector3 Crossed(Vec3 v) => new((float)-v.X, (float)v.Y, (float)v.Z);

        // the crossing as a basis, for vertices crossed on the GPU (draw.gdshader). A mesh's triangles keep their order: the
        // mirror turns them and Godot's front faces wind the other way.
        public static Basis Crossing => new(Crossed(new Vec3(1, 0, 0)), Crossed(new Vec3(0, 1, 0)), Crossed(new Vec3(0, 0, 1)));

        // fov: radians across the view's height
        public static void Place(Camera3D camera, Vec3 eye, Vec3 target, double fov)
        {
            camera.GlobalPosition = Crossed(eye);
            if (!camera.GlobalPosition.IsEqualApprox(Crossed(target))) camera.LookAt(Crossed(target), Vector3.Up);
            camera.Fov = (float)(fov * 180 / Math.PI);
        }
    }
}
