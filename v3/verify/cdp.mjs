/* 极简 CDP 封装（Node 22+ 自带 WebSocket，无 npm 依赖）。浏览器路径用环境变量 CHROME，默认 chromium。 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const PAGE = process.env.PAGE_URL || pathToFileURL(join(HERE, '..', 'index.html')).href;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ width = 1280, height = 720, mobile = false, dpr = 1 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sb3-'));
  const proc = spawn(process.env.CHROME || 'chromium', ['--headless=new', '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist', '--disable-background-networking', '--no-first-run', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', `--window-size=${width},${height}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = await new Promise((ok, no) => { let b = ''; const t = setTimeout(() => no(new Error('浏览器 30 秒内没有启动')), 30000); proc.stderr.on('data', (d) => { b += d; const m = b.match(/DevTools listening on (ws:\S+)/); if (m) { clearTimeout(t); ok(m[1]); } }); proc.on('exit', () => no(new Error('浏览器退出: ' + b.slice(-300)))); });
  const sock = new WebSocket(ws); await new Promise((r) => (sock.onopen = r));
  let id = 0, sid; const wait = new Map(), handlers = [];
  const log = { errors: [], warnings: [], requests: [], external: [] };
  sock.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w[1](new Error(m.error.message)) : w[0](m.result); return; } handlers.forEach((h) => h(m)); };
  const send = (method, params = {}, s = sid) => new Promise((a, b) => { const i = ++id; wait.set(i, [a, b]); sock.send(JSON.stringify({ id: i, method, params, sessionId: s })); });
  handlers.push((m) => {
    const p = m.params;
    if (m.method === 'Runtime.exceptionThrown') log.errors.push('未捕获异常: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled') { const t = p.args.map((a) => a.value ?? a.description).join(' '); if (p.type === 'error' || p.type === 'assert') log.errors.push('console.error: ' + t); if (p.type === 'warning') log.warnings.push(t); }
    if (m.method === 'Log.entryAdded') { if (p.entry.level === 'error') log.errors.push('log: ' + p.entry.text); else if (p.entry.level === 'warning') log.warnings.push('log: ' + p.entry.text); }
    if (m.method === 'Network.requestWillBeSent') { const u = p.request.url; log.requests.push(u.slice(0, 80)); if (!/^(file|data|blob):/.test(u) && !(process.env.PAGE_URL && u.startsWith(new URL(process.env.PAGE_URL).origin))) log.external.push(u); }
  });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, undefined);
  sid = (await send('Target.attachToTarget', { targetId, flatten: true }, undefined)).sessionId;
  for (const d of ['Page', 'Runtime', 'Log', 'Network']) await send(d + '.enable');
  const size = async (w, h, mob = false, r = 1) => { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: r, mobile: mob }); await send('Emulation.setTouchEmulationEnabled', { enabled: mob, maxTouchPoints: mob ? 5 : 1 }); };
  await size(width, height, mobile, dpr);
  const b = {
    log, send, size,
    async eval(expr) { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
    async open(q = '') { await send('Page.navigate', { url: PAGE + q }); await b.until("document.body && document.body.dataset.state && !document.body.classList.contains('is-loading')", 90000); },
    async until(expr, ms = 30000) { const t = Date.now(); for (;;) { let v = false; try { v = await b.eval(`!!(${expr})`); } catch { /* 页面切换中 */ } if (v) return; if (Date.now() - t > ms) throw new Error('等待超时: ' + expr); await sleep(80); } },
    async shot(name) { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(HERE, name), Buffer.from(r.data, 'base64')); },
    async key(code, type = 'press') { const special = { Space: [' ', 32], Escape: ['Escape', 27], Enter: ['Enter', 13], ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39], ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40] }; const [key, vk] = special[code] || [code.slice(3).toLowerCase(), code.charCodeAt(3)]; const p = { code, key, windowsVirtualKeyCode: vk };
      if (type !== 'up') await send('Input.dispatchKeyEvent', { type: 'keyDown', ...p, ...(code === 'Space' ? { text: ' ' } : code === 'Enter' ? { text: '\r' } : {}) }); if (type !== 'down') await send('Input.dispatchKeyEvent', { type: 'keyUp', ...p }); },
    async click(sel) { const r = await b.eval(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: r[0], y: r[1], button: 'left', clickCount: 1 }); },
    async close() { try { await send('Browser.close', {}, undefined); } catch { /* 已关闭 */ } await new Promise((r) => { if (proc.exitCode !== null) r(); else { proc.on('exit', r); setTimeout(() => { proc.kill('SIGKILL'); r(); }, 5000); } }); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* 临时目录 */ } },
  };
  return b;
}
