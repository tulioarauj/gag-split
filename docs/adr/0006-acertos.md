# ADR 0006: Acertos (pagamentos) e simplificação de dívidas

**Status:** aceita (11/12/2026), Fase 3

## Decisão
1. **Pagamento é um registro da coleção `expenses` com `kind: "payment"`**: quem pagou fica em `payers` (uma pessoa)
   e quem recebeu em `split` (modo `exact`, uma pessoa). O efeito nos saldos é exatamente o de `settlementEffect`.
   Assim o pagamento herda tudo o que a despesa já tem: validação no servidor, funcionamento offline, histórico,
   idempotência e estorno (excluir = estornar; restaurar = desfazer o estorno). Pagamento não se edita: estorna e
   registra de novo. Registros antigos sem `kind` são despesas.
2. **Pagamentos valem em squad encerrado** (regras), para dar para quitar depois de encerrar.
3. **Visão do squad.** Com "simplificar dívidas", quem deve a quem sai de `simplifyDebts` (menos transferências,
   determinístico); sem simplificar, dos pares de cada despesa. Os saldos líquidos são os mesmos nas duas visões.
   Desde a 1.7.1, `simplifyDebts` acha o mínimo exato: casa quem tem valores opostos e divide o resto no maior
   número de grupos de soma zero (programação dinâmica nos subconjuntos, O(2^n · n)) até `EXACT_SIMPLIFY_MAX` = 20
   pessoas com saldo (~20 ms num servidor, ~9 MB). Acima disso usa a aproximação antiga (`simplifyDebtsGreedy`:
   maior devedor com maior credor, no máximo n-1). `groupBalances.simplifyExact` marca os squads cujos saldos entre
   pessoas já refletem a visão exata; sem ele, o gatilho tira a contribuição antiga com a aproximação e a conferência
   diária refaz com ela.
4. **Saldo entre pessoas (`pairBalances`) soma a visão de cada squad** + o que ficou fora de squads. Sem isso,
   quitar um squad simplificado deixaria dívidas "fantasmas" entre amigas. O gatilho aplica a diferença entre a
   contribuição do squad antes e depois, e `groupBalances.appliedSimplify` guarda qual visão está aplicada.
   Quando a opção muda, `onGroupUpdate` troca a contribuição na mesma transação. Squads anteriores à Fase 3 (sem
   `appliedSimplify`) estão na visão crua e migram na primeira movimentação ou alteração do squad.
5. **Sair, remover e apagar squad** exigem estar quite na visão do squad (`personSettled`, `groupSettled`).
6. **Pix:** só "copia e cola" estático (BR Code com CRC16) e QR gerado no aparelho. A chave de quem recebe vem da
   função `getPix`, que só responde a quem é amiga, está num squad ativo em comum ou tem saldo com a pessoa.
   Sem cidade cadastrada, o campo 60 vai como "BRASIL". O app não movimenta dinheiro.
7. **Cobrança** é uma mensagem compartilhada (WhatsApp etc.) com o valor e o copia e cola; notificações chegam na Fase 4/5.
