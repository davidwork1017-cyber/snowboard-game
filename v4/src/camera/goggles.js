/* 第一人称雪镜：镜框虚边、镜片染色、雪粒、水滴（折射画面）、起雾。画在成片之上，一次全屏绘制；不开时零开销。
   const g = new Goggles(renderer, W); g.update(dt, st, weather, camera); g.render(); 开关 g.on，强度 g.amount 0..1。 */
import * as THREE from 'three';
import { Pass } from '../render/common.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export class Goggles {
  constructor(r, W) {
    this.r = r; this.W = W; this.on = true; this.amount = 1; this.wet = 0; this.ice = 0; this.fog = 0; this.run = 0; this.t = 0;
    this.p = new Pass(/* glsl */`
      uniform sampler2D tS; uniform float uAsp, uWet, uIce, uFog, uRun, uT, uAmt; uniform vec3 uTint;
      float h1(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
      vec3 h3(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
      /* 水滴：xy 折射偏移，z 覆盖。每格一滴，慢慢变大后沿气流滑走 */
      vec3 drops(vec2 p, float n, float k, float sd){ vec2 q = p * n, i = floor(q), f = fract(q) - .5; vec3 r = h3(i + sd); float life = fract(uT * (.018 + .03 * r.z) + r.x); float on = step(r.y, k); vec2 c = (r.xz - .5) * .55; c += normalize(p + vec2(.001, .30)) * life * life * uRun * .32; vec2 d = f - c; d.x *= 1.12; float w = vn(q * 5. + r.xy * 9.) * .05; float rad = (.07 + .15 * r.z * r.z) * smoothstep(0., .12, life) * smoothstep(1., .86, life); float l = length(d) + w; float m = smoothstep(rad, rad * .82, l) * on * step(.02, rad); return vec3(-d / max(rad, .02) * m, m); }
      /* 雪粒：不规则小冰团，慢慢化掉 */
      float flakes(vec2 p, float n, float k){ vec2 q = p * n, i = floor(q), f = fract(q) - .5; vec3 r = h3(i + 71.); float life = fract(uT * (.025 + .05 * r.x) + r.y); vec2 d = f - (r.zy - .5) * .6; float a = atan(d.y, d.x), rad = (.05 + .16 * r.x * r.x) * (1. - life) * (.80 + .10 * sin(a * 5. + r.z * 20.) + .45 * (vn(d * 9. + r.xy * 30.) - .4)); return smoothstep(rad, rad * .1, length(d)) * .6 * step(r.z, k); }
      void main(){ vec2 p = (vUv - .5) * vec2(uAsp, 1.); 
        /* 镜框：上缘平、下缘有鼻梁缺口，离眼很近所以是虚的 */
        vec2 e = vec2(abs(p.x) / (uAsp * .5), p.y / .5); float nose = .15 * exp(-e.x * e.x * 18.); float bot = -1.03 + nose + .10 * e.x * e.x, top = 1.05 - .07 * e.x * e.x; float ex = pow(clamp(e.x, 0., 2.), 3.); float d = min(min(top - e.y, e.y - bot) * .5, (1.07 - ex * (1. + .10 * e.y * e.y)) * .55 * uAsp * .5); float fr = 1. - smoothstep(-.03, .11, d); float rim = smoothstep(.0, .14, d) * smoothstep(.34, .10, d);
        vec3 dr = drops(p, 5., uWet * .42, 3.) * vec3(1., 1., smoothstep(.30, .55, vn(p * 2.3 + 5.))) + drops(p + 3.7, 12., uWet * .34, 9.) * vec3(1., 1., smoothstep(.45, .62, vn(p * 3.1 + 11.))); dr.z = min(dr.z, 1.); float fk = max(flakes(p + vn(p * 7.) * .05, 7., uIce * .42), flakes(p + 1.3 + vn(p * 9.) * .05, 14., uIce * .55) * smoothstep(.35, .6, vn(p * 2.7 + 3.))); float edge = smoothstep(.42, .0, d + (vn(p * 5.) - .5) * .10); float fg = uFog * (.30 + .70 * edge) * (1. - .8 * dr.z);
        vec3 add = vec3(0.); float T = 1.; 
        if (dr.z > .003) { vec2 u = clamp(vUv + dr.xy * vec2(-.10 / uAsp, -.10), .002, .998); vec3 s = texture2D(tS, u).rgb; float hl = smoothstep(.55, .95, dot(normalize(vec3(dr.xy, .7)), normalize(vec3(-.5, .7, .6)))); s = s * (.90 - .22 * dot(dr.xy, dr.xy)) + hl * .16; add = s * dr.z; T = 1. - dr.z; }
        if (fg > .003) { vec3 s = (texture2D(tS, vec2(.5, .62)).rgb + texture2D(tS, vec2(.25, .5)).rgb + texture2D(tS, vec2(.75, .5)).rgb) / 3.; s = mix(s, vec3(dot(s, vec3(.33))), .4) * .97 + .02; add = mix(add, s, fg); T *= 1. - fg; }
        if (fk > .003) { add = mix(add, vec3(.80, .84, .89) * (.75 + .3 * texture2D(tS, vUv).g), fk * .85); T *= 1. - fk * .85; }
        vec3 tint = mix(vec3(1.), uTint, uAmt); T *= dot(tint, vec3(.33)); add *= tint; add += (tint - dot(tint, vec3(.33))) * .30 * T; add += vec3(.012, .016, .022) * rim * uAmt; /* 镜框内侧一圈漫反射 */
        float k = fr * uAmt; add = mix(add, vec3(.020, .021, .024) * (1. + .8 * smoothstep(.0, 1., d * 12. + .6)), k); T *= 1. - k; gl_FragColor = vec4(add, T); }`,
      { tS: { value: null }, uAsp: { value: 1 }, uWet: { value: 0 }, uIce: { value: 0 }, uFog: { value: 0 }, uRun: { value: 0 }, uT: { value: 0 }, uAmt: { value: 1 }, uTint: { value: new THREE.Vector3(1.0, .955, .90) } },
      { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  }
  reset() { this.wet = this.ice = this.fog = 0; }
  splash(k) { this.ice = Math.min(1, this.ice + k); this.wet = Math.min(1, this.wet + k * 0.4); }
  /* 雪粒来自降雪和板前的雪粉，化成水滴；停下来喘气会起雾，跑起来风一吹就散 */
  update(dt, st, w) {
    const sp = st.speed || 0, sn = w.snowfall * (0.25 + 0.75 * Math.min(1, sp / 14)), rate = st.spray ? Math.min(1, st.spray.rate / 40) : 0; this.t += dt * (0.6 + Math.min(1.4, sp / 14)); const go = (v, to, up, dn) => v + (to - v) * (1 - Math.exp(-dt * (to > v ? up : dn))); this.ice = go(this.ice, clamp(sn * 0.9 + Math.max(0, rate - 0.45) * 0.3, 0, 1), 0.30, 0.16); this.wet = go(this.wet, clamp(sn * 0.55 + this.ice * 0.35, 0, 1), 0.07, 0.04); const work = st.mode === 'hike' ? 0.62 : st.mode === 'skate' ? 0.4 : sp < 1 ? 0.22 : 0; this.fog = go(this.fog, work * clamp(0.6 - w.tempC * 0.03, 0.4, 1) * (0.7 + 0.3 * w.snowfall) + 0.10 * w.snowfall, 0.05, 0.05 + 0.03 * sp); this.run = go(this.run, Math.min(1, sp / 16), 2, 2);
  }
  render() { if (!this.on) return; const u = this.p.u, P = this.W.post, s = this.r.getSize(new THREE.Vector2()); u.tS.value = P.ldr ? P.ldr.texture : null; if (!u.tS.value) return; u.uAsp.value = s.x / s.y; u.uWet.value = Math.max(0, this.wet - 0.03) * this.amount; u.uIce.value = Math.max(0, this.ice - 0.06) * this.amount; u.uFog.value = this.fog * this.amount; u.uRun.value = this.run; u.uT.value = this.t; u.uAmt.value = 1; this.p.render(this.r, null); }
}
