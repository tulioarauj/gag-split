// Baixa uma tabela pronta (domínio: expensesTable) como CSV, no formato que o Excel brasileiro abre direto.
import { toCsv, type Table } from '@gagsplit/domain';

export function downloadCsv(t: Table, base: string) {
  const url = URL.createObjectURL(new Blob([toCsv(t)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${base}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
