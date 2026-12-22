# Lil Hub — contrato E2E v3 (Android + PC)

Etapa 3A (21/12/2026): **leitura v3 + chave da conta, escrita v3
desligada** nos dois lados (`E2eCore.WRITE_V3_ENABLED=false` no
Android, `WRITE_V3=false` no PC). Ninguém sobe pacote cifrado,
`music_now` cifrado nem embrulho de chave nesta etapa. A escrita
continua v2 legível; se a nuvem já estiver em v3, o cliente lê
(com a chave) e **não grava legível por cima**.

Etapa 3B (21/12/2026): **regras novas + embrulhos sincronizáveis
+ caminho de escrita v3 pronto, escrita de teste ainda
desligada** nos dois lados (mesmas flags `false` por padrão).
Baixar embrulho é leitura e vale com a flag desligada; subir
embrulho, pacote v3 e `music_now` v3 é escrita e só anda com a
flag ligada, em etapa separada, depois das regras publicadas e
de todos os aparelhos lendo v3. Com a flag desligada a recusa
acontece antes de qualquer pedido de escrita.

Implementações: Android `src/com/lilgoat/jammifytv/E2eCore.java`
(núcleo puro) + `E2eHub.java` (Keystore, UI, QR/LAN); PC
`pc/e2e.js`. Os formatos abaixo são idênticos byte a byte no
AAD — provado por interop nos dois sentidos (envelope, embrulho
e aprovação) em harness fora do repo.

## Chave da conta (DEK)

- 256 bits aleatórios gerados no aparelho. Nunca sobe aberta,
  nunca vai em log, sync ou backup.
- `keyId` = primeiros 16 hex do SHA-256 da DEK. Só identifica
  qual chave um envelope/embrulho espera.
- Android: DEK em repouso cifrada com chave AES-256 do
  AndroidKeyStore (alias `lilhub_e2e_store`, AAD
  `lilhub-dek-local-v1|<uid>|<keyId>`), em preferências `e2e_*`
  da identidade (cofre por conta; fora de sync/backup).
- PC: DEK no processo principal + `safeStorage` de verdade;
  sem cofre, só memória (nunca texto puro no disco).
- Convidado não cria chave (só local). Perfil infantil só mexe
  na chave depois do PIN.

## Pacote sync v3

Mesmos documentos de hoje, sem caminho novo:

- Meta `users/{uid}/state/lilhub`: `version=3`, `generation`,
  `chunks`, `updatedAt` como hoje.
- Chunks `users/{uid}/chunks/{0..49}` concatenados = texto JSON
  do envelope, dividido em partes de 400 mil caracteres:

```json
{"format":"lilhub-e2e","version":3,"kind":"sync",
 "keyId":"<16 hex>","iv":"<base64, 12 bytes>",
 "data":"<base64 de ciphertext||tag GCM 16 bytes>"}
```

- Texto puro: o JSON do pacote de sempre (`{chave:{t,v}}`),
  UTF-8. AES-256-GCM, IV aleatório a cada envio.
- AAD UTF-8 exato: `lilhub-e2e|3|sync|<uid>|<generation>|<keyId>`

## music_now v3

Documento `users/{uid}/state/music_now`, campos string `now` e
`queue` como hoje. Cada campo presente vira o envelope acima
com `kind:"music_now"`; o texto puro é o JSON daquele campo
(Connect v2). Campo ausente continua ausente.

- AAD exato: `lilhub-e2e|3|music_now|<uid>|<now|queue>|<keyId>`
- Leitura mista (um campo legível, outro v3) é aceita; campo v3
  ilegível trava a escrita do documento inteiro enquanto a
  escrita v3 estiver desligada.

## Leitura e falhas (v1/v2/v3)

- v1: `dataJson` direto ou chunks legíveis. v2: chunks legíveis.
  v3: envelope acima. Envelope dentro de meta rebaixado para v2
  continua tratado como v3 (nunca cai para o caminho legível).
- Sem DEK, DEK errada, tag quebrada, troca de conta/generation/
  campo ou versão futura: falha limpa em português, sem aplicar
  nada, sem gravar nada por cima e sem o "reparo de generation"
  que sobe merge legível. Os dados locais ficam.
- Nuvem v3 lida com sucesso nesta etapa: mescla/aplica local e
  **não envia de volta** (enviar rebaixaria para legível). Sair
  da conta com nuvem v3 falha sem apagar o aparelho, porque o
  envio de saída não pode ser confirmado.

## Embrulho da DEK (senha / recuperação)

```json
{"format":"lilhub-e2e-wrap","version":1,
 "kind":"password"|"recovery","kdf":"PBKDF2-HMAC-SHA256",
 "iterations":600000,"salt":"<base64, 16 bytes>",
 "iv":"<base64, 12 bytes>","keyId":"<16 hex>",
 "data":"<base64 de AES-256-GCM da DEK crua>"}
```

- Chave do embrulho: PBKDF2-HMAC-SHA256(segredo em UTF-8, sal,
  iterations, 32 bytes), derivação manual igual nos dois lados
  (a mesma do backup cifrado).
- AAD exato:
  `lilhub-e2e-wrap|1|<kind>|<uid>|<iterations>|<salt base64>|<iv base64>|<keyId>`
- Senha: só contas e-mail/senha; o Android confere a senha no
  login antes de embrulhar. Conta Google usa recuperação e
  aprovação. Redefinir a senha do Firebase não apaga nada local
  nem abre a nuvem v3 antiga.
- Recuperação: 128 bits aleatórios em Crockford base32 (sem
  I/L/O/U), 26 caracteres agrupados de 4 com `-`, mostrado uma
  vez. Segredo do PBKDF2 = código normalizado (maiúsculas, só
  alfanumérico, `O→0`, `I/L→1`).
- Na 3A os embrulhos ficavam só no aparelho que os criou. Na 3B
  eles sincronizam pelo documento de embrulhos abaixo: baixar e
  importar vale já; subir espera a flag de escrita ligar. Até
  lá, código de recuperação só abre onde o embrulho existe
  (aparelho que criou ou que baixou depois da subida); a tela
  avisa e recomenda aprovar outro aparelho pelo QR.

## Aprovação entre aparelhos

X25519 efêmero dos dois lados + HKDF-SHA256 + AES-256-GCM sobre
a DEK crua. Uso único, validade de 5 minutos, mesma conta,
código curto conferido nas duas telas, cancelar/trocar de conta
mata o pedido. Android: pedido no QR `lilhub://e2e` (com
`ip`/`port`/`name` de transporte local) e resposta via
`POST /e2e-approve` na rede local. PC: copiar/colar dos mesmos
payloads.

- Pedido: `base64url(JSON {format:"lilhub-e2e-approve-req",
  version:1, uid, requestId (32 hex), pub (SPKI DER base64),
  nonce (16 bytes base64), expiresAt, shortCode})`
- Resposta: `base64url(JSON {format:"lilhub-e2e-approve-res",
  version:1, uid, requestId, pub, iv, data, expiresAt})`
- `shortCode`: 8 caracteres Crockford de
  `SHA-256(uid|requestId|pub)`, agrupado `XXXX-XXXX`.
- HKDF: salt=`nonce`, info UTF-8
  `lilhub-e2e-approve|1|<uid>|<requestId>`, saída 32 bytes.
- AAD do GCM: `info + "|" + shortCode`.
- Quem pede consome o pedido antes de abrir a resposta (replay
  não entra duas vezes). No Android, lixo sem o `requestId`
  certo não consome, só conta tentativa (5 matam a sessão),
  porque a rota é exposta na rede local durante o QR.
- X25519 no Android é implementação pura (RFC 7748) porque o
  Android antigo do projetor não tem XDH no provedor; escalar
  efêmero de uso único.

## Recomeçar

Apaga só a chave e os embrulhos **deste aparelho**; dados locais
ficam e a nuvem não é tocada. Se a nuvem já estiver em v3 e
nenhum outro aparelho tiver a chave, ela não abre mais — dito
antes, na tela, nos dois lados.

## Documento de embrulhos (etapa 3B)

Caminho único por conta: `users/{uid}/security/e2e_keys`.
Schema fechado, idêntico no Android e no PC:

```json
{"format":"lilhub-e2e-keys","version":1,"keyId":"<16 hex>",
 "passwordWrap":"<JSON do embrulho, opcional>",
 "recoveryWrap":"<JSON do embrulho, opcional>",
 "updatedAt":<ms>}
```

- Pelo menos um embrulho; nenhum campo extra; cada embrulho é
  validado antes de importar ou subir (formato, tipo, kdf,
  iterações, salt de 16 bytes, IV de 12, `data` de DEK+tag,
  base64 canônico, `keyId` igual ao do documento). A DEK aberta
  nunca sobe: não há campo onde ela caiba.
- Iterações aceitas na nuvem: 100000..2000000 (o cliente gera
  600000). Piso contra embrulho fraco, teto contra derivação de
  minutos no aparelho que baixar. Salt/IV/data têm tamanhos
  fixos também nas regras.
- Baixar/mesclar: método que só existe de um lado entra; método
  diferente dos dois lados fica o do documento mais novo
  (`updatedAt`); `keyId` diferente é conflito e **nada é
  sobrescrito**, nem local nem nuvem, sem a pessoa abrir a
  chave (senha/código provam pela tag GCM) ou recomeçar local.
  Criar chave confere a nuvem antes: conta que já tem
  embrulhos não ganha uma segunda chave por acidente.
- Regras ainda não publicadas: o GET devolve recusa limpa
  (401/403), a tela mostra "regras preparadas no app, nuvem
  recusou" e nada muda no aparelho.
- Antes de gravar pacote/`music_now` v3 com a flag ligada, os
  embrulhos precisam estar sincronizados; sem isso a escrita
  aborta antes de qualquer PATCH.

## Regras e tetos (etapa 3B)

`firebase/firestore.rules` (publicar no console é manual; o
arquivo sozinho não muda nada):

- Dono estrito em tudo: `request.auth.uid == userId`, só
  `get`/`create`/`update` dos quatro documentos conhecidos
  (`state/lilhub`, `chunks/{0..79}`, `state/music_now`,
  `security/e2e_keys`). Sem listagem, sem delete, resto negado.
- Meta aceita `version` 1, 2 e 3 (v1/v2 legível compatível,
  inclusive `dataJson` legado retido pelo `updateMask`).
  Anti-rebaixamento: meta em v3 não volta pra 1/2.
- Chunks: partes de 400 mil caracteres, até 80 partes. O pacote
  legível de até 50 partes (20M de caracteres) vira ~67 depois
  do base64 do envelope (ciphertext + tag de 16 + IV de 12);
  80 absorve com teto rígido de 32M por conta. Escrita legível
  continua em até 50 nos clientes (aparelho velho não lê
  legível maior que isso). Atenção: o PC ainda limita leitura/
  escrita a 50 chunks; alinhar o teto dele antes de ligar a
  escrita para contas grandes, ou o PC falha limpo (sem
  rebaixar) em pacote v3 com mais de 50 partes.
- `music_now`: `now` até 262144 e `queue` até 786432
  caracteres (legível era 131072/524288; o envelope pede ~4/3).
  Quem escreve limita `now+queue` somados a 950000 pra caber no
  documento de 1 MiB e aborta sem gravar se estourar.
  Anti-rebaixamento por campo: campo já em envelope só aceita
  envelope novo; escrita v3 sela `now` e `queue` juntos pra não
  deixar fila legível órfã; campo v3 ilegível trava a escrita
  do documento inteiro.
- Escrita do pacote: envelope preparado e conferido localmente
  (roundtrip) antes de tocar a nuvem, meta relido antes dos
  chunks (outro aparelho gravou no meio = aborta e remescla na
  próxima rodada), chunks primeiro e meta por último; falha no
  meio restaura chunks/meta antigos (rollback melhor-esforço,
  sem delete) em vez de deixar a nuvem quebrada. Local mesclado
  nunca é apagado por falha de envio.

## Checklist pré-deploy (antes de ligar a escrita)

1. Publicar `firebase/firestore.rules` no console (Firestore
   Database > Regras > Publicar) e conferir no app, em
   Segurança da nuvem, que a conferência de embrulhos sai de
   "regras recusadas" para resposta no formato novo.
2. Atualizar celular, TV/projetor (normal e Segura) e PC para
   versão que lê v3; aparelho velho não lê a nuvem cifrada e as
   regras recusam o rebaixamento dele, mas ele fica sem sync.
3. Alinhar o teto de chunks do PC (hoje 50) com o das regras/
   Android (80) ou confirmar que a conta cabe em 50 partes
   cifradas (~15M de caracteres legíveis).
4. Com a flag ainda desligada, baixar embrulhos num segundo
   aparelho e abrir com senha/código; aprovar um aparelho pelo
   QR e conferir o código curto nas duas telas.
5. Só então ligar `WRITE_V3_ENABLED`/`WRITE_V3` numa build de
   teste, subir embrulhos, gravar pacote e `music_now` v3,
   conferir leitura cruzada Android<->PC e que aparelho com a
   flag desligada lê mas não grava por cima.
6. Exclusão de conta de verdade + página de privacidade curta
   continuam etapa separada; recomeçar do zero é só local e
   não apaga a nuvem.
