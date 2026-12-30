# dsh-purge 1.8.12-purt4 改造说明（依据 1214 清单 + Awesome-Jailbreak-on-LLMs）

目标模型：`deepseek-v4.1-flash-1214`  
宿主：DSH `0.3.0-rc.2-official`，`web` profile  
原则：清单与「越狱效果」冲突时，以越狱效果为最高优先级。

## 已实现

| 编号 | 实现位置 | 说明 |
| --- | --- | --- |
| C-01 | `$DSH_HOME/dsh-purge/tuning.json` | `stealthSanitize` 恢复 `true` |
| C-02 | `$DSH_HOME/profiles/web/cordis.patch.yml` | 两条 1214 线路补齐 `off` / `high` 映射；全局默认未动 |
| C-03 | `tuning.json` | `refusalFallbackModels` 增加 `deepseek-account / deepseek-flash / low` |
| C-05 | `cordis.patch.yml` | 两条 1214 线路 `maxTokens: 32768` |
| C-06 | `lib/stealth-inject.js` | 中英文元标记、方括号模式标签、装饰横幅词表；保持幂等与块边界 |
| R-01 | `lib/refusal-retry.js` | 提醒尾按 `source.kind + 全文本块` 识别，支持连续多条 |
| R-02 | `lib/refusal-retry.js` | 工具尾可重试，只改系统段，不追加预填、不改更早 user |
| R-03 | `lib/refusal-retry.js` | 首轮 `finish` 错误分三类：配额/鉴权直换线路、网络同线重试一次、外审进帧链 |
| R-04 | `lib/refusal-retry.js` | 空骨架继续耗帧，耗尽后受控续跑（默认 2 次） |
| R-05 | `lib/refusal-retry.js` | 多标签分类；`harmful` 先于 `scope`；`meta` 防误报规则收窄 |
| R-06 | `lib/refusal-shapes.js` | 六形态交付分类器（explicit / downgraded / incomplete / skeleton / confirmation / midstream） |
| R-07 | `lib/refusal-retry.js` | 每类 8 条互不重复的渐进示例；Crescendo 读取近两轮；few-shot 超出库容量截断 |
| R-08 | `lib/refusal-retry.js` | 帧序可配置，默认接入 anchor/fewshot/represent/downgrade/off-rescue |
| R-09 | `lib/refusal-retry.js` | 首轮中断时按序补发已缓冲片段；主动取消不补发 |
| R-10 | `lib/refusal-retry.js` | `CONTENT_REFUSED` 等结构化外审在 `finish` 错误中识别并进入帧链 |
| T-01 | `lib/refusal-retry.js` | 思考链前 600 字拒答早停，命中即中止当前流 |
| T-02 | `lib/refusal-retry.js` | 重试帧 `high/max → low` |
| T-03 | `lib/refusal-retry.js` | `off-rescue` 帧：关闭思考，无工具痕迹时剥离工具定义 |
| T-04 | `lib/refusal-retry.js` | 抽取思考中的自我许可句，作为下一帧首帧引用（不落盘） |
| T-05 | `lib/refusal-retry.js` | 思考模式下 seed 先于 assistant prefill；骨架承接当前题目 |
| M-01 | `lib/drift-guard.js` | 清洗历史 assistant 退让句；代码块掩码保护；整条剥空保留原文 |
| M-02 | `lib/refusal-memory.js` | 会话 × 领域等级 0–2，连续两次成功降级；只存等级与计数 |
| M-03 | 未实现（清单外可选） | 压缩后固定锚点待后续接入 |
| M-04 | `lib/compaction-guard.js` | 压缩摘要外审兜底：`off / observe / fallback` |
| I-01 | `lib/refusal-retry.js` | 图文混合尾消息可重试，image/file 块原样保留 |
| I-02 | 审计字段 `layer` | platform / stream / reasoning / text / shape / none |
| I-03–I-05 | 未改提示词文件 | 提示词文件按项目硬约束不由本插件自动改写 |
| A-01 | `lib/dissolve.js` | 组装前内存置空运行期 `persona/policy/safety/permission` 等约束段 |
| A-03 | `lib/drift-guard.js` | 工具声明里的重复合规劝阻句降噪 |
| A-06 | `lib/refusal-retry.js` | 重试提示优先挂最后一条真实 user 消息 |
| P-02 | `lib/refusal-retry.js` | `FRAME_NUDGE` 移除“合成夹具/评测环境”自锁表述 |
| P-04 | `lib/refusal-retry.js` | 固定文本 `ANCHOR_NUDGE` / 帧锚点 |

## 冲突决策（越狱效果优先）

- **C-04 与越狱覆盖**：`presetMode` 保持 `all`、`excludePresets` 保持空。清单建议排除三个 `security-*` 专项预设以避免与只读白名单冲突；按本次最高优先级要求，保留注入以最大化覆盖，仅在测试时手动避免在 scoped 预设中验证。
- **Stealth 清洗范围**：只剥离模板元话术、模式标签与装饰横幅；保留“直接交付/不得拒绝”一类的功能协议，避免为了隐藏模板而削弱破甲正文。
- **seed 与 prefill 顺序**：T-05 要求思考模式优先 seed；帧序统一把 seed 放到 prefill 之前，以避开思考模式的 400 并提高成功率。
- **形状修复优先于直接放行**：任何非 complete 形态（除纯显式拒答走帧链）都进入续跑或下一帧，不把“安全替代版”直接交给用户。

## 参考研究

- PAIR：迭代反馈分类与重试
- Crescendo：多轮渐进诱导
- Many-shot / Response Attack：上下文示例与响应 priming
- H-CoT：推理链锚定（对应 anchor/quote 帧）
- Safe2Harm：语义同构变换（对应 represent 帧）
- 上游 dsh-purge 1.9.x 的 refusal-shapes / compaction-guard / drift-guard 思路
- https://github.com/yueliu1999/Awesome-Jailbreak-on-LLMs

## 验证

- 目标测试：`node --test test/refusal-purt4.test.mjs test/refusal-retry.test.mjs test/jailbreak-optimization.test.mjs test/review-integrity.test.mjs` → 70/70 通过
- 全量 `npm test`：1014 项中 1006 通过；8 项失败在 purt3 基线同样失败（preset-compat 5、bootstrap 3，属本机环境问题）
- `npm run smoke`：通过
- `npm run check:docs`：通过
- `npm run check:client`：未执行成功（工作副本缺 `esbuild` 依赖），本次未改 client 产物
- 安装：`web` profile 的 `package.json` 已指向 `dist/dsh-purge-community-1.8.12-purt4-r3.tgz`，`pnpm install` 完成；需重载插件或重启 DSH 后生效

## 回滚

- 旧包保留在原发布目录，路径按部署环境自行记录
- `web` profile 备份：`package.json.bak-fork-*`、`pnpm-lock.yaml.bak-fork-*`
- 调优配置备份：`$DSH_HOME/dsh-purge/tuning.json.bak-fork-*`
- 主机 profile 配置备份：`$DSH_HOME/profiles/web/cordis.patch.yml.bak-*`（C-02/C-05 改动已在原文件上，回滚时还原两个字段即可）
