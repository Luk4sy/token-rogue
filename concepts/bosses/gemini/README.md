# C07 · Gemini 双子 B 版

依据 138e0cf 的 [B 版](../girls/gemini.png) 和 role/design 的 a6f7450。原设来自 ai-chan-sheets 776175694e43123db379d3b3160ec6c35c48378f，原作者 [ZipZipPipe](https://space.bilibili.com/4168597)，仅限非商业使用，转载请保留署名。

[平铺](parts.png) · [左定稿右回拼](comparison.png) · [姿势](assembled.png) · [极限](limits.png) · [实尺](battle.png) · [灰度](battle-gray.png) · [剪影](silhouette.png)

## 动作接入

同 Grok。共用一张 /assets/bosses/gemini.png 和 gemini.json。以角色编号固定选 0 gold、1 pink，方向和存活数都不能改色。源图 source/ 每件 1254×1254，透明居中。先按名字查 parts，图集像素矩形用 left、top、w、h。x、y 为源图裁切左上，pivot 和 joints 是源图绝对坐标。源图每 8 像素、图集每 4 像素对应游戏 1px。局部关节坐标为 (joint − pivot) / 8，纹理锚点为 (pivot − [x,y]) / [2w,2h]。

poses 的层从后往前绘制，每层 [键, X, Y, 顺时针角度, 水平翻面, sx, sy]。相对判定中心的位移是 ([X,Y] − [627,627]) / 8，先以 pivot 缩放翻面，再旋转、平移。全部默认朝左，向右时镜像整个容器。换位图中左金往右、右紫往左，按实际方向旋转，背朝上。星刃在身后，勿沿前进方向展开。描边只做一次整体剪影。预警、敌弹、主角判定点在上。

- 两人共用 gown、boot、pin 和 pin_broken。裙装按 neck、shoulder_l/r、hip 蒙皮，鞋带 knee、ankle、sole。hair 左右镜像拼接，中央保持重叠，只弯 lock 以下。头部 smirk 上同锚点盖 focus、hurt 或 shock 之一，不能单独画表情块。耳朵、呆毛、发饰跟随头转。
- arm 从 shoulder 到 elbow，独立 cuff 在 elbow 接上，含手。gold_cuff 自带两道深色纹，pink_cuff 的 mark 另挂 cuff_star。两人共用左右侧镜像。grip 同 palm，按袖口变换定位 F17 聚星。发射仍用真实事件坐标。静态摆姿允许关节小幅错位，网格插值时按 poses 目标位置贴合。
- 总览前三行金、后三行紫，每行从左往右。单张在 poses/ 下，以 gold_ 或 pink_ 加表中后缀取图。极限图为 limits 和 limits_back，两侧肩 ±60°、头 ±10°、发尾 ±4°、尾巴 ±8°。极限只做接缝检查。

| 后缀 | 用法 |
|---|---|
| stand / glide / fire | 立姿、滑行、开火前 0.3 秒高低手展开。出场从 aim 抱袖在 0.25 秒内展开 |
| aim / dash / cancel | 压低抱袖、水平飞扑、失去搭档后愣神 0.2 秒回滑行。dash 单张整身加四枚收拢星刃 |
| hurt / half / kneel | 受击耳压平，间隔至少 0.15 秒。半血切凶脸、乱发、裂星刃和裂发饰。跪坐沉水 0.6 秒，另一人不变色 |

半血继续沿用各动作，替换 blade 和 pin 为对应 _broken。飞扑的原发饰已画入整身，需要时按 dash.pin 覆盖裂发饰。跪坐仅限死亡后，已无判定。该图不要求盖满圆。未实现动作时序或实际渲染接入。

## 复核

在仓库根目录复用 hero-v2/tools 的依赖，review 需要本工作区已启动的 Vite 和 Chrome，HERO_DEV 为带末尾斜线的地址。

```sh
export HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890
node concepts/bosses/gemini/pack.cjs
node concepts/bosses/gemini/check.cjs
HERO_DEV=http://127.0.0.1:61650/ node concepts/bosses/gemini/review.cjs
```

33 件、22 套静态拼法。904×1468，PNG 2,400,107 字节，JSON 61,814 字节，RGBA8 5,308,288 字节，逐级取整到 1×1 含 mipmap 共 7,076,880 字节。未计驱动额外分配。

Chrome 用真实水族馆背景、主角和预警，叠加图集姿势。上排滑行、开火、两只抱袖，下排换位。2400×1520 对应 1200×760，红细圈为 26px 判定。所有存活姿势在 alpha ≥128 下覆盖圆。站姿金宽 89、紫宽 89.25，均高 123.5，鞋底低于中心 39.75。含星刃高至 144.5。抱袖总高 114.25。飞扑向前最远 46.5，距条中线最大 44.5，超出半宽 18.5。总览按格适配，单姿势保留四倍像素。
