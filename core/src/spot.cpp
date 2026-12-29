/* 固定的特技地点：前面有哪几个、现在能不能触发、按下去做什么。照网页版 spot.js。
   每 1/15 秒算一次，不分配内存；状态在 S.spot 里，倒带和存档跟着走。
   按下以后由这里定什么时候开始做：起跳的在台口蹬，不蹬的等自己滑出去再做，上墙的等快到沿口，贴雪的等到了地点。 */
#include "core.h"
#include "sbcore/moves_table.h"
#include "sbcore/spots.h"

#include <cstring>

namespace sbcore {
namespace {
namespace win { constexpr double open = 1.35, late = 0.12, push = 0.15, see = 1.2, wall = 0.45, rise = 0.6, perfect = 0.15, tune = 0.8, top = 0.3, wait = 5, tail = 30, slow = 0.5, early = 0.4, keep = 0.5, stay = 0.5, closer = 5; }
namespace lim { constexpr double far = 200, near = 6, ahead = 0.35, reset = 150, busy = 3, lost = 25, slack = 1.35, off = 1, air = 0, air2 = 0.5, hop = 0.5; }
constexpr double G = 9.81;
int32_t idOf(double v) { return static_cast<int32_t>(v); }
/* 往右拐时踩的是哪条刃：1 前刃，-1 后刃 */
double sideOf(const Core& sim, const State& S, double turn) { return sgn(turn) * S.dir * (sim.P.goofy ? -1 : 1); }
/* 行进方向到下坡方向的有号角，右为正 */
double offFall(const State& S) { const double l = jhypot(S.v.x, S.v.z), gl = jhypot(S.n.x, S.n.z); if (l < 0.5 || gl < 0.02) return 0; return -wrapPi(jatan2(S.v.x, -S.v.z) - jatan2(S.n.x, -S.n.z)); }
bool has(uint64_t m, int32_t id) { return id >= 0 && id < 64 && ((m >> id) & 1) != 0; }
/* 离起跳线 s 米、现在 v 这么快：还要几秒，算慢、中、快哪一段，这个流派能不能做。
   和试滑过的几条曲线在同一处比，不往前推到跟前多快：跳台前的地形会把速度收住，远处快不等于到跟前快。m 是放宽多少 m/s */
struct Reach { double t = 0; int32_t band = 1; bool ok = true, glide = false; };
double at(const double* L, int32_t k, double a) { return L[k] + (L[k + 1] - L[k]) * a; }
Reach arrive(const SpotDef& d, int32_t st, double s, double v, double m) {
  Reach E; const bool gl = d.glide[st] != 0; E.glide = gl; if (!d.ramp) { E.t = s / mx(v, 0.5); return E; } double more = 0; const bool far = s > 80; if (far) { more = (s - 80) / mx(v, 1); s = 80; m += 1; } const double c = mn(7, std::floor(s / 10)), a = s / 10 - c; const int32_t k = static_cast<int32_t>(c); double pv = at(d.lo, k, a), pt = at(d.tlo, k, a); const double lo = pv;
  if (v < lo) { const double lv = d.low ? at(d.vlow, k, a) : 0; if (d.low && v >= lv) { const double lt = at(d.tlow, k, a), f = lo - lv > 0.2 ? (v - lv) / (lo - lv) : 1; E.t = more + lt + (pt - lt) * f; } else E.t = more + (d.low ? at(d.tlow, k, a) * lv : pt * lo) / mx(v, 1); if (v < lo - m) { E.band = 0; E.ok = far || (d.slow[st] != 0 && v >= lv - m); E.glide = gl && d.glow && v >= lv - m; } return E; }
  double hi = 0, top = 0, gtop = 0; bool got = false; const int32_t cap = d.cap[st]; for (int32_t i = -1; i < d.runs; i++) { const double cv = at(i < 0 ? d.hi : d.vrun[i], k, a), ct = at(i < 0 ? d.thi : d.trun[i], k, a); if (i < 0) hi = cv; if (i == cap) top = cv; if (i == d.gcap) gtop = cv; if (!got && v <= cv) { got = true; E.t = more + pt + (ct - pt) * (cv - pv > 0.2 ? (v - pv) / (cv - pv) : 0.5); } pv = cv; pt = ct; } if (!got) E.t = more + pt * pv / mx(v, 1);
  const double f = d.kind == SpotKind::Kicker ? (far ? lim::air + 1 : m > lim::off ? lim::air2 : lim::air) : m; /* 跳台：再快就要飞过落地坡，收得紧 */ if (v > hi + f) { E.band = 2; E.ok = cap >= 0 && ((d.any && cap == d.runs - 1) || v <= top + f); E.glide = gl && ((d.gany && d.gcap == d.runs - 1) || v <= gtop + f); } return E;
}
/* 专项活动只算一类动作，别的给了也不得分 */
bool counts(SpotOnly only, const MoveDef& m) { if (only == SpotOnly::Any) return true; if (!m.air) return only == SpotOnly::Spin && (m.g.half > 0 || m.g.act == Act::Loop); return (only == SpotOnly::Flip ? m.a.flip != 0 || m.a.tilt > 60 : only == SpotOnly::Spin ? m.a.half > 0 : m.a.grab > 0); }
/* 这一趟按 Q 做什么：试滑过能做的、滞空够的；没做过的新动作优先 */
int32_t choose(const Core& sim, const State& S, uint64_t can, double ground) {
  const MoveSet& M = sim.moves; const MoveMind& mo = S.mo; const int32_t st = sim.style; const SpotOnly only = spotOnly(sim.act); if (!M.on) return -1; int32_t b = -1; double bv = -1e9;
  for (int32_t id = 0; id < kMoveCount; id++) {
    if (!has(can, id)) continue; const MoveDef& m = kMoves[id]; const bool own = m.style == st; if (M.off[id] || !(M.owned[id] || (!own && m.starter))) continue; // 别的流派的入门动作不用解锁也能借
    if ((m.air && m.a.sw && S.dir > 0) || !counts(only, m)) continue;
    if (ground != 0 && !m.air && m.g.side != 0 && m.g.act == Act::Arc && sideOf(sim, S, ground) != m.g.side) continue;
    int32_t h = mo.histN - 1; while (h >= 0 && mo.hist[h] != id) h--; const int32_t ago = h < 0 ? 9 : mo.histN - 1 - h; double r = m.size * 1.5 + (m.air ? sim.need[id] : 0) - (ago == 0 ? 4 : ago == 1 ? 2.6 : ago == 2 ? 1.5 : ago == 3 ? 0.7 : 0); if (!own) r -= 2.2; if (M.fav[id]) r += 1.6; if (M.fresh[id]) r += 20; if (r > bv) { bv = r; b = id; }
  } return b;
}
/* 半管里：照现在的方向冲上去，多久到沿口、出去能飞多久 */
struct WallT { double t = 0, T = 0; };
WallT wallSee(const Core& sim, const State& S) {
  WallT W; const World& T = sim.T; const double l = jhypot(S.v.x, S.v.z); if (l < 2) return W; const double dx = S.v.x / l, dz = S.v.z / l, ds = 0.25; double x = S.p.x, z = S.p.z, h0 = T.height(x, z), E = l * l + S.v.y * S.v.y, t = 0, mm = 0;
  for (int32_t k = 0; k < 120; k++) { x += dx * ds; z += dz * ds; const double h = T.height(x, z), m = (h - h0) / ds; if (mm > 0.8 && m < mm * 0.5) { const double v = std::sqrt(E), c = 1 / std::sqrt(1 + mm * mm); W.t = t; W.T = 2 * v * mm * c / G * 0.92; return W; } if (m > mm) mm = m; const double s = jhypot(ds, h - h0); E -= 2 * G * (h - h0) + 0.1 * G * s; if (E < 4) return W; t += s / std::sqrt(E); if (t > 2.6) return W; h0 = h; } return W;
}
/* 自己冒出来的小动作不算忙，按下去会让开 */
bool doing(const State& S) { return S.mv.has && !S.mv.idle && S.mv.stage != code(Stage::Leave); }
/* 玩家自己用组合键做的贴雪小动作也不占旗子，按下去就让开；空中的、弹起来的、旗子上正在做的照旧算忙 */
bool taken(const State& S) { if (!doing(S)) return false; const MoveState& m = S.mv; return !(m.place < 0 && !m.air && m.id >= 0 && m.id < kMoveCount && !kMoves[static_cast<int32_t>(m.id)].air && kMoves[static_cast<int32_t>(m.id)].g.act != Act::Hop); }
/* 上课时只用课里的提示，同一时刻不能两边都给 */
bool allowed(const Core& sim) { return !wide(sim); }
/* 线路边上的弯往哪边拐、拐多少：对着线路偏了就拐回来，偏得不多就往线路那边拐，出弯时离线路方向不超过 out。离线路远的顺着坡拐，不限。keep 是已经定下来的动作要的那一边，差得不多就不换 */
namespace edge { constexpr double out = 0.6, min = 0.4, off = 30, most = 0.5, keep = 0.25; }
struct Bend { double turn = 1, bend = 0; };
Bend bendOf(const State& S, const SpotDef& d, double keep) {
  Bend B; B.turn = orOne(sgn(offFall(S))); if (!d.lined) { if (keep != 0) B.turn = keep; return B; }
  const double l = jhypot(S.v.x, S.v.z), rel = wrapPi(jatan2(S.v.x, -S.v.z) - d.line[0]), dx = d.x - S.p.x, dz = d.z - S.p.z, la = l > 0.5 ? (dx * S.v.x + dz * S.v.z) / l : 0, k = l > 0.5 ? la / l : 0, rx = jcos(d.line[0]), rz = jsin(d.line[0]), off = d.line[1] + (S.v.x * k - dx) * rx + (S.v.z * k - dz) * rz, e = rel + clampv(off / edge::off, -edge::most, edge::most);
  if (std::fabs(e) > 0.05) B.turn = -sgn(e); if (keep != 0 && std::fabs(e) < edge::keep) B.turn = keep; B.bend = mx(edge::min, edge::out - B.turn * rel); return B;
}
/* 这个动作要前刃还是后刃，换成往哪边拐；两边都行的是 0 */
double sideTurn(const Core& sim, const State& S, int32_t q) { if (q < 0 || kMoves[q].air) return 0; const GroundDef& g = kMoves[q].g; return g.act != Act::Layspin && g.side != 0 ? g.side * sideOf(sim, S, 1) : 0; }
double look(Core& sim, const State& S, const SpotDef& d, int32_t i, SpotSeen& a, const SpotSeen* old, bool held) {
  const int32_t st = sim.style; const double dx = d.x - S.p.x, dz = d.z - S.p.z, l = jhypot(S.v.x, S.v.z), vx = l > 0.5 ? S.v.x / l : S.t.x * S.dir, vz = l > 0.5 ? S.v.z / l : S.t.z * S.dir, u = -(dx * d.fx + dz * d.fz), y = dx * d.fz - dz * d.fx, vu = S.v.x * d.fx + S.v.z * d.fz, vy = S.v.z * d.fx - S.v.x * d.fz;
  const bool was = old && old->state == code(SpotState::Ready), ride = isRide(S) || (is(S, Mode::Air) && S.air.t < lim::hop), any = (d.can[st] | d.glide[st]) != 0; const double k = was ? lim::slack : 1;
  a.id = i; a.dist = jhypot(dx, dz); a.side = dz * vx - dx * vz; a.t = a.left = -1; a.q = a.e = -1; a.why = 0; a.state = code(SpotState::Far); a.told = old && old->told; a.close = old && old->close; a.glide = false;
  const bool pipe = d.cat == SpotCat::Pipe, snow = d.cat == SpotCat::Snow, busy = !ride || !allowed(sim) || taken(S); const double la = dx * vx + dz * vz, go = snow ? la : -u /* 贴雪的朝自己走的方向量，起跳的量到起跳线 */; Reach e = arrive(d, st, snow ? mx(0, la) : mx(0, -u) * (l > 0.5 ? l / mx(vu, 0.4 * l) : 1) /* 斜着来路更长 */, S.sp, was ? lim::off * 2 : lim::off); uint64_t L = e.band == 0 ? d.slow[st] : e.band == 2 ? d.fast[st] : d.can[st]; const double tc = go > 0 && d.ramp ? e.t : go / mx(snow ? l : vu, 0.5); double T = 0, t = 0, turn = 0; const bool fl = spotOnly(sim.act) == SpotOnly::Flip && d.flip != 0; const uint64_t gl = fl ? d.flip : d.glide[st]; if (fl) { if (e.band == 2) e.ok = false; else L |= d.flip; if (e.band < 2) e.glide = e.band == 1; } // 翻转活动：不到上限就蹬着翻，再快就滑出去翻，滑出去也会飞过落地坡的照样说太快
  if (pipe && u > 0) { const WallT w = wallSee(sim, S); T = w.T >= (was ? win::rise : win::see) ? w.T : 0; t = T > 0 ? w.t - win::wall : 9; a.state = code(SpotState::Near); } else { t = pipe ? 9 : tc - (snow ? 0 : d.lead); if (tc < lim::near || a.dist < 30) a.state = code(SpotState::Near); }
  const double had = was && snow ? sideTurn(sim, S, idOf(old->q)) : 0; if (snow) turn = bendOf(S, d, d.lined ? had : 0).turn;
  a.q = pipe && !(T != 0) ? (was ? old->q : L != 0 ? choose(sim, S, L, 0) : -1) : !e.ok || (was && old->glide && e.glide) ? -1 : was && has(L, static_cast<int32_t>(old->q)) && (!d.lined || had == 0 || had == turn) ? old->q : choose(sim, S, L, turn);
  /* 照常做做不了：不蹬，滑出去再做一个小的 */
  if (a.q < 0 && e.glide) { a.q = was && old->glide ? old->q : choose(sim, S, gl, 0); a.glide = a.q >= 0; if (a.glide) e.ok = true; } if (a.q < 0 && !e.ok) a.q = choose(sim, S, d.can[st], turn);
  const bool nearby = a.state == code(SpotState::Near); const auto why = [&](SpotWhy w) { a.why = code(w); };
  if (!any) why(SpotWhy::Style);
  else if (nearby && !(pipe && u > 0)) {
    const double da = wrapPi(jatan2(S.v.x, -S.v.z) - d.yaw), off = snow ? -a.side : y + vy * mn(tc, 4); if (busy) why(SpotWhy::Busy); else if (!e.ok) why(e.band ? SpotWhy::Fast : SpotWhy::Slow); else if (pipe && (S.sp < d.v[0] / k || S.sp > d.v[1] * (was ? 1.06 : 1))) why(S.sp < d.v[0] ? SpotWhy::Slow : SpotWhy::Fast); else if (da < -d.turn[0] * k || da > d.turn[1] * k) why(SpotWhy::Angle); else if (off < -d.side[0] * k || off > d.side[1] * k) why(SpotWhy::Aside); else if (a.q < 0) why(e.band == 1 || spotOnly(sim.act) != SpotOnly::Any ? SpotWhy::Style : e.band ? SpotWhy::Fast : SpotWhy::Slow);
  } else if (pipe && u > 0) { if ((!ride && !is(S, Mode::Air)) || !allowed(sim) || taken(S)) why(SpotWhy::Busy); else if (!(T != 0) || a.q < 0) { if (t < 9 || l < 4) why(SpotWhy::Slow); } }
  if (a.why == 0 && nearby && a.q >= 0 && t <= win::open && t >= (pipe && !was ? 0.9 : -win::late) && ride && !(pipe && (S.spot.go.id == i || (!was && u > d.len - win::tail)))) { a.state = code(SpotState::Ready); a.at = S.time; a.t = t; a.left = t + win::late; if (!a.told && !held) { a.told = true; sim.emit(EventKind::SpotReady, {double(i), a.q, a.glide ? 1.0 : 0.0}); } }
  /* 还没轮到：估还有几秒能按。新旧两次估的各信一半，数字不来回跳 */
  if (nearby && a.state == code(SpotState::Near) && a.why == 0 && a.q >= 0 && !held && ride && allowed(sim) && t > win::open && t < 9 && !(pipe && (S.spot.go.id == i || u > d.len - win::tail))) { const double e_ = t - win::open; a.open = old && old->open >= 0 ? (mx(0, old->open - (S.time - old->at)) + e_) / 2 : e_; a.at = S.time; }
  if (pipe && S.spot.go.id == i) { a.state = code(SpotState::Done); a.why = 0; a.t = a.left = -1; } /* 半管里按过了，等着上墙 */
  if (!allowed(sim) && a.why == 0) why(SpotWhy::Busy); if (a.state != code(SpotState::Far) && (snow ? std::fabs(a.side) < mx(d.side[0], d.side[1]) + 8 : std::fabs(y) < d.w / 2 + 8)) a.close = true; if (a.state != code(SpotState::Far) && a.why == code(SpotWhy::Style)) a.q = -1; return t;
}
SpotLock* lockOf(SpotMind& P, int32_t i) { for (SpotLock& L : P.lock) if (idOf(L.id) == i) return &L; return nullptr; }
/* 做过或错过：离开 150 米，或者又回到助跑起点以上，才重新给 */
void lock(const State& S, SpotMind& P, int32_t i, SpotState state) { int32_t b = 0; for (int32_t k = 0; k < kSpotLock; k++) { if (P.lock[k].id < 0) { b = k; break; } if (P.lock[k].at < P.lock[b].at) b = k; } SpotLock& L = P.lock[b]; L.id = i; L.state = code(state); L.at = S.time; }
/* 界面该显示哪一个：能按的优先，和按 Q 会触发的是同一个；没有就取最近的、还没做过也没错过、这个流派能做的。不来回跳：换过去至少留 0.5 秒，之后也要近出 5 米才换 */
void aim(const Core& sim, State& S) {
  SpotMind& P = S.spot; SpotMark& F = P.focus; int32_t r = -1, b = -1, c = -1; if (allowed(sim)) for (int32_t k = 0; k < P.n; k++) { const SpotSeen& a = P.v[k]; if (a.state == code(SpotState::Ready)) { if (r < 0) r = k; } else if (a.state < code(SpotState::Ready) && a.why != code(SpotWhy::Style)) { if (b < 0) b = k; if (a.id == F.id) c = k; } }
  const int32_t k = r >= 0 ? r : c >= 0 && (S.time - F.at < win::stay || P.v[b].dist > P.v[c].dist - win::closer) ? c : b; const double id = k < 0 ? -1 : P.v[k].id; if (id != F.id) { F.id = id; F.at = S.time; }
}
} // namespace

/* 按早了记着的：轮到了就按下；变成不能按、过了 0.5 秒，都作废。刚算出能按的那一步就按下，外面看不到中间的 Ready */
void spotWait(Core& sim, State& S) {
  SpotMind& P = S.spot; const int32_t id = idOf(P.early.id); const SpotSeen* a = nullptr; for (int32_t k = 0; k < P.n; k++) if (P.v[k].id == id) a = &P.v[k];
  const bool on = a && a->state == code(SpotState::Ready); if (!a || S.time - P.early.at > win::keep || !(on || a->open >= 0)) { P.early = SpotMark{}; return; } if (on) { P.early = SpotMark{}; spotPress(sim, S, id); }
}

void spotStep(Core& sim, State& S) {
  SpotMind& P = S.spot; if (!sim.moves.on || is(S, Mode::Lift) || is(S, Mode::Hike) || is(S, Mode::Ready)) { P.early = P.focus = SpotMark{}; for (int32_t k = 0; k < P.n; k++) P.v[k] = SpotSeen{}; P.n = 0; P.x = S.p.x; P.z = S.p.z; P.on = false; return; }
  if (!P.on || jhypot(S.p.x - P.x, S.p.z - P.z) > lim::lost) { P.early = P.focus = SpotMark{}; for (SpotSeen& v : P.v) v = SpotSeen{}; P.n = 0; } P.x = S.p.x; P.z = S.p.z; P.on = true;
  for (SpotLock& L : P.lock) { if (L.id < 0 || L.id == P.go.id) continue; const SpotDef& d = kSpots[idOf(L.id)]; const double dx = S.p.x - d.x, dz = S.p.z - d.z; if (jhypot(dx, dz) > lim::reset || dx * d.fx + dz * d.fz < -d.run) L = SpotLock{}; }
  SpotSeen old[kSpotSeen], now[kSpotSeen]; for (int32_t k = 0; k < kSpotSeen; k++) old[k] = P.v[k];
  /* 前方最近的三个 */
  const double l = jhypot(S.v.x, S.v.z), vx = l > 0.5 ? S.v.x / l : S.t.x * S.dir, vz = l > 0.5 ? S.v.z / l : S.t.z * S.dir; int32_t n = 0;
  for (int32_t i = 0; i < kSpotCount; i++) {
    const SpotDef& d = kSpots[i]; const double dx = d.x - S.p.x, dz = d.z - S.p.z; if (std::fabs(dx) > lim::far || std::fabs(dz) > lim::far || (d.act >= 0 && d.act != sim.act)) continue; const double r = jhypot(dx, dz); if (r > lim::far) continue;
    const double u = -(dx * d.fx + dz * d.fz), y = dx * d.fz - dz * d.fx; const SpotLock* L = lockOf(P, i); const bool inside = d.cat == SpotCat::Pipe && u > -2 && u < d.len && std::fabs(y) < d.w / 2 + 2; if (!inside && !(L && S.time - L->at < lim::busy) && (u > 6 || (u <= 0 && dx * vx + dz * vz < lim::ahead * r) || vx * d.fx + vz * d.fz < 0)) continue;
    const double q = inside ? 0 : r; int32_t k = n; while (k > 0 && now[k - 1].dist > q) k--; if (k >= kSpotSeen) continue; for (int32_t j = n < kSpotSeen - 1 ? n : kSpotSeen - 1; j > k; j--) now[j] = now[j - 1]; now[k] = SpotSeen{}; now[k].id = i; now[k].dist = q; if (n < kSpotSeen) n++;
  }
  for (int32_t k = 0; k < n; k++) {
    SpotSeen& a = now[k]; const int32_t i = idOf(a.id); const SpotLock* L = lockOf(P, i); const SpotSeen* o = nullptr; for (int32_t j = 0; j < P.n; j++) if (old[j].id == i) o = &old[j]; const SpotDef& d = kSpots[i]; if (L) { const int32_t st = L->state; look(sim, S, d, i, a, o, true); a.state = st; a.why = 0; a.t = a.left = a.open = -1; continue; }
    const double t = look(sim, S, d, i, a, o, false);
    /* 窗口过了还没按 */
    if (d.cat == SpotCat::Pipe) { if (P.go.id == i) a.told = false; else if (o && o->told && a.state != code(SpotState::Ready) && (t < -win::late || is(S, Mode::Air) || t > win::open + 0.3)) { sim.emit(EventKind::SpotPass, {double(i), 0.0}); a.told = false; } }
    else if (t < -win::late && a.close) { sim.emit(EventKind::SpotPass, {double(i), a.told ? 0.0 : double(o ? o->why : a.why)}); lock(S, P, i, SpotState::Passed); a.state = code(SpotState::Passed); a.why = 0; a.t = a.left = -1; }
  }
  /* 上一次还在跟前、这次已经不在前面的：也算错过 */
  for (int32_t j = 0; j < P.n; j++) { const SpotSeen& o = old[j]; if (!o.close || o.state == code(SpotState::Passed) || o.state == code(SpotState::Done) || lockOf(P, idOf(o.id))) continue; bool on = false; for (int32_t k = 0; k < n; k++) if (now[k].id == o.id) on = true; if (on) continue; const SpotDef& d = kSpots[idOf(o.id)]; if (d.cat == SpotCat::Pipe) continue; const double dx = S.p.x - d.x, dz = S.p.z - d.z; if (dx * d.fx + dz * d.fz < -8 && jhypot(dx, dz) > 30) continue; sim.emit(EventKind::SpotPass, {o.id, o.told ? 0.0 : double(o.why)}); lock(S, P, idOf(o.id), SpotState::Passed); }
  for (int32_t k = 0; k < kSpotSeen; k++) P.v[k] = now[k]; P.n = n; if (P.early.id >= 0) spotWait(sim, S); aim(sim, S);
}
/* ---------- 按下去以后 ---------- */
namespace {
constexpr double POPS[4] = {1.14, 0.8, 0.45, 0.2};
double along(const State& S, const SpotDef& d) { return (S.p.x - d.x) * d.fx + (S.p.z - d.z) * d.fz; }
/* 还有几秒到起跳线 */
double lipT(const State& S, const SpotDef& d) { return -along(S, d) / mx(S.v.x * d.fx + S.v.z * d.fz, 0.5); }
/* 蹬多大力：先按蹬满算，落不稳就轻一点；都不稳就挑落得最轻的。算不出来返回 0 */
double pushOf(Core& sim, const State& S, double tp, double need) {
  const Profile& B = profile(sim, S); const double t = mx(0.03, tp); if (!B.n) return 0; double k0 = 0, vn = 0;
  for (const double k : POPS) { Flight L; bestPush(sim, S, B, k, mx(0.03, t - 0.03), t + 0.03, L, -1, 0.03); if (!(L.i > 0)) continue; if (L.t > need && landing(sim, B, L, 0.92) > 0) return k; if (k0 == 0 || (L.vn < vn && (L.t > need || vn > 8))) { k0 = k; vn = L.vn; } } return k0;
}
/* 按了，还没轮到做就做不成了 */
void miss(Core& sim, SpotMind& P, Miss why) { const SpotGoing g = P.go; sim.emit(EventKind::MoveMiss, {g.q, double(code(why)), double(code(Stage::Wind)), 0.0, 0.0, g.id}); P.go = SpotGoing{}; }
} // namespace
/* 刚按下 Q。返回真 = 这一下归地点 */
bool spotPress(Core& sim, State& S, int32_t only) { // only：只看这一个（按早了记着的，轮到了）
  SpotMind& P = S.spot; if (P.go.id >= 0) return true; if (S.mv.has && S.mv.place >= 0 && S.mv.stage == code(Stage::Wind)) return true; if (!sim.moves.on || taken(S)) return false; SpotSeen* a = nullptr; for (int32_t k = 0; k < P.n && !a; k++) if (P.v[k].state == code(SpotState::Ready) && (only < 0 || P.v[k].id == only)) a = &P.v[k];
  /* 按早了一点点：先记着，一能按就算按下 */
  if (!a) { if (only >= 0) return false; for (int32_t k = 0; k < P.n; k++) { const SpotSeen& b = P.v[k]; if (b.open < 0 || b.open - (S.time - b.at) > win::early) continue; if (P.early.id != b.id) { P.early.id = b.id; P.early.at = S.time; } return true; } return false; }
  P.early = SpotMark{};
  const int32_t i = idOf(a->id), q = idOf(a->q); const double t = a->t - (S.time - a->at); const SpotDef& d = kSpots[i]; const bool perfect = std::fabs(t) <= win::perfect, glide = a->glide, lip = !glide && (d.cat == SpotCat::Jump || d.cat == SpotCat::Cliff); if (is(S, Mode::Air) && lip && along(S, d) > -1.5) return false;
  sim.emit(EventKind::SpotHit, {double(i), double(q), perfect ? 1.0 : 0.0}); if (d.cat == SpotCat::Pipe) a->told = false; else lock(S, P, i, SpotState::Done); a->state = code(SpotState::Done); a->t = a->left = -1; spotFire(sim, S, i, q, glide, perfect); aim(sim, S);
  return true;
}
namespace {
/* 崖口按早了先不蹲：蹲着溜得快，离崖时太快就飞过落地坡。离最佳时刻 duck 秒才蹲 */
bool lipLater(const State& S, const SpotDef& d) { return d.cat == SpotCat::Cliff && lipT(S, d) - d.lead > d.duck; }
void lipGo(Core& sim, State& S, int32_t i, int32_t q, bool perfect) {
  const SpotDef& d = kSpots[i]; const double tp = lipT(S, d) - win::push, need = sim.need[q]; SpotGo o; o.why = code(Why::Lip); o.tier = 3; o.perfect = perfect; o.lip = true; o.x = d.x; o.z = d.z; o.tp = S.time + tp; o.T = need; o.k = d.pop != 0 ? d.pop : orOne(pushOf(sim, S, tp, need)) /* 有的崖口多蹬一点就飞过落地坡，力气是试滑定死的 */; o.place = i; goSpot(sim, S, q, o); S.mv.fix = true;
}
} // namespace
/* 定下来在 i 这个地点做 q：蹬的马上蹲下去等台口，别的先记着，到时候再做 */
void spotFire(Core& sim, State& S, int32_t i, int32_t q, bool glide, bool perfect) {
  const SpotDef& d = kSpots[i]; clearForSpot(sim, S);
  if (glide || code(d.cat) > code(SpotCat::Cliff) || lipLater(S, d)) { SpotGoing& g = S.spot.go; g.id = i; g.q = q; g.at = S.time; g.glide = glide; g.perfect = perfect; return; }
  lipGo(sim, S, i, q, perfect);
}
/* 蹲着等台口：起跳线是已知的，照它算哪一刻开始蹬；快到时再定蹬多大力。返回真 = 还没到，接着蹲 */
bool spotAim(Core& sim, State& S, MoveState& m) {
  if (m.pushAt >= 0) return false; const SpotDef& d = kSpots[idOf(m.place)]; const double u = along(S, d); if (code(d.cat) > code(SpotCat::Cliff) || u > 0.5) { m.fix = false; return false; } const double t = lipT(S, d); m.fix = true; m.lipTp = S.time + t - win::push;
  if (!m.tuned && t < win::tune) { const double k = d.pop != 0 ? d.pop : pushOf(sim, S, t - win::push, m.need); if (k != 0) m.k = k; m.tuned = true; } return true;
}
/* 蹲着的时候被小包颠起来：离起跳线还远，不算起跳 */
bool spotEarly(const State& S, const MoveState& m) { const SpotDef& d = kSpots[idOf(m.place)]; return code(d.cat) < code(SpotCat::Pipe) && m.pushAt < 0 && along(S, d) < -1.5; }
/* 贴着雪、按过了还没开始：贴雪的到了起手点就做，上墙的快到沿口时做。中途按空格，或者自己做起了别的，就不做了 */
/* 不蹬的按下以后：比试滑的中段快太多，上台前替玩家松掉 W、刹一点，不然会飞过落地坡 */
void calm(const State& S, Input& i, const SpotDef& d, double u) { const double s = mn(80, mx(0, -u)); const int32_t k = static_cast<int32_t>(mn(7, std::floor(s / 10))); if (u < 0 && d.ramp && S.sp > at(d.hi, k, s / 10 - k) + d.spare) { i.push = 0; i.brake = mx(i.brake, win::slow); } }
void spotRun(Core& sim, State& S, Input& i) {
  SpotMind& P = S.spot; const SpotGoing g = P.go; const SpotDef& d = kSpots[idOf(g.id)]; const int32_t q = idOf(g.q); const MoveDef& m = kMoves[q]; const double u = along(S, d), dt = S.time - g.at; if (i.jump || doing(S) || S.sp < 0.5 || dt > (d.cat == SpotCat::Pipe ? win::wait : 4) || (d.cat == SpotCat::Pipe && u > d.len)) return miss(sim, P, Miss::NoLift);
  if (d.cat == SpotCat::Pipe) { const WallT W = wallSee(sim, S); if (W.T < win::rise || W.t > win::top) return; /* 这面墙不够高就留到下一面 */ const WallAhead A = wallAhead(sim, S); P.go = SpotGoing{}; SpotGo o; o.why = code(Why::Wall); o.tier = W.T > 0.9 ? 3 : 2; o.perfect = g.perfect; o.dir = sideDir(i, 0); o.T = W.T; o.wall = true; o.x = A.T != 0 ? A.x : S.p.x; o.z = A.T != 0 ? A.z : S.p.z; o.place = idOf(g.id); goSpot(sim, S, q, o); return; }
  if (g.glide) { if (code(d.cat) < code(SpotCat::Pipe)) calm(S, i, d, u); if (u > 4) miss(sim, P, Miss::NoLift); return; }
  if (code(d.cat) < code(SpotCat::Pipe)) { if (u > 4) return miss(sim, P, Miss::NoLift); if (lipLater(S, d)) return; P.go = SpotGoing{}; lipGo(sim, S, idOf(g.id), q, g.perfect); return; }
  const double l = mx(jhypot(S.v.x, S.v.z), 0.5), dx = d.x - S.p.x, dz = d.z - S.p.z, la = (dx * S.v.x + dz * S.v.z) / l; if (la < -6 || std::fabs(dz * S.v.x - dx * S.v.z) / l > mx(d.side[0], d.side[1]) + 8) return miss(sim, P, Miss::NoLift); if (la / l > 0.03) return;
  P.go = SpotGoing{}; const Bend B = bendOf(S, d, d.lined ? sideTurn(sim, S, q) : 0); SpotGo o; o.why = code(Why::Cruise); o.tier = m.size; o.perfect = g.perfect; o.turn = B.turn; o.bend = B.bend; o.dir = sideDir(i, 0); o.place = idOf(g.id); goSpot(sim, S, q, o);
}
/* 不蹬的：离了地、飞得够久，就开始做。left 还有多久落地 */
void spotLift(Core& sim, State& S, double left) {
  SpotMind& P = S.spot; const SpotGoing g = P.go; if (g.id < 0 || (S.mv.has && S.mv.stage != code(Stage::Leave))) return; const SpotDef& d = kSpots[idOf(g.id)]; const int32_t q = idOf(g.q); const bool pipe = d.cat == SpotCat::Pipe; if ((!g.glide && !pipe) || (pipe && kMoves[q].a.wall) || along(S, d) < (pipe ? 0 : -4) || left < sim.need[q]) return;
  P.go = SpotGoing{}; airSpot(sim, S, q, left, idOf(g.id), g.perfect, pipe ? Why::Wall : Why::Lip);
}
void spotForget(State& S) { S.spot.early = SpotMark{}; }
/* 摔倒、换流派、上缆车：按过的作废 */
void spotQuit(Core& sim, State& S, Miss why) { S.spot.early = SpotMark{}; if (S.spot.go.id >= 0) miss(sim, S.spot, why); }
/* 地点就在跟前，或者正等着做：自动小动作先别起头 */
/* 正在哪个跳台、坎、崖的助跑道里，朝着它滑：前面有旗子，玩家知道要跳 */
static const double kLane[4] = {12, 6, 8, 0.7};
bool spotLane(const Core& sim, const State& S, double dx, double dz) { for (int32_t i = 0; i < kSpotCount; i++) { const SpotDef& d = kSpots[i]; if (static_cast<int32_t>(d.cat) > 1 || (d.act >= 0 && d.act != sim.act)) continue; const double x = S.p.x - d.x, z = S.p.z - d.z, u = x * d.fx + z * d.fz; if (u < -d.run - kLane[0] || u > kLane[1] || std::fabs(x * d.fz - z * d.fx) > d.w / 2 + kLane[2]) continue; if (dx * d.fx + dz * d.fz > kLane[3]) return true; } return false; }
bool spotSoon(const State& S) { const SpotMind& P = S.spot; if (P.go.id >= 0) return true; for (int32_t k = 0; k < P.n; k++) { const SpotSeen& a = P.v[k]; if (a.state == code(SpotState::Ready) || (a.state == code(SpotState::Near) && a.why == 0 && a.dist < 2.5 * S.sp)) return true; } return false; }

int32_t spotIndex(const char* id) { if (id) for (int32_t i = 0; i < kSpotCount; i++) if (std::strcmp(kSpots[i].id, id) == 0) return i; return -1; }
int32_t nearestSpot(int32_t move, Style style, double x, double z, int32_t act) { int32_t b = -1; double bd = kInf; const int32_t st = code(style); if (st < 0 || st > 3) return -1; for (int32_t i = 0; i < kSpotCount; i++) { const SpotDef& d = kSpots[i]; if ((d.act >= 0 && d.act != act) || !has(d.can[st] | d.glide[st] | (spotOnly(act) == SpotOnly::Flip ? d.flip : 0), move)) continue; const double r = jhypot(d.x - x, d.z - z); if (r < bd) { bd = r; b = i; } } return b; }
int32_t moveWay(int32_t move, Style style) { const int32_t st = code(style); if (st < 0 || st > 3) return 0; int32_t w = 0; for (int32_t i = 0; i < kSpotCount && !w; i++) if (kSpots[i].act < 0 && has(kSpots[i].can[st] | kSpots[i].glide[st], move)) w = kSpotWay; for (const ComboRow& c : kCombos) if (c.style == st) for (int32_t j = 0; j < c.n; j++) if (c.ids[j] == move) return w | kComboWay; return w; }
} // namespace sbcore
