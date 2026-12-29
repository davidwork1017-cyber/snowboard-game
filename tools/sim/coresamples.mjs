/* 录给 C++ 核心核对用的整套样本：node tools/sim/coresamples.mjs <输出目录> [sbtest 路径] [--only math,ride] [--jobs N] [--resume] [--no-xz]
   要先有 out/world.bin（tools/sim/coredata.mjs 生成）。录哪些段写在 coresamples.json 里。sbtest 不写就自动编。
   边录边比，有一处和网页版不同就停下，不留半成品：先录到 名字.bin.part，录完、再单独重放一遍都一致才改名。
   断了加 --resume 接着录，已经录好的那几份核对过校验值就不重录；代码、数据和 sbtest 换了就不让接。每份的字节数和 sha256 记在 samples.json。
   一份录制要两个进程（一个 Node 一个 sbtest），--jobs 按这个折算。
   最后压成 .xz：先找 xz 命令，没有就用 Python 自带的 lzma，都没有就跳过。压缩包每个版本的 xz 压出来可能不一样，比样本要比解开以后的。拿到别处用 sbtest 就能核对，不用装 node。 */
import '../lib/node.mjs'; import { nPar } from '../lib/jobs.mjs'; import { args } from '../lib/args.mjs'; import { ROOT, put, resuming, stamp, xz } from '../lib/resume.mjs'; import { sbtest } from '../build-core.mjs';
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const A = args(['no-xz']); A.only(['only', 'no-xz']); const dir = A.rest[0] && path.resolve(A.rest[0]), L = JSON.parse(fs.readFileSync(new URL('./coresamples.json', import.meta.url))), world = path.join(ROOT, 'out/world.bin'), KIND = ['ride', 'moves', 'pilot', 'rules', 'school', 'combo'];
if (!dir) { console.log('要给输出目录'); process.exit(2); } if (!fs.existsSync(world)) { console.log('没有 out/world.bin，先跑 node tools/sim/coredata.mjs'); process.exit(2); }
if (fs.existsSync(dir) && !resuming()) { console.log('输出目录已经在了。换一个，或者加 --resume 接着上次的录'); process.exit(2); } fs.mkdirSync(dir, { recursive: true });
const bin = await sbtest(A.rest[1]), sha = (f) => { const h = crypto.createHash('sha256'), fd = fs.openSync(f, 'r'), b = Buffer.allocUnsafe(1 << 20); for (let n; (n = fs.readSync(fd, b)); ) h.update(b.subarray(0, n)); fs.closeSync(fd); return h.digest('hex'); };
const book = path.join(dir, 'samples.json'), key = stamp(['tools/sim', 'cpp/src', 'cpp/include', 'cpp/test'], { world: sha(world) }), old = fs.existsSync(book) ? JSON.parse(fs.readFileSync(book, 'utf8')) : { key, files: {} }; if (old.key !== key) { console.log('不能接着录：上次录的时候代码、地图或 C++ 源码不一样。换个目录从头录'); process.exit(5); } put(book, JSON.stringify(old, null, 1) + '\n');
/* sbtest 用 C 的 fopen 开文件，路径里的中文在 Windows 上开不了，所以在仓库里跑、给相对路径 */
const rel = (f) => { const r = path.relative(ROOT, f); return r.startsWith('..') || path.isAbsolute(r) ? f : r.split(path.sep).join('/'); };
const go = (cmd, a, { env = {}, feed } = {}) => new Promise((ok) => { let out = ''; const fd = feed ? fs.openSync(feed, 'r') : 'ignore', js = cmd === process.execPath, p = spawn(cmd, a, { cwd: ROOT, env: { ...process.env, ...env, ...(js ? { SB_CHILD: '1' } : {}) }, stdio: [fd, 'pipe', 'pipe', ...(js ? ['ipc'] : [])] }); if (feed) fs.closeSync(fd); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d)); p.on('error', (e) => ok([-1, e.message])); p.on('close', (c) => ok([c, out.trim()])); });
const tool = (f) => fileURLToPath(new URL(f, import.meta.url)), clips = (l) => l.map((q) => q.join(':')).join();
async function make(k) {
  const f = path.join(dir, k + '.bin'), t = f + '.part', o = old.files[k]; if (o && fs.existsSync(f) && fs.statSync(f).size === o.bytes && sha(f) === o.sha256) return `==== ${k} 上次录好的，${o.bytes} 字节`; fs.rmSync(t, { force: true }); const t0 = Date.now();
  let [c, text] = KIND.includes(k) ? await go(process.execPath, [tool('./corecheck.mjs'), '1', String(L[k].secs || 40), '0', bin], { env: { MODE: k, SBPACK: rel(t), CLIPS: '', RUNS: '', ...(L[k].clips ? { CLIPS: clips(L[k].clips) } : { RUNS: L[k].runs.join() }) } }) : await go(process.execPath, [tool('./coresample.mjs'), k, t, k === 'math' ? '8000' : '100000']);
  if (!c) { const [c2, t2] = KIND.includes(k) ? await go(bin, ['replay', 'out/world.bin'], { feed: t }) : k === 'math' ? await go(bin, ['math', rel(t)]) : await go(bin, ['terrain', 'out/world.bin', rel(t)]); if (c2) { c = c2; text += '\n单独重放不一致\n' + t2; } }
  if (c) { fs.rmSync(t, { force: true }); throw new Error(`==== ${k} 失败\n${text}`); } const r = { bytes: fs.statSync(t).size, sha256: sha(t) }; fs.renameSync(t, f); old.files[k] = r; put(book, JSON.stringify(old, null, 1) + '\n'); return `==== ${k} ${((Date.now() - t0) / 1e3).toFixed(0)} 秒\n${text}`;
}
const only = A.list('only', ['combo', 'ride', 'rules', 'school', 'pilot', 'moves', 'math', 'terrain']), bad = only.filter((k) => !KIND.includes(k) && k !== 'math' && k !== 'terrain'); if (bad.length) { console.log('没有这种样本：' + bad.join()); process.exit(2); }
const q = [...only]; let fail = ''; await Promise.all(Array.from({ length: Math.min(q.length, Math.max(1, nPar() >> 1)) }, async () => { while (q.length && !fail) try { console.log(await make(q.shift())); } catch (e) { fail ||= e.message; } })); if (fail) { console.log(fail); process.exit(1); }
for (const k of only) console.log(k.padEnd(8), String(old.files[k].bytes).padStart(10), old.files[k].sha256);
if (!A.has('no-xz')) { const z = xz(); if (!z) console.log('没有 xz 也没有 Python，先不压。sbtest 直接认没压的'); else { const Q = [...only]; let c = 0; await Promise.all(Array.from({ length: Math.min(Q.length, nPar()) }, async () => { for (let k; (k = Q.shift()); ) { const f = path.join(dir, k + '.bin'), [e, m] = await z(f); if (e) { c = 1; console.log(k, '没压成', m); } else console.log(k + '.bin.xz', (fs.statSync(f + '.xz').size / 1e6).toFixed(2), 'MB'); } })); process.exit(c); } }
