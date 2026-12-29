/* 摔倒和起身。人和板当作一个刚体：重心、转动惯量，外加头、胸、胯和板头板尾几个会碰雪的点。照网页版 crash.js。 */
#include "core.h"

namespace sbcore {
namespace {
/* 碰雪的点：u 沿“板 → 重心”这根轴，x 朝脚尖、z 沿板身。cap 是手臂、膝盖最多扛几倍体重，0 表示不限 */
struct BodyPt { double u, x, z, r, cap; };
constexpr BodyPt kBody[8] = {{0.66, 0, 0, 0.13, 0}, {0.42, 0, 0.23, 0.13, 0}, {0.42, 0, -0.23, 0.13, 0}, {-0.04, 0, 0.16, 0.15, 0}, {-0.04, 0, -0.16, 0.15, 0}, {0.3, 0.14, 0.58, 0.06, 1}, {0.3, 0.14, -0.58, 0.06, 1}, {-0.34, 0.24, 0, 0.08, 1.6}};
constexpr double kBoard[4][2] = {{0, -0.7}, {0, 0.7}, {0.126, 0}, {-0.126, 0}};
struct IneC { double a, b, c; };
IneC inertia(const Params& P) { const auto& b = P.body; return {lerp(b.Iflip[1], b.Iflip[0], 0.4), lerp(b.Ispin[1], b.Ispin[0], 0.3), lerp(b.Iflip[1], b.Iflip[0], 0.4)}; }
Vec3 spinBy(const IneC& I, const Quat& q, const Vec3& L) { const Vec3 l = qrot(qconj(q), L); return qrot(q, V(l.x / I.a, l.y / I.b, l.z / I.c)); } // 世界系里 I⁻¹·L

Quat lieQuat(const State& S, const Vec3& n) { // 侧躺：板底朝下坡，板身横在坡上
  Vec3 d = tangent(V(0, -1, 0), n, V(0, 0, -1)); const Vec3 f0 = qrot(S.q, V(0, 0, -1)); if (n.y > 0.998) d = tangent(V(S.crash.dir.x, 0, S.crash.dir.z), n, V(0, 0, -1));
  Vec3 f = norm(cross(n, d)); if (dot(f, f0) < 0) f = mul(f, -1); const Vec3 up = norm(add(mul(d, -0.94), mul(n, 0.34))), r = norm(cross(f, up)); return qbasis(r, up, mul(f, -1));
}

void startGetup(Core& sim, State& S, const Vec3& n, double D) {
  const Vec3 f = qrot(S.q, V(0, 0, -1)), d = tangent(V(0, -1, 0), n, V(0, 0, -1)); Vec3 t = norm(cross(n, d)); if (n.y > 0.999) t = tangent(f, n); if (dot(t, f) < 0) t = mul(t, -1);
  // 还在往下滑：板转到滑行方向上站起来，速度接着用
  const Vec3 vt = mad(S.v, n, -dot(S.v, n)); const double v0 = len(vt); const bool go = v0 > 1.2 && sim.A.rise.v > 1; const auto& K = sim.P.face;
  /* 板头永远朝着要滑出去的那边，趁人还躺着就转过去。正往坡上冲、站起来就快停了的，和停着的一样：横在坡上，板头略朝下 */
  double ve = 0, end = 0, mvx = 0, mvz = 0; if (go) { const World& T = sim.T; const double l = jhypot(vt.x, vt.z), ux = vt.x / l, uz = vt.z / l; ve = l; for (int32_t q = 0; q < 12 && ve > 0; q++) { const double a = S.p.x + mvx, b = S.p.z + mvz, s = end = (T.height(a + ux * 0.6, b + uz * 0.6) - T.height(a - ux * 0.6, b - uz * 0.6)) / 1.2; ve = mn(9, ve + sim.P.g * (-s / std::sqrt(1 + s * s) - 0.28) * D / 12); mvx += ux * ve * D / 12; mvz += uz * ve * D / 12; } }
  // 站起来的位置避开障碍
  const bool net = sim.nets(S); const double ax = net && S.net.has ? S.net.x : S.p.x, az = net && S.net.has ? S.net.z : S.p.z; const auto bad = [&](double x, double z) { const int32_t c = sim.around(x, z, 0.75); if (!net) return c > 0; for (int32_t j = 0; j < c; j++) if (sim.buf[j].kind != ColliderKind::Net) return true; return !netClear(sim, ax, az, x, z, S.p.y); }; // 在网里的，站回来的那一面
  double x = ax, z = az; for (int32_t r = 0; r < 24 && bad(x, z); r++) { const double a = r * 2.4, d2 = 0.35 * std::sqrt(r + 1.0) * 1.6; x = ax + jcos(a) * d2; z = az + jsin(a) * d2; }
  if (ve > (end > 0.03 ? K.nose[1] : 0.3)) t = mul(vt, 1 / v0); else { const double y = noseDown(sim, x + mvx, z + mvz, go ? jatan2(vt.x, -vt.z) : jatan2(t.x, -t.z), true); t = tangent(V(jsin(y), 0, -jcos(y)), n); }
  UpState u; u.has = true; u.q0 = S.q; u.p0 = S.p; u.c0 = S.c; u.x = x; u.z = z; u.t = t; u.span = D; u.vx = go ? vt.x : 0; u.vz = go ? vt.z : 0; u.go = go; S.up = u; setMode(S, Mode::Getup); S.modeT = 0; S.v = go ? vt : V(); S.sp = go ? v0 : 0; sim.emit(EventKind::Getup, {static_cast<double>(S.crash.kind)});
}
} // namespace

/* 卡刃、扎头、落地、外面叫的摔倒都不算，写实档也不算 */
bool struck(const Core& sim, const State& S) { const CrashState& k = S.crash; return k.has && sim.hitFall && sim.A.rise.v > 1 && (k.J.x != 0 || k.J.z != 0) && k.dv.x == 0 && k.dv.z == 0; }

void startCrash(Core& sim, State& S, Cause kind, double impulse, Vec3 v, Cause why, const Hit* hit) {
  const Params& P = sim.P; const double m = P.body.mass, sp = len(v); const bool air = is(S, Mode::Air); const Vec3 dir = sp > 0.2 ? mul(v, 1 / sp) : V(S.t.x, 0, S.t.z);
  /* 姿态、重心、转速都从上一刻接过来 */
  const Quat q = air ? airBoardQuat(S) : boardQuat(S); const Vec3 c = air ? S.c : comOf(S), p = air ? S.p : boardPos(sim, S);
  Vec3 om = air ? S.om : mad(mul(S.n, -S.w), S.t, or0(S.phiV)); const double ol = len(om), O = P.crash.maxSpin; if (ol > O) om = mul(om, O / ol);
  /* 绊倒那一下的冲量，摊在 trip 秒里施加：卡刃和扎头是雪拽住板，撞击是障碍顶在身上 */
  const Vec3 up = norm(sub(c, p), S.n); Vec3 J = V(), arm = sub(p, c);
  if (kind == Cause::Catch || kind == Cause::Nosedive) { const Vec3 h = tangent(dir, S.n, dir); J = mul(h, -m * mn(P.crash.trip * sp, 1.7)); }
  else if (hit) { J = hit->J; arm = add(mul(up, hit->up), hit->side); }
  CrashState k; k.has = true; k.kind = code(kind); k.why = code(why == Cause::None ? kind : why); k.impulse = impulse; k.dir = dir; k.speed = sp; k.side = orOne(sgn(S.phi)); k.J = J; k.tw = cross(arm, J); k.dv = hit ? V() : J; S.crash = k;
  setMode(S, Mode::Crash); S.modeT = 0; S.q = q; S.c = c; S.p = p; S.om = om; S.v = v; S.legB = qrot(qconj(q), sub(c, p)); S.air = AirState{}; S.w = 0; S.th = 0; S.dive = 0; S.hand = 0; S.launch = false; S.pushT = 0; S.held = false; S.charge = 0; S.bottom = 0; S.free = 0; S.bal = 0.5;
}

void crashStep(Core& sim, State& S, const Input& i, double dt) {
  const Params& P = sim.P; const World& T = sim.T; const auto& C = P.crash; const auto& R = sim.A.rise; CrashState& k = S.crash; const double m = P.body.mass, g = P.g; const IneC I = inertia(P); const bool hf = struck(sim, S); k.t += dt;
  const GroundN gd = groundNormal(T, S.c.x, S.c.z, 0, -1, 0.5, 0.5); const Vec3 n = gd.n; const double hp = P.step; Vec3 v = V(S.v.x, S.v.y - g * dt, S.v.z), om = S.om;
  if (k.t <= C.tripT + hp) { v = mad(v, k.dv, dt / C.tripT / m); om = add(om, mul(spinBy(I, S.q, k.tw), dt / C.tripT)); }
  /* 接触：逐点施加冲量。摩擦随手脚刨雪逐渐变大，再陡的坡也会停住 */
  const SnowState sn = sim.landSnow(S); const double slope = std::sqrt(1 - n.y * n.y) / n.y, soft = mn(0.5, sn.depth), hard = smooth(8, 10.4, jlog10(sn.H)) * (1 - smooth(0.02, 0.15, soft)) /* 0 压雪 1 冰 */, mu = lerp(C.mu, C.muIce, hard) + soft * 0.9 + C.muGrow * R.dig * (hf ? C.hit.dig : 1) * k.t + (k.t > 2.5 ? slope * 0.75 : 0); const Vec3 u = qrot(S.q, norm(S.legB, V(0, 1, 0))), bx = tangent(qrot(S.q, V(1, 0, 0)), u), bz = cross(bx, u); const double rest = lerp(C.bounce, 0, smooth(0.02, 0.2, soft));
  const auto gap = [&](const Vec3& q) { return (q.y - T.height(q.x, q.z)) * n.y; }; const double vIn = -dot(v, n); bool hit = false; double low = 0, pen = 0, legMax = 0;
  const auto push = [&](const Vec3& r, double e, double fr, double cap, const Vec3* edge) -> double { // r 是接触点相对重心
    const Vec3 vp = add(v, cross(om, r)); const double vn = dot(vp, n); if (vn >= 0) return 0; const Vec3 rn = cross(r, n); const double K = 1 / m + dot(rn, spinBy(I, S.q, rn)), j = mn(-(1 + (vn < -1.5 ? e : 0)) * vn / K, cap);
    const Vec3 vt = mad(vp, n, -vn); const double vl = len(vt); Vec3 Jv = mul(n, j); if (vl > 0.02) { if (edge) { const double a = std::fabs(dot(vt, *edge)) / vl; fr *= lerp(1, 0.25, a); } /* 板顺着滑没什么阻力，横过来刃会啃住雪 */ const Vec3 d = mul(vt, -1 / vl), rd = cross(r, d); const double Kd = 1 / m + dot(rd, spinBy(I, S.q, rd)); Jv = mad(Jv, d, mn(fr * j, vl / Kd)); }
    v = mad(v, Jv, 1 / m); om = add(om, spinBy(I, S.q, cross(r, Jv))); return j;
  };
  const Vec3 bzv = qrot(S.q, V(0, 0, 1)); k.on = 0; const bool byLand = k.kind == code(Cause::Land);
  const double legF = (byLand ? 0.5 : 1) * C.legF * m * g * dt * smooth(0.36, 0.55, len(S.legB)) + 0.4 * m * g * dt; // 腿越屈越没劲，压到底就只剩关节那点力
  for (int32_t it = 0; it < 2; it++) {
    for (const BodyPt& b : kBody) { const Vec3 r = add(mul(u, b.u), add(mul(bx, b.x), mul(bz, b.z))); const double d = gap(add(S.c, r)) - b.r + soft * 0.25; if (d < 0.01) { hit = true; push(mad(r, n, -b.r * 0.8), rest, mu, b.cap != 0 ? b.cap * m * g * dt * 1.5 : kInf, nullptr); if (it == 0 && b.cap == 0) low = mx(low, -d); } }
    for (const auto& b : kBoard) { const Vec3 r = sub(qrot(S.q, V(b[0], 0, b[1])), qrot(S.q, S.legB)); const double d = gap(add(S.c, r)) + soft * 0.3; if (d < 0.005) { legMax += push(r, 0, lerp(C.edge, C.edgeIce, hard) + soft, legF / 2, &bzv); if (it == 0) pen = mx(pen, -d); } }
  }
  if (hit && vIn > 1.5 && k.bounce < 6 && k.t - k.lastB > 0.12) { k.bounce++; k.lastB = k.t; sim.emit(EventKind::Thud, {vIn, 0.0}); }
  const double sp = len(v); k.on = hit || legMax > 0 ? 1 : 0; if (hit && sp > 1e-6) v = mul(v, mx(0, 1 - (0.02 + C.plough * soft) * sp * dt)); // 粉雪：身体犁进去，越快越挡
  Vec3 c = mad(S.c, v, dt); if (low > 0.02) c = mad(c, n, mn(low - 0.02, 2.4 * dt)); // 陷进雪里的部分慢慢顶出来
  /* 人会用手臂和背顶住，不让自己倒栽过去：头快低过板的时候有一股有限的力矩往回扳 */
  { const double cu = dot(u, n), w = smooth(0.35, -0.35, cu) * (hit || legMax > 0 ? 1 : 0.35); if (w > 0) { Vec3 ax = norm(cross(u, n), S.t); double out = dot(om, ax); if (out < -2) { ax = mul(ax, -1); out = -out; } /* 已经在往那边翻，就顺势翻过去 */ om = mad(om, ax, clampv(5 - out, 0, C.brace * w * dt)); } }
  /* 滑停过程中自己把姿势调整成侧躺、板横在坡上：有限的力矩，不是直接摆过去 */
  const double calm = smooth(4.5, 1, sp) * (hit ? 1 : 0), drag = (hit ? lerp(0.9, 1.8, smooth(0.05, 0.4, soft)) + 0.45 * k.t : 0.3) + 3 * calm; om = mul(om, jexp(-dt * drag));
  if (calm > 0) { const Vec3 e = rotvec(qmul(lieQuat(S, n), qconj(S.q))), a = mad(mul(e, 14), om, -6); const double l = len(a), lim = 16 * calm; om = mad(om, a, dt * mn(1, lim / orOne(l))); }
  const double ol = len(om); if (ol > C.maxSpin) om = mul(om, C.maxSpin / ol);
  S.q = qnorm(qmul(qvec(mul(om, dt)), S.q)); S.om = om; S.v = v; S.c = c; S.n = n; S.sp = sp;
  S.phi *= 1 - 3 * dt; S.zeta *= 1 - 3 * dt; S.phiV = S.zetaV = 0;
  /* 腿：雪把板往上顶就缩短，松开了再慢慢伸回半屈。只有板着雪、人还直挺挺立着时，腿没劲了，往一侧坐到雪上 */
  Vec3 l = S.legB; if (pen > 0.01) l = mad(l, qrot(qconj(S.q), n), -mn(pen, 9 * dt)); k.up = hit ? mx(0, k.up - dt) : legMax > 0 ? mn(0.6, k.up + dt) : k.up; const double sit = smooth(0.03, byLand ? 0.16 : 0.3, k.up); const Vec3 tgt = V(k.side * -0.3 * sit, lerp(C.legRest, 0.22, sit), 0), e = sub(tgt, l); const double el = len(e); l = mad(l, e, mn(1, (pen > 0.01 ? 0.3 : 1.6) * dt / orOne(el))); { const double L = len(l); if (L > 1.02) l = mul(l, 1.02 / L); else if (L < 0.3) l = mul(norm(l, V(0, 1, 0)), 0.3); }
  S.legB = l; S.p = sub(S.c, qrot(S.q, l));
  /* 什么时候爬起来：写实档要等停稳；休闲、标准档滑慢了就借着势头把板甩到下面站起来，按着任意键更急 */
  if (hf) { const auto& H = C.hit; const bool up = k.t >= H.late ? hit || legMax > 0 || S.c.y - T.height(S.c.x, S.c.z) < 1.5 : k.t >= H.lie && sp < H.v && hit; if (up) startGetup(sim, S, n, clampv(H.late + H.up - k.t, H.least, H.up)); return; }
  const double want = R.v > 1 && (i.steer != 0 || i.jump || i.crouch != 0 || i.push != 0 || i.flip != 0) ? 1 : 0, vUp = R.v + R.grow * mx(0, k.t - R.tmin) + 1.2 * want;
  if (k.t > R.tmin * (1 - 0.35 * want) && ((sp < vUp && ol < (R.v > 1 ? 4.5 : 1.6) && hit) || k.t > C.maxTime)) startGetup(sim, S, n, R.up * (want != 0 ? 0.8 : 1));
}

/* 站起来。还有速度时起点和终点一起顺着坡往前走（坐在板后跟上滑着站起来），站稳那一刻速度直接接给滑行 */
void getupStep(Core& sim, State& S, double dt) {
  const Params& P = sim.P; const World& T = sim.T; UpState& u = S.up; const double D = u.span; double k, dk, kc, dkc; const auto ramp = [&](double a, double b, double& o, double& d) { const double t = clampv((S.modeT / D - a) / (b - a), 0, 1); o = t * t * (3 - 2 * t); d = 6 * t * (1 - t) / (b - a) / D; }; ramp(0, 0.66, k, dk); ramp(0.26, 1, kc, dkc); /* 先撑着地把板收到身下放平，人还是坐着的，然后才站直 */ double v = jhypot(u.vx, u.vz);
  if (v > 0) {
    const double e = 0.6, x = u.x + u.sx, z = u.z + u.sz, ux = u.vx / v, uz = u.vz / v, s = (T.height(x + ux * e, z + uz * e) - T.height(x - ux * e, z - uz * e)) / (2 * e); v = clampv(v + P.g * (-s / std::sqrt(1 + s * s) - 0.28) * dt, 0, 9);
    const double nx = u.sx + ux * v * dt, nz = u.sz + uz * v * dt; bool stop = v < 0.05; if (!stop) { const int32_t c = sim.around(u.x + nx + ux * 0.4, u.z + nz + uz * 0.4, 0.3); for (int32_t j = 0; j < c; j++) if (!bends(P, sim.buf[j])) stop = true; }
    if (stop) v = 0; else { u.sx = nx; u.sz = nz; } u.vx = ux * v; u.vz = uz * v;
  }
  State& s = sim.tmp; s = State{}; sim.put(s, u.x + u.sx, u.z + u.sz, true, jatan2(u.t.x, -u.t.z), 0); const double dn = dot(cross(s.t, s.n), V(0, -1, 0)); s.th = s.n.y < 0.996 && !u.go ? -sgn(dn) * 9 * DEG : 0;
  const Quat q1 = boardQuat(s); const Vec3 p1 = boardPos(sim, s), c1 = comOf(s); if (!u.hasR) { u.hasR = true; u.r = rotvec(qmul(q1, qconj(u.q0))); u.q1 = q1; u.y0 = p1.y; }
  const Vec3 mv = V(u.sx, p1.y - u.y0, u.sz), pa = add(u.p0, mv), ca = add(u.c0, mv); const double my = v > 0 ? (p1.y - (u.hasYl ? u.yl : p1.y)) / dt : 0; u.hasYl = true; u.yl = p1.y; // 起点跟着一起平移
  S.q = qnorm(qmul(qvec(mul(rotvec(qmul(q1, qconj(u.q1))), k)), qmul(qvec(mul(u.r, k)), u.q0))); S.p = mad(pa, sub(p1, pa), k); S.p.y = mx(S.p.y, T.height(S.p.x, S.p.z)); S.c = mad(ca, sub(c1, ca), kc); S.om = mul(u.r, dk); S.n = s.n;
  S.v = add(V(u.vx, my, u.vz), mul(sub(c1, ca), dkc)); S.sp = v;
  if (S.modeT >= D) { const LookState look = S.look; const double sg = u.vx * u.t.x + u.vz * u.t.z < 0 ? -1 : 1, th = s.th; sim.put(S, u.x + u.sx, u.z + u.sz, true, jatan2(u.t.x, -u.t.z), sg * v); S.dir = sg; if (v > 0 && (u.vx * u.t.x + u.vz * u.t.z) * sg < 0.99 * v * jhypot(u.t.x, u.t.z)) { Vec3 a = V(u.vx, 0, u.vz); a.y = -(a.x * S.n.x + a.z * S.n.z) / S.n.y; S.v = a; } /* 板横着、人还在慢慢溜：速度方向不变 */ S.look = look; S.th = th; setMode(S, Mode::Ride); S.modeT = 0; S.up = UpState{}; S.graceT = 1.2; if (struck(sim, S)) { S.fired = false; S.mo.act = 0; } /* 起身时按着的键，站稳就算刚按下 */ S.crash = CrashState{}; S.leg0 = S.h; S.riseT = S.time; autoRest(S); }
}
} // namespace sbcore
