# 界面图标交接

图集在 game/public/assets/icons/，icons.png 为透明 512×512 PNG，69,003 字节，icons.json 为 4,313 字节。每格裁切用 parts[key] 的 left、top、w、h，外留 4 像素。x、y 为原件左上角，pivot 和 joints.root 沿用两倍坐标，除以 2 后是格心 (60,60)。显示宽高为 d 时，背景整图宽度为 512d/120，定位为 (-left·d/120, -top·d/120)。保留文字与无障碍名称，装饰图标 aria-hidden。

## gameContent 对应表

ShopScreen 商品用 card.id，武器槽用 slot.weaponId。LevelUpScreen 用 mapping[opt.stat]。射线与攻速旧表情相同，不能通过表情字符串查找。水炮和炮台取自 orbit/ 同名 PNG。射线斜水光、回旋箭头、青菱形经验来自 trio.png。道具与升级共享同一属性的图，升级颜色继续由原卡片表达。

| 图集键，也是武器或道具 ID | 商店 | 升级 stat | 升级名 |
| --- | --- | --- | --- |
| whale_gun | 小鲸鱼水炮 | — | — |
| think_ray | 深度思考射线 | — | — |
| boom_whale | 回旋大肥鱼 | — | — |
| mini_turret | 迷你分身炮台 | — | — |
| token_hp | Token 扩容 | maxHp | 最大血量 |
| compute_dmg | 算力加压 | damagePct | 伤害 |
| infer_spd | 推理提速 | attackSpeedPct | 攻速 |
| crit_hit | 精准命中 | critChance | 暴击率 |
| light_shoes | 轻量化跑鞋 | moveSpeedPct | 移速 |
| big_magnet | 大号磁铁 | pickupRadius | 吸豆范围 |

## 其余位置与无编号图标

| 键 | 对应位置 |
| --- | --- |
| gold | ShopScreen 余额、刷新费用、购买按钮所有价格状态，BattleHud 余额，ResultScreen 累计金币 |
| xp | BattleHud 等级与经验，原为文字。生命可用 token_hp |
| sound_on / sound_off | TitleScreen、PauseModal、BattleHud，settings.muted 为真时选 sound_off |
| pause | BattleHud 暂停 |
| refresh | ShopScreen 刷新备用，当前文字旁用 gold 标价格 |

另有 app/dev/DevPanel 的升级、购买和出售调试按钮使用同一快照表情。app/fake/catalog 定义同名假数据。美术未修改这些文件或正式 UI。

## 核对

从仓库根目录使用 concepts/deepseek/hero-v2/tools 的依赖运行 node concepts/icons/pack.cjs 导出图集和 [18、24、40、64 像素两组对照](sizes.png)，各组从上至下由小到大。设置 HERO_DEV 为本地 Vite 根地址（带尾斜线），运行 node concepts/icons/proof.cjs，在 Chrome 开发场景核对编号并临时替换图标。预览脚本按可见名称匹配，正式 UI 请按上表编号读取。

[商店](shop.png) · [升级](levelup.png) · [战斗状态栏](battle.png)
