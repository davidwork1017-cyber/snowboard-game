/* 量各个固定大小的数组最多用到多少。平时是空的；编译时定义 SBCORE_PEAKS 才记，只给测试用（多线程里数不准）。
   sbtest 跑完会打出“名字 用到 上限”。 */
#pragma once
#ifdef SBCORE_PEAKS
#include <cstdint>
#include <cstdio>
namespace sbcore {
struct Peak { const char* name; int32_t cap, top; Peak* next; static Peak*& first() { static Peak* p = nullptr; return p; }
  Peak(const char* n, int32_t c) : name(n), cap(c), top(0), next(first()) { first() = this; }
  static void print() { for (const Peak* p = first(); p; p = p->next) std::printf("peak %s %d %d\n", p->name, p->top, p->cap); } };
}
#define SB_PEAK(name, n, cap) do { static ::sbcore::Peak peak_(name, cap); const int32_t top_ = static_cast<int32_t>(n); if (top_ > peak_.top) peak_.top = top_; } while (0)
#else
#define SB_PEAK(name, n, cap) do {} while (0)
#endif
