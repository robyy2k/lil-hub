# Lil Hub

App Android nativo (Java puro, sem Gradle) de **música e
videoclipe, filmes/séries/anime dublados, TV ao vivo e rádio**,
em duas versões do mesmo código: **TV/projetor** (controle/D-pad)
e **celular** (toque). Sem anúncios próprios e sem conta
obrigatória — cada pessoa resolve as fontes no próprio aparelho,
com as próprias contas e addons. Conta opcional sincroniza
celular e TV.

> **Aviso:** o Lil Hub é um cliente/agregador. Ele não hospeda
> conteúdo. As fontes são serviços públicos de terceiros e addons
> configurados por quem usa; a disponibilidade e a legalidade do
> acesso a cada fonte são responsabilidade de quem usa. Respeite
> os termos de cada serviço e os direitos autorais aplicáveis.

## Instalação

Baixe o APK da [release mais recente](../../releases/latest):

- `LilHub-TV.apk` — Android TV, projetor e TV box (controle/D-pad).
- `LilHub-celular.apk` — celular Android (toque).

Permita "instalar apps desconhecidos" se o Android pedir. Os APKs
das releases são assinados com a chave pública AOSP (sideload),
não com chave de loja — uma versão nova instala por cima da
anterior mantendo suas coisas salvas.

## Atualização

Quando sair uma versão nova aqui no GitHub, o Lil Hub avisa:

- **dentro do app**, no máximo 1x por dia para a mesma versão,
  com **Atualizar agora** (abre direto o download do APK certo —
  TV ou celular), **Lembrar depois** e **Não lembrar desta
  versão**;
- **no celular**, também por notificação — tocar nela abre o
  download direto.

Para procurar na hora: **Ajustes → Sobre → Procurar atualização**.
Depois de baixar, abra o arquivo baixado e confirme a instalação.

## Funções

- **Música e videoclipe** — busca, álbuns/artistas, favoritos,
  playlists, letras sincronizadas, fila automática infinita que
  aprende seu gosto, recomendações locais por perfil, player
  completo com capa, alternância Música/Videoclipe sem perder
  a posição e **Modo Só Clipe** (botão 📺 Só clipes no player
  em tela cheia: fila só com músicas que têm videoclipe, um
  atrás do outro). No celular: mini player, notificação com controles
  (fundo da capa) e reprodução em segundo plano.
- **Lil Cine** — catálogo de filmes/séries/anime com destaque,
  continuar assistindo, busca e detalhe completo. Fontes
  **dubladas PT-BR primeiro** (dublado de verdade; espanhol
  rotulado como dublado é rejeitado) e legendadas, legendas
  configuráveis (tamanho, cor, fundo, posição, sincronia) e
  decoder de áudio AC3/EAC3/DTS por software (FFmpeg LGPL) para
  aparelhos sem decoder de hardware.
- **TV ao vivo com guia de programação (EPG)** — canais públicos
  brasileiros e mundiais, guia com o que está passando e o que
  vem depois, lembrete de programa (avisa dentro do app e por
  notificação no celular), canais favoritos/recentes e sua
  própria lista M3U.
- **Rádio mundial** (Radio Browser) e rádio de humor.
- **Addons Stremio embutidos e gerenciáveis** — fontes públicas
  PT-BR já vêm no app (King Cine, Kydra Web, FenixFlix e outras)
  e você pode instalar os seus colando o link: o app confere
  antes, mostra selos (já vem no app, só dublados, catálogos,
  filmes/séries/TV), ativar/desativar, prioridade (subir/descer),
  atualizar e remover. Addons que exigem link pessoal (ex.:
  FrostStream) têm atalho para pegar e colar o seu link — link
  pessoal nunca vem embutido.
- **Conta e sincronização (opcional)** — sem login o app funciona
  normalmente. Com conta, curtidas, histórico, favoritos,
  playlists, continuar assistindo, perfis e preferências ficam
  iguais no celular e na TV. Três caminhos, todos seus:
  pareamento na rede local (sem conta), seu projeto Firebase
  gratuito (veja [`firebase/README.md`](firebase/README.md)) ou
  seu servidor próprio (veja
  [`sync-server/README.md`](sync-server/README.md)). Entrar com
  Google na TV usa código + QR, e o celular pode aprovar o login
  da TV escaneando um QR.
- **Perfis locais criáveis** — cada pessoa cria o seu (nome +
  cor), com gosto e recomendações separados, tudo no aparelho.
- **Players** — internos (Clássico, IPTV, Cinema, Compacto) com
  faixas de áudio/legenda, velocidade, proporção, gestos e
  Picture-in-Picture no celular, ou player externo (VLC, MX
  Player, Just Player, mpv...) com retorno de posição.
- **Extras** — download de filme para assistir offline, sleep
  timer, crossfade e equalizador, controle da TV pelo celular na
  mesma rede, backup/restauração das suas coisas e aviso de nova
  versão (acima).

## Configuração (tudo opcional, tudo no aparelho)

Nada pessoal vem embutido: tokens e links ficam só nos **Ajustes**
do seu aparelho e nunca são enviados ao projeto.

- **Real-Debrid** — Ajustes → Contas e fontes: cole seu token de
  `real-debrid.com/apitoken` para fontes Torrentio resolvidas.
- **Addons Stremio** — Ajustes → Addons → Instalar addon: cole a
  URL do `manifest.json` do addon que você usa (inclusive os que
  exigem configuração pessoal).
- **Jellyfin/Plex** — URL + chave/token do seu servidor, se tiver.
- **Playlist própria** — URL de lista M3U de canais e/ou VOD.
- **Login/sincronização** — Ajustes → Sua conta. Para ativar o
  login Firebase num build seu, crie seu projeto gratuito e
  preencha `assets/firebase-config.json` local seguindo
  [`firebase/README.md`](firebase/README.md) (use
  `firebase/firebase-config.example.json` como modelo). Esse
  arquivo fica fora do Git e **nunca** deve ser publicado. Nos
  APKs das releases oficiais o login já vem funcionando: a
  configuração é injetada no build pelo segredo
  `LILHUB_FIREBASE_CONFIG_JSON` do GitHub Actions (nunca
  commitada), e o workflow falha se o segredo faltar, para
  nenhuma release sair sem login Google/e-mail.
- **Resolvedor opcional** — quem quiser pode hospedar o próprio
  (`resolver/resolver.py`, Python 3 + yt-dlp) e informar a URL em
  Ajustes → Música. Não é requisito: música e filme funcionam
  sem PC.

## Como as fontes funcionam

- **Música:** cadeia em camadas com sonda antes de tocar — proxy
  de instância Invidious pública, extrator local, SoundCloud
  (HLS puro) e JioSaavn com match real; resolvedor do usuário
  como último recurso. Nenhuma fonte gratuita é garantia eterna:
  se uma cair, a cadeia pula para a próxima.
- **Filmes/séries:** addons Stremio embutidos e os do usuário,
  Pluto TV Brasil, Archive.org, biblioteca
  Real-Debrid/Jellyfin/Plex do usuário e lista VOD própria, numa
  lista ordenada e identificada. Dublado PT-BR é o padrão.
- **TV ao vivo:** listas públicas (iptv-org, Pluto TV Brasil,
  Samsung TV Plus Brasil, LG Channels Brasil) e fontes do
  usuário, com dedupe, guia de programação e canal morto
  escondido automaticamente.

## Limites honestos

- Fontes públicas de terceiros podem cair, limitar ou mudar sem
  aviso; o app degrada para a próxima fonte, não quebra.
- Catálogo dublado depende das fontes/addons configurados.
- O login Firebase funciona nas releases oficiais (configuração
  injetada no build via segredo do Actions, fora do código) e
  em builds próprios com `assets/firebase-config.json` local.
  Sem conta, o app funciona normalmente e o pareamento local
  continua disponível.
- O decoder FFmpeg embarcado cobre áudio (AC3/EAC3/DTS/TrueHD
  etc.); vídeo continua no decoder de hardware do aparelho.

## Build

Requisitos: JDK 17, Android SDK com `build-tools;35.0.0` e
`platforms;android-30`, `curl`, `unzip`, `python3`, `base64`.

```sh
export ANDROID_HOME=$HOME/Android/Sdk   # ou ANDROID_SDK_ROOT
bash build.sh         # TV      -> build/LilHub-TV.apk
bash build-phone.sh   # celular -> build/LilHub-celular.apk
```

Os scripts baixam as dependências (Google Maven/Maven Central) e
decodificam os binários versionados em base64 (ícone/banner e
`libffmpegJNI.so` por ABI). Os dois builds usam a pasta `build/`:
copie o APK de um antes de buildar o outro. Para recompilar o
`.so` do FFmpeg, veja `third_party/media3-ffmpeg-decoder/README.md`.

Assinatura: por padrão, a chave pública AOSP (sideload, igual às
releases). Para assinar com chave própria, defina
`LILHUB_KEYSTORE`, `LILHUB_KEY_ALIAS`, `LILHUB_KS_PASS` e
`LILHUB_KEY_PASS` no ambiente — trocar de assinatura exige
reinstalar o app uma vez.

## Licença

Código do Lil Hub: **MIT** (veja `LICENSE`). Componentes de
terceiros mantêm as próprias licenças — AndroidX Media3, Guava e
ZXing (Apache-2.0), FFmpeg (LGPL-2.1-or-later, só decoders de
áudio, sem componentes GPL/nonfree). Detalhes em
`THIRD_PARTY_NOTICES.md`. Nenhum código GPL/AGPL foi copiado para
este projeto.

Histórico de versões em `CHANGELOG.md`.
