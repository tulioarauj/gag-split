// Foto de perfil enviada pela pessoa: recorta quadrada, reduz para 512 px em JPEG (tira os dados de localização
// da câmera), guarda em avatars/{uid}/ e apaga a anterior. Precisa de internet.
import type { User } from 'firebase/auth';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { avatarPath } from '@gagsplit/domain';
import { savePhoto, type UserDoc } from './account';
import { newFileId, storage } from './storage';

const SIDE = 512;

async function squareJpeg(f: File): Promise<Blob> {
  const bmp = await createImageBitmap(f);
  const s = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = c.height = Math.min(SIDE, s);
  c.getContext('2d')!.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('toBlob'))), 'image/jpeg', 0.85));
}

/** Apaga o arquivo da foto anterior, se era uma enviada pela pessoa (a do Google não fica no Storage). */
async function dropOld(uid: string, photo: string) {
  const path = avatarPath(photo, uid);
  if (path) await deleteObject(ref(storage, path)).catch(e => console.warn('foto antiga', e));
}

/** Envia a foto nova. Devolve a mensagem de erro ou null. */
export async function uploadAvatar(u: User, data: UserDoc, f: File): Promise<string | null> {
  if (!f.type.startsWith('image/')) return 'Escolha uma imagem.';
  if (!navigator.onLine) return 'Para trocar a foto, precisa de internet.';
  let blob: Blob;
  try { blob = await squareJpeg(f); } catch { return 'Não deu para abrir essa imagem. Tente uma foto em JPG ou PNG.'; }
  const r = ref(storage, `avatars/${u.uid}/${newFileId()}.jpg`);
  await uploadBytes(r, blob, { contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000' });
  await savePhoto(u, data, await getDownloadURL(r));
  await dropOld(u.uid, data.photo);
  return null;
}

/** Fica sem foto (aparecem as iniciais). */
export async function removeAvatar(u: User, data: UserDoc): Promise<void> {
  await savePhoto(u, data, '');
  await dropOld(u.uid, data.photo);
}
