package com.lilgoat.jammifytv;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;

/** Coleta minima de erros: sem mensagem livre, titulo, URL,
 * conta, aparelho identificavel ou token. Stack vira apenas
 * classe.metodo:linha das classes do app (maximo 12 quadros). */
final class DebugCore {
    private DebugCore() {}
    static final int MAX_QUEUE = 20;
    static final int MAX_EVENT_BYTES = 4096;

    static String safeCode(String raw, String fallback) {
        String s = raw == null ? "" : raw.trim();
        return s.matches("[A-Za-z0-9_.\\-]{1,80}") ? s : fallback;
    }
    static String safeKind(String raw) {
        if ("crash".equals(raw) || "filme".equals(raw)
                || "musica".equals(raw) || "tv".equals(raw)
                || "rede".equals(raw) || "atualizacao".equals(raw))
            return raw;
        return "outro";
    }
    static String stackFingerprint(Throwable e) {
        if (e == null) return "desconhecido";
        StringBuilder sb = new StringBuilder();
        sb.append(safeCode(e.getClass().getName(), "erro"));
        int n = 0;
        for (StackTraceElement f : e.getStackTrace()) {
            String cls = f.getClassName();
            if (!cls.startsWith("com.lilgoat.jammifytv")) continue;
            sb.append('|').append(cls).append('.')
              .append(safeCode(f.getMethodName(), "metodo"))
              .append(':').append(Math.max(0, f.getLineNumber()));
            if (++n >= 12) break;
        }
        return sb.toString();
    }
    static String sha256(String text) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256")
                .digest(text.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) { return ""; }
    }
    static String esc(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"")
            .replace("\n", "\\n").replace("\r", "\\r");
    }
    /** Evento JSON fechado: somente campos allowlist. */
    static String eventJson(String kind, String code, String fingerprint,
            String appVersion, String platform, long atMs, int count) {
        String fp = fingerprint == null ? "" : fingerprint;
        if (fp.length() > 2400) fp = fp.substring(0, 2400);
        // Segunda trava mesmo se chamador errar.
        fp = DiagCore.sanitize(fp.replace('|', ' ')).replace(' ', '|');
        String json = "{\"schema\":1,\"kind\":\"" + safeKind(kind)
            + "\",\"code\":\"" + safeCode(code, "erro")
            + "\",\"fingerprint\":\"" + esc(fp)
            + "\",\"hash\":\"" + sha256(fp)
            + "\",\"appVersion\":\"" + safeCode(appVersion, "?")
            + "\",\"platform\":\"" + safeCode(platform, "android")
            + "\",\"at\":" + Math.max(0, atMs)
            + ",\"count\":" + Math.max(1, Math.min(999, count)) + "}";
        return json.getBytes(StandardCharsets.UTF_8).length
            <= MAX_EVENT_BYTES ? json : "";
    }
    static List<String> pushQueue(List<String> queue, String event) {
        List<String> out = new ArrayList<String>();
        if (event != null && !event.isEmpty()) out.add(event);
        if (queue != null) for (String e : queue) {
            if (e != null && !e.isEmpty() && !out.contains(e)) out.add(e);
            if (out.size() >= MAX_QUEUE) break;
        }
        while (out.size() > MAX_QUEUE) out.remove(out.size() - 1);
        return out;
    }
    static long backoffMs(int failures) {
        int f = Math.max(0, Math.min(8, failures));
        return Math.min(6L * 3600000L, 60000L << f);
    }
}
