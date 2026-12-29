/* 给 C++ 核心对数用的样本：node tools/sim/coresample.mjs <terrain|math> <输出文件> [点数]
   全是小端双精度，不四舍五入。 */
import '../lib/node.mjs';
import fs from 'node:fs';
import { rng } from '../../src/sim/vec.js';
const [, , what, out, n0] = process.argv, r = rng(20261224), KINDS = ['groomed', 'powder', 'windpack', 'crust', 'ice', 'rock', 'lake', 'wood'];
const save = (rows) => { const a = Float64Array.from(rows); fs.writeFileSync(out, Buffer.from(a.buffer)); console.log(what, out, a.length); };
if (what === 'math') { // 每行：函数编号, a, b, c, d, 结果
  const N = +n0 || 100000, R = () => r() + r() / 4294967296, S = () => 2 * R() - 1, p10 = (a, b) => 10 ** (a + (b - a) * r()), rows = [], ang = () => { const q = r(); return S() * (q < 0.3 ? 1 : q < 0.8 ? 7 : q < 0.95 ? 200 : 1e6); };
  const F = [['sin', ang], ['cos', ang], ['tan', () => S() * (r() < 0.7 ? 1.6 : 40)], ['atan', () => S() * p10(-4, 4)], ['atan2', () => S() * p10(-3, 3), () => S() * p10(-3, 3)], ['exp', () => S() * (r() < 0.7 ? 3 : 40)], ['log', () => R() * p10(-6, 6)], ['log10', () => R() * p10(-6, 6)], ['asin', S], ['acos', S],
    ['hypot', () => S() * p10(-3, 3), () => S() * p10(-3, 3)], ['hypot', () => S() * p10(-3, 3), S, S], ['hypot', S, S, S, S], ['pow', () => R() * p10(-2, 2), () => (r() < 0.6 ? [0.8, 0.5, 2, 1.7, 0.25, 3][Math.floor(r() * 6)] : S() * 4)]];
  F.forEach(([f, ...g], k) => { for (let i = 0; i < N; i++) { const a = g.map((q) => q()); rows.push(k, a[0], a[1] ?? 0, a[2] ?? 0, a[3] ?? 0, Math[f](...a)); } });
  for (const x of [0, -0, Infinity, -Infinity, NaN, 1, -1]) for (const y of [0, -0, Infinity, NaN, 1, -2]) { rows.push(4, x, y, 0, 0, Math.atan2(x, y), 10, x, y, 0, 0, Math.hypot(x, y), 13, x, y, 0, 0, Math.pow(x, y)); }
  // 特殊值：整数、简单分数、2 和 10 的幂、π 和 ln2 的倍数，以及左右各一个末位。随机数碰不到这些点，V8 对个别点有特例。不用 r()，前面的行不变
  const v = new Set([0, 1, -1, Math.E, Math.PI, Math.LN2, Math.LN10, Math.SQRT2, Math.SQRT1_2, 709.78, -745.1, 1e-300, 5e-324, 1e300]), b = new Float64Array(1), u = new BigInt64Array(b.buffer);
  for (let i = 1; i <= 240; i++) for (const d of [1, 2, 3, 4, 5, 8, 10, 16, 60, 100, 240, 1000]) { v.add(i / d); v.add(-i / d); }
  for (let e = -30; e <= 30; e++) { v.add(2 ** e); v.add(-(2 ** e)); v.add(10 ** e); }
  for (let i = -24; i <= 24; i++) { v.add(i * Math.PI / 12); v.add(i * Math.LN2 / 2); }
  const near = new Set(v); for (const x of v) if (x) for (const k of [-1n, 1n]) { b[0] = x; u[0] += k; near.add(b[0]); }
  F.forEach(([f, ...g], k) => { if (g.length === 1) for (const x of [...near, -0, NaN, Infinity, -Infinity]) { const y = Math[f](x); if (y === y || !Number.isFinite(x) || x === -2) rows.push(k, x, 0, 0, 0, y); } }); // 定义域外都是 NaN，只留 -2 一个
  const few = [...v].filter((x, i) => i < 14 || i % 97 === 0); for (const x of few) for (const y of few) rows.push(4, x, y, 0, 0, Math.atan2(x, y), 10, x, y, 0, 0, Math.hypot(x, y), 13, x, y, 0, 0, Math.pow(x, y));
  save(rows);
} else { // 每行：x z | h gx gz | type depth hardness | region | 坡度 下坡x 下坡z | 在半管里 | 碰撞体个数 和 逐个累乘的校验值
  const T = await (await import('./coredata.mjs')).loadWorld();
  const N = +n0 || 100000, rows = [], pt = (x, z) => {
    const o = { ...T.sample(x, z) }, s = T.surface(x, z), g = T.region(x, z), f = T.fall(x, z), R = 2 + ((Math.abs(x * 7 + z * 3) % 40)), c = Math.max(Math.abs(x), Math.abs(z)) < 3072 ? T.collidersNear(x, z, R) : []; let k = 0; for (const q of c) k = k * 0.75 + q.x + q.z * 2 + q.r * 3 + q.top * 5 + (q.h || 0) * 7 + (q.kind === 'tree' ? 1 : 2) + (q.log ? 11 : 0);
    rows.push(x, z, o.h, o.gx, o.gz, KINDS.indexOf(s.type), s.depth, s.hardness, T.regions.indexOf(g.id), T.slope(x, z), f.x, f.z, T.patch.inPipe(x, z) ? 1 : 0, R, c.length, k);
  };
  for (let i = 0; i < N; i++) pt((r() - 0.5) * 6144, (r() - 0.5) * 6144);
  for (const k of [...T.meta.kickers, T.meta.bigair, { ...T.meta.pipe.grid }].filter(Boolean)) for (let i = 0; i < 6000; i++) { const s = -40 + r() * 170, t = (r() - 0.5) * 50; pt(k.x + k.dx * s - k.dz * t, k.z + k.dz * s + k.dx * t); }
  for (let i = 0; i < 8000; i++) { const a = 2930 + r() * 400, b = (r() - 0.5) * 6600, sg = r() < 0.5 ? -1 : 1; r() < 0.5 ? pt(a * sg, b) : pt(b, a * sg); }
  save(rows);
}
