/* 和网页版逐步对数。tools/sim/corecheck.mjs 一边跑网页版，一边把“输入 + 走完这一步的完整状态 + 事件”从标准输入送进来。
   两个核心一起跑：one 每一步都从网页版的状态起步，只比这一步；free 从头自己滑，看从哪一步开始不一样。 */
#include "sbcore/sbcore.h"
#include "sbcore/pilot.h"
#include "sbcore/rules.h"
#include "../src/core.h"
#include "sbcore/school.h"
#include "visit.h"
#include "../src/peaks.h"
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <memory>
#include <string>
#include <vector>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
using namespace sbcore;

static const double kStream = 2;       // 样本流的格式号，和 tools/sim/coreflat.mjs 的 FORMAT 一样
static const double kSkip = -7.77e222; // 网页版没有这一项：装载时留默认值，比较时跳过

static uint32_t hashOf(const TrickName& n, bool en) { char b[96]; const int32_t k = trickText(n, en, b, 96); uint32_t h = 2166136261u; for (int32_t i = 0; i < k; i++) h = (h ^ static_cast<uint8_t>(b[i])) * 16777619u; return h; }
static void ruleFlat(const Rules& r, std::vector<double>& p) {
  GameView g; r.view(g); const RideStats& s = g.ride; const RunView& w = g.run; const auto e = [](auto v) { return static_cast<double>(v); }; p = {g.total, e(g.combo), g.mult, g.points, g.left, s.crashes, s.distance, s.descent, s.time, s.airTime, s.airHeight, s.airDist, s.maxG, s.topSpeed, s.bestTrick, s.turns, s.cleanTurns, s.turnSum, s.bestTurn, s.carved, e(g.line)}; for (const LineRun* q : {&g.lineRun}) { const bool on = q->on; for (const double v : {q->time, e(q->check), e(q->checks), e(q->missed), e(q->valid), q->topSpeed, q->airTime, q->crashes, q->lost, e(q->splitN)}) p.push_back(on ? v : 0); double last = 0; if (on && q->splitN) { char b[40]; std::snprintf(b, sizeof b, "%.1f", std::nextafter(q->splits[q->splitN - 1], 1e9)); last = std::strtod(b, nullptr); } p.push_back(last); }
  for (int i = 0; i < 5; i++) p.push_back(r.task(static_cast<Task>(i))); p.push_back(e(w.on)); const double run[15] = {e(w.id), e(w.running), w.time, w.score, e(w.gate), e(w.gates), e(w.missed), e(w.jumps), e(w.chain), e(w.trees), w.left, e(w.valid), e(w.hasTarget), w.targetX, w.targetZ}; for (const double v : run) p.push_back(w.on ? v : 0);
}
struct Schema { std::vector<std::string> at; template <class V> void leaf(const char* n, V& v, int32_t k) { std::string p; for (const auto& a : at) p += a + "."; p += n; if (k >= 0) p += "[" + std::to_string(k) + "]"; std::printf("%s %s %.17g\n", p.c_str(), std::is_same<V, bool>::value ? "b" : std::is_same<V, int32_t>::value ? "i" : "d", static_cast<double>(v)); } void enter(const char* n, int32_t k) { at.push_back(k < 0 ? n : std::string(n) + "[" + std::to_string(k) + "]"); } void leave() { at.pop_back(); } };
struct Loader { const double* p; void set(double& o, double v) { o = v; } void set(bool& o, double v) { o = v != 0; } void set(int32_t& o, double v) { o = static_cast<int32_t>(v); } template <class V> void leaf(const char*, V& v, int32_t) { if (*p != kSkip) set(v, *p); p++; } void enter(const char*, int32_t) {} void leave() {} };
static bool same(double a, double b) { return a == b || (a != a && b != b); }
struct Compare { const double* p; std::vector<std::string>* names; std::vector<std::pair<int, double>> bad; int i = 0; template <class V> void leaf(const char*, V& v, int32_t) { const double a = static_cast<double>(v), b = *p++; if (b != kSkip && !same(a, b)) bad.push_back({i, a}); i++; } void enter(const char*, int32_t) {} void leave() {} };

/* 环境变量 SBPACK=文件：一边比一边写出省地方的样本。每 120 步留两步完整状态（S），够查单步误差；其余只留输入、事件和这边走完的状态指纹（H），公开状态也只留这两步的。
   只有全部一致的流才值得存，所以有一处不同就不算数（返回非零）。 */
static FILE* packTo = nullptr; static std::vector<unsigned char> taken;
static size_t take(void* to, size_t size, size_t n) { const size_t got = std::fread(to, size, n, stdin); if (packTo) { const unsigned char* p = static_cast<const unsigned char*>(to); taken.insert(taken.end(), p, p + got * size); } return got; }
/* 状态指纹：所有字段按顺序转成 double 再揉成 64 位，-0 当 0，NaN 都算一样 */
struct Print { uint64_t h = 14695981039346656037ull; void add(double v) { uint64_t b = 0x7ff8000000000000ull; if (v == v) { v += 0.0; std::memcpy(&b, &v, 8); } h = (h ^ b) * 1099511628211ull; h ^= h >> 29; } template <class V> void leaf(const char*, V& v, int32_t) { add(static_cast<double>(v)); } void enter(const char*, int32_t) {} void leave() {} };
static uint64_t printOf(Core& c) { Print q; visit(q, c.S); const State& S = c.S; if (S.guard.has) for (int i = 0; i < S.guard.list.n; i++) { const auto& g = S.guard.list.v[i]; for (int k = 0; k < 4; k++) q.add((&g.x)[k]); } if (S.way.has) for (int i = 0; i < S.way.n * 2; i++) q.add(S.way.pts[i]); for (int i = 0; i < c.safeN; i++) { q.add(c.safe[i].x); q.add(c.safe[i].z); q.add(c.safe[i].yaw); } return q.h; }
static double in1() { double v; if (take(&v, 8, 1) != 1) { std::printf("stream ended early\n"); std::exit(2); } return v; }
struct Extra { bool guardHas = false; std::vector<double> guard, way, lift, close, safe, wx; };
static void readN(std::vector<double>& v, int k) { const size_t n = static_cast<size_t>(in1()) * static_cast<size_t>(k); v.resize(n); if (n && take(v.data(), 8, n) != n) { std::printf("stream ended early\n"); std::exit(2); } }
struct Full { std::vector<double> s; Extra e; bool closeHas = false; double cx = 0, cz = 0; };
static void readFull(Full& f, size_t n) { f.s.resize(n); if (take(f.s.data(), 8, n) != n) { std::printf("stream ended early\n"); std::exit(2); } f.e.guardHas = in1() != 0; readN(f.e.guard, 4); readN(f.e.way, 2); readN(f.e.lift, 3); f.closeHas = in1() != 0; f.cx = in1(); f.cz = in1(); readN(f.e.close, 7); readN(f.e.safe, 3); f.e.wx.resize(5); for (double& v : f.e.wx) v = in1(); }
static Collider coll(const double* p) { Collider c; c.x = p[0]; c.z = p[1]; c.r = p[2]; c.top = p[3]; c.h = p[4]; c.kind = static_cast<ColliderKind>(static_cast<int>(p[5])); c.log = static_cast<int32_t>(p[6]); return c; }
static void apply(Core& c, const Full& f) {
  c.S = State{}; Loader l{f.s.data()}; visit(l, c.S); GuardList& g = c.S.guard.list; g.n = static_cast<int32_t>(f.e.guard.size() / 4); g.has = f.e.guardHas; for (int i = 0; i < g.n; i++) { const double* p = &f.e.guard[static_cast<size_t>(i) * 4]; g.v[i] = {p[0], p[1], p[2], p[3]}; }
  c.S.way.n = static_cast<int32_t>(f.e.way.size() / 2); for (size_t i = 0; i < f.e.way.size(); i++) c.S.way.pts[i] = f.e.way[i]; c.S.lift.n = static_cast<int32_t>(f.e.lift.size() / 3); for (int i = 0; i < c.S.lift.n; i++) { const double* p = &f.e.lift[static_cast<size_t>(i) * 3]; c.S.lift.pts[i] = V(p[0], p[1], p[2]); }
  c.close.has = f.closeHas; c.close.x = f.cx; c.close.z = f.cz; c.close.n = static_cast<int32_t>(f.e.close.size() / 7); for (int i = 0; i < c.close.n; i++) c.close.v[i] = coll(&f.e.close[static_cast<size_t>(i) * 7]);
  c.safeN = static_cast<int32_t>(f.e.safe.size() / 3); for (int i = 0; i < c.safeN; i++) c.safe[i] = {f.e.safe[static_cast<size_t>(i) * 3], f.e.safe[static_cast<size_t>(i) * 3 + 1], f.e.safe[static_cast<size_t>(i) * 3 + 2]}; c.wx.windX = f.e.wx[0]; c.wx.windZ = f.e.wx[1]; c.wx.gust = f.e.wx[2]; c.wx.tempC = f.e.wx[3]; c.wx.freshSnow = f.e.wx[4];
}
struct Stat { long n = 0; double worst = 0; long first = -1; double got = 0, want = 0; };
static std::vector<std::string> names; static std::map<std::string, Stat> table1, tableF; static long steps = 0, badSteps = 0, evBad = 0;
static double posErr = 0, velErr = 0, angErr = 0;
static long diff(Core& c, const Full& f, std::map<std::string, Stat>* t, std::string* first) {
  Compare q{f.s.data(), &names, {}}; visit(q, c.S); const auto put = [&](const std::string& n, double a, double b) { if (first && first->empty()) { char s[256]; std::snprintf(s, sizeof s, "%s got %.17g want %.17g", n.c_str(), a, b); *first = s; } if (!t) return; Stat& s = (*t)[n]; if (!s.n) { s.first = steps; s.got = a; s.want = b; } s.n++; const double d = std::fabs(a - b); if (!(d <= s.worst)) s.worst = d; };
  long k = 0; for (const auto& b : q.bad) { k++; put(names[static_cast<size_t>(b.first)], b.second, f.s[static_cast<size_t>(b.first)]); }
  const auto list = [&](const char* n, const std::vector<double>& w, const double* g, size_t cnt) { if (w.size() != cnt) { k++; put(std::string(n) + ".n", static_cast<double>(cnt), static_cast<double>(w.size())); return; } for (size_t i = 0; i < cnt; i++) if (!same(w[i], g[i])) { k++; put(std::string(n) + "[]", g[i], w[i]); return; } };
  if (c.S.guard.list.has != f.e.guardHas) { k++; put("guard.list.has", c.S.guard.list.has, f.e.guardHas); } if (c.S.guard.has) list("guard.list", f.e.guard, &c.S.guard.list.v[0].x, static_cast<size_t>(c.S.guard.list.n) * 4); if (c.S.way.has) list("way.pts", f.e.way, c.S.way.pts, static_cast<size_t>(c.S.way.n) * 2);
  if (c.close.has != f.closeHas) { k++; put("near.has", c.close.has, f.closeHas); } else if (f.closeHas) { if (!same(c.close.x, f.cx) || !same(c.close.z, f.cz)) { k++; put("near.x", c.close.x, f.cx); } std::vector<double> v; for (int i = 0; i < c.close.n; i++) { const Collider& o = c.close.v[i]; const double a[] = {o.x, o.z, o.r, o.top, o.h, static_cast<double>(o.kind), static_cast<double>(o.log)}; v.insert(v.end(), a, a + 7); } list("near.list", f.e.close, v.data(), v.size()); }
  { std::vector<double> v; for (int i = 0; i < c.safeN; i++) { v.push_back(c.safe[i].x); v.push_back(c.safe[i].z); v.push_back(c.safe[i].yaw); } list("safe", f.e.safe, v.data(), v.size()); } { const double w[] = {c.wx.windX, c.wx.windZ, c.wx.gust, c.wx.tempC, c.wx.freshSnow}; list("wx", f.e.wx, w, 5); } return k;
}
static void readInput(Input& i) { double a[24]; for (double& v : a) v = in1(); i = Input{}; i.steer = a[0]; i.crouch = a[1]; i.brake = a[2]; i.spin = a[3]; i.flip = a[4]; i.push = a[5]; i.jump = a[6] != 0; i.interact = a[7] != 0; i.walk = a[8] != 0; i.analog = a[9] != 0; i.grab = static_cast<int32_t>(a[10]); i.act = static_cast<int32_t>(a[11]); i.hasMove = a[12] != 0; i.moveX = a[13]; i.moveZ = a[14]; i.hasFace = a[15] != 0; i.face = a[16]; i.hasLean = a[17] != 0; i.lean = a[18]; i.press = a[19]; i.hasView = a[20] != 0; i.viewYaw = a[21]; }
struct Ev { double kind, t; std::vector<double> v; };
static std::string evDiff(const Core& c, int from, const std::vector<Ev>& w) {
  char s[300]; const int n = c.evN - from; if (n != static_cast<int>(w.size())) { std::snprintf(s, sizeof s, "event count %d want %zu (first got kind %d, want %d)", n, w.size(), n ? static_cast<int>(c.ev[from].kind) : -1, w.empty() ? -1 : static_cast<int>(w[0].kind)); return s; }
  for (int i = 0; i < n; i++) { const Event& e = c.ev[from + i]; const Ev& q = w[static_cast<size_t>(i)]; if (static_cast<double>(e.kind) != q.kind || !same(e.t, q.t) || e.n != static_cast<int>(q.v.size())) { std::snprintf(s, sizeof s, "event %d kind %d n %d want kind %g n %zu", i, static_cast<int>(e.kind), e.n, q.kind, q.v.size()); return s; } for (int j = 0; j < e.n; j++) if (!same(e.v[j], q.v[static_cast<size_t>(j)])) { std::snprintf(s, sizeof s, "event kind %d v[%d] got %.17g want %.17g", static_cast<int>(e.kind), j, e.v[j], q.v[static_cast<size_t>(j)]); return s; } } return "";
}
struct Names { std::vector<std::string> at; template <class V> void leaf(const char* n, V&, int32_t k) { std::string p; for (const auto& a : at) p += a + "."; p += n; if (k >= 0) p += "[" + std::to_string(k) + "]"; names.push_back(p); } void enter(const char* n, int32_t k) { at.push_back(k < 0 ? n : std::string(n) + "[" + std::to_string(k) + "]"); } void leave() { at.pop_back(); } };
/* 公开状态排成一列，顺序和 tools/sim/coreflat.mjs 的 view 一样 */
static void viewFlat(const View& o, std::vector<double>& p) {
  p.clear(); const auto n = [&](std::initializer_list<double> l) { p.insert(p.end(), l); }; const auto v3 = [&](const Vec3& v) { n({v.x, v.y, v.z}); }; const auto v4 = [&](const Quat& v) { n({v.x, v.y, v.z, v.w}); }; const auto e = [](auto v) { return static_cast<double>(static_cast<int32_t>(v)); }; const auto zero = [&](int k) { p.insert(p.end(), static_cast<size_t>(k), 0.0); };
  const bool fin = o.finished && (o.mode == Mode::Ride || o.mode == Mode::Skate); n({e(o.mode), e(fin), o.time}); v3(o.pos); v3(o.vel); v4(o.quat); v3(o.angVel); v3(o.normal); v3(o.com); n({e(o.switchStance), o.heading, o.edge, o.slip, o.carve, o.leanFore, o.leanSide, o.compress, o.gForce, o.speed, o.crouch, o.brake, o.radius});
  n({e(o.inAir), o.airTime, o.airHeight, o.spin, o.flip, o.roll, o.tuck, e(o.grab), e(o.hasLanding)}); v3(o.landing); n({o.landingIn, o.nose, o.tail, o.toe, o.heel, o.load, o.sprayRate, o.spraySide}); v3(o.sprayDir); n({o.penetration, e(o.surface), o.charge, o.windSpin, o.windFlip, o.catchRisk, o.dive, o.balance, e(o.hand), e(o.fast), e(o.pipe)});
  n({e(o.skate), o.skatePhase, e(o.skatePush), e(o.pump.on), e(o.pump.kind), o.pump.phase, o.pump.power, o.pump.side, o.lookYaw, o.lookPitch, e(o.hint), o.upT}); { const CrashView& k = o.crash; n({e(k.on), e(k.kind), e(k.why), k.impulse, k.t, k.speed, k.side}); v3(k.dir); }
  { const HikeView& w = o.hike; n({e(w.on)}); if (w.on) { n({w.speed, w.strap, e(w.ph), w.u, e(w.run), e(w.gait), w.phase, w.face, w.up, e(w.air), w.vy, w.airT, e(w.slide), w.land, e(w.foot), e(w.hasBoard)}); v3(w.boardPos); v4(w.boardQuat); } else zero(23); } n({e(o.onLift), e(o.liftId), o.liftD, e(o.waiting), o.odometer, o.windX, o.windZ, e(o.hasAhead)}); v3(o.ahead); n({o.aheadAir, o.aheadDist, o.aheadSide, e(o.style), e(o.offers)});
  for (int i = 0; i < 2; i++) { const OfferView& q = o.offer[i]; n({e(q.slot), e(q.id), q.t, q.lead, e(q.tier), e(q.why)}); } { const MoveView& m = o.move; n({e(m.on)}); if (m.on) { n({e(m.id), e(m.style), e(m.air), m.phase, e(m.stage), m.dir, m.turns, m.dur, e(m.perfect), m.chain, m.cut[0], m.cut[1], m.side, e(m.small_), e(m.hasHand)}); v3(m.hand); } else zero(18); n({o.press, o.overPress, e(o.revert), o.revertT, o.revertDir, o.rearOut, e(m.on && m.auto_), m.on ? m.amount : 0, e(o.autoSwitch)}); zero(3); }
}
int replaySchema() { State s; Schema f; visit(f, s); return 0; }
/* 环境变量 SBTRACE="段号 步号"：把那一步里问过的地形逐条打印，用来找第一处不同 */
struct Traced : World { const World& w; bool on = false; explicit Traced(const World& a) : w(a) {} void sample(double x, double z, HeightGrad& o) const override { w.sample(x, z, o); if (on) std::printf("H %.17g %.17g %.17g\n", x, z, o.h); } void surface(double x, double z, Surface& o) const override { w.surface(x, z, o); if (on) std::printf("S %.17g %.17g %.17g %.17g\n", x, z, o.depth, o.hardness); } int32_t colliders(double x, double z, double r, Collider* out, int32_t cap) const override { const int32_t n = w.colliders(x, z, r, out, cap); if (on) std::printf("C %.17g %.17g %.17g %d\n", x, z, r, n); return n; } bool ready(double x, double z, double r) const override { return w.ready(x, z, r); } Bounds bounds() const override { return w.bounds(); } const Kicker* kickers(int32_t& n) const override { return w.kickers(n); } const Pipe* pipe() const override { return w.pipe(); } };
int replay(const World& W0) {
  Traced W(W0); Flight junk; { double* p = reinterpret_cast<double*>(&junk); for (size_t i = 0; i < sizeof(Flight) / 8; i++) p[i] = 1e9; } static Profile junkP; { double* p = reinterpret_cast<double*>(&junkP); for (size_t i = 0; i < sizeof(Profile) / 8; i++) p[i] = 1e9; } long tr = -1, ts = -1; if (const char* e = std::getenv("SBTRACE")) std::sscanf(e, "%ld %ld", &tr, &ts);
#ifdef _WIN32
  _setmode(_fileno(stdin), _O_BINARY);
#endif
  { Names f; State s; visit(f, s); }
  std::setvbuf(stdout, nullptr, _IOLBF, 1 << 16);   std::unique_ptr<Core> one(new Core(W)); std::unique_ptr<Sim> frs(new Sim(W)); Core* const fr = &frs->core(); std::unique_ptr<Pilot> pilot; std::unique_ptr<Rules> rule; std::vector<Event> heard; long frames = 0, ruleBad = 0; long views = 0, viewBad = 0, asked = 0, pilotBad = 0; Full f; std::vector<Ev> evs; long run = -1, runStep = 0, calls = 0, freeOk = 0, runs = 0; bool alive = false, loaded = false; double drift = 0; long prints = 0; std::string evFirst; if (const char* e = std::getenv("SBPACK")) packTo = std::fopen(e, "wb");
  int held = 0; const auto flush = [&]() { if (packTo && held) { std::fputc(held, packTo); std::fwrite(taken.data(), 1, taken.size(), packTo); } taken.clear(); held = 0; }; std::map<std::string, long> evKinds;
  long extraN = 0, lostEnd = 0, taught = 0, taughtBad = 0; School school; Lessons lessons; int32_t openCourse = -1; int32_t openLine = -1, openAct = -1; std::map<int32_t, long> voids; bool spilled = false; const auto endRun = [&]() { if (run >= 0 && alive) freeOk++; spilled = spilled || (rule && rule->overflowed()) || (pilot && pilot->overflowed()); };
  bool known = false; for (;;) {
    flush(); int op = std::getchar(); if (op == EOF) break; held = op;
    if (op == 'F') { const double v = in1(); if (v != kStream) { std::printf("stream format %g, this build reads %g\n", v, kStream); return 2; } known = true; continue; }
    if (!known) { std::printf("stream has no format number, this build reads %g\n", kStream); return 2; }
    if (op == 'R') { // 新的一段：流派、辅助档、左右脚、动作设置、完整状态
      endRun(); run = static_cast<long>(in1()); runs++; runStep = 0; alive = loaded = true; for (Core* c : {one.get(), fr}) { c->ringN = c->ringAt = 0; c->evN = 0; c->hasLook = false; }
      const double st = in1(), as = in1(), goofy = in1(); double w[5]; for (double& v : w) v = in1(); MoveSet M; M.on = in1() != 0; M.scout = in1() != 0; for (int i = 0; i < kMoveCount; i++) { M.owned[i] = in1() != 0; M.fav[i] = in1() != 0; M.off[i] = in1() != 0; M.fresh[i] = in1() != 0; } for (int32_t& v : M.more) v = static_cast<int32_t>(in1());
      readFull(f, names.size()); for (Core* c : {one.get(), fr}) { c->style = static_cast<int32_t>(st); c->assist = static_cast<int32_t>(as); c->P.goofy = goofy != 0; c->tune(); c->weather.windX = w[0]; c->weather.windZ = w[1]; c->weather.gust = w[2]; c->weather.tempC = w[3]; c->weather.freshSnow = w[4]; c->moves = M; c->acc = 0; c->LP = Flight{}; c->hopT = 0; c->profOn = false; c->prof = Profile{}; apply(*c, f); }
      one->ringN = 0; rule.reset(new Rules(W)); school = School{}; lessons = Lessons{}; openCourse = -1; openLine = openAct = -1; rule->setGoofy(goofy != 0); heard.clear(); continue;
    }
    if (op == 'P') { // 自动滑行：半径、限速、每次展开数、是不是线路，然后是点
      PilotOptions o; o.radius = in1(); o.speed = in1(); o.budget = static_cast<int32_t>(in1()); const bool route = in1() != 0; std::vector<double> g; readN(g, 2); std::vector<Vec3> p; for (size_t i = 0; i + 1 < g.size(); i += 2) p.push_back(V(g[i], 0, g[i + 1])); if (!pilot || o.radius >= 0) pilot.reset(new Pilot(*frs, o)); if (route) pilot->setRoute(p.data(), static_cast<int32_t>(p.size())); else pilot->setTarget(p[0].x, p[0].z); continue;
    }
    if (op == 'Q') { // 问一次，和网页版给的比：打舵、下蹲、刹车、蹬、交互、到了没、路线折点数、重找次数、预计用时
      double w[9]; for (double& v : w) v = in1(); if (!alive || !pilot) continue; const Input& i = pilot->input(); const double (*pts)[2]; const double g[9] = {i.steer, i.crouch, i.brake, i.push, i.interact ? 1.0 : 0.0, pilot->arrived() ? 1.0 : 0.0, static_cast<double>(pilot->path(pts)), static_cast<double>(pilot->replans()), pilot->planTime()}; asked++; for (int k = 0; k < 9; k++) if (!same(g[k], w[k])) { if (pilotBad++ < 10) std::printf("  pilot: run %ld step %ld item %d got %.17g want %.17g\n", run, runStep, k, g[k], w[k]); break; }
      continue;
    }
    if (op == 'K') { // 课：0 开始、1 开始计步、2 退课、3 打开过地图或换过视角
      const int what = static_cast<int>(in1()), arg = static_cast<int>(in1()); if (what == 0) school.start(static_cast<Course>(arg)); if (what == 1) school.begin(); if (what == 2) school.quit(); if (what == 3) lessons.opened(static_cast<Lesson>(arg)); continue;
    }
    if (op == 'W') { // 课或上手提示走一帧：事件和状态都比
      const bool on = in1() != 0; LessonInfo I; I.justFound = in1() != 0; I.found = static_cast<int32_t>(in1()); I.nearLift = in1() != 0; I.busy = in1() != 0; Input q; readInput(q); struct Lv { int kind; std::vector<double> v; }; std::vector<Lv> w; const int ne = static_cast<int>(in1()); for (int i = 0; i < ne; i++) { Lv e; e.kind = static_cast<int>(in1()); readN(e.v, 1); w.push_back(e); }
      std::vector<double> ws, gs; readN(ws, 1); if (!alive) { heard.clear(); continue; } static View o; frs->view(o); const Event* e = heard.empty() ? nullptr : heard.data(); const int32_t n = static_cast<int32_t>(heard.size()); std::vector<Lv> g; std::string bad; char b[200]; if (on != school.on()) bad = "one side is in class, the other is not";
      if (on) school.update(1.0 / 60, o, q, e, n); else lessons.update(1.0 / 60, o, q, e, n, I);
      for (int32_t i = 0; i < school.eventCount(); i++) { const SchoolEvent& s = school.event(i); const int32_t c = static_cast<int32_t>(s.v[0]); if (s.kind == SchoolEventKind::Start) { if (openCourse >= 0) lostEnd++; openCourse = c; } if (s.kind == SchoolEventKind::Done || s.kind == SchoolEventKind::Quit) { if (openCourse != c) lostEnd++; openCourse = -1; } if (s.kind != SchoolEventKind::Start && s.kind != SchoolEventKind::Begin && s.kind != SchoolEventKind::Quit) g.push_back({static_cast<int>(s.kind), std::vector<double>(s.v, s.v + s.n)}); }
      if (school.on() != (openCourse >= 0)) lostEnd++;
      for (int32_t i = 0; i < lessons.eventCount(); i++) { const LessonEvent& s = lessons.event(i); if (s.kind != LessonEventKind::Done || s.v[1] != 0) g.push_back({static_cast<int>(s.kind), std::vector<double>(s.v, s.v + s.n)}); } school.clearEvents(); lessons.clearEvents(); heard.clear();
      { const SchoolState& s = school.state(); const auto f1 = [](bool x) { return x ? 1.0 : 0.0; }; const double v[19] = {f1(s.on), f1(s.wait), double(s.course), double(s.i), f1(s.good), double(s.tries), double(s.fix), s.t, s.fell, s.idle, f1(s.hasFrom), s.hasFrom ? s.fromX : 0, s.hasFrom ? s.fromZ : 0, s.left, s.right, s.brake, s.w, f1(s.popped), f1(s.offBoard)}; for (const double x : v) gs.push_back(s.on ? x : 0); }
      { const LessonsState& s = lessons.state(); const double v[14] = {double(s.now), s.now >= 0 ? s.nowT : 0, s.gap, s.rode, s.slow, s.hiked, s.sinceCrash, s.sinceFind, s.steer, s.brake, s.crouch, s.push, double(s.crashed), s.popped ? 1.0 : 0}; for (const double x : v) gs.push_back(x); for (int i = 0; i < kLessonCount; i++) { gs.push_back(s.done[i] ? 1 : 0); gs.push_back(s.tries[i]); } }
      if (bad.empty() && g.size() != w.size()) { std::snprintf(b, sizeof b, "%d events, want %d", static_cast<int>(g.size()), ne); bad = b; } for (size_t i = 0; i < g.size() && bad.empty(); i++) { bool ok = g[i].kind == w[i].kind && g[i].v.size() == w[i].v.size(); for (size_t k = 0; ok && k < g[i].v.size(); k++) ok = w[i].v[k] == kSkip || same(g[i].v[k], w[i].v[k]); if (!ok) { std::snprintf(b, sizeof b, "event %d kind %d, want %d", static_cast<int>(i), g[i].kind, w[i].kind); bad = b; } }
      if (bad.empty() && gs.size() != ws.size()) bad = "state length"; for (size_t k = 0; k < gs.size() && bad.empty(); k++) if (!same(gs[k], ws[k])) { std::snprintf(b, sizeof b, "state item %d got %.17g want %.17g", static_cast<int>(k), gs[k], ws[k]); bad = b; } taught++; if (!bad.empty() && taughtBad++ < 12) std::printf("  school: run %ld step %ld: %s\n", run, runStep, bad.c_str()); continue;
    }
    if (op == 'B') { const int32_t id = static_cast<int32_t>(in1()); const bool at = in1() != 0; double xz[2] = {in1(), 0}; xz[1] = in1(); const bool had = in1() != 0; const double bt = in1(), bs = in1(), bm = in1(); if (alive) { rule->setBest(id, had, bt, bs, bm); static View o; frs->view(o); rule->start(id, o, at ? xz : nullptr); } continue; } // 开始一个活动
    if (op == 'G') { // 规则走一帧：事件和状态都比
      const bool bowl = in1() != 0; const int ne = static_cast<int>(in1()); struct Rv { double kind, t, named, zh, en; std::vector<double> v; }; std::vector<Rv> w; for (int i = 0; i < ne; i++) { Rv e; e.kind = in1(); e.t = in1(); e.named = in1(); e.zh = in1(); e.en = in1(); readN(e.v, 1); w.push_back(e); } std::vector<double> ws, gs; readN(ws, 1); if (!alive) continue;
      static View o; frs->view(o); rule->update(1.0 / 60, o, heard.data(), static_cast<int32_t>(heard.size()), bowl); heard.clear(); frames++; std::string bad; char b[240]; const auto say = [&](const char* form, auto... a) { if (bad.empty()) { std::snprintf(b, sizeof b, form, a...); bad = b; } };
      static GameEvent mine[256]; int32_t mn = 0; for (int32_t i = 0; i < rule->eventCount(); i++) if (rule->event(i).kind <= GameEventKind::LineDone) mine[mn++] = rule->event(i); else extraN++; /* 网页版没有的几种不比 */
      for (int32_t i = 0; i < rule->eventCount(); i++) { const GameEvent& e = rule->event(i); const int32_t id = static_cast<int32_t>(e.v[0]); /* 认定过的线路、开始过的活动都要有个结束的事件 */ if (e.kind == GameEventKind::LineOn) { if (openLine >= 0) lostEnd++; openLine = id; } if (e.kind == GameEventKind::LineVoid || (e.kind == GameEventKind::LineDone && id == openLine)) { if (openLine != id) lostEnd++; openLine = -1; if (e.kind == GameEventKind::LineVoid) voids[static_cast<int32_t>(e.v[1])]++; } if (e.kind == GameEventKind::Ready) { if (openAct >= 0) lostEnd++; openAct = id; } if (e.kind == GameEventKind::Result || e.kind == GameEventKind::Abort) { if (openAct != id) lostEnd++; openAct = -1; } }
      { static GameView now; rule->view(now); if (now.line != openLine || now.lineRun.on != (openLine >= 0) || (now.run.on ? now.run.id : -1) != openAct) { lostEnd++; openLine = now.line; openAct = now.run.on ? now.run.id : -1; } }
      if (mn != ne) { say("%d events, want %d (last got %d, want %g)", mn, ne, mn ? static_cast<int>(mine[mn - 1].kind) : -1, ne ? w.back().kind : -1.0); } else for (int i = 0; i < ne; i++) { const GameEvent& e = mine[i]; const Rv& q = w[static_cast<size_t>(i)]; if (static_cast<double>(e.kind) != q.kind || !same(e.t, q.t) || static_cast<size_t>(e.n) != q.v.size()) { say("event %d kind %d n %d t %.17g want %g %zu %.17g", i, static_cast<int>(e.kind), e.n, e.t, q.kind, q.v.size(), q.t); break; } for (int j = 0; j < e.n; j++) if (q.v[static_cast<size_t>(j)] != kSkip && !same(e.v[j], q.v[static_cast<size_t>(j)])) say("event kind %d v[%d] got %.17g want %.17g", static_cast<int>(e.kind), j, e.v[j], q.v[static_cast<size_t>(j)]); if (q.named != 0 && (hashOf(e.name, false) != q.zh || hashOf(e.name, true) != q.en)) { char t[96]; trickText(e.name, true, t, 96); say("name of kind %d: %s", static_cast<int>(e.kind), t); } }
      ruleFlat(*rule, gs); if (gs.size() != ws.size()) say("state %zu want %zu", gs.size(), ws.size()); else for (size_t k = 0; k < gs.size(); k++) if (!same(gs[k], ws[k])) say("state item %zu got %.17g want %.17g", k, gs[k], ws[k]);
      if (!bad.empty() && ruleBad++ < 12) std::printf("  rules: run %ld step %ld: %s\n", run, runStep, bad.c_str()); rule->clearEvents(); double x = 0, z = 0; const bool has = rule->target(x, z); for (Core* c : {one.get(), fr}) { c->hasLook = has; c->lookX = x; c->lookZ = z; } continue;
    }
    if (op == 'V') { // 公开状态
      std::vector<double> w, g; readN(w, 1); if (packTo && runStep % 120 != 1) { held = 0; taken.clear(); } if (!alive) continue; static View o; frs->view(o); viewFlat(o, g); views++; if (g.size() != w.size()) { if (viewBad++ < 3) std::printf("  view: %zu items, want %zu\n", g.size(), w.size()); continue; }
      for (size_t k = 0; k < g.size(); k++) if (!same(g[k], w[k])) { if (viewBad++ < 10) std::printf("  view: run %ld step %ld mode %d item %zu got %.17g want %.17g\n", run, runStep, static_cast<int>(o.mode), k, g[k], w[k]); break; }
      continue;
    }
    if (op == 'A') { // 外部调用：换流派、上下缆车、外力摔倒、回安全点、倒带、结束
      const int what = static_cast<int>(in1()); std::vector<double> g; readN(g, 1); readFull(f, names.size()); const int ne = static_cast<int>(in1()); evs.clear(); for (int i = 0; i < ne; i++) { Ev e; e.kind = in1(); e.t = in1(); const int n = static_cast<int>(in1()); for (int j = 0; j < n; j++) e.v.push_back(in1()); evs.push_back(e); }
      if (!loaded) { one->S = fr->S; one->close = fr->close; one->safeN = fr->safeN; for (int i = 0; i < fr->safeN; i++) one->safe[i] = fr->safe[i]; one->wx = fr->wx; loaded = alive; } // 前面只有指纹：先从自己滑的那个接过状态，换流派、摔倒这些要看当时的状态
      for (Core* c : {one.get(), fr}) { c->evN = 0; const bool was = c == fr ? alive : loaded;
        if (what == 0) c->setStyle(static_cast<int32_t>(g[0]), g[1] != 0); else if (what == 1) { std::vector<Vec3> p; for (size_t i = 3; i + 2 < g.size(); i += 3) p.push_back(V(g[i], g[i + 1], g[i + 2])); const Board b = c->boardLift(static_cast<int32_t>(g[0]), p.data(), static_cast<int32_t>(p.size()), g[1], g[2]); if (b == Board::TooLong || b == Board::BadLine) { std::printf("  lift line refused: %d points\n", static_cast<int>(p.size())); badSteps++; } } else if (what == 2) c->exitLift(g[0] != 0); else if (what == 3) c->crash(static_cast<Cause>(static_cast<int>(g[0])), g[2], c->S.v, static_cast<Cause>(static_cast<int>(g[1]))); else if (what == 4) c->toSafePoint(static_cast<int32_t>(g[0])); else if (what == 5) { if (c == fr) c->rewind(g[0]); else { c->evN = 0; continue; } } else if (what == 7) { CourseSpot q; q.x = g[0]; q.z = g[1]; q.yaw = g[2]; q.speed = g[3]; placeCourse(*c, q, static_cast<int32_t>(g[4])); } else if (what == 8) { c->lesson = g[0] != 0; c->inRun = g[1] != 0; c->crowded = g[2] != 0; } else if (what == 9) { const double v[6] = {g[0], g[1], g[2], g[3], g[4], g[5]}; c->setAuto(v); } else if (what == 6) { c->hasLook = g[0] != 0; c->lookX = g[1]; c->lookZ = g[2]; }
        c->posed(); std::string w1; const long k = diff(*c, f, nullptr, &w1); const std::string e1 = evDiff(*c, 0, evs); if (was && (k || !e1.empty())) { std::printf("  call %d (%s) run %ld step %ld: %s %s\n", what, c == fr ? "free" : "one", run, runStep, w1.c_str(), e1.c_str()); badSteps++; if (c == fr) alive = false; } if (c == fr) heard.insert(heard.end(), c->ev, c->ev + c->evN); }
      apply(*one, f); loaded = true; if (!alive) apply(*fr, f); calls++; continue;
    }
    if (op != 'S' && op != 'H') { std::printf("bad op %d\n", op); return 2; }
    Input in; readInput(in); const size_t cutA = taken.size(); if (op == 'S') readFull(f, names.size()); const size_t cutB = taken.size(); const int ne = static_cast<int>(in1()); evs.clear(); for (int i = 0; i < ne; i++) { Ev e; e.kind = in1(); e.t = in1(); const int n = static_cast<int>(in1()); for (int j = 0; j < n; j++) e.v.push_back(in1()); evs.push_back(e); }
    steps++; runStep++;
    if (op == 'H') { // 只有指纹：从头自己滑的那个走一步，指纹和事件要一样
      uint64_t want = 0; if (take(&want, 8, 1) != 1) { std::printf("stream ended early\n"); return 2; } loaded = false; fr->evN = 0; fr->sub(fr->P.step, in); fr->posed(); heard.insert(heard.end(), fr->ev, fr->ev + fr->evN); prints++;
      if (alive) { const std::string e2 = evDiff(*fr, 0, evs); if (printOf(*fr) != want || !e2.empty()) { alive = false; std::printf("  free: run %ld leaves at step %ld: %s\n", run, runStep, e2.empty() ? "state print differs" : e2.c_str()); } } continue;
    }
    if (loaded) { one->evN = 0; one->LP = one->LQ = junk; one->prof = junkP; one->profOn = false; one->hopT = 1e9; /* 工作区每步弄脏，证明状态是完整的 */ W.on = run == tr && runStep == ts; one->sub(one->P.step, in); one->posed(); W.on = false; std::string why; long b = diff(*one, f, &table1, &why); const std::string ed = evDiff(*one, 0, evs); if (!ed.empty()) { evBad++; if (evFirst.empty()) evFirst = "run " + std::to_string(run) + " step " + std::to_string(runStep) + ": " + ed; }
    if (b || !ed.empty()) { badSteps++; if (badSteps <= 25) std::printf("  one: run %ld step %ld t %.4f mode %d: %ld fields, %s %s\n", run, runStep, f.s[2], static_cast<int>(f.s[0]), b, why.c_str(), ed.c_str()); }
    { const State& S = one->S; const Compare q{f.s.data(), &names, {}, 0}; (void)q; static int ip = -1, iv = -1, ia = -1; if (ip < 0) for (size_t i = 0; i < names.size(); i++) { if (names[i] == "p.x") ip = static_cast<int>(i); if (names[i] == "v.x") iv = static_cast<int>(i); if (names[i] == "th") ia = static_cast<int>(i); } const double* w = f.s.data(); posErr = std::max(posErr, jhypot(S.p.x - w[ip], S.p.y - w[ip + 1], S.p.z - w[ip + 2])); velErr = std::max(velErr, jhypot(S.v.x - w[iv], S.v.y - w[iv + 1], S.v.z - w[iv + 2])); angErr = std::max(angErr, std::fabs(S.th - w[ia])); } }
    apply(*one, f); loaded = true;
    { fr->evN = 0; fr->sub(fr->P.step, in); fr->posed(); heard.insert(heard.end(), fr->ev, fr->ev + fr->evN); std::string w2; const long k = diff(*fr, f, nullptr, &w2); const std::string e2 = evDiff(*fr, 0, evs); if (alive && (k || !e2.empty())) { alive = false; std::printf("  free: run %ld leaves at step %ld: %s %s\n", run, runStep, w2.c_str(), e2.c_str()); }
      if (!alive) { drift = std::max(drift, jhypot(fr->S.p.x - one->S.p.x, fr->S.p.y - one->S.p.y, fr->S.p.z - one->S.p.z)); apply(*fr, f); } } // 走散以后每遇到完整状态就重新对齐，量这一小段差多远
    if (packTo && runStep % 120 > 1) { held = 'H'; taken.erase(taken.begin() + static_cast<std::ptrdiff_t>(cutA), taken.begin() + static_cast<std::ptrdiff_t>(cutB)); const uint64_t h = printOf(*fr); const unsigned char* p = reinterpret_cast<const unsigned char*>(&h); taken.insert(taken.end(), p, p + 8); }
  }
  const auto over = [&]() { return one->overflow || fr->overflow || (pilot && pilot->overflowed()) || (rule && rule->overflowed()); }; if (packTo) std::fclose(packTo); endRun(); const bool overflow = spilled || over();
#ifdef SBCORE_PEAKS
  Peak::print();
#endif
  if (prints) std::printf("state prints checked %ld\n", prints); if (freeOk != runs) std::printf("after leaving, worst distance before the next full state: %.3g m\n", drift); if (!table1.empty()) { std::vector<std::pair<std::string, Stat>> v(table1.begin(), table1.end()); std::sort(v.begin(), v.end(), [](const auto& a, const auto& b) { return a.second.n > b.second.n; }); std::printf("fields that differ after one step:\n"); int k = 0; for (const auto& e : v) { if (k++ > 40) break; std::printf("  %-22s %7ld times, worst %.3g, first at step %ld got %.17g want %.17g\n", e.first.c_str(), e.second.n, e.second.worst, e.second.first, e.second.got, e.second.want); } }
  if (taught) std::printf("school compared %ld frames, %ld differ; courses without an ending event: %ld\n", taught, taughtBad, lostEnd);
  if (frames && ruleBad + frames > 0) std::printf("rules compared %ld frames, %ld differ\n", frames, ruleBad); std::printf("public view compared %ld times, %ld differ\n", views, viewBad); if (asked) std::printf("pilot asked %ld times, %ld differ\n", asked, pilotBad); std::printf("runs %ld, calls %ld, steps %ld; one-step: %ld steps differ, %ld with event differences%s%s; worst pos %.3g vel %.3g edge %.3g; free runs identical to the end: %ld of %ld; overflow %d\n", runs, calls, steps, badSteps, evBad, evFirst.empty() ? "" : ", first ", evFirst.c_str(), posErr, velErr, angErr, freeOk, runs, overflow); if (extraN) { std::printf("events only here: %ld; ended without an event: %ld; lines void by reason:", extraN, lostEnd); for (const auto& q : voids) std::printf(" %d:%ld", q.first, q.second); std::printf("\n"); }
  return overflow || lostEnd || taughtBad || school.overflowed() || lessons.overflowed() || badSteps || pilotBad || viewBad || ruleBad || freeOk != runs;
}
