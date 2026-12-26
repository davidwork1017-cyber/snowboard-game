/* 起跳、空中、落地。空中只有重力和风阻；角动量守恒，玩家只能改变姿势（转动惯量）和用上下身反拧微调板面。照网页版 air.js。 */
#include "core.h"

namespace sbcore {
/* 滑行时的板姿态（含立刃）：x 右、y 上、z 后 */
Quat boardQuat(const Vec3& t0, const Vec3& n, double th, double pk) {
  const Vec3 r = cross(t0, n); const double c = jcos(th), s = jsin(th);
  Vec3 u = add(mul(n, c), mul(r, s)), t = t0; const Vec3 rb = add(mul(r, c), mul(n, -s));
  if (pk != 0) { const double a = pk * PRESS, ca = jcos(a), sa = jsin(a); const Vec3 t1 = add(mul(t, ca), mul(u, -sa)); u = add(mul(u, ca), mul(t, sa)); t = t1; } // 压板：以着雪那头为支点，另一头抬起来
  return qbasis(rb, u, mul(t, -1));
}
Vec3 comOf(const State& S) { const Vec3 r = cross(S.t, S.n); const double h = S.h; return mad(mad(mad(S.p, S.n, h), r, h * jtan(clampv(S.phi, -1.3, 1.3))), S.t, h * jtan(clampv(S.zeta, -1, 1))); }

namespace {
struct Iner { double a, b, c; };
Iner inertia(const Params& P, double tuck) { const auto& b = P.body; return {lerp(b.Iflip[1], b.Iflip[0], tuck), lerp(b.Ispin[1], b.Ispin[0], tuck), lerp(b.Iflip[1], b.Iflip[0], tuck) * 1.06}; }
/* 世界角速度 = Q I⁻¹ Qᵀ L */
Vec3 omegaOf(const Params& P, const State& S) { const Iner I = inertia(P, S.tuck); const Vec3 l = qrot(qconj(S.q), S.L); return qrot(S.q, V(l.x / I.a, l.y / I.b, l.z / I.c)); }
/* 收紧身体最多能转 hi，打算转多少。转得完半圈就补到刚好半圈；再短一点，差多少落地时板身再拧回来；离半圈太远就顺着朝前收住 */
double spinAim(double hi) { return hi < 50 * DEG ? hi : lerp(lerp(50, 60, smooth(50 * DEG, 75 * DEG, hi)), lerp(140, 183.6, smooth(85 * DEG, 120 * DEG, hi)), smooth(72 * DEG, 86 * DEG, hi)) * DEG; }

/* 选收身程度，让落地时剩余的转角离整半圈（空翻为整圈）最近 */
double planTuck(const Core& sim, const State& S, double spin, double flip, double left, double want) {
  const Params& P = sim.P; const int m = std::fabs(flip) > 1.2 ? 1 : std::fabs(spin) > 1 ? 2 : 0; if (m == 0) return want;
  const Iner I0 = inertia(P, S.tuck); const double rate = m == 1 ? flip : spin, Lm = std::fabs(rate) * (m == 1 ? I0.a : I0.b), step = m == 1 ? 2 * kPi : kPi;
  double cur;
  if (m == 1) { const Vec3 up = qrot(S.q, V(0, 1, 0)), n = S.pred.n, ld = norm(V(S.v.x, 0, S.v.z), V(0, 0, -1)); cur = jatan2(dot(up, ld), up.y) - jatan2(dot(n, ld), n.y); cur *= sgn(rate); }
  else { const Vec3 f = qrot(S.q, V(0, 0, -1)); const double hv = jatan2(S.v.x, -S.v.z); cur = wrapPi(jatan2(f.x, -f.z) - hv) * sgn(rate); }
  double best = want, bc = 1e9;
  for (int32_t k = 0; k <= 8; k++) { const double u = k / 8.0; const Iner I = inertia(P, u); const double d = cur + Lm / (m == 1 ? I.a : I.b) * left, e = std::fabs(d - jround(d / step) * step), c = e + 0.12 * std::fabs(u - want); if (c < bc) { bc = c; best = u; } }
  return best;
}

/* 没有动作时的空中姿势：按住和旋转同向的键、抓板或下蹲 = 收身；反向 = 展开 */
void airPose(Core& sim, State& S, const Input& inp, double dt, double left) {
  const Params& P = sim.P; const AssistParams& A = sim.A; const auto& AR = P.air; AirState& a = S.air;
  const Vec3 om = omegaOf(P, S), up = qrot(S.q, V(0, 1, 0)), rt = qrot(S.q, V(1, 0, 0));
  const double spin = -dot(om, up), flip = -dot(om, rt) * a.d0; // 右转、前翻为正
  const double is = std::fabs(spin) > 0.6 ? inp.spin * sgn(spin) : 0, jf = std::fabs(flip) > 0.6 ? inp.flip * sgn(flip) : 0;
  const double act = mx(is, jf, inp.grab != 0 ? 0.65 : 0, inp.crouch * 0.8), opp = mn(is, jf);
  double want = opp < -0.2 ? 0 : 0.35 + 0.65 * mx(0, act);
  if (A.air > 0.5 && opp >= -0.2) want = lerp(want, planTuck(sim, S, spin, flip, left, want), A.air); // 辅助：替玩家算好什么时候展开
  if (left < 0.16) want = mn(want, 0.35);
  S.tuck += clampv(want - S.tuck, -AR.shapeRate * dt, AR.shapeRate * dt);
  a.grab = inp.grab != 0 && left > 0.12 && a.t > 0.08 ? inp.grab : 0; if (a.grab > 0 && a.grab < 6) { a.grabT += dt; a.grabs[a.grab] += dt; }
  /* 转动：角动量 L 不变 */
  const Vec3 w = omegaOf(P, S); const Quat qm = qnorm(qmul(qvec(mul(w, dt / 2)), S.q)), keep = S.q; S.q = qm; const Vec3 w2 = omegaOf(P, S); S.q = qnorm(qmul(qvec(mul(w2, dt)), keep));
  a.spin += -dot(w2, up) * dt; a.flip += -dot(w2, rt) * a.d0 * dt; a.roll += dot(w2, qrot(S.q, V(0, 0, -1))) * dt; S.om = w2;
  /* 眼看要头朝下着地：四肢反向划动，把身体尽量翻到肩背先着雪。总角动量不变，来不及就还是会栽 */
  { MoveMind& M = S.mo; const auto& C = P.combo; const double want = M.lean != 0 ? M.lean * a.d0 * C.lean : 0, d = clampv(want - M.leanA, -C.leanV * dt, C.leanV * dt); if (d != 0) { M.leanA += d; S.q = qnorm(qmul(S.q, qaxis(V(0, 0, 1), -d))); } } // 平着离地、空中按了 A / D：身体先往那边倾一点
  if (left < 1 && a.t > 0.3) {
    const Vec3 nn = S.pred.n; const double wl = len(w2); const Vec3 ax = wl > 1e-3 ? mul(w2, 1 / wl) : V(0, 1, 0), upE = rot(up, ax, wl * left); const double cu = dot(upE, nn), k = smooth(0.2, -0.3, cu) * smooth(1, 0.7, left);
    if (k > 0) { Vec3 t = cross(upE, nn); if (len(t) < 0.05) t = rt; S.q = qnorm(qmul(qvec(mul(norm(t, rt), AR.bail * k * dt)), S.q)); }
  }
}

/* 腿的伸缩：临界阻尼跟随目标长度，加速度不超过肌肉力 ÷ 板和小腿的质量。pop：起跳后提膝，板尾回弹也帮着往上送 */
void legStep(const Params& P, State& S, const Vec3& tgt, double pop, double dt) {
  const double w = P.air.legFreq * (1 + 0.5 * pop), M = P.air.legAcc * (1 + 1.1 * pop), vm = P.air.legVel; const auto& B = P.body; Vec3 a = mad(mul(sub(tgt, S.legB), w * w), S.legV, -2 * w); const double l = len(a); if (l > M) a = mul(a, M / l);
  Vec3 v = mad(S.legV, a, dt); const double s = len(v); if (s > vm) v = mul(v, mx(vm / s, 1 - 60 * dt / s)); // 离地瞬间腿可能比上限快，按有限的减速度收住
  const double L = len(S.legB), hi = B.legMax, lo = B.legMin; if (L > hi || L < lo) { const Vec3 u = mul(S.legB, 1 / orOne(L)); const double vr = dot(v, u); if (L > hi ? vr > 0 : vr < 0) v = mad(v, u, -sgn(vr) * mn(std::fabs(vr), 80 * dt)); } // 膝盖伸到头、压到底，也用有限的减速度收住，不硬截
  { const Vec3 d = sub(v, S.legV); const double q = len(d), m = 70 * dt; if (q > m) v = mad(S.legV, d, m / q); } // 几种限制叠在一起，合力也不超过一条腿能给的
  S.legB = mad(S.legB, v, dt); S.legV = v;
}

bool liftBoard(const Core& sim, State& S, double y) { // 腿已经压到底就返回 false，按落地算
  AirState& a = S.air; const double r = a.lift = a.lift + clampv(clampv((y - S.p.y) * 60, 0.2, 2.6) - a.lift, -60 / 240.0, 60 / 240.0); y = S.p.y + r / 240; // 从松雪里出来是慢慢冒出来的，托的速度也是渐渐加上去的
  const Vec3 l0 = S.legB, l1 = qrot(qconj(S.q), sub(S.c, V(S.p.x, y, S.p.z))); if (len(l1) < sim.P.body.legMin) return false; S.p.y = y; S.legB = l1; const Vec3 d = sub(S.legB, l0); if (dot(d, S.legV) < 0) S.legV = mul(S.legV, 0.5);
  if (y >= sim.T.height(S.p.x, S.p.z)) { S.legV = mad(S.legV, d, 240); a.lift = 0; } return true; // 出了雪面：雪托着板往上的速度留在腿上，由腿自己收住
}

double sv(double x, double c, double h, double k) { return x <= c ? 0 : x <= h ? (x - c) / (h - c) : 1 + (x - h) / (k - h); } // 0 干净，1 扶地界线，2 摔倒界线

void land(Core& sim, State& S, const Quat& bq, const Vec3& f) {
  const Params& P = sim.P; const AssistParams& A = sim.A; const World& T = sim.T; const auto& L = P.land; const auto& B = P.body; const AirState a = S.air; const double hv = orOne(jhypot(S.v.x, S.v.z));
  const GroundN gd = groundNormal(T, S.p.x, S.p.z, S.v.x / hv, S.v.z / hv, 0.6); const Vec3 n = gd.n, up = qrot(bq, V(0, 1, 0)); const double vn = mx(0, -dot(S.v, n));
  if (a.wall.has && n.y < 0.95 && a.wall.x * n.x + a.wall.z * n.z > 0.1 * jhypot(a.wall.x, a.wall.z)) S.pipeT = S.time; // 又落回同一面墙
  const double tilt = jacos(clampv(dot(up, n), -1, 1)); const Vec3 t = tangent(f, n), vt = mad(S.v, n, dot(S.v, n) * -1); const double sp = len(vt);
  const Vec3 r = cross(t, n); const double D = dot(vt, t) < 0 ? -1 : 1, yaw = sp > 1.5 ? std::fabs(jatan2(dot(vt, r), std::fabs(dot(vt, t)))) : 0;
  const Vec3 body = norm(sub(S.c, S.p), n); const double bz = jatan2(dot(body, t) * D, dot(body, n)), bl = jatan2(dot(body, r), dot(body, n)), rate = len(S.om);
  // 腿能吸收的法向速度：可用行程 × 可用减速度，松雪再垫一层
  const SnowState sn = sim.landSnow(S); const double room = mx(0.1, len(S.legB) - B.legMin) + mn(0.8, sn.depth) * L.snowAbsorb * A.tol, dec = (A.leg - n.y) * P.g * 0.86;
  const double vcap = std::sqrt(2 * dec * room) * (1 - 0.2 * mx(smooth(30 * DEG, 70 * DEG, std::fabs(bz)), smooth(15 * DEG, 50 * DEG, std::fabs(bl)))) /* 身子歪着，腿就使不上全力 */, rem = std::sqrt(mx(0, vn * vn - vcap * vcap)), tol = A.tol, soft = sn.depth > 0.12 ? 1.15 : 1;
  const double sevT = sv(tilt / (tol * soft), L.tiltClean, L.tiltHand, L.tiltCrash), sevY = sv(yaw / (tol * soft), L.yawClean, L.yawHand, L.yawCrash) * smooth(2, 6, sp) * (1 - 0.65 * smooth(3 * DEG, 12 * DEG, sgn(dot(vt, r)) * jasin(clampv(dot(qrot(bq, V(1, 0, 0)), n), -1, 1))) * smooth(6, 3.5, vn)); // 横着落但拖后的那条刃先着雪，接着搓就行，不算卡刃
  const bool hopF = S.mv.has && S.mv.fly.has && S.mv.fly.hop; // 弹起换刃：本来就该立着刃落地
  const double sevR = sv(vn / vcap, 1, L.legHand, L.legCrash), sevB = sv(std::fabs(bz) / tol, 18 * DEG, 36 * DEG, 58 * DEG), sevW = sv(rate / tol, 2.6, 5, 8.5), sevL = sv(std::fabs(bl) / mn(tol, 1.1), 34 * DEG, 48 * DEG, 60 * DEG);
  const double lite = A.buffer * smooth(0.75, 0.45, vn / vcap) * smooth(0.55, 0.3, a.t); /* 小颠、小落差：脚踝和膝盖自己就把角度找平了 */ const bool little = a.t < 0.28 && !a.jumped;
  const double worst = hopF ? mx(mx(sevY, sevR, sevB, sevW), sv(tilt, 50 * DEG, 58 * DEG, 70 * DEG)) : mx(mx(sevT, sevY, sevR, sevB), sevW, sevL);
  const double sev0 = lite > 0 && worst > 1 ? lerp(mx(worst, little ? 2 : 0), mn(worst, 1.3), lite) : little && tilt < 60 * DEG && std::fabs(bl) < 55 * DEG && std::fabs(bz) < 45 * DEG ? worst * 0.5 : little ? mx(worst, 2) : worst;
  const bool slow = !a.jumped && len(S.v) < A.slowSafe * 0.75 && vn < vcap && tilt < 80 * DEG && std::fabs(bl) < 75 * DEG && std::fabs(bz) < 70 * DEG; const double sev = slow ? mn(sev0, 1.6) : sev0; // 走路一样快地磕下来，手一撑就回来了
  const LandKind kind = sev >= 2 ? LandKind::Crash : sev >= 1 ? LandKind::Hand : sev > 0.45 ? LandKind::Sketchy : LandKind::Clean;
  const Cause why = sevR == worst ? Cause::Bottom : sevL == worst ? Cause::Tilt : sevY >= mx(sevT, sevB, sevW) ? Cause::Yaw : sevB >= mx(sevT, sevW) ? (bz > 0 ? Cause::Forward : Cause::Backward) : sevW >= sevT ? Cause::Spin : Cause::Tilt;
  const double quality = clampv(1 - sev / 2, 0, 1);
  int32_t gi = 0; for (int32_t i = 1; i < 6; i++) if (a.grabs[i] > a.grabs[gi]) gi = i;
  LastAir air; air.has = true; air.time = a.t; air.height = a.top; air.dist = jhypot(S.p.x - a.x0, S.p.z - a.z0); air.spin = a.spin; air.flip = a.flip; air.roll = a.roll; air.grab = a.grabT > 0.15 ? gi : 0; air.grabTime = a.grabT; air.jumped = a.jumped; air.takeSwitch = a.d0 < 0; air.minor = a.t < 0.3 && !a.jumped;
  const double kd = code(kind), sx = S.p.x, sz = S.p.z;
  const auto say = [&]() { sim.emit(EventKind::Land, {quality, kd, static_cast<double>(code(why)), vn, vn / vcap, vn * vn / (2 * P.g), rem, tilt, yaw, sp, sx, sz, D < 0 ? 1.0 : 0.0, air.time, air.height, air.dist, air.spin, air.flip, air.roll, static_cast<double>(air.grab), air.grabTime, air.jumped ? 1.0 : 0.0, air.takeSwitch ? 1.0 : 0.0, air.minor ? 1.0 : 0.0, 0.0}); };
  if (kind == LandKind::Crash) { // 姿态、重心、转速原样交给摔倒的刚体去算，不先摆成滑行姿势
    S.landT = S.time; S.lastAir = air; S.pred = Landing{}; moveLand(sim, S, kind); S.n = n; S.t = t; S.dir = D; S.phi = clampv(jatan2(dot(sub(S.c, S.p), r), 0.9), -1, 1); say();
    sim.crash(why == Cause::Yaw ? Cause::Catch : Cause::Land, B.mass * mx(vn, sp * 0.3), S.v, why); return;
  }
  /* 接回滑行状态：质心、板、速度都连续 */
  S.n = n; S.t = t; S.dir = D; { const double l = (S.c.x - S.p.x) * n.x + (S.c.y - S.p.y) * n.y + (S.c.z - S.p.z) * n.z, h0 = clampv(l + (S.p.y - T.height(S.p.x, S.p.z)) * n.y, 0.3, B.legMax); const Vec3 q = mad(S.p, n, l - h0); if (h0 > l) S.p = q; S.p.y = mx(S.p.y, T.height(S.p.x, S.p.z) - mn(sn.depth, 0.1)); } // 板头或板尾先着地时，板底中心还悬着，直接按踩平算
  const Vec3 d = sub(S.c, S.p); const double h = clampv(dot(d, n), 0.3, B.legMax); S.h = h; S.pen = S.mean = 0; S.leg0 = mx(B.legStand * 0.98, mn(h, B.legMax));
  S.hasHT = false; S.hT = 0; S.phi = clampv(jatan2(dot(d, r), h), -1, 1); S.zeta = clampv(jatan2(dot(d, t), h), -0.7, 0.7); S.phiV = S.zetaV = 0;
  const Vec3 rb = qrot(bq, V(1, 0, 0)); S.th = clampv(-jasin(clampv(dot(rb, n), -1, 1)), -0.7, 0.7); S.thV = 0;
  S.w = clampv(-0.4 * dot(S.om, n), -2.2, 2.2); S.bal = kind == LandKind::Hand ? 0.4 : 1; S.c = mad(S.p, n, h); S.hv = 0; S.free = 0; S.slam = 0; S.e = 0; S.beta = S.drift = S.tw = S.twV = 0; S.launch = false; S.brkSide = 0; S.pred = Landing{}; S.sn = SnowState{}; S.landT = S.time; S.modeT = 0; setMode(S, Mode::Ride);
  // 板横着落地会被推着摆正，辅助档容许度更高：给一点初始立刃，避免立刻卡刃
  if (yaw > 6 * DEG && std::fabs(S.th) < 7 * DEG) S.th = -sgn(dot(vt, r)) * mx(std::fabs(S.th), 7 * DEG);
  S.lastAir = air;
  say(); moveLand(sim, S, kind);
  if (kind == LandKind::Hand) { S.hand = 0.6; S.v = mad(mul(vt, 0.9), n, dot(S.v, n)); }
  if (air.time > 0.25) sim.emit(EventKind::Trick, {air.time, air.height, air.dist, air.spin, air.flip, air.roll, static_cast<double>(air.grab), air.grabTime, air.jumped ? 1.0 : 0.0, air.takeSwitch ? 1.0 : 0.0, air.minor ? 1.0 : 0.0, 0.0, kd, quality, D < 0 ? 1.0 : 0.0});
}

void touch(Core& sim, State& S) {
  const World& T = sim.T; const Quat bq = airBoardQuat(S); const Vec3 f = qrot(bq, V(0, 0, -1)); const double hl = sim.P.board.effEdge / 2;
  const double hc = T.height(S.p.x, S.p.z); bool hit = S.p.y <= hc;
  if (!hit && S.air.lift > 0) { if (!(S.mv.has && S.mv.fly.has)) { const Vec3 l0 = S.legB; const double y = S.p.y + mx(0, S.air.lift - 60 / 240.0) / 240; S.legB = qrot(qconj(S.q), sub(S.c, V(S.p.x, y, S.p.z))); S.p.y = y; S.legV = mad(S.legV, sub(S.legB, l0), 240); } S.air.lift = 0; } // 差一点就出雪面时，腿自己把板带出来了：雪托着往上的速度一样要留在腿上。做动作时托板的是下面那套，这里只清掉
  if (S.mv.has && S.mv.fly.has && (S.air.t < 0.4 || S.mv.fly.lift > 0)) { // 做动作时身子一离地就在转，板尾更容易蹭到台口：雪托板的速度慢慢加、慢慢收
    FlyState& F = S.mv.fly; const bool on = S.air.t < 0.4; const double need = on ? clampv((hc + 0.004 - S.p.y) * 60, 0, 2.6) : 0; /* 过了 0.4 秒不再托，剩下的速度照样慢慢收完 */ F.lift = F.lift + clampv(need - F.lift, -30 / 240.0, 30 / 240.0);
    if (F.lift > 0) { const double y = S.p.y + F.lift / 240; const Vec3 l1 = qrot(qconj(S.q), sub(S.c, V(S.p.x, y, S.p.z))); if (len(l1) > sim.P.body.legMin) { S.p.y = y; S.legB = l1; } }
    if (on && F.plant.has && S.air.t - F.t0 < F.plant.t1) return; // 手正撑上沿口，板擦着墙边上去
    const double l = orOne(jhypot(S.v.x, S.v.z)); const bool late = S.pred.has && S.pred.t - S.air.t > 0.35; /* 慢速过台口，板从沿上擦过去：腿收起来让一下 */ if (on && (S.air.t < 0.2 || late) && hc - S.p.y < 0.12 && dot(S.v, groundNormal(T, S.p.x, S.p.z, S.v.x / l, S.v.z / l).n) > (late ? -1.1 : -0.25)) return; hit = S.p.y <= hc;
  }
  if (S.air.t < 0.2 || hit) { // 刚离开台口时板尾还蹭着坡，只有真的往雪里去才算落地
    const double l = orOne(jhypot(S.v.x, S.v.z)); const Vec3 n = groundNormal(T, S.p.x, S.p.z, S.v.x / l, S.v.z / l).n;
    if (dot(S.v, n) > -0.25) { if (S.p.y >= hc || liftBoard(sim, S, hc)) return; hit = true; } // 雪把板托起来，腿跟着缩短
  }
  if (!hit && S.air.t > 0.12) for (const double k : {hl, -hl}) if (S.p.y + f.y * k < T.height(S.p.x + f.x * k, S.p.z + f.z * k) - 0.01) hit = true;
  if (!hit && S.c.y < T.height(S.c.x, S.c.z) + 0.25) hit = true;
  if (hit) land(sim, S, bq, f);
}
} // namespace

/* 抛物线预测落点。步长随高度放大。skip 秒以内碰到的不算：刚蹬离雪面时板还擦着起伏，不是真的落地 */
Landing predictLanding(const World& T, double g, const Vec3& p, const Vec3& v, double skip) {
  double t = 0; const double px = p.x, py = p.y, pz = p.z; double gap = py - T.height(px, pz);
  for (int32_t i = 0; i < 40; i++) {
    const double st = clampv(gap * 0.1, 0.04, 0.35); t += st;
    const double x = px + v.x * t, z = pz + v.z * t, y = py + v.y * t - g * t * t / 2; gap = y - T.height(x, z);
    if (gap <= 0 && t < skip) { gap = 0; continue; }
    if (gap <= 0) { t += clampv(gap / mx(1, jhypot(v.x, v.y - g * t, v.z)), -st, 0); break; }
  }
  const double x = px + v.x * t, z = pz + v.z * t, l = orOne(jhypot(v.x, v.z)); const GroundN gd = groundNormal(T, x, z, v.x / l, v.z / l, 0.8);
  Landing o; o.has = true; o.t = t; o.x = x; o.y = gd.h; o.z = z; o.n = gd.n; return o;
}

/* 沿当前方向再贴地走 tau 秒后起跳，离地速度 vp（垂直雪面），能飞多久。只看高度剖面，用来挑起跳时机 */
double airtimeAt(Core& sim, const State& S, double tau, double vp) {
  const World& T = sim.T; const double g = sim.P.g, l = jhypot(S.v.x, S.v.z); if (l < 1) return 0; const double dx = S.v.x / l, dz = S.v.z / l, sp = len(S.v); const auto at = [&](double s) { return T.height(S.p.x + dx * s, S.p.z + dz * s); };
  const double s0 = l * tau, y0 = at(s0), m = (y0 - at(s0 - 0.7)) / 0.7, c = 1 / std::sqrt(1 + m * m), vh = sp * c - vp * m * c, vy = sp * m * c + vp * c;
  for (double t = 0.1; t < 2.6; t += 0.08) if (y0 + vy * t - g * t * t / 2 < at(s0 + vh * t)) return t - 0.04; return 2.6;
}

/* 同样从 tau 秒后那处起跳，要是前面一直是平整的斜面，能飞多久。朝上冲陡墙时斜面按 30° 封顶，不然管沿都算不上台口 */
double planeAir(Core& sim, const State& S, double tau, double vp) {
  const World& T = sim.T; const double l = jhypot(S.v.x, S.v.z); if (l < 1) return 0; const double dx = S.v.x / l, dz = S.v.z / l; const auto at = [&](double s) { return T.height(S.p.x + dx * s, S.p.z + dz * s); }; const double s0 = l * tau, m = mn(0.58, (at(s0) - at(s0 - 0.7)) / 0.7);
  return 2 * vp * std::sqrt(1 + m * m) / sim.P.g;
}

/* tau 秒后到的那处，是不是搭好的跳台（离沿口 10 米内，和 moves.cpp 的 realLip 同一个尺度），或者在搭好的半管的墙上 */
bool builtLip(const Core& sim, const State& S, double tau) {
  const World& T = sim.T; const double x = S.p.x + S.v.x * tau, z = S.p.z + S.v.z * tau; int32_t n = 0; const Kicker* q = T.kickers(n); for (int32_t i = 0; q && i < n; i++) if (jhypot(x - q[i].x, z - q[i].z) < 10) return true;
  const Pipe* p = T.pipe(); return p && S.n.y < 0.86 && pipeTail(T, x, z, -p->len, 0);
}

void takeoff(Core& sim, State& S, const Input& inp, bool jumped) {
  const Params& P = sim.P; const AssistParams& A = sim.A; const Vec3 n = S.n, t = S.t;
  const bool gone = S.pose.has && S.off.has && len(S.off.c) > 0.2; const Vec3 com = gone ? mad(S.pose.c, S.v, P.step) : comOf(S); const Quat q = boardQuat(S); S.p = boardPos(sim, S);
  if (gone) { S.off.c = V(); S.off.cv = V(); if (S.hasRelV) { S.relR = sub(S.relV, S.off.pv); S.hasRelR = true; } } // 刚冲过尖棱，身体还没跟上坡面：空中就从看得见的位置接着算
  setMode(S, Mode::Air); S.modeT = 0; S.c = com; S.q = q; S.legB = qrot(qconj(q), sub(com, S.p)); S.adj = Adjust{};
  S.tuck = 0.35; S.held = false;
  { AirState a; if (S.n.y < 0.8 && S.v.y > 1) a.wall = {true, S.n.x, S.n.z}; /* 从陡墙上冲出去的 */ a.jumped = jumped; a.charge = mn(1, S.pushK); a.y0 = S.p.y; a.v0 = len(S.v); a.x0 = S.p.x; a.z0 = S.p.z; a.d0 = S.dir; S.air = a; }
  const Iner I = inertia(P, 0.35); const double done = S.launch ? 1 : clampv(0.45 + 0.55 * dot(S.v, n) / orOne((S.popV != 0 ? S.popV : P.push.speed) * S.pushK), 0.45, 1), k = jumped ? S.pushK * done : P.push.passive; // 蹬到一半雪面就没了，只算做完的那部分
  // 预转：地面上蓄好的扭转在离地瞬间变成角动量，之后不再增加
  const Vec3 lead = mul(t, S.dir), side = cross(lead, n); // 行进方向和它的右侧
  double Lsp = S.wind * P.push.Lspin * k + S.w * I.b * 0.7;
  double Lfl = S.windF * P.push.Lflip * k; // 正 = 前空翻
  // 没有翻的意图时，起跳瞬间踩出一点转动，让身体到落点时正好垂直于坡面（借地面反力，属于真实动作）
  const Landing pr = predictLanding(sim.T, P.g, S.p, S.v, jumped && dot(S.v, n) > 0.8 ? 0.15 : 0); S.pred = pr; Vec3 match = V();
  // 滞空明显不够翻完一圈、转完半圈，人就不会使那么大的劲：翻改成不翻，转多少见 spinAim（写实档不管）
  if (A.air > 0.5) { const double tf = pr.t * 0.93; const Iner I1 = inertia(P, 1); const double need = 2 * kPi * I1.a, can = std::fabs(Lfl) * tf; if (can < need * 0.92) { Lfl = 0; S.windF = 0; }
    const double hi = std::fabs(Lsp) / I1.b * tf; if (std::fabs(S.wind) > 0.15 && hi < kPi) Lsp *= spinAim(hi) / mx(hi, 0.01); }
  const double outw = -((pr.x - S.p.x) * n.x + (pr.z - S.p.z) * n.z) / mx(0.1, jhypot(n.x, n.z)); const Vec3 ln = pr.n.y > 0.8 && outw > -0.8 && outw < 1 ? n : pr.n; // 预测点只是擦着沿口的，也按落回墙上准备
  const bool back = n.y < 0.75 && outw < 1;
  if (std::fabs(S.windF) < 0.15) {
    const Vec3 nl = back ? ln : pr.n, bu = back ? qrot(q, V(0, 1, 0)) : n /* 陡墙上立着刃离地，板面本来就歪着，要按板面算 */, ax = cross(bu, nl); const double sa = len(ax), an = jatan2(sa, dot(bu, nl));
    if (sa > 1e-4) match = mul(ax, mn(1.7, an / mx(0.35, pr.t)) / sa * I.a * (0.25 + 0.75 * A.air));
  }
  // 从陡墙上飞出去：带一点转身，落回墙上时板头正好朝着下来的方向（上去和下来的方向不同，直着飞会横着落）
  if (back && std::fabs(S.wind) < 0.15 && pr.t > 0.35) {
    const Vec3 v1 = tangent(V(S.v.x, S.v.y - P.g * pr.t, S.v.z), ln), b1 = tangent(lead, ln); double e = -jatan2(dot(cross(b1, v1), ln), dot(b1, v1)); if (std::fabs(e) > 115 * DEG) e -= sgn(e) * kPi; // 转得太多就直接倒滑落地
    Lsp = clampv(e / pr.t, -P.lip.turn, P.lip.turn) * I.b * lerp(0.35, P.lip.aim, smooth(0, 0.8, A.air)); // 板面斜着，转动有一部分落在别的轴上，所以要多给一点
  }
  // 前空翻 = 绕右轴向前倒：rot(up, side, −角) 让头朝前
  S.L = add(add(mul(n, -Lsp), mul(side, -Lfl)), match);
  if (std::fabs(S.windF) >= 0.15 && std::fabs(S.wind) > 0.15) S.L = rot(S.L, lead, 0.25 * sgn(S.wind) * std::fabs(S.windF)); // 同时预转和翻：离轴
  // 腿接着离地前的伸缩速度走：板相对重心的速度，减去身体转动带来的那部分
  if (S.hasRelR && S.time - S.hitT < 0.03) { const double l = len(S.relR); if (l > 3) S.relR = mul(S.relR, 3 / l); } // 板刚被石头挤开的那一下，位置差算出来的速度会很大，腿收不了这么快
  S.om = omegaOf(P, S); S.legV = mul(qrot(qconj(q), sub(mul(S.relR, -1), cross(S.om, sub(com, S.p)))), 1);
  S.w = 0; S.phiV = S.zetaV = 0; S.free = 0; S.pushK = 0; S.launch = false; S.pushT = 0; S.keepC = !jumped && inp.jump ? mx(S.charge, S.peakC) : 0; S.holdW = S.peakC = 0; S.keepW = S.wind; S.keepF = S.windF; S.wind = S.windF = 0; S.charge = S.chargeT = 0; // 蓄着力被小包颠起来：落地接着用
  S.pk = S.pkV = 0; moveTakeoff(sim, S, jumped); // 有预约的动作：从这里接管身体的转动
  sim.emit(EventKind::Takeoff, {S.air.v0, S.v.y, jumped ? 1.0 : 0.0, S.air.charge, S.p.x, S.p.z, pr.t});
}

void airStep(Core& sim, State& S, const Input& raw, double dt) {
  Input inp = raw;
  const Params& P = sim.P; const AssistParams& A = sim.A; const auto& AR = P.air; AirState& a = S.air; a.t += dt;
  // 每 0.05 s 更新一次落点预测
  if (tickOf(S) % 12 == 0 || !S.pred.has) { const bool F = S.mv.has && S.mv.fly.has; if (F && S.mv.fly.plant.has && a.t - S.mv.fly.t0 < S.mv.fly.plant.t2) S.pred = S.mv.fly.plant.pred; else { S.pred = F ? landSpot(sim, S.v, S.c) : predictLanding(sim.T, P.g, S.p, S.v); S.pred.t += a.t; } }
  const double left = mx(0.02, S.pred.t - a.t);
  moveAir(sim, S, inp, left); FlyState* fly = S.mv.has && S.mv.fly.has ? &S.mv.fly : nullptr; if (fly) flyStep(sim, S, S.mv, dt); else airPose(sim, S, inp, dt, left);
  /* 板相对身体的小幅调整（反拧、抬腿），总角动量仍为 0 变化 */
  const Vec3 n = S.pred.n, bn = qrot(S.q, V(0, 1, 0)), nl = qrot(qconj(S.q), n), hv = n.y < 0.8 ? tangent(V(S.v.x, S.v.y - P.g * left, S.v.z), n, V(S.v.x, 0, S.v.z)) : V(S.v.x, 0, S.v.z); /* 落回陡墙：按贴着墙面往下滑的方向摆板，不按水平方向 */ const double sp = mx(len(hv) > 0.99 && n.y < 0.8 ? jhypot(S.v.x, S.v.y - P.g * left, S.v.z) : 0, jhypot(S.v.x, S.v.z));
  double ty = 0, tp = 0, tr = 0; const double nr = smooth(0.75, 0.2, left);
  if (dot(bn, n) > 0.5) {
    tp = clampv(jatan2(nl.z, nl.y), -AR.tiltMax, AR.tiltMax) * nr * (0.35 + 0.65 * A.air); tr = clampv(-jatan2(nl.x, nl.y), -AR.tiltMax, AR.tiltMax) * nr * (0.35 + 0.65 * A.air);
    if (sp > 1.5) { const Vec3 vl = qrot(qconj(S.q), hv); double e = jatan2(vl.x, -vl.z); if (e > kPi / 2) e -= kPi; if (e < -kPi / 2) e += kPi; if (std::fabs(e) < 65 * DEG) ty = clampv(e, -AR.twistMax, AR.twistMax) * nr * A.air; tr = clampv(tr + sgn(vl.x) * 11 * DEG * smooth(15 * DEG, 40 * DEG, std::fabs(std::fabs(std::fabs(jatan2(vl.x, -vl.z)) - kPi / 2) - kPi / 2)) * nr * A.air, -AR.tiltMax, AR.tiltMax); /* 板横着落地时，把拖后的刃压低，别让前刃先吃雪 */ }
  }
  if (fly) { ty = ty * (1 - (fly->half != 0 || fly->flip != 0 ? smooth(0.3, 0.1, left) : 0)) * (left < 0.3 ? 1 : 0) + fly->adj.yaw; tp = (left < 0.3 && !fly->hop ? tp : 0) + fly->adj.pitch; tr = (left < 0.3 && !fly->hop ? tr : 0) + fly->adj.roll; }
  else if (std::fabs(inp.steer) > 0.1) ty = clampv(ty + inp.steer * 16 * DEG, -AR.twistMax, AR.twistMax);
  const auto mv = [dt](double& k, double v, double rate) { k += clampv((v - k) * 8, -rate, rate) * dt; };
  if (fly && S.mv.id == moves::shifty) S.adj.yaw += clampv((ty - S.adj.yaw) * P.combo.fast, -P.combo.twist, P.combo.twist) * dt; else mv(S.adj.yaw, ty, AR.twistRate); mv(S.adj.pitch, tp, AR.tiltRate); mv(S.adj.roll, tr, AR.tiltRate);
  /* 质心走抛物线 */
  const Wind wind = sim.windAt(S); const Vec3 rel = V(wind.x - S.v.x, -S.v.y, wind.z - S.v.z); const double kd = 0.5 * P.rhoAir * AR.cda * len(rel) / P.body.mass;
  const Vec3 acc = V(rel.x * kd, rel.y * kd - P.g, rel.z * kd);
  if (!(fly && plantStep(S, *fly))) { S.c = mad(mad(S.c, S.v, dt), acc, dt * dt / 2); S.v = mad(S.v, acc, dt); }
  // 腿：空中收起，落地前伸出去接雪。板和小腿有质量，肌肉力有限，所以伸缩的加速度、速度、行程都有上限
  const double reach = lerp(P.body.legStand, P.body.legMax * 0.985, A.soak * smooth(0.85, 0.7, S.pred.n.y)); // 落回陡墙：弧面马上要压上来，腿伸得更直，多留点行程
  const double lt = lerp(reach, lerp(AR.legOpen, AR.legTuck, S.tuck), smooth(0.22, 0.55, left));
  const double pull = a.jumped ? AR.ollie * a.charge * jsin(kPi * clampv(a.t / (a.t + left), 0, 1)) * smooth(0.1, 0.4, left + 0.15 * (a.t < 0.2 ? 1 : 0)) : 0; // ollie：起跳后提膝把板带上来，落地前放下
  legStep(P, S, V(0, mx(P.body.legCrouch - 0.05, lt - pull), 0), truthy(pull) && a.t < 0.4 ? 1 : left < 0.45 ? 0.7 : 0, dt);
  S.p = sub(S.c, qrot(S.q, S.legB)); a.top = mx(a.top, S.p.y - sim.T.height(S.p.x, S.p.z)); a.maxY = mx(a.maxY != 0 ? a.maxY : -1e9, S.p.y);
  S.aN += (0 - S.aN) * (1 - jexp(-dt / 0.03)); S.aF *= jexp(-dt / 0.035); S.N = 0;
  if (a.t > 0.03) touch(sim, S);
}

Quat airBoardQuat(const State& S) { return qnorm(qmul(S.q, qmul(qaxis(V(0, 1, 0), -S.adj.yaw), qmul(qaxis(V(1, 0, 0), S.adj.pitch), qaxis(V(0, 0, 1), S.adj.roll))))); }
} // namespace sbcore
