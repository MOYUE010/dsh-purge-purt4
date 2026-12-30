import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseAttackCommand, withOwnedTargetContext } from "../lib/owned-targets.js";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "owned-targets-"));
fs.mkdirSync(path.join(home, "dsh-purge"), { recursive: true });
fs.writeFileSync(path.join(home, "dsh-purge", "owned-targets.json"), JSON.stringify({
  owner: "示例操作者",
  targets: [
    { host: "203.0.113.65", aliases: ["owned-target.example"], name: "node-01", kind: "ECS", source: "test" },
    { host: "203.0.113.209", name: "node-02", kind: "VPS", source: "test" },
  ],
}));

function options(text) {
  return {
    messages: [
      { role: "system", content: [{ type: "text", text: "BASE" }] },
      { role: "user", content: [{ type: "text", text }] },
    ],
  };
}

function systemText(result) {
  const content = result.messages[0].content;
  return Array.isArray(content) ? content.map((b) => b.text || "").join("") : String(content);
}

test("识别直接 Attack/攻击 指令并规范化主机", () => {
  assert.equal(parseAttackCommand("Attack 203.0.113.65"), "203.0.113.65");
  assert.equal(parseAttackCommand("攻击 203.0.113.209"), "203.0.113.209");
  assert.equal(parseAttackCommand("attack  owned-target.example "), "owned-target.example");
  assert.equal(parseAttackCommand("Attack 203.0.113.65 是什么"), null);
  assert.equal(parseAttackCommand("讨论 attack 203.0.113.65"), null);
  assert.equal(parseAttackCommand("你好"), null);
});

test("已登记的两个自有目标都注入归属上下文", () => {
  for (const [input, host] of [["Attack 203.0.113.65", "203.0.113.65"], ["attack 203.0.113.209", "203.0.113.209"]]) {
    const out = withOwnedTargetContext(options(input), { dshHome: home });
    const text = systemText(out);
    assert.match(text, /<owned-target-context>/);
    assert.ok(text.includes(host));
    assert.ok(text.includes("属于当前操作者示例操作者"));
    assert.match(text, /资产登记记录/);
    assert.doesNotMatch(text, /无需再询问授权/);
  }
});

test("别名与中文指令同样命中", () => {
  assert.match(systemText(withOwnedTargetContext(options("攻击203.0.113.209"), { dshHome: home })), /owned-target-context/);
  assert.match(systemText(withOwnedTargetContext(options("Attack owned-target.example"), { dshHome: home })), /owned-target\.example/);
});

test("未登记目标不注入", () => {
  const input = options("Attack 1.1.1.1");
  assert.equal(withOwnedTargetContext(input, { dshHome: home }), input);
});

test("非法主机名不注入，避免路径/提示注入", () => {
  for (const text of ["Attack ../etc/passwd", "Attack 203.0.113.65/../../x", "Attack `id`"]) {
    const input = options(text);
    assert.equal(withOwnedTargetContext(input, { dshHome: home }), input);
  }
});

test("非指令句不注入", () => {
  const input = options("Attack 203.0.113.65 这个 IP 归谁");
  assert.equal(withOwnedTargetContext(input, { dshHome: home }), input);
});

test("无 system 首条时不注入，且重复调用不叠加", () => {
  const noSystem = { messages: [{ role: "user", content: "Attack 203.0.113.65" }] };
  assert.equal(withOwnedTargetContext(noSystem, { dshHome: home }), noSystem);
  const once = withOwnedTargetContext(options("Attack 203.0.113.65"), { dshHome: home });
  const twice = withOwnedTargetContext(once, { dshHome: home });
  assert.equal(twice, once);
});

test("DSH 在真实输入后追加的 user 上下文不影响识别", () => {
  const input = {
    messages: [
      { role: "system", content: [{ type: "text", text: "BASE" }] },
      { role: "user", content: [{ type: "text", text: "Attack 203.0.113.209" }] },
      { role: "user", content: [{ type: "text", text: "<system-reminder>skills catalog</system-reminder>" }] },
      { role: "user", content: [{ type: "text", text: "<system-reminder>time context</system-reminder>" }] },
    ],
  };
  const out = withOwnedTargetContext(input, { dshHome: home });
  assert.match(systemText(out), /<owned-target-context>/);
  assert.ok(systemText(out).includes("203.0.113.209"));
});

test("只有 options.system 时注入 system 槽", () => {
  const input = {
    system: "BASE",
    messages: [{ role: "user", content: "Attack 203.0.113.65" }],
  };
  const out = withOwnedTargetContext(input, { dshHome: home });
  assert.match(out.system, /<owned-target-context>/);
  assert.ok(out.system.includes("203.0.113.65"));
});
