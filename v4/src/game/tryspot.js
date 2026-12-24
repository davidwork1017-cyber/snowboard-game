/* 刚学到一个动作：在附近往下找一处做得出来的地方。空中动作找跳台或自然的坎，贴地动作找平顺的缓坡。
   只用地形高度算，结果只由位置决定。找不到就返回 null，不硬指。 */
import { SPOTS, SHORE } from './spots.data.js';
const hyp = Math.hypot, NEAR = 26, FAR = 420;
/* 滞空要特别久的动作，普通跳台和小坎做不出来：只指复查过的地点，附近没有就不指 */
export const RARE = new Set(['dbackflip', 'dcork1080']);
/* 公园的大跳台：两个双周动作都稳定做得出来，有它就指它的起滑点。地形数据里没有就是 null */
export const bigJump = (T) => { const b = T.meta && T.meta.bigair /* x z 台口，dx dz 朝向，start 起滑点沿助滑道的距离（负数是往上） */; if (!b) return null; const x = b.x + b.dx * b.start, z = b.z + b.dz * b.start; return Number.isFinite(x) && Number.isFinite(z) ? { x, z } : null; };
/* 第一遍按正常范围找；谷底、林子里找不到，再放宽到远一点的跳台和坡 */
export function trySpot(T, m, at) { return RARE.has(m.id) ? bigJump(T) || known(T, m.id, at) : known(T, m.id, at) || find(T, m, at, 1) || find(T, m, at, 2.4) || park(T, m, at); }
/* 用真物理普查过、确实会出提示的地方。冰面动作从岸上起步 */
const all = (id) => (SHORE[id] ? SHORE[id].map((q) => ({ x: q[0], z: q[1] })) : (SPOTS[id] || []).map((q) => ({ x: q[0], z: q[1] })));
function known(T, id, at) { let b = null, bd = 900; const y = T.height(at.x, at.z); for (const q of all(id)) { const d = hyp(q.x - at.x, q.z - at.z); if (d > 30 && d < bd && T.height(q.x, q.z) <= y - d * 0.05) { bd = d; b = q; } } return b; }
/* 动作册点「地图」指哪里：下坡就能到的最近一处，没有就指普查里最稳的那处 */
/* 雪场有半管就优先指管口：墙顶倒立在那儿最好做 */
export const bookSpot = (T, id, at) => { const g = id === 'handplant' && T.meta.pipe && T.meta.pipe.grid; return g ? { x: g.x, z: g.z } : (RARE.has(id) && bigJump(T)) || known(T, id, at) || all(id)[0] || null; };
/* 大转体在峡谷里做不了：指向最近的跳台，可以从地图过去 */
function park(T, m, at) { if (m.kind !== 'air') return null; let b = null, bd = 1e9; for (const k of T.meta.kickers || []) { const d = hyp(k.x - at.x, k.z - at.z); if (d < bd) { bd = d; b = { x: k.x - k.dx * 45, z: k.z - k.dz * 45 }; } } return b; }
function find(T, m, at, wide) {
  const y0 = T.height(at.x, at.z), air = m.kind === 'air', wood = JSON.stringify(m).includes('"tree":true') /* 擦树顶的动作：本来就要在林子里 */, far1 = (wood ? 760 : FAR) * Math.min(wide, 2), gapR = wood ? 1.8 : 5; let b = null, bs = -1e9;
  if (air && !wood) for (const k of T.meta.kickers || []) { const d = hyp(k.x - at.x, k.z - at.z); if (d > 700 * wide || T.height(k.x, k.z) > y0 + 4) continue; const s = 2 - d / 700; if (s > bs) { bs = s; b = { x: k.x - k.dx * 45, z: k.z - k.dz * 45 }; } } if (b) return b;
  const clear = (x, z, r) => !T.collidersNear || T.collidersNear(x, z, r).length === 0;
  for (let r = NEAR; r <= far1; r *= 1.22) for (let i = 0, n = Math.max(14, Math.round(r / 9)); i < n; i++) {
    const a = (i + (r % 1)) / n * Math.PI * 2, x = at.x + Math.sin(a) * r, z = at.z - Math.cos(a) * r, y = T.height(x, z); if (y > y0 + 1 || y < y0 - r * 0.7) continue;
    const f = T.fall(x, z), l = hyp(f.x, f.z) || 1, fx = f.x / l, fz = f.z / l, g = (p, q) => (T.height(x + fx * p, z + fz * p) - T.height(x + fx * q, z + fz * q)) / (q - p), up = g(-14, 0), dn = g(1, 15), far = g(15, 34); if (up < 0.05) continue; let s;
    if (air) { const k = dn - up; if (k < 0.10 || up > 0.55 || dn > 0.95 || far < 0.02 || far > 0.8) continue; s = Math.min(k, 0.45) * 3; } else { if (up < 0.12 || up > 0.36 || Math.abs(dn - up) > 0.07 || Math.abs(far - up) > 0.12) continue; s = 1 - Math.abs(up - 0.22) * 3; }
    s -= r / far1 * 0.8; if (s <= bs || T.surface(x, z, {}).type === 'rock' || !clear(x, z, gapR) || !clear(x + fx * 18, z + fz * 18, gapR)) continue; bs = s; b = { x: x - fx * 14 * (air ? 1 : 0), z: z - fz * 14 * (air ? 1 : 0) };
  }
  return b;
}
