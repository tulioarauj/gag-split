# 0010: Foto de perfil no Storage do app

## Contexto
A foto vinha do Google: o endereço muda quando a pessoa troca a foto lá, pode parar de funcionar, e o app
precisava conferir a foto do Google a cada acesso. No app instalado, o service worker não conseguia baixar essas
fotos até a CSP liberar o `googleusercontent.com` (ADR 0009). Quem criou conta por e-mail não tinha como pôr foto.

## Decisão
- A foto fica no Storage do app, em `avatars/{uid}/{20 letras e números}.jpg|png|webp`. O campo `photo` (em
  `users/{uid}` e `profiles/{uid}`) guarda o link de download com token, no mesmo formato de antes (um endereço
  https). Quem tem o link vê a foto, como já era com o link do Google.
- **Quem entra pelo Google** chega com a foto de lá. Enquanto `photo` apontar para o Google, o app chama a função
  `adoptGooglePhoto`. A função baixa a versão de 512 px no servidor, só de `googleusercontent.com`, com limite de
  10 s e 2 MB, guarda uma cópia e troca o link. A troca é feita numa transação, só se a foto não mudou nesse meio-tempo.
  Se a foto do Google não abre mais, a pessoa fica sem foto, para o app não tentar de novo a cada acesso. Contas
  antigas são migradas assim no próximo acesso.
- Daí em diante a foto **só muda pelo perfil** ("Sua foto"). Depois de escolher a imagem, a pessoa a ajusta num
  círculo (`lib/cropper.ts`): arrasta, dá zoom (controle, pinça, roda do mouse ou teclado) e só a parte dentro do
  círculo é salva, em JPEG quadrado de até 512 px. Isso também tira os dados de localização da câmera. O app envia
  e apaga o arquivo anterior. Trocar a foto no Google
  não muda nada no app.
- Squads e amizades guardam cópias de nome e foto. O gatilho `onProfileUpdate` as atualiza.
- **Regras do Storage:** só a própria pessoa envia e apaga, e só imagem JPEG, PNG ou WebP de até 2 MB. SVG fica de
  fora, porque pode ter script. A leitura direta pelas regras é só para quem está logado.
- **Excluir a conta** (ADR 0004) apaga também a pasta `avatars/{uid}/`.
- O service worker guarda as fotos (`fotos-v3`) sem reconferir: cada foto nova tem endereço novo.
- **Testes:** as regras do Firestore aceitam também `http://127.0.0.1:9199/`, porque o emulador do Storage não usa https.

## Consequências
- As fotos não expiram e não dependem mais do Google.
- O app não acompanha mais a foto do Google: quem trocar lá precisa trocar aqui também.
- Versões do app anteriores a esta decisão copiavam a foto do Google por cima da escolhida a cada abertura; o servidor então
  copiava essa foto para o Storage e apagava a escolhida. Por isso as regras recusam trocar a foto de `users` e `profiles`
  por uma do Google depois da criação da conta (`photoKept`); o servidor (`adoptGooglePhoto`) não passa pelas regras.
