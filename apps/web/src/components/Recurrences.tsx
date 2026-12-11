// "Próximas parcelas": repetições ativas, com a próxima data e valor; dá para mudar as próximas ou parar.
import { useState, type FormEvent } from 'react';
import { buildInstallment, FREQS, formatDay, installmentDescription, type RecurrenceRule } from '@gagsplit/domain';
import type { Query } from 'firebase/firestore';
import { cancelRecurrence, updateRecurrence, type Recurrence } from '../lib/recurrences';
import { callError } from '../lib/groups';
import { useLiveQuery } from '../state/live';
import { Button, Sheet, TextInput } from './ui';
import { MoneyInput, money } from './finance';
import { Icon } from './Icon';
import { useToast } from './Toasts';

const ruleOf = (r: Recurrence): RecurrenceRule => ({ freq: r.freq, count: r.count, amountMode: r.amountMode });

export function RecurrencesCard({ q, cacheKey, filter, title = 'Próximas parcelas' }: {
  q: Query | null; cacheKey: string; filter?: (r: Recurrence) => boolean; title?: string;
}) {
  const live = useLiveQuery<Recurrence>(q, cacheKey);
  const [editing, setEditing] = useState<Recurrence | null>(null);
  const toast = useToast();
  const list = (live.data as Recurrence[]).filter(r => !filter || filter(r));
  if (!list.length) return null;
  return (
    <section aria-labelledby={`h-${cacheKey}`}>
      <h2 id={`h-${cacheKey}`} className="section-title">{title}</h2>
      <div className="card card--flush">
        {list.map(r => {
          const next = buildInstallment(r.template, ruleOf(r), r.next);
          const every = FREQS.find(f => f.id === r.freq)?.every ?? '';
          return (
            <div className="list-item" key={r.id}>
              <Icon name="repeat" />
              <span className="list-item__label">
                {installmentDescription(r.template.description, ruleOf(r), r.next)}
                <small>
                  {formatDay(r.nextDate)} · {next.ok ? money(next.value.amount, r.template.currency) : '—'} · {every}
                  {r.count ? ` · faltam ${r.count - r.next}` : ' · sem fim'}
                </small>
              </span>
              <Button size="sm" variant="ghost" onClick={() => setEditing(r)} aria-label={`Mudar ou parar ${r.template.description}`}>Mudar</Button>
            </div>
          );
        })}
      </div>
      {editing ? <EditSheet r={editing} onClose={() => setEditing(null)} onDone={m => { toast(m, 'success'); setEditing(null); }} /> : null}
    </section>
  );
}

function EditSheet({ r, onClose, onDone }: { r: Recurrence; onClose: () => void; onDone: (msg: string) => void }) {
  const toast = useToast();
  const cur = buildInstallment(r.template, ruleOf(r), r.next);
  const curAmount = cur.ok ? cur.value.amount : r.template.amount;
  const [desc, setDesc] = useState(r.template.description);
  const [amount, setAmount] = useState<number | null>(curAmount);
  const [busy, setBusy] = useState('');
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!amount || amount <= 0) return;
    setBusy('save');
    try {
      await updateRecurrence({ id: r.id, description: desc, ...(amount !== curAmount ? { amount } : {}) });
      onDone('Pronto: vale para as próximas.');
    } catch (x) { toast(callError(x), 'error'); } finally { setBusy(''); }
  }
  return (
    <Sheet title="Repetição" onClose={onClose}>
      <form className="stack" onSubmit={save} noValidate>
        <p className="ink-2">As mudanças valem só para as próximas. O que já foi lançado continua como está (dá para editar cada uma).</p>
        <TextInput label="Descrição" value={desc} onChange={x => setDesc(x.target.value)} maxLength={100} />
        <MoneyInput label="Valor de cada próxima" value={amount} currency={r.template.currency} onChange={setAmount}
          hint="A divisão continua na mesma proporção." />
        <Button type="submit" variant="primary" busy={busy === 'save'} disabled={!!busy}>Salvar</Button>
        <Button variant="danger" busy={busy === 'stop'} disabled={!!busy} onClick={async () => {
          if (!confirm('Parar esta repetição? As próximas não serão lançadas.')) return;
          setBusy('stop');
          try { await cancelRecurrence({ id: r.id }); onDone('Repetição parada.'); }
          catch (x) { toast(callError(x), 'error'); } finally { setBusy(''); }
        }}><Icon name="close" size={20} /> Parar as próximas</Button>
      </form>
    </Sheet>
  );
}
