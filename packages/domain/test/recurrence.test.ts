import { describe, expect, it } from 'vitest';
import { buildInstallment, installmentAmount, installmentDescription, occurrenceDate, ruleError, type ExpenseTemplate } from '../src';

const t = (over: Partial<ExpenseTemplate> = {}): ExpenseTemplate => ({
  groupId: 'g1', description: 'Geladeira', amount: 300001, currency: 'BRL', date: '2027-01-31',
  payers: [{ id: 'a', amount: 300001 }], split: { mode: 'equal', entries: [{ id: 'a', value: 0 }, { id: 'b', value: 0 }] },
  notes: '', deleted: false, ...over,
});

describe('repetições', () => {
  it('dia 31 vira o último dia do mês, sem escorregar', () => {
    expect([0, 1, 2, 3].map(i => occurrenceDate('2027-01-31', 'monthly', i))).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    expect(occurrenceDate('2028-01-31', 'monthly', 1)).toBe('2028-02-29');
    expect(occurrenceDate('2027-11-15', 'monthly', 3)).toBe('2028-02-15');
    expect(occurrenceDate('2028-02-29', 'yearly', 1)).toBe('2029-02-28');
    expect(occurrenceDate('2027-12-28', 'weekly', 1)).toBe('2028-01-04');
  });

  it('total em N vezes: sobra na primeira, e a soma fecha', () => {
    const rule = { freq: 'monthly' as const, count: 10, amountMode: 'total' as const };
    const v = Array.from({ length: 10 }, (_, i) => installmentAmount(rule, 300001, i));
    expect(v[0]).toBe(30001); expect(v[1]).toBe(30000);
    expect(v.reduce((a, b) => a + b, 0)).toBe(300001);
  });

  it('monta a parcela com descrição, data e partes', () => {
    const r = buildInstallment(t(), { freq: 'monthly', count: 10, amountMode: 'total' }, 2);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.description).toBe('Geladeira (3/10)');
    expect(r.value.date).toBe('2027-03-31');
    expect(r.value.amount).toBe(30000);
    expect(r.value.payers).toEqual([{ id: 'a', amount: 30000 }]);
    expect(r.value.shares.reduce((a, s) => a + s.amount, 0)).toBe(30000);
  });

  it('valores exatos são ajustados na mesma proporção', () => {
    const r = buildInstallment(t({ amount: 1000, payers: [{ id: 'a', amount: 1000 }], split: { mode: 'exact', entries: [{ id: 'a', value: 700 }, { id: 'b', value: 300 }] } }),
      { freq: 'weekly', count: 3, amountMode: 'total' }, 1);
    expect(r.ok && r.value.shares).toEqual([{ id: 'a', amount: 233 }, { id: 'b', amount: 100 }]);
  });

  it('cada parcela com o valor cheio, e sem fim', () => {
    const r = buildInstallment(t({ amount: 5000, payers: [{ id: 'a', amount: 5000 }] }), { freq: 'monthly', count: null, amountMode: 'each' }, 5);
    expect(r.ok && [r.value.amount, r.value.description]).toEqual([5000, 'Geladeira']);
  });

  it('recusa regras inválidas e divisão por itens', () => {
    expect(ruleError({ freq: 'monthly', count: null, amountMode: 'total' }, 100)).toBeTruthy();
    expect(ruleError({ freq: 'monthly', count: 1, amountMode: 'each' }, 100)).toBeTruthy();
    expect(buildInstallment(t({ split: { mode: 'items', entries: [], items: [] } }), { freq: 'monthly', count: 2, amountMode: 'each' }, 0).ok).toBe(false);
    expect(installmentDescription('x'.repeat(120), { freq: 'monthly', count: 12, amountMode: 'each' }, 11).length).toBe(120);
  });
});
