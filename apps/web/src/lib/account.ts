// Conta: entrar, cadastrar, confirmar e-mail, perfil, preferências, Pix, senha, exportar e excluir.
// Telas chamam estas funções; nenhuma regra de negócio fica nos componentes.
import {
  createUserWithEmailAndPassword, deleteUser, EmailAuthProvider, getRedirectResult, GoogleAuthProvider,
  reauthenticateWithCredential, reauthenticateWithPopup, sendEmailVerification, sendPasswordResetEmail,
  signInWithEmailAndPassword, signInWithPopup, signInWithRedirect, signOut, updatePassword, updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, writeBatch, type Timestamp } from 'firebase/firestore';
import { cleanName, cleanPrefs, normalizePixKey, type PixKeyType, type Preferences } from '@gagsplit/domain';
import { auth, db, setSharedDevice, wipeLocalData } from './firebase';
import { isCancel } from './authCopy';

export interface UserDoc {
  name: string;
  email: string;
  photo: string;
  prefs: Preferences;
  pix: { type: PixKeyType; key: string } | null;
  termsAt: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

const google = () => {
  const p = new GoogleAuthProvider();
  p.setCustomParameters({ prompt: 'select_account' });
  return p;
};
const isGoogle = (u: User) => u.providerData.some(p => p.providerId === 'google.com');
const hasPassword = (u: User) => u.providerData.some(p => p.providerId === 'password');
export const accountKind = (u: User) => ({ google: isGoogle(u), password: hasPassword(u) });

// Foto só de https (a do Google); o resto vira ''
const safePhoto = (u?: string | null) => (u && /^https:\/\/[^"'<>\s]+$/.test(u) && u.length <= 2000 ? u : '');

export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export const emailHash = (email: string) => sha256Hex(email.trim().toLowerCase());

// ---------- Entrar ----------
/** Google: janela (popup); se o navegador bloquear ou não suportar (alguns PWAs no iOS), redireciona. */
export async function signInGoogle(): Promise<void> {
  try {
    await signInWithPopup(auth, google());
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, google());
      return;
    }
    if (isCancel(code)) return;
    throw e;
  }
}
/** Conclui um login por redirecionamento, se houver (chamado ao abrir o app). */
export const finishRedirect = () => getRedirectResult(auth).catch(e => { console.warn(e); return null; });

export const signInEmail = (email: string, pw: string) => signInWithEmailAndPassword(auth, email.trim(), pw);

export async function signUpEmail(name: string, email: string, pw: string) {
  const c = await createUserWithEmailAndPassword(auth, email.trim(), pw);
  await updateProfile(c.user, { displayName: cleanName(name) });
  await sendEmailVerification(c.user);
  return c.user;
}
export const resendVerification = () => auth.currentUser && sendEmailVerification(auth.currentUser);
export const sendReset = (email: string) => sendPasswordResetEmail(auth, email.trim());

/** Confere se o e-mail foi confirmado (depois de clicar no link) e renova o token para as regras verem. */
export async function checkVerified(): Promise<boolean> {
  const u = auth.currentUser;
  if (!u) return false;
  await u.reload();
  if (!u.emailVerified) return false;
  await u.getIdToken(true);
  return true;
}

/** Sair: apaga o cache local de dados (aparelhos compartilhados) e recarrega limpo. */
export async function logout() {
  await signOut(auth);
  await wipeLocalData();
  location.assign('/');
}

// ---------- Documento da pessoa ----------
/**
 * Garante users/{uid} e profiles/{uid} no primeiro acesso já confirmado.
 * O aceite dos termos é registrado aqui: entrar ou criar conta pressupõe o aceite mostrado na tela.
 */
export async function ensureUserDocs(u: User): Promise<void> {
  const ref = doc(db, 'users', u.uid);
  // Se a leitura falhar (offline num aparelho novo), não cria nada: um documento "novo" por cima
  // do que já existe no servidor seria recusado pelas regras. Tenta de novo no próximo acesso.
  let exists: boolean;
  try { exists = (await getDoc(ref)).exists(); } catch (e) { console.warn(e); return; }
  if (exists) return;
  const name = cleanName(u.displayName) || cleanName(u.email?.split('@')[0]) || 'Diva';
  const photo = safePhoto(u.photoURL);
  const b = writeBatch(db);
  b.set(ref, {
    name, email: u.email ?? '', photo, prefs: cleanPrefs(null), pix: null,
    termsAt: serverTimestamp(), createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  b.set(doc(db, 'profiles', u.uid), { name, photo, emailHash: await emailHash(u.email ?? ''), updatedAt: serverTimestamp() });
  await b.commit();
}

/** Nome e foto: valem para o documento privado e o perfil público, juntos. */
export async function saveName(u: User, current: UserDoc, nameRaw: string): Promise<string | null> {
  const name = cleanName(nameRaw);
  if (!name) return 'Digite seu nome.';
  const b = writeBatch(db);
  b.update(doc(db, 'users', u.uid), { name, updatedAt: serverTimestamp() });
  b.set(doc(db, 'profiles', u.uid), { name, photo: current.photo, emailHash: await emailHash(current.email), updatedAt: serverTimestamp() });
  await b.commit();
  await updateProfile(u, { displayName: name }).catch(() => undefined);
  return null;
}

export async function savePrefs(u: User, prefs: Partial<Preferences>, current: Preferences) {
  const next = cleanPrefs({ ...current, ...prefs });
  setSharedDevice(next.sharedDevice);
  applyMotion(next.reducedMotion);
  // Sem await: offline a gravação fica na fila do Firestore e a tela já reflete pelo onSnapshot
  setDoc(doc(db, 'users', u.uid), { prefs: next, updatedAt: serverTimestamp() }, { merge: true }).catch(e => console.error(e));
  return next;
}

export function applyMotion(reduced: boolean) {
  if (reduced) document.documentElement.dataset.motion = 'reduced';
  else delete document.documentElement.dataset.motion;
}

/** Chave Pix: valida pelo tipo; '' remove. Devolve a mensagem de erro ou null. */
export async function savePix(u: User, type: PixKeyType, raw: string): Promise<string | null> {
  if (!String(raw).trim()) {
    await setDoc(doc(db, 'users', u.uid), { pix: null, updatedAt: serverTimestamp() }, { merge: true });
    return null;
  }
  const key = normalizePixKey(type, raw);
  if (!key) return 'Essa chave não é válida para o tipo escolhido.';
  await setDoc(doc(db, 'users', u.uid), { pix: { type, key }, updatedAt: serverTimestamp() }, { merge: true });
  return null;
}

// ---------- Segurança da conta ----------
/** Confirma a identidade de novo (exigido pelo Firebase para trocar senha e excluir conta). */
export async function reauth(u: User, password?: string) {
  if (password != null && hasPassword(u)) {
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email ?? '', password));
  } else {
    await reauthenticateWithPopup(u, google());
  }
}

export async function changePassword(u: User, current: string, next: string) {
  await reauth(u, current);
  await updatePassword(u, next);
}

/** "Baixar meus dados" (LGPD art. 18): tudo o que o app guarda da pessoa, em JSON legível. */
export function exportData(u: User, data: UserDoc | null, now = new Date()) {
  const ts = (t?: Timestamp | null) => (t && typeof t.toDate === 'function' ? t.toDate().toISOString() : null);
  return {
    app: 'GagSplit',
    exportedAt: now.toISOString(),
    account: { uid: u.uid, email: u.email ?? '', providers: u.providerData.map(p => p.providerId) },
    profile: data ? {
      name: data.name, photo: data.photo, preferences: data.prefs, pix: data.pix,
      termsAcceptedAt: ts(data.termsAt), createdAt: ts(data.createdAt), updatedAt: ts(data.updatedAt),
    } : null,
    // Fases seguintes acrescentam: amizades, squads, despesas, pagamentos, comentários, notificações
  };
}

export function downloadJson(obj: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * Excluir conta. Na Fase 1 a pessoa só tem dados próprios: perfil e documento privado.
 * A partir da Fase 2, despesas e pagamentos compartilhados ficam no histórico das outras pessoas,
 * anonimizados (decisão registrada em docs/adr/0004-lgpd-exclusao.md).
 */
export async function deleteAccount(u: User, password?: string) {
  await reauth(u, password);
  const b = writeBatch(db);
  b.delete(doc(db, 'profiles', u.uid));
  b.delete(doc(db, 'users', u.uid));
  await b.commit();
  await deleteUser(u);
  await wipeLocalData();
  sessionStorage.setItem('gs.bye', '1');
  location.assign('/');
}
