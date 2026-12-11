// Pessoa sem conta que assume uma conta: troca o id dela pelo da conta em despesas, efeitos e saldos.
// A troca é linear (só soma valores com o id novo), então pode ser aplicada em qualquer ordem e mais de uma vez.
import { pairKey, splitPairKey, type Balances, type Effect } from './ledger';
import type { ExpenseInput } from './expense';
import type { GroupDoc } from './group';
import type { Share, SplitSpec } from './split';

/** id antigo (sem conta) -> id da conta */
export type Aliases = Record<string, string>;

/** Quem do squad já foi assumido por uma conta. */
export function aliasesOf(g: Pick<GroupDoc, 'members'> | undefined): Aliases {
  const out: Aliases = {};
  for (const [id, m] of Object.entries(g?.members ?? {})) if (m.mergedInto) out[id] = m.mergedInto;
  return out;
}

const ren = (a: Aliases, id: string) => a[id] ?? id;
export const renameIds = (ids: string[], a: Aliases) => [...new Set(ids.map(id => a[id] ?? id))];
export const touchesAliases = (ids: string[], a: Aliases) => ids.some(id => id in a);

function renameShares(s: Share[], a: Aliases): Share[] {
  const out = new Map<string, number>();
  for (const x of s) out.set(ren(a, x.id), (out.get(ren(a, x.id)) ?? 0) + x.amount);
  return [...out].map(([id, amount]) => ({ id, amount }));
}

function renameSplit(sp: SplitSpec, a: Aliases): SplitSpec {
  const out: SplitSpec = { ...sp, entries: (sp.entries ?? []).map(e => ({ ...e, id: ren(a, e.id) })) };
  if (sp.items) out.items = sp.items.map(i => ({ ...i, ids: [...new Set(i.ids.map(id => ren(a, id)))] }));
  return out;
}

/** Despesa com os ids trocados (pagadores, divisão, partes e envolvidos). */
export function renameExpense<T extends Pick<ExpenseInput, 'payers' | 'split' | 'shares' | 'involved'>>(d: T, a: Aliases): T {
  return {
    ...d,
    payers: renameShares(d.payers, a),
    split: renameSplit(d.split, a),
    shares: renameShares(d.shares, a),
    involved: renameIds(d.involved, a),
  };
}

/** Efeito com os ids trocados; dívidas que viram "de alguém para si mesma" somem. */
export function renameEffect(e: Effect, a: Aliases): Effect {
  const net: Record<string, number> = {};
  for (const [id, v] of Object.entries(e.net)) {
    const k = ren(a, id), n = (net[k] ?? 0) + v;
    if (n) net[k] = n; else delete net[k];
  }
  const pairs: Record<string, number> = {};
  for (const [key, v] of Object.entries(e.pairs)) {
    const [x, y] = splitPairKey(key); // v > 0: y (maior) deve a x
    const debtor = ren(a, v > 0 ? y : x), creditor = ren(a, v > 0 ? x : y), amt = Math.abs(v);
    if (!amt || debtor === creditor) continue;
    const k = pairKey(debtor, creditor);
    const n = (pairs[k] ?? 0) + (debtor > creditor ? amt : -amt);
    if (n) pairs[k] = n; else delete pairs[k];
  }
  return { net, pairs };
}

export function renameBalances(b: Balances, a: Aliases): Balances {
  const out: Balances = {};
  for (const [c, e] of Object.entries(b)) {
    const r = renameEffect(e, a);
    if (Object.keys(r.net).length || Object.keys(r.pairs).length) out[c] = r;
  }
  return out;
}
