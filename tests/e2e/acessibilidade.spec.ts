// Acessibilidade: axe (WCAG 2.1 A/AA) nas telas principais, deslogado e logado. Falha em problemas moderados, sérios ou críticos.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signUp } from './helpers';

// Com movimento reduzido as janelas abrem sem animação: o axe mede as cores finais, não um quadro do fade.
test.use({ reducedMotion: 'reduce' });

async function scan(page: Page, where: string) {
  // meta-viewport: o zoom fica bloqueado por decisão do produto (o gesto da palma para screenshot no Android
  // dava zoom sem querer). As fontes têm tamanho legível e os campos usam 16px.
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).disableRules(['meta-viewport']).analyze();
  const bad = r.violations.filter(v => v.impact !== 'minor');
  const report = bad.map(v => `${where} · ${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 5).map(n => n.target.join(' ')).join('\n  ')}`);
  for (const v of r.violations.filter(x => !bad.includes(x))) console.log(`${where} · ${v.id} (${v.impact}): ${v.help}`);
  expect(report, report.join('\n')).toEqual([]);
}

test('telas sem conta', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Entrar com Google' })).toBeVisible();
  await scan(page, 'entrada');
  await page.getByRole('button', { name: 'Criar conta com e-mail' }).click();
  await scan(page, 'criar conta');
  for (const p of ['/privacidade.html', '/termos.html']) {
    await page.goto(p);
    await scan(page, p);
  }
});

test('telas principais logado', async ({ page }) => {
  test.setTimeout(300_000);
  await signUp(page, 'Ana Souza');
  await scan(page, 'início');

  await page.goto('/squads');
  await page.getByRole('button', { name: 'Criar meu squad' }).click();
  await scan(page, 'criar squad');
  await page.getByLabel('Nome').fill('Casa');
  await page.getByRole('button', { name: 'Criar squad' }).click();
  await expect(page.getByRole('heading', { name: 'Casa' })).toBeVisible();
  await scan(page, 'squad');
  for (const t of ['Saldos', 'Membros']) {
    await page.getByRole('tab', { name: t }).click();
    await scan(page, 'squad · ' + t);
  }
  await page.getByRole('main').getByRole('link', { name: 'Lançar uma conta' }).click();
  await expect(page.getByLabel('Descrição')).toBeVisible();
  await scan(page, 'lançar');

  for (const [path, check] of [
    ['/squads', 'Criar meu squad'], ['/amigas', null], ['/perfil', null], ['/buscar', null],
    ['/relatorios', null], ['/atividade', null], ['/sincronizacao', null],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('main')).toBeVisible();
    if (check) await expect(page.getByRole('button', { name: check })).toBeVisible();
    else await page.waitForTimeout(1500);
    await expect(page.locator('.spinner')).toHaveCount(0);
    await scan(page, path);
  }

  // Ajustar foto: diálogo próprio, por cima da folha "Sua foto"
  await page.goto('/perfil');
  await page.getByRole('button', { name: 'Trocar foto' }).first().click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'eu.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64'),
  });
  await expect(page.getByRole('dialog', { name: 'Ajustar foto' })).toBeVisible();
  await scan(page, 'ajustar foto');
});
