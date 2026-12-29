/* 从网页版的参数表和动作表生成 C++ 核心用的两份代码：node tools/sim/coregen.mjs [--check]
   写出 cpp/include/sbcore/params.h、moves_table.h 和 cpp/src/moves_table.cpp。改了 params.js、styles.data.js、automoves.data.js 或 combos.data.js 后重跑一次。 */
import '../lib/node.mjs';
import fs from 'node:fs';
import { PARAMS } from '../../src/sim/params.js';
import { STYLES, ORDER, MOVES, EXTRA } from '../../src/game/styles.data.js'; import { ROWS, PACE, WHEN } from '../../src/game/automoves.data.js'; import { COMBOS } from '../../src/game/combos.data.js'; import { needTime } from '../../src/sim/fly.js'; import { Sim } from '../../src/sim/index.js';

const KINDS = ['groomed', 'powder', 'windpack', 'crust', 'ice', 'rock', 'lake', 'wood'], SAFE = { min: 'tmin', max: 'most', auto: 'autoV', far: 'reach', check: 'speed_check' }, id = (k) => SAFE[k] || k;
const num = (v) => { if (v === Infinity) return 'kInf'; const s = Object.is(v, -0) ? '-0.0' : String(v); return /[.e]/.test(s) ? s : s + '.0'; }, HEAD = '/* 由 tools/sim/coregen.mjs 生成，不要手改。 */\n';
const arr = (a) => `{${a.map((q) => (Array.isArray(q) ? arr(q) : num(q))).join(', ')}}`;
function struct(o, name, pad = '  ') { let s = `${pad}struct {\n`; for (const k in o) s += field(k, o[k], pad + '  '); return s + `${pad}} ${name};\n`; }
function field(k, v, pad) {
  if (typeof v === 'string') return ''; if (typeof v === 'number') return `${pad}double ${id(k)} = ${num(v)};\n`;
  if (Array.isArray(v)) return Array.isArray(v[0]) ? `${pad}double ${id(k)}[${v.length}][${v[0].length}] = ${arr(v)};\n` : `${pad}double ${id(k)}[${v.length}] = ${arr(v)};\n`;
  return struct(v, id(k), pad);
}
const files = {};
{ /* ---------- 参数 ---------- */
  const { assists, snow, assist, stance, ...rest } = PARAMS; let s = HEAD + '#pragma once\n#include "sbcore/math.h"\n#include <cstdint>\n\nnamespace sbcore {\nstruct SnowKind { double H, S, mu, lat, rho, hRef, turn; };            // turn 为 0 表示没写，当 1\n/* 辅助档。lean0、balWall、gwall、wallMem 为 0，quickWall 为 -1，都表示没写，用平地那套 */\nstruct AssistParams {\n';
  const keys = [...new Set(Object.values(assists).flatMap((a) => Object.keys(a)))].filter((k) => k !== 'rise'), rise = Object.keys(assists.real.rise);
  s += `  double ${keys.map((k) => `${id(k)} = ${k === 'quickWall' ? -1 : 0}`).join(', ')};\n  struct { double ${rise.map((k) => `${id(k)} = 0`).join(', ')}; } rise;\n};\n\nstruct Params {\n`;
  s += `  bool goofy = ${stance === 'goofy'};\n`; for (const k in rest) s += field(k, rest[k], '  ');
  s += `  SnowKind snow[8] = { // 顺序同 SurfKind\n${KINDS.map((k) => { const q = snow[k]; return `    {${[q.H, q.S, q.mu, q.lat, q.rho, q.hRef, q.turn || 0].map(num).join(', ')}},\n`; }).join('')}  };\n};\n\n`;
  s += 'inline AssistParams assistParams(int32_t k) { // 0 休闲 1 标准 2 写实\n  AssistParams a;\n';
  ['casual', 'standard', 'real'].forEach((n, i) => { const q = assists[n]; s += `  ${i ? 'else ' : ''}${i < 2 ? `if (k == ${i}) ` : ''}{ ${keys.filter((k) => q[k] !== undefined).map((k) => `a.${id(k)} = ${num(q[k])};`).join(' ')} ${rise.map((k) => `a.rise.${id(k)} = ${num(q.rise[k])};`).join(' ')} }\n`; });
  s += '  return a;\n}\n/* 流派：在自由滑的参数上乘倍率。0 自由滑 1 刻滑 2 平花 3 自由式 */\ninline void applyStyle(int32_t style, Params& P, AssistParams& A) {\n  switch (style) {\n';
  ORDER.forEach((n, i) => { const m = STYLES[n].params.mul; if (!m) return; s += `    case ${i}: ${Object.entries(m).map(([k, v]) => { const p = k.split('.'); const base = p[0] === 'assist' ? assists.standard : PARAMS[p[0]]; if (base[p[1]] === undefined) throw new Error(k); return `${p[0] === 'assist' ? 'A' : 'P.' + p[0]}.${id(p[1])} *= ${num(v)};`; }).join(' ')} break;\n`; });
  s += `    default: break;\n  }\n}\n/* 固定器角度（度，前脚、后脚，正 = 朝板头）和两脚距离（米） */\nconstexpr double kStance[4][3] = {${ORDER.map((n) => arr([STYLES[n].stance.front, STYLES[n].stance.rear, STYLES[n].stance.width])).join(', ')}};\n} // namespace sbcore\n`; files['cpp/include/sbcore/params.h'] = s;
}
{ /* ---------- 动作表 ---------- */
  const AUTODOC = `/* 自动小动作表，每行一个动作。同一个流派里条件都合适的，按 w 抽一个，刚做过的不接着做。[2] 都是 [最少, 最多]
     style, id      流派；动作编号，和 kMoves 的下标一样
     when           什么时候：Any 都行，Straight 直着滑，Turn 弯里，Late 弯的后半段，Swap 换刃时板放平的那一下，Between 两个弯之间，Slow 正在刹车，Bump 前面有个小包，Glide 松着手滑，直着或者自己慢慢斜过去都算，Press 按着下压拐的弯
     v              速度 m/s
     g, lean, hold  侧向加速度，重力的几倍；身体倾角，度；这两项要连着满足多少秒。Turn 又不是 own 的，一入弯就开始，只看上一个弯倾到过 lean 的最少值没有
     snow, slope    雪：0 都行，1 只在压实的雪，2 只在松雪；坡度，度
     w              权重
     own, every     own 是刻滑摸雪，不占间隔；够条件的弯几个里做一次，第一组是常摸，第二组是偶尔，用哪组看 Params::autoV.often
     amount, dur    幅度，0 到 1，0.5 以上手才碰到雪；做多久 s
     low, press     幅度为 1 时腿蹲多深；压哪头，1 板头，-1 板尾，0 不压
     hop, spin      真的离地小跳；在雪上转半圈成倒滑，过几秒自己转回来
     eyes           做的时候一直看着前面，快过 v 的最大值、前面有树石或落差就收
   AutoPace 是每个流派多久做一次：gap 一组做完到下一组隔多少秒，set 一组连着做几个，inner 组里两个之间隔多少秒，rest 两组之间再空几个弯，glide 松着手滑时隔够 gap 以后再多等多少秒 */`;
  const COMBODOC = `/* 按键组合表：没有提示时按 Q / E 做什么。核心照它做，暂停菜单也直接照它列。
   同一个 style、where、slot、shift 有几行时从上往下试，条件满足、又有做得成的就用那一行。玩家关掉的、没学会的都跳过（kMoves[id].starter 是不用学的）
     where          0 空格（按着空格时，或者离地 0.25 秒内按），1 在雪上直接按，2 在空中按、没用过空格组合
     slot, shift    1 = Q、2 = E；要不要按着 Shift（Input::shift）
     dir, bend, sw  要按着 A / D；起跳时要踩着一条刃；要倒滑
     mix            做得成的几个换着来；为假就按 ids 的次序，前面的先试
     n, ids         有几个动作；动作编号
     air, v         和 ids 一一对应：空格和空中那几行，这个流派至少要多少秒滞空；雪上那几行，至少要多快 m/s。0 表示没有要求 */
`, need = Object.fromEntries(ORDER.map((k) => { const s = new Sim({ terrain: { height: () => 0, normal: () => ({ x: 0, y: 1, z: 0 }), slope: () => 0, surface: (x, z, o) => Object.assign(o || {}, { type: 'groomed', depth: 0 }) } }); s.setStyle(k, true); return [k, (m) => Math.round(needTime(s, m) * 1000) / 1000]; })), MV = Object.fromEntries(MOVES.map((m) => [m.id, m])), five = (a, z) => `{${Array.from({ length: 5 }, (_, i) => a[i] ?? z).join(', ')}}`;
  const combo = (r) => { const jump = r.key.startsWith('jump'), air = r.key.startsWith('air'), m = r.ids.map((k) => MV[k]); if (r.ids.length > 5 || m.some((q) => !q || q.size > 2 || (q.air && (q.air.flip || q.air.tilt)))) throw new Error('combo ' + r.style + ' ' + r.key); return `  {${[ORDER.indexOf(r.style), jump ? 0 : air ? 2 : 1, r.key.endsWith('Q') ? 1 : 2, !!r.key.startsWith('press'), !!r.dir, !!r.bend, !!r.sw, !!r.mix, r.ids.length, five(r.ids.map((k) => 'moves::' + id(k)), -1), five(m.map((q) => num(jump ? (q.air ? need[r.style](q) : q.ground.half ? PARAMS.combo.hop : PARAMS.combo.swap) : air ? q.air.min : 0)), '0.0'), five(m.map((q) => num(jump || air || !q.ground ? 0 : q.ground.act === 'arc' ? (q.ground.g > 1.5 ? PARAMS.combo.layV : PARAMS.combo.arcV) : q.ground.v || 0)), '0.0')].join(', ')}},\n`; };
  const ALL = [...MOVES, ...EXTRA], ACT = ['none', 'arc', 'hop', 'loop', 'press', 'spin', 'slide', 'layspin', 'kip', 'pose', 'dodge', 'check'], cap = (s) => s[0].toUpperCase() + s.slice(1);
  files['cpp/include/sbcore/moves_table.h'] = HEAD + `#pragma once\n#include <cstdint>\n\nnamespace sbcore {\n/* 动作编号。前 ${MOVES.length} 个是正式动作，后 ${EXTRA.length} 个是顺手动作（不计分、不用解锁） */\nnamespace moves { enum : int32_t { ${ALL.map((m) => id(m.id)).join(', ')} }; }\nconstexpr int32_t kMoveCount = ${MOVES.length}, kMoveAll = ${ALL.length};\n` +
    `enum class Act : int32_t { ${ACT.map((a) => (a === 'check' ? 'SpeedCut' : cap(a))).join(', ')} };\nstruct AirDef { double half, flip, tilt; int32_t grab; double tmin; bool tweak; double pitch, roll, yaw; bool open, sw, tree, plant, wall; double press, count, axis; };\nstruct GroundDef { Act act; double side, g, low, edge; bool hasLow, hasEdge, hasDur; double dur[2], v; int32_t snow; double half, h, slash, end; bool roll, hand; double lay; }; // snow 1 只在冰上 2 只在软雪\n` +
    'struct MoveDef { const char *id, *zh, *en, *whatZh, *whatEn; int32_t style, slot, size; bool air, starter, extra, clip; AirDef a; GroundDef g; }; // slot 1 = Q、2 = E；clip 表示有自己的姿势片段\nextern const MoveDef kMoves[kMoveAll];\n' + AUTODOC + '\nnamespace autowhen { enum : int32_t { ' + WHEN.map((w) => w[0].toUpperCase() + w.slice(1)).join(', ') + ' }; }\nstruct AutoRow { int32_t style, id, when; double v[2], g[2], lean[2], hold; int32_t snow; double slope[2], w; bool own; double every[2][2], amount[2], dur[2], low, press; bool hop, spin, eyes; };\nstruct AutoPace { double gap[2], set[2], inner[2], rest[2], glide; };\nconstexpr int32_t kAutoRows = ' + ROWS.length + ';\nextern const AutoRow kAuto[kAutoRows];\nextern const AutoPace kAutoPace[4];\n' + COMBODOC + 'struct ComboRow { int32_t style, where, slot; bool shift, dir, bend, sw, mix; int32_t n, ids[5]; double air[5], v[5]; };\nconstexpr int32_t kComboRows = ' + COMBOS.length + ';\nextern const ComboRow kCombos[kComboRows];\n} // namespace sbcore\n';
  const S = (t) => JSON.stringify(t), B = (v) => (v ? 'true' : 'false'), n = (v) => num(+v || 0);
  const row = (m) => { const a = m.air || {}, g = m.ground || {}, w = a.tweak || {}, d = Array.isArray(g.dur) ? g.dur : [g.dur || 0, g.dur || 0]; for (const k in a) if (!['half', 'flip', 'tilt', 'grab', 'min', 'tweak', 'open', 'switch', 'tree', 'plant', 'wall', 'press', 'count', 'axis'].includes(k)) throw new Error(m.id + ' ' + k); for (const k in g) if (!['act', 'side', 'g', 'low', 'edge', 'dur', 'v', 'snow', 'half', 'h', 'slash', 'end', 'roll', 'hand', 'lay'].includes(k)) throw new Error(m.id + ' ' + k);
    return `  {${[S(m.id), S(m.name.zh), S(m.name.en), S(m.what.zh), S(m.what.en), ORDER.indexOf(m.style), m.slot === 'Q' ? 1 : 2, m.size, B(m.air), B(!m.need && !m.extra), B(m.extra), B(m.clip)].join(', ')},\n   {${[n(a.half), n(a.flip), n(a.tilt), a.grab || 0, n(a.min), B(a.tweak), n(w.pitch), n(w.roll), n(w.yaw), B(a.open), B(a.switch), B(a.tree), B(a.plant), B(a.wall), n(a.press), n(a.count), n(a.axis)].join(', ')}},\n   {Act::${g.act ? (g.act === 'check' ? 'SpeedCut' : cap(g.act)) : 'None'}, ${[n(g.side), n(g.g), n(g.low), n(g.edge), B(g.low !== undefined), B(g.edge !== undefined), B(g.dur)].join(', ')}, {${n(d[0])}, ${n(d[1])}}, ${[n(g.v), g.snow === 'ice' ? 1 : g.snow === 'soft' ? 2 : 0, n(g.half), n(g.h), n(g.slash), n(g.end), B(g.roll), B(g.hand), n(g.lay)].join(', ')}}},\n`; };
  files['cpp/src/moves_table.cpp'] = HEAD + `#include "sbcore/moves_table.h"\n\nnamespace sbcore {\nconst MoveDef kMoves[kMoveAll] = {\n${ALL.map(row).join('')}};\nconst AutoRow kAuto[kAutoRows] = {\n${ROWS.map((r) => `  {${[ORDER.indexOf(r.style), 'moves::' + id(r.id), 'autowhen::' + cap(r.when), arr(r.v), arr(r.g), arr(r.lean), n(r.hold), r.snow, arr(r.slope), n(r.w), B(r.own), `{${r.every.map(arr).join(', ')}}`, arr(r.amount), arr(r.dur), n(r.low), n(r.press), B(r.hop), B(r.spin), B(r.eyes)].join(', ')}},\n`).join('')}};\nconst AutoPace kAutoPace[4] = {${ORDER.map((k) => `{${['gap', 'set', 'inner', 'rest'].map((q) => arr(PACE[k][q])).join(', ')}, ${n(PACE[k].glide)}}`).join(', ')}};\nconst ComboRow kCombos[kComboRows] = {\n${COMBOS.map(combo).join('')}};\n} // namespace sbcore\n`;
}
let bad = 0; const chk = process.argv.includes('--check'); for (const f in files) { const old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''; if (chk) { if (old !== files[f]) { bad = 1; console.log('过期：' + f); } } else if (old !== files[f]) { fs.writeFileSync(f, files[f]); console.log('写出 ' + f); } } process.exit(bad);
