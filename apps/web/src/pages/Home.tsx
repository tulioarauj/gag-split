// Início: saldos reais (vindos de pairBalances, calculados no servidor), quem tem pendência,
// squads e as últimas despesas. Sem nada inventado: vazio quando ainda não há lançamentos.
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import { collection, limit, orderBy, query, where } from 'firebase/firestore';
import { formatPixKey, type ExpenseDoc } from '@gagsplit/domain';
import { db } from '../lib/firebase';
import type { Expense } from '../lib/expenses';
import { useSession } from '../state/session';
import { totals, useData } from '../state/data';
import { useLiveQuery } from '../state/live';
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
  const recent = useLiveQuery<ExpenseDoc>(uid ? query(collection(db, 'expenses'), where('involved', 'array-contains', uid), orderBy('date', 'desc'), orderBy('createdAt', 'desc'), limit(5)) : null, 'recent:' + uid);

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
  const nothingYet = !people.length && !recent.data.length;

  return (
    <div className="stack">
      <header className="topbar">
        <div className="topbar__titles">
          <p className="topbar__eyebrow">{greeting()}, {firstName(me.name)} 💅</p>
          <h1>Seu império financeiro.</h1>
        </div>
        <Link to="/perfil" aria-label="Seu perfil"><Avatar name={me.name} photo={me.photo} /></Link>
      </header>
      <OfflinePill />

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
            Crie um squad ou adicione uma amiga e lance a primeira conta.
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
                onClick={data.friends.some(f => f.id === p.id) ? () => nav(`/amigas/${p.id}`) : undefined} />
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

      {recent.data.length ? (
        <>
          <h2 className="section-title">Últimas contas</h2>
          <ExpenseList items={recent.data as Expense[]} me={uid} nameOf={id => (id === uid ? 'Você' : data.person(id).name)} showGroup={groupName} />
        </>
      ) : null}

      <section className="card card--flush" aria-label="Sua chave Pix">
        <Link to="/perfil#pix" className="list-item">
          <Icon name="pix" />
          <span className="list-item__label">
            {me.pix ? 'Sua chave Pix' : 'Cadastre sua chave Pix'}
            <small>{me.pix ? formatPixKey(me.pix.type, me.pix.key) : 'Para as amigas saberem para onde mandar o seu dinheiro.'}</small>
          </span>
          <Icon name="chevron" className="list-item__chev" />
        </Link>
      </section>
    </div>
  );
}
