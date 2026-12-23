/* 整个声音引擎：吃控制量和事件，吐立体声。确定性：同种子、同输入，输出逐采样相同。 */
import { Rng, clamp, lerp, smooth, wrapPi } from './core.js';
import { NAMES, TAUS, DEFAULTS, IDX } from './params.js';
import { Ride } from './ride.js';
import { Wind } from './wind.js';
import { Voices } from './voices.js';
import { Foley } from './foley.js';
import { Ambience } from './ambience.js';
import { Music } from './music.js';
import { Reverb, Master } from './mix.js';
const AZ = IDX.airAz, BLK = 32, BUS = ['ride', 'wind', 'foley', 'amb', 'music'];
export class Engine {
  constructor(fs, seed = 20251) {
    this.fs = fs; const R = (k) => new Rng(seed * 7919 + k * 104729); this.target = Float32Array.from(DEFAULTS); this.cur = Float64Array.from(DEFAULTS); this.P = Object.fromEntries(NAMES.map((n, i) => [n, DEFAULTS[i]])); this.c = TAUS.map((t) => (t > 0 ? 1 - Math.exp(-BLK / (t * fs)) : 1));
    this.V = new Voices(fs, R(3)); this.ride = new Ride(fs, R(1)); this.wind = new Wind(fs, R(2)); this.foley = new Foley(fs, R(4), this.V); this.amb = new Ambience(fs, R(5), this.V); this.music = new Music(fs, R(6)); this.rev = new Reverb(fs); this.master = new Master(fs); this.rk = 0; this.solo = null; this.first = true; this.amb.maxSlots = 6;
    this.b = {}; for (const k of [...BUS, 'vf', 'va']) this.b[k] = [new Float32Array(BLK), new Float32Array(BLK)]; this.rs = [new Float32Array(BLK), new Float32Array(BLK), new Float32Array(BLK)]; this.gain = Object.fromEntries(BUS.map((k) => [k, 0])); this.vout = [...this.b.vf, ...this.b.va]; this.vrev = [this.rs[0], this.rs[1]]; this.mg = 0; this.left = 0; this.pos = 0; this.stale = 0; this.ol = new Float32Array(BLK); this.or = new Float32Array(BLK);
  }
  set(arr) { this.stale = 0; this.target.set(arr); for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) this.target[i] = DEFAULTS[i]; if (this.first) { this.first = false; for (let i = 0; i < NAMES.length; i++) this.P[NAMES[i]] = this.cur[i] = this.target[i]; } }
  setOne(name, v) { if (name in IDX && Number.isFinite(v)) this.target[IDX[name]] = v; }
  event(e) { if (e.type === 'discover') this.music.discover(); else this.foley.event(e, this.P); }
  _space() { // 空间：从林、墙、开阔度得到混响参数
    const P = this.P, tr = clamp(P.trees), wl = clamp(P.wall), op = (1 - tr) * (1 - wl), low = P.tier < 1; this.rev.lines = low ? 4 : 8;
    const t60 = lerp(lerp(1.5, 0.75, tr), 2.5, wl), wl1 = clamp(P.wallL || 40, 8, 340), wr1 = clamp(P.wallR || 60, 8, 340);
    this.rev.set({ t60, damp: lerp(lerp(3200, 2300, tr), 4200, wl), wet: 0.05 * op + 0.42 * tr + 0.62 * wl, pre: lerp(0.03, 0.012, tr), taps: [[2 * wl1 / 340, 0.34 * wl, -0.6, 2600], [2 * wr1 / 340, 0.3 * wl, 0.6, 2300], [0.83, 0.075 * op * (1 - 0.5 * P.snowfall), 0.35, 900], [1.37, 0.045 * op * (1 - 0.5 * P.snowfall), -0.4, 650]] });
  }
  _block() {
    this.stale += BLK / this.fs; // 主线程卡住或停了更新：一秒多后淡出，不会一直停在最后一个声音上
    const P = this.P, t = this.target, n = BLK; const cur = this.cur; for (let i = 0; i < cur.length; i++) { const d = t[i] - cur[i]; if (d === 0) continue; const k = NAMES[i]; let x = i === AZ ? wrapPi(cur[i] + wrapPi(d) * this.c[i]) : cur[i] + d * this.c[i]; if (Math.abs(d) < 1e-6) x = t[i]; P[k] = cur[i] = x; } for (let i = 0; i < 6; i++) { const k = 'a' + i; if (Math.abs(t[IDX[k]] - P[k]) > 3) P[k] = cur[IDX[k]] = t[IDX[k]]; }
    const b = this.b; for (const k in b) { b[k][0].fill(0); b[k][1].fill(0); } for (const x of this.rs) x.fill(0); this.V.max = P.tier < 1 ? 26 : 50; this.amb.maxSlots = P.tier < 1 ? 3 : 6;
    this.ride.render(P, b.ride[0], b.ride[1], 0, n); this.wind.render(P, b.wind[0], b.wind[1], 0, n); this.foley.render(P, b.foley[0], b.foley[1], 0, n); this.amb.render(P, this.wind.gust, b.amb[0], b.amb[1], this.rs[1], 0, n); this.V.render(P.yaw, this.vout, this.vrev, 0, n); this.music.render(P, b.music[0], b.music[1], this.rs[2], 0, n);
    if (this.rk-- <= 0) { this.rk = 24; this._space(); }
    // 各组目标增益：第一人称离板更远（眼高）但隔着头盔，第三人称更开阔
    const T = { ride: 0.037 * P.g_ride * lerp(1, 0.8, P.fp), wind: 0.24 * P.g_wind, foley: 1.1 * P.g_foley, amb: 1.7 * P.g_amb, music: 0.85 * P.g_music }, M = P.g_master * P.live * (1 - smooth(1.2, 1.8, this.stale)), solo = this.solo;
    for (const k of BUS) { const g0 = this.gain[k], g1 = T[k] * (solo && solo !== k ? 0 : 1), d = (g1 - g0) / n; let g = g0; const [L, R] = b[k], v = k === 'foley' ? b.vf : k === 'amb' ? b.va : null, s = k === 'ride' ? null : k === 'foley' ? this.rs[0] : k === 'amb' ? this.rs[1] : k === 'music' ? this.rs[2] : null; for (let i = 0; i < n; i++) { g += d; if (v) { L[i] += v[0][i]; R[i] += v[1][i]; } L[i] *= g; R[i] *= g; if (s) s[i] *= g; } this.gain[k] = g1; }
    const rideSend = lerp(0.16, 0.10, P.fp), dm = (M - this.mg) / n, mu = lerp(1, 0.6, P.fp);
    for (let i = 0; i < n; i++) { this.mg += dm; const rl = b.ride[0][i], rr = b.ride[1][i], send = (rl + rr) * 0.5 * rideSend + this.rs[0][i] * mu + this.rs[1][i] + this.rs[2][i] * 0.6; this.rev.tick(send); this.master.tick((rl + b.wind[0][i] + b.foley[0][i] + b.amb[0][i] + b.music[0][i] + this.rev.l) * this.mg, (rr + b.wind[1][i] + b.foley[1][i] + b.amb[1][i] + b.music[1][i] + this.rev.r) * this.mg); this.ol[i] = this.master.l; this.or[i] = this.master.r; }
    this.mg = M;
  }
  render(L, R) { for (let i = 0; i < L.length; i++) { if (this.pos === 0) this._block(); const l = this.ol[this.pos], r = this.or[this.pos]; L[i] = l === l ? l : 0; R[i] = r === r ? r : 0; this.pos = (this.pos + 1) % BLK; } }
}
