// Permissões entre usuários (caso obrigatório 17, parte da Fase 1: users e profiles).
// Roda no emulador: npm run test:rules
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch } from 'firebase/firestore';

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
    await assertFails(setDoc(doc(db, 'users/ana'), userDoc('ana', { photo: 'http://exemplo.com/a.jpg' })));
    await assertSucceeds(setDoc(doc(db, 'users/ana'), userDoc('ana', { photo: 'https://firebasestorage.googleapis.com/v0/b/x/o/avatars%2Fana%2Fa.jpg?alt=media&token=t' })));
  });

  it('a foto do Google só entra na criação; depois não volta por cima da escolhida', async () => {
    const db = verified('ana'), G = 'https://lh3.googleusercontent.com/a/abc=s96-c', S = 'https://firebasestorage.googleapis.com/v0/b/x/o/avatars%2Fana%2Fa.jpg?alt=media&token=t';
    await assertSucceeds(setDoc(doc(db, 'users/ana'), userDoc('ana', { photo: G })));
    await assertSucceeds(updateDoc(doc(db, 'users/ana'), { name: 'Ana Maria', updatedAt: serverTimestamp() })); // mantém a do Google
    await assertSucceeds(updateDoc(doc(db, 'users/ana'), { photo: S, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'users/ana'), { photo: G, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'users/ana'), { photo: G.replace('lh3.googleusercontent', 'LH3.GoogleUserContent'), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db, 'users/ana'), { photo: '', updatedAt: serverTimestamp() }));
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
    await assertSucceeds(setDoc(doc(ana, 'handles/ana'), { uid: 'ana' }));
    await assertSucceeds(setDoc(doc(ana, 'profiles/ana'), profile({ nick: 'ana' })));
    await assertSucceeds(getDoc(doc(verified('bia'), 'profiles/ana')));
    await assertFails(setDoc(doc(verified('bia'), 'profiles/ana'), profile({ name: 'Hackeada', nick: 'ana' })));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'profiles/ana')));
  });

  it('o perfil público não aceita e-mail nem outros campos', async () => {
    const ana = verified('ana');
    await setDoc(doc(ana, 'handles/ana'), { uid: 'ana' });
    await assertFails(setDoc(doc(ana, 'profiles/ana'), profile({ nick: 'ana', email: 'ana@ex.com' })));
    await assertFails(setDoc(doc(ana, 'profiles/ana'), profile({ nick: 'ana', emailHash: 'curto' })));
  });

  it('perfil: a foto do Google não volta por cima da escolhida', async () => {
    const ana = verified('ana'), G = 'https://lh3.googleusercontent.com/a/abc=s96-c', S = 'https://firebasestorage.googleapis.com/v0/b/x/o/avatars%2Fana%2Fa.jpg?alt=media&token=t';
    await setDoc(doc(ana, 'handles/ana'), { uid: 'ana' });
    await assertSucceeds(setDoc(doc(ana, 'profiles/ana'), profile({ nick: 'ana', photo: G })));
    await assertSucceeds(setDoc(doc(ana, 'profiles/ana'), profile({ nick: 'ana', photo: G, name: 'Ana Maria' })));
    await assertSucceeds(setDoc(doc(ana, 'profiles/ana'), profile({ nick: 'ana', photo: S })));
    await assertFails(setDoc(doc(ana, 'profiles/ana'), profile({ nick: 'ana', photo: G })));
  });

  it('@nick é obrigatório no perfil', async () => {
    const ana = verified('ana');
    await setDoc(doc(ana, 'handles/ana'), { uid: 'ana' });
    await assertFails(setDoc(doc(ana, 'profiles/ana'), profile()));
    await assertSucceeds(setDoc(doc(ana, 'profiles/ana'), profile({ nick: 'ana' })));
    await assertFails(updateDoc(doc(ana, 'profiles/ana'), { nick: deleteField(), updatedAt: serverTimestamp() }));
  });

  it('@nick: um dono só, gravado junto com o perfil; troca apaga o antigo', async () => {
    const ana = verified('ana');
    const b = writeBatch(ana);
    b.set(doc(ana, 'handles/ana.s'), { uid: 'ana' });
    b.set(doc(ana, 'profiles/ana'), profile({ nick: 'ana.s', searchKeys: ['an', 'ana'], searchable: true }));
    await assertSucceeds(b.commit());
    // Outra pessoa não pega o mesmo nick, nem apaga o handle da Ana, nem usa nick sem handle próprio
    const bia = verified('bia');
    await assertFails(setDoc(doc(bia, 'handles/ana.s'), { uid: 'bia' }));
    await assertFails(deleteDoc(doc(bia, 'handles/ana.s')));
    await assertFails(setDoc(doc(bia, 'profiles/bia'), profile({ name: 'Bia', nick: 'ana.s' })));
    await assertFails(setDoc(doc(bia, 'handles/X'), { uid: 'bia' })); // fora do formato
    // Troca de nick
    const t = writeBatch(ana);
    t.delete(doc(ana, 'handles/ana.s'));
    t.set(doc(ana, 'handles/anasouza'), { uid: 'ana' });
    t.set(doc(ana, 'profiles/ana'), profile({ nick: 'anasouza', searchKeys: ['an'], searchable: true }));
    await assertSucceeds(t.commit());
  });

  it('busca por nome só acha quem aceita aparecer, com no máximo 10 resultados', async () => {
    await env.withSecurityRulesDisabled(async c => {
      await setDoc(doc(c.firestore(), 'profiles/ana'), { name: 'Ana', photo: '', emailHash: HASH, searchKeys: ['an', 'ana'], searchable: true });
    });
    const bia = verified('bia');
    const col = collection(bia, 'profiles');
    await assertSucceeds(getDocs(query(col, where('searchable', '==', true), where('searchKeys', 'array-contains', 'an'), limit(10))));
    await assertFails(getDocs(query(col, where('searchKeys', 'array-contains', 'an'), limit(10)))); // sem searchable == true
    await assertFails(getDocs(query(col, where('searchable', '==', true), limit(50))));
    await assertSucceeds(getDocs(query(col, where('emailHash', '==', HASH), limit(1))));
  });

  it('aparelhos com push: só a dona grava e lê; formato conferido', async () => {
    const ana = verified('ana');
    const dev = { token: 'tok-123', label: 'Chrome no Android', at: serverTimestamp() };
    await assertSucceeds(setDoc(doc(ana, 'users/ana/devices/d1'), dev));
    await assertSucceeds(getDoc(doc(ana, 'users/ana/devices/d1')));
    await assertFails(getDoc(doc(verified('bia'), 'users/ana/devices/d1')));
    await assertFails(setDoc(doc(verified('bia'), 'users/ana/devices/d2'), dev));
    await assertFails(setDoc(doc(ana, 'users/ana/devices/d3'), { ...dev, extra: true }));
    await assertFails(setDoc(doc(ana, 'users/ana/devices/d4'), { ...dev, token: '' }));
    await assertSucceeds(deleteDoc(doc(ana, 'users/ana/devices/d1')));
  });

  it('coleções não previstas ficam fechadas', async () => {
    await assertFails(setDoc(doc(verified('ana'), 'qualquer/coisa'), { a: 1 }));
  });
});
