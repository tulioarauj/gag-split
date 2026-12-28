// Textos e destinatários das notificações dentro do app.
import { describe, expect, it } from 'vitest';
import { buildExpense, buildPayment, type ExpenseDoc } from '@gagsplit/domain';
import { answerNotifs, commentNotifs, consentNotifs, expenseNotifs, joinNotifs } from '../src/notify';

const names: Record<string, string> = { ana: 'Ana', bia: 'Bia', cris: 'Cris', g_tia000000000001: 'Tia' };
const name = (id: string) => names[id] ?? 'Alguém';
function doc(input: ReturnType<typeof buildExpense>, extra: Partial<ExpenseDoc> = {}): ExpenseDoc {
  if (!input.ok) throw new Error(input.error);
  return { ...input.value, createdBy: 'ana', updatedBy: 'ana', rev: 1, status: 'posted', ...extra };
}
const mercado = (extra: Partial<ExpenseDoc> = {}) => doc(buildExpense({
  groupId: 'g1', description: 'Mercado', amount: 9000, currency: 'BRL', date: '2026-12-11', notes: '', deleted: false,
  payers: [{ id: 'ana', amount: 9000 }], split: { mode: 'equal', entries: ['ana', 'bia', 'g_tia000000000001'].map(id => ({ id, value: 1 })) },
}), extra);

describe('notificações de despesa', () => {
  it('lançamento avisa quem participa, menos quem lançou e quem não tem conta', () => {
    const n = expenseNotifs('e1', undefined, mercado(), name, 'Viagem');
    expect(n.map(x => x.to)).toEqual(['bia']);
    expect(n[0].title).toBe('Ana lançou “Mercado”');
    expect(n[0].body).toBe('Viagem · Sua parte: R$ 30,00');
    expect(n[0].link).toBe('/despesa/e1');
    expect(n[0].id).toBe('exp_e1_r1_bia'); // mesmo evento, mesmo id: reentrega não duplica
  });
  it('edição avisa também quem saiu da divisão; exclusão e restauração', () => {
    const before = mercado();
    const after = mercado({ rev: 2, updatedBy: 'bia', involved: ['ana', 'cris'], shares: [{ id: 'ana', amount: 4500 }, { id: 'cris', amount: 4500 }] });
    const n = expenseNotifs('e1', before, after, name, null);
    expect(n.map(x => x.to).sort()).toEqual(['ana', 'cris']);
    expect(n.find(x => x.to === 'ana')!.body).toBe('Fora de squads · Você tem a receber R$ 45,00');
    expect(expenseNotifs('e1', before, mercado({ rev: 2, deleted: true }), name, 'V')[0].title).toBe('Ana excluiu “Mercado”');
    expect(expenseNotifs('e1', mercado({ deleted: true }), mercado({ rev: 3 }), name, 'V')[0].title).toBe('Ana restaurou “Mercado”');
  });
  it('pagamento: texto certo para quem recebe e para quem pagou', () => {
    const p = doc(buildPayment({ groupId: 'g1', from: 'bia', to: 'ana', amount: 3000, currency: 'BRL', date: '2026-12-11' }), { updatedBy: 'bia' });
    expect(expenseNotifs('p1', undefined, p, name, 'V')[0]).toMatchObject({ to: 'ana', type: 'payment', title: 'Bia te pagou R$ 30,00 💸' });
    const byReceiver = { ...p, updatedBy: 'ana' };
    expect(expenseNotifs('p1', undefined, byReceiver, name, 'V')[0].title).toBe('Ana confirmou que recebeu R$ 30,00 de você');
    const reversed = { ...p, rev: 2, deleted: true };
    expect(expenseNotifs('p1', p, reversed, name, 'V')[0].title).toBe('Bia estornou um pagamento de R$ 30,00');
  });
});

describe('aceite de quem não é amizade', () => {
  const consents = { bia: { state: 'accepted' as const, key: 'BRL' } };
  it('pede a resposta com a parte da pessoa', () => {
    expect(consentNotifs('e1', mercado({ groupId: null }), ['bia'], name)).toEqual([expect.objectContaining({
      to: 'bia', id: 'ask_e1_r1_bia', title: 'Ana quer dividir “Mercado” com você', body: 'Sua parte: R$ 30,00 · Só entra nos saldos se você aceitar.',
    })]);
  });
  it('a resposta avisa quem lançou', () => {
    expect(answerNotifs('e1', mercado(), 'bia', false, name)).toEqual([expect.objectContaining({ to: 'ana', title: 'Bia não aceitou dividir “Mercado”' })]);
  });
  it('quando entra depois do aceite, quem aceitou não é avisado de novo; numa edição seguinte, é', () => {
    const e = mercado({ consents });
    expect(expenseNotifs('e1', e, e, name, null)).toEqual([]);
    expect(expenseNotifs('e1', e, mercado({ consents, rev: 2 }), name, null).map(n => n.to)).toEqual(['bia']);
  });
});

describe('notificações de comentário', () => {
  it('avisa quem está na despesa, menos quem comentou, e corta textos longos', () => {
    const n = commentNotifs('e1', 'c1', mercado(), 'bia', 'a'.repeat(200), name);
    expect(n.map(x => x.to)).toEqual(['ana']);
    expect(n[0].title).toBe('Bia comentou em “Mercado”');
    expect(n[0].body.length).toBe(120);
    expect(n[0].body.endsWith('…')).toBe(true);
  });
});

describe('joinNotifs', () => {
  const g = { name: 'Réveillon', members: {
    ana: { role: 'admin', active: true, kind: 'user' }, bia: { role: 'member', active: true, kind: 'user' },
    caio: { role: 'admin', active: false, kind: 'user' }, dani: { role: 'admin', active: true, kind: 'user' },
    g_x: { role: 'admin', active: true, kind: 'ghost' }, win: { role: 'member', active: true, kind: 'user' },
  } };
  const nm = (id: string) => ({ ana: 'Ana', dani: 'Dani', win: 'Windsor' } as Record<string, string>)[id] ?? id;
  it('entrada pelo convite avisa só os admins ativos com conta', () => {
    const n = joinNotifs('g1', g, 'win', 'win', nm, 5);
    expect(n.map(x => x.to).sort()).toEqual(['ana', 'dani']);
    expect(n[0]).toMatchObject({ type: 'squad', title: 'Windsor entrou no squad Réveillon', body: 'Entrou pelo link de convite.', link: '/squads/g1', actor: 'win' });
    expect(new Set(n.map(x => x.id)).size).toBe(2);
  });
  it('quem colocou não recebe aviso; o texto diz quem colocou', () => {
    const n = joinNotifs('g1', g, 'win', 'ana', nm, 5);
    expect(n.map(x => x.to)).toEqual(['dani']);
    expect(n[0].title).toBe('Ana colocou Windsor no squad Réveillon');
  });
  it('assumindo o lugar de quem estava sem conta', () => {
    expect(joinNotifs('g1', g, 'win', 'win', nm, 5, 'Win')[0].body).toBe('Assumiu o lugar de Win.');
  });
  it('admin que entra (retomando) não avisa a si mesmo', () => {
    expect(joinNotifs('g1', g, 'ana', 'ana', nm, 5).map(x => x.to)).toEqual(['dani']);
  });
});
