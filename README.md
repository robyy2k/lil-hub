# Lil Hub

App Android nativo (Java puro, sem Gradle) de **música, rádio, TV ao
vivo e filmes/séries/anime**, em duas versões do mesmo código:
**TV/projetor** (D-pad) e **celular** (touch). Sem conta, sem
anúncios próprios e sem servidor do projeto — cada usuário resolve
os streams no próprio aparelho/IP, com as próprias contas e addons.

> **Aviso:** o Lil Hub é um cliente/agregador. Ele não hospeda
> conteúdo. As fontes são serviços públicos de terceiros e addons
> configurados pelo usuário; a disponibilidade e a legalidade do
> acesso a cada fonte são responsabilidade de quem usa. Respeite os
> termos de cada serviço e os direitos autorais aplicáveis.

## Funções

- **Música** — busca, álbuns/artistas, favoritos, playlists locais,
  letras sincronizadas (LRCLIB), autoplay/rádio por relacionadas,
  player em tela cheia e recomendações locais por perfil.
- **Lil Cine** — catálogo de filmes/séries/anime (Cinemeta), destaque
  rotativo, continuar assistindo, fontes dubladas PT-BR e legendadas,
  legendas configuráveis e decoder de áudio AC3/EAC3/DTS por software
  (FFmpeg LGPL) para aparelhos sem decoder de hardware.
- **TV ao vivo** — listas públicas (iptv-org, Pluto TV, Samsung TV
  Plus, LG Channels), playlist M3U própria e addons de TV.
- **Rádio mundial** (Radio Browser) e rádio de humor.
- **Perfis locais criáveis** — cada pessoa cria o seu (nome + cor),
  com gosto/recomendações separados, tudo no aparelho.
- **Players** — internos estilo IPTV/Cinema/Compacto e player externo
  (VLC, MX Player, Just Player, mpv ou outro app), com retorno de
  posição para o "continuar assistindo".
- **Addons Stremio** — gerenciador com validação de manifest,
  ativar/desativar/testar/remover; catálogos viram fileiras e addons
  de TV viram canais.

## Instalação

Baixe o APK da [release mais recente](../../releases/latest):

- `LilHub-TV.apk` — Android TV, projetor e TV box (controle/D-pad).
- `LilHub-celular.apk` — celular Android (touch).

Permita "instalar apps desconhecidos" se o Android pedir. Os APKs
são assinados com a chave pública AOSP (sideload), não com chave de
loja — atualizações instalam por cima mantendo as configurações.

## Configuração (tudo opcional, tudo no aparelho)

Nada pessoal vem embutido: tokens e links ficam só nos **Ajustes**
do seu aparelho e nunca são enviados ao projeto.

- **Real-Debrid** — Ajustes → Lil Cine e addons: cole seu token de
  `real-debrid.com/apitoken` para fontes Torrentio resolvidas.
- **Addons Stremio** — Ajustes → Lil Cine e addons → Adicionar addon:
  cole a URL do `manifest.json` do addon que você usa (inclusive os
  que exigem configuração pessoal). Addons públicos PT-BR sem conta
  já vêm listados e podem ser desativados/removidos.
- **Jellyfin/Plex** — URL + chave/token do seu servidor, se tiver.
- **Playlist própria** — URL de lista M3U de canais e/ou VOD.
- **Resolvedor opcional** — quem quiser pode hospedar o próprio
  (`resolver/resolver.py`, Python 3 + yt-dlp) e informar a URL em
  Ajustes → Música. Não é requisito: música e filme funcionam sem PC.

## Como as fontes funcionam

- **Música:** cadeia em camadas com sonda antes de tocar — proxy de
  instância Invidious pública, extrator InnerTube local, SoundCloud
  (HLS puro) e JioSaavn com match real; resolvedor do usuário como
  último recurso. Nenhuma fonte gratuita é garantia eterna: se uma
  cair, a cadeia pula para a próxima.
- **Filmes/séries:** addons Stremio (públicos e os do usuário),
  Pluto TV, Archive.org, biblioteca Real-Debrid/Jellyfin/Plex do
  usuário e lista VOD própria, numa lista ordenada e identificada.
  Dublado PT-BR é o padrão; espanhol rotulado como dublado é
  rejeitado pela trava de idioma do player.
- **TV ao vivo:** listas públicas e fontes do usuário, com dedupe e
  canal morto escondido automaticamente.

## Limites honestos

- Fontes públicas de terceiros podem cair, limitar ou mudar sem
  aviso; o app degrada para a próxima fonte, não quebra.
- Catálogo dublado depende das fontes/addons configurados.
- Sem serviço em primeiro plano: no celular, o Android pode pausar
  a música se matar o app em segundo plano por muito tempo.
- O decoder FFmpeg embarcado cobre áudio (AC3/EAC3/DTS/TrueHD etc.);
  vídeo continua no decoder de hardware do aparelho.

## Build

Requisitos: JDK 17, Android SDK com `build-tools;35.0.0` e
`platforms;android-30`, `curl`, `unzip`, `python3`, `base64`.

```sh
export ANDROID_HOME=$HOME/Android/Sdk   # ou ANDROID_SDK_ROOT
bash build.sh         # TV      -> build/JammifyTV.apk
bash build-phone.sh   # celular -> build/LilHub-celular.apk
```

Os scripts baixam as dependências (Google Maven/Maven Central) e
decodificam os binários versionados em base64 (ícone/banner e
`libffmpegJNI.so` por ABI). Os dois builds usam a pasta `build/`:
copie o APK de um antes de buildar o outro. Para recompilar o
`.so` do FFmpeg, veja `third_party/media3-ffmpeg-decoder/README.md`.

## Licença

Código do Lil Hub: **MIT** (veja `LICENSE`). Componentes de
terceiros mantêm as próprias licenças — AndroidX Media3 e Guava
(Apache-2.0), FFmpeg (LGPL-2.1-or-later, só decoders de áudio, sem
componentes GPL/nonfree). Detalhes em `THIRD_PARTY_NOTICES.md`.
Nenhum código GPL/AGPL foi copiado para este projeto.

Histórico de versões em `CHANGELOG.md`.
