// Conferência com o Splitwise: uma viagem real (17 pessoas, 33 despesas e 16 pagamentos), exportada do Splitwise e anonimizada
// (nomes viraram "Pessoa A".."Pessoa Q" e as descrições viraram "Despesa N" / "Pagamento N").
// Cada linha do CSV traz quanto o lançamento mudou o saldo de cada pessoa. O teste remonta cada despesa
// (quem pagou e a parte de cada um), recalcula com as regras do GagSplit e compara.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  addEffect, computeShares, expenseEffect, settlementEffect, simplifyDebts, type Effect, type SplitSpec,
} from '../src';

interface Row { date: string; desc: string; category: string; cost: number; nets: Record<string, number> }

const cents = (s: string) => Math.round(Number(s.trim()) * 100);
const text = readFileSync(fileURLToPath(new URL('./fixtures/splitwise-viagem.csv', import.meta.url)), 'utf8');
const [header, ...lines] = text.trim().split('\n');
const people = header.split(',').slice(5);
const all: Row[] = lines.map(l => {
  const c = l.split(',');
  return {
    date: c[0], desc: c[1], category: c[2], cost: c[3].trim() ? cents(c[3]) : 0,
    nets: Object.fromEntries(people.map((p, i) => [p, cents(c[5 + i])])),
  };
});
const total = all.find(r => r.desc === 'Saldo total')!;
const rows = all.filter(r => r !== total);
const payments = rows.filter(r => r.category === 'Pagamento');
const expenses = rows.filter(r => r.category !== 'Pagamento');
const nonzero = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== 0));

/** Remonta a despesa: com um pagante só (o único com saldo positivo), a parte de cada um sai do saldo. */
function rebuild(r: Row) {
  const pos = people.filter(p => r.nets[p] > 0);
  if (pos.length !== 1) return null;
  const payer = pos[0];
  const shares = people
    .map(p => ({ id: p, amount: p === payer ? r.cost - r.nets[p] : -r.nets[p] }))
    .filter(s => s.amount > 0);
  return { payer, shares };
}

describe('viagem exportada do Splitwise', () => {
  it('o arquivo foi lido inteiro', () => {
    expect(people).toHaveLength(17);
    expect(expenses).toHaveLength(33);
    expect(payments).toHaveLength(16);
  });

  it('cada despesa remontada dá o mesmo saldo por pessoa que o Splitwise', () => {
    const skipped: string[] = [];
    for (const r of expenses) {
      const x = rebuild(r);
      if (!x) { skipped.push(r.desc); continue; }
      expect(x.shares.reduce((a, s) => a + s.amount, 0), r.desc).toBe(r.cost);
      const e = expenseEffect([{ id: x.payer, amount: r.cost }], x.shares);
      expect(e.net, r.desc).toEqual(nonzero(r.nets));
    }
    // Todas as despesas desta viagem tiveram um pagante só
    expect(skipped).toEqual([]);
  });

  it('divisões iguais: o GagSplit chega aos mesmos valores (centavo que sobra pode ir para outra pessoa)', () => {
    let equal = 0, samePeople = 0;
    const differ: string[] = [];
    for (const r of expenses) {
      const x = rebuild(r)!;
      const amounts = x.shares.map(s => s.amount);
      if (Math.max(...amounts) - Math.min(...amounts) > 1) continue; // não foi divisão igual
      equal++;
      const spec: SplitSpec = { mode: 'equal', entries: x.shares.map(s => ({ id: s.id, value: 1 })) };
      const ours = computeShares(r.cost, spec);
      if (!ours.ok) throw new Error(ours.error);
      // Mesmos valores (o conjunto de partes é idêntico)...
      expect([...ours.shares.map(s => s.amount)].sort(), r.desc).toEqual([...amounts].sort());
      // ...mas quem fica com o centavo a mais depende do critério de cada app
      const same = ours.shares.every(s => s.amount === x.shares.find(y => y.id === s.id)!.amount);
      if (same) samePeople++; else differ.push(r.desc);
    }
    console.log(`divisões iguais: ${equal}; centavo a mais com as mesmas pessoas: ${samePeople}; diferente: ${differ.length} (${differ.join(', ')})`);
    expect(equal).toBeGreaterThan(0);
  });

  it('pagamentos registrados dão o mesmo saldo', () => {
    for (const r of payments) {
      const from = people.find(p => r.nets[p] > 0)!;
      const to = people.find(p => r.nets[p] < 0)!;
      expect(settlementEffect(from, to, r.cost).net, r.desc).toEqual(nonzero(r.nets));
    }
  });

  it('somando tudo, o saldo final bate com o "Saldo total" do Splitwise (todo mundo quite)', () => {
    let acc: Effect = { net: {}, pairs: {} };
    for (const r of expenses) {
      const x = rebuild(r)!;
      acc = addEffect(acc, expenseEffect([{ id: x.payer, amount: r.cost }], x.shares));
    }
    const beforePayments = { ...acc.net };
    for (const r of payments) {
      const from = people.find(p => r.nets[p] > 0)!, to = people.find(p => r.nets[p] < 0)!;
      acc = addEffect(acc, settlementEffect(from, to, r.cost));
    }
    expect(acc.net).toEqual(nonzero(total.nets));
    expect(acc.net).toEqual({});

    // Antes dos pagamentos: a sugestão simplificada do GagSplit zera todo mundo com no máximo n-1 Pix
    const plan = simplifyDebts(beforePayments);
    const after = { ...beforePayments };
    for (const t of plan) { after[t.from] += t.amount; after[t.to] -= t.amount; }
    expect(nonzero(after)).toEqual({});
    const owing = Object.values(beforePayments).filter(v => v !== 0).length;
    expect(plan.length).toBeLessThanOrEqual(owing - 1);
    console.log(`antes dos acertos: ${owing} pessoas com saldo; GagSplit sugere ${plan.length} Pix; no Splitwise foram ${payments.length} pagamentos`);
  });
});
