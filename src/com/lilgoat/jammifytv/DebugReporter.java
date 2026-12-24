package com.lilgoat.jammifytv;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;

/** Fila local opt-in. Envio somente HTTPS ao broker ja
 * configurado, sem Authorization, cookie, UID ou e-mail.
 * Endpoint /debug/report precisa deploy aprovado do Worker;
 * ate la 404 mantem a fila (nada e perdido nem enviado a
 * outro lugar). */
final class DebugReporter {
    private final SharedPreferences prefs;
    private final String appVersion, platform;
    DebugReporter(Context ctx, String appVersion, String platform) {
        prefs = ctx.getSharedPreferences("lilhub", Context.MODE_PRIVATE);
        this.appVersion = appVersion; this.platform = platform;
    }
    boolean enabled() { return prefs.getBoolean("debug_send_optin", false); }
    void setEnabled(boolean on) {
        prefs.edit().putBoolean("debug_send_optin", on).apply();
        if (!on) clear();
    }
    List<String> queue() {
        List<String> out = new ArrayList<String>();
        try {
            JSONArray a = new JSONArray(
                prefs.getString("debug_queue", "[]"));
            for (int i = 0; i < a.length()
                    && out.size() < DebugCore.MAX_QUEUE; i++) {
                String e = a.optString(i);
                if (!e.isEmpty()) out.add(e);
            }
        } catch (Exception ignored) {}
        return out;
    }
    private void save(List<String> q) {
        JSONArray a = new JSONArray();
        for (String e : q) a.put(e);
        prefs.edit().putString("debug_queue", a.toString()).apply();
    }
    void clear() { prefs.edit().remove("debug_queue").apply(); }
    void enqueue(String kind, String code, String fingerprint) {
        if (!enabled()) return;
        String event = DebugCore.eventJson(kind, code, fingerprint,
            appVersion, platform, System.currentTimeMillis(), 1);
        if (!event.isEmpty()) save(DebugCore.pushQueue(queue(), event));
    }
    void enqueueCrash(Throwable e) {
        enqueue("crash", e == null ? "erro"
            : e.getClass().getSimpleName(),
            DebugCore.stackFingerprint(e));
    }
    /** Retorna quantos sairam. Chamar fora da thread de UI. */
    int flush(String brokerUrl) {
        if (!enabled() || brokerUrl == null) return 0;
        String base = brokerUrl.trim();
        while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
        if (!GoogleFlow.brokerOk(base)) return 0;
        long now = System.currentTimeMillis();
        if (now < prefs.getLong("debug_next_try", 0)) return 0;
        List<String> q = queue();
        int sent = 0;
        while (!q.isEmpty()) {
            String event = q.get(q.size() - 1); // mais antigo
            if (!post(base + "/debug/report", event)) break;
            q.remove(q.size() - 1); sent++; save(q);
        }
        int failures = sent > 0 ? 0
            : prefs.getInt("debug_failures", 0) + 1;
        prefs.edit().putInt("debug_failures", failures)
            .putLong("debug_next_try",
                q.isEmpty() ? 0 : now + DebugCore.backoffMs(failures))
            .apply();
        return sent;
    }
    private boolean post(String url, String json) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(8000); c.setReadTimeout(8000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("User-Agent", "LilHub-Debug");
            byte[] body = json.getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(body.length);
            c.setDoOutput(true);
            OutputStream out = c.getOutputStream();
            out.write(body); out.close();
            int code = c.getResponseCode();
            return code >= 200 && code < 300;
        } catch (Exception e) { return false; }
        finally { if (c != null) c.disconnect(); }
    }
}
