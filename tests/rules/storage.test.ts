// Regras do Storage (comprovantes). Elas consultam o Firestore (quem vê a despesa), então os dois emuladores rodam juntos.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-gagsplit',
    firestore: { rules: readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf8') },
    storage: { rules: readFileSync(resolve(__dirname, '../../storage.rules'), 'utf8') },
  });
});
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async c => {
    const db = c.firestore();
    await setDoc(doc(db, 'groups/g1'), { memberIds: ['ana', 'bia'], pastIds: ['cris'], members: {}, status: 'active' });
    await setDoc(doc(db, 'expenses/e1'), { groupId: 'g1', involved: ['ana', 'bia'] });
    await setDoc(doc(db, 'expenses/e2'), { groupId: null, involved: ['ana', 'duda'] });
  });
});

const st = (uid: string, verified = true) => env.authenticatedContext(uid, { email: `${uid}@ex.com`, email_verified: verified }).storage();
const FILE = 'AbCdEfGhIjKlMnOpQrSt';
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const put = (uid: string, path: string, opts: { type?: string; by?: string; data?: Uint8Array } = {}) =>
  uploadBytes(ref(st(uid), path), opts.data ?? jpg, { contentType: opts.type ?? 'image/jpeg', customMetadata: { by: opts.by ?? uid } });

describe('comprovantes no Storage', () => {
  it('quem vê a despesa envia; estranha e conta sem e-mail confirmado não', async () => {
    await assertSucceeds(put('bia', `receipts/e1/${FILE}.jpg`));
    await assertFails(put('estranha', `receipts/e1/${FILE}.jpg`));
    await assertFails(uploadBytes(ref(st('ana', false), `receipts/e1/${FILE}.jpg`), jpg, { contentType: 'image/jpeg', customMetadata: { by: 'ana' } }));
  });

  it('fora de squad: só quem está na despesa', async () => {
    await assertSucceeds(put('duda', `receipts/e2/${FILE}.jpg`));
    await assertFails(put('bia', `receipts/e2/${FILE}.jpg`));
  });

  it('formato: nome, tipo, tamanho e dono do arquivo', async () => {
    await assertFails(put('ana', 'receipts/e1/qualquer.jpg'));                               // nome fora do padrão
    await assertFails(put('ana', `receipts/e1/${FILE}.exe`, { type: 'application/x-msdownload' }));
    await assertFails(put('ana', `receipts/e1/${FILE}.jpg`, { type: 'text/html' }));        // tipo não permitido
    await assertFails(put('ana', `receipts/e1/${FILE}.jpg`, { by: 'bia' }));                // em nome de outra pessoa
    await assertFails(put('ana', `receipts/e1/${FILE}.pdf`, { type: 'application/pdf', data: new Uint8Array(10 * 1024 * 1024 + 1) }));
    await assertSucceeds(put('ana', `receipts/e1/${FILE}.pdf`, { type: 'application/pdf' }));
    await assertFails(put('ana', `outra-pasta/${FILE}.jpg`));
  });

  it('leitura: participantes e quem é (ou foi) do squad; estranha não', async () => {
    await env.withSecurityRulesDisabled(async c => {
      await uploadBytes(ref(c.storage(), `receipts/e1/${FILE}.jpg`), jpg, { contentType: 'image/jpeg', customMetadata: { by: 'bia' } });
    });
    await assertSucceeds(getBytes(ref(st('ana'), `receipts/e1/${FILE}.jpg`)));
    await assertSucceeds(getBytes(ref(st('cris'), `receipts/e1/${FILE}.jpg`)));
    await assertFails(getBytes(ref(st('estranha'), `receipts/e1/${FILE}.jpg`)));
  });

  it('apagar: só quem enviou', async () => {
    await env.withSecurityRulesDisabled(async c => {
      await uploadBytes(ref(c.storage(), `receipts/e1/${FILE}.jpg`), jpg, { contentType: 'image/jpeg', customMetadata: { by: 'bia' } });
    });
    await assertFails(deleteObject(ref(st('ana'), `receipts/e1/${FILE}.jpg`)));
    await assertSucceeds(deleteObject(ref(st('bia'), `receipts/e1/${FILE}.jpg`)));
  });
});

describe('fotos de perfil no Storage', () => {
  it('só a própria pessoa envia, com nome, tipo e tamanho certos', async () => {
    await assertSucceeds(put('ana', `avatars/ana/${FILE}.jpg`));
    await assertSucceeds(put('ana', `avatars/ana/${FILE}.webp`, { type: 'image/webp' }));
    await assertFails(put('bia', `avatars/ana/${FILE}.jpg`));                                // na pasta de outra pessoa
    await assertFails(uploadBytes(ref(st('ana', false), `avatars/ana/${FILE}.jpg`), jpg, { contentType: 'image/jpeg' }));
    await assertFails(put('ana', `avatars/ana/foto.jpg`));                                     // nome fora do padrão
    await assertFails(put('ana', `avatars/ana/${FILE}.jpg`, { type: 'image/svg+xml' }));      // SVG pode ter script
    await assertFails(put('ana', `avatars/ana/${FILE}.jpg`, { data: new Uint8Array(2 * 1024 * 1024 + 1) }));
  });

  it('quem está logado vê; só a dona apaga', async () => {
    await env.withSecurityRulesDisabled(async c => {
      await uploadBytes(ref(c.storage(), `avatars/ana/${FILE}.jpg`), jpg, { contentType: 'image/jpeg' });
    });
    await assertSucceeds(getBytes(ref(st('bia'), `avatars/ana/${FILE}.jpg`)));
    await assertFails(getBytes(ref(env.unauthenticatedContext().storage(), `avatars/ana/${FILE}.jpg`)));
    await assertFails(deleteObject(ref(st('bia'), `avatars/ana/${FILE}.jpg`)));
    await assertSucceeds(deleteObject(ref(st('ana'), `avatars/ana/${FILE}.jpg`)));
  });
});
