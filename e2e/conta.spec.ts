import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

test('cadastro por e-mail, confirmação e Início com o @nick automático', async ({ page }) => {
  await signUp(page, 'Ana Souza');
  await expect(page.getByText(/Seu @nick é/)).toBeVisible();
  await expect(page.getByText('@anasouza', { exact: false }).first()).toBeVisible();
});

// PNG 1x1 vermelho
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

test('foto de perfil: envia pelo perfil, aparece no Início e dá para remover', async ({ page }) => {
  await signUp(page, 'Bia Lima');
  await page.goto('/perfil');
  await page.getByRole('button', { name: 'Trocar foto' }).click();
  await expect(page.getByRole('dialog', { name: 'Sua foto' })).toBeVisible();
  // Escolher abre o ajuste no círculo; Esc cancela só o ajuste (a folha "Sua foto" continua aberta)
  const pick = () => page.locator('input[type="file"]').setInputFiles({ name: 'eu.png', mimeType: 'image/png', buffer: PNG });
  await pick();
  const crop = page.getByRole('dialog', { name: 'Ajustar foto' });
  await expect(crop).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(crop).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Sua foto' })).toBeVisible();
  await pick();
  await crop.getByLabel('Zoom', { exact: true }).fill('2');
  await crop.getByRole('button', { name: 'Usar foto' }).click();
  await expect(page.getByText('Foto atualizada.')).toBeVisible();
  const img = page.locator('.profile-head .avatar img');
  await expect(img).toHaveAttribute('src', /\/o\/avatars%2F/);

  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Seu perfil' }).locator('img')).toHaveAttribute('src', /\/o\/avatars%2F/);

  await page.goto('/perfil');
  await page.getByRole('button', { name: 'Trocar foto' }).first().click();
  await page.getByRole('button', { name: 'Remover foto' }).click();
  await expect(page.getByText('Foto removida.')).toBeVisible();
  await expect(img).toHaveCount(0);
});
