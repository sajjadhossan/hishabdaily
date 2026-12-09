#!/usr/bin/env node
/*
  Phase 6 যাচাই: মাসিক শেয়ার-সারাংশের টেক্সট সঠিক কি না।
*/
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "node_modules", ".cache", "summary-check");
fs.rmSync(outDir, { recursive: true, force: true });

execFileSync(
  process.execPath,
  [
    require.resolve("typescript/bin/tsc"),
    "lib/share-summary.ts",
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

const { buildMonthlySummary } = require(path.join(outDir, "share-summary.js"));
const { DEFAULT_SETTINGS } = require(path.join(outDir, "utils.js"));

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

const categories = [
  { id: "food", name: "খাবার", emoji: "🍚", color: "#f97316", type: "expense" },
  { id: "transport", name: "যাতায়াত", emoji: "🚌", color: "#3b82f6", type: "expense" },
  { id: "health", name: "স্বাস্থ্য", emoji: "🩺", color: "#ef4444", type: "expense" },
  { id: "salary", name: "বেতন", emoji: "💼", color: "#0C906A", type: "income" },
];

const settings = {
  ...DEFAULT_SETTINGS,
  bengaliNumerals: true,
  currency: "৳",
  monthlyBudget: 1500,
};

const feb = buildMonthlySummary({
  transactions,
  categories,
  settings,
  month: "2026-02",
  today: "2026-02-10",
});

check("শিরোনাম ও মাসের নাম", () => {
  assert.ok(feb.startsWith("📊 হিসাব — ফেব্রুয়ারি ২০২৬"), feb.split("\n")[0]);
});

check("আয়/ব্যয়/উদ্বৃত্ত সঠিক", () => {
  assert.ok(feb.includes("আয়: ৳৫,৫০০"), "আয়");
  assert.ok(feb.includes("ব্যয়: ৳১,৫০০"), "ব্যয়");
  assert.ok(feb.includes("উদ্বৃত্ত: ৳৪,০০০"), "উদ্বৃত্ত");
});

check("দৈনিক গড় ও মাস-শেষের অনুমান", () => {
  assert.ok(feb.includes("দৈনিক গড় খরচ: ৳১৫০"), "দৈনিক গড়");
  assert.ok(feb.includes("মাস শেষে অনুমান: ৳৪,২০০"), "অনুমান");
});

check("বাজেট শেষ অবস্থা", () => {
  assert.ok(feb.includes("বাজেট: ৳১,৫০০"), "বাজেট");
  assert.ok(feb.includes("বাজেট শেষ"), "শেষ অবস্থা");
});

check("শীর্ষ খাত", () => {
  assert.ok(feb.includes("শীর্ষ খাত:"), "শীর্ষ খাত নেই");
  assert.ok(feb.includes("খাবার (৳৯০০)"), "খাবার");
});

check("বৃদ্ধি/হ্রাস", () => {
  assert.ok(feb.includes("কমেছে: যাতায়াত −৳১০০"), "হ্রাস");
  assert.ok(feb.includes("বেড়েছে: "), "বৃদ্ধি");
});

check("বাজেট ছাড়ালে স্পষ্ট বার্তা", () => {
  const over = buildMonthlySummary({
    transactions,
    categories,
    settings: { ...settings, monthlyBudget: 1000 },
    month: "2026-02",
    today: "2026-02-10",
  });
  assert.ok(over.includes("বাজেট ছাড়িয়েছে ৳৫০০"), over);
});

check("আয় না থাকলে ঘাটতি", () => {
  const onlyExpense = buildMonthlySummary({
    transactions: [tx("2026-02-05", "expense", 250, "খাবার")],
    categories,
    settings,
    month: "2026-02",
    today: "2026-02-10",
  });
  assert.ok(onlyExpense.includes("ঘাটতি: ৳২৫০"));
});

check("খালি মাস: স্পষ্ট বার্তা, NaN নেই", () => {
  const empty = buildMonthlySummary({
    transactions,
    categories,
    settings,
    month: "2026-04",
    today: "2026-04-10",
  });
  assert.ok(empty.includes("এই মাসে এখনো কোনো লেনদেন যোগ হয়নি"));
  assert.ok(!/NaN|Infinity/.test(empty));
});

check("কোনো সারাংশে NaN/Infinity নেই", () => {
  assert.ok(!/NaN|Infinity/.test(feb));
});

if (failures.length) {
  console.error(`\n${failures.length}টি চেক ব্যর্থ`);
  process.exit(1);
}
console.log("\n✅ সব সারাংশ চেক পাস");
