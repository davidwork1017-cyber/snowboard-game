/* 天气：纯数据、确定性。state(t) 给物理和渲染；五种预设之间按 t 平滑过渡。
   约定：windX/windZ 米每秒（世界坐标，吹向）；sunAzim 弧度，0 = 正北(-z)，顺时针（π/2 = 正东 +x）；sunElev 弧度。 */
import { sunAt, hourOf, shareOf } from './clock.js';
const D = Math.PI / 180;
export const PRESETS = {
  //          风速  阵风  降雪   能见度   太阳高/方位(度)   云量  气温  新雪   霾    雾   云底  云厚  日光  标题
  clear:    { wind: 3, gust: .15, snowfall: 0, visibility: 60000, sunElev: 34, sunAzim: 148, cloud: .16, tempC: -6, freshSnow: .35, haze: .10, fog: 0, cloudBase: 2600, cloudThick: 700, sunVis: 1, overcast: 0, cirrus: .35, name: '晴' },
  thin:     { wind: 5, gust: .25, snowfall: 0, visibility: 32000, sunElev: 30, sunAzim: 165, cloud: .40, tempC: -8, freshSnow: .4, haze: .20, fog: 0, cloudBase: 2100, cloudThick: 900, sunVis: .88, overcast: .10, cirrus: .85, name: '薄云' },
  snow:     { wind: 5, gust: .3, snowfall: .5, visibility: 1500, sunElev: 30, sunAzim: 170, cloud: .97, tempC: -5, freshSnow: .75, haze: .5, fog: .75, cloudBase: 1700, cloudThick: 1200, sunVis: .10, overcast: .92, cirrus: 0, name: '降雪' },
  gale:     { wind: 15, gust: .5, snowfall: .04, visibility: 9000, sunElev: 28, sunAzim: 160, cloud: .35, tempC: -16, freshSnow: .12, haze: .35, fog: .15, cloudBase: 2300, cloudThick: 800, sunVis: .85, overcast: .15, cirrus: .5, name: '大风' },
  storm:    { wind: 17, gust: .55, snowfall: 1, visibility: 170, sunElev: 26, sunAzim: 175, cloud: 1, tempC: -13, freshSnow: 1, haze: 1, fog: 1, cloudBase: 1500, cloudThick: 1500, sunVis: .015, overcast: 1, cirrus: 0, name: '暴风雪' },
  sunset:   { wind: 2.5, gust: .15, snowfall: 0, visibility: 45000, sunElev: 4.6, sunAzim: 236, cloud: .40, tempC: -11, freshSnow: .35, haze: .16, fog: 0, cloudBase: 2500, cloudThick: 700, sunVis: 1, overcast: 0, cirrus: .9, name: '日落' },
};
export const ORDER = ['clear', 'thin', 'snow', 'storm', 'gale', 'thin', 'sunset'];
const KEYS = Object.keys(PRESETS.clear).filter((k) => k !== 'name'), WIND_DIR = [0.94, -0.34];
const sm = (t) => t * t * (3 - 2 * t);
function mix(a, b, f) { const o = {}; for (const k of KEYS) { let x = a[k], y = b[k]; o[k] = k === 'visibility' ? Math.exp(Math.log(x) + (Math.log(y) - Math.log(x)) * f) : x + (y - x) * f; } return o; }

export class Weather {
  /* opt: fixed 固定预设名；start 起始预设；hold 每种停留秒数；blend 过渡秒数；
     day 一整天的秒数（0 = 不走钟，用预设自带的太阳）；hour 起始时刻 */
  constructor(opt = {}) { this.fixed = PRESETS[opt.fixed] ? opt.fixed : null; this.hold = opt.hold || 240; this.blend = opt.blend || 60; this.offset = Math.max(0, ORDER.indexOf(opt.start || 'clear')) * (this.hold + this.blend); this.queue = null; this.day = opt.day || 0; this.u0 = shareOf(opt.hour === undefined ? 9.5 : opt.hour); this.hourFix = null; }
  /* 拨钟：hour 为 null 时恢复预设自带的太阳；run=false 停在该时刻，true 从该时刻继续走（要有 day） */
  setHour(hour, t = 0, run = false) { if (hour === null) { this.hourFix = null; this.noClock = true; return; } this.noClock = false; if (run && this.day) { this.hourFix = null; this.u0 = shareOf(hour) - t / this.day; } else this.hourFix = hour; }
  hourAt(t) { return this.noClock ? null : this.hourFix !== null ? this.hourFix : this.day ? hourOf(this.u0 + t / this.day) : null; }
  /* 手动切换：从 t 时刻的当前状态用 sec 秒过渡到 name，之后保持 */
  set(name, t, sec = 12) { if (!PRESETS[name]) return; this.queue = { from: this._raw(t), t0: t, sec: Math.max(1e-3, sec), to: name }; this.fixed = name; }
  _raw(t) {
    if (this.queue) { const f = Math.min(1, Math.max(0, (t - this.queue.t0) / this.queue.sec)); return mix(this.queue.from, PRESETS[this.queue.to], sm(f)); }
    if (this.fixed) return mix(PRESETS[this.fixed], PRESETS[this.fixed], 0);
    const L = this.hold + this.blend, p = (((t + this.offset) / L) % ORDER.length + ORDER.length) % ORDER.length, i = Math.floor(p), u = (p - i) * L; return mix(PRESETS[ORDER[i]], PRESETS[ORDER[(i + 1) % ORDER.length]], sm(Math.max(0, (u - this.hold) / this.blend)));
  }
  _preset(t) { if (this.fixed) return this.fixed; const L = this.hold + this.blend, p = (((t + this.offset) / L) % ORDER.length + ORDER.length) % ORDER.length; return ORDER[Math.round(p) % ORDER.length]; }
  state(t) {
    const s = this._raw(t); s.preset = this._preset(t); s.sunElev *= D; s.sunAzim *= D; s.time = t; s.trueElev = s.sunElev; s.trueAzim = s.sunAzim; s.night = 0; s.light = 1; const h = this.hourAt(t); s.hour = h; if (h !== null) Object.assign(s, sunAt(h));
    // 阵风：几条不可通约的正弦叠加，纯函数，回放一致
    const g = 0.5 * Math.sin(t * 0.37) + 0.3 * Math.sin(t * 0.83 + 1.7) + 0.2 * Math.sin(t * 1.91 + 4.1), a = 0.25 * Math.sin(t * 0.11) + 0.12 * Math.sin(t * 0.29 + 2), w = s.wind * (1 + s.gust * g), c = Math.cos(a), n = Math.sin(a);
    s.windX = w * (WIND_DIR[0] * c - WIND_DIR[1] * n); s.windZ = w * (WIND_DIR[1] * c + WIND_DIR[0] * n); s.windSpeed = w; s.gustNow = g;
    // 谷底云海：夜里到上午、晴天才有；雪天散掉
    const hh = h === null ? (s.sunElev < .15 ? 7 : 11) : h, morn = Math.max(0, 1 - Math.abs(((hh + 29.5) % 24) - 12) / 5.5); s.sea = (.25 + .75 * Math.min(1, morn * 1.6)) * Math.max(0, 1 - s.snowfall * 3) * Math.max(0, 1 - Math.max(0, w - 7) / 7); s.blow = Math.min(1, Math.max(0, (w - 6.5) / 9)); return s;
  }
}
