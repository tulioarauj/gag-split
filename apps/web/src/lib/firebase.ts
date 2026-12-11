// Firebase do GagSplit: Auth + Firestore com cache no aparelho (abre offline e guarda gravações pendentes).
// Em "aparelho compartilhado" o cache fica só na memória; ao sair, o cache em disco é apagado.
import { initializeApp, type FirebaseOptions } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { connectStorageEmulator, getStorage } from 'firebase/storage';
import {
  clearIndexedDbPersistence, connectFirestoreEmulator, initializeFirestore, memoryLocalCache,
  persistentLocalCache, persistentMultipleTabManager, terminate, type Firestore,
} from 'firebase/firestore';

const env = import.meta.env;
const hasConfig = !!env.VITE_FIREBASE_API_KEY && !!env.VITE_FIREBASE_PROJECT_ID;
export const usingEmulators = !hasConfig || env.VITE_USE_EMULATORS === '1';

const config: FirebaseOptions = hasConfig
  ? {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    }
  : { apiKey: 'demo-key', authDomain: 'localhost', projectId: 'demo-gagsplit', appId: 'demo-app' };

export const app = initializeApp(config);
export const auth = getAuth(app);
auth.languageCode = 'pt-BR';

// Preferência guardada no aparelho (não é dado pessoal): decide o tipo de cache antes do login.
const SHARED_KEY = 'gs.sharedDevice';
export const isSharedDevice = () => localStorage.getItem(SHARED_KEY) === '1';
export function setSharedDevice(on: boolean) {
  if (on) localStorage.setItem(SHARED_KEY, '1'); else localStorage.removeItem(SHARED_KEY);
}

function makeDb(): Firestore {
  try {
    return initializeFirestore(app, {
      localCache: isSharedDevice()
        ? memoryLocalCache()
        : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch (e) {
    // Navegador sem IndexedDB (ex.: aba anônima antiga): segue só com memória
    console.warn('Cache persistente indisponível', e);
    return initializeFirestore(app, { localCache: memoryLocalCache() });
  }
}
export const db = makeDb();
// Functions na mesma região do Firestore (São Paulo)
export const functions = getFunctions(app, 'southamerica-east1');
export const storage = getStorage(app);

if (usingEmulators) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
}

/** Apaga os dados guardados no aparelho (chamado ao sair). Precisa encerrar o Firestore antes. */
export async function wipeLocalData() {
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch (e) {
    console.warn('Não foi possível limpar o cache local', e);
  }
}
