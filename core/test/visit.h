/* 把状态逐项走一遍：测试用它从网页版的样本装载、逐项比较。字段清单来自 state.h 的宏，加了字段这里自动跟上。
   F 要有 enter(name, idx) / leave() 和 leaf(name, 值&, 数组下标)。 */
#pragma once
#include "sbcore/state.h"

namespace sbcore {
template <class F, class T> void visit(F& f, T& s);
template <class F, class T> void group(F& f, const char* n, T& s, int32_t k = -1) { f.enter(n, k); visit(f, s); f.leave(); }
#define VS_D(n) f.leaf(#n, s.n, -1);
#define VS_DV(n, v) f.leaf(#n, s.n, -1);
#define VS_V3(n) f.enter(#n, -1); f.leaf("x", s.n.x, -1); f.leaf("y", s.n.y, -1); f.leaf("z", s.n.z, -1); f.leave();
#define VS_Q4(n) f.enter(#n, -1); f.leaf("x", s.n.x, -1); f.leaf("y", s.n.y, -1); f.leaf("z", s.n.z, -1); f.leaf("w", s.n.w, -1); f.leave();
#define VS_O(T, n) group(f, #n, s.n);
#define VS_A(T, n, c) for (int32_t k = 0; k < static_cast<int32_t>(c); k++) item(f, #n, s.n[k], k);
#define VS_ALL(LIST) LIST(VS_D, VS_DV, VS_D, VS_D, VS_V3, VS_Q4, VS_O, VS_A)
template <class F> void item(F& f, const char* n, double& v, int32_t k) { f.leaf(n, v, k); }
template <class F> void item(F& f, const char* n, int32_t& v, int32_t k) { f.leaf(n, v, k); }
template <class F> void item(F& f, const char* n, Seg& v, int32_t k) { group(f, n, v, k); }
template <class F> void item(F& f, const char* n, SpotSeen& v, int32_t k) { group(f, n, v, k); }
template <class F> void item(F& f, const char* n, SpotLock& v, int32_t k) { group(f, n, v, k); }
#define VS_T(T, LIST) template <class F> void fields(F& f, T& s) { VS_ALL(LIST) }
VS_T(SnowState, SB_SNOW) VS_T(Seg, SB_SEGF) VS_T(Adjust, SB_ADJ) VS_T(PointXZ, SB_XZ) VS_T(Landing, SB_LAND) VS_T(AirState, SB_AIRF) VS_T(LastAir, SB_LASTAIR) VS_T(DriveState, SB_DRV) VS_T(LookState, SB_LOOK) VS_T(PoseState, SB_POSE) VS_T(PoseOffset, SB_OFF)
VS_T(CrashState, SB_CRASH) VS_T(UpState, SB_UP) VS_T(GuardState, SB_GUARD) VS_T(GutState, SB_GUT) VS_T(TrapState, SB_TRAP) VS_T(EscState, SB_ESC) VS_T(FaceState, SB_FACE) VS_T(RevState, SB_REV) VS_T(WayState, SB_WAY) VS_T(BoardPose, SB_BD) VS_T(WalkState, SB_WALK) VS_T(OfferState, SB_OFFER) VS_T(AheadState, SB_AHEAD) VS_T(PendState, SB_PEND)
VS_T(SpotSeen, SB_SPOTV) VS_T(SpotLock, SB_SPOTL) VS_T(SpotGoing, SB_SPOTG) VS_T(SpotMark, SB_SPOTM) VS_T(SpotMind, SB_SPOT) VS_T(QueueState, SB_QUEUE) VS_T(MoveMind, SB_MO) VS_T(FlyAdjust, SB_FLYADJ) VS_T(MoveState, SB_MV) VS_T(MoveGround, SB_MG) VS_T(AutoState, SB_AU)
template <class F> void vec(F& f, const char* n, Vec3& v) { f.enter(n, -1); f.leaf("x", v.x, -1); f.leaf("y", v.y, -1); f.leaf("z", v.z, -1); f.leave(); }
template <class F> void fields(F& f, PlantCurve& s) { vec(f, "a", s.a); vec(f, "b", s.b); vec(f, "c", s.c); vec(f, "d", s.d); f.leaf("e", s.e, -1); f.leaf("f", s.f, -1); }
template <class F> void fields(F& f, PlantState& s) { f.leaf("has", s.has, -1); f.leaf("t1", s.t1, -1); f.leaf("t2", s.t2, -1); group(f, "k", s.k[0], 0); group(f, "k", s.k[1], 1); group(f, "pred", s.pred); vec(f, "vl", s.vl); }
template <class F> void fields(F& f, FlyState& s) { VS_ALL(SB_FLY) group(f, "plant", s.plant); }
template <class F> void fields(F& f, LiftState& s) { f.leaf("has", s.has, -1); f.leaf("id", s.id, -1); f.leaf("speed", s.speed, -1); f.leaf("d", s.d, -1); f.leaf("h", s.h, -1); vec(f, "p0", s.p0); }
template <class F> void fields(F& f, State& s) { VS_ALL(SB_STATE) group(f, "guard", s.guard); group(f, "way", s.way); group(f, "lift", s.lift); group(f, "net", s.net); }
template <class F, class T> void visit(F& f, T& s) { fields(f, s); }
} // namespace sbcore
