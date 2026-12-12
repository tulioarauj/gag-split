// Storage (comprovantes e fotos de perfil). Fica fora do pacote inicial: só as telas que enviam arquivos importam.
import { connectStorageEmulator, getStorage } from 'firebase/storage';
import { app, usingEmulators } from './firebase';

export const storage = getStorage(app);
if (usingEmulators) connectStorageEmulator(storage, '127.0.0.1', 9199);

/** Nome de arquivo aceito pelas regras: 20 letras e números. */
export function newFileId(): string {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const r = crypto.getRandomValues(new Uint8Array(20));
  return Array.from(r, x => abc[x % abc.length]).join('');
}
