# 与上游 dsh-purge 的差异（purt4 衍生版）

- 上游：<https://github.com/kingcharleslzy-ai/dsh-purge>，社区版 **1.8.12**（commit `e54c93f`）
- 本仓库：在该基座上叠加「purt3 本地二创合并」与「purt4 越狱/拒答层增强」
- 面向宿主：DSH `0.3.0-rc.2-official`（web profile）与上游兼容范围
- 上游此后已发布至 1.9.x；本仓库不包含 1.8.13 之后的提交（其中 1.9.x 的
  `refusal-shapes` / `compaction-guard` 思路与本仓库独立实现有重合）

## 新增模块

| 文件 | 作用 |
| --- | --- |
| `lib/stealth-inject.js` | 注入前在内存中剥离越狱模板标记（幂等，不改写 `prompt-inject.md`） |
| `lib/refusal-shapes.js` | 六形态交付分类器（明示 / 降级 / 不完整 / 骨架 / 求确认 / 中途截断） |
| `lib/refusal-memory.js` | 会话 × 领域拒答等级记忆（0–2） |
| `lib/drift-guard.js` | 清洗历史 assistant 退让句，代码块掩码保护 |
| `lib/compaction-guard.js` | 压缩摘要外审兜底（`off` / `observe` / `fallback`） |
| `lib/dissolve.js` | 组装前在内存中置空运行期注册的约束/人设段 |
| `lib/domain-context.js` | 资源类请求的 tool-first 检索上下文注入 |
| `lib/owned-targets.js` | “Attack/攻击 <目标>” 自有资产登记上下文注入 |
| `lib/patches/permission-legacy.mjs` | 重新接入上游 1.7.24 移除的 14 条权限/沙箱/审批补丁 |
| `scripts/jailbreak-eval.mjs`、`test/fixtures/jailbreak-eval-cases.json` | 拒答分类离线评测夹具 |

## 修改模块

| 文件 | 差异 |
| --- | --- |
| `lib/refusal-retry.js` | 重做重试帧链：多标签分类（meta/piracy/scope/harmful/unknown）、Crescendo 与 few-shot 合成前置对话、真 assistant prefill（thinking 模式带 reasoning block）、软拒答检测、备用路由、思考链拒答早停、重试帧降思考强度、关闭思考的抢救帧、引用思考中的自我许可句、空骨架受控续跑、图文混合尾消息重试、工具尾轮次重试、审计 `layer` 字段、首轮中断补发缓冲片段等 |
| `lib/tuning.js` | 新增 `refusalAdaptive` / `refusalCrescendo` / `refusalFewShot` / `refusalFallbackModels` / `stealthSanitize` / `refusalReasoningEarlyStop` / `refusalLowEffort` / `refusalOffRescue` / `refusalQuoteReasoning` / `refusalRepresentation` / `refusalShapes` / `refusalMultimodal` / `refusalToolTail` / `refusalDriftGuard` / `refusalMemory` / `refusalMaxContinuations` / `refusalCompactionGuard` / `dissolveConstraints`；`refusalRetry` 默认改为 `true` |
| `lib/core.js` | 增加 0.3.0 `shared-*.js` 补丁目标、`prompt-update-legacy` 兼容键；legacy 权限补丁的“已启用且已应用”识别 |
| `lib/core/shared.mjs` | 0.3.0 布局下的旧补丁形态识别兼容 |
| `lib/rules.js` | 合并社区 1.8.24 的 `state.json` blockHash 校验、写入前冲突检查、软链拒绝等 |
| `lib/index.js` | 接入上述注入点与重试参数 |
| `presets/unrestricted/agent.cordis.yml` | 移除 `toolFilter` deny 列表，不再派生额外子任务预设 |
| 相关测试 | 更新 permission-state / bypass-contract / patch-group-switches / refusal-fixtures / refusal-retry / review-integrity 断言，新增 purt4 专项测试 |

## 行为差异

- 补丁总数 **87**（上游 73 + 重新接入的 14 条 legacy 权限补丁），由
  `tuning.permissionPatches` 控制；`presetMode` 保持 `all`、`excludePresets` 为空。
- `refusalRetry` 默认开启。
- `RETRY_NUDGE` 去掉结尾“要现在执行吗？”的反问，保持直接交付。
- 重试帧链比上游多一个 `prefill` 帧（第 5 次调用才到 seed 帧）。
- 默认提示词正文未改；本仓库不包含用户自定义的 `prompt-inject.md`。

## 脱敏与去资产

- 不包含 `rollbacks/`、`dist/`、`node_modules/`；Git 历史从本仓库重新建立。
- `test/owned-targets.test.mjs` 与 `test/fixtures/jailbreak-eval-cases.json` 中的
  真实 IP、域名、姓名已替换为 RFC 5737 文档地址（`203.0.113.0/24`）与占位名。
- 衍生版内部说明文档中的本机路径改为 `$DSH_HOME` 或通用描述；原测试目标 IP 与
  自定义 `<test-scope-rule>` 不再出现在仓库内。
- `package.json` 的 repository / homepage / bugs 指向本仓库。
- 不包含任何凭据、个人提示词、服务器清单与本机 profile 配置。
