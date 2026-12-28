// Despesa: formato gravado no Firestore e validação completa (a mesma no app e no servidor).
import { isCurrency, isMinor } from './money';
import { isDayKey, type DayKey } from './dates';
import { computeShares, MAX_PARTICIPANTS, splitIds, type Share, type SplitSpec } from './split';
import { expenseEffect, type Effect } from './ledger';
import { isCategory, type CategoryId } from './category';
import type { Consents } from './consent';

export const DESC_MAX = 120;
export const NOTES_MAX = 1000;
export const MAX_PAYERS = 10;
export const AMOUNT_MAX = 100_000_000_000; // 1 bilhão na unidade principal

/** awaiting: conferida, mas alguém sem amizade ainda precisa aceitar (não conta nos saldos). */
export type ExpenseStatus = 'pending' | 'awaiting' | 'posted' | 'rejected';
/** expense: conta dividida; payment: acerto (quem está em payers pagou a quem está no split). */
export type ExpenseKind = 'expense' | 'payment';
export const kindOf = (d: { kind?: ExpenseKind }): ExpenseKind => d.kind ?? 'expense';

/** Campos que o app grava (o servidor acrescenta postedRev, rejectReason e processedAt). */
export interface ExpenseInput {
  groupId: string | null;
  description: string;
  amount: number;
  currency: string;
  date: DayKey;
  payers: Share[];
  split: SplitSpec;
  shares: Share[];
  involved: string[];
  notes: string;
  deleted: boolean;
  /** Ausente nos registros antigos = 'expense' */
  kind?: ExpenseKind;
  /** Só em despesas; ausente = sem categoria (aparece como "Outros" nos relatórios) */
  category?: CategoryId;
}

export interface ExpenseDoc extends ExpenseInput {
  createdBy: string;
  updatedBy: string;
  rev: number;
  status: ExpenseStatus;
  postedRev?: number;
  rejectReason?: string;
  /** Aceite de quem não tem amizade com quem criou (gravado só pelo servidor) */
  consents?: Consents;
  /** Parcela de uma repetição (gravado só pelo servidor) */
  recurrence?: { id: string; n: number; of: number | null };
  // createdAt, updatedAt, processedAt: Timestamps do Firestore (fora do domínio)
}

/** Quem aparece na despesa: pagadores e participantes, sem repetição, na ordem. */
export function involvedOf(payers: Share[], split: SplitSpec): string[] {
  return [...new Set([...payers.map(p => p.id), ...splitIds(split)])];
}

export type Validation =
  | { ok: true; shares: Share[]; effect: Effect }
  | { ok: false; error: string };

const bad = (error: string): Validation => ({ ok: false, error });

/**
 * Confere a despesa inteira. `allowed` (opcional) é o conjunto de ids que podem participar
 * (membros do squad, ou a pessoa e as amigas dela). Despesas excluídas também são validadas:
 * a restauração precisa voltar a um estado válido.
 */
export function validateExpense(d: ExpenseInput, allowed?: Set<string>): Validation {
  if (typeof d.description !== 'string' || !d.description.trim()) return bad('Dê um nome para a despesa.');
  if (d.description.length > DESC_MAX) return bad(`A descrição pode ter até ${DESC_MAX} caracteres.`);
  if (!isMinor(d.amount) || d.amount <= 0) return bad('O valor precisa ser maior que zero.');
  if (d.amount > AMOUNT_MAX) return bad('Valor alto demais.');
  if (!isCurrency(d.currency)) return bad('Moeda inválida.');
  if (!isDayKey(d.date)) return bad('Data inválida.');
  if (typeof d.notes !== 'string' || d.notes.length > NOTES_MAX) return bad(`As observações podem ter até ${NOTES_MAX} caracteres.`);

  if (!Array.isArray(d.payers) || !d.payers.length) return bad('Diga quem pagou.');
  if (d.payers.length > MAX_PAYERS) return bad(`No máximo ${MAX_PAYERS} pagadores.`);
  if (new Set(d.payers.map(p => p.id)).size !== d.payers.length) return bad('Pagador repetido.');
  if (d.payers.some(p => !p.id || !isMinor(p.amount) || p.amount <= 0)) return bad('Cada pagador precisa de um valor maior que zero.');
  if (d.payers.reduce((a, p) => a + p.amount, 0) !== d.amount) return bad('O que cada um pagou precisa somar o total da despesa.');

  if (d.kind !== undefined && d.kind !== 'expense' && d.kind !== 'payment') return bad('Tipo de registro inválido.');
  if (d.category !== undefined && (d.kind === 'payment' || !isCategory(d.category))) return bad('Categoria inválida.');
  if (d.kind === 'payment') {
    const to = d.split?.entries?.[0]?.id;
    if (d.payers.length !== 1 || d.split?.mode !== 'exact' || d.split.entries?.length !== 1) return bad('Um pagamento vai de uma pessoa para outra.');
    if (!to || to === d.payers[0].id) return bad('Escolha quem recebeu o pagamento.');
  }

  const r = computeShares(d.amount, d.split);
  if (!r.ok) return r;

  // As partes gravadas pelo app precisam ser exatamente as calculadas (o servidor não confia na tela)
  const same = d.shares?.length === r.shares.length && r.shares.every((s, i) => d.shares[i]?.id === s.id && d.shares[i]?.amount === s.amount);
  if (!same) return bad('As partes não conferem com a forma de divisão.');

  const inv = involvedOf(d.payers, d.split);
  if (inv.length > MAX_PARTICIPANTS) return bad(`No máximo ${MAX_PARTICIPANTS} pessoas por despesa.`);
  if (!Array.isArray(d.involved) || d.involved.length !== inv.length || inv.some((id, i) => d.involved[i] !== id)) {
    return bad('Lista de participantes inconsistente.');
  }
  if (allowed) {
    const outsider = inv.find(id => !allowed.has(id));
    if (outsider) return bad('Alguém na despesa não faz parte deste squad ou não é sua amiga.');
  }
  return { ok: true, shares: r.shares, effect: expenseEffect(d.payers, r.shares) };
}

/** Monta os campos derivados (shares e involved) a partir do que a pessoa preencheu. */
export function buildExpense(input: Omit<ExpenseInput, 'shares' | 'involved'>): { ok: true; value: ExpenseInput } | { ok: false; error: string } {
  const r = computeShares(input.amount, input.split);
  if (!r.ok) return r;
  const value: ExpenseInput = { ...input, shares: r.shares, involved: involvedOf(input.payers, input.split) };
  const v = validateExpense(value);
  return v.ok ? { ok: true, value } : v;
}

/** Monta um pagamento (acerto): `from` pagou `amount` para `to`. */
export function buildPayment(p: {
  groupId: string | null; from: string; to: string; amount: number; currency: string; date: DayKey; notes?: string;
}): { ok: true; value: ExpenseInput } | { ok: false; error: string } {
  return buildExpense({
    kind: 'payment', groupId: p.groupId, description: 'Pagamento', amount: p.amount, currency: p.currency, date: p.date,
    payers: [{ id: p.from, amount: p.amount }],
    split: { mode: 'exact', entries: [{ id: p.to, value: p.amount }] },
    notes: (p.notes ?? '').trim(), deleted: false,
  });
}

/** Campos que contam como alteração no histórico (nomes legíveis para a tela). */
export const EXPENSE_FIELDS: Record<string, string> = {
  description: 'descrição', amount: 'valor', currency: 'moeda', date: 'data', payers: 'quem pagou',
  split: 'divisão', notes: 'observações', deleted: 'exclusão', groupId: 'squad', category: 'categoria',
};

/** Quais campos mudaram entre duas versões (para o histórico). */
export function changedFields(before: Partial<ExpenseInput> | undefined, after: Partial<ExpenseInput>): string[] {
  if (!before) return [];
  return Object.keys(EXPENSE_FIELDS).filter(k =>
    JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify((after as Record<string, unknown>)[k]));
}
