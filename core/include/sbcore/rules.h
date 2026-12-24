/* 规则：动作计分、连段、弯道评分、教练提示、活动、线路、奖牌、小任务。照 src/game 的 index.js、tricks.js、carve.js、activities.js、lines.js、styles.js。
   只读公开状态和核心事件，不改物理，也没有随机。每帧在 Sim::advance 之后调一次 update，把这一帧的事件全给它，然后两边各自清空事件。
   结果和帧长有关（弯道、计时按帧累计），对数时用 1/60 秒一帧。存档、解锁、界面文字不在这里。 */
#pragma once
#include "sbcore/sbcore.h"

namespace sbcore {
/* 门：tx, tz 是穿过的方向，half 是半宽；hasDir 为假时由前后两点定方向。d 只有线路用：离起点的路程 */
struct Gate { double x, z, tx, tz, half; bool hasDir; double d; };
enum class ActKind : int32_t { Gates, Trees, BigAir, Freestyle, Link, Butter, Pipe, Cliff }; // 旗门 穿林 大跳 自由式 连弯 平花 半管 跳崖
enum class Only : int32_t { None, Flip, Spin, Grab };         // 只算哪类动作
/* par 金牌用时（没有是 0），gold 金牌分数，time 限时，radius 场地半径，style 要用的流派（-1 不限） */
struct ActivityDef { const char *id, *zh, *en, *noteZh, *noteEn; ActKind kind; double x, z, yaw; const Gate* gates; int32_t gateN; bool hasFinish; Gate finish; double par, gold, time, radius; bool wide; int32_t style; Only only; };
struct LineDef { const char *id, *zh, *en, *diff; double x, z, yaw; const Gate* cps; int32_t cpN; const double (*pts)[3]; int32_t ptN; double len, par; }; // pts：x, z, 离起点的路程
extern const ActivityDef kActivities[]; extern const int32_t kActivityCount;
extern const LineDef kLines[]; extern const int32_t kLineCount;

/* 动作名的零件。move >= 0 是流派动作，名字在 kMoves 里；否则按转、翻、抓拼 */
struct TrickName { int32_t move = -1; bool sw = false, forward = false, front = false, big = false; int32_t flips = 0, half = 0, grab = 0; };
/* 拼成中文或英文（UTF-8），返回写了几个字节；cap 给 96 就够 */
int32_t trickText(const TrickName& n, bool english, char* out, int32_t cap);
double landedShare(double quality);                          // 落得多稳，分打几折：0.5 到 1

enum class Tip : int32_t { Catch, Back, Skid, Bottom, Washout, Nose, Brake, Good };
enum class Quit : int32_t { User, LeftStart, LeftArea, NoKicker, NoTrick, NoDrop };
/* 规则事件，v 里按这里的顺序放数 */
enum class GameEventKind : int32_t {
  Ready,       // 活动
  Abort,       // 活动, Quit
  Go,          // 活动
  Gate,        // 第几个, time, 偏门中心, 还剩几个
  Miss,        // 第几个, 罚几秒
  Near,        // 分, 净距
  Jump,        // 第几个台子, 分, dist, height；name
  Chain,       // 连了几个, 分；name（弯没有名字，move 是 -1）
  Hit,         // 分, 倍数, 连了几个；name
  Drop,        // 落差, 分, LandKind
  Result,      // 活动, 有效, 摔了几次, time, score, missed, 奖牌 0 到 3, best, 几跳或最长连段
  Record,      // 活动, 头一次, time, score
  Trick,       // 分, LandKind（流派动作是 4）, quality, 倍数, 连段, spin, flip, time, height, dist, perfect, 最近做过几次；name
  ComboLost, ComboBank, // 分, 连段, 倍数
  Turn,        // 刃 1 / -1, 质量 0 到 100, 走刃比例, 圆不圆, 转角, 弧长, 半径, 最大 g, 入弯速度, 最大搓雪角
  Coach,       // Tip
  LineOn, LineOff, // 线路
  LineCheck,   // 线路, 第几个, 一共几个, time
  LineDone,    // 线路, time, score, 最高速度, 最长滞空, 摔了几次, 有效, 奖牌, 漏了几个
};
struct GameEvent { GameEventKind kind = GameEventKind::Ready; double t = 0; int32_t n = 0; double v[12] = {}; TrickName name; };

struct Turn { bool has = false; double side = 0, quality = 0, carve = 0, round = 0, angle = 0, length = 0, radius = 0, maxG = 0, speed = 0, maxSlip = 0; };
struct RideStats { double crashes = 0, distance = 0, descent = 0, time = 0, airTime = 0, airHeight = 0, airDist = 0, maxG = 0, topSpeed = 0, bestTrick = 0; TrickName bestName; double turns = 0, cleanTurns = 0, turnSum = 0, bestTurn = 0, carved = 0; };
struct RunView { bool on = false; int32_t id = -1; bool running = false; double time = 0, score = 0; int32_t gate = 0, gates = 0, missed = 0, jumps = 0, chain = 0; double left = -1; bool valid = true, hasTarget = false; double targetX = 0, targetZ = 0; }; // left：限时的还剩几秒，不限时 -1
struct GameView { double total = 0; int32_t combo = 0; double mult = 1, points = 0, left = 0; bool hasLast = false; TrickName last; double lastScore = 0; RideStats ride; Turn lastTurn; RunView run; int32_t line = -1; }; // left：连段还剩多少，1 到 0
enum class Task : int32_t { Switch, Carve, Flat, Pipe, Bowl }; // 小任务：倒滑米数、连着几个干净弯、平花连几个、管里连几跳、大碗里几个大弯

struct RulesData;
class Rules {
 public:
  explicit Rules(const World& world, const ActivityDef* acts = kActivities, int32_t actN = kActivityCount, const LineDef* lines = kLines, int32_t lineN = kLineCount); // 最多 64 个活动、32 条线路，数组要活得比它久
  ~Rules();
  Rules(const Rules&) = delete; Rules& operator=(const Rules&) = delete;
  bool start(int32_t act, const View& st, const double* fromXZ = nullptr); // fromXZ：从中途开始时，从这里算起
  void stop();
  int32_t nearby(double x, double z, double radius = 12) const; // 最近的活动起点，没有是 -1
  void setGoofy(bool on);
  void setBest(int32_t act, bool has, double time, double score); // 读档后把旧纪录告诉它
  /* 在水平位置 inBowl（粉雪大碗）时大弯才算进那个小任务 */
  void update(double dt, const View& st, const Event* ev, int32_t n, bool inBowl = false);
  void view(GameView& out) const;
  double task(Task t) const;                                 // 现在连到几
  bool target(double& x, double& z) const;                   // 下一个门；每帧拿去给 Sim::setLookTarget
  int32_t eventCount() const; const GameEvent& event(int32_t i) const; void clearEvents(); // 最多存 200 条，满了丢最旧的 50 条
  size_t stateSize() const; void save(void* out) const; void load(const void* in); // 整份状态，可以按字节拷
  void resetRide();
 private:
  RulesData* d_;
};
} // namespace sbcore
