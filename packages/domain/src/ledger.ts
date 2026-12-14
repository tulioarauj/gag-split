// Efeito de cada registro financeiro nos saldos.
// - net: quanto cada pessoa tem a receber (positivo) ou a pagar (negativo) por causa do registro
// - pairs: quem deve a quem, sem simplificação. Chave "x|y" com x < y; valor positivo = y deve a x.
// Saldos são a soma dos efeitos de todos os registros: nunca um número digitado na tela.
import { allocate } from './money';
import type { Share } from './split';

export interface Effect {
  net: Record<string, number>;
  pairs: Record<string, number>;
}

export const EMPTY_EFFECT: Effect = Object.freeze({ net: {}, pairs: {} }) as Effect;

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
export const splitPairKey = (k: string): [string, string] => k.split('|') as [string, string];

/** Soma `amount` em "devedor deve a credor" dentro do mapa de pares. */
function addDebt(pairs: Record<string, number>, debtor: string, creditor: string, amount: number) {
  if (!amount || debtor === creditor) return;
  const k = pairKey(debtor, creditor);
  // positivo = o id maior deve ao menor
  const v = (pairs[k] ?? 0) + (debtor > creditor ? amount : -amount);
  if (v === 0) delete pairs[k]; else pairs[k] = v;
}

/** Quanto `debtor` deve a `creditor` segundo o mapa (negativo = o contrário). */
export function debtBetween(pairs: Record<string, number>, debtor: string, creditor: string): number {
  if (debtor === creditor) return 0;
  const v = pairs[pairKey(debtor, creditor)] ?? 0;
  return debtor > creditor ? v : -v;
}

/**
 * Efeito de uma despesa: cada pessoa fica com (o que pagou - a parte dela).
 * Quem deve a quem: a dívida de cada devedor é repartida entre os credores na proporção do crédito
 * de cada um. O arredondamento é corrigido para que as somas por credor também fechem exatas.
 */
export function expenseEffect(payers: Share[], shares: Share[]): Effect {
  const net: Record<string, number> = {};
  const order: string[] = [];
  const add = (id: string, v: number) => { if (!(id in net)) { net[id] = 0; order.push(id); } net[id] += v; };
  for (const p of payers) add(p.id, p.amount);
  for (const s of shares) add(s.id, -s.amount);
  for (const id of Object.keys(net)) if (net[id] === 0) delete net[id];

  const debtors = order.filter(id => (net[id] ?? 0) < 0);
  const creditors = order.filter(id => (net[id] ?? 0) > 0);
  const pairs: Record<string, number> = {};
  if (debtors.length && creditors.length) {
    const credit = creditors.map(c => net[c]);
    // Linha = devedor, coluna = credor. Cada linha soma exatamente a dívida do devedor.
    const m = debtors.map(d => allocate(-net[d], credit));
    // Corrige as colunas (crédito de cada credor) movendo centavos dentro de uma mesma linha
    const col = (j: number) => m.reduce((a, row) => a + row[j], 0);
    for (let guard = 0; guard < 10000; guard++) {
      const over = credit.findIndex((c, j) => col(j) > c);
      const under = credit.findIndex((c, j) => col(j) < c);
      if (over < 0 || under < 0) break;
      const r = m.findIndex(row => row[over] > 0);
      m[r][over] -= 1;
      m[r][under] += 1;
    }
    debtors.forEach((d, i) => creditors.forEach((c, j) => addDebt(pairs, d, c, m[i][j])));
  }
  return { net, pairs };
}

/**
 * Efeito de um pagamento (acerto): `from` pagou `amount` para `to`.
 * Quem pagou passa a ter a receber; quem recebeu, a pagar (ou seja, a dívida de `from` com `to` diminui).
 */
export function settlementEffect(from: string, to: string, amount: number): Effect {
  if (from === to || amount <= 0) return { net: {}, pairs: {} };
  const pairs: Record<string, number> = {};
  addDebt(pairs, to, from, amount);
  return { net: { [from]: amount, [to]: -amount }, pairs };
}

const addMaps = (a: Record<string, number>, b: Record<string, number>, sign: 1 | -1) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const n = (out[k] ?? 0) + sign * v;
    if (n === 0) delete out[k]; else out[k] = n;
  }
  return out;
};

export const addEffect = (a: Effect, b: Effect): Effect => ({ net: addMaps(a.net, b.net, 1), pairs: addMaps(a.pairs, b.pairs, 1) });
export const subEffect = (a: Effect, b: Effect): Effect => ({ net: addMaps(a.net, b.net, -1), pairs: addMaps(a.pairs, b.pairs, -1) });

/** Confere que os pares batem com os saldos líquidos (invariante usada nos testes e na conferência). */
export function effectConsistent(e: Effect): boolean {
  const fromPairs: Record<string, number> = {};
  for (const [k, v] of Object.entries(e.pairs)) {
    const [x, y] = splitPairKey(k); // y deve v a x
    fromPairs[x] = (fromPairs[x] ?? 0) + v;
    fromPairs[y] = (fromPairs[y] ?? 0) - v;
  }
  const ids = new Set([...Object.keys(e.net), ...Object.keys(fromPairs)]);
  return [...ids].every(id => (e.net[id] ?? 0) === (fromPairs[id] ?? 0));
}

/** Saldo agregado por moeda (soma de efeitos). */
export type Balances = Record<string, Effect>;

export function applyToBalances(b: Balances, currency: string, e: Effect, sign: 1 | -1 = 1): Balances {
  const cur = b[currency] ?? { net: {}, pairs: {} };
  const next = sign === 1 ? addEffect(cur, e) : subEffect(cur, e);
  const out = { ...b };
  if (!Object.keys(next.net).length && !Object.keys(next.pairs).length) delete out[currency]; else out[currency] = next;
  return out;
}

/** Visão de uma pessoa: quanto deve e quanto tem a receber de cada outra (por moeda). */
export function personView(e: Effect, me: string): { id: string; amount: number }[] {
  // amount > 0: a outra pessoa me deve; < 0: eu devo a ela
  const out: { id: string; amount: number }[] = [];
  for (const [k, v] of Object.entries(e.pairs)) {
    const [x, y] = splitPairKey(k);
    if (x === me) out.push({ id: y, amount: v });
    else if (y === me) out.push({ id: x, amount: -v });
  }
  return out.filter(o => o.amount !== 0);
}

/**
 * Saldos de uma lista de registros (por exemplo, os de um mês), somando os efeitos como o servidor faz.
 * Só contam os lançados: excluídos, pendentes e recusados ficam de fora.
 */
export function balancesOf(items: readonly { currency: string; payers: Share[]; shares: Share[]; status?: string; deleted?: boolean }[]): Balances {
  let b: Balances = {};
  for (const x of items) if (!x.deleted && x.status === 'posted') b = applyToBalances(b, x.currency, expenseEffect(x.payers, x.shares));
  return b;
}
