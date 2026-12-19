package com.lilgoat.jammifytv;

import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;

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
}
