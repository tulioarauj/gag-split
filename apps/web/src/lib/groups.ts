// Squads: criar e editar pelo Firestore; entrar, sair, convidar e membros sem conta pelas Cloud Functions.
import type { User } from 'firebase/auth';
import { collection, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { cleanGroupName, type GroupDoc, type GroupType, type PixKeyType } from '@gagsplit/domain';
import { db, functions } from './firebase';
import type { UserDoc } from './account';

export interface GroupForm { name: string; description: string; type: GroupType; currency: string }

export async function createGroup(u: User, me: UserDoc, f: GroupForm): Promise<string> {
  const ref = doc(collection(db, 'groups'));
  const data: GroupDoc & Record<string, unknown> = {
    name: cleanGroupName(f.name), description: f.description.trim().slice(0, 300), type: f.type, currency: f.currency,
    createdBy: u.uid, memberIds: [u.uid], pastIds: [],
    members: { [u.uid]: { name: me.name, photo: me.photo, kind: 'user', role: 'admin', active: true } },
    status: 'active', simplify: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  };
  // Sem await: offline o squad já aparece e sobe quando a conexão voltar
  setDoc(ref, data).catch(e => console.error(e));
  return ref.id;
}

export function updateGroup(gid: string, patch: Partial<Pick<GroupDoc, 'name' | 'description' | 'type' | 'currency' | 'simplify' | 'status'>>) {
  const p: Record<string, unknown> = { ...patch, updatedAt: serverTimestamp() };
  if (typeof patch.name === 'string') p.name = cleanGroupName(patch.name);
  return updateDoc(doc(db, 'groups', gid), p);
}

export const call = <I, O>(name: string) => {
  const f = httpsCallable<I, O>(functions, name);
  return async (data: I): Promise<O> => (await f(data)).data;
};

export const addMember = call<{ groupId: string; uid: string }, { ok: true }>('addMember');
export const addGhost = call<{ groupId: string; name: string }, { id: string }>('addGhost');
export const leaveGroup = call<{ groupId: string }, { ok: true }>('leaveGroup');
export const removeMember = call<{ groupId: string; id: string }, { ok: true }>('removeMember');
export const createInvite = call<{ groupId: string }, { token: string }>('createInvite');
export const getInvite = call<{ token: string }, {
  groupId: string; name: string; type: GroupType; members: number; invitedBy: string; already: boolean; ghosts: { id: string; name: string }[];
}>('getInvite');
export const joinGroup = call<{ token: string; ghostId?: string }, { groupId: string }>('joinGroup');
export const createClaimInvite = call<{ groupId: string; ghostId: string }, { token: string }>('createClaimInvite');
export const getClaim = call<{ token: string }, {
  groupId: string; name: string; ghostName: string; invitedBy: string; state: 'open' | 'mine' | 'taken' | 'member';
}>('getClaim');
export const claimGhost = call<{ token: string }, { groupId: string }>('claimGhost');
export const deleteGroup = call<{ groupId: string }, { ok: true }>('deleteGroup');
/** Chave Pix de quem vai receber (o servidor só entrega a quem tem conta com a pessoa). */
export const getPix = call<{ uid: string }, { name: string; pix: { type: PixKeyType; key: string } | null }>('getPix');

export const groupInviteLink = (token: string) => `${location.origin}/convite/${token}`;
export const claimLink = (token: string) => `${location.origin}/assumir/${token}`;

/** Mensagem de erro das Functions (já vem em português do servidor). */
export function callError(e: unknown): string {
  const x = e as { code?: string; message?: string };
  if (x.code === 'functions/unavailable' || !navigator.onLine) return 'Sem conexão. Essa ação precisa de internet.';
  // A mensagem é a do servidor (em português); o SDK às vezes acrescenta o status HTTP no fim, ex.: " [400]"
  if (x.code?.startsWith('functions/') && x.message && x.code !== 'functions/internal') return x.message.replace(/\s*\[\d{3}\]\s*$/, '');
  return 'Não foi possível concluir. Tente de novo.';
}
