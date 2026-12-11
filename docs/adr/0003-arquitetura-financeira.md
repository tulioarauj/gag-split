# ADR 0003: Arquitetura financeira (Fase 2 em diante)

**Status:** proposta, a implementar na Fase 2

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
