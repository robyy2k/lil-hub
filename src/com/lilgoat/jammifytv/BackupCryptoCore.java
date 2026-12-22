package com.lilgoat.jammifytv;

import java.nio.charset.Charset;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Backup cifrado com senha (seguranca etapas 1-2, 21/12/2026),
 * puro Java, sem Android: o harness compila esta classe na JVM
 * comum e o PC usa o MESMO envelope.
 *
 * Formato do arquivo (JSON, metadados legiveis, conteudo
 * cifrado). Dentro de "data" vai o bundle de backup de sempre
 * (v2: app/version/data/sha256/...), entao previa, consentimento
 * de addons/tokens e isolamento de perfil/infantil da
 * importacao nao mudam: so muda a casca do arquivo.
 *
 * {
 *   "format": "lilhub-backup-encrypted",
 *   "version": 1,
 *   "kdf": "PBKDF2-HMAC-SHA256",
 *   "iterations": 600000,
 *   "salt": "<base64 padrao, 16 bytes aleatorios>",
 *   "iv": "<base64 padrao, 12 bytes aleatorios>",
 *   "cipher": "AES-256-GCM",
 *   "data": "<base64 padrao de ciphertext||tag GCM de 16 bytes>"
 * }
 *
 * Chave: PBKDF2-HMAC-SHA256(senha em UTF-8, sal, iterations,
 * 32 bytes). A derivacao e feita na mao sobre Mac/HmacSHA256
 * (e nao via PBEKeySpec/SecretKeyFactory) porque a conversao
 * char->byte do PBEKeySpec varia entre provedores (Android x
 * JVM x Node): aqui a senha vira bytes UTF-8 sempre, igual no
 * Android, no PC (Node crypto.pbkdf2 com senha string) e no
 * WebCrypto. 600 mil iteracoes e a recomendacao OWASP atual
 * para PBKDF2-HMAC-SHA256; exportar/importar rodam em segundo
 * plano, entao o custo nao trava a tela nem no projetor.
 *
 * AAD do AES-GCM (autentica os metadados): bytes UTF-8 de
 * "lilhub-backup-encrypted|1|PBKDF2-HMAC-SHA256|<iterations>|
 * <salt base64>|<iv base64>|AES-256-GCM", com salt/iv na forma
 * canonica (base64 padrao com padding, re-codificado dos bytes
 * decodificados). Mexer em qualquer metadado, no ciphertext ou
 * digitar a senha errada faz a tag GCM nao bater e nada abre.
 *
 * Senha perdida = backup irrecuperavel. Nao ha chave mestra, nao
 * ha recuperacao: quem guarda a senha e a pessoa. Backup antigo
 * legivel (v1/v2 sem cifra) continua aceito na importacao pelo
 * caminho de sempre (UpdateCore.parseBackup); esta classe so
 * reconhece e abre o envelope cifrado.
 */
final class BackupCryptoCore {
    private BackupCryptoCore() {}

    static final String FORMAT = "lilhub-backup-encrypted";
    static final int VERSION = 1;
    static final String KDF = "PBKDF2-HMAC-SHA256";
    static final String CIPHER = "AES-256-GCM";
    static final int ITERATIONS = 600000;
    // Teto na leitura: arquivo hostil com iteracoes absurdas nao
    // pode travar a importacao por minutos. Piso baixo de
    // proposito: quem protege e a tag GCM + AAD (rebaixar o
    // numero no arquivo quebra a abertura), e outra
    // implementacao compativel pode ter escolhido outro valor.
    static final int MIN_ITERATIONS = 10000;
    static final int MAX_ITERATIONS = 5000000;
    static final int SALT_BYTES = 16;
    static final int IV_BYTES = 12;
    static final int KEY_BYTES = 32;
    static final int TAG_BITS = 128;
    static final int MIN_PASSWORD = 8;

    private static final Charset UTF8 = Charset.forName("UTF-8");

    static void wipe(char[] v) {
        if (v != null) Arrays.fill(v, '\0');
    }

    static void wipe(byte[] v) {
        if (v != null) Arrays.fill(v, (byte) 0);
    }

    /** O texto e um envelope cifrado deste formato? Backup
     *  legado legivel (v1/v2) retorna false e segue o caminho
     *  antigo. Envelope com format certo mas resto quebrado
     *  retorna true: a importacao pede a senha e falha com erro
     *  generico, nunca cai para o caminho legado. */
    static boolean isEncryptedBackup(String text) {
        Map<String, Object> fields = parseEnvelope(text, true);
        return fields != null
            && FORMAT.equals(fields.get("format"));
    }

    /** Cifra o bundle (JSON) com sal e IV novos a cada
     *  exportacao. Retorna o envelope JSON, ou null se a senha
     *  for curta demais ou algo falhar (nada parcial sai). */
    static String encrypt(String plaintext, char[] password) {
        if (plaintext == null || password == null
                || password.length < MIN_PASSWORD) return null;
        SecureRandom random = new SecureRandom();
        byte[] salt = new byte[SALT_BYTES];
        byte[] iv = new byte[IV_BYTES];
        random.nextBytes(salt);
        random.nextBytes(iv);
        return encryptWith(plaintext, password, salt, iv,
            ITERATIONS);
    }

    // Sal/IV/iteracoes explicitos: so para o harness provar
    // vetor conhecido e interoperabilidade. Producao usa
    // encrypt(), sempre aleatorio e com ITERATIONS.
    static String encryptWith(String plaintext, char[] password,
            byte[] salt, byte[] iv, int iterations) {
        byte[] key = null;
        byte[] plainBytes = null;
        try {
            String saltB64 = Base64.getEncoder()
                .encodeToString(salt);
            String ivB64 = Base64.getEncoder().encodeToString(iv);
            key = deriveKey(password, salt, iterations);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,
                new SecretKeySpec(key, "AES"),
                new GCMParameterSpec(TAG_BITS, iv));
            cipher.updateAAD(aad(iterations, saltB64, ivB64));
            plainBytes = plaintext.getBytes(UTF8);
            byte[] data = cipher.doFinal(plainBytes);
            StringBuilder sb = new StringBuilder();
            sb.append("{\n");
            sb.append("  \"format\": \"").append(FORMAT)
                .append("\",\n");
            sb.append("  \"version\": ").append(VERSION)
                .append(",\n");
            sb.append("  \"kdf\": \"").append(KDF).append("\",\n");
            sb.append("  \"iterations\": ").append(iterations)
                .append(",\n");
            sb.append("  \"salt\": \"").append(saltB64)
                .append("\",\n");
            sb.append("  \"iv\": \"").append(ivB64).append("\",\n");
            sb.append("  \"cipher\": \"").append(CIPHER)
                .append("\",\n");
            sb.append("  \"data\": \"")
                .append(Base64.getEncoder().encodeToString(data))
                .append("\"\n");
            sb.append("}\n");
            return sb.toString();
        } catch (Exception e) {
            return null;
        } finally {
            wipe(key);
            wipe(plainBytes);
        }
    }

    /** Abre o envelope. Qualquer problema (senha errada, arquivo
     *  corrompido/adulterado, formato desconhecido) retorna
     *  null, sem distinguir o motivo: a tela mostra um erro
     *  generico e nada e aplicado. Senha curta e aceita aqui
     *  (o minimo vale na exportacao; arquivo compativel de
     *  outra implementacao nao pode ficar inabribel). */
    static String decrypt(String envelope, char[] password) {
        if (envelope == null || password == null
                || password.length == 0) return null;
        Map<String, Object> f = parseEnvelope(envelope, false);
        if (f == null) return null;
        if (!FORMAT.equals(f.get("format"))
                || !KDF.equals(f.get("kdf"))
                || !CIPHER.equals(f.get("cipher"))) return null;
        Integer version = asInt(f.get("version"));
        Integer iterations = asInt(f.get("iterations"));
        if (version == null || version.intValue() != VERSION
                || iterations == null
                || iterations.intValue() < MIN_ITERATIONS
                || iterations.intValue() > MAX_ITERATIONS)
            return null;
        byte[] salt = asBase64(f.get("salt"));
        byte[] iv = asBase64(f.get("iv"));
        byte[] data = asBase64(f.get("data"));
        if (salt == null || salt.length < 16 || salt.length > 64
                || iv == null || iv.length != IV_BYTES
                || data == null
                || data.length <= TAG_BITS / 8) return null;
        byte[] key = null;
        byte[] plainBytes = null;
        try {
            key = deriveKey(password, salt,
                iterations.intValue());
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,
                new SecretKeySpec(key, "AES"),
                new GCMParameterSpec(TAG_BITS, iv));
            // AAD canonico: salt/iv re-codificados dos bytes, nao
            // o texto cru do arquivo.
            cipher.updateAAD(aad(iterations.intValue(),
                Base64.getEncoder().encodeToString(salt),
                Base64.getEncoder().encodeToString(iv)));
            plainBytes = cipher.doFinal(data);
            return new String(plainBytes, UTF8);
        } catch (Exception e) {
            // Senha errada e corrupcao caem aqui (tag GCM nao
            // bate): mesmo retorno, sem vazar qual foi.
            return null;
        } finally {
            wipe(key);
            wipe(plainBytes);
        }
    }

    private static byte[] aad(int iterations, String saltB64,
            String ivB64) {
        return (FORMAT + "|" + VERSION + "|" + KDF + "|"
            + iterations + "|" + saltB64 + "|" + ivB64 + "|"
            + CIPHER).getBytes(UTF8);
    }

    /** PBKDF2-HMAC-SHA256 com senha em UTF-8, chave de 32 bytes
     *  (um bloco so: dkLen == hLen). Package-private: o
     *  embrulho da DEK (E2eCore) usa a MESMA derivacao. */
    static byte[] deriveKey(char[] password, byte[] salt,
            int iterations) throws Exception {
        byte[] passwordBytes = new String(password).getBytes(UTF8);
        byte[] u = null;
        byte[] block = null;
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(passwordBytes,
                "HmacSHA256"));
            block = Arrays.copyOf(salt, salt.length + 4);
            block[block.length - 1] = 1; // INT(1) big-endian
            u = mac.doFinal(block);
            byte[] t = Arrays.copyOf(u, KEY_BYTES);
            for (int i = 1; i < iterations; i++) {
                byte[] next = mac.doFinal(u);
                wipe(u);
                u = next;
                for (int j = 0; j < KEY_BYTES; j++) t[j] ^= u[j];
            }
            return t;
        } finally {
            wipe(passwordBytes);
            wipe(u);
            wipe(block);
        }
    }

    private static Integer asInt(Object v) {
        if (!(v instanceof String)) return null;
        String s = ((String) v).trim();
        if (s.isEmpty() || s.length() > 10) return null;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < '0' || c > '9') return null;
        }
        try {
            long n = Long.parseLong(s);
            if (n > Integer.MAX_VALUE) return null;
            return Integer.valueOf((int) n);
        } catch (Exception e) {
            return null;
        }
    }

    private static byte[] asBase64(Object v) {
        if (!(v instanceof String)) return null;
        try {
            return Base64.getDecoder().decode((String) v);
        } catch (Exception e) {
            return null;
        }
    }

    // ---------- JSON minimo do envelope ----------
    // Objeto plano: valores texto/numero sao guardados como
    // String (numero cru, validado depois); objeto/lista/bool/
    // null de campo desconhecido sao pulados sem alocar, para
    // uma implementacao compativel poder acrescentar metadado
    // sem quebrar a leitura. Chave duplicada rejeita. Com
    // onlyFormat, so o valor de "format" e materializado (o
    // reconhecimento nao copia o "data" gigante nem o bundle
    // legado inteiro).

    private static Map<String, Object> parseEnvelope(String text,
            boolean onlyFormat) {
        if (text == null) return null;
        try {
            return new EnvelopeParser(text, onlyFormat).parse();
        } catch (Exception e) {
            return null;
        }
    }

    private static final class EnvelopeParser {
        private final String s;
        private final boolean onlyFormat;
        private int i;

        EnvelopeParser(String s, boolean onlyFormat) {
            this.s = s;
            this.onlyFormat = onlyFormat;
        }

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
                boolean keep = !onlyFormat || "format".equals(key);
                Object value = keep ? scalarOrSkip() : skipValue();
                if (keep) {
                    if (out.containsKey(key))
                        throw new Exception("duplicada");
                    out.put(key, value);
                }
                ws();
                if (peek(',')) { i++; continue; }
                expect('}');
                break;
            }
            ws();
            if (i != s.length()) throw new Exception("sobra");
            return out;
        }

        private Object scalarOrSkip() throws Exception {
            if (i >= s.length()) throw new Exception("fim");
            char c = s.charAt(i);
            if (c == '"') return string();
            if (c == '{' || c == '[') { skipValue(); return null; }
            int start = i;
            while (i < s.length()) {
                char ch = s.charAt(i);
                if (ch == ',' || ch == '}' || ch == ']'
                        || ch <= ' ') break;
                i++;
            }
            if (start == i) throw new Exception("valor");
            String raw = s.substring(start, i);
            if ("true".equals(raw) || "false".equals(raw)
                    || "null".equals(raw)) return null;
            return raw; // numero cru; asInt valida
        }

        private Object skipValue() throws Exception {
            skipValue(0);
            return null;
        }

        private void skipValue(int depth) throws Exception {
            if (depth > 32) throw new Exception("fundo");
            ws();
            if (i >= s.length()) throw new Exception("fim");
            char c = s.charAt(i);
            if (c == '"') { skipString(); return; }
            if (c == '{' || c == '[') {
                char close = c == '{' ? '}' : ']';
                i++;
                ws();
                if (peek(close)) { i++; return; }
                while (true) {
                    if (c == '{') {
                        ws();
                        skipString();
                        ws();
                        expect(':');
                    }
                    skipValue(depth + 1);
                    ws();
                    if (peek(',')) { i++; continue; }
                    expect(close);
                    return;
                }
            }
            int start = i;
            while (i < s.length()) {
                char ch = s.charAt(i);
                if (ch == ',' || ch == '}' || ch == ']'
                        || ch <= ' ') break;
                i++;
            }
            if (start == i) throw new Exception("valor");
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

        private void skipString() throws Exception {
            expect('"');
            while (i < s.length()) {
                char c = s.charAt(i++);
                if (c == '"') return;
                if (c == '\\') {
                    if (i >= s.length()) break;
                    i++; // o escapado; resto segue como texto
                } else if (c < 0x20) {
                    throw new Exception("controle");
                }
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
