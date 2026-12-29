/* 看路：沿当前弧线往前看一两秒，前面有树、石头、大落差时给一点侧向加速度的偏置，并在密林里、大落差前收速，平时不替玩家刹车。照网页版 guard.js。 */
#include "core.h"

namespace sbcore {
/* 沿某个方向把“贴地滑、飞出去、落下来”在纵剖面上推一遍，返回最重的一次落地：load 落速 ÷ 腿能吸收的速度，s 离起飞点多远，v 落速 */
Drop dropAhead(Core& sim, double x, double z, double dx, double dz, double v, double vy, double reach, double bend) { // bend：每米往右拐多少弧度，离地后按直线走
  const World& T = sim.T; const Params& P = sim.P; const double g = P.g, ds = mx(1.5, v * 0.07), dt = ds / v, leg = P.body.legStand - P.body.legMin, cap = std::sqrt(2 * (sim.A.leg - 0.9) * g * 0.86 * leg); double y = T.height(x, z), h0 = y, from = 0, m0 = 0; bool up = false, wall = false; Drop r{0, 1e9, 0, x, z};
  double px = x, pz = z, turned = 0; const double X = dx, Z = dz;
  const auto pad = [&] { Surface f; T.surface(px, pz, f); return std::sqrt(1 + mn(0.8, snowOf(P, f, sim.wx.freshSnow, sim.wx.tempC).depth) * P.land.snowAbsorb * sim.A.tol / leg); }; /* 落在深雪里，雪替腿垫一层 */
  const auto steep = [&](double back) { const double a = px - dx * back, b = pz - dz * back; return jhypot(T.height(a + 0.5, b) - T.height(a - 0.5, b), T.height(a, b + 0.5) - T.height(a, b - 0.5)); };
  for (double s = ds; s < reach || (up && s < reach + 40); s += ds) {
    if (bend != 0 && !up && std::fabs(turned) < 1.2) { turned += bend * ds; const double c = jcos(turned), q = jsin(turned); dx = X * c - Z * q; dz = Z * c + X * q; }
    px += dx * ds; pz += dz * ds; const double h = T.height(px, pz), m = (h - h0) / ds, yb = y + vy * dt - g * dt * dt / 2, vb = vy - g * dt;
    if (yb > h + 0.05) { if (!up) { up = true; from = s; wall = m0 > 0.05 && mx(steep(ds), steep(2 * ds)) > 0.9; /* 从凹墙顶上冲出去会落回墙上，不算落差 */ } y = yb; vy = vb; }
    else { if (up) { const double vn = (m * v - vb) / std::sqrt(1 + m * m), l = vn / cap / pad(); if (l > r.load && !wall) r = {l, from, vn, px, pz}; up = false; } else if (m > m0 && s > ds) { const double vn = v * mn(1.2, std::sqrt(1 + m0 * m0)) * jsin(jatan(m) - jatan(m0)), l = 0.9 * vn / cap; if (l > r.load && l / pad() > r.load) r = {l / pad(), s, vn, px, pz}; /* 贴着地冲进急凹坡，压得和落地一样重 */ } y = h; vy = m * v; } h0 = h; m0 = m;
  }
  return r;
}

/* 按“侧向力有滞后、朝向跟着转”往前走一小段，看离障碍最近有多近。返回代价 c 和多久后会碰上 t */
static Seen run(const double (*ob)[3], int32_t cnt, double a0, double a1, double v, double reach, const Params& P) {
  constexpr double DT = 0.12; const auto& G = P.guard; const int32_t M = static_cast<int32_t>(G.steps);
  double x = 0, y = 0, h = 0, a = a0, c = 0, t = 9; const double w = clampv(v, 4, 30), k = 1 - jexp(-DT / G.lag);
  for (int32_t i = 1; i <= M && x < reach; i++) {
    const double h0 = h; a += (a1 - a) * k; h = clampv(h + a / w * DT, -1.5, 1.5); const double hm = (h + h0) / 2, ux = jcos(hm), uy = jsin(hm), l = v * DT;
    for (int32_t j = 0; j < cnt; j++) { const double *o = ob[j], px = o[0] - x, py = o[1] - y, s = clampv(px * ux + py * uy, 0, l), d = jhypot(px - ux * s, py - uy * s) - o[2]; if (d < G.margin) { const double q = (0.7 * smooth(G.margin, -0.1, d) + 0.3 * smooth(0, -0.6, d)) * (1.15 - 0.5 * i / M); if (q > c) c = q; if (d < 0.1 && t > 8) t = (i - 1 + s / l) * DT; } }
    x += ux * l; y += uy * l; if (t < 9) break;
  }
  return {c, t};
}

/* 照现在要走的弧线，多久后撞上（t 秒，9 = 看不到），撞上时速度有几成是正对着树的（k） */
struct Strike { double t, k; };
static Strike strike(const double (*ob)[3], int32_t cnt, double a0, double a1, double v, const Params& P) {
  constexpr double ST = 0.06; constexpr int32_t SN = 22; double x = 0, y = 0, h = 0, a = a0; const double w = clampv(v, 4, 30), k = 1 - jexp(-ST / P.guard.lag), l = v * ST;
  for (int32_t i = 0; i < SN; i++) {
    const double h0 = h; a += (a1 - a) * k; h = clampv(h + a / w * ST, -1.5, 1.5); const double hm = (h + h0) / 2, ux = jcos(hm), uy = jsin(hm); double best = 9, bk = 0;
    for (int32_t j = 0; j < cnt; j++) { const double *o = ob[j], px = o[0] - x, py = o[1] - y, f = px * ux + py * uy, m = std::fabs(px * uy - py * ux) / o[2]; if (m >= 1 || f < 0) continue; const double c = std::sqrt(1 - m * m), s = f - o[2] * c; if (s <= l && s < best) { best = s; bk = c; } }
    if (best < 9) return {(i + mx(best, 0) / l) * ST, bk}; x += ux * l; y += uy * l;
  }
  return {9, 0};
}

/* 在不在半管的收尾段：离管尾 a 到 b 米（负的在管里）。这一段墙越来越矮，冲出沿口就落不回墙上 */
bool pipeTail(const World& T, double x, double z, double a, double b) { const Pipe* p = T.pipe(); if (!p) return false; const double X = x - p->x, Z = z - p->z, s = X * p->dx + Z * p->dz - p->len; return s > a && s < b && std::fabs(Z * p->dx - X * p->dz) < p->rim + 6; }

static double key0(const State& S) { return std::fabs(S.key) > 0.1 ? sgn(S.key) : 0; }

/* 前方多像密林：一百平米几棵树。每排左右各数一处，取疏的一边；几排的平均和最疏的一排各算一半，所以前面有空地就不算。幼树、倒木不数。树照 query 给的次序加，和网页版一致 */
static double thickAhead(Core& sim, double x, double z, double dx, double dz, double v) {
  const Params& P = sim.P; const auto& F = P.woods; const double W = F.wide, gap = mx(F.ahead[1], v * F.ahead[2]) /* 越快看得越远 */; const int32_t rows = static_cast<int32_t>(F.rows); int32_t run = 0; Surface f;
  for (int32_t a = -1; a <= 1; a++) for (int32_t b = -1; b <= 1; b++) { sim.T.surface(x + a * 6, z + b * 6, f); if (f.kind == SurfKind::Groomed) run++; }
  const double off = smooth(F.groomed, 0, run / 9.0); if (off <= 0) return 0;
  const double L = gap * (F.rows - 1) / 2, c = F.ahead[0] + L; int32_t m = sim.query(x + dx * c, z + dz * c, std::sqrt(L * L + F.side * F.side) + W), k = 0;
  for (int32_t i = 0; i < m; i++) { const Collider& o = sim.buf[i]; if (o.kind == ColliderKind::Tree && !o.log && !bends(P, o)) sim.buf[k++] = o; } m = k; if (m == 0) return 0;
  const auto at = [&](double px, double pz) { double n = 0; for (int32_t i = 0; i < m; i++) { const double u = sim.buf[i].x - px, w = sim.buf[i].z - pz, q = 1 - (u * u + w * w) / (W * W); if (q > 0) n += q * q; } return n * 300 / (kPi * W * W); };
  double low = 1e9, sum = 0; for (int32_t i = 0; i < rows; i++) { const double s = F.ahead[0] + gap * i, px = x + dx * s, pz = z + dz * s, r = mn(at(px - dz * F.side, pz + dx * F.side), at(px + dz * F.side, pz - dx * F.side)); low = mn(low, r); sum += r / F.rows; }
  return off * (low + sum) / 2;
}

/* 从玩家眼睛看过去，(x, z) 那个落点是不是被地形挡住了 */
static bool unseen(const Core& sim, const State& S, double x, double z) {
  const World& T = sim.T; const auto& G = sim.P.guard; const double X = S.p.x, Z = S.p.z, y = T.height(X, Z) + G.eye, l = jhypot(x - X, z - Z), n = std::ceil(l / G.look), m = (T.height(x, z) + G.spotUp - y) / n;
  for (double i = 1; i < n; i++) if (T.height(X + (x - X) * (i / n), Z + (z - Z) * (i / n)) > y + m * i) return true; return false;
}

double guardStep(Core& sim, State& S, const Input& inp, double aCmd, bool hasAng, double ang, double slope) { // ang：玩家松着手时，下坡在行进方向的右边多少弧度；按着方向时 hasAng 为假。aCmd 和返回值都以行进方向的右边为正
  const AssistParams& A = sim.A; const Params& P = sim.P; const auto& G = P.guard; if (A.avoid == 0) return 0;
  GuardState& gd = S.guard; if (!gd.has) { gd = GuardState{}; gd.has = true; gd.cruise = sim.autoSlow ? 1 : 0; } const double sp = S.sp, dt = P.step; constexpr int32_t N = 6;
  if (sp < G.vMin || (S.brk > 0.5 && G.withS == 0)) gd.want = gd.jam = gd.need = 0;
  else if (tickOf(S) % 6 == 0) { // 40 Hz
    const double hv = orOne(jhypot(S.v.x, S.v.z)), dx = S.v.x / hv, dz = S.v.z / hv, reach = mn(G.reach, 4 + sp * G.ahead);
    if (!gd.list.has || jhypot(S.p.x - gd.x, S.p.z - gd.z) > 5 || (gd.dx * dx + gd.dz * dz) < 0.94) {
      const double c = reach * 0.5 + 2; const int32_t m = sim.query(S.p.x + dx * c, S.p.z + dz * c, c + 6); GuardList& L = gd.list; L.has = true; L.n = 0;
      for (int32_t i = 0; i < m; i++) { const Collider& o = sim.buf[i]; if (bends(P, o)) continue; if (L.n >= kGuardCap) { sim.overflow = true; break; } L.v[L.n++] = {o.x, o.z, o.r, o.top}; } SB_PEAK("guard.list", L.n, kGuardCap);
      gd.x = S.p.x; gd.z = S.p.z; gd.dx = dx; gd.dz = dz;
    }
    double ob[kGuardCap][3]; int32_t on = 0; // 换到“沿路 s、偏右 y”坐标
    for (int32_t i = 0; i < gd.list.n; i++) { const GuardItem& q = gd.list.v[i]; const double s = (q.x - S.p.x) * dx + (q.z - S.p.z) * dz, y = -(q.x - S.p.x) * dz + (q.z - S.p.z) * dx; if (s < -1 || s > reach || std::fabs(y) > 0.8 * reach || q.top < S.p.y - 40) continue; ob[on][0] = s; ob[on][1] = y; ob[on][2] = q.r + P.hit.rider; on++; }
    const double base = clampv(aCmd, -20, 20), bMax = G.acc * P.g, key = std::fabs(S.steer) > 0.15 ? sgn(S.steer) : 0; double best = 1e9, bb = 0, ttc = 9;
    if (on) for (int32_t i = -N; i <= N; i++) {
      const double b = static_cast<double>(i) / N * bMax; if (key != 0 && b * key < -G.ease * std::fabs(base)) continue; double c = 0.05 * std::fabs(static_cast<double>(i) / N) + (gd.want != 0 && b * gd.want < 0 ? 0.08 + 0.3 * smooth(1.3, 0.7, gd.ttc) : 0); // 不来回换边
      if (hasAng && slope > 0.08) c += 0.35 * smooth(78 * DEG, 112 * DEG, std::fabs(ang - b * 1.2 / mx(sp, 4))); /* 松着手时尽量往坡下让，不往坡上拐 */ const Seen h = run(ob, on, or0(S.aP), base + b, sp, reach, P); c += h.c; if (i == 0) ttc = h.t; if (c < best - 1e-9) { best = c; bb = b; }
    }
    gd.ttc = ttc; gd.want = ttc > 8 ? 0.3 * bb * A.avoid : bb * A.avoid * mx(0.25 * smooth(2.4, 1.4, ttc), smooth(G.ttc[0], G.ttc[1], ttc)); gd.jam = ttc < 8 ? smooth(0.35, 0.8, best) * smooth(1.6, 0.8, ttc) * A.avoid : 0; // 哪边都不通：先收速
    /* 眼看要撞树：照玩家按出来的弧线约一秒内撞上，加上引导也绕不开，照现在的速度又会判摔，才搓一下，把正对着树的速度压到摔不了。他打着方向就只用一半力 */
    gd.need = 0; if (sim.autoSlow && A.scrub != 0 && on) { const Strike h = strike(ob, on, or0(S.aP), base, sp, P); if (h.t < G.scrubT[0] && strike(ob, on, or0(S.aP), base + gd.want, sp, P).t < G.scrubT[0]) { const double lim = A.hit * lerp(1, A.graze, smooth(0.9, 0.5, h.k)) * G.scrubV / mx(h.k, 0.05); if (sp > lim) gd.need = smooth(G.scrubT[0], G.scrubT[1], h.t) * mn(1, (sp - lim) / mx(h.t, 0.15) / A.scrub) * (key != 0 ? G.scrubTurn : 1); } }
  }
  /* 前方的大落差：10 Hz */
  if (A.cliff != 0 && sp > 5 && !(S.n.y < 0.8 && S.v.y > 0) /* 正往弧面上冲，不管 */ && tickOf(S) % 24 == 0) {
    const double hv = orOne(jhypot(S.v.x, S.v.z)), dx = S.v.x / hv, dz = S.v.z / hv, reach = clampv(sp * G.dropFar[0], 14, G.dropFar[1]); const auto risk = [&](double a, double k) { const double c = jcos(a), s = jsin(a); return dropAhead(sim, S.p.x, S.p.z, dx * c - dz * s, dz * c + dx * s, hv, S.v.y, reach, k); };
    const Drop C = risk(0, 0); const double K = clampv(or0(S.aP) / (hv * hv), -0.08, 0.08); const bool arc = std::fabs(K) > 0.004; const Drop C2 = arc ? risk(0, K) : C; /* 正在走的弧线 */ const auto hard = [&](const Drop& r, double from) { return smooth(from, from + G.load, r.load) * smooth(G.dropT[0], G.dropT[1], r.s / sp); }; const auto worst = [&](double from) { return mx(hard(C, from) * (arc ? G.straight : 1), hard(C2, from)); };
    /* 预计多半会摔（dropWarn）才开始收，开始了就收到落得稳（dropFrom）为止 */ double warn = sim.lesson && sim.act < 0 ? A.dropLesson : A.dropWarn; /* 上课早点收，计分活动不算上课 */
    /* 落点被地形挡住、又没有旗子的，也早点收（dropBlind）。只在差这一档门槛时才去看，一趟里没几次 */ if (warn > A.dropBlind && gd.alarm == 0) { const auto low = [&](const Drop& r) { return r.load > A.dropBlind && hard(r, A.dropBlind) > 0; }; const bool a = low(C) && unseen(sim, S, C.x, C.z), b = arc ? low(C2) && unseen(sim, S, C2.x, C2.z) : a; if ((a || b) && !spotLane(sim, S, dx, dz)) warn = A.dropBlind; }
    const double c1 = worst(A.dropFrom); gd.alarm = c1 > 0 && (gd.alarm != 0 || worst(warn) > 0.3) ? 1 : 0; const double from = gd.alarm != 0 ? A.dropFrom : warn; const auto bad = [&](const Drop& r) { return hard(r, from); };
    const double c0 = gd.alarm != 0 ? c1 : worst(from); double side = 0; if (c0 > 0.05) { const double kd = std::fabs(S.steer) > 0.15 ? sgn(S.steer) : 0, L = kd > 0 ? 9 : mn(bad(risk(-0.35, 0)), bad(risk(-0.75, 0)) + 0.1), R = kd < 0 ? 9 : mn(bad(risk(0.35, 0)), bad(risk(0.75, 0)) + 0.1); if (mn(L, R) < c0 - 0.15) side = R < L ? 1 : -1; }
    gd.drop = c0 * A.cliff * (S.held ? 0.6 : 1); gd.side = side * G.side * P.g * gd.drop;
  } else if (!(sp > 5) || (S.n.y < 0.8 && S.v.y > 0)) gd.drop = gd.side = gd.alarm = 0;
  if (S.mv.has && S.mv.hasLip && !S.mv.idle && S.mv.stage == code(Stage::Wind)) gd.drop = gd.side = 0; // 已经决定从这儿起跳，落点也算过了：不再躲这个落差，树石照躲
  { const double k = 1 - jexp(-dt * 5); gd.slow = gd.slow + (gd.drop - gd.slow) * k; if (sim.autoSlow) { gd.ease += (gd.drop - gd.ease) * k; gd.stuck += (gd.jam - gd.stuck) * k; } /* slow 给主动发力看，ease 才是真收的速 */ }
  { const auto& F = P.woods; const auto to = [&](double a, double b, double up, double down) { return a + clampv(b - a, -down * dt, up * dt); }; const bool w = inp.crouch > 0.5 || inp.push > 0.5; /* 密林：10 Hz */
    if (tickOf(S) % 24 == 0) { const double hv = jhypot(S.v.x, S.v.z); gd.see = sp > G.vMin && hv > 1 ? smooth(F.from, F.full, thickAhead(sim, S.p.x, S.p.z, S.v.x / hv, S.v.z / hv, sp)) : 0; }
    const bool run = surfIs(S, SurfKind::Groomed); gd.thick = to(gd.thick, run ? 0 : gd.see, F.thick[0], run ? F.thick[2] : F.thick[1]); gd.tuck = to(gd.tuck, w ? 1 : 0, F.tuck, F.tuck); gd.idle = to(gd.idle, !w && std::fabs(inp.steer) < 0.15 ? 1 : 0, F.idle[0], F.idle[1]); }
  { const double k = key0(S), m = G.ease * std::fabs(aCmd); if (k != 0 && gd.b * k < -m) gd.b += (-m * k - gd.b) * 14 * dt; } // 玩家往回按，马上让开
  /* 半管快到头，墙越来越矮：松着手就顺着管子往外带，别从沿口飞出去 */
  double tail = 0; if (G.tail != 0 && key0(S) == 0 && sp > G.vMin && pipeTail(sim.T, S.p.x, S.p.z, G.tailS[0], G.tailS[1])) { const Pipe* p = sim.T.pipe(); const double e = jatan2(p->dz * S.v.x - p->dx * S.v.z, p->dx * S.v.x + p->dz * S.v.z); tail = clampv(e * 2.5, -1, 1) * G.tail * P.g; }
  gd.b += (clampv(gd.want + gd.side + tail, -G.acc * P.g, G.acc * P.g) - gd.b) * (1 - jexp(-dt * G.rate)); return gd.b;
}

/* 每一步开头都走。关了自动减速：正在收的照原来的快慢放掉。show 是给画面看的搓雪力度，落回 0 时慢一点。离了雪或者摔了就不再搓 */
void slowTick(const Core& sim, State& S, double dt) { GuardState& gd = S.guard; const auto& G = sim.P.guard; const double on = sim.autoSlow ? 1 : 0, k = 1 - jexp(-dt * 5); const auto off = [&](double a) { return a > 1e-3 ? a - a * k : 0.0; }; if (on == 0) { gd.ease = off(gd.ease); gd.stuck = off(gd.stuck); } if (gd.cruise != on) gd.cruise = std::fabs(gd.cruise - on) < 1e-3 ? on : gd.cruise + (on - gd.cruise) * k;
  if (!is(S, Mode::Ride)) gd.scrub = gd.scrubT = 0; gd.show = mx(mn(1, gd.scrub), gd.show - G.scrubFade * dt); }
/* 替玩家收速，返回减速度 m/s²。有三种：密林里收到能躲开树的速度；哪边都绕不开、又什么都没按；眼看要撞树摔倒，搓一下。大落差的在 ride.cpp 里。
   坡往下拉多少就先抵掉多少（gd.nat 是不算这份刹车时自己在快还是在慢），收到了就停手 */
double slowStep(const Core& sim, State& S, double dt) {
  const AssistParams& A = sim.A; GuardState& gd = S.guard; const auto& F = sim.P.woods; const auto& G = sim.P.guard; if (A.avoid == 0 || !gd.has) return 0;
  const double v = S.sp, lo = lerp(A.woodV, A.woodW, gd.tuck) + F.lift * (1 - gd.thick), off = 1 - smooth(0.05, 0.5, S.brk);
  const double want = !sim.autoSlow ? 0 : off * gd.thick * smooth(lo, lo + F.span, v) * clampv(gd.nat + A.woodA * clampv((v - lo) / F.over, 0, 1), 0, F.most); gd.hold += clampv(want - gd.hold, -F.rise[1] * dt, F.rise[0] * dt);
  /* 搓一下：太轻的不搓，开始了至少搓 scrubHold 秒 */ const double by = lerp(off, 1, G.scrubS), w = sim.autoSlow ? gd.need * by : 0; gd.scrubT = sim.autoSlow ? mx(0, gd.scrubT - dt) : 0; if (gd.scrub == 0 && w >= G.scrubMin) gd.scrubT = G.scrubHold;
  gd.scrub += clampv((gd.scrubT > 0 ? mx(w, G.scrubMin * by) : gd.scrub > 0 ? w : 0) - gd.scrub, -G.scrubRate[1] * dt, G.scrubRate[0] * dt);
  return mx(mx(gd.hold, gd.scrub * (A.scrub + clampv(gd.nat, 0, G.scrubPull))), off * smooth(A.dodgeV, A.dodgeV + F.dodgeV, v) * gd.idle * smooth(F.block[0], F.block[1], gd.stuck) * clampv(gd.nat + F.dodge, 0, F.dodge));
}

/* 前面有没有东西要撞上，往哪边拐让得开。at(a)：a 是往右的侧向加速度，返回 t 按它走多久后碰上（9 = 两秒内碰不到），c 离得有多近 0..1 */
void lookOut(Core& sim, const State& S, LookOut& o) {
  const Params& P = sim.P; const double sp = mx(S.sp, 1), hv = orOne(jhypot(S.v.x, S.v.z)), dx = S.v.x / hv, dz = S.v.z / hv, reach = 4 + sp * 2.1, c = reach / 2; o.n = 0; o.sp = sp; o.reach = reach; o.aP = or0(S.aP); o.P = &P;
  const int32_t m = sim.query(S.p.x + dx * c, S.p.z + dz * c, c + 4);
  for (int32_t i = 0; i < m; i++) { const Collider& q = sim.buf[i]; if (bends(P, q)) continue; const double x = q.x - S.p.x, z = q.z - S.p.z, s = x * dx + z * dz; if (s > -1) { if (o.n >= kGuardCap) { sim.overflow = true; break; } SB_PEAK("guard.look", o.n + 1, kGuardCap); double* w = o.v[o.n++]; w[0] = s; w[1] = -x * dz + z * dx; w[2] = q.r + P.hit.rider; } }
}
Seen LookOut::at(double a) const { return n ? run(v, n, aP, a, sp, reach, *P) : Seen{0, 9}; }
} // namespace sbcore
