/* 从网页版的内容生成 C++ 核心用的活动和线路表：node tools/sim/rulegen.mjs [--check]，写出 cpp/src/rules_table.cpp。
   地形、雪道、活动、线路、参考时间或金牌分数改了就重跑。 */
import fs from 'node:fs';
import { loadTerrain } from '../../src/world/terrain.js';
import { buildContent } from '../../src/game/content.js';
import { goldOf } from '../../src/game/adventure.js';
import { setLang, L } from '../../src/i18n/index.js';
const T = await loadTerrain(); await T.loadAll(); setLang('zh'); const C = buildContent(T);
const num = (v) => { const s = Object.is(v, -0) ? '-0.0' : String(v); return /[.e]/.test(s) ? s : s + '.0'; }, str = (s) => JSON.stringify(s || ''), both = (f) => ['zh', 'en'].map((l) => { setLang(l); const s = str(L(f())); setLang('zh'); return s; });
const KIND = { gates: 'Gates', trees: 'Trees', bigair: 'BigAir', freestyle: 'Freestyle', link: 'Link', butter: 'Butter', pipe: 'Pipe', cliff: 'Cliff' }, ONLY = { flip: 'Flip', spin: 'Spin', grab: 'Grab' }, STYLE = ['free', 'carve', 'flat', 'park'];
const gate = (g, half) => { const dir = Number.isFinite(g.tx) && Number.isFinite(g.tz); return `{${num(g.x)}, ${num(g.z)}, ${num(dir ? g.tx : 0)}, ${num(dir ? g.tz : 0)}, ${num(g.half ?? half)}, ${dir}, ${num(g.d || 0)}}`; };
let out = '/* 由 tools/sim/rulegen.mjs 生成，不要手改。 */\n#include "sbcore/rules.h"\n\nnamespace sbcore {\nnamespace {\n', a = '', l = '';
C.activities.forEach((q, i) => {
  const g = q.checkpoints || []; if (!KIND[q.kind]) throw new Error('activity kind ' + q.kind); if (g.length) out += `const Gate a${i}[] = {${g.map((k) => gate(k, 4)).join(', ')}};\n`;
  a += `  {${str(q.id)}, ${both(() => q.name).join(', ')}, ${both(() => q.note).join(', ')}, ActKind::${KIND[q.kind]}, ${num(q.start.x)}, ${num(q.start.z)}, ${num(q.start.yaw ?? (() => { const f = T.fall(q.start.x, q.start.z); return Math.atan2(f.x, -f.z); })())}, ${g.length ? 'a' + i : 'nullptr'}, ${g.length}, ${!!q.finish}, ${q.finish ? gate(q.finish, 0) : '{}'}, ${num(q.par || 0)}, ${num(q.kind === 'gates' || q.kind === 'trees' ? 0 : goldOf(q))}, ${num(q.time || 0)}, ${num(q.radius || 0)}, ${!!q.wide}, ${STYLE.indexOf(q.style)}, Only::${ONLY[q.only] || 'None'}},\n`;
});
C.lines.forEach((q, i) => {
  let s = 0; out += `const Gate c${i}[] = {${q.cps.map((k) => gate(k, 0)).join(', ')}};\nconst double p${i}[][3] = {${q.pts.map((p, k) => { if (k) s += Math.hypot(p[0] - q.pts[k - 1][0], p[1] - q.pts[k - 1][1]); return `{${num(p[0])}, ${num(p[1])}, ${num(s)}}`; }).join(', ')}};\n`; if (s !== q.path.len) throw new Error('length ' + q.id);
  l += `  {${str(q.id)}, ${both(() => q.name).join(', ')}, ${str(q.diff)}, ${num(q.start.x)}, ${num(q.start.z)}, ${num(q.start.yaw)}, c${i}, ${q.cps.length}, p${i}, ${q.pts.length}, ${num(q.len)}, ${num(q.par || 0)}},\n`;
});
out += `} // namespace\n\nconst ActivityDef kActivities[] = {\n${a}};\nconst int32_t kActivityCount = ${C.activities.length};\nconst LineDef kLines[] = {\n${l}};\nconst int32_t kLineCount = ${C.lines.length};\n} // namespace sbcore\n`;
const file = new URL('../../cpp/src/rules_table.cpp', import.meta.url); if (process.argv.includes('--check')) { const ok = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === out; console.log(ok ? '活动和线路表是最新的' : '活动和线路表过期了，重跑 rulegen.mjs'); process.exit(ok ? 0 : 1); } fs.writeFileSync(file, out); console.log(`${C.activities.length} 个活动，${C.lines.length} 条线路，${out.length} 字节`);
