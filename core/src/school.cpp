/* 课和上手提示。判断的先后、数值和 school.js、lessons.js 一样。 */
#include "core.h"
#include "sbcore/school.h"

namespace sbcore {
const char* const kSchoolKey[kSchoolTextCount] = {"ui.ls.b1", "ui.ls.b2", "ui.ls.b3", "ui.ls.b4", "ui.ls.b5", "ui.ls.b6", "ui.ls.p1", "ui.ls.p2", "ui.ls.p3", "ui.ls.c1", "ui.ls.c2", "ui.ls.c3", "ui.ls.f1", "ui.ls.f2", "ui.ls.f3", "ui.ls.b2b", "ui.ls.b6b", "ui.ls.b6c", "ui.ls.f.slow", "ui.ls.f.fast", "ui.ls.good", "ui.ls.later"};
const char* const kLessonKey[kLessonCount] = {"tip.steer", "tip.brake", "tip.crouch", "tip.jump", "tip.push", "ui.ls.wk1", "ui.ls.wk2", "tip.lift", "tip.liftlook", "tip.map", "tip.rewind", "tip.view"};
const char* const kLessonId[kLessonCount] = {"steer", "brake", "crouch", "jump", "push", "hike", "unhike", "lift", "liftlook", "map", "rewind", "view"};
namespace {
constexpr double kGoodT = 1.1, kFellT = 1.5, kIdleT = 16;
bool in(const View& v, Mode m) { return v.mode == m && !v.finished; }
bool heard(const Event* e, int32_t n, EventKind k) { for (int32_t i = 0; i < n; i++) if (e[i].kind == k && !byItself(e[i])) return true; return false; } // 核心自己做的小动作不算学会
double num(bool b) { return b ? 1 : 0; }
/* 这一帧做成的动作里，有没有合要求的。style 是 -1 时不管流派；slot 1 是 Q、2 是 E、0 都行 */
struct Ask { int32_t slot = 0, chain = 0; };
bool did(const Event* e, int32_t n, int32_t style, const Ask& a) {
  for (int32_t i = 0; i < n; i++) { if (e[i].kind != EventKind::MoveDone || byItself(e[i])) continue; const int32_t id = static_cast<int32_t>(e[i].v[0]); if (id < 0 || id >= kMoveCount) continue; const MoveDef& m = kMoves[id]; if (style >= 0 && m.style != style) continue; if (a.slot && m.slot != a.slot) continue; if (a.chain && !(e[i].v[3] > a.chain)) continue; return true; }
  return false;
}
/* 到地点按 Q 做成的空中动作；或者 what 1 带转体、2 带抓板的。哪派的都算 */
bool flew(const Event* e, int32_t n, int32_t what) { for (int32_t i = 0; i < n; i++) { if (e[i].kind != EventKind::MoveDone || byItself(e[i])) continue; const int32_t id = static_cast<int32_t>(e[i].v[0]); if (id < 0 || id >= kMoveCount) continue; const MoveDef& m = kMoves[id]; if (m.air && e[i].v[5] == 0 && (what == 1 ? m.a.half > 0 : what == 2 ? m.a.grab > 0 : e[i].v[10] >= 0)) return true; } return false; }
int32_t pace(const View& v, double lo, double hi) { return lo != 0 && v.speed < lo && in(v, Mode::Ride) ? code(SchoolText::Slow) : hi != 0 && v.speed > hi ? code(SchoolText::Fast) : -1; }
} // namespace

/* 放到起点：换位置、给起步速度，有教练的课再换上流派，只留这个流派一开始就会的动作；公园的抓板和跳台上的小动作是借的，别派的起步动作也留着 */
void placeCourse(Core& c, const CourseSpot& s, int32_t style) {
  c.reset(s.x, s.z, true, s.yaw, 0); c.startRide(s.speed); if (style < 0) return; c.setStyle(style, true); bool own[kMoveCount], off[kMoveCount], fav[kMoveCount];
  for (int32_t i = 0; i < kMoveCount; i++) { own[i] = kMoves[i].style == style && kMoves[i].starter; off[i] = kMoves[i].style != style && !(style == code(Style::Park) && kMoves[i].starter); fav[i] = c.moves.fav[i]; } MoveChoice m; m.owned = own; m.off = off; m.favourite = fav; c.setMoves(m);
}

const CourseStep& School::step() const { return kCourses[s_.course].steps[s_.i]; }
void School::emit(SchoolEventKind k, std::initializer_list<double> v) { if (n_ >= 32) { over_ = true; for (int32_t i = 1; i < n_; i++) ev_[i - 1] = ev_[i]; n_--; } SchoolEvent& e = ev_[n_++]; e = SchoolEvent{}; e.kind = k; e.t = now_; for (const double x : v) e.v[e.n++] = x; SB_PEAK("school.events", n_, 32); }
void School::clearStep() { s_.left = s_.right = s_.brake = 0; s_.popped = s_.offBoard = false; const SchoolText x = step().text; s_.w = x == SchoolText::F3 ? 99 : x == SchoolText::P1 || x == SchoolText::P2 ? 9 : 0; }
bool School::start(Course c, int32_t i) {
  const int32_t k = code(c); if (k < 0 || k >= kCourseCount || i < 0 || i >= kCourses[k].n) return false; if (s_.on) { emit(SchoolEventKind::Quit, {double(s_.course), double(s_.i), double(code(SchoolQuit::Replaced))}); }
  s_ = SchoolState{}; s_.on = s_.wait = true; s_.course = k; s_.i = i; clearStep(); s_.spot = step().spot; emit(SchoolEventKind::Start, {double(k)}); return true;
}
void School::begin() { if (s_.on && s_.wait) { s_.wait = false; emit(SchoolEventKind::Begin, {double(s_.course)}); } }
void School::quit() { if (!s_.on) return; emit(SchoolEventKind::Quit, {double(s_.course), double(s_.i), double(code(SchoolQuit::User))}); s_ = SchoolState{}; }
void School::place(Sim& sim) const { if (s_.on) placeCourse(sim.core(), s_.spot, kCourses[s_.course].style); }
bool School::load(const SchoolState& o) { if (o.version != kSchoolVersion || o.course < 0 || o.course >= kCourseCount || o.i < 0 || o.i >= kCourses[o.course].n) return false; s_ = o; return true; }
void School::view(SchoolView& o) const {
  o = SchoolView{}; if (!s_.on) return; const CourseStep& d = step(); o.on = true; o.waiting = s_.wait; o.good = s_.good; o.eased = s_.eased; o.course = static_cast<Course>(s_.course); o.step = s_.i; o.steps = kCourses[s_.course].n; o.style = kCourses[s_.course].style; o.tries = s_.tries; o.time = s_.t;
  o.text = s_.good ? (s_.eased ? SchoolText::Later : SchoolText::Good) : s_.fix >= 0 ? static_cast<SchoolText>(s_.fix) : d.text; o.keyQ = d.keyQ && !s_.wait; o.keyE = d.keyE && !s_.wait; o.spot = d.flag;
}
void School::good(bool eased) { s_.good = true; s_.t = 0; s_.eased = eased; emit(SchoolEventKind::Good, {double(s_.course), double(s_.i), num(eased)}); }
void School::update(double dt, const View& st, const Input& q, const Event* e, int32_t n) {
  SchoolState& s = s_; now_ = st.time; if (st.waiting || !s.on || s.wait) return; const CourseDef& C = kCourses[s.course]; s.t += dt; const double c = s.course;
  if (s.good) {
    if (s.t < kGoodT || in(st, Mode::Air) || in(st, Mode::Crash) || in(st, Mode::Getup)) return;
    if (s.i + 1 >= C.n) { emit(SchoolEventKind::Done, {c, double(C.style)}); s = SchoolState{}; return; }
    s.i++; s.good = s.eased = false; s.t = 0; s.tries = 0; s.fix = -1; s.hasFrom = false; clearStep(); const CourseStep& d = step(); const CourseSpot& p = d.spot; const double dx = st.pos.x - p.x, dz = st.pos.z - p.z;
    const bool move = d.back || jhypot(p.x - st.pos.x, p.z - st.pos.z) > 150 || dx * jsin(p.yaw) - dz * jcos(p.yaw) > 25; // 离得远，或者已经滑过头了，就得送过去
    if (move) { s.spot = p; emit(SchoolEventKind::Step, {c, double(s.i), 1, p.x, p.z, p.yaw, p.speed}); } else emit(SchoolEventKind::Step, {c, double(s.i), 0, 0, 0, 0, 0}); return;
  }
  const CourseStep& d = step(); if (!s.hasFrom) { s.hasFrom = true; s.fromX = st.pos.x; s.fromZ = st.pos.z; } const int32_t style = C.style; const bool hike = in(st, Mode::Hike); bool ok = false; Ask a;
  switch (d.text) {
    case SchoolText::B1: if (st.speed > 1.5) { if (q.steer < -0.4) s.left += dt; if (q.steer > 0.4) s.right += dt; } ok = s.left > 0.45 && s.right > 0.45; break;
    case SchoolText::B2: s.brake += q.brake > 0.5 && st.speed > 2.5 ? dt : 0; ok = s.brake > 0.55; break;
    case SchoolText::B3: if (heard(e, n, EventKind::Pop)) s.popped = true; ok = s.popped && heard(e, n, EventKind::Land); break;
    case SchoolText::B4: ok = heard(e, n, EventKind::MoveDone) || heard(e, n, EventKind::Move); break;
    case SchoolText::B5: case SchoolText::P3: ok = flew(e, n, 0); break;
    case SchoolText::B6: if (hike) { s.offBoard = true; if (!st.hike.on || st.hike.ph == Foot::Walk) s.w += st.speed * dt; } ok = s.offBoard && s.w > 1 && !hike; break;
    case SchoolText::P1: case SchoolText::P2: if (in(st, Mode::Ride) || in(st, Mode::Skate)) s.w = q.jump ? 0 : s.w + dt; ok = s.w < 0.7 && flew(e, n, d.text == SchoolText::P1 ? 1 : 2); break; // 起跳前要按着空格
    case SchoolText::C1: ok = st.speed > 8.5; break;
    case SchoolText::C2: case SchoolText::F1: a.slot = 1; ok = did(e, n, style, a); break;
    case SchoolText::C3: for (int32_t i = 0; i < n && !ok; i++) { const int32_t id = static_cast<int32_t>(e[i].v[0]); ok = e[i].kind == EventKind::MoveDone && !byItself(e[i]) && id == moves::swap && kMoves[id].style == style; } break;
    case SchoolText::F2: a.slot = 2; ok = did(e, n, style, a); break;
    case SchoolText::F3: s.w += dt; if (heard(e, n, EventKind::MoveDone)) { a.chain = 1; ok = s.w < 5; for (int32_t i = 0; i < n && !ok; i++) ok = e[i].kind == EventKind::MoveDone && !byItself(e[i]) && e[i].v[3] > 1; s.w = 0; } break;
    default: break;
  }
  if (ok) { s.fix = -1; good(false); return; }
  switch (d.text) {
    case SchoolText::B2: s.fix = st.speed < 3 && !(s.brake != 0) ? code(SchoolText::B2Go) : -1; break;
    case SchoolText::B6: s.fix = hike ? code(s.w > 2 ? SchoolText::B6Board : SchoolText::B6Walk) : -1; break;
    case SchoolText::C2: case SchoolText::C3: s.fix = pace(st, 6, 0); break;
    case SchoolText::F1: case SchoolText::F2: case SchoolText::F3: s.fix = pace(st, 2.2, 10.5); break;
    default: s.fix = -1; break;
  }
  const bool ride = in(st, Mode::Ride), far = jhypot(st.pos.x - s.fromX, st.pos.z - s.fromZ) > d.len, fell = in(st, Mode::Crash) || in(st, Mode::Getup); s.fell = fell ? s.fell + dt : 0; s.idle = st.speed < 0.6 && ride && !d.rest ? s.idle + dt : 0;
  if (d.most != 0 && s.t > d.most && !hike) { good(true); return; }
  if ((far && ride) || s.fell > kFellT || s.idle > kIdleT) {
    const SchoolAgain why = far && ride ? SchoolAgain::Far : s.fell > kFellT ? SchoolAgain::Fell : SchoolAgain::Idle; s.hasFrom = false; s.fell = s.idle = 0; s.tries++; clearStep(); s.t = 0; if (s.tries >= d.tries) { good(true); return; }
    const CourseSpot& p = d.spot; s.spot = p; emit(SchoolEventKind::Again, {c, double(s.i), double(s.tries), double(code(why)), p.x, p.z, p.yaw, p.speed});
  }
}

void Lessons::emit(LessonEventKind k, Lesson h, double t, double v) { if (n_ >= 32) { over_ = true; for (int32_t i = 1; i < n_; i++) ev_[i - 1] = ev_[i]; n_--; } LessonEvent& e = ev_[n_++]; e = LessonEvent{}; e.kind = k; e.t = t; e.v[0] = code(h); e.v[1] = v; e.n = k == LessonEventKind::Show ? 1 : 2; SB_PEAK("lessons.events", n_, 32); }
void Lessons::opened(Lesson h) { if (h == Lesson::Map) s_.map = true; if (h == Lesson::View) s_.view = true; }
void Lessons::mark(Lesson h, bool done) { s_.done[code(h)] = done; }
bool Lessons::load(const LessonsState& o) { if (o.version != kLessonsVersion || o.now < -1 || o.now >= kLessonCount) return false; s_ = o; return true; }
void Lessons::update(double dt, const View& st, const Input& q, const Event* e, int32_t n, const LessonInfo& I) {
  LessonsState& s = s_; if (st.waiting) return; const bool ride = in(st, Mode::Ride), hike = in(st, Mode::Hike), lift = in(st, Mode::Lift); const double v = st.speed;
  if ((ride || in(st, Mode::Air)) && v > 1.5) s.rode += dt; s.slow = ride && v < 0.8 ? s.slow + dt : 0; s.hiked = hike ? s.hiked + dt : 0; s.sinceCrash += dt; s.sinceFind += dt; for (int32_t i = 0; i < n; i++) if (e[i].kind == EventKind::Crash) { s.crashed++; s.sinceCrash = 0; } if (I.justFound) s.sinceFind = 0;
  const bool enter = st.hike.on && st.hike.ph == Foot::Enter; const auto off = [&](EventKind k) { for (int32_t i = 0; i < n; i++) if (e[i].kind == k && e[i].v[0] == 0) return true; return false; };
  const auto when = [&](Lesson h) -> bool { switch (h) {
    case Lesson::Steer: return ride && s.rode > 1 && v > 2; case Lesson::Brake: return ride && v > 9; case Lesson::Crouch: return ride && s.rode > 14 && v > 4 && v < 13; case Lesson::Jump: return ride && s.rode > 22 && v > 5 && s.done[code(Lesson::Steer)];
    case Lesson::Push: return ride && s.slow > 2.5 && st.normal.y > 0.985; case Lesson::Hike: return ride && s.slow > 5 && st.normal.y <= 0.985; case Lesson::Unhike: return hike && s.hiked > 9 && !enter; case Lesson::Lift: return I.nearLift; case Lesson::LiftLook: return lift;
    case Lesson::Map: return I.found >= 1 && !in(st, Mode::Air) && s.sinceFind > 7; case Lesson::Rewind: return s.crashed > 0 && s.sinceCrash < 9 && s.sinceCrash > 1.2; case Lesson::View: return ride && s.rode > 100; } return false; };
  const auto learnt = [&](Lesson h) -> bool { switch (h) {
    case Lesson::Steer: return (s.steer += std::fabs(q.steer) > 0.4 && v > 2 ? dt : 0) > 1.6; case Lesson::Brake: return (s.brake += q.brake > 0.5 && v > 3 ? dt : 0) > 0.8; case Lesson::Crouch: return (s.crouch += q.crouch > 0.5 && v > 4 ? dt : 0) > 1.5;
    case Lesson::Jump: if (s.popped) for (int32_t i = 0; i < n; i++) if (e[i].kind == EventKind::Land && e[i].v[23] == 0) return true; if (heard(e, n, EventKind::Pop)) s.popped = true; return false;
    case Lesson::Push: return (s.push += in(st, Mode::Skate) || (st.pump.on && st.pump.kind == Drive::Shuffle) ? dt : 0) > 1.2; case Lesson::Hike: return hike; case Lesson::Unhike: return (enter && hike) || off(EventKind::Hike); case Lesson::Lift: return lift; case Lesson::LiftLook: return off(EventKind::Lift); case Lesson::Map: return s.map; case Lesson::Rewind: return heard(e, n, EventKind::Rewind); case Lesson::View: return s.view; } return false; };
  for (int32_t i = 0; i < kLessonCount; i++) { const Lesson h = static_cast<Lesson>(i); if (s.done[i] || !learnt(h)) continue; s.done[i] = true; const bool shown = s.now == i; emit(LessonEventKind::Done, h, st.time, num(shown)); if (shown) { s.now = -1; s.gap = 2.5; } }
  if (s.now >= 0) { const Lesson h = static_cast<Lesson>(s.now); s.nowT += dt; if (s.nowT > 11 || (h == Lesson::Hike && v > 2.2) || (s.nowT > 4 && !when(h))) { emit(LessonEventKind::End, h, st.time, code(s.nowT > 11 ? LessonEnd::Timeout : LessonEnd::Past)); s.now = -1; s.gap = 9; } return; }
  s.gap -= dt; if (s.gap > 0 || I.busy) return;
  for (int32_t i = 0; i < kLessonCount; i++) if (!s.done[i] && s.tries[i] < 3 && when(static_cast<Lesson>(i))) { s.tries[i]++; s.now = i; s.nowT = 0; emit(LessonEventKind::Show, static_cast<Lesson>(i), st.time, 0); break; }
}
} // namespace sbcore
