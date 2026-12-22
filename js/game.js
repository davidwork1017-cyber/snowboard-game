/* ============================================================
 * game.js —— 雪道疾驰主程序
 * 负责：渲染器/灯光/相机、输入、状态机、旗门/碰撞/终点判定、
 *       HUD、小地图、Demo 自动驾驶、主循环与调试钩子。
 * ============================================================ */
(function () {
  'use strict';
  const C = SB.CFG;
  const $ = (id) => document.getElementById(id);

  /* ================= 渲染器 / 场景 / 相机 ================= */
  const container = $('game-container');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    container.innerHTML = '<div style="color:#123;font:16px sans-serif;padding:40px">当前浏览器无法初始化 WebGL，请使用较新的 Chrome/Chromium。</div>';
    throw e;
  }
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xdcebf6, 90, 430);

  const camera = new THREE.PerspectiveCamera(C.FOV_BASE, window.innerWidth / window.innerHeight, 0.1, 2000);
  camera.position.set(0, 6, 12);

  // 半球光 + 跟随玩家的平行光阴影
  const hemi = new THREE.HemisphereLight(0xd4e8ff, 0xe9f0f6, 0.95);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1da, 2.35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 190;
  const SR = C.SHADOW_RANGE;
  sun.shadow.camera.left = -SR;
  sun.shadow.camera.right = SR;
  sun.shadow.camera.top = SR;
  sun.shadow.camera.bottom = -SR;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  scene.add(sun.target);
  const SUN_OFFSET = new THREE.Vector3(40, 60, 28);

  /* ================= 世界 / 玩家 / 特效 / 音效 ================= */
  SB.World.init(scene, renderer);
  const player = SB.createPlayer(scene);
  const spray = SB.FX.createSpray(scene);
  const snowfall = SB.FX.createSnowfall(scene);
  const audio = new SB.SoundFX();

  const gates = SB.World.gates;
  const colliders = SB.World.colliders;

  /* ================= 游戏状态与计分 ================= */
  const state = {
    mode: 'menu',            // menu | playing | paused | finished
    elapsed: 0,
    distanceScore: 0,
    gateScore: 0,
    trickScore: 0,
    crashPenalty: 0,
    gatesPassed: 0,
    combo: 0,
    crashes: 0,
    finishTime: 0
  };

  const totalScore = () =>
    state.distanceScore + state.gateScore + state.trickScore - state.crashPenalty;

  function resetRunData() {
    state.elapsed = 0;
    state.distanceScore = 0;
    state.gateScore = 0;
    state.trickScore = 0;
    state.crashPenalty = 0;
    state.gatesPassed = 0;
    state.combo = 0;
    state.crashes = 0;
    state.finishTime = 0;
  }

  /* ================= DOM 引用 ================= */
  const ui = {
    hud: $('hud'),
    speed: $('speed-value'),
    score: $('score-value'),
    time: $('time-value'),
    gate: $('gate-value'),
    gateTotal: $('gate-total'),
    combo: $('combo-value'),
    crash: $('crash-value'),
    toastLayer: $('toast-layer'),
    warning: $('warning'),
    fill: $('progress-fill'),
    pct: $('progress-percent'),
    playerDot: $('progress-player'),
    minimap: $('minimap'),
    muteBtn: $('mute-btn'),
    startScreen: $('start-screen'),
    pauseScreen: $('pause-screen'),
    finishScreen: $('finish-screen'),
    startBtn: $('start-btn'),
    resumeBtn: $('resume-btn'),
    restartPause: $('restart-btn-pause'),
    againBtn: $('again-btn'),
    bestLine: $('best-line'),
    newRecord: $('new-record'),
    damageFlash: $('damage-flash')
  };
  ui.gateTotal.textContent = String(C.GATE_COUNT);

  /* ================= 提示气泡 ================= */
  function toast(text, kind) {
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = text;
    ui.toastLayer.appendChild(el);
    // 动画结束后移除
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 1600);
    // 最多保留 4 条
    while (ui.toastLayer.children.length > 4) {
      ui.toastLayer.removeChild(ui.toastLayer.firstChild);
    }
  }

  let flashTimer = 0;
  function damageFlash() {
    ui.damageFlash.classList.add('on');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => ui.damageFlash.classList.remove('on'), 180);
  }

  /* ================= 输入 ================= */
  const input = { left: false, right: false, crouch: false, brake: false, w: false, s: false, jumpPressed: false };

  function setKey(code, down) {
    switch (code) {
      case 'ArrowLeft': case 'KeyA': input.left = down; return true;
      case 'ArrowRight': case 'KeyD': input.right = down; return true;
      case 'ArrowUp': case 'KeyW': input.crouch = down; input.w = down; return true;
      case 'ArrowDown': case 'KeyS': input.brake = down; input.s = down; return true;
      default: return false;
    }
  }

  window.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;

    // 菜单下空格/回车开始
    if (state.mode === 'menu' && (e.code === 'Space' || e.code === 'Enter')) {
      startRun();
      return;
    }
    if (e.code === 'Space') {
      // 仅在滑行中缓存跳跃；菜单的开始已在上面处理
      if (state.mode === 'playing') input.jumpPressed = true;
      audio.init();
    }
    if (e.code === 'KeyR') { restartRun(); return; }
    if (e.code === 'KeyP' || e.code === 'Escape') { togglePause(); return; }
    if (e.code === 'KeyM') { toggleMute(); return; }
    if (setKey(e.code, true)) audio.init();
  });

  window.addEventListener('keyup', (e) => { setKey(e.code, false); });

  // 失焦自动暂停，避免回来时已经撞树
  window.addEventListener('blur', () => {
    if (state.mode === 'playing') togglePause(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.mode === 'playing') togglePause(true);
  });

  // 触屏按钮
  document.querySelectorAll('.tbtn[data-key]').forEach((btn) => {
    const key = btn.dataset.key;
    const press = (e) => {
      e.preventDefault();
      audio.init();
      if (key === 'left') input.left = true;
      else if (key === 'right') input.right = true;
      else if (key === 'crouch') { input.crouch = true; input.w = true; }
      else if (key === 'brake') { input.brake = true; input.s = true; }
      else if (key === 'jump') input.jumpPressed = true;
    };
    const release = (e) => {
      e.preventDefault();
      if (key === 'left') input.left = false;
      else if (key === 'right') input.right = false;
      else if (key === 'crouch') { input.crouch = false; input.w = false; }
      else if (key === 'brake') { input.brake = false; input.s = false; }
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
  });

  // 触屏设备显示触控按钮
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
    $('touch-controls').classList.remove('hidden');
  }

  /* ================= 按钮 ================= */
  function startRun() {
    audio.init();
    // 让按钮失焦，避免空格/回车再次触发焦点按钮
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    resetRunData();
    SB.World.resetGates();
    player.reset();
    snapCamera();
    state.mode = 'playing';
    ui.startScreen.classList.add('hidden');
    ui.finishScreen.classList.add('hidden');
    ui.pauseScreen.classList.add('hidden');
    ui.hud.classList.remove('hidden');
    input.jumpPressed = false;
  }

  function restartRun() {
    if (state.mode === 'menu') { startRun(); return; }
    startRun();
    toast('重新出发！', 'good');
  }

  function togglePause(force) {
    if (state.mode === 'playing' || force === true && state.mode === 'paused') {
      // 仅 playing -> paused（force 用于失焦）
      if (state.mode !== 'playing') return;
      state.mode = 'paused';
      ui.pauseScreen.classList.remove('hidden');
    } else if (state.mode === 'paused' && force !== true) {
      state.mode = 'playing';
      ui.pauseScreen.classList.add('hidden');
      lastFrame = performance.now();
    }
  }

  function toggleMute() {
    audio.init();
    audio.setMuted(!audio.muted);
    ui.muteBtn.textContent = audio.muted ? '🔇' : '🔊';
  }

  ui.startBtn.addEventListener('click', startRun);
  ui.resumeBtn.addEventListener('click', () => togglePause());
  ui.restartPause.addEventListener('click', restartRun);
  ui.againBtn.addEventListener('click', startRun);
  ui.muteBtn.addEventListener('click', toggleMute);
  ui.muteBtn.textContent = audio.muted ? '🔇' : '🔊';

  // 开始界面展示最佳成绩
  (function showBest() {
    const b = SB.loadBest();
    if (b) {
      ui.bestLine.textContent = `历史最佳：${b.score} 分 · 用时 ${SB.formatTime(b.time)} · 最高 ${Math.round(b.maxSpeed)} km/h`;
    }
  })();

  /* ================= 相机 ================= */
  const camLook = new THREE.Vector3();
  function snapCamera() {
    const f = new THREE.Vector3(Math.sin(player.heading), 0, -Math.cos(player.heading));
    camera.position.set(
      player.x - f.x * C.CAM_DIST,
      player.y + C.CAM_HEIGHT,
      player.z - f.z * C.CAM_DIST
    );
    camLook.set(player.x + f.x * 7, player.y + 1.4, player.z + f.z * 7);
    camera.lookAt(camLook);
    camera.fov = C.FOV_BASE;
    camera.updateProjectionMatrix();
  }

  function updateCamera(dt, steer) {
    const f = new THREE.Vector3(Math.sin(player.heading), 0, -Math.cos(player.heading));
    const desired = new THREE.Vector3(
      player.x - f.x * C.CAM_DIST,
      player.y + C.CAM_HEIGHT,
      player.z - f.z * C.CAM_DIST
    );
    // 相机不要钻进雪面
    const minY = SB.groundHeight(desired.x, desired.z) + 1.3;
    if (desired.y < minY) desired.y = minY;

    const k = 1 - Math.exp(-C.CAM_LERP * dt);
    camera.position.lerp(desired, k);

    const lookTarget = new THREE.Vector3(
      player.x + f.x * 7.5,
      player.y + 1.5,
      player.z + f.z * 7.5
    );
    camLook.lerp(lookTarget, 1 - Math.exp(-8 * dt));
    camera.lookAt(camLook);
    camera.rotateZ(-steer * 0.028); // 转弯轻微侧倾

    // 速度感 FOV
    const speed01 = SB.clamp(player.speed / C.CROUCH_MAX_SPEED, 0, 1);
    const targetFov = C.FOV_BASE + speed01 * (C.FOV_MAX - C.FOV_BASE) + player.crouchAmt * 3;
    camera.fov = SB.damp(camera.fov, targetFov, 5, dt);
    camera.updateProjectionMatrix();
  }

  // 菜单时的缓慢环绕展示
  function updateMenuCamera(now) {
    const t = now * 0.00012;
    const r = 9.5;
    camera.position.set(
      player.x + Math.sin(t) * r,
      player.y + 4.2 + Math.sin(now * 0.0003) * 0.4,
      player.z + Math.cos(t) * r
    );
    camera.lookAt(player.x, player.y + 1.1, player.z);
  }

  /* ================= 灯光跟随 ================= */
  function updateSun() {
    sun.position.set(player.x + SUN_OFFSET.x, player.y + SUN_OFFSET.y, player.z + SUN_OFFSET.z);
    sun.target.position.set(player.x, player.y, player.z);
    sun.target.updateMatrixWorld();
  }

  /* ================= 旗门判定 ================= */
  function checkGates(prevX, prevZ) {
    const d = -player.z;
    const prevD = -prevZ;
    const u = player.x - SB.centerX(d);
    const prevU = prevX - SB.centerX(prevD);

    for (const g of gates) {
      if (g.passed || g.missed) continue;
      if (prevD < g.d && d >= g.d) {
        const span = d - prevD;
        const frac = span > 1e-6 ? SB.clamp((g.d - prevD) / span, 0, 1) : 1;
        const uCross = prevU + (u - prevU) * frac;
        if (Math.abs(uCross - g.u) <= C.GATE_HALF_WIDTH - 0.25) {
          passGate(g);
        } else {
          missGate(g);
        }
      }
    }
  }

  function passGate(g) {
    g.passed = true;
    state.gatesPassed++;
    state.combo++;
    const pts = C.GATE_BASE_SCORE + (state.combo - 1) * C.GATE_COMBO_BONUS;
    state.gateScore += pts;
    SB.World.setGateVisual(g, 'passed');
    toast(`旗门 ${g.index + 1} 通过 +${pts}${state.combo > 1 ? '　连击 x' + state.combo : ''}`, 'gate');
    audio.gate(state.combo);
  }

  function missGate(g) {
    g.missed = true;
    state.combo = 0;
    SB.World.setGateVisual(g, 'missed');
    toast(`漏过旗门 ${g.index + 1}`, 'warn');
    audio.miss();
  }

  /* ================= 障碍碰撞（点到线段距离，防高速穿透） ================= */
  function checkCollisions(prevX, prevZ) {
    if (player.invuln > 0 || player.crashT >= 0) return;
    const px = player.x, pz = player.z;
    for (const c of colliders) {
      const dx = px - prevX, dz = pz - prevZ;
      const l2 = dx * dx + dz * dz;
      let t = l2 > 1e-8 ? ((c.x - prevX) * dx + (c.z - prevZ) * dz) / l2 : 0;
      t = SB.clamp(t, 0, 1);
      const cx = prevX + dx * t, cz = prevZ + dz * t;
      const dist = Math.hypot(c.x - cx, c.z - cz);
      const hitR = c.r + 0.42;
      if (dist < hitR) {
        // 岩石可以靠足够高的跳跃越过
        if (c.type === 'rock' && !player.grounded) {
          const gy = SB.groundHeight(px, pz);
          if (player.y - gy > 0.9) continue;
        }
        const dir = (px - c.x) * Math.cos(player.heading) - (pz - c.z) * Math.sin(player.heading) >= 0 ? 1 : -1;
        player.startCrash(dir);
        registerCrash(c.type === 'tree' ? '撞上松树！' : '撞上岩石！');
        break;
      }
    }
  }

  function registerCrash(reason) {
    state.crashes++;
    state.crashPenalty += C.CRASH_PENALTY;
    state.combo = 0;
    damageFlash();
    toast(`${reason}　-${C.CRASH_PENALTY}`, 'warn');
    audio.crash();
    spray.burst(player.x, player.y + 0.2, player.z, 1.4);
  }

  /* ================= 玩家事件钩子 ================= */
  const hooks = {
    onJump() { audio.jump(); },
    onRamp() { audio.ramp(); spray.burst(player.x, player.y + 0.2, player.z, 0.7); },
    onLand(info) {
      if (info.crashed) return; // 摔倒走 onCrash
      if (info.totalPts > 0) {
        state.trickScore += info.totalPts;
        const parts = [];
        if (info.spinDeg > 0) parts.push(`${info.spinDeg}° 转体`);
        if (info.flipCount > 0) parts.push(`${info.flipCount * 360}° 空翻`);
        toast(`${parts.join(' + ')} +${info.totalPts}`, 'trick');
        audio.trick();
        spray.burst(player.x, player.y + 0.15, player.z, 1.1);
      } else {
        spray.burst(player.x, player.y + 0.1, player.z, 0.45);
      }
    },
    onCrash(reason) {
      registerCrash(reason === 'landing' ? '落地姿态失控摔倒！' : '摔倒！');
    },
    onRecover() {
      toast('起身继续！', 'good');
    }
  };

  /* ================= 终点 / 结算 ================= */
  let finished = false;
  function finishRun() {
    if (state.mode === 'finished') return;
    state.mode = 'finished';
    state.finishTime = state.elapsed;
    finished = true;
    audio.finish();

    const score = totalScore();
    const best = SB.loadBest();
    const isRecord = !best || score > best.score;
    if (isRecord) {
      SB.saveBest({
        score, time: state.finishTime, maxSpeed: player.maxSpeed,
        gates: state.gatesPassed, date: new Date().toISOString()
      });
    }

    $('result-score').textContent = String(score);
    $('result-time').textContent = SB.formatTime(state.finishTime);
    $('result-maxspeed').textContent = Math.round(player.maxSpeed) + ' km/h';
    $('result-gates').textContent = `${state.gatesPassed} / ${C.GATE_COUNT}`;
    $('result-tricks').textContent = String(state.trickScore);
    $('result-crashes').textContent = String(state.crashes);
    $('result-distance').textContent = String(state.distanceScore);
    $('result-penalty').textContent = state.crashPenalty > 0 ? '-' + state.crashPenalty : '0';
    ui.newRecord.classList.toggle('hidden', !isRecord);
    $('result-best').textContent = isRecord ? '新的最佳成绩已保存' :
      (best ? `历史最佳 ${best.score} 分` : '');

    ui.finishScreen.classList.remove('hidden');
    spray.burst(player.x, player.y + 0.5, player.z, 1.8);
  }
  // 调试/验证钩子：固定步长同步推进模拟（无头软渲染帧率低时用于确定性截图）
  window.__sbDebug = {
    finish: finishRun,
    restart: restartRun,
    get state() { return state.mode; },
    player,
    stats() {
      return {
        mode: state.mode, score: totalScore(),
        distanceScore: state.distanceScore, gateScore: state.gateScore,
        trickScore: state.trickScore, crashPenalty: state.crashPenalty,
        gatesPassed: state.gatesPassed, combo: state.combo, crashes: state.crashes,
        elapsed: state.elapsed
      };
    },
    advance(seconds, step) {
      const h = step || 1 / 60;
      let t = 0;
      while (t < seconds && state.mode === 'playing') {
        simulate(h);
        t += h;
      }
      return {
        state: state.mode,
        d: Math.round(-player.z),
        speedKmh: Math.round(player.speed * 3.6),
        gates: state.gatesPassed,
        crashes: state.crashes,
        elapsed: +state.elapsed.toFixed(1),
        score: totalScore()
      };
    }
  };

  /* ================= Demo 自动驾驶（?demo=1） ================= */
  const demo = { jumpTimer: 1.2, stallT: 0 };
  function demoControl(dt) {
    const d = -player.z;
    const u = player.x - SB.centerX(d);

    // 空中不打方向：A/D 在空中会转板，Demo 不做特技，避免落地姿态失控
    if (!player.grounded) {
      input.left = false; input.right = false;
      input.crouch = false; input.w = false; input.brake = false;
      return;
    }

    // 停滞自救：速度过低时松开刹车，朝前方中心线转向（物理层也有回正辅助）
    if (player.speed < 2.5) {
      demo.stallT += dt;
      input.brake = false;
      input.crouch = false;
      const sd = d + 12;
      const recoverYaw = Math.atan2(SB.centerX(sd) - player.x, -( -sd - player.z));
      const err0 = SB.wrapAngle(recoverYaw - player.heading);
      input.left = err0 < -0.1;
      input.right = err0 > 0.1;
      return;
    }
    demo.stallT = 0;

    let targetU = 0;
    // 边界回拉：离中心太远时优先回到雪道
    if (Math.abs(u) > 10.5) targetU = SB.clamp(-u * 0.35, -8, 8);

    // 找前方最近的未通过门
    let nextGate = null;
    for (const g of gates) {
      if (g.d > d - 4 && !g.passed && !g.missed) { nextGate = g; break; }
    }
    if (nextGate && nextGate.d - d < 170 && Math.abs(u) <= 10.5) targetU = nextGate.u;

    // 障碍物规避：提前扫描前方 2~30m，取最近威胁，目标点直接落在障碍另一侧
    let threat = null;
    for (const c of colliders) {
      const dx = c.x - player.x, dz = c.z - player.z;
      const fwd = dx * Math.sin(player.heading) - dz * Math.cos(player.heading);
      const lat = dx * Math.cos(player.heading) + dz * Math.sin(player.heading);
      if (fwd > 1.5 && fwd < 30 && Math.abs(lat) < c.r + 2.2) {
        if (!threat || fwd < threat.fwd) threat = { fwd, lat, r: c.r, x: c.x, z: c.z };
      }
    }
    let lookAhead = 22;
    if (threat) {
      const cU = threat.x - SB.centerX(-threat.z);
      // 障碍在右侧(lat>0)就从左侧过，反之亦然
      targetU = SB.clamp(cU - Math.sign(threat.lat || 1) * (threat.r + 2.8), -11, 11);
      lookAhead = SB.clamp(threat.fwd * 0.75 + 7, 9, 20);
    }

    // 前瞻点转向（不使用刹车，避免在障碍前停死）
    const lookD = d + lookAhead;
    const tx = SB.centerX(lookD) + targetU;
    const tz = -lookD;
    const desiredYaw = Math.atan2(tx - player.x, -(tz - player.z));
    const err = SB.wrapAngle(desiredYaw - player.heading);
    const steer = SB.clamp(err * 2.4 + (targetU - u) * 0.05, -1, 1);
    input.left = steer < -0.15;
    input.right = steer > 0.15;
    // 转向激烈时不蹲伏，保证转向权限
    input.crouch = player.speed > 25 && Math.abs(steer) < 0.45;
    input.w = input.crouch;
    input.brake = false;

    // 定时跳跃 + 临近跳台必跳
    demo.jumpTimer -= dt;
    let nearRamp = false;
    for (const r of SB.RAMPS) {
      const dist = r.lipD - d;
      if (dist > 0 && dist < 11 && Math.abs(u - r.u) < r.width) { nearRamp = true; break; }
    }
    if ((demo.jumpTimer <= 0 || nearRamp) && player.grounded && player.crashT < 0) {
      input.jumpPressed = true;
      demo.jumpTimer = 3.2 + Math.random() * 1.4;
    }
  }

  /* ================= HUD 更新 ================= */
  let hudAccum = 0;
  function updateHUD(dt) {
    hudAccum += dt;
    if (hudAccum < 0.06) return;
    hudAccum = 0;
    ui.speed.textContent = String(Math.round(player.speed * 3.6));
    ui.score.textContent = String(totalScore());
    ui.time.textContent = SB.formatTime(state.elapsed);
    ui.gate.textContent = String(state.gatesPassed);
    ui.crash.textContent = String(state.crashes);
    if (state.combo >= 2) {
      ui.combo.classList.remove('hidden');
      ui.combo.textContent = `连击 x${state.combo}`;
    } else {
      ui.combo.classList.add('hidden');
    }

    const d = SB.clamp(-player.z, 0, C.COURSE_LENGTH);
    const pct = d / C.COURSE_LENGTH * 100;
    ui.fill.style.width = pct.toFixed(1) + '%';
    ui.playerDot.style.left = pct.toFixed(1) + '%';
    ui.pct.textContent = Math.round(pct) + '%';

    const u = player.x - SB.centerX(-player.z);
    ui.warning.classList.toggle('hidden', Math.abs(u) <= C.TRACK_HALF_WIDTH || state.mode !== 'playing');

    drawMinimap();
  }

  /* ================= 小地图 ================= */
  const mm = ui.minimap.getContext('2d');
  function drawMinimap() {
    const W = ui.minimap.width, H = ui.minimap.height;
    mm.clearRect(0, 0, W, H);
    // 背景
    mm.fillStyle = 'rgba(235,244,250,0.9)';
    mm.fillRect(0, 0, W, H);
    const pad = 12;
    const mapX = (u) => W / 2 + u * 3.9;
    const mapY = (d) => H - pad - (d / C.COURSE_LENGTH) * (H - pad * 2);

    // 雪道中心线
    mm.strokeStyle = 'rgba(120,160,200,0.55)';
    mm.lineWidth = C.TRACK_HALF_WIDTH * 3.9 * 2;
    mm.lineCap = 'round';
    mm.beginPath();
    for (let d = 0; d <= C.COURSE_LENGTH; d += 40) {
      const x = mapX(0), y = mapY(d);
      if (d === 0) mm.moveTo(x, y); else mm.lineTo(x, y);
    }
    mm.stroke();

    // 旗门
    for (const g of gates) {
      mm.fillStyle = g.passed ? '#12b886' : (g.missed ? '#9aa7b5' : (g.color === 'red' ? '#ef3e57' : '#2f7de1'));
      mm.beginPath();
      mm.arc(mapX(g.u), mapY(g.d), 2.6, 0, SB.TAU);
      mm.fill();
    }
    // 终点
    mm.fillStyle = '#e0431f';
    mm.fillRect(W / 2 - 5, mapY(C.FINISH_ARCH_D) - 3, 10, 6);

    // 玩家箭头
    const pd = SB.clamp(-player.z, 0, C.COURSE_LENGTH);
    const pu = player.x - SB.centerX(pd);
    const px = mapX(pu), py = mapY(pd);
    mm.save();
    mm.translate(px, py);
    // heading=0 朝 -Z（地图上方）；地图 y 向下，故箭头旋转
    mm.rotate(player.heading);
    mm.fillStyle = '#ff5a36';
    mm.strokeStyle = '#fff';
    mm.lineWidth = 1.4;
    mm.beginPath();
    mm.moveTo(0, -5.5); mm.lineTo(4, 5); mm.lineTo(0, 2.6); mm.lineTo(-4, 5);
    mm.closePath(); mm.fill(); mm.stroke();
    mm.restore();
  }

  /* ================= 窗口自适应 ================= */
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  /* ================= 单步模拟（主循环与调试钩子共用） ================= */
  function simulate(simDt) {
    if (SB.DEMO) demoControl(simDt);

    const prevX = player.x, prevZ = player.z;
    player.update(simDt, input, hooks);

    // 距离分（每米 2 分）
    const dNow = SB.clamp(-player.z, 0, C.COURSE_LENGTH + 50);
    state.distanceScore = Math.floor(dNow * C.SCORE_PER_METER);

    checkGates(prevX, prevZ);
    checkCollisions(prevX, prevZ);

    // 终点
    if (-player.z >= C.FINISH_ARCH_D) finishRun();

    state.elapsed += simDt;

    // 雪粒：高速/转向时喷雪
    const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const speed01 = SB.clamp(player.speed / C.CROUCH_MAX_SPEED, 0, 1);
    if (player.grounded && player.crashT < 0) {
      const intensity = speed01 * 0.7 + Math.abs(steer) * 0.9 * speed01;
      if (intensity > 0.12) spray.emitBoardSpray(player, intensity, steer);
    }
    if (player.crashT >= 0 && Math.random() < 0.6) {
      spray.emitBoardSpray(player, 1.2, player.crashDir);
    }

    updateCamera(simDt, steer);
    updateHUD(simDt);
    audio.updateWind(speed01, Math.abs(steer));

    input.jumpPressed = false;
  }

  /* ================= 主循环 ================= */
  let lastFrame = performance.now();
  let demoStarted = false;

  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - lastFrame) / 1000;
    lastFrame = now;
    dt = Math.min(dt, 0.05); // 切后台后防止大步长

    if (state.mode === 'playing') {
      const simDt = dt * (SB.FAST ? 2.4 : 1);
      simulate(simDt);
    } else if (state.mode === 'menu') {
      updateMenuCamera(now);
      audio.updateWind(0, 0);
    } else {
      // paused / finished：保持画面，相机仍轻微跟随
      updateCamera(dt, 0);
    }

    spray.update(dt);
    snowfall.update(dt, player);
    updateSun();
    renderer.render(scene, camera);
  }

  /* ================= 启动 ================= */
  snapCamera();
  updateSun();

  // Demo 模式：自动开始（用于无头截图验证）
  if (SB.DEMO) {
    startRun();
    demo.jumpTimer = 0.8;
    if (SB.FAST) { /* fast 仅加速模拟步长 */ }
    // 验证钩子：直接触发结算面板
    window.__sbDebug.finishNow = finishRun;
  }

  window.__sbReady = true;
  requestAnimationFrame(frame);
})();
