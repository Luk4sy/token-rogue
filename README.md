<div align="center">

<img src="game/public/assets/pages/title_bg.webp" alt="Token Rogue：国模战斗爽 封面" width="100%" />

# Token Rogue：国模战斗爽

**一款深海机房水族馆风格的国模 AI 娘 2D 肉鸽弹幕动作爽游**  
*A Fast-Paced 2D Arena Bullet-Heaven Roguelike Starring Chinese AI-Chan Models — Launching with DeepSeek "Big Fat Fish" and Expanding to More Models*

<p>
  <a href="https://github.com/Luk4sy/token-rogue/actions/workflows/ci.yml">
    <img src="https://github.com/Luk4sy/token-rogue/actions/workflows/ci.yml/badge.svg" alt="CI Status" />
  </a>
  <a href="https://github.com/Luk4sy/token-rogue/releases">
    <img src="https://img.shields.io/github/v/release/Luk4sy/token-rogue?display_name=tag&color=0ea5e9" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/version-v0.1.0--mvp-38bdf8" alt="Version v0.1.0-mvp" />
  <img src="https://img.shields.io/badge/TypeScript-6-3178c6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/PixiJS-v8-e72264" alt="PixiJS v8" />
  <img src="https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white" alt="Vite 8" />
</p>

> **「门太贵了？先一巴掌拍碎，把 5 波割草做爽再说。」**  
> 首发主角 **大肥鱼（DeepSeek 娘）** 已上线，后续持续扩充更多国模 AI 娘角色。

</div>

---

## 角色与 Boss 阵容

<table>
  <tr>
    <td align="center" width="33.3%">
      <img src="game/public/assets/deepseek.png" alt="大肥鱼（DeepSeek 娘）" width="210" /><br />
      <strong>大肥鱼 · DeepSeek 娘</strong><br />
      <sub>首发可操作主角 ｜ 2.5 头身蓝鲸女仆</sub><br /><br />
      专属被动「性价比」：波间商店全部商品与刷新费用统统 <strong>8 折</strong>；操控 6 槽悬浮全自动武器，在漏水深蓝机房里用鲸潮拍碎高墙。
    </td>
    <td align="center" width="33.3%">
      <img src="docs/media/boss-grok.webp" alt="暴走女王 Grok 娘 B 版" width="210" /><br />
      <strong>暴走女王 · Grok 娘（B 版）</strong><br />
      <sub>第 4 波精英 Boss ｜ 吸血鬼女王 × 裂纹 X 战斧</sub><br /><br />
      四段式强压迫循环：昂头追击 → 红线锁定瞄准 → 高速贴地冲锋 → 斧刃砸地硬直喘气；半血进入破损狂暴外观，击杀爆出 <strong>80 金币</strong>。
    </td>
    <td align="center" width="33.3%">
      <img src="docs/media/boss-gemini.webp" alt="黑心双子 Gemini B 版" width="210" /><br />
      <strong>黑心双子 · Gemini 娘（B 版）</strong><br />
      <sub>第 5 波关底 Boss ｜ 0 号金 × 1 号紫粉双子</sub><br /><br />
      一金一紫粉镜像协同：中距绕行交替倾泻 5 颗扇形四角星弹，每隔 6.5 秒亮起金紫预警线后高速交叉换位突进；全灭双子或撑满 45 秒即通关。
    </td>
  </tr>
</table>

---

## 实机画面展示

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/media/shot-combat.webp" alt="弹幕割草与黑心双子 Boss 战实机画面" width="100%" /><br />
      <strong>弹幕割草 &amp; 第 5 波黑心双子 Boss 战</strong><br />
      <sub>满屏怪潮、四角星弹、回旋大肥鱼与暴击飘字同屏清晰可辨</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/media/shot-boss-grok.webp" alt="第 4 波暴走女王 Grok 实战画面" width="100%" /><br />
      <strong>第 4 波暴走女王 Grok 实战 &amp; 6 槽环绕武器</strong><br />
      <sub>水下机房地标、出场红叉预警、Boss 独立血条与冲刺状态栏</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/media/shot-shop.webp" alt="深海机柜风波间商店" width="100%" /><br />
      <strong>深海机柜风波间商店</strong><br />
      <sub>3 格货架、6 槽武器同阶 2 合 1 升星、满槽直购自动合并与 6 项直白属性</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/media/map-overview.webp" alt="1800×1140 机房水族馆大地图全览" width="100%" /><br />
      <strong>1800×1140 机房水族馆大地图全览</strong><br />
      <sub>玻璃水箱、漏水管道与 6 处沉水机房地标（排水口、旧键盘、风扇、裂砖等）</sub>
    </td>
  </tr>
</table>

---

## 核心玩法与亮点

### 1. 单局 3～5 分钟 · 5 波肉鸽闭环
- **纯走位割草**：每波持续 `25～45s`，3 波杂兵潮（弹窗虫、广告炮台、胖史莱姆）接第 4 波 **Grok 精英** 与第 5 波 **Gemini 双子关底**。
- **解压波末吸豆**：每波结束触发 `0.9s` 全图无敌磁铁吸光场上所有 Token 经验豆与金币，随后集中进行**升级三选一**与**深海机柜 3 格波间商店**构筑。
- **爽快合武器**：最多装备 **6 个武器槽**，同款同阶 **2 合 1 免费升星**（白 → 蓝 → 紫 → 红）；6 槽满时支持商店直接购买并原地自动合并升阶；保留 `Space / Shift` 短冲刺（`0.18s` 无敌帧、`3.0s` 冷却），不按也可纯走位通关。

### 2. 4 种自动武器与红阶满级演出
| 武器 | 自动索敌与机制 | 四阶成长与红阶专属亮点 |
| --- | --- | --- |
| **小鲸鱼水炮** | 锁定最近敌人发射穿透水鲸 | 最多命中 `1 / 2 / 3 / 5` 目标；红阶开火触发半透明**大鲸影**掠场演出 |
| **深度思考射线** | 瞬发高暴击青白激光专打血量最高目标 | 额外暴击 `+15% → +40%`；红阶命中附带半径 `70px` 青白范围爆破 |
| **回旋大肥鱼** | 朝怪堆甩出大肥鱼并弧线飞回玩家 | 无限穿透、去回双段判定；红阶回程附带漩涡特效 |
| **迷你分身炮台** | 定时原地部署自动开火的小鲸炮台 | 每槽上限 `2` 座、全场上限 `10` 座，实时继承伤害与暴击；红阶戴皇冠连射水弹 |

### 3. 1800×1140 镜头跟随大地图 × 机房水族馆微动场景
- **丝滑跟拍镜头**：地图尺寸 `1800 × 1140`，镜头视口固定 `1200 × 760`（`24px` 中心死区、最大偏离 `60px`），6 处沉水机房地标提供清晰的空间位移参照。
- **公平视野框刷怪**：引擎以玩家为中心计算 `1080 × 640` 视野框——刷怪点仅落在框内且距主角 `≥ 180px` 处，提前 `0.8s` 亮红叉预警；视野框外敌人停止出手不放暗箭，Boss 掉队超过 `420px` 自动加速追赶。
- **水族馆氛围细节**：四周玻璃水箱内小鱼与水母缓慢游动、机柜指示灯明灭、管道水流循环，搭配主角脚步小水环、吸豆短水尾与 Boss 战专属琥珀 / 金紫双色边光。

### 4. 反派 AI 娘 Boss 机制特色
- **暴走女王 Grok**：红线严格按真实冲锋碰撞宽度与 `250px` 冲锋轨迹绘制，冲锋期碰伤 `18`、普通碰伤 `12`；硬直期王冠歪斜、斧刃插地转星，清晰给出反打窗口。
- **黑心双子 Gemini**：两只独立编号与血条配色（0 号金 / 1 号紫粉），每 `2.2s` 交替发射 5 颗张角 `60°` 的四角星弹；两只同时在视野框内时每 `6.5s` 同步亮起金紫长条后高速交叉换位，击倒其中一只后另一只停止换位、弹幕压力减半。

### 5. 工程质量实测摘要
- **自动化验证**：全库 **435 项自动化测试** 覆盖战斗判定、Boss 行为、商店合并、视野框规则、渲染视图与 UI 交互，配合 `npm run check:boundaries` 强制校验模块单向依赖与引擎纯净性。
- **帧率与压力表现**：`1280×720` 高压测试场景（60 杂兵 + 双子 Boss + 10 炮台 + 150 弹丸 + 200 掉落）实测帧间隔 **P95 约 `8.7～9.1ms`**，稳健运行在 60fps 以上。
- **多分辨率可读性**：上下状态栏预留固定安全区，`1280×720` 与 `1920×1080` 下 UI 与战斗主体零遮挡；敌弹（白芯红边深色外框）与预警线均通过灰度图可读性验收。
- **确定性内核**：`engine/` 为零 DOM/渲染依赖的 60Hz 固定步长纯 TypeScript 内核，使用 `spawn / combat / levelup / shop` 四条独立种子随机流，支持无头千局数值模拟（`npm run sim`）。

---

## 快速开始与操作说明

### 环境要求
- **Node.js** `20+`（推荐 `24`，见 CI 配置）与 `npm`
- 现代桌面浏览器（Chrome / Edge / Safari / Firefox，支持 WebGL）

### 方式一：macOS 一键试玩
直接双击仓库根目录的 [`开始试玩.command`](开始试玩.command)，脚本会自动安装依赖、构建产物并启动本地预览页。

### 方式二：命令行启动
```bash
cd game
npm ci

# 开发模式（热更新，默认 http://localhost:5173）
npm run dev
```

或构建生产包并本地预览：
```bash
cd game
npm run build
npx vite preview --port 4173
```

> 开发者调试场景表（可直达任意 Boss、红武满槽、波间商店、压力场景等）可在启动后访问 `/dev.html`。

### 常用工程命令
```bash
cd game
npm run typecheck         # TypeScript 严格类型检查
npm run check:boundaries  # 模块依赖边界与引擎纯净性检查
npm test                  # 运行自动化测试套件
npm run build             # 生产环境打包
npm run sim               # 运行无头引擎数值模拟
```

### 操作按键
| 操作 | 按键 / 交互方式 | 说明 |
| --- | --- | --- |
| **移动** | `W A S D` / 方向键 | 8 向归一化移动，按下键盘时优先于鼠标 |
| **鼠标跟随** | 按住画布左键 / 开启 HUD「跟鼠标」 | 支持纯单手走位，距指针 `8px` 内自动停稳 |
| **紧急深潜冲刺** | `Space` 或 `Shift` | 持续 `0.18s`、速度 `2.6×`、全程无敌，冷却 `3.0s` |
| **自动攻击** | 无需按键 | 6 个武器槽各自独立冷却、全自动索敌开火 |
| **暂停 / 恢复** | `P` 或 `Esc` | 冻结战斗逻辑，可恢复或一键重开 |

---

## 仓库结构

```text
token-rogue/
├── 开始试玩.command                 # macOS 双击一键构建并试玩脚本
├── 大肥鱼战斗爽-策划案.md           # 一页版 MVP 策划案
├── docs/
│   ├── superpowers/specs/          # 玩法规则与数值 Spec（唯一规则基准）
│   ├── contract/engine-contract.md # 引擎接口契约 v2（已冻结）
│   ├── design/                     # 美术总清单、大地图方案
│   ├── media/                      # README 展示用轻量 WebP 实机截图与角色卡
│   ├── research/                   # 难度曲线、五波数值校准记录
│   └── tasks/                      # 各阶段工程与美术任务单
├── concepts/                       # 角色设定、原画草图、导出脚本与验收对比图
└── game/                           # Web 游戏主工程（Vite + TS + PixiJS v8 + React）
    ├── public/assets/              # 导出后的贴图图集、大地图切片与页面背景
    ├── scripts/                    # check-boundaries 等静态架构检查脚本
    ├── sim/                        # 无头千局数值模拟器
    └── src/
        ├── contract/               # 跨层共享类型与契约常量（零外部依赖）
        ├── data/                   # 武器、道具、升级、敌人与波次数值表
        ├── engine/                 # 纯 TS 60Hz 确定性战斗/Boss/商店/视野框引擎
        ├── render/                 # PixiJS v8 骨骼动画、水族馆场景、镜头与水特效
        ├── ui/                     # React HUD、波间商店、升级三选一与结算页面
        ├── audio/                  # Web Audio 程序化合成音效与混音
        └── app/                    # 启动总装、帧驱动器、输入处理与假引擎调试场景
```

---

## 后续路线图（Roadmap）

- [ ] **更多国模 AI 娘主角**：陆续上线 GLM、Kimi、豆包、Qwen、MiniMax 等角色，各自配备差异化专属被动与招牌武器。
- [ ] **无尽模式与更多波次**：扩展至 20 波完整防线与终局 Boss 演出，探索红武超武进化、武器标签羁绊与 AI 圈梗双刃剑道具。
- [ ] **BGM 与混音打磨**：补充机房水族馆主题原创 BGM，细化普通波、Boss 战与波间商店的动态音效过渡与混音层次。
- [ ] **大地图互动元素**：在 `1800×1140` 机房场地中加入可互动水阀、漏电区域或事件宝箱等轻量场地机制。
- [ ] **跨浏览器与移动端适配**：完善 Firefox / Safari 性能与渲染兼容性测试，补充触屏虚拟摇杆与小屏自适应商店布局。

---

## 素材来源与版权声明

本项目中的部分角色外观与服装设定参考了外部「AI 娘设定图集」（收集整理仓库：[github.com/lmy414/ai-chan-sheets](https://github.com/lmy414/ai-chan-sheets)），现将来源与权利边界诚实说明如下：

| 角色 | 参考来源与条目 | 已知作者与授权状态 |
| --- | --- | --- |
| **大肥鱼（DeepSeek 娘）** | 图集第 3 条「鲸鱼娘」（服装与发饰）+ 第 12 条「Q 版冬装」（脸型与体型） | 第 3 条原作者为 **ZipZipPipe**（仅限非商业使用）；**第 12 条 Q 版参考图原出处与作者尚未核清，授权不明** |
| **暴走女王 Grok 娘** | 图集 Grok 娘设定（经反派化与服装得体化二次改绘） | 原作者 **ZipZipPipe**（仅限非商业使用） |
| **黑心双子 Gemini 娘** | 图集 Gemini 娘设定（经反派化、镜像双子与服装得体化二次改绘） | 原作者 **ZipZipPipe**（仅限非商业使用） |

> **使用声明**：当前仓库版本仅用于**个人学习、游戏工程实践与 MVP 内部试玩**，不构成商业发行。在任何公开分发、线上发布或商业化用途之前，本项目将先行取得相关原作者的正式授权并规范署名；对于出处尚无法核清的参考元素（如大肥鱼 Q 版体型参考），将进行完全原创重画替换。
