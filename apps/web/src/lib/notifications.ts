// Notificações dentro do app: o servidor cria; aqui só lemos, marcamos como lidas e apagamos.
import { collection, doc, limit, orderBy, query, updateDoc, where, writeBatch } from 'firebase/firestore';
import { db } from './firebase';

export interface Notification {
  type: 'expense' | 'payment' | 'comment' | 'friend' | 'squad';
  title: string; body: string; link: string; actor: string; read: boolean;
  at?: { toDate: () => Date } | null;
}

export const recentQuery = (uid: string) => query(collection(db, 'users', uid, 'notifications'), orderBy('at', 'desc'), limit(60));
export const unreadQuery = (uid: string) => query(collection(db, 'users', uid, 'notifications'), where('read', '==', false), limit(99));

export const markRead = (uid: string, id: string) => updateDoc(doc(db, 'users', uid, 'notifications', id), { read: true }).catch(e => console.error(e));

export async function markAllRead(uid: string, ids: string[]) {
  for (let i = 0; i < ids.length; i += 400) {
    const b = writeBatch(db);
    for (const id of ids.slice(i, i + 400)) b.update(doc(db, 'users', uid, 'notifications', id), { read: true });
    await b.commit();
  }
}
