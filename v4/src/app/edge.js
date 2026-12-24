/* 地图边上：离边 100 米开始起雾，越往外越浓，外面的山慢慢看不见。只改能见度和光，不改风雪。 */
export const EDGE = { from: 100, vis: 45 };
export const edgeDist = (b, x, z) => { const x0 = b.x0 ?? b.minX, x1 = b.x1 ?? b.maxX, z0 = b.z0 ?? b.minZ, z1 = b.z1 ?? b.maxZ; return Math.min(x - x0, x1 - x, z - z0, z1 - z); };
/* 包住天气时钟的 state()：at() 返回玩家位置 */
export function edgeFog(clock, bounds, at) {
  const f = clock.state.bind(clock); clock.state = (t) => { const s = f(t), p = at(); if (!p) return s; const u = Math.min(1, Math.max(0, 1 - edgeDist(bounds, p.x, p.z) / EDGE.from)), k = u * u * (3 - 2 * u); if (k <= 0) return s; s.edge = k; if (s.visibility > EDGE.vis) s.visibility = Math.exp(Math.log(s.visibility) * (1 - k) + Math.log(EDGE.vis) * k); s.fog += (1 - s.fog) * k; s.overcast += (1 - s.overcast) * 0.8 * k; s.sunVis *= 1 - 0.75 * k; return s; }; return clock;
}
