/* 音频线程入口：收控制量和事件，跑引擎。 */
import { Engine } from './dsp/engine.js';
class SnowAudio extends AudioWorkletProcessor {
  constructor(o) {
    super(); const p = (o && o.processorOptions) || {}; this.e = new Engine(sampleRate, p.seed); this.dead = false; this.ms = 0; this.n = 0; this.bad = 0;
    this.port.onmessage = ({ data: m }) => { if (m.a) this.e.set(m.a); else if (m.e) this.e.event(m.e); else if (m.k) this.e.setOne(m.k, m.v); else if (m.solo !== undefined) this.e.solo = m.solo; else if (m.stop) this.dead = true; };
  }
  process(_, out) {
    if (this.dead) return false; const o = out[0], t = Date.now(); try { this.e.render(o[0], o[1] || o[0]); } catch (x) { if (!this.bad++) this.port.postMessage({ error: String((x && x.stack) || x) }); }
    this.ms += Date.now() - t; if (++this.n >= 750) { this.port.postMessage({ load: this.ms / (this.n * 128000 / sampleRate), voices: this.e.V.count, red: this.e.master.red }); this.ms = this.n = 0; } return true;
  }
}
registerProcessor('snow-audio', SnowAudio);
