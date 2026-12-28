// Caso 17: permissões entre usuários e squads (amizades, squads, despesas, saldos).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-gagsplit',
    firestore: { rules: readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf8') },
  });
});
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

const as = (uid: string) => env.authenticatedContext(uid, { email: `${uid}@ex.com`, email_verified: true }).firestore();
const seed = (path: string, data: Record<string, unknown>) =>
  env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), path), data); });

const member = (name: string, role = 'member', kind = 'user', active = true) => ({ name, photo: '', kind, role, active });
const group = (extra: Record<string, unknown> = {}) => ({
  name: 'Viagem', description: '', type: 'trip', currency: 'BRL', createdBy: 'ana',
  memberIds: ['ana', 'bia'], pastIds: ['cris'],
  members: { ana: member('Ana', 'admin'), bia: member('Bia'), cris: member('Cris', 'member', 'user', false), g_semconta000001: member('Duda', 'member', 'ghost') },
  status: 'active', simplify: true, ...extra,
});
const expense = (extra: Record<string, unknown> = {}) => ({
  groupId: 'g1', description: 'Mercado', amount: 9000, currency: 'BRL', date: '2026-12-11',
  payers: [{ id: 'ana', amount: 9000 }], split: { mode: 'equal', entries: [{ id: 'ana', value: 1 }, { id: 'bia', value: 1 }] },
  shares: [{ id: 'ana', amount: 4500 }, { id: 'bia', amount: 4500 }], involved: ['ana', 'bia'], notes: '', deleted: false,
  createdBy: 'ana', createdAt: serverTimestamp(), updatedBy: 'ana', updatedAt: serverTimestamp(), rev: 1, status: 'pending', ...extra,
});

describe('amizades', () => {
  it('pedido, aceite nos dois lados e desfazer', async () => {
    const ana = as('ana'), bia = as('bia');
    await assertSucceeds(setDoc(doc(ana, 'friendRequests/ana_bia'), { from: 'ana', to: 'bia', fromName: 'Ana', fromPhoto: '', at: serverTimestamp() }));
    await assertSucceeds(getDoc(doc(bia, 'friendRequests/ana_bia')));
    await assertFails(getDoc(doc(as('cris'), 'friendRequests/ana_bia')));
    const b = writeBatch(bia);
    b.set(doc(bia, 'users/bia/friends/ana'), { name: 'Ana', photo: '', since: serverTimestamp() });
    b.set(doc(bia, 'users/ana/friends/bia'), { name: 'Bia', photo: '', since: serverTimestamp() });
    b.delete(doc(bia, 'friendRequests/ana_bia'));
    await assertSucceeds(b.commit());
    await assertSucceeds(deleteDoc(doc(ana, 'users/bia/friends/ana')));
  });
  it('ninguém vira amiga de outra pessoa sem pedido aceito', async () => {
    await assertFails(setDoc(doc(as('ana'), 'users/ana/friends/bia'), { name: 'Bia', photo: '', since: serverTimestamp() }));
    await assertFails(setDoc(doc(as('ana'), 'users/bia/friends/ana'), { name: 'Ana', photo: '', since: serverTimestamp() }));
  });
  it('pedido em nome de outra pessoa é recusado', async () => {
    await assertFails(setDoc(doc(as('cris'), 'friendRequests/ana_bia'), { from: 'ana', to: 'bia', fromName: 'Ana', fromPhoto: '', at: serverTimestamp() }));
  });
  it('busca de perfil só com limite 1', async () => {
    await seed('profiles/bia', { name: 'Bia', photo: '', emailHash: 'b'.repeat(64) });
    await assertSucceeds(getDocs(query(collection(as('ana'), 'profiles'), where('emailHash', '==', 'b'.repeat(64)), limit(1))));
    await assertFails(getDocs(query(collection(as('ana'), 'profiles'), limit(50))));
  });
});

describe('squads', () => {
  it('quem cria vira admin e única integrante', async () => {
    const ana = as('ana');
    await assertSucceeds(setDoc(doc(ana, 'groups/novo'), {
      name: 'Casa', description: '', type: 'home', currency: 'BRL', createdBy: 'ana', memberIds: ['ana'], pastIds: [],
      members: { ana: member('Ana', 'admin') }, status: 'active', simplify: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
    await assertFails(setDoc(doc(ana, 'groups/outro'), {
      name: 'Casa', description: '', type: 'home', currency: 'BRL', createdBy: 'ana', memberIds: ['ana', 'bia'], pastIds: [],
      members: { ana: member('Ana', 'admin'), bia: member('Bia') }, status: 'active', simplify: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
  });
  it('membros e ex-membros leem; estranhos não', async () => {
    await seed('groups/g1', group());
    await assertSucceeds(getDoc(doc(as('bia'), 'groups/g1')));
    await assertSucceeds(getDoc(doc(as('cris'), 'groups/g1')));
    await assertFails(getDoc(doc(as('estranha'), 'groups/g1')));
  });
  it('só admin edita, e nunca a lista de membros pelo app', async () => {
    await seed('groups/g1', group());
    await assertSucceeds(updateDoc(doc(as('ana'), 'groups/g1'), { name: 'Viagem 2027', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('bia'), 'groups/g1'), { name: 'Golpe', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('ana'), 'groups/g1'), { memberIds: ['ana', 'bia', 'estranha'], updatedAt: serverTimestamp() }));
  });
  it('saldos: só leitura, e só para quem é do squad ou do par', async () => {
    await seed('groups/g1', group());
    await seed('groupBalances/g1', { byCurrency: {} });
    await seed('pairBalances/ana_bia', { ids: ['ana', 'bia'], byCurrency: { BRL: 100 } });
    await assertSucceeds(getDoc(doc(as('bia'), 'groupBalances/g1')));
    await assertFails(getDoc(doc(as('estranha'), 'groupBalances/g1')));
    await assertFails(setDoc(doc(as('ana'), 'groupBalances/g1'), { byCurrency: { BRL: { net: { ana: 999999 }, pairs: {} } } }));
    await assertSucceeds(getDoc(doc(as('ana'), 'pairBalances/ana_bia')));
    await assertFails(getDoc(doc(as('cris'), 'pairBalances/ana_bia')));
    await assertFails(setDoc(doc(as('ana'), 'pairBalances/ana_bia'), { ids: ['ana', 'bia'], byCurrency: { BRL: 999999 } }));
  });
});

describe('despesas', () => {
  beforeEach(async () => { await seed('groups/g1', group()); });

  it('membro lança despesa pendente no squad', async () => {
    await assertSucceeds(setDoc(doc(as('ana'), 'expenses/e1'), expense()));
  });
  it('recusa: quem não é membro, ex-membro, status já postado, participante de fora', async () => {
    await assertFails(setDoc(doc(as('estranha'), 'expenses/e1'), expense({ createdBy: 'estranha', updatedBy: 'estranha' })));
    await assertFails(setDoc(doc(as('cris'), 'expenses/e1'), expense({ createdBy: 'cris', updatedBy: 'cris' })));
    await assertFails(setDoc(doc(as('ana'), 'expenses/e1'), expense({ status: 'posted' })));
    await assertFails(setDoc(doc(as('ana'), 'expenses/e1'), expense({ involved: ['ana', 'estranha'] })));
    await assertFails(setDoc(doc(as('ana'), 'expenses/e1'), expense({ amount: 90.5 })));
    await assertFails(setDoc(doc(as('ana'), 'expenses/e1'), expense({ postedRev: 1 })));
  });
  it('membro sem conta pode participar', async () => {
    await assertSucceeds(setDoc(doc(as('ana'), 'expenses/e1'), expense({ involved: ['ana', 'g_semconta000001'] })));
  });
  it('squad encerrado não recebe despesa nova', async () => {
    await seed('groups/g1', group({ status: 'archived' }));
    await assertFails(setDoc(doc(as('ana'), 'expenses/e1'), expense()));
  });
  it('leitura: participantes e membros (atuais e antigos)', async () => {
    await seed('expenses/e1', { ...expense(), createdAt: null, updatedAt: null });
    await assertSucceeds(getDoc(doc(as('bia'), 'expenses/e1')));
    await assertSucceeds(getDoc(doc(as('cris'), 'expenses/e1')));
    await assertFails(getDoc(doc(as('estranha'), 'expenses/e1')));
  });
  it('edição sobe a revisão de 1 em 1; a segunda edição da mesma versão falha (conflito)', async () => {
    await seed('expenses/e1', { ...expense(), createdAt: null, updatedAt: null, status: 'posted', postedRev: 1 });
    const bia = as('bia');
    const ref = doc(bia, 'expenses/e1');
    await assertSucceeds(updateDoc(ref, { description: 'Feira', rev: 2, status: 'pending', updatedBy: 'bia', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('ana'), 'expenses/e1'), { description: 'Outra', rev: 2, status: 'pending', updatedBy: 'ana', updatedAt: serverTimestamp() }));
  });
  it('o app não mexe nos campos do servidor nem apaga de vez', async () => {
    await seed('expenses/e1', { ...expense(), createdAt: null, updatedAt: null, status: 'posted', postedRev: 1 });
    await assertFails(updateDoc(doc(as('ana'), 'expenses/e1'), { postedRev: 9, rev: 2, status: 'pending', updatedBy: 'ana', updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(as('ana'), 'expenses/e1')));
    await assertSucceeds(updateDoc(doc(as('ana'), 'expenses/e1'), { deleted: true, rev: 2, status: 'pending', updatedBy: 'ana', updatedAt: serverTimestamp() }));
  });
  it('fora de squad: só quem participa grava e lê', async () => {
    const solo = expense({ groupId: null });
    await assertSucceeds(setDoc(doc(as('ana'), 'expenses/e2'), solo));
    await assertFails(setDoc(doc(as('cris'), 'expenses/e3'), expense({ groupId: null, createdBy: 'cris', updatedBy: 'cris' })));
    await assertFails(getDoc(doc(as('cris'), 'expenses/e2')));
  });
  it('aceite: ninguém grava consents pelo app, e a lista do que falta aceitar funciona', async () => {
    const consents = { bia: { state: 'waiting', key: 'BRL' } }, ok = { bia: { state: 'accepted', key: 'BRL' } };
    await assertFails(setDoc(doc(as('ana'), 'expenses/e2'), expense({ groupId: null, consents: ok })));
    await seed('expenses/e1', { ...expense({ groupId: null }), createdAt: null, updatedAt: null, status: 'awaiting', consents });
    await assertFails(updateDoc(doc(as('bia'), 'expenses/e1'), { consents: ok, rev: 2, status: 'pending', updatedBy: 'bia', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('ana'), 'expenses/e1'), { status: 'posted' }));
    await assertSucceeds(updateDoc(doc(as('ana'), 'expenses/e1'), { description: 'Feira', rev: 2, status: 'pending', updatedBy: 'ana', updatedAt: serverTimestamp() }));
    await assertSucceeds(getDocs(query(collection(as('bia'), 'expenses'), where('involved', 'array-contains', 'bia'), where('status', '==', 'awaiting'))));
  });
  it('consulta por squad funciona para membros', async () => {
    await seed('expenses/e1', { ...expense(), createdAt: null, updatedAt: null });
    await assertSucceeds(getDocs(query(collection(as('bia'), 'expenses'), where('groupId', '==', 'g1'))));
    await assertFails(getDocs(query(collection(as('estranha'), 'expenses'), where('groupId', '==', 'g1'))));
  });
  it('pagamentos: valem em squad encerrado; despesa comum não; o tipo não muda numa edição', async () => {
    const payment = expense({
      kind: 'payment', description: 'Pagamento', amount: 4500, payers: [{ id: 'bia', amount: 4500 }],
      split: { mode: 'exact', entries: [{ id: 'ana', value: 4500 }] }, shares: [{ id: 'ana', amount: 4500 }],
      involved: ['bia', 'ana'], createdBy: 'bia', updatedBy: 'bia',
    });
    await seed('groups/g1', group({ status: 'archived' }));
    await assertSucceeds(setDoc(doc(as('bia'), 'expenses/p1'), payment));
    await assertFails(setDoc(doc(as('bia'), 'expenses/p2'), { ...payment, kind: 'outro' }));
    await assertFails(setDoc(doc(as('ana'), 'expenses/e1'), expense()));
    await seed('expenses/p3', { ...payment, createdAt: null, updatedAt: null, status: 'posted', postedRev: 1 });
    await assertFails(updateDoc(doc(as('bia'), 'expenses/p3'), { kind: 'expense', rev: 2, status: 'pending', updatedBy: 'bia', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('bia'), 'expenses/p3'), { deleted: true, rev: 2, status: 'pending', updatedBy: 'bia', updatedAt: serverTimestamp() }));
  });
  it('comentários: quem vê comenta e apaga só os seus; ninguém edita', async () => {
    await seed('expenses/e1', { ...expense(), createdAt: null, updatedAt: null });
    const c = { by: 'bia', text: 'Valeu, amiga!', at: serverTimestamp() };
    await assertSucceeds(setDoc(doc(as('bia'), 'expenses/e1/comments/c1'), c));
    await assertSucceeds(getDoc(doc(as('cris'), 'expenses/e1/comments/c1'))); // ex-membro ainda lê o histórico
    await assertFails(setDoc(doc(as('estranha'), 'expenses/e1/comments/c2'), { ...c, by: 'estranha' }));
    await assertFails(setDoc(doc(as('ana'), 'expenses/e1/comments/c3'), c)); // em nome de outra pessoa
    await assertFails(setDoc(doc(as('bia'), 'expenses/e1/comments/c4'), { ...c, text: 'x'.repeat(501) }));
    await assertFails(updateDoc(doc(as('bia'), 'expenses/e1/comments/c1'), { text: 'editado' }));
    await assertFails(deleteDoc(doc(as('ana'), 'expenses/e1/comments/c1')));
    await assertSucceeds(deleteDoc(doc(as('bia'), 'expenses/e1/comments/c1')));
  });
  it('notificações: só a dona lê e marca como lida; o app não cria', async () => {
    await seed('users/ana/notifications/n1', { type: 'expense', title: 'x', body: '', link: '/', read: false, at: null });
    await assertSucceeds(getDoc(doc(as('ana'), 'users/ana/notifications/n1')));
    await assertFails(getDoc(doc(as('bia'), 'users/ana/notifications/n1')));
    await assertSucceeds(updateDoc(doc(as('ana'), 'users/ana/notifications/n1'), { read: true }));
    await assertFails(updateDoc(doc(as('ana'), 'users/ana/notifications/n1'), { title: 'outro' }));
    await assertFails(setDoc(doc(as('bia'), 'users/ana/notifications/n2'), { type: 'x', title: 'spam', body: '', link: '/', read: false, at: null }));
    await assertSucceeds(deleteDoc(doc(as('ana'), 'users/ana/notifications/n1')));
  });
  it('repetições: o app não cria parcela nem muda o vínculo; quem está no squad lê; ninguém grava', async () => {
    await assertFails(setDoc(doc(as('ana'), 'expenses/e1'), expense({ recurrence: { id: 'r1', n: 1, of: 3 } })));
    await seed('expenses/rec_r1_0', { ...expense(), createdAt: null, updatedAt: null, status: 'posted', postedRev: 1, recurrence: { id: 'r1', n: 1, of: 3 } });
    await assertSucceeds(updateDoc(doc(as('bia'), 'expenses/rec_r1_0'), { description: 'Geladeira (1/3)', rev: 2, status: 'pending', updatedBy: 'bia', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('bia'), 'expenses/rec_r1_0'), { recurrence: null, rev: 3, status: 'pending', updatedBy: 'bia', updatedAt: serverTimestamp() }));
    await seed('recurrences/r1', { groupId: 'g1', involved: ['ana', 'bia'], active: true, nextDate: '2027-01-01', createdBy: 'ana' });
    await assertSucceeds(getDoc(doc(as('bia'), 'recurrences/r1')));
    await assertFails(getDoc(doc(as('estranha'), 'recurrences/r1')));
    await assertFails(updateDoc(doc(as('ana'), 'recurrences/r1'), { active: false }));
    await assertFails(setDoc(doc(as('ana'), 'recurrences/r2'), { groupId: 'g1', involved: ['ana'], active: true }));
  });
  it('comprovantes: quem vê a despesa anexa e lê; só quem enviou apaga; ficha bem formada', async () => {
    await seed('expenses/e1', { ...expense(), createdAt: null, updatedAt: null, status: 'posted', postedRev: 1 });
    const ok = { by: 'bia', file: 'AbCdEfGhIjKlMnOpQrSt.jpg', name: 'nota.jpg', type: 'image/jpeg', size: 1200, at: serverTimestamp() };
    await assertSucceeds(setDoc(doc(as('bia'), 'expenses/e1/receipts/AbCdEfGhIjKlMnOpQrSt'), ok));
    await assertFails(setDoc(doc(as('estranha'), 'expenses/e1/receipts/X1cdEfGhIjKlMnOpQrSt'), { ...ok, by: 'estranha', file: 'X1cdEfGhIjKlMnOpQrSt.jpg' }));
    await assertFails(setDoc(doc(as('ana'), 'expenses/e1/receipts/Y1cdEfGhIjKlMnOpQrSt'), { ...ok, file: 'Y1cdEfGhIjKlMnOpQrSt.jpg' })); // em nome da Bia
    await assertFails(setDoc(doc(as('ana'), 'expenses/e1/receipts/Z1cdEfGhIjKlMnOpQrSt'), { ...ok, by: 'ana', file: 'outro.jpg' }));
    await assertFails(setDoc(doc(as('ana'), 'expenses/e1/receipts/W1cdEfGhIjKlMnOpQrSt'), { ...ok, by: 'ana', file: 'W1cdEfGhIjKlMnOpQrSt.exe', type: 'application/x-msdownload' }));
    await assertSucceeds(getDoc(doc(as('cris'), 'expenses/e1/receipts/AbCdEfGhIjKlMnOpQrSt')));
    await assertFails(deleteDoc(doc(as('ana'), 'expenses/e1/receipts/AbCdEfGhIjKlMnOpQrSt')));
    await assertSucceeds(deleteDoc(doc(as('bia'), 'expenses/e1/receipts/AbCdEfGhIjKlMnOpQrSt')));
  });
  it('baixar meus dados: lista os próprios comprovantes e comentários em todas as despesas, e só os próprios', async () => {
    await seed('expenses/e1/receipts/r1', { by: 'bia', file: 'r1.jpg', name: 'a', type: 'image/jpeg', size: 1 });
    await seed('expenses/e1/comments/c1', { by: 'bia', text: 'oi' });
    const bia = as('bia');
    await assertSucceeds(getDocs(query(collectionGroup(bia, 'receipts'), where('by', '==', 'bia'))));
    await assertSucceeds(getDocs(query(collectionGroup(bia, 'comments'), where('by', '==', 'bia'))));
    await assertFails(getDocs(query(collectionGroup(bia, 'receipts'), where('by', '==', 'ana'))));
    await assertFails(getDocs(collectionGroup(bia, 'comments')));
  });
  it('ninguém lê o razão interno', async () => {
    await seed('ledgerCurrent/exp_e1', { rev: 1 });
    await assertFails(getDoc(doc(as('ana'), 'ledgerCurrent/exp_e1')));
  });
});
