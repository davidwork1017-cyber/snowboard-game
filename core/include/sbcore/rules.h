/* 规则：动作计分、连段、弯道评分、教练提示、活动、线路、奖牌、小任务。照网页版的 index.js、tricks.js、carve.js、activities.js、lines.js、styles.js。
   只读公开状态和核心事件，不改物理，也没有随机。每帧在 Sim::advance 之后调一次 update，把这一帧的事件全给它，然后两边各自清空事件。
   结果和帧长有关（弯道、计时按帧累计），对数时用 1/60 秒一帧。存档、解锁、界面文字不在这里。 */
#pragma once
#include "sbcore/sbcore.h"

namespace sbcore {
/* 门：tx, tz 是穿过的方向，half 是半宽；hasDir 为假时由前后两点定方向。d 只有线路用：离起点的路程 */
/* 存档格式开始 */
struct Gate { double x, z, tx, tz, half; bool hasDir; double d; };
/* 存档格式结束 */
enum class ActKind : int32_t { Gates, Trees, BigAir, Freestyle, Link, Butter, Pipe, Cliff }; // 旗门 穿林 大跳 自由式 连弯 平花 半管 跳崖
enum class Only : int32_t { None, Flip, Spin, Grab };         // 只算哪类动作
/* par 金牌用时（没有是 0），gold 金牌分数，time 限时，radius 场地半径，style 要用的流派（-1 不限） */
struct ActivityDef { const char *id, *zh, *en, *noteZh, *noteEn; ActKind kind; double x, z, yaw; const Gate* gates; int32_t gateN; bool hasFinish; Gate finish; double par, gold, time, radius; bool wide; int32_t style; Only only; };
struct LineDef { const char *id, *zh, *en, *diff; double x, z, yaw; const Gate* cps; int32_t cpN; const double (*pts)[3]; int32_t ptN; double len, par; }; // pts：x, z, 离起点的路程
extern const ActivityDef kActivities[]; extern const int32_t kActivityCount;
extern const LineDef kLines[]; extern const int32_t kLineCount;

/* 动作名的零件。move >= 0 是流派动作，名字在 kMoves 里；否则按转、翻、抓拼 */
/* 存档格式开始 */
struct TrickName { int32_t move = -1; bool sw = false, forward = false, front = false, big = false; int32_t flips = 0, half = 0, grab = 0; };
/* 存档格式结束 */
/* 拼成中文或英文（UTF-8），返回写了几个字节；cap 给 96 就够 */
int32_t trickText(const TrickName& n, bool english, char* out, int32_t cap);
int32_t medalCap(const ActivityDef& act, double missed);      // 漏了这么多道门，最好能拿几等：3 金 2 银 1 铜。漏门不超过两成才有金，不超过三成才有银，向下取整，至少一道；终点不算门
double landedShare(double quality);                          // 落得多稳，分打几折：0.5 到 1

enum class Tip : int32_t { Catch, Back, Skid, Bottom, Washout, Nose, Brake, Good };
enum class Quit : int32_t { User, LeftStart, LeftArea, NoKicker, NoTrick, NoDrop }; // 活动放弃的原因：自己退出（换活动也算） 离开起点 离开场地 跳台都过去了 一个动作都没做 没有跳崖
/* 线路作废的原因：到终点但漏太多 / 离线超过 110 米满 3 秒 / 回安全点 / 上缆车 / 出边界被送回 / 一步挪了 25 米以上 / 外面调了 clearLines / 同一刻还滑完了一条更长的，成绩记给那条
   / 倒带退得太远，满 3 秒没回到认定过的那一段（比如退回起点之前） */
enum class LineEnd : int32_t { Missed, LeftLine, SafePoint, Lift, Bounds, Moved, Cleared, Longer, Rewound };
/* 小任务断掉的原因：摔倒 / 倒带或回安全点 / 站反了 / 弯没刻好 / 太久没接上 / 停下了 */
enum class TaskEnd : int32_t { Crash, Moved, Stance, Skid, Timeout, Stopped };
/* 规则事件，v 里按这里的顺序放数 */
enum class GameEventKind : int32_t {
  Ready,       // 活动
  Abort,       // 活动, Quit
  Go,          // 活动
  Gate,        // 第几个, time, 偏门中心, 还剩几个
  Miss,        // 第几个, 罚几秒
  Near,        // 分, 净距, 这一趟第几棵
  Jump,        // 第几个台子, 分, dist, height；name
  Chain,       // 连了几个, 分；name（弯没有名字，move 是 -1）
  Hit,         // 分, 倍数, 连了几个；name
  Drop,        // 落差, 总分, LandKind, 其中的动作分；name（动作分是 0 时没有名字）。落差分是总分减动作分
  Result,      // 活动, 有效, 摔了几次, time, score, missed, 奖牌 0 到 3（倒带过的是 0；旗门漏多了压到银或铜）, best（跳崖是记分那一跳的落差）, 几跳或最长连段（跳崖是记分那一跳的动作分）, 擦过几棵树
  Record,      // 活动, 头一次, time, score
  Trick,       // 分, LandKind（流派动作是 4）, quality, 倍数, 连段, spin, flip, time, height, dist, perfect, 最近做过几次；name
  ComboLost, ComboBank, // 分, 连段, 倍数
  Turn,        // 刃 1 / -1, 质量 0 到 100, 走刃比例, 圆不圆, 转角, 弧长, 半径, 最大 g, 入弯速度, 最大搓雪角
  Coach,       // Tip
  LineOn, LineOff, // 线路
  LineCheck,   // 线路, 第几个, 一共几个, time
  LineDone,    // 线路, time, score, 最高速度, 最长滞空, 摔了几次, 有效, 奖牌, 漏了几个
  /* 下面几种网页版没有，专给界面用 */
  LineVoid,    // 线路, LineEnd, time, 过到第几个, 一共几个, 漏了几个, 有效。认定过的线路没滑成就有这一条，和 LineDone 二选一。LineOff 只在换地方和离线太远时有，排在它前面，看 LineVoid 就够
  TaskLost,    // Task, 断之前到几, TaskEnd
  ChainLost,   // 活动, 断之前连了几个。连弯、平花、半管活动里的连段断了
};
struct GameEvent { GameEventKind kind = GameEventKind::Ready; double t = 0; int32_t n = 0; double v[12] = {}; TrickName name; };

/* 存档格式开始 */
struct Turn { bool has = false; double side = 0, quality = 0, carve = 0, round = 0, angle = 0, length = 0, radius = 0, maxG = 0, speed = 0, maxSlip = 0; };
struct RideStats { double crashes = 0, distance = 0, descent = 0, time = 0, airTime = 0, airHeight = 0, airDist = 0, maxG = 0, topSpeed = 0, bestTrick = 0; TrickName bestName; double turns = 0, cleanTurns = 0, turnSum = 0, bestTurn = 0, carved = 0; };
/* 存档格式结束 */
struct RunView { bool on = false; int32_t id = -1; bool running = false; double time = 0, score = 0; int32_t gate = 0, gates = 0, missed = 0, jumps = 0, chain = 0, trees = 0; double left = -1; bool valid = true, hasTarget = false; double targetX = 0, targetZ = 0; }; // left：限时的还剩几秒，不限时 -1；gates 不含终点；trees 擦过几棵树
/* 存档格式开始 */
constexpr int32_t kLineChecks = 64;                           // 一条线路最多几个检查点
/* 存档格式结束 */
/* 认定了的线路。刚认定那一刻用时就是从出发算起的。check 过到第几个（漏掉的也算过），进度条是 check / checks；missed 漏了几个，超过 mayMiss 到终点也不算；
   valid 倒带过就是假；gold、silver、bronze 是三条奖牌线（秒），没有奖牌的线路是 0；lost 离线多少秒了，到 3 作废；splits 是过每个检查点的用时，和旧成绩比快慢用 */
struct LineRun { bool on = false; int32_t id = -1; double time = 0; int32_t check = 0, checks = 0, missed = 0, mayMiss = 0; bool valid = true; double gold = 0, silver = 0, bronze = 0, score = 0, topSpeed = 0, airTime = 0, crashes = 0, lost = 0; double splits[kLineChecks] = {}; int32_t splitN = 0; };
struct GameView { double total = 0; int32_t combo = 0; double mult = 1, points = 0, left = 0; bool held = false; bool hasLast = false; TrickName last; double lastScore = 0; RideStats ride; Turn lastTurn; RunView run; int32_t line = -1; LineRun lineRun, lineDone; }; // left：连段还剩多少，1 到 0；held：在旗子上按了 Q，动作还没做完，left 停着不走；line 和 lineRun.id 一样；lineDone 是最近滑完的那条（on 为真才有）
enum class Task : int32_t { Switch, Carve, Flat, Pipe, Bowl }; // 小任务：倒滑米数、连着几个干净弯、平花连几个、管里连几跳、大碗里几个大弯

/* 界面要显示什么，读哪里（G 是 GameView，E 是事件，A 是 kActivities[编号]，L 是 kLines[编号]）
   活动
     名称、种类            A.zh / A.en、A.kind，编号在 G.run.id；G.run.on 为假就没有活动
     准备、已出发          G.run.running；E Ready、Go
     计时                  G.run.time（已含漏门罚时）；限时的用 G.run.left，不限时是 -1
     分数、连段            G.run.score、G.run.chain；断了 E ChainLost
     第几道门、共几道      G.run.gate、G.run.gates；大跳用 G.run.jumps，共几跳取 gates 和 3 里小的
     漏门、贴树            G.run.missed、G.run.trees；当时弹字用 E Miss、Near
     落差、半管动作、大跳  E Drop、Hit、Jump，动作名用 trickText
     跳崖的分项            当时读 E Drop：v[1] 总分，v[3] 动作分，两个相减是落差分，动作分大于 0 才显示动作名。结算读 E Result：v[4] 总分，v[7] 落差几米，v[8] 动作分；要显示动作名就记住总分最高的那条 Drop
     下一道门在哪          G.run.hasTarget、targetX、targetZ
     倒带过不计成绩        G.run.valid 为假
     结算、新纪录          E Result，随后有新纪录才有 E Record；奖牌线用 A.par 或 A.gold
     没做完就结束          E Abort 和 Quit。每个 Ready 之后，必有一条 Result 或 Abort
   线路（有活动时网页版不显示线路，但照样在跟）
     认定了哪条            G.lineRun.on、id，名称和难度是 L.zh / L.en、L.diff；E LineOn
     计时                  G.lineRun.time，E LineOn 那一刻就是从出发算起的
     进度                  G.lineRun.check / checks；漏了几个 missed，最多能漏 mayMiss
     倒带过不计最佳        G.lineRun.valid 为假
     金银铜线              G.lineRun.gold、silver、bronze，0 是没有
     比上次快多少          E LineCheck 的 time 减去旧成绩的第几个 split
     快要作废              G.lineRun.lost 从 0 涨到 3
     滑完                  E LineDone；要存的每段用时在 G.lineDone.splits，网页版存档前四舍五入到 0.1 秒
     没滑成                E LineVoid 和 LineEnd。每个 LineOn 之后，必有这条线路的一条 LineDone 或 LineVoid
   滑行
     总分、连击            G.total、combo、mult、points，left 是倒计时条，held 为真时停着，条子要换个样子；E Trick、ComboBank、ComboLost
     弯道评分              E Turn 或 G.lastTurn
     教练提示              E Coach
     小任务到几            Rules::task；断了 E TaskLost
     这次滑行的统计        G.ride
   例外：resetRide、load 是外面主动调的，不发事件，调完重读一遍状态。
   课程和上手提示在 school.h。还留在界面层、要自己做的东西列在 README 里。 */
/* 格式变了就加一：Saved（在 rules.cpp）增减字段、改数组大小，活动或线路增减、换顺序都算。sbtest self 会查漏改 */
constexpr int32_t kRulesVersion = 2;
struct RulesData;
class Rules {
 public:
  explicit Rules(const World& world, const ActivityDef* acts = kActivities, int32_t actN = kActivityCount, const LineDef* lines = kLines, int32_t lineN = kLineCount); // 最多 64 个活动、32 条线路，每个活动最多 63 道门，超了 overflowed() 为真。数组要活得比它久
  ~Rules();
  Rules(const Rules&) = delete; Rules& operator=(const Rules&) = delete;
  /* 正在玩别的会先退出，发一条 Abort */
  bool start(int32_t act, const View& st, const double* fromXZ = nullptr); // fromXZ：从中途开始时，从这里算起
  void stop();
  int32_t nearby(double x, double z, double radius = 12) const; // 最近的活动起点，没有是 -1
  void setGoofy(bool on);
  void setBest(int32_t act, bool has, double time, double score, double missed = 0); bool best(int32_t act, double& time, double& score, double& missed) const; // 最好成绩：没有返回假。读档后把旧纪录告诉它；missed 是那一趟漏了几道门
  /* 在水平位置 inBowl（粉雪大碗）时大弯才算进那个小任务 */
  void update(double dt, const View& st, const Event* ev, int32_t n, bool inBowl = false);
  void view(GameView& out) const;
  double task(Task t) const;                                 // 现在连到几
  bool target(double& x, double& z) const;                   // 下一个门；每帧拿去给 Sim::setLookTarget
  int32_t eventCount() const; const GameEvent& event(int32_t i) const; void clearEvents(); // 最多存 200 条，满了丢最旧的 50 条
  size_t stateSize() const; void save(void* out) const; bool load(const void* in, size_t size); // 整份状态，开头 4 个字节是格式版本。版本或大小不对返回假，什么都不改。里面活动和线路按编号存，只用于同一次运行；玩家存档用 best、setBest，按活动的 id 存
  void resetRide();                                          // 这次滑行的总分、连段、统计清零，不发事件
  void clearLines();                                         // 传送、上课之前调：正在跟的线路全丢掉
  bool overflowed() const;                                   // 活动、线路、门或事件超过上限，丢了一些。正常内容不会出现，出现就是错，要报出来
 private:
  RulesData* d_;
};
} // namespace sbcore
