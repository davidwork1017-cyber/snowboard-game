/* 人物动作：把物理状态变成全身骨骼。纯 JS，不依赖 three，可在 Node 里测。
   所有计算以 state.pos 为原点（世界朝向不变），大地图上也不丢精度。
   内部只算“左脚在前”的站法，右脚在前时把输入输出整体镜像。
   局部系 F：x 脚尖方向，y 雪面法线（空中是板面法线），z 板尾方向；板的滚转（立刃）不进 F，另行平滑。 */
import { add, sub, mul, mad, dot, cross, len, norm, clamp, lerp, mix, smooth, wrap, qmul, qconj, qnorm, qrot, qaxis, slerp, qbasis, qbetween, qface, twistOf, angleOf, perp, Springs } from './vec.js';
import { Ragdoll } from './ragdoll.js';
import { idlePose } from './idle.js';
import { Skirt, mirrorSkirt } from './skirt.js';

const DEG = Math.PI / 180, num = (v, d = 0) => (Number.isFinite(v) ? v : d), V3 = (o, d) => (o && Number.isFinite(o.x) && Number.isFinite(o.y) && Number.isFinite(o.z) ? [o.x, o.y, o.z] : d);
export const FLEX = ['elbowL', 'elbowR', 'waistL', 'waistR', 'kneeL', 'kneeR', 'hipL', 'hipR'];
/* 弹簧通道 */
const C = { pel: 0, pelUp: 3, pelYaw: 6, cheUp: 7, cheYaw: 10, headYaw: 11, headPitch: 12, hF: 13, hR: 16, pF: 19, pR: 22, curlF: 25, curlR: 26, kneeF: 27, kneeR: 28, headRoll: 29, shrug: 30, N: 31 };
const HW = 0.126; // 板腰半宽

/* 板的弯曲：p 是板坐标。JS 和着色器用同一个式子（见 material.js 的 boardFlex） */
export function boardDeform(p, f) {
  const z = p[2], a = f.twist * z / 0.6, c = Math.cos(a), s = Math.sin(a), n = Math.max(0, -z - 0.42), t = Math.max(0, z - 0.42), x = p[0] * c - p[1] * s, y = p[0] * s + p[1] * c;
  return [x, y + 0.5 * f.bend * z * z + f.nose * n * n + f.tail * t * t, z];
}
export function boardDeformQ(z, f) { const n = Math.max(0, -z - 0.42), t = Math.max(0, z - 0.42), dy = f.bend * z - 2 * f.nose * n + 2 * f.tail * t; return qmul(qaxis([1, 0, 0], -Math.atan(dy)), qaxis([0, 0, 1], f.twist * z / 0.6)); }

/* 五种抓板：rear 用后手；p 掌心落在板上的位置（x 脚尖侧，z 板尾），back 手背朝向，f 指尖朝向；pel/hip/chest 身体偏移，yaw/yawP 肩和胯的转角，free 空着的手，knee 两膝开合
   1 indy 后手抓两脚间前刃；2 melon 前手抓两脚间后刃；3 nose 前手抓板头，后腿伸直；4 stalefish 后手绕过后膝外侧抓后刃；5 tail 后手抓板尾，前腿伸直 */
export const GRABS = [
  { name: 'indy', rear: true, p: [HW + 0.004, 0.006, 0.02], back: [0.96, 0.25, 0], f: [-0.25, -1, 0.05], pole: [0.2, 0.1, 1], pel: [-0.04, -0.05, -0.02], hip: [0.12, 0, 0.05], chest: [0.20, 0, 0.12], yaw: 0.25, yawP: 0, free: [0.12, 0.34, -0.58], knee: [-0.05, -0.05] },
  { name: 'melon', rear: false, p: [-HW - 0.004, 0.006, -0.03], back: [-0.96, 0.25, 0], f: [0.25, -1, -0.05], pole: [-0.9, 0.1, -0.6], pel: [0.09, -0.05, 0.05], hip: [-0.10, 0, -0.06], chest: [-0.10, 0, -0.20], yaw: 1.05, yawP: 0.25, free: [0.30, 0.36, 0.50], knee: [0.30, 0.10] },
  { name: 'nose', rear: false, p: [0.050, 0.062, -0.752], back: [0.25, 0.42, -0.85], f: [-0.10, -0.85, -0.4], pole: [0.1, 0.1, -0.6], pel: [-0.03, 0.03, -0.17], hip: [0.05, 0, -0.18], chest: [0.05, 0, -0.42], yaw: 0.95, yawP: 0.2, free: [-0.05, 0.34, 0.60], knee: [0.25, 0.05] },
  { name: 'stalefish', rear: true, p: [-HW - 0.004, 0.006, 0.06], back: [-0.96, 0.25, 0], f: [0.25, -1, 0.05], pole: [-0.8, 0.1, 0.8], pel: [0.11, -0.06, -0.04], hip: [-0.08, 0, 0.12], chest: [-0.12, 0, 0.26], yaw: -0.15, yawP: -0.18, free: [0.20, 0.10, -0.62], knee: [0.05, 0.30] },
  { name: 'tail', rear: true, p: [0.030, 0.062, 0.752], back: [0.15, 0.42, 0.88], f: [-0.05, -0.85, 0.4], pole: [0.1, 0.1, 0.8], pel: [-0.03, 0.03, 0.17], hip: [0.05, 0, 0.18], chest: [0.04, 0, 0.42], yaw: 0.10, yawP: -0.1, free: [0.06, 0.40, -0.56], knee: [0.05, 0.25] }];
const soft = (x) => { const a = wrap(x); return a * smooth(3.1, 1.8, Math.abs(a)); }; // 扭转量在 ±180° 附近回到 0，绕圈时不跳

export class Motion {
  constructor(rig, opt = {}) {
    this.rig = rig; this.names = rig.names; this.I = Object.fromEntries(rig.names.map((n, i) => [n, i])); this.H = rig.heads; this.P = rig.parents; this.goofy = opt.stance === 'goofy'; const n = rig.names.length, I = this.I, H = this.H;
    this.wq = Array.from({ length: n }, () => [0, 0, 0, 1]); this.wp = Array.from({ length: n }, () => [0, 0, 0]); this.local = Array.from({ length: n }, () => [0, 0, 0, 1]); this.hips = [0, 1, 0]; this.flex = new Float32Array(8); this.board = { q: [0, 0, 0, 1], p: [0, 0, 0], flex: { bend: 0, twist: 0, nose: 0, tail: 0 }, carried: 0 }; this.eye = { p: [0, 1.6, 0], q: [0, 0, 0, 1] };
    this.s = new Springs(C.N); const S = this.s; S.set(C.pel, 3, 4.6, 0.95).set(C.pel + 1, 1, 6.5, 0.9).set(C.pelUp, 3, 3.4, 0.9).set(C.pelYaw, 1, 2.6, 0.85, 0.2).set(C.cheUp, 3, 2.7, 0.78).set(C.cheYaw, 1, 2.1, 0.75, 0.6).set(C.headYaw, 2, 2.6, 0.9, 0.7).set(C.hF, 3, 1.9, 0.62).set(C.hR, 3, 1.75, 0.6).set(C.pF, 6, 2, 0.9).set(C.curlF, 2, 2.5, 1).set(C.kneeF, 2, 2, 0.8).set(C.headRoll, 1, 2.2, 0.9).set(C.shrug, 1, 2, 0.8);
    /* 骨骼尺寸与绑定方向 */
    const d = (a, b) => sub(H[I[b]], H[I[a]]); this.L = {};
    for (const s of 'LR') {
      const t = d('thigh' + s, 'shin' + s), sh = d('shin' + s, 'foot' + s), u = d('upperarm' + s, 'forearm' + s), f = d('forearm' + s, 'hand' + s), hx = norm(perp([1, 0, 0], norm(t))), ha = norm(cross(u, f)), mid = d('hand' + s, 'middle1' + s), sd = d('pinky1' + s, 'index1' + s); let pn = norm(cross(mid, sd)); if (dot(pn, [s === 'L' ? 1 : -1, 0.6, 0]) < 0) pn = mul(pn, -1);
      const hinge = (dir, ax) => qbasis(norm(dir), ax, cross(norm(dir), ax));
      this.L[s] = { t, sh, u, f, l1: len(t), l2: len(sh), a1: len(u), a2: len(f), qT: qconj(hinge(t, hx)), qS: qconj(hinge(sh, norm(perp(hx, norm(sh))))), qU: qconj(hinge(u, ha)), qF: qconj(hinge(f, ha)), pn, fd: norm(perp(mid, pn)), mid, qH: qconj(qbasis(norm(cross(pn, norm(perp(mid, pn)))), pn, norm(perp(mid, pn)))) };
      const g = this.L[s]; g.palm = mad(mul(mid, 0.92), pn, -0.030); g.fing = {}; for (const f_ of ['thumb', 'index', 'middle', 'ring', 'pinky']) { const a = norm(d(f_ + '1' + s, f_ + '3' + s)); g.fing[f_] = norm(cross(a, mul(pn, -1))); } g.thumb = [0.37, s === 'L' ? 0.76 : -0.76, s === 'L' ? 0.53 : -0.53]; // 蜷指轴；拇指放松时朝食指中节收，抓东西时朝掌心扣
    }
    /* 固定器在板上的位置 */
    const st = rig.stance, FR = rig.footR, m = [[FR[0][0], FR[1][0], FR[2][0]], [FR[0][1], FR[1][1], FR[2][1]], [FR[0][2], FR[1][2], FR[2][2]]]; this.qFoot = qbasis(...m); const mir = ([x, y, z, w]) => [x, -y, -z, w]; this.qFootR = mir(this.qFoot);
    const place = (deg, z) => { const a = deg * DEG, t = [Math.cos(a), 0, -Math.sin(a)]; return { q: qbasis(cross([0, 1, 0], t), [0, 1, 0], t), o: [-t[0] * st.shift, st.top + st.plate, z - t[2] * st.shift] }; };
    const F = place(st.front, -st.half), R = place(st.rear, st.half); this.anchor = { L: { q: qmul(F.q, qconj(this.qFoot)), o: F.o, z: -st.half }, R: { q: qmul(R.q, qconj(this.qFootR)), o: R.o, z: st.half } }; this.footO = { L: rig.footO, R: [-rig.footO[0], rig.footO[1], rig.footO[2]] };
    this.rag = new Ragdoll(this); this.skirt = new Skirt(rig); this.reset();
  }
  reset() {
    this.t = 0; this.s.init = false; this.edge = 0; this.sw = 1; this.w = { crash: 0, grab: 0, plantF: 0, plantR: 0, tuck: 0, air: 0, skate: 0, hike: 0, lift: 0, idle: 0, finish: 0, getup: 0, brake: 0, attF: 1, attR: 1, carry: 0, touch: 0, strap: 0, sink: 0, rise: 0, shake: 0 }; this.grabId = 0; this.lastPos = null; this.vel = [0, 0, 0]; this.acc = [0, 0, 0]; this.fid = null; this.chop = 0; this.vac = 0; this.tired = 0; this.ant = 0; this.land = 0; this.shake = 0; this.wasAir = false; this.fx = { bend: 0, bv: 0, twist: 0, tv: 0, nose: 0, nv: 0, tail: 0, lv: 0 }; this.pose = null; this.still = 0; this.step = { L: null, R: null }; this.gait = 0; this.hem = null; this.eyeS = null; this.flail = 0; this.lcom = null; this.ld = null; this.lcT = 0; this.er = 0; this.eth = null; this.shd = 0; this.hikeT = 0; this.dip = 0; this.dipV = 0; this.blend = 1; this.bT = 1; this.off = null; this.out0 = null; this.cap = false; this.rt = {}; this.dtF = 0.016; this.lastMode = null; this.rag.on = false; this.skirt.reset();
  }
  frame(st) { // 读状态，缺字段给默认值
    const q0 = st.quat && Number.isFinite(st.quat.w + st.quat.x + st.quat.y + st.quat.z) ? qnorm([st.quat.x, st.quat.y, st.quat.z, st.quat.w]) : [0, 0, 0, 1], a = st.air || {}, g = st.contact || {}, up0 = qrot(q0, [0, 1, 0]), pos = V3(st.pos, [0, 0, 0]);
    const r = { mode: st.mode || 'ride', pos, q: q0, vel: V3(st.vel, [0, 0, 0]), om: V3(st.angVel, [0, 0, 0]), edge: clamp(num(st.edge), -1.35, 1.35), slip: num(st.slip), carve: clamp(num(st.carve), 0, 1), sw: !!st.switchStance, com: V3(st.com, add(pos, mul(up0, 0.9))), cmp: clamp(num(st.compress, 0.2), 0, 1), g: clamp(num(st.gForce, 1), 0, 6), air: !!a.on || st.mode === 'air', airT: num(a.time), airH: num(a.height), grab: [1, 2, 3, 4, 5].includes(a.grab) ? a.grab : 0, tuck: clamp(num(a.tuck, 0.35), 0, 1), landIn: a.landing ? num(a.landing.in, 9) : 9, nose: clamp(num(g.nose), 0, 1), tail: clamp(num(g.tail), 0, 1), nf: num(g.normalForce, 785), pen: clamp(num(st.penetration), 0, 1), speed: num(st.speed, len(V3(st.vel, [0, 0, 0]))), charge: clamp(num(st.charge), 0, 1), wsp: clamp(num(st.windup?.spin), -1, 1), wfl: clamp(num(st.windup?.flip), -1, 1), risk: clamp(num(st.catchRisk), 0, 1), bal: clamp(num(st.balance, 1), 0, 1), hand: !!st.hand, brake: clamp(num(st.brake), 0, 1), look: st.look && Number.isFinite(st.look.yaw) ? [st.look.yaw, num(st.look.pitch)] : null, crash: st.crash, up: clamp(num(st.up), 0, 1), n: V3(st.normal, null), heading: num(st.heading, NaN), skate: st.skate, hike: st.hike, lift: st.lift };
    if (r.speed === 0) r.speed = len(r.vel); return r;
  }
  mirror(st) { // 整个世界沿 x 镜像
    const v = (o) => (o ? { ...o, x: -o.x } : o), q = st.quat; return { ...st, pos: v(st.pos), vel: v(st.vel), com: v(st.com), quat: q && { x: q.x, y: -q.y, z: -q.z, w: q.w }, angVel: st.angVel && { x: st.angVel.x, y: -st.angVel.y, z: -st.angVel.z }, edge: -num(st.edge), slip: -num(st.slip), look: st.look && { yaw: -st.look.yaw, pitch: st.look.pitch }, normal: v(st.normal), heading: -num(st.heading), windup: st.windup && { spin: -num(st.windup.spin), flip: st.windup.flip }, crash: st.crash && { ...st.crash, dir: st.crash.dir && typeof st.crash.dir === 'object' ? v(st.crash.dir) : st.crash.dir, side: -num(st.crash.side, 1) } };
  }
  ground(x, z) { // 相对 pos 的雪面高度
    const T = this.env?.terrain, S = this.S; if (T?.height) { const h = T.height((this.goofy ? -1 : 1) * (S.pos[0] + x), S.pos[2] + z); if (Number.isFinite(h)) return h - S.pos[1]; } const n = this.nrm; return -(n[0] * x + n[2] * z) / Math.max(0.25, n[1]);
  }

  update(dt, state, env = {}) {
    dt = clamp(num(dt), 0, 0.1); this.env = env; const S = this.S = this.frame(this.goofy ? this.mirror(state) : state); if (dt === 0 && this.pose) return this; const n = Math.max(1, Math.ceil(dt / (1 / 50))); this.newF = true; this.lcT = dt; this.rag.hits.length = 0; this.dtF = Math.max(dt, 1e-3);
    const turn = this.lastQ ? angleOf(qmul(qconj(this.lastQ), S.q)) : 0; this.lastQ = S.q; if (this.lastPos && (len(sub(S.pos, this.lastPos)) > Math.max(1.5, S.speed * dt * 3 + 1) || (turn > 1.2 && dt < 0.06 && S.mode !== 'crash'))) { const t = this.t; this.reset(); this.t = t; this.S = S; } // 传送 / 倒带
    if (this.S.mode === 'crash' && this.lastMode !== 'crash' && this.pose) { this.rag.start(this, this.S); this.blend = 0; this.bT = 0.28; this.cap = true; } else if (this.lastMode === 'crash' && this.S.mode !== 'crash') { this.blend = 0; this.bT = 0.5; this.cap = true; this.rag.on = false; }
    for (let i = 0; i < n; i++) this._target(dt / n); this._solve(dt); this._contacts(dt); this.lastPos = S.pos; this.lastMode = S.mode; return this;
  }

  /* 身体着雪：hits 是这一帧新发生的撞击，touch 是正压着雪的部位。摔倒时来自布娃娃，滑行、起身时来自撑雪的手 */
  _contacts(dt) {
    const S = this.S, T = this.touches ||= []; T.length = 0; if (this.rag.on) { for (const k in this.rag.touch) T.push(this.rag.touch[k]); this.handDown = null; return; }
    const w = this.plantW * this.touch; if (!(w > 0.8)) { this.handDown = null; return; } const p = this.wp[this.I.handR], gx = p[0], gz = p[2], g = this.ground(gx, gz); if (p[1] - g > 0.16) { this.handDown = null; return; }
    const mir = this.goofy ? -1 : 1, x = (S.pos[0] + gx) * mir, z = S.pos[2] + gz, h = this.handDown, c = { part: 'hand', side: this.goofy ? 'L' : 'R', r: 0.05, x, y: S.pos[1] + g, z, vx: h ? (x - h.x) / dt : S.vel[0] * mir, vy: 0, vz: h ? (z - h.z) / dt : S.vel[2] }; if (!h) this.rag.hits.push({ ...c, speed: 1.2, impulse: 5, t: 0 }); this.handDown = c; T.push(c);
  }

  _w(k, target, dt, rate = 5) { const w = this.w, d = target - w[k], m = rate * dt; w[k] += clamp(d, -m, m); const x = clamp(w[k], 0, 1); return x * x * (3 - 2 * x); } // 匀速推进、S 形输出：到点后正好是 0 或 1

  _target(dt) {
    const S = this.S, W = this.w, s = this.s; this.t += dt; const t = this.t, first = !s.init;
    /* 平滑的参考系 */
    this.edge += (S.edge - this.edge) * (1 - Math.exp(-dt * (S.air ? 9 : 28))); if (first) this.edge = S.edge; const th = this.edge, up = qrot(S.q, [0, 1, 0]), rt = qrot(S.q, [1, 0, 0]), bk = qrot(S.q, [0, 0, 1]), n = sub(mul(up, Math.cos(th)), mul(rt, Math.sin(th))), r = cross(n, bk), Fq = this.Fq = qbasis(r, n, bk), iF = qconj(Fq), loc = (v) => qrot(iF, v); this.nrm = S.n || n;
    this.sw += clamp((S.sw ? -1 : 1) - this.sw, -dt * 3.2, dt * 3.2); const sw = Math.sin(this.sw * Math.PI / 2);
    const vl = V3({ x: S.vel[0], y: S.vel[1], z: S.vel[2] }, [0, 0, 0]), a0 = first ? [0, 0, 0] : mul(sub(vl, this.vel), 1 / dt); this.vel = vl; const ka = 1 - Math.exp(-dt * 14); this.acc = mix(this.acc, len(a0) > 90 ? mul(norm(a0), 90) : a0, ka); const ac = loc(this.acc), wup = loc([0, 1, 0]), v = loc(vl), om = loc(S.om);
    const mode = S.mode, foot = mode === 'hike' ? 0 : 1, strap = S.hike ? clamp(num(S.hike.strap), 0, 1) : 0; this.still = S.speed < 0.35 && !S.air && ['ride', 'ready', 'finish', 'hike'].includes(mode) ? this.still + dt : 0;
    const wA = this._w('air', S.air ? 1 : 0, dt, 5), wC = this._w('crash', mode === 'crash' ? 1 : 0, dt, mode === 'crash' ? 9 : 2.6), wG = this._w('getup', mode === 'getup' ? 1 : 0, dt, 5), wS = this._w('skate', mode === 'skate' ? 1 : 0, dt, 4), wH = this._w('hike', mode === 'hike' ? 1 : 0, dt, 2.4), wL = this._w('lift', mode === 'lift' ? 1 : 0, dt, 1.6), wI = this._w('idle', this.still > (mode === 'ready' ? 0.1 : 1.6) ? 1 : 0, dt, 1.4), wF = this._w('finish', mode === 'finish' && S.speed < 2.5 ? 1 : 0, dt, 1.6), wB = this._w('brake', S.brake * (S.air ? 0 : 1), dt, 4);
    if (S.grab && (W.grab < 0.05 || S.grab === this.grabId)) this.grabId = S.grab; this.wg = this._w('grab', S.grab && S.grab === this.grabId ? 1 : 0, dt, 4.4); const wGr = this.wg;
    const fast = smooth(9, 17, S.speed), ek = clamp(th / 0.85, -1, 1), toe = smooth(0.02, 0.75, th), heel = smooth(0.02, 0.75, -th), kC = S.cmp, tuckT = smooth(0.42, 0.75, kC) * (1 - toe) * (1 - heel) * smooth(7, 13, S.speed) * (1 - wA) * (1 - S.charge), wT = this._w('tuck', tuckT, dt, 2.6);
    /* 胯跟着质心走，板底位置突变（跳台边沿、落地吸附）由腿吸收；模式切换造成的质心跳变先记进弹簧，再慢慢回去 */
    const wc = S.com, gap = this.lcom && this.ld && !first ? sub(sub(wc, this.lcom), mul(this.ld, this.lcT)) : [0, 0, 0]; if (this.newF) { if (len(gap) > 0.06) { const g_ = loc(gap); for (let k = 0; k < 3; k++) { s.y[C.pel + k] -= g_[k]; } } }
    if (this.newF) { this.ld = this.lcom && len(gap) < 0.06 ? mul(sub(wc, this.lcom), 1 / Math.max(this.lcT, 1e-3)) : null; this.lcom = wc; this.newF = false; }
    const L = loc(sub(S.com, S.pos)), h = clamp(L[1], 0.36, 1.05), Ld = norm(L), T = new Float64Array(C.N); // 目标
    T[C.shrug] = 0; const put = (i, a) => { T[i] = a[0]; T[i + 1] = a[1]; T[i + 2] = a[2]; };

    /* —— 滑行站姿 —— */
    const flat = 1 - toe - heel, low = clamp(1 - (h - 0.5) / 0.45, 0, 1), crouch = Math.max(low, kC * 0.8), sway = (f, p) => Math.sin(t * f + p) * 0.6 + Math.sin(t * f * 1.73 + p * 2.1) * 0.4;
    // 倾身由脚踝、膝、胯逐级折叠：胯比质心线更靠弯内，躯干往回折
    let pel = [L[0] * 0.98 - 0.02 - 0.10 * crouch * (1 - toe) + 0.055 * toe - 0.085 * heel, h - 0.035 - 0.03 * heel + 0.015 * toe, L[2] * 0.95 + 0.015 * sw];
    const inn = norm(mix(Ld, wup, 0.25)), upr = norm(mix(Ld, norm(mix([0, 1, 0], wup, 0.55)), 0.62 + 0.13 * heel)), tilt = 0.10 + 0.42 * crouch + 0.20 * heel - 0.16 * toe, tiltC = 0.20 + 0.62 * crouch + 0.34 * heel - 0.20 * toe + 0.22 * wT + 0.10 * fast;
    // 开肩角：0 = 正对脚尖，90° = 正对行进方向。前刃弯身体合住，后刃弯肩膀打开
    let yP = (0.36 - 0.20 * toe + 0.24 * heel + 0.10 * wT) * sw, yC = (0.72 - 0.34 * toe + 0.40 * heel + 0.18 * wT) * sw;
    const tw = clamp(om[1], -9, 9); yC += clamp(tw * 0.055, -0.42, 0.42) * (1 - wA * 0) ; yC += S.wsp * 0.85 * (0.35 + 0.65 * S.charge); yP += S.wsp * 0.32 * S.charge; // 预转先往反方向拧
    /* 刻滑的节奏：立刃时压低、胯往弯内坐，换刃时腿伸开、身体抬起来，再压下去 */
    this.er += (clamp((th - (this.eth ?? th)) / Math.max(dt, 1e-4), -8, 8) - this.er) * (1 - Math.exp(-dt * 10)); this.eth = th; const act = smooth(4, 9, S.speed) * (1 - wA) * (1 - wC) * (1 - wG) * (1 - wS) * (1 - wH) * (1 - wL) * (1 - 0.8 * wB) * (1 - S.charge), rise = this._w('rise', act * smooth(0.25, 1.3, Math.abs(this.er)) * smooth(0.60, 0.06, Math.abs(th)), dt, 4.5), sink = this._w('sink', act * smooth(0.20, 0.80, Math.abs(th)), dt, 3.6), sT = sink * (th > 0 ? 1 : 0), sH = sink - sT, erc = act * clamp(this.er, -3, 3);
    { const pl = len(pel), dn = 0.155 * sT + 0.160 * sH; pel = mad(pel, pel, -dn / pl); pel[1] += 0.075 * rise; pel[0] += 0.055 * sT - 0.075 * sH; } yC -= 0.055 * erc * sw; yP += (0.10 * sH - 0.06 * sT) * sw; yC += (0.16 * sT - 0.10 * sH) * sw;
    /* 胯倾：从两脚中点量，跟质心线一样斜（再往弯里多坐一两度），不另外往弯里压。板已经按同一个倾角立着，折叠交给踝、膝和上身。腿长（到两脚的距离）不变。冰面上刃要立得比身体高很多，胯跟过去一些 */
    { const k = act * smooth(0.10, 0.30, Math.max(Math.abs(th), Math.abs(L[0]))), fx = 0.10 * Math.sin(th) - 0.045 * Math.cos(th), fy = 0.10 * Math.cos(th) + 0.045 * Math.sin(th), x = pel[0] - fx, y = pel[1] - fy, r = Math.hypot(x, y), a = Math.atan2(x, y), lc = Math.atan2(L[0], L[1]) * 0.95, to = clamp(lc, th - 0.16, th + 0.16); const b = a + (to - a) * k; pel[0] = fx + r * Math.sin(b); pel[1] = fy + r * Math.cos(b); }
    const dir = (y) => [Math.cos(y), 0, -Math.sin(y)], lean = (u, y, a) => norm(mad(mul(u, Math.cos(a)), dir(y), Math.sin(a)));
    const upc = norm(mix(upr, norm(mix([0, 1, 0], wup, 0.7)), 0.55 * sink)); let pUp = lean(norm(mix(inn, upr, 0.45)), yP * 0.5, tilt + 0.16 * sH - 0.05 * sT - 0.08 * rise), cUp = lean(upc, yC * 0.6 * (1 - sT), tiltC + 0.10 * sH - 0.02 * sT - 0.14 * rise - (this.fpv ?? 0) * (0.34 * heel + 0.10 * toe));
    /* 手臂：前手指向行进方向、略低于肩，后手在身后外侧压低，随立刃开合 */
    let lead = [0.23 + 0.05 * toe + 0.02 * heel, -0.30 - 0.05 * crouch + 0.05 * heel, -0.40 - 0.05 * fast], trail = [0.21 - 0.02 * toe + 0.10 * heel, -0.33 - 0.03 * crouch + 0.10 * toe, 0.34 - 0.08 * heel];
    lead = mix(lead, [0.34, -0.30, -0.34], wT); trail = mix(trail, [-0.05, -0.44, 0.24], wT); // 冲刺：前手收在膝前，后手贴在背后
    // 弯内的后手压低贴近雪面，弯外的前手抬起来保持平衡；换刃时两手一起上提、张开
    lead = mix(lead, sT > sH ? [0.24, -0.06, -0.52] : [0.37, -0.15, -0.38], sink * 0.85); trail = mix(trail, sT > sH ? [0.36, -0.44, 0.20] : [0.16, -0.26, 0.50], sink * 0.85); lead = add(lead, [0.02 * erc, 0.13 * rise, -0.05 * rise]); trail = add(trail, [-0.03 * erc, 0.17 * rise, 0.07 * rise]);
    /* 第一人称：平视时前手留在视野下沿，后刃时也看得到；低头看板时把手臂收到身侧，不横在镜头前 */
    this.fpv = (this.fpv ?? 0) + ((this.first ? 1 : 0) - (this.fpv ?? 0)) * (1 - Math.exp(-dt * 6)); this.fpD = (this.fpD ?? 0) + (smooth(-0.40, -0.80, this.lookP ?? 0) - (this.fpD ?? 0)) * (1 - Math.exp(-dt * 5)); if (this.fpv > 0.001) { const w = this.fpv * (1 - S.charge); lead = mix(lead, [0.26 - 0.20 * heel, 0.03 - 0.22 * heel, -0.58 - 0.08 * heel], w * 0.85 * (1 - this.fpD)); lead = mix(lead, [-0.18, -0.40, -0.26], w * this.fpD); trail = mix(trail, [-0.04, -0.40, 0.36], w * this.fpD * 0.8); }
    lead = add(lead, [0, 0.035 * sway(1.3, 0.4), 0.02 * sway(1.7, 2)]); trail = add(trail, [0.02 * sway(1.1, 1.2), 0.045 * sway(1.5, 3), 0]);
    const mir = (a) => [a[0], a[1], -a[2]], k2 = (sw + 1) / 2; let hF = mix(mir(trail), lead, k2), hR = mix(mir(lead), trail, k2);
    /* —— 滑行中的小动作：人站在板上从来不是定住的 —— */
    const lv = (0.4 + 0.6 * smooth(1.5, 5, S.speed)) * (1 - wI) * (1 - wA) * (1 - wC) * (1 - wG) * (1 - wS) * (1 - wH) * (1 - wL) * (1 - wF), steepK = smooth(0.25, 0.75, Math.acos(clamp(this.nrm[1], -1, 1))), fast2 = smooth(5, 18, S.speed); let arm = 0, breath = 0;
    { this.vac += (ac[1] - this.vac) * (1 - Math.exp(-dt * 3)); const jolt = Math.abs(ac[1] - this.vac); this.chop += (clamp(jolt / 14, 0, 1) - this.chop) * (1 - Math.exp(-dt * (jolt / 14 > this.chop ? 12 : 1.6))); // 雪面有多碎
      const eff = smooth(1.2, 2.4, S.g) + 0.5 * Math.abs(ek); this.tired = this.env.fatigue !== undefined ? clamp(num(this.env.fatigue), 0, 1) : clamp(this.tired + dt * (lv > 0.5 ? 0.0035 + 0.012 * eff : -0.03), 0, 1); const cold = clamp(num(this.env.cold, num(this.env.snowfall) * 0.7), 0, 1), td = this.tired; this.cold = cold;
      /* 每隔一两秒换一次重心：前后、左右、拧身、两臂张合。数值由序号散列，回放可重复 */
      const f = this.fid ||= { n: 0, t: 0, a: [0, 0, 0, 0, 0, 0], b: [0, 0, 0, 0, 0, 0] }; f.t -= dt; if (f.t <= 0) { f.n++; const hs = (k) => { const x = Math.sin(f.n * 127.1 + k * 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; }; f.t = 0.75 + 0.75 * (hs(9) + 1); f.b = f.b.map((o, k) => { const v = hs(k); return Math.abs(v - o) < 0.5 ? clamp(-Math.sign(o || 1) * Math.abs(v), -1, 1) : v; }); } const kf = 1 - Math.exp(-dt * 3.4); f.a = f.a.map((x, k) => x + (f.b[k] - x) * kf); const q = f.a, fr = 1.35 * lv * (1 - 0.55 * sink) * (1 - 0.5 * wT) * (1 - S.charge);
      pel = add(pel, mul([0.030 * q[0], -0.028 * (q[4] + 1) * 0.5, 0.042 * q[1]], fr)); cUp = norm(add(cUp, mul([0.060 * q[0] + 0.03 * q[2], 0, 0.070 * q[1] - 0.03 * q[3]], fr))); pUp = norm(add(pUp, mul([-0.030 * q[0], 0, -0.030 * q[1]], fr))); yC += 0.13 * q[2] * fr; yP -= 0.05 * q[2] * fr;
      hF = add(hF, mul([0.05 * q[3], 0.085 * q[4] - 0.05 * q[1], -0.06 * q[5]], fr)); hR = add(hR, mul([0.06 * q[5], -0.075 * q[4] + 0.06 * q[1] + 0.04 * q[2], 0.07 * q[3]], fr));
      /* 越快、越陡：蹲得越低，身体越往板头方向探，两臂张得越开 */
      const lo = lv * (1 - 0.55 * rise) * (1 - 0.6 * sink) * (1 - 0.7 * wT) * (1 - 0.7 * wB); pel[1] -= lo * (0.165 * fast2 + 0.06 * steepK); pel[2] -= lo * sw * (0.030 * fast2 + 0.035 * steepK); pel[0] -= lo * 0.03 * fast2; cUp = norm(add(cUp, [lo * (0.24 * fast2 + 0.08 * steepK), 0, -lo * sw * (0.20 * fast2 + 0.16 * steepK)])); arm = lo * (0.6 * fast2 + 0.4 * steepK); hF = add(hF, [0.03 * arm, 0.05 * arm, -0.05 * arm]); hR = add(hR, [0.02 * arm, 0.08 * arm, 0.06 * arm]);
      /* 碎雪：腿在下面颠，躯干收紧压低，两手跟着小幅点动 */
      const c = this.chop * lv, jt = Math.sin(t * 23) * 0.6 + Math.sin(t * 31 + 1) * 0.4; pel[1] -= 0.045 * c; cUp = norm(add(cUp, [0.07 * c, 0, 0.02 * c * jt])); hF = add(hF, [0, 0.05 * c + 0.025 * c * jt, -0.03 * c]); hR = add(hR, [0, 0.06 * c - 0.025 * c * jt, 0.03 * c]);
      /* 入弯前眼睛和肩先转过去，胯和板后到 */
      let an = 0; if (S.look && S.speed > 2) { const [ly] = S.look, lk = loc([Math.sin(ly), 0, -Math.cos(ly)]); an = clamp(wrap(Math.atan2(-lk[2], lk[0]) - Math.atan2(-v[2], v[0])), -0.9, 0.9); } const da = (an - this.ant) * Math.min(1, dt * 7); this.ant += da; const aw = lv * (1 - wT * 0.6); yC += 0.42 * this.ant * aw; yP += 0.12 * this.ant * aw - clamp(da / Math.max(dt, 1e-3), -1.5, 1.5) * 0.10 * aw; hF = add(hF, [this.ant * -0.10 * aw, 0.05 * Math.abs(this.ant) * aw, 0]);
      /* 喘气；累了手垂下来、腰弯一点，隔一阵甩一下后手；冷的时候缩肩攥拳 */
      const br = Math.sin(t * (1.7 + 1.5 * td + 0.5 * fast2)); breath = lv * (0.10 + 0.32 * td) * br + lv * 0.45 * cold; cUp = norm(add(cUp, [lv * (0.06 * td + 0.016 * (0.5 + td) * br), 0, 0])); hF = add(hF, [0, -0.07 * td * lv, 0.03 * td * lv]); hR = add(hR, [0, -0.06 * td * lv, 0]); pel[1] += 0.02 * td * lv; hF = add(hF, [-0.03 * cold * lv, 0, 0.05 * cold * lv]); hR = add(hR, [-0.03 * cold * lv, 0, -0.05 * cold * lv]);
      const sp = (t * (0.055 + 0.05 * td)) % 1, sk = this._w('shake', sp < 0.055 && lv > 0.9 && sink < 0.15 && this.chop < 0.4 && !S.charge && fast < 0.7 ? 1 : 0, dt, 3); if (sk > 0) hR = add(mix(hR, [0.02, -0.50, 0.40], sk * 0.8), mul([0.05 * Math.sin(t * 27), 0.03 * Math.cos(t * 27), 0], sk)); this.shake = sk; }
    /* 落地：腿先吃掉冲击，躯干随后往前折，两臂被带着往下再张开 */
    if (this.wasAir && !S.air && mode === 'ride') this.land = clamp((this.vyA ?? 0) / 7, 0.25, 1); this.wasAir = S.air; if (S.air) this.vyA = Math.max(0, -dot(vl, this.nrm)) + 1.5; this.land *= Math.exp(-dt * 3.6); this.ldS = (this.ldS ?? 0) + (smooth(0, 0.8, this.land) - (this.ldS ?? 0)) * (1 - Math.exp(-dt * 13)); const ld = this.ldS * (1 - wA) * (1 - wC); if (ld > 0.002) { pel[1] -= 0.10 * ld; pel[0] -= 0.05 * ld; cUp = norm(add(cUp, [0.34 * ld, 0, 0])); pUp = norm(add(pUp, [0.16 * ld, 0, 0])); hF = add(hF, [0.10 * ld, -0.04 * ld, -0.06 * ld]); hR = add(hR, [0.07 * ld, -0.02 * ld, 0.05 * ld]); }
    // 手跟着惯性走：加速度反方向甩、压缩时下沉
    const iner = [clamp(-ac[0] * 0.006, -0.10, 0.10), clamp(-(S.g - 1) * 0.055 * (1 - wA), -0.13, 0.08), clamp(-ac[2] * 0.004, -0.08, 0.08)]; hF = add(hF, iner); hR = add(hR, iner);
    /* 蓄力：重心压低后移，双手向下向后蓄；松开后上摆 */
    const ch = S.charge; hF = mix(hF, [0.12, -0.46, -0.30], ch * 0.7); hR = mix(hR, [0.10, -0.46, 0.34], ch * 0.7); pel[2] += 0.05 * ch * sw; hF = add(hF, [S.wsp * 0.05, 0, S.wsp * 0.26]); hR = add(hR, [S.wsp * 0.10, 0, S.wsp * 0.16]);
    /* 刹车：横板、后坐、双手前伸 */
    const bh = wB * (th <= 0 ? 1 : -0.4); pel[0] -= 0.05 * bh; hF = mix(hF, [0.34, -0.22, -0.34], wB * 0.6); hR = mix(hR, [0.34, -0.22, 0.32], wB * 0.6);
    /* 失衡：两臂不同步地画圈 */
    this.flail += (Math.max(smooth(0.35, 0.9, S.risk), smooth(0.55, 0.12, S.bal), S.hand && !S.air ? 0.5 : 0) - this.flail) * (1 - Math.exp(-dt * 6)); const fl = this.flail * (1 - wC), p1 = t * 13.2, p2 = t * 11.4 + 1.3; hF = add(mix(hF, [0.12, 0.02, -0.46], fl), mul([Math.sin(p1) * 0.16, Math.cos(p1) * 0.22, 0], fl)); hR = add(mix(hR, [0.05, 0.05, 0.46], fl), mul([Math.sin(p2) * 0.18, Math.cos(p2) * 0.22, 0], fl)); cUp = norm(add(cUp, mul([Math.sin(t * 7.1) * 0.10, 0, Math.sin(t * 5.3 + 1) * 0.10], fl)));

    /* —— 空中 —— */
    if (wA > 0) {
      const ext = smooth(0.42, 0.08, S.landIn) * (1 - wGr), tk = Math.max(S.tuck, wGr) * (1 - ext), sp = clamp(Math.abs(om[1]) / 7, 0, 1), fp = clamp(Math.hypot(om[0], om[2]) / 6, 0, 1), up1 = clamp(L[1], 0.4, 0.95), a = [L[0] * 0.9 - 0.03 - 0.07 * tk, lerp(up1 - 0.03, 0.50, tk * 0.75), L[2] * 0.9];
      pel = mix(pel, a, wA); const cu = norm(mix(Ld, wup, 0.18 * (1 - fp))); pUp = norm(mix(pUp, lean(cu, 0.2 * sw, 0.12 + 0.42 * tk), wA)); cUp = norm(mix(cUp, lean(cu, 0.35 * sw, 0.22 + 0.62 * tk + 0.12 * ext), wA));
      yC = lerp(yC, 0.42 * sw + clamp(om[1] * 0.115, -0.75, 0.75), wA); yP = lerp(yP, 0.22 * sw + clamp(om[1] * 0.045, -0.3, 0.3), wA); // 头和肩带着转
      const wide = 1 - 0.55 * sp - 0.35 * fp * tk, q = Math.sign(om[1]) * sp; const oF = [0.16 + 0.14 * sp, -0.08 - 0.20 * tk + 0.05 * Math.sin(t * 4.1), -0.50 * wide], oR = [0.12 + 0.14 * sp, -0.05 - 0.20 * tk + 0.05 * Math.sin(t * 3.6 + 1), 0.50 * wide]; oF[0] += 0.12 * q; oR[0] -= 0.10 * q; const e = ext * 0.7; hF = mix(hF, mix(oF, [0.24, -0.16, -0.50], e), wA); hR = mix(hR, mix(oR, [0.16, -0.14, 0.52], e), wA);
      /* 抓板：每种都有自己的身体形状（见 GRABS）；空着的手甩开平衡 */
      if (wGr > 0) { const G = GRABS[this.grabId - 1], g = wGr, fp = this.first && this.grabId === 1, free = fp ? [0.14, -0.42, -0.24] : [G.free[0], G.free[1] + 0.03 * Math.sin(t * 3.1), G.free[2]]; pel = add(pel, mul(G.pel, g)); if (G.rear) hF = mix(hF, free, g * 0.95); else hR = mix(hR, free, g * 0.95); pUp = norm(add(pUp, mul(G.hip, g))); cUp = norm(add(cUp, mul(G.chest, g))); yC = lerp(yC, G.yaw * sw + (1 - sw) * 0.2, g * 0.8); yP += G.yawP * g; }
    }
    /* —— 起身：先在板的上坡一侧坐稳（脚尖朝山时是跪着），撑一下雪，胯前移到板上，再伸腿站起 —— */
    if (wG > 0) { if (mode === 'getup') { if (this.lastMode !== 'getup') this.sitSide = Math.abs(L[0]) > 0.10 ? Math.sign(L[0]) : wup[0] > 0.12 ? 1 : -1; this.upk = S.up; } else this.upk = 1; /* 已经站起来了，退出时不能再读到 0，否则又蹲回去 */ const u = this.upk, sd = this.sitSide ?? -1, a = smooth(0.18, 0.60, u), b = smooth(0.48, 0.98, u), sit = sd < 0 ? [-0.46, 0.21, 0.02] : [0.34, 0.40, 0.02], sq = [-0.05 + 0.03 * sd, 0.46, 0], st_ = [L[0] - 0.03, clamp(L[1] - 0.03, 0.42, 0.92), L[2]], u2 = norm(mix([0, 1, 0], wup, 0.8));
      const pg = mix(mix(sit, sq, a), st_, b); pel = mix(pel, pg, wG); pUp = norm(mix(pUp, lean(u2, 0.15, lerp(lerp(sd < 0 ? 0.02 : 0.35, 0.62, a), 0.12, b)), wG)); cUp = norm(mix(cUp, lean(u2, 0.25, lerp(lerp(sd < 0 ? 0.38 : 0.70, 1.0, a), 0.16, b)), wG)); yP = lerp(yP, 0.12, wG); yC = lerp(yC, lerp(-0.20, 0.45, b), wG);
      hF = mix(hF, mix(mix([0.42, -0.30, -0.16], [0.50, -0.50, -0.30], a), hF, b), wG); hR = mix(hR, mix([0.05, -0.40, 0.36], hR, b), wG); }

    /* —— 单脚蹬行 —— */
    this.skateP = S.skate ? num(S.skate.phase) : (this.skateP || 0); if (wS > 0) { const ph = this.skateP, push = Math.sin(Math.PI * clamp(ph / 0.45, 0, 1)), glide = smooth(0.45, 0.7, ph) * smooth(1, 0.85, ph); pel = mix(pel, [0.02 + 0.03 * push, 0.86 - 0.06 * push + 0.03 * glide, -0.24 + 0.07 * push], wS); const up2 = norm(mix([0, 1, 0], wup, 0.8)); pUp = norm(mix(pUp, lean(up2, 1.0, 0.16 + 0.10 * push), wS)); cUp = norm(mix(cUp, lean(up2, 1.2, 0.28 + 0.14 * push), wS)); yP = lerp(yP, 0.95, wS); yC = lerp(yC, 1.15 + 0.12 * Math.sin(ph * 6.283), wS); const sg = Math.sin(ph * 2 * Math.PI); hF = mix(hF, [-0.26, -0.30, -0.16 + 0.16 * sg], wS); hR = mix(hR, [0.30, -0.30, -0.16 - 0.16 * sg], wS); }
    /* —— 坐缆车：胯落在座面上。lift.seat 给出座面中心和朝向时对准它，没给就按 pos 估一个 —— */
    this.wL = wL; if (wL > 0) { if (S.lift || !this.seat) { const c = S.lift?.seat, ok = c && Number.isFinite(c.x + c.y + c.z); this.seat = ok ? { p: loc(sub(this.goofy ? [-c.x, c.y, c.z] : [c.x, c.y, c.z], S.pos)), bar: !!c.bar } : { p: [-0.02, 0.40, 0.42], bar: false }; } const c = this.seat.p, br = 0.006 * Math.sin(t * 1.7), sh = Math.sin(t * 0.43) * 0.5 + Math.sin(t * 0.71 + 1) * 0.5; pel = mix(pel, [c[0] + 0.008 * sh, c[1] + 0.115, c[2] + 0.02], wL); const u2 = norm(mix([0, 1, 0], wup, 0.9)), fwdL = smooth(0.35, 0.8, Math.sin(t * 0.27 + 0.6)); pUp = norm(mix(pUp, lean(u2, Math.PI / 2, -0.12 + 0.10 * fwdL), wL)); cUp = norm(mix(cUp, lean(u2, Math.PI / 2, -0.02 + 0.24 * fwdL + br * 2), wL)); yP = lerp(yP, Math.PI / 2, wL); yC = lerp(yC, Math.PI / 2 + 0.16 * Math.sin(t * 0.31), wL); hF = mix(hF, [-0.16, -0.40 + br, -0.33 - 0.03 * fwdL], wL); hR = mix(hR, [0.17, -0.41 + br, -0.31 - 0.03 * fwdL], wL); }
    /* —— 徒步 —— */
    this.strapW = this._w('strap', mode === 'hike' && strap > 0.22 && strap < 0.97 ? 1 : 0, dt, 3.6); this.strapT = strap * 0.9; this._gait(dt, wH, strap, v); if (wH > 0) {
      const sl = this.slope, st_ = this.gait * Math.PI * 2, sp = clamp(S.speed / 1.2, 0, 1), deep = clamp(S.pen, 0, 0.5), bend = strap > 0 ? smooth(0, 0.45, strap) * smooth(1, 0.60, strap) : 0, bob = 0.020 * sp * Math.cos(st_ * 2), y0 = this.plantY ?? 0;
      pel = mix(pel, [0.030 * sp * Math.sin(st_), y0 + 0.925 - 0.05 * sp - 0.10 * smooth(0.25, 0.9, sl) + bob - 0.44 * bend, 0.02 + 0.05 * sl], wH); const f = 0.07 + 0.09 * sp + 0.55 * clamp(sl, 0, 1.1) + 0.95 * bend; pUp = norm(mix(pUp, lean(wup, Math.PI / 2, f * 0.6), wH)); cUp = norm(mix(cUp, norm(add(lean(wup, Math.PI / 2, f + 0.05), [-0.03 * sp * Math.sin(st_), 0, 0])), wH));
      yP = lerp(yP, Math.PI / 2 + 0.10 * sp * Math.sin(st_), wH); yC = lerp(yC, Math.PI / 2 - 0.13 * sp * Math.sin(st_), wH); hF = mix(hF, [-0.25, -0.46 + 0.04 * sp, -0.06 - 0.20 * sp * Math.sin(st_)], wH); hR = mix(hR, [0.27, -0.45, -0.04], wH);
      if (this.fpv > 0.001) hF = mix(hF, [-0.20, -0.11, -0.44 - 0.10 * sp * Math.sin(st_)], wH * this.fpv * (1 - this.fpD) * sp * (0.35 + 0.65 * smooth(-0.3, 0.5, Math.sin(t * 0.55)))); // 走路时手摆进视野下沿
      const steep = smooth(0.62, 1.0, sl); if (steep > 0) hF = mix(hF, [-0.18, -0.30, -0.42], steep * wH);
    }
    T[C.shrug] = breath;
    /* —— 待机与庆祝 —— */
    let idl = null; const wi = Math.max(wI, 0) * (1 - wA) * (1 - wC) * (1 - wG) * (1 - wL); this.headAdd = [wL * (0.75 * Math.sin(t * 0.37 + 0.5) + 0.35 * Math.sin(t * 0.83 + 2)), wL * (-0.10 - 0.42 * smooth(0.55, 0.9, Math.sin(t * 0.21 + 2.2)))]; this.goggle = 0; this.idleH = null;
    if (wi > 0.001 || wF > 0.001) { idl = idlePose(this.still, t, mode); const k = wi * (1 - wF * idl.cheer), up3 = norm(mix([0, 1, 0], wup, 0.75)); if (mode !== 'hike') { pel = mix(pel, add([L[0] * 0.9 - 0.03, Math.min(h - 0.03, 0.90) + idl.pel[1], L[2]], [idl.pel[0], 0, idl.pel[2]]), k); pUp = norm(mix(pUp, lean(up3, 0.3, 0.08 + idl.bend * 0.5), k)); cUp = norm(mix(cUp, lean(up3, 0.45 * sw, 0.10 + idl.bend + idl.breath * 0.02), k)); yC = lerp(yC, 0.55 * sw + idl.yaw, k); yP = lerp(yP, 0.28 * sw + idl.yaw * 0.35, k); } hF = mix(hF, idl.hF, k * (mode === 'hike' ? 0.6 : 1)); if (mode !== 'hike') hR = mix(hR, idl.hR, k); if (this.fpv > 0.001 && mode !== 'hike') { const q = this.fpv * this.fpD * k; hF = mix(hF, [-0.22, -0.46, -0.20], q); hR = mix(hR, [-0.06, -0.46, 0.34], q); } this.headAdd = [this.headAdd[0] + idl.look[0] * k, this.headAdd[1] + idl.look[1] * k]; this.goggle = idl.goggle * k; T[C.shrug] = lerp(breath, idl.breath * 0.5 + idl.shrug, k);
      if (wF > 0) { const c = wF; hF = mix(hF, idl.cF, c); hR = mix(hR, idl.cR, c); cUp = norm(mix(cUp, lean(up3, 0.7, -0.06 + 0.04 * Math.sin(t * 5)), c * 0.8)); yC = lerp(yC, 0.7, c * 0.7); } }
    /* —— 陡坡、大倾角：弯内的手靠近雪面 —— */
    const slope = Math.acos(clamp(this.nrm[1], -1, 1)), want = S.air || mode === 'crash' || mode === 'lift' || mode === 'hike' || mode === 'skate' ? 0 : Math.max(S.hand ? 1 : 0, smooth(0.62, 0.88, Math.abs(th)) * act, mode === 'getup' ? smooth(0, 0.08, S.up) * smooth(0.80, 0.62, S.up) : 0), near = smooth(0.62, 0.85, slope) * (1 - wA) * (1 - wC) * (wI < 0.5 ? 1 : 0.3), uphill = wup[0] > 0 ? 1 : -1; // wup[0] > 0：山在脚尖一侧
    const side = th > 0 ? 1 : -1; if (near > 0 && !S.air) { const o = mul([uphill * 0.42, -0.42 + 0.1 * (1 - near), 0], 1); hF = mix(hF, add(hF, [uphill * 0.10, -0.06, 0]), near); hR = mix(hR, [o[0], o[1] - 0.05, 0.22], near * 0.75); }
    this.plantW = this._w('plantR', want, dt, want < W.plantR ? 2.8 : 3.4); this.touch = this._w('touch', S.hand || mode === 'getup' ? 1 : smooth(0.98, 1.12, Math.abs(th)), dt, 2.8); this.plantSide = this.plantW < 0.02 || !this.plantSide ? (mode === 'getup' ? this.sitSide ?? -1 : side) : this.plantSide; if (this.plantW > 0) { const w = this.plantW; hF = mix(hF, [0.30 * -this.plantSide * 0 + 0.10, 0.02, -0.42], w * 0.35); }

    /* 摔倒：布娃娃接管 */
    this.wC = wC; if (this.rag.on) this.rag.step(dt, S, this);

    /* —— 视线 —— */
    let g; if (S.look) { const [y, p] = S.look; g = [Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)]; } else { const f = S.speed > 0.8 ? norm(vl) : qrot(S.q, [0, 0, -sw || -1]); g = norm(add(add(f, mul(r, Math.sin(th) * 0.55 * S.carve)), mul([0, 1, 0], -0.05))); }
    if (wA > 0) { const spot = smooth(0.85, 0.40, S.landIn) * wA, q = S.landIn < 5 ? norm(add(mul(vl, Math.max(0.25, S.landIn)), [0, -1.4, 0])) : g; if (spot > 0) g = norm(mix(g, q, spot * 0.85)); } // 落地前盯住落点
    this.gaze = g; const gl = loc(g), gy = Math.atan2(-gl[2], gl[0]), base = yC, hy = base + clamp(wrap(gy - base), -1.38, 1.38); let headYaw = hy + this.headAdd[0]; const hv = Math.hypot(gl[0], gl[2]); let hp = Math.asin(clamp(gl[1], -1, 1)); hp = clamp(hp, -0.85, 0.7) * smooth(0.02, 0.3, hv) + this.headAdd[1];
    if (wA > 0 && Math.abs(om[1]) > 2) headYaw += clamp(om[1] * 0.10, -0.75, 0.75) * wA * smooth(0.25, 0.7, S.landIn); if (wC > 0) { headYaw = lerp(headYaw, yC, wC); hp = lerp(hp, -0.25, wC); }
    if (!first) { const c0 = s.y[C.headYaw]; headYaw = c0 + wrap(headYaw - c0); }
    put(C.pel, sub(pel, L)); put(C.pelUp, pUp); T[C.pelYaw] = yP; put(C.cheUp, cUp); T[C.cheYaw] = yC; T[C.headYaw] = clamp(headYaw, yC - 1.45, yC + 1.45); T[C.headPitch] = hp; T[C.headRoll] = clamp(-th * 0.22, -0.25, 0.25) * (1 - wA); put(C.hF, hF); put(C.hR, hR);
    /* 肘：朝下朝外 */
    put(C.pF, norm([-0.35 - 0.2 * wT, -0.85 + 0.35 * fl, -0.25])); put(C.pR, norm([-0.40, -0.80 + 0.35 * fl, 0.35 + 0.3 * wT]));
    if (wH + wS > 0) { const w = Math.max(wH, wS); put(C.pF, norm(mix([T[C.pF], T[C.pF + 1], T[C.pF + 2]], [-0.45, -0.6, 0.6], w))); put(C.pR, norm(mix([T[C.pR], T[C.pR + 1], T[C.pR + 2]], [0.45, -0.6, 0.6], w))); }
    if (wF > 0) { put(C.pF, norm(mix([T[C.pF], T[C.pF + 1], T[C.pF + 2]], [-0.1, -0.2, -0.9], wF))); put(C.pR, norm(mix([T[C.pR], T[C.pR + 1], T[C.pR + 2]], [0.1, -0.2, 0.9], wF))); }
    const cu = idl ? idl.curl : 0; T[C.curlF] = lerp(0.58 + 0.22 * this.fpv + 0.12 * wT - 0.25 * wA * (1 - wGr) + 0.2 * wB, 0.05 + cu, Math.max(fl, 0)) + cu * wi; T[C.curlR] = lerp(0.62 + 0.10 * wT - 0.25 * wA + 0.1 * wB, 0.05, fl) + cu * wi; if (wF > 0) { T[C.curlF] = lerp(T[C.curlF], 1, wF); T[C.curlR] = lerp(T[C.curlR], 0.95, wF); } if (wH > 0) T[C.curlR] = lerp(T[C.curlR], 0.75, wH);
    /* 膝：前刃时向脚尖和弯内顶，后刃时略外开；吸震时张开 */
    T[C.kneeF] = 0.22 + 0.16 * crouch - 0.12 * toe; T[C.kneeR] = 0.20 + 0.18 * crouch - 0.26 * toe * 0.8;
    if (wGr > 0) { const k = GRABS[this.grabId - 1].knee; T[C.kneeF] += k[0] * wGr; T[C.kneeR] += k[1] * wGr; }
    s.step(T, dt);
    /* 板的受力弯曲 */
    this._flex(dt, S, th, wA, ch); this.dtw = dt;
  }

  _flex(dt, S, th, wA, ch) {
    const f = this.fx, load = clamp(S.nf / 785, 0, 5), sn = Math.abs(Math.sin(th)), R = 8.2 * Math.max(0.42, Math.cos(th)), on = S.air || S.mode === 'crash' ? 0 : 1, tb = on * (Math.min(0.22, sn / R * 1.25 * Math.min(1, load)) + 0.035 * clamp(load - 1, 0, 4) + 0.10 * smooth(0.04, 0.3, S.pen) - 0.012) - (1 - on) * 0.02, tt = on * clamp((th - this.edge0 || 0) / Math.max(dt, 1e-3) * 0.010, -0.05, 0.05), sw = S.sw ? -1 : 1, tn = on * clamp(S.nose - 0.45, 0, 1) * 0.12 + 0.02 * S.pen, tl = on * (clamp(S.tail - 0.45, 0, 1) * 0.12 + 0.55 * ch); this.edge0 = th;
    const go = (k, v, x, fr, z) => { const w = 2 * Math.PI * fr, h = Math.min(dt, 0.012), n = Math.ceil(dt / h); for (let i = 0; i < n; i++) { f[v] += (w * w * (x - f[k]) - 2 * z * w * f[v]) * dt / n; f[k] += f[v] * dt / n; } }; go('bend', 'bv', tb, 9, 0.35); go('twist', 'tv', tt, 7, 0.5); go('nose', 'nv', tn + (sw < 0 ? 0.55 * ch * on : 0), 9, 0.35); go('tail', 'lv', sw < 0 ? on * clamp(S.tail - 0.45, 0, 1) * 0.12 : tl, 9, 0.35);
    const o = this.board.flex; o.bend = clamp(f.bend, -0.12, 0.34); o.twist = clamp(f.twist, -0.09, 0.09); o.nose = clamp(f.nose, -0.3, 0.7); o.tail = clamp(f.tail, -0.3, 0.7);
  }

  /* 徒步步态：两脚轮流落在雪面上，落点锁定在世界里，不打滑 */
  _gait(dt, wH, strap, v) {
    const S = this.S, W = this.w, hike = S.mode === 'hike', free = hike && strap < 0.55; this.slope = 0; const fwd = qrot(this.Fq, [0, 0, -1]), fh = norm([fwd[0], 0, fwd[2]], [0, 0, -1]), sd = cross([0, 1, 0], fh); // sd = 左侧
    if (hike) { const a = this.ground(fh[0] * 0.45, fh[2] * 0.45), b = this.ground(-fh[0] * 0.45, -fh[2] * 0.45); this.slope = Math.atan((a - b) / 0.9); }
    const held = W.carry > 0; this._w('attF', free || held ? 0 : 1, dt, 3.4); this._w('attR', free || held || S.mode === 'skate' || S.mode === 'lift' ? 0 : 1, dt, 3.6); this._w('carry', free && strap < 0.4 && !(this.strapW > 0) ? 1 : 0, dt, free ? 1.7 : 2.6);
    if (hike && strap < 0.05) this.hikeT += dt; else if (!hike) this.hikeT = 0; { const c = S.hike?.carry, want = c ? c === 'shoulder' : this.shOn ? this.slope > 0.20 || this.hikeT > 9 : this.slope > 0.30 || this.hikeT > 9; this.shOn = hike && want && W.carry >= 1; this.shd += clamp((this.shOn ? 1 : 0) - this.shd, -dt * 1.6, dt * 1.1); }
    if (!hike && W.attF >= 1) { this.step.L = this.step.R = null; return; }
    const sp = hike ? Math.max(0, S.speed) : 0, stride = 0.60 * (1 - 0.42 * clamp(this.slope, 0, 1)) * (1 - 0.35 * clamp(S.pen, 0, 0.6)), T = clamp(stride / Math.max(sp, 0.25) * 0.86, 0.34, 0.72), deep = clamp(S.pen, 0, 0.4); this.gait = (this.gait + dt * sp / (2 * stride)) % 1; let py = 0;
    for (const s of 'LR') {
      const k = s === 'L' ? 1 : -1, o = this.step[s], hip = 0.105 + 0.02 * (1 - clamp(sp, 0, 1)), ahead = sp * T * 0.52 + 0.02, tg = add(add(S.pos, mul(sd, k * hip)), mul(fh, ahead + 0.02)), yaw = Math.atan2(fh[0], fh[2]) + k * 0.12;
      if (!o) { const p = this.feet?.[s]?.p; this.step[s] = { p: p ? add(S.pos, p) : tg.slice(), a: null, u: 1, yaw, y0: yaw, w: 0, lift: 0, pitch: 0 }; const n = this.step[s]; n.g = this.ground(n.p[0] - S.pos[0], n.p[2] - S.pos[2]); py += n.g; continue; }
      const other = this.step[s === 'L' ? 'R' : 'L']; if (o.u >= 1) { const e = Math.hypot(tg[0] - o.p[0], tg[2] - o.p[2]), dy = Math.abs(wrap(yaw - o.yaw)); o.w += dt; if ((e > (sp > 0.15 ? stride * 0.62 : 0.10) || dy > 0.5) && (!other || other.u >= 0.92) && o.w > 0.05) { o.a = o.p.slice(); o.u = 0; o.y0 = o.yaw; o.T = T; } }
      if (o.u < 1) { o.u = Math.min(1, o.u + dt / o.T); const u = o.u, e = smooth(0, 1, u); o.p = [lerp(o.a[0], tg[0], e), 0, lerp(o.a[2], tg[2], e)]; o.yaw = o.y0 + wrap(yaw - o.y0) * e; o.lift = Math.sin(Math.PI * Math.pow(u, 0.85)) * (0.09 + 0.7 * deep + 0.05 * clamp(this.slope, 0, 1)); o.pitch = -0.55 * Math.sin(Math.PI * clamp(u * 1.6, 0, 1)) * clamp(sp, 0, 1) + 0.25 * smooth(0.6, 0.85, u) * smooth(1, 0.9, u) * clamp(sp, 0, 1); if (u >= 1) { o.w = 0; o.lift = 0; } } else { o.lift = 0; o.pitch = 0; }
      const gy = this.ground(o.p[0] - S.pos[0], o.p[2] - S.pos[2]); o.g = gy; py += gy + (o.u < 1 ? 0.3 * o.lift : 0);
    }
    this.plantY = lerp(this.plantY ?? 0, clamp(py / 2, -0.6, 0.6), 1 - Math.exp(-dt * 9));
  }

  /* ---------- 求解骨骼 ---------- */
  _solve(dt) {
    const S = this.S, s = this.s, F = this.Fq, I = this.I, W = this.w, y = s.y, wq = this.wq, wp = this.wp, H = this.H, fw = (v) => qrot(F, v), dir = (a) => [Math.cos(a), 0, -Math.sin(a)], face = (up, a) => qface(fw(norm(up)), fw(dir(a)));
    let Qp = face(s.get(C.pelUp), y[C.pelYaw]), Qc = face(s.get(C.cheUp), y[C.cheYaw]), pel = add(sub(S.com, S.pos), fw(s.get(C.pel)));
    const fx = this.board.flex; let bq = S.q, bp = [0, 0, 0]; if (this.wL > 0) { const h = this._hang(pel, Qp); bq = slerp(S.q, h.q, this.wL); bp = mul(h.p, this.wL); } this.board.q = bq; this.board.p = bp;
    /* 脚：锁在固定器上的部分严格由板决定 */
    const att = {}, fr = this.feet = {}; for (const s_ of 'LR') {
      const a = this.anchor[s_], dq = boardDeformQ(a.z, fx), o = add(bp, qrot(bq, add(boardDeform([0, 0, a.z], fx), qrot(dq, [a.o[0], a.o[1], a.o[2] - a.z])))), q = qmul(bq, qmul(dq, a.q)), ank = add(o, qrot(q, sub(H[I['foot' + s_]], this.footO[s_]))); let p = ank, r = q; const w = 1 - ((x) => x * x * (3 - 2 * x))(clamp(W[s_ === 'L' ? 'attF' : 'attR'], 0, 1)); att[s_] = 1 - w;
      if (w > 0) { const f = this._freeFoot(s_); if (f) { const lift = Math.sin(Math.PI * w) * 0.09; p = mad(mix(ank, f.p, w), fw([0, 1, 0]), lift); r = slerp(q, f.q, w); } } fr[s_] = { p, q: r };
    }
    /* 布娃娃混合 */
    const wC = this.rag.on ? 1 : 0; let rg = null; if (wC) { rg = this.rag.pose(this); pel = rg.pel; Qp = rg.Qp; Qc = rg.Qc; }
    /* 惯性化：切换瞬间记下“上一帧 − 新目标”的差，随后平滑衰减到 0，朝向绕固定轴回正，不会翻面 */
    const O0 = this.out0, cap = this.cap && O0; let k = 0; if (this.blend < 1) { this.blend = Math.min(1, this.blend + dt / this.bT); const u = this.blend; k = cap ? 1 : 1 - u * u * u * (u * (6 * u - 15) + 10); } if (cap) this.off = {}; this.cap = false; const off = this.off, inV = (n, v) => { if (cap) off[n] = sub(O0[n], v); return k > 0 && off && off[n] ? mad(v, off[n], k) : v; }, inQ = (n, q) => { if (cap) { let d = qmul(O0[n], qconj(q)); if (d[3] < 0) d = d.map((x) => -x); off[n] = d; } return k > 0 && off && off[n] ? qmul(slerp([0, 0, 0, 1], off[n], k), q) : q; }, nO = {};
    pel = inV('pel', pel); { const rel = qmul(qconj(Qp), Qc); Qp = inQ('Qp', Qp); Qc = qmul(Qp, inQ('Qr', rel)); }
    /* 胯的位置要让两条腿都够得着 */
    const L = this.L, hipOf = (q, p, s_) => add(p, qrot(q, sub(H[I['thigh' + s_]], H[I.hips]))), reachLegs = () => { for (let it = 0; it < 5; it++) for (const s_ of 'LR') { const h = hipOf(Qp, pel, s_), d = sub(h, fr[s_].p), l = len(d), mx = (L[s_].l1 + L[s_].l2) * 0.988, mn = 0.30; if (l > mx) pel = mad(pel, d, (mx - l) / l * 0.8); else if (l < mn) pel = mad(pel, d, (mn - l) / Math.max(l, 1e-3) * 0.8); } }; reachLegs();
    /* 抓板 / 撑雪需要躯干配合 */
    const goals = this._handGoals(fr, Qc, pel, Qp); const lim = (a, b, m) => { const d = qmul(qconj(a), b), an = angleOf(d); return an > m ? slerp(a, b, m / an) : b; }; Qc = lim(Qp, Qc, 1.35);
    const shoulder = (s_, qc, pl, qp) => { const sp = this._spine(qp, qc, pl); return add(sp.p, qrot(qc, sub(H[I['upperarm' + s_]], H[I.chest]))); };
    for (const s_ of 'LR') { const g = goals[s_]; if (!g || !g.w || !g.reach) continue; const mx = (L[s_].a1 + L[s_].a2) * 0.955; const Q0 = Qc, P0 = pel, QP0 = Qp; for (let it = 0; it < 8; it++) { const sh = shoulder(s_, Qc, pel, Qp), d = sub(g.p, sh), l = len(d); if (l <= mx) break; const piv = pel, a = sub(sh, piv), b = add(a, mul(d, (l - mx) / l)), r = qbetween(norm(a), norm(b)); Qc = lim(Qp, qmul(r, Qc), 1.5); const sh2 = shoulder(s_, Qc, pel, Qp), d2 = sub(g.p, sh2), l2 = len(d2); if (l2 > mx) { const r2 = slerp([0, 0, 0, 1], qbetween(norm(sub(sh2, pel)), norm(add(sub(sh2, pel), mul(d2, (l2 - mx) / l2)))), 0.5); Qp = qmul(r2, Qp); Qc = qmul(r2, Qc); pel = mad(pel, norm(d2), Math.min(0.05, (l2 - mx) * 0.45)); reachLegs(); } } { const w = g.w * (g.rw ?? 1); Qc = slerp(Q0, Qc, w); Qp = slerp(QP0, Qp, w); pel = mix(P0, pel, w); } reachLegs(); }
    Qp = this._rate('p', [0, 0, 0, 1], Qp, this.dtF * 26); Qc = this._rate('c', Qp, Qc, this.dtF * 15); reachLegs();
    /* 躯干链 */
    const chain = ['spine1', 'spine2', 'spine3', 'spine4', 'chest']; wp[I.hips] = pel; wq[I.hips] = Qp; let pq = Qp, pp = pel, pb = I.hips; chain.forEach((n, i) => { const b = I[n]; pp = add(pp, qrot(pq, sub(H[b], H[pb]))); pq = slerp(Qp, Qc, [0.12, 0.34, 0.58, 0.8, 1][i]); wp[b] = pp; wq[b] = pq; pb = b; });
    /* 头颈 */
    const Fup = fw([0, 1, 0]), cu = qrot(Qc, [0, 1, 0]); let hy = y[C.headYaw], hp = y[C.headPitch]; const hu = norm(mix(cu, norm(mix([0, 1, 0], Fup, clamp(W.air, 0, 1) * 0.8)), 0.72)), hf0 = fw(dir(hy)), hf = norm(perp(hf0, hu), hf0); let Qh = qface(hu, hf); Qh = qmul(Qh, qmul(qaxis([1, 0, 0], -hp), qaxis([0, 0, 1], y[C.headRoll]))); if (rg) Qh = rg.Qh; Qh = this._rate('hd', Qc, this._limitHead(Qc, inQ('Qh', Qh)), this.dtF * 15);
    for (const [n, k] of [['neck1', 0.26], ['neck2', 0.58], ['head', 1]]) { const b = I[n], p = this.P[b]; wp[b] = add(wp[p], qrot(wq[p], sub(H[b], H[p]))); wq[b] = slerp(Qc, Qh, k); }
    /* 腿 */
    for (const s_ of 'LR') this._leg(s_, fr[s_], y[s_ === 'L' ? C.kneeF : C.kneeR], rg, wC);
    /* 手臂 */
    const cc = add(wp[I.chest], qrot(Qc, sub([0, 1.427, 0.017], H[I.chest])));
    for (const s_ of 'LR') { const i = s_ === 'L' ? C.hF : C.hR, j = s_ === 'L' ? C.pF : C.pR; let tp = add(cc, fw(s.get(i))), pole = fw(s.get(j)), hq = null, hw = 0, curl = y[s_ === 'L' ? C.curlF : C.curlR]; if (rg) { tp = rg['h' + s_]; pole = rg['e' + s_]; curl = 0.25; } tp = inV('h' + s_, tp); pole = inV('e' + s_, norm(pole)); const g = goals[s_]; if (g && g.w > 0) { let gp = g.p; if (g.soft > 0) { const sh = add(wp[I.chest], qrot(Qc, sub(H[I['upperarm' + s_]], H[I.chest]))), d = sub(gp, sh), l = len(d), mx = (L[s_].a1 + L[s_].a2) * 0.90; if (l > mx) gp = mix(gp, mad(sh, d, mx / l), g.soft); } tp = mix(tp, gp, g.w); if (g.pole) pole = mix(pole, g.pole, g.w); hq = g.q; hw = g.w * (g.qw ?? 1); if (g.curl !== undefined) curl = lerp(curl, g.curl, g.w); } this.avoid = g && g.soft !== undefined ? 1 : 1 - hw; this._arm(s_, tp, norm(pole), hq, hw, curl, Qc); }
    for (const s_ of 'LR') { nO['h' + s_] = wp[I['hand' + s_]]; const a = wp[I['upperarm' + s_]], b = sub(wp[I['hand' + s_]], a); nO['e' + s_] = norm(perp(sub(wp[I['forearm' + s_]], a), norm(b))); } nO.pel = wp[I.hips]; nO.Qp = Qp; nO.Qr = qmul(qconj(Qp), Qc); nO.Qh = Qh; this.out0 = nO;
    /* 扛板 */
    this._carry(); this._second(dt, S);
    /* 输出局部旋转 */
    for (let i = 0; i < wq.length; i++) { const p = this.P[i]; this.local[i] = p < 0 ? wq[i] : qnorm(qmul(qconj(wq[p]), wq[i])); } this.hips = wp[I.hips]; this.pose = { Qp, Qc, Qh }; this._drives(Qp, Qc); this._eye(dt, S);
    if (this.goofy) this._unmirror();
  }
  _hang(pel, Qp) { // 缆车上：板挂在前脚上，板头偏向一侧，随座椅轻晃；后脚搭在板上
    const F = this.Fq, t = this.t, H = this.H, I = this.I, a = this.anchor.L, w = 0.05 * Math.sin(t * 1.15) + 0.03 * Math.sin(t * 1.9 + 1), hip = add(pel, qrot(Qp, sub(H[I.thighL], H[I.hips]))), q = qmul(F, qmul(qaxis([0, 1, 0], 0.80 + 0.06 * Math.sin(t * 0.5)), qmul(qaxis([1, 0, 0], -0.10 + w), qaxis([0, 0, 1], -0.16 + 0.04 * Math.sin(t * 0.9))))), ank = add(hip, qrot(F, [-0.02, -0.40 + 0.01 * w, -0.45 - 0.35 * w])), o = add(boardDeform([0, 0, a.z], this.board.flex), [a.o[0], a.o[1], a.o[2] - a.z]), r = qmul(a.q, [0, 0, 0, 1]); return { q, p: sub(ank, qrot(q, add(o, qrot(r, sub(H[I.footL], this.footO.L))))) };
  }
  _spine(Qp, Qc, pel) { const H = this.H, I = this.I, n = [I.hips, I.spine1, I.spine2, I.spine3, I.spine4, I.chest], k = [0, 0.12, 0.34, 0.58, 0.8]; let p = pel; for (let i = 1; i < 6; i++) p = add(p, qrot(i === 1 ? Qp : slerp(Qp, Qc, k[i - 1]), sub(H[n[i]], H[n[i - 1]]))); return { p }; }
  _mulq(a, b) { return qmul(a, b); }
  _limitHead(Qc, Qh) { // 颈部活动范围：转头 ±80°、俯仰 ±50°、侧倾 ±35°
    let d = qmul(qconj(Qc), Qh); if (d[3] < 0) d = d.map((v) => -v); let tw = twistOf(d, [0, 1, 0]); const qt = qaxis([0, 1, 0], tw); const sw = qmul(d, qconj(qt)), a = angleOf(sw); const t2 = clamp(tw, -1.42, 1.42), sw2 = a > 0.85 ? slerp([0, 0, 0, 1], sw, 0.85 / a) : sw; return qmul(Qc, qmul(sw2, qaxis([0, 1, 0], t2)));
  }
  _hinge(dir, ax) { const d = norm(dir), a = norm(perp(ax, d)); return qbasis(d, a, cross(d, a)); }
  _ik(a, t, l1, l2, pole, mn = 0) { // 两骨 IK，返回中间关节
    const d = sub(t, a), D = clamp(len(d), Math.max(Math.abs(l1 - l2) + 0.01, mn * (l1 + l2)), (l1 + l2) * 0.9995), n = norm(d), x = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), p = norm(perp(pole, n), norm(cross(n, [0.3, 1, 0.2]))); return { mid: add(mad(a, n, x), mul(p, h)), end: mad(a, n, D), p };
  }
  _leg(s_, f, open, rg, wC) {
    const I = this.I, H = this.H, L = this.L[s_], k = s_ === 'L' ? 1 : -1, wq = this.wq, wp = this.wp, hip = I.hips, T = I['thigh' + s_], T2 = I['thighTw' + s_], Sh = I['shin' + s_], S2 = I['shinTw' + s_], Ft = I['foot' + s_], To = I['toe' + s_];
    const h = add(wp[hip], qrot(wq[hip], sub(H[T], H[hip]))), toe = qrot(f.q, [0, 0, 1]), out = qrot(f.q, [k, 0, 0]); let pole = norm(add(add(toe, mul(out, open)), mul(qrot(wq[hip], [0, 0, 1]), 0.35))); if (rg) pole = norm(mix(pole, rg['k' + s_], wC * 0.4)); { const nh = norm(sub(f.p, h)), hq = wq[hip], pp = this.rt['k' + s_]; let t = norm(perp(pole, nh), norm(perp(toe, nh))); if (pp) { const a0 = norm(perp(qrot(hq, pp), nh), t), an = Math.atan2(dot(cross(a0, t), nh), dot(a0, t)), mx = this.dtF * 16; if (Math.abs(an) > mx) t = qrot(qaxis(nh, clamp(an, -mx, mx)), a0); } pole = t; this.rt['k' + s_] = qrot(qconj(hq), t); }
    const { mid } = this._ik(h, f.p, L.l1, L.l2, pole), d1 = norm(sub(mid, h)), d2 = norm(sub(f.p, mid)); let ax = cross(d1, d2); const s0 = len(ax), side = cross(pole, mul(sub(f.p, h), -1)); ax = s0 > 0.02 ? mul(ax, 1 / s0) : norm(side); if (dot(ax, qrot(f.q, [1, 0, 0])) < 0 && s0 <= 0.02) ax = mul(ax, -1);
    const qt = qmul(this._hinge(d1, ax), L.qT), qs = qmul(this._hinge(d2, ax), L.qS), bt = norm(L.t), rel = qmul(qconj(wq[hip]), qt), tw = twistOf(rel, bt), bs = norm(L.sh), rf = qmul(qconj(qs), f.q), tf = this._tw('s' + s_, twistOf(rf, bs));
    wp[T] = h; wq[T] = qmul(qt, qaxis(bt, -this._tw('t' + s_, tw) * 0.5)); wq[T2] = qt; wp[T2] = add(h, qrot(wq[T], sub(H[T2], H[T]))); wp[Sh] = mid; wq[Sh] = qs; wq[S2] = qmul(qs, qaxis(bs, tf * 0.55)); wp[S2] = add(mid, qrot(qs, sub(H[S2], H[Sh]))); wp[Ft] = f.p; wq[Ft] = f.q; wp[To] = add(f.p, qrot(f.q, sub(H[To], H[Ft]))); wq[To] = f.q;
    this['kneeA' + s_] = Math.acos(clamp(dot(d1, d2), -1, 1)); this['hipA' + s_] = Math.acos(clamp(dot(d1, qrot(wq[hip], bt)), -1, 1));
  }
  _arm(s_, target, pole, hq, hw, curl, Qc) {
    const I = this.I, H = this.H, L = this.L[s_], k = s_ === 'L' ? 1 : -1, wq = this.wq, wp = this.wp, ch = I.chest, Cl = I['clavicle' + s_], Sc = I['scapula' + s_], U = I['upperarm' + s_], U2 = I['upperarmTw' + s_], Fo = I['forearm' + s_], F2 = I['forearmTw' + s_], Hd = I['hand' + s_];
    /* 肩胛带：手抬高时锁骨上提，伸远时前送 */
    const sh0 = add(wp[ch], qrot(Qc, sub(H[U], H[ch]))), dl = qrot(qconj(Qc), sub(target, sh0)), r = len(dl), e = dl[1] / Math.max(r, 0.1), far = smooth(0.42, 0.62, r), lift = -0.06 + 0.44 * smooth(-0.55, 0.85, e) + 0.12 * this.s.y[C.shrug] - 0.10 * smooth(-0.6, -1, e) * far, pro = clamp(dl[2] / Math.max(r, 0.1), -1, 1) * (0.10 + 0.24 * far); const qC = qmul(Qc, qmul(qaxis([0, 1, 0], -k * pro), qaxis([0, 0, 1], k * lift)));
    wp[Cl] = add(wp[ch], qrot(Qc, sub(H[Cl], H[ch]))); wq[Cl] = qC; wp[Sc] = add(wp[Cl], qrot(qC, sub(H[Sc], H[Cl]))); wq[Sc] = qmul(qC, qaxis([0, 0, 1], k * lift * 0.35)); wp[U] = add(wp[Sc], qrot(wq[Sc], sub(H[U], H[Sc])));
    // 手不穿进躯干
    if (!(hw > 0.5)) { const c = qrot(qconj(Qc), sub(target, wp[ch])), rx = 0.27, rz = 0.24; if (c[1] < 0.22 && c[1] > -0.75) { const q = Math.hypot(c[0] / rx, (c[2] - 0.03) / rz); if (q < 1) { const m = 1 / Math.max(q, 0.25), kk = 1 - hw; const cx = lerp(c[0], c[0] * m, kk), cz = lerp(c[2], (c[2] - 0.03) * m + 0.03, kk); target = add(wp[ch], qrot(Qc, [cx, c[1], cz])); } } }
    /* 折髋时手会低到胯边：再绕开骨盆和外套下摆，往身体外侧推 */
    if (this.avoid > 0 && !this.rag.on) { const hq = wq[I.hips], c = qrot(qconj(hq), sub(target, wp[I.hips])), w = this.avoid * smooth(-0.34, -0.16, c[1]) * smooth(0.50, 0.30, c[1]), x = c[0] + k * 0.06, z = c[2], q = Math.hypot(x / 0.35, z / 0.33); if (w > 0 && q < 1) { const m = (1 - q) * w, n = norm([x + k * 0.10, 0, z + 0.001]); target = add(target, qrot(hq, [n[0] * 0.35 * m, 0, n[2] * 0.33 * m])); } }
    let { mid, end } = this._ik(wp[U], target, L.a1, L.a2, pole, 0.27), d1 = norm(sub(mid, wp[U])), d2 = norm(sub(end, mid)); let ax = cross(d1, d2); const sa = len(ax), nd = norm(sub(end, wp[U])), alt = norm(cross(perp(pole, nd), nd)); const kk = smooth(0.03, 0.2, sa), a1 = sa > 1e-4 ? mul(ax, 1 / sa) : alt; ax = norm(mix(alt, dot(a1, alt) < 0 ? alt : a1, kk));
    let qu = qmul(this._hinge(d1, ax), L.qU), qf = qmul(this._hinge(d2, ax), L.qF); { const m = this.dtF * (this.rag.on ? 26 : 14); qu = this._rate('u' + s_, Qc, qu, m); qf = this._rate('f' + s_, Qc, qf, m); const e1 = norm(qrot(qu, L.u)), e2 = norm(qrot(qf, L.f)), ang = Math.acos(clamp(dot(e1, e2), -1, 1)), mxE = 2.62; if (ang > mxE) { qf = qmul(qaxis(norm(cross(e1, e2), ax), mxE - ang), qf); this.rt['f' + s_] = qmul(qconj(Qc), qf); } mid = add(wp[U], qrot(qu, L.u)); end = add(mid, qrot(qf, L.f)); } const bu = norm(L.u), bf = norm(L.f), rel = qmul(qconj(wq[Sc]), qu), tw = this._tw('a' + s_, twistOf(rel, bu));
    wq[U] = qmul(qu, qaxis(bu, -tw * 0.5)); wq[U2] = qu; wp[U2] = add(wp[U], qrot(wq[U], sub(H[U2], H[U]))); wp[Fo] = mid; wq[Fo] = qf;
    /* 腕：默认顺着小臂，抓握时给定朝向；限制在活动范围内，扭转分给小臂 */
    const rest = qmul(qf, qaxis(L.fing.middle, -0.12)); let qh = hq ? slerp(rest, hq, hw) : rest; let d = qmul(qconj(qf), qh); if (d[3] < 0) d = d.map((v) => -v); const tq = clamp(soft(twistOf(d, bf)), -1.45, 1.45), swq = qmul(d, qconj(qaxis(bf, wrap(twistOf(d, bf))))), an = angleOf(swq), sw2 = an > 1.15 ? slerp([0, 0, 0, 1], swq, 1.15 / an) : swq; qh = this._rate('h' + s_, qf, qmul(qf, qmul(sw2, qaxis(bf, tq))), this.dtF * 11); this['wrist' + s_] = Math.min(an, 1.15);
    { let e = qmul(qconj(qf), qh); if (e[3] < 0) e = e.map((v) => -v); wq[F2] = qmul(qf, qaxis(bf, soft(twistOf(e, bf)) * 0.55)); } wp[F2] = add(mid, qrot(qf, sub(H[F2], H[Fo]))); wp[Hd] = end; wq[Hd] = qh; this['elbowA' + s_] = Math.acos(clamp(dot(norm(sub(mid, wp[U])), norm(sub(end, mid))), -1, 1));
    /* 手指 */
    const c = clamp(curl, 0, 1), hold = hq ? clamp(hw, 0, 1) : 0, tx = norm(mix(L.thumb, L.fing.thumb, hold)), tk = lerp(smooth(0, 0.4, c), 0.2 + 0.8 * c, hold); for (const [n, a, b, g, sp] of [['index', 0.55, 1.25, 0.95, 0.02], ['middle', 0.70, 1.35, 1.0, 0], ['ring', 0.80, 1.40, 1.0, -0.02], ['pinky', 0.85, 1.35, 0.95, -0.05], ['thumb', lerp(0.14, 0.18, hold), lerp(0.28, 0.45, hold), lerp(0.27, 0.55, hold), 0]]) { const x = n === 'thumb' ? tx : L.fing[n]; let p = Hd; [a, b, g].forEach((m, j) => { const id = I[n + (j + 1) + s_]; wp[id] = add(wp[p], qrot(wq[p], sub(H[id], H[p]))); wq[id] = qmul(wq[p], qaxis(x, m * (n === 'thumb' ? tk : -0.12 * (1 - c) + c))); p = id; }); }
  }
  /* 关节转速上限：目标翻面时手臂绕过去，不会一帧甩到另一边 */
  _rate(k, ref, q, m) { const c = qconj(ref), r = qmul(c, q), p = this.rt[k]; let o = r; if (p) { const a = angleOf(qmul(qconj(p), r)); if (a > m) o = slerp(p, r, m / a); } this.rt[k] = o; return qmul(ref, o); }
  _tw(k, x) { const t = soft(x), p = this.rt[k], m = this.dtF * 11, v = p === undefined ? t : p + clamp(t - p, -m, m); this.rt[k] = v; return v; }
  _handGoals(fr, Qc, pel, Qp) { // 手要精确够到的东西：抓板、撑雪、扶雪镜
    const S = this.S, bq = this.board.q, fx = this.board.flex, o = { L: null, R: null }, I = this.I, H = this.H, F = this.Fq, make = (s_, p, back, fing) => { const L = this.L[s_], f = norm(perp(fing, back)), q = qmul(qbasis(norm(cross(back, f)), back, f), L.qH); return { q, p: sub(p, qrot(q, L.palm)) }; };
    const wg = this.wg; if (wg > 0 && this.grabId) { const e = GRABS[this.grabId - 1], s_ = e.rear ? 'R' : 'L', p = qrot(bq, boardDeform(e.p, fx)), g = make(s_, p, norm(qrot(bq, e.back)), qrot(bq, e.f)); o[s_] = { w: wg, reach: true, ...g, curl: 0.72, pole: qrot(F, e.pole), edge: p }; }
    const wp_ = this.plantW; if (wp_ > 0) { const sd = this.plantSide, s_ = sd > 0 ? 'R' : 'R', f = norm(perp(qrot(F, [0, 0, -1]), [0, 1, 0])), sx = qrot(F, [1, 0, 0]), gu = this.w.getup > 0.02, tc = this.touch, rr = gu ? (sd > 0 ? 0.75 : 0.55) : sd > 0 ? 0.62 : 0.60, bp = add(add(mul(pel, 1), mul(sx, sd * rr * 0.6)), mul(f, sd > 0 ? 0.02 : gu ? -0.24 : -0.52)), y = this.ground(bp[0], bp[2]), hit = [bp[0], y + 0.035 + 0.15 * (1 - tc), bp[2]], N = this.nrm, g = make(s_, hit, N, norm(add(mul(f, -0.75), mul(sx, sd * 0.6)))); o[s_] = { w: wp_, reach: tc > 0.01, rw: tc, soft: 1 - tc, ...g, curl: lerp(0.38, 0.12, tc), pole: add(mul(sx, sd * 0.4), mul(f, -1)) }; }
    if (this.goggle > 0) { const q = this.pose?.Qh || Qc, hp = this.wp[I.head], c = add(hp, qrot(q, sub([-0.112, 1.676, 0.135], H[I.head]))), g = make('R', c, norm(qrot(q, [-0.92, 0.1, 0.35])), qrot(q, [0.25, 0.75, 0.55])); if (!o.R || o.R.w < this.goggle) o.R = { w: this.goggle, ...g, curl: 0.35, pole: qrot(Qc, [-0.75, -0.6, 0.2]) }; }
    if (this.wL > 0 && this.seat?.bar) { const c = add(this.S.lift ? qrot(F, this.seat.p) : pel, qrot(F, [0, 0.47, -0.36])); for (const [s_, k] of [['L', -1], ['R', 1]]) { const g = make(s_, add(c, qrot(F, [k * 0.21, 0.02, 0])), qrot(F, [0, 0.85, 0.4]), qrot(F, [0, 0.1, -1])); o[s_] = { w: this.wL * (s_ === 'R' ? smooth(-0.2, 0.3, Math.sin(this.t * 0.19 + 1)) : 1), soft: 1, ...g, curl: 0.72, pole: qrot(F, [k * 0.6, -0.8, 0.3]) }; } }
    if (this.strapW > 0) for (const s_ of 'LR') { // 弯腰扣绑带：一手一只固定器，摸到棘轮后往上拉两下
      const fp = fr[s_], out = s_ === 'L' ? -1 : 1, tt = this.strapT + (s_ === 'L' ? 0 : 0.35), pull = Math.max(0, Math.sin(tt * 15)) * 0.045, c = add(fp.p, qrot(fp.q, [out * 0.055, 0.02 + pull, 0.075])), g = make(s_, c, norm(qrot(fp.q, [out * 0.55, 0.65, 0.45])), qrot(fp.q, [-out * 0.45, -0.55, 0.1])); o[s_] = { w: this.strapW, reach: true, ...g, curl: 0.55 + 5 * pull, pole: qrot(Qc, [out * 0.8, -0.2, -0.4]) }; }
    if (this.w.carry > 0) { const cw = ((x) => x * x * (3 - 2 * x))(clamp(this.w.carry, 0, 1)), h = this._carryPose(Qc, pel, Qp); const g = make('R', h.grip, h.back, h.fing); o.R = { w: cw, ...g, curl: 0.62, pole: qrot(Qc, [-0.7, -0.4, -0.7]) }; }
    return o;
  }
  _carryArm(Qc, pel, Qp) { // 夹在右臂下：板身沿前进方向，板底朝外，手扣住下沿
    const q = slerp(Qp, Qc, 0.4), u = norm(mix(qrot(q, [0, 1, 0]), [0, 1, 0], 0.5)), f0 = norm(perp(qrot(q, [0, 0, 1]), u)), sw = 0.03 * Math.sin(this.gait * 6.283) * clamp(this.S.speed, 0, 1), f = norm(mad(f0, u, 0.24 + sw)), l = cross(u, f0), r = mul(l, -1), up = norm(cross(r, f)); // r 指向右侧外
    // 板坐标：+y（板面）朝身体，-z（板头）朝前，x 竖直
    const Y = mul(r, -1), Z = mul(f, -1), X = cross(Y, Z), c = add(add(pel, mul(r, 0.33)), add(mul(u, 0.20), mul(f, 0.10))), qb = qbasis(X, Y, Z), low = dot(X, u) < 0 ? 1 : -1; const grip = add(c, qrot(qb, [low * (HW + 0.012), 0.004, 0.02])); return { q: qb, p: c, grip, back: norm(add(mul(up, -0.75), mul(r, 0.65))), fing: norm(add(mul(r, -0.7), mul(up, -0.35))) };
  }
  _carryShoulder(Qc, pel, Qp) { // 扛在右肩上：侧刃压肩，板底贴着头盔一侧，前低后高，右手从下面托住前半截
    const H = this.H, I = this.I, S = this.S, sp = clamp(S.speed, 0, 1), ph = this.gait * 6.283, u = norm(mix(qrot(Qc, [0, 1, 0]), [0, 1, 0], 0.55)), f0 = norm(perp(qrot(Qc, [0, 0, 1]), u)), r = cross(f0, u), sh = add(this._spine(Qp, Qc, pel).p, qrot(Qc, sub(H[I.upperarmR], H[I.chest]))), f = norm(add(mad(f0, u, 0.10 + 0.025 * sp * Math.sin(ph * 2)), mul(r, 0.10))), out = norm(perp(add(mul(r, 0.90), mul(u, 0.42)), f));
    // 板坐标：+y（固定器）朝外上，-z（板头）朝前
    const Y = out, Z = mul(f, -1), Xb = cross(Y, Z), low = dot(Xb, u) < 0 ? 1 : -1, c = add(sh, add(mul(u, 0.075), add(mul(r, 0.045), add(mul(Xb, -low * (HW - 0.004)), mul(f, -0.10 + 0.008 * sp * Math.sin(ph)))))), qb = qbasis(Xb, Y, Z), grip = add(c, qrot(qb, [low * (HW + 0.004), 0.004, -0.40])); return { q: qb, p: c, grip, back: norm(add(mul(u, -0.70), mul(r, 0.70))), fing: norm(add(mul(r, -0.55), mul(f, 0.45))) };
  }
  _carryPose(Qc, pel, Qp) { const w = ((x) => x * x * (3 - 2 * x))(clamp(this.shd, 0, 1)), a = w < 1 ? this._carryArm(Qc, pel, Qp) : null, b = w > 0 ? this._carryShoulder(Qc, pel, Qp) : null; if (!a) return b; if (!b) return a; const m = (k) => mix(a[k], b[k], w), arc = Math.sin(Math.PI * w) * 0.16, o = mul(qrot(Qc, [-1, 0, 0.6]), arc); return { q: slerp(a.q, b.q, w), p: add(m('p'), o), grip: add(m('grip'), o), back: norm(m('back')), fing: norm(m('fing')) }; }
  _carry() { // 板从雪面到腋下的过渡
    const w = ((x) => x * x * (3 - 2 * x))(clamp(this.w.carry, 0, 1)); this.board.carried = w; if (w <= 0) return; const { Qp, Qc } = { Qp: this.wq[this.I.hips], Qc: this.wq[this.I.chest] }, h = this._carryPose(Qc, this.wp[this.I.hips], Qp), arc = Math.sin(Math.PI * w) * 0.12; this.board.p = mad(mix(this.board.p, h.p, w), qrot(Qp, [-1, 0, 0]), arc); this.board.q = slerp(this.S.q, h.q, w);
  }
  _freeFoot(s_) {
    const F = this.Fq, I = this.I, H = this.H, S = this.S, fo = this.footO[s_], qf = s_ === 'L' ? this.qFoot : this.qFootR, sole = 0.0285; if (['hike', 'lift', 'skate'].includes(S.mode)) this.freeKind = S.mode; const fk = this.freeKind; if (fk === 'hike') { const o = this.step[s_]; if (!o) return null; const n = this._nAt(o.p[0] - S.pos[0], o.p[2] - S.pos[2]), f = [Math.sin(o.yaw), 0, Math.cos(o.yaw)], up = norm(mix([0, 1, 0], n, 0.75)); let q = qface(up, f); q = qmul(q, qaxis([1, 0, 0], -(o.pitch || 0))); q = qmul(q, qconj(qf)); const base = [o.p[0] - S.pos[0], o.g + sole + (o.lift || 0) - 0.55 * Math.min(0.12, S.pen), o.p[2] - S.pos[2]]; return { q, p: add(base, qrot(q, sub(H[I['foot' + s_]], fo))) }; }
    if (fk === 'lift') { const q = qmul(F, qmul(qaxis([0, 1, 0], Math.PI - 0.12), qconj(qf))), B = this.board, p = add(B.p, qrot(B.q, boardDeform([0.0, 0.045, 0.12], B.flex))); return { q, p: add(p, qrot(q, sub(H[I['foot' + s_]], fo))) }; }
    const ph = this.skateP || 0, d = 0.45, u = ph < d ? ph / d : (ph - d) / (1 - d), st = ph < d, z = st ? lerp(-0.10, 0.44, u) : lerp(0.44, -0.10, smooth(0, 1, u)), y = st ? 0 : 0.10 * Math.sin(Math.PI * Math.pow(u, 0.8)), pit = st ? 0.55 * smooth(0.62, 1, u) : 0.55 * smooth(0.45, 0, u) - 0.15 * Math.sin(Math.PI * u), loc = qrot(F, [0.265, 0, z]), gy = this.ground(loc[0], loc[2]), q = qmul(F, qmul(qaxis([0, 1, 0], Math.PI - 0.12), qmul(qaxis([1, 0, 0], pit), qconj(qf)))), up = qrot(F, [0, 1, 0]); return { q, p: add([loc[0], gy + sole, loc[2]], add(mul(up, y + 0.10 * Math.sin(Math.max(0, pit))), qrot(q, sub(H[I['foot' + s_]], fo)))) };
  }
  _nAt(x, z) { const e = 0.12, a = this.ground(x + e, z) - this.ground(x - e, z), b = this.ground(x, z + e) - this.ground(x, z - e); return norm([-a / (2 * e), 1, -b / (2 * e)]); }

  /* 下摆的小布料，加上挂在胸口后面的帽子（小摆，受加速度和风影响） */
  _second(dt, S) {
    const I = this.I, H = this.H, wq = this.wq, wp = this.wp, w = this.env?.wind, wind = w ? [num(w.x) * (this.goofy ? -1 : 1), num(w.y), num(w.z)] : [0, 0, 0], rel = sub(wind, S.vel), sp = len(rel); this.skirt.step(dt, wq, wp, S.pos, S.vel, wind, this.rag.on || S.mode === 'getup' ? (x, z) => this.ground(x, z) : null);
    for (let i = 0; i < 8; i++) { const b = I['hem' + i], q = wq[I.hips]; wq[b] = q; wp[b] = add(wp[I.hips], qrot(q, sub(H[b], H[I.hips]))); }
    if (!this.hem || !(dt > 0)) this.hem = { d: [0, 0, 0], v: [0, 0, 0] }; const o = this.hem, n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n, b = I.hoodA, p = this.P[b], q = wq[p], r = norm(qrot(q, [0, -0.75, -0.6])), out = qrot(q, [0, 0.4, -1]), tb = Math.sin(this.t * 17 + 15.2) * 0.5 + Math.sin(this.t * 29 + 32.8) * 0.5, tg = add(add(mul(len(this.acc) > 22 ? mul(norm(this.acc), 22) : this.acc, -0.007), mul(rel, 0.0042 * Math.min(1, sp / 12))), add(perp([0, -0.04, 0], r), mul(out, tb * Math.min(0.09, sp * 0.0042))));
    for (let j = 0; j < n; j++) { o.v = add(o.v, mul(sub(mul(sub(tg, o.d), 441), mul(o.v, 13.4)), h)); o.d = mad(o.d, o.v, h); } let d = perp(o.d, r); const k = dot(d, out); if (k < -0.10) d = mad(d, out, -0.10 - k); const l = len(d); if (l > 0.55) d = mul(d, 0.55 / l);
    wq[b] = qmul(qbetween(r, norm(add(r, d))), q); wp[b] = add(wp[p], qrot(q, sub(H[b], H[p]))); if (I.hoodB !== undefined) { wq[I.hoodB] = wq[b]; wp[I.hoodB] = add(wp[b], qrot(wq[b], sub(H[I.hoodB], H[b]))); }
  }
  _drives(Qp, Qc) { // 弯曲量 -> 褶皱权重（和布料模拟的两组姿态对应）
    const f = this.flex, up = qrot(qconj(Qp), qrot(Qc, [0, 1, 0])), bend = Math.acos(clamp(up[1], -1, 1)), n = (x, a, b) => smooth(0, 1, (x - a) / (b - a)); ['L', 'R'].forEach((s, i) => { f[i] = n(this['elbowA' + s], 0.70, 1.65); f[4 + i] = n(this['kneeA' + s], 0.66, 1.95); f[6 + i] = n(this['hipA' + s], 0.53, 1.95); f[2 + i] = clamp(0.65 * f[6 + i] + 0.55 * n(bend, 0.12, 0.6), 0, 1); });
  }
  _eye(dt, S) { // 第一人称眼睛：滤掉碎抖，留下呼吸、步伐和落地时的下沉；朝向用临界阻尼跟视线，不会一顿一顿
    const I = this.I, q = this.wq[I.head], p = add(this.wp[I.head], qrot(q, sub([0, 1.673, 0.150], this.H[I.head]))), cr = S.mode === 'crash', E = this.eyeS ||= { p: p.slice(), v: [0, 0, 0], q: q.slice(), w: [0, 0, 0] }, W = 2 * Math.PI * (cr ? 6 : S.air ? 4.5 : 2.6), n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n; for (let i = 0; i < n; i++) { E.v = add(E.v, mul(sub(mul(sub(p, E.p), W * W), mul(E.v, 2 * W)), h)); E.p = mad(E.p, E.v, h); } const d = sub(E.p, p), l = len(d), mx = 0.10; if (l > 1e-6) { const k = mx * Math.tanh(l / mx) / l; if (k < 0.98) E.p = add(p, mul(d, k)); }
    const imp = S.air || cr ? 0 : clamp(S.g - 1.6, 0, 3); for (let i = 0; i < n; i++) { this.dipV += (imp * 5.5 - 170 * this.dip - 15 * this.dipV) * h; this.dip += this.dipV * h; } this.dip = clamp(this.dip, -0.03, 0.09); const ex = clamp(0.35 + S.speed / 22, 0.35, 1), br = Math.sin(this.t * (1.55 + 0.5 * ex));
    const lk = cr ? 0 : 0.75 - 0.5 * clamp(this.w.air, 0, 1), hu = norm(mix(qrot(q, [0, 1, 0]), [0, 1, 0], 0.5 * (lk > 0.5 ? 1 : 0.3))), pit = lk * Math.asin(clamp(dot(this.gaze, hu), -1, 1)), tq = lk ? qmul(slerp(q, qface(hu, norm(perp(this.gaze, hu), qrot(q, [0, 0, 1]))), lk), qaxis([1, 0, 0], -pit - 0.05)) : q;
    const Wq = S.air || cr ? 20 : 13; for (let i = 0; i < n; i++) { let r = qmul(tq, qconj(E.q)); if (r[3] < 0) r = r.map((x) => -x); const a = 2 * Math.acos(clamp(r[3], -1, 1)), si = Math.sqrt(Math.max(1e-12, 1 - r[3] * r[3])), e = a < 1e-6 ? [0, 0, 0] : [r[0] / si * a, r[1] / si * a, r[2] / si * a]; E.w = add(E.w, mul(sub(mul(e, Wq * Wq), mul(E.w, 2 * Wq)), h)); const wl = len(E.w); if (wl > 1e-6) E.q = qnorm(qmul(qaxis(mul(E.w, 1 / wl), wl * h), E.q)); }
    const oq = qmul(E.q, qaxis([1, 0, 0], this.dip * 0.55 + br * 0.0022 * ex)); let ep = E.p; { const l = qrot(qconj(S.q), E.p), w = smooth(0.60, 0.30, Math.abs(l[0])) * smooth(1.15, 0.75, Math.abs(l[2])) * smooth(-0.2, 0.0, l[1]), y0 = 0.50; this.eyeW = (this.eyeW ?? 0) + ((cr ? 1 : 0) - (this.eyeW ?? 0)) * (1 - Math.exp(-dt * 5)); const e = y0 - l[1], k = 0.08; if (this.eyeW > 0.001) ep = add(ep, mul(qrot(S.q, [0, 1, 0]), k * Math.log(1 + Math.exp(clamp(e / k, -20, 20))) * w * this.eyeW)); }
    this.eye.p = add(ep, [0, br * 0.0032 * ex - this.dip, 0]); this.eye.q = qmul(oq, [0, 1, 0, 0]); // 相机看 -z
  }
  _unmirror() { const n = this.names, m = (q) => [q[0], -q[1], -q[2], q[3]], o = this.local.map((q) => q.slice()), w = this.wp.map((p) => p.slice()), wq = this.wq.map((q) => q.slice()); this.outLocal ||= []; this.outWp ||= []; this.outWq ||= []; n.forEach((nm, i) => { let j = i; if (/[LR]$/.test(nm)) j = this.I[nm.slice(0, -1) + (nm.endsWith('L') ? 'R' : 'L')]; else if (/^hem\d$/.test(nm)) j = this.I['hem' + ((8 - +nm[3]) % 8)]; this.outLocal[i] = m(o[j]); this.outWp[i] = [-w[j][0], w[j][1], w[j][2]]; this.outWq[i] = m(wq[j]); }); const f = this.flex, g = f.slice(); for (let i = 0; i < 8; i++) f[i] = g[i ^ 1]; }
  /* 对外读取（已处理左右站法）。世界朝向、相对 state.pos */
  out() { const g = this.goofy, m = (q) => [q[0], -q[1], -q[2], q[3]], x = (p) => [-p[0], p[1], p[2]], b = this.board, e = this.eye; if (!g) return { local: this.local, hips: this.hips, wp: this.wp, wq: this.wq, board: b, eye: e, flex: this.flex, skirt: this.skirt.off }; return { local: this.outLocal, hips: x(this.hips), wp: this.outWp, wq: this.outWq, board: { ...b, q: m(b.q), p: x(b.p), flex: { ...b.flex, twist: -b.flex.twist } }, eye: { p: x(e.p), q: m(e.q) }, flex: this.flex, skirt: mirrorSkirt(this.skirt.off, this.skM ||= new Float32Array(this.skirt.off.length)) }; }
}
export { C as CHANNELS };
