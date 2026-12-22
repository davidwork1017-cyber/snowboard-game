/* 界面：HUD、提示、面板、小地图、触屏按钮。只读 sim，不改玩法状态。 */
(function () {
  'use strict';
  const SB = window.SB3, U = SB.U, T = SB.terrain, CFG = SB.CFG, L = CFG.COURSE.LENGTH;
  const $ = (id) => document.getElementById(id);
  const UI = (SB.ui = {}), last = {};
  const set = (id, v) => { if (last[id] !== v) { last[id] = v; $(id).textContent = v; } };
  const cls = (el, c, on) => { if (el.classList.contains(c) !== !!on) el.classList.toggle(c, !!on); };
  const mapXY = (s, x) => [35 + x * 0.52, 8 + s / L * 232];

  UI.init = function () {
    let d = ''; for (let s = 0; s <= L; s += 20) { const p = mapXY(s, T.centerX(s)); d += (s ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); } $('mapLine').setAttribute('d', d);
    const e = mapXY(L, 0); $('mapEnd').setAttribute('d', `M${e[0] - 9} ${e[1]}h18`);
    $('mapGates').innerHTML = T.gates.map((g) => { const p = mapXY(g.s, g.x); return `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="1.9"/>`; }).join(''); UI.dots = [...$('mapGates').children];
    $('gatesAll').textContent = '/' + T.gates.length;
  };
  UI.reset = function () { $('toast').innerHTML = ''; UI.dots.forEach((c) => c.setAttribute('class', '')); UI.warn(''); $('flash').className = ''; UI.toastN = 0; };
  UI.screen = function (name) { // menu / play / pause / done
    $('start').hidden = name !== 'menu'; $('pause').hidden = name !== 'pause'; $('finish').hidden = name !== 'done';
    document.body.dataset.state = name;
    const f = { menu: 'btnStart', pause: 'btnResume', done: 'btnAgain' }[name]; if (f) $(f).focus({ preventScroll: true }); else if (document.activeElement) document.activeElement.blur();
  };
  /* 提示卡：最多同时两条，新的把旧的顶上去 */
  UI.toast = function (main, pts, sub, kind) {
    const box = $('toast'), el = document.createElement('div'); el.className = 't ' + (kind || '');
    const b = document.createElement('b'); b.textContent = main; el.append(b);
    if (pts) { const s = document.createElement('strong'); s.textContent = pts; el.append(s); }
    if (sub) { const s = document.createElement('small'); s.textContent = sub; el.append(s); }
    if (kind !== 'trick') box.querySelectorAll('.t:not(.trick)').forEach((o) => o.remove());
    box.append(el); while (box.children.length > 2) box.firstChild.remove();
    el.dataset.left = kind === 'trick' ? 2.2 : 1.6;
  };
  UI.tick = function (dt) { for (const el of [...$('toast').children]) { const l = (el.dataset.left -= dt); if (l < 0) el.remove(); else cls(el, 'out', l < 0.25); } };
  UI.warn = function (txt, sub) { const k = txt + '|' + (sub || ''); if (last.warn === k) return; last.warn = k; const w = $('warn'); w.textContent = ''; if (txt) { const b = document.createElement('b'); b.textContent = txt; w.append(b); if (sub) { const s = document.createElement('small'); s.textContent = sub; w.append(s); } } cls(w, 'on', txt); };
  UI.flash = function (k) { const f = $('flash'); f.className = ''; void f.offsetWidth; f.className = k; };
  UI.gate = (i, ok) => UI.dots[i].setAttribute('class', ok ? 'ok' : 'no');

  UI.hud = function (sim, cam, touch) {
    const kmh = Math.round(sim.speed * 3.6); set('speed', kmh); set('score', sim.score.toLocaleString('en-US')); set('time', U.time(sim.time)); set('gates', sim.passed); set('combo', '×' + sim.combo); cls($('comboBox'), 'on', sim.combo > 1);
    const bar = Math.round(U.clamp(kmh / 110, 0, 1) * 100); if (last.bar !== bar) { last.bar = bar; $('speedBar').style.transform = `scaleX(${bar / 100})`; }
    const pr = U.clamp(sim.s / L, 0, 1), pk = Math.round(pr * 500); if (last.pk !== pk) { last.pk = pk; $('prog').style.transform = `scaleX(${pr})`; }
    const p = mapXY(U.clamp(sim.s, 0, L), U.clamp(sim.x, -66, 66)); $('mapMe').setAttribute('cx', p[0].toFixed(1)); $('mapMe').setAttribute('cy', p[1].toFixed(1)); set('dist', Math.max(0, Math.ceil((L - sim.s) / 10) * 10) + ' m');
    if (sim.mode === 'crash') UI.warn('摔倒了', sim.modeT > CFG.CRASH.QUICK ? (touch ? '按「跳」马上起身' : '按空格马上起身') : sim.crashReason);
    else if (sim.mode === 'ride' && sim.offT > 0.15) UI.warn('偏出雪道', '深雪会减速，往' + (sim.x > T.centerX(sim.s) ? '左' : '右') + '滑回来'); else UI.warn('');
    // 下一道门不在画面里时，在屏幕边上指方向
    const g = T.gates[sim.nextGate], aim = $('aim'); let on = false;
    if (g && sim.mode !== 'finish') { const v = UI.v || (UI.v = new THREE.Vector3()); v.set(g.x, g.y + 1.5, g.z).applyMatrix4(cam.matrixWorldInverse); const ang = Math.atan2(v.x, -v.z), hf = Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect); if (Math.abs(ang) > hf * 0.96 && g.s - sim.s > 3) { on = true; cls(aim, 'r', ang > 0); } }
    cls(aim, 'on', on);
  };
  UI.best = (b) => { $('bestLine').textContent = b ? `最佳成绩　${b.score.toLocaleString('en-US')} 分　${U.time(b.time)}` : ''; };
  UI.results = function (r, best, isNew, demo) {
    const n = (v) => v.toLocaleString('en-US'), plus = (v) => (v ? '+' + n(v) : '0');
    $('fScore').textContent = n(r.score); $('fDist').textContent = '+' + n(r.dist); $('fGate').textContent = plus(r.gate); $('fGateN').textContent = `${r.passed} / ${T.gates.length}`; $('fTrick').textContent = plus(r.trick);
    $('fCrash').textContent = r.penalty ? '−' + n(r.penalty) : '0'; $('fCrashN').textContent = r.crashes + ' 次'; $('fTime').textContent = U.time(r.time); $('fTop').textContent = Math.round(r.top * 3.6) + ' km/h'; $('fCombo').textContent = r.combo;
    $('fTag').textContent = r.passed === T.gates.length && !r.crashes ? '全门通过，一次没摔' : '到达终点';
    $('fBest').textContent = demo ? '自动演示，不计入最佳成绩' : isNew ? '新的最佳成绩' : best ? '最佳成绩 ' + n(best.score) : ''; cls($('fBest'), 'new', isNew && !demo);
  };
})();
