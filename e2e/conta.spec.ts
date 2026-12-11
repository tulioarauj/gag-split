import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

test('cadastro por e-mail, confirmação e Início com o @nick automático', async ({ page }) => {
  await signUp(page, 'Ana Souza');
  await expect(page.getByText(/Seu @nick é/)).toBeVisible();
  await expect(page.getByText('@anasouza', { exact: false }).first()).toBeVisible();
});
