# 0008: Fila de sincronização própria, conflitos e push

## Contexto
O Firestore já guarda gravações feitas sem internet e as envia depois. Mas, se o app foi fechado antes da resposta,
uma gravação recusada pelas regras (ou uma despesa recusada pela Cloud Function) passa despercebida. Duas pessoas
editando a mesma conta também podiam se sobrescrever sem aviso, porque o formulário seguia a versão mais nova.

## Decisão
- **Anotação no aparelho** (`lib/outbox.ts`): cada criação, edição, exclusão, restauração ou pagamento anota a
  revisão que vai criar e o conteúdo. Fica no localStorage; em "aparelho compartilhado", só na sessão.
- **Conferência** (`state/sync.tsx`, regra pura em `domain/sync.ts`): para cada anotação, um ouvinte compara com o
  servidor (só com resposta do servidor, nunca do cache):
  - entrou: sai da fila;
  - esperando: está na fila do aparelho ou em conferência;
  - recusada: o servidor deu um motivo;
  - conflito: outra pessoa gravou a mesma revisão antes (o autor vem do histórico);
  - barrada: as regras não aceitaram.

  O que precisa de decisão aparece num aviso no topo e em `/sincronizacao`, com as opções "corrigir", "ficar com a
  atual", "aplicar a minha por cima" ou "descartar".
- **Conflito no formulário**: a tela de edição guarda a revisão em que abriu. Se ela muda, o app avisa antes de
  salvar e mostra quem mudou.
- **Push** (FCM): só quando a pessoa liga, em cada aparelho. O token fica em `users/{uid}/devices`. Um service
  worker próprio e pequeno (`/push-sw.js`, escopo `/push/`, sem SDK) mostra a notificação. As funções que criam os
  avisos do sino também mandam o push. Avisos usam `create`, então um evento repetido não gera um push repetido.
  Tokens inválidos são apagados. Ao sair da conta, o aparelho é desligado.
