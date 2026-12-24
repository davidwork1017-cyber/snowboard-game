/* 四个流派：站姿、固定器角度、板子外形、滑行时的身体习惯。纯数据加几个纯函数，不依赖 three。
   角度：前脚 / 后脚相对板横向的转角（度，正 = 朝板头）。half 半站距，set 站位整体往板尾挪多少（米）。
   shape：L 总长，w 板头 / 板腰 / 板尾宽，cN cT 触雪点到中心的距离，pN pT 尖端轮廓（2.3 圆头，越大越方），rN rT 翘起高度。flex 软硬（1 = 全能板）。
   body：滑行姿势在自由滑基础上的偏移。aim = 身体朝板头转多少（弧度，胯、胸），arms = 手的固定位置（胸口坐标：外、上、前）和占比，toeL… = 前刃 / 后刃压弯时两手的位置，turnW 占比，turnFold / turnAim 压弯时再折、再转多少，brkF / brkR = 横板刹车时前后手（板坐标），plant = 压弯时后手去够雪面的程度，quiet = 随身小动作的幅度。 */
export const RIDE_STYLES = {
  free: { front: 15, rear: -9, half: 0.275, set: 0, flex: 1, shape: { L: 1.56, wN: 0.297, wW: 0.252, wT: 0.297, cN: 0.585, cT: 0.585, pN: 2.35, pT: 2.35, rN: 0.058, rT: 0.052 },
    body: { up: 0, back: 0, aimP: 0, aimC: 0, fold: 0, armL: [0.42, -0.30, 0.22], armR: [0.42, -0.30, 0.12], armW: 0, kF: 0, kR: 0, toeL: [0.44, -0.20, 0.26], toeR: [0.54, -0.30, -0.02], heelL: [0.40, -0.14, 0.34], heelR: [0.48, -0.28, 0.10], turnW: 0.85, turnFold: 0.02, turnAim: 0.06, brkF: [0.34, -0.22, -0.34], brkR: [0.34, -0.22, 0.32], plant: 0.45, quiet: 1, brakeUp: 0 } },
  carve: { front: 39, rear: 27, half: 0.240, set: 0.022, flex: 0.62, shape: { L: 1.67, wN: 0.258, wW: 0.205, wT: 0.246, cN: 0.665, cT: 0.735, pN: 2.9, pT: 9, rN: 0.052, rT: 0.012 },
    body: { up: -0.035, back: 0, aimP: 0.52, aimC: 0.50, fold: 0.06, armL: [0.26, -0.30, 0.34], armR: [0.27, -0.31, 0.32], armW: 0.90, kF: -0.16, kR: -0.30, toeL: [0.22, -0.32, 0.40], toeR: [0.36, -0.30, 0.26], heelL: [0.24, -0.26, 0.42], heelR: [0.26, -0.30, 0.36], turnW: 0.95, turnFold: 0.08, turnAim: 0.10, brkF: [0.40, -0.30, -0.24], brkR: [0.38, -0.32, 0.20], plant: 1, quiet: 0.35, brakeUp: -0.03 } },
  flat: { front: 15, rear: -15, half: 0.255, set: 0, flex: 1.7, shape: { L: 1.45, wN: 0.300, wW: 0.250, wT: 0.300, cN: 0.530, cT: 0.530, pN: 2.05, pT: 2.05, rN: 0.075, rT: 0.075 },
    body: { up: 0.040, back: 0.015, aimP: -0.06, aimC: 0.04, fold: -0.20, armL: [0.31, -0.50, 0.08], armR: [0.32, -0.49, 0.02], armW: 0.92, kF: 0.02, kR: 0.02, toeL: [0.34, -0.44, 0.06], toeR: [0.44, -0.40, -0.10], heelL: [0.36, -0.40, 0.16], heelR: [0.40, -0.42, -0.10], turnW: 0.9, turnFold: -0.22, turnAim: -0.10, brkF: [0.20, -0.44, -0.36], brkR: [0.12, -0.44, 0.38], plant: 0.1, quiet: 1.7, brakeUp: 0.04 } },
  park: { front: 15, rear: -13, half: 0.300, set: 0, flex: 1.2, shape: { L: 1.53, wN: 0.298, wW: 0.252, wT: 0.298, cN: 0.585, cT: 0.585, pN: 3.1, pT: 3.1, rN: 0.060, rT: 0.060 },
    body: { up: -0.075, back: -0.02, aimP: -0.10, aimC: -0.10, fold: 0.13, armL: [0.60, -0.10, 0.10], armR: [0.60, -0.08, 0.06], armW: 0.92, kF: 0.20, kR: 0.22, toeL: [0.60, 0.02, 0.10], toeR: [0.62, -0.04, -0.04], heelL: [0.58, -0.02, 0.24], heelR: [0.62, 0.00, 0.00], turnW: 0.95, turnFold: 0.06, turnAim: -0.16, brkF: [0.26, 0.00, -0.54], brkR: [0.22, 0.04, 0.54], plant: 0.2, quiet: 0.9, brakeUp: -0.02 } },
};
export const styleOf = (id) => (Object.hasOwn(RIDE_STYLES, id) ? id : 'free');
/* 两套参数按 k 混合，换流派时逐渐过去 */
export function mixStyle(a, b, k) { if (typeof a === 'number') return a + (b - a) * k; if (Array.isArray(a)) return a.map((x, i) => x + (b[i] - x) * k); const o = {}; for (const n in a) o[n] = mixStyle(a[n], b[n], k); return o; }

const S0 = RIDE_STYLES.free.shape, cl = (x) => Math.min(1, Math.max(0, x));
/* 板的半宽和板面翘起：free 的式子和 art/rider/board.py 一致 */
export function halfWidth(s, z) { const n = z < 0, a = Math.abs(z), c = n ? s.cN : s.cT, w = n ? s.wN : s.wT, t = cl((a - c) / (s.L / 2 - c)), u = Math.min(a, c) / c; return (s.wW + (w - s.wW) * u * u) / 2 * Math.pow(Math.max(0, 1 - Math.pow(t, n ? s.pN : s.pT)), 0.46); }
export function tipRise(s, z) { const n = z < 0, c = (n ? s.cN : s.cT) - 0.02, t = cl((Math.abs(z) - c) / (s.L / 2 - c)); return (n ? s.rN : s.rT) * Math.pow(t, 1.9); }
/* 把全能板的网格点改成目标外形：长度分段拉伸，宽度按半宽比例，翘起换成新的 */
export function reshapeZ(s, z) { const n = z < 0, a = Math.abs(z), c0 = n ? S0.cN : S0.cT, c = n ? s.cN : s.cT, r = a <= c0 ? a / c0 * c : c + (a - c0) * (s.L / 2 - c) / (S0.L / 2 - c0); return n ? -r : r; }
export function reshape(s, p, o, i) { const x = p[i], y = p[i + 1], z = p[i + 2], z1 = reshapeZ(s, z), h0 = Math.max(halfWidth(S0, z), 0.004), h1 = Math.max(halfWidth(s, z1), 0.004); o[i] = x * h1 / h0; o[i + 1] = y - tipRise(S0, z) + tipRise(s, z1); o[i + 2] = z1; }
