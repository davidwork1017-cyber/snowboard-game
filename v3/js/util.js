/* 数学、确定性随机、噪声、几何合并 */
(function () {
  'use strict';
  const SB = window.SB3;
  const U = (SB.U = {});
  U.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.smooth = (a, b, v) => { const t = U.clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  U.damp = (a, b, rate, dt) => b + (a - b) * Math.exp(-rate * dt); // 与帧率无关的指数趋近
  U.wrap = (a) => { a = (a + Math.PI) % (Math.PI * 2); return a < 0 ? a + Math.PI : a - Math.PI; };
  U.rng = function (seed) { // 固定种子伪随机
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  function hash(x, y) {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + 1013;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  U.noise = function (x, y, period) { // 值噪声，-1..1；给 period 时可无缝平铺
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const w = period ? (v) => ((v % period) + period) % period : (v) => v;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const x0 = w(xi), x1 = w(xi + 1), y0 = w(yi), y1 = w(yi + 1);
    const a = hash(x0, y0), b = hash(x1, y0), c = hash(x0, y1), d = hash(x1, y1);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
  };
  U.fbm = function (x, y, oct, period) {
    let s = 0, a = 0.5, f = 1;
    for (let i = 0; i < oct; i++) { s += a * U.noise(x * f, y * f, period ? period * f : 0); a *= 0.5; f *= 2; }
    return s;
  };
  U.mat = (x, y, z, rx, ry, rz, sx, sy, sz) => new THREE.Matrix4().compose(
    new THREE.Vector3(x || 0, y || 0, z || 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)),
    new THREE.Vector3(sx === undefined ? 1 : sx, sy === undefined ? (sx === undefined ? 1 : sx) : sy, sz === undefined ? (sx === undefined ? 1 : sx) : sz));
  /* 把若干几何体合成一个带顶点色的几何体，减少 draw call。parts: [{g, c, m, paint(x,y,z,nx,ny,nz,color)}] */
  U.merge = function (parts, flat) {
    const pos = [], nor = [], col = [];
    const c = new THREE.Color();
    for (const p of parts) {
      let g = p.g.index ? p.g.toNonIndexed() : p.g.clone();
      if (p.m) g.applyMatrix4(p.m);
      if (flat || p.flat) g.computeVertexNormals();
      const P = g.attributes.position.array, N = g.attributes.normal.array;
      for (let i = 0; i < P.length; i += 3) {
        pos.push(P[i], P[i + 1], P[i + 2]); nor.push(N[i], N[i + 1], N[i + 2]);
        c.set(p.c === undefined ? 0xffffff : p.c);
        if (p.paint) p.paint(P[i], P[i + 1], P[i + 2], N[i], N[i + 1], N[i + 2], c, i / 3);
        col.push(c.r, c.g, c.b);
      }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return out;
  };
  /* localStorage 可能被禁用（隐私模式、file:// 限制），一律吞掉异常 */
  U.load = (k, d) => { try { const v = localStorage.getItem(SB.CFG.STORE_KEY + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
  U.save = (k, v) => { try { localStorage.setItem(SB.CFG.STORE_KEY + k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  U.time = (t) => { const c = Math.floor(t * 100 + 1e-6); return Math.floor(c / 6000) + ':' + String(Math.floor(c / 100) % 60).padStart(2, '0') + '.' + String(c % 100).padStart(2, '0'); };
})();
