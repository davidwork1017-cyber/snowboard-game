/* 入口：加载 → 主循环 → 把规则、界面、镜头、人物、声音接到一起。
   查询参数：q=low|mid|high|ultra  weather=clear|thin|snow|storm|sunset  time=7.5|12|16.8|21  at=地点 id（跳过主菜单）  view=first|third  demo=1  scale=像素比  gog=0 关雪镜  shake=0..1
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
import { SkyClock } from './app/env.js';
import { LiftSeat } from './app/lift.js';
import { Night } from './app/night.js';
import { Tracks } from './app/track.js';
import { Demo } from './app/demo.js';
import { Loading } from './app/loading.js';
import { settle, easyStart } from './app/spawns.js';
import { debugApi } from './app/debug.js';
import { watchShaders } from './app/gfx.js';

const Q = new URLSearchParams(location.search), $ = (id) => document.getElementById(id), manual = Q.has('manual'), demoOn = Q.has('demo') && Q.get('demo') !== '0';
const canvas = $('view'), load = new Loading($('loading')), fatal = () => { $('loading').hidden = true; $('fatal').hidden = false; }, wait = (ms) => new Promise((k) => setTimeout(k, ms));
let r = null; try { r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: manual }); } catch { fatal(); }
if (r) watchShaders(r, $('gfx'));
if (r) boot().catch((e) => { console.error(e); fatal(); });

/* 演示和检查用的临时存档，只在内存里 */
function memory() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; }

async function boot() {
  /* ---------- 加载：地形先到，人物和世界的素材同时下 ---------- */
  r.setPixelRatio(1); const store = new Store((manual && !Q.has('keep')) || demoOn ? { storage: memory() } : {}), set = () => store.data.settings, pick = () => { const k = Q.get('q') || set().quality; return QUALITY[k] ? k : guessQuality(r); }, quality = pick(); load.say('正在展开雪山');
  const riderP = RiderView.load({ renderer: r, quality }); riderP.catch(() => {}); const T = await loadTerrain(), content = buildContent(T), poi = Q.get('at') && content.pois.find((p) => p.id === Q.get('at')); if (poi) store.data.last = settle(T, poi); else if (!store.data.last) store.data.last = easyStart(T); const at = store.data.last; if (manual) await T.loadAll(); else await T.load(at.x, at.z, 700);
  const clock = new SkyClock(new Weather({ fixed: Q.get('weather'), start: 'clear' })), cam = new THREE.PerspectiveCamera(56, 1, 0.1, 32000), W = await createWorld({ renderer: r, terrain: T, weather: clock, quality, onStep: (s) => load.say('正在布置' + s) }); W.trees.eager = true; groundContact(W); if (Q.has('time')) clock.setTime(Q.get('time'), -1, 0.001);
  load.say('滑手正在穿板'); const rider = await riderP; await rider.rider.ready; W.scene.add(rider.object3D);
  const sim = new Sim({ terrain: T, weather: () => W.w || clock.state(0), params: SIM_PARAMS }), game = new Game({ sim, terrain: T, activities: content.activities }), adv = new Adventure({ sim, terrain: T, game, store, content }), step = new Stepper(sim), view = step.view;
  const rig = new CameraRig(cam, T), dir = new Director(cam, T, rig), gog = new Goggles(r, W), lens = new Lens(r, W), spray = W.add(new Spray(T, W.q)), snow = W.add(new Snowfall(W.q, W.ground)), tracks = new Tracks(T, W.deform, spray), ghost = new GhostView(r, W.scene, T), seat = new LiftSeat(W.resort), night = new Night(W); W.add(new TreeFade(W.trees, rig)); W.scene.add(spray.mesh, snow.group);
  const audio = createAudio({ settings: { quality: { low: 'low', mid: 'medium' }[quality] || 'high' }, onError: (e) => console.warn('声音', e && e.message) }), sources = sourcesFromWorld(T, (x, z) => T.height(x, z)), sf = {}, rg = {}, aenv = { terrain: T, sources, surface: sf, region: rg, camera: { yaw: 0, pos: cam.position }, weather: null, paused: true };
  /* hold：画面定住等遮罩盖上的剩余秒数；scene：界面当前在哪一页 */
  const A = { t: 0, scene: 'title', demo: null, waitT: 0, hold: 0, frames: 0, first: false, dirtyQ: false, v: view, lift: false }, veil = $('veil'), veilOff = () => veil.classList.remove('on', 'fast');

  /* ---------- 视角、尺寸、动态分辨率 ---------- */
  let ui = null; const riderView = () => { const f = rig.view === 'first' && !dir.scripted && !(dir.busy && dir.k < 0.92) && !rig.free; if (f !== A.first) { A.first = f; rider.setView(f ? 'first' : 'third'); audio.setView(f ? 'first' : 'third'); } return f; }, setView = (v) => { rig.setView(v); riderView(); return rig.view; };
  const fixed = +Q.get('scale') || 0; let dyn = 1; const size = (k = 0) => { const w = Math.max(2, innerWidth), h = Math.max(2, innerHeight), dpr = Math.min(devicePixelRatio || 1, 2), s = k || fixed || Math.min(W.q.scale, dpr * Math.min(1, W.q.scale)) * dyn; r.setSize(Math.round(w * s), Math.round(h * s), false); cam.aspect = w / h; cam.updateProjectionMatrix(); W.resize(Math.round(w * s), Math.round(h * s), 1); snow.h = h * s; }; size(); addEventListener('resize', () => size());

  /* ---------- 换地方 ---------- */
  const cut = () => { step.reset(); rig.reset(); tracks.reset(); W.post.reset(); gog.reset(); }, place = (p, speed) => { sim.reset({ x: p.x, z: p.z, heading: p.yaw }); if (speed !== undefined) sim.start(speed); W.deform.reset(); cut(); W.force = true; };
  /* 下缆车：物理把人放在终点大轮正下方，挪到旁边的空坡上 */
  const unload = () => { const p = sim.state.pos, q = settle(T, { x: p.x, z: p.z, yaw: sim.state.heading, kind: 'village' }); sim.reset({ x: q.x, z: q.z, heading: q.yaw }); sim.start(1.5); };
  const jump = () => { A.hold = 0.12; if (!ui || !ui.fade.classList.contains('on')) veil.classList.add('on', 'fast'); };
  async function go(p, speed = 1.2) { A.busy = true; try { if (!manual) { veil.classList.remove('fast'); veil.classList.add('on'); await wait(300); } await T.load(p.x, p.z, 700); place(p, speed); } finally { A.busy = false; if (!manual) setTimeout(veilOff, 80); } }
  const frames = async (n) => { if (manual) { for (let i = 0; i < n; i++) frame(1 / 60); return; } const f = A.frames + n, t = performance.now(); while (A.frames < f && performance.now() - t < 4000 && !document.hidden) await wait(16); };

  /* ---------- 界面要的接口，见 docs/explore.md ---------- */
  const host = {
    yaw: () => { const e = cam.matrixWorld.elements; return Math.atan2(-e[8], e[10]); }, look: (x, y) => rig.look(x, y),
    scene(id, part) { A.scene = id; const m = id === 'title' ? 'title' : id === 'gear' ? 'gear' : id === 'photo' ? 'photo' : ui && !ui.playing ? 'title' : 'play'; if (id === 'gear') dir.orbit = 0; dir.go(m, part); if (A.dirtyQ && id !== 'settings') { A.dirtyQ = false; veil.classList.add('on'); adv.save(); setTimeout(() => location.reload(), 320); } },
    start() { rig.reset(); dir.D = 1.8; audio.unlock(); },
    apply(k, v) { if (k === 'quality') A.dirtyQ = (QUALITY[v] ? v : guessQuality(r)) !== quality; else if (k === 'view') setView(v); else if (k === 'shake') { rig.shake = v; rig.comfort = v < 0.15 ? 0.8 : 0; } else if (k === 'goggles') gog.on = v; else if (k === 'master') audio.setVolume('master', v); else if (k === 'fx') { audio.setVolume('ride', v); audio.setVolume('foley', v); } else if (k === 'wind') { audio.setVolume('wind', v); audio.setVolume('ambience', v); } },
    setGear: (o) => { rider.rider.setGear(o); }, setEnv(e) { const s = A.booted ? 6 : 0.001; if (!Q.has('weather') && e.weather !== A.wx) { A.wx = e.weather; clock.set(e.weather, A.t, s); } if (!Q.has('time') && e.time !== A.tm) { A.tm = e.time; clock.setTime(e.time, A.t, s); } },
    rewind(on) { A.rev = on; if (!on) { step.reset(); tracks.reset(); } },
    async arrived() { const p = sim.state.pos; await T.load(p.x, p.z, 700); W.deform.reset(); cut(); dir.go('play'); dir.cut(); W.force = true; await frames(4); },
    photo: { enter: () => { dir.cut(); if (!rig.free) rig.update(1e-3, A.v, { t: A.t, head: rig.view === 'first' ? rider.head(rig.oy, rig.op) : null }); const o = dir.pose(); dir.photo = { ...o, roll: 0, mm: 35, fstop: 2.8, focus: 5 }; return o; }, set: (o) => { dir.photo = o; }, exit() {}, capture: () => capture() },
  };
  /* 存图：按不低于 1440 行重画一帧，当场取像素 */
  function capture() { const k = Math.min(2, Math.max(1440 / Math.max(1, innerHeight), 1)); try { size(k); draw(0); return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('没有画面'))), 'image/png')); } finally { setTimeout(() => size(), 0); } }

  /* ---------- 一帧 ---------- */
  const lift4 = new THREE.Vector4(), focus = new THREE.Vector3(), off = { brake: 1 };
  /* 物理事件 → 声音、雪粉、镜头 */
  function events() {
    for (const e of sim.events) {
      audio.event(e); W.trees.event?.(e, sim.state.pos); const v = Math.abs(e.vn ?? e.v ?? 4);
      if (e.type === 'land' && !e.minor) { rig.kick(v); tracks.burst(sim.state, v, Math.min(160, 20 + v * 12)); if (A.first) gog.splash(Math.min(0.35, v * 0.03)); }
      else if (e.type === 'crash') { rig.kick(5); tracks.burst(sim.state, Math.min(12, e.speed || 5), 170); gog.splash(0.5); } else if (e.type === 'thud') { rig.kick(v * 0.6); tracks.burst(sim.state, v, 60); }
    } for (const e of game.events) audio.event(e); for (const e of adv.events) audio.event(e);
  }
  const clear = () => { sim.events.length = game.events.length = adv.events.length = 0; };
  /* 物理和规则走 dt 秒。input 为 null 表示暂停 */
  function phys(dt, input, rules = true) {
    if (A.hold > 0) { A.hold -= dt; if (A.hold <= 0) { cut(); if (!manual) setTimeout(veilOff, 40); else veilOff(); } if (rules && ui) ui.after(dt); clear(); return; }
    if (input) { step.advance(dt, input); game.update(dt); if (rules) adv.update(dt, input); const on = sim.state.mode === 'lift'; if (A.lift && !on) unload(); if (step.jumped || on !== A.lift) jump(); A.lift = on; } else if (A.rev) step.glide(1 - Math.exp(-dt * 16)); if (rules && ui) ui.after(dt); events(); clear(); if (input && !A.hold) tracks.update(view, dt); A.waitT = sim.state.waiting && input ? A.waitT + dt : 0;
  }
  /* 人物、镜头 */
  function pose(dt, still = false) {
    A.t += dt; const w = (W.w ||= clock.state(A.t)), first = riderView(), v = A.hold > 0 ? A.v : (A.v = seat.view(view, A.t, sim.S.lift ? sim.S.lift.d : NaN)); rider.update(Math.max(dt, 1e-3), v, T, w); if (v.mode === 'hike' && !still) tracks.steps(rider.feet()); ghost.update(dt, adv.ghost, W.exposure, cam.position); if (rig.free) return; if (!dir.scripted && (!still || dir.busy)) { cam.near = 0.1; rig.update(dt, v, { t: A.t, head: first ? rider.head(rig.oy, rig.op) : null, rev: !!A.rev }); } FILL.uNear.value = first ? 1 : 0; FILL.uFill.value += ((dir.mode === 'gear' ? 0.42 : dir.mode === 'title' ? 0.10 : 0.05) - FILL.uFill.value) * (1 - Math.exp(-dt * 4)); if (dir.scripted || dir.busy) dir.update(dt, v, A.t); if (first && !still) gog.update(dt, v, w);
  }
  function draw(dt) {
    const p = A.v.pos, first = A.first; focus.set(p.x, p.y + 0.8, p.z); W.update(dt, A.t, cam, rig.free ? rig.free : focus); night.update(W.w.night || 0, A.t, Math.max(W.w.overcast || 0, W.w.fog || 0), r.domElement.height); tracks.light(p, dt, A.relit !== A.frames); A.relit = A.frames + 1; lift4.set(p.x, p.y + 0.8, p.z, first ? 1.15 : 1.5); W.render(cam, dt, { blur: dt > 0 && !dir.scripted && !dir.busy ? 0.5 * Math.min(2, 1 / 60 / dt) : 0, hold: lift4, goggles: 0 }); if (first) gog.render(); else if (dir.mode === 'photo' && dir.photo) lens.render(cam, dir.photo); A.frames++;
  }
  function sound(dt) { const p = A.v.pos; T.surface(p.x, p.z, sf); T.region(p.x, p.z, rg); aenv.weather = W.w; aenv.camera.yaw = host.yaw(); aenv.paused = A.demo ? false : !ui.playing || !!ui.page || ui.moving; audio.update(dt, A.v, aenv); }
  /* 实时循环和检查脚本走同一条路 */
  function frame(dt, paint = true) {
    if (A.demo) phys(dt, A.busy ? null : A.demo.input(dt), false); else { const i = ui.begin(dt); phys(dt, A.hold > 0 ? null : i); } const still = !A.demo && !!ui.page && ui.playing && !dir.busy; pose(dt, still); if (paint && !(A.scene === 'map' && !manual && A.frames > 0 && ui.page === 'map' && (A.skip = (A.skip || 0) + 1) > 20)) { draw(dt); } if (A.scene !== 'map') A.skip = 0; sound(dt);
  }

  /* ---------- 着色器预编译：两种光照组合、两种视角、全部模型档位，都在加载界面后面做完 ---------- */
  load.say('正在调光'); place(at); const N = 6; let n = 0; const tick = async () => { load.work(++n, N); await wait(0); };
  { const S = set(), v0 = Q.get('view') || S.view, all = () => { rider.showAll(true); for (const m of W.trees.near || []) m.o.visible = true; for (const l of snow.L || []) l.o.visible = true; night.mesh.visible = true; }; const build = () => (r.extensions.has('KHR_parallel_shader_compile') ? r.compileAsync(W.scene, cam) : r.compile(W.scene, cam)); pose(1 / 60); W.update(1 / 60, 0, cam, focus.copy(view.pos)); await tick(); r.setRenderTarget(W.post.scene); all(); await build(); await tick(); const L = W.csm.slice(1).map((c) => c.l); L.forEach((l) => { l.visible = !l.visible; }); await build(); L.forEach((l) => { l.visible = !l.visible; }); r.setRenderTarget(null); await tick();
    const p = view.pos; W.deform.stamp({ x0: p.x, z0: p.z, x1: p.x + 0.1, z1: p.z, half: 0.1, depth: 0, rim: 0, side: 0 }); W.deform.fade = 1.1; spray.emit({ x: p.x, y: p.y - 3, z: p.z, vx: 0, vy: 0, vz: 0, n: 4, spread: 0 }); all(); W.render(cam, 1 / 60, {}); rider.showAll(false); await tick(); gog.on = true; setView('first'); gog.wet = gog.ice = 0.01; pose(1 / 60); draw(1 / 60); lens.render(cam, { mm: 85, fstop: 2, focus: 5 }); await tick(); gog.reset(); W.deform.reset(); cut();
    for (const k of ['shake', 'goggles', 'master', 'fx', 'wind']) host.apply(k, S[k]); setView(v0); if (Q.has('shake')) rig.shake = +Q.get('shake'); if (Q.get('gog') === '0') gog.on = false; }
  /* ---------- 界面、演示 ---------- */
  ui = new UI({ root: $('ui'), adv, host, name: '滚落线' }); if (Q.has('view')) ui.set.view = rig.view; await ui.title(); step.reset(); rig.reset(); if (poi && !demoOn) await ui.start(); if (demoOn) { $('ui').hidden = true; $('demo').hidden = false; dir.go('play'); A.demo = new Demo({ sim, T, go, view: setView, dress: (i) => { const k = Object.values(SETS), { name, ...g } = k[i % k.length]; rider.rider.setGear(g); rider.clean(); } }); const quit = async (e) => { if (e.key && /^(F\d+|Control|Alt|Meta|Shift)$/.test(e.key)) return; location.href = location.pathname; }; addEventListener('keydown', quit); addEventListener('pointerdown', quit); }
  if (!poi && !demoOn) dir.go('title'); dir.cut(); pose(1 / 60); draw(1 / 60); await tick(); A.booted = true; A.bootMs = performance.now(); W.trees.eager = manual; const times = load.done(manual);
  /* 其余地形按离玩家远近排队，四路并行；断网时慢慢重试 */
  if (!manual) (async () => { const NC = 8, C = 768, H = 3072, left = new Set(Array.from({ length: 64 }, (_, i) => i).filter((k) => !T.have[k])); let fail = 0; const one = async () => { while (left.size) { const p = sim.state.pos; let b = -1, bd = 1e9; for (const k of left) { const d = Math.hypot((k % NC + 0.5) * C - H - p.x - sim.state.vel.x * 8, (((k / NC) | 0) + 0.5) * C - H - p.z - sim.state.vel.z * 8); if (d < bd) { bd = d; b = k; } } left.delete(b); try { await T.loadChunk(b % NC, (b / NC) | 0); fail = 0; } catch { left.add(b); await wait(Math.min(15000, 800 * 2 ** fail++)); } } }; await Promise.all([one(), one(), one(), one()]); })();

  /* ---------- 循环。上下文丢失时停下，恢复后整页重建最稳妥 ---------- */
  let lost = false, last = 0, ema = 16, nf = 0; const note = $('note'); document.addEventListener('visibilitychange', () => { last = 0; }); canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; note.textContent = '画面中断，正在恢复'; note.classList.add('on'); }); canvas.addEventListener('webglcontextrestored', () => { adv.save(); location.reload(); });
  function loop(now) {
    requestAnimationFrame(loop); if (lost || document.hidden) { last = 0; return; } const raw = last ? now - last : 16.7, dt = Math.min(0.1, Math.max(0.001, raw / 1000)); last = now; frame(dt); note.classList.toggle('on', A.waitT > 0.35);
    if (raw < 250) ema += (raw - ema) * 0.05; if (!fixed && ++nf > 60) { const mn = W.q.min / W.q.scale; if (ema > 19.5 && dyn > mn) { dyn = Math.max(mn, dyn * 0.9); size(); nf = 0; } else if (ema < 14.5 && dyn < 1) { dyn = Math.min(1, dyn * 1.06); size(); nf = 0; } }
  }
  window.__g = debugApi({ A, W, T, sim, step, view, game, adv, ui, audio, rig, dir, cam, rider, gog, lens, ghost, spray, snow, tracks, r, THREE, clock, go, place, cut, setView, phys, pose, frame, draw, settle, times, load, focus });
  if (!manual) requestAnimationFrame(loop);
}
