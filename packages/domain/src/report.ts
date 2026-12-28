// Busca e relatórios sobre as despesas de uma pessoa. "Gasto" = a parte dela em cada despesa
// (não o que ela pagou: pagar a conta de todo mundo não é gastar sozinha). Pagamentos (acertos) não são gasto.
import { CATEGORIES, categoryOf, plainText, type CategoryId } from './category';
import type { DayKey } from './dates';
import type { ExpenseInput, ExpenseKind, ExpenseStatus } from './expense';

export interface ReportExpense extends Pick<ExpenseInput, 'groupId' | 'description' | 'notes' | 'amount' | 'currency' | 'date' | 'shares' | 'payers' | 'deleted' | 'category'> {
  kind?: ExpenseKind;
  status: ExpenseStatus;
}

/** Conta nos relatórios: despesa (não pagamento), não excluída, não recusada e que não está esperando aceite. */
export const countsAsSpending = (e: ReportExpense) => e.kind !== 'payment' && !e.deleted && e.status !== 'rejected' && e.status !== 'awaiting';

export const myShareOf = (e: Pick<ReportExpense, 'shares'>, me: string) => e.shares.find(s => s.id === me)?.amount ?? 0;

export interface SearchFilter {
  text?: string;
  categories?: CategoryId[];
  groupId?: string | null | 'any';   // 'any' (padrão) = todos; null = só fora de squads
  from?: DayKey;
  to?: DayKey;
  kind?: ExpenseKind | 'any';
  includeDeleted?: boolean;
}

/** Busca por palavras (todas precisam aparecer na descrição ou nas observações), sem acento e sem maiúsculas. */
export function matchesFilter(e: ReportExpense, f: SearchFilter): boolean {
  if (!f.includeDeleted && e.deleted) return false;
  if (f.kind && f.kind !== 'any' && (e.kind ?? 'expense') !== f.kind) return false;
  if (f.groupId !== undefined && f.groupId !== 'any' && e.groupId !== f.groupId) return false;
  if (f.from && e.date < f.from) return false;
  if (f.to && e.date > f.to) return false;
  if (f.categories?.length && !f.categories.includes(categoryOf(e.category).id)) return false;
  const words = plainText(f.text ?? '').split(' ').filter(Boolean);
  if (words.length) {
    const hay = plainText(`${e.description} ${e.notes}`);
    if (!words.every(w => hay.includes(w))) return false;
  }
  return true;
}

/** Primeiro e último dia do mês de uma data ("2026-12"). */
export function monthRange(month: string): { from: DayKey; to: DayKey } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** Mês anterior/seguinte ("2026-01" -1 = "2025-12"). */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export interface SpendingReport {
  total: number;
  count: number;
  byCategory: { id: CategoryId; amount: number }[];          // maior primeiro, sem zeros
  byGroup: { groupId: string | null; amount: number }[];     // maior primeiro
}

/** Gasto da pessoa numa moeda, num intervalo de datas. */
export function spendingReport(expenses: ReportExpense[], me: string, currency: string, from: DayKey, to: DayKey): SpendingReport {
  const cat = new Map<CategoryId, number>();
  const grp = new Map<string | null, number>();
  let total = 0, count = 0;
  for (const e of expenses) {
    if (!countsAsSpending(e) || e.currency !== currency || e.date < from || e.date > to) continue;
    const v = myShareOf(e, me);
    if (!v) continue;
    total += v; count++;
    const c = categoryOf(e.category).id;
    cat.set(c, (cat.get(c) ?? 0) + v);
    grp.set(e.groupId, (grp.get(e.groupId) ?? 0) + v);
  }
  const order = (id: CategoryId) => CATEGORIES.findIndex(c => c.id === id);
  return {
    total, count,
    byCategory: [...cat].map(([id, amount]) => ({ id, amount })).sort((a, b) => b.amount - a.amount || order(a.id) - order(b.id)),
    byGroup: [...grp].map(([groupId, amount]) => ({ groupId, amount })).sort((a, b) => b.amount - a.amount),
  };
}

/** Gasto por mês (os `n` meses até `lastMonth`, do mais antigo ao mais novo), numa moeda. */
export function monthlySpending(expenses: ReportExpense[], me: string, currency: string, lastMonth: string, n = 6): { month: string; amount: number }[] {
  const months = Array.from({ length: n }, (_, i) => shiftMonth(lastMonth, i - n + 1));
  const sums = new Map(months.map(m => [m, 0]));
  for (const e of expenses) {
    if (!countsAsSpending(e) || e.currency !== currency) continue;
    const m = e.date.slice(0, 7);
    if (sums.has(m)) sums.set(m, sums.get(m)! + myShareOf(e, me));
  }
  return months.map(month => ({ month, amount: sums.get(month)! }));
}
