/* 一次性声音的固定声部池：摩擦爆发、共振敲击、低频重击、滑音（鸟叫、冰鸣）。
   声部数写死，不够时顶掉最旧、最轻的，所以没有“节点泄漏”这回事。 */
import { Svf, Spat, bpNorm, clamp, TAU } from './core.js';

class Voice { // 公共部分：延时、方位、输出到哪条总线
  constructor(fs, rng) { this.fs = fs; this.r = rng; this.on = false; this.sp = new Spat(fs); this.age = 0; }
  arm(o) { this.on = true; this.age = 0; this.wait = Math.max(0, (o.dly || 0) * this.fs) | 0; this.bus = o.bus || 0; this.send = o.send ?? 0.18; this.world = !!o.world; this.az = o.az || 0; this.wid = o.width ?? (this.world ? 1 : 0.6); this.g = o.g ?? 0.2; this.sp.first = true; this.far = o.far || 0; this.lpc = o.lp ? 1 - Math.exp(-TAU * o.lp / this.fs) : 1; this.ly = 0; }
  aim(yaw) { this.sp.set(this.world ? this.az - yaw : this.az, this.wid); }
}
class Burst extends Voice { // 雪、布、树枝：一团带包络的颗粒噪声，频率可以滑动
  constructor(fs, r) { super(fs, r); this.a = new Svf(); }
  start(o) {
    this.arm(o); const fs = this.fs; this.t = 0; this.at = Math.max(24, (o.a ?? 0.004) * fs); this.hd = (o.h ?? 0) * fs; this.rl = Math.max(48, (o.d ?? 0.1) * fs); this.len = this.at + this.hd + this.rl; this.f0 = o.f ?? 1000; this.f1 = o.f1 ?? this.f0; this.q = o.q ?? 0.7; this.pw = o.curve ?? 2.2;
    this.mix = o.grain ?? 0.5; this.pr = clamp((o.dens ?? 1200) / fs, 1e-6, 0.5); this.kn = Math.sqrt(3 * (1 - this.mix)); this.ki = Math.sqrt(this.mix / this.pr) * 0.7; this.lump = 1; this.lt = 1; this.lk = (o.lump ?? 0.35); this.lr = Math.max(1, fs / (o.lumpHz ?? 45)) | 0;
  }
  tick() {
    const t = this.t++, fs = this.fs; if ((t & 31) === 0) { const u = clamp(t / this.len), f = this.f0 * Math.pow(this.f1 / this.f0, u); this.a.set(f / fs, this.q); this.n = bpNorm(f, this.q, fs) * 0.9; }
    if (t % this.lr === 0) this.lt = 1 + this.lk * this.r.n() * 1.6; this.lump += (this.lt - this.lump) * 0.004;
    const e = t < this.at ? 0.5 - 0.5 * Math.cos(Math.PI * t / this.at) : t < this.at + this.hd ? 1 : Math.pow(Math.max(0, 1 - (t - this.at - this.hd) / this.rl), this.pw); let x = this.r.n() * this.kn; const u = this.r.u(); if (u < this.pr) x -= Math.log(this.r.u() + 1e-9) * this.ki * (u < this.pr / 2 ? 1 : -1);
    if (t >= this.len) this.on = false; return this.a.tick(x) * this.n * e * Math.max(0, this.lump);
  }
}
class Modal extends Voice { // 木、石、钢、板体：短促接触激发几个衰减正弦
  constructor(fs, r) { super(fs, r); this.y1 = new Float64Array(8); this.y2 = new Float64Array(8); this.c1 = new Float64Array(8); this.c2 = new Float64Array(8); this.k = new Float64Array(8); }
  start(o) {
    this.arm(o); const fs = this.fs; this.m = Math.min(8, o.f.length); this.t = 0; let T = 0.02; const det = 1 + (o.rnd ?? 0.03) * this.r.n();
    for (let i = 0; i < this.m; i++) { const f = Math.min(o.f[i] * det * (1 + 0.012 * this.r.n()), fs * 0.45), tt = Array.isArray(o.t) ? o.t[i] : o.t * Math.pow(o.f[0] / o.f[i], 0.6), R = Math.exp(-6.91 / (tt * fs)), w = TAU * f / fs; T = Math.max(T, tt); this.c1[i] = 2 * R * Math.cos(w); this.c2[i] = -R * R; this.k[i] = Math.sin(w) * (o.a ? o.a[i] : 1 / (1 + 0.35 * i)); this.y1[i] = this.y2[i] = 0; }
    this.ex = Math.max(3, (o.hard ?? 0.0006) * fs); this.nz = o.noise ?? 0.25; this.en = 2 / this.ex; this.len = (T * 1.1) * fs + this.ex;
  }
  tick() { const t = this.t++; let x = 0; if (t < this.ex) { x = (0.5 - 0.5 * Math.cos(TAU * t / this.ex)) * this.en * (1 + this.nz * this.r.n() * 3); } let y = 0; for (let i = 0; i < this.m; i++) { const v = this.c1[i] * this.y1[i] + this.c2[i] * this.y2[i] + x * this.k[i]; this.y2[i] = this.y1[i]; this.y1[i] = v; y += v; } if (t > this.len) this.on = false; return y; }
}
class Thump extends Voice { // 身体、雪层的低频冲击
  start(o) { this.arm(o); const fs = this.fs; this.t = 0; this.f0 = o.f ?? 110; this.f1 = o.f1 ?? 48; this.d = (o.d ?? 0.16) * fs; this.at = (o.a ?? 0.004) * fs; this.ph = 0; }
  tick() { const t = this.t++; if (t > this.d * 1.3) { this.on = false; return 0; } const e = Math.exp(-5 * t / this.d) * (t < this.at ? t / this.at : 1) * clamp((this.d * 1.3 - t) / (this.d * 0.25)), f = this.f1 + (this.f0 - this.f1) * Math.exp(-9 * t / this.d); this.ph += TAU * f / this.fs; return Math.sin(this.ph) * e; }
}
class Tone extends Voice { // 鸟叫、冰鸣、钟以外的滑音：频率折线 + 轻微颤动 + 气声
  constructor(fs, r) { super(fs, r); this.s = new Svf(); }
  start(o) { this.arm(o); this.seg = o.seg; this.t = 0; this.len = o.seg[o.seg.length - 1][0] * this.fs; this.ph = 0; this.h2 = o.h2 ?? 0.12; this.vib = o.vib ?? 0; this.vr = o.vr ?? 30; this.br = o.breath ?? 0.05; this.am = o.am ?? 0; this.amr = o.amr ?? 90; this.i = 0; this.fk = 0; }
  tick() {
    const t = this.t++, s = t / this.fs, S = this.seg; if (t >= this.len) { this.on = false; return 0; } while (this.i < S.length - 2 && s >= S[this.i + 1][0]) this.i++; const a = S[this.i], b = S[this.i + 1], u = (s - a[0]) / (b[0] - a[0]), uu = u * u * (3 - 2 * u), f = a[1] * Math.pow(b[1] / a[1], u) * (1 + this.vib * Math.sin(TAU * this.vr * s)), g = a[2] + (b[2] - a[2]) * uu;
    this.ph += TAU * f / this.fs; if (this.ph > TAU) this.ph -= TAU; if ((t & 31) === 0) { this.s.set(f / this.fs, 12); this.n = bpNorm(f, 12, this.fs); } const nz = this.br ? this.s.tick(this.r.n()) * this.n * this.br * 1.7 : 0;
    return (Math.sin(this.ph) + this.h2 * Math.sin(2 * this.ph + 0.6) + nz) * g * (1 - this.am * (0.5 + 0.5 * Math.sin(TAU * this.amr * s)));
  }
}
export class Voices {
  constructor(fs, rng, tier = 2) { const mk = (K, n) => Array.from({ length: n }, () => new K(fs, rng)); this.fs = fs; this.P = { burst: mk(Burst, 22), modal: mk(Modal, 12), thump: mk(Thump, 6), tone: mk(Tone, 10) }; this.all = Object.values(this.P).flat(); this.max = 50; this.count = 0; }
  play(kind, o) {
    const pool = this.P[kind]; let v = null, best = -1; const cap = this.max < 50 ? Math.ceil(pool.length * this.max / 50) : pool.length; for (let i = 0; i < cap; i++) { const x = pool[i]; if (!x.on) { v = x; break; } const s = x.wait > 0 ? 0 : x.age / this.fs + 0.02 / (x.g + 0.01); if (s > best) { best = s; v = x; } }
    if (v.on) { v.steal = v.lastOut || 0; } else v.steal = 0; v.start(o); this._aim(v); return v;
  }
  _aim(v) { v.aim(this.yaw || 0); }
  /* out: [主总线L, R, 环境总线L, R]；rev：混响输入 [动作, 环境] */
  render(yaw, out, rev, n0, n) {
    this.yaw = yaw; let c = 0;
    for (const v of this.all) {
      if (!v.on) { if (v.steal) v.steal = 0; continue; } c++; if (v.world) v.aim(yaw); const L = out[v.bus * 2], R = out[v.bus * 2 + 1], S = rev[v.bus], sp = v.sp, g = v.g;
      for (let i = n0; i < n0 + n; i++) {
        let y = 0; if (v.wait > 0) v.wait--; else if (v.on) y = v.tick() * g; if (v.steal) { y += v.steal; v.steal *= 0.985; if (Math.abs(v.steal) < 1e-5) v.steal = 0; } if (v.lpc < 1) y = v.ly += v.lpc * (y - v.ly); v.lastOut = y; v.age++; sp.tick(y); L[i] += sp.l; R[i] += sp.r; S[i] += y * v.send;
      }
      if (!v.on) v.lastOut = 0;
    }
    this.count = c;
  }
}
