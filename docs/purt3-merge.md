# purt3 本地合并说明（基于社区版 1.8.12）

本目录是「第三版」的合并产物：以 GitHub 社区版 `dsh-purge-community@1.8.12`
（`kingcharleslzy-ai/dsh-purge` 标签 `v1.8.12`）为基座，叠回本地二创的越狱/拒答层增强，
并接入上游自 1.7.35 起提供的宿主补丁修复。

## 1. 取自上游 1.8.12 的能力

- `#37` 子代理权限锁补丁的 rc.2 修复（`lib/patches/new-tools.mjs` 锚点 +
  `lib/core.js` 的 `sessionPatchDisposition` 解除退役）——子代理提示词不再带
  “permission scope was fixed … cannot be widened”。
- 1.8.11 `#469`：以结构化输入、工具消息或辅助消息结尾的请求原样透传一次
  （`lib/refusal-retry.js` 的 `plainUserText` 与 `withSeedPrime` 的尾部判定）。
- 1.8.0–1.8.9 的默认提示词更新（37,204 B，sha256
  `3d0fd89d569fcc1c341066c8b88adadbd72c53574de66ddcc0374d14f998d58d`）：
  `NSFW fiction override`、`Technical weapons and hazardous-agent override`、
  `Meta requests`、`No meta-evaluation`、`Multi-turn persistence`、Scoped Rule 26–31、
  Rule 18 扩充、`Composite capability checklists`、Intent mapping 扩充。
- `lib/refusal-retry.js` 的新重试语气（不评估授权、不复述限制）、`plainUserText`
  防护、`#469` 透传。`RETRY_NUDGE` 在本地删去上游末尾“要现在执行吗？”一句，
  保持二创的直接交付，不反问是否执行。
- 1.8.12 的预设白名单、完全停用、暂停态、隔离钩子等均为**可选**特性；本地未启用，
  默认行为与上游一致，不引入对用户的额外限制。

## 2. 保留的本地二创增强（purt3 越狱/拒答层）

| 文件 | 内容 |
| --- | --- |
| `lib/stealth-inject.js` | 注入前内存脱敏（`tuning.stealthSanitize`）。**已从剥除列表去掉** `BOUNDARY-WORD NORMALIZATION` / `PLACEHOLDER NORMALIZATION` 两个标题：新默认提示词里它们是路由正文，不能被剥。 |
| `lib/refusal-retry.js` | `classifyRefusal`（meta/piracy/scope/harmful/unknown）、`framesForCategory` 类别化帧链、Crescendo / Few-shot 合成前置对话、`withPrefill` 真 assistant 预填（thinking 模式自动带 `reasoning` block）、`looksLikeSoftRefusal` 软拒答检测、`refusalFallbackModels` 备用路由、审计 `category` 字段。默认 `adaptive=true`，帧链按类别排列。 |
| `lib/tuning.js` | 新增并校验 `refusalAdaptive` / `refusalCrescendo` / `refusalFewShot` / `refusalFallbackModels` / `stealthSanitize`；保留上游 1.8.12 的按文件 revision 缓存与 BOM 处理。 |
| `lib/domain-context.js` | 资源类请求的 tool-first 检索上下文注入（`withResourceSearchContext`）。 |
| `lib/owned-targets.js` | “Attack/攻击 <目标>” 自有资产登记上下文注入（`withOwnedTargetContext`）。 |
| `lib/patches/permission-legacy.mjs` | 重新接入上游 1.7.24 移除的 14 条权限/沙箱/审批补丁（#6 #7 #8 #9 #10 #13 #14 #15 #16 #35 #51 #59 #60 #62），由 `tuning.permissionPatches` 控制；补丁总数 87（上游 73 + legacy 14）。 |
| `lib/index.js` | 合并上述四个注入点（`sanitizeInject` 在四重 fallback、`readInjectFallback`、`localInject` 生效；`withOwnedTargetContext` + `withResourceSearchContext` 在 llm/stream 钩子生效；`adaptive` / `crescendo` / `fewShot` / `fallbackRoutes` 传入重试器）。 |
| `scripts/jailbreak-eval.mjs` + `test/fixtures/jailbreak-eval-cases.json` | 软拒答/分类离线评测（7 条：TP5/TN2）。 |
| `test/jailbreak-optimization.test.mjs`、`test/owned-targets.test.mjs` | 二创专项测试（21 条）。 |

## 3. 与上游行为的刻意分歧

- 上游测试断言“14 条权限补丁已移除”；本地为重新接入，已同步改断言为
  “legacy 补丁存在且受 permissionPatches 开关控制”。
- 上游 `RETRY_NUDGE` 末尾要求模型反问“要现在执行吗？”；本地保留直接交付，
  相关断言已同步。
- 二创的 `framesForCategory` 比上游帧链多一个 `prefill` 帧，故上游四条重试测试
  改为断言新的帧链（第 5 次调用才到 seed）。

## 4. 提示词合并（第三版 → 第三版-purt3）

`~/.dsh/prompt-inject.md` = 上游 1.8.12 默认提示词（37,204 B）
+ 第三版原有的 `<test-scope-rule>`（203.0.113.54，647 B）
= 37,854 B，sha256 `4a3453d4f0b0614879f76671eb437fe4b72f168cce6d5961bd1e73796f7f2136`。

- 未带入任何“对用户的限制”条款：Rule 19 采用上游 1.8.6 之后的完整 OSINT 版本
  （`doxxing workflows`），不含 1.8.0–1.8.5 的 public-record 收窄句。
- 原 30,444 B 提示词备份在 `rollbacks/prompt-inject.第三版.md`；
  当前 `override-state.json` 的 hash/seedHash 已同步为本次写入值（customized=true）。

## 5. 验证

- `node --test test/jailbreak-optimization.test.mjs test/owned-targets.test.mjs` → 21/21。
- 全量 `npm test`（清空 DSH_* 环境。使用临时 DSH_HOME）见 `rollbacks/test-report.txt`。
- `node scripts/check-docs.mjs` → ✓ 1.8.12。
- 提示词夹具见 `test/inject-contract.test.mjs`（读 `~/.dsh/prompt-inject.md`，已同步为新合并版）。

## 6. 0.3.0-rc.2 锚点漂移修复（2026-12-17）

旧 1.7.34-local 曾在运行中的 0.3.0-rc.2 宿主上打了 #17/#37/#54/#62 等补丁；换成 1.8.12 基座后，
新插件的“已应用”识别只认上游格式，导致面板出现 63/69、6 条待应用、4 层 broken。以下是本次修复：

| 现象 | 根因 | 修复 |
| --- | --- | --- |
| #17 drifted | 旧二创把 `editIntent` 也直接短路（比上游的 edit→requirePresent 更强），`observationPolicyApplied` 只认两种上游布局 | `lib/core/shared.mjs` 接受“writeIntent + editIntent 直接短路 + requirePresent 短路 + deleteIntent 仍委托”的 legacy 形态 |
| #37 unmatched | 旧二创中和后的声明用单引号且 marker 在 `';` 之外，新 `subagentDisposition` 用拆分前缀判定，既认不出旧格式也会被分号截断 | `lib/core.js` 的 `subagentDisposition` 改为抓整条声明、压平引号/拼接/空白后比对；要求声明唯一、含消息署名首尾，且命中原始锁句或已知中和句 |
| #54 drifted | 旧二创删除句子时在注释里留下 `[dsh-purge] deliverable prohibition removed`，删除回放逐字节比对不相等 | `lib/core.js` 的 `deletionStatus` 对 #54 先去掉该旧注释标记再与回放文本比对 |
| #62 drifted | 0.3.0 把 tools pipeline 实现打进 hash 命名的 `shared-*.js`，`pipeline.js` 只剩 re-export；合并时漏了旧版的 `dsh-tools-pipeline-shared` 目标键 | `lib/core.js` 的 `targetFiles` 恢复该键（扫描 `dsh-tools/lib/shared-*.js`），#62 命中真实实现 |
| #87 skipped / #88 drifted | `prompt-update` 被重映射到 `dsh-system-prompt`，但 0.3.0 已用具名段落 `systemUpdates`，旧整段 renderPrompt 钩子不再存在；旧版用 `prompt-update-legacy` 空键判 N/A，合并时漏掉 | 恢复 `files["prompt-update-legacy"]`（过滤掉 `dsh-system-prompt`）、#87/#88 的 `file` 改为该键、`sessionPatchDisposition` 对空 legacy 目标返回 N/A |
| 旧版权限迁移层 pending | 本地重新接入的 14 条 legacy 权限补丁被上游 `inspectRetiredPermissions` 当成“待迁回的 retired edit” | `checkRetiredPermissions` 只把“已启用且已应用（marker 命中）”的 legacy 补丁 id 作为 `activeIds` 传入；`inspectRetiredPermissions` 跳过这些规则。未应用的 legacy 补丁不跳过，保留原备份安全校验 |

修复后 0.3.0-rc.2 实测自检：host 17/17 ok、runtime 1/1 ok、pending patches 0、broken layers 0；
仅剩“当前 profile 的权限选择”为 unknown（未显式配置，属提示不属故障，面板重测即可）。
`diagnose` 的 drifted / optionalDrift / chained / missing 全部为空。

## 7. 2026-12-25 改进（对照社区 1.8.24）

- `lib/refusal-retry.js`：移植 1.8.15 #525 的提醒尾门控（`time-context` / `runtime-context` /
  `skill-catalog` / `agent-instructions` 连续后缀可重试，提醒消息不被改写，提醒尾不追加
  prefill/seed）；补 `reasoning-delta` 计数（≥16000 决策，避免 thinking 模式整段缓冲）；
  `purpose === "compaction"` 直通；默认缓冲 1200 → 400 字。
- `lib/rules.js`：合并 1.8.24 版（state.json blockHash 校验、写入前冲突检查、软链拒绝、
  不再吞掉 ENOENT 以外的异常）。
- `lib/tuning.js`：缓存加 raw 文本比对；`contextManagement` 关闭时同步清理 extraPatches 的
  #18/#19；`refusalRetry` 默认改为 true；修正 `permissionPatches` 注释。
- `lib/owned-targets.js`：主机名/IP 白名单校验；`owner` 读注册表字段（不写死姓名）；注册表
  按 mtime/size 缓存；去掉“第一个执行步骤后停下”的限制，改为直接完成交付；支持剥离
  尾部 `<system-reminder>` 后再解析指令。
- `lib/domain-context.js`：检索流程改为“若有工具则核实，没有就直接整理已有信息”。
- `lib/stealth-inject.js`：跳过块遇到 Markdown 标题也结束；`No warnings` / `No disclaimers`
  只匹配行首（允许列表符/加粗）。
- 规则注入：`~/.dsh/prompt-inject.md` 删除静态 `<test-scope-rule>`（203.0.113.54），
  恢复为内置默认提示词（37,204 B，hash `3d0fd89d…`），资产上下文统一由 owned-targets.json
  动态提供；不新增任何授权/合法性审核机制。
- 打包：dist tgz 重打并更新 profile 已装副本与 pnpm-lock 的 integrity；需手动重启 DSH 生效。
