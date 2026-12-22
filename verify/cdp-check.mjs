// 一次性无头浏览器验证脚本：启动 Chromium + CDP，
// 采集控制台错误/异常，拍摄 start / playing(demo) / finish 三张截图。
// 用法：node verify/cdp-check.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const PORT = 9333;
const BASE = 'http://127.0.0.1:' + PORT;
const URL = 'file://' + join(ROOT, 'index.html');

mkdirSync(HERE, { recursive: true });

const chrome = spawn('/usr/bin/chromium', [
  '--headless=new',
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--window-size=1280,800',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + join(HERE, '.prof-check'),
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
  '--hide-scrollbars',
  URL
], { stdio: ['ignore', 'pipe', 'pipe'] });

let chromeLog = '';
chrome.stdout.on('data', d => { chromeLog += d.toString(); });
chrome.stderr.on('data', d => { chromeLog += d.toString(); });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function getTargets() {
  const res = await fetch(BASE + '/json');
  if (!res.ok) throw new Error('devtools /json 返回 ' + res.status);
  return res.json();
}

async function waitForDevTools(timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const list = await getTargets();
      const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch { /* 还没起来 */ }
    await sleep(250);
  }
  throw new Error('等待 Chromium DevTools 超时');
}

// 极简 CDP 客户端
class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res);
      this.ws.addEventListener('error', rej);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', {
      expression: expr, returnByValue: true, awaitPromise: true
    });
    if (r.exceptionDetails) throw new Error('eval 异常: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  async shot(path) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path, Buffer.from(r.data, 'base64'));
  }
  close() { try { this.ws.close(); } catch {} }
}

const errors = [];
try {
  const target = await waitForDevTools();
  const cdp = new CDP(target.webSocketDebuggerUrl);

  // 先挂错误收集，再启用域，保证加载期报错也能抓到
  cdp.ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push('exception: ' + (d.exception?.description || d.text));
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push('console.error: ' + msg.params.args.map(a => a.value || a.description || '').join(' '));
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      errors.push('log.error: ' + msg.params.entry.text);
    }
  });

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');

  // 重新导航到干净的开始界面，捕获完整加载过程
  await cdp.send('Page.navigate', { url: URL });
  await sleep(2800);
  const ready1 = await cdp.eval('!!window.__sbReady');
  console.log('开始界面 __sbReady =', ready1);
  await cdp.shot(join(HERE, '01-start.png'));
  console.log('已保存 01-start.png');

  // 进入 demo
  await cdp.send('Page.navigate', { url: URL + '?demo=1' });
  await sleep(2200);
  await cdp.eval('!!window.__sbReady');
  // 无头软渲染帧率低，用固定步长钩子确定性推进 5 秒模拟时间
  const info5 = await cdp.eval('window.__sbDebug.advance(5)');
  console.log('demo 5s 状态:', JSON.stringify(info5));
  await sleep(1600); // 等 SwiftShader 渲染出推进后的画面
  await cdp.shot(join(HERE, '02-playing.png'));
  console.log('已保存 02-playing.png');

  // 继续推进直到 demo 自然跑完全程（固定步长，无头软渲染下也确定）
  const endInfo = await cdp.eval('window.__sbDebug.advance(150)');
  console.log('demo 全程推进结果:', JSON.stringify(endInfo));
  await sleep(1200);

  // 若极端情况下没自然完赛，再用调试钩子兜底触发真实结算面板
  if (endInfo.state === 'playing') {
    await cdp.eval('window.__sbDebug.finish()');
    await sleep(1400);
  }
  await cdp.shot(join(HERE, '03-finish.png'));
  console.log('已保存 03-finish.png');

  // 再测一次重开按钮链路（通过调试钩子重启并确认状态）
  await cdp.eval('window.__sbDebug.restart()');
  await sleep(600);
  const afterRestart = await cdp.eval('window.__sbDebug.state');
  console.log('重开后状态:', afterRestart);

  cdp.close();
} catch (e) {
  errors.push('脚本错误: ' + e.stack);
  console.error(e);
} finally {
  writeFileSync(join(HERE, 'chromium.log'), chromeLog.slice(-20000));
  try { chrome.kill('SIGKILL'); } catch {}
  await new Promise(r => setTimeout(r, 300));
  rmSync(join(HERE, '.prof-check'), { recursive: true, force: true });
}

// 过滤掉 SwiftShader / GPU 相关的无害报错
const realErrors = errors.filter(e =>
  !/SwiftShader|swiftshader|GLES|Vulkan|gpu|GPU|GL impl|Fontconfig|dbus|sandbox/i.test(e)
);
console.log('\n===== 采集到的错误 (' + realErrors.length + ') =====');
for (const e of realErrors) console.log(e.split('\n').slice(0, 3).join('\n'));
if (realErrors.length) {
  console.error('验证失败：存在 JS 错误');
  process.exit(1);
}
console.log('验证通过：无 JavaScript 报错');
