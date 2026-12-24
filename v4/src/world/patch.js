/* 局部高精度高度补丁（跳台、半管）：叠加在主网格上，写着“这里比主网格高多少”。物理（Terrain.sample）和着色器（terrain_glsl.js 的 kH）读同一份。
   一块补丁是沿 (dx,dz) 方向的长方形：格点 (i, j) 在 t = t0 + i·0.25、s = s0 + j·cs，世界坐标 = (x + dx·s − dz·t, z + dz·s + dx·t)。跳台 cs 是 0.25；半管顺着管子变化很慢，cs 用 0.5。
   超大跳台的台口只有 32 行，放在跳台那几块底下空着的地方（row 是起始行）。
   补丁并排放进细节贴图 tD 一直空着的第四通道（512×512 半精度），所以不多占贴图和采样器：每块从第 col 列开始。
   半管那块还带一份雪面涂改（paint）：管内、平台和进出的路按压过的雪算，物理和画面同时生效。
   数据由 tools/world/kickers.mjs 生成；没有 patch.bin 时整套地形照旧能用。 */
export const PATCH_CELL = 0.25, PATCH_MAX = 5;
const w4 = new Float64Array(4), v4 = new Float64Array(4), a4 = new Float64Array(4), b4 = new Float64Array(4);
const bw = (t, w, d) => { const t2 = t * t, t3 = t2 * t, s = 1 - t; w[0] = s * s * s / 6; w[1] = (3 * t3 - 6 * t2 + 4) / 6; w[2] = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6; w[3] = t3 / 6; d[0] = -s * s / 2; d[1] = (3 * t2 - 4 * t) / 2; d[2] = (-3 * t2 + 2 * t + 1) / 2; d[3] = t2 / 2; };
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Patch {
  constructor(u8) {
    const n = new DataView(u8.buffer, u8.byteOffset, 4).getUint32(0, true), h = (this.head = JSON.parse(new TextDecoder().decode(u8.subarray(4, 4 + n)))); this.w = h.w; this.l = h.l; this.s0 = h.s0; this.t0 = h.t0; this.items = h.items; this.kickers = h.kickers; this.pipe = h.pipe || null; this.big = h.big || null;
    const q = new Int16Array(u8.slice(4 + n).buffer); this.a = new Float32Array(q.length); for (let i = 0; i < q.length; i++) this.a[i] = q[i] / 1000;
    let col = 0, off = 0; this.list = [...h.items.map(([x, z, dx, dz]) => ({ x, z, dx, dz, w: h.w, l: h.l, s0: h.s0, t0: h.t0, cs: PATCH_CELL })), ...(h.pipe ? [h.pipe.grid] : []), ...(h.big ? [h.big] : [])].map((g) => {
      const p = { row: 0, col, ...g, off, box: [1e9, 1e9, -1e9, -1e9], lo: 0, hi: 0 }, r = p.box; if (!p.row) col += g.w; off += g.w * g.l; for (let i = p.off; i < off; i++) { if (this.a[i] < p.lo) p.lo = this.a[i]; if (this.a[i] > p.hi) p.hi = this.a[i]; }
      for (const s of [g.s0, g.s0 + (g.l - 1) * g.cs]) for (const t of [g.t0, g.t0 + (g.w - 1) * PATCH_CELL]) { const X = g.x + g.dx * s - g.dz * t, Z = g.z + g.dz * s + g.dx * t; r[0] = Math.min(r[0], X); r[1] = Math.min(r[1], Z); r[2] = Math.max(r[2], X); r[3] = Math.max(r[3], Z); } return p; });
    if (this.list.length > PATCH_MAX || col > 512 || this.list.some((p) => p.row + p.l > 512 || (p.row && this.list.some((q) => !q.row && q.col < p.col + p.w && p.col < q.col + q.w && q.l > p.row)))) throw new Error('补丁放不进细节贴图');
    this.box = [0, 1, 2, 3].map((k) => (k < 2 ? Math.min : Math.max)(...this.list.map((p) => p.box[k])));
  }
  /* 把高度差和梯度加进 o {h, gx, gz} */
  add(x, z, o) {
    const r = this.box; if (x < r[0] || z < r[1] || x > r[2] || z > r[3]) return;
    for (const p of this.list) {
      const { dx, dz } = p, X = x - p.x, Z = z - p.z, u = (-X * dz + Z * dx - p.t0) / PATCH_CELL, v = (X * dx + Z * dz - p.s0) / p.cs; if (u < 1 || v < 1 || u >= p.w - 2 || v >= p.l - 2) continue;
      const i = Math.floor(u), j = Math.floor(v); bw(u - i, w4, a4); bw(v - j, v4, b4); let h = 0, gt = 0, gs = 0;
      for (let b = 0; b < 4; b++) { const row = p.off + (j - 1 + b) * p.w + i - 1; let q = 0, d = 0; for (let a = 0; a < 4; a++) { const c = this.a[row + a]; q += c * w4[a]; d += c * a4[a]; } h += q * v4[b]; gt += d * v4[b]; gs += q * b4[b]; }
      gt /= PATCH_CELL; gs /= p.cs; o.h += h; o.gx += gs * dx - gt * dz; o.gz += gs * dz + gt * dx;
    }
  }
  /* 在不在半管里（含进出口和平台）：窄沟那套阻尼和领路不管这里 */
  inPipe(x, z) { return !!this.pipe && paintAt(this.pipe, x, z) > 0.3; }
  /* 写进 512×512×4 细节数组的第四通道 */
  bake(D, n = 512) { for (const p of this.list) for (let j = 0; j < p.l; j++) for (let i = 0; i < p.w; i++) D[((p.row + j) * n + p.col + i) * 4 + 3] = this.a[p.off + j * p.w + i]; }
  /* 半管一带改成压过的雪：没有风蚀、冰、深粉、露岩和树。M 是两组 4 通道遮罩，n 每边格数，[x0, z0, x1, z1] 只改这个范围 */
  paint(M, n, cell, half, x0 = -half, z0 = -half, x1 = half, z1 = half) { if (this.pipe) paintPipe(this.pipe, M, n, cell, half, x0, z0, x1, z1); }
}
/* 雪面涂改的权重：wide 是每段的半宽 [[s, 半宽], …]，边上 5 m 淡出 */
export function paintAt(P, x, z) { const g = P.grid, X = x - g.x, Z = z - g.z, s = X * g.dx + Z * g.dz, t = Math.abs(-X * g.dz + Z * g.dx), W = P.paint, e = W.length - 1; if (s < W[0][0] || s > W[e][0]) return 0; let i = 0; while (i < e - 1 && s > W[i + 1][0]) i++; const w = W[i][1] + (W[i + 1][1] - W[i][1]) * smooth(W[i][0], W[i + 1][0], s); return smooth(w + 2.5, w - 2.5, t) * smooth(W[0][0], W[0][0] + 8, s) * smooth(W[e][0], W[e][0] - 8, s); }
export function paintPipe(P, M, n, cell, half, x0, z0, x1, z1) {
  const g = P.grid, R = 260, c = (v) => Math.max(0, Math.min(n - 1, Math.floor((v + half) / cell))); for (let j = c(Math.max(z0, g.z - R)); j <= c(Math.min(z1 - .01, g.z + R)); j++) for (let i = c(Math.max(x0, g.x - R)); i <= c(Math.min(x1 - .01, g.x + R)); i++) {
    const k = paintAt(P, (i + .5) * cell - half, (j + .5) * cell - half); if (k <= 0) continue; const q = (j * n + i) * 4, a = M[0], b = M[1]; a[q] += (255 - a[q]) * k; for (const m of [1, 2, 3]) a[q + m] *= 1 - k; for (const m of [0, 1, 2]) b[q + m] *= 1 - k; }
}

/* 着色器用的量；three 的向量类由调用方给，本文件不依赖 three */
export function patchUniforms(P, V4) {
  const p = P && P.pipe;  const v = (a) => new V4(...a), arr = (f) => ({ value: Array.from({ length: PATCH_MAX }, (_, i) => v(P && P.list[i] ? f(P.list[i]) : [0, 0, 0, 0])) }); return { uK: arr((p) => [p.x, p.z, p.dx, p.dz]), uKs: arr((p) => [p.s0, p.t0, p.w, p.l]), uKc: arr((p) => [p.col, 1 / p.cs, p.cs === PATCH_CELL ? 0 : 1, p.row]), uKb: { value: v(P ? P.box : [0, 0, 0, 0]) }, /* 半管：位置朝向；管底半宽、弧半径、沿口、管长（弧半径 0 = 没有半管） */ uPk: { value: v(p ? [p.grid.x, p.grid.z, p.grid.dx, p.grid.dz] : [0, 0, 1, 0]) }, uPi: { value: v(p ? [p.flat / 2, p.r, p.rim, p.len] : [0, 0, 0, 0]) }, /* 沿口高度、每米降多少、深 */ uPl: { value: v(p ? [p.lip[0], p.lip[1], p.depth, 0] : [0, 0, 0, 0]) } };
}
