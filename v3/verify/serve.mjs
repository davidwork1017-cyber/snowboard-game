/* 把项目挂在 http://127.0.0.1:端口/v3/ 下，再用这个地址跑另一个脚本，验证子路径部署。用法：node verify/serve.mjs controls.mjs */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join, extname, normalize } from 'node:path';
import { HERE } from './cdp.mjs';
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const srv = createServer(async (q, r) => { const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)); try { if (!p.startsWith('/v3/') || p.includes('..')) throw 0; const f = p === '/v3/' ? 'index.html' : p.slice(4); const d = await readFile(join(HERE, '..', f)); r.writeHead(200, { 'content-type': TYPE[extname(f)] || 'application/octet-stream' }); r.end(d); } catch { r.writeHead(404); r.end(); } });
srv.listen(0, '127.0.0.1', () => { const url = `http://127.0.0.1:${srv.address().port}/v3/`; const c = spawn(process.execPath, [join(HERE, process.argv[2]), ...process.argv.slice(3)], { stdio: 'inherit', env: { ...process.env, PAGE_URL: url } }); c.on('exit', (code) => { srv.close(); process.exit(code); }); });
