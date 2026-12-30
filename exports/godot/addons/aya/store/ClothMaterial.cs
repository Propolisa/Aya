// A cloth part's material where its store draws it: the model's own material as Godot's glTF importer made it, written
// as Godot's StandardMaterial3D writes its shader for the glTF material model (base colour, metallic-roughness, normal
// map, occlusion, emission, alpha mode and cutoff, double-sided, unlit, texture transform), each parameter and texture
// carried over, its vertices fetched from the draw prep's texture (RdDraw) by VERTEX_ID.
#nullable enable
using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using M = Godot.BaseMaterial3D;

namespace Aya
{
    public static class ClothMaterial
    {
        static readonly M.Feature[] FEATURES = { M.Feature.NormalMapping, M.Feature.AmbientOcclusion, M.Feature.Emission };
        static readonly M.Flags[] FLAGS = { M.Flags.UseTextureRepeat, M.Flags.AlbedoFromVertexColor, M.Flags.AOOnUV2, M.Flags.EmissionOnUV2 };
        static readonly Dictionary<string, M.TextureParam> TEXTURES = new()
        {
            ["texture_albedo"] = M.TextureParam.Albedo, ["texture_metallic"] = M.TextureParam.Metallic, ["texture_roughness"] = M.TextureParam.Roughness,
            ["texture_normal"] = M.TextureParam.Normal, ["texture_ambient_occlusion"] = M.TextureParam.AmbientOcclusion, ["texture_emission"] = M.TextureParam.Emission,
        };
        // (one shader for each code, shared by every part that writes it)
        static readonly Dictionary<string, Shader> shaders = new();

        /** The material reading vertices from `drawn` from vertex `at` on, crossed into Godot's axes by `crossing`. */
        public static ShaderMaterial Of(M source, Texture2D drawn, int at, Basis crossing)
        {
            var code = CodeOf(source);
            if (!shaders.TryGetValue(code, out var shader)) shaders[code] = shader = new Shader { Code = code };
            var made = new ShaderMaterial { Shader = shader, RenderPriority = source.RenderPriority, ResourceName = source.ResourceName };
            foreach (var u in RenderingServer.GetShaderParameterList(shader.GetRid()))
            {
                var name = (string)u["name"];
                if (name.StartsWith("aya_")) continue;
                made.SetShaderParameter(name, TEXTURES.TryGetValue(name, out var t) ? source.GetTexture(t) : RenderingServer.MaterialGetParam(source.GetRid(), name));
            }
            made.SetShaderParameter("aya_drawn", drawn);
            made.SetShaderParameter("aya_base", at);
            made.SetShaderParameter("aya_crossing", crossing);
            return made;
        }

        static string CodeOf(M m)
        {
            if (m is OrmMaterial3D) throw new NotSupportedException($"{m.ResourceName}: an ORM material is not the glTF importer's");
            var extra = Enum.GetValues<M.Feature>().Where((f) => f != M.Feature.Max && m.GetFeature(f) && !FEATURES.Contains(f))
                .Select((f) => f.ToString()).Concat(Enum.GetValues<M.Flags>().Where((f) => f != M.Flags.Max && m.GetFlag(f) && !FLAGS.Contains(f)).Select((f) => f.ToString())).ToArray();
            if (extra.Length > 0 || m.BillboardMode != M.BillboardModeEnum.Disabled || m.Grow || m.ProximityFadeEnabled || m.DistanceFadeMode != M.DistanceFadeModeEnum.Disabled || m.Transparency == M.TransparencyEnum.AlphaHash)
                throw new NotSupportedException($"{m.ResourceName}: settings beyond the glTF importer's ({string.Join(", ", extra)})");
            bool normal = m.GetFeature(M.Feature.NormalMapping), ao = m.GetFeature(M.Feature.AmbientOcclusion), emission = m.GetFeature(M.Feature.Emission);
            bool uv2 = (ao && m.GetFlag(M.Flags.AOOnUV2)) || (emission && m.GetFlag(M.Flags.EmissionOnUV2));
            var filter = m.TextureFilter switch
            {
                M.TextureFilterEnum.Nearest => "filter_nearest",
                M.TextureFilterEnum.Linear => "filter_linear",
                M.TextureFilterEnum.NearestWithMipmaps => "filter_nearest_mipmap",
                M.TextureFilterEnum.NearestWithMipmapsAnisotropic => "filter_nearest_mipmap_anisotropic",
                M.TextureFilterEnum.LinearWithMipmapsAnisotropic => "filter_linear_mipmap_anisotropic",
                _ => "filter_linear_mipmap",
            } + (m.GetFlag(M.Flags.UseTextureRepeat) ? ", repeat_enable" : ", repeat_disable");
            var modes = new List<string>
            {
                m.BlendMode switch { M.BlendModeEnum.Add => "blend_add", M.BlendModeEnum.Sub => "blend_sub", M.BlendModeEnum.Mul => "blend_mul", M.BlendModeEnum.PremultAlpha => "blend_premul_alpha", _ => "blend_mix" },
                m.DepthDrawMode switch { M.DepthDrawModeEnum.Always => "depth_draw_always", M.DepthDrawModeEnum.Disabled => "depth_draw_never", _ => "depth_draw_opaque" },
                m.CullMode switch { M.CullModeEnum.Front => "cull_front", M.CullModeEnum.Disabled => "cull_disabled", _ => "cull_back" },
                m.DiffuseMode switch { M.DiffuseModeEnum.Lambert => "diffuse_lambert", M.DiffuseModeEnum.LambertWrap => "diffuse_lambert_wrap", M.DiffuseModeEnum.Toon => "diffuse_toon", _ => "diffuse_burley" },
                m.SpecularMode switch { M.SpecularModeEnum.Toon => "specular_toon", M.SpecularModeEnum.Disabled => "specular_disabled", _ => "specular_schlick_ggx" },
            };
            if (m.ShadingMode == M.ShadingModeEnum.Unshaded) modes.Add("unshaded");
            if (m.ShadingMode == M.ShadingModeEnum.PerVertex) modes.Add("vertex_lighting");
            if (m.Transparency == M.TransparencyEnum.AlphaDepthPrePass) modes.Add("depth_prepass_alpha");
            bool scissor = m.Transparency == M.TransparencyEnum.AlphaScissor, edge = scissor && m.AlphaAntialiasingMode != M.AlphaAntiAliasing.Off;
            if (edge) modes.Add(m.AlphaAntialiasingMode == M.AlphaAntiAliasing.AlphaToCoverage ? "alpha_to_coverage" : "alpha_to_coverage_and_one");
            var roughness = "rgba"[Math.Min(3, (int)m.RoughnessTextureChannel)];
            var lines = new List<string>
            {
                "shader_type spatial;",
                $"render_mode {string.Join(", ", modes)};",
                "uniform vec4 albedo : source_color;",
                $"uniform sampler2D texture_albedo : source_color, {filter};",
            };
            if (scissor) lines.Add("uniform float alpha_scissor_threshold : hint_range(0.0, 1.0, 0.001);");
            if (edge) lines.Add("uniform float alpha_antialiasing_edge : hint_range(0.0, 1.0, 0.01);");
            lines.AddRange(new[]
            {
                "uniform ivec2 albedo_texture_size;",
                "uniform float point_size : hint_range(0.1, 128.0, 0.1);",
                "uniform float roughness : hint_range(0.0, 1.0);",
                $"uniform sampler2D texture_metallic : hint_default_white, {filter};",
                "uniform vec4 metallic_texture_channel;",
                m.RoughnessTextureChannel == M.TextureChannel.Grayscale ? $"uniform sampler2D texture_roughness : hint_roughness_gray, {filter};" : $"uniform sampler2D texture_roughness : hint_roughness_{roughness}, {filter};",
                "uniform float specular : hint_range(0.0, 1.0, 0.01);",
                "uniform float metallic : hint_range(0.0, 1.0, 0.01);",
            });
            if (emission) lines.AddRange(new[] { $"uniform sampler2D texture_emission : source_color, hint_default_black, {filter};", "uniform vec4 emission : source_color;", "uniform float emission_energy : hint_range(0.0, 100.0, 0.01);" });
            if (normal) lines.AddRange(new[] { $"uniform sampler2D texture_normal : hint_roughness_normal, {filter};", "uniform float normal_scale : hint_range(-16.0, 16.0);" });
            if (ao) lines.AddRange(new[] { $"uniform sampler2D texture_ambient_occlusion : hint_default_white, {filter};", "uniform vec4 ao_texture_channel;", "uniform float ao_light_affect : hint_range(0.0, 1.0, 0.01);" });
            lines.AddRange(new[]
            {
                "uniform vec3 uv1_scale;", "uniform vec3 uv1_offset;", "uniform vec3 uv2_scale;", "uniform vec3 uv2_offset;",
                "uniform sampler2D aya_drawn : filter_nearest;", "uniform int aya_base;", "uniform mat3 aya_crossing;",
                "vec4 aya_texel(int t) {", "\treturn texelFetch(aya_drawn, ivec2(t % 2048, t / 2048), 0);", "}",
                "void vertex() {",
                "\tint aya_t = 2 * (VERTEX_ID + aya_base);",
                "\tVERTEX = aya_crossing * aya_texel(aya_t).xyz;",
                "\tNORMAL = normalize(aya_crossing * aya_texel(aya_t + 1).xyz);",
                "\tTANGENT = normalize(cross(vec3(NORMAL.z, -NORMAL.x, NORMAL.y), NORMAL));",
                "\tBINORMAL = cross(NORMAL, TANGENT);",
            });
            if (m.ShadingMode == M.ShadingModeEnum.PerVertex) lines.Add("\tROUGHNESS = roughness;");
            lines.AddRange(new[] { "\tUV = UV * uv1_scale.xy + uv1_offset.xy;", "}", "void fragment() {", "\tvec2 base_uv = UV;" });
            if (uv2) lines.Add("\tvec2 base_uv2 = UV2;");
            lines.Add("\tvec4 albedo_tex = texture(texture_albedo, base_uv);");
            if (m.GetFlag(M.Flags.AlbedoFromVertexColor)) lines.Add("\talbedo_tex *= COLOR;");
            lines.AddRange(new[]
            {
                "\tALBEDO = albedo.rgb * albedo_tex.rgb;",
                "\tfloat metallic_tex = dot(texture(texture_metallic, base_uv), metallic_texture_channel);",
                "\tMETALLIC = metallic_tex * metallic;",
                "\tSPECULAR = specular;",
                $"\tvec4 roughness_texture_channel = {ChannelOf(m.RoughnessTextureChannel)};",
                "\tfloat roughness_tex = dot(texture(texture_roughness, base_uv), roughness_texture_channel);",
                "\tROUGHNESS = roughness_tex * roughness;",
            });
            if (normal) lines.AddRange(new[] { "\tNORMAL_MAP = texture(texture_normal, base_uv).rgb;", "\tNORMAL_MAP_DEPTH = normal_scale;" });
            if (emission)
            {
                lines.Add($"\tvec3 emission_tex = texture(texture_emission, {(m.GetFlag(M.Flags.EmissionOnUV2) ? "base_uv2" : "base_uv")}).rgb;");
                lines.Add(m.EmissionOperator == M.EmissionOperatorEnum.Add ? "\tEMISSION = (emission.rgb + emission_tex) * emission_energy;" : "\tEMISSION = (emission.rgb * emission_tex) * emission_energy;");
            }
            if (m.Transparency != M.TransparencyEnum.Disabled) lines.Add("\tALPHA *= albedo.a * albedo_tex.a;");
            if (scissor) lines.Add("\tALPHA_SCISSOR_THRESHOLD = alpha_scissor_threshold;");
            if (edge) lines.AddRange(new[] { "\tALPHA_ANTIALIASING_EDGE = alpha_antialiasing_edge;", "\tALPHA_TEXTURE_COORDINATE = UV * vec2(albedo_texture_size);" });
            if (ao)
            {
                lines.Add($"\tAO = dot(texture(texture_ambient_occlusion, {(m.GetFlag(M.Flags.AOOnUV2) ? "base_uv2" : "base_uv")}), ao_texture_channel);");
                lines.Add("\tAO_LIGHT_AFFECT = ao_light_affect;");
            }
            lines.Add("}");
            return string.Join("\n", lines) + "\n";
        }

        static string ChannelOf(M.TextureChannel c) => c switch
        {
            M.TextureChannel.Red => "vec4(1.0, 0.0, 0.0, 0.0)",
            M.TextureChannel.Green => "vec4(0.0, 1.0, 0.0, 0.0)",
            M.TextureChannel.Blue => "vec4(0.0, 0.0, 1.0, 0.0)",
            M.TextureChannel.Alpha => "vec4(0.0, 0.0, 0.0, 1.0)",
            _ => "vec4(0.333333, 0.333333, 0.333333, 0.0)",
        };
    }
}
