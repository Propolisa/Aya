// Fuzz cases for vector-arrays: arrays filled with fresh vectors, read as values, an item copied for a function that only
// reads it, and the array or an item reaching dynamic code, written there and read again

const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0], a[2] * b[2], a[3] + b[3]];
const norm = (v) => Math.hypot(...v);
const loose = JSON.parse('{}');

function chain(xs) {
  const at = [], rot = [];
  xs.forEach((x, b) => {
    rot[b] = qmul([x, 1, 2, 3], b ? rot[b - 1] : [1, 0, 0, 0]);
    at[b] = [b ? at[b - 1][0] + x : x, b ? at[b - 1][1] * 2 : 1, b ? norm(at[b - 1]) : 0];
  });
  return { at, rot };
}

export const read = (xs) => {
  const { at, rot } = chain(xs), p = at[2], shown = [p[0], p[1]].map(String);
  return [at.length, at[1][0] + at[2][2], rot[2][3], norm(at[0]), shown, `${p[2]}`];
};

export const kept = (xs) => {
  const { at } = chain(xs), item = at[1];
  loose.item = item;
  item[0] = 99;
  return [at[1][0], loose.item === at[1], at[5]?.[0] ?? 'none'];
};

export const viewed = (xs) => {
  const pose = chain(xs);
  loose.pose = pose;
  loose.pose.at[0] = [7, 8, 9];
  pose.at[2][1] = -1;
  return [pose.at[0][1], pose.at[2][1], pose.at.length, JSON.stringify(pose.at[0])];
};
