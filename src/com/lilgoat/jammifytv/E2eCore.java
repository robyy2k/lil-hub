package com.lilgoat.jammifytv;

import java.math.BigInteger;
import java.nio.charset.Charset;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Criptografia de ponta a ponta do sync (etapas 3A/3B,
 * 21/12/2026), puro Java, sem Android: o harness compila esta
 * classe na JVM comum. O formato e o CONTRATO COMPARTILHADO
 * com o PC (pc/e2e.js, documentado em e2e-v3-contrato.md):
 * envelope, embrulho, codigo de recuperacao e aprovacao sao
 * identicos dos dois lados, byte a byte no AAD.
 *
 * ETAPA 3B = caminho de escrita v3 pronto e embrulhos
 * sincronizaveis no documento security/e2e_keys (baixar e
 * leitura; subir embrulho tambem e escrita), mas
 * WRITE_V3_ENABLED continua false por padrao: pacote,
 * music_now e embrulho NAO sobem nesta etapa e a escrita
 * continua v2 legivel onde a nuvem esta legivel. Onde a
 * nuvem ja esta em v3, nada legivel passa por cima (decisao
 * em decidePackageWrite/decideMusicWrite + regras com
 * anti-rebaixamento). Ligar a trava e etapa separada, depois
 * de publicar as regras novas e atualizar todos os
 * aparelhos. seal*ForCloud recusa enquanto a trava estiver
 * desligada; as variantes com writeEnabled explicito existem
 * pro harness provar o caminho sem ligar a producao.
 *
 * Chave da conta (DEK): 256 bits aleatorios gerados no
 * aparelho. Nunca sobe aberta, nunca vai em log, nunca entra
 * em sync/backup. No aparelho fica cifrada pelo
 * AndroidKeyStore (E2eHub); fora dele, so embrulhada:
 *  - senha da conta: PBKDF2-HMAC-SHA256 (senha em UTF-8, sal
 *    aleatorio de 16 bytes, 600 mil iteracoes, igual ao
 *    backup cifrado) deriva a chave que embrulha a DEK;
 *  - codigo de recuperacao de 128 bits, legivel (Crockford
 *    base32 agrupado), mostrado uma vez; o embrulho usa o
 *    mesmo PBKDF2 com o codigo normalizado como segredo;
 *  - aprovacao por aparelho ja com a chave: X25519 efemero
 *    dos dois lados + HKDF-SHA256 + AES-256-GCM sobre a DEK,
 *    pedido/resposta em payload base64url (no Android o
 *    pedido vai no QR e a resposta volta pela rede local;
 *    no PC e copiar/colar), codigo curto de 8 caracteres
 *    conferido nas duas telas, uso unico, 5 minutos.
 *
 * Formato v3 do pacote (state/lilhub version=3; os chunks
 * concatenados sao o texto JSON do envelope, dividido em
 * partes de 400 mil como hoje):
 *   {format:"lilhub-e2e", version:3, kind:"sync",
 *    keyId, iv, data}
 * iv/data em base64 padrao; data = AES-256-GCM (tag de 16
 * bytes no fim) do JSON UTF-8 do pacote {chave:{t,v}}; IV
 * aleatorio de 12 bytes a cada envio. AAD UTF-8 exato:
 *   lilhub-e2e|3|sync|<uid>|<generation>|<keyId>
 * music_now v3: now/queue continuam string; cada campo vira
 * o envelope com kind:"music_now" e o texto puro e o JSON
 * daquele campo. AAD exato:
 *   lilhub-e2e|3|music_now|<uid>|<now|queue>|<keyId>
 * keyId: primeiros 16 hex do SHA-256 da DEK (identificador
 * pra reconhecer chave errada; nao abre nada).
 *
 * Embrulho da DEK (senha/recuperacao):
 *   {format:"lilhub-e2e-wrap", version:1,
 *    kind:"password"|"recovery", kdf:"PBKDF2-HMAC-SHA256",
 *    iterations:600000, salt, iv, keyId, data}
 * AAD exato:
 *   lilhub-e2e-wrap|1|<kind>|<uid>|<iterations>|<salt
 *   base64>|<iv base64>|<keyId>
 *
 * Leitura: v1 (dataJson direto ou chunks legiveis) e v2
 * (chunks legiveis) abrem como sempre; v3 abre so com a DEK
 * local certa. Sem DEK, com DEK errada, tag quebrada ou
 * versao futura: falha limpa em portugues, sem aplicar nada,
 * sem gravar nada por cima e sem o "reparo" que sobe o merge
 * local (isso apagaria a nuvem protegida com texto legivel).
 *
 * Perder a chave = perder a nuvem protegida. Redefinir a
 * senha do Firebase nao apaga nada local nem abre a nuvem
 * antiga: quem abre e a DEK (aparelho aprovado, senha com
 * embrulho ou codigo de recuperacao). Recomecar a chave apaga
 * so a chave/embrulhos deste aparelho; os dados locais ficam.
 */
final class E2eCore {
    private E2eCore() {}

    /** Trava da escrita v3 (pacote + music_now): DESLIGADA
     *  por padrao na 3B. Ligar exige regras novas publicadas
     *  no console e todos os aparelhos lendo v3. Embrulho de
     *  chave sincroniza separado (security/e2e_keys); a DEK
     *  aberta nunca sobe, com ou sem trava. */
    static final boolean WRITE_V3_ENABLED = false;

    static final String FORMAT = "lilhub-e2e";
    static final String WRAP_FORMAT = "lilhub-e2e-wrap";
    static final int VERSION = 3;
    static final String KDF = "PBKDF2-HMAC-SHA256";
    static final int ITERATIONS = 600000;
    static final int MIN_ITERATIONS = 10000;
    static final int MAX_ITERATIONS = 5000000;
    static final int DEK_BYTES = 32;
    static final int IV_BYTES = 12;
    static final int SALT_BYTES = 16;
    static final int TAG_BITS = 128;
    static final int RECOVERY_BYTES = 16; // 128 bits
    static final int CHUNK_CHARS = 400000;
    // Teto de leitura/escrita v3: base64 cresce ~33% sobre o
    // pacote legivel de ate 50 chunks (20M de caracteres), o
    // que pede ~67 chunks; 80 absorve IV/tag/envelope e
    // margem de UTF-8 sem virar abuso (80 x 400 mil = 32M de
    // caracteres por conta, so do dono, nas regras tambem).
    static final int MAX_CHUNKS = 80;
    // Escrita legivel v2 continua no teto antigo: aparelho
    // velho nao le pacote legivel com mais de 50 chunks e o
    // reparo dele passaria por cima.
    static final int MAX_PLAIN_CHUNKS = 50;
    static final int MAX_PACKAGE_ENVELOPE_CHARS =
        MAX_CHUNKS * CHUNK_CHARS;
    // music_now: tetos legiveis antigos eram now 131072 e
    // queue 524288 caracteres. O envelope (base64 de
    // ciphertext+tag de 16 bytes + IV de 12 + campos) pede
    // ~4/3 disso; os tetos abaixo absorvem com margem e as
    // regras do Firestore usam os mesmos numeros. O escritor
    // ainda limita now+queue somados pra caber no documento
    // de 1 MiB do Firestore: estourou, aborta sem gravar.
    static final int MAX_MUSIC_NOW_CHARS = 262144;
    static final int MAX_MUSIC_QUEUE_CHARS = 786432;
    static final int MAX_MUSIC_DOC_CHARS = 950000;
    // Embrulho que sobe pra nuvem: faixa mais estreita que a
    // leitura local (10 mil..5 milhoes). Piso contra embrulho
    // fraco plantado, teto contra PBKDF2 de minutos no outro
    // aparelho. O cliente gera 600 mil dos dois lados.
    static final int CLOUD_MIN_ITERATIONS = 100000;
    static final int CLOUD_MAX_ITERATIONS = 2000000;
    static final int KEYS_DOC_VERSION = 1;
    static final int MAX_WRAP_JSON_CHARS = 512;
    static final long APPROVAL_TTL_MS = 5 * 60 * 1000L;

    static final String SCOPE_NOW = "now";
    static final String SCOPE_QUEUE = "queue";
    static final String METHOD_PASSWORD = "password";
    static final String METHOD_RECOVERY = "recovery";

    // Resultado de abertura/leitura.
    static final int ST_OK = 0;
    static final int ST_PLAIN = 1;        // v1/v2 legivel
    static final int ST_NO_DEK = 2;       // v3 sem chave local
    static final int ST_BAD = 3;          // tag/formato/chave errada
    static final int ST_UNSUPPORTED = 4;  // versao futura
    static final int ST_WRITE_BLOCKED = 5;

    private static final Charset UTF8 = Charset.forName("UTF-8");

    static final class OpenResult {
        final int status;
        final String plain; // so em ST_OK
        OpenResult(int status, String plain) {
            this.status = status; this.plain = plain;
        }
        boolean ok() { return status == ST_OK; }
    }

    /** Mensagem limpa em portugues para cada falha. Nunca
     *  carrega segredo, uid, chave nem detalhe de tag. */
    static String messagePt(int status) {
        switch (status) {
            case ST_NO_DEK:
                return "Suas coisas na nuvem estão protegidas, "
                    + "mas este aparelho ainda não tem a chave. "
                    + "Nada foi apagado nem enviado. Aprove este "
                    + "aparelho em outro que já tem a chave, ou "
                    + "use seu código de recuperação em Ajustes "
                    + "> Backup e downloads > Segurança da nuvem.";
            case ST_BAD:
                return "Não consegui abrir suas coisas "
                    + "protegidas da nuvem. Nada foi apagado nem "
                    + "enviado. Confira se este aparelho tem a "
                    + "chave certa da conta em Ajustes > Backup "
                    + "e downloads > Segurança da nuvem.";
            case ST_UNSUPPORTED:
                return "Suas coisas na nuvem estão num formato "
                    + "mais novo que esta versão entende. "
                    + "Atualize o Lil Hub neste aparelho. Nada "
                    + "foi apagado nem enviado.";
            case ST_WRITE_BLOCKED:
                return "Suas coisas protegidas foram lidas "
                    + "neste aparelho. Nesta versão, o envio "
                    + "protegido ainda está desligado para "
                    + "teste, então nada foi enviado de volta "
                    + "nem apagado.";
            default:
                return "";
        }
    }

    // ---------- versao do meta / trava de escrita ----------

    /** Classifica a versao do meta (state/lilhub.version).
     *  0/1/2 = legivel (0 e meta legado sem versao util),
     *  3 = envelope, acima = formato futuro. */
    static int classifyMetaVersion(long version) {
        if (version <= 2) return ST_PLAIN;
        if (version == VERSION) return ST_OK;
        return ST_UNSUPPORTED;
    }

    /** Pode gravar esta versao na nuvem agora? v3 so com a
     *  trava ligada (desligada por padrao na 3B). */
    static boolean cloudWriteAllowed(int version) {
        if (version == VERSION) return WRITE_V3_ENABLED;
        return version >= 1 && version <= 2;
    }

    // Decisao de escrita (pura, harness): nunca rebaixar.
    static final int WR_PLAIN = 0;   // v2 legivel
    static final int WR_V3 = 1;      // envelope v3
    static final int WR_BLOCKED = 2; // nao grava nada

    /** Pacote: nuvem v3/envelope so aceita v3 com trava
     *  ligada e DEK local; sem isso bloqueia (nunca legivel
     *  por cima). Versao futura bloqueia. Nuvem legivel ou
     *  ausente sobe v3 quando a trava ligar e houver DEK;
     *  com a trava ligada, sem DEK mas com embrulhos na
     *  nuvem (a conta ja tem chave em outro aparelho),
     *  bloqueia em vez de partir a conta em duas. Com a
     *  trava desligada (padrao), nuvem legivel segue v2
     *  como hoje. */
    static int decidePackageWrite(long remoteVersion,
            boolean remoteEnvelope, boolean hasDek,
            boolean writeEnabled, boolean cloudKeysExist) {
        if (remoteVersion > VERSION) return WR_BLOCKED;
        if (remoteVersion == VERSION || remoteEnvelope)
            return writeEnabled && hasDek ? WR_V3 : WR_BLOCKED;
        if (writeEnabled && hasDek) return WR_V3;
        if (writeEnabled && cloudKeysExist) return WR_BLOCKED;
        return WR_PLAIN;
    }

    /** music_now: campo envelope (now ou queue) ou campo v3
     *  ilegivel trava a escrita legivel do documento
     *  inteiro. Com trava ligada e DEK, escreve os dois
     *  campos em envelope; sem DEK e nuvem legivel, segue
     *  legivel (as regras recusam rebaixar campo envelope
     *  se outro aparelho cifrar no meio do caminho). */
    static int decideMusicWrite(boolean remoteEnvelope,
            boolean remoteUnreadable, boolean hasDek,
            boolean writeEnabled) {
        if (remoteUnreadable) return WR_BLOCKED;
        if (remoteEnvelope)
            return writeEnabled && hasDek ? WR_V3 : WR_BLOCKED;
        return writeEnabled && hasDek ? WR_V3 : WR_PLAIN;
    }

    static boolean isKeyId(String kid) {
        if (kid == null || kid.length() != 16) return false;
        for (int i = 0; i < kid.length(); i++) {
            char c = kid.charAt(i);
            if (!((c >= '0' && c <= '9')
                    || (c >= 'a' && c <= 'f'))) return false;
        }
        return true;
    }

    /** Comprimento do envelope pra um texto puro de N bytes
     *  UTF-8: base64(ciphertext+tag) + IV/campos. */
    static int envelopeChars(String kind, int plainBytes) {
        int dataB64 = 4 * ((plainBytes + TAG_BITS / 8 + 2) / 3);
        // {"format":"lilhub-e2e","version":3,"kind":"<kind>",
        // "keyId":"<16>","iv":"<16>","data":"<dataB64>"}
        return 106 + kind.length() + dataB64;
    }

    static int chunksNeeded(int textChars) {
        if (textChars <= 0) return 0;
        return (textChars + CHUNK_CHARS - 1) / CHUNK_CHARS;
    }

    static boolean packageEnvelopeFits(String envelope) {
        return envelope != null && !envelope.isEmpty()
            && envelope.length() <= MAX_PACKAGE_ENVELOPE_CHARS
            && chunksNeeded(envelope.length()) <= MAX_CHUNKS;
    }

    static int musicLimit(String scope) {
        return SCOPE_QUEUE.equals(scope)
            ? MAX_MUSIC_QUEUE_CHARS : MAX_MUSIC_NOW_CHARS;
    }

    static boolean musicEnvelopeFits(String scope,
            String envelope) {
        return envelope != null && !envelope.isEmpty()
            && envelope.length() <= musicLimit(scope);
    }

    // ---------- DEK ----------

    static byte[] newDek() {
        byte[] dek = new byte[DEK_BYTES];
        new SecureRandom().nextBytes(dek);
        return dek;
    }

    static boolean dekUsable(byte[] dek) {
        return dek != null && dek.length == DEK_BYTES;
    }

    /** Primeiros 16 hex do SHA-256 da DEK (contrato PC). */
    static String keyId(byte[] dek) {
        if (!dekUsable(dek)) return "";
        try {
            byte[] h = MessageDigest.getInstance("SHA-256")
                .digest(dek);
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 8; i++)
                sb.append(String.format("%02x", h[i] & 0xFF));
            return sb.toString();
        } catch (Exception e) { return ""; }
    }

    // ---------- envelope v3: selar (trava desligada) ----------

    /** Selo do pacote para a nuvem. Recusa com a trava
     *  desligada (padrao): quem chama aborta sem gravar. */
    static String sealPackageForCloud(String plainJson, String uid,
            String generation, byte[] dek) {
        return sealPackageForCloud(plainJson, uid, generation,
            dek, WRITE_V3_ENABLED);
    }

    static String sealPackageForCloud(String plainJson, String uid,
            String generation, byte[] dek, boolean writeEnabled) {
        if (!writeEnabled) return null;
        String envelope = sealPackage(plainJson, uid, generation,
            dek);
        return packageEnvelopeFits(envelope) ? envelope : null;
    }

    /** Selo de um campo do music_now para a nuvem. Idem, com
     *  o teto do campo conferido antes de qualquer PATCH. */
    static String sealMusicForCloud(String plainJson, String scope,
            String uid, byte[] dek) {
        return sealMusicForCloud(plainJson, scope, uid, dek,
            WRITE_V3_ENABLED);
    }

    static String sealMusicForCloud(String plainJson, String scope,
            String uid, byte[] dek, boolean writeEnabled) {
        if (!writeEnabled) return null;
        String envelope = sealMusic(plainJson, scope, uid, dek);
        return musicEnvelopeFits(scope, envelope)
            ? envelope : null;
    }

    // Selos com IV aleatorio de 12 bytes a cada envio.
    static String sealPackage(String plainJson, String uid,
            String generation, byte[] dek) {
        byte[] iv = new byte[IV_BYTES];
        new SecureRandom().nextBytes(iv);
        return sealPackageWithIv(plainJson, uid, generation, dek,
            iv);
    }

    static String sealMusic(String plainJson, String scope,
            String uid, byte[] dek) {
        byte[] iv = new byte[IV_BYTES];
        new SecureRandom().nextBytes(iv);
        return sealMusicWithIv(plainJson, scope, uid, dek, iv);
    }

    static String sealPackageWithIv(String plainJson, String uid,
            String generation, byte[] dek, byte[] iv) {
        return seal(plainJson, "sync",
            generation == null ? "" : generation, uid, dek, iv);
    }

    static String sealMusicWithIv(String plainJson, String scope,
            String uid, byte[] dek, byte[] iv) {
        if (!SCOPE_NOW.equals(scope)
                && !SCOPE_QUEUE.equals(scope)) return null;
        return seal(plainJson, "music_now", scope, uid, dek, iv);
    }

    private static String seal(String plainJson, String kind,
            String scope, String uid, byte[] dek, byte[] iv) {
        if (plainJson == null || uid == null || uid.isEmpty()
                || uid.length() > 200 || uid.indexOf('|') >= 0
                || scope == null || scope.isEmpty()
                || scope.length() > 128
                || scope.indexOf('|') >= 0
                || !dekUsable(dek) || iv == null
                || iv.length != IV_BYTES) return null;
        byte[] plainBytes = null;
        try {
            String kid = keyId(dek);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,
                new SecretKeySpec(dek, "AES"),
                new GCMParameterSpec(TAG_BITS, iv));
            cipher.updateAAD(aad(kind, uid, scope, kid));
            plainBytes = plainJson.getBytes(UTF8);
            byte[] data = cipher.doFinal(plainBytes);
            return "{\"format\":\"" + FORMAT + "\""
                + ",\"version\":" + VERSION
                + ",\"kind\":\"" + kind + "\""
                + ",\"keyId\":\"" + kid + "\""
                + ",\"iv\":\"" + b64(iv) + "\""
                + ",\"data\":\"" + b64(data) + "\"}";
        } catch (Exception e) {
            return null;
        } finally {
            BackupCryptoCore.wipe(plainBytes);
        }
    }

    private static byte[] aad(String kind, String uid,
            String scope, String kid) {
        return (FORMAT + "|" + VERSION + "|" + kind + "|" + uid
            + "|" + scope + "|" + kid).getBytes(UTF8);
    }

    // ---------- envelope v3: abrir ----------

    /** O texto e um envelope v3 (mesmo que quebrado)? Meta
     *  rebaixado pra v2 com envelope dentro continua v3:
     *  nunca cai pro caminho legivel. */
    static boolean isEnvelope(String text) {
        if (text == null) return false;
        String t = text.trim();
        return t.startsWith("{")
            && t.contains("\"" + FORMAT + "\"");
    }

    /** Formato estrito do envelope, sem abrir: campos exatos,
     *  versao/tipo certos, keyId hex, IV de 12 bytes e data
     *  base64 canonico com tag, dentro do teto do destino.
     *  Nao prova integridade (isso e a tag GCM na abertura);
     *  serve pra recusar lixo antes de guardar/aplicar. */
    static boolean validateEnvelope(String text, String kind,
            int maxChars) {
        if (text == null || text.isEmpty()
                || text.length() > maxChars) return false;
        Map<String, Object> f = parseFlat(text);
        if (f == null || f.size() != 6
                || !FORMAT.equals(f.get("format"))
                || !kind.equals(f.get("kind"))) return false;
        Long version = asLong(f.get("version"));
        byte[] iv = asBase64(f.get("iv"));
        byte[] data = asBase64(f.get("data"));
        return version != null && version.longValue() == VERSION
            && isKeyId(asString(f.get("keyId")))
            && iv != null && iv.length == IV_BYTES
            && data != null && data.length > TAG_BITS / 8;
    }

    static String envelopeKeyId(String text) {
        Map<String, Object> f = parseFlat(text);
        String kid = f == null ? null : asString(f.get("keyId"));
        return isKeyId(kid) ? kid : "";
    }

    static OpenResult openPackage(String envelope, String uid,
            String generation, byte[] dek) {
        return open(envelope, "sync",
            generation == null ? "" : generation, uid, dek);
    }

    static OpenResult openMusic(String envelope, String scope,
            String uid, byte[] dek) {
        if (!SCOPE_NOW.equals(scope)
                && !SCOPE_QUEUE.equals(scope))
            return new OpenResult(ST_BAD, null);
        return open(envelope, "music_now", scope, uid, dek);
    }

    private static OpenResult open(String envelope, String kind,
            String scope, String uid, byte[] dek) {
        if (envelope == null
                || envelope.length()
                    > MAX_PACKAGE_ENVELOPE_CHARS)
            return new OpenResult(ST_BAD, null);
        Map<String, Object> f = parseFlat(envelope);
        if (f == null || f.size() != 6
                || !FORMAT.equals(f.get("format")))
            return new OpenResult(ST_BAD, null);
        Long version = asLong(f.get("version"));
        if (version == null) return new OpenResult(ST_BAD, null);
        if (version.longValue() > VERSION)
            return new OpenResult(ST_UNSUPPORTED, null);
        if (version.longValue() != VERSION
                || !kind.equals(f.get("kind"))
                || uid == null || uid.isEmpty())
            return new OpenResult(ST_BAD, null);
        // Sem DEK local a falha e propria (a tela orienta a
        // aprovar/recuperar), nao "arquivo quebrado".
        if (!dekUsable(dek))
            return new OpenResult(ST_NO_DEK, null);
        String kid = asString(f.get("keyId"));
        byte[] iv = asBase64(f.get("iv"));
        byte[] data = asBase64(f.get("data"));
        if (!isKeyId(kid) || !kid.equals(keyId(dek))
                || iv == null || iv.length != IV_BYTES
                || data == null || data.length <= TAG_BITS / 8)
            return new OpenResult(ST_BAD, null);
        byte[] plainBytes = null;
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,
                new SecretKeySpec(dek, "AES"),
                new GCMParameterSpec(TAG_BITS, iv));
            cipher.updateAAD(aad(kind, uid, scope, kid));
            plainBytes = cipher.doFinal(data);
            return new OpenResult(ST_OK,
                new String(plainBytes, UTF8));
        } catch (Exception e) {
            // Tag nao bateu: DEK errada, adulteracao ou troca
            // de conta/geracao/campo. Mesmo retorno.
            return new OpenResult(ST_BAD, null);
        } finally {
            BackupCryptoCore.wipe(plainBytes);
        }
    }

    /** Divide o envelope em chunks de 400 mil. Quem escreve
     *  confere packageEnvelopeFits antes: acima de
     *  MAX_CHUNKS o envio aborta sem tocar a nuvem. */
    static List<String> splitChunks(String text) {
        List<String> out = new ArrayList<String>();
        if (text == null || text.isEmpty()) return out;
        for (int i = 0; i < text.length(); i += CHUNK_CHARS)
            out.add(text.substring(i,
                Math.min(text.length(), i + CHUNK_CHARS)));
        return out;
    }

    // ---------- embrulho da DEK: senha / recuperacao ----------

    static String wrapWithPassword(byte[] dek, char[] password,
            String uid) {
        return wrap(dek, password, uid, METHOD_PASSWORD);
    }

    static String wrapWithRecovery(byte[] dek, String recoveryCode,
            String uid) {
        String canon = canonicalRecovery(recoveryCode);
        if (canon == null) return null;
        char[] pw = canon.toCharArray();
        try {
            return wrap(dek, pw, uid, METHOD_RECOVERY);
        } finally {
            BackupCryptoCore.wipe(pw);
        }
    }

    private static String wrap(byte[] dek, char[] password,
            String uid, String kind) {
        if (!dekUsable(dek) || password == null
                || password.length == 0 || uid == null
                || uid.isEmpty()) return null;
        SecureRandom random = new SecureRandom();
        byte[] salt = new byte[SALT_BYTES];
        byte[] iv = new byte[IV_BYTES];
        random.nextBytes(salt);
        random.nextBytes(iv);
        return wrapWith(dek, password, uid, kind, salt, iv,
            ITERATIONS);
    }

    // Sal/IV/iteracoes explicitos: harness e vetor conhecido.
    static String wrapWith(byte[] dek, char[] password, String uid,
            String kind, byte[] salt, byte[] iv, int iterations) {
        byte[] key = null;
        try {
            String kid = keyId(dek);
            String saltB64 = b64(salt);
            String ivB64 = b64(iv);
            key = BackupCryptoCore.deriveKey(password, salt,
                iterations);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,
                new SecretKeySpec(key, "AES"),
                new GCMParameterSpec(TAG_BITS, iv));
            cipher.updateAAD(wrapAad(kind, uid, iterations,
                saltB64, ivB64, kid));
            byte[] data = cipher.doFinal(dek);
            return "{\"format\":\"" + WRAP_FORMAT + "\""
                + ",\"version\":1"
                + ",\"kind\":\"" + kind + "\""
                + ",\"kdf\":\"" + KDF + "\""
                + ",\"iterations\":" + iterations
                + ",\"salt\":\"" + saltB64 + "\""
                + ",\"iv\":\"" + ivB64 + "\""
                + ",\"keyId\":\"" + kid + "\""
                + ",\"data\":\"" + b64(data) + "\"}";
        } catch (Exception e) {
            return null;
        } finally {
            BackupCryptoCore.wipe(key);
        }
    }

    /** Desembrulha. Retorna a DEK (quem chama limpa com
     *  wipe) ou null generico. */
    static byte[] unwrapWithPassword(String wrap, char[] password,
            String uid) {
        return unwrap(wrap, password, uid, METHOD_PASSWORD);
    }

    static byte[] unwrapWithRecovery(String wrap,
            String recoveryCode, String uid) {
        String canon = canonicalRecovery(recoveryCode);
        if (canon == null) return null;
        char[] pw = canon.toCharArray();
        try {
            return unwrap(wrap, pw, uid, METHOD_RECOVERY);
        } finally {
            BackupCryptoCore.wipe(pw);
        }
    }

    private static byte[] unwrap(String wrap, char[] password,
            String uid, String kind) {
        if (password == null || password.length == 0
                || uid == null || uid.isEmpty()) return null;
        Map<String, Object> f = parseFlat(wrap);
        if (f == null || f.size() != 9
                || !WRAP_FORMAT.equals(f.get("format"))
                || !kind.equals(f.get("kind"))
                || !KDF.equals(f.get("kdf"))) return null;
        Long version = asLong(f.get("version"));
        Long iterations = asLong(f.get("iterations"));
        String kid = asString(f.get("keyId"));
        byte[] salt = asBase64(f.get("salt"));
        byte[] iv = asBase64(f.get("iv"));
        byte[] data = asBase64(f.get("data"));
        if (version == null || version.longValue() != 1
                || iterations == null
                || iterations.longValue() < MIN_ITERATIONS
                || iterations.longValue() > MAX_ITERATIONS
                || !isKeyId(kid)
                || salt == null || salt.length != SALT_BYTES
                || iv == null || iv.length != IV_BYTES
                || data == null
                || data.length != DEK_BYTES + TAG_BITS / 8)
            return null;
        byte[] key = null;
        byte[] dek = null;
        try {
            key = BackupCryptoCore.deriveKey(password, salt,
                iterations.intValue());
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,
                new SecretKeySpec(key, "AES"),
                new GCMParameterSpec(TAG_BITS, iv));
            cipher.updateAAD(wrapAad(kind, uid,
                iterations.intValue(), b64(salt), b64(iv), kid));
            dek = cipher.doFinal(data);
            if (!dekUsable(dek) || !kid.equals(keyId(dek))) {
                BackupCryptoCore.wipe(dek);
                return null;
            }
            byte[] out = dek;
            dek = null;
            return out;
        } catch (Exception e) {
            BackupCryptoCore.wipe(dek);
            return null;
        } finally {
            BackupCryptoCore.wipe(key);
        }
    }

    /** O embrulho existe, e deste tipo e esta no formato
     *  estrito? (sem abrir: integridade e a tag na abertura) */
    static boolean wrapPresent(String wrap, String kind) {
        return validateWrap(wrap, kind, false) != null;
    }

    static String wrapKeyId(String wrap) {
        WrapInfo info = validateWrap(wrap, null, false);
        return info == null ? "" : info.keyId;
    }

    /** Embrulho validado em campos, pra montar/ler o
     *  documento security/e2e_keys sem nunca carregar a DEK
     *  aberta: so salt/iv/data do envelope de embrulho. */
    static final class WrapInfo {
        final String kind, keyId, salt, iv, data;
        final int iterations;
        WrapInfo(String kind, String keyId, int iterations,
                String salt, String iv, String data) {
            this.kind = kind; this.keyId = keyId;
            this.iterations = iterations; this.salt = salt;
            this.iv = iv; this.data = data;
        }
        /** JSON canonico do embrulho (ordem do contrato). */
        String toJson() {
            return "{\"format\":\"" + WRAP_FORMAT + "\""
                + ",\"version\":1"
                + ",\"kind\":\"" + kind + "\""
                + ",\"kdf\":\"" + KDF + "\""
                + ",\"iterations\":" + iterations
                + ",\"salt\":\"" + salt + "\""
                + ",\"iv\":\"" + iv + "\""
                + ",\"keyId\":\"" + keyId + "\""
                + ",\"data\":\"" + data + "\"}";
        }
    }

    /** Valida o embrulho inteiro: campos exatos, tipos,
     *  versao/kdf/tipo, iteracoes na faixa (cloud=true usa a
     *  faixa estreita do documento na nuvem), salt de 16
     *  bytes, IV de 12, data de DEK+tag, tudo base64
     *  canonico e keyId hex. kind null aceita os dois tipos.
     *  Campo a mais (ex.: DEK aberta disfarcada) recusa. */
    static WrapInfo validateWrap(String wrap, String kind,
            boolean cloud) {
        if (wrap == null || wrap.isEmpty()
                || wrap.length() > MAX_WRAP_JSON_CHARS)
            return null;
        Map<String, Object> f = parseFlat(wrap);
        if (f == null || f.size() != 9
                || !WRAP_FORMAT.equals(f.get("format"))
                || !KDF.equals(f.get("kdf"))) return null;
        String k = asString(f.get("kind"));
        if (!METHOD_PASSWORD.equals(k)
                && !METHOD_RECOVERY.equals(k)) return null;
        if (kind != null && !kind.equals(k)) return null;
        Long version = asLong(f.get("version"));
        Long iterations = asLong(f.get("iterations"));
        String kid = asString(f.get("keyId"));
        String salt = asString(f.get("salt"));
        String iv = asString(f.get("iv"));
        String data = asString(f.get("data"));
        int minIt = cloud ? CLOUD_MIN_ITERATIONS
            : MIN_ITERATIONS;
        int maxIt = cloud ? CLOUD_MAX_ITERATIONS
            : MAX_ITERATIONS;
        if (version == null || version.longValue() != 1
                || iterations == null
                || iterations.longValue() < minIt
                || iterations.longValue() > maxIt
                || !isKeyId(kid)
                || !canonicalB64(salt, SALT_BYTES)
                || !canonicalB64(iv, IV_BYTES)
                || !canonicalB64(data,
                    DEK_BYTES + TAG_BITS / 8))
            return null;
        return new WrapInfo(k, kid, iterations.intValue(),
            salt, iv, data);
    }

    static boolean canonicalB64(String text, int bytes) {
        byte[] raw = asBase64(text);
        return raw != null && raw.length == bytes
            && b64(raw).equals(text);
    }

    /** Documento users/{uid}/security/e2e_keys, schema
     *  fechado identico ao PC (pc/e2e.js):
     *  {format:"lilhub-e2e-keys", version:1, keyId,
     *   passwordWrap:"<JSON do embrulho>" (opcional),
     *   recoveryWrap:"<JSON do embrulho>" (opcional),
     *   updatedAt:<ms>}
     *  So embrulhos da mesma chave, nunca a DEK aberta: nao
     *  ha campo onde ela caiba e cada embrulho e validado
     *  (formato/tipo/kdf/iteracoes/sal/IV/tamanho/keyId igual
     *  ao do documento) antes de importar ou subir. */
    static final String KEYS_FORMAT = "lilhub-e2e-keys";

    static final class KeysDoc {
        final String keyId;
        final long updatedAt;
        final String passwordWrap; // JSON ou null
        final String recoveryWrap; // JSON ou null
        KeysDoc(String keyId, long updatedAt,
                String passwordWrap, String recoveryWrap) {
            this.keyId = keyId; this.updatedAt = updatedAt;
            this.passwordWrap = passwordWrap;
            this.recoveryWrap = recoveryWrap;
        }
        String wrap(String kind) {
            return METHOD_PASSWORD.equals(kind)
                ? passwordWrap : recoveryWrap;
        }
        /** JSON canonico do documento (ordem do PC). */
        String toJson() {
            StringBuilder sb = new StringBuilder();
            sb.append("{\"format\":\"").append(KEYS_FORMAT)
                .append("\",\"version\":")
                .append(KEYS_DOC_VERSION)
                .append(",\"keyId\":\"").append(keyId)
                .append("\",\"updatedAt\":").append(updatedAt);
            if (passwordWrap != null)
                sb.append(",\"passwordWrap\":\"")
                    .append(jsonEsc(passwordWrap)).append("\"");
            if (recoveryWrap != null)
                sb.append(",\"recoveryWrap\":\"")
                    .append(jsonEsc(recoveryWrap)).append("\"");
            return sb.append('}').toString();
        }
        /** Hash do documento canonico: marcador local de
         *  "sincronizado" (igual ao syncedHash do PC). */
        String hash() {
            try {
                byte[] h = MessageDigest
                    .getInstance("SHA-256")
                    .digest(toJson().getBytes(UTF8));
                return hex(h);
            } catch (Exception e) { return ""; }
        }
        boolean sameContent(KeysDoc other) {
            return other != null && keyId.equals(other.keyId)
                && eq(passwordWrap, other.passwordWrap)
                && eq(recoveryWrap, other.recoveryWrap);
        }
        private static boolean eq(String a, String b) {
            return a == null ? b == null : a.equals(b);
        }
    }

    static KeysDoc validateKeysDoc(String keyId, long updatedAt,
            String passwordWrap, String recoveryWrap) {
        if (!isKeyId(keyId) || updatedAt <= 0
                || updatedAt >= 4102444800000L
                || (passwordWrap == null
                    && recoveryWrap == null))
            return null;
        String[] wraps = {passwordWrap, recoveryWrap};
        String[] kinds = {METHOD_PASSWORD, METHOD_RECOVERY};
        String[] canon = new String[2];
        for (int i = 0; i < wraps.length; i++) {
            if (wraps[i] == null) continue;
            WrapInfo w = validateWrap(wraps[i], kinds[i], true);
            if (w == null || !keyId.equals(w.keyId))
                return null;
            // Guarda a forma canonica: o que importa/sobe e
            // exatamente um embrulho do contrato.
            canon[i] = w.toJson();
        }
        return new KeysDoc(keyId, updatedAt, canon[0], canon[1]);
    }

    /** Mescla local x nuvem do documento de embrulhos:
     *  keyId diferente e conflito (null, nada sobrescrito);
     *  metodo que so existe de um lado entra; metodo
     *  diferente dos dois lados fica o do documento mais
     *  novo (senha/codigo trocado em outro aparelho).
     *  updatedAt do resultado e o maior dos dois. */
    static KeysDoc mergeKeysDocs(KeysDoc local, KeysDoc cloud) {
        if (local == null) return cloud;
        if (cloud == null) return local;
        if (!local.keyId.equals(cloud.keyId)) return null;
        boolean localNewer = local.updatedAt > cloud.updatedAt;
        String pw = pickWrap(local.passwordWrap,
            cloud.passwordWrap, localNewer);
        String rec = pickWrap(local.recoveryWrap,
            cloud.recoveryWrap, localNewer);
        return new KeysDoc(local.keyId,
            Math.max(local.updatedAt, cloud.updatedAt), pw, rec);
    }

    private static String pickWrap(String local, String cloud,
            boolean localNewer) {
        if (local == null) return cloud;
        if (cloud == null || local.equals(cloud)) return local;
        return localNewer ? local : cloud;
    }

    // Decisao do sync de embrulhos (pura, harness).
    static final int KEYS_NONE = 0;      // nada dos dois lados
    static final int KEYS_SYNCED = 1;    // iguais
    static final int KEYS_DOWNLOAD = 2;  // importar da nuvem
    static final int KEYS_UPLOAD = 3;    // subir (trava ligada)
    static final int KEYS_PENDING = 4;   // subiria, trava off
    static final int KEYS_CONFLICT = 5;  // outra chave: para

    /** Baixar e leitura e vale com a trava desligada; subir
     *  embrulho e escrita e so com WRITE_V3_ENABLED ligado
     *  (desligado por padrao vira KEYS_PENDING, sem pedido
     *  de escrita nenhum). */
    static int decideKeysSync(KeysDoc local, KeysDoc cloud,
            boolean writeEnabled) {
        if (local == null && cloud == null) return KEYS_NONE;
        if (local != null && cloud != null
                && !local.keyId.equals(cloud.keyId))
            return KEYS_CONFLICT;
        KeysDoc merged = mergeKeysDocs(local, cloud);
        boolean needDownload = merged != null
            && (local == null || !merged.sameContent(local));
        boolean needUpload = merged != null
            && (cloud == null || !merged.sameContent(cloud));
        if (needDownload && needUpload)
            return writeEnabled ? KEYS_UPLOAD : KEYS_DOWNLOAD;
        if (needDownload) return KEYS_DOWNLOAD;
        if (needUpload)
            return writeEnabled ? KEYS_UPLOAD : KEYS_PENDING;
        return KEYS_SYNCED;
    }

    private static byte[] wrapAad(String kind, String uid,
            int iterations, String saltB64, String ivB64,
            String kid) {
        return (WRAP_FORMAT + "|1|" + kind + "|" + uid + "|"
            + iterations + "|" + saltB64 + "|" + ivB64 + "|"
            + kid).getBytes(UTF8);
    }

    // ---------- codigo de recuperacao de 128 bits ----------

    // Crockford base32: sem I, L, O, U (confusao na leitura).
    private static final String CROCKFORD =
        "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

    static final class RecoveryCode {
        final String display;   // agrupado, pra mostrar uma vez
        final String canonical; // 26 chars, entra no PBKDF2
        RecoveryCode(String display, String canonical) {
            this.display = display; this.canonical = canonical;
        }
    }

    static RecoveryCode newRecoveryCode() {
        byte[] raw = new byte[RECOVERY_BYTES];
        new SecureRandom().nextBytes(raw);
        try {
            return recoveryFromBytes(raw);
        } finally {
            BackupCryptoCore.wipe(raw);
        }
    }

    // Bytes explicitos: harness. Mesma codificacao do PC.
    static RecoveryCode recoveryFromBytes(byte[] raw) {
        if (raw == null || raw.length != RECOVERY_BYTES)
            return null;
        StringBuilder canon = new StringBuilder();
        int buffer = 0, bits = 0;
        for (byte b : raw) {
            buffer = (buffer << 8) | (b & 0xFF);
            bits += 8;
            while (bits >= 5) {
                bits -= 5;
                canon.append(CROCKFORD.charAt(
                    (buffer >>> bits) & 0x1F));
            }
            buffer &= (1 << bits) - 1;
        }
        if (bits > 0)
            canon.append(CROCKFORD.charAt(
                (buffer << (5 - bits)) & 0x1F));
        String c = canon.toString(); // 26 chars
        StringBuilder display = new StringBuilder();
        for (int i = 0; i < c.length(); i++) {
            if (i > 0 && i % 4 == 0) display.append('-');
            display.append(c.charAt(i));
        }
        return new RecoveryCode(display.toString(), c);
    }

    /** Normaliza igual ao PC: maiusculas, so alfanumerico,
     *  O->0, I/L->1, 26 caracteres Crockford. */
    static String canonicalRecovery(String typed) {
        if (typed == null) return null;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < typed.length(); i++) {
            char c = Character.toUpperCase(typed.charAt(i));
            if (!((c >= '0' && c <= '9')
                    || (c >= 'A' && c <= 'Z'))) continue;
            if (c == 'O') c = '0';
            else if (c == 'I' || c == 'L') c = '1';
            if (CROCKFORD.indexOf(c) < 0) return null;
            sb.append(c);
        }
        return sb.length() == 26 ? sb.toString() : null;
    }

    // ---------- aprovacao entre aparelhos (X25519) ----------
    // Contrato PC: pedido/resposta base64url(JSON). No Android
    // o pedido vai no QR (lilhub://e2e) e a resposta volta
    // pela rede local; o payload e o mesmo do copiar/colar
    // do PC. Uso unico, 5 minutos, mesma conta, codigo curto
    // de 8 caracteres conferido nas duas telas.

    static final class Approval {
        final String uid;
        final String requestId; // 32 hex
        final byte[] nonce;     // 16 bytes
        final long expiresAt;
        final String shortCode; // XXXX-XXXX
        private final byte[] privateScalar;
        private final String pubB64; // SPKI DER base64
        private boolean consumed;
        private boolean cancelled;

        private Approval(String uid, String requestId,
                byte[] nonce, long expiresAt, String shortCode,
                byte[] privateScalar, String pubB64) {
            this.uid = uid; this.requestId = requestId;
            this.nonce = nonce; this.expiresAt = expiresAt;
            this.shortCode = shortCode;
            this.privateScalar = privateScalar;
            this.pubB64 = pubB64;
        }

        String shortCode() { return shortCode; }
        boolean expired(long now) { return now > expiresAt; }
        boolean done() { return consumed || cancelled; }

        /** Payload do pedido (base64url JSON), igual ao PC. */
        String payload() {
            String json = "{\"format\":"
                + "\"lilhub-e2e-approve-req\",\"version\":1"
                + ",\"uid\":\"" + jsonEsc(uid) + "\""
                + ",\"requestId\":\"" + requestId + "\""
                + ",\"pub\":\"" + pubB64 + "\""
                + ",\"nonce\":\"" + b64(nonce) + "\""
                + ",\"expiresAt\":" + expiresAt
                + ",\"shortCode\":\"" + shortCode + "\"}";
            return b64Url(json.getBytes(UTF8));
        }

        boolean canConsume(long now, String uidNow,
                String requestIdSent) {
            return !done() && !expired(now)
                && uid != null && uid.equals(uidNow)
                && requestId.equals(requestIdSent);
        }

        /** Marca consumida ANTES de abrir a resposta: replay
         *  nunca entra duas vezes. */
        boolean consume(long now, String uidNow,
                String requestIdSent) {
            if (!canConsume(now, uidNow, requestIdSent))
                return false;
            consumed = true;
            return true;
        }

        void cancel() {
            cancelled = true;
            BackupCryptoCore.wipe(privateScalar);
            BackupCryptoCore.wipe(nonce);
        }
    }

    static Approval newApproval(String uid, long now) {
        if (uid == null || uid.isEmpty()) return null;
        SecureRandom random = new SecureRandom();
        byte[] scalar = new byte[32];
        byte[] rid = new byte[16];
        byte[] nonce = new byte[16];
        random.nextBytes(scalar);
        random.nextBytes(rid);
        random.nextBytes(nonce);
        String requestId = hex(rid);
        String pub = spkiB64(x25519(scalar, basePoint()));
        return new Approval(uid, requestId, nonce,
            now + APPROVAL_TTL_MS,
            shortCodeOf(uid, requestId, pub), scalar, pub);
    }

    // Partes explicitas: harness.
    static Approval approvalWith(String uid, String requestId,
            byte[] scalar, byte[] nonce, long expiresAt) {
        if (uid == null || uid.isEmpty() || requestId == null
                || scalar == null || scalar.length != 32
                || nonce == null || nonce.length != 16)
            return null;
        byte[] sc = Arrays.copyOf(scalar, 32);
        String pub = spkiB64(x25519(sc, basePoint()));
        return new Approval(uid, requestId,
            Arrays.copyOf(nonce, 16), expiresAt,
            shortCodeOf(uid, requestId, pub), sc, pub);
    }

    /** Codigo curto do contrato: 8 caracteres Crockford de
     *  SHA-256(uid|requestId|pub), agrupado XXXX-XXXX. */
    static String shortCodeOf(String uid, String requestId,
            String pubB64) {
        try {
            byte[] h = MessageDigest.getInstance("SHA-256")
                .digest((uid + "|" + requestId + "|" + pubB64)
                    .getBytes(UTF8));
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 8; i++) {
                if (i == 4) sb.append('-');
                sb.append(CROCKFORD.charAt(h[i] & 31));
            }
            return sb.toString();
        } catch (Exception e) { return "---- ----"; }
    }

    static String normalizeShortCode(String typed) {
        if (typed == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < typed.length(); i++) {
            char c = Character.toUpperCase(typed.charAt(i));
            if ((c >= '0' && c <= '9')
                    || (c >= 'A' && c <= 'Z')) sb.append(c);
        }
        return sb.toString();
    }

    /** Quem pode criar/aprovar/receber chave: conta logada,
     *  nao convidado, e perfil infantil so com o PIN
     *  confirmado (kidsExitGuard). */
    static boolean keyActionAllowed(boolean loggedIn,
            boolean guest, boolean kidsActive,
            boolean kidsPinConfirmed) {
        if (!loggedIn || guest) return false;
        return !kidsActive || kidsPinConfirmed;
    }

    /** Pedido lido pelo aparelho que aprova (pra tela). */
    static final class ApprovalRequest {
        final String uid, requestId, pubB64, shortCode;
        final byte[] nonce;
        final long expiresAt;
        ApprovalRequest(String uid, String requestId,
                String pubB64, byte[] nonce, long expiresAt,
                String shortCode) {
            this.uid = uid; this.requestId = requestId;
            this.pubB64 = pubB64; this.nonce = nonce;
            this.expiresAt = expiresAt;
            this.shortCode = shortCode;
        }
    }

    static ApprovalRequest parseApprovalRequest(String payload) {
        Map<String, Object> f = parsePayload(payload,
            "lilhub-e2e-approve-req");
        if (f == null || f.size() != 8) return null;
        String uid = asString(f.get("uid"));
        String requestId = asString(f.get("requestId"));
        String pub = asString(f.get("pub"));
        String shortCode = asString(f.get("shortCode"));
        byte[] nonce = asBase64(f.get("nonce"));
        Long exp = asLong(f.get("expiresAt"));
        if (uid == null || uid.isEmpty() || uid.length() > 200
                || requestId == null
                || !requestId.matches("[0-9a-f]{32}")
                || pub == null || pub.length() > 512
                || spkiRaw(pub) == null
                || nonce == null || nonce.length != 16
                || exp == null || shortCode == null)
            return null;
        return new ApprovalRequest(uid, requestId, pub, nonce,
            exp.longValue(), shortCode);
    }

    /** Aparelho que ja tem a chave aprova o pedido e devolve
     *  o payload de resposta (base64url JSON), igual ao PC.
     *  null = pedido invalido/vencido/outra conta/codigo
     *  curto nao confere. */
    static String approveRequest(byte[] dek, String uid,
            String requestPayload, String shortCodeTyped,
            long now) {
        if (!dekUsable(dek) || uid == null || uid.isEmpty())
            return null;
        ApprovalRequest req = parseApprovalRequest(
            requestPayload);
        if (req == null || !req.uid.equals(uid)
                || req.expiresAt <= now
                || req.expiresAt > now + APPROVAL_TTL_MS + 60000
                || !normalizeShortCode(shortCodeTyped)
                    .equals(normalizeShortCode(req.shortCode))
                || !normalizeShortCode(shortCodeOf(req.uid,
                        req.requestId, req.pubB64))
                    .equals(normalizeShortCode(req.shortCode)))
            return null;
        byte[] scalar = new byte[32];
        new SecureRandom().nextBytes(scalar);
        byte[] key = null;
        try {
            String pub = spkiB64(x25519(scalar, basePoint()));
            byte[] shared = x25519(scalar, spkiRaw(req.pubB64));
            if (shared == null || isAllZero(shared)) return null;
            key = hkdfSha256(shared, req.nonce,
                approvalInfo(uid, req.requestId).getBytes(UTF8));
            BackupCryptoCore.wipe(shared);
            byte[] iv = new byte[IV_BYTES];
            new SecureRandom().nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,
                new SecretKeySpec(key, "AES"),
                new GCMParameterSpec(TAG_BITS, iv));
            cipher.updateAAD((approvalInfo(uid, req.requestId)
                + "|" + req.shortCode).getBytes(UTF8));
            byte[] data = cipher.doFinal(dek);
            String json = "{\"format\":"
                + "\"lilhub-e2e-approve-res\",\"version\":1"
                + ",\"uid\":\"" + jsonEsc(uid) + "\""
                + ",\"requestId\":\"" + req.requestId + "\""
                + ",\"pub\":\"" + pub + "\""
                + ",\"iv\":\"" + b64(iv) + "\""
                + ",\"data\":\"" + b64(data) + "\""
                + ",\"expiresAt\":" + req.expiresAt + "}";
            return b64Url(json.getBytes(UTF8));
        } catch (Exception e) {
            return null;
        } finally {
            BackupCryptoCore.wipe(scalar);
            BackupCryptoCore.wipe(key);
        }
    }

    /** Aparelho que pediu abre a resposta. Quem chama consome
     *  a sessao (uso unico) antes. Retorna a DEK ou null. */
    static byte[] unwrapApprovalResponse(Approval approval,
            String responsePayload, long now) {
        if (approval == null || approval.expired(now))
            return null;
        Map<String, Object> f = parsePayload(responsePayload,
            "lilhub-e2e-approve-res");
        if (f == null || f.size() != 8) return null;
        String uid = asString(f.get("uid"));
        String requestId = asString(f.get("requestId"));
        String pub = asString(f.get("pub"));
        byte[] iv = asBase64(f.get("iv"));
        byte[] data = asBase64(f.get("data"));
        Long exp = asLong(f.get("expiresAt"));
        if (!approval.uid.equals(uid)
                || !approval.requestId.equals(requestId)
                || exp == null || exp.longValue() <= now
                || exp.longValue() > approval.expiresAt + 60000
                || pub == null || spkiRaw(pub) == null
                || iv == null || iv.length != IV_BYTES
                || data == null
                || data.length != DEK_BYTES + TAG_BITS / 8)
            return null;
        byte[] key = null;
        byte[] dek = null;
        try {
            byte[] shared = x25519(approval.privateScalar,
                spkiRaw(pub));
            if (shared == null || isAllZero(shared)) return null;
            key = hkdfSha256(shared, approval.nonce,
                approvalInfo(approval.uid, approval.requestId)
                    .getBytes(UTF8));
            BackupCryptoCore.wipe(shared);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,
                new SecretKeySpec(key, "AES"),
                new GCMParameterSpec(TAG_BITS, iv));
            cipher.updateAAD((approvalInfo(approval.uid,
                approval.requestId) + "|" + approval.shortCode)
                .getBytes(UTF8));
            dek = cipher.doFinal(data);
            if (!dekUsable(dek)) {
                BackupCryptoCore.wipe(dek);
                return null;
            }
            byte[] out = dek;
            dek = null;
            return out;
        } catch (Exception e) {
            BackupCryptoCore.wipe(dek);
            return null;
        } finally {
            BackupCryptoCore.wipe(key);
        }
    }

    /** requestId de uma resposta, pra consumir a sessao certa
     *  antes de abrir (lixo sem requestId nao consome). */
    static String responseRequestId(String responsePayload) {
        Map<String, Object> f = parsePayload(responsePayload,
            "lilhub-e2e-approve-res");
        String rid = f == null ? null
            : asString(f.get("requestId"));
        return rid == null ? "" : rid;
    }

    private static String approvalInfo(String uid,
            String requestId) {
        return "lilhub-e2e-approve|1|" + uid + "|" + requestId;
    }

    private static Map<String, Object> parsePayload(String payload,
            String format) {
        if (payload == null) return null;
        byte[] raw = b64UrlDecode(payload.trim());
        if (raw == null || raw.length > 8192) return null;
        Map<String, Object> f = parseFlat(new String(raw, UTF8));
        if (f == null || !format.equals(f.get("format")))
            return null;
        Long version = asLong(f.get("version"));
        if (version == null || version.longValue() != 1)
            return null;
        return f;
    }

    // HKDF-SHA256 (RFC 5869), saida de 32 bytes.
    static byte[] hkdfSha256(byte[] ikm, byte[] salt, byte[] info)
            throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(salt, "HmacSHA256"));
        byte[] prk = mac.doFinal(ikm);
        try {
            mac.init(new SecretKeySpec(prk, "HmacSHA256"));
            mac.update(info);
            mac.update((byte) 1);
            return mac.doFinal();
        } finally {
            BackupCryptoCore.wipe(prk);
        }
    }

    // ---------- X25519 puro (RFC 7748) ----------
    // Android antigo (minSdk 28, projetor) nao tem XDH no
    // provedor; a escada de Montgomery com BigInteger roda
    // uma vez por aprovacao. Nao e tempo constante: o escalar
    // e efemero, de uso unico, e o aparelho e da pessoa.

    private static final BigInteger P = BigInteger.ONE
        .shiftLeft(255).subtract(BigInteger.valueOf(19));
    private static final BigInteger A24 =
        BigInteger.valueOf(121665);

    private static byte[] basePoint() {
        byte[] b = new byte[32];
        b[0] = 9;
        return b;
    }

    /** X25519(escalar, u) em bytes little-endian, ou null. */
    static byte[] x25519(byte[] scalar, byte[] uBytes) {
        if (scalar == null || scalar.length != 32
                || uBytes == null || uBytes.length != 32)
            return null;
        byte[] k = Arrays.copyOf(scalar, 32);
        k[0] &= (byte) 248;
        k[31] &= (byte) 127;
        k[31] |= (byte) 64;
        BigInteger n = fromLittleEndian(k);
        BackupCryptoCore.wipe(k);
        byte[] uCopy = Arrays.copyOf(uBytes, 32);
        uCopy[31] &= (byte) 127;
        BigInteger x1 = fromLittleEndian(uCopy);
        BigInteger x2 = BigInteger.ONE, z2 = BigInteger.ZERO;
        BigInteger x3 = x1, z3 = BigInteger.ONE;
        int swap = 0;
        for (int t = 254; t >= 0; t--) {
            int bit = n.testBit(t) ? 1 : 0;
            swap ^= bit;
            if (swap == 1) {
                BigInteger tmp = x2; x2 = x3; x3 = tmp;
                tmp = z2; z2 = z3; z3 = tmp;
            }
            swap = bit;
            BigInteger a = x2.add(z2).mod(P);
            BigInteger aa = a.multiply(a).mod(P);
            BigInteger b = x2.subtract(z2).mod(P);
            BigInteger bb = b.multiply(b).mod(P);
            BigInteger e = aa.subtract(bb).mod(P);
            BigInteger c = x3.add(z3).mod(P);
            BigInteger d = x3.subtract(z3).mod(P);
            BigInteger da = d.multiply(a).mod(P);
            BigInteger cb = c.multiply(b).mod(P);
            x3 = da.add(cb).mod(P);
            x3 = x3.multiply(x3).mod(P);
            z3 = da.subtract(cb).mod(P);
            z3 = z3.multiply(z3).mod(P).multiply(x1).mod(P);
            x2 = aa.multiply(bb).mod(P);
            z2 = e.multiply(aa.add(A24.multiply(e))).mod(P);
        }
        if (swap == 1) {
            BigInteger tmp = x2; x2 = x3; x3 = tmp;
            tmp = z2; z2 = z3; z3 = tmp;
        }
        BigInteger result = x2.multiply(
            z2.modPow(P.subtract(BigInteger.valueOf(2)), P))
            .mod(P);
        return toLittleEndian(result);
    }

    private static BigInteger fromLittleEndian(byte[] b) {
        byte[] be = new byte[b.length];
        for (int i = 0; i < b.length; i++)
            be[i] = b[b.length - 1 - i];
        return new BigInteger(1, be);
    }

    private static byte[] toLittleEndian(BigInteger v) {
        byte[] be = v.toByteArray();
        byte[] out = new byte[32];
        for (int i = 0; i < be.length && i < 32; i++)
            out[i] = be[be.length - 1 - i];
        return out;
    }

    private static boolean isAllZero(byte[] b) {
        int acc = 0;
        for (byte x : b) acc |= x;
        return acc == 0;
    }

    // SPKI DER de X25519: prefixo fixo + 32 bytes crus.
    private static final byte[] SPKI_PREFIX = {
        0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e,
        0x03, 0x21, 0x00 };

    private static String spkiB64(byte[] rawPub) {
        if (rawPub == null || rawPub.length != 32) return "";
        byte[] der = new byte[SPKI_PREFIX.length + 32];
        System.arraycopy(SPKI_PREFIX, 0, der, 0,
            SPKI_PREFIX.length);
        System.arraycopy(rawPub, 0, der, SPKI_PREFIX.length, 32);
        return b64(der);
    }

    private static byte[] spkiRaw(String pubB64) {
        byte[] der = asBase64(pubB64);
        if (der == null
                || der.length != SPKI_PREFIX.length + 32)
            return null;
        for (int i = 0; i < SPKI_PREFIX.length; i++)
            if (der[i] != SPKI_PREFIX[i]) return null;
        return Arrays.copyOfRange(der, SPKI_PREFIX.length,
            der.length);
    }

    // ---------- base64 / JSON plano minimo ----------

    static String b64(byte[] v) {
        return Base64.getEncoder().encodeToString(v);
    }

    static String b64Url(byte[] v) {
        return Base64.getUrlEncoder().withoutPadding()
            .encodeToString(v);
    }

    static byte[] b64UrlDecode(String s) {
        if (s == null || s.isEmpty() || s.length() > 8192)
            return null;
        try {
            return Base64.getUrlDecoder().decode(s);
        } catch (Exception e) { return null; }
    }

    private static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format("%02x", x & 0xFF));
        return sb.toString();
    }

    private static String jsonEsc(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    private static String asString(Object v) {
        return v instanceof String ? (String) v : null;
    }

    private static Long asLong(Object v) {
        if (!(v instanceof String)) return null;
        String s = ((String) v).trim();
        if (s.isEmpty() || s.length() > 19) return null;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < '0' || c > '9') return null;
        }
        try {
            return Long.valueOf(Long.parseLong(s));
        } catch (Exception e) { return null; }
    }

    /** Base64 padrao canonico: sem espaco, sem alfabeto
     *  URL-safe, padding exato e bits sobrando zerados, sem
     *  re-codificar o pacote inteiro pra conferir. */
    private static byte[] asBase64(Object v) {
        if (!(v instanceof String)) return null;
        String text = (String) v;
        if (!canonicalB64Text(text)) return null;
        try {
            return Base64.getDecoder().decode(text);
        } catch (Exception e) { return null; }
    }

    private static boolean canonicalB64Text(String text) {
        int n = text.length();
        if (n == 0 || n % 4 != 0) return false;
        int pad = text.endsWith("==") ? 2
            : text.endsWith("=") ? 1 : 0;
        for (int i = 0; i < n - pad; i++) {
            char c = text.charAt(i);
            if (!((c >= 'A' && c <= 'Z')
                    || (c >= 'a' && c <= 'z')
                    || (c >= '0' && c <= '9')
                    || c == '+' || c == '/')) return false;
        }
        if (pad == 2)
            return b64Value(text.charAt(n - 3)) % 16 == 0;
        if (pad == 1)
            return b64Value(text.charAt(n - 2)) % 4 == 0;
        return true;
    }

    private static int b64Value(char c) {
        if (c >= 'A' && c <= 'Z') return c - 'A';
        if (c >= 'a' && c <= 'z') return c - 'a' + 26;
        if (c >= '0' && c <= '9') return c - '0' + 52;
        return c == '+' ? 62 : 63;
    }

    // Objeto plano texto/numero: chave duplicada rejeita,
    // aninhado rejeita, sobra depois do } rejeita.
    private static Map<String, Object> parseFlat(String text) {
        if (text == null) return null;
        try {
            return new FlatParser(text).parse();
        } catch (Exception e) {
            return null;
        }
    }

    private static final class FlatParser {
        private final String s;
        private int i;

        FlatParser(String s) { this.s = s; }

        Map<String, Object> parse() throws Exception {
            Map<String, Object> out =
                new LinkedHashMap<String, Object>();
            ws();
            expect('{');
            ws();
            if (peek('}')) {
                i++;
                ws();
                if (i != s.length()) throw new Exception("sobra");
                return out;
            }
            while (true) {
                ws();
                String key = string();
                ws();
                expect(':');
                ws();
                if (i >= s.length()) throw new Exception("fim");
                char c = s.charAt(i);
                Object value;
                if (c == '"') value = string();
                else if (c == '{' || c == '[')
                    throw new Exception("aninhado");
                else {
                    int start = i;
                    while (i < s.length()) {
                        char ch = s.charAt(i);
                        if (ch == ',' || ch == '}' || ch <= ' ')
                            break;
                        i++;
                    }
                    if (start == i) throw new Exception("valor");
                    String raw = s.substring(start, i);
                    if ("true".equals(raw) || "false".equals(raw)
                            || "null".equals(raw))
                        throw new Exception("tipo");
                    value = raw;
                }
                if (out.containsKey(key))
                    throw new Exception("duplicada");
                out.put(key, value);
                ws();
                if (peek(',')) { i++; continue; }
                expect('}');
                break;
            }
            ws();
            if (i != s.length()) throw new Exception("sobra");
            return out;
        }

        private String string() throws Exception {
            expect('"');
            StringBuilder sb = new StringBuilder();
            while (i < s.length()) {
                char c = s.charAt(i++);
                if (c == '"') return sb.toString();
                if (c == '\\') {
                    if (i >= s.length()) break;
                    char e = s.charAt(i++);
                    if (e == '"' || e == '\\' || e == '/')
                        sb.append(e);
                    else if (e == 'b') sb.append('\b');
                    else if (e == 'f') sb.append('\f');
                    else if (e == 'n') sb.append('\n');
                    else if (e == 'r') sb.append('\r');
                    else if (e == 't') sb.append('\t');
                    else if (e == 'u') {
                        if (i + 4 > s.length())
                            throw new Exception("unicode");
                        sb.append((char) Integer.parseInt(
                            s.substring(i, i + 4), 16));
                        i += 4;
                    } else throw new Exception("escape");
                } else if (c < 0x20) {
                    throw new Exception("controle");
                } else sb.append(c);
            }
            throw new Exception("texto sem fim");
        }

        private void ws() {
            while (i < s.length() && s.charAt(i) <= ' ') i++;
        }

        private boolean peek(char c) {
            return i < s.length() && s.charAt(i) == c;
        }

        private void expect(char c) throws Exception {
            if (!peek(c)) throw new Exception("esperado " + c);
            i++;
        }
    }
}
