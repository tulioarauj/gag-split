// Capturas das telas principais em celular, tablet e computador, para revisão visual (não roda no CI).
// Rodar: TELAS=1 npm run test:e2e  → imagens em test-results/telas/
import { expect, test } from '@playwright/test';
import { newUser } from './helpers';

test.skip(!process.env.TELAS, 'só com TELAS=1');

const SIZES = [['celular', 360, 780], ['tablet', 768, 1024], ['computador', 1280, 800]] as const;

test('capturas responsivas', async ({ browser }) => {
  test.setTimeout(600_000);
  const bia = await newUser(browser, 'Bia Lima');
  const { page: a } = await newUser(browser, 'Ana Souza');
  await a.getByRole('link', { name: 'Squads' }).first().click();
  await a.getByRole('button', { name: 'Criar meu squad' }).click();
  await a.getByLabel('Nome').fill('Viagem para Salvador');
  await a.getByRole('button', { name: 'Criar squad' }).click();
  await expect(a.getByRole('heading', { name: 'Viagem para Salvador' })).toBeVisible();
  const squad = a.url();
  await a.getByRole('tab', { name: 'Membros' }).click();
  await a.getByRole('button', { name: 'Adicionar pessoa', exact: true }).click();
  await a.getByLabel('Buscar pessoas com conta por nome, @nick ou e-mail').fill(bia.email);
  await a.getByRole('button', { name: /Bia Lima/ }).click();
  await expect(a.getByText('Bia Lima entrou no squad!')).toBeVisible();
  for (const [d, v] of [['Hotel', '640,00'], ['Jantar no Pelourinho', '186,40'], ['Uber do aeroporto', '58,90']]) {
    await a.getByRole('main').getByRole('link', { name: 'Lançar uma conta' }).click();
    await expect(a.getByRole('button', { name: 'Bia Lima', pressed: true })).toBeVisible();
    await a.getByLabel('Descrição').fill(d);
    await a.getByLabel('Valor', { exact: true }).fill(v);
    await a.locator('form').getByRole('button', { name: 'Lançar uma conta' }).click();
    await expect(a.getByRole('heading', { name: 'Viagem para Salvador' })).toBeVisible();
  }
  await expect(a.getByRole('region', { name: 'Seu saldo no squad' })).toContainText('Você tem a receber');

  const shots: [string, string][] = [
    ['inicio', '/'], ['squads', '/squads'], ['squad', new URL(squad).pathname], ['lancar', '/lancar'],
    ['relatorios', '/relatorios'], ['perfil', '/perfil'], ['amizades', '/amigas'],
  ];
  for (const [label, w, h] of SIZES) {
    await a.setViewportSize({ width: w, height: h });
    for (const [name, path] of shots) {
      await a.goto(path);
      await a.waitForTimeout(1200);
      await a.screenshot({ path: `test-results/telas/${label}-${name}.png`, fullPage: true });
    }
  }
  await bia.ctx.close();
});
