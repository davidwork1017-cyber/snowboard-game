# 雪道疾驰 · Alpine Snowboard

一个零依赖、打开浏览器就能玩的 **3D 第三人称单板滑雪**网页游戏。程序化雪道、旗门连击、空中转体/空翻、障碍碰撞、特技计分与终点结算，全部由原生 JavaScript + Three.js 实现。

![开始界面](verify/01-start.png)

![游戏画面](verify/02-playing.png)

![终点结算](verify/03-finish.png)

## 立即游玩

- **在线试玩（v1 · 雪道疾驰）**：<https://davidwork1017-cyber.github.io/snowboard-game/>
- **在线试玩（v2 · 雪巅速降）**：<https://davidwork1017-cyber.github.io/snowboard-game/v2/>
- **在线试玩（v3 · 滚落线）**：<https://davidwork1017-cyber.github.io/snowboard-game/v3/>
- **在线试玩（v4 · 滚落线，写实雪山，试玩版）**：<https://davidwork1017-cyber.github.io/snowboard-game/v4/>

v2 是同一份需求、不同模型独立实现的对比版本，代码在 [`v2/`](v2/)，两版最佳成绩使用不同的 localStorage 键，互不影响。

本地运行：

- **最简单**：直接用浏览器打开 `index.html`（v2 则打开 `v2/index.html`；脚本均为普通 `<script>`，`file://` 下无 CORS 问题）。
- 或在本目录启动静态服务器：

  ```bash
  python3 -m http.server 8000
  # 浏览器访问 http://localhost:8000/（v2 为 /v2/）
  ```

## 操作

| 按键 | 作用 |
| --- | --- |
| `A` / `D` 或 `←` / `→` | 左右转向压弯；空中为转体 spin |
| `W` / `↑` | 蹲伏加速（极速更高、转向略钝）；空中为前空翻 |
| `S` / `↓` | 刹车减速；空中为后空翻 |
| `空格` | 跳跃；摔倒后快速起身 |
| `R` | 重新开始 |
| `P` / `Esc` | 暂停 / 继续 |
| `M` | 静音切换 |

触屏设备会自动显示虚拟按钮。

## 玩法

- 沿 1400 米程序化雪道下滑，穿过 **14 道红蓝旗门**：从两杆之间通过得分并累积连击，漏门连击清零。
- 空中用 `A/D` 转体（180/360/540/720）、`W/S` 空翻，干净落地按度数获得特技分。
- 撞上松树或岩石会摔倒并扣分；落地时板身朝向偏差过大也会摔。
- 到达终点拱门后结算总分（距离分 + 旗门分 + 特技分 − 摔倒惩罚），最佳成绩保存在浏览器 `localStorage`。
- 雪道上有 7 个跳台，出界进入深雪会大幅减速。

## 技术要点

- Three.js r160（UMD，本地 `lib/three.min.js`，**无 CDN、无构建步骤、无 npm 依赖**）。
- 统一地形高度函数 `SB.heightAt(d, u)` 同时驱动地形网格与玩家物理，玩家始终贴合雪面。
- 固定种子随机（mulberry32）生成树林、岩石、旗门与布局，每次开局一致。
- InstancedMesh 渲染数百棵松树；自定义 shader 雪粒点精灵、粒子雪雾、跟随相机、FOV 速度感。
- WebAudio 合成风声与音效（首次点击开始后启用）。
- 关键参数集中在 `js/util.js` 的 `SB.CFG`，方便调手感。

## 目录结构

```
index.html                  页面结构 / HUD / 面板 / 触屏控件
style.css                   全部样式
js/util.js                  命名空间、常量、随机、工具、存档
js/world.js                 地形、雪纹理、天空、装饰、旗门、拱门
js/player.js                滑雪者模型、街机物理、跳跃与落地判定
js/fx.js                    雪粒 / 雪雾 / 飘雪
js/audio.js                 WebAudio 合成音效
js/game.js                  渲染、相机、输入、状态机、计分、Demo AI、主循环
lib/three.min.js            Three.js r160（本地）
verify/                     无头验证脚本与截图
.github/workflows/          GitHub Pages 自动部署
```

## 自测

```bash
node verify/logic-test.mjs   # 11 项玩法断言（计分/摔倒/旗门/空翻）
node verify/cdp-check.mjs    # 无头 Chromium + CDP：控制台 0 报错并生成三张截图
```

`?demo=1` 可观看自动滑行演示（`&fast=1` 加速），`window.__sbDebug` 暴露调试钩子。

## License

[MIT](LICENSE)。Three.js 版权归 Three.js Authors 所有（MIT）。
