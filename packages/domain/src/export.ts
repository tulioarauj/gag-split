// Exportar despesas em CSV. Só monta as linhas e o texto: o download é feito no app.
// Valores saem na unidade da moeda (R$ 12,34 -> 12.34), calculados a partir dos centavos inteiros.
import { minorUnits } from './money';
import { categoryOf } from './category';
import { myShareOf, type ReportExpense } from './report';

export type Cell = string | number;
export interface Table { header: string[]; rows: Cell[][] }

export const toUnits = (minor: number, currency: string) => minor / 10 ** minorUnits(currency);

const STATUS: Record<string, string> = { posted: 'Lançada', pending: 'Enviando', awaiting: 'Aguardando aceite', rejected: 'Recusada' };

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

/**
 * Planilha de um squad: uma linha por despesa ou pagamento e uma coluna por pessoa com o saldo dela
 * naquela conta (quanto pagou menos a parte dela; positivo = tem a receber). No fim, uma linha de saldo
 * por moeda. Contas excluídas e recusadas ficam de fora, porque não contam no saldo.
 * Colunas: quem está no squad agora, mais quem saiu e aparece em alguma conta (com "(saiu)" no nome).
 * Quem saiu sem conta lançada, e o lugar sem conta que alguém assumiu, não ganham coluna.
 */
export function groupTable(items: ReportExpense[], people: { id: string; name: string; active: boolean }[]): Table {
  const live = items.filter(e => !e.deleted && e.status !== 'rejected');
  const seen = new Set(live.flatMap(e => [...e.payers, ...e.shares].map(s => s.id)));
  const ids = people.filter(p => p.active).map(p => p.id);
  for (const id of seen) if (!ids.includes(id)) ids.push(id);
  const nameOf = (id: string) => {
    const p = people.find(x => x.id === id);
    return !p ? 'Pessoa que saiu' : p.active ? p.name : `${p.name} (saiu)`;
  };
  const header = ['Data', 'Descrição', 'Tipo', 'Categoria', 'Moeda', 'Valor total', 'Quem pagou', ...ids.map(nameOf), 'Observações'];
  const net = (e: ReportExpense, id: string) => (e.payers.find(p => p.id === id)?.amount ?? 0) - (e.shares.find(s => s.id === id)?.amount ?? 0);
  const rows: Cell[][] = live.map(e => {
    const isPay = e.kind === 'payment';
    return [
      e.date, isPay ? `Pagamento: ${nameOf(e.payers[0]?.id ?? '')} → ${nameOf(e.shares[0]?.id ?? '')}` : e.description,
      isPay ? 'Pagamento' : 'Despesa', isPay ? '' : categoryOf(e.category).label, e.currency,
      toUnits(e.amount, e.currency), e.payers.map(p => nameOf(p.id)).join(', '),
      ...ids.map(id => toUnits(net(e, id), e.currency)), e.notes ?? '',
    ];
  });
  // Saldo somado em centavos inteiros, por moeda
  for (const c of [...new Set(live.map(e => e.currency))].sort()) {
    const sum = ids.map(id => live.filter(e => e.currency === c).reduce((a, e) => a + net(e, id), 0));
    rows.push(['', 'Saldo', '', '', c, '', '', ...sum.map(v => toUnits(v, c)), '']);
  }
  return { header, rows };
}
