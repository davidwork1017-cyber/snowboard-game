/* 没有房子的那些地点：石堆、测杆、观景台、画框、草料棚、犬牙石……以及除「绕山线」以外各个旗门活动的旗门、起点和终点。
   坐标读 src/game/content.js，和地图上的点一致。都是走近了才建（sites.js 的 pending）。
   每条：{ x, z, yaw, f(bag) 建模, col: [[右, 后, 半径, 高], …] 碰撞体, lamp: 灯高, steam } */
import * as THREE from 'three';
import { Bag, C, V, STEEL, DARK, WOOD, WOODD, OLDW, RED, BLUE, ORANGE, WHITE, BLACK, YEL, RUST, STONE, WARM } from './kit.js';
import { hash } from './scatter.js';
import { POIS, buildContent } from '../game/content.js';
const PI = Math.PI, ROCK = C(0x5d5852);
/* 一块不规则的石头 */
function stone(b, x, y, z, sx, sy, sz, s, col = STONE, seg = 1) { const g = new THREE.IcosahedronGeometry(1, seg), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i), k = .78 + .44 * hash(Math.round(X * 9) + s * 31, Math.round(Y * 9), Math.round(Z * 9) + 5); p.setXYZ(i, X * k * sx, Y * k * sy, Z * k * sz); } g.computeVertexNormals(); b.geo(g, col, 3, new THREE.Matrix4().makeRotationY(hash(s, 3, 1) * 6).setPosition(x, y, z)); }
/* 石堆：一层层收上去 */
function cairn(b, H = 1.8, R = 1.1, x0 = 0, z0 = 0) { const L = Math.round(H / .26); for (let j = 0; j < L; j++) { const u = j / L, r = R * (1 - u * .82), n = Math.max(2, Math.round(r * 7)); for (let i = 0; i < n; i++) { const a = (i + hash(i, j, 4) * .5) / n * 6.283, h = hash(i, j, 7); stone(b, x0 + Math.cos(a) * r * .72, .1 + j * .25, z0 + Math.sin(a) * r * .72, .24 + .16 * h, .16 + .06 * h, .24 + .12 * h, i + j * 17); } } stone(b, x0, H + .1, z0, .2, .3, .18, 99); b.snow(R * 2.4, .4, R * 2.4, x0, -.12, z0); }
/* 主峰：石堆、测量铁杆、褪色的三角布条 */
function summit(b) { cairn(b, 2.3, 1.5); b.cyl(.06, .04, 6.4, 0, 3.6, 0, RUST, 9, 10); for (const a of [.3, 2.4, 4.5]) b.tube(V(0, 5.4, 0), V(Math.cos(a) * 4.6, .1, Math.sin(a) * 4.6), .009, STEEL, 0, 4); b.box(.9, .9, .03, 0, 6.2, 0, ORANGE, 2, 0, 0, PI / 4).box(.03, .9, .9, 0, 6.2, 0, WHITE, 2, PI / 4); for (let i = 0; i < 12; i++) { const u = (i + .6) / 13; b.box(.03, .34, .24, Math.cos(.3) * 4.6 * u, 5.4 - 5.3 * u - .18, Math.sin(.3) * 4.6 * u, [C(0x9a4a3a), C(0xb89a58), C(0x4f7486), C(0x73804f)][i % 4], 2, 0, -.3); } b.box(1.0, .1, .7, 1.9, .55, .6, STONE, 3, .25).box(.8, .7, .5, 1.9, .2, .7, STONE, 8); }
/* 刀脊：石堆，中间插一根旧木杆，挂半截绳子 */
function ridgeRope(b) { cairn(b, 1.5, .9); b.cyl(.05, .035, 4.2, .1, 2.2, 0, OLDW, 1, 8, .06).box(.6, .34, .03, .42, 3.9, .1, ORANGE, 2); for (let i = 0; i < 6; i++) b.cyl(.09, .09, .05, .1, 1.95 + i * .055, 0, YEL, 2, 10); }
/* 鹰台：木平台、栏杆、枯枝巢 */
function eyrie(b) { for (const x of [-2.4, 2.4]) for (const z of [-1.8, 1.8]) b.cyl(.12, .12, 4, x, -.8, z, OLDW, 1, 8); for (let i = 0; i < 22; i++) b.box(.21, .06, 4.2, -2.5 + i * .238, 1.0, 0, OLDW, 1); for (const [x, z, w, d] of [[0, -2.05, 5.2, .09], [-2.55, 0, .09, 4.2], [2.55, 0, .09, 4.2]]) for (const y of [1.55, 2.05]) b.box(w, .09, d, x, y, z, OLDW, 1); for (const x of [-2.5, 0, 2.5]) b.box(.12, 1.2, .12, x, 1.55, -2.05, OLDW, 1); for (const z of [0, 2]) for (const x of [-2.5, 2.5]) b.box(.12, 1.2, .12, x, 1.55, z, OLDW, 1); for (let i = 0; i < 4; i++) b.box(1.3, .08, .34, 0, .82 - i * .24, 2.35 + i * .33, OLDW, 1); b.snow(4.8, .2, 1.7, 0, 1.03, -1.0);
  stone(b, 5.2, .9, -1, 1.7, 1.9, 1.5, 12, ROCK, 2); for (let i = 0; i < 46; i++) { const a = hash(i, 1, 2) * 6.28, r = .55 + .22 * hash(i, 2, 2); b.cyl(.018, .012, 1.0, 5.2 + Math.cos(a) * r, 2.62 + .22 * hash(i, 3, 2), -1 + Math.sin(a) * r, WOODD, 1, 5, PI / 2 + .3 * (hash(i, 4, 2) - .5), a + 1.3); } }
/* 碗底：旧木橇半埋着，旁边一圈石头火塘 */
function sled(b) { for (const s of [-.42, .42]) { b.box(.07, .16, 2.6, s, .34, 0, OLDW, 1, -.12); let p = V(s, .5, -1.3); for (let i = 1; i <= 6; i++) { const a = i / 6 * 1.9, q = V(s, .5 + .42 * (1 - Math.cos(a)), -1.3 - .42 * Math.sin(a)); b.tube(p, q, .04, OLDW, 1, 7); p = q; } } for (let i = 0; i < 7; i++) b.box(1.05, .05, .24, 0, .56 - .035 * i, -1.05 + i * .36, WOOD, 1); b.box(.7, .5, .9, 0, .8, .1, C(0x6a5a3c), 2).cyl(.012, .012, 1.0, 0, 1.0, .1, YEL, 2, 6, 0, PI / 2).snow(1.0, .22, 1.2, 0, 1.0, .1).snow(2.4, .7, 1.8, 0, -.1, 1.2);
  for (let i = 0; i < 10; i++) { const a = i * .628; stone(b, 3 + Math.cos(a) * .8, .1, Math.sin(a) * .8, .26, .2, .22, i + 60); } for (let i = 0; i < 4; i++) b.cyl(.06, .05, .9, 3, .2, 0, DARK, 1, 7, 1.2, i * .8); b.cyl(.035, .025, 3.4, -2, 1.5, .6, OLDW, 1, 8).box(.5, .3, .03, -1.72, 2.95, .6, ORANGE, 2); }
/* 白海：测冰的三脚架和一串标杆 */
function iceRig(b) { const H = 4.4; for (const a of [0, 2.094, 4.189]) b.tube(V(Math.cos(a) * 1.7, -.3, Math.sin(a) * 1.7), V(0, H, 0), .05, STEEL, 0, 8); b.cyl(.16, .16, .24, 0, H - .1, 0, DARK, 0, 14, PI / 2).tube(V(0, H - .2, 0), V(0, -.3, 0), .012, STEEL, 0, 5).cyl(.06, .06, 1.5, 0, 1.0, 0, YEL, 2, 10).box(1.2, .6, .7, 2.6, .2, .4, ORANGE, 2).snow(1.3, .2, .8, 2.6, .48, .4).box(.6, .5, .5, -2.3, .15, -.5, C(0x3b5866), 0); for (let i = 0; i < 6; i++) b.cyl(.02, .016, 2.2, -5 + i * 2, .8, -3.4 + .5 * Math.sin(i * 2), OLDW, 1, 6).box(.3, .2, .02, -4.85 + i * 2, 1.75, -3.4 + .5 * Math.sin(i * 2), i % 2 ? RED : BLACK, 2); }
/* 蓝墙：攀冰的人留下的绳包、冰镐和标记杆 */
function iceCamp(b) { b.geo(new THREE.CylinderGeometry(1.05, 1.05, 2.6, 14, 1, false, 0, PI).rotateZ(PI / 2).rotateX(-PI / 2), C(0xc2552a), 2, new THREE.Matrix4().setPosition(0, .02, 0)); b.snow(2.4, .3, 1.0, 0, .98, 0).snow(3.2, .5, .8, 0, -.1, 1.2).snow(3.2, .5, .8, 0, -.1, -1.2); for (const s of [-1, 1]) b.tube(V(s * 1.3, 1.0, 0), V(s * 2.6, 0, 0), .008, YEL, 2, 4); b.box(.7, .5, .5, 2.2, .2, 1.3, DARK, 2); for (const x of [2.7, 2.9]) b.cyl(.016, .016, .7, x, .45, 1.2, STEEL, 0, 6, .2).box(.03, .05, .34, x, .8, 1.13, STEEL, 0); b.cyl(.03, .025, 3.2, -2.4, 1.4, .8, OLDW, 1, 7).box(.44, .28, .03, -2.16, 2.8, .8, RED, 2); }
/* 一线天：钉在壁脚的木牌、铁梯和一盏旧灯 */
function ladder(b) { for (const s of [-.24, .24]) b.box(.05, 6.4, .05, s, 2.9, 0, RUST, 9, .1); for (let i = 0; i < 20; i++) b.box(.46, .035, .035, 0, .15 + i * .31, -.28 + i * .031, RUST, 9); b.cyl(.07, .06, 3.4, 1.8, 1.5, .2, OLDW, 1, 9).box(.7, .06, .06, 1.5, 3.05, .2, OLDW, 1).cyl(.09, .13, .28, 1.2, 2.78, .2, WARM, 5, 10).cyl(.02, .15, .1, 1.2, 2.97, .2, DARK, 0, 10).box(1.1, .5, .06, 1.8, 1.9, .12, WOOD, 1); }
/* 镜台：朝着湖的一只大木画框，前面一条长凳 */
function frame(b) { for (const s of [-1, 1]) b.box(.24, 4.0, .24, s * 2.3, 1.5, -2.2, WOOD, 1).tube(V(s * 2.3, 2.2, -2.2), V(s * 2.3, 0, -.9), .06, WOODD, 1, 7); for (const y of [.75, 3.4]) b.box(4.9, .24, .24, 0, y, -2.2, WOOD, 1); b.snow(5.0, .2, .34, 0, 3.5, -2.2); b.box(2.2, .1, .44, 0, .52, .6, OLDW, 1).box(2.2, .34, .07, 0, .95, .84, OLDW, 1, .15); for (const s of [-.85, .85]) b.box(.12, .7, .4, s, .2, .6, OLDW, 1); b.snow(2.1, .14, .4, 0, .56, .6); }
/* 草甸：架空的草料棚和一道旧篱笆 */
function barn(b) { const w = 6, d = 4.6; for (const x of [-w / 2, 0, w / 2]) for (const z of [-d / 2, d / 2]) b.box(.22, 4.2, .22, x, 1.2, z, OLDW, 1); b.box(w + .3, .16, d + .3, 0, .85, 0, OLDW, 1); for (let i = 0; i < 9; i++) { const y = 1.12 + i * .25; for (const s of [-1, 1]) b.box(w, .17, .05, 0, y, s * d / 2, OLDW, 1).box(.05, .17, d, s * w / 2, y, 0, OLDW, 1); } b.box(w - .5, 1.7, d - .5, 0, 1.8, 0, C(0x9c8449), 2); for (const s of [-1, 1]) { b.box(w + 1.2, .1, 3.3, 0, 4.15, s * 1.35, WOODD, 1, s * .58).snow(w + 1.3, .5, 3.35, 0, 4.22, s * 1.35, s * .58); } for (let i = 0; i < 9; i++) b.box(.13, 1.3, .13, -9 + i * 2.2, .35, -6, OLDW, 1).box(2.3, .1, .06, -7.9 + i * 2.2, .75, -6, OLDW, 1, 0, 0, (hash(i, 2, 6) - .5) * .12); b.snow(w + 2, .8, 1.8, 0, -.1, d / 2 + .9); }
/* 犬牙石：一根斜着的尖石，背风面挂雪 */
function tooth(b) {
  /* 几片竖着劈开的岩板挤在一起，中间最高；每片都是不规则的棱柱，顶上斜切 */
  const slab = (x, z, r, H, lx, lz, s) => { const n = 6 + Math.floor(hash(s, 1, 8) * 2), T_ = []; const pt = (k, u) => { const a = (k + .35 * hash(s, k, 2)) / n * 6.283, q = r * (.72 + .5 * hash(s, k, 3)) * (1 - .62 * u ** 1.3) * (1 + .55 * (hash(s * 3 + k, Math.round(u * 5), 6) - .5)); return V(x + Math.cos(a) * q * 1.15 + lx * u, -1.6 + (H + 1.6) * u * (.86 + .22 * hash(s, k, 4)), z + Math.sin(a) * q * .72 + lz * u); }; const L = [0, .19, .36, .58, .80, 1];
    for (let j = 0; j < 5; j++) for (let k = 0; k < n; k++) { const A = pt(k, L[j]), B = pt((k + 1) % n, L[j]), C1 = pt((k + 1) % n, L[j + 1]), D = pt(k, L[j + 1]); T_.push(A, D, B, B, D, C1); } const top = V(x + lx * 1.06, H * 1.02, z + lz * 1.06); for (let k = 0; k < n; k++) T_.push(pt(k, 1), top, pt((k + 1) % n, 1)); const g = new THREE.BufferGeometry().setFromPoints(T_); g.computeVertexNormals(); b.geo(g, ROCK, 3); };
  slab(0, 0, 3.3, 12.4, 1.5, .4, 1); slab(-2.4, .7, 2.3, 8.1, -.2, .5, 2); slab(2.5, -.5, 2.2, 6.6, 1.3, -.2, 3); slab(.4, 1.9, 2.2, 5.0, .5, 1.0, 4); slab(-.6, -1.9, 1.9, 4.2, -.2, -.8, 5);
  for (let i = 0; i < 7; i++) { const a = i * .9 + .3, r = 4 + 1.6 * hash(i, 1, 5); stone(b, Math.cos(a) * r, .2, Math.sin(a) * r, .9, .8, .8, i + 30, ROCK); } b.snow(7, 1.3, 5, -1, -.25, 2.6); }
const P = {
  summit: [3, 2, summit, [[0, 0, 1.4, 3], [1.9, .6, .6, 1]]], 'east-ridge': [0, 3, ridgeRope, [[0, 0, .9, 1.6]]], eyrie: [4, 3, eyrie, [[-1.2, 0, 1.8, 2.2], [1.2, 0, 1.8, 2.2], [5.2, -1, 1.5, 2.6]]],
  'bowl-floor': [5, 3, sled, [[0, 0, .9, 1.2]]], 'white-sea': [5, 4, iceRig, [[0, 0, .5, 4], [2.6, .4, .7, .8]]], 'blue-wall': [6, 4, iceCamp, [[-.7, 0, 1.1, 1.1], [.7, 0, 1.1, 1.1]]],
  narrows: [4, 2, ladder, [[0, 0, .4, 5], [1.8, .2, .12, 3]]], 'lake-view': [0, 6, frame, [[-2.3, -2.2, .2, 3.6], [2.3, -2.2, .2, 3.6], [0, .6, .9, .8]]], meadow: [14, 8, barn, [[-1.5, 0, 2.4, 4], [1.5, 0, 2.4, 4]]], tooth: [-9, -7, tooth, [[0, 0, 3.2, 6], [1, .3, 2, 11]]],
};
export function landmarks(T) {
  const out = []; for (const [id, [dx, dz, f, col]] of Object.entries(P)) { const b = T.pois.find((q) => q.id === id), p = POIS.find((q) => q.id === id), x = b ? b.x : p && p.x, z = b ? b.z : p && p.z; if (x === undefined) continue; const g = T.fall(x, z); let yaw = Math.atan2(g.x, -g.z); if (id === 'lake-view') yaw = Math.atan2(1310 - x, -(-1290 - z)); out.push({ id, x: x + dx, z: z + dz, yaw, f, col, lamp: id === 'narrows' ? 2.6 : 0, far: 1600 }); } return out;
}
/* 旗门：每门两组双杆加旗布。旗布和绕山线用同一种会飘的材质 */
export function gateBags(T, gates) {
  const H = (x, z) => T.height(x, z), bag = new Bag(), fb = new Bag();
  for (const g of gates) { const col = g.color === 'red' ? RED : BLUE, nx = -g.tz, nz = g.tx; for (const s of [-1, 1]) { const px = g.x + nx * g.half * s, pz = g.z + nz * g.half * s, x1 = px + nx * .9 * s, z1 = pz + nz * .9 * s; for (const [x, z] of [[px, pz], [x1, z1]]) { const y = H(x, z); bag.at(x, y, z).cyl(.018, .018, 2.3, 0, 1.1, 0, col, 2, 8).cyl(.024, .024, .12, 0, .05, 0, BLACK, 2, 8).cyl(.019, .019, .18, 0, 1.9, 0, WHITE, 2, 8); T.addCollider({ kind: 'pole', x, z, r: .03, top: y + 2.2 }); }
    const f = [px, H(px, pz), pz, x1, H(x1, z1), z1], n = 6, l = Math.hypot(f[3] - f[0], f[5] - f[2]), nn = [(f[5] - f[2]) / l, 0, -(f[3] - f[0]) / l], q = (u, v) => [f[0] + (f[3] - f[0]) * u, f[1] + (f[4] - f[1]) * u + .95 + .75 * v, f[2] + (f[5] - f[2]) * u]; for (let a = 0; a < n; a++) for (let b = 0; b < 3; b++) { const A = q(a / n, b / 3), B = q((a + 1) / n, b / 3), D = q(a / n, (b + 1) / 3), E = q((a + 1) / n, (b + 1) / 3); for (const Q of [A, B, E, A, E, D]) { fb.p.push(...Q); fb.n.push(...nn); fb.c.push(...(b === 1 ? WHITE : col)); fb.k.push(2 + .04 * Math.sin(Math.hypot(Q[0] - f[0], Q[2] - f[2]) / l * PI)); } } } }
  return [bag, fb];
}
/* 起点：两根立柱一条横幅；终点：同样的横幅，黑白格，宽一些 */
function banner(b, w, fin) { for (const s of [-1, 1]) b.cyl(.07, .06, 4.6, s * w, 1.9, 0, fin ? DARK : WOOD, fin ? 0 : 1, 9).box(.7, 1.1, .7, s * w, .4, 0, fin ? RED : ORANGE, 2); b.box(w * 2, .8, .05, 0, 3.7, 0, fin ? WHITE : C(0x8c2018), 2); if (fin) for (let k = 0, n = Math.floor(w * 4); k < n; k++) for (const j of [0, 1]) if ((k + j) % 2) b.box(.5, .4, .07, -w + .25 + k * .5, 3.9 - j * .4, 0, BLACK, 2); }
/* 除了 resort.js 已经立好的那条，每个旗门活动分批：{x, z, gates} 一批 8 门 */
export function courses(T) {
  const out = []; let A = []; try { A = buildContent(T).activities; } catch { return out; }
  for (const a of A) { if (a.kind !== 'gates' || a.id === 'gates-blue') continue; for (let i = 0; i < a.checkpoints.length; i += 5) { const g = a.checkpoints.slice(i, i + 5), m = g[g.length >> 1]; out.push({ id: a.id, x: m.x, z: m.z, gates: g }); }
    const g0 = a.checkpoints[0], g1 = a.checkpoints[a.checkpoints.length - 1]; for (const [p, q, w, fin] of [[a.start, g0, 3, false], [a.finish, null, 7, true]]) { if (!p) continue; const yaw = q ? Math.atan2(q.x - p.x, -(q.z - p.z)) : Math.atan2(p.x - g1.x, -(p.z - g1.z)); out.push({ id: a.id, x: p.x, z: p.z, yaw, f: (b) => banner(b, w, fin), col: [[-w, 0, .4, 4.2], [w, 0, .4, 4.2]], far: 1200 }); } }
  return out;
}
