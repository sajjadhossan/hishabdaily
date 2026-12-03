#!/usr/bin/env node
/*
  Phase 5 যাচাই: নতুন ব্যাকআপ ফিল্ড সংরক্ষণ + পুরোনো ব্যাকআপ রিস্টোর।
*/
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "node_modules", ".cache", "backup-check");
fs.rmSync(outDir, { recursive: true, force: true });

execFileSync(
  process.execPath,
  [
    require.resolve("typescript/bin/tsc"),
    "lib/backup.ts",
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

const { buildBackup, parseBackup } = require(path.join(outDir, "backup.js"));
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

const settings = {
  ...DEFAULT_SETTINGS,
  monthlyBudget: 25000,
  currency: "৳",
};

const template = {
  id: "tpl-1",
  name: "বাসা ভাড়া",
  emoji: "🏠",
  type: "expense",
  amount: 12000,
  category: "বাসা ভাড়া",
  account: "ব্যাংক",
  note: "প্রতি মাসের ৩১ তারিখে",
  frequency: "monthly",
  nextDue: "2026-03-31",
  dueDay: 31,
  uses: 4,
  lastUsed: 1772000000000,
  createdAt: 1771000000000,
};

const data = {
  transactions: [],
  templates: [template],
  contacts: [],
  debts: [],
  folders: [],
  trash: [],
  settings,
};

check("নতুন ব্যাকআপ: frequency/nextDue/dueDay অক্ষত", () => {
  const backup = buildBackup(data, { name: "রহিম", email: "r@example.com" });
  const restored = parseBackup(JSON.stringify(backup));
  const tpl = restored.templates[0];
  assert.equal(tpl.frequency, "monthly");
  assert.equal(tpl.nextDue, "2026-03-31");
  assert.equal(tpl.dueDay, 31);
  assert.equal(tpl.uses, 4);
  assert.equal(tpl.lastUsed, template.lastUsed);
  assert.equal(restored.settings.monthlyBudget, 25000);
});

check("পুরোনো ব্যাকআপ (frequency ছাড়া): আগের মতোই পড়া যায়", () => {
  const old = {
    app: "hishab",
    version: 1,
    exportedAt: "2025-01-01T00:00:00.000Z",
    user: { name: "পুরোনো", email: "old@example.com" },
    data: {
      transactions: [],
      templates: [
        {
          id: "old-tpl",
          name: "পুরোনো টেমপ্লেট",
          emoji: "🛒",
          type: "expense",
          amount: 500,
          category: "বাজার",
          account: "ক্যাশ",
          note: "",
          uses: 2,
          createdAt: 1700000000000,
        },
      ],
      contacts: [],
      debts: [],
    },
  };
  const restored = parseBackup(JSON.stringify(old));
  assert.equal(restored.templates.length, 1);
  assert.equal(restored.templates[0].name, "পুরোনো টেমপ্লেট");
  assert.equal(restored.templates[0].frequency, undefined);
  assert.deepEqual(restored.folders, []);
  assert.deepEqual(restored.trash, []);
  assert.equal(restored.settings.monthlyBudget, DEFAULT_SETTINGS.monthlyBudget);
});

check("ভাঙা ফাইল: পরিষ্কার বাংলা এরর", () => {
  assert.throws(() => parseBackup("{not json"), /সঠিক JSON ব্যাকআপ নয়/);
  assert.throws(() => parseBackup("{}"), /হিসাবের ডেটা পাওয়া যায়নি/);
});

check("অসম্পূর্ণ রো বাদ যায়, বাকি ডেটা থাকে", () => {
  const mixed = {
    data: {
      transactions: [
        { id: "ok", date: "2026-01-01", type: "expense", amount: 10, category: "খাবার" },
        null,
        { date: "2026-01-02", amount: 20 },
        "bad",
      ],
      templates: [],
      contacts: [],
      debts: [],
    },
  };
  const restored = parseBackup(JSON.stringify(mixed));
  assert.equal(restored.transactions.length, 1);
  assert.equal(restored.transactions[0].id, "ok");
});

if (failures.length) {
  console.error(`\n${failures.length}টি চেক ব্যর্থ`);
  process.exit(1);
}
console.log("\n✅ সব ব্যাকআপ চেক পাস");
