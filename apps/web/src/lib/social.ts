// Amizades: busca por e-mail (hash), pedido, aceite, recusa e desfazer. Mesmo padrão do Xilo Lib.
import type { User } from 'firebase/auth';
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where, writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { searchTerm } from '@gagsplit/domain';
import { emailHash, type UserDoc } from './account';

export interface Friend { name: string; photo: string }
export interface FriendRequest { from: string; to: string; fromName: string; fromPhoto: string }
export interface Profile { name: string; photo: string }

export const friendsCol = (uid: string) => collection(db, 'users', uid, 'friends');

/** Procura alguém pelo e-mail exato (compara o hash: o e-mail nunca fica visível). */
export async function findByEmail(email: string): Promise<{ uid: string; name: string; photo: string } | null> {
  const h = await emailHash(email);
  const s = await getDocs(query(collection(db, 'profiles'), where('emailHash', '==', h), limit(1)));
  const d = s.docs[0];
  return d ? { uid: d.id, name: d.data().name, photo: d.data().photo ?? '' } : null;
}

export interface PersonHit { uid: string; name: string; photo: string; nick?: string }

/** Busca por nome ou @nick (só quem aceita aparecer na busca), até 10 pessoas. Precisa de 2+ letras. */
export async function searchPeople(q: string): Promise<PersonHit[]> {
  const t = searchTerm(q);
  if (t.length < 2) return [];
  const s = await getDocs(query(collection(db, 'profiles'), where('searchable', '==', true), where('searchKeys', 'array-contains', t), limit(10)));
  return s.docs.map(d => ({ uid: d.id, name: d.data().name, photo: d.data().photo ?? '', nick: d.data().nick }));
}

export async function getProfile(uid: string): Promise<Profile | null> {
  const s = await getDoc(doc(db, 'profiles', uid));
  return s.exists() ? { name: s.data().name, photo: s.data().photo ?? '' } : null;
}

export async function sendRequest(me: User, myData: UserDoc, to: string) {
  if (to === me.uid) throw new Error('self');
  await setDoc(doc(db, 'friendRequests', `${me.uid}_${to}`), {
    from: me.uid, to, fromName: myData.name, fromPhoto: myData.photo, at: serverTimestamp(),
  });
}

/** Aceitar: grava a amizade nos dois lados e apaga o pedido, tudo junto. */
export async function acceptRequest(me: User, myData: UserDoc, req: FriendRequest) {
  const b = writeBatch(db);
  b.set(doc(db, 'users', me.uid, 'friends', req.from), { name: req.fromName, photo: req.fromPhoto, since: serverTimestamp() });
  b.set(doc(db, 'users', req.from, 'friends', me.uid), { name: myData.name, photo: myData.photo, since: serverTimestamp() });
  b.delete(doc(db, 'friendRequests', `${req.from}_${me.uid}`));
  await b.commit();
}

export const declineRequest = (req: FriendRequest) => deleteDoc(doc(db, 'friendRequests', `${req.from}_${req.to}`));

/** Desfazer a amizade: some das duas listas. Despesas e saldos continuam (o histórico é preservado). */
export async function removeFriend(me: string, other: string) {
  const b = writeBatch(db);
  b.delete(doc(db, 'users', me, 'friends', other));
  b.delete(doc(db, 'users', other, 'friends', me));
  await b.commit();
}

/** Link de convite de amizade: abre o perfil de quem convidou para mandar o pedido. */
export const friendInviteLink = (uid: string) => `${location.origin}/amiga/${uid}`;

/** Compartilhar pelo menu do sistema (WhatsApp etc.); sem suporte, copia. Devolve 'shared' | 'copied' | 'cancel'. */
export async function shareLink(title: string, text: string, url: string): Promise<'shared' | 'copied' | 'cancel'> {
  if (navigator.share) {
    try { await navigator.share({ title, text, url }); return 'shared'; }
    catch (e) { if ((e as Error).name === 'AbortError') return 'cancel'; }
  }
  await navigator.clipboard.writeText(`${text} ${url}`);
  return 'copied';
}
