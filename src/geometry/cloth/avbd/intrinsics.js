// What a kernel may call besides Math and its own helpers; wgsl.js emits each as its WGSL builtin.
export const int = (x) => Math.trunc(x) | 0;
export const float = (x) => x;
export const atomicAdd = (buffer, index, value) => {
  const was = buffer[index];
  buffer[index] = was + value;
  return was;
};
export const atomicMin = (buffer, index, value) => {
  buffer[index] = Math.min(buffer[index], value);
};
export const atomicGet = (buffer, index) => buffer[index];
export const atomicSet = (buffer, index, value) => {
  buffer[index] = value;
};
