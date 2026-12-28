// Despesa sem squad com quem não é amizade: só entra nos saldos depois do aceite.
import { expect, test, type Page } from '@playwright/test';
import { newUser } from './helpers';

const home = (p: Page) => p.getByRole('link', { name: 'Início' }).first().click();

test('dividir com quem não é amizade: aceite, novo aceite na edição e recusa', async ({ browser }) => {
  test.setTimeout(300_000);
  const cris = await newUser(browser, 'Cris Prado');
  const ana = await newUser(browser, 'Ana Souza');
  const a = ana.page, c = cris.page;

  // Ana não tem amizades nem squads e lança R$ 80,00 com Cris
  await a.goto('/lancar');
  await a.getByRole('button', { name: /Sem squad/ }).click();
  await a.getByLabel('Descrição').fill('Pizza');
  await a.getByLabel('Valor', { exact: true }).pressSequentially('8000');
  await a.getByLabel('Buscar pessoas com conta por nome, @nick ou e-mail').fill(cris.email);
  await a.getByRole('button', { name: /Cris Prado/ }).click();
  await expect(a.getByRole('button', { name: 'Cris Prado', pressed: true })).toBeVisible();
  await expect(a.getByText(/Cris Prado não está nas suas amizades e precisa aceitar/)).toBeVisible();
  if (process.env.TELAS) await a.screenshot({ path: 'test-results/telas/lancar-sem-amizade.png', fullPage: true });
  await a.locator('form').getByRole('button', { name: 'Lançar uma conta' }).click();
  await expect(a.getByText(/Falta aceitar: Cris Prado/)).toBeVisible();
  const url = new URL(a.url()).pathname;
  await home(a);
  await expect(a.getByText('Tudo quitado ✨')).toBeVisible();

  // Cris vê no Início, sem saldo ainda, e aceita
  await expect(c.getByRole('region', { name: 'Esperando você aceitar' })).toContainText('Pizza');
  await expect(c.getByText('Tudo quitado ✨')).toBeVisible();
  await c.getByRole('link', { name: /Ana Souza quer dividir com você/ }).click();
  await expect(c.getByRole('heading', { name: 'Ana Souza quer dividir esta conta com você' })).toBeVisible();
  if (process.env.TELAS) await c.screenshot({ path: 'test-results/telas/aceite.png', fullPage: true });
  await c.getByRole('button', { name: 'Aceitar conta' }).click();
  await expect(c.getByRole('button', { name: 'Aceitar conta' })).toHaveCount(0);
  await home(c);
  await expect(c.getByText('No total, você deve')).toBeVisible();
  await expect(c.locator('.hero-balance')).toContainText(/R\$\s?40,00/);
  await expect(a.locator('.hero-balance')).toContainText(/No total, te devem\s*R\$\s?40,00/);
  // A pendência abre a tela de acerto mesmo sem amizade
  await c.getByRole('button', { name: /Ana Souza/ }).click();
  await expect(c.getByRole('button', { name: 'Acertar com Ana' })).toBeVisible();

  // Ana muda o valor: Cris precisa aceitar de novo e, até lá, vale o valor anterior
  await a.goto(url + '/editar');
  const valor = a.getByLabel('Valor', { exact: true });
  await expect(valor).toHaveValue('80,00');
  await valor.pressSequentially('0'); // os dígitos entram pela direita: vira 800,00
  await expect(valor).toHaveValue('800,00');
  await a.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(a.getByText(/até lá vale a versão anterior/)).toBeVisible();
  await home(a);
  await expect(a.locator('.hero-balance')).toContainText(/R\$\s?40,00/);

  // Cris recusa: nada muda nos saldos e Ana fica sabendo
  await c.goto(url);
  await c.getByRole('button', { name: 'Recusar' }).click();
  await expect(c.getByRole('heading', { name: 'Você recusou esta conta' })).toBeVisible();
  await a.goto(url);
  await expect(a.getByText('Cris Prado não aceitou esta conta.')).toBeVisible();

  // Mudou de ideia: aceita e o saldo passa para o valor novo
  await c.getByRole('button', { name: 'Aceitar conta' }).click();
  await home(c);
  await expect(c.locator('.hero-balance')).toContainText(/R\$\s?400,00/);

  await ana.ctx.close();
  await cris.ctx.close();
});
