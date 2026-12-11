// Sem internet: a conta lançada fica na fila do aparelho, aparece na lista e sobe sozinha quando a conexão volta.
import { expect, test } from '@playwright/test';
import { newUser } from './helpers';

test('lançar sem internet e sincronizar quando volta', async ({ browser }) => {
  test.setTimeout(300_000);
  const bia = await newUser(browser, 'Bia Lima');
  const { ctx, page: a } = await newUser(browser, 'Ana Souza');

  await a.getByRole('link', { name: 'Squads' }).first().click();
  await a.getByRole('button', { name: 'Criar meu squad' }).click();
  await a.getByLabel('Nome').fill('Casa');
  await a.getByRole('button', { name: 'Criar squad' }).click();
  await expect(a.getByRole('heading', { name: 'Casa' })).toBeVisible();
  await a.getByRole('tab', { name: 'Membros' }).click();
  await a.getByRole('button', { name: 'Adicionar pessoa', exact: true }).click();
  await a.getByLabel('Buscar pessoas com conta por nome, @nick ou e-mail').fill(bia.email);
  await a.getByRole('button', { name: /Bia Lima/ }).click();
  await expect(a.getByText('Bia Lima entrou no squad!')).toBeVisible();

  // Abre o formulário com internet (nos testes o service worker fica desligado, então o código da tela
  // precisa já estar carregado) e só então a conexão cai.
  await a.getByRole('main').getByRole('link', { name: 'Lançar uma conta' }).click();
  await expect(a.getByRole('button', { name: 'Bia Lima', pressed: true })).toBeVisible();
  await ctx.setOffline(true);
  await a.getByLabel('Descrição').fill('Mercado');
  await a.getByLabel('Valor', { exact: true }).fill('60,00');
  await a.locator('form').getByRole('button', { name: 'Lançar uma conta' }).click();

  // Volta para o squad sem recarregar: a conta já aparece e o aviso diz que espera internet
  await expect(a.getByText('Mercado').first()).toBeVisible();
  await expect(a.getByText(/1 alteração esperando internet/)).toBeVisible();
  await expect(a.getByText(/precisa(m)? da sua atenção/)).toHaveCount(0);

  // Bia ainda não vê nada
  const b = bia.page;
  await b.getByRole('link', { name: 'Squads' }).first().click();
  await b.getByRole('link', { name: /Casa/ }).first().click();
  await expect(b.getByRole('region', { name: 'Seu saldo no squad' })).toContainText('Você está em dia neste squad. ✨');

  // A conexão volta: a conta sobe, o servidor processa e o saldo aparece para as duas pessoas
  await ctx.setOffline(false);
  await expect(a.getByText(/esperando internet/)).toHaveCount(0);
  await expect(b.getByRole('region', { name: 'Seu saldo no squad' })).toContainText(/você deve R\$\s?30,00 a Ana Souza/);
  await expect(a.getByText(/precisa(m)? da sua atenção/)).toHaveCount(0);

  await bia.ctx.close();
  await ctx.close();
});
