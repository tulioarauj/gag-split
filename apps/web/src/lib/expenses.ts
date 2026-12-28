// Despesas: gravar, editar, excluir e restaurar. Tudo grava com status "pending" (funciona offline);
// a Cloud Function confere e marca "posted" ou "rejected".
import type { User } from 'firebase/auth';
import { collection, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { buildExpense, buildPayment, formatMoney, type DayKey, type ExpenseDoc, type ExpenseInput, type OutboxEntry, type OutboxOp } from '@gagsplit/domain';
import { db } from './firebase';
import { call } from './groups';
import { recordOutbox } from './outbox';

export type Expense = ExpenseDoc & { id: string; local: boolean };
export type ExpenseDraft = Omit<ExpenseInput, 'shares' | 'involved'>;

/** Valida e grava. Devolve o id ou a mensagem de erro. Não espera o servidor (offline fica na fila). */
export function saveExpense(u: User, draft: ExpenseDraft, existing?: Expense): { ok: true; id: string } | { ok: false; error: string } {
  return write(u, buildExpense(draft), existing, existing ? 'edit' : 'create');
}

/** Registra um pagamento (acerto): `from` pagou `amount` para `to`. Também funciona offline. */
export function savePayment(u: User, p: { groupId: string | null; from: string; to: string; amount: number; currency: string; date: DayKey; notes?: string }) {
  return write(u, buildPayment(p), undefined, 'payment');
}

function write(u: User, b: ReturnType<typeof buildExpense>, existing: Expense | undefined, op: OutboxOp): { ok: true; id: string } | { ok: false; error: string } {
  if (!b.ok) return b;
  const note = (eid: string, rev: number) => recordOutbox({
    eid, rev, op, by: u.uid, at: Date.now(), input: b.value,
    label: b.value.kind === 'payment' ? `Pagamento de ${formatMoney(b.value.amount, b.value.currency)}` : b.value.description,
  });
  if (existing) {
    const ref = doc(db, 'expenses', existing.id);
    note(existing.id, existing.rev + 1);
    updateDoc(ref, { ...b.value, rev: existing.rev + 1, status: 'pending', updatedBy: u.uid, updatedAt: serverTimestamp() })
      .catch(e => reportWriteError(e));
    return { ok: true, id: existing.id };
  }
  // O id nasce no aparelho: é a chave que evita despesa duplicada se o envio for repetido
  const ref = doc(collection(db, 'expenses'));
  note(ref.id, 1);
  setDoc(ref, {
    ...b.value, createdBy: u.uid, createdAt: serverTimestamp(), updatedBy: u.uid, updatedAt: serverTimestamp(),
    rev: 1, status: 'pending',
  }).catch(e => reportWriteError(e));
  return { ok: true, id: ref.id };
}

/** Excluir (ou restaurar; num pagamento, estornar) é uma nova revisão com deleted = true/false: o saldo é recalculado e dá para desfazer. */
export function setDeleted(u: User, e: Expense, deleted: boolean) {
  const input: ExpenseInput = {
    groupId: e.groupId, description: e.description, amount: e.amount, currency: e.currency, date: e.date,
    payers: e.payers, split: e.split, shares: e.shares, involved: e.involved, notes: e.notes, deleted,
    ...(e.kind ? { kind: e.kind } : {}),
    ...(e.category ? { category: e.category } : {}),
  };
  recordOutbox({ eid: e.id, rev: e.rev + 1, op: deleted ? 'delete' : 'restore', by: u.uid, at: Date.now(), input, label: e.kind === 'payment' ? 'Pagamento' : e.description });
  return updateDoc(doc(db, 'expenses', e.id), { ...input, rev: e.rev + 1, status: 'pending', updatedBy: u.uid, updatedAt: serverTimestamp() })
    .catch(err => reportWriteError(err));
}

/**
 * Reenvia o que estava na fila: por cima da revisão atual do servidor (conflito ou barrada),
 * ou recria a despesa com o mesmo id se ela não chegou a existir.
 */
export async function reapplyOutbox(u: User, e: OutboxEntry, serverRev: number) {
  const ref = doc(db, 'expenses', e.eid);
  const rev = serverRev + 1;
  recordOutbox({ ...e, rev, at: Date.now() });
  if (serverRev === 0) {
    await setDoc(ref, { ...e.input, createdBy: u.uid, createdAt: serverTimestamp(), updatedBy: u.uid, updatedAt: serverTimestamp(), rev: 1, status: 'pending' });
  } else {
    await updateDoc(ref, { ...e.input, rev, status: 'pending', updatedBy: u.uid, updatedAt: serverTimestamp() });
  }
}

/** Aceitar ou recusar uma conta lançada por quem não é amizade. `rev`: a versão que a pessoa está vendo. */
export const respondExpense = call<{ eid: string; rev: number; accept: boolean }, { ok: true }>('respondExpense');

// Gravação recusada pelas regras (ex.: alguém editou a mesma despesa antes): avisa a tela
type Listener = (msg: string) => void;
const listeners = new Set<Listener>();
export const onWriteError = (l: Listener) => { listeners.add(l); return () => { listeners.delete(l); }; };
function reportWriteError(e: unknown) {
  console.error(e);
  const code = (e as { code?: string }).code;
  const msg = code === 'permission-denied'
    ? 'Não deu para salvar: alguém alterou essa conta antes ou você não tem permissão. Veja em Sincronização.'
    : 'Não foi possível salvar. Verifique a conexão.';
  listeners.forEach(l => l(msg));
}
