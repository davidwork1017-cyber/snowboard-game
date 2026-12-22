/* ============================================================
 * player.js —— 单板滑雪者模型 + 街机式物理
 * 坐标约定：前进方向为 -Z；heading 为行进方向偏航；
 * boardYaw 为板身朝向（空中可独立转体，落地用它判定姿态）。
 * ============================================================ */
(function () {
  'use strict';
  const C = SB.CFG;

  /* ---------------- 拼装滑雪者（基础几何体，配色鲜明） ---------------- */
  function buildRider() {
    const root = new THREE.Group();
    const carve = new THREE.Group();   // 压弯侧倾
    const flipPivot = new THREE.Group(); // 空翻
    const spinPivot = new THREE.Group(); // 转体
    root.add(carve); carve.add(flipPivot); flipPivot.add(spinPivot);

    const mat = (color, rough = 0.7, metal = 0.05) =>
      new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

    const boardMat = mat(0xffd23f, 0.35, 0.15);
    const boardEdgeMat = mat(0x1b2436, 0.5);
    const jacketMat = mat(0xff3b5c, 0.62);
    const jacketDark = mat(0xc81e3d, 0.7);
    const pantsMat = mat(0x22304d, 0.8);
    const helmetMat = mat(0x22d3ee, 0.35, 0.15);
    const darkMat = mat(0x141a26, 0.6);
    const gloveMat = mat(0x101725, 0.75);
    const lensMat = new THREE.MeshStandardMaterial({
      color: 0x0b1626, roughness: 0.12, metalness: 0.85
    });

    // —— 单板（长轴沿 Z） ——
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.07, 1.66), boardMat);
    board.position.y = 0.06;
    spinPivot.add(board);

    // 板底深色边
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.03, 1.7), boardEdgeMat);
    edge.position.y = 0.025;
    spinPivot.add(edge);

    // 板面装饰条
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.012, 0.5), mat(0xff7a18, 0.5));
    stripe.position.set(0, 0.1, 0);
    spinPivot.add(stripe);

    // 固定器 + 靴子（外八站姿）
    const boots = [];
    for (const z of [-0.42, 0.42]) {
      const bind = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.28), darkMat);
      bind.position.set(0, 0.13, z);
      spinPivot.add(bind);

      const bootGroup = new THREE.Group();
      bootGroup.position.set(0, 0.2, z);
      bootGroup.rotation.y = z < 0 ? 0.18 : -0.18; // 鸭式站姿
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.34), darkMat);
      boot.position.y = 0.06;
      bootGroup.add(boot);
      spinPivot.add(bootGroup);
      boots.push(bootGroup);
    }

    // —— 腿（胶囊） ——
    const legGeo = new THREE.CapsuleGeometry(0.095, 0.42, 4, 8);
    const legF = new THREE.Mesh(legGeo, pantsMat);
    legF.position.set(0, 0.5, -0.34);
    legF.rotation.x = -0.12;
    spinPivot.add(legF);
    const legB = new THREE.Mesh(legGeo, pantsMat);
    legB.position.set(0, 0.5, 0.34);
    legB.rotation.x = 0.12;
    spinPivot.add(legB);

    // 胯部
    const hip = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.22, 0.34), pantsMat);
    hip.position.y = 0.84;
    spinPivot.add(hip);

    // —— 上半身（蹲伏时整体前倾下沉） ——
    const upper = new THREE.Group();
    upper.position.y = 0.86;
    spinPivot.add(upper);

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.34, 4, 10), jacketMat);
    torso.position.y = 0.28;
    torso.scale.set(1.15, 1, 0.82);
    upper.add(torso);

    // 外套下摆 / 拉链
    const hem = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.3), jacketDark);
    hem.position.y = 0.06;
    upper.add(hem);
    const zip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.42, 0.02), mat(0xffe08a, 0.5));
    zip.position.set(0, 0.3, -0.185);
    upper.add(zip);

    // 小背包
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.16), mat(0x19c3d6, 0.6));
    pack.position.set(0, 0.32, 0.2);
    upper.add(pack);

    // —— 手臂 ——
    const armGeo = new THREE.CapsuleGeometry(0.07, 0.34, 4, 8);
    const armL = new THREE.Mesh(armGeo, jacketMat);
    armL.position.set(-0.29, 0.3, 0);
    armL.rotation.z = 0.42;
    upper.add(armL);
    const armR = new THREE.Mesh(armGeo, jacketMat);
    armR.position.set(0.29, 0.3, 0);
    armR.rotation.z = -0.42;
    upper.add(armR);

    const gloveL = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), gloveMat);
    gloveL.position.set(-0.4, 0.06, -0.02);
    upper.add(gloveL);
    const gloveR = gloveL.clone();
    gloveR.position.x = 0.4;
    upper.add(gloveR);

    // —— 头 / 头盔 / 护目镜 ——
    const head = new THREE.Group();
    head.position.y = 0.72;
    upper.add(head);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.12, 8), mat(0xe8b58e, 0.8));
    neck.position.y = -0.06;
    head.add(neck);

    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.175, 18, 14), helmetMat);
    helmet.position.y = 0.1;
    helmet.scale.set(1, 0.95, 1.05);
    head.add(helmet);

    // 头盔条纹
    const hStripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.3), mat(0x0e7490, 0.5));
    hStripe.position.set(0, 0.24, 0.02);
    head.add(hStripe);

    // 护目镜（朝向 -Z 前方）
    const goggle = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.1, 0.09), lensMat);
    goggle.position.set(0, 0.11, -0.145);
    head.add(goggle);
    const goggleFrame = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.125, 0.05), darkMat);
    goggleFrame.position.set(0, 0.11, -0.12);
    head.add(goggleFrame);
    // 重新把镜片放前面
    goggle.position.z = -0.155;

    root.traverse(o => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; }
    });

    return {
      root, carve, flipPivot, spinPivot, upper,
      armL, armR, legF, legB, head
    };
  }

  /* ---------------- 玩家状态 ---------------- */
  function createPlayer(scene) {
    const rig = buildRider();
    scene.add(rig.root);

    const P = {
      rig,
      x: 0, z: -2, y: 0,
      heading: 0, boardYaw: 0,
      speed: C.START_SPEED,
      vy: 0,
      grounded: true,
      airSpin: 0, airFlip: 0,
      crouchAmt: 0, leanAmt: 0,
      crashT: -1,          // -1 表示未摔倒；>=0 为摔倒计时
      crashDir: 1,
      invuln: 0,
      maxSpeed: 0,
      prevX: 0, prevZ: 0,
      rampCooldown: {},    // 跳台触发记录
      distance: 0
    };

    P.reset = function () {
      const d = 2;
      P.x = SB.centerX(d);
      P.z = -d;
      P.y = SB.heightAt(d, 0);
      P.heading = SB.centerYaw(d);
      P.boardYaw = P.heading;
      P.speed = C.START_SPEED;
      P.vy = 0;
      P.grounded = true;
      P.airSpin = 0; P.airFlip = 0;
      P.crouchAmt = 0; P.leanAmt = 0;
      P.crashT = -1; P.invuln = 0;
      P.maxSpeed = 0;
      P.prevX = P.x; P.prevZ = P.z;
      P.rampCooldown = {};
      P.distance = 0;
      syncMesh(0.016, P, { left: false, right: false, crouch: false, brake: false });
    };

    P.startCrash = function (dir) {
      if (P.crashT >= 0) return;
      P.crashT = 0;
      P.crashDir = dir || (Math.random() < 0.5 ? -1 : 1);
      P.speed = Math.max(P.speed * 0.35, 4);
    };

    /* ---------- 物理推进（含子步防止高速穿透） ---------- */
    P.update = function (dt, input, hooks) {
      P.prevX = P.x; P.prevZ = P.z;
      if (P.invuln > 0) P.invuln -= dt;

      // 摔倒中：只滑行，不响应转向
      if (P.crashT >= 0) {
        P.crashT += dt;
        P.speed = Math.max(0, P.speed - (5.5 + 2.2 * P.speed / 20) * dt);
        P.x += Math.sin(P.heading) * P.speed * dt;
        P.z += -Math.cos(P.heading) * P.speed * dt;
        const d = -P.z;
        P.y = SB.heightAt(d, P.x - SB.centerX(d));
        // 按空格可快速起身
        if (input.jumpPressed && P.crashT > 0.35) {
          P.crashT = -1;
          P.invuln = 1.0;
          P.speed = Math.max(P.speed, 5);
          P.boardYaw = P.heading;
          if (hooks && hooks.onRecover) hooks.onRecover();
        } else if (P.crashT >= C.CRASH_SLIDE_TIME) {
          P.crashT = -1;
          P.invuln = 1.2;
          P.speed = Math.max(P.speed, 5);
          P.boardYaw = P.heading;
          if (hooks && hooks.onRecover) hooks.onRecover();
        }
        P.maxSpeed = Math.max(P.maxSpeed, P.speed);
        syncMesh(dt, P, input);
        return;
      }

      // 跳跃（边沿触发）
      if (input.jumpPressed && P.grounded) {
        P.vy = C.JUMP_V;
        P.grounded = false;
        P.airSpin = 0; P.airFlip = 0;
        if (hooks && hooks.onJump) hooks.onJump();
      }

      // 子步积分
      const steps = 2;
      const h = dt / steps;
      let landed = null;
      for (let s = 0; s < steps; s++) {
        if (P.grounded) stepGround(h, input, hooks, P);
        else stepAir(h, input, hooks, P, (info) => { landed = info; });
      }

      // 落地处理（在最后一个子步产生）
      if (landed) handleLanding(P, landed, hooks);

      // 里程 / 最高速度
      const dNow = -P.z;
      P.distance = Math.max(P.distance, dNow);
      const kmh = P.speed * 3.6;
      if (kmh > P.maxSpeed) P.maxSpeed = kmh;

      syncMesh(dt, P, input);
      return landed;
    };

    /* ---------- 地面子步 ---------- */
    function stepGround(dt, input, hooks, P) {
      const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      const d = -P.z;
      const u = P.x - SB.centerX(d);
      const hHere = SB.heightAt(d, u);

      // 沿行进方向求坡度（下坡为正）
      const fx = Math.sin(P.heading), fz = -Math.cos(P.heading);
      const ahead = 2.2;
      const hAhead = SB.groundHeight(P.x + fx * ahead, P.z + fz * ahead);
      const grade = (hHere - hAhead) / ahead;
      const sinSlope = grade / Math.sqrt(1 + grade * grade);

      // 重力沿坡加速
      P.speed += C.GRAVITY * sinSlope * dt;

      // 蹲伏 / 刹车 / 阻力
      const crouchTarget = input.crouch ? 1 : 0;
      P.crouchAmt = SB.damp(P.crouchAmt, crouchTarget, 10, dt);
      const dragScale = SB.lerp(1, C.CROUCH_DRAG_SCALE, P.crouchAmt);
      P.speed -= C.DRAG_K * dragScale * P.speed * P.speed * dt;
      P.speed -= C.ROLL_FRICTION * dt;

      if (input.brake) P.speed -= C.BRAKE_DECEL * dt;

      const offTrack = Math.abs(u) > C.TRACK_HALF_WIDTH;
      if (offTrack) {
        // 深雪阻力随速度增大；低速时阻力明显小于重力，保证能蠕行回到雪道
        P.speed -= (C.OFFTRACK_DRAG_BASE + C.OFFTRACK_DRAG_K * P.speed * P.speed) * dt;
        if (P.speed > C.OFFTRACK_SPEED_CAP) P.speed = SB.damp(P.speed, C.OFFTRACK_SPEED_CAP, 3, dt);
      }

      const maxSpeed = SB.lerp(C.MAX_SPEED, C.CROUCH_MAX_SPEED, P.crouchAmt);
      P.speed = SB.clamp(P.speed, 0, maxSpeed);

      // 转向权限随速度变化，高速略钝，蹲伏更钝；低速保留保底权限，避免原地无法转向
      let auth = SB.clamp((P.speed - C.STEER_SPEED_MIN) / (C.STEER_SPEED_FULL - C.STEER_SPEED_MIN), 0, 1);
      if (P.speed < 8) auth = Math.max(auth, 0.3);
      const hsFactor = SB.lerp(1, C.STEER_HIGH_SPEED_FACTOR, SB.clamp((P.speed - 22) / 14, 0, 1));
      const turnScale = SB.lerp(1, C.CROUCH_TURN_SCALE, P.crouchAmt);
      P.heading += steer * C.STEER_RATE * auth * hsFactor * turnScale * dt;

      // 近乎停住时，朝前方中心线方向回正（兼顾下坡与回到雪道），防止卡死
      if (P.speed < 2.2) {
        const ad = d + 14;
        const tx = SB.centerX(ad);
        const tz = -ad;
        const recoverYaw = Math.atan2(tx - P.x, -(tz - P.z));
        P.heading += SB.wrapAngle(recoverYaw - P.heading) * Math.min(1, dt * 1.6);
      }

      // 板身贴合行进方向：高速急转时贴合变慢，形成轻微侧滑/搓雪姿态（配合雪雾）
      const slip = Math.abs(steer) * auth;
      const alignLambda = SB.lerp(16, 7.5, slip);
      const align = 1 - Math.exp(-alignLambda * dt);
      P.boardYaw += SB.wrapAngle(P.heading - P.boardYaw) * align;

      // 积分位移
      P.x += Math.sin(P.heading) * P.speed * dt;
      P.z += -Math.cos(P.heading) * P.speed * dt;

      // 贴合地形
      const d2 = -P.z;
      const u2 = P.x - SB.centerX(d2);
      P.y = SB.heightAt(d2, u2);

      // 跳台起跳沿触发
      for (const r of SB.RAMPS) {
        if (P.rampCooldown[r.lipD]) continue;
        const du = Math.abs(u2 - r.u);
        if (d < r.lipD && d2 >= r.lipD && du < r.width * 1.15 && P.speed > 7) {
          P.vy = C.RAMP_LAUNCH_BASE + P.speed * C.RAMP_LAUNCH_SPEED_K;
          P.grounded = false;
          P.airSpin = 0; P.airFlip = 0;
          P.rampCooldown[r.lipD] = true;
          if (hooks && hooks.onRamp) hooks.onRamp();
          break;
        }
      }
    }

    /* ---------- 空中子步 ---------- */
    function stepAir(dt, input, hooks, P, landCb) {
      const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      const flipDir = (input.w ? -1 : 0) + (input.s ? 1 : 0); // W 前空翻(负向)，S 后空翻

      // 空中方向轻微修正；A/D 直接转板（spin）
      P.heading += steer * C.AIR_STEER_RATE * dt;
      P.boardYaw += steer * C.SPIN_RATE * dt;
      P.airSpin += steer * C.SPIN_RATE * dt;
      P.airFlip += flipDir * C.FLIP_RATE * dt;

      // 重力
      P.vy -= C.GRAVITY * dt;
      P.y += P.vy * dt;

      // 水平位移（空中阻力很小）
      P.speed -= C.DRAG_K * 0.3 * P.speed * P.speed * dt;
      P.x += Math.sin(P.heading) * P.speed * dt;
      P.z += -Math.cos(P.heading) * P.speed * dt;

      const d = -P.z;
      const u = P.x - SB.centerX(d);
      const groundY = SB.heightAt(d, u);

      if (P.y <= groundY && P.vy < 0) {
        P.y = groundY;
        landCb({ x: P.x, z: P.z, y: groundY });
      }
    }

    /* ---------- 落地判定 + 特技计分 ---------- */
    function handleLanding(P, info, hooks) {
      P.grounded = true;
      P.vy = 0;

      const alignErr = SB.axisAngle(P.boardYaw, P.heading);
      // 空翻残角（到最近整圈的距离）
      const fm = ((P.airFlip % SB.TAU) + SB.TAU) % SB.TAU;
      const flipErr = Math.min(fm, SB.TAU - fm);

      const crash = alignErr > C.LANDING_MAX_ANGLE || flipErr > C.FLIP_TOLERANCE;
      if (crash) {
        P.startCrash(alignErr > C.LANDING_MAX_ANGLE ? (P.airSpin >= 0 ? 1 : -1) : 1);
        if (hooks && hooks.onCrash) hooks.onCrash('landing', { alignErr, flipErr });
        if (hooks && hooks.onLand) hooks.onLand({ crashed: true });
        return;
      }

      // 转体度数：按最近 180° 档计分
      const spinDegAbs = Math.abs(P.airSpin) * 180 / Math.PI;
      let spinBucket = Math.round(spinDegAbs / 180) * 180;
      if (spinBucket < 180 || spinDegAbs < 120) spinBucket = 0;
      const spinPts = spinBucket > 0 ? (spinBucket / 180) * C.TRICK_SPIN_BASE : 0;

      const flipCount = Math.round(Math.abs(P.airFlip) / SB.TAU);
      const flipPts = flipCount >= 1 ? flipCount * C.TRICK_FLIP_SCORE : 0;

      const result = {
        crashed: false,
        spinDeg: spinBucket, spinPts,
        flipCount, flipPts,
        totalPts: spinPts + flipPts
      };
      if (hooks && hooks.onLand) hooks.onLand(result);
    }

    /* ---------- 视觉同步：姿态 / 蹲伏 / 压弯 / 摔倒 ---------- */
    function syncMesh(dt, P, input) {
      const rig = P.rig;
      rig.root.position.set(P.x, P.y, P.z);
      rig.root.rotation.y = P.heading;

      const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      const auth = SB.clamp((P.speed - C.STEER_SPEED_MIN) / (C.STEER_SPEED_FULL - C.STEER_SPEED_MIN), 0, 1);

      if (P.crashT >= 0) {
        // 摔倒：整体侧翻倒地 + 轻微弹动
        const fall = SB.clamp(P.crashT / 0.45, 0, 1);
        const ease = 1 - Math.pow(1 - fall, 3);
        rig.carve.rotation.z = P.crashDir * 1.45 * ease;
        rig.flipPivot.rotation.x = 0.5 * Math.sin(fall * Math.PI) * P.crashDir;
        rig.spinPivot.rotation.y = 0;
        rig.root.position.y = P.y - 0.22 * ease;
        rig.upper.rotation.x = 0.5 * ease;
        return;
      }

      // 压弯倾斜（向右转向时顶部倒向 +X => rotation.z 为负）
      const leanTarget = -steer * 0.42 * auth * (P.grounded ? 1 : 0.35);
      P.leanAmt = SB.damp(P.leanAmt, leanTarget, 9, dt);
      rig.carve.rotation.z = P.leanAmt;

      // 空中空翻角 / 地面回正
      if (!P.grounded) {
        rig.flipPivot.rotation.x = P.airFlip;
      } else {
        rig.flipPivot.rotation.x = SB.damp(rig.flipPivot.rotation.x, 0, 12, dt);
      }

      // 转体偏航偏移
      rig.spinPivot.rotation.y = SB.wrapAngle(P.boardYaw - P.heading);

      // 蹲伏姿态：上半身前倾下沉、腿部弯曲；空中额外收腿
      const c = P.crouchAmt;
      const tuck = P.grounded ? 0 : 1;
      rig.upper.position.y = 0.86 - 0.16 * c - 0.05 * tuck;
      rig.upper.rotation.x = 0.38 * c + 0.22 * tuck;
      rig.legF.rotation.x = -0.12 - 0.5 * c - 0.75 * tuck;
      rig.legB.rotation.x = 0.12 + 0.5 * c + 0.75 * tuck;
      rig.legF.position.y = 0.5 + 0.12 * tuck;
      rig.legB.position.y = 0.5 + 0.12 * tuck;

      // 手臂随转向/速度摆动保持平衡
      const swing = Math.sin(performance.now() * 0.006) * 0.06 * SB.clamp(P.speed / 20, 0, 1);
      rig.armL.rotation.z = 0.42 + steer * 0.22 + swing;
      rig.armR.rotation.z = -0.42 + steer * 0.22 - swing;
    }

    P.syncMesh = function (dt, input) { syncMesh(dt, P, input); };

    P.reset();
    return P;
  }

  SB.createPlayer = createPlayer;
})();
