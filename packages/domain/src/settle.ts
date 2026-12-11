// Acertos: quais pagamentos zeram um squad (ou um par de pessoas).
// Com "simplificar dívidas", o squad é visto como um todo: cada pessoa só precisa ficar com saldo zero,
// então dá para acertar com menos transferências (no máximo n-1). Sem simplificar, cada par acerta o que deve.
import { pairKey, splitPairKey, type Balances, type Effect } from './ledger';

export interface Transfer { from: string; to: string; amount: number }

/**
 * Menos transferências para zerar os saldos líquidos: casa sempre o maior devedor com o maior credor.
 * Determinístico (empates pelo id), para todas as pessoas verem a mesma sugestão.
 */
export function simplifyDebts(net: Record<string, number>): Transfer[] {
  const cmp = (a: [string, number], b: [string, number]) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1);
  const creditors = Object.entries(net).filter(([, v]) => v > 0).sort(cmp);
  const debtors = Object.entries(net).filter(([, v]) => v < 0).map(([id, v]) => [id, -v] as [string, number]).sort(cmp);
  const out: Transfer[] = [];
  while (creditors.length && debtors.length) {
    const c = creditors[0], d = debtors[0];
    const amount = Math.min(c[1], d[1]);
    out.push({ from: d[0], to: c[0], amount });
    c[1] -= amount; d[1] -= amount;
    if (!c[1]) creditors.shift(); else creditors.sort(cmp);
    if (!d[1]) debtors.shift(); else debtors.sort(cmp);
  }
  return out;
}

/** Transferências sem simplificar: cada par acerta o que um deve ao outro. */
export function pairTransfers(pairs: Record<string, number>): Transfer[] {
  const out: Transfer[] = [];
  for (const [k, v] of Object.entries(pairs)) {
    if (!v) continue;
    const [x, y] = splitPairKey(k); // v > 0: y deve a x
    out.push(v > 0 ? { from: y, to: x, amount: v } : { from: x, to: y, amount: -v });
  }
  return out.sort((a, b) => b.amount - a.amount || (a.from + a.to < b.from + b.to ? -1 : 1));
}

/** Sugestão de acerto de um squad numa moeda. */
export const suggestTransfers = (e: Effect, simplify: boolean): Transfer[] =>
  simplify ? simplifyDebts(e.net) : pairTransfers(e.pairs);

/** Transferências viram pares (devedor deve a credor), na convenção de Effect.pairs. */
export function pairsFromTransfers(ts: Transfer[]): Record<string, number> {
  const pairs: Record<string, number> = {};
  for (const t of ts) {
    if (!t.amount || t.from === t.to) continue;
    const k = pairKey(t.from, t.to);
    const v = (pairs[k] ?? 0) + (t.from > t.to ? t.amount : -t.amount); // positivo = o id maior deve ao menor
    if (v) pairs[k] = v; else delete pairs[k];
  }
  return pairs;
}

/**
 * Como o squad mostra os saldos: com "simplificar dívidas", quem deve a quem sai das transferências
 * simplificadas (os saldos líquidos são os mesmos); sem simplificar, dos pares de cada despesa.
 */
export function groupView(b: Balances, simplify: boolean): Balances {
  if (!simplify) return b;
  const out: Balances = {};
  for (const [c, e] of Object.entries(b)) out[c] = { net: e.net, pairs: pairsFromTransfers(simplifyDebts(e.net)) };
  return out;
}

/** A pessoa está quite no squad (em todas as moedas), na visão do squad. */
export function personSettled(b: Balances | undefined, id: string, simplify: boolean): boolean {
  if (!b) return true;
  return Object.values(groupView(b, simplify)).every(e =>
    !(e.net[id] ?? 0) && !Object.entries(e.pairs).some(([k, v]) => v && splitPairKey(k).includes(id)));
}

/** O squad inteiro está quite (ninguém deve a ninguém, na visão do squad). */
export const groupSettled = (b: Balances | undefined, simplify: boolean) =>
  !b || Object.values(groupView(b, simplify)).every(e => !Object.values(e.net).some(Boolean) && !Object.values(e.pairs).some(Boolean));
