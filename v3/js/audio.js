/* WebAudio 合成音效。只在用户第一次点击或按键后创建，没有外部音频文件。 */
(function () {
  'use strict';
  const SB = window.SB3, U = SB.U;
  const A = (SB.audio = { on: U.load('sound', true), ctx: null });
  A.unlock = function () {
    if (A.ctx) { if (A.ctx.state === 'suspended' && A.on) A.ctx.resume().catch(() => {}); return; }
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return; // 还没有有效的用户手势，先不创建
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try {
      const c = (A.ctx = new AC()), len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      A.noise = buf; A.out = c.createGain(); A.out.gain.value = A.on ? 0.8 : 0; const cp = c.createDynamicsCompressor(); A.out.connect(cp); cp.connect(c.destination);
      const loop = (type, f, q) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b); b.connect(g); g.connect(A.out); s.start(0, Math.random()); return { f: b.frequency, g: g.gain }; };
      A.wind = loop('bandpass', 400, 0.7); A.glide = loop('bandpass', 1500, 0.8); A.carve = loop('highpass', 2600, 0.6);
    } catch (e) { A.ctx = null; }
  };
  A.set = function (on) { A.on = on; U.save('sound', on); if (on) A.unlock(); if (A.ctx) A.out.gain.setTargetAtTime(on ? 0.8 : 0, A.ctx.currentTime, 0.05); };
  A.update = function (sim, active) { // 连续声：风、滑行、切雪
    if (!A.ctx) return;
    const t = A.ctx.currentTime, k = active ? U.clamp(sim.speed / 28, 0, 1.2) : 0, gr = active && !sim.air ? 1 : 0, to = (p, v) => p.setTargetAtTime(v, t, 0.07);
    to(A.wind.g, 0.02 * (active ? 1 : 0.4) + 0.2 * k * k * (sim.air ? 1.25 : 1)); to(A.wind.f, 280 + 760 * k); to(A.glide.g, gr * 0.07 * Math.min(1, k * 1.6)); to(A.glide.f, 900 + 1100 * k);
    to(A.carve.g, gr * Math.min(0.2, (Math.abs(sim.steer) * 0.05 + sim.slip * 0.014 + (sim.brake ? 0.12 : 0)) * Math.min(1, k * 2.4)));
  };
  function tone(f, at, len, vol, type, f2) { const c = A.ctx, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.type = type || 'sine'; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + len); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0004, t + len); o.connect(g); g.connect(A.out); o.start(t); o.stop(t + len + 0.03); }
  function puff(at, len, vol, type, f, f2) { const c = A.ctx, t = c.currentTime + at, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = A.noise; b.type = type; b.frequency.setValueAtTime(f, t); if (f2) b.frequency.exponentialRampToValueAtTime(f2, t + len); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0004, t + len); s.connect(b); b.connect(g); g.connect(A.out); s.start(t, Math.random()); s.stop(t + len + 0.03); }
  const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
  A.play = function (type, d) {
    if (!A.ctx || !A.on) return;
    const st = (n) => 523.25 * Math.pow(2, n / 12);
    if (type === 'jump') puff(0, 0.24, 0.2, 'bandpass', 500, 1900);
    else if (type === 'land') { const k = U.clamp(d.impact / 9, 0.25, 1); tone(120, 0, 0.16, 0.4 * k, 'sine', 48); puff(0, 0.22, 0.3 * k, 'lowpass', 1400, 300); }
    else if (type === 'gate') { const n = PENTA[Math.min(9, d.combo - 1)]; tone(st(n), 0, 0.4, 0.15, 'triangle'); tone(st(n + 7), 0.06, 0.45, 0.1, 'triangle'); }
    else if (type === 'miss') { tone(233, 0, 0.17, 0.13, 'triangle'); tone(185, 0.13, 0.28, 0.13, 'triangle'); }
    else if (type === 'trick') [0, 4, 7, 12].forEach((n, i) => tone(st(n), i * 0.06, 0.38, 0.11, 'triangle'));
    else if (type === 'crash') { tone(160, 0, 0.3, 0.55, 'sine', 40); puff(0, 0.6, 0.5, 'lowpass', 2600, 200); if (d.kind === 'tree' || d.kind === 'rock') puff(0, 0.07, 0.6, 'bandpass', 900); }
    else if (type === 'bump' || type === 'thud') tone(110, 0, 0.14, 0.3, 'sine', 50);
    else if (type === 'finish') [0, 4, 7, 12, 7, 12, 16].forEach((n, i) => tone(st(n), i * 0.11, 0.6, 0.13, 'triangle'));
    else if (type === 'click') tone(660, 0, 0.07, 0.08, 'triangle');
  };
})();
