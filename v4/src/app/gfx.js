/* 着色器编译或链接失败时的兜底：错误详情打到控制台，给玩家一条短提示，不要悄悄缺一块画面。 */
const clip = (s, n) => String(s || '').replace(/\0/g, '').trim().slice(0, n);
export function watchShaders(renderer, el) {
  const seen = new Set(); let told = false; el.addEventListener('click', () => el.classList.remove('on'));
  renderer.debug.onShaderError = (gl, p, vs, fs) => {
    if (gl.isContextLost()) return; const src = gl.getShaderSource(fs) || '', tag = (k) => (src.match(new RegExp('#define ' + k + ' (.*)')) || [])[1] || '', name = clip(tag('SHADER_NAME') + ' ' + tag('SHADER_TYPE'), 80) || '未命名';
    let n = 0; const N = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; for (let i = 0; i < N; i++) { const u = gl.getActiveUniform(p, i); if (u && /sampler/i.test((src.match(new RegExp('uniform[^;]*\\b' + u.name.replace(/\[.*/, '') + '\\b')) || [''])[0])) n += u.size; }
    if (!seen.has(name)) { seen.add(name); console.error(`着色器失败：${name}\n链接：${clip(gl.getProgramInfoLog(p), 600)}\n顶点：${clip(gl.getShaderInfoLog(vs), 600)}\n片元：${clip(gl.getShaderInfoLog(fs), 600)}\n采样器 ${n || '未知'}，显卡上限 ${gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)}`); }
    if (!told) { told = true; el.classList.add('on'); }
  };
}
