// The Unity game a Ready to play export writes: a project that plays the first Character on a lit ground with the
// keyboard and mouse or a pad, posed on its model with its Body's cloth and followed by its camera, as Playtest.cs plays
// a level. Its one scene is empty: what it plays is made as play starts, and the model is read by glTFast at run time.

export const UNITY_VERSION = '6000.7.0f1';
const SCENE = 'a7e0c1d2b3f4456789aa0123456789ab';
const YAML = '%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n';

// its files by path below the game's project, for the export's Characters by id: it plays the first, drawn as the glTF
// named `model` beside its package
export function unityGame(s, project, [id], model) {
  const served = `${s.packages}/${id}`.replace(/^Assets\/StreamingAssets\//, '');
  return {
    'Packages/manifest.json': `${JSON.stringify({ dependencies: { 'com.unity.cloud.gltfast': '6.21.0', 'com.unity.inputsystem': '6.7.0', 'com.unity.burst': '1.8.30', 'com.unity.collections': '2.6.8',
      'com.unity.modules.imageconversion': '1.0.0', 'com.unity.modules.physics': '1.0.0', 'com.unity.modules.animation': '1.0.0', 'com.unity.modules.jsonserialize': '1.0.0', 'com.unity.modules.unitywebrequest': '1.0.0' } }, null, 2)}\n`,
    'ProjectSettings/ProjectVersion.txt': `m_EditorVersion: ${UNITY_VERSION}\n`,
    'ProjectSettings/EditorBuildSettings.asset': `${YAML}--- !u!1045 &1\nEditorBuildSettings:\n  m_ObjectHideFlags: 0\n  serializedVersion: 2\n  m_Scenes:\n  - enabled: 1\n    path: Assets/Game.unity\n    guid: ${SCENE}\n  m_configObjects: {}\n`,
    'Assets/Game.unity': YAML,
    'Assets/Game.unity.meta': `fileFormatVersion: 2\nguid: ${SCENE}\nDefaultImporter:\n  externalObjects: {}\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n`,
    'Assets/Game.cs': game(served, id, model),
    'Assets/Editor/Il2cpp.cs': IL2CPP,
  };
}

// (players built with IL2CPP, Unity's backend for shipped games, set once so a project's own choice later holds; play
// in the editor runs on Mono as ever)
const IL2CPP = `// Aya's export sets this game's players to build with IL2CPP once, when the project first opens.
using System.IO;
using UnityEditor;
using UnityEditor.Build;

[InitializeOnLoad]
static class Il2cpp
{
    const string Set = "ProjectSettings/AyaIl2cpp.txt";

    static Il2cpp()
    {
        if (File.Exists(Set)) return;
        PlayerSettings.SetScriptingBackend(NamedBuildTarget.Standalone, ScriptingImplementation.IL2CPP);
        AssetDatabase.SaveAssets();
        File.WriteAllText(Set, "IL2CPP set by Aya's export; delete this file to have it set again.\\n");
    }
}
`;

const game = (served, id, model) => `// A Unity game made by Aya's export, playing ${id} with the keyboard and mouse or a pad. Aya writes this file again on
// each Ready to play export: copy it to make the game your own. Run with --walk to walk it ahead by its Intent, as a
// game's AI would.
using System;
using System.IO;
using System.Linq;
using Aya;
using UnityEngine;

public static class Game
{
    const string Package = "${served}";

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static async void Play()
    {
        var root = new GameObject("Game").transform;
        BuildLevel(root);
        // (the model read as its glTF holds it, its Body's cloth drawn by the component)
        var (model, _, _) = await Level.Load(Path.Combine(Application.streamingAssetsPath, Package, "${model}"), root);
        var view = new GameObject("Camera").AddComponent<Camera>();
        (view.nearClipPlane, view.farClipPlane, view.clearFlags, view.backgroundColor) = (0.05f, 1000, CameraClearFlags.SolidColor, new Color(0.55f, 0.68f, 0.8f));
        var aya = root.gameObject.AddComponent<AyaCharacter>();
        (aya.package, aya.model, aya.view) = (Package, model.transform, view);
        if (Environment.GetCommandLineArgs().Contains("--walk")) (aya.playerControlled, aya.Intent.Velocity) = (false, (0, 1.4));
    }

    // a ground and a staircase of blocks, 0.4 m to 2 m, lit by the sun
    static void BuildLevel(Transform root)
    {
        Box(root, "ground", new Vector3(0, -0.5f, 0), new Vector3(200, 1, 200), new Color(0.36f, 0.45f, 0.32f), true);
        for (var i = 0; i < 5; i++)
        {
            var height = 0.4f * (i + 1);
            Box(root, $"block {height:0.0}", new Vector3(-(6 + i * 1.4f), height / 2, 4), new Vector3(1.4f, height, 3), new Color(0.72f, 0.7f, 0.66f), false);
        }
        var sun = new GameObject("Sun").AddComponent<Light>();
        (sun.type, sun.shadows, sun.transform.rotation) = (LightType.Directional, LightShadows.Soft, Quaternion.Euler(57, -39, 0));
        RenderSettings.ambientLight = new Color(0.45f, 0.5f, 0.6f);
    }

    static void Box(Transform root, string name, Vector3 at, Vector3 size, Color colour, bool ground)
    {
        var box = GameObject.CreatePrimitive(PrimitiveType.Cube);
        (box.name, box.transform.position, box.transform.localScale) = (name, at, size);
        box.transform.SetParent(root, true);
        box.GetComponent<Renderer>().material.color = colour;
        var mark = box.AddComponent<Marked>();
        (mark.Tags, mark.Called, mark.Solid) = (ground ? new[] { "ground" } : new string[0], name, true);
        if (ground) box.layer = UnityWorld.GroundLayer;
    }
}
`;
