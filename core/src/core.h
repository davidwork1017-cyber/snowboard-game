/* 核心内部的声明，不对外。函数按网页版的文件分组，名字和写法都照着来，方便两边对着看。
   改动时别“顺手化简”算式：加法、乘法的先后一变，末位就和网页版不同。 */
#pragma once
#include "peaks.h"
#include "sbcore/params.h"
#include "sbcore/state.h"

namespace sbcore {
struct MoveChoice;
constexpr double DEG = kDeg, PRESS = 13 * kDeg; // 压板时板抬起的角度
constexpr int32_t kEventCap = 400, kQueryCap = 4096, kRouteN = 61, kRing = 120, kSafeCap = 24;

inline bool isRide(const State& S) { return S.mode == static_cast<int32_t>(Mode::Ride) || S.mode == static_cast<int32_t>(Mode::Skate); }
inline bool is(const State& S, Mode m) { return S.mode == static_cast<int32_t>(m); }
inline void setMode(State& S, Mode m) { S.mode = static_cast<int32_t>(m); }
inline bool surfIs(const State& S, SurfKind k) { return S.surf == static_cast<int32_t>(k); }
template <class E> constexpr int32_t code(E e) { return static_cast<int32_t>(e); }
inline double orOne(double v) { return v != 0 && v == v ? v : 1; }   // JS 的 v || 1
inline double or0(double v) { return v == v ? v : 0; }               // JS 的 v || 0
inline bool truthy(double v) { return v != 0 && v == v; }
inline int64_t tickOf(const State& S) { return static_cast<int64_t>(S.tick); }

struct Wind { double x = 0, z = 0; };
struct Contact { double e, mean, cap, mu, loose; };
struct GroundN { Vec3 n; double h, sb, sf; };
struct Hit { Vec3 J; double up; Vec3 side; };
struct LastHit { bool on = false, fell = false; int32_t kind = 0; double nx = 0, nz = 0, v = 0, at = 0; };
struct NetHit { double nx = 0, nz = 0, D = 0, vn = 0, most = 0; bool first = false; }; // nx nz 朝外；D 陷了多深；vn 往里的速度；most 最多陷多深
struct RouteWork { double H[kRouteN * kRouteN], B[kRouteN * kRouteN], key[kRouteN * kRouteN * 8]; int32_t open[kRouteN * kRouteN * 8]; int16_t from[kRouteN * kRouteN]; uint8_t seen[kRouteN * kRouteN]; };
struct Gaze { double s[72], h[72], v[72], t[72]; double T = 0, x = 0, y = 0, z = 0, at = 0; };
struct WallAhead { double t = 0, T = 0, x = 0, z = 0, y = 0; bool weak = false; };
struct Around { bool dry = false, clear = false, link = false, loose = false, easy = false; double slope = 0, turn = 0, rough = 0; double sec[3] = {}; bool val[3] = {}; int32_t n = 0; };

struct Core {
  explicit Core(const World& w) : T(w) { tune(); }
  const World& T;
  Params P; AssistParams A, Am;
  int32_t style = 0, assist = 1; double need[kMoveAll] = {};
  State S; NearList close; MoveSet moves; Weather wx, weather; Profile prof; bool profOn = false; Flight LP, LQ; double hopT = 0; bool hopOk = false;
  bool hasLook = false; double lookX = 0, lookZ = 0; bool lesson = false, inRun = false, crowded = false, spotOn = false; int32_t act = -1; /* 场合，由玩法层告诉核心 */ bool autoSlow = true; /* setAutoSlow 给的 */ bool hitFall = true; /* setHitFall 给的 */ LastHit last; /* 最近一次撞上障碍，给画面看的，不进存档 */ double autoOpt[6] = {1, 1, 1, 1, 1, -1}; /* setAuto 给的：开、强度、常摸、转半圈、活动里、种子（负数用默认的） */
  int32_t safeN = 0; SafePoint safe[26]; double acc = 0; int32_t cuts = 0; bool replaced = false, touching = false;
  Event ev[kEventCap]; int32_t evN = 0; int64_t evLost = 0;
  // 工作区：内容只在一次调用里有用
  Collider buf[kQueryCap]; const Collider* cols[kNearCap]; Flight TR[48]; RouteWork rw; Gaze gz; State tmp; double x_[kSeg], c_[kSeg];
  State ring[kRing]; int32_t ringAt = 0, ringN = 0; bool rec = true; // 倒带用的快照，环形
  bool overflow = false;                                            // 某次查询装不下了，结果可能少了几个障碍

  void tune();
  Event& emit(EventKind k) { if (evN >= kEventCap) { evLost++; for (int32_t i = 1; i < evN; i++) ev[i - 1] = ev[i]; evN--; } Event& e = ev[evN++]; SB_PEAK("sim.events", evN, kEventCap); e = Event{}; e.kind = k; e.tick = tickOf(S); e.t = S.time; return e; }
  void emit(EventKind k, std::initializer_list<double> v) { Event& e = emit(k); for (double d : v) if (e.n < 25) e.v[e.n++] = d; SB_PEAK("event.values", v.size(), 25); }
  int32_t query(double x, double z, double r) { const int32_t n = T.colliders(x, z, r, buf, kQueryCap); SB_PEAK("sim.query", n, kQueryCap); if (n >= kQueryCap) overflow = true; return n; }
  int32_t around(double x, double z, double r);                     // 结果在 buf 里

  void sub(double dt, const Input& raw);
  void put(State& S, double x, double z, bool hasYaw, double heading, double speed);
  double yaw() const { return jatan2(S.t.x, -S.t.z); }
  void cut(CutWhy w);
  Wind windAt(const State& S) const;
  SnowState landSnow(const State& S) const;
  void lipPush(State& S); void ride(State& S, Input& i, double dt); void jump(State& S, Input& i, double dt); void glide(State& S, Input& i, double dt);
  void crash(Cause kind, double impulse, Vec3 v, Cause why, const Hit* hit = nullptr, Cause what = Cause::None, double nx = 0, double nz = 0, double vn = 0);
  void toHike(State& S); void liftStep(State& S, double dt); bool exitLift(bool force);
  void collide(State& S, double ox, double oz, double dt); void bodyHit(State& S, double dt); bool nets(const State& S) const; void net(State& S, double ox, double oz, double dt); void remark(); void bounds(State& S, double dt); void stuck(State& S, const Input& i, double dt);
  double runout(double x, double z) const; void rescue(); bool edge(double x, double z, double m, SafePoint& q) const; void toSafePoint(int32_t back = 0); void addSafe(double x, double z, double yaw);
  void reset(double x, double z, bool hasYaw, double heading, double speed); bool setStyle(int32_t id, bool force); void startRide(double speed); void setMoves(const MoveChoice& c); void clearMoves(); void setAuto(const double (&o)[6]); Board boardLift(int32_t id, const Vec3* pts, int32_t n, double speed, double along); double rewind(double sec);
  void save(Snapshot& o) const; bool load(const Snapshot& o); void sampleWeather(); void posed() { if (!S.pose.has) poseNow(); } void poseNow();
};

/* snow */
SnowState snowOf(const Params& P, const Surface& s, double fresh, double tempC);
Contact contact(const Params& P, const SnowState& sn, double q, double dl, double th, double W, double v);
double edgeFor(const Params& P, const SnowState& sn, double F, double N, double L, double W, double v);
inline double speedMu(const Params& P, double mu, double v, double run = 1) { return mu * (1 + P.friction.vUp * v) * lerp(1, P.friction.glide, run * smooth(P.friction.glideV[1], P.friction.glideV[0], v)); }
/* ride */
template <int N> double along(const double (&T)[N][2], double x) { for (int32_t i = 1; i < N; i++) if (x <= T[i][0]) return lerp(T[i - 1][1], T[i][1], clampv((x - T[i - 1][0]) / (T[i][0] - T[i - 1][0]), 0, 1)); return T[N - 1][1]; }
GroundN groundNormal(const World& T, double x, double z, double dx, double dz, double d = 0.55, double w = 0.32);
void rideStep(Core& sim, State& S, const Input& inp, double dt);
void pressStep(Core& sim, State& S, const Input& inp, double dt);
inline double above(const State& S, double y) { return (S.c.x - S.p.x) * S.n.x + (S.c.y - y) * S.n.y + (S.c.z - S.p.z) * S.n.z; }
void place(Core& sim, State& S, double dt = 0);
double shape(const Params& P, State& S, const Input& i, double dt, double top, double flat);
/* air */
Quat boardQuat(const Vec3& t, const Vec3& n, double th, double pk);
inline Quat boardQuat(const State& S) { return boardQuat(S.t, S.n, S.th, S.pk); }
Vec3 comOf(const State& S);
Quat airBoardQuat(const State& S);
Landing predictLanding(const World& T, double g, const Vec3& p, const Vec3& v, double skip = 0);
double hopTime(const Core& sim, const State& S);
double airtimeAt(Core& sim, const State& S, double tau, double vp);
double planeAir(Core& sim, const State& S, double tau, double vp);
bool builtLip(const Core& sim, const State& S, double tau);
void takeoff(Core& sim, State& S, const Input& inp, bool jumped);
void airStep(Core& sim, State& S, const Input& inp, double dt);
/* pose, look */
Vec3 rotvec(const Quat& q);
Vec3 boardPos(const Core& sim, const State& S);
void poseStep(Core& sim, State& S, double dt, bool switched);
void sitFade(State& S, double w, double dt);
void lookStep(Core& sim, State& S, double dt);
/* guard */
struct Drop { double load, s, v, x, z; };
Drop dropAhead(Core& sim, double x, double z, double dx, double dz, double v, double vy, double reach, double bend = 0);
bool pipeTail(const World& T, double x, double z, double a, double b);
double guardStep(Core& sim, State& S, const Input& inp, double aCmd, bool hasAng, double ang, double slope);
double slowStep(const Core& sim, State& S, double dt);
void slowTick(const Core& sim, State& S, double dt);
struct Seen { double c, t; };
struct LookOut { int32_t n = 0; double v[kGuardCap][3]; double sp = 0, reach = 0, aP = 0; const Params* P = nullptr; Seen at(double a) const; };
void lookOut(Core& sim, const State& S, LookOut& o);
inline bool bends(const Params& P, const Collider& o) { return o.kind == ColliderKind::Tree && !o.log && o.h > 0 && o.h < P.hit.sapling; } // 幼树细，压弯了从身上扫过去
/* crash */
void startCrash(Core& sim, State& S, Cause kind, double impulse, Vec3 v, Cause why, const Hit* hit);
void crashStep(Core& sim, State& S, const Input& i, double dt);
void getupStep(Core& sim, State& S, double dt);
bool struck(const Core& sim, const State& S);                       // 这次摔倒是不是撞上障碍撞的，而且该照 crash.hit 起身
bool netTouch(Core& sim, State& S, double ox, double oz, NetHit& h); void netHold(Core& sim, State& S, const NetHit& h, double dt); double netDepth(const State& S); bool netClear(Core& sim, double ax, double az, double x, double z, double y);
/* face：前进方向 */
double noseDown(const Core& sim, double x, double z, double yaw, bool flat = false);
void faceStep(Core& sim, State& S, const Input& i, double dt);
/* drive, kick */
void driveStep(Core& sim, State& S, const Input& i, double dt);
void fastStep(Core& sim, State& S, double W, double brake);
/* walk：低速脱困 */
bool lost(const State& S); double sidestep(const Core& sim, const Vec3& p, double yaw);
void escapeStep(Core& sim, State& S, const Input& i, double dt);
/* foot：步行 */
void walkStart(Core& sim, State& S); void walkBrake(Core& sim, State& S, Input& i, double dt); void walkStep(Core& sim, State& S, const Input& i, double dt);
bool lowThing(const Core& sim, const Collider& o, double m);
inline bool lowThing(const Core& sim, const Collider& o) { return lowThing(sim, o, sim.P.walk.step); }
/* predict */
double popSpeed(const Params& P, double sp, double k = 1);
Profile& profile(Core& sim, const State& S, double look = 1.85, double bend = 1);
struct LineView { const double *s, *h, *v; int32_t n; };
void flight(const LineView& B, int32_t i, double vp, double g, Flight& out);
Landing landSpotOf(const World& T, double g, const Vec3& v, const Vec3& c); Landing landSpot(Core& sim, const Vec3& v, const Vec3& c);
double landSafe(Core& sim, const State& S, const Landing& q, double left, double slack = 0.86);
void preview(Core& sim, const State& S, const Profile& B, double tc, double tp, double k, Flight& out);
Flight& bestPush(Core& sim, const State& S, const Profile& B, double k, double t0, double t1, Flight& out, double crouch = 0.3, double step = 0.045); // crouch < 0：已经在蹲
double landing(Core& sim, const Profile& B, const Flight& f, double slack = 0.8, const Collider* skip = nullptr);
bool clearAhead(Core& sim, const State& S, double sec, double half = 1.6);
bool pathClear(Core& sim, double x, double z, double dx, double dz, double d, double K, double half);
double rough(const Profile& B, double sec);
/* fly */
double needTime(const Params& P, const MoveDef& m);
void startFly(Core& sim, State& S, MoveState& m, const MoveDef& M);
bool plantStep(State& S, const FlyState& F);
void flyStep(Core& sim, State& S, MoveState& m, double dt);
/* moves */
void moveStep(Core& sim, State& S, Input& i, double dt); void moveGetup(Core& sim, State& S, const Input& i, double dt);
bool moveTakeoff(Core& sim, State& S, bool pushing); void moveLand(Core& sim, State& S, LandKind kind); void moveAir(Core& sim, State& S, Input& i, double left);
/* moves 里给 spot 用的 */
struct SpotGo { int32_t place = -1, why = 0, tier = 1; bool perfect = false; double turn = 0, bend = 0, dir = 0; bool lip = false; double x = 0, z = 0, tp = 0, T = 0, k = 1; bool wall = false; }; // 在固定地点开始一个动作：place 地点下标；lip 有台口，x、z 是它的位置，tp 是哪一刻开始蹬；wall 上墙，x、z 是沿口；bend 贴雪的弯最多拐多少弧度，0 不限
bool wide(const Core& sim); void goSpot(Core& sim, State& S, int32_t id, const SpotGo& o); void airSpot(Core& sim, State& S, int32_t id, double T, int32_t place, bool perfect, Why why); void clearForSpot(Core& sim, State& S);
WallAhead wallAhead(const Core& sim, const State& S); double sideDir(const Input& i, double d);
/* spot */
void spotStep(Core& sim, State& S); bool spotPress(Core& sim, State& S, int32_t only = -1); void spotForget(State& S); void spotFire(Core& sim, State& S, int32_t i, int32_t q, bool glide, bool perfect); bool spotAim(Core& sim, State& S, MoveState& m); bool spotEarly(const State& S, const MoveState& m);
void spotRun(Core& sim, State& S, Input& i); void spotLift(Core& sim, State& S, double left); void spotQuit(Core& sim, State& S, Miss why); bool spotSoon(const State& S); bool spotLane(const Core& sim, const State& S, double dx, double dz);
void moveAbort(Core& sim, State& S, Miss why); void pressBoard(State& S, double want, double dt, double w = 13);
void moveCut(Act a, double& c0, double& c1);                          // 起手、主体各到进度的哪里
/* auto */
struct MoveView; bool autoOn(const Core& sim); void autoPre(Core& sim, State& S, Input& i, double dt); void autoPost(Core& sim, State& S, const Input& i); void autoAir(Core& sim, State& S, const Input& i, double dt); void autoDrop(Core& sim, State& S); void autoRest(State& S); void autoView(const Core& sim, const State& S, MoveView& v);
struct CourseSpot; void placeCourse(Core& c, const CourseSpot& s, int32_t style); // 见 school.cpp
} // namespace sbcore
