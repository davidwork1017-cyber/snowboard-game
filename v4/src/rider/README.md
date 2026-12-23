# 人物与滑雪板

约定见 `docs/CONTRACT.md`。换装备、缆车座位、扛板和第一人称的接口见 `docs/rider.md`。

```js
import { loadRider } from './src/rider/index.js';
const rider = await loadRider({ renderer, quality: 'high', outfit: 'ember', stance: 'regular' });
scene.add(rider.object3D);
rider.update(dt, sim.state, { terrain, wind, snowfall });   // 每帧一次，在相机更新之前
```

## 约定之外的接口
| 接口 | 说明 |
|---|---|
| `setGear({ 部位: id })` | 按装备 id 换装，id 清单见 `docs/rider.md` |
| `setOutfit(名字或对象)` | 六套搭配 `ember`、`tide`、`ink`、`moss`、`dusk`、`snow`；传对象时只改写到的字段，字段见 `outfits.js` |
| `setStance('regular' \| 'goofy')` | 右脚在前时整套动作镜像 |
| `setLod(0 \| 1 \| 2 \| null)` | 固定一档；`null` 按镜头距离和画质自动选 |
| `stats()` | 当前档位、draw、三角数、贴图显存 |

## env 里读取的字段（都可以不给）
| 字段 | 用途 |
|---|---|
| `terrain.height(x, z)` | 徒步和蹬行时脚踩在哪、手扶雪、摔倒后身体落在哪；不给就用板所在的平面 |
| `wind {x, y, z}` | 帽子和下摆摆动，风越大抖得越厉害 |
| `fatigue` 0–1 | 累不累：喘气幅度、手臂下垂、隔一阵甩手。不给就按滑行时间和受力自己累积，停下来恢复 |
| `cold` 0–1 | 冷不冷：缩肩、手臂收拢。不给就取 `snowfall` 的七成 |
| `wet` 0–1 | 衣服潮湿程度；不给就自己累积 |
| `snowOnBody` 0–1 | 身上积雪；不给就按 `snowfall`、陷雪深度和摔倒自己累积 |

## 第一人称
先 `setView('first')`，再每帧在 `update` 之后调 `getHeadPose(out, look)`，得到 `out.pos`、`out.quat`（世界坐标，镜头朝 -z）。近裁剪面用 0.05 m。头部朝向会平滑跟随视线和身体，不会照搬板的每一下震动。影子仍是完整人物。

## 身体着雪
摔倒、翻滚时身体各部位碰到雪面，弯里手扶雪、起身撑地也算。都在 `rider.update()` 之后读取，世界坐标，不用管左右站法。

| 接口 | 说明 |
|---|---|
| `rider.impacts` | 这一帧新发生的撞击，数组，没有就是空的。下次 `update` 会清空，要留就自己复制 |
| `rider.onImpact = (hit) => {}` | 同样的内容，在 `update` 里逐个回调 |
| `rider.contacts` | 此刻正压在雪上的部位，用来拖出一道浅沟、持续扬雪 |

| 字段 | 说明 |
|---|---|
| `part`、`side` | 部位 `head`、`shoulder`、`back`、`hip`、`knee`、`elbow`、`hand`；`side` 是 `L`、`R` 或空 |
| `x, y, z` | 着雪点，y 在雪面上 |
| `vx, vy, vz` | 着雪前一刻的速度，m/s（`contacts` 里是当前速度） |
| `r` | 这个部位的半径，m，可以直接当坑的半宽 |
| `speed`、`impulse` | 垂直雪面的速度 m/s、冲量 N·s，只有 `impacts` 有。手轻点一下约 5，肩背重摔 40–150 |
| `t` | 从开始摔算起的秒数 |

同一个部位离开雪面不到 0.07 秒又落下，不会重复报。坑的深浅要按雪质换算：压雪道浅，粉雪深。

```js
/* 压坑、炸雪团。soft：松雪厚度 m（terrain.surface 的 depth） */
function bodyInSnow(rider, { deform, spray, terrain }) {
  const s = {};
  for (const h of rider.impacts) {
    const soft = Math.min(0.5, terrain.surface(h.x, h.z, s).depth || 0), k = Math.min(1, h.impulse / 90), d = (0.02 + 0.45 * soft) * (0.35 + 0.65 * k), L = 0.12 + 0.02 * Math.hypot(h.vx, h.vz), a = Math.atan2(h.vx, h.vz), ux = Math.sin(a) * L, uz = Math.cos(a) * L;
    deform.stamp({ x0: h.x - ux, z0: h.z - uz, x1: h.x + ux, z1: h.z + uz, half: h.r * (1 + 0.5 * k), depth: d, rim: d * 0.6, side: 0 });
    spray.emit({ x: h.x, y: h.y + 0.04, z: h.z, vx: h.vx * 0.45, vy: 0.8 + h.speed * 0.45, vz: h.vz * 0.45, n: Math.round(10 + 70 * k), spread: 1.2 + h.speed * 0.5, puff: 0.10 + 0.25 * Math.min(1, soft * 3), w: h.r * 3, size: 0.18 + 0.15 * k });
  }
  for (const c of rider.contacts) if (c.last) deform.stamp({ x0: c.last.x, z0: c.last.z, x1: c.x, z1: c.z, half: c.r * 0.8, depth: 0.012, rim: 0.01, side: 0 });
}
```

上面 `c.last` 要自己记：按 `part + side` 存上一帧的位置，隔了一帧以上没出现就断开。

## 代码
- `motion.js`：由 state 算出全身骨骼。纯 JS，不依赖 three，可以在 Node 里跑。
- `ragdoll.js`：摔倒时的 14 点布娃娃，按前刃、后刃、撞树、落地、低速区分摔法。`skirt.js`：外套下摆的小布料网，20 列 × 4 行，每帧约 0.2 ms；着色器按绑定位置在网里取偏移，不增加三角和 draw。`idle.js`：待机和庆祝动作。
- `material.js`：褶皱混合、潮湿、积雪、镜片反射、板的弯曲。`detail.js`：运行时算出来的布纹和细折痕。`outfits.js`：装备目录和配色。

骨骼矩阵以板的位置为原点计算，在离世界原点几公里的地方也不会抖。

## 测试与出图
```
node --test test/rider/motion.test.mjs
node tools/rider/shots.mjs all --out=out/shots      # 需要 playwright-core，目录用环境变量 PLAYWRIGHT_FROM 指定
```
单独查看人物：起一个静态服务器，打开 `tools/rider/lab.html`。
