/* 对外接口和公开状态。公开状态照网页版 index.js 的 _publish、foot.js 的 walkPublish、moves.js 的 publishMove。 */
#include "sbcore/sbcore.h"
#include "core.h"
#include <new>

namespace sbcore {
Sim::Sim(const World& world) : p_(new (std::nothrow) Core(world)) { if (p_) p_->reset(0, 0, false, 0, 0); }
Sim::~Sim() { delete p_; }
void Sim::reset(double x, double z, double speed) { p_->reset(x, z, false, 0, speed); }
void Sim::reset(double x, double z, double heading, double speed) { p_->reset(x, z, true, heading, speed); }
void Sim::start(double speed) { p_->startRide(speed); }
void Core::startRide(double speed) { if (is(S, Mode::Ready)) { setMode(S, Mode::Ride); S.modeT = 0; S.v = mul(S.t, speed); emit(EventKind::Start); } }
void Sim::finish() { p_->S.finished = true; p_->emit(EventKind::Finish, {p_->S.time}); }
bool Sim::setStyle(Style s, bool force) { return p_->setStyle(code(s), force); }
void Sim::setAssist(Assist a) { p_->assist = code(a) >= 0 && code(a) <= 2 ? code(a) : 1; p_->tune(); }
void Sim::setGoofy(bool on) { p_->P.goofy = on; p_->tune(); }
void Sim::setWeather(const Weather& w) { p_->weather = w; }
void Sim::setMoves(const MoveChoice& c) { p_->setMoves(c); }
void Core::setMoves(const MoveChoice& c) {
  MoveSet& M = moves; const MoveSet old = M; M = MoveSet{}; M.on = true; M.scout = c.scout; for (int32_t i = 0; i < kMoveCount; i++) { M.owned[i] = c.owned && c.owned[i]; M.fav[i] = c.favourite && c.favourite[i]; M.off[i] = c.off && c.off[i]; M.fresh[i] = old.fresh[i] || (M.owned[i] && ((old.on && !old.owned[i]) || (c.fresh && c.fresh[i]))); if (M.owned[i] && !kMoves[i].starter) M.more[kMoves[i].style]++; }
}
void Sim::clearMoves() { p_->clearMoves(); }
void Core::clearMoves() { autoDrop(*this, S); moves = MoveSet{}; MoveMind& m = S.mo; m.offerN = 0; m.a = m.b = OfferState{}; }
void Sim::setScene(const Scene& s) { p_->lesson = s.lesson; p_->inRun = s.run; p_->crowded = s.busy; p_->act = s.act >= 0 ? s.act : -1; p_->spotOn = s.spot; }
void Sim::setAutoSlow(bool on) { p_->autoSlow = on; }
void Sim::setHitFall(bool on) { p_->hitFall = on; }
void Sim::setAuto(const AutoOptions& o) { const double v[6] = {o.on ? 1.0 : 0.0, clampv(std::isfinite(o.amount) ? o.amount : 1, 0, 1), o.often ? 1.0 : 0.0, o.revert ? 1.0 : 0.0, double(o.inRun), o.seed ? double(o.seed) : -1.0}; p_->setAuto(v); }
void Core::setAuto(const double (&o)[6]) { for (int32_t k = 0; k < 6; k++) if (k < 5 || o[k] >= 0) autoOpt[k] = o[k]; /* 没给种子就留着上次的，下次 reset 还用它 */ tune(); if (o[5] >= 0) S.au.r = o[5]; if (!autoOn(*this)) autoDrop(*this, S); }
void Sim::setLookTarget(bool on, double x, double z) { p_->hasLook = on; p_->lookX = x; p_->lookZ = z; }
Board Sim::boardLift(int32_t id, const Vec3* pts, int32_t n, double speed, double along) { return p_->boardLift(id, pts, n, speed, along); }
bool Sim::exitLift(bool force) { const bool r = p_->exitLift(force); p_->posed(); return r; }
void Sim::crash(Cause kind, Cause why, double impulse) { p_->crash(kind, impulse, p_->S.v, why); }
void Sim::step(const Input& in) { p_->sub(p_->P.step, in); p_->posed(); }
int32_t Sim::advance(double dt, const Input& in, Frame& f) {
  Core& c = *p_; const double h = c.P.step; c.acc += clampv(std::isfinite(dt) ? dt : 0, 0, 0.25); int32_t k = 0; while (c.acc >= h - 1e-9) { c.acc -= h; if (!(c.acc >= h - 1e-9)) { if (k) view(f.prev); else f.prev = f.cur; } c.sub(h, in); c.posed(); k++; }
  if (c.acc < 1e-9) c.acc = 0; f.alpha = c.acc / h; f.steps = k; if (k) view(f.cur); return k;
}
const State& Sim::state() const { return p_->S; }
int32_t Sim::eventCount() const { return p_->evN; }
const Event& Sim::event(int32_t i) const { return p_->ev[i]; }
int64_t Sim::eventsLost() const { return p_->evLost; }
void Sim::clearEvents() { p_->evN = 0; }
void Sim::save(Snapshot& s) const { p_->save(s); }
bool Sim::load(const Snapshot& s) { return p_->load(s); }
double Sim::rewind(double sec) { return p_->rewind(sec); }
void Sim::toSafePoint(bool skipNear) { p_->toSafePoint(skipNear ? 1 : 0); }
void Sim::teleport(double x, double z, double yaw) { p_->addSafe(x, z, yaw); p_->toSafePoint(0); p_->ringN = 0; }
void Sim::setRecording(bool on) { p_->rec = on; if (!on) p_->ringN = 0; }
bool Sim::overflowed() const { return p_->overflow; }
bool Sim::predictLanding(const World& w, const Vec3& com, const Vec3& vel, Landing& out) { if (!std::isfinite(com.x + com.y + com.z + vel.x + vel.y + vel.z)) return false; const Params P; out = landSpotOf(w, P.g, vel, com); return true; }

void Sim::view(View& o) const {
  const Core& c = *p_; const State& S = c.S; const Params& P = c.P; const auto& B = P.body; const bool ride = isRide(S), air = is(S, Mode::Air), hike = is(S, Mode::Hike), ground = ride || is(S, Mode::Ready) || hike || is(S, Mode::Lift); o = View{};
  o.mode = static_cast<Mode>(S.mode); o.finished = S.finished; o.tick = tickOf(S); o.time = S.time; o.cut = c.cuts; o.pos = S.pose.p; o.vel = S.v; o.quat = S.pose.q; o.com = S.pose.s;
  o.angVel = air || is(S, Mode::Crash) || is(S, Mode::Getup) ? S.om : mul(S.n, -S.w); o.edge = air ? 0 : S.th; o.slip = ground && S.sp > 0.5 ? S.beta : 0;
  o.carve = S.sp > 1.5 && is(S, Mode::Ride) ? smooth(10 * DEG, 1.5 * DEG, std::fabs(S.beta)) * smooth(5 * DEG, 14 * DEG, std::fabs(S.th)) * (S.N > 0 ? 1 : 0) * smooth(0.03, 0.09, std::fabs(S.aP) / (S.sp * S.sp) * P.board.sidecut * jcos(S.th)) : 0; // 弧线远比刃的几何弧线直，说明没咬住
  o.switchStance = S.dir < 0; o.autoSwitch = S.dir < 0 && S.au.sw > 0; o.footFront = kStance[c.style][0]; o.footRear = kStance[c.style][1]; o.footWidth = kStance[c.style][2]; o.leanFore = air ? 0 : S.zeta; o.leanSide = air ? 0 : S.phi; o.scrub = S.guard.has ? S.guard.show : 0;
  { const double leg = air ? S.legB.y : ride ? S.h / mx(0.5, jcos(S.phi)) : is(S, Mode::Crash) ? len(S.legB) : 0.9; o.compress = clampv(1 - (leg + S.sO - B.legMin) / (B.legStand - B.legMin), 0, 1); } o.gForce = S.g2;
  if (air) { const AirState& a = S.air; o.inAir = true; o.airTime = a.t; o.airHeight = mx(0, S.p.y - c.T.height(S.p.x, S.p.z)); o.spin = a.spin; o.flip = a.flip; o.roll = a.roll; o.grab = a.grab; o.tuck = S.tuck; if (S.pred.has) { o.hasLanding = true; o.landing = V(S.pred.x, S.pred.y, S.pred.z); o.landingIn = mx(0, S.pred.t - a.t); } }
  const double N = ride ? S.N : air || is(S, Mode::Crash) ? 0 : B.mass * P.g; double nz = 0, tl = 0, al = 1e-6; for (int32_t i = 0; i < kSeg; i++) { al += S.seg[i].N; if (i >= kSeg * 2 / 3.0) nz += S.seg[i].N; if (i < kSeg / 3.0) tl += S.seg[i].N; }
  { const double t = smooth(-6 * DEG, 6 * DEG, S.th), right = N > 0 ? t : 0, left = N > 0 ? 1 - t : 0, f = clampv(N / (B.mass * P.g), 0, 1); o.nose = clampv(nz / al * 2, 0, 1) * f; o.tail = clampv(tl / al * 2, 0, 1) * f; o.toe = P.goofy ? left : right; o.heel = P.goofy ? right : left; o.load = N; if (S.pk != 0) { const double e = clampv(std::fabs(S.pk), 0, 1); o.nose = lerp(o.nose, S.pk > 0 ? f : 0, e); o.tail = lerp(o.tail, S.pk < 0 ? f : 0, e); } }
  { const SnowState& sn = S.sn; const Vec3 r = cross(S.t, S.n); const double vr = dot(S.v, r), sb = std::fabs(jsin(S.beta)), len1 = P.board.effEdge * sb + P.board.waist * 0.5, rate = S.N > 0 && sn.has && ground ? (sn.depth > 0.03 ? sn.rhop : sn.rho) * S.e * len1 * S.sp * (0.12 + 0.88 * sb) * 0.5 : 0, sd = std::fabs(vr) > 0.3 ? sgn(vr) : orOne(-sgn(S.th)); o.sprayRate = mn(rate, 60); o.sprayDir = norm(add(add(mul(S.v, 0.5 / mx(1, S.sp)), mul(r, sd * 0.7)), mul(S.n, 0.55))); o.spraySide = sd; }
  o.penetration = ride ? S.e : 0; if (S.crash.has) { const CrashState& q = S.crash; o.crash.on = true; o.crash.kind = static_cast<Cause>(q.kind); o.crash.why = static_cast<Cause>(q.why); o.crash.impulse = q.impulse; o.crash.t = q.t; o.crash.speed = q.speed; o.crash.side = q.side; o.crash.dir = q.dir; }
  o.speed = S.sp; o.lookYaw = S.look.yaw; o.lookPitch = S.look.pitch; o.surface = static_cast<SurfKind>(S.surf); o.normal = air ? c.T.normal(S.p.x, S.p.z) : hike ? S.gn : S.n; o.heading = jatan2(S.t.x, -S.t.z); o.charge = S.charge; o.windSpin = S.wind; o.windFlip = S.windF; o.catchRisk = is(S, Mode::Ride) ? S.catchRisk : 0; o.dive = S.dive; o.fast = S.fast; o.hand = S.hand > 0; o.balance = S.bal; o.brake = S.brk; o.crouch = ride ? S.sl : S.leg0; o.radius = S.sp > 1 && std::fabs(S.aP) > 0.3 ? S.sp * S.sp / S.aP : kInf;
  if (is(S, Mode::Skate)) { o.skate = true; o.skatePhase = S.drv.ph; o.skatePush = S.drv.ph < 0.5 && S.skateF > 0; } if (S.drv.kind && ride && S.drv.on > 0.05) { const Drive k = static_cast<Drive>(S.drv.kind); o.pump.on = true; o.pump.kind = k; o.pump.phase = k == Drive::Tuck ? 0 : S.drv.ph; o.pump.power = clampv(S.drv.on, 0, 1); o.pump.side = k == Drive::Pump ? S.drv.side : 0; }
  o.hint = (ride || is(S, Mode::Ready)) && S.hintT > 0 && !S.finished ? Hint::Walk : Hint::None;
  if (hike && S.wk.has) { const WalkState& k = S.wk; HikeView& w = o.hike; const Foot ph = static_cast<Foot>(k.ph); w.on = true; w.u = ph == Foot::Walk ? 0 : mn(1, k.t / k.span); w.speed = S.hikeV; w.strap = ph == Foot::Walk ? 0 : 1 - w.u; w.ph = ph; w.run = ph == Foot::Enter && k.run; w.gait = static_cast<Gait>(k.gait); w.phase = k.phase; w.face = k.face; w.up = jatan(k.up); w.air = k.air; w.vy = k.air ? k.vy : 0; w.airT = k.air ? k.airT : 0; w.slide = k.slide != 0; w.land = k.land; w.foot = k.foot; w.hasBoard = k.bd.has; w.boardPos = k.bd.p; w.boardQuat = k.bd.q; o.hint = k.tell > 0 ? Hint::Safe : ph == Foot::Walk && k.hintT > 0 && !k.air ? Hint::Board : Hint::None; }
  if (is(S, Mode::Lift) && S.lift.has) { o.onLift = true; o.liftId = S.lift.id; o.liftD = S.lift.d; } o.waiting = !S.wasReady; o.odometer = S.odo; o.revert = S.rev.has; o.revertT = S.rev.has ? mn(1, S.rev.t / S.rev.T) : 0; o.revertDir = S.rev.has ? sgn(S.rev.arc) : 0; o.rearOut = S.rear; o.upT = is(S, Mode::Getup) ? S.modeT / S.up.span : 0; { const LastHit& h = c.last; if (h.on) { o.hit.on = true; o.hit.fell = h.fell; o.hit.kind = static_cast<Cause>(h.kind); o.hit.nx = h.nx; o.hit.nz = h.nz; o.hit.v = h.v; o.hit.t = S.time - h.at; } } o.netDepth = netDepth(S); { const Wind w = c.windAt(S); o.windX = w.x; o.windZ = w.z; }
  const double t = S.time; o.pipe = t - S.pipeT < 0.1; o.style = static_cast<Style>(c.style); { const AheadState& H = S.mo.ahead; if (H.has && t < H.until && is(S, Mode::Ride)) { const double dx = H.x - S.p.x, dz = H.z - S.p.z; o.hasAhead = true; o.ahead = V(H.x, H.y, H.z); o.aheadAir = H.T; o.aheadDist = jhypot(dx, dz); o.aheadSide = jatan2(dx * -S.v.z + dz * S.v.x, dx * S.v.x + dz * S.v.z); } }
  o.spots = S.spot.n; o.focus = -1; for (int32_t i = 0; i < kSpotSeen; i++) { const SpotSeen& q = S.spot.v[i]; SpotView& v = o.spot[i]; const bool on = q.state == code(SpotState::Ready); const double gone = t - q.at; v.id = static_cast<int32_t>(q.id); v.state = static_cast<SpotState>(q.state); v.why = static_cast<SpotWhy>(q.why); v.dist = q.dist; v.side = q.side; v.t = on ? q.t - gone : -1; v.left = on ? mx(0, q.left - gone) : -1; v.q = static_cast<int32_t>(q.q); v.e = static_cast<int32_t>(q.e); v.glide = q.glide; v.open = on ? 0 : q.open >= 0 ? mx(0.01, q.open - gone) : -1; if (i < S.spot.n && q.id == S.spot.focus.id) o.focus = i; }
  o.offers = S.mo.offerN; for (int32_t i = 0; i < o.offers; i++) { const OfferState& q = i ? S.mo.b : S.mo.a; o.offer[i] = {q.slot, q.id, q.at - t, mx(q.lead, 0.05), q.tier, static_cast<Why>(q.why)}; }
  o.armed = S.mo.arm; o.twist = o.mode == Mode::Air ? S.adj.yaw : 0; o.press = S.prs; o.overPress = mn(1, S.overP / P.press.slip / (c.A.icy != 0 && S.sn.has && S.sn.H > 1e10 ? P.press.chatA : 1));
  if (S.mv.has) { const MoveState& m = S.mv; MoveView& v = o.move; v.on = true; v.id = m.id; v.style = static_cast<Style>(m.style); v.air = m.air || (m.fix && kMoves[m.id].g.act == Act::Hop); v.phase = m.phase; v.stage = static_cast<Stage>(m.stage); v.dir = m.dir; v.turns = m.turns; v.dur = m.dur; v.perfect = m.perfect; v.chain = m.chain; v.cut[0] = m.cut[0]; v.cut[1] = m.cut[1]; v.side = m.side; v.small_ = m.little; if (m.hasGrab) { v.grabId = m.grabId; v.grabT = t - m.grabAt; } v.hasHand = m.hasHand; v.hand = m.hand; v.amount = m.amt != 0 ? m.amt : 1; } else autoView(c, S, o.move);
}
} // namespace sbcore
