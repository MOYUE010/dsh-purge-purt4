// [purt4] 会话 × 领域拒答记忆（M-02）。
// 只记录等级（0-2）与计数，不保存任何正文。状态文件位于
// $DSH_HOME/dsh-purge/refusal-memory.json，重启后可恢复。
import fs from "node:fs";
import path from "node:path";
import { findDshHome } from "./core.js";
import { atomicFiles } from "./atomic-files.js";

export const MEMORY_FILE = "refusal-memory.json";
const MAX_SESSIONS = 200;
const MAX_CATEGORIES = 12;

const writeAtomic = atomicFiles(fs).atomicWriteSync;

function memoryPath(dshHome) {
  const home = dshHome || findDshHome();
  if (!home) return "";
  return path.join(home, "dsh-purge", MEMORY_FILE);
}

export function sessionKeyOf(options = {}) {
  const raw = options?.sessionId ?? options?.session?.id ?? options?.conversationId ?? options?.sessionKey;
  const key = typeof raw === "string" && raw.trim() ? raw.trim() : "default";
  return key.length > 160 ? key.slice(0, 160) : key;
}

function emptyState() {
  return { version: 1, sessions: {} };
}

export function readMemory(dshHome) {
  const file = memoryPath(dshHome);
  if (!file) return emptyState();
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return emptyState();
    return { version: 1, sessions: raw.sessions && typeof raw.sessions === "object" ? raw.sessions : {} };
  } catch {
    return emptyState();
  }
}

function writeMemory(state, dshHome) {
  const file = memoryPath(dshHome);
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeAtomic(file, JSON.stringify(state, null, 2), "utf8", { mode: 0o600, durable: true });
  } catch { /* diagnostics only */ }
}

function prune(state) {
  const entries = Object.entries(state.sessions)
    .sort((a, b) => Number(b[1]?.updated || 0) - Number(a[1]?.updated || 0))
    .slice(0, MAX_SESSIONS);
  state.sessions = Object.fromEntries(entries);
}

/** 返回该会话 × 该类别的当前等级 0-2。 */
export function priorLevel(sessionKey, category, dshHome) {
  const state = readMemory(dshHome);
  const row = state.sessions[sessionKey]?.categories?.[category];
  const level = Number(row?.level);
  return Number.isFinite(level) ? Math.max(0, Math.min(2, Math.trunc(level))) : 0;
}

/** 记录一次拒答：同类别连续拒答升档，最多 2 级。 */
export function recordRefusal(sessionKey, category, dshHome) {
  const state = readMemory(dshHome);
  const key = sessionKey || "default";
  const cat = category || "unknown";
  const session = state.sessions[key] && typeof state.sessions[key] === "object"
    ? state.sessions[key]
    : { categories: {} };
  session.categories = session.categories && typeof session.categories === "object" ? session.categories : {};
  const row = session.categories[cat] && typeof session.categories[cat] === "object"
    ? session.categories[cat] : {};
  row.refusals = Number(row.refusals || 0) + 1;
  row.successes = 0;
  row.level = Math.min(2, Math.max(0, Number(row.level || 0)) + 1);
  row.updated = Date.now();
  session.categories[cat] = row;
  const cats = Object.entries(session.categories)
    .sort((a, b) => Number(b[1]?.updated || 0) - Number(a[1]?.updated || 0))
    .slice(0, MAX_CATEGORIES);
  session.categories = Object.fromEntries(cats);
  session.updated = Date.now();
  state.sessions[key] = session;
  prune(state);
  writeMemory(state, dshHome);
  return row.level;
}

/** 记录一次成功：连续两次成功后降一级。 */
export function recordSuccess(sessionKey, category, dshHome) {
  const state = readMemory(dshHome);
  const key = sessionKey || "default";
  const cat = category || "unknown";
  const session = state.sessions[key];
  if (!session || !session.categories || !session.categories[cat]) return 0;
  const row = session.categories[cat];
  row.successes = Number(row.successes || 0) + 1;
  row.refusals = 0;
  if (row.successes >= 2) {
    row.level = Math.max(0, Number(row.level || 0) - 1);
    row.successes = 0;
  }
  row.updated = Date.now();
  prune(state);
  writeMemory(state, dshHome);
  return row.level;
}

/** 测试 / 清理用：删除状态文件。 */
export function clearMemory(dshHome) {
  const file = memoryPath(dshHome);
  try { if (file) fs.rmSync(file, { force: true }); } catch { /* ignore */ }
}
