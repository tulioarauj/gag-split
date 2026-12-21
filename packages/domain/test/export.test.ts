import { describe, expect, it } from 'vitest';
import { expensesTable, groupTable, toCsv, type ReportExpense } from '../src';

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

describe('exportar o squad', () => {
  const people = [{ id: 'ana', name: 'Ana', active: true }, { id: 'bia', name: 'Bia', active: true }];
  it('uma coluna por pessoa com o saldo da conta e o saldo somado no fim', () => {
    const t = groupTable([
      e(),
      e({ kind: 'payment', amount: 4501, payers: [{ id: 'bia', amount: 4501 }], shares: [{ id: 'ana', amount: 4501 }], category: undefined }),
      e({ description: 'Apagada', deleted: true }),
      e({ description: 'Recusada', status: 'rejected' }),
    ], people);
    expect(t.header).toEqual(['Data', 'Descrição', 'Tipo', 'Categoria', 'Moeda', 'Valor total', 'Quem pagou', 'Ana', 'Bia', 'Observações']);
    expect(t.rows).toEqual([
      ['2026-12-11', 'Mercado', 'Despesa', 'Mercado', 'BRL', 90.01, 'Ana', 45, -45, ''],
      ['2026-12-11', 'Pagamento: Bia → Ana', 'Pagamento', '', 'BRL', 45.01, 'Bia', -45.01, 45.01, ''],
      ['', 'Saldo', '', '', 'BRL', '', '', -0.01, 0.01, ''],
    ]);
  });

  it('quem saiu ganha coluna só se aparece numa conta; cada moeda tem o seu saldo', () => {
    const all = [...people, { id: 'cid', name: 'Cid', active: false }, { id: 'ghost', name: 'Rayane', active: false }, { id: 'old', name: 'Ana', active: false }];
    const t = groupTable([e(), e({ currency: 'USD', payers: [{ id: 'cid', amount: 9001 }] })], all);
    expect(t.header.slice(7)).toEqual(['Ana', 'Bia', 'Cid (saiu)', 'Observações']);
    expect(t.rows[1][6]).toBe('Cid (saiu)');
    expect(t.rows.slice(-2).map(r => [r[4], ...r.slice(7, 10)])).toEqual([['BRL', 45, -45, 0], ['USD', -45.01, -45, 90.01]]);
  });
});
