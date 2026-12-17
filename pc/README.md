# Lil Hub PC — Windows e Linux

Versão de computador do Lil Hub, em Electron, no nível do
Android (v2.37.5). Sem endereço, token ou link pessoal
embutido no código: a configuração da conta vem de
`firebase-config.json` ao lado do app (fora do Git, igual ao
Android) e cada usuário entra com a própria conta.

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
  em Sua conta → "Música sincronizada entre aparelhos".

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
- **Lil Cine**: fileiras por gênero, doramas/K-dramas e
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
  lista. **Ajustes** em painéis: conta, música, player de
  vídeo, addons e fontes, backup (exportar/importar JSON
  compatível, sem senhas nem tokens) e downloads, sobre.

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

- O PC abre direto no Lil Cine (sem tela inicial separada).
- Mais categorias no Lil Cine, incluindo **4K**: só filmes com fonte 2160p/4K confirmada nas fontes.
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
- **Lil Cine enxuto**: só as categorias mais usadas no topo
  (4K, Dorama, Anime, Terror, Comédia, Ação, Romance, Suspense,
  Drama e Animação).
- **Busca própria do Lil Cine**: a lupa abre um menu de busca
  só de filme/série/dorama, com buscas recentes, categorias pra
  explorar e resultados em grade uniforme.
