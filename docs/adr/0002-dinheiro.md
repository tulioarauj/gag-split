# ADR 0002: Dinheiro em inteiros na menor unidade

**Status:** aceita (11/12/2026)

## Decisão
- Todo valor monetário é um **inteiro na menor unidade da moeda** (centavos no real; o iene não tem casas).
  Ponto flutuante nunca guarda nem soma dinheiro.
- Texto digitado é convertido por string (`parseAmount`), não por `parseFloat`.
- Rateios usam o **método do maior resto** (`allocate`): a soma das partes é sempre igual ao total; os centavos
  que sobram vão para os maiores restos e, no empate, para quem vem primeiro na lista (determinístico).
- Percentuais são guardados em pontos-base (1% = 100); cotas, como inteiros.
- Cotações de câmbio (Fase 4) são guardadas como decimal em texto, com data e fonte; valores convertidos não mudam
  quando a cotação muda.

## Consequências
Qualquer tela ou Function que precise de dinheiro usa `@gagsplit/domain`. Os testes do domínio cobrem os
arredondamentos.
