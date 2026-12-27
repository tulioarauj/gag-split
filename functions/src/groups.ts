// Mudanças de participação nos squads: só pelo servidor (as regras não deixam o app mexer em memberIds/members).
// Precisam de internet: entrar, sair e convidar não são operações financeiras e não entram na fila offline.
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { randomBytes } from 'node:crypto';
import { getStorage } from 'firebase-admin/storage';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { diffDelta, groupContribution, legacySimplifyOf, type Applied } from './balances.js';
import { readPairs, writePairs } from './expenses.js';
import { deliver, joinNotifs, namesOf } from './notify.js';
import {
  cleanName, GROUP_MEMBERS_MAX, groupSettled, isGhost, renameBalances, renameEffect, renameExpense, renameIds, type ExpenseDoc, newGhostId, nextAdmin, personSettled, type Balances, type GroupDoc, type GroupMember,
} from '@gagsplit/domain';

const INVITE_DAYS = 30;

/** Avisa quem administra o squad que entrou gente nova (um aviso que falha não desfaz a entrada). */
async function tellAdmins(gid: string, g: GroupDoc, who: string, whoName: string, actor: string, ghostName?: string) {
  const ids = Object.keys(g.members).filter(id => g.members[id].role === 'admin');
  // O nome de quem entrou vem de quem chamou: logo depois do cadastro o perfil público pode ainda não existir
  const name = await namesOf([who, actor, ...ids], { [who]: whoName });
  await deliver(joinNotifs(gid, g, who, actor, name, Date.now(), ghostName)).catch(e => logger.error('aviso de entrada falhou', e));
}

export function uidOf(req: CallableRequest): string {
  const a = req.auth;
  if (!a) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (a.token.email_verified !== true) throw new HttpsError('permission-denied', 'Confirme seu e-mail antes.');
  return a.uid;
}

const str = (v: unknown, name: string, max = 200): string => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new HttpsError('invalid-argument', `Campo inválido: ${name}.`);
  return v.trim();
};

const db = () => getFirestore();

function mustMember(g: GroupDoc | undefined, uid: string): GroupDoc {
  if (!g) throw new HttpsError('not-found', 'Squad não encontrado.');
  if (!g.memberIds.includes(uid)) throw new HttpsError('permission-denied', 'Você não faz parte deste squad.');
  if (g.status !== 'active') throw new HttpsError('failed-precondition', 'Este squad foi encerrado.');
  return g;
}

const activeCount = (g: GroupDoc) => Object.values(g.members).filter(m => m.active).length;

/** Nome e foto do perfil público. `fallback`: o nome da conta (login), para quem acabou de se cadastrar e ainda não tem perfil gravado. */
async function profileOf(uid: string, fallback = ''): Promise<{ name: string; photo: string }> {
  const p = (await db().doc(`profiles/${uid}`).get()).data();
  return { name: cleanName(p?.name) || cleanName(fallback) || 'Diva', photo: typeof p?.photo === 'string' ? p.photo : '' };
}

/** Nome que a conta de login carrega (displayName do cadastro); vazio se não houver. */
const loginName = (req: CallableRequest): string => (typeof req.auth?.token.name === 'string' ? req.auth.token.name : '');

/** Põe uma pessoa com conta no squad (ou reativa quem tinha saído). */
function addUser(g: GroupDoc, uid: string, prof: { name: string; photo: string }): Partial<GroupDoc> & Record<string, unknown> {
  if (g.memberIds.includes(uid)) throw new HttpsError('already-exists', 'Essa pessoa já está no squad.');
  if (activeCount(g) >= GROUP_MEMBERS_MAX) throw new HttpsError('resource-exhausted', `O squad pode ter até ${GROUP_MEMBERS_MAX} pessoas.`);
  const prev = g.members[uid];
  const m: GroupMember = { name: prof.name, photo: prof.photo, kind: 'user', role: prev?.role ?? 'member', active: true };
  return {
    memberIds: FieldValue.arrayUnion(uid) as unknown as string[],
    pastIds: FieldValue.arrayRemove(uid) as unknown as string[],
    [`members.${uid}`]: m,
    updatedAt: FieldValue.serverTimestamp(),
  };
}

/** Adiciona ao squad qualquer pessoa com conta no GagSplit (ela recebe um aviso). */
export const addMember = onCall(async req => {
  const me = uidOf(req);
  const groupId = str(req.data?.groupId, 'groupId'), uid = str(req.data?.uid, 'uid', 128);
  if (isGhost(uid) || !(await db().doc(`profiles/${uid}`).get()).exists) throw new HttpsError('not-found', 'Essa conta não existe mais.');
  const prof = await profileOf(uid);
  const squad = await db().runTransaction(async tx => {
    const ref = db().doc(`groups/${groupId}`);
    const g = mustMember((await tx.get(ref)).data() as GroupDoc | undefined, me);
    tx.update(ref, addUser(g, uid, prof));
    return g;
  });
  await tellAdmins(groupId, squad, uid, prof.name, me);
  const name = await namesOf([me]);
  await deliver([{
    to: uid, id: `sq_${groupId}_${uid}_${Date.now()}`, type: 'squad', title: `${name(me)} te colocou no squad ${squad.name}`,
    body: 'Agora vocês dividem as contas por lá.', link: `/squads/${groupId}`, actor: me,
  }]).catch(() => undefined);
  return { ok: true };
});

/** Adiciona alguém sem conta, só pelo nome (para dividir com quem ainda não usa o app). */
export const addGhost = onCall(async req => {
  const me = uidOf(req);
  const groupId = str(req.data?.groupId, 'groupId');
  const name = cleanName(req.data?.name);
  if (!name) throw new HttpsError('invalid-argument', 'Digite o nome.');
  const id = newGhostId();
  await db().runTransaction(async tx => {
    const ref = db().doc(`groups/${groupId}`);
    const g = mustMember((await tx.get(ref)).data() as GroupDoc | undefined, me);
    if (activeCount(g) >= GROUP_MEMBERS_MAX) throw new HttpsError('resource-exhausted', `O squad pode ter até ${GROUP_MEMBERS_MAX} pessoas.`);
    const m: GroupMember = { name, photo: '', kind: 'ghost', role: 'member', active: true };
    tx.update(ref, { [`members.${id}`]: m, updatedAt: FieldValue.serverTimestamp() });
  });
  return { id };
});

/** Tira alguém do squad (a própria pessoa, ou um admin tirando outra). Só com saldo zerado. */
async function removeFrom(me: string, groupId: string, target: string) {
  await db().runTransaction(async tx => {
    const ref = db().doc(`groups/${groupId}`);
    const g = mustMember((await tx.get(ref)).data() as GroupDoc | undefined, me);
    const m = g.members[target];
    if (!m || !m.active) throw new HttpsError('not-found', 'Essa pessoa não está no squad.');
    if (target !== me && g.members[me]?.role !== 'admin') throw new HttpsError('permission-denied', 'Só admins tiram outras pessoas do squad.');
    const b = ((await tx.get(db().doc(`groupBalances/${groupId}`))).data()?.byCurrency ?? {}) as Balances;
    if (!personSettled(b, target, g.simplify)) {
      throw new HttpsError('failed-precondition', target === me
        ? 'Acerte seu saldo no squad antes de sair. Sem migué! 💅'
        : 'Essa pessoa ainda tem saldo no squad. Acertem antes de tirá-la.');
    }
    const upd: Record<string, unknown> = { [`members.${target}.active`]: false, updatedAt: FieldValue.serverTimestamp() };
    if (m.kind === 'user') {
      upd.memberIds = FieldValue.arrayRemove(target);
      upd.pastIds = FieldValue.arrayUnion(target);
    }
    // Se saiu o último admin, a pessoa com conta mais antiga na lista vira admin
    const heir = nextAdmin(g, target);
    if (heir) upd[`members.${heir}.role`] = 'admin';
    tx.update(ref, upd);
  });
}

export const leaveGroup = onCall(async req => {
  const me = uidOf(req);
  await removeFrom(me, str(req.data?.groupId, 'groupId'), me);
  return { ok: true };
});

export const removeMember = onCall(async req => {
  const me = uidOf(req);
  await removeFrom(me, str(req.data?.groupId, 'groupId'), str(req.data?.id, 'id'));
  return { ok: true };
});

/** Cria um link de convite para o squad (vale 30 dias). */
export const createInvite = onCall(async req => {
  const me = uidOf(req);
  const groupId = str(req.data?.groupId, 'groupId');
  const g = mustMember((await db().doc(`groups/${groupId}`).get()).data() as GroupDoc | undefined, me);
  const token = randomBytes(15).toString('base64url');
  await db().doc(`invitations/${token}`).create({
    kind: 'group', groupId, groupName: g.name, createdBy: me,
    createdAt: FieldValue.serverTimestamp(),
    expiresAt: Timestamp.fromMillis(Date.now() + INVITE_DAYS * 864e5),
    uses: 0,
  });
  return { token };
});

async function openInvite(token: string) {
  const s = await db().doc(`invitations/${token}`).get();
  const inv = s.data();
  if (!inv || inv.kind !== 'group') throw new HttpsError('not-found', 'Convite não encontrado.');
  if ((inv.expiresAt as Timestamp).toMillis() < Date.now()) throw new HttpsError('deadline-exceeded', 'Este convite expirou. Peça um novo.');
  return inv as { groupId: string; groupName: string; createdBy: string };
}

/** Prévia do convite (nome do squad, quem convidou, quantas pessoas). */
export const getInvite = onCall(async req => {
  const me = uidOf(req);
  const inv = await openInvite(str(req.data?.token, 'token', 60));
  const g = (await db().doc(`groups/${inv.groupId}`).get()).data() as GroupDoc | undefined;
  if (!g || g.status !== 'active') throw new HttpsError('failed-precondition', 'Este squad foi encerrado.');
  const by = await profileOf(inv.createdBy);
  return {
    groupId: inv.groupId, name: g.name, type: g.type, members: activeCount(g), invitedBy: by.name, already: g.memberIds.includes(me),
    // Quem está no squad sem conta: quem entra pode dizer "sou eu" e assumir o lugar
    ghosts: g.members[me] ? [] : openGhosts(g),
  };
});

/** Entra no squad pelo convite (com `ghostId`, entra assumindo o lugar de quem estava sem conta). */
export const joinGroup = onCall({ timeoutSeconds: 300 }, async req => {
  const me = uidOf(req);
  const token = str(req.data?.token, 'token', 60);
  const inv = await openInvite(token);
  const prof = await profileOf(me, loginName(req));
  if (req.data?.ghostId != null) {
    const r = await mergeGhost(inv.groupId, str(req.data.ghostId, 'ghostId', 40), me, prof);
    await db().doc(`invitations/${token}`).update({ uses: FieldValue.increment(1) });
    if (r) await tellAdmins(inv.groupId, r.g, me, prof.name, me, r.ghostName);
    return { groupId: inv.groupId };
  }
  const joined = await db().runTransaction(async tx => {
    const ref = db().doc(`groups/${inv.groupId}`);
    const g = (await tx.get(ref)).data() as GroupDoc | undefined;
    if (!g || g.status !== 'active') throw new HttpsError('failed-precondition', 'Este squad foi encerrado.');
    if (g.memberIds.includes(me)) return null;
    tx.update(ref, addUser(g, me, prof));
    tx.update(db().doc(`invitations/${token}`), { uses: FieldValue.increment(1) });
    return g;
  });
  if (joined) await tellAdmins(inv.groupId, joined, me, prof.name, me);
  return { groupId: inv.groupId };
});

/**
 * Apaga um squad encerrado para sempre: despesas (com histórico), convites, saldos e o próprio squad.
 * Só admin, só squad encerrado e só quite (na visão do squad): assim ninguém perde uma dívida em aberto.
 * Antes, retira dos saldos entre pessoas o que o squad somava neles.
 */
export const deleteGroup = onCall({ timeoutSeconds: 540 }, async req => {
  const me = uidOf(req);
  const groupId = str(req.data?.groupId, 'groupId');
  const gref = db().doc(`groups/${groupId}`);
  const gbRef = db().doc(`groupBalances/${groupId}`);
  await db().runTransaction(async tx => {
    const g = (await tx.get(gref)).data() as GroupDoc | undefined;
    if (!g) throw new HttpsError('not-found', 'Squad não encontrado.');
    if (!g.members[me]?.active || g.members[me].role !== 'admin') throw new HttpsError('permission-denied', 'Só admins apagam o squad.');
    if (g.status !== 'archived') throw new HttpsError('failed-precondition', 'Encerre o squad antes de apagar.');
    const gbData = (await tx.get(gbRef)).data();
    const b = (gbData?.byCurrency ?? {}) as Balances;
    if (!groupSettled(b, g.simplify)) {
      throw new HttpsError('failed-precondition', 'Ainda há saldo em aberto neste squad. Acertem (ou excluam as despesas) antes de apagar.');
    }
    // Tira a contribuição do squad dos saldos entre pessoas e zera os saldos do squad, numa transação só
    const writes = await readPairs(tx, diffDelta(groupContribution(b, gbData?.appliedSimplify === true, legacySimplifyOf(gbData)), {}));
    writePairs(tx, writes);
    tx.delete(gbRef);
  });

  // Depois: razão, despesas (com o histórico e os comprovantes), convites e, por último, o squad
  const bw = db().bulkWriter();
  for (const l of (await db().collection('ledgerCurrent').where('groupId', '==', groupId).get()).docs) bw.delete(l.ref);
  for (const i of (await db().collection('invitations').where('groupId', '==', groupId).get()).docs) bw.delete(i.ref);
  for (const r of (await db().collection('recurrences').where('groupId', '==', groupId).get()).docs) bw.delete(r.ref);
  await bw.close();
  const bucket = getStorage().bucket();
  for (const e of (await db().collection('expenses').where('groupId', '==', groupId).get()).docs) {
    await bucket.deleteFiles({ prefix: `receipts/${e.id}/` }); // comprovantes
    await db().recursiveDelete(e.ref);
  }
  await gref.delete();
  return { ok: true };
});

/**
 * Quando "simplificar dívidas" muda (ou um squad antigo ainda reflete os pares crus), troca nos saldos entre
 * pessoas a contribuição do squad pela da visão nova, na mesma transação que marca a visão aplicada.
 */
export const onGroupUpdate = onDocumentUpdated('groups/{gid}', async event => {
  const gid = event.params.gid;
  await db().runTransaction(async tx => {
    const g = (await tx.get(db().doc(`groups/${gid}`))).data() as GroupDoc | undefined;
    const gbRef = db().doc(`groupBalances/${gid}`);
    const gbData = (await tx.get(gbRef)).data();
    if (!g || !gbData) return;
    const applied = gbData.appliedSimplify === true, legacy = legacySimplifyOf(gbData);
    // Também migra a visão simplificada aproximada (antes da 1.7.1) para a exata
    if (applied === (g.simplify === true) && !(applied && legacy)) return;
    const b = (gbData.byCurrency ?? {}) as Balances;
    const writes = await readPairs(tx, diffDelta(groupContribution(b, applied, legacy), groupContribution(b, g.simplify === true)));
    writePairs(tx, writes);
    tx.update(gbRef, { appliedSimplify: g.simplify === true, simplifyExact: true, updatedAt: FieldValue.serverTimestamp() });
  });
});

/**
 * Chave Pix de quem vai receber, para montar o copia e cola. A chave é privada: só sai para quem tem conta
 * com a pessoa (amizade, mesmo squad ativo, ou saldo entre as duas).
 */
export const getPix = onCall(async req => {
  const me = uidOf(req);
  const uid = str(req.data?.uid, 'uid');
  if (uid === me) throw new HttpsError('invalid-argument', 'Essa é a sua própria chave.');
  const [friend, pair, shared] = await Promise.all([
    db().doc(`users/${me}/friends/${uid}`).get(),
    db().doc(`pairBalances/${me < uid ? `${me}_${uid}` : `${uid}_${me}`}`).get(),
    db().collection('groups').where('memberIds', 'array-contains', me).get(),
  ]);
  const inSquad = shared.docs.some(d => (d.data() as GroupDoc).memberIds.includes(uid));
  if (!friend.exists && !pair.exists && !inSquad) throw new HttpsError('permission-denied', 'Vocês não têm contas em comum.');
  const u = (await db().doc(`users/${uid}`).get()).data();
  return { name: cleanName(u?.name) || 'Diva', pix: u?.pix ?? null };
});

// ---------------------------------------------------------------------------------------------------------------
// Assumir o lugar de quem estava sem conta: as despesas, pagamentos e saldos do squad passam para a conta.
// Só por consentimento: quem tem o link (ou o convite do squad) entra com a própria conta e confirma "sou eu".

const openGhosts = (g: GroupDoc) =>
  Object.entries(g.members).filter(([id, m]) => isGhost(id) && m.kind === 'ghost' && m.active && !m.mergedInto).map(([id, m]) => ({ id, name: m.name }));

/** Link para uma pessoa sem conta assumir o lugar dela (vale 30 dias). */
export const createClaimInvite = onCall(async req => {
  const me = uidOf(req);
  const groupId = str(req.data?.groupId, 'groupId'), ghostId = str(req.data?.ghostId, 'ghostId', 40);
  const g = mustMember((await db().doc(`groups/${groupId}`).get()).data() as GroupDoc | undefined, me);
  if (!openGhosts(g).some(x => x.id === ghostId)) throw new HttpsError('not-found', 'Essa pessoa não está mais no squad sem conta.');
  const token = randomBytes(15).toString('base64url');
  await db().doc(`invitations/${token}`).create({
    kind: 'claim', groupId, ghostId, groupName: g.name, createdBy: me,
    createdAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + INVITE_DAYS * 864e5), uses: 0,
  });
  return { token };
});

async function openClaim(token: string) {
  const inv = (await db().doc(`invitations/${token}`).get()).data();
  if (!inv || inv.kind !== 'claim') throw new HttpsError('not-found', 'Link não encontrado.');
  if ((inv.expiresAt as Timestamp).toMillis() < Date.now()) throw new HttpsError('deadline-exceeded', 'Este link expirou. Peça um novo.');
  return inv as { groupId: string; ghostId: string; createdBy: string };
}

/** Prévia do link: squad, nome de quem estava sem conta e quem mandou. */
export const getClaim = onCall(async req => {
  const me = uidOf(req);
  const inv = await openClaim(str(req.data?.token, 'token', 60));
  const g = (await db().doc(`groups/${inv.groupId}`).get()).data() as GroupDoc | undefined;
  if (!g || g.status !== 'active') throw new HttpsError('failed-precondition', 'Este squad foi encerrado.');
  const m = g.members[inv.ghostId];
  if (!m) throw new HttpsError('not-found', 'Link não encontrado.');
  const by = await profileOf(inv.createdBy);
  return {
    groupId: inv.groupId, name: g.name, ghostName: m.name, invitedBy: by.name,
    state: m.mergedInto === me ? 'mine' : m.mergedInto ? 'taken' : g.members[me] ? 'member' : 'open',
  };
});

export const claimGhost = onCall({ timeoutSeconds: 300 }, async req => {
  const me = uidOf(req);
  const token = str(req.data?.token, 'token', 60);
  const inv = await openClaim(token);
  const prof = await profileOf(me, loginName(req));
  const r = await mergeGhost(inv.groupId, inv.ghostId, me, prof);
  await db().doc(`invitations/${token}`).update({ uses: FieldValue.increment(1) });
  if (r) await tellAdmins(inv.groupId, r.g, me, prof.name, me, r.ghostName);
  return { groupId: inv.groupId };
});

/**
 * Troca `ghost` por `me` no squad. Três passos, todos repetíveis (se algo cair no meio, abrir o link de novo termina):
 * 1. no squad: a conta entra no lugar (mesma posição de admin/membro) e o sem conta fica marcado como assumido;
 *    a partir daqui o gatilho das despesas já troca o id em qualquer edição que chegar;
 * 2. em cada despesa do squad (e no que ela vale nos saldos): troca o id;
 * 3. no saldo do squad e nos saldos entre pessoas: troca o id e soma o que agora é da conta.
 */
async function mergeGhost(groupId: string, ghost: string, me: string, prof: { name: string; photo: string }): Promise<{ g: GroupDoc; ghostName: string } | null> {
  const ref = db().doc(`groups/${groupId}`);
  // null quando só está retomando um lugar já assumido (aí não há gente nova para avisar)
  const fresh = await db().runTransaction(async tx => {
    const g = (await tx.get(ref)).data() as GroupDoc | undefined;
    if (!g || g.status !== 'active') throw new HttpsError('failed-precondition', 'Este squad foi encerrado.');
    const m = g.members[ghost];
    if (!m || m.kind !== 'ghost') throw new HttpsError('not-found', 'Essa pessoa não está no squad.');
    if (m.mergedInto === me) return null; // retomando
    if (m.mergedInto) throw new HttpsError('already-exists', 'Esse lugar já foi assumido por outra conta.');
    if (!m.active) throw new HttpsError('failed-precondition', 'Essa pessoa saiu do squad.');
    if (g.members[me]) {
      throw new HttpsError('failed-precondition', 'Sua conta já está (ou já esteve) neste squad. Peça para quem administra acertar o saldo e tirar a pessoa sem conta.');
    }
    const nm: GroupMember = { name: prof.name, photo: prof.photo, kind: 'user', role: m.role, active: true };
    tx.update(ref, {
      [`members.${ghost}.active`]: false, [`members.${ghost}.mergedInto`]: me, [`members.${me}`]: nm,
      memberIds: FieldValue.arrayUnion(me), updatedAt: FieldValue.serverTimestamp(),
    });
    return { g, ghostName: m.name };
  });

  const al = { [ghost]: me };
  const exps = await db().collection('expenses').where('groupId', '==', groupId).get();
  const todo = exps.docs.filter(d => ((d.data() as ExpenseDoc).involved ?? []).includes(ghost));
  for (let i = 0; i < todo.length; i += 10) {
    await Promise.all(todo.slice(i, i + 10).map(s => db().runTransaction(async tx => {
      const eref = s.ref, lref = db().doc(`ledgerCurrent/exp_${s.id}`);
      const [e, l] = await Promise.all([tx.get(eref), tx.get(lref)]);
      const d = e.data() as ExpenseDoc | undefined;
      if (d && d.involved.includes(ghost)) {
        const r = renameExpense(d, al);
        tx.update(eref, { payers: r.payers, split: r.split, shares: r.shares, involved: r.involved });
      }
      const a = l.data() as Applied | undefined;
      if (a && a.involved.includes(ghost)) tx.set(lref, { ...a, effect: renameEffect(a.effect, al), involved: renameIds(a.involved, al) });
    })));
  }

  await db().runTransaction(async tx => {
    const g = (await tx.get(ref)).data() as GroupDoc;
    const gbRef = db().doc(`groupBalances/${groupId}`);
    const gbData = (await tx.get(gbRef)).data();
    const gb = (gbData?.byCurrency ?? {}) as Balances;
    const next = renameBalances(gb, al);
    const delta = diffDelta(groupContribution(gb, gbData?.appliedSimplify === true, legacySimplifyOf(gbData)), groupContribution(next, g.simplify));
    const pairs = await readPairs(tx, delta);
    tx.set(gbRef, { byCurrency: next, appliedSimplify: g.simplify, simplifyExact: true, updatedAt: FieldValue.serverTimestamp() });
    writePairs(tx, pairs);
  });  return fresh;
}
