/* 存档：localStorage，带版本号和校验。写的时候 a、b 两份轮换，坏了一份用另一份；两份都坏就从头开始，原文另存一份备查。
   localStorage 不可用（隐私模式、被禁用、已满）时只在内存里记，status.persistent 为 false，界面据此提示。
   幽灵回放单独存，每条一个键，坏了只丢那一条。 */
export const VERSION = 1;
export const SETTINGS = { quality: 'auto', view: 'third', shake: 0.6, goggles: 'light', tumble: 'full', assist: 'standard', master: 0.8, fx: 0.9, wind: 0.7, music: 0.5, units: 'kmh', rumble: true, look: 1, invertY: false, lookMode: 'lock', autoLook: true, advanced: false, slowmo: true, splash: 'full', lang: '', keys2: true, hud: 'auto', tips: true, guide: true, touchSide: 'right', bind: {} };
const ENUM = { quality: ['auto', 'low', 'mid', 'high', 'ultra'], view: ['third', 'first'], goggles: ['none', 'light', 'full'], tumble: ['full', 'soft', 'off'], assist: ['casual', 'standard', 'real'], units: ['kmh', 'mph', 'ms'], hud: ['auto', 'full', 'off'], touchSide: ['right', 'left'], lookMode: ['lock', 'hold'], splash: ['off', 'low', 'full'], lang: ['', 'zh', 'en'] };
const RANGE = { shake: [0, 1], master: [0, 1], fx: [0, 1], wind: [0, 1], music: [0, 1], look: [0.3, 2.5] };
export const blank = () => ({ seen: {}, clue: {}, regions: {}, fog: '', lines: {}, acts: {}, gear: {}, got: {}, env: { weather: 'auto', time: 'auto' }, lessons: {}, stats: { time: 0, dist: 0, drop: 0, crash: 0, top: 0, air: 0 }, style: 'free', styles: { free: 1 }, moves: {}, fav: {}, off: {}, task: {}, school: {}, last: null, marker: null, perf: {}, settings: { ...SETTINGS, bind: {} } });
/* 从旧版本逐级升上来：MIGRATE[n] 把 n 版的数据改成 n + 1 版 */
export const MIGRATE = {};

const isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o), num = (v) => typeof v === 'number' && Number.isFinite(v);
export function sum(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); }
export function cleanSettings(o) {
  const r = { ...SETTINGS, bind: {} }; if (!isObj(o)) return r; if (typeof o.goggles === 'boolean') o = { ...o, goggles: o.goggles ? 'light' : 'none' }; // 早先雪镜只有开关
  for (const k in SETTINGS) { const v = o[k]; if (v === undefined || k === 'bind') continue; if (ENUM[k]) { if (ENUM[k].includes(v)) r[k] = v; } else if (RANGE[k]) { if (num(v)) r[k] = Math.min(RANGE[k][1], Math.max(RANGE[k][0], v)); } else if (typeof v === typeof SETTINGS[k]) r[k] = v; }
  if (isObj(o.bind)) for (const k of Object.keys(o.bind).slice(0, 60)) if (Array.isArray(o.bind[k])) r.bind[k] = o.bind[k].filter((c) => typeof c === 'string' && c.length < 24).slice(0, 3);
  /* 早先的键位里 Q、Tab 没用或另有用处，E 只管互动。自己改过的方向键照旧，其余让给新动作 */
  if (!o.keys2) for (const k of Object.keys(r.bind)) { r.bind[k] = r.bind[k].filter((c) => !['KeyQ', 'KeyE', 'Tab'].includes(c)); if (!r.bind[k].length || ['interact', 'safe', 'photo', 'hud', 'skip'].includes(k)) delete r.bind[k]; } return r;
}
/* 把任意来路的数据整理成能用的样子：缺的补上，类型不对的丢掉 */
export function clean(o) {
  const d = blank(); if (!isObj(o)) return d; const flags = (s) => { const r = {}; if (isObj(s)) for (const k of Object.keys(s).slice(0, 400)) if (num(s[k]) || s[k] === true) r[k] = +s[k]; return r; };
  for (const k of ['seen', 'clue', 'regions', 'got', 'lessons', 'styles', 'fav', 'off', 'task', 'school']) d[k] = flags(o[k]); if (typeof o.fog === 'string' && o.fog.length < 8000) d.fog = o.fog;
  const rec = (s) => { const r = {}; if (isObj(s)) for (const k of Object.keys(s).slice(0, 200)) { const v = s[k]; if (!isObj(v) || !isObj(v.best)) continue; const b = {}; for (const q in v.best) if (num(v.best[q]) || typeof v.best[q] === 'string') b[q] = v.best[q]; else if (Array.isArray(v.best[q])) b[q] = v.best[q].filter(num).slice(0, 80); r[k] = { runs: num(v.runs) ? v.runs : 1, best: b, ...(typeof v.kind === 'string' ? { kind: v.kind } : {}) }; } return r; }; d.lines = rec(o.lines); d.acts = rec(o.acts);
  for (const k of ['gear', 'env']) if (isObj(o[k])) for (const q in o[k]) if (typeof o[k][q] === 'string') d[k][q] = o[k][q]; if (isObj(o.stats)) for (const k in d.stats) if (num(o.stats[k])) d.stats[k] = Math.max(0, o.stats[k]);
  if (isObj(o.stats) && num(o.stats.walk) && o.stats.walk > 0) d.school.walk = Math.max(d.school.walk || 0, o.stats.walk); /* 主线版本把步行次数记在 stats 里，两边取大的 */ d.styles.free = 1; if (typeof o.style === 'string' && d.styles[o.style]) d.style = o.style; if (isObj(o.moves)) for (const k of Object.keys(o.moves).slice(0, 200)) { const m = o.moves[k]; if (isObj(m) && num(m.n)) d.moves[k] = { n: m.n, perfect: num(m.perfect) ? m.perfect : 0, best: num(m.best) ? m.best : 0 }; }
  const pt = (p) => (isObj(p) && num(p.x) && num(p.z) ? { x: p.x, z: p.z, ...(num(p.yaw) ? { yaw: p.yaw } : {}) } : null); d.last = pt(o.last); d.marker = pt(o.marker); if (isObj(o.perf)) { const p = o.perf; if (ENUM.quality.includes(p.tier) && p.tier !== 'auto') d.perf.tier = p.tier; if (num(p.ms)) d.perf.ms = p.ms; if (typeof p.key === 'string' && p.key.length < 40 && num(p.k)) { d.perf.key = p.key; d.perf.k = Math.min(1, Math.max(0.3, p.k)); } } d.settings = cleanSettings(o.settings); return d;
}

export class Store {
  constructor({ storage, key = 'luoxian' } = {}) {
    this.key = key; this.mem = new Map(); this.status = { persistent: true, recovered: null, error: null }; this.seq = 0;
    try { this.ls = storage === undefined ? globalThis.localStorage : storage; const k = key + '.t'; this.ls.setItem(k, '1'); if (this.ls.getItem(k) !== '1') throw new Error('读回不一致'); this.ls.removeItem(k); } catch (e) { this.ls = null; this.status.persistent = false; this.status.error = String((e && e.message) || e); }
    this.data = this._load();
  }
  _get(k) { try { return this.ls ? this.ls.getItem(k) : this.mem.has(k) ? this.mem.get(k) : null; } catch { return null; } }
  _set(k, v) { if (!this.ls) { this.mem.set(k, v); return true; } try { this.ls.setItem(k, v); return true; } catch (e) { this.status.error = String((e && e.name) || e); return false; } }
  _del(k) { try { if (this.ls) this.ls.removeItem(k); else this.mem.delete(k); } catch { /* 删不掉就算了 */ } }
  _read(k) { const raw = this._get(k); if (raw === null) return null; try { const o = JSON.parse(raw); if (!isObj(o) || typeof o.body !== 'string' || sum(o.body) !== o.sum) return { bad: raw }; let v = o.v, d = JSON.parse(o.body); if (!num(v)) return { bad: raw }; while (v < VERSION && MIGRATE[v]) d = MIGRATE[v++](d); return { seq: o.seq || 0, v, d, raw }; } catch { return { bad: raw }; } }
  _load() {
    const a = this._read(this.key + '.a'), b = this._read(this.key + '.b'), ok = [a, b].filter((q) => q && !q.bad).sort((p, q) => q.seq - p.seq), bad = [a, b].filter((q) => q && q.bad);
    if (bad.length) this._set(this.key + '.bad', bad[0].bad.slice(0, 200000)); if (!ok.length) { if (bad.length) this.status.recovered = 'reset'; return blank(); }
    if (bad.length) this.status.recovered = 'backup'; this.seq = ok[0].seq; if (ok[0].v > VERSION) this._set(this.key + '.v' + ok[0].v, ok[0].raw); /* 比程序新的存档：留一份原样，尽量读能读的 */ return clean(ok[0].d);
  }
  save() {
    const body = JSON.stringify(this.data), txt = JSON.stringify({ v: VERSION, seq: this.seq + 1, sum: sum(body), body }), k = this.key + (this.seq % 2 ? '.a' : '.b'); let ok = this._set(k, txt);
    for (let i = 0; !ok && this.ls && i < 60; i++) { const g = this.ghosts(); if (!g.length) break; this.dropGhost(g[0].id); ok = this._set(k, txt); } // 满了先丢最旧的回放
    if (ok) this.seq++; this.status.persistent = !!this.ls && ok; return ok;
  }
  /* 玩过没有：找到过地方、滑过、上过课都算 */
  get played() { const d = this.data; return Object.keys(d.seen).length > 0 || d.stats.dist > 0 || Object.keys(d.lines).length > 0 || Object.keys(d.acts).length > 0 || !!d.school.keys || !!d.school.basic; }
  reset() { this.status.recovered = null; const s = this.data.settings, pf = this.data.perf; for (const g of this.ghosts()) this.dropGhost(g.id); this.data = blank(); this.data.settings = s; this.data.perf = pf; this.save(); this.save(); }
  export() { return JSON.stringify({ v: VERSION, data: this.data }); }
  import(txt) { const o = JSON.parse(txt); if (!isObj(o) || !num(o.v) || !isObj(o.data)) throw new Error('不是存档文件'); let d = o.data; for (let v = o.v; v < VERSION && MIGRATE[v]; v++) d = MIGRATE[v](d); this.data = clean(d); return this.save(); }

  /* 幽灵回放 */
  ghosts() { try { return JSON.parse(this._get(this.key + '.gi') || '[]').filter((g) => isObj(g) && typeof g.id === 'string'); } catch { return []; } }
  putGhost(id, txt) { const max = 1500000; let l = this.ghosts().filter((g) => g.id !== id), total = l.reduce((s, g) => s + (g.n || 0), 0); while (l.length && total + txt.length > max) { total -= l[0].n || 0; this._del(this.key + '.g.' + l[0].id); l.shift(); } const ok = this._set(this.key + '.g.' + id, sum(txt) + ':' + txt); if (ok) l.push({ id, n: txt.length }); this._set(this.key + '.gi', JSON.stringify(l)); return ok; }
  getGhost(id) { const s = this._get(this.key + '.g.' + id); if (!s) return null; const i = s.indexOf(':'), t = s.slice(i + 1); return sum(t) === s.slice(0, i) ? t : null; }
  dropGhost(id) { this._del(this.key + '.g.' + id); this._set(this.key + '.gi', JSON.stringify(this.ghosts().filter((g) => g.id !== id))); }
}
