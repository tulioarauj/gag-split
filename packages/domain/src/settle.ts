// Acertos: quais pagamentos zeram um squad (ou um par de pessoas).
// Com "simplificar dívidas", o squad é visto como um todo: cada pessoa só precisa ficar com saldo zero,
// então dá para acertar com menos transferências (no máximo n-1). Sem simplificar, cada par acerta o que deve.
import { pairKey, splitPairKey, type Balances, type Effect } from './ledger';

export interface Transfer { from: string; to: string; amount: number }

/**
 * Até quantas pessoas com saldo (depois de casar quem tem valores opostos) o cálculo exato roda.
 * O custo dobra a cada pessoa a mais: com 20 leva poucas dezenas de milissegundos e uns 9 MB num celular.
 * Acima disso a sugestão volta a ser a aproximação (simplifyDebtsGreedy), que nunca passa de n-1.
 */
export const EXACT_SIMPLIFY_MAX = 20;

const byId = (a: [string, number], b: [string, number]) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
const byTransfer = (a: Transfer, b: Transfer) =>
  b.amount - a.amount || (a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : a.to > b.to ? 1 : 0);

/**
 * Aproximação: casa sempre o maior devedor com o maior credor. Zera todo mundo com no máximo n-1
 * transferências, mas às vezes usa uma a mais que o mínimo. Foi a simplificação do app até a 1.7.0 e ainda
 * é usada para refazer a visão aplicada nos saldos entre pessoas dos squads anteriores (legacySimplify).
 * Determinística (empates pelo id).
 */
export function simplifyDebtsGreedy(net: Record<string, number>): Transfer[] {
  const cmp = (a: [string, number], b: [string, number]) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1);
  const creditors = Object.entries(net).filter(([, v]) => v > 0).sort(cmp);
  const debtors = Object.entries(net).filter(([, v]) => v < 0).map(([id, v]) => [id, -v] as [string, number]).sort(cmp);
  const out: Transfer[] = [];
  while (creditors.length && debtors.length) {
    const c = creditors[0], d = debtors[0];
    const amount = Math.min(c[1], d[1]);
    out.push({ from: d[0], to: c[0], amount });
    c[1] -= amount; d[1] -= amount;
    if (!c[1]) creditors.shift(); else creditors.sort(cmp);
    if (!d[1]) debtors.shift(); else debtors.sort(cmp);
  }
  return out;
}

/**
 * Divide as pessoas (saldos sem zeros) no maior número possível de grupos que somam zero.
 * Cada grupo de k pessoas se acerta com k-1 transferências, então n - grupos é o mínimo possível.
 * Programação dinâmica nos subconjuntos: O(2^n · n), só para n <= EXACT_SIMPLIFY_MAX.
 */
function zeroSumGroups(people: [string, number][]): [string, number][][] {
  const n = people.length, full = (1 << n) - 1;
  const sum = new Float64Array(full + 1); // centavos: inteiros exatos em float64
  const best = new Uint8Array(full + 1); // máximo de grupos de soma zero dentro do subconjunto
  for (let m = 1; m <= full; m++) {
    const low = m & -m;
    sum[m] = sum[m ^ low] + people[31 - Math.clz32(low)][1];
    let b = 0;
    for (let r = m; r; r &= r - 1) { const x = best[m ^ (r & -r)]; if (x > b) b = x; }
    best[m] = sum[m] === 0 ? b + 1 : b;
  }
  // Volta pelo caminho ótimo tirando uma pessoa por vez; cada subconjunto de soma zero fecha um grupo
  const groups: [string, number][][] = [];
  let cur: [string, number][] = [];
  for (let m = full; m;) {
    const want = best[m] - (sum[m] === 0 ? 1 : 0);
    let r = m;
    while (best[m ^ (r & -r)] !== want) r &= r - 1;
    const bit = r & -r;
    cur.push(people[31 - Math.clz32(bit)]);
    m ^= bit;
    if (sum[m] === 0) { groups.push(cur); cur = []; }
  }
  return groups;
}

const planCache = new Map<string, Transfer[]>();

/**
 * Menos transferências para zerar os saldos líquidos (o mínimo exato até EXACT_SIMPLIFY_MAX pessoas com saldo).
 * Primeiro casa quem tem valores exatamente opostos (sempre faz parte de uma solução ótima), depois divide o
 * resto no maior número de grupos de soma zero e acerta cada grupo por dentro.
 * Determinística (tudo em ordem de id), para todas as pessoas verem a mesma sugestão.
 */
export function simplifyDebts(net: Record<string, number>): Transfer[] {
  const people = Object.entries(net).filter(([, v]) => v).sort(byId);
  // As telas pedem a mesma sugestão várias vezes (visão do squad, quem está quite...): guarda as últimas
  const key = JSON.stringify(people);
  const hit = planCache.get(key);
  if (hit) return hit.map(t => ({ ...t }));
  const out: Transfer[] = [];
  // Pares opostos: num agrupamento ótimo, a e -a em grupos diferentes podem virar {a, -a} + o resto junto
  const waiting = new Map<number, [string, number][]>();
  for (const p of people) {
    const twin = waiting.get(-p[1]);
    if (twin?.length) {
      const q = twin.shift()!;
      out.push(p[1] < 0 ? { from: p[0], to: q[0], amount: q[1] } : { from: q[0], to: p[0], amount: p[1] });
    } else {
      const list = waiting.get(p[1]);
      if (list) list.push(p); else waiting.set(p[1], [p]);
    }
  }
  const rest = [...waiting.values()].flat().sort(byId);
  if (rest.length > EXACT_SIMPLIFY_MAX) out.push(...simplifyDebtsGreedy(Object.fromEntries(rest)));
  else if (rest.length) for (const g of zeroSumGroups(rest)) out.push(...simplifyDebtsGreedy(Object.fromEntries(g)));
  out.sort(byTransfer);
  if (planCache.size >= 64) planCache.delete(planCache.keys().next().value!);
  planCache.set(key, out.map(t => ({ ...t })));
  return out;
}

/** Transferências sem simplificar: cada par acerta o que um deve ao outro. */
export function pairTransfers(pairs: Record<string, number>): Transfer[] {
  const out: Transfer[] = [];
  for (const [k, v] of Object.entries(pairs)) {
    if (!v) continue;
    const [x, y] = splitPairKey(k); // v > 0: y deve a x
    out.push(v > 0 ? { from: y, to: x, amount: v } : { from: x, to: y, amount: -v });
  }
  return out.sort((a, b) => b.amount - a.amount || (a.from + a.to < b.from + b.to ? -1 : 1));
}

/** Sugestão de acerto de um squad numa moeda. */
export const suggestTransfers = (e: Effect, simplify: boolean): Transfer[] =>
  simplify ? simplifyDebts(e.net) : pairTransfers(e.pairs);

/** Transferências viram pares (devedor deve a credor), na convenção de Effect.pairs. */
export function pairsFromTransfers(ts: Transfer[]): Record<string, number> {
  const pairs: Record<string, number> = {};
  for (const t of ts) {
    if (!t.amount || t.from === t.to) continue;
    const k = pairKey(t.from, t.to);
    const v = (pairs[k] ?? 0) + (t.from > t.to ? t.amount : -t.amount); // positivo = o id maior deve ao menor
    if (v) pairs[k] = v; else delete pairs[k];
  }
  return pairs;
}

/**
 * Como o squad mostra os saldos: com "simplificar dívidas", quem deve a quem sai das transferências
 * simplificadas (os saldos líquidos são os mesmos); sem simplificar, dos pares de cada despesa.
 * `legacySimplify` refaz a visão com a aproximação antiga (squads cujos saldos entre pessoas ainda a refletem).
 */
export function groupView(b: Balances, simplify: boolean, legacySimplify = false): Balances {
  if (!simplify) return b;
  const plan = legacySimplify ? simplifyDebtsGreedy : simplifyDebts;
  const out: Balances = {};
  for (const [c, e] of Object.entries(b)) out[c] = { net: e.net, pairs: pairsFromTransfers(plan(e.net)) };
  return out;
}

/** A pessoa está quite no squad (em todas as moedas), na visão do squad. */
export function personSettled(b: Balances | undefined, id: string, simplify: boolean): boolean {
  if (!b) return true;
  return Object.values(groupView(b, simplify)).every(e =>
    !(e.net[id] ?? 0) && !Object.entries(e.pairs).some(([k, v]) => v && splitPairKey(k).includes(id)));
}

/** O squad inteiro está quite (ninguém deve a ninguém, na visão do squad). */
export const groupSettled = (b: Balances | undefined, simplify: boolean) =>
  !b || Object.values(groupView(b, simplify)).every(e => !Object.values(e.net).some(Boolean) && !Object.values(e.pairs).some(Boolean));
