// Gatilho das despesas: revalida no servidor e atualiza os saldos numa transação.
// O app grava a despesa com status "pending" (funciona offline); aqui ela vira "posted", "rejected"
// ou, fora de squad com alguém que não é amizade de quem criou, "awaiting" até essa pessoa aceitar (respondExpense).
// Idempotente: só processa se a despesa ainda está pendente na mesma revisão do evento.
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { answerNotifs, consentNotifs, deliver, expenseNotifs, namesOf } from './notify.js';
import { FieldValue, getFirestore, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import {
  activeMemberIds, aliasesOf, changedFields, consentIds, isGhost, resolveConsents, renameBalances, renameEffect, renameExpense, renameIds, touchesAliases, validateExpense, type Balances, type Consents, type ExpenseDoc, type GroupDoc,
} from '@gagsplit/domain';
import {
  applyPairDelta, legacySimplifyOf, nextGroupBalances, pairDeltaFor, pairDocId, touchedPairDocs, type Applied, type PairDelta, type PairDoc,
} from './balances.js';
import { uidOf } from './groups.js';

const INPUT_KEYS = ['groupId', 'description', 'amount', 'currency', 'date', 'payers', 'split', 'shares', 'involved', 'notes', 'deleted', 'kind', 'category'] as const;
const snapshotOf = (d: ExpenseDoc) => Object.fromEntries(INPUT_KEYS.map(k => [k, d[k] ?? null]));

export const onExpenseWrite = onDocumentWritten('expenses/{eid}', async event => {
  const after = event.data?.after.data() as ExpenseDoc | undefined;
  if (!after || after.status !== 'pending') return;
  const before = event.data?.before.data() as ExpenseDoc | undefined;
  const eid = event.params.eid;
  const db = getFirestore();
  const ref = db.doc(`expenses/${eid}`);

  // Histórico: uma entrada por revisão, gravada uma vez só (create falha se já existe)
  const action = after.rev === 1 ? 'create' : after.deleted && !before?.deleted ? 'delete' : !after.deleted && before?.deleted ? 'restore' : 'edit';
  await db.doc(`expenses/${eid}/history/r${after.rev}`).create({
    rev: after.rev, by: after.updatedBy, at: FieldValue.serverTimestamp(), action,
    changes: changedFields(before, after), snapshot: snapshotOf(after),
  }).catch(e => { if (e?.code !== 6) throw e; }); // 6 = ALREADY_EXISTS

  const done = await db.runTransaction(async (tx): Promise<{ g?: GroupDoc; waiting?: string[] } | null> => {
    const snap = await tx.get(ref);
    const d0 = snap.data() as ExpenseDoc | undefined;
    if (!d0 || d0.status !== 'pending' || d0.rev !== after.rev) return null; // já processada ou superada por outra revisão
    let d: ExpenseDoc = d0;

    const lref = db.doc(`ledgerCurrent/exp_${eid}`);
    const lsnap = await tx.get(lref);
    let old = lsnap.exists ? (lsnap.data() as Applied) : null;

    // Quem pode participar: membros ativos do squad (+ quem estava na versão aceita, mesmo se saiu),
    // ou, fora de squad, quem criou, suas amizades e quem aceitar a despesa (ver resolveConsents).
    // Pagamento fora de squad também vale com quem deixou de ter amizade, se ainda há saldo entre as duas.
    const allowed = new Set<string>();
    const friends = new Set<string>();
    const byConsent = !d.groupId && d.kind !== 'payment';
    let g: GroupDoc | undefined;
    let renamed = false, aliases = {} as ReturnType<typeof aliasesOf>;
    if (d.groupId) {
      g = (await tx.get(db.doc(`groups/${d.groupId}`))).data() as GroupDoc | undefined;
      if (!g) { reject(tx, ref, 'Squad não encontrado.'); return null; }
      // Quem estava sem conta e assumiu uma conta: a despesa (e o que valia antes) passam para o id da conta
      const al = aliasesOf(g);
      if (touchesAliases(d.involved, al)) { d = renameExpense(d, al); renamed = true; }
      if (old && touchesAliases(old.involved, al)) old = { ...old, effect: renameEffect(old.effect, al), involved: renameIds(old.involved, al) };
      aliases = al;
      activeMemberIds(g).forEach(id => allowed.add(id));
      (old?.involved ?? []).forEach(id => { if (g!.members[id]) allowed.add(id); });
    } else {
      allowed.add(d.createdBy);
      const others = d.involved.filter(id => id !== d.createdBy);
      const fs = await Promise.all(others.map(id => tx.get(db.doc(`users/${d.createdBy}/friends/${id}`))));
      const owed = d.kind === 'payment'
        ? await Promise.all(others.map(id => tx.get(db.doc(`pairBalances/${pairDocId(d.createdBy, id)}`))))
        : [];
      fs.forEach((f, i) => { if (f.exists) friends.add(others[i]); if (f.exists || owed[i]?.exists) allowed.add(others[i]); });
    }

    let next: Applied | null = null;
    let consents: Consents | undefined;
    if (!d.deleted) {
      const v = validateExpense(d, byConsent ? undefined : allowed);
      if (!v.ok) { reject(tx, ref, v.error); return null; }
      next = { groupId: d.groupId, currency: d.currency, effect: v.effect, rev: d.rev, involved: d.involved };
      if (byConsent) {
        consents = resolveConsents(d, v.effect, friends, old);
        const waiting = consentIds(consents, 'waiting');
        if (waiting.length) {
          const profiles = await Promise.all(waiting.map(id => (isGhost(id) ? null : tx.get(db.doc(`profiles/${id}`)))));
          if (profiles.some(p => !p?.exists)) { reject(tx, ref, 'Alguém na despesa não tem conta no GagSplit.'); return null; }
          // Os saldos ficam como estavam (a última versão que valeu) até todo mundo aceitar
          tx.update(ref, { status: 'awaiting', consents, rejectReason: FieldValue.delete(), processedAt: FieldValue.serverTimestamp() });
          return { waiting };
        }
      }
    }

    // Leituras dos saldos tocados (todas antes das gravações)
    const gbRef = d.groupId ? db.doc(`groupBalances/${d.groupId}`) : null;
    const gbData = gbRef ? (await tx.get(gbRef)).data() : undefined;
    const gb = (gbData?.byCurrency ?? {}) as Balances;
    const gbNext = nextGroupBalances(renameBalances(gb, aliases), old, next);
    // Visão que os saldos entre pessoas refletem hoje (ausente = pares crus, como era antes da Fase 3)
    const simplifyBefore = gbData?.appliedSimplify === true;
    const simplifyAfter = g?.simplify === true;
    const delta = pairDeltaFor({ old, next, gbBefore: gb, gbAfter: gbNext, simplifyBefore, simplifyAfter, legacyBefore: legacySimplifyOf(gbData) });
    const pairWrites = await readPairs(tx, delta);

    // Gravações
    if (gbRef) tx.set(gbRef, { byCurrency: gbNext, appliedSimplify: simplifyAfter, simplifyExact: true, updatedAt: FieldValue.serverTimestamp() });
    writePairs(tx, pairWrites);
    if (next) tx.set(lref, next); else tx.delete(lref);
    const fix = renamed ? { payers: d.payers, split: d.split, shares: d.shares, involved: d.involved } : {};
    tx.update(ref, { ...fix, ...(consents ? { consents } : {}), status: 'posted', postedRev: d.rev, rejectReason: FieldValue.delete(), processedAt: FieldValue.serverTimestamp() });
    return { g };
  });
  logger.info('despesa processada', { eid, rev: after.rev, posted: !!done && !done.waiting, waiting: done?.waiting?.length ?? 0 });

  // Avisos para quem está na conta (depois da transação: falhar um aviso não desfaz o saldo)
  if (done?.waiting) {
    const name = await namesOf([after.updatedBy]);
    await deliver(consentNotifs(eid, after, done.waiting, name)).catch(e => logger.error('aviso falhou', e));
  } else if (done) {
    const known = Object.fromEntries(Object.entries(done.g?.members ?? {}).map(([id, m]) => [id, m.name]));
    const name = await namesOf([...after.involved, ...(before?.involved ?? []), after.updatedBy], known);
    await deliver(expenseNotifs(eid, before, after, name, done.g?.name ?? null)).catch(e => logger.error('aviso falhou', e));
  }
});

/**
 * Aceitar ou recusar uma despesa fora de squad (quem não é amizade de quem criou). `rev` é a versão que a pessoa viu:
 * se a conta mudou nesse meio-tempo, ela precisa olhar de novo. Quando a última pessoa aceita, a despesa volta para
 * "pending" e o gatilho acima confere e lança nos saldos. Quem recusou pode mudar de ideia e aceitar.
 */
export const respondExpense = onCall(async req => {
  const me = uidOf(req);
  const { eid, rev, accept } = (req.data ?? {}) as { eid?: unknown; rev?: unknown; accept?: unknown };
  if (typeof eid !== 'string' || !/^[\w-]{1,128}$/.test(eid) || typeof rev !== 'number' || typeof accept !== 'boolean') {
    throw new HttpsError('invalid-argument', 'Resposta inválida.');
  }
  const db = getFirestore();
  const ref = db.doc(`expenses/${eid}`);
  const name = await namesOf([me]);
  const e = await db.runTransaction(async (tx): Promise<ExpenseDoc | null> => {
    const d = (await tx.get(ref)).data() as ExpenseDoc | undefined;
    const mine = d?.consents?.[me];
    if (!d || !d.involved.includes(me) || !mine) throw new HttpsError('not-found', 'Essa conta não está esperando o seu aceite.');
    if (d.rev !== rev || d.deleted) throw new HttpsError('failed-precondition', 'Essa conta mudou. Confira de novo antes de responder.');
    if (mine.state === (accept ? 'accepted' : 'declined')) return null; // resposta repetida
    const open = d.status === 'awaiting' || (d.status === 'rejected' && mine.state === 'declined');
    if (!open || mine.state === 'accepted') throw new HttpsError('failed-precondition', 'Essa conta não está mais esperando resposta.');
    const consents: Consents = { ...d.consents, [me]: { ...mine, state: accept ? 'accepted' : 'declined' } };
    const status = !accept ? 'rejected' : consentIds(consents, 'waiting').length ? 'awaiting' : 'pending';
    tx.update(ref, {
      consents, status,
      rejectReason: accept ? FieldValue.delete() : `${name(me)} não aceitou esta conta`,
      processedAt: FieldValue.serverTimestamp(),
    });
    return d;
  });
  if (e) await deliver(answerNotifs(eid, e, me, accept, name)).catch(x => logger.error('aviso falhou', x));
  return { ok: true };
});

/** Lê os documentos de saldo entre pessoas que um delta toca e devolve como ficam (null = apagar). */
export async function readPairs(tx: Transaction, delta: PairDelta): Promise<Record<string, PairDoc | null>> {
  const db = getFirestore();
  const ids = touchedPairDocs(delta);
  const snaps = await Promise.all(ids.map(id => tx.get(db.doc(`pairBalances/${id}`))));
  const cur: Record<string, PairDoc | undefined> = {};
  snaps.forEach((s, i) => { cur[ids[i]] = s.exists ? (s.data() as PairDoc) : undefined; });
  return applyPairDelta(cur, delta);
}

export function writePairs(tx: Transaction, writes: Record<string, PairDoc | null>) {
  const db = getFirestore();
  for (const [id, pd] of Object.entries(writes)) {
    const ref = db.doc(`pairBalances/${id}`);
    if (pd) tx.set(ref, { ...pd, updatedAt: FieldValue.serverTimestamp() }); else tx.delete(ref);
  }
}

function reject(tx: Transaction, ref: DocumentReference, reason: string) {
  logger.warn('despesa recusada', { path: ref.path, reason });
  tx.update(ref, { status: 'rejected', rejectReason: reason, processedAt: FieldValue.serverTimestamp() });
}
