package com.lilgoat.jammifytv;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Geração de poToken (BotGuard) dentro do app, via WebView oculta.
 * Fluxo público documentado pelo BgUtils (MIT): Create -> roda a VM BotGuard
 * -> GenerateIT (integrity token) -> minter -> mint(identifier).
 * O token de streaming é vinculado ao videoId e vai como &pot= na URL.
 * Sem servidor, sem conta: cada aparelho gera o seu no próprio IP.
 */
public class PoToken {
    private static final String TAG = "LilHub";
    private static final String REQUEST_KEY = "O43z0dpjhgX20SCx4KAo";
    // Chave pública do cliente web do YouTube (constante pública do BgUtils).
    private static final String GOOG_API_KEY = "AIzaSyDyT5W0Jh49F30Pqqtyfdf7pDLFKLJoAnw";
    private static final String UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    private final Activity activity;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebView webView;
    private volatile boolean ready = false;
    private volatile boolean webPaused = false;

    /** Segundo plano so com musica: pausa a WebView oculta
     *  (timers/JS param, RAM/CPU caem no celular fraco) sem
     *  destruir o minter; mint em segundo plano retoma antes
     *  de avaliar, entao a proxima faixa nao quebra. */
    public void pauseWebView() {
        webPaused = true;
        ui.post(new Runnable() { public void run() {
            try { if (webView != null) webView.onPause(); }
            catch (Exception ignored) {}
        }});
    }
    public void resumeWebView() {
        if (!webPaused) return;
        webPaused = false;
        ui.post(new Runnable() { public void run() {
            try { if (webView != null) webView.onResume(); }
            catch (Exception ignored) {}
        }});
    }
    private volatile boolean dead = false;
    private volatile long expiresAtMs = 0;
    private final AtomicLong counter = new AtomicLong();
    private final java.util.Map<String, String[]> pending =
            new java.util.concurrent.ConcurrentHashMap<String, String[]>();
    private final java.util.Map<String, CountDownLatch> latches =
            new java.util.concurrent.ConcurrentHashMap<String, CountDownLatch>();

    public PoToken(Activity activity) { this.activity = activity; }

    /** Pre-aquece BotGuard/minter em segundo plano na abertura:
     *  quando a cascata precisar, o mint nao paga a partida. */
    public void warmUp() {
        Thread th = new Thread(new Runnable() { public void run() {
            synchronized (PoToken.this) {
                try { ensureReady(); } catch (Exception ignored) {}
            }
        }});
        th.setDaemon(true); th.start();
    }

    /** Mint bloqueante (chamar de thread de rede). Retorna null se falhar. */
    public synchronized String mint(String identifier) {
        try {
            resumeWebView();
            if (!ensureReady()) return null;
            String key = identifier + "#" + counter.incrementAndGet();
            CountDownLatch latch = new CountDownLatch(1);
            latches.put(key, latch);
            final String js = "(function(){var k=" + JSONObject.quote(key) + ";" +
                    "try{obtainPoToken(" + u8(identifier.getBytes("UTF-8")) + ")" +
                    ".then(function(t){PoTokenBridge.onMint(k,t.join(','));})" +
                    ".catch(function(e){PoTokenBridge.onMintError(k,''+e);});}" +
                    "catch(e){PoTokenBridge.onMintError(k,''+e);}})()";
            ui.post(new Runnable() { public void run() {
                if (webView != null) webView.evaluateJavascript(js, null);
            }});
            if (!latch.await(15, TimeUnit.SECONDS)) {
                Log.e(TAG, "pot mint timeout");
                dead = true; ready = false;
                return null;
            }
            String[] r = pending.remove(key);
            latches.remove(key);
            if (r == null || r[0] == null) {
                Log.e(TAG, "pot mint erro: " + (r == null ? "?" : r[1]));
                return null;
            }
            String[] parts = r[0].split(",");
            byte[] bytes = new byte[parts.length];
            for (int i = 0; i < parts.length; i++) bytes[i] = (byte) Integer.parseInt(parts[i].trim());
            String token = Base64.encodeToString(bytes, Base64.NO_WRAP)
                    .replace('+', '-').replace('/', '_');
            Log.i(TAG, "pot mint ok len=" + token.length());
            return token;
        } catch (Exception e) {
            Log.e(TAG, "pot mint excecao: " + e);
            return null;
        }
    }

    private boolean ensureReady() {
        if (ready && !dead && System.currentTimeMillis() < expiresAtMs) return true;
        destroy();
        dead = false; ready = false;
        try {
            // 1) Challenge
            String createResp = waaRequest("Create", "[\"" + REQUEST_KEY + "\"]");
            if (createResp == null) { Log.e(TAG, "pot Create falhou"); return false; }
            final String challengeJson = parseChallenge(createResp);
            if (challengeJson == null) { Log.e(TAG, "pot challenge parse falhou"); return false; }

            // 2) WebView oculta + runBotGuard
            final CountDownLatch bgLatch = new CountDownLatch(1);
            final String[] bgResp = new String[1];
            final String[] bgErr = new String[1];
            final String html = readAsset("po_token.html");
            ui.post(new Runnable() { public void run() {
                try {
                    webView = new WebView(activity);
                    webView.getSettings().setJavaScriptEnabled(true);
                    webView.getSettings().setUserAgentString(UA);
                    webView.getSettings().setBlockNetworkLoads(true);
                    webView.getSettings().setMixedContentMode(
                        android.webkit.WebSettings
                            .MIXED_CONTENT_NEVER_ALLOW);
                    // So o HTML embutido roda: sem arquivo local,
                    // sem content provider, sem acesso universal
                    // de file URL, sem DOM storage/banco.
                    webView.getSettings().setAllowFileAccess(false);
                    webView.getSettings().setAllowContentAccess(false);
                    webView.getSettings()
                        .setAllowFileAccessFromFileURLs(false);
                    webView.getSettings()
                        .setAllowUniversalAccessFromFileURLs(false);
                    webView.getSettings().setDomStorageEnabled(false);
                    webView.getSettings().setDatabaseEnabled(false);
                    webView.getSettings().setSavePassword(false);
                    webView.getSettings().setSaveFormData(false);
                    // Nenhuma navegacao: a pagina e a embutida,
                    // qualquer tentativa de sair e recusada.
                    webView.setWebViewClient(
                        new android.webkit.WebViewClient() {
                            public boolean shouldOverrideUrlLoading(
                                    WebView view,
                                    android.webkit
                                        .WebResourceRequest req) {
                                return true;
                            }
                            public boolean shouldOverrideUrlLoading(
                                    WebView view, String url) {
                                return true;
                            }
                        });
                    webView.setVisibility(View.INVISIBLE);
                    webView.setLayoutParams(new FrameLayout.LayoutParams(1, 1));
                    webView.addJavascriptInterface(new Bridge(bgLatch, bgResp, bgErr), "PoTokenBridge");
                    webView.setWebChromeClient(new WebChromeClient() {
                        public boolean onConsoleMessage(ConsoleMessage m) {
                            // Sem log de console: mensagem da VM
                            // pode carregar dado da sessao.
                            return true;
                        }
                    });
                    ViewGroup root = (ViewGroup) activity.findViewById(android.R.id.content);
                    if (root != null) root.addView(webView);
                    String page = html.replace("</script>",
                            "\nPoTokenBridge.onPageReady()</script>");
                    webView.loadDataWithBaseURL("https://www.youtube.com", page,
                            "text/html", "utf-8", null);
                    // guarda challenge p/ onPageReady
                    pendingChallenge = challengeJson;
                } catch (Exception e) {
                    bgErr[0] = "" + e; bgLatch.countDown();
                }
            }});
            if (!bgLatch.await(30, TimeUnit.SECONDS) || bgResp[0] == null) {
                Log.e(TAG, "pot BotGuard falhou: " + bgErr[0]);
                destroy(); return false;
            }

            // 3) GenerateIT
            String itResp = waaRequest("GenerateIT",
                    "[\"" + REQUEST_KEY + "\",\"" + bgResp[0] + "\"]");
            if (itResp == null) { Log.e(TAG, "pot GenerateIT falhou"); destroy(); return false; }
            JSONArray it = new JSONArray(itResp);
            String integrityToken = it.optString(0);
            long ttlSecs = it.optLong(1, 3600);
            if (integrityToken.isEmpty()) { Log.e(TAG, "pot integrity vazio"); destroy(); return false; }
            expiresAtMs = System.currentTimeMillis() + Math.max(60, ttlSecs - 600) * 1000L;

            // 4) Minter
            final CountDownLatch minterLatch = new CountDownLatch(1);
            final String[] minterErr = new String[1];
            minterLatchRef = minterLatch; minterErrRef = minterErr;
            final String js = "createPoTokenMinter(" + u8(b64decode(integrityToken)) + ")" +
                    ".then(function(){PoTokenBridge.onMinterReady();})" +
                    ".catch(function(e){PoTokenBridge.onMinterError(''+e);})";
            ui.post(new Runnable() { public void run() {
                if (webView != null) webView.evaluateJavascript(js, null);
            }});
            if (!minterLatch.await(15, TimeUnit.SECONDS) || minterErr[0] != null) {
                Log.e(TAG, "pot minter falhou: " + minterErr[0]);
                destroy(); return false;
            }
            ready = true;
            Log.i(TAG, "pot pronto, ttl=" + ttlSecs + "s");
            return true;
        } catch (Exception e) {
            Log.e(TAG, "pot ensureReady excecao: " + e);
            destroy();
            return false;
        }
    }

    private volatile String pendingChallenge;
    private volatile CountDownLatch minterLatchRef;
    private volatile String[] minterErrRef;

    public class Bridge {
        private final CountDownLatch bgLatch; private final String[] bgResp, bgErr;
        Bridge(CountDownLatch l, String[] r, String[] e) { bgLatch = l; bgResp = r; bgErr = e; }

        @JavascriptInterface public void onPageReady() {
            final String js = "try{runBotGuard(" + pendingChallenge + ")" +
                    ".then(function(r){PoTokenBridge.onBotGuard(r.botguardResponse);})" +
                    ".catch(function(e){PoTokenBridge.onBotGuardError(''+e+' '+(e.stack||''));});}" +
                    "catch(e){PoTokenBridge.onBotGuardError(''+e);}";
            ui.post(new Runnable() { public void run() {
                if (webView != null) webView.evaluateJavascript(js, null);
            }});
        }
        @JavascriptInterface public void onBotGuard(String resp) { bgResp[0] = resp; bgLatch.countDown(); }
        @JavascriptInterface public void onBotGuardError(String err) { bgErr[0] = err; bgLatch.countDown(); }
        @JavascriptInterface public void onMinterReady() {
            if (minterLatchRef != null) minterLatchRef.countDown();
        }
        @JavascriptInterface public void onMinterError(String err) {
            if (minterErrRef != null) minterErrRef[0] = err;
            if (minterLatchRef != null) minterLatchRef.countDown();
        }
        @JavascriptInterface public void onMint(String key, String csv) {
            pending.put(key, new String[]{csv, null});
            CountDownLatch l = latches.get(key); if (l != null) l.countDown();
        }
        @JavascriptInterface public void onMintError(String key, String err) {
            pending.put(key, new String[]{null, err});
            CountDownLatch l = latches.get(key); if (l != null) l.countDown();
        }
    }

    private void destroy() {
        ready = false; webPaused = false;
        final WebView wv = webView; webView = null;
        if (wv != null) ui.post(new Runnable() { public void run() {
            try {
                ViewGroup p = (ViewGroup) wv.getParent();
                if (p != null) p.removeView(wv);
                wv.loadUrl("about:blank"); wv.destroy();
            } catch (Exception ignored) {}
        }});
    }

    private String waaRequest(String method, String body) {
        String[] bases = {"https://www.youtube.com/api/jnn/v1/",
                          "https://jnn-pa.googleapis.com/$rpc/google.internal.waa.v1.Waa/"};
        for (String base : bases) {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(NetGuard.secure(base + method)).openConnection();
                c.setInstanceFollowRedirects(false);
                c.setRequestMethod("POST");
                c.setConnectTimeout(10000); c.setReadTimeout(15000);
                c.setRequestProperty("Content-Type", "application/json+protobuf");
                c.setRequestProperty("Accept", "application/json");
                c.setRequestProperty("User-Agent", UA);
                c.setRequestProperty("x-goog-api-key", GOOG_API_KEY);
                c.setRequestProperty("x-user-agent", "grpc-web-javascript/0.1");
                c.setDoOutput(true);
                c.getOutputStream().write(body.getBytes("UTF-8"));
                int code = c.getResponseCode();
                InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
                String resp = readAll(in);
                Log.i(TAG, "pot " + method + " " + base + " -> " + code + " len=" + resp.length());
                if (code == 200 && !resp.isEmpty()) return resp;
            } catch (Exception e) {
                Log.e(TAG, "pot " + method + " erro " + base + ": " + e);
            }
        }
        return null;
    }

    /** Parse do challenge (formato array, possivelmente embaralhado). */
    private String parseChallenge(String raw) {
        try {
            JSONArray scrambled = new JSONArray(raw);
            JSONArray data;
            if (scrambled.length() > 1 && scrambled.opt(1) instanceof String) {
                byte[] dec = b64decode(scrambled.optString(1));
                for (int i = 0; i < dec.length; i++) dec[i] = (byte) (dec[i] + 97);
                data = new JSONArray(new String(dec, "UTF-8"));
            } else {
                data = scrambled.optJSONArray(0);
            }
            if (data == null) return null;
            JSONObject out = new JSONObject();
            out.put("messageId", data.optString(0));
            JSONObject interp = new JSONObject();
            interp.put("privateDoNotAccessOrElseSafeScriptWrappedValue",
                    firstString(data.optJSONArray(1)));
            interp.put("privateDoNotAccessOrElseTrustedResourceUrlWrappedValue",
                    firstString(data.optJSONArray(2)));
            out.put("interpreterJavascript", interp);
            out.put("interpreterHash", data.optString(3));
            out.put("program", data.optString(4));
            out.put("globalName", data.optString(5));
            out.put("clientExperimentsStateBlob", data.optString(7));
            Log.i(TAG, "pot challenge global=" + data.optString(5) +
                    " interp=" + (firstString(data.optJSONArray(1)) != null));
            return out.toString();
        } catch (Exception e) {
            Log.e(TAG, "pot parseChallenge: " + e);
            return null;
        }
    }

    private Object firstString(JSONArray a) {
        if (a == null) return JSONObject.NULL;
        for (int i = 0; i < a.length(); i++)
            if (a.opt(i) instanceof String) return a.optString(i);
        return JSONObject.NULL;
    }

    private byte[] b64decode(String s) {
        String m = s.replace('-', '+').replace('_', '/').replace('.', '=');
        int pad = (4 - m.length() % 4) % 4;
        for (int i = 0; i < pad; i++) m += "=";
        return Base64.decode(m, Base64.DEFAULT);
    }

    private String u8(byte[] bytes) {
        StringBuilder sb = new StringBuilder("new Uint8Array([");
        for (int i = 0; i < bytes.length; i++) {
            if (i > 0) sb.append(',');
            sb.append(bytes[i] & 0xFF);
        }
        return sb.append("])").toString();
    }

    private String readAsset(String name) throws Exception {
        InputStream in = activity.getAssets().open(name);
        return readAll(in);
    }

    private String readAll(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192]; int n;
        while ((n = in.read(buf)) > 0) {
            if (out.size() + n > 4 * 1024 * 1024)
                throw new Exception("resposta grande demais");
            out.write(buf, 0, n);
        }
        in.close();
        return new String(out.toByteArray(), "UTF-8");
    }
}
