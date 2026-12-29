/* 单板滑雪核心的对外接口。包含这一个文件就够了。
   米、秒、弧度；x 东、y 上、z 南；全部 double；固定 1/240 秒一步。
   C++17。不用异常、RTTI、全局可变状态、系统时间、隐藏随机数。构造时一次分配完，之后每一步不再分配内存。
   Sim 不是线程安全的：一个 Sim 同一时刻只在一个线程里用。World 的函数是只读的，可以多个线程一起调；
   想在别的线程里往前推演，另建一个 Sim，load 同一份 Snapshot，关掉 setRecording，再 step。 */
#pragma once
#include "sbcore/params.h"
#include "sbcore/spots.h"
#include "sbcore/state.h"
#include "sbcore/terrain.h"

namespace sbcore {
struct OfferView { int32_t slot = 0, id = -1; double t = 0, lead = 0; int32_t tier = 1; Why why = Why::None; }; // slot 1 = Q、2 = E；t 还有几秒到最佳时机
/* 正在做的动作：姿势只看这一份。phase 从 0 到 1，cut[0]、cut[1] 是起手和收尾的分界。
   dir 转动方向（右为正），side 踩哪条刃（1 前刃，-1 后刃，0 不分） */
/* 场合：lesson 正在上课，或者计分类活动进行中（ActKind 里除了 Gates 和 Trees 的六类；提示按上课的密度给，不自动做小动作）；run 正在计分活动或线路里（中等台口也一个不漏，自动动作不做离地和转圈的）；busy 现在别自动做小动作（前面有别人、过场） */
struct Scene { bool lesson = false, run = false, busy = false; int32_t act = -1; bool spot = false; /* 上课，但这一步要用固定的特技地点：照 SchoolView 的 spot 填 */ }; // act 正在进行的活动编号，没有是 -1；活动专用的特技地点靠它出现，计分类活动里也靠它知道不是在上课
/* 自动小动作。amount 总强度 0 到 1，乘在每个动作的幅度和身体动作上；often 刻滑摸雪：true 够深的弯基本每弯都摸，false 四到六个弯一次；revert 平花允许自己转半圈成倒滑、几秒后转回来；inRun 活动和线路里：0 不做，1 不做离地和转圈的，2 照常；seed 随机种子，0 用默认的 */
struct AutoOptions { bool on = true; double amount = 1; bool often = true, revert = true; int32_t inRun = 1; uint32_t seed = 0; };
struct MoveView { bool on = false; int32_t id = -1; Style style = Style::Free; bool air = false; double phase = 0; Stage stage = Stage::Wind; double dir = 0, turns = 0, dur = 0; bool perfect = false; double chain = 0, cut[2] = {0, 1}, side = 0; bool small_ = false; int32_t grabId = -1; double grabT = 0; bool hasHand = false; Vec3 hand; bool auto_ = false; double amount = 0; }; // auto_ 自动做的小动作，amount 是它的幅度 0 到 1；不是自动动作时是 1，没有动作时是 0
/* 最近一次撞上障碍。fell 真摔了，没摔就是撑住了；kind 障碍种类；nx nz 撞击方向，世界坐标水平单位向量，从障碍指向人；v 正面速度 m/s；t 撞上以后过了几秒。擦过幼树不算 */
struct HitView { bool on = false, fell = false; Cause kind = Cause::None; double nx = 0, nz = 0, v = 0, t = 0; };
struct CrashView { bool on = false; Cause kind = Cause::None, why = Cause::None; double impulse = 0, t = 0, speed = 0, side = 0; Vec3 dir; };
struct HikeView { bool on = false; double speed = 0, strap = 0; Foot ph = Foot::Walk; double u = 0; bool run = false; Gait gait = Gait::Stand; double phase = 0, face = 0, up = 0; bool air = false; double vy = 0, airT = 0; bool slide = false; double land = 0; int32_t foot = 0; bool hasBoard = false; Vec3 boardPos; Quat boardQuat; };
struct PumpView { bool on = false; Drive kind = Drive::None; double phase = 0, power = 0, side = 0; };
enum class Hint : int32_t { None, Walk, Safe, Board };       // 可以改成步行 / 可以回安全点 / 这里可以上板

/* 给画面、声音、姿势看的一份。和网页版 sim.state 一一对应 */
struct View {
  Mode mode = Mode::Ready; bool finished = false; int64_t tick = 0; double time = 0; int32_t cut = 0; // cut 变了：位置不连续，别插值，切镜头
  Vec3 pos, vel, angVel, normal, com; Quat quat;            // pos 是板底中心；normal 是板下雪面的朝向
  bool switchStance = false;                                // 正在倒滑
  double footFront = 0, footRear = 0, footWidth = 0;        // 固定器角度（度，正 = 朝板头）和两脚距离，随流派变
  double heading = 0, edge = 0, slip = 0, carve = 0, leanFore = 0, leanSide = 0, compress = 0, gForce = 1, speed = 0, crouch = 0, brake = 0, radius = 0; // radius：弯的半径，几乎直走时是无穷大；compress：腿压缩 0 到 1；crouch：腿要去的长度 m
  bool inAir = false; double airTime = 0, airHeight = 0, spin = 0, flip = 0, roll = 0, tuck = 0; int32_t grab = 0;
  bool hasLanding = false; Vec3 landing; double landingIn = 0; // 预测落点，几秒后落地
  double nose = 0, tail = 0, toe = 0, heel = 0, load = 0;   // 各处接触 0 到 1，load 是雪面支持力 N
  double sprayRate = 0, spraySide = 1; Vec3 sprayDir; double penetration = 0;
  SurfKind surface = SurfKind::Groomed;
  double charge = 0, windSpin = 0, windFlip = 0, catchRisk = 0, dive = 0, balance = 1; bool hand = false, fast = false, pipe = false; // fast：冲跳台太快；pipe：刚从陡墙飞出又落回墙上
  bool skate = false; double skatePhase = 0; bool skatePush = false; PumpView pump;
  double lookYaw = 0, lookPitch = 0; Hint hint = Hint::None; double upT = 0; // upT：起身进度 0 到 1
  HitView hit; double netDepth = 0;   // netDepth：陷在防护网里多深 m，没碰着是 0
  CrashView crash; HikeView hike; bool onLift = false; int32_t liftId = 0; double liftD = 0;
  bool waiting = false; double odometer = 0, windX = 0, windZ = 0;
  bool hasAhead = false; Vec3 ahead; double aheadAir = 0, aheadDist = 0, aheadSide = 0; // 远处大跳台的预告，默认不开
  Style style = Style::Free; int32_t offers = 0; OfferView offer[2]; MoveView move;
  double press = 0, overPress = 0;                          // 下压到几成，压过头打滑的程度，都是 0 到 1
  bool revert = false; double revertT = 0, revertDir = 0, rearOut = 0; // 正在换前后脚：进度 0 到 1，1 向右转、-1 向左；rearOut 后脚脱出固定器的程度
  int32_t spots = 0; SpotView spot[kSpotSeen];              // 前方 200 米以内、朝着那边滑的特技地点，近的在前
  int32_t focus = -1;                                       // 界面该显示 spot[] 里的第几个，没有是 -1：能按的优先，就是按 Q 会触发的那个
  bool autoSwitch = false;                                  // 这段倒滑是自动小动作转出来的（只有平花），3 到 8 秒后自己转回来；不算倒滑任务
  int32_t armed = 0;                                        // 空格按着时记住的组合键：0 没有，1 Q，2 E
  double twist = 0;                                         // 空中板相对身体拧了多少，弧度，正数是板头往右；quat 里已经算上了，给上身姿势用。不在空中是 0
  double scrub = 0;                                         // 眼看要撞树，替玩家搓一下的力度，0 到 1，不搓是 0
};
/* 按帧推进的结果：在 prev 和 cur 之间按 alpha 插值。prev.cut 和 cur.cut 不同时直接用 cur */
struct Frame { View prev, cur; double alpha = 0; int32_t steps = 0; };
/* 动作：长度 48，下标是 moves_table.h 的编号；传空指针当全没有。scout 打开远处大机会的预告 */
struct MoveChoice { const bool *owned = nullptr, *favourite = nullptr, *off = nullptr, *fresh = nullptr; bool scout = false; };

struct Core;
class Sim {
 public:
  explicit Sim(const World& world);                          // world 要活得比它久
  ~Sim();
  Sim(const Sim&) = delete; Sim& operator=(const Sim&) = delete;

  void reset(double x, double z, double speed = 0);          // 朝下坡
  void reset(double x, double z, double heading, double speed); // heading 0 = 朝 -z，向 +x 为正
  void start(double speed = 1.5); void finish();
  bool setStyle(Style s, bool force = false);                // 空中、摔倒时不行，返回假
  void setAssist(Assist a); void setGoofy(bool on);
  void setWeather(const Weather& w);                         // 每 12 步取一次
  void setScene(const Scene& s);                             // 现在是什么场合，变了就调；不进存档，读档后重新给一次
  void setAuto(const AutoOptions& o);                        // 自动小动作的开关和强度，滑行中随时可以改。seed 传 0：不重抽，接着用上次给的，reset 也用它；从没给过才用默认的
  /* 撞上障碍真摔了以后停稳、躺一会儿再起身，防护网把人兜住不反弹：总开关，默认开，只管休闲和标准两档。随时可以改，不进存档 */
  void setHitFall(bool on);
  void setAutoSlow(bool on);                                 // 替玩家自动减速的总开关，默认开，关了一点都不替他减。滑行中随时可以改，不进存档
  void setMoves(const MoveChoice& c); void clearMoves();     // 没调用过 setMoves 时整套动作不开
  void setLookTarget(bool on, double x = 0, double z = 0);
  Board boardLift(int32_t id, const Vec3* points, int32_t n, double speed = 0, double along = 0); // 点会抄进状态里，最多 kLiftCap 个；结果一定要看，不是 Board::Ok 就没上去
  bool exitLift(bool force = false);
  void crash(Cause kind, Cause why, double impulse);         // 外部造成的摔倒，比如被雪崩追上

  void step(const Input& in);                                // 恰好一步
  int32_t advance(double dt, const Input& in, Frame& f);     // 按帧时间，内部切成整数步，余量累计；返回走了几步。f 要接着上一帧的用

  const State& state() const; void view(View& out) const;
  int32_t eventCount() const; const Event& event(int32_t i) const; int64_t eventsLost() const; void clearEvents(); // 最多存 400 条，满了丢最旧的
  void save(Snapshot& s) const; bool load(const Snapshot& s); // 格式版本不对返回假，状态不变。只用于倒带、换线程推演和同一次运行里的保存恢复，不要当玩家存档
  void teleport(double x, double z, double yaw);             // 换个地方站好，速度清零，倒带快照清空
  double rewind(double seconds); void toSafePoint(bool skipNear = false); void setRecording(bool on); // 倒带快照每 0.1 秒一份，最多 12 秒
  bool overflowed() const;                                   // 有东西装不下，漏掉了一些（障碍、绕行点）。正常内容不会出现，出现就是错，要报出来

  /* 只读：从重心位置和速度推算落点，任何线程都能调 */
  static bool predictLanding(const World& w, const Vec3& com, const Vec3& vel, Landing& out);
  Core& core() { return *p_; } const Core& core() const { return *p_; } // 只给自动滑行和测试用
 private:
  Core* p_;
};
} // namespace sbcore
