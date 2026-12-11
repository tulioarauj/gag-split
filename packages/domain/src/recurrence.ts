// Repetições: uma despesa-modelo que vira uma despesa de verdade em cada data (semanal, mensal ou anual),
// sem fim ou em N vezes (parcelas). Cada parcela passa pela mesma validação de qualquer despesa.
import { allocate, isMinor } from './money';
import { isDayKey, type DayKey } from './dates';
import { buildExpense, DESC_MAX, type ExpenseInput } from './expense';
import type { Share, SplitSpec } from './split';

export type Freq = 'weekly' | 'monthly' | 'yearly';
export const FREQS: { id: Freq; label: string; every: string }[] = [
  { id: 'weekly', label: 'Toda semana', every: 'semanal' },
  { id: 'monthly', label: 'Todo mês', every: 'mensal' },
  { id: 'yearly', label: 'Todo ano', every: 'anual' },
];
export const isFreq = (f: unknown): f is Freq => f === 'weekly' || f === 'monthly' || f === 'yearly';

/** total: o valor digitado é o total, dividido nas N parcelas; each: o valor digitado é o de cada parcela. */
export type AmountMode = 'total' | 'each';
export const RECUR_COUNT_MAX = 360;
/** Quantas parcelas atrasadas uma rodada lança de uma vez (evita avalanche se algo ficou parado). */
export const RECUR_CATCHUP_MAX = 24;

export interface RecurrenceRule { freq: Freq; count: number | null; amountMode: AmountMode }
export type ExpenseTemplate = Omit<ExpenseInput, 'shares' | 'involved'>;

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1..12

/** Data da parcela `i` (0 = a primeira), sempre a partir da primeira: dia 31 vira o último dia nos meses curtos, sem "escorregar". */
export function occurrenceDate(anchor: DayKey, freq: Freq, i: number): DayKey {
  const [y, m, d] = anchor.split('-').map(Number);
  let yy = y, mm = m, dd = d;
  if (freq === 'weekly') {
    const t = new Date(Date.UTC(y, m - 1, d + 7 * i));
    return t.toISOString().slice(0, 10);
  }
  if (freq === 'monthly') { const k = (m - 1) + i; yy = y + Math.floor(k / 12); mm = (k % 12) + 1; }
  else yy = y + i;
  dd = Math.min(d, daysIn(yy, mm));
  return `${String(yy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/** Valor da parcela `i`. No modo total, os centavos que sobram vão na primeira. */
export function installmentAmount(rule: RecurrenceRule, amount: number, i: number): number {
  if (rule.amountMode === 'each' || !rule.count) return amount;
  const base = Math.floor(amount / rule.count);
  return i === 0 ? amount - base * (rule.count - 1) : base;
}

/** "Geladeira (3/10)"; sem fim, a descrição fica como está. */
export function installmentDescription(desc: string, rule: RecurrenceRule, i: number): string {
  if (!rule.count) return desc;
  const tag = ` (${i + 1}/${rule.count})`;
  return desc.slice(0, DESC_MAX - tag.length).trimEnd() + tag;
}

/** Quem pagou e a divisão ajustados para outro valor, na mesma proporção. Divisão por itens não repete. */
export function scaleTemplate(payers: Share[], split: SplitSpec, from: number, to: number):
  { ok: true; payers: Share[]; split: SplitSpec } | { ok: false; error: string } {
  if (split.mode === 'items') return { ok: false, error: 'A divisão por itens não dá para repetir. Use outra forma de dividir.' };
  if (to === from) return { ok: true, payers, split };
  const pv = allocate(to, payers.map(p => p.amount));
  const ps = payers.map((p, k) => ({ id: p.id, amount: pv[k] })).filter(p => p.amount > 0);
  let entries = split.entries;
  if (split.mode === 'exact') {
    const v = allocate(to, split.entries.map(e => e.value));
    entries = split.entries.map((e, k) => ({ ...e, value: v[k] }));
  } else if (split.mode === 'adjust') {
    entries = split.entries.map(e => ({ ...e, value: Math.round((e.value * to) / from) }));
  }
  return { ok: true, payers: ps, split: { ...split, entries } };
}

/** Confere a regra de repetição. */
export function ruleError(rule: RecurrenceRule, amount: number): string | null {
  if (!isFreq(rule.freq)) return 'Escolha de quanto em quanto tempo repete.';
  if (rule.amountMode !== 'total' && rule.amountMode !== 'each') return 'Diga se o valor é o total ou o de cada parcela.';
  if (rule.count !== null && (!Number.isSafeInteger(rule.count) || rule.count < 2 || rule.count > RECUR_COUNT_MAX)) {
    return `Escolha de 2 a ${RECUR_COUNT_MAX} vezes.`;
  }
  if (rule.amountMode === 'total' && !rule.count) return 'Para dividir o total, diga em quantas vezes.';
  if (rule.amountMode === 'total' && isMinor(amount) && rule.count && amount < rule.count) return 'O total é pequeno demais para tantas parcelas.';
  return null;
}

/** Monta a despesa da parcela `i` a partir do modelo (o valor do modelo é o digitado: total ou de cada). */
export function buildInstallment(t: ExpenseTemplate, rule: RecurrenceRule, i: number):
  { ok: true; value: ExpenseInput } | { ok: false; error: string } {
  const bad = ruleError(rule, t.amount);
  if (bad) return { ok: false, error: bad };
  if (!isDayKey(t.date)) return { ok: false, error: 'Data inválida.' };
  if ((t.kind ?? 'expense') !== 'expense') return { ok: false, error: 'Só despesas repetem.' };
  const amount = installmentAmount(rule, t.amount, i);
  const s = scaleTemplate(t.payers, t.split, t.amount, amount);
  if (!s.ok) return s;
  return buildExpense({
    ...t, amount, payers: s.payers, split: s.split, deleted: false,
    description: installmentDescription(t.description, rule, i), date: occurrenceDate(t.date, rule.freq, i),
  });
}

/** Resumo para a tela: "10x de R$ 300,00" etc. fica no app; aqui só os números. */
export function installmentsPlan(rule: RecurrenceRule, amount: number, anchor: DayKey) {
  const n = rule.count;
  return {
    first: installmentAmount(rule, amount, 0),
    rest: n && n > 1 ? installmentAmount(rule, amount, 1) : null,
    last: n ? occurrenceDate(anchor, rule.freq, n - 1) : null,
  };
}
