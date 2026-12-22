/* 截图：任务书要求的三张放 verify/，检查用的放 verify/extra/。用法：node verify/shots.mjs [main|extra|sizes] */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch, HERE, sleep } from './cdp.mjs';
import { M, place, charge, tick, until, checker } from './util.mjs';
const what = process.argv[2] || 'main', c = checker(), b = await launch(), E = (x) => b.eval(x), X = 'extra/'; mkdirSync(join(HERE, 'extra'), { recursive: true });
const D = '?demo=1&debug=1&manual=1';
/* 量主要界面块的包围盒，两两不能相交，也不能出屏 */
const LAY = `(()=>{const q=['.h-score','.h-meta','.h-speed','.h-map','#tools','#toast .t','#warn.on','.pad.left','.pad.right','#demoTag'],r=[];for(const s of q){const e=document.querySelector(s);if(!e)continue;const b=e.getBoundingClientRect();if(b.width&&getComputedStyle(e).display!=='none')r.push([s,b])}const bad=[];for(let i=0;i<r.length;i++){const a=r[i][1];if(a.left<-1||a.top<-1||a.right>innerWidth+1||a.bottom>innerHeight+1)bad.push(r[i][0]+' 出屏');for(let j=i+1;j<r.length;j++){const d=r[j][1];if(a.left<d.right-1&&d.left<a.right-1&&a.top<d.bottom-1&&d.top<a.bottom-1)bad.push(r[i][0]+' × '+r[j][0])}}return bad.join('，')})()`;
const FIT = (sel) => `(()=>{const e=document.querySelector('${sel}'),s=e.closest('.screen'),r=e.getBoundingClientRect(),t=document.querySelector('#btnSound').getBoundingClientRect(),bad=[];if(s.scrollHeight>s.clientHeight+1)bad.push('需要滚动 '+(s.scrollHeight-s.clientHeight));if(r.left<0||r.right>innerWidth)bad.push('横向出屏');return bad.join('，')})()`;
try {
  if (what === 'main') {
    await b.open(''); await sleep(600); await b.shot('01-start.png'); // 真实循环
    await b.open('?demo=1'); await b.until("parseFloat(document.getElementById('time').textContent.split(':')[1])>=3.3", 60000); await b.shot('02-playing.png'); c.ok('02 演示画面', true, '游戏内 ' + (await E("document.getElementById('time').textContent")));
    await b.open(D); await E(until("__sb3.state==='done'")); await E(tick(2)); await sleep(500); await b.shot('03-finish.png'); c.ok('03 结算画面（演示自己滑到终点）', true, await E("document.getElementById('fScore').textContent"));
  }
  if (what === 'extra') {
    const key = (k) => b.key(k, 'down'), up = (k) => b.key(k, 'up'), go = async (s, u, v) => { await E('__sb3.start()'); await E(place(s, u, v)); };
    await b.open(M);
    await go(335, 0, 21); await key('KeyD'); await E(tick(0.55)); await b.shot(X + 'turn.png'); await up('KeyD');
    await go(420, 0, 22); await key('KeyW'); await E(tick(0.8)); await b.shot(X + 'tuck.png'); await up('KeyW');
    await go(335, 0, 21); await key('KeyS'); await E(tick(0.5)); await b.shot(X + 'brake.png'); await up('KeyS');
    await go(192.5, 0, 22); await E(until('m.s>197.5', 2)); await b.key('Space'); await key('KeyD'); await E(tick(0.62)); await b.shot(X + 'spin.png'); await up('KeyD');
    await go(170, 0, 20); await E(until('m.s>186', 3)); await b.shot(X + 'kicker.png');
    await go(110, 0, 20); await E(until('m.passed>0', 5)); await E(tick(0.1)); await b.shot(X + 'gate.png');
    await go(126, 7.5, 18); await E(until('m.missed>0', 5)); await E(tick(0.1)); await b.shot(X + 'miss.png');
    await E('__sb3.start()'); await E(charge('trees')); await E(until("m.mode==='crash'", 3)); await E(tick(0.45)); await b.shot(X + 'crash.png'); await E(tick(0.9)); await b.shot(X + 'crash-lie.png'); await E(until("m.mode==='getup'", 3)); await E(tick(0.4)); await b.shot(X + 'getup.png');
    await go(600, 0, 20); await E(tick(0.8)); await b.key('KeyP'); await E(tick(0.1)); await sleep(400); await b.shot(X + 'pause.png');
    c.ok('检查截图已生成', true);
  }
  if (what === 'sizes') {
    for (const [w, h, mob] of [[1920, 1080], [1366, 768], [1024, 768], [844, 390, true], [667, 375, true], [390, 844, true], [360, 640, true]]) {
      const n = w + 'x' + h; await b.size(w, h, !!mob, 1); await b.open(M); await E(tick(0.1)); const r = []; r.push('开始:' + (await E(FIT('.card')))); if (mob) await b.shot(X + `m-start-${n}.png`);
      await E('__sb3.start()'); await E(place(110)); await E(until('m.passed>0', 5)); await E("__sb3.sim.combo=12;__sb3.sim.gateScore=8000;__sb3.sim.crash('落地时板身横了 77°','land')"); await E(tick(0.95)); await sleep(350); r.push('游戏:' + (await E(LAY))); await b.shot(X + `${mob ? 'm' : 'd'}-play-${n}.png`);
      await E('__sb3.start()'); await E(tick(0.1)); await b.key('KeyP'); r.push('暂停:' + (await E(FIT('#pause .panel')))); await b.key('KeyP'); await E(place(1590)); await E(until("__sb3.state==='done'", 10)); await sleep(400); r.push('结算:' + (await E(FIT('#finish .panel')))); if (mob) { await E(tick(1.5)); await b.shot(X + `m-finish-${n}.png`); }
      c.ok(`${n} 界面不重叠、不出屏`, r.every((x) => x.endsWith(':')), r.filter((x) => !x.endsWith(':')).join('；'));
    }
  }
} catch (e) { c.ok('脚本跑完', false, e.message); }
const bad = c.end(b); await b.close(); process.exit(bad ? 1 : 0);
