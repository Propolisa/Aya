// Drawing the time editors on a canvas: sized in device pixels to its element, the theme's tokens resolved to colours
// the canvas takes, and redrawn only when something it shows has changed.
import { useResizeObserver, useRafFn } from '@vueuse/core';
import { context2d } from '@/ui/canvas.js';

// a token's colour as the canvas takes it, resolved through an element's computed colour
const resolved = new Map();
let probe = null, themeKey = '';
export function token(name) {
  const key = themeChanged();
  if (key !== themeKey) { resolved.clear(); themeKey = key; }
  if (!resolved.has(name)) {
    probe ??= document.body.appendChild(Object.assign(document.createElement('span'), { hidden: true }));
    probe.style.color = `var(${name})`;
    resolved.set(name, getComputedStyle(probe).color);
  }
  return resolved.get(name);
}
export function themeChanged() { const { className, dataset } = document.documentElement; return className + dataset.theme + dataset.scheme; }

// a 2D context drawn in CSS px on a canvas the size of its element; draw(ctx, { width, height, font }) runs when key()
// differs from its last value
export function useCanvas(canvasRef, draw, key) {
  let size = { width: 0, height: 0 }, last = null;
  useResizeObserver(canvasRef, ([e]) => { size = { width: e.contentRect.width, height: e.contentRect.height }; last = null; });
  useRafFn(() => {
    const canvas = canvasRef.value; if (!canvas || !size.width) return;
    const now = JSON.stringify([key(size), size, themeChanged()]); if (now === last) return; last = now;
    const dpr = devicePixelRatio || 1, w = Math.round(size.width * dpr), h = Math.round(size.height * dpr);
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    const ctx = context2d(canvas), style = getComputedStyle(canvas);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, size.width, size.height);
    ctx.font = `${style.fontSize} ${style.fontFamily}`; ctx.textBaseline = 'middle';
    draw(ctx, { ...size, fontSize: parseFloat(style.fontSize) });
  });
  return { size: () => size };
}
