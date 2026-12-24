/* 地图底图不占长帧。原来进游戏 1.2 秒后一口气采 1536×1536 个点，等高线开头那一步和每条线也不让出，主线程一次停几十到上百毫秒。
   这里换掉 MapData 的 _run：同样的算法拆成小段，后台准备时每帧只做几毫秒；玩家已经打开地图在等，就照原来的大片赶。
   gridSteps、lineSteps 和 ui/mapraster.js 的 sampleGrid、contourSteps 是同一套公式，只多了让出的地方，结果逐字节一样，test/app/mapslice.test.mjs 核对；改了那边要同步改这里。 */
import { sampleGrid, shade, tileContours, contourLabels } from '../ui/mapraster.js';
const KEYS = ['groom', 'ice', 'wind', 'rock', 'tree', 'lake', 'sky'];
export function* gridSteps(T, n = 1536) {
  const fast = T.H && T.M && T.H.length === 3072 * 3072 && T.M[0].length === 1536 * 1536 * 4 && 1536 % n === 0; if (!fast) return sampleGrid(T, n);
  const b = T.bounds, x0 = b.x0 ?? b.minX, z0 = b.z0 ?? b.minZ, size = (b.x1 ?? b.maxX) - x0, c = size / n, h = new Float32Array(n * n), m = {}, s = 1536 / n, w = T.meta.lakes || [], e = { h: 0, gx: 0, gz: 0 }; for (const k of KEYS) m[k] = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const o = j * n + i, d = 2 * s * j + s - 1, p = d * 3072 + 2 * s * i + s - 1; h[o] = (T.H[p] + T.H[p + 1] + T.H[p + 3072] + T.H[p + 3073]) / 4;
      const q = ((j * s + (s >> 1)) * 1536 + i * s + (s >> 1)) * 4, A = T.M[0], B = T.M[1]; m.groom[o] = A[q]; m.ice[o] = A[q + 1]; m.wind[o] = A[q + 2]; m.rock[o] = B[q]; m.tree[o] = B[q + 1]; m.sky[o] = B[q + 3];
      if (T.patch) { e.h = e.gx = e.gz = 0; T.patch.add(x0 + (i + 0.5) * c, z0 + (j + 0.5) * c, e); h[o] += e.h; }
      for (const l of w) if (Math.abs(h[o] - l.level) < 0.05) { const x = x0 + (i + 0.5) * c, z = z0 + (j + 0.5) * c; if (x > l.x0 && x < l.x1 && z > l.z0 && z < l.z1) m.lake[o] = 255; }
    } if (j % 2 === 1) yield;
  }
  return { n, cell: c, x0, z0, size, h, ...m };
}
export function* lineSteps(G, step = 20, every = 3) {
  const s = every, m = Math.floor(G.n / s), a = new Float32Array(m * m), f = new Float32Array(m * m), c = G.cell * s, W = [1, 2, 1];
  for (let j = 0; j < m; j++) { for (let i = 0; i < m; i++) { let v = 0; for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) v += G.h[(j * s + y) * G.n + i * s + x]; a[j * m + i] = v / (s * s); } if (j % 4 === 3) yield; }
  for (let j = 0; j < m; j++) { for (let i = 0; i < m; i++) { let s = 0, w = 0; for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) { const p = i + x, q = j + y; if (p < 0 || q < 0 || p >= m || q >= m) continue; const k = W[x + 1] * W[y + 1]; s += a[q * m + p] * k; w += k; } f[j * m + i] = s / w; } if (j % 4 === 3) yield; }
  const X = (i) => G.x0 + (i + 0.5) * c, Z = (j) => G.z0 + (j + 0.5) * c; let lo = Infinity, hi = -Infinity; for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; } yield;
  const out = [];
  for (let L = Math.ceil(lo / step) * step; L <= hi; L += step) {
    const lv = L + 1e-3, seg = new Map(), pt = new Map(), link = (p, q) => { for (const [u, w] of [[p, q], [q, p]]) { const e = seg.get(u); if (e) e.push(w); else seg.set(u, [w]); } };
    const hx = (i, j) => { const k = (j * m + i) * 2; if (!pt.has(k)) { const p = f[j * m + i], q = f[j * m + i + 1]; pt.set(k, [X(i + (lv - p) / (q - p)), Z(j)]); } return k; }, vx = (i, j) => { const k = (j * m + i) * 2 + 1; if (!pt.has(k)) { const p = f[j * m + i], q = f[j * m + m + i]; pt.set(k, [X(i), Z(j + (lv - p) / (q - p))]); } return k; };
    for (let j = 0; j < m - 1; j++) { for (let i = 0; i < m - 1; i++) {
      const o = j * m + i, A = f[o] > lv, B = f[o + 1] > lv, C = f[o + m + 1] > lv, D = f[o + m] > lv, k = A + 2 * B + 4 * C + 8 * D; if (k === 0 || k === 15) continue; const t = () => hx(i, j), b = () => hx(i, j + 1), l = () => vx(i, j), r = () => vx(i + 1, j);
      if (k === 1 || k === 14) link(t(), l()); else if (k === 2 || k === 13) link(t(), r()); else if (k === 4 || k === 11) link(r(), b()); else if (k === 8 || k === 7) link(l(), b()); else if (k === 3 || k === 12) link(l(), r()); else if (k === 6 || k === 9) link(t(), b()); else if (k === 5) { link(t(), r()); link(l(), b()); } else { link(t(), l()); link(r(), b()); }
    } if (j % 16 === 15) yield; }
    const used = new Set(), walk = (k0) => { const p = [k0]; used.add(k0); for (let k = k0; ;) { const nx = seg.get(k).find((q) => !used.has(q)); if (nx === undefined) { if (p.length > 2 && seg.get(k).includes(k0)) p.push(k0); break; } used.add(nx); p.push(nx); k = nx; } return p; };
    const put = (p) => { if (p.length < 6) return; const q = new Float32Array(p.length * 2); p.forEach((k, i) => { const e = pt.get(k); q[i * 2] = e[0]; q[i * 2 + 1] = e[1]; }); out.push({ h: L, pts: q }); };
    for (const [k, e] of seg) if (e.length === 1 && !used.has(k)) { put(walk(k)); yield; } for (const k of seg.keys()) if (!used.has(k)) { put(walk(k)); yield; } yield;
  }
  return out;
}
/* 切块、数字位置都是逐条线独立算的，分批调原函数再按序接起来 */
export function* cutSteps(list, G) { const cut = tileContours([], G, 8), labels = []; for (let i = 0; i < list.length; i += 6) { const part = list.slice(i, i + 6); tileContours(part, G, 8).forEach((q, k) => { for (const n of ['major', 'minor']) for (const l of q[n]) cut[k][n].push(l); }); labels.push(...contourLabels(part)); yield; } return [cut, labels]; }
const frame = () => new Promise((k) => (document.hidden ? setTimeout(k, 0) : requestAnimationFrame(() => k())));
export function sliceMap(D) {
  let rush = false, runs = 0; const pre = D.prepare;
  /* 不带参数是后台准备；打开地图时带着片长来：已有底图 7，还没有 24（按 60 走，玩家在等，正在跑的那次也跟着加快） */
  D.prepare = function (ms = 3) { if (ms > 10) rush = true; return pre.call(this, ms); };
  D._run = async function (ms) {
    const T = this.T, me = ++runs; let t = performance.now(); /* 玩家在等图时一片 60 ms：总时间不比原来长，最长的停顿比原来采样那一下短 */ const rest = async () => { if (performance.now() - t > (rush ? 60 : ms)) { await frame(); t = performance.now(); } }, all = async (it, free) => { for (;;) { const r = it.next(); if (r.done) return r.value; if (!(rush && free)) await rest(); } };
    const G = await all(gridSteps(T), true), n = G.n, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true }); await rest(); const px = new Uint8ClampedArray(n * n * 4); await rest();
    for (let j = 0; j < n; j += 2) { shade(G, px, j, j + 2); await rest(); } for (let j = 0; j < n; j += 64) { x.putImageData(new ImageData(px.subarray(j * n * 4, (j + 64) * n * 4), n, 64), 0, j); await rest(); }
    const list = await all(lineSteps(G, 20, 3)); await rest(); const [cut, labels] = await all(cutSteps(list, G)), tiles = [];
    const path = async (l) => { const p = new Path2D(); for (const s of l) { p.moveTo(s[0], s[1]); for (let i = 2; i < s.length; i += 2) p.lineTo(s[i], s[i + 1]); await rest(); } return p; }; for (const q of cut) tiles.push({ major: await path(q.major), minor: await path(q.minor) });
    let areas = this.areas; if (!areas) { const a = {}; if (T.region) for (let j = 0; j < 48; j++) { for (let i = 0; i < 48; i++) { const X = G.x0 + (i + 0.5) * G.size / 48, Z = G.z0 + (j + 0.5) * G.size / 48, r = T.region(X, Z), q = (a[r.id] ||= [0, 0, 0]); q[0] += X; q[1] += Z; q[2]++; } await rest(); } areas = Object.entries(a).map(([id, q]) => ({ id, x: q[0] / q[2], z: q[1] / q[2] })); }
    if (me === runs) rush = false; if (me < (this.shown || 0)) return; this.shown = me; /* 后开始的已经好了，不拿旧的盖 */
    this.areas = areas; this.labels = labels; this.G = { x0: G.x0, z0: G.z0, size: G.size }; this.img = c; this.tiles = tiles; this.ready = true; if (this.onReady) this.onReady();
  };
}
