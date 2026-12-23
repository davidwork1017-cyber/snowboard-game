/* 探索：走到哪点亮到哪，靠近地点算发现，发现后给出附近的线索；还有指南针上该显示什么。 */
import { b64, unb64 } from './ghost.js';
export const REGION_NAMES = { summit: '主峰刀脊', bowl: '粉雪大碗', glacier: '冰川', forest: '老林', canyon: '峡谷', cliffs: '悬崖带', resort: '雪场', lake: '冰湖草甸' };
export const FOG = { n: 96, walk: 200, view: 850, peak: 1300 };
const hyp = Math.hypot;

export class Fog {
  constructor(bounds, txt) { const x0 = bounds.x0 ?? bounds.minX, z0 = bounds.z0 ?? bounds.minZ; Object.assign(this, { x0, z0, n: FOG.n, cell: ((bounds.x1 ?? bounds.maxX) - x0) / FOG.n, bits: new Uint8Array(FOG.n * FOG.n / 8), ver: 0, count: 0 }); if (txt) try { const u = unb64(txt); if (u.length === this.bits.length) this.bits.set(u); } catch { /* 坏了就从没点亮的开始 */ } for (const b of this.bits) for (let k = b; k; k &= k - 1) this.count++; }
  get(i, j) { if (i < 0 || j < 0 || i >= this.n || j >= this.n) return 0; const k = j * this.n + i; return (this.bits[k >> 3] >> (k & 7)) & 1; }
  at(x, z) { return this.get(Math.floor((x - this.x0) / this.cell), Math.floor((z - this.z0) / this.cell)); }
  reveal(x, z, r) { const c = this.cell, n = this.n, i0 = Math.floor((x - r - this.x0) / c), i1 = Math.floor((x + r - this.x0) / c), j0 = Math.floor((z - r - this.z0) / c), j1 = Math.floor((z + r - this.z0) / c); let add = 0; for (let j = Math.max(0, j0); j <= Math.min(n - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) { if (hyp(this.x0 + (i + 0.5) * c - x, this.z0 + (j + 0.5) * c - z) > r) continue; const k = j * n + i, m = 1 << (k & 7); if (!(this.bits[k >> 3] & m)) { this.bits[k >> 3] |= m; add++; } } if (add) { this.count += add; this.ver++; } return add; }
  get share() { return this.count / (this.n * this.n); }
  save() { return b64(this.bits); }
}

export class Explorer {
  constructor({ content, terrain, data }) { this.C = content; this.T = terrain; this.data = data; this.fog = new Fog(terrain.bounds, data.fog); this.region = null; this.tick = 0; this.near = null; this.regT = 0; this.cand = null; }
  found(id) { return !!this.data.seen[id]; }
  known(p) { return !!(this.data.seen[p.id] || p.cat); } // 能不能直接去
  get total() { return this.C.pois.length; } get count() { return this.C.pois.filter((p) => this.data.seen[p.id]).length; }
  /* 开局先点亮出生地附近，并给三条线索 */
  begin(x, z) { this.fog.reveal(x, z, 420); if (!Object.keys(this.data.clue).length) this._clues(x, z, 3); }
  _clues(x, z, n) { const d = this.data, out = []; for (const p of this.C.pois.filter((q) => !d.seen[q.id] && !d.clue[q.id] && q.hint).map((q) => ({ q, d: hyp(q.x - x, q.z - z) })).sort((a, b) => a.d - b.d)) { if (out.length >= n || p.d > 2200) break; d.clue[p.q.id] = 1; out.push(p.q); } return out; }
  step(dt, st, emit) {
    const p = st.pos; this.tick -= dt; if (this.tick > 0) return; const el = 0.25; this.tick = el; this.fog.reveal(p.x, p.z, FOG.walk + Math.max(0, Math.min(160, (p.y - 600) * 0.2)));
    let near = null, nd = 420; for (const q of this.C.pois) { if (this.data.seen[q.id]) continue; const d = hyp(q.x - p.x, q.z - p.z); if (d < q.r && st.mode !== 'lift') this.discover(q, emit); else if (d < nd) { nd = d; near = q; } } this.near = near && { poi: near, dist: nd };
    if (this.T.region) { const g = this.T.region(p.x, p.z).id; if (g !== this.cand) { this.cand = g; this.regT = 0; } else this.regT += el; if (g !== this.region && (this.regT >= 2 || !this.region)) { const first = !this.data.regions[g], had = this.region; this.region = g; this.data.regions[g] = 1; if (had || first) emit('region', { id: g, name: REGION_NAMES[g] || g, first }); } }
  }
  discover(q, emit) { this.data.seen[q.id] = Date.now(); this.fog.reveal(q.x, q.z, q.kind === 'peak' ? FOG.peak : q.kind === 'view' ? FOG.view : 330); const clues = this._clues(q.x, q.z, 2), same = this.C.pois.filter((p) => p.region === q.region); emit('discover', { poi: q, clues, count: this.count, total: this.total, region: { have: same.filter((p) => this.data.seen[p.id]).length, of: same.length } }); }
  /* 指南针上的标记：玩家自己钉的 > 正在做的活动 > 近处的地点。没发现的只给方向，不给名字 */
  marks(p, extra = []) {
    const o = [...extra], add = (k, q, max, f = {}) => { const dx = q.x - p.x, dz = q.z - p.z, d = hyp(dx, dz); if (d < max && d > 8) o.push({ kind: k, id: q.id, x: q.x, z: q.z, dist: d, yaw: Math.atan2(dx, -dz), ...f }); };
    if (this.data.marker) add('marker', this.data.marker, 1e9, { name: '标记' }); for (const q of this.C.pois) if (this.data.seen[q.id]) add('poi', q, 900, { name: q.name, type: q.kind }); else if (this.data.clue[q.id]) add('clue', q, 1500, { type: q.kind }); for (const l of this.C.lifts) add('lift', { ...l.base, id: l.id }, 1200, { name: l.name }); return o.sort((a, b) => a.dist - b.dist);
  }
  /* 眼下可以去的一个地方：只是建议，界面里能关 */
  suggest(p) { if (this.data.marker) return null; let b = null, bd = Infinity; for (const q of this.C.pois) { if (this.data.seen[q.id] || !this.data.clue[q.id]) continue; const d = hyp(q.x - p.x, q.z - p.z), up = Math.max(0, this.T.height(q.x, q.z) - p.y), s = d + up * 9; if (s < bd) { bd = s; b = q; } } return b && { poi: b, x: b.x, z: b.z, text: b.hint }; }
}
