/* 按住 W 主动发力，和冲跳台太快的提示。照 src/sim/drive.js、kick.js。 */
#include "core.h"

namespace sbcore {
/* 慢的时候单脚蹬，快一点两脚站住蹲起压板，坡上收身往下扑。三段共用一条“越快越使不上劲”的加速度曲线 */
void driveStep(Core& sim, State& S, const Input& i, double dt) {
  const Params& P = sim.P; const AssistParams& A = sim.A; const auto& K = P.drive; const double v = S.sp, down = -S.t.y * S.dir, slope = jhypot(S.n.x, S.n.z) / mx(0.2, S.n.y); double W = mx(i.push, i.crouch), most = 99; (void)slope;
  const bool sk = is(S, Mode::Skate);
  /* 新手不知道要蹬：几乎停在缓处又按着方向，就替他蹬几脚 */
  if (A.push != 0 && W == 0 && i.brake < 0.3 && !i.jump && std::fabs(i.steer) > 0.3) { if (sk ? v < K.autoV[1] && down < 0.14 : v < K.autoV[0] && std::fabs(down) < 0.16) { S.wantT += dt; if (S.wantT > 0.5) { W = 0.7; most = K.autoV[1]; } } else S.wantT = 0; } else S.wantT = 0;
  const double see = S.guard.has ? 1 - mx(smooth(0.1, 0.6, S.guard.crowd), smooth(0, 0.6, S.guard.slow)) : 1; // 前面挤、前面断了路，就不使劲
  const double wall = !S.hasWallT ? 1 : smooth(1, 2.6, S.time - S.wallT); // 半管里 W 只管蹲起，不推
  const double go = A.drive != 0 && W > 0.1 && i.brake < 0.3 && !i.jump && S.popT <= 0 ? W * wall * smooth(0.62, 0.88, S.n.y) * see * smooth(0.45, 0.8, S.bal) * (1 - (S.gut.has ? S.gut.k : 0)) /* 窄沟里由脱困那段顺着沟推 */ : 0; DriveState& D = S.drv;
  D.on += clampv(go - D.on, -K.off * dt, K.up * dt);
  /* 动作：换动作只在一下做完的时候换，不会蹬到一半 */
  const int32_t kSkate = code(Drive::Skate), kPump = code(Drive::Pump), kTuck = code(Drive::Tuck);
  const double steep = smooth(K.steep[0], K.steep[1], down); const int32_t want = v < (D.kind == kSkate ? K.skate[1] : K.skate[0]) && steep < 0.5 ? kSkate : v > (D.kind == kTuck ? K.tuck[0] : K.tuck[1]) || steep >= (D.kind == kTuck ? 0.4 : 0.6) ? kTuck : kPump;
  if (D.on > 0.02) {
    if (D.kind == 0) { D.kind = want; D.ph = 0; }
    const double T = D.kind == kSkate ? lerp(K.period[0], K.period[1], smooth(0, K.skate[1], v)) : K.period[2], p = D.ph + dt / T; D.ph = std::fmod(p, 1);
    if ((p >= 1 || D.kind == kTuck) && want != D.kind) { D.kind = want; D.ph = 0; D.side = 0; }
    if (p >= 1 && D.kind == kPump) D.side = D.side > 0 ? -1 : 1;
    if (D.kind == kPump && D.side == 0) D.side = 1;
  } else if (D.kind != 0 && !(W > 0.1)) { D.kind = 0; D.ph = 0; D.side = 0; }
  if ((D.kind == kSkate) != sk) { setMode(S, sk ? Mode::Ride : Mode::Skate); S.modeT = 0; sim.emit(EventKind::Skate, {sk ? 0.0 : 1.0}); }
  if (D.kind == kSkate) S.skateT += dt;
  const double w = D.kind == kSkate ? 0.35 + 0.65 * (D.ph < 0.5 ? kPi * jsin(2 * kPi * D.ph) : 0) : D.kind == kPump ? 1 - 0.6 * jcos(2 * kPi * D.ph) : 1; // 平均都是 1
  D.w += ((D.kind != 0 ? w : 0) - D.w) * (1 - jexp(-dt / 0.04));
  const double a = along(K.acc, v) + K.dive * smooth(K.slope[0], K.slope[1], down) * smooth(lerp(K.fade[1], K.fade[2], smooth(0.07, 0.26, down)), K.fade[0], v) + K.climb * smooth(0.02, 0.09, -down) * smooth(5, 2.5, v) + K.res * mn(K.resMax, S.snowA) * S.loose * smooth(K.resV[1], K.resV[0], v);
  S.skateF = D.on * D.w * a * A.drive * P.body.mass * smooth(most, most - 1.2, v) * clampv(S.aN / (9.81 * S.n.y), 0, 1.2);
  D.crouch = D.kind == kSkate ? 0.3 : D.kind == kPump ? 0.58 - 0.36 * jcos(2 * kPi * D.ph) : 1;
}

/* 冲向跳台时看看是不是太快：照现在的速度滑到台口、跳出去，落点会不会过了落坡末端。只读地形和速度，不碰滑行 */
namespace {
constexpr double kSee = 60, kWide = 4, kLate = 1.1, kGone = 0.35, kOver = 2, kBack = 6, kKeep = 0.25, kPopV = 0.8, kDrag = 0.07, kAir = 0.0042, kPush = 0.3; // 各数的含义见 kick.js
double flyReach(const World& T, double g, const Kicker& k, double m, double v, double W) { // 从台口前 m 米（负数）、速度 v 出发，落点离台口多远
  const auto H = [&](double s) { return T.height(k.x + k.dx * s, k.z + k.dz * s); }; const double e = -0.3; double E = v * v / 2 + g * H(m), s = m, u = v;
  while (s < e) { const double d = mn(1, e - s); s += d; E -= d * (kDrag * g + kAir * u * u - W * kPush); u = std::sqrt(mx(1, 2 * (E - g * H(s)))); }
  const double h0 = H(e), a = (h0 - H(e - kBack)) / kBack, c = 1 / jhypot(1, a), vh = u * c - kPopV * a * c, vy = u * a * c + kPopV * c; double t = 0.2;
  for (; t < 4; t += 0.03) if (h0 + vy * t - g * t * t / 2 < H(e + vh * t)) break; return e + vh * t;
}
} // namespace
void fastStep(Core& sim, State& S, double W, double brake) {
  int32_t cnt = 0; const Kicker* L = sim.T.kickers(cnt); if (!L) return; const double v = jhypot(S.v.x, S.v.z), t0 = S.time; bool on = false, nr = false; const bool air = is(S, Mode::Air);
  if (brake < 0.1) S.fastW = W; // 刹车那会儿仍按刚才按没按 W 来算，不然一松刹车又提示
  if ((isRide(S) || (air && S.fast)) && v > 6 && !S.finished) for (int32_t q = 0; q < cnt; q++) {
    const Kicker& k = L[q];
    const double x = S.p.x - k.x, z = S.p.z - k.z, m = x * k.dx + z * k.dz; if (m > -0.5 || m < -kSee) continue; const double f = (S.v.x * k.dx + S.v.z * k.dz) / v; if (f < 0.85) continue;
    const double y = z * k.dx - x * k.dz, vy = S.v.z * k.dx - S.v.x * k.dz, t = -m / (v * f); if (std::fabs(y) > kWide + 0.12 * -m || std::fabs(y + vy * t) > kWide + 0.1 * -m /* 还能摆正 */ || t < (S.fast ? kGone : kLate)) continue;
    nr = true; on = air /* 颠了一下：先不变 */ || flyReach(sim.T, sim.P.g, k, m, S.sp, or0(S.fastW)) > k.land + (S.fast ? 0 : kOver); break;
  }
  if (on) S.fastT = t0; if (!on && S.fast && nr && t0 - S.fastT < kKeep) return; // 刚合适不到一会儿：等稳了再收
  if (on != S.fast) { S.fast = on; sim.emit(EventKind::Fast, {on ? 1.0 : 0.0}); }
}
} // namespace sbcore
