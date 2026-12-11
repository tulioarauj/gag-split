// Detalhe da despesa: quem pagou, quanto cada pessoa deve, status no servidor e histórico de alterações.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { collection, doc, orderBy, query } from 'firebase/firestore';
import { EXPENSE_FIELDS, SPLIT_MODES, categoryOf, formatDay, type ExpenseDoc } from '@gagsplit/domain';
import { db } from '../lib/firebase';
import { setDeleted, type Expense } from '../lib/expenses';
import { useSession } from '../state/session';
import { useData } from '../state/data';
import { useLiveDoc, useLiveQuery } from '../state/live';
import { Avatar, Button, EmptyState, Spinner } from '../components/ui';
import { SyncBadge, money, syncStateOf } from '../components/finance';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toasts';
import { Comments } from '../components/Comments';
import { Receipts } from '../components/Receipts';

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
  const isPayment = e.kind === 'payment';
  const payFrom = e.payers[0]?.id ?? '', payTo = e.shares[0]?.id ?? '';
  // Pagamentos também valem em squad encerrado (para dar para quitar e estornar)
  const canEdit = e.groupId
    ? !!data.groups.find(g => g.id === e.groupId && g.memberIds.includes(uid) && (g.status === 'active' || isPayment))
    : e.involved.includes(uid);
  const st = syncStateOf(e);
  const myShare = e.shares.find(s => s.id === uid)?.amount ?? 0;
  const myPaid = e.payers.find(p => p.id === uid)?.amount ?? 0;
  const mine = myPaid - myShare;

  async function toggleDelete() {
    setBusy(true);
    await setDeleted(user!, e!, !e!.deleted);
    setBusy(false);
    toast(isPayment
      ? (e!.deleted ? 'Pagamento registrado de novo.' : 'Pagamento estornado: o saldo voltou ao que era.')
      : (e!.deleted ? 'Despesa restaurada.' : 'Despesa excluída. Dá para restaurar aqui mesmo.'), 'success');
  }

  return (
    <div className="stack">
      <header className="topbar">
        <div className="topbar__titles">
          <p className="topbar__eyebrow">
            {group ? <Link to={`/squads/${group.id}`}>{group.name}</Link> : 'Sem squad'} · {formatDay(e.date)}
            {!isPayment ? <> · <Link to={`/buscar?cat=${categoryOf(e.category).id}`}>{categoryOf(e.category).emoji} {categoryOf(e.category).label}</Link></> : null}
            {e.recurrence ? <> · 🔁 {e.recurrence.of ? `parcela ${e.recurrence.n} de ${e.recurrence.of}` : 'repetição'}</> : null}
          </p>
          <h1 style={e.deleted ? { textDecoration: 'line-through', color: 'var(--mute)' } : undefined}>
            {isPayment ? `💸 ${name(payFrom)} pagou ${name(payTo)}` : e.description}
          </h1>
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

      {isPayment ? (
        <section className="card card--hero">
          <p className="hero-balance__label">{e.deleted ? 'Pagamento estornado' : 'Pagamento'}</p>
          <p className={`amount ${e.deleted ? '' : 'amount--settled'}`}>{money(e.amount, e.currency)}</p>
          <p className="muted" style={{ marginTop: 8 }}>{name(payFrom)} → {name(payTo)}</p>
        </section>
      ) : (
      <section className="card card--hero">
        <p className="hero-balance__label">Total</p>
        <p className="amount">{money(e.amount, e.currency)}</p>
        {!e.deleted && (myShare || myPaid) ? (
          <p style={{ marginTop: 8 }} className={mine > 0 ? 'tone-owed' : mine < 0 ? 'tone-owe' : 'muted'}>
            {mine > 0 ? `Você recebe ${money(mine, e.currency)} nesta conta.` : mine < 0 ? `Sua parte: ${money(-mine, e.currency)}.` : 'Você está quite nesta conta.'}
          </p>
        ) : null}
      </section>
      )}

      {isPayment ? null : (<>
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
      </>)}

      {e.notes ? <section className="card"><p className="card__title">Observações</p><p style={{ whiteSpace: 'pre-wrap' }}>{e.notes}</p></section> : null}

      {canEdit ? (
        <div className="stack-sm">
          {!e.deleted && !isPayment ? <Button onClick={() => nav(`/despesa/${e.id}/editar`)}><Icon name="edit" size={20} /> Editar</Button> : null}
          <Button variant={e.deleted ? 'brand' : 'danger'} busy={busy} onClick={toggleDelete}>
            <Icon name={e.deleted ? 'restore' : 'trash'} size={20} /> {isPayment
              ? (e.deleted ? 'Desfazer estorno' : 'Estornar pagamento')
              : (e.deleted ? 'Restaurar despesa' : 'Excluir despesa')}
          </Button>
          {isPayment && !e.deleted ? <p className="muted" style={{ fontSize: 12 }}>Valor errado? Estorne e registre de novo com o valor certo.</p> : null}
        </div>
      ) : null}

      {!e.local ? <Receipts eid={e.id} /> : null}
      <Comments eid={e.id} />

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
