package com.lilgoat.jammifytv;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import org.json.JSONObject;

/** Busca lil-hub-remote-config.json como asset da Latest do
 * GitHub (mesma fonte do atualizador), confere tamanho e
 * SHA-256 do digest publicado pela API e so entao aplica a
 * allowlist do RemotePatchCore. Sem asset/digest valido,
 * mantem ultimo bom ou padroes. Nunca baixa codigo. */
final class RemotePatch {
    static final String ASSET = "lil-hub-remote-config.json";
    private static final long MAX_BYTES = 65536;
    private static final long REFRESH_MS = 6L * 3600000L;
    private final SharedPreferences prefs;
    private final String appVersion;
    private RemotePatchCore.Config current;
    RemotePatch(Context ctx, String appVersion) {
        prefs = ctx.getSharedPreferences("lilhub", Context.MODE_PRIVATE);
        this.appVersion = appVersion;
        current = loadCached();
    }
    RemotePatchCore.Config config() { return current; }
    private RemotePatchCore.Config loadCached() {
        try {
            String raw = prefs.getString("remote_patch_json", "");
            String digest = prefs.getString("remote_patch_digest", "");
            if (!raw.isEmpty() && digest.equals(
                    DebugCore.sha256(raw))) {
                RemotePatchCore.Config c = RemotePatchCore.parse(
                    toMap(new JSONObject(raw)), appVersion,
                    System.currentTimeMillis());
                if (c != null) return c;
            }
        } catch (Exception ignored) {}
        return RemotePatchCore.defaults();
    }
    /** Fora da UI. true se config nova valida entrou. */
    boolean refresh(boolean force) {
        long now = System.currentTimeMillis();
        if (!force && now - prefs.getLong("remote_patch_at", 0)
                < REFRESH_MS) return false;
        prefs.edit().putLong("remote_patch_at", now).apply();
        try {
            String manifest = getText(UpdateEndpoint.LATEST_URL,
                UpdateCore.MAX_MANIFEST_BYTES);
            if (manifest == null) return false;
            UpdateCore.Manifest m =
                UpdateCore.parseManifest(manifest);
            if (m.draft || m.prerelease) return false;
            UpdateCore.Asset asset = null;
            for (UpdateCore.Asset a : m.assets)
                if (ASSET.equalsIgnoreCase(a.name)) asset = a;
            if (asset == null || asset.size <= 0
                    || asset.size > MAX_BYTES
                    || asset.digest == null
                    || !asset.digest.startsWith("sha256:")
                    || !UpdateCore.allowedUpdateUrl(asset.url))
                return false;
            byte[] bytes = getBytes(asset.url, MAX_BYTES);
            if (bytes == null || bytes.length != asset.size)
                return false;
            String raw = new String(bytes, StandardCharsets.UTF_8);
            if (!DebugCore.sha256(raw).equals(
                    asset.digest.substring(7).toLowerCase()))
                return false;
            RemotePatchCore.Config candidate = RemotePatchCore.parse(
                toMap(new JSONObject(raw)), appVersion, now);
            RemotePatchCore.Config chosen = RemotePatchCore.choose(
                candidate, current, appVersion, now);
            if (candidate == null || chosen != candidate) return false;
            current = candidate;
            prefs.edit().putString("remote_patch_json", raw)
                .putString("remote_patch_digest",
                    DebugCore.sha256(raw)).apply();
            return true;
        } catch (Exception e) { return false; }
    }
    void rollbackToDefaults() {
        current = RemotePatchCore.defaults();
        prefs.edit().remove("remote_patch_json")
            .remove("remote_patch_digest").apply();
    }
    private String getText(String url, long max) throws Exception {
        byte[] b = getBytes(url, max);
        return b == null ? null
            : new String(b, StandardCharsets.UTF_8);
    }
    private byte[] getBytes(String url, long max) throws Exception {
        if (!UpdateCore.allowedUpdateUrl(url)) return null;
        HttpURLConnection c = NetGuard.openFollowing(url, "GET",
            null, null, null, "LilHub-RemotePatch",
            "application/vnd.github+json", 8000, 10000,
            new java.util.function.Predicate<String>() {
                public boolean test(String u) {
                    return UpdateCore.allowedUpdateUrl(u);
                }
            });
        try {
            if (c.getResponseCode() != 200
                    || !UpdateCore.allowedUpdateUrl(
                        c.getURL().toString())) return null;
            InputStream in = c.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192]; int n;
            while ((n = in.read(buf)) > 0) {
                if (out.size() + n > max) return null;
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        } finally { c.disconnect(); }
    }
    static Map<String,Object> toMap(JSONObject o) {
        Map<String,Object> m = new HashMap<String,Object>();
        Iterator<String> keys = o.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            Object v = o.opt(k);
            if (v instanceof JSONObject) v = toMap((JSONObject) v);
            m.put(k, v);
        }
        return m;
    }
}
