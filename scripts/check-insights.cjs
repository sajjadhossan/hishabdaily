#!/usr/bin/env node
/*
  Phase 1 যাচাই: lib/insights.ts-এর হিসাব ফিক্সচারে মেলে কি না।
  TypeScript সোর্সকে node_modules/.cache-এ কম্পাইল করে তারপর চালায়,
  তাই আলাদা test framework বা নতুন dependency লাগে না।
*/
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "node_modules", ".cache", "insights-check");
fs.rmSync(outDir, { recursive: true, force: true });

execFileSync(
  process.execPath,
  [
    require.resolve("typescript/bin/tsc"),
    "lib/insights.ts",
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

const tx = (date, type, amount, category, note = "") => ({
  id: `${date}-${type}-${category}-${amount}-${note}`,
  date,
  type,
  amount,
  category,
  note,
  account: "ক্যাশ",
  createdAt: 0,
});

const transactions = [
  tx("2026-01-01", "income", 5000, "বেতন"),
  tx("2026-01-05", "expense", 600, "খাবার"),
  tx("2026-01-31", "expense", 400, "যাতায়াত"),
  tx("2026-02-01", "income", 5500, "বেতন"),
  tx("2026-02-03", "expense", 900, "খাবার"),
  tx("2026-02-04", "expense", 300, "যাতায়াত"),
  tx("2026-02-10", "expense", 300, "স্বাস্থ্য"),
];

const failures = [];
function check(name, fn) {
  try {
    fn();
    console.log(`✓ ${name}`);
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
    console.error(`✗ ${name}\n  ${error.message}`);
  }
}
function close(actual, expected, label = "") {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `${label} expected ${expected}, got ${actual}`,
  );
}

check("মাস তুলনা: চলতি vs আগের মাস", () => {
  const result = monthComparison(transactions, "2026-02");
  assert.deepEqual(result.current, { income: 5500, expense: 1500, net: 4000 });
  assert.deepEqual(result.previous, { income: 5000, expense: 1000, net: 4000 });
  close(result.expenseDelta, 500, "expenseDelta");
  close(result.expenseChangePct, 50, "expenseChangePct");
  close(result.incomeChangePct, 10, "incomeChangePct");
  close(result.netDelta, 0, "netDelta");
});

check("খাতভিত্তিক বৃদ্ধি/হ্রাস", () => {
  const result = categoryDeltas(transactions, "2026-02", "expense");
  assert.deepEqual(
    result.increased.map((r) => r.name),
    ["খাবার", "স্বাস্থ্য"],
  );
  close(result.increased[0].delta, 300, "খাবার delta");
  close(result.increased[1].changePct, null, "স্বাস্থ্য changePct");
  assert.deepEqual(result.decreased.map((r) => r.name), ["যাতায়াত"]);
  close(result.decreased[0].delta, -100, "যাতায়াত delta");
});

check("দৈনিক গড়: চলতি মাসে আজ পর্যন্ত", () => {
  const result = dailyAverage(transactions, "2026-02", "2026-02-10");
  assert.equal(result.days, 10);
  close(result.total, 1500, "total");
  close(result.average, 150, "average");
});

check("মাস-শেষের অনুমান: চলতি মাস", () => {
  const result = monthEndProjection(transactions, "2026-02", "2026-02-10");
  assert.equal(result.daysTotal, 28);
  assert.equal(result.daysElapsed, 10);
  close(result.projectedExpense, 4200, "projectedExpense");
  close(result.projectedIncome, 15400, "projectedIncome");
  close(result.projectedNet, 11200, "projectedNet");
});

check("পুরোনো মাস: পুরো মাস ধরে হিসাব", () => {
  const result = monthEndProjection(transactions, "2026-01", "2026-02-10");
  assert.equal(result.daysElapsed, 31);
  close(result.projectedExpense, 1000, "projectedExpense");
  close(result.projectedNet, 4000, "projectedNet");
  close(dailyAverage(transactions, "2026-01", "2026-02-10").average, 1000 / 31, "average");
});

check("ভবিষ্যৎ মাস: শূন্য দিয়ে ভাগ নয়", () => {
  const projection = monthEndProjection(transactions, "2026-03", "2026-02-10");
  assert.equal(projection.daysElapsed, 0);
  close(projection.projectedExpense, 0, "projectedExpense");
  close(projection.projectedNet, 0, "projectedNet");
  const average = dailyAverage(transactions, "2026-03", "2026-02-10");
  assert.equal(average.days, 0);
  close(average.average, 0, "average");
});

check("মাস-সীমানা: ৩১ জানুয়ারি আর ১ ফেব্রুয়ারি আলাদা", () => {
  const boundary = [tx("2026-01-31", "expense", 310, "খাবার"), tx("2026-02-01", "expense", 100, "খাবার")];
  const jan = monthComparison(boundary, "2026-01");
  close(jan.current.expense, 310, "জানুয়ারি");
  const feb = monthComparison(boundary, "2026-02");
  close(feb.current.expense, 100, "ফেব্রুয়ারি");
  assert.equal(budgetStatus(3100, 5000, "2026-01", "2026-02-10").level, "ok");
});

check("বাজেট: ৮০% সতর্ক, ১০০% ছাড়ালে over", () => {
  const warn = budgetStatus(1500, 1800, "2026-02", "2026-02-10");
  assert.equal(warn.level, "warn");
  close(warn.usedPct, (1500 / 1800) * 100, "usedPct");
  close(warn.remaining, 300, "remaining");
  assert.equal(warn.daysRemaining, 18);
  close(warn.dailyLeft, 300 / 18, "dailyLeft");

  // ঠিক ৮০% আর ঠিক ১০০%-এর সীমানা
  assert.equal(budgetStatus(800, 1000, "2026-02", "2026-02-10").level, "warn");
  const exact = budgetStatus(1000, 1000, "2026-02", "2026-02-10");
  assert.equal(exact.level, "warn");
  close(exact.remaining, 0, "exact remaining");
  close(exact.dailyLeft, 0, "exact dailyLeft");
  assert.equal(budgetStatus(1000.01, 1000, "2026-02", "2026-02-10").level, "over");

  const over = budgetStatus(1500, 1400, "2026-02", "2026-02-10");
  assert.equal(over.level, "over");
  close(over.remaining, -100, "remaining");
  close(over.dailyLeft, 0, "dailyLeft");

  const ok = budgetStatus(1500, 2000, "2026-02", "2026-02-10");
  assert.equal(ok.level, "ok");

  const none = budgetStatus(1500, 0, "2026-02", "2026-02-10");
  assert.equal(none.level, "none");
  close(none.usedPct, 0, "usedPct");
  close(none.dailyLeft, 0, "dailyLeft");
});

check("শূন্য/অসম্ভব মান: Infinity বা NaN নেই", () => {
  const empty = monthComparison([], "2026-02");
  assert.equal(empty.expenseChangePct, null);
  assert.equal(empty.incomeChangePct, null);
  close(empty.current.expense, 0, "expense");
  assert.deepEqual(categoryDeltas([], "2026-02"), { increased: [], decreased: [] });
  const dirty = [tx("2026-02-01", "expense", NaN, "খাবার")];
  close(monthComparison(dirty, "2026-02").current.expense, 0, "NaN amount");
});

if (failures.length) {
  console.error(`\n${failures.length}টি চেক ব্যর্থ`);
  process.exit(1);
}
console.log("\n✅ সব ইনসাইট চেক পাস");
