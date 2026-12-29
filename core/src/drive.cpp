/* 按住 W 主动发力，和冲跳台太快的提示。照网页版 drive.js、kick.js。 */
#include "core.h"

namespace sbcore {
/* 快停下来时单脚蹬，慢的时候两脚扣着前后挪板，快一点两脚站住蹲起压板，坡上收身往下扑。单脚蹬要先把后脚从固定器里拿出来（S.rear 0 → 1），没拿出来以前用挪板的力顶着。几段共用一条“越快越使不上劲”的加速度曲线 */
void driveStep(Core& sim, State& S, const Input& i, double dt) {
  const Params& P = sim.P; const AssistParams& A = sim.A; const auto& K = P.drive; DriveState& D = S.drv; const FaceState& F = S.fc; const double v = S.sp; const bool back = S.esc.has && S.esc.tail; const double fwd = S.fwd = back ? -1 : v < P.face.rev ? 1 : S.dir, /* 劲往哪头使：慢的时候只往板头，陷住了用板尾出去时除外 */ down = -S.t.y * fwd, r0 = S.rear, slope = jhypot(S.n.x, S.n.z) / mx(0.2, S.n.y); double W = mx(i.push, i.crouch), most = 99; (void)slope;
  const bool sk = is(S, Mode::Skate); const int32_t kSkate = code(Drive::Skate), kPump = code(Drive::Pump), kTuck = code(Drive::Tuck), kShuffle = code(Drive::Shuffle);
  /* 新手不知道要蹬：几乎停在缓处又按着方向，就替他蹬几脚 */
  if (A.push != 0 && W == 0 && i.brake < 0.3 && !i.jump && std::fabs(i.steer) > 0.3) { const auto& Q = slope < K.flat ? K.autoV : K.stuck; /* 坡上自己溜得动，快停住了才帮一把，动起来就收 */ if (S.wantT > 0.5 || D.kind == kSkate || D.kind == kShuffle ? v < Q[1] && down < 0.14 : v < Q[0] && std::fabs(down) < 0.16) { S.wantT += dt; if (S.wantT > 0.5) { W = 0.7; most = Q[1]; } } else S.wantT = 0; } else S.wantT = 0;
  const double see = S.guard.has ? 1 - mx(smooth(0.1, 0.6, S.guard.thick), smooth(0, 0.6, S.guard.slow)) * S.guard.cruise : 1; // 在密林里、前面断了路，就不使劲。玩家关了自动减速，cruise 慢慢落到 0，这里照样使劲
  const double wall = !S.hasWallT ? 1 : smooth(1, 2.6, S.time - S.wallT); // 半管里 W 只管蹲起，不推
  const double go = A.drive != 0 && W > 0.1 && i.brake < 0.3 && !i.jump && S.popT <= 0 ? W * F.push * wall * smooth(0.62, 0.88, S.n.y) * see * smooth(0.45, 0.8, S.bal) * (1 - (S.gut.has ? S.gut.k : 0)) /* 窄沟里由脱困那段顺着沟推 */ : 0;
  D.on += clampv(go - D.on, -K.off * dt, K.up * dt);
  /* 动作：换动作只在一下做完的时候换，不会蹬到一半 */
  const double steep = smooth(K.steep[0], K.steep[1], down); const bool foot = D.kind == kSkate || S.rear > 0; const int32_t want = !back && fwd > 0 && v < (foot ? K.skate[1] : K.skate[0]) && steep < 0.5 ? kSkate : (back || fwd > 0) && v < (foot || D.kind == kShuffle ? K.shuffle[1] : K.shuffle[0]) && steep < 0.5 ? kShuffle : v > (D.kind == kTuck ? K.tuck[0] : K.tuck[1]) || steep >= (D.kind == kTuck ? 0.4 : 0.6) ? kTuck : kPump;
  if (D.on > 0.02) {
    if (D.kind == 0) { D.kind = want == kSkate ? kShuffle : want; D.ph = 0; }
    if (D.kind == kShuffle && want == kSkate) { S.rear = mn(1, S.rear + dt / K.out[0]); if (S.rear >= 1) { D.kind = kSkate; D.ph = 0; D.side = 0; } } // 后脚拿出来了才蹬
    const double T = D.kind == kSkate ? lerp(K.period[0], K.period[1], smooth(0, K.skate[1], v)) : K.period[D.kind == kShuffle ? 3 : 2], p = D.ph + dt / T; D.ph = std::fmod(p, 1);
    if ((p >= 1 || D.kind == kTuck || ((back || S.rev.has) && D.kind == kSkate) || (!back && fwd < 0 && D.kind == kShuffle)) && want != D.kind && !(want == kSkate && D.kind == kShuffle)) { D.kind = want == kSkate ? kShuffle : want; D.ph = 0; D.side = 0; }
    if (p >= 1 && D.kind == kPump) D.side = D.side > 0 ? -1 : 1;
    if (D.kind == kPump && D.side == 0) D.side = 1;
  } else if (D.kind != 0 && !(W > 0.1)) { D.kind = 0; D.ph = 0; D.side = 0; }
  if (D.kind != kSkate && !(D.on > 0.02 && D.kind == kShuffle && S.rear > r0)) S.rear = mx(0, S.rear - dt / K.out[1]); // 扣回去
  if ((D.kind == kSkate) != sk) { setMode(S, sk ? Mode::Ride : Mode::Skate); S.modeT = 0; sim.emit(EventKind::Skate, {sk ? 0.0 : 1.0}); }
  if (D.kind == kSkate) S.skateT += dt;
  const double w = D.kind == kSkate ? 0.35 + 0.65 * (D.ph < 0.5 ? kPi * jsin(2 * kPi * D.ph) : 0) : D.kind == kPump ? 1 - 0.6 * jcos(2 * kPi * D.ph) : D.kind == kShuffle ? K.shove + 0.6 * jsin(2 * kPi * D.ph) : 1; // 平均都是 1，挪板稍大一点，补上起步时后脚往外拿的那一会儿
  D.w += ((D.kind != 0 ? w : 0) - D.w) * (1 - jexp(-dt / 0.04));
  const double a = along(K.acc, v) + K.dive * smooth(K.slope[0], K.slope[1], down) * smooth(lerp(K.fade[1], K.fade[2], smooth(0.07, 0.26, down)), K.fade[0], v) + K.climb * smooth(0.02, 0.09, -down) * smooth(5, 2.5, v) + K.res * mn(K.resMax, S.snowA) * S.loose * smooth(K.resV[1], K.resV[0], v);
  S.skateF = D.on * D.w * a * A.drive * P.body.mass * smooth(most, most - 1.2, v) * clampv(S.aN / (9.81 * S.n.y), 0, 1.2);
  D.crouch = D.kind == kSkate ? 0.3 : D.kind == kShuffle ? 0.34 + 0.08 * jsin(2 * kPi * D.ph) : D.kind == kPump ? 0.58 - 0.36 * jcos(2 * kPi * D.ph) : 1;
}

/* 冲向跳台时看看是不是太快：照现在的速度滑到台口、跳出去，落点会不会过了落坡末端。只读地形和速度，不碰滑行 */
namespace {
constexpr double kSee = 60, kWide = 4, kLate = 1.1, kGone = 0.35, kOver = 2, kBack = 6, kKeep = 0.25, kPopV = 0.8, kDrag = 0.05, kAir = 0.0042, kPush = 0.4; // 各数的含义见 kick.js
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
