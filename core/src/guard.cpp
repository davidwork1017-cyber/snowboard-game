/* 看路：沿当前弧线往前看一两秒，前面有树、石头、大落差时给一点侧向加速度的偏置，并在障碍密的地方慢下来。照 src/sim/guard.js，规则写在那边。 */
#include "core.h"

namespace sbcore {
/* 沿某个方向把“贴地滑、飞出去、落下来”在纵剖面上推一遍，返回最重的一次落地：load 落速 ÷ 腿能吸收的速度，s 离起飞点多远，v 落速 */
Drop dropAhead(Core& sim, double x, double z, double dx, double dz, double v, double vy, double reach, double bend) { // bend：每米往右拐多少弧度，离地后按直线走
  const World& T = sim.T; const Params& P = sim.P; const double g = P.g, ds = mx(1.5, v * 0.07), dt = ds / v, cap = std::sqrt(2 * (sim.A.leg - 0.9) * g * 0.86 * (P.body.legStand - P.body.legMin)); double y = T.height(x, z), h0 = y, from = 0, m0 = 0; bool up = false, wall = false; Drop r{0, 1e9, 0};
  double px = x, pz = z, turned = 0; const double X = dx, Z = dz;
  const auto steep = [&](double back) { const double a = px - dx * back, b = pz - dz * back; return jhypot(T.height(a + 0.5, b) - T.height(a - 0.5, b), T.height(a, b + 0.5) - T.height(a, b - 0.5)); };
  for (double s = ds; s < reach || (up && s < reach + 40); s += ds) {
    if (bend != 0 && !up && std::fabs(turned) < 1.2) { turned += bend * ds; const double c = jcos(turned), q = jsin(turned); dx = X * c - Z * q; dz = Z * c + X * q; }
    px += dx * ds; pz += dz * ds; const double h = T.height(px, pz), m = (h - h0) / ds, yb = y + vy * dt - g * dt * dt / 2, vb = vy - g * dt;
    if (yb > h + 0.05) { if (!up) { up = true; from = s; wall = m0 > 0.05 && mx(steep(ds), steep(2 * ds)) > 0.9; /* 从凹墙顶上冲出去会落回墙上，不算落差 */ } y = yb; vy = vb; }
    else { if (up) { const double vn = (m * v - vb) / std::sqrt(1 + m * m), l = vn / cap; if (l > r.load && !wall) r = {l, from, vn}; up = false; } else if (m > m0 && s > ds) { const double vn = v * mn(1.2, std::sqrt(1 + m0 * m0)) * jsin(jatan(m) - jatan(m0)), l = 0.9 * vn / cap; if (l > r.load) r = {l, s, vn}; /* 贴着地冲进急凹坡，压得和落地一样重 */ } y = h; vy = m * v; } h0 = h; m0 = m;
  }
  return r;
}

/* 按“侧向力有滞后、朝向跟着转”往前走一小段，看离障碍最近有多近。返回代价 c 和多久后会碰上 t */
static Seen run(const double (*ob)[3], int32_t cnt, double a0, double a1, double v, double reach, const Params& P) {
  constexpr double DT = 0.12; constexpr int32_t M = 17; const auto& G = P.guard;
  double x = 0, y = 0, h = 0, a = a0, c = 0, t = 9; const double w = clampv(v, 4, 30), k = 1 - jexp(-DT / G.lag);
  for (int32_t i = 1; i <= M && x < reach; i++) {
    const double h0 = h; a += (a1 - a) * k; h = clampv(h + a / w * DT, -1.5, 1.5); const double hm = (h + h0) / 2, ux = jcos(hm), uy = jsin(hm), l = v * DT;
    for (int32_t j = 0; j < cnt; j++) { const double *o = ob[j], px = o[0] - x, py = o[1] - y, s = clampv(px * ux + py * uy, 0, l), d = jhypot(px - ux * s, py - uy * s) - o[2]; if (d < G.margin) { const double q = (0.7 * smooth(G.margin, -0.1, d) + 0.3 * smooth(0, -0.6, d)) * (1.15 - 0.5 * i / M); if (q > c) c = q; if (d < 0.1 && t > 8) t = (i - 1 + s / l) * DT; } }
    x += ux * l; y += uy * l; if (t < 9) break;
  }
  return {c, t};
}

/* 在不在半管的收尾段：离管尾 a 到 b 米（负的在管里）。这一段墙越来越矮，冲出沿口就落不回墙上 */
bool pipeTail(const World& T, double x, double z, double a, double b) { const Pipe* p = T.pipe(); if (!p) return false; const double X = x - p->x, Z = z - p->z, s = X * p->dx + Z * p->dz - p->len; return s > a && s < b && std::fabs(Z * p->dx - X * p->dz) < p->rim + 6; }

static double key0(const State& S) { return std::fabs(S.key) > 0.1 ? sgn(S.key) : 0; }

double guardStep(Core& sim, State& S, const Input&, double aCmd, bool hasAng, double ang, double slope) { // ang：玩家松着手时，下坡在行进方向的右边多少弧度；按着方向时 hasAng 为假。aCmd 和返回值都以行进方向的右边为正
  const AssistParams& A = sim.A; const Params& P = sim.P; const auto& G = P.guard; if (A.avoid == 0) return 0;
  GuardState& gd = S.guard; if (!gd.has) { gd = GuardState{}; gd.has = true; } const double sp = S.sp, dt = P.step; constexpr int32_t N = 6;
  if (sp < G.vMin || S.brk > 0.5) { gd.want = gd.jam = 0; gd.crowd *= 1 - 2 * dt; }
  else if (tickOf(S) % 6 == 0) { // 40 Hz
    const double hv = orOne(jhypot(S.v.x, S.v.z)), dx = S.v.x / hv, dz = S.v.z / hv, reach = mn(G.reach, 4 + sp * G.ahead);
    if (!gd.list.has || jhypot(S.p.x - gd.x, S.p.z - gd.z) > 5 || (gd.dx * dx + gd.dz * dz) < 0.94) {
      const double c = reach * 0.5 + 2; const int32_t m = sim.query(S.p.x + dx * c, S.p.z + dz * c, c + 6); GuardList& L = gd.list; L.has = true; L.n = 0;
      for (int32_t i = 0; i < m; i++) { const Collider& o = sim.buf[i]; if (bends(P, o)) continue; if (L.n >= kGuardCap) { sim.overflow = true; break; } L.v[L.n++] = {o.x, o.z, o.r, o.top}; } SB_PEAK("guard.list", L.n, kGuardCap);
      gd.x = S.p.x; gd.z = S.p.z; gd.dx = dx; gd.dz = dz;
    }
    double ob[kGuardCap][3]; int32_t on = 0; double nr = 0; // 换到“沿路 s、偏右 y”坐标
    for (int32_t i = 0; i < gd.list.n; i++) { const GuardItem& q = gd.list.v[i]; const double s = (q.x - S.p.x) * dx + (q.z - S.p.z) * dz, y = -(q.x - S.p.x) * dz + (q.z - S.p.z) * dx; if (s < -1 || s > reach || std::fabs(y) > 0.8 * reach || q.top < S.p.y - 40) continue; ob[on][0] = s; ob[on][1] = y; ob[on][2] = q.r + P.hit.rider; on++; if (s > 0.2 && std::fabs(y) < 5) nr += 1 / (1 + s / 8); }
    gd.crowd += (clampv(nr / 1.8, 0, 1) - gd.crowd) * 0.06;
    const double base = clampv(aCmd, -20, 20), bMax = G.acc * P.g, key = std::fabs(S.steer) > 0.15 ? sgn(S.steer) : 0; double best = 1e9, bb = 0, ttc = 9;
    if (on) for (int32_t i = -N; i <= N; i++) {
      const double b = static_cast<double>(i) / N * bMax; if (key != 0 && b * key < -G.ease * std::fabs(base)) continue; double c = 0.05 * std::fabs(static_cast<double>(i) / N) + (gd.want != 0 && b * gd.want < 0 ? 0.08 + 0.3 * smooth(1.3, 0.7, gd.ttc) : 0); // 不来回换边
      if (hasAng && slope > 0.08) c += 0.35 * smooth(78 * DEG, 112 * DEG, std::fabs(ang - b * 1.2 / mx(sp, 4))); /* 松着手时尽量往坡下让，不往坡上拐 */ const Seen h = run(ob, on, or0(S.aP), base + b, sp, reach, P); c += h.c; if (i == 0) ttc = h.t; if (c < best - 1e-9) { best = c; bb = b; }
    }
    gd.ttc = ttc; gd.want = ttc > 8 ? 0.3 * bb * A.avoid : bb * A.avoid * mx(0.25 * smooth(2.4, 1.4, ttc), smooth(G.ttc[0], G.ttc[1], ttc)); gd.jam = ttc < 8 ? smooth(0.35, 0.8, best) * smooth(1.6, 0.8, ttc) * A.avoid : 0; // 哪边都不通：先收速
  }
  /* 前方的大落差：10 Hz */
  if (A.cliff != 0 && sp > 5 && !(S.n.y < 0.8 && S.v.y > 0) /* 正往弧面上冲，不管 */ && tickOf(S) % 24 == 0) {
    const double hv = orOne(jhypot(S.v.x, S.v.z)), dx = S.v.x / hv, dz = S.v.z / hv, reach = clampv(sp * 2.6, 14, 75); const auto risk = [&](double a, double k) { const double c = jcos(a), s = jsin(a); return dropAhead(sim, S.p.x, S.p.z, dx * c - dz * s, dz * c + dx * s, hv, S.v.y, reach, k); };
    const Drop C = risk(0, 0); const double K = clampv(or0(S.aP) / (hv * hv), -0.08, 0.08); const bool arc = std::fabs(K) > 0.004; const Drop C2 = arc ? risk(0, K) : C; /* 正在走的弧线 */ const auto bad = [&](const Drop& r) { return smooth(G.load[0], G.load[1], r.load) * smooth(3.2, 1.2, r.s / sp); };
    const double c0 = mx(bad(C) * (arc ? G.straight : 1), bad(C2)); double side = 0; if (c0 > 0.05) { const double kd = std::fabs(S.steer) > 0.15 ? sgn(S.steer) : 0, L = kd > 0 ? 9 : mn(bad(risk(-0.35, 0)), bad(risk(-0.75, 0)) + 0.1), R = kd < 0 ? 9 : mn(bad(risk(0.35, 0)), bad(risk(0.75, 0)) + 0.1); if (mn(L, R) < c0 - 0.15) side = R < L ? 1 : -1; }
    gd.drop = c0 * A.cliff * (S.held ? 0.6 : 1); gd.side = side * G.side * P.g * gd.drop;
  } else if (!(sp > 5) || (S.n.y < 0.8 && S.v.y > 0)) gd.drop = gd.side = 0;
  if (S.mv.has && S.mv.hasLip && !S.mv.idle && S.mv.stage == code(Stage::Wind)) gd.drop = gd.side = 0; // 已经决定从这儿起跳，落点也算过了：不再躲这个落差，树石照躲
  gd.slow = gd.slow + (mx(gd.drop, gd.jam) - gd.slow) * (1 - jexp(-dt * 5));
  { const double k = key0(S), m = G.ease * std::fabs(aCmd); if (k != 0 && gd.b * k < -m) gd.b += (-m * k - gd.b) * 14 * dt; } // 玩家往回按，马上让开
  gd.b += (clampv(gd.want + gd.side, -G.acc * P.g, G.acc * P.g) - gd.b) * (1 - jexp(-dt * G.rate)); return gd.b;
}

/* 前面有没有东西要撞上，往哪边拐让得开。at(a)：a 是往右的侧向加速度，返回 t 按它走多久后碰上（9 = 两秒内碰不到），c 离得有多近 0..1 */
void lookOut(Core& sim, const State& S, LookOut& o) {
  const Params& P = sim.P; const double sp = mx(S.sp, 1), hv = orOne(jhypot(S.v.x, S.v.z)), dx = S.v.x / hv, dz = S.v.z / hv, reach = 4 + sp * 2.1, c = reach / 2; o.n = 0; o.sp = sp; o.reach = reach; o.aP = or0(S.aP); o.P = &P;
  const int32_t m = sim.query(S.p.x + dx * c, S.p.z + dz * c, c + 4);
  for (int32_t i = 0; i < m; i++) { const Collider& q = sim.buf[i]; if (bends(P, q)) continue; const double x = q.x - S.p.x, z = q.z - S.p.z, s = x * dx + z * dz; if (s > -1) { if (o.n >= kGuardCap) { sim.overflow = true; break; } SB_PEAK("guard.look", o.n + 1, kGuardCap); double* w = o.v[o.n++]; w[0] = s; w[1] = -x * dz + z * dx; w[2] = q.r + P.hit.rider; } }
}
Seen LookOut::at(double a) const { return n ? run(v, n, aP, a, sp, reach, *P) : Seen{0, 9}; }
} // namespace sbcore
