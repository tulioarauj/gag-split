// Botão para baixar uma lista de despesas em CSV (abre no Excel, Planilhas Google e Numbers).
import type { Table } from '@gagsplit/domain';
import { downloadCsv } from '../lib/exportFile';
import { Button } from './ui';
import { Icon } from './Icon';

export function ExportButtons({ table, base, label = 'Exportar CSV' }: { table: () => Table; base: string; label?: string }) {
  return (
    <Button size="sm" inline onClick={() => downloadCsv(table(), base)}><Icon name="download" size={18} /> {label}</Button>
  );
}
