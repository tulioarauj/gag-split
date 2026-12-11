// Comprovantes: foto (comprimida no aparelho) ou PDF, guardados no Storage com uma ficha em expenses/{id}/receipts.
// Baixa sempre com o login (getBlob), sem link público. Precisa de internet.
import type { User } from 'firebase/auth';
import { collection, deleteDoc, doc, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore';
import { connectStorageEmulator, deleteObject, getBlob, getStorage, ref, uploadBytes } from 'firebase/storage';
import { app, db, usingEmulators } from './firebase';

// O Storage só é carregado por quem abre uma despesa (este módulo vem junto com a tela da despesa)
const storage = getStorage(app);
if (usingEmulators) connectStorageEmulator(storage, '127.0.0.1', 9199);

export interface Receipt { id: string; by: string; file: string; name: string; type: string; size: number }

export const RECEIPTS_MAX = 5;
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_SIDE = 1600;

export const receiptsQuery = (eid: string) => query(collection(db, 'expenses', eid, 'receipts'), orderBy('at'));
const path = (eid: string, file: string) => `receipts/${eid}/${file}`;

function newId(): string {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const r = crypto.getRandomValues(new Uint8Array(20));
  return Array.from(r, x => abc[x % abc.length]).join('');
}

/** Foto: reduz para no máximo 1600 px e JPEG (também tira dados de localização da câmera). */
async function shrink(f: File): Promise<Blob> {
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('toBlob'))), 'image/jpeg', 0.82));
}

/** Envia e registra. Devolve a mensagem de erro ou null. */
export async function addReceipt(u: User, eid: string, f: File): Promise<string | null> {
  const isPdf = f.type === 'application/pdf';
  if (!isPdf && !f.type.startsWith('image/')) return 'Envie uma foto ou um PDF.';
  if (!navigator.onLine) return 'Para enviar comprovante, precisa de internet.';
  let blob: Blob = f;
  if (!isPdf) {
    try { blob = await shrink(f); } catch { return 'Não deu para abrir essa imagem. Tente uma foto em JPG ou PNG.'; }
  }
  if (blob.size > MAX_BYTES) return 'Arquivo grande demais (máximo 10 MB).';
  const id = newId(), file = `${id}.${isPdf ? 'pdf' : 'jpg'}`, type = isPdf ? 'application/pdf' : 'image/jpeg';
  await uploadBytes(ref(storage, path(eid, file)), blob, { contentType: type, customMetadata: { by: u.uid } });
  await setDoc(doc(db, 'expenses', eid, 'receipts', id), {
    by: u.uid, file, name: (f.name || 'comprovante').slice(0, 100), type, size: blob.size, at: serverTimestamp(),
  });
  return null;
}

export const openReceipt = (eid: string, r: Receipt) => getBlob(ref(storage, path(eid, r.file)));

export async function removeReceipt(eid: string, r: Receipt) {
  await deleteDoc(doc(db, 'expenses', eid, 'receipts', r.id));
  await deleteObject(ref(storage, path(eid, r.file))).catch(e => { if (e?.code !== 'storage/object-not-found') throw e; });
}
