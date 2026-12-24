/* 镜头和场景的关系：哪里会穿进雪里、树里、石头里，哪个机位看得见人。只读地形，不依赖 three，可以离线测。 */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), sm = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/* 平滑取大：离雪面还远时不起作用，快碰到时慢慢托起来，没有折角 */
export const softMax = (a, b, k) => { const h = clamp(0.5 + 0.5 * (a - b) / k, 0, 1); return b + (a - b) * h + k * h * (1 - h); };
/* 眼睛周围一圈里最高的雪面 */
export function groundTop(T, x, z, r = 0.22) { let g = T.height(x, z); for (const [a, b] of [[r, 0], [-r, 0], [0, r], [0, -r]]) g = Math.max(g, T.height(x + a, z + b)); return g; }
/* 树冠在高度 y 处的半径：下大上小，树干底部一截是空的 */
export const crownR = (o, y) => { const h = o.h || Math.max(2, (o.top || 0) - (o.y0 || 0)), u = 1 - (o.top - y) / h; return u > 1 || u < 0.06 ? 0 : 0.19 * h * (1 - u) + 0.1; };

/* 把眼睛推到雪面以上、障碍物之外。m：离雪面最少多高；r：离树干石头最少多远。返回 { up, push } 各挪了多少米 */
export function clearEye(T, p, m = 0.3, r = 0.24, list = null) {
  const y0 = p.y, x0 = p.x, z0 = p.z, near = list || (T.collidersNear ? T.collidersNear(p.x, p.z, 1.6) : []);
  for (let it = 0; it < 3; it++) { let hit = false; for (const o of near) { if (p.y > o.top + r) continue; const R = o.r + r, dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz); if (d >= R) continue; hit = true; if (o.kind !== 'tree' && o.top + r - p.y < 0.5 && o.top + r - p.y < R - d) { p.y = o.top + r; continue; } const k = d > 1e-3 ? R / d : 0; p.x = o.x + (k ? dx * k : R); p.z = o.z + (k ? dz * k : 0); } if (!hit) break; }
  const g = groundTop(T, p.x, p.z) + m; p.y = Math.max(softMax(p.y, g, 0.12), g); return { up: p.y - y0, push: Math.hypot(p.x - x0, p.z - z0), gap: y0 - (g - m) };
}

/* 从人（h）到镜头（c）这条线被挡了多少。hard：树干、石头、立柱最先挡住的位置 0..1（1 = 没挡）；soft：树冠遮住的程度 0..1；g：雪坡要抬多高 */
export function blocked(T, h, c, list) {
  const dx = c.x - h.x, dz = c.z - h.z, l2 = dx * dx + dz * dz || 1e-6, L = Math.sqrt(l2); let hard = 1, soft = 0;
  for (const o of list) {
    const ex = h.x - o.x, ez = h.z - o.z, t = clamp(-(ex * dx + ez * dz) / l2, 0, 1), y = h.y + (c.y - h.y) * t, d = Math.hypot(ex + dx * t, ez + dz * t); if (y > o.top + 0.25) continue;
    const R = o.r + 0.30, ch = ex * ex + ez * ez - R * R; if (ch > 0) { const b = ex * dx + ez * dz, q = b * b - l2 * ch; if (q > 0) { const f = (-b - Math.sqrt(q)) / l2; if (f > 0 && f <= 1.02 + R / L) hard = Math.min(hard, f); } }
    if (o.kind === 'tree' && !o.log && t > 0.02) { const cr = crownR(o, y); if (cr > 0) soft = Math.max(soft, sm(cr + 0.35, cr * 0.45, d)); }
  }
  /* 防护网：障碍表里每段网只记了中点，连起来才是一道墙；镜头不隔着网看人 */
  const N = list.filter((o) => o.kind === 'net'); for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
    const a = N[i], b = N[j], sx = b.x - a.x, sz = b.z - a.z; if (sx * sx + sz * sz > 36) continue; const den = dx * sz - dz * sx; if (Math.abs(den) < 1e-6) continue; const qx = a.x - h.x, qz = a.z - h.z, t = (qx * sz - qz * sx) / den, u = (qx * dz - qz * dx) / den;
    if (t > 0 && t < 1 + 0.35 / L && u > -0.55 && u < 1.55 && h.y + (c.y - h.y) * t < Math.max(a.top, b.top) + 0.25) hard = Math.min(hard, Math.max(0, t - 0.3 / L)); /* 两头各多半段，最后一段网也算 */
  }
  return { hard, soft };
}
/* 选机位：绕着人左右错开一点，找看得见人的角度。place(off) 给出错开 off 弧度时镜头的位置；cur 是现在用的角度，尽量不来回换。wide：重新选（刚传送、倒带完），可以绕得更远 */
export const SIDES = [0, 0.22, -0.22, 0.45, -0.45, 0.72, -0.72], WIDE = [1.05, -1.05, 1.45, -1.45];
export function pickSide(T, h, place, list, cur = 0, wide = false) {
  let best = 0, bc = 1e9; for (const s of wide ? SIDES.concat(WIDE) : SIDES) { const c = place(s), b = blocked(T, h, c, list); let g = 0; for (let i = 3; i <= 8; i += 1) { const f = i / 8, x = h.x + (c.x - h.x) * f, z = h.z + (c.z - h.z) * f; g = Math.max(g, T.height(x, z) + 0.5 - (h.y + (c.y - h.y) * f)); } const cost = (1 - b.hard) * 3.2 + b.soft * 1.3 + Math.max(0, g) * 0.35 + Math.abs(s) * 0.55 + (wide ? 0 : Math.abs(s - cur) * 0.35); if (cost < bc - 1e-6) { bc = cost; best = s; } }
  return best;
}
