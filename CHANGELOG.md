# Histórico de versões

Registro de desenvolvimento do Lil Hub (mais recente primeiro).

## Atualização dentro do app, busca/home novas e instaladores PC (v2.37.29 / PC v2.0.19)

- **Atualização dentro do app**: quando sai versão nova, o Lil Hub
  avisa, baixa em segundo plano e já mostra a tela de instalar, sem
  abrir o GitHub (celular, TV/projetor e Android TV, inclusive a
  edição Segura).
- **Busca**: nome de álbum mostra o álbum primeiro, com as músicas
  depois; sugestões enquanto digita e resultado mais rápido.
- **Início pelo seu gosto**: home de Música e do Lil Cine montadas
  pelo que você ouve e assiste, saudação conforme a hora, rolagem
  infinita sem repetir; destaque do cinema com o que está em alta e
  lançamentos, renovando todo dia e com deslize lateral.
- **TV ao vivo**: favoritos sincronizados no topo, grade revisada
  com mais canais funcionando e interface confortável no celular.
- **Personalização**: skins prontas (incluindo Preto AMOLED) e
  cores de destaque em Ajustes; Perfil na barra inferior; foto de
  perfil pronta ou da galeria, sincronizada entre aparelhos.
- **Artista e álbum**: página completa do artista (história,
  álbuns, populares, playlists com participação, rádio do artista)
  e página do álbum com salvar na biblioteca.
- **Videoclipe** com os controles do player de música adaptados ao
  vídeo; animes com nome em português na grade.
- **PC v2.0.19**: instalador Windows, AppImage e .deb para Linux,
  além dos pacotes portáteis.

## Modo Só Clipe + videoclipe sem tela preta (v2.26.0)

- Novo Modo Só Clipe no player em tela cheia (botão 📺 Só
  clipes): fila só com músicas que têm videoclipe, um atrás
  do outro, puxando de curtidas/histórico; sem clipe pula
  sozinho e clipe que falha vai pro próximo.
- Correção do videoclipe preto na troca de faixa: superfície
  de vídeo reaproveitada entre músicas, capa na tela até o
  primeiro frame e vigia de "som sem imagem" que reanexa a
  imagem, tenta qualidade reserva e só depois volta pra
  música. TV v2.26.0 (code 103), celular v2.26.0 (code 104).

## Login Google no celular (v2.25.1)

- No celular, Entrar com Google abre direto o link do Google
  (já com o código) no navegador do aparelho, sem QR para
  escanear com o próprio celular; autorizar e voltar termina a
  entrada sozinho no app (botão Abrir o Google, código de
  reserva e Cancelar na tela). Na TV/projetor continua o QR
  grande com link direto + código digitável.

## Aviso de nova versão (v2.25.0)

- O app confere em segundo plano a release mais recente do
  GitHub e avisa dentro do app (máx. 1x/dia por versão, com
  Atualizar agora / Lembrar depois / Não lembrar desta versão)
  e por notificação no celular. Atualizar abre direto o
  download do APK certo (TV ou celular). Botão manual em
  Ajustes → Sobre → Procurar atualização.

## Menu de addons estilo Nuvio (v2.24.0)

- Instalar addon no topo (colar link, o app confere antes),
  atalhos do FrostStream e Addons instalados em cards com
  logo/inicial, nome e versão, endereço, selos, chave
  Ativo/Desativado e ações por addon (Atualizar, Subir/Descer,
  Só dublados, Remover com confirmação).

## Fontes dubladas PT-BR embutidas (v2.23.0)

- Fontes públicas sem conta/link pessoal já embutidas com
  prioridade para dublado PT-BR de verdade: King Cine, Kydra
  Web, FenixFlix, Nika (anime), Pluto TV Brasil, HdHub, Brazuca
  Torrents e MediaFusion; Torrentio só com o Real-Debrid da
  própria pessoa; Archive.org; Samsung TV Plus BR / LG Channels
  BR na TV ao vivo. Addons de link pessoal continuam manuais.

## Videoclipe e FenixFlix pré-configurado (v2.22.0)

- FenixFlix entra pré-configurado uma vez, sem duplicar quem já
  tinha o seu. Videoclipe: TV começa em 480p (celular 720p),
  busca de formatos com duas tentativas e watchdog com progresso
  em vez de desistir em tempo fixo.

## Login com QR code (v2.21.0)

- Entrar com Google na TV mostra QR do link direto com o código;
  entrar pelo celular aprova o login da TV escaneando um QR
  (sessão de 5 minutos, uso único, conta cifrada na rede local).
  QR gerado no aparelho com ZXing core.

## Videoclipe, cache em disco e login (v2.20.x)

- Alternância Música/Videoclipe, cache de fontes em disco e
  login opcional configurável pelo desenvolvedor
  (`assets/firebase-config.json` local, fora do Git).

## Fila infinita, notificação Fundo da capa e nome Lil Hub (v2.14.1)

- Fila automática infinita que aprende o gosto (curtidas,
  playlists e histórico como base), controle de notificação com
  a capa tingindo o cartão e o nome do app virou Lil Hub de vez.

## Ajustes por menus, players e celular Aurora Glass (v2.4.0–v2.9.1)

- Ajustes divididos em menus específicos, player Interno
  Clássico, seek fino progressivo, gestos e PiP, interface
  celular Aurora Glass, canais em grade, Pluto TV corrigido,
  proporção até 4:3 e rolagem infinita sem repetir.

## Players, fontes e perfis (v2.2.0–v2.3.x)

- Players internos (IPTV/Cinema/Compacto) e externo, fontes
  Archive.org/biblioteca Real-Debrid/Jellyfin/Plex/M3U, perfis
  criáveis e canais King Cine/Kydra/Pluto/Samsung/LG.

## Fontes PT-BR da varredura (v2.2.0)

Varredura testada em 16/12/2026; entrou o que provou tocar
dublado PT-BR sem conta/chave:

- **King Cine + Kydra Web** (addons Stremio públicos, sem conta):
  entram uma vez no gerenciador de addons (ativar/desativar/
  remover vale e não volta). King é o principal (ex.: Esqueceram
  de Mim 17 fontes, 11 dubladas; Simpsons T1E1 8-9), Kydra a
  reserva (mesmos backends, menos fontes). Não são "só dublados":
  o rótulo de cada fonte decide dublado x legendado, espanhol
  segue rejeitado. `proxyHeaders` (Referer/UA/Origin, do
  `behaviorHints` e do campo `headers`) são repassados ao player
  interno e ao externo (array `headers` do MX + `http-referrer`/
  `http-user-agent` p/ VLC/mpv); URL com espaço/não-ASCII é
  URL-encodada sem tocar na query assinada; HLS disfarçado
  (`/m3u8/`, `master.txt`) é reconhecido como HLS. O catálogo de
  TV do King Cine vira canais na TV ao vivo (gênero = categoria,
  headers respeitados ao tocar).
- **Pluto TV Brasil** (anônimo, sem conta): boot devolve JWT de
  ~8h e os servidores da região do IP (no aparelho BR, catálogo
  BR dublado PT). No Lil Cine: fileiras das primeiras categorias
  do VOD, busca própria dentro da busca do Lil Cine, detalhe com
  temporadas/episódios e fonte no detalhe de título comum quando
  a busca casa título/ano. Na TV ao vivo: fonte "Pluto TV
  Brasil" (guide/channels + stitch HLS). Anúncios SSAI do
  serviço são mantidos (é o modelo grátis do usuário), sem Widevine.
  Liga/desliga em Ajustes > Lil Cine e addons (catálogo) e
  Ajustes > TV ao vivo (canais).
- **Samsung TV Plus Brasil** (159 canais) e **LG Channels
  Brasil** (só os 42 canais `(BR)` filtrados dos 1286 da lista
  mundial) como fontes próprias da TV ao vivo, ligadas por
  padrão; LG mundial continua fonte separada, desligada por
  padrão. Headers `#EXTVLCOPT` das listas são respeitados.
- **Sessão Fechada/GuIndex**: só como link pessoal configurado
  pelo usuário no gerenciador de addons (nada embutido).
- **Painel-ASO/Abyss dublado**: NÃO entrou nesta rodada. Desenho
  p/ próxima: `painel-aso.sbs/filme/{imdb}` lista players
  "Dublado"; o Abyss exige proxy loopback local com AES-CTR
  (cabeça de 64 KiB + chunks decifrados servidos em
  `127.0.0.1`), ou seja, um servidor HTTP local no app +
  decriptação por faixa — complexo e com risco de quebrar o
  player; King/Kydra/Pluto cobrem o dublado enquanto isso.
- **Rejeitados com prova** (não integrar): SuperFlixAPI/
  StreamBetter/MegaEmbed/RedeFlix (Turnstile/Cloudflare/chave),
  UPNS (API morta), Tubi/ViX (fora do Brasil), Mercado Play/
  Globoplay/Tela Brasil (login+DRM), Iracemaflix Xtream (risco)
  e embeds só legendados vendidos como dublados.
- TV v2.2.0 (code 57), celular v2.2.0 (code 58).

## Players novos, fontes alem dos addons e perfis criaveis (v2.1.0)

Pedidos do usuário 16/12: players novos igual apps IPTV + player externo
com VLC (nao so configuracao do player atual), varredura completa
de fontes de filmes alem dos addons, e perfis sem nomes pre-definidos
(cada pessoa cria o seu).

- **Ajustes > Player de video > Player**: Interno IPTV (novo: dock
  solido + barra de info no topo, estilo apps IPTV, no Lil Cine e na
  TV ao vivo), Interno Cinema (minimalista de antes), Interno
  Compacto (so o essencial), Externo VLC / MX Player / Just Player /
  mpv / escolher app. Persistido, vale Lil Cine + TV ao vivo.
- **Player externo de verdade**: Intent ACTION_VIEW com titulo,
  posicao, legenda PT (subs/subs.enable/subtitles_location) e headers
  (MX). Retorno de posicao lido (extra_position do VLC, position do
  MX/Just/mpv; sem retorno, estima pelo tempo decorrido) e gravado no
  Continuar assistindo. App nao instalado: aviso honesto + botao
  instalar. Ajustes mostram quais externos estao instalados.
- **Motores embarcados avaliados**: libVLC e LGPL mas +21-27 MB por
  ABI (APK ~5x maior); libmpv e GPL-3.0 no app inteiro; IJKPlayer
  morto (FFmpeg 2017). Por isso o motor alternativo entra como player
  externo (mesmo VLC/mpv, sem inchar nem contaminar licenca) e o
  interno segue Media3 + FFmpeg LGPL p/ AC3/EAC3/DTS.
- **Fontes alem dos addons**, integradas na mesma lista ordenada:
  Archive.org (busca por titulo/ano, arquivo direto com Range;
  medido: busca + metadata + Range 206; dublado PT existe em
  classicos/uploads, catalogo nao e lancamento), biblioteca Real-
  Debrid do usuario (downloads/torrents do usuário, unrestrict), Jellyfin
  do usuario, Plex do usuario (URL+token novos nos Ajustes) e lista
  VOD M3U do usuario (URL nos Ajustes, busca por nome/episodio).
  Embeds publicos (vidsrc etc.) descartados com prova: dominios
  rotacionam, Cloudflare/JS ofuscado, audio EN sem dublado, HLS com
  trava de referer. Pluto/Tubi/Plex free: API fechada (401/DRM).
- **Perfis criaveis**: sairam os nomes pre-definidos. Nasce
  "Perfil 1" + Convidado; criar (nome + cor do avatar), trocar,
  renomear, trocar cor e apagar (com confirmacao) em Ajustes >
  Perfil. Gosto separado por perfil; o aprendizado antigo migra
  para Perfil 1..N sem perder nada e sem nome pessoal no codigo.
- TV v2.1.0 (code 56), celular v2.1.0 (code 57).

## Grande rodada (v2.0.0/v2.0.1)

Pedido do usuário 16/12: tirar configuracoes inuteis, configuracoes
que mexem de verdade (inclusive opcoes de player tipo apps
IPTV), addons Stremio de verdade, corrigir o foco do destaque
e varredura completa de canais/fontes.

- **Ajustes limpos**: sairam Wake-on-LAN (cancelado), textos
  decorativos e o resolvedor como caminho principal (virou um
  campo avancado opcional em Musica). Categorias: Perfil,
  Lil Cine e addons, Player de video, Musica, TV ao vivo, Sobre.
- **Player de video**: perfil de buffer (Rapido/Equilibrado/
  Estavel), decoder de audio (Automatico/Software primeiro/So
  hardware), proxima fonte automatica, proximo episodio
  automatico, tempo de esconder controles, velocidade,
  legenda padrao + tamanho/fundo/cor/posicao/sincronia.
  Buffer/decoder valem ao reabrir o app.
- **Lil Cine**: modo padrao dublado/legendado (foco inicial no
  detalhe e botao do destaque) e qualidade preferida
  (Automatica/4K/1080p/720p) ordenando fontes e limitando a
  resolucao adaptativa.
- **Musica**: qualidade do audio (Automatica/Economica AAC/
  Alta Opus) e radio automatica liga/desliga.
- **Addons Stremio de verdade**: gerenciador em Ajustes com
  adicionar por link (valida o manifest antes de salvar),
  ativar/desativar, testar (versao/recursos/catalogos),
  marcar "so dublados" e remover. Migra FrostStream/FastCine/
  extras antigos sem perder nada. Catalogos movie/series dos
  addons viram fileiras no Lil Cine, catalogo com busca entra
  na busca do Lil Cine, streams entram no detalhe/fontes e
  addon com catalogo tv/channel vira canal na TV ao vivo
  (stream resolvido ao tocar).
- **Foco do destaque deterministico**: busca <-> destaque <->
  fileiras, um toque por degrau. Antes o focusSearch as vezes
  pulava o destaque e exigia dois cimas pra chegar na busca.
- **TV ao vivo multi-fonte**: iptv-org Brasil + Portugues +
  Portugal ligados por padrao (~511 canais unicos medidos,
  antes 409), categorias mundiais (filmes/noticias/esporte/
  infantil/musica/documentario) e FAST LG Channels opcionais
  em Ajustes, playlist M3U propria do usuario, addons de TV,
  dedupe por URL, BR conhecidos primeiro, canal que falha ao
  tocar e marcado como morto (escondido ou "offline?") e
  pula pro proximo se a proxima fonte automatica estiver ligada.
  v2.0.1: catalogo so-de-busca nao entra na home, addon que
  pede configuracao avisa ao adicionar e fonte opcional USA TV
  Next (addon Stremio publico verificado, 169 canais).

## Destaque editorial integrado (v1.9.9)

Pedido do usuário 16/12 com foto: destaque do Lil Cine parecia
desconexo da interface e sinopse grande fazia os botoes
sumirem. Ele escolheu o conceito 1 (editorial integrado) das
3 previas em prévias internas.

- Cartao emoldurado na grade (margens das fileiras, cantos
  redondos, borda discreta), backdrop com veu geral + veu
  forte a esquerda e embaixo fundindo no preto da tela (sem
  faixa branca) e brilho verde discreto no canto.
- Slots de altura FIXA: titulo 2 linhas ancorado embaixo,
  meta 1 linha, motivo em verde 1 linha (texto encurtado:
  "Porque voce assistiu X" / "Novidade em alta agora"),
  sinopse 2 linhas com reticencias. Sinopse grande nao
  empurra mais nada; botoes Assistir dublado/Detalhes/
  Fontes/+ Minha lista ancorados no rodape, sempre visiveis.
  Causa do estouro: texto renderiza ~1,9x o tamanho nominal,
  entao os tamanhos do destaque foram recalibrados.
- Selo so "DESTAQUE", bolinhas ativa verde/inativas cinza,
  miniaturas maiores com titulo e borda verde na ativa,
  rotacao de 9s e D-pad/toque mantidos. Celular adaptado
  (cartao com margens, acoes rolaveis, bolinhas acima delas).
- TV v1.9.9 (code 53), celular v1.9.9 (code 54).

## Filme/serie sem PC: decoder AC3/EAC3/DTS por software (v1.9.8)

Pedido do usuário 16/12: mesma analise das musicas p/ filmes pararem de
depender do PC. Problema: projetor de referência nao decodifica AC3/EAC3/DTS por
hardware; fonte assim dependia de transcode AAC no resolvedor.

Investigacao: Stremio/Kodi/VLC/mpv/Nova/Just Player todos embutem
FFmpeg e decodificam por software. Artefatos prontos
(org.jellyfin.media3:media3-ffmpeg-decoder,
io.github.anilbeesetti:nextlib-media3ext) sao GPL-3.0 e sem versao
casada com media3 1.4.1. Transcode Real-Debrid/TorBox exige id da
conta (fontes de addon vem como link direto, sem id) e dependeria
do servico. Preferir AAC nao resolve: amostra Torrentio 16/12
Home Alone 411 fontes (AAC 30, AC3 39, DTS 55, DDP 14), Dune 2
468 (AAC 42, DDP 64, AC3 31, DTS 16) — AAC e minoria.

Solucao implementada: modulo oficial media3 `decoder_ffmpeg`
1.4.1 (Apache-2.0, vendorizado em third_party/) + FFmpeg 6.0
compilado por nos so com decoders de audio LGPL (ac3, eac3, dca,
truehd, mlp, aac, alac, flac, mp3, opus, vorbis, amr, pcm), sem
--enable-gpl/nonfree. `.so` arm64+armv7 em libs/ffmpeg/ (~1,7 MB
por ABI; APK 2,46 -> 5,85 MB). Player com
EXTENSION_RENDERER_MODE_ON: hardware primeiro, FFmpeg so quando o
aparelho nao decodifica. Procedencia/rebuild/licencas em
third_party/media3-ffmpeg-decoder/README.md.

Com isso o PC saiu do caminho dos filmes: fonte toca direto
(AC3/EAC3/DTS decodifica no aparelho), sem sonda ffprobe p/
verificar idioma na TV (mesmo caminho sem PC do celular: addon so
de dublados primeiro, rotuladas PT-BR depois, trava de idioma no
player pula espanhol). Sonda/transcode pelo resolvedor viraram
ultimo recurso se tudo falhar e ele estiver configurado.
TV v1.9.8 (code 52), celular v1.9.8 (code 53). Teste que vale:
filme dublado AC3 no projetor com PC desligado, com som.

## Animacao de carregamento, sem fonte na tela cheia (v1.9.7)

Pedido do usuário 16/12: aplicar as correcoes (sem PC, play rapido) no
projetor, animacao enquanto carrega em vez de texto "fonte
falhou", e sem indicativo de fonte no player de musica em tela
cheia.

- **Overlay de carregamento** (spinner verde + ponto pulsante +
  "Carregando", visual Lil Hub, sem foco/clique): aparece ao
  comecar musica/filme, no buffering e em toda troca de fonte;
  some ao tocar (READY/playing), ao pausar e nos desfechos
  finais, com trava de seguranca de 45s.
- **Troca de fonte silenciosa**: sairam os toasts intermediarios
  ("Fonte falhou/bloqueada, tentando outra...", "Buscando/
  Verificando/Preparando fontes...", idioma/audio trocando).
  Erro so aparece se todas as fontes falharem de verdade, com
  mensagem honesta; lista de fontes/sem dublado escondem o
  spinner. Vale TV e celular, musica e Lil Cine.
- **Player de musica em tela cheia sem "Fonte: ..."** (o
  indicativo continua no player de filme, onde ele pediu).
- TV v1.9.7 (code 51), celular v1.9.7 (code 52).

## Reproducao ainda mais rapida (v1.9.6)

Relato: v1.9.5 funcionou, mas 5-8s pra comecar/trocar. O que
restava era a sonda alem de 1 MiB antes do play (a instancia
busca aquele pedaco e o player reabria a URL do zero) + esperar
a sonda dos dois itags + buffer de 1s.

- **Play otimista**: a primaria provada (proxy Invidious, itag
  140 AAC) toca direto, sem sonda no caminho critico. Watchdog
  de 5s sem comecar, erro do player ou stall de 7s no meio caem
  pra proxima fonte e depois pra cascata completa de sempre,
  preservando a posicao (nao reinicia do zero). Se o proxy
  falhar, fica 10 min no caminho com sonda antes de tentar o
  otimista de novo (saude do proxy persistida).
- **Pre-conexao**: ao abrir o app e a tela de Musica, uma
  chamada leve aquece DNS/TLS/keep-alive com a instancia.
- **Buffer inicial menor**: 450ms pra comecar, 1,2s apos
  rebuffer, prioridade tempo sobre tamanho; timeouts de
  conexao do player 4s/10s.
- **Pre-busca das proximas 3** da fila, escalonada e atrasada
  (2,5s/9s) pra nao competir com o inicio da atual; a sonda
  tambem aquece o cache da instancia p/ aquelas faixas. Cache
  de candidatos continua 30 min em memoria (a URL do proxy e
  deterministica pelo id, cache persistente nao ganharia nada;
  a saude do proxy e a fonte boa ja persistem).
- Sonda do caminho rapido virou corrida: primeira que passar
  toca, sem esperar o outro itag; timeout 3s.
- Logs por etapa: "play otimista", "etapa +Xms", "tempo ate
  tocar Xms fonte=...", "watchdog/stall" p/ conferir no aparelho.

Ordem de fontes, fallbacks, Lil Cine e interface intactos.

## Reproducao rapida (v1.9.5)

Relato: 10-15s pra comecar/trocar no celular. Causa: a primaria
provada (proxy Invidious, URL instantanea) so era sondada DEPOIS de
montar VISIONOS + poToken (7+ clients) + InnerTube (5) + Saavn +
SoundCloud em sequencia, somando timeouts, + buffer padrao do player.

- Caminho rapido: sonda o proxy 140/251 em paralelo (Range 1 KB alem
  de 1 MiB, timeout 4s), primeira que passar toca. Cascata completa
  so se o proxy falhar — e agora em paralelo, teto de 12s, timeouts
  InnerTube 5/7s.
- Cache de candidatos por musica (30 min): voltar/trocar pra ja
  resolvida e instantaneo.
- Pre-busca da proxima da fila enquanto a atual toca.
- Buffer inicial curto no ExoPlayer (~1s pra comecar).
- Log de tempo de resolucao ("resolve rapido ... ms") p/ conferir.

## Musica sem PC: cadeia provada, WoL cancelado (v1.9.4)

Wake-on-LAN cancelado pelo o usuário (15/12: nem na mesma rede acordou).
O app nao acorda PC ao abrir nem p/ musica/filme; resolvedor virou
ultimo fallback opcional nas duas versoes, nunca requisito.

Investigacao (GitHub/apps: Metrolist, NewPipe/PipePipe, InnerTune,
ViMusic/RiMusic mortos, Spotube, Harmony/Musify, LibreTube/Piped,
Invidious, yt-dlp, youtubei.js/BgUtils, JioSaavn/Audius/SoundCloud)
+ testes medidos das aceitacao (VOGUE, Nonstop, Janice STFU) e BR:

- **Primaria provada: Invidious com proxy `local=true`**
  (`/latest_version?id=&itag=140&local=true`): entregou as 3 de
  aceitacao + Matue/Anitta oficiais, 2,6 MB medidos com Range 206,
  sem poToken no aparelho e sem amarrar no IP do usuário. Antes o app
  usava a URL googlevideo direta da instancia (estrangulada/cortada).
  Ressalva: e uma instancia publica doada, pode cair — por isso a
  cadeia abaixo, com sonda alem de 1 MiB antes de tocar.
- **Cascata local**: VISIONOS -> poToken WebView (binding videoId,
  so clients web compativeis) -> clients InnerTube. Nenhuma lib
  embarcada resolve sozinha: NewPipeExtractor exigiria GPLv3 no app
  todo + patch p/ Android 11; yt-dlp embarcado +30-55 MB e nao
  minta poToken. Tecnicas replicadas, codigo GPL nao copiado.
- **SoundCloud HLS puro** (novo): uploads nao-oficiais completos;
  oficial SNIP (preview 30s) e HLS criptografado descartados,
  duracao/titulo validados, client_id extraido em runtime.
- **JioSaavn**: tecnica perfeita (AAC 320 direto), catalogo nao
  serve (0/3 aceitacao, sem trap BR oficial) — fica como fallback.
- Piped: instancias publicas com streams 500 (IP bloqueado) hoje.
  Audius/iTunes/Deezer: catalogo errado ou so preview 30s.

Nenhuma fonte gratuita e garantia eterna; a mitigacao e a cadeia
com sonda >1 MiB e fallback automatico, sem PC ligado.

## Crash do player: dependência faltando (v1.9.3, TV + celular)

Causa exata do fechamento ao abrir filme (print do registro de crash
em Ajustes → Sobre): `NoClassDefFoundError:
androidx/collection/CircularIntArray` no
`AsynchronousMediaCodecCallback` do media3 — a dependência runtime
`androidx.collection` não estava embutida no APK (só a Guava). O
mesmo caminho de codec explica o crash da música em tela cheia.

- Embutidas todas as dependências runtime do media3 1.4.1 (POM
  oficial): **collection 1.2.0**, **annotation 1.3.0** (a que estava
  era só a experimental, sem `Nullable` etc.), **core 1.8.0**,
  **exifinterface 1.3.6**, **media3-database 1.4.1** e as
  transitivas versionedparcelable/lifecycle-common/
  concurrent-futures.
- Auditoria de classes referenciadas × definidas em todos os jars:
  nenhuma classe runtime faltando (restam só anotações de retenção
  CLASS, ignoradas em runtime, e classes `android.*` de API 31+
  protegidas por checagem de SDK).
- `build.sh`/`build-phone.sh` baixam essas libs do Google Maven se
  faltarem em `libs/x/<nome>/classes.jar` — build reproduzível.
- Prova: `dexdump` nos dois APKs mostra
  `Class descriptor: 'Landroidx/collection/CircularIntArray;'`.

## Correções de crash (v1.9.2, TV + celular)

Relato: app fechando ao abrir filme/série e música em tela cheia
(celular). Auditoria dos dois caminhos + proteções de verdade:

- Campos de música/título/fonte inicializados (nenhum caminho
  dereferencia `null`: álbum, sinopse, backdrop, URL de fonte).
- Imagens: download com teto de tamanho, bitmap de fundo menor
  (768) e decodificação limitada em pixels; `OutOfMemoryError`
  numa capa não derruba mais o app. Celular com `largeHeap`.
- Callbacks de rede protegidos: erro ao montar uma tela vira aviso
  honesto ("Algo falhou ao carregar esta tela"), não crash.
- Título da música em tela cheia agora aparece (estava vazio);
  guards no detalhe do Lil Cine, no player de vídeo (surface) e
  nos logs de reprodução.
- **Registro de crash**: se fechar de novo, o rastro fica salvo e
  aparece na próxima abertura e em **Ajustes → Sobre**, para
  diagnosticar com a causa real.

## Wake-on-LAN: o PC dorme, o app acorda (v1.9.1, TV + celular)

O PC do resolvedor não precisa ficar ligado o dia todo. Com o MAC da
placa cabeada do usuário em **Ajustes → Música e resolvedor →
Wake-on-LAN: MAC do PC**, o app acorda o PC sozinho:

- **Ao abrir o app** e **ao precisar do resolvedor** (música na TV;
  filme/série no Lil Cine; no celular em segundo plano, sem atrasar
  o modo sem PC): se o `/health` do resolvedor não responde, o app
  manda o magic packet (broadcast UDP na rede local, até 3 rodadas),
  mostra **"Acordando o PC…"** e espera o resolvedor responder por
  até ~60s, sem travar a interface. Se não acordar, avisa honesto:
  **"PC não acordou — confira cabo/BIOS"**. Sem loop: uma tentativa
  por vez e, se falhar, só de novo depois de 2 min (ou pelo botão
  **Acordar o PC agora** nos Ajustes).
- **Toggle** "Acordar o PC automaticamente" (ligado por padrão;
  desligado = só manual). Nenhum MAC vem embutido: fica só nas
  configurações do aparelho.
- **Fora de casa**: broadcast não atravessa a internet. O campo
  opcional **Relay Wake-on-LAN (URL)** chama um aparelho sempre
  ligado na casa (via Tailscale) que dispara o pacote na LAN —
  script pronto em `resolver/wol-relay.py`. Sem relay ligado, fora
  de casa não acorda; em casa funciona direto.
- **No PC** (CachyOS/Linux): `bash resolver/setup-wol-pc.sh` detecta
  a placa cabeada e o MAC, ativa o magic packet de forma persistente
  (boot + resume), configura suspensão só após 30 min ocioso
  (economia sem derrubar uso normal) e garante o resolvedor subindo
  ao acordar. Detalhes na seção **Wake-on-LAN** abaixo.

## Versão celular touch + modo sem PC (v1.9.0)

Mesmo app e mesmas funções da TV (música, Lil Cine dublado/legendado,
TV ao vivo, rádio, busca por menu, algoritmo/perfis, ajustes por
categoria, fontes/addons configuráveis), com a interface adaptada para
o toque:

- **Navegação inferior** (Início, Música, Lil Cine, TV ao vivo, Mais),
  sem depender de D-pad/foco; listas roláveis com o dedo e botões
  grandes de toque.
- **Mini player embaixo** (padrão mobile), acima da navegação; toque
  nele abre o player de música em tela cheia (capa grande, letra,
  seek e controles tocáveis, rolável em paisagem).
- **Player de vídeo por toque**: 1 toque mostra/esconde, 2 fecha,
  arrastar a barra busca, faixa de áudio, legendas configuráveis,
  velocidade, próximo episódio, fontes e botão **Girar**
  (retrato/paisagem). TV ao vivo com botões de canal na tela.
- **Busca com o teclado do sistema** (digitar/colar), com o seletor
  Todos/Filmes/Séries do Lil Cine e busca própria de cada menu.
- Mesmo visual Lil Hub (preto/verde, grade editorial adaptada ao
  retrato). Package **`com.lilgoat.jammifytv.phone`** — instala no
  celular sem conflito com a versão TV. Build: `bash build-phone.sh`
  → `build/LilHub-celular.apk`.

### Sem PC, fora de casa (padrão no celular)

- **Música**: cadeia sem resolvedor primeiro — extrator local
  (VISIONOS/IOS e outros clients), Invidious e JioSaavn com match
  real. O resolvedor hospedado vira só o **último fallback opcional**,
  se estiver configurado e alcançável.
- **Lil Cine**: fontes Real-Debrid/addons **diretas**, sem sonda nem
  transcode pelo PC. Addons só de dublados primeiro, depois fontes
  rotuladas PT-BR (espanhol rejeitado; a trava de idioma do player
  confere a faixa real e pula se não for português). O app detecta
  os codecs de áudio do aparelho (`MediaCodecList` — muitos Android
  decodificam AC3/EAC3 por hardware) e prefere áudio compatível
  (AAC/MP3/Opus e o que o celular suportar). Se só houver fonte
  incompatível, avisa honestamente e tenta a próxima — nada é
  convertido num computador.
- Tokens/links continuam só nos **Ajustes** do aparelho (nada pessoal
  embutido). Ajustes → Música e resolvedor / Lil Cine explicam o modo
  sem PC e os codecs detectados.

## Busca do Lil Cine no topo, Biblioteca e Ajustes por categoria (v1.8.6)

- **Busca do Lil Cine mais alta**: título, campo, seletor e teclado
  ficam na coluna da esquerda e os resultados começam logo abaixo do
  cabeçalho, aproveitando a tela. Novo seletor **Todos / Filmes /
  Séries** filtra a busca.
- **Relógio**: na tela inicial, data e hora voltam para o **canto
  direito**; nos outros menus ficam no meio, com o mini player no canto.
- **Biblioteca sem corte e preenchida**: cards mais altos (a contagem
  não corta mais), segunda fileira (Continuar assistindo, Minha lista,
  Rádio de humor) e prévia "Continue ouvindo".
- **Ajustes reformulados por categoria**: Perfil e recomendações,
  Lil Cine e fontes, Música e resolvedor, Reprodução e legendas e
  Sobre — lista de categorias à esquerda e painel à direita, com
  velocidade e configuração de legendas editáveis ali também.

## Busca sem faixa vazia e mini player inteiro (v1.8.5)

- Removido o texto "Buscando..." das telas de busca; filmes, séries e
  músicas sobem e aproveitam a tela, sem faixa vazia acima dos
  resultados.
- **Mini player com altura de verdade**: host mais alto, padding
  inferior e sem clip — barrinha, bolinha de andamento e contorno
  aparecem inteiros.

## Ajustes do teste com fotos (v1.8.4)

- **Busca aproveitando a tela**: cabeçalho compacto na tela de busca e
  teclado preenchendo a altura útil ao lado dos resultados, sem faixa
  morta embaixo nem título cortado.
- **Mini player**: bolinha de andamento inteira (thumb menor, respiro
  nas pontas e altura suficiente).
- Frase "Música, cinema e TV num lugar só" **só na tela inicial**.
- **Destaque do Lil Cine limpo**: selo apenas "DESTAQUE" (sem "do seu
  gosto"/"novidade", sem selo "DUBLADO PT-BR" e sem o texto
  "Passando..." — ficam só as bolinhas e as miniaturas).
- **Um ↑ do destaque/conteúdo chega direto na busca** do menu, sem
  paradas intermediárias.

## Mini player, busca no lugar do player e destaque rotativo (v1.8.3)

- **Player de música completo só na tela inicial e na Música.** Nos
  outros menus ele vira **mini player no canto superior direito** (onde
  ficavam hora/data), alcançável com ↑ a partir das pílulas e ↓ de
  volta, sem ocupar a tela. **Data e hora foram para o meio** do
  cabeçalho, numa linha minimalista.
- **No lugar onde ficava a barra do player** (abaixo das pílulas),
  nesses menus entra a **busca daquele menu**, larga e óbvia: "Buscar
  filme ou série" no Lil Cine, "Buscar canal" na TV ao vivo e busca de
  música na Biblioteca/Comunidade/Rádio etc. Na Música, a busca fica
  logo abaixo do player completo.
- **Lil Cine com destaque rotativo premium** em tela aproveitada:
  passa filmes/séries **do gosto da pessoa** (algoritmo local)
  misturados com **novidades em alta**, com selo do motivo, botão
  **▶ Assistir dublado** já no destaque, Detalhes, Fontes e
  **+ Minha lista** (salva local e vira fileira), pontinhos e
  miniaturas dos próximos destaques (clicáveis). Continuar assistindo
  logo abaixo.
- **Home:** o destaque do Lil Cine continua, mas **clicar abre o Lil
  Cine**, não o filme/série do destaque.
- **Player de filme:** **1 clique mostra/esconde as funções, 2 cliques
  fecha o player** — no controle, OK com os controles escondidos ou OK
  na barra de progresso (OK nos botões continua ativando o botão, ex.:
  play/pause), ou toque na tela do filme. O gesto está escrito na dica
  do player.

## Reformulação editorial + recomendações inteligentes (v1.8.0)

Interface refeita a partir das prévias aprovadas: cabeçalho **LIL HUB** com
relógio/data e navegação em pílulas (Início, Música, Buscar, Lil Cine,
TV ao vivo, Comunidade, Biblioteca, Rádio, Ajustes), home em **grade
editorial** (destaque do Lil Cine + grade de seções + continuar
assistindo/ouvindo), player de vídeo **minimalista cinematográfico** e
player de música em tela cheia minimalista com letra sincronizada. A barra
do player fica **em cima**, entre o cabeçalho e o conteúdo (↑ da primeira
fileira chega no play, ↓ volta ao item), sem cobrir nada nem atrapalhar a
rolagem.

**Correções de interface (v1.8.1)**, a partir do teste no projetor:
cabeçalho com altura automática (as pílulas de navegação eram cortadas e
ficavam sem texto), pílula ativa verde com texto legível também focada,
anel branco de foco sem corte (sem clip em nenhum ancestral), player de
volta ao topo, player de música em tela cheia refeito fiel ao conceito 4
aprovado (verso atual grande, capa + título, seek em largura total,
controles centralizados, fonte no topo) e alturas de cards/margens
seguras revisadas para nada ficar cortado nas bordas.

**Busca lado a lado e por menu (v1.8.2)**, a partir do teste com fotos:
teclado à esquerda e **resultados à direita** na área que ficava vazia,
ao vivo conforme digita (o teclado não some mais). Cada menu tem a
**sua busca**: Música busca músicas/álbuns/artistas, Lil Cine busca
filmes/séries no catálogo e TV ao vivo busca canais pelo nome; a busca
geral continua na navegação. Títulos de música são **limpos** para
leitura ("War Hero" em destaque, "Don Toliver" embaixo — sem
"Artista - … [Official Visualizer]" cortado nos cards, no player, na
tela cheia e nas recomendações), a capa do player em tela cheia ganhou
respiro do texto e o **conteúdo não vaza mais por cima do cabeçalho/
player** ao rolar (clip restaurado nos containers de rolagem e fundo
opaco no topo).

**Algoritmo inteligente local** (`Taste.java`), sem conta e sem nuvem:
aprende no aparelho do que cada pessoa escuta/assiste — plays, curtidas,
tempo ouvido/assistido, músicas concluídas/repetidas, pulos rápidos
(sinal negativo), artistas, gêneros musicais inferidos, gêneros de
filme/série, canais/estações e horário de uso — com decaimento temporal
(gosto antigo pesa menos). Alimenta as fileiras **"Feito pra você"**,
**"Porque você ouviu X"** e **"Porque você assistiu Y"** na home, na
Música e no Lil Cine, reordena prateleiras pelo gosto, sugere seus canais
na TV ao vivo e influencia as relacionadas do autoplay/rádio.

**Perfis locais** (o usuário, , Convidado) com gostos separados,
trocáveis em **Ajustes → Perfil e recomendações**, onde também dá para ver
o que foi aprendido, desligar as recomendações personalizadas e apagar o
gosto do perfil. Sem histórico, o começo é honesto: destaques do Brasil
até a pessoa usar e o app personalizar.

## Como a música toca (cadeia de fontes em camadas)

Ao tocar uma música, o app monta uma lista de candidatos e tenta em ordem,
pulando automaticamente para o próximo em caso de erro (403/timeout):

1. **Extrator local no aparelho** — cliente InnerTube próprio (client IOS
   primeiro, depois ANDROID_VR, WEB_EMBEDDED_PLAYER,
   TVHTML5_SIMPLY_EMBEDDED_PLAYER, ANDROID_MUSIC). A requisição sai do IP do
   usuário, então o stream não vem amarrado ao IP de terceiros. Formatos de
   áudio tentados em ordem: 140 (AAC 128k), 251 (Opus), 139, 250, 249.
2. **Fontes públicas** — instância Invidious pública (mesmos formatos) e
   JioSaavn, este só quando há match real da mesma música (título/artista/
   duração conferem; karaokê/cover/instrumental são descartados).
3. **Resolvedor opcional do usuário** — em **Ajustes**, campo vazio por
   padrão. Quem quiser hospeda o seu (ver seção abaixo): o app chama
   `GET <sua URL>?videoId=...&q=...` e espera JSON `{"url": "..."}` ou a URL
   em texto puro. Nenhum servidor vem embutido no app. **Quando configurado,
   o resolvedor vai primeiro na cadeia** e as fontes locais/públicas viram
   fallback.

A fonte que funcionou fica cacheada por música e é tentada primeiro na
próxima vez. Se todas falharem, o app avisa e pula para a próxima da fila
(até 5 falhas seguidas), sem travar.

## Reprodução automática (autoplay / rádio)

Ao tocar uma música pela busca, home ou página do artista, a fila é a música
clicada **mais relacionadas novas** (recomendados do vídeo e buscas pelo
artista/mix), não o histórico: quando a faixa termina — ou ao apertar
próxima — o app avança para uma música relacionada que você ainda não ouviu,
e ao chegar perto do fim da fila busca mais relacionadas e continua
(rádio infinita), evitando repetir as últimas ~20 tocadas. Em álbum,
playlist e curtidas, a ordem da lista é respeitada primeiro e o autoplay
relacionado só entra depois da última faixa. O player expandido mostra
"A seguir: …" com a próxima da fila.

## Player de vídeo (v1.7.1)

Player integrado ao app, com painel de configurações (foco preso no painel,
Voltar fecha o painel antes de sair do player):

- **Faixa de áudio**: lista as faixas com idioma e codec e troca na hora.
  Faixa AC3/DTS (sem decoder no projetor) é convertida pelo resolvedor do
  PC, reiniciando o stream no ponto atual com a nova faixa.
- **Legendas**: desligar, português, inglês ou faixa embutida; configurar
  tamanho, fundo, cor, posição e sincronia (±0,5s), tudo persistido.
- **Controles**: play/pause, ±10s, seek com tempo alvo, velocidade
  (0,5x–2x, persistida), próximo episódio, fontes e indicativo da fonte
  em uso com qualidade e rota (direto/convertido pelo PC).

## Navegação e visual (v1.7.0)

- **Armadilha de foco em overlays**: com detalhe de título, fontes, player
  expandido ou qualquer menu abertos, o foco fica preso dentro do overlay —
  as setas nunca mexem nos itens atrás. Voltar fecha e restaura o foco.
- **Detalhe do Lil Cine em tela cheia**: backdrop, ações em duas fileiras
  (assistir/continuar em cima; fontes, legendado e fechar embaixo),
  temporadas com a selecionada marcada e episódios com número em destaque.
  Descer a partir das ações chega nas temporadas e episódios, com o item
  focado sempre rolado para dentro da tela.
- Visual consistente com a família Lil: títulos de seção com barra de
  destaque, logo com ponto verde, fundos em degradê e foco sempre óbvio
  (anel branco + escala) em cards, sidebar, botões e listas.

## Busca com teclado estilo YouTube TV

Na busca, ao apertar **⌕ Buscar** (ou escolher uma categoria, ou descer
para os resultados), o teclado na tela some e os resultados ganham a tela
inteira. Subir além da primeira fileira dos resultados traz o teclado de
volta com o texto digitado preservado e o foco na última tecla usada;
Voltar com o teclado escondido também traz o teclado antes de sair da
tela.

### Por que algumas músicas bloqueavam antes

A v1 resolvia só via Invidious: a URL do stream vinha assinada para o IP da
instância e o Google respondia **403** para muitos vídeos no IP do aparelho
(medido no projetor: 8 de 16 músicas de teste tocavam). Com o extrator local
(client IOS), a mesma bateria deu **20/20** com resposta 206 no aparelho.

## Licença / NewPipeExtractor

Avaliamos embutir o [NewPipeExtractor](https://github.com/TeamNewPipe/NewPipeExtractor)
(GPLv3). Não foi embutido nesta versão: além de obrigar o app inteiro a ser
GPLv3 ao distribuir, ele exige desugaring (minSdk < 33) e adiciona ~3 MB de
dex. O extrator local atual é código próprio falando InnerTube. Se um dia a
lib for embutida, o projeto inteiro passa a GPLv3 e isso deve ser registrado
aqui e no repositório.

## Build

`bash build.sh` (TV, saída `build/JammifyTV.apk`) e
`bash build-phone.sh` (celular, saída `build/LilHub-celular.apk`) —
aapt2 + javac + d8 + apksigner, chave AOSP. Os dois usam a pasta
`build/`: copie o APK de um antes de buildar o outro.

## Resolvedor opcional auto-hospedado

Sem resolvedor, algumas músicas podem cortar em ~1 MiB: o googlevideo impõe
esse teto por vídeo/IP quando não há token de integridade honrado. Quem
quiser o destrave máximo hospeda o próprio resolvedor (script em
`resolver/resolver.py`, só Python 3 + yt-dlp + Node). Ele baixa o áudio no
IP de quem hospeda, guarda em cache (`~/jammify-resolver/cache/`) e serve o
arquivo com suporte a Range — repetições são instantâneas.

### Como hospedar

1. Instale yt-dlp atualizado e Node no computador que ficará ligado
   (PC, mini-PC, celular velho com Termux etc.).
2. Rode escutando **só na sua rede privada** (IP do Tailscale ou da LAN),
   nunca na internet pública:

   ```
   python3 resolver/resolver.py --host <IP-do-Tailscale-ou-LAN> --port 8797
   ```

3. (Opcional, Linux) deixe como serviço do usuário para reiniciar sozinho:

   ```
   # ~/.config/systemd/user/jammify-resolver.service
   [Unit]
   Description=Lil Hub resolver
   After=network-online.target
   [Service]
   ExecStart=/usr/bin/python3 %h/jammify-resolver/resolver.py --host <IP> --port 8797
   Restart=on-failure
   [Install]
   WantedBy=default.target
   ```

   Depois: `systemctl --user daemon-reload && systemctl --user enable --now jammify-resolver`

4. No app, em **Ajustes → Resolvedor opcional**, informe
   `http://<IP>:8797/resolve`. Com o resolvedor configurado, ele vira a
   primeira fonte da cadeia; se o computador estiver desligado, o app cai
   automaticamente para as fontes locais/públicas (degrada, não quebra).
5. Confira com `curl http://<IP>:8797/health` — deve responder
   `{"ok": true, "yt_dlp": "..."}`. Mantenha o yt-dlp atualizado: quando o
   YouTube muda as regras, atualizar o yt-dlp costuma ser a manutenção toda.

Nenhum endereço de resolvedor vem embutido no app: cada usuário hospeda e
configura o seu.

## Wake-on-LAN (acordar o PC do resolvedor)

Economia de energia sem perder o resolvedor: o PC suspende/desliga
quando ninguém usa e o Lil Hub acorda ele quando precisa.

### Fluxo ao abrir / ao precisar

1. App abre (ou vai tocar música na TV / filme no Lil Cine) e confere
   o `GET /health` do resolvedor configurado. Respondeu → nada acontece.
2. Não respondeu e o Wake-on-LAN está configurado → toast
   **"Acordando o PC…"**, magic packet UDP (porta 9) para
   `255.255.255.255` e para o broadcast da rede local do aparelho,
   em até 3 rodadas (0s/10s/25s), chamando também o relay se houver.
3. O app espera o `/health` por até ~60s em segundo plano (interface
   livre; na TV, a resolução da música aguarda para já sair do PC).
   Acordou → **"PC acordou — resolvedor online"**. Não acordou →
   **"PC não acordou — confira cabo/BIOS"** e o app degrada para as
   fontes locais/públicas como antes. Nova tentativa automática só
   depois de 2 min; o botão **Acordar o PC agora** (Ajustes) força.

Configuração no app: **Ajustes → Música e resolvedor** — MAC do PC
(`wol_mac`, vazio por padrão), toggle de uso automático e URL do
relay opcional. Sem MAC/relay, nada muda no comportamento atual.

### No PC: `resolver/setup-wol-pc.sh`

Rode uma vez no PC (CachyOS/Arch; `--dry-run` só mostra, `--help`
lista as opções). O script é idempotente e imprime o MAC para colar
no app. Ele:

- detecta a **placa cabeada** (cabo é obrigatório; Wi-Fi não acorda
  de forma confiável) e mostra o suporte via `ethtool`;
- ativa o magic packet (`ethtool -s <iface> wol g`) agora, a cada
  boot (serviço `wol-enable.service`) e ao acordar de suspensão
  (hook em `/usr/lib/systemd/system-sleep/`);
- configura **suspensão só após 30 min ocioso** (logind
  `IdleAction=suspend`; `--idle-minutes N` ajusta, `--no-idle`
  desliga) — uso normal e inibidores (vídeo tocando) não são
  interrompidos, e vale a partir do próximo boot;
- garante o **jammify-resolver enabled** com `Restart=on-failure` e
  linger, para subir sozinho ao acordar/ligar, mesmo sem login;
- imprime instruções de BIOS e como reverter cada passo.

### BIOS e cabo (uma vez)

- BIOS/UEFI: ligue **Wake on LAN / Power On By PCI-E / Resume by
  LAN** e desligue **ErP/EuP** (corta a energia da placa de rede com
  o PC desligado). Nomes variam por placa-mãe.
- Cabo de rede conectado; com o PC suspenso/desligado, o LED da placa
  deve ficar aceso/piscando. Sem LED, sem Wake-on-LAN.
- Dual-boot com Windows: desligue a **Inicialização Rápida**
  (Fast Startup), senão acordar do desligamento costuma falhar.
- Suspender (sleep) acorda mais fácil que desligar de vez; teste os
  dois com **Acordar o PC agora** nos Ajustes do app.

### Fora de casa: relay (`resolver/wol-relay.py`)

Magic packet é broadcast local e **não atravessa a internet** — nem
pelo Tailscale direto para o PC dormindo (ele está fora da rede).
A saída é um aparelho **sempre ligado em casa** rodando o relay
(Raspberry Pi, mini-PC, celular velho com Termux...): o app faz
`GET <URL do relay>` e ele dispara o pacote na LAN.

```sh
# no aparelho sempre ligado (só Python 3, sem dependências):
WOL_MAC=AA:BB:CC:DD:EE:FF WOL_RELAY_TOKEN=um-segredo-seu \
    python3 resolver/wol-relay.py --host <IP-do-Tailscale> --port 8798
```

No app, **Relay Wake-on-LAN (URL)** =
`http://<IP-do-Tailscale>:8798/wake?token=um-segredo-seu`.
Escute só no Tailscale/LAN (nunca na internet pública), use token e
conte com o rate limit de 1 disparo a cada 10s. **Sem relay ligado,
fora de casa o PC não acorda** — o celular continua no modo sem PC,
e em casa o pacote direto resolve.

### Economia

PC suspenso consome poucos watts contra dezenas ligado ocioso o dia
todo; com a suspensão de 30 min + Wake-on-LAN, ele só fica acordado
quando alguém está usando (ou o app pediu). O custo é a espera de
~10–60s na primeira música/filme depois que ele dormiu.

## Lil Cine (filmes, séries e anime)

Catálogo público sem chave via **Cinemeta** (Stremio): filmes/séries em
alta, anime, gêneros, detalhe com sinopse e episódios por temporada.

Reprodução em camadas, sempre com a conta/configuração **do usuário**
(nada embutido no app):

Fontes (addons Stremio consultados em paralelo, origem identificada na
lista): **Torrentio** (com o Real-Debrid do usuário), **HdHub** (links
diretos), **Brazuca Torrents** e **MediaFusion** embutidos; **FrostStream**
e **FastCine** pelo link pessoal gerado nos sites do usuários (Ajustes →
FrostStream/FastCine — exigem login/link privado, nada embutido); e
**manifests extras** configurados pelo usuário (Comet, AIOStreams,
Jackettio etc.) em Ajustes → Addons Stremio extras.

1. **Real-Debrid** — em **Ajustes → Real-Debrid (token)**, cole o token de
   real-debrid.com/apitoken. O app consulta as fontes acima e mostra
   **só fontes dubladas em português** (dual/dublado
   PT; se nenhuma vier rotulada, sonda as faixas das melhores fontes via
   resolvedor antes de desistir — sem dublagem, avisa em vez de tocar
   legendado). **Fontes dubladas PT** lista as opções. Se uma fonte
   falhar ou ficar muda, tenta a próxima automaticamente.
2. **Jellyfin** — em Ajustes, URL do seu servidor + chave de API. Se o
   título estiver na sua biblioteca, aparece o botão
   "Jellyfin (minha biblioteca)" no detalhe.

**Idioma verificado, não rotulado:** fonte marcada "dublado/dual" já
tocou em espanhol. Agora, antes de tocar, o app sonda as faixas de
áudio das melhores candidatas em paralelo via resolvedor (`/probe`) e
só aceita faixa em português brasileiro de verdade (por/pt/pt-BR);
espanhol é rejeitado mesmo rotulado dublado. Sem nenhuma fonte PT-BR
verificada, avisa em vez de tocar fingindo dublagem — por isso o PC do
resolvedor precisa estar ligado para filmes/séries. O player mostra a
fonte em uso (origem, qualidade, PT-BR verificado, direto ou convertido
pelo PC) junto com os controles.

**Áudio:** muitos projetores/TVs não têm decoder AC3/EAC3/DTS (o áudio
padrão das fontes 1080p) e o filme tocava mudo. Fonte com áudio AAC/MP3/
Opus toca direto; AC3/EAC3/DTS vai pelo **resolvedor auto-hospedado**
(`GET /probe` lista as faixas e escolhe a dublada PT; `GET /transcode`
copia o vídeo e converte só o áudio para AAC, com seek reiniciando o
stream no ponto pedido). Requer `ffmpeg`/`ffprobe` no computador do
resolvedor. O app confere a faixa selecionada ao começar e, se estiver
mudo, converte ou pula para a próxima fonte dublada sozinho.

Player simples no controle: OK pausa/toca, ◀ ▶ voltam/avançam 10s com os
controles escondidos, qualquer seta mostra os controles (botões grandes
rotulados: Voltar, −10s, Pausar/Tocar, +10s, Legenda, Fontes PT) e
VOLTAR volta pro título (nunca sai do app de primeira; sair só da home,
com confirmação). Legenda (OpenSubtitles PT/EN) começa desligada, já que
é dublado. Continuar assistindo local e próximo episódio automático em
séries. Sem token configurado, o Play explica o que falta em vez de
fingir que toca.
