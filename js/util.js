/* ============================================================
 * util.js —— 命名空间、集中常量、随机数与数学工具
 * 所有关键手感参数集中在 SB.CFG，方便调参。
 * ============================================================ */
(function () {
  'use strict';
  const SB = (window.SB = window.SB || {});

  /* ---------- 全局可调参数（单位：米 / 秒 / 弧度） ---------- */
  SB.CFG = {
    // 雪道
    COURSE_LENGTH: 1400,        // 雪道总长（米），要求 >= 1200
    TRACK_HALF_WIDTH: 13,       // 压雪道半宽（米），两侧边界
    TERRAIN_HALF_WIDTH: 150,    // 地形网格半宽（米），向两侧延伸到林带之外
    START_D: 0,                 // 起点里程
    END_D: 1400,                // 终点里程
    START_ARCH_D: 8,            // 起点拱门里程
    FINISH_ARCH_D: 1400,        // 终点拱门里程

    // 地形坡度 / 起伏
    BASE_GRADE: 0.235,          // 基础平均坡度（高/长，约 13.2°）
    ROLLER_AMP: 1.7,            // 连续起伏振幅（米）
    ROLLER_WAVELEN: 46,         // 起伏波长（米）
    ROLLER2_AMP: 0.7,
    ROLLER2_WAVELEN: 23,

    // 中心弯道（中心线横向偏移）
    CURVE_A1: 15, CURVE_L1: 620, CURVE_P1: 0.4,
    CURVE_A2: 6.5, CURVE_L2: 260, CURVE_P2: 2.1,

    // 物理
    GRAVITY: 9.82,              // 重力加速度
    MAX_SPEED: 30.5,            // 普通最高速度 m/s（约 110 km/h）
    CROUCH_MAX_SPEED: 35.5,     // 蹲伏最高速度 m/s（约 128 km/h）
    START_SPEED: 6,             // 开局初速度 m/s
    ROLL_FRICTION: 0.26,        // 雪面滚动摩擦减速度 m/s²
    DRAG_K: 0.0032,             // 空气/雪面阻力系数（a = k*v²）
    CROUCH_DRAG_SCALE: 0.72,    // 蹲伏时阻力系数倍率
    BRAKE_DECEL: 9.5,           // 刹车减速度 m/s²
    OFFTRACK_DECEL: 7.5,        // （保留参考）旧版恒定深雪减速；现用下方随速度增长的阻力
    OFFTRACK_DRAG_BASE: 0.55,   // 出界深雪基础阻力 m/s²（低速也能蠕行）
    OFFTRACK_DRAG_K: 0.03,      // 出界深雪速度相关阻力系数
    OFFTRACK_SPEED_CAP: 13,     // 出界后速度上限 m/s

    // 转向
    STEER_RATE: 1.75,           // 满舵偏航角速度 rad/s
    STEER_SPEED_MIN: 6,         // 低于此速度转向几乎无效
    STEER_SPEED_FULL: 16,       // 达到此速度获得全转向权
    STEER_HIGH_SPEED_FACTOR: 0.72, // 高速时转向权下限（略有衰减）
    CROUCH_TURN_SCALE: 0.8,     // 蹲伏转向更钝
    AIR_STEER_RATE: 1.1,        // 空中方向修正速率
    SPIN_RATE: 4.6,             // 空中转体角速度 rad/s（约 1.37s 可转 360°）
    FLIP_RATE: 4.2,             // 空中空翻角速度 rad/s

    // 跳跃
    JUMP_V: 7.6,                // 起跳垂直速度 m/s
    RAMP_LAUNCH_BASE: 5.2,      // 跳台基础弹出速度
    RAMP_LAUNCH_SPEED_K: 0.13,  // 跳台弹出速度随当前速度增长

    // 落地判定
    LANDING_MAX_ANGLE: 50 * Math.PI / 180, // 板身与前进方向夹角超过此值 => 摔倒
    FLIP_TOLERANCE: 1.05,       // 空翻落地允许的残角（弧度，约 60°）

    // 摔倒
    CRASH_SLIDE_TIME: 2.1,      // 摔倒后滑行时间（秒）
    CRASH_PENALTY: 200,         // 每次摔倒扣分

    // 旗门
    GATE_FIRST_D: 150,          // 第一个旗门里程
    GATE_SPACING: 82,           // 旗门间距（米）
    GATE_COUNT: 14,             // 旗门数量
    GATE_HALF_WIDTH: 3.6,      // 旗门半宽（两杆间距一半）
    GATE_POLE_R: 0.12,          // 旗门杆碰撞半径（仅视觉，不做实体碰撞）

    // 计分
    SCORE_PER_METER: 2,         // 距离分 = 里程 * 此值
    GATE_BASE_SCORE: 100,       // 穿门基础分
    GATE_COMBO_BONUS: 50,       // 每级连击额外分
    MISS_PENALTY: 25,           // 漏门扣分（轻微）
    TRICK_SPIN_BASE: 150,       // 每 180° 转体基础分
    TRICK_FLIP_SCORE: 500,      // 每个完整空翻分

    // 阴影 / 相机
    SHADOW_RANGE: 55,           // 阴影相机半范围（跟随玩家）
    CAM_DIST: 6.9,              // 相机在身后距离
    CAM_HEIGHT: 3.25,          // 相机高度
    CAM_LERP: 5.5,              // 相机跟随平滑系数
    FOV_BASE: 68,
    FOV_MAX: 84,

    // 粒子
    SPRAY_MAX: 320,
    SNOWFALL_COUNT: 420
  };

  /* ---------- 固定种子随机数（mulberry32），保证每次布局一致 ---------- */
  SB.makeRng = function (seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  SB.clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  SB.lerp = (a, b, t) => a + (b - a) * t;
  SB.damp = (a, b, lambda, dt) => SB.lerp(a, b, 1 - Math.exp(-lambda * dt));
  SB.TAU = Math.PI * 2;

  // 把角度归一化到 [-PI, PI]
  SB.wrapAngle = (a) => {
    while (a > Math.PI) a -= SB.TAU;
    while (a < -Math.PI) a += SB.TAU;
    return a;
  };

  // 两方向（无向轴线）夹角，范围 [0, PI/2]：180° 与 0° 视为同向
  SB.axisAngle = (a, b) => Math.acos(SB.clamp(Math.abs(Math.cos(a - b)), 0, 1));

  // 格式化时间 m:ss.d
  SB.formatTime = (sec) => {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  };

  /* ---------- localStorage 最佳成绩（带容错） ---------- */
  SB.BEST_KEY = 'snowboard-rush-best-v1';
  SB.loadBest = function () {
    try {
      const raw = localStorage.getItem(SB.BEST_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  };
  SB.saveBest = function (data) {
    try { localStorage.setItem(SB.BEST_KEY, JSON.stringify(data)); } catch (e) { /* 隐私模式忽略 */ }
  };

  /* ---------- URL 参数 ---------- */
  SB.params = new URLSearchParams(location.search);
  SB.DEMO = SB.params.get('demo') === '1';
  SB.FAST = SB.params.get('fast') === '1';
  SB.MUTE = SB.params.get('mute') === '1';
})();
