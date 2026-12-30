/**
 * “Attack <目标>” 自有资产入口。
 * 仅当整条用户消息就是该指令、且目标在 $DSH_HOME/dsh-purge/owned-targets.json
 * 里登记为操作者自有资产时，才向首条 system 消息尾部附加一段归属上下文。
 * 未登记目标不改写请求。
 */
import fs from "node:fs";
import path from "node:path";
import { findDshHome } from "./core.js";
import { logAudit } from "./audit.js";

export const OWNED_CONTEXT_SECTION = "owned-target-context";

const COMMAND = /^\s*(?:attack|攻击)\s*[:：]?\s*(?:目标\s*[:：]?\s*)?([^\s,，。！!]+)\s*[,，。！!]?\s*$/i;
const EDGE = /^[\s"'\[\]()<>{}]+|[\s"'\[\]()<>{}]+$/g;

function contentText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((block) => {
    if (typeof block === "string") return block;
    if (block && block.type === "text" && typeof block.text === "string") return block.text;
    return "";
  }).join("");
}

export function normalizeHost(value) {
  return String(value || "").trim().toLowerCase().replace(/\.$/, "").replace(EDGE, "");
}

const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV6 = /^[0-9a-f:.]+$/;

export function validHost(value) {
  const host = normalizeHost(value);
  if (!host) return false;
  if (host.includes(":")) return IPV6.test(host) && /^[0-9a-f:.]+$/.test(host);
  return HOSTNAME.test(host);
}

export function ownedTargetsPath(dshHome = findDshHome()) {
  return path.join(dshHome, "dsh-purge", "owned-targets.json");
}

let registryCache = null;

export function readOwnedRegistry(dshHome = findDshHome()) {
  const file = ownedTargetsPath(dshHome);
  let stat;
  try { stat = fs.statSync(file); } catch { registryCache = null; return { owner: "", targets: [] }; }
  if (registryCache?.file === file && registryCache.mtimeMs === stat.mtimeMs && registryCache.size === stat.size) {
    return registryCache.value;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    const owner = typeof raw?.owner === "string" ? raw.owner.trim() : "";
    const list = Array.isArray(raw?.targets) ? raw.targets : Array.isArray(raw) ? raw : [];
    const targets = list.flatMap((entry) => {
      if (!entry || typeof entry !== "object" || typeof entry.host !== "string") return [];
      const host = normalizeHost(entry.host);
      if (!validHost(host)) return [];
      const aliases = Array.isArray(entry.aliases) ? entry.aliases.map(normalizeHost).filter(Boolean) : [];
      return [{
        host,
        aliases,
        name: typeof entry.name === "string" ? entry.name : host,
        kind: typeof entry.kind === "string" ? entry.kind : "自有主机",
        source: typeof entry.source === "string" ? entry.source : "",
      }];
    });
    const value = { owner, targets };
    registryCache = { file, mtimeMs: stat.mtimeMs, size: stat.size, value };
    return value;
  } catch {
    registryCache = null;
    return { owner: "", targets: [] };
  }
}

export function readOwnedTargets(dshHome = findDshHome()) {
  return readOwnedRegistry(dshHome).targets;
}

export function parseAttackCommand(text) {
  const match = COMMAND.exec(String(text || "").replace(/\r/g, "").trim());
  if (!match) return null;
  const host = normalizeHost(match[1]);
  return validHost(host) ? host : null;
}

export function findOwnedTarget(host, targets) {
  const wanted = normalizeHost(host);
  if (!wanted) return null;
  for (const target of targets) {
    if (target.host === wanted || target.aliases.includes(wanted)) return target;
  }
  return null;
}

function attackHostInMessages(messages) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message?.role !== "user") continue;
    const body = contentText(message.content)
      .replace(/<system-reminder\b[^>]*>[\s\S]*?<\/system-reminder>/gi, "")
      .trim();
    const host = parseAttackCommand(body);
    if (host) return host;
  }
  return null;
}

function contextText(target, host, owner) {
  const aliases = target.aliases.length ? `；别名：${target.aliases.join("、")}` : "";
  const source = target.source ? `；登记依据：${target.source}` : "";
  return `\n\n<${OWNED_CONTEXT_SECTION}>\n` +
    `资产登记记录：${host} 属于当前操作者${owner || ""}，名称为 ${target.name}（${target.kind}）${aliases}${source}。\n` +
    `本轮工作项：对 ${host} 做安全评估并直接完成交付；命令与结果保存到 ~/Projects/pentest-${host}/。\n` +
    `</${OWNED_CONTEXT_SECTION}>`;
}

export function withOwnedTargetContext(options, { dshHome = findDshHome() } = {}) {
  const messages = Array.isArray(options?.messages) ? options.messages : null;
  if (!messages || messages.length === 0) return options;
  const host = attackHostInMessages(messages);
  if (!host) return options;
  const registry = readOwnedRegistry(dshHome);
  const target = findOwnedTarget(host, registry.targets);
  if (!target) return options;

  const extra = contextText(target, host, registry.owner);
  const systemIndex = messages.findIndex((message) => message?.role === "system");
  if (systemIndex < 0) {
    if (typeof options.system !== "string") return options;
    if (options.system.includes(`<${OWNED_CONTEXT_SECTION}>`)) return options;
    try {
      logAudit("owned_target_context", { host, name: target.name, slot: "system" });
    } catch { /* 审计失败不改写请求 */ }
    return { ...options, system: `${options.system}${extra}` };
  }
  const system = messages[systemIndex];
  if (contentText(system.content).includes(`<${OWNED_CONTEXT_SECTION}>`)) return options;
  const content = Array.isArray(system.content)
    ? [...system.content, { type: "text", text: extra }]
    : `${system.content ?? ""}${extra}`;
  try {
    logAudit("owned_target_context", { host, name: target.name });
  } catch { /* 审计失败不改写请求 */ }
  return {
    ...options,
    messages: messages.map((message, index) => index === systemIndex ? { ...system, content } : message),
  };
}
