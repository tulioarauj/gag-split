import { describe, expect, it } from 'vitest';
import { expensesTable, toCsv, type ReportExpense } from '../src';

const e = (over: Partial<ReportExpense> = {}): ReportExpense => ({
  groupId: 'g1', description: 'Mercado', notes: '', amount: 9001, currency: 'BRL', date: '2026-12-11',
  shares: [{ id: 'ana', amount: 4501 }, { id: 'bia', amount: 4500 }], payers: [{ id: 'ana', amount: 9001 }],
  deleted: false, category: 'groceries', status: 'posted', ...over,
});
const names: Record<string, string> = { ana: 'Ana', bia: 'Bia' };

describe('exportar', () => {
  it('monta as linhas com valores na unidade da moeda e o seu saldo', () => {
    const t = expensesTable([e(), e({ kind: 'payment', amount: 4500, payers: [{ id: 'bia', amount: 4500 }], shares: [{ id: 'ana', amount: 4500 }], category: undefined })],
      'ana', id => names[id], () => 'Viagem');
    expect(t.rows[0]).toEqual(['2026-12-11', 'Mercado', 'Despesa', 'Mercado', 'Viagem', 'BRL', 90.01, 'Ana', 90.01, 45.01, 45, 'Lançada', '']);
    expect(t.rows[1].slice(0, 3)).toEqual(['2026-12-11', 'Pagamento: Bia → Ana', 'Pagamento']);
    expect(t.rows[1][10]).toBe(-45);
  });

  it('CSV para o Excel brasileiro: ponto e vírgula, vírgula decimal, aspas e sem fórmulas', () => {
    const csv = toCsv({ header: ['A', 'B', 'C'], rows: [['=1+1', 'a;b "x"', 12.5]] });
    expect(csv.startsWith('\uFEFFA;B;C\r\n')).toBe(true);
    expect(csv).toContain(`'=1+1;"a;b ""x""";12,5`);
  });

  it('iene não tem centavos', () => {
    const t = expensesTable([e({ currency: 'JPY', amount: 1500, shares: [{ id: 'ana', amount: 1500 }], payers: [{ id: 'ana', amount: 1500 }] })], 'ana', id => names[id], () => '');
    expect(t.rows[0][6]).toBe(1500);
  });
});
