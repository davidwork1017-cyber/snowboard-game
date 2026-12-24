/* 入口：加载 → 主循环 → 把规则、界面、镜头、人物、声音接到一起。
   查询参数：q=low|mid|high|ultra  weather=clear|thin|snow|storm|sunset  time=7.5|12|16.8|21  at=地点 id（跳过主菜单）  view=first|third  demo=1  scale=像素比  gog=none|light|full 雪镜  shake=0..1
   lang=zh|en 强制语言  school=1 在 manual 下也从基础课开始
   debug=1 在浏览器的性能录制里标出新地形那几步（山影重算、坡度重画、上传），着色器逐个查错
   lazy=1（配 manual）只下起点附近的地形，其余由脚本自己取，查边滑边加载时的卡顿
   manual=1 给截图、录制和检查用：不自动跑循环，由 __g 逐步推进，也不碰真存档（加 keep=1 才用真存档） */
import * as THREE from 'three';
import { loadTerrain } from './world/terrain.js';
import { Weather } from './weather/state.js';
import { createWorld } from './render/world.js';
import { QUALITY, guessQuality } from './render/quality.js';
import { Snowfall } from './fx/snow.js';
import { Spray } from './fx/spray.js';
import { Sim } from './sim/index.js';
import { Game } from './game/index.js';
import { Store } from './game/save.js';
import { buildContent } from './game/content.js';
import { Adventure, SIM_PARAMS } from './game/adventure.js';
import { UI } from './ui/index.js';
import { createAudio, sourcesFromWorld } from './audio/index.js';
import { CameraRig, TreeFade } from './camera/rig.js';
import { Director } from './camera/scenes.js';
import { Goggles } from './camera/goggles.js';
import { Lens } from './camera/lens.js';
import { Stepper } from './app/loop.js';
import { RiderView, groundContact, FILL } from './app/rider.js';
import { SETS } from './rider/index.js';
import { GhostView } from './app/ghost.js';
import { SkyClock, DAY } from './app/env.js';
import { LiftSeat } from './app/lift.js';
import { Tracks } from './app/track.js';
import { Demo } from './app/demo.js';
import { Signs } from './app/signs.js';
import { TrickFX } from './fx/trick.js';
import { OldBoards } from './app/boards.js';
import { CoachView } from './app/coach.js';
import { Loading } from './app/loading.js';
import { FATAL, whyFatal } from './app/net.js';
import { DynRes, DtCap, pickTier, measure } from './app/perf.js';
import { edgeFog } from './app/edge.js';
import { settle, easyStart } from './app/spawns.js';
import { debugApi } from './app/debug.js';
import { setLang, pickLang, keepLang, onLang, L } from './i18n/index.js';
import { adopt, relang } from './ui/dom.js';
import { watchShaders } from './app/gfx.js';
import { Gate } from './app/gate.js';
import { sliceMap } from './app/mapslice.js';

const Q = new URLSearchParams(location.search), $ = (id) => document.getElementById(id), manual = Q.has('manual'), demoOn = Q.has('demo') && Q.get('demo') !== '0';
const canvas = $('view'), load = new Loading($('loading'), THREE.ImageLoader), fatal = (k) => { const e = $('fatal'), [a, b] = FATAL[k] || FATAL.err; e.dataset.why = k; e.querySelector('h2').textContent = L(a); e.querySelector('p').textContent = L(b); const t = e.querySelector('button'); t.hidden = k === 'gl'; t.onclick = () => location.reload(); $('loading').hidden = true; e.hidden = false; if (!t.hidden) t.focus(); }, wait = (ms) => new Promise((k) => setTimeout(k, ms));
let r = null; try { r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: manual }); } catch { fatal('gl'); }
if (r) { watchShaders(r, $('gfx')); r.debug.checkShaderErrors = manual || Q.has('debug'); /* 平常不逐个问，加载完由闸门统一查 */ }
if (r) boot().catch((e) => { console.error(e); fatal(whyFatal(e)); });

/* 演示和检查用的临时存档，只在内存里 */
function memory() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; }

async function boot() {
  /* ---------- 加载：地形先到，人物和世界的素材同时下 ---------- */
  /* 语言要在第一句加载文字之前定好 */
  r.setPixelRatio(1); const store = new Store((manual && !Q.has('keep')) || demoOn ? { storage: memory() } : {}), set = () => store.data.settings, pick = () => { const k = Q.get('q') || set().quality; return QUALITY[k] ? k : QUALITY[store.data.perf.tier] ? store.data.perf.tier : guessQuality(r); }, quality = pick(); const la = setLang(pickLang({ query: Q.get('lang'), saved: set().lang, old: store.played, nav: navigator.language })); if (!Q.get('lang') && !manual && !demoOn) { keepLang(la); if (!store.played) set().lang = la; /* 新玩家：记下来，玩过以后也不变 */ }; const words = () => { canvas.setAttribute('aria-label', L('滑雪画面')); for (const id of ['loading', 'note', 'gfx', 'fatal']) if ($(id)) relang($(id)); }; adopt(document.body); words(); onLang(words); load.say('正在展开雪山');
  const riderP = RiderView.load({ renderer: r, quality }); riderP.catch(() => {}); const T = await loadTerrain(), content = buildContent(T), poi = Q.get('at') && content.pois.find((p) => p.id === Q.get('at')); if (poi) store.data.last = settle(T, poi); else if (!store.data.last) store.data.last = easyStart(T); const at = store.data.last; if (manual && !Q.has('lazy')) await T.loadAll(); else await T.load(at.x, at.z, 700);
  let who = null; const clock = new SkyClock(new Weather({ fixed: Q.get('weather'), start: 'clear', day: Q.has('hour') || !(manual || Q.has('weather')) ? DAY.secs : 0, hour: +Q.get('hour') || DAY.hour })), cam = new THREE.PerspectiveCamera(56, 1, 0.1, 32000), W = await createWorld({ renderer: r, terrain: T, weather: clock, quality, onStep: (s) => load.say(L('正在布置{s}', { s })) }); W.trees.eager = true; groundContact(W); if (!demoOn) edgeFog(clock, T.bounds, () => who && who.pos); if (Q.has('time')) clock.setTime(Q.get('time'), -1, 0.001);
  load.say('滑手正在穿板'); const rider = await riderP; await rider.rider.ready; W.scene.add(rider.object3D);
  const sim = new Sim({ terrain: T, weather: () => W.w || clock.state(0), params: SIM_PARAMS }), game = new Game({ sim, terrain: T, activities: content.activities }), adv = new Adventure({ sim, terrain: T, game, store, content }), step = new Stepper(sim, { max: 0.25 }), view = (who = step.view);
  const rig = new CameraRig(cam, T), dir = new Director(cam, T, rig), gog = new Goggles(r, W), lens = new Lens(r, W), spray = W.add(new Spray(T, W.q)), snow = W.add(new Snowfall(W.q, W.ground)), tracks = new Tracks(T, W.deform, spray), fx = new TrickFX({ T, W, renderer: r, spray }), splash = (k) => { gog.splash(k); fx.splash(k); }, ghost = new GhostView(r, W.scene, T, quality), seat = new LiftSeat(W.resort), gate = new Gate(r, W, cam); W.ground.marks = manual || Q.has('debug'); W.add(new TreeFade(W.trees, rig)); const signs = W.add(new Signs(T, content.pois)), boards = W.add(new OldBoards(T, content)), coach = W.add(new CoachView({ T, W, renderer: r, quality, coaches: adv.C.coaches })); W.scene.add(spray.mesh, snow.group, signs.group, boards.group, coach.group);
  const audio = createAudio({ settings: { quality: { low: 'low', mid: 'medium' }[quality] || 'high' }, onError: (e) => console.warn('声音', e && e.message) }), sources = sourcesFromWorld({ lifts: T.lifts, pois: [...T.pois.filter((p) => p.kind === 'village'), ...content.pois] }, (x, z) => T.height(x, z)), sf = {}, rg = {}, aenv = { terrain: T, sources, surface: sf, region: rg, camera: { yaw: 0, pos: cam.position }, weather: null, paused: true };
  /* hold：画面定住等遮罩盖上的剩余秒数；scene：界面当前在哪一页 */
  const A = { slow: 0, t: 0, scene: 'title', demo: null, waitT: 0, hold: 0, frames: 0, first: false, dirtyQ: false, v: view, lift: false }, veil = $('veil'), veilOff = () => veil.classList.remove('on', 'fast');

  /* ---------- 视角、尺寸、动态分辨率 ---------- */
  let ui = null; const riderView = () => { const f = rig.view === 'first' && !dir.scripted && !(dir.busy && dir.k < 0.92) && !rig.free; if (f !== A.first) { A.first = f; rider.setView(f ? 'first' : 'third'); audio.setView(f ? 'first' : 'third'); } return f; }, setView = (v) => { rig.setView(v); riderView(); return rig.view; };
  const fixed = +Q.get('scale') || 0, pkey = () => `${quality}/${Math.round(Math.sqrt(innerWidth * innerHeight) / 200)}/${Math.min(devicePixelRatio || 1, 2).toFixed(1)}`, dyn = new DynRes(W.q.min / W.q.scale, store.data.perf.key === pkey() ? store.data.perf.k : 1); const size = (k = 0) => { const w = Math.max(2, innerWidth), h = Math.max(2, innerHeight), dpr = Math.min(devicePixelRatio || 1, 2), s = k || fixed || Math.min(W.q.scale, dpr * Math.min(1, W.q.scale)) * dyn.k; r.setSize(Math.round(w * s), Math.round(h * s), false); cam.aspect = w / h; cam.updateProjectionMatrix(); W.resize(Math.round(w * s), Math.round(h * s), 1); snow.h = h * s; }; size(); addEventListener('resize', () => size());

  /* ---------- 换地方 ---------- */
  const cut = () => { step.reset(); rig.reset(); if (dir.mode === 'play') dir.cut(); tracks.reset(); fx.reset(); W.post.reset(); gog.reset(); }, place = (p, speed) => { sim.reset({ x: p.x, z: p.z, heading: p.yaw }); if (speed !== undefined) sim.start(speed); W.deform.reset(); cut(); W.force = true; };
  /* 下缆车：物理把人放在终点大轮正下方，挪到旁边的空坡上 */
  const unload = () => { const p = sim.state.pos, q = settle(T, { x: p.x, z: p.z, yaw: sim.state.heading, kind: 'village' }); sim.reset({ x: q.x, z: q.z, heading: q.yaw }); sim.start(1.5); };
  const jump = () => { A.hold = 0.12; if (!ui || !ui.fade.classList.contains('on')) veil.classList.add('on', 'fast'); };
  async function go(p, speed = 1.2) { A.busy = true; try { if (!manual) { veil.classList.remove('fast'); veil.classList.add('on'); await wait(300); } await T.load(p.x, p.z, 700); place(p, speed); } finally { A.busy = false; if (!manual) setTimeout(veilOff, 80); } }
  const frames = async (n) => { if (manual) { for (let i = 0; i < n; i++) frame(1 / 60); return; } const f = A.frames + n, t = performance.now(); while (A.frames < f && performance.now() - t < 4000 && !document.hidden) await wait(16); };

  /* ---------- 界面要的接口，见 docs/explore.md ---------- */
  const proj = new THREE.Vector3();
  const host = {
    /* 地图上一点在屏幕上的位置（界面坐标，像素）。y 不给就用雪面上方 5 米；hid 表示被山挡着 */
    project(x, z, y) { const p = proj.set(x, y ?? T.height(x, z) + 5, z), w = innerWidth, h = innerHeight, e = cam.position, d = p.distanceTo(e), y1 = p.y; let hid = false; for (let i = 1; i < 10 && !hid; i++) { const f = i / 10; hid = T.height(e.x + (x - e.x) * f, e.z + (z - e.z) * f) > e.y + (y1 - e.y) * f + 1; } p.applyMatrix4(cam.matrixWorldInverse); const front = p.z < -1; p.applyMatrix4(cam.projectionMatrix); return { x: (p.x * 0.5 + 0.5) * w, y: (0.5 - p.y * 0.5) * h, on: front && Math.abs(p.x) < 0.94 && p.y < 0.86 && p.y > -0.7, hid, d }; },
    yaw: () => { const e = cam.matrixWorld.elements; return Math.atan2(-e[8], e[10]); }, look: (x, y, k) => rig.look(x, y, k),
    scene(id, part) { A.scene = id; const m = id === 'title' ? 'title' : id === 'gear' ? 'gear' : id === 'photo' ? 'photo' : ui && !ui.playing ? 'title' : 'play'; if (id === 'gear') dir.orbit = 0; dir.go(m, part); if (A.dirtyQ && id !== 'settings') { A.dirtyQ = false; veil.classList.add('on'); adv.save(); setTimeout(() => location.reload(), 320); } },
    start() { rig.reset(); dir.D = 1.8; audio.unlock(); },
    apply(k, v) { if (k === 'quality') A.dirtyQ = (QUALITY[v] ? v : store.data.perf.tier || guessQuality(r)) !== quality; else if (k === 'view') setView(v); else if (k === 'shake') rig.shake = v; else if (k === 'autoLook') rig.gaze.auto = v; else if (k === 'tumble') rig.comfort = { full: 0, soft: 0.6, off: 1 }[v] ?? 0; else if (k === 'goggles') gog.setMode(v); else if (k === 'splash') fx.set(v); else if (k === 'music') audio.setVolume('music', v); else if (k === 'master') audio.setVolume('master', v); else if (k === 'fx') { audio.setVolume('ride', v); audio.setVolume('foley', v); } else if (k === 'wind') { audio.setVolume('wind', v); audio.setVolume('ambience', v); } },
    setGear: (o) => { rider.rider.setGear(o); }, setEnv(e) { const s = A.booted ? 6 : 0.001; if (!Q.has('weather') && e.weather !== A.wx) { A.wx = e.weather; clock.set(e.weather, A.t, s); } if (!Q.has('time') && e.time !== A.tm) { A.tm = e.time; clock.setTime(e.time, A.t, s, e.hour); } return { hour: clock.hourAt(A.t) }; },
    rewind(on) { A.rev = on; if (!on) { step.reset(); tracks.reset(); fx.reset(); rig.repick(); } },
    async arrived() { const p = sim.state.pos; await T.load(p.x, p.z, 700); W.deform.reset(); cut(); dir.go('play'); dir.cut(); W.force = true; await frames(4); },
    photo: { enter: () => { dir.cut(); if (!rig.free) rig.update(1e-3, A.v, { t: A.t, head: rig.view === 'first' ? rider.head(rig.oy, rig.op) : null }); const o = dir.pose(); dir.photo = { ...o, roll: 0, mm: 35, fstop: 2.8, focus: 5 }; return o; }, set: (o) => { dir.photo = o; }, exit() {}, capture: () => capture() },
  };
  /* 存图：按不低于 1440 行重画一帧，当场取像素 */
  function capture() { const k = Math.min(2, Math.max(1440 / Math.max(1, innerHeight), 1)); try { size(k); draw(0); return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('没有画面'))), 'image/png')); } finally { setTimeout(() => size(), 0); } }

  /* ---------- 一帧 ---------- */
  /* 大动作踩准时的慢放：真实时间 0.24 秒，之内平滑进出，设置里能关 */
  const SLOW = { t: 0.24, k: 0.38 }, slowed = (dt) => { if (!(A.slow > 0)) return dt; const f = Math.sin(Math.PI * Math.min(1, A.slow / SLOW.t)) ** 0.5; A.slow -= dt; return dt * (1 - (1 - SLOW.k) * f); };
  const lift4 = new THREE.Vector4(), focus = new THREE.Vector3(), off = { brake: 1 };
  /* 物理事件 → 声音、雪粉、镜头 */
  function events() {
    for (const e of sim.events) {
      audio.event(e); fx.event(e.type === 'styleChange' ? { type: e.type, id: e.to } : e, sim.state); W.trees.event?.(e, sim.state.pos); const v = Math.abs(e.vn ?? e.v ?? 4);
      if (e.type === 'styleChange' && rider.rider.setStyle) rider.rider.setStyle(e.to); if (e.type === 'move' && e.perfect && e.tier === 3 && !e.small && set().slowmo && !(ui && ui.reduced)) A.slow = SLOW.t;
      if (e.type === 'land' && !e.minor) { rig.kick(v); tracks.event(e); if (A.first) splash(Math.min(0.35, v * 0.03)); }
      else if (e.type === 'crash') { rig.kick(5); tracks.event(e); gog.splash(0.5); } else if (e.type === 'thud') { rig.kick(v * 0.6); tracks.thud(sim.state, v); }
    } for (const e of game.events) audio.event(e); for (const e of adv.events) { audio.event(e); if (e.type === 'discover') rig.glance(e.poi.x, e.poi.z); }
  }
  const clear = () => { sim.events.length = game.events.length = adv.events.length = 0; };
  /* 物理和规则走 dt 秒。input 为 null 表示暂停 */
  function phys(dt, input, rules = true) {
    if (A.hold > 0) { A.hold -= dt; if (A.hold <= 0) { cut(); if (!manual) setTimeout(veilOff, 40); else veilOff(); } if (rules && ui) ui.after(dt); clear(); return; }
    if (input) { step.advance(dt, input); game.update(dt); if (rules) adv.update(dt, input); const on = sim.state.mode === 'lift'; if (A.lift && !on) unload(); if (step.jumped || on !== A.lift) jump(); A.lift = on; } else if (A.rev) step.glide(1 - Math.exp(-dt * 16)); if (rules && ui) ui.after(dt); events(); clear(); if (input && !A.hold) tracks.update(view, dt); A.waitT = sim.state.waiting && input ? A.waitT + dt : 0;
  }
  /* 人物、镜头 */
  function pose(dt, still = false) {
    A.t += dt; if (still && !['env', 'photo'].includes(ui.page)) clock.wait(dt); const w = (W.w ||= clock.state(A.t)), first = riderView(), v = A.hold > 0 ? A.v : (A.v = seat.view(view, A.t, sim.S.lift ? sim.S.lift.d : NaN)); rider.update(Math.max(dt, 1e-3), v, T, w, rig.headLook()); if (!still && dt > 0 && A.hold <= 0) { const hit = tracks.body(rider.rider); if (first && hit > 0.05) { splash(hit * 0.35); if (hit > 0.3) gog.press(hit, 0.05); } } if (v.mode === 'hike' && !still) tracks.steps(rider.feet()); ghost.update(dt, adv.ghost, W.exposure, cam.position); if (rig.free) return; if (!dir.scripted && (!still || dir.busy)) { cam.near = 0.1; rig.update(dt, v, { t: A.t, head: first ? rider.head(rig.oy, rig.op) : null, rev: !!A.rev }); } FILL.uNear.value = first ? 1 : 0; if (first) rider.arms(dt, cam, v.mode, -rig.op, dt <= 0); FILL.uFill.value += ((dir.mode === 'gear' ? 0.42 : dir.mode === 'title' ? 0.10 : 0.05) - FILL.uFill.value) * (1 - Math.exp(-dt * 4)); if (dir.scripted || dir.busy) dir.update(dt, v, A.t); if (first && !still) { gog.press(rig.face, dt); gog.night = W.night || 0; gog.update(dt, v, w); }
  }
  function draw(dt) {
    const p = A.v.pos, first = A.first; focus.set(p.x, p.y + 0.8, p.z); fx.keepOut(ui && !ui.page ? ui.hud.qp.rects() : []); fx.update(dt, A.v, cam, { first, weather: W.w }); W.update(dt, A.t, cam, rig.free ? rig.free : focus); tracks.light(p, dt, A.relit !== A.frames); A.relit = A.frames + 1; lift4.set(p.x, p.y + 0.8, p.z, first ? 1.15 : 1.5); lift4.w = fx.hold(lift4.w); W.render(cam, dt, { blur: dt > 0 && !dir.scripted && !dir.busy ? 0.5 * Math.min(2, 1 / 60 / dt) : 0, hold: lift4, goggles: 0 }); if (dir.mode !== 'photo') fx.render(); if (first) gog.render(); else if (dir.mode === 'photo' && dir.photo) lens.render(cam, dir.photo); A.frames++;
  }
  function sound(dt) { const p = A.v.pos; T.surface(p.x, p.z, sf); T.region(p.x, p.z, rg); aenv.weather = W.w; aenv.camera.yaw = host.yaw(); aenv.paused = A.demo ? false : !ui.playing || !!ui.page || ui.moving; audio.update(dt, A.v, aenv); }
  /* 实时循环和检查脚本走同一条路 */
  function frame(dt, paint = true) {
    dt = slowed(dt); if (A.demo) phys(dt, A.busy ? null : A.demo.input(dt), false); else { const i = ui.begin(dt); phys(dt, A.hold > 0 ? null : i); } const still = !A.demo && !!ui.page && ui.playing && !dir.busy; pose(dt, still); if (paint && !(A.scene === 'map' && !manual && A.frames > 0 && ui.page === 'map' && (A.skip = (A.skip || 0) + 1) > 20)) { draw(dt); } if (A.scene !== 'map') A.skip = 0; sound(dt);
  }

  /* ---------- 着色器预编译：两种光照组合、两种视角、全部模型档位，都在加载界面后面做完 ---------- */
  load.say('正在调光'); place(at); const N = 6; let n = 0; const tick = async () => { load.work(++n, N); await wait(0); };
  { const S = set(), v0 = Q.get('view') || S.view, all = () => { rider.showAll(true); for (const m of W.trees.near || []) m.o.visible = true; for (const l of snow.L || []) l.o.visible = true; }; pose(1 / 60); await gate.ready(); W.update(1 / 60, 0, cam, focus.copy(view.pos)); await tick(); await gate.boot([...W.mods.flatMap((m) => (m.warm ? m.warm() : [])), ...ghost.warm(rider.rider)]); await tick(); await tick();
    const p = view.pos; W.deform.stamp({ x0: p.x, z0: p.z, x1: p.x + 0.1, z1: p.z, half: 0.1, depth: 0, rim: 0, side: 0 }); W.deform.warm(); spray.emit({ x: p.x, y: p.y - 3, z: p.z, vx: 0, vy: 0, vz: 0, n: 4, spread: 0 }); all(); W.render(cam, 1 / 60, {}); rider.showAll(false); await tick(); fx.warm(); gog.setMode('full'); setView('first'); gog.wet = gog.cake = 0.01; pose(1 / 60); draw(1 / 60); lens.render(cam, { mm: 85, fstop: 2, focus: 5 }); await tick(); fx.reset(); gog.reset(); W.deform.reset(); cut();
    for (const k of ['autoLook', 'shake', 'tumble', 'goggles', 'splash', 'master', 'fx', 'wind', 'music']) host.apply(k, S[k]); setView(v0); if (Q.has('shake')) rig.shake = +Q.get('shake'); if (Q.has('gog')) gog.setMode({ 0: 'none', 1: 'light', 2: 'full' }[Q.get('gog')] || Q.get('gog')); }
  /* ---------- 界面、演示 ---------- */
  ui = new UI({ root: $('ui'), adv, host }); sliceMap(ui.mapData); ui.noSchool = !!poi || (manual && !Q.has('school')); if (Q.has('view')) ui.set.view = rig.view; await ui.title(); step.reset(); rig.reset(); if (poi && !demoOn) await ui.start(); if (demoOn) { $('ui').hidden = true; $('demo').hidden = false; dir.go('play'); A.demo = new Demo({ sim, T, go, view: setView, dress: (i) => { const k = Object.values(SETS), { name, ...g } = k[i % k.length]; rider.rider.setGear(g); rider.clean(); } }); const quit = async (e) => { if (e.key && /^(F\d+|Control|Alt|Meta|Shift)$/.test(e.key)) return; location.href = location.pathname; }; addEventListener('keydown', quit); addEventListener('pointerdown', quit); }
  /* 首次运行：在加载界面后面实测最多 2 秒，再定画质。和现在的档不一样就换档重开一次，只有这一次 */
  if (!poi && !demoOn) dir.go('title'); dir.cut(); if ((!manual || Q.has('probe')) && !Q.has('q') && set().quality === 'auto' && !store.data.perf.tier) { load.say('正在试跑画质'); await wait(0); const px = new Uint8Array(4), gl = r.getContext(), ms = measure(() => { pose(1 / 60); draw(1 / 60); r.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }), tier = pickTier(quality, ms); store.data.perf = { tier, ms: +ms.toFixed(1) }; const ok = store.save(); A.probe = { from: quality, tier, ms }; if (tier !== quality && ok !== false && store.status.persistent) { load.say('正在换成合适的画质'); location.reload(); await wait(60000); } }
  /* 显卡掉线重开：直接回到刚才的地方，不进主菜单 */
  let back = null; try { back = sessionStorage.getItem('back'); sessionStorage.removeItem('back'); } catch { /* 隐私模式 */ } if (back && Date.now() - +back < 180000 && !poi && !demoOn) { await ui.start(); A.back = true; } dir.cut(); pose(1 / 60); draw(1 / 60); await rider.rider.ready; /* 按存档换的板面可能还在下载 */ for (const t of [...Object.values(rider.rider.tex), ...rider.rider.boards.values()]) r.initTexture(t); /* 人物和板面的贴图不留到第一帧才传 */ await gate.start(); await tick(); A.booted = true; A.bootMs = performance.now(); if (!demoOn) coach.load().catch((e) => console.warn('教练没能加载', e && e.message)); W.trees.eager = manual; const times = load.done(manual);
  /* 其余地形按离玩家远近排队，四路并行；断网时慢慢重试 */
  if (!manual) (async () => { const NC = 8, C = 768, H = 3072, left = new Set(Array.from({ length: 64 }, (_, i) => i).filter((k) => !T.have[k])); let fail = 0; const one = async () => { while (left.size) { const p = sim.state.pos; let b = -1, bd = 1e9; for (const k of left) { const d = Math.hypot((k % NC + 0.5) * C - H - p.x - sim.state.vel.x * 8, (((k / NC) | 0) + 0.5) * C - H - p.z - sim.state.vel.z * 8); if (d < bd) { bd = d; b = k; } } left.delete(b); try { await T.loadChunk(b % NC, (b / NC) | 0); fail = 0; } catch { left.add(b); await wait(Math.min(15000, 800 * 2 ** fail++)); } } }; await Promise.all([one(), one(), one(), one()]); })();

  /* ---------- 循环。上下文丢失时停下，恢复后整页重建最稳妥 ---------- */
  let lost = false, last = 0, dn = 0; const cap = new DtCap(), note = $('note'); document.addEventListener('visibilitychange', () => { last = 0; }); canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; note.textContent = L('画面中断，正在恢复'); note.classList.add('on'); if (ui.playing) try { sessionStorage.setItem('back', String(Date.now())); } catch { /* 隐私模式 */ } adv.save(); setTimeout(() => { if (lost) fatal('lost'); }, 12000); }); canvas.addEventListener('webglcontextrestored', () => { adv.save(); location.reload(); });
  function loop(now) {
    requestAnimationFrame(loop); if (lost || document.hidden) { last = 0; return; } const raw = last ? now - last : 16.7, dt = cap.take(raw / 1000); last = now; fx.frame(raw); frame(dt); note.classList.toggle('on', A.waitT > 0.35);
    if (!fixed && dyn.frame(raw)) { size(); dn = 0; } if (!fixed && (dn += raw) > 20000 && dyn.trial === null) { dn = -1e9; Object.assign(store.data.perf, { key: pkey(), k: +dyn.k.toFixed(3) }); } // 这一档稳了 20 秒，记住
  }
  window.__g = debugApi({ A, W, T, coach, sim, step, view, game, adv, ui, audio, rig, dir, cam, rider, gog, lens, fx, ghost, spray, snow, tracks, r, THREE, clock, go, place, cut, setView, phys, pose, frame, draw, settle, times, load, focus });
  if (!manual) requestAnimationFrame(loop);
}
