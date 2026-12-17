# Firebase no Lil Hub — tutorial

Conta com e-mail/senha ou Google para sincronizar celular, projetor e a
futura versão navegador/PC. Usa Firebase Auth + Cloud Firestore pelas APIs
REST oficiais, sem SDK pesado no app. O pareamento local continua
funcionando sem conta.

> Documento do desenvolvedor — nada disto aparece na interface.
> Nenhuma credencial vem embutida no Lil Hub. Você cria o seu projeto
> gratuito e preenche `assets/firebase-config.json` local antes de
> buildar (arquivo fora do Git; o Secret nunca vai para o GitHub).
> Para quem usa, **Ajustes → Sua conta** é só e-mail, senha e Google,
> igual a outros apps. A senha nunca fica salva no app; só a sessão,
> cifrada pelo AndroidKeyStore do aparelho.

## 1. Criar o projeto gratuito

1. Abra <https://console.firebase.google.com> e entre com sua conta Google.
2. **Adicionar projeto**, dê um nome (ex.: `lilhub`) e conclua. O plano
   gratuito (Spark) basta para uso pessoal.
3. Na página do projeto, clique no ícone **Web** (`</>`) para registrar um
   app Web (apelido ex.: `Lil Hub Web`). Não precisa publicar nada.
4. O console mostra um bloco `firebaseConfig`. Copie:
   - `apiKey` → `"apiKey"` em `assets/firebase-config.json`;
   - `projectId` → `"projectId"` no mesmo arquivo.
   Use `firebase/firebase-config.example.json` como modelo.

A `apiKey` Web identifica o projeto; ela não é a senha da sua conta. Quem
protege os dados são o login e as regras do Firestore abaixo.

## 2. Ativar o login

1. No menu do Firebase: **Authentication → Começar**.
2. Em **Método de login**, ative **E-mail/senha**.
3. Ative também **Google**, escolha o e-mail de suporte e salve.

## 3. Criar o banco e colar as regras

1. Menu **Firestore Database → Criar banco de dados**.
2. Escolha o modo **produção** e uma região perto de você
   (ex.: `southamerica-east1`).
3. Abra a aba **Regras**, apague o conteúdo, cole o arquivo
   [`firestore.rules`](firestore.rules) deste projeto e clique em
   **Publicar**.

As regras dizem: cada usuário autenticado só lê e escreve dentro de
`users/{o próprio uid}/...`. Ninguém acessa os dados de outra pessoa.

## 4. Entrar com Google (código no celular/PC)

O Lil Hub usa o fluxo oficial de código para TVs e dispositivos
limitados, igual ao YouTube no projetor: o app mostra um código, você
autoriza em <https://www.google.com/device> e ele entra sozinho. Para
isso ele precisa de uma credencial OAuth do mesmo projeto:

1. Abra <https://console.cloud.google.com> e selecione o **mesmo projeto**
   do Firebase.
2. **APIs e serviços → Tela de permissão OAuth**: configure como
   **Externo**, preencha nome do app e e-mails, e adicione seu e-mail em
   **Usuários de teste** enquanto o app estiver em teste.
3. **APIs e serviços → Credenciais → Criar credenciais → ID do cliente
   OAuth**, tipo **TVs e dispositivos de entrada limitada**.
4. Copie o **Client ID** e o **Client Secret** para
   `"googleOAuthClientId"` e `"googleOAuthClientSecret"` em
   `assets/firebase-config.json`. Nunca commite esse arquivo.

Sem essa credencial, o login por e-mail/senha funciona normalmente; só o
botão **Entrar com Google** fica esperando a configuração.

## 5. Usar no app

Para quem usa, em cada aparelho (celular e projetor):

1. **Ajustes → Sua conta**: digite o e-mail.
2. **Criar conta** na primeira vez, ou **Entrar** / **Entrar com
   Google** nos outros aparelhos, sempre com a mesma conta.
3. Ao entrar, tudo fica igual nos aparelhos. Depois, **Atualizar
   agora** ou ligue **Atualizar sozinho ao abrir**.
4. **Esqueci minha senha** envia o e-mail para trocar a senha.
5. Sem login o app funciona normalmente; um lembrete ocasional
   (no máximo 1x por semana) explica o que a pessoa ganha ao entrar,
   com opção de nunca mais lembrar.

## O que sincroniza

Curtidas, histórico, Minha lista, favoritos, playlists, continuar
assistindo (maior posição vence), perfis e preferências do app — o mesmo
pacote do pareamento local, sem tokens de serviços (Real-Debrid, Jellyfin,
Plex, links de addon e a própria configuração Firebase não sobem).

Os dados ficam em `users/{uid}/state/lilhub` + `users/{uid}/chunks/{n}`
no seu Firestore (o pacote é dividido em partes para respeitar o limite
de tamanho de documento). A futura versão navegador/PC usa a mesma conta
e o mesmo caminho.

## Problemas comuns

- **“Ative esse método de login…”**: E-mail/senha ou Google não foi
  ativado em Authentication → Método de login.
- **“Firestore recusou: confira as regras”**: as regras não foram
  publicadas, ou o banco ainda não foi criado.
- **“API Key não confere”**: confira se copiou a `apiKey` do app Web do
  projeto certo.
- **Google recusa o código**: confira se a credencial é do tipo TVs e
  dispositivos, se seu e-mail está nos usuários de teste da tela de
  consentimento e se Client ID/Secret são do mesmo projeto do Firebase.
- **Conta criada num aparelho não entra no outro**: confira se os dois
  APKs foram buildados com o mesmo `assets/firebase-config.json`.

## 6. Login funcionando na release pública (GitHub Actions)

Para quem baixa a release entrar com Google/e-mail sem configurar
nada, a configuração entra no APK só durante o build oficial,
a partir de um segredo do repositório — nunca commitada:

1. No GitHub: **Settings → Secrets and variables → Actions →
   New repository secret**.
2. Nome: `LILHUB_FIREBASE_CONFIG_JSON`
3. Valor: o conteúdo inteiro do seu `assets/firebase-config.json`
   (os 4 campos: `apiKey`, `projectId`, `googleOAuthClientId`,
   `googleOAuthClientSecret`).
4. Rode o workflow **Release** (Actions → Release → Run workflow)
   com a tag da versão. Ele injeta o arquivo, confere que os dois
   APKs saíram com login, apaga o arquivo no fim e **falha** se o
   segredo faltar ou estiver incompleto.

Aviso honesto: qualquer configuração dentro de um APK distribuído
pode ser extraída por quem baixa o arquivo. Isso vale para todo
app com login Google desse tipo; quem protege os dados de cada
pessoa são o login dela e as regras do Firestore. Nunca coloque
nesse arquivo senha da sua conta Google nem chave de serviço.
