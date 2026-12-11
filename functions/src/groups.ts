// Mudanças de participação nos squads: só pelo servidor (as regras não deixam o app mexer em memberIds/members).
// Precisam de internet: entrar, sair e convidar não são operações financeiras e não entram na fila offline.
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { randomBytes } from 'node:crypto';
import { nextPairDocs, touchedPairDocs, type Applied, type PairDoc } from './balances.js';
import {
  balanceIsZero, cleanName, GROUP_MEMBERS_MAX, newGhostId, nextAdmin, type Balances, type GroupDoc, type GroupMember,
} from '@gagsplit/domain';

const INVITE_DAYS = 30;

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

async function profileOf(uid: string): Promise<{ name: string; photo: string }> {
  const p = (await db().doc(`profiles/${uid}`).get()).data();
  return { name: cleanName(p?.name) || 'Diva', photo: typeof p?.photo === 'string' ? p.photo : '' };
}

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

/** Adiciona uma amiga ao squad. */
export const addMember = onCall(async req => {
  const me = uidOf(req);
  const groupId = str(req.data?.groupId, 'groupId'), uid = str(req.data?.uid, 'uid');
  const friend = await db().doc(`users/${me}/friends/${uid}`).get();
  if (!friend.exists) throw new HttpsError('permission-denied', 'Só dá para adicionar quem é sua amiga no GagSplit.');
  const prof = await profileOf(uid);
  await db().runTransaction(async tx => {
    const ref = db().doc(`groups/${groupId}`);
    const g = mustMember((await tx.get(ref)).data() as GroupDoc | undefined, me);
    tx.update(ref, addUser(g, uid, prof));
  });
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
    if (!balanceIsZero(b, target)) {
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
  return { groupId: inv.groupId, name: g.name, type: g.type, members: activeCount(g), invitedBy: by.name, already: g.memberIds.includes(me) };
});

/** Entra no squad pelo convite. */
export const joinGroup = onCall(async req => {
  const me = uidOf(req);
  const token = str(req.data?.token, 'token', 60);
  const inv = await openInvite(token);
  const prof = await profileOf(me);
  await db().runTransaction(async tx => {
    const ref = db().doc(`groups/${inv.groupId}`);
    const g = (await tx.get(ref)).data() as GroupDoc | undefined;
    if (!g || g.status !== 'active') throw new HttpsError('failed-precondition', 'Este squad foi encerrado.');
    if (g.memberIds.includes(me)) return;
    tx.update(ref, addUser(g, me, prof));
    tx.update(db().doc(`invitations/${token}`), { uses: FieldValue.increment(1) });
  });
  return { groupId: inv.groupId };
});

/**
 * Apaga um squad encerrado para sempre: despesas (com histórico), convites, saldos e o próprio squad.
 * Só admin, só squad encerrado e só com todos os saldos zerados: assim ninguém perde uma dívida em aberto.
 * Antes de apagar, tira o efeito de cada despesa dos saldos entre pessoas (pairBalances), uma por transação.
 * Se a função cair no meio, chamar de novo continua de onde parou (cada efeito retirado já sai do razão).
 */
export const deleteGroup = onCall({ timeoutSeconds: 540 }, async req => {
  const me = uidOf(req);
  const groupId = str(req.data?.groupId, 'groupId');
  const gref = db().doc(`groups/${groupId}`);
  const g = (await gref.get()).data() as GroupDoc | undefined;
  if (!g) throw new HttpsError('not-found', 'Squad não encontrado.');
  if (!g.members[me]?.active || g.members[me].role !== 'admin') throw new HttpsError('permission-denied', 'Só admins apagam o squad.');
  if (g.status !== 'archived') throw new HttpsError('failed-precondition', 'Encerre o squad antes de apagar.');
  const b = ((await db().doc(`groupBalances/${groupId}`).get()).data()?.byCurrency ?? {}) as Balances;
  if (Object.keys(g.members).some(id => !balanceIsZero(b, id))) {
    throw new HttpsError('failed-precondition', 'Ainda há saldo em aberto neste squad. Acertem (ou excluam as despesas) antes de apagar.');
  }

  // 1. Retira cada despesa dos saldos entre pessoas
  const ledgers = await db().collection('ledgerCurrent').where('groupId', '==', groupId).get();
  for (const l of ledgers.docs) {
    await db().runTransaction(async tx => {
      const s = await tx.get(l.ref);
      if (!s.exists) return;
      const old = s.data() as Applied;
      const ids = touchedPairDocs(old, null);
      const snaps = await Promise.all(ids.map(id => tx.get(db().doc(`pairBalances/${id}`))));
      const cur: Record<string, PairDoc | undefined> = {};
      snaps.forEach((x, i) => { cur[ids[i]] = x.exists ? (x.data() as PairDoc) : undefined; });
      for (const [id, pd] of Object.entries(nextPairDocs(cur, old, null))) {
        const ref = db().doc(`pairBalances/${id}`);
        if (pd) tx.set(ref, { ...pd, updatedAt: FieldValue.serverTimestamp() }); else tx.delete(ref);
      }
      tx.delete(l.ref);
    });
  }

  // 2. Despesas (com o histórico), convites, saldos do squad e, por último, o squad
  const exps = await db().collection('expenses').where('groupId', '==', groupId).get();
  for (const e of exps.docs) await db().recursiveDelete(e.ref);
  const invites = await db().collection('invitations').where('groupId', '==', groupId).get();
  await Promise.all(invites.docs.map(i => i.ref.delete()));
  await db().doc(`groupBalances/${groupId}`).delete();
  await gref.delete();
  return { ok: true };
});
