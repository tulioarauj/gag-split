// Parte pura do processamento de despesas: dado o efeito antigo e o novo, quais documentos de saldo mudam
// e como. Sem Firebase: testada em functions/test.
import { applyToBalances, isGhost, splitPairKey, type Balances, type Effect } from '@gagsplit/domain';

/** O que está valendo nos saldos por causa de um registro (ledgerCurrent/{fonte}). */
export interface Applied {
  groupId: string | null;
  currency: string;
  effect: Effect;
  rev: number;
  involved: string[];
}

/** Saldo entre duas pessoas com conta (pairBalances/{a}_{b}, a < b). Valor > 0: b deve a a. */
export interface PairDoc { ids: [string, string]; byCurrency: Record<string, number> }

export const pairDocId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);

/** Pares entre pessoas com conta (fantasmas não têm saldo global, só no squad). */
function realPairs(e: Effect): [string, number][] {
  return Object.entries(e.pairs).filter(([k]) => {
    const [x, y] = splitPairKey(k);
    return !isGhost(x) && !isGhost(y);
  });
}

/** Ids dos documentos pairBalances tocados pela troca old -> next. */
export function touchedPairDocs(old: Applied | null, next: Applied | null): string[] {
  const ids = new Set<string>();
  for (const a of [old, next]) if (a) for (const [k] of realPairs(a.effect)) { const [x, y] = splitPairKey(k); ids.add(pairDocId(x, y)); }
  return [...ids].sort();
}

/** Novo saldo do squad depois de trocar o efeito antigo pelo novo. */
export function nextGroupBalances(current: Balances, old: Applied | null, next: Applied | null): Balances {
  let b = current;
  if (old?.groupId) b = applyToBalances(b, old.currency, old.effect, -1);
  if (next?.groupId) b = applyToBalances(b, next.currency, next.effect, 1);
  return b;
}

/** Novos saldos entre pessoas (só os documentos tocados). Devolve null para documento zerado. */
export function nextPairDocs(current: Record<string, PairDoc | undefined>, old: Applied | null, next: Applied | null): Record<string, PairDoc | null> {
  const out: Record<string, PairDoc> = {};
  const get = (id: string): PairDoc => {
    if (!out[id]) {
      const c = current[id];
      const [a, b] = id.split('_') as [string, string];
      out[id] = { ids: [a, b], byCurrency: { ...(c?.byCurrency ?? {}) } };
    }
    return out[id];
  };
  const apply = (ap: Applied | null, sign: 1 | -1) => {
    if (!ap) return;
    for (const [k, v] of realPairs(ap.effect)) {
      const [x, y] = splitPairKey(k); // y deve v a x; x < y, então o doc é x_y e a convenção é a mesma
      const d = get(pairDocId(x, y));
      const n = (d.byCurrency[ap.currency] ?? 0) + sign * v;
      if (n === 0) delete d.byCurrency[ap.currency]; else d.byCurrency[ap.currency] = n;
    }
  };
  apply(old, -1);
  apply(next, 1);
  const res: Record<string, PairDoc | null> = {};
  for (const [id, d] of Object.entries(out)) res[id] = Object.keys(d.byCurrency).length ? d : null;
  return res;
}
