#include "peaks.h"
#include "sbcore/rules.h"
#include <cstring>
#include <new>

namespace sbcore {
namespace {
constexpr double RAD = kPi / 180;
/* 存档格式开始 */
constexpr int32_t kActs = 64, kLinesMost = 32, kHits = 96, kSeen = 1024, kGates = 64, kTallies = 64, kGameEvents = 200, kClose = 64;
/* 存档格式结束 */
const double kRepeat[4] = {1, 0.7, 0.45, 0.3};                // 最近做过同样动作时的折扣
const char* const kGrabZh[6] = {"", "抓前刃", "抓后刃", "抓板头", "反手抓后刃", "抓板尾"}; const char* const kGrabEn[6] = {"", "Indy", "Melon", "nose grab", "Stalefish", "tail grab"};
/* 0 到 3 同 LandKind，4 是流派动作，5 是连段入账 */
constexpr int32_t kCrash = 3, kMoveKind = 4, kBank = 5;
/* 存档格式开始 */
struct Tally { int32_t kind = 0; double score = 0, banked = 0, time = 0, height = 0, dist = 0, quality = 1, spin = 0, flip = 0; int32_t half = 0, flips = 0, grab = 0, move = -1, style = -1; TrickName name; bool isMove = false; };
struct Hop { double pts = 0; };
struct Pt { double x = 0, y = 0, z = 0; };
/* 存档格式结束 */
struct Crossing { bool has = false; double f = 0, off = 0; };
/* p 到 q 是否穿过门：f 过线时刻比例，off 偏离门中心的横向距离 */
Crossing crossing(const Pt& p, const Pt& q, const Gate& g) { const double a = (p.x - g.x) * g.tx + (p.z - g.z) * g.tz, b = (q.x - g.x) * g.tx + (q.z - g.z) * g.tz; if (!(a < 0 && b >= 0)) return {}; const double f = a / (a - b), x = p.x + (q.x - p.x) * f, z = p.z + (q.z - p.z) * f; return {true, f, (x - g.x) * -g.tz + (z - g.z) * g.tx}; }
double gradeTime(double t, double par) { return par != 0 && t != 0 ? (t <= par ? 3 : t <= par * 1.15 ? 2 : t <= par * 1.35 ? 1 : 0) : 0; }
bool byTime(ActKind k) { return k == ActKind::Gates || k == ActKind::Trees; } // 判最佳、发奖牌都看用时；其余看分数
double gradeScore(double s, double gold) { const double k = s / (gold != 0 ? gold : 1e9); return k >= 1 ? 3 : k >= 0.6 ? 2 : k >= 0.3 ? 1 : 0; }
bool timed(ActKind k) { return k == ActKind::Freestyle || k == ActKind::Link || k == ActKind::Butter; }
bool counts(Only only, const Tally& t) {
  if (only == Only::None) return true; if (t.move >= 0 && t.move < kMoveCount && !kMoves[t.move].air) { const GroundDef& g = kMoves[t.move].g; return only == Only::Spin && (g.half > 0 || g.act == Act::Loop); } /* 雪上转的也算，刻滑 360 是转满一圈 */
  if (t.move >= 0 && t.move < kMoveCount && kMoves[t.move].air) { const AirDef& a = kMoves[t.move].a; return only == Only::Flip ? a.flip != 0 || a.tilt > 60 : only == Only::Spin ? a.half > 0 : a.grab > 0; }
  return only == Only::Flip ? t.flips != 0 : only == Only::Spin ? t.half != 0 : t.grab > 0;
}
/* 存档格式开始 */
struct Combo { int32_t n = 0; double mult = 1, pts = 0, left = 0; };
struct Arc { bool on = false; double side = 0, d = 0, carved = 0, g = 0, r = 0, r2 = 0, w = 0, turn = 0, yaw = 0, v = 0, slip = 0; };
struct RunState {
  bool on = false, running = false; int32_t id = 0; double sx = 0, sz = 0, t = 0, score = 0; bool valid = true; Gate gates[kGates] = {}; int32_t gateN = 0, i = 0; double missed = 0, penalty = 0; Hop jumps[kHits]; int32_t jumpN = 0; double seen[kSeen][2] = {}; int32_t seenN = 0; double crashes = 0; Pt last; double best = 0; int32_t chain = 0, top = 0, bad = 0; double cT = 0; Gate fin = {};
  int32_t li = -1; double sd = 0, st = 0; int32_t from = -2; double close = 1e9; bool over = false, hasY0 = false, hasDt = false; double y0 = 0, dT = 0;
};
struct Track { bool on = false; double t = -1; int32_t i = 0, missed = 0; double top = 0, air = 0, crash = 0; bool valid = true; double off = 0, s0 = 0, chk = 0; double splits[kLineChecks] = {}; int32_t splitN = 0; bool back = false; };
struct Best { bool has = false; double time = 0, score = 0, missed = 0; };
struct Saved {
  int32_t version = kRulesVersion;
  double total = 0; Combo combo; double hold = 0; int64_t recent[6] = {}; int32_t recentN = 0; RideStats ride; Turn lastTurn; bool hasLast = false; TrickName last; double lastScore = 0; double cool[8] = {}, coolAny = 0; int32_t skid = 0, good = 0; double brk = 0; bool hasY = false; double y = 0;
  bool mvOn = false, mvAir = false; double mvT = 0; Tally mvTrick; double carveSide = 0; Arc arc; bool goofy = false; Best best[kActs]; RunState run;
  bool lineSeen = false; Pt lineLast; double scan = 0; Track track[kLinesMost]; int32_t order[kLinesMost] = {}, orderN = 0, active = -1; Track doneTrack; int32_t doneLine = -1; double doneScore = 0;
  double task[5] = {}; int32_t taskBad = 0; double stopT = 0, pipeT = 0, flatT = 0;
};
/* 存档格式结束 */
} // namespace

struct RulesData {
  const World& T; const ActivityDef* acts; int32_t actN; const LineDef* lines; int32_t lineN; Saved s; GameEvent ev[kGameEvents]; int32_t evN = 0; double now = 0; Tally tricks[kTallies]; int32_t trickN = 0; bool overflow = false, held = false; // held：这一步连段的倒计时停着
  RulesData(const World& w, const ActivityDef* a, int32_t an, const LineDef* l, int32_t ln) : T(w), acts(a), actN(an < kActs ? an : kActs), lines(l), lineN(ln < kLinesMost ? ln : kLinesMost) {
    SB_PEAK("rules.activities", an, kActs); SB_PEAK("rules.lines", ln, kLinesMost); overflow = an > kActs || ln > kLinesMost; for (int32_t i = 0; i < actN; i++) { const int32_t need = a[i].gateN + 1; SB_PEAK("rules.gates", need, kGates); if (need > kGates) overflow = true; } for (int32_t i = 0; i < lineN; i++) { SB_PEAK("rules.checks", l[i].cpN, kLineChecks); if (l[i].cpN > kLineChecks) overflow = true; }
  }

  GameEvent& emit(GameEventKind k, std::initializer_list<double> v) { if (evN >= kGameEvents) { overflow = true; for (int32_t i = 50; i < evN; i++) ev[i - 50] = ev[i]; evN -= 50; } GameEvent& e = ev[evN++]; SB_PEAK("rules.events", evN, kGameEvents); SB_PEAK("rules.event.values", v.size(), 12); e = GameEvent{}; e.kind = k; e.t = now; for (const double x : v) e.v[e.n++] = x; return e; }
  void tally(const Tally& t) { if (trickN < kTallies) tricks[trickN++] = t; else overflow = true; SB_PEAK("rules.tricks", trickN, kTallies); }

  /* ---------- 动作计分 ---------- */
  int32_t again(int64_t key) const { int32_t n = 0; for (int32_t i = 0; i < s.recentN; i++) if (s.recent[i] == key) n++; return n; }
  void remember(int64_t key) { if (s.recentN == 6) { for (int32_t i = 1; i < 6; i++) s.recent[i - 1] = s.recent[i]; s.recentN--; } s.recent[s.recentN++] = key; }
  static double repeat(int32_t n) { return kRepeat[n < 3 ? n : 3]; }
  static Tally of(const Event& e) { Tally t; const double* v = e.v; t.kind = static_cast<int32_t>(v[12]); t.time = v[0]; t.height = v[1]; t.dist = v[2]; t.spin = v[3]; t.flip = v[4]; t.grab = static_cast<int32_t>(v[6]); t.quality = v[13]; return t; }
  void airBest(const Tally& t) { if (t.kind == kCrash) return; RideStats& B = s.ride; B.airTime = mx(B.airTime, t.time); B.airHeight = mx(B.airHeight, t.height); B.airDist = mx(B.airDist, t.dist); }
  double add(double pts) { Combo& c = s.combo; c.n++; c.mult = mn(5, 1 + 0.5 * (c.n - 1)); c.pts += pts; c.left = 4.5; return c.mult; }
  void note(const TrickName& n, double pts) { if (pts > s.ride.bestTrick) { s.ride.bestTrick = pts; s.ride.bestName = n; } }
  Tally trick(const Event& e) {
    Tally t = of(e); const bool sw = e.v[9] != 0; const double grabT = e.v[7]; const int32_t half = static_cast<int32_t>(std::floor((std::fabs(t.spin) + 55 * RAD) / kPi)), flips = static_cast<int32_t>(std::floor((std::fabs(t.flip) + 60 * RAD) / (2 * kPi)));
    const bool front = ((t.spin < 0) != s.goofy) != sw; const int32_t g = grabT > 0.25 ? t.grab : 0; // 右转为正。左脚在前、正滑时向左转先露出胸口一侧，叫前侧；倒滑或右脚在前时相反
    TrickName n; n.sw = sw && (half || flips); n.flips = flips; n.forward = t.flip > 0; n.half = half; n.front = front; n.grab = g; n.big = t.height > 2.5 || t.time > 1.2;
    const int64_t key = (sw ? 1000000 : 0) + (flips * (t.flip < 0 ? -1 : 1) + 50) * 10000 + (half * (front ? 1 : -1) + 50) * 100 + g; const int32_t rep = again(key); double pts = 0;
    if (t.kind != kCrash && !(t.time < 0.35)) {
      double q = 90 * t.time + 45 * t.height + 100.0 * half * (1 + 0.12 * mx(0, half - 1)) + 320.0 * flips * (1 + 0.3 * mx(0, flips - 1)); if (g) q += 90 * mn(2, 0.5 + grabT * 1.5);
      if (half > 0 && flips > 0) q *= 1.25; if (sw && (half || flips)) q *= 1.15; if (!half && !flips && !g) q *= 0.5; pts = jround(q * landedShare(t.quality) * repeat(rep)); // 离轴、倒滑起跳加成；没翻没转没抓的一跳只算一半
    }
    t.name = n; t.score = pts; t.half = half; t.flips = flips; if (pts != 0) remember(key); if (t.kind != kCrash) { airBest(t); note(n, pts); }
    if (pts > 0) { double m = add(pts); if (t.kind == 2) m = s.combo.mult = mx(1, m - 1); s.hasLast = true; s.last = n; s.lastScore = pts; emit(GameEventKind::Trick, {pts, double(t.kind), t.quality, m, double(s.combo.n), t.spin, t.flip, t.time, t.height, t.dist, 0, double(rep)}).name = n; }
    return t;
  }
  /* Q / E 动作：核心给的分已含时机，这里管落地质量、重复衰减和连段。没分的不进连段 */
  bool move(const Event& e, Tally& t) {
    const double score = e.v[4]; if (!(score > 0)) return false; const int32_t id = static_cast<int32_t>(e.v[0]); const int64_t key = -1 - id; const int32_t rep = again(key); const bool a = s.mvOn && s.mvAir; const double q = a ? s.mvTrick.quality : 1, pts = jround(score * (a && id < kMoveCount && kMoves[id].air ? landedShare(q) : 1) * repeat(rep)); remember(key);
    const double m = add(pts); TrickName n; n.move = id; note(n, pts); s.hasLast = true; s.last = n; s.lastScore = pts; t = Tally{}; t.kind = kMoveKind; t.isMove = true; t.move = id; t.style = static_cast<int32_t>(e.v[1]); t.score = pts; t.quality = q; t.name = n; if (a) { t.time = s.mvTrick.time; t.height = s.mvTrick.height; t.dist = s.mvTrick.dist; }
    emit(GameEventKind::Trick, {pts, double(kMoveKind), q, m, double(s.combo.n), 0, 0, t.time, t.height, t.dist, e.v[2], double(rep)}).name = n; return true;
  }
  double drop(bool lost) { const Combo c = s.combo; const double v = c.n && !lost ? jround(c.pts * c.mult) : 0; if (c.n) emit(lost ? GameEventKind::ComboLost : GameEventKind::ComboBank, {lost ? c.pts : v, double(c.n), c.mult}); s.total += v; s.combo = Combo{}; return v; }
  void bank() { Tally t; t.kind = kBank; t.banked = drop(false); tally(t); }
  void tip(Tip k) { const int32_t i = static_cast<int32_t>(k); if (s.cool[i] > 0 || s.coolAny > 0) return; s.cool[i] = 45; s.coolAny = 8; emit(GameEventKind::Coach, {double(i)}); }

  /* ---------- 弯道评分：每次换刃结算上一个弯。质量 = 走刃比例、弧线是否圆顺、弯深 ---------- */
  Turn carveEnd() {
    const Arc c = s.arc; Turn o; if (c.d < 6 || std::fabs(c.turn) < 15 * RAD) return o; const double carve = c.carved / c.d, mean = c.w != 0 ? c.r / c.w : 0, dev = c.w != 0 ? std::sqrt(mx(0, c.r2 / c.w - mean * mean)) / (mean != 0 ? mean : 1) : 1;
    const double round = clampv(1.25 - dev, 0, 1), depth = clampv(std::fabs(c.turn) / (75 * RAD), 0, 1), q = jround(100 * carve * (0.55 + 0.25 * round + 0.2 * depth)); RideStats& R = s.ride;
    R.turns++; R.turnSum += q; R.carved += c.carved; R.bestTurn = mx(R.bestTurn, q); if (q >= 70) R.cleanTurns++;
    o.has = true; o.side = c.side; o.quality = q; o.carve = carve; o.round = round; o.angle = std::fabs(c.turn); o.length = c.d; o.radius = mean != 0 ? 1 / mean : kInf; o.maxG = c.g; o.speed = c.v; o.maxSlip = c.slip; return o;
  }
  Turn carveStep(double dt, const View& st, bool riding) {
    Turn out; if (!riding || st.speed < 2.5) { if (s.arc.on) out = carveEnd(); s.arc.on = false; s.carveSide = 0; return out; }
    const double e = std::fabs(st.edge) > 6 * RAD && std::fabs(st.slip) < 60 * RAD ? sgn(st.edge) : 0, yaw = jatan2(st.vel.x, -st.vel.z); if (e != 0 && e != s.carveSide) { if (s.arc.on) out = carveEnd(); s.carveSide = e; s.arc = Arc{}; s.arc.on = true; s.arc.side = e; s.arc.yaw = yaw; s.arc.v = st.speed; }
    Arc& c = s.arc; if (!c.on) return out; const double ds = st.speed * dt; double dy = yaw - c.yaw; dy -= jround(dy / (2 * kPi)) * 2 * kPi; c.yaw = yaw; c.turn += dy; c.d += ds; c.carved += st.carve * ds; c.slip = mx(c.slip, std::fabs(st.slip)); c.g = mx(c.g, st.gForce);
    if (std::isfinite(st.radius) && std::fabs(st.radius) < 80) { const double k = 1 / std::fabs(st.radius); c.r += k * ds; c.r2 += k * k * ds; c.w += ds; } return out;
  }

  /* ---------- 活动 ---------- */
  const ActivityDef& def() const { return acts[s.run.id]; }
  static void aim(Gate* g, int32_t n, double sx, double sz) { for (int32_t i = 0; i < n; i++) if (!g[i].hasDir) { const double ax = i ? g[i - 1].x : sx, az = i ? g[i - 1].z : sz, bx = i + 1 < n ? g[i + 1].x : g[i].x, bz = i + 1 < n ? g[i + 1].z : g[i].z, h = jhypot(bx - ax, bz - az), l = h != 0 ? h : 1; g[i].tx = (bx - ax) / l; g[i].tz = (bz - az) / l; } } // 门没给方向：从上一个点指向下一个点
  void begin(int32_t id, const double* at, const View& st) {
    RunState& r = s.run; r = RunState{}; r.on = true; r.id = id; const ActivityDef& d = def(); r.sx = at ? at[0] : d.x; r.sz = at ? at[1] : d.z; const bool full = d.kind == ActKind::Gates || d.kind == ActKind::Trees; for (int32_t i = 0; i < d.gateN && r.gateN < kGates - 1; i++) r.gates[r.gateN++] = d.gates[i];
    if (full) { if (d.hasFinish) { r.gates[r.gateN] = d.finish; if (d.finish.half == 0) r.gates[r.gateN].half = 14; r.gateN++; } aim(r.gates, r.gateN, r.sx, r.sz); for (int32_t i = 0; i < r.gateN; i++) r.gates[i].hasDir = true; }
    if (d.kind == ActKind::Pipe) { r.fin = d.finish; if (r.fin.half == 0) r.fin.half = 14; aim(&r.fin, 1, r.sx, r.sz); } r.last = {st.pos.x, st.pos.y, st.pos.z}; now = st.time;
  }
  bool target(double& x, double& z) const { const RunState& r = s.run; if (!r.on) return false; if (!r.running && !r.gateN) { x = r.sx; z = r.sz; return true; } if (!r.gateN) return false; const int32_t i = r.i < r.gateN - 1 ? r.i : r.gateN - 1; x = r.gates[i].x; z = r.gates[i].z; return true; }
  void quit(Quit why) { emit(GameEventKind::Abort, {double(s.run.id), double(static_cast<int32_t>(why))}); s.run.on = false; }
  /* 旗门漏过三成的排在没漏过的后面，再快也不顶；反过来慢一点也能换掉它 */
  static bool better(const ActivityDef& d, double time, double score, double missed, const Best& b) { const bool x = medalCap(d, missed) < 2, y = medalCap(d, b.missed) < 2; if (x != y) return y; return byTime(d.kind) ? !(b.time > 0) || time < b.time : !std::isfinite(b.score) || score > b.score; }
  void done(double time, double score, double best, double count) {
    RunState& r = s.run; const ActivityDef& d = def(); r.on = false; const double g = !r.valid ? 0 : byTime(d.kind) ? mn(gradeTime(time, d.par), medalCap(d, r.missed)) : gradeScore(score, d.gold); emit(GameEventKind::Result, {double(r.id), r.valid ? 1.0 : 0.0, r.crashes, time, score, r.missed, g, best, count, double(r.seenN)}); if (!r.valid) return;
    Best& b = s.best[r.id]; const bool first = !b.has, win = first || better(d, time, score, r.missed, b); if (win) { b = {true, time, score, r.missed}; emit(GameEventKind::Record, {double(r.id), first ? 1.0 : 0.0, time, score}); }
  }
  bool farOff(const Pt& q) const { const RunState& r = s.run; double m = jhypot(q.x - r.sx, q.z - r.sz); for (int32_t i = 0; i < r.gateN; i++) m = mn(m, jhypot(q.x - r.gates[i].x, q.z - r.gates[i].z)); return m > def().radius + 260; }
  /* 往别处滑了：离下一道门越来越远，不用等跑出整个场地 */
  bool stray(double dt, const Pt& q) { RunState& r = s.run; const bool g = r.i >= 0 && r.i < r.gateN; const double d = g ? jhypot(q.x - r.gates[r.i].x, q.z - r.gates[r.i].z) : 0; if (r.i != r.li) { r.li = r.i; r.sd = d; r.st = 0; } if (d < r.sd - 1) { r.sd = d; r.st = 0; } else r.st = d > 70 ? r.st + dt : 0; return r.st > 25 || (d > r.sd + 140 && d > 180); }
  void missed(int32_t i) { s.run.missed++; s.run.penalty += 3; emit(GameEventKind::Miss, {double(i), 3}); }
  bool pass(double dt, const Pt& p, const Pt& q) { // 依次过门；越过后面的门，中间的算漏
    RunState& r = s.run; for (int32_t k = r.i; k < r.i + 4 && k < r.gateN; k++) {
      const Gate& g = r.gates[k]; const Crossing c = crossing(p, q, g); if (!c.has) continue; const bool ok = std::fabs(c.off) <= g.half; if (!ok && std::fabs(c.off) > g.half + 40) continue; if (!ok && def().hasFinish && k == r.gateN - 1) continue;
      for (int32_t m = r.i; m < k; m++) missed(m); if (!ok) missed(k); else { const double t = r.t - dt * (1 - c.f); emit(GameEventKind::Gate, {double(k), t + r.penalty, c.off, double(r.gateN - k - 1)}); if (k == r.gateN - 1) r.t = t; } r.i = k + 1; return r.i >= r.gateN;
    }
    return false;
  }
  void chain(double pts, double step, double most, const TrickName& n) { RunState& r = s.run; r.chain++; if (r.chain > r.top) r.top = r.chain; const double m = mn(most, 1 + step * (r.chain - 1)), v = jround(pts * m); r.score += v; emit(GameEventKind::Chain, {double(r.chain), v}).name = n; }
  void unchain() { RunState& r = s.run; if (r.chain > 0) emit(GameEventKind::ChainLost, {double(r.id), double(r.chain)}); r.chain = 0; }
  void until(const Pt& q, bool air) { RunState& r = s.run; const double lim = def().time != 0 ? def().time : 90; if (r.t >= lim && !air) done(lim, jround(r.score), 0, r.top); else if (farOff(q)) quit(Quit::LeftArea); } // 时间到就结算；半空里等落地
  void runStep(double dt, const View& st, bool riding, const Event* e, int32_t n, const Turn& turn) {
    RunState& r = s.run; const ActivityDef& d = def(); const Pt p = r.last, q = {st.pos.x, st.pos.y, st.pos.z}; r.last = q; const bool air = st.mode == Mode::Air;
    if (!r.running) { const double w = jhypot(q.x - r.sx, q.z - r.sz); if (st.mode != Mode::Hike && st.speed > 2 && (w > 3 || (r.gateN && r.gates[0].hasDir && crossing(p, q, r.gates[0]).has))) { r.running = true; r.t = 0; emit(GameEventKind::Go, {double(r.id)}); } else if (w > 60) return quit(Quit::LeftStart); if (!r.running) return; }
    r.t += dt; double falls = 0; for (int32_t i = 0; i < n; i++) { if (e[i].kind == EventKind::Crash) falls++; if (e[i].kind == EventKind::Rewind || (e[i].kind == EventKind::Lift && e[i].v[0] != 0)) r.valid = false; } r.crashes += falls;
    if (jhypot(q.x - p.x, q.z - p.z) > 25) return; // 传送或回安全点，不算过门
    switch (d.kind) {
      case ActKind::Gates: if (pass(dt, p, q)) return done(r.t + r.penalty, 0, 0, 0); if (farOff(q) || stray(dt, q)) quit(Quit::LeftArea); return;
      case ActKind::Trees: {
        if (riding && st.speed > 6) { Collider c[kClose]; const int32_t m = T.colliders(q.x, q.z, 1.8, c, kClose); SB_PEAK("rules.near", m, kClose); if (m >= kClose) overflow = true; for (int32_t i = 0; i < m; i++) { const double w = jhypot(c[i].x - q.x, c[i].z - q.z) - c[i].r; if (c[i].kind != ColliderKind::Tree || !(w < 0.9)) continue; bool had = false; const int32_t sn = r.seenN < kSeen ? r.seenN : kSeen; for (int32_t j = 0; j < sn && !had; j++) had = r.seen[j][0] == c[i].x && r.seen[j][1] == c[i].z; if (had) continue; r.seen[r.seenN % kSeen][0] = c[i].x; r.seen[r.seenN % kSeen][1] = c[i].z; r.seenN++; SB_PEAK("rules.seen", r.seenN, kSeen); if (r.seenN > kSeen) overflow = true; const double pts = jround(25 * clampv(st.speed / 10, 0.6, 2)); r.score += pts; emit(GameEventKind::Near, {pts, w, double(r.seenN)}); } } // 擦着树过
        r.score = mx(0, r.score - 80 * falls); if (pass(dt, p, q)) return done(r.t + r.penalty, jround(r.score), 0, 0); if (farOff(q) || stray(dt, q)) quit(Quit::LeftArea); return; }
      case ActKind::BigAir: return bigAir(dt, q, air, e, n);
      case ActKind::Link:
        if (turn.has) { if (turn.carve >= 0.35 && turn.angle >= 0.42) { r.bad = 0; chain(70 * mn(2.4, turn.angle) * (0.6 + 0.4 * turn.quality / 100), 0.1, 2, TrickName{}); } else if (turn.angle >= 0.42 && ++r.bad > 1) unchain(); }
        for (int32_t i = 0; i < trickN; i++) if (tricks[i].isMove && tricks[i].style == 1) chain(tricks[i].score, 0.1, 2, tricks[i].name); if (falls > 0) unchain(); return until(q, air);
      case ActKind::Butter: if (!held) r.cT -= dt; if (r.cT <= 0 && !(st.move.on && !st.move.auto_)) unchain(); for (int32_t i = 0; i < trickN; i++) if (tricks[i].isMove && tricks[i].style == 2) { chain(tricks[i].score, 0.25, 3, tricks[i].name); r.cT = 3.5; } if (falls > 0) unchain(); return until(q, air);
      case ActKind::Freestyle: { for (int32_t i = 0; i < trickN; i++) { const Tally& t = tricks[i]; if (d.only != Only::None) { if (t.score > 0 && counts(d.only, t)) r.score += t.score; } else r.score += t.banked; } r.top = 0; return until(q, air); }
      case ActKind::Pipe: { // 一趟滑到管尾：连着落稳的动作一个比一个值钱，摔了从头累计
        if (falls > 0) unchain(); for (int32_t i = 0; i < trickN; i++) if (tricks[i].score > 0) { const Tally& t = tricks[i]; r.chain++; const double mult = mn(3, 1 + 0.25 * (r.chain - 1)), pts = jround(t.score * mult); r.score += pts; r.best = mx(r.best, pts); r.jumpN++; emit(GameEventKind::Hit, {pts, mult, double(r.chain)}).name = t.name; }
        const Crossing c = crossing(p, q, r.fin); const bool in = c.has && std::fabs(c.off) <= r.fin.half; if ((in && !air) || r.over || (r.t > 100 && !air)) { if (r.jumpN) done(r.t, r.score, r.best, r.jumpN); else quit(Quit::NoTrick); return; } if (in) r.over = true; /* 越线时还在空中：等落地再结算 */ if (farOff(q)) quit(Quit::LeftArea); return; }
      case ActKind::Cliff: { // 一跳的分 = 落差分 + 同一跳里做成的动作分。落差 = 起跳点到落地点的高度差；直着跳下去没有动作分，没站住两样都没有。jumps[0].pts 放记分那一跳的动作分
        for (int32_t i = 0; i < n; i++) { if (e[i].kind == EventKind::Takeoff) { r.hasY0 = true; r.y0 = q.y; } if (e[i].kind == EventKind::Land && r.hasY0) { const double h = r.y0 - q.y, k = e[i].v[1]; r.hasY0 = false; if (!(h > 2)) continue; if (k == kCrash) { emit(GameEventKind::Drop, {h, 0, k, 0}); continue; }
          double trick = 0, most = 0; const Tally* top = nullptr; for (int32_t j = 0; j < trickN; j++) { const Tally& t = tricks[j]; if (!(t.score > 0 && t.time > 0 && (t.isMove || t.half || t.flips || t.name.grab))) continue; trick += t.score; if (t.score > most) { most = t.score; top = &t; } }
          const double pts = jround(60 * h * (0.4 + 0.6 * e[i].v[0])) + trick; double& kept = r.jumps[0].pts; if (d.hasFinish) { r.score += pts; kept += trick; r.best = mx(r.best, h); } else if (pts > r.score) { r.score = pts; kept = trick; r.best = h; }
          if (!r.hasDt) { r.hasDt = true; r.dT = r.t; } GameEvent& o = emit(GameEventKind::Drop, {h, pts, k, trick}); if (top) o.name = top->name; } }
        if (d.hasFinish ? jhypot(q.x - d.finish.x, q.z - d.finish.z) < (d.finish.half != 0 ? d.finish.half : 20) : r.best > 0 && riding && r.t - r.dT >= 5) { if (r.best > 0) done(r.t, r.score, r.best, r.jumps[0].pts); else quit(Quit::NoDrop); return; } if (farOff(q)) quit(Quit::LeftArea); return; } // 第一次落差后再等几秒，取最大的一跳
    }
  }
  void bigAir(double dt, const Pt& q, bool air, const Event* e, int32_t n) {
    RunState& r = s.run; for (int32_t i = 0; i < n; i++) if (e[i].kind == EventKind::Takeoff) { int32_t bi = -1; double bd = 14; for (int32_t k = 0; k < r.gateN; k++) { const double w = jhypot(e[i].v[4] - r.gates[k].x, e[i].v[5] - r.gates[k].z); if (w < bd) { bd = w; bi = k; } } r.from = r.gateN ? bi : 0; } // 只算从台子上起跳的
    for (int32_t i = 0; i < trickN; i++) { const Tally& t = tricks[i]; if (!(r.from >= 0) || t.kind == kBank) continue; const double pts = t.kind == kCrash ? 0 : t.score + jround(4 * t.dist * t.quality); if (r.jumpN < kHits) r.jumps[r.jumpN++].pts = pts; else overflow = true; SB_PEAK("rules.jumps", r.jumpN, kHits); r.best = mx(r.best, pts); emit(GameEventKind::Jump, {double(r.from), pts, t.dist, t.height}).name = t.name; r.i = r.gateN - 1 < r.from + 1 ? r.gateN - 1 : r.from + 1; r.from = -1; }
    /* 滑过了没跳的台子不再等；下面没有台子了就按已有的跳结算 */
    bool over = false; if (!air && !(r.from >= 0)) while (r.i < r.gateN && r.i >= 0 && T.height(r.gates[r.i].x, r.gates[r.i].z) > q.y + 22) { if (r.i == r.gateN - 1) { over = T.height(r.gates[r.i].x, r.gates[r.i].z) > q.y + 45; break; } r.i++; }
    if (r.gateN && !air && !(r.from >= 0)) { const Gate& g = r.gates[r.gateN - 1]; const double w = jhypot(q.x - g.x, q.z - g.z); r.close = mn(r.close, w); if (r.close < 40 && w > 80 && T.height(g.x, g.z) > q.y + 3) over = true; } // 从最后一个台子旁边滑过去了：到过四十米以内，又往下离开了八十米
    const int32_t most = r.gateN && r.gateN < 3 ? r.gateN : 3; double a[kHits]; for (int32_t i = 0; i < r.jumpN; i++) { int32_t k = i; while (k > 0 && a[k - 1] < r.jumps[i].pts) { a[k] = a[k - 1]; k--; } a[k] = r.jumps[i].pts; } r.score = 0; for (int32_t i = 0; i < r.jumpN && i < most; i++) r.score += a[i];
    if (r.jumpN >= most || over || farOff(q) || (!air && stray(dt, q))) { if (r.jumpN) done(0, r.score, r.best, r.jumpN); else quit(over ? Quit::NoKicker : Quit::LeftArea); }
  }

  /* ---------- 线路：在起点附近出发，沿途依次穿过检查点，允许漏掉两成。几条线共用起点时同时跟着，滑偏的自动丢掉 ---------- */
  static double mayMiss(const LineDef& L) { return mx(1, std::floor(L.cpN * 0.2)); }
  void endLine(int32_t k, LineEnd why) { const Track& c = s.track[k]; emit(GameEventKind::LineVoid, {double(k), double(static_cast<int32_t>(why)), c.t, double(c.i), double(lines[k].cpN), double(c.missed), c.valid ? 1.0 : 0.0}); }
  void clearLines() { for (int32_t i = 0; i < lineN; i++) s.track[i].on = false; s.orderN = 0; s.active = -1; }
  void lineView(LineRun& o, const Track& c, int32_t k, double score) const {
    const LineDef& L = lines[k]; o.on = true; o.id = k; o.time = c.t; o.check = c.i; o.checks = L.cpN; o.missed = c.missed; o.mayMiss = static_cast<int32_t>(mayMiss(L)); o.valid = c.valid; o.gold = L.par; o.silver = L.par * 1.15; o.bronze = L.par * 1.35; o.score = score; o.topSpeed = c.top; o.airTime = c.air; o.crashes = c.crash; o.lost = c.off; o.splitN = c.splitN; for (int32_t i = 0; i < c.splitN; i++) o.splits[i] = c.splits[i];
  }
  void untrack(int32_t k) { s.track[k].on = false; int32_t w = 0; for (int32_t i = 0; i < s.orderN; i++) if (s.order[i] != k) s.order[w++] = s.order[i]; s.orderN = w; }
  void lineStep(double dt, const View& st, const Event* e, int32_t n) {
    const Pt q = {st.pos.x, st.pos.y, st.pos.z}, p = s.lineSeen ? s.lineLast : q; s.lineSeen = true; s.lineLast = q; bool hurt = false, tele = jhypot(q.x - p.x, q.z - p.z) > 25; double crash = 0; LineEnd why = LineEnd::Moved;
    for (int32_t i = 0; i < n; i++) { const EventKind k = e[i].kind; if (k == EventKind::Rewind) { hurt = true; tele = false; why = LineEnd::Moved; } if (k == EventKind::SafePoint || (k == EventKind::Lift && e[i].v[0] != 0) || k == EventKind::Bounds) { tele = true; if (why != LineEnd::Bounds) why = k == EventKind::Bounds ? LineEnd::Bounds : k == EventKind::Lift ? LineEnd::Lift : LineEnd::SafePoint; } if (k == EventKind::Crash) crash++; }
    if (tele) { if (s.active >= 0) { emit(GameEventKind::LineOff, {double(s.active)}); endLine(s.active, why); } clearLines(); return; }
    if ((s.scan -= dt) <= 0) { s.scan = 0.1; for (int32_t k = 0; k < lineN; k++) { const LineDef& L = lines[k]; if (jhypot(q.x - L.x, q.z - L.z) < 30 && st.mode != Mode::Hike && st.mode != Mode::Lift && st.mode != Mode::Crash) { Track& c = s.track[k]; if (!c.on || (c.i == 0 && c.t > 8)) { if (!c.on) s.order[s.orderN++] = k; c = Track{}; c.on = true; c.s0 = s.total; } } } }
    int32_t doneK = -1, mine = -1; double doneV[9] = {}; int32_t list[kLinesMost]; const int32_t m = s.orderN; for (int32_t i = 0; i < m; i++) list[i] = s.order[i];
    for (int32_t j = 0; j < m; j++) {
      const int32_t id = list[j]; const LineDef& L = lines[id]; Track& c = s.track[id]; if (c.t < 0) { const double k = (q.x - L.x) * jsin(L.yaw) - (q.z - L.z) * jcos(L.yaw); if (jhypot(q.x - L.x, q.z - L.z) > 42 || st.mode == Mode::Hike) untrack(id); else if (k > 2 && st.speed > 1.5) { c.t = 0; c.s0 = s.total; } continue; }
      c.t += dt; if (hurt) { c.valid = false; c.back = true; } c.crash += crash; c.top = mx(c.top, st.speed); if (st.inAir) c.air = mx(c.air, st.airTime);
      for (int32_t k = c.i, end = c.i + 3 < L.cpN ? c.i + 3 : L.cpN; k < end; k++) { const Crossing x = crossing(p, q, L.cps[k]); if (!x.has || std::fabs(x.off) > L.cps[k].half) continue; c.missed += k - c.i; c.i = k + 1; const double t = c.t - dt * (1 - x.f); if (c.splitN < kLineChecks) c.splits[c.splitN++] = t; if (s.active == id) emit(GameEventKind::LineCheck, {double(id), double(k), double(L.cpN), t}); if (c.i >= L.cpN) c.t = t; break; }
      if (c.i >= L.cpN) { untrack(id); const bool ok = c.missed <= mayMiss(L); if (s.active == id) { s.active = -1; if (ok) mine = id; else endLine(id, LineEnd::Missed); } if (ok && (doneK < 0 || L.len > lines[doneK].len)) { doneK = id; const double v[9] = {double(id), c.t, jround(s.total - c.s0), c.top, c.air, c.crash, c.valid ? 1.0 : 0.0, c.valid ? gradeTime(c.t, L.par) : 0, double(c.missed)}; for (int32_t i = 0; i < 9; i++) doneV[i] = v[i]; } continue; }
      /* 离线太远：和当前这一段路线的距离 */
      const double a = c.i ? L.cps[c.i - 1].d : 0, b = L.cps[c.i + 1 < L.cpN - 1 ? c.i + 1 : L.cpN - 1].d; c.chk -= dt; if (c.chk <= 0) { c.chk = 0.5; double w = kInf; for (double d = mx(0, a - 30); d <= b; d += 15) { double gx, gz; along(L, d, gx, gz); w = mn(w, jhypot(q.x - gx, q.z - gz)); } c.off = w > 110 ? c.off + 0.5 : 0; if (!(w > 110)) c.back = false; }
      if (c.off >= 3) { untrack(id); if (s.active == id) { s.active = -1; emit(GameEventKind::LineOff, {double(id)}); endLine(id, c.back ? LineEnd::Rewound : LineEnd::LeftLine); } }
    }
    if (mine >= 0 && mine != doneK) endLine(mine, LineEnd::Longer);
    if (s.active < 0 || !s.track[s.active].on) { int32_t best = -1; for (int32_t i = 0; i < s.orderN; i++) { const int32_t k = s.order[i]; const Track& c = s.track[k]; if (c.i >= 2 && (best < 0 || c.missed < s.track[best].missed || (c.missed == s.track[best].missed && c.off < s.track[best].off))) best = k; } if (best >= 0) { s.active = best; emit(GameEventKind::LineOn, {double(best)}); } }
    if (doneK >= 0) { s.doneTrack = s.track[doneK]; s.doneLine = doneK; s.doneScore = doneV[2]; GameEvent& o = emit(GameEventKind::LineDone, {}); for (const double v : doneV) o.v[o.n++] = v; }
  }
  static void along(const LineDef& L, double d, double& x, double& z) { const double (*p)[3] = L.pts; d = mx(0, mn(p[L.ptN - 1][2], d)); int32_t lo = 0, hi = L.ptN - 2; while (lo < hi) { const int32_t m = (lo + hi + 1) >> 1; if (p[m][2] <= d) lo = m; else hi = m - 1; } const double w = p[lo + 1][2] - p[lo][2], f = (d - p[lo][2]) / (w != 0 ? w : 1); x = p[lo][0] + (p[lo + 1][0] - p[lo][0]) * f; z = p[lo][1] + (p[lo + 1][1] - p[lo][1]) * f; }

  /* ---------- 小任务：连着做到几。摔倒、倒带清零 ---------- */
  void lose(Task k, TaskEnd why) { double& v = s.task[static_cast<int32_t>(k)]; if (v > 0) emit(GameEventKind::TaskLost, {double(static_cast<int32_t>(k)), v, double(static_cast<int32_t>(why))}); v = 0; }
  void taskStep(double dt, const View& st, bool riding, const Event* e, int32_t n, const Turn& turn, bool bowl) {
    double &sw = s.task[0], &carve = s.task[1], &flat = s.task[2], &pipe = s.task[3], &big = s.task[4];
    for (int32_t i = 0; i < n; i++) { const Event& q = e[i]; if (q.kind == EventKind::MoveDone && q.v[9] == 0 && q.v[0] < kMoveCount) { if (kMoves[static_cast<int32_t>(q.v[0])].style == 2 && q.v[4] > 0) flat = q.v[3] > 1 || s.flatT > 0 ? flat + 1 : 1; s.flatT = 4.5; } if (q.kind == EventKind::Crash || q.kind == EventKind::Rewind || q.kind == EventKind::SafePoint) { for (int32_t k = 0; k < 5; k++) lose(static_cast<Task>(k), q.kind == EventKind::Crash ? TaskEnd::Crash : TaskEnd::Moved); s.taskBad = 0; } if (q.kind == EventKind::Land && q.v[23] == 0 && st.pipe) { pipe = s.pipeT > 0 ? pipe + 1 : 1; s.pipeT = 6; } }
    if (turn.has) { if (turn.carve >= 0.35 && turn.angle >= 24 * RAD) { s.taskBad = 0; carve += 1; } else if (++s.taskBad > 2) lose(Task::Carve, TaskEnd::Skid); if (bowl && turn.angle >= 55 * RAD && turn.speed >= 7) big += 1; }
    s.flatT = mx(0, s.flatT - dt); if (s.flatT == 0) lose(Task::Flat, TaskEnd::Timeout); s.pipeT = mx(0, s.pipeT - dt); if (s.pipeT == 0) lose(Task::Pipe, TaskEnd::Timeout);
    if (riding || st.mode == Mode::Air) { const bool back = st.switchStance && !st.autoSwitch; /* 核心自己转成的倒滑不算 */ if (back && st.speed > 1) sw += st.speed * dt; else if (!back) lose(Task::Switch, TaskEnd::Stance); } s.stopT = st.speed < 0.8 && st.mode != Mode::Air ? s.stopT + dt : 0; if (s.stopT > 1.2) { lose(Task::Carve, TaskEnd::Stopped); lose(Task::Bowl, TaskEnd::Stopped); lose(Task::Switch, TaskEnd::Stopped); }
  }

  void update(double dt, const View& st, const Event* e, int32_t n, bool bowl) {
    now = st.time; const bool riding = st.mode == Mode::Ride && !st.finished, air = st.mode == Mode::Air; Turn turn; if (!st.waiting) { game(dt, st, riding, air, e, n, turn); } lineStep(dt, st, e, n); taskStep(dt, st, riding, e, n, turn, bowl);
  }
  void game(double dt, const View& st, bool riding, bool air, const Event* e, int32_t n, Turn& turn) {
    RideStats& R = s.ride; trickN = 0; R.time += dt; R.topSpeed = mx(R.topSpeed, st.speed); if (riding) R.maxG = mx(R.maxG, st.gForce); if (st.mode != Mode::Lift && s.hasY && s.y > st.pos.y) R.descent += mn(5, s.y - st.pos.y); s.hasY = true; s.y = st.pos.y; R.distance = st.odometer; if (s.mvOn && R.time - s.mvT > 8) s.mvOn = false;
    /* 落地那一步核心先报 MoveDone、后报同一跳的 Trick。先收 Trick 再结算动作，不然一跳会算两次分、连段也多加一次 */
    /* 在旗子上按了 Q：到这个动作做完、没做成或者摔了为止，连段的倒计时停着 */
    for (int32_t i = 0; i < n; i++) { const Event& q = e[i]; if (q.kind == EventKind::SpotHit) s.hold = 5; else if (((q.kind == EventKind::MoveDone && q.v[10] >= 0) || (q.kind == EventKind::MoveMiss && q.v[5] >= 0)) && !byItself(q)) s.hold = 0; else if (q.kind == EventKind::Crash || q.kind == EventKind::Rewind || q.kind == EventKind::SafePoint) s.hold = 0; }
    held = s.hold > 0; if (held) s.hold = mx(0, s.hold - dt);
    for (int32_t turnOf = 0; turnOf < 2; turnOf++) for (int32_t i = 0; i < n; i++) { const Event& q = e[i]; if ((q.kind == EventKind::MoveDone) != (turnOf == 1) || byItself(q)) continue; switch (q.kind) {
      case EventKind::Move: s.mvOn = true; s.mvAir = false; s.mvT = R.time; break;
      case EventKind::MoveMiss: if (s.mvOn && s.mvAir) { Tally t = s.mvTrick; t.name.move = static_cast<int32_t>(q.v[0]); t.score = 0; tally(t); } s.mvOn = false; break;
      case EventKind::MoveDone: { Tally t; if (move(q, t)) tally(t); s.mvOn = false; break; }
      case EventKind::Trick: if (s.mvOn) { /* 流派动作等 MoveDone 一起算，不重复计分 */ Tally t = of(q); airBest(t); s.mvAir = true; s.mvTrick = t; if (t.kind == kCrash) { tally(t); s.mvOn = false; } } else tally(trick(q)); break;
      case EventKind::Land: if (q.v[23] == 0 && q.v[1] >= 2) { const Cause w = static_cast<Cause>(static_cast<int32_t>(q.v[2])); if (w == Cause::Backward || w == Cause::Tilt) tip(Tip::Back); if (w == Cause::Bottom) tip(Tip::Bottom); } break;
      case EventKind::Crash: { s.mvOn = false; R.crashes++; drop(true); const Cause w = static_cast<Cause>(static_cast<int32_t>(q.v[0])); if (w == Cause::Catch) tip(Tip::Catch); if (w == Cause::Washout) tip(Tip::Washout); if (w == Cause::Nosedive) tip(Tip::Nose); break; }
      case EventKind::Rewind: case EventKind::SafePoint: s.mvOn = false; drop(true); break; default: break; } }
    turn = carveStep(dt, st, riding); if (turn.has) { s.lastTurn = turn; emit(GameEventKind::Turn, {turn.side, turn.quality, turn.carve, turn.round, turn.angle, turn.length, turn.radius, turn.maxG, turn.speed, turn.maxSlip}); if (turn.quality >= 70) { s.good++; if (turn.quality >= 80 && s.good % 6 == 1) tip(Tip::Good); s.total += jround(turn.quality / 10); s.skid = 0; } else if (turn.carve < 0.3 && turn.speed > 5 && ++s.skid >= 4) { tip(Tip::Skid); s.skid = 0; } }
    s.brk = st.brake > 0.5 && st.speed > 3 ? s.brk + dt : mx(0, s.brk - dt); if (s.brk > 6) { tip(Tip::Brake); s.brk = 0; }
    if (s.combo.n && !held && !air) { s.combo.left -= dt * (st.carve > 0.7 ? 0.6 : 1); if (s.combo.left <= 0) bank(); } // 漂亮走刃时倒计时放慢
    if (s.run.on && s.run.running && def().kind == ActKind::Freestyle && s.combo.n && !air && s.run.t + dt >= (def().time != 0 ? def().time : 90)) bank(); // 到点时把手里的连击入账
    if (s.run.on) runStep(dt, st, riding, e, n, turn); for (double& c : s.cool) c -= dt; s.coolAny -= dt;
  }
};

int32_t medalCap(const ActivityDef& d, double missed) { if (d.kind != ActKind::Gates || !d.gateN) return 3; return !(missed > mx(1, std::floor(d.gateN * 0.2 + 1e-9))) ? 3 : missed > mx(1, std::floor(d.gateN * 0.3 + 1e-9)) ? 1 : 2; }
double landedShare(double q) { return 0.5 + 0.5 * mx(0, mn(1, q)); }
int32_t trickText(const TrickName& n, bool en, char* out, int32_t cap) {
  char b[160]; int32_t k = 0; const auto put = [&](const char* s) { while (*s && k < 159) b[k++] = *s++; }; const auto gap = [&]() { if (k) put(" "); };
  if (n.move >= 0 && n.move < kMoveAll) put(en ? kMoves[n.move].en : kMoves[n.move].zh); else {
    if (n.sw) put(en ? "Switch" : "倒滑"); if (n.flips) { gap(); const char* f = en ? (n.forward ? "frontflip" : "backflip") : n.forward ? "前空翻" : "后空翻"; if (n.flips > 1) { put(en ? (n.flips > 2 ? "Triple " : "Double ") : n.flips > 2 ? "三周" : "两周"); } put(f); }
    if (n.half) { gap(); put(en ? (n.front ? "frontside " : "backside ") : n.front ? "前侧 " : "后侧 "); char d[12]; int32_t m = 0, v = n.half * 180; while (v) { d[m++] = static_cast<char>('0' + v % 10); v /= 10; } while (m) b[k++] = d[--m]; }
    if (n.grab > 0 && n.grab < 6) { gap(); put(en ? kGrabEn[n.grab] : kGrabZh[n.grab]); } if (!k) put(en ? (n.big ? "Big air" : "Straight air") : n.big ? "大跳" : "直跳"); if (en && n.sw && n.flips > 1) b[7] = static_cast<char>(b[7] + 32); if (b[0] >= 'a' && b[0] <= 'z') b[0] = static_cast<char>(b[0] - 32);
  }
  if (cap <= 0) return 0; const int32_t w = k < cap - 1 ? k : cap - 1; std::memcpy(out, b, static_cast<size_t>(w)); out[w] = 0; return w;
}

Rules::Rules(const World& w, const ActivityDef* a, int32_t an, const LineDef* l, int32_t ln) : d_(new (std::nothrow) RulesData(w, a, an, l, ln)) {}
Rules::~Rules() { delete d_; }
bool Rules::start(int32_t act, const View& st, const double* at) { if (act < 0 || act >= d_->actN) return false; stop(); d_->begin(act, at, st); d_->emit(GameEventKind::Ready, {double(act)}); return true; }
void Rules::stop() { if (d_->s.run.on) d_->quit(Quit::User); }
int32_t Rules::nearby(double x, double z, double r) const { int32_t b = -1; for (int32_t i = 0; i < d_->actN; i++) { const double d = jhypot(d_->acts[i].x - x, d_->acts[i].z - z); if (d < r) { r = d; b = i; } } return b; }
void Rules::setGoofy(bool on) { d_->s.goofy = on; }
void Rules::setBest(int32_t i, bool has, double time, double score, double missed) { if (i >= 0 && i < d_->actN) d_->s.best[i] = {has, time, score, missed}; }
void Rules::update(double dt, const View& st, const Event* ev, int32_t n, bool inBowl) { d_->update(dt, st, ev, n, inBowl); }
double Rules::task(Task t) const { return d_->s.task[static_cast<int32_t>(t)]; }
bool Rules::target(double& x, double& z) const { return d_->target(x, z); }
int32_t Rules::eventCount() const { return d_->evN; }
const GameEvent& Rules::event(int32_t i) const { return d_->ev[i]; }
void Rules::clearEvents() { d_->evN = 0; }
void Rules::clearLines() { if (d_->s.active >= 0) d_->endLine(d_->s.active, LineEnd::Cleared); d_->clearLines(); }
bool Rules::overflowed() const { return d_->overflow; }
size_t Rules::stateSize() const { return sizeof(Saved); }
void Rules::save(void* o) const { std::memcpy(o, static_cast<const void*>(&d_->s), sizeof(Saved)); }
bool Rules::load(const void* i, size_t size) { int32_t v = 0; if (!i || size != sizeof(Saved)) return false; std::memcpy(&v, i, sizeof v); if (v != kRulesVersion) return false; std::memcpy(static_cast<void*>(&d_->s), i, sizeof(Saved)); return true; }
bool Rules::best(int32_t i, double& time, double& score, double& missed) const { if (i < 0 || i >= d_->actN || !d_->s.best[i].has) return false; const Best& b = d_->s.best[i]; time = b.time; score = b.score; missed = b.missed; return true; }
void Rules::resetRide() { Saved& s = d_->s; s.total = 0; s.combo = Combo{}; s.hold = 0; s.recentN = 0; s.ride = RideStats{}; s.lastTurn = Turn{}; s.hasLast = false; for (double& c : s.cool) c = 0; s.coolAny = 0; s.skid = s.good = 0; s.brk = 0; s.hasY = false; s.carveSide = 0; s.arc = Arc{}; }
void Rules::view(GameView& o) const {
  const Saved& s = d_->s; o = GameView{}; o.total = s.total; o.combo = s.combo.n; o.mult = s.combo.mult; o.points = s.combo.pts; o.left = s.combo.n ? s.combo.left / 4.5 : 0; o.held = s.combo.n > 0 && s.hold > 0; o.hasLast = s.hasLast; o.last = s.last; o.lastScore = s.lastScore; o.ride = s.ride; o.lastTurn = s.lastTurn; o.line = s.active; if (s.active >= 0) d_->lineView(o.lineRun, s.track[s.active], s.active, jround(s.total - s.track[s.active].s0)); if (s.doneLine >= 0) d_->lineView(o.lineDone, s.doneTrack, s.doneLine, s.doneScore);
  if (s.run.on) { const RunState& r = s.run; RunView& w = o.run; w.on = true; w.id = r.id; w.running = r.running; w.time = r.t + r.penalty; w.score = jround(r.score); w.gate = r.i; w.gates = byTime(d_->def().kind) && d_->def().hasFinish ? r.gateN - 1 : r.gateN; w.trees = r.seenN; w.missed = static_cast<int32_t>(r.missed); w.jumps = r.jumpN; w.chain = r.chain; const ActivityDef& d = d_->def(); w.left = timed(d.kind) ? mx(0, (d.time != 0 ? d.time : 90) - r.t) : -1; w.valid = r.valid; w.hasTarget = d_->target(w.targetX, w.targetZ); }
}
} // namespace sbcore
