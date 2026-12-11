// Avisos que não são financeiros: comentários e pedidos de amizade.
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { getFirestore } from 'firebase-admin/firestore';
import type { ExpenseDoc, GroupDoc } from '@gagsplit/domain';
import { commentNotifs, deliver, namesOf } from './notify.js';

export const onCommentCreate = onDocumentCreated('expenses/{eid}/comments/{cid}', async event => {
  const c = event.data?.data() as { by: string; text: string } | undefined;
  if (!c) return;
  const { eid, cid } = event.params;
  const e = (await getFirestore().doc(`expenses/${eid}`).get()).data() as ExpenseDoc | undefined;
  if (!e) return;
  let known: Record<string, string> = {};
  if (e.groupId) {
    const g = (await getFirestore().doc(`groups/${e.groupId}`).get()).data() as GroupDoc | undefined;
    known = Object.fromEntries(Object.entries(g?.members ?? {}).map(([id, m]) => [id, m.name]));
  }
  const name = await namesOf([c.by], known);
  await deliver(commentNotifs(eid, cid, e, c.by, c.text, name)).catch(err => logger.error('aviso falhou', err));
});

export const onFriendRequestCreate = onDocumentCreated('friendRequests/{rid}', async event => {
  const r = event.data?.data() as { from: string; to: string } | undefined;
  if (!r) return;
  const name = await namesOf([r.from]);
  await deliver([{
    to: r.to, id: `fr_${event.params.rid}`, type: 'friend', title: `${name(r.from)} quer adicionar você no GagSplit 💅`,
    body: 'Aceite para dividir contas sem climão.', link: '/amigas', actor: r.from,
  }]).catch(err => logger.error('aviso falhou', err));
});
