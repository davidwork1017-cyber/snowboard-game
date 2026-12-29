/* 课和上手提示。照网页版的 school.js、lessons.js。只看公开状态、输入和核心事件，不改物理，没有随机。
   文字不在这里：每句话给编号，kSchoolKey、kLessonKey 是它在 words.csv 里的键。
   上课的顺序：
     rules.stop(); rules.clearLines(); school.start(Course::Park);   // 发 Start，先不计步
     // 等地形装好、画面准备好
     school.place(sim); school.begin();                              // 放到起点、换上流派和这门课的动作，开始计步
     // 之后每帧在 rules.update 后面调 school.update。收到 Again，或者收到 Step 而且第三个数是 1，就再调一次 school.place(sim)
     // 收到 Done 或 Quit：把玩家自己的流派和动作用 setStyle、setMoves 换回来（Done 时教的流派已经学会）
   place 会清空 sim 的事件和倒带记录，这一帧的事件要先读完。上课时不能换流派，也不给活动、教练和缆车的邀请。
   每个 Start 之后，必有一条 Done 或 Quit。load 是外面主动调的，不发事件。 */
#pragma once
#include "sbcore/sbcore.h"
#include <initializer_list>

namespace sbcore {
enum class Course : int32_t { Basic, Park, Carve, Flat };     // 基础课，公园、刻滑、平花三位教练的课
constexpr int32_t kCourseCount = 4, kCoachCount = 3, kSchoolTextCount = 22, kLessonCount = 12;
/* 前 15 个是每一步教什么，后面是临时换上的提醒：还没动就先滑起来、往前走几步、再上板、再快点、太快了、做到了、先往下走 */
enum class SchoolText : int32_t { B1, B2, B3, B4, B5, B6, P1, P2, P3, C1, C2, C3, F1, F2, F3, B2Go, B6Walk, B6Board, Slow, Fast, Good, Later };
extern const char* const kSchoolKey[kSchoolTextCount];
struct CourseSpot { double x = 0, z = 0, yaw = 0, speed = 0; };
/* len 滑过这么远还没做成就重来；tries 重来几次后放行；most 最长几秒，到了放行，0 不限；rest 停着不算磨蹭；back 一定要送回起点；keyQ、keyE 这一步亮哪几个动作键；flag 要用固定的特技地点 */
struct CourseStep { SchoolText text; bool keyQ, keyE; CourseSpot spot; double len; int32_t tries; double most; bool rest, back, flag; };
struct CourseDef { const char* id; int32_t style; int32_t n; const CourseStep* steps; }; // style 教哪个流派，基础课是 -1
struct CoachDef { const char* id; Course course; double x, z, yaw; };                    // 教练站在哪。网页版在 26 米内、还没学过时给邀请
extern const CourseDef kCourses[kCourseCount]; extern const CoachDef kCoaches[kCoachCount];

enum class SchoolQuit : int32_t { User, Replaced };           // 自己不上了；没上完又开了另一门
enum class SchoolAgain : int32_t { Far, Fell, Idle };         // 滑过头了；摔倒超过 1.5 秒；停着超过 16 秒
enum class SchoolEventKind : int32_t {
  Start,       // Course
  Begin,       // Course
  Good,        // Course, 第几步, 放行（没做成，先往下走）
  Again,       // Course, 第几步, 第几次重来, SchoolAgain, x, z, yaw, speed
  Step,        // Course, 新的第几步, 要不要挪过去, x, z, yaw, speed
  Done,        // Course, 学会的流派（基础课是 -1）
  Quit,        // Course, 第几步, SchoolQuit
};
struct SchoolEvent { SchoolEventKind kind = SchoolEventKind::Start; double t = 0; int32_t n = 0; double v[8] = {}; };
/* 界面读这个。text 是现在该显示的那句（做到了、放行、提醒都算在内）；keyQ、keyE 是动作提示该亮哪几个键，不上课时都亮。
   spot 每帧照抄进 Scene.spot：真的时候这一步用旗子，核心不出收圈的提示。旗子上的 Q 也看 keyQ，它是假就别亮 */
struct SchoolView { bool on = false, waiting = false, good = false, eased = false; Course course = Course::Basic; int32_t step = 0, steps = 0, style = -1, tries = 0; double time = 0; SchoolText text = SchoolText::B1; bool keyQ = true, keyE = true, spot = false; };

/* 存档格式开始 */
constexpr int32_t kSchoolVersion = 1;
struct SchoolState {
  int32_t version = kSchoolVersion; bool on = false, wait = false, good = false, eased = false; int32_t course = 0, i = 0, tries = 0, fix = -1; double t = 0, fell = 0, idle = 0; bool hasFrom = false; double fromX = 0, fromZ = 0;
  double left = 0, right = 0, brake = 0, w = 0; bool popped = false, offBoard = false; CourseSpot spot; // 这一步做到哪了；w 是走了几米，平花最后一步里是离上一个动作几秒，自由式前两步里是空格松开几秒
};
/* 存档格式结束 */

class School {
 public:
  bool start(Course c, int32_t step = 0);                     // 正在上别的会先发 Quit
  void begin();
  void quit();                                                // 不上了
  void place(Sim& sim) const;                                 // 放到现在这一步的起点
  void update(double dt, const View& st, const Input& in, const Event* ev, int32_t n);
  void view(SchoolView& out) const; bool on() const { return s_.on; }
  int32_t eventCount() const { return n_; } const SchoolEvent& event(int32_t i) const { return ev_[i]; } void clearEvents() { n_ = 0; } // 每帧最多两三条，最多存 32 条
  bool overflowed() const { return over_; }                   // 事件太久没清，丢了
  const SchoolState& state() const { return s_; }
  void save(SchoolState& out) const { out = s_; } bool load(const SchoolState& in);      // 版本不对返回假，什么都不改
 private:
  void emit(SchoolEventKind k, std::initializer_list<double> v); void good(bool eased); void clearStep(); const CourseStep& step() const;
  SchoolState s_; SchoolEvent ev_[32]; int32_t n_ = 0; bool over_ = false; double now_ = 0;
};

/* 上手提示：碰到用得上的时候说一句，做过的不再提。上课时不要调 update */
enum class Lesson : int32_t { Steer, Brake, Crouch, Jump, Push, Hike, Unhike, Lift, LiftLook, Map, Rewind, View };
extern const char* const kLessonKey[kLessonCount];                // 文字的键，不是存档的键
extern const char* const kLessonId[kLessonCount];                 // 存档用的 id，和网页版一样
enum class LessonEnd : int32_t { Timeout, Past };               // 说了 11 秒；已经用不上了
enum class LessonEventKind : int32_t {
  Show,        // Lesson
  Done,        // Lesson, 正显示着没有。没显示就学会的也发，好存档；网页版只有显示着的才发
  End,         // Lesson, LessonEnd
};
struct LessonEvent { LessonEventKind kind = LessonEventKind::Show; double t = 0; int32_t n = 0; double v[2] = {}; };
/* 核心不知道、要外面告诉它的：这一帧刚发现新地点、一共发现几个、身边有缆车能坐（不在缆车上、没有活动）、界面忙（开着面板、有活动、在空中） */
struct LessonInfo { bool justFound = false; int32_t found = 0; bool nearLift = false, busy = false; };
/* 存档格式开始 */
constexpr int32_t kLessonsVersion = 1;
struct LessonsState {
  int32_t version = kLessonsVersion, now = -1; double nowT = 0, gap = 1.5; bool done[kLessonCount] = {}; int32_t tries[kLessonCount] = {};
  double rode = 0, slow = 0, hiked = 0, sinceCrash = 1e3, sinceFind = 1e3, steer = 0, brake = 0, crouch = 0, push = 0; int32_t crashed = 0; bool popped = false, map = false, view = false;
};
/* 存档格式结束 */
class Lessons {
 public:
  void update(double dt, const View& st, const Input& in, const Event* ev, int32_t n, const LessonInfo& info);
  int32_t now() const { return s_.now; }                      // 正在说的 Lesson，没有是 -1
  void opened(Lesson h);                                        // 打开过地图（Map）或换过视角（View）
  void mark(Lesson h, bool done); bool done(Lesson h) const { return s_.done[static_cast<int32_t>(h)]; } // 读档时用。基础课上完，网页版把 Steer、Brake、Crouch、Jump 记成做过，上下板走过的再加 Hike、Unhike
  int32_t eventCount() const { return n_; } const LessonEvent& event(int32_t i) const { return ev_[i]; } void clearEvents() { n_ = 0; }
  bool overflowed() const { return over_; }
  const LessonsState& state() const { return s_; }
  void save(LessonsState& out) const { out = s_; } bool load(const LessonsState& in);
 private:
  void emit(LessonEventKind k, Lesson h, double t, double v); LessonsState s_; LessonEvent ev_[32]; int32_t n_ = 0; bool over_ = false;
};
} // namespace sbcore
