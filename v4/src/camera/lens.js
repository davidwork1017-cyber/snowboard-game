/* 拍照用的景深：按焦距、光圈、对焦距离算弥散圆，只在拍照模式里多一次全屏绘制。 */
import * as THREE from 'three';
import { Pass } from '../render/common.js';
export class Lens {
  constructor(r, W) {
    this.r = r; this.W = W; this.p = new Pass(/* glsl */`
      uniform sampler2D tS; uniform highp sampler2D tD; uniform vec2 uNF; uniform float uF, uA, uAsp; float dep(vec2 u){ float z = texture2D(tD, u).r * 2. - 1.; return 2. * uNF.x * uNF.y / (uNF.y + uNF.x - z * (uNF.y - uNF.x)); }
      float coc(float d){ return clamp(uA * (d - uF) / max(d, .05), -.030, .030); } vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
      void main(){ float d0 = dep(vUv), c0 = coc(d0), r0 = abs(c0); vec3 s = lin(texture2D(tS, vUv).rgb); float w = 1., mx = r0; for (int i = 0; i < 72; i++) { float t = (float(i) + .5) / 72., a = float(i) * 2.399963, r = sqrt(t) * .030; vec2 u = vUv + vec2(cos(a) / uAsp, sin(a)) * r; float d = dep(u), c = abs(coc(d)); if (d > d0) c = min(c, r0); float k = smoothstep(r - .0016, r + .0016, c) / max(c * c * 9000., .35); vec3 q = lin(texture2D(tS, u).rgb); k *= 1. + 2.5 * smoothstep(.75, 1., dot(q, vec3(.33))); s += q * k; w += k; mx = max(mx, step(r, c) * c); } float a = smoothstep(.0008, .0025, mx); gl_FragColor = vec4(pow(s / w, vec3(1. / 2.2)), a); }`,
      { tS: { value: null }, tD: { value: null }, uNF: { value: new THREE.Vector2(.1, 32000) }, uF: { value: 5 }, uA: { value: 0 }, uAsp: { value: 1 } }, { transparent: true, blending: THREE.NormalBlending }); this.p.screen = true;
  }
  render(cam, o) { const u = this.p.u, P = this.W.post; u.tS.value = P.ldr.texture; u.tD.value = P.scene.depthTexture; u.uNF.value.set(cam.near, cam.far); u.uF.value = Math.max(0.3, o.focus); const f = o.mm / 1000; u.uA.value = (f * f / (o.fstop * Math.max(u.uF.value - f, 0.05))) / 0.024 * 0.5; u.uAsp.value = cam.aspect; if (u.uA.value > 0.0004) this.p.render(this.r, null); }
}
