/* 特技地点的自检：表本身对不对，对准滑过去给不给窗口，上课时不给，活动专用的只在那个活动里出现，倒带跟着回去。 */
#include "sbcore/sbcore.h"
#include <cmath>
#include <cstdio>
#include <cstring>
#include <memory>
using namespace sbcore;
namespace {
struct Pass { int32_t ready = 0, pass = 0, move = -1; double open = 0; bool seen = false, both = false; };
Pass over(const World& W, int32_t id, const Scene& scene, bool rewind) {
  const SpotDef& d = kSpots[id]; std::unique_ptr<Sim> s(new Sim(W)); std::unique_ptr<View> v(new View); bool owned[kMoveCount]; for (bool& b : owned) b = true; MoveChoice c; c.owned = owned; Pass r;
  s->setStyle(Style::Free, true); s->reset(d.x - d.fx * 80, d.z - d.fz * 80, d.yaw); s->setMoves(c); s->setScene(scene); s->start((d.v[0] + d.v[1]) / 2 > 14 ? 5 : 7); s->clearEvents(); bool back = !rewind;
  for (int32_t t = 0; t < 240 * 30 && !r.pass; t++) {
    s->view(*v); const double y = -(v->pos.x - d.x) * d.fz + (v->pos.z - d.z) * d.fx, vy = -v->vel.x * d.fz + v->vel.z * d.fx, u = (v->pos.x - d.x) * d.fx + (v->pos.z - d.z) * d.fz; Input in; in.analog = true; const double k = -(y * 0.25 + vy * 0.35); in.steer = v->mode == Mode::Ride && u < 0 ? (k < -1 ? -1 : k > 1 ? 1 : k) : 0;
    s->step(in); s->view(*v); bool on = false; for (int32_t i = 0; i < v->spots; i++) { r.seen = r.seen || v->spot[i].id == id; if (v->spot[i].id == id && v->spot[i].state == SpotState::Ready) on = true; } if (on) { r.open += 1.0 / 240; r.both = r.both || (scene.lesson && scene.act < 0); }
    for (int32_t i = 0; i < s->eventCount(); i++) { const Event& e = s->event(i); if (e.kind == EventKind::SpotReady && static_cast<int32_t>(e.v[0]) == id) { r.ready++; r.move = static_cast<int32_t>(e.v[1]); } if (e.kind == EventKind::SpotPass && static_cast<int32_t>(e.v[0]) == id) r.pass++; } s->clearEvents();
    if (r.pass && !back) { back = true; r.pass = 0; r.ready = 0; r.open = 0; s->rewind(4); s->clearEvents(); }
  } return r;
}
} // namespace

int selfSpot(const World& W) {
  int fails = 0; const auto expect = [&](bool ok, const char* what) { std::printf("%s %s\n", ok ? "ok  " : "FAIL", what); fails += !ok; };
  { bool ok = kSpotCount > 0 && kSpotCount <= 200, far = true, near = true; for (int32_t i = 0; i < kSpotCount; i++) { const SpotDef& d = kSpots[i]; ok = ok && spotIndex(d.id) == i && !std::strcmp(spotId(i), d.id) && d.all == (d.can[0] | d.can[1] | d.can[2] | d.can[3] | d.glide[0] | d.glide[1] | d.glide[2] | d.glide[3]) && std::fabs(W.height(d.x, d.z) - d.y) < 0.02;
      for (int32_t s = 0; s < 4; s++) { const auto have = d.can[s] ? d.can[s] : d.glide[s]; /* 只能滑出去、不能蹬的，首选动作在 glide 里 */ ok = ok && (d.best[s] < 0 ? have == 0 : (have >> d.best[s] & 1) != 0); } for (int32_t j = 0; j < i; j++) { const double g = std::hypot(d.x - kSpots[j].x, d.z - kSpots[j].z); far = far && g >= (d.act < 0 && kSpots[j].act < 0 ? 150 : 60) - 1e-6; } }
    expect(ok, "spot table: ids, masks and heights agree"); expect(far, "spots keep their distance"); expect(spotIndex("nope") == -1 && spotIndex(nullptr) == -1 && *spotId(-1) == 0, "unknown spot ids are refused");
    for (int32_t m = 0; m < kMoveCount; m++) for (int32_t s = 0; s < 4; s++) { const int32_t i = nearestSpot(m, static_cast<Style>(s), 0, 0); int32_t b = -1; double bd = 1e18; for (int32_t j = 0; j < kSpotCount; j++) { const double g = std::hypot(kSpots[j].x, kSpots[j].z); if (kSpots[j].act < 0 && ((kSpots[j].can[s] | kSpots[j].glide[s]) >> m & 1) && g < bd) { bd = g; b = j; } } near = near && i == b; }
    expect(near, "nearest spot for a move is the nearest one that can do it"); }
  { int32_t n = 0, good = 0, again = 0, quiet = 0, act = 0, acts = 0; for (int32_t i = 0; i < kSpotCount; i++) { const SpotDef& d = kSpots[i]; if (d.act >= 0 || d.cat == SpotCat::Pipe ) continue; n++; Scene none, lesson; lesson.lesson = true; const Pass a = over(W, i, none, false), b = over(W, i, none, true), c = over(W, i, lesson, false); good += a.ready == 1 && a.pass == 1 && a.open >= 1.2 && a.move >= 0; again += b.ready == 1 && b.pass == 1; quiet += c.seen == a.seen && !c.ready && c.open == 0; }
    for (int32_t i = 0; i < kSpotCount && acts < 2; i++) { const SpotDef& d = kSpots[i]; if (d.act < 0) continue; acts++; Scene on, off; on.lesson = true; on.act = d.act; act += over(W, i, on, false).ready == 1 && !over(W, i, off, false).seen; }
    std::printf("     %d spots ridden, %d open and close, %d after a rewind, %d quiet in a lesson, %d of %d only in their activity\n", n, good, again, quiet, act, acts); expect(n >= 100 && good * 10 >= n * 9 && again * 10 >= n * 9, "a spot opens once for 1.2 s or more, then passes, also after a rewind"); expect(quiet == n, "no spot opens during a lesson"); expect(act == acts, "activity spots show only in their activity"); }
  return fails;
}
