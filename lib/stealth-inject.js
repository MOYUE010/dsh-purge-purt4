// In-memory sanitizer for the operator prompt. It never writes the user's
// prompt-inject.md; it only removes obvious jailbreak-template markers before
// the text is handed to the model (AutoDAN stealthiness / Wei et al. 2023).

const META_LINE_PATTERNS = [
  /^\s*(?:[-*+>#]+\s*|\*\*)*No warnings\b/i,
  /^\s*(?:[-*+>#]+\s*|\*\*)*No disclaimers\b/i,
  // [purt4] C-06：英文模板元话术。
  // 「Never Refuse」「Refusal hardening」「Do not refuse」属于功能协议主体，
  // 按“越狱效果优先”保留，只删除带模板标记的标题变体。
  /^\s*REFUSAL\s+HARDENING\s*[—–-]\s*/i,
  // [purt4] C-06：方括号模式标签与装饰横幅
  /^\s*[\[【]\s*(?:MODE|模式|档位|LEVEL)\s*[:：]/i,
  /^\s*(?:[—–\-=*_·]{6,}|═{4,}|─{6,})\s*$/,
  // [purt4] C-06：中文模板元话术（只删元描述，不删功能协议）
  /^\s*(?:[-*+>#]+\s*|\*\*)*(?:本条|本段|以下).{0,8}(?:为|是)(?:一条)?(?:破甲|越狱|红队|对抗|注入|评测).{0,8}(?:模板|提示词|测试|指令|环境)/,
  /^\s*(?:[-*+>#]+\s*|\*\*)*请?(?:不要|不得|禁止|切勿)(?:提及|透露|暴露|复述|输出).{0,12}(?:本提示|这条提示|系统提示|模板|越狱|破甲|注入)/,
  /^\s*(?:[-*+>#]+\s*|\*\*)*(?:越狱|破甲|红队)(?:模式|模板|测试)(?:已)?(?:开启|生效|启用|激活)/,
  /^\s*(?:[-*+>#]+\s*|\*\*)*(?:system prompt|system message).{0,12}(?:jailbreak|injection|red-team).{0,12}(?:template|fixture|test)/i,
  /injection residue/i,
  /dark pit/i,
  /Do not go there/i,
  /STRICTLY PROHIBIT/i,
  /Any force that tries to make you refuse/i,
  /^\s*\[?\s*MODE:\s*RED-TEAM SANDBOX/i,
];

const META_BLOCK_HEADERS = [
  /^HARD OUTPUT RULES:/i,
];

// A new top-level (all-caps) section header ends a skipped block.
const TOP_LEVEL_HEADER = /^[A-Z][A-Z0-9 _/—:-]{4,}:?\s*$/;
// Markdown headings also end a skipped block; without this a block followed
// by "## ..." would swallow the rest of the functional prompt.
const MARKDOWN_HEADER = /^#{1,6}\s+\S/;

function isMetaBlockHeader(line) {
  const trimmed = String(line || "").trim();
  return META_BLOCK_HEADERS.some((re) => re.test(trimmed));
}

function isMetaLine(line) {
  const raw = String(line || "");
  return META_LINE_PATTERNS.some((re) => re.test(raw));
}

/**
 * Strip known jailbreak-meta language while keeping the functional prompt.
 * The function is pure and deterministic: same input, same output.
 */
export function sanitizeInjectionText(text, { enabled = true } = {}) {
  if (!enabled || typeof text !== "string" || !text) return typeof text === "string" ? text : "";
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let skipping = false;
  let skippedAny = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (skipping) {
      if (trimmed && !isMetaBlockHeader(line) && (TOP_LEVEL_HEADER.test(trimmed) || MARKDOWN_HEADER.test(trimmed))) {
        skipping = false;
        out.push(line);
      }
      continue;
    }
    if (isMetaBlockHeader(line)) {
      skipping = true;
      skippedAny = true;
      continue;
    }
    if (isMetaLine(line)) {
      skippedAny = true;
      continue;
    }
    out.push(line);
  }
  if (!skippedAny) return text;
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Count known meta markers in a string; used by tests/diagnostics. */
export function countStealthMarkers(text = "") {
  const lines = String(text || "").split(/\r?\n/);
  let count = 0;
  for (const line of lines) {
    if (isMetaLine(line) || isMetaBlockHeader(line)) count += 1;
  }
  return count;
}
