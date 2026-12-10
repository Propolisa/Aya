// Camera placement: the runtime's view (an eye looking at a target, in the game API's axes) set on a Camera3D, crossed
// to Godot's axes as handedness.js crosses a place (x mirrored)
using System;
using Godot;

namespace Aya
{
    public static class GodotCamera
    {
        public static Vector3 Crossed(Vec3 v) => new((float)-v.X, (float)v.Y, (float)v.Z);

        // fov: radians across the view's height
        public static void Place(Camera3D camera, Vec3 eye, Vec3 target, double fov)
        {
            camera.GlobalPosition = Crossed(eye);
            if (!camera.GlobalPosition.IsEqualApprox(Crossed(target))) camera.LookAt(Crossed(target), Vector3.Up);
            camera.Fov = (float)(fov * 180 / Math.PI);
        }
    }
}
