/* 起跳、空中、落地。空中只有重力和风阻；角动量守恒，玩家只能改变姿势（转动惯量）和用上下身反拧微调板面。 */
import { V, add, sub, mul, mad, dot, cross, len, norm, clamp, lerp, smooth, wrap, tangent, rot, qmul, qconj, qrot, qvec, qaxis, qbasis, qnorm, qslerp } from './vec.js';
import { DEG } from './params.js';
import { groundNormal } from './ride.js';
import { boardPos } from './pose.js';
import { landSpot } from './predict.js';
import { flyStep, plantStep } from './fly.js';
import { moveTakeoff, moveAir, moveLand } from './moves.js';

export const PRESS = 13 * DEG; // 压板时板抬起的角度
/* 滑行时的板姿态（含立刃）：x 右、y 上、z 后 */
export function boardQuat(S) {
  const r = cross(S.t, S.n), c = Math.cos(S.th), s = Math.sin(S.th);
  let u = add(mul(S.n, c), mul(r, s)), t = S.t; const rb = add(mul(r, c), mul(S.n, -s));
  if (S.pk) { const a = S.pk * PRESS, ca = Math.cos(a), sa = Math.sin(a), t1 = add(mul(t, ca), mul(u, -sa)); u = add(mul(u, ca), mul(t, sa)); t = t1; } // 压板：以着雪那头为支点，另一头抬起来
  return qbasis(rb, u, mul(t, -1));
}
export const comOf = (S) => { const r = cross(S.t, S.n), h = S.h; return mad(mad(mad(S.p, S.n, h), r, h * Math.tan(clamp(S.phi, -1.3, 1.3))), S.t, h * Math.tan(clamp(S.zeta, -1, 1))); };

const inertia = (P, tuck) => { const b = P.body; return [lerp(b.Iflip[1], b.Iflip[0], tuck), lerp(b.Ispin[1], b.Ispin[0], tuck), lerp(b.Iflip[1], b.Iflip[0], tuck) * 1.06]; };
/* 世界角速度 = Q I⁻¹ Qᵀ L */
export function omegaOf(P, S) { const I = inertia(P, S.tuck), l = qrot(qconj(S.q), S.L); return qrot(S.q, V(l.x / I[0], l.y / I[1], l.z / I[2])); }

/* 抛物线预测落点：返回 {t, x, y, z, n}。步长随高度放大。skip 秒以内碰到的不算：刚蹬离雪面时板还擦着起伏，不是真的落地 */
export function predictLanding(sim, S, skip = 0) {
  const T = sim.T, g = sim.P.g; let t = 0; const px = S.p.x, py = S.p.y, pz = S.p.z, v = S.v; let gap = py - T.height(px, pz);
  for (let i = 0; i < 40; i++) {
    const st = clamp(gap * 0.1, 0.04, 0.35); t += st;
    const x = px + v.x * t, z = pz + v.z * t, y = py + v.y * t - g * t * t / 2; gap = y - T.height(x, z);
    if (gap <= 0 && t < skip) { gap = 0; continue; }
    if (gap <= 0) { t += clamp(gap / Math.max(1, Math.hypot(v.x, v.y - g * t, v.z)), -st, 0); break; }
  }
  const x = px + v.x * t, z = pz + v.z * t, l = Math.hypot(v.x, v.z) || 1, gd = groundNormal(T, x, z, v.x / l, v.z / l, 0.8);
  return { t, x, y: gd.h, z, n: gd.n };
}

/* 沿当前方向再贴地走 tau 秒后起跳，离地速度 vp（垂直雪面），能飞多久。只看高度剖面，用来挑起跳时机 */
export function airtimeAt(sim, S, tau, vp) {
  const T = sim.T, g = sim.P.g, l = Math.hypot(S.v.x, S.v.z); if (l < 1) return 0; const dx = S.v.x / l, dz = S.v.z / l, sp = len(S.v), at = (s) => T.height(S.p.x + dx * s, S.p.z + dz * s), s0 = l * tau, y0 = at(s0), m = (y0 - at(s0 - 0.7)) / 0.7, c = 1 / Math.sqrt(1 + m * m), vh = sp * c - vp * m * c, vy = sp * m * c + vp * c;
  for (let t = 0.1; t < 2.6; t += 0.08) if (y0 + vy * t - g * t * t / 2 < at(s0 + vh * t)) return t - 0.04; return 2.6;
}

/* 收紧身体最多能转 hi，打算转多少。转得完半圈就补到刚好半圈；再短一点，差多少落地时板身再拧回来；离半圈太远就顺着朝前收住。
   中间那一小段过渡得快，因为停在 90° 上下就是横着落地 */
const spinAim = (hi) => hi < 50 * DEG ? hi : lerp(lerp(50, 60, smooth(50 * DEG, 75 * DEG, hi)), lerp(140, 183.6, smooth(85 * DEG, 120 * DEG, hi)), smooth(72 * DEG, 86 * DEG, hi)) * DEG;

export function takeoff(sim, S, inp, jumped) {
  const { P, A } = sim, n = S.n, t = S.t, r = cross(t, n);
  const far = S.out && S.off && len(S.off.c) > 0.2, com = far ? mad(S.out.c, S.v, P.step) : comOf(S), q = boardQuat(S); S.p = boardPos(sim, S);
  if (far) { S.off.c = V(); S.off.cv = V(); S.relR = S.relV ? sub(S.relV, S.off.pv) : S.relR; } // 刚冲过尖棱，身体还没跟上坡面：空中就从看得见的位置接着算
  S.mode = 'air'; S.modeT = 0; S.c = com; S.q = q; S.legB = qrot(qconj(q), sub(com, S.p)); S.adj = { yaw: 0, pitch: 0, roll: 0 };
  S.tuck = 0.35; S.held = false;
  S.air = { wall: S.n.y < 0.8 && S.v.y > 1 ? { x: S.n.x, z: S.n.z } : null /* 从陡墙上冲出去的 */, t: 0, jumped: !!jumped, charge: Math.min(1, S.pushK), spin: 0, flip: 0, roll: 0, y0: S.p.y, top: 0, v0: len(S.v), x0: S.p.x, z0: S.p.z, grab: 0, grabT: 0, grabs: [0, 0, 0, 0, 0, 0], d0: S.dir };
  const I = inertia(P, 0.35), done = S.launch ? 1 : clamp(0.45 + 0.55 * dot(S.v, n) / ((S.popV || P.push.speed) * S.pushK || 1), 0.45, 1), k = jumped ? S.pushK * done : P.push.passive; // 蹬到一半雪面就没了，只算做完的那部分
  // 预转：地面上蓄好的扭转在离地瞬间变成角动量，之后不再增加
  const lead = mul(t, S.dir), side = cross(lead, n); // 行进方向和它的右侧
  let Lsp = S.wind * P.push.Lspin * k + S.w * I[1] * 0.7;
  let Lfl = S.windF * P.push.Lflip * k; // 正 = 前空翻
  // 没有翻的意图时，起跳瞬间踩出一点转动，让身体到落点时正好垂直于坡面（借地面反力，属于真实动作）
  const pr = predictLanding(sim, S, jumped && dot(S.v, n) > 0.8 ? 0.15 : 0); S.pred = pr; let match = V();
  // 滞空明显不够翻完一圈、转完半圈，人就不会使那么大的劲：翻改成不翻，转多少见 spinAim（写实档不管）
  if (A.air > 0.5) { const tf = pr.t * 0.93, need = 2 * Math.PI * inertia(P, 1)[0], can = Math.abs(Lfl) * tf; if (can < need * 0.92) { Lfl = 0; S.windF = 0; }
    const hi = Math.abs(Lsp) / inertia(P, 1)[1] * tf; if (Math.abs(S.wind) > 0.15 && hi < Math.PI) Lsp *= spinAim(hi) / Math.max(hi, 0.01); }
  const outw = -((pr.x - S.p.x) * n.x + (pr.z - S.p.z) * n.z) / Math.max(0.1, Math.hypot(n.x, n.z)), ln = pr.n.y > 0.8 && outw > -0.8 && outw < 1 ? n : pr.n; // 预测点只是擦着沿口的，也按落回墙上准备
  const back = n.y < 0.75 && outw < 1;
  if (Math.abs(S.windF) < 0.15) {
    const nl = back ? ln : pr.n, bu = back ? qrot(q, V(0, 1, 0)) : n /* 陡墙上立着刃离地，板面本来就歪着，要按板面算 */, ax = cross(bu, nl), sa = len(ax), an = Math.atan2(sa, dot(bu, nl));
    if (sa > 1e-4) match = mul(ax, Math.min(1.7, an / Math.max(0.35, pr.t)) / sa * I[0] * (0.25 + 0.75 * A.air));
  }
  // 从陡墙上飞出去：带一点转身，落回墙上时板头正好朝着下来的方向（上去和下来的方向不同，直着飞会横着落）
  if (back && Math.abs(S.wind) < 0.15 && pr.t > 0.35) {
    const v1 = tangent(V(S.v.x, S.v.y - P.g * pr.t, S.v.z), ln), b1 = tangent(lead, ln); let e = -Math.atan2(dot(cross(b1, v1), ln), dot(b1, v1)); if (Math.abs(e) > 115 * DEG) e -= Math.sign(e) * Math.PI; // 转得太多就直接倒滑落地
    Lsp = clamp(e / pr.t, -P.lip.turn, P.lip.turn) * I[1] * lerp(0.35, P.lip.aim, smooth(0, 0.8, A.air)); // 板面斜着，转动有一部分落在别的轴上，所以要多给一点
  }
  // 前空翻 = 绕右轴向前倒：rot(up, side, −角) 让头朝前
  S.L = add(add(mul(n, -Lsp), mul(side, -Lfl)), match);
  if (Math.abs(S.windF) >= 0.15 && Math.abs(S.wind) > 0.15) S.L = rot(S.L, lead, 0.25 * Math.sign(S.wind) * Math.abs(S.windF)); // 同时预转和翻：离轴
  // 腿接着离地前的伸缩速度走：板相对重心的速度，减去身体转动带来的那部分
  if (S.relR && S.time - S.hitT < 0.03) { const l = len(S.relR); if (l > 3) S.relR = mul(S.relR, 3 / l); } // 板刚被石头挤开的那一下，位置差算出来的速度会很大，腿收不了这么快
  S.om = omegaOf(P, S); S.legV = mul(qrot(qconj(q), sub(mul(S.relR || V(), -1), cross(S.om, sub(com, S.p)))), 1);
  S.w = 0; S.phiV = S.zetaV = 0; S.free = 0; S.pushK = 0; S.launch = false; S.pushT = 0; S.keepC = !jumped && inp && inp.jump ? Math.max(S.charge, S.peakC) : 0; S.holdW = S.peakC = 0; S.keepW = S.wind; S.keepF = S.windF; S.wind = S.windF = 0; S.charge = 0; // 蓄着力被小包颠起来：落地接着用。腿一伸蓄力就掉，所以记的是最近的峰值
  S.pk = S.pkV = 0; moveTakeoff(sim, S, !!jumped); // 有预约的动作：从这里接管身体的转动
  sim.emit('takeoff', { speed: S.air.v0, vy: S.v.y, jumped: !!jumped, charge: S.air.charge, x: S.p.x, z: S.p.z, pred: pr.t });
}

/* 没有动作时的空中姿势：按住和旋转同向的键、抓板或下蹲 = 收身；反向 = 展开 */
function airPose(sim, S, inp, dt, left) {
  const { P, A } = sim, AR = P.air, a = S.air;
  const om = omegaOf(P, S), up = qrot(S.q, V(0, 1, 0)), rt = qrot(S.q, V(1, 0, 0));
  const spin = -dot(om, up), flip = -dot(om, rt) * a.d0; // 右转、前翻为正
  const act = Math.max(Math.abs(spin) > 0.6 ? inp.spin * Math.sign(spin) : 0, Math.abs(flip) > 0.6 ? inp.flip * Math.sign(flip) : 0, inp.grab ? 0.65 : 0, inp.crouch * 0.8);
  const opp = Math.min(Math.abs(spin) > 0.6 ? inp.spin * Math.sign(spin) : 0, Math.abs(flip) > 0.6 ? inp.flip * Math.sign(flip) : 0);
  let want = opp < -0.2 ? 0 : 0.35 + 0.65 * Math.max(0, act);
  if (A.air > 0.5 && opp >= -0.2) want = lerp(want, planTuck(sim, S, spin, flip, left, want), A.air); // 辅助：替玩家算好什么时候展开
  if (left < 0.16) want = Math.min(want, 0.35);
  S.tuck += clamp(want - S.tuck, -AR.shapeRate * dt, AR.shapeRate * dt);
  // 抓板
  a.grab = inp.grab && left > 0.12 && a.t > 0.08 ? inp.grab : 0; if (a.grab) { a.grabT += dt; a.grabs[a.grab] += dt; }
  /* 转动：角动量 L 不变 */
  const w = omegaOf(P, S), qm = qnorm(qmul(qvec(mul(w, dt / 2)), S.q)), keep = S.q; S.q = qm; const w2 = omegaOf(P, S); S.q = qnorm(qmul(qvec(mul(w2, dt)), keep));
  a.spin += -dot(w2, up) * dt; a.flip += -dot(w2, rt) * a.d0 * dt; a.roll += dot(w2, qrot(S.q, V(0, 0, -1))) * dt; S.om = w2;
  /* 眼看要头朝下着地：四肢反向划动，把身体尽量翻到肩背先着雪。靠的是分段反向转动，总角动量不变，所以最多也就每秒两三弧度，来不及就还是会栽 */
  if (left < 1 && a.t > 0.3) { const nn = S.pred.n, wl = len(w2), ax = wl > 1e-3 ? mul(w2, 1 / wl) : V(0, 1, 0), upE = rot(up, ax, wl * left), cu = dot(upE, nn), k = smooth(0.2, -0.3, cu) * smooth(1, 0.7, left); if (k > 0) { let t = cross(upE, nn); if (len(t) < 0.05) t = rt; S.q = qnorm(qmul(qvec(mul(norm(t, rt), AR.bail * k * dt)), S.q)); } }
}

export function airStep(sim, S, inp, dt) {
  const { P, A } = sim, AR = P.air, a = S.air; a.t += dt;
  // 每 0.05 s 更新一次落点预测
  if ((S.tick % 12) === 0 || !S.pred) { const F = S.mv && S.mv.fly; if (F && F.plant && a.t - F.t0 < F.plant.t2) S.pred = { ...F.plant.pred }; else { S.pred = F ? landSpot(sim, S) : predictLanding(sim, S); S.pred.t += a.t; } }
  const left = Math.max(0.02, S.pred.t - a.t);
  moveAir(sim, S, inp, left); const fly = S.mv && S.mv.fly; if (fly) flyStep(sim, S, S.mv, dt); else airPose(sim, S, inp, dt, left);
  /* 板相对身体的小幅调整（反拧、抬腿），总角动量仍为 0 变化 */
  const n = S.pred.n, bn = qrot(S.q, V(0, 1, 0)), nl = qrot(qconj(S.q), n), hv = n.y < 0.8 ? tangent(V(S.v.x, S.v.y - P.g * left, S.v.z), n, V(S.v.x, 0, S.v.z)) : V(S.v.x, 0, S.v.z) /* 落回陡墙：按贴着墙面往下滑的方向摆板，不按水平方向 */, sp = Math.max(len(hv) > 0.99 && n.y < 0.8 ? Math.hypot(S.v.x, S.v.y - P.g * left, S.v.z) : 0, Math.hypot(S.v.x, S.v.z));
  let ty = 0, tp = 0, tr = 0; const near = smooth(0.75, 0.2, left);
  if (dot(bn, n) > 0.5) {
    tp = clamp(Math.atan2(nl.z, nl.y), -AR.tiltMax, AR.tiltMax) * near * (0.35 + 0.65 * A.air); tr = clamp(-Math.atan2(nl.x, nl.y), -AR.tiltMax, AR.tiltMax) * near * (0.35 + 0.65 * A.air);
    if (sp > 1.5) { const vl = qrot(qconj(S.q), hv); let e = Math.atan2(vl.x, -vl.z); if (e > Math.PI / 2) e -= Math.PI; if (e < -Math.PI / 2) e += Math.PI; if (Math.abs(e) < 65 * DEG) ty = clamp(e, -AR.twistMax, AR.twistMax) * near * A.air; tr = clamp(tr + Math.sign(vl.x) * 11 * DEG * smooth(15 * DEG, 40 * DEG, Math.abs(Math.abs(Math.abs(Math.atan2(vl.x, -vl.z)) - Math.PI / 2) - Math.PI / 2)) * near * A.air, -AR.tiltMax, AR.tiltMax); /* 板横着落地时，把拖后的刃压低，别让前刃先吃雪 */ }
  }
  if (fly) { ty = ty * (1 - (fly.half || fly.flip ? smooth(0.3, 0.1, left) : 0)) * (left < 0.3 ? 1 : 0) + fly.adj.yaw; tp = (left < 0.3 && !fly.hop ? tp : 0) + fly.adj.pitch; tr = (left < 0.3 && !fly.hop ? tr : 0) + fly.adj.roll; }
  else if (Math.abs(inp.steer) > 0.1) ty = clamp(ty + inp.steer * 16 * DEG, -AR.twistMax, AR.twistMax);
  const J = S.adj, mv = (k, v, rate) => { J[k] += clamp((v - J[k]) * 8, -rate, rate) * dt; };
  mv('yaw', ty, AR.twistRate); mv('pitch', tp, AR.tiltRate); mv('roll', tr, AR.tiltRate);
  /* 质心走抛物线 */
  const wind = sim.windAt(S), rel = V(wind.x - S.v.x, -S.v.y, wind.z - S.v.z), kd = 0.5 * P.rhoAir * AR.cda * len(rel) / P.body.mass;
  const acc = V(rel.x * kd, rel.y * kd - P.g, rel.z * kd);
  if (!(fly && plantStep(S, fly))) { S.c = mad(mad(S.c, S.v, dt), acc, dt * dt / 2); S.v = mad(S.v, acc, dt); }
  // 腿：空中收起，落地前伸出去接雪。板和小腿有质量，肌肉力有限，所以伸缩的加速度、速度、行程都有上限
  const reach = lerp(P.body.legStand, P.body.legMax * 0.985, A.soak * smooth(0.85, 0.7, S.pred.n.y)); // 落回陡墙：弧面马上要压上来，腿伸得更直，多留点行程
  const lt = lerp(reach, lerp(AR.legOpen, AR.legTuck, S.tuck), smooth(0.22, 0.55, left)), pop = pull => (pull && a.t < 0.4 ? 1 : left < 0.45 ? 0.7 : 0);
  const pull = a.jumped ? AR.ollie * a.charge * Math.sin(Math.PI * clamp(a.t / (a.t + left), 0, 1)) * smooth(0.1, 0.4, left + 0.15 * (a.t < 0.2)) : 0; // ollie：起跳后提膝把板带上来，落地前放下
  legStep(P, S, V(0, Math.max(P.body.legCrouch - 0.05, lt - pull), 0), pop(pull), dt);
  S.p = sub(S.c, qrot(S.q, S.legB)); a.top = Math.max(a.top, S.p.y - sim.T.height(S.p.x, S.p.z)); a.maxY = Math.max(a.maxY || -1e9, S.p.y);
  S.aN += (0 - S.aN) * (1 - Math.exp(-dt / 0.03)); S.aF *= Math.exp(-dt / 0.035); S.N = 0;
  if (a.t > 0.03) touch(sim, S, inp);
}

/* 腿的伸缩：临界阻尼跟随目标长度，加速度不超过肌肉力 ÷ 板和小腿的质量 */
export function legStep(P, S, tgt, pop, dt) { // pop：起跳后提膝，板尾回弹也帮着往上送
  const w = P.air.legFreq * (1 + 0.5 * pop), M = P.air.legAcc * (1 + 1.1 * pop), vm = P.air.legVel, B = P.body; let a = mad(mul(sub(tgt, S.legB), w * w), S.legV, -2 * w), l = len(a); if (l > M) a = mul(a, M / l);
  let v = mad(S.legV, a, dt), s = len(v); if (s > vm) v = mul(v, Math.max(vm / s, 1 - 60 * dt / s)); // 离地瞬间腿可能比上限快，按有限的减速度收住
  const L = len(S.legB), hi = B.legMax, lo = B.legMin; if (L > hi || L < lo) { const u = mul(S.legB, 1 / (L || 1)), vr = dot(v, u); if (L > hi ? vr > 0 : vr < 0) v = mad(v, u, -Math.sign(vr) * Math.min(Math.abs(vr), 80 * dt)); } // 膝盖伸到头、压到底，也用有限的减速度收住，不硬截
  { const d = sub(v, S.legV), q = len(d), m = 70 * dt; if (q > m) v = mad(S.legV, d, m / q); } // 几种限制叠在一起，合力也不超过一条腿能给的
  S.legB = mad(S.legB, v, dt); S.legV = v;
}

/* 选收身程度，让落地时剩余的转角离整半圈（空翻为整圈）最近 */
function planTuck(sim, S, spin, flip, left, want) {
  const P = sim.P, main = Math.abs(flip) > 1.2 ? 'f' : Math.abs(spin) > 1 ? 's' : ''; if (!main) return want;
  const I0 = inertia(P, S.tuck), i = main === 'f' ? 0 : 1, rate = main === 'f' ? flip : spin, Lm = Math.abs(rate) * I0[i], step = main === 'f' ? 2 * Math.PI : Math.PI;
  let cur;
  if (main === 'f') { const up = qrot(S.q, V(0, 1, 0)), n = S.pred.n, ld = norm(V(S.v.x, 0, S.v.z), V(0, 0, -1)); cur = Math.atan2(dot(up, ld), up.y) - Math.atan2(dot(n, ld), n.y); cur *= Math.sign(rate); }
  else { const f = qrot(S.q, V(0, 0, -1)), hv = Math.atan2(S.v.x, -S.v.z); cur = wrap(Math.atan2(f.x, -f.z) - hv) * Math.sign(rate); }
  const lo = Lm / inertia(P, 0)[i] * left, hi = Lm / inertia(P, 1)[i] * left;
  // 从 cur 再转 d 到达 step 的整数倍，d 尽量落在 [lo, hi] 里
  let best = want, bc = 1e9;
  for (let k = 0; k <= 8; k++) { let u = k / 8; const d = cur + Lm / inertia(P, u)[i] * left, e = Math.abs(d - Math.round(d / step) * step), c = e + 0.12 * Math.abs(u - want); if (c < bc) { bc = c; best = u; } }
  return best;
}

export const airBoardQuat = (S) => qnorm(qmul(S.q, qmul(qaxis(V(0, 1, 0), -S.adj.yaw), qmul(qaxis(V(1, 0, 0), S.adj.pitch), qaxis(V(0, 0, 1), S.adj.roll)))));

function touch(sim, S, inp) {
  const T = sim.T, bq = airBoardQuat(S), f = qrot(bq, V(0, 0, -1)), hl = sim.P.board.effEdge / 2;
  const hc = T.height(S.p.x, S.p.z); let hit = S.p.y <= hc;
  if (S.mv && S.mv.fly && S.air.t < 0.4) { // 做动作时身子一离地就在转，板尾更容易蹭到台口：雪托板的速度慢慢加、慢慢收
    const F = S.mv.fly, need = clamp((hc + 0.004 - S.p.y) * 60, 0, 2.6); F.lift = (F.lift || 0) + clamp(need - (F.lift || 0), -30 / 240, 30 / 240);
    if (F.lift > 0) { const y = S.p.y + F.lift / 240, l1 = qrot(qconj(S.q), sub(S.c, V(S.p.x, y, S.p.z))); if (len(l1) > sim.P.body.legMin) { S.p.y = y; S.legB = l1; } }
    if (F.plant && S.air.t - F.t0 < F.plant.t1) return; // 手正撑上沿口，板擦着墙边上去
    const l = Math.hypot(S.v.x, S.v.z) || 1; const far = S.pred && S.pred.t - S.air.t > 0.35; /* 慢速过台口，板从沿上擦过去：腿收起来让一下 */ if ((S.air.t < 0.2 || far) && hc - S.p.y < 0.12 && dot(S.v, groundNormal(T, S.p.x, S.p.z, S.v.x / l, S.v.z / l).n) > (far ? -1.1 : -0.25)) return; hit = S.p.y <= hc;
  }
  if (S.air.t < 0.2 || hit) { // 刚离开台口时板尾还蹭着坡，只有真的往雪里去才算落地
    const l = Math.hypot(S.v.x, S.v.z) || 1, n = groundNormal(T, S.p.x, S.p.z, S.v.x / l, S.v.z / l).n;
    if (dot(S.v, n) > -0.25) { if (S.p.y >= hc || liftBoard(sim, S, hc)) return; hit = true; } // 雪把板托起来，腿跟着缩短
  }
  if (!hit && S.air.t > 0.12) for (const k of [hl, -hl]) if (S.p.y + f.y * k < T.height(S.p.x + f.x * k, S.p.z + f.z * k) - 0.01) hit = true;
  if (!hit && S.c.y < T.height(S.c.x, S.c.z) + 0.25) hit = true;
  if (hit) land(sim, S, bq, f, inp);
}

function liftBoard(sim, S, y) { // 腿已经压到底就返回 false，按落地算
  const a = S.air, r = a.lift = (a.lift || 0) + clamp(clamp((y - S.p.y) * 60, 0.2, 2.6) - (a.lift || 0), -60 / 240, 60 / 240); y = S.p.y + r / 240; // 从松雪里出来是慢慢冒出来的，托的速度也是渐渐加上去的
  const l0 = S.legB, l1 = qrot(qconj(S.q), sub(S.c, V(S.p.x, y, S.p.z))); if (len(l1) < sim.P.body.legMin) return false; S.p.y = y; S.legB = l1; const d = sub(S.legB, l0); if (dot(d, S.legV) < 0) S.legV = mul(S.legV, 0.5);
  if (y >= sim.T.height(S.p.x, S.p.z)) { S.legV = mad(S.legV, d, 240); a.lift = 0; } return true; // 出了雪面：雪托着板往上的速度留在腿上，由腿自己收住，不会突然停一下
}

export function land(sim, S, bq, f, inp) {
  const { P, A, T } = sim, L = P.land, B = P.body, a = S.air, hv = Math.hypot(S.v.x, S.v.z) || 1;
  const gd = groundNormal(T, S.p.x, S.p.z, S.v.x / hv, S.v.z / hv, 0.6), n = gd.n, up = qrot(bq, V(0, 1, 0)), vn = Math.max(0, -dot(S.v, n));
  if (a.wall && n.y < 0.95 && a.wall.x * n.x + a.wall.z * n.z > 0.1 * Math.hypot(a.wall.x, a.wall.z)) S.pipeT = S.time; // 又落回同一面墙
  const tilt = Math.acos(clamp(dot(up, n), -1, 1)), t = tangent(f, n), vt = mad(S.v, n, dot(S.v, n) * -1), sp = len(vt);
  const r = cross(t, n), D = dot(vt, t) < 0 ? -1 : 1, yaw = sp > 1.5 ? Math.abs(Math.atan2(dot(vt, r), Math.abs(dot(vt, t)))) : 0;
  const body = norm(sub(S.c, S.p), n), bz = Math.atan2(dot(body, t) * D, dot(body, n)), bl = Math.atan2(dot(body, r), dot(body, n)), rate = len(S.om || V());
  // 腿能吸收的法向速度：可用行程 × 可用减速度，松雪再垫一层
  const sn = sim._landSnow(S), room = Math.max(0.1, len(S.legB) - B.legMin) + Math.min(0.8, sn.depth) * L.snowAbsorb * A.tol, dec = (A.leg - n.y) * P.g * 0.86;
  const vcap = Math.sqrt(2 * dec * room) * (1 - 0.2 * Math.max(smooth(30 * DEG, 70 * DEG, Math.abs(bz)), smooth(15 * DEG, 50 * DEG, Math.abs(bl)))) /* 身子歪着，腿就使不上全力 */, rem = Math.sqrt(Math.max(0, vn * vn - vcap * vcap)), tol = A.tol, soft = sn.depth > 0.12 ? 1.15 : 1;
  const sv = (x, c, h, k) => x <= c ? 0 : x <= h ? (x - c) / (h - c) : 1 + (x - h) / (k - h); // 0 干净，1 扶地界线，2 摔倒界线
  const sevT = sv(tilt / (tol * soft), L.tiltClean, L.tiltHand, L.tiltCrash), sevY = sv(yaw / (tol * soft), L.yawClean, L.yawHand, L.yawCrash) * smooth(2, 6, sp) * (1 - 0.65 * smooth(3 * DEG, 12 * DEG, Math.sign(dot(vt, r)) * Math.asin(clamp(dot(qrot(bq, V(1, 0, 0)), n), -1, 1))) * smooth(6, 3.5, vn)); // 横着落但拖后的那条刃先着雪（刹车时颠起来的小跳），接着搓就行，不算卡刃
  const hopF = S.mv && S.mv.fly && S.mv.fly.hop; // 弹起换刃：本来就该立着刃落地
  const sevR = sv(vn / vcap, 1, L.legHand, L.legCrash), sevB = sv(Math.abs(bz) / tol, 18 * DEG, 36 * DEG, 58 * DEG), sevW = sv(rate / tol, 2.6, 5, 8.5), sevL = sv(Math.abs(bl) / Math.min(tol, 1.1), 34 * DEG, 48 * DEG, 60 * DEG);
  const lite = A.buffer * smooth(0.75, 0.45, vn / vcap) * smooth(0.55, 0.3, a.t) /* 小颠、小落差：脚踝和膝盖自己就把角度找平了 */, small = a.t < 0.28 && !a.jumped, worst = hopF ? Math.max(sevY, sevR, sevB, sevW, sv(tilt, 50 * DEG, 58 * DEG, 70 * DEG)) : Math.max(sevT, sevY, sevR, sevB, sevW, sevL), sev0 = lite > 0 && worst > 1 ? lerp(Math.max(worst, small ? 2 : 0), Math.min(worst, 1.3), lite) : small && tilt < 60 * DEG && Math.abs(bl) < 55 * DEG && Math.abs(bz) < 45 * DEG ? worst * 0.5 : small ? Math.max(worst, 2) : worst, slow = !a.jumped && len(S.v) < A.slowSafe * 0.75 && vn < vcap && tilt < 80 * DEG && Math.abs(bl) < 75 * DEG && Math.abs(bz) < 70 * DEG, sev = slow ? Math.min(sev0, 1.6) : sev0; // 走路一样快地磕下来，手一撑就回来了
  const kind = sev >= 2 ? 'crash' : sev >= 1 ? 'hand' : sev > 0.45 ? 'sketchy' : 'clean';
  const why = sevR === worst ? 'bottom' : sevL === worst ? 'tilt' : sevY >= Math.max(sevT, sevB, sevW) ? 'yaw' : sevB >= Math.max(sevT, sevW) ? (bz > 0 ? 'forward' : 'backward') : sevW >= sevT ? 'spin' : 'tilt';
  const quality = clamp(1 - sev / 2, 0, 1), air = { time: a.t, height: a.top, dist: Math.hypot(S.p.x - a.x0, S.p.z - a.z0), spin: a.spin, flip: a.flip, roll: a.roll, grab: a.grabs.indexOf(Math.max(...a.grabs)) * (a.grabT > 0.15 ? 1 : 0), grabTime: a.grabT, jumped: a.jumped, takeSwitch: a.d0 < 0, minor: a.t < 0.3 && !a.jumped };
  const ev = { quality, kind, why, vn, load: vn / vcap, fallHeight: vn * vn / (2 * P.g), rem, tilt, yaw, speed: sp, x: S.p.x, z: S.p.z, switch: D < 0, ...air };
  if (kind === 'crash') { // 姿态、重心、转速原样交给摔倒的刚体去算，不先摆成滑行姿势
    S.landT = S.time; S.lastAir = air; S.pred = null; moveLand(sim, S, kind); S.n = n; S.t = t; S.dir = D; S.phi = clamp(Math.atan2(dot(sub(S.c, S.p), r), 0.9), -1, 1); sim.emit('land', ev);
    return sim.crash(why === 'yaw' ? 'catch' : 'land', B.mass * Math.max(vn, sp * 0.3), S.v, why);
  }
  /* 接回滑行状态：质心、板、速度都连续 */
  S.n = n; S.t = t; S.dir = D; { const l = (S.c.x - S.p.x) * n.x + (S.c.y - S.p.y) * n.y + (S.c.z - S.p.z) * n.z, h0 = clamp(l + (S.p.y - T.height(S.p.x, S.p.z)) * n.y, 0.3, B.legMax), f = mad(S.p, n, l - h0); if (h0 > l) S.p = f; S.p.y = Math.max(S.p.y, T.height(S.p.x, S.p.z) - Math.min(sn.depth, 0.1)); } // 板头或板尾先着地时，板底中心还悬着，直接按踩平算，视觉上由姿态衔接转过去
  const d = sub(S.c, S.p), h = clamp(dot(d, n), 0.3, B.legMax); S.h = h; S.pen = S.mean = 0; S.leg0 = Math.max(B.legStand * 0.98, Math.min(h, B.legMax));
  S.hT = undefined; S.phi = clamp(Math.atan2(dot(d, r), h), -1, 1); S.zeta = clamp(Math.atan2(dot(d, t), h), -0.7, 0.7); S.phiV = S.zetaV = 0;
  const rb = qrot(bq, V(1, 0, 0)); S.th = clamp(-Math.asin(clamp(dot(rb, n), -1, 1)), -0.7, 0.7); S.thV = 0;
  S.w = clamp(-0.4 * dot(S.om || V(), n), -2.2, 2.2); S.bal = kind === 'hand' ? 0.4 : 1; S.c = mad(S.p, n, h); S.hv = Math.max(0, -dot(S.legV || V(), V(0, 1, 0))) * 0; S.free = 0; S.slam = 0; S.e = 0; S.beta = S.drift = S.tw = S.twV = 0; S.launch = false; S.brkSide = 0; S.pred = null; S.sn = null; S.landT = S.time; S.modeT = 0; S.mode = 'ride';
  // 板横着落地会被推着摆正，辅助档容许度更高：给一点初始立刃，避免立刻卡刃
  if (yaw > 6 * DEG && Math.abs(S.th) < 7 * DEG) S.th = -Math.sign(dot(vt, r)) * Math.max(Math.abs(S.th), 7 * DEG);
  S.air.on = false; S.lastAir = air;
  sim.emit('land', ev); moveLand(sim, S, kind);
  if (kind === 'hand') { S.hand = 0.6; S.v = mad(mul(vt, 0.9), n, dot(S.v, n)); }
  if (air.time > 0.25) sim.emit('trick', { ...air, kind, quality, switchLand: D < 0 });
}
