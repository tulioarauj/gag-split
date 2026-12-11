# 0007 — Pessoa sem conta assume o lugar com a própria conta

## Contexto
Squads aceitam pessoas sem conta (só pelo nome). Quando essa pessoa cria uma conta, as despesas,
pagamentos e saldos dela precisam passar para a conta, sem refazer nada à mão.

## Decisão
- **Só com consentimento.** Alguém do squad gera um link (`/assumir/:token`, 30 dias) para a pessoa,
  ou ela entra pelo convite do squad e escolhe "sim, sou Fulana". Ninguém vincula uma conta sem
  que a dona dela confirme: assim ninguém recebe dívida sem aceitar.
- **Troca de id linear.** `renameExpense`, `renameEffect` e `renameBalances` (domínio) trocam o id
  sem conta pelo da conta e só somam valores. Por isso a troca pode ser aplicada em qualquer ordem e
  repetida sem efeito extra.
- **Três passos repetíveis** (`mergeGhost`, em `functions/src/groups.ts`):
  1. no squad, a conta entra com o mesmo papel e o sem conta fica `active: false, mergedInto: uid`;
  2. cada despesa e o que ela vale (`ledgerCurrent`) têm o id trocado;
  3. o saldo do squad é renomeado e os saldos entre pessoas recebem a diferença da contribuição do squad.

  Se algo cair no meio, abrir o link de novo termina o processo.
- **O gatilho das despesas também troca.** Edições que chegarem com o id antigo (por exemplo, offline)
  são renomeadas antes de validar, junto com o que valia antes e o saldo do squad.
- **Não junta duas presenças.** Se a conta já está (ou já esteve) no squad, o vínculo é recusado.
- O histórico (`history`) guarda as fotos antigas como eram. O nome continua aparecendo porque o
  membro sem conta fica no squad, só que escondido da lista.
