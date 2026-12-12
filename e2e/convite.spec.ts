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

  // Volta para o convite (se o app não tiver voltado sozinho) e entra
  if (!(await r.getByRole('button', { name: 'Entrar no squad' }).isVisible().catch(() => false))) await r.goto(path);
  await r.getByRole('button', { name: 'Entrar no squad' }).click();
  await expect(r.getByRole('heading', { name: 'Réveillon' })).toBeVisible();
  await expect(r.getByText('Squad não encontrado.')).toHaveCount(0);
  await ctx.close();
});
