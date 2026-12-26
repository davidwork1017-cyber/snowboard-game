/* 由 tools/sim/coregen.mjs 生成，不要手改。 */
#pragma once
#include <cstdint>

namespace sbcore {
/* 动作编号。前 48 个是正式动作，后 9 个是顺手动作（不计分、不用解锁） */
namespace moves { enum : int32_t { indy, melon, sp180, sp360, nose, tail, method, sw360, sp540, stretch, slow360, treesweep, toe_drag, heel_drag, swap, deep, toe_lay, heel_lay, push2, carve360, swap180, layspin, ice_arc, wall, press_nose, press_tail, nose180, tail180, nose360, tail360, nosepop360, swaproll, boardslide, hand_spin, nose_flip, ice720, backflip, frontflip, sp360g, sp540g, backflip_g, cork540, handplant, sp720, cork720, sp900, dbackflip, dcork1080, bonk, save_spin, kipup, pose_a, pose_b, dodge_l, dodge_r, speed_check, shifty }; }
constexpr int32_t kMoveCount = 48, kMoveAll = 57;
enum class Act : int32_t { None, Arc, Hop, Loop, Press, Spin, Slide, Layspin, Kip, Pose, Dodge, SpeedCut };
struct AirDef { double half, flip, tilt; int32_t grab; double tmin; bool tweak; double pitch, roll, yaw; bool open, sw, tree, plant, wall; double press, count, axis; };
struct GroundDef { Act act; double side, g, low, edge; bool hasLow, hasEdge, hasDur; double dur[2], v; int32_t snow; double half, h, slash, end; bool roll, hand; double lay; }; // snow 1 只在冰上 2 只在软雪
struct MoveDef { const char *id, *zh, *en, *whatZh, *whatEn; int32_t style, slot, size; bool air, starter, extra, clip; AirDef a; GroundDef g; }; // slot 1 = Q、2 = E；clip 表示有自己的姿势片段
extern const MoveDef kMoves[kMoveAll];
/* 自动小动作表，每行一个动作。同一个流派里条件都合适的，按 w 抽一个，刚做过的不接着做。[2] 都是 [最少, 最多]
     style, id      流派；动作编号，和 kMoves 的下标一样
     when           什么时候：Any 都行，Straight 直着滑，Turn 弯里，Late 弯的后半段，Swap 换刃时板放平的那一下，Between 两个弯之间，Slow 正在刹车，Bump 前面有个小包，Glide 松着手滑，直着或者自己慢慢斜过去都算，Press 按着下压拐的弯
     v              速度 m/s
     g, lean, hold  侧向加速度，重力的几倍；身体倾角，度；这两项要连着满足多少秒。Turn 又不是 own 的，一入弯就开始，只看上一个弯倾到过 lean 的最少值没有
     snow, slope    雪：0 都行，1 只在压实的雪，2 只在松雪；坡度，度
     w              权重
     own, every     own 是刻滑摸雪，不占间隔；够条件的弯几个里做一次，第一组是常摸，第二组是偶尔，用哪组看 Params::autoV.often
     amount, dur    幅度，0 到 1，0.5 以上手才碰到雪；做多久 s
     low, press     幅度为 1 时腿蹲多深；压哪头，1 板头，-1 板尾，0 不压
     hop, spin      真的离地小跳；在雪上转半圈成倒滑，过几秒自己转回来
     eyes           做的时候一直看着前面，快过 v 的最大值、前面有树石或落差就收
   AutoPace 是每个流派多久做一次：gap 一组做完到下一组隔多少秒，set 一组连着做几个，inner 组里两个之间隔多少秒，rest 两组之间再空几个弯，glide 松着手滑时隔够 gap 以后再多等多少秒 */
namespace autowhen { enum : int32_t { Any, Straight, Turn, Late, Swap, Between, Slow, Bump, Glide, Press }; }
struct AutoRow { int32_t style, id, when; double v[2], g[2], lean[2], hold; int32_t snow; double slope[2], w; bool own; double every[2][2], amount[2], dur[2], low, press; bool hop, spin, eyes; };
struct AutoPace { double gap[2], set[2], inner[2], rest[2], glide; };
constexpr int32_t kAutoRows = 35;
extern const AutoRow kAuto[kAutoRows];
extern const AutoPace kAutoPace[4];
/* 按键组合表：没有提示时按 Q / E 做什么。核心照它做，暂停菜单也直接照它列。
   同一个 style、where、slot、shift 有几行时从上往下试，条件满足、又有做得成的就用那一行。玩家关掉的、没学会的都跳过（kMoves[id].starter 是不用学的）
     where          0 空格（按着空格时，或者离地 0.25 秒内按），1 在雪上直接按，2 在空中按、没用过空格组合
     slot, shift    1 = Q、2 = E；要不要按着 Shift（Input::shift）
     dir, bend, sw  要按着 A / D；起跳时要踩着一条刃；要倒滑
     mix            做得成的几个换着来；为假就按 ids 的次序，前面的先试
     n, ids         有几个动作；动作编号
     air, v         和 ids 一一对应：空格和空中那几行，这个流派至少要多少秒滞空；雪上那几行，至少要多快 m/s。0 表示没有要求 */
struct ComboRow { int32_t style, where, slot; bool shift, dir, bend, sw, mix; int32_t n, ids[5]; double air[5], v[5]; };
constexpr int32_t kComboRows = 40;
extern const ComboRow kCombos[kComboRows];
} // namespace sbcore
