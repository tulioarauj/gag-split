# ADR 0001: Stack do GagSplit

**Status:** aceita (11/12/2026)

## Contexto
O GagSplit precisa ser um PWA instalável, com dados financeiros compartilhados entre usuários, funcionamento
offline e validação no servidor. O projeto anterior (Xilo Lib) usa Firebase com HTML/CSS/JS puros, sem build.

## Decisão
- **Firebase** (projeto `gag-split`, plano Blaze): Authentication (Google e e-mail/senha), Cloud Firestore em
  `southamerica-east1`, Hosting e, a partir da Fase 2, Cloud Functions e Storage.
- **Frontend:** Vite + React + TypeScript, com `vite-plugin-pwa` (Workbox) e atualização controlada (`registerType: prompt`).
- **Monorepo** com npm workspaces: `apps/web`, `packages/domain` (regras puras, sem Firebase) e, na Fase 2, `functions`.
- **Testes:** Vitest (domínio e app), `@firebase/rules-unit-testing` no emulador (regras), Playwright (fluxos, Fase 6).

## Consequências
- O app tem build (ao contrário do Xilo), em troca de tipos, componentes e escala para ~25 telas.
- `packages/domain` é a única fonte das regras financeiras, usada pelo app e pelas Functions.
- Do Xilo foram adaptados (não importados): fluxo de login e confirmação de e-mail, mensagens de erro do Auth,
  padrão de perfil público com hash do e-mail, regras "logado e e-mail confirmado", limpeza do cache ao sair,
  exportação e exclusão de conta (LGPD), convite para instalar e cabeçalhos de cache do Hosting.
