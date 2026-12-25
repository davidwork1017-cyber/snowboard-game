/* 课和上手提示的自检：不经过物理，直接喂状态和事件。每个 Start 都要有 Done 或 Quit，重来的三种原因、放行、换课都走一遍。 */
#include "sbcore/school.h"
#include <cstdio>
#include <memory>
#include <string>
#include <vector>
using namespace sbcore;
namespace {
constexpr double DT = 1.0 / 60;
struct Class {
  School s; View v; Input in; std::vector<SchoolEvent> all; std::vector<Event> next; SchoolView w; int32_t open = -1; bool two = true;
  Class() { v.mode = Mode::Ride; v.speed = 8; }
  void take() { for (int32_t i = 0; i < s.eventCount(); i++) { const SchoolEvent& e = s.event(i); all.push_back(e); const int32_t c = static_cast<int32_t>(e.v[0]); if (e.kind == SchoolEventKind::Start) { if (open >= 0) two = false; open = c; } if (e.kind == SchoolEventKind::Done || e.kind == SchoolEventKind::Quit) { if (open != c) two = false; open = -1; } } s.clearEvents(); s.view(w); if (w.on != (open >= 0)) two = false; }
  void frame() { v.time += DT; s.update(DT, v, in, next.empty() ? nullptr : next.data(), static_cast<int32_t>(next.size())); next.clear(); take(); }
  void run(double sec) { for (int32_t i = 0; i < static_cast<int32_t>(sec * 60); i++) frame(); }
  void open_(Course c, int32_t i = 0) { s.start(c, i); s.begin(); take(); }
  void done(const char* id, bool small, double tier, double chain) { Event e{}; e.kind = EventKind::MoveDone; e.n = 9; for (int32_t i = 0; i < kMoveCount; i++) if (std::string(kMoves[i].id) == id) { e.v[0] = i; e.v[1] = kMoves[i].style; } e.v[3] = chain; e.v[5] = small; e.v[6] = tier; next.push_back(e); }
  const SchoolEvent* last(SchoolEventKind k) const { for (size_t i = all.size(); i-- > 0;) if (all[i].kind == k) return &all[i]; return nullptr; }
};
} // namespace
int selfSchool(const World& W) {
  int fails = 0; const auto expect = [&](bool ok, const char* what) { std::printf("%s %s\n", ok ? "ok  " : "FAIL", what); fails += !ok; };
  { Class c; c.s.start(Course::Basic); c.take(); c.run(20); const bool still = c.w.waiting && c.w.time == 0 && !c.w.keyQ && c.all.size() == 1; c.s.begin(); c.take(); c.frame(); expect(still && c.w.time > 0 && c.last(SchoolEventKind::Begin), "school waits for begin"); }
  { Class c; c.open_(Course::Park); c.s.start(Course::Flat); c.take(); const SchoolEvent* q = c.last(SchoolEventKind::Quit); const bool a = q && q->v[0] == 1 && q->v[2] == 1 && c.w.course == Course::Flat; c.s.quit(); c.take(); q = c.last(SchoolEventKind::Quit); expect(a && q->v[0] == 3 && q->v[2] == 0 && !c.w.on && c.w.keyQ && c.two && !c.s.start(static_cast<Course>(9)) && !c.s.start(Course::Park, 3), "changing and leaving a course both say so"); }
  { Class c; const auto why = [&](SchoolAgain w, int32_t n) { const SchoolEvent* e = c.last(SchoolEventKind::Again); return e && e->v[2] == n && e->v[3] == static_cast<double>(static_cast<int32_t>(w)) && e->v[4] == kCourses[3].steps[0].spot.x; }; c.open_(Course::Flat); c.frame(); c.v.pos.x += 171; c.frame(); const bool a = why(SchoolAgain::Far, 1); c.v.mode = Mode::Crash; c.run(1.6); const bool b = why(SchoolAgain::Fell, 2); c.v.mode = Mode::Ride; c.v.speed = 0; c.run(16.1); expect(a && b && why(SchoolAgain::Idle, 3), "a step starts over: too far, fell, stood still");
    c.v.speed = 8; c.frame(); c.v.pos.x += 171; c.frame(); c.v.pos.x += 171; c.frame(); c.v.pos.x += 171; c.frame(); const SchoolEvent* g = c.last(SchoolEventKind::Good); expect(g && g->v[2] == 1 && c.w.good && c.w.eased && c.w.text == SchoolText::Later, "after five tries the step is let through"); c.run(1.2); const bool next = c.w.step == 1 && !c.w.eased && c.last(SchoolEventKind::Step)->v[2] == 1; for (int32_t i = 0; i < kMoveCount; i++) if (kMoves[i].style == 2 && kMoves[i].slot == 2) { c.done(kMoves[i].id, false, 1, 1); break; } c.frame(); expect(next && c.w.good && !c.w.eased && c.w.text == SchoolText::Good, "a step done after a let-through one counts as done"); 
    c.run(1.2); c.done(kMoves[0].id, false, 1, 2); c.frame(); c.run(1.2); const SchoolEvent* d = c.last(SchoolEventKind::Done); expect(d && d->v[0] == 3 && d->v[1] == 2 && c.two && !c.w.on, "the last step ends the course"); }
  { /* 核心自己做的小动作：哪一步都不能靠它过，也不改上手提示 */ bool same = true; int32_t moved = 0; const auto feed = [](std::vector<Event>& to, bool own) { for (int32_t m = 0; m < kMoveCount; m++) for (EventKind t : {EventKind::Move, EventKind::MoveAdd, EventKind::MoveDone, EventKind::MoveMiss}) { Event e{}; e.kind = t; e.n = t == EventKind::MoveMiss ? 5 : 10; e.v[0] = m; if (t == EventKind::MoveDone) { e.v[1] = kMoves[m].style; e.v[3] = e.v[6] = 3; } e.v[t == EventKind::MoveMiss ? 4 : 9] = own; to.push_back(e); } };
    for (int32_t k = 0; k < 4; k++) for (int32_t i = 0; i < kCourses[k].n; i++) { const auto go = [&](int32_t how) { Class c; c.open_(static_cast<Course>(k), i); std::vector<double> s; for (int32_t f = 0; f < 600; f++) { if (how && f % 40 == 20) feed(c.next, how == 1); c.frame(); s.push_back(c.w.step); s.push_back(c.w.good); s.push_back(static_cast<double>(c.all.size())); } return s; }; const auto none = go(0); same = same && go(1) == none; moved += go(2) != none; }
    const auto les = [&](int32_t how) { Lessons l; View v; Input in; v.mode = Mode::Ride; v.speed = 8; LessonInfo I; std::vector<Event> e; if (how) feed(e, true); std::vector<double> s; for (int32_t f = 0; f < 3600; f++) { v.time += DT; l.update(DT, v, in, how && f % 40 == 20 ? e.data() : nullptr, how && f % 40 == 20 ? static_cast<int32_t>(e.size()) : 0, I); for (int32_t j = 0; j < l.eventCount(); j++) { s.push_back(f); s.push_back(static_cast<int32_t>(l.event(j).kind)); } l.clearEvents(); } return s; };
    expect(same && moved >= 9, "moves the core does by itself pass no step"); expect(les(1) == les(0), "moves the core does by itself change no riding tip"); }
  { Lessons l; View v; Input in; v.mode = Mode::Ride; v.speed = 5; LessonInfo I; int32_t shown = 0, ended = 0, open = -1; bool two = true; for (int32_t i = 0; i < 60 * 300; i++) { v.time += DT; I.busy = i % 6000 > 5000; l.update(DT, v, in, nullptr, 0, I); for (int32_t k = 0; k < l.eventCount(); k++) { const LessonEvent& e = l.event(k); const int32_t id = static_cast<int32_t>(e.v[0]); if (e.kind == LessonEventKind::Show) { two = two && open < 0; open = id; shown++; } if (e.kind == LessonEventKind::End || (e.kind == LessonEventKind::Done && e.v[1] != 0)) { two = two && open == id; open = -1; ended++; } } l.clearEvents(); two = two && l.now() == open; } expect(two && shown > 3 && shown - ended <= 1, "every tip shown is also ended or learnt"); }
  { const char* const web[kLessonCount] = {"steer", "brake", "crouch", "jump", "push", "hike", "unhike", "lift", "liftlook", "map", "rewind", "view"}; bool ok = true; // 网页版 lessons.js 的 id，次序也一样
    for (int32_t i = 0; i < kLessonCount; i++) { const Lesson l = static_cast<Lesson>(i); const std::string id = kLessonId[i], key = kLessonKey[i]; ok = ok && id == web[i] && key == (l == Lesson::Hike ? "ui.ls.wk1" : l == Lesson::Unhike ? "ui.ls.wk2" : "tip." + id); } expect(ok, "lesson ids match the web save, and pair with their text keys"); }
  (void)W; return fails;
}
