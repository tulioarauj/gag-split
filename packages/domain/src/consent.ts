// Aceite de despesas fora de squad: quem não tem amizade com quem lançou só entra na conta depois de aceitar.
// Enquanto alguém não responde, a despesa fica "awaiting" e não mexe nos saldos.
import type { ExpenseDoc } from './expense';
import { splitPairKey, type Effect } from './ledger';

export type ConsentState = 'waiting' | 'accepted' | 'declined';
/** `key`: o que a pessoa aceitou (quanto deve ou recebe, e de quem). Se isso muda, ela precisa aceitar de novo. */
export interface Consent { state: ConsentState; key: string }
export type Consents = Record<string, Consent>;

/** Resumo do que a despesa faz com o bolso de uma pessoa: moeda e saldo com cada uma das outras. */
export function consentKey(currency: string, effect: Effect, id: string): string {
  const mine = Object.entries(effect.pairs).filter(([k, v]) => v !== 0 && splitPairKey(k).includes(id)).map(([k, v]) => `${k}=${v}`).sort();
  return [currency, ...mine].join(';');
}

/**
 * Quem precisa aceitar esta versão da despesa. `friends`: amizades de quem criou; `applied`: o que já vale nos saldos.
 * - Quem criou e as amizades dela não precisam aceitar, desde que quem gravou a versão seja uma dessas pessoas.
 * - Se quem gravou é alguém de fora das amizades, todo mundo que tem o bolso afetado precisa aceitar (até quem criou).
 * - Quem gravou aceita ao gravar. Quem já aceitou (ou já tinha nos saldos) exatamente o mesmo não é perguntado de novo.
 * - Quem recusou uma versão anterior volta a ser perguntado: uma edição é um pedido novo.
 */
export function resolveConsents(
  d: Pick<ExpenseDoc, 'createdBy' | 'updatedBy' | 'involved' | 'currency' | 'consents'>, effect: Effect,
  friends: ReadonlySet<string>, applied: { currency: string; effect: Effect; involved: string[] } | null,
): Consents {
  const close = (id: string) => id === d.createdBy || friends.has(id);
  const trusted = close(d.updatedBy);
  const out: Consents = {};
  for (const id of d.involved) {
    if (trusted && close(id)) continue;
    const key = consentKey(d.currency, effect, id);
    const prev = d.consents?.[id];
    const ok = id === d.updatedBy
      || (prev?.state === 'accepted' && prev.key === key)
      || (!!applied?.involved.includes(id) && consentKey(applied.currency, applied.effect, id) === key);
    out[id] = { state: ok ? 'accepted' : 'waiting', key };
  }
  return out;
}

export const consentIds = (c: Consents | undefined, state: ConsentState): string[] =>
  Object.keys(c ?? {}).filter(id => c![id].state === state).sort();
/** Precisa da resposta desta pessoa agora. */
export const awaitsMe = (e: Pick<ExpenseDoc, 'status' | 'deleted' | 'consents'>, me: string) =>
  e.status === 'awaiting' && !e.deleted && e.consents?.[me]?.state === 'waiting';
