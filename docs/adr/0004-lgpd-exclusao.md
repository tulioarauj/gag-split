# ADR 0004: Exclusão de conta e histórico compartilhado (LGPD)

**Status:** aceita (11/12/2026)

## Decisão
- Dados só da pessoa (perfil, preferências, chave Pix, login) são **apagados**.
- Registros financeiros compartilhados (despesas, pagamentos, comentários em grupos) fazem parte do histórico de
  outras pessoas: são **anonimizados**, não apagados. Mesmo padrão do catálogo do Xilo Lib.

## Como funciona (Fase 2)
- O app confirma a identidade de novo e chama a função `deleteMyData`, que só aceita login de menos de 5 minutos.
  Ela apaga as duas pontas de cada amizade, os pedidos de amizade, os convites criados pela pessoa, `users/{uid}`
  (com subcoleções) e `profiles/{uid}`. Em seguida o app apaga o login.
- A foto de perfil (`avatars/{uid}/` no Storage, ADR 0010) é apagada.
- Nos squads (atuais e antigos), a entrada da pessoa vira `{ name: "Conta excluída", photo: "", active: false }` e o
  uid sai de `memberIds`/`pastIds`. Se ela era a última admin, a próxima pessoa com conta vira admin; se não sobra
  ninguém com conta, o squad é encerrado.
- Despesas, histórico e saldos **guardam só ids**, nunca nomes. O uid continua neles como um código opaco: sem login,
  perfil ou documento, ele não liga a nada da pessoa. Trocar o id em todo o razão foi descartado: reescreveria o
  histórico das outras pessoas e os saldos já calculados, com risco de inconsistência, sem ganho de privacidade real.
- Saldos em aberto não impedem a exclusão (o direito de excluir não depende de quitar). A tela avisa e recomenda acertar antes.
- O app mostra "Conta excluída" para ids sem perfil público.
- "Baixar meus dados" gera um JSON com tudo o que o app guarda da pessoa; cada fase acrescenta o que criar.
- A política de privacidade (`apps/web/public/privacidade.html`) descreve isso.
