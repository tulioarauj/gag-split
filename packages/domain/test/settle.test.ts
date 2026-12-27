// Fase 3: acertos (pagamentos), simplificação de dívidas e Pix copia e cola.
import { describe, expect, it } from 'vitest';
import {
  buildPayment, computeShares, crc16, expenseEffect, pairTransfers, pixPayload, pixText, settlementEffect,
  EXACT_SIMPLIFY_MAX, simplifyDebts, simplifyDebtsGreedy, suggestTransfers, validateExpense, addEffect, balancesOf, groupSettled, groupView, personSettled, type Effect, type SplitSpec,
} from '../src';

const eq = (ids: string[]): SplitSpec => ({ mode: 'equal', entries: ids.map(id => ({ id, value: 1 })) });
function effectOf(payer: string, amount: number, ids: string[]): Effect {
  const r = computeShares(amount, eq(ids));
  if (!r.ok) throw new Error(r.error);
  return expenseEffect([{ id: payer, amount }], r.shares);
}
/** Aplica as transferências sugeridas e confere que o squad fica quite na visão dele. */
function settles(e: Effect, simplify: boolean) {
  let cur = e;
  for (const t of suggestTransfers(e, simplify)) cur = addEffect(cur, settlementEffect(t.from, t.to, t.amount));
  return groupSettled({ BRL: cur }, simplify);
}

describe('pagamento (acerto)', () => {
  it('tem o mesmo efeito de settlementEffect', () => {
    const b = buildPayment({ groupId: 'g', from: 'ana', to: 'bia', amount: 5000, currency: 'BRL', date: '2026-12-11' });
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    const v = validateExpense(b.value);
    expect(v.ok && v.effect).toEqual(settlementEffect('ana', 'bia', 5000));
    expect(b.value.kind).toBe('payment');
    expect(b.value.involved).toEqual(['ana', 'bia']);
  });
  it('pagamento parcial reduz a dívida sem zerar', () => {
    const e = effectOf('bia', 9000, ['ana', 'bia', 'caio']); // ana e caio devem 30 cada a bia
    const after = addEffect(e, settlementEffect('ana', 'bia', 1000));
    expect(after.net.ana).toBe(-2000);
    expect(after.net.bia).toBe(5000);
  });
  it('recusa pagamento para si mesma e com mais de um pagador', () => {
    expect(buildPayment({ groupId: null, from: 'ana', to: 'ana', amount: 100, currency: 'BRL', date: '2026-12-11' }).ok).toBe(false);
    const b = buildPayment({ groupId: null, from: 'ana', to: 'bia', amount: 100, currency: 'BRL', date: '2026-12-11' });
    if (!b.ok) throw new Error();
    const two = { ...b.value, payers: [{ id: 'ana', amount: 50 }, { id: 'caio', amount: 50 }], involved: ['ana', 'caio', 'bia'] };
    expect(validateExpense(two).ok).toBe(false);
  });
  it('registros antigos sem kind continuam válidos como despesa', () => {
    const r = computeShares(100, eq(['a', 'b']));
    if (!r.ok) throw new Error();
    const d = { groupId: null, description: 'x', amount: 100, currency: 'BRL', date: '2026-12-11', payers: [{ id: 'a', amount: 100 }],
      split: eq(['a', 'b']), shares: r.shares, involved: ['a', 'b'], notes: '', deleted: false };
    expect(validateExpense(d).ok).toBe(true);
    expect(validateExpense({ ...d, kind: 'outro' as never }).ok).toBe(false);
  });
});

describe('simplificação de dívidas', () => {
  it('ciclo A→B→C→A vira zero transferências', () => {
    expect(simplifyDebts({})).toEqual([]);
    let e = addEffect(effectOf('a', 1000, ['b']), effectOf('b', 1000, ['c']));
    e = addEffect(e, effectOf('c', 1000, ['a']));
    expect(e.net).toEqual({});
    expect(suggestTransfers(e, true)).toEqual([]);
    expect(pairTransfers(e.pairs).length).toBe(3); // sem simplificar, cada par acerta
  });
  it('usa no máximo n-1 transferências e zera todo mundo', () => {
    let e = effectOf('a', 12000, ['a', 'b', 'c', 'd']);
    e = addEffect(e, effectOf('b', 8000, ['a', 'b', 'c', 'd']));
    e = addEffect(e, effectOf('c', 333, ['a', 'd']));
    const t = suggestTransfers(e, true);
    expect(t.length).toBeLessThanOrEqual(3);
    expect(t.every(x => x.amount > 0 && x.from !== x.to)).toBe(true);
    expect(settles(e, true)).toBe(true);
    expect(settles(e, false)).toBe(true);
  });
  it('é determinística', () => {
    const net = { x: 500, y: 500, z: -1000 };
    expect(simplifyDebts(net)).toEqual([{ from: 'z', to: 'x', amount: 500 }, { from: 'z', to: 'y', amount: 500 }]);
    expect(simplifyDebts({ z: -1000, y: 500, x: 500 })).toEqual(simplifyDebts(net));
  });
  it('acha o mínimo onde casar maior com maior usa uma transferência a mais', () => {
    const net = { ana: 400, bia: 300, caio: 200, duda: 100, edu: -500, fabio: -400, gil: -100 };
    expect(simplifyDebtsGreedy(net)).toHaveLength(5);
    expect(simplifyDebts(net)).toEqual([
      { from: 'fabio', to: 'ana', amount: 400 }, { from: 'edu', to: 'bia', amount: 300 },
      { from: 'edu', to: 'caio', amount: 200 }, { from: 'gil', to: 'duda', amount: 100 },
    ]);
  });
  it('sempre usa o mínimo de transferências e zera todo mundo (comparado com busca completa)', () => {
    /** Mínimo por força bruta: n - máximo de grupos de soma zero. */
    function minimum(v: number[]): number {
      const n = v.length, N = 1 << n, sum = new Array<number>(N).fill(0), dp = new Array<number>(N).fill(0);
      for (let m = 1; m < N; m++) {
        for (let i = 0; i < n; i++) if (m >> i & 1) { sum[m] = sum[m ^ (1 << i)] + v[i]; break; }
        for (let i = 0; i < n; i++) if (m >> i & 1) dp[m] = Math.max(dp[m], dp[m ^ (1 << i)]);
        if (sum[m] === 0) dp[m]++;
      }
      return n - dp[N - 1];
    }
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let k = 0; k < 1500; k++) {
      const n = 2 + (k % 9);
      const v = Array.from({ length: n - 1 }, () => (Math.floor(rnd() * 12) - 6) * 100);
      v.push(-v.reduce((a, b) => a + b, 0));
      const net = Object.fromEntries(v.map((x, i) => [`p${i}`, x]));
      const t = simplifyDebts(net), left = { ...net };
      for (const x of t) { expect(x.amount > 0 && x.from !== x.to).toBe(true); left[x.from] += x.amount; left[x.to] -= x.amount; }
      expect(Object.values(left).every(x => x === 0)).toBe(true);
      expect(t.length).toBe(minimum(v.filter(Boolean)));
    }
  });
  it(`com ${EXACT_SIMPLIFY_MAX} pessoas com saldo continua rápida; acima disso volta à aproximação`, () => {
    const people = (n: number) => {
      const v = Array.from({ length: n - 1 }, (_, i) => (i % 2 ? -1 : 1) * (100003 + i * 7919));
      v.push(-v.reduce((a, b) => a + b, 0));
      return Object.fromEntries(v.map((x, i) => [`u${String(i).padStart(2, '0')}`, x]));
    };
    const big = people(EXACT_SIMPLIFY_MAX), t0 = performance.now();
    const t = simplifyDebts(big);
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(t.length).toBeLessThanOrEqual(EXACT_SIMPLIFY_MAX - 1);
    const huge = people(EXACT_SIMPLIFY_MAX + 5);
    expect(simplifyDebts(huge)).toEqual(simplifyDebtsGreedy(huge).sort((a, b) => b.amount - a.amount || (a.from < b.from ? -1 : 1)));
  });
});

describe('Pix copia e cola', () => {
  it('CRC16-CCITT de referência', () => {
    expect(crc16('123456789')).toBe('29B1');
    // Exemplo do manual do BR Code (Banco Central)
    const ex = '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304';
    expect(crc16(ex)).toBe('1D3D');
  });
  it('monta o código com valor, nome e cidade normalizados', () => {
    const p = pixPayload({ key: '+5511912345678', name: 'Joana d’Arc Gonçalves da Silva', amount: 12345 });
    expect(p).toContain('0014br.gov.bcb.pix0114+5511912345678');
    expect(p).toContain('5406123.45');
    expect(p).toContain('5924JOANA D ARC GONCALVES DA6006BRASIL');
    expect(p).toContain('6006BRASIL');
    expect(p.slice(-8, -4)).toBe('6304');
    expect(crc16(p.slice(0, -4))).toBe(p.slice(-4));
    expect(pixText('Joana d’Arc Gonçalves da Silva', 25)).toBe('JOANA D ARC GONCALVES DA');
  });
  it('sem valor não leva o campo 54', () => {
    expect(pixPayload({ key: 'a@b.co', name: 'Ana' })).not.toContain('5406');
    expect(pixPayload({ key: 'a@b.co', name: 'Ana', amount: 5 })).toContain('54040.05');
  });
});

describe('visão do squad', () => {
  it('simplificada: quem deve a quem sai das transferências, com os mesmos saldos líquidos', () => {
    // a pagou 30 por a,b,c; b pagou 30 por a,b,c: c deve 10 a a e 10 a b; a e b se cancelam
    const e = addEffect(effectOf('a', 3000, ['a', 'b', 'c']), effectOf('b', 3000, ['a', 'b', 'c']));
    const v = groupView({ BRL: e }, true).BRL;
    expect(v.net).toEqual(e.net);
    expect(suggestTransfers(v, false)).toEqual(simplifyDebts(e.net).sort((x, y) => y.amount - x.amount || (x.from + x.to < y.from + y.to ? -1 : 1)));
  });
  it('ciclo: quite na visão simplificada, não na crua', () => {
    let e = addEffect(effectOf('a', 1000, ['b']), effectOf('b', 1000, ['c']));
    e = addEffect(e, effectOf('c', 1000, ['a']));
    expect(groupSettled({ BRL: e }, true)).toBe(true);
    expect(groupSettled({ BRL: e }, false)).toBe(false);
    expect(personSettled({ BRL: e }, 'a', true)).toBe(true);
    expect(personSettled({ BRL: e }, 'a', false)).toBe(false);
  });
});

describe('balancesOf (saldo de um período)', () => {
  const exp = (payer: string, amount: number, ids: string[], extra: { status?: string; deleted?: boolean } = {}) => {
    const r = computeShares(amount, eq(ids));
    if (!r.ok) throw new Error(r.error);
    return { currency: 'BRL', payers: [{ id: payer, amount }], shares: r.shares, status: 'posted', ...extra };
  };
  it('soma só os lançados e zera com o pagamento do período', () => {
    const items = [exp('a', 10000, ['a', 'b']), exp('a', 5000, ['a', 'b'], { deleted: true }), exp('b', 3000, ['a', 'b'], { status: 'pending' })];
    expect(balancesOf(items).BRL.net).toEqual({ a: 5000, b: -5000 });
    const p = buildPayment({ groupId: 'g', from: 'b', to: 'a', amount: 5000, currency: 'BRL', date: '2026-11-30' });
    if (!p.ok) throw new Error(p.error);
    expect(groupSettled(balancesOf([...items, { ...p.value, status: 'posted' }]), false)).toBe(true);
  });
  it('lista vazia dá saldo vazio', () => expect(balancesOf([])).toEqual({}));
});
