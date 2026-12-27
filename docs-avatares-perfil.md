# Avatares de personagem do perfil

Catálogo estilo Netflix/Disney+ na criação/edição de perfil
(celular e TV, mesmo `ProfileEditor`): botão "Personagens de
filmes e séries (192+)" abre `AvatarPicker` com categorias
(Heróis, Cinema, Séries, Animação e família, Anime, Dorama,
Terror), busca sem acento por personagem/título e grade em
levas de 24 ("Mostrar mais"), 4 colunas no celular e 6 na TV
com D-pad explícito.

## Como a arte chega (manifest embutido + prefetch)

- Cada entrada já nasce com **uma URL `image.tmdb.org`
  específica** no manifest embutido `AvatarManifestCore`
  (192 URLs únicas, gerado por
  `tools/avatar-catalog/generate_manifest.py` a partir do addon
  TMDB pt-BR que o Lil Cine já usa, `PtMeta.TMDB_HOSTS`):
  - **elenco (65):** foto w342 do ator/atriz cujo personagem
    casa com o rótulo (`app_extras.cast` do meta, ex. Jenna
    Ortega/Wednesday Addams pra Wandinha, Álvaro Morte/Profesor
    pro Professor);
  - **arte (127):** backdrop w780 (ou poster w500) do título
    exato (casamento título+ano na geração) pra animação/anime
    (foto seria do dublador), criatura/máscara/CGI
    (Pennywise, Godzilla, Darth Vader…), grupo/dupla e
    rótulo=título. Mesmo ator em dois personagens não repete a
    foto: um dos dois fica com a arte do título.
- Nenhuma imagem é embutida no app nem baixada pro repositório:
  só as URLs. O picker **não busca nada** no aparelho — sem
  inicial genérica esperando resolução, sem "Carregando…" por
  célula e sem nota técnica na tela; tocar escolhe na hora.
- `AvatarPicker.prefetchAll` baixa **em paralelo** (pool 6;
  3 em aparelho fraco, 2 com internet fraca) a variante w342
  de todas as 192 artes pro cache em disco (`img`, mesma chave
  que o `loadImg` pede na célula; ~4,9 MB na primeira vez,
  depois só confere o disco e baixa o que faltar/expirar em
  30 dias) e decodifica as primeiras pra memória com teto de
  4 MB (não em aparelho fraco). Dispara ocioso 25s após a home
  (internet fraca pula), ao abrir o editor e ao abrir o picker;
  rodada limpa vale 6h, com falha repete após 1 min na próxima
  abertura do editor/picker. Célula fora da memória sai do
  disco, sem rede.
- No perfil sincroniza só `tmdbimg:<url>|<rótulo>`, com a URL
  no tamanho do manifest (prévia grande/TV mantém qualidade).
  Celular, TV e PC só renderizam esse formato com allowlist
  estrita (`https://image.tmdb.org/t/p/<tamanho>/<arquivo>`);
  outro host vindo de sync/backup volta pra inicial.
- Perfil infantil só vê Animação e família (inclusive na
  busca); ligar o infantil com personagem de outra categoria
  volta o avatar pra inicial.

## Limites honestos

- **Fonte:** foto de elenco é retrato do ator/atriz, não still
  caracterizado do personagem (o TMDB não expõe avatar
  licenciado estilo Netflix/Disney+); arte de título é
  backdrop/poster, cujo recorte quadrado central pode pegar
  elenco ou cena. É o teto da fonte pública disponível.
- **Legal:** as imagens continuam dos seus donos; o app só
  referencia a URL remota do TMDB como já faz com capas do
  Lil Cine, sem redistribuir arquivo. Isso não concede
  licença de uso comercial das artes/personagens — pra
  publicação ampla/loja, o caminho seguro é arte própria ou
  licenciada (os presets e a galeria continuam existindo).
- **Rede:** primeira vez (ou cache limpo/expirado) o prefetch
  precisa de rede uma vez pra ~4,9 MB; offline antes disso, a
  célula mostra a inicial atrás até o prefetch conseguir. Se
  o TMDB remover/trocar uma imagem, aquela arte cai pra
  inicial até regenerar o manifest.
- **PC:** renderiza o avatar `tmdbimg:` sincronizado, mas
  ainda não tem o seletor de catálogo (escolha é no
  celular/TV).
- **Validação:** `python3 tools/avatar-catalog/validate.py`
  confere cobertura/unicidade do manifest, picker sem
  busca/nota/espera e prefetch ligado; o harness puro
  `tools/avatar-catalog/Harness.java` roda as regras sem
  Android/rede. Regenerar o manifest é manual
  (`generate_manifest.py`, bate no addon; `--from-cache`
  reemite do cache) e nunca roda no build.
