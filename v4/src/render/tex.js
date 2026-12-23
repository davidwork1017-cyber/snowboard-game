/* KTX2 贴图加载：显卡支持时保持压缩格式（约 1 字节/像素），不支持时自动退回普通格式。 */
import * as THREE from 'three';
import { KTX2Loader } from '../../lib/addons/loaders/KTX2Loader.js';
/* 人物模块也有一个加载器，而且和世界同时加载。两个实例本身没问题，只是库会打一条警告，这里不让它计数；世界的贴图加载完就整个放掉。 */
class WorldKTX extends KTX2Loader {
  init() { if (this.transcoderPending) return this.transcoderPending; const w = console.warn; console.warn = (...a) => { if (!String(a[0]).includes('Multiple active KTX2')) w.apply(console, a); }; try { return super.init(); } finally { console.warn = w; super.dispose.call({ workerPool: { dispose() {} } }); } }
  dispose() { this.workerPool.dispose(); if (this.workerSourceURL) URL.revokeObjectURL(this.workerSourceURL); }
}
let L = null;
export function ktx(renderer) { if (!L) L = new WorldKTX().setTranscoderPath(new URL('../../lib/addons/libs/basis/', import.meta.url).href).setWorkerLimit(3); L.detectSupport(renderer); return L; }
/* 世界的贴图都加载完后放掉转码线程；以后再要用会重新建 */
export function ktxDone() { if (L) { L.dispose(); L = null; } }
function setup(t, srgb, aniso) { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.anisotropy = aniso; t.needsUpdate = true; return t; }
export async function loadTex(renderer, url, { srgb = false, aniso = 4, max = 4096 } = {}) { const t = await ktx(renderer).loadAsync(String(url)); while (t.mipmaps.length > 1 && Math.max(t.mipmaps[0].width, t.mipmaps[0].height) > max) t.mipmaps.shift(); t.image.width = t.mipmaps[0].width; t.image.height = t.mipmaps[0].height; return setup(t, srgb, aniso); }
/* 同尺寸同格式的几张拼成一个数组贴图 */
export async function loadArray(renderer, urls, { srgb = false, aniso = 4, max = 4096 } = {}) {
  const get = () => Promise.all(urls.map((u) => ktx(renderer).loadAsync(String(u)))); let A = await get(); /* 只有 S3TC / ETC2 的显卡：带透明和不带透明的图会转成两种格式，拼不进一个数组，这时整组改用不压缩的 */ if (A.some((t) => t.format !== A[0].format)) { for (const t of A) t.dispose(); const P = new WorldKTX().setTranscoderPath(L.transcoderPath).setWorkerLimit(2).detectSupport(renderer); for (const k in P.workerConfig) if (k.endsWith('Supported')) P.workerConfig[k] = false; try { A = await Promise.all(urls.map((u) => P.loadAsync(String(u)))); } finally { P.dispose(); } }
  const n = A.length, mips = [], f = A[0];
  for (let l = 0; l < f.mipmaps.length; l++) { const m = f.mipmaps[l]; if (Math.max(m.width, m.height) > max && l < f.mipmaps.length - 1) continue; const s = m.data.byteLength, d = new Uint8Array(s * n); A.forEach((t, i) => d.set(new Uint8Array(t.mipmaps[l].data.buffer, t.mipmaps[l].data.byteOffset, s), i * s)); mips.push({ data: d, width: m.width, height: m.height }); }
  if (f.isCompressedTexture) { const t = new THREE.CompressedArrayTexture(mips, mips[0].width, mips[0].height, n, f.format, f.type); for (const a of A) a.dispose(); return setup(t, srgb, aniso); }
  const t = new THREE.DataArrayTexture(mips[0].data, mips[0].width, mips[0].height, n); setup(t, srgb, aniso); t.generateMipmaps = true; return t;
}
