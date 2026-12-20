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
   - `wrangler secret put BROKER_KEY` (invente 32+ caracteres)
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
