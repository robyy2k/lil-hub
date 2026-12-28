# Droppi PC — Windows e Linux

Versão de computador do Droppi, em Electron, no nível do
Android (v2.37.5). Sem endereço, token ou link pessoal
embutido no código: a configuração da conta vem de
`firebase-config.json` ao lado do app (fora do Git, igual ao
Android) e cada usuário entra com a própria conta.

## Velocidade e ícones (v2.0.10)

- **Fontes sem esperar o addon mais lento**: busca com prazo
  global de 8s (antes até 25s), saída antecipada quando já tem
  fonte dublada de addon confiável, cache de 20 minutos,
  pré-busca ao abrir o detalhe e do próximo episódio já aos
  60s do fim. O AnimesFHD não roda mais duplicado e o título
  em português é buscado em paralelo, fora do caminho crítico
  (com fila de no máximo 4 por vez nos cards).
- **Música**: resolver a mesma faixa não duplica (play, clipe
  e pré-busca compartilham), a próxima é pré-carregada no
  player ocioso perto do fim da atual e o crossfade já nasce
  preparado; o resolver retorna assim que a rota principal
  responde, sem esperar a de emergência.
- **Player de vídeo**: fonte que não começa em 12s ou congela
  por 10s cai pra próxima sozinha; HLS com buffer maior,
  pré-busca de fragmento e retomada direto na posição.
- **Sem glyph solto na interface**: estrela da nota, play do
  Assistir e nota da letra são ícones SVG desenhados; toast e
  notificação ficaram só com texto.

## Música do começo (v2.0.9)

- Escolher uma música começa do começo: a posição guardada só
  vale para a faixa dona dela (retomar a restaurada/sincronizada
  e troca de fonte da mesma faixa). Clicar em outra, voltar numa
  que já tocou, próxima/anterior e clique na fila começam do
  zero, sem herdar o minuto da faixa anterior. A sincronização
  em tempo real entre PC, celular e projetor continua igual.

## Música sincronizada em tempo real (v2.0.8)

- Mesma música e mesmo minuto no PC, celular e projetor,
  nos dois sentidos, em tempo real: quem toca publica
  play/pause/seek/troca na hora + posição a cada 8s; os
  outros acompanham em poucos segundos, corrigindo a
  deriva sem reiniciar. Pausar ou pular em qualquer
  aparelho vale em todos; abrir o PC com música tocando no
  celular entra junto, e parou num, continua do mesmo
  minuto no outro. Precisa da mesma conta logada; desliga
  em Sua conta, em "Música sincronizada entre aparelhos".

## O que tem (v2.0.3)

- **Tela inicial completa (modo antigo do PC)**: destaque,
  continuar assistindo e as fileiras de recomendação na
  inicial. A inicial limpa (só destaque + menus) ficou só
  no celular e no projetor.
- **TV ao vivo desktop**: todos os canais das mesmas fontes
  do Android (Brasil, Português, Portugal, Samsung TV Plus
  Brasil, LG Channels Brasil e Pluto TV Brasil), sem corte,
  com categorias à esquerda e contagem, busca, ordenação
  em destaque/A–Z e favoritos.
- **Rolagem sem congelar**: carregamento infinito com freio,
  sem religar todos os cards/músicas a cada leva e sem
  renderizar o que está fora da tela.

- **Login sincronizado (primeiro da fila, como pedido)**:
  mesma conta do celular e do projetor, por e-mail/senha ou
  Google (código no navegador). Perfis, curtidas, playlists,
  histórico, minha lista, favoritos, continuar assistindo,
  fila de música com posição e configurações sincronizam nos
  dois sentidos, no mesmo formato do Android. Atualiza ao
  abrir, a cada 2 minutos e poucos segundos depois de mudar
  algo; tem botão "Atualizar agora" e liga/desliga do
  automático. Sair guarda tudo na conta antes e só depois
  limpa este PC (downloads inclusive); sem guardar, não sai.
  Senha, sessão e arquivos baixados nunca vão pra conta.
- **Perfis**: criar, renomear, trocar cor e apagar (Convidado
  sempre fica), igual ao Android. A lista sincroniza; o
  perfil escolhido fica só neste PC.
- **Início**: destaque girando, continuar assistindo do
  perfil, "Feito pra você", "Porque você assistiu X",
  músicas pra você, filmes/séries em alta, doramas,
  C-dramas, minha lista e **rolagem infinita** paginando o
  catálogo sem repetir nada da tela. O gosto é o mesmo do
  Android (`taste_<perfil>`): o PC lê e grava, então aprender
  aqui melhora celular/projetor e vice-versa.
- **Droppi Cine**: fileiras por gênero, doramas/K-dramas e
  C-dramas, busca pelo nome em português ou original, gênero
  filtrando de verdade (dorama só dorama, terror só terror,
  "comédia romântica"…), sugestões conforme digita (máximo
  4, estilo YouTube: "raul se" completa Raul Seixas).
- **Título e sinopse em português** igual ao Android: mapa
  curado, TMDB pt-BR e sinopse em PT quando não existe —
  nunca inglês, nunca "sem sinopse".
- **Assistir**: pergunta Dublado / Legendado / Personalizado
  / Baixar, igual ao Android. Fontes dos addons PT-BR
  embutidos (King Cine, FenixFlix, Kydra, Nika, HdHub,
  Brazuca, MediaFusion) ou dos addons da sua conta, dublado
  primeiro, espanhol recusado sempre, troca de fonte no
  player e avanço automático quando uma falha.
  Real-Debrid e addon extra são do usuário (Ajustes); logado,
  ficam guardados só na conta dele, igual ao Android.
  **Acervo livre (Wikimedia Commons)**: reserva legal sem
  link pessoal, ligável/desligável em Ajustes > Addons e
  fontes — clássico em domínio público e obra com licença
  livre declarada (CC0/CC BY/CC BY-SA), áudio original,
  só filme e fora do perfil infantil. Não é catálogo
  comercial e nunca entra na frente de dublado PT-BR.
- **Player de vídeo próprio**: play/pause, ±10s, volume,
  velocidade, fonte, miniplayer (PiP), tela cheia, controles
  que somem, atalhos (espaço, setas, F, M, Esc),
  **pular abertura/resumo** no tempo certo do episódio
  (IntroDB/TheIntroDB + aprendizado sincronizado com o
  Android, recap e abertura separados) e **próximo episódio
  automático** com cartão e contagem (pré-busca as fontes).
- **Música**: busca do YouTube Music (termo parcial acha),
  "Feito pra você" e "Porque você ouve X" pelo rádio das
  suas curtidas/histórico, descobertas com rolagem infinita
  sem repetir, fila infinita pelo rádio do YouTube Music com
  conhecida em minoria (curtidas/playlists/histórico que
  combinam com o gosto) e sem repetir na sessão, curtidas,
  playlists, histórico, aleatório/repetir, fila editável.
- **Player de música em tela cheia**: capa com fundo
  desfocado, **letra karaokê** (LRCLIB, trecho cantado em
  verde), **videoclipe** quando confirmado e **Modo Só
  Clipe**, curtir, playlist, baixar, **crossfade**
  (desligado/3/5/8/12s), **equalizador** de 5 bandas com os
  presets do Android e **sleep timer** (fim da música ou
  minutos, com fade no fim).
- **Download offline**: música pelo player em tela cheia,
  filme/episódio pela opção Baixar. Progresso animado no
  app, notificação do sistema ao concluir, tela Downloads
  pra tocar offline e apagar. Fonte inválida ou pequena é
  pulada e tenta a próxima. Arquivos ficam só neste PC.
- **TV ao vivo**: todos os canais (iptv-org Brasil/
  Português/Portugal, Samsung TV Plus Brasil, LG Channels
  Brasil e Pluto TV Brasil), categorias, busca, favoritos.
- **Biblioteca**: curtidas, playlists, recentes e minha
  lista. **Ajustes** por abas (Conta, Neste PC, Segurança
  da nuvem, Atualização, Addons e fontes, Backup e
  downloads, Sobre) com grade de cards e avisos longos
  recolhidos em "Ver detalhes". Rodapé esquerdo só com
  versão/plataforma; avatar circular no topo direito
  (foto ou iniciais) abre Conta/perfil.
  Sessão da conta cifrada com o cofre do sistema; sem cofre
  disponível ela fica só em memória enquanto o app estiver
  aberto (nunca em texto puro no disco) e o app avisa.

## Limitações honestas

- Fonte só em HEVC/x265 ou MKV pode não tocar no player do
  PC (limite do Chromium); o app prefere MP4/HLS 1080p,
  penaliza HEVC/MKV na escolha e avança pra próxima fonte
  sozinho quando uma falha. Baixar o título também resolve.
- Título que só tem fonte de streaming (HLS) não baixa como
  arquivo; o app avisa em vez de fingir.
- O pacote Windows é gerado e conferido estruturalmente no
  Linux; teste em Windows real é com o usuário.

## Como rodar / empacotar

```
npm install
npm start          # roda direto
npm test           # testes de merge/sync/parsers (sem rede)
npm run pack:linux # dist/LilHub-linux-x64/ (portátil)
npm run pack:win   # dist/LilHub-win32-x64/ (portátil, LilHub.exe)
```

Entregáveis portáteis ficam em `~/workspace/your_files/`:
`LilHub-PC-Windows.zip` e `LilHub-PC-Linux.tar.gz`. É só
extrair e abrir o `LilHub` (Linux) ou `LilHub.exe`
(Windows), sem instalar. Dados da v1 (curtidas, minha
lista, continuar, Real-Debrid) são migrados na primeira
abertura da v2.


## Novidades v2.0.4

- O PC abre direto no Droppi Cine (sem tela inicial separada).
- Mais categorias no Droppi Cine, incluindo **4K**: só filmes com fonte 2160p/4K confirmada nas fontes.
- Sem barra de busca fixa no topo: cada menu tem seu ícone de pesquisa num lugar próprio (Ctrl+K também abre).

## Novidades v2.0.5

- **Música estilo Spotify (opção 1)**: busca em campo
  arredondado no topo da tela de Música (sugestões até 4,
  Ctrl+K foca o campo), saudação (Bom dia/Boa tarde/Boa
  noite) e abas Tudo / Música / Playlists / Artistas
  organizando as seções de verdade.
- **Músicas e playlists em cards**: capa quadrada, título,
  artista, botão de tocar verde no passar do mouse e
  indicador da música tocando. Atalhos rápidos, "Feito pra
  você", recentes, "Porque você ouve…", artistas, curtidas,
  suas playlists e coleções (Descobertas, Hits Brasil, Trap
  brasileiro…), sem repetir música entre as seções e com
  descobertas infinitas sem repetir nem congelar a rolagem.
  Clicar numa playlist toca a fila dela e abre a playlist;
  clicar numa música toca com o contexto da seção.
- **Painel "Tocando agora" ao lado**: ao tocar uma música,
  abre a janela da direita estilo Spotify com capa grande,
  curtir, letra (quando existe) e a fila "A seguir" clicável.
  Fecha no X e reabre pelo botão novo da barra de música;
  em janela menor vira painel sobreposto, sem espremer o
  conteúdo. Barra de música e tela cheia continuam iguais.

## Novidades v2.0.7

- **Playlists de música tocando de verdade**: nova rota de
  stream (cliente visionOS pela rede do Chromium) serve a
  faixa inteira; antes a rota principal cortava em 1 MB e a
  reserva falhava sob carga, então muita música pulava. Um
  erro não pula mais o candidato bom seguinte, fonte que não
  começa em 9s cai pra próxima e, se todas falharem, o app
  re-resolve do zero antes de pular. A próxima da fila é
  pré-buscada enquanto a atual toca.
- **Categorias pré-carregadas**: ao abrir, Dorama, Anime,
  C-drama, Terror, Comédia, Ação, Romance, Suspense, Drama,
  Animação e Ficção científica enchem o cache por trás, sem
  mostrar nada e sem pesar — centenas de títulos certos do
  gênero em cada uma. Apertar abre de cara e rola infinito.
  Nas aberturas seguintes só entram os títulos novos.
- **4K pronto ao abrir**: a conferência de fontes 4K começa
  junto com o app, invisível e mais rápida (corrida entre
  addons, o primeiro que confirma encerra), com confirmados
  pré-carregados. Menu 4K novo: cabeçalho bonito, grade
  uniforme e selo dentro da capa.
- **Sincroniza tudo**: perfil ativo igual nos três aparelhos
  (logar no PC adota o perfil da conta), addons por união
  (adicionar no PC aparece na TV/Android e vice-versa, com
  remoção sincronizada) e timestamp por chave, pra mexer numa
  coisa num aparelho não apagar outra mexida no outro.

## Novidades v2.0.6

- **AnimesFHD embutido**: anime dublado PT-BR casando o título
  no catálogo dele (dublado primeiro), sem conta/link pessoal.
- **Addons de link pessoal** nos Ajustes: FrostStream, Sessão
  Fechada, BXStream, PenguPlay, Flix-Streams, NoirPlus e
  FastCine, com "Pegar meu link" (abre o site) e "Colar meu
  link" conferindo o link antes de salvar.
- **Embutidos ocultos**: Ajustes mostram só "Seus addons" (os
  que a pessoa adicionou), com ativar/desativar e remover. As
  fontes embutidas entram sempre, mesmo com addons da conta.

## Novidades v2.0.6

- **Música idêntica ao Spotify**: grade uniforme aproveitando a
  tela toda (todos os cards do mesmo tamanho, sem um maior que o
  outro), atalhos rápidos em 4 colunas, chips e busca no padrão
  Spotify e capas reais nas coleções de gênero.
- **Droppi Cine enxuto**: só as categorias mais usadas no topo
  (4K, Dorama, Anime, Terror, Comédia, Ação, Romance, Suspense,
  Drama e Animação).
- **Busca própria do Droppi Cine**: a lupa abre um menu de busca
  só de filme/série/dorama, com buscas recentes, categorias pra
  explorar e resultados em grade uniforme.

## Isolamento de identidade, Connect remoto e Google (21/12/2026)

- **Namespace local por identidade**: as preferências locais vivem
  em `lilhub_prefs_v2:uid:<uid>`, `lilhub_prefs_v2:guest:<id>` ou
  `lilhub_prefs_v2:anon`, com ponteiro `lilhub_identity_v1`.
  Logout entra como convidado novo e zerado (sem perfil, addons,
  histórico, Continuar, nuvem ou Connect da conta anterior);
  outra conta só enxerga os dados dela. Trocar de identidade
  para timers/polls/heartbeat, invalida respostas assíncronas
  atrasadas por geração + uid esperado e limpa a memória, sem
  apagar a nuvem nem o namespace local da conta anterior.
  Downloads ficam em subdiretório por hash do escopo.
- **Connect remoto**: o seguidor comanda o aparelho ativo pelo
  campo `command` dentro de `now.sessions[profileId]`, no mesmo
  documento `users/{uid}/state/music_now` (sem caminho nem regra
  nova). Schema exato do comando (o mesmo que o Android usa):

  ```json
  { "commandId": "origem:ms:rand", "targetDeviceId": "...",
    "originDeviceId": "...", "profileId": "...",
    "type": "play|pause|toggle|next|prev|seek|shuffle|repeat|select|playSong|queueAdd|queueMove|queueRemove|queueClearUpcoming|volume",
    "payload": {}, "createdAt": 0, "expiresAt": 0 }
  ```

  Payloads: play/pause/toggle/next/prev/queueClearUpcoming `{}`;
  seek `{posMs}`; shuffle `{shuffle}`; repeat `{repeat:0|1|2}`;
  select `{index,songId}`; playSong
  `{song,queue:[song],index,shuffle,repeat}`; queueAdd
  `{song,position:'next'|'end'}`; queueMove
  `{fromIndex,toIndex,songId}`; queueRemove `{index,songId}`;
  volume `{level:0..100}` ou `{delta:-100..100}`. O ativo
  confirma publicando a sessão com `command:null`,
  `lastCommandId` igual ao comando e o `volume` atual. Comando
  expira em 15 s, duplicado não reaplica e o heartbeat do ativo
  não apaga comando pendente.
- **Login Google no PC**: código pronto (navegador padrão +
  loopback `http://127.0.0.1:<porta-efêmera>/oauth2callback`,
  PKCE S256, `state`/`nonce` conferidos, timeout/cancelamento
  sem estado parcial, sessão cifrada). Cadastro no console
  **feito em 21/12/2026**: cliente OAuth Desktop **Droppi PC**
  criado no projeto `lil-hub`, Client ID público já em
  `googleDesktopClientId` na config e já adicionado aos
  **Allowed client IDs** do provedor Google no Firebase
  Authentication (consentimento em produção). O que falta é
  só a via de troca: o endpoint de token do Google exige
  `client_secret` de cliente Desktop mesmo com PKCE, então o
  `POST /desktop/exchange` já está implementado no
  `auth-broker/` (segredo só como secret do Worker), mas o
  **deploy na Cloudflare feito e testado em 21/12/2026**:
  Worker `lil-hub-login` em
  `https://lil-hub-login.robinhoraymond09.workers.dev`,
  com `googleAuthBrokerUrl` preenchido e
  `googleDesktopExchange: true` nas configs locais do PC
  e do Android. Falta atualizar o segredo
  `LILHUB_FIREBASE_CONFIG_JSON` do GitHub com o mesmo JSON
  público, recompilar com aprovação e confirmar login real
  no PC e no projetor; só depois apagar segredos antigos
  ou intermediários no Google Cloud Console. Não ligar
  `googleDesktopPkceOnly` sem prova real.
- **Isolamento estrito por perfil (Connect)**: leitura,
  adoção, publicação, heartbeat, ack, comando e
  `followerPlaying` são escopados por `(uid, profileId)`;
  escrita enfileirada do perfil A nunca publica como B,
  comando/ack/release de A só tocam a sessão A, otimista é
  etiquetado por perfil e a troca de perfil libera a sessão
  anterior, limpa otimista/ack/adoção e passa pelo gate do
  perfil novo sem pausar a reprodução local à toa.
- **Tela cheia + letra**: duas colunas (capa grande,
  metadados/Curtir, seek, controles e secundárias discretas
  à esquerda; letra protagonista à direita), fundo em
  gradientes radiais da paleta da capa com transição, sem
  blur/backdrop (leve pra Intel HD 4600). Letra sincronizada
  inteira e clicável (seek local ou remoto no seguidor),
  ativa branca com fração cantada e vizinhas suaves, scroll
  acompanha a posição efetiva; letra sem sincronia é
  estática e rotulada.
- **MPRIS no Linux**: serviço próprio
  `org.mpris.MediaPlayer2.lil_hub` no processo principal
  (`mpris.js`, D-Bus puro, sem dependência), com
  title/artist/album/artUrl/length, PlaybackStatus,
  Position/Seeked e Play/Pause/PlayPause/Next/Previous/
  Seek/SetPosition/Volume/Loop/Shuffle — inclusive seguidor
  (comanda o remoto, sem áudio local). O MediaSession do
  Chromium é desligado no Linux pra não duplicar o player
  no widget; no Windows vale `navigator.mediaSession`.

## Consolidação PC (22/12/2026)

- **Atualização no Linux**: passo a passo em Ajustes >
  Atualização. O instalador confere tamanho/sha256, instala
  em `~/.local/opt/lil-hub` sem sudo, cria/atualiza
  `~/.local/share/applications/lil-hub.desktop` e atualiza
  o cache da gaveta de aplicativos. Se não concluir, há um
  comando único revisado (sem sudo, sem rede) com botão
  Copiar e a nota do caminho manual recolhida em
  "Ver detalhes".
- **Fila**: arrastar e soltar as próximas na gaveta (subir/
  descer continua), com a gaveta aberta e atualização
  otimista no lugar, sem redesenhar a tela toda. Aleatório
  embaralha as próximas de verdade, então a próxima é a
  mesma em todos os aparelhos pelo `music_now` (schema
  intacto); crossfade publica destino e próxima no início.
- **Handoff/comando**: transferir fixa a presença do
  destino só nesta tela (nunca republica), mostra
  "Transferindo para..." e confirma ou avisa timeout.
  Comando sem confirmação também avisa e a tela volta ao
  estado do aparelho ativo. Escrita sobre snapshot velho
  não sai, pra não apagar presença/sessão de outro
  aparelho.
- **Pré-cache silencioso**: atual e próximas em disco, um
  de cada vez, sem tocar e sem avisar, isolado por conta
  e perfil com teto de 512 MB por perfil (despeja o menos
  recente fora de atual + próximas). A troca de faixa usa
  o arquivo na hora; se ele falhar, o stream assume na
  mesma posição.
