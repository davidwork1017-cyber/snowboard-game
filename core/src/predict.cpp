/* 往前看：沿当前去向取一条地形纵剖面，在上面算“从哪儿跳、飞多久、落在哪儿、落得住吗”。照网页版 predict.js。 */
#include "core.h"

namespace sbcore {
namespace {
/* 翻着跟头时，身子四面都要让开雪面。up：只是从平台边沿上掠过、随后又升到这么高的，不算 */
constexpr double kFlipGap = 0.1, kFlipUp = 0.3, kFlipFrom = 0.35, kFlipTo = 0.1;
/* 腿能吸收多大的法向落地速度（和 land() 里同一个算法，按腿伸直时的行程） */
double legCap(const Core& sim, double ny, double depth) { const AssistParams& A = sim.A; const Params& P = sim.P; const double room = 0.4 + mn(0.8, depth) * P.land.snowAbsorb * A.tol; return std::sqrt(2 * (A.leg - ny) * P.g * 0.86 * room); }
bool badSnow(const Surface& s) { return s.kind == SurfKind::Rock || s.kind == SurfKind::Wood; }

struct HeightAt { // 在剖面上按路程取高，hp 记住上次的位置
  const Profile& B; int32_t hp = 0;
  double operator()(double s) {
    const double* a = B.s; if (s <= 0) return B.h[0] + s * (B.h[2] - B.h[0]) / a[2]; if (hp > B.n - 2) hp = B.n - 2;
    while (hp > 0 && a[hp] > s) hp--; while (hp < B.n - 2 && a[hp + 1] < s) hp++;
    return B.h[hp] + (B.h[hp + 1] - B.h[hp]) * mn(1, (s - a[hp]) / (a[hp + 1] - a[hp]));
  }
};
} // namespace

/* 蹬满时垂直雪面的离地速度 */
double popSpeed(const Params& P, double sp, double k) { const auto& J = P.push; return J.speed * (1 + J.fast * smooth(4, 13, sp)) * k; }

Profile& profile(Core& sim, const State& S, double look, double bend) {
  const World& T = sim.T; const double g = sim.P.g; Profile& B = sim.prof; const double l = jhypot(S.v.x, S.v.z); if (l < 0.8) { B.n = 0; return B; }
  double dx = S.v.x / l, dz = S.v.z / l, x = S.p.x, z = S.p.z, s = 0, t = 0; const double v0 = jhypot(l, S.v.y); B.x = x; B.z = z; B.dx = dx; B.dz = dz;
  double k = bend * clampv(or0(S.aP) / mx(l * l, 9), -0.12, 0.12); // 正在拐的弯：松手后约 0.35 s 里摆直
  B.s[0] = 0; B.h[0] = T.height(x, z); B.v[0] = v0; B.t[0] = 0; B.px[0] = x; B.pz[0] = z; B.g[0] = 0; double y = B.h[0], vy = S.v.y, m1 = S.v.y / l; const double mu = 0.045 * g;
  double E = v0 * v0 / 2 + g * B.h[0]; const double da = l * look / kProfA, db = mx(v0, 5) * 2.3 / kProfB;
  for (int32_t i = 1; i < kProf; i++) {
    const double d = i <= kProfA - 1 ? da : db; if (k != 0 && i < kProfA) { const double a = k * d, c = jcos(a), q = jsin(a), nx = dx * c - dz * q; dz = dz * c + dx * q; dx = nx; k *= jexp(-d / (l * 0.3)); }
    x += dx * d; z += dz * d; s += d; const double h = T.height(x, z), v1 = B.v[i - 1]; E -= d * (mu + 0.0042 * v1 * v1); double v = std::sqrt(mx(1, 2 * (E - g * h))); { const double m = (h - B.h[i - 1]) / d, dm = m - m1; if (dm > 0) { const double w = v * v * (1 - jcos(jatan(dm))) * 0.6; E -= w; v = std::sqrt(mx(1, v * v - 2 * w)); } m1 = m; } // 冲进凹处会顿掉一点速度
    const double dh = h - B.h[i - 1], dt = jhypot(d, dh) / mx(0.8, (v + v1) / 2); { const double y1 = y + vy * dt - g * dt * dt / 2; if (y1 > h) { y = y1; vy -= g * dt; } else { y = h; vy = dh / dt; } B.g[i] = y - h; } /* 不蹬的话，板会离开雪面多高 */ t += dt; B.s[i] = s; B.h[i] = h; B.v[i] = v; B.t[i] = t; B.px[i] = x; B.pz[i] = z;
  }
  B.d0x = S.v.x / l; B.d0z = S.v.z / l; B.pvT = -1; B.n = kProf; B.dx = dx; B.dz = dz; return B;
}

/* 从第 i 个点、以垂直雪面 vp 的速度离地，飞多久、落在剖面哪里。返回写进 out */
void flight(const LineView& B, int32_t i, double vp, double g, Flight& out) {
  const double *s = B.s, *h = B.h, *v = B.v; int32_t j0 = i; while (j0 > 0 && s[i] - s[j0] < 0.6) j0--; const double m = i > j0 ? (h[i] - h[j0]) / (s[i] - s[j0]) : (h[1] - h[0]) / orOne(s[1]), c = 1 / std::sqrt(1 + m * m), vh = v[i] * c - vp * m * c, vy = v[i] * m * c + vp * c;
  out.m = m; out.vh = vh; out.vy = vy; out.i = i; if (vh < 0.6) { out.t = 0; return; }
  double gap0 = 0, t0 = 0, top = 0, tt = 0; int32_t jt = -1;
  for (int32_t j = i + 1; j < B.n; j++) { // 腿能收，板擦着起伏过去不算落地：低到比雪面还矮 0.25 m 才算，落地时刻取最后一次碰到雪面的时候
    const double t = (s[j] - s[i]) / vh, y = h[i] + vy * t - g * t * t / 2, gap = y - h[j]; if (gap > top) top = gap;
    if (gap > 0) jt = -1; else if (jt < 0) { jt = j; tt = t0 + (t - t0) * (gap0 > 0 ? gap0 / (gap0 - gap) : 0); }
    if (gap < -0.25 || (gap <= 0 && j == B.n - 1)) { j = jt; int32_t k = j, q = j; while (k < B.n - 1 && s[k] - s[j] < 0.7) k++; while (q > i && s[j] - s[q] < 0.7) q--; const double ml = (h[k] - h[q]) / mx(0.05, s[k] - s[q]), vyl = vy - g * tt; out.t = tt; out.top = top; out.j = j; out.sl = s[i] + vh * tt; out.ml = ml; out.vn = mx(0, (ml * vh - vyl) / std::sqrt(1 + ml * ml)); return; }
    gap0 = mx(0, gap); t0 = t;
  }
  out.t = 2.4; out.top = top; out.j = B.n - 1; out.sl = s[B.n - 1]; out.ml = -1; out.vn = 99; // 剖面之外才落地：不知道落在哪，当作不能跳
}

/* 已经在空中（或正要离地）时算落点：重心走抛物线，腿伸直时板够得着雪就是落地；中途擦过起伏时腿会收起来，不算 */
Landing landSpotOf(const World& T, double g, const Vec3& v, const Vec3& c) {
  double tf = -1; bool skim = true; const double hi = 0.97; double lo = mn(0.66, c.y - T.height(c.x, c.z) - 0.12), t = 0, tc = -1, g0 = 1, t0 = 0;
  for (int32_t i = 0; i < 70; i++) { t += 0.045; const double x = c.x + v.x * t, z = c.z + v.z * t, y = c.y + v.y * t - g * t * t / 2 - T.height(x, z), gap = y - hi; if (t > kFlipFrom) { if (gap < kFlipGap && tf < 0) tf = t; if (gap < 0) skim = false; else if (skim && gap > kFlipUp) tf = -1; } if (gap > 0) tc = -1; else if (tc < 0) tc = t0 + (t - t0) * (g0 > 0 ? g0 / (g0 - gap) : 0); if (y < lo) break; if (y > 0.72) lo = 0.66; g0 = mx(0, gap); t0 = t; }
  if (tc < 0) tc = t; t = tc; const double x = c.x + v.x * t, z = c.z + v.z * t, l = orOne(jhypot(v.x, v.z)); const GroundN gd = groundNormal(T, x, z, v.x / l, v.z / l, 0.8);
  Landing o; o.has = true; o.t = t; o.hasTf = true; o.tf = tf < 0 || tf > t - kFlipTo ? t : tf; o.x = x; o.y = gd.h; o.z = z; o.n = gd.n; return o;
}
Landing landSpot(Core& sim, const Vec3& v, const Vec3& c) { return landSpotOf(sim.T, sim.P.g, v, c); }
/* 已经在飞：照现在的轨迹落下去，站得住吗。返回 0–1 的余量，0 = 不行 */
double landSafe(Core& sim, const State& S, const Landing& q, double left, double slack) {
  const World& T = sim.T; Surface sf; T.surface(q.x, q.z, sf); if (badSnow(sf)) return 0; const Vec3 n = q.n, v = S.v; const double l = orOne(jhypot(v.x, v.z)), dx = v.x / l, dz = v.z / l;
  if (n.y < 0.62 || std::fabs((n.x * -dz + n.z * dx) / n.y) > 0.75) return 0; const double vn = -(v.x * n.x + (v.y - sim.P.g * left) * n.y + v.z * n.z), load = mx(0, vn) / legCap(sim, n.y, or0(sf.depth)); if (load > slack) return 0;
  { const double h0 = T.height(q.x, q.z), e = 0.8 * l * 0.3 + 1, a = (T.height(q.x + dx * e, q.z + dz * e) - h0) / e, b = -(n.x * dx + n.z * dz) / n.y; if (a - b > 0.55) return 0; } // 落地前面就是陡坎
  const double e = l * left + mn(16, 1.1 * l); const int32_t cnt = sim.query(S.p.x + dx * e / 2, S.p.z + dz * e / 2, e / 2 + 2);
  for (int32_t i = 0; i < cnt; i++) { const Collider& o = sim.buf[i]; const double u = (o.x - S.p.x) * dx + (o.z - S.p.z) * dz, w = std::fabs((o.x - S.p.x) * dz - (o.z - S.p.z) * dx) - o.r; if (u < -0.5 || u > e || w > 0.75 || bends(sim.P, o)) continue; const double t = mn(left, u / l); if (u > l * left || S.p.y + v.y * t - sim.P.g * t * t / 2 < o.top + 0.4) return 0; }
  return clampv(1 - load, 0.05, 1);
}

/* 蹬伸预演：在剖面上把“现在 → 下蹲 → 蹬伸 → 离地”走一遍，用的是和贴雪滑行同一套腿部受力（只留沿路和竖直两个方向）。
   tc = 几秒后开始蹲，tp = 几秒后开始蹬，k = 蹬几成 */
void preview(Core& sim, const State& S, const Profile& B, double tc, double tp, double k, Flight& out) {
  constexpr double DT = 1.0 / 100; const Params& P = sim.P; const auto& b = P.body; const auto& J = P.push; const double g = P.g, dx = B.d0x, dz = B.d0z; const AssistParams& A = sim.A; HeightAt hAt{B}; out.t = 0; out.i = -1; out.tp = tp;
  double c = (S.c.x - S.p.x) * dx + (S.c.z - S.p.z) * dz, y = S.c.y, u = S.v.x * dx + S.v.z * dz, w = S.v.y, h = S.h, leg = S.leg0, hT = S.hasHT ? S.hT : h, hV = or0(S.hV); const double m0 = -(S.n.x * dx + S.n.z * dz) / S.n.y, l0 = std::sqrt(1 + m0 * m0); double nx = -m0 / l0, ny = 1 / l0, free = S.free; bool end = false; double hv = or0(S.hv), pen = or0(S.pen), p = c - nx * h; const double p1 = pen / jpow(mx(0.3, S.aN / (g * ny)), 0.8), pm = S.sn.has ? S.sn.depth : 0; /* 松雪：蹬得越重陷得越深，吃掉一截腿的行程 */ const double charged = S.charge;
  const double vd0 = J.speed * (1 + J.fast * smooth(4, 13, S.sp)), ks0 = sq(2 * kPi * b.legFreq), stand = S.mv.has ? b.legCrouch : b.legStand;
  const double LM = b.legMax * jcos(or0(S.zeta)); // 松雪里人往后仰，腿能蹬的行程短一截
  const double mu0 = clampv((truthy(S.dragA) ? S.dragA : 0.45) / (g * ny), 0.03, 0.14); // 用这一刻真实的雪面阻力
  double t = 0; for (; t < tp + 0.55; t += DT) {
    const double h0 = hAt(p), sb = (h0 - hAt(p - 0.55)) / 0.55, sf = (hAt(p + 0.55) - h0) / 0.55, m = (sb + sf) / 2 + mx(0, sb - sf - 0.16) / 2, l = 1 / std::sqrt(1 + m * m); const bool push = t >= tp; const double q = 1 - jexp(-DT / (free > 0 || push ? 0.2 : 0.028));
    nx += (-m * l - nx) * q; ny += (l - ny) * q; { const double e = 1 / jhypot(nx, ny); nx *= e; ny *= e; }
    const double gn = g * ny, vn = u * nx + w * ny; h = (c - p) * nx + (y - h0 - 0.7 * mx(0, (sf - sb) * 0.275 - 0.01)) * ny + pen; const double tgt = t >= tc ? b.legCrouch : stand; leg += clampv(tgt - leg, -2.2 * DT, 1.7 * DT);
    const double hV0 = hV; hV = clampv(hV0 + clampv(90 * (leg - hT) - 17 * hV0, -0.42 * gn, 5.5) * DT, -2.2, 0.9); hT += hV * DT; double a;
    if (push) {
      const double kk = mn(k, mx(1, k) * (0.3 + 0.7 * mn(1, charged + (tp - tc) / 0.34))), vd = vd0 * kk, room = LM - h; if (vn >= vd || room < 0.015 * LM || t > tp + 0.5) { w -= g * DT / 2; end = true; break; } // 最后那一小下弹起在滑行里会被同一步后面的速度合成盖掉，这里照实不算
      a = gn + mx(J.accel * (0.5 + 0.5 * kk), vd * vd / (2 * mx(0.05, room))) + mx(0, -vn) * J.arrest;
    } else { const double cs = 2 * b.legDamp * std::sqrt(ks0), Dm = cs + ks0 * DT; a = (gn + (hV - hV0) / DT + ks0 * (hT - h) + cs * hV - Dm * vn + Dm * DT * gn) / (1 + Dm * DT); const double e = mx(b.soft * g, gn + 1.15 * sq(mn(0, vn)) / (2 * mx(0.04, h - b.legMin))); if (a > e) a = lerp(a, e + b.give * (a - e), A.soak * smooth(b.legMin, b.legMin + 0.05, h)); }
    a = clampv(a, 0, A.leg * g); if (h > LM + 0.03) a = 0; if (p1 > 0.005) pen += (mn(p1 * jpow(a / gn, 0.8), pm) - pen) * (1 - jexp(-DT / 0.025)); free = a <= 0.02 * g ? free + DT : 0;
    const double v = orOne(jhypot(u, w)), f = (mu0 * a + 0.0042 * v * v) / v; u += (nx * a - u * f) * DT; w += (ny * a - g - w * f) * DT; c += u * DT; y += w * DT;
    { const double e = clampv(hv + b.legExtAcc * DT, 0, b.legExt) * DT, hs = h - pen, cap = mn(mx(LM + 0.04, hs), hs + e), o = h; double r = hs; for (int32_t i = 0; i < 2; i++) { r += (y - ny * r - hAt(c - nx * r)) * ny; r = clampv(r, -2, cap); } h = r + pen; hv = mx(0, (h - o) / DT); p = c - nx * h; }
    if (h < b.legMin) { const double vv = u * nx + w * ny; if (vv < 0) { u -= nx * vv; w -= ny * vv; } const double e = b.legMin - h; c += nx * e; y += ny * e; h = b.legMin; }
    if ((free > 0.05 && h > LM * 0.97) || free > 0.16) { end = push; break; } // 没蹬完就离地了
  }
  if (!end || u < 1) return; // 还没到蹬的时候就先飞起来了
  int32_t i = hAt.hp; while (i > 0 && B.s[i] > p) i--; while (i < B.n - 2 && B.s[i + 1] < p) i++; if (u < 0.6) return;
  double tf = -1, tt = 0, g0 = 1, t0 = 0, top = 0, lo = mn(-0.31, y - hAt(c) - 1.09); bool skim = true; int32_t jt = -1;
  for (int32_t j = i + 1; j < B.n; j++) {
    const double s = (B.s[j] - c) / u; if (s <= 0) continue; const double e = y + w * s - g * s * s / 2 - B.h[j] - 0.97; if (e > top) top = e; if (s > kFlipFrom) { if (e < kFlipGap && tf < 0) tf = s; if (e < 0) skim = false; else if (skim && e > kFlipUp) tf = -1; } if (e > 0) jt = -1; else if (jt < 0) { jt = j; tt = t0 + (s - t0) * (g0 > 0 ? g0 / (g0 - e) : 0); }
    if (e > -0.25) lo = -mn(0.31, 0.1 + 0.6 * s); /* 腿收起来要时间，刚离地时让不开多少 */
    if (e < lo && jt >= 0) { int32_t a = jt, z = jt; while (a < B.n - 1 && B.s[a] - B.s[jt] < 0.7) a++; while (z > i && B.s[jt] - B.s[z] < 0.7) z--; const double ml = (B.h[a] - B.h[z]) / mx(0.05, B.s[a] - B.s[z]); out.i = i; out.t = tt; out.hasTf = true; out.tf = tf < 0 || tf > tt - kFlipTo ? tt : tf; out.top = top; out.j = jt; out.sl = c + u * tt; out.ml = ml; out.m = -nx / ny; out.vh = u; out.vy = w; out.vn = mx(0, (ml * u - w + g * tt) / std::sqrt(1 + ml * ml)); out.tau = t; out.x = B.px[i]; out.z = B.pz[i]; return; }
    g0 = mx(0, e); t0 = s;
  }
}
/* 在 [t0, t1] 秒里挑开始蹬的时刻：飞得久，而且早一点晚一点蹬也差不多久。crouch = 蹬之前蹲多久，负数表示已经在蹲 */
Flight& bestPush(Core& sim, const State& S, const Profile& B, double k, double t0, double t1, Flight& out, double crouch, double step) {
  Flight* TR = sim.TR; SB_PEAK("predict.takeoffs", 1 + mx(0, jround((t1 - t0) / step)), 48); const int32_t n = static_cast<int32_t>(mn(48, 1 + mx(0, jround((t1 - t0) / step)))); int32_t bi = -1; double bv = 0; out.i = -1; out.t = 0;
  for (int32_t i = 0; i < n; i++) { const double tp = t0 + i * step; preview(sim, S, B, crouch < 0 ? 0 : mx(0, tp - crouch), tp, k, TR[i]); }
  for (int32_t i = 0; i < n; i++) { const Flight& T = TR[i]; if (!(T.t > 0)) continue; const double a = i ? TR[i - 1].t : T.t, b = i < n - 1 ? TR[i + 1].t : T.t, v = 0.45 * T.t + 0.55 * mn(T.t, a, b) - 0.03 * T.tp; if (v > bv) { bv = v; bi = i; } }
  if (bi < 0) return out; out = TR[bi]; out.edge = bi == n - 1; out.hasWorst = true; out.worst = mn(TR[bi > 0 ? bi - 1 : 0].t, TR[bi < n - 1 ? bi + 1 : n - 1].t, out.t); return out;
}

/* 落点能不能用：不是岩石、没有树石挡着、横坡不太斜、腿扛得住。返回 0–1 的余量，0 = 不行 */
double landing(Core& sim, const Profile& B, const Flight& f, double slack, const Collider* skip) {
  const World& T = sim.T; const double l = f.sl, hv = orOne(jhypot(B.dx, B.dz)), dx = B.dx / hv, dz = B.dz / hv; const int32_t i = f.i; if (i < 0 || f.j >= B.n - 2) return 0; const double x0 = B.px[i], z0 = B.pz[i], d = l - B.s[i], x = x0 + dx * d, z = z0 + dz * d;
  Surface sf; T.surface(x, z, sf); if (badSnow(sf)) return 0; const double depth = or0(sf.depth);
  const double hl = T.height(x + dz * 1.2, z - dx * 1.2), hr = T.height(x - dz * 1.2, z + dx * 1.2), hf = T.height(x + dx * 1.2, z + dz * 1.2), hb = T.height(x - dx * 1.2, z - dz * 1.2), q = (hr - hl) / 2.4, m = (hf - hb) / 2.4, ny = 1 / std::sqrt(1 + q * q + m * m);
  if (std::fabs(q) > 0.75 || ny < 0.62 || std::fabs(m - f.ml) > 0.45) return 0; const double vn = mx(f.vn, (m * f.vh - (f.vy - sim.P.g * f.t)) * ny), load = vn / legCap(sim, ny, depth); if (load > slack) return 0;
  /* 落地后还要滑出去 8 米：别正对着树、墙 */
  const double h0 = T.height(x, z), h1 = T.height(x + dx * 7, z + dz * 7); if ((h1 - h0) / 7 > 0.55) return 0;
  const double e = d + mn(16, 1.1 * f.vh), cx = x0 + dx * e / 2, cz = z0 + dz * e / 2; const int32_t cnt = sim.query(cx, cz, e / 2 + 2);
  for (int32_t j = 0; j < cnt; j++) { const Collider& o = sim.buf[j]; const double u = (o.x - x0) * dx + (o.z - z0) * dz, w = std::fabs((o.x - x0) * dz - (o.z - z0) * dx) - o.r; if (u < -0.5 || u > e || w > 0.75 || (skip && o.x == skip->x && o.z == skip->z && o.r == skip->r) || bends(sim.P, o)) continue; const double t = mn(f.t, u / f.vh), y = B.h[i] + f.vy * t - sim.P.g * t * t / 2; if (u > d || y < o.top + 0.4) return 0; }
  return clampv(1 - load, 0.05, 1);
}
/* 正前方 sec 秒内、左右各 half 米有没有树石 */
bool clearAhead(Core& sim, const State& S, double sec, double half) {
  const double l = jhypot(S.v.x, S.v.z); if (l < 0.5) return true; const double dx = S.v.x / l, dz = S.v.z / l, d = mx(4, l * sec); const int32_t cnt = sim.query(S.p.x + dx * d / 2, S.p.z + dz * d / 2, d / 2 + half + 1);
  for (int32_t i = 0; i < cnt; i++) { const Collider& o = sim.buf[i]; const double u = (o.x - S.p.x) * dx + (o.z - S.p.z) * dz, w = std::fabs((o.x - S.p.x) * dz - (o.z - S.p.z) * dx) - o.r; if (u > 0 && u < d && w < half && !bends(sim.P, o)) return false; } return true;
}
/* 从 (x, z) 出发朝 (dx, dz) 走 d 米，每米往右拐 K 弧度，左右各 half 米内碰得到树石吗 */
bool pathClear(Core& sim, double x, double z, double dx, double dz, double d, double K, double half) {
  const double R = std::fabs(K) > 1e-3 ? 1 / K : 0, a = R != 0 ? mn(std::fabs(d / R), 1.5) : 0, L = R != 0 ? a * std::fabs(R) : d, e = R != 0 ? sgn(R) * (1 - jcos(a / 2)) * std::fabs(R) : 0, u0 = R != 0 ? jsin(a / 2) * std::fabs(R) : d / 2; // 圆弧的中点
  const int32_t cnt = sim.query(x + dx * u0 - dz * e, z + dz * u0 + dx * e, L / 2 + half + 1);
  for (int32_t i = 0; i < cnt; i++) {
    const Collider& o = sim.buf[i]; const double ox = o.x - x, oz = o.z - z, u = ox * dx + oz * dz, y = -ox * dz + oz * dx; double s = u, w = std::fabs(y); if (R != 0) { const double v = (R - y) * sgn(R); w = std::fabs(jhypot(u, v) - std::fabs(R)); s = jatan2(u, v) * std::fabs(R); }
    if (s > 0 && s < L && w - o.r < half && !bends(sim.P, o)) return false; } return true;
}
/* 剖面在 sec 秒内有多颠：相邻坡度的最大变化 */
double rough(const Profile& B, double sec) { double r = 0, m0 = 0; bool has = false; for (int32_t i = 4; i < B.n && B.t[i] < sec; i += 4) { const double m = (B.h[i] - B.h[i - 4]) / mx(0.05, B.s[i] - B.s[i - 4]); if (has) r = mx(r, std::fabs(m - m0)); m0 = m; has = true; } return r; }
/* 这一跳还能飞多久，照落地的规矩算：板在雪面以下、又在往下走，才算落地。松雪里板是从雪里面往上冒的，predictLanding 从雪面以下起算会短一截。板冒出雪面不到 over 的是 0 */
double hopTime(const Core& sim, const State& S) {
  const World& T = sim.T; const double g = sim.P.g; const Vec3 p = S.p, v = S.v; const double l = orOne(jhypot(v.x, v.z)), d = 0.02; double h = T.height(p.x, p.z), y = p.y, top = y - h;
  for (int32_t i = 1; i <= 60; i++) {
    const double t = i * d, y1 = p.y + v.y * t - g * t * t / 2, h1 = T.height(p.x + v.x * t, p.z + v.z * t), m = (h1 - h) / d, a = y - h, b = y1 - h1;
    if (b <= 0 && ((y1 - y) / d - m) / std::sqrt(1 + (m / l) * (m / l)) < -0.25) return top < sim.P.combo.over ? 0 : a > 0 ? t - d + d * a / (a - b) : t;
    if (b > top) top = b; y = y1; h = h1;
  }
  return 60 * d;
}

} // namespace sbcore
