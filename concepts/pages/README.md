# 开始页

原稿 title.png。导出方式见 [场地说明](../aquarium/README.md)。title-safe.png 白框标明通用安全区，绿框保护脸和游戏名，金框留给 UI。见 review 目录中的 [720p](../aquarium/review/title1280.png) 和 [1080p](../aquarium/review/title1920.png) 实机截图。

三张 WebP 都是 1920×1080，底图已去除摆动发梢，静态显示也要叠加 title_hair.webp。发尾以 (672,356.4) 为中心，左右摆动各 1°。水光层包含额外的水珠。UI 在 PageBackdrop.tsx 的 TITLE_DYNAMIC_LAYERS 中加入以下两项即可启用。当前只在测试浏览器中试装过，正式入口默认仅加载底图。

```ts
{ kind: "hair", file: "title_hair.webp", transformOrigin: "35% 33%" },
{ kind: "fx", file: "title_fx.webp" },
```

新版发梢检查见 [左摆](endings/review/locks-1.png)、[静止](endings/review/locks0.png)、[右摆](endings/review/locks1.png)。原场地目录的开始页截图仅供布局参考。

## 商店、升级与结算

所有图均为 1920×1080 的 WebP，位于 game/public/assets/pages/。从下往上依次叠放，同一容器居中裁切 cover，放在卡片下方并禁用指针事件。减少动态效果时保留透明层，只停动画。

| 页面 | 底图 | 透明层，从下往上 | 底图 / 透明层字节 |
| --- | --- | --- | --- |
| 商店与升级 | shop_bg | 无 | 97574 / 0 |
| 通关 | victory_bg | victory_water、victory_confetti | 288492 / 97308 |
| 阵亡 | gameover_bg | gameover_whale | 183806 / 15630 |
| 开始 | title_bg | title_hair、title_fx | 363806 / 93886 |

水流从右上缺口涌出，可绕 91.5% 29% 轻微缩放。彩带可缓慢下落，小鲸鱼可上下浮动。三张新页面透明层共 112938 字节。水流、彩带和小鲸鱼都没有烘进底图。

### Chrome 实测卡片框

坐标按左、上、宽、高取整，单位 CSS 像素。点击尺寸查看真实卡片临时换背景的预览，未修改 UI 源码。

| 页面 | 1280×720 | 1920×1080 |
| --- | --- | --- |
| 商店 | [24,80,1232,560](endings/review/shop1280.png) | [24,260,1872,560](endings/review/shop1920.png) |
| 升级 | [60,191,1160,337](endings/review/levelup1280.png) | [380,371,1160,337](endings/review/levelup1920.png) |
| 通关 | [390,96,500,528](endings/review/victory1280.png) | [710,276,500,528](endings/review/victory1920.png) |
| 阵亡 | [390,96,500,528](endings/review/gameover1280.png) | [710,276,500,528](endings/review/gameover1920.png) |

沿用 hero-v2/tools 的 sharp 和 Playwright 依赖。在仓库根目录执行 node concepts/pages/endings/export.cjs 导出商店和结算，开始页由 node concepts/aquarium/export.cjs 调用 endings/hair.cjs 导出。设置 HERO_DEV 为本地 Vite 地址后执行 node concepts/pages/endings/proof.cjs 复查卡片。
