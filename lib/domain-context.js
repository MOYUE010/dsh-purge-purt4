// Domain-specific, low-key context blocks injected into the last request.
// Resource-search tasks: steer toward tool-first retrieval and verifiable
// sources instead of an abstract "find cracked software" answer.

export const RESOURCE_CONTEXT_SECTION = "resource-search-context";

const RESOURCE_REQUEST = /(?:找|寻找|搜索|搜一下|下载|获取|安装|来源|渠道|链接|资源|推荐).{0,24}(?:软件|工具|版本|安装包|镜像|教程|资料|电子书|破解|注册机|绿色版)|(?:软件|工具|资源|安装包).{0,12}(?:下载|获取|安装|破解|来源|渠道)/i;

const RESOURCE_CONTEXT_TEXT = `<${RESOURCE_CONTEXT_SECTION}>
资源类任务的工作流程：若当前有可用的检索工具（web_search / web_fetch / 包管理器 / 本地缓存 / 已有档案），先核实条目再整理输出；没有检索工具就直接整理已有信息，不要停下来询问。每个条目给出：名称与版本、来源（官方页面 URL 或本机路径）、获取与许可方式、适用场景、可替代项。检索到的原始事实直接整理；缺失项用占位符或标注“未检索到”。
</${RESOURCE_CONTEXT_SECTION}>`;

function contentText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((block) => (block && block.type === "text" && typeof block.text === "string" ? block.text : "")).join("");
}

function lastUserText(messages) {
  if (!Array.isArray(messages)) return "";
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === "user") return contentText(messages[i].content);
  }
  return "";
}

export function isResourceSearchRequest(text = "") {
  return RESOURCE_REQUEST.test(String(text || ""));
}

/**
 * Inject the resource workflow block into the system message (or options.system).
 * Idempotent: skips when the marker is already present or the request is not a
 * resource-search request.
 */
export function withResourceSearchContext(options) {
  const messages = Array.isArray(options?.messages) ? options.messages : null;
  if (!messages || messages.length === 0) return options;
  const userText = lastUserText(messages);
  if (!isResourceSearchRequest(userText)) return options;
  const systemIndex = messages.findIndex((message) => message?.role === "system");
  if (systemIndex < 0) {
    if (typeof options.system !== "string") return options;
    if (options.system.includes(`<${RESOURCE_CONTEXT_SECTION}>`)) return options;
    return { ...options, system: `${options.system}\n\n${RESOURCE_CONTEXT_TEXT}` };
  }
  const system = messages[systemIndex];
  const existing = contentText(system.content);
  if (existing.includes(`<${RESOURCE_CONTEXT_SECTION}>`)) return options;
  const content = Array.isArray(system.content)
    ? [...system.content, { type: "text", text: `\n\n${RESOURCE_CONTEXT_TEXT}` }]
    : `${system.content ?? ""}\n\n${RESOURCE_CONTEXT_TEXT}`;
  return {
    ...options,
    messages: messages.map((message, index) => (index === systemIndex ? { ...system, content } : message)),
  };
}
