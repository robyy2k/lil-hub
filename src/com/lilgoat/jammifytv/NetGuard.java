package com.lilgoat.jammifytv;

import java.io.IOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Restricao esperta de HTTP -- SO na edicao Android TV Segura
 * (Edition.SECURE_ONLY, build-androidtv-segura.sh).
 *
 * Nas versoes normais (TV/projetor e celular) secure() devolve a
 * URL intacta, como sempre foi: fonte publica em HTTP continua
 * tocando. A restricao nasceu pra Android TV com scanner de
 * seguranca alertando sobre trafego sem criptografia, entao ela
 * vive so naquela edicao separada, sem mexer nas normais.
 *
 * - Endereco publico em http:// e forcado para https:// antes de
 *   qualquer conexao (API, capa, addon, fonte de filme/TV/musica,
 *   download e segmentos HLS). Se a fonte publica so existir em
 *   HTTP puro, a tentativa HTTPS falha e o app pula pra proxima
 *   fonte, como ja faz com fonte quebrada.
 * - HTTP continua liberado SO na rede local: IP privado/reservado
 *   (casa, loopback, link-local, CGNAT/Tailscale 100.64/10),
 *   localhost, *.local/*.lan/*.home/*.internal, *.ts.net
 *   (MagicDNS) e nome curto sem ponto. E o que mantem funcionando
 *   login por QR, Jellyfin/Plex/resolvedor no PC e sincronizacao
 *   local com a TV/projetor, que nao tem certificado HTTPS.
 * - Login, sincronizacao da conta e APIs ja eram HTTPS e nao
 *   mudam. Redirect https -> http nao e seguido pelo
 *   HttpURLConnection (protocolos diferentes), entao nao ha
 *   rebaixamento silencioso.
 *
 * Na edicao segura o manifesto declara
 * usesCleartextTraffic="false" + networkSecurityConfig com
 * excecao so pra nomes locais (localhost, *.local, *.lan,
 * *.home, *.internal, *.ts.net): e isso que silencia o scanner.
 * Servidor local por IP numerico (Jellyfin/Plex em
 * http://192.168...) nao passa nessa edicao -- limite conhecido,
 * quem precisa disso usa a versao TV normal.
 */
final class NetGuard {
    private NetGuard() {}

    /** Edicao segura: forca HTTPS fora da rede local.
     *  Versoes normais: devolve a URL intacta. */
    static String secure(String url) {
        if (!Edition.SECURE_ONLY) return url;
        if (url == null) return null;
        String u = url.trim();
        if (u.length() < 7 || !u.regionMatches(true, 0, "http://", 0, 7))
            return url;
        String host = hostOf(u.substring(7));
        if (host == null || host.isEmpty() || isLocalHost(host))
            return url;
        return "https://" + u.substring(7);
    }

    /** Capa/imagem: sobe http->https SO em host publico, em
     *  qualquer edicao. Servidor local (Jellyfin/Plex em
     *  http://192.168...) fica como esta -- forcar HTTPS nele
     *  quebrava a capa. */
    static String upgradePublicHttp(String url) {
        if (url == null) return null;
        String u = url.trim();
        if (u.length() < 7 || !u.regionMatches(true, 0, "http://", 0, 7))
            return url;
        String host = hostOf(u.substring(7));
        if (host == null || host.isEmpty() || isLocalHost(host))
            return url;
        return "https://" + u.substring(7);
    }

    /** Abre conexao ja com a regra aplicada. */
    static HttpURLConnection open(String url) throws Exception {
        return (HttpURLConnection) new URL(secure(url)).openConnection();
    }

    /** Extrai o host de "usuario:senha@host:porta/caminho". */
    static String hostOf(String authorityAndPath) {
        String s = authorityAndPath;
        int slash = s.indexOf('/');
        int q = s.indexOf('?');
        int cut = s.length();
        if (slash >= 0) cut = Math.min(cut, slash);
        if (q >= 0) cut = Math.min(cut, q);
        s = s.substring(0, cut);
        int at = s.lastIndexOf('@');
        if (at >= 0) s = s.substring(at + 1);
        if (s.startsWith("[")) { // IPv6 literal
            int end = s.indexOf(']');
            return end > 0 ? s.substring(1, end) : s;
        }
        int colon = s.indexOf(':');
        if (colon >= 0) s = s.substring(0, colon);
        return s;
    }

    static boolean isLocalHost(String host) {
        if (host == null) return false;
        String h = host.trim().toLowerCase(Locale.ROOT);
        if (h.endsWith(".")) h = h.substring(0, h.length() - 1);
        if (h.isEmpty()) return false;
        if (h.equals("localhost") || h.endsWith(".localhost")) return true;
        if (h.endsWith(".local") || h.endsWith(".lan")
                || h.endsWith(".home") || h.endsWith(".internal")
                || h.endsWith(".ts.net")) return true;
        if (h.indexOf(':') >= 0) return isLocalIpv6(h);
        int[] ip = parseIpv4(h);
        if (ip != null) return isLocalIpv4(ip);
        // Nome curto sem ponto (ex.: "meupc", "jellyfin") so resolve
        // dentro da rede local.
        return h.indexOf('.') < 0;
    }

    static int[] parseIpv4(String h) {
        String[] p = h.split("\\.", -1);
        if (p.length != 4) return null;
        int[] ip = new int[4];
        for (int i = 0; i < 4; i++) {
            if (p[i].isEmpty() || p[i].length() > 3) return null;
            for (int j = 0; j < p[i].length(); j++)
                if (!Character.isDigit(p[i].charAt(j))) return null;
            ip[i] = Integer.parseInt(p[i]);
            if (ip[i] > 255) return null;
        }
        return ip;
    }

    static boolean isLocalIpv4(int[] ip) {
        int a = ip[0], b = ip[1];
        if (a == 0 || a == 10 || a == 127) return true;      // esta rede/privado/loopback
        if (a == 169 && b == 254) return true;               // link-local
        if (a == 172 && b >= 16 && b <= 31) return true;     // privado
        if (a == 192 && b == 168) return true;               // privado (casa)
        if (a == 192 && b == 0) return true;                 // reservado IETF
        if (a == 198 && (b == 18 || b == 19)) return true;   // benchmark
        if (a == 100 && b >= 64 && b <= 127) return true;    // CGNAT/Tailscale
        if (a >= 224) return true;                           // multicast/reservado
        return false;
    }

    static boolean isLocalIpv6(String h) {
        String s = h;
        int zone = s.indexOf('%');
        if (zone >= 0) s = s.substring(0, zone);
        if (s.equals("::1") || s.equals("::")) return true;
        // IPv4 mapeado ::ffff:192.168.0.1
        if (s.startsWith("::ffff:")) {
            int[] ip = parseIpv4(s.substring(7));
            if (ip != null) return isLocalIpv4(ip);
        }
        String first = s.split(":", -1)[0];
        if (first.isEmpty()) return false;
        try {
            int v = Integer.parseInt(first, 16);
            if ((v & 0xffc0) == 0xfe80) return true; // fe80::/10 link-local
            if ((v & 0xfe00) == 0xfc00) return true; // fc00::/7 unique local
        } catch (NumberFormatException ignored) {}
        return false;
    }

    // ---------- endurecimento (auditoria 20/12) ----------

    /** Esquema minusculo de uma URL ("http", "https", "file"...). */
    static String schemeOf(String url) {
        if (url == null) return "";
        int i = url.indexOf(':');
        if (i <= 0) return "";
        return url.substring(0, i).trim().toLowerCase(Locale.ROOT);
    }

    /** Fonte remota so pode ser http/https com host de verdade. */
    static boolean isHttpUrl(String url) {
        if (url == null) return false;
        String s = schemeOf(url);
        if (!s.equals("http") && !s.equals("https")) return false;
        try {
            URL u = new URL(url.trim());
            return u.getHost() != null && !u.getHost().isEmpty();
        } catch (Exception e) { return false; }
    }

    static String hostOfUrl(String url) {
        try { return new URL(url).getHost().toLowerCase(Locale.ROOT); }
        catch (Exception e) { return ""; }
    }

    /**
     * IPv4 numerico literal E privado (10/8, 172.16/12,
     * 192.168/16), sem nome, sem zero a esquerda (outros
     * parsers leem octal), sem forma curta/hex. E o formato
     * que o QR de login carrega: qualquer outra coisa e
     * recusada antes de mandar a sessao pra la.
     */
    static boolean isPrivateIpv4Literal(String ip) {
        if (ip == null) return false;
        String s = ip.trim();
        String[] p = s.split("\\.", -1);
        if (p.length != 4) return false;
        int[] v = new int[4];
        for (int i = 0; i < 4; i++) {
            if (p[i].isEmpty() || p[i].length() > 3) return false;
            if (p[i].length() > 1 && p[i].charAt(0) == '0')
                return false;
            for (int j = 0; j < p[i].length(); j++)
                if (!Character.isDigit(p[i].charAt(j))) return false;
            v[i] = Integer.parseInt(p[i]);
            if (v[i] > 255) return false;
        }
        return v[0] == 10
            || (v[0] == 172 && v[1] >= 16 && v[1] <= 31)
            || (v[0] == 192 && v[1] == 168);
    }

    /** Header que carrega credencial: nunca rebaixa nem troca
     *  de host junto. */
    static boolean isSensitiveHeader(String name) {
        if (name == null) return false;
        String n = name.trim().toLowerCase(Locale.ROOT);
        return n.equals("authorization") || n.equals("cookie")
            || n.equals("x-emby-token") || n.equals("x-plex-token")
            || n.equals("x-api-key") || n.equals("api-key")
            || n.equals("x-goog-api-key") || n.equals("x-auth-token");
    }

    static boolean hasSensitiveHeader(Map<String, String> headers) {
        if (headers == null) return false;
        for (String k : headers.keySet())
            if (isSensitiveHeader(k)) return true;
        return false;
    }

    /**
     * Headers vindos de addon/fonte remota: so os que o player
     * precisa pra nao tomar 403 (Referer/Origin/UA/Accept),
     * com teto de quantidade e tamanho e sem quebra de linha.
     * Authorization/Cookie de addon nao entram: credencial da
     * pessoa nunca e montada por fonte de terceiro.
     */
    static Map<String, String> sanitizeAddonHeaders(
            Map<String, String> in) {
        return sanitizeHeaders(in, false);
    }

    /**
     * Headers de stream de TV (proxyHeaders do addon): alem do
     * conjunto acima, Cookie/Authorization que o PROPRIO addon
     * mandou pra stream dele entram -- sem eles o CDN de varios
     * canais responde 403 e nenhum canal abre. Nao e credencial
     * da pessoa (o app nunca monta esses valores) e o destino e
     * a URL que o addon indicou; redirect https->http continua
     * barrado com header sensivel (setSource) e na Segura so
     * https publico toca. Filme/musica seguem no conjunto
     * restrito de sanitizeAddonHeaders.
     */
    static Map<String, String> sanitizeStreamHeaders(
            Map<String, String> in) {
        return sanitizeHeaders(in, true);
    }

    private static Map<String, String> sanitizeHeaders(
            Map<String, String> in, boolean stream) {
        if (in == null || in.isEmpty()) return null;
        Map<String, String> out = null;
        for (Map.Entry<String, String> e : in.entrySet()) {
            if (out != null && out.size() >= 10) break;
            String k = e.getKey() == null ? "" : e.getKey().trim();
            String v = e.getValue() == null ? "" : e.getValue().trim();
            String lk = k.toLowerCase(Locale.ROOT);
            boolean ok = lk.equals("referer") || lk.equals("referrer")
                || lk.equals("origin") || lk.equals("user-agent")
                || lk.equals("accept") || lk.equals("accept-language")
                || (stream && (lk.equals("cookie")
                    || lk.equals("authorization")
                    // X-* proprio do CDN do canal (token de
                    // sessao etc.), menos os que forjam origem.
                    || (lk.matches("x-[a-z0-9]+(-[a-z0-9]+)*")
                        && !lk.startsWith("x-forwarded")
                        && !lk.equals("x-real-ip")
                        && !lk.equals("x-original-url")
                        && !lk.equals("x-rewrite-url")
                        && !lk.equals("x-host"))));
            if (!ok || v.isEmpty()
                    || v.length() > (stream ? 4096 : 1024)) continue;
            boolean bad = false;
            for (int i = 0; i < v.length(); i++) {
                char c = v.charAt(i);
                if (c < 32 || c == 127) { bad = true; break; }
            }
            if (bad) continue;
            if (out == null) out = new HashMap<String, String>();
            out.put(k, v);
        }
        return out;
    }

    /**
     * Abre a conexao seguindo redirect MANUALMENTE com as
     * regras: https -> http com header sensivel (ou corpo de
     * login) e recusado; ao trocar de host, Authorization/
     * Cookie e afins caem. Devolve a conexao ja na resposta
     * final (quem chama le o corpo e desconecta).
     */
    static HttpURLConnection openFollowing(String url, String method,
            Map<String, String> headers, byte[] body,
            String contentType, String userAgent, String accept,
            int connectMs, int readMs) throws IOException {
        return openFollowing(url, method, headers, body,
            contentType, userAgent, accept, connectMs, readMs, null);
    }

    /** Idem, conferindo CADA salto (manifesto do atualizador). */
    static HttpURLConnection openFollowing(String url, String method,
            Map<String, String> headers, byte[] body,
            String contentType, String userAgent, String accept,
            int connectMs, int readMs,
            java.util.function.Predicate<String> urlAllowed)
            throws IOException {
        String current = secure(url);
        String curMethod = method == null ? "GET" : method;
        byte[] curBody = body;
        Map<String, String> curHeaders = headers;
        for (int hop = 0; hop <= 5; hop++) {
            if (!isHttpUrl(current)
                    || (urlAllowed != null
                        && !urlAllowed.test(current)))
                throw new IOException("endereco nao permitido");
            HttpURLConnection c = (HttpURLConnection)
                new URL(current).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(connectMs);
            c.setReadTimeout(readMs);
            c.setRequestMethod(curMethod);
            if (userAgent != null)
                c.setRequestProperty("User-Agent", userAgent);
            if (accept != null)
                c.setRequestProperty("Accept", accept);
            if (curHeaders != null)
                for (Map.Entry<String, String> e
                        : curHeaders.entrySet())
                    if (e.getKey() != null && e.getValue() != null)
                        c.setRequestProperty(e.getKey(), e.getValue());
            if (curBody != null) {
                c.setDoOutput(true);
                if (contentType != null)
                    c.setRequestProperty("Content-Type", contentType);
                OutputStream os = c.getOutputStream();
                os.write(curBody);
                os.close();
            }
            int code = c.getResponseCode();
            boolean redirect = code == 301 || code == 302
                || code == 303 || code == 307 || code == 308;
            if (!redirect) return c;
            String loc = c.getHeaderField("Location");
            // POST/PUT comum nao seguia redirect no automatico;
            // so GET/HEAD e 307/308 (que preservam metodo/corpo).
            boolean follow = curMethod.equals("GET")
                || curMethod.equals("HEAD")
                || code == 307 || code == 308;
            if (!follow || loc == null || loc.isEmpty()) return c;
            String next = secure(new URL(new URL(current), loc)
                .toString());
            c.disconnect();
            if (!isHttpUrl(next))
                throw new IOException("redirect nao permitido");
            boolean downgrade = schemeOf(current).equals("https")
                && schemeOf(next).equals("http");
            if (downgrade && (hasSensitiveHeader(curHeaders)
                    || curBody != null))
                throw new IOException(
                    "redirect rebaixaria conexao segura");
            if (!hostOfUrl(current).equals(hostOfUrl(next))
                    && curHeaders != null) {
                Map<String, String> kept =
                    new HashMap<String, String>();
                for (Map.Entry<String, String> e
                        : curHeaders.entrySet())
                    if (!isSensitiveHeader(e.getKey()))
                        kept.put(e.getKey(), e.getValue());
                curHeaders = kept;
            }
            if (code == 303 && !curMethod.equals("HEAD")) {
                curMethod = "GET";
                curBody = null;
            }
            current = next;
        }
        throw new IOException("redirects demais");
    }
}
