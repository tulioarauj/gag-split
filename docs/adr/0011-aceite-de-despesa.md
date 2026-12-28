# 0011: Despesa sem squad com quem não é amizade

## Contexto
Fora de squad, uma despesa só podia ter quem criou e as amizades dela: assim ninguém ganhava uma dívida lançada por um
desconhecido. Mas exigir a amizade antes atrapalha quem só quer dividir uma conta com alguém que já usa o app.

## Decisão
- A despesa sem squad aceita qualquer pessoa com conta. Quem não é amizade de quem criou **precisa aceitar**. Até lá a
  despesa fica com status `awaiting` e **não mexe em saldo nenhum**, nem no das amizades que estão nela. Lançar só uma
  parte deixaria a soma da conta sem fechar.
- As respostas ficam em `expenses/{id}.consents` (`waiting`, `accepted` ou `declined`), que só o servidor grava. A pessoa
  responde pela função `respondExpense`, informando a revisão que viu. Com o último aceite, a despesa volta para `pending`
  e o gatilho de sempre confere e lança. Uma recusa deixa a despesa `rejected`; quem recusou pode aceitar depois.
- O aceite vale para o que a despesa faz com o bolso da pessoa (moeda e saldo com cada uma das outras, `consentKey`).
  Mudar a descrição não pede aceite de novo; mudar o valor dela pede, e os saldos ficam na última versão que valeu.
- Se quem edita não é amizade de quem criou, todo mundo que tem o valor alterado precisa aceitar, inclusive quem criou.
- Pagamentos continuam como antes (amizade ou saldo em aberto). Repetições sem squad continuam só entre amizades, porque
  cada parcela pediria um aceite.

## Consequências
- Publicar esta versão exige publicar também as Functions e as regras do Firestore.
- Quem não responde deixa a despesa parada. Quem lançou pode editar (tirar a pessoa) ou excluir.
- Excluir não pede aceite: qualquer pessoa na despesa pode excluir e restaurar, como já era.
