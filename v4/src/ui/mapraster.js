/* 地图底图：由高度和雪质数据算出晕渲、着色、等高线。纯 JS，浏览器和 Node 通用，不碰 DOM。
   着色按滑雪地图的习惯：雪白、林绿、岩灰、冰青，光从左上来；等高线 20 m 一条，100 m 加粗。 */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), mix = (a, b, f) => a + (b - a) * f, sm = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* 取一张 n×n 的粗网格：高度 + 七个通道（压实、冰、风蚀、露岩、林、湖、天空可见度，都是 0..1） */
export function sampleGrid(T, n = 1536) {
  const b = T.bounds, x0 = b.x0 ?? b.minX, z0 = b.z0 ?? b.minZ, size = (b.x1 ?? b.maxX) - x0, c = size / n, h = new Float32Array(n * n), m = {}; for (const k of ['groom', 'ice', 'wind', 'rock', 'tree', 'lake', 'sky']) m[k] = new Uint8Array(n * n);
  const fast = T.H && T.M && T.H.length === 3072 * 3072 && T.M[0].length === 1536 * 1536 * 4 && 1536 % n === 0;
  if (fast) { // 直接读主网格，比逐点插值快几十倍
    const s = 1536 / n, w = T.meta.lakes || [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const o = j * n + i, a = 2 * s * i + s - 1, d = 2 * s * j + s - 1, p = d * 3072 + a; h[o] = (T.H[p] + T.H[p + 1] + T.H[p + 3072] + T.H[p + 3073]) / 4;
      const q = ((j * s + (s >> 1)) * 1536 + i * s + (s >> 1)) * 4, A = T.M[0], B = T.M[1]; m.groom[o] = A[q]; m.ice[o] = A[q + 1]; m.wind[o] = A[q + 2]; m.rock[o] = B[q]; m.tree[o] = B[q + 1]; m.sky[o] = B[q + 3];
      if (T.patch) { const e = { h: 0, gx: 0, gz: 0 }; T.patch.add(x0 + (i + 0.5) * c, z0 + (j + 0.5) * c, e); h[o] += e.h; } // 半管、跳台
      for (const l of w) if (Math.abs(h[o] - l.level) < 0.05) { const x = x0 + (i + 0.5) * c, z = z0 + (j + 0.5) * c; if (x > l.x0 && x < l.x1 && z > l.z0 && z < l.z1) m.lake[o] = 255; }
    }
  } else {
    const s = {}; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = j * n + i, x = x0 + (i + 0.5) * c, z = z0 + (j + 0.5) * c; h[o] = T.height(x, z); T.surface(x, z, s); const t = s.type; m.groom[o] = t === 'groomed' ? 255 : 0; m.ice[o] = t === 'ice' ? 255 : 0; m.wind[o] = t === 'windpack' ? 255 : 0; m.rock[o] = t === 'rock' ? 255 : 0; m.lake[o] = t === 'lake' ? 255 : 0; m.sky[o] = 255; m.tree[o] = T.mask ? T.mask(5, x, z) * 255 : 0; }
  }
  return { n, cell: c, x0, z0, size, h, ...m };
}

/* 着色到 RGBA。按行分块调用（j0..j1），好让主线程喘气 */
export function shade(G, out, j0 = 0, j1 = G.n) {
  const { n, cell, h } = G, L = [[-0.52, 0.62, -0.58, 0.72], [-0.85, 0.45, 0.28, 0.16], [0.3, 0.5, -0.8, 0.12]]; // 主光 + 两束辅光，免得背光坡一片死黑
  for (let j = j0; j < j1; j++) for (let i = 0; i < n; i++) {
    const o = j * n + i, l = i ? o - 1 : o, r = i < n - 1 ? o + 1 : o, u = j ? o - n : o, d = j < n - 1 ? o + n : o, gx = (h[r] - h[l]) / (2 * cell) * 1.35, gz = (h[d] - h[u]) / (2 * cell) * 1.35, k = 1 / Math.sqrt(1 + gx * gx + gz * gz);
    let s = 0; for (const a of L) s += a[3] * Math.max(0, (-gx * a[0] + a[1] - gz * a[2]) * k); const flat = 0.62 * 0.72 + 0.45 * 0.16 + 0.5 * 0.12, v = s / flat; // 平地 = 1
    const ao = mix(0.86, 1, G.sky[o] / 255), rock = sm(0.3, 0.75, G.rock[o] / 255), tree = sm(0.06, 0.55, G.tree[o] / 255), ice = sm(0.25, 0.7, G.ice[o] / 255), gr = G.groom[o] / 255;
    const t = v < 1 ? sm(0.12, 1, v) : 1, hi = sm(1, 1.45, v);
    let R = mix(142, 240, t), g = mix(166, 244, t), B = mix(194, 247, t); R = mix(R, 253, hi); g = mix(g, 253, hi); B = mix(B, 252, hi); // 雪：阴面偏蓝，阳面近白
    if (ice > 0) { R = mix(R, mix(112, 205, t), ice * 0.8); g = mix(g, mix(163, 232, t), ice * 0.8); B = mix(B, mix(190, 240, t), ice * 0.8); }
    if (tree > 0) { R = mix(R, mix(70, 158, t) + hi * 14, tree * 0.86); g = mix(g, mix(100, 186, t) + hi * 12, tree * 0.86); B = mix(B, mix(96, 165, t) + hi * 8, tree * 0.86); }
    if (rock > 0) { R = mix(R, mix(98, 190, t) + hi * 20, rock * 0.85); g = mix(g, mix(104, 186, t) + hi * 20, rock * 0.85); B = mix(B, mix(116, 182, t) + hi * 18, rock * 0.85); }
    if (gr > 0.05) { R = mix(R, mix(170, 255, t), gr * 0.8); g = mix(g, mix(192, 255, t), gr * 0.8); B = mix(B, mix(214, 255, t), gr * 0.8); }
    if (G.lake[o]) { R = 178; g = 210; B = 228; }
    const p = o * 4; out[p] = R * ao; out[p + 1] = g * ao; out[p + 2] = B * mix(0.93, 1, G.sky[o] / 255); out[p + 3] = 255;
  }
  return out;
}

/* 等高线：在降采样后的网格上走 marching squares，连成折线。返回 [{h, pts:Float32Array(x,z,…)}] */
export function contours(G, step, every) { const it = contourSteps(G, step, every); for (;;) { const r = it.next(); if (r.done) return r.value; } }
/* 同上，但每算完一条高度就让出一次，浏览器里分帧跑 */
export function* contourSteps(G, step = 20, every = 3) {
  const s = every, m = Math.floor(G.n / s), a = new Float32Array(m * m), c = G.cell * s;
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { let v = 0; for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) v += G.h[(j * s + y) * G.n + i * s + x]; a[j * m + i] = v / (s * s); }
  const f = blur(a, m), X = (i) => G.x0 + (i + 0.5) * c, Z = (j) => G.z0 + (j + 0.5) * c; let lo = Infinity, hi = -Infinity; for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const out = [];
  for (let L = Math.ceil(lo / step) * step; L <= hi; L += step) {
    const lv = L + 1e-3, seg = new Map(), pt = new Map(), link = (p, q) => { for (const [u, w] of [[p, q], [q, p]]) { const e = seg.get(u); if (e) e.push(w); else seg.set(u, [w]); } };
    const hx = (i, j) => { const k = (j * m + i) * 2; if (!pt.has(k)) { const p = f[j * m + i], q = f[j * m + i + 1]; pt.set(k, [X(i + (lv - p) / (q - p)), Z(j)]); } return k; }, vx = (i, j) => { const k = (j * m + i) * 2 + 1; if (!pt.has(k)) { const p = f[j * m + i], q = f[j * m + m + i]; pt.set(k, [X(i), Z(j + (lv - p) / (q - p))]); } return k; };
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < m - 1; i++) {
      const o = j * m + i, A = f[o] > lv, B = f[o + 1] > lv, C = f[o + m + 1] > lv, D = f[o + m] > lv, k = A + 2 * B + 4 * C + 8 * D; if (k === 0 || k === 15) continue; const t = () => hx(i, j), b = () => hx(i, j + 1), l = () => vx(i, j), r = () => vx(i + 1, j);
      if (k === 1 || k === 14) link(t(), l()); else if (k === 2 || k === 13) link(t(), r()); else if (k === 4 || k === 11) link(r(), b()); else if (k === 8 || k === 7) link(l(), b()); else if (k === 3 || k === 12) link(l(), r()); else if (k === 6 || k === 9) link(t(), b()); else if (k === 5) { link(t(), r()); link(l(), b()); } else { link(t(), l()); link(r(), b()); }
    }
    const used = new Set(), walk = (k0) => { const p = [k0]; used.add(k0); for (let k = k0; ;) { const nx = seg.get(k).find((q) => !used.has(q)); if (nx === undefined) { if (p.length > 2 && seg.get(k).includes(k0)) p.push(k0); break; } used.add(nx); p.push(nx); k = nx; } return p; };
    const put = (p) => { if (p.length < 6) return; const q = new Float32Array(p.length * 2); p.forEach((k, i) => { const e = pt.get(k); q[i * 2] = e[0]; q[i * 2 + 1] = e[1]; }); out.push({ h: L, pts: q }); };
    for (const [k, e] of seg) if (e.length === 1 && !used.has(k)) put(walk(k)); for (const k of seg.keys()) if (!used.has(k)) put(walk(k)); yield;
  }
  return out;
}
function blur(a, m) { const o = new Float32Array(a.length), W = [1, 2, 1]; for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { let s = 0, w = 0; for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) { const p = i + x, q = j + y; if (p < 0 || q < 0 || p >= m || q >= m) continue; const k = W[x + 1] * W[y + 1]; s += a[q * m + p] * k; w += k; } o[j * m + i] = s / w; } return o; }

/* 把等高线切成 grid×grid 块，画图时只画视野内的。每块分粗细两组折线 */
export function tileContours(list, G, grid = 8) {
  const T = Array.from({ length: grid * grid }, () => ({ major: [], minor: [] })), w = G.size / grid, id = (x, z) => clamp(Math.floor((z - G.z0) / w), 0, grid - 1) * grid + clamp(Math.floor((x - G.x0) / w), 0, grid - 1);
  for (const c of list) { const key = Math.round(c.h) % 100 === 0 ? 'major' : 'minor', p = c.pts; let cur = [p[0], p[1]], t = id(p[0], p[1]); for (let i = 2; i < p.length; i += 2) { const k = id(p[i], p[i + 1]); cur.push(p[i], p[i + 1]); if (k !== t || i === p.length - 2) { T[t][key].push(cur); cur = [p[i], p[i + 1]]; t = k; } } }
  return T;
}
/* 等高线数字的位置：取 100 m 线上较直、朝向合适的地方 */
export function contourLabels(list, gap = 1500) {
  const out = []; for (const c of list) { if (Math.round(c.h) % 100 || c.pts.length < 160) continue; const p = c.pts; let d = gap * 0.5; for (let i = 12; i < p.length - 12; i += 2) { d += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); if (d < gap) continue; const ax = p[i] - p[i - 12], az = p[i + 1] - p[i - 11], bx = p[i + 12] - p[i], bz = p[i + 13] - p[i + 1], dot = (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1); if (dot < 0.93) continue; let a = Math.atan2(az + bz, ax + bx); if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI; out.push({ h: c.h, x: p[i], z: p[i + 1], a }); d = 0; } }
  return out;
}
