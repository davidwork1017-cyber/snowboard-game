/* 山路上的木牌：一根旧木桩、两三块箭头板、一根插着橙色小旗的竹竿，顶上压着雪。位置读内容表里 kind 为 sign 的地点。
   全部牌子一次绘制；地形还没到的先不立。 */
import * as THREE from 'three';
import { lit } from '../render/common.js';
import { L, onLang } from '../i18n/index.js';
const SEE = 1300;
/* 收集带颜色和部位编号的几何。k：0 木桩 1 木板 2 雪 3 旗布 4 竹竿 5 红漆 */
class Parts {
  constructor() { this.p = []; this.n = []; this.c = []; this.k = []; this.u = []; }
  /* slot：文字板是第几块，其它为 -1 */
  add(g, m, col, k, slot = -1) { const q = (g.index ? g.toNonIndexed() : g).applyMatrix4(m), a = q.attributes.position, b = q.attributes.normal, w = q.attributes.uv, c = new THREE.Color(col); for (let i = 0; i < a.count; i++) { this.p.push(a.getX(i), a.getY(i), a.getZ(i)); this.n.push(b.getX(i), b.getY(i), b.getZ(i)); this.c.push(c.r, c.g, c.b); this.k.push(k); this.u.push(w ? w.getX(i) : 0, w ? w.getY(i) : 0, slot); } return this; }
  build() { const g = new THREE.BufferGeometry(); for (const [n, a, s] of [['position', this.p, 3], ['normal', this.n, 3], ['color', this.c, 3], ['aK', this.k, 1], ['aU', this.u, 3]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); return g; }
}
const M = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
/* 一头尖的箭头板，边角不齐 */
function plank(len, h, seed) { const r = (i) => ((Math.sin(seed * 12.9 + i * 78.2) * 43758.5) % 1) * 0.012, s = new THREE.Shape([[-len * 0.42, -h / 2 + r(1)], [len * 0.40, -h / 2 + r(2)], [len * 0.58, r(3)], [len * 0.40, h / 2 + r(4)], [-len * 0.42, h / 2 + r(5)], [-len * 0.40 + r(6), 0]].map(([x, y]) => new THREE.Vector2(x, y))); return new THREE.ExtrudeGeometry(s, { depth: 0.032, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 }); }
/* 板上的字：所有牌子共用一张图，一行一句，每块牌子按行号取 */
const ROWS = 32, RW = 320, RH = 48, SAYS = ['往下都是路', '慢点滑', '看脚下', '缆车不等人', '有树，看着点', '别赶', '雪软，摔不疼', '天黑前下山'];
function letters(list) {
  const c = document.createElement('canvas'); c.width = RW; c.height = RH * ROWS; const g = c.getContext('2d'); g.textBaseline = 'middle'; g.textAlign = 'center'; const say = SAYS.slice(0, Math.max(0, ROWS - list.length));
  const draw = () => { g.clearRect(0, 0, RW, RH * ROWS); g.fillStyle = '#fff'; [...list.map((p) => p.name), ...say].slice(0, ROWS).map((s) => L(s)).forEach((t, k) => { g.save(); g.translate(RW / 2, RH * (k + 0.5) + 1); g.rotate(((k * 37) % 7 - 3) * 0.004); let z = 38; do { g.font = `600 ${z}px "Kaiti SC", KaiTi, "Noto Serif CJK SC", "Songti SC", serif`; z -= 2; } while (g.measureText(t).width > RW - 24 && z > 16); g.fillText(t, 0, 0); g.restore(); }); }; draw();
  const x = new THREE.CanvasTexture(c); x.generateMipmaps = true; x.minFilter = THREE.LinearMipmapLinearFilter; x.anisotropy = 4; onLang(() => { draw(); x.needsUpdate = true; }); return { x, row: (i) => [i, list.length + (i * 2) % say.length, list.length + (i * 2 + 1) % say.length] };
}
function model() {
  const b = new Parts(), post = new THREE.CylinderGeometry(0.058, 0.075, 2.9, 9, 4); { const p = post.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.08 * Math.sin(a * 3 + p.getY(i) * 2); p.setX(i, p.getX(i) * k + 0.018 * Math.sin(p.getY(i) * 1.7)); p.setZ(i, p.getZ(i) * k); } post.computeVertexNormals(); }
  b.add(post, M(0, 0.95, 0, 0.03, 0, -0.035), 0x6a5a49, 0);
  [[1.02, 0.235, 2.02, 0.10, 0.05, 0x7a5f43, 1], [0.86, 0.205, 1.72, -0.55, -0.06, 0x857058, 2], [0.78, 0.19, 1.45, Math.PI + 0.35, 0.03, 0x6f5a46, 3]].forEach(([l, h, y, ry, rz, col, s]) => { const m = M(0, y, 0, 0, ry, rz), o = new THREE.Matrix4().makeTranslation(0.05, 0, 0.066); b.add(plank(l, h, s), m.clone().multiply(o), col, 1); b.add(new THREE.PlaneGeometry(l * 0.80, l * 0.80 * RH / RW), m.clone().multiply(new THREE.Matrix4().makeTranslation(0.05, 0, 0.066 + 0.0385)), s === 1 ? 0xf25a32 : 0xe4e0d4, 5, s - 1); const cap = new THREE.CapsuleGeometry(0.030, l * 0.72, 3, 8); cap.rotateZ(Math.PI / 2).scale(1, 0.75, 1.25); b.add(cap, m.clone().multiply(new THREE.Matrix4().makeTranslation(0.02, h / 2 + 0.012, 0.08)), 0xe9eef2, 2); });
  /* 柱顶一小坨雪；柱脚的雪被风吹成一圈不规则的缓坡 */
  const cap = new THREE.SphereGeometry(0.078, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6); cap.scale(1, 0.62, 1); b.add(cap, M(0.052, 2.385, 0.043), 0xe9eef2, 2);
  const mound = new THREE.CylinderGeometry(0.06, 1.15, 1, 28, 7, true), q = mound.attributes.position; for (let i = 0; i < q.count; i++) { const x = q.getX(i), z = q.getZ(i), d = Math.hypot(x, z), a = Math.atan2(z, x), e = 1 + 0.16 * Math.sin(a * 2 + 0.7) + 0.09 * Math.sin(a * 5 + 2); q.setXYZ(i, x * e, 0.21 * Math.exp(-d * d * 5.5) - 0.045 - 0.05 * Math.max(0, d - 0.8), z * e); } mound.computeVertexNormals(); b.add(mound, M(0.03, 0, 0), 0xe9eef2, 2);
  const pole = new THREE.CylinderGeometry(0.012, 0.020, 4.6, 6); b.add(pole, M(-0.62, 1.95, -0.12, 0.02, 0, 0.05), 0xb49a62, 4); const f = new THREE.PlaneGeometry(0.62, 0.40, 8, 2), p = f.attributes.position; for (let i = 0; i < p.count; i++) { const u = (p.getX(i) + 0.31) / 0.62; p.setY(i, p.getY(i) * (1 - 0.62 * u)); } f.translate(0.31, 0, 0); b.add(f, M(-0.73, 4.0, -0.10), 0xe2571d, 3); return b.build();
}
export class Signs {
  constructor(T, pois) {
    this.T = T; this.list = pois.filter((p) => p.kind === 'sign').map((p) => ({ ...p, on: false })); this.group = new THREE.Group(); this.group.name = 'signs';
    const text = letters(this.list), mat = lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), { key: 'signs', uniforms: { tText: { value: text.x } }, vpars: 'attribute float aK; attribute vec3 aU, aRow; varying float vK; varying vec3 vL; varying vec2 vT;', vbegin: 'vec3 transformed = position; vK = aK; vL = position; float rw = aU.z < .5 ? aRow.x : aU.z < 1.5 ? aRow.y : aRow.z; vT = vec2(aU.x, 1. - (rw + 1. - aU.y) / 32.); if (aK > 2.5 && aK < 3.5) { float u = position.x + .73, s = clamp(length(uWind) * .10, .12, 1.); transformed.z += u * (sin(uTime * (5. + 5. * s) - u * 9. + instanceMatrix[3][0]) * .16 * s + .04); transformed.y -= u * u * .55 * (1. - s); }', fpars: 'uniform sampler2D tText; varying vec2 vT; varying float vK; varying vec3 vL; float sh(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); } float sn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(sh(i), sh(i + vec2(1, 0)), f.x), mix(sh(i + vec2(0, 1)), sh(i + vec2(1, 1)), f.x), f.y); }',
      f: { color_fragment: '#include <color_fragment>\nif (vK < .5) { float a = atan(vL.z, vL.x); diffuseColor.rgb *= .60 + .55 * sn(vec2(a * 6., vL.y * 1.4)) + .18 * sn(vec2(a * 22., vL.y * 3.)); } else if (vK < 1.5) { diffuseColor.rgb *= .62 + .45 * sn(vec2(vL.x * 2.2, vL.y * 46.)) + .22 * sn(vec2(vL.x * 7., vL.y * 120.)); } else if (vK > 4.5) { float a = texture2D(tText, vT).a, wr = sn(vL.xy * vec2(34., 60.)) * .7 + .3 * sn(vL.xy * 170.); if (a * (1.25 - wr * .75) < .42) discard; }', roughnessmap_fragment: 'float roughnessFactor = vK > 1.5 && vK < 2.5 ? .7 : .88;' } });
    const n = Math.max(1, this.list.length); this.o = new THREE.InstancedMesh(model(), mat, n); this.o.count = 0; this.row = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); this.o.geometry.setAttribute('aRow', this.row); this.list.forEach((s, i) => { s.row = text.row(i); }); this.o.castShadow = this.o.receiveShadow = true; this.o.frustumCulled = false; for (const l of [1, 2]) this.o.layers.enable(l); this.group.add(this.o); this.t = 0;
  }
  /* 牌面朝着坡上来的人 */
  _place(s) { const T = this.T, f = T.fall(s.x, s.z), y = T.height(s.x, s.z); s.on = true; s.m = M(s.x, y, s.z, 0, Math.atan2(-f.x, -f.z) + 0.25, 0); if (T.addCollider) T.addCollider({ kind: 'post', x: s.x, z: s.z, r: 0.09, top: y + 2.4 }); }
  update(dt, t, cam) {
    if ((this.t -= dt) > 0) return; this.t = 0.5; const e = cam.position; let n = 0; for (const s of this.list) { if (!s.on) { if (this.T.ready && this.T.ready(s.x, s.z, 5) === false) continue; this._place(s); } if (Math.hypot(s.x - e.x, s.z - e.z) < SEE) { this.row.setXYZ(n, ...s.row); this.o.setMatrixAt(n++, s.m); } } this.o.count = n; this.o.visible = n > 0; this.o.instanceMatrix.needsUpdate = this.row.needsUpdate = true;
  }
}
