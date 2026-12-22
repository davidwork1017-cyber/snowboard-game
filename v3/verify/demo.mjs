/* 自动演示：?demo=1 正常速度实时跑到终点，不用 fast 和调试钩子推进。用法：node verify/demo.mjs [次数] */
import { launch } from './cdp.mjs';
import { checker } from './util.mjs';
const N = +(process.argv[2] || 1), c = checker(), b = await launch({ width: 480, height: 270 });
const txt = (id) => b.eval(`document.getElementById('${id}').textContent`);
try {
  for (let i = 1; i <= N; i++) {
    const t = Date.now(); await b.open('?demo=1'); const t0 = Date.now();
    await b.until("document.body.dataset.state==='done'", 240000);
    const r = { 用时: await txt('fTime'), 总分: await txt('fScore'), 旗门: await txt('fGateN'), 特技: await txt('fTrick'), 最高速度: await txt('fTop'), 摔倒: await txt('fCrashN') };
    c.ok(`第 ${i} 次自动滑到终点`, true, JSON.stringify(r) + ` 实际耗时 ${((Date.now() - t0) / 1000).toFixed(0)} 秒，加载 ${((t0 - t) / 1000).toFixed(1)} 秒`);
  }
} catch (e) { c.ok('脚本跑完', false, e.message); }
const bad = c.end(b); await b.close(); process.exit(bad ? 1 : 0);
