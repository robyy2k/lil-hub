# Lil Hub para PC — Windows e Linux

### O mesmo Lil Hub da sua TV e do seu celular, agora no computador.

Filmes, séries, doramas, música e TV ao vivo numa janela só —
**sem anúncios, sem mensalidade e sem instalar nada**: é só extrair
e abrir. Entre com a mesma conta gratuita e continue exatamente de
onde parou no projetor ou no celular, com seus perfis, curtidas,
playlists e sua lista esperando por você.

**[⬇ Baixar a versão mais recente](https://github.com/robyy2k/lil-hub/releases/latest)**

## O que você encontra no PC

- **Início feito para você** — destaque do momento, continuar
  assistindo, recomendações pelo seu gosto, doramas, C-dramas e
  rolagem infinita de filmes e séries sem repetir.
- **Lil Cine completo** — título e sinopse em português, busca que
  entende gênero ("terror" só traz terror, "dorama" só dorama),
  sugestões conforme digita e escolha entre **dublado PT-BR**,
  legendado, fonte personalizada ou baixar.
- **Player de vídeo caprichado** — controles que somem, atalhos de
  teclado, miniplayer, tela cheia, **pular abertura/resumo** no
  momento certo e **próximo episódio automático** com contagem.
- **Música sem fim** — fila infinita que aprende seu gosto, letra
  karaokê, videoclipe e Modo Só Clipe, crossfade, equalizador e
  sleep timer.
- **TV ao vivo** com canais brasileiros e em português, favoritos e
  busca por nome.
- **Downloads offline** de música, filme e episódio, com progresso
  e notificação do sistema.
- **Perfis e sincronização** — cada pessoa com suas coisas, tudo
  sincronizado com TV e celular pela conta gratuita opcional.
  Sem conta, funciona do mesmo jeito, só neste PC.
- **Addons e fontes suas** — além das fontes dubladas que já vêm
  prontas, aceita addons compatíveis e serviços como Real-Debrid.

## Como usar

1. Baixe o pacote do seu sistema na
   [página de releases](https://github.com/robyy2k/lil-hub/releases/latest):
   `LilHub-PC-Windows.zip` ou `LilHub-PC-Linux.tar.gz`.
2. Extraia a pasta onde quiser.
3. Abra o **LilHub** (Linux) ou **LilHub.exe** (Windows). Pronto —
   sem instalador, sem configuração.

> Dica: no Linux, extraia com o botão direito → "Extrair aqui" ou
> pelo terminal: `tar -xzf LilHub-PC-Linux.tar.gz`

## Bom saber

- O Lil Hub não hospeda conteúdo: ele organiza e reproduz fontes
  públicas e os addons que você ativar, direto no seu computador.
  A disponibilidade pode variar conforme a fonte.
- Alguns arquivos em HEVC/x265 ou MKV podem não tocar no player do
  PC; o app prefere fontes compatíveis, troca sozinho quando uma
  falha e baixar o título também resolve.
- Título que só existe em streaming (HLS) não baixa como arquivo —
  o app avisa em vez de fingir.

## Para desenvolvedores

App Electron, código em [`pc/`](.):

```
npm install
npm start          # roda direto
npm test           # testes de sincronização e parsers (sem rede)
npm run pack:linux # pacote portátil Linux
npm run pack:win   # pacote portátil Windows
```

A configuração da conta sincronizada fica fora do repositório; cada
usuário entra com a própria conta. Veja o
[README principal](../README.md) para o projeto inteiro.
