// Notificações dentro do app (users/{uid}/notifications) e push nos aparelhos. Parte pura: quem recebe e o texto.
// Ids determinísticos (evento + revisão): reentregas do mesmo evento não duplicam nada.
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { logger } from 'firebase-functions';
import { formatMoney, isGhost, type ExpenseDoc } from '@gagsplit/domain';

export type NotifType = 'expense' | 'payment' | 'comment' | 'friend' | 'squad';
export interface Notif { to: string; id: string; type: NotifType; title: string; body: string; link: string; actor: string }

/** Notificações ficam 90 dias (política de TTL no campo expireAt). */
const KEEP_DAYS = 90;

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const quote = (s: string) => `“${cut(s, 60)}”`;
const realOthers = (ids: Iterable<string>, actor: string) => [...new Set(ids)].filter(id => id !== actor && !isGhost(id));

/**
 * O que avisar quando uma despesa ou pagamento é aceito pelo servidor (before = versão aceita anterior).
 * `name` resolve nomes; `squad` é o nome do squad (ou null fora de squad).
 */
export function expenseNotifs(eid: string, before: ExpenseDoc | undefined, after: ExpenseDoc, name: (id: string) => string, squad: string | null): Notif[] {
  const actor = after.updatedBy;
  const who = name(actor);
  const where = squad ?? 'Fora de squads';
  const link = `/despesa/${eid}`;
  const action = after.rev === 1 ? 'create' : after.deleted && !before?.deleted ? 'delete' : !after.deleted && before?.deleted ? 'restore' : 'edit';
  // Mesma revisão antes e depois: entrou agora porque a última pessoa aceitou. Quem aceitou já sabe da conta.
  const answered = before?.rev === after.rev ? Object.keys(after.consents ?? {}) : [];
  const recipients = realOthers([...after.involved, ...(before?.involved ?? [])], actor).filter(r => !answered.includes(r));
  const money = (v: number) => formatMoney(v, after.currency);
  const id = (to: string) => `exp_${eid}_r${after.rev}_${to}`;

  if (after.kind === 'payment') {
    const from = after.payers[0]?.id ?? '', to = after.shares[0]?.id ?? '';
    return recipients.map(r => {
      let title: string;
      if (action === 'delete') title = `${who} estornou um pagamento de ${money(after.amount)}`;
      else if (action === 'restore') title = `${who} desfez o estorno de um pagamento de ${money(after.amount)}`;
      else if (r === to) title = actor === from ? `${who} te pagou ${money(after.amount)} 💸` : `${who} registrou que ${name(from)} te pagou ${money(after.amount)}`;
      else if (r === from) title = actor === to ? `${who} confirmou que recebeu ${money(after.amount)} de você` : `${who} registrou seu pagamento de ${money(after.amount)} para ${name(to)}`;
      else title = `${who} registrou um pagamento de ${money(after.amount)}`;
      return { to: r, id: id(r), type: 'payment' as const, title, body: where, link, actor };
    });
  }

  const verb = { create: 'lançou', edit: 'editou', delete: 'excluiu', restore: 'restaurou' }[action];
  return recipients.map(r => {
    const detail = after.deleted ? 'Saiu dos saldos.' : shareText(after, r);
    return { to: r, id: id(r), type: 'expense' as const, title: `${who} ${verb} ${quote(after.description)}`, body: `${where} · ${detail}`, link, actor };
  });
}

/** Quanto a pessoa paga ou recebe numa despesa, em palavras. */
function shareText(e: ExpenseDoc, id: string): string {
  const mine = (e.payers.find(p => p.id === id)?.amount ?? 0) - (e.shares.find(s => s.id === id)?.amount ?? 0);
  return mine < 0 ? `Sua parte: ${formatMoney(-mine, e.currency)}` : mine > 0 ? `Você tem a receber ${formatMoney(mine, e.currency)}` : 'Você está quite nesta conta.';
}

/** Despesa fora de squad esperando o aceite de quem não é amizade: pede a resposta a cada pessoa. */
export function consentNotifs(eid: string, e: ExpenseDoc, waiting: string[], name: (id: string) => string): Notif[] {
  return waiting.map(to => ({
    to, id: `ask_${eid}_r${e.rev}_${to}`, type: 'expense', title: `${name(e.updatedBy)} quer dividir ${quote(e.description)} com você`,
    body: `${shareText(e, to)} · Só entra nos saldos se você aceitar.`, link: `/despesa/${eid}`, actor: e.updatedBy,
  }));
}

/** Alguém aceitou ou recusou: avisa quem gravou a versão da despesa. */
export function answerNotifs(eid: string, e: ExpenseDoc, who: string, accepted: boolean, name: (id: string) => string): Notif[] {
  return realOthers([e.updatedBy], who).map(to => ({
    to, id: `ans_${eid}_r${e.rev}_${who}_${accepted ? 'sim' : 'nao'}`, type: 'expense',
    title: `${name(who)} ${accepted ? 'aceitou' : 'não aceitou'} dividir ${quote(e.description)}`,
    body: accepted ? 'Quando todo mundo aceitar, a conta entra nos saldos.' : 'A conta não entrou nos saldos. Edite para mudar a divisão ou tirar a pessoa.',
    link: `/despesa/${eid}`, actor: who,
  }));
}

/** Comentário novo: avisa quem está na despesa (menos quem comentou). */
export function commentNotifs(eid: string, cid: string, e: ExpenseDoc, by: string, text: string, name: (id: string) => string): Notif[] {
  const title = e.kind === 'payment' ? `${name(by)} comentou num pagamento` : `${name(by)} comentou em ${quote(e.description)}`;
  return realOthers(e.involved, by).map(r => ({
    to: r, id: `com_${eid}_${cid}_${r}`, type: 'comment', title, body: cut(text, 120), link: `/despesa/${eid}`, actor: by,
  }));
}

/**
 * Gente nova no squad: avisa quem administra (menos quem entrou e quem colocou).
 * `ghostName`: entrou assumindo o lugar de quem estava sem conta. `stamp` deixa o id único por entrada.
 */
export function joinNotifs(gid: string, g: { name: string; members: Record<string, { role: string; active: boolean; kind: string }> },
  who: string, actor: string, name: (id: string) => string, stamp: number, ghostName?: string): Notif[] {
  const admins = Object.entries(g.members)
    .filter(([id, m]) => m.role === 'admin' && m.active && m.kind === 'user' && !isGhost(id) && id !== who && id !== actor).map(([id]) => id);
  const title = actor === who ? `${name(who)} entrou no squad ${g.name}` : `${name(actor)} colocou ${name(who)} no squad ${g.name}`;
  const body = ghostName ? `Assumiu o lugar de ${ghostName}.` : actor === who ? 'Entrou pelo link de convite.' : 'Agora tem gente nova dividindo as contas.';
  return admins.map(to => ({ to, id: `join_${gid}_${who}_${stamp}_${to}`, type: 'squad' as const, title, body, link: `/squads/${gid}`, actor }));
}

/** Grava as notificações (fora das transações financeiras: um aviso que falha não desfaz um saldo). */
export async function deliver(list: Notif[]) {
  if (!list.length) return;
  const db = getFirestore();
  const expireAt = Timestamp.fromMillis(Date.now() + KEEP_DAYS * 864e5);
  // create (não set): se o aviso já existe, este evento já foi entregue antes e não ganha push repetido
  const made = await Promise.all(list.map(n => db.doc(`users/${n.to}/notifications/${n.id}`).create({
    type: n.type, title: n.title, body: n.body, link: n.link, actor: n.actor, read: false, at: FieldValue.serverTimestamp(), expireAt,
  }).then(() => n, e => { if (e?.code === 6) return null; throw e; })));
  await sendPush(made.filter((n): n is Notif => !!n)).catch(e => logger.error('push falhou', e));
}

/** Push para os aparelhos de cada pessoa (users/{uid}/devices). Tokens que não valem mais são apagados. */
export async function sendPush(list: Notif[]) {
  if (!list.length) return;
  const db = getFirestore();
  const byUser = new Map<string, Notif[]>();
  for (const n of list) byUser.set(n.to, [...(byUser.get(n.to) ?? []), n]);
  for (const [uid, ns] of byUser) {
    const devs = await db.collection(`users/${uid}/devices`).get();
    if (devs.empty) continue;
    const tokens = devs.docs.map(d => d.get('token') as string);
    for (const n of ns) {
      const r = await getMessaging().sendEachForMulticast({
        tokens,
        webpush: { headers: { Urgency: 'normal', TTL: String(3 * 86400) }, data: { title: n.title, body: n.body, link: n.link, tag: n.id } },
      });
      r.responses.forEach((x, i) => {
        const code = x.error?.code ?? '';
        if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
          void devs.docs[i].ref.delete().catch(() => undefined);
        }
      });
    }
  }
}

/** Nomes do perfil público (para os textos). `known` traz nomes já à mão (ex.: membros do squad, sem conta incluídos). */
export async function namesOf(ids: string[], known: Record<string, string> = {}): Promise<(id: string) => string> {
  const db = getFirestore();
  const real = [...new Set(ids)].filter(id => id && !isGhost(id) && !known[id]);
  const snaps = real.length ? await db.getAll(...real.map(id => db.doc(`profiles/${id}`))) : [];
  const map = new Map<string, string>(Object.entries(known));
  for (const s of snaps) map.set(s.id, (s.data()?.name as string | undefined) || 'Alguém');
  return (id: string) => (map.get(id) ?? 'Alguém').split(' ')[0];
}
