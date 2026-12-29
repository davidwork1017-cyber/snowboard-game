/* 步行：脱板、走、跑、爬、跳、坐着滑、上板。照网页版 foot.js。
   S.p 是两脚之间的落脚点，S.v 是真实速度；身体始终竖直，朝向 wk.face 和镜头用的朝向 S.hikeYaw 分开。 */
#include "core.h"

namespace sbcore {
namespace {
Quat slerpQ(const Quat& a, const Quat& b, double k) { Quat r = qmul(b, qconj(a)); if (r.w < 0) r = {-r.x, -r.y, -r.z, -r.w}; return qnorm(qmul(qvec(mul(rotvec(r), k)), a)); }
template <int N> double table(const double (&T)[N][2], double x) { if (x <= T[0][0]) return T[0][1]; for (int32_t i = 1; i < N; i++) if (x <= T[i][0]) { const double a = T[i - 1][0], p = T[i - 1][1], b = T[i][0], q = T[i][1]; return p + (q - p) * (x - a) / (b - a); } return T[N - 1][1]; }
double yawOf(double x, double z) { return jatan2(x, -z); }

/* 落脚的高度：矮石头、倒木（比雪面高不到 step）直接踩过去 */
double footing(const Core& sim, double x, double z) {
  double h = sim.T.height(x, z); const double M = sim.P.walk.step; if (sim.close.has) for (int32_t i = 0; i < sim.close.n; i++) { const Collider& o = sim.close.v[i]; const double d = jhypot(o.x - x, o.z - z); if (d < o.r + 0.15 && o.top > h && lowThing(sim, o, M)) h = mx(h, lerp(o.top, h, smooth(o.r * 0.7, o.r + 0.15, d))); }
  return h;
}

/* 板平放在 (x, z)、板头朝 yaw 时的姿态，和 put 放下来的完全一样 */
struct Seat { Vec3 p, n, t; Quat q; double slope, down; };
Seat seat(const World& T, double x, double z, double yaw) {
  const double e = 0.6, gx = (T.height(x + e, z) - T.height(x - e, z)) / (2 * e), gz = (T.height(x, z + e) - T.height(x, z - e)) / (2 * e); const Vec3 n = norm(V(-gx, 1, -gz)); const double hx = jsin(yaw), hz = -jcos(yaw); const Vec3 t = norm(V(hx, -(hx * n.x + hz * n.z) / n.y, hz));
  const double l = jhypot(gx, gz); return {V(x, T.height(x, z), z), n, t, boardQuat(t, n, 0, 0), l, l > 0.02 ? yawOf(-gx, -gz) : yaw};
}
struct XZ { double x, z; };
XZ sideAt(const Core& sim, double yaw) { const double r = sim.P.goofy ? -1 : 1; return {jcos(yaw) * r, jsin(yaw) * r}; } // 板头朝 yaw 时脚尖那一侧
bool blocked(const Core& sim, double x, double z) { if (!sim.close.has) return false; for (int32_t i = 0; i < sim.close.n; i++) { const Collider& o = sim.close.v[i]; if (!lowThing(sim, o, 0.15) && jhypot(o.x - x, o.z - z) < o.r + 0.3) return true; } return false; }

/* 板平放在这里会有多少扎进雪里（米） */
double bury(const World& T, double x, double z, double yaw) { const Seat s = seat(T, x, z, yaw); const Vec3 r = cross(s.n, s.t); double m = 0; for (const double e : {-0.76, -0.45, 0.45, 0.76}) for (const double w : {-0.126, 0.126}) { const double px = x + s.t.x * e + r.x * w, pz = z + s.t.z * e + r.z * w; m = mx(m, T.height(px, pz) - s.p.y - s.t.y * e - r.y * w); } return m; }
/* 站的地方旁边哪里能把板放平：先试面前，再试另一边、近一点、脚下，还不行就换板头朝向（窄沟里板只能顺着沟放） */
SafePoint spot(const Core& sim, const State& S, double yaw) {
  const World& T = sim.T; const auto& W = sim.P.walk; SafePoint best; double bc = 1e9; constexpr double K[7][2] = {{1, 0}, {-1, 0.12}, {0.6, 0.2}, {-0.6, 0.3}, {0.3, 0.4}, {-0.3, 0.45}, {0, 0.6}};
  for (const double da : {0.0, 0.6, -0.6, 1.2, -1.2, kPi / 2, -kPi / 2}) { if (da != 0 && bc < 0.6) break; const double y = yaw + da; const XZ s = sideAt(sim, y); for (const auto& q : K) { const double g = q[0], c = q[1], x = S.p.x + s.x * W.beside * g, z = S.p.z + s.z * W.beside * g, up = std::fabs(T.height(x, z) - S.p.y), cost = c + std::fabs(da) * 0.35 + 12 * mx(0, bury(T, x, z, y) - 0.03) + 3 * mx(0, up - W.beside) + (g != 0 && blocked(sim, x, z) ? 5 : 0); if (cost < bc) { bc = cost; best = {x, z, wrapPi(y)}; } } }
  return best;
}

/* 往这边走 0.9 米会不会撞上树干、石头；能跨过去的和拨得开的幼树不算 */
bool trunk(const Core& sim, double x, double z, double dx, double dz) {
  if (!sim.close.has) return false; const double y = sim.S.p.y; for (int32_t i = 0; i < sim.close.n; i++) { const Collider& o = sim.close.v[i]; const double ex = o.x - x, ez = o.z - z, t = ex * dx + ez * dz, R = o.r + sim.P.hit.rider + 0.02; if (t <= 0 || t > 0.9 + R || y > o.top - 0.05) continue; const double q = mn(t, 0.9); if (jhypot(ex - dx * q, ez - dz * q) < R && !lowThing(sim, o) && !bends(sim.P, o)) return true; } return false;
}
/* 想往 (dx, dz) 走一步：前面有多陡、有没有挡住 */
struct Probe { bool hit, shut; double up, step, bar; };
Probe probe(const Core& sim, const State& S, double dx, double dz) {
  const double x = S.p.x, z = S.p.z, h0 = mx(S.p.y, footing(sim, x, z)), a = footing(sim, x + dx * 0.45, z + dz * 0.45) - h0, b = footing(sim, x + dx * 1.2, z + dz * 1.2) - h0; const auto& W = sim.P.walk; Surface sf; sim.T.surface(x + dx * 0.9, z + dz * 0.9, sf); const bool rk = sf.rock > 0.5 || sf.kind == SurfKind::Rock; const double lim = rk && !S.wk.freeUp ? W.rock /* 四面都是岩壁：手脚并用也得让人出来 */ : W.snow;
  return {trunk(sim, x, z, dx, dz), false, b / 1.2, a / 0.45, mx(b - mx(1.2 * lim, W.step + 0.15) - ((rk && !S.wk.freeUp) || !(S.wk.hold > 1.2) ? 0 : 1.4) /* 已经在陡壁上了：直着往上，不在半壁上来回找路 */, rk && !S.wk.freeUp ? a - mx(0.45 * lim, W.step) : a - (S.wk.hold > 1.2 ? 2.8 : 2.2))};
}
/* 平地跑、上坡慢、深雪慢。a 是前进方向的坡度（弧度），sl 是脚下的坡度 */
double walkSpeed(const Params& P, double a, double sl, double deep) { const auto& W = P.walk; const double d = a / DEG, up = d >= 0 ? table(W.up, d) : table(W.down, -d), side = smooth(20 * DEG, 50 * DEG, sl); return mn(up, lerp(W.up[0][1], W.across, side)) * (1 - 0.4 * smooth(0.02, 0.55, deep) * (1 - 0.7 * smooth(38, 55, d))); } // 陡壁上是踢出来的脚窝，深不深差别不大
/* 一整步（左右各一脚）走多远：越快跨得越大，上坡、深雪里步子小 */
double strideLen(double v, double up, double deep) { return clampv(0.52 + 0.56 * v, 0.62, 2.5) * (1 - 0.32 * smooth(0.1, 0.9, up)) * (1 - 0.2 * smooth(0.1, 0.5, deep)); }

Seat boardAt(const Core& sim, const WalkState& k, double t) { return seat(sim.T, k.to.x - k.bv.x * (k.span - t), k.to.z - k.bv.z * (k.span - t), k.yaw); }

/* 上板。慢走或站着：板放在面前、板头朝要去的方向，前脚后脚依次踩进去；跑着：板往前一放，带着速度踏上去 */
void onStart(Core& sim, State& S, WalkState& k, bool same) {
  const auto& W = sim.P.walk; const World& T = sim.T; const double v = jhypot(S.v.x, S.v.z), dir = v > 0.5 ? yawOf(S.v.x, S.v.z) : S.hikeYaw; const Seat here = seat(T, S.p.x, S.p.z, dir); const double rise = v > 0.5 ? (T.height(S.p.x + S.v.x / v * 2, S.p.z + S.v.z / v * 2) - S.p.y) / 2 : 0; const bool run = !same && v > W.runOn && rise < 0.12;
  double yaw = dir; XZ B; if (same) { yaw = S.hikeYaw; B = {k.bd.p.x, k.bd.p.z}; } else {
    if (!run && here.slope > 0.07) { const double D = 1 / DEG, d = wrapPi(dir - here.down) * D; /* 朝着山上时板头斜着指下坡，挑手里的板转得过去的那一边 */ yaw = here.down + DEG * (std::fabs(d) <= 110 ? clampv(d, -70, 70) * (v > 0.5 ? 1 : 0.5) : d > 0 ? clampv(d - 120, 56, 70) : d < -160 ? 70 : clampv(d + 78, -82, -56)); }
    if (run) B = {S.p.x + S.v.x * W.hop, S.p.z + S.v.z * W.hop}; else { const double g = 0.1, x0 = S.p.x, z0 = S.p.z; S.p.x += S.v.x * g; S.p.z += S.v.z * g; const SafePoint b = spot(sim, S, yaw); S.p.x = x0; S.p.z = z0; yaw = b.yaw; B = {b.x, b.z}; }
  }
  k.ph = code(Foot::Enter); k.t = 0; k.span = run ? W.hop : W.on; k.run = run; k.yaw = yaw; k.yaw0 = S.hikeYaw; k.face0 = k.face; k.to = {true, B.x, B.z}; if (run) { k.to.x = S.p.x + S.v.x * k.span; k.to.z = S.p.z + S.v.z * k.span; } k.p0 = S.p; k.bv = run ? V(S.v.x, 0, S.v.z) : V(); k.v0 = PointXZ{}; if (!run) k.v0 = {true, S.v.x, S.v.z}; k.n0 = S.n; k.slide = 0; k.foot = 0; k.gait = code(Gait::Enter); k.same = same;
  const Seat s = boardAt(sim, k, 0); k.bd = {true, s.p, s.q};
}

void offStep(Core& sim, State& S, WalkState& k, bool F, double dt) {
  const auto& W = sim.P.walk; const World& T = sim.T; const double u = mn(1, k.t / k.span), yaw = S.hikeYaw, f = jexp(-dt * 9); const XZ toe = sideAt(sim, yaw);
  if (k.foot == 3 && u > 0.26) { k.foot = 1; sim.emit(EventKind::Strap, {0.0, 0.0}); } if (k.foot == 1 && u > 0.5) { k.foot = 0; sim.emit(EventKind::Strap, {1.0, 0.0}); }
  k.bv.x *= f; k.bv.z *= f; Vec3& b = k.bd.p; b.x += k.bv.x * dt; b.z += k.bv.z * dt; b.y = T.height(b.x, b.z) + k.by; if (jhypot(k.bv.x, k.bv.z) > 0.05) { const Seat s = seat(T, b.x, b.z, yaw); k.bd.q = slerpQ(k.bd.q, s.q, 1 - jexp(-dt * 14)); }
  const double d = lerp(k.d0, k.reach * k.back, smooth(0.15, 0.75, u)); if (k.t > dt * 1.5) { k.sx = clampv(or0(k.sx) + S.p.x - k.px, -1, 1); k.sz = clampv(or0(k.sz) + S.p.z - k.pz, -1, 1); } else k.sx = k.sz = 0; const double x = b.x + toe.x * d + k.sx, z = b.z + toe.z * d + k.sz; k.px = x; k.pz = z; /* 被树、石头挤开多少就留着，不和它较劲 */ S.v = V((x - S.p.x) / dt, 0, (z - S.p.z) / dt); S.p.x = x; S.p.z = z; S.p.y = lerp(b.y, footing(sim, x, z), smooth(0.1, 0.6, u)); k.gait = code(Gait::Leave);
  if (F && k.t > 0.1) { onStart(sim, S, k, true); return; }
  if (u >= 1) { k.ph = code(Foot::Walk); k.t = 0; k.early = W.tail; k.dist = 0; k.bd = BoardPose{}; k.gait = code(Gait::Stand); k.foot = 0; S.v = V(); sim.emit(EventKind::Hike, {1.0, 0.0}); }
}

bool onStep(Core& sim, State& S, WalkState& k, bool F, double dt) {
  const auto& W = sim.P.walk; const double u = mn(1, k.t / k.span); const Seat s = boardAt(sim, k, mn(k.t, k.span)); const double a = smooth(k.run ? 0.2 : 0.5, 0.94, u); const XZ toe = sideAt(sim, k.yaw);
  if (F && k.t > 0.08 && u < 0.6) { k.ph = code(Foot::Leave); k.t = 0; k.span = W.off * 0.8; k.foot = 0; k.d0 = (S.p.x - s.p.x) * toe.x + (S.p.z - s.p.z) * toe.z; k.back = truthy(sgn(k.d0)) ? sgn(k.d0) : -1; S.hikeYaw = k.yaw; k.by = 0; k.bd = {true, s.p, s.q}; if (std::fabs(k.d0) < 0.05) k.d0 = 0; return false; } // 反悔：板拿回来
  if (k.foot == 0 && u > (k.run ? 0.7 : 0.78)) { k.foot = 1; sim.emit(EventKind::Strap, {1.0, 1.0}); } if (k.foot == 1 && u > (k.run ? 0.92 : 0.96)) { k.foot = 3; sim.emit(EventKind::Strap, {0.0, 1.0}); }
  k.bd = {true, s.p, s.q}; const double bx = s.p.x, bz = s.p.z, g = k.v0.has ? 0.1 * (1 - jexp(-k.t / 0.1)) : 0 /* 走着停下来放板：先收住步子 */, x0 = k.p0.x + k.bv.x * k.t + (k.v0.has ? k.v0.x * g : 0), z0 = k.p0.z + k.bv.z * k.t + (k.v0.has ? k.v0.z * g : 0), x1 = lerp(x0, bx, a) - S.p.x, z1 = lerp(z0, bz, a) - S.p.z, far = jhypot(x1, z1), lim = (jhypot(k.bv.x, k.bv.z) + (k.v0.has ? jhypot(k.v0.x, k.v0.z) : 0) + 3) * dt, w = far > lim ? lim / far : 1 /* 被树干挡着落在后面了：绕过去也不一步跳到位 */, x = S.p.x + x1 * w, z = S.p.z + z1 * w, y = lerp(footing(sim, x, z), s.p.y, a);
  S.v = V((x - S.p.x) / dt, 0, (z - S.p.z) / dt); S.p.x = x; S.p.y = y; S.p.z = z; S.hikeYaw = wrapPi(k.yaw0 + wrapPi(k.yaw - k.yaw0) * smooth(0, 0.9, u));
  const double tw = yawOf(toe.x, toe.z); const bool back = !k.run && (k.p0.x - k.to.x) * toe.x + (k.p0.z - k.to.z) * toe.z > 0.05; k.face = wrapPi(k.face0 + wrapPi(tw + (back ? kPi * (1 - smooth(0.4, 0.95, u)) : 0) - k.face0) * smooth(k.run ? 0.3 : 0, k.run ? 0.95 : 0.62, u));
  const double b = smooth(0.1, 1, u); S.n = norm(V(lerp(k.n0.x, s.n.x, b), lerp(k.n0.y, s.n.y, b), lerp(k.n0.z, s.n.z, b))); S.t = tangent(V(lerp(jsin(S.hikeYaw), s.t.x, b), lerp(0, s.t.y, b), lerp(-jcos(S.hikeYaw), s.t.z, b)), S.n);
  if (u < 1) return false;
  const LookState l = S.look; const bool run = k.run; const double yaw = k.yaw, v = jhypot(k.bv.x, k.bv.z), sp = run ? v * 1.06 + 0.2 : 0; sim.put(S, bx, bz, true, yaw, sp); S.look = l; setMode(S, Mode::Ride); S.modeT = 0; S.graceT = 1; S.landT = S.riseT = S.time; S.wk = WalkState{}; autoRest(S); sim.emit(EventKind::Hike, {0.0, run ? 1.0 : 0.0}); return true;
}

void move(Core& sim, State& S, WalkState& k, const Input& i, double dt) {
  if (k.early > 0) k.early -= dt; const Params& P = sim.P; const auto& W = P.walk; const World& T = sim.T; const bool M = i.hasMove; Vec3& p = S.p; const double g = P.g; double dx = 0, dz = 0, mag = 0;
  if (M) { const double l = jhypot(i.moveX, i.moveZ); mag = mn(1, l); if (mag > 0.05) { dx = i.moveX / l; dz = i.moveZ / l; } else mag = 0; }
  else { S.hikeYaw = wrapPi(S.hikeYaw + i.steer * P.move.hikeTurn * dt); const double f = i.push > 0.1 ? i.push : i.brake > 0.1 ? -0.35 * i.brake : 0; mag = std::fabs(f); if (mag != 0) { dx = jsin(S.hikeYaw) * sgn(f); dz = -jcos(S.hikeYaw) * sgn(f); } }
  const double v = jhypot(S.v.x, S.v.z);
  /* 身体转向：第一人称跟镜头，其它时候跟着走的方向 */
  { const bool back = !M && i.brake > 0.1; bool has = true; double want = 0; if (i.hasFace) want = i.face; else if (mag != 0) want = back ? S.hikeYaw : yawOf(dx, dz); else if (!M && std::fabs(i.steer) > 0.05) want = S.hikeYaw; else has = false;
    if (has) { const double e = wrapPi(want - k.face), tn = k.early > 0 ? lerp(W.turn, 2.2, mn(1, k.early / W.tail)) : W.turn /* 板还没拿好，转身慢一点 */, r = clampv(e * 11, -tn, tn) * dt; k.face = wrapPi(k.face + (std::fabs(r) > std::fabs(e) ? e : r)); if (M) { const double h = wrapPi((i.hasFace ? i.face : want) - S.hikeYaw), q = clampv(h * 8, -W.turn, W.turn) * dt; S.hikeYaw = wrapPi(S.hikeYaw + (std::fabs(q) > std::fabs(h) ? h : q)); } } }
  if (k.air) { // 空中：能稍微调一点方向；前面比膝盖高的就挡住
    k.airT += dt; k.vy -= g * dt; if (mag != 0) { S.v.x += (dx * mag * 2.6 - S.v.x) * 1.2 * dt; S.v.z += (dz * mag * 2.6 - S.v.z) * 1.2 * dt; } double nx = p.x + S.v.x * dt, nz = p.z + S.v.z * dt; const double h1 = footing(sim, nx + S.v.x * 0.06, nz + S.v.z * 0.06); if (h1 > p.y + 0.4) { nx = p.x; nz = p.z; S.v.x *= 0.5; S.v.z *= 0.5; }
    p.x = nx; p.z = nz; p.y += k.vy * dt; const double h = footing(sim, p.x, p.z); k.gait = code(Gait::Air); k.jump = i.jump; if (p.y <= h && k.vy < 1) { k.air = false; const double hit = -k.vy; k.land = clampv(hit / 6, 0.15, 1); p.y = h; k.vy = 0; const double q = lerp(1, 0.35, smooth(3, 8, hit)); S.v.x *= q; S.v.z *= q; sim.emit(EventKind::Step, {1.0, 0.0, hit}); } return;
  }
  if (i.jump && !k.jump && k.land < 0.5) { k.jump = true; k.air = true; k.airT = 0; k.vy = W.jump * (k.slide != 0 ? 0.7 : 1); k.slide = 0; if (mag != 0 && v < 1.2) { S.v.x += dx * 0.9; S.v.z += dz * 0.9; } sim.emit(EventKind::Step, {0.0, 1.0, 0.0}); return; } k.jump = i.jump;
  { if (!k.at.has) k.at = {true, p.x, p.z}; PointXZ& a = k.at; const double away = jhypot(p.x - a.x, p.z - a.z); if (k.freeUp) { if (away > 8) k.freeUp = false; } else if (mag == 0 || away > (k.wall ? 5 : 2.5)) { a.x = p.x; a.z = p.z; k.pin = 0; } else if ((k.pin = or0(k.pin) + dt) > (k.wall ? 6 : 2.5)) k.freeUp = true; } // 按着走却几秒没挪开：放开手脚爬，直到离开这里
  const double sl = jhypot(k.gx, k.gz), gx = sl > 1e-4 ? k.gx / sl : 0, gz = sl > 1e-4 ? k.gz / sl : 0; Surface sf; T.surface(p.x, p.z, sf); const double deep = mn(0.6, or0(sf.depth)); const bool rock = sf.kind == SurfKind::Rock || sf.rock > 0.5; const double down = -(dx * gx + dz * gz) * mag;
  /* 站不住的陡坡、或者一直往陡坡下走：坐着滑下去 */
  const double stand = rock ? W.rock * (mag != 0 && down < 0.2 ? (k.freeUp ? 9 : 1.3) : 1.05) : mag != 0 && down < 0.2 ? 9 /* 手脚都蹬进雪里，按着就不掉；太高的陡壁由 probe 拦 */ : W.sit; k.sit = down > 0.6 && k.hold > W.slideAt ? k.sit + dt : k.hold > stand ? k.sit + 2 * dt : mx(0, k.sit - 2 * dt);
  if (k.slide == 0 && k.sit > 0.3) { k.slide = 1; k.slideT = 0; }
  if (k.slide != 0) {
    k.slideT += dt; const double c = 1 / (1 + sl * sl), brk = mag != 0 ? lerp(0.30, 0.75, smooth(0.1, -0.5, down)) : 0.72, mu = mn(brk + 0.35 * deep, sl > stand ? sl * 0.7 : 9) * g * std::sqrt(c); double ax = -g * sl * c * gx, az = -g * sl * c * gz; if (mag != 0) { const double c0 = mx(0, dx * gx + dz * gz); ax += (dx - c0 * gx) * 1.8; az += (dz - c0 * gz) * 1.8; } /* 往山上蹬没有用 */ S.v.x += ax * dt; S.v.z += az * dt; const double q = jhypot(S.v.x, S.v.z), d = mn(q, (mu + 0.075 * q * q) * dt); if (q > 1e-6) { S.v.x *= 1 - d / q; S.v.z *= 1 - d / q; } k.gait = code(Gait::Slide);
    if (k.slideT > 0.5 && ((sl < 0.36 && q < 2.4) || (q < 0.7 && k.hold < stand * 0.96))) { k.slide = 0; k.sit = 0; }
  } else {
    double vm = 0; if (mag != 0) { // 前面走不通就换条离得最近的路，沿着坎走；认准一边，不来回换
      if ((k.scan -= dt) <= 0) {
        k.scan = 0.05; Probe r = probe(sim, S, dx, dz); const double d0 = k.dev; k.dev = 0;
        if (r.bar > 0 || r.hit) { const bool bar = r.bar > 0; double best = 1e9; for (int32_t q = 1; q <= (r.hit ? 22 : 16); q++) { const double a = (q & 1 ? 1 : -1) * ((q + 1) >> 1) * 15 * DEG, c = jcos(a), s = jsin(a); const Probe o = probe(sim, S, dx * c - dz * s, dx * s + dz * c); const double w = std::fabs(a) + 1.2 * mx(0, o.up - 0.6) + (d0 != 0 && sgn(a) != sgn(d0) ? 0.8 : 0) + (o.hit ? 3.5 : 0) + (o.bar > 0 ? 9 + o.bar : 0); if (w < best) { best = w; k.dev = a; r = o; } } if (best > 9) { k.dev = 0; if (bar) r.shut = true; } } // 循环上限跟着当前挑中的方向变，和网页版一样
        k.brush = false; if (sim.close.has) for (int32_t j = 0; j < sim.close.n && !k.brush; j++) { const Collider& o = sim.close.v[j]; k.brush = jhypot(o.x - p.x, o.z - p.z) < 0.5 && !lowThing(sim, o) && bends(P, o); } k.up = r.up; k.nearUp = r.step; k.shut = r.shut;
      }
      if (k.dev != 0) { const double c = jcos(k.dev), s = jsin(k.dev), x = dx * c - dz * s; dz = dx * s + dz * c; dx = x; }
      if (rock && !k.freeUp && k.hold > W.rock * 0.85) { const double c = dx * gx + dz * gz; if (c > 0) { dx -= c * gx; dz -= c * gz; const double l = jhypot(dx, dz), side = dx * -gz + dz * gx; if (l > 0.15) k.side = sgn(side); const double w = orOne(k.side); dx = -gz * w; dz = gx * w; k.wall = true; } } else if (k.dev == 0) k.wall = false; if (k.dev != 0) k.wall = true; // 贴着岩壁：只留沿着壁走的分量
      const double a = jatan(k.up); vm = walkSpeed(P, a, k.slope, deep) * mag * (k.dev != 0 ? 0.85 : 1); if (k.nearUp > 0.9 && k.up < 0.6) vm = mn(vm, 1.5); /* 跨坎、上台阶 */ if (k.shut) vm = 0; vm *= 1 - 0.75 * k.land; if (k.early > 0) vm *= lerp(1, 0.45, mn(1, k.early / W.tail)); /* 刚下板：边迈步边把板提到身侧 */ if (k.brush) vm *= 0.7; /* 拨开幼树 */
    } else { k.dev = 0; k.up *= 1 - mn(1, 6 * dt); }
    const double r = 1 - jexp(-dt * (vm > v ? 5.5 : 8)); S.v.x += (dx * vm - S.v.x) * r; S.v.z += (dz * vm - S.v.z) * r; if (mag == 0 && v < 0.03) S.v.x = S.v.z = 0; k.gait = code(v < 0.12 && mag == 0 ? Gait::Stand : k.up > 0.9 ? Gait::Climb : v > 2.05 ? Gait::Jog : Gait::Walk);
  }
  const double q = jhypot(S.v.x, S.v.z); p.x += S.v.x * dt; p.z += S.v.z * dt; const double h = footing(sim, p.x, p.z), y = mx(mn(h, p.y + (2.2 + 1.35 * q * mx(0.2, k.hold)) * dt), p.y - (q * 1.5 + 1.2) * dt); // 踩空：地面掉得比走的还快；上坎：身体跟着腿抬上去，不是一下子窜上去
  if (y - h > 0.32) { k.air = true; k.airT = 0; k.vy = -mn(2.5, q * 0.4); p.y = y; } else p.y = y;
  k.longT = mag != 0 && k.gait == code(Gait::Climb) ? k.longT + dt : mx(0, k.longT - dt * 0.7); if (k.longT > 10 && !k.told) { k.told = true; k.tell = 5; } if (k.longT < 1) k.told = false; k.tell = mx(0, k.tell - dt); // 爬了十秒还没上去：提示一次可以回安全点
  k.dist += q * dt; const double L = strideLen(q, k.up, deep); k.phase = std::fmod(k.phase + q * dt / L, 1);
  if (tickOf(S) % 30 == 0) { const Seat s = seat(T, p.x, p.z, 0); bool ok = false; if (s.slope > 0.13 && s.slope < 0.75 && k.slide == 0 && deep < 0.6) { const double ux = jsin(s.down), uz = -jcos(s.down), a = T.height(p.x + ux * 6, p.z + uz * 6), b = T.height(p.x + ux * 15, p.z + uz * 15); ok = p.y - a > 0.6 && a - b > 0.8 && !blocked(sim, p.x + ux * 1.5, p.z + uz * 1.5); } k.hintT = ok && k.dist > 6 ? 1 : 0; }
}
} // namespace

bool lowThing(const Core& sim, const Collider& o, double m) { return o.top - sim.T.height(o.x, o.z) < m; }

void walkStart(Core& sim, State& S) {
  const Vec3 op = S.pose.has ? S.pose.p : S.p; const Quat oq = S.pose.has ? S.pose.q : boardQuat(S); const double yaw = jatan2(S.t.x, -S.t.z); const Vec3 c = comOf(S); const auto& W = sim.P.walk;
  const XZ toe = sideAt(sim, yaw); const World& T = sim.T; const auto rise = [&](double g) { return std::fabs(T.height(op.x + toe.x * g, op.z + toe.z * g) - op.y); }; double back = -1, reach = W.beside, bc = 1e9; constexpr double K[6][2] = {{1, 0}, {-1, 0.15}, {0.7, 0.12}, {-0.7, 0.25}, {0.45, 0.25}, {-0.45, 0.35}};
  for (const auto& e : K) { const double g = e[0], q = e[1] + 3 * mx(0, rise(-g * W.beside) - std::fabs(g) * W.beside * 1.15) + (blocked(sim, op.x - toe.x * g * W.beside, op.z - toe.z * g * W.beside) ? 5 : 0); if (q < bc) { bc = q; back = -sgn(g); reach = std::fabs(g) * W.beside; } } // 平常往脚跟那边退一步，板就在面前；那边是陡壁就少退一点或者往前跨
  S.hr = V(c.x - S.p.x, c.y - S.p.y, c.z - S.p.z); S.pk = S.pkV = 0; setMode(S, Mode::Hike); S.modeT = 0; S.hikeV = 0; S.hikeYaw = yaw; S.walkReq = 0; S.held = false; S.charge = S.chargeT = 0;
  WalkState k; k.has = true; k.ph = code(Foot::Leave); k.span = W.off; k.face = yawOf(-toe.x * back, -toe.z * back); k.gait = code(Gait::Stand); k.jump = true; k.back = back; k.reach = reach; k.bd = {true, op, oq}; k.bv = V(S.v.x, 0, S.v.z); k.by = op.y - T.height(op.x, op.z); k.foot = 3; S.wk = k;
  S.p.y = op.y; S.p.x = op.x; S.p.z = op.z; S.th = S.phi = S.zeta = S.phiV = S.zetaV = S.thV = S.w = 0; S.gn = S.n; S.v = V(S.v.x, 0, S.v.z); S.esc = EscState{}; S.gut = GutState{}; S.hintT = 0;
}

/* 滑得快时按 F：先刹到 slow 以下再脱板；腾空、摔倒时等落地起身。再按一次取消 */
void walkBrake(Core& sim, State& S, Input& i, double dt) {
  if (!isRide(S)) { if (is(S, Mode::Lift) || S.finished) S.walkReq = 0; return; } S.walkReq += dt; const auto& W = sim.P.walk; const double v = len(S.v);
  if (v < W.slow || (S.walkReq > 5 && v < W.slow * 1.8)) { S.walkReq = 0; sim.toHike(S); return; } if (S.walkReq > 9) { S.walkReq = 0; return; }
  i.brake = 1; i.crouch = i.push = i.steer = 0; i.jump = false; i.act = 0;
}

void walkStep(Core& sim, State& S, const Input& i, double dt) {
  const World& T = sim.T; WalkState& k = S.wk; const bool F = (i.walk && !S.lastWalk) || (i.interact && !S.lastInteract); const double y0 = S.p.y, vy = S.v.y; k.t += dt; k.land = mx(0, k.land - 2.2 * dt);
  const double e5 = 1 - jexp(-dt * 9); S.hr = V(lerp(S.hr.x, 0, e5), lerp(S.hr.y, 0.95, e5), lerp(S.hr.z, 0, e5));
  if (k.ph == code(Foot::Leave)) offStep(sim, S, k, F, dt); else if (k.ph == code(Foot::Enter)) { if (onStep(sim, S, k, F, dt)) return; }
  else if (F && !k.air) onStart(sim, S, k, false);
  else move(sim, S, k, i, dt);
  /* 对外：速度、重心、雪面 */
  const double sp = jhypot(S.v.x, S.v.z); S.sp = jhypot(sp, k.air ? k.vy : 0); S.hikeV = sp; S.v.y = lerp(vy, clampv((S.p.y - y0) / dt, -2 * S.sp, 2 * S.sp), 1 - jexp(-dt * 12)); /* 下陡坡一秒能降好几米，不算进速度里，看得见的重心就跟不上；跨坎那一下滤掉 */ S.c = add(S.p, S.hr); S.h = 0.95; { Surface sf; T.surface(S.p.x, S.p.z, sf); S.surf = code(sf.kind); }
  const double e = 0.5, gx = (T.height(S.p.x + e, S.p.z) - T.height(S.p.x - e, S.p.z)) / (2 * e), gz = (T.height(S.p.x, S.p.z + e) - T.height(S.p.x, S.p.z - e)) / (2 * e), q = 1 - jexp(-dt * 10); const Vec3 g = S.gn, n = norm(V(-gx, 1, -gz)); S.gn = norm(V(lerp(g.x, n.x, q), lerp(g.y, n.y, q), lerp(g.z, n.z, q))); k.slope = jatan(jhypot(gx, gz)); k.gx = gx; k.gz = gz;
  { const double l = jhypot(gx, gz); if (l > 1e-4) { const double x = gx / l * e, z = gz / l * e, h = T.height(S.p.x, S.p.z); k.hold = mx(0, mn(T.height(S.p.x + x, S.p.z + z) - h, h - T.height(S.p.x - x, S.p.z - z)) / e); } else k.hold = 0; } // 坎底、墙根：只要有一边是平的就站得住
  if (k.ph != code(Foot::Enter)) { const double w = 1 - jexp(-dt * 12); const Vec3 u = norm(V(lerp(S.n.x, 0, w), lerp(S.n.y, 1, w), lerp(S.n.z, 0, w))); S.n = u; S.t = tangent(V(jsin(S.hikeYaw), 0, -jcos(S.hikeYaw)), u); }
}
} // namespace sbcore
