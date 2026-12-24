/* 向量、四元数。运算顺序照 src/sim/vec.js，改了末位就对不上。 */
#pragma once
#include "sbcore/math.h"

namespace sbcore {
/* 存档格式开始 */
struct Vec3 { double x = 0, y = 0, z = 0; };
struct Quat { double x = 0, y = 0, z = 0, w = 1; };
/* 存档格式结束 */

inline Vec3 V(double x = 0, double y = 0, double z = 0) { return {x, y, z}; }
inline Vec3 add(const Vec3& a, const Vec3& b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
inline Vec3 sub(const Vec3& a, const Vec3& b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
inline Vec3 mul(const Vec3& a, double k) { return {a.x * k, a.y * k, a.z * k}; }
inline Vec3 mad(const Vec3& a, const Vec3& b, double k) { return {a.x + b.x * k, a.y + b.y * k, a.z + b.z * k}; }
inline double dot(const Vec3& a, const Vec3& b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline Vec3 cross(const Vec3& a, const Vec3& b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline double len(const Vec3& a) { return std::sqrt(a.x * a.x + a.y * a.y + a.z * a.z); }
inline Vec3 norm(const Vec3& a, const Vec3& fb = {0, 1, 0}) { const double l = len(a); return l > 1e-9 ? mul(a, 1 / l) : fb; }
inline Vec3 tangent(const Vec3& a, const Vec3& n, const Vec3& fb = {0, 1, 0}) { return norm(mad(a, n, -dot(a, n)), fb); }
inline Vec3 rot(const Vec3& v, const Vec3& k, double ang) {
  const double c = jcos(ang), s = jsin(ang); const Vec3 x = cross(k, v); const double d = dot(k, v) * (1 - c);
  return {v.x * c + x.x * s + k.x * d, v.y * c + x.y * s + k.y * d, v.z * c + x.z * s + k.z * d};
}
inline Quat qnorm(const Quat& q) { double l = jhypot(q.x, q.y, q.z, q.w); if (!(l != 0)) l = 1; return {q.x / l, q.y / l, q.z / l, q.w / l}; }
inline Quat qmul(const Quat& a, const Quat& b) {
  return {a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
          a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z};
}
inline Quat qconj(const Quat& q) { return {-q.x, -q.y, -q.z, q.w}; }
inline Vec3 qrot(const Quat& q, const Vec3& v) {
  const double tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
  return {v.x + q.w * tx + q.y * tz - q.z * ty, v.y + q.w * ty + q.z * tx - q.x * tz, v.z + q.w * tz + q.x * ty - q.y * tx};
}
inline Quat qaxis(const Vec3& k, double a) { const double s = jsin(a / 2); return {k.x * s, k.y * s, k.z * s, jcos(a / 2)}; }
inline Quat qvec(const Vec3& v) { const double a = len(v); return a < 1e-9 ? Quat{v.x / 2, v.y / 2, v.z / 2, 1} : qaxis(mul(v, 1 / a), a); }
inline Quat qbasis(const Vec3& r, const Vec3& u, const Vec3& b) {
  const double t = r.x + u.y + b.z; Quat q;
  if (t > 0) { const double s = std::sqrt(t + 1) * 2; q = {(u.z - b.y) / s, (b.x - r.z) / s, (r.y - u.x) / s, s / 4}; }
  else if (r.x > u.y && r.x > b.z) { const double s = std::sqrt(1 + r.x - u.y - b.z) * 2; q = {s / 4, (u.x + r.y) / s, (b.x + r.z) / s, (u.z - b.y) / s}; }
  else if (u.y > b.z) { const double s = std::sqrt(1 + u.y - r.x - b.z) * 2; q = {(u.x + r.y) / s, s / 4, (b.y + u.z) / s, (b.x - r.z) / s}; }
  else { const double s = std::sqrt(1 + b.z - r.x - u.y) * 2; q = {(b.x + r.z) / s, (b.y + u.z) / s, s / 4, (r.y - u.x) / s}; }
  return qnorm(q);
}
inline Quat qslerp(const Quat& a, const Quat& b, double t) {
  const double s = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  return qnorm({lerp(a.x, b.x * s, t), lerp(a.y, b.y * s, t), lerp(a.z, b.z * s, t), lerp(a.w, b.w * s, t)});
}
} // namespace sbcore
