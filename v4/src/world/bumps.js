/* 天然起跳点：六处风吹雪包和雪檐，地形块解压后直接叠进 2 m 主网格，物理、画面、地图用的是同一份高度。
   截面沿朝向 s：−len…0 越来越陡地抬到 h，0…back 落回原坡面。正中 5 m 严格照这个截面（起跳手感由它定）；
   往两边走台口线向后弯、高低起伏、一侧拖得长一侧收得快，像风堆出来的，不像铲出来的跳台。
   位置来自全图试滑：沿常走的线路经过、落地区干净、周围没有树石。x、z 是台口中点，heading 0 朝 −z。 */
export const BUMPS = [ // nj01、nj02 多半正对太阳，背风面收得陡，好让台口有一道影子
  { id: 'nj01', x: 1658.8, z: 2362.5, heading: 2.63, h: 1.25, len: 9, back: 3.6, width: 9, side: 5, bend: 2.6, skew: .35, seed: 1 },
  { id: 'nj02', x: 1754.9, z: 2613.7, heading: 2.76, h: 1.5, len: 11.5, back: 3.6, width: 9, side: 5, bend: 3, skew: -.4, seed: 2 },
  { id: 'nj06', x: 228.2, z: 1026.8, heading: -0.52, h: 1.75, len: 9, back: 5, width: 11, side: 6, bend: -.9, skew: .2, seed: 3 }, // 雪檐：台口线更长、更直，两头略往前探
  { id: 'nj07', x: 387.4, z: 1183.6, heading: -0.98, h: 1, len: 9, back: 5, width: 9, side: 5, bend: 2.4, skew: -.3, seed: 4 },
  { id: 'nj08', x: -179.2, z: 90.1, heading: -0.14, h: 1.25, len: 9, back: 5, width: 9, side: 5, bend: 2.2, skew: .45, seed: 5 },
  { id: 'nj09', x: -140.4, z: 355.5, heading: -0.61, h: 1, len: 11.5, back: 5, width: 9, side: 5, bend: 2.8, skew: -.25, seed: 6 },
];
const sm = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
/* 起跳前一直加陡，台口处最陡，过了台口快速落回 */
const rise = (h, len, back, s) => (s <= -len || s >= back ? 0 : s <= 0 ? h * (1 + s / len) ** 1.7 : h * (1 - sm(s / back)));
export function bumpAt(j, x, z) {
  const dx = Math.sin(j.heading), dz = -Math.cos(j.heading), X = x - j.x, Z = z - j.z, s = X * dx + Z * dz, t = -X * dz + Z * dx, a = Math.abs(t), out = sm((a - 2.5) / 5), side = j.side * (1 + j.skew * Math.sign(t)) + 1.5;
  const k = 1 - sm((a - j.width / 2) / side); if (k <= 0) return 0;
  const n = Math.sin(t * .62 + j.seed * 2.1) * .6 + Math.sin(t * 1.17 + j.seed * 4.7) * .4, e = Math.max(0, a - 2.5) / 6;
  return rise(j.h * (1 + n * .16 * out), j.len * (1 + .35 * out * (n * .5 + .5)), j.back * (1 + .3 * out), s + j.bend * e * e + n * .5 * out) * k;
}
/* 台口两头露出来的碎石和枯枝：离能滑的地方 1.5 m 以外，只有外观，没有碰撞。远处看，两簇深色中间就是台口。
   冰川上长不了灌木，只放石头；雪面又正对太阳、没什么明暗，所以石头大一些。返回 {kind: 'stone' | 'twig', x, z, k 大小, rot, v} */
const rnd = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
export const MARKS = BUMPS.flatMap((j) => { const dx = Math.sin(j.heading), dz = -Math.cos(j.heading), ice = j.id === 'nj01' || j.id === 'nj02', o = []; for (const sd of [-1, 1]) for (let i = 0; i < 5; i++) {
  const R = (k) => rnd(j.seed * 17 + i + (sd > 0 ? 40 : 0), k), t = sd * (j.width / 2 + 1.7 + i * .42 + R(1) * .5), e = Math.max(0, Math.abs(t) - 2.5) / 6, s = -j.bend * e * e - .9 + R(2) * 1.5; // 顺着台口线摆
  o.push({ kind: ice || i % 2 ? 'stone' : 'twig', x: j.x + dx * s - dz * t, z: j.z + dz * s + dx * t, k: ice || i % 2 ? (.3 + .34 * R(3) * (i < 3 ? 1 : .6)) * (ice ? (i < 2 ? 2 : 1.4) : 1) : .55 + .45 * R(3), rot: R(4) * 6.28, v: Math.floor(R(5) * 8) }); } return o; });
/* 叠进主网格的一块：H 是 N×N 的样本，样本 i 在 -half + (i+0.5)·cell */
export function addBumps(H, N, cell, half, x0, z0, x1, z1, list = BUMPS) {
  for (const j of list) {
    const r = Math.max(j.len * 1.35, 9) + j.width / 2 + j.side * 1.5 + 6; if (j.x + r < x0 || j.x - r > x1 || j.z + r < z0 || j.z - r > z1) continue;
    const a = (v, lo, hi) => Math.max(Math.round((lo + half) / cell), Math.min(Math.round((hi + half) / cell), Math.floor((v + half) / cell)));
    for (let k = a(j.z - r, z0, z1); k < a(j.z + r, z0, z1); k++) for (let i = a(j.x - r, x0, x1); i < a(j.x + r, x0, x1); i++) { const d = bumpAt(j, (i + .5) * cell - half, (k + .5) * cell - half); if (d) H[k * N + i] += d; }
  }
}
