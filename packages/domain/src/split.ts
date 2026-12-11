// Formas de divisão de uma despesa. Tudo em inteiros (menor unidade da moeda); a soma das partes
// sempre fecha com o total. Usado pelo app (prévia ao vivo) e pelo servidor (validação).
import { allocate, isMinor } from './money';

export type SplitMode = 'equal' | 'exact' | 'percent' | 'shares' | 'items' | 'adjust';

export const SPLIT_MODES: { id: SplitMode; label: string }[] = [
  { id: 'equal', label: 'Igual' },
  { id: 'exact', label: 'Valores' },
  { id: 'percent', label: '%' },
  { id: 'shares', label: 'Cotas' },
  { id: 'items', label: 'Itens' },
  { id: 'adjust', label: 'Ajuste' },
];

/**
 * Uma linha por participante. O significado de `value` depende do modo:
 * - equal: ignorado (todos pagam igual)
 * - exact: quanto a pessoa paga, em centavos
 * - percent: pontos-base (1% = 100; o total precisa dar 10000)
 * - shares: cotas inteiras (A = 2, B = 1)
 * - adjust: ajuste em centavos, positivo ou negativo, somado à parte igual
 * - items: ignorado (as partes vêm dos itens)
 */
export interface SplitEntry { id: string; value: number }

export interface SplitItem { id: string; name: string; amount: number; ids: string[] }

/** Taxas, gorjeta e desconto da divisão por itens, distribuídos na proporção do consumo de cada pessoa. */
export interface SplitExtras { tax: number; tip: number; discount: number }

export interface SplitSpec {
  mode: SplitMode;
  entries: SplitEntry[];
  items?: SplitItem[];
  extras?: SplitExtras;
}

export interface Share { id: string; amount: number }

export type SplitResult = { ok: true; shares: Share[] } | { ok: false; error: string };

export const MAX_PARTICIPANTS = 50;
export const MAX_ITEMS = 100;
export const PERCENT_TOTAL = 10000;

const fail = (error: string): SplitResult => ({ ok: false, error });
const uniqueIds = (ids: string[]) => new Set(ids).size === ids.length;
const nonNegInt = (n: number) => Number.isSafeInteger(n) && n >= 0;

/** Junta partes da mesma pessoa e tira quem ficou com zero, na ordem em que aparecem. */
function compact(pairs: Share[]): Share[] {
  const m = new Map<string, number>();
  for (const p of pairs) m.set(p.id, (m.get(p.id) ?? 0) + p.amount);
  return [...m].filter(([, a]) => a !== 0).map(([id, amount]) => ({ id, amount }));
}

/** Soma das partes de itens + taxa + gorjeta - desconto (o total esperado da conta). */
export function itemsTotal(items: SplitItem[], extras?: SplitExtras): number {
  const sub = items.reduce((a, i) => a + i.amount, 0);
  const e = extras ?? { tax: 0, tip: 0, discount: 0 };
  return sub + e.tax + e.tip - e.discount;
}

/** Calcula quanto cada pessoa deve na despesa. */
export function computeShares(total: number, spec: SplitSpec): SplitResult {
  if (!isMinor(total) || total <= 0) return fail('O valor precisa ser maior que zero.');
  const entries = spec.entries ?? [];
  const ids = entries.map(e => e.id);

  if (spec.mode === 'items') return itemsShares(total, spec.items ?? [], spec.extras);

  if (!entries.length) return fail('Escolha quem divide a despesa.');
  if (entries.length > MAX_PARTICIPANTS) return fail(`No máximo ${MAX_PARTICIPANTS} pessoas por despesa.`);
  if (!uniqueIds(ids) || ids.some(id => !id)) return fail('Participantes repetidos ou inválidos.');

  switch (spec.mode) {
    case 'equal':
      return { ok: true, shares: compact(allocate(total, entries.map(() => 1)).map((amount, i) => ({ id: ids[i], amount }))) };

    case 'exact': {
      if (entries.some(e => !nonNegInt(e.value))) return fail('Os valores precisam ser positivos.');
      const sum = entries.reduce((a, e) => a + e.value, 0);
      if (sum !== total) return fail(sum < total ? 'A soma das partes é menor que o total.' : 'A soma das partes passou do total.');
      const shares = compact(entries.map(e => ({ id: e.id, amount: e.value })));
      return shares.length ? { ok: true, shares } : fail('Alguém precisa pagar alguma parte.');
    }

    case 'percent': {
      if (entries.some(e => !nonNegInt(e.value))) return fail('As porcentagens precisam ser positivas.');
      const sum = entries.reduce((a, e) => a + e.value, 0);
      if (sum !== PERCENT_TOTAL) return fail('As porcentagens precisam somar 100%.');
      return { ok: true, shares: compact(allocate(total, entries.map(e => e.value)).map((amount, i) => ({ id: ids[i], amount }))) };
    }

    case 'shares': {
      if (entries.some(e => !nonNegInt(e.value) || e.value > 1000)) return fail('As cotas precisam ser números inteiros de 0 a 1000.');
      if (!entries.some(e => e.value > 0)) return fail('Alguém precisa ter pelo menos uma cota.');
      return { ok: true, shares: compact(allocate(total, entries.map(e => e.value)).map((amount, i) => ({ id: ids[i], amount }))) };
    }

    case 'adjust': {
      if (entries.some(e => !Number.isSafeInteger(e.value))) return fail('Ajustes inválidos.');
      const adj = entries.reduce((a, e) => a + e.value, 0);
      const rest = total - adj;
      if (rest < 0) return fail('Os ajustes passam do total.');
      const base = allocate(rest, entries.map(() => 1));
      const shares = entries.map((e, i) => ({ id: e.id, amount: base[i] + e.value }));
      if (shares.some(s => s.amount < 0)) return fail('Com esses ajustes alguém ficaria com parte negativa.');
      return { ok: true, shares: compact(shares) };
    }

    default:
      return fail('Forma de divisão desconhecida.');
  }
}

function itemsShares(total: number, items: SplitItem[], extras?: SplitExtras): SplitResult {
  if (!items.length) return fail('Adicione pelo menos um item.');
  if (items.length > MAX_ITEMS) return fail(`No máximo ${MAX_ITEMS} itens.`);
  const e = extras ?? { tax: 0, tip: 0, discount: 0 };
  if (![e.tax, e.tip, e.discount].every(nonNegInt)) return fail('Taxa, gorjeta e desconto precisam ser positivos.');
  for (const it of items) {
    if (!nonNegInt(it.amount) || it.amount === 0) return fail(`O item "${it.name || 'sem nome'}" precisa de valor.`);
    if (!it.ids?.length) return fail(`Escolha quem consumiu "${it.name || 'sem nome'}".`);
    if (!uniqueIds(it.ids)) return fail(`Pessoa repetida em "${it.name || 'sem nome'}".`);
  }
  const expected = itemsTotal(items, e);
  if (expected !== total) return fail('A soma dos itens, taxas e desconto precisa dar o total da despesa.');
  if (expected <= 0) return fail('O desconto não pode ser maior que a conta.');

  // Subtotal de cada pessoa: cada item dividido igualmente entre quem consumiu
  const order: string[] = [];
  const sub = new Map<string, number>();
  for (const it of items) {
    allocate(it.amount, it.ids.map(() => 1)).forEach((a, i) => {
      const id = it.ids[i];
      if (!sub.has(id)) { order.push(id); sub.set(id, 0); }
      sub.set(id, sub.get(id)! + a);
    });
  }
  if (order.length > MAX_PARTICIPANTS) return fail(`No máximo ${MAX_PARTICIPANTS} pessoas por despesa.`);
  // Taxa + gorjeta - desconto, na proporção do subtotal de cada um
  const extra = e.tax + e.tip - e.discount;
  const weights = order.map(id => sub.get(id)!);
  const extraParts = extra === 0 ? order.map(() => 0) : allocate(extra, weights);
  const shares = order.map((id, i) => ({ id, amount: weights[i] + extraParts[i] }));
  if (shares.some(s => s.amount < 0)) return fail('O desconto deixou alguém com parte negativa.');
  return { ok: true, shares: compact(shares) };
}

/** Participantes da divisão (todos que aparecem, mesmo com parte zero). */
export function splitIds(spec: SplitSpec): string[] {
  if (spec.mode === 'items') return [...new Set((spec.items ?? []).flatMap(i => i.ids))];
  return spec.entries.map(e => e.id);
}
