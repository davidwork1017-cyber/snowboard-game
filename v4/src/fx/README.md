# 特技雪效：接法

代码在 `src/fx/`，总控是 `trick.js` 的 `TrickFX`。设置项的数据在 `settings.data.js`。

## 接进主循环

```js
import { TrickFX } from './fx/trick.js';
const fx = new TrickFX({ T, W, renderer, spray });      // spray 是 W.add(new Spray(T, W.q)) 那个
for (const e of events) fx.event(e, sim.state);         // move / moveDone / moveMiss / takeoff / land / crash / styleChange
fx.keepOut([{ x, y, w, h }]);                           // 每帧报当前真的显示着的提示框，0..1，左上为原点；没有就传空数组
fx.update(dt, state, cam, { first, weather: W.w });     // 在 W.update 之前。state 用 sim.state 的字段：pos vel quat heading edge speed mode move
hold.w = fx.hold(hold.w);                               // 传给 W.render 的 opt.hold，不然动态模糊会把飞雪抹成横条
W.render(cam, dt, opt);
fx.render();                                            // 镜头雪。画在成片上，雪镜边框之前
fx.frame(ms);                                           // 实时循环里报原始帧时间，紧了自动减
```

重置位置、换场景时调 `fx.reset()`；加载时调一次 `fx.warm()`，再画一帧，把着色器编好，免得第一次做动作卡一下。

## 其他接口

| 调用 | 作用 |
|---|---|
| `fx.set('off' \| 'low' \| 'full')` | 「镜头溅雪」设置，默认 `full`。只管镜头上的雪，场景里的雪不受影响 |
| `fx.splash(k)` | 单独往镜头上溅一次，`k` 0..1（撞树、摔倒） |
| `fx.trick({ style, id, tier, perfect, phase })` | 不经过物理手动放一次，教学和调试用 |
| `fx.info()` | 镜头雪粒数、估算覆盖率、当前减到几成 |
| `state.hand`、`state.com` | 可选。给了就用真的手位、重心，没有就估算 |

`state.pump`（0..1，可选）是推速度的力度，贴地雪粒会跟着加。贴地雪粒不用另外调用：滑行超过 6 m/s 自动出现，只在两侧，不占新的绘制。

动作大小取事件里的 `tier`（1 小、2 中、3 大）；`small: true` 一律按小动作，不上镜头。

## 和滑行雪雾的分工

平时滑行的雪雾、冰屑归 `ride.js`。`TrickFX` 建好以后会在 `spray.trick` 上留一个标记，`ride.js` 看到它就让出两处：

- 落地：有空中动作，或者落地竖向速度超过 4 m/s 时，雪圈由 `TrickFX` 画，`ride.js` 只在雪面压坑；其余小落地全由 `ride.js` 画。两边都用 `fx.lands(e)` 判断，每次落地只喷一次，跟事件先发给谁无关。摔倒时 `TrickFX` 只溅镜头。
- 地面动作进行中：`ride.js` 的扬雪减到四成，雪墙由 `TrickFX` 画。

没有建 `TrickFX` 时，`ride.js` 的表现和原来一样。

## 查视野、开销、显卡上限

```
node tools/fx/guard.mjs                 # 视野：默认查连做十个，第三、第一人称
node tools/fx/live.mjs high 1500        # 常驻录像页，任务用 tools/fx/job.sh 交
node tools/fx/record.mjs <场景>         # 单次录像，参数见文件头；--base=目录 拿旧代码做对照
```

`tools/fx/lab.html` 是手动调试页：起静态服务后打开，选流派、大小、雪质、视角、天气，点「放」。
