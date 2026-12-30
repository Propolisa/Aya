// An exported level's look (exports/scenes/<level>.look.json, written beside its GLB from the app's scene) in Godot: its
// sky, fog and sun with shadows, and each mesh in its material's look by name, shaded by look.gdshaderinc as the app
// shades it. A mesh whose material the look has none for is not drawn. The sun's direction is in canonical axes, Godot's.
#nullable enable
using System.Collections.Generic;
using System.Linq;
using Godot;
using Dict = Godot.Collections.Dictionary;

namespace Aya
{
    public static class Look
    {
        // the look beside `glb` applied to its scene (Level.Gltf's)
        public static void Apply(Node3D scene, string glb)
        {
            var look = Json.ParseString(FileAccess.GetFileAsString(System.IO.Path.ChangeExtension(glb, ".look.json"))).AsGodotDictionary();
            var materials = look["materials"].AsGodotDictionary();
            var fog = Dictionary(look, "fog");
            var made = new Dictionary<string, ShaderMaterial>();
            foreach (var mesh in scene.FindChildren("*", nameof(MeshInstance3D), owned: false).Cast<MeshInstance3D>())
            {
                var extras = mesh.HasMeta("extras") ? mesh.GetMeta("extras").AsGodotDictionary() : [];
                var solid = extras.TryGetValue("collider", out var c) && c.AsBool();
                mesh.SetInstanceShaderParameter("receives", solid);
                mesh.CastShadow = solid && !GodotWorld.TagsOf(mesh).Contains("ground") ? GeometryInstance3D.ShadowCastingSetting.On : GeometryInstance3D.ShadowCastingSetting.Off;
                for (var i = 0; i < mesh.Mesh.GetSurfaceCount(); i++)
                {
                    var name = mesh.Mesh.SurfaceGetMaterial(i)?.ResourceName ?? "";
                    if (!materials.ContainsKey(name)) mesh.Visible = false;
                    else mesh.SetSurfaceOverrideMaterial(i, made.TryGetValue(name, out var m) ? m : made[name] = Material(materials[name].AsGodotDictionary(), look));
                }
            }
            scene.AddChild(new WorldEnvironment
            {
                Environment = new Environment
                {
                    BackgroundMode = Environment.BGMode.Sky, Sky = Background(ColourOf(look["background"])), TonemapMode = Environment.ToneMapper.Linear, TonemapExposure = look["exposure"].AsSingle(),
                    // (for what the look does not shade, a character: the sky's light on an upright face, and exp2 fog as depth
                    // fog, 1 - exp(-(kd)^2) near the camera being (kd)^2; the look's materials fog themselves)
                    AmbientLightSource = Environment.AmbientSource.Color, AmbientLightColor = Colors.White, AmbientLightEnergy = look["ambient"].AsSingle() / 2,
                    FogEnabled = fog is not null, FogMode = Environment.FogModeEnum.Depth, FogDensity = 1, FogDepthBegin = 0, FogDepthEnd = 1 / (fog?["density"].AsSingle() ?? 1), FogDepthCurve = 2,
                    FogLightColor = fog is null ? Colors.Black : ColourOf(fog["colour"]), FogSkyAffect = 0, FogAerialPerspective = 0,
                },
            });
            if (Dictionary(look, "sun") is not { } sun) return;
            var shadows = Dictionary(look, "shadows");
            if (shadows is not null) RenderingServer.DirectionalShadowAtlasSetSize(2 * shadows["size"].AsInt32(), true);
            scene.AddChild(new DirectionalLight3D
            {
                Basis = Basis.LookingAt(VectorOf(sun["direction"])), LightColor = ColourOf(sun["colour"]), LightEnergy = sun["intensity"].AsSingle(), ShadowEnabled = shadows is not null,
                DirectionalShadowMode = shadows?["cascades"].AsInt32() <= 2 ? DirectionalLight3D.ShadowMode.Parallel2Splits : DirectionalLight3D.ShadowMode.Parallel4Splits,
                DirectionalShadowMaxDistance = shadows?["far"].AsSingle() ?? 100,
            });
        }

        // the background as a sky of one colour: a background colour came out at its linear value while Godot's fog was on
        static Sky Background(Color colour)
        {
            var material = new ShaderMaterial { Shader = new Shader { Code = "shader_type sky;\nuniform vec3 colour : source_color;\nvoid sky() { COLOR = colour; }\n" } };
            material.SetShaderParameter("colour", colour);
            return new Sky { SkyMaterial = material };
        }

        static readonly Dictionary<string, Shader> Shaders = [];

        // a material's look as a ShaderMaterial of look.gdshaderinc, lit by the look's sky, sun and fog
        static ShaderMaterial Material(Dict entry, Dict look)
        {
            bool Flag(string key) => entry.TryGetValue(key, out var v) && v.AsBool();
            Vector3 Colour(string key, float otherwise) => entry.TryGetValue(key, out var v) ? VectorOf(v) : Vector3.One * otherwise;
            var alpha = entry.TryGetValue("alpha", out var a) ? a.AsSingle() : 1;
            var modes = new[] { Flag("unlit") ? "unshaded" : "ambient_light_disabled", "fog_disabled", Flag("wireframe") ? "wireframe" : "", Flag("twoSided") ? "cull_disabled" : "" }.Where((m) => m != "");
            var code = $"shader_type spatial;\nrender_mode {string.Join(", ", modes)};\n{(Flag("unlit") ? "#define UNLIT\n" : "")}{(alpha < 1 ? "#define BLEND\n" : "")}#include \"res://addons/aya/look.gdshaderinc\"\n";
            var material = new ShaderMaterial { Shader = Shaders.TryGetValue(code, out var s) ? s : Shaders[code] = new Shader { Code = code } };
            var sun = Dictionary(look, "sun");
            var fog = Dictionary(look, "fog");
            var parameters = new (string, Variant)[]
            {
                ("colour", Colour("colour", 1)), ("specular_colour", Colour("specular", 1)), ("emissive", Colour("emissive", 0)), ("alpha", alpha),
                ("grid", Flag("grid")), ("vertex_colours", Flag("vertexColours")), ("ambient", look["ambient"]),
                ("sun", sun is null ? Vector3.Zero : VectorOf(sun["colour"]) * sun["intensity"].AsSingle()), ("sun_specular", sun?["intensity"] ?? 0),
                ("fog_density", fog?["density"] ?? 0), ("fog_colour", fog is null ? Vector3.Zero : VectorOf(fog["colour"])),
            };
            foreach (var (name, value) in parameters) material.SetShaderParameter(name, value);
            return material;
        }

        static Dict? Dictionary(Dict look, string key) => look[key].VariantType == Variant.Type.Nil ? null : look[key].AsGodotDictionary();

        // a colour or direction as the look writes it: [x, y, z], or one number for all three
        static Vector3 VectorOf(Variant v) => v.VariantType is Variant.Type.Float or Variant.Type.Int ? Vector3.One * v.AsSingle() : v.AsFloat32Array() is var a ? new(a[0], a[1], a[2]) : default;

        static Color ColourOf(Variant v) { var c = VectorOf(v); return new(c.X, c.Y, c.Z); }
    }
}
