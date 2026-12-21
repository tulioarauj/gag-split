// Squads: lista, criar, e o detalhe (despesas, saldos, membros, convites e configurações).
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { collection, doc, orderBy, query, where } from 'firebase/firestore';
import {
  balancesOf, CURRENCIES, dayKeyOf, GROUP_TYPES, groupTable, groupView, shiftMonth, personSettled, personView, shortName, splitPairKey, type Balances, type ExpenseDoc, type GroupDoc, type GroupType,
} from '@gagsplit/domain';
import { db } from '../lib/firebase';
import { addGhost, addMember, callError, claimLink, createClaimInvite, createGroup, createInvite, deleteGroup, groupInviteLink, leaveGroup, removeMember, updateGroup } from '../lib/groups';
import { shareLink } from '../lib/social';
import type { Expense } from '../lib/expenses';
import { useSession } from '../state/session';
import { usePeopleSearch } from '../state/peopleSearch';
import { useData, type Group } from '../state/data';
import { useLiveDoc, useLiveQuery } from '../state/live';
import { Avatar, Button, EmptyState, Field, Sheet, Spinner, Switch, TextInput } from '../components/ui';
import { Amount, money } from '../components/finance';
import { ExpenseList } from '../components/ExpenseList';
import { GroupSettleSheet } from '../components/settle';
import { RecurrencesCard } from '../components/Recurrences';
import { squadRecurrences } from '../lib/recurrences';
import { Icon } from '../components/Icon';
import { ExportButtons } from '../components/ExportButtons';
import { useToast } from '../components/Toasts';

const emojiOf = (t: GroupType) => GROUP_TYPES.find(x => x.id === t)?.emoji ?? '✨';

export function GroupsPage() {
  const { groups, pastGroups, ready } = useData();
  const [creating, setCreating] = useState(false);
  if (!ready) return <Spinner />;
  const active = groups.filter(g => g.status === 'active');
  const archived = groups.filter(g => g.status === 'archived');
  return (
    <div className="stack">
      <header className="topbar">
        <div className="topbar__titles"><p className="topbar__eyebrow">Squads</p><h1>Suas contas, sua majestade.</h1></div>
      </header>
      <Button variant="brand" onClick={() => setCreating(true)}><Icon name="plus" size={20} /> Criar meu squad</Button>
      {active.length ? <GroupCards groups={active} /> : (
        <EmptyState art={<Icon name="squad" size={44} />} title="Nenhum squad ainda.">
          Viagem, república, casal ou aquele jantar da galera: crie um squad e chame as divas.
        </EmptyState>
      )}
      {archived.length ? <><h2 className="section-title">Encerrados</h2><GroupCards groups={archived} /></> : null}
      {pastGroups.length ? <><h2 className="section-title">Squads de que você saiu</h2><GroupCards groups={pastGroups} /></> : null}
      {creating ? <CreateGroupSheet onClose={() => setCreating(false)} /> : null}
    </div>
  );
}

function GroupCards({ groups }: { groups: Group[] }) {
  return (
    <div className="card card--flush">
      {groups.map(g => (
        <Link key={g.id} to={`/squads/${g.id}`} className="list-item">
          <span className="group-emoji" aria-hidden="true">{emojiOf(g.type)}</span>
          <span className="list-item__label">{g.name}<small>{Object.values(g.members).filter(m => m.active).length} pessoas · {g.currency}</small></span>
          <Icon name="chevron" className="list-item__chev" />
        </Link>
      ))}
    </div>
  );
}

function CreateGroupSheet({ onClose }: { onClose: () => void }) {
  const { user, data: me, prefs } = useSession();
  const nav = useNavigate();
  const toast = useToast();
  const [name, setName] = useState('');
  const [type, setType] = useState<GroupType>('friends');
  const [currency, setCurrency] = useState(prefs.currency);
  const [description, setDescription] = useState('');
  const [err, setErr] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setErr('Dê um nome para o squad.'); return; }
    const id = await createGroup(user!, me!, { name, type, currency, description });
    toast('Squad criado! Agora é convocar as divas. 💜', 'success');
    onClose();
    nav(`/squads/${id}`);
  }
  return (
    <Sheet title="Criar meu squad" onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <TextInput label="Nome" value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="Ex.: Carnaval em Recife" error={err} />
        <Field label="Tipo">{id => (
          <select id={id} className="select" value={type} onChange={e => setType(e.target.value as GroupType)}>
            {GROUP_TYPES.map(t => <option key={t.id} value={t.id}>{t.emoji} {t.label}</option>)}
          </select>
        )}</Field>
        <Field label="Moeda do squad">{id => (
          <select id={id} className="select" value={currency} onChange={e => setCurrency(e.target.value)}>
            {CURRENCIES.map(c => <option key={c}>{c}</option>)}
          </select>
        )}</Field>
        <TextInput label="Descrição (opcional)" value={description} onChange={e => setDescription(e.target.value)} maxLength={300} />
        <Button type="submit" variant="primary">Criar squad</Button>
      </form>
    </Sheet>
  );
}

type Tab = 'despesas' | 'saldos' | 'membros';
type SheetKind = '' | 'add' | 'ghost' | 'settings' | 'invite' | 'settle';

export function GroupDetailPage() {
  const { gid = '' } = useParams();
  const { user } = useSession();
  const data = useData();
  const nav = useNavigate();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('despesas');
  const [sheet, setSheet] = useState<SheetKind>('');
  const [busy, setBusy] = useState(false);
  // Período da aba Despesas: null = o padrão do tipo de squad (viagem e evento: tudo; os outros: o mês)
  const [period, setPeriod] = useState<'mes' | 'tudo' | null>(null);
  const thisMonth = dayKeyOf().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const uid = user!.uid;
  const listed = data.groups.find(x => x.id === gid) ?? data.pastGroups.find(x => x.id === gid);
  // Logo depois de entrar (convite, link de assumir lugar) a lista de squads pode ainda não ter recebido
  // o squad novo: antes de dizer "não encontrado", lê o squad direto.
  const direct = useLiveDoc<GroupDoc>(!listed && data.ready && gid ? doc(db, 'groups', gid) : null, 'gdoc:' + gid);
  const g: Group | undefined = listed ?? direct.data ?? undefined;
  const bal = useLiveDoc<{ byCurrency: Balances }>(g ? doc(db, 'groupBalances', gid) : null, 'gb:' + gid);
  const exps = useLiveQuery<ExpenseDoc>(g ? query(collection(db, 'expenses'), where('groupId', '==', gid), orderBy('date', 'desc'), orderBy('createdAt', 'desc')) : null, 'ge:' + gid);

  if (!data.ready || (!g && direct.loading)) return <Spinner />;
  if (!g) return <EmptyState art={<Icon name="squad" size={44} />} title="Squad não encontrado.">Ele pode ter sido removido ou você não faz parte dele.</EmptyState>;

  const isMember = g.memberIds.includes(uid);
  const isAdmin = isMember && g.members[uid]?.role === 'admin';
  const open = isMember && g.status === 'active';
  const balances = bal.data?.byCurrency ?? {};
  // O que a tela mostra: simplificado ou não, como o squad estiver configurado
  const view = groupView(balances, g.simplify);
  // Nome e foto guardados no squad são cópias que o servidor atualiza alguns segundos depois de uma troca no perfil.
  // Os meus vêm direto do meu perfil, para a troca aparecer na hora para mim.
  const mine = data.person(uid);
  const photoOf = (id: string) => (id === uid ? mine.photo : g.members[id]?.photo ?? '');
  const name = (id: string) => (id === uid ? 'Você' : g.members[id]?.name ?? data.person(id).name);
  const all = exps.data as Expense[];
  const mode = period ?? (g.type === 'trip' || g.type === 'event' ? 'tudo' : 'mes');
  const list = mode === 'tudo' ? all : all.filter(e => e.date.startsWith(month));
  // Dá para avançar até o mês da despesa mais à frente (parcelas futuras), e pelo menos até o mês atual
  const lastMonth = all.reduce((m, e) => (e.date.slice(0, 7) > m ? e.date.slice(0, 7) : m), thisMonth);
  const monthName = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  // Saldos do período escolhido: no mês, só as contas e pagamentos com data nele (acerto de um mês fechado);
  // em Tudo, o saldo do squad, que o servidor mantém
  // (enquanto as despesas carregam, fica o saldo do squad)
  const byMonth = mode === 'mes' && !exps.loading;
  const periodRaw = byMonth ? balancesOf(list) : balances;
  const shown = byMonth ? groupView(periodRaw, g.simplify) : view;
  const anyDebt = Object.values(shown).some(e => Object.keys(e.pairs).length);
  // Pagamento registrado ao quitar um mês que já passou: a data sugerida é o último dia dele
  const payDate = byMonth && month < thisMonth ? dayKeyOf(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0, 12)) : dayKeyOf();
  const totalSpent: Record<string, number> = {};
  for (const e of list) if (!e.deleted && e.status !== 'rejected' && e.kind !== 'payment') totalSpent[e.currency] = (totalSpent[e.currency] ?? 0) + e.amount;

  async function leave() {
    if (!personSettled(balances, uid, g!.simplify)) { toast('Acerte seu saldo no squad antes de sair. Sem migué! 💅', 'error'); return; }
    if (!confirm(`Sair do squad "${g!.name}"? O histórico continua visível para você.`)) return;
    setBusy(true);
    try { await leaveGroup({ groupId: gid }); toast('Você saiu do squad.', 'success'); nav('/squads'); }
    catch (e) { toast(callError(e), 'error'); } finally { setBusy(false); }
  }

  return (
    <div className="stack">
      <header className="group-card">
        <span className="group-emoji" aria-hidden="true">{emojiOf(g.type)}</span>
        <div className="grow" style={{ minWidth: 0 }}>
          <p className="topbar__eyebrow">{GROUP_TYPES.find(t => t.id === g.type)?.label} · {g.currency}{g.status === 'archived' ? ' · encerrado' : ''}</p>
          <h1 style={{ overflowWrap: 'anywhere' }}>{g.name}</h1>
        </div>
        {isAdmin ? <button className="icon-btn" aria-label="Configurações do squad" onClick={() => setSheet('settings')}><Icon name="settings" /></button> : null}
      </header>
      {g.description ? <p className="ink-2">{g.description}</p> : null}
      {!isMember ? <div className="banner">Você saiu deste squad. Dá para ver o histórico, mas não lançar nem editar.</div> : null}

      {!exps.loading && all.length ? (
        <div className="period">
          <div className="seg" role="group" aria-label="Período">
            <button aria-pressed={mode === 'mes'} onClick={() => setPeriod('mes')}>Mês</button>
            <button aria-pressed={mode === 'tudo'} onClick={() => setPeriod('tudo')}>Tudo</button>
          </div>
          {mode === 'mes' ? (
            <div className="month-nav">
              <button className="icon-btn" aria-label="Mês anterior" onClick={() => setMonth(shiftMonth(month, -1))}><Icon name="back" /></button>
              <strong>{monthName}</strong>
              <button className="icon-btn" aria-label="Próximo mês" disabled={month >= lastMonth} onClick={() => setMonth(shiftMonth(month, 1))}><Icon name="chevron" /></button>
            </div>
          ) : null}
        </div>
      ) : null}
      <MyGroupBalance balances={shown} me={uid} nameOf={name} month={byMonth ? monthName : ''} total={byMonth ? view : undefined} />
      {isMember && anyDebt ? (
        <Button variant="gold" onClick={() => setSheet('settle')}><Icon name="check" size={20} /> Quitar contas</Button>
      ) : null}

      {open ? (
        <div className="row">
          <Link to={`/lancar?squad=${gid}`} className="btn btn--primary grow"><Icon name="plus" size={20} /> Lançar uma conta</Link>
          <Button inline onClick={() => setSheet('invite')} aria-label="Convocar as divas"><Icon name="userPlus" size={20} /></Button>
        </div>
      ) : null}

      <div className="tabs" role="tablist">
        {(['despesas', 'saldos', 'membros'] as Tab[]).map(t => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
        ))}
      </div>

      {tab === 'despesas' ? <RecurrencesCard q={squadRecurrences(gid)} cacheKey={'rec-' + gid} /> : null}
      {tab === 'despesas' ? (
        exps.loading ? <Spinner /> : all.length ? (
          <>
            <div className="kpis">
              <div className="kpi"><small>{mode === 'mes' ? 'Gasto no mês' : 'Gasto do squad'}</small><strong>{Object.entries(totalSpent).map(([c, v]) => money(v, c)).join(' · ') || money(0, g.currency)}</strong></div>
              <div className="kpi"><small>Despesas</small><strong>{list.filter(e => !e.deleted && e.kind !== 'payment').length}</strong></div>
              <div className="kpi"><small>Pessoas</small><strong>{Object.values(g.members).filter(m => m.active).length}</strong></div>
            </div>
            {list.length ? <ExpenseList items={list} me={uid} nameOf={name} />
              : <p className="ink-2" style={{ textAlign: 'center', padding: 'var(--s-5) 0' }}>Nenhuma conta em {monthName}.</p>}
          </>
        ) : (
          <EmptyState art={<Icon name="receipt" size={44} />} title="Nenhuma conta ainda.">Lance a primeira e deixe o GagSplit fazer as contas.</EmptyState>
        )
      ) : null}

      {tab === 'saldos' ? (
        <>
          <GroupBalances balances={shown} simplify={g.simplify} nameOf={name} photoOf={photoOf} />
          {!exps.loading && list.some(e => !e.deleted && e.status !== 'rejected') ? (
            <div className="stack" style={{ gap: 'var(--s-1)' }}>
              <ExportButtons full label={mode === 'mes' ? 'Exportar contas do mês (CSV)' : 'Exportar todas as contas (CSV)'}
                base={`gagsplit-${fileSlug(g.name)}-${mode === 'mes' ? month : 'tudo'}`}
                table={() => groupTable([...list].sort((a, b) => a.date.localeCompare(b.date)),
                  Object.entries(g.members).map(([id, m]) => ({ id, name: id === uid ? mine.name : m.name, active: m.active }))
                    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')))} />
              <p className="muted" style={{ textAlign: 'center', fontSize: 'var(--fs-xs)' }}>
                {mode === 'mes' ? `Todas as contas e pagamentos de ${monthName}` : 'Todas as contas e pagamentos do squad'}, com o saldo de cada pessoa.
              </p>
            </div>
          ) : null}
        </>
      ) : null}

      {tab === 'membros' ? (
        <div className="stack">
          <div className="card card--flush">
            {Object.entries(g.members).map(([id, m]) => [id, id === uid ? { ...m, name: mine.name, photo: mine.photo } : m] as const)
              .filter(([, m]) => m.active).sort(([, a], [, b]) => a.name.localeCompare(b.name, 'pt-BR')).map(([id, m]) => (
              <div className="list-item" key={id}>
                <Avatar name={m.name} photo={m.photo} />
                <span className="list-item__label">{id === uid ? `${m.name} (você)` : m.name}
                  <small>{[m.role === 'admin' ? 'admin' : '', m.kind === 'ghost' ? 'sem conta' : ''].filter(Boolean).join(' · ') || 'membro'}</small>
                </span>
                {open && m.active && m.kind === 'ghost' ? (
                  <Button size="sm" variant="ghost" aria-label={`Mandar para ${m.name} um link para assumir o lugar com a conta`} onClick={async () => {
                    try {
                      const { token } = await createClaimInvite({ groupId: gid, ghostId: id });
                      const r = await shareLink('GagSplit', `${m.name}, entra no GagSplit e assume seu lugar no squad ${g.name}: as contas já estão lá. 💅`, claimLink(token));
                      if (r === 'copied') toast('Link copiado. Mande para essa pessoa.', 'success');
                    } catch (e) { toast(callError(e), 'error'); }
                  }}>Link</Button>
                ) : null}
                {isAdmin && open && m.active && id !== uid ? (
                  <Button size="sm" variant="ghost" onClick={async () => {
                    if (!confirm(`Tirar ${m.name} do squad?`)) return;
                    try { await removeMember({ groupId: gid, id }); toast(`${m.name} saiu do squad.`, 'success'); } catch (e) { toast(callError(e), 'error'); }
                  }}>Remover</Button>
                ) : null}
              </div>
            ))}
          </div>
          {(() => {
            // Quem saiu com conta ainda lê o histórico; quem estava sem conta e saiu só aparece nas despesas antigas
            const gone = Object.values(g.members).filter(m => !m.active && m.kind === 'user').sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
            return gone.length ? (
              <details className="card card--flush">
                <summary className="list-item" style={{ cursor: 'pointer' }}><span className="list-item__label">Quem saiu ({gone.length})</span></summary>
                {gone.map(m => (
                  <div className="list-item" key={m.name + m.photo}>
                    <Avatar name={m.name} photo={m.photo} /><span className="list-item__label">{m.name}<small>saiu</small></span>
                  </div>
                ))}
              </details>
            ) : null;
          })()}
          {open ? (
            <>
              <Button onClick={() => setSheet('add')}><Icon name="userPlus" size={20} /> Adicionar pessoa</Button>
              <Button onClick={() => setSheet('invite')}><Icon name="link" size={20} /> Convocar as divas (link)</Button>
              <Button onClick={() => setSheet('ghost')}><Icon name="ghost" size={20} /> Adicionar pessoa sem conta</Button>
            </>
          ) : null}
          {isMember ? <Button variant="danger" busy={busy} onClick={leave}><Icon name="logout" size={20} /> Sair do squad</Button> : null}
        </div>
      ) : null}

      {sheet === 'add' ? <AddFriendSheet group={g} onClose={() => setSheet('')} /> : null}
      {sheet === 'ghost' ? <GhostSheet gid={gid} onClose={() => setSheet('')} /> : null}
      {sheet === 'invite' ? <InviteSheet group={g} onClose={() => setSheet('')} /> : null}
      {sheet === 'settings' ? <SettingsSheet group={g} onClose={() => setSheet('')} /> : null}
      {sheet === 'settle' ? <GroupSettleSheet groupId={gid} balances={periodRaw} date={payDate} period={byMonth ? monthName : ''} simplify={g.simplify} nameOf={name} photoOf={photoOf} onClose={() => setSheet('')} /> : null}
    </div>
  );
}

/** Meu saldo no squad, por moeda. Com `month`, é o saldo só daquele mês; `total` (o saldo do squad) aparece embaixo quando difere. */
function MyGroupBalance({ balances, me, nameOf, month = '', total }: { balances: Balances; me: string; nameOf: (id: string) => string; month?: string; total?: Balances }) {
  const rows = Object.entries(balances).map(([c, e]) => ({ c, net: e.net[me] ?? 0, with: personView(e, me) }));
  const any = rows.some(r => r.net !== 0);
  const inMonth = month ? ` em ${month}` : '';
  const net = (b: Balances | undefined): Record<string, number> => Object.fromEntries(Object.entries(b ?? {}).map(([c, e]) => [c, e.net[me] ?? 0]).filter(([, v]) => v));
  const all = net(total), cur = net(balances);
  const differs = !!total && JSON.stringify(all) !== JSON.stringify(cur);
  return (
    <section className="card card--hero" aria-label={`Seu saldo no squad${inMonth}`}>
      {!any ? (
        <p className="hero-balance__label">Você está em dia{month ? inMonth : ' neste squad'}. ✨</p>
      ) : rows.filter(r => r.net).map(r => (
        <div key={r.c} className="stack-sm">
          <p className="hero-balance__label">{r.net > 0 ? 'Você tem a receber' : 'Você deve'}{inMonth}</p>
          <p className={`amount ${r.net > 0 ? 'amount--owed' : 'amount--owe'}`}>{money(Math.abs(r.net), r.c)}</p>
          <p className="muted" style={{ fontSize: 13 }}>
            {r.with.map(w => (w.amount > 0 ? `${nameOf(w.id)} te deve ${money(w.amount, r.c)}` : `você deve ${money(-w.amount, r.c)} a ${nameOf(w.id)}`)).join(' · ')}
          </p>
        </div>
      ))}
      {differs ? (
        <p className="muted" style={{ fontSize: 13 }}>No total do squad: {Object.entries(all).map(([c, v]) => (v > 0 ? `você tem a receber ${money(v, c)}` : `você deve ${money(-v, c)}`)).join(' · ') || 'você está em dia'}</p>
      ) : null}
    </section>
  );
}

/** Saldos de todo mundo e quem deve a quem (na visão do squad: simplificada ou não). */
function GroupBalances({ balances, simplify, nameOf, photoOf }: { balances: Balances; simplify: boolean; nameOf: (id: string) => string; photoOf: (id: string) => string }) {
  const cur = Object.keys(balances);
  if (!cur.length) return <EmptyState art={<Icon name="sparkle" size={44} style={{ color: 'var(--gold)' }} />} title="Tudo em dia.">Ninguém deve nada a ninguém neste squad. Amizade blindada. ✨</EmptyState>;
  return (
    <div className="stack">
      {cur.map(c => {
        const e = balances[c];
        return (
          <div className="stack-sm" key={c}>
            {cur.length > 1 ? <h3>{c}</h3> : null}
            <div className="card card--flush">
              {Object.entries(e.net).sort(([, a], [, b]) => b - a).map(([id, v]) => (
                <div className="list-item" key={id}>
                  <Avatar name={nameOf(id)} photo={photoOf(id)} />
                  <span className="list-item__label">{nameOf(id)}<small>{v > 0 ? 'tem a receber' : 'deve'}</small></span>
                  <Amount value={v} currency={c} />
                </div>
              ))}
            </div>
            <p className="card__title" style={{ marginTop: 8 }}>Quem deve a quem{simplify ? ' (simplificado)' : ''}</p>
            <div className="card card--flush">
              {Object.entries(e.pairs).map(([k, v]) => {
                const [x, y] = splitPairKey(k);
                const [debtor, creditor, amt] = v > 0 ? [y, x, v] : [x, y, -v];
                return <div className="debt-line debt-line--pair" key={k}><b title={nameOf(debtor)}>{shortName(nameOf(debtor))}</b> deve <b>{money(amt, c)}</b> a <b title={nameOf(creditor)}>{shortName(nameOf(creditor))}</b></div>;
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AddFriendSheet({ group, onClose }: { group: Group; onClose: () => void }) {
  const { user } = useSession();
  const { friends } = useData();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [q, setQ] = useState('');
  const { hits, searching, err } = usePeopleSearch(q, user?.uid);
  const inSquad = (id: string) => group.memberIds.includes(id);
  const options = friends.filter(f => !inSquad(f.id)).map(f => ({ uid: f.id, name: f.name, photo: f.photo, nick: undefined as string | undefined }));
  const list = hits ?? options;
  async function add(uid: string, name: string) {
    setBusy(uid);
    try { await addMember({ groupId: group.id, uid }); toast(`${name} entrou no squad!`, 'success'); onClose(); }
    catch (e) { toast(callError(e), 'error'); } finally { setBusy(''); }
  }
  return (
    <Sheet title="Adicionar ao squad" onClose={onClose}>
      <div className="stack">
        <div className="search-box">
          <Icon name="search" />
          <input type="search" className="input" value={q} onChange={e => setQ(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false}
            placeholder="Nome, @nick ou e-mail" aria-label="Buscar pessoas com conta por nome, @nick ou e-mail" />
        </div>
        {err ? <p className="field__error" role="alert">{err}</p> : null}
        {!hits ? <p className="field__hint" style={{ margin: 0 }}>{options.length ? 'Suas amizades' : 'Busque qualquer pessoa com conta no GagSplit.'}</p> : null}
        {searching && !hits ? <Spinner label="Buscando" /> : list.length ? (
          <div className="card card--flush" aria-live="polite">
            {list.map(h => (
              <button key={h.uid} className="list-item" disabled={!!busy || inSquad(h.uid)} onClick={() => add(h.uid, h.name)}>
                <Avatar name={h.name} photo={h.photo} />
                <span className="list-item__label">{h.name}{h.nick ? <small>@{h.nick}</small> : null}</span>
                {inSquad(h.uid) ? <small className="muted">já está no squad</small> : busy === h.uid ? <span className="spinner" /> : <Icon name="plus" />}
              </button>
            ))}
          </div>
        ) : hits ? <p className="muted" aria-live="polite">Ninguém encontrado. Quem desligou a busca por nome só aparece pelo e-mail exato. Você também pode mandar o link de convite.</p> : null}
      </div>
    </Sheet>
  );
}

function GhostSheet({ gid, onClose }: { gid: string; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setErr('Digite o nome.'); return; }
    setBusy(true);
    try { await addGhost({ groupId: gid, name }); toast(`${name.trim()} entrou no squad (sem conta).`, 'success'); onClose(); }
    catch (x) { setErr(callError(x)); } finally { setBusy(false); }
  }
  return (
    <Sheet title="Pessoa sem conta" onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <p className="ink-2">Para dividir com quem ainda não usa o GagSplit. A pessoa entra só com o nome; você lança as contas por ela.</p>
        <TextInput label="Nome" value={name} onChange={e => setName(e.target.value)} maxLength={60} error={err} />
        <Button type="submit" variant="primary" busy={busy}>Adicionar</Button>
      </form>
    </Sheet>
  );
}

function InviteSheet({ group, onClose }: { group: Group; onClose: () => void }) {
  const toast = useToast();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  async function make() {
    setBusy(true);
    try { const { token } = await createInvite({ groupId: group.id }); setLink(groupInviteLink(token)); }
    catch (e) { toast(callError(e), 'error'); } finally { setBusy(false); }
  }
  return (
    <Sheet title="Convocar as divas" onClose={onClose}>
      <div className="stack">
        <p className="ink-2">Quem abrir o link e entrar no GagSplit vai direto para o squad <b>{group.name}</b>. O link vale 30 dias.</p>
        {!link ? <Button variant="primary" busy={busy} onClick={make}><Icon name="link" size={20} /> Gerar link de convite</Button> : (
          <>
            <input className="input" readOnly value={link} aria-label="Link de convite" onFocus={e => e.target.select()} />
            <Button variant="primary" onClick={async () => {
              const r = await shareLink('GagSplit', `Vem pro squad "${group.name}" no GagSplit! Divida as contas, não a amizade. 💅`, link);
              if (r === 'copied') toast('Link copiado.', 'success');
            }}><Icon name="share" size={20} /> Compartilhar</Button>
          </>
        )}
      </div>
    </Sheet>
  );
}

function SettingsSheet({ group, onClose }: { group: Group; onClose: () => void }) {
  const toast = useToast();
  const nav = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description);
  const [type, setType] = useState<GroupType>(group.type);
  const [currency, setCurrency] = useState(group.currency);
  const [simplify, setSimplify] = useState(group.simplify);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    updateGroup(group.id, { name, description: description.trim(), type, currency, simplify }).catch(() => toast('Não foi possível salvar.', 'error'));
    toast('Squad atualizado.', 'success');
    onClose();
  }
  async function toggleArchive() {
    const archiving = group.status === 'active';
    if (archiving && !confirm('Encerrar o squad? Ninguém poderá lançar contas novas, mas os saldos e o histórico continuam.')) return;
    updateGroup(group.id, { status: archiving ? 'archived' : 'active' }).catch(() => toast('Não foi possível salvar.', 'error'));
    toast(archiving ? 'Squad encerrado.' : 'Squad reaberto.', 'success');
    onClose();
  }
  async function destroy() {
    if (!confirm(`Apagar "${group.name}" para sempre? Somem as despesas, o histórico e o squad, para todas as pessoas. Não dá para desfazer.`)) return;
    setDeleting(true);
    try {
      await deleteGroup({ groupId: group.id });
      toast('Squad apagado.', 'success');
      nav('/squads', { replace: true });
    } catch (e) {
      toast(callError(e), 'error');
      setDeleting(false);
    }
  }
  return (
    <Sheet title="Configurações do squad" onClose={onClose}>
      <form className="stack" onSubmit={save} noValidate>
        <TextInput label="Nome" value={name} onChange={e => setName(e.target.value)} maxLength={60} />
        <TextInput label="Descrição" value={description} onChange={e => setDescription(e.target.value)} maxLength={300} />
        <Field label="Tipo">{id => (
          <select id={id} className="select" value={type} onChange={e => setType(e.target.value as GroupType)}>
            {GROUP_TYPES.map(t => <option key={t.id} value={t.id}>{t.emoji} {t.label}</option>)}
          </select>
        )}</Field>
        <Field label="Moeda padrão" hint="Vale para despesas novas. As antigas continuam na moeda em que foram lançadas.">{id => (
          <select id={id} className="select" value={currency} onChange={e => setCurrency(e.target.value)}>
            {CURRENCIES.map(c => <option key={c}>{c}</option>)}
          </select>
        )}</Field>
        <Switch label="Simplificar dívidas" hint="Acerta o squad com menos Pix: cada pessoa paga ou recebe o mínimo, sem mudar quanto cada uma deve no total." checked={simplify} onChange={setSimplify} />
        <Button type="submit" variant="primary">Salvar</Button>
        <Button variant={group.status === 'active' ? 'danger' : 'brand'} onClick={toggleArchive}>
          {group.status === 'active' ? 'Encerrar squad' : 'Reabrir squad'}
        </Button>
        {group.status === 'archived' ? (
          <>
            <Button variant="danger" busy={deleting} onClick={destroy}><Icon name="trash" size={20} /> Apagar squad para sempre</Button>
            <p className="muted" style={{ fontSize: 13 }}>Só com todos os saldos zerados. Apaga despesas e histórico para todas as pessoas do squad.</p>
          </>
        ) : null}
      </form>
    </Sheet>
  );
}

/** Nome do squad para o arquivo: sem acento, espaço nem símbolo ("Viagem à Bahia 🌴" -> "viagem-a-bahia"). */
const fileSlug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'squad';
