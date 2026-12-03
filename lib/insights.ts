import { totals } from "./stats";
import type { Transaction, TxType } from "./types";
import { addMonths, currentMonth, daysInMonth, monthKey, todayISO } from "./utils";

/* ─────────────────────────────────────────────────────────────
   ইনসাইট ইঞ্জিন — শুধুই হিসাব, কোনো UI/সার্ভার নির্ভরতা নেই।

   নীতি:
   • সব তারিখ ইতিমধ্যেই "YYYY-MM-DD" (স্থানীয়) — তাই Date-পার্সিং
     করে timezone-জনিত একদিন সরে যাওয়ার ঝুঁকি নেই।
   • শূন্য দিয়ে ভাগ করলে Infinity নয়, বরং `null`/`0` ফেরে।
   • মাসের ভেতরের দিন-সংখ্যা utils.daysInMonth থেকে নেওয়া হয়।
   ───────────────────────────────────────────────────────────── */

export interface MoneyTotals {
  income: number;
  expense: number;
  net: number;
}

export interface MonthComparison {
  month: string;
  previousMonth: string;
  current: MoneyTotals;
  previous: MoneyTotals;
  expenseDelta: number;
  /** শতকরা পরিবর্তন; আগের মাসে খরচ শূন্য হলে null */
  expenseChangePct: number | null;
  incomeDelta: number;
  incomeChangePct: number | null;
  netDelta: number;
}

export interface CategoryDelta {
  name: string;
  current: number;
  previous: number;
  delta: number;
  /** শতকরা পরিবর্তন; আগের মাসে ওই খাতে খরচ শূন্য হলে null */
  changePct: number | null;
}

export interface CategoryDeltaResult {
  increased: CategoryDelta[];
  decreased: CategoryDelta[];
}

export interface DailyAverage {
  total: number;
  /** হিসাবের দিন — চলতি মাসে আজ পর্যন্ত, আগের মাসে পুরো মাস */
  days: number;
  average: number;
}

export interface MonthProjection {
  income: number;
  expense: number;
  projectedIncome: number;
  projectedExpense: number;
  projectedNet: number;
  daysElapsed: number;
  daysTotal: number;
}

export type BudgetLevel = "none" | "ok" | "warn" | "over";

export interface BudgetStatus {
  budget: number;
  expense: number;
  /** ঋণাত্মক হলে বাজেট ছাড়িয়েছে */
  remaining: number;
  usedPct: number;
  level: BudgetLevel;
  /** মাসে আর কত দিন বাকি (চলতি/ভবিষ্যৎ মাসে), পুরোনো মাসে 0 */
  daysRemaining: number;
  /** বাকি দিনে প্রতিদিন কত খরচ করা যায়; বাজেট শেষ/ছাড়ালে 0 */
  dailyLeft: number;
}

function safeAmount(value: number): number {
  return Number.isFinite(value) ? Number(value) : 0;
}

function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

function filterMonth(transactions: Transaction[], month: string): Transaction[] {
  return transactions.filter((t) => monthKey(t.date) === month);
}

function sumCategory(transactions: Transaction[], type: TxType): Map<string, number> {
  const map = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== type) continue;
    const name = t.category || "অন্যান্য";
    map.set(name, (map.get(name) || 0) + safeAmount(t.amount));
  }
  return map;
}

function elapsedDays(month: string, today: string): number {
  const total = daysInMonth(month);
  const todayMonth = monthKey(today);
  if (month === todayMonth) {
    const day = Number(today.slice(8, 10));
    return Math.min(total, Math.max(1, Number.isFinite(day) ? day : 1));
  }
  return month < todayMonth ? total : 0;
}

/** এক মাসের মোট আয়/ব্যয় এবং আগের মাসের সাথে তুলনা */
export function monthComparison(
  transactions: Transaction[],
  month: string = currentMonth(),
): MonthComparison {
  const previousMonth = addMonths(month, -1);
  const current = totals(filterMonth(transactions, month));
  const previous = totals(filterMonth(transactions, previousMonth));
  return {
    month,
    previousMonth,
    current,
    previous,
    expenseDelta: current.expense - previous.expense,
    expenseChangePct: pctChange(current.expense, previous.expense),
    incomeDelta: current.income - previous.income,
    incomeChangePct: pctChange(current.income, previous.income),
    netDelta: current.net - previous.net,
  };
}

/** খাতভিত্তিক বৃদ্ধি/হ্রাস — ড্যাশবোর্ডে “কোথায় বাড়ল/কমল” দেখাতে */
export function categoryDeltas(
  transactions: Transaction[],
  month: string = currentMonth(),
  type: TxType = "expense",
  limit = 3,
): CategoryDeltaResult {
  const currentMap = sumCategory(filterMonth(transactions, month), type);
  const previousMap = sumCategory(filterMonth(transactions, addMonths(month, -1)), type);
  const names = new Set([...currentMap.keys(), ...previousMap.keys()]);
  const rows: CategoryDelta[] = [];
  for (const name of names) {
    const current = currentMap.get(name) || 0;
    const previous = previousMap.get(name) || 0;
    const delta = current - previous;
    if (delta === 0) continue;
    rows.push({ name, current, previous, delta, changePct: pctChange(current, previous) });
  }
  const safeLimit = Math.max(0, Math.floor(limit));
  const increased = rows
    .filter((r) => r.delta > 0)
    .sort((a, b) => b.delta - a.delta || a.name.localeCompare(b.name))
    .slice(0, safeLimit);
  const decreased = rows
    .filter((r) => r.delta < 0)
    .sort((a, b) => a.delta - b.delta || a.name.localeCompare(b.name))
    .slice(0, safeLimit);
  return { increased, decreased };
}

/** দৈনিক গড় খরচ — চলতি মাসে আজ পর্যন্ত, পুরোনো মাসে পুরো মাস ধরে */
export function dailyAverage(
  transactions: Transaction[],
  month: string = currentMonth(),
  today: string = todayISO(),
  type: TxType = "expense",
): DailyAverage {
  const days = elapsedDays(month, today);
  const total = filterMonth(transactions, month)
    .filter((t) => t.type === type)
    .reduce((sum, t) => sum + safeAmount(t.amount), 0);
  return { total, days, average: days > 0 ? total / days : 0 };
}

/** মাস-শেষের অনুমান — এ পর্যন্ত গড়ে চললে মাস শেষে কত দাঁড়াবে */
export function monthEndProjection(
  transactions: Transaction[],
  month: string = currentMonth(),
  today: string = todayISO(),
): MonthProjection {
  const daysTotal = daysInMonth(month);
  const daysElapsed = elapsedDays(month, today);
  const totalsNow = totals(filterMonth(transactions, month));
  const factor = daysElapsed > 0 ? daysTotal / daysElapsed : 0;
  const projectedIncome = totalsNow.income * factor;
  const projectedExpense = totalsNow.expense * factor;
  return {
    income: totalsNow.income,
    expense: totalsNow.expense,
    projectedIncome,
    projectedExpense,
    projectedNet: projectedIncome - projectedExpense,
    daysElapsed,
    daysTotal,
  };
}

/** বাজেটের অবস্থা — ৮০% সতর্কতা, ১০০% ছাড়ালে over */
export function budgetStatus(
  expense: number,
  budget: number,
  month: string = currentMonth(),
  today: string = todayISO(),
): BudgetStatus {
  const safeExpense = Math.max(0, safeAmount(expense));
  const safeBudget = Math.max(0, safeAmount(budget));
  const daysTotal = daysInMonth(month);
  const daysElapsed = elapsedDays(month, today);
  const daysRemaining = Math.max(0, daysTotal - daysElapsed);
  const remaining = safeBudget - safeExpense;
  const usedPct = safeBudget > 0 ? (safeExpense / safeBudget) * 100 : 0;
  const level: BudgetLevel =
    safeBudget <= 0
      ? "none"
      : safeExpense > safeBudget
        ? "over"
        : usedPct >= 80
          ? "warn"
          : "ok";
  return {
    budget: safeBudget,
    expense: safeExpense,
    remaining,
    usedPct,
    level,
    daysRemaining,
    dailyLeft: remaining > 0 && daysRemaining > 0 ? remaining / daysRemaining : 0,
  };
}
