// Casos obrigatórios do prompt mestre (seção 12): 1 a 6 e 13, mais invariantes.
import { describe, expect, it } from 'vitest';
import { computeShares, itemsTotal, type SplitSpec } from '../src/split';
import { expenseEffect, effectConsistent, debtBetween, settlementEffect, addEffect, subEffect, applyToBalances, personView } from '../src/ledger';
import { buildExpense, validateExpense, changedFields, type ExpenseInput } from '../src/expense';
import { balanceIsZero, newGhostId, isGhost } from '../src/group';

const eq = (ids: string[]): SplitSpec => ({ mode: 'equal', entries: ids.map(id => ({ id, value: 1 })) });
const sum = (xs: { amount: number }[]) => xs.reduce((a, x) => a + x.amount, 0);
const shares = (total: number, spec: SplitSpec) => {
  const r = computeShares(total, spec);
  if (!r.ok) throw new Error(r.error);
  return r.shares;
};

describe('1. divisão igualitária entre três pessoas', () => {
  it('R$ 90 vira 30 + 30 + 30', () => {
    expect(shares(9000, eq(['a', 'b', 'c']))).toEqual([{ id: 'a', amount: 3000 }, { id: 'b', amount: 3000 }, { id: 'c', amount: 3000 }]);
  });
});

describe('2. divisão por valores exatos', () => {
  it('aceita quando a soma fecha', () => {
    expect(shares(10000, { mode: 'exact', entries: [{ id: 'a', value: 7000 }, { id: 'b', value: 3000 }] }))
      .toEqual([{ id: 'a', amount: 7000 }, { id: 'b', amount: 3000 }]);
  });
  it('recusa quando falta ou sobra', () => {
    expect(computeShares(10000, { mode: 'exact', entries: [{ id: 'a', value: 7000 }, { id: 'b', value: 2999 }] }).ok).toBe(false);
    expect(computeShares(10000, { mode: 'exact', entries: [{ id: 'a', value: 7000 }, { id: 'b', value: 3001 }] }).ok).toBe(false);
  });
  it('quem tem zero não entra nas partes', () => {
    expect(shares(5000, { mode: 'exact', entries: [{ id: 'a', value: 5000 }, { id: 'b', value: 0 }] })).toEqual([{ id: 'a', amount: 5000 }]);
  });
});

describe('3. divisão por porcentagem', () => {
  it('60% / 40%', () => {
    expect(shares(25000, { mode: 'percent', entries: [{ id: 'a', value: 6000 }, { id: 'b', value: 4000 }] }))
      .toEqual([{ id: 'a', amount: 15000 }, { id: 'b', amount: 10000 }]);
  });
  it('precisa somar 100%', () => {
    expect(computeShares(100, { mode: 'percent', entries: [{ id: 'a', value: 5000 }, { id: 'b', value: 4000 }] }).ok).toBe(false);
  });
  it('33,33% / 33,33% / 33,34% de R$ 10 fecha em centavos', () => {
    const s = shares(1000, { mode: 'percent', entries: [{ id: 'a', value: 3333 }, { id: 'b', value: 3333 }, { id: 'c', value: 3334 }] });
    expect(sum(s)).toBe(1000);
    expect(s.map(x => x.amount)).toEqual([333, 333, 334]);
  });
});

describe('4. divisão por cotas', () => {
  it('A = 2 cotas, B = 1 cota', () => {
    expect(shares(30000, { mode: 'shares', entries: [{ id: 'a', value: 2 }, { id: 'b', value: 1 }] }))
      .toEqual([{ id: 'a', amount: 20000 }, { id: 'b', amount: 10000 }]);
  });
  it('recusa cotas todas zeradas ou fracionárias', () => {
    expect(computeShares(100, { mode: 'shares', entries: [{ id: 'a', value: 0 }] }).ok).toBe(false);
    expect(computeShares(100, { mode: 'shares', entries: [{ id: 'a', value: 1.5 }] }).ok).toBe(false);
  });
});

describe('divisão por itens', () => {
  const items = [
    { id: 'i1', name: 'Pizza', amount: 6000, ids: ['a', 'b', 'c'] },
    { id: 'i2', name: 'Vinho', amount: 4000, ids: ['a', 'b'] },
  ];
  it('subtotais por item e taxa de serviço proporcional', () => {
    const extras = { tax: 0, tip: 1000, discount: 0 }; // 10%
    const total = itemsTotal(items, extras);
    expect(total).toBe(11000);
    const s = shares(total, { mode: 'items', entries: [], items, extras });
    // a: 2000 + 2000 = 4000 (+400); b: 4000 (+400); c: 2000 (+200)
    expect(s).toEqual([{ id: 'a', amount: 4400 }, { id: 'b', amount: 4400 }, { id: 'c', amount: 2200 }]);
  });
  it('desconto reduz na proporção', () => {
    const s = shares(9000, { mode: 'items', entries: [], items, extras: { tax: 0, tip: 0, discount: 1000 } });
    expect(sum(s)).toBe(9000);
    expect(s.find(x => x.id === 'c')!.amount).toBe(1800);
  });
  it('recusa total que não bate com os itens', () => {
    expect(computeShares(9999, { mode: 'items', entries: [], items }).ok).toBe(false);
  });
});

describe('divisão por ajuste (personalizada)', () => {
  it('parte igual + ajuste de cada um', () => {
    // R$ 100 entre 2; a paga R$ 10 a mais
    expect(shares(10000, { mode: 'adjust', entries: [{ id: 'a', value: 1000 }, { id: 'b', value: 0 }] }))
      .toEqual([{ id: 'a', amount: 5500 }, { id: 'b', amount: 4500 }]);
  });
  it('não deixa parte negativa', () => {
    expect(computeShares(1000, { mode: 'adjust', entries: [{ id: 'a', value: -1100 }, { id: 'b', value: 0 }] }).ok).toBe(false);
    // -900 ainda é válido: a parte igual é 950 e a fica com 50
    expect(computeShares(1000, { mode: 'adjust', entries: [{ id: 'a', value: -900 }, { id: 'b', value: 0 }] }).ok).toBe(true);
  });
});

describe('5. despesa com dois pagadores (exemplo do prompt)', () => {
  // Total R$ 300; A pagou 200, B pagou 100; divide entre A, B e C
  const payers = [{ id: 'a', amount: 20000 }, { id: 'b', amount: 10000 }];
  const s = shares(30000, eq(['a', 'b', 'c']));
  const e = expenseEffect(payers, s);
  it('saldos líquidos: A +100, B 0, C -100', () => {
    expect(e.net).toEqual({ a: 10000, c: -10000 });
  });
  it('C deve R$ 100 a A; B não deve nada', () => {
    expect(debtBetween(e.pairs, 'c', 'a')).toBe(10000);
    expect(debtBetween(e.pairs, 'c', 'b')).toBe(0);
    expect(effectConsistent(e)).toBe(true);
  });
});

describe('6. participantes que não incluem o pagador', () => {
  it('A paga R$ 60 para B e C: cada um deve R$ 30 a A', () => {
    const e = expenseEffect([{ id: 'a', amount: 6000 }], shares(6000, eq(['b', 'c'])));
    expect(e.net).toEqual({ a: 6000, b: -3000, c: -3000 });
    expect(debtBetween(e.pairs, 'b', 'a')).toBe(3000);
    expect(debtBetween(e.pairs, 'c', 'a')).toBe(3000);
  });
});

describe('13. arredondamento de centavos', () => {
  it('R$ 100 entre 3: 33,34 + 33,33 + 33,33', () => {
    expect(shares(10000, eq(['a', 'b', 'c'])).map(x => x.amount)).toEqual([3334, 3333, 3333]);
  });
  it('dois pagadores e divisão que não fecha: pares e líquidos continuam exatos', () => {
    // O caso que quebra um rateio ingênuo por pessoa: 100 pago 50/50, dividido em 3
    const e = expenseEffect([{ id: 'a', amount: 50 }, { id: 'b', amount: 50 }], shares(100, eq(['a', 'b', 'c'])));
    expect(effectConsistent(e)).toBe(true);
    expect(Object.values(e.net).reduce((x, y) => x + y, 0)).toBe(0);
  });
  it('invariantes em 500 despesas aleatórias', () => {
    let seed = 42;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n; };
    for (let t = 0; t < 500; t++) {
      const people = ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, 2 + rnd(5));
      const total = 1 + rnd(1_000_000);
      const np = 1 + rnd(Math.min(3, people.length));
      const cuts = Array.from({ length: np }, () => 1 + rnd(100));
      const paid = (() => { const p = people.slice(0, np); const w = cuts; const tw = w.reduce((a, b) => a + b, 0); let left = total; return p.map((id, i) => { const v = i === np - 1 ? left : Math.floor(total * w[i] / tw); left -= v; return { id, amount: v }; }).filter(x => x.amount > 0); })();
      const s = shares(total, { mode: 'shares', entries: people.map(id => ({ id, value: rnd(4) + (id === 'a' ? 1 : 0) })) });
      expect(sum(s)).toBe(total);
      const e = expenseEffect(paid, s);
      expect(effectConsistent(e)).toBe(true);
      expect(Object.values(e.net).reduce((x, y) => x + y, 0)).toBe(0);
    }
  });
});

describe('efeitos e saldos', () => {
  it('pagamento reduz a dívida e somar/desfazer volta ao zero', () => {
    const e = expenseEffect([{ id: 'a', amount: 6000 }], shares(6000, eq(['a', 'b'])));
    const pay = settlementEffect('b', 'a', 3000);
    const total = addEffect(e, pay);
    expect(total).toEqual({ net: {}, pairs: {} });
    expect(subEffect(total, pay)).toEqual(e);
  });
  it('saldo por moeda some quando zera', () => {
    const e = expenseEffect([{ id: 'a', amount: 100 }], shares(100, eq(['b'])));
    let b = applyToBalances({}, 'BRL', e);
    expect(b.BRL.net).toEqual({ a: 100, b: -100 });
    expect(personView(b.BRL, 'b')).toEqual([{ id: 'a', amount: -100 }]);
    expect(balanceIsZero(b, 'b')).toBe(false);
    b = applyToBalances(b, 'BRL', e, -1);
    expect(b).toEqual({});
    expect(balanceIsZero(b, 'b')).toBe(true);
  });
});

describe('validação da despesa', () => {
  const base = (): ExpenseInput => {
    const r = buildExpense({
      groupId: 'g1', description: 'Mercado', amount: 9000, currency: 'BRL', date: '2026-12-11',
      payers: [{ id: 'a', amount: 9000 }], split: eq(['a', 'b', 'c']), notes: '', deleted: false,
    });
    if (!r.ok) throw new Error(r.error);
    return r.value;
  };
  it('aceita uma despesa bem formada e calcula o efeito', () => {
    const v = validateExpense(base(), new Set(['a', 'b', 'c']));
    expect(v.ok && v.effect.net).toEqual({ a: 6000, b: -3000, c: -3000 });
  });
  it('recusa partes adulteradas (o servidor não confia na tela)', () => {
    const d = base();
    d.shares = [{ id: 'a', amount: 0 }, { id: 'b', amount: 4500 }, { id: 'c', amount: 4500 }];
    expect(validateExpense(d).ok).toBe(false);
  });
  it('recusa pagadores que não somam o total', () => {
    const d = base();
    d.payers = [{ id: 'a', amount: 8000 }];
    expect(validateExpense(d).ok).toBe(false);
  });
  it('recusa quem não é do squad', () => {
    expect(validateExpense(base(), new Set(['a', 'b'])).ok).toBe(false);
  });
  it('recusa involved inconsistente, data e moeda inválidas', () => {
    expect(validateExpense({ ...base(), involved: ['a'] }).ok).toBe(false);
    expect(validateExpense({ ...base(), date: '2026-02-30' }).ok).toBe(false);
    expect(validateExpense({ ...base(), currency: 'real' }).ok).toBe(false);
    expect(validateExpense({ ...base(), amount: 9000.5 }).ok).toBe(false);
  });
  it('lista os campos alterados', () => {
    expect(changedFields(base(), { ...base(), amount: 1, description: 'x' })).toEqual(['description', 'amount']);
    expect(changedFields(undefined, base())).toEqual([]);
  });
});

describe('membros sem conta', () => {
  it('ids de fantasma são reconhecíveis', () => {
    const id = newGhostId();
    expect(isGhost(id)).toBe(true);
    expect(id).toMatch(/^g_[a-z0-9]{16}$/);
    expect(isGhost('Xy7abcDEF123')).toBe(false);
  });
});
