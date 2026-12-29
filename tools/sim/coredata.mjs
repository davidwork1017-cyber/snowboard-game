/* 把网页版的地形、跳台、碰撞体打成一个数据块，给 C++ 核心（cpp/）用：node tools/sim/coredata.mjs [输出文件，默认 out/world.bin]
   内容是解压、叠加雪包和跳台之后的最终数组，物理直接用，不再解码。小端；每段按 16 字节对齐。
   布局：8 字节 "SBWORLD1"，8 字节段数，然后每段 {名字 8 字节, 偏移 u64, 长度 u64}，最后是各段数据。 */
import '../lib/node.mjs';
import fs from 'node:fs';
import path from 'node:path'; import { createHash } from 'node:crypto'; import { fileURLToPath, pathToFileURL } from 'node:url';

const KIND = { tree: 0, rock: 1, post: 2, wall: 3, pole: 5, net: 6 };
/* 装地形，再加上页面里后造的碰撞体：杆、灯柱、缆车塔、房子、围网。清单从真页面导出，见 colliders.mjs */
export async function loadWorld() { const { loadTerrain } = await import('../../src/world/terrain.js'), T = await loadTerrain(); await T.loadAll(); T.statics = JSON.parse(fs.readFileSync(new URL('./statics.json', import.meta.url), 'utf8')).map(([kind, x, z, r, top]) => ({ kind, x, z, r, top })); for (const o of T.statics) T.addCollider(o); return T; }
export function pack(T) {
  const segs = [], put = (name, a) => segs.push([name, Buffer.from(a.buffer, a.byteOffset, a.byteLength)]), f64 = (rows) => Float64Array.from(rows.flat());
  put('H', T.H); put('F', T.F); put('D', T.D); put('M0', T.M[0]); put('M1', T.M[1]);
  const R = new Uint8Array(8 * 9216); T.R.forEach((r, k) => R.set(r, k * 9216)); put('R', R);
  put('LAKE', f64(T.meta.lakes.map((l) => [l.level, l.x0, l.x1, l.z0, l.z1])));
  const P = T.patch, k = P.pipe; put('PATCH', P.a); put('GRID', f64(P.list.map((p) => [p.x, p.z, p.dx, p.dz, p.w, p.l, p.s0, p.t0, p.cs, p.off]))); put('BOX', f64([P.box]));
  put('KICK', f64(T.meta.kickers.map((q) => [q.x, q.z, q.dx, q.dz, q.h, q.table, q.lip, q.speed, q.knuckle, q.land])));
  if (k) { const g = k.grid, b = new ArrayBuffer(8 * 15 + 8 + 16 * 16), d = new DataView(b); [g.x, g.z, g.dx, g.dz, g.w, g.l, g.s0, g.t0, g.cs, k.len, k.rim, k.flat, k.r, k.depth, k.deck].forEach((v, i) => d.setFloat64(i * 8, v, true)); if (k.paint.length > 16) throw new Error('paint 太长'); d.setInt32(120, k.paint.length, true); k.paint.forEach((q, i) => { d.setFloat64(128 + i * 16, q[0], true); d.setFloat64(136 + i * 16, q[1], true); }); put('PIPE', new Uint8Array(b)); }
  /* 碰撞体按 64 m 块排，块内顺序和 collidersNear 返回的一致：先树石，再后加的柱子。取一个只罩住块心的小圆不行，直接读块 */
  const cell = new Int32Array(96 * 96 + 1), rows = [], st = new Map(); for (const o of T.statics || []) { const i = Math.floor((o.x + 3072) / 64), j = Math.floor((o.z + 3072) / 64), q = j * 96 + i; if (!st.has(q)) st.set(q, []); st.get(q).push(o); }
  for (let j = 0; j < 96; j++) for (let i = 0; i < 96; i++) { cell[j * 96 + i] = rows.length; rows.push(...T.scatter.block(i, j).col, ...(st.get(j * 96 + i) || [])); } cell[96 * 96] = rows.length;
  const S = 48, c = new DataView(new ArrayBuffer(rows.length * S)); rows.forEach((o, n) => { if (!(o.kind in KIND)) throw new Error('没见过的碰撞体 ' + o.kind); const a = n * S; [o.x, o.z, o.r, o.top ?? 1e9, o.h ?? 0].forEach((v, i) => c.setFloat64(a + i * 8, v, true)); c.setInt32(a + 40, KIND[o.kind], true); c.setInt32(a + 44, o.log ? 1 : 0, true); });
  put('CELL', cell); put('COL', new Uint8Array(c.buffer));
  let at = 16 + segs.length * 24; const head = [], body = [], pad = () => { const n = (16 - at % 16) % 16; if (n) { body.push(Buffer.alloc(n)); at += n; } }; pad();
  for (const [name, b] of segs) { const e = Buffer.alloc(24); e.write(name, 'latin1'); e.writeBigUInt64LE(BigInt(at), 8); e.writeBigUInt64LE(BigInt(b.length), 16); head.push(e); body.push(b); at += b.length; pad(); }
  const h = Buffer.alloc(16); h.write('SBWORLD1', 'latin1'); h.writeBigUInt64LE(BigInt(segs.length), 8); return Buffer.concat([h, ...head, ...body]);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const f = process.argv[2] ? path.resolve(process.argv[2]) : fileURLToPath(new URL('../../out/world.bin', import.meta.url)), b = pack(await loadWorld()); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.part', b); fs.renameSync(f + '.part', f); console.log(f, b.length, createHash('sha256').update(b).digest('hex'));
}
