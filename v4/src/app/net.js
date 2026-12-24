/* 下载：失败自动重试 3 次，间隔 0.7、2、5 秒；传到一半断了、20 秒没动静也算失败。重试用完抛出 NetError，错误页据此说实话。 */
export const RETRY = { waits: [700, 2000, 5000], stall: 20000 };
export class NetError extends Error { constructor(url, why) { super(`没下载完：${url}（${why}）`); this.name = 'NetError'; this.net = true; } }
const nap = (ms) => new Promise((k) => setTimeout(k, ms));
/* 做 1 + waits.length 次。fn(第几次)；返回 fn 的结果；onRetry(第几次, 错误) */
export async function retry(fn, { waits = RETRY.waits, onRetry } = {}) { for (let i = 0; ; i++) { try { return await fn(i); } catch (e) { if (i >= waits.length || (e && e.final)) throw e; if (onRetry) onRetry(i + 1, e); await nap(waits[i] * (0.85 + 0.3 * Math.random())); } } }
/* 包一层 fetch。整个文件收齐了才交出去，所以半路断掉也能从头再来。onBytes(增量) 在重来时会先退回已计的字节 */
export function steady(f0, { onBytes = () => {}, onRetry, waits = RETRY.waits, stall = RETRY.stall } = {}) {
  return async function (input, init) {
    const url = typeof input === 'string' ? input : input && (input.url || input.href) || String(input); if (/^(blob|data):/.test(url)) return f0(input, init); const name = url.split('/').pop().split('?')[0];
    return retry(async (i) => {
      const c = new AbortController(), src = init && init.signal; let got = 0, idle; const arm = () => { clearTimeout(idle); idle = setTimeout(() => c.abort(), stall); }; if (src) src.addEventListener('abort', () => c.abort(), { once: true }); arm();
      try {
        const r = await f0(typeof input === 'object' && input.clone ? input.clone() : input, { ...init, signal: c.signal, ...(i ? { cache: 'reload' } : {}) }); if (!r.ok) { const e = new NetError(name, r.status); e.final = [401, 403, 404, 410].includes(r.status); throw e; } if (!r.body) return r;
        const rd = r.body.getReader(), parts = []; for (;;) { const { done, value } = await rd.read(); if (done) break; arm(); parts.push(value); got += value.byteLength; onBytes(value.byteLength, name); }
        const o = new Response(new Blob(parts), { status: r.status, statusText: r.statusText, headers: { 'content-type': r.headers.get('content-type') || '' } }); Object.defineProperty(o, 'url', { value: r.url || url }); return o;
      } catch (e) { onBytes(-got, name); if (src && src.aborted) { e.final = true; throw e; } throw e instanceof NetError ? e : new NetError(name, e && e.name === 'AbortError' ? '等太久' : (e && e.message) || e); } finally { clearTimeout(idle); }
    }, { waits, onRetry });
  };
}
/* 贴图走 <img>，不经过 fetch：给加载器补上同样的重试 */
export function steadyImages(ImageLoader, { waits = RETRY.waits, onRetry } = {}) { const L = ImageLoader.prototype.load; ImageLoader.prototype.load = function (url, ok, pg, no) { const go = (i) => L.call(this, i ? url + (url.includes('?') ? '&' : '?') + 'r=' + i : url, ok, pg, (e) => { if (i >= waits.length || /^(blob|data):/.test(url)) { if (no) no(new NetError(String(url).split('/').pop(), '图片')); return; } if (onRetry) onRetry(i + 1, e); setTimeout(() => go(i + 1), waits[i]); }); return go(0); }; return () => { ImageLoader.prototype.load = L; }; }
/* 启动失败属于哪一类：net 没下载完，gl 没有 WebGL2，err 其它 */
export const whyFatal = (e, gl = true) => (!gl ? 'gl' : e && (e.net || /Failed to fetch|NetworkError|Load failed|dynamically imported|error loading/i.test(String(e.message || e))) ? 'net' : 'err');
export const FATAL = { gl: ['这个浏览器打不开 3D 画面', '需要 WebGL2。请换新版 Chrome、Edge、Safari 或 Firefox，并确认开着硬件加速。'], net: ['雪山还没下载完', '网络断断续续，自动试了几次都没成功。看看网络，再点一次重试。进度都在。'], err: ['启动时出了点问题', '点重试再来一次。要是一直这样，换个浏览器试试。进度都在。'], lost: ['画面断了', '显卡没能恢复过来。点重试会回到刚才的地方。'] };
