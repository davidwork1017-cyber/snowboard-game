/* 不靠网页版也能查的几件事：每步不分配内存、存取后接着滑不走样、按帧推进和一步步走一样、
   只读查询能多线程、公开状态里没有非数。只用公开接口。 */
#include "sbcore/pilot.h"
#include "sbcore/rules.h"
#include "visit.h"
#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <new>
#include <thread>
#include <vector>
using namespace sbcore;

static std::atomic<long> g_news{0};
void* operator new(size_t n) { g_news++; void* p = std::malloc(n ? n : 1); if (!p) std::abort(); return p; }
void* operator new(size_t n, const std::nothrow_t&) noexcept { g_news++; return std::malloc(n ? n : 1); }
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, size_t) noexcept { std::free(p); }

namespace {
struct Dice { uint32_t q; double next() { q = q * 1664525u + 1013904223u; return q / 4294967296.0; } };
struct Hash { uint64_t h = 1469598103934665603ull; template <class V> void leaf(const char*, V& v, int32_t) { double d = static_cast<double>(v); uint64_t u; std::memcpy(&u, &d, 8); h = (h ^ u) * 1099511628211ull; } void enter(const char*, int32_t) {} void leave() {} };
uint64_t hashOf(const State& s) { State c = s; Hash f; visit(f, c); return f.h; }
void control(Dice& r, Input& i, int t, const State& s) { if (t % 45) return; i = Input{}; i.steer = r.next() < 0.4 ? 0 : r.next() * 2 - 1; i.push = r.next() < 0.6; i.jump = r.next() < 0.3; i.spin = r.next() < 0.2 ? r.next() * 2 - 1 : 0; i.brake = r.next() < 0.1 ? 1 : 0; i.act = s.mo.offerN && r.next() < 0.7 ? 1 + (r.next() < 0.5) : 0; i.walk = r.next() < 0.015; i.grab = r.next() < 0.2 ? 1 + static_cast<int>(r.next() * 5) : 0; i.analog = true; if (r.next() < 0.5) { i.hasMove = true; i.moveX = r.next() - 0.5; i.moveZ = -1; } }
int fails = 0; void expect(bool ok, const char* what) { std::printf("%s %s\n", ok ? "ok  " : "FAIL", what); if (!ok) fails++; }
bool fin(const View& v) { const double a[] = {v.pos.x, v.pos.y, v.pos.z, v.vel.x, v.vel.y, v.vel.z, v.quat.x, v.quat.y, v.quat.z, v.quat.w, v.com.x, v.com.y, v.com.z, v.normal.x, v.normal.y, v.edge, v.slip, v.carve, v.leanFore, v.leanSide, v.compress, v.gForce, v.speed, v.lookYaw, v.lookPitch, v.sprayRate, v.sprayDir.x, v.balance, v.nose, v.tail, v.toe, v.heel, v.upT, v.move.phase}; for (double d : a) if (!std::isfinite(d)) return false; return true; }
} // namespace

int selfRules(const World& W); int selfFormat(const World& W); int selfSchool(const World& W); int selfSpot(const World& W); int selfHitFall();
int testSelf(const World& W) {
  bool owned[kMoveCount]; for (bool& b : owned) b = true; MoveChoice all; all.owned = owned; all.scout = true; const double at[][2] = {{0, 0}, {900, -1200}, {-1500, 700}, {2200, 300}, {-600, -2400}, {1700, 1900}};
  { // 内存、时间、有限值
    Sim s(W); long worst = 0, steps = 0; bool finite = true; double us = 0; static Frame f; for (int k = 0; k < 6; k++) { s.reset(at[k][0], at[k][1], 3.0); s.setStyle(static_cast<Style>(k % 4), true); s.setAssist(static_cast<Assist>(k % 3)); s.setMoves(all); s.start(5); Dice r{static_cast<uint32_t>(k + 1)}; Input i; for (int t = 0; t < 240 * 60; t++) { control(r, i, t, s.state()); const long n0 = g_news; const auto c0 = std::chrono::steady_clock::now(); s.step(i); us += std::chrono::duration<double, std::micro>(std::chrono::steady_clock::now() - c0).count(); if (t % 4 == 0) s.view(f.cur); if (t == 5000) s.rewind(3); const long d = g_news - n0; if (d > worst) worst = d; steps++; if (t % 4 == 0) finite = finite && fin(f.cur); s.clearEvents(); } }
    expect(worst == 0, "no allocation in step, view, rewind"); expect(finite, "view has only finite numbers"); expect(!s.overflowed(), "no collider query overflowed"); std::printf("     %.1f us per step on average over %ld steps; sizes: State %zu, Snapshot %zu, View %zu bytes\n", us / steps, steps, sizeof(State), sizeof(Snapshot), sizeof(View)); }
  { // 存取
    std::unique_ptr<Snapshot> snap(new Snapshot), again(new Snapshot); bool same = true; int n = 0; for (int k = 0; k < 6; k++) { Sim a(W), b(W); a.reset(at[k][0], at[k][1], 3.0); a.setStyle(static_cast<Style>(k % 4), true); a.setAssist(static_cast<Assist>(k % 3)); a.setMoves(all); a.start(5); Dice r{static_cast<uint32_t>(k + 21)}; Input i; bool on = false; for (int t = 0; t < 240 * 40; t++) { control(r, i, t, a.state()); if (t % 1111 == 500) { a.save(*snap); b.load(*snap); b.save(*again); on = true; n++; same = same && hashOf(snap->S) == hashOf(again->S); } a.step(i); if (on) { b.step(i); if (hashOf(a.state()) != hashOf(b.state())) { same = false; on = false; } } a.clearEvents(); b.clearEvents(); } }
    std::printf("     %d saves\n", n); expect(same, "save, load into another Sim, keep riding: identical"); }
  { // 自动滑行和规则：建好以后不分配；规则状态存取后结果一样
    long worst = 0, frames = 0; bool same = true; std::unique_ptr<Frame> f(new Frame); std::unique_ptr<GameView> ga(new GameView), gb(new GameView); for (int k = 0; k < 4; k++) {
      Sim s(W); const LineDef& L = kLines[k * 4]; s.reset(L.x, L.z, L.yaw, 4.0); s.setMoves(all); s.start(4); Pilot p(s); Rules a(W), b(W); std::vector<unsigned char> mem(a.stateSize()); s.view(f->cur); p.setTarget(L.cps[L.cpN - 1].x, L.cps[L.cpN - 1].z); a.start(a.nearby(L.x, L.z, 1e9), f->cur); bool two = false;
      for (int t = 0; t < 60 * 90; t++) { const long n0 = g_news; const Input& i = p.input(); s.advance(1.0 / 60, i, *f); const Event* e = s.eventCount() ? &s.event(0) : nullptr; a.update(1.0 / 60, f->cur, e, s.eventCount()); if (two) b.update(1.0 / 60, f->cur, e, s.eventCount()); a.view(*ga); a.clearEvents(); b.clearEvents(); s.clearEvents(); const long d = g_news - n0; if (d > worst) worst = d; frames++; if (t == 700) { a.save(mem.data()); b.load(mem.data(), mem.size()); two = true; } if (two) { b.view(*gb); same = same && ga->total == gb->total && ga->points == gb->points && ga->ride.carved == gb->ride.carved && ga->ride.descent == gb->ride.descent && ga->run.time == gb->run.time && ga->line == gb->line; } } }
    expect(worst == 0, "no allocation in pilot, advance and rules"); expect(same, "rules saved, loaded, carried on: identical"); (void)frames; }
  { // 按帧推进
    Sim a(W), b(W); for (Sim* s : {&a, &b}) { s->reset(900, -1200, 3.0); s->setMoves(all); s->start(5); } std::unique_ptr<Frame> f(new Frame); Dice r{5}; long n = 0; bool ok = true, order = true; Input i; for (int t = 0; t < 3000; t++) { i.steer = r.next() * 2 - 1; i.push = 1; i.analog = true; const double dt = t % 7 == 0 ? 0.001 : r.next() * 0.04; const int32_t k = a.advance(dt, i, *f); for (int32_t j = 0; j < k; j++) b.step(i); n += k; ok = ok && hashOf(a.state()) == hashOf(b.state()); order = order && f->alpha >= 0 && f->alpha < 1 && (n == 0 || (f->cur.tick == a.state().tick && (k == 0 || n == 1 || f->cur.tick - f->prev.tick <= 1))); a.clearEvents(); b.clearEvents(); }
    expect(ok, "advance(dt) equals the same number of single steps"); expect(order, "frame holds the last two steps and alpha in [0, 1)"); }
  { // 多线程只读
    const int N = 20000; std::vector<double> want(static_cast<size_t>(N) * 4); const auto ask = [&W](int k, double* o) { Dice r{static_cast<uint32_t>(k) * 77u + 5u}; r.next(); const double x = r.next() * 5600 - 2800, z = r.next() * 5600 - 2800; Collider c[256]; Surface f; Landing l; W.surface(x, z, f); o[0] = W.height(x, z); o[1] = f.depth + static_cast<double>(static_cast<int>(f.kind)); o[2] = W.colliders(x, z, 12, c, 256); Sim::predictLanding(W, {x, o[0] + 4, z}, {3, 2, -9}, l); o[3] = l.has ? l.t + l.x + l.z : -1; }; for (int k = 0; k < N; k++) ask(k, &want[static_cast<size_t>(k) * 4]);
    std::atomic<long> bad{0}; std::vector<std::thread> th; for (int j = 0; j < 8; j++) th.emplace_back([&, j] { for (int k = j; k < N * 4; k += 8) { double o[4]; ask(k % N, o); if (std::memcmp(o, &want[static_cast<size_t>(k % N) * 4], 32)) bad++; } });
    std::unique_ptr<Snapshot> snap(new Snapshot); Sim a(W), b(W); a.reset(0, 0, 3.0); a.setMoves(all); a.start(5); Input i; i.push = 1; for (int t = 0; t < 1200; t++) a.step(i); a.save(*snap); uint64_t ha = 0, hb = 1; std::thread t2([&] { b.load(*snap); b.setRecording(false); for (int t = 0; t < 2400; t++) b.step(i); hb = hashOf(b.state()); }); for (int t = 0; t < 2400; t++) a.step(i); ha = hashOf(a.state()); t2.join(); for (auto& t : th) t.join();
    expect(bad == 0, "8 threads asking the terrain get the same answers"); expect(ha == hb, "a second Sim running ahead on another thread agrees"); }
  { // 滑行中换自动动作的开关，seed 传 0：不重抽，下次 reset 还用上次给的种子
    struct Seq { double t[8]; int32_t id[8]; int n = 0; bool operator==(const Seq& o) const { bool q = n == o.n; for (int k = 0; k < n && q; k++) q = id[k] == o.id[k] && t[k] == o.t[k]; return q; } };
    const auto ride = [&](uint32_t first, bool later) { std::unique_ptr<Sim> s(new Sim(W)); std::unique_ptr<View> v(new View); Seq q; Input i; AutoOptions o; o.often = later; o.seed = first; s->setStyle(Style::Park, true); s->reset(-181, 140, 3.0); s->setMoves(all); s->setAuto(o); s->start(5); for (int t = 0; t < 1200; t++) s->step(i); s->clearEvents(); if (later) { o.often = false; o.seed = 0; s->setAuto(o); }
      s->reset(-181, 140, 3.0); s->start(5); for (int t = 0; t < 240 * 60 && q.n < 8; t++) { s->clearEvents(); s->step(i); for (int32_t k = 0; k < s->eventCount(); k++) if (s->event(k).kind == EventKind::Move && byItself(s->event(k))) { s->view(*v); if (q.n < 8) { q.t[q.n] = v->time; q.id[q.n++] = static_cast<int32_t>(s->event(k).v[0]); } } } return q; };
    const Seq want = ride(4242, false), got = ride(4242, true), base = ride(0, false); expect(want.n > 2 && got == want && !(base == want), "switching auto moves with seed 0 keeps the seed given before, also after reset"); }
  { // 缆车线太长要明说
    std::vector<Vec3> p(static_cast<size_t>(kLiftCap) + 1); for (size_t i = 0; i < p.size(); i++) { p[i].x = static_cast<double>(i) * 3; p[i].z = 0; p[i].y = W.height(p[i].x, 0); } std::unique_ptr<Sim> s(new Sim(W)); s->reset(0, 0, 0); s->start(0); const bool a = s->boardLift(1, p.data(), kLiftCap + 1, 4) == Board::TooLong && s->boardLift(1, p.data(), 1, 4) == Board::BadLine && s->boardLift(1, nullptr, 9, 4) == Board::BadLine && !s->state().lift.has; const bool b = s->boardLift(1, p.data(), kLiftCap, 4) == Board::Ok && s->state().lift.has && s->boardLift(1, p.data(), kLiftCap, 4) == Board::NotNow; expect(a, "a lift line that is too long or too short is refused with the reason"); expect(b, "the longest allowed lift line works, boarding twice is refused"); }
  fails += selfRules(W); fails += selfSchool(W); fails += selfSpot(W); fails += selfHitFall(); fails += selfFormat(W);
  std::printf(fails ? "%d checks failed\n" : "all checks passed\n", fails); return fails != 0;
}
