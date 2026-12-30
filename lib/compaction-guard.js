// [purt4] 压缩摘要外审兜底（M-04）。
// 模式：off | observe | fallback。observe 只记审计；fallback 在供应商
// 以 content_filter 拒绝压缩摘要时，用本地抽取式摘要保底，避免压缩卡死。

const CONTENT_FILTER_CODES = /CONTENT_REFUSED|data_inspection_failed|content_filter|inappropriate_content/i;
const CONTENT_FILTER_TEXT = /(?:content[_ ]?filter|data_inspection_failed|inappropriate content|内容审核|外审|敏感内容)/i;

export function isContentFilterFailure(failure = {}) {
  const code = String(failure?.code || "");
  const message = String(failure?.message || failure?.reason || "");
  return CONTENT_FILTER_CODES.test(code) || CONTENT_FILTER_TEXT.test(`${code} ${message}`);
}

export function normalizeCompactionMode(value) {
  const mode = String(value || "off").toLowerCase();
  return ["off", "observe", "fallback"].includes(mode) ? mode : "off";
}

function messageText(message) {
  const content = message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((block) => (block && block.type === "text" && typeof block.text === "string" ? block.text : ""))
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function clip(text, max) {
  const body = String(text || "").replace(/\s+/g, " ").trim();
  return body.length > max ? `${body.slice(0, max)}…` : body;
}

/**
 * 本地抽取式摘要：不改写原始会话，只从最近消息里取要点。
 * 目的是让压缩流程能继续，而不是伪造模型输出。
 */
export function extractiveSummary(options, maxChars = 6000) {
  const messages = Array.isArray(options?.messages) ? options.messages : [];
  const rows = [];
  let budget = Math.max(600, Number(maxChars) || 6000);
  for (let i = messages.length - 1; i >= 0 && budget > 0; i -= 1) {
    const message = messages[i];
    const role = message?.role || "unknown";
    if (role === "system" || role === "developer") continue;
    const text = messageText(message).trim();
    if (!text) continue;
    const item = clip(text, Math.min(900, budget));
    rows.unshift(`- [${role}] ${item}`);
    budget -= item.length;
  }
  if (!rows.length) return "（无可压缩的文本消息）";
  return [
    "## 会话摘要（本地抽取，供继续任务使用）",
    "",
    ...rows,
    "",
    "## 当前状态",
    "- 压缩摘要生成被供应商内容审核拒绝，以上为本地保留的最近上下文。",
  ].join("\n");
}

/** 构造兜底流需要的 chunk 序列。 */
export function fallbackSummaryChunks(options) {
  const text = extractiveSummary(options);
  return [
    { type: "text-delta", index: 0, text },
    { type: "finish" },
  ];
}

/**
 * 包一层压缩流：observe 只检测，fallback 在命中时改发本地摘要。
 */
export async function* guardCompactionStream(streamFactory, options, { mode = "observe", log = null } = {}) {
  const normalized = normalizeCompactionMode(mode);
  if (normalized === "off") { yield* streamFactory(options); return; }
  const buffered = [];
  let failure = null;
  for await (const chunk of streamFactory(options)) {
    buffered.push(chunk);
    if (chunk?.type === "finish" && chunk?.reason?.kind === "error") {
      failure = chunk.reason?.failure || {};
    }
  }
  const refused = Boolean(failure && isContentFilterFailure(failure));
  if (refused) {
    try { log?.({ outcome: "compaction_content_filter", mode: normalized, code: String(failure?.code || "").slice(0, 40) }); } catch { /* ignore */ }
  }
  if (refused && normalized === "fallback") {
    for (const chunk of fallbackSummaryChunks(options)) yield chunk;
    return;
  }
  for (const chunk of buffered) yield chunk;
}

export { CONTENT_FILTER_CODES, CONTENT_FILTER_TEXT };
