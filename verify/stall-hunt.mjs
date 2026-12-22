// 多次重复跑 demo，检测是否存在长期停滞（10s 内里程增长 < 4m 且速度很低）。
// 每次运行使用独立 profile；正常退出清理 Chromium。
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const PORT = 9338;
const PROFILE = join(HERE, '.prof-hunt2');
const URL = 'file://' + join(ROOT, 'index.html') + '?demo=1';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
rmSync(PROFILE, { recursive: true, force: true });

const chrome = spawn('/usr/bin/chromium', [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
  '--window-size=1280,800', '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + PROFILE,
  '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist', URL
], { stdio: 'ignore' });

let stalled = null;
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
  };
  const send = (method, params = {}) => new Promise(res => {
    const mid = ++id; pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result.value;
  await send('Runtime.enable');
  await sleep(2000);

  let lastD = 0; let lowProgressChunks = 0;
  for (let chunk = 0; chunk < 30; chunk++) {
    const r = await ev('window.__sbDebug.advance(5)');
    if (!r) { console.log('advance 无返回'); break; }
    console.log(`chunk${chunk}: d=${r.d} v=${r.speedKmh} gates=${r.gates} crash=${r.crashes} t=${r.elapsed}`);
    if (r.state === 'finished') { console.log('完赛 ✅'); break; }
    if (r.d - lastD < 4 && r.speedKmh < 8) lowProgressChunks++; else lowProgressChunks = 0;
    lastD = r.d;
    if (lowProgressChunks >= 4) {
      stalled = await ev(`(() => {
        const P = window.__sbDebug.player; const d = -P.z;
        return JSON.stringify({ d:+d.toFixed(1), u:+(P.x-SB.centerX(d)).toFixed(1), speed:+P.speed.toFixed(2), grounded:P.grounded, crashT:P.crashT });
      })()`);
      break;
    }
  }
  ws.close();
} finally {
  try { chrome.kill('SIGKILL'); } catch {}
  await sleep(300);
  rmSync(PROFILE, { recursive: true, force: true });
}
if (stalled) { console.error('发现停滞:', stalled); process.exit(1); }
console.log('未发现长期停滞');
