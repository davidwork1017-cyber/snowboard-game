/* ============================================================
 * audio.js —— WebAudio 合成音效（无外部音频文件）
 * 风声：循环噪声 + 低通滤波，音量随速度变化；
 * 跳跃 / 得分 / 摔倒 / 终点：振荡器与噪声包络合成。
 * 必须在用户首次点击后 init()（浏览器自动播放策略）。
 * ============================================================ */
(function () {
  'use strict';

  function SoundFX() {
    this.ctx = null;
    this.master = null;
    this.windGain = null;
    this.windFilter = null;
    this.muted = !!SB.MUTE;
    this.started = false;
  }

  SoundFX.prototype.init = function () {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(this.ctx.destination);

    // —— 循环风声：白噪声 -> 低通 -> 增益 ——
    const len = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 480;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(this.windFilter).connect(this.windGain).connect(this.master);
    noise.start();
    this.started = true;
  };

  SoundFX.prototype.setMuted = function (m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05);
  };

  // speed01: 0..1 速度归一化；turn: 转向强度
  SoundFX.prototype.updateWind = function (speed01, turn) {
    if (!this.ctx || !this.windGain) return;
    const t = this.ctx.currentTime;
    const target = 0.02 + speed01 * 0.16 + turn * 0.05;
    this.windGain.gain.setTargetAtTime(target, t, 0.12);
    this.windFilter.frequency.setTargetAtTime(380 + speed01 * 1500, t, 0.15);
  };

  SoundFX.prototype._tone = function (freq0, freq1, dur, type, vol, when) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + (when || 0);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq0, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  };

  SoundFX.prototype._noiseBurst = function (dur, vol, freq) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq || 900;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(this.master);
    src.start(t0);
  };

  SoundFX.prototype.jump = function () { this._tone(280, 620, 0.18, 'triangle', 0.22); };
  SoundFX.prototype.ramp = function () { this._tone(220, 760, 0.28, 'sawtooth', 0.12); this._noiseBurst(0.25, 0.12, 1400); };
  SoundFX.prototype.gate = function (combo) {
    const base = 620 + Math.min(combo, 8) * 40;
    this._tone(base, base, 0.1, 'sine', 0.2);
    this._tone(base * 1.5, base * 1.5, 0.16, 'sine', 0.18, 0.08);
  };
  SoundFX.prototype.miss = function () { this._tone(300, 180, 0.22, 'square', 0.1); };
  SoundFX.prototype.trick = function () {
    this._tone(523, 523, 0.1, 'triangle', 0.2);
    this._tone(659, 659, 0.1, 'triangle', 0.2, 0.09);
    this._tone(784, 1046, 0.22, 'triangle', 0.22, 0.18);
  };
  SoundFX.prototype.crash = function () {
    this._noiseBurst(0.5, 0.5, 700);
    this._tone(160, 45, 0.5, 'sawtooth', 0.25);
  };
  SoundFX.prototype.finish = function () {
    [523, 659, 784, 1046].forEach((f, i) => this._tone(f, f, 0.22, 'triangle', 0.22, i * 0.13));
  };

  SB.SoundFX = SoundFX;
})();
