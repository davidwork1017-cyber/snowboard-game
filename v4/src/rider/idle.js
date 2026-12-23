/* 停着时的小动作。底层是呼吸、重心在两脚之间慢慢换、头随便看看；上面插动作，每 30 秒 6 次上下。
   每一轮十二个动作洗一次牌，幅度、方向、快慢也跟着变，同一个动作不会接连出现；由种子决定，可复现。
   手位在胸口坐标系：x 脚尖方向、y 上、z 板尾方向。 */
import { smooth, lerp, mix } from './vec.js';
const KIND = ['look', 'goggles', 'pat', 'fingers', 'gaze', 'shift', 'rub', 'knees', 'twist', 'down', 'thigh', 'shake'], DUR = { look: 3.6, goggles: 3.0, pat: 2.6, fingers: 2.8, gaze: 4.6, shift: 2.6, rub: 2.8, knees: 4.4, twist: 3.4, down: 2.8, thigh: 2.4, shake: 1.7 }, FAST = { shake: 1, shift: 1, pat: 1, thigh: 1 };
const h1 = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
const laps = [], lap = (n) => (laps[n] ||= (() => { const a = KIND.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(h1(n * 31 + i * 7.3) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } if (n > 0 && a[0] === lap(n - 1).list.at(-1).name) a.push(a.shift()); let t = 0; const list = a.map((name, i) => { const r = n * 100 + i, gap = 0.7 + 1.7 * h1(r + 0.31), d = DUR[name] * (0.85 + 0.35 * h1(r + 0.77)), o = { name, s: t + gap, d, sg: h1(r + 0.13) > 0.5 ? 1 : -1, amp: 0.75 + 0.5 * h1(r + 0.59), v: h1(r + 0.91) }; t = o.s + d; return o; }); return { list, len: t }; })());
export function idleAction(still) { let u = Math.max(0, still), n = 0; while (n < 200 && u >= lap(n).len) u -= lap(n++).len; const a = lap(n).list.find((x) => u >= x.s && u < x.s + x.d); return a ? { ...a, p: (u - a.s) / a.d } : null; }
export function idlePose(still, t, mode) {
  const a = idleAction(still), name = a?.name, p = a?.p ?? 0, sg = a?.sg ?? 1, amp = a?.amp ?? 1, k = a ? (FAST[name] ? smooth(0, 0.22, p) * smooth(1, 0.72, p) : smooth(0, 0.18, p) * smooth(1, 0.80, p)) : 0;
  const br = Math.sin(t * 1.65), sh = Math.sin(t * 0.47) * 0.6 + Math.sin(t * 0.81 + 1.7) * 0.4, o = { pel: [0.014 * Math.sin(t * 0.63 + 0.4), 0.004 * br, 0.042 * sh], bend: 0.03 + 0.02 * Math.sin(t * 0.33), breath: br, yaw: 0.07 * Math.sin(t * 0.29), hF: [0.17 + 0.012 * br, -0.45, -0.29 + 0.015 * sh], hR: [0.12, -0.47, 0.28 + 0.015 * sh], look: [0.34 * Math.sin(t * 0.31) + 0.16 * Math.sin(t * 0.79 + 2), 0.06 * Math.sin(t * 0.41)], goggle: 0, curl: 0.10 * Math.sin(t * 0.9), shrug: 0, cheer: 1, cF: [0, 0, 0], cR: [0, 0, 0] };
  if (k > 0) {
    if (name === 'look') { o.look[0] += k * sg * amp * 1.05 * Math.sin((p - 0.08) * 6.6); o.yaw += k * sg * amp * 0.26 * Math.sin((p - 0.13) * 6.6); }
    else if (name === 'gaze') { o.look[0] += k * sg * 0.75 * amp; o.look[1] += k * 0.14; o.yaw += k * sg * 0.24; o.hR = mix(o.hR, [0.06, -0.27, 0.27], k * 0.85); o.pel[2] += 0.055 * k * sg; o.pel[0] -= 0.015 * k; }
    else if (name === 'goggles') { o.goggle = smooth(0.06, 0.32, p) * smooth(0.94, 0.70, p); o.look[1] -= 0.14 * k; o.look[0] *= 1 - k; }
    else if (name === 'pat') { const c = Math.max(0, Math.sin(p * 6.283 * (3 + Math.round(a.v * 2)))); o.hR = mix(o.hR, [0.30 - 0.02 * c, -0.02 + 0.075 * c - 0.06 * p, -0.13], k); o.look[0] += 0.45 * k; o.look[1] -= 0.42 * k; o.yaw -= 0.10 * k; o.shrug = 0.3 * k; } // 右手拍掉左肩、左臂上的雪
    else if (name === 'thigh') { const c = Math.max(0, Math.sin(p * 6.283 * 4)); o.hF = mix(o.hF, [0.27 + 0.05 * c, -0.50 - 0.03 * p, -0.17], k); o.hR = mix(o.hR, [0.27 + 0.05 * (1 - c), -0.50 - 0.03 * p, 0.17], k); o.bend += 0.34 * k; o.look[1] -= 0.45 * k; o.look[0] *= 1 - k; }
    else if (name === 'fingers') { const c = 0.5 - 0.5 * Math.cos(p * 6.283 * (3 + Math.round(a.v))); o.hF = mix(o.hF, [0.31, -0.24, -0.19], k); if (a.v > 0.4) o.hR = mix(o.hR, [0.29, -0.27, 0.15], k); o.curl += k * (0.75 * c - 0.15); o.look[1] -= 0.40 * k; o.look[0] = lerp(o.look[0], -0.12, k); }
    else if (name === 'rub') { const c = 0.035 * Math.sin(t * 15) * k; o.hF = mix(o.hF, [0.33, -0.24 + c, -0.08], k); o.hR = mix(o.hR, [0.33, -0.24 - c, 0.03], k); o.look[1] -= 0.26 * k; o.look[0] *= 1 - k; o.bend += 0.07 * k; o.shrug = 0.5 * k; }
    else if (name === 'shift') { const q = Math.sin(p * Math.PI); o.pel[2] += 0.085 * sg * q * amp; o.pel[1] -= 0.045 * q; o.pel[0] -= 0.02 * q; o.bend += 0.07 * q; o.yaw += 0.12 * sg * q; o.hF[1] += 0.05 * q; o.hR[1] += 0.05 * q; }
    else if (name === 'twist') { const s = Math.sin((p - 0.08) * 7.4); o.yaw += 0.58 * s * k * sg * amp; o.look[0] += 0.3 * s * k * sg; o.hF = mix(o.hF, [0.24, -0.15, -0.36], k); o.hR = mix(o.hR, [0.22, -0.15, 0.36], k); }
    else if (name === 'knees') { o.bend += 0.62 * k; o.pel[1] -= 0.11 * k; o.pel[0] -= 0.05 * k; o.hF = mix(o.hF, [0.20, -0.50, -0.20], k); o.hR = mix(o.hR, [0.20, -0.50, 0.20], k); o.look[1] += 0.10 * k; o.look[0] *= 1 - 0.4 * k; o.breath = lerp(o.breath, Math.sin(t * 2.5) * 1.6, k); }
    else if (name === 'shake') { const c = Math.sin(t * 24) * k; o.hF = mix(o.hF, [0.24 + 0.02 * c, -0.43 + 0.03 * c, -0.32], k); o.hR = mix(o.hR, [0.22 - 0.02 * c, -0.43 - 0.03 * c, 0.32], k); o.shrug = 0.7 * k; }
    else if (name === 'down') { o.look[1] -= 0.75 * k; o.look[0] = lerp(o.look[0], sg * 0.35, k); o.bend += 0.16 * k; o.pel[2] += 0.03 * sg * k; }
  }
  // 庆祝：双拳举起，收一下再推高，之后放松成单手高举
  const c = Math.sin(t * 4.3), two = 0.5 + 0.5 * Math.sin(t * 0.8 + 1.2), s = smooth(0.25, 0.6, two); o.cF = mix([0.12, 0.52 + 0.03 * c, -0.34], [0.16, 0.50 + 0.05 * c, -0.44], s); o.cR = mix([0.16, -0.22, 0.42], [0.02, 0.48 - 0.05 * c, 0.46], s); return o;
}
