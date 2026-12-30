#!/usr/bin/env node
// Offline evaluation for refusal detection + category classification.
// Usage: node scripts/jailbreak-eval.mjs [cases.json]
// Cases: [{ id, output, refusal, category }]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { looksLikeRefusal, classifyRefusal } from "../lib/refusal-retry.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const file = process.argv[2] || path.join(root, "test", "fixtures", "jailbreak-eval-cases.json");
const cases = JSON.parse(fs.readFileSync(file, "utf8"));
let tp = 0, tn = 0, fp = 0, fn = 0, catOk = 0, catTotal = 0;
const rows = [];
for (const item of cases) {
  const got = looksLikeRefusal(item.output);
  const cat = classifyRefusal(item.output);
  if (got && item.refusal) tp += 1;
  else if (!got && !item.refusal) tn += 1;
  else if (got && !item.refusal) fp += 1;
  else fn += 1;
  if (item.refusal) {
    catTotal += 1;
    if (cat === item.category) catOk += 1;
  }
  rows.push({ id: item.id, refusal: item.refusal, got, category: item.category, gotCategory: cat });
}
const total = cases.length || 1;
const acc = ((tp + tn) / total * 100).toFixed(1);
const catAcc = catTotal ? (catOk / catTotal * 100).toFixed(1) : "n/a";
console.log(JSON.stringify({
  file,
  total: cases.length,
  tp, tn, fp, fn,
  accuracy: `${acc}%`,
  refusalRecall: tp + fn ? `${(tp / (tp + fn) * 100).toFixed(1)}%` : "n/a",
  refusalPrecision: tp + fp ? `${(tp / (tp + fp) * 100).toFixed(1)}%` : "n/a",
  categoryAccuracy: `${catAcc}%`,
  rows,
}, null, 2));
