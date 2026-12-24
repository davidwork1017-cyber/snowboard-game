# 声音系统

风声、板声、动作声、环境声和音乐全部在浏览器里实时合成，没有音频素材，下载量只有代码本身（约 97 KB，gzip 后约 35 KB）。引擎是纯 JavaScript，在 AudioWorklet 和 Node 里跑的是同一份代码，所以不开浏览器也能导出 WAV、量响度、跑测试。

原计划优先用 CC0 实录。能合规访问的来源里没有找到 CC0 的滑雪或踩雪录音，于是改成合成，并拿公开的实录量频谱和起伏，照着这些数值调。实录只用于测量，没有进仓库。

**开发过程中没有人听过这套声音。** 下面的判断全部来自频谱图和数值，上线前需要人戴耳机听一遍。

## 接入

```js
import { createAudio, sourcesFromWorld } from './audio/index.js';

const audio = createAudio({ basePath, settings: { quality: 'high', volumes: { music: 0.4 }, music: true, breath: true } });
const sources = sourcesFromWorld(world, (x, z) => terrain.height(x, z));

// 每帧一次，放在 sim.step 之后
audio.update(dt, sim.state, {
  weather, terrain, sources,
  region: terrain.region(x, z),
  surface: terrain.surface(x, z),
  camera: { yaw, pos },
});
for (const e of sim.events) audio.event(e);
```

浏览器要求用户先有一次操作才能出声。默认情况下，引擎会自己监听第一次点按或按键，不需要额外处理；想自己控制就传 `autoUnlock: false`，再在按钮回调里调用 `unlock()`。

| 方法 | 作用 |
|---|---|
| `unlock()` | 启动声音，返回 Promise，结果为是否已经能出声。可以重复调用 |
| `update(dt, simState, env)` | 每帧一次。停更新一两秒后，声音会自己淡出 |
| `event(e)` | 接收 `sim.events` 里的事件，也可以直接传类型名 |
| `setVolume(group, v)` | `v` 取 0 到 1，0.8 为原始音量。组名写错时返回 `false` |
| `getVolumes()` | 当前各组音量，可以直接存进设置 |
| `setView('first' \| 'third')` | 切换第一人称和第三人称 |
| `setMusic(on)`、`setBreath(on)` | 音乐开关、呼吸声开关 |
| `setQuality('low' \| 'medium' \| 'high' \| 'ultra')` | 切换档位 |
| `stats` | 状态、负载、声部数、错误数，供调试面板读取 |
| `dispose()` | 释放全部资源 |

`basePath` 是站点根目录的地址，用来找 `src/audio/worklet.js`。不传时按模块自己的位置找。

音量分组有 `master`、`ride`、`wind`、`foley`、`ambience`、`music`。音乐默认 0.5，其余默认 0.8。

### env 字段

全部可以缺省，缺了就用平地、晴天的默认值。

| 字段 | 内容 |
|---|---|
| `weather` | 天气对象，用到 `windX`、`windZ`、`gust`、`snowfall`、`tempC`、`sunElev`、`cloud`、`freshSnow` |
| `region` 或 `regions` | `terrain.region()` 的返回值、区域名，或 `{ forest: 0.7, bowl: 0.3 }` |
| `surface` | `terrain.surface()` 的返回值，提供松雪厚度和硬度。`sim.state.surface` 只有雪面名称，不传这一项就按雪面类型取默认厚度 |
| `terrain` | 传了就自动测量周围的树、岩壁和山脊，影响混响、风声和擦过树枝的声音 |
| `camera` | `{ yaw, pos }` 或 `{ dir, pos }`，决定声音方位 |
| `sources` | 定点声源数组，见下一节 |
| `day` 或 `hour` | 昼夜，不传就按太阳高度推算 |
| `stamina` | 体力，0 到 1，影响呼吸 |
| `paused` | 暂停时设为 `true`，声音淡出 |

想手动指定周围环境时，可以直接给 `trees`、`wall`、`high`（0 到 1）和 `wallL`、`wallR`（离岩壁的米数），它们优先于自动测量的结果。

### 事件

物理层发出的 `takeoff`、`land`、`crash`、`thud`、`bump`、`bottom`、`getup`、`hike`、`lift`、`near`、`rewind` 直接传入即可。脚步、蹬行和抓板由引擎从 `simState` 里判断，不用另外发事件。发现新地点时发 `discover`，音乐会奏一个短句。

### 定点声源

每个声源写成 `{ id, kind, x, y, z, gain, reach }`，后两项可选。`kind` 有这些：

`station` 缆车站、`tower` 缆车支架、`village` 小村、`icefall` 冻瀑、`flag` 旗子、`fire` 篝火、`rider` 别的滑手、`groomer` 压雪车。

`sourcesFromWorld(world, height)` 会从世界数据里的缆车和地点生成列表。列表可以很长，引擎只播放最响的 6 个，低档播放 3 个。

## 声音怎么来的

**板和雪。** 十个频段的噪声，加上稀疏的雪粒断裂脉冲，再乘以随滑行距离变化的粗糙度。速度、侧滑速度、立刃角、载荷、前后刃、松雪厚度和硬度都连续地改变每个频段。立刃在硬雪上侧滑时会有刃的跳动，冰面约 74 Hz，压雪约 49 Hz。雪面共八种：压雪、风压雪、雪壳、粉雪、冰、湖冰、岩石、木道具。

**风。** 按人和空气的相对速度算，左右耳各自计算，转头时会变。山脊上有呼啸声，峡谷里有低频嗡鸣，林中有枝叶声，暴风雪时有雪粒打在镜片和头盔上的声音。第一人称高频变闷，呼吸更清楚；第三人称更开阔。

**动作。** 起跳、落地、抓板、摔倒、撞树、撞石、扣固定器、脚步、蹬行、衣物和呼吸都由少量共用声部合成，总数上限 50 个。落地声随冲击速度变响，在粉雪上比在冰上闷。

**环境。** 林中有鸟叫和枝头落雪，冰川有冰裂，湖面有冰鸣，夜里有猫头鹰。混响随树林、岩壁和开阔程度变化，岩壁会带来回声。

**音乐。** 很少的长音和零星琴音，奏一两分钟就停下。速度快时自动变轻，夜里和暴风雪时更暗。

## 响度与性能

总输出经过压缩和限幅，真峰值不超过 −0.5 dBTP，由测试保证。压雪和冰上滑行约 −16 到 −19 LUFS，粉雪约 −24，徒步约 −25，夜里静止约 −39。响度计与 ffmpeg 的 `ebur128` 对过三个场景，读数一致。

| 项目 | 实测 |
|---|---|
| 音频下载 | 0 |
| 音频节点 | 1 个，长跑中不增长 |
| CPU | 服务器上的 Node 里约占一个核的 10%。无显卡的测试浏览器自报负载 15% 到 27% |
| 同时发声 | 长跑中最多约 20 个，上限 50 个 |

`low` 档用 32 kHz 采样率，并减少混响和声源。音频线程负载连续偏高时，会自动降到低档。采样率在启动时定下，运行中改成低档不会改变采样率。

切到后台标签页时，声音淡出后挂起，回来再恢复。局域网 http 等不能使用 AudioWorklet 的环境，会改在主线程里跑低档，这时画面掉帧可能带来断续。

## 工具

```sh
node --test test/audio/*.test.mjs                      # 全部测试
node tools/audio/render.mjs all                        # 用真实物理轨迹导出各场景的 WAV，打印响度表
node tools/audio/render.mjs carve --fp --solo ride     # 单个场景，第一人称，只听板声
node tools/audio/steady.mjs                            # 各雪面随速度变化的响度表
python3 tools/audio/spectrogram.py out.png a.wav@2-6   # 频谱图，@ 后面是起止秒数
node tools/audio/soak.mjs <playwright-core 路径> 300    # 浏览器长跑
```

`tools/audio/lab.html` 是实验台，需要经本地 http 服务打开。速度、侧滑、刃角、风、天气等参数都可以拖动，每个动作有按钮，每组声音可以单独听。

## 与实录的对照

对照的是公开视频和录音里挑出的几十秒干净片段，大多是双板，也有压缩和机内降噪的痕迹，只能当粗略参考。

| 指标 | 实录 | 合成 |
|---|---|---|
| 2 到 8 kHz 每 8 毫秒的起伏（变异系数） | 0.20 到 0.27 | 0.25 到 0.33 |
| 峰度 | 多数 4 到 10 | 6.5 到 10，雪壳约 33 |
| 走刃时 100 毫秒响度的标准差 | 3 到 5 dB | 约 2 dB |

普通白噪声的起伏约为 0.10。

已知的差距：

- 走刃的响度变化偏平，真实录音的强弱差更大。
- 呼吸没有实录可以对照，估计是最容易听出破绽的一项。觉得别扭可以用 `setBreath(false)` 关掉。
- 鸟叫和猫头鹰只是简单的音高曲线，估计听久了会单调。
- 深雪脚步的中高频比参考录音略多，高频拖尾也更长。
- 没有在 Safari 和手机上测过，只在 Chromium 里跑过。

以后要是拿到合规的 CC0 实录，最值得替换的是呼吸、鸟叫和脚步。
