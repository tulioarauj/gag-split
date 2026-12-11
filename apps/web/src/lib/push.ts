// Notificações push (Firebase Cloud Messaging): por aparelho, só quando a pessoa liga no Perfil.
// O token fica em users/{uid}/devices/{id}; as Cloud Functions mandam o push junto com o aviso do sino.
import type { User } from 'firebase/auth';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { deleteToken, getMessaging, getToken, isSupported } from 'firebase/messaging';
import { app, db, usingEmulators } from './firebase';

const VAPID = import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined;
const DEVICE_KEY = 'gs.pushDevice';

export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** Dá para ter push neste aparelho? (no iPhone só com o app instalado na tela de início) */
export async function pushAvailability(): Promise<'ok' | 'install' | 'unsupported'> {
  if (!VAPID || usingEmulators || !('Notification' in window) || !('serviceWorker' in navigator)) return isIos() && !standalone() ? 'install' : 'unsupported';
  if (isIos() && !standalone()) return 'install';
  return (await isSupported().catch(() => false)) ? 'ok' : 'unsupported';
}

export const pushDeviceId = () => localStorage.getItem(DEVICE_KEY);

async function registration() {
  return navigator.serviceWorker.register('/push-sw.js', { scope: '/push/' });
}

/** Liga: pede permissão, pega o token e guarda. Devolve a mensagem de erro ou null. */
export async function enablePush(u: User): Promise<string | null> {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'As notificações estão bloqueadas para o GagSplit. Libere nas configurações do navegador e tente de novo.';
  const token = await getToken(getMessaging(app), { vapidKey: VAPID, serviceWorkerRegistration: await registration() });
  const id = pushDeviceId() ?? crypto.randomUUID();
  await setDoc(doc(db, 'users', u.uid, 'devices', id), {
    token, label: deviceLabel(), at: serverTimestamp(),
  });
  localStorage.setItem(DEVICE_KEY, id);
  return null;
}

export async function disablePush(u: User) {
  const id = pushDeviceId();
  try { await deleteToken(getMessaging(app)); } catch { /* já não havia token */ }
  if (id) await deleteDoc(doc(db, 'users', u.uid, 'devices', id));
  localStorage.removeItem(DEVICE_KEY);
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? 'Android' : isIos() ? 'iPhone/iPad' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Aparelho';
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  return `${br} no ${os}`;
}
