/* 超大跳台旁边的东西：起滑处的牌子和两排杆、台口两侧的蓝线、平台末端的橙旗、从半管起滑处过来的引路杆、绕山线岔口的指路牌。
   牌子只画图形，不写字。位置来自 bigair.js，没有跳台就什么都不建。 */
import * as THREE from 'three';
import { Bag, C, V, WOOD, WOODD, ORANGE, WHITE, BLUE, BLACK } from './kit.js';
import { BIG, BIG_DIR, bigAt, bigY } from './bigair.js';
import { TRAIL, BIG_TRAIL } from './trail.data.js';
export function bigside(T, group, mat) {
  if (!T.meta.bigair) return []; const yaw = BIG.heading, H = (x, z) => T.height(x, z), at = (s, t) => { const [x, z] = bigAt(s, t); return { x, z, y: H(x, z) }; }, r = new Bag();
  const pole = (q, h, col, top, a = yaw, hit = false) => /* 助滑道和落坡两边的杆不碰撞：不然物理会提前绕着减速 */ { r.at(q.x, q.y, q.z, a).cyl(.024, .019, h, 0, h / 2 - .15, 0, col, 2, 8).cyl(.027, .027, .14, 0, h - .3, 0, top, 2, 8); if (hit) T.addCollider({ kind: 'pole', x: q.x, z: q.z, r: .03, top: q.y + h - .2 }); };
  /* 牌子：雪面线、台口、平台、落坡连成一条侧影，上面一段弧是飞的路线 */
  const board = (q, a) => { r.at(q.x, q.y, q.z, a); for (const x of [-.75, .75]) { r.cyl(.055, .05, 2.6, x, 1.05, 0, WOODD, 1, 9); T.addCollider({ kind: 'post', x: q.x + Math.cos(a) * x, z: q.z + Math.sin(a) * x, r: .07, top: q.y + 2.3 }); } r.box(1.8, 1.05, .06, 0, 1.85, -.06, WOOD, 1).snow(1.9, .1, .2, 0, 2.4, -.03);
    let o = null; for (let s = -50; s <= 85; s += 4.5) { const v = V(-.78 + (s + 50) / 135 * 1.56, 2.22 + (bigY(s) - bigY(-50)) * .0125, 0); if (o) r.tube(o, v, .022, WHITE, 2, 6); o = v; }
    for (let i = 0; i < 6; i++) { const s = 4 + i * 5.6, y = bigY(0) + s * .2 - s * s * .0142; r.box(.045, .025, .02, -.78 + (s + 50) / 135 * 1.56, 2.22 + (y + 3 - bigY(-50)) * .0125, 0, C(0xe07a2c), 2); } };
  board(at(BIG.start - 6, -6.5), yaw); { const [X, Z] = TRAIL[0], a = -.75, x = X + 3 + 2.6 * Math.cos(a), z = Z + 5 + 2.6 * Math.sin(a); board({ x, z, y: H(x, z) }, a); }
  { const [x, z] = BIG_TRAIL[0], X = x + 1.5, Z = z - 2.5, y = H(X, Z); r.at(X, y, Z, -1.1).cyl(.05, .045, 2.7, 0, 1.1, 0, WOODD, 1, 9).box(1.35, .42, .05, -.1, 2.1, -.06, WOOD, 1).box(.7, .07, .03, -.02, 2.1, -.02, WHITE, 2).box(.3, .07, .03, -.33, 2.19, -.02, WHITE, 2, 0, 0, .7).box(.3, .07, .03, -.33, 2.01, -.02, WHITE, 2, 0, 0, -.7); T.addCollider({ kind: 'post', x: X, z: Z, r: .07, top: y + 2.3 }); }
  BIG_TRAIL.forEach(([x, z], i) => { const n = BIG_TRAIL[Math.min(i + 1, BIG_TRAIL.length - 1)], m = BIG_TRAIL[Math.max(0, i - 1)]; pole({ x, z, y: H(x, z) }, 1.9, ORANGE, BLACK, Math.atan2(n[0] - m[0], -(n[1] - m[1])), true); });
  for (const sd of [-1, 1]) { for (const s of [BIG.start - 2, BIG.start + 8, BIG.start + 18]) pole(at(s, sd * 6.4), 1.5, BLUE, WHITE); for (let i = 0; i < 6; i++) pole(at(-.6 - i * 3, sd * 5.9), 1.3, BLUE, WHITE, yaw); pole(at(BIG.table, sd * 8.2), 1.6, ORANGE, BLACK); r.box(.42, .26, .02, .21, 1.25, 0, ORANGE, 2); for (const s of [32, 42, 52]) pole(at(s, sd * 11), 1.4, ORANGE, WHITE); }
  /* 台口染一道蓝线，和真的跳台一样，起跳前一眼看得到边 */
  for (const t of [-4.4, -3.3, -2.2, -1.1, 0, 1.1, 2.2, 3.3, 4.4]) { const q = at(-.35, t); r.at(q.x, q.y, q.z, yaw, Math.atan(T.height(...bigAt(0, t)) - T.height(...bigAt(-.7, t))) / .7).box(1.12, .012, .16, 0, .004, 0, C(0x2a62b8), 3); }
  const o = new THREE.Mesh(r.build(), mat); o.castShadow = o.receiveShadow = true; for (const l of [1, 2, 3]) o.layers.enable(l); o.userData.cut = 900; group.add(o); return [o];
}
