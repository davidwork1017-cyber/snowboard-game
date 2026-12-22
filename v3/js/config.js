/* 滚落线 v3 · 全部可调参数集中在这里。长度单位米，时间单位秒，角度单位弧度（注明的除外）。 */
(function () {
  'use strict';
  const SB = (window.SB3 = {});
  const DEG = Math.PI / 180;

  SB.CFG = {
    SEED: 20310, // 布局随机种子：固定，保证每次开局雪道一致
    STORE_KEY: 'gunluoxian-v3:', // localStorage 前缀（和同域名的其他版本隔开）

    COURSE: {
      LENGTH: 1600, // 起点线到终点线
      BACK: 150, // 起点后方多铺的地形
      RUNOUT: 520, // 终点后方多铺的地形
      GRADE: 0.235, // 平均坡度（下降 / 水平），约 13°
      HALF_WIDTH: 15.5, // 雪道半宽基准，沿途 ±3 变化
      CURVES: [[34, 152, 0], [13, 69, 1.1]], // 中线弯道：[幅度, 波长/2π, 相位]
      BANK: 17, // 弯道外侧抬高系数
      // 起伏 [中心位置, 长度, 高度]
      ROLLERS: [
        [178, 40, 1.5], [212, 34, 1.2], [402, 44, 2.0], [446, 38, 1.5], [632, 42, 1.9],
        [676, 36, 1.4], [718, 36, 1.3], [896, 44, 2.1], [1096, 40, 1.8], [1138, 36, 1.5],
        [1182, 40, 1.7], [1368, 44, 2.0], [1412, 36, 1.4],
      ],
    },

    GATE: {
      COUNT: 28,
      FIRST: 78, // 第一道门位置
      GAP: 53, // 门距
      HALF: 4.0, // 门内净宽的一半
      TOUCH: 0.45, // 离杆多近算擦杆
    },

    KICKER: {
      AFTER_GATE: [2, 7, 12, 16, 21, 25], // 在第几道门（从 0 数）后面放跳台
      OFFSET: 15, // 跳台台口离该门的距离
      LEN: 11, HEIGHT: 1.3, HALF_WIDTH: 3.6, DROP: 2, // 助滑长、台高、半宽、台口后回落距离
    },

    PHYS: {
      STEP: 1 / 120, // 固定步长
      MAX_FRAME: 0.25, // 单帧最多补这么多时间，再慢就整体变慢，不跳步
      G: 9.81,
      SLOPE_GAIN: 1.62, // 沿坡分力放大（街机手感）
      FRICTION: 0.42, // 雪面摩擦减速度
      DRAG: 0.0064, // 站姿风阻系数（× v²）
      DRAG_TUCK: 0.0037, // 蹲伏风阻
      TUCK_PUSH: 1.1, // 蹲伏时低速额外推力
      BRAKE: 12, // 刹车减速度
      TURN_RATE: 2.5, // 最大转向速率
      TURN_FALLOFF: 25, // 速度越高转得越慢，这是半衰速度
      TURN_TUCK: 0.6, // 蹲伏时的转向比例
      GRIP: 5.6, GRIP_FAST: 3.3, // 侧滑消除速度：低速 / 高速
      CARVE_KEEP: 0.8, // 转弯时侧向速度转成前进速度的比例
      START_SPEED: 5,
      LIFT: 6, // 地形下坠超过重力多少才离地（腿部缓冲）
      OFF_DRAG: 0.32, // 道外深雪阻力（× v）
      MOUND_DRAG: 5, // 压上雪堆时的额外减速度
      OFF_SOFT: 11, // 出界多远开始往回推
      OFF_HARD: 24, // 出界绝对上限
    },

    AIR: {
      JUMP: 5.4, // 起跳竖直速度
      BUFFER: 0.13, COYOTE: 0.1, // 提前按 / 离地后补按的宽限
      SPIN: 6.1, // 转体最大角速度，约 350°/s
      FLIP: 5.6, // 空翻最大角速度
      STEER: 0.045, // 空中微调方向（要小，否则转体会把人带偏）
      LAND_YAW: 50 * DEG, // 板身与前进方向夹角超过它就摔
      LAND_FLIP: 55 * DEG, // 空翻没转完的容许角
      ASSIST: 38 * DEG, // 松手后离整圈这么近会自动摆正
      PERFECT: 12 * DEG,
    },

    CRASH: {
      TIME: 1.7, // 摔倒滑行时长
      QUICK: 0.75, // 这之后按空格可快速起身
      GETUP: 0.7,
      FRICTION: 6.5,
      SAFE: 1.2, // 起身后的保护时间
      BUMP_SPEED: 4.5, // 低于此速度撞东西只弹开
    },

    HIT: { RIDER: 0.38, TREE: 0.42, ROCK: 0.82, POST: 0.4 }, // 碰撞半径（树、岩石再乘自身缩放）

    SCORE: {
      PER_METER: 1, GATE: 100, COMBO_STEP: 20, COMBO_MAX: 10,
      SPIN: { 180: 100, 360: 300, 540: 600, 720: 1000, 900: 1500, 1080: 2100 },
      FLIP: 500, PERFECT: 50, CRASH: 150,
    },

    CAM: {
      DIST: 5.1, HEIGHT: 2.35, AHEAD: 9, FOV: 58, FOV_FAST: 76, SPEED_REF: 30, ROLL: 0.13,
    },

    VIEW: { SHADOW: 46, SHADOW_MAP: 2048, FOG: 0.00265, DRAW: 640, TREES: 3400 },

    COLOR: {
      sun: 0xffeace, skyTop: 0x2f6cb8, skyMid: 0x8dbbe4, horizon: 0xe2ebf4, hemiSky: 0x9cc4f5, hemiGround: 0xc9d2e6,
      red: 0xe23b2e, blue: 0x1f62d0, amber: 0xffb020,
      jacket: 0xf2542d, jacketDark: 0xb93519, pants: 0x27305a, helmet: 0xf7f3e8, goggle: 0x19c7c9, scarf: 0x18a5a0, board: 0xffc933,
    },
  };
})();
