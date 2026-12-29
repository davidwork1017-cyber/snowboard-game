/* 撞上障碍摔倒后的起身、防护网的自检，只用公开接口，在一块均匀的坡上做：
   几秒能滑、按键不改变快慢；网不穿不弹、陷多深；开关；陷在网里时存档、倒带接得上。 */
#include "sbcore/sbcore.h"
#include <cmath>
#include <cstdio>
#include <cstring>
#include <memory>
#include <vector>
using namespace sbcore;
namespace {
struct Slope : World {
  double g; std::vector<Collider> list; explicit Slope(double deg) : g(std::tan(deg * kDeg)) {}
  void sample(double, double z, HeightGrad& o) const override { o = HeightGrad{}; o.h = g * z; o.gz = g; }
  void surface(double, double, Surface& o) const override { o = Surface{}; o.kind = SurfKind::Groomed; o.hardness = 0.65; }
  int32_t colliders(double x, double z, double r, Collider* out, int32_t cap) const override { int32_t n = 0; for (const Collider& c : list) if (n < cap && jhypot(c.x - x, c.z - z) < r + c.r) out[n++] = c; return n; }
  void add(ColliderKind k, double x, double z, double r) { Collider c; c.x = x; c.z = z; c.r = r; c.h = k == ColliderKind::Net ? 2 : 9; c.top = height(x, z) + c.h; c.kind = k; list.push_back(c); }
  void net(double gap, double z) { for (double x = -30; x <= 30; x += gap) add(ColliderKind::Net, x, z, 0.4); }
};
struct Run { double ride = -1, deep = 0, back = 0, lowZ = 1e9, still = -1; bool fell = false; Event e; View v; double prog = 0; bool order = true; };
/* 朝 -z 冲过去；撞上以后按 in，滑起来以后再走 more 秒 */
Run go(const World& W, double v, bool on, const Input& in, Assist a, double more) {
  std::unique_ptr<Sim> s(new Sim(W)); std::unique_ptr<View> o(new View); Run r; s->setAssist(a); s->setHitFall(on); s->reset(0, 0, 0, v); s->start(v); s->clearEvents(); double hit = -1; Mode was = Mode::Ride;
  for (int32_t k = 0; k < 240 * 14; k++) { const double t = k * kStep; s->step(hit >= 0 ? in : Input{}); for (int32_t i = 0; i < s->eventCount(); i++) if (s->event(i).kind == EventKind::Crash && hit < 0) { hit = t; r.fell = true; r.e = s->event(i); } s->clearEvents(); s->view(*o); r.deep = std::fmax(r.deep, o->netDepth); if (o->mode != Mode::Getup && o->hit.on) r.back = std::fmax(r.back, o->vel.z); r.lowZ = std::fmin(r.lowZ, o->pos.z); if (o->mode == Mode::Getup) { r.order = r.order && o->upT >= r.prog; r.prog = o->upT; } if (was == Mode::Getup && o->mode == Mode::Ride && r.ride < 0) r.ride = t - hit; was = o->mode; if (r.ride >= 0 && t > hit + r.ride + more) break; if (hit < 0 && t > 3) break; }
  r.v = *o; return r;
}
bool sameState(const Sim& a, const Sim& b) { View* v = new View[2]; std::memset(static_cast<void*>(v), 0, 2 * sizeof(View)); a.view(v[0]); b.view(v[1]); const bool ok = v[0].pos.x == v[1].pos.x && v[0].pos.z == v[1].pos.z && v[0].vel.x == v[1].vel.x && v[0].vel.z == v[1].vel.z && v[0].netDepth == v[1].netDepth && v[0].upT == v[1].upT && v[0].com.y == v[1].com.y && v[0].mode == v[1].mode && v[0].quat.x == v[1].quat.x; delete[] v; return ok; }
} // namespace
int selfHitFall() {
  int fails = 0; const auto expect = [&](bool ok, const char* what) { std::printf("%s %s\n", ok ? "ok  " : "FAIL", what); fails += !ok; };
  { bool ok = true, same = true, ev = true; for (const double deg : {6.0, 12.0}) for (const double v : {10.0, 15.0}) { Slope W(deg); W.add(ColliderKind::Tree, 0, -3, 0.3); const Run a = go(W, v, true, Input{}, Assist::Standard, 0); ok = ok && a.fell && a.ride >= 2 && a.ride <= 2.5 && a.order && a.prog > 0.98; Input i; i.steer = 1; i.jump = true; i.push = 1; i.act = 1; const Run b = go(W, v, true, i, Assist::Standard, 0); same = same && b.ride == a.ride; ev = ev && a.e.n == 13 && a.e.v[9] == static_cast<double>(static_cast<int32_t>(Cause::Tree)) && a.e.v[11] > 0.9 && a.e.v[12] > 5 && a.v.hit.on && a.v.hit.fell && a.v.hit.kind == Cause::Tree && a.v.hit.v == a.e.v[12]; }
    Slope W(32); W.add(ColliderKind::Tree, 0, -3, 0.3); const Run c = go(W, 14, true, Input{}, Assist::Standard, 0); ok = ok && c.fell && c.ride >= 2 && c.ride <= 3.02; expect(ok, "after a crash into a tree the rider is back in 2 to 2.5 s, 3 s at most on a steep slope"); expect(same, "keys do not change how long that takes"); expect(ev, "crash event and view name the obstacle, the direction and the speed"); }
  { bool in = true, off = true; for (const double gap : {0.4, 0.8}) for (const double v : {3.0, 6.0, 12.0, 18.0}) { Slope W(8); W.net(gap, -4); const Run a = go(W, v, true, Input{}, Assist::Standard, 1); in = in && a.v.hit.on && a.v.hit.kind == Cause::Net && a.deep > 0.1 && a.deep <= 1.2 + 1e-9 && a.back < 0.5 && a.lowZ > -4 + 0.67 - 1.3; const Run b = go(W, v, false, Input{}, Assist::Standard, 1), c = go(W, v, true, Input{}, Assist::Real, 1); off = off && b.deep == 0 && c.deep == 0; } expect(in, "a net stops the rider within 1.2 m, without a bounce and without letting them through"); expect(off, "switched off or in Real, the net is as hard as before"); }
  { Slope W(8); W.net(0.8, -4); std::unique_ptr<Sim> a(new Sim(W)), b(new Sim(W)); std::unique_ptr<Snapshot> s(new Snapshot); a->setAssist(Assist::Standard); a->reset(0, 0, 0, 12); a->start(12); bool ok = true, deep = false; std::unique_ptr<View> v(new View); for (int32_t k = 0; k < 240 * 5; k++) { a->step(Input{}); if (k % 60 == 10) { a->save(*s); b->load(*s); a->view(*v); deep = deep || v->netDepth > 0.3; } else if (k > 10) { b->step(Input{}); ok = ok && sameState(*a, *b); } } a->view(*v); const double got = a->rewind(v->time - 1.0); a->view(*v); expect(ok && deep, "saved while hanging in the net, loaded into another Sim: identical from there"); expect(got > 0 && !a->overflowed(), "rewind into the net works"); }
  return fails;
}
