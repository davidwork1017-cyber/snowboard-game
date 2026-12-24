/* 树和岩石的布局：按密度图逐格决定，只用整数哈希，任何机器上结果一致。渲染和碰撞共用。 */
import { MARKS } from './bumps.js';
const TC = 5.5, RC = 13, HALF = 3072, BLK = 64; // 树格、石格、缓存块（米）
export function hash(x, y, k) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(k | 0, 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1103515245); h = Math.imul(h ^ (h >>> 16), 1597334677); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; }
function vnoise(x, y, k) { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (hash(i, j, k) * (1 - a) + hash(i + 1, j, k) * a) * (1 - b) + (hash(i, j + 1, k) * (1 - a) + hash(i + 1, j + 1, k) * a) * b; }

/* 单独点名的树：地点里写到的「独松」和「老树」。clear 半径内不长别的树 */
const SOLO = [{ x: -1888, z: 1746, h: 19, r: 0.42, v: 2, clear: 150 }, { x: -641, z: -1158, h: 43, r: 1.15, v: 5, clear: 9 }];
/* 不放石头的地方 [x, z, 半径]：岔路小回转第二道门，给新手的路线正中间 */
const BARE = [[-1891.4, 38.7, 7]];
export function makeScatter(T) {
  const RG = {};
  const cache = new Map(), statics = new Map(), key = (i, j) => i * 4096 + j;
  /* 一个 64 m 块里的树：{x,z,h 树高,r 胸径半径,rot,v 形态 0..3,dead,snow} */
  function block(bi, bj) {
    const k = key(bi, bj); let b = cache.get(k); if (b) return b; b = { trees: [], rocks: [], logs: [], stumps: [], col: [] };
    const x0 = bi * BLK - HALF, z0 = bj * BLK - HALF; for (const o of SOLO) if (o.x >= x0 && o.x < x0 + BLK && o.z >= z0 && o.z < z0 + BLK) { const y = T.height(o.x, o.z); b.trees.push({ x: o.x, z: o.z, y, h: o.h, r: o.r, rot: 1, v: o.v, dead: false, snow: 0.9, lean: 0.02, s: 0.9 }); b.col.push({ kind: 'tree', x: o.x, z: o.z, r: o.r + 0.05, top: y + o.h, h: o.h }); }
    for (let j = Math.floor(z0 / TC); j <= Math.floor((z0 + BLK) / TC); j++) for (let i = Math.floor(x0 / TC); i <= Math.floor((x0 + BLK) / TC); i++) {
      const x = (i + 0.08 + 0.84 * hash(i, j, 1)) * TC, z = (j + 0.08 + 0.84 * hash(i, j, 2)) * TC; if (x < x0 || x >= x0 + BLK || z < z0 || z >= z0 + BLK || Math.abs(x) > 3040 || Math.abs(z) > 3040) continue;
      const d = T.mask(5, x, z); if (d < 0.03 || SOLO.some((o) => Math.hypot(o.x - x, o.z - z) < o.clear)) continue; const od = d < 0.3 ? 0 : Math.min(1, (d - 0.3) / 0.25) * Math.min(1, T.region(x, z, RG).weights[3] * 1.6); /* 老林：成年树更多更高 */ const c1 = vnoise(x / 17, z / 17, 7), c2 = vnoise(x / 58, z / 58, 17), stand = vnoise(x / 120, z / 120, 8); let clump = Math.min(1, Math.max(0, (c1 * 0.55 + c2 * 0.55 + d * 0.35 - 0.46) / 0.26)); clump = clump * clump * (3 - 2 * clump); // 两级成丛：林缘散成小簇，林内有空地
      if (hash(i, j, 3) > Math.min(1, d * 1.15) * (0.035 + 1.0 * Math.max(clump, od * 0.62))) continue;
      const a = hash(i, j, 4), edge = Math.min(1, d * 1.7), alt = T.height(x, z), lim = 1 - 0.5 * Math.min(1, Math.max(0, (alt - 230) / 300)); // 近树线变矮
      let h = (a < 0.42 ? 1.3 + 14 * a * a * 2.2 : 6.5 + 12 * stand + 15 * Math.pow((a - 0.42) / 0.58, 2.2)) * lim * (0.5 + 0.5 * edge) * (0.72 + 0.4 * clump); if (od > 0 && a > 0.30) h = h * (1 - od) + (18 + 9 * stand + 17 * Math.pow((a - 0.30) / 0.70, 1.6)) * (0.55 + 0.45 * lim) * od; const giant = h > 21; const dead = h > 7 && hash(i, j, 5) < 0.035;
      const t = { x, z, y: alt, h, r: 0.09 + 0.0125 * h * (giant ? 1.15 : 1), rot: hash(i, j, 6) * 6.2832, v: giant ? 5 : Math.floor(hash(i, j, 9) * 4), dead, snow: 0.5 + 0.5 * hash(i, j, 10), lean: (hash(i, j, 11) - 0.5) * 0.09, s: hash(i, j, 12) };
      if (d > 0.45 && h > 10 && hash(i, j, 13) < 0.012 + 0.03 * od) { t.h = Math.min(26, h * 0.8); if (hash(i, j, 15) < 0.4) { b.stumps = b.stumps || []; b.stumps.push({ x: x + 1.6, z: z + 0.6, r: t.r * 1.5, s: hash(i, j, 16) }); } b.logs.push(t); const n = 5; for (let q = 0; q < n; q++) { const u = (q / (n - 1)) * t.h * 0.75, lx = x + Math.sin(t.rot) * u, lz = z + Math.cos(t.rot) * u, y = T.height(lx, lz); b.col.push({ kind: 'tree', log: true, x: lx, z: lz, r: 0.45, top: y + 0.75 }); } continue; }
      b.trees.push(t); b.col.push({ kind: 'tree', x, z, r: t.r + 0.06, top: alt + h, h });
      const kids = h > 6 ? Math.floor(hash(i, j, 14) * 3.2 * (0.4 + 0.6 * d)) : 0; // 母树脚下的幼树
      for (let q = 0; q < kids; q++) { const an = hash(i, j, 30 + q) * 6.2832, rr = 1.1 + 2.4 * hash(i, j, 34 + q), kx = x + Math.cos(an) * rr, kz = z + Math.sin(an) * rr, kh = (0.9 + 3.6 * hash(i, j, 38 + q) ** 2) * (0.6 + 0.4 * lim), ky = T.height(kx, kz); if (Math.abs(kx) > 3040 || Math.abs(kz) > 3040 || T.mask(0, kx, kz) > 0.02) continue; b.trees.push({ x: kx, z: kz, y: ky, h: kh, r: 0.03 + 0.012 * kh, rot: an, v: Math.floor(hash(i, j, 42 + q) * 4), dead: false, snow: 0.6 + 0.4 * hash(i, j, 46 + q), lean: 0, s: hash(i, j, 50 + q) }); if (kh > 1.6) b.col.push({ kind: 'tree', x: kx, z: kz, r: 0.08 + 0.012 * kh, top: ky + kh, h: kh }); }
    }
    for (let j = Math.floor(z0 / RC); j <= Math.floor((z0 + BLK) / RC); j++) for (let i = Math.floor(x0 / RC); i <= Math.floor((x0 + BLK) / RC); i++) {
      const x = (i + hash(i, j, 21)) * RC, z = (j + hash(i, j, 22)) * RC; if (x < x0 || x >= x0 + BLK || z < z0 || z >= z0 + BLK || Math.abs(x) > 3040 || Math.abs(z) > 3040) continue;
      const g = T.mask(0, x, z), e = 14, o = T.fall(x, z), rk = Math.max(T.mask(4, x, z) * 0.6, T.mask(4, x - o.x * e, z - o.z * e), 0.8 * T.mask(4, x - o.x * e * 2.6, z - o.z * e * 2.6)); // 崖下滚石多
      if (T.meta.canyon && Math.abs(x + 1400) < 420 && z < -700 && T.meta.canyon.some((c) => Math.hypot(c[0] - x, c[1] - z) < 46)) continue; if (g > 0.02 || T.mask(1, x, z) > 0.4 || T.lakeAt(x, z)) continue; const p = 0.012 + 0.32 * rk; if (hash(i, j, 23) > p || o.slope > 0.95 || BARE.some((c) => Math.hypot(c[0] - x, c[1] - z) < c[2])) continue;
      const q = hash(i, j, 24), k = 0.55 + 2.6 * q * q * (0.35 + rk), y = T.height(x, z); const ro = { x, z, y, k, rot: hash(i, j, 25) * 6.2832, v: Math.floor(hash(i, j, 26) * 8), tilt: (hash(i, j, 27) - 0.5) * 0.7, sq: 0.7 + 0.5 * hash(i, j, 28) };
      b.rocks.push(ro); b.col.push({ kind: 'rock', x, z, r: 0.78 * k, top: y + 0.62 * k * ro.sq });
    }
    if (T.extra) for (const o of MARKS) if (o.kind === 'stone' && o.x >= x0 && o.x < x0 + BLK && o.z >= z0 && o.z < z0 + BLK) b.rocks.push({ x: o.x, z: o.z, y: T.height(o.x, o.z), k: o.k, rot: o.rot, v: o.v, tilt: .3 * Math.sin(o.rot), sq: .8, bare: true }); // 雪包台口两头的碎石，不加碰撞、不扣圆雪帽
    cache.set(k, b); if (cache.size > 6000) cache.delete(cache.keys().next().value); return b;
  }
  return {
    BLK, block,
    blockAt: (x, z) => block(Math.floor((x + HALF) / BLK), Math.floor((z + HALF) / BLK)),
    invalidate(x, z, s) { for (const k of [...cache.keys()]) { const i = Math.floor(k / 4096), j = k - i * 4096, a = i * BLK - HALF, b = j * BLK - HALF; if (a > x - 65 && a < x + s + 65 && b > z - 65 && b < z + s + 65) cache.delete(k); } },
    addStatic(o) { const k = key(Math.floor((o.x + HALF) / BLK), Math.floor((o.z + HALF) / BLK)); if (!statics.has(k)) statics.set(k, []); statics.get(k).push(o); },
    colliders(x, z, r) {
      const out = [], a = (v) => Math.floor((v + HALF) / BLK), m = r + 3;
      for (let j = a(z - m); j <= a(z + m); j++) for (let i = a(x - m); i <= a(x + m); i++) { for (const c of block(i, j).col) if (Math.hypot(c.x - x, c.z - z) < r + c.r) out.push(c); const s = statics.get(key(i, j)); if (s) for (const c of s) if (Math.hypot(c.x - x, c.z - z) < r + c.r) out.push(c); }
      return out;
    },
  };
}
