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
    const s = this.st; if (!s) return; const p = s.pos, v = s.vel, sf = this.T.surface(p.x, p.z, this.sf), pw = this._pw(sf); if (e.type === 'land' && !e.minor) { const vn = Math.max(2, Math.abs(e.vn ?? e.v ?? 5)), k = clamp((vn - 1.5) / 9, .08, 1); this.S.burst(p.x, p.y, p.z, { power: k, pw, vx: v.x, vz: v.z, r: .45 }); if (sf.ice < .5 && pw > .1) this.D.pit(p.x, p.z, .45 + .35 * k, Math.min(.35, .05 + .30 * k * pw), .05 * k * pw); }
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
    /* —— 扬雪 —— rate 来自物理（kg/s）。粉雪起雪幕，压雪道是低扇形，冰面只有碎屑 */
    const sr = s.spray || { rate: 0, dir: { x: 0, y: 1, z: 0 }, side }, k = Math.min(1, Math.sqrt(Math.max(0, sr.rate) / 26)), vs = clamp((sp - 2) / 13, 0, 1.3), S = this.S, R = () => S.R(), o = sr.side || side, turn = clamp(sm(.10, .55, e) * .8 + sl * 1.1, 0, 1.25) * vs, wake = pw * vs * .35, qk = S.nm / 360, gk = S.n / 9000;
    let nm = ((turn * 300 * (.4 + .6 * k) + wake * 70) * pw + turn * 42 * (1 - pw) * (1 - ice) * (.3 + .7 * k)) * qk, ng = (turn * (2600 * pw + 1300 * (1 - pw)) * (.3 + .7 * k) + wake * 260) * (1 - .82 * ice) * gk; this.mc += nm * dt; this.gc += ng * dt; const cm = Math.min(40, Math.floor(this.mc)), cg = Math.min(260, Math.floor(this.gc)); this.mc -= cm; this.gc -= cg; if (this.mc > 2) this.mc = 0; if (this.gc > 4) this.gc = 0;
    const lift = pw * (2.4 + 5.2 * turn) + (1 - pw) * (.35 + .8 * turn), throw_ = 1.3 + sp * (.16 + .20 * sl) * Math.min(1, turn + .2) + turn * 1.2, fwd = .42 + .20 * sl;
    const at = () => { const u = R(), a = (R() - .62) * 2 * HL, c = o * HW * (.6 + .6 * R()); return [l[0] + (x - l[0]) * u + fx * a + rx * c * .8, l[2] + (p.y - l[2]) * u + .02, l[1] + (z - l[1]) * u + fz * a + rz * c * .8]; };
    for (let i = 0; i < cm; i++) { const q = at(), a = .35 + .75 * R(), wk = R() * (turn + wake + .01) > turn; const t2 = wk ? .25 : 1; S.mist({ x: q[0], y: q[1] + .05, z: q[2], vx: v.x * fwd + rx * o * throw_ * a * t2 + (R() - .5) * .8, vy: lift * (.25 + .85 * R() * a) * (wk ? .35 : 1) + v.y * .35, vz: v.z * fwd + rz * o * throw_ * a * t2 + (R() - .5) * .8, size: (.13 + .17 * R()) * (.7 + .7 * pw), life: (.7 + 1.9 * R() * R()) * (.45 + .75 * pw) + .2, a: (.42 + .36 * R()) * (.4 + .6 * pw), grow: 2.8 + 2.4 * pw, drag: 2.0 + 1.2 * R() }); }
    for (let i = 0; i < cg; i++) { const q = at(), a = .3 + 1.0 * R(), b = R() < (.035 + .06 * pw * turn) * (1 - ice); S.grain({ x: q[0], y: q[1] + .02, z: q[2], vx: v.x * (fwd + .12 * R()) + rx * o * throw_ * a * 1.15 + (R() - .5) * 1.4, vy: (lift * 1.12 * (.2 + .9 * R()) + v.y * .4) * (b ? .75 : 1), vz: v.z * (fwd + .12 * R()) + rz * o * throw_ * a * 1.15 + (R() - .5) * 1.4, size: b ? .010 + .030 * R() * R() * (.4 + .6 * pw) : .003 + .007 * R() * R(), life: .45 + 1.1 * R() }); }
    if (d > .05) this.last = [x, z, p.y];
  }
  /* 徒步：左右脚各一个坑 */
  _steps(s, sf, pw) { const p = s.pos, l = this.hs; if (!l) { this.hs = [p.x, p.z, 1]; return; } const dx = p.x - l[0], dz = p.z - l[1], d = Math.hypot(dx, dz); if (d < .34) return; const e = l[2]; if (d < 2) { const nx = -dz / d, nz = dx / d, x = p.x + nx * .11 * e, z = p.z + nz * .11 * e; if (sf.ice < .5) this.D.stamp({ x0: x - dx / d * .13, z0: z - dz / d * .13, x1: x + dx / d * .13, z1: z + dz / d * .13, half: .055, depth: .012 + .22 * pw, rim: .02 * pw, pow: .6, id: 7 }); this.D.lift(7); } this.hs = [p.x, p.z, -e]; }
}
/* 旧占位玩家的适配：把摊平的状态还原成 sim.state 再喂给 RideFx */
export function trackFrom(s, deform, spray, dt) { const f = s.__fx || (s.__fx = new RideFx({ terrain: s.T || deform.old.T, deform, spray })); if (!s.last) { f.reset(); s.last = [1]; } f.update(dt, s.sim.state || s.sim); }
