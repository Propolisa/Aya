// What a script sees, for editors outside Aya: the node context (src/motion/contracts.js NodeContext), the step a node
// script exports and the helpers it imports as 'aya' (src/scripts/api.js). In a node script:
//   /** @type {import('aya').Step<{ draw: number }, { props: import('aya').Prop[] }>} */
//   export function step(ctx, inputs, state) { ... }
declare module 'aya' {
  type Vec3 = [number, number, number];
  type Turn = [number, number, number, number];
  interface Hit { at: Vec3; normal: Vec3; tags: string[] }
  interface World {
    ground(x: number, z: number): number | null;
    ray(from: Vec3, dir: Vec3, far: number): Hit | null;
    sweep(radius: number, from: Vec3, to: Vec3): { at: Vec3; normal: Vec3 } | null;
    markup(at: Vec3, radius: number): Array<{ at: Vec3; tags: string[]; name?: string }>;
    surface(x: number, z: number): { height: number; id: number; tags: string[] } | null;
    overlap(from: Vec3, to: Vec3, radius: number): { depth: number; into: string; at: Vec3; normal: Vec3 } | null;
  }
  interface Prop { asset: string; at: Vec3; rotation?: Turn; scale?: Vec3; bone?: string; points?: Array<Vec3 | { bone: string; at: Vec3 }>; radius?: number; colour?: string; bones?: Record<string, Turn>; text?: string; tail?: boolean; name?: string; tags?: string[]; data?: Record<string, unknown> }
  interface Context {
    world: World;
    /** This step and the clock, s; scale(k): a share (0 to 1) of the Time's scale motion plays at from the next frame. */
    time: { dt: number; t: number; scale(k: number): void };
    pose: { names: string[]; at(bone: string): Vec3 | null; rotation(bone: string): Turn | null; toBone(bone: string, point: Vec3): Vec3 | null; fromBone(bone: string, point: Vec3): Vec3 | null };
    /** where it stands, and `start`: where it started (a restore keeps it) */
    character: { at: Vec3; heading: number; velocity: Vec3; start: { at: Vec3; heading: number } };
    actions: { value(id: string): number; held(id: string): boolean; pressed(id: string): boolean; released(id: string): boolean; heldFor(id: string): number };
    view: { from: Vec3; dir: Vec3 } | null;
    emit(event: string, value?: number): void;
    faceTo(heading: number): void;
    prompt(action: string, text: string): void;
    /** What it asks of the player's view this frame: fov times zoom, shake and sway in degrees, turned by pull toward a point and its eye by pull to `from`. */
    camera(ask: { zoom?: number; shake?: number; sway?: number; toward?: Vec3 | null; from?: Vec3 | null; pull?: number }): void;
    /** A value shown on the player's screen by its label, this step: a score, arrows left. */
    hud(label: string, value: string | number): void;
    /** The model's mesh pieces (its separate parts: a quiver's arrows), as the host found them; none where no mesh is drawn. */
    pieces: { id: string; vertices: number; centre: Vec3; bone: string | null }[];
    /** Pieces left undrawn this step, by id. */
    hide(ids: string[]): void;
    /** A Wearable its Body wears, by id: show(n) draws its first n items from this step on (a quiver's arrows). */
    wear(wearable: string): { show(n: number): void };
    see(shape: object): void;
    seeing: boolean;
    /** The node's own name. */
    name: string;
    /** The items the Character moved or took, by name. */
    things: Record<string, { item?: string; at: Vec3; held?: boolean; taken?: boolean }>;
    /** The item in its hands, or null. */
    held: { name: string; item: string } | null;
    /** An item out of the world and the hands, by name (a picked arrow into a quiver); false if it was gone. */
    take(name: string): boolean;
    /** The rule whose move plays now (a pick), or null. */
    playing: string | null;
  }
  type Step<I = Record<string, unknown>, O = Record<string, unknown>, S = Record<string, unknown>> = (ctx: Context, inputs: I, state: S) => Partial<O> | void;

  /** How slowly a Time Warp's keys play at t: 1 normal, 3 a third as fast. */
  export function scaleAt(keys: Array<{ t: number; v: number }>, t: number): number;
  export function springTo(xv: [number, number], target: number, halflife: number, dt: number): void;
  export function add(a: number[], b: number[], s?: number): number[];
  export function sub(a: number[], b: number[]): number[];
  export function scale(a: number[], s: number): number[];
  export function dot(a: number[], b: number[]): number;
  export function cross(a: Vec3, b: Vec3): Vec3;
  export function length(a: number[]): number;
  export function unit(a: number[]): number[];
  export function lerp<T extends number | number[]>(a: T, b: T, t: number): T;
  export function clamp(v: number, lo: number, hi: number): number;
  export function turnFromTo(from: Vec3, to: Vec3): Turn;
  export function qmul(a: Turn, b: Turn): Turn;
  export function qconj(q: Turn): Turn;
  export function qrot(q: Turn, v: Vec3): Vec3;
  export function qexp(r: Vec3): Turn;
  export function qlog(q: Turn): Vec3;
}
