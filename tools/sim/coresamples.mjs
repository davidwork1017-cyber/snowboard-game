/* 录给 C++ 核心核对用的整套样本：node tools/sim/coresamples.mjs <输出目录> [sbtest 路径]
   要先有 out/world.bin（tools/sim/coredata.mjs 生成）。录哪些段写在 coresamples.json 里。
   边录边比，有一处和网页版不同就停下，不留半成品。最后用 xz 压好，拿到别处用 sbtest 就能核对，不用装 node。 */
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync, spawn } from 'node:child_process';
const [, , dir, bin = 'out/build/sbtest'] = process.argv, L = JSON.parse(fs.readFileSync(new URL('./coresamples.json', import.meta.url)));
if (!dir || fs.existsSync(dir)) { console.log('要给一个还不存在的输出目录'); process.exit(2); } fs.mkdirSync(dir, { recursive: true });
const run = (name, cmd, args, env = {}) => new Promise((ok) => { let out = ''; const p = spawn(cmd, args, { env: { ...process.env, ...env } }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d)); p.on('exit', (c) => { console.log(`==== ${name}${c ? ' 失败' : ''}\n${out.trim()}`); ok(!c); }); });
const clips = (l) => l.map(([r, a, b]) => [r, a, b].join(':')).join(), jobs = [['math', 8000], ['terrain', 100000]].map(([k, n]) => run(k, 'node', ['tools/sim/coresample.mjs', k, path.join(dir, k + '.bin'), String(n)]));
for (const k of ['ride', 'moves', 'pilot', 'rules', 'school', 'combo']) jobs.push(run(k, 'node', ['tools/sim/corecheck.mjs', '1', String(L[k].secs || 40), '0', bin], { MODE: k, SBPACK: path.join(dir, k + '.bin'), ...(L[k].clips ? { CLIPS: clips(L[k].clips) } : { RUNS: L[k].runs.join() }) }));
if (!(await Promise.all(jobs)).every(Boolean)) process.exit(1);
/* 压缩前再单独放一遍 */ for (const k of ['ride', 'moves', 'pilot', 'rules', 'school', 'combo']) { const r = spawnSync(bin, ['replay', 'out/world.bin'], { stdio: [fs.openSync(path.join(dir, k + '.bin')), 'inherit', 'inherit'] }); if (r.status) { console.log(k, '重放不一致'); process.exit(1); } }
for (const f of fs.readdirSync(dir)) { spawnSync('xz', ['-9e', '-k', path.join(dir, f)], { stdio: 'inherit' }); console.log(f + '.xz', (fs.statSync(path.join(dir, f + '.xz')).size / 1e6).toFixed(2), 'MB'); }
