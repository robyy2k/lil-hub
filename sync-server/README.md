# Lil Hub — servidor de sincronização (self-hosted)

Servidorzinho em **Node.js puro, zero dependências** (não precisa de `npm install`)
para o login e a sincronização do Lil Hub entre celular, projetor e a futura
versão navegador — sem servidor pago: roda no seu PC e os aparelhos falam com
ele pela rede local ou pela sua rede privada (ex.: Tailscale).

## Como rodar

Requer Node.js 18 ou mais novo.

```bash
cd sync-server
node server.js
# ou: npm start
```

Saída esperada:

```
[sync] Lil Hub sync ouvindo em http://0.0.0.0:8798
[sync] dados em .../sync-server/data.json (limite de corpo: 5242880 bytes)
```

Teste rápido (em outro terminal):

```bash
curl http://localhost:8798/health
# {"ok":true,"service":"lil-hub-sync","version":1,"time":"..."}
```

### Configuração (variáveis de ambiente)

| Variável         | Padrão              | O que faz                                             |
| ---------------- | ------------------- | ----------------------------------------------------- |
| `PORT`           | `8798`              | Porta HTTP                                            |
| `HOST`           | `0.0.0.0`           | Endereço de bind (todas as interfaces)                |
| `SYNC_DATA_FILE` | `./data.json`       | Arquivo JSON onde usuários e dados ficam guardados    |
| `SYNC_MAX_BODY`  | `5242880` (5 MiB)   | Tamanho máximo do corpo de uma requisição, em bytes   |
| `SYNC_CORS_ORIGINS` | *(nenhuma)*      | Origens de navegador liberadas, separadas por vírgula. Padrão fechado; `*` libera geral (com aviso no log) |
| `SYNC_MAX_TOKENS` | `10`               | Tokens vivos por usuário; acima disso os mais antigos caem |
| `SYNC_TOKEN_TTL_DAYS` | `180`          | Validade do token em dias, renovada automaticamente no uso |
| `SYNC_PUT_PER_MINUTE` | `60`           | Teto de `PUT /sync` por IP por minuto                 |

Exemplo em outra porta:

```bash
PORT=9000 node server.js
```

### Rodar sempre que o PC liga (Linux, systemd do usuário)

Crie `~/.config/systemd/user/lil-hub-sync.service` ajustando o caminho:

```ini
[Unit]
Description=Lil Hub sync
After=network.target

[Service]
WorkingDirectory=%h/caminho/para/sync-server
ExecStart=/usr/bin/node server.js
Restart=on-failure

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now lil-hub-sync
systemctl --user status lil-hub-sync
```

## Como os aparelhos acessam

- **Mesma rede Wi-Fi:** use o IP do PC na rede local, ex.:
  `http://192.168.1.50:8798` (troque pelo IP real do seu PC).
- **Fora de casa / rede privada:** use o nome ou IP do PC na sua rede
  privada (ex.: o endereço Tailscale dele), ex.: `http://meu-pc:8798`.
- **Não abra a porta 8798 direto para a internet.** O servidor fala HTTP
  puro: sem HTTPS, senha e token trafegam legíveis no caminho. Na rede local
  ou numa rede privada cifrada (Tailscale/WireGuard) isso fica protegido
  pelo túnel. Se um dia quiser acesso público, coloque um proxy reverso com
  HTTPS na frente (Caddy, Nginx, Cloudflare Tunnel etc.).

## API

Todas as respostas são JSON. Erros vêm como `{"error": "mensagem"}` com o
status HTTP correspondente (400, 401, 404, 405, 409, 413, 429, 500).
CORS vem **fechado** por padrão: nenhuma origem de navegador recebe
`Access-Control-Allow-Origin` (o app nativo não precisa de CORS). Para a
futura versão navegador, liste as origens exatas em
`SYNC_CORS_ORIGINS=https://exemplo.com` — evite `*`, que libera qualquer
site a chamar a API.

### `GET /health`

```json
{ "ok": true, "service": "lil-hub-sync", "version": 1, "time": "2026-01-01T12:00:00.000Z" }
```

### `POST /auth/register` — criar conta

Corpo: `{ "email": "...", "password": "..." }` (senha de 8 a 256 caracteres).
Resposta `201`: `{ "token": "..." }`. E-mail já cadastrado → `409`.

```bash
curl -X POST http://localhost:8798/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"voce@exemplo.com","password":"uma-senha-forte"}'
```

### `POST /auth/login` — entrar

Mesmo corpo do cadastro. Resposta `200`: `{ "token": "..." }`.
E-mail inexistente ou senha errada → `401` (a mesma resposta nos dois casos).
Cada login gera um **token novo** e os anteriores continuam válidos — é assim
que celular e projetor ficam logados ao mesmo tempo. Há um teto de tokens
vivos por usuário (padrão 10; os mais antigos são revogados) e cada token
vale 180 dias, com renovação automática quando usado (aparelho em uso não
desloga sozinho; aparelho esquecido expira).

```bash
curl -X POST http://localhost:8798/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"voce@exemplo.com","password":"uma-senha-forte"}'
```

### `GET /sync` — baixar os dados da conta

Requer o cabeçalho `Authorization: Bearer <token>`.
Resposta: `{ "data": <o que foi salvo, ou null>, "updatedAt": <ISO ou null> }`.

```bash
curl http://localhost:8798/sync -H 'Authorization: Bearer SEU_TOKEN'
```

### `PUT /sync` — salvar os dados da conta

Corpo: `{ "data": <qualquer JSON> }` (objeto, lista, texto, número...).
Resposta: `{ "updatedAt": "2026-01-01T12:00:00.000Z" }`.
Substitui os dados anteriores por inteiro: vale a **última escrita**
(last-write-wins). Quem decide se baixa ou sobe é o app, comparando o
`updatedAt` do servidor com o horário da última alteração local.

```bash
curl -X PUT http://localhost:8798/sync \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer SEU_TOKEN' \
  -d '{"data":{"favoritos":[],"historico":[]}}'
```

## Segurança e dados

- **Senha nunca é guardada.** Só o hash **scrypt** com salt aleatório por
  usuário. Não existe "recuperar senha" — esqueceu, só criando outra conta
  (ou apagando o usuário do `data.json` com o servidor parado).
- **Token nunca é guardado.** Só o hash SHA-256 dele. O app deve guardar o
  token (não a senha) no aparelho e mandar a senha só no login/cadastro.
- Tudo fica num único arquivo **`data.json`** ao lado do `server.js`
  (permissão `600`, escrita atômica). Ele contém os hashes e o conteúdo
  sincronizado: **não versione nem compartilhe esse arquivo** (já está no
  `.gitignore`). Para backup, copie o arquivo com o servidor parado.
- Limites: corpo da requisição até 5 MiB (acima disso, `413`), no máximo
  30 tentativas de login/cadastro por IP a cada 15 minutos e 60
  `PUT /sync` por IP por minuto (`429`).
- Ao subir, o servidor avisa alto no log que é **HTTP puro** (e se estiver
  ouvindo em todas as interfaces, `0.0.0.0`): use só rede local, túnel
  cifrado ou proxy HTTPS na frente.
- Os logs mostram só método, rota e status — nunca e-mail, senha, token ou
  conteúdo sincronizado.
- Se o `data.json` estiver corrompido na subida, ele é preservado como
  `data.json.corrompido-<timestamp>` e o servidor recomeça vazio, avisando
  no log, em vez de apagar qualquer coisa em silêncio.

## Limitações conhecidas (de propósito, por enquanto)

- Um único `data` por conta, substituído por inteiro a cada `PUT` — sem
  merge campo a campo nem histórico de versões.
- Sem logout/revogação de token pela API: para invalidar todos os tokens de
  uma conta, pare o servidor e apague a lista `tokens` dela no `data.json`.
- Sem confirmação de e-mail nem recuperação de senha: é um servidor pessoal,
  pensado para as suas próprias contas nos seus aparelhos.
