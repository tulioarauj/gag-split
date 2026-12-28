// Repetições (contas fixas e parcelas): guardadas em recurrences/{id}, só o servidor grava.
// Cada parcela vira uma despesa "pending" com id fixo (rec_<id>_<n>): lançar duas vezes a mesma parcela é impossível.
// O gatilho das despesas confere e lança nos saldos como qualquer outra conta.
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import {
  activeMemberIds, buildInstallment, dayKeyOf, DESC_MAX, isDayKey, occurrenceDate, RECUR_CATCHUP_MAX, scaleTemplate, validateExpense,
  type ExpenseTemplate, type GroupDoc, type RecurrenceRule,
} from '@gagsplit/domain';
import { uidOf } from './groups.js';

const db = () => getFirestore();
const TEMPLATE_KEYS = ['groupId', 'description', 'amount', 'currency', 'date', 'payers', 'split', 'notes', 'category'] as const;

export interface RecurrenceDoc extends RecurrenceRule {
  groupId: string | null;
  createdBy: string;
  template: ExpenseTemplate;
  involved: string[];
  next: number;        // índice da próxima parcela a lançar
  nextDate: string;    // data dela
  active: boolean;
}

/** Quem pode estar na conta: membros ativos do squad, ou (fora de squad) quem criou e as amizades dela. */
async function allowedFor(me: string, groupId: string | null, involved: string[]): Promise<Set<string>> {
  if (groupId) {
    const g = (await db().doc(`groups/${groupId}`).get()).data() as GroupDoc | undefined;
    if (!g || !g.memberIds.includes(me)) throw new HttpsError('permission-denied', 'Você não faz parte deste squad.');
    if (g.status !== 'active') throw new HttpsError('failed-precondition', 'Este squad foi encerrado.');
    return new Set(activeMemberIds(g));
  }
  const ok = new Set([me]);
  const fs = await Promise.all(involved.filter(id => id !== me).map(id => db().doc(`users/${me}/friends/${id}`).get()));
  fs.forEach(f => { if (f.exists) ok.add(f.id); });
  return ok;
}

function checkTemplate(raw: unknown): ExpenseTemplate {
  if (!raw || typeof raw !== 'object') throw new HttpsError('invalid-argument', 'Despesa inválida.');
  const r = raw as Record<string, unknown>;
  const t = Object.fromEntries(TEMPLATE_KEYS.filter(k => r[k] !== undefined).map(k => [k, r[k]])) as unknown as ExpenseTemplate;
  return { ...t, notes: typeof t.notes === 'string' ? t.notes : '', deleted: false, kind: 'expense' };
}

/** Confere as duas primeiras parcelas (a 1ª pode ter os centavos extras) contra quem pode participar. */
async function validate(me: string, t: ExpenseTemplate, rule: RecurrenceRule) {
  if (!isDayKey(t.date)) throw new HttpsError('invalid-argument', 'Data inválida.');
  let involved: string[] = [];
  for (const i of rule.count === 1 ? [0] : [0, 1]) {
    const b = buildInstallment(t, rule, i);
    if (!b.ok) throw new HttpsError('invalid-argument', b.error);
    involved = b.value.involved;
  }
  const allowed = await allowedFor(me, t.groupId ?? null, involved);
  const b = buildInstallment(t, rule, 0);
  // Cada parcela precisaria de um aceite novo: repetição fora de squad fica só entre amizades
  if (!t.groupId && involved.some(id => !allowed.has(id))) throw new HttpsError('invalid-argument', 'Para repetir uma conta sem squad, todo mundo nela precisa ser sua amizade.');
  const v = b.ok ? validateExpense(b.value, allowed) : b;
  if (!v.ok) throw new HttpsError('invalid-argument', v.error);
  return involved;
}

/** Lança as parcelas que já venceram (até RECUR_CATCHUP_MAX de uma vez). Repetível. */
export async function postDue(rid: string, today: string): Promise<number> {
  const ref = db().doc(`recurrences/${rid}`);
  return db().runTransaction(async tx => {
    const r = (await tx.get(ref)).data() as RecurrenceDoc | undefined;
    if (!r || !r.active || r.nextDate > today) return 0;
    if (r.groupId) {
      const g = (await tx.get(db().doc(`groups/${r.groupId}`))).data() as GroupDoc | undefined;
      if (!g) { tx.update(ref, { active: false, updatedAt: FieldValue.serverTimestamp() }); return 0; }
      if (g.status !== 'active') return 0; // squad encerrado: espera (se reabrir, continua)
    }
    const rule: RecurrenceRule = { freq: r.freq, count: r.count, amountMode: r.amountMode };
    let i = r.next, n = 0;
    const writes: [string, Record<string, unknown>][] = [];
    while ((!r.count || i < r.count) && occurrenceDate(r.template.date, r.freq, i) <= today && n < RECUR_CATCHUP_MAX) {
      const b = buildInstallment(r.template, rule, i);
      if (!b.ok) { logger.warn('parcela inválida', { rid, i, error: b.error }); break; }
      writes.push([`rec_${rid}_${i}`, {
        ...b.value, createdBy: r.createdBy, updatedBy: r.createdBy, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
        rev: 1, status: 'pending', recurrence: { id: rid, n: i + 1, of: r.count },
      }]);
      i++; n++;
    }
    const exists = await Promise.all(writes.map(([id]) => tx.get(db().doc(`expenses/${id}`))));
    writes.forEach(([id, d], k) => { if (!exists[k].exists) tx.create(db().doc(`expenses/${id}`), d); });
    const done = !!r.count && i >= r.count;
    tx.update(ref, { next: i, nextDate: occurrenceDate(r.template.date, r.freq, i), active: !done, updatedAt: FieldValue.serverTimestamp() });
    return n;
  });
}

function readRule(d: Record<string, unknown>): RecurrenceRule {
  const count = d.count == null ? null : Number(d.count);
  return { freq: d.freq as RecurrenceRule['freq'], count, amountMode: (d.amountMode ?? 'each') as RecurrenceRule['amountMode'] };
}

/** Cria a repetição e já lança o que vence hoje (ou antes). */
export const createRecurrence = onCall(async req => {
  const me = uidOf(req);
  const t = checkTemplate(req.data?.template);
  const rule = readRule(req.data ?? {});
  const involved = await validate(me, t, rule);
  const ref = db().collection('recurrences').doc();
  const doc: RecurrenceDoc & Record<string, unknown> = {
    ...rule, groupId: t.groupId ?? null, createdBy: me, template: t, involved, next: 0, nextDate: t.date, active: true,
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
  };
  await ref.set(doc);
  const posted = await postDue(ref.id, dayKeyOf());
  return { id: ref.id, posted };
});

/** Quem mexe: no squad, quem é membro; fora de squad, quem está na conta. */
async function mustEdit(me: string, rid: string) {
  const ref = db().doc(`recurrences/${rid}`);
  const r = (await ref.get()).data() as RecurrenceDoc | undefined;
  if (!r) throw new HttpsError('not-found', 'Repetição não encontrada.');
  if (r.groupId) {
    const g = (await db().doc(`groups/${r.groupId}`).get()).data() as GroupDoc | undefined;
    if (!g?.memberIds.includes(me)) throw new HttpsError('permission-denied', 'Você não faz parte deste squad.');
  } else if (!r.involved.includes(me)) throw new HttpsError('permission-denied', 'Essa repetição não é sua.');
  return { ref, r };
}

/** Parar as próximas (o que já foi lançado continua). */
export const cancelRecurrence = onCall(async req => {
  const me = uidOf(req);
  const { ref } = await mustEdit(me, String(req.data?.id ?? ''));
  await ref.update({ active: false, canceledBy: me, updatedAt: FieldValue.serverTimestamp() });
  return { ok: true };
});

/** Mudar descrição e/ou valor das próximas parcelas. O valor novo vale para cada parcela que falta. */
export const updateRecurrence = onCall(async req => {
  const me = uidOf(req);
  const { ref, r } = await mustEdit(me, String(req.data?.id ?? ''));
  if (!r.active) throw new HttpsError('failed-precondition', 'Essa repetição já terminou.');
  const desc = req.data?.description == null ? r.template.description : String(req.data.description).replace(/\s+/g, ' ').trim();
  if (!desc || desc.length > DESC_MAX) throw new HttpsError('invalid-argument', 'Descrição inválida.');
  const rule: RecurrenceRule = { freq: r.freq, count: r.count, amountMode: r.amountMode };
  let t: ExpenseTemplate = { ...r.template, description: desc };
  if (req.data?.amount != null) {
    const amount = Number(req.data.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new HttpsError('invalid-argument', 'Valor inválido.');
    // Daqui para frente o valor é o de cada parcela; a escala usa a parcela atual como base
    const cur = buildInstallment(r.template, rule, r.next);
    if (!cur.ok) throw new HttpsError('failed-precondition', cur.error);
    const s = scaleTemplate(cur.value.payers, r.template.split, cur.value.amount, amount);
    if (!s.ok) throw new HttpsError('invalid-argument', s.error);
    t = { ...t, amount, payers: s.payers, split: s.split };
    rule.amountMode = 'each';
  }
  const involved = await validate(me, t, rule);
  await ref.update({ template: t, amountMode: rule.amountMode, involved, updatedAt: FieldValue.serverTimestamp() });
  return { ok: true };
});

/** Todo dia de manhã (horário de Brasília): lança as parcelas do dia. */
export const postRecurrences = onSchedule({ schedule: 'every day 06:00', timeZone: 'America/Sao_Paulo', timeoutSeconds: 540 }, async () => {
  const today = dayKeyOf();
  const due = await db().collection('recurrences').where('active', '==', true).where('nextDate', '<=', today).get();
  let total = 0;
  for (const d of due.docs) {
    try { total += await postDue(d.id, today); } catch (e) { logger.error('repetição falhou', { id: d.id, e }); }
  }
  logger.info('repetições lançadas', { recurrences: due.size, expenses: total });
});
