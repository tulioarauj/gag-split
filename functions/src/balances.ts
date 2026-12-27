// Parte pura do processamento de despesas e pagamentos: dado o que valia antes e o que vale depois,
// quais documentos de saldo mudam e como. Sem Firebase: testada em functions/test.
//
// Saldo entre duas pessoas (pairBalances) = soma, em cada squad, de quanto uma deve à outra NA VISÃO DO SQUAD
// (simplificada ou não, como o squad mostra) + o que ficou entre elas fora de squads. Assim, quitar um squad
// com os pagamentos sugeridos também zera o saldo entre as pessoas.
import { applyToBalances, groupView, isGhost, splitPairKey, type Balances, type Effect } from '@gagsplit/domain';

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

/** Pares por moeda: { BRL: { "x|y": valor } } (mesma convenção de Effect.pairs). */
export type PairDelta = Record<string, Record<string, number>>;

export const pairDocId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);

const realOnly = (pairs: Record<string, number>) => Object.fromEntries(Object.entries(pairs).filter(([k, v]) => {
  const [x, y] = splitPairKey(k);
  return v !== 0 && !isGhost(x) && !isGhost(y); // fantasmas não têm saldo global, só no squad
}));

/**
 * O que um squad soma nos saldos entre pessoas, dada a visão (simplificada ou não). `legacy`: a simplificação
 * aproximada de antes da 1.7.1, que ainda vale nos squads sem `groupBalances.simplifyExact`.
 */
export function groupContribution(b: Balances, simplify: boolean, legacy = false): PairDelta {
  const out: PairDelta = {};
  for (const [c, e] of Object.entries(groupView(b, simplify, legacy))) {
    const p = realOnly(e.pairs);
    if (Object.keys(p).length) out[c] = p;
  }
  return out;
}

/** O que um registro de fora de squad soma nos saldos entre pessoas. */
export function effectContribution(a: Applied | null): PairDelta {
  if (!a || a.groupId) return {};
  const p = realOnly(a.effect.pairs);
  return Object.keys(p).length ? { [a.currency]: p } : {};
}

/** next - prev, só com o que mudou. */
export function diffDelta(prev: PairDelta, next: PairDelta): PairDelta {
  const out: PairDelta = {};
  for (const c of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    const a = prev[c] ?? {}, b = next[c] ?? {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = (b[k] ?? 0) - (a[k] ?? 0);
      if (d) (out[c] ??= {})[k] = d;
    }
  }
  return out;
}

/** Ids dos documentos pairBalances que um delta toca. */
export function touchedPairDocs(delta: PairDelta): string[] {
  const ids = new Set<string>();
  for (const pairs of Object.values(delta)) for (const k of Object.keys(pairs)) { const [x, y] = splitPairKey(k); ids.add(pairDocId(x, y)); }
  return [...ids].sort();
}

/** Aplica um delta aos documentos atuais. Devolve só os tocados; null = documento zerado (apagar). */
export function applyPairDelta(current: Record<string, PairDoc | undefined>, delta: PairDelta): Record<string, PairDoc | null> {
  const out: Record<string, PairDoc> = {};
  for (const [c, pairs] of Object.entries(delta)) {
    for (const [k, v] of Object.entries(pairs)) {
      const [x, y] = splitPairKey(k); // x < y: o doc é x_y e a convenção (y deve a x) é a mesma
      const id = pairDocId(x, y);
      const d = (out[id] ??= { ids: [x, y], byCurrency: { ...(current[id]?.byCurrency ?? {}) } });
      const n = (d.byCurrency[c] ?? 0) + v;
      if (n === 0) delete d.byCurrency[c]; else d.byCurrency[c] = n;
    }
  }
  const res: Record<string, PairDoc | null> = {};
  for (const [id, d] of Object.entries(out)) res[id] = Object.keys(d.byCurrency).length ? d : null;
  return res;
}

/** Novo saldo do squad depois de trocar o efeito antigo pelo novo. */
/** O groupBalances ainda reflete a simplificação aproximada nos saldos entre pessoas (gravado antes da 1.7.1). */
export const legacySimplifyOf = (gb: { simplifyExact?: unknown } | undefined) => gb?.simplifyExact !== true;

export function nextGroupBalances(current: Balances, old: Applied | null, next: Applied | null): Balances {
  let b = current;
  if (old?.groupId) b = applyToBalances(b, old.currency, old.effect, -1);
  if (next?.groupId) b = applyToBalances(b, next.currency, next.effect, 1);
  return b;
}

/**
 * Delta dos saldos entre pessoas para um registro que muda de `old` para `next`.
 * Em squad: diferença entre a contribuição do squad antes (com a visão aplicada até agora) e depois
 * (com a visão atual do squad). Fora de squad: o efeito do próprio registro.
 */
export function pairDeltaFor(p: {
  old: Applied | null; next: Applied | null;
  gbBefore?: Balances; gbAfter?: Balances; simplifyBefore?: boolean; simplifyAfter?: boolean; legacyBefore?: boolean;
}): PairDelta {
  const inGroup = !!(p.old?.groupId || p.next?.groupId);
  if (inGroup) {
    return diffDelta(groupContribution(p.gbBefore ?? {}, !!p.simplifyBefore, !!p.legacyBefore), groupContribution(p.gbAfter ?? {}, !!p.simplifyAfter));
  }
  return diffDelta(effectContribution(p.old), effectContribution(p.next));
}
