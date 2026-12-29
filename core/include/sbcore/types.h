/* 输入、天气、事件和各种编号。 */
#pragma once
#include "sbcore/moves_table.h"
#include "sbcore/world.h"

namespace sbcore {
constexpr double kStep = 1.0 / 240;

struct Input {                        // 超范围的值会夹住，非有限值当 0
  double steer = 0, crouch = 0, brake = 0, spin = 0, flip = 0, push = 0;
  bool jump = false, interact = false, walk = false, analog = false; // walk 是上下板键；analog 表示手柄，不走键盘曲线
  int32_t grab = 0, act = 0;          // grab 0 到 5；act 1、2 是两个动作键
  bool hasMove = false, hasFace = false, hasLean = false;
  double moveX = 0, moveZ = 0;        // 步行：世界方向，长度 0 到 1
  double face = 0, lean = 0;          // 步行时身体朝向；空翻的前后倾向，不给就用 crouch - brake
  double press = 0;                   // 下压，0 到 1
  bool shift = false;                 // Shift 按着没有。Shift + Q / E 的组合只认它，不看 press
  bool hasView = false; double viewYaw = 0; // 镜头朝向，和 heading 同一个算法；没有就不给
};
/* 存档格式开始 */
struct Weather { double windX = 0, windZ = 0, gust = 0, tempC = -5, freshSnow = 0; };
/* 存档格式结束 */

/* 存档格式开始 */
enum class Mode : int32_t { Ready, Ride, Skate, Air, Crash, Getup, Hike, Lift };
enum class Assist : int32_t { Casual, Standard, Real };
enum class Style : int32_t { Free, Carve, Flat, Park };
enum class Stage : int32_t { Wind, Go, Leave };               // 动作三段：起手、做动作、收尾
/* 摔倒的种类和原因、落地原因、撞到什么，共用一套编号 */
enum class Cause : int32_t { None, Land, Catch, Washout, Nosedive, Rock, Tree, Post, Wall, Other, Bottom, Tilt, Yaw, Forward, Backward, Spin, Edge, Grip, Fore, Powder, Scrape, Pole, Net };
enum class LandKind : int32_t { Clean, Sketchy, Hand, Crash };
enum class Miss : int32_t { None, NoLift, Bump, Crash, Speed, Style, Hike, Lift };       // 动作没做成的原因
enum class CutWhy : int32_t { Jump, Lift, SafePoint, Rewind, Load };
enum class Drive : int32_t { None, Skate, Pump, Tuck, Shuffle }; // 按住 W 时的发力动作
enum class Gait : int32_t { Stand, Walk, Jog, Climb, Slide, Air, Leave, Enter };
enum class Foot : int32_t { Leave, Walk, Enter };             // 正在脱板、走、正在上板
/* 提示的缘由，和 moves.js 的 WHY 一样 */
enum class Why : int32_t { None, Lip, Roll, Steep, Wall, Bank, Hop, Bump, Arc, Link, Rhythm, Cruise, Brake, Ice, Powder, Object, Sapling, Gap, Gate, Land, Save, Gust, Getup, Pose };
/* 存档格式结束 */

/* 事件。v 里按下面的顺序放数；布尔写 0 / 1，编号用上面的枚举 */
enum class EventKind : int32_t {
  Start,       // 无
  Finish,      // time
  Error,       // 无
  Cut,         // CutWhy, x, z
  Skate,       // on
  Strap,       // 前脚 1 后脚 0, on
  Hike,        // on, run
  Step,        // land, jump, v
  Pop,         // charge
  Takeoff,     // speed, vy, jumped, charge, x, z, pred
  Land,        // quality, LandKind, Cause, vn, load, fallHeight, rem, tilt, yaw, speed, x, z, switch, 然后同 Trick 的前 12 项
  Trick,       // time, height, dist, spin, flip, roll, grab, grabTime, jumped, takeSwitch, minor, 占位 0, LandKind, quality, switchLand
  Thud,        // v, Cause
  Getup,       // Cause
  Crash,       // Cause 种类, Cause 原因, impulse, speed, x, z, dirX, dirY, dirZ, 障碍的 Cause（不是撞上障碍的是 None）, 撞击方向 nx, nz（从障碍指向人）, 正面速度
  Offer,       // slot, 动作编号, tier, Why, t0, link, 换掉的动作（没有是 -1）
  Ahead,       // x, y, z, t, T
  Move,        // 动作编号, Style, 空中 1, perfect, chain, small, tier, Why, 换掉的动作（没有是 -1）, auto（自动做的小动作）, 地点编号（不在固定地点是 -1）
  MoveAdd,     // 同 Move
  MoveMiss,    // 动作编号, Miss, Stage, small, auto, 地点编号
  MoveDone,    // 动作编号, Style, perfect, chain, score, small, tier, Why, turns, auto, 地点编号
  Fast,        // on
  Bottom,      // v
  Bump,        // Cause, soft, v, h, 撞击方向 nx, nz（从障碍指向人）, 正面速度
  Bounds, Stuck /* flat */, Rescue, SafePoint /* x, z */, Rewind /* sec */, Lift /* on, 编号 */, StyleChange, /* from, to */
  SpotReady,   // 地点下标, 按 Q 会做的动作, glide（这次不蹬，照常滑出去再做）：这个地点开始能按了
  SpotHit,     // 地点下标, 动作编号, perfect：按下去触发了
  SpotPass     // 地点下标, SpotWhy：滑过去了没做。能按却没按是 0，否则是当时不能按的原因
};
enum class Board : int32_t { Ok, NotNow, BadLine, TooLong }; // 上缆车的结果：上去了 / 现在的状态上不了（空中、摔倒、已经在车上）/ 线不到两个点 / 点数超过 kLiftCap
struct Event { EventKind kind = EventKind::Start; int64_t tick = 0; double t = 0; int32_t n = 0; double v[25] = {}; };
/* 核心自己做的小动作发出来的事件。计分、任务、课程一律不看；动画和声音可以用 */
inline bool byItself(const Event& e) { return e.kind == EventKind::MoveMiss ? e.v[4] != 0 : (e.kind == EventKind::Move || e.kind == EventKind::MoveAdd || e.kind == EventKind::MoveDone) && e.v[9] != 0; }
} // namespace sbcore
