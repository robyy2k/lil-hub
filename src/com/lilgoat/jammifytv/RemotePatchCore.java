package com.lilgoat.jammifytv;

import java.util.LinkedHashMap;
import java.util.Map;

/** Patch remoto seguro: somente configuracao allowlist.
 * Nunca executa codigo/JS baixado. Valores fora da faixa,
 * schema errado, expirado ou fora da versao sao recusados e
 * o chamador mantem ultimo bom ou padroes embutidos. */
final class RemotePatchCore {
    private RemotePatchCore() {}
    static final int SCHEMA = 1;
    static final long MAX_AGE_MS = 30L * 24 * 3600000L;

    static final class Config {
        String patchId = "embutido";
        long issuedAt = 0, expiresAt = 0;
        String minApp = "", maxApp = "";
        boolean killSwitch = false;
        boolean cineEnabled = true, musicEnabled = true;
        boolean liveEnabled = true, connectEnabled = true;
        boolean downloadsEnabled = true;
        int sourceProbeTimeoutMs = 9000;
        int musicBufferSeconds = 30;
        String notice = "";
        String minSupportedVersion = "";
        String recommendedVersion = "";
        Config copy() {
            Config c = new Config();
            c.patchId = patchId; c.issuedAt = issuedAt;
            c.expiresAt = expiresAt; c.minApp = minApp;
            c.maxApp = maxApp; c.killSwitch = killSwitch;
            c.cineEnabled = cineEnabled; c.musicEnabled = musicEnabled;
            c.liveEnabled = liveEnabled;
            c.connectEnabled = connectEnabled;
            c.downloadsEnabled = downloadsEnabled;
            c.sourceProbeTimeoutMs = sourceProbeTimeoutMs;
            c.musicBufferSeconds = musicBufferSeconds;
            c.notice = notice;
            c.minSupportedVersion = minSupportedVersion;
            c.recommendedVersion = recommendedVersion;
            return c;
        }
    }
    static Config defaults() { return new Config(); }
    private static boolean bool(Map<String,Object> m, String k,
            boolean def) {
        Object v = m.get(k);
        return v instanceof Boolean ? (Boolean) v : def;
    }
    private static int bounded(Map<String,Object> m, String k,
            int def, int lo, int hi) {
        Object v = m.get(k);
        if (!(v instanceof Number)) return def;
        long n = ((Number) v).longValue();
        return n < lo || n > hi ? def : (int) n;
    }
    private static String str(Map<String,Object> m, String k) {
        Object v = m.get(k);
        return v instanceof String ? ((String) v).trim() : "";
    }
    private static boolean versionOk(String v) {
        return v.isEmpty() || v.matches("[0-9]+(\\.[0-9]+){0,3}");
    }
    /** Retorna null se invalido; campos desconhecidos ignorados. */
    static Config parse(Map<String,Object> m, String appVersion,
            long nowMs) {
        if (m == null) return null;
        Object schema = m.get("schema");
        if (!(schema instanceof Number)
                || ((Number) schema).intValue() != SCHEMA) return null;
        Config c = defaults();
        c.patchId = DebugCore.safeCode(str(m, "patchId"), "");
        if (c.patchId.isEmpty()) return null;
        Object issued = m.get("issuedAt"), expires = m.get("expiresAt");
        if (!(issued instanceof Number) || !(expires instanceof Number))
            return null;
        c.issuedAt = ((Number) issued).longValue();
        c.expiresAt = ((Number) expires).longValue();
        if (c.issuedAt <= 0 || c.expiresAt <= c.issuedAt
                || c.expiresAt - c.issuedAt > MAX_AGE_MS
                || nowMs > c.expiresAt
                || c.issuedAt > nowMs + 86400000L) return null;
        c.minApp = str(m, "minApp"); c.maxApp = str(m, "maxApp");
        c.minSupportedVersion = str(m, "minSupportedVersion");
        c.recommendedVersion = str(m, "recommendedVersion");
        if (!versionOk(c.minApp) || !versionOk(c.maxApp)
                || !versionOk(c.minSupportedVersion)
                || !versionOk(c.recommendedVersion)) return null;
        if (!c.minApp.isEmpty()
                && UpdateCore.compareVersions(appVersion, c.minApp) < 0)
            return null;
        if (!c.maxApp.isEmpty()
                && UpdateCore.compareVersions(appVersion, c.maxApp) > 0)
            return null;
        c.killSwitch = bool(m, "killSwitch", false);
        if (c.killSwitch) return defaults();
        Map<String,Object> flags = new LinkedHashMap<String,Object>();
        Object rawFlags = m.get("flags");
        if (rawFlags instanceof Map) {
            for (Map.Entry<?,?> e : ((Map<?,?>) rawFlags).entrySet())
                if (e.getKey() instanceof String)
                    flags.put((String) e.getKey(), e.getValue());
        }
        c.cineEnabled = bool(flags, "cineEnabled", true);
        c.musicEnabled = bool(flags, "musicEnabled", true);
        c.liveEnabled = bool(flags, "liveEnabled", true);
        c.connectEnabled = bool(flags, "connectEnabled", true);
        c.downloadsEnabled = bool(flags, "downloadsEnabled", true);
        c.sourceProbeTimeoutMs = bounded(flags,
            "sourceProbeTimeoutMs", 9000, 1000, 15000);
        c.musicBufferSeconds = bounded(flags,
            "musicBufferSeconds", 30, 5, 120);
        c.notice = DiagCore.sanitize(str(m, "notice"));
        if (c.notice.length() > 120)
            c.notice = c.notice.substring(0, 120).trim();
        return c;
    }
    static boolean stillValid(Config c, String appVersion, long nowMs) {
        if (c == null || c.killSwitch) return false;
        if ("embutido".equals(c.patchId)) return true;
        if (nowMs > c.expiresAt) return false;
        if (!c.minApp.isEmpty()
                && UpdateCore.compareVersions(appVersion, c.minApp) < 0)
            return false;
        return c.maxApp.isEmpty()
            || UpdateCore.compareVersions(appVersion, c.maxApp) <= 0;
    }
    /** Rollback: candidato invalido nunca derruba ultimo bom. */
    static Config choose(Config candidate, Config lastGood,
            String appVersion, long nowMs) {
        if (stillValid(candidate, appVersion, nowMs)) return candidate;
        if (stillValid(lastGood, appVersion, nowMs)) return lastGood;
        return defaults();
    }
    static boolean needsSoftUpdate(Config c, String appVersion) {
        return c != null && !c.minSupportedVersion.isEmpty()
            && UpdateCore.compareVersions(appVersion,
                c.minSupportedVersion) < 0;
    }
}
