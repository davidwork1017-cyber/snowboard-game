/* 由滑行状态生成板痕、扬雪、落地雪圈。直接吃 sim.state：
     const fx = new RideFx({ terrain, deform: W.deform, spray });
     fx.update(dt, sim.state);               // 每个渲染帧一次（或每个子步一次）
     fx.event(e);                            // sim.events 逐个转发：land / crash / takeoff
     W.render(cam, dt, { lens: fx.lens })    // 第一人称：扑到镜头上的雪粉 0..1 */
const HW = .125, HL = .62, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), sm = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export class RideFx {
  constructor({ terrain, deform, spray }) { this.T = terrain; this.D = deform; this.S = spray; this.last = null; this.mc = this.gc = 0; this.sf = {}; this.air = 0; }
  get lens() { return this.S.lens; }
  reset() { this.last = null; this.D.reset(); }
  event(e) {
    const s = this.st; if (!s) return; const p = s.pos, v = s.vel, sf = this.T.surface(p.x, p.z, this.sf), pw = this._pw(sf); if (e.type === 'land' && !e.minor) { const vn = Math.max(2, Math.abs(e.vn ?? e.v ?? 5)), k = clamp((vn - 1) / 6.5, .22, 1); this.S.burst(p.x, p.y, p.z, { power: k, pw, vx: v.x, vz: v.z, r: .45 }); if (sf.ice < .5 && pw > .1) this.D.pit(p.x, p.z, .45 + .35 * k, Math.min(.35, .05 + .30 * k * pw), .05 * k * pw); }
    else if (e.type === 'crash') { this.S.burst(p.x, p.y + .1, p.z, { power: .75, pw: Math.max(.4, pw), vx: v.x * .8, vz: v.z * .8, r: .6 }); if (sf.ice < .5) this.D.pit(p.x, p.z, .7, .06 + .2 * pw, .05 * pw); }
  }
  _pw(sf) { return clamp(sf.depth / .22, 0, 1) * (1 - sf.groomed) * (1 - (sf.ice || 0)); }
  update(dt, s) {
    this.st = s; const T = this.T, mode = s.mode, p = s.pos, v = s.vel, sp = s.speed; if (dt <= 0) return;
    const sf = T.surface(p.x, p.z, this.sf), pw = this._pw(sf), ice = sf.ice || 0;
    if (mode === 'crash') { /* 翻滚拖出来的乱坑和雪尘 */ this.last = null; this.D.lift(1); if (sp > 1.5) { this.cd = (this.cd || 0) + sp * dt; while (this.cd > .35) { this.cd -= .35; const a = this.S.R() * 6.283; if (ice < .5) this.D.pit(p.x + Math.cos(a) * .3, p.z + Math.sin(a) * .3, .22 + .3 * this.S.R(), .03 + .16 * pw, .03 + .03 * pw); this.S.burst(p.x, p.y, p.z, { power: clamp(sp / 22, .05, .5) * .45, pw: Math.max(.3, pw), vx: v.x, vz: v.z, r: .5 }); } } return; }
    if (mode === 'air' || mode === 'lift' || (s.contact && s.contact.normalForce <= 0)) { this.last = null; this.D.lift(1); return; }
    if (mode === 'hike') { this._steps(s, sf, pw); return; } if (sf.rock > .6) { this.last = null; this.D.lift(1); return; }
    const hd = s.heading, fx = Math.sin(hd), fz = -Math.cos(hd), rx = Math.cos(hd), rz = Math.sin(hd), th = s.edge || 0, e = Math.abs(th), sl = Math.abs(Math.sin(s.slip || 0)), side = Math.sign(th) || 1; /* 压住的那侧刃：th 正 = 右刃 */
    const off = side * HW * sm(.06, .35, e) * (1 - pw * .5), x = p.x + rx * off, z = p.z + rz * off, L = this.last;
    if (L && Math.hypot(x - L[0], z - L[1]) > 6) { this.last = null; this.D.lift(1); }
    if (!this.last) { this.last = [x, z, p.y]; return; } const d = Math.hypot(x - this.last[0], z - this.last[1]), l = this.last;
    /* —— 板痕 —— */
    const carve = (1 - sm(.10, .45, sl)), pen = s.penetration || 0;
    if (d > .05) {
      /* 压实雪：刻滑是一条 4–7 cm 宽的深槽，搓雪是一整块板长扫出来的浅带；粉雪：板宽以上的宽槽 */
      const wide = HW * .9 + (HL - HW) * sl, hardH = (.022 + (HW * .8 - .022) * (1 - sm(.12, .5, e))) * carve + wide * (1 - carve), powH = HW + .03 + (HL * .9) * sl * .75 + .04 * e, half = hardH + (powH - hardH) * pw;
      const hardD = (.006 + .030 * sm(.1, .7, e) * carve + .010 * sl) * (.5 + .5 * clamp(pen / .02, 0, 1.6)), powD = clamp(Math.max(pen * .9, sf.depth * .35), .05, .36), depth = (hardD + (powD - hardD) * pw) * (1 - .88 * ice); const out = (s.spray ? s.spray.side : side) || side, rim = (depth * (.16 + .30 * sm(.05, .5, sl) + .20 * e) + .012 * sl * (1 - pw)) * (1 - ice);
      this.D.stamp({ x0: l[0], z0: l[1], x1: x, z1: z, half, depth, rim: Math.min(.085, rim), side: out * clamp(e * 1.2 + sl * 1.6, 0, 1), tilt: side * sm(.05, .4, e), pow: pw, id: 1 });
    }
    /* —— 扬雪 —— rate 来自物理（kg/s）。从压雪的那段刃口甩出一道扇形的雪幕：贴地的飞得远，往上的飞得近，合起来是一片斜面。
       雪是一股一股出去的（jet，各维持不到 0.1 秒），所以幕里有丝、边缘不齐；出去后只保留一部分前冲速度，自然往后拉开。 */
    const sr = s.spray || { rate: 0, dir: { x: 0, y: 1, z: 0 }, side }, k = Math.min(1, Math.sqrt(Math.max(0, sr.rate) / 26)), vs = clamp((sp - 2) / 13, 0, 1.3), S = this.S, R = () => S.R(), o = sr.side || side, turn = clamp(sm(.10, .55, e) * .8 + sl * 1.1, 0, 1.25) * vs, wake = pw * vs * .35, qk = S.nm / 460, gk = S.n / 16000, hard = (1 - pw) * (1 - ice);
    const nm = ((turn * 330 * (.4 + .6 * k) + wake * 80) * pw + turn * (60 * hard * (.3 + .7 * k) + 46 * ice)) * qk, ng = (turn * (5200 * pw + 3000 * hard + 2600 * ice) * Math.max(.3 + .7 * k, .8 * ice) /* 冰上物理喷量近乎 0，但刃口一直在刮碎屑 */ + wake * 420) * gk; this.mc += nm * dt; this.gc += ng * dt; const cm = Math.min(40, Math.floor(this.mc)), cg = Math.min(420, Math.floor(this.gc)); this.mc -= cm; this.gc -= cg; if (this.mc > 2) this.mc = 0; if (this.gc > 4) this.gc = 0;
    const J = this.jet || (this.jet = Array.from({ length: 7 }, () => ({ t: 0 }))); for (const j of J) if ((j.t -= dt) <= 0) { j.t = .03 + .07 * R(); j.p = (R() - .62) * 2 * HL; j.f = R(); j.s = .55 + .75 * R(); }
    const lift = pw * (2.0 + 4.6 * turn) + hard * (.45 + 1.1 * turn) + ice * 2.6, thr = (1.6 + sp * (.20 + .22 * sl) * Math.min(1, turn + .2) + turn * 1.6) * (1 - .25 * ice), fwd = .50 + .20 * sl;
    const shot = (sprd) => { const j = J[Math.floor(R() * J.length)], u = R(), f = clamp(j.f + (R() - .5) * sprd, 0, 1), a = j.p + (R() - .5) * .28, c = o * HW * (.7 + .5 * R()), out = Math.cos(f * 1.25), up = Math.sin(.16 + f * 1.25); /* f：0 贴地，1 最高 */ return { x: l[0] + (x - l[0]) * u + fx * a + rx * c * .8, y: l[2] + (p.y - l[2]) * u + .03, z: l[1] + (z - l[1]) * u + fz * a + rz * c * .8, out: out * j.s, up: up * j.s, f }; };
    for (let i = 0; i < cm; i++) { const q = shot(.35), a = .70 + .45 * R(), wk = R() * (turn + wake + .01) > turn, t2 = wk ? .22 : 1; S.mist({ x: q.x, y: q.y + .03, z: q.z, vx: v.x * fwd + rx * o * thr * q.out * a * t2 + (R() - .5) * .5, vy: lift * q.up * a * (wk ? .35 : 1) + v.y * .45, vz: v.z * fwd + rz * o * thr * q.out * a * t2 + (R() - .5) * .5, size: (.075 + .10 * R()) * (.7 + .6 * pw), life: ((.7 + 2.0 * R() * R()) * (.35 + .85 * pw) + .15) * (wk ? .7 : 1), a: (.50 + .40 * R()) * (.40 + .60 * pw), grow: 5.2 + 4.5 * pw, drag: 1.7 + 1.1 * R() }); }
    for (let i = 0; i < cg; i++) { const q = shot(.22), a = .55 + .75 * R(), b = R() < .025 + .05 * pw * turn + .10 * ice; S.grain({ x: q.x, y: q.y, z: q.z, vx: v.x * (fwd + .14 * R()) + rx * o * thr * q.out * a * 1.2 + (R() - .5) * .9, vy: (lift * 1.15 * q.up * (.35 + .8 * R()) + v.y * .45) * (b ? .75 : 1), vz: v.z * (fwd + .14 * R()) + rz * o * thr * q.out * a * 1.2 + (R() - .5) * .9, size: b ? (ice > .5 ? .0165 + .010 * R() * R() /* 大于 .016 才会留在冰面上，见 spray.js 的 big */ : .010 + .030 * R() * R() * (.4 + .6 * pw)) : .0028 + (.006 + .010 * ice) * R() * R(), life: .4 + (1.1 + (b ? 1.4 * ice : 0)) * R() }); }
    if (d > .05) this.last = [x, z, p.y];
  }
  /* 徒步：左右脚各一个坑 */
  _steps(s, sf, pw) { const p = s.pos, l = this.hs; if (!l) { this.hs = [p.x, p.z, 1]; return; } const dx = p.x - l[0], dz = p.z - l[1], d = Math.hypot(dx, dz); if (d < .34) return; const e = l[2]; if (d < 2) { const nx = -dz / d, nz = dx / d, x = p.x + nx * .11 * e, z = p.z + nz * .11 * e; if (sf.ice < .5) this.D.stamp({ x0: x - dx / d * .13, z0: z - dz / d * .13, x1: x + dx / d * .13, z1: z + dz / d * .13, half: .055, depth: .012 + .22 * pw, rim: .02 * pw, pow: .6, id: 7 }); this.D.lift(7); } this.hs = [p.x, p.z, -e]; }
}
/* 旧占位玩家的适配：把摊平的状态还原成 sim.state 再喂给 RideFx */
export function trackFrom(s, deform, spray, dt) { const f = s.__fx || (s.__fx = new RideFx({ terrain: s.T || deform.old.T, deform, spray })); if (!s.last) { f.reset(); s.last = [1]; } f.update(dt, s.sim.state || s.sim); }
