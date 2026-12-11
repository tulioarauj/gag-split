// Fase 4: categorias, busca e relatórios.
import { describe, expect, it } from 'vitest';
import {
  buildExpense, matchesFilter, monthlySpending, monthRange, shiftMonth, spendingReport, suggestCategory, validateExpense,
  type ReportExpense,
} from '../src';

const exp = (o: Partial<ReportExpense> & { me?: number; other?: number }): ReportExpense => ({
  groupId: 'g1', description: 'Mercado', notes: '', amount: (o.me ?? 1000) + (o.other ?? 1000), currency: 'BRL', date: '2026-12-05',
  shares: [{ id: 'eu', amount: o.me ?? 1000 }, { id: 'ela', amount: o.other ?? 1000 }], payers: [{ id: 'ela', amount: 2000 }],
  deleted: false, status: 'posted', ...o,
});

describe('categorias', () => {
  it('sugere pela descrição, sem acento e por palavra inteira', () => {
    expect(suggestCategory('Uber pro aeroporto')).toBe('transport');
    expect(suggestCategory('Farmácia')).toBe('health');
    expect(suggestCategory('Conta de LUZ')).toBe('bills');
    expect(suggestCategory('Barbearia')).toBe(null); // "bar" não casa dentro de outra palavra
    expect(suggestCategory('')).toBe(null);
  });
  it('categoria inválida ou em pagamento é recusada', () => {
    const base = { groupId: null, description: 'Uber', amount: 100, currency: 'BRL', date: '2026-12-11',
      payers: [{ id: 'a', amount: 100 }], split: { mode: 'equal' as const, entries: [{ id: 'a', value: 1 }, { id: 'b', value: 1 }] }, notes: '', deleted: false };
    const ok = buildExpense({ ...base, category: 'transport' });
    expect(ok.ok).toBe(true);
    expect(buildExpense({ ...base, category: 'nada' as never }).ok).toBe(false);
    if (ok.ok) expect(validateExpense({ ...ok.value, kind: 'payment' }).ok).toBe(false);
  });
});

describe('busca', () => {
  it('todas as palavras, sem acento, na descrição ou nas observações', () => {
    const e = exp({ description: 'Jantar no Açaí', notes: 'aniversário da Bia' });
    expect(matchesFilter(e, { text: 'acai bia' })).toBe(true);
    expect(matchesFilter(e, { text: 'acai caio' })).toBe(false);
  });
  it('filtros de squad, período, categoria, tipo e excluídas', () => {
    const e = exp({ category: 'food', groupId: null, date: '2026-11-30' });
    expect(matchesFilter(e, { groupId: null })).toBe(true);
    expect(matchesFilter(e, { groupId: 'g1' })).toBe(false);
    expect(matchesFilter(e, { from: '2026-12-01' })).toBe(false);
    expect(matchesFilter(e, { categories: ['food', 'bills'] })).toBe(true);
    expect(matchesFilter(exp({}), { categories: ['other'] })).toBe(true); // sem categoria = Outros
    expect(matchesFilter(exp({ kind: 'payment' }), { kind: 'expense' })).toBe(false);
    expect(matchesFilter(exp({ deleted: true }), {})).toBe(false);
    expect(matchesFilter(exp({ deleted: true }), { includeDeleted: true })).toBe(true);
  });
});

describe('relatórios', () => {
  it('soma só a minha parte, só despesas válidas e na moeda pedida', () => {
    const list = [
      exp({ me: 3000, category: 'food' }),
      exp({ me: 500, category: 'transport', groupId: null }),
      exp({ me: 1000, category: 'food', date: '2026-11-20' }),            // fora do mês
      exp({ me: 9999, kind: 'payment' }),                                  // pagamento não é gasto
      exp({ me: 9999, deleted: true }), exp({ me: 9999, status: 'rejected' }),
      exp({ me: 7000, currency: 'USD' }),
      exp({ me: 0, other: 2000 }),                                         // fora da divisão
    ];
    const { from, to } = monthRange('2026-12');
    const r = spendingReport(list, 'eu', 'BRL', from, to);
    expect(r.total).toBe(3500);
    expect(r.count).toBe(2);
    expect(r.byCategory).toEqual([{ id: 'food', amount: 3000 }, { id: 'transport', amount: 500 }]);
    expect(r.byGroup).toEqual([{ groupId: 'g1', amount: 3000 }, { groupId: null, amount: 500 }]);
  });
  it('meses: intervalo, virada de ano e série com zeros', () => {
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    const m = monthlySpending([exp({ me: 100, date: '2026-10-02' }), exp({ me: 50, date: '2026-12-31' })], 'eu', 'BRL', '2026-12', 3);
    expect(m).toEqual([{ month: '2026-10', amount: 100 }, { month: '2026-11', amount: 0 }, { month: '2026-12', amount: 50 }]);
  });
});
