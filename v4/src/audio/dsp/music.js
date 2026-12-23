/* 音乐层：程序生成，很少的音。长长的垫音 + 偶尔几个琴音，奏一段、停一段。
   速度快时让位给风和板；暴风雪和夜里更低更暗；发现新地点时给一个上行的小句。 */
import { clamp, lerp, smooth, TAU } from './core.js';
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12), RATE = 64;
const BRIGHT = [[38, 50, 57, 64, 66], [35, 47, 54, 62, 64], [31, 43, 55, 62, 66], [33, 45, 57, 59, 64], [38, 50, 54, 61, 64]], DARK = [[33, 45, 52, 57, 60], [29, 41, 53, 55, 60], [26, 38, 50, 57, 65], [28, 40, 52, 59, 62]];
const NOTES_B = [62, 64, 66, 69, 71, 74, 76, 78, 81], NOTES_D = [57, 60, 62, 64, 67, 69, 72];
export class Music {
  constructor(fs, rng) {
    this.fs = fs; this.r = rng; this.k = 0; this.pad = Array.from({ length: 5 }, () => ({ f: 0, t: 0, p: [rng.u(), rng.u(), rng.u()], g: 0, dg: 0, tg: 0, y: 0, y2: 0, pan: 0 })); this.keys = Array.from({ length: 8 }, () => ({ on: false })); this.t = 0; this.chord = 0; this.nextChord = 0; this.nextKey = 6; this.play = 0; this.phase = 'rest'; this.phaseT = 14; this.lfo = 0; this.act = 0;
  }
  note(m, g, dly = 0) { let k = this.keys.find((x) => !x.on) || this.keys.reduce((a, b) => (a.t > b.t ? a : b)); const f = hz(m); Object.assign(k, { on: true, t: 0, wait: dly * this.fs | 0, g, w: [1, 2.001, 3.004, 4.012].map((h) => TAU * f * h / this.fs), p: [0, 0, 0, 0], d: [0.9, 1.6, 2.6, 4].map((d) => Math.exp(-d * Math.pow(f / 300, 0.35) / this.fs)), a: [1, 0.32, 0.11, 0.05], pan: this.r.n() * 0.45 }); }
  discover() { const N = [62, 66, 69, 74, 76]; for (let i = 0; i < N.length; i++) this.note(N[i], 0.05 - i * 0.004, 0.1 + i * 0.34 + this.r.u() * 0.03); if (this.phase === 'rest') { this.phase = 'play'; this.phaseT = 45; this.nextChord = 0; } }
  _coef(P) {
    const dt = RATE / this.fs, r = this.r; this.t += dt; this.phaseT -= dt; this.lfo += dt; if (this.phaseT <= 0) { this.phase = this.phase === 'play' ? 'rest' : 'play'; this.phaseT = this.phase === 'play' ? r.range(70, 120) : r.range(45, 100); if (this.phase === 'play') { this.nextChord = 0; this.nextKey = r.range(4, 9); } }
    const dark = P.mDark, S = dark > 0.55 ? DARK : BRIGHT, on = this.phase === 'play' ? 1 : 0; this.nextChord -= dt; if (this.nextChord <= 0 && on) { this.nextChord = r.range(13, 21); this.chord = (this.chord + 1 + (r.u() * (S.length - 1) | 0)) % S.length; const c = S[this.chord]; this.pad.forEach((v, i) => { v.t = hz(c[i]); v.pan = [-0.1, 0.25, -0.4, 0.45, -0.2][i]; }); }
    const lvl = on * lerp(1, 0.35, P.mSpeed); this.pad.forEach((v, i) => { if (v.f !== v.t && v.g < 0.0006) v.f = v.t; const want = v.f === v.t && v.f ? lvl * [0.05, 0.042, 0.032, 0.026, 0.02][i] * (0.75 + 0.25 * Math.sin(this.lfo * (0.13 + 0.05 * i) + i)) : 0; const k = want > v.g ? 0.28 : 0.45; v.tg = v.g + (want - v.g) * (1 - Math.exp(-dt * k)); if (want < 1e-6 && v.tg < 0.0005) v.tg = 0; v.dg = (v.tg - v.g) / RATE; }); this.cut = 1 - Math.exp(-TAU * lerp(900, 420, dark) * (1 + 0.3 * Math.sin(this.lfo * 0.09)) / this.fs);
    if (on) { this.nextKey -= dt; if (this.nextKey <= 0) { const N = dark > 0.55 ? NOTES_D : NOTES_B, n = 1 + (r.u() * 3 | 0); let i = r.u() * N.length | 0, d = 0; for (let q = 0; q < n; q++) { this.note(N[clamp(i, 0, N.length - 1) | 0], 0.04 * r.range(0.55, 1) * lerp(1, 0.25, P.mSpeed), d); d += r.pick([0.55, 0.82, 1.1, 1.65]); i += r.pick([-2, -1, 1, 2, 3]); } this.nextKey = r.range(5, 14) * lerp(1, 1.8, Math.max(dark, P.mSpeed)); } }
  }
  render(P, L, R, S, n0, n) {
    if (P.g_music < 1e-4) return; const fs = this.fs;
    for (let i = n0; i < n0 + n; i++) {
      if (this.k === 0) this._coef(P); this.k = (this.k + 1) % RATE; let l = 0, r = 0;
      for (const v of this.pad) { v.g += v.dg; if (v.g < 1e-6 || !v.f) continue; let y = 0; for (let j = 0; j < 3; j++) { v.p[j] += v.f * [1, 1.0023, 0.9981][j] / fs; if (v.p[j] >= 1) v.p[j] -= 1; const x = v.p[j]; y += Math.sin(TAU * x) + 0.42 * Math.sin(2 * TAU * x + 0.7) + 0.16 * Math.sin(3 * TAU * x) + 0.09 * Math.sin(4 * TAU * x + 0.3); } v.y += this.cut * (y - v.y); v.y2 += this.cut * (v.y - v.y2); const o = v.y2 * v.g * 0.5; l += o * (1 - v.pan); r += o * (1 + v.pan); }
      for (const k of this.keys) { if (!k.on) continue; if (k.wait > 0) { k.wait--; continue; } const at = Math.min(1, k.t++ / (0.007 * fs)); let y = 0; for (let j = 0; j < 4; j++) { k.p[j] += k.w[j]; if (k.p[j] > TAU) k.p[j] -= TAU; y += Math.sin(k.p[j]) * k.a[j]; k.a[j] *= k.d[j]; } if (k.a[0] < 2e-4) k.on = false; y *= k.g * at; l += y * (1 - k.pan); r += y * (1 + k.pan); }
      L[i] += l; R[i] += r; S[i] += (l + r) * 0.35;
    }
  }
}
