import type { Template, TemplateFrequency, Transaction } from "./types";
import { daysInMonth } from "./utils";

/* ─────────────────────────────────────────────────────────────
   পুনরাবৃত্তির তারিখ — শুধুই হিসাব, কোনো UI নির্ভরতা নেই।

   নীতি:
   • সব তারিখ "YYYY-MM-DD" (স্থানীয়) — UTC দিয়ে দিন-গণনা করি,
     যাতে timezone বদলে একদিন সরে না যায়।
   • মাসিক পুনরাবৃত্তিতে মূল দিন (anchor) ধরে রাখি: ৩১ জানুয়ারি →
     ২৮ ফেব্রুয়ারি → ৩১ মার্চ (ফেব্রুয়ারিতে ২৮ হলেও ৩১ হারায় না)।
   ───────────────────────────────────────────────────────────── */

const MONTHLY_LOOP_CAP = 1200; // ১০০ বছর — তার বেশি পুরোনো due হলে fallback

const FREQUENCY_LABEL: Record<TemplateFrequency, string> = {
  daily: "প্রতিদিন",
  weekly: "প্রতি সপ্তাহে",
  monthly: "প্রতি মাসে",
};

export function frequencyLabel(frequency?: TemplateFrequency): string {
  return frequency ? FREQUENCY_LABEL[frequency] : "একবার";
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function parseDate(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split("-").map(Number);
  return {
    y: Number.isFinite(y) ? y : 1970,
    m: Number.isFinite(m) ? Math.min(12, Math.max(1, m)) : 1,
    d: Number.isFinite(d) ? Math.min(31, Math.max(1, d)) : 1,
  };
}

function dayNumber(iso: string): number {
  const { y, m, d } = parseDate(iso);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

export function addDays(iso: string, days: number): string {
  const { y, m, d } = parseDate(iso);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** মাস যোগ করে দিন anchor-এ clamp — ৩১ জানুয়ারি + ১ মাস = ২৮/২৯ ফেব্রুয়ারি */
export function addMonthsClamped(iso: string, months: number, anchorDay?: number): string {
  const { y, m, d } = parseDate(iso);
  const anchor = anchorDay ?? d;
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const ym = `${ny}-${pad2(nm + 1)}`;
  const day = Math.min(Math.max(1, anchor), daysInMonth(ym));
  return `${ym}-${pad2(day)}`;
}

/** পরের কিস্তির তারিখ (anchor না দিলে বর্তমান তারিখের দিনই anchor) */
export function nextOccurrence(
  frequency: TemplateFrequency,
  fromISO: string,
  anchorDay?: number,
): string {
  switch (frequency) {
    case "daily":
      return addDays(fromISO, 1);
    case "weekly":
      return addDays(fromISO, 7);
    case "monthly":
      return addMonthsClamped(fromISO, 1, anchorDay);
  }
}

/**
 * due তারিখ (আজ বা অতীত) থেকে সামনের প্রথম কিস্তি — আজকের পরে।
 * `due` ভবিষ্যতে হলে সেটাই ফেরে।
 */
export function rollForward(
  frequency: TemplateFrequency,
  dueISO: string,
  todayISO: string,
  anchorDay?: number,
): string {
  if (dueISO > todayISO) return dueISO;
  const anchor = anchorDay ?? parseDate(dueISO).d;

  if (frequency === "daily") return addDays(todayISO, 1);
  if (frequency === "weekly") {
    const diff = dayNumber(todayISO) - dayNumber(dueISO);
    const weeks = Math.floor(diff / 7) + 1;
    return addDays(dueISO, weeks * 7);
  }

  let next = dueISO;
  for (let i = 0; i < MONTHLY_LOOP_CAP; i++) {
    next = addMonthsClamped(next, 1, anchor);
    if (next > todayISO) return next;
  }
  // অসম্ভব পুরোনো due — আজ থেকে সামনের মাসে clamp
  return addMonthsClamped(todayISO, 1, anchor);
}

/** এই টেমপ্লেট আজ (বা তার আগে) দেওয়ার কথা? */
export function isDue(template: Template, todayISO: string): boolean {
  return Boolean(template.frequency && template.nextDue && template.nextDue <= todayISO);
}

/** আজ দেওয়ার কথা — আগের মিস হওয়া কিস্তিওসহ, সবচেয়ে পুরোনো আগে */
export function dueTemplates(templates: Template[], todayISO: string): Template[] {
  return templates
    .filter((t) => isDue(t, todayISO))
    .sort((a, b) =>
      (a.nextDue || "").localeCompare(b.nextDue || "") || a.name.localeCompare(b.name),
    );
}

/** আজ ইতিমধ্যে এই টেমপ্লেট থেকে লেনদেন হয়েছে? (ডুপ্লিকেট গার্ড) */
export function addedToday(
  templateId: string,
  transactions: Transaction[],
  todayISO: string,
): boolean {
  return transactions.some((t) => t.templateId === templateId && t.date === todayISO);
}

/** আজকের জন্য বাকি থাকা due টেমপ্লেট — ইতিমধ্যে যোগ করা বাদ */
export function pendingTemplates(
  templates: Template[],
  transactions: Transaction[],
  todayISO: string,
): Template[] {
  return dueTemplates(templates, todayISO).filter(
    (t) => !addedToday(t.id, transactions, todayISO),
  );
}

/** "আজ", "গতকাল", "৩ দিন আগে" — due ব্যাজে দেখানোর জন্য */
export function dueLabel(dueISO: string, todayISO: string, bengali: boolean): string {
  const diff = dayNumber(todayISO) - dayNumber(dueISO);
  const num = (n: number) => (bengali ? toBn(n) : String(n));
  if (diff <= 0) return "আজ";
  if (diff === 1) return "গতকাল";
  return `${num(diff)} দিন আগে`;
}

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
function toBn(n: number): string {
  return String(n).replace(/\d/g, (d) => BN_DIGITS[Number(d)]);
}
