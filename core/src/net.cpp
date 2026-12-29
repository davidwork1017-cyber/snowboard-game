/* 防护网。网是一串竖直圆柱，相邻的连成一条带子，人贴着滑不会一颠一颠；人可以陷进去，最多 depth 米。照网页版 net.js。
   S.net 记着没有陷进去的话人该在哪：网前表面上的一点，跟着人沿网面走，从不穿过网。 */
#include "core.h"

namespace sbcore {
namespace {
constexpr int32_t kPosts = 64, kLinks = 256;
struct Post { double x, z, R; int32_t n; };
struct Web { Post N[kPosts]; int32_t n = 0; int32_t L[kLinks][2]; int32_t l = 0; };
/* 附近的网：圆，和哪两个连着。两个圆挨得近到人钻不过去就连着；中间夹着别的圆的不连，这样一串圆正好连成一条线 */
void links(Core& sim, double x, double z, double reach, double y, Web& W) {
  W.n = W.l = 0; if (!sim.close.has) return;
  for (int32_t i = 0; i < sim.close.n; i++) { const Collider& o = sim.close.v[i]; if (o.kind == ColliderKind::Net && y <= o.top - 0.05 && jhypot(o.x - x, o.z - z) < reach) { if (W.n >= kPosts) { sim.overflow = true; break; } W.N[W.n++] = {o.x, o.z, o.r + sim.P.hit.rider, 0}; } } SB_PEAK("net.posts", W.n, kPosts);
  for (int32_t i = 0; i < W.n; i++) for (int32_t j = i + 1; j < W.n; j++) {
    Post &a = W.N[i], &b = W.N[j]; const double d = jhypot(a.x - b.x, a.z - b.z); if (!(d < a.R + b.R) || d < 1e-6) continue;
    bool clear = true; for (int32_t k = 0; k < W.n && clear; k++) if (k != i && k != j && jhypot(W.N[k].x - a.x, W.N[k].z - a.z) < d - 1e-9 && jhypot(W.N[k].x - b.x, W.N[k].z - b.z) < d - 1e-9) clear = false;
    if (clear) { if (W.l >= kLinks) { sim.overflow = true; continue; } W.L[W.l][0] = i; W.L[W.l][1] = j; W.l++; a.n++; b.n++; }
  }
  SB_PEAK("net.links", W.l, kLinks);
}
/* 离 (x, z) 最近的网：gap 离网面多远（负的在里面），n 朝外的方向，f 网线上的点，R 那里网线到网面多厚；end 是网的端头，ax az 顺着网朝外；lone 是单独一个圆 */
struct Spot { bool has = false; double gap = 0, d = 0, fx = 0, fz = 0, R = 0; bool end = false; double ax = 0, az = 0; bool lone = false; double nx = 1, nz = 0; };
Spot foot(const Web& W, double x, double z) {
  Spot g; const auto see = [&](double fx, double fz, double R, bool end, double ax, double az, bool lone) { const double d = jhypot(x - fx, z - fz); if (!g.has || d - R < g.gap) { g.has = true; g.gap = d - R; g.d = d; g.fx = fx; g.fz = fz; g.R = R; g.end = end; g.ax = ax; g.az = az; g.lone = lone; } };
  for (int32_t i = 0; i < W.l; i++) { const Post &a = W.N[W.L[i][0]], &b = W.N[W.L[i][1]]; const double ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez, t = clampv(((x - a.x) * ex + (z - a.z) * ez) / l2, 0, 1), l = std::sqrt(l2), s = t >= 1 ? 1 : -1; see(a.x + ex * t, a.z + ez * t, lerp(a.R, b.R, t), (t <= 0 && a.n == 1) || (t >= 1 && b.n == 1), ex / l * s, ez / l * s, false); }
  for (int32_t i = 0; i < W.n; i++) { const Post& a = W.N[i]; if (!a.n) see(a.x, a.z, a.R, false, 0, 0, true); }
  if (g.has && g.d > 1e-6) { g.nx = (x - g.fx) / g.d; g.nz = (z - g.fz) / g.d; } return g;
}
/* 网面上的点跟着人沿网面走。人到了网背面时，不许它绕过端头，不然人会从端头后面被挤出去 */
Spot follow(const Web& W, PointXZ& q, double x, double z) {
  Spot f = foot(W, q.x, q.z); if (!f.has) return f;
  for (int32_t it = 0; it < 4; it++) {
    const double e = (x - q.x) * f.nx + (z - q.z) * f.nz; double tx = x - q.x - e * f.nx, tz = z - q.z - e * f.nz; const double l = jhypot(tx, tz); if (l < 1e-7) break; if (l > 0.3) { tx *= 0.3 / l; tz *= 0.3 / l; }
    const double ox = q.x, oz = q.z; q.x += tx; q.z += tz; f = foot(W, q.x, q.z); q.x = f.fx + f.nx * f.R; q.z = f.fz + f.nz * f.R;
    if (f.end) { const double u = (q.x - f.fx) * f.ax + (q.z - f.fz) * f.az, s = f.ax * (q.z - f.fz) - f.az * (q.x - f.fx), sp = f.ax * (z - f.fz) - f.az * (x - f.fx), m = mx(0, (ox - f.fx) * f.ax + (oz - f.fz) * f.az);
      if (s * sp < 0 && u > m) { const double h = std::sqrt(mx(0, f.R * f.R - m * m)) * (s < 0 ? -1 : 1); q.x = f.fx + f.ax * m - f.az * h; q.z = f.fz + f.az * m + f.ax * h; f = foot(W, q.x, q.z); break; } }
  }
  return f;
}
} // namespace

/* 滑在网里、摔在网里、脱了板还陷着都走这一步。返回假是没碰着；这时速度还没有减 */
bool netTouch(Core& sim, State& S, double ox, double oz, NetHit& h) {
  const Params& P = sim.P; const auto& C = P.net; const bool down = is(S, Mode::Crash); const Vec3& b = down ? S.c : S.p; bool any = S.net.has; if (!any) for (int32_t i = 0; i < sim.close.n; i++) { const Collider& o = sim.close.v[i]; if (o.kind == ColliderKind::Net && jhypot(o.x - b.x, o.z - b.z) < 2 * (o.r + P.hit.rider)) { any = true; break; } } if (!any) return false;
  const double y = down ? mn(S.p.y, S.c.y) : S.p.y; const bool first = !S.net.has; Web W; links(sim, b.x, b.z, C.look, y, W); if (!W.n) { S.net = PointXZ{}; return false; }
  if (first) { const Spot f = foot(W, b.x, b.z); if (f.gap >= 0) return false; const Spot g = foot(W, ox, oz); if (g.gap >= 0) S.net = {true, ox, oz}; else S.net = {true, f.fx + f.nx * f.R, f.fz + f.nz * f.R}; }
  PointXZ& q = S.net; const Spot f = follow(W, q, b.x, b.z); const double ux = q.x - b.x, uz = q.z - b.z; double D = jhypot(ux, uz);
  if (ux * f.nx + uz * f.nz <= 0 && foot(W, b.x, b.z).gap >= 0) { S.net = PointXZ{}; return false; } // 出来了
  const double nx = D > 0.02 ? ux / D : f.nx, nz = D > 0.02 ? uz / D : f.nz; if (down) D = mx(D, (q.x - S.p.x) * nx + (q.z - S.p.z) * nz); // 摔着的时候，板和身子哪个深算哪个
  h = {nx, nz, D, -(S.v.x * nx + S.v.z * nz), f.lone ? C.lone : C.depth, first}; return true;
}
/* 网把人兜住：正面速度匀减速吃掉，陷多深按刚碰上时的速度定。那时的速度从现在多深、还有多快反推 */
void netHold(Core& sim, State& S, const NetHit& h, double dt) {
  const auto& C = sim.P.net; const double nx = h.nx, nz = h.nz, D = h.D, in0 = mx(0, h.vn), left = mx(0.005, h.most - D), v0 = (D / C.give + std::sqrt(D * D / (C.give * C.give) + 4 * in0 * in0)) / 2, pull = mx(0, -(S.n.x * nx + S.n.z * nz)) * S.n.y * sim.P.g /* 坡往网里拽多少，另外抵掉 */, a = mx(v0 / (2 * C.give), in0 * in0 / (2 * left)) + pull, cut = mn(in0, a * dt);
  S.v.x += nx * cut; S.v.z += nz * cut;
  /* 顺着网的那部分：压得越重、陷得越深蹭得越多；快停住时不蹭了，免得粘住 */
  const double vn = S.v.x * nx + S.v.z * nz, tx = S.v.x - vn * nx, tz = S.v.z - vn * nz, l = jhypot(tx, tz); if (l > 1e-6) { const double k = mn(l, (C.rub * cut + C.drag * D * l * dt) * smooth(C.free[0], C.free[1], l)) / l; S.v.x -= tx * k; S.v.z -= tz * k; }
  /* 不往里去了就慢慢把人托回网面；怎么都不超过最深 */
  double m = mn(D, C.out * dt * smooth(0, 0.3, D) * smooth(C.calm, 0, in0 - cut)); if (D - m > h.most) m = mn(D - h.most, m + (in0 + 12) * dt); S.p.x += nx * m; S.p.z += nz * m; S.c.x += nx * m; S.c.z += nz * m;
}
/* 陷了多深 m */
double netDepth(const State& S) { if (!S.net.has) return 0; const Vec3& b = is(S, Mode::Crash) ? S.c : S.p; return jhypot(S.net.x - b.x, S.net.z - b.z); }
/* 起身要站到 (x, z)：不在网里，从 (ax, az) 过去也不穿过网 */
bool netClear(Core& sim, double ax, double az, double x, double z, double y) {
  Web W; links(sim, x, z, sim.P.net.look + 1, y, W); if (!W.n) return true; if (foot(W, x, z).gap < 0) return false;
  const auto side = [](double px, double pz, double qx, double qz, double u, double v) { return (qx - px) * (v - pz) - (qz - pz) * (u - px); };
  for (int32_t i = 0; i < W.l; i++) { const Post &a = W.N[W.L[i][0]], &b = W.N[W.L[i][1]]; if (side(a.x, a.z, b.x, b.z, ax, az) * side(a.x, a.z, b.x, b.z, x, z) < 0 && side(ax, az, x, z, a.x, a.z) * side(ax, az, x, z, b.x, b.z) < 0) return false; } return true;
}
} // namespace sbcore
