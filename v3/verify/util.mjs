/* 验证脚本共用：把玩家摆到指定位置（只用于布置场景，操作一律走真实按键）、检查结果输出 */
export const M = '?debug=1&manual=1';
export const place = (s, u = 0, v = 20) => `(()=>{const m=__sb3.sim,T=__sb3.T,s=${s};m.z=-s;m.x=T.pathX(s)+(${u});m.y=T.height(m.x,m.z);m.yaw=Math.atan(T.centerSlope(s));m.spin=0;m.vx=Math.sin(m.yaw)*${v};m.vz=-Math.cos(m.yaw)*${v};m.vy=-${v}*.2;m.nextGate=T.gates.filter(g=>g.s<=s).length;m.prev=m.snap()})()`;
/* 摆到道内第一棵树 / 第一块岩石上方 13 米，正对着它 */
export const charge = (list) => `(()=>{const m=__sb3.sim,T=__sb3.T,o=T.${list}.find(o=>o.on);m.z=o.z+13;m.x=o.x;m.y=T.height(m.x,m.z);m.yaw=0;m.vx=0;m.vy=-4;m.vz=-19;m.nextGate=T.gates.filter(g=>g.s<=-m.z).length;m.prev=m.snap()})()`;
export const tick = (sec) => `__sb3.tick(${sec})`;
export const until = (cond, max = 100) => `(()=>{const m=__sb3.sim;let n=0;while(!(${cond})&&n++<${max * 60})__sb3.skip(1/60);__sb3.tick(1/60);return !!(${cond})})()`;
export function checker() {
  const rows = [];
  return { rows, ok(name, pass, info = '') { rows.push([name, !!pass, info]); console.log((pass ? '通过  ' : '失败  ') + name + (info !== '' ? '  [' + info + ']' : '')); }, end(b) {
    this.ok('控制台无报错、无未捕获异常', b.log.errors.length === 0, b.log.errors.join(' | '));
    this.ok('没有外部网络请求', b.log.external.length === 0, `本地文件请求 ${b.log.requests.length} 次，外部 ${b.log.external.length} 次`);
    const w = [...new Set(b.log.warnings.map((x) => x.slice(0, 110)))]; console.log('警告（不算错误）:', w.length ? w.join(' | ') : '无');
    const bad = rows.filter((r) => !r[1]).length; console.log(`共 ${rows.length} 项，失败 ${bad} 项`); return bad; } };
}
