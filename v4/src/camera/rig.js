/* 镜头。third：带重量的跟拍；first：接人物头部。都只读插值后的物理状态。
   const rig = new CameraRig(cam, T); rig.setView('third'|'first'); rig.look(dx, dy) 环顾（像素）; rig.update(dt, st, { t, head }) 每帧一次。
   看哪儿的限制和回正在 look.js，rig.gaze 是它的实例；rig.headLook() 给人物的头。流派和动作的机位在 _mood。
   设置：rig.shake 0..1 晃动强度；rig.comfort 0..1 第一人称减弱翻转（0 跟着翻，1 保持平稳）。rig.face 是脸贴雪的程度 0..1，雪镜用它糊雪。rig.free 为真时不接管镜头（截图、拍照）。
   角度约定同物理：yaw 0 朝 -z，向 +x 为正；pitch 向上为正。 */
import * as THREE from 'three';
import { pipeView } from './pipeview.js';
import { clearEye, blocked, pickSide } from './space.js';
import { LookCtl, LIMIT } from './look.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), sm = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, mix = (a, b, f) => a + (b - a) * f;
/* 临界阻尼弹簧，任意步长稳定；ff 是目标速度前馈 */
class Spring { constructor(x = 0) { this.x = x; this.v = 0; } set(x) { this.x = x; this.v = 0; } step(to, w, dt) { const e = Math.exp(-w * dt), d = this.x - to, k = (this.v + w * d) * dt; this.v = (this.v - w * k) * e; this.x = to + (d + k) * e; return this.x; } }

/* 第一人称贴地转头：最快 86°/秒（留 4° 给后面的平滑），每秒最多快 520°/秒；k 补角度的快慢，on / off 是放开、收紧各要几秒 */
const HEAD = { max: 86 * Math.PI / 180, acc: 520 * Math.PI / 180, k: 6, far: 1.05, on: 0.1, off: 0.2 };
export class CameraRig {
  constructor(cam, T) {
    Object.assign(this, { cam, T, view: 'third', shake: 0.6, comfort: 0, free: null, sens: 1, invertY: false }); this.anchor = V(); this.av = V(); this.yaw = new Spring(); this.slope = new Spring(); this.dist = new Spring(5); this.side = new Spring(); this.lead = new Spring(); this.fov = new Spring(56); this.dip = new Spring(); this.lz = new Spring(); this.wood = new Spring(); this.roll = new Spring(); this.lift = 0; this.boom = 1; this.gaze = new LookCtl(); this.xp = this.xy = 0; this.e2 = new THREE.Euler(); this.lk = 1; this.level = 1; this.rel = 0; this.md = { low: new Spring(), side: new Spring(), flat: new Spring(), far: new Spring(), spin: new Spring() }; this.push = new Spring(); this.alt = 0; this.ey = 0; this.hold = 0; this.idleT = 0; this.idleK = 0; this.init = false; this.airK = new Spring(); this.sideA = new Spring(); this.grabA = new Spring(); this.sideTo = 0; this.sideT = 0; this.tum = 0; this.nod = new Spring(); this.face = 0; this.landT = 9; this.hp = V(); this.hv = V(); this.acc = V(); this.pv = V(); this.head = { x: 0, y: 0, z: 0 }; this.q = new THREE.Quaternion(); this.qb = new THREE.Quaternion(); this.ql = new THREE.Quaternion(); this.e = new THREE.Euler(0, 0, 0, 'YXZ'); this.tmp = V(); this.target = V(); this.from = V(); this.occl = null;
  }
  setView(v) { this.view = v === 'first' ? 'first' : 'third'; this.init = false; this.gaze.reset(); return this.view; }
  /* 玩家转出去的角度（已限幅、已按动作减弱），弧度，右正上正 */
  get oy() { return this.gaze.yaw * this.lk; } get op() { return this.gaze.pitch * this.lk; } get lookT() { return this.gaze.since; }
  headLook() { const h = this.gaze.head(this.rel); h.yaw *= this.lk; h.pitch *= this.lk; return h; }
  reset() { this.xp = this.xy = 0; this.init = false; this.landT = 9; this.gaze.reset(); this.lk = 1; this.idleT = 0; this.idleK = 0; }
  /* 环顾：dx、dy 是像素（往右、往下为正），k 是每像素多少弧度 */
  look(dx, dy, k = 0.0032) { k *= this.sens; this.gaze.add(dx * k, -dy * k * 0.85 * (this.invertY ? -1 : 1)); }
  /* 落地、摔倒、撞击的下沉感。v：法向速度 m/s */
  kick(v) { this.landT = 0; this.landV = v; this.dip.v -= Math.min(3.2, v * 0.32) * (0.35 + 0.65 * this.shake); }
  /* 倒带结束：人还在画面里就不动；被树、雪坡挡住了才换机位 */
  repick() { if (!this.init || this.view === 'first' || !this.T.collidersNear) return; const h = { x: this.from.x, y: this.from.y, z: this.from.z }, c = this.cam.position, b = blocked(this.T, h, c, this.T.collidersNear((h.x + c.x) / 2, (h.z + c.z) / 2, 7)); if (b.hard < 1 || b.soft > 0.35) this.reset(); }
  /* 发现新地方：镜头往那边轻轻带一下再回来，约三秒。玩家正在转镜头、高速或摔倒时不带 */
  glance(x, z) { this.gl = { x, z, t: 0 }; this.glK ||= new Spring(); this.glF ||= new Spring(); }
  _glance(dt, st, yaw, max) { const g = this.gl; if (!this.glK) return 0; let to = 0, f = 0; if (g) { g.t += dt; const e = wrap(Math.atan2(g.x - st.pos.x, -(g.z - st.pos.z)) - yaw), ok = !this.gaze.mine && st.mode !== 'crash' && st.mode !== 'air' && Math.abs(e) < 1.9 && Math.hypot(g.x - st.pos.x, g.z - st.pos.z) > 12; if (g.t > 2.4 || !ok) this.gl = null; else { to = clamp(e, -max, max) * (1 - 0.5 * sm(12, 22, st.speed || 0)); f = 1; } } this.glF.step(f, 2.2, dt); return this.glK.step(to, 2.6, dt); }
  _noise(t, a, b) { return Math.sin(t * a) * 0.6 + Math.sin(t * a * 1.71 + b) * 0.3 + Math.sin(t * a * 2.93 + b * 2.1) * 0.1; }

  update(dt, st, { t = 0, head = null, rev = false } = {}) {
    if (this.free) return; this.rev = rev; if (!rev) this.pp = this.bv = null; dt = Math.min(dt, 0.1); this.landT += dt; const c = this.cam, first = this.view === 'first' && head, still = ['lift', 'hike'].includes(st.mode);
    /* 环顾：限制跟着视角走；做动作、摔倒时鼠标的影响减弱但不消失，翻跟头时减得最多 */
    const mv = st.move, flips = Math.abs((st.air && st.air.flipRate) || 0) > 1.5 || (mv && mv.kind === 'air' && /flip|cork/.test(mv.id + (mv.clip || ''))), want = st.mode === 'crash' ? 0.3 : flips ? 0.25 : mv ? 0.6 : st.mode === 'air' ? 0.8 : 1; this.lk = this.init ? this.lk + (want - this.lk) * (1 - Math.exp(-dt * (want < this.lk ? 6 : 2.5))) : want; this.gaze.gain = want < 1 ? 0.5 + 0.5 * want : 1;
    this._swap(dt, st); if (first) { const L = { yaw: (this.ey = this._eyeYaw(dt, st)), pitch: st.look ? st.look.pitch : 0 }, f = this._forward(dt, st, head); this.rel = wrap(L.yaw - f); const ref = clamp(L.pitch * 0.6, -0.6, 0.3), b0 = clamp(L.pitch, -1.2, 0.9) * 0.92 + this.xp, base = b0 - this.nod.x; /* 自动低头随玩家往下看而让开，所以下看按不低头算 */ this.gaze.bounds({ free: false, lo: Math.min(0, -LIMIT.yaw - this.rel - this.xy), hi: Math.max(0, LIMIT.yaw - this.rel - this.xy), plo: Math.min(0, Math.max(ref - LIMIT.down, -1.4) - b0), phi: Math.max(0, ref + LIMIT.up - base) }); } else { const A = this.slope.x * 0.9; this.rel = 0; this.gaze.bounds({ free: true, plo: Math.min(0, -LIMIT.orbitHi - A), phi: Math.max(0, -LIMIT.orbitLo - A) }); }
    /* 主动加速：镜头 0.1 秒内开始压低、凑近，松开后慢一点回去。低速只有姿势，视野不变宽 */
    { const d = st.pump, on = d && st.mode !== 'air' ? clamp(d.power === undefined ? 1 : d.power, 0, 1.2) : 0; this.init ? this.push.step(on, on > this.push.x ? 16 : 5, dt) : this.push.set(on); }
    /* 步行时方向完全听鼠标的：身体怎么转镜头都不跟，也不回正 */
    const hike = st.mode === 'hike'; if (hike && !this.wk) this.wyaw = this.view === 'first' && st.look ? st.look.yaw : this.yaw.x; this.wk = hike; if (hike) { if (first) { const y = st.look ? st.look.yaw : st.heading, d = wrap(y - this.wyaw); this.gaze.yaw = wrap(this.gaze.yaw - d); this.wyaw = y; } else { this.wyaw = wrap(this.wyaw + this.gaze.yaw); this.gaze.yaw = this.gaze.vy = 0; } }
    this.gaze.step(dt, st.speed || 0, st.mode === 'lift' || hike);
    if (first) this._first(dt, st, t, head); else this._third(dt, st, t, still); c.updateProjectionMatrix(); c.updateMatrixWorld(); this.init = true;
  }

  /* 连着快速换刃的程度 0..1：两次换边隔得越短越大。镜头这时少跟一点、少往弯里看，画面才不会甩来甩去 */
  _swap(dt, st) {
    const v = st.vel, hs = v ? Math.hypot(v.x, v.z) : 0, ok = this.init && st.mode === 'ride' && hs > 2, g = ok ? Math.atan2(v.x, -v.z) : 0, r = ok && this.g0 !== undefined && dt > 0 ? clamp(wrap(g - this.g0) / dt, -2.5, 2.5) : 0; this.g0 = ok ? g : undefined; this.gr = (this.gr || 0) + (r - (this.gr || 0)) * (1 - Math.exp(-dt * 14)); this.gm = !ok ? undefined : this.gm === undefined ? g : wrap(this.gm + wrap(g - this.gm) * (1 - Math.exp(-dt * 1.5)));
    const s = this.gr > 0.12 ? 1 : this.gr < -0.12 ? -1 : 0; this.swT = (this.swT ?? 9) + dt; if (s && s !== this.swS) { this.swK = this.swS ? sm(1.05, 0.6, this.swT) : 0; this.swS = s; this.swT = 0; } if (this.swT > 1.05) { this.swK = 0; this.swS = s; } this.alt = !this.init ? 0 : this.alt + ((this.swK || 0) - this.alt) * (1 - Math.exp(-dt * (this.swK > this.alt ? 6 : 2)));
  }
  /* 第一人称的视线朝向：物理给的「看弯」，连着换刃或者玩家自己在看时少看一点 */
  _eyeYaw(dt, st) {
    const y = st.look ? st.look.yaw : st.heading, v = st.vel, hs = v ? Math.hypot(v.x, v.z) : 0, d = st.mode === 'ride' && hs > 2 ? wrap(y - Math.atan2(v.x, -v.z)) : 0, to = -d * sm(2, 4, hs) * sm(1.4, 1.0, Math.abs(d)) * (1 - (1 - 0.65 * this.alt) * (1 - 0.7 * this.gaze.use)); this.ec = this.init ? (this.ec || 0) + (to - (this.ec || 0)) * (1 - Math.exp(-dt * 16)) : 0; return this._headTurn(dt, st, y + this.ec); // 过一道滤波：离地、落地的一瞬不跳
  }
  /* 贴地换刃时头转得不能比 HEAD.max 快，起停也有缓急；超出的角度记在 tE 里，随后补上，不丢。
     做动作、真正腾空、摔倒、步行、倒带不受限，tE 仍按 HEAD.k 平滑补完，进出都不跳。落后太多（一直在原地打转）才放宽，免得人看不见自己往哪滑。 */
  _headTurn(dt, st, to) {
    if (!this.init || this.tTo === undefined || !(dt > 0)) { this.tTo = to; this.tE = this.tV = 0; this.tL = 1; return to; }
    const w = wrap(to - this.tTo) / dt, m = st.mode, now = this.rev || ['hike', 'lift', 'crash', 'getup'].includes(m), on = now || !!st.move || this.tA > 0.22; this.tA = m === 'air' ? (this.tA || 0) + dt : 0; /* 雪面上颠一下不算腾空 */ this.tTo = to; this.tL = now ? 1 : clamp(this.tL + (on ? dt / HEAD.on : -dt / HEAD.off), 0, 1);
    const L = this.tL * this.tL, cap = HEAD.max + L * L * 40 + 2 * sm(HEAD.far, HEAD.far * 1.6, Math.abs(this.tE)), acc = (HEAD.acc + L * 4000) * dt, brk = Math.sqrt(2 * HEAD.acc * 0.6 * Math.abs(this.tE)), v = clamp(w + Math.sign(this.tE) * Math.min(HEAD.k * Math.abs(this.tE), brk), -cap, cap); this.tV += clamp(v - this.tV, -acc, acc); this.tE += (w - this.tV) * dt; return wrap(to - this.tE);
  }
  /* 身体的中线：前进方向，换脚、倒滑时平滑过渡。人物给了 fwd 就用人物的 */
  _forward(dt, st, head) { const v = st.vel, hs = v ? Math.hypot(v.x, v.z) : 0, f = head && Number.isFinite(head.fwd) ? head.fwd : hs > 1.5 && !['hike', 'lift', 'crash', 'getup'].includes(st.mode) ? Math.atan2(v.x, -v.z) : st.look && st.mode !== 'crash' ? st.look.yaw : this.fw ?? st.heading + (st.switchStance ? Math.PI : 0); this.fw = !this.init || this.fw === undefined ? f : wrap(this.fw + wrap(f - this.fw) * (1 - Math.exp(-dt * 5))); return this.fw; }
  /* 流派和动作的机位：刻滑贴近雪面、站到弯外看人倒进去；平花稍近、平视；空中大动作拉远，跟着转一点再回来 */
  _mood(dt, st, sp, air, snap) {
    const m = st.move, s = st.style, M = this.md, S = (k, to, w) => (snap ? (M[k].set(to), to) : M[k].step(to, w, dt)), out = m && m.stage === 'out', ground = m && m.kind === 'ground' && !air, carve = s === 'carve' && !air ? 0.4 * sm(7, 13, sp) + (ground && !out ? 0.6 : 0) : 0, turns = Math.abs((m && m.turns) || 0), big = air && m ? clamp(0.45 + 0.28 * turns + (/flip|cork/.test(m.id + (m.clip || '')) ? 0.35 : 0), 0.45, 1.25) : 0, calm = 1 - 0.6 * this.comfort;
    return { low: S('low', carve, 3), side: S('side', s === 'carve' && ground && !out && !this.gaze.mine ? -Math.sign(st.edge || 0) * 0.30 * calm : 0, 2.2), flat: S('flat', s === 'flat' && !air ? 1 : 0, 2.4), far: S('far', big * (out ? 0.5 : 1), air ? 5 : 2.4), spin: S('spin', air && m && !this.gaze.mine ? (m.dir || 1) * 0.34 * Math.sin(Math.PI * clamp(m.phase || 0, 0, 1)) * Math.min(1, turns) * calm : 0, 3.4) };
  }
  /* 倒带时人往回走，速度要从画面位置算，否则镜头跟不上，人会跑到镜头后面 */
  _back(p, dt) { const l = (this.pp ||= { x: p.x, y: p.y, z: p.z }), o = (this.bv ||= { x: 0, y: 0, z: 0 }), k = 1 - Math.exp(-dt * 14); for (const a of ['x', 'y', 'z']) { o[a] += (Math.max(-70, Math.min(70, (p[a] - l[a]) / Math.max(dt, 1e-3))) - o[a]) * k; l[a] = p[a]; } return o; }

  _third(dt, st, t) {
    const T = this.T, c = this.cam, p = st.pos, v = this.rev ? this._back(p, dt) : st.vel, sp = st.speed || 0, hs = Math.hypot(v.x, v.z), air = st.mode === 'air', down = st.mode === 'crash' || st.mode === 'getup', lift = st.mode === 'lift', hike = st.mode === 'hike', snap = !this.init, S = (s, to, w) => (snap ? (s.set(to), to) : s.step(to, w, dt)), hd = st.heading + (st.switchStance ? Math.PI : 0);
    /* 跟随点：弹簧加速度前馈，留一点滞后才有重量感；换到远处直接跟过去 */
    const jump = snap || Math.hypot(this.anchor.x - p.x, this.anchor.y - p.y, this.anchor.z - p.z) > 9; if (jump) { this.anchor.set(p.x, p.y, p.z); this.av.set(v.x, v.y, v.z); } else { const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; for (let i = 0; i < n; i++) for (const k of ['x', 'y', 'z']) { const w = k === 'y' ? (air ? 10 : 7.5) : 8.5, f = (dt - (i + 1) * h), to = p[k] - v[k] * f; this.av[k] += (w * w * (to - this.anchor[k]) + 2 * w * (v[k] * 0.93 - this.av[k])) * h; this.anchor[k] += this.av[k] * h; } }
    const a = this.anchor;
    /* 朝向：跟速度方向，转弯时提前往弯内看。摔倒时不再转 */
    const want = down || this.rev ? this.yaw.x : hike && Number.isFinite(this.wyaw) ? this.wyaw : hs > 1.4 && !hike && !lift ? Math.atan2(v.x, -v.z) : hd; if (snap) this.yaw.set(want); else { this.yaw.x = wrap(this.yaw.x); const free = st.mode === 'ride' && !down && !this.rev && this.gm !== undefined, w = lift ? 1.2 : hike ? 30 : air ? 2.4 : mix(2.4, 6.8, sm(1, 8, sp)), to = free ? want - wrap(want - this.gm) * 0.45 * this.alt + this.gr * 0.9 / w * sm(2, 5, sp) * (1 - 0.2 * this.alt) : want, hold = hike || lift || down ? 0 : this.gaze.use; /* 前馈只补一半滞后：再多就会冲过头。玩家自己在看时停下来等 */ if (hold > 0.98) this.yaw.v = 0; else this.yaw.step(this.yaw.x + wrap(to - this.yaw.x), w * (1 - hold), dt); }
    const rate = !air && !down && Number.isFinite(st.radius) && st.radius ? clamp(hs / st.radius, -1.4, 1.4) * sm(2, 7, hs) : 0; const lead = S(this.lead, clamp(rate * 0.26, -0.26, 0.26) * (1 - 0.7 * this.alt) * (1 - this.gaze.use), 7);
    let yaw = this.yaw.x; const still = !down && !lift && !hike && sp < 0.5; this.idleT = still ? this.idleT + dt : 0; this.idleK += ((this.idleT > 3.5 && this.lookT > 3 ? 1 : 0) - this.idleK) * (1 - Math.exp(-dt * (still ? 0.45 : 2.2))); const ik = this.idleK; if (ik > 0.001) yaw += ik * (0.62 + 0.38 * Math.sin((this.idleT - 3.5) * 0.10)); yaw += this.oy + (lift ? -1.35 : 0);
    yaw += this._glance(dt, st, this.yaw.x, 0.42); const mood = this._mood(dt, st, sp, air, snap); yaw += mood.side + mood.spin; if (snap) this.sideA.set(0); yaw += this.sideA.x; const fx = Math.sin(yaw), fz = -Math.cos(yaw), vx = Math.sin(this.yaw.x), vz = -Math.cos(this.yaw.x);
    /* 坡向角：跟拍线大致与雪坡平行，陡坡上也是看向远处而不是脚下 */
    const g0 = T.height(a.x - fx * 7, a.z - fz * 7), g1 = T.height(a.x + fx * 13, a.z + fz * 13); let ang = clamp(Math.atan2(g1 - g0, 20), -0.95, 0.75); const L = air && st.air && st.air.landing, H = air ? st.air.height || 0 : 0, lk = S(this.lz, L ? sm(0.12, 0.7, st.air.time + L.in) * sm(0.6, 2.4, H + L.in * 1.6) : 0, 3.2); if (L) ang = mix(ang, clamp(Math.atan2(L.y - p.y, Math.hypot(L.x - p.x, L.z - p.z) + 4), -1.0, 0.3), 0.5 * lk); const A = S(this.slope, ang, air ? 2.6 : 3.0); const af = S(this.airK, air && !lift ? sm(0.02, 0.22, st.air?.time || 0) : 0.3 * (st.charge || 0) * sm(5, 10, sp), air ? 6.5 : 2.6), grab = air && st.air?.grab ? 1 : 0; // 腾空：凑近、放低，动作看得清
    const k = clamp(sp / 28, 0, 1), pu = this.push.x * (air ? 0 : 1), sk = 0.4 + 0.6 * this.shake, hg = hike && st.hike ? st.hike.gait : '', wUp = (this.wUp = snap ? 0 : (this.wUp || 0) + ((hg === 'climb' ? 0.55 : hg === 'slide' ? -0.30 : 0) - (this.wUp || 0)) * (1 - Math.exp(-dt * 3))), d0 = lift ? 5.6 : hike ? (hg === 'climb' ? 5.0 : 4.5) : down ? 5.0 : mix(mix(4.2, 7.0, sm(0, 1, k)), 3.7, ik) * (1 - 0.16 * mood.flat - 0.10 * mood.low), wood = S(this.wood, !lift && T.collidersNear ? sm(2, 9, T.collidersNear(a.x, a.z, 9).reduce((n, o) => n + (o.kind === 'tree'), 0)) : 0, 1.6), dist = mix(S(this.dist, d0 * (1 - 0.24 * wood), 2.4) * (1 - 0.09 * pu), 3.7 - 0.35 * grab * (1 - Math.min(1, mood.far)) + 1.75 * mood.far, af) + lk * Math.min(0.9, H * 0.09), up0 = -0.24 * pu + (lift ? 1.5 : hike ? 1.42 + wUp : mix(1.45 + 0.35 * k, 0.95, ik) - 0.45 * wood - 0.75 * af * (1 - 0.55 * Math.min(1, mood.far)) - 0.85 * mood.low - 0.42 * mood.flat);
    const B = A * 0.90 + this.op, B1 = clamp(B, Math.min(-LIMIT.orbitHi, A * 0.9), Math.max(-LIMIT.orbitLo, A * 0.9)), ca = Math.cos(B1), sa = Math.sin(B1), uh = up0 + lk * 0.25;
    /* 选边：树干、石头挡在中间就绕到旁边看，玩家自己转镜头时不插手 */
    const near = T.collidersNear ? T.collidersNear(a.x - fx * dist * 0.5, a.z - fz * dist * 0.5, dist * 0.5 + 3.5) : []; this.sideT -= dt; if (snap || this.sideT <= 0) { this.sideT = 0.12; const y1 = yaw - this.sideA.x, h = { x: a.x, y: a.y + 1.1, z: a.z }; this.sideTo = lift || down && !snap || Math.abs(this.oy) > 0.12 || !near.length ? 0 : pickSide(T, h, (s) => ({ x: a.x - Math.sin(y1 + s) * ca * dist, y: a.y + 0.35 - sa * dist + uh, z: a.z + Math.cos(y1 + s) * ca * dist }), near, this.sideTo, snap); }
    if (snap) { this.sideA.set(this.sideTo); yaw += this.sideTo; } else this.sideA.step(this.sideTo, 2.4, dt); /* 抓板时绕到胸口那一侧，手和板边才看得见；快落地就回正 */
    { const on = air && st.air && st.air.grab && !(st.air.left < 0.3) && !this.gaze.mine && !(mood.far > 0.7) ? 1 : 0, want = on * -0.95 * (st.goofy ? -1 : 1) * (1 - 0.5 * this.comfort); if (snap) this.grabA.set(0); else this.grabA.step(want, on ? 4.6 : 3.2, dt); yaw += this.grabA.x; }
    const gx = Math.sin(yaw), gz = -Math.cos(yaw); let X = a.x - gx * ca * dist, Z = a.z - gz * ca * dist, Y = a.y + 0.35 - sa * dist + uh; // 镜头位置：沿坡后退，再抬高
    /* 看向：前方偏弯内，人落在画面下三分之一；空中把落点也收进来 */
    const orb = sm(0.25, 1.1, Math.abs(this.oy) + Math.abs(this.op) * 0.5 + ik * 0.5), ahead = mix(3.4 + 4.5 * k, 0.2, orb), ly = yaw - this.sideA.x * 0.55 + lead * (1 - orb), aa = A * 0.90 + 0.02 + Math.max(0, this.op) * 0.4, tx = a.x + Math.sin(ly) * Math.cos(aa) * ahead, tz = a.z - Math.cos(ly) * Math.cos(aa) * ahead, ty = a.y + 1.15 - 0.25 * mood.low + Math.sin(aa) * ahead + (down ? -0.45 : 0) + ik * 0.05; const tg = this.tmp.set(tx, ty, tz);
    if (lk > 0.001 && L) this.lpt = [L.x, L.y, L.z]; if (lk > 0.001 && this.lpt) { const f = 0.20 * lk * (1 - orb), D = Math.hypot(this.lpt[0] - a.x, this.lpt[2] - a.z), m = Math.min(1, 26 / Math.max(D, 1)); tg.x += (a.x + (this.lpt[0] - a.x) * m - tg.x) * f; tg.y += (a.y + (this.lpt[1] - a.y) * m - tg.y) * f; tg.z += (a.z + (this.lpt[2] - a.z) * m - tg.z) * f; }
    if (ik > 0.001) { tg.x += -fz * 0.62 * ik; tg.z += fx * 0.62 * ik; } const lo = this.target; if (snap || lo.distanceTo(tg) > 12) lo.copy(tg); else { const w = 1 - Math.exp(-dt * 11); lo.x += v.x * dt * 0.93; lo.y += v.y * dt * 0.6; lo.z += v.z * dt * 0.93; lo.lerp(tg, w); }
    { const o = pipeView(T, a, X, Z), f = snap ? 1 : 1 - Math.exp(-dt * 7), w = (this.pipeO ||= [0, 0]); w[0] += (o[0] - w[0]) * f; w[1] += (o[1] - w[1]) * f; X += w[0]; Z += w[1]; } // 半管里不退到沿口外
    /* 不穿地：沿吊臂取样，需要多高就平滑抬多高；石头、立柱挡住就推近 */
    const hx = a.x, hy = a.y + 1.35, hz = a.z; let need = 0; for (let i = 2; i <= 9; i++) { const f = i / 8, x = hx + (X - hx) * f, z = hz + (Z - hz) * f, g = T.height(x, z) + 0.28 + 0.34 * Math.min(1, f), y = hy + (Y - hy) * f; if (g > y) need = Math.max(need, (g - y) / Math.max(f, 0.35)); } this.lift = snap ? need : this.lift + (need - this.lift) * (1 - Math.exp(-dt * (need > this.lift ? 11 : 2.2))); Y += this.lift;
    const bl = near.length ? blocked(T, { x: hx, y: hy, z: hz }, { x: X, y: Y, z: Z }, near) : null, b = bl ? clamp(bl.hard - 0.05, 0.28, 1) : 1; this.boom = snap ? b : this.boom + (b - this.boom) * (1 - Math.exp(-dt * (b < this.boom ? 12 : 1.6))); if (this.boom < 0.999) { X = hx + (X - hx) * this.boom; Z = hz + (Z - hz) * this.boom; Y = hy + (Y - hy) * this.boom + (1 - this.boom) * 0.5; }
    const dip = snap ? (this.dip.set(0), 0) : this.dip.step(0, 9, dt); Y += dip * 0.8; { const e = this.tmp.set(X, Y, Z); clearEye(T, e, 0.5, 0.30, near); X = e.x; Y = e.y; Z = e.z; } c.position.set(X, Y, Z); c.up.set(0, 1, 0); const pa = this.shake * (0.0035 * sm(9, 28, sp) * (air ? 0.35 : 1) + 0.0012 * sm(0, 1, st.gForce - 1.2 || 0)); c.lookAt(lo.x + this._noise(t, 9.7, 1) * pa * dist, lo.y + dip * 0.35 + this._noise(t, 11.9, 4) * pa * dist, lo.z + this._noise(t, 8.3, 7) * pa * dist);
    const rl = S(this.roll, down || air ? 0 : clamp(rate * 0.055, -0.06, 0.06), 2.8); if (Math.abs(rl) > 1e-4) c.rotateZ(-rl); c.fov = mix(S(this.fov, mix(50 + 18 * sk * sm(5, 26, sp) + 4 * sk * pu * sm(5, 14, sp), 44, ik) - 4 * (this.glF ? this.glF.x : 0), 2.2), 52, af); c.near = 0.1; this.from.set(hx, hy - 0.2, hz);
  }

  _first(dt, st, t, head) {
    const T = this.T, c = this.cam, sp = st.speed || 0, air = st.mode === 'air', crash = st.mode === 'crash', up = st.mode === 'getup', loose = crash || up || air, snap = !this.init, L = { yaw: this.ey, pitch: st.look ? st.look.pitch : 0 }, p = st.pos, ex = (w) => 1 - Math.exp(-dt * w), soft = this.comfort;
    /* 平稳的视线：物理给的「看弯 / 看落点」，平时略微低头；慢下来、蓄力、刚落地时再低一点，看得见板头 */
    /* 慢速、蓄力、落地时低头：低到板头刚好进画面下沿。板头方向按板子的真实朝向算，陡坡平地都对 */
    const wt = Math.min(1, Math.max(sm(8.5, 4, sp) * (['lift', 'hike'].includes(st.mode) ? 0 : 1), 1.0 * (st.charge || 0), sm(0.8, 3.5, this.landV || 0) * sm(1.3, 0.5, this.landT))); let low = st.mode === 'hike' ? 0.05 : 0.10; if (wt > 0 && !loose && st.quat) { const n = this.tmp.set(0, 0, -0.76).applyQuaternion(this.ql.set(st.quat.x, st.quat.y, st.quat.z, st.quat.w)); const o = head ? head.pos : c.position; n.x += st.pos.x - o.x; n.y += st.pos.y - o.y; n.z += st.pos.z - o.z; const down = Math.atan2(-n.y, Math.hypot(n.x, n.z)), kk = Math.min(0.62, this.k || 0), hq = head ? head.quat : c.quaternion, hd = Math.asin(clamp(2 * (hq.w * hq.x - hq.y * hq.z), -1, 1)), need = clamp((down - 0.57 + kk * hd) / (1 - kk) + clamp(L.pitch, -1.2, 0.9) * 0.92, 0.10, 1.12); /* 视线里掺了一部分头的真实朝向，先扣掉 */ low += wt * (Math.max(need, 0.62) - 0.10); }
    const nod = snap ? (this.nod.set(loose ? 0 : low), this.nod.x) : this.nod.step(air ? 0.04 : crash ? 0 : low, 8.5, dt);
    const roll = clamp(-(st.lean ? st.lean.lateral : 0) * 0.28, -LIMIT.roll, LIMIT.roll); this.e.set(clamp(clamp(L.pitch, -1.2, 0.9) * 0.92 - nod * (1 - sm(0, 0.5, -this.op)) - 0.035 * this.push.x, -1.25, 0.9), -L.yaw - this._glance(dt, st, L.yaw, 0.30), loose ? 0 : roll); this.qb.setFromEuler(this.e);
    if (this.oy || this.op) this.qb.premultiply(this.ql.setFromAxisAngle(this.tmp.set(0, 1, 0), -this.oy)).multiply(this.ql.setFromAxisAngle(this.tmp.set(1, 0, 0), this.op));
    /* 跟头的比例。滑行只取一小部分；翻滚时几乎全跟，但限制角速度，慢下来先把地平线摆正 */
    const spin = crash ? sm(0.8, 3.2, sp) : 0; this.tum = snap ? spin : this.tum + (spin - this.tum) * ex(spin > this.tum ? 9 : 3.2); const f = crash ? mix(0.12, 0.86, this.tum) * (1 - 0.9 * soft) : air ? 0.9 * (1 - 0.9 * soft) : up ? 0.30 * (1 - soft) : 0.22 + 0.38 * this.shake; this.k = snap ? f : this.k + (f - this.k) * ex(crash ? 9 : 5);
    const hq = (this.hq ||= new THREE.Quaternion()).copy(head.quat), dy = st.look ? wrap(st.look.yaw - this.ey) : 0; if (Math.abs(dy) > 1e-4) hq.premultiply(this.ql.setFromAxisAngle(this.tmp.set(0, 1, 0), dy)); /* 头也朝弯里看，少看的那部分一样扣掉 */ this.ql.copy(this.qb).slerp(hq, this.k);
    if (snap) this.q.copy(this.ql); else { const a = this.q.angleTo(this.ql), w = crash ? 7 : air ? 20 : up ? 5 : this.lookT < 1 ? 24 : 16, mx = (crash ? mix(5.2, 1.6, soft) : 14) * dt; if (a > 1e-5) this.q.slerp(this.ql, Math.min(ex(w), mx / a)); }
    /* 人物的头会让画面比算出来的多转几度。量出多了多少，下一帧从限制里扣掉，屏幕上看到的角度才真的不超限 */
    { const e = this.e2.setFromQuaternion(this.q, 'YXZ'), on = !snap && !loose && Math.abs(e.x) < 1.5, kx = ex(6), nd = nod * (1 - sm(0, 0.5, -this.op)), dp = on ? clamp(e.x - (clamp(L.pitch, -1.2, 0.9) * 0.92 - nd + this.op), -0.2, 0.2) : 0, dw = on ? clamp(wrap(-e.y - L.yaw - this.oy), -0.2, 0.2) : 0; this.xp += (dp - this.xp) * kx; this.xy += (dw - this.xy) * kx; 
      /* 猛甩的头半秒里上面那步还没跟上，这里直接挡住 */ if (on) { const ref = clamp(L.pitch * 0.6, -0.6, 0.3), y = wrap(-e.y - L.yaw + this.rel), bp = e.x > ref + LIMIT.up ? e.x - ref - LIMIT.up : e.x < ref - LIMIT.down ? e.x - ref + LIMIT.down : 0, by = Math.abs(y) > LIMIT.yaw ? y - Math.sign(y) * LIMIT.yaw : 0; if (bp) this.q.multiply(this.ql.setFromAxisAngle(this.tmp.set(1, 0, 0), -clamp(bp, -0.35, 0.35))); if (by) this.q.premultiply(this.ql.setFromAxisAngle(this.tmp.set(0, 1, 0), clamp(by, -0.15, 0.15))); } }
    /* 眼睛的位置：相对板的那一段过一遍弹簧，滤掉小颠簸；急加速、急刹、入弯时头会慢半拍 */
    const o = this.tmp.set(head.pos.x - p.x, head.pos.y - p.y, head.pos.z - p.z), v = st.vel || p; if (snap) { this.hp.copy(o); this.hv.set(0, 0, 0); this.pv.set(v.x, v.y, v.z); this.acc.set(0, 0, 0); } else { const w = loose ? 34 : 19, n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n; for (let i = 0; i < n; i++) for (const k of ['x', 'y', 'z']) { this.hv[k] += (w * w * (o[k] - this.hp[k]) - 2 * w * this.hv[k]) * h; this.hp[k] += this.hv[k] * h; } for (const k of ['x', 'y', 'z']) { const a = clamp((v[k] - this.pv[k]) / Math.max(dt, 1e-3), -14, 14); this.acc[k] += (a - this.acc[k]) * ex(5); this.pv[k] = v[k]; } }
    const E = this.head, lag = loose ? 0 : 0.0042 * (0.3 + 0.7 * this.shake), dip = snap ? (this.dip.set(0), 0) : this.dip.step(0, 10, dt); E.x = p.x + this.hp.x - this.acc.x * lag; E.y = p.y + this.hp.y - this.acc.y * lag * 0.6 + dip * 0.10 + (crash ? 0 : 0.035) - 0.05 * this.push.x; E.z = p.z + this.hp.z - this.acc.z * lag;
    { /* 上下板弯腰时，膝盖和衣摆会凑到眼前：眼睛往前上方让一点 */ const h = st.mode === 'hike' && st.hike, to = h && h.ph !== 'walk' && !h.run ? sm(0, 0.3, h.u) * sm(1.05, 0.7, h.u) : 0; this.duck = snap ? to : (this.duck || 0) + (to - (this.duck || 0)) * ex(12); if (this.duck > 0.001) { const y = L.yaw + this.oy; E.y += 0.15 * this.duck; E.x += Math.sin(y) * 0.12 * this.duck; E.z -= Math.cos(y) * 0.12 * this.duck; } }
    /* 摔倒时眼睛离开翻滚的身体一点，免得胳膊和板一直糊在脸上 */
    const F = this.tmp.set(0, 0, -1).applyQuaternion(this.q), dk = clamp((nod - 0.12) / 0.40, 0, 1), fw = crash ? 0.12 : mix(0.075, -0.08, dk) * Math.max(0, 1 + Math.min(0, this.op)); /* 低头看板时脖子往后收一点 */ E.x += F.x * fw; E.z += F.z * fw; if (crash) E.y += F.y * fw * 0.5;
    /* 雪面、树、石头：一律在外面。脸朝下贴着雪时把视线往上抬，同时告诉雪镜糊上雪 */
    const cl = clearEye(T, E, crash ? 0.24 : up ? 0.32 : 0.40, 0.26), n = T.normal ? T.normal(E.x, E.z, {}) : { x: 0, y: 1, z: 0 }, gap = E.y - T.height(E.x, E.z), dn = F.x * n.x + F.y * n.y + F.z * n.z, lowK = sm(0.85, 0.26, gap); this.face = crash || up ? clamp(sm(0.30, 0.02, cl.gap) + lowK * sm(-0.35, -0.8, dn), 0, 1) : 0;
    const lim = mix(-1.01, -0.42, lowK); if (loose && dn < lim) { const ax = this.pv2 ||= V(); ax.set(F.y * n.z - F.z * n.y, F.z * n.x - F.x * n.z, F.x * n.y - F.y * n.x); if (ax.lengthSq() > 1e-6) { const a = Math.asin(clamp(lim, -1, 1)) - Math.asin(clamp(dn, -1, 1)); this.qb.setFromAxisAngle(ax.normalize(), a); c.quaternion.copy(this.q).premultiply(this.qb); } } else c.quaternion.copy(this.q);
    /* 抬视线的转轴在正对雪面时会突然翻向，所以最后的朝向再限一次角速度，不让画面猛跳 */
    const qc = (this.qc ||= new THREE.Quaternion()); if (snap) qc.copy(c.quaternion); else { const g = qc.angleTo(c.quaternion), mx = (crash || up ? mix(6.5, 2.2, soft) : 14) * dt; if (g > mx) c.quaternion.copy(qc.slerp(c.quaternion, mx / g)); else qc.copy(c.quaternion); }
    /* 头最多歪 12°。空中、摔倒时整个人都在转，不适用；落地后慢慢扶正，不硬掰 */
    this.level = snap ? +!loose : this.level + (+!loose - this.level) * ex(loose ? 14 : 4); if (this.level > 0.02) { this.e.setFromQuaternion(c.quaternion); const z = clamp(this.e.z, -LIMIT.roll, LIMIT.roll); if (z !== this.e.z) { this.e.z = mix(this.e.z, z, this.level); c.quaternion.setFromEuler(this.e); } }
    c.position.set(E.x, E.y, E.z); const a = this.shake * (0.0020 * sm(8, 28, sp) * (air ? 0.3 : 1)); c.rotateX(this._noise(t, 10.3, 2) * a + dip * 0.05); c.rotateY(this._noise(t, 8.9, 5) * a * 0.7);
    c.fov = snap ? (this.fov.set(72 + 12 * sm(4, 30, sp)), this.fov.x) : this.fov.step(72 + (12 * sm(4, 30, sp) + 3.5 * this.push.x * sm(5, 14, sp)) * (0.4 + 0.6 * this.shake), 2.2, dt) + 11 * dk; c.near = 0.05; this.from.copy(c.position); this.boom = 1; this.lift = 0;
  }
}

/* 挡在镜头和人之间的树淡掉（借用树自身的抖动淡化参数），影子保留。用法：W.add(new TreeFade(W.trees, rig))，要排在树之后 */
export class TreeFade {
  constructor(trees, rig) { this.trees = trees; this.rig = rig; this.m = new Map(); }
  update(dt, t, cam) {
    const N = this.trees && this.trees.near; if (!N || !N[0] || !N[0].a || this.rig.free) return; const e = cam.position, f = this.rig.from, first = this.rig.view === 'first', dx = f.x - e.x, dy = f.y - e.y, dz = f.z - e.z, l2 = dx * dx + dz * dz || 1e-6; for (const v of this.m.values()) v.seen = false;
    for (const m of N) { const A = m.a.array, B = m.b.array; for (let i = 0; i < m.n; i++) { const o = i * 4, x = A[o], z = A[o + 2]; if (Math.abs(x - e.x) > 14 || Math.abs(z - e.z) > 14) continue; const h = B[o], u = clamp(((x - e.x) * dx + (z - e.z) * dz) / l2, 0, first ? 0 : 0.9), qx = e.x + dx * u, qz = e.z + dz * u, y = (e.y + dy * u - A[o + 1]) / h, r = (0.20 * h * Math.max(0, 1 - Math.max(y, 0)) + 0.12) * B[o + 1] * 0.9, d = Math.hypot(x - qx, z - qz), ce = Math.hypot(x - e.x, z - e.z), in_ = y < 1 && (d < r + 0.45 || ce < r + 1.1), key = x.toFixed(1) + ',' + z.toFixed(1); let s = this.m.get(key); if (!in_ && !s) continue; if (!s) this.m.set(key, (s = { k: 0 })); if (!s.seen) { s.seen = true; const to = in_ ? (first ? 0.96 * sm(r + 0.35, r * 0.55 + 0.1, d) : 0.97 * Math.max(sm(r + 0.45, r * 0.8 + 0.15, d), sm(r + 1.1, r * 0.9 + 0.5, ce))) : 0; s.k += (to - s.k) * (1 - Math.exp(-dt * (to > s.k ? 14 : 4))); if (s.k < 0.004 && !in_) { this.m.delete(key); continue; } } if (s.k > 0.004 && B[o + 3] > 0) B[o + 3] = Math.max(0.02, Math.min(B[o + 3], 1 - s.k)); } }
    for (const [k, v] of this.m) if (!v.seen) this.m.delete(k);
  }
}
