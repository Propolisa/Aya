// An exported level's look (exports/scenes/<level>.look.json, written beside its GLB from the app's scene) in Unity: its
// sky, fog and sun with shadows, and each mesh in its material's look by name, shaded by Look.shader as the app shades
// it. A mesh whose material the look has none for is not drawn. The look's sun direction is in canonical axes, which
// Unity's mirror in x.
#nullable enable
using System.Collections.Generic;
using System.IO;
using Aya.Js;
using UnityEngine;
using UnityEngine.Rendering;

namespace Aya
{
    public static class Look
    {
        // the look beside `glb` applied to its scene (Level.Gltf's), lighting and fogging the rest as the app's sky does
        public static void Apply(GameObject scene, string glb)
        {
            var look = Js.Json.Parse(File.ReadAllText(Path.ChangeExtension(glb, ".look.json")));
            var materials = R.Get(look, "materials");
            var made = new Dictionary<string, Material>();
            foreach (var renderer in scene.GetComponentsInChildren<MeshRenderer>(true))
            {
                var mark = renderer.GetComponent<Marked>();
                var solid = mark?.Solid ?? false;
                var block = new MaterialPropertyBlock();
                block.SetFloat("_Receives", solid ? 1 : 0);
                renderer.SetPropertyBlock(block);
                renderer.shadowCastingMode = solid && !System.Array.Exists(mark!.Tags, (t) => t == "ground") ? ShadowCastingMode.On : ShadowCastingMode.Off;
                var shared = renderer.sharedMaterials;
                for (var i = 0; i < shared.Length; i++)
                {
                    var name = shared[i] != null ? shared[i].name : "";
                    var entry = R.Get(materials, name);
                    if (entry.IsNullish) { renderer.enabled = false; continue; }
                    shared[i] = made.TryGetValue(name, out var m) ? m : made[name] = Material(entry, look);
                }
                renderer.sharedMaterials = shared;
            }
            var fog = R.Get(look, "fog");
            RenderSettings.ambientMode = AmbientMode.Flat;
            RenderSettings.ambientLight = Color.white * (float)(R.Num(R.Get(look, "ambient")) / 2);
            RenderSettings.fog = !fog.IsNullish;
            if (!fog.IsNullish) (RenderSettings.fogMode, RenderSettings.fogDensity, RenderSettings.fogColor) = (FogMode.ExponentialSquared, (float)R.Num(R.Get(fog, "density")), ColourOf(R.Get(fog, "colour")));
            var sun = R.Get(look, "sun");
            if (sun.IsNullish) return;
            var shadows = R.Get(look, "shadows");
            var light = new GameObject("Sun").AddComponent<Light>();
            light.transform.SetParent(scene.transform, false);
            light.type = LightType.Directional;
            light.transform.rotation = Quaternion.LookRotation(SunOf(sun));
            (light.color, light.intensity) = (ColourOf(R.Get(sun, "colour")), (float)R.Num(R.Get(sun, "intensity")));
            light.shadows = shadows.IsNullish ? LightShadows.None : LightShadows.Soft;
            if (shadows.IsNullish) return;
            QualitySettings.shadowDistance = (float)R.Num(R.Get(shadows, "far"));
            QualitySettings.shadowCascades = R.Num(R.Get(shadows, "cascades")) <= 2 ? 2 : 4;
            light.shadowCustomResolution = 2 * (int)R.Num(R.Get(shadows, "size"));
        }

        // the background the camera clears to
        public static Color Background(string glb) => ColourOf(R.Get(Js.Json.Parse(File.ReadAllText(Path.ChangeExtension(glb, ".look.json"))), "background"));

        static Shader? shader;

        // a material's look as a material of Look.shader, lit by the look's sky, sun and fog
        static Material Material(V entry, V look)
        {
            bool Flag(string key) => R.Truthy(R.Get(entry, key));
            Vector4 Colour(string key, float otherwise) => R.Get(entry, key) is var v && v.IsNullish ? Vector4.one * otherwise : (Vector4)VectorOf(v);
            var alpha = R.Get(entry, "alpha") is var a && a.IsNullish ? 1 : (float)R.Num(a);
            var material = new Material(shader ??= Shader.Find("Aya/Look")) { name = "look" };
            var sun = R.Get(look, "sun");
            var fog = R.Get(look, "fog");
            if (Flag("unlit")) material.EnableKeyword("UNLIT");
            if (alpha < 1)
            {
                material.EnableKeyword("BLEND");
                material.renderQueue = (int)RenderQueue.Transparent;
                material.SetFloat("_Source", (float)BlendMode.SrcAlpha);
                material.SetFloat("_Destination", (float)BlendMode.OneMinusSrcAlpha);
                material.SetFloat("_Writes", 0);
            }
            material.SetFloat("_Cull", (float)(Flag("twoSided") ? CullMode.Off : CullMode.Back));
            material.SetVector("_Colour", Colour("colour", 1));
            material.SetVector("_Specular", Colour("specular", 1));
            material.SetVector("_Emissive", Colour("emissive", 0));
            material.SetFloat("_Alpha", alpha);
            material.SetFloat("_Grid", Flag("grid") ? 1 : 0);
            material.SetFloat("_VertexColours", Flag("vertexColours") ? 1 : 0);
            material.SetFloat("_Ambient", (float)R.Num(R.Get(look, "ambient")));
            material.SetVector("_Sun", sun.IsNullish ? Vector3.zero : VectorOf(R.Get(sun, "colour")) * (float)R.Num(R.Get(sun, "intensity")));
            material.SetVector("_SunDirection", sun.IsNullish ? Vector3.down : SunOf(sun));
            material.SetFloat("_SunSpecular", sun.IsNullish ? 0 : (float)R.Num(R.Get(sun, "intensity")));
            material.SetFloat("_FogDensity", fog.IsNullish ? 0 : (float)R.Num(R.Get(fog, "density")));
            material.SetVector("_FogColour", fog.IsNullish ? Vector3.zero : VectorOf(R.Get(fog, "colour")));
            return material;
        }

        // the sun's direction in Unity's axes
        static Vector3 SunOf(V sun) { var d = VectorOf(R.Get(sun, "direction")); return new Vector3(-d.x, d.y, d.z); }

        // a colour or direction as the look writes it: [x, y, z], or one number for all three
        static Vector3 VectorOf(V v) => v.IsNum ? Vector3.one * (float)R.Num(v) : new Vector3((float)R.GetNum(v, 0.0), (float)R.GetNum(v, 1.0), (float)R.GetNum(v, 2.0));

        static Color ColourOf(V v) { var c = VectorOf(v); return new Color(c.x, c.y, c.z); }
    }
}
