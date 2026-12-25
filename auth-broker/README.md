# Servidor de login Google do Lil Hub

O botão **Entrar com Google** usa o fluxo de código para TVs do
Google na TV e loopback + PKCE no PC. Os dois exigem o
`client_secret` na troca do token — e segredo dentro de APK ou
programa de PC distribuído é segredo exposto: qualquer pessoa
abre o arquivo e lê. Por isso os segredos ficam **só neste
servidor** (Cloudflare Worker, plano grátis): a TV usa
`/device/start` + `/device/poll` e o PC usa
`POST /desktop/exchange` (recebe `code`, `codeVerifier`,
`redirectUri` loopback e `clientId`, devolve só `idToken`).

## Estado atual

Publicado e testado em 21/12/2026 na Cloudflare Free:
Worker `lil-hub-login`, URL
`https://lil-hub-login.robinhoraymond09.workers.dev`.
`GET /` responde 405 e `POST /desktop/exchange` vazio
responde 400 `bad_request` (sem `not_configured`), o que
confirma variável pública e secrets configurados sem expor
valor nenhum. As configs locais do PC e do Android já
apontam para essa URL com `googleDesktopExchange: true`;
falta atualizar o segredo do GitHub (payload abaixo),
recompilar com aprovação e confirmar login real no PC e
no projetor. Só depois dessa confirmação apague os
segredos antigos/intermediários dos clientes Desktop e TV
no Google Cloud Console, mantendo os novos que estão como
secrets do Worker.

## Publicar de novo / em outra conta

1. Crie uma conta grátis em <https://dash.cloudflare.com> e instale
   o Wrangler: `npm install -g wrangler`, depois `wrangler login`.
2. **Antes**: no Google Cloud Console (projeto `lil-hub`), crie um
   segredo novo no cliente de TVs e um no cliente Desktop
   **Lil Hub PC** (já criado e já nos Allowed client IDs do
   Firebase Authentication), deixando as telas abertas para
   capturar cada valor direto para o prompt do wrangler. Valor
   de segredo nunca vai para app, arquivo, chat ou repositório.
3. Nesta pasta, rode `./deploy.sh`. Se o primeiro
   `wrangler secret put` perguntar se pode criar o Worker
   `lil-hub-login` (ele ainda não existe antes do primeiro
   deploy), responda sim: o wrangler cria um placeholder e o
   `wrangler deploy` no fim substitui. Ele pede, nesta ordem:
   - `GOOGLE_CLIENT_ID` (Client ID de TVs, público)
   - `GOOGLE_CLIENT_SECRET` (segredo novo de TVs)
   - `GOOGLE_DESKTOP_CLIENT_SECRET` (segredo do cliente Desktop;
     o Client ID público dele já está em `[vars]` no
     `wrangler.toml`)
   - `BROKER_KEY` (invente 32+ caracteres — com menos que isso
     o fluxo de TV responde 503 de propósito)
   - `wrangler deploy`
4. Apague os segredos antigos/intermediários no console.
5. Coloque a URL publicada em `"googleAuthBrokerUrl"` com
   `"googleDesktopExchange": true` em `pc/firebase-config.json`,
   `assets/firebase-config.json` e no segredo
   `LILHUB_FIREBASE_CONFIG_JSON` do GitHub Actions — **sem**
   nenhum client_secret nesses lugares. No Lil Hub isso já
   foi feito nas configs locais em 21/12/2026 com a URL
   atual acima; resta o segredo do GitHub. Depois recompile
   com aprovação e teste o login no PC e no projetor.

Payload exato do segredo `LILHUB_FIREBASE_CONFIG_JSON`
(Settings → Secrets and variables → Actions; é o JSON inteiro,
só campos públicos da allowlist do workflow — qualquer outro
campo é descartado no build). Mantenha os valores atuais de
`apiKey`, `projectId` e dos Client IDs; só os dois últimos
campos mudam depois do deploy:

```json
{
  "apiKey": "<valor atual>",
  "projectId": "<valor atual>",
  "googleOAuthClientId": "<valor atual>",
  "googleWebClientId": "<valor atual>",
  "googleDesktopClientId": "<valor atual>",
  "googleAuthBrokerUrl": "https://lil-hub-login.robinhoraymond09.workers.dev",
  "googleDesktopExchange": true
}
```

Regras que o workflow valida: `googleAuthBrokerUrl` precisa
ser `https://` sem usuário/senha, query ou fragmento (porta só
443 ou nenhuma); grave sem barra no fim;
`googleDesktopExchange: true` exige essa URL **e**
`googleDesktopClientId` presentes, senão o build falha. O
mesmo JSON (com a URL real) vai em `pc/firebase-config.json`
e `assets/firebase-config.json` para builds locais — os dois
são gitignored e o workflow os regenera a partir do segredo.
Nunca inclua `client_secret`/`googleOAuthClientSecret` aqui:
segredo do Google só existe como secret do Worker.

Se o servidor sair do ar ou for trocado, volte
`googleAuthBrokerUrl` para vazio e `googleDesktopExchange`
para `false` até publicar o substituto: o botão Google do
PC mostra que ainda está sendo liberado, a TV cai para o QR
pelo celular, e e-mail/senha + convidado funcionam
normalmente.
Quem já estava logado continua logado (a sessão renova pelo
Firebase, sem o segredo do Google).

## Proteção contra abuso (rate limit)

O worker limita por IP em duas camadas com os mesmos limites
(10 `/device/start`, 90 `/device/poll` e 10
`/desktop/exchange` por minuto por IP; poll estourado
responde `slow_down` e o app espera):

1. **Bindings oficiais da Cloudflare** (`START_LIMITER`,
   `POLL_LIMITER`, `DESKTOP_LIMITER`), já configurados no
   `wrangler.toml` na sintaxe atual (`[[ratelimits]]` +
   `namespace_id` único na conta + `[ratelimits.simple]`).
   O código consulta o binding de cada rota quando ele
   existe no ambiente. **Editar o arquivo não muda
   produção**: os bindings só passam a valer num
   `wrangler deploy` aprovado depois, com o wrangler
   atualizado (`npm install -g wrangler@latest`). Se a
   conta já usar os `namespace_id` do arquivo em outro
   Worker, troque os três por inteiros livres antes do
   deploy. O limite oficial é aproximado e contado por
   localidade da Cloudflare.
2. **Contador em memória do isolate**, como reserva se o
   binding faltar ou falhar: zera quando o isolate recicla
   e não é compartilhado entre datacenters, mas continua
   segurando abuso na falta do binding.

Alternativa/complemento sem deploy, regra no painel:
dash.cloudflare.com → sua conta → o domínio/zona do worker
(ou Workers → lil-hub-login) → **Security → WAF → Rate
limiting rules → Create rule**, uma por rota (`URI Path`
igual a `/device/start`, `/device/poll` ou
`/desktop/exchange`, contagem por **IP**, mesmos limites
acima; poll legítimo é ~12/min por aparelho, não baixe
disso). No plano grátis o número de regras é limitado; se
só couber uma, priorize a do `/device/start`.

Outras proteções já no código: sessão selada com validade dentro do
payload cifrado (vencida/adulterada é recusada sem chamar o Google),
corpo JSON limitado a 4 KiB e `Content-Type: application/json`
obrigatório, e `BROKER_KEY` curta derruba o serviço com 503 em vez
de operar fraca. Ao publicar uma versão nova do worker, um login
Google em andamento pode precisar recomeçar (a sessão antiga não tem
validade embutida) — quem já está logado não é afetado.

## Rotação de segredos

- `GOOGLE_CLIENT_SECRET` e `GOOGLE_DESKTOP_CLIENT_SECRET`:
  rotacione no Google Cloud Console (Credenciais → cliente de
  TVs / cliente Desktop Lil Hub PC → adicionar segredo novo,
  apagar o antigo) e atualize com `wrangler secret put`,
  capturando o valor direto para o prompt.
- `BROKER_KEY`: trocar invalida só logins em andamento; gere outra
  com 32+ caracteres aleatórios e `wrangler secret put BROKER_KEY`.


## Trakt (login por código/QR)

Endpoints `POST /trakt/start`, `POST /trakt/poll` e
`POST /trakt/refresh`: device flow do Trakt igual ao dos
apps de TV. A pessoa nunca cria app: o app "Lil Hub" é
criado uma vez pelo dono em trakt.tv/oauth/applications e
as credenciais ficam só aqui:

    wrangler secret put TRAKT_CLIENT_ID
    wrangler secret put TRAKT_CLIENT_SECRET   # só se o app tiver segredo

Sem `TRAKT_CLIENT_ID` (ou sem `BROKER_KEY`), os endpoints
respondem `503 not_configured` e o app avisa que o login
Trakt ainda não foi ativado. O `device_code` vai selado no
campo `session` (nunca pro aparelho), o QR/código aponta
só pra `auth.trakt.tv/activate`, e os tokens voltam só pro
aparelho que pediu. Deploy continua sendo etapa aprovada
separada (`wrangler deploy`).

## Erros do app (POST /debug/report)

O app (Android e PC, só com o envio ligado pela pessoa)
manda eventos sanitizados pra cá. Eles só são guardados se
existir o binding KV `DEBUG_KV`; sem ele a rota responde
`503 not_configured`, a fila fica no aparelho e nada se
perde — foi exatamente o que travou a fila em 25/12/2026.
Ativar (uma vez, no painel ou wrangler):

    wrangler kv namespace create lil-hub-debug
    # colar o id retornado em [[kv_namespaces]] no
    # wrangler.toml (binding = "DEBUG_KV") e fazer deploy

Conferir depois: `GET /` deve trazer `"debug":true`.
Eventos expiram sozinhos em 30 dias.
