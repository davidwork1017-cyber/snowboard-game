/* 带动作的飞行。重心照旧走抛物线；这里只管身体怎么转。
   离地时把转动量 Λ（角动量大小）定死，之后每一刻的转速都是 Λ ÷ 当时姿势的转动惯量：收紧就快，展开就慢，空中不会凭空多出转动。
   转动的“路线”按动作给定（绕竖轴、绕横轴、或歪着身子转），走多快由上面那条决定；快落地前板先慢下来，差的角度由上下身的扭转吸收。
   落点的坡面在变，路线的终点一直跟着新的预测走，所以板落下来正好贴着坡、朝着滑行方向。 */
import { V, add, sub, mul, mad, dot, cross, len, norm, clamp, lerp, smooth, wrap, tangent, qmul, qconj, qrot, qvec, qaxis, qbasis, qnorm, qslerp } from './vec.js';
import { rotvec } from './pose.js';
import { landSpot } from './predict.js';

const DEG = Math.PI / 180, X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
export const FLY = {
  Lspin: 20, Lflip: 62, // 起跳时最多能带走多少角动量 kg·m²/s（乘流派倍率）【估计：高手平地 360 约 0.6–0.7 s】
  tail: 0.05, // 提前多少秒转完
  ramp: 0.09, // 离地后板跟上身体转动要多久 s
  open: 0.35, tight: 1, // 收身程度的范围
  normRate: 3.2, // 落点坡面变化时，姿态跟过去的最快角速度 rad/s
};
const Lmax = (P) => ({ s: FLY.Lspin * P.push.Lspin / 13.5, f: FLY.Lflip * P.push.Lflip / 46 });
const Isp = (P, u) => lerp(P.body.Ispin[1], P.body.Ispin[0], u), Ifl = (P, u) => lerp(P.body.Iflip[1], P.body.Iflip[0], u);
const amount = (half, flip, tilt) => [Math.PI * Math.abs(half), 2 * Math.PI * Math.abs(flip) + (tilt ? tilt * DEG * 1.6 : 0)];
/* 走完一份转动需要的 ∫：|L| = σ̇ · hypot(As·Is, Af·If) */
const load = (P, A, u) => Math.hypot(A[0] * Isp(P, u), A[1] * Ifl(P, u)) || 1e-3;
const limit = (P, A) => { const l = Lmax(P), s = A[0] * Isp(P, 0.7), f = A[1] * Ifl(P, 0.7), q = Math.hypot(s, f) || 1; return 1 / Math.sqrt((s / q / l.s) ** 2 + (f / q / l.f) ** 2); };

/* 这个动作在当前流派下至少要多久滞空：表里的下限和角动量算出来的取大 */
export function needTime(sim, m) {
  const c = sim._need ||= {}; if (c[m.id]) return c[m.id]; const a = m.air; if (!a) return 0; const P = sim.P, A = amount(a.half, a.flip, a.tilt); let t = a.min; if (a.plant) return (c[m.id] = t); /* 手撑在沿口上，翻身的力矩由手给，不受起跳时那点角动量限制 */
  if (A[0] + A[1] > 0.1) t = Math.max(t, load(P, A, a.open ? 0.4 : 0.72) / (limit(P, A) * 0.9) + FLY.tail + FLY.ramp + 0.06); return (c[m.id] = t);
}

export function startFly(sim, S, m, M) {
  const P = sim.P, a = M.air, hop = M.ground, mid = !!m.mid, T = Math.max(0.25, S.pred.t - S.air.t);
  const F = m.fly = { half: a ? a.half : hop.half, flip: a ? a.flip : 0, tilt: a ? a.tilt : 0, axis: a && a.axis ? a.axis * DEG : 0, grab: a ? a.grab : 0, tw: a && a.tweak ? a.tweak : null, open: !!(a && a.open), hop: !!hop, sig: 0, L: 0, tail: m.wall ? 0.2 : FLY.tail + (a && (a.flip || a.tilt) && !mid && S.pred.tf ? clamp(S.pred.t - S.pred.tf, 0, 0.5) : 0) /* 墙面是斜着迎上来的，板先碰到，早点转完；翻的动作要在身子还让得开雪面的时候转完 */, T, t0: S.air.t, u: norm(S.n), nl: { ...S.pred.n }, f: null, e: 0, d0: null, D: S.dir, roll: 0, ang: 0 };
  if (a && a.plant && m.wall) plant(sim, S, m, F);
  if (mid) F.u = norm(qrot(S.q, Y));
  F.f = tangent(mid ? qrot(S.q, V(0, 0, -1)) : S.t, F.u); if (hop) F.roll = clamp(-S.phi * 0.85, -48 * DEG, 48 * DEG) * (F.half ? -1 : 1);
  aim(sim, S, m, F, 1); const A = amount(yawOf(m, F) / Math.PI, F.flip, F.tilt); if (A[0] + A[1] > 0.1) { // 按计划的收身曲线，算出刚好转完要多少角动量
    let q = 0; const n = 40, dt = (F.T - F.tail) / n; for (let k = 0; k < n; k++) { const t = (k + 0.5) * dt; q += smooth(0, FLY.ramp, t) * dt / load(P, A, plan(t, F.T)); } F.L = a && a.plant ? 1 / q : Math.min(1 / q, limit(P, A) * 1.08); if (sim.A.air < 0.5 && !m.perfect) F.L *= 1 - clamp(Math.abs(m.err) * 0.1, 0, 0.13); // 写实档：时机没踩准，劲没使满
  }
  F.d0 = qmul(qconj(target(m, F, 0)), S.q); S.air.t1 = 0;
}
/* 单手倒立：手撑在沿口上，沿管子方向的速度由手臂收掉，人在手的上方停一下，再推开落回墙面。
   重心走三段：离地 → 停在手上方（三次曲线，首尾速度接得上）→ 撑住 → 推开后照常抛物线 */
function plant(sim, S, m, F) {
  const T = sim.T, g = sim.P.g, h = Math.hypot(S.n.x, S.n.z) || 1, ox = -S.n.x / h, oz = -S.n.z / h, lx = -oz, lz = ox, va = S.v.x * lx + S.v.z * lz, t1 = clamp(S.v.y / g, 0.32, 0.48), t2 = t1 + 0.32, sh = va * t1 / 2;
  let x = S.p.x + lx * sh, z = S.p.z + lz * sh, k = 0; for (; k < 24; k++) { const a = T.height(x, z), b = T.height(x + ox * 0.12, z + oz * 0.12); if ((b - a) / 0.12 < 0.6) break; x += ox * 0.12; z += oz * 0.12; } x += ox * 0.12; z += oz * 0.12;
  const H = V(x, T.height(x, z), z), up = clamp(S.c.y + S.v.y * t1 / 2 - H.y, 0.6, 0.96), c1 = V(x - ox * 0.3, H.y + up, z - oz * 0.3), v1 = V(-ox * 0.25 + lx * va * 0.06, 0, -oz * 0.25 + lz * va * 0.06), v2 = V(-ox * 1.25 + lx * va * 0.25, -0.4, -oz * 1.25 + lz * va * 0.25), c2 = V(c1.x + (v1.x + v2.x) / 2 * (t2 - t1), c1.y + (v1.y + v2.y) / 2 * (t2 - t1), c1.z + (v1.z + v2.z) / 2 * (t2 - t1));
  F.plant = { t1, t2, k: [[S.c, S.v, c1, v1, 0, t1], [c1, v1, c2, v2, t1, t2]].map(([a, b, c, d, e, f]) => ({ a: { ...a }, b: { ...b }, c: { ...c }, d: { ...d }, e, f })) }; m.hand = H; const q = landSpot(sim, { v: v2, c: c2 }, c2); q.t += t2; F.plant.pred = q; F.plant.vl = V(v2.x, v2.y - g * (q.t - t2), v2.z); S.pred = { ...q }; F.T = q.t; F.nl = { ...q.n };
}
/* 撑着手的时候，重心和速度从曲线上取。返回 false = 已经推开 */
export function plantStep(S, F) {
  const P = F.plant, t = S.air.t - F.t0; if (!P || t >= P.t2) return false; const s = P.k[t < P.t1 ? 0 : 1], T = s.f - s.e, u = (t - s.e) / T, u2 = u * u, u3 = u2 * u, H = [2 * u3 - 3 * u2 + 1, (u3 - 2 * u2 + u) * T, 3 * u2 - 2 * u3, (u3 - u2) * T], D = [(6 * u2 - 6 * u) / T, 3 * u2 - 4 * u + 1, (6 * u - 6 * u2) / T, 3 * u2 - 2 * u], f = (K, k) => K[0] * s.a[k] + K[1] * s.b[k] + K[2] * s.c[k] + K[3] * s.d[k];
  S.c = V(f(H, 'x'), f(H, 'y'), f(H, 'z')); S.v = V(f(D, 'x'), f(D, 'y'), f(D, 'z')); return true;
}
const plan = (t, T) => 0.62 * smooth(0.02, 0.26, t) * smooth(T, T - 0.3, t) + 0.12;
/* 总共要转多少（带符号，右为正）：整半圈数，加上落地方向和离地方向的差 */
const yawOf = (m, F) => m.dir * Math.PI * F.half + F.e;

/* 落地时坡面朝哪、滑行方向朝哪 */
function aim(sim, S, m, F, k) {
  const n = S.pred.n; { const d = rotvec2(F.nl, n), l = len(d), mx = FLY.normRate * k; F.nl = l > mx ? norm(rotBy(F.nl, mul(d, mx / l))) : { ...n }; }
  const left = Math.max(0, S.pred.t - S.air.t), v = F.plant && S.air.t - F.t0 < F.plant.t2 ? F.plant.vl : V(S.v.x, S.v.y - sim.P.g * left, S.v.z), h = F.nl.y < 0.8 ? v : V(v.x, 0, v.z); const vl = tangent(h, F.nl), fe = tangent(turnTo(F.u, F.nl, F.f), F.nl); if (Math.hypot(S.v.x, S.v.z) < 1 && F.nl.y > 0.8) return;
  let e = -Math.atan2(dot(cross(fe, mul(vl, F.D)), F.nl), dot(fe, mul(vl, F.D))); if (Math.abs(e) > 115 * DEG && !F.half) e -= Math.sign(e) * Math.PI; if (F.half && Math.abs(e) > 100 * DEG) e -= Math.sign(e) * Math.PI; const de = wrap(e - F.e); F.e += k >= 1 ? de : clamp(de, -2.5 * k, 2.5 * k);
}
const rotvec2 = (a, b) => { const c = cross(a, b), s = len(c); return s < 1e-6 ? V() : mul(c, Math.atan2(s, dot(a, b)) / s); }, rotBy = (v, r) => qrot(qvec(r), v), turnTo = (a, b, v) => rotBy(v, rotvec2(a, b));

/* 进度 s（0–1）时身体该在的姿态 */
function target(m, F, s) {
  const w = s * s * (3 - 2 * s), r = rotvec2(F.u, F.nl), u = norm(rotBy(F.u, mul(r, w))), f = tangent(rotBy(F.f, mul(r, w)), u); let q = qbasis(cross(f, u), u, mul(f, -1));
  if (F.hop && F.roll) q = qmul(q, qaxis(Z, -F.roll * smooth(0.05, 0.95, s)));
  const yaw = -yawOf(m, F) * s; if (F.flip) { const ax = F.axis ? norm(add(mul(X, Math.cos(F.axis)), mul(Z, -m.dir * Math.sin(F.axis)))) : X; q = qmul(q, qaxis(ax, -F.flip * F.D * 2 * Math.PI * s)); }
  if (F.tilt) { const b = Math.sin(Math.PI * s) ** 2 * F.tilt * DEG, ax = norm(V(0.8 * F.D, 0, -m.dir * F.D * 0.6)); q = qmul(q, qaxis(ax, b)); }
  return yaw ? qmul(q, qaxis(Y, yaw)) : q;
}

export function flyStep(sim, S, m, dt) {
  const { P } = sim, F = m.fly, a = S.air, t = a.t - F.t0, left = Math.max(0.01, S.pred.t - a.t), keep = S.q; aim(sim, S, m, F, dt); const yaw = yawOf(m, F), A = amount(yaw / Math.PI, F.flip, F.tilt), rem = 1 - F.sig, go = left - F.tail, lf = Math.max(0.01, left - F.tail + FLY.tail);
  /* 收多紧：剩下的角度要在剩下的时间里转完 */
  let want = F.open ? 0 : F.grab || F.tw ? 0.75 : 0.45; if (F.L) { const o = Math.min(0.14, 0.5 * Math.max(go, 0)); let lo = 0, hi = 1; for (let k = 0; k < 6; k++) { const u = (lo + hi) / 2, q = F.L * (Math.max(0, go - o) / load(P, A, u) + o / load(P, A, Math.min(u, 0.35))); if (q < rem) lo = u; else hi = u; } want = Math.max(FLY.open * 0.3, (lo + hi) / 2); }
  if (left < 0.16) want = Math.min(want, 0.35); S.tuck += clamp(want - S.tuck, -P.air.shapeRate * dt, P.air.shapeRate * dt);
  let rate; if (F.L) { rate = F.L / load(P, A, S.tuck) * smooth(0, FLY.ramp, t); rate = Math.min(rate, 1.6 * rem / Math.max(0.02, lf)); } else rate = Math.max(0, Math.min(1.6 * rem / Math.max(0.02, lf), 1.5 / F.T)); F.sig = Math.min(1, F.sig + rate * dt);
  /* 离地那一刻的姿态和计划有差（立着刃、歪着身子），用前半程慢慢收掉 */
  const k = 1 - smooth(0, Math.min(0.55, 0.6 * F.T), t), d = rotvec(F.d0); let q = target(m, F, F.sig); if (k > 0) q = qmul(q, qvec(mul(d, k))); q = qnorm(q);
  const om = mul(rotvec(qmul(q, qconj(keep))), 1 / dt), l = len(om), lim = 15; if (l > lim) q = qnorm(qmul(qvec(mul(om, lim * dt / l)), keep)); S.q = q; S.om = l > lim ? mul(om, lim / l) : om;
  a.spin = m.dir * Math.PI * F.half * F.sig + F.e * F.sig; a.flip = 2 * Math.PI * F.flip * F.sig; a.roll = F.tilt ? F.tilt * DEG * Math.sin(Math.PI * F.sig) : 0; if (F.half) m.ang = F.sig;
  m.phase = Math.max(m.phase, lerp(m.cut[0], m.cut[1], clamp(t / Math.max(0.1, t + left), 0, 1))); m.dur = t + left; m.T = m.dur;
  /* 抓板、板的摆幅：四肢动作，不产生转动 */
  const on = smooth(0.08, 0.26, t) * smooth(0.14, 0.34, left); a.grab = F.grab && t > 0.1 && left > 0.14 ? F.grab : 0; if (a.grab) { a.grabT += dt; a.grabs[a.grab] += dt; }
  const w = F.tw || {}; F.adj = { yaw: (w.yaw || 0) * DEG * on, pitch: (w.pitch || 0) * DEG * on, roll: (w.roll || 0) * DEG * on };
}
