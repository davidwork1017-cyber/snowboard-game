/* 自动滑行，照网页版 autopilot.js。三层：粗网格上的 A*（代价是预计用时），候选弧线避障，控速。 */
#include "peaks.h"
#include "sbcore/pilot.h"
#include "core.h"
#include <new>

namespace sbcore {
namespace {
struct Step { int32_t i, j; double l; };
struct PCell { double h = 0, steep = 0, soft = 0, bad = 0; int32_t n = -1; };                              // n = -1：还没量过
struct Node { double f; int32_t id; };
constexpr int32_t kHeap = 1 << 20, kPath = 8192, kNear = 512, kMarks = 256;
constexpr double VMAX[3] = {11, 11, 7.5}, STEER[3] = {1, 0.9, 0.45}, LAT[3] = {4, 4, 2.4}, SLEW[3] = {12, 7, 1.8}; // 最高速度、最大打舵、预测时用的侧向加速度、打舵快慢
double floorOf(double v) { return std::floor(v); }
} // namespace

struct PilotData {
  const Sim& sim; const World& T; PilotOptions opt; Input out; View st;
  /* 找路 */
  double x0 = 0, z0 = 0, cell = 12; int32_t nx = 0, nz = 0; Step nb[16]; PCell* info = nullptr; double* avoid = nullptr; double* G = nullptr; int32_t* from = nullptr; uint8_t* shut = nullptr; Node* open = nullptr; int32_t openN = 0, shutN = 0;
  double (*path)[2] = nullptr; double* rest = nullptr; int32_t pathN = 0; bool hasPath = false, done = true, reached = false; double time = 0; int32_t s = 0, g = 0, best = 0; double bestD = kInf, to[2] = {}; Surface sf, sf2; Collider buf[kNear]; bool spill = false; mutable bool overflow = false;
  /* 开车 */
  bool target = false, arrived = false, failed = false, route = false; double tx = 0, tz = 0; int32_t k = 0, replans = 0; double turn = 1, turnT = 0, slow = 0, progT = 0, progD = kInf, hikeT = 0; bool hasHead = false; double head = 0; double marks[kMarks][2]; int32_t marksN = 0; bool walk = false; double walkX = 0, walkZ = 0; int32_t cool = 0;
  bool hasOff = false; double offX = 0, offZ = 0, offN = 0; bool hold = false, last = false, aheadTree = false; double st0 = 0, risk = 0;

  PilotData(const Sim& a, const PilotOptions& o) : sim(a), T(a.core().T), opt(o) {
    const int32_t base[8][2] = {{1, 0}, {0, 1}, {1, 1}, {1, -1}, {2, 1}, {1, 2}, {2, -1}, {1, -2}}; for (int32_t i = 0; i < 8; i++) { const double l = jhypot(base[i][0], base[i][1]); nb[i * 2] = {base[i][0], base[i][1], l}; nb[i * 2 + 1] = {-base[i][0], -base[i][1], l}; }
    const Bounds b = T.bounds(); if (!std::isfinite(b.x0 + b.x1 + b.z0 + b.z1)) return; x0 = b.x0; z0 = b.z0; cell = mx(opt.cell, (b.x1 - x0) / 900); nx = static_cast<int32_t>(floorOf((b.x1 - x0) / cell)); nz = static_cast<int32_t>(floorOf((b.z1 - z0) / cell)); const size_t n = static_cast<size_t>(nx) * static_cast<size_t>(nz);
    info = new (std::nothrow) PCell[n]; avoid = new (std::nothrow) double[n](); G = new (std::nothrow) double[n]; from = new (std::nothrow) int32_t[n]; shut = new (std::nothrow) uint8_t[n]; open = new (std::nothrow) Node[kHeap]; path = new (std::nothrow) double[kPath][2]; rest = new (std::nothrow) double[kPath];
  }
  ~PilotData() { delete[] info; delete[] avoid; delete[] G; delete[] from; delete[] shut; delete[] open; delete[] path; delete[] rest; }
  bool ok() const { return info && avoid && G && from && shut && open && path && rest; }
  int32_t assist() const { return sim.core().assist; }

  /* 二叉堆，按 f 排序，f 相同按编号，保证确定性 */
  void push(double f, int32_t id) { if (openN >= kHeap) { spill = overflow = true; return; } int32_t i = openN++; SB_PEAK("pilot.open", openN, kHeap); while (i) { const int32_t p = (i - 1) >> 1; if (open[p].f < f || (open[p].f == f && open[p].id <= id)) break; open[i] = open[p]; i = p; } open[i] = {f, id}; }
  int32_t pop() { const int32_t r = open[0].id; const Node e = open[--openN]; const int32_t n = openN; if (n) { int32_t i = 0; for (;;) { int32_t c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && (open[c + 1].f < open[c].f || (open[c + 1].f == open[c].f && open[c + 1].id < open[c].id))) c++; if (open[c].f > e.f || (open[c].f == e.f && open[c].id >= e.id)) break; open[i] = open[c]; i = c; } open[i] = e; } return r; }

  int32_t idOf(double x, double z) const { return static_cast<int32_t>(clampv(floorOf((z - z0) / cell), 0, nz - 1)) * nx + static_cast<int32_t>(clampv(floorOf((x - x0) / cell), 0, nx - 1)); }
  double cx(int32_t id) const { return x0 + ((id % nx) + 0.5) * cell; }
  double cz(int32_t id) const { return z0 + ((id / nx) + 0.5) * cell; }
  /* 一个格子：中心高度、最陡处、雪质、障碍数 */
  const PCell& at(int32_t id) {
    PCell& c = info[id]; if (c.n >= 0) return c; const double x = cx(id), z = cz(id), q = cell / 4; double hs[25], steep = 0;
    for (int32_t j = 0; j < 5; j++) for (int32_t i = 0; i < 5; i++) { const double h = hs[j * 5 + i] = T.height(x + (i - 2) * q, z + (j - 2) * q); if (i) steep = mx(steep, std::fabs(h - hs[j * 5 + i - 1]) / q); if (j) steep = mx(steep, std::fabs(h - hs[j * 5 + i - 5]) / q); }
    T.surface(x, z, sf); const int32_t n = T.colliders(x, z, cell * 0.6, buf, kNear); SB_PEAK("pilot.cell", n, kNear); if (n >= kNear) overflow = true; int32_t big = 0; for (int32_t i = 0; i < n; i++) big += buf[i].r > 1.2 ? 3 : 1;
    int32_t rk = 0; for (int32_t j = -1; j < 2; j++) for (int32_t i = -1; i < 2; i++) { T.surface(x + i * q * 1.6, z + j * q * 1.6, sf2); if (sf2.kind == SurfKind::Rock) rk++; }
    c.h = hs[12]; c.steep = steep; c.soft = sf.kind == SurfKind::Powder ? mn(1, sf.depth / 0.4) : 0; c.bad = mn(1, rk / 4.0); c.n = big; return c;
  }
  /* 从 a 到 b 的预计用时 s */
  static double cost(const PCell& a, const PCell& b, double d) {
    const double gr = (b.h - a.h) / d, soft = mx(a.soft, b.soft), stp = mx(a.steep, b.steep), glide = 0.055 + 0.1 * soft; double v;
    if (gr > 0.03) { const double an = jatan(gr); if (an > 46 * DEG) return kInf; v = 1.35 * mx(0.2, 1 - an / (48 * DEG)) * (1 - 0.5 * soft); }
    else if (-gr < glide) v = lerp(1.3, 2.6, smooth(0.03, -glide, gr)) * (1 - 0.3 * soft);
    else v = mn(11, 4 + 24 * (-gr - glide));
    double t = d / v; if (stp > 0.6) t *= 1 + 4 * (stp - 0.6); if (stp > 1 && gr < 0) t += (stp - 1) * 60; if (stp > 1 && gr > 0) t *= 1 + 4 * (stp - 1);
    return t * (1 + 0.09 * mn(12, a.n + b.n)) * (1 + 6 * (a.bad + b.bad)) + (gr < 0 ? 40 * (a.bad + b.bad) * smooth(0.6, 1.1, stp) : 0) + 1e-3;
  }
  void begin(double x, double z, double gx, double gz) {
    s = idOf(x, z); g = idOf(gx, gz); to[0] = gx; to[1] = gz; const int32_t n = nx * nz; for (int32_t i = 0; i < n; i++) { G[i] = kInf; from[i] = -1; shut[i] = 0; } openN = shutN = 0; G[s] = 0; push(0, s); done = false; hasPath = false; pathN = 0; best = s; bestD = kInf;
  }
  /* 展开至多 n 个格子；完成返回真 */
  bool work(int32_t n) {
    if (done) return true; const double gx = cx(g), gz = cz(g), hg = at(g).h;
    while (n-- > 0 && openN && shutN < opt.maxNodes && !spill) {
      const int32_t u = pop(); if (shut[u]) continue; shut[u] = 1; shutN++; if (u == g) return end(u);
      const PCell a = at(u); const double gu = G[u]; const int32_t ux = u % nx, uz = u / nx;
      for (const Step& q : nb) {
        const int32_t x = ux + q.i, z = uz + q.j; if (x < 1 || z < 1 || x >= nx - 1 || z >= nz - 1) continue; const int32_t v = z * nx + x; if (shut[v]) continue; const PCell& b = at(v); double c = cost(a, b, q.l * cell);
        if (q.l > 2) { const PCell& m1 = at((uz + q.j / 2) * nx + ux + q.i / 2); const PCell& m2 = at(v - q.j / 2 * nx - q.i / 2); const double half = q.l / 2 * cell; c = mx(c, cost(a, m1, half) + cost(m1, b, half), cost(a, m2, half) + cost(m2, b, half)); }
        c += avoid[v]; const double w = gu + c; if (!(w < G[v])) continue; G[v] = w; from[v] = u;
        const double d = jhypot(cx(v) - gx, cz(v) - gz); if (d < bestD) { bestD = d; best = v; }
        push(w + mx(d / 11, (hg - b.h) / 0.62), v);
      }
    }
    return !openN || shutN >= opt.maxNodes || spill ? end(best) : false;
  }
  bool end(int32_t u) {
    reached = u == g; spill = false; time = G[u]; int32_t n = 0; for (int32_t i = u; i >= 0; i = from[i]) n++; SB_PEAK("pilot.path", n, kPath); if (n > kPath) overflow = true; int32_t skip = n > kPath ? n - kPath : 0; pathN = n - skip; int32_t w = pathN; for (int32_t i = u; i >= 0; i = from[i]) { if (skip > 0) { skip--; continue; } --w; path[w][0] = cx(i); path[w][1] = cz(i); }
    if (reached) { path[pathN - 1][0] = to[0]; path[pathN - 1][1] = to[1]; }
    for (int32_t it = 0; it < 2; it++) for (int32_t i = 1; i < pathN - 1; i++) for (int32_t q = 0; q < 2; q++) path[i][q] = (path[i - 1][q] + 2 * path[i][q] + path[i + 1][q]) / 4; // 磨圆折角
    finishPath(); return true;
  }
  void finishPath() { rest[pathN - 1] = 0; for (int32_t i = pathN - 2; i >= 0; i--) rest[i] = rest[i + 1] + jhypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]); hasPath = true; done = true; } // 每个折点到终点还剩多少米

  void plan() { route = false; sim.view(st); begin(st.pos.x, st.pos.z, tx, tz); k = 0; hasHead = false; progT = st.time; progD = kInf; }
  void setTarget(double x, double z) { target = true; tx = x; tz = z; arrived = failed = false; k = 0; turn = 1; slow = 0; hikeT = 0; hasHead = false; marksN = 0; walk = false; cool = 0; if (!ok() || nx < 4 || nz < 4) { failed = true; target = false; return; } plan(); }
  void setRoute(const Vec3* pts, int32_t n) {
    if (n < 1) return; setTarget(pts[n - 1].x, pts[n - 1].z); if (!target) return; const double px = st.pos.x, pz = st.pos.z; const int32_t l = n + 1; int32_t m = 0; const auto X = [&](int32_t i) { return i ? pts[i - 1].x : px; }; const auto Z = [&](int32_t i) { return i ? pts[i - 1].z : pz; };
    const auto c = [](double a, double b, double d, double f, double t) { return 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - f) * t * t + (3 * b - a - 3 * d + f) * t * t * t); };
    for (int32_t i = 0; i < l - 1; i++) { const int32_t a = i > 0 ? i - 1 : 0, b = i, d = i + 1, f = i + 2 < l - 1 ? i + 2 : l - 1; const int32_t w = static_cast<int32_t>(mx(1, jround(jhypot(X(d) - X(b), Z(d) - Z(b)) / 5))); for (int32_t q = 0; q < w && m < kPath - 1; q++) { const double t = static_cast<double>(q) / w; path[m][0] = c(X(a), X(b), X(d), X(f), t); path[m][1] = c(Z(a), Z(b), Z(d), Z(f), t); m++; } }
    SB_PEAK("pilot.path", m + 1, kPath); if (m >= kPath - 1) overflow = true; path[m][0] = X(l - 1); path[m][1] = Z(l - 1); pathN = m + 1; reached = true; finishPath(); route = true;
  }
  struct P2 { double x, z; };
  P2 ahead(int32_t i, double x, double z, double L) const { for (;;) { const double* b = path[i + 1 < pathN - 1 ? i + 1 : pathN - 1]; const double l = jhypot(b[0] - x, b[1] - z); if (l >= L || i + 1 >= pathN - 1) { const double f = l > 1e-6 ? mn(1, L / l) : 0; return {x + (b[0] - x) * f, z + (b[1] - z) * f}; } L -= l; x = b[0]; z = b[1]; i++; } }

  const Input& input() {
    Input& o = out; o = Input{}; o.analog = true; if (!target) return o; sim.view(st); const Vec3 p = st.pos; const double dGoal = jhypot(tx - p.x, tz - p.z);
    if (dGoal < opt.radius) arrived = true; if (arrived) { o.brake = 1; return o; }
    if (!done) { work(opt.budget); o.brake = 1; progT = st.time; return o; }
    if (st.mode == Mode::Air) { hasHead = false; return o; } if (st.mode == Mode::Crash || st.mode == Mode::Getup || st.mode == Mode::Lift || st.mode == Mode::Ready) { progT += 1.0 / 60; return o; }
    if (!hasPath || pathN < 1) { failed = true; return o; }
    if (pathN < 2) { path[1][0] = tx; path[1][1] = tz; pathN = 2; rest[1] = 0; }
    /* 沿路线推进：最近点 + 前视点 */
    double bd = kInf, bx = 0, bz = 0; int32_t bk = k; for (int32_t i = k > 1 ? k - 1 : 0; i < pathN - 1 && i < k + 14; i++) { const double* a = path[i]; const double* b = path[i + 1]; const double ex = b[0] - a[0], ez = b[1] - a[1], f = clampv(((p.x - a[0]) * ex + (p.z - a[1]) * ez) / orOne(ex * ex + ez * ez), 0, 1), x = a[0] + ex * f, z = a[1] + ez * f, d = jhypot(p.x - x, p.z - z); if (d < bd - 0.5) { bd = d; bk = i; bx = x; bz = z; } } k = bk;
    const double v = st.speed; const bool hike = st.mode == Mode::Hike; const auto go = [&](double L) { return ahead(bk, bx, bz, L); };
    /* 走不动、偏离太远：把附近标成不好走，重新选线 */
    { const int32_t e = bk + 1 < pathN - 1 ? bk + 1 : pathN - 1; const double left = (bk + 1 < pathN ? rest[bk + 1] : 0) + jhypot(path[e][0] - bx, path[e][1] - bz); if (left < progD - 3) { progD = left; progT = st.time; } }
    const bool lost = bd > 45, stall = st.time - progT > (hike ? 45 : 25);
    if (lost || stall) { replan(p, go, stall); return o; }
    const P2 A1 = go(clampv(v * (route ? 1.2 : 1.5), hike ? 5 : route ? 6 : 8, 30)); const double ax = A1.x, az = A1.z, want = jatan2(ax - p.x, -(az - p.z));
    const auto gradeTo = [&](double yaw, double L) { return (T.height(p.x + jsin(yaw) * L, p.z - jcos(yaw) * L) - T.height(p.x, p.z)) / L; };
    const P2 m = go(16); const double gPath = (T.height(m.x, m.z) - T.height(p.x, p.z)) / mx(6, jhypot(m.x - p.x, m.z - p.z)); T.surface(p.x, p.z, sf); const Surface& soft = sf; /* 和网页版一样是同一份：后面量别的格子会改掉它 */ const double glide = 0.06 + (soft.kind == SurfKind::Powder ? 0.12 * mn(1, soft.depth / 0.4) : 0);
    const P2 fr = go(36); const double gFar = (T.height(fr.x, fr.z) - T.height(p.x, p.z)) / mx(8, jhypot(fr.x - p.x, fr.z - p.z)), goBoard = soft.kind == SurfKind::Powder && soft.depth > 0.12 ? -glide * 1.15 : 0.0; // 坡度低于它就值得穿板
    double rise = 0; for (const double L : {3.0, 6.0, 10.0, 15.0, 21.0}) { const P2 q = go(L); rise = mx(rise, T.height(q.x, q.z) - T.height(p.x, p.z)); } rise -= v * v / (2 * 9.81) * 0.7; // 前面有没有靠现在的速度冲不过去的坎
    /* 速度目标：看坡度、障碍疏密 */
    const int32_t nn = T.colliders(p.x, p.z, clampv(8 + v * 2.2, 10, 40), near_, kNear); SB_PEAK("pilot.near", nn, kNear); if (nn >= kNear) overflow = true; double crowd = 0; for (int32_t i = 0; i < nn; i++) crowd += (near_[i].x - p.x) * (ax - p.x) + (near_[i].z - p.z) * (az - p.z) > 0 ? 1 : 0; const int32_t as = assist(); const double cap = opt.speed != 0 ? opt.speed : VMAX[as], slope = T.slope(p.x, p.z);
    double vT = cap * lerp(1, 0.34, smooth(1, 8, crowd)) * lerp(1, route ? 0.75 : 0.55, smooth(24 * DEG, 40 * DEG, slope)) * (soft.kind == SurfKind::Ice ? 0.75 : 1);
    if (route) { double bend = 0; for (const double L : {5.0, 14.0, 24.0}) { const P2 a = go(L), b = go(L + 9), c = go(L + 18); bend = mx(bend, std::fabs(wrapPi(jatan2(c.x - b.x, -(c.z - b.z)) - jatan2(b.x - a.x, -(b.z - a.z)))) / 9); } vT = mn(vT, mx(5, std::sqrt(4.5 / mx(bend, 0.01)))); } // 沿路线时按前面弯的急缓定速度
    if (!hike) { double bad = 0; for (const double L : {0.0, 14.0, 28.0}) { const P2 q = go(L); const PCell& cl = at(idOf(q.x, q.z)); bad = mx(bad, cl.bad, smooth(0.75, 1.3, cl.steep)); } vT *= 1 - 0.5 * bad; } // 前面有岩石、陡坎，先慢下来
    /* 路线前面是岩壁：停下来脱板走过去 */
    bool crag = false; if (walk) { if (jhypot(p.x - walkX, p.z - walkZ) > 170) walk = false; else crag = true; } if (!route) for (const double L : {0.0, 7.0, 14.0, 21.0}) { const P2 q = go(L); const PCell& cl = at(idOf(q.x, q.z)); if ((cl.bad > 0.3 && cl.steep > 0.95) || cl.steep > 1.5) crag = true; }
    if (!hike && crag) vT = mn(vT, 2.5);
    if (!hike && soft.kind == SurfKind::Rock) vT = mn(vT, 3.6);
    vT = mn(vT, 3 + std::sqrt(2 * 2.2 * mx(0, dGoal - opt.radius * 0.4)));
    /* 控速弯：偏快时目标方向左右摆开 */
    double aim = want; const double over = smooth(vT * 0.85, vT * 1.25, v); if (!hike && !route && over > 0.05) { const double vh = jatan2(st.vel.x, -st.vel.z), off = over * lerp(1, 0.4, smooth(0, 4, crowd)) * lerp(35, 72, smooth(12 * DEG, 32 * DEG, slope)) * DEG; aim = want + turn * off; if (std::fabs(wrapPi(vh - aim)) < 14 * DEG || turnT > 3.2) { turn = -turn; turnT = 0; } turnT = turnT + 1.0 / 60; }
    if (cool-- <= 0 || !hasHead) { cool = 4; head = pick(p, aim, v, nn, hike); hasHead = true; }
    const double cur = v > 1 && !hike ? jatan2(st.vel.x, -st.vel.z) : hike ? st.heading : wrapPi(st.heading + (st.switchStance ? kPi : 0)), rate = v > 3 && !hike && std::isfinite(st.radius) ? clampv(v / st.radius, -1.5, 1.5) : 0, err = wrapPi(head - cur - rate * 0.5); // 从打舵到出弧约要半秒，按半秒后的航向算偏差
    slow = v < 0.7 ? slow + 1.0 / 60 : 0;
    if (hike) { hikeT += 1.0 / 60; o.steer = clampv(err * 2.5, -1, 1); o.push = std::fabs(err) < 1 ? 1 : 0; if (hasOff && jhypot(p.x - offX, p.z - offZ) > 25) offN = 0; if (st.hike.strap <= 0 && hikeT > mn(60, 2.5 * jpow(3, offN)) && rise < 0.15 && !crag && gFar < goBoard && gPath < goBoard && gradeTo(want, 6) < goBoard + 0.03) { o.interact = true; hikeT = 0; } return o; }
    hikeT = 0; const double gmax = sim.core().A.gmax, kap = 2 * jsin(clampv(err, -1.5, 1.5)) / clampv(v * 1.1, 5, 26), lat = kap * v * v / (gmax * 9.81);
    o.steer = v > 2.5 ? clampv(lat * (route ? 1.7 : 1.3), -1, 1) * STEER[as] : clampv(err * 1.6, -1, 1); if (std::fabs(err) > 1.75) o.steer = sgn(err) * STEER[as];
    const double danger = risk > 0 ? smooth(0, 1, risk) : 0; if (v > vT * 1.12) hold = true; else if (v < vT * 0.8) hold = false; o.brake = mx(hold && !route ? smooth(vT * 0.75, vT * 1.05, v) : 0, danger * smooth(2.5, 4.5, v)); // 要刹就刹到底：半刹既减不下速，又搅乱转弯
    if (route) o.brake = mx(o.brake, slope > 24 * DEG ? (hold ? 1 : 0) * smooth(vT * 0.75, vT * 1.05, v) * (v < vT * 1.4 ? smooth(9, 4, bd) : 1) : 0.6 * smooth(vT, vT * 1.3, v)); /* 陡坡上一段刹、一段拐 */ if (aheadTree && risk < 0.5 && !route) o.brake = 0; /* 正前方有树就先拐开，再减速 */ if (o.brake < 0.25) o.brake = 0; if (route && danger < 0.5) o.brake *= smooth(0.25, 0.1, std::fabs(err)); /* 横着刹是拐不动的：摆正了才刹，要拐就先松开 */ if (o.brake > (route ? 0.7 : 0.5)) o.steer *= 0.25;
    { const double r = SLEW[as] / 60; st0 = v > 3 ? clampv(o.steer, st0 - r, st0 + r) : o.steer; o.steer = st0; } // 手不会一帧从左打到右
    if (v > vT * 0.9) o.crouch = 0; else if (gPath < -0.03 && slope < 14 * DEG) o.crouch = 0.8;
    /* 滑不动：平地蹬，上坡或陷住就走 */
    if (!crag && v < 3.2 && gPath > -glide * 1.1) { o.push = 1; o.brake = 0; o.crouch = 0; }
    if (crag && v < 2.6) o.brake = 1;
    if (v < 1.1 && (crag || gPath > 0.07 || rise > 0.9 || (soft.kind == SurfKind::Powder && gPath > -glide * 0.6) || slow > 3.5)) { if (!st.finished && (st.mode == Mode::Skate || st.mode == Mode::Ride)) { if (!last) { if (hasOff && jhypot(p.x - offX, p.z - offZ) < 25) offN = offN + 1; else offN = 0; hasOff = true; offX = p.x; offZ = p.z; } /* 刚穿上又得脱，说明这里不值得滑，下次多走一段再穿 */ o.interact = !last; last = o.interact; o.push = 0; } } else last = false;
    return o;
  }
  template <class Go> void replan(const Vec3& p, const Go& go, bool stall) {
    if (stall) { int32_t again = 0; for (int32_t i = 0; i < marksN; i++) if (jhypot(marks[i][0] - p.x, marks[i][1] - p.z) < 60) again++; /* 脚下和前面走不通的几格都标上，同一处卡得越多标得越重，逼它换条路 */ int32_t seen[20], n = 0; for (int32_t j = 0; j < (again ? 4 : 1); j++) { const P2 q = j ? go(j * 5.0) : P2{p.x, p.z}; const int32_t c = idOf(q.x, q.z); for (const int32_t d : {0, 1, -1, nx, -nx}) { bool had = false; for (int32_t i = 0; i < n; i++) had = had || seen[i] == c + d; if (!had) seen[n++] = c + d; } } for (int32_t i = 0; i < n; i++) if (seen[i] >= 0 && seen[i] < nx * nz) avoid[seen[i]] += 25 * (1 + again); }
    replans++; { int32_t n = 0; for (int32_t i = 0; i < marksN; i++) if (jhypot(marks[i][0] - p.x, marks[i][1] - p.z) < 110) n++; if (marksN >= kMarks) { for (int32_t i = 1; i < marksN; i++) { marks[i - 1][0] = marks[i][0]; marks[i - 1][1] = marks[i][1]; } marksN--; } SB_PEAK("pilot.marks", marksN + 1, kMarks); marks[marksN][0] = p.x; marks[marksN][1] = p.z; marksN++; if (n >= 2) { walk = true; walkX = p.x; walkZ = p.z; } } /* 老在这一片打转：滑不过去，干脆走一段 */ if (replans > 40) failed = true; plan();
  }
  Collider near_[kNear];

  /* 从现在的航向出发，按真实的转弯能力把每个候选方向往前推 2 秒多，挑代价最小的 */
  double pick(const Vec3& p, double aim, double v, int32_t nn, bool hike) {
    const int32_t n = hike ? 7 : 15, as = assist(); const double sp = hike ? 1.2 : mx(v, 2.5), H = hike ? 4.2 : clampv(1.4 + v * 0.16, 2, 3.2), dt = H / n, cur = hike || v < 1.5 ? aim : jatan2(st.vel.x, -st.vel.z), rad = hike ? 0.55 : 0.8 + v * 0.03, h0 = T.height(p.x, p.z); T.surface(p.x, p.z, sf); const bool soft = sf.kind == SurfKind::Powder;
    const double w0 = !hike && v > 3 && std::isfinite(st.radius) ? clampv(v / st.radius, -1.5, 1.5) : 0, wm = hike || v < 1.5 ? 9 : mn(1.7, LAT[as] * (soft ? 0.6 : 1) / sp), lag = 1 - jexp(-dt / (soft ? 0.5 : 0.35)); double bestC = kInf, res = aim, rk = 0;
    for (int32_t q = 0; q < 19; q++) {
      const double off = (q % 2 ? 1 : -1) * std::ceil(q / 2.0) * (hike ? 0.2 : 0.17), dir = aim + off, tot = clampv(wrapPi(dir - cur), -2.4, 2.4); double c = std::fabs(off) * 1.1 + std::fabs(tot) * 0.12 + (!hasHead ? 0 : std::fabs(wrapPi(dir - head)) * 0.5), x = p.x, z = p.z, h = h0, hit = 0, yaw = cur, w1 = w0, gPrev = 0;
      const double seg = sp * dt;
      for (int32_t i = 0; i < n; i++) {
        const double e = wrapPi(cur + tot - yaw); w1 += (clampv(e * 2.6, -wm, wm) - w1) * lag; yaw += hike || v < 1.5 ? e : w1 * dt; const double x1 = x + jsin(yaw) * seg, z1 = z - jcos(yaw) * seg, w = 1 - 0.65 * i / n;
        for (int32_t j = 0; j < nn; j++) { const Collider& o = near_[j]; const double ex = x1 - x, ez = z1 - z, f = clampv(((o.x - x) * ex + (o.z - z) * ez) / (ex * ex + ez * ez), 0, 1), d = jhypot(x + ex * f - o.x, z + ez * f - o.z) - o.r; if (d < rad && o.top > h + 0.2) { c += 9 * w * (1.3 - d / rad); if (d < 0.45) { hit = mx(hit, w); c += 6 * w; } } else if (d < rad * 2.2) c += 0.35 * w * (2.2 - d / rad); }
        const double hn = T.height(x1, z1), gd = (hn - h) / seg; if (!hike && gd < -1.1) { c += 5 * w * (-gd - 1.1) * seg; hit = mx(hit, 0.8 * w * smooth(1.25, 2.2, -gd)); } if (!hike) { if (gPrev - gd > 0.45 && i) c += 3 * w * (gPrev - gd) * smooth(6, 12, v); if (gd - gPrev > 0.5 && i) c += 6 * w * (gd - gPrev); if (gd > 0.05) c += 2.5 * w * gd; } else if (std::fabs(gd) > 1.9) c += w; // 徒步信任选好的路线，只绕障碍
        gPrev = gd; x = x1; z = z1; h = hn;
        if (!hike && i % 3 == 2) { const PCell& cl = at(idOf(x, z)); c += w * (1.6 * cl.bad + 2.5 * mx(0, cl.steep - 1)); }
        T.surface(x, z, sf); if (sf.kind == SurfKind::Rock) { c += (hike ? 0.8 : 2.4) * w; if (!hike) hit = mx(hit, 0.45 * w); }
      }
      if (c < bestC) { bestC = c; res = dir; rk = hit; }
    }
    bool tree = false; if (!hike && v > 2) { const double ux = jsin(cur), uz = -jcos(cur); for (int32_t j = 0; j < nn; j++) { const Collider& o = near_[j]; const double dx = o.x - p.x, dz = o.z - p.z, f = dx * ux + dz * uz; if (f > 0 && f < v * 1.8 + 2 && std::fabs(dx * uz - dz * ux) < o.r + 0.7 && o.top > h0 - f * 0.3) tree = true; } }
    aheadTree = tree; risk = rk; return wrapPi(res);
  }
};

Pilot::Pilot(const Sim& sim, const PilotOptions& opt) : d_(new (std::nothrow) PilotData(sim, opt)) {}
Pilot::~Pilot() { delete d_; }
void Pilot::setTarget(double x, double z) { d_->setTarget(x, z); }
void Pilot::setRoute(const Vec3* pts, int32_t n) { d_->setRoute(pts, n); }
const Input& Pilot::input() { return d_->input(); }
bool Pilot::arrived() const { return d_->arrived; }
bool Pilot::failed() const { return d_->failed; }
bool Pilot::planning() const { return !d_->done; }
bool Pilot::reached() const { return d_->reached; }
bool Pilot::overflowed() const { return d_->overflow; }
int32_t Pilot::replans() const { return d_->replans; }
double Pilot::planTime() const { return d_->time; }
int32_t Pilot::path(const double (*&pts)[2]) const { pts = d_->path; return d_->hasPath ? d_->pathN : 0; }
} // namespace sbcore
