// The playtest (Assets/Aya/Playtest.cs) in the editor's play mode or as a Windows player built with IL2CPP, compiled ahead
// of time as a game ships, so nothing compiles mid-play. exports/unity/play.mjs runs
// Unity -projectPath exports/unity -executeMethod Aya.Unity.Playtest.Open (or -batchmode ... Build -- --out=<exe>);
// BuildEquivalence builds the equivalence server (Assets/Aya/Equivalence.cs) the same way; --development builds a
// development player, which alone traces graphics states (exports/unity/states.mjs)
#nullable enable
using System;
using System.Linq;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;

namespace Aya.Unity
{
    public static class Playtest
    {
        // (shaders found by name at run time: glTFast's for the model, Look's for the level)
        static readonly string[] Shaders = { "glTF/PbrMetallicRoughness", "glTF/PbrSpecularGlossiness", "glTF/Unlit", "Aya/Look" };

        public static void Open()
        {
            EditorSceneManager.OpenScene(Scened<Aya.Playtest>());
            EditorWindow.GetWindow(typeof(Editor).Assembly.GetType("UnityEditor.GameView")).maximized = true;
            EditorApplication.EnterPlaymode();
        }

        public static void Build() => Player<Aya.Playtest>("Aya Playtest");
        public static void BuildEquivalence() => Player<Aya.Equivalence>("Aya Equivalence");

        static void Player<T>(string name) where T : Component
        {
            var output = Environment.GetCommandLineArgs().First((a) => a.StartsWith("--out="))["--out=".Length..];
            Include(Shaders.Select(Shader.Find).ToArray());
            var standalone = NamedBuildTarget.Standalone;
            PlayerSettings.SetScriptingBackend(standalone, ScriptingImplementation.IL2CPP);
            PlayerSettings.SetIl2CppCompilerConfiguration(standalone, Il2CppCompilerConfiguration.Release);
            (PlayerSettings.fullScreenMode, PlayerSettings.defaultScreenWidth, PlayerSettings.defaultScreenHeight, PlayerSettings.resizableWindow) = (FullScreenMode.Windowed, 1600, 900, true);
            (PlayerSettings.productName, PlayerSettings.runInBackground) = (name, true);
            var report = BuildPipeline.BuildPlayer(new[] { Scened<T>() }, output, BuildTarget.StandaloneWindows64, Environment.GetCommandLineArgs().Contains("--development") ? BuildOptions.Development : BuildOptions.None);
            EditorApplication.Exit(report.summary.result == UnityEditor.Build.Reporting.BuildResult.Succeeded ? 0 : 1);
        }

        // the scene: T's component alone, saved once
        static string Scened<T>() where T : Component
        {
            var path = $"Assets/Aya/{typeof(T).Name}.unity";
            if (AssetDatabase.LoadAssetAtPath<SceneAsset>(path) is null)
            {
                var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
                new GameObject(typeof(T).Name).AddComponent<T>();
                EditorSceneManager.SaveScene(scene, path);
            }
            return path;
        }

        internal static void Include(Shader[] shaders)
        {
            var settings = new SerializedObject(AssetDatabase.LoadAssetAtPath<GraphicsSettings>("ProjectSettings/GraphicsSettings.asset"));
            var list = settings.FindProperty("m_AlwaysIncludedShaders");
            foreach (var shader in shaders.Where((s) => !Enumerable.Range(0, list.arraySize).Any((i) => list.GetArrayElementAtIndex(i).objectReferenceValue == s)))
            {
                list.InsertArrayElementAtIndex(list.arraySize);
                list.GetArrayElementAtIndex(list.arraySize - 1).objectReferenceValue = shader;
            }
            settings.ApplyModifiedProperties();
        }
    }
}
