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

As regras dizem: cada usuário autenticado só lê e escreve os quatro
documentos que o app realmente usa dentro de `users/{o próprio uid}/`
(`state/lilhub`, `chunks/{0..79}`, `state/music_now` e
`security/e2e_keys`, os embrulhos da chave da conta), com validação
de campos, tipos e tamanhos conforme o schema que Android e PC
gravam. Qualquer outro caminho ou campo é recusado, ninguém acessa
os dados de outra pessoa, e não há listagem nem delete em nenhum
documento.

Desde a etapa 3B as regras aceitam o pacote cifrado v3
(`state/lilhub` com `version=3`, envelope nos chunks) e o documento
de embrulhos, com tetos que absorvem o crescimento do base64
(chunks até 80 partes de 400 mil; `music_now` com `now` até 262144
e `queue` até 786432 caracteres) e anti-rebaixamento: meta em v3
não volta pra legível e campo do `music_now` já cifrado não volta
pra texto aberto. Publicar as regras **não liga** a escrita
protegida: ela continua desligada no app (`WRITE_V3_ENABLED=false`
no Android, `WRITE_V3=false` no PC) até uma etapa separada, com
todos os aparelhos atualizados lendo v3. Baixar embrulhos da nuvem
é leitura e funciona com a escrita desligada; antes de publicar as
regras novas, essa conferência é recusada e a tela de Segurança da
nuvem avisa sem alterar nada.

> **Editar `firestore.rules` no repositório não muda nada sozinho.**
> Toda alteração precisa ser colada de novo em **Firestore Database →
> Regras** e publicada com o botão **Publicar**; até lá valem as
> regras antigas que estão no console. Depois de publicar, teste
> entrar e sincronizar num aparelho antes de considerar pronto.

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
4. Copie só o **Client ID** (público) para `"googleOAuthClientId"`
   em `assets/firebase-config.json`. O **Client Secret nunca vai
   para o app** — segredo dentro de APK/PC distribuído é segredo
   exposto. Ele fica só no servidor de login: veja
   [`../auth-broker/README.md`](../auth-broker/README.md) e coloque
   a URL dele em `"googleAuthBrokerUrl"`.

Sem essa credencial, o login por e-mail/senha funciona normalmente; só o
botão **Entrar com Google** fica esperando a configuração.

### Celular: seletor de contas nativo (um toque)

No celular o **Entrar com Google** abre o seletor de contas do próprio
Android ("Escolha uma conta"), sem navegador e sem código, e não depende
do servidor de login. Pra liberar, uma vez só, no mesmo projeto:

1. **APIs e serviços → Credenciais**: copie o **Client ID do tipo Web**
   (o que o Firebase cria ao ativar o provedor Google) para
   `"googleWebClientId"` na config. É público, igual aos outros campos.
2. Registre o app Android do celular: pacote
   `com.lilgoat.jammifytv.phone` com o SHA-1 do certificado que assina o
   APK (Firebase Console → Adicionar app → Android, ou Credenciais →
   Criar ID do cliente OAuth → Android). Sem isso o seletor abre mas o
   Google recusa a entrada. O APK de celular é assinado com a chave
   pública AOSP platform, cujo SHA-1 é
   `27:19:6E:38:6B:87:5E:76:AD:F7:00:E7:EA:84:E4:C6:EE:E3:3D:FA`
   (conferido no APK publicado da v2.37.48). Pacote sem o `.phone`
   ou SHA-1 de outra chave = recusa (erro 28444 no log do app).
3. O `googleWebClientId` precisa ser o cliente do tipo **Web** do
   **mesmo projeto** (`lil-hub`, conta dona do projeto) — não o
   cliente Android nem o de TVs. E a tela de consentimento OAuth,
   enquanto estiver em teste, precisa ter o e-mail da pessoa em
   **Usuários de teste**, senão o Google recusa aquela conta.

TV/projetor não têm seletor de contas: seguem pelo QR/código com o
servidor de login.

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
de tamanho de documento), a música em tempo real em
`users/{uid}/state/music_now` e os embrulhos da chave da conta
(senha/recuperação, nunca a chave aberta) em
`users/{uid}/security/e2e_keys`. A versão PC usa a mesma conta e os
mesmos caminhos. O contrato completo do formato cifrado está em
[`../e2e-v3-contrato.md`](../e2e-v3-contrato.md), incluindo o
checklist antes de ligar a escrita protegida.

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
- **Seletor de contas do celular não entra**: a tela de login mostra o
  motivo em linguagem simples e o log do app (`LilHub`) guarda o tipo
  da falha. `28444`/`Developer console` = pacote
  `com.lilgoat.jammifytv.phone` + SHA-1 acima não registrados no
  projeto, ou `googleWebClientId` que não é o cliente Web do mesmo
  projeto. "Não achei uma conta Google pronta" = nenhuma conta Google
  no aparelho ou, em Samsung, serviço de senhas/chaves preferido
  diferente do Google (Ajustes → Gerenciamento geral → Senhas,
  chaves de acesso e preenchimento automático → serviço preferido:
  Google). Conta recusada com seletor abrindo = e-mail fora dos
  usuários de teste da tela de consentimento.

## 6. Login funcionando na release pública (GitHub Actions)

Para quem baixa a release entrar com Google/e-mail sem configurar
nada, a configuração entra no APK só durante o build oficial,
a partir de um segredo do repositório — nunca commitada:

1. No GitHub: **Settings → Secrets and variables → Actions →
   New repository secret**.
2. Nome: `LILHUB_FIREBASE_CONFIG_JSON`
3. Valor: o conteúdo inteiro do seu `assets/firebase-config.json`
   (campos públicos: `apiKey`, `projectId`, `googleOAuthClientId`, `googleWebClientId`,
   `googleDesktopClientId`, `googleAuthBrokerUrl` e a flag
   `googleDesktopExchange` — **sem** nenhum client_secret; o
   workflow só aceita esses campos por allowlist, exige os
   obrigatórios com formato válido e a URL do broker em `https://`
   quando presente, descarta qualquer outro campo e cancela a
   release se algum artefato contiver padrão de segredo.
   `googleDesktopExchange: true` só depois do auth-broker
   publicado com `POST /desktop/exchange`. No Lil Hub ele
   foi publicado em 21/12/2026 em
   `https://lil-hub-login.robinhoraymond09.workers.dev` e
   as configs locais já usam essa URL com a flag `true`;
   o segredo do GitHub precisa receber o mesmo JSON.)
4. Rode o workflow **Release** (Actions → Release → Run workflow)
   com a tag da versão. Ele injeta o arquivo, confere que os dois
   APKs saíram com login, apaga o arquivo no fim e **falha** se o
   segredo faltar ou estiver incompleto.

Aviso honesto: a configuração pública dentro do APK (apiKey do
Firebase e Client ID) pode ser lida por quem baixa o arquivo — ela
é pública por design e não abre os dados de ninguém: quem protege
são o login de cada pessoa e as regras do Firestore. Já o
**Client Secret é segredo de verdade** e nunca vai no app: ele
vive só no servidor de login (`auth-broker/`). Nunca coloque nesse
arquivo senha da sua conta Google nem chave de serviço.
