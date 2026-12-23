/* 地面剔除：选出这一帧要画的四叉树节点。纯 JS，不依赖 three，Node 测试直接用。
   包围高度取自和物理、着色器同一批数组：三次 B 样条一定落在用到的控制点的最低和最高之间，所以按控制点取最小、最大是严格的，不用猜余量；细节起伏和板沟另加一小截，跳台一带再加补丁的高度。
   一格 96 m，往上每四格并成一格，直到整张远景。 */
import { NH, FAR_N, HALF, FAR_HALF, FAR_CELL, CELL, CHUNK, EDGE0, EDGE1 } from './terrain.js';
export const S0 = 1.5, ROOT = FAR_HALF, K = 2.4, NODES = 4096;
const BC = 96, NB = (2 * FAR_HALF) / BC;

export class Bounds {
  constructor(T) {
    this.T = T; this.L = []; for (let n = NB; n >= 1; n >>= 1) this.L.push({ n, lo: new Float32Array(n * n), hi: new Float32Array(n * n) });
    const a = [0, 0, 0]; if (T.D) for (let i = 0; i < T.D.length; i++) if ((i & 3) < 3) a[i & 3] = Math.max(a[i & 3], Math.abs(T.D[i])); this.pad = 1.95 * a[0] + 1.5 * a[1] + a[2] + .8; /* 三层细节的最大振幅见 terrain.js 的 sample；0.8 是板沟和新雪 */
    const p = T.patch; this.p0 = this.p1 = 0; if (p) for (const v of p.a) { if (v < this.p0) this.p0 = v; if (v > this.p1) this.p1 = v; }
    this.stale = new Set(); this._fill(0, 0, NB - 1, NB - 1, false);
  }
  _cell(i, j) {
    const T = this.T, x = i * BC - FAR_HALF, z = j * BC - FAR_HALF, x1 = x + BC, z1 = z + BC, near = Math.max(Math.max(x, -x1), Math.max(z, -z1)), far = Math.max(Math.abs(x), Math.abs(x1), Math.abs(z), Math.abs(z1)); let lo = 1e9, hi = -1e9;
    const scan = (a, n, half, cell) => { const c = (v) => (v < 0 ? 0 : v > n - 1 ? n - 1 : v), i0 = c(Math.floor((x + half) / cell - .5) - 1), i1 = c(Math.floor((x1 + half) / cell - .5) + 2), j0 = c(Math.floor((z + half) / cell - .5) - 1), j1 = c(Math.floor((z1 + half) / cell - .5) + 2); for (let r = j0; r <= j1; r++) for (let k = r * n + i0, e = r * n + i1; k <= e; k++) { const v = a[k]; if (v < lo) lo = v; if (v > hi) hi = v; } };
    if (near < EDGE1) scan(T.H, NH, HALF, CELL); if (far > EDGE0) scan(T.F, FAR_N, FAR_HALF, FAR_CELL); lo -= this.pad; hi += this.pad;
    const b = T.patch && T.patch.box; if (b && x < b[2] && x1 > b[0] && z < b[3] && z1 > b[1]) { lo += this.p0; hi += this.p1; } this.lo = lo; this.hi = hi;
  }
  /* 重算一片格子并往上并；keep：和原来的范围取并集 */
  _fill(i0, j0, i1, j1, keep) {
    const c = (v) => Math.max(0, Math.min(NB - 1, v)); i0 = c(i0); j0 = c(j0); i1 = c(i1); j1 = c(j1); const A = this.L[0];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { this._cell(i, j); const k = j * NB + i; A.lo[k] = keep ? Math.min(A.lo[k], this.lo) : this.lo; A.hi[k] = keep ? Math.max(A.hi[k], this.hi) : this.hi; }
    for (let l = 1; l < this.L.length; l++) { const P = this.L[l - 1], Q = this.L[l]; i0 >>= 1; j0 >>= 1; i1 >>= 1; j1 >>= 1; for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const a = 2 * j * P.n + 2 * i, b = a + P.n, k = j * Q.n + i; Q.lo[k] = Math.min(P.lo[a], P.lo[a + 1], P.lo[b], P.lo[b + 1]); Q.hi[k] = Math.max(P.hi[a], P.hi[a + 1], P.hi[b], P.hi[b + 1]); } }
  }
  _chunk(k, keep) { const m = CHUNK / BC, o = (FAR_HALF - HALF) / BC, i = (k % 8) * m + o, j = (k >> 3) * m + o; this._fill(i - 1, j - 1, i + m, j + m, keep); }
  /* 高度块到了：显卡上的高度图要晚几帧才换，这段时间新旧高度都得包住；settle 在换完以后收紧 */
  chunk(i, j) { const k = j * 8 + i; this.stale.add(k); this._chunk(k, true); }
  settle() { for (const k of this.stale) this._chunk(k, false); this.stale.clear(); }
}

/* planes：视锥六个面 {normal, constant}，朝内为正。结果写进 out（每节点 x, z, 边长, 0），近处的排在最前。
   返回 {n, near, all}：all 是没有上限时的个数，超了就丢最远的。 */
export function select(B, planes, eye, agl, out) {
  const near = [], far = [], L = B.L, seen = (x0, y0, z0, x1, y1, z1) => { for (const { normal: q, constant: c } of planes) if (q.x * (q.x > 0 ? x1 : x0) + q.y * (q.y > 0 ? y1 : y0) + q.z * (q.z > 0 ? z1 : z0) + c < 0) return false; return true; };
  const rec = (x, z, s) => {
    const dx = Math.max(0, x - eye.x, eye.x - x - s), dz = Math.max(0, z - eye.z, eye.z - z - s), d = Math.hypot(dx, dz, agl), l = L[Math.max(0, Math.round(Math.log2(s / BC)))], c = (2 * ROOT) / l.n, k = Math.floor((z + ROOT) / c) * l.n + Math.floor((x + ROOT) / c), nr = d < 17; /* 17 m 以内的不管看不看得见都留着，要投影子 */
    if (!nr && !seen(x, l.lo[k], z, x + s, l.hi[k], z + s)) return;
    if (s > S0 * 1.01 && d < K * s) { const h = s / 2; rec(x, z, h); rec(x + h, z, h); rec(x, z + h, h); rec(x + h, z + h, h); return; } (nr ? near : far).push([x, z, s, d]);
  };
  for (const i of [-1, 0]) for (const j of [-1, 0]) rec(i * ROOT, j * ROOT, ROOT);
  const all = near.length + far.length, cap = out.length / 4; if (all > cap) { near.sort((a, b) => a[3] - b[3]); far.sort((a, b) => a[3] - b[3]); } let n = 0; for (const g of [near, far]) for (const q of g) { if (n >= cap) break; out[n * 4] = q[0]; out[n * 4 + 1] = q[1]; out[n * 4 + 2] = q[2]; out[n * 4 + 3] = 0; n++; } return { n, near: Math.min(near.length, cap), all };
}
