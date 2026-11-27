/** Shared numeric and id helpers used by the in-browser context engine. */

export const nowIso = (ms = Date.now()) => new Date(ms).toISOString();

export function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

export function l2Normalize(vec) {
  let sum = 0;
  for (let i = 0; i < vec.length; i += 1) sum += vec[i] * vec[i];
  const n = Math.sqrt(sum);
  if (n === 0) return vec;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) out[i] = vec[i] / n;
  return out;
}

export function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}

export function hash32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function uid(prefix = 'id') {
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rnd}`;
}

export function sortBy(arr, fn, dir = -1) {
  return arr.slice().sort((a, b) => {
    const d = fn(a) - fn(b);
    return d === 0 ? 0 : d > 0 ? dir : -dir;
  });
}

export function unique(arr) {
  return [...new Set(arr)];
}
