// A material of Aya's look (src/scenes/look.js) as the app shades it: Babylon's StandardMaterial under a sky from above
// and a sun, worked out in sRGB with its clamp and exp2 fog, then handed to Unity as its colour space takes it. The sun's
// share is shadowed by the scene's directional light. Look.cs sets UNLIT for an unlit material and BLEND for a
// see-through one, and per renderer whether it receives shadows.
Shader "Aya/Look"
{
    Properties
    {
        _Colour ("Colour", Vector) = (1, 1, 1, 0)
        _Specular ("Specular colour", Vector) = (1, 1, 1, 0)
        _Emissive ("Emissive", Vector) = (0, 0, 0, 0)
        _Alpha ("Alpha", Float) = 1
        _Grid ("Grid", Float) = 0
        _VertexColours ("Vertex colours", Float) = 0
        _Ambient ("Ambient", Float) = 1
        _Sun ("Sun", Vector) = (0, 0, 0, 0)
        _SunDirection ("Sun direction", Vector) = (0, -1, 0, 0)
        _SunSpecular ("Sun specular", Float) = 0
        _FogDensity ("Fog density", Float) = 0
        _FogColour ("Fog colour", Vector) = (0, 0, 0, 0)
        _Receives ("Receives shadows", Float) = 1
        _Cull ("Cull", Float) = 2
        _Source ("Blend source", Float) = 1
        _Destination ("Blend destination", Float) = 0
        _Writes ("Depth writes", Float) = 1
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" }
        Pass
        {
            Tags { "LightMode" = "ForwardBase" }
            Cull [_Cull]
            Blend [_Source] [_Destination]
            ZWrite [_Writes]
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_fwdbase
            #pragma shader_feature_local UNLIT
            #pragma shader_feature_local BLEND
            #include "UnityCG.cginc"
            #include "AutoLight.cginc"

            float3 _Colour, _Specular, _Emissive, _Sun, _SunDirection, _FogColour;
            float _Alpha, _Grid, _VertexColours, _Ambient, _SunSpecular, _FogDensity, _Receives;

            struct appdata { float4 vertex : POSITION; float3 normal : NORMAL; float4 color : COLOR; };
            struct v2f
            {
                float4 pos : SV_POSITION;
                float3 world : TEXCOORD0;
                float3 normal : TEXCOORD1;
                float3 tint : TEXCOORD2;
                SHADOW_COORDS(3)
            };

            float3 to_linear(float3 c) { return lerp(c / 12.92, pow((c + 0.055) / 1.055, 2.4), step(0.04045, c)); }
            float3 to_srgb(float3 c) { return lerp(c * 12.92, 1.055 * pow(c, 1.0 / 2.4) - 0.055, step(0.0031308, c)); }
            float grid_line(float2 p, float cell) { float2 c = p / cell; float2 d = abs(frac(c - 0.5) - 0.5) / max(fwidth(c), 1e-4); return 1.0 - saturate(min(d.x, d.y)); }
            float world_grid(float3 p, float3 n)
            {
                float3 a = abs(n);
                float2 q = a.y >= max(a.x, a.z) ? p.xz : (a.x >= a.z ? p.zy : p.xy);
                float2 f = fwidth(q / 0.05);
                float fine = saturate(1.5 - max(f.x, f.y) * 2.0);
                return max(grid_line(q, 1.0) * 0.25, grid_line(q, 0.05) * 0.1 * fine);
            }
            float specular_of(float3 n, float3 view, float3 l) { return pow(max(dot(n, normalize(view + l)), 0.0), 64.0); }

            v2f vert(appdata v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.world = mul(unity_ObjectToWorld, v.vertex).xyz;
                o.normal = UnityObjectToWorldNormal(v.normal);
                o.tint = _VertexColours > 0.5 ? to_srgb(v.color.rgb) : float3(1, 1, 1);
                TRANSFER_SHADOW(o);
                return o;
            }

            float4 frag(v2f i) : SV_Target
            {
                float fog = saturate(exp(-pow(distance(i.world, _WorldSpaceCameraPos) * _FogDensity, 2.0)));
            #ifdef UNLIT
                float3 c = lerp(_FogColour, saturate(_Emissive), fog);
            #else
                float3 n = normalize(i.normal), view = normalize(_WorldSpaceCameraPos - i.world), l = normalize(-_SunDirection), up = float3(0, 1, 0);
                float3 diffuse = _Colour * (_Grid > 0.5 ? 1.0 - world_grid(i.world, n) : 1.0);
                float shadow = lerp(1.0, SHADOW_ATTENUATION(i), _Receives);
                float3 sky_diffuse = _Ambient * (dot(n, up) * 0.5 + 0.5), sky_specular = _Ambient * specular_of(n, view, up);
                float3 sun_d = _Sun * max(dot(n, l), 0.0) * shadow, sun_s = _SunSpecular * specular_of(n, view, l) * shadow;
                float3 c = saturate((sky_diffuse + sun_d) * diffuse + _Emissive) * i.tint + (sky_specular + sun_s) * _Specular;
                c = lerp(_FogColour, c, fog);
            #endif
            #ifndef UNITY_COLORSPACE_GAMMA
                c = to_linear(c);
            #endif
            #ifdef BLEND
                return float4(c, _Alpha);
            #else
                return float4(c, 1);
            #endif
            }
            ENDCG
        }
    }
    FallBack "Legacy Shaders/VertexLit"
}
