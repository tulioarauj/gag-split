// Ajudantes dos testes: criar conta, confirmar e-mail pelo emulador do Auth e esperar o app.
import { expect, type Browser, type Page } from '@playwright/test';

const AUTH = 'http://127.0.0.1:9099';
const PROJECT = 'demo-gagsplit';

/** Confirma o e-mail usando o link que o emulador do Auth guarda. */
export async function verifyEmail(email: string) {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`);
    const { oobCodes = [] } = await r.json() as { oobCodes?: { email: string; requestType: string; oobLink: string }[] };
    const code = oobCodes.reverse().find(c => c.email === email && c.requestType === 'VERIFY_EMAIL');
    if (code) { await fetch(code.oobLink); return; }
    await new Promise(res => setTimeout(res, 250));
  }
  throw new Error('sem link de confirmação para ' + email);
}

let seq = 0;
export const uniqueEmail = (who: string) => `${who}.${Date.now()}${++seq}@exemplo.com`;

/** Cria a conta por e-mail, confirma e espera o Início. */
export async function signUp(page: Page, name: string, email = uniqueEmail(name.split(' ')[0].toLowerCase())) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Criar conta com e-mail' }).click();
  await page.getByLabel('Nome').fill(name);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill('senha-forte-123');
  await page.locator('form').getByRole('button', { name: 'Criar conta', exact: true }).last().click();
  await expect(page.getByRole('button', { name: 'Já confirmei' })).toBeVisible();
  await verifyEmail(email);
  await page.getByRole('button', { name: 'Já confirmei' }).click();
  await expect(page.getByRole('heading', { name: 'Seu império financeiro.' })).toBeVisible();
  return email;
}

export async function newUser(browser: Browser, name: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const email = await signUp(page, name);
  return { ctx, page, email };
}
