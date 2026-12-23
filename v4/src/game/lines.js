/* 自动认出玩家在滑哪条线：在起点附近出发，沿途依次穿过检查点，允许漏掉两成。
   几条线共用起点时同时跟着，滑偏的自动丢掉。不用玩家按任何键。 */
import { cross } from './activities.js';
const hyp = Math.hypot;
export const LINE = { startR: 30, off: 110, offT: 3, missShare: 0.2, tele: 25, grade: [1, 1.15, 1.35] };
export const gradeOf = (time, par, k = LINE.grade) => (par && time ? (time <= par * k[0] ? 3 : time <= par * k[1] ? 2 : time <= par * k[2] ? 1 : 0) : 0);

export class LineTracker {
  constructor(lines) { this.lines = lines; this.run = new Map(); this.active = null; this.last = null; this.scan = 0; }
  clear() { this.run.clear(); this.active = null; }
  /* total：当前总分；emit(type, data)。返回刚滑完的结果或 null */
  step(dt, st, events, total, emit) {
    const q = st.pos, p = this.last || { ...q }; this.last = { x: q.x, y: q.y, z: q.z }; let hurt = false, tele = hyp(q.x - p.x, q.z - p.z) > LINE.tele, crash = 0;
    for (const e of events) { if (e.type === 'rewind') { hurt = true; tele = false; } if (e.type === 'safepoint' || (e.type === 'lift' && e.on) || e.type === 'bounds') tele = true; if (e.type === 'crash') crash++; }
    if (tele) { if (this.active) emit('lineOff', { id: this.active.L.id }); this.clear(); return null; } let done = null;
    if ((this.scan -= dt) <= 0) { this.scan = 0.1; for (const L of this.lines) { const s = L.start, d = hyp(q.x - s.x, q.z - s.z); if (d < LINE.startR && !['hike', 'lift', 'crash'].includes(st.mode)) { const c = this.run.get(L.id); if (!c || (c.i === 0 && c.t > 8)) this.run.set(L.id, { L, t: -1, i: 0, missed: 0, top: 0, air: 0, crash: 0, valid: true, off: 0, s0: total, splits: [] }); } } }
    for (const [id, c] of this.run) {
      const L = c.L, s = L.start; if (c.t < 0) { const k = (q.x - s.x) * Math.sin(s.yaw) - (q.z - s.z) * Math.cos(s.yaw); if (hyp(q.x - s.x, q.z - s.z) > LINE.startR + 12 || st.mode === 'hike') this.run.delete(id); else if (k > 2 && st.speed > 1.5) { c.t = 0; c.s0 = total; } continue; }
      c.t += dt; if (hurt) c.valid = false; c.crash += crash; c.top = Math.max(c.top, st.speed); if (st.air && st.air.on) c.air = Math.max(c.air, st.air.time);
      for (let k = c.i; k < Math.min(c.i + 3, L.cps.length); k++) { const g = L.cps[k], x = cross(p, q, g); if (!x || Math.abs(x.off) > g.half) continue; c.missed += k - c.i; c.i = k + 1; const t = c.t - dt * (1 - x.f); c.splits.push(+t.toFixed(1)); if (c === this.active) emit('lineCp', { id, i: k, n: L.cps.length, time: t }); if (c.i >= L.cps.length) c.t = t; break; }
      if (c.i >= L.cps.length) { this.run.delete(id); if (this.active === c) this.active = null; if (c.missed <= Math.max(1, Math.floor(L.cps.length * LINE.missShare))) { const r = { id, name: L.name, time: c.t, score: Math.round(total - c.s0), top: c.top, air: c.air, crashes: c.crash, valid: c.valid, splits: c.splits, grade: gradeOf(c.t, L.par) }; if (!done || L.len > done.len) done = { ...r, len: L.len }; } continue; }
      /* 离线太远：和当前这一段路线的距离 */
      const a = c.i ? L.cps[c.i - 1].d : 0, b = L.cps[Math.min(c.i + 1, L.cps.length - 1)].d; c.chk = (c.chk || 0) - dt; if (c.chk <= 0) { c.chk = 0.5; let m = Infinity; for (let d = Math.max(0, a - 30); d <= b; d += 15) { const g = L.path.at(d); m = Math.min(m, hyp(q.x - g.x, q.z - g.z)); } c.off = m > LINE.off ? c.off + 0.5 : 0; }
      if (c.off >= LINE.offT) { this.run.delete(id); if (this.active === c) { this.active = null; emit('lineOff', { id }); } }
    }
    let best = this.active && this.run.get(this.active.L.id) === this.active ? this.active : null; if (!best) { for (const c of this.run.values()) if (c.i >= 2 && (!best || c.missed < best.missed || (c.missed === best.missed && c.off < best.off))) best = c; if (best) { this.active = best; emit('lineOn', { id: best.L.id, name: best.L.name, diff: best.L.diff }); } } return done;
  }
}
