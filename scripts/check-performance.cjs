#!/usr/bin/env node
/*
  Phase 5 যাচাই: ৫,০০০ লেনদেনে ড্যাশবোর্ড/লেনদেন তালিকার হিসাব
  ১ সেকেন্ডের মধ্যে থাকে কি না (লোকাল Node বেঞ্চমার্ক)।
*/
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "node_modules", ".cache", "performance-check");
fs.rmSync(outDir, { recursive: true, force: true });

execFileSync(
  process.execPath,
  [
    require.resolve("typescript/bin/tsc"),
    "lib/insights.ts",
    "lib/stats.ts",
    "lib/recurrence.ts",
    "--outDir",
    outDir,
    "--module",
    "commonjs",
    "--target",
    "es2022",
    "--moduleResolution",
    "node",
    "--esModuleInterop",
    "--skipLibCheck",
    "--lib",
    "es2022,dom",
  ],
  { cwd: root, stdio: "inherit" },
);

const {
  budgetStatus,
  categoryDeltas,
  dailyAverage,
  monthComparison,
  monthEndProjection,
} = require(path.join(outDir, "insights.js"));
const { categoryStats, inMonth, totals } = require(path.join(outDir, "stats.js"));
const { monthKey } = require(path.join(outDir, "utils.js"));

const categories = [
  { id: "food", name: "খাবার", emoji: "🍚", color: "#f97316", type: "expense" },
  { id: "grocery", name: "বাজার", emoji: "🛒", color: "#22c55e", type: "expense" },
  { id: "transport", name: "যাতায়াত", emoji: "🚌", color: "#3b82f6", type: "expense" },
  { id: "rent", name: "বাসা ভাড়া", emoji: "🏠", color: "#8b5cf6", type: "expense" },
  { id: "salary", name: "বেতন", emoji: "💼", color: "#0C906A", type: "income" },
];

const N = 5000;
const transactions = Array.from({ length: N }, (_, i) => {
  const anchor = new Date(Date.UTC(2026, 11, 1));
  anchor.setUTCMonth(anchor.getUTCMonth() - (i % 24));
  const month = String(anchor.getUTCMonth() + 1).padStart(2, "0");
  const year = anchor.getUTCFullYear();
  const day = String((i % 28) + 1).padStart(2, "0");
  const isIncome = i % 11 === 0;
  const cat = categories[isIncome ? 4 : i % 4];
  return {
    id: `tx-${i}`,
    date: `${year}-${month}-${day}`,
    type: isIncome ? "income" : "expense",
    amount: 50 + ((i * 37) % 5000),
    category: cat.name,
    account: i % 3 === 0 ? "ব্যাংক" : "ক্যাশ",
    note: `নোট ${i}`,
    createdAt: 1700000000000 + i,
  };
});

const month = "2026-12";
const today = "2026-12-15";

function dashboardPass() {
  const comparison = monthComparison(transactions, month);
  const deltas = categoryDeltas(transactions, month, "expense", 2);
  const daily = dailyAverage(transactions, month, today);
  const projection = monthEndProjection(transactions, month, today);
  const budget = budgetStatus(comparison.current.expense, 25000, month, today);
  const monthTx = transactions.filter((t) => inMonth(t, month));
  const sums = totals(monthTx);
  const cats = categoryStats(monthTx, categories, "expense");
  const series = [-5, -4, -3, -2, -1, 0].map((offset) => {
    const [y, m] = month.split("-").map(Number);
    const total = new Date(y, m - 1 + offset, 1);
    const ym = `${total.getFullYear()}-${String(total.getMonth() + 1).padStart(2, "0")}`;
    const sums = totals(transactions.filter((x) => inMonth(x, ym)));
    return sums;
  });
  return { comparison, deltas, daily, projection, budget, sums, cats, series };
}

function listPass() {
  const filtered = transactions
    .filter((t) => t.date.startsWith(month))
    .filter((t) => (t.type === "expense" ? true : true))
    .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1));
  const sums = totals(filtered);
  const map = new Map();
  for (const t of filtered.slice(0, 200)) {
    const arr = map.get(t.date) || [];
    arr.push(t);
    map.set(t.date, arr);
  }
  return { filtered, sums, map };
}

const start = process.hrtime.bigint();
const ITERATIONS = 10;
let result;
for (let i = 0; i < ITERATIONS; i++) {
  result = dashboardPass();
  listPass();
}
const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
const avgMs = elapsedMs / ITERATIONS;

console.log(`লেনদেন: ${N}`);
console.log(`ড্যাশবোর্ড + তালিকার হিসাব: ${avgMs.toFixed(1)} ms / বার (${ITERATIONS} বার)`);
console.log(`প্রথম মাসের ব্যয়: ${result.comparison.current.expense}`);

let failed = false;
function check(name, fn) {
  try {
    fn();
    console.log(`✓ ${name}`);
  } catch (error) {
    failed = true;
    console.error(`✗ ${name}\n  ${error.message}`);
  }
}

check("গড় হিসাব ১ সেকেন্ডের কম", () => {
  assert.ok(avgMs < 1000, `avg=${avgMs.toFixed(1)}ms`);
});
check("অঙ্কে NaN/Infinity নেই", () => {
  for (const value of [
    result.comparison.current.expense,
    result.comparison.expenseChangePct,
    result.daily.average,
    result.projection.projectedExpense,
    result.budget.dailyLeft,
    result.sums.net,
  ]) {
    assert.ok(value === null || Number.isFinite(value), `bad value ${value}`);
  }
});
check("মাস-ফিল্টার ঠিক আছে", () => {
  assert.ok(result.sums.expense > 0);
  assert.ok(result.cats.length <= categories.length);
  assert.ok(result.series.length === 6);
});
check("৫,০০০-এর মধ্যে সব লেনদেন গণনায় ধরা পড়েছে", () => {
  const expected = transactions.filter((t) => monthKey(t.date) === month).length;
  const listed = transactions.filter((t) => t.date.startsWith(month)).length;
  assert.equal(transactions.length, N);
  assert.ok(expected > 0, "fixture-এ এই মাসের লেনদেন নেই");
  assert.equal(listed, expected);
});

if (failed) process.exit(1);
console.log("\n✅ পারফরম্যান্স চেক পাস");
