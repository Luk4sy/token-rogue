# 第三批杂兵与水花 · 给动作岗位

运行文件在 game/public/assets/mobs/mobs.png 和 mobs.json。单张 512×640 RGBA8，解码 1.25 MiB，含 mipmap 约 1.67 MiB。目录同名的 concepts/mobs/mobs.png 和 shards.png 是绘制原稿，游戏不加载。

[16 只混战](battle.png) · [灰度](battle-gray.png) · [30 只弹窗虫](swarm.png) · [同时碎裂 10 只](burst.png) · [判定圈核对](radius.png) · [姿势四倍图](check-4x.png) · [出水、开火和击杀四倍图](effects-4x.png)

混战用当前渲染器、测试快照和 1200×760 逻辑场地，保留主角、预警与红球，按 JSON 叠入杂兵并将敌弹实边放回最上层。均为静态设计示意，动作、生命周期、同帧性能和实际图层待接入后验收。姿势图按行排虫、史莱姆、炮台，按列排移动、近身或蓄力、受击、死亡。poses/ 内有单独透明图。

## 坐标

沿用 hero/reactions.json 格式。parts 的 left、top、w、h 是图集矩形，四周预留 3 像素。x、y 是在 768 方形原画布上裁切的起点，pivot、joints 是该画布上的点。原画布每 8 单位为 1 逻辑像素，图集每 4 像素为 1 逻辑像素。poses 中每项为 [零件名, 锚点 X, 锚点 Y, 顺时针角度, 左右镜像]，后两项默认 0、false，按从后往前绘制。共享图集，销毁子纹理时保留 source。

```ts
// 容器原点放在插值后的怪物中心，容器比例为 1
sprite.anchor.set((p.pivot[0] - p.x) / (2 * p.w), (p.pivot[1] - p.y) / (2 * p.h))
sprite.position.set((X - 384) / 8, (Y - 384) / 8)
sprite.scale.set(mirror ? -0.25 : 0.25, 0.25)
sprite.angle = degrees
```

## 切换与复用

- popup_bug 对应 bug，半径 15。bug_leg 以左侧髋轴为根，一件镜像装六次，脚尖见 joints.foot。窗口置前，move、near、hit 可原位替换。80px 内换瞪眼张口，只做表情。死亡用 shard_0 到 shard_5 各一块。
- fat_slime 对应 slime，半径 24。move、near、hit 整体换表情和轮廓，受击凹陷图下移 2px 保持底边，鼓瘪可用网格。死亡鼓胀后用 bubble 分散，配两片窗口。两类近身表情都不增加攻击前摇。
- ad_turret 对应 turret，半径 18。strut 复用三次，base 在中间，horn 在前面。喇叭默认朝右，只旋转喇叭指向目标。shotCooldownTicks ≤ 18 用同锚点 horn_lit，收缩由动作处理。受击歪斜，死亡时喇叭和三支腿分别弹开，配两片窗口。近身图的键统一为 turret_near，实际触发只看冷却。
- F12 用 foam 做落水白沫，配 spray、drop。F13 复用 splash、burst 和暗红碎片，0.35 秒内结束。F14 在 enemy_fired 时沿真实开火方向从 joints.muzzle 喷出 sound，环默认向右。关节点相对 pivot 的差除以 8，再跟随部件旋转缩放。保持原红球、预警和判定点在上层。
- 核对图从 gameContent 读取半径。青线为真实圆边，细腿、脚尖及局部壳角可能在圆外，不能用贴图包围盒重算碰撞。

在仓库根目录执行 node concepts/mobs/pack.cjs 重建图集和 JSON，再将 HERO_DEV 设为带尾斜杠的 Vite 开发地址，执行 node concepts/mobs/proof.cjs 重建目标图。依赖沿用 concepts/deepseek/hero-v2/tools。
