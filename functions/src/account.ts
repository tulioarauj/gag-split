// Exclusão de conta (LGPD, ADR 0004): perfil, @nick, amizades, pedidos, convites e notificações. O app chama esta função depois de confirmar a identidade de novo
// e, em seguida, apaga o login. Aqui some tudo o que é só da pessoa; o que é histórico de outras pessoas
// (despesas, saldos) fica, sem nome nem foto: nos squads ela vira "Conta excluída".
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { DELETED_NAME, nextAdmin, type GroupDoc, type GroupMember } from '@gagsplit/domain';

/** Login confirmado há no máximo 5 minutos: o app sempre pede a senha (ou o Google) logo antes. */
const RECENT_AUTH_S = 5 * 60;

/** O que muda num squad quando uma pessoa exclui a conta. Função pura, para testar sem Firestore. */
export function groupChangesOnDelete(g: Pick<GroupDoc, 'members' | 'memberIds' | 'status'>, uid: string): Record<string, unknown> | null {
  const m = g.members[uid];
  if (!m) return null;
  const gone: GroupMember = { name: DELETED_NAME, photo: '', kind: 'user', role: 'member', active: false };
  const upd: Record<string, unknown> = {
    [`members.${uid}`]: gone,
    memberIds: FieldValue.arrayRemove(uid),
    pastIds: FieldValue.arrayRemove(uid),
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (m.active) {
    const heir = nextAdmin(g, uid);
    if (heir) upd[`members.${heir}.role`] = 'admin';
    // Sem mais ninguém com conta, o squad não tem quem o administre: fica encerrado (o histórico continua lá)
    const others = Object.entries(g.members).some(([id, x]) => id !== uid && x.active && x.kind === 'user');
    if (!others && g.status === 'active') upd.status = 'archived';
  }
  return upd;
}

export const deleteMyData = onCall(async req => {
  const a = req.auth;
  if (!a) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const authTime = Number(a.token.auth_time ?? 0);
  if (Date.now() / 1000 - authTime > RECENT_AUTH_S) {
    throw new HttpsError('failed-precondition', 'Por segurança, confirme sua identidade de novo.');
  }
  const uid = a.uid;
  const db = getFirestore();
  const bw = db.bulkWriter();

  // Amizades: as duas pontas (a lista da outra pessoa guarda meu nome e foto)
  const friends = await db.collection(`users/${uid}/friends`).get();
  for (const f of friends.docs) bw.delete(db.doc(`users/${f.id}/friends/${uid}`));

  // Pedidos de amizade enviados e recebidos
  const [sent, got] = await Promise.all([
    db.collection('friendRequests').where('from', '==', uid).get(),
    db.collection('friendRequests').where('to', '==', uid).get(),
  ]);
  for (const r of [...sent.docs, ...got.docs]) bw.delete(r.ref);

  // Repetições que a pessoa criou param (o que já foi lançado continua no histórico)
  const recs = await db.collection('recurrences').where('createdBy', '==', uid).where('active', '==', true).get();
  for (const r of recs.docs) bw.update(r.ref, { active: false });
  // Comprovantes que a pessoa enviou (fotos e PDFs): a ficha e o arquivo
  const rcps = await db.collectionGroup('receipts').where('by', '==', uid).get();
  const bucket = getStorage().bucket();
  for (const r of rcps.docs) {
    const eid = r.ref.parent.parent?.id;
    if (eid) await bucket.file(`receipts/${eid}/${r.get('file')}`).delete({ ignoreNotFound: true });
    bw.delete(r.ref);
  }
  // Foto de perfil (avatars/{uid}/...)
  await bucket.deleteFiles({ prefix: `avatars/${uid}/` }).catch(e => console.warn('fotos', e));
  // @nick (handles) da pessoa
  const handles = await db.collection('handles').where('uid', '==', uid).get();
  for (const h of handles.docs) bw.delete(h.ref);

  // Convites de squad criados pela pessoa
  const invites = await db.collection('invitations').where('createdBy', '==', uid).get();
  for (const i of invites.docs) bw.delete(i.ref);
  await bw.close();

  // Squads atuais e antigos: anonimiza a entrada da pessoa (cada um numa transação)
  const [cur, past] = await Promise.all([
    db.collection('groups').where('memberIds', 'array-contains', uid).get(),
    db.collection('groups').where('pastIds', 'array-contains', uid).get(),
  ]);
  const ids = new Set([...cur.docs, ...past.docs].map(d => d.id));
  for (const gid of ids) {
    await db.runTransaction(async tx => {
      const ref = db.doc(`groups/${gid}`);
      const g = (await tx.get(ref)).data() as GroupDoc | undefined;
      const upd = g && groupChangesOnDelete(g, uid);
      if (upd) tx.update(ref, upd);
    });
  }

  // Por último, os documentos da própria pessoa (users/{uid} com as subcoleções)
  await db.recursiveDelete(db.doc(`users/${uid}`));
  await db.doc(`profiles/${uid}`).delete();
  return { ok: true };
});
