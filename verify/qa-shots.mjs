// 额外 QA 截图：旗门接近/通过、摔倒、暂停面板（非任务要求的三张主截图）
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const PORT = 9339;
const URL = 'file://' + join(ROOT, 'index.html');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const chrome = spawn('/usr/bin/chromium', [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
  '--window-size=1280,800', '--remote-debugging-port=' + PORT,
  '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist', '--user-data-dir=' + join(HERE, '.prof-qa'), URL + '?demo=1'
], { stdio: 'ignore' });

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
  const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result.value;
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(HERE, name), Buffer.from(r.data, 'base64'));
    console.log('saved', name);
  };
  await send('Page.enable'); await send('Runtime.enable');
  await sleep(2200);

  // 推进到第一个旗门前
  await evalJs('window.__sbDebug.advance(9)');
  await sleep(1500);
  await shot('extra-gate-approach.png');

  // 穿过旗门
  await evalJs('window.__sbDebug.advance(3.2)');
  await sleep(700);
  await shot('extra-gate-pass.png');

  // 主动触发摔倒并推进一点
  await evalJs('window.__sbDebug.player.startCrash(1); window.__sbDebug.advance(0.35)');
  await sleep(900);
  await shot('extra-crash.png');

  // 暂停面板：用键盘事件触发 P
  await evalJs("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyP'}))");
  await sleep(700);
  await shot('extra-pause.png');

  ws.close();
} finally {
  try { chrome.kill('SIGKILL'); } catch {}
}
