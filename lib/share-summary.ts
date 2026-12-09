import type { Category, Settings, Transaction } from "./types";
import { categoryStats, inMonth, totals } from "./stats";
import {
  budgetStatus,
  categoryDeltas,
  dailyAverage,
  monthEndProjection,
} from "./insights";
import { currentMonth, digits, formatMoney, monthLabel, todayISO } from "./utils";

/* মাসিক সারাংশ — শুধু টেক্সট তৈরি করে, তাই সহজে টেস্ট করা যায়। */

export interface MonthlySummaryInput {
  transactions: Transaction[];
  categories: Category[];
  settings: Settings;
  month?: string;
  today?: string;
}

export function buildMonthlySummary({
  transactions,
  categories,
  settings,
  month = currentMonth(),
  today = todayISO(),
}: MonthlySummaryInput): string {
  const bengali = settings.bengaliNumerals;
  const money = (amount: number) =>
    formatMoney(amount, { currency: settings.currency, bengali });
  const label = monthLabel(month, bengali);
  const monthTx = transactions.filter((t) => inMonth(t, month));

  if (!monthTx.length) {
    return [
      `📊 হিসাব — ${label}`,
      "",
      "এই মাসে এখনো কোনো লেনদেন যোগ হয়নি।",
      "",
      "— হিসাব অ্যাপ",
    ].join("\n");
  }

  const sum = totals(monthTx);
  const daily = dailyAverage(transactions, month, today);
  const projection = monthEndProjection(transactions, month, today);
  const deltas = categoryDeltas(transactions, month, "expense", 2);
  const top = categoryStats(monthTx, categories, "expense").slice(0, 3);

  const lines: string[] = [
    `📊 হিসাব — ${label}`,
    "",
    `আয়: ${money(sum.income)}`,
    `ব্যয়: ${money(sum.expense)}`,
    `${sum.net >= 0 ? "উদ্বৃত্ত" : "ঘাটতি"}: ${money(Math.abs(sum.net))}`,
  ];

  if (daily.days > 0) {
    lines.push("", `দৈনিক গড় খরচ: ${money(daily.average)}`);
  }
  if (projection.daysElapsed > 0) {
    lines.push(`মাস শেষে অনুমান: ${money(projection.projectedExpense)}`);
  }

  const budget = settings.monthlyBudget;
  if (budget > 0) {
    const state = budgetStatus(sum.expense, budget, month, today);
    lines.push("", `বাজেট: ${money(budget)}`);
    if (state.remaining > 0) {
      lines.push(
        `${digits(Math.round(state.usedPct), bengali)}% ব্যবহৃত · বাকি ${money(state.remaining)}`,
      );
      if (state.daysRemaining > 0 && state.dailyLeft > 0) {
        lines.push(
          `দিনে ${money(state.dailyLeft)} · ${digits(state.daysRemaining, bengali)} দিন বাকি`,
        );
      }
    } else if (state.remaining < 0) {
      lines.push(`বাজেট ছাড়িয়েছে ${money(-state.remaining)}`);
    } else {
      lines.push("বাজেট শেষ · আর খরচ করলে সীমা ছাড়াবে");
    }
  }

  if (top.length) {
    lines.push(
      "",
      `শীর্ষ খাত: ${top
        .map((c) => `${c.name} (${money(c.amount)})`)
        .join(", ")}`,
    );
  }

  const increased = deltas.increased[0];
  const decreased = deltas.decreased[0];
  if (increased || decreased) {
    lines.push("");
    if (increased) {
      lines.push(`বেড়েছে: ${increased.name} +${money(increased.delta)}`);
    }
    if (decreased) {
      lines.push(`কমেছে: ${decreased.name} −${money(Math.abs(decreased.delta))}`);
    }
  }

  lines.push("", "— হিসাব অ্যাপ");
  return lines.join("\n");
}
