/* 低速脱困：几乎停住又按着往前时，往哪边拧板、从雪里提出来多少、腿往前蹬多少；窄沟里收住来回荡的劲，顺着沟找出口。照网页版 walk.js。 */
#include "core.h"

namespace sbcore {
namespace {
constexpr double kRay[7] = {1.2, 2.4, 4, 6.5, 10, 16, 25};
struct Cols { const Collider* const* v; int32_t n; };

/* 从 (x, z) 出发，往哪个方向最容易走出去：先看要翻多高的坎，再看能掉下去多少、近处有没有挡路的。prefer 是玩家想去的方向，bias 是听他的程度 */
double exitYaw(const World& T, double x, double z, double prefer, double bias, const Cols& cols) {
  constexpr int32_t NDIR = 24; const double h0 = T.height(x, z); double best = 1e9, out = prefer;
  for (int32_t k = 0; k < NDIR; k++) {
    const double a = static_cast<double>(k) / NDIR * 2 * kPi, sx = jsin(a), sz = -jcos(a); double top = 0, low = 0, c = 0, p = h0, pd = 0;
    for (const double d : kRay) { const double h = T.height(x + sx * d, z + sz * d); top = mx(top, h - h0); low = mx(low, h0 - h); const double g = (h - p) / (d - pd); if (d < 7) c += 1.2 * mx(0, g) + 0.8 * mx(0, -g - 1.1); if (top > low + 1.2) break; p = h; pd = d; }
    c += 1.6 * top - 0.55 * mn(low, 7) - bias * jcos(a - prefer);
    for (int32_t i = 0; i < cols.n; i++) { const Collider& o = *cols.v[i]; const double ox = o.x - x, oz = o.z - z, f = ox * sx + oz * sz, s = std::fabs(ox * sz - oz * sx); if (f > 0 && f < 6 + o.r && s < o.r + 0.5) c += 4 * (1 - f / (7 + o.r)); }
    if (c < best) { best = c; out = a; }
  }
  return out;
}

/* 脚下是不是凹下去的（坑、沟、碗底）：四周 4 米一圈平均比脚下高多少 */
double bowl(const World& T, double x, double z) { const double r = 4; double m = 0; for (int32_t a = 0; a < 8; a++) m += T.height(x + r * jcos(a * kPi / 4), z + r * jsin(a * kPi / 4)); return smooth(0.3, 0.8, m / 8 - T.height(x, z)); }

/* 脚下是不是窄沟。先顺坡找到沟底，再看沟底两侧 span 米处是不是都高。公园半管、峡谷谷底都比这宽，不算 */
GutState gutter(const Params& P, const World& T, double x, double z) {
  GutState o; if (T.inPipe(x, z)) return o; // 修出来的半管，两头都通
  const auto& G = P.escape.gut; double bx = x, bz = z, h = T.height(x, z); bool pit = false; const double h0 = h;
  for (int32_t q = 0; q < 6; q++) { const double e = 0.7, gx = T.height(bx + e, bz) - T.height(bx - e, bz), gz = T.height(bx, bz + e) - T.height(bx, bz - e), l = jhypot(gx, gz); if (l < 0.12 * 2 * e) { pit = true; break; } const double s = mn(1.8, 2.4 * l / (2 * e) + 0.4), nx = bx - gx / l * s, nz = bz - gz / l * s, q1 = T.height(nx, nz); if (q1 > h - 0.03) { pit = true; break; } bx = nx; bz = nz; h = q1; }
  double k = 0, cx = 1, cz = 0;
  for (int32_t a = 0; a < 8; a++) { const double c = jcos(a * kPi / 8), s = jsin(a * kPi / 8); double m = 0; for (const double d : {G.span, G.span * 0.7}) m = mx(m, mn(T.height(bx + d * c, bz + d * s), T.height(bx - d * c, bz - d * s)) - h - (d < G.span ? 0.4 : 0)); if (m > k) { k = m; cx = c; cz = s; } }
  const double b = pit ? bowl(T, bx, bz) : 0; k = smooth(G.rise * 0.65, G.rise, k); if (k < 0.01 && b < 0.01) return o;
  const auto wall = [&](double g) { double m = -1e9; for (double d = 3; d <= 12; d += 3) m = mx(m, T.height(bx + cx * d * g, bz + cz * d * g)); return m; }; const double rim = mn(wall(1), wall(-1)) - h0;
  o.has = true; o.x = bx; o.z = bz; o.cx = cx; o.cz = cz; o.rim = rim; o.up = h0 - h; o.k = k; o.pit = b; return o;
}

/* 找出口：以 (x, z) 为中心铺 2 m 的格子，走一条少翻坎、不爬太陡、绕开障碍的路，走到比这里低 3 m 或者离开 58 m 为止 */
bool route(Core& sim, double x, double z, const Cols& cols, bool hasKeep, double kx, double kz, WayState& out) {
  constexpr int32_t RN = kRouteN, RC = 30; constexpr double RG = 2, steepMax = 0.55; constexpr int32_t DI[8] = {1, -1, 0, 0, 1, 1, -1, -1}, DJ[8] = {0, 0, 1, -1, 1, -1, 1, -1}; const World& T = sim.T; RouteWork& w = sim.rw; double *H = w.H, *B = w.B, *key = w.key; int32_t* open = w.open; int32_t cnt = 1;
  for (int32_t j = 0, k = 0; j < RN; j++) for (int32_t i = 0; i < RN; i++, k++) { H[k] = T.height(x + (i - RC) * RG, z + (j - RC) * RG); B[k] = 1e9; w.from[k] = -1; w.seen[k] = 0; }
  double best = 1e9; const int32_t c0 = RC * RN + RC; const double h0 = H[c0]; const auto at = [&](const Collider& o, int32_t k) { return jhypot(o.x - x - ((k % RN) - RC) * RG, o.z - z - ((k / RN) - RC) * RG) < o.r + 0.8; }; open[0] = c0; key[0] = 0; B[c0] = 0; int32_t end = -1;
  const auto push = [&](int32_t k, double v) { int32_t n = cnt++; while (n > 0) { const int32_t p = (n - 1) >> 1; if (key[p] <= v) break; open[n] = open[p]; key[n] = key[p]; n = p; } open[n] = k; key[n] = v; }; // 小根堆
  const auto pop = [&]() { const int32_t k = open[0]; cnt--; const int32_t l = open[cnt], N = cnt; const double v = key[cnt]; if (N) { int32_t n = 0; for (;;) { int32_t c = 2 * n + 1; if (c >= N) break; if (c + 1 < N && key[c + 1] < key[c]) c++; if (key[c] >= v) break; open[n] = open[c]; key[n] = key[c]; n = c; } open[n] = l; key[n] = v; } return k; };
  while (cnt) {
    const int32_t k = pop(), i = k % RN, j = k / RN; if (w.seen[k]) continue; w.seen[k] = 1;
    if (B[k] >= best) break;
    if (H[k] < h0 - 3 || jhypot(i - RC, j - RC) * RG >= 58) { const double c = B[k] + (hasKeep ? mn(14, 0.4 * jhypot(x + (i - RC) * RG - kx, z + (j - RC) * RG - kz)) : 0); if (c < best) { best = c; end = k; } continue; } // keep：上回认准的出口，差不多的话别换
    for (int32_t n = 0; n < 8; n++) { const int32_t I = i + DI[n], J = j + DJ[n]; if (I < 0 || J < 0 || I >= RN || J >= RN) continue; const int32_t m = J * RN + I; const double d = RG * (n < 4 ? 1 : 1.4142), dh = H[m] - H[k], g = dh / d; double c = 0.09 * d + (dh > 0 ? 1.5 * dh * (1 + 6 * mx(0, g - steepMax)) : 0) + 1.2 * mx(0, -g - 1.2); for (int32_t q = 0; q < cols.n; q++) if (at(*cols.v[q], m)) { c += 5; break; } if (B[k] + c < B[m] - 1e-9) { B[m] = B[k] + c; w.from[m] = static_cast<int16_t>(k); push(m, B[m]); } }
  }
  if (end < 0) return false; double up = 0, steep = 0; out = WayState{};
  for (int32_t k = end; k >= 0; k = w.from[k]) { if (out.n >= kWayCap) { sim.overflow = true; break; } out.pts[out.n * 2] = x + ((k % RN) - RC) * RG; out.pts[out.n * 2 + 1] = z + ((k / RN) - RC) * RG; out.n++; SB_PEAK("walk.way", out.n, kWayCap); const int32_t p = w.from[k]; if (p >= 0) { const double d = RG * jhypot((k % RN) - (p % RN), (k / RN) - (p / RN)), dh = H[k] - H[p]; if (dh > 0) { up += dh; steep = mx(steep, dh / d); } } }
  out.has = true; out.up = up; out.steep = steep; out.x = out.pts[0]; out.z = out.pts[1]; return true; // pts 从出口往回排，最后一个是脚下
}
/* 沿着认准的路走：给出前方三四米处的方向；偏离太远返回 false，要重新找 */
bool follow(const WayState& w, double x, double z, double& yaw) {
  const double* P = w.pts; int32_t b = 0; double bd = 1e9; for (int32_t i = 0; i < w.n; i++) { const double d = jhypot(P[i * 2] - x, P[i * 2 + 1] - z); if (d < bd - 1e-9) { bd = d; b = i; } }
  if (bd > 4 || (b == 0 && bd < 2)) return false; int32_t i = b; while (i > 0 && jhypot(P[i * 2] - x, P[i * 2 + 1] - z) < 3.4) i--; yaw = jatan2(P[i * 2] - x, -(P[i * 2 + 1] - z)); return true;
}
} // namespace

/* 想往 yaw 走，身边有树有石头：换成离它最近、走得通一米多的方向；四面都通就原样返回 */
double sidestep(const Core& sim, const Vec3& p, double yaw) {
  if (!sim.close.has) return yaw; const double R = sim.P.hit.rider; const Collider* L[kNearCap]; int32_t n = 0; for (int32_t i = 0; i < sim.close.n; i++) { const Collider& o = sim.close.v[i]; if (p.y < o.top - 0.05 && !bends(sim.P, o) && jhypot(o.x - p.x, o.z - p.z) < o.r + R + 1.3) L[n++] = &o; } if (!n) return yaw;
  double best = yaw, bs = -1e9; for (int32_t k = 0; k <= 24; k++) { const double a = yaw + (k & 1 ? 1 : -1) * ((k + 1) >> 1) * 15 * DEG, ux = jsin(a), uz = -jcos(a); double open = 1.3; for (int32_t i = 0; i < n; i++) { const Collider& o = *L[i]; const double fx = p.x - o.x, fz = p.z - o.z, b = fx * ux + fz * uz, rr = o.r + R + 0.03, c = fx * fx + fz * fz - rr * rr; if (b >= 0) continue; if (c <= 0) { open = mn(open, b > -0.12 ? 0.6 : 0); continue; } const double d = b * b - c; if (d > 0) open = mn(open, -b - std::sqrt(d)); } const double s = mn(open, 1.2) * 2 - std::fabs(wrapPi(a - yaw)) * 0.5; if (s > bs + 1e-9) { bs = s; best = a; } }
  return best;
}

/* 真陷住了：困在一小片地方、在窄沟里，或者按着往前却好一会儿挪不动。这时不看镜头，也可以用板尾出去 */
bool lost(const State& S) { return (S.trap.has && S.trap.on) || (S.gut.has && S.gut.k > 0.01) || or0(S.slowT) > 1.5; }

/* 每步调一次。写出 S.esc（作用程度、接管转向的程度、想要的朝向、拧板角速度、雪阻减多少）、S.escF（沿行进方向的附加推力，牛）、S.gut（在不在窄沟里） */
void escapeStep(Core& sim, State& S, const Input& i, double dt) {
  const auto& E = sim.P.escape; const World& T = sim.T; const double help = sim.A.push, W = mx(i.push, help != 0 ? i.crouch : 0), st = std::fabs(i.steer) > 0.3 ? i.steer : 0; const bool hop = S.pushT > 0 || S.popT > 0, E0 = S.esc.has;
  S.hintT = mx(0, or0(S.hintT) - dt); if (!(S.gut.has && S.gut.k > 0.01) || W < 0.1) S.gutT = mx(0, or0(S.gutT) - 3 * dt);
  /* ---- 窄沟 ---- */
  if (tickOf(S) % 16 == 0) { S.gut = help != 0 && S.sp < 13 ? gutter(sim.P, T, S.p.x, S.p.z) : GutState{}; if (S.gut.has) S.gut.k *= smooth(1.25, 0.85, S.sp * S.sp / 2 / (sim.P.g * mx(0.3, S.gut.rim))); /* 速度够冲出去的不管 */ }
  const GutState* g = S.gut.has && S.gut.k > 0.01 ? &S.gut : nullptr; const double pit = S.gut.has ? S.gut.pit : 0, hv = jhypot(S.v.x, S.v.z), sp3 = jhypot(hv, S.v.y); const auto& G = E.gut; const double gs = sim.P.g * jhypot(S.n.x, S.n.z);
  const auto slowBy = [&](double a) { const double q = sp3 > 1e-6 ? mn(1, a * dt / sp3) : 0; S.v.x *= 1 - q; S.v.y *= 1 - q; S.v.z *= 1 - q; };
  if (i.brake > 0.2) { const double ice = S.sn.has ? smooth(1e9, 8e9, S.sn.H) : 0, k = mx(g ? g->k : 0, pit, help * smooth(5.5, 3.5, sp3) * (1 - 0.8 * ice) * smooth(0.35, 0.6, S.n.y)); if (k > 0) slowBy(i.brake * k * (G.stop + 0.98 * gs)); } // 刹车：沟里两壁夹着，刃和手都能撑住；别处慢下来以后，立着刃能在坡上站住
  else {
    if (g) { const double vc = S.v.x * g->cx + S.v.z * g->cz, q = std::fabs(vc) > 1e-6 ? mn(1, g->k * (G.calm + G.hold * (0.3 + 0.7 * smooth(1.6, 0.5, g->up)) / std::fabs(vc)) * dt) : 0, ry = hv > 0.1 ? S.v.y / hv : 0; S.v.x -= vc * q * g->cx; S.v.z -= vc * q * g->cz; S.v.y = ry * jhypot(S.v.x, S.v.z); }
    if (pit != 0 && W < 0.1 && st == 0) { const double lie = mx(smooth(0.62, 0.8, S.n.y), smooth(0.95, 0.6, S.gut.up)) * smooth(1.8, 0.7, S.gut.up); slowBy(pit * lie * smooth(5, 2.5, sp3) * (1.8 + gs)); } // 坑底、窄沟底：板横担在两壁之间，慢下来就停住；贴在陡壁上时照样滑下来
  }
  /* ---- 转向和推力 ---- */
  S.lowT = S.sp < E.on ? or0(S.lowT) + dt : 0; // 陡壁上荡到最高点会有一瞬间很慢，那不是陷住
  if (W > 0.1 && help != 0) { // 按着往前却总在一小片地方打转：算困住了，一直领到离开为止
    TrapState& a = S.trap; if (!a.has) { a = TrapState{}; a.has = true; a.x = S.p.x; a.z = S.p.z; } a.t += dt;
    if (jhypot(S.p.x - a.x, S.p.z - a.z) > (a.on ? 22 : 9)) { a.on = false; a.x = S.p.x; a.z = S.p.z; a.t = 0; } else if (a.t > 4.5) a.on = true;
  } else S.trap = TrapState{};
  const bool trap = S.trap.has && S.trap.on;
  const bool fresh = S.time - S.riseT < sim.P.face.up; // 刚起身、下车、上板：先把板头转过来，不拿板尾出去
  S.escF = 0; const double vOff = trap ? G.vmax : g && W > 0.1 ? lerp(E.off, G.vmax, g->k) : g && st != 0 ? lerp(E.off, 4.5, g->k) : E.off; const bool on = i.brake < 0.2 && (W > 0.1 || st != 0 || hop || i.jump || g) && !S.rev.has && S.sp < (E0 || g || trap ? vOff : E.on) && (E0 || g || trap || S.lowT > 0.4 * smooth(12 * DEG, 25 * DEG, jacos(clampv(S.n.y, -1, 1))));
  EscState& e = S.esc;
  if (!on) { if (E0) { e.k -= dt / 0.25; e.w = mn(e.w, e.k); if (e.k <= 0) e = EscState{}; } S.slowT = mx(0, or0(S.slowT) - 2 * dt); return; }
  if (!E0) { e = EscState{}; e.has = true; }
  /* 该不该提示改成步行：按着往前却挪不动一秒半，或者困在沟里、出口太高太陡 */
  e.k = mn(1, e.k + dt / 0.12); S.slowT = S.sp < E.on && (W > 0.1 || i.jump) ? or0(S.slowT) + dt : mx(0, or0(S.slowT) - dt); if (S.slowT > 1.5 || (trap && (e.up > 3 || e.steep > 0.5 || S.trap.t > 7)) || (g && W > 0.1 && (S.gutT = or0(S.gutT) + dt) > 8)) S.hintT = 2; e.held = st != 0 ? e.held + dt : 0;
  const bool go = W > 0.1 || hop || i.jump; const FaceState* F = S.fc.w > 0 ? &S.fc : nullptr; /* 镜头定的方向，见 face.cpp */ e.tail = lost(S) && !fresh && S.dir < 0; const double D = go ? (e.tail ? -1 : 1) : S.dir; double hd = jatan2(S.t.x * D, -S.t.z * D); const bool own = !F && st != 0 && (g || e.held < 1.2); // own：方向归玩家
  if (F) { e.yaw = F->to; e.err = F->err; e.rate = F->rate; e.hasGo = false; e.go = 0; e.scan = 0; if (!go && std::fabs(F->err) > 25 * DEG && jhypot(S.n.x, S.n.z) < 0.04 && sp3 > 0.3) slowBy(3); }
  else if (go) { // 玩家按着方向就听他的；没按、或者按了很久还挪不动，才按地形来
    if ((e.scan -= dt) <= 0) {
      e.scan = 0.25; bool found = false;
      Cols cols{sim.cols, 0}; if (sim.close.has) for (int32_t j = 0; j < sim.close.n; j++) if (!bends(sim.P, sim.close.v[j])) sim.cols[cols.n++] = &sim.close.v[j]; // 沟里，或者挪不动有一会儿了：铺格子找路；平常只看几个方向，省事
      if (g || trap || S.slowT > 2) {
        WayState& w = S.way; double y = 0; bool hasY = w.has && S.time - w.t < 25 && !(S.slowT > 3.5 && S.time - w.t > 3.5) && follow(w, S.p.x, S.p.z, y);
        if (!hasY) { const bool keep = w.has && S.slowT < 3.5; const double kx = w.x, kz = w.z; if (route(sim, S.p.x, S.p.z, cols, keep, kx, kz, w)) { w.t = S.time; hasY = follow(w, S.p.x, S.p.z, y); } else w = WayState{}; }
        if (hasY) { found = true; e.yaw = y; e.up = w.up; e.steep = w.steep; } else e.up = 99;
      }
      if (!found) e.yaw = S.fc.keep && !lost(S) && st == 0 ? hd /* 方向玩家定过了，照着走 */ : exitYaw(T, S.p.x, S.p.z, st != 0 ? hd + st * 70 * DEG : hd, lerp(st != 0 ? E.heed : 0.4, st != 0 ? 0.08 : 0.4, smooth(0.8, 2.6, S.slowT)), cols);
    }
    if (!own && S.sp < 2.5 && tickOf(S) % 12 == 0) { e.hasGo = true; e.go = sidestep(sim, S.p, e.yaw); }
    if (S.sp >= 2.5) { e.hasGo = false; e.go = 0; } const double to = e.hasGo ? e.go : e.yaw;
    if (!own && S.sp < 1.2 && lost(S) && !fresh && std::fabs(wrapPi(to - hd)) > 100 * DEG && S.time - (S.flipT != 0 ? S.flipT : -9) > 1) { e.tail = !e.tail; S.dir = e.tail ? -1 : 1; S.flipT = S.time; hd = wrapPi(hd + kPi); } // 陷住了又差不多正好反着：不掉头，直接用另一头走。平常老老实实转过去
    e.err = own ? 0 : wrapPi(to - hd); e.rate = own ? st * E.turn : clampv(5 * e.err, -E.spin, E.spin);
  } else { e.err = 0; e.rate = st * E.turn; const double s = jhypot(S.n.x, S.n.z); if (st != 0 && S.wantT > 0.5 && e.held > 1.4) { e.rate *= lerp(1, 0.35, smooth(1.4, 2, e.held)); e.cap = 9; } /* 替他蹬着走：边走边拐，不在原地转圈 */ else if (s < 0.04) { e.cap = mn(e.cap, sp3 + 0.02); if (sp3 > e.cap) slowBy((sp3 - e.cap) / dt); } else e.cap = 9; /* 平地上原地拧板不该把人拧跑 */ e.jam = st == 0 || sp3 > 0.6 ? 0 : e.jam + (sp3 < 0.25 ? dt : 0); /* 按着方向还动不了，多半被挡住了 */ if (st != 0 && s > sim.P.face.slide && !g) { const double a = wrapPi(jatan2(S.n.x, -S.n.z) - hd); const double lim = e.jam > E.jam ? 100 * DEG : lerp(100 * DEG, clampv(jacos(mn(1, E.glide / s)), E.hold[0], E.hold[1]), smooth(0.35, 0.7, e.held)) /* 轻点一下不管 */, o = std::fabs(a) - lim; if (a * st < 0) e.rate = o > 0 ? -st * mn(3 * o, 0.4 * E.turn) : e.rate * smooth(0, -22 * DEG, o); } } // 只按方向：最多转到还溜得动的角度，再缓也不过 69°，人会斜着往下走，不会横在那里磨停，也不会倒着退下来；被挡住动不了的，放他多转一点脱身
  e.w = e.k * (g ? smooth(vOff + 1, vOff * 0.7, S.sp) * (trap ? 1 : g->k) : trap ? smooth(vOff + 1, vOff * 0.7, S.sp) : smooth(2.8, 1.5, S.sp)); e.w = mx(e.w, e.k * smooth(2.8, 1.5, S.sp));
  const double deep = smooth(0.03, 0.22, S.sn.has ? S.sn.depth : 0), f = go ? smooth(75 * DEG, 25 * DEG, std::fabs(e.err)) : 0;
  e.lift = mx(std::fabs(e.err) > 20 * DEG || st != 0 ? 0.85 : 0, 0.75 * deep * f) * (S.sp > E.on ? smooth(vOff + 0.6, E.on, S.sp) : 1);
  if (go && W > 0.1) { // 一窜一窜地往前拱：陷得深、面前是上坡时才给，走起来就收
    const double up = mx(0, S.t.y * D), need = E.push * (0.35 + 0.65 * deep) + sim.P.body.mass * sim.P.g * mn(up, E.climb) * 1.1, ph = std::fmod(S.slowT / 0.62, 1);
    S.escF = need * W * f * e.k * (0.55 + 0.9 * jsin(kPi * ph)) * (g || trap ? smooth(3.4, 2, S.sp) : smooth(E.off + 0.4, E.on * 0.6, S.sp));
  }
  if (trap && !own && hv > 0.3) { // 困住时：不往出口去的那部分速度收掉，别在碗里来回荡
    const double ux = jsin(e.yaw), uz = -jcos(e.yaw), a = S.v.x * ux + S.v.z * uz, q = mn(1, 1.6 * dt), k = S.v.y / hv; S.v.x -= (S.v.x - mx(0, a) * ux) * q; S.v.z -= (S.v.z - mx(0, a) * uz) * q; S.v.y = k * jhypot(S.v.x, S.v.z);
  }
  if (S.pushT > 0) S.escF += E.hop * f; // 空格：斜着往前蹬
}
} // namespace sbcore
