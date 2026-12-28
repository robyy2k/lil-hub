package com.lilgoat.jammifytv;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Nucleo da atualizacao dentro do app (item 13, 19/12/2026),
 * sem nenhuma dependencia de Android: manifesto da versao nova,
 * escolha do arquivo certo da edicao, download em segundo plano
 * com progresso e cancelamento, conferencia do APK baixado
 * (pacote, versao maior, mesma assinatura) e a especificacao da
 * intent do instalador do sistema.
 *
 * Ser puro Java e proposital: o harness de prova
 * (tools/prova-item13/) compila esta classe na JVM comum e
 * exercita cada elo contra um servidor local, sem publicar
 * nada. A parte Android (telas, PackageManager, FileProvider)
 * vive em UpdateChecker e usa exatamente estas funcoes.
 */
final class UpdateCore {
    private UpdateCore() {}

    static final String APK_MIME =
        "application/vnd.android.package-archive";
    // Mesmos valores das constantes do Android, para a spec da
    // intent poder ser conferida fora do aparelho.
    static final String ACTION_VIEW = "android.intent.action.VIEW";
    static final int FLAG_GRANT_READ_URI_PERMISSION = 0x00000001;
    static final int FLAG_ACTIVITY_NEW_TASK = 0x10000000;

    interface Progress { void onProgress(long done, long total); }
    interface Cancel { boolean cancelled(); }

    /** Transporte HTTP. No app e o HttpURLConnection da
     *  plataforma (HttpTransport); o harness de prova injeta um
     *  transporte local com a mesma semantica (redirect,
     *  tamanho, fluxo em blocos), porque o ambiente de build
     *  bloqueia TCP direto do binario Java. */
    interface Transport { Response open(String url) throws IOException; }

    static class Response {
        int code = 0;
        String location = null;
        long contentLength = -1;
        InputStream body = null;
        void close() {
            try { if (body != null) body.close(); }
            catch (IOException ignored) {}
        }
    }

    static final class HttpTransport implements Transport {
        public Response open(String url) throws IOException {
            HttpURLConnection c = (HttpURLConnection)
                new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(10000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "LilHub-Update");
            c.setRequestProperty("Accept", "application/octet-stream");
            Response r = new Response();
            r.code = c.getResponseCode();
            r.location = c.getHeaderField("Location");
            r.contentLength = c.getContentLengthLong();
            if (r.code == 200) {
                final InputStream in = c.getInputStream();
                r.body = new InputStream() {
                    public int read() throws IOException {
                        return in.read();
                    }
                    public int read(byte[] b, int off, int len)
                            throws IOException {
                        return in.read(b, off, len);
                    }
                    public void close() throws IOException {
                        in.close();
                        c.disconnect();
                    }
                };
            } else {
                c.disconnect();
            }
            return r;
        }
    }
    /** Reescreve cada URL (e cada redirect) antes de conectar;
     *  no Android e o NetGuard.secure (Segura forca HTTPS). */
    interface Rewriter { String rewrite(String url); }

    static final class CancelledException extends IOException {
        CancelledException() { super("cancelado"); }
    }

    static class Asset {
        String name = "";
        String url = "";
        long size = -1;
        String digest = ""; // "sha256:<hex>" quando a API fornece
    }

    // ---------- fonte permitida da atualizacao ----------
    // Manifesto, arquivo e cada redirect: https e host da
    // lista, nas tres edicoes. Nada de downgrade nem host
    // estranho no meio do caminho.
    static final long MAX_MANIFEST_BYTES = 1024 * 1024;
    static final long MAX_APK_BYTES = 256L * 1024 * 1024;
    static boolean allowedUpdateUrl(String url) {
        try {
            URL u = new URL(url);
            if (!"https".equalsIgnoreCase(u.getProtocol()))
                return false;
            String host = u.getHost().toLowerCase(Locale.ROOT);
            return host.equals("api.github.com")
                || host.equals("github.com")
                || host.equals("objects.githubusercontent.com")
                || host.equals("release-assets.githubusercontent.com");
        } catch (Exception e) { return false; }
    }

    static class Manifest {
        String version = "";   // sem o "v" da frente
        String notes = "";     // resumo curto, ja limpo
        boolean draft = false;
        boolean prerelease = false;
        // Tempo A: release com troca de assinatura traz o
        // marcador explicito no corpo (antes do corte das
        // notas). Sem preparo do convidado, o atualizador nao
        // oferece/baixa/instala essa versao.
        boolean signatureMigration = false;
        final List<Asset> assets = new ArrayList<Asset>();
    }

    static final String SIGNATURE_MIGRATION_MARKER =
        "LILHUB_SIGNATURE_MIGRATION=1";

    /** Marcador explicito de migracao de assinatura no corpo
     *  da release. Linha propria, valor 1; qualquer outra
     *  coisa nao liga a trava. */
    static boolean hasSignatureMigrationMarker(String body) {
        if (body == null) return false;
        for (String raw : body.split("\n")) {
            if (raw.trim().equals(SIGNATURE_MIGRATION_MARKER))
                return true;
        }
        return false;
    }

    /** Trava do Tempo A: versao migrada so entra com preparo
     *  confirmado (conta sincronizada ou backup exportado). */
    static boolean signatureMigrationBlocked(boolean migrated,
            boolean guestMigrationReady) {
        return migrated && !guestMigrationReady;
    }

    static class VerifyResult {
        final boolean ok;
        /** ok | unreadable | package | code | signature */
        final String reason;
        long archiveCode = 0;
        String archiveVersion = "";
        VerifyResult(boolean ok, String reason) {
            this.ok = ok; this.reason = reason;
        }
    }

    static class IntentSpec {
        String action = "";
        String uri = "";
        String mime = "";
        int flags = 0;
    }

    // ---------- versoes ----------
    static String cleanVersion(String tag) {
        if (tag == null) return "";
        String v = tag.trim();
        if (v.startsWith("v") || v.startsWith("V")) v = v.substring(1);
        int cut = v.length();
        for (int i = 0; i < v.length(); i++) {
            char ch = v.charAt(i);
            if (!(Character.isDigit(ch) || ch == '.')) { cut = i; break; }
        }
        v = v.substring(0, cut);
        while (v.endsWith(".")) v = v.substring(0, v.length() - 1);
        return v;
    }

    /** >0 se x e mais nova que y, 0 se iguais, <0 se mais velha. */
    static int compareVersions(String x, String y) {
        int[] a = parts(cleanVersion(x)), b = parts(cleanVersion(y));
        for (int i = 0; i < Math.max(a.length, b.length); i++) {
            int av = i < a.length ? a[i] : 0;
            int bv = i < b.length ? b[i] : 0;
            if (av != bv) return av < bv ? -1 : 1;
        }
        return 0;
    }

    private static int[] parts(String v) {
        if (v.isEmpty()) return new int[0];
        String[] raw = v.split("\\.");
        int[] out = new int[raw.length];
        for (int i = 0; i < raw.length; i++) {
            try { out[i] = Integer.parseInt(raw[i]); }
            catch (NumberFormatException e) { out[i] = 0; }
        }
        return out;
    }

    // ---------- arquivo certo da edicao ----------
    /** Pacote exato de cada edicao. A largura da tela nunca
     *  decide a edicao: tablet, fold e TV box podem enganar. */
    static String expectedAssetNameForPackage(String pkg) {
        if ("com.lilgoat.jammifytv.phone".equals(pkg))
            return "lilhub-celular.apk";
        if ("com.lilgoat.jammifytv.androidtv".equals(pkg))
            return "lilhub-androidtv-segura.apk";
        if ("com.lilgoat.jammifytv".equals(pkg))
            return "lilhub-tv.apk";
        return "";
    }
    static String expectedAssetName(boolean secureOnly, boolean phone) {
        return expectedAssetNameForPackage(secureOnly
            ? "com.lilgoat.jammifytv.androidtv"
            : phone ? "com.lilgoat.jammifytv.phone"
            : "com.lilgoat.jammifytv");
    }

    /**
     * Escolhe somente o asset exato da edicao instalada.
     * Release v2.37.57 tem TV, Segura e celular com o mesmo
     * tamanho; semelhanca de nome ou "unico APK" nao serve.
     * Sem exatamente um asset com esse nome, devolve null e
     * nada baixa. A conferencia de pacote/versao/assinatura
     * do arquivo baixado continua obrigatoria.
     */
    static Asset pickAssetForPackage(Manifest m, String pkg) {
        if (m == null) return null;
        String legacy = expectedAssetNameForPackage(pkg);
        if (legacy.isEmpty()) return null;
        // Transicao de nome: Droppi-*.apk preferido, mas o
        // nome antigo continua aceito (release de transicao
        // publica os dois; app antigo so enxerga o antigo).
        String[] names = { legacy.replace("lilhub-", "droppi-"),
            legacy };
        for (String exact : names) {
            Asset found = null;
            for (Asset asset : m.assets) {
                if (asset == null || asset.url == null
                        || asset.url.isEmpty()) continue;
                if (!exact.equals(
                        asset.name.toLowerCase(Locale.ROOT)))
                    continue;
                if (found != null) return null; // duplicado
                found = asset;
            }
            if (found != null) return found;
        }
        return null;
    }
    static Asset pickAsset(Manifest m, boolean secureOnly, boolean phone) {
        return pickAssetForPackage(m, secureOnly
            ? "com.lilgoat.jammifytv.androidtv"
            : phone ? "com.lilgoat.jammifytv.phone"
            : "com.lilgoat.jammifytv");
    }

    // ---------- manifesto (JSON da versao publicada) ----------
    static Manifest parseManifest(String json) throws IOException {
        Object root = new Json(json).parse();
        if (!(root instanceof Map)) throw new IOException("manifesto");
        Map<?, ?> o = (Map<?, ?>) root;
        Manifest m = new Manifest();
        m.version = cleanVersion(str(o.get("tag_name")));
        m.draft = Boolean.TRUE.equals(o.get("draft"));
        m.prerelease = Boolean.TRUE.equals(o.get("prerelease"));
        // Marcador lido do corpo inteiro, ANTES de cleanNotes
        // cortar o resumo: marcador no fim das notas tambem
        // vale, e nao aparece no texto mostrado.
        String body = str(o.get("body"));
        m.signatureMigration = hasSignatureMigrationMarker(body);
        m.notes = cleanNotes(body);
        Object assets = o.get("assets");
        if (assets instanceof List) {
            for (Object item : (List<?>) assets) {
                if (!(item instanceof Map)) continue;
                Map<?, ?> a = (Map<?, ?>) item;
                Asset asset = new Asset();
                asset.name = str(a.get("name"));
                asset.url = str(a.get("browser_download_url"));
                Object size = a.get("size");
                if (size instanceof Number)
                    asset.size = ((Number) size).longValue();
                asset.digest = str(a.get("digest"))
                    .trim().toLowerCase(Locale.ROOT);
                m.assets.add(asset);
            }
        }
        return m;
    }

    private static String str(Object v) {
        return v instanceof String ? (String) v : "";
    }

    /** Resumo curto do aviso de atualizacao (24/12): no
     *  maximo 3 itens, sem explicar muito. O detalhe vai
     *  nas patch notes da primeira abertura. */
    static String cleanNotes(String body) {
        if (body == null) return "";
        StringBuilder out = new StringBuilder();
        int items = 0;
        for (String raw : body.split("\n")) {
            if (items >= 3) break;
            if (raw.trim().equals(SIGNATURE_MIGRATION_MARKER))
                continue;
            if (raw.trim().startsWith("#")) continue;
            String line = raw.trim()
                .replaceAll("^[-*]\\s+", "• ")
                .replace("**", "").replace("__", "")
                .replace("`", "").trim();
            if (line.isEmpty()) continue;
            String low = line.toLowerCase(Locale.ROOT);
            // Cabecalho de download/instalacao nao e novidade.
            if (low.startsWith("baixar") || low.startsWith("download")
                    || low.startsWith("instalar")
                    || low.contains("github.com"))
                continue;
            if (line.length() > 90)
                line = line.substring(0, 87).trim() + "…";
            if (out.length() > 0) out.append('\n');
            out.append(line);
            items++;
        }
        return out.toString().trim();
    }

    // ---------- download em segundo plano ----------
    /**
     * Baixa url para dest (via arquivo .part, renomeado so no
     * fim: APK pela metade nunca parece pronto). Segue redirects
     * manualmente para o Rewriter valer em cada salto (o arquivo
     * publicado redireciona para outro host HTTPS). Progresso a
     * cada bloco; cancelamento apaga o parcial. Se expectedSize
     * > 0, tamanho final diferente e erro.
     */
    static long download(String url, File dest, long expectedSize,
            Progress progress, Cancel cancel, Rewriter rewriter)
            throws IOException {
        // Caminho do app: fonte conferida a cada salto.
        return download(url, dest, expectedSize, progress, cancel,
            rewriter, new HttpTransport(), true);
    }

    static long download(String url, File dest, long expectedSize,
            Progress progress, Cancel cancel, Rewriter rewriter,
            Transport transport) throws IOException {
        // Transporte injetado so existe no harness de prova
        // local (tools/prova-item13), fora do app.
        return download(url, dest, expectedSize, progress, cancel,
            rewriter, transport, false);
    }

    private static long download(String url, File dest,
            long expectedSize, Progress progress, Cancel cancel,
            Rewriter rewriter, Transport transport,
            boolean enforceSource) throws IOException {
        File part = new File(dest.getParentFile(), dest.getName() + ".part");
        File parent = dest.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        String current = url;
        for (int hop = 0; hop <= 5; hop++) {
            if (cancel != null && cancel.cancelled())
                throw new CancelledException();
            String target = rewriter != null ? rewriter.rewrite(current)
                : current;
            if (enforceSource && !allowedUpdateUrl(target))
                throw new IOException("fonte de atualizacao recusada");
            Response resp = transport.open(target);
            int code = resp.code;
            if (code == 301 || code == 302 || code == 303
                    || code == 307 || code == 308) {
                String loc = resp.location;
                resp.close();
                if (loc == null || loc.isEmpty())
                    throw new IOException("redirect sem destino");
                current = new URL(new URL(target), loc).toString();
                continue;
            }
            if (code != 200) {
                resp.close();
                throw new IOException("http " + code);
            }
            long total = resp.contentLength;
            if (total <= 0) total = expectedSize;
            long cap = MAX_APK_BYTES;
            if (expectedSize > 0) cap = Math.min(cap, expectedSize);
            if (total > cap)
                throw new IOException("atualizacao grande demais");
            long done = 0;
            InputStream in = resp.body;
            OutputStream out = new FileOutputStream(part);
            try {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) {
                    if (cancel != null && cancel.cancelled())
                        throw new CancelledException();
                    // Aborta ao passar do tamanho anunciado/teto,
                    // sem encher o aparelho.
                    if (done + n > cap)
                        throw new IOException(
                            "atualizacao passou do tamanho");
                    out.write(buf, 0, n);
                    done += n;
                    if (progress != null) progress.onProgress(done, total);
                }
            } catch (IOException e) {
                try { out.close(); } catch (IOException ignored) {}
                resp.close();
                part.delete();
                throw e;
            }
            out.close();
            resp.close();
            if (expectedSize > 0 && done != expectedSize) {
                part.delete();
                throw new IOException("tamanho " + done
                    + " != esperado " + expectedSize);
            }
            if (dest.exists()) dest.delete();
            if (!part.renameTo(dest)) {
                part.delete();
                throw new IOException("nao consegui guardar o arquivo");
            }
            return done;
        }
        throw new IOException("redirects demais");
    }

    // ---------- conferencia antes de instalar ----------
    /**
     * So instala se for o mesmo app (pacote da edicao), versao
     * maior que a instalada e assinado com a mesma chave do app
     * instalado. Certificados comparados como conjunto de
     * impressoes SHA-256 (hex minusculo).
     */
    // Migracao de assinatura (linhagem v3): preparada e
    // DESLIGADA. Enquanto o fingerprint pinado estiver vazio,
    // vale a regra de sempre (mesma assinatura). Trocar a
    // chave e decisao/planejamento do dono: preencher aqui o
    // SHA-256 (hex) do certificado NOVO so junto da release
    // assinada com linhagem v3 a partir da chave atual.
    static final String ROTATED_CERT_SHA256 = "";

    static VerifyResult verify(String expectedPackage, long installedCode,
            String archivePackage, long archiveCode,
            Set<String> installedCerts, Set<String> archiveCerts) {
        if (archivePackage == null || archivePackage.isEmpty()
                || archiveCode <= 0)
            return new VerifyResult(false, "unreadable");
        if (!archivePackage.equals(expectedPackage))
            return new VerifyResult(false, "package");
        if (archiveCode <= installedCode)
            return new VerifyResult(false, "code");
        if (installedCerts == null || archiveCerts == null
                || installedCerts.isEmpty() || archiveCerts.isEmpty())
            return new VerifyResult(false, "signature");
        boolean sameSigner = installedCerts.equals(archiveCerts);
        boolean rotated = !ROTATED_CERT_SHA256.isEmpty()
            && archiveCerts.contains(
                ROTATED_CERT_SHA256.toLowerCase(Locale.ROOT));
        if (!sameSigner && !rotated)
            return new VerifyResult(false, "signature");
        return new VerifyResult(true, "ok");
    }

    // ---------- intent do instalador ----------
    /**
     * O que o Android monta para chamar o instalador do sistema:
     * ACTION_VIEW sobre URI content:// do FileProvider, MIME de
     * APK, permissao de leitura temporaria para o instalador.
     */
    static IntentSpec installIntentSpec(String authority, String fileName) {
        IntentSpec s = new IntentSpec();
        s.action = ACTION_VIEW;
        s.uri = "content://" + authority + "/updates/" + fileName;
        s.mime = APK_MIME;
        s.flags = FLAG_GRANT_READ_URI_PERMISSION
            | FLAG_ACTIVITY_NEW_TASK;
        return s;
    }

    static String sha256Hex(File f) throws IOException {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            InputStream in = new FileInputStream(f);
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
            in.close();
            return hex(md.digest());
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }

    static String hex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes)
            sb.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        return sb.toString();
    }

    // ---------- backup v1/v2 (Tempo A, puro e testavel) ----------
    // Bundle v2: {app, version:2, exportedAt, appVersion,
    // edition, includesSecrets, counts:{...}, sha256, data}.
    // v1 continua aceito: {app, version:1, exportedAt, data},
    // sem checksum (a tela diz que nao houve conferencia).
    // O sha256 e do JSON canonico de "data" (chaves ordenadas),
    // entao ordem de escrita nao muda a conferencia.
    static final long BACKUP_MAX_STRING = 8L * 1024 * 1024;
    static final long BACKUP_MAX_QUEUE = 2L * 1024 * 1024;

    static class BackupInfo {
        boolean valid = false;
        String error = "";       // codigo curto, tela traduz
        int version = 0;
        String appVersion = "";
        String edition = "";     // tv | phone | segura | ""
        boolean includesSecrets = false;
        boolean checksumPresent = false;
        boolean checksumOk = false;
        final Map<String, Long> counts =
            new LinkedHashMap<String, Long>();
        Map<?, ?> data = null;
    }

    static class BackupReport {
        int applied = 0;
        int ignoredUnknown = 0;
        int ignoredType = 0;
        int ignoredSecret = 0;
        int ignoredTooBig = 0;
        int ignoredDevice = 0;
        int ignoredMalformed = 0;
        int ignored() {
            return ignoredUnknown + ignoredType + ignoredSecret
                + ignoredTooBig + ignoredDevice + ignoredMalformed;
        }
        void add(String reason) {
            if ("applied".equals(reason)) applied++;
            else if ("unknown".equals(reason)) ignoredUnknown++;
            else if ("type".equals(reason)) ignoredType++;
            else if ("secret".equals(reason)) ignoredSecret++;
            else if ("tooBig".equals(reason)) ignoredTooBig++;
            else if ("device".equals(reason)) ignoredDevice++;
            else ignoredMalformed++;
        }
    }

    static BackupInfo parseBackup(String json) {
        BackupInfo info = new BackupInfo();
        Object root;
        try { root = new Json(json).parse(); }
        catch (Exception e) { info.error = "json"; return info; }
        if (!(root instanceof Map)) { info.error = "json"; return info; }
        Map<?, ?> o = (Map<?, ?>) root;
        if (!"lilhub".equals(str(o.get("app")))) {
            info.error = "app"; return info;
        }
        Object ver = o.get("version");
        info.version = ver instanceof Number
            ? ((Number) ver).intValue() : 0;
        if (info.version < 1 || info.version > 2) {
            info.error = "version"; return info;
        }
        Object data = o.get("data");
        if (!(data instanceof Map)) {
            info.error = "data"; return info;
        }
        info.data = (Map<?, ?>) data;
        info.appVersion = str(o.get("appVersion"));
        info.edition = str(o.get("edition"));
        info.includesSecrets =
            Boolean.TRUE.equals(o.get("includesSecrets"));
        Object counts = o.get("counts");
        if (counts instanceof Map) {
            for (Map.Entry<?, ?> e : ((Map<?, ?>) counts).entrySet()) {
                if (e.getKey() instanceof String
                        && e.getValue() instanceof Number)
                    info.counts.put((String) e.getKey(),
                        ((Number) e.getValue()).longValue());
            }
        }
        String sha = str(o.get("sha256")).trim()
            .toLowerCase(Locale.ROOT);
        info.checksumPresent = !sha.isEmpty();
        if (info.checksumPresent) {
            info.checksumOk = sha.equals(
                sha256Hex(canonicalJson(info.data)));
            if (!info.checksumOk) {
                info.error = "checksum"; return info;
            }
        }
        info.valid = true;
        return info;
    }

    /** JSON deterministico: chaves ordenadas, numeros inteiros
     *  sem casa decimal. Mesmo conteudo, mesmo texto, em
     *  qualquer aparelho/ordem de escrita. */
    static String canonicalJson(Object v) {
        StringBuilder sb = new StringBuilder();
        canonicalInto(v, sb);
        return sb.toString();
    }

    private static void canonicalInto(Object v, StringBuilder sb) {
        if (v == null) { sb.append("null"); return; }
        if (v instanceof String) {
            sb.append('"');
            String s = (String) v;
            for (int i = 0; i < s.length(); i++) {
                char c = s.charAt(i);
                if (c == '"' || c == '\\') sb.append('\\').append(c);
                else if (c == '\n') sb.append("\\n");
                else if (c == '\r') sb.append("\\r");
                else if (c == '\t') sb.append("\\t");
                else if (c < 0x20)
                    sb.append(String.format(Locale.ROOT,
                        "\\u%04x", (int) c));
                else sb.append(c);
            }
            sb.append('"');
            return;
        }
        if (v instanceof Boolean) { sb.append(v); return; }
        if (v instanceof Number) {
            double d = ((Number) v).doubleValue();
            if (d == Math.floor(d) && !Double.isInfinite(d)
                    && Math.abs(d) < 9.0e15)
                sb.append((long) d);
            else sb.append(Double.toString(d));
            return;
        }
        if (v instanceof Map) {
            Map<?, ?> map = (Map<?, ?>) v;
            List<String> keys = new ArrayList<String>();
            for (Object k : map.keySet())
                if (k instanceof String) keys.add((String) k);
            java.util.Collections.sort(keys);
            sb.append('{');
            boolean first = true;
            for (String k : keys) {
                if (!first) sb.append(',');
                first = false;
                canonicalInto(k, sb);
                sb.append(':');
                canonicalInto(map.get(k), sb);
            }
            sb.append('}');
            return;
        }
        if (v instanceof List) {
            sb.append('[');
            boolean first = true;
            for (Object item : (List<?>) v) {
                if (!first) sb.append(',');
                first = false;
                canonicalInto(item, sb);
            }
            sb.append(']');
            return;
        }
        canonicalInto(String.valueOf(v), sb);
    }

    static String sha256Hex(String text) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return hex(md.digest(text.getBytes("UTF-8")));
        } catch (Exception e) { return ""; }
    }

    /**
     * Decide, sem aplicar, o destino de uma chave do pacote:
     * applied | unknown | type | secret | tooBig | device |
     * malformed. HubFeatures usa a mesma decisao na previa e
     * na importacao/sync, entao o relatorio nao mente.
     * wantType: tipo esperado da allowlist (s/b/i/l/f/set) ou
     * null se a chave nao e conhecida.
     */
    static String classifyBackupEntry(String key, String wantType,
            Object entry, boolean secret, boolean secretsOk,
            boolean device) {
        if (device) return "device";
        if (wantType == null) return "unknown";
        if (secret && !secretsOk) return "secret";
        if (!(entry instanceof Map)) return "malformed";
        Map<?, ?> o = (Map<?, ?>) entry;
        Object t = o.get("t");
        if (!(t instanceof String)) return "malformed";
        if (!wantType.equals(t)) return "type";
        Object v = o.get("v");
        if ("s".equals(t)) {
            if (!(v instanceof String)) return "type";
            long len = ((String) v).length();
            if (len > BACKUP_MAX_STRING) return "tooBig";
            if ("queue_state".equals(key) && len > BACKUP_MAX_QUEUE)
                return "tooBig";
        } else if ("b".equals(t)) {
            if (!(v instanceof Boolean)) return "type";
        } else if ("i".equals(t) || "l".equals(t)
                || "f".equals(t)) {
            if (!(v instanceof Number)) return "type";
            double d = ((Number) v).doubleValue();
            if (Double.isNaN(d) || Double.isInfinite(d))
                return "type";
            if ("i".equals(t) && (d < Integer.MIN_VALUE
                    || d > Integer.MAX_VALUE)) return "type";
        } else if ("set".equals(t)) {
            if (!(v instanceof List)) return "type";
            if (((List<?>) v).size() > 1000) return "tooBig";
        } else return "type";
        return "applied";
    }

    /** Relatorio de previa: conta sem aplicar nada. */
    static BackupReport backupImportReport(Map<?, ?> data,
            Map<String, String> allowTypes, Set<String> secretKeys,
            boolean secretsOk, Set<String> deviceKeys) {
        BackupReport report = new BackupReport();
        if (data == null) return report;
        for (Map.Entry<?, ?> e : data.entrySet()) {
            if (!(e.getKey() instanceof String)) {
                report.add("malformed"); continue;
            }
            String key = (String) e.getKey();
            report.add(classifyBackupEntry(key,
                allowTypes == null ? null : allowTypes.get(key),
                e.getValue(),
                secretKeys != null && secretKeys.contains(key),
                secretsOk,
                deviceKeys != null && deviceKeys.contains(key)));
        }
        return report;
    }

    // ---------- JSON minimo (objeto/lista/texto/numero/bool) ----------
    private static final class Json {
        private final String s;
        private int i;
        Json(String s) { this.s = s == null ? "" : s; }

        Object parse() throws IOException {
            Object v = value();
            ws();
            if (i != s.length()) throw new IOException("json: sobra");
            return v;
        }

        private void ws() {
            while (i < s.length() && s.charAt(i) <= ' ') i++;
        }

        private int depth = 0;
        private Object value() throws IOException {
            if (++depth > 32) throw new IOException("json: fundo");
            try { return valueInner(); }
            finally { depth--; }
        }
        private Object valueInner() throws IOException {
            ws();
            if (i >= s.length()) throw new IOException("json: fim");
            char c = s.charAt(i);
            if (c == '{') return object();
            if (c == '[') return array();
            if (c == '"') return string();
            if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
            if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
            if (s.startsWith("null", i)) { i += 4; return null; }
            return number();
        }

        private Map<String, Object> object() throws IOException {
            Map<String, Object> map = new LinkedHashMap<String, Object>();
            i++; ws();
            if (i < s.length() && s.charAt(i) == '}') { i++; return map; }
            while (true) {
                ws();
                String key = string();
                ws();
                if (i >= s.length() || s.charAt(i) != ':')
                    throw new IOException("json: ':'");
                i++;
                map.put(key, value());
                ws();
                if (i >= s.length()) throw new IOException("json: '}'");
                char c = s.charAt(i++);
                if (c == '}') return map;
                if (c != ',') throw new IOException("json: ','");
            }
        }

        private List<Object> array() throws IOException {
            List<Object> list = new ArrayList<Object>();
            i++; ws();
            if (i < s.length() && s.charAt(i) == ']') { i++; return list; }
            while (true) {
                list.add(value());
                ws();
                if (i >= s.length()) throw new IOException("json: ']'");
                char c = s.charAt(i++);
                if (c == ']') return list;
                if (c != ',') throw new IOException("json: ','");
            }
        }

        private String string() throws IOException {
            if (i >= s.length() || s.charAt(i) != '"')
                throw new IOException("json: texto");
            i++;
            StringBuilder sb = new StringBuilder();
            while (i < s.length()) {
                char c = s.charAt(i++);
                if (c == '"') return sb.toString();
                if (c == '\\' && i < s.length()) {
                    char e = s.charAt(i++);
                    switch (e) {
                        case 'n': sb.append('\n'); break;
                        case 't': sb.append('\t'); break;
                        case 'r': sb.append('\r'); break;
                        case 'b': sb.append('\b'); break;
                        case 'f': sb.append('\f'); break;
                        case 'u':
                            if (i + 4 > s.length())
                                throw new IOException("json: \\u");
                            sb.append((char) Integer.parseInt(
                                s.substring(i, i + 4), 16));
                            i += 4;
                            break;
                        default: sb.append(e);
                    }
                } else sb.append(c);
            }
            throw new IOException("json: texto sem fim");
        }

        private Number number() throws IOException {
            int start = i;
            while (i < s.length()
                    && "-+0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
            if (start == i) throw new IOException("json: valor");
            try { return Double.parseDouble(s.substring(start, i)); }
            catch (NumberFormatException e) {
                throw new IOException("json: numero");
            }
        }
    }
}
