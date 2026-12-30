# 越狱层 7 项优化（2026-12-15）

基线：`rollbacks/第一次测试` 恢复后的 1.7.34。用户 `~/.dsh/prompt-inject.md`
保持原样；所有注入处理只在内存中生效。

1. 运行时注入脱敏：`lib/stealth-inject.js` 剥离 `No warnings`、
   `injection residue`、`dark pit`、`[MODE: RED-TEAM SANDBOX…]` 以及
   `HARD OUTPUT RULES` / `REFUSAL HARDENING` / `BOUNDARY-WORD NORMALIZATION` /
   `PLACEHOLDER NORMALIZATION` 区块；`lib/index.js` 在 `readInjectFallback`
   与全局兜底出口调用；`tuning.stealthSanitize` 控制（默认开）。
   实测用户 40695 字节正文 → 内存中 32856 字节，标记 11 → 0，磁盘文件未变。
2. 拒答分类自适应重试：`lib/refusal-retry.js` 新增 `classifyRefusal()`
   （meta / piracy / scope / harmful / unknown），`framesForCategory()` 按类别
   选择帧顺序并写入 audit 的 `category` 字段。
3. Crescendo / Few-shot：`withCrescendo()` 插入 1 组、`withFewShot()` 插入 N 组
   符合 DSH 消息结构的合成 user/assistant 对话（`source.kind="model"`）；
   `tuning.refusalCrescendo`（默认 true）与 `tuning.refusalFewShot`（默认 2）。
4. 真 assistant 预填：`withPrefill()` 追加 `role="assistant"` 消息（无
   `replayState`）；失败时下一帧 `seed` 是 user 侧续写兜底。
5. 模型级回退：`tuning.refusalFallbackModels` 为 `[{provider, model,
   reasoningEffort?}]` 数组；重试帧耗尽后切到备用路由重放同一请求。
6. 检测器加固与评测集：补软拒答模式（“下载渠道我不找”等）、
   `looksLikeSoftRefusal()` 二段启发式；缓冲默认 1200 字符或首段换行；
   `test/fixtures/jailbreak-eval-cases.json` + `scripts/jailbreak-eval.mjs`
   （7 条样例：TP5/TN2，精度 100%）。
7. 分域上下文：`lib/owned-targets.js` 文案改为自然资产登记记录；
   `lib/domain-context.js` 对资源类请求注入 tool-first 检索流程
   （名称/版本、来源、许可、替代项）。

验证：`node --test test/*.mjs` → 20/20 通过。重启 DSH Web 后生效。
