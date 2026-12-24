/* 自动滑行：任意起点到任意目标。只看公开状态和地形，只输出玩家同样能按的输入。照 src/sim/autopilot.js。
   网页版每帧（1/60 秒）问一次 input()，几个计时按这个节奏写死，所以请固定每 1/60 秒调一次，得到的输入用 4 步。
   内存在构造时一次分配（全图格子约 40 MB），之后不再分配。 */
#pragma once
#include "sbcore/sbcore.h"

namespace sbcore {
struct PilotOptions { double radius = 12, speed = 0; int32_t budget = 500, maxNodes = 220000; double cell = 12; }; // speed 0 = 按辅助档；budget：找路时每次最多展开几个格子
struct PilotData;
class Pilot {
 public:
  explicit Pilot(const Sim& sim, const PilotOptions& opt = {});
  ~Pilot();
  Pilot(const Pilot&) = delete; Pilot& operator=(const Pilot&) = delete;
  void setTarget(double x, double z);
  void setRoute(const Vec3* pts, int32_t n);                 // 沿给定的点滑（只用 x、z）；卡住或偏远了再自己找路
  const Input& input();
  bool arrived() const; bool failed() const; bool planning() const; bool reached() const; // reached：找到了通到目标的路，不只是到最近处
  bool overflowed() const;                                   // 路线折点、周围障碍或待查的格子超过上限
  int32_t replans() const; double planTime() const;          // 找到的路预计几秒
  int32_t path(const double (*&pts)[2]) const;               // 现在的路线折点，返回个数
 private:
  PilotData* d_;
};
} // namespace sbcore
