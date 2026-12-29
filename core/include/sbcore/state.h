/* 滑行的全部内部状态。平坦结构，可以按字节复制、存盘。字段名和网页版 sim.S 一致，网页版的源码不公开；接游戏用的量看 sbcore.h 里的 View，这里不用读。
   字段用宏列一遍：声明、逐项比较、导出都从这一份来，不会漏。D 双精度，B 布尔，I 整数或枚举，V3 向量，Q4 四元数，O 子结构，A 定长数组。
   JS 里“没有这一项”的，用 has 或单独的 hasXxx 表示。 */
#pragma once
#include "sbcore/types.h"

namespace sbcore {
/* 存档格式开始 */
constexpr int32_t kSeg = 9, kNearCap = 192, kGuardCap = 384, kWayCap = 512, kLiftCap = 256, kHistCap = 9;

#define SB_D(n) double n = 0;
#define SB_DV(n, v) double n = v;
#define SB_B(n) bool n = false;
#define SB_I(n) int32_t n = 0;
#define SB_V3(n) Vec3 n;
#define SB_Q4(n) Quat n;
#define SB_O(T, n) T n;
#define SB_A(T, n, c) T n[c] = {};
#define SB_DECL(LIST) LIST(SB_D, SB_DV, SB_B, SB_I, SB_V3, SB_Q4, SB_O, SB_A)

#define SB_SNOW(D, DV, B, I, V3, Q4, O, A) B(has) D(H) D(S) D(mu) D(lat) D(rho) D(Hp) D(Sp) D(mup) D(latp) D(rhop) D(depth) D(turn)
struct SnowState { SB_DECL(SB_SNOW) };
#define SB_SEGF(D, DV, B, I, V3, Q4, O, A) D(N) D(F) D(e) D(cap) D(s) D(w)
struct Seg { SB_DECL(SB_SEGF) };
#define SB_ADJ(D, DV, B, I, V3, Q4, O, A) D(yaw) D(pitch) D(roll)
struct Adjust { SB_DECL(SB_ADJ) };
#define SB_XZ(D, DV, B, I, V3, Q4, O, A) B(has) D(x) D(z)
struct PointXZ { SB_DECL(SB_XZ) };
#define SB_LAND(D, DV, B, I, V3, Q4, O, A) B(has) D(t) B(hasTf) D(tf) D(x) D(y) D(z) V3(n)
struct Landing { SB_DECL(SB_LAND) };                                    // 预测落点；t 是离地后的时刻，tf 是翻着跟头时最晚的时刻
#define SB_AIRF(D, DV, B, I, V3, Q4, O, A) O(PointXZ, wall) D(t) B(jumped) D(charge) D(spin) D(flip) D(roll) D(y0) D(top) D(v0) D(x0) D(z0) I(grab) D(grabT) A(double, grabs, 6) D(d0) D(lift) D(maxY) D(t1)
struct AirState { SB_DECL(SB_AIRF) };
#define SB_LASTAIR(D, DV, B, I, V3, Q4, O, A) B(has) D(time) D(height) D(dist) D(spin) D(flip) D(roll) I(grab) D(grabTime) B(jumped) B(takeSwitch) B(minor)
struct LastAir { SB_DECL(SB_LASTAIR) };
#define SB_DRV(D, DV, B, I, V3, Q4, O, A) D(on) I(kind) D(ph) D(side) D(w) D(crouch)
struct DriveState { SB_DECL(SB_DRV) };
#define SB_LOOK(D, DV, B, I, V3, Q4, O, A) D(yaw) D(pitch) D(vy) D(vp) B(hasT) D(ty) D(tp) D(dist)
struct LookState { SB_DECL(SB_LOOK) };
#define SB_POSE(D, DV, B, I, V3, Q4, O, A) B(has) V3(p) Q4(q) V3(c) V3(s)
struct PoseState { SB_DECL(SB_POSE) };
#define SB_OFF(D, DV, B, I, V3, Q4, O, A) B(has) V3(p) V3(pv) V3(c) V3(cv) V3(r) V3(rv) V3(s) V3(sv)
struct PoseOffset { SB_DECL(SB_OFF) };
#define SB_CRASH(D, DV, B, I, V3, Q4, O, A) B(has) I(kind) I(why) D(impulse) V3(dir) D(speed) D(t) D(bounce) D(side) V3(J) V3(tw) V3(dv) DV(lastB, -1) D(on) D(up)
struct CrashState { SB_DECL(SB_CRASH) };
#define SB_UP(D, DV, B, I, V3, Q4, O, A) B(has) Q4(q0) V3(p0) V3(c0) D(x) D(z) V3(t) D(span) D(vx) D(vz) D(sx) D(sz) B(go) B(asked) B(hasKip) D(kip) B(hasR) V3(r) Q4(q1) D(y0) B(hasYl) D(yl)
struct UpState { SB_DECL(SB_UP) };
struct LiftState { bool has = false; int32_t id = 0, n = 0; double speed = 0, d = 0, h = 0; Vec3 p0, pts[kLiftCap]; };
struct GuardItem { double x = 0, z = 0, r = 0, top = 0; };
struct GuardList { bool has = false; int32_t n = 0; GuardItem v[kGuardCap]; };
#define SB_GUARD(D, DV, B, I, V3, Q4, O, A) B(has) D(b) D(want) D(see) D(thick) D(tuck) D(idle) D(nat) D(hold) D(stuck) D(ease) DV(cruise, 1) D(need) D(scrub) D(scrubT) D(show) D(alarm) D(x) D(z) DV(ttc, 9) D(dx) D(dz) D(jam) D(drop) D(side) D(slow)
struct GuardState { SB_DECL(SB_GUARD) GuardList list; };
#define SB_GUT(D, DV, B, I, V3, Q4, O, A) B(has) D(x) D(z) D(cx) D(cz) D(rim) D(up) D(k) D(pit)
struct GutState { SB_DECL(SB_GUT) };
#define SB_TRAP(D, DV, B, I, V3, Q4, O, A) B(has) D(x) D(z) D(t) B(on)
struct TrapState { SB_DECL(SB_TRAP) };
#define SB_ESC(D, DV, B, I, V3, Q4, O, A) B(has) D(k) D(w) D(yaw) D(rate) D(lift) D(err) D(scan) D(held) D(up) D(steep) B(hasGo) D(go) DV(cap, 9) B(tail) D(jam)
struct EscState { SB_DECL(SB_ESC) };
#define SB_FACE(D, DV, B, I, V3, Q4, O, A) DV(tick, -9) D(k) D(w) B(on) B(keep) B(rest) DV(off, 9) D(goal) D(yaw) D(to) D(rate) D(err) D(side) D(turn) DV(push, 1) DV(at, -9) DV(sl, -1) D(dn) D(still) DV(was, 1) B(dw)
struct FaceState { SB_DECL(SB_FACE) };                                  // 前进方向：记下的镜头朝向、要去的朝向、板头角速度，见 face.cpp
#define SB_REV(D, DV, B, I, V3, Q4, O, A) B(has) D(t) D(T) D(arc) D(psi) D(k) D(want) D(rate)
struct RevState { SB_DECL(SB_REV) };                                    // 倒滑转半圈：arc 总共转多少，psi 已经转了多少
#define SB_WAY(D, DV, B, I, V3, Q4, O, A) B(has) D(up) D(steep) D(x) D(z) D(t)
struct WayState { SB_DECL(SB_WAY) int32_t n = 0; double pts[kWayCap * 2]; };
#define SB_BD(D, DV, B, I, V3, Q4, O, A) B(has) V3(p) Q4(q)
struct BoardPose { SB_DECL(SB_BD) };
#define SB_WALK(D, DV, B, I, V3, Q4, O, A) B(has) I(ph) D(t) D(span) D(face) D(vy) B(air) D(airT) D(phase) D(slide) D(dev) D(scan) D(side) D(up) D(slope) I(gait) B(jump) D(dist) D(hintT) D(land) B(run) D(back) D(reach) \
  O(BoardPose, bd) V3(bv) D(by) D(d0) I(foot) D(early) D(sx) D(sz) D(px) D(pz) D(gx) D(gz) D(hold) O(PointXZ, at) B(freeUp) D(pin) B(wall) D(sit) D(slideT) B(brush) D(nearUp) B(shut) D(longT) B(told) D(tell) \
  D(yaw) D(yaw0) D(face0) O(PointXZ, to) V3(p0) O(PointXZ, v0) V3(n0) B(same)
struct WalkState { SB_DECL(SB_WALK) };
#define SB_OFFER(D, DV, B, I, V3, Q4, O, A) I(slot) I(id) I(tier) I(why) D(t) D(lead) D(at) D(end) D(x) D(z) B(lip) B(wall) B(air) D(turn) B(dry) D(from) D(need) D(T) D(k) D(vh) D(vy) B(weak) D(bad) B(mid)
struct OfferState { SB_DECL(SB_OFFER) };
#define SB_AHEAD(D, DV, B, I, V3, Q4, O, A) B(has) D(x) D(y) D(z) D(T) D(until) D(bad)
struct AheadState { SB_DECL(SB_AHEAD) };
#define SB_PEND(D, DV, B, I, V3, Q4, O, A) B(has) I(kind) D(t) I(n) O(OfferState, a) O(OfferState, b) DV(Q, -1) DV(E, -1)
struct PendState { SB_DECL(SB_PEND) };                                  // kind 1 上墙 2 台口 3 就地
#define SB_QUEUE(D, DV, B, I, V3, Q4, O, A) B(has) I(slot) D(t) B(snow)
struct QueueState { SB_DECL(SB_QUEUE) };
#define SB_MO(D, DV, B, I, V3, Q4, O, A) I(offerN) O(OfferState, a) O(OfferState, b) I(histN) A(int32_t, hist, kHistCap) DV(lastEnd, -9) DV(lastOffer, -9) DV(shown, -9) D(ignored) D(chain) DV(chainT, -9) DV(calm, -9) D(held) D(arcS) D(arcN) D(arcT) \
  I(act) D(fan) O(AheadState, ahead) DV(aheadT, -9) O(PendState, pend) O(QueueState, queue) D(still) O(PointXZ, pose) DV(saveT, -9) I(arm) B(jp) D(edge) D(sk) D(lean) D(leanA) I(hand)
/* 末尾七项是按键组合：arm 空格按着时记住的键；jp 上一步空格按着；edge 离地时踩着刃往哪边拐，0 是没踩刃；sk 上一步 A / D 往哪边；lean 平着离地以后身体想往哪边倾；leanA 已经倾了多少；hand 自己转着的时候顺手抓哪种板 */
struct MoveMind { SB_DECL(SB_MO) };                                     // 提示的节奏、历史和现在露面的提示
constexpr int32_t kSpotSeen = 3, kSpotLock = 12;
#define SB_SPOTV(D, DV, B, I, V3, Q4, O, A) DV(id, -1) I(state) I(why) D(dist) D(side) DV(t, -1) DV(left, -1) DV(q, -1) DV(e, -1) B(told) B(close) D(at) B(glide) DV(open, -1)
#define SB_SPOTL(D, DV, B, I, V3, Q4, O, A) DV(id, -1) I(state) DV(at, -9)
#define SB_SPOTG(D, DV, B, I, V3, Q4, O, A) DV(id, -1) DV(q, -1) DV(at, -9) B(glide) B(perfect)
#define SB_SPOTM(D, DV, B, I, V3, Q4, O, A) DV(id, -1) DV(at, -9)
#define SB_SPOT(D, DV, B, I, V3, Q4, O, A) O(SpotMark, early) O(SpotMark, focus) O(SpotGoing, go) I(n) D(x) D(z) B(on) A(SpotSeen, v, kSpotSeen) A(SpotLock, lock, kSpotLock)
struct SpotSeen { SB_DECL(SB_SPOTV) };                                  // 眼前的一个地点，字段同 View 里的 SpotView；told 发过 SpotReady，close 真到过跟前
struct SpotLock { SB_DECL(SB_SPOTL) };                                  // 做过或错过的：什么时候，离开或回到上面以前不再给
struct SpotGoing { SB_DECL(SB_SPOTG) };                                 // 按过了、还没轮到做的：哪个地点，哪个动作，什么时候按的，是不是不蹬，按得准不准
struct SpotMark { SB_DECL(SB_SPOTM) };                                  // early 按早了、先记着的；focus 界面该显示的，都是哪个地点、从什么时候起
struct SpotMind { SB_DECL(SB_SPOT) };                                   // 固定特技地点
#define SB_FLYADJ(D, DV, B, I, V3, Q4, O, A) D(yaw) D(pitch) D(roll)
struct FlyAdjust { SB_DECL(SB_FLYADJ) };
struct PlantCurve { Vec3 a, b, c, d; double e = 0, f = 0; };
struct PlantState { bool has = false; double t1 = 0, t2 = 0; PlantCurve k[2]; Landing pred; Vec3 vl; };
#define SB_FLY(D, DV, B, I, V3, Q4, O, A) B(has) D(half) D(flip) D(tilt) D(axis) I(grab) B(tw) D(twPitch) D(twRoll) D(twYaw) B(open) B(hop) D(sig) D(ev) D(nv) D(L) D(tail) D(T) D(t0) V3(u) V3(nl) V3(f) D(e) Q4(d0) D(way) D(roll) O(FlyAdjust, adj) D(lift)
struct FlyState { SB_DECL(SB_FLY) PlantState plant; };
#define SB_MV(D, DV, B, I, V3, Q4, O, A) B(has) I(id) I(style) B(air) I(stage) D(phase) D(t) D(dir) D(turns) D(dur) B(perfect) D(chain) D(T0) D(k) A(double, cut, 2) D(err) B(hasLip) D(lipX) D(lipZ) D(lipTp) D(T) D(need) I(size) I(tier) I(why) B(little) B(idle) D(side) D(ang) DV(pushAt, -1) \
  D(turn) B(hasHand) V3(hand) B(fix) B(hasWall) V3(wall) D(ot) D(hold) B(hasSkim) D(skim) B(hasTau) D(tau) B(hasDue) D(due) D(vy) D(vh) B(done) B(hasGt) D(gt) B(hasNext) D(next) D(pow) B(hasSteer0) D(steer0) B(hasKeep) D(keep) B(yaw0) D(psi) I(landKind) B(second) \
  B(hasGrab) I(grabId) D(grabAt) B(hasThen) I(thenId) B(mid) I(quick) B(back) D(amt) D(cap) B(soft) D(bend) DV(place, -1) B(tuned) O(FlyState, fly)
struct MoveState { SB_DECL(SB_MV) };                                    // 正在做的动作
#define SB_MG(D, DV, B, I, V3, Q4, O, A) B(has) B(aim) B(flat) D(g) D(low) D(edge) D(slash) B(loop) D(pk) B(hasYaw) D(yawWant) D(yawRate) B(hasLay) D(layPhi) D(layK) D(layEdge) D(layDrag) B(ease)
struct MoveGround { SB_DECL(SB_MG) };                                   // 贴雪动作对受力的要求

constexpr int32_t kAutoCap = 40;
#define SB_AU(D, DV, B, I, V3, Q4, O, A) D(r) DV(next, -1) D(left) D(restN) DV(last, -1) D(turnN) D(side) D(peak) D(turnT) DV(swapT, -9) D(flat) D(flatT) A(double, on, kAutoCap) D(rollN) D(deepN) D(rs) D(rc) D(rb) D(rp) D(rj) DV(opT, -9) DV(keyT, -9) DV(beat, 1.4) D(was) \
  DV(row, -1) D(t) D(dur) D(amt) D(phase) D(stage) D(env) DV(dir, 1) D(low) D(pk) D(s0) D(spin) D(psi) D(u) D(rev) D(fast) D(back) D(want) D(rate) D(sw) D(swT) DV(spunT, -9) D(q) D(hold) D(air) DV(push, -1) D(tap) D(gs) D(pend) D(aim)
/* 自动小动作。r 随机状态；next 下一次最早什么时候，-1 是刚开始滑、还没抽；left 这一组还剩几个；restN 转到第几个弯以后才行；last 上一个做的是哪一行，-1 是这次开始滑以后还没做过
   turnN 第几个弯；side 往哪边；peak 最大倾角；turnT 从什么时候起；swapT 上次换刃；flat 板放平了；flatT 放平多久；on 每行条件满足了多久；rollN 抽过签的弯；deepN 够深的弯隔了几个；was 上一个弯最深倾到多少
   rs rc rb rp rj 玩家定下来的操作；opT 什么时候换的操作；keyT 什么时候换的舵；beat 换舵隔得短的时候隔多久
   row 正在做哪一行，-1 没有；t dur amt phase stage env dir low pk s0 是它的进度；spin psi u rev fast back want rate aim 转半圈的进度；sw swT 已经带成倒滑、什么时候转回来；spunT 上次转完
   q hold 转的时候先记着的 Q / E 和跳；air push tap 小跳；gs 抹平以后的侧向力 g；pend 等手上这个收完就接着做的那一行，加一 */
struct AutoState { SB_DECL(SB_AU) };

#define SB_STATE(D, DV, B, I, V3, Q4, O, A) I(mode) D(modeT) D(time) D(tick) V3(c) V3(v) V3(p) V3(n) V3(t) DV(dir, 1) D(w) D(th) D(thV) D(phi) D(phiV) D(zeta) D(zetaV) \
  DV(h, 0.93) DV(leg0, 0.93) DV(sl, 0.93) DV(sT, 0.93) D(sV) D(sO) D(sOv) D(pen) D(mean) D(e) DV(aN, 9.81) D(aF) D(aT) D(aFr) D(aTr) D(aP) D(N) DV(capA, 6) DV(capNow, 6) D(steer) D(brk) D(brkSide) D(pivot) D(free) D(keepC) D(keepW) D(keepF) D(holdW) D(peakC) D(charge) D(chargeT) B(held) \
  D(pushT) D(pushK) D(wind) D(windF) B(launch) O(SnowState, sn) I(surf) A(Seg, seg, kSeg) Q4(q) V3(L) V3(legB) O(Adjust, adj) DV(tuck, 0.3) V3(om) O(AirState, air) O(Landing, pred) O(LastAir, lastAir) \
  D(key) D(keyT) D(keyD) D(wantT) DV(bal, 1) D(slam) D(over) D(drift) D(fold) D(tw) D(twV) D(twS) D(twM) O(DriveState, drv) D(snowA) DV(dragA, 0.4) D(loose) D(dive) D(hand) D(bottom) DV(landT, -9) DV(catchT, -9) DV(hitT, -9) D(lastLoad) D(catchRisk) DV(g1, 1) DV(g2, 1) \
  D(kap) D(dig) D(sp) D(beta) D(skateF) D(skateT) D(flow) D(flowS) D(flowW) D(flowT) D(fallS) D(popT) D(popC) D(popV) B(fired) D(safeT) D(stuckT) B(warned) D(graceT) O(LookState, look) O(CrashState, crash) O(UpState, up) O(MoveMind, mo) O(SpotMind, spot) O(MoveState, mv) O(MoveGround, mg) D(pk) D(pkV) \
  B(finished) B(lastInteract) B(lastWalk) D(walkReq) O(WalkState, wk) V3(gn) D(lipT) D(wallN) D(hikeV) D(outT) D(odo) D(rideT) \
  B(hasHT) D(hT) D(hV) D(hv) D(gap) D(pump) D(upT) D(relax) D(over2) D(avoid) O(PointXZ, lipO) D(lipK) D(lipD) D(lipV) D(lipW) B(hasWallT) D(wallT) DV(pipeT, -9) B(fast) D(fastW) D(fastT) D(stoneT) D(loopT) D(hintT) D(gutT) D(lowT) D(slowT) DV(flipT, -9) D(escF) DV(brushT, -9) \
  D(hikeYaw) V3(hr) V3(legV) B(hasRelV) V3(relV) B(hasRelR) V3(relR) O(PoseState, pose) O(PoseOffset, off) O(PointXZ, hitN) O(PointXZ, ring6) O(PointXZ, anchor) O(GutState, gut) O(TrapState, trap) O(EscState, esc) B(wasReady) \
  D(prs) D(prsT) D(reb) D(overP) \
  D(rear) DV(fwd, 1) DV(riseT, -9) O(RevState, rev) O(FaceState, fc) \
  O(AutoState, au)
struct State { SB_DECL(SB_STATE) GuardState guard; WayState way; LiftState lift; PointXZ net; /* 碰着防护网时，网面上离人最近的那一点；没碰着 has 为假 */ State() { n.y = 1; t.z = -1; legB.y = 0.9; gn.y = 1; } };

/* 不属于某一刻、但会影响后面结果的东西：周围障碍的缓存、动作的解锁情况、几处跨步复用的预测结果 */
struct NearList { bool has = false; double x = 0, z = 0; int32_t n = 0; Collider v[kNearCap]; };
struct Flight { double t = 0, tf = 0, top = 0, sl = 0, ml = 0, m = 0, vh = 0, vy = 0, vn = 0, tau = 0, x = 0, z = 0, tp = 0, worst = 0; bool hasTf = false, hasWorst = false, edge = false; int32_t i = 0, j = 0; };
constexpr int32_t kProfA = 84, kProfB = 60, kProf = kProfA + kProfB;
struct Profile { int32_t n = 0; double x = 0, z = 0, dx = 0, dz = 1, d0x = 0, d0z = 0, pvT = -1; Flight pv; double s[kProf] = {}, h[kProf] = {}, v[kProf] = {}, t[kProf] = {}, g[kProf] = {}, px[kProf] = {}, pz[kProf] = {}; };
struct MoveSet { bool on = false, scout = false; bool owned[kMoveCount] = {}, fav[kMoveCount] = {}, off[kMoveCount] = {}, fresh[kMoveCount] = {}; int32_t more[4] = {}; };
struct SafePoint { double x = 0, z = 0, yaw = 0; };
/* 格式变了就把版本加一：增减或挪动字段、改数组大小、改动作编号都算。sbtest self 会查漏改 */
constexpr int32_t kSnapshotVersion = 9;
struct Snapshot {
  int32_t version = kSnapshotVersion; State S; NearList close; MoveSet moves; Weather wx;
  int32_t safeN = 0; SafePoint safe[25]; double acc = 0; int32_t style = 0, assist = 1;
};
/* 存档格式结束 */
} // namespace sbcore
