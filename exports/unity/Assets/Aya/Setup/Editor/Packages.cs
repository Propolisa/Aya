// Sets up a game's Unity project for Aya as the editor opens it: the packages Aya's code needs, added when missing, and
// the Input System enabled beside the old input. In an assembly of its own, so it compiles before those packages exist.
using System.Linq;
using UnityEditor;
using UnityEditor.PackageManager;
using UnityEngine;

namespace Aya.Setup
{
    [InitializeOnLoad]
    static class Packages
    {
        static readonly string[] Needed = { "com.unity.cloud.gltfast@6.21.0", "com.unity.inputsystem@6.7.0", "com.unity.burst@1.8.30", "com.unity.collections@2.6.8" };

        static Packages()
        {
            var listed = Client.List(true, true);
            EditorApplication.update += Wait;
            void Wait()
            {
                if (!listed.IsCompleted) return;
                EditorApplication.update -= Wait;
                if (listed.Status != StatusCode.Success) return;
                var have = listed.Result.Select((p) => p.name).ToHashSet();
                var missing = Needed.Where((n) => !have.Contains(n.Split('@')[0])).ToArray();
                if (missing.Length == 0) return;
                Debug.Log($"Aya adds the packages it needs: {string.Join(", ", missing)}");
                Client.AddAndRemove(missing);
                EnableInputSystem();
            }
        }

        // (Both: the Input System beside the old input, so the game's own input code keeps working)
        static void EnableInputSystem()
        {
            var settings = new SerializedObject(AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/ProjectSettings.asset")[0]);
            var handler = settings.FindProperty("activeInputHandler");
            if (handler == null || handler.intValue != 0) return;
            handler.intValue = 2;
            settings.ApplyModifiedProperties();
            Debug.Log("Aya enabled the Input System beside the old input: restart the editor for it to take effect.");
        }
    }
}
