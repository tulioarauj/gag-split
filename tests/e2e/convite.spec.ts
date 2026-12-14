// Convite por link: quem ainda não tem conta abre o link, cria a conta, entra no squad e já vê o squad
// (sem precisar fechar e abrir o app).
import { expect, test } from '@playwright/test';
import { newUser, uniqueEmail, verifyEmail } from './helpers';

test('pessoa nova entra no squad pelo link de convite', async ({ browser }) => {
  test.setTimeout(300_000);
  const { page: a } = await newUser(browser, 'Ana Souza');
  await a.getByRole('link', { name: 'Squads' }).first().click();
  await a.getByRole('button', { name: 'Criar meu squad' }).click();
  await a.getByLabel('Nome').fill('Réveillon');
  await a.getByRole('button', { name: 'Criar squad' }).click();
  await expect(a.getByRole('heading', { name: 'Réveillon' })).toBeVisible();
  await a.getByRole('button', { name: 'Convocar as divas' }).click();
  await a.getByRole('button', { name: 'Gerar link de convite' }).click();
  const link = await a.getByLabel('Link de convite').inputValue();
  const path = new URL(link).pathname;

  // Renan abre o link sem conta e cria a conta por e-mail
  const ctx = await browser.newContext();
  const r = await ctx.newPage();
  await r.goto(path);
  await r.getByRole('button', { name: 'Criar conta com e-mail' }).click();
  const email = uniqueEmail('renan');
  await r.getByLabel('Nome').fill('Renan Pinto');
  await r.getByLabel('E-mail').fill(email);
  await r.getByLabel('Senha').fill('senha-forte-123');
  await r.locator('form').getByRole('button', { name: 'Criar conta', exact: true }).last().click();
  await expect(r.getByRole('button', { name: 'Já confirmei' })).toBeVisible();
  await verifyEmail(email);
  await r.getByRole('button', { name: 'Já confirmei' }).click();

  // Depois de confirmar, o app abre o convite que estava aberto
  await r.getByRole('button', { name: 'Entrar no squad' }).click();
  // A tela do convite também tem o nome do squad como título: espera de fato a página do squad
  await expect(r).toHaveURL(/\/squads\//);
  await expect(r.getByRole('heading', { name: 'Réveillon' })).toBeVisible();
  await expect(r.getByText('Squad não encontrado.')).toHaveCount(0);
  await ctx.close();
});

test('confirmou o e-mail e recarregou no meio: o app renova o token e o convite abre', async ({ browser }) => {
  test.setTimeout(300_000);
  const { page: a } = await newUser(browser, 'Ana Souza');
  await a.getByRole('link', { name: 'Squads' }).first().click();
  await a.getByRole('button', { name: 'Criar meu squad' }).click();
  await a.getByLabel('Nome').fill('Carnaval');
  await a.getByRole('button', { name: 'Criar squad' }).click();
  await expect(a.getByRole('heading', { name: 'Carnaval' })).toBeVisible();
  await a.getByRole('button', { name: 'Convocar as divas' }).click();
  await a.getByRole('button', { name: 'Gerar link de convite' }).click();
  const path = new URL(await a.getByLabel('Link de convite').inputValue()).pathname;

  const ctx = await browser.newContext();
  const r = await ctx.newPage();
  await r.goto(path);
  await r.getByRole('button', { name: 'Criar conta com e-mail' }).click();
  const email = uniqueEmail('lu');
  await r.getByLabel('Nome').fill('Lu Alves');
  await r.getByLabel('E-mail').fill(email);
  await r.getByLabel('Senha').fill('senha-forte-123');
  await r.locator('form').getByRole('button', { name: 'Criar conta', exact: true }).last().click();
  await expect(r.getByRole('button', { name: 'Já confirmei' })).toBeVisible();
  await verifyEmail(email);
  // Marca o usuário como confirmado (como o app faz) e recarrega antes de renovar o token
  await r.evaluate(async () => {
    const req = indexedDB.open('firebaseLocalStorageDb');
    await new Promise(res => { req.onsuccess = res; });
    const db = req.result, tx = db.transaction('firebaseLocalStorage', 'readwrite'), st = tx.objectStore('firebaseLocalStorage');
    const all: { fbase_key: string; value: { emailVerified?: boolean } }[] = await new Promise(res => { const g = st.getAll(); g.onsuccess = () => res(g.result); });
    for (const it of all) if (it.fbase_key.startsWith('firebase:authUser:')) { it.value.emailVerified = true; st.put(it); }
    await new Promise(res => { tx.oncomplete = res; });
  });
  await r.reload();
  await r.getByRole('button', { name: 'Entrar no squad' }).click();
  // A tela do convite também tem o nome do squad como título: espera de fato a página do squad
  await expect(r).toHaveURL(/\/squads\//);
  await expect(r.getByRole('heading', { name: 'Carnaval' })).toBeVisible();
  await ctx.close();
});

test('confirmou o e-mail em outra aba e abriu o app pelo início: volta ao convite; a admin recebe o aviso', async ({ browser }) => {
  test.setTimeout(300_000);
  const { page: a } = await newUser(browser, 'Ana Souza');
  await a.getByRole('link', { name: 'Squads' }).first().click();
  await a.getByRole('button', { name: 'Criar meu squad' }).click();
  await a.getByLabel('Nome').fill('Réveillon');
  await a.getByRole('button', { name: 'Criar squad' }).click();
  await expect(a.getByRole('heading', { name: 'Réveillon' })).toBeVisible();
  await a.getByRole('button', { name: 'Convocar as divas' }).click();
  await a.getByRole('button', { name: 'Gerar link de convite' }).click();
  const path = new URL(await a.getByLabel('Link de convite').inputValue()).pathname;

  // Windsor abre o link sem conta, cria a conta e fecha a aba antes de confirmar
  const ctx = await browser.newContext();
  const w = await ctx.newPage();
  await w.goto(path);
  await w.getByRole('button', { name: 'Criar conta com e-mail' }).click();
  const email = uniqueEmail('windsor');
  await w.getByLabel('Nome').fill('Windsor Lima');
  await w.getByLabel('E-mail').fill(email);
  await w.getByLabel('Senha').fill('senha-forte-123');
  await w.locator('form').getByRole('button', { name: 'Criar conta', exact: true }).last().click();
  await expect(w.getByRole('button', { name: 'Já confirmei' })).toBeVisible();
  await w.close();
  await verifyEmail(email);

  // Volta pelo início (como pelo ícone do app): o app leva ao convite
  const w2 = await ctx.newPage();
  await w2.goto('/');
  await w2.getByRole('button', { name: 'Entrar no squad' }).click();
  // A tela do convite também tem o nome do squad como título: espera de fato a página do squad
  await expect(w2).toHaveURL(/\/squads\//);
  await expect(w2.getByRole('heading', { name: 'Réveillon' })).toBeVisible();
  await ctx.close();

  // Ana (admin) recebe o aviso
  await a.goto('/atividade');
  await expect(a.getByText('Windsor entrou no squad Réveillon')).toBeVisible({ timeout: 30_000 });
});
