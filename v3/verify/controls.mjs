/* 普通玩法验证：全部用真实键盘 / 鼠标 / 触摸事件。时间由脚本推进，结果和机器快慢无关。 */
import { launch } from './cdp.mjs';
import { M, place, charge, tick, until, checker } from './util.mjs';
const c = checker(), b = await launch({ width: 640, height: 360 });
const g = (k) => b.eval(`__sb3.sim.${k}`), st = () => b.eval('__sb3.state'), E = (x) => b.eval(x);
const LAYOUT = `(()=>{const T=__sb3.T;let h=7;const add=v=>{h=(Math.imul(h,31)+Math.round(v*1000))|0};for(const a of [T.gates,T.trees,T.rocks,T.mounds,T.kickers])for(const o of a)for(const k of ['x','z','s','k','lip'])if(o[k]!==undefined)add(o[k]);for(let s=0;s<1600;s+=7)add(T.height(T.centerX(s)+3,-s));return h+'/'+T.trees.length+'/'+T.rocks.length})()`;
const toasts = () => E("[...document.querySelectorAll('#toast .t')].map(e=>e.textContent).join(' ; ')");
try {
  await b.open(M); const layout = await E(LAYOUT);
  c.ok('开始界面', (await st()) === 'menu' && (await E("document.querySelector('h1').textContent")) === '滚落线');
  await b.click('#btnStart'); c.ok('点「开始滑行」开始', (await st()) === 'play');

  const run = async (key, sec, u = 0, v = 18) => { await E('__sb3.start()'); await E(place(330, u, v)); const x0 = await g('x'); if (key) await b.key(key, 'down'); await E(tick(sec)); const r = { dx: (await g('x')) - x0, v: await g('speed'), tuck: await g('tuck') }; if (key) await b.key(key, 'up'); return r; };
  const n = await run(null, 0.9), d = await run('KeyD', 0.9), a = await run('KeyA', 0.9), ar = await run('ArrowRight', 0.9), al = await run('ArrowLeft', 0.9);
  c.ok('D / → 右转，A / ← 左转', d.dx - n.dx > 3 && a.dx - n.dx < -3 && Math.abs(ar.dx - d.dx) < 0.01 && Math.abs(al.dx - a.dx) < 0.01, `不按 ${n.dx.toFixed(1)}m，D ${d.dx.toFixed(1)}m，A ${a.dx.toFixed(1)}m`);
  const n3 = await run(null, 2.5, 0, 22), w = await run('KeyW', 2.5, 0, 22), s = await run('KeyS', 1.2, 0, 22);
  c.ok('W 蹲伏加速', w.tuck && w.v > n3.v + 1, `站姿 ${(n3.v * 3.6).toFixed(0)} km/h，蹲伏 ${(w.v * 3.6).toFixed(0)} km/h`);
  c.ok('S 刹车', s.v < 14, `79 → ${(s.v * 3.6).toFixed(0)} km/h`);

  await E('__sb3.start()'); await E(place(330)); await E(tick(0.1)); await b.key('Space'); await E(tick(0.1)); const air = await g('air'), y = await E('__sb3.sim.y-__sb3.T.height(__sb3.sim.x,__sb3.sim.z)'); await E(until('!m.air', 5));
  c.ok('空格起跳并正常落地', air && y > 0.2 && (await g('mode')) === 'ride', `0.1 秒后离地 ${y.toFixed(2)} m`);

  const jumpAt = async () => { await E('__sb3.start()'); await E(place(192.5, 0, 22)); await E(until('m.s>197.5', 2)); await b.key('Space'); await E(tick(1 / 60)); };
  await jumpAt(); await b.key('KeyD', 'down'); await E(until('Math.abs(m.spinSum)>5.25', 3)); await b.key('KeyD', 'up'); await E(until('!m.air', 5)); await E(tick(0.05));
  let tr = await E('JSON.stringify(__sb3.sim.lastTrick)'); c.ok('空中转体 360° 得分并提示', tr.includes('360° 转体') && (await toasts()).includes('360° 转体'), await toasts());
  await jumpAt(); await b.key('KeyW', 'down'); await E(until('Math.abs(m.flipSum)>5.2', 3)); await b.key('KeyW', 'up'); await E(until('!m.air', 5)); await E(tick(0.05));
  tr = await E('JSON.stringify(__sb3.sim.lastTrick)'); c.ok('空中 W 前空翻', tr.includes('前空翻') && (await g('mode')) === 'ride', tr);
  await jumpAt(); await b.key('KeyD', 'down'); await E(until('Math.abs(m.spinSum)>0.75', 3)); await b.key('KeyD', 'up'); await E(until('!m.air', 5)); await E(tick(0.05));
  c.ok('空中横着板落地会摔倒', (await g('mode')) === 'crash' && (await g('crashReason')).includes('横了'), await g('crashReason'));
  await E(tick(0.9)); const hint = await E("document.querySelector('#warn').textContent"); await b.key('Space'); await E(tick(0.05)); const up = await g('mode'); await E(tick(0.9));
  c.ok('摔倒警告，按空格快速起身后继续滑', hint.includes('摔倒了') && up === 'getup' && (await g('mode')) === 'ride', hint);

  for (const [kind, list, name] of [['tree', 'trees', '松树'], ['rock', 'rocks', '岩石']]) {
    await E('__sb3.start()'); await E(charge(list));
    await E(tick(1)); c.ok('撞' + name + '会摔倒', (await g('mode')) === 'crash' && (await g('crashReason')).includes(name) && (await g('crashes')) === 1, `${await g('crashReason')}，扣 ${await g('penalty')} 分`);
  }
  await E('__sb3.start()'); await E(place(126, 7.5, 18)); await E(until('m.missed>0', 3)); await E(tick(0.05)); const miss = await toasts(); c.ok('漏门有反馈', miss.includes('漏过第 2 门') && (await g('combo')) === 0, miss);
  await E('__sb3.start()'); await E(place(330, 19, 14)); await E(tick(0.6)); const out = await E("document.querySelector('#warn').textContent"); c.ok('出界有警告', out.includes('偏出雪道'), out);

  await b.key('KeyP'); const p1 = await st(), t1 = await g('time'); await E(tick(1)); const t2 = await g('time'); await b.key('KeyP'); const p2 = await st(); await b.key('Escape'); const p3 = await st(); await b.key('Escape');
  c.ok('P / Esc 暂停和继续，暂停时计时不走', p1 === 'pause' && t1 === t2 && p2 === 'play' && p3 === 'pause' && (await st()) === 'play');

  const ZERO = `JSON.stringify((({x,z,time,best,topSpeed,crashes,gateScore,trickScore,penalty,combo,maxCombo,nextGate,passed,missed,results,air,mode,score})=>({x,z,time,best,topSpeed,crashes,gateScore,trickScore,penalty,combo,maxCombo,nextGate,passed,missed,results,air,mode,score}))(__sb3.sim))`;
  await E('__sb3.start()'); const fresh = await E(ZERO); await b.key('KeyD', 'down'); await E(tick(6)); await b.key('KeyD', 'up'); const dirty = await E(ZERO); await b.key('KeyR'); const again = await E(ZERO);
  c.ok('R 重新开始，状态全部清零', fresh === again && dirty !== fresh, again.slice(0, 90) + '…'); c.ok('重新开始后布局一致', (await E(LAYOUT)) === layout, layout);

  await E(place(1580)); await E(until("__sb3.state==='done'", 10)); const total = await E("document.querySelector('#fScore').textContent"), sum = await E('(()=>{const m=__sb3.sim;return m.score===m.distScore+m.gateScore+m.trickScore-m.penalty})()');
  c.ok('过终点出结算面板，总分等于各项之和', sum && !(await E("document.querySelector('#finish').hidden")), '总分 ' + total);
  await b.click('#btnAgain'); c.ok('点「再来一次」清零重来', (await st()) === 'play' && (await E(ZERO)) === fresh);
  await b.open(M); const best = await E("document.querySelector('#bestLine').textContent"); c.ok('刷新后最佳成绩还在', best.includes(total), best); c.ok('刷新后布局一致', (await E(LAYOUT)) === layout);
  c.ok('localStorage 只用 v3 前缀', await E("Object.keys(localStorage).every(k=>k.startsWith('gunluoxian-v3:'))"), await E('Object.keys(localStorage).join()'));

  // 低帧率：同一条演示线，4 fps 和 60 fps 的结果应完全一样
  const demo = async (dt) => { await b.open('?demo=1&debug=1&manual=1'); return E(`(()=>{let n=0;while(__sb3.sim.mode!=='finish'&&n++<9000)__sb3.skip(${dt});const m=__sb3.sim;return [m.score,m.passed,m.crashes,m.time.toFixed(2)].join(' / ')})()`); };
  const hi = await demo('1/60'), lo = await demo('1/4'); c.ok('4 fps 与 60 fps 判定一致', hi === lo, `${hi}  vs  ${lo}`);

  // 手机触屏按钮
  await b.size(844, 390, true, 2); await b.open(M);
  const tap = async (sel, type) => { const r = await E(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await b.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: r[0], y: r[1] }] }); };
  await tap('#btnStart', 'touchStart'); await tap('#btnStart', 'touchEnd'); await b.until("__sb3.state==='play'", 3000); await E(tick(1)); await tap("[data-k='right']", 'touchStart'); await E(tick(0.4)); const steer = await g('steer'); await tap("[data-k='right']", 'touchEnd'); await tap("[data-k='jump']", 'touchStart'); await E(tick(0.08)); const tj = await g('air'); await tap("[data-k='jump']", 'touchEnd');
  c.ok('触屏按钮：开始、右转、跳', steer > 0.5 && tj, `steer=${steer.toFixed(2)}`);

  // localStorage 被禁用
  const { identifier } = await b.send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(window,'localStorage',{get(){throw new DOMException('denied','SecurityError')}})" });
  await b.size(640, 360); await b.open(M); await E('__sb3.start()'); await E(place(1590)); await E(until("__sb3.state==='done'", 10)); c.ok('localStorage 不可用时照常能玩到结算', (await st()) === 'done'); await b.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });

  // 正常循环（不由脚本推进时间）
  await b.open('?debug=1'); await b.key('Enter'); await b.until("__sb3.state==='play'", 5000); await b.key('KeyD', 'down'); await b.until('__sb3.sim.steer>.8 && __sb3.sim.time>1', 20000); await b.key('KeyD', 'up'); c.ok('正常实时循环：回车开始、按键转向', true);
} catch (e) { c.ok('脚本跑完', false, e.message); }
const bad = c.end(b); await b.close(); process.exit(bad ? 1 : 0);
