# GagSplit

**Dívida paga. Diva plena.** ✨

App (PWA) para dividir e acertar despesas compartilhadas com amigas, casais, famílias, repúblicas e viagens.
Sem anúncios e sem limites artificiais. Instalável no Android, no iPhone e no computador, e funciona sem internet.

> Amiga, eu te amo, mas me paga. 💅

## Situação

| Fase | Conteúdo | Situação |
|---|---|---|
| 1. Fundação | Monorepo, design system, logo e ícones, login (Google e e-mail), confirmação de e-mail, perfil, chave Pix, preferências, LGPD, PWA, regras com testes | 🟡 falta rodar os testes das regras (Java) e publicar |
| 2. Financeiro | Amigas, squads, despesas, 6 formas de divisão, vários pagadores, saldos (Cloud Functions) | ⏳ |
| 3. Pagamentos | Acertos, parciais, estornos, simplificação de dívidas, cobranças, celebração | ⏳ |
| 4. Avançado | Recorrências, categorias, comentários, notificações, comprovantes, busca, relatórios, multimoedas | ⏳ |
| 5. Sincronização | Fila offline própria, conflitos, push, instalação e atualização | ⏳ |
| 6. Qualidade | Testes de ponta a ponta, segurança, acessibilidade, desempenho, deploy | ⏳ |

As decisões de arquitetura estão em [docs/adr](docs/adr).

## Estrutura

```
apps/web/              App (Vite + React + TypeScript + vite-plugin-pwa)
  public/              Ícones, favicon, termos e política de privacidade
  src/lib/             Firebase, conta (login, perfil, Pix, LGPD) e textos de erro
  src/state/           Sessão (usuário e documento ao vivo)
  src/components/      Design system: botões, campos, folhas, avisos, ícones, shell, PWA
  src/pages/           Telas
  src/styles/          Tokens (cores, tipografia, espaço, movimento), base, componentes, layout
  test/                Testes do app
packages/domain/       Regras puras (dinheiro, datas, perfil, Pix). Sem Firebase. Tudo testado.
tests/rules/           Testes das regras do Firestore (emulador)
assets/brand/          Logo-fonte (SVG)
tools/icons.mjs        Gera os ícones PNG a partir do logo
docs/adr/              Decisões de arquitetura
firestore.rules        Regras de segurança do Firestore
firebase.json          Hosting, Firestore e emuladores
```

## Desenvolvimento

Requisitos: Node.js 20 ou mais novo e, para os emuladores e os testes das regras, **Java 21** (por exemplo,
`winget install EclipseAdoptium.Temurin.21.JDK`). O Firebase CLI vem como dependência do projeto (`npx firebase`).

```
npm install
cp apps/web/.env.example apps/web/.env.local   # preencha com a configuração do app web do Firebase
```

| Comando | O que faz |
|---|---|
| `npm run dev` | App em `http://localhost:5173` |
| `npm test` | Testes do domínio e do app |
| `npm run test:rules` | Testes das regras do Firestore (sobe o emulador; precisa de Java) |
| `npm run typecheck` | Verificação de tipos |
| `npm run build` | Build de produção em `apps/web/dist` |
| `npm run icons` | Regera os ícones a partir de `assets/brand/logo.svg` |
| `npm run deploy` | Build e publicação no Firebase Hosting |
| `npm run deploy:all` | Build e publicação de Hosting e regras/índices do Firestore |

**Sem `.env.local`** (ou com `VITE_USE_EMULATORS=1`), o app usa os emuladores locais: rode
`npx firebase emulators:start --project demo-gagsplit` em outro terminal.

**Fluxo:** desenvolva numa branch `dev_*`, abra um pull request para `main` e publique depois do merge.
O GitHub Actions roda tipos, testes, regras e build em cada push e PR.

## Configuração do Firebase (já feita no projeto `gag-split`)

1. **Authentication > Sign-in method:** Google e E-mail/senha ativos (com a vinculação de contas pelo mesmo e-mail
   ligada). Contas por e-mail só entram depois de confirmar o e-mail; as regras exigem `email_verified`.
2. **Firestore:** banco `(default)` em `southamerica-east1`, modo de produção. Publique as regras com
   `npm run deploy:all` (ou `npx firebase deploy --only firestore`).
3. **App web:** "GagSplit Web". A configuração vai em `apps/web/.env.local` (não é segredo: a segurança vem das regras).
4. **Plano Blaze** com alerta de orçamento (necessário a partir da Fase 2 para Cloud Functions e Storage).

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
