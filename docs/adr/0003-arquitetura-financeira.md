# ADR 0003: Arquitetura financeira (Fase 2 em diante)

**Status:** aceita; implementada na Fase 2 (com os ajustes abaixo)

## Decisão
1. O cliente grava despesas e pagamentos com `status: "pending"` e um id gerado no aparelho (chave de idempotência).
   Isso funciona offline pela fila nativa do Firestore.
2. Uma Cloud Function (gatilho de escrita) revalida tudo com `@gagsplit/domain` e, em transação:
   grava lançamentos no razão (`ledger/{tipo}_{id}_r{rev}`, só inclusão), atualiza os saldos materializados
   (`balances/...`), grava o histórico (`expenses/{id}/history/{rev}`) e marca `posted` ou `rejected` com o motivo.
3. Saldos só contam lançamentos `posted`. Pendentes aparecem com o selo "sincronizando".
4. Edição: `rev` sobe de 1 em 1 (as regras recusam outro valor). Duas edições offline da mesma despesa geram conflito
   visível; nenhuma sobrescreve a outra em silêncio.
5. Pagadores, participantes e itens ficam **dentro do documento da despesa** (gravação atômica), em vez de coleções
   separadas.
6. Exclusão de despesa é lógica (`deleted`), com estorno no razão: dá para recuperar.
7. Uma função agendada confere periodicamente se os saldos materializados batem com o razão.

## Por quê
As regras do Firestore não somam listas de tamanho livre; a validação financeira completa precisa de código no
servidor. O gatilho (em vez de função chamável) mantém o cadastro offline.

## Como ficou na Fase 2
- **Razão:** em vez de lançamentos só de inclusão, `ledgerCurrent/exp_{id}` guarda o efeito em vigor de cada despesa
  (`{ net, pairs }`), a moeda, o squad, a `rev` aplicada e quem estava envolvido. A cada nova `rev`, o gatilho
  desfaz o efeito antigo e aplica o novo, na mesma transação. O histórico de cada versão fica em
  `expenses/{id}/history/r{rev}` (criado uma vez, nunca alterado), então nada se perde.
- **Saldos materializados:** `groupBalances/{squad}` (líquido de cada pessoa, por moeda) e
  `pairBalances/{a}_{b}` (quanto uma pessoa deve à outra, somando squads e contas sem squad; pessoas sem conta
  ficam só no saldo do squad). O app só lê esses documentos; as regras não deixam gravar.
- **Idempotência:** o gatilho só aplica se `rev` for maior que a já aplicada; reentregas do mesmo evento não mudam nada.
- **Participação nos squads** (entrar, sair, convidar, pessoas sem conta) só por funções chamáveis, que exigem
  e-mail confirmado e saldo zerado para sair ou remover alguém.
- **Pendente:** a conferência agendada do item 7 (recalcular saldos a partir de `ledgerCurrent` e comparar) fica para
  a Fase 6, junto dos testes de ponta a ponta.
