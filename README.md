# Lil Hub

App Android nativo (Java puro) de música, rádio, TV ao vivo e catálogo
de filmes/séries/anime, em duas versões do mesmo código: **TV/projetor**
(D-pad) e **celular** (touch, sem depender de PC). Sem anúncios e sem
conta obrigatória — cada usuário resolve os streams no próprio
aparelho/IP. Conta própria opcional sincroniza celular e projetor
(Firebase gratuito, rede local ou servidor próprio em
`sync-server/`), pensando numa futura versão navegador/PC.

## Sincronização de verdade entre aparelhos (v2.27.0)

- **Correção: perfil criado num aparelho não aparecia no outro.**
  O sync automático era só upload ("local vence") a cada 5 min:
  o aparelho aberto nunca recebia novidade e ainda apagava da
  conta o que o outro tinha criado. Agora o sync é nos dois
  sentidos: ao abrir, ~6s depois de qualquer mudança (perfil,
  curtida, playlist, configuração, addon, progresso…) e a cada
  2 min com o app aberto.
- **Perfis sincronizam por id**: criar, renomear, trocar a cor e
  apagar num aparelho reflete no outro (edição mais recente
  vence; perfil apagado não volta). O perfil **ativo** continua
  sendo escolha de cada aparelho.
- Curtidas, histórico, minha lista, favoritos, playlists e
  continuar assistindo fazem união sem apagar nada, e exclusões
  também sincronizam (item apagado não ressuscita).
- Fila de músicas sincroniza pra continuar no outro aparelho.
  Downloads offline continuam só no aparelho (o arquivo não vai
  pra conta).

- **Doramas em destaque no Lil Cine**: fileiras **Doramas mais
  famosos** (Round 6, Pousando no Amor, Rainha das Lágrimas,
  Goblin, Reply 1988, Vincenzo, Itaewon Class e outros 30+
  clássicos e atuais) e **Doramas da Netflix** (originais e
  populares da Netflix: Estamos Mortos, Sweet Home, A Lição,
  My Name, D.P., Profecia do Inferno…), com capas do catálogo
  e ordem por popularidade. É só catálogo/recomendação, como o
  resto do app — nada hospedado.

## Modo Só Clipe + videoclipe sem tela preta (v2.26.0)

- **Novo: Modo Só Clipe** — no player de música em tela cheia,
  botão **📺 Só clipes**: a fila passa a tocar só músicas que
  têm videoclipe, um clipe atrás do outro em tela cheia
  (puxa também das curtidas e do histórico). Música sem clipe
  é pulada sozinha; se um clipe falhar, vai pro próximo.
  Apertar de novo (ou voltar pra **Música**) desliga.
- **Correção: videoclipe preto na troca de faixa.** A tela
  cheia criava uma superfície de vídeo nova a cada música e o
  player podia perder a imagem (som tocando, tela preta).
  Agora a superfície é reaproveitada, a capa da música fica na
  tela até o primeiro frame do clipe chegar (nunca preto) e um
  vigia detecta "som sem imagem": reanexa a imagem, tenta a
  qualidade reserva e só depois volta pra música.

## Login Google no celular (v2.25.1)

Correção 16/12: no celular, **Entrar com Google** não mostra mais
QR para escanear com o próprio celular — abre direto o link do
Google (já com o código) no navegador do aparelho, a pessoa
autoriza e volta; a entrada termina sozinha no app, com botão
**Abrir o Google** para reabrir, código de reserva na tela e
**Cancelar**. Na TV/projetor continua o QR grande com link direto
+ código digitável. E-mail/senha e entrar pelo celular (QR)
intactos. TV v2.25.1 (code 101), celular v2.25.1 (code 102).

Observação: o APK público da release não traz a configuração de
login de ninguém (cada pessoa configura a sua, ver
`firebase/README.md`); sem essa configuração o app avisa que o
login ainda não está liberado naquela versão.

## Aviso de nova versão + lançamento no GitHub (v2.25.0)

Pedido dele 16/12: lançar no GitHub com notificação e aviso dentro
do app quando sair atualização. Agora o app confere em segundo
plano (sem travar a abertura, falha de rede silenciosa) a versão
mais recente publicada em `github.com/robyy2k/lil-hub` e, se
houver versão nova:

- aviso dentro do app no máximo **1x por dia** para a mesma
  versão, com **Atualizar agora** (abre direto o download do APK
  certo — TV ou celular — da release; sem asset, abre a página da
  release), **Lembrar depois** e **Não lembrar desta versão**;
- no celular, também **notificação** (mesmo limite de 1x/dia),
  tocar nela abre o download direto;
- não interrompe filme/canal nem outra janela aberta (adia e
  tenta de novo na sessão);
- **Ajustes → Sobre → Procurar atualização** confere na hora e
  sempre responde (nova versão, já está na mais nova, ou sem
  internet), e a linha mostra quando já há versão nova esperando.

Linguagem para leigos na tela, sem termo técnico. TV v2.25.0
(code 100), celular v2.25.0 (code 101). Árvore pública sincronizada
em `~/workspace/lil-hub-repo/` e workflow de release preparado em
`~/workspace/your_files/release-lil-hub.yml` — push e release
dependem da aprovação dele (nada foi enviado nesta rodada).

## Menu de addons estilo Nuvio (v2.24.0)

Pedido dele 16/12, antes de instalar a v2.23.0: organizar o menu
de addons igual ao do Nuvio. Agora: **Instalar addon** no topo
(colar link, o app confere antes), atalhos do FrostStream, e
**Addons instalados** em cards com logo/inicial, nome e versão,
endereço, selos (já vem no app, só dublados, nº de catálogos,
filmes/séries/TV), chave **Ativo/Desativado** e ações por addon:
**Atualizar** (confere e guarda versão/catálogos/logo),
**Subir/Descer** (quem está mais acima é procurado primeiro),
**Só dublados** e **Remover** com confirmação. Fontes do app
(Torrentio/HdHub/Brazuca/MediaFusion/Pluto/Archive) listadas no
fim. Vale TV (D-pad) e celular (toque), sem termo técnico.

## Fontes dubladas PT-BR embutidas (v2.23.0)

Pedido dele 16/12: todas as fontes que der já embutidas, prioridade
para filmes/séries **dublados PT-BR** de verdade. Varredura e prova
em 16/12/2026 (Esqueceram de Mim / Naruto T1E1, link dublado
respondendo em range request):

- **Embutidas, sem conta/link pessoal:** King Cine (18 fontes, 10
  dubladas) e Kydra Web (reserva) no gerenciador de addons;
  FenixFlix (5 fontes, todas dubladas, só dublados); Nika (anime
  dublado, só dublados); Pluto TV Brasil (catálogo BR dublado);
  HdHub, Brazuca Torrents e MediaFusion como fontes do Lil Cine;
  Torrentio só com o Real-Debrid da própria pessoa; Archive.org;
  Samsung TV Plus BR / LG Channels BR na TV ao vivo.
- **Não deu embutir:** FrostStream (403, link pessoal com login —
  atalhos "pegar meu link"/"colar meu link" nos Ajustes); Sessão
  Fechada (link pessoal grátis); BestCine (exige conectar conta
  Google, `configurationRequired=true`); Tudublado (site fora do
  ar); CineTvPlay (cota excedida); Iracemaflix (Xtream, risco já
  registrado). Link/token pessoal nunca vai embutido no app.

## FenixFlix pré-configurado + videoclipe (v2.22.0)

Pedido dele 16/12: FrostStream e FenixFlix já configurados para a
pessoa não ter que adicionar.

- **FenixFlix: sim.** Manifest público sem conta/link pessoal
  (`fenixflix.fenixhub.online`, `configurationRequired=false`),
  conferido em 16/12/2026 com stream PT-BR respondendo. Entra uma
  vez na lista de addons, ativado, com ativar/desativar/remover no
  gerenciador; quem já tinha um Fenix próprio não duplica.
- **FrostStream: não dá pré-configurar.** O manifest público
  responde **403 "Acesso negado"** e ele exige login que gera um
  link pessoal; embutir o link de alguém exporia a conta da pessoa
  para todo mundo. Caminho mais fácil deixado nos Ajustes de
  addons: **"FrostStream: pegar meu link"** abre o site e
  **"FrostStream: colar meu link"** confere e salva.

## Videoclipe que não saía do buffering (v2.22.0)

Relato dele 16/12 no projetor, DARE do Gorillaz: "o videoclipe
falhou, voltando pra música". Causa provada no log + sonda na rede
do HY320: a busca de formatos falhou uma vez e caiu na reserva
determinística em **720p**; o range de vídeo do proxy é lento/
instável (256 KB do 720p no meio estourou 15 s; 360p respondeu em
~1 s) e o watchdog fixo de **8 s** desistia com o buffer ainda
andando, nas duas qualidades.

- TV/projetor começa o clipe em **480p** (celular mantém 720p),
  360p de reserva; reserva determinística também em 480p.
- Busca de formatos tenta **duas vezes** antes da reserva.
- Watchdog **com progresso**: só desiste se o buffer ficar 12 s
  sem avançar ou 35 s no total.
- Posição inicial direto na fonte (`setMediaSource` com posição),
  sem carregar o começo e depois buscar o meio.

TV v2.22.0 (code 95), celular v2.22.0 (code 96).

## Login com QR code (v2.21.0)

Pedido dele 16/12: QR no login do Google e login pelo celular.

- **Entrar com Google (projetor/TV):** a janela antiga com
  instruções virou painel com **QR code do link direto já com o
  código** (`verification_url_complete` do device flow oficial);
  escanear abre a autorização pronta no celular. Abaixo ficam o
  endereço e o código digitável de reserva, e **Cancelar** para a
  espera na hora. A validade é a real do código do Google.
- **Entrar pelo celular:** nova opção no painel de login da TV.
  A TV mostra um QR, a pessoa escaneia com a câmera, o Lil Hub do
  celular abre uma janelinha **"Entrar em <nome do aparelho>?"**
  com o e-mail da conta e um número de conferência igual ao da TV.
  Aprovando, a TV entra na mesma conta e sincroniza.
- **Segurança:** sessão de **5 minutos, uso único**; nada de senha
  no QR; a conta viaja **cifrada (AES-GCM)** com chave que só
  existe dentro do QR, pela rede local (mesmo Wi-Fi); o celular só
  aprova logado e só envia para endereço da rede local; servidor
  local sobe só durante o pareamento e fecha ao aprovar, cancelar
  ou vencer. Quem fotografar o QR dentro dos 5 minutos poderia
  aprovar a própria conta naquela TV — por isso o número de
  conferência e a validade curta.
- QR gerado no aparelho com **ZXing core 3.5.3** (Apache-2.0),
  baixado no build como as outras dependências.

TV v2.21.0 (code 93), celular v2.21.0 (code 94).

## Login ativado com projeto Firebase configurado (v2.20.1)

Projeto Firebase do desenvolvedor configurado localmente em
`assets/firebase-config.json` (fora do Git, nunca publicado):
Authentication e-mail/senha + Google ativados e Firestore em
southamerica-east1 com regras do dono. Login continua opcional e
simples para leigos; sem conta o app funciona normalmente.

## Videoclipe corrigido, troca rápida e cache em disco (v2.20.0)

Pedido dele 16/12: ícone de videoclipe demorando, videoclipe não
funcionando, troca rápida música/videoclipe e cache para não
recarregar toda vez, sem quebrar nada.

- **Causa provada no log do projetor:** a sonda do clipe nos itags
  progressivos 22/18 retornava **400** — o YouTube não entrega mais
  formato progressivo (áudio+vídeo juntos); `formatStreams` vem
  vazio e só existem formatos adaptativos separados. A correção
  busca os formatos do vídeo e combina **vídeo AVC 720p + áudio
  AAC** no player (`MergingMediaSource`), com 360p de reserva se
  travar ou der erro, e só depois volta pra música na posição.
  Sem sonda antes de trocar (era atraso e falso negativo).
- **Troca rápida:** a fonte do clipe da música atual é pré-buscada
  enquanto ela toca (e ao abrir o player em tela cheia), guardada
  por 2h; apertar Videoclipe troca na hora, sem perder posição,
  fila nem gosto. Falha não esconde mais o ícone nem trava o
  botão: apertar de novo tenta com fonte nova.
- **Ícone rápido:** detecção em paralelo (4 buscas por vez, sem a
  pausa de antes), ligação música→clipe carregada em memória na
  abertura, visualizer já conta como vídeo da própria faixa e a
  busca de detecção usa o cache de busca.
- **Cache em disco** (`cacheDir`, só conteúdo público, teto com
  poda): capas por 30 dias e resultados de busca/prateleiras por
  6h — reabrir o app não baixa capa nem lista de novo. Nada de
  conta/token/dado pessoal nesse cache.

TV v2.20.0 (code 91), celular v2.20.0 (code 92).

## Videoclipe só quando tem, com ícone na música (v2.19.1)

Pedido dele 16/12: o botão Videoclipe só aparece para músicas que
têm clipe, e a música ganha um iconezinho 🎬 antes do clique.

- **Detecção de verdade, sem travar:** clipe conhecido é título
  explícito de clipe oficial, ligação já guardada ou busca
  confirmando o clipe oficial da mesma música (mesma pontuação
  que rejeita letra/cover/live/remix). Música desconhecida entra
  numa fila lenta em segundo plano — uma busca por vez, com pausa
  entre elas e sem competir com a resolução do play — e o ícone
  aparece sozinho ao confirmar. Resultado fica guardado no
  aparelho: positivo permanente, negativo por 7 dias; falha de
  rede não marca "sem clipe", só espera para tentar depois.
- **Ícone 🎬** no canto da capa dos cards e ao lado da duração
  nas linhas (busca, feed, álbum/artista/playlist, recentes) e
  na fila, com espaço reservado para não empurrar nem cortar o
  texto. Vale TV (D-pad) e celular (toque).
- **Botão/alternador Música | Videoclipe** no player em tela
  cheia só aparece quando a música atual tem clipe confirmado
  (detecta na frente da fila ao abrir o player; confirmando, o
  botão surge sem reiniciar nada). Clipe que existe mas não
  responde esconde botão e ícone naquela sessão e tenta de novo
  numa próxima abertura, sem perder a ligação guardada.

TV v2.19.1 (code 90), celular v2.19.1 (code 91).

## Videoclipe, segundo toque e menus em painel (v2.19.0)

Pedidos dele 16/12:

- **Música / Videoclipe** no player de música em tela cheia, igual
  YouTube Music: alterna sem perder posição, fila nem gosto
  aprendido. O clipe vem do mesmo vídeo quando ele já é o clipe;
  faixa só de áudio (Topic, "official audio", letra) busca o clipe
  oficial da mesma música e guarda a ligação. Fonte: proxy
  Invidious com formato progressivo 720p/360p (áudio e vídeo
  juntos), mesma rota sem PC da música, sondada antes de trocar —
  a música não para enquanto procura. Sem clipe: aviso honesto e
  continua a música; clipe que falha volta pra música na posição.
  A escolha fica salva e vale pras próximas da fila (sem clipe
  numa faixa, ela toca em música e a próxima tenta de novo).
  Celular: botão Tela cheia dentro do clipe; em segundo plano o
  áudio continua e a imagem volta ao reabrir.
- **Segundo toque na mesma música** (card, linha, busca e fila)
  abre o player em tela cheia sem reiniciar, D-pad e toque.
- **Login em painel**: Criar conta/Entrar abre painel igual à
  referência dele, nas cores dos Ajustes — Conta/e-mail, Senha,
  Esqueceu a senha, botão principal, Outras opções de login com
  Google e troca Criar conta/Entrar. A tela antiga "Sua conta"
  saiu desse caminho; sem termo técnico e sem botão morto.
- **Todos os menus dos Ajustes em painel**: cada card abre seu
  próprio painel sobre a grade, só com as opções daquele menu,
  sem misturar. Foco preso dentro; Voltar ou ✕ fecha e volta ao
  card. Vale TV (D-pad) e celular (toque). Textos dos Ajustes
  revisados de novo contra corte: fontes e larguras das linhas,
  cards, banner, pílulas e botões recalculados, com quebra em
  mais linhas antes de qualquer reticência.

TV v2.19.0 (code 89), celular v2.19.0 (code 90).

## Conta guarda tudo; deslogar limpa o aparelho (v2.18.0)

Como estava: addons, links pessoais e tokens (Real-Debrid,
Jellyfin, Plex, FrostStream/FastCine, listas M3U) **não** iam para
a conta, e deslogar só encerrava a sessão — tudo continuava no
aparelho e misturava com a próxima conta.

Como ficou: logado, addons, configurações, perfis, curtidas,
playlists, histórico e progressos salvam na conta da pessoa
(Firestore `users/{uid}`, só o dono lê) — ao abrir, a cada 5 min,
ao sair do app e ao deslogar. Deslogar primeiro guarda tudo na
conta e só então tira do aparelho (inclusive downloads offline);
sem internet para guardar, não desloga nem apaga nada. Ao logar de
novo, volta tudo. Nunca vão para a conta: senha, sessão do login,
tokens Spotify/YouTube e arquivos baixados. Quem usa sem conta não
perde nada: ao criar conta/entrar pela primeira vez, o que já tinha
no aparelho é mesclado para a conta. TV v2.18.0 (code 88), celular
v2.18.0 (code 89).

## Ajustes sem texto cortado (v2.17.1)

Correção a partir da foto dele no projetor: nomes e descrições dos
cards encurtados (Perfil, Player, Addons), fontes e alturas do
banner/cards/fileira de baixo recalculadas para o texto renderizado,
pílulas do painel da conta mais curtas e com quebra em 2 linhas
(e-mail longo), botão "Entrar com outras contas" cabendo no painel
e ícone de pessoa 👤 no card Perfil. TV v2.17.1 (code 87), celular
v2.17.1 (code 88).

## Ajustes reformulados (v2.17.0)

Pedido dele 16/12, com foto de referência: a tela principal dos
Ajustes foi refeita igual ao desenho da foto, nas cores do Lil Hub.
TV v2.17.0 (code 86), celular v2.17.0 (code 87).

- **Painel da conta à esquerda**: avatar do perfil ativo com selo,
  nome do perfil, pílulas com perfil ativo, e-mail e onde ficam as
  coisas da pessoa, e os botões embaixo — **sem conta: Criar conta
  e Entrar; logado: Entrar com outras contas e Deslogar** (trocar de
  conta sai da atual e abre o login; deslogar fica na tela e o
  painel já mostra o estado sem conta).
- **Direita**: banner Lil Hub no topo (sem conta abre o login;
  logado, atualiza as coisas nos aparelhos), **grade de cards
  coloridos grandes** com ícone e nome — Perfil e recomendações,
  Lil Cine, Música, TV ao vivo, Player de vídeo, Legendas, Addons
  Stremio e Contas e fontes — e a **fileira de baixo** "Mais
  ajustes" com Sua conta, Backup e downloads e Sobre. Nenhum botão
  morto: cada card abre a tela do menu de sempre, com todas as
  funções que já existiam.
- TV: 4 cards por fileira, foco do D-pad alcançando painel, banner,
  grade e fileira de baixo (esquerda da primeira coluna cai nos
  botões da conta). Celular: painel no topo, grade de 2 por fileira
  e rolagem, tudo por toque. Sem texto técnico nem instrução na tela.

## Login Firebase (v2.16.0)

Pedido dele 16/12: conta na nuvem gratuita para sincronizar celular,
projetor e a futura versão navegador. TV v2.16.0 (code 85), celular
v2.16.0 (code 86).

- **Firebase Auth por REST oficial, sem SDK pesado**: criar conta e
  entrar com e-mail/senha, redefinir senha por e-mail e **Entrar com
  Google** pelo fluxo de código para TVs/dispositivos limitados
  (código em google.com/device, igual ao YouTube no projetor).
- **Sincronização no Cloud Firestore por REST**: curtidas, histórico,
  Minha lista, favoritos, playlists, continuar assistindo, perfis e
  preferências, mesclando sem apagar nada. Pacote dividido em partes
  (`users/{uid}/chunks`) com manifesto em `users/{uid}/state/lilhub`,
  respeitando o limite de documento e já no caminho que a versão
  navegador/PC vai usar.
- **Interface para leigos**: Ajustes → Sua conta mostra só entrar,
  criar conta, entrar com Google e esqueci minha senha, sem termos
  técnicos; as configurações antigas de servidor/pareamento saíram
  da interface. Login opcional, com lembrete ocasional (no máximo
  1x por semana, a partir da 3ª abertura, com opção de nunca mais
  lembrar) explicando o que a pessoa ganha ao entrar.
- **Sem credencial embutida**: API Key Web, Project ID e credencial
  OAuth do Google são do projeto gratuito do desenvolvedor e ficam
  fora da interface, em `assets/firebase-config.json` local (fora do
  Git; ver `firebase/README.md`). Senha nunca salva no
  app; sessão (id/refresh token) cifrada no AndroidKeyStore.
  Configuração e sessão Firebase ficam fora de backup e sync.
- **Tutorial completo** em `firebase/README.md`, com regras de
  segurança prontas em `firebase/firestore.rules` (cada pessoa só
  acessa `users/{o próprio uid}`) e exemplo de configuração sem
  segredos em `firebase/firebase-config.example.json`.
- Pareamento local e servidor próprio continuam funcionando sem
  conta Firebase.
- Pendente dele para ativar: criar o projeto gratuito no Firebase,
  ativar Authentication (E-mail/senha e Google), criar o Firestore,
  publicar as regras e preencher `assets/firebase-config.json`
  antes de buildar (Client ID/Secret OAuth de TVs e dispositivos só
  para o botão Google; Secret nunca vai para o GitHub).

## Login/sync + funções 3–10 (v2.15.1)

Pedido de 16/12/2026: login para sincronizar celular e projetor
(futura versão navegador/PC depois) e as funções 3 a 10 da lista
de sugestões. TV v2.15.1 (code 84), celular v2.15.1 (code 85).

### Crash do projetor corrigido (causa provada no logcat)

Crash às 11:33:22 de 16/12/2026 no HY320, processo da v2.14.5:
`java.util.ConcurrentModificationException` em
`MainActivity$26.run` (linha 1610 daquela versão), na sonda de
candidatos da cascata completa de música. Causa: após o teto de
12 s da cascata paralela, camadas lentas (poToken/InnerTube)
continuavam adicionando candidatos na mesma lista enquanto a
thread principal ordenava e iterava a lista para sondar. Correção:
snapshot sincronizado e isolado após o teto (quem chega depois é
descartado), e o mesmo cuidado no caminho rápido do proxy, na
fila de relacionadas e no fechamento das fontes do Lil Cine.

### O que entrou

- **Conta e sincronização** (Ajustes → Conta e sincronização):
  - Rede local celular↔projetor sem servidor: código de
    pareamento de 6 dígitos, servidor HTTP no próprio app
    (porta 8799, `/health`, `/sync`, `/remote`). Mescla
    curtidas, histórico, Minha lista, favoritos, playlists e
    continuar assistindo (maior posição vence).
  - Servidor próprio opcional em `sync-server/` (Node puro, zero
    dependências, porta 8798): criar conta/entrar com e-mail e
    senha; a senha nunca é salva no app (só o token de sessão),
    no servidor fica hash scrypt com salt e token só como hash
    SHA-256. CORS liberado para a futura versão navegador.
    Não exponha HTTP puro na internet: use LAN/Tailscale ou
    HTTPS atrás de proxy (detalhes em `sync-server/README.md`).
- **Login oficial Spotify/YouTube Music** (biblioteca privada):
  fluxo OAuth implementado sem credencial inventada — Spotify
  por PKCE (redirect `lilhub://oauth/spotify`, importa curtidas
  e playlists privadas) e YouTube por device flow (importa
  curtidos e playlists). Pendente de você: criar app em
  developer.spotify.com e cadastrar o redirect URI; criar
  projeto no Google Cloud, ativar a YouTube Data API v3 e gerar
  credencial OAuth de "TVs e dispositivos". Os IDs são colados
  nos Ajustes, nada embutido no código.
- **EPG na TV ao vivo com lembrete**: guia agora/a seguir via
  XMLTV (URL configurável; padrão epgshare01 BR2, testado ao
  vivo em 16/12/2026: HTTP 200 sem chave, ~123 KB gz, 92 canais
  com grade e 9.287 programas em fuso -0300 — a BR1 foi
  descartada porque Globo/SBT/Band/Record vinham sem grade).
  Casa por `tvg-id`, nome normalizado e aliases dos canais
  principais; segurar num programa cria lembrete (toast +
  notificação com o app aberto). Limites: fonte comunitária sem
  SLA, feed regional pode divergir do jornal local e a grade
  cobre ~3,5 dias, sem sinopse na fonte padrão.
- **Download de filme offline**: baixa a fonte atual direta
  (MP4/MKV/AVI/WebM) para a pasta do app, com progresso, lista
  em Ajustes → Backup e downloads, assistir offline e apagar
  segurando. HLS (`.m3u8`) é recusado com aviso — escolha outra
  fonte para baixar.
- **Sleep timer** (15–90 min), **equalizador** (presets do
  aparelho + graves/BassBoost) e **crossfade** 3/6/10 s. Limite
  honesto: o crossfade atual é rampa de volume no fim/começo da
  faixa com um player só, não sobreposição verdadeira de duas
  faixas.
- **Controle do projetor pelo celular** dentro do Lil Hub:
  D-pad, OK, Voltar, Início, Play, Anterior/Próxima e Volume
  pela rede local com o mesmo código de pareamento.
- **Backup/exportar**: JSON via seletor de arquivos do Android,
  importar com confirmação; incluir tokens é opção desligada
  por padrão. Conta/pareamento do aparelho são preservados ao
  importar.
- **Assinatura própria preparada, NÃO trocada**: scripts e
  passo a passo em `tools/signing/`; os builds aceitam keystore
  própria só via variáveis de ambiente. Trocar a assinatura
  quebra a atualização por cima uma vez (exige desinstalar e
  reinstalar, perdendo dados locais sem backup) — a troca só
  acontece com confirmação expressa e backup exportado antes.
  Os APKs desta versão mantêm a assinatura atual.

## Vistoria completa (v2.14.4-v2.14.5)

Pedido dele 16/12: vistoria completa procurando erros e
consertando sem quebrar nada. Achados corrigidos, com prova no
codigo/log:

- TV ao vivo: fechar o player nao pausava (audio vazava atras da
  interface, teclas zappavam canal invisivel); toque usava o
  gesto do filme (2 toques abriam o detalhe do ultimo filme) e
  as barras nunca sumiam. Agora gesto proprio da TV com
  auto-hide, fechar para o canal, zap automatico com teto de 5
  (rede fora nao marca todos os canais como mortos em loop).
- Espanhol: filtro de rotulo espanhol agora vale tambem pro
  grupo so-dublados; legendado nao toca fonte dublada/espanhola;
  pt-PT nao passa como PT-BR na trava de idioma.
- Fonte do continuar so e salva depois que o filme toca com
  audio aprovado (fonte que falhou nao vira a salva).
- "Pular abertura" nunca pulava (dispatch pegava proximo
  episodio antes); temporada so com especiais crashava o
  detalhe; escolha manual de fonte nao zerava as tentativas.
- Legenda embutida era botao morto (sem renderizacao): agora
  onCues desenha no cineSubView e "Desligadas" desliga de
  verdade o renderer de texto.
- Continuar assistindo vazava entre perfis e reassistir do
  inicio mantinha a posicao velha; proximo episodio nao
  cruzava temporada. Corrigidos.
- Watchdog de buffering 20s no filme/canal (fonte travada cai
  pra proxima), velocidade nao vaza do filme pra TV/musica,
  tick removido no onDestroy (vazamento), permissoes mortas do
  Wake-on-LAN cancelado removidas dos manifestos e tag antiga
  do PoToken renomeada pra LilHub.

- Musica: JioSaavn gerava URL vazia e podia repetir a faixa
  anterior; reposicao da fila podia morrer pra sempre se um
  callback se perdesse (watchdog de 25s + trava por geracao);
  avanco pendente nao interrompe mais filme/TV; trocar de faixa
  pausa a anterior; stop da notificacao nao ressuscita o
  servico (START_NOT_STICKY, sem servico zumbi); aleatorio
  inteligente nao apaga mais o excedente da fila nem roda a
  cada avanco; decaimento do gosto nao reseta mais em uso
  ativo; backup do Android desligado (tokens nao vao pro
  backup).
- TV v2.14.5 (code 82), celular v2.14.5 (code 83).

## Seek fino de verdade (v2.14.3)

Video dele 16/12: passar pela barra saltava 7:36 -> 13:30 ->
19:23 (~6min por salto) com carregamento longo. Causa: a
aceleracao ao segurar era quadratica agressiva (10+8t+10t^2
segundos: ~6min em 5,5s segurando) e o arrasto na barra/gesto
valia ate 10min na largura inteira (meia tela = ~5min).
Correcao: aceleracao suave (10+8t+t^2: ~19s em 1s, ~30s em
2s, ~43s em 3s, ~75s em 5s segurando), arrasto com largura
inteira valendo no maximo 2min, toque continua 10s e o commit
so acontece ao soltar. Saltos menores tambem retomam mais
rapido, sem o carregamento longo de pular 6min de uma vez.

- TV v2.14.3 (code 80), celular v2.14.3 (code 81).

## Correcao de ANR no projetor (v2.14.2)

Relato dele 16/12: app crashando toda hora no projetor. Nao era
excecao: ANR repetido (input dispatching timed out, CPU 150%)
ao tocar musica e repor a fila. Causas: pontuacao do lote de
relacionadas na thread principal, normTitle com regex
recompilada milhares de vezes, isLiked parseando o JSON de
curtidas por candidata e reposicao sem freio. Correcao:
filtro/pontuacao/diversidade e pool pessoal em segundo plano,
normTitle manual com cache, cache de ids curtidos, teto de
120 candidatas por lote e freio de 4s entre reposicoes.

- TV v2.14.2 (code 79), celular v2.14.2 (code 80).

## Notificação Fundo da capa (v2.14.1)

Conceito 2 escolhido por ele em 16/12: controle de música na
notificação estilo Spotify/YT Music. MediaSession + MediaStyle,
capa como arte grande e cor dominante da capa tingindo o cartão
(Android 12+ tinge os controles de mídia pela arte; colorized
cobre os anteriores). Controles aleatório, anterior, tocar/pausar,
próxima e repetir, com estado verde quando ligados; curtir como
ação personalizada da sessão e coração nos metadados. Barra de
progresso e busca pela posição vêm do estado de reprodução
(posição + duração), igual aos apps de referência. Recolhida
mostra capa, título e anterior/tocar/próxima.

- TV v2.14.1 (code 78), celular v2.14.1 (code 79).

## Fila que aprende o gosto + nome Lil Hub (v2.14.0)

Pedido dele 16/12: a fila automatica nao deve so adicionar
sugestoes parecidas genericas; deve aprender o gosto da pessoa e
recomendar principalmente musicas que ela ja ouve/curte e que
combinam com a musica escolhida. Agora curtidas, playlists e
historico entram como pool principal pontuado por combinacao com
a escolhida (mesmo artista, artistas favoritos, gosto aprendido),
o historico deixou de ser excluido da fila, descoberta parecida
(artistas relacionados/vibe) virou minoria e a exploracao generica
"em alta" so entra quando o pool pessoal e pequeno.

Nome: Jammify TV/Jamflix sairam do app, dos textos, dos logs, do
User-Agent, dos scripts e da saida do build (build/LilHub-TV.apk).
As preferencias migraram para o nome novo copiando os dados antigos
uma vez, sem apagar nada. O package interno continua o mesmo de
proposito: renomear package quebraria a instalacao por cima e
apagaria token, addons, perfis e historico de quem ja usa; ele e
invisivel para o usuario.

- TV v2.14.0 (code 77), celular v2.14.0 (code 78).

## Fila infinita de verdade (v2.13.1)

Relato dele 16/12: ao chegar no final da fila, voltava pro
inicio. Causas: a reposicao de relacionadas so tentava ate a
rodada 5 (depois uma busca vazia encerrava tudo), o
anti-repeticao filtrava contra a fila inteira (pool secava em
sessao longa) e nao havia retry quando a busca voltava vazia.

Agora: alvo de 12 proximas sempre prontas, watchdog de 1s
vigiando a reposicao enquanto ha musica na fila, retry com
backoff (1,5s ate 20s) e semente rotativa sem teto de
tentativas, anti-repeticao na janela recente (ultimas 40 +
tudo que ainda vai tocar) e avanco pendente que espera a
reposicao encher. Nunca volta pro inicio sozinho: repetir a
fila inteira so com o repetir ligado explicitamente por ele;
com a radio automatica desligada nos Ajustes, a fila acaba
com aviso, sem voltar pro comeco.

- TV v2.13.1 (code 76), celular v2.13.1 (code 77).

## Fila completa + radio por pontuacao (v2.13.0)

Pedido dele 16/12: fila de musicas ainda fraca, algoritmo
muito bom estilo Spotify, fila completa e analise das funcoes
essenciais de um app de musica.

**Algoritmo**: sementes multiplas (ultima da fila, atual,
artistas favoritos e curtidas recentes), artistas relacionados
do Deezer de duas sementes, recomendados do video, vibe/genero
com era rotativa e um slot de exploracao em alta. Consultas em
paralelo com teto de 9s. Cada candidata recebe pontuacao:
gosto do perfil (artista/estilo/horario; curtida soma, pulo
rapido pune via Taste), proximidade da semente, popularidade
(views), novidade/ano, duracao ideal, oficial, penalidade
progressiva por artista ja dominante na fila recente e jitter
estavel de exploracao. A escolha final e MMR (pontuacao menos
redundancia): teto de 2 por artista no lote, nunca duas
seguidas do mesmo havendo alternativa, descoberta a cada ~6,
sem repetir faixa/titulo/sessao/historico recente. Cada faixa
da fila mostra o motivo ("Parecida com X", "Na sua vibe de
trap", "Em alta"...).

**Fila completa** (botao Fila no player expandido e na barra;
menu da musica segurando o clique/toque): ver fila com motivo,
tocar a seguir, adicionar a fila (manual toca antes do bloco
automatico), remover, subir/descer, limpar a seguir, salvar
fila como playlist, aleatorio inteligente (reordena as
proximas com diversidade, manual primeiro, sem voltar pra tras)
e repetir desligado/fila/esta. A fila e restaurada ao reabrir
o app, pausada na mesma faixa.

**Essenciais que ja existiam ou entraram**: curtir, letras
sincronizadas, historico, playlists locais, importar playlist
publica Spotify/YouTube Music, radio da musica e do artista,
ir para artista/album, compartilhar, musica em segundo plano
no celular e **download offline** (menu da musica; arquivo na
pasta do app, toca sem rede e pode remover). Nao entrou:
crossfade/gapless fino e equalizador (ExoPlayer nao expoe sem
processador proprio), letras editaveis e biblioteca privada de
Spotify/YouTube Music (exige login oficial OAuth; playlist
publica importa por link).

- TV v2.13.0 (code 75), celular v2.13.0 (code 76).

## Protetor de tela nao entra tocando (v2.12.1)

Relato dele 16/12: no projetor, mesmo ouvindo musica, o
protetor de tela (Dream, timeout de 5 min no HY320) chamava.
Causa: `FLAG_KEEP_SCREEN_ON` so existia nos players de
video/TV ao vivo, nao na musica/radio. Agora um
`updateKeepScreenOn()` central segura a tela enquanto algo
toca (musica, radio, filme, TV ao vivo, inclusive resolvendo/
bufferizando entre faixas) e solta ao pausar/parar/acabar --
pausado, o Dream volta ao normal. ExoPlayer em
`WAKE_MODE_NETWORK` nos dois APKs (permissao WAKE_LOCK na TV).
No celular a tela so segura no video; musica em segundo plano
nao trava a tela acesa.

- TV v2.12.1 (code 74), celular v2.12.1 (code 75).

## Detalhe Aurora Glass, conceito 3 (v2.11.0)

Previa aprovada `previews-detalhe-mobile/conceito-3-aurora-glass.png`
implementada no detalhe do Lil Cine e no detalhe do Pluto TV
(mesmo desenho nos dois, celular fiel a previa e TV com D-pad na
mesma ordem visual):

- Backdrop em cartao arredondado com voltar/busca circulares e
  selo LIL CINE (Pluto: LIL CINE · PLUTO TV), fundo aurora.
- Cartao de vidro sobreposto: titulo, meta (ano, temporadas ou
  duracao, generos), nota ★ + dublado/legendado, "Continuar de
  onde parou" com barra de progresso quando ha posicao salva,
  botao verde Continuar/Assistir e acoes circulares (+ minha
  lista, ♥ favorito salvo no aparelho, compartilhar).
- Chips abaixo do cartao e sinopse. Filme mantem o fluxo atual:
  Assistir dublado, Legendado, Minha lista e, na segunda fileira,
  Fontes dubladas PT, Fontes legendadas, Do inicio (com progresso)
  e Jellyfin quando ha na biblioteca.
- **Serie continua sem botoes Assistir dublado/Fontes/Legendado**:
  chips sao os generos + Minha lista; apertar num episodio
  pergunta Padrao (automatico dublado), Legendado ou
  Personalizado. Com progresso salvo, o botao verde Continuar
  abre essa mesma pergunta pro episodio salvo (no Pluto, volta
  direto ao episodio, que e so dublado). Sem progresso, serie nao
  ganha botao de assistir: escolhe o episodio.
- Episodios com cabecalho + seletor "Temporada N" em pilula
  (abre a lista de temporadas) e cartoes de vidro com thumb,
  play sobreposto, progresso na thumb, titulo, duracao,
  "continuar de" quando salvo e descricao.
- Fonte salva ao continuar e o resto (Descobrir por topicos,
  musica em segundo plano, Pluto, players, seek, Voltar do
  player) intactos; sem textos de instrucao na interface.

- TV v2.11.0 (code 71), celular v2.11.0 (code 72). Nao instalado
  no projetor nem push GitHub nesta rodada; teste dele pendente.

## Radio por vibe + importar playlist (v2.12.0)

Pedido dele 16/12: autoplay so tocava o mesmo artista; quer
algoritmo estilo YouTube Music/Spotify e importar biblioteca do
Spotify/YouTube Music.

- **Radio por parecidas/mesma vibe**: artistas relacionados via
  Deezer (publico, sem chave; ex. Don Toliver -> Drake, Travis
  Scott, Future, Metro Boomin, 21 Savage) mandam nas consultas,
  junto com recomendados do proprio video e termos de vibe/genero
  do perfil. Artista da semente no maximo numa consulta curta a
  cada duas rodadas. Selecao intercala artistas: maximo 2 faixas
  do mesmo artista por lote, nunca duas seguidas havendo
  alternativa, anti-repeticao e gosto do perfil mantidos.
- **Importar playlist** em Minhas playlists: link publico do
  Spotify (embed oficial, sem login/senha; faixas casadas pela
  busca, ate 60), link publico do YouTube Music/YouTube (id da
  lista, ate 100) ou lista de texto "Artista - Musica" por linha.
- **Limite honesto**: biblioteca privada (curtidas, historico)
  dos dois servicos exige login oficial OAuth de cada um; nao
  entra por link e nenhuma senha e pedida. Caminho pratico:
  tornar a playlist publica, colar o link, importar e voltar a
  deixar privada se quiser.

## Descobrir por topicos, segundo plano e fonte salva (v2.10.0)

Pedido dele 16/12: detalhe de filme no celular estilo
Netflix/Disney+ (3 previas em previews-detalhe-mobile/, aguardando
escolha), tirar textos de instrucao da interface ("sem repetir",
"role pra carregar mais", "Volte para fechar", dicas de tecla),
Descobrir distribuido em muitos topicos, musica em segundo plano
no celular e fonte salva ao continuar.

- Textos de instrucao removidos da interface (TV e celular); a
  rolagem infinita continua, so sem anunciar.
- **Descobrir por topicos**: ~50 fileiras (doramas/K-dramas, acao,
  terror, natal, comedia, romance, ficcao, anime, documentarios,
  classicos, familia, suspense, crime, aventura, fantasia,
  faroeste, guerra, musical, anos 80/90, super-herois, zumbis,
  vampiros, espaco, mafia, novelas...), generos do gosto do
  perfil primeiro, mais topicos ao rolar e paginacao por skip no
  fim, sem repetir titulo na sessao (inclusive contra as fileiras
  de cima).
- **Musica em segundo plano no celular**: MusicService em
  primeiro plano com notificacao e controles (anterior, tocar/
  pausar, proxima, parar), WAKE_MODE_NETWORK, permissao de
  notificacao pedida na abertura.
- **Fonte salva**: ao tocar, grava origem/nome/titulo/URL/headers
  por titulo+episodio+perfil (e se era dublado ou legendado). Ao
  continuar, a mesma fonte vai primeiro na posicao salva (casa por
  URL ou origem+nome se o link renovou; se sumiu da lista, tenta o
  endereco salvo). Se falhar, as outras fontes entram sozinhas sem
  perder a posicao; erro antes de tocar nao apaga o continuar.
- TV v2.10.0 (code 70), celular v2.10.0 (code 71). APK baixado no
  projetor (md5 conferido), instalacao aguardando aprovacao dele.
  Sem push GitHub.

## Icone Orbita Hub aplicado (v2.9.1)

Ele escolheu o conceito 2, **Orbita Hub** (play no nucleo, orbita
com 3 nos = musica, Lil Cine e TV ao vivo), em 16/12. Aplicado
nos dois APKs: icone legado mdpi..xxxhdpi (48..192px), adaptive
icon API 26+ (foreground transparente + background aurora,
mipmap-anydpi-v26), roundIcon, icon.png 512 de fallback e banner
TV 640x360 full-bleed. Gerador reprodutivel em
tools/aplicar_icone_orbita.py a partir das previas aprovadas.

- TV v2.9.1 (code 69), celular v2.9.1 (code 70). Projetor nao
  atualizado nesta rodada (ele avisa quando ligar). Sem push
  GitHub nesta rodada.

## Detalhe mobile, rolagem infinita sem repetir, icone (v2.9.0)

Pedido dele 16/12 com foto do detalhe Pluto no celular:

- **Detalhe de filme/serie pensado pra celular** (principal e
  Pluto): hero menor, sinopse com mais linhas, conteudo em cartao
  de vidro escuro sobre o backdrop e botoes empilhados em largura
  total — nenhum cortando na direita. Serie continua sem botoes e
  episodio perguntando; filme igual. TV mantem D-pad.
- **Rolagem infinita recomendada sem repetir** na Musica
  ("Pra voce · sem repetir") e no Lil Cine ("Descobrir · sem
  repetir"): carrega mais ao rolar, conjunto de vistos da sessao
  (id + titulo) garante que musica/filme/serie nunca repete no
  feed. Sementes do gosto do perfil (artistas, estilos, generos
  de video aprendidos de plays/curtidas/tempo/pulos) misturadas
  com exploracao/novidade, pontuadas pelo Taste + nota/ano, com
  motivo na tela ("Porque voce ouve X"). Cinemeta pagina com
  skip= por combo tipo/genero.
- **Icone original**: 4 conceitos em previews-icone/ (Aurora L,
  Orbita Hub, Onda na Tela, Monograma LH) com mobile, banner TV
  e folha-resumo; oficial so troca apos ele escolher.

- TV v2.9.0 (code 68), celular v2.9.0 (code 69). Projetor nao
  atualizado nesta rodada (ele avisa quando ligar).

## Tela cheia, grade de canais, Pluto corrigido (v2.8.0)

Pedido dele 16/12 com fotos do celular:

- **Celular: Girar virou Tela cheia** de verdade nos players de
  filme/serie e TV ao vivo: paisagem automatica, barras do sistema
  escondidas (immersive sticky), video na tela inteira; tocar de
  novo ou sair do player volta ao normal. So no celular.
- **Botao Proporcao nos dois APKs** (filme/serie e TV ao vivo,
  todos os estilos): cicla Ajustar, Preencher (zoom), Esticar,
  16:9, 4:3, 21:9 e 1:1, persistido.
- **TV ao vivo em grade de canais** nos dois: cards de vidro com
  logo, nome e fonte (celular 2 por fileira, TV 4; busca 2/3),
  destaque e categorias na grade, D-pad e toque.
- **Busca/Explorar redesenhados** combinando com Aurora Glass:
  sem faixa preta (fundo aurora atras), cards de genero em vidro
  colorido translucido.
- **Pluto TV corrigido**: faltava `masterJWTPassthrough=true` (e o
  `stitcherParams` do boot era ignorado) — o master vinha 200 mas
  as playlists filhas iam sem JWT e tomavam 401, por isso nenhum
  canal tocava. Provado com matriz de variantes; vale canal e VOD.
  Canais Pluto marcados mortos pelo bug voltam pra grade
  (limpeza unica) e nao sao mais marcados por erro de sessao.
  Timeout de leitura do player subiu pra 25s (stitcher frio).
- **Animacao ao carregar**: pilula de vidro com spinner, pulso e
  tres pontinhos em sequencia, entrada suave; linhas de
  carregamento dos menus com spinner verde e fade.

- TV v2.8.0 (code 67), celular v2.8.0 (code 68). Projetor nao
  atualizado nesta rodada (ele avisa quando ligar).

## Auditoria v2.7.3

Auditoria pedida por ele 16/12: artefatos, assinatura, dex e
checklist conferidos. Um furo achado e corrigido: o detalhe do
Pluto TV ainda estava no desenho antigo (backdrop em faixa e
botao Assistir em serie); agora igual ao principal, fundo tela
cheia e serie sem botao de assistir. TV v2.7.3 (code 66),
celular v2.7.3 (code 67).

## Detalhe de serie sem botoes + episodio pergunta (v2.7.2)

Pedido dele 16/12 com foto: detalhe aproveitando melhor a tela
(backdrop cobrindo a tela inteira, veus p/ legibilidade e
info/episodios rolando sobre a imagem, sem faixa vazia). Em **serie** sairam os botoes
Assistir dublado / Fontes dubladas PT / Legendado / Fontes
legendadas do detalhe: sobram temporadas e episodios, e
apertar num episodio pergunta **Padrao (automatico dublado)**,
**Legendado** ou **Personalizado** (escolher a fonte na lista),
continuando da posicao salva. Em **filme continua o mesmo**:
detalhe e botoes como estavam. Vale TV e celular.

- TV v2.7.2 (code 64), celular v2.7.2 (code 65).

## Aurora Glass no celular + Voltar no player (v2.6.0)

Conceito 1 escolhido por ele em 16/12, so no celular (a TV nao
muda): fundo aurora verde/violeta desenhado como drawable (sem
custo por frame), vidro fosco translucido nos cards, busca,
ajustes e folha "Mais", navegacao inferior em pilula de vidro
flutuante com item ativo em pilula verde, mini player de vidro
escuro, cabecalho com avatar do perfil ativo, home com saudacao
+ busca em pilula, chips na Musica, transicao suave entre telas,
toque que encolhe de leve e player de musica com fundo da capa
borrado (desfoque barato por reducao/ampliacao) e letra em
cartao de vidro.

**Voltar no player de video (TV e celular)**: 1 clique com os
menus visiveis so fecha os menus; 1 clique sem menu mostra o
menu; so sai do player com 2 toques em Voltar em sequencia
rapida (1,5s), com aviso na tela. Menu de ajustes do player
fecha no primeiro Voltar; tela travada destrava sem contar.

- TV v2.6.0 (code 61), celular v2.6.0 (code 62).

## Seek fino e funcoes essenciais do player (v2.5.0)

Pedido dele 16/12: "quando eu vou passar o filme pela barra, ele
passa muito tempo, quero que passe de pouquinho e segurando vai
passando mais rapido, igual os players mais utilizados e adiciona
funcoes essenciais pra um player de video".

- **Seek fino progressivo**: toque na barra/setas/botoes -10s/+10s
  = 10s (antes a barra andava 30s por toque no controle). Segurar
  acelera com o tempo: ~30s em 1s, ~1min em 2s, ~2min em 3s, com
  HUD central mostrando "+1:06  43:20 / 1:58:00". Soltar confirma
  na hora; arrastar na barra e scrub relativo fino (largura
  inteira = no maximo 10min), toque na barra da passo de 10s pro
  lado tocado em vez de pular pra posicao.
- **Gestos no celular**: 1 toque mostra/esconde controles, 2
  toques nas laterais -/+10s (centro play/pause), arrastar na
  vertical esquerda brilho, direita volume, horizontal busca.
- **Essenciais**: travar tela (cadeado; no controle, Voltar/OK
  destrava), proporcao Ajustar/Preencher (zoom)/Esticar,
  repetir trecho A-B, pular abertura (+85s), captura de tela em
  Pictures/LilHub, PiP no celular (inclusive ao sair do app
  tocando) e Informacoes (fonte, resolucao, codec, bitrate,
  canais de audio) no menu do player e nos ajustes do player.
  Sincronia de legenda ja existia; sincronia de audio nao entrou
  (Media3 nao expoe atraso de audio sem processador proprio).
- TV v2.5.0 (code 60), celular v2.5.0 (code 61).

## Player de video Classico, desenho da foto (v2.4.0)

Pedido dele 16/12 com foto: "quero a aparencia do player de
videos assim, adaptando os botoes que temos no player atual".
Inclui tambem os Ajustes em menus especificos da rodada anterior
(v2.3.0 local, nao instalada sozinha).

- **Novo estilo "Interno Classico", padrao**: topo com voltar +
  titulo (e fonte) a esquerda e menu "•••" a direita, video limpo
  no meio, barra de progresso fina com bolinha branca e tempos
  nas pontas, fileira inferior de icones espacados com
  play/pause circular verde em destaque no centro. Cores Lil Hub
  (verde no progresso/play no lugar do vermelho da foto).
- Botoes atuais adaptados ao desenho: Audio, Legendas,
  Velocidade, -10s, play/pause, +10s, Proximo episodio (serie),
  Fontes e Girar (celular) / Ocultar controles (TV). O menu do
  topo abre as mesmas acoes em lista. TV ao vivo no mesmo
  desenho: voltar + canal + menu no topo, Canal -/play/Canal +
  (e Girar no celular) embaixo.
- Topo e controles escondem/mostram juntos (gesto e tempo de
  esconder de sempre); foco D-pad deterministico comeca no play,
  sobe pra barra/topo e desce pros icones; celular por toque.
- IPTV/Cinema/Compacto e os externos (VLC/MX/Just/mpv/escolher)
  continuam em Ajustes > Player de video. Migracao unica de
  indice: quem estava no IPTV (padrao antigo) cai no Classico;
  Cinema/Compacto/externo escolhido e preservado.
- TV v2.4.0 (code 59), celular v2.4.0 (code 60).

## Ajustes em menus especificos (v2.3.0)

Pedido dele 16/12: "as configuracoes estao muito poluidas, divide
elas em menus especificos". Saiu o painel com categorias de um
lado e opcoes do outro (celular: chips + painel embaixo).

- **Ajustes virou so a lista de menus**: Perfil e recomendacoes,
  Lil Cine, Addons Stremio, Contas e fontes, Player de video,
  Legendas, Musica, TV ao vivo e Sobre. Cada menu abre sua tela
  propria limpa; nada empilhado na mesma tela.
- Os paineis grandes tambem dividiram: "Lil Cine e addons" virou
  Lil Cine (modo dublado/legendado, qualidade, Pluto TV), Addons
  Stremio (ativar/testar/so dublados/remover/adicionar) e Contas
  e fontes (Real-Debrid, Jellyfin, Plex, lista VOD M3U); as
  legendas sairam do Player de video p/ menu proprio.
- **Voltar** (controle ou botao "‹ Ajustes" no topo da tela do
  menu) retorna a lista de menus, com foco no menu de onde veio.
  Entrar em Ajustes sempre abre a lista. Foco deterministico:
  lista no menu atual, tela do menu na primeira opcao (Sobre foca
  o voltar). Celular: mesma lista, por toque.
- Nenhuma opcao removida nem chave de preferencia trocada:
  auditoria das 50 linhas/65 tags do painel antigo contra o novo,
  identicas; perfis, addons, tokens e links pessoais preservados
  no install por cima (`pm install -r`).
- TV v2.3.0 (code 58), celular v2.3.0 (code 59).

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
  serviço são mantidos (é o modelo grátis dele), sem Widevine.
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

Pedidos dele 16/12: players novos igual apps IPTV + player externo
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
  Debrid do usuario (downloads/torrents dele, unrestrict), Jellyfin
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

Pedido dele 16/12: tirar configuracoes inuteis, configuracoes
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

Pedido dele 16/12 com foto: destaque do Lil Cine parecia
desconexo da interface e sinopse grande fazia os botoes
sumirem. Ele escolheu o conceito 1 (editorial integrado) das
3 previas em previews-destaque/.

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

Pedido dele 16/12: mesma analise das musicas p/ filmes pararem de
depender do PC. Problema: HY320 nao decodifica AC3/EAC3/DTS por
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

Pedido dele 16/12: aplicar as correcoes (sem PC, play rapido) no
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

Wake-on-LAN cancelado pelo Roberth (15/12: nem na mesma rede acordou).
O app nao acorda PC ao abrir nem p/ musica/filme; resolvedor virou
ultimo fallback opcional nas duas versoes, nunca requisito.

Investigacao (GitHub/apps: Metrolist, NewPipe/PipePipe, InnerTune,
ViMusic/RiMusic mortos, Spotube, Harmony/Musify, LibreTube/Piped,
Invidious, yt-dlp, youtubei.js/BgUtils, JioSaavn/Audius/SoundCloud)
+ testes medidos das aceitacao (VOGUE, Nonstop, Janice STFU) e BR:

- **Primaria provada: Invidious com proxy `local=true`**
  (`/latest_version?id=&itag=140&local=true`): entregou as 3 de
  aceitacao + Matue/Anitta oficiais, 2,6 MB medidos com Range 206,
  sem poToken no aparelho e sem amarrar no IP dele. Antes o app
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
placa cabeada dele em **Ajustes → Música e resolvedor →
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

**Perfis locais** (Roberth, Jucy, Mãe, Convidado) com gostos separados,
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

`bash build.sh` (TV, saída `build/LilHub-TV.apk`) e
`bash build-phone.sh` (celular, saída `build/LilHub-celular.apk`) —
aapt2 + javac + d8 + apksigner, chave AOSP. Os dois usam a pasta
`build/`: copie o APK de um antes de buildar o outro.

## Resolvedor opcional auto-hospedado

Sem resolvedor, algumas músicas podem cortar em ~1 MiB: o googlevideo impõe
esse teto por vídeo/IP quando não há token de integridade honrado. Quem
quiser o destrave máximo hospeda o próprio resolvedor (script em
`resolver/resolver.py`, só Python 3 + yt-dlp + Node). Ele baixa o áudio no
IP de quem hospeda, guarda em cache (`~/lilhub-resolver/cache/`) e serve o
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
   # ~/.config/systemd/user/lilhub-resolver.service
   [Unit]
   Description=Lil Hub resolver
   After=network-online.target
   [Service]
   ExecStart=/usr/bin/python3 %h/lilhub-resolver/resolver.py --host <IP> --port 8797
   Restart=on-failure
   [Install]
   WantedBy=default.target
   ```

   Depois: `systemctl --user daemon-reload && systemctl --user enable --now lilhub-resolver`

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
- garante o **lilhub-resolver enabled** com `Restart=on-failure` e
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
e **FastCine** pelo link pessoal gerado nos sites deles (Ajustes →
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
