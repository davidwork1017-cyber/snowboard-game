// 运行时逻辑测试：360 特技计分、90° 错误落地摔倒、旗门通过计分。
// 用 CDP 在真实页面里驱动固定步长模拟并断言状态。
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const PORT = 9336;
const URL = 'file://' + join(ROOT, 'index.html');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const chrome = spawn('/usr/bin/chromium', [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
  '--window-size=1280,800', '--remote-debugging-port=' + PORT,
  '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist', URL
], { stdio: 'ignore' });

const failures = [];
const consoleErrors = [];
function check(name, cond, extra) {
  console.log((cond ? 'PASS' : 'FAIL') + ' - ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures.push(name);
}

try {
  let page = null;
  for (let i = 0; i < 80; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:' + PORT + '/json')).json();
      page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) break;
    } catch {}
    await sleep(250);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise(res => {
    const mid = ++id; pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text);
    return r.result?.result?.value;
  };
  await send('Runtime.enable');
  await sleep(2200);

  // 开始游戏
  await evalJs("document.getElementById('start-btn').click()");
  await sleep(300);
  check('点击开始后进入 playing', await evalJs('window.__sbDebug.state') === 'playing');

  // ---- 场景 A：干净 360 落地（选在两门之间 d=520） ----
  await evalJs(`(() => {
    const P = window.__sbDebug.player;
    const d = 520;
    P.x = SB.centerX(d); P.z = -d;
    P.heading = SB.centerYaw(d); P.boardYaw = P.heading;
    P.speed = 20; P.vy = 1.2;
    P.y = SB.heightAt(d, 0) + 2.6;
    P.grounded = false; P.crashT = -1;
    P.airSpin = Math.PI * 2; P.airFlip = 0;
    return true;
  })()`);
  await evalJs('window.__sbDebug.advance(1.6)');
  let st = await evalJs('window.__sbDebug.stats()');
  check('360 干净落地不摔倒', st.crashes === 0, st);
  check('360 转体得 300 分', st.trickScore === 300, st);

  // ---- 场景 B：90° 侧向落地 -> 摔倒扣分 ----
  await evalJs('window.__sbDebug.restart()');
  await evalJs(`(() => {
    const P = window.__sbDebug.player;
    const d = 540;
    P.x = SB.centerX(d); P.z = -d;
    P.heading = SB.centerYaw(d);
    P.boardYaw = P.heading + Math.PI / 2;
    P.speed = 18; P.vy = -4;
    P.y = SB.heightAt(d, 0) + 0.25;
    P.grounded = false; P.crashT = -1;
    P.airSpin = Math.PI / 2; P.airFlip = 0;
    return true;
  })()`);
  await evalJs('window.__sbDebug.advance(0.8)');
  st = await evalJs('window.__sbDebug.stats()');
  check('90° 落地判定摔倒', st.crashes === 1, st);
  check('摔倒扣 200', st.crashPenalty === 200, st);

  // ---- 场景 C：正对旗门中心穿过 ----
  await evalJs('window.__sbDebug.restart()');
  await evalJs(`(() => {
    const P = window.__sbDebug.player;
    const g = SB.World.gates[0];
    const d = g.d - 6;
    P.x = SB.centerX(d) + g.u; P.z = -d;
    P.heading = SB.centerYaw(d); P.boardYaw = P.heading;
    P.speed = 16; P.y = SB.heightAt(d, g.u); P.grounded = true; P.crashT = -1;
    return g.d;
  })()`);
  await evalJs('window.__sbDebug.advance(1.2)');
  st = await evalJs('window.__sbDebug.stats()');
  check('穿过旗门计数 1', st.gatesPassed === 1, st);
  check('首门得 100 分', st.gateScore === 100, st);

  // ---- 场景 D：漏门（从外侧过）----
  await evalJs('window.__sbDebug.restart()');
  await evalJs(`(() => {
    const P = window.__sbDebug.player;
    const g = SB.World.gates[0];
    const d = g.d - 6;
    const u = g.u + 9; // 门外侧
    P.x = SB.centerX(d) + u; P.z = -d;
    P.heading = SB.centerYaw(d); P.boardYaw = P.heading;
    P.speed = 16; P.y = SB.heightAt(d, u); P.grounded = true; P.crashT = -1;
    return true;
  })()`);
  await evalJs('window.__sbDebug.advance(1.2)');
  st = await evalJs('window.__sbDebug.stats()');
  check('外侧过门不计旗门', st.gatesPassed === 0, st);
  check('漏门不扣分但连击清零', st.gateScore === 0 && st.combo === 0, st);

  // ---- 场景 E：空中按住 W 完成约 360° 前空翻 -> +500 ----
  await evalJs('window.__sbDebug.restart()');
  await evalJs(`(() => {
    const P = window.__sbDebug.player;
    const d = 620;
    P.x = SB.centerX(d); P.z = -d;
    P.heading = SB.centerYaw(d); P.boardYaw = P.heading;
    P.speed = 18; P.vy = 0;
    P.y = SB.heightAt(d, 0) + 6.2;
    P.grounded = false; P.crashT = -1;
    P.airSpin = 0; P.airFlip = 0;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    return true;
  })()`);
  await evalJs('window.__sbDebug.advance(1.8)');
  await evalJs("window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }))");
  st = await evalJs('window.__sbDebug.stats()');
  check('完整空翻干净落地不摔倒', st.crashes === 0, st);
  check('空翻得 500 分', st.trickScore === 500, st);

  ws.close();
} catch (e) {
  failures.push('脚本异常: ' + e.stack);
  console.error(e);
} finally {
  writeFileSync(join(HERE, 'logic-errors.txt'), consoleErrors.join('\n'));
  try { chrome.kill('SIGKILL'); } catch {}
}

console.log('\nJS 异常数:', consoleErrors.length);
if (failures.length) { console.error('逻辑测试失败:', failures); process.exit(1); }
console.log('全部逻辑测试通过');
