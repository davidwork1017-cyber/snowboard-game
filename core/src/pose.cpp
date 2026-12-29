/* 公开姿态和视线。照网页版 pose.js、look.js。
   姿态：把各模式的内部量换算成“板、重心”的世界姿态，并保证逐子步连续；换模式时的差值、超过人体可能速度的部分记成偏移，按临界阻尼收回。 */
#include "core.h"

namespace sbcore {
Vec3 rotvec(const Quat& q) { const double s = q.w < 0 ? -1 : 1, l = jhypot(q.x, q.y, q.z); if (l < 1e-9) return V(2 * q.x * s, 2 * q.y * s, 2 * q.z * s); const double a = 2 * jatan2(l, q.w * s); return V(q.x * s * a / l, q.y * s * a / l, q.z * s * a / l); }
Vec3 boardPos(const Core& sim, const State& S) { // 立刃时板底中心抬高半个板宽；压板时脚下的支点是板头或板尾，板的中心往另一头挪、往上抬
  const Vec3 p = mad(S.p, S.n, sim.P.board.waist / 2 * jsin(std::fabs(S.th)) - (S.e - S.mean) * 0.5); if (S.pk == 0) return p;
  const double d = -S.pk * sim.P.board.effEdge / 2, a = S.pk * PRESS; return mad(mad(p, S.t, d * jcos(a)), S.n, -d * jsin(a));
}
namespace {
struct Pose3 { Vec3 p; Quat q; Vec3 c; };
Pose3 rawPose(const Core& sim, const State& S) {
  switch (static_cast<Mode>(S.mode)) {
    case Mode::Air: return {S.p, airBoardQuat(S), S.c};
    case Mode::Crash: case Mode::Getup: return {S.p, S.q, S.c};
    case Mode::Hike: case Mode::Lift: return {S.p, boardQuat(S), S.c};
    default: return {boardPos(sim, S), boardQuat(S), comOf(S)};
  }
}
void decay(Vec3& x, Vec3& v, double w, double dt) { const double e = jexp(-w * dt); const Vec3 t = add(v, mul(x, w)), x1 = mul(mad(x, t, dt), e), v1 = mul(mad(v, t, -w * dt), e); x = x1; v = v1; } // 临界阻尼的精确解
constexpr double kCapBoard = 10.5, kCapSeen = 12.5, kCapCom = 1.6, kCapSway = 5, kCapTurn = 14; // 单步允许的板相对速度、板和看得见的重心之间的相对速度、重心修正速度、滑行时倾身让重心横移的速度 m/s、板角速度 rad/s
} // namespace

/* 不在滑行时，看得见的腿和受力的腿差的那几厘米临界阻尼收回；滑行时由 ride.cpp 算 */
void sitFade(State& S, double w, double dt) { const double e = jexp(-w * dt), t = S.sOv + S.sO * w; S.sO = (S.sO + t * dt) * e; S.sOv = (S.sOv - w * t * dt) * e; }
/* 看得见的重心：沿腿的方向挪 S.sO 米。c 仍是受力用的，物理只读那一份 */
static Vec3 seen(const State& S, const Vec3& p, const Vec3& c) { const Vec3 d = sub(c, p); const double l = len(d); return S.sO != 0 && l > 0.1 ? mad(c, d, S.sO / l) : c; }

void poseStep(Core& sim, State& S, double dt, bool switched) {
  const Pose3 r = rawPose(sim, S); PoseState& O = S.pose;
  if (!O.has) { O.has = true; O.p = r.p; O.q = r.q; O.c = r.c; O.s = seen(S, r.p, r.c); S.off = PoseOffset{}; S.off.has = true; return; }
  PoseOffset& f = S.off; const bool air = is(S, Mode::Air); decay(f.p, f.pv, air ? 7 : 13, dt); // 空中腿本来就在动，偏移收得慢些，不叠出太大的加速度
  decay(f.c, f.cv, 11, dt); decay(f.r, f.rv, 11, dt);
  /* 重心：应该正好走 vel·dt */
  Vec3 c = add(r.c, f.c); const Vec3 ec = sub(mad(O.c, S.v, dt), c); const double lc = len(ec), mc = (isRide(S) ? kCapSway : air ? kCapCom + (kCapSway - kCapCom) * jexp(-S.air.t / 0.25) /* 刚离地时接着滑行时的上限，慢慢收 */ : kCapCom) * dt;
  if (switched) { f.c = add(f.c, ec); c = add(c, ec); } else if (lc > mc) { const double k = 1 - mc / lc; f.c = mad(f.c, ec, k); c = mad(c, ec, k); }
  /* 板：相对重心的速度有上限 */
  Vec3 p = add(r.p, f.p); const Vec3 ep = sub(add(O.p, sub(c, O.c)), p); const double lp = len(ep), mp = kCapBoard * dt;
  if (switched) { const Vec3 e = S.hasRelV ? mad(ep, S.relV, dt) : ep; f.p = add(f.p, e); p = add(p, e); } else if (lp > mp) { const double k = 1 - mp / lp; f.p = mad(f.p, ep, k); p = mad(p, ep, k); }
  /* 落地衔接时不让板底穿到雪面下面去 */
  if (isRide(S)) { const double y = sim.T.height(p.x, p.z) - S.pen - 0.004; if (p.y < y) f.pv = V(f.pv.x, f.pv.y + mn(90 * dt, (y - p.y) * 30), f.pv.z); }
  /* 板姿态 */
  Quat q = qnorm(qmul(qvec(f.r), r.q)); const Vec3 er = rotvec(qmul(O.q, qconj(q))); const double lr = len(er), mr = kCapTurn * dt;
  if (switched ? lr > 0.004 : lr > mr) { const double k = switched ? 1 : 1 - mr / lr; const Quat q1 = qnorm(qmul(qvec(mul(er, k)), q)); f.r = rotvec(qmul(q1, qconj(r.q))); q = q1; }
  /* 看得见的重心也按同样的上限走，超出的记成偏移慢慢收 */
  decay(f.s, f.sv, 11, dt); Vec3 s = add(seen(S, p, c), f.s); const Vec3 es = sub(mad(O.s, S.v, dt), s); const double ls = len(es); if (ls > mc) { const double k = 1 - mc / ls; f.s = mad(f.s, es, k); s = mad(s, es, k); }
  /* 高速蹭到树时两份修正会叠到一起，板对看得见的重心再限一次 */
  const Vec3 er2 = sub(sub(p, s), sub(O.p, O.s)); const double l2 = len(er2), m2 = kCapSeen * dt; if (!switched && l2 > m2) { const double k = 1 - m2 / l2; f.p = mad(f.p, er2, -k); p = mad(p, er2, -k); }
  S.relV = mul(sub(sub(p, c), sub(O.p, O.c)), 1 / dt); S.relR = sub(S.relV, sub(f.pv, f.cv)); S.hasRelV = S.hasRelR = true;
  O.s = s; O.p = p; O.q = q; O.c = c; // relV 看得见的板相对速度，relR 去掉衔接偏移后的
}

/* 视线方向：yaw 0 = 朝 -z，向 +x 为正；pitch 向上为正。滑行看弯内和前方目标，空中看落点；二阶临界阻尼滤波并限速 */
void lookStep(Core& sim, State& S, double dt) {
  const auto& C = sim.P.look; const World& T = sim.T; LookState& K = S.look; const Vec3 p = S.p; const double eye = S.p.y + 1.5; double x, y, z;
  if (tickOf(S) % 8 == 0 || !K.hasT) { // 目标 30 Hz 更新，滤波 240 Hz
    const double sp = jhypot(S.v.x, S.v.z);
    if (is(S, Mode::Air) && S.pred.has) { x = S.pred.x; y = S.pred.y; z = S.pred.z; }
    else {
      const Vec3 f = S.t; const double hv = sp > 1.2 ? jatan2(S.v.x, -S.v.z) : jatan2(f.x * S.dir, -f.z * S.dir), hold = smooth(0.8, 2, sp);
      const double turn = is(S, Mode::Ride) && sp > 1 ? clampv(or0(S.aP) / mx(sp, 4) * C.ahead, -C.maxYaw, C.maxYaw) : 0;
      double yaw = hv + turn * hold; const double d = mx(7, sp * 1.25);
      if (sim.hasLook) { // 下一道门或自动驾驶的目标点
        const double dx = sim.lookX - p.x, dz = sim.lookZ - p.z, dist = jhypot(dx, dz), e = wrapPi(jatan2(dx, -dz) - hv);
        yaw = hv + lerp(wrapPi(yaw - hv), clampv(e, -C.maxYaw, C.maxYaw), 0.65 * smooth(90, 35, dist) * smooth(1, 5, dist) * smooth(1.9, 1.1, std::fabs(e)));
      }
      x = p.x + jsin(yaw) * d; z = p.z - jcos(yaw) * d; y = T.height(x, z) + 0.6;
      K.dist = d;
    }
    const double dx = x - p.x, dz = z - p.z, l = mx(0.8, jhypot(dx, dz));
    K.hasT = true; K.ty = jatan2(dx, -dz); K.tp = clampv(jatan2(y - eye, l), -1.25, 0.9);
    if (is(S, Mode::Crash)) { K.ty = or0(K.yaw); K.tp = -0.25; }
  }
  const double w = C.freq; const auto st = [w, dt](double v, double e, double lim) { return clampv(v + (w * w * e - 2 * w * v) * dt, -lim, lim); };
  K.vy = st(K.vy, wrapPi(K.ty - K.yaw), C.maxRate); K.yaw = wrapPi(K.yaw + K.vy * dt);
  K.vp = st(K.vp, K.tp - K.pitch, C.maxRate * 0.7); K.pitch += K.vp * dt;
}
} // namespace sbcore
