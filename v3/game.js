/* 主程序：状态机、输入、固定步长循环、把模拟事件分发给界面 / 音效 / 粒子。
   URL 参数：?demo=1 自动演示；&fast=1 演示 4 倍速；?debug=1 暴露 window.__sb3 供验证脚本使用；&manual=1 由脚本推进时间。 */
(function () {
  'use strict';
  const SB = window.SB3, U = SB.U, CFG = SB.CFG, UI = SB.ui, A = SB.audio, T = SB.terrain, $ = (id) => document.getElementById(id);
  const Q = new URLSearchParams(location.search), DEMO = Q.get('demo') === '1', FAST = DEMO && Q.get('fast') === '1' ? 4 : 1, DEBUG = Q.get('debug') === '1', MANUAL = DEBUG && Q.get('manual') === '1';
  const STEP = CFG.PHYS.STEP;
  let renderer, scene, camera, chase, rider, fx, sim, bot, state = 'menu', acc = 0, clock = 0, lastT = 0, shownResults = false, best = null, isTouch = false;
  const keys = Object.create(null), press = { jump: false, flip: 0 };
  const view = { landHit: 0 };

  /* ---------- 输入 ---------- */
  const MAP = { KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', KeyW: 'tuck', ArrowUp: 'tuck', KeyS: 'brake', ArrowDown: 'brake', Space: 'jump' };
  function down(k) { if (keys[k]) return; keys[k] = true; if (k === 'jump') press.jump = true; if ((k === 'tuck' || k === 'brake') && sim.air) press.flip = k === 'tuck' ? 1 : -1; }
  function release(k) { keys[k] = false; if ((k === 'tuck' && press.flip > 0) || (k === 'brake' && press.flip < 0)) press.flip = 0; }
  function clearKeys() { for (const k in keys) keys[k] = false; press.jump = false; press.flip = 0; }
  function readInput() {
    if (DEMO && bot) return bot.input(sim);
    if (!sim.air) press.flip = 0;
    const i = { turn: (keys.right ? 1 : 0) - (keys.left ? 1 : 0), tuck: !!keys.tuck, brake: !!keys.brake, jump: press.jump, flip: press.flip }; press.jump = false; return i;
  }
  function bind() {
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      A.unlock(); const k = MAP[e.code];
      if (state === 'play' && k) { e.preventDefault(); down(k); return; }
      if (e.repeat) return;
      if (e.code === 'KeyP' || e.code === 'Escape') { if (state === 'play') pause(); else if (state === 'pause') resume(); } else if (e.code === 'KeyR') { if (state === 'play' || state === 'pause' || state === 'done') start(); } else if (e.code === 'KeyM') toggleSound();
      else if ((e.code === 'Space' || e.code === 'Enter') && document.activeElement === document.body) { if (state === 'menu') start(); else if (state === 'pause') resume(); else if (state === 'done') start(); }
    });
    addEventListener('keyup', (e) => { const k = MAP[e.code]; if (k) release(k); });
    addEventListener('blur', () => { clearKeys(); if (state === 'play' && !DEMO && !MANUAL) pause(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play' && !DEMO && !MANUAL) pause(); });
    addEventListener('pointerdown', (e) => { A.unlock(); if (e.pointerType === 'touch') setTouch(); }, true);
    addEventListener('contextmenu', (e) => { if (isTouch) e.preventDefault(); });
    const on = (id, f) => $(id).addEventListener('click', () => { A.unlock(); A.play('click'); f(); });
    on('btnStart', start); on('btnAgain', start); on('btnRestart', start); on('btnResume', resume); on('btnQuit', menu); on('btnSound', toggleSound); on('btnPause', () => { if (state === 'play') pause(); else if (state === 'pause') resume(); });
    document.querySelectorAll('#touch button').forEach((b) => {
      const k = b.dataset.k, up = () => { b.classList.remove('on'); release(k); };
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (x) { /* 合成事件没有指针 */ } b.classList.add('on'); if (state === 'play') down(k); });
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
    });
    addEventListener('resize', resize); if (window.visualViewport) visualViewport.addEventListener('resize', resize);
  }
  function setTouch() { if (!isTouch) { isTouch = true; document.body.classList.add('touch'); } }
  function toggleSound() { A.set(!A.on); document.body.classList.toggle('muted', !A.on); $('btnSound').blur(); }

  /* ---------- 状态 ---------- */
  function resetRun() { sim.reset(); rider.reset(); fx.reset(); chase.reset(); SB.scenery.resetGates(); UI.reset(); bot.reset(); acc = 0; shownResults = false; view.landHit = 0; clearKeys(); }
  function menu() { resetRun(); state = 'menu'; UI.best(best); UI.screen('menu'); }
  function start() { resetRun(); sim.start(); state = 'play'; UI.screen('play'); }
  function pause() { if (sim.mode === 'finish') return; clearKeys(); state = 'pause'; UI.screen('pause'); }
  function resume() { clearKeys(); state = 'play'; UI.screen('play'); lastT = 0; }
  function results() {
    shownResults = true; state = 'done';
    const r = { score: sim.score, time: sim.time, dist: sim.distScore, gate: sim.gateScore, trick: sim.trickScore, penalty: sim.penalty, crashes: sim.crashes, passed: sim.passed, top: sim.topSpeed, combo: sim.maxCombo };
    const isNew = !best || r.score > best.score || (r.score === best.score && r.time < best.time);
    if (isNew && !DEMO) { best = { score: r.score, time: r.time }; U.save('best', best); }
    UI.results(r, best, isNew, DEMO); UI.screen('done');
  }

  function handleEvents() {
    for (const e of sim.events) {
      A.play(e.type, e);
      if (e.type === 'gate') { SB.scenery.setGate(e.i, 1, 0, e.touch ? 1 : 0); UI.gate(e.i, true); UI.toast(`第 ${e.i + 1} 门`, '+' + e.pts, [e.combo > 1 ? `连击 ×${e.combo}` : '', e.touch ? '擦杆' : ''].filter(Boolean).join('　'), 'gate'); }
      else if (e.type === 'miss') { SB.scenery.setGate(e.i, 0, 1, 0); UI.gate(e.i, false); UI.toast(`漏过第 ${e.i + 1} 门`, '', e.had > 1 ? `×${e.had} 连击中断` : '要从两面旗中间穿过', 'bad'); UI.flash('miss'); }
      else if (e.type === 'trick') UI.toast(e.name, '+' + e.pts, e.perfect ? '落地很稳' : '', 'trick');
      else if (e.type === 'air') UI.toast('腾空 ' + e.t.toFixed(1) + ' 秒', '', '', 'gate');
      else if (e.type === 'land') { view.landHit = e.impact; if (e.impact > 2) fx.burst(sim.x, sim.y, sim.z, Math.min(70, 10 + e.impact * 7), 2.4 + e.impact * 0.25, sim.vx, sim.vz); chase.kick(Math.min(0.55, e.impact * 0.05)); }
      else if (e.type === 'crash') { sim.crashReason = e.reason; UI.toast(e.reason, '−' + CFG.SCORE.CRASH, '', 'bad'); UI.flash('hit'); chase.kick(1); fx.burst(sim.x, sim.y + 0.2, sim.z, 110, 5, sim.vx, sim.vz); }
      else if (e.type === 'bump') { chase.kick(0.4); fx.burst(sim.x, sim.y, sim.z, 20, 2, 0, 0); }
      else if (e.type === 'rescue') UI.toast('已送回雪道', '', '', 'gate');
      else if (e.type === 'jump') fx.burst(sim.x, sim.y, sim.z, 16, 1.6, sim.vx, sim.vz);
    }
    sim.events.length = 0;
  }

  /* 推进模拟 t 秒（固定步长），返回后 acc 是不足一步的余量 */
  function advance(t) {
    acc += t; let guard = 0;
    while (acc >= STEP && guard++ < 4000) { acc -= STEP; sim.step(STEP, readInput()); fx.step(sim, STEP); if (sim.events.length) handleEvents(); }
    if (sim.mode === 'finish' && sim.modeT > 2.6 && !shownResults) results();
  }
  function fillView() {
    const a = sim.prev, f = state === 'pause' ? 1 : U.clamp(acc / STEP, 0, 1), v = view;
    v.x = U.lerp(a.x, sim.x, f); v.y = U.lerp(a.y + a.lift, sim.y + sim.lift, f); v.z = U.lerp(a.z, sim.z, f);
    v.yaw = a.yaw + U.wrap(sim.yaw - a.yaw) * f; v.spin = a.spin + U.wrap(sim.spin - a.spin) * f; v.flip = a.flip + U.wrap(sim.flip - a.flip) * f; v.crashRoll = sim.crashRoll;
    for (const k of ['vx', 'vy', 'vz', 'nx', 'ny', 'nz', 'speed', 'steer', 'tuck', 'brake', 'air', 'airT', 'mode', 'modeT', 'spinV', 'flipV']) v[k] = sim[k];
    v.time = clock;
  }
  function frame(dt, simDt, skipDraw) {
    clock += dt;
    if (state === 'play' || state === 'done') advance(simDt); else sim.events.length = 0;
    fillView();
    if (state !== 'pause') { rider.update(view, dt, clock); view.landHit = 0; }
    if (state === 'menu') chase.menu(view, clock); else if (sim.mode === 'finish') chase.finish(view, sim.modeT, dt); else if (state !== 'pause') chase.follow(view, dt, clock);
    camera.updateMatrixWorld();
    if (state !== 'pause') { fx.update(dt, camera.position, view, renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360))); SB.scenery.markGate(state === 'menu' ? 0 : sim.nextGate, clock); SB.scenery.update(camera.position, sim.s, clock, sim.mode === 'finish'); }
    SB.scenery.followShadow(view.x, view.y, view.z);
    if (state !== 'menu') { UI.hud(sim, camera, isTouch); if (state !== 'pause') UI.tick(simDt); }
    A.update(sim, state === 'play');
    if (!skipDraw) renderer.render(scene, camera);
  }

  /* ---------- 画质自适应：持续掉帧时先降像素比，再降阴影 ---------- */
  let slowT = 0, quality = 0;
  function adapt(raw) {
    if (MANUAL || state !== 'play') return; slowT = raw > 0.024 ? slowT + raw : Math.max(0, slowT - raw * 2);
    if (slowT > 3 && quality < 2) { slowT = 0; quality++; const pr = renderer.getPixelRatio(); if (pr > 1) renderer.setPixelRatio(Math.max(1, pr * 0.7)); else if (SB.scenery.sun.shadow.mapSize.x > 1024) { const s = SB.scenery.sun.shadow; s.mapSize.set(1024, 1024); if (s.map) { s.map.dispose(); s.map = null; } } resize(); }
  }
  function loop(t) {
    requestAnimationFrame(loop); const raw = lastT ? (t - lastT) / 1000 : 1 / 60; lastT = t; adapt(raw);
    const dt = Math.min(raw, CFG.PHYS.MAX_FRAME); frame(dt, dt * FAST);
  }
  function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }

  /* 自定义色调曲线：0.62 以下保持线性，高光柔和收拢。ACES 会把雪压灰，这条曲线能保住白雪和鲜艳配色 */
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }',
    'vec3 CustomToneMapping( vec3 color ) { color *= toneMappingExposure; vec3 h = max(color - .62, 0.); return min(color, .62) + .38*(1. - exp(-h/.38)); }');
  function boot() {
    try { renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' }); } catch (e) { document.body.classList.remove('is-loading'); $('fatal').hidden = false; $('start').hidden = true; return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.CustomToneMapping; renderer.toneMappingExposure = 0.92;
    scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(58, 1, 0.15, 5200);
    SB.scenery.build(scene); rider = new SB.Rider(scene); fx = new SB.Fx(scene); chase = new SB.ChaseCam(camera); sim = new SB.Sim(); bot = new SB.Autopilot();
    best = U.load('best', null); if (!best || typeof best.score !== 'number' || typeof best.time !== 'number') best = null;
    UI.init(); bind(); resize(); if (window.matchMedia && matchMedia('(pointer: coarse)').matches) setTouch();
    document.body.classList.toggle('muted', !A.on); document.body.classList.toggle('demo', DEMO); menu(); if (DEMO) start();
    document.body.classList.remove('is-loading');
    if (DEBUG) window.__sb3 = { sim, T, CFG, renderer, camera, scene, rider, get state() { return state; }, get acc() { return acc; }, tick(sec, dt) { dt = dt || 1 / 30; for (let k = Math.max(1, Math.round(sec / dt)); k > 0; k--) frame(dt, dt, k > 1); }, skip(dt) { frame(dt, dt, true); }, start, menu };
    if (MANUAL) frame(1 / 60, 0); else requestAnimationFrame(loop);
  }
  requestAnimationFrame(() => setTimeout(boot, 30)); // 先让「正在压雪」画出来
})();
