/* 自带的世界：直接用打包好的数据块（tools/sim/coredata.mjs 生成），不复制、不分配。数据块要 8 字节对齐，并且活得比它久。 */
#pragma once
#include "sbcore/world.h"

namespace sbcore {
class Terrain final : public World {
 public:
  /* 失败返回 false，why 指向原因 */
  bool attach(const void* data, size_t bytes, const char** why = nullptr);
  void setLayer(const HeightLayer* layer) { layer_ = layer; }
  void setPatch(bool on) { patchOn_ = on; }
  /* 换一套碰撞体：按 64 m 块排好，cell[i] 到 cell[i+1] 是第 i 块（96×96，先 x 后 z）。传空指针恢复数据块里的 */
  void setColliders(const Collider* list, const int32_t* cell);

  void sample(double x, double z, HeightGrad& o) const override;
  void surface(double x, double z, Surface& o) const override;
  int32_t colliders(double x, double z, double r, Collider* out, int32_t cap) const override;
  Bounds bounds() const override;
  const Kicker* kickers(int32_t& n) const override;
  const Pipe* pipe() const override { return pipe_; }

  double mask(int32_t k, double x, double z) const; // 0 压实 1 冰 2 风蚀 3 粉雪深/1.5 4 露岩 5 林密度 6 硬壳 7 天空可见度
  bool lakeAt(double x, double z) const;
  void region(double x, double z, Region& o) const;

  struct Grid { double x, z, dx, dz, w, l, s0, t0, cs, off; };
  struct Lake { double level, x0, x1, z0, z1; };
 private:
  void patch(double x, double z, HeightGrad& o) const;
  const float *H_ = nullptr, *F_ = nullptr, *D_ = nullptr, *P_ = nullptr;
  const uint8_t *M_[2] = {nullptr, nullptr}, *R_ = nullptr;
  const Grid* grid_ = nullptr; const double* box_ = nullptr; const Lake* lake_ = nullptr; const Kicker* kick_ = nullptr; const Pipe* pipe_ = nullptr;
  const Collider *col_ = nullptr, *col0_ = nullptr; const int32_t *cell_ = nullptr, *cell0_ = nullptr;
  int32_t gridN_ = 0, lakeN_ = 0, kickN_ = 0; bool patchOn_ = true;
  const HeightLayer* layer_ = nullptr;
};
} // namespace sbcore
