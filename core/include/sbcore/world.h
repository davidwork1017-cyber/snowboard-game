/* 核心眼里的世界：高度、雪质、碰撞体，加上跳台、半管的位置。实现必须只读、可重入，同样的输入每次结果一样。 */
#pragma once
#include "sbcore/vec.h"
#include <cstddef>
#include <cstdint>

namespace sbcore {
enum class SurfKind : int32_t { Groomed, Powder, Windpack, Crust, Ice, Rock, Lake, Wood };
struct HeightGrad { double h = 0, gx = 0, gz = 0; };                 // 高度，对 x、对 z 的导数
struct Surface {
  SurfKind kind = SurfKind::Groomed;
  double depth = 0, hardness = 0;                                     // 松雪厚 m，硬度 0 到 1
  double groomed = 0, ice = 0, windpack = 0, rock = 0, crust = 0; bool lake = false; // 各成分权重
};
enum class ColliderKind : int32_t { Tree, Rock, Post, Wall, Other, Pole, Net }; // Post 是立柱、灯柱、牌子和房子拆成的圆，Pole 是细杆，Net 是围网。world.bin 里没有 Wall 和 Other
/* 竖直圆柱。h 是树高（没有写 0），log 表示倒木 */
/* 存档格式开始 */
struct Collider { double x = 0, z = 0, r = 0, top = 0, h = 0; ColliderKind kind = ColliderKind::Tree; int32_t log = 0; };
/* 存档格式结束 */
struct Kicker { double x, z, dx, dz, h, table, lip, speed, knuckle, land; };
/* 半管：grid 那几个数定位置和朝向，paint 是压雪范围的 [沿程, 半宽] */
struct Pipe { double x, z, dx, dz, w, l, s0, t0, cs, len, rim, flat, r, depth, deck; int32_t paintN; double paint[16][2]; };
struct Bounds { double x0 = -kInf, x1 = kInf, z0 = -kInf, z1 = kInf, half = 0, soft = 0; };
struct Region { int32_t id = 0; double weight[8] = {}; };            // 主峰 粉雪大碗 冰川 老林 峡谷 悬崖带 雪场 冰湖

/* 附加高度层：在主网格、细节、跳台补丁之后调用，自己决定加多少、减多少 */
struct HeightLayer { virtual ~HeightLayer() = default; virtual void add(double x, double z, HeightGrad& o) const = 0; };

struct World {
  virtual ~World() = default;
  virtual void sample(double x, double z, HeightGrad& o) const = 0;
  virtual void surface(double x, double z, Surface& o) const = 0;
  /* 和圆 (x,z,r) 相交的碰撞体，返回写进 out 的个数；顺序要固定 */
  virtual int32_t colliders(double x, double z, double r, Collider* out, int32_t cap) const = 0;
  virtual bool ready(double, double, double) const { return true; }
  virtual Bounds bounds() const { return {}; }
  virtual const Kicker* kickers(int32_t& n) const { n = 0; return nullptr; }
  virtual const Pipe* pipe() const { return nullptr; }

  double height(double x, double z) const { HeightGrad o; sample(x, z, o); return o.h; }
  Vec3 normal(double x, double z) const { HeightGrad o; sample(x, z, o); const double l = 1 / std::sqrt(1 + o.gx * o.gx + o.gz * o.gz); return {-o.gx * l, l, -o.gz * l}; }
  double slope(double x, double z) const { HeightGrad o; sample(x, z, o); return jatan(jhypot(o.gx, o.gz)); }
  /* 下坡方向，隔 20 m 量；返回坡度角 */
  double fall(double x, double z, double& fx, double& fz) const;
  bool inPipe(double x, double z) const;
};
} // namespace sbcore
