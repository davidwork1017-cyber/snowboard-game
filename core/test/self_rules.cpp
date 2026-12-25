/* 规则自检：不经过物理，直接喂位置和事件。线路每种作废原因、连段和小任务断掉、换活动，都要有事件；事件和界面读的状态要对得上。 */
#include "sbcore/rules.h"
#include <cmath>
#include <cstdio>
#include <memory>
#include <vector>
using namespace sbcore;
namespace {
constexpr double DT = 1.0 / 60;
struct Got { GameEvent e; };
struct Ride {
  Rules r; View v; GameView g; std::vector<GameEvent> all; std::vector<Event> next; bool two = true; // two：每条认定过的线路要么 LineDone 要么 LineVoid，只能有一个
  int32_t on = -1; long frames = 0;
  explicit Ride(const World& w) : r(w) { v.mode = Mode::Ride; v.speed = 15; }
  void event(EventKind k, double a = 0) { Event e{}; e.kind = k; e.n = 1; e.v[0] = a; next.push_back(e); }
  void take() {
    r.view(g); for (int32_t i = 0; i < r.eventCount(); i++) { const GameEvent& e = r.event(i); all.push_back(e); const int32_t id = static_cast<int32_t>(e.v[0]);
      if (e.kind == GameEventKind::LineOn) { if (on >= 0) two = false; on = id; } if (e.kind == GameEventKind::LineVoid) { if (on != id) two = false; on = -1; } if (e.kind == GameEventKind::LineDone && on == id) on = -1; }
    if (on != g.line || g.lineRun.on != (on >= 0) || g.lineRun.id != on) two = false; r.clearEvents();
  }
  void frame() { v.time += DT; frames++; r.update(DT, v, next.empty() ? nullptr : next.data(), static_cast<int32_t>(next.size())); next.clear(); take(); }
  void to(double x, double z) { v.pos.x = x; v.pos.z = z; frame(); }
  /* 沿线路从 a 米滑到 b 米，往旁边慢慢偏到 side 米 */
  void along(const LineDef& L, double a, double b, double side = 0) {
    for (double d = a; d < b; d += pace) { int32_t i = 0; while (i < L.ptN - 2 && L.pts[i + 1][2] <= d) i++; const double* p = L.pts[i]; const double* q = L.pts[i + 1]; const double w = q[2] - p[2], f = (d - p[2]) / w, tx = (q[0] - p[0]) / w, tz = (q[1] - p[1]) / w; if (off < side) off += 0.5; if (off > side) off -= 0.5; to(p[0] + (q[0] - p[0]) * f - tz * off, p[1] + (q[1] - p[1]) * f + tx * off); if (stop && g.line >= 0 && g.lineRun.check >= stop) return; }
  }
  int32_t stop = 0; double off = 0, pace = 0.25;
  const GameEvent* last(GameEventKind k) const { for (size_t i = all.size(); i-- > 0;) if (all[i].kind == k) return &all[i]; return nullptr; }
  int32_t count(GameEventKind k) const { int32_t n = 0; for (const GameEvent& e : all) n += e.kind == k; return n; }
  bool gone(LineEnd why) const { const GameEvent* e = last(GameEventKind::LineVoid); return e && e->n == 7 && e->v[1] == static_cast<double>(static_cast<int32_t>(why)); }
};
} // namespace

int selfRules(const World& W) {
  int fails = 0; const auto expect = [&](bool ok, const char* what) { std::printf("%s %s\n", ok ? "ok  " : "FAIL", what); fails += !ok; };
  const LineDef& L = kLines[14]; /* 起点附近没有别的线路，检查点少 */ const auto fresh = [&](bool active) { std::unique_ptr<Ride> q(new Ride(W)); if (active) { q->stop = 2; q->along(L, 0, L.len); q->stop = 0; } return q; };
  const double at = L.cps[1].d + 1;
  { auto q = fresh(true); const GameView& g = q->g; const double from = L.cps[1].d / 15; bool ok = g.line == 14 && g.lineRun.on && g.lineRun.check == 2 && g.lineRun.checks == L.cpN && g.lineRun.valid && g.lineRun.missed == 0 && std::fabs(g.lineRun.time - from) < 0.4 && g.lineRun.splitN == 2 && std::fabs(g.lineRun.splits[1] - g.lineRun.time) < DT + 1e-9; expect(ok, "line view is right on the frame it is recognised");
    expect(g.lineRun.gold == L.par && std::fabs(g.lineRun.silver - L.par * 1.15) < 1e-9 && std::fabs(g.lineRun.bronze - L.par * 1.35) < 1e-9 && g.lineRun.mayMiss == 1, "line view has the medal times and how many may be missed");
    q->along(L, at, L.len + 5); const GameEvent* d = q->last(GameEventKind::LineDone); expect(d && d->v[0] == 14 && !q->count(GameEventKind::LineVoid) && q->two && !q->g.lineRun.on && q->g.lineDone.on && q->g.lineDone.time == d->v[1] && q->g.lineDone.splitN == L.cpN && q->g.lineDone.splits[L.cpN - 1] == d->v[1], "a clean run: LineDone, no LineVoid, splits kept"); }
  { auto q = fresh(true); q->pace = 0.5; /* 快一点，不然先算离线 */ q->along(L, at, L.cps[L.cpN - 2].d + 3, 60); q->along(L, L.cps[L.cpN - 2].d + 3, L.len + 5); expect(q->gone(LineEnd::Missed) && !q->count(GameEventKind::LineDone) && q->two, "void: too many checkpoints missed"); const GameEvent* e = q->last(GameEventKind::LineVoid); expect(e && e->v[3] == e->v[4] && e->v[5] == 2, "void: carries checkpoints passed and missed"); }
  { auto q = fresh(true); const double x = q->v.pos.x, z = q->v.pos.z; for (int32_t i = 1; i < 60 * 40 && !q->count(GameEventKind::LineVoid); i++) q->to(x - i * 0.25 * L.cps[1].tz, z + i * 0.25 * L.cps[1].tx); expect(q->gone(LineEnd::LeftLine) && q->count(GameEventKind::LineOff) == 1 && q->two, "void: left the line"); }
  { auto q = fresh(true); q->event(EventKind::SafePoint); q->frame(); expect(q->gone(LineEnd::SafePoint) && q->count(GameEventKind::LineOff) == 1 && q->two, "void: back to a safe point"); }
  { auto q = fresh(true); q->event(EventKind::Lift, 1); q->frame(); expect(q->gone(LineEnd::Lift) && q->two, "void: took a lift"); }
  { auto q = fresh(true); q->event(EventKind::Bounds); q->event(EventKind::SafePoint); q->frame(); expect(q->gone(LineEnd::Bounds) && q->two, "void: out of bounds"); }
  { auto q = fresh(true); q->to(q->v.pos.x + 30, q->v.pos.z); expect(q->gone(LineEnd::Moved) && q->two, "void: moved 30 m in one step"); }
  { auto q = fresh(true); q->r.clearLines(); q->take(); q->frame(); expect(q->gone(LineEnd::Cleared) && q->two && q->g.line < 0, "void: clearLines"); }
  { /* 两条线路同一刻到终点，认定的是短的那条：成绩归长的，短的要报作废。真实内容里碰不到，用假线路 */
    static Gate c1[3], c2[4]; static double p1[2][3] = {{0, 0, 0}, {0, 300, 300}}, p2[2][3] = {{0, 0, 0}, {0, 300, 301}}; const double z1[3] = {100, 110, 300}, z2[4] = {50, 250, 290, 300}; for (int32_t i = 0; i < 3; i++) c1[i] = {0, z1[i], 0, 1, 10, true, z1[i]}; for (int32_t i = 0; i < 4; i++) c2[i] = {0, z2[i], 0, 1, 10, true, z2[i]};
    static const LineDef two[2] = {{"a", "", "", "", 0, 0, kPi, c1, 3, p1, 2, 300, 100}, {"b", "", "", "", 0, 0, kPi, c2, 4, p2, 2, 301, 100}}; Rules r(W, kActivities, 0, two, 2); View v; v.mode = Mode::Ride; v.speed = 15; int32_t on = -1, off = -1, why = -1, done = -1; for (int32_t i = 0; i < 1300; i++) { v.pos.z = i * 0.25; r.update(DT, v, nullptr, 0); for (int32_t k = 0; k < r.eventCount(); k++) { const GameEvent& e = r.event(k); const int32_t id = static_cast<int32_t>(e.v[0]); if (e.kind == GameEventKind::LineOn) on = id; if (e.kind == GameEventKind::LineVoid) { off = id; why = static_cast<int32_t>(e.v[1]); } if (e.kind == GameEventKind::LineDone) done = id; } r.clearEvents(); }
    expect(on == 0 && off == 0 && done == 1 && why == static_cast<int32_t>(LineEnd::Longer), "void: a longer line finished on the same step"); }
  { /* 倒带本身不作废，只是不计成绩 */ auto q = fresh(true); q->event(EventKind::Rewind, 3); q->along(L, at - 40, L.len + 5); const GameEvent* d = q->last(GameEventKind::LineDone); expect(d && d->v[6] == 0 && d->v[7] == 0 && !q->g.lineDone.valid && !q->count(GameEventKind::LineVoid) && q->two, "a rewound run: LineDone, marked not valid, no medal"); }
  { auto q = fresh(true); q->event(EventKind::Rewind, 12); q->to(L.x - L.cps[0].tx * 12, L.z - L.cps[0].tz * 12); const bool kept = q->g.line == 14 && !q->g.lineRun.valid; for (int32_t i = 0; i < 60 * 4; i++) q->frame(); expect(kept && q->gone(LineEnd::Rewound) && q->two, "void: rewound to before the start"); }
  { auto q = fresh(false); int32_t a = -1, b = -1; for (int32_t i = 0; i < kActivityCount; i++) if (kActivities[i].kind == ActKind::Gates) { b = a; a = i; } q->r.start(a, q->v); q->r.start(b, q->v); q->take(); const GameEvent* e = q->last(GameEventKind::Abort); expect(e && e->v[0] == a && e->v[1] == 0 && q->g.run.id == b && q->all.back().kind == GameEventKind::Ready, "starting another activity aborts the first"); }
  { /* 核心自己做的小动作：塞进去和不塞，任务、平花活动、连段、总分一样；去掉标记就不一样 */ int32_t a = -1; for (int32_t i = 0; i < kActivityCount; i++) if (kActivities[i].kind == ActKind::Butter) a = i; const ActivityDef& A = kActivities[a];
    const auto go = [&](int32_t how) { auto q = fresh(false); q->to(A.x, A.z); q->r.start(a, q->v); for (int32_t i = 0; i < 30; i++) q->to(A.x + i * 0.25, A.z); std::vector<double> s;
      for (int32_t k = 0; k < 600; k++) { if (how && k % 40 == 10) for (int32_t m = 0; m < kMoveCount; m++) for (EventKind t : {EventKind::Move, EventKind::MoveAdd, EventKind::MoveDone, EventKind::MoveMiss}) { Event e{}; e.kind = t; e.v[0] = m; e.n = t == EventKind::MoveDone ? 25 : 10; if (t == EventKind::MoveDone) { e.v[1] = kMoves[m].style; e.v[3] = 3; e.v[4] = 50; for (int32_t i = 5; i < 9; i++) e.v[i] = 1; } if (t == EventKind::MoveMiss) e.v[4] = how == 1; else e.v[9] = how == 1; q->next.push_back(e); }
        if (k == 60 || k == 200) { Event e{}; e.kind = EventKind::MoveDone; e.n = 25; for (int32_t m = 0; m < kMoveCount; m++) if (kMoves[m].style == 2) e.v[0] = m; e.v[1] = 2; e.v[3] = 1; e.v[4] = 80; for (int32_t i = 5; i < 9; i++) e.v[i] = 1; q->next.push_back(e); } q->v.move.on = how && k > 60; q->v.move.auto_ = how == 1; q->frame(); if (k % 20 == 0) for (double x : {q->g.run.score, static_cast<double>(q->g.run.chain), q->r.task(Task::Flat), static_cast<double>(q->all.size()), q->g.total}) s.push_back(x); } return s; };
    const auto none = go(0); expect(go(1) == none && go(2) != none, "moves the core does by itself change no score, chain or task"); }
  { /* 自动转半圈出来的倒滑不算任务 */ const auto go = [&](bool own) { auto q = fresh(false); q->v.switchStance = true; q->v.autoSwitch = own; q->v.speed = 8; for (int32_t i = 0; i < 300; i++) q->frame(); return q->r.task(Task::Switch); }; expect(go(true) == 0 && go(false) > 30, "switch riding started by the core does not count"); }
  { /* 平花活动：接上两个再摔 */ auto q = fresh(false); int32_t a = -1, m = -1; for (int32_t i = 0; i < kActivityCount; i++) if (kActivities[i].kind == ActKind::Butter) a = i; for (int32_t i = 0; i < kMoveCount && m < 0; i++) if (kMoves[i].style == 2) m = i; const ActivityDef& A = kActivities[a]; q->v.pos.x = A.x; q->v.pos.z = A.z; q->frame(); q->r.start(a, q->v); for (int32_t i = 0; i < 30; i++) q->to(A.x + i * 0.25, A.z);
    for (int32_t k = 0; k < 2; k++) { Event e{}; e.kind = EventKind::MoveDone; e.n = 25; e.v[0] = m; e.v[1] = 2; e.v[3] = k + 1; e.v[4] = 2; for (int32_t i = 5; i < 25; i++) e.v[i] = i == 9 ? 0 : 1; /* 第 9 个是“自动做的”，自动的不算 */ q->next.push_back(e); q->frame(); } const int32_t had = q->g.run.chain; const double flat = q->r.task(Task::Flat); q->event(EventKind::Crash); q->frame(); const GameEvent* c = q->last(GameEventKind::ChainLost); const GameEvent* t = q->last(GameEventKind::TaskLost);
    expect(had > 0 && c && c->v[0] == a && c->v[1] == had && q->g.run.chain == 0, "a broken chain is told"); expect(flat == 2 && t && t->v[0] == static_cast<double>(static_cast<int32_t>(Task::Flat)) && t->v[1] == 2 && t->v[2] == 0 && q->r.task(Task::Flat) == 0, "a broken task is told"); }
  { /* 小任务：倒滑到站反了、停下、倒带 */ auto q = fresh(false); const auto why = [&](TaskEnd w) { const GameEvent* t = q->last(GameEventKind::TaskLost); const bool ok = t && t->v[0] == 0 && t->v[1] > 1 && t->v[2] == static_cast<double>(static_cast<int32_t>(w)) && q->r.task(Task::Switch) < 0.2 /* 倒带那一帧还站反着，接着又从头记 */; q->all.clear(); return ok; }; const auto back = [&]() { q->v.switchStance = true; q->v.speed = 10; for (int32_t i = 0; i < 60; i++) q->frame(); };
    back(); q->v.switchStance = false; q->frame(); const bool a = why(TaskEnd::Stance); back(); q->v.speed = 0; for (int32_t i = 0; i < 90; i++) q->frame(); const bool b = why(TaskEnd::Stopped); back(); q->event(EventKind::Rewind, 3); q->frame(); expect(a && b && why(TaskEnd::Moved), "why a task broke: stance, stopped, rewound"); }
  return fails;
}
