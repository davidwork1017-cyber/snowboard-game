// 诊断：demo 自动驾驶在固定步长下跑完全程的表现（不截图）
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const PORT = 9334;
const URL = 'file://' + join(ROOT, 'index.html') + '?demo=1';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const chrome = spawn('/usr/bin/chromium', [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
  '--window-size=1280,800', '--remote-debugging-port=' + PORT,
  '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist', URL
], { stdio: 'ignore' });

const errors = [];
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
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise(res => {
    const mid = ++id; pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  await send('Runtime.enable');
  await sleep(2000);
  for (let sec = 0; sec < 240; sec += 10) {
    const r = await send('Runtime.evaluate', {
      expression: 'window.__sbDebug.advance(10)', returnByValue: true
    });
    console.log(`t=${sec + 10}s`, JSON.stringify(r.result.value));
    if (r.result.value.state !== 'playing') { console.log('已结束状态:', r.result.value.state); break; }
  }
  ws.close();
} finally {
  try { chrome.kill('SIGKILL'); } catch {}
}
writeFileSync(join(HERE, 'diag-errors.txt'), errors.join('\n'));
console.log('errors:', errors.length);
