# 反派 AI 娘比选

原设来自 ai-chan-sheets 提交 776175694e43123db379d3b3160ec6c35c48378f，原作者 [ZipZipPipe](https://space.bilibili.com/4168597)，仅限非商业使用。二次创作与转载须保留署名。未收录原设图。此处为比选稿，未拆件、未改游戏。

- [Grok](grok.png) 左侧 A 保留礼服和小翼，右侧 B 展开蝠翼，斧面加暗红裂纹。下方分别为冲锋和硬直。
- [Gemini](gemini.png) 左侧 A 素面长裙，右侧 B 星刃和金线裙边。下方分别为举手聚星与换位飞扑。每只袖口分别用双斜纹或单颗大四角星。

| 实尺 | A | B |
| --- | --- | --- |
| Grok | [彩色](grok-A.png) [灰度](grok-A-gray.png) | [彩色](grok-B.png) [灰度](grok-B-gray.png) |
| Gemini | [彩色](gemini-A.png) [灰度](gemini-A-gray.png) | [彩色](gemini-B.png) [灰度](gemini-B-gray.png) |

按 749c37a 的 6.0.1，1200×760 场景以 2400×1520 输出。上方站姿和下方突进是同一对象的两次取样，圈常显用于核对。站姿鞋底距圆心约 38～40，判定半径从 gameContent 取 30 / 26。逐像素检查圆内 alpha ≥ 128。水平冲锋与飞扑以整张姿势图高 98 / 90 为上限，前端距圆心为半径加 38。此处是静态摆位，未验证动作过渡、不同方向与真实判定事件。B 版换位时将星刃横向收在身后，保持身体高度不受星刃影响。人物和圈按 computeViewport 把场地纵坐标 536 换算到预警中线 548.97。

使用 hero-v2/tools 的依赖，从仓库根目录设置 HERO_DEV 指向本地 Vite 地址，运行 node concepts/bosses/girls/proof.cjs。Chrome 渲染水族馆、主角、敌弹与预警，再叠加杂兵图集和比选稿。旧造型按派工要求保留在 ../old/。
