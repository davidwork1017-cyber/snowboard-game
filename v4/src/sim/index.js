/* 单板滑雪模拟入口。纯 JS、确定性；所有动态状态都在 this.S（普通对象，可整体存取）。
   this.state 是给渲染、音效、玩法读的公开状态，每步原地更新。 */
import { V, add, mul, mad, dot, cross, len, norm, clamp, lerp, smooth, wrap, tangent } from './vec.js';
import { makeParams, DEG } from './params.js';
import { snowOf } from './snow.js';
import { driveStep } from './drive.js';
import { rideStep, groundNormal, place, above } from './ride.js';
import { takeoff, airtimeAt, airStep, predictLanding, boardQuat, comOf } from './air.js';
import { bends } from './guard.js';
import { startCrash, crashStep, getupStep } from './crash.js';
import { poseStep } from './pose.js';
import { lookStep } from './look.js';
import { STYLES, setMoves, freshMo, moveStep, moveGetup, moveAbort, publishMove, pk } from './moves.js';
import { walkStart, walkStep, walkPublish, walkBrake, low } from './foot.js';
import { escapeStep } from './walk.js';
import { fastStep } from './kick.js';

export { makeParams, PARAMS } from './params.js';
export { Autopilot } from './autopilot.js';
export { predictLanding } from './air.js';

const CALM = { windX: 0, windZ: 0, gust: 0, tempC: -5, freshSnow: 0 };
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
export const clone = (o) => { if (o === null || typeof o !== 'object') return o; if (Array.isArray(o)) return o.map(clone); const r = {}; for (const k in o) r[k] = clone(o[k]); return r; };

/* 撞树、撞石头的接触冲量：打在重心下面一点，带一点切向摩擦，所以人会往前翻，也会绕着树转 */
const hitOf = (P, v, nx, nz, vn) => { const m = P.body.mass, tx = -nz, tz = nx, vt = v.x * tx + v.z * tz, f = clamp(-vt, 0.35 * vn, -0.35 * vn), k = 0.3 * m; return { J: V((-vn * nx + f * tx) * k, 0, (-vn * nz + f * tz) * k), up: -0.3, side: V(-nx * P.hit.rider, 0, -nz * P.hit.rider) }; };

export class Sim {
  constructor({ terrain, weather, params } = {}) {
    this.T = terrain; this.weather = weather || null; this.P = this.P0 = makeParams(params); this.style = 'free'; this.moves = null; this.setAssist(this.P.assist);
    this.events = []; this.lookTarget = null; this._surf = {}; this._x = new Float64Array(32); this._c = new Float64Array(32); this.state = {};
    this.reset();
  }
  setAssist(name) { this.assist = this.P0.assists[name] ? name : 'standard'; this._tune(); }
  /* 换流派：空中、摔倒时不行，返回 false。物理参数 = 自由滑的参数按 styles.data.js 覆盖 */
  setStyle(id, force = false) { if (!STYLES[id]) return false; if (id === this.style) return true; const S = this.S; if (!force && S && ['air', 'crash', 'getup'].includes(S.mode)) return false; const from = this.style; this.style = id; this._tune(); if (S) { moveAbort(this, S, 'style'); this.emit('styleChange', { from, to: id }); this._publish(); } return true; }
  /* { owned, fav, off }：已拿到的动作、常用、关掉的。随时可以再调；传 null 整套关掉 */
  setMoves(o) { setMoves(this, o); if (this.S) this._publish(); return this; }
  _tune() {
    const st = STYLES[this.style].params, at = (o, path) => { const k = path.split('.'), l = k.pop(); for (const q of k) o = o[q]; return [o, l]; }; let P = this.P0, A = P.assists[this.assist];
    if (st.mul) { P = makeParams(clone(P)); A = { ...A }; const root = { ...P, assist: A }; for (const k in st.mul) { const [o, l] = at(root, k); if (o[l] !== undefined) o[l] *= st.mul[k]; } }
    this.P = P; this.A = A; this._need = {}; this._Am = null;
  }

  /* opt: {x, z, heading 弧度（0 = -z，向 +x 为正）, speed}。没给朝向就朝下坡 */
  reset(opt = {}) {
    const sp = this.T.spawn || {}, x = opt.x ?? sp.x ?? 0, z = opt.z ?? sp.z ?? 0;
    this.ring = []; this.safe = []; this.acc = 0; this.wx = CALM; this.events.length = 0; this._near = null;
    const S = this.S = this._fresh(); S.wasReady = true; this._put(S, x, z, opt.heading ?? sp.heading, opt.speed || 0); S.mode = 'ready'; this.safe.push({ x, z, yaw: this._yaw() }); this._publish(); return this;
  }
  _fresh() {
    return {
      mode: 'ready', modeT: 0, time: 0, tick: 0, c: V(), v: V(), p: V(), n: V(0, 1, 0), t: V(0, 0, -1), dir: 1, w: 0, th: 0, thV: 0, phi: 0, phiV: 0, zeta: 0, zetaV: 0,
      h: 0.93, leg0: 0.93, pen: 0, mean: 0, e: 0, aN: 9.81, aF: 0, aT: 0, aFr: 0, aTr: 0, aP: 0, N: 0, capA: 6, capNow: 6, steer: 0, brk: 0, brkSide: 0, pivot: 0, free: 0, keepC: 0, keepW: 0, keepF: 0, holdW: 0, peakC: 0, charge: 0, chargeT: 0, held: false,
      pushT: 0, pushK: 0, wind: 0, windF: 0, launch: false, sn: null, surf: 'groomed', seg: Array.from({ length: this.P.board.segments }, () => ({ N: 0, F: 0, e: 0, cap: 0, s: 0, w: 0 })),
      q: { x: 0, y: 0, z: 0, w: 1 }, L: V(), legB: V(0, 0.9, 0), adj: { yaw: 0, pitch: 0, roll: 0 }, tuck: 0.3, om: V(), air: { on: false }, pred: null, lastAir: null,
      key: 0, keyT: 0, keyD: 0, wantT: 0, bal: 1, slam: 0, over: 0, drift: 0, fold: 0, tw: 0, twV: 0, twS: 0, twM: 0, drv: { on: 0, kind: null, ph: 0, side: 0, w: 0, crouch: 0 }, snowA: 0, dragA: 0.4, loose: 0, dive: 0, hand: 0, bottom: 0, landT: -9, catchT: -9, hitT: -9, lastLoad: 0, catchRisk: 0, g1: 1, g2: 1, kap: 0, dig: 0, sp: 0, beta: 0, skateF: 0, skateT: 0, idle: 0, flow: 0, flowS: 0, flowW: 0, flowT: 0, fallS: 0, popT: 0, popC: 0, popV: 0, fired: false, safeT: 0, stuckT: 0, co: V(), cm: null, warned: false, graceT: 0,
      look: { yaw: 0, pitch: 0, vy: 0, vp: 0 }, crash: null, up: null, lift: null, mo: freshMo(), mv: null, mg: null, pk: 0, pkV: 0, finished: false, lastInteract: false, lastWalk: false, walkReq: 0, wk: null, gn: V(0, 1, 0), strapT: 0, lipT: 0, wallN: 0, hikeV: 0, outT: 0, odo: 0, rideT: 0,
    };
  }
  _put(S, x, z, heading, speed) { // 放到雪面上站好
    const T = this.T, e = 0.6, gx = (T.height(x + e, z) - T.height(x - e, z)) / (2 * e), gz = (T.height(x, z + e) - T.height(x, z - e)) / (2 * e);
    S.n = norm(V(-gx, 1, -gz)); const down = Math.hypot(gx, gz) > 0.02 ? Math.atan2(-gx, gz) : 0, yaw = heading ?? down;
    { const hx = Math.sin(yaw), hz = -Math.cos(yaw); S.t = norm(V(hx, -(hx * S.n.x + hz * S.n.z) / S.n.y, hz)); } /* 水平朝向不变，只加上坡度；直接投影到坡面会偏几度 */ S.leg0 = this.P.body.legStand; S.pen = S.mean = 0; S.p = V(x, T.height(x, z), z);
    S.v = mul(S.t, speed); S.dir = 1; S.w = S.phi = S.phiV = S.zeta = S.zetaV = S.th = S.thV = 0; S.sn = null; S.aN = 9.81 * S.n.y; S.look = { yaw, pitch: S.look.pitch, vy: 0, vp: 0 }; S.pred = null; S.air = { on: false }; S.free = 0; S.launch = false; S.pushT = 0; S.charge = 0; S.dive = 0; S.hand = 0; S.aF = S.aT = S.aFr = S.aTr = 0; S.lift = null; S.hT = undefined; S.hv = S.gap = 0; S.relV = null; S.skateF = 0; S.flow = S.flowT = S.flowS = 0; S.drv = { on: 0, kind: null, ph: 0, side: 0, w: 0, crouch: 0 }; S.stuckT = 0; S.warned = false; S.brkSide = 0; S.bal = 1; S.e = 0; S.sn = null; S.beta = S.drift = 0;
    const g = this.P.g; S.phi = Math.atan2(g * cross(S.t, S.n).y, g * S.n.y); S.zeta = clamp(Math.atan2(g * S.t.y, g * S.n.y), -0.45, 0.45) * smooth(1.5, 0, speed); // 站在坡上，身体是竖直的
    S.h = S.leg0 * Math.cos(S.phi) * Math.cos(S.zeta); S.c = mad(S.p, S.n, S.h);
  }
  _yaw() { return Math.atan2(this.S.t.x, -this.S.t.z); }
  start(speed = 1.5) { const S = this.S; if (S.mode === 'ready') { S.mode = 'ride'; S.modeT = 0; S.v = mul(S.t, speed); this.emit('start', {}); } return this; }
  finish() { this.S.finished = true; this.emit('finish', { time: this.S.time }); }
  emit(type, d) { this.events.push({ type, t: this.S.time, ...d }); if (this.events.length > 400) this.events.splice(0, 100); }

  /* 推进 dt 秒。内部切成 1/240 s 的整数步，余量累计；alpha 是不足一步的比例，供插值 */
  step(dt, input = {}) {
    const h = this.P.step; this.acc += clamp(num(dt), 0, 0.25); let k = 0;
    while (this.acc >= h - 1e-9) { this.acc -= h; this._sub(h, input); k++; }
    if (this.acc < 1e-9) this.acc = 0; this.alpha = this.acc / h; if (k) this._publish(); return k;
  }

  _sub(dt, raw) {
    const S = this.S, T = this.T, P = this.P;
    if (S.mode === 'ready') { lookStep(this, S, dt); return; }
    // 地形没加载好就原地等，时间也不走
    if (T.ready) {
      const rad = 30 + S.sp * 0.6; if (S.tick % 24 === 0 || !S.wasReady) S.wasReady = T.ready(S.p.x, S.p.z, rad) !== false;
      if (!S.wasReady) { if (!this._loading && T.load) { this._loading = true; Promise.resolve(T.load(S.p.x, S.p.z, rad + 60)).then(() => { this._loading = false; }, () => { this._loading = false; }); } return; }
    }
    const i = { steer: clamp(num(raw.steer), -1, 1), crouch: clamp(num(raw.crouch), 0, 1), brake: clamp(num(raw.brake), 0, 1), jump: !!raw.jump, spin: clamp(num(raw.spin), -1, 1), flip: clamp(num(raw.flip), -1, 1), grab: [1, 2, 3, 4, 5].includes(raw.grab) ? raw.grab : 0, push: clamp(num(raw.push), 0, 1), interact: !!raw.interact, walk: !!raw.walk, move: raw.move && Number.isFinite(raw.move.x + raw.move.z) ? raw.move : null, face: Number.isFinite(raw.face) ? raw.face : undefined, analog: !!raw.analog, act: raw.act === 1 || raw.act === 2 ? raw.act : 0, lean: clamp(num(raw.lean, num(raw.crouch) - num(raw.brake)), -1, 1) };
    if (S.finished) { i.steer = i.crouch = i.spin = i.flip = i.grab = i.push = 0; i.jump = i.interact = false; i.act = 0; i.brake = S.sp > 0.6 ? 0.8 : 0.5; }
    if (S.tick % 12 === 0) this._weather();
    if (S.tick % 16 === 0) fastStep(this, S, Math.max(i.push, i.crouch), i.brake);
    if (this.rec !== false && S.tick % Math.round(P.rewind.every / dt) === 0) { this.ring.push(clone(S)); if (this.ring.length > P.rewind.span / P.rewind.every) this.ring.shift(); }
    S.tick++; S.time += dt; S.modeT += dt; S.graceT = Math.max(0, S.graceT - dt);
    const ox = S.p.x, oy = S.p.y, oz = S.p.z, mode0 = S.mode;
    if (i.walk && !S.lastWalk && S.mode !== 'hike') S.walkReq = S.walkReq ? 0 : 1e-9; if (S.walkReq) walkBrake(this, S, i, dt);
    if (S.mode === 'ride' || S.mode === 'skate') this._ride(S, i, dt);
    else if (S.mode === 'air') airStep(this, S, i, dt);
    else if (S.mode === 'crash') crashStep(this, S, i, dt);
    else if (S.mode === 'getup') { moveGetup(this, S, i, dt); getupStep(this, S, dt); }
    else if (S.mode === 'hike') walkStep(this, S, i, dt);
    else if (S.mode === 'lift') this._lift(S, dt);
    if (S.mode !== 'lift') { this._collide(S, ox, oz, dt); this._bounds(S, dt); this._stuck(S, i, dt); if (this.S !== S) return; } // 被送回安全点，状态已经换新
    S.odo += Math.hypot(S.p.x - ox, S.p.z - oz); S.lastInteract = i.interact; S.lastWalk = i.walk;
    if (S.mode === 'air' || S.mode === 'crash') S.sp = len(S.v);
    const gT = S.mode === 'ride' || S.mode === 'skate' || S.mode === 'air' ? Math.hypot(S.aN, S.aF, S.aT) / P.g : 1, w = 26; // 二阶滤波，去掉高频
    S.g1 += (gT - S.g1) * (1 - Math.exp(-w * dt)); S.g2 += (S.g1 - S.g2) * (1 - Math.exp(-w * dt));
    if (Math.hypot(S.p.x - ox, S.p.y - oy, S.p.z - oz) > 3) this._cut('jump'); // 传送：不衔接，通知镜头切
    poseStep(this, S, dt, S.mode !== mode0);
    lookStep(this, S, dt);
    if (!Number.isFinite(S.p.x + S.p.y + S.p.z + S.v.x + S.v.y + S.v.z + S.q.w + S.phi + S.th)) { this.emit('error', {}); this.toSafePoint(); }
  }

  /* 位置不连续（倒带、传送、送回安全点）：state.cut 加一并发 cut 事件，渲染端据此切镜头、清插值 */
  _cut(why) { this.cuts = (this.cuts || 0) + 1; if (why === 'jump' || why === 'lift') this.S.out = null; this.emit('cut', { why, x: this.S.p.x, z: this.S.p.z }); }

  _weather() { const w = this.weather, t = this.S.time; const s = !w ? CALM : typeof w === 'function' ? w(t) : typeof w.state === 'function' ? w.state(t) : w; this.wx = { windX: num(s.windX), windZ: num(s.windZ), gust: num(s.gust), tempC: num(s.tempC, -5), fresh: clamp(num(s.freshSnow), 0, 1) }; }
  windAt(S) { const w = this.wx, t = S.time, k = 1 + (w.gust || 0) * 0.5 * (Math.sin(t * 0.9 + S.p.x * 0.011) + 0.6 * Math.sin(t * 2.3 + S.p.z * 0.017)); return { x: w.windX * k, z: w.windZ * k }; }
  /* 从半管、风壁这类凹墙的沿口冲出去之前，腿顺着墙面法向蹬一下，人才会回到墙上，不然就落到平台上。
     力和行程走普通起跳那一套，蹬得再狠也只有 push.speed；写实档只帮六成，剩下的靠玩家自己跳 */
  _lip(S) {
    const T = this.T, h = Math.hypot(S.n.x, S.n.z), ox = -S.n.x / h, oz = -S.n.z / h, L = this.P.lip, x = S.p.x + S.v.x * L.lead, z = S.p.z + S.v.z * L.lead, y = S.p.y + S.v.y * L.lead;
    const y1 = T.height(x + ox * 0.4, z + oz * 0.4); if (y < y1 - 0.15) return; // 前面还是墙
    if (T.height(x + ox * 2.2, z + oz * 2.2) - y1 > 1.8 * 0.55) return; // 上面还很陡，不是沿口
    const vl = S.v.z * ox - S.v.x * oz, gl = (T.height(x + ox * 2.2 - oz, z + oz * 2.2 + ox) - T.height(x + ox * 2.2 + oz, z + oz * 2.2 - ox)) / 2, vc = S.v.y - vl * gl, tf = 2 * vc / this.P.g, wx = x - ox * 0.5, wz = z - oz * 0.5, vo = vc * 0.35 / Math.max(0.35, y1 - T.height(wx - ox * 0.35, wz - oz * 0.35)) || 0, /* 沿口自己也在往下坡走，滞空要算相对沿口的 */ more = S.mv && S.mv.wall ? 0.45 : 0 /* 要在空中做动作：多往里送一点，别落在沿口的棱上 */, need0 = (vo + (L.inside * this.A.lip + more) / Math.max(0.5, tf)) / h;
    /* 上面是按竖直起落估的。再把飞行推一遍，要是还落在沿口外面，就补到刚好落回来 */
    const at = x * ox + z * oz + 0.3 - L.safe - more, fly = (dv) => { const vx = S.v.x + S.n.x * dv, vy = S.v.y + S.n.y * dv, vz = S.v.z + S.n.z * dv; for (let t = 0.15; t < 3; t += 0.06) { const px = x + vx * t, pz = z + vz * t; if (y + vy * t - this.P.g * t * t / 2 < T.height(px, pz)) return px * ox + pz * oz - at; } return -9; };
    let need = Math.max(0, need0) * lerp(0.6, 1, this.A.air); if (fly(need) > 0) { let a = need, b = need + L.max; for (let q = 0; q < 6; q++) { const m = (a + b) / 2; if (fly(m) > 0) a = m; else b = m; } need = b; }
    S.lipT = 0.6; if (need < 0.2) return; const k = clamp((need + Math.max(0, S.v.x * S.n.x + S.v.y * S.n.y + S.v.z * S.n.z)) / this.P.push.speed, 0, 1.9); S.pushT = 0.5; S.pushK = k; S.popV = 0; S.leg0 = S.h;
  }
  _landSnow(S) { return snowOf(this.P, this.T.surface(S.p.x, S.p.z, this._surf), this.wx.fresh || 0, this.wx.tempC); }

  _ride(S, i, dt) {
    const P = this.P, B = P.body; moveStep(this, S, i, dt); const busy = S.mv && S.mv.stage !== 'out', lk = S.mg && S.mg.pk || 0; if (lk || S.pk || S.pkV) pk(S, lk, dt);
    if (!busy) this._jump(S, i, dt); else { S.held = false; S.popT = S.popC = S.keepC = 0; S.wind = S.windF = 0; }
    this._glide(S, i, dt);
  }
  _jump(S, i, dt) {
    const P = this.P, B = P.body;
    /* 压板蓄力与预转：松开起跳 */
    if (!i.jump) S.fired = false; else if (S.fired) i.jump = false; /* 包顶已经蹬过了，要松开再按才算下一次 */ let rel = S.held && !i.jump, keep = 0; if (S.keepC > 0) { if (S.time - S.landT < 0.5 && S.lastAir && S.lastAir.time < 0.4) { keep = S.keepC; if (S.keepW || S.keepF) { S.wind = S.keepW; S.windF = S.keepF; S.keepW = S.keepF = 0; } if (!i.jump) { S.holdW = 0.8; rel = true; S.charge = keep; S.keepC = 0; } } else S.keepC = 0; } /* 小颠簸不丢蓄力和预转；刚好颠在空中时松手，落地那一下照样蹬 */ S.held = i.jump;
    if (i.jump) { S.chargeT += dt; const c = Math.min(1, S.chargeT / P.push.charge); S.charge = S.chargeT > P.push.charge + P.push.hold ? Math.max(0.6, S.charge - 0.35 * dt) : Math.min(c * c * (3 - 2 * c), clamp((B.legStand * Math.cos(S.phi) - S.h) / (0.88 * (B.legStand - B.legCrouch) * Math.cos(S.phi)), 0, 1)); S.charge = Math.max(S.charge, keep); S.peakC = Math.max(S.charge, S.peakC - 0.3 * dt); } else { if (rel) S.charge = Math.max(S.charge, S.peakC); S.peakC = 0; } // 蹲到位才算蓄满；过小包时腿一伸，蓄力读数会掉，松手按最近的峰值算
    S.holdW = Math.max(0, S.holdW - dt); const wk = S.holdW > 0 ? 0 : 1 - Math.exp(-dt * 5), arm = i.jump || S.popT > 0 || i.spin || i.flip ? 1 : 0;
    /* 松手那一刻，拧上的劲就定了：等坎沿、蹬腿、板刚离雪这段都不漏，松开方向键也不减。只有反着按才卸掉（在地上反向键走的是 steer） */
    const set = !i.jump && (rel || S.popT > 0 || S.pushT > 0 || S.launch), undo = (w, a) => a * Math.sign(w) < -0.3 ? w * Math.exp(-dt * 5) : w;
    if (set) { S.wind = undo(S.wind, i.spin || i.steer); S.windF = undo(S.windF, i.flip); } else { S.wind += ((arm ? i.spin : 0) - S.wind) * wk; S.windF += ((i.jump || Math.abs(i.flip) > 0 ? i.flip : 0) - S.windF) * wk; }
    /* 起跳时机：写实档松手就蹬。其它档松手后最多等 wait 秒，在前方最能飞的那个包沿上蹬；一直按着滑过包顶，也会借着包顶蹬出去 */
    const J = P.push, popV = (c) => J.speed * (1 + J.fast * smooth(4, 13, S.sp)) * c + J.pop * c; let fire = rel && S.pushT <= 0;
    if (S.popT > 0) { S.popT -= dt; if (S.popT <= 0 || S.free > 0.03) { S.popT = 0; fire = true; } else fire = false; }
    else if (fire && this.A.timing && S.sp > 4) { const v = popV(Math.min(1, 0.25 + 0.75 * S.charge)), a0 = airtimeAt(this, S, 0.12, v); let best = a0 + 0.1, w = 0; for (let q = 1; q <= 5; q++) { const t = q / 5 * J.wait * this.A.timing, a = airtimeAt(this, S, t + 0.12, v); if (a > best + 0.04) { best = a; w = t; } } if (w) { S.popT = w; S.popC = S.charge; fire = false; } }
    else if (i.jump && this.A.timing && S.charge > 0.45 && S.sp > 6 && S.pushT <= 0 && S.tick % 8 === 0) { const v = popV(Math.min(1, 0.25 + 0.75 * S.charge)), a = airtimeAt(this, S, 0.1, v); if (a > J.lip && a > airtimeAt(this, S, 0.22, v) - 0.02) { fire = true; S.popC = S.charge; } }
    if (S.popC > 0) { S.charge = Math.max(S.charge, S.popC); if (fire) S.popC = 0; }
    if (fire) {
      const k = Math.min(1, 0.25 + 0.75 * S.charge); // 点按也能小跳
      if (S.free < 0.12) { S.pushT = 0.5; S.pushK = k; S.leg0 = S.h; S.popV = J.speed * (1 + J.fast * smooth(4, 13, S.sp)); this.emit('pop', { charge: S.charge }); }
      S.charge = 0; S.chargeT = 0; S.keepC = 0; S.fired = i.jump;
    } else if (!i.jump && !(S.popT > 0)) { S.charge = Math.max(0, S.charge - 5 * dt); S.chargeT = 0; }
  }
  _glide(S, i, dt) {
    const P = this.P;
    escapeStep(this, S, i, dt);
    driveStep(this, S, S.mv ? { ...i, push: 0, crouch: 0 } : i, dt); // 按住 W 主动发力；做动作时先停手
    /* 几乎停住时按交互键：脱板徒步 */
    if (i.interact && !S.lastInteract && S.sp < 1.2) { this._toHike(S); return; }

    if (S.lipT > 0) S.lipT -= dt; else if (S.n.y < 0.75 && S.v.y > 1 && S.pushT <= 0 && !S.held && S.graceT <= 0) this._lip(S);
    rideStep(this, S, i, dt);
    const g = this.P.g; S.rideT += dt; S.aP = (S.aF - g * cross(S.t, S.n).y) * S.dir; S.hand = Math.max(0, S.hand - dt);
    /* 离地：蹬伸完成，或雪面支持力消失一小段时间且腿已伸直 */
    const lift = above(S, this.T.height(S.p.x, S.p.z)) - S.h;
    if (S.launch || (S.free > 0.05 && S.h > this.P.body.legMax * 0.97 * Math.cos(S.phi)) || S.free > 0.16 || lift > 0.12) if (S.launch || S.time - S.landT > 0.08) if (S.launch || lift > 0.25 || predictLanding(this, S).t > 0.15) { takeoff(this, S, i, S.launch || S.pushT > 0); return; }
    S.launch = false;
    /* 失去平衡 */
    const slow = Math.hypot(S.sp, S.bottom || 0, S.slam) < this.A.slowSafe * 1.1; // 慢速磕上台阶：顿一下，不算摔
    if (S.bottom) { const b = S.bottom; S.bottom = 0; this.emit('bottom', { v: b }); if (b > 0.6 * this.A.slam + 4 * Math.min(0.6, S.sn ? S.sn.depth : 0) * this.A.quick && S.graceT <= 0 && S.time - S.landT > 0.5 && !slow) return this.crash('land', P.body.mass * b, S.v, 'bottom'); if (b > 0.9) S.hand = 0.4; }
    if (S.graceT <= 0 && S.time - S.landT > 0.25) { // 一头撞上陡壁、沟底：轻的踉跄一下，重的摔
      const lim = this.A.slam + 5 * Math.min(0.6, S.sn ? S.sn.depth : 0); if (S.slam > lim && !slow) { const b = S.slam; S.slam = 0; return this.crash('land', P.body.mass * b, S.v, 'bottom'); }
      if (S.slam > 0.6 * lim) { S.hand = Math.max(S.hand, 0.4); S.bal = Math.min(S.bal, 0.5); }
    }
    if (Math.abs(S.phi) > 62 * DEG && S.sp > 3) S.hand = Math.max(S.hand, 0.15);
    if (Math.abs(S.phi) > 74 * DEG && S.sp < this.A.slowSafe) { S.phi = Math.sign(S.phi) * 74 * DEG; S.phiV = -Math.sign(S.phi) * 1.5; S.bal = Math.max(S.bal, 0.6); S.hand = 0.4; } // 慢速时手一撑就回来了
    if (Math.abs(S.phi) > 78 * DEG || (S.over > 0.07 && S.sp >= this.A.slowSafe)) { S.over = 0; const c = S.time - S.catchT < 0.6; return this.crash(c ? 'catch' : 'washout', P.body.mass * (c ? Math.max(2, Math.abs(S.phiV)) : 1.5), S.v, c ? 'edge' : 'grip'); }
    if (Math.abs(S.zeta) > 52 * DEG) return this.crash(S.dive > 0.4 ? 'nosedive' : 'land', P.body.mass * 2, S.v, 'fore');
    if (S.dive >= 1) { S.dive = 0; return this.crash('nosedive', P.body.mass * S.sp * 0.5, S.v, 'powder'); }
    if (S.surf === 'rock' && S.sp > 4) { S.stoneT = (S.stoneT || 0) + dt * (S.sp / 8) / this.A.tol; if (S.stoneT > this.A.stone) { S.stoneT = 0; return this.crash('rock', P.body.mass * S.sp * 0.4, S.v, 'scrape'); } } else S.stoneT = Math.max(0, (S.stoneT || 0) - dt);
    /* 记安全点：站稳、不陡、周围空 */
    S.safeT += dt;
    if (S.safeT > 1.5) { S.safeT = 0; if (S.n.y > 0.85 && Math.abs(S.phi) < 0.6 && S.surf !== 'rock' && !this._around(S.p.x, S.p.z, 2.5).length) { const v = S.v, y = S.sp > 1 ? Math.atan2(v.x, -v.z) : this._yaw(), l = this.safe[this.safe.length - 1]; if (!l || Math.hypot(l.x - S.p.x, l.z - S.p.z) > 6) { this.safe.push({ x: S.p.x, z: S.p.z, yaw: y }); if (this.safe.length > 24) this.safe.shift(); } } }
  }

  /* ---------- 摔倒 ---------- */
  crash(kind, impulse, v, why, hit) {
    const S = this.S; if (S.mode === 'crash' || S.mode === 'lift') return; moveAbort(this, S, 'crash'); startCrash(this, S, kind, impulse, v, why, hit); const c = S.crash;
    this.emit('crash', { kind, why: c.why, impulse, speed: Math.max(c.speed, S.sp), x: S.p.x, z: S.p.z, dir: c.dir });
  }

  /* ---------- 徒步与缆车 ---------- */
  _toHike(S) { moveAbort(this, S, 'hike'); S.pk = S.pkV = 0; walkStart(this, S); }
  /* lift: {id, points:[{x,y,z}…]（座椅处的雪面高度或板底高度）, speed}。时间由 sim 推进，到终点自动下车；也可 exitLift() */
  boardLift(lift, along = 0) { const S = this.S; if (lift && !lift.points && lift.base && lift.top) lift = { ...lift, points: [lift.base, lift.top].map((q) => ({ x: q.x, y: q.y ?? this.T.height(q.x, q.z) + 8, z: q.z })) }; if (!lift || !lift.points || lift.points.length < 2 || !['ride', 'skate', 'hike', 'ready'].includes(S.mode)) return false; moveAbort(this, S, 'lift'); S.pk = S.pkV = 0; S.mode = 'lift'; S.modeT = 0; S.lift = { id: lift.id, points: clone(lift.points), speed: lift.speed || this.P.move.liftSpeed, d: along, k: 0, p0: { ...S.p }, h: 0.9 }; S.v = V(); S.th = S.phi = S.zeta = 0; this.emit('lift', { on: true, id: lift.id }); return true; }
  exitLift(force) { const S = this.S; if (S.mode !== 'lift') return false; const p = S.lift.points, e = force ? S.p : p[p.length - 1], a = p[p.length - 2], b = p[p.length - 1], id = S.lift.id, l = S.look, far = Math.hypot(e.x - S.p.x, e.z - S.p.z) > 4; this._put(S, e.x, e.z, Math.atan2(b.x - a.x, -(b.z - a.z)), 1.5); S.look = l; S.mode = 'ride'; S.modeT = 0; S.graceT = 1.5; this.emit('lift', { on: false, id }); if (far) this._cut('lift'); /* 跳过乘坐是瞬移，镜头要切 */ return true; }
  _lift(S, dt) {
    const L = S.lift, P = L.points; L.d += L.speed * smooth(0, 1.5, S.modeT) * dt; let d = L.d, i = 0, l = 0;
    for (; i < P.length - 1; i++) { l = Math.hypot(P[i + 1].x - P[i].x, P[i + 1].y - P[i].y, P[i + 1].z - P[i].z); if (d <= l) break; d -= l; }
    if (i >= P.length - 1) { this.exitLift(); return; }
    const a = P[i], b = P[i + 1], f = d / l, k = smooth(0, 1.2, S.modeT), x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f), z = lerp(a.z, b.z, f);
    // 上车、下车：板朝向慢慢转到索道方向；离终点 25 m 起把高度收到雪面，下车时脚正好踩雪
    let q = V(lerp(L.p0.x, x, k), lerp(L.p0.y, y, k), lerp(L.p0.z, z, k)); const e = P[P.length - 1], de = Math.hypot(e.x - q.x, e.z - q.z), kd = smooth(25, 1, de); if (kd > 0) q.y = Math.max(this.T.height(q.x, q.z), q.y - kd * (e.y - this.T.height(e.x, e.z)));
    const p0 = S.p, up = clamp(3 * dt, 0, 1); S.p = q; S.n = norm(V(lerp(S.n.x, 0, up), lerp(S.n.y, 1, up), lerp(S.n.z, 0, up))); const ty = Math.atan2(b.x - a.x, -(b.z - a.z)), ey = wrap(ty - this._yaw()), yw = this._yaw() + clamp(ey * 4, -2.6, 2.6) * dt; S.t = tangent(V(Math.sin(yw), 0, -Math.cos(yw)), S.n); S.dir = 1;
    S.v = mul(V(q.x - p0.x, q.y - p0.y, q.z - p0.z), 1 / dt); L.h = lerp(L.h, 0.6, 1 - Math.exp(-dt * 3)); S.c = V(q.x, q.y + L.h, q.z); S.h = 0.6; S.sp = len(S.v);
  }

  /* ---------- 障碍：从上一步到这一步的线段对圆做扫掠判定 ---------- */
  _around(x, z, r) { return (this.T.collidersNear ? this.T.collidersNear(x, z, r + 2.5) || [] : []).filter((o) => Math.hypot(o.x - x, o.z - z) < o.r + r); }
  _collide(S, ox, oz, dt) {
    this.touching = false; // 这一步有没有顶在障碍上，给连续性检查用
    if (!this.T.collidersNear || S.mode === 'getup') return; const P = this.P, H = P.hit;
    if (!this._near || Math.hypot(S.p.x - this._near.x, S.p.z - this._near.z) > H.look * 0.5 || Math.hypot(ox - this._near.x, oz - this._near.z) > H.look * 0.6) {
      const step = Math.hypot(S.p.x - ox, S.p.z - oz), list = this.T.collidersNear(S.p.x, S.p.z, H.look + 3 + step) || []; this._near = { x: S.p.x, z: S.p.z, list: Array.from(list) };
    }
    const sx = ox, sz = oz, inside = (o) => Math.hypot(sx - o.x, sz - o.z) < o.r + H.rider - 0.002; let stop = false;
    for (let it = 0; it < 3 && !stop; it++) {
      const dx = S.p.x - ox, dz = S.p.z - oz, l2 = dx * dx + dz * dz; let best = null, bt = 2;
      for (const o of this._near.list) {
        const R = o.r + H.rider, fx = ox - o.x, fz = oz - o.z, b = fx * dx + fz * dz, c = fx * fx + fz * fz - R * R;
        if (S.p.y > o.top - 0.05) continue; // 从上面飞过去
        if (S.mode === 'hike' && Math.hypot(S.p.x - o.x, S.p.z - o.z) < R + 0.5 && (low(this, o) || bends(P, o))) continue; if (S.mode !== 'hike' && bends(P, o)) { if (c <= 0 && it === 0) { const l = Math.hypot(S.v.x, S.v.z), k = Math.exp(-H.brush * o.h * l * dt); S.v.x *= k; S.v.z *= k; if (l > 2 && S.mode !== 'crash' && S.time - (S.brushT ?? -9) > 0.35) { S.brushT = S.time; this.emit('bump', { kind: 'tree', soft: true, v: l * 0.25, h: o.h }); } } continue; } // 幼树压弯了扫过去
        let t; if (c <= 0) t = b < 0 || l2 < 1e-12 ? 0 : (Math.hypot(S.p.x - o.x, S.p.z - o.z) < R ? 0 : 2); else { const disc = b * b - l2 * c; if (l2 < 1e-12 || b >= 0 || disc < 0) continue; t = (-b - Math.sqrt(disc)) / l2; }
        if (t <= 1 && (t < bt || (t === bt && best && o.x < best.x))) { bt = t; best = o; }
      }
      if (!best) break; const o = best, R = o.r + H.rider + 0.004; let nx = ox + dx * bt - o.x, nz = oz + dz * bt - o.z, l = Math.hypot(nx, nz); if (l < 1e-5) { nx = -S.v.x || 1; nz = -S.v.z; l = Math.hypot(nx, nz) || 1; } nx /= l; nz /= l;
      let mx = o.x + nx * R - S.p.x, mz = o.z + nz * R - S.p.z; { const m = Math.hypot(mx, mz), lim = Math.max(0, -(dx * nx + dz * nz)) + Math.min(1.5, 8 * m) * dt; if (inside(o) && m > lim) { const k = lim / m; mx *= k; mz *= k; stop = true; } } // 已经在里面的（比如从石头顶上落下来）慢慢挤出去，不一步弹开
      this.touching = true; S.hitT = S.time; S.hitN = { x: nx, z: nz }; S.p.x += mx; S.p.z += mz; S.c.x += mx; S.c.z += mz;
      const v0 = { ...S.v }, vn = S.v.x * nx + S.v.z * nz; if (vn < 0) { const e = S.mode === 'hike' ? 1 : 1.22; S.v.x -= e * vn * nx; S.v.z -= e * vn * nz; }
      if (S.mode === 'ride' || S.mode === 'air' || S.mode === 'skate') {
        if (S.mode !== 'air') S.c.y = Math.max(S.c.y, this.T.height(S.p.x, S.p.z) + 0.3);
        const graze = lerp(1, this.A.graze, smooth(0.9, 0.5, -vn / (Math.hypot(v0.x, v0.z) || 1))); // 只蹭到边：肩膀一让就过去了
        if (-vn > this.A.hit * graze * (S.graceT > 0 ? 1.8 : 1)) { this.lastHit = o; this.crash(o.kind === 'rock' ? 'rock' : 'tree', P.body.mass * -vn, V(S.v.x * 0.75, v0.y * 0.5, S.v.z * 0.75), o.kind, hitOf(P, v0, nx, nz, vn)); }
        else if (-vn > 0.8) { const k = 1 - 0.3 * smooth(0.5, 5, -vn); S.v.x *= k; S.v.z *= k; S.hand = Math.max(S.hand, 0.3); S.bal = Math.min(S.bal, 0.6); this.emit('bump', { kind: o.kind, v: -vn }); }
      } else if (S.mode === 'crash' && -vn > 1) { S.om = mad(S.om, V(0, 1, 0), clamp(vn, -4, 4) * 0.7); this.emit('thud', { v: -vn, kind: o.kind }); }
      ox = S.p.x; oz = S.p.z; if (S.mode === 'ride' || S.mode === 'skate') place(this, S);
    }
    if (S.mode === 'crash') this._bodyHit(S, dt);
  }
  _bodyHit(S, dt) { // 摔倒翻滚时，身体也会撞到树和石头，不只是板
    for (const o of this._near.list) { if (S.c.y > o.top + 0.1) continue; const R = o.r + 0.24, x = S.c.x - o.x, z = S.c.z - o.z, l = Math.hypot(x, z); if (l >= R || l < 1e-5) continue; const nx = x / l, nz = z / l, vn = S.v.x * nx + S.v.z * nz, m = Math.min(R - l, Math.min(1.5, 8 * (R - l)) * dt + Math.max(0, -vn) * dt);
      S.c.x += nx * m; S.c.z += nz * m; S.p.x += nx * m; S.p.z += nz * m; if (vn < 0) { S.v.x -= 1.15 * vn * nx; S.v.z -= 1.15 * vn * nz; if (vn < -1.5) { S.om = mad(S.om, V(0, 1, 0), clamp(S.v.x * nz - S.v.z * nx, -4, 4) * 0.5); this.emit('thud', { v: -vn, kind: o.kind }); } } }
  }
  _bounds(S, dt) { // 地图边缘温和送回
    const b = this.T.bounds; if (!b) return; const x0 = b.minX ?? b.x0, x1 = b.maxX ?? b.x1, z0 = b.minZ ?? b.z0, z1 = b.maxZ ?? b.z1; if (![x0, x1, z0, z1].every(Number.isFinite)) return;
    const out = Math.max(x0 - S.p.x, S.p.x - x1, z0 - S.p.z, S.p.z - z1); if (out > 0) { S.outT += dt; if (S.outT > 3 || out > 30) { S.outT = 0; this.emit('bounds', {}); this.toSafePoint(); } } else S.outT = 0;
  }
  _stuck(S, i, dt) { // 有操作但几秒内挪不动，或者一直在一小块地方打转：先提示，再送到附近能滑出去的地方
    const C = this.P.stuck, hike = S.mode === 'hike', act = i.steer || i.push || i.crouch || i.jump || i.flip || i.spin || (i.move && Math.hypot(i.move.x, i.move.z) > 0.3), p = S.p; if (hike) S.loopT = 0;
    if (!S.ring6 || Math.hypot(p.x - S.ring6.x, p.z - S.ring6.z) > 6) { S.ring6 = { x: p.x, z: p.z }; S.loopT = 0; } if (!S.anchor || Math.hypot(p.x - S.anchor.x, p.z - S.anchor.z) > 0.8) { S.anchor = { x: p.x, z: p.z }; S.stuckT = 0; S.warned = S.loopT > C.warn && S.warned; }
    if (S.mode === 'getup' || S.mode === 'crash' || i.brake > 0.2 || S.finished || (hike && S.wk.ph !== 'walk')) return; if (act) { S.stuckT += dt; S.loopT += dt; }
    if ((S.stuckT > C.warn || S.loopT > C.loop - 6) && !S.warned) { S.warned = true; this.emit('stuck', { flat: S.n.y > 0.995 }); } if (S.stuckT > C.rescue * (hike ? 2 : 1) || S.loopT > C.loop) { S.stuckT = S.loopT = 0; this.emit('rescue', {}); this.rescue(); }
  }
  /* 从 (x, z) 顺着坡往下走能掉多少米：掉得多说明滑得出去 */
  _runout(x, z) { const T = this.T, h0 = T.height(x, z); let h = h0; for (let k = 0; k < 30; k++) { const e = 2, gx = T.height(x + e, z) - T.height(x - e, z), gz = T.height(x, z + e) - T.height(x, z - e), l = Math.hypot(gx, gz); if (l < 0.06) break; x -= gx / l * 4; z -= gz / l * 4; const q = T.height(x, z); if (q > h - 0.05) break; h = q; } return h0 - h; }
  /* 在周围由近到远找一个站得住、顺坡能滑出至少 12 m 落差的点；找不到就回安全点 */
  rescue() {
    const S = this.S, T = this.T, x0 = S.p.x, z0 = S.p.z; let best = null; for (let r = 10; r <= 130 && !best; r += 10) { let bd = 12; for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8 + r * 0.13, x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r, b = this.T.bounds; if (b && !((b.minX ?? b.x0) + 40 < x && x < (b.maxX ?? b.x1) - 40 && (b.minZ ?? b.z0) + 40 < z && z < (b.maxZ ?? b.z1) - 40)) continue; if (T.ready && T.ready(x, z, 20) === false) continue; const e = 0.8, sl = Math.hypot(T.height(x + e, z) - T.height(x - e, z), T.height(x, z + e) - T.height(x, z - e)) / (2 * e); if (sl > 0.6 || T.surface(x, z, {}).type === 'rock' || this._around(x, z, 2).length) continue; const d = this._runout(x, z); if (d > bd) { bd = d; best = { x, z }; } } }
    if (!best) return this.toSafePoint(1); const e = 1.5, y = Math.atan2(-(T.height(best.x + e, best.z) - T.height(best.x - e, best.z)), T.height(best.x, best.z + e) - T.height(best.x, best.z - e)); this.safe.push({ ...best, yaw: y }); if (this.safe.length > 24) this.safe.shift(); return this.toSafePoint();
  }

  /* ---------- 安全点、倒带、存取 ---------- */
  /* 离地图边不到 m 米（或已经在外面）时，给出往里挪的位置和朝里的方向；离得远返回 null */
  _edge(x, z, m) { const b = this.T.bounds; if (!b) return null; const x0 = (b.minX ?? b.x0) + m, x1 = (b.maxX ?? b.x1) - m, z0 = (b.minZ ?? b.z0) + m, z1 = (b.maxZ ?? b.z1) - m; if (![x0, x1, z0, z1].every(Number.isFinite) || x1 < x0 || z1 < z0 || (x >= x0 && x <= x1 && z >= z0 && z <= z1)) return null; const q = { x: clamp(x, x0, x1), z: clamp(z, z0, z1) }; q.yaw = Math.atan2(q.x - x, -(q.z - z)); return q; }
  toSafePoint(back = 0) { // back = 1：跳过离当前位置太近的点
    const S0 = this.S; let i = this.safe.length - 1; if (back) while (i > 0 && Math.hypot(this.safe[i].x - S0.p.x, this.safe[i].z - S0.p.z) < 8) i--;
    while (i > 0 && this._edge(this.safe[i].x, this.safe[i].z, 20)) i--; // 贴着地图边的点不用：送回去马上又出界
    let s = this.safe[Math.max(0, i)]; { const q = this._edge(s.x, s.z, 20); if (q) s = this.safe[Math.max(0, i)] = q; } this.safe.length = Math.max(1, i + 1); const S = this.S = this._fresh(); S.time = S0.time; S.tick = S0.tick; S.odo = S0.odo; S.rideT = S0.rideT; S.finished = S0.finished; S.wasReady = false; this._near = null; this._put(S, s.x, s.z, s.yaw, 0); S.mode = 'ride'; S.graceT = 2; if (!this.T.ready) S.wasReady = true; this.emit('safepoint', { x: s.x, z: s.z }); this._cut('safepoint'); this._publish(); return s;
  }
  rewind(sec) { // 倒回 sec 秒前（最多约 12 s），返回实际倒回的秒数
    const t1 = this.S.time - sec; let s = null; while (this.ring.length) { s = this.ring.pop(); if (s.time <= t1) break; } if (!s) return 0; const d = this.S.time - s.time; this.S = clone(s); this.acc = 0; this._near = null; this.S.graceT = Math.max(this.S.graceT, 0.5); this.emit('rewind', { sec: d }); this._cut('rewind'); this._publish(); return d;
  }
  save() { return { S: clone(this.S), safe: clone(this.safe), acc: this.acc, assist: this.assist, style: this.style }; }
  load(o) { this.S = clone(o.S); this.safe = clone(o.safe); this.acc = o.acc || 0; this.style = STYLES[o.style] ? o.style : 'free'; this.setAssist(o.assist); this._near = null; this.ring = []; this._weather(); this._cut('load'); this._publish(); return this; }

  /* ---------- 公开状态 ---------- */
  _publish() {
    const S = this.S, o = this.state, P = this.P, B = P.body, ground = S.mode === 'ride' || S.mode === 'skate' || S.mode === 'ready' || S.mode === 'hike' || S.mode === 'lift';
    if (!S.out) poseStep(this, S, 0, false); const { p: bp, q, c: com } = S.out;
    o.pos = { ...bp }; o.vel = { ...S.v }; o.quat = { ...q }; o.cut = this.cuts || 0;
    o.angVel = S.mode === 'air' || S.mode === 'crash' || S.mode === 'getup' ? { ...(S.om || V()) } : mul(S.n, -S.w); o.edge = S.mode === 'air' ? 0 : S.th;
    const moving = S.sp > 0.5; o.slip = ground && moving ? S.beta : 0; const tr = ground && S.sp > 1.5;
    o.carve = tr && S.mode === 'ride' ? smooth(10 * DEG, 1.5 * DEG, Math.abs(S.beta)) * smooth(5 * DEG, 14 * DEG, Math.abs(S.th)) * (S.N > 0 ? 1 : 0) * smooth(0.03, 0.09, Math.abs(S.aP) / (S.sp * S.sp) * P.board.sidecut * Math.cos(S.th)) : 0; // 弧线远比刃的几何弧线直，说明没咬住
    o.switchStance = S.dir < 0; o.com = { ...com }; o.lean = { fore: S.mode === 'air' ? 0 : S.zeta, lateral: S.mode === 'air' ? 0 : S.phi };
    const leg = S.mode === 'air' ? S.legB.y : S.mode === 'ride' || S.mode === 'skate' ? S.h / Math.max(0.5, Math.cos(S.phi)) : S.mode === 'crash' ? len(S.legB) : 0.9; o.compress = clamp(1 - (leg - B.legMin) / (B.legStand - B.legMin), 0, 1);
    o.gForce = S.g2; const a = S.air || {}, on = S.mode === 'air'; o.air = { on, time: on ? a.t : 0, height: on ? Math.max(0, S.p.y - this.T.height(S.p.x, S.p.z)) : 0, spin: on ? a.spin : 0, flip: on ? a.flip : 0, roll: on ? a.roll : 0, grab: on ? a.grab : 0, tuck: on ? S.tuck : 0, landing: on && S.pred ? { x: S.pred.x, y: S.pred.y, z: S.pred.z, in: Math.max(0, S.pred.t - a.t) } : null };
    const sg = S.seg, K = sg.length, N = S.mode === 'ride' || S.mode === 'skate' ? S.N : S.mode === 'air' || S.mode === 'crash' ? 0 : B.mass * P.g; let nz = 0, tl = 0, al = 1e-6; for (let i = 0; i < K; i++) { al += sg[i].N; if (i >= K * 2 / 3) nz += sg[i].N; if (i < K / 3) tl += sg[i].N; }
    const t = smooth(-6 * DEG, 6 * DEG, S.th), right = N > 0 ? t : 0, left = N > 0 ? 1 - t : 0, reg = P.stance !== 'goofy', f = clamp(N / (B.mass * P.g), 0, 1); o.contact = { nose: clamp(nz / al * 2, 0, 1) * f, tail: clamp(tl / al * 2, 0, 1) * f, toe: reg ? right : left, heel: reg ? left : right, normalForce: N }; if (S.pk) { const e = clamp(Math.abs(S.pk), 0, 1), c = o.contact; c.nose = lerp(c.nose, S.pk > 0 ? f : 0, e); c.tail = lerp(c.tail, S.pk < 0 ? f : 0, e); }
    const sn = S.sn, r = cross(S.t, S.n), vr = dot(S.v, r), len1 = P.board.effEdge * Math.abs(Math.sin(S.beta)) + P.board.waist * 0.5, rate = S.N > 0 && sn && ground ? (sn.depth > 0.03 ? sn.rhop : sn.rho) * S.e * len1 * S.sp * (0.12 + 0.88 * Math.abs(Math.sin(S.beta))) * 0.5 : 0;
    const sd = Math.abs(vr) > 0.3 ? Math.sign(vr) : -Math.sign(S.th) || 1; o.spray = { rate: Math.min(rate, 60), dir: norm(add(add(mul(S.v, 0.5 / Math.max(1, S.sp)), mul(r, sd * 0.7)), mul(S.n, 0.55))), side: sd };
    o.penetration = S.mode === 'ride' || S.mode === 'skate' ? S.e : 0; o.mode = S.finished && (S.mode === 'ride' || S.mode === 'skate') ? 'finish' : S.mode; o.crash = S.crash ? { kind: S.crash.kind, why: S.crash.why, impulse: S.crash.impulse, dir: S.crash.dir, t: S.crash.t, speed: S.crash.speed, side: S.crash.side } : null;
    o.speed = S.sp; o.time = S.time; o.look = { yaw: S.look.yaw, pitch: S.look.pitch }; o.surface = S.surf; o.normal = S.mode === 'air' ? { ...this.T.normal(S.p.x, S.p.z, V()) } : { ...S.n }; /* 空中给板正下方雪面的朝向 */ o.heading = Math.atan2(S.t.x, -S.t.z); o.charge = S.charge; o.windup = { spin: S.wind, flip: S.windF }; o.catchRisk = S.mode === 'ride' ? S.catchRisk : 0; o.dive = S.dive; o.fast = !!S.fast; /* 冲跳台太快，该收一点 */ o.hand = S.hand > 0; o.balance = S.bal; o.brake = S.brk; o.crouch = S.leg0; o.radius = S.sp > 1 && Math.abs(S.aP) > 0.3 ? S.sp * S.sp / S.aP : Infinity; o.skate = S.mode === 'skate' ? { phase: S.drv.ph, push: S.drv.ph < 0.5 && S.skateF > 0 } : null; { const d = S.drv, on = d.kind && (S.mode === 'ride' || S.mode === 'skate') && d.on > 0.05; o.pump = on ? { kind: d.kind, phase: d.kind === 'tuck' ? 0 : d.ph, power: clamp(d.on, 0, 1), side: d.kind === 'pump' ? d.side : 0 } : null; } o.hint = (S.mode === 'ride' || S.mode === 'skate' || S.mode === 'ready') && S.hintT > 0 && !S.finished ? 'walk' : null; o.hike = null; if (S.mode === 'hike') walkPublish(this, S, o); o.lift = S.lift && S.mode === 'lift' ? { id: S.lift.id, d: S.lift.d } : null; o.waiting = !S.wasReady; o.odometer = S.odo; o.up = S.mode === 'getup' ? S.modeT / S.up.D : 0; o.wind = this.windAt(S); publishMove(this, S, o);
  }
}
