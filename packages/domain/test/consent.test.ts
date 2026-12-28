import { describe, expect, it } from 'vitest';
import { awaitsMe, buildExpense, consentIds, expenseEffect, resolveConsents, type Consents } from '../src';

const bill = (ids: string[], amount = 9000, payer = 'ana') => {
  const b = buildExpense({
    groupId: null, description: 'Jantar', amount, currency: 'BRL', date: '2026-12-28', notes: '', deleted: false,
    payers: [{ id: payer, amount }], split: { mode: 'equal', entries: ids.map(id => ({ id, value: 1 })) },
  });
  if (!b.ok) throw new Error(b.error);
  return { currency: 'BRL', involved: b.value.involved, effect: expenseEffect(b.value.payers, b.value.shares) };
};
const friends = new Set(['bia']);
const run = (b: ReturnType<typeof bill>, extra: { updatedBy?: string; consents?: Consents } = {}, applied: ReturnType<typeof bill> | null = null) =>
  resolveConsents({ createdBy: 'ana', updatedBy: 'ana', involved: b.involved, currency: b.currency, ...extra }, b.effect, friends, applied);
const accept = (c: Consents): Consents => Object.fromEntries(Object.entries(c).map(([id, x]) => [id, { ...x, state: 'accepted' as const }]));

describe('aceite de despesa sem squad', () => {
  it('só entre amizades: ninguém precisa aceitar', () => expect(run(bill(['ana', 'bia']))).toEqual({}));
  it('quem não é amizade precisa aceitar', () => expect(consentIds(run(bill(['ana', 'bia', 'cris'])), 'waiting')).toEqual(['cris']));
  it('aceite vale enquanto o valor da pessoa não muda', () => {
    const consents = accept(run(bill(['ana', 'cris'])));
    expect(consentIds(run(bill(['ana', 'cris']), { consents }), 'waiting')).toEqual([]);
    expect(consentIds(run(bill(['ana', 'cris'], 9900), { consents }), 'waiting')).toEqual(['cris']);
  });
  it('mesmo valor, mas devendo a outra pessoa: pergunta de novo', () => {
    const consents = accept(run(bill(['ana', 'bia', 'cris'])));
    expect(consentIds(run(bill(['ana', 'bia', 'cris'], 9000, 'bia'), { consents }), 'waiting')).toEqual(['cris']);
  });
  it('o que já está nos saldos não pede aceite (ex.: amizade desfeita depois)', () =>
    expect(consentIds(run(bill(['ana', 'cris']), {}, bill(['ana', 'cris'])), 'waiting')).toEqual([]));
  it('quem recusou volta a ser perguntado numa versão nova', () => {
    const c = run(bill(['ana', 'cris']));
    expect(consentIds(run(bill(['ana', 'cris']), { consents: { cris: { ...c.cris, state: 'declined' } } }), 'waiting')).toEqual(['cris']);
  });
  it('edição de quem não é amizade: quem criou e as amizades também precisam aceitar o que mudou', () => {
    const old = bill(['ana', 'bia', 'cris']);
    expect(consentIds(run(bill(['ana', 'bia', 'cris'], 90000, 'cris'), { updatedBy: 'cris' }, old), 'waiting')).toEqual(['ana', 'bia']);
    expect(consentIds(run(old, { updatedBy: 'cris' }, old), 'waiting')).toEqual([]);
  });
  it('awaitsMe: só para quem falta responder, numa conta ativa', () => {
    const consents = run(bill(['ana', 'cris']));
    expect(awaitsMe({ status: 'awaiting', deleted: false, consents }, 'cris')).toBe(true);
    expect(awaitsMe({ status: 'awaiting', deleted: false, consents }, 'ana')).toBe(false);
    expect(awaitsMe({ status: 'posted', deleted: true, consents }, 'cris')).toBe(false);
  });
});
