// The World's scene queries, native: what Godot's space meets, handed to the C# World (GodotWorld.cs) as plain records
// in one batched call. Only Godot's own queries and reads happen here; the geometry in doubles stays in C#.
#include <gdextension_interface.h>
#include <godot_cpp/classes/box_shape3d.hpp>
#include <godot_cpp/classes/collision_object3d.hpp>
#include <godot_cpp/classes/physics_direct_space_state3d.hpp>
#include <godot_cpp/classes/physics_point_query_parameters3d.hpp>
#include <godot_cpp/classes/physics_ray_query_parameters3d.hpp>
#include <godot_cpp/classes/physics_shape_query_parameters3d.hpp>
#include <godot_cpp/classes/sphere_shape3d.hpp>
#include <godot_cpp/core/defs.hpp>
#include <godot_cpp/godot.hpp>

using namespace godot;

enum Kind : int32_t { COLUMN, RAY, POINT, SPHERE, DOWN };
enum Flag : int32_t { BOX = 1, GROUND = 2, TAGGED = 4, HIT = 8 };

// a query: a column through (a.x, a.z) r wide and b.y high; a ray from a to b (met from behind too unless front); the
// point a; a sphere at a of radius r; a ray from a down to b met again a metre either side of its hit; each meeting the
// collision layers in mask; a ray meets only the collider `only` when it is given
struct Query { int32_t kind, max, areas, front; uint32_t mask; float a[3], b[3], r; uint64_t only; };
// what it met: the collider, flags, the ray's hit, and for a box its body's and shape owner's transforms and size
struct Met { uint64_t id; int32_t flags; float at[3], normal[3], global[12], owner[12], size[3]; };

static bool ready = false;
static Ref<PhysicsRayQueryParameters3D> ray;
static Ref<PhysicsPointQueryParameters3D> point;
static Ref<PhysicsShapeQueryParameters3D> column, sphere;
static Ref<BoxShape3D> columnShape;
static Ref<SphereShape3D> sphereShape;
// (names made once at the first query, as each made from text costs a lookup)
struct Names { StringName tags = "tags", extras = "extras"; Variant tagsKey = "tags", collider = "collider", colliderId = "collider_id", rid = "rid", position = "position", normal = "normal"; };
static Names *names = nullptr;

static void put(float *to, const Vector3 &v) { to[0] = v.x; to[1] = v.y; to[2] = v.z; }
static void put(float *to, const Transform3D &t) {
  for (int i = 0; i < 3; i++) put(to + 3 * i, t.basis.rows[i]);
  put(to + 9, t.origin);
}

// a collider's markup tags, as GodotWorld.TagsOf reads them: ground among them, any at all
static int32_t tagFlags(Object *o) {
  Variant tags = o->get_meta(names->tags, Variant());
  if (tags.get_type() == Variant::NIL && o->has_meta(names->extras)) tags = Dictionary(o->get_meta(names->extras)).get(names->tagsKey, Variant());
  PackedStringArray names;
  if (tags.get_type() == Variant::STRING) names = String(tags).split(",", false);
  else if (tags.get_type() == Variant::ARRAY || tags.get_type() == Variant::PACKED_STRING_ARRAY) names = tags;
  int32_t flags = 0;
  for (const String &n : names) {
    const String name = n.strip_edges();
    if (name.is_empty()) continue;
    flags |= TAGGED;
    if (name == "ground") flags |= GROUND;
  }
  return flags;
}

static void describe(Met &m, Object *collider, uint64_t id) {
  m = {};
  m.id = id;
  if (!collider) return;
  m.flags = tagFlags(collider);
  auto *body = Object::cast_to<CollisionObject3D>(collider);
  if (!body) return;
  for (int32_t owner : body->get_shape_owners()) {
    Ref<BoxShape3D> box = body->shape_owner_get_shape(owner, 0);
    if (box.is_null()) continue;
    m.flags |= BOX;
    put(m.global, body->get_global_transform());
    put(m.owner, body->shape_owner_get_transform(owner));
    put(m.size, box->get_size());
    return;
  }
}

static int32_t listed(const TypedArray<Dictionary> &found, Met *out) {
  for (int64_t i = 0; i < found.size(); i++) {
    const Dictionary f = found[i];
    describe(out[i], f[names->collider], f[names->colliderId]);
  }
  return int32_t(found.size());
}

static Vector3 vec(const float *v) { return Vector3(v[0], v[1], v[2]); }

// (the query parameters made once, at the first query: Godot cannot make them while it loads the extension)
static void prepare() {
  if (ray.is_valid()) return;
  ray.instantiate();
  point.instantiate();
  column.instantiate();
  sphere.instantiate();
  columnShape.instantiate();
  sphereShape.instantiate();
  column->set_shape(columnShape);
  sphere->set_shape(sphereShape);
  names = new Names();
}

static Dictionary cast(PhysicsDirectSpaceState3D *space, const Vector3 &from, const Vector3 &to, const Query &q) {
  ray->set_from(from);
  ray->set_to(to);
  ray->set_collision_mask(q.mask);
  ray->set_hit_back_faces(!q.front);
  Dictionary hit = space->intersect_ray(ray);
  if (!q.only) return hit;
  // (each other collider met passed over until the one asked is met)
  TypedArray<RID> passed;
  while (!hit.is_empty() && uint64_t(hit[names->colliderId]) != q.only) {
    passed.push_back(hit[names->rid]);
    ray->set_exclude(passed);
    hit = space->intersect_ray(ray);
  }
  if (!passed.is_empty()) ray->set_exclude(TypedArray<RID>());
  return hit;
}

static int32_t met(const Dictionary &hit, Met *out) {
  describe(out[0], hit[names->collider], hit[names->colliderId]);
  out[0].flags |= HIT;
  put(out[0].at, Vector3(hit[names->position]));
  put(out[0].normal, Vector3(hit[names->normal]));
  return 1;
}

static int32_t answer(PhysicsDirectSpaceState3D *space, const Query &q, Met *out) {
  switch (q.kind) {
    case COLUMN: {
      const Vector3 size(2 * q.r, 2 * q.b[1], 2 * q.r);
      if (columnShape->get_size() != size) columnShape->set_size(size);
      column->set_transform(Transform3D(Basis(), Vector3(q.a[0], 0, q.a[2])));
      column->set_collision_mask(q.mask);
      return listed(space->intersect_shape(column, q.max), out);
    }
    case RAY: {
      const Dictionary hit = cast(space, vec(q.a), vec(q.b), q);
      return hit.is_empty() ? 0 : met(hit, out);
    }
    case DOWN: {
      const Dictionary far = cast(space, vec(q.a), vec(q.b), q);
      if (far.is_empty()) return 0;
      // (as a 32-bit ray from high holds its point to a tenth of a millimetre only)
      const double y = Vector3(far[names->position]).y;
      const Dictionary near = cast(space, Vector3(q.a[0], float(y + 1), q.a[2]), Vector3(q.a[0], float(y - 1), q.a[2]), q);
      return met(near.is_empty() ? far : near, out);
    }
    case POINT:
      point->set_position(vec(q.a));
      point->set_collision_mask(q.mask);
      return listed(space->intersect_point(point, q.max), out);
    case SPHERE:
      sphereShape->set_radius(q.r);
      sphere->set_transform(Transform3D(Basis(), vec(q.a)));
      sphere->set_collide_with_areas(q.areas != 0);
      sphere->set_collision_mask(q.mask);
      return listed(space->intersect_shape(sphere, q.max), out);
  }
  return 0;
}

extern "C" {
// 1 once Godot has initialised the extension, so its queries can be made
GDE_EXPORT int32_t aya_world_ready() { return ready ? 1 : 0; }

// answers n queries on the space with this instance id, each's records after the last's (at most its max), its count in
// counts; the number of records written, or -1 when there is no such space
GDE_EXPORT int32_t aya_world_query(uint64_t spaceId, const Query *queries, int32_t n, Met *out, int32_t *counts) {
  auto *space = Object::cast_to<PhysicsDirectSpaceState3D>(ObjectDB::get_instance(spaceId));
  if (!ready || !space) return -1;
  prepare();
  int32_t written = 0;
  for (int32_t i = 0; i < n; i++) written += counts[i] = answer(space, queries[i], out + written);
  return written;
}
}

static void initialize(ModuleInitializationLevel level) {
  if (level == MODULE_INITIALIZATION_LEVEL_SCENE) ready = true;
}

static void terminate(ModuleInitializationLevel level) {
  if (level != MODULE_INITIALIZATION_LEVEL_SCENE) return;
  ready = false;
  ray.unref();
  point.unref();
  column.unref();
  sphere.unref();
  columnShape.unref();
  sphereShape.unref();
  delete names;
  names = nullptr;
}

extern "C" GDExtensionBool GDE_EXPORT aya_world_init(GDExtensionInterfaceGetProcAddress get, const GDExtensionClassLibraryPtr lib, GDExtensionInitialization *init) {
  GDExtensionBinding::InitObject o(get, lib, init);
  o.register_initializer(initialize);
  o.register_terminator(terminate);
  o.set_minimum_library_initialization_level(MODULE_INITIALIZATION_LEVEL_SCENE);
  return o.init();
}
