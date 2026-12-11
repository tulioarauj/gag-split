// Conferência diária: refazer os saldos do ledger tem que bater com o que o gatilho gravou aos poucos.
import { describe, expect, it } from 'vitest';
import { computeShares, expenseEffect, settlementEffect, type Balances, type SplitSpec } from '@gagsplit/domain';
import { applyPairDelta, nextGroupBalances, pairDeltaFor, type Applied, type PairDoc } from '../src/balances';
import { reconcile, type GroupState } from '../src/reconcile';

const eq = (ids: string[]): SplitSpec => ({ mode: 'equal', entries: ids.map(id => ({ id, value: 1 })) });
function exp(groupId: string | null, payer: string, amount: number, ids: string[], currency = 'BRL'): Applied {
  const r = computeShares(amount, eq(ids));
  if (!r.ok) throw new Error(r.error);
  return { groupId, currency, rev: 1, involved: [payer, ...ids], effect: expenseEffect([{ id: payer, amount }], r.shares) };
}
const pay = (groupId: string | null, from: string, to: string, amount: number): Applied =>
  ({ groupId, currency: 'BRL', rev: 1, involved: [from, to], effect: settlementEffect(from, to, amount) });

/** Simula o gatilho: aplica os registros um a um, como em produção, e devolve o que ficaria gravado. */
function simulate(records: Applied[], simplify: Record<string, boolean> = {}) {
  const gb: Record<string, Balances> = {};
  let pairs: Record<string, PairDoc> = {};
  for (const next of records) {
    const g = next.groupId;
    const before = g ? gb[g] ?? {} : undefined;
    const after = g ? nextGroupBalances(before!, null, next) : undefined;
    if (g) gb[g] = after!;
    const s = g ? !!simplify[g] : false;
    const w = applyPairDelta(pairs, pairDeltaFor({ old: null, next, gbBefore: before, gbAfter: after, simplifyBefore: s, simplifyAfter: s }));
    pairs = { ...pairs };
    for (const [id, d] of Object.entries(w)) { if (d) pairs[id] = d; else delete pairs[id]; }
  }
  const groups: Record<string, GroupState> = Object.fromEntries(Object.entries(gb).map(([id, b]) => [id, { balances: b, appliedSimplify: !!simplify[id], aliases: {} }]));
  return { groups, pairs };
}

const records = [
  exp('g1', 'ana', 9000, ['ana', 'bia', 'cris']),
  exp('g1', 'bia', 3000, ['bia', 'cris']),
  pay('g1', 'cris', 'ana', 1000),
  exp(null, 'ana', 5000, ['ana', 'bia']),
  exp('g2', 'cris', 1200, ['ana', 'cris'], 'USD'),
];

describe('conferência dos saldos', () => {
  it('saldos gravados aos poucos batem com os refeitos do ledger', () => {
    const { groups, pairs } = simulate(records);
    expect(Object.keys(pairs).length).toBeGreaterThan(0);
    expect(reconcile(records, groups, pairs)).toEqual([]);
  });

  it('também com dívidas simplificadas', () => {
    const { groups, pairs } = simulate(records, { g1: true });
    expect(reconcile(records, groups, pairs)).toEqual([]);
  });

  it('acusa saldo de squad e saldo entre pessoas alterados', () => {
    const { groups, pairs } = simulate(records);
    groups.g1.balances!.BRL.net.ana += 1;
    const id = Object.keys(pairs)[0];
    pairs[id] = { ...pairs[id], byCurrency: { ...pairs[id].byCurrency, BRL: (pairs[id].byCurrency.BRL ?? 0) + 500 } };
    const d = reconcile(records, groups, pairs);
    expect(d.map(x => `${x.kind}:${x.id}`)).toEqual(expect.arrayContaining(['group:g1', `pair:${id}`]));
  });

  it('acusa saldo sem registro por trás e registro sem saldo', () => {
    const { groups, pairs } = simulate(records);
    expect(reconcile(records.slice(1), groups, pairs).length).toBeGreaterThan(0);
    expect(reconcile(records, {}, {}).length).toBeGreaterThan(0);
  });

  it('membro sem conta que assumiu uma conta: ledger ainda com o id antigo não é divergência', () => {
    const ghost = 'g_x1';
    const old = [exp('g3', 'ana', 6000, ['ana', ghost])];
    // Depois da troca, saldos gravados já usam "bia" (e o saldo entre ana e bia passou a existir)
    const { groups, pairs } = simulate([exp('g3', 'ana', 6000, ['ana', 'bia'])]);
    groups.g3.aliases = { [ghost]: 'bia' };
    expect(Object.keys(pairs)).toHaveLength(1);
    expect(reconcile(old, groups, pairs)).toEqual([]);
  });
});
