/* 夜里：世界按月亮的方向照常打光，这里把曝光压低、色调推冷、降饱和，再加一层星星。 */
import * as THREE from 'three';
const mix = (a, b, f) => a + (b - a) * f;
export class Night {
  constructor(W) {
    this.W = W; this.k = 0; this.sat = W.post.pOut.u.uSat.value; const N = 2200, P = new Float32Array(N * 3), S = new Float32Array(N * 2); let r = 1234567; const R = () => ((r = (r * 48271) % 2147483647) / 2147483647);
    for (let i = 0; i < N; i++) { const y = 0.02 + 0.98 * R(), a = R() * Math.PI * 2, c = Math.sqrt(1 - y * y); P.set([Math.cos(a) * c, y, Math.sin(a) * c], i * 3); S.set([Math.pow(R(), 7), R()], i * 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aS', new THREE.BufferAttribute(S, 2)); this.u = { uK: { value: 0 }, uH: { value: 720 }, uT: { value: 0 } };
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, vertexShader: 'attribute vec2 aS; uniform float uK, uH, uT; varying vec3 vC; void main(){ vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 20000., 1.); gl_Position = p; float m = .12 + aS.x * 2.2; gl_PointSize = max(1.4, uH * (.0016 + .0028 * aS.x)); vC = mix(vec3(1., .86, .72), vec3(.72, .84, 1.), aS.y) * m * uK * smoothstep(.02, .30, position.y) * (.85 + .15 * sin(uT * (2. + aS.y * 5.) + aS.y * 40.)); }', fragmentShader: 'varying vec3 vC; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(vC * smoothstep(.5, .1, d), 1.); }' })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.visible = false; W.scene.add(this.mesh);
  }
  /* 在 W.update 之后、W.render 之前调用 */
  update(n, t, cloud, h) {
    const W = this.W, e = mix(1, 0.21, n); W.post.pOut.u.uSat.value = this.sat * mix(1, 0.62, n); this.mesh.visible = n > 0.02; if (n <= 0) return; W.exposure *= e; W.key *= e; const T = [0.62, 0.90, 1.42]; W.tint = W.tint.map((v, i) => v * mix(1, T[i], n)); this.u.uK.value = n * n * Math.max(0, 1 - cloud * 1.15) * 1.5 / W.exposure; this.u.uH.value = h; this.u.uT.value = t;
  }
}
