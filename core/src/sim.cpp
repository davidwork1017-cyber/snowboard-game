/* 一步怎么走：输入整理、按状态分派、碰撞、地图边、卡住、安全点、倒带、存取。照网页版 index.js。 */
#include "core.h"

namespace sbcore {
namespace {
double num(double v, double d = 0) { return std::isfinite(v) ? v : d; }
Cause causeOf(ColliderKind k) { switch (k) { case ColliderKind::Tree: return Cause::Tree; case ColliderKind::Rock: return Cause::Rock; case ColliderKind::Post: return Cause::Post; case ColliderKind::Wall: return Cause::Wall; case ColliderKind::Pole: return Cause::Pole; case ColliderKind::Net: return Cause::Net; default: return Cause::Other; } }
/* 撞树、撞石头的接触冲量：打在重心下面一点，带一点切向摩擦，所以人会往前翻，也会绕着树转 */
Hit hitOf(const Params& P, const Vec3& v, double nx, double nz, double vn) { const double m = P.body.mass, tx = -nz, tz = nx, vt = v.x * tx + v.z * tz, f = clampv(-vt, 0.35 * vn, -0.35 * vn), k = 0.3 * m; return {V((-vn * nx + f * tx) * k, 0, (-vn * nz + f * tz) * k), -0.3, V(-nx * P.hit.rider, 0, -nz * P.hit.rider)}; }
bool finite4(double a, double b, double c, double d) { return std::isfinite(a) && std::isfinite(b) && std::isfinite(c) && std::isfinite(d); }
} // namespace

void Core::tune() { const bool goofy = P.goofy; P = Params(); P.goofy = goofy; A = assistParams(assist); P.autoV.on = autoOpt[0]; P.autoV.amount = autoOpt[1]; P.autoV.often = autoOpt[2]; P.autoV.revert = autoOpt[3]; P.autoV.scene = autoOpt[4]; if (autoOpt[5] >= 0) P.autoV.seed = autoOpt[5]; applyStyle(style, P, A); for (int32_t i = 0; i < kMoveAll; i++) need[i] = needTime(P, kMoves[i]); }
void Core::sampleWeather() { wx.windX = num(weather.windX); wx.windZ = num(weather.windZ); wx.gust = num(weather.gust); wx.tempC = num(weather.tempC, -5); wx.freshSnow = clampv(num(weather.freshSnow), 0, 1); }
void Core::poseNow() { poseStep(*this, S, 0, false); }
void Core::addSafe(double x, double z, double yw) { if (safeN >= kSafeCap) { for (int32_t i = 1; i < safeN; i++) safe[i - 1] = safe[i]; safeN--; } safe[safeN++] = {x, z, yw}; }

void Core::reset(double x, double z, bool hasYaw, double heading, double speed) {
  ringAt = ringN = 0; safeN = 0; acc = 0; wx = Weather{}; evN = 0; evLost = 0; last = LastHit{}; close.has = false; close.n = 0; S = State{}; S.au.r = P.autoV.seed; S.wasReady = true; put(S, x, z, hasYaw, heading, speed); setMode(S, Mode::Ready); addSafe(x, z, yaw()); posed();
}
bool Core::setStyle(int32_t id, bool force) { if (id < 0 || id > 3) return false; if (id == style) return true; if (!force && (is(S, Mode::Air) || is(S, Mode::Crash) || is(S, Mode::Getup))) return false; const int32_t from = style; style = id; tune(); moveAbort(*this, S, Miss::Style); emit(EventKind::StyleChange, {double(from), double(id)}); posed(); return true; }

/* 放到雪面上站好。没给朝向就朝下坡 */
void Core::put(State& s, double x, double z, bool hasYaw, double heading, double speed) {
  const double e = 0.6, dhx = (T.height(x + e, z) - T.height(x - e, z)) / (2 * e), dhz = (T.height(x, z + e) - T.height(x, z - e)) / (2 * e);
  s.n = norm(V(-dhx, 1, -dhz)); const double down = jhypot(dhx, dhz) > 0.02 ? jatan2(-dhx, dhz) : 0, yw = hasYaw ? heading : down;
  { const double hx = jsin(yw), hz = -jcos(yw); s.t = norm(V(hx, -(hx * s.n.x + hz * s.n.z) / s.n.y, hz)); } s.leg0 = P.body.legStand; s.pen = s.mean = 0; s.p = V(x, T.height(x, z), z);
  s.v = mul(s.t, speed); s.dir = 1; s.rev = RevState{}; s.rear = 0; s.fc.tick = -9; s.w = s.phi = s.phiV = s.zeta = s.zetaV = s.th = s.thV = 0; s.sn = SnowState{}; s.aN = 9.81 * s.n.y; { const double pitch = s.look.pitch; s.look = LookState{}; s.look.yaw = yw; s.look.pitch = pitch; } s.pred = Landing{}; s.air = AirState{}; s.free = 0; s.launch = false; s.pushT = 0; s.charge = 0; s.dive = 0; s.hand = 0; s.aF = s.aT = s.aFr = s.aTr = 0; s.lift.has = false; s.hasHT = false; s.hT = 0; s.hv = s.gap = 0; s.hasRelV = false; s.relV = V(); s.skateF = 0; s.flow = s.flowT = s.flowS = 0; s.prs = s.prsT = s.reb = s.overP = 0; s.drv = DriveState{}; s.stuckT = 0; s.warned = false; s.brkSide = 0; s.bal = 1; s.e = 0; s.beta = s.drift = 0;
  const double g = P.g; s.phi = jatan2(g * cross(s.t, s.n).y, g * s.n.y); s.zeta = clampv(jatan2(g * s.t.y, g * s.n.y), -0.45, 0.45) * smooth(1.5, 0, speed); // 站在坡上，身体是竖直的
  s.h = s.leg0 * jcos(s.phi) * jcos(s.zeta); s.c = mad(s.p, s.n, s.h);
}

void Core::sub(double dt, const Input& raw) {
  replaced = false; if (is(S, Mode::Ready)) { lookStep(*this, S, dt); return; }
  /* 地形没加载好就原地等，时间也不走 */
  { const double rad = 30 + S.sp * 0.6; if (tickOf(S) % 24 == 0 || !S.wasReady) S.wasReady = T.ready(S.p.x, S.p.z, rad); if (!S.wasReady) return; }
  Input i; i.steer = clampv(num(raw.steer), -1, 1); i.crouch = clampv(num(raw.crouch), 0, 1); i.brake = clampv(num(raw.brake), 0, 1); i.jump = raw.jump; i.spin = clampv(num(raw.spin), -1, 1); i.flip = clampv(num(raw.flip), -1, 1); i.grab = raw.grab >= 1 && raw.grab <= 5 ? raw.grab : 0; i.push = clampv(num(raw.push), 0, 1); i.press = clampv(num(raw.press), 0, 1); if (raw.hasView && std::isfinite(raw.viewYaw)) { i.hasView = true; i.viewYaw = raw.viewYaw; } i.interact = raw.interact; i.shift = raw.shift; i.walk = raw.walk; i.analog = raw.analog; i.act = raw.act == 1 || raw.act == 2 ? raw.act : 0;
  if (raw.hasMove && std::isfinite(raw.moveX + raw.moveZ)) { i.hasMove = true; i.moveX = raw.moveX; i.moveZ = raw.moveZ; } if (raw.hasFace && std::isfinite(raw.face)) { i.hasFace = true; i.face = raw.face; } i.hasLean = true; i.lean = clampv(raw.hasLean && std::isfinite(raw.lean) ? raw.lean : num(raw.crouch) - num(raw.brake), -1, 1);
  if (S.finished) { i.steer = i.crouch = i.spin = i.flip = i.push = i.press = 0; i.grab = 0; i.jump = i.interact = i.shift = false; i.act = 0; i.brake = S.sp > 0.6 ? 0.8 : 0.5; }
  if (tickOf(S) % 12 == 0) sampleWeather();
  if (tickOf(S) % 16 == 0) { fastStep(*this, S, mx(i.push, i.crouch), i.brake); spotStep(*this, S); }
  if (rec && tickOf(S) % 24 == 0) { ring[ringAt] = S; ringAt = (ringAt + 1) % kRing; if (ringN < kRing) ringN++; }
  S.tick++; S.time += dt; S.modeT += dt; S.graceT = mx(0, S.graceT - dt); if (S.guard.has) slowTick(*this, S, dt);
  const double ox = S.p.x, oy = S.p.y, oz = S.p.z; const int32_t mode0 = S.mode; const double rear0 = S.rear;
  if (i.walk && !S.lastWalk && !is(S, Mode::Hike)) S.walkReq = S.walkReq != 0 ? 0 : 1e-9; if (S.walkReq != 0) walkBrake(*this, S, i, dt);
  pressStep(*this, S, i, dt);
  if (!i.jump) S.fired = false; // 在空中、做着动作时松开过空格也算松开，再按住照样蓄力
  if (isRide(S)) ride(S, i, dt);
  else if (is(S, Mode::Air)) { if (autoOn(*this)) autoAir(*this, S, i, dt); airStep(*this, S, i, dt); }
  else if (is(S, Mode::Crash)) crashStep(*this, S, i, dt);
  else if (is(S, Mode::Getup)) { moveGetup(*this, S, i, dt); getupStep(*this, S, dt); }
  else if (is(S, Mode::Hike)) walkStep(*this, S, i, dt);
  else if (is(S, Mode::Lift)) liftStep(S, dt);
  if (!isRide(S)) { S.rev = RevState{}; S.rear = is(S, Mode::Air) ? mx(0, S.rear - dt / P.drive.out[1]) : 0; }
  if ((S.rear > 0) != (rear0 > 0)) emit(EventKind::Strap, {0.0, S.rear > 0 ? 0.0 : 1.0}); // 单脚蹬：后脚开始往外拿、扣回去
  if (is(S, Mode::Lift)) S.net = PointXZ{}; else {
    collide(S, ox, oz, dt); if (is(S, Mode::Hike) && touching && S.wk.ph == code(Foot::Enter)) { const double x = (S.p.x - ox) / dt, z = (S.p.z - oz) / dt, v = jhypot(x, z); if (v < jhypot(S.v.x, S.v.z)) { S.v.x = x; S.v.z = z; S.sp = S.hikeV = v; } } // 上板时被树夹住过不去：速度按实际挪了多少算
    bounds(S, dt); if (!replaced) stuck(S, i, dt); if (replaced) return; // 被送回安全点，状态已经换新
  }
  S.odo += jhypot(S.p.x - ox, S.p.z - oz); S.lastInteract = i.interact; S.lastWalk = i.walk;
  if (is(S, Mode::Air) || is(S, Mode::Crash)) S.sp = len(S.v);
  const double gT = isRide(S) || is(S, Mode::Air) ? jhypot(S.aN, S.aF, S.aT) / P.g : 1, w = 26; // 二阶滤波，去掉高频
  S.g1 += (gT - S.g1) * (1 - jexp(-w * dt)); S.g2 += (S.g1 - S.g2) * (1 - jexp(-w * dt));
  if (jhypot(S.p.x - ox, S.p.y - oy, S.p.z - oz) > 3) cut(CutWhy::Jump); // 传送：不衔接，通知镜头切
  if (mode0 != static_cast<int32_t>(Mode::Ride) && mode0 != static_cast<int32_t>(Mode::Skate)) sitFade(S, P.sit.fade, dt);
  poseStep(*this, S, dt, S.mode != mode0);
  lookStep(*this, S, dt);
  if (!std::isfinite(S.p.x + S.p.y + S.p.z + S.v.x + S.v.y + S.v.z + S.q.w + S.phi + S.th)) { emit(EventKind::Error); toSafePoint(); }
}

/* 位置不连续（倒带、传送、送回安全点）：cuts 加一并发事件，画面据此切镜头、不插值 */
void Core::cut(CutWhy w) { cuts++; if (w == CutWhy::Jump || w == CutWhy::Lift) S.pose = PoseState{}; emit(EventKind::Cut, {double(code(w)), S.p.x, S.p.z}); }
Wind Core::windAt(const State& s) const { const double t = s.time, k = 1 + wx.gust * 0.5 * (jsin(t * 0.9 + s.p.x * 0.011) + 0.6 * jsin(t * 2.3 + s.p.z * 0.017)); return {wx.windX * k, wx.windZ * k}; }
SnowState Core::landSnow(const State& s) const { Surface f; T.surface(s.p.x, s.p.z, f); return snowOf(P, f, wx.freshSnow, wx.tempC); }

/* 从半管、风壁这类凹墙的沿口冲出去之前，腿顺着墙面法向蹬一下，人才会回到墙上，不然就落到平台上 */
void Core::lipPush(State& s) {
  const double h = jhypot(s.n.x, s.n.z), ox = -s.n.x / h, oz = -s.n.z / h; const auto& L = P.lip; const double x = s.p.x + s.v.x * L.lead, z = s.p.z + s.v.z * L.lead, y = s.p.y + s.v.y * L.lead;
  const double y1 = T.height(x + ox * 0.4, z + oz * 0.4); if (y < y1 - 0.15) return; // 前面还是墙
  if (T.height(x + ox * 2.2, z + oz * 2.2) - y1 > 1.8 * 0.55) return; // 上面还很陡，不是沿口
  const double vl = s.v.z * ox - s.v.x * oz, gl = (T.height(x + ox * 2.2 - oz, z + oz * 2.2 + ox) - T.height(x + ox * 2.2 + oz, z + oz * 2.2 - ox)) / 2, vc = s.v.y - vl * gl, tf = 2 * vc / P.g, wx_ = x - ox * 0.5, wz = z - oz * 0.5, vo = or0(vc * 0.35 / mx(0.35, y1 - T.height(wx_ - ox * 0.35, wz - oz * 0.35))), more = s.mv.has && s.mv.hasWall ? 0.45 : 0, need0 = (vo + (L.inside * A.lip + more) / mx(0.5, tf)) / h;
  /* 上面是按竖直起落估的。再把飞行推一遍，要是还落在沿口外面，就补到刚好落回来 */
  const double at = x * ox + z * oz + 0.3 - L.safe - more; const auto fly = [&](double dv) { const double vx = s.v.x + s.n.x * dv, vy = s.v.y + s.n.y * dv, vz = s.v.z + s.n.z * dv; for (double t = 0.15; t < 3; t += 0.06) { const double px = x + vx * t, pz = z + vz * t; if (y + vy * t - P.g * t * t / 2 < T.height(px, pz)) return px * ox + pz * oz - at; } return -9.0; };
  double nd = mx(0, need0) * lerp(0.6, 1, A.air); if (fly(nd) > 0) { double a = nd, b = nd + L.most; for (int32_t q = 0; q < 6; q++) { const double m = (a + b) / 2; if (fly(m) > 0) a = m; else b = m; } nd = b; }
  s.lipT = 0.6; if (nd < 0.2) return; const double k = clampv((nd + mx(0, s.v.x * s.n.x + s.v.y * s.n.y + s.v.z * s.n.z)) / P.push.speed, 0, 1.9); s.pushT = 0.5; s.pushK = k; s.popV = 0; s.leg0 = s.h;
}

void Core::ride(State& s, Input& i, double dt) {
  const bool au = autoOn(*this); if (au) autoPre(*this, s, i, dt); moveStep(*this, s, i, dt); if (au) autoPost(*this, s, i); const bool busy = s.mv.has && s.mv.stage != code(Stage::Leave); const double lk = s.mg.has && s.mg.pk != 0 ? s.mg.pk : s.au.pk; if (lk != 0 || s.pk != 0 || s.pkV != 0) pressBoard(s, lk, dt, s.au.row >= 0 && s.au.stage == 2 ? 26 : 13);
  if (!busy) jump(s, i, dt); else { s.held = false; s.popT = s.popC = s.keepC = 0; s.wind = s.windF = 0; }
  glide(s, i, dt);
}
void Core::jump(State& s, Input& i, double dt) {
  const auto& B = P.body; const auto& J = P.push;
  /* 压板蓄力与预转：松开起跳 */
  if (!i.jump) s.fired = false; else if (s.fired) i.jump = false; bool rel = s.held && !i.jump; double keep = 0;
  if (s.keepC > 0) { if (s.time - s.landT < 0.5 && s.lastAir.has && s.lastAir.time < 0.4) { keep = s.keepC; if (s.keepW != 0 || s.keepF != 0) { s.wind = s.keepW; s.windF = s.keepF; s.keepW = s.keepF = 0; } if (!i.jump) { s.holdW = 0.8; rel = true; s.charge = keep; s.keepC = 0; } } else s.keepC = 0; } /* 小颠簸不丢蓄力和预转 */ s.held = i.jump;
  if (i.jump) { s.chargeT += dt; const double c = mn(1, s.chargeT / J.charge); s.charge = s.chargeT > J.charge + J.hold ? mx(0.6, s.charge - 0.35 * dt) : mn(c * c * (3 - 2 * c), clampv((B.legStand * jcos(s.phi) - s.h) / (0.88 * (B.legStand - B.legCrouch) * jcos(s.phi)), 0, 1)); s.charge = mx(s.charge, keep); s.peakC = mx(s.charge, s.peakC - 0.3 * dt); } else { if (rel) s.charge = mx(s.charge, s.peakC); s.peakC = 0; } // 蹲到位才算蓄满
  s.holdW = mx(0, s.holdW - dt); const double wk = s.holdW > 0 ? 0 : 1 - jexp(-dt * 5); const bool arm = i.jump || s.popT > 0 || i.spin != 0 || i.flip != 0;
  /* 松手那一刻，拧上的劲就定了；只有反着按才卸掉 */
  const bool set = !i.jump && (rel || s.popT > 0 || s.pushT > 0 || s.launch); const auto undo = [dt](double w, double a) { return a * sgn(w) < -0.3 ? w * jexp(-dt * 5) : w; };
  if (set) { s.wind = undo(s.wind, i.spin != 0 ? i.spin : i.steer); s.windF = undo(s.windF, i.flip); } else { s.wind += ((arm ? i.spin : 0) - s.wind) * wk; s.windF += ((i.jump || std::fabs(i.flip) > 0 ? i.flip : 0) - s.windF) * wk; }
  /* 起跳时机：写实档松手就蹬。其它档松手后最多等 wait 秒，在前方最能飞的那个包沿上蹬 */
  const auto popV = [&](double c) { return J.speed * (1 + J.fast * smooth(4, 13, s.sp)) * c + J.pop * c; }; bool fire = rel && s.pushT <= 0;
  if (s.popT > 0) { s.popT -= dt; if (s.popT <= 0 || s.free > 0.03) { s.popT = 0; fire = true; } else fire = false; }
  else if (fire && A.timing != 0 && s.sp > 4) { const double v = popV(mn(1, 0.25 + 0.75 * s.charge)), a0 = airtimeAt(*this, s, 0.12, v); double best = a0 + 0.1, w = 0; for (int32_t q = 1; q <= 5; q++) { const double t = q / 5.0 * J.wait * A.timing, a = airtimeAt(*this, s, t + 0.12, v); if (a > best + 0.04) { best = a; w = t; } } if (w != 0) { s.popT = w; s.popC = s.charge; fire = false; } }
  else if (i.jump && A.timing != 0 && s.charge > 0.45 && s.sp > 6 && s.pushT <= 0 && tickOf(s) % 8 == 0) { const double v = popV(mn(1, 0.25 + 0.75 * s.charge)), a = airtimeAt(*this, s, 0.1, v), b = airtimeAt(*this, s, 0.22, v), f = planeAir(*this, s, 0.1, v); if (a > J.lip && a > b - 0.02 && (builtLip(*this, s, 0.1) ? a > f + J.over : a > f + J.wild + J.soft * smooth(0.1, 0.2, S.sn.has ? S.sn.depth : 0) && b > f + J.sure)) { fire = true; s.popC = s.charge; } }
  if (s.popC > 0) { s.charge = mx(s.charge, s.popC); if (fire) s.popC = 0; }
  if (fire) {
    const double k = mn(1, 0.25 + 0.75 * s.charge); // 点按也能小跳
    if (s.free < 0.12) { s.pushT = 0.5; s.pushK = k; s.leg0 = s.h; s.popV = J.speed * (1 + J.fast * smooth(4, 13, s.sp)); emit(EventKind::Pop, {s.charge}); }
    s.charge = 0; s.chargeT = 0; s.keepC = 0; s.fired = i.jump;
  } else if (!i.jump && !(s.popT > 0)) { s.charge = mx(0, s.charge - 5 * dt); s.chargeT = 0; }
}
void Core::glide(State& s, Input& i, double dt) {
  faceStep(*this, s, i, dt);
  escapeStep(*this, s, i, dt);
  { Input k = i; if (s.mv.has) k.push = k.crouch = 0; driveStep(*this, s, k, dt); } // 按住 W 主动发力；做动作时先停手
  if (i.interact && !s.lastInteract && s.sp < 1.2) { toHike(s); return; } // 几乎停住时按交互键：脱板步行
  if (s.lipT > 0) s.lipT -= dt; else if (s.n.y < 0.75 && s.v.y > 1 && s.pushT <= 0 && !s.held && s.graceT <= 0) lipPush(s);
  rideStep(*this, s, i, dt);
  const double g = P.g; s.rideT += dt; s.aP = (s.aF - g * cross(s.t, s.n).y) * s.dir; s.hand = mx(0, s.hand - dt);
  /* 离地：蹬伸完成，或雪面支持力消失一小段时间且腿已伸直 */
  const double up = above(s, T.height(s.p.x, s.p.z)) - s.h;
  if ((s.launch || (s.free > 0.05 && s.h > P.body.legMax * 0.97 * jcos(s.phi)) || s.free > 0.16 || up > 0.12) && (s.launch || s.time - s.landT > 0.08) && (s.launch || up > 0.25 || predictLanding(T, P.g, s.p, s.v).t > 0.15)) { takeoff(*this, s, i, s.launch || s.pushT > 0); return; }
  s.launch = false;
  /* 失去平衡 */
  const double mass = P.body.mass, deep = s.sn.has ? s.sn.depth : 0; const bool slow = jhypot(s.sp, or0(s.bottom), s.slam) < A.slowSafe * 1.1; // 慢速磕上台阶：顿一下，不算摔
  if (truthy(s.bottom)) { const double b = s.bottom; s.bottom = 0; emit(EventKind::Bottom, {b}); if (b > 0.6 * A.slam + 4 * mn(0.6, deep) * A.quick && s.graceT <= 0 && s.time - s.landT > 0.5 && !slow) return crash(Cause::Land, mass * b, s.v, Cause::Bottom); if (b > 0.9) s.hand = 0.4; }
  if (s.graceT <= 0 && s.time - s.landT > 0.25) { // 一头撞上陡壁、沟底：轻的踉跄一下，重的摔
    const double lim = A.slam + 5 * mn(0.6, deep); if (s.slam > lim && !slow) { const double b = s.slam; s.slam = 0; return crash(Cause::Land, mass * b, s.v, Cause::Bottom); }
    if (s.slam > 0.6 * lim) { s.hand = mx(s.hand, 0.4); s.bal = mn(s.bal, 0.5); }
  }
  if (std::fabs(s.phi) > 62 * DEG && s.sp > 3) s.hand = mx(s.hand, 0.15);
  if (std::fabs(s.phi) > 74 * DEG && s.sp < A.slowSafe) { s.phi = sgn(s.phi) * 74 * DEG; s.phiV = -sgn(s.phi) * 1.5; s.bal = mx(s.bal, 0.6); s.hand = 0.4; } // 慢速时手一撑就回来了
  if (std::fabs(s.phi) > 78 * DEG || (s.over > 0.07 && s.sp >= A.slowSafe)) { s.over = 0; const bool c = s.time - s.catchT < 0.6; return crash(c ? Cause::Catch : Cause::Washout, mass * (c ? mx(2, std::fabs(s.phiV)) : 1.5), s.v, c ? Cause::Edge : Cause::Grip); }
  if (std::fabs(s.zeta) > 52 * DEG) return crash(s.dive > 0.4 ? Cause::Nosedive : Cause::Land, mass * 2, s.v, Cause::Fore);
  if (s.dive >= 1) { s.dive = 0; return crash(Cause::Nosedive, mass * s.sp * 0.5, s.v, Cause::Powder); }
  if (surfIs(s, SurfKind::Rock) && s.sp > 4) { s.stoneT = or0(s.stoneT) + dt * (s.sp / 8) / A.tol; if (s.stoneT > A.stone) { s.stoneT = 0; return crash(Cause::Rock, mass * s.sp * 0.4, s.v, Cause::Scrape); } } else s.stoneT = mx(0, or0(s.stoneT) - dt);
  /* 记安全点：站稳、不陡、周围空 */
  s.safeT += dt;
  if (s.safeT > 1.5) { s.safeT = 0; if (s.n.y > 0.85 && std::fabs(s.phi) < 0.6 && !surfIs(s, SurfKind::Rock) && !around(s.p.x, s.p.z, 2.5)) { const double y = s.sp > 1 ? jatan2(s.v.x, -s.v.z) : yaw(); if (!safeN || jhypot(safe[safeN - 1].x - s.p.x, safe[safeN - 1].z - s.p.z) > 6) addSafe(s.p.x, s.p.z, y); } }
}

/* ---------- 摔倒 ---------- */
void Core::crash(Cause kind, double impulse, Vec3 v, Cause why, const Hit* hit, Cause what, double nx, double nz, double vn) {
  if (is(S, Mode::Crash) || is(S, Mode::Lift)) return; moveAbort(*this, S, Miss::Crash); startCrash(*this, S, kind, impulse, v, why, hit); const CrashState& c = S.crash;
  emit(EventKind::Crash, {double(code(kind)), double(c.why), impulse, mx(c.speed, S.sp), S.p.x, S.p.z, c.dir.x, c.dir.y, c.dir.z, double(code(what)), nx, nz, vn});
}

/* ---------- 步行与缆车 ---------- */
void Core::toHike(State& s) { moveAbort(*this, s, Miss::Hike); s.pk = s.pkV = 0; walkStart(*this, s); }
Board Core::boardLift(int32_t id, const Vec3* pts, int32_t n, double speed, double along) { // pts 是座椅处的雪面高度或板底高度
  if (!pts || n < 2) return Board::BadLine; if (n > kLiftCap) return Board::TooLong; SB_PEAK("lift.points", n, kLiftCap);
  if (!(isRide(S) || is(S, Mode::Hike) || is(S, Mode::Ready))) return Board::NotNow; moveAbort(*this, S, Miss::Lift); S.pk = S.pkV = 0; setMode(S, Mode::Lift); S.modeT = 0; LiftState& L = S.lift; L.has = true; L.id = id; L.n = n; for (int32_t i = 0; i < n; i++) L.pts[i] = pts[i]; L.speed = speed != 0 ? speed : P.move.liftSpeed; L.d = along; L.p0 = S.p; L.h = 0.9; S.v = V(); S.th = S.phi = S.zeta = 0; emit(EventKind::Lift, {1.0, double(id)}); return Board::Ok;
}
bool Core::exitLift(bool force) {
  if (!is(S, Mode::Lift)) return false; const LiftState& L = S.lift; const Vec3 e = force ? S.p : L.pts[L.n - 1], a = L.pts[L.n - 2], b = L.pts[L.n - 1]; const int32_t id = L.id; const LookState l = S.look; const bool jumped = jhypot(e.x - S.p.x, e.z - S.p.z) > 4; put(S, e.x, e.z, true, jatan2(b.x - a.x, -(b.z - a.z)), 1.5); S.look = l; setMode(S, Mode::Ride); S.modeT = 0; S.riseT = S.time; S.graceT = 1.5; autoRest(S); emit(EventKind::Lift, {0.0, double(id)}); if (jumped) cut(CutWhy::Lift); return true;
}
void Core::liftStep(State& s, double dt) {
  LiftState& L = s.lift; const Vec3* Q = L.pts; L.d += L.speed * smooth(0, 1.5, s.modeT) * dt; double d = L.d, l = 0; int32_t i = 0;
  for (; i < L.n - 1; i++) { l = jhypot(Q[i + 1].x - Q[i].x, Q[i + 1].y - Q[i].y, Q[i + 1].z - Q[i].z); if (d <= l) break; d -= l; }
  if (i >= L.n - 1) { exitLift(false); return; }
  const Vec3 a = Q[i], b = Q[i + 1]; const double f = d / l, k = smooth(0, 1.2, s.modeT), x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f), z = lerp(a.z, b.z, f);
  /* 上车、下车：板朝向慢慢转到索道方向；离终点 25 m 起把高度收到雪面，下车时脚正好踩雪 */
  Vec3 q = V(lerp(L.p0.x, x, k), lerp(L.p0.y, y, k), lerp(L.p0.z, z, k)); const Vec3 e = Q[L.n - 1]; const double de = jhypot(e.x - q.x, e.z - q.z), kd = smooth(25, 1, de); if (kd > 0) q.y = mx(T.height(q.x, q.z), q.y - kd * (e.y - T.height(e.x, e.z)));
  const Vec3 p0 = s.p; const double up = clampv(3 * dt, 0, 1); s.p = q; s.n = norm(V(lerp(s.n.x, 0, up), lerp(s.n.y, 1, up), lerp(s.n.z, 0, up))); const double ty = jatan2(b.x - a.x, -(b.z - a.z)), ey = wrapPi(ty - yaw()), yw = yaw() + clampv(ey * 4, -2.6, 2.6) * dt; s.t = tangent(V(jsin(yw), 0, -jcos(yw)), s.n); s.dir = 1;
  s.v = mul(V(q.x - p0.x, q.y - p0.y, q.z - p0.z), 1 / dt); L.h = lerp(L.h, 0.6, 1 - jexp(-dt * 3)); s.c = V(q.x, q.y + L.h, q.z); s.h = 0.6; s.sp = len(s.v);
}

/* ---------- 障碍：从上一步到这一步的线段对圆做扫掠判定 ---------- */
int32_t Core::around(double x, double z, double r) { const int32_t n = query(x, z, r + 2.5); int32_t k = 0; for (int32_t i = 0; i < n; i++) if (jhypot(buf[i].x - x, buf[i].z - z) < buf[i].r + r) buf[k++] = buf[i]; return k; }
void Core::collide(State& s, double ox, double oz, double dt) {
  touching = false; if (is(s, Mode::Getup)) return; const bool soft = nets(s); const double x0 = ox, z0 = oz; if (!soft) s.net = PointXZ{}; const auto& H = P.hit;
  if (!close.has || jhypot(s.p.x - close.x, s.p.z - close.z) > H.look * 0.5 || jhypot(ox - close.x, oz - close.z) > H.look * 0.6) {
    const double step = jhypot(s.p.x - ox, s.p.z - oz); const int32_t n = query(s.p.x, s.p.z, H.look + 3 + step); close.has = true; close.x = s.p.x; close.z = s.p.z; close.n = n < kNearCap ? n : kNearCap; SB_PEAK("sim.close", n, kNearCap); if (n > kNearCap) overflow = true; for (int32_t i = 0; i < close.n; i++) close.v[i] = buf[i];
  }
  const double sx = ox, sz = oz; bool stop = false;
  for (int32_t it = 0; it < 3 && !stop; it++) {
    const double dx = s.p.x - ox, dz = s.p.z - oz, l2 = dx * dx + dz * dz; const Collider* best = nullptr; double bt = 2; const bool hike = is(s, Mode::Hike);
    for (int32_t j = 0; j < close.n; j++) {
      const Collider& o = close.v[j]; const double R = o.r + H.rider, fx = ox - o.x, fz = oz - o.z, b = fx * dx + fz * dz, c = fx * fx + fz * fz - R * R;
      if (s.p.y > o.top - 0.05 || (soft && o.kind == ColliderKind::Net)) continue; // 从上面飞过去；网另算
      if (hike && jhypot(s.p.x - o.x, s.p.z - o.z) < R + 0.5 && (lowThing(*this, o) || bends(P, o))) continue;
      if (!hike && bends(P, o)) { if (c <= 0 && it == 0) { const double l = jhypot(s.v.x, s.v.z), k = jexp(-H.brush * along(H.twig, o.h) * o.h * l * dt); s.v.x *= k; s.v.z *= k; if (l > 2 && !is(s, Mode::Crash) && s.time - s.brushT > 0.35) { s.brushT = s.time; const double x = s.p.x - o.x, z = s.p.z - o.z, q = orOne(jhypot(x, z)); emit(EventKind::Bump, {double(code(Cause::Tree)), 1.0, l * 0.25, o.h, x / q, z / q, mx(0, -(s.v.x * x + s.v.z * z) / q)}); } } continue; } // 幼树压弯了扫过去
      double t; if (c <= 0) t = b < 0 || l2 < 1e-12 ? 0 : (jhypot(s.p.x - o.x, s.p.z - o.z) < R ? 0 : 2); else { const double disc = b * b - l2 * c; if (l2 < 1e-12 || b >= 0 || disc < 0) continue; t = (-b - std::sqrt(disc)) / l2; }
      if (t <= 1 && (t < bt || (t == bt && best && o.x < best->x))) { bt = t; best = &o; }
    }
    if (!best) break; const Collider& o = *best; const double R = o.r + H.rider + 0.004; double nx = ox + dx * bt - o.x, nz = oz + dz * bt - o.z, l = jhypot(nx, nz); if (l < 1e-5) { nx = orOne(-s.v.x); nz = -s.v.z; l = orOne(jhypot(nx, nz)); } nx /= l; nz /= l;
    double ax = o.x + nx * R - s.p.x, az = o.z + nz * R - s.p.z; { const double m = jhypot(ax, az), lim = mx(0, -(dx * nx + dz * nz)) + mn(1.5, 8 * m) * dt; if (jhypot(sx - o.x, sz - o.z) < o.r + H.rider - 0.002 && m > lim) { const double k = lim / m; ax *= k; az *= k; stop = true; } } // 已经在里面的慢慢挤出去，不一步弹开
    touching = true; s.hitT = s.time; s.hitN = {true, nx, nz}; s.p.x += ax; s.p.z += az; s.c.x += ax; s.c.z += az;
    const Vec3 v0 = s.v; const double vn = s.v.x * nx + s.v.z * nz, cy = s.c.y; if (vn < 0) { const double e = is(s, Mode::Hike) ? 1 : 1.22; s.v.x -= e * vn * nx; s.v.z -= e * vn * nz; }
    if (isRide(s) || is(s, Mode::Air)) {
      if (!is(s, Mode::Air)) s.c.y = mx(s.c.y, T.height(s.p.x, s.p.z) + 0.3);
      const double graze = lerp(1, A.graze, smooth(0.9, 0.5, -vn / orOne(jhypot(v0.x, v0.z)))); // 只蹭到边：肩膀一让就过去了
      if (-vn > A.hit * graze * (s.graceT > 0 ? 1.8 : 1)) { const Hit h = hitOf(P, v0, nx, nz, vn); crash(o.kind == ColliderKind::Rock ? Cause::Rock : Cause::Tree, P.body.mass * -vn, V(s.v.x * 0.75, v0.y * 0.5, s.v.z * 0.75), causeOf(o.kind), &h, causeOf(o.kind), nx, nz, -vn); last = {true, true, code(causeOf(o.kind)), nx, nz, -vn, s.time}; }
      else if (-vn > 0.8) { const double k = 1 - 0.3 * smooth(0.5, 5, -vn); s.v.x *= k; s.v.z *= k; s.hand = mx(s.hand, 0.3); s.bal = mn(s.bal, 0.6); emit(EventKind::Bump, {double(code(causeOf(o.kind))), 0.0, -vn, 0.0, nx, nz, -vn}); last = {true, false, code(causeOf(o.kind)), nx, nz, -vn, s.time}; }
    } else if (is(s, Mode::Crash) && -vn > 1) { s.om = mad(s.om, V(0, 1, 0), clampv(vn, -4, 4) * 0.7); emit(EventKind::Thud, {-vn, double(code(causeOf(o.kind)))}); }
    ox = s.p.x; oz = s.p.z; if (isRide(s)) { place(*this, s); if (s.c.y > cy) s.h = (s.c.x - s.p.x) * s.n.x + (s.c.y - s.p.y) * s.n.y + (s.c.z - s.p.z) * s.n.z; } // 被雪面托高了，腿长跟着变，下一步板才不会跳
  }
  if (soft) net(s, x0, z0, dt); if (is(s, Mode::Crash)) bodyHit(s, dt);
}
/* 防护网（net.cpp）按软的算：开关开着、不是写实档。走路的照旧，只有陷在网里就脱了板的，先托出来 */
bool Core::nets(const State& s) const { return hitFall && A.rise.v > 1 && (!is(s, Mode::Hike) || s.net.has); }
void Core::net(State& s, double ox, double oz, double dt) {
  NetHit h; if (!netTouch(*this, s, ox, oz, h)) return; const double nx = h.nx, nz = h.nz, vn = h.vn, cy = s.c.y; touching = true; s.hitT = s.time; s.hitN = {true, nx, nz};
  if (isRide(s) || is(s, Mode::Air)) {
    const double graze = lerp(1, A.graze, smooth(0.9, 0.5, vn / orOne(jhypot(s.v.x, s.v.z))));
    if (vn > A.hit * graze * (s.graceT > 0 ? 1.8 : 1)) { Hit k = hitOf(P, s.v, nx, nz, -vn); k.J = mul(k.J, P.net.trip); crash(Cause::Tree, P.body.mass * vn, s.v, Cause::Net, &k, Cause::Net, nx, nz, vn); last = {true, true, code(Cause::Net), nx, nz, vn, s.time}; }
    else if (h.first && vn > 0.8) { s.hand = mx(s.hand, 0.3); s.bal = mn(s.bal, 0.6); emit(EventKind::Bump, {double(code(Cause::Net)), 0.0, vn, 0.0, nx, nz, vn}); last = {true, false, code(Cause::Net), nx, nz, vn, s.time}; }
  } else if (is(s, Mode::Crash)) { s.om = mul(s.om, jexp(-P.net.spin * dt)); if (h.first && vn > 1) emit(EventKind::Thud, {vn, double(code(Cause::Net))}); }
  netHold(*this, s, h, dt); if (isRide(s)) { place(*this, s); if (s.c.y > cy) s.h = (s.c.x - s.p.x) * s.n.x + (s.c.y - s.p.y) * s.n.y + (s.c.z - s.p.z) * s.n.z; }
}
/* 倒带、读存档以后：正摔着、是撞出来的，就从摔倒的状态里把那次撞击认回来；别的不记得了 */
void Core::remark() { const CrashState& k = S.crash; last = LastHit{}; if (k.has && (k.J.x != 0 || k.J.z != 0) && k.dv.x == 0 && k.dv.z == 0 && S.hitN.has) last = {true, true, k.why, S.hitN.x, S.hitN.z, k.impulse / P.body.mass, S.time - k.t - (is(S, Mode::Getup) ? S.modeT : 0)}; }
void Core::bodyHit(State& s, double dt) { // 摔倒翻滚时，身体也会撞到树和石头，不只是板
  const bool soft = nets(s); for (int32_t j = 0; j < close.n; j++) { const Collider& o = close.v[j]; if (s.c.y > o.top + 0.1 || (soft && o.kind == ColliderKind::Net)) continue; const double R = o.r + 0.24, x = s.c.x - o.x, z = s.c.z - o.z, l = jhypot(x, z); if (l >= R || l < 1e-5) continue; const double nx = x / l, nz = z / l, vn = s.v.x * nx + s.v.z * nz, m = mn(R - l, mn(1.5, 8 * (R - l)) * dt + mx(0, -vn) * dt);
    s.c.x += nx * m; s.c.z += nz * m; s.p.x += nx * m; s.p.z += nz * m; if (vn < 0) { s.v.x -= 1.15 * vn * nx; s.v.z -= 1.15 * vn * nz; if (vn < -1.5) { s.om = mad(s.om, V(0, 1, 0), clampv(s.v.x * nz - s.v.z * nx, -4, 4) * 0.5); emit(EventKind::Thud, {-vn, double(code(causeOf(o.kind)))}); } } }
}
void Core::bounds(State& s, double dt) { // 地图边缘温和送回
  const Bounds b = T.bounds(); if (!finite4(b.x0, b.x1, b.z0, b.z1)) return;
  const double out = mx(b.x0 - s.p.x, s.p.x - b.x1, b.z0 - s.p.z, s.p.z - b.z1); if (out > 0) { s.outT += dt; if (s.outT > 3 || out > 30) { s.outT = 0; emit(EventKind::Bounds); toSafePoint(); } } else s.outT = 0;
}
void Core::stuck(State& s, const Input& i, double dt) { // 有操作但几秒内挪不动，或者一直在一小块地方打转：先提示，再送到附近能滑出去的地方
  const auto& C = P.stuck; const bool hike = is(s, Mode::Hike), act = i.steer != 0 || i.push != 0 || i.crouch != 0 || i.jump || i.flip != 0 || i.spin != 0 || (i.hasMove && jhypot(i.moveX, i.moveZ) > 0.3); const Vec3 p = s.p; if (hike) s.loopT = 0;
  if (!s.ring6.has || jhypot(p.x - s.ring6.x, p.z - s.ring6.z) > 6) { s.ring6 = {true, p.x, p.z}; s.loopT = 0; } if (!s.anchor.has || jhypot(p.x - s.anchor.x, p.z - s.anchor.z) > 0.8) { s.anchor = {true, p.x, p.z}; s.stuckT = 0; s.warned = s.loopT > C.warn && s.warned; }
  if (is(s, Mode::Getup) || is(s, Mode::Crash) || i.brake > 0.2 || s.finished || (hike && s.wk.ph != code(Foot::Walk))) return; if (act) { s.stuckT += dt; s.loopT += dt; }
  if ((s.stuckT > C.warn || s.loopT > C.loop - 6) && !s.warned) { s.warned = true; emit(EventKind::Stuck, {s.n.y > 0.995 ? 1.0 : 0.0}); } if (s.stuckT > C.rescue * (hike ? 2 : 1) || s.loopT > C.loop) { s.stuckT = s.loopT = 0; emit(EventKind::Rescue); rescue(); }
}
/* 从 (x, z) 顺着坡往下走能掉多少米：掉得多说明滑得出去 */
double Core::runout(double x, double z) const { const double h0 = T.height(x, z); double h = h0; for (int32_t k = 0; k < 30; k++) { const double e = 2, dhx = T.height(x + e, z) - T.height(x - e, z), dhz = T.height(x, z + e) - T.height(x, z - e), l = jhypot(dhx, dhz); if (l < 0.06) break; x -= dhx / l * 4; z -= dhz / l * 4; const double q = T.height(x, z); if (q > h - 0.05) break; h = q; } return h0 - h; }
/* 在周围由近到远找一个站得住、顺坡能滑出至少 12 m 落差的点；找不到就回安全点 */
void Core::rescue() {
  const double x0 = S.p.x, z0 = S.p.z; const Bounds b = T.bounds(); bool has = false; double bx = 0, bz = 0;
  for (double r = 10; r <= 130 && !has; r += 10) { double bd = 12; for (int32_t k = 0; k < 16; k++) { const double a = k * kPi / 8 + r * 0.13, x = x0 + jcos(a) * r, z = z0 + jsin(a) * r; if (!(b.x0 + 40 < x && x < b.x1 - 40 && b.z0 + 40 < z && z < b.z1 - 40)) continue; if (!T.ready(x, z, 20)) continue; const double e = 0.8, sl = jhypot(T.height(x + e, z) - T.height(x - e, z), T.height(x, z + e) - T.height(x, z - e)) / (2 * e); if (sl > 0.6) continue; Surface f; T.surface(x, z, f); if (f.kind == SurfKind::Rock || around(x, z, 2)) continue; const double d = runout(x, z); if (d > bd) { bd = d; has = true; bx = x; bz = z; } } }
  if (!has) { toSafePoint(1); return; } const double e = 1.5, y = jatan2(-(T.height(bx + e, bz) - T.height(bx - e, bz)), T.height(bx, bz + e) - T.height(bx, bz - e)); addSafe(bx, bz, y); toSafePoint();
}

/* ---------- 安全点、倒带、存取 ---------- */
/* 离地图边不到 m 米（或已经在外面）时，给出往里挪的位置和朝里的方向；离得远返回假 */
bool Core::edge(double x, double z, double m, SafePoint& q) const { const Bounds b = T.bounds(); const double x0 = b.x0 + m, x1 = b.x1 - m, z0 = b.z0 + m, z1 = b.z1 - m; if (!finite4(x0, x1, z0, z1) || x1 < x0 || z1 < z0 || (x >= x0 && x <= x1 && z >= z0 && z <= z1)) return false; q.x = clampv(x, x0, x1); q.z = clampv(z, z0, z1); q.yaw = jatan2(q.x - x, -(q.z - z)); return true; }
void Core::toSafePoint(int32_t back) { // back = 1：跳过离当前位置太近的点
  int32_t i = safeN - 1; SafePoint q; if (back) while (i > 0 && jhypot(safe[i].x - S.p.x, safe[i].z - S.p.z) < 8) i--;
  while (i > 0 && edge(safe[i].x, safe[i].z, 20, q)) i--; // 贴着地图边的点不用：送回去马上又出界
  if (i < 0) { i = 0; safe[0] = {S.p.x, S.p.z, yaw()}; } if (edge(safe[i].x, safe[i].z, 20, q)) safe[i] = q; safeN = i + 1; const SafePoint s = safe[i];
  const double time = S.time, tick = S.tick, odo = S.odo, rideT = S.rideT; const bool fin = S.finished; const double seed = S.au.r; S = State{}; S.au.r = seed; S.time = time; S.tick = tick; S.odo = odo; S.rideT = rideT; S.finished = fin; S.wasReady = false; last = LastHit{}; close.has = false; close.n = 0; put(S, s.x, s.z, true, noseDown(*this, s.x, s.z, s.yaw), 0); setMode(S, Mode::Ride); S.riseT = S.time; S.graceT = 2; replaced = true; emit(EventKind::SafePoint, {s.x, s.z}); cut(CutWhy::SafePoint); posed();
}
double Core::rewind(double sec) { // 倒回 sec 秒前（最多约 12 s），返回实际倒回的秒数
  const double t1 = S.time - sec; const State* s = nullptr; while (ringN) { ringAt = (ringAt + kRing - 1) % kRing; ringN--; s = &ring[ringAt]; if (s->time <= t1) break; } if (!s) return 0; const double d = S.time - s->time; S = *s; acc = 0; close.has = false; close.n = 0; remark(); S.spot.early = SpotMark{}; S.graceT = mx(S.graceT, 0.5); emit(EventKind::Rewind, {d}); cut(CutWhy::Rewind); posed(); return d;
}
void Core::save(Snapshot& o) const { o.version = kSnapshotVersion; o.S = S; o.close = close; o.moves = moves; o.wx = wx; o.safeN = safeN; for (int32_t i = 0; i < safeN; i++) o.safe[i] = safe[i]; for (int32_t i = safeN; i < 25; i++) o.safe[i] = SafePoint{}; o.acc = acc; o.style = style; o.assist = assist; }
bool Core::load(const Snapshot& o) { if (o.version != kSnapshotVersion || o.safeN < 0 || o.safeN > 25) return false; S = o.S; close = o.close; moves = o.moves; wx = o.wx; safeN = o.safeN; for (int32_t i = 0; i < safeN; i++) safe[i] = o.safe[i]; acc = o.acc; style = o.style; assist = o.assist; tune(); ringAt = ringN = 0; remark(); cut(CutWhy::Load); posed(); return true; }
} // namespace sbcore
