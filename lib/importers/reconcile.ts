/* ─────────────────────────────────────────────────────────────
   পারফেক্ট ম্যাচ — ফোল্ডার/সাব-ফোল্ডার/ইভেন্টভিত্তিক হিসাব মিলানো
   ───────────────────────────────────────────────────────────── */

import type { ImportKind, ParsedRow } from "./types";

export interface ReconcileNode {
  key: string;
  label: string;
  amount: number;
  count: number;
  children: ReconcileNode[];
}

export interface UnmatchedLine {
  id: string;
  text: string;
  amount: number | null;
}

export interface ReconcileReport {
  /** নির্বাচিত রো থেকে বানানো ট্রি: ফোল্ডার → সাব-ফোল্ডার → ইভেন্ট → লেনদেন */
  tree: ReconcileNode[];
  /** মূল ট্রির সাব-টোটালের যোগফল */
  subtotalSum: number;
  /** যাচাইয়ের জন্য নেওয়া মোট */
  total: number;
  declaredTotal: number | null;
  declaredOk: boolean;
  /** শনাক্ত করা মোট − PDF-এ লেখা মোট */
  difference: number | null;
  /** টাকা আছে কিন্তু কোনো রো তৈরি হয়নি — এমন লাইন */
  unmatchedLines: UnmatchedLine[];
  /** তিন-way মিল: সাব-টোটাল = শনাক্ত মোট = PDF মোট, এবং কোনো অপড়া লাইন নেই */
  perfect: boolean;
  byKind: Record<ImportKind, number>;
}

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function ascii(text: string): string {
  return text
    .replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)))
    .replace(/[ى]+/g, "")
    .trim();
}

function norm(text: string): string {
  return ascii(text).toLowerCase().replace(/\s+/g, " ").trim();
}

/** লাইনের প্রথম/শেষ অঙ্ক — তারিখ এড়িয়ে */
function lineAmount(line: string): number | null {
  const cleaned = ascii(line)
    .replace(/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g, " ")
    .replace(/,/g, " ");
  const matches = [...cleaned.matchAll(/\d+(?:\.\d{1,2})?/g)]
    .map((m) => Number(m[0]))
    .filter((n) => Number.isFinite(n) && n > 0);
  return matches.length ? round2(matches[matches.length - 1]) : null;
}

function isSummaryLine(line: string): boolean {
  const compact = norm(line);
  if (!compact) return true;
  if (/page\s*\d|পৃষ্ঠা|copyright|all\s*rights/i.test(compact)) return true;
  return /^(?:মো|মোট|টোটাল|সর্বমোট|সাব-?টোটাল|grand\s*total|sub\s*total|total|balance|closed\s*balance)/i.test(compact);
}

function lineAlreadyParsed(line: string, amount: number | null, rows: ParsedRow[]): boolean {
  const ln = norm(line);
  if (ln.length < 4) return true;
  for (const row of rows) {
    const rn = norm(row.raw || row.description);
    if (rn === ln || rn.includes(ln) || ln.includes(rn)) return true;
    if (amount != null && Math.abs(row.amount - amount) < 0.01) {
      const head = ln.slice(0, 10);
      if (head.length >= 5 && rn.includes(head)) return true;
    }
  }
  return false;
}

/** টেক্সট থেকে টাকা থাকা কিন্তু কোনো রোয় না রূপান্তরিত হওয়া লাইন বের করে */
export function findUnmatchedLines(text: string | undefined, rows: ParsedRow[]): UnmatchedLine[] {
  if (!text) return [];
  const out: UnmatchedLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = String(raw || "").trim();
    if (line.length < 6 || isSummaryLine(line)) continue;
    const amount = lineAmount(line);
    if (amount == null || lineAlreadyParsed(line, amount, rows)) continue;
    out.push({ id: `u-${out.length + 1}`, text: line.slice(0, 300), amount });
    if (out.length >= 40) break;
  }
  return out;
}

function leaf(row: ParsedRow, index: number): ReconcileNode {
  return {
    key: `r-${row.id || index}`,
    label: row.description || row.category || "লেনদেন",
    amount: round2(row.amount),
    count: 1,
    children: [],
  };
}

function groupRows(rows: ParsedRow[]): ReconcileNode[] {
  const folders = new Map<string, ParsedRow[]>();
  for (const row of rows) {
    const key = row.folder?.trim() || "সাধারণ";
    const list = folders.get(key) || [];
    list.push(row);
    folders.set(key, list);
  }

  return [...folders.entries()].map(([folder, folderRows]) => {
    const subFolders = new Map<string, ParsedRow[]>();
    for (const row of folderRows) {
      const key = row.subFolder?.trim() || "";
      const list = subFolders.get(key) || [];
      list.push(row);
      subFolders.set(key, list);
    }

    const children = [...subFolders.entries()].map(([sub, subRows]) => {
      if (!sub) {
        return {
          key: `f-${folder}-loose`,
          label: "সরাসরি লেনদেন",
          amount: round2(subRows.reduce((s, r) => s + r.amount, 0)),
          count: subRows.length,
          children: subRows.map(leaf),
        };
      }

      const events = new Map<string, ParsedRow[]>();
      for (const row of subRows) {
        const key = row.event?.trim() || "";
        const list = events.get(key) || [];
        list.push(row);
        events.set(key, list);
      }

      return {
        key: `sf-${folder}-${sub}`,
        label: sub,
        amount: round2(subRows.reduce((s, r) => s + r.amount, 0)),
        count: subRows.length,
        children: [...events.entries()].map(([event, eventRows]) => ({
          key: `ev-${folder}-${sub}-${event || "none"}`,
          label: event || "সাধারণ",
          amount: round2(eventRows.reduce((s, r) => s + r.amount, 0)),
          count: eventRows.length,
          children: eventRows.map(leaf),
        })),
      };
    });

    return {
      key: `fd-${folder}`,
      label: folder,
      amount: round2(folderRows.reduce((s, r) => s + r.amount, 0)),
      count: folderRows.length,
      children,
    };
  });
}

/**
 * @param includeAllKinds true হলে আয়/দেনা-পাওনাও মোটে যোগ হয় (ব্যবহারকারীর অপশন)।
 *                       false (ডিফল্ট) হলে শুধু expense — বর্তমান আচরণ।  
 */
export function buildReconcileReport(
  rows: ParsedRow[],
  declaredTotals: number[],
  sourceText: string | undefined,
  includeAllKinds: boolean,
): ReconcileReport {
  const selected = rows.filter((r) => r.selected);
  const counted = includeAllKinds ? selected : selected.filter((r) => r.kind === "expense");
  const total = round2(counted.reduce((s, r) => s + r.amount, 0));
  const tree = groupRows(counted);
  const subtotalSum = round2(tree.reduce((s, n) => s + n.amount, 0));
  const totals = declaredTotals.map(round2);
  const declaredTotal = totals.length ? totals[0] : null;
  const declaredOk = totals.length === 0 || totals.every((v) => Math.abs(v - total) < 0.5);
  const unmatchedLines = findUnmatchedLines(sourceText, selected);

  const byKind: Record<ImportKind, number> = { expense: 0, income: 0, debt: 0 };
  for (const row of selected) byKind[row.kind] = round2(byKind[row.kind] + row.amount);

  return {
    tree,
    subtotalSum,
    total,
    declaredTotal,
    declaredOk,
    difference: declaredTotal != null ? round2(total - declaredTotal) : null,
    unmatchedLines,
    perfect:
      declaredTotal != null &&
      declaredOk &&
      Math.abs(subtotalSum - total) < 0.01 &&
      unmatchedLines.length === 0,
    byKind,
  };
}
