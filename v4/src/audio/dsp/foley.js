/* 人和装备的声音：起跳、落地、抓板、摔倒、碰撞、脚步、固定器、衣物、呼吸。
   事件只带物理量（冲击速度、雪面、雪深），音色由这里换算。 */
import { Svf, Wander, OnePole, bpNorm, clamp, lerp, smooth, TAU } from './core.js';
const BOARD = [104, 221, 347, 540, 782, 1130, 1620], RATE = 64;
export class Foley {
  constructor(fs, rng, voices) {
    this.fs = fs; this.r = rng; this.V = voices; this.k = 0; this.last = {}; this.now = 0;
    const F = () => new Svf(); this.cl = [F(), F()]; this.fl = [F(), F()]; this.cw = new Wander(rng); this.cw2 = new Wander(rng); this.fw = new Wander(rng); this.gc = this.dc = this.gf = this.df = 0; this.dr = [F(), F()]; this.gd = this.dd = 0; this.dw = new Wander(rng);
    this.bf = [F(), F(), F(), F()]; this.gb = this.db = 0; this.bp = 0; this.inh = true; this.hold = 0; this.bw = new Wander(rng); this.bt = 0; this.blp = new OnePole(0.2); this.gasp = 0; this.stp = 0;
  }
  ok(name, gap) { if (this.now - (this.last[name] ?? -9) < gap) return false; this.last[name] = this.now; return true; } // 防止同一声音连发
  /* 雪面被压实或炸开的一声。a 强度 0..1.5 */
  snow(a, s, o = {}) {
    const V = this.V, r = this.r, D = s.depth || 0, w = o.az || 0, j = () => r.range(0.88, 1.14);
    if (s.type === 'powder' || D > 0.12) { V.play('burst', { lp: 620, f: 260 * j(), f1: 120, q: 0.55, a: 0.008, h: 0.03, d: 0.26 + 0.25 * a, g: 0.34 * a, dens: 1500, grain: 0.3, az: w, ...o }); V.play('burst', { dly: 0.05 + (o.dly || 0), f: 1300 * j(), f1: 1700, q: 0.5, a: 0.06, h: 0.05, d: 0.5 + 0.3 * a, g: 0.032 * a, dens: 700, grain: 0.7, lump: 0.8, az: w }); } else if (s.type === 'ice' || s.type === 'lake') { V.play('burst', { f: 3300 * j(), f1: 2100, q: 0.7, a: 0.001, d: 0.1, g: 0.27 * a, dens: 900, grain: 0.7, az: w, ...o }); V.play('modal', { f: [420, 890, 1510, 2740, 4180], t: 0.055, g: 0.24 * a, hard: 0.0004, az: w, dly: o.dly || 0 }); } else if (s.type === 'rock' || s.type === 'wood') { V.play('modal', { f: s.type === 'rock' ? [610, 1240, 2130, 3380, 5100] : [118, 236, 391, 655, 1040], t: s.type === 'rock' ? 0.045 : 0.13, g: 0.34 * a, hard: 0.0006, az: w, dly: o.dly || 0 }); } else {
      const cr = s.type === 'crust'; V.play('burst', { f: 900 * j(), f1: 420, q: 0.5, a: 0.002, h: 0.01, d: 0.13 + 0.12 * a, g: 0.26 * a, dens: cr ? 220 : 900, grain: cr ? 0.9 : 0.6, lump: 0.6, az: w, ...o }); V.play('burst', { dly: 0.012 + (o.dly || 0), f: 3400 * j(), f1: 2100, q: 0.55, a: 0.004, d: 0.18 + 0.15 * a, g: 0.075 * a, dens: cr ? 300 : 800, grain: 0.8, lump: 0.8, az: w }); if (cr) for (let i = 0; i < 3; i++) V.play('modal', { dly: (o.dly || 0) + r.u() * 0.12, f: [380 * j(), 910 * j(), 1720 * j()], t: 0.03, g: 0.13 * a * r.range(0.4, 1), hard: 0.0009, az: w + r.n() * 0.4 });
    }
  }
  rustle(g, d = 0.25, dly = 0) { this.V.play('burst', { dly, f: 2300 * this.r.range(0.8, 1.2), f1: 1500, q: 0.45, a: d * 0.3, d, g, dens: 2500, grain: 0.35, lump: 0.9, lumpHz: 30, curve: 1.4, send: 0.05 }); }
  event(e, P) {
    const V = this.V, r = this.r, s = { type: e.surf || 'groomed', depth: e.depth || 0 }, near = lerp(0.85, 1, P.fp), soft = 1 - 0.75 * smooth(0.05, 0.4, s.depth) * (s.type === 'rock' ? 0 : 1);
    switch (e.type) {
      case 'takeoff': { if (!this.ok('takeoff', 0.18)) return; const a = clamp(0.25 + 0.5 * (e.pop || 0) + 0.02 * (e.v || 0)); if (e.pop) { V.play('modal', { f: BOARD, t: 0.085, g: 0.34 * a * near * (0.35 + 0.65 * soft), hard: 0.0016, noise: 0.5 }); V.play('thump', { f: 150, f1: 82, d: 0.09, g: 0.2 * a }); } this.snow(0.42 * a, s); this.rustle(0.03 * a, 0.2, 0.03); break; }
      case 'land': { if (!this.ok('land', 0.12)) return; const vn = e.vn || 0, a = clamp(vn / 6.5, 0.04, 1.35), h = clamp(vn / 3.2, 0.12, 1.2);
        V.play('thump', { f: lerp(128, 84, clamp(a)), f1: lerp(62, 41, clamp(a)), d: lerp(0.1, 0.26, clamp(a)) * (1 + 0.5 * (1 - soft)), g: 0.62 * a * near, a: lerp(0.012, 0.003, soft) });
        V.play('modal', { f: BOARD, t: 0.07, g: 0.42 * h * h * soft * near, hard: lerp(0.004, 0.0011, soft), noise: 0.6 }); if (soft > 0.5 && vn > 1.5) V.play('modal', { dly: r.range(0.018, 0.05) * (1 + (e.tilt || 0)), f: BOARD.map((f) => f * 1.07), t: 0.05, g: 0.24 * h * near * soft, hard: 0.0012, noise: 0.7 });
        this.snow(0.5 * h + 0.55 * a, s); if (vn > 1.2) { this.rustle(0.05 * h * (0.4 + 0.6 * soft), 0.22, 0.02); V.play('modal', { dly: 0.03, f: [1480, 2310, 3920], t: 0.022, g: 0.05 * h * near * (0.3 + 0.7 * soft), hard: 0.0005, rnd: 0.1 }); } if (e.kind === 'hand') this.snow(0.35, s, { dly: 0.12, az: 0.5 }); if (vn > 3.2) this.gasp = clamp(vn / 7); this.hold = 0; break; }
      case 'grab': V.play('burst', { f: 760, f1: 520, q: 0.6, a: 0.002, d: 0.05, g: 0.16 * near, dens: 3000, grain: 0.2, send: 0.06 }); V.play('modal', { f: BOARD.slice(1, 5), t: 0.035, g: 0.09 * near, hard: 0.0045, send: 0.06 }); this.rustle(0.055 * near, 0.3); break;
      case 'crash': { const a = clamp((e.v || 5) / 14, 0.25, 1.2); if (e.kind === 'tree') this.event({ type: 'tree', v: e.v }, P); else if (e.kind === 'rock') this.event({ type: 'rock', v: e.v }, P);
        V.play('thump', { f: 118, f1: 44, d: 0.24, g: 0.6 * a }); this.snow(0.9 * a, s); V.play('modal', { f: BOARD, t: 0.08, g: 0.3 * a, hard: 0.0018, dly: 0.06, noise: 0.6 }); this.rustle(0.13 * a, 0.5); this.gasp = 0.9; this.hold = 0;
        for (let i = 0, t = 0.14; i < 2 + a * 4; i++) { t += r.range(0.13, 0.32); V.play('modal', { dly: t, f: BOARD.map((f) => f * r.range(0.94, 1.08)), t: 0.05, g: 0.13 * a * r.range(0.4, 1) / (1 + i * 0.25), hard: 0.002, az: r.n() * 0.5 }); } break; }
      case 'thud': { if (!this.ok('thud', 0.07)) return; const a = clamp((e.v || 2) / 9, 0.08, 1); V.play('thump', { f: 112, f1: 50, d: 0.17, g: 0.55 * a }); this.snow(0.75 * a, s, { az: r.n() * 0.4 }); this.rustle(0.09 * a, 0.25); if (e.kind === 'tree') this.event({ type: 'tree', v: (e.v || 2) * 0.7 }, P); if (e.kind === 'rock') this.event({ type: 'rock', v: (e.v || 2) * 0.7 }, P); break; }
      case 'tree': { if (!this.ok('tree', 0.25)) return; const a = clamp((e.v || 3) / 11, 0.08, 1.1); V.play('modal', { f: [96, 171, 263, 418, 690, 1050], t: 0.12, a: [1, 0.9, 0.7, 0.45, 0.3, 0.18], g: 0.75 * a, hard: 0.003, noise: 0.4, send: 0.35 }); V.play('burst', { f: 1900, f1: 3200, q: 0.4, a: 0.03, h: 0.1, d: 0.6, g: 0.11 * a, dens: 260, grain: 0.85, lump: 1, lumpHz: 22 });
        for (let i = 0; i < 3; i++) V.play('burst', { dly: 0.22 + r.u() * 0.7, f: r.range(320, 620), f1: 210, q: 0.5, a: 0.02, d: 0.28, g: 0.18 * a * r.range(0.5, 1), dens: 1500, grain: 0.4, az: r.n(), send: 0.12 }); break; }
      case 'rock': { if (!this.ok('rock', 0.12)) return; const a = clamp((e.v || 3) / 9, 0.06, 1.1); V.play('modal', { f: [520, 1130, 1960, 3240, 4870], t: [0.05, 0.04, 0.035, 0.05, 0.04], a: [1, 0.9, 0.7, 0.5, 0.3], g: 0.42 * a, hard: 0.0005, noise: 0.4, send: 0.4 }); V.play('burst', { f: 2600, f1: 1500, q: 0.5, a: 0.001, d: 0.14, g: 0.16 * a, dens: 420, grain: 0.9 }); V.play('thump', { f: 140, f1: 70, d: 0.1, g: 0.3 * a }); break; }
      case 'brush': { if (!this.ok('brush', 0.3)) return; const a = clamp((e.v || 5) / 14, 0.2, 1); V.play('burst', { f: 2100, f1: 1500, q: 0.4, a: 0.05, h: 0.05, d: 0.35, g: 0.12 * a, dens: 330, grain: 0.85, lump: 1, lumpHz: 26, az: e.az || 0 }); break; }
      case 'bottom': { if (!this.ok('bottom', 0.15)) return; const a = clamp((e.v || 1) / 3.5, 0.1, 1); V.play('thump', { f: 96, f1: 52, d: 0.14, g: 0.4 * a }); V.play('modal', { f: BOARD, t: 0.05, g: 0.16 * a * soft, hard: 0.002 }); break; }
      case 'move': { const a = e.small ? 0.4 : 0.65 + 0.12 * (e.tier || 1); if (this.ok('move', 0.12)) { if (e.kind === 'air') this.rustle(0.055 * a, 0.24); else if (e.kind === 'butter' || e.style === 'flat') { V.play('modal', { f: BOARD.map((f) => f * 0.82), t: 0.10, g: 0.10 * a * near, hard: 0.006, noise: 0.35 }); this.snow(0.16 * a, s); } else { this.rustle(0.04 * a, 0.22); this.snow(0.14 * a, s, { dly: 0.03 }); } }
        if (e.perfect && this.ok('perfect', 0.2)) { const f = 1174.7 * 2 ** ([0, 2, 4, 7, 9, 12][e.run || 0] / 12), g = 0.05 + 0.012 * (e.tier || 1); V.play('modal', { f: [f, f * 2.004, f * 3.01], t: [0.34, 0.16, 0.07], a: [1, 0.34, 0.12], g, hard: 0.0012, send: 0.28 }); V.play('modal', { dly: 0.075, f: [f * 1.5, f * 3.006], t: [0.42, 0.14], a: [1, 0.25], g: g * 0.8, hard: 0.0014, send: 0.34 }); if (e.tier >= 3) V.play('thump', { f: 88, f1: 52, d: 0.16, g: 0.16 }); } break; }
      case 'learn': if (this.ok('learn', 1)) [0, 4, 7, 12].forEach((n, i) => V.play('modal', { dly: 0.05 + i * 0.105, f: [587.3 * 2 ** (n / 12), 1174.7 * 2 ** (n / 12), 1762 * 2 ** (n / 12)], t: [0.5, 0.22, 0.09], a: [1, 0.3, 0.1], g: 0.055, hard: 0.0018, send: 0.35 })); break;
      case 'strap': for (const [t0, n] of (e.on === false ? [[0.05, 0], [0.42, 0]] : [[0.02, 6], [0.46, 7]]).slice(0, e.one ? 1 : 2)) { // 上：棘轮逐齿扣紧；解：扳开卡扣，带子滑出
        for (let i = 0; i < n; i++) { const t = t0 + 0.044 * i + r.range(0, 0.009); V.play('modal', { dly: t, f: [1240, 2350, 3870, 5600], t: 0.013, g: 0.12 * r.range(0.7, 1) * near, hard: 0.0003, noise: 0.5, send: 0.05, rnd: 0.05 }); } const t1 = t0 + 0.044 * n; V.play('modal', { dly: t1, f: [540, 1180, 2260, 3400], t: 0.026, g: 0.22 * near, hard: 0.0007, noise: 0.6, send: 0.05 }); if (!n) V.play('burst', { dly: t1 + 0.04, f: 2400, f1: 3600, q: 0.8, a: 0.05, d: 0.1, g: 0.05, dens: 180, grain: 0.8, send: 0.04 }); } this.rustle(0.05, 0.4); break;
      case 'step': this.step(e, P, s); break;
      case 'push': this.snow(0.24, s, { az: 0.3 }); this.rustle(0.035, 0.2, 0.05); break;
      case 'getup': this.rustle(0.11, 0.5); this.rustle(0.08, 0.35, 0.45); this.snow(0.3, s, { dly: 0.25 }); break;
      case 'chair': V.play('modal', { f: [210, 468, 806, 1390], t: 0.16, g: 0.2, hard: 0.0016, send: 0.1 }); V.play('thump', { f: 90, f1: 60, d: 0.14, g: 0.16 }); this.rustle(0.07, 0.4, 0.05); break;
    }
  }
  /* 一步：脚跟压实、重心滚过、脚尖离开。冷雪有吱嘎声（雪晶粘滑），深雪闷而长 */
  step(e, P, s) {
    const V = this.V, r = this.r, deep = smooth(0.04, 0.35, s.depth), a = (e.a ?? 1) * r.range(0.8, 1.15), az = (e.foot ? 0.16 : -0.16), cold = smooth(-5, -14, e.temp ?? P.temp), near = lerp(0.7, 1, P.fp), hard = s.type === 'ice' || s.type === 'lake' || s.type === 'rock' || s.type === 'wood', T = lerp(0.13, 0.3, deep), o = { az, send: 0.08 };
    V.play('thump', { f: 92, f1: 55, d: 0.09, g: (hard ? 0.18 : 0.12) * a * near, a: 0.006, ...o });
    if (hard) { V.play('modal', { f: s.type === 'wood' ? [140, 285, 470, 760] : [330, 720, 1310, 2380], t: 0.05, g: 0.2 * a * near, hard: 0.0015, ...o }); V.play('burst', { f: 2900, f1: 2000, q: 0.6, a: 0.004, d: 0.07, g: 0.06 * a, dens: 600, grain: 0.8, ...o }); return; }
    const cr = s.type === 'crust', f = lerp(620, 300, deep), dens = cr ? 90 : lerp(190, 420, deep);
    V.play('burst', { lp: lerp(2600, 1300, deep), f, f1: f * 0.62, q: 0.55, a: 0.012, h: T * 0.25, d: T, g: 0.2 * a * near, dens, grain: 0.82, lump: 0.9, lumpHz: 38, curve: 1.5, ...o }); V.play('burst', { dly: 0.02, f: lerp(3300, 1700, deep), f1: 2400, q: 0.5, a: 0.02, h: T * 0.2, d: T * 0.9, g: lerp(0.034, 0.012, deep) * a * near, dens: 260, grain: 0.9, lump: 1, lumpHz: 50, ...o });
    V.play('burst', { dly: T * 1.15, lp: 2200, f: f * 1.5, f1: f, q: 0.5, a: 0.03, d: T * 0.8, g: 0.09 * a * near, dens: 350, grain: 0.85, lump: 0.9, ...o }); if (cold > 0.05 && deep < 0.8) { const f0 = r.range(620, 900); V.play('tone', { dly: 0.03, seg: [[0, f0, 0], [0.03, f0 * 1.25, 1], [0.08, f0 * 1.1, 0.7], [0.13, f0 * 1.42, 0]], h2: 0.5, vib: 0.05, vr: r.range(70, 110), am: 0.75, amr: r.range(85, 140), breath: 0.6, g: 0.022 * cold * a * near, ...o }); } if (deep > 0.3) this.rustle(0.03 * a, 0.25, 0.05);
  }
  _coef(P) {
    const fs = this.fs, dt = RATE / fs, r = this.r, fp = P.fp, sm = (k, x) => (x - this[k]) / RATE; this.now += dt;
    const m = P.motion, w = Math.max(0, 0.55 + 0.75 * this.cw.step((3 + 9 * m) * dt)) * (0.6 + 0.5 * this.cw2.step(34 * dt)); this.dc = sm('gc', 0.06 * Math.pow(clamp(m, 0, 1.6), 1.2) * Math.max(0, w) * lerp(0.55, 1, fp)); for (const c of this.cl) c.set(clamp(1700 + 900 * w, 500, 5000) / fs, 0.5);
    const fr = 9 + 0.75 * P.airU, fl = this.fw.step(fr * dt), F = P.flap; this.df = sm('gf', 0.055 * F * Math.pow(Math.max(0, fl + 0.25), 1.6) * lerp(0.7, 1, fp)); for (const c of this.fl) c.set((330 + 260 * Math.max(0, fl)) / fs, 0.55); // 衣襟被风拍打
    const d = P.drag, dl = this.dw.step((1.5 + d * 1.1) * dt); this.dd = sm('gd', 0.2 * Math.pow(d / 10, 0.8) * Math.max(0.1, 0.7 + 0.7 * dl)); for (const c of this.dr) c.set((520 + 60 * d + 200 * dl) / fs, 0.45);
    // 呼吸：周期和深度随体力，腾空憋气，重落地会呛出一口
    const E = clamp(P.effort), T = lerp(4.6, 1.45, Math.pow(E, 0.8)); if (this.gasp > 0) { this.inh = false; this.bp = 0.0; this.bg = this.gasp * 1.5; this.gasp = 0; this.bt = 0.32; } else if (this.hold > 0) this.hold -= dt; else { const part = this.bt || (this.inh ? 0.42 : 0.58) * T * 0.82 * (this.bv || 1); this.bp += dt / part; if (this.bp >= 1) { this.bp = 0; this.inh = !this.inh; this.bt = 0; this.bg = r.range(0.6, 1.2); this.bv = r.range(0.82, 1.24); this.hold = this.inh ? T * r.range(0.04, 0.3) : T * r.range(0, 0.05); } }
    const x = this.hold > 0 ? 0 : this.bp, env = this.inh ? Math.pow(Math.sin(Math.PI * Math.pow(x, 0.8)), 1.4) : Math.sin(Math.PI * Math.pow(x, 0.55)) * Math.exp(-0.7 * x); this.db = sm('gb', (this.bg || 1) * env * lerp(0.007, 0.06, E) * lerp(0.05, 1, fp) * P.breath);
    const F0 = this.inh ? [720, 1650, 2900, 4300] : [430, 1080, 2250, 3300], bend = 1 + 0.12 * Math.sin(Math.PI * x); this.ba = this.inh ? [0.6, 0.9, 0.55, 0.22] : [1.2, 0.7, 0.3, 0.1]; for (let i = 0; i < 4; i++) { this.bf[i].set(F0[i] * bend / fs, [1.2, 1.5, 1.6, 1.4][i]); } this.bn = F0.map((f, i) => bpNorm(f, [1.2, 1.5, 1.6, 1.4][i], fs)); this.blp.set(lerp(6000, 2600, fp) / fs);
  }
  render(P, L, R, n0, n) {
    const r = this.r;
    for (let i = n0; i < n0 + n; i++) {
      if (this.k === 0) this._coef(P); this.k = (this.k + 1) % RATE; this.gc += this.dc; this.gf += this.df; this.gd += this.dd; this.gb += this.db; let l = 0, rr = 0;
      if (this.gc > 1e-5) { l += this.cl[0].tick(r.n()) * this.gc * 7; rr += this.cl[1].tick(r.n()) * this.gc * 7; } if (this.gf > 1e-5) { l += this.fl[0].tick(r.n()) * this.gf * 14; rr += this.fl[1].tick(r.n()) * this.gf * 14; } if (this.gd > 1e-5) { l += this.dr[0].tick(r.n()) * this.gd * 9; rr += this.dr[1].tick(r.n()) * this.gd * 9; }
      if (this.gb > 1e-6) { const w = r.n() * 1.73; let y = 0; for (let j = 0; j < 4; j++) y += this.bf[j].tick(w) * this.bn[j] * this.ba[j]; y = this.blp.tick(y) * this.gb; l += y; rr += y; }
      L[i] += l; R[i] += rr;
    }
  }
}
