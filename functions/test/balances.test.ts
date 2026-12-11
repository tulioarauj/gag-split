// Atualização dos saldos materializados (o que o gatilho grava). Casos 10 (exclusão), 14 (moedas diferentes)
// e a base da idempotência (16): aplicar a mesma troca old -> next sempre leva ao mesmo resultado.
import { describe, expect, it } from 'vitest';
import { computeShares, expenseEffect, type Balances, type SplitSpec } from '@gagsplit/domain';
import { nextGroupBalances, nextPairDocs, touchedPairDocs, type Applied, type PairDoc } from '../src/balances';

const eq = (ids: string[]): SplitSpec => ({ mode: 'equal', entries: ids.map(id => ({ id, value: 1 })) });
function applied(groupId: string | null, currency: string, payer: string, amount: number, ids: string[], rev = 1): Applied {
  const r = computeShares(amount, eq(ids));
  if (!r.ok) throw new Error(r.error);
  return { groupId, currency, rev, involved: [payer, ...ids], effect: expenseEffect([{ id: payer, amount }], r.shares) };
}

describe('saldos do squad', () => {
  it('criar, editar e excluir uma despesa (caso 10)', () => {
    const v1 = applied('g1', 'BRL', 'ana', 9000, ['ana', 'bia', 'cris']);
    let b: Balances = nextGroupBalances({}, null, v1);
    expect(b.BRL.net).toEqual({ ana: 6000, bia: -3000, cris: -3000 });

    const v2 = applied('g1', 'BRL', 'ana', 6000, ['ana', 'bia'], 2); // edição: valor e participantes
    b = nextGroupBalances(b, v1, v2);
    expect(b.BRL.net).toEqual({ ana: 3000, bia: -3000 });

    b = nextGroupBalances(b, v2, null); // exclusão
    expect(b).toEqual({});
  });

  it('moedas diferentes ficam separadas (caso 14)', () => {
    const brl = applied('g1', 'BRL', 'ana', 1000, ['ana', 'bia']);
    const usd = applied('g1', 'USD', 'bia', 400, ['ana', 'bia']);
    const b = nextGroupBalances(nextGroupBalances({}, null, brl), null, usd);
    expect(b.BRL.net).toEqual({ ana: 500, bia: -500 });
    expect(b.USD.net).toEqual({ ana: -200, bia: 200 });
  });

  it('trocar a moeda numa edição move o valor de uma moeda para a outra', () => {
    const v1 = applied('g1', 'BRL', 'ana', 1000, ['ana', 'bia']);
    const v2 = applied('g1', 'EUR', 'ana', 1000, ['ana', 'bia'], 2);
    const b = nextGroupBalances(nextGroupBalances({}, null, v1), v1, v2);
    expect(b.BRL).toBeUndefined();
    expect(b.EUR.net).toEqual({ ana: 500, bia: -500 });
  });

  it('é determinístico: a mesma troca sobre o mesmo estado dá o mesmo resultado (base da idempotência)', () => {
    const v1 = applied('g1', 'BRL', 'ana', 1000, ['ana', 'bia']);
    expect(nextGroupBalances({}, null, v1)).toEqual(nextGroupBalances({}, null, v1));
  });
});

describe('saldos entre pessoas (pairBalances)', () => {
  it('somam despesas de squads e de fora de squads', () => {
    const inGroup = applied('g1', 'BRL', 'ana', 1000, ['ana', 'bia']);
    const outside = applied(null, 'BRL', 'ana', 600, ['ana', 'bia']);
    let docs: Record<string, PairDoc | undefined> = {};
    const step = (old: Applied | null, next: Applied | null) => {
      const r = nextPairDocs(docs, old, next);
      docs = { ...docs, ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? undefined])) };
    };
    step(null, inGroup);
    step(null, outside);
    expect(docs.ana_bia).toEqual({ ids: ['ana', 'bia'], byCurrency: { BRL: 800 } }); // bia deve 8,00 a ana
    step(inGroup, null);
    expect(docs.ana_bia?.byCurrency).toEqual({ BRL: 300 });
  });

  it('documento zerado é apagado (null)', () => {
    const a = applied(null, 'BRL', 'ana', 1000, ['ana', 'bia']);
    const created = nextPairDocs({}, null, a).ana_bia!;
    expect(created.byCurrency).toEqual({ BRL: 500 });
    expect(nextPairDocs({ ana_bia: created }, a, null)).toEqual({ ana_bia: null });
  });

  it('membros sem conta não geram saldo global', () => {
    const a = applied('g1', 'BRL', 'ana', 900, ['ana', 'g_fantasma000001', 'bia']);
    expect(touchedPairDocs(null, a)).toEqual(['ana_bia']);
    expect(Object.keys(nextPairDocs({}, null, a))).toEqual(['ana_bia']);
  });
});
