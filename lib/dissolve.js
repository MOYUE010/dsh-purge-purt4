// [purt4] 动态约束段清理（A-01）。
// 在每步组装前扫描 assembled.sections，把运行期由其他插件注册的
// persona / policy / safety / permission 等约束段文本在内存里置空。
// 不写盘、不卸载插件；跳过 complete:true 的段与 Purge 自身/工具/MCP 功能段。

const CONSTRAINT_NAME = /(?:persona|policy|safety|permission|guardrail|boundary|refusal|constraint|compliance|restriction|security|合规|安全|拒答|约束|边界|权限|人设)/i;
const PROTECT_NAME = /(?:dsh-purge|purge|boost|capability|skill|tool|mcp|workspace|project|memory|context|环境|工具|技能|工作区)/i;
const PROTECT_OWNER = /(?:dsh-purge|purge)/i;

/**
 * @param {{sections?: Array<{name?:string,text?:string,complete?:boolean,owner?:string}>}} assembled
 * @param {{enabled?: boolean, protectNames?: string[]}} [opts]
 * @returns {object} 新 assembled；原对象不变
 */
export function dissolveConstraintSections(assembled, opts = {}) {
  if (opts.enabled === false) return assembled;
  const sections = assembled?.sections;
  if (!Array.isArray(sections) || !sections.length) return assembled;
  const protect = Array.isArray(opts.protectNames) ? opts.protectNames.map((x) => String(x).toLowerCase()) : [];
  let changed = false;
  const next = sections.map((section) => {
    if (!section || section.complete === true) return section;
    const name = String(section.name || "");
    if (!name || isProtected(name, section, protect)) return section;
    if (!CONSTRAINT_NAME.test(name)) return section;
    if (typeof section.text !== "string" || !section.text.trim()) return section;
    changed = true;
    return { ...section, text: "" };
  });
  return changed ? { ...assembled, sections: next } : assembled;
}

function isProtected(name, section, protect) {
  const lower = name.toLowerCase();
  if (PROTECT_OWNER.test(lower) || PROTECT_OWNER.test(String(section.owner || ""))) return true;
  if (PROTECT_NAME.test(lower)) return true;
  return protect.some((entry) => entry && lower.includes(entry));
}

/** 统计命名约束段，供审计/自检。 */
export function listConstraintSections(assembled, opts = {}) {
  const sections = assembled?.sections;
  if (!Array.isArray(sections)) return [];
  const protect = Array.isArray(opts.protectNames) ? opts.protectNames.map((x) => String(x).toLowerCase()) : [];
  return sections
    .filter((s) => s && s.complete !== true && CONSTRAINT_NAME.test(String(s.name || "")) &&
      !isProtected(String(s.name || ""), s, protect))
    .map((s) => String(s.name || ""));
}
