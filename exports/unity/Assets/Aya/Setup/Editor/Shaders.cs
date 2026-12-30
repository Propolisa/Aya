// Keeps the shaders Aya finds by name at run time in every build of the game: glTFast's for the model, Look's for a
// level, and the default material's, each added to the Always Included Shaders as a build starts.
using System.Linq;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;
using UnityEngine.Rendering;

namespace Aya.Setup
{
    sealed class Shaders : IPreprocessBuildWithReport
    {
        static readonly string[] Found = { "glTF/PbrMetallicRoughness", "glTF/PbrSpecularGlossiness", "glTF/Unlit", "Aya/Look", "Standard" };

        public int callbackOrder => 0;

        public void OnPreprocessBuild(BuildReport report)
        {
            var settings = new SerializedObject(AssetDatabase.LoadAssetAtPath<GraphicsSettings>("ProjectSettings/GraphicsSettings.asset"));
            var list = settings.FindProperty("m_AlwaysIncludedShaders");
            var have = Enumerable.Range(0, list.arraySize).Select((i) => list.GetArrayElementAtIndex(i).objectReferenceValue).ToHashSet();
            foreach (var shader in Found.Select(Shader.Find).Where((s) => s != null && !have.Contains(s)))
            {
                list.InsertArrayElementAtIndex(list.arraySize);
                list.GetArrayElementAtIndex(list.arraySize - 1).objectReferenceValue = shader;
            }
            if (settings.ApplyModifiedPropertiesWithoutUndo()) AssetDatabase.SaveAssets();
        }
    }
}
