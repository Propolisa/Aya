// A cloth drawn from the draw prep's texture (RdDraw): vertex VERTEX_ID + base at texels 2v and 2v + 1 of rows 2048
// wide, its position and normal in Aya's world, crossed into Godot's by GodotCamera.Crossing.
shader_type spatial;

uniform sampler2D drawn : filter_nearest;
uniform int base = 0;
uniform mat3 crossing;
uniform vec3 albedo : source_color = vec3(0.3, 0.45, 0.75);

vec4 texel(int t) {
	return texelFetch(drawn, ivec2(t % 2048, t / 2048), 0);
}

void vertex() {
	int t = 2 * (VERTEX_ID + base);
	vec3 p = texel(t).xyz, n = texel(t + 1).xyz;
	VERTEX = crossing * p;
	NORMAL = crossing * n;
}

void fragment() {
	ALBEDO = albedo;
	ROUGHNESS = 0.85;
}
