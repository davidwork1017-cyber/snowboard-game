/* 天气和时段合成一份给渲染、物理、声音用的状态。
   天气模块带钟（有 setHour）时：「自动」让钟一直走，选了时段就把钟拨过去停住；没有钟时退回老办法，只改太阳位置。 */
const D = Math.PI / 180, mix = (a, b, f) => a + (b - a) * f, sm = (t) => t * t * (3 - 2 * t);
/* 没有钟时用：时刻 → 太阳高度、方位（度）。按冬末中纬度取值；夜里是月光，见 state() */
export const HOURS = { '7.5': [9, 118], '12': [41, 178], '16.8': [8.5, 233], '21': [31, 150] };
/* 一整天 40 分钟（夜里走得快，约 10 分钟），开局是上午；固定成「日落」天气又没选时段时，钟停在太阳快下山的时候 */
export const DAY = { secs: 2400, hour: 9.5, dusk: 17 };
export class SkyClock {
  constructor(weather) { this.w = weather; this.to = null; this.from = null; this.t0 = 0; this.last = null; this.n0 = this.n1 = 0; this.pick = 'auto'; this.mv = null; this.skew = 0; }
  get fixed() { return this.w.fixed; }
  /* 钟在走，或者被拨过：用天气模块的钟 */
  get ticking() { return !!this.w.setHour && !!this.w.day; }
  setTime(id, t, sec = 6, hour) {
    t -= this.skew; if (this.ticking && id === 'hold') { const h = Number.isFinite(+hour) && hour !== undefined ? +hour : this._hour(t); this.pick = 'hold'; this.mv = null; this.w.setHour(h, t); return; }
    if (this.ticking) { const was = this.pick; this.pick = HOURS[id] ? String(id) : 'auto'; if (was === 'hold' && this.pick === 'auto' && this.w.fixed !== 'sunset') { this.w.setHour(this._hour(t), t, true); return; } return this._wind(t, sec); }
    const h = HOURS[id] || null, L = this.last; this.from = L ? [L.sunElev / D, L.sunAzim / D] : null; this.n0 = L ? L.night || 0 : 0; this.to = h; this.n1 = String(id) === '21' ? 1 : 0; this.t0 = t; this.sec = Math.max(1e-3, sec); this.on = !!(h || this.from);
  }
  set(name, t, sec) { t -= this.skew; if (name === 'auto') { this.w.fixed = null; this.w.queue = null; } else this.w.set(name, t, sec); if (this.ticking && this.pick === 'auto') this._wind(t, sec || 6); }
  /* 往前拨到该在的时刻（不倒着走）；goal 为 null 表示从现在接着走 */
  _wind(t, sec) {
    const now = this._hour(t), goal = this.pick !== 'auto' ? +this.pick : this.w.fixed === 'sunset' ? DAY.dusk : null;
    if (goal === null) { if (this.mv) { this.mv = null; this.w.setHour(now, t, true); } return; }
    if (this.mv && this.mv.goal === goal) return; this.mv = { a: now, d: (((goal - now) % 24) + 24) % 24, t0: t, sec: Math.max(1e-3, sec), goal };
  }
  hourAt(t) { return this._hour(t - this.skew); }
  _hour(t) { const m = this.mv; return m ? (m.a + m.d * sm(Math.min(1, Math.max(0, (t - m.t0) / m.sec)))) % 24 : this.w.hourAt ? this.w.hourAt(t) : null; }
  /* 暂停菜单里天气和钟都停住 */
  wait(dt) { this.skew += dt; }
  state(t) {
    t -= this.skew;
    if (this.ticking) { if (this.mv) this.w.setHour(this._hour(t), t); return (this.last = this.w.state(t)); }
    const s = this.w.state(t); if (!this.w.setHour) s.night = 0; if (this.on) { const k = sm(Math.min(1, Math.max(0, (t - this.t0) / this.sec))), own = [s.sunElev / D, s.sunAzim / D], b = this.to || own, a = this.from || b; if (k >= 1 && !this.to) this.on = false; s.sunElev = mix(a[0], b[0], k) * D; s.sunAzim = mix(a[1], b[1], k) * D; s.night = mix(this.n0, this.n1, k); } return (this.last = s);
  }
}
