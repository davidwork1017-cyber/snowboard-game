/* 由 tools/sim/coregen.mjs 生成，不要手改。 */
#pragma once
#include "sbcore/math.h"
#include <cstdint>

namespace sbcore {
struct SnowKind { double H, S, mu, lat, rho, hRef, turn; };            // turn 为 0 表示没写，当 1
/* 辅助档。lean0、balWall、gwall、wallMem 为 0，quickWall 为 -1，都表示没写，用平地那套 */
struct AssistParams {
  double icy = 0, drive = 0, snap = 0, key = 0, push = 0, leanAcc = 0, along = 0, leanWall = 0, bal = 0, steady = 0, hold = 0, feel = 0, guard = 0, grip = 0, back = 0, leg = 0, tol = 0, gmax = 0, gfast = 0, fall = 0, trav = 0, travMax = 0, rmin = 0, glide = 0, cruise = 0, floatK = 0, dropFrom = 0, dropWarn = 0, dropLesson = 0, dropBlind = 0, dropAcc = 0, woodV = 0, woodW = 0, woodA = 0, dodgeV = 0, scrub = 0, lean = 0, air = 0, twistK = 0, hit = 0, graze = 0, slam = 0, lip = 0, quick = 0, soak = 0, buffer = 0, timing = 0, avoid = 0, cliff = 0, stone = 0, glideK = 0, slowSafe = 0, gwall = 0, wallMem = 0, lean0 = 0, balWall = 0, quickWall = -1;
  struct { double tmin = 0, v = 0, grow = 0, up = 0, dig = 0; } rise;
};

struct Params {
  bool goofy = false;
  double step = 0.004166666666666667;
  double g = 9.81;
  struct {
    double slow = 3.0;
    double slowV[2] = {4.0, 9.0};
    double start = 6.0;
    double fast = 6.0;
    double first = 0.8;
    double full = 1.0;
    double kick = 0.16;
    double follow = 60.0;
    double release = 12.0;
    double cross = 16.0;
    double analog = 22.0;
  } keys;
  struct {
    double start = 4.4;
    double fast = 5.0;
    double first = 0.7;
    double full = 1.0;
    double kick = 0.16;
    double release = 4.5;
    double cross = 8.0;
    double analog = 22.0;
  } keysWall;
  struct {
    double angle = 0.22689280275926285;
    double slow = 0.16580627893946132;
    double fast = 1.1;
    double freq = 15.0;
    double fade = 0.3;
    double press = 0.42;
    double edge = 2.2;
    double out = 0.85;
    double flat[2] = {0.06981317007977318, 0.24434609527920614};
  } snap;
  struct {
    double v[2] = {14.0, 20.0};
    double open = 0.85;
    double from = 6.0;
    double full = 9.0;
    double slow[2] = {2.0, 12.0};
    double steep[2] = {0.1, 50.0};
    double side = 1.0821041362364843;
    double sideV[2] = {0.085, 0.12};
    double bowl[2] = {0.1, 0.3};
    double bowlR = 6.0;
    double bowlV[2] = {12.5, 14.5};
    double mid = 0.75;
    double midV[2] = {9.0, 15.0};
    double midA[2] = {0.2617993877991494, 0.7853981633974483};
    double up = 1.7453292519943295;
    struct {
      double v[2] = {3.5, 6.0};
      double t[2] = {1.0, 1.8};
      double s[2] = {0.09, 0.16};
      double at = 0.9599310885968813;
      double g = 0.3;
    } low;
  } turn;
  struct {
    double up = 0.3;
    double down = 0.2;
    double v[2] = {3.0, 9.0};
    double low = 0.9;
    double sink = 0.3;
    double reach = 1.02;
    double g = 1.05;
    double soft = 0.8;
    double capAt = 58.0;
    double fold = 0.08726646259971647;
    double bite = 0.5;
    double fit = 2.0;
    double late[2] = {0.6632251157578453, 1.5707963267948966};
    double chat = 1.0;
    double wide = 1.4;
    double rough = 6.0;
    double tire = 1.3;
    double heavy = 1.0;
    double hold[2] = {2.5, 4.5};
    double keep = 0.7;
    double rest = 1.5;
    double over[2] = {1.3, 2.6};
    double full[2] = {0.45, 0.95};
    double slip = 0.3;
    double dig = 0.35;
    double digA = 0.13;
    double chatA = 0.2;
    double wear = 0.08;
    double drag = 0.15;
    double plough = 0.8;
    double air = 0.25;
    double swap = 0.5;
    double stay = 0.15;
    double pop = 0.45;
    double dull = 0.4;
  } press;
  struct {
    double lean = 8.2;
    double both = 1.1;
    double press = 4.4;
    double quick = 0.4;
    double ease = 0.4;
    double easeV[2] = {4.0, 14.0};
    double turn = 0.45;
    double cross = 0.9;
    double early = 3.0;
    double from = 0.08;
    double deep = 0.7;
    double hold[2] = {0.3, 0.6};
  } stop;
  struct {
    double length = 1.56;
    double effEdge = 1.17;
    double waist = 0.252;
    double sidecut = 8.2;
    double EI = 240.0;
    double camber = 0.006;
    double segments = 9.0;
    double yawInertia = 2.6;
    double drift = 0.22;
    double slideOut = 0.5934119456780721;
    double detwist = 1.0;
  } board;
  struct {
    double mass = 80.0;
    double legStand = 0.93;
    double legCrouch = 0.6;
    double legMax = 1.04;
    double legMin = 0.42;
    double legExt = 3.4;
    double legExtAcc = 45.0;
    double legFreq = 1.55;
    double legDamp = 0.85;
    double pump = 2.2;
    double cdaStand = 0.55;
    double cdaTuck = 0.27;
    double cdaBrake = 0.68;
    double edgeFreq = 25.0;
    double edgeRate = 6.5;
    double leanFreq = 5.6;
    double leanRecover = 9.0;
    double copLat = 0.1;
    double copFore = 0.27;
    double ankle = 0.4;
    double soft = 2.8;
    double give = 0.05;
    double fold = 0.20943951023931956;
    double early = 0.08726646259971647;
    double lead2 = 0.24434609527920614;
    double lead = 0.8;
    double twist = 75.0;
    double maxLean = 1.1519173063162575;
    double maxEdge = 1.2566370614359172;
    double angulation = 0.3490658503988659;
    double Ispin[2] = {1.5, 3.4};
    double Iflip[2] = {6.5, 13.5};
  } body;
  struct {
    double tuck = 0.8;
    double press = 0.62;
    double bend = 0.03;
    double bob = 0.2;
    double bendA[2] = {0.13962634015954636, 0.4363323129985824};
    double charge = 0.54;
    double quick = 1.6;
    double k = 235.0;
    double c = 29.0;
    double sink = 0.5;
    double fade = 8.0;
    double soft = 0.08;
    double rate = 2.0;
  } sit;
  struct {
    double charge = 0.45;
    double hold = 1.1;
    double speed = 2.05;
    double fast = 0.38;
    double wait = 0.25;
    double lip = 0.72;
    double over = 0.05;
    double wild = 0.6;
    double soft = 0.5;
    double sure = 0.3;
    double accel = 11.0;
    double arrest = 14.0;
    double pop = 0.4;
    double Lspin = 13.5;
    double Lflip = 46.0;
    double passive = 0.45;
  } push;
  struct {
    double lead = 0.17;
    double accel = 18.0;
    double inside = 1.7;
    double safe = 0.3;
    double most = 2.5;
    double turn = 4.2;
    double aim = 1.1;
    double back = 0.2;
    double brake = 1.5;
    double keep = 0.8;
    double go[2] = {1.2, 2.6};
  } lip;
  struct {
    double legTuck = 0.62;
    double legOpen = 0.88;
    double ollie = 0.3;
    double legFreq = 9.0;
    double legAcc = 45.0;
    double legVel = 3.4;
    double shapeRate = 5.5;
    double twistMax = 0.5585053606381855;
    double twistRate = 3.2;
    double tiltMax = 0.4188790204786391;
    double tiltRate = 2.6;
    double bail = 2.8;
    double cda = 0.5;
  } air;
  struct {
    double tiltClean = 0.29670597283903605;
    double tiltHand = 0.5934119456780721;
    double tiltCrash = 0.9075712110370514;
    double yawClean = 0.3141592653589793;
    double yawHand = 0.7330382858376184;
    double yawCrash = 1.0821041362364843;
    double legHand = 1.13;
    double legCrash = 1.36;
    double snowAbsorb = 0.75;
  } land;
  struct {
    double v0 = 0.11;
    double kinetic = 0.74;
    double kShear = 3.2;
    double catchGain = 2.6;
    double iceScrape = 0.3;
    double catchMin = 0.9;
  } edge;
  struct {
    double drag[6][2] = {{0.0, 0.0}, {0.1, 0.0}, {0.15, 0.0006}, {0.3, 0.0026}, {0.6, 0.0056}, {1.2, 0.0095}};
    double run[6][2] = {{0.0, 0.0}, {0.1, 0.0}, {0.15, 0.0009}, {0.4, 0.0012}, {0.7, 0.0031}, {1.2, 0.0034}};
    double turn[6][2] = {{0.0, 1.0}, {0.05, 0.78}, {0.15, 0.47}, {0.3, 0.39}, {0.6, 0.3}, {1.2, 0.24}};
  } depth;
  struct {
    double lift = 9.5;
    double pack = 0.7;
    double drag = 0.16;
    double fresh = 0.28;
    double backLean = 0.15707963267948966;
    double dive = 0.1;
    double slope[2] = {0.017453292519943295, 0.05235987755982989};
    double deep[2] = {0.115, 0.16};
    double free = 0.7;
    double thin = 0.5;
    double thinV[2] = {12.0, 16.0};
    double flat = 2.0;
  } powder;
  struct {
    double tBest = -3.0;
    double tCold = 0.0021;
    double tWet = 0.006;
    double vUp = 0.0065;
    double glide = 0.74;
    double glideV[2] = {6.0, 16.0};
  } friction;
  double rhoAir = 1.12;
  struct {
    double mu = 0.36;
    double muIce = 0.15;
    double edge = 0.75;
    double edgeIce = 0.2;
    double bounce = 0.22;
    double plough = 0.22;
    double muGrow = 0.2;
    double minTime = 1.1;
    double maxTime = 7.0;
    double getup = 1.0;
    double maxSpin = 9.0;
    double trip = 0.13;
    double tripT = 0.09;
    double brace = 90.0;
    double legF = 4.5;
    double legRest = 0.62;
    struct {
      double v = 1.5;
      double lie = 1.05;
      double late = 1.8;
      double up = 1.2;
      double least = 0.8;
      double dig = 2.0;
    } hit;
  } crash;
  struct {
    double depth = 1.2;
    double give = 0.14;
    double lone = 0.6;
    double rub = 0.35;
    double drag = 0.8;
    double free[2] = {0.3, 1.5};
    double out = 0.6;
    double calm = 1.0;
    double spin = 5.0;
    double trip = 0.4;
    double look = 3.3;
  } net;
  struct {
    double rider = 0.27;
    double look = 9.0;
    double sapling = 3.4;
    double brush = 0.16;
    double twig[3][2] = {{1.5, 0.5}, {2.7, 0.667}, {3.4, 1.0}};
  } hit;
  struct {
    double vMin = 3.0;
    double reach = 75.0;
    double ahead = 3.0;
    double steps = 25.0;
    double lag = 0.15;
    double acc = 0.75;
    double ease = 0.9;
    double margin = 0.7;
    double ttc[2] = {2.8, 1.5};
    double rate = 9.0;
    double load = 0.2;
    double dropFar[2] = {3.6, 105.0};
    double eye = 1.6;
    double look = 2.0;
    double spotUp = 0.5;
    double dropT[2] = {3.8, 2.0};
    double side = 0.28;
    double straight = 0.8;
    double scrubT[2] = {1.15, 0.95};
    double scrubV = 0.9;
    double scrubRate[2] = {8.0, 12.0};
    double scrubTurn = 0.5;
    double scrubPull = 5.0;
    double scrubS = 0.0;
    double scrubMin = 0.15;
    double scrubHold = 0.12;
    double scrubFade = 3.0;
    double withS = 1.0;
    double tail = 0.7;
    double tailS[2] = {-25.0, 45.0};
  } guard;
  struct {
    double from = 0.7;
    double full = 1.3;
    double ahead[3] = {8.0, 10.0, 0.8};
    double rows = 4.0;
    double side = 9.0;
    double wide = 12.0;
    double groomed = 0.2;
    double span = 0.83;
    double lift = 3.3;
    double over = 2.5;
    double most = 5.0;
    double rise[2] = {3.0, 7.5};
    double thick[3] = {1.0, 1.6, 3.0};
    double tuck = 1.0;
    double idle[2] = {3.0, 20.0};
    double nat = 0.25;
    double block[2] = {0.5, 0.9};
    double dodge = 3.2;
    double dodgeV = 1.1;
  } woods;
  struct {
    double acc[7][2] = {{0.0, 2.6}, {3.0, 2.5}, {5.0, 1.9}, {7.0, 1.15}, {8.7, 0.45}, {10.0, 0.12}, {12.0, 0.0}};
    double dive = 1.0;
    double slope[2] = {0.04, 0.068};
    double fade[3] = {9.0, 15.5, 27.0};
    double climb = 0.8;
    double res = 0.28;
    double resMax = 2.6;
    double resV[2] = {6.0, 12.0};
    double up = 5.0;
    double off = 5.0;
    double skate[2] = {1.1, 1.6};
    double shuffle[2] = {2.8, 3.2};
    double out[2] = {0.4, 0.4};
    double shove = 1.2;
    double tuck[2] = {10.0, 12.0};
    double steep[2] = {0.11, 0.16};
    double period[4] = {0.9, 0.7, 1.05, 0.55};
    double autoV[2] = {1.6, 3.0};
    double flat = 0.12;
    double stuck[2] = {0.7, 2.4};
  } drive;
  struct {
    double skateMax = 3.4;
    double hikeFlat = 1.35;
    double hikeTurn = 2.2;
    double hikeMaxSlope = 1.0995574287564276;
    double strap = 1.8;
    double strapHurry = 2.5;
    double liftSpeed = 5.0;
  } move;
  struct {
    double up[9][2] = {{0.0, 3.35}, {15.0, 2.55}, {25.0, 1.95}, {35.0, 1.4}, {45.0, 1.0}, {55.0, 0.8}, {63.0, 0.6}, {71.0, 0.42}, {79.0, 0.24}};
    double down[6][2] = {{0.0, 3.35}, {12.0, 3.4}, {25.0, 2.7}, {35.0, 1.9}, {48.0, 1.2}, {60.0, 0.7}};
    double across = 1.5;
    double snow = 2.9;
    double rock = 1.19;
    double sit = 1.33;
    double slideAt = 0.66;
    double step = 0.62;
    double jump = 2.75;
    double turn = 8.0;
    double off = 0.58;
    double on = 1.05;
    double hop = 0.63;
    double tail = 0.6;
    double beside = 0.5;
    double slow = 3.0;
    double runOn = 1.9;
  } walk;
  struct {
    double on = 1.5;
    double off = 2.2;
    double turn = 2.3;
    double spin = 3.4;
    double push = 190.0;
    double climb = 0.42;
    double hop = 620.0;
    double heed = 1.6;
    double glide = 0.075;
    double hold[2] = {0.7, 1.2};
    double jam = 0.8;
    struct {
      double span = 7.0;
      double rise = 2.5;
      double calm = 1.6;
      double hold = 1.5;
      double stop = 6.5;
      double vmax = 9.0;
    } gut;
  } escape;
  struct {
    double v[2] = {2.5, 4.0};
    double rev = 3.0;
    double time[2] = {0.5, 0.8};
    double gap = 1.0;
    double again = 0.25;
    double done = 0.17453292519943295;
    double turn[2] = {4.2, 1.8};
    double gain = 6.0;
    double dead = 0.06981317007977318;
    double lean = 0.9599310885968813;
    double even = 2.6179938779914944;
    double climb[2] = {0.145, 0.21};
    double across = 1.361356816555577;
    double span = 2.0;
    double up = 2.0;
    double late[2] = {0.6, 0.74};
    double nose[2] = {0.2617993877991494, 0.8};
    double still = 0.25;
    double back = 1.5;
    double slide = 0.06;
    double fall[2] = {0.6108652381980153, 1.0471975511965976};
    double least = 2.0;
  } face;
  struct {
    double every = 0.1;
    double span = 12.0;
  } rewind;
  struct {
    double warn = 4.0;
    double rescue = 9.0;
    double loop = 22.0;
  } stuck;
  struct {
    double work = 2.6;
    double full = 0.42;
    double time = 0.28;
    double rise = 0.38;
  } flow;
  struct {
    double from = 0.24434609527920614;
    double v[2] = {17.0, 26.0};
  } cruise;
  struct {
    double ahead = 0.75;
    double freq = 5.5;
    double maxRate = 4.2;
    double maxYaw = 1.0821041362364843;
  } look;
  struct {
    double free = 0.0;
    double small = 0.0;
    double gap[3] = {3.4, 48.0, 16.0};
    double home[3] = {2.6, 40.0, 16.0};
    double flat[3] = {3.4, 48.0, 16.0};
    double must[2] = {0.4, 0.4};
    double drop = 1.7;
    double big = 1.4;
    double rest = 0.0;
    double dry = 0.0;
    double tired = 1.0;
    double idle = 30.0;
    double wait = 99.0;
    struct {
      double small = 1.0;
      double gap[3] = {3.4, 1.6, 0.4};
      double home[3] = {2.6, 1.2, 0.2};
      double flat[3] = {3.4, 1.6, 0.4};
      double must[2] = {0.4, 0.2};
      double drop = 0.0;
      double big = 0.0;
      double rest = 0.3;
      double dry = 5.5;
      double tired = 1.6;
      double idle = 7.0;
      double wait = 3.0;
    } lesson;
  } tips;
  struct {
    double on = 1.0;
    double late = 0.25;
    double join = 0.12;
    double edge = 0.13962634015954636;
    double left = 0.25;
    double again = 0.12;
    double tilt = 0.22689280275926285;
    double tiltMax = 0.4188790204786391;
    double lean = 0.20943951023931956;
    double leanV = 1.2;
    double hop = 0.46;
    double swap = 0.26;
    double soft = 0.2;
    double softE = 0.28;
    double full = 0.42;
    double back = 0.8;
    double clear = 0.1;
    double over = 0.06;
    double fast = 60.0;
    double twist = 12.0;
    double settle = 0.05;
    double late2 = 0.3;
    double bend = 0.47123889803846897;
    double calm = 7.0;
    double ease = 0.4;
    double arcV = 3.0;
    double layV = 7.0;
  } combo;
  struct {
    double on = 1.0;
    double amount = 1.0;
    double often = 1.0;
    double revert = 1.0;
    double scene = 1.0;
    double every = 16.0;
    double land = 1.0;
    double first[2] = {3.0, 9.0};
    double calm = 0.6;
    double ahead = 1.0;
    double fade = 0.18;
    double rise = 0.3;
    double steer = 0.3;
    double slope = 0.5934119456780721;
    double speed = 3.0;
    double crouch = 0.35;
    double press = 0.05;
    double hop = 0.6;
    double retry = 0.5;
    double easeV[2] = {8.0, 26.0};
    double easeG = 0.0;
    double easeLean = 18.0;
    double easeHold = 0.02;
    double easeT = 0.05;
    double bend = 0.3;
    double easeBeat[2] = {1.45, 0.9};
    double easeLast[2] = {0.9, 0.5};
    double easeLow = 0.75;
    double easeAmt = 0.8;
    double smooth = 0.25;
    double leave = 0.4;
    double handBal = 0.15;
    double handAhead = 1.1;
    double handRough = 0.8;
    double handUp = 0.75;
    double bent = 8.0;
    double eyes = 0.5;
    double near = 10.0;
    double wide = 5.0;
    double over = 0.22689280275926285;
    double least = 0.45;
    double graze[2] = {1.0, 0.6};
    double sure = 2.5;
    double apart = 20.0;
    double after = 0.2;
    double flat = 5.0;
    double idle = 4.0;
    double seed = 20251.0;
  } autoV;
  SnowKind snow[8] = { // 顺序同 SurfKind
    {160000000.0, 125000.0, 0.034, 0.13962634015954636, 480.0, 0.65, 0.0},
    {9500.0, 2600.0, 0.033, 0.20943951023931956, 110.0, 0.15, 0.0},
    {60000000.0, 70000.0, 0.047, 0.13962634015954636, 380.0, 0.55, 0.55},
    {40000000.0, 55000.0, 0.042, 0.10471975511965978, 350.0, 0.6, 0.0},
    {30000000000.0, 200000.0, 0.002, 0.13962634015954636, 900.0, 0.95, 0.0},
    {1000000000000.0, 0.0, 0.38, 0.3490658503988659, 0.0, 1.0, 0.0},
    {60000000000.0, 240000.0, 0.012, 0.026179938779914945, 917.0, 1.0, 0.0},
    {1000000000000.0, 0.0, 0.09, 0.08726646259971647, 0.0, 1.0, 0.0},
  };
};

inline AssistParams assistParams(int32_t k) { // 0 休闲 1 标准 2 写实
  AssistParams a;
  if (k == 0) { a.icy = 1.0; a.drive = 1.0; a.snap = 1.0; a.key = 1.0; a.push = 1.0; a.leanAcc = 28.0; a.along = 0.9; a.leanWall = 22.0; a.bal = 45.0; a.steady = 0.8; a.hold = 7.0; a.feel = 0.95; a.guard = 1.0; a.grip = 1.0; a.back = 1.0; a.leg = 8.0; a.tol = 1.4; a.gmax = 1.0; a.gfast = 1.35; a.fall = 1.4; a.trav = 1.0; a.travMax = 0.7330382858376184; a.rmin = 9.5; a.glide = 0.14; a.cruise = 0.6; a.floatK = 0.45; a.dropFrom = 0.8; a.dropWarn = 1.3; a.dropLesson = 1.1; a.dropBlind = 1.2; a.dropAcc = 14.0; a.woodV = 7.8; a.woodW = 10.6; a.woodA = 3.0; a.dodgeV = 8.3; a.scrub = 20.0; a.lean = 1.9; a.air = 1.0; a.twistK = 1.25; a.hit = 8.5; a.graze = 1.9; a.slam = 9.0; a.lip = 0.43; a.quick = 1.0; a.soak = 1.0; a.buffer = 1.0; a.timing = 1.0; a.avoid = 1.15; a.cliff = 1.0; a.stone = 4.5; a.glideK = 0.5; a.slowSafe = 9.0; a.rise.tmin = 0.4; a.rise.v = 5.5; a.rise.grow = 3.5; a.rise.up = 1.0; a.rise.dig = 3.5; }
  else if (k == 1) { a.icy = 1.0; a.drive = 1.0; a.snap = 1.0; a.key = 1.0; a.push = 1.0; a.leanAcc = 24.0; a.along = 0.9; a.leanWall = 16.0; a.bal = 30.0; a.steady = 0.5; a.hold = 4.0; a.feel = 0.85; a.guard = 1.0; a.grip = 0.92; a.back = 0.9; a.leg = 6.2; a.tol = 1.0; a.gmax = 1.0; a.gfast = 1.35; a.fall = 1.1; a.trav = 0.95; a.travMax = 0.767944870877505; a.rmin = 9.0; a.glide = 0.12; a.cruise = 0.0; a.floatK = 1.0; a.dropFrom = 0.9; a.dropWarn = 1.5; a.dropLesson = 0.9; a.dropBlind = 0.9; a.dropAcc = 14.0; a.woodV = 8.9; a.woodW = 12.5; a.woodA = 2.05; a.dodgeV = 10.6; a.scrub = 10.0; a.lean = 1.9; a.air = 0.8; a.twistK = 1.0; a.hit = 7.0; a.graze = 1.7; a.slam = 7.0; a.lip = 0.46; a.quick = 1.0; a.soak = 1.0; a.buffer = 1.0; a.timing = 1.0; a.avoid = 1.0; a.cliff = 1.0; a.stone = 3.2; a.glideK = 0.35; a.slowSafe = 8.0; a.gwall = 1.15; a.rise.tmin = 0.45; a.rise.v = 6.4; a.rise.grow = 3.9; a.rise.up = 1.05; a.rise.dig = 3.0; }
  else { a.icy = 0.0; a.drive = 0.6; a.snap = 0.8; a.key = 0.7; a.push = 0.0; a.leanAcc = 13.0; a.along = 0.2; a.leanWall = 10.0; a.bal = 4.0; a.hold = 1.8; a.feel = 0.4; a.guard = 0.12; a.grip = 0.2; a.back = 0.3; a.leg = 5.0; a.tol = 0.78; a.gmax = 1.45; a.gfast = 1.15; a.fall = 0.6; a.trav = 0.0; a.travMax = 1.2915436464758039; a.rmin = 3.1; a.glide = 0.0; a.cruise = 0.0; a.floatK = 0.33; a.dropFrom = 1.3; a.dropWarn = 1.3; a.dropLesson = 1.3; a.dropBlind = 1.3; a.dropAcc = 0.0; a.woodV = 0.0; a.woodW = 0.0; a.woodA = 0.0; a.dodgeV = 0.0; a.scrub = 0.0; a.lean = 1.0; a.air = 0.15; a.twistK = 0.85; a.hit = 3.0; a.graze = 1.15; a.slam = 3.9; a.lip = 0.8; a.quick = 0.3; a.soak = 1.0; a.buffer = 0.0; a.timing = 0.0; a.avoid = 0.0; a.cliff = 0.0; a.stone = 1.5; a.glideK = 1.0; a.slowSafe = 1.5; a.wallMem = 3.0; a.lean0 = 1.0; a.balWall = 7.0; a.quickWall = 0.0; a.rise.tmin = 1.1; a.rise.v = 0.7; a.rise.grow = 0.0; a.rise.up = 1.6; a.rise.dig = 1.0; }
  return a;
}
/* 流派：在自由滑的参数上乘倍率。0 自由滑 1 刻滑 2 平花 3 自由式 */
inline void applyStyle(int32_t style, Params& P, AssistParams& A) {
  switch (style) {
    case 1: P.board.sidecut *= 1.28; P.board.EI *= 1.375; P.board.length *= 1.051; P.board.effEdge *= 1.111; P.board.waist *= 0.937; P.board.drift *= 0.364; P.board.detwist *= 0.72; A.gmax *= 1.3; A.leanAcc *= 1.3; A.lean *= 1.04; P.snap.angle *= 1.14; P.snap.freq *= 1.22; P.body.cdaTuck *= 0.88; P.edge.kShear *= 1.25; P.body.cdaStand *= 0.88; A.rmin *= 1.15; A.travMax *= 1.12; P.push.speed *= 0.8; P.push.Lspin *= 0.72; P.push.Lflip *= 0.7; P.body.twist *= 0.85; P.turn.mid *= 1.25; P.press.fit *= 0.82; P.press.digA *= 1.3; break;
    case 2: P.board.sidecut *= 0.841; P.board.EI *= 0.542; P.board.length *= 0.936; P.board.effEdge *= 0.897; P.board.waist *= 0.992; P.board.yawInertia *= 0.731; A.gmax *= 1.06; A.rmin *= 0.6; P.push.Lspin *= 1.15; P.push.over *= 3.0; P.snap.angle *= 1.5; P.snap.slow *= 1.5; P.snap.freq *= 1.4; P.body.cdaTuck *= 1.2; A.twistK *= 1.45; P.edge.kShear *= 0.72; P.keys.start *= 1.25; P.push.charge *= 0.62; P.push.speed *= 1.04; P.push.pop *= 1.7; P.body.cdaStand *= 1.25; A.glide *= 0.7; P.press.digA *= 0.3; break;
    case 3: P.board.sidecut *= 0.951; P.board.length *= 0.981; P.board.effEdge *= 0.966; A.gmax *= 1.08; A.rmin *= 0.85; P.snap.angle *= 1.25; P.snap.freq *= 1.25; P.push.speed *= 1.22; P.push.pop *= 1.25; P.push.over *= 3.0; P.push.charge *= 0.82; P.push.Lspin *= 1.45; P.push.Lflip *= 1.3; P.air.shapeRate *= 1.2; A.tol *= 1.15; A.leg *= 1.12; A.twistK *= 1.15; P.press.digA *= 2.2; break;
    default: break;
  }
}
/* 固定器角度（度，前脚、后脚，正 = 朝板头）和两脚距离（米） */
constexpr double kStance[4][3] = {{15.0, -9.0, 0.55}, {39.0, 27.0, 0.48}, {15.0, -15.0, 0.51}, {15.0, -13.0, 0.6}};
} // namespace sbcore
