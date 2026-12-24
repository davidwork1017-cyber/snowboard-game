/* 特技雪效总控：听物理的 move / moveDone / takeoff / land 事件和 state.move，按流派、大小、是否完美、雪质，决定场景里甩多少雪、镜头上溅多少雪。
   const fx = new TrickFX({ T, W, renderer, spray });
   fx.event(e, state)                       sim.events 逐个转发
   fx.update(dt, state, cam, { first, weather })   每帧一次，在 spray.update（W.update 里）之前
   fx.trick({ style, id, tier, perfect, phase })   手动放一次（教学、调试）
   fx.render()                              W.render 之后、雪镜之前
   fx.keepOut([{x,y,w,h}])                  Q/E 提示等矩形，0..1，左上为原点
   fx.set('off'|'low'|'full')  fx.frame(ms)  fx.reset()  fx.warm()  fx.info()
   小动作一把雪；中动作一道雪幕；大动作和「完美」才铺到镜头上。 */
import * as THREE from 'three';
import { VIEW } from './glsl.js';
import { LensSnow } from './lens.js';
import { pipeGround } from './ground.js';
import { SPLASH_K, TIERS } from './settings.data.js';
const HW = 0.125, HL = 0.74, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), sm = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, mix = (a, b, f) => a + (b - a) * f;
const PW = [0, 0.34, 0.66, 1]; // 小、中、大的力度
const HAND = /drag|lay|push|wall|hand|ice_arc/, PRESS = /press/;
/* 雪缕的样子：平常、起跳拖尾（乱、宽）、板头板尾（细）、手（细） */
const dens0 = (o) => o.q.grains * (0.4 + 0.6 * o.load);
const PLAIN = { tb: 0.5, wd: 0.10, sz: 1, q: 1 }, TRAIL = { tb: 3.4, wd: 0.42, sz: 0.9, q: 2 }, TIP = { tb: 1.7, wd: 0.22, sz: 0.9, q: 2.6 }, FANS = { tb: 3.4, wd: 0.9, sz: 1.2, q: 2.4, pf: 2, wait: 0.12 } /* 起跳：全用雪尘。雪团聚在台口像棉球、像珊瑚 */, BURST = { tb: 2.6, wd: 0.5, sz: 1.15, q: 1.25, pf: 1, wait: 0.05 }, FPV = { tb: 2.4, wd: 0.75, sz: 1.0 }, FPL = { tb: 2.8, wd: 0.9, sz: 0.95, q: 1.7, pf: 2, wait: 0.18 } /* 第一人称落地：离镜头太近，雪团像纸片，只用雪尘 */, HANDY = { tb: 0.6, wd: 0.12, sz: 0.5 };
export class TrickFX {
  constructor({ T, W, renderer, spray }) { this.pipe = pipeGround(T);
    Object.assign(this, { T, W, S: spray, sheet: spray.sheet, clods: spray.clods }); this.q = TIERS[W.q.id] || TIERS.high; this.lens = new LensSnow(renderer, W); this.load = 1; this.ema = 14; this.mode = 'full'; this.v3 = new THREE.Vector3(); this.a = { x: 0, y: 0, z: 0 }; this.b = { x: 0, y: 0, z: 0 }; this.sf = {}; this.rc = 0; this.set('full'); this.reset(); if (spray) { const o = this; spray.trick = { get busy() { return !o.mute && !!o.mv && o.mv.kind !== 'air' && !o.wasAir; }, lands: (e) => o.lands(e) }; }
  }
  set(m) { this.mode = SPLASH_K[m] === undefined ? 'full' : m; this._k(); if (!this.lens.k) this.lens.reset(); return this.mode; }
  _k() { this.lens.k = SPLASH_K[this.mode] * this.q.lens * sm(0.45, 0.95, this.load); if (this.sheet) this.sheet.level = 0.35 + 0.65 * this.load; }
  /* 实时循环里报原始帧时间：紧了先减镜头雪，再减雪幕和颗粒；宽裕了慢慢加回来 */
  frame(ms) { if (!(ms > 0) || ms > 250) return; this.ema += (ms - this.ema) * 0.06; const l = this.load; if (this.ema > 19) this.load = Math.max(0.25, l - ms * 0.0006); else if (this.ema < 16) this.load = Math.min(1, l + ms * 0.00012); if (l !== this.load) this._k(); }
  keepOut(L) { this.lens.keepOut(L); }
  splash(k) { this.lens.splash(k); }
  reset() { this.mv = null; this.tr = null; this.pn = this.pt = null; this.on = {}; this.airT = 9; this.tk = 0; this.wasAir = false; this.fired = false; this.gc = this.cc = this.nc = this.mc = 0; this.q0 = []; this.lens.reset(); if (this.sheet) this.sheet.clear(); if (this.clods) this.clods.clear(); }
  warm() { this.pipe.build(); this.lens.hit({ k: 0.2, x: 1 }); if (this.sheet) this.sheet.mesh.visible = this.sheet.deep.visible = true; if (this.clods) this.clods.mesh.visible = true; }
  info() { const mu = this.S.mo.material.uniforms, f3 = (v) => [v.x, v.y, v.z].map((a) => +a.toFixed(2)); return { sun: f3(mu.uSunCol.value), gr: f3(mu.uGround.value), lens: this.lens.live, cover: +this.lens.cover.toFixed(3), load: +this.load.toFixed(2), sheet: this.sheet ? this.sheet.mesh.visible : false, mist: this.S.live }; }

  /* ---------- 事件 ---------- */
  event(e, st) {
    if (this.mute) return;
    if (st) this.st = st; if (e.type === 'move') this._start(e); else if (e.type === 'moveDone') { if (this.mv) { this.mv.done = true; this.mv.perfect ||= !!e.perfect; this.last = { ...this.mv, t: this.S.t }; if (this.mv.kind !== 'air' && !this.fired) this._lens(this.mv, 0.7); } this.mv = null; }
    else if (e.type === 'moveMiss') this.mv = null;
    else if (e.type === 'takeoff') { this.airT = 0; this.tk = 1; } else if (e.type === 'land' && !e.minor) this._land(e); else if (e.type === 'crash') { this.mv = null; this.lens.splash(0.5); } else if (e.type === 'styleChange') this.style = e.id || e.style;
  }
  _start(m) { this.mv = { id: m.id || '', style: m.style || this.style || 'free', tier: m.small ? 1 : clamp(Math.round(+(m.tier ?? m.size) || 2), 1, 3), perfect: !!m.perfect && !m.small, kind: m.kind || 'ground' }; this.fired = false; }
  trick({ style = 'free', id = '', tier = 2, perfect = false, phase = 0, kind }) { this._start({ style, id, tier, perfect, kind: kind || (style === 'park' || style === 'free' ? 'air' : 'ground') }); this.tr = { t: phase * 1.2, dur: 1.2 }; }
  /* 雪质：粉雪、压实雪、冰三者相加为 1 */
  _snow(x, z) { const s = this.T.surface(x, z, this.sf), ice = clamp(s.ice || (s.type === 'ice' || s.type === 'lake' ? 1 : 0), 0, 1), pw = clamp(s.depth / 0.22, 0, 1) * (1 - (s.groomed ? 1 * s.groomed : 0)) * (1 - ice); this.sn = { pw, ice, hard: Math.max(0, 1 - pw - ice), rock: s.rock || 0 }; return this.sn; }
  _lens(m, f = 1, wait = 0) {
    this.fired = true; const s = this.sn || { pw: 1, ice: 0, hard: 0 }; let k = m.tier === 3 ? (m.perfect ? 1 : 0.62) : m.perfect ? (m.tier === 2 ? 0.42 : 0.16) : 0; if (!k) return; k *= f * (1 - 0.30 * s.hard - 0.45 * s.ice); const p = this.v3; const o = this.src || this.st.pos; let x = 0, y = -0.5; if (this.cam) { p.set(o.x, o.y + 0.3, o.z).project(this.cam); x = clamp(p.x * 1.6 + (this.side || 0) * 0.45, -1, 1); y = clamp(p.y, -1, 1); }
    this.lens.hit({ k, x, y, ice: s.ice, wait: wait + 0.16, frost: m.tier === 3 ? (m.perfect ? 1 : 0.45) * (1 - 0.5 * s.hard) : 0 }); this.nc = Math.round(46 * k * this.q.near * this.load); this.nf = o;
  }

  /* ---------- 往场景里放雪 ---------- */
  _col(x, y, z, vx, vy, vz, ox, oy, oz, up, life, d, ice, o) { const h = this.T.sample(x, z), w = this.pipe.tilt(x, z, ox, oy, oz, up, this.w1 || (this.w1 = {})); /* 半管陡墙上，雪沿墙面散开、朝墙外扬 */ return { x, y, z, t: this.S.t, vx, vy, vz, life, ox: w.ox, oy: w.oy, oz: w.oz, up: w.uy, ux: w.ux, uz: w.uz, g: h.h - y, gx: h.gx, gz: h.gz, d, ice, ...(o || PLAIN) }; }
  /* 往镜头旁边飞的雪粒：先看见雪飞过来，再看见镜头上有雪 */
  _toward(n) {
    const c = this.cam, S = this.S, o = this.nf || this.st.pos, v = this.st.vel, R = () => S.R(), e = c.matrixWorld.elements; for (let i = 0; i < n; i++) { const T = 0.22 + 0.22 * R(), a = R() * 6.283, r = 0.55 + 0.9 * R(), k = 0.33, q = (1 - Math.exp(-k * T)) / k, cx = Math.cos(a) * r * 1.4, cy = Math.sin(a) * r; const tx = c.position.x + v.x * T + e[0] * cx + e[4] * cy, ty = c.position.y + v.y * T + e[1] * cx + e[5] * cy, tz = c.position.z + v.z * T + e[2] * cx + e[6] * cy, x = o.x + (R() - 0.5) * 0.7, y = o.y + 0.15 + 0.3 * R(), z = o.z + (R() - 0.5) * 0.7; S.grain({ x, y, z, vx: (tx - x) / q, vy: (ty - y) / q + 4.9 * T, vz: (tz - z) / q, size: 0.008 + 0.012 * R() * R(), life: T + 0.5, small: true }); }
  }
  _grains(n, P, V, O, up, spread, o = {}) { const S = this.S, R = () => S.R(), { ice, pw } = this.sn, W = this.pipe.tilt(P.x, P.z, O.x, O.y || 0, O.z, up, this.w2 || (this.w2 = {})); n = Math.min(400, n); for (let i = 0; i < n; i++) { const f = R() * R() * 1.25 + 0.02, a = 0.45 + 0.75 * R(), c = Math.cos(f) * a, s = Math.sin(f) * a, big = R() < 0.05 + 0.08 * pw + 0.2 * ice, w = o.w || 0.12; S.grain({ x: P.x + (R() - 0.5) * w, y: P.y + 0.03 + R() * 0.05, z: P.z + (R() - 0.5) * w, vx: V.x + W.ox * c + W.ux * s + (R() - 0.5) * spread, vy: V.y + W.oy * c + W.uy * s + (R() - 0.3) * spread * 0.5, vz: V.z + W.oz * c + W.uz * s + (R() - 0.5) * spread, size: (big ? 0.007 + 0.012 * R() * R() : 0.0028 + 0.0062 * R() * R()) * (1 + 0.5 * ice), life: 0.5 + 1.0 * R(), ice: ice > 0.5 ? 1 : 0 }); } }
  _clod(n, P, V, O, up, k) { if (n < 1) return; const S = this.S, R = () => S.R(), W = this.pipe.tilt(P.x, P.z, O.x, 0, O.z, up, this.w2 || (this.w2 = {})); for (let i = 0; i < n; i++) { const f = R() * 1.2, a = 0.4 + 0.7 * R(); this.clods.add({ x: P.x + (R() - 0.5) * 0.2, y: P.y + 0.05, z: P.z + (R() - 0.5) * 0.2, vx: V.x + W.ox * Math.cos(f) * a + W.ux * Math.sin(f) * a * 0.8 + (R() - 0.5), vy: V.y * 0.4 + W.oy * Math.cos(f) * a + W.uy * Math.sin(f) * a * 0.8 + 0.5, vz: V.z + W.oz * Math.cos(f) * a + W.uz * Math.sin(f) * a * 0.8 + (R() - 0.5), size: (0.009 + 0.024 * R() * R() * R()) * k, r: R() }); } }
  _mist(n, P, V, O, up, sz, a, life) { const S = this.S, R = () => S.R(); for (let i = 0; i < n; i++) { const f = R() * 1.2, b = 0.3 + 0.6 * R(); S.mist({ x: P.x + (R() - 0.5) * 0.2, y: P.y + 0.05, z: P.z + (R() - 0.5) * 0.2, vx: V.x + O.x * Math.cos(f) * b, vy: V.y * 0.5 + up * Math.sin(f) * b, vz: V.z + O.z * Math.cos(f) * b, size: sz * (0.7 + 0.6 * R()), life: life * (0.6 + 0.8 * R()), a, grow: 5.5, drag: 2.2 }); } }

  /* 这次落地归谁喷：有空中动作、或落得重（vn > 4），归这里；其余小落地归 ride.js。两边都问这一个函数，所以不会喷两遍，也不会都不喷 */
  _airMove() { return this.mv && this.mv.kind === 'air' ? this.mv : this.last && this.last.kind === 'air' && this.S.t - this.last.t < 0.5 ? this.last : null; }
  lands(e) { if (this.mute || !this.st) return false; const p = this.st.pos; return this._snow(p.x, p.z).rock <= 0.6 && (!!this._airMove() || Math.abs(e.vn ?? e.v ?? 5) > 4); }
  /* 落地：炸开一圈 */
  _land(e) {
    const st = this.st, p = st.pos, v = st.vel, s = this._snow(p.x, p.z), m = this._airMove(), vn = Math.abs(e.vn ?? e.v ?? 5); if (this.on.trail) this._stop('trail'); this._stop('tip0'); this._stop('tip1'); this.landed = true; if (!this.lands(e)) return;
    const k = clamp((m ? PW[m.tier] * (m.perfect ? 1.2 : 1) : 0.2) * 0.75 + vn / 14, 0.15, 1.15), R = () => this.S.R(), h0 = s.pw + 0.80 * s.hard + 0.42 * s.ice, n = 64, C = [], a0 = R() * 6.28, y = this.T.height(p.x, p.z); this.src = { x: p.x, y, z: p.z }; const G = this.pipe, wall = G.steep(p.x, p.z), dn = v.y * wall, at = (c, z, l) => { const q = G.tilt(p.x, p.z, c * l, 0, z * l, 0.03); return { x: p.x + q.ox + q.ux, y: y + q.oy + q.uy, z: p.z + q.oz + q.uz }; }; /* 落在半管陡墙上：一圈铺在墙面上，跟着人往下走 */
    for (let i = 0; i < n; i++) { const a = a0 + i / n * Math.PI * 2, j = 0.62 + 0.20 * Math.sin(i / n * 6.283 * 2 + a0) + 0.38 * R() /* 高低靠随机，不成规则的尖角 */, c = Math.cos(a), z = Math.sin(a), r = 0.42; /* 前冲方向更远 */ const q = at(c, z, r * 1.2); C.push(this._col(q.x, q.y, q.z, v.x * 0.58, dn * 0.58, v.z * 0.58, c * (2.8 + 5.2 * k) * j, 0, z * (2.8 + 5.2 * k) * j, (1.6 + 4.4 * k) * h0 * j, (0.95 + 0.7 * s.pw) * (0.7 + 0.4 * k), (0.50 + 0.50 * k) * (0.35 + 0.65 * h0), s.ice, BURST)); }
    if (m && k > 0.5) for (let i = 0; i < Math.round(16 * k * dens0(this)); i++) { /* 外圈的薄雪雾，慢慢铺开 */ const a = R() * 6.283, c = Math.cos(a), z = Math.sin(a), l = (2.2 + 3.4 * k) * (0.6 + 0.7 * R()); const q = at(c, z, 0.7), w = G.tilt(p.x, p.z, c * l, 0, z * l, (0.8 + 2.0 * R() * k) * h0); this.S.mist({ keep: 1, x: q.x, y: q.y + 0.12, z: q.z, vx: v.x * 0.55 + w.ox + w.ux, vy: dn * 0.55 + w.oy + w.uy, vz: v.z * 0.55 + w.oz + w.uz, size: 0.26 + 0.2 * R(), life: 1.3 + 0.9 * R(), a: 0.34, grow: 4.5, drag: 2.0 }); }
    if (C.length) this.sheet.ring(2, C, R()); const N = Math.round((420 + 1500 * k) * this.q.grains * (0.4 + 0.6 * this.load) * (m ? 1 : 0.4)), V = { x: v.x * 0.45, y: 0.2 + dn * 0.45, z: v.z * 0.45 }; for (let i = 0; i < 28; i++) { const a = a0 + (i + R() * 0.6) / 28 * 6.283, c = Math.cos(a), z = Math.sin(a), l = (2.6 + 6 * k) * (0.6 + 0.8 * R()); this._grains(Math.round(N / 28), at(c, z, 0.45), V, { x: c * l, z: z * l }, (2 + 5 * k) * h0, 0.8); this._clod(R() < 1.2 * k ? (s.ice > 0.5 ? 0 : 1 + Math.round(R() * 2.2 * k)) : 0, at(c, z, 0.45), V, { x: c * l * 0.6, z: z * l * 0.6 }, (1.8 + 3 * k) * h0, 0.6 + 0.6 * s.pw + 0.2 * k); }
    if (this.first) { /* 第一人称：雪圈眨眼就落到镜头后面，所以另在前方两侧掀起两片，跟着人走一小段再散 */
      const sp = Math.hypot(v.x, v.z), hd = st.heading || 0, fx = sp > 1 ? v.x / sp : Math.sin(hd), fz = sp > 1 ? v.z / sp : -Math.cos(hd), F = []; for (let i = 0; i < 36; i++) { const d = i & 1 ? 1 : -1, j = 0.55 + 0.6 * R(), a = 0.9 + 1.7 * R(), b = d * (0.45 + 0.35 * R()), x = p.x + fx * a - fz * b, z = p.z + fz * a + fx * b, l = (2.0 + 3.2 * k) * j; F.push(this._col(x, this.T.height(x, z) + 0.03, z, v.x * 0.95, v.y * 0.6, v.z * 0.95, -fz * d * l, 0, fx * d * l, (2.4 + 4.2 * k) * h0 * j, 0.55 + 0.45 * k, (0.42 + 0.52 * k) * (0.4 + 0.6 * h0) * (0.35 + 0.8 * R()), s.ice, FPL)); }
      this.sheet.ring(3, F, R()); for (const d of [-1, 1]) { const x = p.x + fx * 1.4 - fz * d * 0.6, z = p.z + fz * 1.4 + fx * d * 0.6; this._grains(Math.round(N * 0.2), { x, y: this.T.height(x, z), z }, { x: v.x * 0.92, y: 0.2, z: v.z * 0.92 }, { x: -fz * d * (2 + 3 * k), z: fx * d * (2 + 3 * k) }, (2 + 4 * k) * h0, 0.9, { w: 0.9 }); }
    }
    if (m) this._lens(m, 1, 0.02);
  }
  _go(key, lane, seed) { let l = this.on[key]; if (!l || !l.open) l = this.on[key] = this.sheet.open(lane, seed ?? this.S.R()); return l; }
  _stop(key) { if (key === 'main') { this._stop('fp0'); this._stop('fp1'); } const l = this.on[key]; if (l) { this.sheet.close(l); this.on[key] = null; } }

  /* ---------- 每帧 ---------- */
  update(dt, st, cam, { first = false, weather } = {}) {
    this.st = st; this.cam = cam; this.first = first; if (this.mute) return; const w = weather || this.W.w || {}, p = st.pos, v = st.vel, sp = st.speed || 0, S = this.S, R = () => S.R(); if (dt <= 0) return;
    if (this.tr) { this.tr.t += dt; if (this.tr.t > this.tr.dur) { this.tr = null; if (this.mv) this.event({ type: 'moveDone' }); } } const m = this.mv, mm = st.move, ph = mm ? mm.phase : this.tr ? this.tr.t / this.tr.dur : 0.5, air = st.mode === 'air' || !!(st.air && st.air.on);
    /* 视野：人的位置、前方的路 */
    VIEW.uVel.value.set(v.x, v.y || 0, v.z); VIEW.uFoc.value.set(p.x, p.y + 0.8, p.z); cam.getWorldDirection(this.v3); VIEW.uWay.value.set(this.v3.x, this.v3.y, this.v3.z, first ? 1 : 0);
    if (first) this.lens.body(null); else this._body(st, cam);
    VIEW.uSmear.value = 0.8 * sm(0.25, 1.1, Math.hypot(this.lens.wx, this.lens.wy)); this.lens.update(dt, cam, { snowfall: w.snowfall || 0, speed: sp, goggles: first });
    const s = this._snow(p.x, p.z), hd = st.heading || 0, q = st.quat, fx = q ? -2 * (q.x * q.z + q.w * q.y) : Math.sin(hd), fy = q ? -2 * (q.y * q.z - q.w * q.x) : 0, fz = q ? -(1 - 2 * (q.x * q.x + q.y * q.y)) : -Math.cos(hd), rx = Math.cos(hd), rz = Math.sin(hd), dens = this.q.grains * (0.4 + 0.6 * this.load);
    /* 两头的速度：由前后两帧的位置算 */
    const n = this.a, t = this.b, nn = { x: p.x + fx * HL, y: p.y + fy * HL, z: p.z + fz * HL }, tt = { x: p.x - fx * HL, y: p.y - fy * HL, z: p.z - fz * HL }, ok = this.pn && Math.hypot(nn.x - this.pn.x, nn.y - this.pn.y, nn.z - this.pn.z) < 3; for (const [o, c, l] of [[n, nn, this.pn], [t, tt, this.pt]]) for (const k of ['x', 'y', 'z']) o[k] = ok ? (c[k] - l[k]) / dt - (v[k] || 0) : 0; this.pn = nn; this.pt = tt; const vn = Math.hypot(n.x, n.y, n.z), vt = Math.hypot(t.x, t.y, t.z);
    if (this.nc > 0) { this._toward(this.nc); this.nc = 0; }
    if (air) { if (!this.wasAir && this.airT > 0.3) { this.airT = 0; this.tk = 1; } this.airT += dt; } const wasAir = this.wasAir; this.wasAir = air; if (air) { this._stop('main'); this._stop('hand'); this._stop('spin'); this._stop('press'); } else { this._stop('trail'); this._stop('tip0'); this._stop('tip1'); }
    if (st.mode === 'crash' || st.mode === 'lift' || st.mode === 'hike' || s.rock > 0.6) { for (const k in this.on) this._stop(k); return; }
    this._rush(dt, st, air, dens);
    if (air) this._air(dt, st, m, { n, t, vn, vt, nn, tt, dens }); else if (m && m.kind !== 'air') { if (/spin|180|360|720|swaproll|press|slide/.test(m.id) && m.style === 'flat') this._flat(dt, st, m, ph, { n, t, vn, vt, nn, tt, dens }); else this._carve(dt, st, m, ph, { fx, fz, rx, rz, dens }); } else { this._stop('main'); this._stop('hand'); this._stop('spin'); this._stop('press'); } void wasAir;
  }
  /* 速度感：板带起来的风把贴地细雪吹在两侧，人冲过去，它就从画面两边往后掠。6 m/s 以下没有，11 m/s 起明显，推速度（state.pump 0..1）再加。中间一条留空 */
  _rush(dt, st, air, dens) {
    const v = st.vel, sp = Math.hypot(v.x, v.z), k = air ? 0 : sm(6, 11, sp) * (0.6 + 0.4 * sm(11, 26, sp)) * (1 + 0.7 * clamp(st.pump || 0, 0, 1)); if (k <= 0 || this.sn.rock > 0.4) { this.rc = 0; return; }
    const S = this.S, R = () => S.R(), p = st.pos, ux = v.x / sp, uz = v.z / sp, near = this.first ? 2.5 : 1, soft = 0.45 + 0.55 * Math.max(this.sn.pw, this.sn.hard * 0.7);
    this.rc = (this.rc || 0) + dt * k * dens * soft * 1700; const n = Math.min(80, Math.floor(this.rc)); this.rc -= n;
    for (let i = 0; i < n; i++) { const d = R() < 0.5 ? 1 : -1, l = this.first ? near + sp * (0.25 + 0.55 * R()) : -3.5 + sp * 0.75 * R(), w = d * (1.2 + 3.6 * R() * R() + 0.10 * Math.abs(l)), x = p.x + ux * l - uz * w, z = p.z + uz * l + ux * w, h = R() * R(); S.grain({ x, y: this.T.height(x, z) + 0.03 + 0.55 * h, z, vx: v.x * 0.06 - uz * d * 0.5 * R(), vy: 0.3 + 0.9 * R(), vz: v.z * 0.06 + ux * d * 0.5 * R(), size: 0.003 + 0.008 * R() * R() * R(), small: true, rush: true, life: 0.5 + 0.6 * R(), ice: 0 }); }
    this.rm = (this.rm || 0) + dt * k * dens * soft * 9; while (this.rm >= 1) { this.rm--; const d = R() < 0.5 ? 1 : -1, l = near + sp * (0.35 + 0.4 * R()), w = d * (1.9 + 2.6 * R()), x = p.x + ux * l - uz * w, z = p.z + uz * l + ux * w; if (this.pipe.steep(x, z) > 0.2) continue; /* 压得平整的陡墙上，小雾团像贴上去的棉球 */ S.mist({ x, y: this.T.height(x, z) + 0.06, z, vx: v.x * 0.10, vy: 0.25, vz: v.z * 0.10, size: 0.16 + 0.14 * R(), life: 0.7 + 0.5 * R(), a: 0.26, grow: 3, drag: 1.5 }); }
  }
  /* 人物在屏幕上的框，镜头上的雪绕开它 */
  _body(st, cam) { const p = st.pos, c = st.com || p, a = this.v3, b = [9, 9, -9, -9]; cam.updateMatrixWorld(); for (const [x, y, z] of [[p.x, p.y, p.z], [c.x, c.y + 0.75, c.z], [c.x, c.y, c.z]]) for (const s of [-1, 1]) { const e = cam.matrixWorld.elements; a.set(x + e[0] * s * 0.62, y + e[1] * s * 0.62, z + e[2] * s * 0.62).project(cam); if (a.z > 1) return this.lens.body(null); b[0] = Math.min(b[0], a.x); b[1] = Math.min(b[1], a.y); b[2] = Math.max(b[2], a.x); b[3] = Math.max(b[3], a.y); } this.lens.body([b[0] * 0.5 + 0.49, b[1] * 0.5 + 0.48, b[2] * 0.5 + 0.51, b[3] * 0.5 + 0.52]); }

  /* 刻滑：外侧刃口甩出一道长弧雪墙；贴地时手在弯内侧拖出一条细雪线 */
  _carve(dt, st, m, ph, { fx, fz, rx, rz, dens }) {
    const p = st.pos, v = st.vel, sp = st.speed, s = this.sn, S = this.S, k = PW[m.tier] * (m.perfect ? 1.15 : 1), e = st.edge || 0, inn = Math.sign(e) || 1, o = (st.spray && st.spray.side) || -inn, vs = clamp((sp - 3) / 9, 0, 1.25), press = sm(0.12, 0.5, Math.abs(e)), env = sm(0, 0.14, ph) * (1 - sm(0.82, 1, ph)) * press * vs; this.side = o; if (env < 0.03) { this._stop('main'); this._stop('hand'); return; }
    const h0 = s.pw + 0.50 * s.hard + 0.40 * s.ice, out = (1.6 + 0.24 * sp) * (0.65 + 0.55 * k) * (1 + 0.15 * s.ice), up = (1.6 + 5.9 * k) * h0 * (0.6 + 0.4 * env), P = { x: p.x + rx * o * HW - fx * 0.10, y: p.y + 0.03, z: p.z + rz * o * HW - fz * 0.10 }, O = { x: rx * o * out, y: 0, z: rz * o * out }, V = { x: v.x * 0.60, y: v.y * 0.55, z: v.z * 0.60 }; this.src = P;
    this.sheet.push(this._go('main', 0), this._col(P.x, P.y, P.z, V.x, V.y, V.z, O.x, 0, O.z, up, (0.65 + 0.85 * k) * (0.55 + 0.55 * s.pw), (0.30 + 0.62 * k) * env * (0.45 + 0.55 * s.pw + 0.1 * s.hard + 0.15 * s.ice), s.ice));
    this.gc += dt * dens * env * (1000 + 5200 * k) * (1 + 2.4 * s.ice); const g = Math.floor(this.gc); this.gc -= g; this._grains(g, P, V, { x: O.x * 1.3, z: O.z * 1.3 }, up * 1.25, 0.8, { w: 0.5 }); this.cc += dt * env * (6 + 46 * k) * (s.pw + 0.7 * s.hard); const c = Math.floor(this.cc); this.cc -= c; this._clod(c, P, V, O, up, 0.75 + 0.4 * s.pw); this.mc += dt * env * 12 * k * s.pw; const mi = Math.floor(this.mc); this.mc -= mi; this._mist(mi, P, V, O, up * 0.8, 0.16, 0.42, 1.5);
    /* 第一人称：雪墙都落在身后，看不见；从板头两侧再翻一股上来，跟着人走，留在画面两边和脚下 */
    if (this.first) for (const d of [o, inn]) { const w = d === o ? 1 : 0.45, F = { x: p.x + fx * 1.25 + rx * d * 0.55, z: p.z + fz * 1.25 + rz * d * 0.55 }; F.y = this.T.height(F.x, F.z) + 0.04; const fo = (1.5 + 2.2 * k) * w, fu = (3.0 + 4.6 * k) * h0 * (0.55 + 0.45 * w), a = { x: rx * d * fo + fx * 0.8, z: rz * d * fo + fz * 0.8 }, U = { x: v.x * 0.97, y: v.y * 0.9, z: v.z * 0.97 }; this.sheet.push(this._go(d === o ? 'fp0' : 'fp1', d === o ? 2 : 3), this._col(F.x, F.y, F.z, U.x, U.y, U.z, a.x, 0, a.z, fu, 0.55 + 0.4 * k, (0.7 + 0.9 * k) * env * (0.4 + 0.6 * h0) * (0.4 + 0.6 * w), s.ice, FPV)); this._grains(Math.floor(dt * dens * env * w * (500 + 1500 * k) + S.R()), F, U, a, fu * 1.1, 0.9, { w: 0.4 }); }
    if (HAND.test(m.id)) { /* 手的位置：人物给了就用（state.hand），没有就按弯内侧估 */ const L = 0.55 + 0.45 * k, hx = st.hand ? st.hand.x : p.x + rx * inn * L + fx * 0.25, hz = st.hand ? st.hand.z : p.z + rz * inn * L + fz * 0.25, hy = this.T.height(hx, hz) + 0.03, H = { x: hx, y: hy, z: hz }, a = { x: rx * inn * 1.1 - fx * 0.5, z: rz * inn * 1.1 - fz * 0.5 }; this.sheet.push(this._go('hand', 1), this._col(hx, hy, hz, v.x * 0.5, 0, v.z * 0.5, a.x, 0, a.z, (1.1 + 1.5 * k) * (0.5 + 0.5 * h0), 0.5 + 0.35 * k, 0.42 * env, s.ice, HANDY)); this._grains(Math.floor(dt * dens * 700 * env + S.R()), H, { x: v.x * 0.55, y: 0, z: v.z * 0.55 }, a, 1.6 + 1.2 * k, 0.5); } else this._stop('hand');
    if (!this.fired && ph > 0.42) this._lens(m, 1);
  }
  /* 平花：板头板尾扫出环形碎雪 */
  _flat(dt, st, m, ph, { n, t, vn, vt, nn, tt, dens }) {
    const v = st.vel, s = this.sn, k = PW[m.tier] * (m.perfect ? 1.15 : 1), h0 = s.pw + 0.37 * s.hard + 0.30 * s.ice, low = this.first ? 0.46 : 1 /* 第一人称压低，别糊住脸 */, env = sm(0, 0.08, ph) * (1 - sm(0.88, 1, ph));
    if (PRESS.test(m.id) || Math.max(vn, vt) < 1.0) { /* 压着的一头在雪上犁出一小股 */ const c = /tail/.test(m.id) ? tt : nn, y = this.T.height(c.x, c.z) + 0.02, P = { x: c.x, y, z: c.z }, R = S0(this), a = { x: -v.z * 0.10 * R, z: v.x * 0.10 * R }; this.src = P; this._stop('spin'); const f = clamp(st.speed / 7, 0, 1.2) * env; if (f > 0.05) { this.sheet.push(this._go('press', 1), this._col(P.x, y, P.z, v.x * 0.45, 0, v.z * 0.45, a.x, 0, a.z, (0.7 + 1.3 * k) * h0, 0.55, 0.42 * f, s.ice)); this._grains(Math.floor(dt * dens * 800 * f * (0.4 + k) + this.S.R()), P, { x: v.x * 0.5, y: 0, z: v.z * 0.5 }, a, 1.2 + 1.2 * k, 0.9); } return; }
    this._stop('press'); const one = vn > vt, c = one ? nn : tt, r = one ? n : t, l = Math.max(vn, vt), px = c.x - st.pos.x, pz = c.z - st.pos.z, pl = Math.hypot(px, pz) || 1, y = Math.max(this.T.height(c.x, c.z), c.y - 0.05) + 0.02, P = { x: c.x, y, z: c.z }, f = clamp(l / 5, 0, 1.3) * env, tan = 0.42 + 0.12 * k, O = { x: r.x * tan + px / pl * (0.9 + 1.7 * k), z: r.z * tan + pz / pl * (0.9 + 1.7 * k) }, V = { x: v.x * 0.55, y: 0, z: v.z * 0.55 }, up = (0.9 + 2.9 * k) * h0 * (0.55 + 0.45 * f) * low; this.src = P; this.side = Math.sign(px * -v.z + pz * v.x) || 1;
    if (f > 0.05) { this.sheet.push(this._go('spin', 0), this._col(P.x, P.y, P.z, V.x, 0, V.z, O.x, 0, O.z, up, (0.85 + 0.65 * k) * (0.7 + 0.4 * s.pw), (0.5 + 0.75 * k) * f * (0.6 + 0.4 * s.pw) * (0.4 + 0.6 * low) * (1 - 0.82 * s.ice) /* 冰上刮起来的是碎屑，没有蓬松的雪团 */, s.ice)); this._grains(Math.floor(dt * dens * f * (900 + 2800 * k) * (1 + 2.0 * s.ice) + this.S.R()), P, V, O, up * 1.15, 0.8, { w: 0.2 }); this.cc += dt * f * 22 * k * (s.pw + 0.6 * s.hard); const q = Math.floor(this.cc); this.cc -= q; this._clod(q, P, V, O, up, 0.6 + 0.3 * s.pw); }
    if (!this.fired && ph > 0.62) this._lens(m, 0.9);
  }
  /* 自由式、自由滑：起跳拖尾，转起来从两头甩出螺旋雪粒；板上的雪越甩越少 */
  _air(dt, st, m, { n, t, vn, vt, nn, tt, dens }) {
    const v = st.vel, s = this.sn, a = this.airT, k = m ? PW[m.tier] * (m.perfect ? 1.15 : 1) : 0.12, park = m && m.style === 'park' ? 1 : 0.75, left = Math.exp(-a * 0.55) * (0.5 + 0.5 * s.pw + 0.25 * s.hard) * park; this.src = st.pos;
    if (this.tk) { this.tk = 0; if (k > 0.2) { /* 离地那一下：从台口往两边掀开两片雪，留在身后 */
      const h0 = s.pw + 0.62 * s.hard + 0.35 * s.ice, sp = Math.hypot(v.x, v.z) || 1, ux = v.x / sp, uz = v.z / sp, C = [], R = () => this.S.R(), y0 = this.T.height(tt.x, tt.z); for (let i = 0; i < 44; i++) { const d = i & 1 ? 1 : -1, w = 0.40 + 0.85 * R(), b = -0.2 - 1.5 * R(), q = (0.9 + 2.9 * k) * w; C.push(this._col(tt.x + ux * b - uz * d * 0.14, Math.max(y0, tt.y - 0.25) + 0.03, tt.z + uz * b + ux * d * 0.14, v.x * 0.62, Math.max(0, v.y) * 0.45, v.z * 0.62, -uz * d * q, 0, ux * d * q, (1.3 + 3.0 * k) * h0 * w, 0.8 + 0.7 * k, (0.30 + 0.36 * k) * (0.5 + 0.5 * h0), s.ice, FANS)); } this.sheet.ring(2, C, R());
      for (const d of [-1, 1]) { this._grains(Math.round(420 * k * dens), tt, { x: v.x * 0.66, y: v.y * 0.5, z: v.z * 0.66 }, { x: -uz * d * (1.2 + 3 * k), z: ux * d * (1.2 + 3 * k) }, (1.6 + 3 * k) * h0, 1.0, { w: 0.6 }); this._clod(Math.round(7 * k * (1 - s.ice)), tt, { x: v.x * 0.6, y: v.y * 0.4, z: v.z * 0.6 }, { x: -uz * d * 2.4, z: ux * d * 2.4 }, 2.4 * h0, 0.8); } } }
    if (a < 0.42 && k > 0.2) { const f = 1 - a / 0.42; this.side = 0; const r = this.S.R; void r; this.sheet.push(this._go('trail', 2), this._col(tt.x, tt.y, tt.z, v.x * 0.80, v.y * 0.72, v.z * 0.80, -v.z * 0.035, -0.4, v.x * 0.035, 0.9 + 1.3 * k, 0.8 + 0.5 * k, 0.36 * f * k * (0.5 + 0.5 * park), s.ice, TRAIL)); this._grains(Math.floor(dt * dens * 3400 * f * k + this.S.R()), tt, { x: v.x * 0.84, y: v.y * 0.78, z: v.z * 0.84 }, { x: 0, y: 0, z: 0 }, 0.7, 2.6, { w: 0.45 }); if (this.S.R() < dt * 30 * f * k) this._clod(1, tt, { x: v.x * 0.85, y: v.y, z: v.z * 0.85 }, { x: 0, z: 0 }, 0.4, 0.8); } else this._stop('trail');
    for (const [key, lane, c, r, l] of [['tip0', 1, nn, n, vn], ['tip1', 3, tt, t, vt]]) { const f = Math.max(sm(1.6, 5, l), 0.30) * left * (0.35 + 0.75 * k); if (f < 0.04 || !m) { this._stop(key); continue; } /* 两头甩出的雪绕着飞行方向打螺旋，从正后方看也是散开的一圈，不是一条线 */ const sp = Math.hypot(v.x, v.z) || 1, sg = key === 'tip0' ? 1 : -1, w = sg * Math.sin(a * 11) * (2.0 + 2.8 * k), O = { x: r.x * 0.62 - v.z / sp * w, y: r.y * 0.62 + sg * Math.cos(a * 11) * 0.8, z: r.z * 0.62 + v.x / sp * w }; this.sheet.push(this._go(key, lane), this._col(c.x, c.y, c.z, v.x * 0.90, v.y * 0.90, v.z * 0.90, O.x, O.y, O.z, 0.9, 0.75 + 0.45 * k, 0.95 * f, s.ice, TIP)); this._grains(Math.floor(dt * dens * 4600 * f + this.S.R()), c, { x: v.x * 0.92, y: v.y * 0.92, z: v.z * 0.92 }, { x: O.x * 1.25, y: O.y * 1.25, z: O.z * 1.25 }, 0.6, 2.4, { w: 0.26 }); }
  }
  render() { this.lens.render(); }
  /* 运动模糊按雪面的深度算，会把飞在空中的雪拖花：雪幕在的时候把「不模糊的球」放大到 r × 约 4。W.render 的 hold.w 用它 */
  hold(r) { const on = this.sheet.mesh.visible ? 1 : 0; this.hk = (this.hk || 0) + (on - (this.hk || 0)) * 0.12; return r * (1 + 3.2 * this.hk); }
}
/* 左右交替，两边都犁出雪 */
function S0(o) { o.alt = -(o.alt || 1); return o.alt; }
