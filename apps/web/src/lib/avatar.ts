// Foto de perfil enviada pela pessoa: chega já ajustada no círculo (lib/cropper.ts: JPEG quadrado de até 512 px,
// sem os dados de localização da câmera), vai para avatars/{uid}/ e a anterior é apagada. Precisa de internet.
import type { User } from 'firebase/auth';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { avatarPath } from '@gagsplit/domain';
import { savePhoto, type UserDoc } from './account';
import { newFileId, storage } from './storage';

/** Apaga o arquivo da foto anterior, se era uma enviada pela pessoa (a do Google não fica no Storage). */
async function dropOld(uid: string, photo: string) {
  const path = avatarPath(photo, uid);
  if (path) await deleteObject(ref(storage, path)).catch(e => console.warn('foto antiga', e));
}

/** Envia a foto já ajustada (JPEG quadrado). */
export async function uploadAvatar(u: User, data: UserDoc, jpeg: Blob): Promise<void> {
  const r = ref(storage, `avatars/${u.uid}/${newFileId()}.jpg`);
  await uploadBytes(r, jpeg, { contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000' });
  await savePhoto(u, data, await getDownloadURL(r));
  await dropOld(u.uid, data.photo);
}

/** Fica sem foto (aparecem as iniciais). */
export async function removeAvatar(u: User, data: UserDoc): Promise<void> {
  await savePhoto(u, data, '');
  await dropOld(u.uid, data.photo);
}
