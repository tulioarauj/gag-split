# ADR 0004: Exclusão de conta e histórico compartilhado (LGPD)

**Status:** aceita (11/12/2026)

## Decisão
- Dados só da pessoa (perfil, preferências, chave Pix, login) são **apagados**.
- Registros financeiros compartilhados (despesas, pagamentos, comentários em grupos) fazem parte do histórico de
  outras pessoas: são **anonimizados** (nome e id viram vazios), não apagados. Mesmo padrão do catálogo do Xilo Lib.
- "Baixar meus dados" gera um JSON com tudo o que o app guarda da pessoa; cada fase acrescenta o que criar.
- A política de privacidade (`apps/web/public/privacidade.html`) descreve isso.
