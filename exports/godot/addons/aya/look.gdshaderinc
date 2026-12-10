// A material of Aya's look (src/scenes/look.js) as the app shades it: Babylon's StandardMaterial under a sky from above
// and a sun, worked out in sRGB with its clamp and exp2 fog, then handed to Godot as linear light. The sun's share goes
// through light(), so its shadow applies. Look.cs sets the render modes, UNLIT for an unlit material and BLEND for a
// see-through one.
uniform vec3 colour = vec3(1.0);
uniform vec3 specular_colour = vec3(1.0);
uniform vec3 emissive = vec3(0.0);
uniform float alpha = 1.0;
uniform bool grid;
uniform bool vertex_colours;
uniform float ambient;
uniform vec3 sun;
uniform float sun_specular;
uniform float fog_density;
uniform vec3 fog_colour;
instance uniform bool receives;

varying vec3 world_position;
varying vec3 world_normal;
varying vec3 diffuse;
varying vec3 tint;
varying vec3 sky_diffuse;
varying vec3 sky_specular;
varying float fog;
varying float shadowed;

vec3 to_linear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
vec3 to_srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
float grid_line(vec2 p, float cell) { vec2 c = p / cell; vec2 d = abs(fract(c - 0.5) - 0.5) / max(fwidth(c), vec2(1e-4)); return 1.0 - clamp(min(d.x, d.y), 0.0, 1.0); }
float world_grid(vec3 p, vec3 n) { vec3 a = abs(n); vec2 q = a.y >= max(a.x, a.z) ? p.xz : (a.x >= a.z ? p.zy : p.xy); vec2 f = fwidth(q / 0.05); float fine = clamp(1.5 - max(f.x, f.y) * 2.0, 0.0, 1.0); return max(grid_line(q, 1.0) * 0.25, grid_line(q, 0.05) * 0.1 * fine); }
float specular_of(vec3 n, vec3 view, vec3 l) { return pow(max(dot(n, normalize(view + l)), 0.0), 64.0); }
// the colour in sRGB under the sky and `sun_d` and `sun_s` (diffuse and specular) from the sun, fogged
vec3 shaded(vec3 sun_d, vec3 sun_s) {
	vec3 c = clamp((sky_diffuse + sun_d) * diffuse + emissive, 0.0, 1.0) * tint + (sky_specular + sun_s) * specular_colour;
	return mix(fog_colour, c, fog);
}

void vertex() {
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	world_normal = (MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz;
	tint = vertex_colours ? to_srgb(COLOR.rgb) : vec3(1.0);
}

void fragment() {
	fog = clamp(exp(-pow(length(VERTEX) * fog_density, 2.0)), 0.0, 1.0);
	shadowed = receives ? 1.0 : 0.0;
	diffuse = colour * (grid ? 1.0 - world_grid(world_position, normalize(world_normal)) : 1.0);
#ifdef UNLIT
	sky_diffuse = vec3(0.0);
	sky_specular = vec3(0.0);
	ALBEDO = to_linear(mix(fog_colour, clamp(emissive, 0.0, 1.0), fog));
#else
	vec3 up = normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
	sky_diffuse = vec3(ambient * (dot(NORMAL, up) * 0.5 + 0.5));
	sky_specular = vec3(ambient * specular_of(NORMAL, VIEW, up));
	ALBEDO = vec3(1.0);
	EMISSION = to_linear(shaded(vec3(0.0), vec3(0.0)));
#endif
#ifdef BLEND
	ALPHA = alpha;
#endif
}

#ifndef UNLIT
void light() {
	float shadow = mix(1.0, ATTENUATION, shadowed);
	vec3 lit = shaded(sun * max(dot(NORMAL, LIGHT), 0.0) * shadow, vec3(sun_specular * specular_of(NORMAL, VIEW, LIGHT) * shadow));
	DIFFUSE_LIGHT += to_linear(lit) - to_linear(shaded(vec3(0.0), vec3(0.0)));
}
#endif
