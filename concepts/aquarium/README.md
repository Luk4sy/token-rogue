# 走进水族馆

- S01、S02 由 arena.png 导出四条机柜和一张地面，由 water.png 导出水纹。Pixi 根据 WALKABLE 拼接，地面左上角 (52,68)，右下角 (1148,712)，机柜和四角漏水在区域外。六处水纹复用同一张贴图，暂停冻结，重开复位。
- S05 见 [开始页交接](../pages/README.md)。F14 本批只换红球，白芯、珊瑚红球身和深色实边按快照半径同比例缩放，外围光晕不参与判定。
- 新增场地图片按 RGBA8 展开合计 6.89 MiB，开始页每层 7.91 MiB，三层合计 23.73 MiB。仅计解码像素，不计浏览器缓存、显存副本和 mipmap。

## 复验记录

Chrome 159.0.8154.113。1280×720、DPR 2、观察到约 120 Hz 的 RAF 回调频率。正式构建 stress 30 秒共 3601 个帧间隔，中位 8.3 ms，P95 10.0 ms，最长 10.5 ms。实机键盘移动、冲刺、自动开火和压力测试均无控制台错误。

在 1200×760 的独立 Pixi 场地层，以 50 ms 步长模拟 30 秒，每整秒读回一次含首尾。按 (0.2126R + 0.7152G + 0.0722B) / 255 计算，每处取中心周围 64×64 区域。以下为各项 31 次采样中的最高平均值。

| (227,184) | (927,172) | (304,481) | (742,538) | 全可行走区 |
| --- | --- | --- | --- | --- |
| 11.94% | 12.23% | 11.80% | 11.91% | 11.98% |

相对关掉水纹的同位置像素，采样最大增亮 6.02 个百分点。

[开始页进入战斗](review/title.mp4) 为正式入口按实际截图速率编码。以下三个片段为游戏渲染器逐帧导出，60 fps，不含 DOM 界面。[四边巡行](review/edges.mp4) 用测试快照控制主角与三种怪的坐标，验证边框在角色下层。[弹幕](review/bullets.mp4) 使用假引擎。[11 秒实战](review/combat.mp4) 使用真实引擎和脚本输入。另见同种子弹幕灰度 [旧版](review/before-gray.png) 和 [新版](review/after-gray.png)。

## 复现

从仓库根目录运行，工具依赖见 concepts/deepseek/hero-v2/tools。HERO_DEV 填本地 Vite 开发地址，HERO_PREVIEW 填正式构建预览地址，均带末尾斜杠。导出脚本会刷新资产，录像脚本会更新 review 中对应文件。

```sh
node concepts/aquarium/export.cjs
node concepts/aquarium/measure.cjs
node concepts/aquarium/record.cjs
node concepts/aquarium/title.cjs
node concepts/aquarium/layers.cjs
node concepts/deepseek/hero-v2/tools/play.cjs
node concepts/deepseek/hero-v2/tools/stress.cjs
```

layers.cjs 只在测试页临时注入两层配置，将 ±1° 截图保存到 .cache/hero-v2，不修改 UI。
