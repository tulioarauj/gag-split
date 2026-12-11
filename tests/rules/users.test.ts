// Permissões entre usuários (caso obrigatório 17, parte da Fase 1: users e profiles).
// Roda no emulador: npm run test:rules
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';

let env: RulesTestEnvironment;
const HASH = 'a'.repeat(64);

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-gagsplit',
    firestore: { rules: readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf8') },
  });
});
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

const verified = (uid: string, email = `${uid}@ex.com`) => env.authenticatedContext(uid, { email, email_verified: true }).firestore();
const userDoc = (uid: string, extra: Record<string, unknown> = {}) => ({
  name: 'Ana', email: `${uid}@ex.com`, photo: '',
  prefs: { currency: 'BRL', locale: 'pt-BR', reducedMotion: false, sharedDevice: false },
  pix: null, termsAt: Timestamp.now(), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra,
});
const profile = (extra: Record<string, unknown> = {}) => ({ name: 'Ana', photo: '', emailHash: HASH, updatedAt: serverTimestamp(), ...extra });

describe('users/{uid}', () => {
  it('a dona cria, lê, altera e apaga o próprio documento', async () => {
    const db = verified('ana');
    await assertSucceeds(setDoc(doc(db, 'users/ana'), userDoc('ana')));
    await assertSucceeds(getDoc(doc(db, 'users/ana')));
    await assertSucceeds(updateDoc(doc(db, 'users/ana'), { name: 'Ana Maria', updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(doc(db, 'users/ana')));
  });

  it('ninguém lê nem grava o documento de outra pessoa', async () => {
    await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), 'users/ana'), { name: 'Ana' }); });
    const bia = verified('bia');
    await assertFails(getDoc(doc(bia, 'users/ana')));
    await assertFails(setDoc(doc(bia, 'users/ana'), userDoc('ana')));
    await assertFails(deleteDoc(doc(bia, 'users/ana')));
  });

  it('sem login ou sem e-mail confirmado não entra', async () => {
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'users/ana')));
    const naoConfirmada = env.authenticatedContext('ana', { email: 'ana@ex.com', email_verified: false }).firestore();
    await assertFails(setDoc(doc(naoConfirmada, 'users/ana'), userDoc('ana')));
  });

  it('recusa campos desconhecidos, e-mail de outra conta e preferências inválidas', async () => {
    const db = verified('ana');
    await assertFails(setDoc(doc(db, 'users/ana'), userDoc('ana', { admin: true })));
    await assertFails(setDoc(doc(db, 'users/ana'), userDoc('ana', { email: 'outra@ex.com' })));
    await assertFails(setDoc(doc(db, 'users/ana'), userDoc('ana', { prefs: { currency: 'reais', locale: 'pt-BR', reducedMotion: false, sharedDevice: false } })));
    await assertFails(setDoc(doc(db, 'users/ana'), userDoc('ana', { name: 'x'.repeat(61) })));
    await assertFails(setDoc(doc(db, 'users/ana'), userDoc('ana', { photo: 'javascript:alert(1)' })));
  });

  it('valida a chave Pix e não deixa mudar a data de criação', async () => {
    const db = verified('ana');
    await assertFails(setDoc(doc(db, 'users/ana'), userDoc('ana', { pix: { type: 'boleto', key: '1' } })));
    await assertSucceeds(setDoc(doc(db, 'users/ana'), userDoc('ana', { pix: { type: 'cpf', key: '52998224725' } })));
    await assertFails(updateDoc(doc(db, 'users/ana'), { createdAt: Timestamp.fromMillis(0), updatedAt: serverTimestamp() }));
  });
});

describe('profiles/{uid}', () => {
  it('qualquer pessoa logada lê um perfil; só a dona grava', async () => {
    const ana = verified('ana');
    await assertSucceeds(setDoc(doc(ana, 'profiles/ana'), profile()));
    await assertSucceeds(getDoc(doc(verified('bia'), 'profiles/ana')));
    await assertFails(setDoc(doc(verified('bia'), 'profiles/ana'), profile({ name: 'Hackeada' })));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'profiles/ana')));
  });

  it('o perfil público não aceita e-mail nem outros campos', async () => {
    const ana = verified('ana');
    await assertFails(setDoc(doc(ana, 'profiles/ana'), profile({ email: 'ana@ex.com' })));
    await assertFails(setDoc(doc(ana, 'profiles/ana'), profile({ emailHash: 'curto' })));
  });

  it('coleções não previstas ficam fechadas', async () => {
    await assertFails(setDoc(doc(verified('ana'), 'qualquer/coisa'), { a: 1 }));
  });
});
