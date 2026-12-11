import { describe, expect, it } from 'vitest';
import {
  aliasesOf, applyToBalances, computeShares, debtBetween, effectConsistent, expenseEffect, renameBalances, renameEffect, renameExpense,
  type Balances, type SplitSpec,
} from '../src';

const G = 'g_aaaaaaaaaaaaaaaa', U = 'zzUser', A = 'mAna', B = 'bBia';
const a = { [G]: U };

function exp(payer: string, ids: string[], amount: number) {
  const split: SplitSpec = { mode: 'equal', entries: ids.map(id => ({ id, value: 0 })) };
  const r = computeShares(amount, split);
  if (!r.ok) throw new Error(r.error);
  return { payers: [{ id: payer, amount }], split, shares: r.shares, involved: [...new Set([payer, ...ids])] };
}

describe('pessoa sem conta assume uma conta', () => {
  it('troca o id na despesa', () => {
    const d = renameExpense(exp(A, [A, G, B], 900), a);
    expect(d.involved).toEqual([A, U, B]);
    expect(d.split.entries.map(e => e.id)).toEqual([A, U, B]);
    expect(d.shares.find(s => s.id === U)?.amount).toBe(300);
  });

  it('o efeito renomeado é o efeito da despesa renomeada (mesmo quando a ordem dos ids muda)', () => {
    for (const d of [exp(A, [A, G, B], 900), exp(G, [A, G, B], 1000), exp(B, [G], 501)]) {
      const before = renameEffect(expenseEffect(d.payers, d.shares), a);
      const r = renameExpense(d, a);
      expect(before).toEqual(expenseEffect(r.payers, r.shares));
      expect(effectConsistent(before)).toBe(true);
    }
  });

  it('é linear: renomear o saldo somado = somar os saldos renomeados', () => {
    const ds = [exp(A, [A, G, B], 900), exp(G, [A, G], 400), exp(B, [G, B], 250)];
    let raw: Balances = {}, ren: Balances = {};
    for (const d of ds) {
      raw = applyToBalances(raw, 'BRL', expenseEffect(d.payers, d.shares));
      const r = renameExpense(d, a);
      ren = applyToBalances(ren, 'BRL', expenseEffect(r.payers, r.shares));
    }
    expect(renameBalances(raw, a)).toEqual(ren);
    expect(renameBalances(renameBalances(raw, a), a)).toEqual(ren); // idempotente
    expect(debtBetween(ren.BRL.pairs, U, A)).toBe(300 - 200);
  });

  it('aliasesOf lê quem foi assumido', () => {
    expect(aliasesOf({ members: {
      [G]: { name: 'Iago', photo: '', kind: 'ghost', role: 'member', active: false, mergedInto: U },
      [A]: { name: 'Ana', photo: '', kind: 'user', role: 'admin', active: true },
    } })).toEqual(a);
  });
});
