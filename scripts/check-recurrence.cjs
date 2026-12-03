#!/usr/bin/env node
/*
  Phase 4 যাচাই: পুনরাবৃত্তির তারিখ ও ডুপ্লিকেট গার্ড।
  একই কৌশল — TypeScript সোর্স Node-এ কম্পাইল করে ফিক্সচার চেক।
*/
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "node_modules", ".cache", "recurrence-check");
fs.rmSync(outDir, { recursive: true, force: true });

execFileSync(
  process.execPath,
  [
    require.resolve("typescript/bin/tsc"),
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
  addDays,
  addMonthsClamped,
  dueLabel,
  dueTemplates,
  frequencyLabel,
  isDue,
  nextOccurrence,
  pendingTemplates,
  rollForward,
} = require(path.join(outDir, "recurrence.js"));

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

const template = (over = {}) => ({
  id: "tpl-1",
  name: "বাজার",
  emoji: "🛒",
  type: "expense",
  amount: 500,
  category: "বাজার",
  account: "ক্যাশ",
  note: "",
  uses: 0,
  createdAt: 0,
  ...over,
});

const tx = (date, templateId) => ({
  id: `${date}-${templateId}`,
  date,
  templateId,
  type: "expense",
  amount: 500,
  category: "বাজার",
  account: "ক্যাশ",
  note: "",
  createdAt: 0,
});

check("সাধারণ তারিখ যোগ", () => {
  assert.equal(addDays("2026-01-31", 1), "2026-02-01");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2024-02-28", 1), "2024-02-29");
  assert.equal(addDays("2026-02-28", 1), "2026-03-01");
});

check("মাসিক: ৩১ জানুয়ারি → ২৮ ফেব্রুয়ারি → ৩১ মার্চ", () => {
  assert.equal(addMonthsClamped("2026-01-31", 1, 31), "2026-02-28");
  assert.equal(nextOccurrence("monthly", "2026-01-31", 31), "2026-02-28");
  assert.equal(nextOccurrence("monthly", "2026-02-28", 31), "2026-03-31");
  assert.equal(nextOccurrence("monthly", "2026-03-31", 31), "2026-04-30");
  assert.equal(nextOccurrence("monthly", "2026-04-30", 31), "2026-05-31");
});

check("লিপ ইয়ার: ৩১ জানুয়ারি ২০২৪ → ২৯ ফেব্রুয়ারি", () => {
  assert.equal(nextOccurrence("monthly", "2024-01-31", 31), "2024-02-29");
  assert.equal(nextOccurrence("monthly", "2024-02-29", 31), "2024-03-31");
});

check("বছর পার: ৩১ ডিসেম্বর → ৩১ জানুয়ারি", () => {
  assert.equal(nextOccurrence("monthly", "2026-12-31", 31), "2027-01-31");
});

check("দৈনিক ও সাপ্তাহিক", () => {
  assert.equal(nextOccurrence("daily", "2026-02-28"), "2026-03-01");
  assert.equal(nextOccurrence("weekly", "2026-02-28"), "2026-03-07");
});

check("rollForward: মিস হওয়া কিস্তি সামনে আনে", () => {
  assert.equal(rollForward("monthly", "2026-01-31", "2026-03-05", 31), "2026-03-31");
  assert.equal(rollForward("monthly", "2026-02-28", "2026-03-05", 31), "2026-03-31");
  assert.equal(rollForward("daily", "2026-01-01", "2026-03-05"), "2026-03-06");
  assert.equal(rollForward("weekly", "2026-01-01", "2026-01-10"), "2026-01-15");
  assert.equal(rollForward("monthly", "2026-05-10", "2026-03-05", 10), "2026-05-10");
});

check("অসম্ভব পুরোনো due: লুপে আটকে যায় না", () => {
  const next = rollForward("monthly", "1970-01-31", "2026-03-05", 31);
  assert.ok(next > "2026-03-05", `next=${next}`);
});

check("isDue: শুধু frequency + nextDue থাকলে", () => {
  assert.equal(isDue(template({ frequency: "monthly", nextDue: "2026-03-05" }), "2026-03-05"), true);
  assert.equal(isDue(template({ frequency: "monthly", nextDue: "2026-03-06" }), "2026-03-05"), false);
  assert.equal(isDue(template({ nextDue: "2026-03-01" }), "2026-03-05"), false);
  assert.equal(isDue(template({ frequency: "monthly" }), "2026-03-05"), false);
});

check("dueTemplates: পুরোনো আগে, ভবিষ্যৎ বাদ", () => {
  const list = [
    template({ id: "b", name: "খ", frequency: "weekly", nextDue: "2026-03-01" }),
    template({ id: "a", name: "ক", frequency: "daily", nextDue: "2026-02-28" }),
    template({ id: "c", name: "গ", frequency: "monthly", nextDue: "2026-03-09" }),
    template({ id: "d", name: "ঘ" }),
  ];
  assert.deepEqual(
    dueTemplates(list, "2026-03-05").map((t) => t.id),
    ["a", "b"],
  );
});

check("pendingTemplates: আজ যোগ করা বাদ", () => {
  const list = [
    template({ id: "a", frequency: "daily", nextDue: "2026-03-05" }),
    template({ id: "b", frequency: "weekly", nextDue: "2026-03-01" }),
  ];
  const txs = [tx("2026-03-01", "a"), tx("2026-03-05", "b")];
  assert.deepEqual(
    pendingTemplates(list, txs, "2026-03-05").map((t) => t.id),
    ["a"],
  );
  assert.deepEqual(
    pendingTemplates(list, [tx("2026-03-05", "a"), tx("2026-03-05", "b")], "2026-03-05").map(
      (t) => t.id,
    ),
    [],
  );
});

check("বাংলা লেবেল", () => {
  assert.equal(frequencyLabel("daily"), "প্রতিদিন");
  assert.equal(frequencyLabel("monthly"), "প্রতি মাসে");
  assert.equal(frequencyLabel(undefined), "একবার");
  assert.equal(dueLabel("2026-03-05", "2026-03-05", true), "আজ");
  assert.equal(dueLabel("2026-03-04", "2026-03-05", true), "গতকাল");
  assert.equal(dueLabel("2026-03-02", "2026-03-05", true), "৩ দিন আগে");
  assert.equal(dueLabel("2026-03-02", "2026-03-05", false), "3 দিন আগে");
});

if (failures.length) {
  console.error(`\n${failures.length}টি চেক ব্যর্থ`);
  process.exit(1);
}
console.log("\n✅ সব পুনরাবৃত্তি চেক পাস");
