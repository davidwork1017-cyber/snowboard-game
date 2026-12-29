/* 贴雪滑行：腿部悬挂、平衡控制器、分段板刃受力。照网页版 ride.js、input.js。
   板头坐标系：t = 板头方向（贴坡面），n = 坡面法线，r = t × n（板的右侧）。倒滑时沿 t 的速度为负。 */
#include "core.h"

namespace sbcore {
/* 键盘是开关量，这里把它变成一条合理的转向曲线；手柄等模拟量基本直通 */
template <class K> static double shapeWith(const K& k, State& S, const Input& i, double dt, double top) {
  const double s = i.steer; const bool digital = !i.analog && (s == 0 || std::fabs(s) == 1);
  if (!digital) { S.key += (s - S.key) * (1 - jexp(-dt * k.analog)); S.keyT = std::fabs(s) > 0.6 ? S.keyT + dt : 0; S.keyD = sgn(s); }
  else if (s == 0) { S.keyD = 0; S.keyT = mx(0, S.keyT - 4 * dt); S.key -= clampv(S.key, -k.release * dt, k.release * dt); }
  else {
    if (s != S.keyD) { if (S.key * s >= 0) S.key = s * mx(std::fabs(S.key), k.kick * top); S.keyD = s; S.keyT = S.key * s < -0.3 ? 0.12 : 0; } S.keyT += dt;
    const double goal = s * top * (k.first + (1 - k.first) * smooth(0.25, k.full, S.keyT)); const bool back = S.key * s < 0; const double rate = (back ? k.cross : k.start + (k.fast - k.start) * smooth(0, 0.3, S.keyT)) * top;
    S.key += clampv(goal - S.key, -rate * dt, rate * dt);
  }
  return S.key;
}
double shape(const Params& P, State& S, const Input& i, double dt, double top, double flat) { return flat > 0.5 ? shapeWith(P.keys, S, i, dt, top) : shapeWith(P.keysWall, S, i, dt, top); }

/* 地面法线：沿运动方向和横向各取两点。前方突然下坠（台口、崖边）时板不会跟着折下去，用后半段的坡度 */
GroundN groundNormal(const World& T, double x, double z, double dx, double dz, double d, double w) {
  const double h0 = T.height(x, z), hf = T.height(x + dx * d, z + dz * d), hb = T.height(x - dx * d, z - dz * d), hr = T.height(x - dz * w, z + dx * w), hl = T.height(x + dz * w, z - dx * w);
  const double sb = (h0 - hb) / d, sf = (hf - h0) / d, drop = sb - sf, g = (sb + sf) / 2 + mx(0, drop - 0.16) / 2, q = (hr - hl) / (2 * w), gx = g * dx - q * dz, gz = g * dz + q * dx, l = 1 / std::sqrt(1 + gx * gx + gz * gz);
  return {{-gx * l, l, -gz * l}, h0 + 0.7 * mx(0, (hf + hb) / 2 - h0 - 0.01), sb, sf}; // 坑里板两端搭住，中间悬空
}
static void sampleSnow(Core& sim, State& S, double dt) { // 雪面参数随板走过平滑过渡，避免分区边界上受力突跳
  Surface s; sim.T.surface(S.p.x, S.p.z, s); const SnowState sn = snowOf(sim.P, s, sim.wx.freshSnow, sim.wx.tempC); S.surf = code(s.kind);
  if (!S.sn.has) { S.sn = sn; return; }
  const double k = 1 - jexp(-dt / 0.07); SnowState& o = S.sn;
  const auto lg = [k](double& a, double b) { a = jexp(lerp(jlog(a + 1), jlog(b + 1), k)) - 1; }; const auto li = [k](double& a, double b) { a = lerp(a, b, k); };
  lg(o.H, sn.H); lg(o.S, sn.S); li(o.mu, sn.mu); li(o.lat, sn.lat); li(o.rho, sn.rho); li(o.Hp, sn.Hp); li(o.Sp, sn.Sp); li(o.mup, sn.mup); li(o.latp, sn.latp); li(o.rhop, sn.rhop); li(o.depth, sn.depth); li(o.turn, sn.turn);
}
/* 贴雪动作期间的骑手：肯压得更深、不收着转角。力还是雪面给，给不出就倒不下去 */
static const AssistParams& moveAssist(Core& sim, const MoveGround& mg) {
  const AssistParams& A = sim.A; AssistParams& o = sim.Am; o = A; if (mg.aim) { o.avoid = 0; return o; } if (mg.flat) { o.fall = 0; return o; } if (!truthy(mg.g)) return o;
  o.gmax = o.gwall = mg.g; o.trav = 0; o.leanAcc = mg.ease ? A.leanAcc : mx(A.leanAcc * 1.5, 22); o.lean = A.lean * 1.2; o.hold = A.hold * 2; o.rmin = mn(A.rmin, mg.loop ? 4.5 : 7); o.feel = mx(A.feel, 0.7); o.grip = mx(A.grip, 0.9); o.bal = mx(A.bal, 16); return o;
}
/* 是不是正贴着凹墙的沿口横滑：脚下往里很陡、往外 1 米多就平了，并且没有往外冲的速度。返回 0–1，沿口朝外的水平方向记在 S.lipO */
static double lipEdge(Core& sim, State& S) {
  if (S.n.y < 0.78) { S.hasWallT = true; S.wallT = S.time; } else if (!(S.hasWallT && S.time - S.wallT < sim.P.lip.keep)) return S.lipK = S.lipD = 0;
  if (tickOf(S) % 4 == 0 || !S.lipO.has) {
    const World& T = sim.T; const auto& L = sim.P.lip; const double x = S.p.x, z = S.p.z, e = 1.1, h0 = T.height(x, z); double gx = T.height(x + e, z) - T.height(x - e, z), gz = T.height(x, z + e) - T.height(x, z - e); const double l = orOne(jhypot(gx, gz)); gx /= l; gz /= l;
    const double inn = (h0 - T.height(x - gx * e, z - gz * e)) / e, away = T.height(x + gx * 2, z + gz * 2), out = (away - T.height(x + gx * 0.6, z + gz * 0.6)) / 1.4, vo = S.v.x * gx + S.v.z * gz;
    S.lipO = {true, gx, gz}; S.lipV = vo; S.lipW = smooth(0.7, 1.1, inn) * smooth(0.75, 0.45, out) * smooth(L.go[1], L.go[0], vo);
  }
  S.lipD = S.lipW > 0.3 ? S.lipD + sim.P.step : 0;
  return S.lipK = S.lipK + (S.lipW - S.lipK) * (1 - jexp(-sim.P.step * 14));
}

/* 下压的起落。S.prs 是身体真正压到了几成，S.prsT 是撑了多久，S.reb 是松开那一刻弹回来的劲，换刃时用 */
void pressStep(Core& sim, State& S, const Input& inp, double dt) {
  const auto& K = sim.P.press; const bool on = (is(S, Mode::Ride) || is(S, Mode::Skate)) && !S.mg.has && !S.held && !(S.popT > 0) && !(S.pushT > 0) && !(S.lipT > 0);
  S.prsT = clampv(S.prsT + (S.prs > 0.5 && (S.g1 > K.tire || (sim.A.icy != 0 && S.sn.has && S.sn.H > 1e10 && std::fabs(S.steer) > 0.3)) ? dt * (1 + K.heavy * mx(0, S.g1 - K.tire)) : -K.rest * dt), 0, K.hold[1]);
  const double goal = on ? inp.press * (sim.A.icy != 0 && S.sn.has && S.sn.H > 1e10 ? 1 : lerp(1, K.keep, smooth(K.hold[0], K.hold[1], S.prsT))) * smooth(K.v[0], K.v[1], S.sp) * smooth(0.62, 0.88, S.n.y) * (!S.hasWallT ? 1 : smooth(1, 2.6, S.time - S.wallT)) * (S.esc.has ? 1 - S.esc.k : 1) * (S.rev.has || S.rear > 0 || (S.drv.on > 0.02 && (S.drv.kind == code(Drive::Shuffle) || S.drv.kind == code(Drive::Skate))) ? 0 : 1 - S.fc.w) /* 转半圈、挪板、单脚蹬、板头正转向镜头时不压 */ : 0, was = S.prs;
  S.prs += clampv(goal - S.prs, -dt / K.down, dt / K.up); S.reb = mx(0, S.reb - dt / K.pop); if (on && inp.press < 0.3 && S.prs < was) S.reb = mn(1, S.reb + (was - S.prs) * S.flow * 1.6);
  if (!on) S.overP += (0 - S.overP) * (1 - jexp(-dt / 0.1));
}
void rideStep(Core& sim, State& S, const Input& inp, double dt) {
  const Params& P = sim.P; const World& T = sim.T; const MoveGround* mg = S.mg.has ? &S.mg : nullptr; const AssistParams& A = mg ? moveAssist(sim, *mg) : sim.A; const auto& B = P.body; const auto& BD = P.board;
  const double m = B.mass, g = P.g, W = BD.waist, L = BD.effEdge; const bool br0 = inp.brake > 0.2; const double mgEdge = mg ? mg->edge : 0; const bool lay = mg && mg->hasLay, edgy = mgEdge != 0;
  /* ---------- 地面 ---------- */
  double hx, hz; { const double l = jhypot(S.v.x, S.v.z); if (l > 0.8) { hx = S.v.x / l; hz = S.v.z / l; } else { const double q = orOne(jhypot(S.t.x, S.t.z)); hx = S.t.x / q; hz = S.t.z / q; } }
  const GroundN gd = groundNormal(T, S.p.x, S.p.z, hx, hz);
  const bool wall = S.lipT > 0 && S.pushT > 0 && S.n.y < 0.75; { const double k = wall && gd.n.y > S.n.y ? 0 : 1 - jexp(-dt / (!wall && (S.free > 0 || S.launch || S.pushT > 0) ? 0.2 : 0.028)); // 出沿前那一蹬始终顺着墙面，不跟着平台转平
    S.n = norm(V(lerp(S.n.x, gd.n.x, k), lerp(S.n.y, gd.n.y, k), lerp(S.n.z, gd.n.z, k))); }
  const Vec3 n = S.n; S.t = tangent(S.t, n); const Vec3 t = S.t;
  sampleSnow(sim, S, dt);
  const double gn = g * n.y;

  /* ---------- 腿：悬挂 + 蹬伸 ---------- */
  const double vn = dot(S.v, n), cphi = jcos(S.phi) * jcos(S.zeta);
  const auto& KP = P.press; const double prs = S.prs, crouch = mx(mx(mx(mx(lerp(inp.crouch, S.drv.crouch, clampv(S.drv.on, 0, 1)) * 0.95, mx(prs * KP.low, S.au.low)), S.held || S.popT > 0 ? 1 : 0), S.charge, mg ? mg->low : 0), inp.brake * 0.35, P.flow.rise * mn(1, 1.4 * std::fabs(S.phi)));
  const double tgt = lerp(B.legStand, B.legCrouch, crouch);
  S.leg0 += clampv(tgt - S.leg0, -2.2 * dt, 1.7 * dt);
  const double hs = above(S, gd.h), h = hs + S.pen; // 质心到板底
  S.pump = inp.crouch > 0.5 ? mn(1, S.pump + 3 * dt) : mx(0, S.pump - 1.5 * dt); // 蹲过之后主动蹬起，在弧面上就是“泵”
  const double ks = sq(2 * kPi * B.legFreq) * (1 + (inp.crouch > 0.5 || br0 ? 0 : B.pump * S.pump)), cs = 2 * B.legDamp * std::sqrt(ks), hWant = S.leg0 * cphi;
  if (!S.hasHT) { S.sT = h + S.sO * cphi; S.sV = S.sOv * cphi; S.sl = S.leg0; }
  if (!S.hasHT) { S.hasHT = true; S.hT = h; S.hV = 0; }
  const double hV0 = S.hV, dn = lerp(lerp(0.42, KP.sink, prs), P.snap.press, smooth(0, 0.07, B.legMax * cphi - h) * clampv(A.snap * mn(1, std::fabs(inp.steer) * 2) * (inp.steer - S.twS) * sgn(inp.steer) * (inp.steer * S.phi >= 0 ? 1.5 : 0), 0, 1) * (1 - (br0 ? 1 : 0))); S.hV = clampv(hV0 + clampv(90 * (hWant - S.hT) - 17 * hV0, -dn * gn, 5.5) * dt, -2.2, 0.9); S.hT += S.hV * dt;
  { /* 摆给人看的那条腿（sl 目标长，sT、sV 相当于 hT、hV）：只算不用，后面的受力一概不读它 */
    const auto& Q = P.sit; const double D = B.legStand - B.legCrouch, on = clampv(S.drv.on, 0, 1), low = S.held || S.popT > 0 ? 1 : S.charge, turn = smooth(Q.bendA[0], Q.bendA[1], std::fabs(S.phi));
    const double tuck = lerp(0.95 * D, B.legStand - Q.tuck, !S.hasWallT ? 1 : smooth(1, 2.6, S.time - S.wallT)); // 半管里 W 是蹲起压弧面，照旧蹲到底
    const double w = lerp(inp.crouch * tuck, S.drv.crouch * (static_cast<Drive>(S.drv.kind) == Drive::Tuck ? tuck : lerp(0.95 * D, Q.bob, turn)), on), rest = mx(mx(mx(mg ? mg->low : 0, S.au.low), inp.brake * 0.35), P.flow.rise * mn(1, 1.4 * std::fabs(S.phi)));
    double q = mn(B.legStand - w, lerp(B.legStand, B.legCrouch, rest)); q = mn(q, lerp(q, Q.press - Q.bend * turn, mn(1, prs * Q.quick))); q = mn(q, lerp(q, Q.charge, low)); // 从已经蹲着的高度接着往下，一按就动
    S.sl = S.pushT > 0 ? S.leg0 : S.sl + clampv(q - S.sl, -2.2 * dt, 1.7 * dt); const double sit = mx(S.held || S.popT > 0 ? 1 : 0, mn(1, prs * 4) * (1 - turn));
    S.sV = clampv(S.sV + clampv(lerp(90, Q.k, sit) * (S.sl * cphi - S.sT) - lerp(17, Q.c, sit) * S.sV, -mx(dn, Q.sink * sit) * gn, 5.5) * dt, -2.2, 0.9); S.sT += S.sV * dt;
  }
  const double h0 = S.hT, hA = (S.hV - hV0) / dt;
  double aN; // 雪面法向支持力 / 质量
  if (S.pushT > 0) { // 蹬伸
    S.pushT -= dt; const double vd = (S.popV != 0 ? S.popV : P.push.speed) * S.pushK, room = B.legMax * cphi - h; const bool done = vn >= vd || room < 0.015 * B.legMax || S.pushT <= 0; // 先刹住下蹲的势头，再蹬到目标速度
    aN = room > 0 ? (wall ? mx(gn, S.wallN) : gn) + mx((wall ? P.lip.accel : P.push.accel) * (0.5 + 0.5 * S.pushK), vd * vd / (2 * mx(0.05, room))) + mx(0, -vn) * P.push.arrest : 0;
    if (done) { if (vn > 0.3) S.v = mad(S.v, n, P.push.pop * S.pushK); S.pushT = 0; S.sT += h - S.hT; S.sV -= S.hV; S.hT = h; S.leg0 = S.sl = B.legMax; S.hV = 0; S.launch = true; aN = 0; }
  } else { // 半隐式弹簧阻尼：用步末的速度和位置算力，刚度再大也不发散
    const double Dm = cs + ks * dt; aN = S.launch ? 0 : (gn + hA + ks * (h0 - h) + cs * S.hV - Dm * vn + Dm * dt * gn) / (1 + Dm * dt);
  }
  if (!wall) S.wallN = aN;
  const double aMax = std::sqrt(mx(0, sq(A.leg * g) - mn(S.aF * S.aF, sq(A.leg * g) * 0.6)));
  { const double c = mx(B.soft * g, gn + 1.15 * sq(mn(0, vn)) / (2 * mx(0.04, h - B.legMin * cphi))); if (aN > c && S.pushT <= 0) aN = lerp(aN, c + B.give * (aN - c), A.soak * smooth(B.legMin, B.legMin + 0.05, h)); } // 还有行程时顺着压下去，把峰值摊平
  aN = clampv(aN, 0, aMax); if (h > B.legMax * cphi + 0.03 || S.gap > 0.02 + 0.6 * S.pen) aN = 0; // 腿到头了，或者板还悬在雪面上方
  S.free = aN <= 0.02 * g ? S.free + dt : 0;
  const double N = aN * m;
  S.aN += (aN - S.aN) * (1 - jexp(-dt / 0.03));
  const double Nf = mx(S.aN, 0.35 * gn), load = clampv(aN / gn, 0, 1);

  /* ---------- 切向速度分解（用半步后的朝向，二阶精度） ---------- */
  const Vec3 G = V(0, -g, 0), gt = mad(G, n, gn); // 重力的切向部分
  const Vec3 vT = mad(mad(S.v, n, -vn), gt, dt), tm = rot(t, n, -S.w * dt / 2), r = cross(tm, n); // 右转为正：绕 n 顺时针
  double vt = dot(vT, tm), vr = dot(vT, r); const double sp = jhypot(vt, vr);
  if (vt * S.dir < -0.12 * sp - 0.15 || (sp < 0.4 && !(S.esc.has && S.esc.tail) && !S.rev.has && S.dir < 0 && inp.brake < 0.1 && std::fabs(vt) < 0.1)) S.dir = vt < 0 ? -1 : 1;
  const double D = S.dir, beta = sp > 0.3 ? jatan2(vr, vt * D) : 0, gr = dot(G, r);

  /* ---------- 人的意图 → 目标侧向力 ---------- */
  const SnowState& sn = S.sn; const double react = 1 - jexp(-dt * 9), wm = orOne(A.wallMem);
  const double flat = smooth(0.62, 0.88, n.y) * (!S.hasWallT ? 1 : smooth(wm, wm * 2.6, S.time - S.wallT)), hardS = flat * (!S.hasWallT ? 1 : smooth(3, 6, S.time - S.wallT)) * smooth(0.35, 0.85, S.brk) * (1 - P.stop.deep * S.loose) * smooth(P.stop.hold[0], P.stop.hold[1], S.capA / g) /* 踩实了刹车才用狠的那套 */, fq = flat * (1 - (1 - hardS) * S.brk),
    swap = 1 + KP.swap * S.reb - KP.stay * prs /* 松开时弹起来，换刃轻快；一直压着就沉 */, leanK = lerp(A.lean0 != 0 ? A.lean0 : 1.15, A.lean, fq) * swap * (1 + P.stop.quick * prs * hardS), leanAcc = lerp(A.leanWall, A.leanAcc, fq) * swap * (1 + P.stop.quick * prs * hardS); // 半管里（刚离开过陡墙）仍用慢一点的倾身和立刃
  S.steer += (shape(P, S, inp, dt, A.key, flat) - S.steer) * (1 - jexp(-dt * P.keys.follow)); S.brk += (inp.brake - S.brk) * react;
  const double moving = smooth(0.7, 2.4, sp), br = S.brk;
  // 雪面能给多大侧向力（按约 50° 刃角估），辅助会把动作收在这个范围内
  S.capA += (contact(P, sn, mx(S.aN, 0.5 * g) * m / L, L, lerp(50, KP.capAt, prs) * DEG, W, sp).cap / m - S.capA) * (1 - jexp(-dt / 0.1)); const double capA = S.capA;
  // 侧切弧比人扛得住的弧更紧时，整条弯是带一点搓的漂弯：可用的侧向力往动摩擦靠
  const double over = S.over2 = smooth(0.25, 0.8, 1 - orOne(std::fabs(S.aP)) * BD.sidecut * jcos(S.th) / mx(sp * sp, 1)) * smooth(9, 20, sp) * (1 - S.loose);
  const Vec3 down = norm(gt, tm); const double slope = len(gt) / g; const Vec3 ld = sp > 0.8 ? norm(add(mul(tm, vt), mul(r, vr)), tm) : mul(tm, D); const double ang = jatan2(-dot(cross(ld, down), n), dot(ld, down)); // 行进方向到下坡方向的有号角，右为正
  const double quick = lerp(A.quickWall >= 0 ? A.quickWall : A.quick, A.quick, flat) * smooth(0.6, 0.9, n.y); // 半管墙、陡壁上不抢着立刃
  const double bR = P.turn.bowlR, bowl = smooth(P.turn.bowl[0], P.turn.bowl[1], (T.height(S.p.x + bR, S.p.z) + T.height(S.p.x - bR, S.p.z) + T.height(S.p.x, S.p.z + bR) + T.height(S.p.x, S.p.z - bR)) / 4 - T.height(S.p.x, S.p.z)); // 半管、沟里是凹的
  const double fastV = flat * smooth(P.turn.v[0], P.turn.v[1], sp), openV = flat * lerp(smooth(P.turn.from, P.turn.full, sp), smooth(P.turn.bowlV[0], P.turn.bowlV[1], sp), bowl) * (inp.analog ? 1 : smooth(0.3, 0.8, S.keyT)) /* 轻点一下不算 */; // 速度起来以后才放开的那些，半管里不用
  const double early = flat * lerp(clampv((sp + P.turn.slow[0] + P.turn.steep[1] * mx(0, slope - P.turn.steep[0])) / P.turn.slow[1], 0, 1), smooth(P.turn.bowlV[0], P.turn.bowlV[1], sp), bowl) * smooth(0.3, 0.8, S.keyT); // 按下去就照速度和坡度放开，不看按了几秒
  const double free = inp.analog ? 1 : mg ? smooth(2.2, 4, S.keyT) : mx(mx(smooth(2.2, 4, S.keyT) * bowl, prs), early);
  const double rHard = lerp(3.1, inp.analog ? 3.1 : A.rmin, smooth(-0.15, 0.35, -ang * sgn(S.steer)) * smooth(0.06, 0.14, slope));
  const double gm = lerp(A.gwall != 0 ? A.gwall : A.gmax, A.gmax, smooth(0.6, 0.92, n.y)); // 墙面上给足侧向力，不然上不到沿口
  const double soft = lerp(1, jpow(along(P.depth.turn, sn.depth) * sn.turn, lerp(1, 0.5, smooth(12, 20, sp)) * lerp(0.25, 1, smooth(0.87, 0.96, n.y))), smooth(3, 8, sp)); // 雪越厚越难拐
  const double cr = inp.crouch * (1 - (mg ? 0 : P.turn.open * mx(openV, prs * flat) * smooth(0.15, 0.85, std::fabs(S.steer)))) /* 收着身子打方向：速度快时自动打开一些 */, gT = gm * g * (mg ? 1 : lerp(1, lerp(P.turn.mid, 1, clampv((sp - P.turn.midV[0]) / (P.turn.midV[1] - P.turn.midV[0]), 0, 1)), openV * (1 - prs) * (ang * S.steer < 0 ? smooth(P.turn.midA[0], P.turn.midA[1], std::fabs(ang)) : 0)) * lerp(1, A.gfast, fastV * smooth(0.6, 1, std::fabs(S.steer))) * lerp(1, KP.g, prs * (1 - KP.soft * S.loose)));
  double aStar = S.steer * D * soft * mn(gT * (1 - 0.35 * cr) * (1 - 0.28 * S.loose) * (1 - BD.drift * over), sp * sp / lerp(rHard, lerp(7.5, 3.6, smooth(0.15, 0.5, gr * S.steer * D / g)), S.loose)) * (1 - lerp(0.75, lerp(P.stop.turn, P.stop.cross, smooth(0.05, 0.3, -S.phi * sgn(S.steer * D))), hardS) * br); // 横着板刹车时，往踩着的那条刃一侧拐得动；往另一侧按，不能把正刮着雪的刃扳平
  if (br > 0.05 && sp > 0.4 && std::fabs(beta) > (std::fabs(S.steer) < 0.15 && beta * S.brkSide > 0 ? lerp(0.25, P.stop.from, hardS) : 0.25)) aStar -= sgn(vr) * br * (lerp(6.5, P.stop.lean, hardS * smooth(2, 8, sp)) + P.stop.press * prs * lerp(P.stop.ease, 1, smooth(P.stop.easeV[0], P.stop.easeV[1], sp))) * mn(1, lerp(1, P.stop.early, hardS) * std::fabs(jsin(beta))) * moving;
  { const double q = lerp(20, P.stop.lean * P.stop.both + P.stop.press * prs, hardS); aStar = clampv(aStar, -q, q); } // 边刹边拐：两份力加起来也只有刹车那么重
  // 一直按着转向：转到还能靠坡度滑得动的最横角度就停住，不会拐上山停死
  const double roundK = mg || (inp.analog && prs < 0.01) ? 0 : prs * flat, run = jacos(clampv((sn.mu + 0.05 + 0.13 * S.loose) / mx(slope, 0.01), 0.12, 0.95)), hold0 = lerp(mn(lerp(A.travMax, mx(A.travMax, 74 * DEG), free), jacos(clampv((sn.mu + 0.05 + (0.2 * A.glideK - 0.07) * S.loose + A.glide * (1 + P.keys.slow * smooth(P.keys.slowV[1], P.keys.slowV[0], sp)) * (1 - free)) / mx(slope, 0.01), 0.12, 0.95))), P.turn.up, roundK), wide = inp.analog || mg ? 0 : smooth(0.3, 0.8, S.keyT), gent = wide * (1 - smooth(P.turn.sideV[0], P.turn.sideV[1], slope)), hold1 = mx(hold0, P.turn.side * gent);
  if (A.trav != 0 && slope > 0.01 && ang * S.steer < 0) aStar *= 1 - A.trav * smooth(hold1, hold1 + lerp(26, 22, gent) * DEG, std::fabs(ang) + 0.3 * (1 - 0.7 * gent) * (1 - roundK) * std::fabs(S.aP) / mx(sp, 3)) * lerp(smooth(0.05, 0.12, slope), smooth(0.02, 0.05, slope), wide);
  { const auto& K = P.turn.low; const double k = mg || (S.gut.has && S.gut.k > 0.01) || inp.push > 0 || inp.crouch > 0.1 || ang * S.steer >= 0 ? 0 : smooth(K.v[1], K.v[0], sp) * smooth(K.t[0], K.t[1], S.keyT) * smooth(K.s[0], K.s[1], slope) * flat * (1 - roundK) * (1 - br); if (k > 0) aStar = lerp(aStar, D * sgn(ang) * mn(K.g * g, sp * sp / 4), k * smooth(K.at, K.at + 25 * DEG, std::fabs(ang))); } // 慢的时候一直按着方向：板头留在坡下那边，继续往下走，不贴着坡横着蹭
  { const double k = lipEdge(sim, S); if (k > 0.01) { const double q = orOne(sgn(-(S.lipO.x * r.x + S.lipO.z * r.z))), a = q * mx(P.lip.back * g + P.lip.brake * (1 + 2.5 * smooth(0.1, 0.7, S.lipD)) * mx(0, S.lipV), aStar * q); aStar = lerp(aStar, a, k); } } // 贴着凹墙沿口横着滑：不会再往外拐，板头往管里放
  /* 松着手、已经横过头往坡上滑了：半秒后自己慢慢把板头放回坡下 */
  const bool idle = std::fabs(S.steer) < 0.05 && br < 0.05 && !S.held && !mg && inp.crouch < 0.1 && !(inp.push > 0);
  S.upT = idle && !S.gut.has && slope > 0.06 && n.y > 0.88 && std::fabs(ang) > 86 * DEG && sp > 3 ? mn(1.5, S.upT + dt) : mx(0, S.upT - 3 * dt);
  if (S.upT > 0.4 && idle) aStar += D * sgn(ang) * smooth(0.4, 1, S.upT) * mn(1, A.fall) * mn(0.3 * g, sp * sp / 4);
  { const double b = guardStep(sim, S, inp, aStar * D, idle, ang, slope) * D; aStar = clampv(aStar + b * (S.held ? 0.8 : 1), -1.25 * mx(A.gmax * g, gT), 1.25 * mx(A.gmax * g, gT)); S.avoid = b; } // 看路避让
  // 松手一会儿后，骑手把刃放平一点，不再把侧向重力全顶住：人和板慢慢被重力带向滚落线
  const double eff = mx(std::fabs(S.steer), mn(1, std::fabs(S.avoid) / (0.5 * A.gmax * g)));
  S.relax = eff < 0.05 && br < 0.05 && !S.held ? mn(1, S.relax + dt / 0.6) : 0;
  double aNeed = aStar - gr * (1 - 0.22 * S.relax * mn(1, 0.3 + A.fall)); // 立在坡上本来就要抵掉的侧向重力
  /* 弯都转到头了还死压着：腿撑不住，刃开始颤，弯变宽、掉速。撑得太久也一样 */
  const double late = prs * flat * mx(ang * S.steer < 0 ? smooth(KP.late[0], KP.late[1], std::fabs(ang)) * smooth(0.06, 0.12, slope) * smooth(0.3, 0.7, std::fabs(S.steer)) : 0, 0.5 * smooth(KP.hold[0], KP.hold[1], S.prsT));
  const bool icy = A.icy != 0 && sn.H > 1e10; // 休闲和标准档在冰上：先刻进去一点，一直压着才慢慢滑宽
  S.overP += (KP.slip * mx((icy ? KP.chatA : KP.chat) * late, (icy ? KP.wear * smooth(KP.hold[0], KP.hold[1], S.prsT) : smooth(KP.full[0], KP.full[1], prs)) * smooth(KP.over[0], KP.over[1], std::fabs(aNeed) / mx(0.5, capA))) * (1 - 0.85 * br) - S.overP) * (1 - jexp(-dt / 0.12)); // 压过头：要的比雪面能给的多太多，刃把雪槽切断、打滑
  const double lim = lerp(0.92, 1.15, br) * capA; if (std::fabs(aNeed) > lim) aNeed = lerp(aNeed, sgn(aNeed) * lim, A.grip);
  const double Nl = mx(S.aN, lerp(0.35, 0.9, A.feel) * gn); // 过雪包顶时雪面几乎不托人，按平稳时的支持力估
  double phiRef = clampv(jatan2(aNeed, edgy ? mn(Nl, 1.02 * gn) : Nl), -B.maxLean, B.maxLean);
  // 感觉到刃在打滑、撑不住现在的倾角，就收一点身子
  const double phiF = jatan2(S.aF, Nf), shortBy = std::fabs(S.phi) - std::fabs(phiF);
  if (S.phi * phiF >= 0 || std::fabs(phiF) < 0.1) phiRef = lerp(phiRef, phiF, A.feel * smooth(0.1, 0.4, shortBy) * smooth(0.6, 0.9, std::fabs(S.aF) / S.capNow) * (std::fabs(phiRef) > std::fabs(phiF) ? 1 : 0));
  if (prs > 0) { const double q = jacos(clampv(h / (B.legMax * KP.reach * jcos(S.zeta)), 0, 1)); phiRef = lerp(phiRef, clampv(phiRef, -q, q), mn(1, prs * 3) * flat); } // 身子倒得再快，也不能快过腿够得着雪面，不然板会悬空
  phiRef *= 1 - 0.6 * A.feel * smooth(0.6, 0.15, S.bal); // 站不稳了就先立起来

  /* ---------- 倾身：倒立摆 ---------- */
  const double wl = B.leanFreq * leanK, ell = mx(0.6, h);
  const double grav = (aN * jsin(S.phi) - S.aFr * jcos(S.phi)) / ell;
  const double hold = A.hold * (1 + 2 * smooth(5, 1.5, S.sp)), auth = (hold + (leanAcc - hold) * smooth(0, 0.35, S.bal)) * (0.35 + 0.65 * load) + B.copLat * mx(0, aN - g) / ell;
  const double u = clampv(wl * wl * (phiRef - S.phi) - 2 * wl * S.phiV - grav, -auth, auth);
  S.bal = clampv(S.bal + A.steady * (1 - S.bal) * dt + (B.leanRecover * smooth(3.5, 0.5, std::fabs(u)) - mx(0, std::fabs(u) - hold)) / lerp(A.balWall != 0 ? A.balWall : A.bal, A.bal, flat) * dt, 0, 1);
  if (lay) { const double a = clampv(144 * (mg->layPhi - S.phi) - 24 * S.phiV, -45, 45); S.phiV += a * dt; S.bal = mn(1, S.bal + dt * 2); } else S.phiV += (grav + u) * dt; S.phi += S.phiV * dt; // 手、肘、胯撑在雪上时，倾身由撑着的地方托住
  // 前后方向同理：减速把人往前抛，加速往后
  const double deep = smooth(P.powder.dive * 0.5, P.powder.dive * 2, S.mean) * smooth(3, 7, sp);
  const double zRef = clampv(jatan2(S.aT, Nf) * 0.9, -0.45, 0.45) + D * (inp.flip * 10 * DEG - A.back * P.powder.backLean * deep);
  const double zg = (aN * jsin(S.zeta) - S.aTr * jcos(S.zeta)) / ell, zu = clampv(49 * (zRef - S.zeta) - 14 * S.zetaV - zg, -auth * 1.2 - B.copFore * aN / ell, auth * 1.2 + B.copFore * aN / ell);
  S.zetaV += (zg + zu) * dt; S.zeta += S.zetaV * dt;

  /* ---------- 刃角：产生与倾身匹配的侧向力 ---------- */
  const double want0 = Nf * jtan(clampv(S.phi + S.phiV * 0.05, -1.3, 1.3)), out = quick * flat * A.snap * smooth(0.02, 0.3, std::fabs(S.steer - S.twS)) * (std::fabs(phiRef) < std::fabs(S.phi) || phiRef * S.phi < 0 ? 1 : 0), want = want0 + quick * lerp(B.ankle, P.snap.out, out) * moving * (1 - br) * clampv(Nf * jtan(phiRef) - want0, -lerp(0.3, 0.9, out) * g, lerp(0.3, 0.9, out) * g); // 脚踝先动，重心随后跟上
  const double rest = 1 - moving, pivot = S.pivot;
  double th = sgn(want) * edgeFor(P, sn, std::fabs(want) * m * 1.1 * (1 - 0.45 * pivot * rest), Nf * m, L, W, sp);
  const double mxe = std::fabs(S.phi) + B.angulation * lerp(1.5, 1, moving); if (std::fabs(th) > mxe) th = sgn(th) * mxe; // 踝、膝、胯能让刃角比倾身多出来的量有限
  const double flo = std::fabs(S.phi) * lerp(0.35, 0.65, S.loose) * moving * smooth(35 * DEG, 15 * DEG, std::fabs(beta)); if (std::fabs(th) < flo) th = sgn(S.phi) * flo; // 板面大致垂直于腿
  if (edgy) { const double f = std::fabs(S.phi) + mgEdge * DEG * smooth(8 * DEG, 40 * DEG, std::fabs(S.phi)); if (std::fabs(th) < f) th = sgn(S.phi) * f; } // 压弯动作：刃跟着身子一起进、一起出
  { const double fa = quick * B.ankle * std::fabs(phiRef) * mn(1, eff * 3) * moving * (1 - br) * (1 - 0.4 * S.loose); if (std::fabs(aStar) > 0.05 && phiRef * aStar > 0 && th * sgn(phiRef) < fa) th = lerp(th, sgn(phiRef) * fa, S.phi * phiRef >= 0 ? 1 : smooth(0.35, 0.05, std::fabs(S.phi))); } // 一有转弯的意图，脚踝先把刃压起来
  { const double fb = std::fabs(S.phi) * 0.78 * br * (1 - S.loose) * smooth(35 * DEG, 60 * DEG, std::fabs(beta)); if (std::fabs(th) < fb && S.phi * vr < 0) th = sgn(S.phi) * fb; } // 横板刹车：刃角由倾斜的身体撑着
  { const double e = S.tw * D * P.snap.edge * smooth(0, 0.16, (phiRef - S.phi) * sgn(S.tw * D)); if (e * th > 0) th = clampv(th + e, -mxe, mxe); } // 膝和脚踝往弯里压，刃比身子先立一点
  /* 板面垂直于小腿，小腿又跟着身体倒：立刃 = 身体倾角 + 踝膝胯往弯里折的那几度，不会比身体平 */
  const double thB = th; { const double a = std::fabs(S.phi), s = sgn(S.phi), k = moving * smooth(35 * DEG, 15 * DEG, std::fabs(beta)) * (1 - br) * flat, lo = a + (lerp(B.fold, 0.75 * B.fold, S.loose) + KP.fold * prs) * smooth(4 * DEG, 25 * DEG, a) - B.early * out, hi = a + B.lead2 * lerp(0.6, 1, soft); if (k > 0.01) th = lerp(th, s * clampv(th * s, lo, mx(hi, sn.H > 1e10 ? mxe : 0)), k); } const double thA = th;
  // 防卡刃：横着滑时，把刃压到上坡（拖后）一侧
  const double vs = std::fabs(vr), sg = sgn(vr), slide = smooth(0.35, 1.1, vs) * load;
  const double safe = -sg * mx(6 * DEG, -sg * th);
  if (th * sg > -6 * DEG) th = lerp(th, safe, A.guard * slide);
  const bool RV = S.rev.has; if (RV) th = lerp(th, 0, S.rev.k); // 倒滑转回来：刃放平
  if (lay) th = sgn(mg->layPhi != 0 ? mg->layPhi : S.phi) * (std::fabs(S.phi) + mg->layEdge * DEG * mg->layK);
  { const double e = edgy || lay ? 80 * DEG : B.maxEdge; th = clampv(th, -e, e); }
  const double we = B.edgeFreq * lerp(0.52, 1, quick), ta = we * we * (th - S.th) - 2 * we * (S.thV - A.along * flat * moving * (1 - br) * S.phiV);
  S.thV = clampv(S.thV + ta * dt, -B.edgeRate, B.edgeRate); S.th += S.thV * dt;
  S.fold += (lay || edgy ? 0 - S.fold : mx(0, std::fabs(thA) - mx(0, thB * sgn(thA))) * (1 - KP.bite * prs) - S.fold) * (1 - jexp(-dt * we * 0.5));
  const double ath = std::fabs(S.th), aB = mx(ath * 0.3, ath - S.fold), aG = lerp(ath, aB, mx(S.loose, smooth(0.8, 0.93, n.y), !S.hasWallT ? 0 : smooth(2.6, 1, S.time - S.wallT))); // aB：真正参与刃弧的角度；aG：算抓地用的角度
  S.catchRisk += (smooth(0.4, 1.5, vs) * smooth(7 * DEG, -1 * DEG, -sg * S.th) * load - S.catchRisk) * (1 - jexp(-dt / 0.05));

  /* ---------- 板向：刻滑时板自己转，其余靠反拧 ---------- */
  const double geo = 1 / (BD.sidecut * jcos(aB)) + 8 * 0.4 * S.e * jtan(aB) / (L * L); // 立刃 + 压入后的刃弧曲率
  const double bend = ath > 0.02 ? N * L / (12 * BD.EI) / jsin(ath) + 0.02 : 1e3; // 载荷能把板压弯到什么程度
  double kap = mn(geo, bend);
  kap /= std::sqrt(1 + sq(BD.detwist * sp * sp * kap / mx(1, S.capNow, quick * mn(std::fabs(want) * 1.15, capA))));
  const double kf = mx(S.loose, mx(smooth(0.3, 0.05, eff) * (1 - br), mn(1, prs * 2.5) * flat)); // 松雪里、松手时，只有净侧向力才对应弧度
  if (kf > 0.02) kap = lerp(kap, mn(kap, lerp(1.15, KP.fit, prs * (1 - KP.soft * S.loose)) * mx((want + gr) * sgn(S.th), 0.6 * eff) / mx(4, sp * sp)), kf);
  if (edgy) kap = mn(kap, mx(0.3, gn * jtan(mn(std::fabs(S.phi), 1.2)) + gr * sgn(S.th)) / mx(4, sp * sp)); // 贴地压弯：弯只弯到身子撑得住的程度
  kap *= sgn(S.th) * smooth(0.5 * DEG, 5 * DEG, ath) * (1 - KP.wide * S.overP);
  const double gA = std::fabs(aStar), needs = clampv((gA - sp * sp * 0.92 / BD.sidecut) / mx(gA, 0.6), 0, 1);
  // 漂弯的侧滑角：侧切弧和实际轨迹在半个板长上错开的角度；雪面给的力不够时，板会继续往弯里转
  const double mis = 0.25 * L * mx(0, geo - std::fabs(S.aP) / mx(sp * sp, 9)) * smooth(3 * DEG, 14 * DEG, ath) * smooth(4, 9, sp) * (1 - S.loose) * lerp(1, smooth(0.35, 0.85, std::fabs(S.aF) / mx(1, std::fabs(want))), quick), lack = smooth(0.12, 0.6, 1 - std::fabs(S.aF) / mx(1.5, std::fabs(aStar - gr))) * smooth(0.45, 0.7, std::fabs(S.aF) / S.capNow) * smooth(0.95, 0.55, capA / (std::fabs(aStar) + 0.1)) * smooth(3, 7, sp);
  S.drift += ((mn(mis, 4 * DEG) + lack * std::fabs(S.steer) * BD.slideOut) * (1 - br) * -sgn(S.th) * (S.th * aStar > 0 ? 1 : 0) - S.drift) * (1 - jexp(-dt * 6));
  double bDes = -sgn(aStar) * needs * 30 * DEG * (1 - br) + S.drift;
  if (br > 0.08 && sp > 0.5) {
    if (S.brkSide == 0) S.brkSide = std::fabs(beta) > 0.2 ? sgn(beta) : std::fabs(S.phi) > 6 * DEG ? -sgn(S.phi) : std::fabs(S.steer) > 0.3 ? -sgn(S.steer * D) : P.goofy ? -1 : 1; // 默认脚跟刃刹车
    if (br < 0.7 && std::fabs(S.steer) > 0.3 && sp > 2 && S.phi * S.steer * D > 0) S.brkSide = -sgn(S.steer * D); // 边转边刹：往弯里搓
    if (S.brkSide * S.phi > 0 && std::fabs(S.phi) > 10 * DEG && std::fabs(beta) < 0.15) S.brkSide = -S.brkSide; // 用正踩着的那条刃刹
    bDes = S.brkSide * mn(1, br * 1.15) * 80 * DEG;
  } else if (br < 0.05) S.brkSide = 0;
  if (th * sg > 0 && vs > 0.5) bDes *= 0.3; // 换刃前先把板摆正，减少横滑
  /* 两脚拧板：一按方向，前脚往弯里、后脚往外推，板头先转过去带一点搓。目标 = 按键 − 它的慢速平均，所以按住不放会自己消失 */
  { const auto& K = P.snap; const double cmd = clampv(inp.steer, -1, 1); { const double k = 1 - jexp(-dt / K.fade); S.twM += (cmd - S.twM) * k; S.twS += (S.twM - S.twS) * k; }
    double q = clampv(cmd - S.twS, -1, 1) * A.snap * flat * (1 - (1 - A.guard) * smooth(0.3, 0.7, std::fabs(beta))); if (q * S.th < 0) q *= smooth(K.flat[1], K.flat[0], ath); // 刃还立在另一侧时不硬拧，那样会卡刃
    q *= lerp(K.slow, K.angle, smooth(4, 10, sp)) * lerp(1, K.fast, smooth(10, 22, sp)) * moving * (1 - br) * load * (S.held ? 0.5 : 1) * (S.esc.has ? 1 - S.esc.k : 1); // 脱困时由 walk 拧板
    S.twV += (K.freq * K.freq * (q - S.tw) - 2 * K.freq * S.twV) * dt; S.tw += S.twV * dt; bDes -= D * S.tw; }
  // 刃一立起来就按这条刃该走的弧先转，不等侧向力出来再跟
  const double aP = clampv(S.aF + gr + quick * B.lead * (1 - br) * clampv(clampv(want, -S.capNow, S.capNow) - S.aF, -8, 8) * smooth(1 * DEG, 6 * DEG, ath), -20, 20);
  double wDes = D * (aP / mx(sp, 1.5) + 7 * (beta - bDes)) + S.twV * moving;
  double wRest = slope > 0.05 ? 2.6 * clampv(wrapPi(ang + S.steer * mn(62 * DEG, run)), -0.9, 0.9) : S.steer * 1.9;
  if (br > 0.2) wRest = slope > 0.04 ? 2.4 * wrapPi(ang - sgn(orOne(ang)) * kPi / 2) : 0;
  else if (std::fabs(S.steer) < 0.12 && slope > 0.03) wRest = A.fall * clampv(ang, -1.4, 1.4) * 1.2;
  if (idle && S.hitN.has && S.time - S.hitT < 0.3 && sp < 1.2) { // 松着手顶在树干上：把板头转到贴着树能滑下去的那一侧
    const PointXZ& q = S.hitN; const double l = orOne(jhypot(ld.x, ld.z)), x = ld.x / l, z = ld.z / l, s = -q.z * n.x + q.x * n.z > 0 ? 1 : -1, tx = -q.z * s + 0.25 * q.x, tz = q.x * s + 0.25 * q.z; if (x * q.x + z * q.z < 0.15) wRest = 2.2 * clampv(jatan2(-tx * z + tz * x, tx * x + tz * z), -1.2, 1.2);
  }
  if (inp.push > 0 && slope < 0.09) wRest = S.steer * 1.9;
  wDes = lerp(wRest, wDes, moving);
  if (S.fc.w > 0) wDes = lerp(wDes, S.fc.rate, S.fc.w); // 慢的时候板头转向镜头，见 face.cpp
  const EscState* esc = S.esc.has ? &S.esc : nullptr; if (esc) wDes = lerp(wDes, esc->rate, esc->w); // 低速脱困：把板拧向出得去的方向
  const bool turnMv = mg && mg->hasYaw, yaw = turnMv || RV; if (yaw) { wDes = (turnMv ? mg->yawRate : S.rev.rate) + 9 * ((turnMv ? mg->yawWant : S.rev.want) - (RV ? S.rev.psi : S.mv.has ? S.mv.psi : S.au.psi)); kap = 0; } else if (S.pk != 0) kap *= 1 - mn(1, std::fabs(S.pk)); // 板上转：上下身反拧给力矩，雪面阻力照算
  const double TK = esc ? 2 + 2.8 * esc->k * smooth(0.05, 0.4, sn.depth) : 1; // 深雪里要拧得更使劲
  const double tqm = B.twist * A.twistK * TK * (yaw ? 2 : 1), tq = clampv((wDes - S.w) * BD.yawInertia * 22 * TK, -B.twist * A.twistK * TK * (yaw ? 2 : 1), tqm) * (0.25 + 0.75 * load);
  S.pivot += (clampv(std::fabs(wDes - S.w) / 1.6 - 0.15, 0, 1) - S.pivot) * (1 - jexp(-dt * 12));

  /* ---------- 分段受力：关于 (vr, w) 的隐式解，力永远与滑动方向相反，只会耗能 ---------- */
  const int32_t K = kSeg; const double sw = jsin(S.zeta) * h; double *x = sim.x_, *c = sim.c_; Seg* seg = S.seg; double sum = 0;
  // 载荷分布：前后重心 + 反拱 + 地形凹凸；换向时把重量收到脚下
  const double pkA = mn(1, std::fabs(S.pk)), hop = mx(S.pivot * rest, 0.92 * pkA, yaw ? 0.75 : 0), conv = clampv((gd.sb - gd.sf) * 0.5, -0.5, 0.5);
  for (int32_t i = 0; i < K; i++) {
    const double q = 2 * ((i + 0.5) / K - 0.5); x[i] = q * L / 2 * (1 - 0.88 * hop); // 几乎停住时靠小跳换向，板头板尾离开雪面
    double w = 1 + q * clampv(3.2 * sw / L, -0.95, 0.95) + (q * q - 0.33) * (BD.camber * 25 - conv * 2);
    w = mx(0, w) * jexp(-q * q * 5 * mx(S.pivot, pkA)); seg[i].w = w; sum += w;
  }
  const double sum1 = orOne(sum);
  const double settle = 1 - A.guard * smooth(0.5, 0.15, S.time - S.landT); // 落地瞬间板会先滑一下再吃住
  const double bear = lay ? 1 - 0.88 * mg->layK : RV ? 1 - 0.92 * S.rev.k : 1, lift = bear * (1 - 0.85 * S.pivot * smooth(0.05, 0.25, sn.depth) * lerp(1, 0.45, smooth(5, 11, sp)) * (esc ? 1 - esc->k * esc->lift : 1)); // 松雪里换向：把板从雪里提出来再拧
  const double bite = sn.H > 1e10 ? 1 + (A.icy != 0 ? lerp(KP.digA, KP.dig, br) : KP.dig) * prs : 1; // 冰上多压一点，刃能多刻进去一点
  double cap = 0, eA = 0, mean = 0, mu = 0, lo = 0;
  for (int32_t i = 0; i < K; i++) {
    const double q = N * seg[i].w / sum1; Contact ct = contact(P, sn, q / (L / K), L / K, aG, W, sp); const double f = q / orOne(N); ct.cap *= lift * (1 - S.overP) * bite;
    seg[i].N = q; seg[i].e = ct.e; seg[i].cap = ct.cap; cap += ct.cap; eA += ct.e / K; mean += ct.mean / K; mu += ct.mu * f; lo += ct.loose * f;
  }
  if (N <= 0) mu = sn.mu;
  const auto& E = P.edge; const double v0 = 0.008 + E.v0 * mn(1, sp / 2.5), IY = BD.yawInertia;
  const double scrape = 1 + (sn.H > 1e10 ? E.iceScrape * smooth(0.3, 0.8, br) * smooth(40 * DEG, 65 * DEG, std::fabs(beta)) : 0);
  const double vr0 = vr, w0 = S.w + tq / IY * dt; double vrN = vr, wN = w0, dig = 0; const double off = std::fabs(vt) * jtan(S.drift); // 漂着走时，刃槽的方向和板身差一个 drift 角
  for (int32_t it = 0; it < 5; it++) {
    double a = 0, b = 0, d = 0, p = 0, q = 0; dig = 0;
    for (int32_t i = 0; i < K; i++) {
      const double bi = x[i] * kap * vt + off, s = vrN + x[i] * wN - bi, as = std::fabs(s);
      double f = seg[i].cap * (1 - (1 - E.kinetic) * smooth(0.5, 1.8, as)) * scrape;
      if (s * S.th > 0) { const double gk = settle * (E.catchGain - 1) * smooth(E.catchMin, E.catchMin + 1.3, as) * smooth(1.2 * DEG, 6 * DEG, ath) * bear * bear; f *= 1 + gk; f += N * seg[i].w / sum1 * gk * 0.6; dig += gk / K; }
      const double ci = c[i] = f / std::sqrt(s * s + v0 * v0);
      a += ci; b += ci * x[i]; d += ci * x[i] * x[i]; p += ci * bi; q += ci * bi * x[i];
    }
    // m(vr'−vr)/dt = −Σc(vr'+x w'−b)； I(w'−w)/dt = −Σc x(vr'+x w'−b)
    const double a11 = m / dt + a, a12 = b, a22 = IY / dt + d, r1 = m / dt * vr0 + p, r2 = IY / dt * w0 + q, det = a11 * a22 - a12 * a12;
    vrN = (r1 * a22 - a12 * r2) / det; wN = (a11 * r2 - a12 * r1) / det;
  }
  double Fr = 0, Ft = 0;
  for (int32_t i = 0; i < K; i++) { const double s = vrN + x[i] * wN - x[i] * kap * vt - off, f = -c[i] * s; seg[i].F = f; seg[i].s = s; Fr += f; Ft -= f * x[i] * kap; }
  S.w = clampv(wN, -12, 12); if (yaw) { if (RV) S.rev.psi += S.w * dt; else (S.mv.has ? S.mv.psi : S.au.psi) += S.w * dt; } vr = vrN; vt += Ft / m * dt;
  /* ---------- 板底摩擦、推雪、风阻 ---------- */
  const double sp2 = jhypot(vt, vr);
  double snowF = speedMu(P, mu, sp2, (1 - br) * smooth(0.35, 0.1, std::fabs(jsin(beta))) * smooth(0.25, 0.1, slope)) * N;
  /* 坡上顺着滑、没刹车时推雪放轻：板浮起来了。平地上、刹车时照旧，滑得多远、刹得多快不变 */
  const auto& Pw = P.powder; const double thick = smooth(Pw.deep[0], Pw.deep[1], sn.depth), level = smooth(jsin(Pw.slope[1]), jsin(Pw.slope[0]), jhypot(n.x, n.z)), ease = (1 - level) * (1 - smooth(0.05, 0.5, br)), thin = (1 - thick) * ease * Pw.thin * A.floatK * smooth(Pw.thinV[1], Pw.thinV[0], sp2);
  snowF += A.glideK * (Pw.drag * (1 - thick * ease * Pw.free * A.floatK - thin) * sn.rhop * W * mean * lo * sp2 * sp2 + Pw.pack * (1 - thin) * (1 + (Pw.flat - 1) * level * (1 - clampv(S.drv.on, 0, 1)) * (A.avoid != 0 ? 1 : 0)) * N * lo * mean / (2 * L)); // 推开雪 + 压实雪做的功
  snowF += m * lerp(along(P.depth.drag, sn.depth), along(P.depth.run, sn.depth), ease * thick) * (1 - A.glideK) / 0.65 * sp2 * sp2 * load; // 辅助档的雪阻打过折，厚薄拉不开，在这里补
  /* 站着滑陡坡：微微搓着控速。蹲下、起跳蓄力、正在刹车时不管 */
  S.fallS += (-S.v.y / mx(3, sp2) - S.fallS) * (1 - jexp(-dt / 1.6)); // 看的是一两秒里的平均坡度
  S.dragA += (snowF / m - S.dragA) * (1 - jexp(-dt / 0.2)); const bool prep = S.held || (S.mv.has && S.mv.air && S.mv.stage == code(Stage::Wind));
  if (A.cruise != 0) { const auto& C = P.cruise; snowF += m * g * A.cruise * (S.guard.has ? S.guard.cruise : sim.autoSlow ? 1 : 0) * mx(0, S.fallS - jsin(C.from)) * smooth(C.v[0], C.v[1], sp2) * (1 - inp.crouch) * (prep ? 0 : 1) * (1 - br) * load; }
  if (A.cliff != 0 && S.guard.has) snowF += m * A.dropAcc * S.guard.ease * smooth(5, 9, sp2) * load; // 前面的落差跳下去多半会摔
  if (lay) snowF += (mg->layDrag != 0 ? mg->layDrag : 0.12) * mg->layK * N; // 身子蹭着雪
  snowF *= 1 + prs * lerp(KP.drag, KP.plough, S.loose) + KP.rough * S.overP; // 压着板滑：压实雪面多耗一点；松雪里陷得深，掉速明显
  if (esc) snowF *= 1 - esc->k * esc->lift * 0.8;
  snowF *= 1 + 1.5 * S.dive; snowF += std::fabs(Fr) * std::fabs(jsin(S.drift)); // 漂的那点角度要推雪，耗的功算进阻力
  S.snowA += (snowF / m - S.snowA) * (1 - jexp(-dt / 0.2));
  const double held = slowStep(sim, S, dt) * load, fr = sp2 > 1e-6 ? mn(1, (snowF / m + held) * dt / sp2) : 0; // held：密林里替玩家收的速，见 guard.cpp
  /* 压弯攒的劲在换刃时放出来：只在真的压出过载、并且换到另一侧时才有 */
  { const auto& F = P.flow; const double cc = sgn(S.th), lat = std::fabs(S.aF); if (std::fabs(S.phi) > 0.2 && std::fabs(S.steer) > 0.2) S.flow = mn(1, S.flow + mx(0, jhypot(aN, lat) / g - 1.05) * dt / F.full); else S.flow = mx(0, S.flow - dt * 0.8);
    if (cc != 0 && std::fabs(S.phi) > 0.12 && sgn(S.phi) != S.flowS) { if (S.flowS != 0 && sp > 4) { S.flowW = S.flow * (1 - KP.dull * prs); S.flowT = F.time; } S.flowS = sgn(S.phi); S.flow = 0; } }
  double Fsk = S.skateF * (esc ? 1 - esc->k * smooth(25 * DEG, 60 * DEG, std::fabs(esc->err)) : 1) + S.escF; if (S.flowT > 0) { S.flowT -= dt; Fsk += m * P.flow.work * S.flowW / (P.flow.time * mx(4, sp2)) * load; } vt = vt * (1 - fr) + Fsk * S.fwd / m * dt; vr *= 1 - fr;
  const double vWas = len(S.v); S.v = add(add(mul(tm, vt), mul(r, vr)), mul(n, vn + (aN - gn) * dt));
  const Wind wind = sim.windAt(S); const Vec3 rel = V(wind.x - S.v.x, -S.v.y, wind.z - S.v.z); const double rl = len(rel);
  const double cda = lerp(lerp(B.cdaStand, B.cdaTuck, clampv(cr, 0, 1) * (1 - KP.air * prs)), B.cdaBrake, br * std::fabs(jsin(beta)));
  S.v = mad(S.v, rel, mn(0.5 / dt / m, 0.5 * P.rhoAir * cda * rl / m) * dt);
  const double ka = 1 - jexp(-dt / 0.035); if (S.guard.has) { GuardState& gu = S.guard; gu.nat += ((len(S.v) - vWas) / dt + held - gu.nat) * (1 - jexp(-dt / P.woods.nat)); }
  S.aFr = Fr / m; S.aTr = (Ft - (snowF + m * held) * (sp2 > 1e-6 ? vt / sp2 : 0)) / m; S.aF += (S.aFr - S.aF) * ka; S.aT += (S.aTr - S.aT) * ka;
  S.capNow += (mx(cap / m, 1) - S.capNow) * ka;
  S.e += (eA - S.e) * ka; S.mean += (mean - S.mean) * ka; S.pen = S.mean; S.loose += (lo - S.loose) * ka; S.sp = sp2; S.beta = beta; S.kap = kap; S.dig = dig; S.N = N;
  if (dig > 0.25) S.catchT = S.time; if (load > 0.2) S.lastLoad = S.time;

  /* ---------- 推进 ---------- */
  S.t = tangent(rot(t, n, -S.w * dt), n);
  S.c = mad(S.c, S.v, dt);
  const double hOld = S.h; place(sim, S, dt);
  const double cf = jcos(S.phi) * jcos(S.zeta), h1 = above(S, S.p.y);
  if (h1 < B.legMin * cf) { // 压到底：剩余法向速度被硬顶住
    const double vv = dot(S.v, n); double b = 0;
    if (vv < 0) { S.v = mad(S.v, n, -vv); b = -vv; if (b > 0.25) S.bottom = b; }
    const double v2 = dot(S.v, gd.n); if (v2 < 0) { S.v = mad(S.v, gd.n, -v2); b -= v2; } // 迎面是陡壁时，按真实坡面再挡一次
    S.slam += b;
    S.c.y += (B.legMin * cf - h1) / mx(0.35, n.y);
  }
  S.h = clampv(h1, B.legMin * cf, mx(B.legMax * cf + 0.04 + S.pen, hOld - 2.5 * dt)); S.hv = (S.h - hOld) / dt;
  { const double fm = jacos(clampv(S.h / ((B.legMax + 0.05) * jcos(S.zeta)), 0.15, 1)); if (std::fabs(S.phi) > fm) { const double k = mn(1, 40 * dt); S.phi += (sgn(S.phi) * fm - S.phi) * k; if (S.phiV * S.phi > 0) S.phiV *= 1 - 5 * dt; if (fm > 50 * DEG && S.aN > 0.35 * gn && !lay) S.over += dt; } else S.over = mx(0, S.over - dt); } // 腿就这么长：重心还在这个高度时，身子倒不到那么斜
  { const auto& Q = P.sit; const double ta = jtan(S.phi), tb = jtan(S.zeta), L = S.h * std::sqrt(1 + ta * ta + tb * tb), d = (S.sT - S.hT) / mx(0.3, jcos(S.phi) * jcos(S.zeta)), lo = B.legMin + Q.soft, hi = B.legMax - Q.soft, o0 = S.sO; double q = L + d; // 看得见的腿长：受力的那条腿加上差值，快到头时慢慢收住
    if (d < 0 && q < lo) q = mn(L, B.legMin + Q.soft * jexp((q - lo) / Q.soft)); else if (d > 0 && q > hi) q = mx(L, B.legMax - Q.soft * jexp((hi - q) / Q.soft)); S.sO += clampv(q - L - S.sO, -Q.rate * dt, Q.rate * dt); S.sOv = (S.sO - o0) / dt; }
  S.slam *= jexp(-dt / 0.15); S.gap = (S.p.y - T.height(S.p.x, S.p.z)) * n.y + S.pen;

  /* ---------- 粉雪扎头 ---------- */
  const double ex = deep * (S.zeta * D + P.powder.backLean * 0.62 * lerp(deep, 1, mx(0, inp.flip))) / P.powder.backLean; // 陷得浅，后坐得少，扎头的起点也跟着浅；人往前压就不跟
  S.dive = clampv(S.dive + (ex > 0 ? ex * 0.9 : -1.6) * dt, 0, 1);
}

/* 由悬挂点 c 求板底接触点 p：沿法线落到雪面。腿伸长有加速度和速度上限，前方悬空时板停在半空，不会追着地面掉下去 */
void place(Core& sim, State& S, double dt) {
  const Vec3 n = S.n; const auto& B = sim.P.body; const double hi = B.legMax * jcos(S.phi) * jcos(S.zeta) + 0.04, h0 = S.h - S.pen, ext = dt != 0 ? clampv(mx(0, S.hv) + B.legExtAcc * dt, 0, B.legExt) * dt : 1; double h = h0; const double cap = mn(mx(hi, h0), h0 + ext);
  for (int32_t i = 0; i < 3; i++) { const double px = S.c.x - n.x * h, pz = S.c.z - n.z * h; h += (S.c.y - n.y * h - sim.T.height(px, pz)) * n.y; h = clampv(h, -2, cap); S.p.x = S.c.x - n.x * h; S.p.z = S.c.z - n.z * h; }
  h += S.pen; S.p.x = S.c.x - n.x * h; S.p.z = S.c.z - n.z * h; S.p.y = S.c.y - n.y * h;
}
} // namespace sbcore
