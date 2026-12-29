/* 从网页版的内容生成 C++ 核心用的活动、线路和课程表：node tools/sim/rulegen.mjs [--check]，写出 cpp/src/rules_table.cpp 和 school_table.cpp。
   地形、雪道、活动、线路、课程、参考时间或金牌分数改了就重跑。 */
import '../lib/node.mjs';
import fs from 'node:fs';
import { loadTerrain } from '../../src/world/terrain.js';
import { buildContent } from '../../src/game/content.js';
import { goldOf } from '../../src/game/adventure.js';
import { COACHES, COURSES, SCHOOL, onPiste } from '../../src/game/school.js';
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
/* 课程：每一步的起点按雪道中线算好 */
const TEXT = Object.fromEntries('b1 b2 b3 b4 b5 b6 p1 p2 p3 c1 c2 c3 f1 f2 f3'.split(' ').map((k) => ['ls.' + k, k.toUpperCase()])), NAME = { basic: 'Basic', park: 'Park', carve: 'Carve', flat: 'Flat' }; let w = '/* 由 tools/sim/rulegen.mjs 生成，不要手改。 */\n#include "sbcore/school.h"\n\nnamespace sbcore {\nnamespace {\n', cs = '', steps = 0;
if (Object.keys(COURSES).join() !== Object.keys(NAME).join()) throw new Error('courses'); if (SCHOOL.good !== 1.1 || SCHOOL.fall !== 1.5 || SCHOOL.idle !== 16) throw new Error('SCHOOL 变了，改 cpp/src/school.cpp');
for (const [id, c] of Object.entries(COURSES)) { w += `const CourseStep k${NAME[id]}[] = {\n${c.steps.map((d) => { if (!TEXT[d.text]) throw new Error('step ' + d.text); steps++; const [p, m, v] = d.at, q = onPiste(T, p, m); return `  {SchoolText::${TEXT[d.text]}, ${d.keys.includes('Q')}, ${d.keys.includes('E')}, {${[q.x, q.z, q.yaw, v].map(num).join(', ')}}, ${num(d.len)}, ${d.tries || SCHOOL.tries}, ${num(d.max || 0)}, ${!!d.rest}, ${!!d.back}, ${!!d.spot}},\n`; }).join('')}};\n`; cs += `  {${str(id)}, ${c.style ? STYLE.indexOf(c.style) : -1}, ${c.steps.length}, k${NAME[id]}},\n`; }
w += `} // namespace\n\nconst CourseDef kCourses[kCourseCount] = {\n${cs}};\nconst CoachDef kCoaches[kCoachCount] = {\n${COACHES.map((c) => { const q = onPiste(T, c.piste, c.d, c.side); return `  {${str(c.id)}, Course::${NAME[c.style]}, ${[q.x, q.z, q.yaw].map(num).join(', ')}},\n`; }).join('')}};\n} // namespace sbcore\n`;
const files = [['rules_table.cpp', out], ['school_table.cpp', w]].map(([n, s]) => [new URL('../../cpp/src/' + n, import.meta.url), s]);
if (process.argv.includes('--check')) { const ok = files.every(([f, s]) => fs.existsSync(f) && fs.readFileSync(f, 'utf8') === s); console.log(ok ? '活动、线路和课程表是最新的' : '活动、线路或课程表过期了，重跑 rulegen.mjs'); process.exit(ok ? 0 : 1); } for (const [f, s] of files) fs.writeFileSync(f, s); console.log(`${C.activities.length} 个活动，${C.lines.length} 条线路，${COACHES.length} 位教练，${steps} 步课，${out.length + w.length} 字节`);
