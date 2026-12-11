// Repetições (contas fixas e parcelas): criar, mudar e parar pelas Cloud Functions; o app só lê.
import { collection, orderBy, query, where } from 'firebase/firestore';
import type { AmountMode, ExpenseTemplate, Freq } from '@gagsplit/domain';
import { db } from './firebase';
import { call } from './groups';

export interface Recurrence {
  id: string;
  groupId: string | null;
  createdBy: string;
  template: ExpenseTemplate;
  freq: Freq;
  count: number | null;
  amountMode: AmountMode;
  involved: string[];
  next: number;
  nextDate: string;
  active: boolean;
}

export const createRecurrence = call<{ template: ExpenseTemplate; freq: Freq; count: number | null; amountMode: AmountMode }, { id: string; posted: number }>('createRecurrence');
export const cancelRecurrence = call<{ id: string }, { ok: true }>('cancelRecurrence');
export const updateRecurrence = call<{ id: string; description?: string; amount?: number }, { ok: true }>('updateRecurrence');

export const squadRecurrences = (gid: string) =>
  query(collection(db, 'recurrences'), where('groupId', '==', gid), where('active', '==', true), orderBy('nextDate'));
export const myRecurrences = (uid: string) =>
  query(collection(db, 'recurrences'), where('involved', 'array-contains', uid), where('active', '==', true), orderBy('nextDate'));
