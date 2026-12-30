// The World's scene queries made natively (native/, the aya_world GDExtension): one batched call with plain records.
// Absent when the library is missing or Godot has not loaded it, which it reports as an error, and GodotWorld then makes them
// in C#; AYA_NATIVE=0 leaves them off on purpose.
#nullable enable
using System;
using System.Linq;
using System.Runtime.InteropServices;
using Godot;

namespace Aya
{
    public static unsafe class NativeQueries
    {
        public enum Kind { Column, Ray, Point, Sphere, Down }

        [Flags]
        public enum Flag { Box = 1, Ground = 2, Tagged = 4, Hit = 8 }

        [StructLayout(LayoutKind.Sequential)]
        public struct Query()
        {
            public Kind Kind;
            public int Max, Areas, Front;
            public uint Mask = uint.MaxValue;
            public Vector3 A, B;
            public float R;
            public ulong Only;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct Met
        {
            public ulong Id;
            public Flag Flags;
            public Vector3 At, Normal;
            public fixed float Global[12];
            public fixed float Owner[12];
            public Vector3 Size;
        }

        static readonly delegate* unmanaged<ulong, Query*, int, Met*, int*, int> query = Load();

        public static bool Ready => query != null;

        // the library Godot loaded: from the addon's folder in a project, beside the game in an export
        static delegate* unmanaged<ulong, Query*, int, Met*, int*, int> Load()
        {
            if (System.Environment.GetEnvironmentVariable("AYA_NATIVE") == "0") return null;
            // (an export ships the release library alone, which its debug builds load too)
            string FileOf(string target) => OperatingSystem.IsWindows() ? $"aya_world.windows.{target}.x86_64.dll" : OperatingSystem.IsMacOS()
                ? $"libaya_world.macos.{target}.framework/libaya_world.macos.{target}" : $"libaya_world.linux.{target}.x86_64.so";
            nint lib = 0;
            var file = new[] { OS.HasFeature("template_release") ? "template_release" : "template_debug", "template_release" }.Select(FileOf)
                .FirstOrDefault((f) => NativeLibrary.TryLoad(ProjectSettings.GlobalizePath($"res://addons/aya/bin/{f}"), out lib) || NativeLibrary.TryLoad(f, out lib));
            if (file == null) return Absent($"no {FileOf("template_release")}");
            if (!NativeLibrary.TryGetExport(lib, "aya_world_ready", out var ready) || ((delegate* unmanaged<int>)ready)() == 0) return Absent($"{file} is not loaded by Godot (aya_world.gdextension)");
            return NativeLibrary.TryGetExport(lib, "aya_world_query", out var run) ? (delegate* unmanaged<ulong, Query*, int, Met*, int*, int>)run : Absent($"{file} has no aya_world_query");
        }

        static delegate* unmanaged<ulong, Query*, int, Met*, int*, int> Absent(string why)
        {
            GD.PushError($"Aya: the World's scene queries run in C#, slower: {why}");
            return null;
        }

        // one query's records, into `found`; how many
        public static int Ask(ulong space, in Query q, Span<Met> found)
        {
            var asked = q with { Max = Math.Min(q.Max, found.Length) };
            int count;
            fixed (Met* to = found) return query(space, &asked, 1, to, &count) < 0 ? 0 : count;
        }

        public static Transform3D TransformOf(float* m) => new(new Basis { Row0 = new(m[0], m[1], m[2]), Row1 = new(m[3], m[4], m[5]), Row2 = new(m[6], m[7], m[8]) }, new(m[9], m[10], m[11]));
    }
}
