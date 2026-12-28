// Amizades: buscar por nome, @nick ou e-mail, link de convite, pedidos, saldo com cada pessoa e despesas em comum.
import { useEffect, useMemo, useState } from 'react';
import { usePeopleSearch } from '../state/peopleSearch';
import { Link, useNavigate, useParams } from 'react-router';
import { collection, orderBy, query, where } from 'firebase/firestore';
import type { ExpenseDoc } from '@gagsplit/domain';
import { db } from '../lib/firebase';
import {
  acceptRequest, declineRequest, friendInviteLink, getProfile, removeFriend, sendRequest, shareLink,
  type PersonHit,
} from '../lib/social';
import { callError, claimGhost, getClaim, getInvite, joinGroup } from '../lib/groups';
import type { Expense } from '../lib/expenses';
import { useSession } from '../state/session';
import { useData } from '../state/data';
import { useLiveQuery } from '../state/live';
import { Avatar, Button, EmptyState, Spinner } from '../components/ui';
import { BalanceRow, money } from '../components/finance';
import { ExpenseList } from '../components/ExpenseList';
import { FriendSettleSheet } from '../components/settle';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toasts';

export function FriendsPage() {
  const { user, data: me } = useSession();
  const data = useData();
  const nav = useNavigate();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [busyId, setBusyId] = useState('');
  const { hits, searching, err } = usePeopleSearch(q, user?.uid);

  if (!data.ready || !me) return <Spinner />;

  async function add(h: PersonHit) {
    setBusyId(h.uid);
    try {
      const theirs = data.incoming.find(r => r.from === h.uid);
      if (theirs) { await acceptRequest(user!, me!, theirs); toast(`Agora você e ${h.name} têm amizade no GagSplit! 💜`, 'success'); }
      else { await sendRequest(user!, me!, h.uid); toast(`Pedido enviado para ${h.name}.`, 'success'); }
    } catch (x) { console.error(x); toast('Não foi possível enviar. Verifique a conexão.', 'error'); } finally { setBusyId(''); }
  }

  function action(h: PersonHit) {
    if (data.friends.some(f => f.id === h.uid)) return <Button size="sm" variant="ghost" onClick={() => nav(`/amigas/${h.uid}`)}>Ver</Button>;
    if (data.outgoing.some(r => r.to === h.uid)) return <small className="muted">pedido enviado</small>;
    const incoming = data.incoming.some(r => r.from === h.uid);
    return <Button size="sm" variant="primary" busy={busyId === h.uid} onClick={() => add(h)}>{incoming ? 'Aceitar' : <><Icon name="userPlus" size={18} /> Adicionar</>}</Button>;
  }

  return (
    <div className="stack">
      <header className="topbar"><div className="topbar__titles"><p className="topbar__eyebrow">Amizades</p><h1>Quem está te devendo?</h1></div></header>

      {data.incoming.length ? (
        <section aria-labelledby="h-req">
          <h2 id="h-req" className="section-title">Pedidos de amizade</h2>
          <div className="card card--flush">
            {data.incoming.map(r => (
              <div className="list-item" key={r.id}>
                <Avatar name={r.fromName} photo={r.fromPhoto} />
                <span className="list-item__label">{r.fromName}<small>quer adicionar você no GagSplit</small></span>
                <Button size="sm" variant="primary" onClick={() => acceptRequest(user!, me!, r).then(() => toast(`Agora você e ${r.fromName} têm amizade no GagSplit! 💜`, 'success')).catch(() => toast('Não foi possível aceitar.', 'error'))}>Aceitar</Button>
                <Button size="sm" variant="ghost" onClick={() => declineRequest(r).catch(() => toast('Não foi possível recusar.', 'error'))}>Recusar</Button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="card stack" aria-labelledby="h-add">
        <h2 id="h-add" style={{ fontSize: 17 }}>Convocar as divas</h2>
        <div className="search-box">
          <Icon name="search" />
          <input type="search" className="input" value={q} onChange={e => setQ(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false}
            placeholder="Nome, @nick ou e-mail" aria-label="Buscar pessoas por nome, @nick ou e-mail" aria-describedby="h-add-hint" />
        </div>
        <p id="h-add-hint" className="field__hint" style={{ margin: 0 }}>Quem desligou a busca por nome só aparece pelo e-mail exato.</p>
        {err ? <p className="field__error" role="alert">{err}</p> : null}
        {searching && !hits ? <Spinner label="Buscando" /> : hits ? (
          hits.length ? (
            <div className="card card--flush" aria-live="polite">
              {hits.map(h => (
                <div className="list-item" key={h.uid}>
                  <Avatar name={h.name} photo={h.photo} />
                  <span className="list-item__label">{h.name}{h.nick ? <small>@{h.nick}</small> : null}</span>
                  {action(h)}
                </div>
              ))}
            </div>
          ) : <p className="muted" aria-live="polite">Ninguém encontrado. Mande o seu link de convite!</p>
        ) : null}
        <Button onClick={async () => {
          const r = await shareLink('GagSplit', 'Bora dividir as contas no GagSplit? Amiga, eu te amo, mas me paga. 💅', friendInviteLink(user!.uid));
          if (r === 'copied') toast('Link copiado.', 'success');
        }}><Icon name="share" size={20} /> Compartilhar meu link</Button>
      </section>

      {data.outgoing.length ? (
        <section aria-labelledby="h-out">
          <h2 id="h-out" className="section-title">Pedidos enviados</h2>
          <div className="card card--flush">
            {data.outgoing.map(r => (
              <div className="list-item" key={r.id}>
                <Icon name="mail" /><span className="list-item__label">Aguardando resposta<small>{data.person(r.to).name !== '…' ? data.person(r.to).name : 'Pedido pendente'}</small></span>
                <Button size="sm" variant="ghost" onClick={() => declineRequest(r).catch(() => undefined)}>Cancelar</Button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="h-fr">
        <h2 id="h-fr" className="section-title">Suas amizades</h2>
        {data.friends.length ? (
          <div className="card card--flush">
            {data.friends.map(f => <BalanceRow key={f.id} name={f.name} photo={f.photo} byCurrency={data.balanceWith(f.id)} onClick={() => nav(`/amigas/${f.id}`)} />)}
          </div>
        ) : <EmptyState art={<Icon name="users" size={44} />} title="Nenhuma amizade ainda.">Busque pelo nome ou mande o seu link. Amizade com conta em dia é outra coisa.</EmptyState>}
      </section>
    </div>
  );
}

export function FriendDetailPage() {
  const { uid: fid = '' } = useParams();
  const { user } = useSession();
  const data = useData();
  const nav = useNavigate();
  const toast = useToast();
  const uid = user!.uid;
  const [settling, setSettling] = useState(false);
  const q = useLiveQuery<ExpenseDoc>(query(collection(db, 'expenses'), where('involved', 'array-contains', uid), orderBy('date', 'desc'), orderBy('createdAt', 'desc')), 'mine:' + uid);
  const shared = useMemo(() => (q.data as Expense[]).filter(e => e.involved.includes(fid)), [q.data, fid]);
  if (!data.ready) return <Spinner />;
  const friend = data.friends.find(f => f.id === fid);
  const p = data.person(fid);
  const bal = data.balanceWith(fid);
  const groupName = (gid: string | null) => (gid ? data.groups.find(g => g.id === gid)?.name ?? data.pastGroups.find(g => g.id === gid)?.name ?? 'Squad' : 'Sem squad');

  return (
    <div className="stack">
      <header className="profile-head">
        <Avatar name={p.name} photo={p.photo} size="lg" />
        <h1>{p.name}</h1>
        {!friend ? <p className="muted">Vocês não têm amizade no app. As contas em comum aparecem aqui.</p> : null}
      </header>
      <section className="card card--hero">
        {Object.keys(bal).length ? Object.entries(bal).map(([c, v]) => (
          <div key={c}>
            <p className="hero-balance__label">{v > 0 ? `${p.name} te deve` : `Você deve a ${p.name}`}</p>
            <p className={`amount ${v > 0 ? 'amount--owed' : 'amount--owe'}`}>{money(Math.abs(v), c)}</p>
          </div>
        )) : <p className="hero-balance__label">Tudo certo entre vocês. Amizade blindada. ✨</p>}
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>Somando squads e contas sem squad.</p>
      </section>
      {Object.keys(bal).length ? <Button variant="gold" onClick={() => setSettling(true)}><Icon name="check" size={20} /> Acertar com {p.name.split(' ')[0]}</Button> : null}
      {settling ? <FriendSettleSheet fid={fid} onClose={() => setSettling(false)} /> : null}
      {friend ? <Link to={`/lancar?amiga=${fid}`} className="btn btn--primary"><Icon name="plus" size={20} /> Lançar uma conta com {p.name.split(' ')[0]}</Link> : null}
      <h2 className="section-title">Despesas em comum</h2>
      {q.loading ? <Spinner /> : shared.length ? <ExpenseList items={shared} me={uid} nameOf={id => (id === uid ? 'Você' : data.person(id).name)} showGroup={groupName} />
        : <p className="muted">Nenhuma despesa em comum ainda.</p>}
      {friend ? (
        <Button variant="ghost" onClick={async () => {
          if (!confirm(`Desfazer a amizade com ${p.name}? As despesas e saldos continuam registrados.`)) return;
          await removeFriend(uid, fid).catch(() => toast('Não foi possível desfazer.', 'error'));
          nav('/amigas');
        }}>Desfazer amizade</Button>
      ) : null}
    </div>
  );
}

/** Link de convite de amizade (/amiga/:uid): mostra quem convidou e manda o pedido. */
export function FriendInvitePage() {
  const { uid: fid = '' } = useParams();
  const { user, data: me } = useSession();
  const data = useData();
  const nav = useNavigate();
  const toast = useToast();
  const [prof, setProf] = useState<{ name: string; photo: string } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => { getProfile(fid).then(setProf).catch(() => setProf(null)); }, [fid]);
  if (prof === undefined || !data.ready || !me) return <Spinner />;
  if (!prof) return <EmptyState art={<Icon name="user" size={44} />} title="Convite inválido.">Não achamos essa pessoa no GagSplit.</EmptyState>;
  if (fid === user!.uid) return <EmptyState art={<Icon name="sparkle" size={44} />} title="Esse é o seu link! 💅">Mande para quem você quer adicionar.</EmptyState>;
  const already = data.friends.some(f => f.id === fid);
  const sent = data.outgoing.some(r => r.to === fid);
  const theirs = data.incoming.find(r => r.from === fid);
  return (
    <div className="stack center">
      <div className="profile-head"><Avatar name={prof.name} photo={prof.photo} size="lg" /><h1>{prof.name}</h1><p className="ink-2">quer dividir as contas com você no GagSplit.</p></div>
      {already ? <Button variant="brand" onClick={() => nav(`/amigas/${fid}`)}>Vocês já são amigas: abrir</Button>
        : sent ? <p className="muted">Pedido enviado. Agora é só aguardar.</p>
          : <Button variant="primary" busy={busy} onClick={async () => {
            setBusy(true);
            try {
              if (theirs) await acceptRequest(user!, me, theirs); else await sendRequest(user!, me, fid);
              toast(theirs ? `Você e ${prof.name} agora têm amizade no GagSplit! 💜` : 'Pedido enviado!', 'success');
              nav('/amigas');
            } catch { toast('Não foi possível enviar. Verifique a conexão.', 'error'); } finally { setBusy(false); }
          }}><Icon name="userPlus" size={20} /> {theirs ? 'Aceitar amizade' : 'Adicionar'}</Button>}
    </div>
  );
}

/** Convite de squad (/convite/:token). Se o squad tem gente sem conta, quem entra pode dizer "sou eu". */
export function GroupInvitePage() {
  const { token = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [inv, setInv] = useState<Awaited<ReturnType<typeof getInvite>> | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [as, setAs] = useState('');
  useEffect(() => { getInvite({ token }).then(setInv).catch(e => setErr(callError(e))); }, [token]);
  if (err) return <EmptyState art={<Icon name="link" size={44} />} title="Convite indisponível.">{err}</EmptyState>;
  if (!inv) return <Spinner />;
  const ghosts = inv.ghosts ?? [];
  return (
    <div className="stack center">
      <div className="profile-head">
        <div className="empty__art"><Icon name="squad" size={44} /></div>
        <p className="ink-2">{inv.invitedBy} te convidou para o squad</p>
        <h1>{inv.name}</h1>
        <p className="muted">{inv.members} pessoas</p>
      </div>
      {inv.already ? <Button variant="brand" onClick={() => nav(`/squads/${inv.groupId}`)}>Você já está no squad: abrir</Button> : (
        <>
          {ghosts.length ? (
            <fieldset className="card stack" style={{ textAlign: 'left' }}>
              <legend className="ink-2" style={{ padding: '0 4px' }}>Você já estava no squad sem conta?</legend>
              {[{ id: '', name: 'Não, entrar como pessoa nova' }, ...ghosts.map(x => ({ id: x.id, name: `Sim, sou ${x.name}` }))].map(o => (
                <label key={o.id || 'new'} className="list-item" style={{ cursor: 'pointer' }}>
                  <input type="radio" name="as" checked={as === o.id} onChange={() => setAs(o.id)} />
                  <span className="list-item__label">{o.name}</span>
                </label>
              ))}
              {as ? <p className="field__hint" style={{ margin: 0 }}>As despesas, pagamentos e saldos dessa pessoa passam para a sua conta.</p> : null}
            </fieldset>
          ) : null}
          <Button variant="primary" busy={busy} onClick={async () => {
            setBusy(true);
            try {
              const r = await joinGroup(as ? { token, ghostId: as } : { token });
              toast('Boas-vindas ao squad! 💅', 'success'); nav(`/squads/${r.groupId}`, { replace: true });
            } catch (e) { toast(callError(e), 'error'); } finally { setBusy(false); }
          }}>Entrar no squad</Button>
        </>
      )}
    </div>
  );
}

/** Link para quem estava sem conta assumir o lugar no squad (/assumir/:token). */
export function ClaimPage() {
  const { token = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [c, setC] = useState<Awaited<ReturnType<typeof getClaim>> | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { getClaim({ token }).then(setC).catch(e => setErr(callError(e))); }, [token]);
  if (err) return <EmptyState art={<Icon name="link" size={44} />} title="Link indisponível.">{err}</EmptyState>;
  if (!c) return <Spinner />;
  return (
    <div className="stack center">
      <div className="profile-head">
        <div className="empty__art"><Icon name="squad" size={44} /></div>
        <p className="ink-2">{c.invitedBy} te chamou para assumir o lugar de</p>
        <h1>{c.ghostName}</h1>
        <p className="muted">no squad {c.name}</p>
      </div>
      {c.state === 'mine' ? <>
        <p className="ink-2">Esse lugar já é seu. Se algo ficou pela metade, confirme de novo para terminar.</p>
        <Button variant="brand" onClick={() => nav(`/squads/${c.groupId}`)}>Abrir o squad</Button>
      </> : null}
      {c.state === 'taken' ? <p className="ink-2">Esse lugar já foi assumido por outra conta.</p> : null}
      {c.state === 'member' ? <p className="ink-2">Sua conta já está (ou já esteve) neste squad. Peça para quem administra acertar o saldo de {c.ghostName} e tirar essa pessoa.</p> : null}
      {c.state === 'open' || c.state === 'mine' ? <>
        {c.state === 'open' ? <p className="ink-2">Se você é {c.ghostName}, as despesas, pagamentos e saldos dessa pessoa no squad passam para a sua conta.</p> : null}
        <Button variant="primary" busy={busy} onClick={async () => {
          setBusy(true);
          try { const r = await claimGhost({ token }); toast('Pronto! Agora as contas estão na sua conta. 💅', 'success'); nav(`/squads/${r.groupId}`, { replace: true }); }
          catch (e) { toast(callError(e), 'error'); } finally { setBusy(false); }
        }}>{c.state === 'mine' ? 'Terminar' : `Sou ${c.ghostName}`}</Button>
      </> : null}
    </div>
  );
}
