/* 镜头。third：带重量的跟拍；first：接人物头部。都只读插值后的物理状态。
   const rig = new CameraRig(cam, T); rig.setView('third'|'first'); rig.look(dx, dy) 环顾（像素）; rig.update(dt, st, { t, head }) 每帧一次。
   设置：rig.shake 0..1 晃动强度；rig.comfort 0..1 第一人称减弱翻转。rig.free 为真时不接管镜头（截图、拍照）。
   角度约定同物理：yaw 0 朝 -z，向 +x 为正；pitch 向上为正。 */
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), sm = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, mix = (a, b, f) => a + (b - a) * f;
/* 临界阻尼弹簧，任意步长稳定；ff 是目标速度前馈 */
class Spring { constructor(x = 0) { this.x = x; this.v = 0; } set(x) { this.x = x; this.v = 0; } step(to, w, dt) { const e = Math.exp(-w * dt), d = this.x - to, k = (this.v + w * d) * dt; this.v = (this.v - w * k) * e; this.x = to + (d + k) * e; return this.x; } }

export class CameraRig {
  constructor(cam, T) {
    Object.assign(this, { cam, T, view: 'third', shake: 0.6, comfort: 0, free: null, sens: 1, invertY: false }); this.anchor = V(); this.av = V(); this.yaw = new Spring(); this.slope = new Spring(); this.dist = new Spring(5); this.side = new Spring(); this.lead = new Spring(); this.fov = new Spring(56); this.dip = new Spring(); this.lz = new Spring(); this.wood = new Spring(); this.roll = new Spring(); this.lift = 0; this.boom = 1; this.oy = this.op = this.voy = this.vop = 0; this.lookT = 9; this.idleT = 0; this.idleK = 0; this.init = false; this.q = new THREE.Quaternion(); this.qb = new THREE.Quaternion(); this.ql = new THREE.Quaternion(); this.e = new THREE.Euler(0, 0, 0, 'YXZ'); this.tmp = V(); this.target = V(); this.from = V(); this.occl = null;
  }
  setView(v) { this.view = v === 'first' ? 'first' : 'third'; this.init = false; this.oy = this.op = 0; return this.view; }
  reset() { this.init = false; this.oy = this.op = this.voy = this.vop = 0; this.idleT = 0; this.idleK = 0; }
  look(dx, dy) { const k = 0.0032 * this.sens; this.oy = wrap(this.oy + dx * k); this.op = clamp(this.op - dy * k * 0.85 * (this.invertY ? -1 : 1), -1.25, 0.95); this.lookT = 0; this.voy = this.vop = 0; }
  /* 落地、摔倒、撞击的下沉感。v：法向速度 m/s */
  kick(v) { this.dip.v -= Math.min(3.2, v * 0.32) * (0.35 + 0.65 * this.shake); }
  _noise(t, a, b) { return Math.sin(t * a) * 0.6 + Math.sin(t * a * 1.71 + b) * 0.3 + Math.sin(t * a * 2.93 + b * 2.1) * 0.1; }

  update(dt, st, { t = 0, head = null, rev = false } = {}) {
    if (this.free) return; this.rev = rev; if (!rev) this.pp = this.bv = null; dt = Math.min(dt, 0.1); const c = this.cam, first = this.view === 'first' && head, still = ['lift', 'hike'].includes(st.mode);
    /* 步行时方向完全听玩家的：身体怎么转镜头都不跟，也不回正 */
    const hike = st.mode === 'hike'; if (hike && !this.wk) this.wyaw = this.view === 'first' && st.look ? st.look.yaw : this.yaw.x; this.wk = hike; if (hike) { if (first) { const y = st.look ? st.look.yaw : st.heading, d = wrap(y - this.wyaw); this.oy = wrap(this.oy - d); this.wyaw = y; } else { this.wyaw = wrap(this.wyaw + this.oy); this.oy = this.voy = 0; } }
    /* 环顾：松手 0.7 秒后回正；坐缆车和静止时保持 */
    this.lookT += dt; if (this.lookT > (st.mode === 'lift' || hike ? 1e9 : st.speed < 0.6 ? 6 : first ? 0.45 : 0.7)) { const w = 3.2, f = (x, v) => { const e = Math.exp(-w * dt), k = (v + w * x) * dt; return [(x + k) * e, (v - w * k) * e]; }; [this.oy, this.voy] = f(this.oy, this.voy); [this.op, this.vop] = f(this.op, this.vop); }
    if (first) this._first(dt, st, t, head); else this._third(dt, st, t, still); c.updateProjectionMatrix(); c.updateMatrixWorld(); this.init = true;
  }

  /* 倒带时人往回走，速度要从画面位置算，否则镜头跟不上，人会跑到镜头后面 */
  _back(p, dt) { const l = (this.pp ||= { x: p.x, y: p.y, z: p.z }), o = (this.bv ||= { x: 0, y: 0, z: 0 }), k = 1 - Math.exp(-dt * 14); for (const a of ['x', 'y', 'z']) { o[a] += (Math.max(-70, Math.min(70, (p[a] - l[a]) / Math.max(dt, 1e-3))) - o[a]) * k; l[a] = p[a]; } return o; }

  _third(dt, st, t) {
    const T = this.T, c = this.cam, p = st.pos, v = this.rev ? this._back(p, dt) : st.vel, sp = st.speed || 0, hs = Math.hypot(v.x, v.z), air = st.mode === 'air', down = st.mode === 'crash' || st.mode === 'getup', lift = st.mode === 'lift', hike = st.mode === 'hike', snap = !this.init, S = (s, to, w) => (snap ? (s.set(to), to) : s.step(to, w, dt)), hd = st.heading + (st.switchStance ? Math.PI : 0);
    /* 跟随点：弹簧加速度前馈，留一点滞后才有重量感；换到远处直接跟过去 */
    const jump = snap || Math.hypot(this.anchor.x - p.x, this.anchor.y - p.y, this.anchor.z - p.z) > 9; if (jump) { this.anchor.set(p.x, p.y, p.z); this.av.set(v.x, v.y, v.z); } else { const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; for (let i = 0; i < n; i++) for (const k of ['x', 'y', 'z']) { const w = k === 'y' ? (air ? 10 : 7.5) : 8.5, f = (dt - (i + 1) * h), to = p[k] - v[k] * f; this.av[k] += (w * w * (to - this.anchor[k]) + 2 * w * (v[k] * 0.93 - this.av[k])) * h; this.anchor[k] += this.av[k] * h; } }
    const a = this.anchor;
    /* 朝向：跟速度方向，转弯时提前往弯内看。摔倒时不再转 */
    const want = down || this.rev ? this.yaw.x : hike && Number.isFinite(this.wyaw) ? this.wyaw : hs > 1.4 && !hike && !lift ? Math.atan2(v.x, -v.z) : hd; if (snap) this.yaw.set(want); else { this.yaw.x = wrap(this.yaw.x); this.yaw.step(this.yaw.x + wrap(want - this.yaw.x), lift ? 1.2 : hike ? 30 : air ? 2.4 : mix(2.2, 4.8, sm(1, 12, sp)), dt); }
    const rate = !air && !down && Number.isFinite(st.radius) && st.radius ? clamp(hs / st.radius, -1.4, 1.4) * sm(2, 7, hs) : 0; const lead = S(this.lead, clamp(rate * 0.26, -0.26, 0.26), 2.6);
    let yaw = this.yaw.x; const still = !down && !lift && !hike && sp < 0.5; this.idleT = still ? this.idleT + dt : 0; this.idleK += ((this.idleT > 3.5 && this.lookT > 3 ? 1 : 0) - this.idleK) * (1 - Math.exp(-dt * (still ? 0.45 : 2.2))); const ik = this.idleK; if (ik > 0.001) yaw += ik * (0.62 + 0.38 * Math.sin((this.idleT - 3.5) * 0.10)); yaw += this.oy + (lift ? -1.35 : 0);
    const fx = Math.sin(yaw), fz = -Math.cos(yaw), vx = Math.sin(this.yaw.x), vz = -Math.cos(this.yaw.x);
    /* 坡向角：跟拍线大致与雪坡平行，陡坡上也是看向远处而不是脚下 */
    const g0 = T.height(a.x - fx * 7, a.z - fz * 7), g1 = T.height(a.x + fx * 13, a.z + fz * 13); let ang = clamp(Math.atan2(g1 - g0, 20), -0.95, 0.75); const L = air && st.air && st.air.landing, H = air ? st.air.height || 0 : 0, lk = S(this.lz, L ? sm(0.12, 0.7, st.air.time + L.in) * sm(0.6, 2.4, H + L.in * 1.6) : 0, 3.2); if (L) ang = mix(ang, clamp(Math.atan2(L.y - p.y, Math.hypot(L.x - p.x, L.z - p.z) + 4), -1.0, 0.3), 0.5 * lk); const A = S(this.slope, ang, air ? 2.6 : 3.0);
    const k = clamp(sp / 28, 0, 1), hg = hike && st.hike ? st.hike.gait : '', wUp = (this.wUp = snap ? 0 : (this.wUp || 0) + ((hg === 'climb' ? 0.55 : hg === 'slide' ? -0.30 : 0) - (this.wUp || 0)) * (1 - Math.exp(-dt * 3))), d0 = lift ? 5.6 : hike ? (hg === 'climb' ? 5.0 : 4.5) : down ? 5.0 : mix(mix(4.2, 7.0, sm(0, 1, k)), 3.7, ik), wood = S(this.wood, !lift && T.collidersNear ? sm(2, 9, T.collidersNear(a.x, a.z, 9).reduce((n, o) => n + (o.kind === 'tree'), 0)) : 0, 1.6), dist = S(this.dist, d0 * (1 - 0.24 * wood) + lk * Math.min(3.2, 0.9 + H * 0.45), 2.4), up0 = lift ? 1.5 : hike ? 1.42 + wUp : mix(1.45 + 0.35 * k, 0.95, ik) - 0.45 * wood;
    const B = A * 0.90 - this.op * 0.9 * 1.0, B1 = clamp(B, -1.25, 1.0), ca = Math.cos(B1), sa = Math.sin(B1), uh = up0 + lk * 0.9; let X = a.x - fx * ca * dist, Z = a.z - fz * ca * dist, Y = a.y + 0.35 - sa * dist + uh; // 镜头位置：沿坡后退，再抬高
    /* 看向：前方偏弯内，人落在画面下三分之一；空中把落点也收进来 */
    const orb = sm(0.25, 1.1, Math.abs(this.oy) + Math.max(0, -this.op) * 0.4 + ik * 0.5), ahead = mix(3.4 + 4.5 * k, 0.2, orb), ly = yaw + lead * (1 - orb), aa = A * 0.90 + 0.02, tx = a.x + Math.sin(ly) * Math.cos(aa) * ahead, tz = a.z - Math.cos(ly) * Math.cos(aa) * ahead, ty = a.y + 1.15 + Math.sin(aa) * ahead + (down ? -0.45 : 0) + ik * 0.05; const tg = this.tmp.set(tx, ty, tz);
    if (lk > 0.001 && L) this.lpt = [L.x, L.y, L.z]; if (lk > 0.001 && this.lpt) { const f = 0.34 * lk * (1 - orb), D = Math.hypot(this.lpt[0] - a.x, this.lpt[2] - a.z), m = Math.min(1, 26 / Math.max(D, 1)); tg.x += (a.x + (this.lpt[0] - a.x) * m - tg.x) * f; tg.y += (a.y + (this.lpt[1] - a.y) * m - tg.y) * f; tg.z += (a.z + (this.lpt[2] - a.z) * m - tg.z) * f; }
    if (ik > 0.001) { tg.x += -fz * 0.62 * ik; tg.z += fx * 0.62 * ik; } const lo = this.target; if (snap || lo.distanceTo(tg) > 12) lo.copy(tg); else { const w = 1 - Math.exp(-dt * 11); lo.x += v.x * dt * 0.93; lo.y += v.y * dt * 0.6; lo.z += v.z * dt * 0.93; lo.lerp(tg, w); }
    /* 不穿地：沿吊臂取样，需要多高就平滑抬多高；石头、立柱挡住就推近 */
    const hx = a.x, hy = a.y + 1.35, hz = a.z; let need = 0; for (let i = 2; i <= 9; i++) { const f = i / 8, x = hx + (X - hx) * f, z = hz + (Z - hz) * f, g = T.height(x, z) + 0.28 + 0.34 * Math.min(1, f), y = hy + (Y - hy) * f; if (g > y) need = Math.max(need, (g - y) / Math.max(f, 0.35)); } this.lift = snap ? need : this.lift + (need - this.lift) * (1 - Math.exp(-dt * (need > this.lift ? 11 : 2.2))); Y += this.lift;
    let b = 1; if (T.collidersNear) { const dx = X - hx, dz = Z - hz, l2 = dx * dx + dz * dz || 1; for (const o of T.collidersNear((X + hx) / 2, (Z + hz) / 2, dist * 0.5 + 1.5)) { if (o.kind === 'tree' && !o.log) continue; const R = o.r + 0.42, ex = hx - o.x, ez = hz - o.z, bb = ex * dx + ez * dz, cc = ex * ex + ez * ez - R * R; if (cc < 0) continue; const q = bb * bb - l2 * cc; if (q < 0) continue; const f = (-bb - Math.sqrt(q)) / l2; if (f < 0 || f > 1) continue; if (hy + (Y - hy) * f < o.top + 0.25) b = Math.min(b, Math.max(0.3, f - 0.04)); } } this.boom = snap ? b : this.boom + (b - this.boom) * (1 - Math.exp(-dt * (b < this.boom ? 10 : 1.6))); if (this.boom < 0.999) { X = hx + (X - hx) * this.boom; Z = hz + (Z - hz) * this.boom; Y = hy + (Y - hy) * this.boom + (1 - this.boom) * 0.5; }
    const dip = snap ? (this.dip.set(0), 0) : this.dip.step(0, 9, dt); Y += dip * 0.8; const mn = T.height(X, Z) + 0.5; if (Y < mn) Y = mn; c.position.set(X, Y, Z); c.up.set(0, 1, 0); const pa = this.shake * (0.0035 * sm(9, 28, sp) * (air ? 0.35 : 1) + 0.0012 * sm(0, 1, st.gForce - 1.2 || 0)); c.lookAt(lo.x + this._noise(t, 9.7, 1) * pa * dist, lo.y + dip * 0.35 + this._noise(t, 11.9, 4) * pa * dist, lo.z + this._noise(t, 8.3, 7) * pa * dist);
    const rl = S(this.roll, down || air ? 0 : clamp(rate * 0.055, -0.06, 0.06), 2.8); if (Math.abs(rl) > 1e-4) c.rotateZ(-rl); c.fov = S(this.fov, mix(mix(50, 66, sm(0.1, 1, k)), 44, ik) + lk * 3, 2.2); c.near = 0.1; this.from.set(hx, hy - 0.2, hz);
  }

  _first(dt, st, t, head) {
    const c = this.cam, sp = st.speed || 0, air = st.mode === 'air', loose = st.mode === 'crash' || st.mode === 'getup' || air, snap = !this.init; const L = st.look || { yaw: st.heading, pitch: 0 };
    /* 视线 = 物理给的「看弯 / 看落点」，叠加头部真实姿态；晃动越小越贴近稳定的视线 */
    const roll = clamp(-(st.lean ? st.lean.lateral : 0) * 0.34, -0.30, 0.30); this.e.set(clamp(L.pitch, -1.2, 0.9) * 0.92 - (st.mode === 'hike' ? 0.05 : 0.02), -L.yaw, loose ? 0 : roll); this.qb.setFromEuler(this.e); const f = loose ? 1 - 0.85 * this.comfort : 0.22 + 0.38 * this.shake; this.k = snap ? f : this.k + (f - this.k) * (1 - Math.exp(-dt * 5)); if (this.oy || this.op) { this.qb.premultiply(this.ql.setFromAxisAngle(this.tmp.set(0, 1, 0), -clamp(this.oy, -1.9, 1.9))).multiply(this.ql.setFromAxisAngle(this.tmp.set(1, 0, 0), clamp(this.op, -1.25, 0.95))); } this.qb.slerp(head.quat, this.k);
    if (snap) this.q.copy(this.qb); else this.q.slerp(this.qb, 1 - Math.exp(-dt * (loose || this.lookT < 1 ? 24 : 13))); c.quaternion.copy(this.q); c.position.copy(head.pos); { /* 上下板弯腰时，膝盖和衣摆会凑到眼前：眼睛往前上方让一点 */ const h = st.mode === 'hike' && st.hike, to = h && h.ph !== 'walk' && !h.run ? sm(0, 0.3, h.u) * sm(1.05, 0.7, h.u) : 0; this.duck = snap ? to : (this.duck || 0) + (to - (this.duck || 0)) * (1 - Math.exp(-dt * 12)); if (this.duck > 0.001) { const y = L.yaw + this.oy; c.position.y += 0.15 * this.duck; c.position.x += Math.sin(y) * 0.12 * this.duck; c.position.z -= Math.cos(y) * 0.12 * this.duck; } } const dip = snap ? (this.dip.set(0), 0) : this.dip.step(0, 10, dt); c.position.y += dip * 0.10;
    this.tmp.set(0, 0, -1).applyQuaternion(this.q); const fw = 0.075 * Math.max(0, 1 + this.op); c.position.x += this.tmp.x * fw; c.position.z += this.tmp.z * fw; c.position.y += 0.035; // 眼睛稍往前上挪，肩膀不糊在眼前
    const a = this.shake * (0.0022 * sm(8, 28, sp) * (air ? 0.3 : 1)); c.rotateX(this._noise(t, 10.3, 2) * a + dip * 0.05); c.rotateY(this._noise(t, 8.9, 5) * a * 0.7); c.fov = snap ? (this.fov.set(76), 76) : this.fov.step(76 + 10 * sm(5, 28, sp), 2.4, dt); c.near = 0.05; this.from.copy(c.position); this.boom = 1; this.lift = 0;
  }
}

/* 挡在镜头和人之间的树淡掉（借用树自身的抖动淡化参数），影子保留。用法：W.add(new TreeFade(W.trees, rig))，要排在树之后 */
export class TreeFade {
  constructor(trees, rig) { this.trees = trees; this.rig = rig; this.m = new Map(); }
  update(dt, t, cam) {
    const N = this.trees && this.trees.near; if (!N || !N[0] || !N[0].a || this.rig.free) return; const e = cam.position, f = this.rig.from, first = this.rig.view === 'first', dx = f.x - e.x, dy = f.y - e.y, dz = f.z - e.z, l2 = dx * dx + dz * dz || 1e-6; for (const v of this.m.values()) v.seen = false;
    for (const m of N) { const A = m.a.array, B = m.b.array; for (let i = 0; i < m.n; i++) { const o = i * 4, x = A[o], z = A[o + 2]; if (Math.abs(x - e.x) > 14 || Math.abs(z - e.z) > 14) continue; const h = B[o], u = clamp(((x - e.x) * dx + (z - e.z) * dz) / l2, 0, first ? 0 : 0.9), qx = e.x + dx * u, qz = e.z + dz * u, y = (e.y + dy * u - A[o + 1]) / h, r = (0.20 * h * Math.max(0, 1 - Math.max(y, 0)) + 0.12) * B[o + 1] * 0.9, d = Math.hypot(x - qx, z - qz), ce = Math.hypot(x - e.x, z - e.z), in_ = y < 1 && (d < r + 0.45 || ce < r + 1.1), key = x.toFixed(1) + ',' + z.toFixed(1); let s = this.m.get(key); if (!in_ && !s) continue; if (!s) this.m.set(key, (s = { k: 0 })); if (!s.seen) { s.seen = true; const to = in_ ? (first ? 0.6 * sm(r + 0.45, r * 0.6 + 0.1, d) : 0.97 * Math.max(sm(r + 0.45, r * 0.8 + 0.15, d), sm(r + 1.1, r * 0.9 + 0.5, ce))) : 0; s.k += (to - s.k) * (1 - Math.exp(-dt * (to > s.k ? 14 : 4))); if (s.k < 0.004 && !in_) { this.m.delete(key); continue; } } if (s.k > 0.004 && B[o + 3] > 0) B[o + 3] = Math.max(0.02, Math.min(B[o + 3], 1 - s.k)); } }
    for (const [k, v] of this.m) if (!v.seen) this.m.delete(k);
  }
}
