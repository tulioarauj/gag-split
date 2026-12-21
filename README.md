# GagSplit

**Dívida paga. Diva plena.** ✨

App (PWA) para dividir e acertar despesas compartilhadas com amizades, casais, famílias, repúblicas e viagens.
Sem anúncios e sem limites artificiais. Instalável no Android, no iPhone e no computador, e funciona sem internet.

> Amiga, eu te amo, mas me paga. 💅

## Situação

| Fase | Conteúdo | Situação |
|---|---|---|
| 1. Fundação | Monorepo, design system, logo e ícones, login (Google e e-mail), confirmação de e-mail, perfil, chave Pix, preferências, LGPD, PWA, regras com testes | ✅ |
| 2. Financeiro | Amizades, squads, pessoas sem conta, convites, despesas, 6 formas de divisão, vários pagadores, histórico, saldos (Cloud Functions), LGPD estendida | ✅ |
| 3. Pagamentos | Acertos, parciais, estornos, simplificação de dívidas, Pix copia e cola, cobranças, celebração | ✅ |
| 4. Avançado | Repetições e parcelas, categorias, comentários, notificações, comprovantes, busca, relatórios, @nick, busca de pessoas, assumir lugar de quem estava sem conta. Multimoedas (câmbio) fica para depois | ✅ |
| 5. Sincronização | Fila de sincronização própria, conflitos, push, instalação e atualização, exportar CSV | ✅ |
| 6. Qualidade | Testes de ponta a ponta (Playwright), acessibilidade (axe), CSP, telas sob demanda, conferência diária dos saldos | ✅ |

Em produção em https://gag-split.web.app. O que mudou em cada versão está no [CHANGELOG](CHANGELOG.md); as decisões
de arquitetura estão em [docs/adr](docs/adr).

## Estrutura

```
apps/web/              App (Vite + React + TypeScript + vite-plugin-pwa)
  public/              Ícones, favicon, termos e política de privacidade
  src/lib/             Firebase, conta (login, perfil, Pix, LGPD), amizades, squads, despesas e textos de erro
  src/state/           Sessão, consultas ao vivo e dados compartilhados (squads, amizades, saldos)
  src/components/      Design system: botões, campos, folhas, avisos, ícones, shell, PWA
  src/pages/           Telas
  src/styles/          Tokens (cores, tipografia, espaço, movimento), base, componentes, layout
  test/                Testes do app
packages/domain/       Regras puras (dinheiro, datas, perfil, Pix, divisões, razão, despesas, squads, acertos). Sem Firebase. Tudo testado.
functions/             Cloud Functions: gatilho das despesas e pagamentos (saldos), squads, convites, Pix e exclusão de conta
tests/rules/           Testes das regras do Firestore e do Storage (emulador)
tests/e2e/             Testes de ponta a ponta (Playwright + emuladores) e acessibilidade (axe)
assets/brand/          Logo-fonte (SVG)
tools/                 Ícones a partir do logo, miniatura dos links e capturas das telas
docs/adr/              Decisões de arquitetura
firestore.rules        Regras de segurança do Firestore (storage.rules: do Storage)
firebase.json          Hosting, Firestore, Storage, Functions e emuladores
eslint.config.js       Linter do monorepo
CHANGELOG.md           Histórico de versões
```

## Desenvolvimento

Requisitos: Node.js 22 (veja `.nvmrc`) e, para os emuladores e os testes das regras, **Java 25**, que o firebase-tools 16 exige (por exemplo,
`winget install EclipseAdoptium.Temurin.25.JDK`). O Firebase CLI vem como dependência do projeto (`npx firebase`).

```
npm install
cp apps/web/.env.example apps/web/.env.local   # preencha com a configuração do app web do Firebase
```

| Comando | O que faz |
|---|---|
| `npm run dev` | App em `http://localhost:5173` |
| `npm test` | Testes do domínio, das functions e do app |
| `npm run test:rules` | Testes das regras do Firestore e do Storage (sobe o emulador; precisa de Java) |
| `npm run test:e2e` | Testes de ponta a ponta e de acessibilidade (build + emuladores; precisa de Java e de `npx playwright install chromium`) |
| `TELAS=1 npm run test:e2e` | Também tira capturas das telas em celular, tablet e computador (`test-results/telas/`) |
| `npm run typecheck` | Verificação de tipos |
| `npm run lint` | ESLint em todo o monorepo |
| `npm run build` | Build de produção em `apps/web/dist` |
| `npm run icons` | Regera os ícones a partir de `assets/brand/logo.svg` |
| `npm run og` | Regera a miniatura dos links compartilhados (`apps/web/public/og-image.jpg`, usa o Edge) |
| `npm run deploy` | Build e publicação no Firebase Hosting (quando só o app mudou) |
| `npm run deploy:all` | Build e publicação de tudo: Hosting, Functions e regras/índices do Firestore e do Storage (quando `functions/` ou as regras mudaram) |

**Sem `.env.local`** (ou com `VITE_USE_EMULATORS=1`), o app usa os emuladores locais: rode
`npx firebase emulators:start --project demo-gagsplit` em outro terminal.

**Fluxo:** desenvolva numa branch `dev_*`, abra um pull request para `main` e publique depois do merge pelo
workflow **Deploy** (Actions › Deploy › Run workflow; marque Functions, regras ou índices quando mudarem). Ele publica
o site da `main` e cria a tag `release_X.Y.Z`. `npm run deploy` e `deploy:all` continuam valendo para publicar daqui.
O GitHub Actions roda tipos, lint, testes, regras, build e os testes de ponta a ponta em cada pull request
e de novo na `main` depois do merge. O Dependabot abre, às segundas, PRs com as atualizações de dependências.

**Versões:** a versão fica em `package.json` e `apps/web/package.json` (um teste confere que são iguais) e aparece
no rodapé do Perfil. A cada PR que vai para produção: suba a versão (recurso novo: `1.x.0`; correção: `1.x.y`),
registre no [CHANGELOG](CHANGELOG.md) e publique depois do merge (o workflow Deploy cria a tag `release_X.Y.Z`).

## Configuração do Firebase (já feita no projeto `gag-split`)

1. **Authentication > Sign-in method:** Google e E-mail/senha ativos (com a vinculação de contas pelo mesmo e-mail
   ligada). Contas por e-mail só entram depois de confirmar o e-mail; as regras exigem `email_verified`.
2. **Firestore:** banco `(default)` em `southamerica-east1`, modo de produção. Publique as regras com
   `npm run deploy:all` (ou `npx firebase deploy --only firestore`).
3. **App web:** "GagSplit Web". A configuração de produção está em `apps/web/.env.production` (não é segredo: a segurança
   vem das regras); um `apps/web/.env.local` tem prioridade sobre ela.
4. **Plano Blaze** com alerta de orçamento (necessário a partir da Fase 2 para Cloud Functions e Storage).
5. **Cloud Functions (IAM):** a conta de serviço `206672281246-compute@developer.gserviceaccount.com` precisa dos papéis
   *Cloud Build Service Account* (para publicar) e *Cloud Datastore User* (para ler e gravar no Firestore).
   Imagens de build com mais de 1 dia são apagadas automaticamente (política de limpeza do Artifact Registry).
6. **Deploy pelo GitHub (Workload Identity Federation):** conta de serviço `github-deploy@gag-split.iam.gserviceaccount.com`
   com os papéis *Administrador do Firebase*, *Usuário da conta de serviço*, *Consumidor do Service Usage* e
   *Administrador de índices do Cloud Datastore*; pool `github` com o provedor `gag-split`, que só aceita
   `tulioarauj/gag-split` na `main`. Nenhuma chave guardada no GitHub.

## Design system

Tokens em [apps/web/src/styles/tokens.css](apps/web/src/styles/tokens.css). Paleta oficial: Ultra Violet `#6A0DAD`,
Neon Magenta `#FF007F`, Metallic Gold `#FFD700`, Absolute Black `#000000`, Deep Charcoal `#121212`.

- O violeta oficial tem contraste 2,3:1 sobre o preto: serve para preenchimentos (texto branco, 9,2:1).
  Texto e ícones violeta usam `--violet-300` (`#B57BFF`, 7,2:1).
- Botões magenta usam texto preto (5,6:1). Erro tem cor própria (`--danger`): magenta é ação e cobrança.
- Dourado só para quitação, conquista e sucesso.
- Tipografia: Sora (títulos) e Inter (texto, com números tabulares nos valores), servidas pelo próprio app.
- Animações respeitam `prefers-reduced-motion` e a opção "Menos animações" do perfil.

## Licença

Todos os direitos reservados. Veja [LICENSE](LICENSE).
