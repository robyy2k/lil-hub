package com.lilgoat.jammifytv;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Logica pura do Diagnostico (Ajustes > Diagnostico), sem
 * Android: sanitizacao de qualquer texto que possa ir pra tela,
 * copia ou compartilhamento, e formatacao de tamanhos.
 *
 * Regra: resumo de diagnostico NUNCA carrega token, senha,
 * e-mail, UID, URL (assinada ou nao), IP nem caminho de arquivo
 * do aparelho. Quem monta o resumo ja usa so estados
 * ("logado", "configurado", "Wi-Fi"); o sanitize e a segunda
 * trava, aplicada tambem nos erros de reproducao guardados.
 */
final class DiagCore {
    private DiagCore() {}

    static final int MAX_ERRORS = 8;
    static final int MAX_LINE = 160;

    private static final Pattern URL = Pattern.compile(
        "(?i)\\b[a-z][a-z0-9+.-]{1,15}://[^\\s\"'<>]+");
    private static final Pattern EMAIL = Pattern.compile(
        "(?i)\\b[\\w.+-]+@[\\w-]+(\\.[\\w-]+)+\\b");
    private static final Pattern IPV4 = Pattern.compile(
        "\\b\\d{1,3}(\\.\\d{1,3}){3}(:\\d+)?\\b");
    // Segredo rotulado: token=..., senha: ..., bearer ...
    private static final Pattern LABELED_SECRET = Pattern.compile(
        "(?i)\\b(token|senha|password|passwd|secret|api[_-]?key|"
            + "authorization|cookie|refresh|idtoken|uid|guest[_-]?id)"
            + "\\s*[:=]\\s*[^\\s,;\"']+");
    private static final Pattern BEARER = Pattern.compile(
        "(?i)\\bbearer\\s+[^\\s,;\"']+");
    // Sequencia longa sem espacos (token/assinatura/hash):
    // 24+ caracteres de alfabeto de token, com minuscula e
    // digito/maiuscula misturados, vira mascara. Codigo de erro
    // do Media3 (TUDO_MAIUSCULO_COM_UNDERSCORE) nao casa: ele e
    // informacao util e nao carrega segredo.
    private static final Pattern LONG_TOKEN = Pattern.compile(
        "\\b(?=[A-Za-z0-9_\\-+/=]*[a-z])"
            + "(?=[A-Za-z0-9_\\-+/=]*[0-9A-Z])"
            + "[A-Za-z0-9_\\-+/=]{24,}\\b");
    // Caminho absoluto de arquivo (/data/..., /storage/...).
    private static final Pattern ABS_PATH = Pattern.compile(
        "(?<![\\w:])/(?:[\\w.\\-]+/)+[\\w.\\-]*");

    /** Mascara qualquer dado sensivel de uma linha de texto. */
    static String sanitize(String raw) {
        if (raw == null) return "";
        String s = raw.replaceAll("[\\r\\n\\t]+", " ").trim();
        s = URL.matcher(s).replaceAll("[endereco oculto]");
        s = EMAIL.matcher(s).replaceAll("[e-mail oculto]");
        s = BEARER.matcher(s).replaceAll("Bearer [oculto]");
        s = LABELED_SECRET.matcher(s).replaceAll("$1=[oculto]");
        s = IPV4.matcher(s).replaceAll("[ip oculto]");
        s = ABS_PATH.matcher(s).replaceAll("[caminho oculto]");
        s = LONG_TOKEN.matcher(s).replaceAll("[oculto]");
        s = s.replaceAll(" {2,}", " ").trim();
        if (s.length() > MAX_LINE)
            s = s.substring(0, MAX_LINE).trim();
        return s;
    }

    /**
     * Linha de erro de reproducao guardavel: so quando, tipo de
     * conteudo e codigo do erro. Sem titulo, sem fonte, sem URL.
     * kind: "filme", "musica", "tv" ou "outro" (qualquer outro
     * valor vira "outro" pra nao vazar rotulo livre).
     */
    static String errorLine(String when, String kind, String code) {
        String k = "filme".equals(kind) || "musica".equals(kind)
            || "tv".equals(kind) ? kind : "outro";
        String c = code == null ? "" : code.trim();
        // Codigo do Media3 e identificador curto; qualquer coisa
        // fora disso e descartada em vez de mascarada pela metade.
        if (!c.matches("[A-Za-z0-9_\\-]{1,60}")) c = "erro";
        String w = when == null ? "" : when.trim();
        if (!w.matches("[0-9 :/\\-]{0,20}")) w = "";
        return sanitize((w.isEmpty() ? "" : w + " · ")
            + k + " · " + c);
    }

    /** Mantem os erros mais recentes (novo primeiro), com teto. */
    static List<String> pushError(List<String> current, String line) {
        List<String> out = new ArrayList<String>();
        String clean = sanitize(line);
        if (!clean.isEmpty()) out.add(clean);
        if (current != null)
            for (String e : current) {
                String c = sanitize(e);
                if (!c.isEmpty() && !out.contains(c))
                    out.add(c);
                if (out.size() >= MAX_ERRORS) break;
            }
        while (out.size() > MAX_ERRORS)
            out.remove(out.size() - 1);
        return out;
    }

    /** Tamanho legivel em PT-BR: "0 B", "512 KB", "1,4 GB". */
    static String fmtBytes(long bytes) {
        if (bytes < 0) return "desconhecido";
        if (bytes < 1024) return bytes + " B";
        String[] units = {"KB", "MB", "GB", "TB"};
        double v = bytes;
        int u = -1;
        while (v >= 1024 && u < units.length - 1) {
            v /= 1024; u++;
        }
        String num = v >= 100
            ? String.valueOf(Math.round(v))
            : String.format(java.util.Locale.US, "%.1f", v)
                .replace('.', ',');
        if (num.endsWith(",0"))
            num = num.substring(0, num.length() - 2);
        return num + " " + units[u];
    }

    /**
     * Resumo copiavel/compartilhavel a partir de linhas ja
     * rotuladas ("Rede: Wi-Fi"). Cada linha passa pelo sanitize
     * de novo: mesmo que um chamador monte linha com dado
     * sensivel por engano, ele nao sai do aparelho.
     */
    static String summary(String title, List<String> lines) {
        StringBuilder sb = new StringBuilder();
        sb.append(sanitize(title == null || title.isEmpty()
            ? "Diagnostico do Lil Hub" : title));
        if (lines != null)
            for (String line : lines) {
                String clean = sanitize(line);
                if (!clean.isEmpty())
                    sb.append('\n').append(clean);
            }
        return sb.toString();
    }
}
