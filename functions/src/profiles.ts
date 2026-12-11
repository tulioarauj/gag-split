// Nome e foto são copiados para os squads (members) e para as listas de amizade de outras pessoas,
// que a própria pessoa não pode escrever. Quando o perfil público muda, o servidor atualiza as cópias.
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { FieldPath, getFirestore, type WriteBatch } from 'firebase-admin/firestore';
import { cleanName, type GroupDoc } from '@gagsplit/domain';

const PHOTO_RE = /^https:\/\/[^"'<>\s]+$/;
export const cleanPhoto = (p: unknown) => (typeof p === 'string' && p.length <= 2000 && PHOTO_RE.test(p) ? p : '');

export const onProfileUpdate = onDocumentUpdated('profiles/{uid}', async event => {
  const uid = event.params.uid;
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after) return;
  const name = cleanName(after.name);
  const photo = cleanPhoto(after.photo);
  if (!name || (name === cleanName(before.name) && photo === cleanPhoto(before.photo))) return;

  const db = getFirestore();
  const [groups, friends] = await Promise.all([
    db.collection('groups').where('memberIds', 'array-contains', uid).get(),
    db.collection(`users/${uid}/friends`).get(),
  ]);
  const writes: ((b: WriteBatch) => void)[] = [];
  for (const g of groups.docs) {
    const m = (g.data() as GroupDoc).members?.[uid];
    if (!m || m.kind !== 'user' || (m.name === name && m.photo === photo)) continue;
    writes.push(b => b.update(g.ref, new FieldPath('members', uid, 'name'), name, new FieldPath('members', uid, 'photo'), photo));
  }
  // A amizade é gravada nos dois lados: atualiza só o lado que ainda existe.
  const theirs = await Promise.all(friends.docs.map(f => db.doc(`users/${f.id}/friends/${uid}`).get()));
  for (const s of theirs) {
    if (s.exists && (s.get('name') !== name || s.get('photo') !== photo)) writes.push(b => b.update(s.ref, { name, photo }));
  }
  for (let i = 0; i < writes.length; i += 400) {
    const b = db.batch();
    writes.slice(i, i + 400).forEach(w => w(b));
    await b.commit();
  }
  if (writes.length) logger.info('perfil propagado', { uid, copies: writes.length });
});
