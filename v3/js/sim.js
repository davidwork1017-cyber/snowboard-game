/* 玩家物理与玩法判定。固定步长推进，不碰画面；发生的事通过 events 队列交给界面、音效、粒子。 */
(function () {
  'use strict';
  const SB = window.SB3, U = SB.U, CFG = SB.CFG, T = SB.terrain;
  const P = CFG.PHYS, A = CFG.AIR, K = CFG.CRASH, SC = CFG.SCORE, H = CFG.HIT, LEN = CFG.COURSE.LENGTH;
  const n = new THREE.Vector3();
  const CN = ['', '一', '二', '三', '四', '五'];

  class Sim {
    constructor() { this.events = []; this.reset(); }
    reset() {
      const z = 0, x = 0;
      Object.assign(this, {
        x, z, y: T.height(x, z), vx: 0, vy: 0, vz: -0.001,
        yaw: 0, // 前进朝向：0 = 正下坡，正 = 偏右
        spin: 0, // 板身相对前进朝向的角度（含倒滑的 180°）
        spinV: 0, spinSum: 0, flip: 0, flipV: 0, flipSum: 0,
        steer: 0, tuck: false, brake: false, air: false, airT: 0, ungrounded: 0, jumpBuf: 0, spinHold: 0, flipArmed: false, peak: 0,
        mode: 'ready', modeT: 0, safeT: 0, crashRoll: 0, crashSpin: 0, slip: 0, speed: 0,
        time: 0, best: 0, topSpeed: 0, crashes: 0, gateScore: 0, trickScore: 0, penalty: 0, combo: 0, maxCombo: 0,
        nextGate: 0, passed: 0, missed: 0, results: [], offT: 0, stuckT: 0, offside: 0, lift: 0, lastTrick: null,
      });
      T.normal(x, z, n); this.nx = n.x; this.ny = n.y; this.nz = n.z;
      this.events.length = 0; this.prev = this.snap();
    }
    start() { this.mode = 'ride'; this.modeT = 0; this.vz = -P.START_SPEED; }
    emit(type, d) { this.events.push(Object.assign({ type }, d)); }
    snap() { return { x: this.x, y: this.y, lift: this.lift, z: this.z, yaw: this.yaw, spin: this.spin, flip: this.flip, crashRoll: this.crashRoll }; }
    get s() { return -this.z; }
    get distScore() { return Math.floor(U.clamp(this.best, 0, LEN) * SC.PER_METER); }
    get score() { return Math.max(0, this.distScore + this.gateScore + this.trickScore - this.penalty); }

    /* inp: {turn:-1..1, tuck, brake, jump(刚按下), flip:-1..1(空中), flipFresh} */
    step(dt, inp) {
      this.prev = this.snap(); this.modeT += dt;
      if (this.mode === 'ready') return;
      if (this.mode !== 'finish') this.time += dt;
      this.safeT = Math.max(0, this.safeT - dt); this.jumpBuf = inp.jump ? A.BUFFER : Math.max(0, this.jumpBuf - dt);
      const ox = this.x, oy = this.y, oz = this.z;
      const ride = this.mode === 'ride';
      if (this.mode === 'finish') inp = { turn: 0, tuck: false, brake: this.modeT > 0.5, jump: false, flip: 0 };
      this.steer = U.damp(this.steer, this.mode === 'crash' || this.mode === 'getup' ? 0 : inp.turn, inp.turn ? 8 : 10, dt);
      this.tuck = ride && inp.tuck; this.brake = (ride || this.mode === 'finish') && inp.brake;
      if (this.mode === 'crash') this.stepCrash(dt, inp);
      else if (this.mode === 'getup') this.stepGetup(dt);
      else if (this.air) this.stepAir(dt, inp); else this.stepGround(dt, inp);
      this.bounds(dt); this.collide(ox, oz);
      if (!this.air) { const h = T.height(this.x, this.z); if (this.y < h || this.mode !== 'ride') this.y = h; }
      this.lift = U.damp(this.lift, this.air ? 0 : T.moundLift(this.x, this.z), 16, dt); // 雪堆把人托起来
      this.speed = Math.hypot(this.vx, this.vy, this.vz);
      T.normal(this.x, this.z, n); this.nx = n.x; this.ny = n.y; this.nz = n.z;
      if (this.mode !== 'finish') {
        this.best = Math.max(this.best, this.s); this.topSpeed = Math.max(this.topSpeed, this.speed);
        this.gates(ox, oz);
        if (oz > -LEN && this.z <= -LEN) this.finish(oz, dt);
      }
      this.rescue(dt, inp);
    }

    stepGround(dt, inp) {
      T.normal(this.x, this.z, n);
      const sp = Math.hypot(this.vx, this.vy, this.vz);
      // 转向：速度越高越钝，蹲伏更钝，几乎停住时也能慢慢拧板
      const rate = P.TURN_RATE * (0.3 + 0.7 * sp / (sp + 3)) / (1 + Math.pow(sp / P.TURN_FALLOFF, 2)) * (this.tuck ? P.TURN_TUCK : 1);
      const course = Math.atan(T.centerSlope(this.s));
      this.yaw += this.steer * rate * dt;
      const vyaw = sp > 0.6 ? Math.atan2(this.vx, -this.vz) : this.yaw;
      if (Math.abs(inp.turn) < 0.05) this.yaw += U.wrap(vyaw - this.yaw) * (1 - Math.exp(-1.6 * dt)); // 松手后板子顺着滑行方向
      if (sp < 3 && !this.brake) this.yaw += U.wrap(course - this.yaw) * (1 - Math.exp(-1.4 * dt)); // 快停时自动转向下坡
      this.yaw = course + U.clamp(U.wrap(this.yaw - course), -1.65, 1.65);
      // 重力沿坡面的分量
      const g = P.G * P.SLOPE_GAIN * n.y; this.vx += n.x * g * dt; this.vz += n.z * g * dt; this.vy += (n.y * n.y - 1) * P.G * P.SLOPE_GAIN * dt;
      // 板身坐标系分解
      let fx = Math.sin(this.yaw), fz = -Math.cos(this.yaw), fy = -(n.x * fx + n.z * fz) / n.y; let l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
      let vf = this.vx * fx + this.vy * fy + this.vz * fz, sx = this.vx - vf * fx, sy = this.vy - vf * fy, sz = this.vz - vf * fz;
      const before = Math.hypot(this.vx, this.vy, this.vz), side = Math.hypot(sx, sy, sz); this.slip = side;
      const grip = U.lerp(P.GRIP, P.GRIP_FAST, U.clamp(sp / 28, 0, 1)) * (this.brake ? 0.7 : 1), kg = Math.exp(-grip * dt); sx *= kg; sy *= kg; sz *= kg;
      if (vf > 0) { const now = Math.hypot(vf, side * kg); vf += (before - now) * P.CARVE_KEEP * (before / Math.max(before, vf + 1e-6)); }
      this.vx = fx * vf + sx; this.vy = fy * vf + sy; this.vz = fz * vf + sz;
      // 阻力、刹车、蹲伏推力
      const v = Math.hypot(this.vx, this.vy, this.vz) || 1e-6;
      let dec = P.FRICTION + (this.tuck ? P.DRAG_TUCK : P.DRAG) * v * v + (this.brake ? P.BRAKE * U.clamp(v / 4, 0.25, 1) : 0);
      const out = Math.abs(this.x - T.centerX(this.s)) - T.halfWidth(this.s); if (out > 0) dec += P.OFF_DRAG * v * U.smooth(0, 5, out);
      if (this.lift > 0.1) dec += P.MOUND_DRAG;
      if (this.tuck && v < 16) dec -= P.TUCK_PUSH;
      if (this.brake && v < 0.4) { this.vx = this.vy = this.vz = 0; } else { const f = Math.max(0, v - dec * dt) / v; this.vx *= f; this.vy *= f; this.vz *= f; }
      // 前进并贴地；地面下坠比重力快很多时离地
      const y0 = this.y; this.x += this.vx * dt; this.z += this.vz * dt;
      const h = T.height(this.x, this.z), vs = (h - y0) / dt, vb = this.vy - P.G * dt;
      if (this.jumpBuf > 0 && this.mode === 'ride') { this.y = h; this.takeoff(Math.max(this.vy, vs) + A.JUMP, true); return; }
      if ((vb - vs) / dt > P.LIFT && v > 6) { this.y = Math.max(h, y0 + this.vy * dt); this.takeoff(vb, false); return; }
      this.y = h; this.vy = vs;
    }

    takeoff(vy, jumped) {
      this.air = true; this.airT = 0; this.vy = vy; this.jumped = jumped; this.jumpBuf = 0; this.spinSum = 0; this.flipSum = 0; this.flip = 0; this.spinV = 0; this.flipV = 0; this.spinHold = 0; this.peak = 0;
      if (jumped) this.emit('jump');
    }

    stepAir(dt, inp) {
      this.airT += dt;
      if (!this.jumped && this.airT < A.COYOTE && this.jumpBuf > 0) { this.vy += A.JUMP; this.jumped = true; this.jumpBuf = 0; this.emit('jump'); }
      const landing = this.mode === 'finish';
      // 转体：按住 A/D 加速旋转，松手很快停住；离整半圈不远时自动摆正
      const want = landing ? 0 : inp.turn; this.spinHold = want ? this.spinHold + dt : 0;
      const canSpin = this.airT > 0.14 || this.jumped;
      if (want && canSpin && this.spinHold > 0.1) this.spinV = U.damp(this.spinV, want * A.SPIN, 7, dt); else this.spinV = U.damp(this.spinV, 0, 6, dt);
      let ds = this.spinV * dt;
      const res = this.residual(); if (!want && Math.abs(this.spinV) < 2.2 && Math.abs(res) < A.ASSIST) ds -= res * (1 - Math.exp(-6 * dt));
      this.spin += ds; this.spinSum += ds;
      // 空翻：必须在空中重新按 W/S，避免蹲伏起跳时误翻
      const fw = landing ? 0 : inp.flip;
      this.flipV = U.damp(this.flipV, fw * A.FLIP, fw ? 7 : 6, dt);
      let df = this.flipV * dt; const fr = U.wrap(this.flip);
      if (!fw && Math.abs(this.flipV) < 2.2 && Math.abs(fr) < 1.05) df -= fr * (1 - Math.exp(-5 * dt));
      this.flip += df; this.flipSum += df;
      // 空中轻微修正方向
      const a = this.steer * A.STEER * dt, c = Math.cos(a), s = Math.sin(a), vx = this.vx; this.vx = vx * c - this.vz * s; this.vz = this.vz * c + vx * s; this.yaw += a;
      this.vy -= P.G * dt; const v = Math.hypot(this.vx, this.vz), f = 1 - 0.0011 * v * dt; this.vx *= f; this.vz *= f;
      this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
      const h = T.height(this.x, this.z); this.peak = Math.max(this.peak, this.y - h);
      if (this.y <= h) { this.y = h; this.land(); }
    }
    /* 板身和水平速度方向的夹角，折算到 ±90°（板两头对称，倒滑也算正） */
    residual() { const vy = Math.atan2(this.vx, -this.vz); let r = U.wrap(this.yaw + this.spin - vy); if (r > Math.PI / 2) r -= Math.PI; else if (r < -Math.PI / 2) r += Math.PI; return r; }

    land() {
      this.air = false;
      T.normal(this.x, this.z, n);
      const vn = this.vx * n.x + this.vy * n.y + this.vz * n.z, impact = Math.max(0, -vn);
      const vyaw = Math.atan2(this.vx, -this.vz), res = this.residual(), fr = U.wrap(this.flip);
      this.vx -= n.x * vn; this.vy -= n.y * vn; this.vz -= n.z * vn;
      if (this.mode === 'crash') { this.vx *= 0.8; this.vz *= 0.8; return; }
      const long = this.airT > 0.22;
      if (long && Math.abs(fr) > A.LAND_FLIP) return this.crash('空翻没转完', 'land');
      if (long && Math.abs(res) > A.LAND_YAW) return this.crash('落地时板身横了 ' + Math.round(Math.abs(res) * 180 / Math.PI) + '°', 'land');
      // 落稳：把转过的整半圈归入 spin（倒滑），剩余夹角成为滑行朝向
      const k = Math.round(U.wrap(this.yaw + this.spin - vyaw - res) / Math.PI);
      this.yaw = vyaw + res; this.spin = Math.abs(k) % 2 ? Math.PI : 0; this.flip = fr;
      this.prev = this.snap(); this.spinV = this.flipV = 0;
      this.emit('land', { impact, air: this.airT });
      this.flip = 0;
      const half = Math.round(Math.abs(this.spinSum) / Math.PI) * 180, flips = Math.round(Math.abs(this.flipSum) / (2 * Math.PI));
      if (this.mode !== 'ride' || (!half && !flips)) { if (this.mode === 'ride' && this.airT > 1.25) this.emit('air', { t: this.airT }); return; }
      const names = []; let pts = 0;
      if (flips) { names.push((flips > 1 ? CN[Math.min(5, flips)] + '周' : '') + (this.flipSum > 0 ? '前空翻' : '后空翻')); pts += flips * SC.FLIP; }
      if (half) { names.push(half + '° 转体'); pts += SC.SPIN[half] || SC.SPIN[1080] + (half - 1080) / 180 * 600; }
      const perfect = Math.abs(res) < A.PERFECT && Math.abs(fr) < 0.3; if (perfect) pts += SC.PERFECT;
      this.trickScore += pts; this.lastTrick = { name: names.join(' + '), pts, perfect, half, flips };
      this.emit('trick', this.lastTrick);
    }

    crash(reason, kind) {
      if (this.mode === 'crash' || this.mode === 'finish') return;
      this.mode = 'crash'; this.modeT = 0; this.crashes++; this.penalty += SC.CRASH; this.combo = 0;
      const v = Math.hypot(this.vx, this.vz); this.crashTurns = v > 12 ? 2 : 1; this.crashRoll = 0;
      if (kind === 'land') { this.vx *= 0.72; this.vz *= 0.72; }
      this.flip = U.wrap(this.flip); this.spinV = this.flipV = 0;
      this.emit('crash', { reason, kind, speed: v });
    }
    stepCrash(dt, inp) {
      const f = Math.exp(-0.5 * dt), v = Math.hypot(this.vx, this.vz) || 1e-6;
      this.flip = U.damp(this.flip, 0, 6, dt); // 残余翻转并入翻滚
      this.crashRoll = this.crashTurns * Math.PI * 2 * (1 - Math.pow(1 - U.clamp(this.modeT / 1.15, 0, 1), 2.2));
      if (this.air) { this.vy -= P.G * dt; this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt; const h = T.height(this.x, this.z); if (this.y <= h) { this.y = h; this.air = false; this.emit('thud'); } } else {
        T.normal(this.x, this.z, n); const g = P.G * n.y; this.vx += n.x * g * dt; this.vz += n.z * g * dt;
        const k = Math.max(0, v - K.FRICTION * dt) / v * f; this.vx *= k; this.vz *= k; this.x += this.vx * dt; this.z += this.vz * dt; const h = T.height(this.x, this.z); this.vy = (h - this.y) / dt; this.y = h;
      }
      if (!this.air && (this.modeT > K.TIME || (this.modeT > K.QUICK && inp.jump))) this.getup();
    }
    getup() {
      this.mode = 'getup'; this.modeT = 0; this.crashRoll = 0; this.jumpBuf = 0; this.flip = 0;
      this.vx *= 0.3; this.vz *= 0.3; this.spin = 0;
      // 选一个前方没有障碍、又尽量顺坡的朝向
      const course = Math.atan(T.centerSlope(this.s)) - U.clamp((this.x - T.centerX(this.s)) / 40, -0.5, 0.5); let bestA = course, bestC = 1e9;
      const obs = T.near(this.z, 14);
      for (const o of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
        const a = course + o, dx = Math.sin(a), dz = -Math.cos(a); let c = Math.abs(o);
        for (const b of obs) { const rx = b.x - this.x, rz = b.z - this.z, t = rx * dx + rz * dz; if (t > 0 && t < 13 && Math.abs(rx * dz - rz * dx) < b.r + 0.9) c += 10; }
        if (c < bestC) { bestC = c; bestA = a; }
      }
      this.yaw = bestA; this.prev = this.snap(); this.emit('getup');
    }
    stepGetup(dt) {
      const k = Math.exp(-4 * dt); this.vx *= k; this.vz *= k; this.x += this.vx * dt; this.z += this.vz * dt; this.y = T.height(this.x, this.z); this.vy = 0;
      if (this.modeT > K.GETUP) { this.mode = 'ride'; this.modeT = 0; this.safeT = K.SAFE; this.vx = Math.sin(this.yaw) * 3.5; this.vz = -Math.cos(this.yaw) * 3.5; }
    }

    bounds(dt) {
      const cx = T.centerX(this.s), u = this.x - cx, W = T.halfWidth(this.s), out = Math.abs(u) - W, sg = Math.sign(u);
      this.offside = out;
      if (out > 0.8 && this.mode === 'ride') { this.offT += dt; } else this.offT = 0;
      if (out > P.OFF_SOFT) this.vx -= sg * (out - P.OFF_SOFT) * 2.4 * dt;
      if (out > P.OFF_HARD) { this.x = cx + sg * (W + P.OFF_HARD); if (this.vx * sg > 0) this.vx *= -0.2; }
      if (this.z > 6) { this.z = 6; if (this.vz > 0) this.vz = 0; }
    }

    /* 扫掠碰撞：本步走过的线段到障碍圆心的最近距离 */
    collide(ox, oz) {
      for (const o of T.near(this.z)) {
        const R = o.r + H.RIDER, dx = this.x - ox, dz = this.z - oz, l2 = dx * dx + dz * dz;
        const t = l2 > 1e-9 ? U.clamp(((o.x - ox) * dx + (o.z - oz) * dz) / l2, 0, 1) : 1;
        const px = ox + dx * t, pz = oz + dz * t; let nx = px - o.x, nz = pz - o.z; const d = Math.hypot(nx, nz);
        if (d >= R || this.y > o.top) continue; // 跳得够高可以越过岩石
        if (d > 1e-4) { nx /= d; nz /= d; } else { nx = 1; nz = 0; }
        const v = Math.hypot(this.vx, this.vz), vn = this.vx * nx + this.vz * nz;
        this.x = o.x + nx * (R + 0.01); this.z = o.z + nz * (R + 0.01);
        if (vn < 0) { this.vx -= 1.35 * vn * nx; this.vz -= 1.35 * vn * nz; }
        if (this.mode === 'ride' && this.safeT <= 0 && -vn > K.BUMP_SPEED * 0.55 && v > K.BUMP_SPEED) {
          this.vx *= 0.45; this.vz *= 0.45; this.hit = o; this.crash(o.kind === 'tree' ? '撞上松树' : o.kind === 'rock' ? '撞上岩石' : '撞上拱门', o.kind);
        } else if (vn < -1 && this.mode === 'ride') { this.vx *= 0.7; this.vz *= 0.7; this.emit('bump', { kind: o.kind }); }
      }
    }

    /* 旗门：用本步起止点到门平面的有号距离判断穿越，再插值出穿越位置 */
    gates(ox, oz) {
      while (this.nextGate < T.gates.length) {
        const g = T.gates[this.nextGate], a = (ox - g.x) * g.tx + (oz - g.z) * g.tz, b = (this.x - g.x) * g.tx + (this.z - g.z) * g.tz;
        if (b < 0) break;
        const f = a < 0 ? a / (a - b) : 0, x = U.lerp(ox, this.x, f), z = U.lerp(oz, this.z, f), lat = (x - g.x) * g.rx + (z - g.z) * g.rz, al = Math.abs(lat);
        const ok = al < CFG.GATE.HALF + 0.1; this.nextGate++; this.results[g.i] = ok;
        if (ok) {
          this.passed++; this.combo++; this.maxCombo = Math.max(this.maxCombo, this.combo);
          const pts = SC.GATE + SC.COMBO_STEP * (Math.min(this.combo, SC.COMBO_MAX) - 1); this.gateScore += pts;
          const touch = al > CFG.GATE.HALF - CFG.GATE.TOUCH; if (touch && !this.air) { this.vx *= 0.94; this.vz *= 0.94; }
          this.emit('gate', { i: g.i, pts, combo: this.combo, touch });
        } else { this.missed++; const had = this.combo; this.combo = 0; this.emit('miss', { i: g.i, had, side: lat > 0 ? 1 : -1 }); }
      }
    }
    finish(oz, dt) {
      const f = (oz + LEN) / Math.max(1e-6, oz - this.z); this.time -= dt * (1 - U.clamp(f, 0, 1)); // 过线时刻精确到步内
      this.best = LEN; if (this.mode !== 'ride') { this.mode = 'ride'; this.crashRoll = 0; }
      this.mode = 'finish'; this.modeT = 0; this.emit('finish');
    }
    /* 卡在道外或原地不动太久时送回雪道 */
    rescue(dt, inp) {
      if (this.mode !== 'ride') { this.stuckT = 0; return; }
      if (this.speed < 1.2 && !inp.brake && !this.air) this.stuckT += dt; else this.stuckT = Math.max(0, this.stuckT - dt * 2);
      if (this.stuckT > 2.2 || this.offT > 9) {
        this.stuckT = this.offT = 0; this.x = T.pathX(this.s); this.y = T.height(this.x, this.z); this.yaw = Math.atan(T.centerSlope(this.s)); this.spin = 0;
        this.vx = Math.sin(this.yaw) * 4; this.vz = -Math.cos(this.yaw) * 4; this.vy = 0; this.air = false; this.safeT = 2; this.prev = this.snap(); this.emit('rescue');
      }
    }
  }
  SB.Sim = Sim;

  /* 自动演示：沿推荐线滑，提前看前方障碍，遇到跳台起跳做动作。输出和玩家按键同样的输入。 */
  const PLAN = [{ spin: 360 }, { spin: 180 }, { flip: 1, spin: 0 }, { spin: 540 }, { spin: -360 }, { flip: -1, spin: 0 }];
  SB.Autopilot = class {
    constructor() { this.reset(); }
    reset() { this.k = 0; this.jumped = -1; this.plan = null; }
    input(sim) {
      const out = { turn: 0, tuck: false, brake: false, jump: false, flip: 0 }, s = sim.s, sp = sim.speed;
      if (sim.mode === 'crash') { out.jump = sim.modeT > 1; return out; }
      if (sim.air) {
        const pl = this.plan; if (!pl) return out;
        if (pl.spin) { const tgt = Math.abs(pl.spin) * Math.PI / 180, done = Math.abs(sim.spinSum) + Math.abs(sim.spinV) / 6; if (done < tgt - 0.15) out.turn = Math.sign(pl.spin); }
        if (pl.flip) { const done = Math.abs(sim.flipSum) + Math.abs(sim.flipV) / 6; if (done < 2 * Math.PI - 0.25) out.flip = pl.flip; }
        return out;
      }
      const kick = T.kickers.find((k) => s < k.lip + 1 && s > k.start - 34);
      const look = 5 + sp * 0.52, ts = s + look; let tx = kick && ts > kick.start ? kick.x + (ts - kick.lip) * kick.slope : T.pathX(ts);
      // 避障：前方走廊里有障碍就往空的一侧让
      for (const o of T.near(sim.z, 32)) {
        const ds = -o.z - s; if (ds < 1 || ds > 32) continue;
        const at = U.lerp(sim.x, tx, U.clamp(ds / look, 0, 1)), gap = at - o.x, need = o.r + 1.5; if (Math.abs(gap) < need) tx += (gap >= 0 ? 1 : -1) * (need - Math.abs(gap));
      }
      const want = Math.atan2(tx - sim.x, look), vy = Math.atan2(sim.vx, -sim.vz), err = U.wrap(want - (vy * 0.45 + sim.yaw * 0.55));
      out.turn = U.clamp(err * 5, -1, 1); if (Math.abs(out.turn) < 0.06) out.turn = 0;
      out.tuck = Math.abs(err) < 0.1 && sp < 27 && !(kick && s > kick.start - 12); out.brake = Math.abs(err) > 0.5 && sp > 14;
      if (kick && s > kick.lip - 1.1 && this.jumped !== kick.gate) { this.jumped = kick.gate; out.jump = true; this.plan = PLAN[this.k++ % PLAN.length]; } else if (!kick) this.plan = null;
      return out;
    }
  };
})();
