// The Godot game a Ready to play export writes: a C# project that plays the first Character on a lit ground with the
// keyboard and mouse or a pad, posed on its model with its Body's cloth and followed by its camera, as demo/Demo.cs plays
// Hello. The model is read at run time (GltfDocument), so it plays as the package's arrays hold it.

export const GODOT_SDK = 'Godot.NET.Sdk/4.7.2';

// its files by path below the game's project, for the export's Characters by id: it plays the first, drawn as the glTF
// named `model` beside its package
export function godotGame(s, project, [id], model) {
  const name = project.replace(/[^\w]+/g, '_');
  return {
    'project.godot': `; ${project}: a Godot game made by Aya's export, playing ${id}
config_version=5

[application]
config/name="${project}"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.7", "C#")

[dotnet]
project/assembly_name="${name}"

[physics]
common/physics_ticks_per_second=60
`,
    [`${name}.csproj`]: `<Project Sdk="${GODOT_SDK}">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <EnableDynamicLoading>true</EnableDynamicLoading>
    <Nullable>enable</Nullable>
    <AllowUnsafeBlocks>true</AllowUnsafeBlocks>
    <Optimize>true</Optimize>
  </PropertyGroup>
</Project>
`,
    'main.tscn': `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://Game.cs" id="1"]

[node name="Game" type="Node3D"]
script = ExtResource("1")
`,
    'Game.cs': game(s, id, model),
  };
}

const game = (s, id, model) => `// A Godot game made by Aya's export, playing ${id} with the keyboard and mouse or a pad. Aya writes this file again on
// each Ready to play export: copy it to make the game your own. Run with -- --walk to walk it ahead by its Intent, as a
// game's AI would.
using System.Linq;
using Aya;
using Godot;

public partial class Game : Node3D
{
    const string Package = "res://${s.packages}/${id}/";

    public override void _Ready()
    {
        BuildLevel();
        // (the model read as its glTF holds it, its Body's cloth drawn by the component)
        var gltf = new GltfDocument();
        var state = new GltfState();
        gltf.AppendFromFile(ProjectSettings.GlobalizePath(Package + "${model}"), state);
        var model = (Node3D)gltf.GenerateScene(state);
        AddChild(model);
        var camera = new Camera3D { Current = true, Near = 0.05f, Far = 1000 };
        AddChild(camera);
        var aya = new AyaCharacter3D { Package = Package, Model = model, Camera = camera };
        if (OS.GetCmdlineUserArgs().Contains("--walk")) aya.PlayerControlled = false;
        AddChild(aya);
        if (!aya.PlayerControlled) aya.Intent.Velocity = (0, 1.4);
    }

    // a ground and a staircase of blocks, 0.4 m to 2 m, lit by the sun and the sky: where the other engines' games put
    // them, in Godot's axes (GodotCamera.Crossed)
    void BuildLevel()
    {
        var grass = new StandardMaterial3D { AlbedoColor = new Color(0.36f, 0.45f, 0.32f) };
        var stone = new StandardMaterial3D { AlbedoColor = new Color(0.72f, 0.7f, 0.66f) };
        Level.Box(this, "ground", new Vector3(0, -0.5f, 0), 0, new Vector3(200, 1, 200), ["ground"], grass);
        for (var i = 0; i < 5; i++)
        {
            var height = 0.4f * (i + 1);
            Level.Box(this, $"block {height:0.0}", GodotCamera.Crossed(new Vec3(-(6 + i * 1.4), height / 2, 4)), 0, new Vector3(1.4f, height, 3), [], stone);
        }
        AddChild(new DirectionalLight3D { RotationDegrees = new Vector3(-57, -141, 0), ShadowEnabled = true });
        var sky = new Godot.Environment { BackgroundMode = Godot.Environment.BGMode.Sky, Sky = new Sky { SkyMaterial = new ProceduralSkyMaterial() }, AmbientLightSource = Godot.Environment.AmbientSource.Sky };
        AddChild(new WorldEnvironment { Environment = sky });
    }
}
`;
