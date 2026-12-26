/* 带动作的飞行：重心照旧走抛物线，这里只管身体怎么转。离地时把角动量定死，之后转速 = 角动量 ÷ 当时姿势的转动惯量。照网页版 fly.js。 */
#include "core.h"

namespace sbcore {
namespace {
constexpr double kLspin = 20, kLflip = 62, kTail = 0.05, kRamp = 0.09, kOpen = 0.35, kNormRate = 3.2, kEase = 60; // 起跳时最多能带走多少角动量、提前多少秒转完、板跟上身体转动要多久、收身程度下限、落点坡面变化时姿态跟过去的最快角速度
const Vec3 X{1, 0, 0}, Y{0, 1, 0}, Z{0, 0, 1};
struct Amt { double s, f; };
double Isp(const Params& P, double u) { return lerp(P.body.Ispin[1], P.body.Ispin[0], u); }
double Ifl(const Params& P, double u) { return lerp(P.body.Iflip[1], P.body.Iflip[0], u); }
Amt amount(double half, double flip, double tilt) { return {kPi * std::fabs(half), 2 * kPi * std::fabs(flip) + (tilt != 0 ? tilt * DEG * 1.6 : 0)}; }
double load(const Params& P, const Amt& A, double u) { const double q = jhypot(A.s * Isp(P, u), A.f * Ifl(P, u)); return truthy(q) ? q : 1e-3; }
double limit(const Params& P, const Amt& A) { const double ls = kLspin * P.push.Lspin / 13.5, lf = kLflip * P.push.Lflip / 46, s = A.s * Isp(P, 0.7), f = A.f * Ifl(P, 0.7), q = orOne(jhypot(s, f)); return 1 / std::sqrt(sq(s / q / ls) + sq(f / q / lf)); }
double plan(double t, double T) { return 0.62 * smooth(0.02, 0.26, t) * smooth(T, T - 0.3, t) + 0.12; }
double yawOf(const MoveState& m, const FlyState& F) { return m.dir * kPi * F.half + F.e; } // 总共要转多少（带符号，右为正）：整半圈数，加上落地方向和离地方向的差
Vec3 rotvec2(const Vec3& a, const Vec3& b) { const Vec3 c = cross(a, b); const double s = len(c); return s < 1e-6 ? V() : mul(c, jatan2(s, dot(a, b)) / s); }
Vec3 rotBy(const Vec3& v, const Vec3& r) { return qrot(qvec(r), v); }
Vec3 turnTo(const Vec3& a, const Vec3& b, const Vec3& v) { return rotBy(v, rotvec2(a, b)); }

/* 跟着新的落点转：转速慢慢加、快到时慢慢减，还差 l，最快 top，这一步 k 秒，每秒最多加减 kEase */
double ease(double v, double l, double top, double k) { return mn(mn(v + kEase * k, top), mn(l / k, std::sqrt(2 * kEase * l))); }
/* 落地时坡面朝哪、滑行方向朝哪 */
void aim(const Core& sim, const State& S, FlyState& F, double k) {
  const Vec3 n = S.pred.n; { const Vec3 d = rotvec2(F.nl, n); const double l = len(d), lim = k >= 1 ? kNormRate : (F.nv = ease(F.nv, l, kNormRate, k)) * k; F.nl = l > lim ? norm(rotBy(F.nl, mul(d, lim / l))) : n; }
  const double left = mx(0, S.pred.t - S.air.t); const Vec3 v = F.plant.has && S.air.t - F.t0 < F.plant.t2 ? F.plant.vl : V(S.v.x, S.v.y - sim.P.g * left, S.v.z), h = F.nl.y < 0.8 ? v : V(v.x, 0, v.z); const Vec3 vl = tangent(h, F.nl), fe = tangent(turnTo(F.u, F.nl, F.f), F.nl); if (jhypot(S.v.x, S.v.z) < 1 && F.nl.y > 0.8) return;
  double e = -jatan2(dot(cross(fe, mul(vl, F.way)), F.nl), dot(fe, mul(vl, F.way))); if (std::fabs(e) > 115 * DEG && F.half == 0) e -= sgn(e) * kPi; if (F.half != 0 && std::fabs(e) > 100 * DEG) e -= sgn(e) * kPi; const double de = wrapPi(e - F.e); if (k >= 1) F.e += de; else { F.ev = ease(F.ev, std::fabs(de), 2.5, k); F.e += sgn(de) * F.ev * k; }
}

/* 进度 s（0–1）时身体该在的姿态 */
Quat target(const MoveState& m, const FlyState& F, double s) {
  const double w = s * s * (3 - 2 * s); const Vec3 r = rotvec2(F.u, F.nl), u = norm(rotBy(F.u, mul(r, w))), f = tangent(rotBy(F.f, mul(r, w)), u); Quat q = qbasis(cross(f, u), u, mul(f, -1));
  if (F.hop && F.roll != 0) q = qmul(q, qaxis(Z, -F.roll * smooth(0.05, 0.95, s)));
  const double yaw = -yawOf(m, F) * s; if (F.flip != 0) { const Vec3 ax = F.axis != 0 ? norm(add(mul(X, jcos(F.axis)), mul(Z, -m.dir * jsin(F.axis)))) : X; q = qmul(q, qaxis(ax, -F.flip * F.way * 2 * kPi * s)); }
  if (F.tilt != 0) { const double b = sq(jsin(kPi * s)) * F.tilt * DEG; const Vec3 ax = norm(V(0.8 * F.way, 0, -m.dir * F.way * 0.6)); q = qmul(q, qaxis(ax, b)); }
  return truthy(yaw) ? qmul(q, qaxis(Y, yaw)) : q;
}

/* 单手倒立：手撑在沿口上，沿管子方向的速度由手臂收掉，人在手的上方停一下，再推开落回墙面。
   重心走三段：离地 → 停在手上方（三次曲线，首尾速度接得上）→ 撑住 → 推开后照常抛物线 */
void plantStart(Core& sim, State& S, MoveState& m, FlyState& F) {
  const World& T = sim.T; const double g = sim.P.g, h = orOne(jhypot(S.n.x, S.n.z)), ox = -S.n.x / h, oz = -S.n.z / h, lx = -oz, lz = ox, va = S.v.x * lx + S.v.z * lz, t1 = clampv(S.v.y / g, 0.32, 0.48), t2 = t1 + 0.32, sh = va * t1 / 2;
  double x = S.p.x + lx * sh, z = S.p.z + lz * sh; for (int32_t k = 0; k < 24; k++) { const double a = T.height(x, z), b = T.height(x + ox * 0.12, z + oz * 0.12); if ((b - a) / 0.12 < 0.6) break; x += ox * 0.12; z += oz * 0.12; } x += ox * 0.12; z += oz * 0.12;
  const Vec3 H = V(x, T.height(x, z), z); const double up = clampv(S.c.y + S.v.y * t1 / 2 - H.y, 0.6, 0.96); const Vec3 c1 = V(x - ox * 0.3, H.y + up, z - oz * 0.3), v1 = V(-ox * 0.25 + lx * va * 0.06, 0, -oz * 0.25 + lz * va * 0.06), v2 = V(-ox * 1.25 + lx * va * 0.25, -0.4, -oz * 1.25 + lz * va * 0.25), c2 = V(c1.x + (v1.x + v2.x) / 2 * (t2 - t1), c1.y + (v1.y + v2.y) / 2 * (t2 - t1), c1.z + (v1.z + v2.z) / 2 * (t2 - t1));
  PlantState& p = F.plant; p.has = true; p.t1 = t1; p.t2 = t2; p.k[0] = {S.c, S.v, c1, v1, 0, t1}; p.k[1] = {c1, v1, c2, v2, t1, t2}; m.hasHand = true; m.hand = H; Landing q = landSpot(sim, v2, c2); q.t += t2; p.pred = q; p.vl = V(v2.x, v2.y - g * (q.t - t2), v2.z); S.pred = q; F.T = q.t; F.nl = q.n;
}
} // namespace

/* 这个动作在当前流派下至少要多久滞空：表里的下限和角动量算出来的取大 */
double needTime(const Params& P, const MoveDef& m) {
  if (!m.air) return 0; const AirDef& a = m.a; const Amt A = amount(a.half, a.flip, a.tilt); double t = a.tmin; if (a.plant) return t; /* 手撑在沿口上，翻身的力矩由手给 */
  if (A.s + A.f > 0.1) t = mx(t, load(P, A, a.open ? 0.4 : 0.72) / (limit(P, A) * 0.9) + kTail + kRamp + 0.06); return t;
}

void startFly(Core& sim, State& S, MoveState& m, const MoveDef& M) {
  const Params& P = sim.P; const AirDef& a = M.a; const bool air = M.air, hop = !air, mid = m.mid; const double T = mx(0.25, S.pred.t - S.air.t);
  m.fly = FlyState{}; FlyState& F = m.fly; F.has = true; F.half = air ? a.half : M.g.half; F.flip = air ? a.flip : 0; F.tilt = air ? a.tilt : 0; F.axis = air && a.axis != 0 ? a.axis * DEG : 0; F.grab = air && m.amt == 0 /* 只够一下的不算抓到 */ ? a.grab : 0; if (air && a.tweak) { F.tw = true; F.twPitch = a.pitch; F.twRoll = a.roll; F.twYaw = a.yaw; } F.open = air && a.open; F.hop = hop;
  F.tail = m.hasWall ? 0.2 : kTail + (air && (a.flip != 0 || a.tilt != 0) && !mid && S.pred.hasTf && S.pred.tf != 0 ? clampv(S.pred.t - S.pred.tf, 0, 0.5) : 0); /* 墙面是斜着迎上来的，板先碰到，早点转完；翻的动作要在身子还让得开雪面的时候转完 */ F.T = T; F.t0 = S.air.t; F.u = norm(S.n); F.nl = S.pred.n; F.way = S.dir;
  if (air && a.plant && m.hasWall) plantStart(sim, S, m, F);
  if (mid) F.u = norm(qrot(S.q, Y));
  F.f = tangent(mid ? qrot(S.q, V(0, 0, -1)) : S.t, F.u); if (hop) F.roll = (m.fix ? -m.keep * S.dir * clampv(std::fabs(S.phi) * 0.85, P.combo.tilt, P.combo.tiltMax) /* 自己起跳的换刃：离地时倾得浅，也要换得过去；落地前别倾太深，不然落地那一下会把人压倒，剩下的贴着雪再倾 */ : clampv(-S.phi * 0.85, -48 * DEG, 48 * DEG)) * (F.half != 0 ? -1 : 1);
  aim(sim, S, F, 1); const Amt A = amount(yawOf(m, F) / kPi, F.flip, F.tilt); if (A.s + A.f > 0.1) { // 按计划的收身曲线，算出刚好转完要多少角动量
    double q = 0; const int32_t n = 40; const double dt = (F.T - F.tail) / n; for (int32_t k = 0; k < n; k++) { const double t = (k + 0.5) * dt; q += smooth(0, kRamp, t) * dt / load(P, A, plan(t, F.T)); } F.L = air && a.plant ? 1 / q : mn(1 / q, limit(P, A) * 1.08); if (sim.A.air < 0.5 && !m.perfect) F.L *= 1 - clampv(std::fabs(m.err) * 0.1, 0, 0.13); // 写实档：时机没踩准，劲没使满
  }
  F.d0 = qmul(qconj(target(m, F, 0)), S.q); S.air.t1 = 0;
}

/* 撑着手的时候，重心和速度从曲线上取。返回 false = 已经推开 */
bool plantStep(State& S, const FlyState& F) {
  const PlantState& P = F.plant; const double t = S.air.t - F.t0; if (!P.has || t >= P.t2) return false; const PlantCurve& s = P.k[t < P.t1 ? 0 : 1]; const double T = s.f - s.e, u = (t - s.e) / T, u2 = u * u, u3 = u2 * u;
  const double H[4] = {2 * u3 - 3 * u2 + 1, (u3 - 2 * u2 + u) * T, 3 * u2 - 2 * u3, (u3 - u2) * T}, D[4] = {(6 * u2 - 6 * u) / T, 3 * u2 - 4 * u + 1, (6 * u - 6 * u2) / T, 3 * u2 - 2 * u}; const auto f = [](const double* K, double a, double b, double c, double d) { return K[0] * a + K[1] * b + K[2] * c + K[3] * d; };
  S.c = V(f(H, s.a.x, s.b.x, s.c.x, s.d.x), f(H, s.a.y, s.b.y, s.c.y, s.d.y), f(H, s.a.z, s.b.z, s.c.z, s.d.z)); S.v = V(f(D, s.a.x, s.b.x, s.c.x, s.d.x), f(D, s.a.y, s.b.y, s.c.y, s.d.y), f(D, s.a.z, s.b.z, s.c.z, s.d.z)); return true;
}

/* 拧板：前 back 成的时间里拧出去再拧回来，对半分，剩下的时间板是正的，提前碰雪也不歪。还剩多久照板中间和两头离雪多高算，谁先碰到听谁的 */
static double shiftYaw(Core& sim, const State& S, const MoveState& m, double yaw, double t) {
  const World& T = sim.T; const double g = sim.P.g; const Vec3 p = S.p; const double h = T.height(p.x, p.z); const Vec3 f = qrot(airBoardQuat(S), V(0, 0, -1)); const double l = sim.P.board.effEdge / 2, v = S.v.y - (T.height(p.x + S.v.x * 0.05, p.z + S.v.z * 0.05) - h) / 0.05, fall = (v + 0.25) / g; double left = 9, up = 9;
  for (const double k : {0.0, l, -l}) { const double gap = p.y + f.y * k - T.height(p.x + f.x * k, p.z + f.z * k), q = v * v + 2 * g * (gap + 0.01); up = mn(up, gap); left = mn(left, mx(0, fall, q > 0 ? (v + std::sqrt(q)) / g : 0)); } // 还埋着的，要等开始往下走才算落地
  const double q = jsin(kPi * clampv(t / mx(0.1, (t + left) * sim.P.combo.back), 0, 1)); return m.dir * yaw * DEG * m.amt * mn(q * q, smooth(0.02, sim.P.combo.clear, up)); // 离雪近的时候不拧
}
void flyStep(Core& sim, State& S, MoveState& m, double dt) {
  const Params& P = sim.P; FlyState& F = m.fly; AirState& a = S.air; const double t = a.t - F.t0, left = mx(0.01, S.pred.t - a.t); const Quat keep = S.q; aim(sim, S, F, dt); const double yaw = yawOf(m, F); const Amt A = amount(yaw / kPi, F.flip, F.tilt); const double rem = 1 - F.sig, go = left - F.tail, lf = mx(0.01, left - F.tail + kTail);
  /* 收多紧：剩下的角度要在剩下的时间里转完 */
  double want = F.open ? 0 : F.grab != 0 || F.tw ? 0.75 : 0.45; if (F.L != 0) { const double o = mn(0.14, 0.5 * mx(go, 0)); double lo = 0, hi = 1; for (int32_t k = 0; k < 6; k++) { const double u = (lo + hi) / 2, q = F.L * (mx(0, go - o) / load(P, A, u) + o / load(P, A, mn(u, 0.35))); if (q < rem) lo = u; else hi = u; } want = mx(kOpen * 0.3, (lo + hi) / 2); }
  if (left < 0.16) want = mn(want, 0.35); S.tuck += clampv(want - S.tuck, -P.air.shapeRate * dt, P.air.shapeRate * dt);
  double rate; if (F.L != 0) { rate = F.L / load(P, A, S.tuck) * smooth(0, kRamp, t); rate = mn(rate, 1.6 * rem / mx(0.02, lf)); } else rate = mx(0, mn(1.6 * rem / mx(0.02, lf), 1.5 / F.T)); F.sig = mn(1, F.sig + rate * dt);
  /* 离地那一刻的姿态和计划有差（立着刃、歪着身子），用前半程慢慢收掉 */
  const double k = 1 - smooth(0, F.hop ? 0.96 * F.T : mn(0.55, 0.6 * F.T), t); const Vec3 d = rotvec(F.d0); Quat q = target(m, F, F.sig); if (k > 0) q = qmul(q, qvec(mul(d, k))); q = qnorm(q);
  const Vec3 om = mul(rotvec(qmul(q, qconj(keep))), 1 / dt); const double l = len(om), lim = 15; if (l > lim) q = qnorm(qmul(qvec(mul(om, lim * dt / l)), keep)); S.q = q; S.om = l > lim ? mul(om, lim / l) : om;
  a.spin = m.dir * kPi * F.half * F.sig + F.e * F.sig; a.flip = 2 * kPi * F.flip * F.sig; a.roll = F.tilt != 0 ? F.tilt * DEG * jsin(kPi * F.sig) : 0; if (F.half != 0) m.ang = F.sig;
  m.phase = mx(m.phase, lerp(m.cut[0], m.cut[1], clampv(t / mx(0.1, t + left), 0, 1))); m.dur = t + left; m.T = m.dur;
  /* 抓板、板的摆幅：四肢动作，不产生转动 */
  const double on = smooth(0.08, 0.26, t) * smooth(0.14, 0.34, left); a.grab = F.grab != 0 && t > 0.1 && left > 0.14 ? F.grab : 0; if (a.grab != 0) { a.grabT += dt; a.grabs[a.grab] += dt; }
  F.adj.yaw = F.twYaw * DEG * on; F.adj.pitch = F.twPitch * DEG * on; F.adj.roll = F.twRoll * DEG * on; if (m.id == moves::shifty) F.adj.yaw = shiftYaw(sim, S, m, F.twYaw, t);
}
} // namespace sbcore
