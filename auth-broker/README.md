# Servidor de login Google do Lil Hub

O botão **Entrar com Google** usa o fluxo de código para TVs do
Google. Esse fluxo exige o `client_secret` na troca do token — e
segredo dentro de APK ou programa de PC distribuído é segredo
exposto: qualquer pessoa abre o arquivo e lê. Por isso o segredo
fica **só neste servidor** (Cloudflare Worker, plano grátis), e o
app só recebe o código para a pessoa autorizar e, no fim, o
`id_token` para entrar no Firebase.

## Publicar (uma vez)

1. Crie uma conta grátis em <https://dash.cloudflare.com> e instale
   o Wrangler: `npm install -g wrangler`, depois `wrangler login`.
2. **Antes**: no Google Cloud Console, rotacione o segredo exposto
   (APIs e serviços → Credenciais → cliente OAuth de TVs →
   adicionar/redefinir segredo) e apague o antigo. O valor novo
   nunca vai para o app, chat ou repositório.
3. Nesta pasta:
   - `wrangler secret put GOOGLE_CLIENT_ID` (o Client ID, público)
   - `wrangler secret put GOOGLE_CLIENT_SECRET` (o segredo NOVO)
   - `wrangler secret put BROKER_KEY` (invente 32+ caracteres —
     com menos que isso o servidor responde 503 de propósito)
   - `wrangler deploy`
4. Pegue a URL publicada (ex.: `https://lil-hub-login.SEU.workers.dev`)
   e coloque em `"googleAuthBrokerUrl"` no
   `assets/firebase-config.json` e no segredo
   `LILHUB_FIREBASE_CONFIG_JSON` do GitHub Actions — **sem** o campo
   `googleOAuthClientSecret`, que não existe mais no app.

Enquanto o servidor não estiver no ar, o botão Google mostra
"em manutenção" e e-mail/senha + convidado funcionam normalmente.
Quem já estava logado continua logado (a sessão renova pelo
Firebase, sem o segredo do Google).

## Proteção contra abuso (rate limit)

O worker já limita por IP no código (contador em memória: 10
`/device/start` por minuto e 90 `/device/poll` por minuto por IP;
poll estourado responde `slow_down` e o app espera). Isso é só a
primeira barreira: o contador zera quando o isolate recicla e não é
compartilhado entre datacenters. A proteção de verdade é uma destas,
no painel/deploy da Cloudflare:

1. **Regra no painel (sem deploy):** dash.cloudflare.com → sua conta
   → o domínio/zona do worker (ou Workers → lil-hub-login) →
   **Security → WAF → Rate limiting rules → Create rule**:
   - Regra 1: campo **URI Path** igual a `/device/start`, contagem
     por **IP**, **10 requisições em 1 minuto**, ação **Block** por
     10 minutos.
   - Regra 2: **URI Path** igual a `/device/poll`, por **IP**,
     **90 requisições em 1 minuto**, ação **Block** por 1 minuto
     (poll legítimo é ~12/min por aparelho; não baixe disso).
   No plano grátis o número de regras de rate limiting é limitado;
   se só couber uma, priorize a do `/device/start`.
2. **Binding no `wrangler.toml`:** descomente os blocos
   `[[ratelimits]]` já preparados no arquivo e rode
   `wrangler deploy`. O código detecta os bindings sozinho.

Outras proteções já no código: sessão selada com validade dentro do
payload cifrado (vencida/adulterada é recusada sem chamar o Google),
corpo JSON limitado a 4 KiB e `Content-Type: application/json`
obrigatório, e `BROKER_KEY` curta derruba o serviço com 503 em vez
de operar fraca. Ao publicar uma versão nova do worker, um login
Google em andamento pode precisar recomeçar (a sessão antiga não tem
validade embutida) — quem já está logado não é afetado.

## Rotação de segredos

- `GOOGLE_CLIENT_SECRET`: rotacione no Google Cloud Console
  (Credenciais → cliente OAuth de TVs → adicionar segredo novo,
  apagar o antigo) e atualize com `wrangler secret put`.
- `BROKER_KEY`: trocar invalida só logins em andamento; gere outra
  com 32+ caracteres aleatórios e `wrangler secret put BROKER_KEY`.
