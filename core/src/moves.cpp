/* Q / E 动作：什么时候给提示、按下后怎么做完。照网页版 moves.js。
   没有调用 setMoves 之前（moves.on 为假）整套不开。 */
#include "core.h"

namespace sbcore {
namespace {
namespace M_ = moves;
namespace pace {
constexpr int32_t every = 16, again = 4;
constexpr double wall = 0.54, slip = 0.9, late = 0.25, hold = 0.5, life = 1.5, lead = 0.9, press = 0.15, crouch = 0.3, perfect = 0.12, chain = 0.6, after = 1.5, dodge = 1.4, fly = 2, brisk = 5, dry = 3.5;
} // namespace pace
enum { kJump = 0, kSnow = 1, kFly = 2 }; // ComboRow::where
enum { kQ = 1, kE = 2, kPendWall = 1, kPendLip = 2, kPendSpot = 3 };
constexpr int32_t kBorrow[3][5] = {{}, {M_::indy, M_::melon, M_::toe_drag, M_::heel_drag, M_::press_nose}, {M_::sp180, M_::swap, M_::sp360, M_::press_tail, M_::deep}}; // 本流派没有合适动作时，从这里借小动作
constexpr double ARCLIFT = 0.12, NOVICEV = 5.5, LOOP = 12.5 * DEG, STEEP = 0.6, POPS[4] = {1.14, 0.8, 0.45, 0.2}, TURN[3] = {0.4, 0.65, 0.9}, WALLK = 0.92, WALLN = 0.8, SHORT = 0.3;
/* 树石已经在跟前：照现在的弯走，或者往左、直走、往右，有一个方向马上要撞。这时给提示，玩家半秒里一换方向就得换成“闪开” */
bool treeNear(Core& sim, const State& S) { const double w = mn(1, 1 - (S.time - S.mo.lastOffer - pace::dry) / 5); /* 越久没提示，看得越近 */ if (w <= 0) return false; LookOut see; lookOut(sim, S, see); if (see.at(or0(S.aP)).t <= (pace::dodge + pace::hold) * w) return true; for (const double k : {-0.5, 0.0, 0.5}) if (see.at(k * sim.P.g).t <= pace::dodge * w) return true; return false; }

/* 一次最多两条提示 */
/* 提示的疏密，数在 params.h 的 tips 里；上课时用 tips.lesson */
struct Tips { double small, gap[3], home[3], flat[3], must[2], drop, big, rest, dry, tired, idle, wait; };
template <class Q> Tips tipsFrom(const Q& q) { return {q.small, {q.gap[0], q.gap[1], q.gap[2]}, {q.home[0], q.home[1], q.home[2]}, {q.flat[0], q.flat[1], q.flat[2]}, {q.must[0], q.must[1]}, q.drop, q.big, q.rest, q.dry != 0 ? q.dry : kInf, q.tired, q.idle, q.wait}; }
/* 正在上课：计分活动也报 lesson，但带着活动编号，不算；这一步要用地点的，也不算 */
bool teach(const Core& sim) { return sim.lesson && !(sim.act >= 0) && !sim.spotOn; }
Tips tipsOf(const Core& sim) { return teach(sim) ? tipsFrom(sim.P.tips.lesson) : tipsFrom(sim.P.tips); }
} // namespace
/* 给不给提示：上课才给，平时和计分活动里只有固定的地点（spot.cpp）。tips.free 打开是照老样子到处都给，那时地点不给 */
bool wide(const Core& sim) { return teach(sim) || sim.P.tips.free > 0; }
namespace {
struct Offers { int32_t n = 0; OfferState v[2]; void add(const OfferState& o) { if (n < 2) v[n++] = o; } };
OfferState& at(MoveMind& m, int32_t i) { return i ? m.b : m.a; }
const OfferState& at(const MoveMind& m, int32_t i) { return i ? m.b : m.a; }
void setOffers(MoveMind& m, const Offers& L) { m.offerN = L.n; m.a = L.n > 0 ? L.v[0] : OfferState{}; m.b = L.n > 1 ? L.v[1] : OfferState{}; }
Offers pendList(const PendState& p) { Offers L; if (p.n > 0) L.add(p.a); if (p.n > 1) L.add(p.b); return L; }
const MoveDef& def(int32_t id) { return kMoves[id]; }
struct Dir { double x, z, l; };
Dir PATH(const State& S) { const double l = orOne(jhypot(S.v.x, S.v.z)); return {S.v.x / l, S.v.z / l, l}; }
double phiAbs(const State& S) { return std::fabs(S.phi); }
bool icy(const State& S) { return surfIs(S, SurfKind::Ice) || surfIs(S, SurfKind::Lake); }
double snowDepth(const State& S) { return S.sn.has ? S.sn.depth : 0; }

/* ---------- 从已解锁的动作里挑 ---------- */
/* 越大越优先，刚做过的往后排，常用的靠前，刚解锁还没做过的最前。同分按总表顺序 */
double rank(const Core& sim, const State& S, int32_t id) {
  const MoveSet& M = sim.moves; const MoveMind& mo = S.mo; int32_t i = mo.histN - 1; while (i >= 0 && mo.hist[i] != id) i--; const int32_t ago = i < 0 ? 9 : mo.histN - 1 - i; double v = def(id).size * 1.5 + (def(id).air ? sim.need[id] : 0);
  v -= ago == 0 ? 4 : ago == 1 ? 2.6 : ago == 2 ? 1.5 : ago == 3 ? 0.7 : 0; if (M.fav[id]) v += 1.6; if (M.fresh[id]) v += 20; return v;
}
/* 上一眼已经看中的那个，还做得成就接着用它；-1 表示没有 */
template <class F> int32_t again(const State& S, int32_t kind, int32_t slot, F ok) { const PendState& p = S.mo.pend; const int32_t id = p.has && p.kind == kind && S.time - p.t < 0.1 ? static_cast<int32_t>(slot == kQ ? p.Q : p.E) : -1; return id >= 0 && ok(id) ? id : -1; }
template <class F> int32_t pick(const Core& sim, const State& S, int32_t slot, F ok, bool mix = false) {
  const MoveSet& M = sim.moves; int32_t best = -1; double bv = -1e9; const auto go = [&](int32_t id, double pen) { if (def(id).slot != slot || M.off[id] || !ok(id)) return; const double v = rank(sim, S, id) - pen; if (v > bv) { bv = v; best = id; } };
  for (int32_t id = 0; id < kMoveCount; id++) if (def(id).style == sim.style && M.owned[id]) go(id, 0);
  if (best < 0 || mix) for (const int32_t id : kBorrow[slot]) { const MoveDef& m = def(id); if (m.style != sim.style) go(id, !m.air && m.g.act == Act::Press ? 5 : 2.2); } return best;
}
template <class F> int32_t choose(const Core& sim, const State& S, int32_t kind, int32_t slot, F ok) { const int32_t a = again(S, kind, slot, ok); return a >= 0 ? a : pick(sim, S, slot, ok); }

/* ---------- 能不能做 ---------- */
double reg(const Core& sim) { return sim.P.goofy ? -1 : 1; }
/* 往右拐时踩的是哪条刃：1 前刃（脚尖），-1 后刃。turn 是相对行进方向的左右 */
double sideOf(const Core& sim, const State& S, double turn) { return sgn(turn) * S.dir * reg(sim); }
double fall(const State& S) { return jatan2(jhypot(S.n.x, S.n.z), S.n.y); }
/* 行进方向到下坡方向的有号角，右为正 */
double offFall(const State& S) { const double l = jhypot(S.v.x, S.v.z), gl = jhypot(S.n.x, S.n.z); if (l < 0.5 || gl < 0.02) return 0; return -wrapPi(jatan2(S.v.x, -S.v.z) - jatan2(S.n.x, -S.n.z)); }
/* 往这边还能拐多少弧度，才到“横得滑不动”的角度 */
double room(const State& S, double turn) { const double s = jtan(fall(S)); if (s < 0.05) return 1.2; const double lim = mn(82 * DEG, jacos(clampv(0.09 / s, 0.1, 0.95)) + 0.25), a = -offFall(S) * sgn(turn); return lim - a; }
bool novice(const Core& sim, const MoveDef& m) { return m.style == sim.style && !sim.moves.more[m.style]; }
/* 沿着要压的那条弧看 1.3 秒，雪面掉下去太多、迎面有太陡的包都不压 */
bool smoothArc(const Core& sim, const State& S, const GroundDef& g, double turn, bool strict) {
  const World& T = sim.T; const double v = mx(S.sp, 4), l = orOne(jhypot(S.v.x, S.v.z)), R = v * v / (g.g * sim.P.g * 0.85); constexpr int32_t n = 13; const double ds = v * 1.3 / n, c = jcos(ds / R), q = jsin(ds / R) * sgn(turn); double dx = S.v.x / l, dz = S.v.z / l, x = S.p.x, z = S.p.z, h0 = S.p.y, m0 = S.v.y / l, m1 = m0, y = h0, vy = m0 * v; const double dt = ds / v;
  for (int32_t k = 0; k < n; k++) { const double a = dx * c - dz * q; dz = dz * c + dx * q; dx = a; x += dx * ds; z += dz * ds; const double h = T.height(x, z), m = (h - h0) / ds, w = v * v / ds; vy -= sim.P.g * dt; y += vy * dt; if (y < h) { y = h; vy = m * v; } const bool bump = w * (m - m0) > 2.2 * sim.P.g; if (strict ? k && (bump || w * ((m0 + m1) / 2 - m) > 0.62 * sim.P.g * (k > 1 ? 1.5 : 1)) : bump || y - h > ARCLIFT) return false; m1 = m0; m0 = m; h0 = h; } return true;
}
/* 压弯能不能做：雪够不够硬、够不够快、弯完之后不会横到停下。turn = 往哪边 */
bool arcOk(const Core& sim, const State& S, const GroundDef& g, double turn, const Around& X, bool strict) {
  const double v = S.sp; const bool E = X.easy; /* 玩家自己按的：慢一点、陡一点、有起伏也给，只看冰、雪和树石 */ if (v < (E ? (g.g > 1.5 ? sim.P.combo.layV : sim.P.combo.arcV) : strict ? g.v : mn(g.v, NOVICEV)) || v > (E ? 27 : 24) || X.slope > (E ? 60 : 38) * DEG || X.rough > (E ? 1 : 0.5)) return false; const double loose = S.loose; const bool ice = icy(S);
  if (g.snow == 1 && !ice) return false; if (g.snow == 2 && loose < 0.55) return false; if (!g.snow && ice && g.g > 1.1) return false;
  if (g.side != 0 && sideOf(sim, S, turn) != g.side) return false; return E || (room(S, turn) > 0.35 && smoothArc(sim, S, g, turn, strict));
}

/* 小动作做完以后的路：直着走、照现在的弯走，都不能撞上。loose = 已经露面的，放宽一点 */
double bendOf(const State& S) { const double v = mx(S.sp, 4), a = std::fabs(S.key) > 0.25 ? sgn(S.key) * 4.5 : clampv(or0(S.aP), -6, 6); return clampv(a / (v * v), -0.08, 0.08); }
bool after(Core& sim, const State& S, double x, double z, double dx, double dz, double v, double sec, bool loose = false) { const double d = v * (loose ? sec * 0.75 : sec), h = loose ? 0.55 : 0.8, K = bendOf(S); return pathClear(sim, x, z, dx, dz, d, 0, h) && (std::fabs(K) < 0.004 || pathClear(sim, x, z, dx, dz, d, K, h)); }
/* 正前方 sec 秒空不空，同一轮里记住结果 */
bool open(Core& sim, const State& S, Around& X, double sec) { for (int32_t i = 0; i < X.n; i++) if (X.sec[i] == sec) return X.val[i]; const bool v = clearAhead(sim, S, sec, 1.1); if (X.n < 3) { X.sec[X.n] = sec; X.val[X.n++] = v; } return v; }
/* 整圈刻滑：圆里要没有树石，坡面要平顺，上坡那半圈的速度要够 */
bool loopOk(Core& sim, const State& S, const GroundDef& g, double turn) {
  const World& T = sim.T; const double l = orOne(jhypot(S.v.x, S.v.z)), hx = S.v.x / l, hz = S.v.z / l, sx = -hz * sgn(turn), sz = hx * sgn(turn), R = mx(4, 0.78 * S.sp * S.sp / (g.g * sim.P.g)), cx = S.p.x + sx * R, cz = S.p.z + sz * R, h0 = S.p.y, nx = -S.n.x / S.n.y, nz = -S.n.z / S.n.y;
  const int32_t cnt = sim.query(cx, cz, R + 2); for (int32_t i = 0; i < cnt; i++) { const Collider& o = sim.buf[i]; if (jhypot(o.x - cx, o.z - cz) < R + 2 + o.r) return false; }
  for (int32_t k = 0; k < 10; k++) { const double a = k * 0.6283, x = cx + jcos(a) * R, z = cz + jsin(a) * R, h = T.height(x, z); if (std::fabs(h - (h0 + nx * (x - S.p.x) + nz * (z - S.p.z))) > 0.09 * R) return false; if (S.sp * S.sp - 2 * sim.P.g * (h - h0) < 45) return false; if (T.slope(x, z) > LOOP) return false; Surface sf; T.surface(x, z, sf); if (sf.kind == SurfKind::Rock || sf.kind == SurfKind::Ice || sf.kind == SurfKind::Lake || sf.kind == SurfKind::Wood) return false; } return true;
}
bool groundOk(Core& sim, const State& S, const MoveDef& m, Around& X) {
  const GroundDef& g = m.g; const double v = S.sp; if (!X.clear) return false;
  if (m.size < 3 && !m.extra && !X.dry) { const Dir d = PATH(S); const double T = g.act == Act::Hop ? 0.5 : g.act == Act::Arc || g.act == Act::Loop ? 0 : g.dur[0]; if (!(T != 0 ? after(sim, S, S.p.x, S.p.z, d.x, d.z, v, T + pace::after, X.loose) : pathClear(sim, S.p.x, S.p.z, d.x, d.z, v * (X.loose ? 1.2 : 1.6), X.turn * g.g * 0.85 * sim.P.g / mx(v * v, 30), 0.8))) return false; }
  switch (g.act) {
    case Act::Arc: return X.turn != 0 && arcOk(sim, S, g, X.turn, X, !X.easy && !novice(sim, m));
    case Act::Hop: return phiAbs(S) < (sim.A.air < 0.5 ? 44 : 50) * DEG && X.link && v > g.v && v < 22 && X.rough < 0.4 && X.slope < 43 * DEG && open(sim, S, X, 1.2);
    case Act::Loop: return X.turn != 0 && v > g.v && v < 12.8 && S.loose < 0.6 && !icy(S) && X.slope < 14 * DEG && std::fabs(offFall(S)) < 50 * DEG && std::fabs(offFall(S)) > 8 * DEG && loopOk(sim, S, g, X.turn);
    case Act::Press: case Act::Spin: case Act::Slide: case Act::Layspin: {
      if (g.snow == 1 && !icy(S)) return false; const bool pr = g.act == Act::Press;
      if (g.act == Act::Layspin && !g.hand) return v > g.v && v < 14 && X.slope < 20 * DEG && X.rough < 0.25 && S.loose < 0.6 && open(sim, S, X, 1.6);
      const bool dry = pr && X.dry; if (X.easy && (g.act == Act::Spin || g.act == Act::Slide)) return v > g.v && v < 14 && X.slope < 26 * DEG && X.rough < 0.35 && snowDepth(S) < 0.3 && phiAbs(S) < 36 * DEG && open(sim, S, X, 1.2); /* 玩家自己按的：快一点、陡一点也转 */ return v > g.v && v < (dry ? 16 : pr ? 11 : 10) && X.slope < (dry ? 44 : pr ? 25 : 17) * DEG && X.rough < (pr ? 0.3 : 0.22) && snowDepth(S) < (pr ? (g.end < 0 ? 1.1 : 0.35) : 0.2) && phiAbs(S) < (dry ? 34 : 26) * DEG && open(sim, S, X, 1.2);
    }
    default: return false;
  }
}

/* ---------- 提示 ---------- */
struct Opt { double tier = 1; int32_t why = 0; double t = 0, lead = 0, keep = 0, x = 0, z = 0; bool lip = false, wall = false, air = false; double turn = 0; bool dry = false; double need = 0, T = 0, k = 1, vh = 0, vy = 0; };
OfferState offer(const State& S, int32_t slot, int32_t id, const Opt& d) {
  OfferState o; o.slot = slot; o.id = id; o.tier = static_cast<int32_t>(d.tier); o.why = d.why; o.t = d.t; o.lead = d.lead; o.at = S.time + d.t; o.end = S.time + d.t + d.keep; o.x = d.x; o.z = d.z; o.lip = d.lip; o.wall = d.wall; o.air = d.air; o.turn = d.turn; o.dry = d.dry; o.from = S.time; o.need = d.need; o.T = d.T; o.k = d.k; o.vh = d.vh; o.vy = d.vy; return o;
}
void show(Core& sim, State& S, const Offers& L) {
  MoveMind& mo = S.mo; for (int32_t i = 0; i < L.n; i++) { const OfferState& o = L.v[i]; sim.emit(EventKind::Offer, {double(o.slot), double(o.id), double(L.v[0].tier), double(o.why), o.t, S.time - mo.chainT < pace::chain || o.mid ? 1.0 : 0.0, -1.0}); }
  setOffers(mo, L); if (L.n) mo.lastOffer = S.time; if (L.n && L.v[0].tier > 1) mo.held = 0;
}
bool young(const State& S, const OfferState& o) { return S.time - o.from < pace::hold; }
/* 多久没让玩家看清过一条提示 */
double unseen(const State& S) { return S.time - mn(S.mo.lastOffer, S.mo.shown); }
/* 收提示。露面不到 hold 秒的先留着，now = 玩家按了，马上收 */
void drop(State& S, bool ignored, bool now = false) {
  MoveMind& mo = S.mo; if (!mo.offerN) return; const bool x = def(mo.a.id).extra; if (!now) { Offers keep; for (int32_t i = 0; i < mo.offerN; i++) if (young(S, at(mo, i))) { OfferState o = at(mo, i); o.weak = true; keep.add(o); } if (keep.n) { setOffers(mo, keep); return; } }
  setOffers(mo, {}); mo.lastEnd = S.time; if (ignored && !x) mo.ignored++;
}
/* 连着两次都看到同一个机会才给提示，免得预测一晃就闪一下 */
bool twice(Core& sim, State& S, int32_t kind, const Offers& L) {
  MoveMind& mo = S.mo; const PendState p = mo.pend; const auto had = [&](int32_t slot) { return slot == kQ ? p.Q : p.E; }; Offers ok; if (p.has && p.kind == kind && S.time - p.t < 0.1) for (int32_t i = 0; i < L.n; i++) if (had(L.v[i].slot) == L.v[i].id) ok.add(L.v[i]);
  PendState q; q.has = true; q.kind = kind; q.t = S.time; q.n = L.n; if (L.n > 0) q.a = L.v[0]; if (L.n > 1) q.b = L.v[1]; for (int32_t i = 0; i < L.n; i++) (L.v[i].slot == kQ ? q.Q : q.E) = L.v[i].id; mo.pend = q; if (!ok.n) return false; mo.pend = PendState{};
  if (kind == kPendWall) { const Offers old = pendList(p); Offers r; for (int32_t i = 0; i < old.n; i++) for (int32_t j = 0; j < ok.n; j++) if (old.v[i].slot == ok.v[j].slot) { OfferState o = old.v[i]; o.from = S.time; r.add(o); break; } ok = r; } /* 上墙的时机按第一眼估的走，越靠近沿口估得越偏 */ show(sim, S, ok); return true;
}
bool blocked(const Core& sim, const State& S) { return S.graceT > 0 || S.time - S.mo.calm < 1.2 || S.sp < 2.5 || S.finished || S.rev.has || S.rear > 0 /* 正转半圈、后脚还没扣回去 */ || (S.brk > 0.3 && sim.style != code(Style::Flat)); }
/* 是不是这个流派的主场 */
bool homeOf(const Core& sim, const State& S) { const double s = fall(S) / DEG; const int32_t id = sim.style; return id == code(Style::Carve) ? S.sp > 8 && S.loose < 0.3 && s < 32 : id == code(Style::Flat) ? S.sp < 10 && s < 16 && S.loose < 0.5 : id == code(Style::Park) ? S.sp > 5 && s < 34 : true; }
/* 离上一次提示够久了吗：一直在按的玩家密一些，一直不理的放宽 */
bool quiet(const Core& sim, const State& S, int32_t tier, bool must = false) {
  const MoveMind& mo = S.mo; const Tips K = tipsOf(sim); const bool home = homeOf(sim, S); const double t = S.time; if (must) return t - mo.lastOffer >= K.must[home ? 1 : 0] && t - mo.lastEnd >= K.rest;
  const double base = (sim.style == code(Style::Flat) && K.small == 0 ? K.flat : home ? K.home : K.gap)[tier - 1]; if (tier > 2 && K.small == 0) return t - mo.lastOffer >= base && t - mo.lastEnd >= 0.3;
  const double idle = mo.ignored > 2 && tier < 3 ? K.idle : mo.ignored > 1 && tier < 3 ? base * K.tired : base; return (t - mo.lastOffer >= mn(idle, K.dry) || unseen(S) > K.dry) && t - mo.lastEnd >= 0.3;
}
bool kicker(const Core& sim, double x, double z) { int32_t n = 0; const Kicker* q = sim.T.kickers(n); for (int32_t i = 0; q && i < n; i++) if (jhypot(x - q[i].x, z - q[i].z) < 10) return true; return false; }
/* 在半管里（沿口外 6 米以内也算） */
bool inPipe(const Core& sim, const State& S) { const Pipe* p = sim.T.pipe(); if (!p) return false; const double x = S.p.x - p->x, z = S.p.z - p->z, s = x * p->dx + z * p->dz; return s > -6 && s < p->len + 6 && std::fabs(z * p->dx - x * p->dz) < p->rim + 6; }
/* 是不是真台口：2 = 搭的台子、活动和线路里的，中等的也照给；1 = 崖和大落差、滞空特别久的。这些不受间隔限制，自然的坎和小包飞得再久一点也要守间隔 */
int32_t realLip(const Core& sim, const Profile& B, const Flight& L, double x, double z) {
  const Tips K = tipsOf(sim); if (K.drop == 0) return 0; if (sim.inRun) return 2; if (kicker(sim, x, z)) return 2;
  int32_t j = L.i; while (j > 0 && B.s[L.i] - B.s[j] < 2.5) j--; const double m = j < L.i ? (B.h[L.i] - B.h[j]) / (B.s[L.i] - B.s[j]) : L.m; /* 台口前 2.5 米的平均坡度，只看一两脚远会被小起伏带偏 */
  return L.t >= K.big || sim.P.g * L.t * L.t / 2 - (L.vy - m * L.vh) * L.t >= K.drop ? 1 : 0;
}
/* 蹭一下、撑一把：平时和中等动作隔得一样开；上课时照旧 */
double rare(const Core& sim) { const Tips K = tipsOf(sim); return K.small != 0 ? 1.2 : K.gap[1]; }

/* 身边的情况。B 给了就用现成的剖面 */
Around lookAround(Core& sim, const State& S, const Profile* B) {
  const MoveMind& mo = S.mo; const double key = std::fabs(S.key) > 0.25 ? sgn(S.key) : std::fabs(S.aP) > 2.2 ? sgn(S.aP) : 0; if (!B) B = &profile(sim, S, 0.9); Around X;
  X.dry = unseen(S) > tipsOf(sim).dry || (mo.offerN && mo.a.dry); X.slope = fall(S); X.turn = key; X.rough = rough(*B, 1.1); X.clear = phiAbs(S) < 60 * DEG && open(sim, S, X, 0.8) && !(S.guard.has && S.guard.ttc < 1.1); X.link = phiAbs(S) > 16 * DEG || S.time - mo.arcT < 0.7; return X;
}
/* 就地起跳：0.35 s 后蹬，能飞多久、落得住吗。slack：已经露面的，滞空和落地都放宽这么多 */
bool hopAt(Core& sim, const State& S, int32_t id, Profile* B, double slack = 0, bool dry = false) {
  const MoveDef& m = def(id); if (!B) B = &profile(sim, S, 0.9); sim.hopOk = false; if (!B->n || phiAbs(S) > 40 * DEG) return false; Flight& p = B->pv; if (B->pvT != S.time) { preview(sim, S, *B, 0, pace::crouch * 1.05, 0.96, p); B->pvT = S.time; } sim.hopT = p.t; if (p.i < 0) return false;
  bool ok = p.t * ((m.a.half != 0 ? 0.91 : 0.95) + slack) > sim.need[id] && landing(sim, *B, p, 0.8 + slack) > 0; if (ok && m.size < 3 && !dry) { const double l = orOne(jhypot(B->dx, B->dz)), dx = B->dx / l, dz = B->dz / l, d = p.vh * p.t; ok = after(sim, S, B->px[p.i] + dx * d, B->pz[p.i] + dz * d, dx, dz, p.vh, pace::after, slack > 0); } sim.hopOk = ok; return ok;
}

/* 附带动作还做得成吗 */
bool extraOk(const State& S, const MoveDef& m, const Around& X) { const Act a = m.air ? Act::None : m.g.act; return a == Act::Pose ? S.sp < 0.8 && !truthy(S.key) : a == Act::Spin ? X.clear && S.sp > 2.5 : true; }
bool put(Core& sim, State& S, std::initializer_list<int32_t> list, Why why, double lead, double keep, Opt d = {}) { Offers L; d.tier = 1; d.why = code(why); d.t = lead; d.lead = mx(lead, 0.05); d.keep = keep; for (const int32_t id : list) L.add(offer(S, def(id).slot, id, d)); show(sim, S, L); return true; }
/* 路正中有矮桩、矮石头：算准起跳点，让板头从顶上蹭过去 */
bool bonk(Core& sim, State& S) {
  const World& T = sim.T; const Dir p = PATH(S); const double dx = p.x, dz = p.z, l = p.l; if (l < 4 || l > 15 || phiAbs(S) > 0.35) return false; const double d = l * 1.2; bool has = false; Collider hit; double u0 = 0;
  const int32_t cnt = sim.query(S.p.x + dx * d / 2, S.p.z + dz * d / 2, d / 2 + 2); for (int32_t i = 0; i < cnt; i++) { const Collider& o = sim.buf[i]; const double u = (o.x - S.p.x) * dx + (o.z - S.p.z) * dz, w = std::fabs((o.x - S.p.x) * dz - (o.z - S.p.z) * dx) - o.r; if (u < l * 0.5 || u > d || w > 0.2 || o.r > 1.1 || o.top - T.height(o.x, o.z) > 0.75) continue; if (has) return false; has = true; hit = o; u0 = u; }
  if (!has) return false; const Profile& B = profile(sim, S, 1.3); const double R = hit.r + 0.35; if (!B.n) return false; Flight f;
  for (double tp = 0.32; tp < u0 / l; tp += 0.04) for (const double k : {0.7, 1.0}) {
    preview(sim, S, B, tp - pace::crouch, tp, k, f); if (f.i < 0 || f.t < 0.36) continue; const auto over = [&](double u) { const double q = (u - B.s[f.i]) / f.vh; return q < 0.04 || q > f.t - 0.04 ? -1 : B.h[f.i] + f.vy * q - sim.P.g * q * q / 2 - hit.top + 0.2 * smooth(0.04, 0.2, q) * smooth(0.04, 0.28, f.t - q); }; const double a = mn(over(u0 - R), over(u0 + R)), c = over(u0);
    if (a < 0.08 || c < 0.08 || c > 0.6 || !(landing(sim, B, f, 0.8, &hit) > 0)) continue; Opt o; o.x = hit.x; o.z = hit.z; o.air = true; o.T = f.t; o.k = k; return put(sim, S, {M_::bonk}, Why::Object, tp - pace::crouch, pace::perfect * 0.5, o); }
  return false;
}
/* 附带动作：不计分、不占节奏 */
bool extras(Core& sim, State& S) {
  MoveMind& mo = S.mo; const double t = S.time;
  if (S.sp < 0.5 && !truthy(S.key) && !S.finished) { mo.still = or0(mo.still) + pace::every / 240.0; if (mo.still > 2 && !(mo.pose.has && jhypot(S.p.x - mo.pose.x, S.p.z - mo.pose.z) < 15)) { mo.pose = {true, S.p.x, S.p.z}; return put(sim, S, {M_::pose_a, M_::pose_b}, Why::Pose, 0.4, 4); } return false; } mo.still = 0;
  if (blocked(sim, S)) return false;
  if (S.hand > 0.2 && S.bal < 0.75 && S.sp < 11 && t - mo.saveT > 4 && (tipsOf(sim).small != 0 || t - mo.lastOffer > rare(sim)) && fall(S) < 26 * DEG && snowDepth(S) < 0.35 && phiAbs(S) < 0.5 && clearAhead(sim, S, 1.2, 1.1)) { const Profile& B = profile(sim, S, 1.1); if (B.n && rough(B, 1) < 0.16 && !(S.sp > pace::brisk && treeNear(sim, S))) { mo.saveT = t; return put(sim, S, {M_::save_spin}, Why::Save, 0.15, 0.55); } }
  return t - mo.lastOffer > rare(sim) && bonk(sim, S);
}

/* 这个机会是什么地方给的，只影响提示上写的缘由 */
Why whereFrom(const Core& sim, const State& S, const Flight& L) { const Weather& w = sim.wx; const Dir d = PATH(S); const double side = std::fabs(S.n.x * -d.z + S.n.z * d.x) / S.n.y; if (S.n.y < 0.82 && S.v.y > 0) return Why::Wall; if (side > 0.3 && L.m > -0.02) return Why::Bank; if (L.top > 2.6 && L.ml > L.m - 0.1) return Why::Gap; if (w.gust * jhypot(w.windX, w.windZ) > 7 && L.t > 0.9) return Why::Gust; return Why::None; }
Why beside(Core& sim, const State& S) { const Dir p = PATH(S); const double d = p.l * 0.9; const int32_t cnt = sim.query(S.p.x + p.x * d / 2, S.p.z + p.z * d / 2, d / 2 + 2); for (int32_t i = 0; i < cnt; i++) { const Collider& o = sim.buf[i]; const double u = (o.x - S.p.x) * p.x + (o.z - S.p.z) * p.z, w = std::fabs((o.x - S.p.x) * p.z - (o.z - S.p.z) * p.x) - o.r; if (u < 0 || u > d || w > 1.8) continue; if (o.kind == ColliderKind::Post || o.kind == ColliderKind::Pole) return Why::Gate; if (o.kind == ColliderKind::Tree && o.h != 0 && o.h < sim.P.hit.sapling) return Why::Sapling; } return Why::None; }

/* 翻的动作只能用“身子四面都让得开雪面”的那段时间 */
bool flips(const MoveDef& m) { return m.air && (m.a.flip != 0 || m.a.tilt != 0); }
double tight(const MoveDef& m) { return flips(m) ? 1.02 : 0.93; }
double airT(const MoveDef& m, const Flight& L) { return flips(m) ? mn(L.t, L.hasTf ? L.tf : L.t) : L.t; }
/* 这一跳会不会从某棵树的树梢边上擦过去 */
bool overTree(Core& sim, const Profile& B, const Flight& L) {
  const World& T = sim.T; const double x = B.px[L.i], z = B.pz[L.i], l = orOne(jhypot(B.dx, B.dz)), dx = B.dx / l, dz = B.dz / l, d = L.vh * L.t; const int32_t cnt = sim.query(x + dx * d / 2, z + dz * d / 2, d / 2 + 1);
  for (int32_t i = 0; i < cnt; i++) { const Collider& o = sim.buf[i]; if (o.kind != ColliderKind::Tree) continue; const double u = (o.x - x) * dx + (o.z - z) * dz, w = std::fabs((o.x - x) * dz - (o.z - z) * dx), t = u / L.vh, y = B.h[L.i] + L.vy * t - sim.P.g * t * t / 2 - o.top; if (w < 1.1 && t > 0.2 && t < L.t - 0.15 && y > (o.h != 0 && o.h < sim.P.hit.sapling ? -0.3 : 0.4) && y < 1.6 && o.top > T.height(o.x, o.z) + 0.7) return true; } return false;
}
/* 从这个台口起跳，哪些动作有把握：早蹬晚蹬 0.04 秒也得够 */
bool lipFit(Core& sim, const State& S, const Profile& B, const Flight& L, int32_t id) { const MoveDef& m = def(id); if (!m.air || m.a.wall || (m.a.sw && S.dir > 0) || (m.a.tree && !overTree(sim, B, L))) return false; const double T = airT(m, L), W = mn(L.hasWorst ? L.worst : T, T); return (T > 1 ? 0.97 : 1) * mn(T * 0.94, 0.4 * T + 0.6 * W) * 1 > sim.need[id]; }
/* 离地类：前方 0.4–1.3 s 里最能飞的点，比平地小跳明显飞得久才算“有台口” */
bool lipOffers(Core& sim, State& S, Offers& list) {
  sim.profOn = false; if (blocked(sim, S)) return false; const Params& P = sim.P; Profile& B = profile(sim, S); sim.profOn = true; if (!B.n || phiAbs(S) > 32 * DEG) return false; Flight& L = sim.LP; bool got = false; double k = 0;
  for (const double kk : POPS) { // 先按蹬满算；台子太大、蹬满会飞过头落得太重，就少蹬一点
    k = kk; const double tmin = mx(0.62, 1.16 * 2 * popSpeed(P, S.sp) / (P.g * mx(0.6, S.n.y))); bestPush(sim, S, B, k, 0.36, 1.5, L, 0.3, 0.114); if (!(L.i > 0) || L.t < tmin * 0.92 || L.m > STEEP) return false; if (L.tp < 1.15 && !(landing(sim, B, L, 0.98) > 0)) continue;
    bestPush(sim, S, B, k, mx(0.36, L.tp - 0.12), mn(1.5, L.tp + 0.12), L); if (!(L.i > 0) || L.tp > 1.2 || L.t < tmin) return false; if (landing(sim, B, L, sim.A.air < 0.5 ? 0.8 : 0.92) > 0) { got = true; break; }
  }
  if (!got) return false; const bool any = wide(sim) || inPipe(sim, S); /* 半管的墙也是台口 */ const int32_t must = any ? realLip(sim, B, L, L.x, L.z) : kicker(sim, L.x, L.z) ? 2 : 0; if ((!must && !any) || !quiet(sim, S, L.t > 0.94 || tipsOf(sim).small == 0 ? 3 : 2, must > 0)) return false;
  const double T = L.t; const auto okA = [&](int32_t id) { return lipFit(sim, S, B, L, id); }; const int32_t q = choose(sim, S, kPendLip, kQ, okA), e = choose(sim, S, kPendLip, kE, okA); Why why = whereFrom(sim, S, L); if (why == Why::None) why = T > 1.25 ? Why::Lip : L.m < -0.12 && L.ml < L.m - 0.12 ? Why::Steep : Why::Roll;
  const int32_t tier = T > 0.94 || (q >= 0 && def(q).size > 2) || (e >= 0 && def(e).size > 2) ? 3 : 2; if (tier < 3 && must < (T > 0.88 ? 1 : 2) && !quiet(sim, S, 2)) return false; if (must < 2 && T <= 0.94 && S.sp > pace::brisk && !(S.mo.offerN && S.mo.a.lip) && treeNear(sim, S)) return false; if (tier < 3) { const double l = orOne(jhypot(B.dx, B.dz)), dx = B.dx / l, dz = B.dz / l, d = L.vh * T; if (!after(sim, S, L.x + dx * d, L.z + dz * d, dx, dz, L.vh, pace::after)) return false; } // 小跳落地后的路也要空着
  Opt d; d.tier = tier; d.why = code(why); d.t = d.lead = L.tp - pace::crouch; d.keep = pace::perfect; d.x = L.x; d.z = L.z; d.lip = d.air = true; d.T = T; d.k = k; d.vh = L.vh; d.vy = L.vy; if (q >= 0) { d.need = sim.need[q]; list.add(offer(S, kQ, q, d)); } if (e >= 0) { d.need = sim.need[e]; list.add(offer(S, kE, e, d)); } return list.n > 0;
}

/* 远处的大机会：每 1/15 s 往一个方向看一眼，左右 27° 轮一圈 0.6 s。只报位置，不算提示 */
constexpr double FAN[9] = {0 * DEG, 6 * DEG, -6 * DEG, 12 * DEG, -12 * DEG, 19 * DEG, -19 * DEG, 27 * DEG, -27 * DEG};
bool gaze(Core& sim, const State& S, double dx, double dz, double least) { // 沿一个方向粗走一遍，找最好的台口；前后挪一步也得飞得够久
  constexpr int32_t NS = 72; Gaze& B = sim.gz; const World& T = sim.T; const double g = sim.P.g, l = jhypot(S.v.x, S.v.z), ds = mx(0.6, l * 0.09); double x = S.p.x, z = S.p.z, E = (l * l + S.v.y * S.v.y) / 2 + g * T.height(x, z); B.T = 0;
  B.s[0] = 0; B.h[0] = T.height(x, z); B.v[0] = std::sqrt(2 * (E - g * B.h[0])); B.t[0] = 0;
  for (int32_t i = 1; i < NS; i++) { x += dx * ds; z += dz * ds; const double h = T.height(x, z); E -= ds * (0.045 * g + 0.0042 * sq(B.v[i - 1])); B.s[i] = i * ds; B.h[i] = h; B.v[i] = std::sqrt(mx(1, 2 * (E - g * h))); B.t[i] = B.t[i - 1] + jhypot(ds, h - B.h[i - 1]) / B.v[i]; }
  const LineView line{B.s, B.h, B.v, NS}; Flight f; const double vp = popSpeed(sim.P, S.sp) * 0.96; int32_t b = 0; double bT = 0, bs = 0, p1 = 0, p2 = 0, s1 = 0; for (int32_t i = 2; i < NS - 12 && B.t[i] < 4; i++) { flight(line, i, vp, g, f); const double ok = f.t < 2.1 && f.vn < 8.5 && f.ml < 0.1 && f.ml > -0.9 ? f.t : 0, w = mn(p2, p1, ok); if (B.t[i - 1] > 0.9 && w > bT) { bT = w; b = i - 1; bs = s1; } p2 = p1; p1 = ok; s1 = f.sl; }
  const double need = mx(least, 1.25 * 2 * vp / (g * mx(0.6, S.n.y))); if (!b || bT < need) return false; Surface sf; T.surface(S.p.x + dx * bs, S.p.z + dz * bs, sf); if (sf.kind == SurfKind::Rock || sf.kind == SurfKind::Wood || sf.kind == SurfKind::Lake) return false;
  for (double u = 4; u < bs + l; u += 7) { const int32_t cnt = sim.query(S.p.x + dx * u, S.p.z + dz * u, 4.5); for (int32_t i = 0; i < cnt; i++) { const Collider& o = sim.buf[i]; if (std::fabs((o.x - S.p.x) * dz - (o.z - S.p.z) * dx) < o.r + 1.1) return false; } }
  B.T = bT; B.x = S.p.x + dx * B.s[b]; B.y = B.h[b]; B.z = S.p.z + dz * B.s[b]; B.at = B.t[b]; return true;
}
void scout(Core& sim, State& S) {
  MoveMind& mo = S.mo; const double t = S.time, l = jhypot(S.v.x, S.v.z); const Gaze& R = sim.gz;
  if (mo.ahead.has) { AheadState& A = mo.ahead; const double ex = A.x - S.p.x, ez = A.z - S.p.z, u = (ex * S.v.x + ez * S.v.z) / l, d = jhypot(ex, ez); if (l < 3 || t > A.until || u < l * 0.5 || std::fabs(ex * S.v.z - ez * S.v.x) / l > 0.75 * u) { A = AheadState{}; return; } if (u < l) return; if (gaze(sim, S, ex / d, ez / d, 0.92) && jhypot(R.x - A.x, R.z - A.z) < 0.35 * d + 3) A.bad = 0; else if (++A.bad > 4) { A = AheadState{}; mo.aheadT = t - 4; } return; }
  if (l < 5 || S.finished || S.graceT > 0 || t - mo.aheadT < 5) return; mo.fan = std::fmod(mo.fan + 1, 9); const double a = FAN[static_cast<int32_t>(mo.fan)], c = jcos(a), q = jsin(a); if (!gaze(sim, S, (S.v.x * c - S.v.z * q) / l, (S.v.z * c + S.v.x * q) / l, 1)) return;
  mo.ahead = {true, R.x, R.y, R.z, R.T, t + R.at + 1.5, 0}; mo.aheadT = t; sim.emit(EventKind::Ahead, {R.x, R.y, R.z, R.at, R.T});
}

/* 就地做，哪些动作成 */
bool spotFit(Core& sim, const State& S, Around& X, int32_t id) { const MoveDef& m = def(id); return !m.air ? !(m.g.act == Act::Hop && sim.A.air < 0.5) && groundOk(sim, S, m, X) : m.a.half < 3 && m.a.flip == 0 && !m.a.wall && !m.a.tree && (!m.a.sw || S.dir < 0) && hopAt(sim, S, id, nullptr, 0, X.dry); }
/* 已经露面的就地动作，照原样还做得成吗：条件比刚给的时候松一点 */
bool spotStill(Core& sim, const State& S, const OfferState& o, const Around& X) { const MoveDef& m = def(o.id); const double t = S.time; if (m.extra) return t <= o.end && extraOk(S, m, X); if (m.air) return hopAt(sim, S, o.id, nullptr, 0.08, X.dry); Around Y = X; Y.loose = true; Y.link = X.link || t - o.from < 0.7; Y.turn = X.turn != 0 ? X.turn : o.turn; return groundOk(sim, S, m, Y); }
/* 前面有树石：往哪边闪。返回假 = 不用闪；d 为 0 = 那边没有空，±1 = 往右 / 往左。now：提示上正写着的那边，还让得开就不改 */
bool escape(Core& sim, const State& S, double& d, double reach = pace::dodge, double now = 0) {
  d = 0; if (S.sp < 3) return false; LookOut see; lookOut(sim, S, see); const double t = see.at(or0(S.aP)).t; if (t > reach) return false; const double k = std::fabs(S.key) > 0.25 ? sgn(S.key) : 0;
  const auto cost = [&](double s) { double b = 9; for (const double q : TURN) { const Seen r = see.at(s * q * sim.P.g); if (r.t > 8) b = mn(b, r.c + 0.3 * q); } return b; }; if (k != 0) { d = cost(k) < 9 ? k : 0; return true; } if (now != 0 && cost(now) < 9) { d = now; return true; }
  const double r = cost(1), l = cost(-1); d = mn(r, l) > 8 ? 0 : std::fabs(r - l) < 0.02 ? sgn(truthy(S.guard.want) ? S.guard.want : truthy(S.aP) ? S.aP : 1) : r < l ? 1 : -1; return true;
}
bool isDodge(int32_t id) { return id == M_::dodge_l || id == M_::dodge_r; }
void emitSwap(Core& sim, const OfferState& q, int32_t tier, int32_t from) { sim.emit(EventKind::Offer, {double(q.slot), double(q.id), double(tier), double(q.why), q.t, 1.0, double(from)}); }
/* 原来的动作做不成了，而且是因为前面有东西：提示当场换成“闪开”；两边都没空就直接收掉 */
bool turnAway(Core& sim, State& S) {
  if (!wide(sim)) return false; double d; if (!escape(sim, S, d)) return false; if (d == 0) { drop(S, false, true); return true; } Offers L; for (int32_t i = 0; i < S.mo.offerN; i++) { const OfferState o = at(S.mo, i); Opt p; p.tier = 1; p.why = o.why; p.t = 0.1; p.lead = o.lead; p.keep = pace::hold; p.turn = d; const OfferState q = offer(S, o.slot, d > 0 ? M_::dodge_r : M_::dodge_l, p); emitSwap(sim, q, 1, o.id); L.add(q); } setOffers(S.mo, L); return true;
}
void dodgeKeep(Core& sim, State& S) { MoveMind& mo = S.mo; double d; const bool has = escape(sim, S, d, pace::dodge, mo.a.turn); if (S.time > mo.a.end) return drop(S, false, true); if (d != 0 && d != mo.a.turn) turnAway(sim, S); else if (d != 0) { for (int32_t i = 0; i < mo.offerN; i++) at(mo, i).end = mx(at(mo, i).end, S.time + 0.2); } else if (!has && !young(S, mo.a)) drop(S, false, true); }
/* 同一个键上换成另一个动作：键位、节奏都接着走，时间不够留满就往后延一点 */
OfferState swapTo(Core& sim, const State& S, const OfferState& o, int32_t id, Opt d) { const double t = mx(o.at, S.time + pace::hold - pace::perfect); d.tier = mn(o.tier, def(id).size); d.why = o.why; d.t = t - S.time; d.lead = o.lead; d.keep = pace::perfect; if (!d.lip) { d.x = o.x; d.z = o.z; } const OfferState q = offer(S, o.slot, id, d); emitSwap(sim, q, q.tier, o.id); return q; }
Opt spotOpt(const Around& X, int32_t id) { Opt d; d.turn = X.turn; d.air = def(id).air; return d; }
/* 就地动作的提示：条件没了就换同一个键上做得成的，一个都没有才收 */
void spotKeep(Core& sim, State& S) {
  MoveMind& mo = S.mo; const double t = S.time; if (t > mo.a.end) return drop(S, true); Around X = lookAround(sim, S, nullptr); bool any = false; for (int32_t i = 0; i < mo.offerN && !any; i++) any = spotStill(sim, S, at(mo, i), X); if (!any && turnAway(sim, S)) return; Offers L;
  for (int32_t i = 0; i < mo.offerN; i++) { OfferState o = at(mo, i); if (spotStill(sim, S, o, X)) { o.weak = false; L.add(o); } else if (young(S, o)) { o.weak = true; L.add(o); } else if (!def(o.id).extra && !(S.sp > pace::brisk && treeNear(sim, S))) { const int32_t m = pick(sim, S, o.slot, [&](int32_t id) { return spotFit(sim, S, X, id); }, true); if (m >= 0) L.add(swapTo(sim, S, o, m, spotOpt(X, m))); } }
  setOffers(mo, L); if (!L.n) mo.lastEnd = t;
}

/* 半管、沟壁：正往墙上冲，按能量守恒算到沿口还剩多少速度、出去能飞多久 */
} // namespace
WallAhead wallAhead(const Core& sim, const State& S) {
  WallAhead W; if (S.n.y > 0.86 || S.v.y < 1.5) return W; const World& T = sim.T; const double g = sim.P.g, ds = 0.09; const Dir p = PATH(S); double x = S.p.x, z = S.p.z, h0 = T.height(x, z), E = p.l * p.l + S.v.y * S.v.y, t = 0, mm = 0, run = 0;
  for (int32_t k = 0; k < 70; k++) {
    const double nx = x + p.x * ds, nz = z + p.z * ds, h = T.height(nx, nz), m = (h - h0) / ds, step = jhypot(ds, h - h0); if (mm > 0.95 && m < mm * 0.45) { const double v = std::sqrt(E), c = 1 / std::sqrt(1 + mm * mm), vy = v * mm * c; W.t = t; W.T = 2 * vy / g; W.x = x; W.z = z; W.y = h0; return W; }
    if (m > mm) mm = m; E -= 2 * g * (h - h0) + 0.1 * g * step; if (E < 4) { W.weak = true; return W; } run += step; if (run > 9) return W; t += step / std::sqrt(E); x = nx; z = nz; h0 = h;
  } return W;
}
namespace {
bool wallFit(const Core& sim, const State& S, double T, int32_t id) { const MoveDef& m = def(id); return m.air && m.a.flip == 0 && (m.a.tilt == 0 || m.a.wall) && m.a.press == 0 && !m.a.open && !m.a.tree && (!m.a.sw || S.dir < 0) && (m.a.wall ? T > 0.55 && T < 1.05 : m.a.half < 4 && T * WALLN > sim.need[id]); }
bool wallOffers(Core& sim, State& S, Offers& list) {
  if (blocked(sim, S)) return false; for (int32_t i = 0; i < S.mo.offerN; i++) if (at(S.mo, i).lip) return false; const WallAhead W = wallAhead(sim, S); const double T = W.T * WALLK; if (T < 0.55 || pipeTail(sim.T, W.x, W.z, -30, 62) || W.t < 0.12 || W.t > 0.75 || !quiet(sim, S, 3, tipsOf(sim).drop > 0)) return false;
  const auto ok = [&](int32_t id) { return wallFit(sim, S, T, id); }; const int32_t c[2] = {choose(sim, S, kPendWall, kQ, ok), choose(sim, S, kPendWall, kE, ok)}; Opt d; d.tier = T > 0.9 ? 3 : 2; d.why = code(Why::Wall); d.t = d.lead = mx(0.05, W.t - 0.2); d.keep = 0.14; d.wall = d.air = true; d.T = T; d.x = W.x; d.z = W.z; for (const int32_t m : c) if (m >= 0) { d.need = sim.need[m]; list.add(offer(S, def(m).slot, m, d)); } return list.n > 0;
}
void wallKeep(Core& sim, State& S) { MoveMind& mo = S.mo; const WallAhead W = wallAhead(sim, S); if (S.time > mo.a.end) return drop(S, true); if (W.T == 0 && !W.weak && S.v.y > 2) return; double need = mo.a.need; if (mo.offerN > 1) need = mn(need, mo.b.need); if (!(W.T * WALLK * WALLN * 1.15 > need)) return drop(S, false); }

/* 台口提示：每次重看，台口位置跟着新的轨迹走。成了的话结果在 sim.LP，剖面在 sim.prof，k 是蹬几成 */
bool lipNow(Core& sim, const State& S, const OfferState& o, double& k) {
  const Profile& B = profile(sim, S); const double tp = o.at + pace::crouch - S.time; if (!B.n || phiAbs(S) > 45 * DEG) return false; double need = kInf; for (int32_t i = 0; i < S.mo.offerN; i++) need = mn(need, at(S.mo, i).need); need = mn(need, o.need != 0 ? o.need : 9); Flight& L = sim.LP;
  for (int32_t j = -1; j < 4; j++) { if (j >= 0 && !(POPS[j] < o.k)) continue; k = j < 0 ? o.k : POPS[j]; bestPush(sim, S, B, k, mx(0.2, tp - 0.12), mx(0.2, tp + 0.12), L, pace::crouch, 0.04); if (L.i >= 0 && (k == o.k || mn(L.t, L.hasTf ? L.tf : L.t) > need) && landing(sim, B, L, sim.A.air < 0.5 ? 0.9 : 1) > 0) return true; } return false;
}
/* 上一眼看中、这一眼差一点没过线的：按露面以后的宽松尺度再看，还行就算第二次成立 */
bool lipAgain(Core& sim, State& S, const Offers& old, Offers& list) {
  if (blocked(sim, S) || old.v[0].at + pace::perfect - S.time < pace::late) return false; double k; if (!lipNow(sim, S, old.v[0], k)) return false; const Flight& L = sim.LP; for (int32_t i = 0; i < old.n; i++) { OfferState o = old.v[i]; if (!(airT(def(o.id), L) > o.need * tight(def(o.id)))) continue; o.from = S.time; o.k = k; o.T = L.t; o.x = L.x; o.z = L.z; list.add(o); } return list.n > 0;
}
void refresh(Core& sim, State& S) {
  MoveMind& mo = S.mo; const double t = S.time; if (t > mo.a.end) return drop(S, true); double k; const bool N = lipNow(sim, S, mo.a, k);
  if (!N && turnAway(sim, S)) return;
  if (!N) { double m = 0; for (int32_t i = 0; i < mo.offerN; i++) m = mx(m, ++at(mo, i).bad); if (m < 2) return; if (!wide(sim)) return drop(S, false); for (int32_t i = 0; i < mo.offerN; i++) if (young(S, at(mo, i))) return drop(S, false); Around X = lookAround(sim, S, nullptr); Offers L; for (int32_t i = 0; i < mo.offerN; i++) { const OfferState o = at(mo, i); const int32_t id = pick(sim, S, o.slot, [&](int32_t q) { return spotFit(sim, S, X, q); }, true); if (id >= 0) L.add(swapTo(sim, S, o, id, spotOpt(X, id))); } setOffers(mo, L); if (!L.n) mo.lastEnd = t; return; }
  const Flight& L = sim.LP; const double when = t + L.tp - pace::crouch; Offers out; for (int32_t i = 0; i < mo.offerN; i++) {
    OfferState o = at(mo, i); const double T = airT(def(o.id), L); o.at = mn(o.at + 0.05, mx(o.at - 0.05, when)); o.end = o.at + pace::perfect; o.x = L.x; o.z = L.z; o.T = L.t; o.k = k; o.bad = T > o.need * pace::slip ? 0 : o.bad + 1; o.weak = o.bad > 1; if (!o.weak || young(S, o)) { out.add(o); continue; }
    const int32_t m = pick(sim, S, o.slot, [&](int32_t id) { return lipFit(sim, S, sim.prof, L, id); }); if (m >= 0) { Opt d; d.lip = d.air = true; d.T = L.t; d.k = k; d.x = L.x; d.z = L.z; d.vh = L.vh; d.vy = L.vy; d.need = sim.need[m]; out.add(swapTo(sim, S, o, m, d)); } }
  setOffers(mo, out); if (!out.n) mo.lastEnd = t;
}

bool farLip(const Core& sim, const Profile& B, double vp, double T) { const LineView line{B.s, B.h, B.v, B.n}; Flight f; for (int32_t i = 1; i < B.n - 10 && B.t[i] < 3; i += 2) if (B.t[i] > 1.1 && B.g[i] < 0.3) { flight(line, i, vp, sim.P.g, f); if (f.t > T && f.t < 2.3 && f.vn < 9) return true; } return false; }
/* 不蹬也会飞下去的坎：这时别拿小动作分他的心 */
bool cliffAhead(const Profile& B, double sec) { for (int32_t i = 1; i < B.n && B.t[i] < sec; i++) if (B.g[i] > 0.7) return true; return false; }
/* 每 1/15 s：看前方，更新或给出提示 */
void think(Core& sim, State& S) {
  if (sim.moves.scout) scout(sim, S);
  MoveMind& mo = S.mo; const Params& P = sim.P; const double t = S.time, g = P.g; { bool seen = S.mv.has; for (int32_t i = 0; i < mo.offerN; i++) seen = seen || t - at(mo, i).from > 0.45; if (seen) mo.shown = t; } // 玩家真看清了的提示；一闪就没的不算
  if (mo.offerN && isDodge(mo.a.id)) return dodgeKeep(sim, S);
  if (mo.offerN && mo.a.lip) return refresh(sim, S);
  const bool all = wide(sim); if (all && !mo.offerN && extras(sim, S)) return;
  if (mo.offerN && mo.a.wall) return wallKeep(sim, S);
  for (int32_t i = 0; i < mo.offerN; i++) if (young(S, at(mo, i))) return spotKeep(sim, S); // 刚露面的先留够时间
  if (!all) { mo.pend = PendState{}; drop(S, false); return; }
  { Offers up; if (wallOffers(sim, S, up)) { twice(sim, S, kPendWall, up); return; } }
  sim.profOn = false; sim.LP.i = -1;
  const PendState pd = mo.pend; if (!pipeTail(sim.T, S.p.x, S.p.z, -30, 62)) { Offers lip; bool ok = lipOffers(sim, S, lip); if (!ok && pd.has && pd.kind == kPendLip && S.time - pd.t < 0.1) { lip = Offers{}; ok = lipAgain(sim, S, pendList(pd), lip); } if (ok) { twice(sim, S, kPendLip, lip); return; } } // 有台口就换成大的，不管小提示还在不在
  if (mo.offerN) return spotKeep(sim, S);
  if (blocked(sim, S)) return; const Tips K = tipsOf(sim); const bool small = K.small != 0, chainOpen = t - mo.chainT < pace::chain && mo.chain < 3;
  if (!small && !chainOpen && !quiet(sim, S, 2)) return; /* 还没到时候，后面怎么算都不会给，不算了 */ const Profile& B = sim.profOn ? sim.prof : profile(sim, S); if (!B.n) return; Around X = lookAround(sim, S, &B); const double vp = popSpeed(P, S.sp) * 0.96; const Flight& L = sim.LP; const double flat = 2 * vp / (g * mx(0.6, S.n.y));
  /* 前面马上有台口但还不到时候：先不出小提示，免得挡住大的 */
  if (mo.held < K.wait && unseen(S) < K.dry && ((L.i > 0 && L.tp > 1.2 && L.t > mx(0.8, flat * 1.35)) || farLip(sim, B, vp, mx(0.85, flat * 1.35)))) { mo.held += pace::every / 240.0; return; }
  if (cliffAhead(B, unseen(S) > 3.5 ? 1.1 : 1.8)) return;
  if (S.sp > pace::brisk && treeNear(sim, S)) return;
  Offers near_; if (pd.has && pd.kind == kPendSpot && t - pd.t < 0.1) { const Offers old = pendList(pd); for (int32_t i = 0; i < old.n; i++) if (!def(old.v[i].id).extra && spotStill(sim, S, old.v[i], X)) near_.add(old.v[i]); } // 上一眼看中的，这一眼按宽松尺度还行就算
  const bool still = small ? quiet(sim, S, 1) : (chainOpen && quiet(sim, S, 1)) || quiet(sim, S, 2) /* 平时只有中、大动作才提示 */; const auto cand = [&](int32_t slot) { int32_t m = -1; for (int32_t i = 0; i < near_.n && m < 0; i++) if (near_.v[i].slot == slot) m = near_.v[i].id; if (m < 0) m = pick(sim, S, slot, [&](int32_t id) { return spotFit(sim, S, X, id); }, true); return chainOpen && !still && m >= 0 && (def(m).style != sim.style || def(m).size < 2) && m != M_::swap ? -1 : m; }; // 连段窗口里只接有分量的，不拿压板凑数
  if (!still && !chainOpen) return; const int32_t c[2] = {cand(kQ), cand(kE)}; int32_t first = -1; double tier = 1; for (const int32_t m : c) if (m >= 0) { if (first < 0) first = m; tier = mx(tier, !def(m).air && def(m).g.g >= 1.6 && S.sp > 10.5 ? 3 : def(m).size); }
  if (first < 0 || (tier < 2 && !small && !chainOpen)) return; const MoveDef& m = def(first); Why why;
  if (t - S.landT < 1 && S.lastAir.has) why = Why::Land; else if ((why = beside(sim, S)) == Why::None) why = m.air ? Why::Hop : m.g.act == Act::Hop ? Why::Link : icy(S) ? Why::Ice : m.g.act == Act::Arc || m.g.act == Act::Loop ? (S.loose > 0.55 ? Why::Powder : mo.arcN > 2 ? Why::Rhythm : Why::Arc) : S.brk > 0.3 || S.dir < 0 ? Why::Brake : Why::Cruise;
  Offers list; for (const int32_t id : c) if (id >= 0) { Opt d; d.tier = tier; d.why = code(why); d.t = d.lead = chainOpen ? 0.45 : pace::lead; d.keep = pace::life - pace::lead; d.turn = X.turn; d.air = def(id).air; d.dry = X.dry; list.add(offer(S, def(id).slot, id, d)); } twice(sim, S, kPendSpot, list);
}

/* ---------- 按键 ---------- */
struct Begin { int32_t why = 0, tier = 1; bool perfect = false; double err = 0, chain = 1, turn = 0; bool lip = false; double lipX = 0, lipZ = 0, lipTp = 0, dir = 0, T = 0, k = 1; bool wall = false; double x = 0, z = 0; bool little = false, idle = false; double cap = 0, bend = 0; int32_t slot = 0, from = -1; bool up = false; int32_t place = -1; };
double dirOf(const Input& i, double d) { return std::fabs(i.steer) > 0.3 ? sgn(i.steer) : d; }
double t0(const State& S) { return S.time - S.mo.chainT < pace::chain ? S.mo.chain + 1 : 1; }
struct Cut { double a, b; };
Cut cutOf(Act a) { switch (a) { case Act::Arc: return {0.18, 0.82}; case Act::Loop: return {0.08, 0.92}; case Act::Hop: return {0.25, 0.78}; case Act::Press: return {0.24, 0.78}; case Act::Spin: return {0.2, 0.84}; case Act::Slide: return {0.2, 0.8}; case Act::Layspin: return {0.22, 0.82}; case Act::Kip: return {0.2, 0.9}; case Act::Pose: return {0.15, 0.85}; default: return {0.1, 0.9}; } }
void emitMove(Core& sim, EventKind kind, int32_t id, bool air, bool perfect, double chain, bool little, int32_t tier, int32_t why, int32_t from = -1, int32_t place = -1) { sim.emit(kind, {double(id), double(sim.style), air ? 1.0 : 0.0, perfect ? 1.0 : 0.0, chain, little ? 1.0 : 0.0, double(tier), double(why), double(from), 0.0, double(place)}); }
void begin(Core& sim, State& S, int32_t id, const Begin& o) {
  S.mo.shown = S.time; const MoveDef& M = def(id); const AirDef& a = M.a; const GroundDef& g = M.g; const bool still = S.sp < 1.5; const double turns = M.air ? (a.count != 0 ? a.count : a.flip != 0 ? std::fabs(a.flip) : a.half / 2) : g.half != 0 ? g.half / 2 : 0;
  const double wd = o.dir != 0 ? o.dir : o.turn != 0 && !M.air ? o.turn : S.mo.histN % 2 ? -1 : 1, dir = !M.air && (g.act == Act::Arc || g.act == Act::Loop) ? orOne(sgn(o.turn)) : wd;
  MoveState m; m.has = true; m.id = id; m.style = sim.style; m.air = M.air; m.stage = code(Stage::Wind); m.dir = dir; m.turns = turns; m.perfect = o.perfect; m.chain = o.chain; m.T0 = m.T = or0(o.T); m.k = o.k; const Cut c = M.air ? Cut{0.24, 0.84} : cutOf(g.act); m.cut[0] = c.a; m.cut[1] = c.b; m.err = or0(o.err); if (o.lip) { m.hasLip = true; m.lipX = o.lipX; m.lipZ = o.lipZ; m.lipTp = o.lipTp; }
  m.need = M.air ? sim.need[id] : 0; m.size = M.size; m.tier = o.tier; m.why = o.why; m.little = o.little; m.idle = o.idle || still || (M.extra && id != M_::shifty); m.side = M.air ? 0 : g.act == Act::Layspin ? g.side : sideOf(sim, S, dir);
  m.quick = o.slot; m.cap = o.cap; m.bend = o.bend; m.place = o.place; if (id == M_::bonk) m.fix = true; if (o.wall) { m.hasWall = true; m.wall = V(o.x, sim.T.height(o.x, o.z), o.z); } S.mv = m;
  emitMove(sim, EventKind::Move, id, M.air || o.up, m.perfect, o.chain, m.little, o.tier, o.why, o.from, o.place);
}
void veer(Core& sim, State& S, double d) { Begin b; b.err = 1; b.chain = S.mo.chain; b.turn = b.dir = d; b.little = b.idle = true; begin(sim, S, d > 0 ? M_::dodge_r : d != 0 ? M_::dodge_l : M_::speed_check, b); }
/* ---------- 按键组合 ---------- */
bool can(const Core& sim, int32_t id) { return !sim.moves.off[id] && (def(id).starter || sim.moves.owned[id]); }
/* 键位表里这个键现在做得成的动作，没有是 -1。没学会的、玩家关掉的都跳过；不用学的一直算学会 */
template <class F> int32_t keys(const Core& sim, const State& S, int32_t where, int32_t slot, bool shift, bool steer, F ok) {
  for (const ComboRow& r : kCombos) {
    if (r.style != sim.style || r.where != where || r.slot != slot || r.shift != shift || (r.dir && !steer) || (r.bend && S.mo.edge == 0) || (r.sw && !(S.dir < 0))) continue; int32_t b = -1; double bv = -1e9;
    for (int32_t j = 0; j < r.n; j++) { const int32_t id = r.ids[j]; if (!can(sim, id) || !ok(id)) continue; if (!r.mix) return id; const double v = rank(sim, S, id); if (v > bv) { bv = v; b = id; } } if (b >= 0) return b;
  } return -1;
}
/* 没按 A / D 时，贴着雪的弯往哪边：正拐着就接着拐；直滑接上一个弯的反方向，隔久了挑空的、离滚落线近的那边。那边做不成就换一边 */
double sideFor(Core& sim, const State& S, int32_t slot, const Around& X) {
  const MoveMind& mo = S.mo; double a = X.turn; if (a == 0) { if (mo.arcS != 0 && S.time - mo.arcT < 4) a = -mo.arcS; else { LookOut o; lookOut(sim, S, o); const auto see = [&](double d) { return mn(4, o.at(d * sim.P.g).t) + 0.5 * room(S, d); }; a = see(1) >= see(-1) ? 1 : -1; } }
  const auto ok = [&](double d) { Around Y = X; Y.turn = d; Y.link = Y.easy = true; return groundOk(sim, S, def(slot == kE ? M_::deep : sideOf(sim, S, d) > 0 ? M_::toe_drag : M_::heel_drag), Y); }; return ok(a) || !ok(-a) ? a : -a;
}
/* 没有提示时按 Q / E：就地做一个本流派的小动作；实在没地方就只压一下板 */
bool little(Core& sim, State& S, const Input& i, int32_t slot, bool said = false, bool snow = false) { // snow：没跳起来、落回雪面补做的，只挑板不离雪的，照单按算
  const int32_t id = sim.style; Profile& B = profile(sim, S, 0.9); const Around X = lookAround(sim, S, &B); const bool C = sim.P.combo.on > 0 && sim.moves.on, still = S.sp < 1.5; const double turn = std::fabs(i.steer) > 0.3 ? sgn(i.steer) : C && !still ? sideFor(sim, S, slot, X) : X.turn != 0 ? X.turn : 1; int32_t list[2] = {}, n = 2; const bool q = slot == kQ;
  if (S.sp < 1.5) { n = 1; list[0] = q ? M_::press_nose : M_::press_tail; } else if (id == code(Style::Carve)) { list[0] = q ? (sideOf(sim, S, turn) > 0 ? M_::toe_drag : M_::heel_drag) : M_::swap; list[1] = q ? M_::indy : M_::sp180; } else if (id == code(Style::Flat)) { list[0] = q ? M_::press_nose : M_::press_tail; list[1] = q ? M_::indy : M_::sp180; } else { list[0] = q ? M_::indy : M_::sp180; list[1] = q ? M_::press_nose : M_::press_tail; }
  const bool sh = i.shift && !snow; if (C && !still) { list[0] = keys(sim, S, kSnow, slot, sh, std::fabs(i.steer) > 0.3, [&](int32_t k) { const MoveDef& m = def(k); if (snow && (m.air || m.g.act == Act::Hop)) return false; if (m.air) return hopAt(sim, S, k, &B); Around Y = X; Y.turn = turn; Y.link = Y.easy = true; return groundOk(sim, S, m, Y); }); n = list[0] >= 0 ? 1 : 0; }
  if (C && S.sp < 0.8 && S.key == 0 && !S.finished && !wide(sim)) { Begin b; b.why = code(Why::Pose); b.err = 1; b.idle = true; begin(sim, S, q ? M_::pose_a : M_::pose_b, b); return true; } // 停着：摆个姿势
  for (int32_t j = 0; j < n; j++) { const int32_t k = list[j]; const MoveDef& m = def(k); bool ok = (C && !still) || S.sp < 1.5; if (!ok) { if (m.air) ok = hopAt(sim, S, k, j == 0 ? &B : nullptr); else { Around Y = X; Y.turn = turn; Y.link = true; ok = groundOk(sim, S, m, Y); } } if (ok) { Begin b; b.err = 1; b.chain = t0(S); b.turn = turn; b.dir = dirOf(i, 0); b.little = !C || still; b.cap = C && !still ? (std::fabs(i.steer) > 0.3 ? 9 : sim.P.combo.bend) : 0; b.slot = slot; b.T = m.air && S.sp >= 1.5 ? sim.hopT : 0; begin(sim, S, k, b); return true; } }
  if (C && !still) { bool any = false; for (const ComboRow& r : kCombos) if (r.style == id && r.where == kSnow && r.slot == slot && r.shift == sh) for (int32_t j = 0; j < r.n; j++) any = any || can(sim, r.ids[j]); if (!any) return false; } // 这个键上的全被玩家关掉了：不做
  double d; if (escape(sim, S, d, 1.95)) { veer(sim, S, said ? 0 : d); return true; } /* 前面有东西，不压板；提示上写着别的动作时只减速，不突然拐弯 */
  Begin b; b.err = 1; b.turn = turn; b.little = b.idle = true; b.slot = slot; begin(sim, S, q ? M_::press_nose : M_::press_tail, b); return true;
}
/* 就地挑这个键上最大的、做得成的；一个都没有就做最小的 */
bool best(Core& sim, State& S, const Input& i, int32_t slot, double chain, bool said) { Around X = lookAround(sim, S, nullptr); const int32_t m = S.sp > 1.5 && sim.moves.on ? pick(sim, S, slot, [&](int32_t id) { return spotFit(sim, S, X, id); }, true) : -1; if (m < 0) return little(sim, S, i, slot, said); Begin b; b.tier = def(m).size; b.err = 1; b.chain = chain; b.turn = X.turn; b.dir = dirOf(i, 0); b.T = def(m).air ? sim.hopT : 0; begin(sim, S, m, b); return true; }
/* 按下的这一刻，提示上的动作还做得成就做它；差得多了，换这个键上同一个地方做得成的。id 为 -1 = 这个地方不行了 */
struct Settled { int32_t id = -1; bool lip = false, wall = false, hasT = false; double T = 0; };
Settled settle(Core& sim, State& S, const OfferState& o, int32_t id) {
  const MoveDef& m = def(id); if (m.extra) return o.weak ? Settled{} : Settled{id}; const double t = S.time;
  if (o.lip) { if (t > o.end + 0.05) return {}; if (!o.weak) return {id, true}; double k; if (!lipNow(sim, S, o, k)) return {}; const Flight& L = sim.LP; if (airT(m, L) > sim.need[id] * tight(m)) return {id, true}; const double T = L.t; const int32_t q = pick(sim, S, o.slot, [&](int32_t j) { return lipFit(sim, S, sim.prof, L, j); }); return q >= 0 ? Settled{q, true, false, true, T} : Settled{}; }
  if (o.wall) { const WallAhead W = wallAhead(sim, S); if (!o.weak && !W.weak && (W.T == 0 || W.T * WALLK > pace::wall)) return {id, false, true}; const int32_t q = pick(sim, S, o.slot, [&](int32_t j) { return wallFit(sim, S, W.T * WALLK, j); }); return q >= 0 ? Settled{q, false, true, true, W.T * WALLK} : Settled{}; }
  const Around X = lookAround(sim, S, nullptr); return spotStill(sim, S, o, X) ? Settled{id} : Settled{};
}
bool press(Core& sim, State& S, const Input& i, int32_t slot) {
  MoveMind& mo = S.mo; const double t = S.time, lean = std::fabs(i.lean) > 0.3 ? sgn(i.lean) : 0; int32_t at_ = -1; for (int32_t j = 0; j < mo.offerN && at_ < 0; j++) if (at(mo, j).slot == slot) at_ = j; if (S.mv.has && S.mv.stage != code(Stage::Leave)) return false; if (at_ < 0) return little(sim, S, i, slot);
  const OfferState o = at(mo, at_); if (isDodge(o.id)) { mo.ignored = 0; drop(S, false, true); veer(sim, S, o.turn); return true; }
  int32_t m = o.id; if (lean != 0 && def(m).air && def(m).a.flip != 0 && def(m).a.flip * lean < 0) { const int32_t st = def(m).style, alt = pick(sim, S, slot, [&](int32_t q) { return def(q).air && def(q).a.flip * lean > 0 && def(q).style == st && sim.need[q] < o.T * 0.95; }); if (alt >= 0) m = alt; }
  const double err = t - o.at, chain = t - mo.chainT < pace::chain + o.lead ? mo.chain + 1 : 1; const Settled d = settle(sim, S, o, m); mo.ignored = 0; drop(S, false, true); if (d.id < 0) return best(sim, S, i, slot, chain, true);
  Begin b; b.why = o.why; b.tier = d.id == m ? o.tier : o.tier < def(d.id).size ? o.tier : def(d.id).size; b.perfect = std::fabs(err) <= pace::perfect; b.err = err; b.chain = chain; b.turn = o.turn; if (d.lip || o.id == M_::bonk) { b.lip = true; b.lipX = o.x; b.lipZ = o.z; b.lipTp = o.at + pace::crouch; } b.dir = dirOf(i, 0); b.T = d.hasT ? d.T : o.T; b.k = o.k; b.wall = d.wall; b.x = o.x; b.z = o.z; begin(sim, S, d.id, b); return true;
}

/* 收尾：成功或失败 */
void report(Core& sim, State& S, MoveState& mv) {
  MoveMind& mo = S.mo; constexpr double BASE[4] = {0, 120, 260, 520}; const double score = mv.idle ? 0 : jround((BASE[mv.size] * (1 + 0.35 * mx(0, mv.turns - 0.5)) + (S.lastAir.has && mv.air ? 90 * S.lastAir.time : 0)) * (mv.perfect ? 1.5 : 1) * (mv.little ? 0.5 : 1)); mv.done = true;
  if (!mv.idle) { mo.hist[mo.histN++] = mv.id; if (mo.histN > 8) { for (int32_t i = 1; i < mo.histN; i++) mo.hist[i - 1] = mo.hist[i]; mo.hist[--mo.histN] = 0; } mo.chain = mv.chain; mo.chainT = S.time; mo.lastEnd = S.time - 1; if (sim.moves.on && mv.id < kMoveCount) sim.moves.fresh[mv.id] = false; }
  sim.emit(EventKind::MoveDone, {double(mv.id), double(mv.style), mv.perfect ? 1.0 : 0.0, mv.chain, score, mv.little ? 1.0 : 0.0, double(mv.tier), double(mv.why), mv.turns, 0.0, double(mv.place)});
}
void endMove(Core& sim, State& S, bool ok, Miss why) {
  if (!S.mv.has) return; MoveState mv = S.mv; MoveMind& mo = S.mo; S.mv = MoveState{}; S.mg = MoveGround{}; if (!ok) { sim.emit(EventKind::MoveMiss, {double(mv.id), double(code(why)), double(mv.stage), mv.little ? 1.0 : 0.0, 0.0, double(mv.place)}); if (why == Miss::NoLift) { mo.chainT = S.time; return; } mo.chain = 0; mo.calm = S.time; return; }
  if (mv.done) return; report(sim, S, mv);
}
void finish(Core& sim, State& S, MoveState& m, double turns) { m.turns = truthy(m.turns) ? m.turns : jround(turns * 100) / 100; m.stage = code(Stage::Leave); m.ot = 0; m.phase = mx(m.phase, m.cut[1]); report(sim, S, m); if (m.hasThen) { MoveState q = m; q.id = m.thenId; q.size = 1; q.turns = 0; q.hasThen = false; q.done = false; q.chain = m.chain + 1; report(sim, S, q); } /* 空中追加的抓板：落稳了才算 */ S.mg = MoveGround{}; }

/* ---------- 每个子步 ---------- */
void out(const Core& sim, State& S, MoveState& m, Input& i, double dt) {
  m.ot = or0(m.ot) + dt; m.phase = mx(m.phase, lerp(m.cut[1], 1, mn(1, m.ot / 0.4))); if (truthy(m.hold)) { i.steer = m.hold; i.analog = true; S.mg = MoveGround{}; S.mg.has = true; S.mg.g = 1.1; S.mg.low = 0.4 * (1 - m.ot / 0.4); }
  else { const MoveDef& M = def(m.id); const double k = 1 - m.ot / 0.4; if (!M.air && (M.g.act == Act::Arc || M.g.act == Act::Loop) && k > 0) { S.mg = MoveGround{}; S.mg.has = true; S.mg.low = m.soft ? sim.P.combo.ease * (M.g.low != 0 ? M.g.low : 0.3) * k : (M.g.low != 0 ? M.g.low : 0.3) * k; if (!m.soft) { S.mg.ease = m.cap > 0; S.mg.g = 1.05; S.mg.edge = mx(0.1, (M.g.hasEdge ? M.g.edge : 9) * k); } } } // 从贴地里起来：弯度跟着身子慢慢收
  if (m.ot > 0.4) S.mv = MoveState{};
}
/* 空中动作的起手：对准起跳点、蹲下，到点了蹬。先压板再弹的，蹲的时候把板压到一头 */
void windAir(Core& sim, State& S, MoveState& m, Input& i, double dt) {
  const AirDef& M = def(m.id).a; const Params& P = sim.P; const bool aim = m.place >= 0 && !m.hasWall && spotAim(sim, S, m); const double tmin = m.hasLip ? 0 : pace::crouch * (M.press != 0 ? 1.15 : 1);
  if (m.hasWall) { i.jump = false; m.phase = mx(m.phase, m.cut[0] * smooth(0, 0.3, m.t)); if (m.t > 1.1 || (S.v.y < 0.3 && m.t > 0.2)) endMove(sim, S, false, Miss::NoLift); return; } // 上墙：不蹬，墙自己送出去
  if ((m.hasSkim && S.time - m.skim > 1 && !aim) || (S.sp < 2 && m.t > 0.4 && !(aim && S.sp > 0.5))) return endMove(sim, S, false, Miss::NoLift); // 没飞起来：收掉
  i.steer = 0; i.analog = true; i.brake = 0; i.crouch = 0; i.jump = false; S.fired = false;
  if (m.pushAt >= 0) { m.phase = mn(m.cut[0], m.phase + dt * 0.5); if (S.time - m.pushAt > 0.7 && is(S, Mode::Ride) && S.pushT <= 0) endMove(sim, S, false, Miss::NoLift); pressBoard(S, 0, dt); return; } // 正在蹬，等离地
  S.charge = mn(1, S.charge + dt / 0.34); i.crouch = 1; S.held = true; double tau = m.t < tmin ? tmin - m.t : 0; if (M.press != 0) pressBoard(S, M.press, dt);
  if (m.hasLip && !m.fix) {
    if (tickOf(S) % 8 == 0 || !m.hasTau) {
      const Profile& B = profile(sim, S); const double w = !m.hasTau ? mx(0, m.lipTp - S.time) : m.tau; if (!m.hasDue) { m.hasDue = true; m.due = m.lipTp + 0.12; } const double last = m.due - S.time; /* 最好的点会随着重算往后挪，不设期限就一直蹲着不跳 */ const Flight& L = bestPush(sim, S, B, m.k, clampv(w - 0.1, 0, mx(0, last)), mx(0, mn(mx(0.03, w + 0.1), last)), sim.LP, -1, 0.033);
      if (L.i > 0) { if (m.hasSkim) { /* 颠过一下，原先算好的落点作废：挑落得稳的力气再跳；一个都没有就照原来的跳 */ const auto ok = [&](double k) { const Flight& Q = bestPush(sim, S, B, k, L.tp, L.tp, sim.LQ, -1, 0.033); return Q.i > 0 && landing(sim, B, Q, 0.72) > 0; }; if (!(L.t >= m.need && ok(m.k))) for (const double k : POPS) if (ok(k)) { m.k = k; break; } } m.lipX = L.x; m.lipZ = L.z; m.lipTp = S.time + L.tp; m.tau = L.tp; m.T = L.t; m.vy = L.vy; m.vh = L.vh; } else m.tau = mx(0, w - 0.033);
      m.hasTau = true; m.tau = mn(m.tau, mx(0, last));
    } else m.tau -= dt; tau = m.tau;
  } else if (m.fix) { S.mg = MoveGround{}; S.mg.has = true; S.mg.aim = true; tau = m.lipTp - S.time; }
  if (m.hasSkim) tau = mx(tau, 0.14 - (S.time - S.landT)); // 刚颠了一下：先站稳、蹲住，再蹬
  m.phase = mx(m.phase, lerp(m.phase, m.cut[0], clampv(dt / mx(dt, tau + pace::press), 0, 1)), m.cut[0] * 0.45 * smooth(0, 0.11, m.t));
  if (tau <= 0 && S.free < 0.12) { S.pushT = 0.5; S.pushK = mn(m.k, (0.3 + 0.7 * S.charge) * mx(1, m.k)) * (m.perfect ? 1.05 : 1); S.leg0 = S.h; S.popV = P.push.speed * (1 + P.push.fast * smooth(4, 13, S.sp)); S.charge = 0; S.chargeT = 0; S.held = false; i.crouch = 0; m.pushAt = S.time; sim.emit(EventKind::Pop, {S.pushK}); }
  else if (S.time - S.lastLoad > 0.4 && m.t > 2.5 && !aim) endMove(sim, S, false, Miss::NoLift);
}

/* 贴雪动作 */
void ground(Core& sim, State& S, MoveState& m, const GroundDef& g, Input& i, double dt) {
  const double D = m.dir; const Act a = g.act; const bool mine = m.cap > 0 && a == Act::Arc;
  if (mine && (i.steer * D < -0.3 || (m.t > 0.15 && (S.time - S.landT < 0.05 || S.bal < 0.55)))) { if (m.stage != code(Stage::Go) || m.gt < g.dur[0] * 0.4) m.idle = true; return finish(sim, S, m, m.ang / 6.283); } // 按键做的弯，往反方向一按就还给玩家，被颠起来或者站不稳也马上收；刚起手的不给分
  if (mine && !m.soft && (!m.hasNext || m.t >= m.next)) { m.hasNext = true; m.next = m.t + 0.1; m.soft = S.sp > sim.P.combo.calm && !smoothArc(sim, S, g, D, g.g > 1.5); } // 又快又颠：照平常拐弯的力度，身子少蹲一点，留着腿吸震
  i.brake = 0; i.crouch = 0; i.jump = false; i.analog = true; MoveGround& mg = S.mg; const auto fresh = [&]() { mg = MoveGround{}; mg.has = true; };
  if (a == Act::Arc || a == Act::Loop) {
    const bool lp = a == Act::Loop; const double w = S.sp > 1 ? or0(S.aP) * D / S.sp : 0; m.ang += mx(0, w) * dt; const double goal = lp ? 2 * kPi : 0, lo = g.hasDur ? g.dur[0] : 2.2, hi = g.hasDur ? g.dur[1] : 7;
    i.steer = D; if (m.stage == code(Stage::Wind) && (std::fabs(S.phi) > 0.7 * jatan(g.g) || m.t > 0.55)) { m.stage = code(Stage::Go); m.hasGt = true; m.gt = 0; }
    const double lim = m.cap != 0 ? m.cap : m.bend, e = lp ? clampv((goal - m.ang) / 0.6, 0, 1) : !m.hasGt ? 1 : smooth(hi, hi - 0.3, m.gt) * (lim != 0 ? smooth(lim, lim - 0.25, m.ang + w * 0.4) : 1); fresh(); mg.g = g.g * lerp(0.75, 1, e); mg.low = g.hasLow ? g.low : smooth(1, 1.5, g.g); mg.loop = lp; mg.slash = g.slash; mg.edge = g.hasEdge ? g.edge : 9; mg.ease = m.cap > 0; if (m.soft) { fresh(); mg.low = sim.P.combo.ease * (g.low != 0 ? g.low : 0.3); }
    if (m.stage == code(Stage::Go)) { m.gt += dt; const double left = lp ? goal - m.ang : room(S, D) - 0.12; const bool end = lp ? left < 0.08 : m.gt > hi || (left < 0 && m.gt > lo * 0.6) || (lim > 0 && m.ang + w * 0.4 > lim); m.phase = mx(m.phase, lp ? lerp(m.cut[0], m.cut[1], clampv(m.ang / goal, 0, 1)) : lerp(m.cut[0], m.cut[1], clampv(m.gt / hi, 0, 1))); if (end) finish(sim, S, m, lp ? 1 : m.ang / 6.283); else if (lp && (S.sp < 3 || m.gt > hi)) endMove(sim, S, false, Miss::Speed); } else m.phase = mx(m.phase, m.cut[0] * clampv(m.t / 0.5, 0, 1));
    return;
  }
  const double dur = g.dur[0];
  if (a == Act::Dodge) { // 拐到刚好让开就停，马上把方向还给玩家；中途往回按也立刻停
    const double u = sgn(i.steer); m.stage = code(Stage::Go); m.phase = clampv(m.t / dur, 0, 1); S.mo.chainT = mx(S.mo.chainT, S.time - pace::chain * 0.5 * (S.mo.chain > 0 ? 1 : 9)); if (std::fabs(i.steer) > 0.3 && u != g.side) return finish(sim, S, m, 0);
    if (!m.hasNext || m.t >= m.next) { m.hasNext = true; m.next = m.t + 0.05; LookOut see; lookOut(sim, S, see); const double G = sim.P.g; if (m.t > 0.2 && see.at(0).t > 8) return finish(sim, S, m, 0); m.pow = 1; for (const double k : TURN) if (see.at(g.side * k * G).t > 8) { m.pow = k; break; } } if (m.t > dur) return finish(sim, S, m, 0); i.steer = g.side * m.pow; return;
  }
  if (a == Act::SpeedCut) { m.stage = code(Stage::Go); m.phase = clampv(m.t / dur, 0, 1); i.analog = false; i.brake = 1; if (m.t > dur) finish(sim, S, m, 0); return; }
  if (a == Act::Kip) { mg = MoveGround{}; i.analog = false; m.phase = mn(1, mx(m.phase, 0.9) + dt / 0.6); if (m.phase >= 1) finish(sim, S, m, 0); return; } // 已经站起来了
  if (a == Act::Pose) { if (!m.hasSteer0) { m.hasSteer0 = true; m.steer0 = i.steer; } if (std::fabs(m.steer0) != std::fabs(i.steer) || m.t > dur || S.sp > 1.5) return finish(sim, S, m, 0); i.brake = 0.6; m.stage = code(Stage::Go); m.phase = clampv(m.t / dur, 0, 1); return; }
  if (a == Act::Hop) { // 弹起换刃：借弯底攒的劲离地，身子从一侧倒到另一侧
    if (m.pushAt < 0) { if (!m.hasKeep) { m.hasKeep = true; const double q = sgn(S.phi) * S.dir; m.keep = truthy(q) ? q : D; } i.steer = m.keep; const bool big = std::fabs(S.phi) > 42 * DEG; if (big) i.steer = 0; fresh(); mg.g = big ? 0.6 : 1.05; mg.low = 0.5; m.phase = m.cut[0] * mn(1, m.t / 0.3); if (m.t > 0.16 && (std::fabs(S.phi) < 44 * DEG || m.t > 0.7)) { const double vn = std::sqrt(2 * sim.P.g * S.n.y * g.h); m.pushAt = S.time; S.pushT = 0.4; S.pushK = 1; S.popV = vn; S.leg0 = S.h; S.charge = 0; sim.emit(EventKind::Pop, {0.5}); } }
    else { i.steer = 0; m.phase = mn(m.cut[0] + 0.04, m.phase + dt * 0.1); if (S.time - m.pushAt > 0.7 && S.pushT <= 0) endMove(sim, S, false, Miss::NoLift); } return;
  }
  /* 压板、板上转、横板：时间走固定曲线，转动由上下身反拧给，雪面阻力照算 */
  const double T = dur * (m.idle ? 0.8 : 1), k = m.t / T, c0 = m.cut[0], c1 = m.cut[1]; m.phase = clampv(k, 0, 1); if (k < c0) m.stage = code(Stage::Wind); else if (k < c1) m.stage = code(Stage::Go); i.steer = 0; const double u = clampv((k - c0) / (c1 - c0), 0, 1);
  const double end = g.roll ? (u < 0.5 ? 1 : -1) : g.end; const bool on = k > 0.02 && k < c1 - 0.04; fresh(); mg.flat = true; mg.g = 0.3; mg.low = a == Act::Layspin ? 0.9 : 0.25; mg.pk = on ? end : 0; const auto psi = [&]() { if (!m.yaw0 && k > c0) { m.yaw0 = true; m.psi = 0; } return m.yaw0; };
  if (g.half != 0) { const double goal = D * kPi * g.half, s = u * u * u * (u * (u * 6 - 15) + 10); if (psi()) { mg.hasYaw = true; mg.yawWant = goal * s; mg.yawRate = goal * 30 * u * u * (1 - u) * (1 - u) / (T * (c1 - c0)); } }
  if (a == Act::Layspin) { const double q = smooth(0.02, c0 + 0.06, k) * smooth(0.97, c1 - 0.08, k); mg.hasLay = true; mg.layPhi = g.side * reg(sim) * g.lay * DEG * q; mg.layK = q; mg.layEdge = g.edge; mg.layDrag = g.hand ? 0.05 : 0.12; mg.low = 0.25 + (g.hand ? 0.35 : 0.65) * q; S.hand = mx(S.hand, q > 0.6 ? 0.1 : 0); }
  if (a == Act::Slide) { const double goal = D * 84 * DEG; if (psi()) { mg.hasYaw = true; mg.yawWant = goal * smooth(0, 0.35, u) * smooth(1, 0.65, u); mg.yawRate = 0; } }
  if (k >= 1) finish(sim, S, m, m.turns);
}

/* 离地才发现飞不了预计那么久：换成这点时间做得完的，不硬转。Tup：不翻的动作能用的滞空 */
void fitDown(Core& sim, MoveState& m, double T, double Tup) {
  const AirDef A = def(m.id).a; const MoveSet& M = sim.moves; int32_t b = -1; for (int32_t q = 0; q < kMoveCount; q++) { const MoveDef& d = def(q); if (!d.air || d.a.wall || d.a.tree || d.a.sw || (M.on && !M.owned[q])) continue; const double n = sim.need[q]; if (n > (flips(d) ? T : Tup) || ((A.half != 0 || A.flip != 0) && d.a.flip != 0)) continue; if (b < 0 || n > sim.need[b]) b = q; }
  if (b < 0) b = M_::indy; const int32_t from = m.id; m.id = b; m.size = def(b).size; m.turns = def(b).a.half / 2; m.need = sim.need[b]; m.tier = 1; if (from != b) emitMove(sim, EventKind::Move, b, true, false, m.chain, m.little, 1, m.why, from, m.place);
}
bool real(const MoveState& m) { return m.air && !m.hasWall && m.need > 0.3; }
/* 回到起手：台口在前面就重新找最好的蹬点，不在就马上再蹬一次；一秒内还飞不起来就收掉（windAir） */
void windAgain(State& S, MoveState& m) { if (!m.hasSkim) { m.hasSkim = true; m.skim = S.time; } m.stage = code(Stage::Wind); m.fly = FlyState{}; m.pushAt = -1; S.charge = mx(S.charge, 0.8); if (m.hasLip && !m.fix) { m.lipTp = S.time + 0.05; m.due = mx(m.hasDue ? m.due : 0, S.time + 0.3); m.hasDue = true; m.hasTau = false; m.tau = 0; } else { m.hasTau = true; m.tau = 0; } }
void grabNow(Core& sim, State& S, int32_t q, Begin b, double left) { b.chain = t0(S); b.T = left; begin(sim, S, q, b); setOffers(S.mo, {}); S.mo.lastEnd = S.time; MoveState& m = S.mv; m.stage = code(Stage::Go); m.phase = m.cut[0]; m.dur = left; m.mid = true; startFly(sim, S, m, def(q)); }
/* 收紧以后转得够不够再多半圈：角动量不变，只能靠收身 */
int32_t upgrade(Core& sim, const State& S, const MoveState& m, double left) { const AirDef& M = def(m.id).a; const FlyState& F = m.fly; if (M.half == 0 || M.flip != 0 || M.tilt != 0 || F.sig > 0.75) return -1; const int32_t q = pick(sim, S, kE, [&](int32_t j) { const MoveDef& d = def(j); return d.air && d.a.half == M.half + 1 && d.a.tilt == 0 && d.a.flip == 0; }); if (q < 0) return -1; const double need = kPi * (M.half * (1 - F.sig) + 1); const auto& I = sim.P.body.Ispin; return F.L / lerp(I[1], I[0], 0.85) * (left - 0.16) > need * 1.05 ? q : -1; }
bool grabOnly(const MoveDef& d) { return d.air && d.a.half == 0 && d.a.flip == 0 && !d.a.tree && !d.a.wall; }
} // namespace

/* 压板：S.pk 从 0（踩平）到 ±1（只剩板头或板尾着雪） */
void pressBoard(State& S, double want, double dt, double w) { const double a = w * w * (want - S.pk) - 2 * w * S.pkV; S.pkV += a * dt; S.pk += S.pkV * dt; if (want == 0 && std::fabs(S.pk) < 1e-4 && std::fabs(S.pkV) < 1e-3) S.pk = S.pkV = 0; }

void moveCut(Act a, double& c0, double& c1) { const Cut c = cutOf(a); c0 = c.a; c1 = c.b; }
/* 滑行时：改写输入、给出 S.mg（贴雪动作对受力的要求）。返回后 ride 照常走 */
void moveStep(Core& sim, State& S, Input& i, double dt) {
  MoveMind& mo = S.mo; S.mg = MoveGround{};
  if (std::fabs(S.phi) > 0.25) { const double s = sgn(S.phi) * S.dir; if (s != mo.arcS) { mo.arcN = S.time - mo.arcT < 2.6 ? mo.arcN + 1 : 1; mo.arcS = s; } mo.arcT = S.time; } else if (S.time - mo.arcT > 2.6) mo.arcN = 0;
  if (!sim.moves.on && !S.mv.has) return; bool down = i.act && i.act != mo.act; mo.act = i.act; if (down && i.act == 1 && !i.jump && spotPress(sim, S)) down = false; /* 到了地点跟前，Q 归地点；按着空格的归组合键 */ if (S.spot.early.id >= 0 && i.jump) spotForget(S); /* 按早了记着的，按空格就作废；轮到了由 spotStep 当步按下 */ const auto busy = [&]() { return S.mv.has && S.mv.stage != code(Stage::Leave); };
  const auto offered = [&]() { for (int32_t j = 0; j < mo.offerN; j++) if (at(mo, j).slot == i.act) return true; return false; };
  const bool C = sim.P.combo.on > 0, key = (i.jump && !S.fired) || (!S.mv.has && ((!i.jump && S.held) || S.popT > 0 || S.pushT > 0 || S.launch)); /* 松开空格到真正离地还有一小段，按着滑过包顶自己蹬出去也一样 */ mo.sk = std::fabs(i.steer) > 0.3 ? sgn(i.steer) : 0; if (C && sim.moves.on) {
    const MoveState& m = S.mv; if (key && !mo.jp && m.has && m.quick && m.stage == code(Stage::Wind) && m.t < sim.P.combo.join && !down) { const int32_t q = m.quick; endMove(sim, S, false, Miss::NoLift); mo.arm = q; } // 先碰到 Q / E、紧接着按下空格：当成一起按的
    else if (key && down && !offered() && !(m.has && m.air && m.stage == code(Stage::Wind))) mo.arm = mo.arm == i.act ? 0 : i.act;
    else if (mo.arm && !i.jump && !S.held && !(S.popT > 0) && !(S.pushT > 0) && !S.launch && !(S.keepC > 0)) mo.arm = 0;
  } mo.jp = i.jump;
  if (isRide(S)) {
    if (down && !(C && key && !offered())) press(sim, S, i, i.act); else if (mo.queue.has) { const QueueState q = mo.queue; const auto& K = sim.P.combo; const double d = S.time - S.landT; if (S.time - q.t > 1 || busy() || (q.snow && (key || d > K.late2))) mo.queue = QueueState{}; else if (q.snow ? d >= K.settle && S.hand <= 0 && S.bal > 0.6 && little(sim, S, i, q.slot, false, true) : press(sim, S, i, q.slot)) mo.queue = QueueState{}; } // 快落地时按的，落稳就做
    if ((tickOf(S) % pace::every == 0 || (mo.pend.has && mo.pend.kind == kPendLip && !mo.offerN && tickOf(S) % pace::again == 0)) && !busy()) think(sim, S); else if (busy() && mo.offerN) drop(S, false, true);
  }
  if (S.spot.go.id >= 0) spotRun(sim, S, i); MoveState& m = S.mv; if (!m.has) return; m.t += dt; i.spin = i.flip = 0; i.grab = 0;
  if (m.stage == code(Stage::Leave)) { out(sim, S, m, i, dt); return; }
  if (def(m.id).air) windAir(sim, S, m, i, dt); else ground(sim, S, m, def(m.id).g, i, dt);
}

/* 摔倒爬起来时按键：一下弹起来。站起来的路线不变，只是走得快 */
void moveGetup(Core& sim, State& S, const Input& i, double dt) {
  if (!sim.moves.on || struck(sim, S)) return; /* 撞上障碍摔的，按什么键都不会快 */ MoveMind& mo = S.mo; UpState& u = S.up; const bool down = i.act && i.act != mo.act; const double k = S.modeT / u.span; mo.act = i.act;
  if (wide(sim) && !u.asked && k > 0.02 && k < 0.4 && (0.6 - k) * u.span > pace::hold + 0.02) { u.asked = true; Opt d; d.why = code(Why::Getup); d.t = d.lead = 0.1; d.keep = mx(0.3, (0.55 - k) * u.span); Offers L; L.add(offer(S, kE, M_::kipup, d)); show(sim, S, L); }
  if (mo.offerN && (k > 0.6 || S.time > mo.a.end)) drop(S, false);
  if (down && !S.mv.has && k < 0.6) { drop(S, false, true); Begin b; b.why = code(Why::Getup); b.idle = true; begin(sim, S, M_::kipup, b); u.hasKip = true; u.kip = 0; }
  if (S.mv.has && u.hasKip && u.kip < 0.12) { const double q = jexp(-dt / 0.12 * 0.62); u.kip += dt; S.modeT *= q; u.span *= q; } // 0.12 秒里把剩下的时间压到一半多一点
  if (S.mv.has) { S.mv.t += dt; S.mv.phase = mx(S.mv.phase, 0.9 * clampv(S.modeT / u.span, 0, 1)); S.mv.stage = code(Stage::Go); }
}

namespace {
/* 人已经在空中了，从现在开始做。from 是正在做、要换掉的动作，-1 是没有；amt 只有兜底才给：做到几成 */
void airGo(Core& sim, State& S, int32_t id, double T, bool mid, double dir, int32_t tier, Why why, int32_t from = -1, double amt = 0, int32_t place = -1, bool perfect = false) {
  Begin b; b.place = place; b.perfect = perfect; b.chain = from >= 0 ? S.mv.chain : t0(S); if (from >= 0) S.mv = MoveState{}; b.why = code(why); b.tier = tier; b.turn = b.dir = dir; b.T = T; b.from = from; b.up = true; b.little = amt != 0; begin(sim, S, id, b);
  MoveState& m = S.mv; m.stage = code(Stage::Go); m.phase = m.cut[0]; m.dur = T; m.fix = true; m.mid = mid; m.dir = dir != 0 ? dir : m.dir; if (!def(id).air) { m.hasKeep = true; m.keep = -dir; } m.amt = amt; startFly(sim, S, m, def(id));
}
/* 兜底：滞空连表里最小的都不够。E 把板拧出去再拧回来；Q 手往下够一下就回来，够到几成看滞空。这个键上的全被关掉了、自己正转着，就不做 */
bool soft(Core& sim, State& S, int32_t where, int32_t slot, bool mid) {
  const auto& C = sim.P.combo; const double T = hopTime(sim, S); const AirState& a = S.air; if (T < (slot == kE ? C.softE : C.soft) || std::fabs(a.spin) + std::fabs(a.flip) > 0.5 || std::fabs(S.keepW) > 0.15 || std::fabs(S.keepF) > 0.15) return false;
  int32_t first = -1; for (const ComboRow& r : kCombos) if (r.style == sim.style && r.where == where && r.slot == slot) for (int32_t j = 0; j < r.n && first < 0; j++) if (can(sim, r.ids[j])) first = r.ids[j]; if (first < 0) return false;
  if (slot == kE) airGo(sim, S, M_::shifty, T, mid, S.mo.sk != 0 ? S.mo.sk : tickOf(S) % 2 ? 1 : -1 /* 没按 A / D，左右都有 */, 1, Why::Hop, -1, mn(1, T / C.full)); else { const int32_t q = can(sim, M_::indy) ? M_::indy : first; airGo(sim, S, q, T, mid, S.mo.sk, 1, Why::Hop, -1, clampv(T / sim.need[q], 0.35, 0.95)); } return true;
}
/* 起跳了，或者刚离地不久：照空格那几格做。T 还有多久落地。返回假 = 滞空不够，就是普通一跳 */
bool jumpKey(Core& sim, State& S, int32_t slot, double T, bool mid, int32_t from = -1) {
  const auto& C = sim.P.combo; const MoveMind& mo = S.mo; const double H = mx(T, hopTime(sim, S)); /* 松雪里 T 估短了；抓板不怕估错，转圈的还照 T */ const int32_t id = keys(sim, S, kJump, slot, false, mo.sk != 0, [&](int32_t q) { const MoveDef& m = def(q); return m.air ? !(m.a.sw && S.dir > 0) && (m.a.half != 0 || m.a.flip != 0 ? T : H) >= sim.need[q] : m.g.act == Act::Hop && T >= (m.g.half != 0 ? C.hop : C.swap); });
  if (id < 0) return false; airGo(sim, S, id, T, mid, def(id).air ? mo.sk : -mo.edge, def(id).size, Why::Hop, from); return true;
}
/* 连兜底都来不及：记下来，落稳了在雪上补做一个，和单按这个键一样 */
bool later(Core& sim, State& S, int32_t slot) { if (hopTime(sim, S) < (slot == kE ? sim.P.combo.softE : sim.P.combo.soft)) { S.mo.queue = QueueState{}; S.mo.queue.has = true; S.mo.queue.slot = slot; S.mo.queue.t = S.time; S.mo.queue.snow = true; } return true; }
/* 空中追加：多转半圈；抓一下板 */
void more(Core& sim, State& S, int32_t q, int32_t tier, int32_t why) { MoveState& m = S.mv; const double ch = m.chain + 1; m.second = true; m.id = q; m.size = def(q).size; m.turns = def(q).a.half / 2; m.chain = ch; m.fly.half = def(q).a.half; emitMove(sim, EventKind::Move, q, true, false, ch, false, tier, why, -1, m.place); }
void holdOn(Core& sim, State& S, int32_t q, int32_t tier, int32_t why) { MoveState& m = S.mv; const double ch = m.chain + 1; m.second = true; m.hasGrab = true; m.grabId = q; m.grabAt = S.time; m.fly.grab = def(q).a.grab; m.hasThen = true; m.thenId = q; emitMove(sim, EventKind::MoveAdd, q, true, false, ch, false, tier, why, -1, m.place); }
/* 空中：Q / E 和换刃。返回真 = 这一下按键用掉了 */
bool airKeys(Core& sim, State& S, const Input& i, double left, bool down, double fresh) {
  const auto& C = sim.P.combo; MoveMind& mo = S.mo; const AirState& a = S.air; const bool has = S.mv.has, turning = !has && (std::fabs(a.spin) + std::fabs(a.flip) > 0.5 || std::fabs(S.keepW) > 0.15 || std::fabs(S.keepF) > 0.15), sw = has && S.mv.fix && S.mv.id == M_::swap; const int32_t slot = i.act;
  if (mo.arm && !a.jumped && !i.jump && !has && a.t > 0.05) { if (a.t + left > 0.5 && jumpKey(sim, S, mo.arm, left, true)) { mo.arm = 0; S.keepC = 0; return down; } } // 蓄着力被颠起来、在空中才松手：飞得够久就做，不够就等落地那一下蹬
  if (down) {
    if ((!has || sw) && a.jumped && a.t <= C.late && !(turning && slot == kQ) && jumpKey(sim, S, slot, left, true, has ? S.mv.id : -1)) return true;
    if (!has && turning) { if (slot == kQ && left > 0.32) { mo.hand = 1; return true; } return false; } // 自己预转出来的：接着转，顺手抓板
    if (!has) {
      const int32_t id = left > 0.32 ? keys(sim, S, kFly, slot, false, false, [&](int32_t q) { return def(q).a.tmin <= left + 0.05; }) : -1; if (id >= 0) { airGo(sim, S, id, left, true, 0, 1, Why::Hop); return true; }
      if (left <= 0.32 && i.jump && !a.jumped) { mo.arm = mo.arm == i.act ? 0 : i.act; return true; } // 按着空格蓄力，被小坎颠了一下：照样记住，等松开再做
      return soft(sim, S, a.jumped && a.t <= C.late ? kJump : kFly, slot, true) || (a.jumped ? later(sim, S, slot) : left > 0.32);
    }
    const MoveState& m = S.mv; if (m.second || sw || left < 0.3) return true; if (!def(m.id).air) return true; const AirDef& M = def(m.id).a;
    const int32_t up = slot == kE ? upgrade(sim, S, m, left) : -1; if (up >= 0) { more(sim, S, up, 1, code(Why::Hop)); return true; }
    if (M.grab == 0 && !M.open) { const int32_t id = keys(sim, S, kFly, slot, false, false, [&](int32_t q) { return def(q).a.tmin <= left + 0.1; }); if (id >= 0 && id != m.id) holdOn(sim, S, id, 1, code(Why::Hop)); } return true;
  }
  if (fresh != 0 && left >= (has ? C.again : C.left) && !turning && !a.wall.has && (a.jumped || !i.jump)) {
    MoveState& m = S.mv; if (!has && mo.edge != 0 && fresh == -mo.edge) airGo(sim, S, M_::swap, left, true, fresh, 1, Why::Link);
    else if (sw && !m.back && fresh == m.keep) { m.back = true; m.keep = -m.keep; m.dir = fresh; m.mid = true; m.dur = left; startFly(sim, S, m, def(M_::swap)); } // 又按回来：换回去，只许一次
    else if (!has && mo.edge == 0) mo.lean = fresh;
  }
  return false;
}
} // namespace

/* 离地时：该开始转了吗。被小包颠起来、还没到起跳点的不算 */
bool moveTakeoff(Core& sim, State& S, bool pushing) {
  MoveMind& mo = S.mo; mo.edge = std::fabs(S.phi) > sim.P.combo.edge ? sgn(S.phi) * S.dir : 0; mo.lean = mo.leanA = 0; mo.hand = 0; MoveState& m = S.mv;
  if (!m.has || m.stage == code(Stage::Leave)) { m = MoveState{}; if (mo.arm && pushing && sim.moves.on && sim.P.combo.on > 0) { const int32_t s = mo.arm; mo.arm = 0; if (s == kQ && std::fabs(S.keepW) > 0.15) mo.hand = 1; /* 自己预转着：转照旧，顺手抓板 */ else return jumpKey(sim, S, s, S.pred.t, false) || soft(sim, S, kJump, s, false) || later(sim, S, s); } return false; } const MoveDef& M = def(m.id);
  if (!M.air && M.g.act != Act::Hop) {
    const Landing P = landSpot(sim, S.v, S.c); if (P.t < (M.g.act == Act::Press ? 0.5 : 0.22)) return false; /* 贴着雪做到一半被颠起来：飞得久就顺势抓一下板，不白做 */
    const int32_t q = M_::indy; if (P.t > sim.need[q] + 0.05 && landSafe(sim, S, P, P.t) > 0) { S.pred = P; S.mg = MoveGround{}; m.air = true; m.cut[0] = 0.24; m.cut[1] = 0.84; m.phase = 0.24; m.ang = 0; m.side = 0; m.fix = false; m.hasLip = false; m.lipX = m.lipZ = m.lipTp = 0; m.idle = false; const int32_t from = m.id; m.id = q; m.size = 1; m.turns = 0; m.need = sim.need[q]; m.tier = 1; emitMove(sim, EventKind::Move, q, true, false, m.chain, m.little, 1, m.why, from, m.place); m.stage = code(Stage::Go); m.dur = P.t; startFly(sim, S, m, def(q)); return true; }
    endMove(sim, S, false, Miss::Bump); return false;
  }
  if (m.place >= 0 && m.stage == code(Stage::Wind) && spotEarly(S, m)) return false; /* 助跑道上的小包，还没到地点：落回来接着蹲 */
  const Landing ls = landSpot(sim, S.v, S.c); if (real(m) && (S.air.t > 0.1 ? S.air.t : 0) + ls.t < (m.fix ? 0.16 : SHORT)) { windAgain(S, m); return false; } /* 只是在台面上颠了一下：不算起跳 */
  if (!pushing && m.pushAt < 0 && (!M.air || ls.t < m.need)) return false; S.pred = ls; { const double T = flips(M) && !m.hasWall ? ls.tf : ls.t; if (m.air && !m.fix && T < m.need * (T < ls.t ? 0.97 : 0.9)) fitDown(sim, m, T, ls.t); } m.stage = code(Stage::Go); m.phase = mx(m.phase, m.cut[0]); m.dur = S.pred.t; startFly(sim, S, m, def(m.id)); return true;
}
/* 落地：干净、勉强、扶地都算做成，摔了不算 */
void moveLand(Core& sim, State& S, LandKind kind) {
  MoveState& m = S.mv; if (!m.has || m.stage != code(Stage::Go) || !m.fly.has) return; const FlyState F = m.fly; m.fly = FlyState{}; if (kind == LandKind::Crash) return endMove(sim, S, false, Miss::Crash); if (real(m) && !F.hop && !m.fix && S.lastAir.has && S.lastAir.time < SHORT) { windAgain(S, m); return; } /* 台面还在往上抬，板离开一下又碰回来：不算做完 */
  m.landKind = code(kind); if (F.hop) { m.hold = (m.hasKeep && truthy(m.keep) ? -m.keep : 0) * (sim.A.air < 0.5 ? 0.6 : 1); S.key = m.hold * 0.8; S.steer = m.hold; }
  finish(sim, S, m, m.turns);
}
/* 空中：接抓板或再转半圈 */
void moveAir(Core& sim, State& S, Input& i, double left) {
  if (sim.moves.on && S.mv.has && S.mv.stage == code(Stage::Wind) && real(S.mv) && S.air.t > 0.1 && left > 0.15 && S.air.t + left > SHORT + 0.02) moveTakeoff(sim, S, true); // 离地时看着飞不久，其实飞起来了：顺势开始做
  if (!sim.moves.on) return; if (i.act == 1 && i.act != S.mo.act && !i.jump && spotPress(sim, S)) S.mo.act = 1; if (S.spot.early.id >= 0 && i.jump) spotForget(S); if (S.spot.go.id >= 0) spotLift(sim, S, left); MoveMind& mo = S.mo; const bool down = i.act && i.act != mo.act; MoveState& m = S.mv; const AirState& a = S.air; const double st = std::fabs(i.steer) > 0.3 ? sgn(i.steer) : 0, fresh = st != mo.sk ? st : 0; const bool all = wide(sim), C = sim.P.combo.on > 0; mo.sk = st; mo.jp = i.jump; if (st != mo.lean) mo.lean = 0; mo.act = i.act; if (mo.offerN && !mo.a.mid) drop(S, false); if (m.has && !m.fly.has) return; /* 蹬的时候被颠离一瞬间：动作还没真正起飞，空中的按键先不接 */
  const bool spinning = std::fabs(a.spin) + std::fabs(a.flip) > 0.5 && !m.has;
  if (tickOf(S) % pace::every == 0) {
    if (mo.offerN && left < (mo.a.mid ? 0.3 : 0)) drop(S, false);
    else if (all && !mo.offerN && left > pace::hold + 0.3 && a.t > 0.06 && !spinning && !(m.has && (m.second || !def(m.id).air || m.little)) && !(a.t + left < 0.62) && landSafe(sim, S, S.pred, left) > 0) {
      Offers list; Opt d; d.tier = left > 0.9 ? 2 : 1; d.why = code(a.jumped ? Why::Hop : Why::Bump); d.t = d.lead = mn(0.6, left - 0.4); d.keep = 0.12; d.air = true; const auto add = [&](int32_t slot, int32_t id) { OfferState o = offer(S, slot, id, d); o.mid = true; list.add(o); };
      if (!m.has || (def(m.id).a.grab == 0 && !def(m.id).a.open)) { const int32_t q = pick(sim, S, kQ, [&](int32_t j) { return grabOnly(def(j)) && !(m.has && j == m.id) && left > 0.45 && def(j).a.tmin < left + 0.1; }); if (q >= 0) add(kQ, q); }
      if (m.has && m.fly.has) { const int32_t up = upgrade(sim, S, m, left); if (up >= 0) add(kE, up); } if (list.n && !(m.has && m.t < 0) && (m.has || tipsOf(sim).small != 0 || (left > 0.9 && S.time - mo.lastOffer > pace::fly))) show(sim, S, list);
    }
  }
  const int32_t sl = i.act; int32_t j = -1; for (int32_t n = 0; n < mo.offerN && j < 0; n++) if (at(mo, n).slot == sl) j = n;
  if (C && !(down && j >= 0) && airKeys(sim, S, i, left, down, fresh)) return; if (!S.mv.has && mo.hand) i.grab = mo.hand;
  if (!down) return;
  if (j >= 0 && !at(mo, j).mid) { const OfferState o = at(mo, j); /* 还没按就被颠起来了：空中能抓就抓一下，来不及就等落地再做 */
    int32_t q = -1; if (!m.has && !spinning && left > 0.45) { q = pick(sim, S, sl, [&](int32_t n) { return grabOnly(def(n)) && def(n).a.tilt == 0 && def(n).a.tmin < left + 0.1; }); if (q < 0) q = M_::indy; } mo.ignored = 0; drop(S, false, true); if (q >= 0) { Begin b; b.why = o.why; b.tier = 1; grabNow(sim, S, q, b, left); } else mo.queue = {true, sl, S.time, false}; }
  else if (j >= 0) { const OfferState o = at(mo, j); const int32_t q = o.id; mo.ignored = 0; 
    if (m.has && def(q).a.half != 0) { drop(S, false, true); more(sim, S, q, o.tier, o.why); }
    else if (m.has) { drop(S, false, true); holdOn(sim, S, q, o.tier, o.why); }
    else { Begin b; b.why = o.why; b.tier = o.tier; b.perfect = std::fabs(S.time - o.at) <= pace::perfect; grabNow(sim, S, q, b, left); } }
  else if (!C && !m.has && !spinning && left > 0.32) { Begin b; b.why = code(Why::Bump); b.little = true; grabNow(sim, S, M_::indy, b, left); } else if (!m.has) mo.queue = {true, sl, S.time, false};
}

/* 打断：摔倒、传送、脱板 */
/* spot.cpp 用：在固定地点开始做一个；滑出去以后做一个小的；先把手上的都放下 */
void goSpot(Core& sim, State& S, int32_t id, const SpotGo& o) { Begin b; b.why = o.why; b.tier = o.tier; b.perfect = o.perfect; b.chain = t0(S); b.turn = o.turn; b.bend = o.bend; b.dir = o.dir; if (o.lip) { b.lip = true; b.lipX = o.x; b.lipZ = o.z; b.lipTp = o.tp; } b.T = o.T; b.k = o.k; if (o.wall) { b.wall = true; b.x = o.x; b.z = o.z; } b.place = o.place; begin(sim, S, id, b); }
void airSpot(Core& sim, State& S, int32_t id, double T, int32_t place, bool perfect, Why why) { airGo(sim, S, id, T, true, 0, 2, why, -1, 0, place, perfect); }
void clearForSpot(Core& sim, State& S) { if (S.mv.has && S.mv.stage != code(Stage::Leave)) endMove(sim, S, false, Miss::NoLift); autoDrop(sim, S); S.mo.queue = QueueState{}; S.mo.arm = 0; setOffers(S.mo, {}); }
double sideDir(const Input& i, double d) { return dirOf(i, d); }
void moveAbort(Core& sim, State& S, Miss why) { autoDrop(sim, S); spotQuit(sim, S, why); if (S.mv.has && S.mv.stage != code(Stage::Leave)) endMove(sim, S, false, why); S.mv = MoveState{}; S.mg = MoveGround{}; setOffers(S.mo, {}); S.mo.pend = PendState{}; S.mo.queue = QueueState{}; S.mo.ahead = AheadState{}; S.mo.calm = S.time; }
} // namespace sbcore
