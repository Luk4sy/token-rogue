# 第 3 批八波联调

接口以 [契约 v5](../contract/engine-contract.md) 和 `game/src/contract/types.ts` 为准。先接齐穷举表再联调。第 2 批五波分支及已有预览独立保留。

| 岗位 | 接入项 |
| --- | --- |
| 玩法 | data/index.ts 增加 GptBossDef、八波表及 W6 每只 2400。engine/state.ts 初始化两张统计表与 obstacles。实现阶段、胶囊墙、防卡死、伤害归属、清场、七次商店及结算。验证真引擎、模拟和边界。 |
| 动作 | stage.ts 增补 gpt_boss 分支。mobs、mobFx 及测试使用 MobId，Boss 不走杂兵。读取 gptPhase、actionTicks、wallFormation、telegraphs、obstacles、sourceEnemy 和墙体事件。补齐测试夹具的统计键。 |
| 美术 | 已核对 4a738cf 的 concepts/bosses/gpt/README.md。运行资源位于 /assets/bosses/gpt/ 下 gpt 与 wall 两组 PNG/JSON。三态 warn / intact / damaged 裁片 640×112，锚点 320,56。左右各 56 像素保持 14 逻辑像素，中部 528 拉到 160，绕端点中点旋转。碎片取 glass / gold / page。仅供内部非商用试玩。 |
| UI | 使用 hud.lastWave、bosses[].gptPhase、obstacleCount、结果 gptKills / wallsDestroyed / shardBreakdown.gpt，区分击杀与存活通关。勿按第五波或敌人名推断终局。 |
| 音效 | SoundFX.ts 两处 BossId 冷却表增加 gpt_boss。按 gpt_phase_changed、gpt_wall_warned、obstacle_spawned / hit / broken / crossed 和敌人事件响应，同批墙合并反馈，只有 destroyed 用拆墙奖励音。自动化一律 Mock。 |
| 主程 | 假场景与开发线框、快照送达、参数、结算兼容。正式默认波数随真实内容表，单波、截短和假场景隔离存档。 |

从 dev.html 进入。联调先用 `?scene=gpt&view=debug&panel=1&seed=3` 和 `?scene=gpt-rage&view=debug&panel=1&seed=3`，检查预警、落墙、半血及穿墙。假引擎每波 15 秒，仅供接线。真引擎表接齐后使用 `?only=4`、`?only=6`、`?only=8` 和完整八波。旧表缺波时明确报错，不能把第五波当成第八波。
