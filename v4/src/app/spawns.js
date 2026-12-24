/* 出生点：在地点附近找一处坡度合适、前方开阔、周围没有树石的地方，朝下坡。只看地形，地图改了也不用手调。纯 JS。 */
export function settle(T, p, { r = 150 } = {}) {
  const at = p.kind === 'village' ? 60 : r; let best = null;
  for (let k = 0; k < 420; k++) {
    const d = at * Math.sqrt(k / 420), a = k * 2.39996, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d, f = T.fall(x, z), g = Math.tan(f.slope); if (g < 0.09 || g > 0.62) continue;
    if (T.collidersNear && T.collidersNear(x, z, 5).length) continue; const s = T.surface(x, z); if (s.type === 'rock' || s.type === 'lake') continue;
    /* 顺坡往下走 150 m：不能很快变平或变成断崖；远处要低下去才有景 */
    let px = x, pz = z, h = T.height(x, z), run = 0, flat = 0, bad = 0, fx = f.x, fz = f.z; const h0 = h; for (let i = 0; i < 15; i++) { const q = T.fall(px, pz), l = Math.hypot(fx * 0.5 + q.x * 0.5, fz * 0.5 + q.z * 0.5) || 1; fx = (fx + q.x) / 2 / l; fz = (fz + q.z) / 2 / l; px += fx * 10; pz += fz * 10; const n = T.height(px, pz), gr = (h - n) / 10; h = n; if (gr < 0.05) flat++; if (gr > 1.1) bad += i < 5 ? 3 : 1; if (gr > 0.05) run++; if (T.collidersNear && T.collidersNear(px, pz, 3).length) bad += i < 6 ? 0.8 : 0.25; if (T.surface(px, pz).type === 'rock') bad += 0.7; }
    let view = 0; for (const D of [300, 700, 1400]) { const y = T.height(x + f.x * D, z + f.z * D); view += Math.max(-0.3, Math.min(0.35, (h0 - y) / D)); }
    const v = run * 0.12 + view * 1.6 - flat * 0.18 - bad * 0.9 - Math.abs(g - 0.3) * 1.6 - (d / at) * 0.7; if (!best || v > best.v) best = { v, x, z, yaw: Math.atan2(f.x, -f.z), slope: f.slope };
  }
  return best ? { ...p, x: best.x, z: best.z, yaw: best.yaw, slope: best.slope } : { ...p };
}
/* 第一次玩的起点：公园道最上面那段，宽、压过雪、坡缓 */
export function easyStart(T) { const P = T.meta && T.meta.pistes, L = P && (P.find((p) => p.id === 'park') || P[P.length - 1]).line; if (!L) return null; let b = null; for (let i = 1; i < Math.min(14, L.length - 3); i++) { const [x, z] = L[i], g = Math.tan(T.fall(x, z).slope); if (g < 0.16) continue; const v = Math.abs(g - 0.24); if (!b || v < b.v) b = { v, x, z, yaw: Math.atan2(L[i + 2][0] - x, z - L[i + 2][1]) }; } return b && { x: b.x, z: b.z, yaw: b.yaw }; }

/* 传送落点：p 本身合适就用它；前方十几米有牌子、立柱、石头挡着，镜头会落进东西里，或站在刀脊边上（雪檐会罩住镜头），就在附近挪一挪。朝向不变 */
export function clearSpot(T, p, yaw, { r = 42 } = {}) {
  const fx = Math.sin(yaw), fz = -Math.cos(yaw), near = T.collidersNear ? T.collidersNear(p.x + fx * 6, p.z + fz * 6, r + 24) : [], H = (x, z) => T.height(x, z); let best = null;
  for (let i = 0; i < 260; i++) {
    const a = i * 2.39996, d = r * Math.sqrt(i / 260), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d, h = H(x, z); let v = d * 0.05;
    for (const o of near) { const dx = o.x - x, dz = o.z - z, u = dx * fx + dz * fz, w = Math.abs(dx * fz - dz * fx) - (o.r || 0.2), l = Math.hypot(dx, dz) - (o.r || 0.2); if (o.top < h + 0.3) continue; if (l < 1.8) v += 40; if (u > -7.5 && u < 0 && w < 1.3) v += 14; if (u >= 0 && u < 20 && w < 1.6 + u * 0.12) v += o.kind === 'tree' && u > 12 ? 2 : 12 * (1 - u / 26); }
    for (let k = 0; k < 12; k++) { const b = k / 12 * Math.PI * 2, g = (h - H(x + Math.cos(b) * 5, z + Math.sin(b) * 5)) / 5; if (g > 0.95) v += 6 * Math.min(2, g); } /* 五米内有陡边 */
    const back = H(x - fx * 4.5, z - fz * 4.5) - h, front = H(x + fx * 9, z + fz * 9) - h; if (back > 3) v += 4 * (back - 3); if (front > 1.2) v += 5 * (front - 1.2); if (T.surface) { const s = T.surface(x, z); if (s.type === 'rock') v += 20; }
    if (!best || v < best.v - 1e-6) best = { x, z, v }; if (i === 0 && v < 0.5) break;
  }
  return { x: best.x, z: best.z, v: best.v };
}
