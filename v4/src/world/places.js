/* 地点、缆车、活动：纯数据。朝向 yaw：0 = 朝 -z，正 = 向右（+x）转。 */
import { ridePoints } from './lifts.js';
export function buildWorldData(T) {
  const M = T.meta, P = [], add = (id, kind, name, x, z, look) => { const f = T.fall(x, z), dx = look ? look[0] - x : f.x, dz = look ? look[1] - z : f.z; P.push({ id, kind, name, x, z, yaw: Math.atan2(dx, -dz) }); };
  add('summit', 'peak', '主峰', 1543, 1172, [1958, 777]);
  add('col', 'view', '北肩雪原', 1696, 987);
  add('bowl', 'start', '粉雪大碗', 359, 1313);
  add('fields', 'start', '南坡粉雪原', -1504, 1500);
  add('glacier', 'start', '冰川上缘', 2700, 1836);
  add('forest', 'start', '老林上口', 225, -972);
  add('canyon', 'start', '峡谷入口', M.canyon[M.canyon.length - 6][0], M.canyon[M.canyon.length - 6][1], M.canyon[M.canyon.length - 12]);
  add('cliffs', 'start', '断崖顶', -1844, 496, [-1851, 526]);
  add('resort', 'lift', '雪场顶站', -2067, 245, M.pistes[0].line[8]);
  add('base', 'village', '山脚站', M.lift.base[0] + 8, M.lift.base[1] + 6, [-1700, -200]);
  add('lake', 'view', '冰湖', 1276, -1295, [1000, -1335]);
  add('meadow', 'view', '北谷草甸', 1600, -2560, [600, -2900]);
  /* 旗门：沿「绕山线」左右摆 */
  const L = M.pistes[1].line, gates = []; let d = 0, next = 70, i = 0;
  for (let k = 1; k < L.length; k++) { const a = L[k - 1], b = L[k], s = Math.hypot(b[0] - a[0], b[1] - a[1]); d += s; if (d > next && next < M.pistes[1].length - 50) { const tx = (b[0] - a[0]) / s, tz = (b[1] - a[1]) / s, o = (i % 2 ? 1 : -1) * (2.6 + 2.2 * ((i * 7) % 5) / 4); gates.push({ i, x: b[0] - tz * o, z: b[1] + tx * o, tx, tz, half: 4.4, color: i % 2 ? 'blue' : 'red' }); i++; next += 46; } }
  const lifts = M.lifts.map((l) => { const A = l.towers[0], B = l.towers[l.towers.length - 1]; return { id: l.id, name: l.name, base: { x: A[0], y: A[2], z: A[1] }, top: { x: B[0], y: B[2], z: B[1] }, speed: l.speed, points: ridePoints(l), towers: l.towers }; });
  return { pois: P, lifts, activities: [{ id: 'gates-blue', kind: 'gates', name: '绕山线旗门', start: { x: L[4][0], z: L[4][1] }, finish: { x: L[L.length - 5][0], z: L[L.length - 5][1] }, checkpoints: gates }, { id: 'bigair-park', kind: 'bigair', name: '公园道桌台', start: { x: M.pistes[2].line[2][0], z: M.pistes[2].line[2][1] }, checkpoints: M.kickers.map((k, n) => ({ i: n, x: k.x, z: k.z, h: k.h, table: k.table })) }], course: { gates, kickers: M.kickers, line: L } };
}
