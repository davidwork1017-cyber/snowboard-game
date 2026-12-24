/* 地形：整座山的高度、雪面、分区。纯 JS，不依赖 three，浏览器和 Node 通用；物理和渲染共用这一份数据。
   坐标：+y 向上，x 向东、z 向南，单位米，地图中心为原点，边长 6144 m；高度以山谷最低处附近为 0。
   高度 = 2 m 主网格（均匀三次 B 样条，C2 连续）+ 0.5 m 细节贴片（风吹雪垄 / 粉雪起伏 / 岩面）× 雪质遮罩；
   六处天然雪包（bumps.js）和超大跳台（bigair.js）在解压时叠进主网格；跳台和半管一带另有补丁叠在上面（patch.js）；
   主图以外 12 km 内用 12 m 远景网格，边缘平滑过渡。渲染端的顶点着色器用同一批数组、同一公式（terrain_glsl.js）。

   用法：
     import { loadTerrain } from './src/world/terrain.js';
     const T = await loadTerrain();            // 取 base.bin + meta.json，全图立刻可查（未到的块先用 16 m 概览顶着）
     await T.load(x, z, 300);                  // 取这个范围的 2 m 数据
     if (T.ready(x, z, 50)) T.height(x, z);    // 物理只在 ready 的范围推进
     await T.loadAll();                        // Node 测试里一次取全 */
import { makeScatter } from './scatter.js';
import { buildWorldData } from './places.js';
import { Patch } from './patch.js';
import { addBumps } from './bumps.js';
import { BIG, BIG_DIR, addBig, paintBig } from './bigair.js';

export const REGIONS = ['summit', 'bowl', 'glacier', 'forest', 'canyon', 'cliffs', 'resort', 'lake'];
export const REGION_NAMES = { summit: '主峰刀脊', bowl: '粉雪大碗', glacier: '冰川', forest: '老林', canyon: '峡谷', cliffs: '悬崖带', resort: '雪场', lake: '冰湖草甸' };
export const SIZE = 6144, HALF = 3072, NH = 3072, CELL = 2, NM = 1536, MCELL = 4, CHUNK = 768, NC = 8;
export const FAR_N = 2048, FAR_CELL = 12, FAR_HALF = 12288, DET_N = 512, DET_CELL = 0.5, EDGE0 = 2944, EDGE1 = 3048;
const isNode = typeof process !== 'undefined' && !!process.versions && !!process.versions.node;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

async function defaultFetch(url) {
  if (isNode && url.protocol === 'file:') { const fs = await import('node:fs/promises'); return new Uint8Array(await fs.readFile(url)); }
  const r = await fetch(url); if (!r.ok) throw new Error('地形数据 ' + r.status + ' ' + url.pathname); return new Uint8Array(await r.arrayBuffer());
}
async function gunzip(u8) {
  if (u8[0] !== 0x1f || u8[1] !== 0x8b) return u8; // 服务器已经解过压
  if (typeof DecompressionStream !== 'undefined') return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const f = await import('../../lib/addons/libs/fflate.module.js'); return f.gunzipSync(u8);
}
/* 平面预测残差（高、低字节分开存）→ 16 位无符号 */
function dec16(u8, at, w, h) {
  const n = w * h, out = new Uint16Array(n);
  for (let j = 0, i = 0; j < h; j++) for (let x = 0; x < w; x++, i++) {
    const z = (u8[at + i] << 8) | u8[at + n + i], r = z & 1 ? -((z + 1) >> 1) : z >> 1;
    const p = j ? (x ? out[i - 1] + out[i - w] - out[i - w - 1] : out[i - w]) : x ? out[i - 1] : 0; out[i] = p + r;
  }
  return out;
}
function dec8(u8, at, w, h) { const out = new Uint8Array(w * h); for (let j = 0, i = 0; j < h; j++) { let p = 0; for (let x = 0; x < w; x++, i++) out[i] = p = (p + u8[at + i]) & 255; } return out; }

/* 均匀三次 B 样条权重与导数，写进共用数组 */
const wx = new Float64Array(4), wy = new Float64Array(4), dx4 = new Float64Array(4), dy4 = new Float64Array(4);
function weights(t, w, d) {
  const t2 = t * t, t3 = t2 * t, s = 1 - t;
  w[0] = s * s * s / 6; w[1] = (3 * t3 - 6 * t2 + 4) / 6; w[2] = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6; w[3] = t3 / 6;
  d[0] = -s * s / 2; d[1] = (3 * t2 - 4 * t) / 2; d[2] = (-3 * t2 + 2 * t + 1) / 2; d[3] = t2 / 2;
}
const S = { v: 0, gx: 0, gz: 0 }; // spline 的输出
function spline(a, n, fx, fz, inv) { // 夹边
  const ix = Math.floor(fx), iz = Math.floor(fz); weights(fx - ix, wx, dx4); weights(fz - iz, wy, dy4);
  let v = 0, gx = 0, gz = 0;
  for (let j = 0; j < 4; j++) {
    const r = clamp(iz - 1 + j, 0, n - 1) * n; let p = 0, q = 0;
    for (let i = 0; i < 4; i++) { const c = a[r + clamp(ix - 1 + i, 0, n - 1)]; p += c * wx[i]; q += c * dx4[i]; }
    v += p * wy[j]; gx += q * wy[j]; gz += p * dy4[j];
  }
  S.v = v; S.gx = gx * inv; S.gz = gz * inv;
}
const D = new Float64Array(9); // 三层细节：值、gx、gz
function detail(a, x, z) { // 平铺；a 为三层交错
  const fx = x / DET_CELL, fz = z / DET_CELL, ix = Math.floor(fx), iz = Math.floor(fz); weights(fx - ix, wx, dx4); weights(fz - iz, wy, dy4); D.fill(0);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const k = ((((iz - 1 + j) & 511) * 512) + ((ix - 1 + i) & 511)) * 4, w = wx[i] * wy[j], u = dx4[i] * wy[j] / DET_CELL, t = wx[i] * dy4[j] / DET_CELL;
    for (let c = 0; c < 3; c++) { const q = a[k + c]; D[c] += q * w; D[c + 3] += q * u; D[c + 6] += q * t; }
  }
}

export class Terrain {
  constructor(meta, fetchBytes, base) {
    this.meta = meta; this.fetchBytes = fetchBytes; this.base = base; this.regions = REGIONS; this.regionNames = REGION_NAMES;
    this.bounds = { x0: -HALF, x1: HALF, z0: -HALF, z1: HALF, half: HALF, soft: HALF - 90 }; // soft 之外建议温和送回
    this.H = new Float32Array(NH * NH);          // 主网格，样本 i 在 -3072 + (i+0.5)·2
    this.M = [new Uint8Array(NM * NM * 4), new Uint8Array(NM * NM * 4)]; // 遮罩：[压实, 冰, 风蚀, 粉雪深/1.5m] [露岩, 林密度, 硬壳, 天空可见度]
    this.have = new Uint8Array(NC * NC); this.pending = new Map(); this.listeners = []; this.loaded = 0;
  }
  _base(u8) {
    let at = 0; const nh = 384, ov = dec16(u8, at, nh, nh); at += nh * nh * 2; const m = [];
    for (let c = 0; c < 8; c++) { m.push(dec8(u8, at, nh, nh)); at += nh * nh; }
    const fr = dec16(u8, at, FAR_N, FAR_N); at += FAR_N * FAR_N * 2; this.F = new Float32Array(FAR_N * FAR_N); for (let i = 0; i < fr.length; i++) this.F[i] = fr[i] / 8 - 700;
    this.farRock = dec8(u8, at, 1024, 1024); at += 1048576; this.farForest = dec8(u8, at, 1024, 1024); at += 1048576;
    this.D = new Float32Array(DET_N * DET_N * 4); for (let c = 0; c < 3; c++) { const d = dec16(u8, at, DET_N, DET_N); at += DET_N * DET_N * 2; for (let i = 0; i < d.length; i++) this.D[i * 4 + c] = ((d[i] << 16) >> 16) / 4000; }
    this.R = []; for (let c = 0; c < 8; c++) { this.R.push(dec8(u8, at, 96, 96)); at += 9216; }
    // 16 m 概览放大到全图，块到了再覆盖
    const sc = ov.map((v) => v), s16 = new Int32Array(sc.length); for (let i = 0; i < sc.length; i++) s16[i] = (sc[i] << 16) >> 16;
    const up = (src, n, dst, N, st, off, k) => {
      const r = n / N, X0 = new Int32Array(N), X1 = new Int32Array(N), T = new Float32Array(N); for (let i = 0; i < N; i++) { const f = clamp((i + 0.5) * r - 0.5, 0, n - 1), q = Math.min(n - 2, Math.floor(f)); X0[i] = q; X1[i] = q + 1; T[i] = f - q; }
      for (let j = 0; j < N; j++) { const a = X0[j] * n, b = X1[j] * n, v = T[j]; for (let i = 0; i < N; i++) { const p = X0[i], q = X1[i], u = T[i]; dst[(j * N + i) * st + off] = ((src[a + p] * (1 - u) + src[a + q] * u) * (1 - v) + (src[b + p] * (1 - u) + src[b + q] * u) * v) * k; } }
    };
    up(s16, nh, this.H, NH, 1, 0, 1 / 16); for (let c = 0; c < 8; c++) up(m[c], nh, this.M[c >> 2], NM, 4, c & 3, 1);
  }
  _chunk(i, j, u8) {
    const h = dec16(u8, 0, 384, 384), o = this.meta.offsets[j * NC + i], q = this.meta.heightQ;
    for (let r = 0; r < 384; r++) { const d = (j * 384 + r) * NH + i * 384, s = r * 384; for (let c = 0; c < 384; c++) this.H[d + c] = (h[s + c] + o) / q; }
    const box = [i * CHUNK - HALF, (i + 1) * CHUNK - HALF, j * CHUNK - HALF, (j + 1) * CHUNK - HALF]; if (this.extra) { addBumps(this.H, NH, CELL, HALF, box[0], box[2], box[1], box[3]); addBig(this.H, NH, CELL, HALF, box); }
    let at = 384 * 384 * 2; for (let k = 0; k < 8; k++, at += 192 * 192) { const m = dec8(u8, at, 192, 192), M = this.M[k >> 2]; for (let r = 0; r < 192; r++) for (let c = 0; c < 192; c++) M[((j * 192 + r) * NM + i * 192 + c) * 4 + (k & 3)] = m[r * 192 + c]; }
    if (this.extra) paintBig(this.M, NM, MCELL, HALF, box); if (this.patch) this.patch.paint(this.M, NM, MCELL, HALF, i * CHUNK - HALF, j * CHUNK - HALF, (i + 1) * CHUNK - HALF, (j + 1) * CHUNK - HALF); this.have[j * NC + i] = 1; this.loaded++; if (this.scatter) this.scatter.invalidate(i * CHUNK - HALF, j * CHUNK - HALF, CHUNK); for (const f of this.listeners) f(i, j);
  }
  onChunk(f) { this.listeners.push(f); }
  _need(x, z, r, f) { const a = (v) => clamp(Math.floor((v + HALF) / CHUNK), 0, NC - 1), m = r + 8; for (let j = a(z - m); j <= a(z + m); j++) for (let i = a(x - m); i <= a(x + m); i++) if (f(i, j) === false) return false; return true; }
  /* (x,z) 周围 r 米的 2 m 数据是否都到了 */
  ready(x, z, r = 0) { return this._need(x, z, r, (i, j) => !!this.have[j * NC + i]); }
  load(x, z, r = 0) { const ps = []; this._need(x, z, r, (i, j) => { ps.push(this.loadChunk(i, j)); }); return Promise.all(ps); }
  loadChunk(i, j) {
    const k = j * NC + i; if (this.have[k]) return Promise.resolve(); let p = this.pending.get(k); if (p) return p;
    p = this.fetchBytes(new URL(`c${i}_${j}.bin`, this.base)).then(gunzip).then((u8) => { this._chunk(i, j, u8); this.pending.delete(k); }, (e) => { this.pending.delete(k); throw e; });
    this.pending.set(k, p); return p;
  }
  loadAll() { const ps = []; for (let j = 0; j < NC; j++) for (let i = 0; i < NC; i++) ps.push(this.loadChunk(i, j)); return Promise.all(ps); }

  /* 单通道遮罩双线性取值（0..1），k = 0..7 */
  mask(k, x, z) {
    const M = this.M[k >> 2], c = k & 3, fx = clamp((x + HALF) / MCELL - 0.5, 0, NM - 1.001), fz = clamp((z + HALF) / MCELL - 0.5, 0, NM - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, p = (j * NM + i) * 4 + c, q = p + NM * 4;
    return ((M[p] * (1 - u) + M[p + 4] * u) * (1 - v) + (M[q] * (1 - u) + M[q + 4] * u) * v) / 255;
  }
  _mg(k, x, z, o) { // 值和梯度
    const M = this.M[k >> 2], c = k & 3, fx = clamp((x + HALF) / MCELL - 0.5, 0, NM - 1.001), fz = clamp((z + HALF) / MCELL - 0.5, 0, NM - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, p = (j * NM + i) * 4 + c, q = p + NM * 4;
    const a = M[p], b = M[p + 4], d = M[q], e = M[q + 4]; o.v = ((a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + e * u) * v) / 255; o.gx = ((b - a) * (1 - v) + (e - d) * v) / 255 / MCELL; o.gz = ((d - a) * (1 - u) + (e - b) * u) / 255 / MCELL;
  }
  /* 高度和梯度写进 this.o {h, gx, gz} */
  sample(x, z) {
    const o = this.o || (this.o = { h: 0, gx: 0, gz: 0 }), e = Math.max(Math.abs(x), Math.abs(z)); let h = 0, gx = 0, gz = 0, w = 0, wg = 0;
    if (e > EDGE0) { const t = clamp((e - EDGE0) / (EDGE1 - EDGE0), 0, 1); w = t * t * (3 - 2 * t); wg = 6 * t * (1 - t) / (EDGE1 - EDGE0); }
    if (w < 1) {
      spline(this.H, NH, (x + HALF) / CELL - 0.5, (z + HALF) / CELL - 0.5, 1 / CELL); h = S.v; gx = S.gx; gz = S.gz; detail(this.D, x, z);
      const a = this.a || (this.a = [{}, {}, {}, {}]); this._mg(2, x, z, a[0]); this._mg(6, x, z, a[1]); this._mg(3, x, z, a[2]); this._mg(4, x, z, a[3]);
      for (let c = 0; c < 3; c++) { // 每层振幅 = 遮罩的线性组合，见 terrain_glsl.js 的 tAmp
        const m = c === 0 ? 1.6 * a[0].v + 0.35 * a[1].v : c === 1 ? 1.5 * a[2].v : a[3].v, mx = c === 0 ? 1.6 * a[0].gx + 0.35 * a[1].gx : c === 1 ? 1.5 * a[2].gx : a[3].gx, mz = c === 0 ? 1.6 * a[0].gz + 0.35 * a[1].gz : c === 1 ? 1.5 * a[2].gz : a[3].gz;
        h += m * D[c]; gx += m * D[c + 3] + mx * D[c]; gz += m * D[c + 6] + mz * D[c];
      }
    }
    if (w > 0) {
      spline(this.F, FAR_N, (x + FAR_HALF) / FAR_CELL - 0.5, (z + FAR_HALF) / FAR_CELL - 0.5, 1 / FAR_CELL); const ox = Math.abs(x) >= Math.abs(z), d = S.v - h;
      gx = gx * (1 - w) + S.gx * w + (ox ? d * wg * Math.sign(x) : 0); gz = gz * (1 - w) + S.gz * w + (ox ? 0 : d * wg * Math.sign(z)); h = h * (1 - w) + S.v * w;
    }
    o.h = h; o.gx = gx; o.gz = gz; if (this.patch) this.patch.add(x, z, o); return o;
  }
  height(x, z) { return this.sample(x, z).h; }
  normal(x, z, out) { const o = this.sample(x, z), l = 1 / Math.sqrt(1 + o.gx * o.gx + o.gz * o.gz); out = out || {}; const a = -o.gx * l, c = -o.gz * l; if (typeof out.set === 'function') out.set(a, l, c); else { out.x = a; out.y = l; out.z = c; } return out; }
  /* 坡度角（弧度） */
  slope(x, z) { const o = this.sample(x, z); return Math.atan(Math.hypot(o.gx, o.gz)); }
  /* 只含 2 m 主网格的下坡方向（不受小起伏干扰），给选线和相机用 */
  fall(x, z, out) { out = out || {}; const e = 10, a = this.height(x + e, z) - this.height(x - e, z), b = this.height(x, z + e) - this.height(x, z - e), l = Math.hypot(a, b) || 1; out.x = -a / l; out.z = -b / l; out.slope = Math.atan(l / (2 * e)); return out; }

  /* 雪面：type、松雪厚度 depth（米）、硬度 hardness 0..1，附各成分权重 */
  surface(x, z, out) {
    out = out || {}; const g = this.mask(0, x, z), ice = this.mask(1, x, z), wind = this.mask(2, x, z), pow = this.mask(3, x, z) * 1.5, rock = this.mask(4, x, z), crust = this.mask(6, x, z), lake = this.lakeAt(x, z);
    out.groomed = g; out.ice = ice; out.windpack = wind; out.rock = rock; out.crust = crust; out.lake = lake;
    out.type = lake && ice > 0.35 ? 'lake' : rock > 0.55 ? 'rock' : ice > 0.5 ? 'ice' : g > 0.5 ? 'groomed' : wind > 0.45 ? 'windpack' : crust > 0.45 ? 'crust' : 'powder';
    const hard = (h, to, w) => h + (to - h) * w; let hd = 0.12 + 0.12 * (1 - Math.min(1, pow / 0.6)); hd = hard(hd, 0.55, crust); hd = hard(hd, 0.62, wind); hd = hard(hd, 0.6, g); hd = hard(hd, 0.95, ice); hd = hard(hd, 1, rock);
    out.depth = pow * (1 - g) * (1 - ice) * (1 - rock) + 0.025 * g; out.hardness = hd; return out;
  }
  lakeAt(x, z) { for (const l of this.meta.lakes) if (x > l.x0 && x < l.x1 && z > l.z0 && z < l.z1) { const i = clamp(Math.floor((x + HALF) / CELL), 0, NH - 1), j = clamp(Math.floor((z + HALF) / CELL), 0, NH - 1); if (Math.abs(this.H[j * NH + i] - l.level) < 0.03) return true; } return false; }

  /* 分区：id = 权重最大的区，weights 顺序同 REGIONS */
  region(x, z, out) {
    out = out || {}; const w = out.weights || (out.weights = new Array(8)), fx = clamp((x + HALF) / 64 - 0.5, 0, 94.999), fz = clamp((z + HALF) / 64 - 0.5, 0, 94.999), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j; let s = 0, b = 0;
    for (let k = 0; k < 8; k++) { const R = this.R[k], p = j * 96 + i; w[k] = (R[p] * (1 - u) + R[p + 1] * u) * (1 - v) + (R[p + 96] * (1 - u) + R[p + 97] * u) * v; s += w[k]; }
    for (let k = 0; k < 8; k++) { w[k] /= s || 1; if (w[k] > w[b]) b = k; } out.id = REGIONS[b]; out.name = REGION_NAMES[out.id]; return out;
  }
  /* 半径 r 内的碰撞体（新数组；对象是缓存的，别改） */
  collidersNear(x, z, r) { return this.scatter.colliders(x, z, r); }
  addCollider(o) { this.scatter.addStatic(o); }
}

export async function loadTerrain(opt = {}) {
  const base = new URL(opt.base || new URL('../../assets/world/terrain/', import.meta.url), typeof location !== 'undefined' ? location.href : undefined), f = opt.fetchBytes || defaultFetch;
  const [m, b, k] = await Promise.all([f(new URL('meta.json', base)), f(new URL('base.bin', base)).then(gunzip), opt.patch === false ? null : f(new URL('patch.bin', base)).then(gunzip).catch(() => null)]);
  const T = new Terrain(JSON.parse(new TextDecoder().decode(m)), f, base); T.extra = opt.extra !== false; T._base(b); T.patch = k && new Patch(k); if (T.patch) { T.patch.bake(T.D); T.patch.paint(T.M, NM, MCELL, HALF); T.meta.kickers = T.patch.kickers; T.meta.pipe = T.patch.pipe; } if (T.extra) { addBig(T.H, NH, CELL, HALF); paintBig(T.M, NM, MCELL, HALF); /* 块没到以前，远看也要有这座台 */ T.meta.bigair = { ...BIG, dx: BIG_DIR[0], dz: BIG_DIR[1], h: 3.5 }; } T.scatter = makeScatter(T); Object.assign(T, buildWorldData(T)); return T;
}
