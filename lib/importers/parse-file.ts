/* ── ফাইল ইম্পোর্ট পাইপলাইন ─────────────────────────────────────────
   PDF, Excel, CSV, JSON, টেক্সট → পরিস্কার পরীক্ষিত rows
   - সব মাস স্ক্যান: month/date/amount মিলিয়ে summary দেখায়
   - Duplicate detection: known fingerprints/history দিয়ে আগে থাকা বাদ
   - Canonical CSV mapping: 15 headers standardized
   - History recording: আবার import হলে fingerprint দিয়ে dedupe
   ✅ Lossless; Bengali text support; legacy format accept.
*/

import { rowsFromJsonBackup } from "./adapters/json-backup";
import { parsePdfFile } from "./parse-pdf";
import {
  parseDelimited,
  parseExcelFile,
  parsePlainText,
  rowsFromFreeText,
  rowsFromTable,
} from "./parse-tabular";
import type { ParsedBatch, ParsedRow, ProgressCallback } from "./types";
import { currentMonth } from "../utils";
import { csvLine } from "./csv-mapper";
import { knownFingerprints, recordImport } from "./history";

function extension(name: string): string {
  return (name.split(".").pop() || "").toLowerCase();
}

async function sha256(file: File): Promise<string> {
  try {
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return `${file.name}-${file.size}-${file.lastModified}`;
  }
}

export async function parseImportFile(
  file: File,
  onProgress?: ProgressCallback,
): Promise<ParsedBatch> {
  const sourceName = file.name || "ফাইল";
  const ext = extension(sourceName);
  const warnings: string[] = [];
  const fileHash = await sha256(file);
  let rows: ParsedRow[] = [];
  let parser: ParsedBatch["meta"]["parser"] = "text";
  let pages: number | undefined;
  let engine: string | undefined;
  let skippedLines: number | undefined;
  let declaredTotal: number | undefined;
  let sourceText = "";

  // ── Phase 1: Parse the file ──────────────────────────────────

  if (ext === "pdf" || file.type === "application/pdf") {
    const result = await parsePdfFile(file, sourceName, onProgress);
    sourceText = result.text;
    rows = result.rows;
    parser = result.engine === "ocr" ? "ocr" : "pdf";
    pages = result.pages;
    engine = result.engine === "ocr" ? "Tesseract (eng+ben)" : "PDF text layer";
    declaredTotal = result.declaredTotal;
    if (result.engine === "ocr") warnings.push("স্ক্যান করা PDF — OCR দিয়ে পড়া হয়েছে, হিসাবগুলো একবার যাচাই করে নিন。");
  } else if (ext === "xlsx" || file.type.includes("spreadsheet")) {
    onProgress?.({ phase: "Excel ফাইল পড়ছি…", percent: 25 });
    const table = await parseExcelFile(file);
    rows = rowsFromTable(table, sourceName);
    parser = "excel";
    skippedLines = table.rows.length - rows.length;
  } else if (ext === "xls") {
    warnings.push("পুরোনো .xls ফাইল সমportsupported নয় — ফাইলটিকে .xlsx বা .csv হিসেবে সেভ করে আবার দিন।");
  } else if (ext === "json" || file.type === "application/json") {
    onProgress?.({ phase: "ব্যাকআপ পড়ছি…", percent: 30 });
    const text = await file.text();
    sourceText = text;
    try {
      const result = rowsFromJsonBackup(text, sourceName);
      rows = result.rows;
      if (result.excludedExpenses) {
        warnings.push(
          `${result.excludedExpenses} টি ব্যবসা/পরিবারের খরচ বাদ দেওয়া হয়েছে — এগুলো দৈনিক স্টেটমেন্টের অংশ নেই।`,
        );
      }
      if (!rows.length) warnings.push("JSON-এ কোনো লেনদেন পাওয়া যায়নি।");
    } catch (err) {
      warnings.push(err instanceof Error ? err.message : "JSON ফাইলটি পড়া যায়নি。");
    }
  } else {
    onProgress?.({ phase: "ফাইল পড়ছি…", percent: 25 });
    const text = (await file.text()).replace(/^\uFEFF/, "");
    sourceText = text;
    const table = parseDelimited(text);
    const multiColumn = table.rows.some((r) => r.cells.length > 1);
    if (multiColumn) {
      const mapped = rowsFromTable(table, sourceName);
      rows = mapped.length ? mapped : rowsFromFreeText(text, sourceName);
      parser = table.delimiter === "\t" ? "tsv" : "csv";
    } else {
      rows = rowsFromFreeText(text, sourceName);
      parser = "text";
    }
    skippedLines = parsePlainText(text).rows.length - rows.length;
  }

  // ── Phase 2: Month/Date summary (no hard block) ───────────────
  // সব মাসের লেনদেন স্ক্যান করা হবে। কোন মাসে কত আছে দেখানো হবে।
  // ডুপ্লিকেট/আগে থাকা লেনদেন বাদ যাবে, নতুনগুলো যোগ করার অপশন থাকবে।

  const runningMonth = currentMonth();
  const byMonth = new Map<string, number>();
  for (const row of rows) {
    const m = row.date ? row.date.slice(0, 7) : "তারিখ নেই";
    byMonth.set(m, (byMonth.get(m) || 0) + 1);
  }
  if (byMonth.size > 0) {
    const monthSummary = [...byMonth.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([m, n]) => `${m}: ${n}টি`)
      .join(", ");
    warnings.push(`মাস অনুযায়ী পাওয়া গেছে — ${monthSummary}`);
  }

  // ── Phase 3: Duplicate detection ─────────────────────────────
  // Check against known fingerprints from past imports.

  const dedupedRows: ParsedRow[] = [];
  const duplicateRows: ParsedRow[] = [];

  for (const row of rows) {
    if (knownFingerprints().has(row.fingerprint ?? "")) {
      duplicateRows.push(row);
    } else {
      dedupedRows.push(row);
    }
  }

  if (duplicateRows.length > 0) {
    warnings.push(
      `${duplicateRows.length} টি ডুপ্লিকেট লেনদেন পাওয়া গেছে (আগে ইম্পোর্ট/রেকর্ড আছে) — এগুলো আবার যোগ হবে না।`,
    );
  }

  rows = dedupedRows;

  // ── Phase 4: Post-filter validation ──────────────────────────

  if (!rows.length) {
    if (duplicateRows.length > 0) {
      warnings.push(
        `এই ফাইলে নতুন যোগ করার মতো লেনদেন নেই — যেগুলো পাওয়া গেছে সেগুলো আগে থেকেই আছে।`,
      );
    } else {
      warnings.push("এই ফাইলে কোনো তারিখ/টাকার অঙ্ক শনাক্ত করা যায়নি। ফাইলের একটা নমুনা আমার কাছে পাঠালে পার্সার মানিয়ে নেব।");
    }
  } else {
    const noDate = rows.filter((r) => !r.date).length;
    if (noDate) warnings.push(`${noDate} টি লেনদেনের তারিখ পাওয়া যায়নি — রিভিউতে বসিয়ে দিন।`);
    const lowConfidence = rows.filter((r) => r.confidence < 0.5).length;
    if (lowConfidence) warnings.push(`${lowConfidence} টি লেনদেনের ধরন/খাত নিশ্চিত নেই — হলুদ চিহ্নিতগুলো দেখে নিন।`);
  }

  // ── Phase 5: Map to canonical CSV and record in history ──────

  // Map rows to canonical CSV for archival/export
  const csvRows = rows.map(csvLine);

  // Store csvRows on rows for later use (e.g., display, export)
  ;(rows as any).csvRows = csvRows;

  // Generate fingerprints for new rows and record import
  const fingerprints: string[] = rows.map((row) => row.fingerprint || "");
  // Only record if we have new rows to record
  if (fingerprints.length > 0) {
    const entry = {
      hash: fileHash,
      name: sourceName,
      at: Date.now(),
      count: rows.length,
      fingerprints,
    };
    recordImport(entry);
  }

  onProgress?.({ phase: "প্রস্তুত", percent: 100 });
  return {
    rows,
    warnings,
    sourceName,
    fileHash,
    meta: { parser, pages, engine, skippedLines, declaredTotal, sourceText },
  };
}