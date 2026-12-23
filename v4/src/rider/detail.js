/* 近看用的两张可平铺细节图，运行时算出来，不占下载。
   weave：平纹加防撕格，一格约 14 mm；crinkle：面料细碎折痕，一格约 0.3 m。RG 法线，B 高度，A 粗糙度变化。 */
import * as THREE from 'three';
const rng = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296), fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function noise(N, f, seed) { // 周期值噪声，-1..1
  const r = rng(seed), g = Float32Array.from({ length: f * f }, () => r() * 2 - 1), o = new Float32Array(N * N); for (let y = 0; y < N; y++) { const v = y / N * f, j = v | 0, q = fade(v - j), a = j * f, b = ((j + 1) % f) * f; for (let x = 0; x < N; x++) { const u = x / N * f, i = u | 0, p = fade(u - i), k = (i + 1) % f; o[y * N + x] = (g[a + i] * (1 - p) + g[a + k] * p) * (1 - q) + (g[b + i] * (1 - p) + g[b + k] * p) * q; } } return o;
}
function pack(N, h, amp, rough) {
  const d = new Uint8Array(N * N * 4); let lo = 1e9, hi = -1e9; for (const v of h) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, dx = (h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N]) * amp, dy = (h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x]) * amp, l = 1 / Math.hypot(dx, dy, 1), k = i * 4; d[k] = 127.5 - 127.5 * dx * l; d[k + 1] = 127.5 - 127.5 * dy * l; d[k + 2] = (h[i] - lo) / (hi - lo) * 255; d[k + 3] = Math.max(0, Math.min(255, 128 + rough[i] * 110)); }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t;
}
let cache = null;
export function detailTextures() {
  if (cache) return cache;
  let N = 256, h = new Float32Array(N * N), r = new Float32Array(N * N); { const n1 = noise(N, 32, 5), n2 = noise(N, 128, 9), n3 = noise(N, 8, 3), C = 16; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, u = x / N * C + n1[i] * 0.10, v = y / N * C + n1[(i * 7 + 131) % (N * N)] * 0.04, a = Math.floor(u) + Math.floor(v), fu = u - Math.floor(u) - 0.5, fv = v - Math.floor(v) - 0.5, over = ((a % 2) + 2) % 2, w = Math.sqrt(Math.max(0, 1 - 3.6 * fu * fu)), e = Math.sqrt(Math.max(0, 1 - 3.6 * fv * fv)), warp = w * (over ? 1 - 1.5 * fv * fv : 0.45 - fv * fv), weft = e * (over ? 0.45 - fu * fu : 1 - 1.5 * fu * fu); const rip = (Math.floor(u) & 7) === 0 && over ? 0.35 : (Math.floor(v) & 7) === 0 && !over ? 0.35 : 0; h[i] = Math.max(warp, weft) + rip * Math.max(w, e) + n2[i] * 0.16 + n1[i] * 0.10; r[i] = n3[i] * 0.3 + n2[i] * 0.4 - h[i] * 0.25; } }
  const weave = pack(N, h, 1.1, r);
  N = 512; h = new Float32Array(N * N); r = new Float32Array(N * N); { const w1 = noise(N, 9, 21), w2 = noise(N, 9, 22), at = (g, x, y) => g[(((y % N) + N) % N) * N + (((x % N) + N) % N)], L = [[7, 1, 31], [13, 0.62, 32], [27, 0.36, 33], [54, 0.20, 34]].map(([f, a, s]) => [noise(N, f, s), a]), fine = noise(N, 170, 41), low = noise(N, 5, 42), mid = noise(N, 22, 43); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, X = x + Math.round(w1[i] * 26), Y = y + Math.round(w2[i] * 26); let s = 0; for (const [g, a] of L) { const v = at(g, X, Y), q = 1 - Math.abs(v); s += a * (q * q * q * 0.8 + v * 0.25); } h[i] = s + fine[i] * 0.05; r[i] = low[i] * 0.55 + mid[i] * 0.45 + fine[i] * 0.3; } }
  /* 折痕是一次像素级取样，磨一遍去掉台阶 */
  { const c = h.slice(); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) s += c[((y + j + N) % N) * N + (x + k + N) % N] * (j && k ? 1 : j || k ? 2 : 4); h[y * N + x] = s / 16; } }
  return (cache = { weave, crinkle: pack(N, h, 3.2, r) });
}
