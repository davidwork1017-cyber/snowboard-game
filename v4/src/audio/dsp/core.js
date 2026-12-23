/* 声音引擎的基础件：随机数、滤波器、噪声调制、空间定位。纯 JS，不碰 Web Audio，
   在 AudioWorklet、ScriptProcessor 和 Node 里跑的是同一份代码。 */
export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const db = (d) => Math.pow(10, d / 20);
export const wrapPi = (a) => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };

/* xorshift32：固定种子，结果可复现 */
export class Rng {
  constructor(seed = 1) { this.s = (seed | 0) || 0x2545f491; }
  u() { let s = this.s; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; this.s = s; return (s >>> 0) / 4294967296; }
  n() { return this.u() * 2 - 1; } // 均匀，方差 1/3
  range(a, b) { return a + (b - a) * this.u(); }
  pick(a) { return a[Math.min(a.length - 1, (this.u() * a.length) | 0)]; }
}

/* 状态变量滤波器（TPT），参数可以逐块改而不出咔哒声 */
export class Svf {
  constructor() { this.a = 0; this.b = 0; this.set(0.1, 0.7); }
  set(fn, q) { // fn = f / fs
    const g = Math.tan(Math.PI * Math.min(0.47, fn)), k = 1 / q; this.k = k; this.a1 = 1 / (1 + g * (g + k)); this.a2 = g * this.a1; this.a3 = g * this.a2;
  }
  tick(x) { const v3 = x - this.b, v1 = this.a1 * this.a + this.a2 * v3, v2 = this.b + this.a2 * this.a + this.a3 * v3; this.a = 2 * v1 - this.a; this.b = 2 * v2 - this.b; this.bp = v1 * this.k; this.lp = v2; return this.bp; }
  hp(x) { this.tick(x); return x - this.bp - this.lp; }
}
/* 单位方差白噪声过带通后仍是单位方差所需的增益 */
export const bpNorm = (f, q, fs) => Math.sqrt((fs / 2) / (Math.PI / 2 * f / q));

export class OnePole { constructor(fn = 0.1) { this.y = 0; this.set(fn); } set(fn) { this.c = 1 - Math.exp(-TAU * Math.min(0.45, fn)); } tick(x) { return (this.y += this.c * (x - this.y)); } }

/* 平滑的一维随机函数，值域约 ±1，用来当随距离或时间变化的起伏 */
export class Wander {
  constructor(rng) { this.r = rng; this.p = rng.u(); this.a = rng.n(); this.b = rng.n(); this.c = rng.n(); this.d = rng.n(); }
  step(dp) { // dp：走过多少个格点
    this.p += Math.min(dp, 4); while (this.p >= 1) { this.p -= 1; this.a = this.b; this.b = this.c; this.c = this.d; this.d = this.r.n(); }
    const t = this.p, { a, b, c, d } = this; return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
}

/* 点声源定位：左右声级差 + 双耳时间差 + 头部遮挡的高频衰减。az 相对视线，正 = 右 */
export class Spat {
  constructor(fs) { this.fs = fs; this.buf = new Float32Array(128); this.i = 0; this.gl = this.gr = 0.7; this.dl = this.dr = 0; this.tl = this.tr = 0.7; this.el = this.er = 0; this.cl = this.cr = 1; this.yl = this.yr = 0; this.first = true; }
  set(az, width = 1) {
    const s = Math.sin(az) * width, back = 1 - 0.15 * (1 - Math.cos(az)) / 2, a = (s + 1) * Math.PI / 4;
    this.tl = Math.cos(a) * back; this.tr = Math.sin(a) * back; const d = 0.00062 * this.fs; this.el = Math.max(0, s) * d; this.er = Math.max(0, -s) * d;
    const shade = (k) => 1 - Math.exp(-TAU * lerp(17000, 2600, Math.max(0, k)) / this.fs), b = Math.max(0, -Math.cos(az)) * 0.35; this.cl = shade(Math.max(0, s) + b); this.cr = shade(Math.max(0, -s) + b);
    if (this.first) { this.first = false; this.gl = this.tl; this.gr = this.tr; this.dl = this.el; this.dr = this.er; }
  }
  read(d) { const p = this.i - d + 128, j = Math.floor(p), f = p - j; return this.buf[j & 127] * (1 - f) + this.buf[(j + 1) & 127] * f; }
  tick(x) { // 结果放 this.l / this.r
    this.i = (this.i + 1) & 127; this.buf[this.i] = x; const k = 0.0015; this.gl += (this.tl - this.gl) * k; this.gr += (this.tr - this.gr) * k; this.dl += (this.el - this.dl) * k; this.dr += (this.er - this.dr) * k;
    this.yl += this.cl * (this.read(this.dl + 1) * this.gl - this.yl); this.yr += this.cr * (this.read(this.dr + 1) * this.gr - this.yr); this.l = this.yl; this.r = this.yr;
  }
}
