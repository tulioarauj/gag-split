// Exportar despesas em CSV. Só monta as linhas e o texto: o download é feito no app.
// Valores saem na unidade da moeda (R$ 12,34 -> 12.34), calculados a partir dos centavos inteiros.
import { minorUnits } from './money';
import { categoryOf } from './category';
import { myShareOf, type ReportExpense } from './report';

export type Cell = string | number;
export interface Table { header: string[]; rows: Cell[][] }

export const toUnits = (minor: number, currency: string) => minor / 10 ** minorUnits(currency);

const STATUS: Record<string, string> = { posted: 'Lançada', pending: 'Enviando', rejected: 'Recusada' };

export function expensesTable(items: ReportExpense[],
  me: string, nameOf: (id: string) => string, groupName: (gid: string | null) => string): Table {
  const header = ['Data', 'Descrição', 'Tipo', 'Categoria', 'Squad', 'Moeda', 'Valor total', 'Quem pagou', 'Você pagou', 'Sua parte', 'Seu saldo nesta conta', 'Situação', 'Observações'];
  const rows = items.map(e => {
    const paid = e.payers.find(p => p.id === me)?.amount ?? 0, share = myShareOf(e, me);
    const isPay = e.kind === 'payment';
    return [
      e.date, isPay ? `Pagamento: ${nameOf(e.payers[0]?.id ?? '')} → ${nameOf(e.shares[0]?.id ?? '')}` : e.description,
      isPay ? 'Pagamento' : 'Despesa', isPay ? '' : categoryOf(e.category).label, groupName(e.groupId), e.currency,
      toUnits(e.amount, e.currency), e.payers.map(p => nameOf(p.id)).join(', '),
      toUnits(paid, e.currency), toUnits(share, e.currency), toUnits(paid - share, e.currency),
      e.deleted ? 'Excluída' : STATUS[e.status] ?? '', e.notes ?? '',
    ];
  });
  return { header, rows };
}

/** CSV no jeito que o Excel brasileiro abre direto: ";" entre colunas, vírgula decimal e BOM UTF-8. */
export function toCsv(t: Table): string {
  const q = (c: Cell) => {
    const s = typeof c === 'number' ? String(c).replace('.', ',') : c;
    // Fórmula disfarçada (=, +, -, @) vira texto: evita injeção de fórmula ao abrir na planilha
    const safe = typeof c === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return '\uFEFF' + [t.header, ...t.rows].map(r => r.map(q).join(';')).join('\r\n') + '\r\n';
}
