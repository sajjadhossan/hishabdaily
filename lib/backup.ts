import { DEFAULT_SETTINGS, csvEscape, isoDate } from "./utils";
import { DATA_VERSION, type AppData, type Settings, type Transaction } from "./types";

export interface BackupFile {
  app: "hishab";
  version: number;
  exportedAt: string;
  user: { name: string; email: string };
  data: {
    transactions: AppData["transactions"];
    templates: AppData["templates"];
    contacts: AppData["contacts"];
    debts: AppData["debts"];
    folders: AppData["folders"];
    trash: AppData["trash"];
  };
  settings: Settings;
}

export function buildBackup(
  data: AppData,
  user: { name: string; email: string },
): BackupFile {
  return {
    app: "hishab",
    version: DATA_VERSION,
    exportedAt: new Date().toISOString(),
    user: { name: user.name, email: user.email },
    data: {
      transactions: data.transactions,
      templates: data.templates,
      contacts: data.contacts,
      debts: data.debts,
      folders: data.folders || [],
      trash: data.trash || [],
    },
    settings: data.settings,
  };
}

export function backupFileName(_userName = "user"): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 16);
  return `hishab-backup-${stamp}.json`;
}

export function parseBackup(text: string): Partial<AppData> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("ফাইলটি সঠিক JSON ব্যাকআপ নয়।");
  }
  const obj = raw as Partial<BackupFile> & Partial<AppData>;
  const source = (obj.data || obj) as Partial<AppData>;
  if (!source || (!Array.isArray(source.transactions) && !Array.isArray(source.contacts))) {
    throw new Error("এই ফাইলে হিসাবের ডেটা পাওয়া যায়নি।");
  }
  const clean = <T extends { id: string }>(rows: T[] | undefined): T[] =>
    (rows || []).filter((r) => r && typeof r === "object" && typeof r.id === "string");

  return {
    transactions: clean(source.transactions),
    templates: clean(source.templates),
    contacts: clean(source.contacts),
    debts: clean(source.debts),
    // পুরনো ব্যাকআপে এই দুটি ছিল না — সেক্ষেত্রে খালি তালিকা ধরি
    folders: clean(source.folders),
    trash: clean(source.trash),
    settings: { ...DEFAULT_SETTINGS, ...(source.settings || obj.settings || {}) },
  };
}

/** Canonical CSV — round-trip safe. Includes IDs/serial/order so re-import preserves totals and identity. */
export const TRANSACTION_CSV_COLUMNS = [
  "serial",
  "id",
  "date",
  "type",
  "category",
  "amount",
  "account",
  "title",
  "note",
  "quantity",
  "unit",
  "familyMember",
  "templateId",
  "createdAt",
  "updatedAt",
] as const;

export type TransactionCsvColumn = (typeof TRANSACTION_CSV_COLUMNS)[number];

export function transactionsToCsv(transactions: Transaction[], _settings?: Settings): string {
  const rows = [...transactions].sort((a, b) => {
    const d = a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    if (d) return d;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
  const header = [...TRANSACTION_CSV_COLUMNS];
  const body = rows.map((t, i) => [
    t.serial ?? i + 1,
    t.id || "",
    t.date || "",
    t.type === "income" ? "income" : "expense",
    t.category || "",
    Number(t.amount || 0),
    t.account || "",
    t.title || "",
    t.note || "",
    t.quantity ?? "",
    t.unit || "",
    t.familyMember || "",
    t.templateId || "",
    t.createdAt ?? "",
    t.updatedAt ?? "",
  ]);
  const csv = [header, ...body].map((r) => r.map(csvEscape).join(",")).join("\n");
  return "\uFEFF" + csv;
}

export function csvFileName(): string {
  return `hishab-transactions-${isoDate()}.csv`;
}
