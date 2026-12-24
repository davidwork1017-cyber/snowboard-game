/* 超大跳台：半管西边 90 m，按住 W 直着滑，滞空约 2 秒，给两周空翻用。
   大形（助滑、过渡弧、平台、落坡、缓冲）在地形块解压后直接换进 2 m 主网格；台口最后 7 m 另有一块 0.25 m 补丁（tools/world/kickers.mjs 生成），不然主网格会把台口磨平。
   坐标：s 沿跳的方向（台口 = 0），t 往右。截面是拿真实物理试滑挑出来的：四个流派直滑滞空都在 1.9–2.2 秒，蹬起来做动作也落在坡中段，
   起跳慢到 17.5 m/s 仍能飞过平台。改了下面任何一个数，都要重跑 kickers.mjs 和 test/sim/bigair.test.mjs。 */
const D = 180 / Math.PI;
export const BIG = { x: -2396.8, z: 8.4, heading: 0.27, y: 574.41, lip: 3.26, inrun: 23.61, R: 39.57, step: -0.35, deck: 8.79, table: 20.49, land: 31.10, end: 53.9, R2: 70, out: 14, s0: -60.3, s1: 100, start: -56.3 };
export const BIG_DIR = [Math.sin(BIG.heading), -Math.cos(BIG.heading)];
const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const A = BIG.lip / D, SL = Math.tan(BIG.inrun / D), CX = BIG.R * Math.sin(A), XS = BIG.R * (Math.sin(A) + Math.sin(BIG.inrun / D)), arc = (s) => BIG.R * Math.cos(A) - Math.sqrt(BIG.R ** 2 - (s + CX) ** 2), DT = .25;
/* 台口以后：平台 → 用 8 m 揉圆 → 落坡 → 半径 70 m 的弧接到缓冲段 */
const TAB = (() => { const o = []; let y = 0; for (let x = 0; x <= 130; x += DT) { o.push(y); let g; if (x < .75) g = BIG.step / .75 + Math.tan(BIG.deck / D); else if (x < BIG.end) g = Math.tan((BIG.deck + (BIG.land - BIG.deck) * sm(BIG.table - 4, BIG.table + 4, x)) / D); else g = Math.tan(Math.max(BIG.out, BIG.land - (x - BIG.end) / BIG.R2 * D) / D); y -= g * DT; } return o; })();
/* 中线高度（绝对高度，米） */
export const bigY = (s) => BIG.y + (s < -XS ? arc(-XS) + (-XS - s) * SL : s <= 0 ? arc(s) : TAB[Math.min(TAB.length - 1, Math.round(s / DT))]);
export const bigAt = (s, t = 0) => [BIG.x + BIG_DIR[0] * s - BIG_DIR[1] * t, BIG.z + BIG_DIR[1] * s + BIG_DIR[0] * t];
const box = (r, half, cell, n) => [Math.max(0, Math.floor((BIG.x - 75 + half) / cell)), Math.min(n, Math.ceil((BIG.x + 75 + half) / cell)), Math.max(0, Math.floor((BIG.z - 145 + half) / cell)), Math.min(n, Math.ceil((BIG.z + 95 + half) / cell))].map((v, i) => (r ? (i % 2 ? Math.min : Math.max)(v, Math.round((r[i] + half) / cell)) : v));
/* 换进主网格的一块；r = [x0, x1, z0, z1]。每个样本只看自己原来的高度，分块取和一次取全结果一样 */
export function addBig(H, N, cell, half, r) {
  const [i0, i1, j0, j1] = box(r, half, cell, N), [dx, dz] = BIG_DIR;
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
    const X = (i + .5) * cell - half - BIG.x, Z = (j + .5) * cell - half - BIG.z, s = X * dx + Z * dz, t = Math.abs(-X * dz + Z * dx); if (s < BIG.s0 - 14 || s > BIG.s1 + 30 || t > 32) continue;
    const k = j * N + i, d = bigY(Math.max(-90, Math.min(125, s))) - H[k], w = s < -4 ? 5.5 : 6.5 + 3 * sm(5, 30, s); H[k] += d * (1 - sm(w, w + 3 + Math.abs(d) * 2.4, t)) * sm(BIG.s0 - 14, BIG.s0, s) * (1 - sm(BIG.s1, BIG.s1 + 30, s));
  }
}
/* 雪面改成压过的：没有风蚀、冰、深粉、露岩和树 */
export function paintBig(M, n, cell, half, r) {
  const [i0, i1, j0, j1] = box(r, half, cell, n), [dx, dz] = BIG_DIR;
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
    const X = (i + .5) * cell - half - BIG.x, Z = (j + .5) * cell - half - BIG.z, s = X * dx + Z * dz, w = (1 - sm(11, 17, Math.abs(-X * dz + Z * dx))) * sm(BIG.s0 - 20, BIG.s0 - 8, s) * (1 - sm(BIG.s1 + 25, BIG.s1 + 45, s)); if (w <= 0) continue;
    const q = (j * n + i) * 4, a = M[0], b = M[1]; a[q] += (255 - a[q]) * w; for (const c of [1, 2, 3]) a[q + c] *= 1 - w; for (const c of [0, 1, 2]) b[q + c] *= 1 - w;
  }
}
/* 台口补丁：32 行 × 88 列，放进细节贴图里跳台那几块底下空着的 32 行。T 的主网格里要已经有大形 */
export function bigLip(T) {
  const w = 88, l = 32, s0 = -4.5, t0 = -w / 8 + .125, a = new Int16Array(w * l);
  for (let j = 0; j < l; j++) for (let i = 0; i < w; i++) { const s = s0 + j * .25, t = t0 + i * .25, [x, z] = bigAt(s, t); a[j * w + i] = Math.round((bigY(s) - T.height(x, z)) * (1 - sm(5.5, 8, Math.abs(t))) * sm(s0 + .25, s0 + 1.6, s) * (1 - sm(s0 + 6, s0 + 7.2, s)) * 1000); }
  return { grid: { x: BIG.x, z: BIG.z, dx: BIG_DIR[0], dz: BIG_DIR[1], w, l, s0, t0, cs: .25, col: 0, row: 480 }, data: a };
}
