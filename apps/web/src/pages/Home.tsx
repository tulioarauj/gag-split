// Início: saldos reais (vindos de pairBalances, calculados no servidor), quem tem pendência,
// squads e as últimas despesas. Sem nada inventado: vazio quando ainda não há lançamentos.
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { collection, limit, orderBy, query, where } from 'firebase/firestore';
import { awaitsMe, formatPixKey, type ExpenseDoc } from '@gagsplit/domain';
import { db } from '../lib/firebase';
import { myRecurrences } from '../lib/recurrences';
import { RecurrencesCard } from '../components/Recurrences';
import type { Expense } from '../lib/expenses';
import { useSession } from '../state/session';
import { totals, useData } from '../state/data';
import { useLiveQuery } from '../state/live';
import { unreadQuery } from '../lib/notifications';
import { Avatar, EmptyState, Spinner } from '../components/ui';
import { Icon } from '../components/Icon';
import { OfflinePill } from '../components/Pwa';
import { BalanceRow, money } from '../components/finance';
import { ExpenseList } from '../components/ExpenseList';

const firstName = (n: string) => n.trim().split(/\s+/)[0] || 'diva';

function greeting(h = new Date().getHours()) {
  return h < 5 ? 'Boa madrugada' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

export function HomePage() {
  const { user, data: me } = useSession();
  const data = useData();
  const nav = useNavigate();
  const uid = user?.uid ?? '';
  const unread = useLiveQuery<{ read: boolean }>(uid ? unreadQuery(uid) : null, 'unread:' + uid);
  const recent = useLiveQuery<ExpenseDoc>(uid ? query(collection(db, 'expenses'), where('involved', 'array-contains', uid), orderBy('date', 'desc'), orderBy('createdAt', 'desc'), limit(20)) : null, 'recent:' + uid);
  // Contas de quem não é amizade esperando a minha resposta
  const awaiting = useLiveQuery<ExpenseDoc>(uid ? query(collection(db, 'expenses'), where('involved', 'array-contains', uid), where('status', '==', 'awaiting')) : null, 'awaiting:' + uid);
  const toAccept = awaiting.data.filter(e => awaitsMe(e, uid));
  // Excluídas ficam no histórico do squad, não nas últimas contas; as que esperam a minha resposta têm lugar próprio
  const latest = recent.data.filter(e => !e.deleted && !awaitsMe(e, uid) && e.consents?.[uid]?.state !== 'declined').slice(0, 5);

  const people = useMemo(() => {
    const ids = new Set<string>();
    for (const p of data.pairs) for (const id of p.ids) if (id !== uid) ids.add(id);
    return [...ids]
      .map(id => ({ id, bal: data.balanceWith(id), ...data.person(id) }))
      .filter(p => Object.values(p.bal).some(v => v !== 0))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [data, uid]);

  const tot = useMemo(() => totals(people.map(p => p.bal)), [people]);
  const brl = tot.BRL ?? { owed: 0, owe: 0, net: 0 };
  const others = Object.entries(tot).filter(([c, t]) => c !== 'BRL' && (t.owed || t.owe));
  const groupName = (gid: string | null) => (gid ? data.groups.find(g => g.id === gid)?.name ?? data.pastGroups.find(g => g.id === gid)?.name ?? 'Squad' : 'Sem squad');
  const active = data.groups.filter(g => g.status === 'active');

  if (!me || !data.ready) return <Spinner />;
  const nothingYet = !people.length && !latest.length && !toAccept.length;

  return (
    <div className="stack">
      <header className="topbar">
        <div className="topbar__titles">
          <p className="topbar__eyebrow">{greeting()}, {firstName(me.name)} 💅</p>
          <h1>Seu império financeiro.</h1>
        </div>
        <div className="row" style={{ gap: 'var(--s-2)' }}>
          <Link to="/atividade" className="icon-btn bell" aria-label={unread.data.length ? `Atividade: ${unread.data.length} novidades` : 'Atividade'}>
            <Icon name="bell" />
            {unread.data.length ? <span className="badge" aria-hidden="true">{unread.data.length > 9 ? '9+' : unread.data.length}</span> : null}
          </Link>
          <Link to="/perfil" aria-label="Seu perfil"><Avatar name={me.name} photo={me.photo} /></Link>
        </div>
      </header>
      <OfflinePill />
      <NickHello uid={uid} />

      {toAccept.length ? (
        <section aria-labelledby="h-accept">
          <h2 id="h-accept" className="section-title">Esperando você aceitar</h2>
          <div className="card card--flush">
            {toAccept.map(e => {
              const p = data.person(e.updatedBy);
              return (
                <Link key={e.id} to={`/despesa/${e.id}`} className="list-item">
                  <Avatar name={p.name} photo={p.photo} />
                  <span className="list-item__label">{e.description}<small>{p.name} quer dividir com você</small></span>
                  <span className="money">{money(e.amount, e.currency)}</span>
                  <Icon name="chevron" className="list-item__chev" />
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="card card--hero hero-balance" aria-labelledby="h-bal">
        <span id="h-bal" className="hero-balance__label">
          {brl.net > 0 ? 'No total, te devem' : brl.net < 0 ? 'No total, você deve' : 'Saldo geral'}
        </span>
        <strong className={`amount ${brl.net > 0 ? 'amount--owed' : brl.net < 0 ? 'amount--owe' : 'amount--settled'}`}>
          {brl.net === 0 ? 'Tudo quitado ✨' : money(Math.abs(brl.net))}
        </strong>
        <div className="balance-split">
          <div><small>A receber</small><strong>{money(brl.owed)}</strong></div>
          <div><small>A pagar</small><strong>{money(brl.owe)}</strong></div>
        </div>
        {others.length ? (
          <p className="muted" style={{ marginTop: 'var(--s-3)' }}>
            Outras moedas: {others.map(([c, t]) => `${t.net >= 0 ? '+' : '−'}${money(Math.abs(t.net), c)}`).join(' · ')}
          </p>
        ) : null}
      </section>

      {nothingYet ? (
        <section className="card">
          <EmptyState art={<Icon name="sparkle" size={48} style={{ color: 'var(--gold)' }} />} title="Tudo pronto para o close.">
            Crie um squad ou adicione uma amizade e lance a primeira conta.
          </EmptyState>
          <div className="row" style={{ justifyContent: 'center', gap: 'var(--s-3)', flexWrap: 'wrap' }}>
            <Link className="btn btn--primary" to="/lancar"><Icon name="plus" /> Lançar conta</Link>
            <Link className="btn btn--ghost" to="/squads">Ver squads</Link>
          </div>
        </section>
      ) : null}

      {people.length ? (
        <>
          <h2 className="section-title">Pendências</h2>
          <section className="card card--flush">
            {people.map(p => (
              <BalanceRow key={p.id} name={p.name} photo={p.photo} byCurrency={p.bal}
                onClick={() => nav(`/amigas/${p.id}`)} />
            ))}
          </section>
        </>
      ) : null}

      {active.length ? (
        <>
          <h2 className="section-title">Seus squads</h2>
          <section className="card card--flush">
            {active.slice(0, 5).map(g => (
              <Link key={g.id} to={`/squads/${g.id}`} className="list-item">
                <Icon name="squad" />
                <span className="list-item__label">{g.name}<small>{g.memberIds.length} {g.memberIds.length === 1 ? 'pessoa' : 'pessoas'}</small></span>
                <Icon name="chevron" className="list-item__chev" />
              </Link>
            ))}
          </section>
        </>
      ) : null}

      <RecurrencesCard q={uid ? myRecurrences(uid) : null} cacheKey={'rec-me-' + uid} filter={r => !r.groupId} title="Repetições fora de squads" />
      {latest.length ? (
        <>
          <div className="quick">
            <Link to="/buscar" className="quick__btn"><Icon name="search" /> Buscar</Link>
            <Link to="/relatorios" className="quick__btn"><Icon name="chart" /> Relatórios</Link>
          </div>
          <h2 className="section-title">Últimas contas</h2>
          <ExpenseList items={latest as Expense[]} me={uid} nameOf={id => (id === uid ? 'Você' : data.person(id).name)} showGroup={groupName} />
        </>
      ) : null}

      <section className="card card--flush" aria-label="Sua chave Pix">
        <Link to="/perfil#pix" className="list-item">
          <Icon name="pix" />
          <span className="list-item__label">
            {me.pix ? 'Sua chave Pix' : 'Cadastre sua chave Pix'}
            <small>{me.pix ? formatPixKey(me.pix.type, me.pix.key) : 'Para o pessoal saber para onde mandar o seu dinheiro.'}</small>
          </span>
          <Icon name="chevron" className="list-item__chev" />
        </Link>
      </section>
    </div>
  );
}

/** Uma vez por conta neste aparelho: mostra o @nick automático e oferece trocar agora (ou depois, no Perfil). */
function NickHello({ uid }: { uid: string }) {
  const key = 'gs.nickHello.' + uid;
  const nick = useSession().pub?.nick ?? null;
  const [gone, setGone] = useState(() => localStorage.getItem(key) === '1');
  if (gone || !nick) return null;
  const done = () => { localStorage.setItem(key, '1'); setGone(true); };
  return (
    <div className="banner banner--brand" role="status">
      <Icon name="sparkle" />
      <span className="grow">Seu @nick é <b>@{nick}</b>. É por ele que as pessoas te acham.</span>
      <Link to="/perfil#nick" className="btn btn--sm btn--brand" onClick={done}>Mudar</Link>
      <button className="icon-btn" onClick={done} aria-label="Tá ótimo, fechar"><Icon name="close" size={18} /></button>
    </div>
  );
}
