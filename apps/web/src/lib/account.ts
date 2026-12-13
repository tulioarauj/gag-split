// Conta: entrar, cadastrar, confirmar e-mail, perfil, preferências, Pix, senha, exportar e excluir.
// Telas chamam estas funções; nenhuma regra de negócio fica nos componentes.
import {
  createUserWithEmailAndPassword, deleteUser, EmailAuthProvider, getRedirectResult, GoogleAuthProvider,
  reauthenticateWithCredential, reauthenticateWithPopup, sendEmailVerification, sendPasswordResetEmail,
  signInWithEmailAndPassword, signInWithPopup, signInWithRedirect, signOut, updatePassword, updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection, collectionGroup, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where, writeBatch, type Timestamp, type WriteBatch,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  cleanName, cleanNick, cleanPhoto, cleanPrefs, isGooglePhoto, NICK_MAX, normalizePixKey, searchKeys, suggestNick, type PixKeyType, type Preferences,
} from '@gagsplit/domain';
import { auth, db, functions, setSharedDevice, wipeLocalData } from './firebase';
import { isCancel } from './authCopy';
import { clearOutbox } from './outbox';
import { peekPending } from './pendingLink';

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
  await sendEmailVerification(c.user, verifyLink());
  return c.user;
}
export const resendVerification = () => auth.currentUser && sendEmailVerification(auth.currentUser, verifyLink());
/** Botão "Continuar" do e-mail de confirmação: volta ao convite que estava aberto (ou ao início). */
const verifyLink = () => ({ url: location.origin + (peekPending() ?? '/') });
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
  // Este aparelho para de receber o push desta conta (importante em aparelho compartilhado)
  if (auth.currentUser && localStorage.getItem('gs.pushDevice')) {
    await import('./push').then(m => m.disablePush(auth.currentUser!)).catch(e => console.warn(e));
  }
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
  const photo = cleanPhoto(u.photoURL);
  const b = writeBatch(db);
  b.set(ref, {
    name, email: u.email ?? '', photo, prefs: cleanPrefs(null), pix: null,
    termsAt: serverTimestamp(), createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  const nick = await freeNick(suggestNick(name));
  b.set(doc(db, 'handles', nick), { uid: u.uid });
  await putProfile(b, u.uid, { name, photo, email: u.email ?? '', nick, searchable: true });
  await b.commit();
}

// ---------- Perfil público: nome, foto, @nick e busca ----------
export interface PublicProfile { name: string; photo: string; nick?: string; searchable?: boolean }

export async function readProfile(uid: string): Promise<PublicProfile | null> {
  const s = await getDoc(doc(db, 'profiles', uid));
  return s.exists() ? (s.data() as PublicProfile) : null;
}

/** Grava o perfil público inteiro (as chaves de busca são sempre recalculadas do nome e do nick). */
async function putProfile(b: WriteBatch, uid: string, p: { name: string; photo: string; email: string; nick: string; searchable?: boolean }) {
  b.set(doc(db, 'profiles', uid), {
    name: p.name, photo: p.photo, emailHash: await emailHash(p.email),
    ...(p.nick ? { nick: p.nick } : {}),
    searchKeys: searchKeys(p.name, p.nick), searchable: p.searchable ?? true,
    updatedAt: serverTimestamp(),
  });
}

/** Primeiro nick livre a partir de uma base (base, base + 3 dígitos...). */
async function freeNick(base: string): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const cand = i === 0 ? base : `${base.slice(0, NICK_MAX - 3)}${Math.floor(100 + Math.random() * 900)}`;
    if (!(await getDoc(doc(db, 'handles', cand))).exists()) return cand;
  }
  throw new Error('Sem nick livre');
}

/** Contas anteriores ao @nick ganham um na primeira vez que abrem o app (dá para trocar no perfil). */
export async function ensureNick(u: User, data: UserDoc): Promise<void> {
  const cur = await readProfile(u.uid);
  if (cur?.nick) return;
  const nick = await freeNick(suggestNick(data.name));
  const b = writeBatch(db);
  b.set(doc(db, 'handles', nick), { uid: u.uid });
  await putProfile(b, u.uid, { name: data.name, photo: data.photo, email: data.email, nick, searchable: cur?.searchable ?? true });
  await b.commit();
}

/**
 * Quem entrou pelo Google chega com a foto de lá. Enquanto a foto for do Google, o servidor guarda uma cópia
 * no Storage e passa a usar a cópia (que não expira); depois disso a foto só muda pelo perfil.
 * O servidor (onProfileUpdate) leva a foto nova para squads e amizades.
 */
export async function adoptProviderPhoto(data: UserDoc): Promise<void> {
  if (!isGooglePhoto(data.photo)) return;
  await httpsCallable(functions, 'adoptGooglePhoto')();
}

/** Foto nova (ou '' para ficar sem): documento privado e perfil público, juntos. */
export async function savePhoto(u: User, current: UserDoc, photo: string): Promise<void> {
  const cur = await readProfile(u.uid);
  const b = writeBatch(db);
  b.update(doc(db, 'users', u.uid), { photo, updatedAt: serverTimestamp() });
  const nick = await nickFor(b, u.uid, cur, current.name);
  await putProfile(b, u.uid, { name: current.name, photo, email: current.email, nick, searchable: cur?.searchable ?? true });
  await b.commit();
}

/** Trocar o @nick. Devolve a mensagem de erro ou null. */
export async function saveNick(u: User, data: UserDoc, raw: string): Promise<string | null> {
  const nick = cleanNick(raw);
  if (!nick) return 'Use de 3 a 20 letras sem acento, números, ponto ou _. Sem começar ou terminar com símbolo.';
  const cur = await readProfile(u.uid);
  if (cur?.nick === nick) return null;
  const taken = await getDoc(doc(db, 'handles', nick));
  if (taken.exists()) return taken.data().uid === u.uid ? null : 'Esse @ já está em uso. Tente outro.';
  const b = writeBatch(db);
  if (cur?.nick) b.delete(doc(db, 'handles', cur.nick));
  b.set(doc(db, 'handles', nick), { uid: u.uid });
  await putProfile(b, u.uid, { name: data.name, photo: data.photo, email: data.email, nick, searchable: cur?.searchable ?? true });
  try { await b.commit(); } catch { return 'Esse @ acabou de ser escolhido por outra pessoa. Tente outro.'; }
  return null;
}

/** O @nick atual, ou um novo (reservado no mesmo lote) para quem ainda não tem: o perfil nunca fica sem. */
async function nickFor(b: WriteBatch, uid: string, cur: PublicProfile | null, name: string): Promise<string> {
  if (cur?.nick) return cur.nick;
  const nick = await freeNick(suggestNick(name));
  b.set(doc(db, 'handles', nick), { uid });
  return nick;
}

/** Aparecer (ou não) na busca por nome e @nick. A busca pelo e-mail exato continua funcionando. */
export async function setSearchable(u: User, data: UserDoc, on: boolean) {
  const cur = await readProfile(u.uid);
  const b = writeBatch(db);
  const nick = await nickFor(b, u.uid, cur, data.name);
  await putProfile(b, u.uid, { name: data.name, photo: data.photo, email: data.email, nick, searchable: on });
  await b.commit();
}

/** Nome e foto: valem para o documento privado e o perfil público, juntos. */
export async function saveName(u: User, current: UserDoc, nameRaw: string): Promise<string | null> {
  const name = cleanName(nameRaw);
  if (!name) return 'Digite seu nome.';
  const cur = await readProfile(u.uid);
  const b = writeBatch(db);
  b.update(doc(db, 'users', u.uid), { name, updatedAt: serverTimestamp() });
  const nick = await nickFor(b, u.uid, cur, name);
  await putProfile(b, u.uid, { name, photo: current.photo, email: current.email, nick, searchable: cur?.searchable ?? true });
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

/** Converte Timestamps do Firestore em texto ISO, em qualquer profundidade (para o JSON ficar legível). */
function plain(v: unknown): unknown {
  if (v && typeof (v as Timestamp).toDate === 'function') return (v as Timestamp).toDate().toISOString();
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

/**
 * "Baixar meus dados" (LGPD art. 18): tudo o que o app guarda da pessoa, em JSON legível.
 * Lê do servidor (ou do cache, offline) só o que as regras já deixam a pessoa ver.
 */
export async function exportData(u: User, data: UserDoc | null, now = new Date()) {
  const all = async (q: Parameters<typeof getDocs>[0]) => (await getDocs(q)).docs.map(d => ({ id: d.id, ...(plain(d.data()) as object) }));
  // Comprovantes e comentários vêm de todas as despesas (consulta por coleção); o id da despesa sai do caminho
  const mineIn = async (name: 'receipts' | 'comments') => (await getDocs(query(collectionGroup(db, name), where('by', '==', u.uid))))
    .docs.map(d => ({ id: d.id, expenseId: d.ref.parent.parent?.id ?? null, ...(plain(d.data()) as object) }));
  const [friends, sent, received, groups, pastGroups, balances, expenses, recurrences, receipts, comments, notifications, devices, pub] = await Promise.all([
    all(collection(db, 'users', u.uid, 'friends')),
    all(query(collection(db, 'friendRequests'), where('from', '==', u.uid))),
    all(query(collection(db, 'friendRequests'), where('to', '==', u.uid))),
    all(query(collection(db, 'groups'), where('memberIds', 'array-contains', u.uid))),
    all(query(collection(db, 'groups'), where('pastIds', 'array-contains', u.uid))),
    all(query(collection(db, 'pairBalances'), where('ids', 'array-contains', u.uid))),
    all(query(collection(db, 'expenses'), where('involved', 'array-contains', u.uid))),
    all(query(collection(db, 'recurrences'), where('involved', 'array-contains', u.uid))),
    mineIn('receipts'),
    mineIn('comments'),
    all(collection(db, 'users', u.uid, 'notifications')),
    // Do aparelho só o nome e a data: o código do push não tem utilidade fora do app
    getDocs(collection(db, 'users', u.uid, 'devices')).then(s => s.docs.map(d => ({ id: d.id, label: d.data().label, at: plain(d.data().at) }))),
    readProfile(u.uid),
  ]);
  return {
    app: 'GagSplit',
    exportedAt: now.toISOString(),
    note: 'Valores em centavos (menor unidade da moeda). Repetições: o modelo (template) usa o valor digitado (total ou de cada parcela, conforme amountMode). Saldos entre pessoas: valor > 0 significa que a segunda pessoa de "ids" deve à primeira.',
    account: { uid: u.uid, email: u.email ?? '', providers: u.providerData.map(p => p.providerId) },
    profile: data ? {
      name: data.name, nick: pub?.nick ?? null, appearsInNameSearch: pub?.searchable ?? true,
      photo: data.photo, preferences: data.prefs, pix: data.pix,
      termsAcceptedAt: plain(data.termsAt), createdAt: plain(data.createdAt), updatedAt: plain(data.updatedAt),
    } : null,
    friends,
    friendRequests: { sent, received },
    squads: groups,
    pastSquads: pastGroups.filter(g => !groups.some(x => x.id === g.id)),
    balances,
    expenses, // inclui os pagamentos (kind: "payment")
    recurrences,
    receipts, // fichas dos comprovantes que você enviou; os arquivos abrem no app, na despesa indicada
    comments,
    notifications,
    pushDevices: devices,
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
 * Excluir conta. O servidor apaga o que é só da pessoa (perfil, amizades, pedidos, convites) e deixa
 * nos squads e despesas das outras pessoas um "Conta excluída", sem nome nem foto
 * (docs/adr/0004-lgpd-exclusao.md). Depois disso o login é apagado aqui.
 */
export async function deleteAccount(u: User, password?: string) {
  await reauth(u, password);
  await httpsCallable(functions, 'deleteMyData')();
  await deleteUser(u);
  clearOutbox();
  await wipeLocalData();
  sessionStorage.setItem('gs.bye', '1');
  location.assign('/');
}
