// Conferência diária dos saldos. Os saldos que o app mostra (groupBalances e pairBalances) são atualizados
// aos poucos, despesa por despesa. Aqui eles são refeitos do zero a partir do que cada registro aplicou
// (ledgerCurrent) e comparados com o que está gravado. Só avisa (log de erro): nunca corrige dinheiro sozinho.
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { getFirestore } from 'firebase-admin/firestore';
import { aliasesOf, applyToBalances, renameBalances, renameEffect, type Aliases, type Balances, type GroupDoc } from '@gagsplit/domain';
import { applyPairDelta, effectContribution, groupContribution, legacySimplifyOf, type Applied, type PairDelta, type PairDoc } from './balances.js';

export interface GroupState { balances?: Balances; appliedSimplify: boolean; aliases: Aliases; legacySimplify?: boolean }
export interface Divergence { kind: 'group' | 'pair'; id: string; expected: unknown; stored: unknown }

/** Forma canônica para comparar: chaves em ordem, sem zeros e sem objetos vazios. */
function canon(v: unknown): unknown {
  if (v === null || typeof v !== 'object') return v === 0 ? undefined : v;
  if (Array.isArray(v)) return v.map(canon);
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v as object).sort()) {
    const c = canon((v as Record<string, unknown>)[k]);
    if (c !== undefined && !(typeof c === 'object' && c !== null && !Array.isArray(c) && !Object.keys(c).length)) out[k] = c;
  }
  return out;
}
const same = (a: unknown, b: unknown) => JSON.stringify(canon(a) ?? {}) === JSON.stringify(canon(b) ?? {});

function addDelta(into: PairDelta, d: PairDelta) {
  for (const [c, pairs] of Object.entries(d)) {
    const t = (into[c] ??= {});
    for (const [k, v] of Object.entries(pairs)) { const n = (t[k] ?? 0) + v; if (n) t[k] = n; else delete t[k]; }
  }
}

/**
 * Compara os saldos gravados com os refeitos do ledger. Quem assumiu o lugar de um membro sem conta
 * é renomeado nos dois lados antes (essa troca é aplicada aos poucos e não é divergência).
 */
export function reconcile(ledger: Applied[], groups: Record<string, GroupState>, pairs: Record<string, PairDoc>): Divergence[] {
  const out: Divergence[] = [];
  const expected: Record<string, Balances> = {};
  const delta: PairDelta = {};
  for (const a of ledger) {
    if (a.groupId) {
      const al = groups[a.groupId]?.aliases ?? {};
      expected[a.groupId] = applyToBalances(expected[a.groupId] ?? {}, a.currency, renameEffect(a.effect, al));
    } else addDelta(delta, effectContribution(a));
  }
  for (const gid of new Set([...Object.keys(expected), ...Object.keys(groups)])) {
    const g = groups[gid];
    const exp = expected[gid] ?? {};
    const stored = renameBalances(g?.balances ?? {}, g?.aliases ?? {});
    if (!same(exp, stored)) out.push({ kind: 'group', id: gid, expected: exp, stored });
    addDelta(delta, groupContribution(exp, g?.appliedSimplify === true, g?.legacySimplify === true));
  }
  const expPairs = applyPairDelta({}, delta);
  for (const id of new Set([...Object.keys(expPairs), ...Object.keys(pairs)])) {
    const exp = expPairs[id]?.byCurrency ?? {};
    const stored = pairs[id]?.byCurrency ?? {};
    if (!same(exp, stored)) out.push({ kind: 'pair', id, expected: exp, stored });
  }
  return out;
}

export const reconcileBalances = onSchedule({ schedule: 'every day 04:00', timeZone: 'America/Sao_Paulo', timeoutSeconds: 540, memory: '512MiB' }, async () => {
  const db = getFirestore();
  const [ledger, groups, gbs, pairs] = await Promise.all([
    db.collection('ledgerCurrent').get(), db.collection('groups').get(), db.collection('groupBalances').get(), db.collection('pairBalances').get(),
  ]);
  const state: Record<string, GroupState> = {};
  for (const g of groups.docs) state[g.id] = { appliedSimplify: false, aliases: aliasesOf(g.data() as GroupDoc) };
  for (const b of gbs.docs) {
    const s = (state[b.id] ??= { appliedSimplify: false, aliases: {} });
    s.balances = (b.get('byCurrency') ?? {}) as Balances;
    s.appliedSimplify = b.get('appliedSimplify') === true;
    s.legacySimplify = legacySimplifyOf(b.data());
  }
  const diffs = reconcile(
    ledger.docs.map(d => d.data() as Applied), state,
    Object.fromEntries(pairs.docs.map(p => [p.id, p.data() as PairDoc])),
  );
  const counts = { records: ledger.size, groups: gbs.size, pairs: pairs.size };
  // Pode haver despesa sendo processada no exato momento: só os ids saem no log (sem valores de ninguém).
  if (diffs.length) logger.error('saldos divergentes', { ...counts, divergences: diffs.length, ids: diffs.slice(0, 50).map(d => `${d.kind}:${d.id}`) });
  else logger.info('saldos conferidos', counts);
});
