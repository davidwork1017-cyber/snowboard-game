/* 自动小动作：平稳滑行、玩家没在做动作时，核心自己挑一个小动作做。照网页版 auto.js。
   状态全在 S.au。不发提示、不计分、不改玩家的操作；只有平花转半圈的半秒里舵先放平、键先记着。 */
#include "core.h"
#include "sbcore/sbcore.h"

namespace sbcore {
namespace {
namespace W_ = autowhen;
static_assert(kAutoRows <= kAutoCap, "automoves table is longer than the state can hold");
constexpr double GO = 0.54, SINK = 0.18, SUB = 1.0 / 240; // 转半圈用多久、转之前先沉多久 s
using Auto = AutoState;
double next(Auto& A) { Rng q(static_cast<uint32_t>(static_cast<int64_t>(A.r))); const double v = q.next(); A.r = static_cast<double>(q.a); return v; }
double among(Auto& A, const double (&r)[2]) { return r[0] + (r[1] - r[0]) * next(A); }
double whole(Auto& A, const double (&r)[2]) { return r[0] + std::floor((r[1] - r[0] + 1) * next(A)); }
using Tune = decltype(Params::autoV);
/* 摸雪的门槛放低几成：快的时候不放，慢下来弯压不深，按速度放低 */
double ease(const Tune& P, double v) { return 1 - clampv((v - P.easeV[0]) / (P.easeV[1] - P.easeV[0]), 0, 1); }
double need(const Tune& P, const AutoRow& r, double v) { return r.own ? lerp(r.hold, P.easeHold, ease(P, v)) : r.hold; }
/* 这次做多大。慢的弯摸雪，幅度从中间往上抽 */
double deep(Auto& A, const Tune& P, const AutoRow& r, double v) { const double m = among(A, r.amount); return r.own ? lerp(m, mx(m, P.easeAmt + (1 - P.easeAmt) * (m - r.amount[0]) / (r.amount[1] - r.amount[0])), ease(P, v)) : m; }
bool within(double v, const double (&r)[2]) { return v >= r[0] && v <= r[1]; }
double sideOf(const Core& sim, const State& S, double turn) { return sgn(turn) * S.dir * (sim.P.goofy ? -1 : 1); }
/* 侧向力几个 g：雪面一颠就忽大忽小，抹平一点再看 */
void feel(const Core& sim, const State& S, Auto& A) { A.gs += (std::fabs(S.aP) / sim.P.g - A.gs) * (1.0 / 240) / sim.P.autoV.smooth; }
int32_t rowOf(const Auto& A) { return static_cast<int32_t>(A.row); }
const MoveDef& defOf(const Auto& A) { return kMoves[kAuto[rowOf(A)].id]; }
struct Cut { double a, b; };
Cut cutOf(const Auto& A) { const MoveDef& m = defOf(A); Cut c; if (m.air) return {0.24, 0.84}; moveCut(m.g.act, c.a, c.b); return c; }

/* 定下一次什么时候 */
void plan(Core& sim, State& S, bool ok) {
  Auto& A = S.au; const AutoPace& K = kAutoPace[sim.style]; const AutoRow& r = kAuto[rowOf(A)]; for (int32_t k = 0; k < kAutoRows; k++) if (kAuto[k].id == r.id) { A.last = k; break; } if (r.own || A.back != 0) return;
  if (A.left > 0) A.left--; else A.left = whole(A, K.set) - 1; if (A.left > 0) { A.next = S.time + among(A, K.inner); A.restN = 0; } else { A.next = S.time + among(A, K.gap) * (ok ? 1 : sim.P.autoV.retry); A.restN = A.turnN + whole(A, K.rest); }
}
void emitEnd(Core& sim, const State& S, bool ok) {
  const Auto& A = S.au; const AutoRow& r = kAuto[rowOf(A)]; if (ok) sim.emit(EventKind::MoveDone, {double(r.id), double(sim.style), 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, r.spin ? 0.5 : 0.0, 1.0, -1.0}); else sim.emit(EventKind::MoveMiss, {double(r.id), 0.0, A.stage > 0 ? 1.0 : 0.0, 1.0, 1.0, -1.0});
}
/* 收掉：先报完，幅度再用 fade 秒平下来 */
void cut(Core& sim, State& S, bool ok) { Auto& A = S.au; if (A.row < 0 || A.stage == 2) return; emitEnd(sim, S, ok); A.stage = 2; A.phase = mx(A.phase, ok ? cutOf(A).b : A.phase); plan(sim, S, ok); }
/* 舵多半还能稳住 sec 秒吗：离上次换舵还早，照他平时的节奏来得及；或者已经一直没动过了 */
bool lasts(const Core& sim, const State& S, const Auto& A, double sec) { const double d = S.time - A.keyT; return d + sec <= A.beat || d > sim.P.autoV.sure; }
/* 玩家换操作了吗：1 只是舵，2 其他。慢慢推的摇杆不算，和上一次定下来的差得多了才算 */
int32_t watch(const State& S, Auto& A, const Input& i, double steer) {
  int32_t op = 0; const auto d = [&](double& k, double v, double lim, int32_t b) { if (std::fabs(v - k) > lim) { k = v; op |= b; } }; d(A.rs, i.steer, steer, 1); d(A.rc, i.crouch, 0.4, 2); d(A.rb, i.brake, 0.3, 2); d(A.rp, i.press, 0.15, 4); d(A.rj, i.jump || i.spin != 0 || i.flip != 0 ? 1 : 0, 0.5, 2); if (op & 1) { const double e = mn(3, S.time - A.keyT); A.beat = mx(0.2, A.beat + 0.25 * (e < A.beat ? -0.85 : 0.15)); A.keyT = S.time; } if (op) A.opT = S.time; return op;
}
/* 记弯：往哪边、第几个、倾到过多少、什么时候换的刃 */
void turns(const State& S, Auto& A) {
  if (A.spin != 0) A.spunT = S.time; if (S.time - A.spunT < 0.5) return; const double l = std::fabs(S.phi), s = sgn(S.phi) * S.dir; if (l > 0.14 && s != A.side) { A.side = s; A.turnN++; A.turnT = S.time; A.was = A.peak; A.peak = 0; } if (l > A.peak) A.peak = l;
  const bool f = s * A.side < 0 || l < 0.05; if (f && A.flat == 0 && A.peak > 0.2) A.swapT = S.time; A.flat = f ? 1 : 0; A.flatT = l < 0.12 ? A.flatT + SUB : 0;
}
/* 小跳：蹲一下，轻轻蹬离雪面。离地后交给空中那套，落地就收 */
void hopStep(Core& sim, State& S) {
  Auto& A = S.au; const auto& P = sim.P.autoV; const Cut c = cutOf(A); if (A.push < 0) { A.phase = c.a * clampv(A.t / 0.34, 0, 1); if (A.t >= 0.34 && S.pushT <= 0 && S.free < 0.05) { A.push = S.time; S.pushT = 0.4; S.pushK = 0.5; S.popV = P.hop * std::sqrt(A.amt * P.amount); S.leg0 = S.h; } return; }
  A.phase = mn(c.b, A.phase + SUB * 1.2); if (S.time - A.push > 0.3 && S.pushT <= 0) cut(sim, S, true);
}
/* 平花转半圈：和玩家按出来的板头转 180 走同一套受力 */
void spinStep(Core& sim, State& S, Input& i, double dt, bool act, int32_t op) {
  Auto& A = S.au; const Cut c = cutOf(A); if (act) { A.q = i.act; i.act = 0; } if (i.jump) A.hold = 1; if (A.hold != 0) i.jump = true;
  if ((op || act || A.hold != 0) && A.fast == 0) { A.fast = 1; if (A.u < 0.5) A.rev = 1; /* 还没转过一半：转回去更近，也不用倒着拐 */ } if (S.mv.has || S.rev.has) return autoDrop(sim, S);
  const double k = (A.fast != 0 ? 1.7 : 1) / GO; A.u = clampv(A.u + (A.rev != 0 ? -k : k) * dt, 0, 1); i.steer = 0; i.analog = true; const double u = A.u, goal = A.aim;
  A.want = goal * u * u * u * (u * (u * 6 - 15) + 10); A.rate = goal * 30 * u * u * (1 - u) * (1 - u) * (A.rev != 0 ? -k : k); A.phase = lerp(c.a, c.b, u); A.stage = 1;
  if (A.rev != 0 ? A.u <= 0 : A.u >= 1) { A.spin = 0; A.fast = 0; const bool ok = A.rev == 0; A.rev = 0; if (ok) { A.sw = A.back != 0 ? 0 : 1; A.swT = S.time + 3 + 5 * next(A); } cut(sim, S, ok); A.back = 0; }
}
/* 前面 sec 秒（加上 ahead）的路行不行：没有树石，没有台口和坎，不颠。air 离地或转半圈，要求更平 */
bool road(Core& sim, const State& S, double sec, bool air, bool bump = false, bool far = false, double lip = 3, bool hand = false) {
  const auto& P = sim.P.autoV; const double l = orOne(jhypot(S.v.x, S.v.z)), dx = S.v.x / l, dz = S.v.z / l, sum = hand ? sec : sec + P.ahead; if (air && sim.query(S.p.x + dx * l * 0.5, S.p.z + dz * l * 0.5, P.near) > 0) return false;
  if (air) for (int32_t k = 0; k < 2; k++) { const double x = S.p.x + dx * l * 0.8 * k, z = S.p.z + dz * l * 0.8 * k, w = P.wide, h = sim.T.height(x, z), a = sim.T.height(x - dz * w, z + dx * w) - h, b = sim.T.height(x + dz * w, z - dx * w) - h; if (std::fabs(a + b) > 0.3 * w || std::fabs(a - b) > 0.7 * w) return false; } /* 窄道：两侧有坑、有墙，或者正横着走陡坡 */
  const double K = clampv(S.aP / mx(l * l, 9), -0.12, 0.12);
  if ((!hand && !pathClear(sim, S.p.x, S.p.z, dx, dz, l * sum, 0, 1.2)) || (std::fabs(K) > 0.004 && !pathClear(sim, S.p.x, S.p.z, dx, dz, l * sum, K, 1))) return false;
  const double look = mx(lip, sum) * l; { int32_t n = 0; const Kicker* q = sim.T.kickers(n); for (int32_t j = 0; q && j < n; j++) { const double ex = q[j].x - S.p.x, ez = q[j].z - S.p.z, u = ex * dx + ez * dz; if (u > -4 && u < look && std::fabs(ex * dz - ez * dx) < 8) return false; } }
  const Profile& B = profile(sim, S, far ? 4 : 1.85); const double vp = popSpeed(sim.P, S.sp) * 0.96; if (!B.n || rough(B, mn(1.6, sum)) > (air ? 0.2 : hand ? P.handRough : 0.4)) return false; const LineView line{B.s, B.h, B.v, B.n}; Flight f;
  for (int32_t i = 1; i < B.n - 10 && B.t[i] < mx(lip, sum); i++) { if (B.t[i] < sum && B.g[i] > (air ? 0.12 : 0.3)) return false; if (lip > 0 && i % 2 && B.t[i] > 0.2 && B.g[i] < 0.3) { flight(line, i, vp, sim.P.g, f); if (f.t > 0.85 && f.t < 2.3) return false; } }
  if (bump) { bool k = false; for (int32_t i = 4; i < B.n && B.t[i] < 0.8; i += 4) if (B.t[i] > 0.3 && (B.h[i] - B.h[i - 4]) / (B.s[i] - B.s[i - 4]) - (B.h[4] - B.h[0]) / (B.s[4] - B.s[0]) < -0.03) k = true; if (!k) return false; }
  return hand || clearAhead(sim, S, sum, 1.2); // 摸雪时人正在拐开，只看弯着走的那条路
}
void begin(Core& sim, State& S, int32_t k, double side) {
  Auto& A = S.au; const AutoRow& r = kAuto[k]; A.row = k; A.t = 0; A.dur = r.spin ? SINK : among(A, r.dur); A.amt = deep(A, sim.P.autoV, r, S.sp); A.phase = A.env = 0; A.stage = 0; A.s0 = side; A.push = -1; A.air = 0;
  A.dir = A.side != 0 ? A.side : 1; /* 顺着刚拐的弯：前刃弯接背朝前的转，后刃弯接胸朝前的转 */
  sim.emit(EventKind::Move, {double(r.id), double(sim.style), kMoves[r.id].air ? 1.0 : 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, -1.0, 1.0, -1.0});
}
bool hands(int32_t style) { for (const AutoRow& r : kAuto) if (r.own && r.style == style) return true; return false; } // 这个流派有没有够条件就做的
/* busy：手上还有一个浅的在做，只看要不要换成摸雪 */
void hunt(Core& sim, State& S, const Input& i, bool busy) {
  Auto& A = S.au; const auto& P = sim.P.autoV; const double t = S.time, step = P.every / 240; const int32_t own = sim.style; const AutoPace& K = kAutoPace[own]; const double v = S.sp, tilt = std::fabs(S.phi) / DEG, fall = jatan2(jhypot(S.n.x, S.n.z), S.n.y) / DEG, g = A.gs; const bool bent = std::fabs(S.phi) > 0.14;
  const int32_t firm = i.crouch > 0.5 || i.press > 0.5 ? 1 : 0; /* 按着 W 蹲低或者下压：是真想压弯，不是随手拨方向 */ bool any = false, hand = false; /* hand：摸雪的条件够了，这个弯也还没抽过 */ const double into = std::fabs(i.steer) > P.steer ? sgn(i.steer) : 0; for (int32_t k = 0; k < kAutoRows; k++) { const AutoRow& r = kAuto[k]; if (r.style != own) { A.on[k] = 0; continue; } const int32_t w = r.when; const MoveDef& m = kMoves[r.id]; const bool enter = w == W_::Turn && !r.own;
    const double e = r.own && w == W_::Turn && into != 0 && into == A.side && t - A.keyT > P.bend && (i.press > 0.5 || (A.beat >= P.easeBeat[firm] && lasts(sim, S, A, P.easeLast[firm]))) ? ease(P, v) : 0; // 刻滑：已经朝这边拐了一阵，看样子还要拐，就不用等压到底。按着下压的不用看他平时的节奏
    const auto when = [&]() -> bool { switch (w) { case W_::Any: return true; case W_::Straight: case W_::Bump: return A.flatT > 0.8 && std::fabs(i.steer) < 0.25; case W_::Glide: return std::fabs(i.steer) < 0.25 && t - A.keyT > P.idle; case W_::Turn: case W_::Press: return r.own ? (w == W_::Turn || i.press > 0.5) && bent && t - A.turnT > lerp(0.25, P.easeT, e) : into != 0 && sgn(S.phi) * S.dir * into * tilt > -4 && tilt < 0.7 * A.was / DEG; case W_::Late: return bent && t - A.turnT > 0.5 && std::fabs(S.phi) < 0.85 * A.peak; case W_::Swap: return t - A.swapT < 0.12; case W_::Between: return A.flatT > 0.1 && t - A.swapT < 2.5; default: return S.brk > 0.3; } };
    const bool ok = (w == W_::Slow || i.brake < 0.2) && within(v, r.v) && (enter ? A.was / DEG >= r.lean[0] : g >= lerp(r.g[0], P.easeG, e) && g <= r.g[1] && tilt >= lerp(r.lean[0], P.easeLean, e) && tilt <= r.lean[1]) && within(fall, r.slope) && (!r.snow || (r.snow == 1 ? S.loose < 0.4 : S.loose > 0.55)) && when() && !(!m.air && m.g.act == Act::Arc && m.g.side != 0 && !(w == W_::Glide && A.side == 0) /* 还没拐过弯，两边都行 */ && sideOf(sim, S, enter ? into : A.side) != m.g.side);
    A.on[k] = ok ? A.on[k] + step : 0; if (ok && A.on[k] >= need(P, r, v)) { any = true; if (r.own && A.rollN != A.turnN) hand = true; } }
  const bool loose = std::fabs(i.steer) < 0.1 && t - A.keyT > P.after && tilt <= P.flat, /* 松开方向、板也放平了 */ back = A.sw != 0 && S.dir < 0 && t > A.swT; if (!any && !back) return;
  if (S.rev.has || S.rear > 0 || sim.lesson || sim.crowded || spotSoon(S) /* 地点就在跟前：手别占着 */ || S.finished || (sim.inRun && P.scene == 0 && !back) || v < P.speed || S.graceT > 0 || t - S.landT < P.land || S.hand > 0 || S.bal < (hand ? P.handBal : 0.6) || S.held || S.pushT > 0 || S.popT > 0 || S.gut.has || S.esc.has || fall > P.slope / DEG || S.mo.offerN || (S.mo.pend.has && t - S.mo.pend.t < 0.2) || S.mo.queue.has || (!hand && (t - S.mo.chainT < 1.5 || t - S.mo.calm < 1.5)) || (S.guard.has && S.guard.ttc < (hand ? 1 : 2))) return;
  const bool steady = t - A.opT > P.calm, rest = A.left > 0 || A.turnN >= A.restN || t > A.next + K.gap[1], due = t >= A.next && rest, first = A.last < 0, idle = t >= A.next + (first || A.left > 0 ? 0 : K.glide); /* 松着手滑的：不看弯，多等一会儿 */
  if (back && !busy) { const bool late = t > A.swT + 5; /* 先等松开方向、滑得慢的时候；等久了放宽 */ if (v > 2.5 && (late ? steady && fall < 20 && tilt < 14 && v < 10 : loose && fall < 14 && v < 8)) { int32_t k = 0; while (k < kAutoRows - 1 && !kAuto[k].spin) k++; if (road(sim, S, 1.6, true)) { A.back = 1; begin(sim, S, k, S.au.side); } } return; }
  /* 摸雪：每个够深的弯抽一次签 */
  const int32_t often = P.often > 0 ? 0 : 1; for (int32_t k = 0; k < kAutoRows; k++) { const AutoRow& r = kAuto[k]; if (!r.own || r.style != own || A.on[k] < need(P, r, v) || A.on[k] <= 0 || A.rollN == A.turnN) continue; if ((A.beat < P.graze[firm] && !(i.press > 0.5)) || std::fabs(S.phi) < A.peak * P.handUp /* 已经在起来了，弯快完了 */ || !road(sim, S, P.handAhead, false, false, false, 0, true)) return; /* 这会儿不行就再等等，不算抽过 */ A.rollN = A.turnN; A.deepN++; if (A.deepN < r.every[often][0] || next(A) * (r.every[often][1] + 1 - A.deepN) >= 1) return; A.deepN = 0; if (busy && kAuto[rowOf(A)].id == r.id && A.stage < 2) { const double m = deep(A, P, r, v); A.env *= mn(1, A.amt / m); A.amt = m; A.row = k; } /* 手已经垂着了，直接再放低，不用收了重来 */ else if (busy) { cut(sim, S, true); A.pend = k + 1; } else begin(sim, S, k, S.au.side); return; }
  const bool turn = P.revert > 0 && (due || !first) && S.dir > 0 && !(i.press > 0.15) && loose && i.push <= 0.1 && i.brake <= 0.05 && t - A.spunT > P.apart;
  if (busy || !(due || idle || turn) || i.press > 0.15) return; /* 按着下压时只摸雪，别的不做 */ int32_t list[kAutoRows], n = 0, pick = -1; double sum = 0;
  const auto fits = [&](int32_t k) { const AutoRow& r = kAuto[k]; return road(sim, S, r.spin ? 3 : r.dur[1], r.hop || r.spin, r.when == W_::Bump, r.spin, r.when == W_::Glide ? 1 : 3); }; /* 松着手滑的都很短，只看做完再加一秒的路，不然起伏多的地方一直不做 */
  for (int32_t k = 0; k < kAutoRows; k++) { const AutoRow& r = kAuto[k]; const int32_t w = r.when; if (r.own || r.style != own || !(A.on[k] > 0) || A.on[k] < r.hold || (A.last >= 0 && kAuto[static_cast<int32_t>(A.last)].id == r.id)) continue; if (often && hands(own) && (r.id == moves::toe_drag || r.id == moves::heel_drag) && A.turnN != 0 && A.turnN - A.rollN < 4 && t - A.turnT < P.bent) continue; /* 偶尔摸的时候，刚拐过大弯就不再另外抬手 */
    if (r.spin) { if (!turn || (sim.inRun && P.scene < 2) || std::fabs(S.beta) > 0.1) continue; if (first) { if (fits(k)) list[n++] = k; continue; } list[0] = k; n = 1; sum = r.w; break; } /* 能转半圈的时候少，来了就先转 */
    if (!(w == W_::Glide ? idle : due) || ((w == W_::Straight || w == W_::Bump || w == W_::Glide || w == W_::Any) && !steady) || !lasts(sim, S, A, P.least)) continue; if ((r.hop && sim.inRun && P.scene < 2) || (first && !fits(k))) continue; list[n++] = k; sum += r.w; }
  if (!n) return; double x = next(A) * sum; if (first) pick = list[static_cast<uint32_t>(A.r) % static_cast<uint32_t>(n)]; /* 第一个：路都看过了，能做的几种不看权重轮着来，挨着的种子正好错开 */ else for (int32_t q = 0; q < n; q++) { pick = list[q]; if ((x -= kAuto[pick].w) < 0) break; }
  if (first || fits(pick)) begin(sim, S, pick, kAuto[pick].when == W_::Turn ? into : A.side != 0 ? A.side : (kMoves[kAuto[pick].id].air ? 0 : kMoves[kAuto[pick].id].g.side) * sideOf(sim, S, 1));
}
} // namespace

bool autoOn(const Core& sim) { return sim.P.autoV.on > 0 && sim.moves.on; }
/* 立刻腾出位置：玩家自己的动作要开始，或者摔了、换了模式 */
void autoDrop(Core& sim, State& S) { Auto& A = S.au; if (A.row < 0) return; if (A.stage < 2) { emitEnd(sim, S, false); plan(sim, S, false); } A.row = -1; A.stage = 0; A.env = A.low = A.pk = 0; A.spin = A.air = 0; A.push = -1; }

/* 重新开始滑（起身、下缆车、上板）：第一个等多久重新抽，做什么也重新挑。起步和送回用的是新状态，不用调 */
void autoRest(State& S) { Auto& A = S.au; A.next = A.last = -1; A.left = A.restN = 0; }

/* 每个子步，在玩家的动作之前：看玩家有没有新操作，推进正在做的 */
void autoPre(Core& sim, State& S, Input& i, double dt) {
  Auto& A = S.au; const auto& P = sim.P.autoV; const int32_t op = watch(S, A, i, P.steer); feel(sim, S, A); turns(S, A);
  if (A.tap > 0 && is(S, Mode::Ride)) { if (S.mv.has || i.jump) A.tap = 0; else { i.jump = true; A.tap = mx(0, A.tap - dt); } } // 小跳的空中点过一下跳：落地补上
  if (A.q != 0 && A.spin == 0) { i.act = static_cast<int32_t>(A.q); A.q = 0; S.mo.act = 0; } if (A.hold != 0 && A.spin == 0) A.hold = 0;
  if (A.pend != 0 && (S.mv.has || A.turnN != A.rollN)) A.pend = 0; if (A.row < 0 && A.pend != 0) { const int32_t k = static_cast<int32_t>(A.pend) - 1; A.pend = 0; begin(sim, S, k, S.au.side); }
  if (A.row < 0) { A.low = A.pk = 0; return; }
  const AutoRow& r = kAuto[rowOf(A)]; const bool act = i.act && i.act != S.mo.act; const Cut c = cutOf(A); A.t += dt;
  if (A.spin != 0) return spinStep(sim, S, i, dt, act, op);
  if (act || S.mv.has) return autoDrop(sim, S);
  const bool bent = r.when == W_::Turn || r.when == W_::Late || r.when == W_::Press; const bool flip = i.steer * A.s0 < -0.1; if (A.stage < 2 && ((op & 2) || ((op & 4) && !r.own) /* 摸着雪时压得更深、松一点都不用起来 */ || ((op & 1) && (!bent || flip)) || S.mo.offerN || S.finished || S.rev.has)) cut(sim, S, r.own && op == 1);
  if (r.eyes && A.stage < 2 && (S.sp > r.v[1] || (static_cast<int64_t>(S.tick) % static_cast<int64_t>(P.every) == 0 && !road(sim, S, P.eyes, false, false, false, 0)))) cut(sim, S, false); // 头转开的：路上一有情况就看回来
  if (A.stage < 2) {
    A.env = mn(1, A.env + dt / P.rise); A.stage = A.env < 1 ? 0 : 1;
    if (bent && A.t > (r.own ? P.rise : 0.6 /* 刚入弯时身子还没压过来 */) && (A.side != A.s0 || (!r.own && A.gs < r.g[0] * 0.6) || (r.own && std::fabs(S.phi) < A.peak * P.leave))) cut(sim, S, true); // 弯拐完了，跟着收
    else if (r.hop) hopStep(sim, S); else { A.phase = mx(A.phase, A.t < P.rise ? c.a * A.t / P.rise : lerp(c.a, c.b, clampv((A.t - P.rise) / mx(0.1, A.dur - P.rise), 0, r.own ? 0.6 : 1))); if (A.t >= A.dur && !r.own) { if (r.spin) { /* 转完板要正对前进方向：起步时差的角补进去，再扣掉停不住多转的那一点 */ const double x = S.t.x * S.dir, z = S.t.z * S.dir; A.aim = A.dir * (kPi - P.over) + clampv(jatan2(x * S.v.z - z * S.v.x, x * S.v.x + z * S.v.z), -0.4, 0.4); A.spin = 1; A.psi = A.u = A.rev = A.fast = 0; } else cut(sim, S, true); } }
  }
  if (A.stage == 2) { A.env -= dt / P.fade; A.phase = mn(1, A.phase + dt / P.fade * (1 - c.b)); if (A.env <= 0) { A.row = -1; A.stage = 0; A.env = A.low = A.pk = 0; return; } }
  const double k = P.amount * A.amt * (A.env * A.env * (3 - 2 * A.env)); A.low = r.low * (r.own ? lerp(P.crouch, P.easeLow, ease(P, S.sp)) : P.crouch) * k; A.pk = r.press * P.press * k;
}
/* 空中每个子步（只有自己的小跳，或者做到一半被雪面颠起来） */
void autoAir(Core& sim, State& S, const Input& i, double dt) {
  Auto& A = S.au; watch(S, A, i, sim.P.autoV.steer); if (i.jump && A.air != 0) A.tap = 0.06; if (A.row < 0) return; if (!kAuto[rowOf(A)].hop || A.push < 0 || (i.act && i.act != S.mo.act) || S.air.t > 0.6) return autoDrop(sim, S); A.air = 1; A.stage = 1; A.t += dt; A.phase = mn(cutOf(A).b, A.phase + dt * 2);
}
/* 在玩家的动作之后：转半圈时要的受力；轮到了就开始一个 */
void autoPost(Core& sim, State& S, const Input& i) {
  Auto& A = S.au; if (A.next < 0) { A.next = S.time + among(A, sim.P.autoV.first); if (A.sw != 0) A.swT = mx(A.swT, A.next); } if (S.mv.has) { if (A.row >= 0) autoDrop(sim, S); return; }
  if (A.spin != 0) { MoveGround& m = S.mg; m = MoveGround{}; m.has = true; m.flat = true; m.g = 0.3; m.low = 0.25; m.pk = A.u < 0.92 ? 1 : 0; m.hasYaw = true; m.yawWant = A.want; m.yawRate = A.rate; return; }
  if (tickOf(S) % static_cast<int64_t>(sim.P.autoV.every) != 0 || !is(S, Mode::Ride)) return; if (S.rev.has) A.next = mx(A.next, S.time + 3); if (A.sw != 0 && S.dir > 0) A.sw = 0; /* 玩家自己转回来了 */ if (A.row >= 0 && (kAuto[rowOf(A)].own || !hands(sim.style))) return; hunt(sim, S, i, A.row >= 0);
}
/* 公开状态：和玩家的动作同一个格式 */
void autoView(const Core& sim, const State& S, MoveView& v) {
  const Auto& A = S.au; if (A.row < 0) return; const AutoRow& r = kAuto[rowOf(A)]; const MoveDef& m = kMoves[r.id]; const Cut c = cutOf(A); v.on = true; v.id = r.id; v.style = static_cast<Style>(sim.style); v.air = m.air; v.phase = A.phase; v.stage = static_cast<Stage>(static_cast<int32_t>(A.stage)); v.dir = A.dir; v.turns = r.spin ? 0.5 : 0; v.dur = r.spin ? A.dur + GO : A.dur;
  v.cut[0] = c.a; v.cut[1] = c.b; v.side = m.air ? 0 : sideOf(sim, S, A.s0 != 0 ? A.s0 : 1); v.small_ = true; v.auto_ = true; v.amount = clampv(sim.P.autoV.amount * A.amt * (A.spin != 0 ? 1 : A.env), 0, 1);
}
} // namespace sbcore
