# Watch Party — backend (Cloudflare Worker + Durable Object)

Serviço de salas sincronizadas do Lil Hub. Estado **efêmero, só em
memória, sem banco**: uma sala é um Durable Object `WatchPartyRoom`
endereçado pelo código da sala. Se o objeto for despejado ou o Worker
reiniciar, a sala acaba e os clientes criam outra. Não há conta,
e-mail nem UID neste serviço; ninguém loga token/e-mail/UID (não há
`console.*` no código).

> Estado atual: **sala online com a versão anterior; o gate de
> prontidão/caps/`closeMedia`/`sourceCap` descrito aqui está no
> código, ainda sem deploy.** Deploy só com aprovação expressa
> (passos no fim deste arquivo).

## Rotas

| Rota | O que faz |
| --- | --- |
| `POST /api/wp/rooms` | Cria a sala, gera o código e devolve os metadados mínimos |
| `GET /api/wp/rooms/:code/ws` | Upgrade WebSocket para o objeto da sala |
| `GET /api/wp/health` | `{ ok, serverNowMs }` (checagem pós-deploy) |

### Criar sala

```http
POST /api/wp/rooms
Content-Type: application/json

{ "allowGuestPause": false,
  "media": { "kind": "movie", "mediaId": "tmdb:603", "title": "Matrix",
             "posterUrl": "https://image.tmdb.org/t/p/w500/x.jpg" },
  "playback": { "playing": false, "positionMs": 0 } }
```

```json
201 { "code": "K7QX2M", "hostToken": "<opaco>", "hostPeerId": "p_...",
      "wsPath": "/api/wp/rooms/K7QX2M/ws", "revision": 1,
      "serverNowMs": 1766880000000 }
```

- Código: 6 caracteres do alfabeto sem `0/O/1/I` (mesmo do núcleo do
  cliente). Colisão com sala viva tenta outro código (até 5 vezes).
- `hostToken`: opaco, emitido uma vez nesta resposta. O cliente guarda
  **em memória** e apresenta na mensagem `join` do WebSocket — nunca na
  URL (URL vaza em log). O servidor guarda só o hash SHA-256, em
  memória, dentro do objeto da sala.
- `media` é opcional na criação (pode vir depois via `setMedia`).
  `playback.playing: true` na criação vira só intenção
  (`intentPlaying`): o filme espera o gate de `ready`.
  `sourceCap` não vai na criação — o host manda depois do `join`,
  em `setMedia`/`sync`/`play`.
- Criação tem rate-limit de 10/min por IP (binding `CREATE_LIMITER` +
  contador em memória de reserva; o IP só entra como hash).

### Entrar e conversar (WebSocket)

Conecta em `GET /api/wp/rooms/:code/ws` e a **primeira mensagem** tem
que ser o `join` (timeout de 10 s):

```json
{ "type": "join", "displayName": "Roberth", "hostToken": "<só o host>" }
```

Quem apresenta o `hostToken` certo entra como host (inclusive na
reconexão); qualquer outro entra como convidado, mesmo com token
errado. Resposta: `{ type: "joined", peerId, role, chat: [...buffer],
...snapshot }`. Os demais recebem `{ type: "state", action: "join",
...snapshot }`.

Snapshot (em `joined` e em todo `state`): `code`, `revision`,
`hostPeerId`, `hostOnline`, `allowGuestPause`, `locked`, `media`,
`mediaKey` (`kind|mediaId|season|episode` da mídia atual, ou `null`),
`sourceCap`, `commonCaps`, `failedCaps`,
`playback: { playing, positionMs, updatedAtMs, intentPlaying,
waitingReady, allReady, readyCount, participantCount, startAtMs,
mediaGeneration, sourceCap }`,
`participants: [{ peerId, displayName, role, ready, buffering,
caps }]`, `serverNowMs`.
`updatedAtMs`/`startAtMs`/`serverNowMs` são sempre o relógio do
servidor. `sourceCap` canônico é `playback.sourceCap`, espelhado no
topo do snapshot. `buffering` é derivado: mídia presente e ainda não
`ready`.

Mensagens do cliente:

| Mensagem | Quem pode | Efeito |
| --- | --- | --- |
| `ping {clientNowMs?}` | todos | responde `pong {serverNowMs, clientNowMs}` |
| `chat {text}` | todos | sanitiza, guarda no buffer (50) e ecoa pra todos |
| `ready {ready, mediaKey, positionMs?}` | todos | marca carregado/bufferizando na mídia atual |
| `capabilities {caps}` | todos | hashes opacos dos addons da pessoa (máx. 64) |
| `sourceFailed {cap, mediaKey}` | todos | registra hash que falhou nesta mídia |
| `play` / `pause {positionMs?, sourceCap?}` | host; convidado só se `allowGuestPause` (sem `sourceCap`) | intenção de tocar/pausar pelo gate |
| `seek {positionMs}` | host | busca; com intenção+todos ready reagenda a largada |
| `sync {playing, positionMs, sourceCap?}` | host | estado periódico do host pelo gate |
| `setMedia {media, playback?, sourceCap?}` | host | troca a mídia (sanitizada), reseta ready/failed |
| `closeMedia` | host | **fecha o filme pra todos**, sem fechar a sala |
| `setAllowGuestPause {value}` | host | libera/trava play-pause de convidado |
| `lock {locked}` | host | tranca/destranca entrada de convidado |
| `kick {peerId}` | host | derruba o convidado (`kicked` + close 4004) |
| `leave` | todos | convidado sai; **host saindo fecha a sala** |

Mensagens do servidor: `joined`, `state` (com `action` e
`actorPeerId`), `chat` (com `seq` próprio), `pong`, `error {code,
message}`, `kicked`, `left`, `closed {reason}` (`host-left`,
`expired`, `empty`).

Regras que o servidor impõe (não confia no cliente):

- **Autoridade do host** em seek/sync/setMedia/closeMedia/lock/kick/
  setAllowGuestPause e na definição de `sourceCap`; convidado só
  play/pause com `allowGuestPause` (play com `sourceCap` é recusado
  inteiro). Recusa: `{ type: "error", code: "not-host" }`, sem mudar
  estado nem revision.
- **Gate de prontidão (filme só toca com todos carregados)**:
  `intentPlaying` é a intenção; `playing` só vira `true` com host
  online, mídia presente e **todos** os participantes `ready`
  (`allReady`; sala só com o host conta). Play/sync com intenção e
  alguém carregando segura a posição (`playing: false`,
  `waitingReady: true`). Quando o gate abre, a largada é agendada
  pra todos juntos: `startAtMs = agora + 900ms`,
  `updatedAtMs = startAtMs`, `positionMs` = posição de largada
  (antes de `startAtMs` a posição projetada é fixa). `pause` zera
  intenção/espera/largada; `seek` com intenção+`allReady` reagenda.
  Sync periódico já tocando **não** reagenda a cada mensagem: em
  contagem mantém a largada, tocando só reancora a posição — salvo
  salto > 1,5 s da posição projetada, que reagenda como seek.
- **Rebuffer e entrada/saída**: `ready: false` com intenção de tocar
  congela a sala na posição projetada (`waitingReady`) até a pessoa
  voltar; o `ready: true` que completa todos agenda a largada uma
  vez (duplicado não reagenda nem sobe revision). Participante novo
  (ou host reconectando) entra `ready: false` e fecha o gate.
  Leave/kick/queda de quem travava recalcula e libera a largada se
  os restantes estão ready; **host offline nunca libera**.
  `ready`/`sourceFailed` com `mediaKey` divergente da mídia atual
  (ou sem mídia) responde `stale-media` e não muda nada;
  `positionMs` do `ready` é só validado, nunca move a posição.
- **`setMedia`/`closeMedia`**: os dois sobem `mediaGeneration`,
  resetam `ready` de todos e `failedCaps`. `setMedia` nasce com
  `playing: false` até o gate abrir (`intentPlaying` vem de
  `playback.playing`). `closeMedia` (host saiu do filme) zera mídia,
  intenção, espera, largada e `sourceCap` pra todos, sem fechar a
  sala.
- **Addons sem expor link pessoal**: `capabilities` só aceita hashes
  hex de 32 caracteres (máx. 64, duplicata removida, maiúscula
  normalizada); URL/nome/link ou lista maior rejeita a mensagem
  inteira (`invalid-capabilities`). O snapshot traz `caps` por
  participante, `commonCaps` (interseção de todos, ordenada — quem
  ainda não mandou `capabilities` entra com `[]` e zera a comum) e
  `failedCaps` da geração atual (máx. 128). Nome, URL ou manifest de
  addon nunca atravessa, é guardado ou logado.
- **Mesma fonte pra todos (`sourceCap`)**: hash hex de 32 da
  origem/addon da fonte do host, opcional em `setMedia`/`sync`/`play`
  do host (topo da mensagem ou `playback.sourceCap`; os dois têm que
  concordar). Qualquer outra coisa é `invalid-source-cap` e derruba a
  mensagem. Fica em `playback.sourceCap` (espelhado no snapshot);
  ausente em `sync`/`play` mantém o atual, `null` limpa, e troca de
  mídia sem `sourceCap` novo (ou `closeMedia`) reseta pra `null`.
  Se a fonte falhar pra alguém, ela continua no snapshot e entra em
  `failedCaps` — o cliente pula ela e escolhe a próxima comum.
- **Revision monotônica do servidor**: começa em 1 e sobe a cada
  mudança de estado (join/leave/play/pause/seek/sync/setMedia/
  closeMedia/ready/capabilities/sourceFailed/lock/kick/host-offline).
  Mensagem sem mudança (ready/capabilities/sourceFailed duplicado)
  não sobe revision. Cliente descarta pacote com revision menor ou
  igual, como já faz no núcleo.
- **Teto de 12 participantes** (com o host fora, a vaga dele fica
  guardada). Sala trancada recusa convidado novo; host sempre volta.
- **Sanitização estrita da mídia**: allowlist fechada
  (`kind` em movie/series/anime/dorama/music, `mediaId`, `season`,
  `episode`, `title`, `posterUrl`). Rejeita a mídia inteira se houver
  URL assinada (token/signature/expires/x-amz-/x-goog-/policy/auth/
  credential/cookie...), credencial na URL, e-mail, segredo em
  qualquer campo (inclusive campo extra) ou `mediaId` com cara de
  UID/UUID/URL/token. `posterUrl` segue a regra dura do
  `castSafeImage` do Android: https (http só em
  googleusercontent/ytimg/ggpht, promovido), sem query assinada.
  Cada aparelho resolve a própria fonte a partir de kind+mediaId,
  igual ao cast do Connect v2 — URL de stream nunca atravessa.
- **Chat e apelido** sanitizados como no núcleo (sem URL/e-mail/
  token; chat até 120 caracteres, apelido até 24).
- **Payload máximo de 8 KiB** por mensagem (e no corpo do POST);
  frame binário é recusado.
- **Rate-limit por conexão** (janela de 10 s): chat 6, controle/sync
  40, ping 30, `ready` 60, `capabilities` 30, `sourceFailed` 30,
  demais 30. Excesso responde `rate-limited` sem derrubar a conexão.

### TTL e limpeza

- Sala vazia (último saiu/caiu): limpa após 60 s de graça (reconexão
  rápida do host ainda encontra a sala).
- Sem atividade por 30 min (`ROOM_TTL_MS`, mesmo do núcleo): expira,
  broadcast `closed {reason: "expired"}`.
- Host cai sem `leave` (queda de rede): o gate congela na posição
  projetada (intenção preservada, mas sem host a largada nunca
  libera), convidados recebem `state` com `action: "host-offline"` e
  o host tem 2 min pra voltar com o token; sem voltar, a sala fecha
  (`host-left`). Host que volta entra `ready: false` e sem caps —
  precisa mandar `ready`/`capabilities` de novo; quando todos estão
  ready, a largada é reagendada e o filme retoma.
- Host manda `leave`: fecha na hora pra todos.
- Limpeza = estado zerado em memória; o código volta a ficar livre.

## Limites conhecidos

- **Sem hibernação de WebSocket, de propósito**: o estado vive em
  memória, então o objeto fica acordado enquanto houver gente
  conectada (`ws.accept()` comum). Isso consome duração de Durable
  Object no plano grátis; sala longa com muita gente é o custo a
  vigiar. Hibernar exigiria persistir estado, o que este desenho
  recusa (sem banco).
- **Sem persistência**: deploy/restart/evicção encerra as salas vivas.
  Cliente deve tratar `closed`/queda criando ou entrando de novo.
- **Kick não é banimento**: o expulso pode voltar com peerId novo se
  souber o código (não há conta/IP guardado). Pra barrar, o host
  tranca a sala (`lock`) depois de expulsar.
- **Código é a única barreira de entrada** (6 caracteres, ~1 bilhão de
  combinações, sem listagem de salas). Quem tem o código entra se a
  sala não estiver trancada/cheia — igual ao desenho do cliente.
- **Rate-limit de criação** é por IP e aproximado (localidade da
  Cloudflare + contador do isolate). Não há limite global de salas.
- `displayName` é texto livre escolhido na tela; nunca derivado de
  conta/e-mail.
- **Hash de cap revela igualdade, não o link**: quem já conhece um
  addon consegue reconhecer o hash dele e saber que a pessoa o tem;
  o endereço/manifest em si nunca atravessa. `commonCaps` vazia pode
  significar só que alguém ainda não mandou `capabilities`.
- **Gate depende do cliente mandar `ready`**: quem nunca manda
  `ready: true` segura o filme pra todos (é o comportamento pedido);
  o host pode expulsar (`kick`) ou pausar. `ready` duplicado é
  ignorado sem broadcast.

## Deploy (passo exato; esta versão ainda NÃO foi publicada)

Pré-requisitos: conta Cloudflare do dono com Workers/Durable Objects
(plano grátis aceita `new_sqlite_classes`), `wrangler` atualizado e
login feito pelo dono (`npx wrangler login`). Sem segredo pra
configurar: este Worker não usa `wrangler secret` nenhum.

```bash
cd ~/workspace/jammify-tv/workers/watch-party
# 1. Conferir o wrangler.toml: se o namespace_id 62001 do
#    CREATE_LIMITER ja existir em outro Worker da conta,
#    trocar por um inteiro livre antes.
# 2. (Opcional) testar local sem publicar:
npx wrangler dev
#    POST http://localhost:8787/api/wp/rooms e conectar no wsPath.
# 3. Publicar (SO com aprovacao expressa):
npx wrangler deploy
# 4. Conferir no ar:
curl https://lil-hub-watch-party.<subdominio-da-conta>.workers.dev/api/wp/health
```

Depois do deploy, o cliente aponta pro domínio publicado (base
`https://lil-hub-watch-party.<subdominio-da-conta>.workers.dev`) e usa
`POST /api/wp/rooms` + `wss://.../api/wp/rooms/:code/ws`. Apontar o
app pra esse endpoint é etapa separada, fora deste backend.
