/* 由 tools/sim/coregen.mjs 生成，不要手改。 */
#pragma once
#include <cstdint>

namespace sbcore {
/* 动作编号。前 48 个是正式动作，后 8 个是顺手动作（不计分、不用解锁） */
namespace moves { enum : int32_t { indy, melon, sp180, sp360, nose, tail, method, sw360, sp540, stretch, slow360, treesweep, toe_drag, heel_drag, swap, deep, toe_lay, heel_lay, push2, carve360, swap180, layspin, ice_arc, wall, press_nose, press_tail, nose180, tail180, nose360, tail360, nosepop360, swaproll, boardslide, hand_spin, nose_flip, ice720, backflip, frontflip, sp360g, sp540g, backflip_g, cork540, handplant, sp720, cork720, sp900, dbackflip, dcork1080, bonk, save_spin, kipup, pose_a, pose_b, dodge_l, dodge_r, speed_check }; }
constexpr int32_t kMoveCount = 48, kMoveAll = 56;
enum class Act : int32_t { None, Arc, Hop, Loop, Press, Spin, Slide, Layspin, Kip, Pose, Dodge, SpeedCut };
struct AirDef { double half, flip, tilt; int32_t grab; double tmin; bool tweak; double pitch, roll, yaw; bool open, sw, tree, plant, wall; double press, count, axis; };
struct GroundDef { Act act; double side, g, low, edge; bool hasLow, hasEdge, hasDur; double dur[2], v; int32_t snow; double half, h, slash, end; bool roll, hand; double lay; }; // snow 1 只在冰上 2 只在软雪
struct MoveDef { const char *id, *zh, *en, *whatZh, *whatEn; int32_t style, slot, size; bool air, starter, extra, clip; AirDef a; GroundDef g; }; // slot 1 = Q、2 = E；clip 表示有自己的姿势片段
extern const MoveDef kMoves[kMoveAll];
/* 自动小动作表，每一列的含义见 src/game/automoves.data.js。id 是动作编号；own 是刻滑摸雪那种不占间隔的 */
namespace autowhen { enum : int32_t { Any, Straight, Turn, Late, Swap, Between, Slow, Bump }; }
struct AutoRow { int32_t style, id, when; double v[2], g[2], lean[2], hold; int32_t snow; double slope[2], w; bool own; double rate[2], skip[2], amount[2], dur[2], low, press; bool hop, spin; };
struct AutoPace { double gap[2], set[2], inner[2], rest[2]; };
constexpr int32_t kAutoRows = 24;
extern const AutoRow kAuto[kAutoRows];
extern const AutoPace kAutoPace[4];
} // namespace sbcore
