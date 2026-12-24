/* 累不累、冷不冷，都是 0..1，给人物动作用（喘气、垂手、缩肩）。只影响样子，不影响操控。 */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), num = (v, d) => (Number.isFinite(v) ? v : d);
export class Vital {
  constructor() { this.reset(); }
  reset() { this.fatigue = 0; this.cold = null; }
  /* 平滑滑十来分钟才累，弯里压得重、蹬行、扛板走都更费劲；停下来或坐缆车一分多钟缓过来 */
  step(dt, st, w = {}) {
    const m = st.mode, v = num(st.speed, 0), rest = m === 'lift' || m === 'ready' || m === 'finish' || (m === 'ride' && v < 0.6), g = clamp(num(st.gForce, 1) - 1.1, 0, 1.5);
    const r = rest ? -1 / 75 : m === 'hike' ? (v > 0.3 ? 1 / 150 : -1 / 100) : (0.7 + 1.6 * g + (m === 'ride' && v < 4 ? 1.5 : 0)) / 720; this.fatigue = clamp(this.fatigue + dt * r, 0, 0.9);
    /* 体感温度：气温减去风和迎面风；动起来会暖一点，坐缆车吹着不动更冷 */
    const wind = Math.hypot(num(w.windX, 0), num(w.windZ, 0)), feel = num(w.tempC, -6) - 0.7 * wind - 0.12 * Math.min(v, 25) - 5 * num(w.snowfall, 0), to = clamp((-feel - 8) / 22 - (rest ? 0 : 0.15), 0, 1); this.cold = this.cold === null ? to : this.cold + (to - this.cold) * (1 - Math.exp(-dt / 20)); return this;
  }
}
