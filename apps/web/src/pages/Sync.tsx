// Sincronização: o que está esperando internet e o que precisa de decisão (recusado, conflito, barrado).
import { Link } from 'react-router';
import { doc } from 'firebase/firestore';
import { changedFields, EXPENSE_FIELDS, type ExpenseDoc } from '@gagsplit/domain';
import { db } from '../lib/firebase';
import { dropOutbox } from '../lib/outbox';
import { reapplyOutbox } from '../lib/expenses';
import { useSession } from '../state/session';
import { useData } from '../state/data';
import { useLiveDoc } from '../state/live';
import { useSync, type SyncItem } from '../state/sync';
import { Button, EmptyState } from '../components/ui';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toasts';
import { useOnline } from '../components/Pwa';

const OP: Record<string, string> = { create: 'Nova conta', edit: 'Edição', delete: 'Exclusão', restore: 'Restauração', payment: 'Pagamento' };

/** Aviso no topo: aparece quando algo precisa de decisão, ou quando há alteração esperando internet. */
export function SyncBanner() {
  const { waiting, attention } = useSync();
  const online = useOnline();
  if (attention) {
    return (
      <Link to="/sincronizacao" className="banner banner--danger" role="status" style={{ marginBottom: 16 }}>
        <Icon name="shield" />
        <span className="grow">{attention === 1 ? '1 alteração precisa' : `${attention} alterações precisam`} da sua atenção.</span>
        <Icon name="chevron" />
      </Link>
    );
  }
  if (waiting && !online) {
    return (
      <Link to="/sincronizacao" className="banner" role="status" style={{ marginBottom: 16 }}>
        <Icon name="wifiOff" />
        <span className="grow">{waiting === 1 ? '1 alteração esperando' : `${waiting} alterações esperando`} internet. Elas sobem sozinhas.</span>
      </Link>
    );
  }
  return null;
}

export function SyncPage() {
  const { items } = useSync();
  const online = useOnline();
  return (
    <div className="stack">
      <header className="topbar"><div className="topbar__titles"><h1>Sincronização</h1></div></header>
      {!items.length ? (
        <EmptyState art={<Icon name="sparkle" size={44} />} title="Tudo sincronizado. ✨">Suas alterações já estão no servidor.</EmptyState>
      ) : items.map(i => <SyncCard key={i.entry.eid} item={i} online={online} />)}
    </div>
  );
}

function SyncCard({ item, online }: { item: SyncItem; online: boolean }) {
  const { user } = useSession();
  const data = useData();
  const toast = useToast();
  const { entry, state, server } = item;
  const cur = useLiveDoc<ExpenseDoc>(state.kind === 'conflict' ? doc(db, 'expenses', entry.eid) : null, 'syncdoc:' + entry.eid + state.kind);
  const title = <><b>{entry.label}</b><small className="muted"> · {OP[entry.op]} · {new Date(entry.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</small></>;
  const again = async () => {
    try { await reapplyOutbox(user!, entry, server?.exists ? server.rev ?? 0 : 0); toast('Enviado de novo.', 'success'); }
    catch (e) { console.error(e); toast('Não deu para enviar. Confira a internet e se você ainda participa dessa conta.', 'error'); }
  };

  if (state.kind === 'waiting' || state.kind === 'needsAuthor') {
    return <div className="card stack-sm"><p>{title}</p><p className="muted">{online ? 'Conferindo com o servidor…' : 'Esperando internet. Sobe sozinha quando a conexão voltar.'}</p></div>;
  }
  if (state.kind === 'rejected') {
    return (
      <div className="card stack-sm">
        <p>{title}</p>
        <p className="field__error">O servidor recusou: {state.reason}</p>
        <div className="row" style={{ gap: 'var(--s-2)' }}>
          <Link className="btn btn--primary btn--sm" to={`/despesa/${entry.eid}/editar`}>Corrigir</Link>
          <Button size="sm" variant="ghost" onClick={() => dropOutbox(entry.eid)}>Entendi</Button>
        </div>
      </div>
    );
  }
  if (state.kind === 'conflict') {
    const now = cur.data;
    const diff = now ? changedFields(now, entry.input).map(k => EXPENSE_FIELDS[k]) : [];
    const who = now ? data.person(now.updatedBy).name : 'Outra pessoa';
    return (
      <div className="card stack-sm">
        <p>{title}</p>
        <p className="ink-2">{who} mudou esta conta antes de a sua alteração chegar.{diff.length ? ` A sua versão é diferente em: ${diff.join(', ')}.` : ' As duas versões ficaram iguais.'}</p>
        <div className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap' }}>
          <Link className="btn btn--sm" to={`/despesa/${entry.eid}`}>Ver a versão atual</Link>
          <Button size="sm" variant="ghost" onClick={() => dropOutbox(entry.eid)}>Ficar com a atual</Button>
          <Button size="sm" variant="primary" disabled={!now || !diff.length} onClick={() => void again()}>Aplicar a minha por cima</Button>
        </div>
      </div>
    );
  }
  // lost: as regras não aceitaram
  return (
    <div className="card stack-sm">
      <p>{title}</p>
      <p className="ink-2">
        O servidor não aceitou esta alteração. Pode ser que você tenha saído do squad, que ele tenha sido encerrado ou
        que a conta tenha sido apagada.
      </p>
      <div className="row" style={{ gap: 'var(--s-2)' }}>
        <Button size="sm" onClick={() => void again()}>Tentar de novo</Button>
        <Button size="sm" variant="ghost" onClick={() => dropOutbox(entry.eid)}>Descartar</Button>
      </div>
    </div>
  );
}
