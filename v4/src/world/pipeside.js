/* 半管旁边的东西：沿口的薄雪檐、两侧平台外的围绳和旗、入口的牌子、照明灯、从绕山线过来的引路杆。位置全部来自 T.meta.pipe，没有半管就什么都不建。
   牌子只画图形，不写字、不放任何商标。 */
import * as THREE from 'three';
import { Bag, C, V, WOOD, WOODD, ORANGE, WHITE, BLUE, BLACK, RED, SNOW, DARK, propMat } from './kit.js';
import { lampPost } from './sites.js';
import { TRAIL } from './trail.data.js';
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }, noise = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash(i) * (1 - u) + hash(i + 1) * u; };
export function pipeside(T, group, mat) {
  const p = T.meta.pipe; if (!p) return []; const g = p.grid, L = p.len, yaw = p.yaw, H = (x, z) => T.height(x, z), at = (s, t) => { const x = g.x + g.dx * s - g.dz * t, z = g.z + g.dz * s + g.dx * t; return { x, z, y: H(x, z) }; }, out = [];
  const add = (bag, m = mat, far = 1500, cast = true) => { const o = new THREE.Mesh(bag.build(), m); o.castShadow = cast; o.receiveShadow = true; for (const l of [1, 2, 3]) o.layers.enable(l); o.userData.cut = far; group.add(o); out.push(o); return o; };
  const b = new Bag(), f = new Bag();
  /* 沿口薄檐：修整机推出来的一条碎雪边，向管里探出几厘米到十几厘米，厚薄不匀，断断续续 */
  for (const sd of [-1, 1]) {
    const N = Math.round((L + 2) / .25), P = [], I = [], K = 7; for (let j = 0; j <= N; j++) {
      const s = 5 + j * .25, n = noise(s * .13 + sd * 40) * .5 + noise(s * .5 + sd * 90) * .3 + noise(s * 1.3 + sd * 17) * .2, end = Math.min(1, j / 12, (N - j) / 40), e = end * (Math.max(0, n * 1.35 - .30) ** 1.5), ov = .015 + .075 * e, th = .012 + .045 * e, t0 = p.rim + .16, y0 = at(s, sd * t0).y; // 从平台上贴着长出来，探过沿口
      const Q = [[t0 + .10 + .08 * n, -.03], [t0, .004 + .006 * e], [p.rim + .06, .006 + .012 * e], [p.rim - ov * .6, .003 + .008 * e], [p.rim - ov, -th * .45], [p.rim - ov * .55, -th], [p.rim + .14, -th - .05]]; for (const [t, dy] of Q) { const q = at(s, sd * t); P.push(q.x, (t > p.rim + .2 ? q.y : y0) + dy, q.z); }
      if (j) for (let k = 0; k < K - 1; k++) { const a = (j - 1) * K + k, c = a + K; if (sd > 0) I.push(a, c, a + 1, a + 1, c, c + 1); else I.push(a, a + 1, c, a + 1, c + 1, c); }
    }
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setIndex(I); G.computeVertexNormals(); b.at(0, 0, 0).geo(G, SNOW, 7);
  }
  add(b, mat, 500);
  /* 围绳：平台外缘每 6 m 一根竹杆，两道绳子中间略垂；每隔一根挂一面小三角旗 */
  const r = new Bag(), t1 = p.rim + p.deck - .35, rope = C(0xc9702a); for (const sd of [-1, 1]) { let a = null; const n = Math.round((L - 2) / 6); for (let i = 0; i <= n; i++) {
    const s = 4 + i * 6, q = at(s, sd * t1), lean = (hash(i * 3 + sd) - .5) * .08; r.at(q.x, q.y, q.z, yaw, lean, lean * .7).cyl(.021, .017, 1.55, 0, .62, 0, C(0xb98a4a), 1, 7).cyl(.024, .024, .12, 0, 1.3, 0, ORANGE, 2, 7); T.addCollider({ kind: 'pole', x: q.x, z: q.z, r: .03, top: q.y + 1.4 });
    if (a) for (const h of [.62, 1.12]) { let o = null; for (let k = 0; k <= 5; k++) { const u = k / 5, v = V(a.x + (q.x - a.x) * u, a.y + (q.y - a.y) * u + h - .16 * Math.sin(u * Math.PI), a.z + (q.z - a.z) * u); if (o) r.at(0, 0, 0).tube(o, v, .009, rope, 2, 5); o = v; } }
    if (a && i % 2) { for (const u of [.25, .5, .75]) { const x = a.x + (q.x - a.x) * u, z = a.z + (q.z - a.z) * u, y = a.y + (q.y - a.y) * u + 1.12 - .16 * Math.sin(u * Math.PI); pennant(f, x, y, z, g.dx, g.dz, u === .5 ? WHITE : ORANGE); } }
    a = q; } }
  /* 高旗：入口两侧和管尾两侧，素色，不印东西 */
  for (const [s, c] of [[-4, BLUE], [L + 4, RED]]) for (const sd of [-1, 1]) { const q = at(s, sd * (p.rim + 2.2)); r.at(q.x, q.y, q.z, yaw).cyl(.032, .016, 4.2, 0, 1.95, 0, DARK, 0, 8).cyl(.09, .11, .3, 0, .1, 0, BLACK, 2, 10); T.addCollider({ kind: 'pole', x: q.x, z: q.z, r: .05, top: q.y + 3.6 }); feather(f, q.x, q.y + 1.0, q.z, g.dx, g.dz, c); }
  /* 牌子：半管截面图一块在起滑处、一块在绕山线拐出来的地方；单黑菱形在起滑处另一侧 */
  const [X0, Z0] = TRAIL[0], ax = X0 + 3, az = Z0 + 5, turn = -.75;
  for (const [sd, q, yaw] of [[-1, at(-27, -8.5), p.yaw], [1, at(-27, 8.5), p.yaw], [1, { x: ax - 2.4 * Math.cos(turn), z: az - 2.4 * Math.sin(turn), y: H(ax - 2.4 * Math.cos(turn), az - 2.4 * Math.sin(turn)) }, turn]]) { r.at(q.x, q.y, q.z, yaw); for (const x of [-.75, .75]) { r.cyl(.055, .05, 2.6, x, 1.05, 0, WOODD, 1, 9); } r.box(1.8, 1.05, .06, 0, 1.85, -.06, WOOD, 1).snow(1.9, .1, .2, 0, 2.4, -.03);
    if (sd > 0) { let o = null; for (let k = 0; k <= 18; k++) { const u = -1 + k / 9, y = 1.62 + .52 * Math.max(0, (Math.abs(u) - .28) / .72) ** 2.2, v = V(u * .62, y, .0); if (o) r.tube(o, v, .022, WHITE, 2, 6); o = v; } r.tube(V(-.80, 2.14, 0), V(-.62, 2.14, 0), .022, WHITE, 2, 6).tube(V(.62, 2.14, 0), V(.80, 2.14, 0), .022, WHITE, 2, 6); }
    else r.box(.52, .52, .02, 0, 1.86, -.02, WHITE, 2, 0, 0, Math.PI / 4).box(.44, .44, .03, 0, 1.86, -.015, BLACK, 2, 0, 0, Math.PI / 4);
    for (const x of [-.75, .75]) T.addCollider({ kind: 'post', x: q.x + Math.cos(yaw) * x, z: q.z + Math.sin(yaw) * x, r: .07, top: q.y + 2.3 }); }
  /* 灯：平台外，左右错开；比雪道边的高、亮，夜里照得到管底 */
  for (const [s, sd] of [[8, 1], [44, -1], [80, 1], [116, -1], [150, 1]]) { const q = at(s, sd * (t1 + .7)); lampPost(r, q.x, q.y, q.z, 75, 2.4); T.addCollider({ kind: 'post', x: q.x, z: q.z, r: .1, top: q.y + 4 }); }
  /* 起滑处到管口：两侧各几根矮杆，夹成一条道 */
  for (const s of [-20, -12]) for (const sd of [-1, 1]) { const q = at(s, sd * 7.5); r.at(q.x, q.y, q.z, yaw).cyl(.024, .019, 1.5, 0, .6, 0, BLUE, 2, 8).cyl(.026, .026, .14, 0, 1.24, 0, WHITE, 2, 8); T.addCollider({ kind: 'pole', x: q.x, z: q.z, r: .03, top: q.y + 1.3 }); }
  /* 引路杆，和绕山线边上指向半管的箭头牌 */
  TRAIL.forEach(([x, z], i) => { const y = H(x, z), n = TRAIL[Math.min(i + 1, TRAIL.length - 1)], m = TRAIL[i ? i - 1 : 0], a = Math.atan2(n[0] - m[0], -(n[1] - m[1])); r.at(x, y, z, a).cyl(.024, .019, 1.9, 0, .8, 0, BLUE, 2, 8).cyl(.026, .026, .14, 0, 1.62, 0, WHITE, 2, 8); T.addCollider({ kind: 'pole', x, z, r: .03, top: y + 1.7 }); });
  { const [x, z] = TRAIL[0], X = x + 3, Z = z + 5, y = H(X, Z); r.at(X, y, Z, -.75).cyl(.05, .045, 2.7, 0, 1.1, 0, WOODD, 1, 9).box(1.35, .42, .05, -.1, 2.1, -.06, WOOD, 1).box(.7, .07, .03, -.02, 2.1, -.02, WHITE, 2).box(.3, .07, .03, -.33, 2.19, -.02, WHITE, 2, 0, 0, .7).box(.3, .07, .03, -.33, 2.01, -.02, WHITE, 2, 0, 0, -.7).snow(1.4, .08, .16, -.1, 2.32, -.04); T.addCollider({ kind: 'post', x: X, z: Z, r: .07, top: y + 2.3 }); }
  add(r); add(f, propMat('flag', { side: THREE.DoubleSide }, 'float fw = sin(fract(aK) * 78.5) ; transformed += normal * sin(uTime * 9. + position.x * 3. + position.y * 5.) * .035 * clamp(length(uWind) * .22, .15, 1.4) * step(.001, fract(aK));'), 700);
  return out;
}
const tri = (f, Q, n, c, k) => { for (const q of Q) { f.p.push(...q); f.n.push(...n); f.c.push(...c); f.k.push(k); } };
function pennant(f, x, y, z, dx, dz, c) { const w = .11, h = .26; tri(f, [[x - dx * w, y, z - dz * w], [x + dx * w, y, z + dz * w], [x, y - h, z]], [-dz, 0, dx], c, 2.02); }
/* 高旗的布：一条窄长的弧边旗面，靠杆一侧不动 */
function feather(f, x, y, z, dx, dz, c) { const N = 10, W = (v) => .62 * Math.sqrt(Math.max(0, 1 - Math.max(0, (v - .62) / .38) ** 2)) * (.82 + .18 * v), n = [-dz, 0, dx], P = (v, u) => [x + dx * W(v) * u, y + 2.9 * v, z + dz * W(v) * u]; for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) { const a = i / N, b = (i + 1) / N, u = k / 3, w = (k + 1) / 3, m = 2 + .04 * Math.sin((u + w) / 2 * Math.PI) + .001, col = i === 2 || i === 3 ? WHITE : c; tri(f, [P(a, u), P(a, w), P(b, w), P(a, u), P(b, w), P(b, u)], n, col, m); } }
