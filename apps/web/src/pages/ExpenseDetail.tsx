// Detalhe da despesa: quem pagou, quanto cada pessoa deve, status no servidor e histórico de alterações.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { collection, doc, orderBy, query } from 'firebase/firestore';
import { EXPENSE_FIELDS, SPLIT_MODES, formatDay, type ExpenseDoc } from '@gagsplit/domain';
import { db } from '../lib/firebase';
import { setDeleted, type Expense } from '../lib/expenses';
import { useSession } from '../state/session';
import { useData } from '../state/data';
import { useLiveDoc, useLiveQuery } from '../state/live';
import { Avatar, Button, EmptyState, Spinner } from '../components/ui';
import { SyncBadge, money, syncStateOf } from '../components/finance';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toasts';

interface HistoryEntry { rev: number; by: string; at?: { toDate: () => Date }; action: 'create' | 'edit' | 'delete' | 'restore'; changes: string[] }

const ACTION: Record<HistoryEntry['action'], string> = { create: 'lançou', edit: 'editou', delete: 'excluiu', restore: 'restaurou' };

export function ExpenseDetailPage() {
  const { id = '' } = useParams();
  const { user } = useSession();
  const data = useData();
  const nav = useNavigate();
  const toast = useToast();
  const ex = useLiveDoc<ExpenseDoc>(doc(db, 'expenses', id), 'exp:' + id);
  const hist = useLiveQuery<HistoryEntry>(query(collection(db, 'expenses', id, 'history'), orderBy('rev', 'desc')), 'hist:' + id);
  const [busy, setBusy] = useState(false);

  if (ex.loading) return <Spinner />;
  const e = ex.data as Expense | null;
  if (!e) return <EmptyState art={<Icon name="receipt" size={44} />} title="Despesa não encontrada." >Ela pode ter sido de um squad do qual você saiu.</EmptyState>;

  const uid = user!.uid;
  const name = (pid: string) => (pid === uid ? 'Você' : data.person(pid).name);
  const group = e.groupId ? data.groups.find(g => g.id === e.groupId) ?? data.pastGroups.find(g => g.id === e.groupId) : null;
  const canEdit = e.groupId ? !!data.groups.find(g => g.id === e.groupId && g.status === 'active') : e.involved.includes(uid);
  const st = syncStateOf(e);
  const myShare = e.shares.find(s => s.id === uid)?.amount ?? 0;
  const myPaid = e.payers.find(p => p.id === uid)?.amount ?? 0;
  const mine = myPaid - myShare;

  async function toggleDelete() {
    setBusy(true);
    await setDeleted(user!, e!, !e!.deleted);
    setBusy(false);
    toast(e!.deleted ? 'Despesa restaurada.' : 'Despesa excluída. Dá para restaurar aqui mesmo.', 'success');
  }

  return (
    <div className="stack">
      <header className="topbar">
        <div className="topbar__titles">
          <p className="topbar__eyebrow">
            {group ? <Link to={`/squads/${group.id}`}>{group.name}</Link> : 'Sem squad'} · {formatDay(e.date)}
          </p>
          <h1 style={e.deleted ? { textDecoration: 'line-through', color: 'var(--mute)' } : undefined}>{e.description}</h1>
        </div>
        <SyncBadge state={st} />
      </header>

      {st === 'rejected' ? (
        <div className="banner" role="alert" style={{ borderColor: 'rgba(255,92,92,.5)' }}>
          <Icon name="close" /><span className="grow"><b>O servidor recusou esta versão:</b> {e.rejectReason}. O saldo continua com a última versão aceita. Edite para corrigir.</span>
        </div>
      ) : st === 'local' || st === 'pending' ? (
        <div className="banner"><Icon name="refresh" /><span className="grow">{st === 'local' ? 'Salva no aparelho. Vai para o servidor quando houver conexão.' : 'Conferindo no servidor…'} Só entra nos saldos depois de confirmada.</span></div>
      ) : null}

      <section className="card card--hero">
        <p className="hero-balance__label">Total</p>
        <p className="amount">{money(e.amount, e.currency)}</p>
        {!e.deleted && (myShare || myPaid) ? (
          <p style={{ marginTop: 8 }} className={mine > 0 ? 'tone-owed' : mine < 0 ? 'tone-owe' : 'muted'}>
            {mine > 0 ? `Você recebe ${money(mine, e.currency)} nesta conta.` : mine < 0 ? `Sua parte: ${money(-mine, e.currency)}.` : 'Você está quite nesta conta.'}
          </p>
        ) : null}
      </section>

      <section className="card card--flush" aria-label="Quem pagou">
        <p className="card__title" style={{ padding: '16px 20px 0' }}>Quem pagou</p>
        {e.payers.map(p => (
          <div className="debt-line" key={p.id}>
            <Avatar name={name(p.id)} photo={data.person(p.id).photo} size="sm" /><span className="grow">{name(p.id)}</span>
            <b className="money">{money(p.amount, e.currency)}</b>
          </div>
        ))}
      </section>

      <section className="card card--flush" aria-label="Divisão">
        <p className="card__title" style={{ padding: '16px 20px 0' }}>
          Divisão · {SPLIT_MODES.find(m => m.id === e.split.mode)?.label}
        </p>
        {e.shares.map(s => (
          <div className="debt-line" key={s.id}>
            <Avatar name={name(s.id)} photo={data.person(s.id).photo} size="sm" /><span className="grow">{name(s.id)}</span>
            <b className="money">{money(s.amount, e.currency)}</b>
          </div>
        ))}
        {e.split.mode === 'items' && e.split.items?.length ? (
          <div style={{ padding: '8px 20px 16px' }} className="muted">
            {e.split.items.map(i => <div key={i.id} style={{ fontSize: 13 }}>{i.name || 'Item'}: {money(i.amount, e.currency)} · {i.ids.map(name).join(', ')}</div>)}
          </div>
        ) : null}
      </section>

      {e.notes ? <section className="card"><p className="card__title">Observações</p><p style={{ whiteSpace: 'pre-wrap' }}>{e.notes}</p></section> : null}

      {canEdit ? (
        <div className="stack-sm">
          {!e.deleted ? <Button onClick={() => nav(`/despesa/${e.id}/editar`)}><Icon name="edit" size={20} /> Editar</Button> : null}
          <Button variant={e.deleted ? 'brand' : 'danger'} busy={busy} onClick={toggleDelete}>
            <Icon name={e.deleted ? 'restore' : 'trash'} size={20} /> {e.deleted ? 'Restaurar despesa' : 'Excluir despesa'}
          </Button>
        </div>
      ) : null}

      <section aria-labelledby="h-hist">
        <h2 id="h-hist" className="section-title">Histórico</h2>
        <div className="card card--flush">
          {hist.data.length ? hist.data.map(h => (
            <div className="debt-line" key={h.id}>
              <Icon name="history" size={18} />
              <span className="grow"><b>{name(h.by)}</b> {ACTION[h.action]}{h.changes?.length && h.action === 'edit' ? `: ${h.changes.map(c => EXPENSE_FIELDS[c] ?? c).join(', ')}` : ''}</span>
              <small className="muted">{h.at ? h.at.toDate().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }) : ''}</small>
            </div>
          )) : <p className="muted" style={{ padding: 20 }}>{st === 'local' ? 'O histórico aparece depois que a despesa chega ao servidor.' : 'Sem registros ainda.'}</p>}
        </div>
      </section>
    </div>
  );
}
