/* 固定的特技地点表和查询。表由 tools/sim/spotpick.mjs 生成，在 src/spots_table.cpp。
   存档和旗子认 id，它不变也不重用；下标每次重新生成都可能变，只在运行时用，View 和事件里给的就是下标。 */
#pragma once
#include "sbcore/types.h"

namespace sbcore {
enum class SpotKind : int32_t { Kicker, Lip, Cliff, Pipe, Tree, Carve, Butter, Ice, Wall }; // 搭好的跳台 天然的坎 崖 半管侧墙 树梢 能拉大弯的坡面 平花用的缓坡 冰面 粉雪墙弯
enum class SpotCat : int32_t { Jump, Cliff, Pipe, Snow };     // 大跳（含天然的坎和树梢） 悬崖 半管侧墙 贴雪
enum class SpotState : int32_t { Far, Near, Ready, Done, Passed }; // 远处 到跟前了 可以按 做过了 错过了
enum class SpotWhy : int32_t { None, Slow, Fast, Angle, Aside, Style, Busy }; // 现在为什么不能按：太慢 太快 方向偏 位置偏 这个流派或这次速度没有能做的 正忙着（空中、上课、在做别的）
/* x, y, z 起跳线或起手点的中间；yaw 该朝哪边滑，和 heading 同一个算法；fx, fz 是它的单位向量。w 台口宽；run 助跑多长；half 助跑通道半宽；tol 允许的偏角（弧度）；v 平时到起跳线多快 m/s，只给界面看；
   level 难度 1 到 3；edge 起跳线或起手点到地点中间的距离；len 只有半管用，管子多长。act 属于哪个计分活动，-1 是一直都在；tight 这个活动的场地太短，离出发点不够 80 米
   can[流派] 能做的动作，第 k 位是第 k 号动作，按试滑的结果填；all 是四份合起来的；air[流派][0/1] 在最慢和最快时能飞多久 s，贴雪的是 0；best[流派] 推荐的动作，-1 是没有
   ramp 有没有下面四条曲线（半管没有）。离起跳线 80 米到 0 米每 10 米一格，第 0 格是起跳线：lo、hi 是试滑最慢、最快两档到那儿多快 m/s，tlo、thi 是还要滑几秒
   can 是速度在 lo 和 hi 之间时能做的。比 lo 慢的看 slow，下限是 vlow（low 为假就没有）；比 hi 快的看 fast，vrun 是再快的几条，共 runs 条，cap[流派] 是最快到第几条，-1 是不能更快，any 是到了最后一条就不设上限。
   glide 是不蹬、照常滑出去再做的那几个小动作，照常的做法太快时换成它；gcap、gany 和 cap、any 一个意思，glow 是比 lo 慢时也行。pop 是蹬多大力，0 是当场算。flip 是翻转活动里四个流派都能借的翻，别的时候不给，0 是没有。
   duck lead 起跳的：最佳按键时刻比离地早 lead 秒；崖口按早了先等着，离最佳时刻 duck 秒才蹲。spare 是不蹬的按下以后，比 hi 还快出这么多 m/s 就由核心松 W、刹一点。turn[左右] 行进方向最多偏多少弧度，side[左右] 最多横着差多少米，0 是左 1 是右；
   lined 离线路或雪道 25 米以内，line 是那条线的方向和地点在中线哪一侧多远（右为正），贴雪的弯照它往线上拐。这些只有核心用
   hard 给界面标「难」：不容易按到，或者做完一直按着 W 容易摔。brake 做完要按住 S 收一下，不收八秒内容易摔，界面在做成以后提示。两个都不影响核心 */
struct SpotDef { const char* id; SpotKind kind; SpotCat cat; double x, y, z, yaw, fx, fz, w, run, half, tol, v[2]; int32_t level; double edge, len; int32_t act; bool tight; uint64_t can[4], all; double air[4][2]; int32_t best[4]; bool ramp; double lo[9], hi[9], tlo[9], thi[9]; uint64_t slow[4], fast[4]; int32_t cap[4]; bool any; int32_t runs; double vrun[4][9], trun[4][9]; bool low; double vlow[9], tlow[9]; uint64_t glide[4]; int32_t gcap; bool gany, glow; double pop; uint64_t flip; double duck, lead, spare, turn[2], side[2]; bool lined; double line[2]; bool hard, brake; };
extern const SpotDef kSpots[]; extern const int32_t kSpotCount;
enum class SpotOnly : int32_t { Any, Flip, Spin, Grab }; // 专项活动只算一类动作，按 Q 也只给这一类
SpotOnly spotOnly(int32_t act);

int32_t spotIndex(const char* id);                            // 没有返回 -1
inline const char* spotId(int32_t i) { return i >= 0 && i < kSpotCount ? kSpots[i].id : ""; }
/* 离 (x, z) 最近的、这个流派能做这个动作的地点，没有返回 -1。只找一直都在的；act 给了活动编号，就连那个活动的也算上。不分配内存 */
int32_t nearestSpot(int32_t move, Style style, double x, double z, int32_t act = -1);
/* 这个流派怎么做出这个动作：两位，kSpotWay 到固定地点按 Q，kComboWay 用空格组合键随时能做。0 是这个流派做不出来 */
constexpr int32_t kSpotWay = 1, kComboWay = 2;
int32_t moveWay(int32_t move, Style style);
/* View 里的一个地点。side 离行进方向多偏，右为正；t 离最佳时刻、left 离窗口关上还有几秒，没到 Ready 都是 -1；q 按 Q 会做什么，-1 没有；e 现在一直是 -1；glide 这次不蹬，照常滑出去再做（太快时就是这样，多半是个小的），界面不用报太快，身体也别蹲那么低 */
struct SpotView { int32_t id = -1; SpotState state = SpotState::Far; SpotWhy why = SpotWhy::None; double dist = 0, side = 0, t = -1, left = -1; int32_t q = -1, e = -1; bool glide = false; double open = -1; /* 还有几秒能按：能按时是 0，到跟前了、没有不能按的原因时是估算值，其余 -1 */ };
} // namespace sbcore
