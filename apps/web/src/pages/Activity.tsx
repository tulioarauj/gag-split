// Atividade: o que aconteceu nas suas contas (lançamentos, pagamentos, comentários, amizades, squads).
import { useNavigate } from 'react-router';
import { markAllRead, markRead, recentQuery, type Notification } from '../lib/notifications';
import { useSession } from '../state/session';
import { useData } from '../state/data';
import { useLiveQuery } from '../state/live';
import { Avatar, Button, EmptyState, Spinner } from '../components/ui';
import { Icon } from '../components/Icon';

const ICON: Record<Notification['type'], string> = { expense: '🧾', payment: '💸', comment: '💬', friend: '💅', squad: '👯' };

function when(d?: Date) {
  if (!d) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'agora';
  if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`;
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', timeZone: 'America/Sao_Paulo' });
}

export function ActivityPage() {
  const { user } = useSession();
  const data = useData();
  const nav = useNavigate();
  const uid = user!.uid;
  const q = useLiveQuery<Notification>(recentQuery(uid), 'notif:' + uid);
  const unread = q.data.filter(n => !n.read);

  return (
    <div className="stack">
      <header className="topbar">
        <div className="topbar__titles"><h1>Atividade</h1></div>
        {unread.length ? <Button size="sm" variant="ghost" onClick={() => markAllRead(uid, unread.map(n => n.id))}>Marcar tudo como lido</Button> : null}
      </header>
      {q.loading ? <Spinner /> : q.data.length ? (
        <div className="card card--flush">
          {q.data.map(n => {
            const p = data.person(n.actor);
            return (
              <button key={n.id} className={`list-item notif${n.read ? '' : ' notif--unread'}`} onClick={() => { if (!n.read) markRead(uid, n.id); nav(n.link); }}>
                <span className="notif__avatar">
                  <Avatar name={p.name} photo={p.photo} />
                  <span className="notif__kind" aria-hidden="true">{ICON[n.type] ?? '✨'}</span>
                </span>
                <span className="list-item__label">
                  {n.title}
                  <small>{[n.body, when(n.at?.toDate())].filter(Boolean).join(' · ')}</small>
                </span>
                {!n.read ? <span className="dot" aria-label="não lida" /> : null}
              </button>
            );
          })}
        </div>
      ) : (
        <EmptyState art={<Icon name="bell" size={44} />} title="Nada por aqui ainda.">
          Quando alguém lançar uma conta com você, pagar, comentar ou te chamar para um squad, aparece aqui.
        </EmptyState>
      )}
      <p className="muted" style={{ fontSize: 12 }}>Avisos ficam guardados por 90 dias.</p>
    </div>
  );
}
