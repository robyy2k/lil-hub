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
 * O servidor guarda no KV DEBUG_KV; sem esse binding ele
 * responde 503 e a fila fica aqui (nada se perde). O toque
 * manual fura a espera entre tentativas e o ultimo codigo
 * HTTP fica guardado pra tela dizer o motivo real. */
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
    /** Ultimo codigo HTTP do envio (0 = sem rede/resposta). */
    int lastStatus() { return prefs.getInt("debug_last_status", 0); }
    /** Retorna quantos sairam. Chamar fora da thread de UI. */
    int flush(String brokerUrl) { return flush(brokerUrl, false); }
    /** force = toque manual: tenta agora, sem esperar o backoff
     * (antes o toque caia na espera de ate 6h e parecia morto). */
    int flush(String brokerUrl, boolean force) {
        if (!enabled() || brokerUrl == null) return 0;
        String base = brokerUrl.trim();
        while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
        if (!GoogleFlow.brokerOk(base)) return 0;
        long now = System.currentTimeMillis();
        if (!force && now < prefs.getLong("debug_next_try", 0))
            return 0;
        List<String> q = queue();
        int sent = 0;
        int status = 0;
        while (!q.isEmpty()) {
            String event = q.get(q.size() - 1); // mais antigo
            status = post(base + "/debug/report", event);
            if (status < 200 || status >= 300) break;
            q.remove(q.size() - 1); sent++; save(q);
        }
        int failures = sent > 0 ? 0
            : prefs.getInt("debug_failures", 0) + 1;
        prefs.edit().putInt("debug_failures", failures)
            .putInt("debug_last_status", q.isEmpty() && sent > 0
                ? 202 : status)
            .putLong("debug_next_try",
                q.isEmpty() ? 0 : now + DebugCore.backoffMs(failures))
            .apply();
        return sent;
    }
    /** Codigo HTTP, ou 0 se nem resposta houve. */
    private int post(String url, String json) {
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
            return c.getResponseCode();
        } catch (Exception e) { return 0; }
        finally { if (c != null) c.disconnect(); }
    }
}
