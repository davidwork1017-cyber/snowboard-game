/* 前进方向：单脚蹬永远板头朝前，倒滑慢下来先转半圈；慢的时候按一次键记一次镜头朝向，坡上只挑滑得动的方向。照网页版 face.js。 */
#include "core.h"

namespace sbcore {
namespace {
/* 转哪一侧：差得不多走近的那边；差不多正好反着时挑顺手的 */
double handy(const Core& sim, const State& S, const Input& i, double e, double nose) {
  if (std::fabs(e) < sim.P.face.even) return e; const FaceState& F = S.fc; const double a = wrapPi(F.dn - nose), s = std::fabs(i.steer) > 0.3 ? sgn(i.steer) : std::fabs(S.w) > 0.5 ? sgn(S.w) : F.sl > 0.06 && std::fabs(a) < 170 * DEG ? orOne(sgn(a)) : sim.P.goofy ? -1 : 1;
  return e * s < 0 ? e + s * 2 * kPi : e;
}

/* 从滚落线量的角度 a，坡太陡去不了时换成去得了的里面离它最近的 */
double reach(const Core& sim, State& S, double a, double nose) {
  const auto& K = sim.P.face; FaceState& F = S.fc; const double run = jacos(clampv(((S.sn.has ? S.sn.mu : 0.04) + 0.05 + 0.13 * S.loose) / mx(F.sl, 0.01), 0.12, 0.95)), lim = lerp(kPi, mn(run, K.across), smooth(K.climb[0], K.climb[1], F.sl));
  if (std::fabs(a) <= lim) { F.side = 0; return a; } if (std::fabs(a) < K.even) F.side = sgn(a); else if (F.side == 0) F.side = orOne(sgn(wrapPi(nose - F.dn))); return F.side * lim;
}
} // namespace

/* 停着放到坡上时的朝向：朝山上的转到横着、板头略朝下，松开不管也是板头先走。flat：一定横着，不管原来朝哪 */
double noseDown(const Core& sim, double x, double z, double yaw, bool flat) {
  const World& T = sim.T; const double e = 0.6, gx = (T.height(x + e, z) - T.height(x - e, z)) / (2 * e), gz = (T.height(x, z + e) - T.height(x, z - e)) / (2 * e); if (!(jhypot(gx, gz) > 0.02)) return yaw;
  const double dn = jatan2(-gx, gz), d = wrapPi(yaw - dn), lim = kPi / 2 - sim.P.face.nose[0]; return !flat && std::fabs(d) <= lim ? yaw : wrapPi(dn + (d < 0 ? -lim : lim));
}

/* 每步调一次，在 escapeStep、driveStep 前面。写出 S.fc（接管转向的程度、板头角速度、这会儿能使几成劲）和 S.rev（正在转半圈） */
void faceStep(Core& sim, State& S, const Input& i, double dt) {
  const auto& K = sim.P.face; FaceState& F = S.fc; const double sp = S.sp; const bool W = mx(i.push, i.crouch) > 0.1 || S.wantT > 0.5; const double st = std::fabs(i.steer) > 0.3 ? i.steer : 0, nose = jatan2(S.t.x, -S.t.z);
  const bool key = mx(i.push, i.crouch) > 0.1 || st != 0, came = S.tick - F.tick > 1; if (came) { F.on = F.keep = false; F.k = F.w = F.rate = F.err = F.side = F.turn = 0; F.sl = -1; } F.tick = S.tick; // 刚从空中、摔倒、步行回来
  /* 什么时候记镜头 */
  const bool rest = sp < 0.4 && !F.rest; if (rest) F.rest = true; else if (sp > 1.5) F.rest = false;
  if (key && i.brake < 0.2) { if (F.off > K.again || came || rest) { F.on = F.keep = i.hasView && sp < K.v[0]; if (F.on) { F.goal = i.viewYaw; F.side = 0; } } F.off = 0; } else { F.off += dt; if (F.off > K.again) F.on = F.keep = false; } if (sp > K.v[1]) F.on = F.keep = false;
  const double wall = !S.hasWallT ? 1 : smooth(1, 2.6, S.time - S.wallT); const bool free = i.brake < 0.2 && !i.jump && !S.mv.has && S.popT <= 0 && S.pushT <= 0 && !S.launch, bad = lost(S), tail = S.esc.has && S.esc.tail;
  if (F.sl < 0 || tickOf(S) % 16 == 0) { const World& T = sim.T; const double e = K.span, gx = (T.height(S.p.x + e, S.p.z) - T.height(S.p.x - e, S.p.z)) / (2 * e), gz = (T.height(S.p.x, S.p.z + e) - T.height(S.p.x, S.p.z - e)) / (2 * e); F.sl = jhypot(gx, gz); F.dn = F.sl > 0.01 ? jatan2(-gx, gz) : nose; }

  /* ---- 镜头 → 要去的朝向 ---- */
  const double see = F.on && free && !bad && !tail && wall > 0 ? smooth(K.v[1], K.v[0], sp) * wall : 0; F.push = 1;
  if (see > 0) {
    F.yaw = wrapPi(F.dn + reach(sim, S, wrapPi(F.goal + st * K.lean - F.dn), nose)); if (std::fabs(wrapPi(F.yaw - nose)) < K.done) F.on = false; if (tickOf(S) % 12 == 0 || F.k <= 0) F.to = sidestep(sim, S.p, F.yaw);
  }

  /* ---- 倒滑转回来 ---- */
  if (S.mv.has || S.au.spin != 0 || S.au.sw != 0 || (came && S.lastAir.has && S.landT > S.riseT && std::fabs(or0(S.lastAir.spin)) > 90 * DEG)) S.riseT = -9; const bool up = S.time - S.riseT < K.up; // 自己转成倒滑的不算
  RevState& R = S.rev; if (R.has && (i.brake > 0.2 || S.mv.has || tail)) { R = RevState{}; F.at = S.time; }
  if (!R.has && S.dir < 0 && sp >= 0.4 && (up || (sp < K.rev && W)) && free && (up || (!bad && wall > 0.5)) && !tail) {
    const double go = see > 0.5 ? F.to : sp > K.rev ? jatan2(S.v.x, -S.v.z) : wrapPi(F.dn + reach(sim, S, wrapPi(jatan2(S.v.x, -S.v.z) - F.dn), nose)), e = wrapPi(go - nose); // 没给镜头就按滑的方向
    if (std::fabs(e) > 100 * DEG) { F.push = 0; if (S.time - F.at > K.gap && S.time - S.landT > 0.25) { const double arc = handy(sim, S, i, e, nose); R = RevState{}; R.has = true; R.T = (up ? lerp(K.late[0], K.late[1], smooth(0.5, 9, sp)) : lerp(K.time[0], K.time[1], smooth(0.5, K.rev, sp))) * mx(0.75, std::fabs(arc) / kPi); R.arc = arc; F.at = S.time; F.turn = 0; } }
  }
  if (R.has) {
    R.t += dt; const double u = mn(1, R.t / R.T); R.want = R.arc * u * u * (3 - 2 * u); R.rate = R.arc * 6 * u * (1 - u) / R.T; R.k = smooth(0, 0.12, u) * smooth(1, 0.85, u); F.push = smooth(0.8, 1, u); F.w = F.k = F.rate = F.err = 0; F.at = S.time;
    if (u >= 1 && ((std::fabs(R.arc - R.psi) < 3 * DEG && std::fabs(S.w) < 0.4) || R.t > R.T + 0.3)) R = RevState{}; return;
  }

  /* ---- 慢的时候把板头转向 F.to ---- */
  F.k = clampv(F.k + (see > 0 ? dt / 0.1 : -dt / 0.15), 0, 1); F.w = see > 0 ? F.k * see : 0; if (!(F.w > 0)) { F.rate = F.err = F.turn = 0; return; }
  double e = wrapPi(F.to - nose); const bool away = std::fabs(e) > 100 * DEG;
  if (away && F.turn == 0) { if (S.time - F.at > K.gap) F.turn = sgn(handy(sim, S, i, e, nose)); } else if (F.turn != 0 && std::fabs(e) < 60 * DEG) { F.turn = 0; F.at = S.time; } // 掉头认准一侧，转完隔一会儿才许再掉头
  if (F.turn != 0 && e * F.turn < 0 && away) e += F.turn * 2 * kPi; F.err = e; const double top = lerp(K.turn[0], K.turn[1], smooth(0.5, K.v[0], sp));
  F.rate = away && F.turn == 0 ? 0 : clampv(K.gain * sgn(e) * mx(0, std::fabs(e) - K.dead), -top, top); F.push *= 1 - F.w * smooth(25 * DEG, 60 * DEG, std::fabs(e));
}
} // namespace sbcore
