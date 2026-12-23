/* 自动驾驶：任意起点到任意目标。只读 sim.state 和地形，只输出玩家同样能按的输入。
   三层：1) 粗网格上的 A*，代价是预计用时（下坡滑、平地蹬、上坡走），分帧计算；
        2) 沿路线取前方一点，再在若干条候选弧线里挑一条避开树石、悬崖的；
        3) 控速：偏快就左右拐大弯，太快或前面没路就横板刹车；滑不动就蹬行，上坡脱板走。 */
import { clamp, lerp, smooth, wrap } from './vec.js';

const DEG = Math.PI / 180;
const NB = []; for (const [i, j] of [[1, 0], [0, 1], [1, 1], [1, -1], [2, 1], [1, 2], [2, -1], [1, -2]]) NB.push([i, j, Math.hypot(i, j)], [-i, -j, Math.hypot(i, j)]);

/* 二叉堆，按 f 排序，f 相同按编号，保证确定性 */
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(f, id) { const k = this.k, v = this.v; let i = k.length; k.push(f); v.push(id); while (i) { const p = (i - 1) >> 1; if (k[p] < f || (k[p] === f && v[p] <= id)) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = f; v[i] = id; }
  pop() { const k = this.k, v = this.v, r = v[0], f = k.pop(), id = v.pop(), n = k.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && (k[c + 1] < k[c] || (k[c + 1] === k[c] && v[c + 1] < v[c]))) c++; if (k[c] > f || (k[c] === f && v[c] >= id)) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = f; v[i] = id; } return r; }
}

export class Planner {
  constructor(terrain, { cell = 12, maxNodes = 220000 } = {}) {
    this.T = terrain; this.maxNodes = maxNodes; const b = terrain.bounds; this.x0 = b.minX ?? b.x0; this.z0 = b.minZ ?? b.z0; const x1 = b.maxX ?? b.x1, z1 = b.maxZ ?? b.z1;
    this.cell = Math.max(cell, (x1 - this.x0) / 900); this.nx = Math.floor((x1 - this.x0) / this.cell); this.nz = Math.floor((z1 - this.z0) / this.cell); this.info = new Map(); this.avoid = new Map(); this.path = null; this.done = true; this.sf = {};
  }
  id(x, z) { return clamp(Math.floor((z - this.z0) / this.cell), 0, this.nz - 1) * this.nx + clamp(Math.floor((x - this.x0) / this.cell), 0, this.nx - 1); }
  xz(id) { return [this.x0 + ((id % this.nx) + 0.5) * this.cell, this.z0 + (Math.floor(id / this.nx) + 0.5) * this.cell]; }
  /* 一个格子：中心高度、最陡处、雪质、障碍数 */
  at(id) {
    let c = this.info.get(id); if (c) return c; const [x, z] = this.xz(id), T = this.T, q = this.cell / 4, hs = []; let steep = 0;
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) { const h = hs[j * 5 + i] = T.height(x + (i - 2) * q, z + (j - 2) * q); if (i) steep = Math.max(steep, Math.abs(h - hs[j * 5 + i - 1]) / q); if (j) steep = Math.max(steep, Math.abs(h - hs[j * 5 + i - 5]) / q); }
    const s = T.surface(x, z, this.sf), n = T.collidersNear ? T.collidersNear(x, z, this.cell * 0.6) : []; let big = 0; for (const o of n) big += o.r > 1.2 ? 3 : 1;
    let rk = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) if (T.surface(x + i * q * 1.6, z + j * q * 1.6, this.sf2 ||= {}).type === 'rock') rk++;
    c = { h: hs[12], steep, soft: s.type === 'powder' ? Math.min(1, s.depth / 0.4) : 0, bad: Math.min(1, rk / 4), lake: s.type === 'lake', n: big }; this.info.set(id, c); return c;
  }
  /* 从 a 到 b 的预计用时 s */
  cost(a, b, d) {
    const gr = (b.h - a.h) / d, soft = Math.max(a.soft, b.soft), st = Math.max(a.steep, b.steep), glide = 0.055 + 0.1 * soft; let v;
    if (gr > 0.03) { const an = Math.atan(gr); if (an > 46 * DEG) return Infinity; v = 1.35 * Math.max(0.2, 1 - an / (48 * DEG)) * (1 - 0.5 * soft); }
    else if (-gr < glide) v = lerp(1.3, 2.6, smooth(0.03, -glide, gr)) * (1 - 0.3 * soft);
    else v = Math.min(11, 4 + 24 * (-gr - glide));
    let t = d / v; if (st > 0.6) t *= 1 + 4 * (st - 0.6); if (st > 1 && gr < 0) t += (st - 1) * 60; if (st > 1 && gr > 0) t *= 1 + 4 * (st - 1);
    return t * (1 + 0.09 * Math.min(12, a.n + b.n)) * (1 + 6 * (a.bad + b.bad)) + (gr < 0 ? 40 * (a.bad + b.bad) * smooth(0.6, 1.1, st) : 0) + 1e-3;
  }
  begin(x, z, tx, tz) {
    this.s = this.id(x, z); this.g = this.id(tx, tz); this.to = [tx, tz]; this.open = new Heap(); this.G = new Map([[this.s, 0]]); this.from = new Map(); this.shut = new Set(); this.open.push(0, this.s); this.done = false; this.path = null; this.best = this.s; this.bestD = Infinity;
  }
  /* 展开至多 n 个节点；完成返回 true */
  work(n) {
    if (this.done) return true; const [gx, gz] = this.xz(this.g), hg = this.at(this.g).h;
    while (n-- > 0 && this.open.size && this.shut.size < this.maxNodes) {
      const u = this.open.pop(); if (this.shut.has(u)) continue; this.shut.add(u); if (u === this.g) return this._end(u);
      const a = this.at(u), gu = this.G.get(u), ux = u % this.nx, uz = Math.floor(u / this.nx);
      for (const [i, j, l] of NB) {
        const x = ux + i, z = uz + j; if (x < 1 || z < 1 || x >= this.nx - 1 || z >= this.nz - 1) continue; const v = z * this.nx + x; if (this.shut.has(v)) continue; const b = this.at(v); let c = this.cost(a, b, l * this.cell);
        if (l > 2) { const m1 = this.at((uz + (j / 2 | 0)) * this.nx + ux + (i / 2 | 0)), m2 = this.at(v - (j / 2 | 0) * this.nx - (i / 2 | 0)); c = Math.max(c, this.cost(a, m1, l / 2 * this.cell) + this.cost(m1, b, l / 2 * this.cell), this.cost(a, m2, l / 2 * this.cell) + this.cost(m2, b, l / 2 * this.cell)); }
        c += this.avoid.get(v) || 0; const g = gu + c; if (!(g < (this.G.get(v) ?? Infinity))) continue; this.G.set(v, g); this.from.set(v, u);
        const [px, pz] = this.xz(v), d = Math.hypot(px - gx, pz - gz); if (d < this.bestD) { this.bestD = d; this.best = v; }
        this.open.push(g + Math.max(d / 11, (hg - b.h) / 0.62), v);
      }
    }
    return !this.open.size || this.shut.size >= this.maxNodes ? this._end(this.best) : false;
  }
  _end(u) {
    this.reached = u === this.g; this.time = this.G.get(u); const p = []; for (let k = u; k !== undefined; k = this.from.get(k)) p.push(this.xz(k)); p.reverse(); if (this.reached) p[p.length - 1] = this.to;
    for (let it = 0; it < 2; it++) for (let i = 1; i < p.length - 1; i++) p[i] = [(p[i - 1][0] + 2 * p[i][0] + p[i + 1][0]) / 4, (p[i - 1][1] + 2 * p[i][1] + p[i + 1][1]) / 4]; // 磨圆折角
    this._path(p); this.open = this.G = this.from = null; return true;
  }
  _path(p) {
    const rest = [0]; for (let i = p.length - 2; i >= 0; i--) rest.unshift(rest[0] + Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1])); this.rest = rest; // 每个折点到终点还剩多少米
    this.path = p; this.done = true;
  }
}

const VMAX = { casual: 11, standard: 11, real: 7.5 }, STEER = { casual: 1, standard: 0.9, real: 0.45 }, LAT = { casual: 4, standard: 4, real: 2.4 }, SLEW = { casual: 12, standard: 7, real: 1.8 }; // 最高速度、最大打舵、预测时用的侧向加速度 m/s²、打舵快慢 1/s

export class Autopilot {
  constructor(sim, { target, radius = 12, speed, budget = 500 } = {}) {
    this.sim = sim; this.radius = radius; this.vmax = speed; this.budget = budget; this.planner = new Planner(sim.T); this.out = { steer: 0, crouch: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: 0, push: 0, interact: false, analog: true };
    this.replans = 0; this.arrived = false; this.failed = false; if (target) this.setTarget(target.x, target.z);
  }
  setTarget(x, z) { this.target = { x, z }; this.arrived = this.failed = false; this.k = 0; this.t = 0; this.turn = 1; this.slow = 0; this.prog = { t: 0, d: Infinity }; this.hikeT = 0; this.head = null; this.marks = []; this.walk = null; this.next = -1; this.cool = 0; this._plan(); }
  /* 沿给定的点滑（旗门、线路）：不搜索，直接用这条折线；中途卡住或偏远了再自己找路去终点 */
  setRoute(pts) {
    const p = this.sim.state.pos, e = pts[pts.length - 1]; this.setTarget(e.x, e.z); const l = [[p.x, p.z], ...pts.map((q) => [q.x, q.z])], c = (a, b, d, f, t) => 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - f) * t * t + (3 * b - a - 3 * d + f) * t * t * t), out = [];
    for (let i = 0; i < l.length - 1; i++) { const a = l[Math.max(0, i - 1)], b = l[i], d = l[i + 1], f = l[Math.min(l.length - 1, i + 2)], n = Math.max(1, Math.round(Math.hypot(d[0] - b[0], d[1] - b[1]) / 5)); for (let k = 0; k < n; k++) out.push([c(a[0], b[0], d[0], f[0], k / n), c(a[1], b[1], d[1], f[1], k / n)]); }
    out.push(l[l.length - 1]); this.planner.reached = true; this.planner._path(out); this.route = true;
  }
  _plan() { this.route = false; const p = this.sim.state.pos; this.planner.begin(p.x, p.z, this.target.x, this.target.z); this.k = 0; this.head = null; this.prog = { t: this.sim.state.time, d: Infinity }; }
  get path() { return this.planner.path; }

  /* 每帧调用一次，返回输入对象 */
  input() {
    const o = this.out, st = this.sim.state, T = this.sim.T; o.steer = o.crouch = o.brake = o.push = 0; o.jump = o.interact = false; o.spin = o.flip = o.grab = 0; if (!this.target) return o;
    const p = st.pos, dGoal = Math.hypot(this.target.x - p.x, this.target.z - p.z);
    if (dGoal < this.radius) this.arrived = true; if (this.arrived) { o.brake = 1; return o; }
    if (!this.planner.done) { this.planner.work(this.budget); o.brake = 1; this.prog.t = st.time; return o; }
    if (st.mode === 'air') { this.head = null; return o; } if (st.mode === 'crash' || st.mode === 'getup' || st.mode === 'lift' || st.mode === 'ready') { this.prog.t += 1 / 60; return o; }
    const path = this.planner.path; if (!path || path.length < 1) { this.failed = true; return o; }
    if (path.length < 2) path.push([this.target.x, this.target.z]);
    /* 沿路线推进：最近点 + 前视点 */
    let bd = Infinity, bk = this.k, bx = 0, bz = 0; for (let i = Math.max(0, this.k - 1); i < Math.min(path.length - 1, this.k + 14); i++) { const a = path[i], b = path[i + 1], ex = b[0] - a[0], ez = b[1] - a[1], f = clamp(((p.x - a[0]) * ex + (p.z - a[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1), x = a[0] + ex * f, z = a[1] + ez * f, d = Math.hypot(p.x - x, p.z - z); if (d < bd - 0.5) { bd = d; bk = i; bx = x; bz = z; } } this.k = bk;
    const v = st.speed, hike = st.mode === 'hike', ahead = (L) => { let i = bk, x = bx, z = bz; for (;;) { const b = path[Math.min(i + 1, path.length - 1)], l = Math.hypot(b[0] - x, b[1] - z); if (l >= L || i + 1 >= path.length - 1) { const f = l > 1e-6 ? Math.min(1, L / l) : 0; return [x + (b[0] - x) * f, z + (b[1] - z) * f]; } L -= l; x = b[0]; z = b[1]; i++; } };
    /* 走不动 / 偏离太远：把附近标成不好走，重新选线 */
    const left = (this.planner.rest[bk + 1] || 0) + Math.hypot(path[Math.min(bk + 1, path.length - 1)][0] - bx, path[Math.min(bk + 1, path.length - 1)][1] - bz); if (left < this.prog.d - 3) { this.prog.d = left; this.prog.t = st.time; }
    const lost = bd > 45, stall = st.time - this.prog.t > (hike ? 45 : 25); if (lost || stall) { if (stall) { const seen = new Set(), again = this.marks.filter((q) => Math.hypot(q[0] - p.x, q[1] - p.z) < 60).length; /* 脚下和前面走不通的几格都标上，同一处卡得越多标得越重，逼它换条路 */ for (const L of again ? [0, 5, 10, 15] : [0]) { const [x, z] = L ? ahead(L) : [p.x, p.z], c = this.planner.id(x, z); for (const d of [0, 1, -1, this.planner.nx, -this.planner.nx]) seen.add(c + d); } for (const c of seen) this.planner.avoid.set(c, (this.planner.avoid.get(c) || 0) + 25 * (1 + again)); } this.replans++; { const n = this.marks.filter((q) => Math.hypot(q[0] - p.x, q[1] - p.z) < 110).length; this.marks.push([p.x, p.z]); if (n >= 2) this.walk = { x: p.x, z: p.z }; } /* 老在这一片打转：滑不过去，干脆走一段 */ if (this.replans > 40) this.failed = true; this._plan(); return o; }
    const [ax, az] = ahead(clamp(v * (this.route ? 1 : 1.5), hike ? 5 : this.route ? 6 : 8, 30)), want = Math.atan2(ax - p.x, -(az - p.z));
    const gradeTo = (yaw, L) => (T.height(p.x + Math.sin(yaw) * L, p.z - Math.cos(yaw) * L) - T.height(p.x, p.z)) / L;
    const [mx, mz] = ahead(16), gPath = (T.height(mx, mz) - T.height(p.x, p.z)) / Math.max(6, Math.hypot(mx - p.x, mz - p.z)), soft = T.surface(p.x, p.z, this.planner.sf), glide = 0.06 + (soft.type === 'powder' ? 0.12 * Math.min(1, soft.depth / 0.4) : 0);
    const [fx, fz] = ahead(36), gFar = (T.height(fx, fz) - T.height(p.x, p.z)) / Math.max(8, Math.hypot(fx - p.x, fz - p.z)), goBoard = soft.type === 'powder' && soft.depth > 0.12 ? -glide * 1.15 : 0.0; // 坡度低于它就值得穿板
    let rise = 0; for (const L of [3, 6, 10, 15, 21]) { const [qx, qz] = ahead(L); rise = Math.max(rise, T.height(qx, qz) - T.height(p.x, p.z)); } rise -= v * v / (2 * 9.81) * 0.7; // 前面有没有靠现在的速度冲不过去的坎
    /* 速度目标：看坡度、障碍疏密 */
    const near = T.collidersNear ? T.collidersNear(p.x, p.z, clamp(8 + v * 2.2, 10, 40)) : [], crowd = near.reduce((s, o) => s + ((o.x - p.x) * (ax - p.x) + (o.z - p.z) * (az - p.z) > 0 ? 1 : 0), 0), cap = this.vmax || VMAX[this.sim.assist], slope = T.slope ? T.slope(p.x, p.z) : Math.acos(st.normal.y);
    let vT = cap * lerp(1, 0.34, smooth(1, 8, crowd)) * lerp(1, this.route ? 0.75 : 0.55, smooth(24 * DEG, 40 * DEG, slope)) * (soft.type === 'ice' ? 0.75 : 1); if (this.route) { let bend = 0; for (const L of [5, 14, 24]) { const [x1, z1] = ahead(L), [x2, z2] = ahead(L + 9), [x3, z3] = ahead(L + 18); bend = Math.max(bend, Math.abs(wrap(Math.atan2(x3 - x2, -(z3 - z2)) - Math.atan2(x2 - x1, -(z2 - z1)))) / 9); } vT = Math.min(vT, Math.max(5, Math.sqrt(4.5 / Math.max(bend, 0.01)))); } // 沿路线时按前面弯的急缓定速度
    if (!hike) { let bad = 0; for (const L of [0, 14, 28]) { const [x, z] = ahead(L), cl = this.planner.at(this.planner.id(x, z)); bad = Math.max(bad, cl.bad, smooth(0.75, 1.3, cl.steep)); } vT *= 1 - 0.5 * bad; } // 前面有岩石、陡坎，先慢下来
    /* 路线前面是岩壁：停下来脱板走过去 */
    let crag = 0; if (this.walk) { if (Math.hypot(p.x - this.walk.x, p.z - this.walk.z) > 170) this.walk = null; else crag = 1; } if (!this.route) for (const L of [0, 7, 14, 21]) { const [x, z] = ahead(L), cl = this.planner.at(this.planner.id(x, z)); if (cl.bad > 0.3 && cl.steep > 0.95 || cl.steep > 1.5) crag = 1; }
    if (!hike && crag) vT = Math.min(vT, 2.5);
    if (!hike && soft.type === 'rock') vT = Math.min(vT, 3.6);
    vT = Math.min(vT, 3 + Math.sqrt(2 * 2.2 * Math.max(0, dGoal - this.radius * 0.4)));
    /* 控速弯：偏快时目标方向左右摆开 */
    let aim = want; const over = smooth(vT * 0.85, vT * 1.25, v); if (!hike && !this.route && over > 0.05) { const vh = Math.atan2(st.vel.x, -st.vel.z), off = over * lerp(1, 0.4, smooth(0, 4, crowd)) * lerp(35, 72, smooth(12 * DEG, 32 * DEG, slope)) * DEG; aim = want + this.turn * off; if (Math.abs(wrap(vh - aim)) < 14 * DEG || this.turnT > 3.2) { this.turn = -this.turn; this.turnT = 0; } this.turnT = (this.turnT || 0) + 1 / 60; }
    /* 候选弧线：离目标方向的偏差 + 撞障碍 / 掉崖 / 上坡的代价 */
    if (this.cool-- <= 0 || this.head === null) { this.cool = 4; this.head = this._pick(p, st, aim, v, near, hike); }
    const cur = v > 1 && !hike ? Math.atan2(st.vel.x, -st.vel.z) : hike ? st.heading : wrap(st.heading + (st.switchStance ? Math.PI : 0)), rate = v > 3 && !hike && Number.isFinite(st.radius) ? clamp(v / st.radius, -1.5, 1.5) : 0, err = wrap(this.head - cur - rate * 0.5); // 从打舵到出弧约要半秒，按半秒后的航向算偏差
    this.slow = v < 0.7 ? this.slow + 1 / 60 : 0;
    if (hike) { this.hikeT += 1 / 60; o.steer = clamp(err * 2.5, -1, 1); o.push = Math.abs(err) < 1 ? 1 : 0; { const q = this.offAt; if (q && Math.hypot(p.x - q.x, p.z - q.z) > 25) this.offN = 0; } if (st.hike.strap <= 0 && this.hikeT > Math.min(60, 2.5 * 3 ** (this.offN || 0)) && rise < 0.15 && !crag && gFar < goBoard && gPath < goBoard && gradeTo(want, 6) < goBoard + 0.03) { o.interact = true; this.hikeT = 0; } return o; }
    this.hikeT = 0; const A = this.sim.A, kap = 2 * Math.sin(clamp(err, -1.5, 1.5)) / clamp(v * 1.1, 5, 26), lat = kap * v * v / (A.gmax * 9.81);
    o.steer = v > 2.5 ? clamp(lat * (this.route ? 1.7 : 1.3), -1, 1) * STEER[this.sim.assist] : clamp(err * 1.6, -1, 1); if (Math.abs(err) > 1.75) o.steer = Math.sign(err) * STEER[this.sim.assist];
    const danger = this.risk > 0 ? smooth(0, 1, this.risk) : 0; if (v > vT * 1.12) this.hold = true; else if (v < vT * 0.8) this.hold = false; o.brake = Math.max(this.hold && !this.route ? smooth(vT * 0.75, vT * 1.05, v) : 0, danger * smooth(2.5, 4.5, v)); /* 要刹就刹到底：半刹既减不下速，又搅乱转弯 */ if (this.route) o.brake = Math.max(o.brake, slope > 24 * DEG ? (this.hold ? 1 : 0) * smooth(vT * 0.75, vT * 1.05, v) * (v < vT * 1.4 ? smooth(9, 4, bd) : 1) : 0.6 * smooth(vT, vT * 1.3, v)); /* 陡坡上一段刹、一段拐；已经偏出线路就先拐回来 */ if (this.ahead && this.risk < 0.5 && !this.route) o.brake = 0; /* 横刹是直着滑出去的：正前方有树就先拐开，再减速 */ if (o.brake < 0.25) o.brake = 0; if (this.route && danger < 0.5) o.brake *= smooth(0.55, 0.22, Math.abs(err)); /* 横着刹是拐不动的：要拐就先松刹 */ if (o.brake > (this.route ? 0.7 : 0.5)) o.steer *= 0.25;
    { const r = SLEW[this.sim.assist] / 60; this.st0 = v > 3 ? clamp(o.steer, (this.st0 || 0) - r, (this.st0 || 0) + r) : o.steer; o.steer = this.st0; } // 手不会一帧从左打到右
    if (v > vT * 0.9) o.crouch = 0; else if (gPath < -0.03 && slope < 14 * DEG) o.crouch = 0.8;
    /* 滑不动：平地蹬，上坡或陷住就走 */
    if (!crag && v < 3.2 && gPath > -glide * 1.1) { o.push = 1; o.brake = 0; o.crouch = 0; }
    if (crag && v < 2.6) o.brake = 1;
    if (v < 1.1 && (crag || gPath > 0.07 || rise > 0.9 || (soft.type === 'powder' && gPath > -glide * 0.6) || this.slow > 3.5)) { if (st.mode === 'skate' || st.mode === 'ride') { if (!this.last) { if (this.offAt && Math.hypot(p.x - this.offAt.x, p.z - this.offAt.z) < 25) this.offN = (this.offN || 0) + 1; else this.offN = 0; this.offAt = { x: p.x, z: p.z }; } /* 刚穿上又得脱，说明这里不值得滑，下次多走一段再穿 */ o.interact = !this.last; this.last = o.interact; o.push = 0; } } else this.last = false;
    return o;
  }

  /* 从现在的航向出发，按真实的转弯能力（打舵到出弧有延迟，侧向加速度有上限）把每个候选方向往前推 2 秒多，挑代价最小的 */
  _pick(p, st, aim, v, near, hike) {
    const T = this.sim.T, sp = hike ? 1.2 : Math.max(v, 2.5), n = hike ? 7 : 15, H = hike ? 4.2 : clamp(1.4 + v * 0.16, 2, 3.2), dt = H / n, cur = hike || v < 1.5 ? aim : Math.atan2(st.vel.x, -st.vel.z), rad = hike ? 0.55 : 0.8 + v * 0.03, h0 = T.height(p.x, p.z), soft = T.surface(p.x, p.z, this.planner.sf).type === 'powder';
    const w0 = !hike && v > 3 && Number.isFinite(st.radius) ? clamp(v / st.radius, -1.5, 1.5) : 0, wm = hike || v < 1.5 ? 9 : Math.min(1.7, LAT[this.sim.assist] * (soft ? 0.6 : 1) / sp), lag = 1 - Math.exp(-dt / (soft ? 0.5 : 0.35)), sf = this.planner.sf; let best = Infinity, out = aim, risk = 0;
    for (let q = 0; q < 19; q++) {
      const off = (q % 2 ? 1 : -1) * Math.ceil(q / 2) * (hike ? 0.2 : 0.17), dir = aim + off, tot = clamp(wrap(dir - cur), -2.4, 2.4); let c = Math.abs(off) * 1.1 + Math.abs(tot) * 0.12 + (this.head === null ? 0 : Math.abs(wrap(dir - this.head)) * 0.5), x = p.x, z = p.z, h = h0, hit = 0, yaw = cur, w1 = w0, gPrev = 0;
      const seg = sp * dt;
      for (let i = 0; i < n; i++) {
        const e = wrap(cur + tot - yaw); w1 += (clamp(e * 2.6, -wm, wm) - w1) * lag; yaw += hike || v < 1.5 ? e : w1 * dt; const nx = x + Math.sin(yaw) * seg, nz = z - Math.cos(yaw) * seg, w = 1 - 0.65 * i / n;
        for (const k of near) { const ex = nx - x, ez = nz - z, f = clamp(((k.x - x) * ex + (k.z - z) * ez) / (ex * ex + ez * ez), 0, 1), d = Math.hypot(x + ex * f - k.x, z + ez * f - k.z) - k.r; if (d < rad && k.top > h + 0.2) { c += 9 * w * (1.3 - d / rad); if (d < 0.45) { hit = Math.max(hit, w); c += 6 * w; } } else if (d < rad * 2.2) c += 0.35 * w * (2.2 - d / rad); }
        const hn = T.height(nx, nz), g = (hn - h) / seg; if (!hike && g < -1.1) { c += 5 * w * (-g - 1.1) * seg; hit = Math.max(hit, 0.8 * w * smooth(1.25, 2.2, -g)); } if (!hike) { if (gPrev - g > 0.45 && i) c += 3 * w * (gPrev - g) * smooth(6, 12, v); if (g - gPrev > 0.5 && i) c += 6 * w * (g - gPrev); if (g > 0.05) c += 2.5 * w * g; } else if (Math.abs(g) > 1.9) c += w; // 徒步信任选好的路线，只绕障碍
        gPrev = g; x = nx; z = nz; h = hn;
        if (!hike && i % 3 === 2) { const cl = this.planner.at(this.planner.id(x, z)); c += w * (1.6 * cl.bad + 2.5 * Math.max(0, cl.steep - 1)); }
        if (T.surface(x, z, sf).type === 'rock') { c += (hike ? 0.8 : 2.4) * w; if (!hike) hit = Math.max(hit, 0.45 * w); }
      }
      if (c < best) { best = c; out = dir; risk = hit; }
    }
    let ahead = 0; if (!hike && v > 2) { const ux = Math.sin(cur), uz = -Math.cos(cur); for (const k of near) { const dx = k.x - p.x, dz = k.z - p.z, f = dx * ux + dz * uz; if (f > 0 && f < v * 1.8 + 2 && Math.abs(dx * uz - dz * ux) < k.r + 0.7 && k.top > h0 - f * 0.3) ahead = 1; } }
    this.ahead = ahead; this.risk = risk; return wrap(out);
  }
}
