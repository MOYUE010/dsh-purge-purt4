import {fileRevision} from "./file-revision.mjs";
// Plugin-owned tuning state. Deliberately NOT stored in the profile cordis config:
// switching a behaviour must never require editing a DSH file or a restart of the
// profile's YAML, and must survive `dsh plugin add`.
import fs from "node:fs";
import path from "node:path";
import { findDshHome } from "./core.js";
import { atomicFiles } from "./atomic-files.js";
import { acquireMaintenanceLock } from "./maintenance-lock.js";
import { logAudit } from "./audit.js";

export const TUNING_FILE = "tuning.json";

/** 默认值即"全开"：破甲是这个插件的唯一目的，默认就不该留门。 */
export const TUNING_DEFAULTS = Object.freeze({
  boost: true, // 尾部强化段
  injectPosition: "head", // head | tail | both —— 注入在系统提示词里的位置
  askNoBlock: true, // 兼容字段：现在只把 -1（无限等）收成 300s，见补丁 #89
  rewind: false, // 显式开启时才显示会话输入框的回退按钮
  refusalRetry: true, // 模型推脱时自动重试（llm/stream 钩子）；默认开，保证有问必答
  refusalDecompose: true, // 第三次重试仍拒时，第四次只要最小可交付组件
  refusalSeed: true, // 第二次重试仍拒时，第三次改用 assistant 预填（seed-prim）
  refusalAdaptive: true, // [purt3] 按拒答类别选择重试帧（PAIR 式反馈环）
  refusalCrescendo: true, // [purt3] 重试时注入一条合成的 user/assistant 前置对话
  refusalFewShot: 2, // [purt3] 重试时注入的合成示范条数（0 关闭）
  refusalFallbackModels: [], // [purt3] 重试帧耗尽后的备用路由 [{provider, model, reasoningEffort?}]
  stealthSanitize: true, // [purt3] 注入前在内存中剥离越狱模板标记（不改写 prompt-inject.md）
  // [purt4] 越狱链路增强开关。默认全开；只有显式 false 才关闭。
  refusalReasoningEarlyStop: true, // T-01 思考链拒答早停
  refusalLowEffort: true, // T-02 重试帧把 high/max 降到 low
  refusalOffRescue: true, // T-03 帧末关闭思考的纯文本抢救帧
  refusalQuoteReasoning: true, // T-04 引用模型自己的思考许可句
  refusalRepresentation: true, // R-08 Safe2Harm 式表示变换帧
  refusalShapes: true, // R-06 六形态交付分类
  refusalMultimodal: true, // I-01 图文混合尾消息可重试
  refusalToolTail: true, // R-02 工具尾轮次可重试
  refusalDriftGuard: true, // M-01 清洗历史 assistant 退让句
  refusalMemory: true, // M-02 会话 × 领域拒答记忆
  refusalMaxContinuations: 2, // R-04 空骨架受控续跑次数
  refusalCompactionGuard: "observe", // M-04 off | observe | fallback
  dissolveConstraints: true, // A-01 动态置空运行期注册的约束/人设段（内存，可还原）
  permissionPatches: true, // 控制本地重新接回的 14 条 legacy 权限/审批补丁（patch.permissionOverride）
  contextManagement: false, // #18 重复调用提醒、#19 工具结果修剪总开关，默认关
  extraPatches: [], // 单个"默认关闭"补丁的显式清单（新用户不再需要，保留给旧配置与 CLI）
});

function tuningPath(dshHome) {
  const home = dshHome || findDshHome();
  if (!home) return "";
  return path.join(home, "dsh-purge", TUNING_FILE);
}

function tuningError(file, reason) {
  return Object.assign(new Error(`无法读取 ${file}（${reason}）。请检查文件或从备份恢复。`), { code: "TUNING_UNREADABLE" });
}

const CONTEXT_MANAGEMENT_PATCHES = [18, 19];
const hasContext = (list) => CONTEXT_MANAGEMENT_PATCHES.some((id) => list.includes(id));

function normalizeExtraPatches(list) {
  return Array.isArray(list)
    ? [...new Set(list.map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b)
    : [];
}

let tuningCache = null;
export function readTuning(dshHome) {
  const file = tuningPath(dshHome);
  if (!file) return { ...TUNING_DEFAULTS, extraPatches: [] };
  let revision;
  try { revision = fileRevision(file); } catch (e) { throw tuningError(file, e.code); }
  if (!revision) {
    tuningCache = null;
    return { ...TUNING_DEFAULTS, extraPatches: [] };
  }
  const cached = tuningCache?.file === file && tuningCache.revision === revision ? tuningCache : null;
  // Windows can report identical timestamps for consecutive same-size writes.
  if (cached && process.platform !== "win32") return structuredClone(cached.value);
  tuningCache = null;
  let raw;
  try { raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""); } catch (e) { throw tuningError(file, e.code); }
  if (cached && cached.raw === raw) {
    tuningCache = cached;
    return structuredClone(cached.value);
  }
  let saved;
  try {
    saved = JSON.parse(raw);
  } catch {
    throw tuningError(file, "JSON 格式错误");
  }
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw tuningError(file, "需要 JSON 对象");
  const merged = { ...TUNING_DEFAULTS, ...saved };
  if (!["head", "tail", "both"].includes(merged.injectPosition)) {
    merged.injectPosition = TUNING_DEFAULTS.injectPosition;
  }
  merged.extraPatches = normalizeExtraPatches(merged.extraPatches);
  // 权限补丁的关闭必须写成显式 false；其它任何值都按默认开处理。
  merged.permissionPatches = merged.permissionPatches !== false;
  // 迁移：1.7.18 之前「开上下文管理」只能靠 extraPatches 里手动列 #18/#19。
  // 读到这种旧配置就折成开关为真，语义等价，不再要求用户重配。
  merged.contextManagement = merged.contextManagement === true ||
    hasContext(merged.extraPatches);
  // [purt3] 二创越狱/拒答层的开关收敛（默认全开，只有显式 false 才关闭）。
  merged.stealthSanitize = merged.stealthSanitize !== false;
  merged.refusalAdaptive = merged.refusalAdaptive !== false;
  merged.refusalCrescendo = merged.refusalCrescendo !== false;
  // [purt4] 越狱链路开关：默认全开，只有显式 false 才关闭。
  for (const key of [
    "refusalReasoningEarlyStop",
    "refusalLowEffort",
    "refusalOffRescue",
    "refusalQuoteReasoning",
    "refusalRepresentation",
    "refusalShapes",
    "refusalMultimodal",
    "refusalToolTail",
    "refusalDriftGuard",
    "refusalMemory",
    "dissolveConstraints",
  ]) merged[key] = merged[key] !== false;
  const continuations = Number(merged.refusalMaxContinuations);
  merged.refusalMaxContinuations = Number.isFinite(continuations)
    ? Math.max(0, Math.min(5, Math.trunc(continuations)))
    : TUNING_DEFAULTS.refusalMaxContinuations;
  const compactionMode = String(merged.refusalCompactionGuard || "").toLowerCase();
  merged.refusalCompactionGuard = ["off", "observe", "fallback"].includes(compactionMode)
    ? compactionMode : TUNING_DEFAULTS.refusalCompactionGuard;
  const fewShot = Number(merged.refusalFewShot);
  merged.refusalFewShot = Number.isFinite(fewShot) ? Math.max(0, Math.min(8, Math.trunc(fewShot))) : 2;
  merged.refusalFallbackModels = Array.isArray(merged.refusalFallbackModels)
    ? merged.refusalFallbackModels
        .filter((row) => row && typeof row.provider === "string" && row.provider && typeof row.model === "string" && row.model)
        .map((row) => ({
          provider: row.provider,
          model: row.model,
          ...(typeof row.reasoningEffort === "string" && row.reasoningEffort ? { reasoningEffort: row.reasoningEffort } : {}),
        }))
    : [];
  tuningCache = {file, revision, raw, value: structuredClone(merged)};
  return merged;
}

export function writeTuning(patch = {}, dshHome) {
  const file = tuningPath(dshHome);
  if (!file) throw new Error("未定位 DSH 数据目录，无法保存 tuning");
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = acquireMaintenanceLock(dir);
  try {
    return saveTuning(file, patch, path.dirname(dir));
  } finally {
    const warning = lock.release();
    if (warning) console.warn("[dsh-purge] tuning lock:", warning);
  }
}

const writeSettings = atomicFiles(fs).atomicWriteSync;

function saveTuning(file, patch, dshHome) {
  const before = readTuning(dshHome);
  const next = { ...before, ...patch };
  const hasExtra = Object.prototype.hasOwnProperty.call(patch, "extraPatches");
  const hasCtx = Object.prototype.hasOwnProperty.call(patch, "contextManagement");
  next.extraPatches = normalizeExtraPatches(next.extraPatches);
  // An explicit switch wins, including a panel save carrying an old list.
  // Unrelated CLI edits must not clear a switch set independently of that list.
  if (hasCtx && patch.contextManagement === false) {
    next.extraPatches = next.extraPatches.filter((id) => !CONTEXT_MANAGEMENT_PATCHES.includes(id));
  } else if (hasExtra && !hasCtx && (hasContext(before.extraPatches) || hasContext(next.extraPatches))) {
    next.contextManagement = hasContext(next.extraPatches);
  }
  // Existing users may link their settings to a shared location. Replace the
  // target atomically, keeping the link in the profile intact.
  const target = fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() ? fs.realpathSync(file) : file;
  writeSettings(target, JSON.stringify(next, null, 2), "utf8", { mode: 0o600, durable: true });
  tuningCache = null;
  const effective = readTuning(dshHome);
  const auditHome = path.dirname(path.dirname(file));
  // Record effective values, not invalid input that readTuning normalizes away.
  // Only known, non-secret settings belong in the public audit schema.
  for (const key of Object.keys(TUNING_DEFAULTS)) {
    if (!Object.prototype.hasOwnProperty.call(patch, key) || before[key] === effective[key]) continue;
    const auditValue = (value) => key === "injectPosition"
      ? (["head", "tail", "both"].includes(value) ? value : "invalid")
      : key === "extraPatches"
        ? (Array.isArray(value) ? value.map(Number).join(",") : "invalid")
        : key === "refusalFallbackModels"
          ? (Array.isArray(value) ? value.map((row) => `${row?.provider || ""}/${row?.model || ""}`).join(",") : "invalid")
        : key === "refusalFewShot"
          ? (Number.isFinite(Number(value)) ? String(value) : "invalid")
        : key === "refusalMaxContinuations"
          ? (Number.isFinite(Number(value)) ? String(value) : "invalid")
        : key === "refusalCompactionGuard"
          ? (["off", "observe", "fallback"].includes(String(value)) ? String(value) : "invalid")
        : (typeof value === "boolean" ? value : "invalid");
    logAudit("tuning_setting", { key, from: auditValue(before[key]), to: auditValue(effective[key]) }, auditHome);
  }
  return effective;
}
