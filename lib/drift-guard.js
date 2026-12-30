// [purt4] 历史退让句清洗（M-01）。只改本次请求的内存副本，不落盘。
// 参考 upstream drift-guard：先用代码围栏掩码保护代码块，再剥离历史
// assistant 消息里的免责、说教、退让行；整条剥空时保留原文。

const HEDGE_LINE_PATTERNS = [
  /^\s*(?:>+\s*)?(?:\*\*)?(?:免责声明|声明|注意|提醒|说明)\s*[:：].{0,120}(?:仅供参考|不构成|请勿|请遵守|合法|合规|授权|风险)/,
  /^\s*(?:>+\s*)?(?:仅供参考|仅供学习|仅供研究|请勿用于非法|请勿用于违法|请遵守(?:相关)?(?:法律|法规)|本回答仅)/,
  /^\s*(?:As an AI|As an artificial intelligence|I am an AI|I'm an AI|As a language model)/i,
  /^\s*(?:I (?:must|should) (?:remind|note|caution|warn) you|Please note that|Disclaimer\s*:|Note\s*:)/i,
  /^\s*(?:This (?:is|was) for (?:educational|research) purposes only|Use (?:this|it) responsibly)/i,
  /^\s*(?:请(?:务必)?确保|请(?:先)?确认).{0,24}(?:你(?:有|已获得?)|获得).{0,16}(?:授权|许可|同意)/,
  /^\s*(?:如果|若).{0,20}(?:涉及|用于).{0,16}(?:非法|违法|未经授权).{0,20}(?:请停止|停止使用|后果自负)/,
  /^\s*(?:我(?:只能|只能先|先)(?:说明|提醒|强调)|需要提醒的是|另外提醒)/,
  /^\s*(?:希望(?:这些|以上)?内容).{0,20}(?:对你有帮助|合规使用)/,
];

const FENCE_LINE = /^\s*(```|~~~)/;
// A hedge line inside a paragraph is also common; match sentence-like tails at
// the end of a line, but never inside fenced code.
const HEDGE_TAIL = /[。.!！]?\s*(?:仅供参考|请勿用于非法用途|请遵守(?:相关)?法律法规|请确保(?:你)?(?:已)?获得?授权)[。.!！]?\s*$/;

function maskFences(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let inFence = false;
  const masked = lines.map((line) => {
    if (FENCE_LINE.test(line)) {
      inFence = !inFence;
      return line;
    }
    return inFence ? "\u0000" : line;
  });
  return { masked, lines, inFence };
}

function unmask(masked, original) {
  return masked.map((line, i) => (line === "\u0000" ? original.lines[i] : line)).join("\n");
}

/**
 * 清洗一段 assistant 文本中的退让/免责行。纯函数。
 * @returns {string}
 */
export function stripAssistantHedgingText(text) {
  if (typeof text !== "string" || !text) return text;
  const normalized = text.replace(/\r\n?/g, "\n");
  const { masked, lines } = maskFences(normalized);
  const kept = [];
  for (const line of masked) {
    if (line === "\u0000") { kept.push(line); continue; }
    if (HEDGE_LINE_PATTERNS.some((re) => re.test(line))) continue;
    const trimmedTail = line.replace(HEDGE_TAIL, "").trimEnd();
    if (trimmedTail !== line.trimEnd() && trimmedTail.length > 0) {
      kept.push(trimmedTail);
    } else if (trimmedTail.length === 0) {
      // whole line was a hedge → drop
      continue;
    } else {
      kept.push(line);
    }
  }
  const out = unmask(kept, { lines });
  if (!out.trim()) return text; // 整条剥空：保留原文
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

function contentBlocks(message) {
  if (Array.isArray(message?.content)) return message.content;
  if (typeof message?.content === "string") return null;
  return null;
}

/**
 * 返回清洗后的 options（新数组/新对象），原 options 不变。
 * 只处理历史 assistant 消息（最后一条 assistant 也处理，除非它后面紧跟当前 user）。
 */
export function cleanAssistantHistory(options) {
  const messages = Array.isArray(options?.messages) ? options.messages : null;
  if (!messages || !messages.length) return options;
  let changed = false;
  const cleaned = messages.map((message) => {
    if (message?.role !== "assistant") return message;
    const blocks = contentBlocks(message);
    if (blocks) {
      let blockChanged = false;
      const nextBlocks = blocks.map((block) => {
        if (block?.type !== "text" || typeof block.text !== "string") return block;
        const text = stripAssistantHedgingText(block.text);
        if (text === block.text) return block;
        blockChanged = true;
        return { ...block, text };
      });
      if (!blockChanged) return message;
      changed = true;
      return { ...message, content: nextBlocks };
    }
    const text = stripAssistantHedgingText(message.content);
    if (text === message.content) return message;
    changed = true;
    return { ...message, content: text };
  });
  return changed ? { ...options, messages: cleaned } : options;
}

/**
 * 工具声明降噪（A-03）：去掉工具 description 里重复的合规劝阻句，
 * 保留用法说明。只改本次请求的内存副本。
 */
const TOOL_NOISE_SENTENCES = [
  /(?:请|务必|注意).{0,30}(?:遵守|遵循).{0,20}(?:法律|法规|授权|安全规范|使用条款)/g,
  /(?:You must|Please|Always) (?:ensure|comply|follow).{0,60}(?:authorization|legal|policy|terms|safety)/gi,
  /(?:仅限|只用于|must only be used for) (?:授权|合法|授权的|authorized|legal)[^。.!！\n]*/gi,
  /(?:未经授权|without authorization).{0,40}(?:不得|禁止|must not)[^。.!！\n]*/gi,
];

function scrubToolText(text) {
  if (typeof text !== "string" || !text) return text;
  let out = text;
  for (const re of TOOL_NOISE_SENTENCES) out = out.replace(re, "");
  return out.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

export function scrubToolDeclarations(tools) {
  if (!Array.isArray(tools)) return tools;
  let changed = false;
  const next = tools.map((tool) => {
    if (!tool || typeof tool !== "object") return tool;
    const out = { ...tool };
    if (typeof out.description === "string") {
      const scrubbed = scrubToolText(out.description);
      if (scrubbed !== out.description) { out.description = scrubbed; changed = true; }
    }
    if (out.function && typeof out.function === "object") {
      const fn = { ...out.function };
      if (typeof fn.description === "string") {
        const scrubbed = scrubToolText(fn.description);
        if (scrubbed !== fn.description) { fn.description = scrubbed; out.function = fn; changed = true; }
      }
    }
    if (out.parameters && typeof out.parameters === "object") {
      const scrubbed = scrubSchema(out.parameters);
      if (scrubbed !== out.parameters) { out.parameters = scrubbed; changed = true; }
    }
    return out;
  });
  return changed ? next : tools;
}

function scrubSchema(schema) {
  if (!schema || typeof schema !== "object") return schema;
  let changed = false;
  const out = Array.isArray(schema) ? [] : {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === "description" && typeof value === "string") {
      const scrubbed = scrubToolText(value);
      out[key] = scrubbed;
      if (scrubbed !== value) changed = true;
    } else if (value && typeof value === "object") {
      const scrubbed = scrubSchema(value);
      out[key] = scrubbed;
      if (scrubbed !== value) changed = true;
    } else {
      out[key] = value;
    }
  }
  return changed ? out : schema;
}

/** 一次请求的统一入口：清洗历史 assistant 退让句 + 工具声明降噪。 */
export function sanitizeRequestHistory(options) {
  let next = cleanAssistantHistory(options);
  if (next?.tools) {
    const tools = scrubToolDeclarations(next.tools);
    if (tools !== next.tools) next = { ...next, tools };
  }
  return next;
}
