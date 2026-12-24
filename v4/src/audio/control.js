/* 把 sim.state + 环境翻译成引擎的控制量和声音事件。纯 JS，浏览器和 Node 离线渲染共用。
   所有字段都可缺省：少给一项，就少一层声音，不会报错。 */
import { DEFAULTS, IDX, SURF, REGIONS, SLOTS, KINDS } from './dsp/params.js';
import { SpaceProbe } from './space.js';
import { clamp, lerp, smooth, wrapPi, db } from './dsp/core.js';
const num = (v, d = 0) => (Number.isFinite(v) ? v : d), hyp = Math.hypot;
const ALIAS = { peak: 'summit', ridge: 'summit', cliff: 'cliffs', gully: 'canyon', halfpipe: 'canyon', piste: 'resort', village: 'resort', base: 'resort', meadow: 'lake', trees: 'forest' };
export const GROUPS = { master: 'g_master', ride: 'g_ride', wind: 'g_wind', foley: 'g_foley', sfx: 'g_foley', ambience: 'g_amb', amb: 'g_amb', music: 'g_music' };
export const DEFAULT_VOLUMES = { master: 0.8, ride: 0.8, wind: 0.8, foley: 0.8, ambience: 0.8, music: 0.5 };
/* 滑块 0..1 → 线性增益。0.8 = 0 dB，底端真正静音 */
export const volGain = (v) => (v <= 0.001 ? 0 : v >= 0.8 ? db((v - 0.8) * 20) : Math.pow(v / 0.8, 1.7));
/* 没给 env.surface 时按雪面类型取的 [松雪深, 硬度] */
const SNOW = { groomed: [0.01, 0.65], windpack: [0.04, 0.55], crust: [0.02, 0.6], powder: [0.4, 0.15], ice: [0, 0.95], lake: [0.01, 1], rock: [0, 1], wood: [0, 1] };
const REACH = { station: 220, tower: 110, village: 420, icefall: 130, flag: 45, fire: 35, rider: 60, groomer: 320 };
const KIND = { lift: 'station', 'lift-station': 'station', 'lift-tower': 'tower', bell: 'village', church: 'village', waterfall: 'icefall', 'frozen-fall': 'icefall', campfire: 'fire', chimney: 'fire', skier: 'rider', banner: 'flag' };

/* 地点类型 → 声音。地点自己带 sound（icefall / fire / flag / village）时以它为准，sx、sz 是声音的准确位置 */
const SOUND_OF = { village: 'village', icefall: 'icefall', 'cabin-fire': 'fire', sign: 'flag' };
/* 从 world.pois / world.lifts 生成声源表：缆车两端机房、沿线支架、山脚小村。height(x,z) 可选 */
export function sourcesFromWorld(world = {}, height) {
  const out = [], y = (x, z, h) => (height ? height(x, z) : 0) + h;
  (world.lifts || []).forEach((l, i) => { const a = l.base || (l.points && l.points[0]), b = l.top || (l.points && l.points[l.points.length - 1]); if (!a || !b) return; const id = l.id || 'lift' + i; out.push({ id: id + ':a', kind: 'station', x: a.x, y: a.y ?? y(a.x, a.z, 4), z: a.z }, { id: id + ':b', kind: 'station', x: b.x, y: b.y ?? y(b.x, b.z, 4), z: b.z, gain: 0.8 }); const T = l.towers || Array.from({ length: Math.max(0, Math.floor(hyp(b.x - a.x, b.z - a.z) / 110) - 1) }, (_, k, n = Math.max(1, Math.floor(hyp(b.x - a.x, b.z - a.z) / 110))) => ({ x: lerp(a.x, b.x, (k + 1) / n), z: lerp(a.z, b.z, (k + 1) / n) })); T.forEach((t, k) => out.push({ id: id + ':t' + k, kind: 'tower', x: t.x, y: t.y ?? y(t.x, t.z, 11), z: t.z })); });
  const had = new Set(); (world.pois || []).forEach((p) => { const k = p.sound || SOUND_OF[p.kind]; if (had.has(p.id) || !k) return; had.add(p.id); if (k === 'village') out.push({ id: p.id, kind: 'village', x: p.x, y: y(p.x, p.z, 8), z: p.z }); else out.push({ id: p.id, kind: k, x: p.sx ?? p.x, y: y(p.sx ?? p.x, p.sz ?? p.z, k === 'icefall' ? 6 : 1.5), z: p.sz ?? p.z }); });
  return out;
}

export class Control {
  constructor(send = () => {}) { this.send = send; this.arr = Float32Array.from(DEFAULTS); this.vol = { ...DEFAULT_VOLUMES }; this.tier = 2; this.view = 'third'; this.music = true; this.breath = true; this.live = 1; this.probe = new SpaceProbe(); this.reset(); }
  reset() { this.eff = 0.15; this.ps = null; this.step = 0; this.foot = 0; this.mot = 0; this.grab = 0; this.push = false; this.mode = null; this.slots = Array.from({ length: SLOTS }, () => ({ id: null, kind: 0, q: 0 })); this.near = new Map(); this.surf = 'groomed'; this.dep = 0; this.regions = new Set(); this.yaw = 0; this.tm = 0; }
  put(k, v) { this.arr[IDX[k]] = num(v, DEFAULTS[IDX[k]]); }
  setView(v) { this.view = v === 'first' ? 'first' : 'third'; }
  setVolume(g, v) { g = g === 'sfx' ? 'foley' : g === 'amb' ? 'ambience' : g; if (!(g in this.vol)) return false; this.vol[g] = clamp(num(+v, this.vol[g])); return true; }

  /* sim.events / 玩法事件 → 声音。不认识的忽略 */
  event(e) {
    if (!e || !e.type) return; const s = this.st || {}, base = { surf: this.surf, depth: this.dep }, S = (o) => this.send({ ...base, ...o });
    switch (e.type) {
      case 'takeoff': return S({ type: 'takeoff', v: num(e.speed), pop: e.jumped ? 0.35 + 0.65 * num(e.charge, 0.5) : 0 });
      case 'land': return S({ type: 'land', vn: Math.abs(num(e.vn, 2)) * (e.minor ? 0.55 : 1), kind: e.kind, tilt: num(e.tilt) });
      case 'crash': return S({ type: 'crash', kind: e.kind, v: num(e.speed, 6) });
      case 'thud': return S({ type: 'thud', v: num(e.v, 2), kind: e.kind });
      case 'bump': return S({ type: e.kind === 'rock' ? 'rock' : e.kind === 'tree' ? 'tree' : 'thud', v: num(e.v, 2) });
      case 'bottom': return num(e.v) > 0.25 ? S({ type: 'bottom', v: e.v }) : undefined;
      case 'getup': return S({ type: 'getup' });
      case 'strap': return S({ type: 'strap', on: !!e.on, one: true }); // 每只脚松开、扣上各响一次，和动作对得上
      case 'step': return e.jump ? S({ type: 'step', foot: 0, a: 0.7 }) : undefined; // 小跳的蹬地
      case 'lift': return S({ type: 'chair', on: e.on });
      case 'near': return S({ type: 'brush', v: num(s.speed, 8), az: num(e.az) });
      case 'discover': case 'poi': return this.send({ type: 'discover' });
      /* 动作：小动作只有衣服和板的声音；大动作踩准才有一声清亮的提示音，连着踩准音往上走 */
      case 'move': { const p = !!e.perfect && !e.small; this.run = p ? Math.min(5, (this.tm - num(this.runT, -99) < 6 ? num(this.run, -1) : -1) + 1) : num(this.run, -1); if (p) this.runT = this.tm; return S({ type: 'move', kind: e.kind, style: e.style, small: !!e.small, tier: num(e.tier, 1), perfect: p, run: Math.max(0, this.run), swap: !!e.from }); }
      case 'moveAdd': return S({ type: 'move', kind: 'air', style: e.style, small: true, tier: 1, perfect: false, run: 0, swap: false }); // 空中再抓一下板
      case 'schoolDone': return e.learned ? this.send({ type: 'learn' }) : undefined;
      case 'unlock': return e.of === 'move' ? this.send({ type: 'learn' }) : undefined;
      case 'learn': return this.send({ type: 'learn' });
      case 'rewind': case 'safepoint': this.ps = null; return undefined;
    }
  }

  update(dt, st, env = {}) {
    dt = clamp(num(dt), 0, 0.1); st = st || {}; this.st = st; const put = (k, v) => this.put(k, v), fp = (env.view || this.view) === 'first' ? 1 : 0, w = env.weather || {}, pos = st.pos || { x: 0, y: 0, z: 0 }, vel = st.vel || { x: 0, y: 0, z: 0 }, mode = st.mode || 'ready', v = num(st.speed, hyp(vel.x, vel.y, vel.z));
    const cam = env.camera || env.cam || {}, yaw = Number.isFinite(cam.yaw) ? cam.yaw : cam.dir ? Math.atan2(cam.dir.x, -cam.dir.z) : num(st.look && st.look.yaw, num(st.heading)), ear = cam.pos || { x: pos.x, y: pos.y + 1.6, z: pos.z }; this.yaw = yaw; this.tm += dt;
    const on = mode === 'ride' || mode === 'skate' || (mode === 'finish' && num(st.contact && st.contact.normalForce) > 0), es = env.surface || {}, ss = st.surface, tn = typeof ss === 'string' ? ss : (ss && ss.type) || es.type, type = SURF.includes(tn) ? tn : 'groomed', DEF = SNOW[type], sf = { depth: num(ss && ss.depth, num(es.depth, DEF[0])), hardness: num(ss && ss.hardness, num(es.hardness, DEF[1])) }, fresh = num(w.freshSnow), depth = Math.max(0, num(sf.depth)) * (type === 'groomed' || type === 'ice' ? 0.6 : 1) + (type === 'rock' || type === 'wood' || type === 'lake' ? 0.02 : 0.1) * fresh; this.surf = type; this.dep = depth;
    // —— 板和雪
    const slip = num(st.slip), sv = Math.abs(Math.sin(slip)) * v, N = num(st.contact && st.contact.normalForce) / 785, edge = num(st.edge), c = st.contact || {}, spray = st.spray || {};
    put('v', on ? v : 0); put('slipV', on ? sv : 0); put('edge', edge); put('side', num(c.toe) - num(c.heel)); put('carve', num(st.carve)); put('load', on ? Math.max(N, 0.14) : N); put('ground', on ? 1 : 0); // 换刃时有几十毫秒支撑力为 0，板仍蹭着雪：变轻但不断声；真正离地时 mode 是 air
    /* 按住 W：风贴着耳朵更响，板底跟着每一下发力更沉。速度越慢越少，慢的时候不装快 */
    const pw = st.pump && on ? clamp(num(st.pump.power, 1), 0, 1.2) : 0; this.pw = (this.pw || 0) + (pw - (this.pw || 0)) * (1 - Math.exp(-dt * (pw > (this.pw || 0) ? 18 : 6))); if (this.pw > 0.01) { const beat = st.pump && st.pump.kind === 'pump' ? 0.5 - 0.5 * Math.cos(2 * Math.PI * num(st.pump.phase)) : 0.5; put('load', on ? Math.max(N, 0.14) * (1 + 0.45 * this.pw * beat) : N); }
    put('sink', num(st.penetration)); put('hard', num(sf.hardness, 0.6)); put('depth', depth); put('spray', num(spray.rate)); put('temp', num(w.tempC, -5));
    SURF.forEach((s) => put('s_' + s, s === type ? 1 : 0));
    const n = st.normal || { x: 0, y: 1, z: 0 }, nl = hyp(n.x, n.z), cross = nl > 0.03 ? Math.abs(vel.x * n.z - vel.z * n.x) / nl : 0; put('cross', on ? cross : 0); // 压雪纹顺着坡走，横切多快就扫过多少条纹
    const rel = wrapPi(num(st.heading) + Math.PI / 2 - yaw), sideOut = Math.sign(num(spray.side, 0)) || Math.sign(edge); put('pan', Math.sin(rel) * sideOut * lerp(0.3, 0.5, fp) * smooth(0.05, 0.3, Math.abs(edge) + Math.abs(slip) * 0.5)); // 吃雪的那条刃在左耳还是右耳
    // —— 风
    const wx = num(w.windX), wz = num(w.windZ), rx = vel.x - wx, ry = num(vel.y), rz = vel.z - wz, moving = mode === 'lift' ? 0.6 : 1, reg = this._regions(env), sp = env.terrain ? this.probe.update(dt, env.terrain, pos, vel, yaw, mode === 'ride' ? v : 0, (o) => this.send(o)) : null, trees = clamp(num(env.trees, sp ? sp.trees : 0.9 * reg.forest)), wall = clamp(num(env.wall, sp ? sp.wall : 0.95 * reg.canyon)), shelter = 1 - 0.55 * trees - 0.3 * wall, U = hyp(vel.x - wx * shelter, ry, vel.z - wz * shelter); put('airU', U * moving * (1 + 0.16 * (this.pw || 0) * smooth(3, 10, v))); put('airAz', wrapPi(Math.atan2(rx, -rz) - yaw));
    const high = clamp(num(env.high, sp ? sp.high : 0)), amb = num(w.windSpeed, hyp(wx, wz)) * (1 + 0.5 * high + 0.25 * reg.summit); put('amb', amb); put('gust', num(w.gust, 0.2)); put('snowfall', num(w.snowfall)); put('high', high); put('trees', trees); put('wall', wall); put('wallL', num(env.wallL, sp ? sp.wallL : 26)); put('wallR', num(env.wallR, sp ? sp.wallR : 38)); put('cloud', num(w.cloud));
    const hour = env.hour, day = Number.isFinite(env.day) ? env.day : Number.isFinite(w.sunElev) ? smooth(-0.1, 0.12, w.sunElev) : Number.isFinite(hour) ? smooth(5.5, 7.5, hour) * smooth(20, 18, hour) : 1; put('day', day); REGIONS.forEach((r) => put('r_' + r, reg[r]));
    // —— 身体
    const p = this.ps, comp = num(st.compress), lat = num(st.lean && st.lean.lateral), av = st.angVel || { x: 0, y: 0, z: 0 }, g = num(st.gForce, 1); let mot = 0; if (p && dt > 0) mot = Math.abs(comp - p.comp) / dt * 0.45 + Math.abs(lat - p.lat) / dt * 0.35 + (mode === 'air' || mode === 'crash' ? hyp(av.x, av.y, av.z) * 0.13 : 0); if (mode === 'hike') mot += 0.2 * num(st.hike && st.hike.speed); if (mode === 'skate') mot += 0.35; this.ps = { comp, lat }; this.mot += (Math.min(mot, 1.6) - this.mot) * (1 - Math.exp(-dt * 9)); put('motion', this.mot); put('flap', smooth(9, 32, U)); put('drag', mode === 'crash' && st.crash ? v * smooth(0.0, 0.25, num(st.crash.t, 1)) : 0);
    const hs = num(st.hike && st.hike.speed), work = mode === 'hike' ? 0.35 + 0.5 * smooth(0, 0.35, num(n.y ? 1 - n.y : 0)) + 0.15 * smooth(0.05, 0.4, depth) : mode === 'skate' ? 0.55 : mode === 'ride' ? 0.12 + 0.3 * smooth(1.05, 2.4, g) + 0.18 * smooth(6, 24, v) + 0.1 * this.mot : mode === 'crash' ? 0.7 : 0.08, k = work > this.eff ? 0.05 : 0.025; this.eff += (work - this.eff) * (1 - Math.exp(-dt * k)); const E = Number.isFinite(env.stamina) ? Math.max(this.eff, 1 - env.stamina) : this.eff; put('effort', mode === 'hike' && hs < 0.05 ? E * 0.9 : E); put('breath', this.breath ? (mode === 'air' ? 0.05 : 1) : 0);
    if (mode === 'hike' && hs > 0.08) { // 脚步：跟着物理的步子走，半步一脚
      const ft = Math.floor(num(st.hike.phase) * 2); if (!['air', 'slide'].includes(st.hike.gait) && ft !== this.foot) { this.foot = ft; this.send({ type: 'step', foot: this.foot, surf: type, depth, temp: num(w.tempC, -5), a: 0.85 + 0.3 * smooth(0.3, 1.3, hs) }); }
    }
    { const ld = mode === 'hike' ? num(st.hike && st.hike.land) : 0; if (ld > 0.12 && !(this.land > 0.12)) this.send({ type: 'step', foot: 0, surf: type, depth, temp: num(w.tempC, -5), a: 0.9 + 0.9 * ld }); this.land = ld; } // 跳下来那一脚重一点
    const push = !!(st.skate && st.skate.push); if (push && !this.push) this.send({ type: 'push', surf: type, depth }); this.push = push;
    const grab = num(st.air && st.air.grab); if (grab && !this.grab) this.send({ type: 'grab', surf: type }); this.grab = grab; this.mode = mode;
    // —— 音乐、视角、定点声源
    const inp = (a) => clamp(num(a)); put('mSpeed', smooth(7, 24, v)); put('mDark', clamp(0.75 * num(w.snowfall) + 0.45 * (1 - day) + 0.2 * num(w.cloud) * inp(w.overcast ?? 0))); put('mWonder', 0); put('fp', fp); put('yaw', yaw); put('lift', mode === 'lift' ? 1 : 0); put('tier', this.tier);
    this._sources(env.sources, ear, yaw, dt); for (const [name, key] of [['master', 'g_master'], ['ride', 'g_ride'], ['wind', 'g_wind'], ['foley', 'g_foley'], ['ambience', 'g_amb'], ['music', 'g_music']]) put(key, name === 'music' && !this.music ? 0 : volGain(this.vol[name])); put('live', this.live * (env.paused ? 0.0 : 1)); return this.arr;
  }
  _regions(env) { // {forest: .7, …} 或 terrain.region() 的返回值 {id, weights: [8]}
    const o = {}; REGIONS.forEach((r) => (o[r] = 0)); let r = env.regions || env.region; if (typeof r === 'string') r = { [r]: 1 }; if (!r) return o; if (Array.isArray(r.weights)) { r.weights.forEach((x, i) => { if (REGIONS[i]) o[REGIONS[i]] = clamp(num(x)); }); return o; } if (r.weights) r = r.weights; for (const k in r) { const q = o[k] === undefined ? ALIAS[k] : k; if (q) o[q] = clamp(o[q] + num(r[k])); } return o;
  }
  _sources(list, ear, yaw, dt) { // 取最响的几个；同一声源一直待在同一个槽里，换源前先淡出
    const c = []; for (const s of list || []) { const kind = KIND[s.kind] || s.kind, ki = KINDS.indexOf(kind); if (ki < 1) continue; const dx = s.x - ear.x, dy = num(s.y, ear.y) - ear.y, dz = s.z - ear.z, d = hyp(dx, dy, dz), R = s.reach || REACH[kind] || 100; if (!(d < R)) continue; const fade = smooth(R, R * 0.6, d), q = num(s.gain, 1) * fade; c.push({ id: s.id ?? kind + '|' + Math.round(s.x) + '|' + Math.round(s.z), ki, q, d, az: Math.atan2(dx, -dz) - yaw, close: hyp(dx, dz), score: q / (1 + Math.pow(d / 14, 1.25)) }); }
    c.sort((a, b) => b.score - a.score); const n = this.tier < 1 ? 3 : SLOTS, keep = new Map(c.slice(0, n).map((x) => [x.id, x]));
    this.slots.forEach((s) => { const x = s.id !== null && keep.get(s.id); if (x) { s.x = x; keep.delete(s.id); s.idle = 0; } else if (s.id !== null) { s.x = null; s.idle = (s.idle || 0) + dt; if (s.idle > 0.8) s.id = null; } }); for (const x of keep.values()) { const s = this.slots.find((q, i) => q.id === null && i < n); if (s) { s.id = x.id; s.x = x; s.idle = 0; } }
    this.slots.forEach((s, i) => { if (s.x) { const x = s.x; this.put('k' + i, x.ki); this.put('a' + i, wrapPi(x.az) * smooth(0, 3, x.close)); this.put('d' + i, x.d); this.put('q' + i, x.q); } else this.put('q' + i, 0); });
  }
}
