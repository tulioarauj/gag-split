// Fluxo principal com duas contas: squad → pessoa adicionada pela busca → despesa → saldo → pagamento → quite.
import { expect, test } from '@playwright/test';
import { newUser } from './helpers';

test('squad, despesa dividida, saldo e pagamento até ficar quite', async ({ browser }) => {
  test.setTimeout(300_000);
  const bia = await newUser(browser, 'Bia Lima');
  const ana = await newUser(browser, 'Ana Souza');
  const a = ana.page;

  // Ana cria o squad
  await a.getByRole('link', { name: 'Squads' }).first().click();
  await a.getByRole('button', { name: 'Criar meu squad' }).click();
  await a.getByLabel('Nome').fill('Viagem');
  await a.getByRole('button', { name: 'Criar squad' }).click();
  await expect(a.getByRole('heading', { name: 'Viagem' })).toBeVisible();

  // Ana adiciona Bia pela busca (sem precisar ser amizade)
  await a.getByRole('tab', { name: 'Membros' }).click();
  await a.getByRole('button', { name: 'Adicionar pessoa', exact: true }).click();
  await a.getByLabel('Buscar pessoas com conta por nome, @nick ou e-mail').fill(bia.email);
  await a.getByRole('button', { name: /Bia Lima/ }).click();
  await expect(a.getByText('Bia Lima entrou no squad!')).toBeVisible();

  // Ana lança R$ 90,00 dividido igualmente
  await a.getByRole('main').getByRole('link', { name: 'Lançar uma conta' }).click();
  await a.getByLabel('Descrição').fill('Jantar');
  // Campo estilo maquininha: os dígitos entram pela direita, já com os centavos
  const valor = a.getByLabel('Valor', { exact: true });
  await valor.pressSequentially('9');
  await expect(valor).toHaveValue('0,09');
  await valor.pressSequentially('000');
  await expect(valor).toHaveValue('90,00');
  // Bia entrou agora: a divisão da conta nova já a inclui assim que o squad atualiza
  await expect(a.getByRole('button', { name: 'Bia Lima', pressed: true })).toBeVisible();
  await a.locator('form').getByRole('button', { name: 'Lançar uma conta' }).click();
  await a.getByRole('link', { name: 'Squads' }).first().click();
  await a.getByRole('link', { name: /Viagem/ }).first().click();

  const saldoAna = a.getByRole('region', { name: 'Seu saldo no squad' });
  await expect(saldoAna).toContainText('Você tem a receber');
  await expect(saldoAna).toContainText(/Bia Lima te deve R\$\s?45,00/);

  // Período da aba Despesas: squad que não é de viagem abre no mês atual; dá para voltar um mês e ver tudo
  await expect(a.getByRole('button', { name: 'Mês', pressed: true })).toBeVisible();
  await expect(a.locator('.kpi').first()).toContainText(/Gasto no mês\s*R\$\s?90,00/);
  await a.getByRole('button', { name: 'Mês anterior' }).click();
  await expect(a.getByText(/Nenhuma conta em/)).toBeVisible();
  await expect(a.locator('.kpi').first()).toContainText(/R\$\s?0,00/);
  await a.getByRole('button', { name: 'Tudo' }).click();
  await expect(a.locator('.kpi').first()).toContainText(/Gasto do squad\s*R\$\s?90,00/);
  await expect(a.getByText('Jantar')).toBeVisible();

  // Aba Saldos: exporta as contas do squad em CSV, com uma coluna por pessoa e o saldo no fim
  await a.getByRole('tab', { name: 'Saldos' }).click();
  const [csv] = await Promise.all([a.waitForEvent('download'), a.getByRole('button', { name: 'Exportar todas as contas (CSV)' }).click()]);
  expect(csv.suggestedFilename()).toBe('gagsplit-viagem-tudo.csv');
  const lines = (await import('node:fs')).readFileSync(await csv.path(), 'utf8').replace('﻿', '').trim().split('\r\n');
  expect(lines[0]).toBe('Data;Descrição;Tipo;Categoria;Moeda;Valor total;Quem pagou;Ana Souza;Bia Lima;Observações');
  expect(lines[1]).toMatch(/;Jantar;Despesa;.*;BRL;90;Ana Souza;45;-45;$/);
  expect(lines[2]).toBe(';Saldo;;;BRL;;;45;-45;');
  await a.getByRole('tab', { name: 'Despesas' }).click();

  // Bia vê a dívida no squad e registra o pagamento
  const b = bia.page;
  await b.reload();
  await b.getByRole('link', { name: 'Squads' }).first().click();
  await b.getByRole('link', { name: /Viagem/ }).first().click();
  const saldoBia = b.getByRole('region', { name: 'Seu saldo no squad' });
  await expect(saldoBia).toContainText('Você deve');
  await expect(saldoBia).toContainText(/você deve R\$\s?45,00 a Ana Souza/);
  await b.getByRole('button', { name: 'Quitar contas' }).click();
  await b.getByRole('button', { name: /Você paga Ana Souza/ }).click();
  await expect(b.getByLabel('Valor pago')).toHaveValue(/45,00/);
  // A data do pagamento vem preenchida com hoje e pode ser trocada
  await expect(b.getByLabel('Data do pagamento')).not.toHaveValue('');
  await b.getByRole('button', { name: 'Já paguei, registrar' }).click();

  // Bia está no mês atual: o saldo do topo é o do mês (a Ana passou para Tudo e vê o do squad)
  await expect(saldoBia).toContainText(/Você está em dia em \w+ de \d{4}\. ✨/);
  await expect(saldoAna).toContainText('Você está em dia neste squad. ✨');

  // A despesa e o pagamento entraram: nada fica pedindo atenção na fila de sincronização
  await a.waitForTimeout(3000);
  await expect(a.getByText(/precisa(m)? da sua atenção/)).toHaveCount(0);
  await expect(b.getByText(/precisa(m)? da sua atenção/)).toHaveCount(0);
  // Registrar o pagamento fecha tudo e volta para o squad (não fica a lista de pagamentos aberta)
  await expect(b.getByRole('dialog')).toHaveCount(0);

  // Pagamento não é gasto: o squad gastou só o jantar
  await expect(b.locator('.kpi', { hasText: 'Gasto no mês' })).toContainText(/R\$\s?90,00/);

  // Bia troca o nome: o servidor leva a troca (nome e foto vão juntos) para o squad que Ana vê
  await b.getByRole('link', { name: 'Perfil', exact: true }).click();
  await b.getByRole('button', { name: /^Nome/ }).click();
  await b.getByRole('dialog').getByLabel('Nome').fill('Bia Lima Costa');
  await b.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
  await expect(b.getByText('Nome atualizado.')).toBeVisible();
  await a.getByRole('tab', { name: 'Membros' }).click();
  await expect(a.getByText('Bia Lima Costa')).toBeVisible();

  await bia.ctx.close();
  await ana.ctx.close();
});
