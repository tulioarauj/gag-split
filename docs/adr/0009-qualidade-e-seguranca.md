# 0009: Qualidade, segurança e desempenho (Fase 6)

## Contexto
Até a Fase 5 os testes cobriam as regras puras (domínio e functions) e as regras do Firestore e do Storage, mas
nenhum fluxo de ponta a ponta. O app carregava tudo num arquivo só (354 KB gzip), o site não tinha CSP, e nada
conferia se os saldos gravados aos poucos continuavam batendo com o que cada despesa aplicou.

## Decisão
- **Testes de ponta a ponta** (Playwright, `e2e/`) contra o build de produção (`--mode e2e`, sem `.env`) e os
  emuladores (`npm run test:e2e`), também no CI:
  - cadastro por e-mail, confirmação e @nick automático;
  - duas contas: squad, pessoa achada pela busca, despesa dividida, saldos, pagamento até ficar quite, troca de
    nome chegando ao squad da outra pessoa;
  - sem internet: a conta fica na fila do aparelho e sobe quando a conexão volta;
  - acessibilidade com axe (WCAG 2.1 A/AA) nas telas principais, falhando em problemas moderados ou piores.
    O zoom continua bloqueado por decisão do produto (o gesto da palma para screenshot no Android dava zoom),
    então a regra `meta-viewport` fica de fora.

  No emulador, a primeira execução de cada função sobe um processo novo e pode passar de 15 s; as esperas dos
  testes são de 45 s. Os testes acham pessoas pelo e-mail (único), porque o banco do emulador é o mesmo para todos.
  Capturas responsivas (360, 768 e 1280 px) para revisão: `TELAS=1 npm run test:e2e` → `test-results/telas/`.
- **Desempenho**: telas carregadas sob demanda (`React.lazy`) e bibliotecas em pedaços separados (`firebase`,
  `react`), que mudam pouco entre versões e ficam no cache. O Storage só carrega com os comprovantes.
  O `re2js` vem do próprio Firestore e não dá para tirar.
- **Cabeçalhos de segurança**: CSP restritiva (scripts só do próprio site e do login do Google, conexões só com o
  Firebase, nada de `object`, `frame-ancestors 'none'`), `X-Frame-Options: DENY`. Imagens de qualquer `https:`,
  porque as fotos vêm do Google e os comprovantes do Storage. O HSTS já vem do Firebase Hosting.
  O `connect-src` também libera `*.googleusercontent.com`: no app instalado, quem baixa as fotos é o service
  worker (cache "fotos"), e o `fetch` dele segue o `connect-src`, não o `img-src`. Sem isso, as fotos sumiam no
  celular. Os testes de ponta a ponta rodam sem service worker e não pegam esse caso. Ao mudar a CSP, o
  `sw.js` também precisa mudar (o navegador só troca o service worker quando o arquivo dele muda).
- **Foto e nome copiados**: nome e foto ficam copiados nos squads e nas listas de amizade (o app não pode escrever
  no que é dos outros). `onProfileUpdate` leva as trocas do perfil público para essas cópias. A cada acesso, o app
  pega a foto atual do Google, porque o endereço antigo para de funcionar quando a pessoa troca a foto lá. Se uma
  foto não carrega, o avatar mostra as iniciais.
- **Conferência diária dos saldos** (`reconcileBalances`, 4h de Brasília): refaz `groupBalances` e `pairBalances`
  do zero a partir de `ledgerCurrent` e compara com o que está gravado. Só registra no log (`saldos divergentes`,
  com os ids, sem valores); nunca corrige dinheiro sozinho. Uma despesa sendo processada no mesmo instante pode
  aparecer como divergência passageira: vale conferir de novo antes de agir. Para receber um alerta, crie no
  Cloud Logging uma métrica a partir de `"saldos divergentes"` com alerta por e-mail.

## Bugs que os testes acharam
- A fila de sincronização marcava como "barrada" uma conta nova que ainda não tinha chegado ao servidor (as regras
  recusam ler o que não existe). Agora ela tenta de novo algumas vezes antes de concluir.
- "Gasto do squad" e o número de despesas contavam pagamentos.
- Conta nova num squad não incluía quem entrou com a tela aberta. Agora a divisão acompanha os membros até a
  pessoa mexer nela.
- O link do perfil tinha as iniciais como texto visível fora do nome acessível. As iniciais agora são desenho (CSS).

## Consequências
- Cada push roda o fluxo completo no CI (alguns minutos a mais). Em falha, o relatório do Playwright fica como
  artefato por 7 dias.
- A conferência lê todas as coleções de saldo uma vez por dia; com muitos usuários, passará a ser feita em partes.
