/* 天气和时段合成一份给渲染、物理、声音用的状态。时段只改太阳位置；「自动」就用天气自己的太阳。 */
const D = Math.PI / 180, mix = (a, b, f) => a + (b - a) * f, sm = (t) => t * t * (3 - 2 * t);
/* 时刻 → 太阳高度、方位（度）。按冬末中纬度取值；夜里是月光，见 state() */
export const HOURS = { '7.5': [9, 118], '12': [41, 178], '16.8': [8.5, 233], '21': [31, 150] };
export class SkyClock {
  constructor(weather) { this.w = weather; this.to = null; this.from = null; this.k = 1; this.t0 = 0; this.last = null; this.n0 = this.n1 = 0; }
  get fixed() { return this.w.fixed; }
  setTime(id, t, sec = 6) { const h = HOURS[id] || null, L = this.last; this.from = L ? [L.sunElev / D, L.sunAzim / D] : null; this.n0 = L ? L.night || 0 : 0; this.to = h; this.n1 = String(id) === '21' ? 1 : 0; this.t0 = t; this.sec = Math.max(1e-3, sec); this.on = !!(h || this.from); }
  set(name, t, sec) { if (name === 'auto') { this.w.fixed = null; this.w.queue = null; } else this.w.set(name, t, sec); }
  state(t) {
    const s = this.w.state(t); s.night = 0; if (this.on) { const k = sm(Math.min(1, Math.max(0, (t - this.t0) / this.sec))), own = [s.sunElev / D, s.sunAzim / D], b = this.to || own, a = this.from || b; if (k >= 1 && !this.to) this.on = false; s.sunElev = mix(a[0], b[0], k) * D; s.sunAzim = mix(a[1], b[1], k) * D; s.night = mix(this.n0, this.n1, k); } return (this.last = s);
  }
}
