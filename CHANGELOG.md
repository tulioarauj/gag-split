# Histórico de versões

O GagSplit segue [versionamento semântico](https://semver.org/lang/pt-BR/): o número do meio sobe com recurso novo,
o último com correção ou ajuste que não muda o uso do app. Cada versão publicada tem a tag `release_X.Y.Z` no commit
de merge da pull request correspondente. As versões até a 1.5.0 foram marcadas depois, a partir das PRs.

## 1.8.0 · 28/12/2026

- Despesa sem squad: dá para dividir com qualquer pessoa que tenha conta no GagSplit, buscando por nome, @nick ou e-mail,
  mesmo sem amizade. Quem não é amizade recebe um aviso e precisa aceitar: até lá a conta fica "Aguardando aceite" e não
  entra nos saldos de ninguém. Quem recusa pode mudar de ideia, e quem lançou é avisado da resposta.
- Se uma edição muda quanto essa pessoa paga ou recebe, ela precisa aceitar de novo; até lá vale a versão anterior.
- Início: lista "Esperando você aceitar", e as pendências com quem não é amizade agora abrem a tela para acertar.
- Repetições sem squad continuam só entre amizades.

## 1.7.1 · 27/12/2026

- "Simplificar dívidas" agora sugere sempre o menor número possível de Pix em squads com até 20 pessoas com saldo
  (antes, às vezes saía um Pix a mais). Os valores que cada pessoa paga e recebe no total não mudam. Acima de 20
  pessoas com saldo, continua a sugestão de antes, que nunca passa de uma transferência a menos que o número de pessoas.
- Os saldos entre pessoas dos squads simplificados passam para a sugestão nova na primeira movimentação ou alteração
  do squad.

## 1.7.0 · 21/12/2026

- Squad: botão "Exportar contas do mês (CSV)" ou "Exportar todas as contas (CSV)" na aba Saldos, conforme o filtro Mês | Tudo. A planilha traz
  todas as contas e pagamentos do squad no período, uma coluna por pessoa com o saldo dela em cada conta (pagou menos a parte)
  e uma linha de saldo por moeda no fim. Contas excluídas e recusadas ficam de fora.

## 1.6.1 · 14/12/2026

- Perfil: o @nick vem com a sessão, junto com o nome, e a tela abre inteira (antes ele era buscado ao abrir e aparecia depois).
  Acompanha as mudanças na hora; o aviso do @nick no Início usa o mesmo.

## 1.6.0 · 14/12/2026 (#22)

- Squad: o filtro Mês | Tudo fica no topo e vale também para o saldo ("Você deve em novembro…"), a aba Saldos e "Quitar contas".
  No mês, contam só as contas e pagamentos com data nele, para acertar um mês fechado mesmo com contas do mês seguinte já lançadas.
  O saldo total do squad aparece embaixo quando é diferente.
- "Registrar pagamento" tem a data do pagamento. Ao quitar um mês que já passou, ela vem com o último dia dele.
- Campo de valor estilo maquininha também em "quem pagou" (mais de uma pessoa), na divisão por valor e por ajuste
  (o "-" troca o sinal) e nos itens da divisão por itens.

## 1.5.2 · 14/12/2026

- Dependências: React Router 8 (#19) e versões novas das GitHub Actions do CI (#17).
- Dependabot passa a ignorar o TypeScript 7 até o typescript-eslint suportá-lo. Nada muda para quem usa o app.

## 1.5.1 · 13/12/2026 (#16)

- Repositório: ESLint no CI, testes de ponta a ponta em `tests/e2e`, versão do Node fixada (`.nvmrc`), Dependabot,
  este histórico e README atualizado. Nada muda para quem usa o app.

## 1.5.0 · 13/12/2026 (#15)

- "Registrar pagamento" mostra a foto de quem paga e de quem recebe.
- Campo de valor estilo maquininha: os dígitos entram pela direita, já com os centavos.
- Registrar um pagamento, mesmo parcial, fecha "Quitar contas" e volta para o squad.
- Quem entra num squad logo depois de criar a conta aparece com o próprio nome (e não "Diva"), também no aviso para quem administra.
- CI roda uma vez por pull request.

## 1.4.0 · 13/12/2026 (#14)

- Squad: filtro Mês | Tudo na aba Despesas (viagem e evento abrem em Tudo; os outros, no mês atual).

## 1.3.1 · 13/12/2026 (#13)

- Lista de despesas: o texto de quem pagou não passa mais por baixo do valor.

## 1.3.0 · 13/12/2026 (#12)

- O convite não se perde quando a pessoa cria a conta e confirma o e-mail em outra aba.
- Quem administra o squad recebe um aviso quando alguém entra.

## 1.2.2 · 12/12/2026 (#11)

- A foto do Google não volta por cima da foto escolhida.

## 1.2.1 · 12/12/2026 (#10)

- A foto nova aparece na hora nos squads.

## 1.2.0 · 12/12/2026 (#9)

- Ajustar a foto de perfil no círculo.

## 1.1.0 · 12/12/2026 (#8)

- Foto de perfil guardada no Storage: cópia da do Google e envio manual.

## 1.0.1 · 12/12/2026 (#7)

- Fotos sumindo no app instalado e "squad não encontrado" logo depois do convite.

## 1.0.0 · 11/12/2026 (#6)

- Testes de ponta a ponta, acessibilidade, segurança (CSP) e desempenho. Primeira versão completa.

## 0.5.0 · 11/12/2026 (#5)

- Fila de sincronização, conflitos, push, instalação e atualização, exportar CSV.

## 0.4.0 · 11/12/2026 (#4)

- Repetições e parcelas, categorias, comentários, notificações, comprovantes, busca, relatórios, @nick e assumir lugar.

## 0.3.0 · 11/12/2026 (#3)

- Acertos, pagamentos parciais, simplificação de dívidas, Pix copia e cola e miniatura dos links.

## 0.2.0 · 11/12/2026 (#2)

- Amizades, squads, pessoas sem conta, convites, despesas, divisões e saldos.

## 0.1.0 · 11/12/2026 (#1)

- Fundação: monorepo, design system, login, perfil, Pix, LGPD e PWA.
