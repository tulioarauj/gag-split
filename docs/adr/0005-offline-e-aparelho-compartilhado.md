# ADR 0005: Offline e aparelhos compartilhados

**Status:** aceita (11/12/2026)

## Decisão
- O Firestore usa cache persistente (IndexedDB, várias abas): o app abre e mostra dados sem internet, e as gravações
  ficam na fila até a conexão voltar.
- **Ao sair**, o cache local é apagado (`terminate` + `clearIndexedDbPersistence`).
- Opção **Aparelho compartilhado** (Perfil): o cache passa a ser só em memória a partir da próxima abertura. A escolha
  fica em `localStorage` (não é dado pessoal), porque precisa ser lida antes do login.
- O service worker (Workbox) guarda só os arquivos do app; dados nunca passam por ele.
- Novas versões ficam esperando: o app mostra "Atualizar" e só troca quando a pessoa toca.
