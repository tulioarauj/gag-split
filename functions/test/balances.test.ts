// Atualização dos saldos materializados (o que o gatilho grava). Casos 10 (exclusão), 14 (moedas diferentes)
// e a base da idempotência (16): aplicar a mesma troca old -> next sempre leva ao mesmo resultado.
import { describe, expect, it } from 'vitest';
import { computeShares, expenseEffect, settlementEffect, suggestTransfers, groupView, type Balances, type SplitSpec } from '@gagsplit/domain';
import {
  applyPairDelta, diffDelta, groupContribution, nextGroupBalances, pairDeltaFor, touchedPairDocs, type Applied, type PairDoc,
} from '../src/balances';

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
  /** Simula o gatilho: saldos do squad, visão aplicada e documentos de pares. */
  function world() {
    let gb: Balances = {};
    let applied = false;
    let docs: Record<string, PairDoc | undefined> = {};
    const commit = (w: Record<string, PairDoc | null>) => {
      docs = { ...docs, ...Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v ?? undefined])) };
      for (const k of Object.keys(docs)) if (!docs[k]) delete docs[k];
    };
    return {
      get docs() { return docs; },
      get gb() { return gb; },
      step(old: Applied | null, next: Applied | null, simplify = false) {
        const after = (old?.groupId || next?.groupId) ? nextGroupBalances(gb, old, next) : gb;
        commit(applyPairDelta(docs, pairDeltaFor({ old, next, gbBefore: gb, gbAfter: after, simplifyBefore: applied, simplifyAfter: simplify })));
        if (old?.groupId || next?.groupId) { gb = after; applied = simplify; }
      },
      toggle(simplify: boolean) {
        commit(applyPairDelta(docs, diffDelta(groupContribution(gb, applied), groupContribution(gb, simplify))));
        applied = simplify;
      },
    };
  }
  const pay = (from: string, to: string, amount: number, rev = 1): Applied =>
    ({ groupId: 'g1', currency: 'BRL', rev, involved: [from, to], effect: settlementEffect(from, to, amount) });

  it('somam despesas de squads e de fora de squads', () => {
    const w = world();
    const inGroup = applied('g1', 'BRL', 'ana', 1000, ['ana', 'bia']);
    w.step(null, inGroup);
    w.step(null, applied(null, 'BRL', 'ana', 600, ['ana', 'bia']));
    expect(w.docs.ana_bia).toEqual({ ids: ['ana', 'bia'], byCurrency: { BRL: 800 } }); // bia deve 8,00 a ana
    w.step(inGroup, null);
    expect(w.docs.ana_bia?.byCurrency).toEqual({ BRL: 300 });
  });

  it('documento zerado é apagado (null)', () => {
    const a = applied(null, 'BRL', 'ana', 1000, ['ana', 'bia']);
    const created = applyPairDelta({}, pairDeltaFor({ old: null, next: a })).ana_bia!;
    expect(created.byCurrency).toEqual({ BRL: 500 });
    expect(applyPairDelta({ ana_bia: created }, pairDeltaFor({ old: a, next: null }))).toEqual({ ana_bia: null });
  });

  it('membros sem conta não geram saldo global', () => {
    const a = applied('g1', 'BRL', 'ana', 900, ['ana', 'g_fantasma000001', 'bia']);
    const d = pairDeltaFor({ old: null, next: a, gbBefore: {}, gbAfter: nextGroupBalances({}, null, a) });
    expect(touchedPairDocs(d)).toEqual(['ana_bia']);
  });

  it('squad simplificado: quitar com as transferências sugeridas zera os saldos entre as amigas', () => {
    const w = world();
    w.step(null, applied('g1', 'BRL', 'ana', 3000, ['ana', 'bia', 'cris']), true);
    w.step(null, applied('g1', 'BRL', 'bia', 3000, ['ana', 'bia', 'cris']), true);
    // Na visão simplificada só a cris deve (10 para cada uma)
    expect(Object.keys(w.docs).sort()).toEqual(['ana_cris', 'bia_cris']);
    const ts = suggestTransfers(groupView(w.gb, true).BRL, false);
    ts.forEach((t, i) => w.step(null, { ...pay(t.from, t.to, t.amount), rev: i + 10 }, true));
    expect(w.docs).toEqual({});
  });

  it('ligar e desligar "simplificar" troca a contribuição sem perder nada', () => {
    const w = world();
    w.step(null, applied('g1', 'BRL', 'ana', 1000, ['bia']));
    w.step(null, applied('g1', 'BRL', 'bia', 1000, ['cris']));
    const raw = JSON.stringify(w.docs);
    expect(Object.keys(w.docs).sort()).toEqual(['ana_bia', 'bia_cris']); // cru: bia deve à ana, cris deve à bia
    w.toggle(true);
    expect(Object.keys(w.docs)).toEqual(['ana_cris']); // simplificado: cris paga direto à ana
    w.toggle(false);
    expect(JSON.stringify(w.docs)).toBe(raw);
  });

  it('squad legado (pares crus) migra na primeira movimentação com simplificar ligado', () => {
    const w = world();
    w.step(null, applied('g1', 'BRL', 'ana', 1000, ['bia']));          // aplicado cru
    w.step(null, applied('g1', 'BRL', 'bia', 1000, ['cris']));
    w.step(null, applied('g1', 'BRL', 'cris', 200, ['cris', 'ana']), true); // agora simplificado
    const net = w.gb.BRL.net;
    const sum: Record<string, number> = {};
    for (const d of Object.values(w.docs)) for (const [c, v] of Object.entries(d!.byCurrency)) {
      expect(c).toBe('BRL');
      sum[d!.ids[0]] = (sum[d!.ids[0]] ?? 0) + v;
      sum[d!.ids[1]] = (sum[d!.ids[1]] ?? 0) - v;
    }
    for (const id of Object.keys(net)) expect(sum[id] ?? 0).toBe(net[id]);
    expect(Object.keys(w.docs).length).toBeLessThanOrEqual(2);
  });

  it('squad com a simplificação aproximada (antes da 1.7.1) migra para a exata na primeira movimentação', () => {
    // Saldos em que a aproximação usa 5 transferências e o mínimo é 4
    const net = { ana: 400, bia: 300, caio: 200, duda: 100, edu: -500, fabio: -400, gil: -100 };
    const gb: Balances = { BRL: { net, pairs: {} } };
    expect(groupContribution(gb, true, true)).not.toEqual(groupContribution(gb, true));
    const docs = applyPairDelta({}, groupContribution(gb, true, true)) as Record<string, PairDoc>; // o que está gravado hoje
    const p = pay('gil', 'duda', 100);
    const after = nextGroupBalances(gb, null, p);
    const delta = pairDeltaFor({ old: null, next: p, gbBefore: gb, gbAfter: after, simplifyBefore: true, simplifyAfter: true, legacyBefore: true });
    const merged = { ...docs, ...applyPairDelta(docs, delta) };
    for (const k of Object.keys(merged)) if (!merged[k]) delete merged[k];
    expect(merged).toEqual(applyPairDelta({}, groupContribution(after, true)));
  });
});
