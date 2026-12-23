/* 游戏声音的入口。全部实时合成，没有音频素材要下载。
   主线程只把物理状态换算成约 80 个控制量发给音频线程，画面掉帧不会让声音断续。 */
import { Control, DEFAULT_VOLUMES } from './control.js';
export { sourcesFromWorld, DEFAULT_VOLUMES } from './control.js';
const TIER = { low: 0, medium: 1, high: 2, ultra: 2 };
export function createAudio({ settings = {}, basePath, context, autoUnlock = true, onError } = {}) {
  let ctx = null, node = null, eng = null, starting = null, dead = false, sus = 0, frozen = false; const q = [], stats = { state: 'locked', load: 0, voices: 0, mode: 'none', nodes: 0, errors: 0 }, W = typeof window === 'undefined' ? null : window, doc = W && W.document;
  const post = (m) => { if (node) { if (eng) { if (m.a) eng.set(m.a); else if (m.e) eng.event(m.e); else if (m.k) eng.setOne(m.k, m.v); else if (m.solo !== undefined) eng.solo = m.solo; } else node.port.postMessage(m); } else if (m.e && q.length < 8 && ctx) q.push(m); };
  const fail = (e) => { stats.errors++; stats.lastError = String(e && e.message || e); if (onError) onError(e); }, C = new Control((e) => { if (!frozen) post({ e }); });
  const apply = (s = {}) => { const v = s.volumes || {}; for (const k in v) C.setVolume(k, v[k]); if ('music' in s && typeof s.music === 'boolean') C.music = s.music; if ('breath' in s) C.breath = !!s.breath; if (s.quality in TIER) C.tier = TIER[s.quality]; if (s.view) C.setView(s.view); }; apply(settings);
  const hidden = () => !!(doc && doc.hidden);
  async function build() {
    const AC = W && (W.AudioContext || W.webkitAudioContext); if (!context && !AC) { stats.mode = 'unsupported'; return false; } ctx = context || (() => { try { return new AC({ latencyHint: 'interactive', ...(C.tier < 1 ? { sampleRate: 32000 } : {}) }); } catch { return new AC(); } })();
    if (ctx.audioWorklet && W.AudioWorkletNode) try { await ctx.audioWorklet.addModule(basePath ? new URL('src/audio/worklet.js', new URL(basePath, W.location.href)).href : new URL('./worklet.js', import.meta.url).href); if (dead) return false; node = new W.AudioWorkletNode(ctx, 'snow-audio', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { seed: settings.seed } }); node.onprocessorerror = () => fail(new Error('音频线程出错')); node.port.onmessage = ({ data: m }) => { if (m.error) return fail(m.error); stats.load = m.load; stats.voices = m.voices; if (m.load > 0.45 && ++stats.hot > 3 && C.tier) C.tier = 0; else if (m.load <= 0.45) stats.hot = 0; }; stats.mode = 'worklet'; stats.hot = 0; } catch (e) { node = null; fail(e); }
    if (!node && !dead) { // 非安全来源（局域网 http）或旧浏览器没有 AudioWorklet：在主线程里跑同一个引擎，低档
      const { Engine } = await import('./dsp/engine.js'); eng = new Engine(ctx.sampleRate, settings.seed); node = ctx.createScriptProcessor(4096, 0, 2); node.onaudioprocess = (ev) => { try { eng.render(ev.outputBuffer.getChannelData(0), ev.outputBuffer.getChannelData(1)); } catch (e) { fail(e); } }; C.tier = 0; stats.mode = 'script';
    }
    if (dead) return false; node.connect(ctx.destination); stats.nodes = 1; post({ a: C.arr }); q.splice(0).forEach(post); return true;
  }
  /* 必须在用户点按、按键里调用一次；重复调用没有副作用。返回是否已经能出声 */
  async function unlock() {
    if (dead) return false; try { if (!starting) starting = build(); const early = ctx && ctx.state !== 'running' && !hidden() ? ctx.resume() : null; const ok = await starting; if (!ok) return false; if (early) await early; else if (ctx.state !== 'running' && !hidden()) await ctx.resume(); stats.state = ctx.state; if (ctx.state === 'running') off(); return ctx.state === 'running'; } catch (e) { fail(e); return false; }
  }
  const EV = ['pointerdown', 'pointerup', 'keydown', 'touchend'], tap = () => { unlock(); }, off = () => { if (doc) EV.forEach((e) => doc.removeEventListener(e, tap, true)); }, arm = () => { if (doc && autoUnlock) EV.forEach((e) => doc.addEventListener(e, tap, { capture: true, passive: true })); }; arm();
  const vis = () => { if (!ctx || dead) return; clearTimeout(sus); if (hidden()) { C.live = 0; C.put('live', 0); post({ a: C.arr }); sus = setTimeout(() => { if (!dead && hidden() && ctx.state === 'running') ctx.suspend().catch(() => {}); }, 260); } else { C.live = 1; C.ps = null; ctx.resume().then(() => { stats.state = ctx.state; if (ctx.state !== 'running') arm(); }, () => arm()); } }; if (doc) doc.addEventListener('visibilitychange', vis);
  return {
    unlock, stats,
    /* 每帧一次。simState = sim.state；env 见 docs/audio.md。sim.events 可以放在 env.events 里，也可以逐个调 event() */
    update(dt, simState, env = {}) { if (dead) return; try { const a = C.update(dt, simState, env); if (env.events) for (const e of env.events) C.event(e); if (node && !hidden()) post({ a }); if (ctx && ctx.state === 'interrupted') arm(); } catch (e) { fail(e); } },
    event(e) { if (!dead) try { C.event(typeof e === 'string' ? { type: e } : e); } catch (x) { fail(x); } },
    setVolume(group, v) { const ok = C.setVolume(group, v); return ok; }, getVolumes: () => ({ ...C.vol }), setMusic(on) { C.music = !!on; }, setBreath(on) { C.breath = !!on; }, setView(v) { C.setView(v); }, setQuality(s) { if (s in TIER) C.tier = TIER[s]; },
    debug: { solo: (k) => post({ solo: k || null }), put: (k, v) => { C.put(k, v); }, control: C, freeze: (b) => { frozen = b; }, raw: (arr) => post({ a: arr }), get context() { return ctx; }, get node() { return node; } },
    async dispose() { if (dead) return; dead = true; clearTimeout(sus); off(); if (doc) doc.removeEventListener('visibilitychange', vis); try { if (node) { if (!eng) node.port.postMessage({ stop: 1 }); node.disconnect(); if (eng) node.onaudioprocess = null; } if (ctx && !context) await ctx.close(); } catch { /* 已经关了 */ } node = eng = null; stats.state = 'closed'; stats.nodes = 0; },
  };
}
