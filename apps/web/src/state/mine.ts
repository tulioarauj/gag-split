// Todas as despesas e pagamentos em que a pessoa aparece (busca, relatórios, amiga). Uma assinatura só por sessão.
import { collection, orderBy, query, where } from 'firebase/firestore';
import type { ExpenseDoc } from '@gagsplit/domain';
import { db } from '../lib/firebase';
import type { Expense } from '../lib/expenses';
import { useLiveQuery } from './live';

export function useMyExpenses(uid: string): { loading: boolean; items: Expense[] } {
  const q = useLiveQuery<ExpenseDoc>(
    uid ? query(collection(db, 'expenses'), where('involved', 'array-contains', uid), orderBy('date', 'desc'), orderBy('createdAt', 'desc')) : null,
    'mine:' + uid,
  );
  return { loading: q.loading, items: q.data as Expense[] };
}
