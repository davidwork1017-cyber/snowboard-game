/* 局部高精度高度补丁（跳台）：0.25 m 一格，叠加在主网格上，写着“这里比主网格高多少”。物理（Terrain.sample）和着色器（terrain_glsl.js 的 kH）读同一份。
   一个补丁是沿 (dx,dz) 方向的长方形：格点 (i, j) 在 t = t0 + i·格、s = s0 + j·格，世界坐标 = (x + dx·s − dz·t, z + dz·s + dx·t)。
   三个补丁并排放进细节贴图 tD 一直空着的第四通道（512×512 半精度），所以不多占贴图和采样器：第 q 个从 u = q·w 列开始。
   数据由 tools/world/kickers.mjs 生成；没有 patch.bin 时整套地形照旧能用。 */
export const PATCH_CELL = 0.25, PATCH_MAX = 4;
const w4 = new Float64Array(4), v4 = new Float64Array(4), a4 = new Float64Array(4), b4 = new Float64Array(4);
const bw = (t, w, d) => { const t2 = t * t, t3 = t2 * t, s = 1 - t; w[0] = s * s * s / 6; w[1] = (3 * t3 - 6 * t2 + 4) / 6; w[2] = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6; w[3] = t3 / 6; d[0] = -s * s / 2; d[1] = (3 * t2 - 4 * t) / 2; d[2] = (-3 * t2 + 2 * t + 1) / 2; d[3] = t2 / 2; };

export class Patch {
  constructor(u8) {
    const n = new DataView(u8.buffer, u8.byteOffset, 4).getUint32(0, true), h = (this.head = JSON.parse(new TextDecoder().decode(u8.subarray(4, 4 + n)))); this.w = h.w; this.l = h.l; this.s0 = h.s0; this.t0 = h.t0; this.items = h.items; this.kickers = h.kickers;
    if (h.items.length > PATCH_MAX || h.items.length * h.w > 512 || h.l > 512) throw new Error('补丁放不进细节贴图');
    const q = new Int16Array(u8.slice(4 + n).buffer); this.a = new Float32Array(q.length); for (let i = 0; i < q.length; i++) this.a[i] = q[i] / 1000;
    const r = this.box = [1e9, 1e9, -1e9, -1e9]; for (const [x, z, dx, dz] of h.items) for (const s of [h.s0, h.s0 + (h.l - 1) * PATCH_CELL]) for (const t of [h.t0, h.t0 + (h.w - 1) * PATCH_CELL]) { const X = x + dx * s - dz * t, Z = z + dz * s + dx * t; r[0] = Math.min(r[0], X); r[1] = Math.min(r[1], Z); r[2] = Math.max(r[2], X); r[3] = Math.max(r[3], Z); }
  }
  /* 把高度差和梯度加进 o {h, gx, gz} */
  add(x, z, o) {
    const r = this.box; if (x < r[0] || z < r[1] || x > r[2] || z > r[3]) return;
    for (let q = 0; q < this.items.length; q++) {
      const [px, pz, dx, dz] = this.items[q], X = x - px, Z = z - pz, u = (-X * dz + Z * dx - this.t0) / PATCH_CELL, v = (X * dx + Z * dz - this.s0) / PATCH_CELL; if (u < 1 || v < 1 || u >= this.w - 2 || v >= this.l - 2) continue;
      const i = Math.floor(u), j = Math.floor(v); bw(u - i, w4, a4); bw(v - j, v4, b4); let h = 0, gt = 0, gs = 0;
      for (let b = 0; b < 4; b++) { const row = (q * this.l + j - 1 + b) * this.w + i - 1; let p = 0, d = 0; for (let a = 0; a < 4; a++) { const c = this.a[row + a]; p += c * w4[a]; d += c * a4[a]; } h += p * v4[b]; gt += d * v4[b]; gs += p * b4[b]; }
      gt /= PATCH_CELL; gs /= PATCH_CELL; o.h += h; o.gx += gs * dx - gt * dz; o.gz += gs * dz + gt * dx;
    }
  }
  /* 写进 512×512×4 细节数组的第四通道 */
  bake(D, n = 512) { for (let q = 0; q < this.items.length; q++) for (let j = 0; j < this.l; j++) for (let i = 0; i < this.w; i++) D[(j * n + q * this.w + i) * 4 + 3] = this.a[(q * this.l + j) * this.w + i]; }
}

/* 着色器用的三个量；three 的向量类由调用方给，本文件不依赖 three */
export function patchUniforms(P, V4) {
  const v = (a) => new V4(...a); return { uK: { value: Array.from({ length: PATCH_MAX }, (_, i) => v(P?.items[i] || [0, 0, 0, 0])) }, uKb: { value: v(P ? P.box : [0, 0, 0, 0]) }, uKs: { value: v(P ? [P.s0, P.t0, P.w, P.l] : [0, 0, 0, 0]) } };
}
