/* 弯道评价：每次换刃结算上一个弯。质量 = 走刃比例、弧线是否圆顺、弯深。 */
const DEG = Math.PI / 180, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export class CarveMeter {
  constructor() { this.side = 0; this.cur = null; this.count = 0; this.sum = 0; this.best = 0; this.len = 0; this.clean = 0; }
  _new(side, st) { return { side, t: 0, d: 0, carved: 0, g: 0, r: 0, r2: 0, w: 0, turn: 0, yaw: Math.atan2(st.vel.x, -st.vel.z), v: st.speed, slip: 0 }; }
  /* 返回刚结束的弯，没有就返回 null */
  step(dt, st) {
    if (st.mode !== 'ride' || st.speed < 2.5) { const c = this.cur; this.cur = null; this.side = 0; return c ? this._end(c, st) : null; }
    const s = Math.abs(st.edge) > 6 * DEG && Math.abs(st.slip) < 60 * DEG ? Math.sign(st.edge) : 0; let out = null;
    if (s && s !== this.side) { if (this.cur) out = this._end(this.cur, st); this.side = s; this.cur = this._new(s, st); }
    const c = this.cur; if (!c) return out; const ds = st.speed * dt, yaw = Math.atan2(st.vel.x, -st.vel.z); let dy = yaw - c.yaw; dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI; c.yaw = yaw; c.turn += dy;
    c.t += dt; c.d += ds; c.carved += st.carve * ds; c.slip = Math.max(c.slip, Math.abs(st.slip)); c.g = Math.max(c.g, st.gForce);
    if (Number.isFinite(st.radius) && Math.abs(st.radius) < 80) { const k = 1 / Math.abs(st.radius); c.r += k * ds; c.r2 += k * k * ds; c.w += ds; }
    return out;
  }
  _end(c) {
    if (c.d < 6 || Math.abs(c.turn) < 15 * DEG) return null; const carve = c.carved / c.d, mean = c.w ? c.r / c.w : 0, dev = c.w ? Math.sqrt(Math.max(0, c.r2 / c.w - mean * mean)) / (mean || 1) : 1;
    const round = clamp(1.25 - dev, 0, 1), depth = clamp(Math.abs(c.turn) / (75 * DEG), 0, 1), q = Math.round(100 * carve * (0.55 + 0.25 * round + 0.2 * depth));
    this.count++; this.sum += q; this.len += c.carved; this.best = Math.max(this.best, q); if (q >= 70) this.clean++;
    return { side: c.side, quality: q, carve, round, angle: Math.abs(c.turn), length: c.d, radius: mean ? 1 / mean : Infinity, maxG: c.g, speed: c.v, maxSlip: c.slip };
  }
  get average() { return this.count ? this.sum / this.count : 0; }
}
