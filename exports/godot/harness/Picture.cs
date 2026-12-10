// A GLB scene drawn once and saved, for a picture beside Babylon's: Godot lays it as the World reads it (Level.Gltf),
// each mesh coloured by its tags as exports/scenes/picture.mjs colours Babylon's, or with --shaded in its look (Look.Apply),
// and looks from a camera given in Godot's axes. Run: godot --path exports/godot res://harness/picture.tscn -- --glb=<file>
// --out=<png> --from=x,y,z --to=x,y,z [--sun=x,y,z (its direction) | --shaded]
using System.Linq;
using Godot;

namespace Aya.Harness
{
    public partial class Picture : Node3D
    {
        // (the vertical field of view, degrees, and the frames drawn before the picture is taken)
        const float Fov = 50;
        const int Settle = 4;
        int frames;
        string? output;

        public override void _Ready()
        {
            var args = OS.GetCmdlineUserArgs().Select((a) => a.Split('=', 2)).Where((a) => a.Length == 2).ToDictionary((a) => a[0], (a) => a[1]);
            Vector3 V(string s) { var v = s.Split(',').Select(float.Parse).ToArray(); return new(v[0], v[1], v[2]); }
            output = args["--out"];
            var scene = Level.Gltf(this, args["--glb"]);
            var camera = new Camera3D { Fov = Fov, Far = 500 };
            AddChild(camera);
            camera.LookAtFromPosition(V(args["--from"]), V(args["--to"]));
            if (OS.GetCmdlineUserArgs().Contains("--shaded"))
            {
                Look.Apply(scene, args["--glb"]);
                return;
            }
            // (a zone is not drawn, as the app lays it)
            foreach (var mesh in scene.FindChildren("*", nameof(MeshInstance3D), owned: false).Cast<MeshInstance3D>())
            {
                mesh.MaterialOverride = new StandardMaterial3D { AlbedoColor = ColourOf(GodotWorld.TagsOf(mesh)) };
                mesh.Visible = !GodotWorld.TagsOf(mesh).Contains("zone");
            }
            var sun = new DirectionalLight3D { LightEnergy = 1.1f };
            AddChild(sun);
            sun.LookAtFromPosition(Vector3.Zero, V(args["--sun"]));
            AddChild(new WorldEnvironment { Environment = new Godot.Environment { BackgroundMode = Godot.Environment.BGMode.Color, BackgroundColor = new Color(0.16f, 0.16f, 0.16f), AmbientLightSource = Godot.Environment.AmbientSource.Color, AmbientLightColor = Colors.White, AmbientLightEnergy = 0.45f } });
        }

        // (as picture.mjs colours them: the ground green, a tagged solid orange, any other grey)
        static Color ColourOf(string[] tags) => tags.Contains("ground") ? new Color(0.36f, 0.55f, 0.3f) : tags.Length > 0 ? new Color(0.85f, 0.55f, 0.25f) : new Color(0.62f, 0.6f, 0.56f);

        public override void _Process(double delta)
        {
            if (++frames < Settle) return;
            GetViewport().GetTexture().GetImage().SavePng(output);
            GetTree().Quit();
        }
    }
}
