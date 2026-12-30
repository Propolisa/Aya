// The geometry kinds a Body's geometry stack can hold, by name (kinds.js and cloth/kinds.js define them). A kind:
// { kind, label, describe, settings (zod), cage (whether it is fitted by the face cage), edit(ctx), parts(ctx),
// step(state, frame, settings), draw(applied, look), issue(ctx), fades, resolved(settings) (what it applies as), under(ctx,
// entry) (what it covers, for the body's colliders), uses (a collection it reads) }: see geometry.js and body.js for when
// each runs. A kind's job that finishes sets the applied stack's stale, so it applies again.
export const geometryKinds = new Map();
/** @param {{ kind: string, label: string, describe: string, settings: import('zod').ZodObject, cage?: boolean, fades?: boolean, edit?: Function, parts?: Function, step?: Function, draw?: Function, issue?: Function }} k */
export const defineGeometry = (k) => geometryKinds.set(k.kind, k);
// an entry's issue while a worker still makes it
export const FITTING = 'Fitting it to the model';
