// Nome e foto são copiados para os squads (members) e para as listas de amizade de outras pessoas,
// que a própria pessoa não pode escrever. Quando o perfil público muda, o servidor atualiza as cópias.
import { randomBytes, randomUUID } from 'node:crypto';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { onCall } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { FieldPath, FieldValue, getFirestore, type WriteBatch } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { cleanName, cleanPhoto, googlePhotoLarge, isGooglePhoto, type GroupDoc } from '@gagsplit/domain';
import { uidOf } from './groups.js';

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

// ---------- Cópia da foto do Google ----------
// Quem entra pelo Google chega com a foto de lá (um endereço que expira e muda quando a pessoa troca a foto no Google).
// O app chama esta função enquanto a foto ainda é do Google; ela guarda uma cópia no Storage e passa a usar a cópia.
// Daí em diante a foto só muda pelo perfil (docs/adr/0010-foto-de-perfil.md).

const PHOTO_BYTES = 2 * 1024 * 1024;
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Mesmo formato do getDownloadURL do app: link com token (quem tem o link vê, como era com a foto do Google). */
export function downloadUrl(bucket: string, path: string, token: string, emulatorHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST): string {
  const base = emulatorHost ? `http://${emulatorHost}` : 'https://firebasestorage.googleapis.com';
  return `${base}/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

/** Nome de arquivo como o do app: 20 letras e números. */
export function fileId(): string {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(randomBytes(20), x => abc[x % abc.length]).join('');
}

/** Baixa a foto do Google (só de googleusercontent.com, com limite de tempo e de tamanho). */
async function fetchGooglePhoto(url: string): Promise<{ bytes: Buffer; type: string } | null> {
  if (!isGooglePhoto(url)) return null;
  const res = await fetch(googlePhotoLarge(url), { signal: AbortSignal.timeout(10_000) });
  if (!res.ok || !res.url.startsWith('https://')) return null;
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!EXT[type]) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  return bytes.length > 0 && bytes.length <= PHOTO_BYTES ? { bytes, type } : null;
}

export const adoptGooglePhoto = onCall(async req => {
  const uid = uidOf(req);
  const db = getFirestore();
  const uref = db.doc(`users/${uid}`), pref = db.doc(`profiles/${uid}`);
  const google = (await uref.get()).get('photo');
  if (!isGooglePhoto(google)) return { photo: cleanPhoto(google) };

  let got: Awaited<ReturnType<typeof fetchGooglePhoto>> = null;
  try { got = await fetchGooglePhoto(google); } catch (e) { logger.warn('foto do Google não baixou', { uid, err: String(e) }); }
  if (!got) {
    // Foto do Google que não abre mais: fica sem foto (iniciais), em vez de tentar de novo a cada acesso
    await db.runTransaction(async t => {
      const [u, p] = await Promise.all([t.get(uref), t.get(pref)]);
      if (u.get('photo') !== google) return;
      t.update(uref, { photo: '', updatedAt: FieldValue.serverTimestamp() });
      if (p.exists) t.update(pref, { photo: '', updatedAt: FieldValue.serverTimestamp() });
    });
    return { photo: '' };
  }

  const bucket = getStorage().bucket();
  const path = `avatars/${uid}/${fileId()}.${EXT[got.type]}`;
  const token = randomUUID();
  await bucket.file(path).save(got.bytes, {
    resumable: false,
    metadata: { contentType: got.type, cacheControl: 'public, max-age=31536000', metadata: { by: uid, firebaseStorageDownloadTokens: token } },
  });
  const photo = downloadUrl(bucket.name, path, token);
  // Só troca se a foto não mudou nesse meio-tempo (ex.: a pessoa enviou outra pelo perfil)
  const done = await db.runTransaction(async t => {
    const [u, p] = await Promise.all([t.get(uref), t.get(pref)]);
    if (u.get('photo') !== google) return false;
    t.update(uref, { photo, updatedAt: FieldValue.serverTimestamp() });
    if (p.exists) t.update(pref, { photo, updatedAt: FieldValue.serverTimestamp() });
    return true;
  });
  if (!done) { await bucket.file(path).delete({ ignoreNotFound: true }); return { photo: '' }; }
  // A foto em uso era a do Google: arquivos antigos na pasta são sobras (ex.: uma versão antiga do app, aberta em
  // outro aparelho, voltou a gravar a foto do Google por cima de uma cópia anterior)
  const [old] = await bucket.getFiles({ prefix: `avatars/${uid}/` });
  await Promise.all(old.filter(f => f.name !== path).map(f => f.delete({ ignoreNotFound: true })));
  logger.info('foto do Google copiada', { uid, sobras: old.length - 1 });
  return { photo };
});
