/* 核心自用的数学：超越函数和网页版逐位一致；其余是照 JS 语义写的小函数。 */
#pragma once
#include <cmath>
#include <cstdint>
#include <initializer_list>

namespace sbcore {
double jsin(double x); double jcos(double x); double jtan(double x); double jatan(double x); double jatan2(double y, double x);
double jexp(double x); double jlog(double x); double jlog10(double x); double jasin(double x); double jacos(double x);
double jhypot(double a, double b); double jhypot(double a, double b, double c); double jhypot(double a, double b, double c, double d);
double jpow(double x, double y);

constexpr double kPi = 3.141592653589793, kDeg = kPi / 180, kInf = HUGE_VAL;

inline double clampv(double v, double a, double b) { return v < a ? a : v > b ? b : v; }
inline double lerp(double a, double b, double t) { return a + (b - a) * t; }
inline double smooth(double a, double b, double v) { const double t = clampv((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
inline double sq(double v) { return v * v; }
/* Math.max / Math.min：有 NaN 就得 NaN，+0 大于 -0 */
inline double mx(double a, double b) { return a != a || b != b ? NAN : a > b ? a : b > a ? b : std::signbit(a) ? b : a; }
inline double mn(double a, double b) { return a != a || b != b ? NAN : a < b ? a : b < a ? b : std::signbit(a) ? a : b; }
inline double mx(double a, double b, double c) { return mx(mx(a, b), c); }
inline double mn(double a, double b, double c) { return mn(mn(a, b), c); }
inline double mx(double a, double b, double c, double d) { return mx(mx(a, b, c), d); }
inline double mn(double a, double b, double c, double d) { return mn(mn(a, b, c), d); }
inline double sgn(double v) { return v > 0 ? 1 : v < 0 ? -1 : v; }              // Math.sign
inline double jround(double v) { const double f = std::floor(v); return v - f >= 0.5 ? f + 1 : f; } // Math.round：一半往上
inline double wrapPi(double a) { a = std::fmod(a + kPi, 2 * kPi); return a < 0 ? a + kPi : a - kPi; }
/* 固定种子随机，只给测试和自动滑行用；状态由调用方保存 */
struct Rng {
  uint32_t a;
  explicit Rng(uint32_t seed) : a(seed) {}
  double next() { a += 0x6d2b79f5u; uint32_t t = (a ^ (a >> 15)) * (a | 1u); t ^= t + (t ^ (t >> 7)) * (t | 61u); return static_cast<double>(t ^ (t >> 14)) / 4294967296.0; }
};
} // namespace sbcore
