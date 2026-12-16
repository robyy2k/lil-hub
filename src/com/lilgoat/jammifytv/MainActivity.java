package com.lilgoat.jammifytv;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.Html;
import android.util.LruCache;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import androidx.media3.exoplayer.hls.HlsMediaSource;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.crypto.Cipher;
import javax.crypto.spec.SecretKeySpec;

/** Jammify TV v1 — cliente nativo p/ TV/projetor, fontes públicas diretas, sem conta. */
public class MainActivity extends Activity {
    static final int BG = 0xFF050505, BG2 = 0xFF0B0B0B, CARD = 0xFF171717, CARD2 = 0xFF242424;
    static final int TXT = 0xFFFFFFFF, MUT = 0xFFA7A7A7, GREEN = 0xFF1DB954, RED = 0xFFE50914;
    static final int PINK = 0xFFEC4899, BORDO = 0xFF5B1220;

    float S;
    int s(float v) { return Math.round(v * S); }
    // Celular: mesmo app/funcoes, interface touch. Detectado pela
    // ausencia de leanback (TV/projetor tem) ou tela pequena.
    boolean PHONE = false;
    FrameLayout phoneMiniHost;
    LinearLayout bottomNav;
    final java.util.List<View> bottomNavItems = new ArrayList<>();

    final Handler ui = new Handler(Looper.getMainLooper());
    final ExecutorService net = Executors.newFixedThreadPool(4);
    final LruCache<String, Bitmap> imgCache = new LruCache<String, Bitmap>(8 * 1024 * 1024) {
        protected int sizeOf(String k, Bitmap b) { return b.getByteCount(); }
    };
    SharedPreferences prefs;
    ExoPlayer player;
    PoToken poToken;
    FrameLayout root, content, playerBarHost, overlayHost, miniPlayerHost, searchBarHost;
    FrameLayout loadingHost; View loadingPulse; android.animation.ObjectAnimator loadingAnim;
    int loadingGen = 0;
    LinearLayout sidebar, mainLayout, headerRight;
    Taste taste;
    TextView headerClock, headerDate, headerTagline;
    View searchBarPill, jamHeroFrame, jamFirstPoster;
    View lastContentFocus, focusBeforeOverlay;
    String screen = "home";
    String overlayKind = "";
    final List<Runnable> backStack = new ArrayList<>();

    static class Song {
        String id = "", title = "", artist = "", album = "", albumId = "",
            artistId = "", image = "", enc = "", stream = "", source = "";
        int duration;
        JSONObject toJson() { try { JSONObject o = new JSONObject();
            o.put("id", id); o.put("title", title); o.put("artist", artist); o.put("album", album);
            o.put("albumId", albumId); o.put("artistId", artistId); o.put("image", image);
            o.put("enc", enc); o.put("duration", duration); o.put("source", source == null ? "" : source); return o; } catch (Exception e) { return new JSONObject(); } }
        static Song fromJson(JSONObject o) { Song x = new Song();
            x.id = o.optString("id"); x.title = o.optString("title"); x.artist = o.optString("artist");
            x.album = o.optString("album"); x.albumId = o.optString("albumId"); x.artistId = o.optString("artistId");
            x.image = o.optString("image"); x.enc = o.optString("enc"); x.duration = o.optInt("duration"); x.source = o.optString("source"); return x; }
    }
    static class Item {
        String id = "", title = "", sub = "", image = "", url = "",
            extra = "", extra2 = "", kind2 = "", backdrop = "";
        java.util.Map<String,String> headers; // Referer/UA do canal/fonte
        int seasonHint, episodeHint;
        double rating;
    }

    List<Song> queue = new ArrayList<>();
    int qIndex = -1; boolean shuffle = false; int repeat = 0;
    // Autoplay/radio: fila nao e so o contexto clicado (historico/busca).
    // MODE_RADIO = musica clicada + relacionadas novas; MODE_ORDERED =
    // album/playlist na ordem e relacionadas so depois do fim.
    static final int MODE_RADIO = 0, MODE_ORDERED = 1;
    int queueGen = 0, relatedRound = 0;
    boolean fetchingRelated = false, pendingAdvance = false;
    final List<String> sessionPlayed = new ArrayList<>(); // ids, recente primeiro
    String nowKind = "";
    Item nowItem;
    List<Item> tvChannels = new ArrayList<>(); int tvIndex = -1;
    boolean expandedOpen = false;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences("jammifytv", MODE_PRIVATE);
        installCrashReporter();
        taste = new Taste(prefs);
        android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
        boolean leanback = getPackageManager().hasSystemFeature(
            android.content.pm.PackageManager.FEATURE_LEANBACK);
        PHONE = !leanback || dm.widthPixels / dm.density < 600;
        // TV: desenho em 1920. Celular: desenho em 840 (retrato),
        // usando o menor lado pra paisagem nao estourar a escala.
        S = PHONE ? Math.min(dm.widthPixels, dm.heightPixels) / 840f
                  : dm.widthPixels / 1920f;
        if (S <= 0) S = 1f;
        // Buffer inicial curto: comeca a tocar com ~1s em vez de
        // esperar o padrao do ExoPlayer encher (parte dos 10-15s).
        // Decoder de audio por software (FFmpeg embarcado, LGPL):
        // AC3/EAC3/DTS/TrueHD tocam COM SOM mesmo sem decoder de
        // hardware (HY320), sem depender do PC. Modo ON = hardware
        // primeiro, FFmpeg so quando o aparelho nao decodifica.
        // Ajustes > Player: perfil de buffer e decoder de audio.
        int bufProfile = prefs.getInt("set_buffer", 0);
        int[] bufMs = bufProfile == 2 ? new int[]{30000, 90000, 2500, 5000}
            : bufProfile == 1 ? new int[]{20000, 60000, 1200, 2500}
            : new int[]{12000, 40000, 450, 1200};
        int decMode = prefs.getInt("set_decoder", 0);
        player = new ExoPlayer.Builder(this)
            .setRenderersFactory(new androidx.media3.exoplayer.DefaultRenderersFactory(this)
                .setExtensionRendererMode(decMode == 1
                    ? androidx.media3.exoplayer.DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER
                    : decMode == 2
                    ? androidx.media3.exoplayer.DefaultRenderersFactory.EXTENSION_RENDERER_MODE_OFF
                    : androidx.media3.exoplayer.DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON))
            .setLoadControl(new DefaultLoadControl.Builder()
                .setBufferDurationsMs(bufMs[0], bufMs[1], bufMs[2], bufMs[3])
                .setPrioritizeTimeOverSizeThresholds(true).build())
            .build();
        // Filme dual: a faixa dublada em portugues vem primeiro.
        try {
            int qPref = prefs.getInt("set_quality", 0);
            int maxH = qPref == 1 ? 2160 : qPref == 2 ? 1080 : qPref == 3 ? 720 : Integer.MAX_VALUE;
            player.setTrackSelectionParameters(player.getTrackSelectionParameters()
                .buildUpon().setPreferredAudioLanguages("pt", "por", "pt-BR")
                .setMaxVideoSize(Integer.MAX_VALUE, maxH).build());
        } catch (Exception ignored) {}
        poToken = new PoToken(this);
        player.addListener(new Player.Listener() {
            public void onPlaybackStateChanged(int st) {
                if (st == Player.STATE_BUFFERING && player.getPlayWhenReady()
                        && (nowKind.equals("music") || nowKind.equals("jam"))) showLoading();
                if (st == Player.STATE_READY) hideLoading();
                if (st == Player.STATE_ENDED) hideLoading();
                if (st == Player.STATE_ENDED && nowKind.equals("music")) onSongEnded();
                if (st == Player.STATE_ENDED && nowKind.equals("jam")) jamOnEnded();
                if (st == Player.STATE_READY && nowKind.equals("jam")) {
                    if (jamPendingSeek > 0 && !jamTranscoded) {
                        player.seekTo(jamPendingSeek); jamPendingSeek = 0;
                    }
                    jamCheckAudio();
                }
                refreshPlayerBar();
            }
            public void onIsPlayingChanged(boolean p) {
                if (p) hideLoading();
                if (p && nowKind.equals("music")) {
                    consecFail = 0; bufferingSince = 0;
                    Song x = currentSong();
                    if (playReqAt > 0) {
                        android.util.Log.i("JammifyTV", "tempo ate tocar "
                            + (System.currentTimeMillis() - playReqAt) + "ms fonte=" + curSource);
                        playReqAt = 0;
                    }
                    if (x != null && !curSource.isEmpty()) {
                        prefs.edit().putString("goodsrc_" + x.id, curSource).apply();
                        if (curSource.startsWith("invidious-proxy")) markProxy(true);
                        if (!curCands.isEmpty()) {
                            candCache.put(x.id, new ArrayList<>(curCands));
                            candCacheAt.put(x.id, System.currentTimeMillis());
                        }
                    }
                }
                refreshPlayerBar();
            }
            public void onPlayerError(androidx.media3.common.PlaybackException e) {
                android.util.Log.e("JammifyTV", "player error " + e.getErrorCodeName() + " fonte=" + curSource);
                if (nowKind.equals("music")) onStreamFailed();
                else if (nowKind.equals("jam")) jamOnError();
                else if (nowKind.equals("tv")) {
                    hideLoading();
                    if (tvIndex >= 0 && tvIndex < tvChannels.size())
                        tvMarkDead(tvChannels.get(tvIndex));
                    if (prefs.getBoolean("set_auto_source", true)
                            && tvChannels.size() > 1) {
                        toast("Canal fora do ar, indo pro próximo…");
                        tvZap(1);
                    } else toast("Canal fora do ar agora.");
                }
                else { hideLoading(); toast("Erro ao tocar: " + e.getErrorCodeName()); }
            }
        });
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        // Reformulacao aprovada (grade editorial): cabecalho LIL HUB +
        // relogio/data + navegacao em pilulas no topo, em todas as telas.
        mainLayout = new LinearLayout(this);
        mainLayout.setOrientation(LinearLayout.VERTICAL);
        mainLayout.setBackground(grad(0xFF0A1F12, BG, 0));
        // Altura AUTOMATICA: com altura fixa as pilulas de navegacao
        // eram cortadas (so aparecia o contorno, sem texto).
        mainLayout.addView(buildHeader(), new LinearLayout.LayoutParams(-1, -2));
        // Player EM CIMA (pedido dele, nao embaixo): fica entre o
        // cabecalho e o conteudo, sem cobrir nada; seta pra cima do
        // conteudo chega no play e pra baixo volta pro item onde estava.
        playerBarHost = new FrameLayout(this);
        playerBarHost.setBackgroundColor(0xFF07130C);
        playerBarHost.setClipChildren(true); playerBarHost.setClipToPadding(true);
        playerBarHost.setVisibility(View.GONE);
        mainLayout.addView(playerBarHost, new LinearLayout.LayoutParams(-1, s(118)));
        // Onde ficava a barra do player (menus com mini player no
        // canto) entra a BUSCA daquele menu, larga e obvia.
        searchBarHost = new FrameLayout(this);
        searchBarHost.setBackgroundColor(0xFF07130C);
        searchBarHost.setClipChildren(true); searchBarHost.setClipToPadding(true);
        searchBarHost.setVisibility(View.GONE);
        mainLayout.addView(searchBarHost, new LinearLayout.LayoutParams(-1, s(92)));
        content = new FrameLayout(this);
        content.setBackgroundColor(BG);
        content.setClipChildren(true); content.setClipToPadding(true);
        mainLayout.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
        if (PHONE) {
            // Mini player embaixo (padrao mobile), acima da navegacao.
            phoneMiniHost = new FrameLayout(this);
            phoneMiniHost.setBackgroundColor(BG);
            phoneMiniHost.setVisibility(View.GONE);
            mainLayout.addView(phoneMiniHost, new LinearLayout.LayoutParams(-1, s(150)));
            bottomNav = buildBottomNav();
            mainLayout.addView(bottomNav, new LinearLayout.LayoutParams(-1, s(132)));
            root.setFitsSystemWindows(true);
        }
        root.addView(mainLayout, new FrameLayout.LayoutParams(-1, -1));
        overlayHost = new FrameLayout(this);
        overlayHost.setVisibility(View.GONE);
        root.addView(overlayHost, new FrameLayout.LayoutParams(-1, -1));
        buildLoadingHost();
        setContentView(root);
        root.getViewTreeObserver().addOnGlobalFocusChangeListener(
            new android.view.ViewTreeObserver.OnGlobalFocusChangeListener() {
                public void onGlobalFocusChanged(View oldF, View newF) {
                    if (newF != null && isDescendant(newF, content)) lastContentFocus = newF;
                    if (newF != null) ensureFocusedVisible(newF);
                    if (newF != null && jamControls != null && isDescendant(newF, jamControls))
                        jamLastCtrlFocus = newF;
                    // Busca estilo YouTube TV: descer pros resultados
                    // esconde o teclado (tela cheia pros resultados);
                    // voltar pro campo traz o teclado de volta.
                    if (newF != null && screen.startsWith("search")) {
                        if (searchResults != null && isDescendant(newF, searchResults))
                            hideKeyboard(false);
                        else if (newF == searchField && kbHidden)
                            showKeyboard(false);
                    }
                }
            });
        showHome();
        warmInvidious();
        ui.postDelayed(tick, 1000);
        // Wake-on-LAN: se configurado, acorda o PC do resolvedor ja
        // na abertura (em segundo plano, sem travar a interface).
        // WoL cancelado: app nao acorda PC ao abrir
        showLastCrashIfAny();
    }

    @Override protected void onDestroy() { if (player != null) player.release(); super.onDestroy(); }

    final Runnable tick = new Runnable() { public void run() {
        updateClock();
        boolean playing = player != null && player.isPlaying();
        if (playing && (playerBarHost.getChildCount() > 0
                || (miniPlayerHost != null && miniPlayerHost.getChildCount() > 0)
                || (phoneMiniHost != null && phoneMiniHost.getChildCount() > 0)))
            refreshProgress();
        if (expandedOpen) refreshExpanded();
        // Corte no meio (ex.: teto de 1 MiB numa fonte local):
        // buffering longo com musica ja andando troca de fonte
        // preservando a posicao, sem reiniciar do zero.
        if (nowKind.equals("music") && player != null && player.getPlayWhenReady()
                && player.getPlaybackState() == Player.STATE_BUFFERING
                && player.getCurrentPosition() > 3000) {
            if (bufferingSince == 0) bufferingSince = System.currentTimeMillis();
            else if (System.currentTimeMillis() - bufferingSince > 7000
                    && curCand + 1 < curCands.size()) {
                bufferingSince = 0;
                android.util.Log.i("JammifyTV", "stall 7s, trocando de fonte em "
                    + player.getCurrentPosition() + "ms");
                onStreamFailed();
            }
        } else bufferingSince = 0;
        if (nowKind.equals("jam") && playing && ++jamSaveCounter >= 10) { jamSaveCounter = 0; jamSaveProgress(); }
        ui.postDelayed(this, 1000);
    }};

    GradientDrawable round(int color, float r) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color); g.setCornerRadius(s(r)); return g;
    }
    GradientDrawable roundStroke(int color, float r, int stroke, float w) {
        GradientDrawable g = round(color, r); g.setStroke(s(w), stroke); return g;
    }
    GradientDrawable grad(int c1, int c2, float r) {
        GradientDrawable g = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[]{c1, c2});
        g.setCornerRadius(s(r)); return g;
    }
    TextView tv(String t, float size, int color, boolean bold) {
        TextView v = new TextView(this);
        v.setText(t); v.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, size * S * 1.9f); v.setTextColor(color);
        if (bold) v.setTypeface(Typeface.DEFAULT_BOLD);
        return v;
    }
    void pad(View v, float l, float t, float r, float b) { v.setPadding(s(l), s(t), s(r), s(b)); }
    LinearLayout col() { LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); return l; }
    LinearLayout row() { LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.HORIZONTAL); return l; }
    LinearLayout.LayoutParams lp(int w, int h) { return new LinearLayout.LayoutParams(w, h); }
    LinearLayout.LayoutParams lpM(int w, int h, float l, float t, float r, float b) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(w, h);
        p.setMargins(s(l), s(t), s(r), s(b)); return p;
    }
    void focusable(final View v, final int baseColor, final float radius) {
        if (PHONE) {
            // Touch: sem anel de foco/escala; feedback e o estado
            // pressionado (fundo clareia ao tocar).
            v.setFocusable(false); v.setClickable(true);
            android.graphics.drawable.Drawable preset = v.getBackground();
            android.graphics.drawable.Drawable off = preset != null ? preset
                : round(baseColor, radius);
            int on = baseColor == 0 ? CARD2 : lighten(baseColor);
            android.graphics.drawable.StateListDrawable states =
                new android.graphics.drawable.StateListDrawable();
            states.addState(new int[]{android.R.attr.state_pressed},
                preset != null ? new android.graphics.drawable.LayerDrawable(
                    new android.graphics.drawable.Drawable[]{preset,
                        roundStroke(0x00000000, radius, Color.WHITE, 3)})
                    : round(on, radius));
            states.addState(new int[]{}, off);
            v.setBackground(states);
            return;
        }
        // Foco OBVIO p/ TV a distancia: anel branco grosso + fundo mais
        // claro + escala + elevacao. Transparente vira CARD2 ao focar.
        v.setFocusable(true); v.setClickable(true);
        final android.graphics.drawable.Drawable presetBg = v.getBackground();
        if (presetBg == null) v.setBackground(round(baseColor, radius));
        v.post(new Runnable() { public void run() {
            // Sem clip em NENHUM ancestral: so o pai direto nao bastava
            // e o anel branco de foco saia cortado nas fileiras.
            android.view.ViewParent par = v.getParent();
            while (par instanceof ViewGroup) {
                // Para nos containers de rolagem e nas cascas da tela:
                // desligar o clip ate a raiz fazia o conteudo rolar POR
                // CIMA do cabecalho/player (player atras dos filmes).
                if (par instanceof ScrollView || par instanceof HorizontalScrollView
                        || par == content || par == mainLayout || par == root
                        || par == overlayHost || par == playerBarHost || par == miniPlayerHost
                        || par == searchBarHost || par == jamHeroFrame) break;
                ((ViewGroup) par).setClipChildren(false);
                ((ViewGroup) par).setClipToPadding(false);
                par = par.getParent();
            }
        }});
        final android.graphics.drawable.Drawable bgOff = presetBg != null ? presetBg : round(baseColor, radius);
        int bgOn = baseColor == 0 ? CARD2 : lighten(baseColor);
        final android.graphics.drawable.Drawable bgFoc = presetBg != null
            ? new android.graphics.drawable.LayerDrawable(new android.graphics.drawable.Drawable[]{
                presetBg, roundStroke(0x00000000, radius, Color.WHITE, 5)})
            : roundStroke(bgOn, radius, Color.WHITE, 5);
        v.setBackground(bgOff);
        v.setOnFocusChangeListener(new View.OnFocusChangeListener() {
            public void onFocusChange(View x, boolean f) {
                // NUNCA bringToFront aqui: em LinearLayout ele move o filho
                // pro fim da fila e a tela inteira pula de lugar.
                x.setBackground(f ? bgFoc : bgOff);
                // Escala instantanea, sem animacao: animar a cada foco
                // gerava frames extras e redraw do card inteiro no HY320.
                x.setScaleX(f ? 1.025f : 1f); x.setScaleY(f ? 1.025f : 1f);
            }
        });
    }
    int lighten(int c) {
        if (c == BG || c == BG2) return CARD2;
        int r = Math.min(255, Color.red(c) + 42), g = Math.min(255, Color.green(c) + 42),
            b = Math.min(255, Color.blue(c) + 42);
        return Color.rgb(r, g, b);
    }
    boolean isDescendant(View v, View rootV) {
        View cur = v;
        while (cur != null) { if (cur == rootV) return true;
            android.view.ViewParent par = cur.getParent();
            cur = par instanceof View ? (View) par : null; }
        return false;
    }
    View firstFocusable(View v) {
        if (v == null || v.getVisibility() != View.VISIBLE) return null;
        if (v.isFocusable() && v.isClickable()) return v;
        if (v instanceof ViewGroup) {
            ViewGroup g = (ViewGroup) v;
            for (int i = 0; i < g.getChildCount(); i++) {
                View r = firstFocusable(g.getChildAt(i));
                if (r != null) return r;
            }
        }
        return null;
    }
    void ensureFocusedVisible(final View v) {
        if (PHONE) return;
        // Item focado sempre visivel: rola o ScrollView vertical mais
        // proximo ate ele (episodios, fontes, prateleiras verticais).
        View cur = v;
        ScrollView sv = null;
        while (cur != null) {
            android.view.ViewParent par = cur.getParent();
            if (par instanceof ScrollView) { sv = (ScrollView) par; break; }
            cur = par instanceof View ? (View) par : null;
        }
        if (sv == null) return;
        final ScrollView target = sv;
        ui.post(new Runnable() { public void run() {
            if (!v.isAttachedToWindow() || !v.isFocused()) return;
            int[] loc = new int[2]; v.getLocationOnScreen(loc);
            int[] sloc = new int[2]; target.getLocationOnScreen(sloc);
            int top = loc[1] - sloc[1] + target.getScrollY();
            int viewH = target.getHeight();
            if (top < target.getScrollY() + s(44))
                target.smoothScrollTo(0, Math.max(0, top - s(44)));
            else if (top + v.getHeight() > target.getScrollY() + viewH - s(24))
                target.smoothScrollTo(0, top + v.getHeight() - viewH + s(48));
        }});
    }
    void focusFirstContent() {
        if (PHONE) return;
        ui.post(new Runnable() { public void run() {
            if (overlayHost.getVisibility() == View.VISIBLE) return;
            View f = firstFocusable(content);
            if (f != null) f.requestFocus();
        }});
    }
    boolean isNavActive(String dest) {
        return dest.equals(screen)
            || (dest.equals("music") && (screen.equals("liked")
                || screen.equals("playlists") || screen.equals("mood")
                || screen.equals("recent") || screen.equals("localplaylist")))
            || (dest.equals("search") && screen.equals("search"))
            || (dest.equals("music") && screen.equals("search-music"))
            || (dest.equals("jamflix") && screen.equals("search-cine"))
            || (dest.equals("tv") && screen.equals("search-tv"))
            || (dest.equals("library") && (screen.equals("liked")
                || screen.equals("playlists") || screen.equals("recent")));
    }
    void updateSidebarActive() {
        if (sidebar == null) return;
        for (int i = 0; i < sidebar.getChildCount(); i++) {
            View c = sidebar.getChildAt(i);
            Object tag = c.getTag();
            if (tag instanceof String && c instanceof TextView) {
                boolean active = isNavActive((String) tag);
                TextView tvv = (TextView) c;
                tvv.setTextColor(active ? Color.BLACK : TXT);
                if (!c.isFocused())
                    c.setBackground(roundStroke(active ? GREEN : 0xFF1C1C1C, 40,
                        active ? GREEN : 0xFF3A3A3A, 2));
            }
        }
    }
    void updateClock() {
        if (headerClock == null) return;
        java.util.Calendar c = java.util.Calendar.getInstance();
        headerClock.setText(String.format(Locale.US, "%02d:%02d",
            c.get(java.util.Calendar.HOUR_OF_DAY), c.get(java.util.Calendar.MINUTE)));
        String[] dias = {"domingo","segunda","terça","quarta","quinta","sexta","sábado"};
        String[] meses = {"janeiro","fevereiro","março","abril","maio","junho","julho",
            "agosto","setembro","outubro","novembro","dezembro"};
        headerDate.setText(dias[c.get(java.util.Calendar.DAY_OF_WEEK) - 1] + ", "
            + c.get(java.util.Calendar.DAY_OF_MONTH) + " de "
            + meses[c.get(java.util.Calendar.MONTH)]);
    }
    void toast(String m) { Toast.makeText(this, m, Toast.LENGTH_SHORT).show(); }
    // Animacao de carregamento (pedido dele 16/12): enquanto carrega
    // ou troca de fonte, spinner/pulso no visual Lil Hub em vez de
    // texto tipo "fonte falhou". Falha de fonte e transicao
    // silenciosa; erro so aparece se TODAS as fontes falharem.
    void buildLoadingHost() {
        loadingHost = new FrameLayout(this);
        loadingHost.setVisibility(View.GONE);
        loadingHost.setClickable(false); loadingHost.setFocusable(false);
        LinearLayout pill = row();
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setFocusable(false); pill.setClickable(false);
        pill.setBackground(roundStroke(0xE6161616, 48, 0xFF2E2E2E, 2));
        pad(pill, 30, 20, 36, 20);
        android.widget.ProgressBar spin = new android.widget.ProgressBar(this);
        spin.setIndeterminate(true); spin.setFocusable(false);
        try { spin.setIndeterminateTintList(
            android.content.res.ColorStateList.valueOf(GREEN)); } catch (Exception ignored) {}
        pill.addView(spin, lp(s(54), s(54)));
        loadingPulse = new View(this);
        GradientDrawable dot = new GradientDrawable();
        dot.setShape(GradientDrawable.OVAL); dot.setColor(GREEN);
        loadingPulse.setBackground(dot);
        pill.addView(loadingPulse, lpM(s(16), s(16), 22, 0, 0, 0));
        pill.addView(tv("Carregando", 17, TXT, true), lpM(-2, -2, 14, 0, 0, 0));
        FrameLayout.LayoutParams pp = new FrameLayout.LayoutParams(-2, -2);
        pp.gravity = Gravity.CENTER;
        loadingHost.addView(pill, pp);
        root.addView(loadingHost, new FrameLayout.LayoutParams(-1, -1));
    }
    void showLoading() {
        if (loadingHost == null) return;
        final int gen = ++loadingGen;
        loadingHost.setVisibility(View.VISIBLE);
        loadingHost.bringToFront();
        if (loadingAnim == null && loadingPulse != null) {
            loadingAnim = android.animation.ObjectAnimator.ofFloat(
                loadingPulse, "alpha", 1f, 0.25f);
            loadingAnim.setDuration(550);
            loadingAnim.setRepeatCount(android.animation.ValueAnimator.INFINITE);
            loadingAnim.setRepeatMode(android.animation.ValueAnimator.REVERSE);
        }
        if (loadingAnim != null && !loadingAnim.isRunning()) loadingAnim.start();
        // Trava de seguranca: nunca deixar o spinner preso na tela.
        ui.postDelayed(new Runnable() { public void run() {
            if (gen == loadingGen) hideLoading();
        }}, 45000);
    }
    void hideLoading() {
        loadingGen++;
        if (loadingAnim != null) loadingAnim.cancel();
        if (loadingHost != null) loadingHost.setVisibility(View.GONE);
    }
    String nz(String v) { return v == null ? "" : v; }
    // Se o app fechar por crash, o rastro fica salvo e aparece na
    // proxima abertura + em Ajustes -> Sobre, pra diagnosticar de
    // verdade em vez de chutar. Nao esconde o erro: relanca p/ o
    // sistema encerrar como sempre.
    void installCrashReporter() {
        final Thread.UncaughtExceptionHandler prev =
            Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(
            new Thread.UncaughtExceptionHandler() {
            public void uncaughtException(Thread t, Throwable e) {
                try {
                    java.io.StringWriter sw = new java.io.StringWriter();
                    e.printStackTrace(new java.io.PrintWriter(sw));
                    String trace = sw.toString();
                    if (trace.length() > 6000) trace = trace.substring(0, 6000);
                    getSharedPreferences("jammifytv", MODE_PRIVATE).edit()
                        .putString("last_crash", trace)
                        .putLong("last_crash_at", System.currentTimeMillis())
                        .commit();
                    android.util.Log.e("JammifyTV", "CRASH", e);
                } catch (Throwable ignored) {}
                if (prev != null) prev.uncaughtException(t, e);
            }
        });
    }
    void showLastCrashIfAny() {
        try {
            String c = prefs.getString("last_crash", "");
            if (c == null || c.isEmpty()) return;
            prefs.edit().remove("last_crash")
                .putString("last_crash_saved", c).apply();
            String first = c.split("\n")[0];
            Toast.makeText(this, "O Lil Hub fechou da última vez: " + first
                + " (detalhe em Ajustes → Sobre)", Toast.LENGTH_LONG).show();
        } catch (Throwable ignored) {}
    }
    String appVersionName() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
        catch (Exception e) { return "?"; }
    }
    String clean(String t) {
        if (t == null) return "";
        return Html.fromHtml(t.replace("&quot;", "\"")).toString().trim();
    }
    // Titulo de musica legivel: o YouTube devolve "Artista - Musica
    // [Official Visualizer]" e o card cortava em "Artista - ...".
    // Mostra o NOME DA MUSICA em destaque e o artista embaixo.
    String cleanArtist(String a) {
        if (a == null) return "";
        String x = a.trim();
        x = x.replaceAll("(?i)\\s*-\\s*topic$", "").replaceAll("(?i)vevo$", "").trim();
        x = x.replaceAll("(?i)\\s*official$", "").trim();
        return x;
    }
    String cleanSongTitle(String title, String artist) {
        if (title == null) return "";
        String t = title.trim().replaceAll("^\\\"|\\\"$", "");
        // remove [Official Visualizer], (Official Video), (Lyrics) etc.
        java.util.regex.Matcher m = java.util.regex.Pattern
            .compile("\\[[^\\]]*\\]|\\([^)]*\\)").matcher(t);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            String inner = m.group().toLowerCase(Locale.ROOT);
            boolean junk = inner.contains("official") || inner.contains("visualizer")
                || inner.contains("lyric") || inner.contains("audio") || inner.contains("video")
                || inner.contains("remaster") || inner.contains("explicit")
                || inner.matches(".*\\b(mv|hd|4k|hq)\\b.*");
            m.appendReplacement(sb, junk ? "" : java.util.regex.Matcher.quoteReplacement(m.group()));
        }
        m.appendTail(sb);
        t = sb.toString().replaceAll("\\s+", " ").trim();
        t = t.replaceAll("(?i)\\s*-\\s*(official.*|lyric.*|audio|video)$", "").trim();
        String art = cleanArtist(artist);
        String[] seps = {" - ", " \u2013 ", " \u2014 ", ": "};
        for (String sep : seps) {
            int i = t.indexOf(sep);
            if (i > 0) {
                String pre = t.substring(0, i).trim(), rest = t.substring(i + sep.length()).trim();
                String np = norm(pre), na = norm(art);
                if (!rest.isEmpty() && !na.isEmpty()
                        && (np.equals(na) || na.contains(np) || np.contains(na))) { t = rest; break; }
            }
            int j = t.lastIndexOf(sep);
            if (j > 0 && !art.isEmpty()) {
                String suf = t.substring(j + sep.length()).trim();
                if (norm(suf).equals(norm(art))) { t = t.substring(0, j).trim(); break; }
            }
        }
        return t.isEmpty() ? title.trim() : t;
    }
    String songTitle(Song x) { return x == null ? "" : cleanSongTitle(x.title, x.artist); }
    String songArtist(Song x) {
        if (x == null) return "";
        String a = cleanArtist(x.artist);
        if (!a.isEmpty()) return a;
        String t = x.title == null ? "" : x.title;
        int i = t.indexOf(" - ");
        return i > 0 ? t.substring(0, i).trim() : "";
    }
    String fmtTime(long ms) {
        if (ms < 0) ms = 0; long sec = ms / 1000;
        return String.format(Locale.US, "%d:%02d", sec / 60, sec % 60);
    }

    interface Cb<T> { void ok(T v); }
    String httpGet(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(12000); c.setReadTimeout(20000);
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) JammifyTV/1.0");
        c.setRequestProperty("Accept", "application/json,text/plain,*/*");
        InputStream in = c.getInputStream();
        BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
        StringBuilder sb = new StringBuilder(); String line;
        while ((line = r.readLine()) != null) sb.append(line).append('\n');
        r.close(); return sb.toString();
    }
    String httpReq(String url, String method, java.util.Map<String,String> headers,
                   String body) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000); c.setReadTimeout(15000);
        c.setRequestMethod(method);
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) JammifyTV/1.0");
        c.setRequestProperty("Accept", "application/json,text/plain,*/*");
        if (headers != null) for (Map.Entry<String,String> e : headers.entrySet())
            c.setRequestProperty(e.getKey(), e.getValue());
        if (body != null) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            java.io.OutputStream os = c.getOutputStream();
            os.write(body.getBytes("UTF-8")); os.close();
        }
        InputStream in = c.getResponseCode() >= 400 ? c.getErrorStream() : c.getInputStream();
        if (in == null) return "";
        BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
        StringBuilder sb = new StringBuilder(); String line;
        while ((line = r.readLine()) != null) sb.append(line).append('\n');
        r.close(); return sb.toString();
    }
    void getJson(final String url, final Cb<JSONObject> cb) {
        net.execute(new Runnable() { public void run() {
            try { final JSONObject o = new JSONObject(httpGet(url));
                ui.post(new Runnable() { public void run() { safeCb(cb, o); } });
            } catch (Exception e) { ui.post(new Runnable() { public void run() { safeCb(cb, null); } }); }
        }});
    }
    void safeCb(Cb<JSONObject> cb, JSONObject o) {
        try { cb.ok(o); } catch (Throwable e) {
            android.util.Log.e("JammifyTV", "callback falhou", e);
            toast("Algo falhou ao carregar esta tela. Tente de novo.");
        }
    }
    void safeCbArr(Cb<JSONArray> cb, JSONArray a) {
        try { cb.ok(a); } catch (Throwable e) {
            android.util.Log.e("JammifyTV", "callback falhou", e);
            toast("Algo falhou ao carregar esta tela. Tente de novo.");
        }
    }
    void getJsonArr(final String url, final Cb<JSONArray> cb) {
        net.execute(new Runnable() { public void run() {
            try { final JSONArray a = new JSONArray(httpGet(url));
                ui.post(new Runnable() { public void run() { safeCbArr(cb, a); } });
            } catch (Exception e) { ui.post(new Runnable() { public void run() { safeCbArr(cb, null); } }); }
        }});
    }

    // ---------- Wake-on-LAN (acordar o PC do resolvedor) ----------
    // O PC pode dormir/desligar p/ economizar: com o MAC configurado
    // em Ajustes -> Musica e resolvedor, o app manda o magic packet
    // (broadcast UDP na rede local) ao abrir e ao precisar do
    // resolvedor, e espera o /health responder por ate ~60s, sempre
    // em segundo plano. Fora de casa o broadcast nao atravessa a
    // internet: ai entra o relay opcional (URL de um aparelho sempre
    // ligado na casa, ex. via Tailscale, que dispara o pacote na LAN;
    // script em resolver/wol-relay.py). Nenhum MAC/endereco pessoal
    // vem embutido: tudo fica nas prefs deste aparelho.
    final Object wolLock = new Object();
    boolean wolRunning = false, wolWarnedInvalid = false;
    long wolLastFailAt = 0, wolLastOkAt = 0;

    boolean wolConfigured() {
        return !prefs.getString("wol_mac", "").trim().isEmpty()
            || !prefs.getString("wol_relay_url", "").trim().isEmpty();
    }
    boolean wolAuto() { return prefs.getBoolean("wol_auto", false); } // WoL cancelado 15/12: nao acorda sozinho

    byte[] wolParseMac(String raw) {
        if (raw == null) return null;
        String hex = raw.trim().replaceAll("[:\\-. ]", "");
        if (hex.length() != 12) return null;
        byte[] mac = new byte[6];
        boolean allZero = true, allFf = true;
        for (int i = 0; i < 6; i++) {
            try { mac[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16); }
            catch (Exception e) { return null; }
            if (mac[i] != 0) allZero = false;
            if ((mac[i] & 0xFF) != 0xFF) allFf = false;
        }
        // 00:00:... e FF:FF:... nao sao MAC de placa de rede.
        return (allZero || allFf) ? null : mac;
    }

    // Magic packet: 6x 0xFF + MAC repetido 16x (102 bytes), UDP :9
    // p/ 255.255.255.255 e p/ o broadcast de cada rede local do
    // aparelho (alguns roteadores so entregam o broadcast dirigido).
    boolean wolSendMagicPacket(byte[] mac) {
        byte[] pkt = new byte[102];
        for (int i = 0; i < 6; i++) pkt[i] = (byte) 0xFF;
        for (int i = 0; i < 16; i++) System.arraycopy(mac, 0, pkt, 6 + i * 6, 6);
        java.util.Set<String> targets = new java.util.LinkedHashSet<>();
        targets.add("255.255.255.255");
        try {
            java.util.Enumeration<java.net.NetworkInterface> ifs =
                java.net.NetworkInterface.getNetworkInterfaces();
            while (ifs != null && ifs.hasMoreElements()) {
                java.net.NetworkInterface ni = ifs.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (java.net.InterfaceAddress ia : ni.getInterfaceAddresses()) {
                    java.net.InetAddress b = ia.getBroadcast();
                    if (b != null) targets.add(b.getHostAddress());
                }
            }
        } catch (Exception ignored) {}
        // Alguns Android filtram broadcast com o Wi-Fi "dormindo";
        // o multicast lock mantem a recepcao de broadcast acordada
        // durante o envio (permissao CHANGE_WIFI_MULTICAST_STATE).
        android.net.wifi.WifiManager.MulticastLock lock = null;
        try {
            android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager)
                getApplicationContext().getSystemService(WIFI_SERVICE);
            if (wm != null) {
                lock = wm.createMulticastLock("lilhub-wol");
                lock.setReferenceCounted(false);
                lock.acquire();
            }
        } catch (Exception ignored) {}
        boolean sent = false;
        java.net.DatagramSocket sock = null;
        try {
            sock = new java.net.DatagramSocket();
            sock.setBroadcast(true);
            for (String t : targets) {
                try {
                    sock.send(new java.net.DatagramPacket(pkt, pkt.length,
                        java.net.InetAddress.getByName(t), 9));
                    sent = true;
                } catch (Exception ignored) {}
            }
        } catch (Exception e) {
            android.util.Log.e("JammifyTV", "wol envio: " + e);
        } finally {
            if (sock != null) sock.close();
            try { if (lock != null && lock.isHeld()) lock.release(); }
            catch (Exception ignored) {}
        }
        android.util.Log.i("JammifyTV", "wol magic packet -> " + targets + " ok=" + sent);
        return sent;
    }

    // Relay opcional: GET na URL configurada (o aparelho sempre
    // ligado na casa dispara o pacote na LAN). O token, se houver,
    // vai na propria URL configurada pelo usuario (?token=...).
    boolean wolCallRelay() {
        String url = prefs.getString("wol_relay_url", "").trim();
        if (url.isEmpty()) return false;
        if (!url.startsWith("http://") && !url.startsWith("https://")) url = "http://" + url;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(5000); c.setReadTimeout(5000);
            c.setRequestProperty("User-Agent", "LilHub-WoL/1.0");
            int code = c.getResponseCode();
            android.util.Log.i("JammifyTV", "wol relay -> http " + code);
            return code >= 200 && code < 300;
        } catch (Exception e) {
            android.util.Log.e("JammifyTV", "wol relay: " + e);
            return false;
        } finally { if (c != null) c.disconnect(); }
    }

    boolean wolHealthOk() {
        String base = jamResolverBase();
        if (base.isEmpty()) return false;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + "/health").openConnection();
            c.setConnectTimeout(2500); c.setReadTimeout(2500);
            c.setRequestProperty("User-Agent", "LilHub-WoL/1.0");
            return c.getResponseCode() == 200;
        } catch (Exception e) {
            return false;
        } finally { if (c != null) c.disconnect(); }
    }

    void wolToast(final String m) {
        ui.post(new Runnable() { public void run() { toast(m); } });
    }

    // Sequencia de acordar (thread de fundo, nunca a interface):
    // /health ja responde -> nao faz nada. Senao avisa, manda o
    // pacote (+ relay) em ate 3 rodadas e espera o /health por ate
    // ~60s. Retorna true se o resolvedor respondeu. Sem loop
    // infinito: uma sequencia por vez e, se falhar, so tenta de
    // novo apos 2 min (botao manual ignora a espera).
    boolean wolWakeSequence(boolean force, boolean manual) {
        synchronized (wolLock) {
            if (wolRunning) return false;
            if (!force && wolLastFailAt > 0
                    && System.currentTimeMillis() - wolLastFailAt < 120000) return false;
            wolRunning = true;
        }
        try {
            boolean hasResolver = !jamResolverBase().isEmpty();
            if (hasResolver && wolHealthOk()) {
                synchronized (wolLock) { wolLastOkAt = System.currentTimeMillis(); wolLastFailAt = 0; }
                if (manual) wolToast("O PC já está acordado — resolvedor online");
                return true;
            }
            String macRaw = prefs.getString("wol_mac", "").trim();
            byte[] mac = macRaw.isEmpty() ? null : wolParseMac(macRaw);
            boolean hasRelay = !prefs.getString("wol_relay_url", "").trim().isEmpty();
            if (!macRaw.isEmpty() && mac == null && !hasRelay) {
                if (manual || !wolWarnedInvalid)
                    wolToast("MAC do PC inválido — confira em Ajustes (AA:BB:CC:DD:EE:FF)");
                wolWarnedInvalid = true;
                return false;
            }
            if (mac == null && !hasRelay) {
                if (manual) wolToast("Configure o MAC do PC ou o relay em Ajustes → Música e resolvedor");
                return false;
            }
            wolToast("Acordando o PC…");
            long deadline = System.currentTimeMillis() + 60000;
            long[] roundsAt = {0, 10000, 25000};
            int round = 0;
            boolean sentAny = false;
            while (System.currentTimeMillis() < deadline) {
                long elapsed = 60000 - (deadline - System.currentTimeMillis());
                if (round < roundsAt.length && elapsed >= roundsAt[round]) {
                    if (mac != null) sentAny |= wolSendMagicPacket(mac);
                    if (hasRelay) sentAny |= wolCallRelay();
                    round++;
                    if (!hasResolver) {
                        // Sem resolvedor nao da p/ confirmar: manda as
                        // rodadas rapidas e avisa que foi enviado.
                        if (round >= 2) {
                            wolToast(sentAny ? "Pacote Wake-on-LAN enviado"
                                : "Não consegui enviar o pacote — confira a rede");
                            return sentAny;
                        }
                        try { Thread.sleep(3000); } catch (Exception ignored) {}
                        continue;
                    }
                }
                try { Thread.sleep(3000); } catch (Exception ignored) {}
                if (hasResolver && wolHealthOk()) {
                    synchronized (wolLock) { wolLastOkAt = System.currentTimeMillis(); wolLastFailAt = 0; }
                    wolToast("PC acordou — resolvedor online");
                    return true;
                }
            }
            synchronized (wolLock) { wolLastFailAt = System.currentTimeMillis(); }
            wolToast("PC não acordou — confira cabo/BIOS"
                + (hasRelay ? "" : " (fora de casa precisa do relay)"));
            return false;
        } finally {
            synchronized (wolLock) { wolRunning = false; }
        }
    }

    void wolWakeAsync(final boolean force, final boolean manual) {
        new Thread(new Runnable() { public void run() {
            wolWakeSequence(force, manual);
        }}, "lilhub-wol").start();
    }

    // Ao abrir: so se automatico ligado, WoL e resolvedor
    // configurados (sem resolvedor nao ha /health p/ confirmar).
    void wolMaybeWakeOnOpen() {
        if (!wolAuto() || !wolConfigured() || jamResolverBase().isEmpty()) return;
        wolWakeAsync(false, false);
    }

    // Ao precisar do resolvedor na TV: se ele nao responde, acorda
    // o PC e espera (nesta thread de fundo) p/ a fonte ja sair do
    // PC. Se uma sequencia ja esta rodando (ex.: a da abertura),
    // espera ela terminar em vez de mandar pacote de novo.
    void wolEnsureResolverAwake() {
        if (!wolAuto() || !wolConfigured() || jamResolverBase().isEmpty()) return;
        synchronized (wolLock) {
            if (wolLastOkAt > 0 && System.currentTimeMillis() - wolLastOkAt < 300000) return;
        }
        if (wolHealthOk()) {
            synchronized (wolLock) { wolLastOkAt = System.currentTimeMillis(); }
            return;
        }
        boolean running;
        synchronized (wolLock) { running = wolRunning; }
        if (!running) { wolWakeSequence(false, false); return; }
        long deadline = System.currentTimeMillis() + 65000;
        while (System.currentTimeMillis() < deadline) {
            try { Thread.sleep(2000); } catch (Exception ignored) {}
            if (wolHealthOk()) {
                synchronized (wolLock) { wolLastOkAt = System.currentTimeMillis(); wolLastFailAt = 0; }
                return;
            }
            synchronized (wolLock) { if (!wolRunning) return; }
        }
    }
    // Capas: decodifica ja no tamanho do card (bitmap 500x500 p/ card de
    // 210px era 5x memoria/GPU a toa), cache por faixa de tamanho e sem
    // baixar a mesma capa varias vezes em paralelo.
    final java.util.Map<String, java.util.List<java.lang.ref.WeakReference<ImageView>>> imgWait =
        new java.util.HashMap<>();
    void loadImg(final ImageView iv, final String url, final int targetW) {
        if (url == null || url.isEmpty()) { iv.setImageDrawable(null); return; }
        final String u = url.replace("http://", "https://");
        final int bucket = targetW <= 128 ? 128 : targetW <= 256 ? 256 : targetW <= 512 ? 512 : 1024;
        final String key = u + "@" + bucket;
        Bitmap cached = imgCache.get(key);
        iv.setTag(key);
        if (cached != null) { iv.setImageBitmap(cached); return; }
        synchronized (imgWait) {
            java.util.List<java.lang.ref.WeakReference<ImageView>> w = imgWait.get(key);
            if (w != null) { w.add(new java.lang.ref.WeakReference<ImageView>(iv)); return; }
            w = new ArrayList<>();
            w.add(new java.lang.ref.WeakReference<ImageView>(iv));
            imgWait.put(key, w);
        }
        net.execute(new Runnable() { public void run() {
            Bitmap bmp = null;
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
                c.setConnectTimeout(10000); c.setReadTimeout(15000);
                c.setRequestProperty("User-Agent", "Mozilla/5.0 JammifyTV/1.0");
                byte[] data = readAll(c.getInputStream());
                if (data.length > 12 * 1024 * 1024)
                    throw new Exception("imagem grande demais");
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(data, 0, data.length, o);
                int sample = 1;
                while (o.outWidth / (sample * 2) >= bucket && sample < 32) sample *= 2;
                o.inJustDecodeBounds = false; o.inSampleSize = sample;
                o.inPreferredConfig = Bitmap.Config.RGB_565;
                bmp = BitmapFactory.decodeByteArray(data, 0, data.length, o);
                if (bmp != null && (bmp.getWidth() > bucket
                        || (long) bmp.getWidth() * bmp.getHeight() > 1600000L)) {
                    int w = Math.min(bucket, bmp.getWidth());
                    int h = Math.max(1, bmp.getHeight() * w / bmp.getWidth());
                    if ((long) w * h > 1600000L) {
                        double k = Math.sqrt(1600000.0 / ((double) w * h));
                        w = Math.max(1, (int) (w * k)); h = Math.max(1, (int) (h * k));
                    }
                    Bitmap scaled = Bitmap.createScaledBitmap(bmp, w, h, true);
                    if (scaled != bmp) { bmp.recycle(); bmp = scaled; }
                }
            } catch (Throwable ignored) {}
            final Bitmap fb = bmp;
            if (fb != null) try { imgCache.put(key, fb); } catch (Throwable ignored) {}
            final java.util.List<java.lang.ref.WeakReference<ImageView>> waiters;
            synchronized (imgWait) { waiters = imgWait.remove(key); }
            if (fb != null && waiters != null) ui.post(new Runnable() { public void run() {
                for (java.lang.ref.WeakReference<ImageView> r : waiters) {
                    ImageView v = r.get();
                    if (v != null && key.equals(v.getTag())) v.setImageBitmap(fb);
                }
            }});
        }});
    }
    byte[] readAll(InputStream in) throws Exception {
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[16384]; int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        return bos.toByteArray();
    }
    String enc(String q) { try { return URLEncoder.encode(q, "UTF-8"); } catch (Exception e) { return q; } }
    String img500(String u) { return u == null ? "" : u.replace("150x150", "500x500").replace("50x50", "500x500"); }
    String img300(String u) { return u == null ? "" : u.replace("150x150", "300x300").replace("50x50", "300x300"); }

    String saavn(String call, String params) {
        return "https://www.jiosaavn.com/api.php?__call=" + call +
            "&_format=json&_marker=0&api_version=4&ctx=web6dot0&" + params;
    }
    Song parseSong(JSONObject o) {
        Song x = new Song();
        if (o == null) return x;
        x.id = o.optString("id");
        x.title = clean(o.has("title") ? o.optString("title") : o.optString("song"));
        x.image = o.optString("image");
        JSONObject mi = o.optJSONObject("more_info");
        if (mi != null) {
            x.album = clean(mi.optString("album")); x.albumId = mi.optString("album_id");
            x.enc = mi.optString("encrypted_media_url");
            x.duration = mi.optInt("duration");
            JSONObject am = mi.optJSONObject("artistMap");
            if (am != null) {
                JSONArray pa = am.optJSONArray("primary_artists");
                if (pa != null && pa.length() > 0) {
                    x.artist = clean(pa.optJSONObject(0).optString("name"));
                    x.artistId = pa.optJSONObject(0).optString("id");
                    if (pa.length() > 1) x.artist += ", " + clean(pa.optJSONObject(1).optString("name"));
                }
            }
            if (x.artist == null || x.artist.isEmpty()) x.artist = clean(mi.optString("music"));
        } else {
            x.album = clean(o.optString("album")); x.albumId = o.optString("albumid");
            x.enc = o.optString("encrypted_media_url");
            x.duration = o.optInt("duration");
            x.artist = clean(o.optString("primary_artists"));
            String ids = o.optString("primary_artists_id");
            x.artistId = ids.split(",")[0].trim();
        }
        if (x.artist == null) x.artist = "";
        return x;
    }
    List<Song> parseSongs(JSONArray a) {
        List<Song> out = new ArrayList<>();
        if (a != null) for (int i = 0; i < a.length(); i++) {
            Song x = parseSong(a.optJSONObject(i));
            if (x.enc != null && !x.enc.isEmpty()) out.add(x);
        }
        return out;
    }
    String streamUrl(Song x) {
        if (x.stream != null) return x.stream;
        try {
            Cipher c = Cipher.getInstance("DES/ECB/PKCS5Padding");
            c.init(Cipher.DECRYPT_MODE, new SecretKeySpec("38346591".getBytes("UTF-8"), "DES"));
            byte[] dec = c.doFinal(android.util.Base64.decode(x.enc, android.util.Base64.DEFAULT));
            String u = new String(dec, "UTF-8").replace("_96.mp4", "_320.mp4");
            x.stream = u; return u;
        } catch (Exception e) { return null; }
    }
    static final String[] INVIDIOUS = {"https://yt.chocolatemoo53.com"};
    Song parseYtVideo(JSONObject o) {
        Song x = new Song();
        x.id = o.optString("videoId");
        x.title = clean(o.optString("title"));
        x.artist = clean(o.optString("author"));
        x.artistId = o.optString("authorId");
        x.album = ""; x.albumId = ""; x.enc = ""; x.source = "yt";
        x.duration = o.optInt("lengthSeconds");
        x.image = "https://i.ytimg.com/vi/" + x.id + "/hqdefault.jpg";
        return x;
    }
    List<Song> parseYtVideos(JSONArray a, int n) {
        List<Song> out = new ArrayList<>();
        if (a != null) for (int i = 0; i < a.length() && out.size() < n; i++) {
            JSONObject o = a.optJSONObject(i);
            if (o == null || !"video".equals(o.optString("type"))) continue;
            if (o.optBoolean("liveNow")) continue;
            int dur = o.optInt("lengthSeconds");
            if (dur <= 0 || dur > 900) continue;
            out.add(parseYtVideo(o));
        }
        return out;
    }
    final Map<String, List<Song>> searchCache = new HashMap<>();
    void searchSongs(final String q, final int n, final Cb<List<Song>> cb) { searchSongsTry(q, n, cb, 0); }
    void searchSongsTry(final String q, final int n, final Cb<List<Song>> cb, final int attempt) {
        String key = q.toLowerCase() + "|" + n;
        if (searchCache.containsKey(key)) { cb.ok(searchCache.get(key)); return; }
        getJsonArr(INVIDIOUS[0] + "/api/v1/search?q=" + enc(q) + "&type=video&region=BR&sort_by=relevance",
            new Cb<JSONArray>() {
                public void ok(JSONArray a) {
                    List<Song> songs = parseYtVideos(a, n);
                    if (!songs.isEmpty()) {
                        searchCache.put(q.toLowerCase() + "|" + n, songs);
                        cb.ok(songs); return;
                    }
                    if (attempt < 2) {
                        ui.postDelayed(new Runnable() { public void run() {
                            searchSongsTry(q, n, cb, attempt + 1);
                        }}, 1800);
                        return;
                    }
                    getJson(saavn("search.getResults", "n=" + n + "&p=1&q=" + enc(q)), new Cb<JSONObject>() {
                        public void ok(JSONObject o) {
                            List<Song> out = new ArrayList<>();
                            for (Song x : parseSongs(o == null ? null : o.optJSONArray("results"))) {
                                String t = x.title.toLowerCase();
                                if (t.contains("karaoke") || t.contains("instrumental") || t.contains("8-bit")
                                        || t.contains("16-bit") || t.contains("emulation")
                                        || t.contains("originally performed") || t.contains("backing")) continue;
                                out.add(x);
                            }
                            cb.ok(out);
                        }
                    });
                }
            });
    }
    // ---------- cadeia de fontes (camadas) ----------
    // 1) Extrator local InnerTube (client IOS primeiro: resolve no IP do
    //    aparelho, sem servidor; testado no HY320, formatos 206).
    // 2) Outros clients InnerTube. 3) Invidious público (formatos variados).
    // 4) JioSaavn, só match real da mesma música (sem karaokê/cover).
    // 5) Resolvedor opcional do usuário (Ajustes, vazio por padrão).
    static class Cand { String url, label, ua; Cand(String u, String l) { url = u; label = l; } Cand(String u, String l, String a) { url = u; label = l; ua = a; } }
    List<Cand> curCands = new ArrayList<>();
    int curCand = -1; String curSource = ""; boolean resolving = false;
    int consecFail = 0;
    // Cache de candidatos resolvidos por musica (30 min): voltar/
    // trocar pra uma ja resolvida nao repete a cascata inteira.
    final Map<String, List<Cand>> candCache = new java.util.concurrent.ConcurrentHashMap<>();
    final Map<String, Long> candCacheAt = new java.util.concurrent.ConcurrentHashMap<>();
    final java.util.Set<String> prefetching = java.util.Collections.newSetFromMap(
        new java.util.concurrent.ConcurrentHashMap<String, Boolean>());
    // Play otimista (v1.9.6): proxy provado toca direto, sem sonda
    // no caminho critico; watchdog/cascata seguram se ele falhar.
    long playReqAt = 0, resumePosMs = 0, bufferingSince = 0, lastWarmAt = 0;
    int playGen = 0;
    boolean optimisticTried = false, cascadeTried = false;
    void markProxy(boolean ok) {
        prefs.edit().putLong(ok ? "proxy_ok_at" : "proxy_fail_at",
            System.currentTimeMillis()).apply();
    }
    boolean proxyHealthy() {
        long ok = prefs.getLong("proxy_ok_at", 0), fail = prefs.getLong("proxy_fail_at", 0);
        // Falhou ha pouco e nao voltou a funcionar: volta pro
        // caminho com sonda por 10 min, sem insistir no otimista.
        return !(fail > ok && System.currentTimeMillis() - fail < 10 * 60 * 1000L);
    }
    void warmInvidious() {
        // Pre-conexao: DNS+TLS+keep-alive quentes antes do clique.
        long now = System.currentTimeMillis();
        if (now - lastWarmAt < 60000) return;
        lastWarmAt = now;
        net.execute(new Runnable() { public void run() {
            long t0 = System.currentTimeMillis();
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(
                    INVIDIOUS[0] + "/api/v1/stats").openConnection();
                c.setConnectTimeout(3000); c.setReadTimeout(3000);
                c.setRequestProperty("User-Agent", "Mozilla/5.0 JammifyTV/1.0");
                int code = c.getResponseCode();
                try { readAll(c.getInputStream()); } catch (Exception ignored) {}
                android.util.Log.i("JammifyTV", "warm invidious " + code + " "
                    + (System.currentTimeMillis() - t0) + "ms");
            } catch (Exception e) {
                android.util.Log.i("JammifyTV", "warm invidious falhou " + e);
            }
        }});
    }
    // Sonda leve: 1 KB alem de 1 MiB prova que nao corta no teto,
    // sem baixar a faixa. Timeout curto: fonte morta nao segura.
    boolean probeCand(Cand c) {
        try {
            HttpURLConnection pc = (HttpURLConnection) new URL(c.url).openConnection();
            pc.setConnectTimeout(3000); pc.setReadTimeout(3000);
            pc.setRequestProperty("Range", (c.url.contains("googlevideo") || c.label.startsWith("invidious-proxy")) ? "bytes=1048576-1049599" : "bytes=0-1023");
            if (c.ua != null) pc.setRequestProperty("User-Agent", c.ua);
            int code = pc.getResponseCode();
            pc.disconnect();
            android.util.Log.i("JammifyTV", "sonda " + c.label + " -> " + code);
            return code == 200 || code == 206;
        } catch (Exception e) { return false; }
    }
    void prefetchOne(Song nx) {
        if (nx == null || !"yt".equals(nx.source)) return;
        if (candCache.containsKey(nx.id) || !prefetching.add(nx.id)) return;
        final Song f = nx;
        resolveCandidates(f, new Cb<List<Cand>>() {
            public void ok(List<Cand> c) { prefetching.remove(f.id); }
        });
    }
    void prefetchNext() {
        // Pre-busca as proximas 3 da fila enquanto a atual toca
        // (escalonado, atrasado: nao compete com o inicio da atual
        // nem martela a instancia). A sonda tambem aquece o cache
        // do lado da instancia p/ aquela faixa.
        final int idx = qIndex;
        ui.postDelayed(new Runnable() { public void run() {
            if (qIndex != idx || !nowKind.equals("music")) return;
            if (idx + 1 < queue.size()) prefetchOne(queue.get(idx + 1));
        }}, 2500);
        ui.postDelayed(new Runnable() { public void run() {
            if (qIndex != idx || !nowKind.equals("music")
                    || player == null || !player.isPlaying()) return;
            if (idx + 2 < queue.size()) prefetchOne(queue.get(idx + 2));
            if (idx + 3 < queue.size()) prefetchOne(queue.get(idx + 3));
        }}, 9000);
    }

    void resolveCandidates(final Song x, final Cb<List<Cand>> cb) {
        resolveCandidates(x, cb, false);
    }
    void resolveCandidates(final Song x, final Cb<List<Cand>> cb, final boolean skipFast) {
        // Cache quente: troca/voltar instantaneo.
        List<Cand> hit = candCache.get(x.id);
        Long at = candCacheAt.get(x.id);
        if (hit != null && at != null && System.currentTimeMillis() - at < 30 * 60 * 1000L) {
            cb.ok(new ArrayList<>(hit)); return;
        }
        net.execute(new Runnable() { public void run() {
            final long t0 = System.currentTimeMillis();
            // CAMINHO RAPIDO (v1.9.5): a primaria provada e o proxy
            // Invidious, cuja URL e instantanea (sem chamada). Antes
            // ela so era sondada DEPOIS de montar VISIONOS + poToken
            // (7+ clients) + InnerTube (5) + Saavn + SoundCloud em
            // sequencia = os 10-15s. Agora: sonda 140/251 em
            // paralelo, primeira que passar toca; cascata completa
            // so se o proxy falhar.
            final List<Cand> fast = skipFast ? new ArrayList<Cand>() : invidiousCands(x.id);
            final List<Cand> fastOk = java.util.Collections.synchronizedList(new ArrayList<Cand>());
            final java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(fast.size());
            for (final Cand c : fast) net.execute(new Runnable() { public void run() {
                if (probeCand(c)) fastOk.add(c);
                latch.countDown();
            }});
            // Primeira que passar toca: nao espera a sonda do outro
            // itag terminar (era parte dos 5-8s restantes).
            long fastDeadline = System.currentTimeMillis() + 4000;
            while (fastOk.isEmpty() && latch.getCount() > 0
                    && System.currentTimeMillis() < fastDeadline) {
                try { latch.await(100, java.util.concurrent.TimeUnit.MILLISECONDS); }
                catch (Exception ignored) { break; }
            }
            if (!fastOk.isEmpty()) {
                // 140 primeiro (AAC, compatibilidade), depois o resto
                java.util.Collections.sort(fastOk, new Comparator<Cand>() {
                    public int compare(Cand a, Cand b) { return a.label.compareTo(b.label); } });
                List<Cand> res = new ArrayList<>(fastOk);
                for (Cand c : fast) if (!res.contains(c)) res.add(c);
                candCache.put(x.id, new ArrayList<>(res));
                candCacheAt.put(x.id, System.currentTimeMillis());
                android.util.Log.i("JammifyTV", "resolve rapido " + x.id + " "
                    + (System.currentTimeMillis() - t0) + "ms via " + res.get(0).label);
                ui.post(new Runnable() { public void run() { cb.ok(res); } });
                return;
            }
            android.util.Log.i("JammifyTV", "proxy falhou, cascata completa " + x.id);
            final List<Cand> out = new ArrayList<>();
            // TV/projetor: resolvedor configurado vai PRIMEIRO (e o
            // que destrava de verdade no HY320).
            // Celular (fora de casa, sem PC): cadeia sem resolvedor
            // primeiro; resolvedor e so o ultimo fallback opcional.
            // Cascata em PARALELO (v1.9.5): cada camada numa thread,
            // teto de 12s no conjunto. Sequencial somava timeouts.
            final List<Cand> syncOut = java.util.Collections.synchronizedList(out);
            ExecutorService pool = Executors.newCachedThreadPool();
            List<Runnable> layers = new ArrayList<>();
            layers.add(new Runnable() { public void run() {
                try { syncOut.addAll(visionCands(x.id)); } catch (Exception ignored) {} }});
            layers.add(new Runnable() { public void run() {
                try { syncOut.addAll(innertubePotCands(x.id)); } catch (Exception ignored) {} }});
            layers.add(new Runnable() { public void run() {
                try {
                    String pot = poToken.mint(x.id);
                    if (pot != null) for (Cand c : innertubeCands(x.id))
                        if (c.label.startsWith("local/IOS") || c.label.startsWith("local/ANDROID_VR")) {
                            String sep = c.url.contains("?") ? "&" : "?";
                            syncOut.add(new Cand(c.url + sep + "pot=" + enc(pot),
                                    "pot/" + c.label.substring(6), c.ua));
                        }
                } catch (Exception ignored) {} }});
            layers.add(new Runnable() { public void run() {
                try { syncOut.addAll(innertubeCands(x.id)); } catch (Exception ignored) {} }});
            layers.add(new Runnable() { public void run() {
                try { Cand sv = saavnMatch(x); if (sv != null) syncOut.add(sv); } catch (Exception ignored) {} }});
            layers.add(new Runnable() { public void run() {
                try { Cand sv2 = soundcloudMatch(x); if (sv2 != null) syncOut.add(sv2); } catch (Exception ignored) {} }});
            layers.add(new Runnable() { public void run() {
                try { Cand r2 = resolverCand(x); if (r2 != null) syncOut.add(r2); } catch (Exception ignored) {} }});
            final java.util.concurrent.CountDownLatch done =
                new java.util.concurrent.CountDownLatch(layers.size());
            for (final Runnable r : layers) pool.execute(new Runnable() { public void run() {
                try { r.run(); } finally { done.countDown(); } }});
            try { done.await(12, java.util.concurrent.TimeUnit.SECONDS); } catch (Exception ignored) {}
            pool.shutdownNow();
            syncOut.addAll(invidiousCands(x.id));
            // ANDROID_VR primeiro (IOS resolve mas costuma 403 no play)
            java.util.Collections.sort(out, new java.util.Comparator<Cand>() { public int compare(Cand a, Cand b) {
                int ra = a.label.equals("resolvedor") ? 9 : a.label.startsWith("invidious-proxy") ? -5 : a.label.equals("soundcloud") ? 3 : a.label.equals("jiosaavn") ? 4 : a.label.startsWith("vision/") ? -3 : a.label.startsWith("pot2/") || a.label.startsWith("pot3/") ? -2 : a.label.startsWith("pot/") ? -1 : a.label.startsWith("local/ANDROID_VR") ? 0 : a.label.startsWith("local/") ? 1 : 2;
                int rb = b.label.equals("resolvedor") ? 9 : b.label.startsWith("invidious-proxy") ? -5 : b.label.equals("soundcloud") ? 3 : b.label.equals("jiosaavn") ? 4 : b.label.startsWith("vision/") ? -3 : b.label.startsWith("pot2/") || b.label.startsWith("pot3/") ? -2 : b.label.startsWith("pot/") ? -1 : b.label.startsWith("local/ANDROID_VR") ? 0 : b.label.startsWith("local/") ? 1 : 2;
                return ra - rb; } });
            // fonte que já funcionou nesta música vai primeiro
            String good = prefs.getString("goodsrc_" + x.id, "");
            if (good.equals("resolvedor")) good = "";
            if (!good.isEmpty()) for (int i = 1; i < out.size(); i++)
                if (out.get(i).label.equals(good)) { out.add(0, out.remove(i)); break; }

            // sonda cada candidato no aparelho: só quem responde 200/206 vai pra frente
            java.util.List<Cand> okC = new ArrayList<>(), badC = new ArrayList<>();
            for (Cand c : out) {
                
                if (!okC.isEmpty()) { badC.add(c); continue; }
                if (probeCand(c)) okC.add(c); else badC.add(c);
            }
            if (!okC.isEmpty()) { out.clear(); out.addAll(okC); out.addAll(badC); }
            if (!okC.isEmpty()) {
                candCache.put(x.id, new ArrayList<>(out));
                candCacheAt.put(x.id, System.currentTimeMillis());
            }
            android.util.Log.i("JammifyTV", "candidatos " + x.id + ": " + out.size()
                + " em " + (System.currentTimeMillis() - t0) + "ms");
            ui.post(new Runnable() { public void run() { cb.ok(out); } });
        }});
    }

    JSONObject innertubePlayer(String[] c, String videoId, String visitorData, String pot) {
        try {
            String body = "{\"context\":{\"client\":{\"clientName\":\"" + c[0] +
                "\",\"clientVersion\":\"" + c[1] + "\",\"hl\":\"pt\",\"gl\":\"BR\"" + c[4] +
                (visitorData != null ? ",\"visitorData\":\"" + visitorData + "\"" : "") +
                "}},\"videoId\":\"" + videoId + "\"" +
                (pot != null ? ",\"serviceIntegrityDimensions\":{\"poToken\":\"" + pot + "\"}" : "") +
                ",\"playbackContext\":{\"contentPlaybackContext\":{\"html5Preference\":\"HTML5_PREF_WANTS\"}},\"racyCheckOk\":true,\"contentCheckOk\":true}";
            HttpURLConnection conn = (HttpURLConnection) new URL(
                "https://www.youtube.com/youtubei/v1/player?prettyPrint=false").openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(5000); conn.setReadTimeout(7000);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("User-Agent", c[2]);
            conn.setRequestProperty("X-YouTube-Client-Name", c[3]);
            conn.setRequestProperty("X-YouTube-Client-Version", c[1]);
            conn.setRequestProperty("Origin", "https://www.youtube.com");
            if (visitorData != null) conn.setRequestProperty("X-Goog-Visitor-Id", visitorData);
            conn.setDoOutput(true);
            conn.getOutputStream().write(body.getBytes("UTF-8"));
            int code = conn.getResponseCode();
            String resp = new String(readAll(code < 400 ? conn.getInputStream() : conn.getErrorStream()), "UTF-8");
            return new JSONObject(resp);
        } catch (Exception e) {
            android.util.Log.i("JammifyTV", "innertubePlayer " + c[0] + " erro " + e);
            return null;
        }
    }
    static final String[][] POT_CLIENTS = {
        {"IOS", "20.11.6", "com.google.ios.youtube/20.11.6 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)", "5",
         ",\"deviceMake\":\"Apple\",\"deviceModel\":\"iPhone16,2\",\"osName\":\"iPhone\",\"osVersion\":\"18.3.2.22D82\""},
        {"ANDROID_VR", "1.65.10", "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip", "28",
         ",\"deviceMake\":\"Oculus\",\"deviceModel\":\"Quest 3\",\"osName\":\"Android\",\"osVersion\":\"12L\",\"androidSdkVersion\":32"},
        {"WEB", "2.20251201.01.00", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "1", ""},
        {"MWEB", "2.20251201.01.00", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1", "2", ""},
        {"WEB_REMIX", "1.20251201.01.00", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "67", ""},
        {"TVHTML5", "7.20251201.01.00", "Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0) AppleWebKit/537.36", "7", ""},
        {"ANDROID_MUSIC", "7.27.52", "com.google.android.apps.youtube.music/7.27.52 (Linux; U; Android 14) gzip", "21",
         ",\"androidSdkVersion\":34"}};
    static final String[] VISIONOS = {"VISIONOS", "1.02",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15", "101",
        ",\"deviceMake\":\"Apple\",\"deviceModel\":\"RealityDevice17,1\",\"osName\":\"visionOS\",\"osVersion\":\"26.5.23O471\",\"clientScreen\":\"WATCH\""};
    String cachedVisitorData = null;
    List<Cand> visionCands(String videoId) {
        List<Cand> out = new ArrayList<>();
        if (cachedVisitorData == null) {
            JSONObject first = innertubePlayer(POT_CLIENTS[0], videoId, null, null);
            if (first != null) {
                JSONObject rc = first.optJSONObject("responseContext");
                if (rc != null) cachedVisitorData = rc.optString("visitorData", null);
            }
        }
        JSONObject o = innertubePlayer(VISIONOS, videoId, cachedVisitorData, null);
        if (o == null) return out;
        JSONObject ps = o.optJSONObject("playabilityStatus");
        JSONObject sd = o.optJSONObject("streamingData");
        android.util.Log.i("JammifyTV", "vision status=" + (ps == null ? "?" : ps.optString("status"))
            + " visitor=" + (cachedVisitorData == null ? "null" : "len" + cachedVisitorData.length()));
        if (sd != null) out.addAll(pickAudio(sd.optJSONArray("adaptiveFormats"), "mimeType", "vision/VISIONOS", VISIONOS[2]));
        return out;
    }
    List<Cand> innertubePotCands(String videoId) {
        List<Cand> out = new ArrayList<>();
        // visitorData da sessao (responseContext de um player sem pot)
        String visitorData = null;
        JSONObject first = innertubePlayer(POT_CLIENTS[0], videoId, null, null);
        if (first != null) {
            JSONObject rc = first.optJSONObject("responseContext");
            if (rc != null) visitorData = rc.optString("visitorData", null);
        }
        android.util.Log.i("JammifyTV", "pot2 visitorData=" + (visitorData == null ? "null" : "len" + visitorData.length()));
        String potVisitor = visitorData != null ? poToken.mint(visitorData) : null;
        String potVideo = poToken.mint(videoId);
        android.util.Log.i("JammifyTV", "pot2 potVisitor=" + (potVisitor == null ? "null" : "len" + potVisitor.length())
            + " potVideo=" + (potVideo == null ? "null" : "len" + potVideo.length()));
        if (potVideo == null) return out;
        for (String[] c : POT_CLIENTS) {
            JSONObject o = innertubePlayer(c, videoId, visitorData, potVisitor);
            if (o == null) continue;
            JSONObject sd = o.optJSONObject("streamingData");
            JSONObject ps = o.optJSONObject("playabilityStatus");
            JSONArray fmts = sd == null ? null : sd.optJSONArray("adaptiveFormats");
            int withUrl = 0, withCipher = 0;
            if (fmts != null) for (int i = 0; i < fmts.length(); i++) {
                JSONObject f = fmts.optJSONObject(i); if (f == null) continue;
                if (!f.optString("url").isEmpty()) withUrl++;
                if (!f.optString("signatureCipher").isEmpty()) withCipher++;
            }
            android.util.Log.i("JammifyTV", "pot2 " + c[0] + " status=" + (ps == null ? "?" : ps.optString("status"))
                + " url=" + withUrl + " cipher=" + withCipher);
            if (fmts == null) continue;
            for (Cand cand : pickAudio(fmts, "mimeType", "pot2/" + c[0], c[2])) {
                String sep = cand.url.contains("?") ? "&" : "?";
                out.add(new Cand(cand.url + sep + "pot=" + enc(potVideo), cand.label, cand.ua));
            }
        }
        // variante: pot vinculado ao videoId tambem no pedido do player (IOS)
        JSONObject o3 = innertubePlayer(POT_CLIENTS[0], videoId, visitorData, potVideo);
        if (o3 != null) {
            JSONObject sd = o3.optJSONObject("streamingData");
            JSONObject ps = o3.optJSONObject("playabilityStatus");
            android.util.Log.i("JammifyTV", "pot3 IOS status=" + (ps == null ? "?" : ps.optString("status")));
            if (sd != null) for (Cand cand : pickAudio(sd.optJSONArray("adaptiveFormats"), "mimeType", "pot3/IOS", POT_CLIENTS[0][2])) {
                String sep = cand.url.contains("?") ? "&" : "?";
                out.add(new Cand(cand.url + sep + "pot=" + enc(potVideo), cand.label, cand.ua));
            }
        }
        return out;
    }
    List<Cand> innertubeCands(String videoId) {
        List<Cand> out = new ArrayList<>();
        String[][] clients = {
            {"IOS", "20.11.6", "com.google.ios.youtube/20.11.6 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)", "5",
             ",\"deviceMake\":\"Apple\",\"deviceModel\":\"iPhone16,2\",\"osName\":\"iPhone\",\"osVersion\":\"18.3.2.22D82\""},
            {"ANDROID_VR", "1.65.10", "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip", "28",
             ",\"deviceMake\":\"Oculus\",\"deviceModel\":\"Quest 3\",\"osName\":\"Android\",\"osVersion\":\"12L\",\"androidSdkVersion\":32"},
            {"WEB_EMBEDDED_PLAYER", "2.20250101.00.00", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36", "56", ""},
            {"TVHTML5_SIMPLY_EMBEDDED_PLAYER", "2.0", "Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0) AppleWebKit/537.36", "85", ""},
            {"ANDROID_MUSIC", "7.27.52", "com.google.android.apps.youtube.music/7.27.52 (Linux; U; Android 14) gzip", "21",
             ",\"androidSdkVersion\":34"}};
        for (String[] c : clients) {
            try {
                String body = "{\"context\":{\"client\":{\"clientName\":\"" + c[0] +
                    "\",\"clientVersion\":\"" + c[1] + "\",\"hl\":\"pt\",\"gl\":\"BR\"" + c[4] +
                    "}},\"videoId\":\"" + videoId +
                    "\",\"playbackContext\":{\"contentPlaybackContext\":{\"html5Preference\":\"HTML5_PREF_WANTS\"}},\"racyCheckOk\":true,\"contentCheckOk\":true}";
                HttpURLConnection conn = (HttpURLConnection) new URL(
                    "https://www.youtube.com/youtubei/v1/player?prettyPrint=false").openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(5000); conn.setReadTimeout(7000);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setRequestProperty("User-Agent", c[2]);
                conn.setRequestProperty("X-YouTube-Client-Name", c[3]);
                conn.setRequestProperty("X-YouTube-Client-Version", c[1]);
                conn.setRequestProperty("Origin", "https://www.youtube.com");
                conn.setDoOutput(true);
                conn.getOutputStream().write(body.getBytes("UTF-8"));
                int code = conn.getResponseCode();
                String resp = new String(readAll(code < 400 ? conn.getInputStream() : conn.getErrorStream()), "UTF-8");
                JSONObject o = new JSONObject(resp);
                JSONObject sd = o.optJSONObject("streamingData");
                if (sd == null) {
                    JSONObject ps = o.optJSONObject("playabilityStatus");
                    android.util.Log.i("JammifyTV", "innertube " + c[0] + " " + (ps == null ? "?" : ps.optString("status")));
                    continue;
                }
                List<Cand> got = pickAudio(sd.optJSONArray("adaptiveFormats"), "mimeType", "local/" + c[0], c[2]);
                out.addAll(got);
                // não parar no IOS: ele resolve mas o googlevideo pode dar 403 no play; coletar todos os clients
            } catch (Exception e) {
                android.util.Log.i("JammifyTV", "innertube " + c[0] + " erro " + e.getClass().getSimpleName());
            }
        }
        return out;
    }
    // ordena formatos de áudio: 140 (AAC 128k), 251 (Opus), 139, 250, 249, resto por bitrate
    List<Cand> pickAudio(JSONArray fmts, String typeKey, String label) { return pickAudio(fmts, typeKey, label, null); }
    List<Cand> pickAudio(JSONArray fmts, String typeKey, String label, String ua) {
        List<Cand> out = new ArrayList<>();
        if (fmts == null) return out;
        int aq = prefs == null ? 0 : prefs.getInt("set_audio_quality", 0);
        int[] pref = aq == 2 ? new int[]{251, 140, 250, 139, 249}
            : aq == 1 ? new int[]{140, 139, 251, 250, 249}
            : new int[]{140, 251, 139, 250, 249};
        for (int itag : pref) for (int i = 0; i < fmts.length(); i++) {
            JSONObject f = fmts.optJSONObject(i);
            if (f != null && f.optInt("itag") == itag && f.optString(typeKey).startsWith("audio/")
                    && !f.optString("url").isEmpty())
                out.add(new Cand(f.optString("url"), label + "/" + itag, ua));
        }
        return out;
    }
    List<Cand> invidiousCands(String videoId) {
        // Provado 15/12: proxy local=true da instancia entrega a faixa
        // inteira (2,6 MB medidos, Range 206) sem poToken no aparelho e
        // sem amarrar no IP dele. URL direta googlevideo (local=false)
        // vem estrangulada/cortada: nao usar como primaria.
        List<Cand> out = new ArrayList<>();
        for (String base : INVIDIOUS) {
            int aq2 = prefs == null ? 0 : prefs.getInt("set_audio_quality", 0);
            for (int itag : aq2 == 2 ? new int[]{251, 140} : new int[]{140, 251}) {
                out.add(new Cand(base + "/latest_version?id=" + enc(videoId)
                    + "&itag=" + itag + "&local=true", "invidious-proxy/" + itag));
            }
        }
        return out;
    }
    String scClientId = null;
    String soundcloudClientId() {
        if (scClientId != null) return scClientId;
        scClientId = prefs.getString("sc_client_id", "");
        if (!scClientId.isEmpty()) return scClientId;
        try {
            String home = httpGet("https://soundcloud.com/");
            java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("https://a-v2\\.sndcdn\\.com/assets/[^\"']+\\.js").matcher(home);
            while (m.find()) {
                String js = httpGet(m.group());
                java.util.regex.Matcher c = java.util.regex.Pattern
                    .compile("client_id[:=]\"([A-Za-z0-9]{20,})\"").matcher(js);
                if (c.find()) { scClientId = c.group(1);
                    prefs.edit().putString("sc_client_id", scClientId).apply(); return scClientId; }
            }
        } catch (Exception ignored) {}
        return scClientId = "";
    }
    Cand soundcloudMatch(Song x) {
        // Fallback sem YouTube: uploads nao-oficiais em HLS puro.
        // Oficial costuma ser SNIP (preview 30s) ou HLS criptografado:
        // descartar os dois, exigir duracao e titulo compativeis.
        try {
            String cid = soundcloudClientId(); if (cid.isEmpty()) return null;
            String q = enc(x.title + " " + x.artist);
            JSONObject o = new JSONObject(httpGet(
                "https://api-v2.soundcloud.com/search/tracks?q=" + q + "&client_id=" + cid + "&limit=10"));
            JSONArray col = o.optJSONArray("collection"); if (col == null) return null;
            String wantT = norm(x.title);
            for (int i = 0; i < col.length(); i++) {
                JSONObject t = col.optJSONObject(i); if (t == null) continue;
                if ("SNIP".equals(t.optString("policy"))) continue;
                long dur = t.optLong("duration") / 1000;
                if (x.duration > 0 && dur > 0 && Math.abs(dur - x.duration) > 20) continue;
                String tt = norm(t.optString("title"));
                if (!tt.contains(wantT) && !wantT.contains(tt)) continue;
                if (tt.contains("slowed") || tt.contains("remix") || tt.contains("lyrics")
                        || tt.contains("sped")) continue;
                JSONObject media = t.optJSONObject("media");
                JSONArray tr = media == null ? null : media.optJSONArray("transcodings");
                if (tr == null) continue;
                for (int j = 0; j < tr.length(); j++) {
                    JSONObject tc = tr.optJSONObject(j); if (tc == null) continue;
                    JSONObject fmt = tc.optJSONObject("format");
                    String proto = fmt == null ? "" : fmt.optString("protocol");
                    String preset = tc.optString("preset");
                    if (!"hls".equals(proto) || preset.contains("encrypted")) continue;
                    String u = tc.optString("url");
                    if (u.isEmpty()) continue;
                    JSONObject r = new JSONObject(httpGet(u + (u.contains("?") ? "&" : "?") + "client_id=" + cid));
                    String stream = r.optString("url");
                    if (!stream.isEmpty()) return new Cand(stream, "soundcloud");
                }
            }
        } catch (Exception e) { android.util.Log.i("JammifyTV", "soundcloud: " + e); }
        return null;
    }
    Cand saavnMatch(Song x) {
        try {
            String q = x.title + " " + x.artist;
            JSONObject o = new JSONObject(httpGet(saavn("search.getResults", "n=8&p=1&q=" + enc(q))));
            String wantT = norm(x.title), wantA = norm(x.artist);
            for (Song m : parseSongs(o.optJSONArray("results"))) {
                String t = m.title.toLowerCase();
                if (t.contains("karaoke") || t.contains("instrumental") || t.contains("8-bit")
                        || t.contains("16-bit") || t.contains("emulation") || t.contains("tribute")
                        || t.contains("originally performed") || t.contains("backing")) continue;
                if (x.duration > 0 && m.duration > 0 && Math.abs(m.duration - x.duration) > 25) continue;
                String mt = norm(m.title), ma = norm(m.artist);
                boolean titleOk = mt.contains(wantT) || wantT.contains(mt);
                boolean artistOk = wantA.isEmpty() || ma.contains(wantA.split(" ")[0]) || wantA.contains(ma.split(" ")[0]);
                if (titleOk && artistOk) {
                    String u = streamUrl(m);
                    if (u != null) return new Cand(u, "jiosaavn");
                }
            }
        } catch (Exception ignored) {}
        return null;
    }
    String norm(String t) {
        if (t == null) return "";
        String n = java.text.Normalizer.normalize(t.toLowerCase(), java.text.Normalizer.Form.NFD)
            .replaceAll("[^a-z0-9 ]", " ");
        return n.replaceAll("\\b(official|video|audio|lyrics|feat|ft|remastered|hd|4k)\\b", "")
                .replaceAll(" +", " ").trim();
    }
    Cand resolverCand(Song x) {
        String base = prefs.getString("resolver_url", "").trim();
        if (base.isEmpty()) return null;
        try {
            String u = base + (base.contains("?") ? "&" : "?") + "videoId=" + enc(x.id)
                + "&q=" + enc(x.title + " " + x.artist);
            String resp = httpGet(u).trim();
            if (resp.startsWith("http")) return new Cand(resp.split("\\s")[0], "resolvedor");
            JSONObject o = new JSONObject(resp);
            String url = o.optString("url");
            if (!url.isEmpty()) return new Cand(url, "resolvedor");
        } catch (Exception ignored) {}
        return null;
    }
    void playCandidate() {
        final Song x = currentSong(); if (x == null) return;
        if (curCand < 0 || curCand >= curCands.size()) { onAllSourcesFailed(); return; }
        final Cand c = curCands.get(curCand);
        curSource = c.label; x.stream = c.url;
        android.util.Log.i("JammifyTV", "tocando " + x.title + " via " + c.label + " (" + (curCand + 1) + "/" + curCands.size() + ")"
            + (playReqAt > 0 ? " etapa +" + (System.currentTimeMillis() - playReqAt) + "ms" : ""));
        refreshPlayerBar();
        if (!c.url.contains("googlevideo")) {
            setSource(c.url, c.ua); player.prepare();
            if (resumePosMs > 3000) {
                player.seekTo(resumePosMs);
                android.util.Log.i("JammifyTV", "retomando em " + resumePosMs + "ms na nova fonte");
                resumePosMs = 0;
            }
            player.play();
            // Watchdog do play otimista: fonte que nao comeca em 5s
            // cai pra proxima/cascata, sem esperar timeout do player.
            final int gen = playGen, myC = curCand; final Song sx = x;
            ui.postDelayed(new Runnable() { public void run() {
                if (gen == playGen && currentSong() == sx && curCand == myC
                        && nowKind.equals("music") && player.getPlayWhenReady()
                        && !player.isPlaying() && player.getCurrentPosition() < 500
                        && player.getPlaybackState() != Player.STATE_ENDED) {
                    android.util.Log.i("JammifyTV", "watchdog 5s sem tocar, trocando de fonte");
                    onStreamFailed();
                }
            }}, 5000);
            return;
        }
        // googlevideo da 403 pro Range aberto do ExoPlayer; baixar em
        // pedacos limitados (sonda 206) p/ cache e tocar do arquivo local
        final int myCand = curCand;
        net.execute(new Runnable() { public void run() {
            try {
                java.io.File dir = new java.io.File(getCacheDir(), "audio"); dir.mkdirs();
                final java.io.File f = new java.io.File(dir, x.id + "_" + c.label.replace('/', '_') + ".audio");
                if (!f.exists() || f.length() < 100000) {
                    java.io.File tmp = new java.io.File(dir, f.getName() + ".part");
                    java.io.FileOutputStream out = new java.io.FileOutputStream(tmp);
                    long pos = 0; final long CH = 64 * 1024; String curUrl = c.url; int refreshes = 0;
                    while (true) {
                        HttpURLConnection pc = (HttpURLConnection) new URL(curUrl).openConnection();
                        pc.setConnectTimeout(10000); pc.setReadTimeout(20000);
                        pc.setRequestProperty("Range", "bytes=" + pos + "-" + (pos + CH - 1));
                        if (c.ua != null) pc.setRequestProperty("User-Agent", c.ua);
                        int code = pc.getResponseCode();
                        if ((code == 403 || code == 410) && refreshes < 12) {
                            pc.disconnect(); refreshes++;
                            String fresh = null;
                            try { java.util.List<Cand> pool = c.label.startsWith("vision/") ? visionCands(x.id) : c.label.startsWith("pot") ? innertubePotCands(x.id) : innertubeCands(x.id);
                                for (Cand nc : pool) if (nc.label.equals(c.label)) { fresh = nc.url; break; } } catch (Exception ignored) {}
                            android.util.Log.i("JammifyTV", "renovando URL " + c.label + " pos=" + pos + " tentativa=" + refreshes + " ok=" + (fresh != null));
                            if (fresh != null) { curUrl = fresh; continue; }
                        }
                        if (code != 200 && code != 206) { out.close(); tmp.delete(); throw new Exception("http " + code + " pos=" + pos); }
                        java.io.InputStream in = pc.getInputStream();
                        byte[] buf = new byte[65536]; int n; long got = 0;
                        while ((n = in.read(buf)) > 0) { out.write(buf, 0, n); got += n; }
                        in.close(); pc.disconnect();
                        pos += got;
                        if (got < CH) break;
                    }
                    out.close();
                    if (pos < 100000) { tmp.delete(); throw new Exception("curto " + pos); }
                    tmp.renameTo(f);
                    android.util.Log.i("JammifyTV", "baixado " + x.title + " " + pos + " bytes via " + c.label);
                }
                ui.post(new Runnable() { public void run() {
                    if (currentSong() != x || curCand != myCand) return;
                    setSource(android.net.Uri.fromFile(f).toString(), null);
                    player.prepare();
                    if (resumePosMs > 3000) { player.seekTo(resumePosMs); resumePosMs = 0; }
                    player.play(); refreshPlayerBar();
                }});
            } catch (final Exception e) {
                android.util.Log.e("JammifyTV", "download falhou " + c.label + ": " + e.getMessage());
                ui.post(new Runnable() { public void run() {
                    if (currentSong() == x && curCand == myCand) onStreamFailed();
                }});
            }
        }});
    }
    void onStreamFailed() {
        final Song x = currentSong();
        long pos = player == null ? 0 : player.getCurrentPosition();
        if (pos > 3000) resumePosMs = pos;
        if (curSource.startsWith("invidious-proxy") && pos < 500) markProxy(false);
        curCand++;
        if (x != null && curCand < curCands.size()) {
            showLoading(); // troca de fonte silenciosa, so animacao
            playCandidate();
        } else if (x != null && optimisticTried && !cascadeTried) {
            // Otimista falhou nas duas do proxy: cascata completa
            // de sempre (sem re-sondar o proxy que acabou de falhar).
            cascadeTried = true; resolving = true; refreshPlayerBar();
            android.util.Log.i("JammifyTV", "otimista falhou, cascata completa " + x.id);
            resolveCandidates(x, new Cb<List<Cand>>() {
                public void ok(List<Cand> cands) {
                    resolving = false;
                    if (currentSong() != x) return;
                    List<Cand> rest = new ArrayList<>();
                    for (Cand c : cands)
                        if (!c.label.startsWith("invidious-proxy")) rest.add(c);
                    curCands = rest; curCand = 0;
                    if (rest.isEmpty()) { onAllSourcesFailed(); return; }
                    playCandidate();
                }
            }, true);
        } else onAllSourcesFailed();
    }
    void onAllSourcesFailed() {
        hideLoading();
        Song x = currentSong();
        consecFail++;
        toast("Não consegui tocar \u201C" + (x == null ? "" : songTitle(x)) + "\u201D em nenhuma fonte.");
        if (!queue.isEmpty() && consecFail < 5) {
            toast("Pulando para a próxima…");
            ui.postDelayed(new Runnable() { public void run() { nextSong(true); } }, 900);
        }
        refreshPlayerBar();
    }

    // ---------- navegação ----------
    void setContent(View v, String scr) {
        screen = scr;
        // Frase ao lado do logo so na tela inicial (pedido dele).
        if (headerTagline != null)
            headerTagline.setVisibility(scr.equals("home") ? View.VISIBLE : View.GONE);
        // Home: data/hora no canto direito, como antes. Nos outros
        // menus, o canto e do mini player e o relogio fica no meio.
        if (headerRight != null)
            headerRight.setVisibility(scr.equals("home") ? View.GONE : View.VISIBLE);
        content.removeAllViews();
        content.addView(v, new FrameLayout.LayoutParams(-1, -1));
        updateSidebarActive();
        updateBottomNav();
        // Player completo so na home e na Musica; nos outros menus
        // vira mini player no canto do cabecalho (tela aproveitada).
        refreshPlayerBar();
        updateSearchBar();
        // Entrar na tela ja com foco no conteudo (um passo a menos);
        // esquerda volta pra sidebar.
        focusFirstContent();
    }
    void pushBack(Runnable r) { backStack.add(r); }
    @Override public void onBackPressed() {
        // Voltar NUNCA sai do app de primeira: player -> detalhe ->
        // Jamflix -> home -> confirmacao de saida.
        if (jamPlayerOpen && jamSettingsOpen) { jamCloseSettings(); return; }
        if (jamPlayerOpen) { jamExitPlayer(); return; }
        if (overlayHost.getVisibility() == View.VISIBLE) {
            boolean toDetail = overlayKind.equals("jamSources")
                || overlayKind.equals("jamNoDub") || overlayKind.equals("jamNoSource");
            closeOverlay();
            if (toDetail && jamItem != null) showJamDetail(jamItem);
            return;
        }
        // Na busca com teclado escondido, Voltar traz o teclado antes
        // de sair da tela.
        if (screen.startsWith("search") && kbHidden) { showKeyboard(true); return; }
        if (!backStack.isEmpty()) { backStack.remove(backStack.size() - 1).run(); return; }
        if (!screen.equals("home")) { showHome(); return; }
        confirmExit();
    }
    void confirmExit() {
        FrameLayout fr = new FrameLayout(this);
        fr.setBackgroundColor(0xCC000000);
        LinearLayout modal = col();
        modal.setBackground(round(0xFF181818, 16));
        pad(modal, 44, 36, 44, 36);
        modal.addView(tv("Sair do Lil Hub?", 28, TXT, true));
        LinearLayout actions = row();
        actions.setLayoutParams(lpM(-2, -2, 0, 24, 0, 0));
        TextView stay = tv("Ficar", 18, Color.BLACK, true);
        pad(stay, 40, 15, 40, 15); focusable(stay, TXT, 8);
        stay.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { closeOverlay(); }
        });
        actions.addView(stay);
        TextView exit = tv("Sair", 18, TXT, true);
        pad(exit, 40, 15, 40, 15); focusable(exit, CARD2, 8);
        exit.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { finish(); }
        });
        actions.addView(exit, lpM(-2, -2, 16, 0, 0, 0));
        modal.addView(actions);
        FrameLayout.LayoutParams mp = new FrameLayout.LayoutParams(
            PHONE ? -1 : s(760), -2);
        if (PHONE) mp.setMargins(s(36), 0, s(36), 0);
        mp.gravity = Gravity.CENTER;
        fr.addView(modal, mp);
        overlayKind = "exit";
        showOverlay(fr);
        stay.requestFocus();
    }
    void jamExitPlayer() {
        if (PHONE) setRequestedOrientation(
            android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        jamSaveProgress();
        jamPlayerOpen = false;
        player.pause();
        refreshPlayerBar();
        closeOverlay();
        if (jamItem != null) showJamDetail(jamItem);
        else showJamflix();
    }
    // Armadilha de foco de overlay: com menu/detalhe/fontes/player
    // abertos, NADA atras recebe foco. Era o bug do detalhe de serie:
    // o menu ficava na frente e as setas mexiam nos itens de tras.
    void setBehindFocusBlocked(boolean block) {
        int mode = block ? ViewGroup.FOCUS_BLOCK_DESCENDANTS
                         : ViewGroup.FOCUS_BEFORE_DESCENDANTS;
        if (mainLayout != null) mainLayout.setDescendantFocusability(mode);
        if (playerBarHost != null) playerBarHost.setDescendantFocusability(mode);
    }
    void closeOverlay() {
        if (jamPlayerOpen) { jamSaveProgress(); jamPlayerOpen = false; player.pause(); refreshPlayerBar(); }
        overlayKind = "";
        overlayHost.setVisibility(View.GONE); overlayHost.removeAllViews(); expandedOpen = false;
        if (PHONE) refreshPlayerBar();
        setBehindFocusBlocked(false);
        // Voltar devolve o foco pra onde estava (sem perder a musica).
        ui.post(new Runnable() { public void run() {
            if (focusBeforeOverlay != null && focusBeforeOverlay.isAttachedToWindow())
                focusBeforeOverlay.requestFocus();
            else if (lastContentFocus != null && lastContentFocus.isAttachedToWindow())
                lastContentFocus.requestFocus();
            else focusFirstContent();
        }});
    }
    void showOverlay(View v) {
        if (PHONE && phoneMiniHost != null) {
            phoneMiniHost.removeAllViews();
            phoneMiniHost.setVisibility(View.GONE);
        }
        View cur = getCurrentFocus();
        if (cur != null && !isDescendant(cur, overlayHost)) focusBeforeOverlay = cur;
        overlayHost.removeAllViews();
        overlayHost.addView(v, new FrameLayout.LayoutParams(-1, -1));
        overlayHost.setVisibility(View.VISIBLE);
        setBehindFocusBlocked(true);
        // Foco nasce DENTRO do overlay (quem chama pode refinar depois
        // com requestFocus num item especifico, tambem de dentro).
        ui.post(new Runnable() { public void run() {
            if (overlayHost.getVisibility() != View.VISIBLE) return;
            View f = getCurrentFocus();
            if (f == null || !isDescendant(f, overlayHost)) {
                View first = firstFocusable(overlayHost);
                if (first != null) first.requestFocus();
            }
        }});
    }
    ScrollView scrollPage(LinearLayout inner) {
        ScrollView sv = new ScrollView(this);
        sv.setClipChildren(true); sv.setClipToPadding(true);
        sv.setBackgroundColor(BG);
        sv.setFillViewport(true);
        if (PHONE) inner.setPadding(s(36), s(22), s(36), s(64));
        else inner.setPadding(s(64), s(30), s(64), s(56));
        sv.addView(inner, new ViewGroup.LayoutParams(-1, -2));
        return sv;
    }

    LinearLayout buildHeader() {
        if (PHONE) return buildPhoneHeader();
        LinearLayout head = col();
        head.setBackgroundColor(0xFF07130C); // opaco: conteudo nao vaza por tras
        head.setClipChildren(true); head.setClipToPadding(true);
        pad(head, 64, 14, 64, 6);
        LinearLayout top = row();
        top.setGravity(Gravity.CENTER_VERTICAL);
        // Esquerda: logo (peso 1 pra relogio ficar no meio de verdade)
        LinearLayout left = row();
        left.setGravity(Gravity.CENTER_VERTICAL);
        left.addView(tv("LIL HUB", 30, TXT, true));
        left.addView(tv("\u25cf", 16, GREEN, true), lpM(-2, -2, 6, -8, 0, 0));
        headerTagline = tv("M\u00fasica, cinema e TV num lugar s\u00f3", 14, MUT, false);
        left.addView(headerTagline, lpM(-2, -2, 26, 4, 0, 0));
        top.addView(left, lpM(0, -2, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) left.getLayoutParams()).weight = 1;
        // Meio: data e hora bem minimalistas, numa linha so
        LinearLayout clockRow = row();
        clockRow.setGravity(Gravity.CENTER);
        headerClock = tv("", 21, TXT, true);
        clockRow.addView(headerClock);
        headerDate = tv("", 13, MUT, false);
        clockRow.addView(headerDate, lpM(-2, -2, 14, 5, 0, 0));
        top.addView(clockRow, lpM(-2, -2, 20, 0, 20, 0));
        // Direita (peso 1): mini player mora aqui, onde ficavam
        // hora/data, nos menus que nao sao home/musica.
        LinearLayout right = row(); headerRight = right;
        right.setGravity(Gravity.RIGHT | Gravity.CENTER_VERTICAL);
        miniPlayerHost = new FrameLayout(this);
        miniPlayerHost.setVisibility(View.GONE);
        miniPlayerHost.setClipChildren(false); miniPlayerHost.setClipToPadding(false);
        right.addView(miniPlayerHost, lp(s(640), s(122)));
        top.addView(right, lpM(0, -2, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) right.getLayoutParams()).weight = 1;
        head.addView(top);
        sidebar = row(); // pilulas de navegacao (nome interno legado)
        sidebar.setGravity(Gravity.CENTER_VERTICAL);
        sidebar.setLayoutParams(lpM(-1, -2, 0, 8, 0, 6));
        String[][] items = {
            {"In\u00edcio", "home"}, {"M\u00fasica", "music"}, {"Buscar", "search"},
            {"Lil Cine", "jamflix"}, {"TV ao vivo", "tv"},
            {"Comunidade", "community"}, {"Biblioteca", "library"},
            {"R\u00e1dio", "radio"}, {"Ajustes", "settings"}};
        for (final String[] it : items) sidebar.addView(sideItem(it[0], it[1]));
        head.addView(sidebar);
        updateClock();
        return head;
    }
    // ---------- celular: cabecalho compacto + navegacao inferior ----------
    LinearLayout buildPhoneHeader() {
        LinearLayout head = col();
        head.setBackgroundColor(0xFF07130C);
        pad(head, 36, 20, 36, 14);
        LinearLayout top = row();
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.addView(tv("LIL HUB", 27, TXT, true));
        top.addView(tv("\u25cf", 14, GREEN, true), lpM(-2, -2, 6, -8, 0, 0));
        headerTagline = tv("", 1, MUT, false);
        headerTagline.setVisibility(View.GONE);
        LinearLayout spacer = col();
        top.addView(spacer, lpM(0, 1, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) spacer.getLayoutParams()).weight = 1;
        TextView searchBtn = tv("\u2315", 26, TXT, true);
        searchBtn.setGravity(Gravity.CENTER);
        pad(searchBtn, 22, 8, 22, 8);
        focusable(searchBtn, 0xFF1C1C1C, 40);
        searchBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { go("search"); } });
        top.addView(searchBtn);
        TextView setBtn = tv("\u2699", 24, TXT, true);
        setBtn.setGravity(Gravity.CENTER);
        pad(setBtn, 22, 8, 22, 8);
        focusable(setBtn, 0xFF1C1C1C, 40);
        setBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { go("settings"); } });
        top.addView(setBtn, lpM(-2, -2, 12, 0, 0, 0));
        head.addView(top);
        // miniPlayerHost/headerRight existem p/ compatibilidade, mas
        // no celular o mini player mora embaixo (phoneMiniHost).
        headerRight = row(); headerRight.setVisibility(View.GONE);
        miniPlayerHost = new FrameLayout(this);
        miniPlayerHost.setVisibility(View.GONE);
        sidebar = row(); sidebar.setVisibility(View.GONE);
        headerClock = tv("", 1, TXT, true); headerDate = tv("", 1, MUT, false);
        return head;
    }
    LinearLayout buildBottomNav() {
        LinearLayout nav = row();
        nav.setBackgroundColor(0xFF0D0D0D);
        nav.setGravity(Gravity.CENTER_VERTICAL);
        pad(nav, 8, 10, 8, 18);
        String[][] items = {
            {"\u2302", "In\u00edcio", "home"}, {"\u266a", "M\u00fasica", "music"},
            {"\u25b6", "Lil Cine", "jamflix"}, {"\u25a6", "TV ao vivo", "tv"},
            {"\u2630", "Mais", "more"}};
        for (final String[] it : items) {
            LinearLayout b = col();
            b.setGravity(Gravity.CENTER);
            b.setTag(it[2]);
            TextView icon = tv(it[0], 24, MUT, true);
            icon.setGravity(Gravity.CENTER);
            b.addView(icon);
            TextView label = tv(it[1], 13, MUT, true);
            label.setGravity(Gravity.CENTER);
            label.setSingleLine(true);
            b.addView(label, lpM(-2, -2, 0, 2, 0, 0));
            focusable(b, 0x00000000, 16);
            b.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    if (it[2].equals("more")) showMoreSheet(); else go(it[2]);
                } });
            bottomNavItems.add(b);
            nav.addView(b, lpM(0, -1, 0, 0, 0, 0));
            ((LinearLayout.LayoutParams) b.getLayoutParams()).weight = 1;
        }
        return nav;
    }
    void updateBottomNav() {
        if (!PHONE) return;
        for (View b : bottomNavItems) {
            String dest = (String) b.getTag();
            boolean active = dest.equals("more")
                ? !(isNavActive("home") || isNavActive("music")
                    || isNavActive("jamflix") || isNavActive("tv"))
                : isNavActive(dest);
            LinearLayout colB = (LinearLayout) b;
            ((TextView) colB.getChildAt(0)).setTextColor(active ? GREEN : MUT);
            ((TextView) colB.getChildAt(1)).setTextColor(active ? TXT : MUT);
        }
    }
    void showMoreSheet() {
        FrameLayout fr = new FrameLayout(this);
        fr.setBackgroundColor(0xAA000000);
        fr.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { closeOverlay(); } });
        LinearLayout sheet = col();
        sheet.setBackground(round(0xFF161616, 24));
        pad(sheet, 36, 30, 36, 40);
        sheet.setClickable(true);
        sheet.addView(tv("Mais no Lil Hub", 24, TXT, true));
        String[][] items = {
            {"\u2315  Buscar", "search"}, {"\u25a6  Biblioteca", "library"},
            {"\u2665  Favoritos", "liked"}, {"\u2630  Minhas playlists", "playlists"},
            {"\u25ce  Comunidade", "community"}, {"\u25c9  R\u00e1dio mundial", "radio"},
            {"\u263a  R\u00e1dio de humor", "mood"}, {"\u2699  Ajustes", "settings"}};
        for (final String[] it : items) {
            TextView b = tv(it[0], 19, TXT, true);
            pad(b, 24, 18, 24, 18);
            focusable(b, CARD, 14);
            b.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { go(it[1]); } });
            sheet.addView(b, lpM(-1, -2, 0, 14, 0, 0));
        }
        FrameLayout.LayoutParams sp = new FrameLayout.LayoutParams(-1, -2);
        sp.gravity = Gravity.BOTTOM;
        sp.setMargins(s(20), 0, s(20), s(20));
        fr.addView(sheet, sp);
        overlayKind = "more";
        showOverlay(fr);
    }
    View sideItem(final String label, final String dest) {
        TextView v = tv(label, 16, TXT, true);
        v.setTag(dest);
        v.setGravity(Gravity.CENTER);
        v.setSingleLine(true);
        pad(v, 24, 10, 24, 10);
        focusable(v, 0xFF1C1C1C, 40);
        // Pilula ativa verde com texto preto tambem ao focar/desfocar
        // (o listener generico apagava o estado ativo).
        v.setOnFocusChangeListener(new View.OnFocusChangeListener() {
            public void onFocusChange(View x, boolean f) {
                boolean active = isNavActive(dest);
                x.setScaleX(f ? 1.025f : 1f); x.setScaleY(f ? 1.025f : 1f);
                ((TextView) x).setTextColor(active ? Color.BLACK : TXT);
                x.setBackground(f
                    ? roundStroke(active ? GREEN : CARD2, 40, Color.WHITE, 5)
                    : roundStroke(active ? GREEN : 0xFF1C1C1C, 40,
                        active ? GREEN : 0xFF3A3A3A, 2));
            }
        });
        v.setOnClickListener(new View.OnClickListener() { public void onClick(View x) { go(dest); } });
        v.setLayoutParams(lpM(-2, -2, 0, 0, 10, 0));
        return v;
    }
    void go(String dest) {
        backStack.clear(); closeOverlay();
        if (dest.equals("home")) showHome();
        else if (dest.equals("music")) showMusic();
        else if (dest.equals("search") || dest.equals("discover")) showSearch();
        else if (dest.equals("jamflix")) showJamflix();
        else if (dest.equals("tv")) showTv();
        else if (dest.equals("youtube")) openYouTube();
        else if (dest.equals("community")) showCommunity();
        else if (dest.equals("library")) showLibrary();
        else if (dest.equals("playlists")) showPlaylists();
        else if (dest.equals("liked")) showLiked();
        else if (dest.equals("settings")) showSettings();
        else if (dest.equals("mood")) showMood();
        else if (dest.equals("radio")) showRadio();
    }
    void openYouTube() {
        String[] pkgs = {"com.google.android.youtube.tv", "com.teamsmart.videomanager.tv",
            "org.smarttube.stable", "com.google.android.youtube"};
        for (String p : pkgs) {
            Intent i = getPackageManager().getLaunchIntentForPackage(p);
            if (i != null) { startActivity(i); return; }
        }
        toast("YouTube/SmartTube não instalado neste aparelho");
    }

    // ---------- cards e prateleiras ----------
    View sectionTitle(String t) {
        LinearLayout r = row();
        r.setGravity(Gravity.CENTER_VERTICAL);
        View bar = new View(this);
        bar.setBackground(round(GREEN, 4));
        r.addView(bar, lp(s(8), s(34)));
        TextView v = tv(t, 27, TXT, true);
        v.setMaxLines(1); v.setEllipsize(android.text.TextUtils.TruncateAt.END);
        r.addView(v, lpM(0, -2, 16, 0, 0, 0));
        ((LinearLayout.LayoutParams) v.getLayoutParams()).weight = 1;
        r.setLayoutParams(lpM(-1, -2, 0, 36, 0, 16));
        return r;
    }
    View firstSectionTitle(String t) {
        View v = sectionTitle(t);
        v.setLayoutParams(lpM(-1, -2, 0, 0, 0, 12));
        return v;
    }
    HorizontalScrollView hRow(LinearLayout inner) {
        HorizontalScrollView hs = new HorizontalScrollView(this);
        hs.setClipChildren(false); hs.setClipToPadding(false);
        inner.setClipChildren(false); inner.setClipToPadding(false);
        inner.setPadding(s(6), s(12), s(6), s(12));
        hs.setHorizontalScrollBarEnabled(false);
        hs.addView(inner, new ViewGroup.LayoutParams(-2, -2));
        return hs;
    }
    View songCard(final Song x, final List<Song> ctx) { return songCard(x, ctx, MODE_RADIO); }
    View songCard(final Song x, final List<Song> ctx, final int mode) {
        LinearLayout c = col();
        pad(c, 16, 16, 16, 16);
        focusable(c, CARD, 18);
        ImageView iv = new ImageView(this);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        iv.setBackground(round(CARD2, 10));
        c.addView(iv, lp(s(210), s(210)));
        loadImg(iv, img300(x.image), s(210));
        TextView t = tv(songTitle(x), 16, TXT, true);
        t.setMaxLines(1); t.setEllipsize(android.text.TextUtils.TruncateAt.END);
        c.addView(t, lpM(s(210), -2, 0, 12, 0, 2));
        TextView a = tv(songArtist(x), 13, MUT, false);
        a.setMaxLines(1); a.setEllipsize(android.text.TextUtils.TruncateAt.END);
        c.addView(a, lp(s(210), -2));
        c.setLayoutParams(lpM(-2, -2, 0, 0, 18, 8));
        c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            playQueue(ctx, ctx.indexOf(x), mode);
        }});
        c.setOnLongClickListener(new View.OnLongClickListener() { public boolean onLongClick(View v) {
            songMenu(x); return true;
        }});
        return c;
    }
    View albumCard(final Item it, final boolean playlist) {
        LinearLayout c = col();
        pad(c, 16, 16, 16, 16);
        focusable(c, CARD, 18);
        ImageView iv = new ImageView(this);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        iv.setBackground(round(CARD2, 10));
        c.addView(iv, lp(s(210), s(210)));
        loadImg(iv, img300(it.image), s(210));
        TextView t = tv(it.title, 16, TXT, true);
        t.setMaxLines(1); t.setEllipsize(android.text.TextUtils.TruncateAt.END);
        c.addView(t, lpM(s(210), -2, 0, 12, 0, 2));
        TextView a = tv(it.sub, 13, MUT, false);
        a.setMaxLines(1); a.setEllipsize(android.text.TextUtils.TruncateAt.END);
        c.addView(a, lp(s(210), -2));
        c.setLayoutParams(lpM(-2, -2, 0, 0, 18, 8));
        c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            if (playlist) showPlaylist(it); else showAlbum(it);
        }});
        return c;
    }
    List<Song> sortByTaste(List<Song> songs) {
        List<Song> out = new ArrayList<>(songs);
        if (taste == null || !taste.enabled() || !taste.hasTaste()) return out;
        Collections.sort(out, new Comparator<Song>() {
            public int compare(Song a, Song b) {
                double d = taste.scoreSong(b.title, b.artist) - taste.scoreSong(a.title, a.artist);
                return d > 0 ? 1 : d < 0 ? -1 : 0;
            }
        });
        return out;
    }
    void addSongRow(LinearLayout page, String title, final List<Song> songsIn) {
        if (songsIn == null || songsIn.isEmpty()) return;
        final List<Song> songs = sortByTaste(songsIn);
        page.addView(sectionTitle(title));
        LinearLayout r = row();
        for (Song x : songs) r.addView(songCard(x, songs));
        page.addView(hRow(r));
    }
    // Fileira personalizada: aprende do historico/curtidas/tempo ouvido.
    // Comeco frio (sem gosto ainda): nao inventa, os destaques Brasil
    // das outras fileiras fazem esse papel ate a pessoa usar.
    void addTasteRow(final LinearLayout body) {
        if (taste == null || !taste.enabled() || !taste.hasTaste()) return;
        final String seed = taste.seedArtist();
        if (seed == null || seed.isEmpty()) return;
        final LinearLayout slot = col();
        body.addView(slot);
        searchSongs(seed + " hits oficial", 16, new Cb<List<Song>>() {
            public void ok(List<Song> songs) {
                if (songs == null || songs.isEmpty()) return;
                String last = taste.lastSongTitle();
                String title = last != null && !last.isEmpty()
                    ? "Feito pra você · porque você ouviu "
                        + cleanSongTitle(last, taste.lastSongArtist())
                        + (taste.lastSongArtist().isEmpty() ? ""
                            : " — " + cleanArtist(taste.lastSongArtist()))
                    : "Feito pra você · " + seed + " e parecidos";
                addSongRow(slot, title, songs);
            }
        });
    }
    String genrePt(String g) {
        if (g == null) return "";
        String x = g.trim();
        if (x.equalsIgnoreCase("Action")) return "ação";
        if (x.equalsIgnoreCase("Comedy")) return "comédia";
        if (x.equalsIgnoreCase("Drama")) return "drama";
        if (x.equalsIgnoreCase("Animation")) return "animação";
        if (x.equalsIgnoreCase("Horror")) return "terror";
        if (x.equalsIgnoreCase("Romance")) return "romance";
        if (x.equalsIgnoreCase("Science Fiction")) return "ficção científica";
        if (x.equalsIgnoreCase("Thriller")) return "suspense";
        if (x.equalsIgnoreCase("Crime")) return "crime";
        if (x.equalsIgnoreCase("Adventure")) return "aventura";
        if (x.equalsIgnoreCase("Family")) return "família";
        if (x.equalsIgnoreCase("Fantasy")) return "fantasia";
        return x.toLowerCase(Locale.ROOT);
    }
    void addAlbumRow(LinearLayout page, String title, List<Item> items, boolean playlist) {
        if (items == null || items.isEmpty()) return;
        page.addView(sectionTitle(title));
        LinearLayout r = row();
        for (Item it : items) r.addView(albumCard(it, playlist));
        page.addView(hRow(r));
    }
    Item parseItem(JSONObject o, String subFallback) {
        Item it = new Item();
        it.id = o.optString("id");
        it.title = clean(o.optString("title"));
        it.image = o.optString("image");
        it.sub = clean(o.optString("subtitle"));
        if (it.sub.isEmpty()) it.sub = subFallback;
        JSONObject mi = o.optJSONObject("more_info");
        if (mi != null && it.sub.equals(subFallback)) {
            String y = mi.optString("year");
            if (!y.isEmpty()) it.sub = y + " · " + subFallback;
        }
        return it;
    }
    List<Item> parseItems(JSONArray a, String sub) {
        List<Item> out = new ArrayList<>();
        if (a != null) for (int i = 0; i < a.length(); i++) out.add(parseItem(a.optJSONObject(i), sub));
        return out;
    }
    View loadingRow(String msg) {
        TextView v = tv(msg, 16, MUT, false);
        v.setLayoutParams(lpM(-2, -2, 0, 20, 0, 20));
        return v;
    }


    // ---------- INÍCIO: grade editorial aprovada ----------
    View hubCard(String title, String sub, int c1, int c2, final String dest) {
        LinearLayout c = col();
        c.setBackground(grad(c1, c2, 22));
        focusable(c, c2, 22);
        // focusable troca o fundo; reaplica degradê fora de foco via tag simples
        pad(c, 34, 28, 34, 28);
        c.setGravity(Gravity.BOTTOM);
        c.addView(tv(title, 30, TXT, true));
        c.addView(tv(sub, 15, 0xFFE8E8E8, false), lpM(-2, -2, 0, 6, 0, 0));
        c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { go(dest); } });
        return c;
    }
    void showHome() {
        screen = "home";
        LinearLayout page = col();
        if (PHONE) pad(page, 36, 14, 36, 64); else pad(page, 64, 10, 64, 56);
        LinearLayout grid = PHONE ? col() : row();
        // Destaque Lil Cine (esquerda, grande)
        final FrameLayout heroSlot = new FrameLayout(this);
        heroSlot.setBackground(grad(0xFF14532D, 0xFF052E16, 24));
        LinearLayout heroTxt = col();
        heroTxt.setGravity(Gravity.BOTTOM);
        pad(heroTxt, 44, 36, 44, 40);
        heroTxt.addView(tv("DESTAQUE DO LIL CINE", 15, GREEN, true));
        heroTxt.addView(tv("Carregando destaque…", 40, TXT, true), lpM(-2, -2, 0, 10, 0, 6));
        heroTxt.addView(tv("dublado PT-BR verificado ou legendado, você escolhe", 16, 0xFFE8E8E8, false));
        heroSlot.addView(heroTxt, new FrameLayout.LayoutParams(-1, -1));
        focusable(heroSlot, 0xFF052E16, 24);
        heroSlot.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { go("jamflix"); } });
        if (PHONE) grid.addView(heroSlot, lpM(-1, s(520), 0, 0, 0, 20));
        else {
            grid.addView(heroSlot, lpM(0, s(452), 0, 0, 22, 0));
            ((LinearLayout.LayoutParams) heroSlot.getLayoutParams()).weight = 1.15f;
        }
        // Grade 2x2 de secoes (direita)
        LinearLayout right = col();
        LinearLayout r1 = row();
        r1.addView(hubCard("Música", "Top Brasil · trap · sertanejo", 0xFF92400E, 0xFF451A03, "music"),
            lpM(0, s(215), 0, 0, 22, 0));
        ((LinearLayout.LayoutParams) r1.getChildAt(0).getLayoutParams()).weight = 1;
        r1.addView(hubCard("TV ao vivo", "Globo no topo · canais do Brasil", 0xFF7F1D1D, 0xFF450A0A, "tv"),
            lpM(0, s(215), 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) r1.getChildAt(1).getLayoutParams()).weight = 1;
        right.addView(r1);
        LinearLayout r2 = row();
        r2.setLayoutParams(lpM(-1, -2, 0, 22, 0, 0));
        r2.addView(hubCard("Rádio", "Estações do Brasil e do mundo", 0xFF166534, 0xFF052E16, "radio"),
            lpM(0, s(215), 0, 0, 22, 0));
        ((LinearLayout.LayoutParams) r2.getChildAt(0).getLayoutParams()).weight = 1;
        r2.addView(hubCard("Biblioteca", "Curtidas · playlists · histórico", 0xFF581C87, 0xFF2E1065, "library"),
            lpM(0, s(215), 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) r2.getChildAt(1).getLayoutParams()).weight = 1;
        right.addView(r2);
        if (PHONE) grid.addView(right, lpM(-1, s(452), 0, 0, 0, 0));
        else {
            grid.addView(right, lpM(0, s(452), 0, 0, 0, 0));
            ((LinearLayout.LayoutParams) right.getLayoutParams()).weight = 1.35f;
        }
        page.addView(grid);
        // Continuar (filmes/series + musica recente)
        List<Item> cont = jamContinueItems();
        if (!cont.isEmpty()) addPosterRow(page, "Continuar assistindo", cont);
        List<Song> recent = historySongs();
        if (!recent.isEmpty()) addSongRow(page, "Continuar ouvindo", recent);
        // Recomendacao inteligente
        addTasteRow(page);
        if (taste != null && taste.enabled() && taste.hasTaste()) {
            String g = taste.seedVideoGenre();
            if (g != null && !g.isEmpty()) {
                final LinearLayout slot = col();
                page.addView(slot);
                String lastV = taste.lastVideoTitle();
                jamRow(slot, null,
                    lastV != null && !lastV.isEmpty()
                        ? "Porque você assistiu " + lastV
                        : "Feito pra você · " + genrePt(g),
                    "movie", "top", g, false);
            }
        }
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(BG); sv.setFillViewport(true);
        sv.setClipChildren(true); sv.setClipToPadding(true);
        sv.addView(page, new ViewGroup.LayoutParams(-1, -2));
        setContent(sv, "home");
        // Hero real do catalogo (sem travar a tela)
        getJson("https://v3-cinemeta.strem.io/catalog/movie/top.json", new Cb<JSONObject>() {
            public void ok(JSONObject o) {
                JSONArray metas = o == null ? null : o.optJSONArray("metas");
                if (metas == null || metas.length() == 0 || !screen.equals("home")) return;
                final Item it = parseMeta(metas.optJSONObject(0), "movie");
                if (it.title.isEmpty()) return;
                heroSlot.removeAllViews();
                ImageView bg = new ImageView(MainActivity.this);
                bg.setScaleType(ImageView.ScaleType.CENTER_CROP);
                bg.setAlpha(0.6f);
                heroSlot.addView(bg, new FrameLayout.LayoutParams(-1, -1));
                loadImg(bg, it.backdrop.isEmpty() ? it.image : it.backdrop, s(1000));
                LinearLayout t = col();
                t.setGravity(Gravity.BOTTOM);
                pad(t, 44, 36, 44, 40);
                t.addView(tv("DESTAQUE DO LIL CINE", 15, GREEN, true));
                TextView big = tv(it.title, 46, TXT, true);
                big.setMaxLines(2); big.setEllipsize(android.text.TextUtils.TruncateAt.END);
                t.addView(big, lpM(-2, -2, 0, 10, 0, 6));
                t.addView(tv(it.sub + (PHONE ? " · toque abre o Lil Cine"
                    : " · dublado PT-BR verificado · OK abre o Lil Cine"), 16, 0xFFE8E8E8, false));
                heroSlot.addView(t, new FrameLayout.LayoutParams(-1, -1));
                // Destaque da home abre o Lil Cine, nao o filme dele.
                heroSlot.setOnClickListener(new View.OnClickListener() {
                    public void onClick(View v) { go("jamflix"); } });
            }
        });
    }

    // ---------- MÚSICA (grade editorial) ----------
    void showMusic() {
        screen = "music";
        warmInvidious();
        LinearLayout hero = col();
        hero.setBackgroundColor(BG);
        if (PHONE) pad(hero, 36, 18, 36, 8); else pad(hero, 64, 18, 64, 8);
        hero.addView(tv("MÚSICA", 15, GREEN, true));
        hero.addView(tv(greeting() + ", " + taste.profileName(), 40, TXT, true));
        LinearLayout musicSearchRow = row();
        musicSearchRow.setLayoutParams(lpM(-2, -2, 0, 18, 0, 4));
        musicSearchRow.addView(searchPill("⌕  Buscar música, álbum ou artista", "music",
            new Runnable() { public void run() { showMusic(); } }));
        hero.addView(musicSearchRow);
        LinearLayout topCards = PHONE ? col() : row();
        topCards.setLayoutParams(lpM(-1, -2, 0, 24, 0, 10));
        LinearLayout liked = row();
        liked.setGravity(Gravity.CENTER_VERTICAL);
        focusable(liked, 0xFF5B21B6, 10);
        pad(liked, 20, 20, 20, 20);
        liked.addView(tv("♡", 34, TXT, true));
        LinearLayout lt = col();
        lt.addView(tv("Favoritos", 19, TXT, true), lpM(-2, -2, 18, 0, 0, 2));
        lt.addView(tv(likedSongs().size() + " músicas curtidas · tocar tudo", 13, 0xFFE0E0FF, false), lpM(-2, -2, 18, 0, 0, 0));
        liked.addView(lt);
        liked.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { go("liked"); } });
        topCards.addView(liked, PHONE ? lpM(-1, s(148), 0, 0, 0, 16)
            : lpM(s(560), s(148), 0, 0, 20, 0));
        final LinearLayout feat = row();
        feat.setGravity(Gravity.CENTER_VERTICAL);
        focusable(feat, 0xFF2A2A2A, 10);
        pad(feat, 16, 16, 16, 16);
        feat.addView(tv("Carregando destaque…", 16, MUT, false));
        topCards.addView(feat, PHONE ? lpM(-1, s(148), 0, 0, 0, 0)
            : lpM(s(560), s(148), 0, 0, 0, 0));
        hero.addView(topCards);
        LinearLayout wrap = col();
        wrap.setPadding(0, 0, 0, s(48));
        wrap.addView(hero, lp(-1, -2));
        final LinearLayout body = col();
        if (PHONE) pad(body, 36, 0, 36, 0); else pad(body, 64, 0, 64, 0);
        wrap.addView(body);
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(BG2); sv.setFillViewport(true);
        sv.addView(wrap, new ViewGroup.LayoutParams(-1, -2));
        setContent(sv, "music");
        addTasteRow(body);
        List<Song> recent = historySongs();
        if (!recent.isEmpty()) addSongRow(body, "Ouvido recentemente", recent);

        // Top Songs Brasil (grade compacta) + destaque
        final LinearLayout topSlot = col();
        body.addView(topSlot);
        searchSongs("Ana Castela Jorge e Mateus sertanejo oficial", 20, new Cb<List<Song>>() {
            public void ok(final List<Song> songs) {
                if (songs.isEmpty()) { topSlot.addView(loadingRow("Sem conexão com a fonte de música.")); return; }
                final Song f = songs.get(0);
                feat.removeAllViews();
                ImageView iv = new ImageView(MainActivity.this);
                iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
                feat.addView(iv, lp(s(88), s(88)));
                loadImg(iv, f.image, s(88));
                LinearLayout ft = col();
                TextView ftt = tv(songTitle(f), 17, TXT, true);
                ftt.setMaxLines(2); ftt.setEllipsize(android.text.TextUtils.TruncateAt.END);
                ft.addView(ftt, lpM(PHONE ? s(460) : s(400), -2, 18, 0, 0, 2));
                ft.addView(tv(songArtist(f) + " · em alta no Brasil", 13, MUT, false), lpM(-2, -2, 18, 0, 0, 0));
                feat.addView(ft);
                feat.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                    playQueue(songs, 0);
                }});
                topSlot.addView(sectionTitle("Top Songs · Brasil"));
                LinearLayout grid = col();
                int cols = PHONE ? 1 : 2;
                for (int i = 0; i < Math.min(10, songs.size()); i += cols) {
                    LinearLayout r = row();
                    r.addView(songRowCompact(songs.get(i), songs, i + 1), lpM(0, -2, 0, 0, 18, 10));
                    ((LinearLayout.LayoutParams) r.getChildAt(0).getLayoutParams()).weight = 1;
                    if (cols == 2 && i + 1 < songs.size()) {
                        r.addView(songRowCompact(songs.get(i + 1), songs, i + 2), lpM(0, -2, 0, 0, 0, 10));
                        ((LinearLayout.LayoutParams) r.getChildAt(1).getLayoutParams()).weight = 1;
                    }
                    grid.addView(r);
                }
                topSlot.addView(grid);
            }
        });
        String[][] rows = {
            {"Sertanejo em Alta", "Gusttavo Lima Henrique e Juliano sertanejo"},
            {"Funk Hits", "MC Ryan SP funk oficial"},
            {"Trap BR", "trap brasileiro Matuê WIU Teto"},
            {"Pop Internacional", "Billie Eilish Dua Lipa pop oficial"},
            {"Hip-Hop / Trap", "Don Toliver Travis Scott Drake hits"},
            {"Pagode & Samba", "Thiaguinho Ferrugem pagode"},
            {"Chill & Sad", "chill sad songs acoustic"}};
        for (int ri = 0; ri < rows.length; ri++) {
            final String[] c = rows[ri];
            final LinearLayout slot = col();
            body.addView(slot);
            ui.postDelayed(new Runnable() { public void run() {
                searchSongs(c[1], 14, new Cb<List<Song>>() {
                    public void ok(List<Song> songs) { addSongRow(slot, c[0], songs); }
                });
            }}, 600L * (ri + 1));
        }
        // Community Playlists (YouTube)
        final LinearLayout commSlot = col();
        body.addView(commSlot);
        getJsonArr(INVIDIOUS[0] + "/api/v1/search?q=" + enc("playlist hits brasil") + "&type=playlist&region=BR",
            new Cb<JSONArray>() {
                public void ok(JSONArray a) {
                    List<Item> pls = new ArrayList<>();
                    if (a != null) for (int i = 0; i < a.length() && pls.size() < 14; i++) {
                        JSONObject o = a.optJSONObject(i);
                        if (o == null || !"playlist".equals(o.optString("type"))) continue;
                        Item it = new Item();
                        it.id = o.optString("playlistId");
                        it.title = clean(o.optString("title"));
                        it.sub = clean(o.optString("author")) + " · " + o.optInt("videoCount") + " músicas";
                        it.image = o.optString("playlistThumbnail");
                        it.extra = "yt";
                        pls.add(it);
                    }
                    addAlbumRow(commSlot, "Community Playlists", pls, true);
                }
            });
    }
    String greeting() {
        int h = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY);
        return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
    }
    View songRowCompact(final Song x, final List<Song> ctx, int num) { return songRowCompact(x, ctx, num, MODE_RADIO); }
    View songRowCompact(final Song x, final List<Song> ctx, int num, final int mode) {
        LinearLayout r = row();
        r.setGravity(Gravity.CENTER_VERTICAL);
        pad(r, 14, 12, 14, 12);
        focusable(r, CARD, 12);
        r.addView(tv(String.valueOf(num), 16, MUT, true), lp(s(36), -2));
        ImageView iv = new ImageView(this);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        r.addView(iv, lp(s(64), s(64)));
        loadImg(iv, x.image, s(64));
        LinearLayout t = col();
        TextView tt = tv(songTitle(x), 16, TXT, true);
        tt.setMaxLines(1); tt.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.addView(tt);
        TextView aa = tv(songArtist(x), 13, MUT, false);
        aa.setMaxLines(1); aa.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.addView(aa);
        r.addView(t, lpM(0, -2, 16, 0, 0, 0));
        ((LinearLayout.LayoutParams) t.getLayoutParams()).weight = 1;
        r.addView(tv(fmtTime(x.duration * 1000L), 13, MUT, false));
        r.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            playQueue(ctx, ctx.indexOf(x), mode);
        }});
        r.setOnLongClickListener(new View.OnLongClickListener() { public boolean onLongClick(View v) {
            songMenu(x); return true;
        }});
        return r;
    }
    void fetchPlaylistSongs(String id, final Cb<List<Song>> cb) {
        getJson("https://www.jiosaavn.com/api.php?__call=playlist.getDetails&_format=json&cc=in&listid=" + id,
            new Cb<JSONObject>() {
                public void ok(JSONObject o) { cb.ok(o == null ? new ArrayList<Song>() : parseSongs(o.optJSONArray("songs"))); }
            });
    }

    // ---------- armazenamento local ----------
    List<Song> loadSongList(String key) {
        List<Song> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(prefs.getString(key, "[]"));
            for (int i = 0; i < a.length(); i++) out.add(Song.fromJson(a.optJSONObject(i)));
        } catch (Exception ignored) {}
        return out;
    }
    void saveSongList(String key, List<Song> list) {
        JSONArray a = new JSONArray();
        for (Song x : list) a.put(x.toJson());
        prefs.edit().putString(key, a.toString()).apply();
    }
    List<Song> likedSongs() { return loadSongList("liked"); }
    List<Song> historySongs() { return loadSongList("history"); }
    boolean isLiked(Song x) { for (Song y : likedSongs()) if (y.id.equals(x.id)) return true; return false; }
    void toggleLike(Song x) {
        List<Song> l = likedSongs();
        boolean found = false;
        for (int i = 0; i < l.size(); i++) if (l.get(i).id.equals(x.id)) { l.remove(i); found = true; break; }
        if (!found) l.add(0, x);
        saveSongList("liked", l);
        if (taste != null) taste.recordSong(x.id, songTitle(x), songArtist(x), x.album,
            found ? -2.0 : 3.0, found ? "unlike" : "like");
        toast(found ? "Removida das curtidas" : "Adicionada às curtidas ♥");
        refreshPlayerBar();
    }
    void addHistory(Song x) {
        List<Song> h = historySongs();
        for (int i = h.size() - 1; i >= 0; i--) if (h.get(i).id.equals(x.id)) h.remove(i);
        h.add(0, x);
        while (h.size() > 30) h.remove(h.size() - 1);
        saveSongList("history", h);
        if (taste != null) taste.recordSong(x.id, songTitle(x), songArtist(x), x.album, 1.0, "play");
    }
    Map<String, List<Song>> localPlaylists() {
        Map<String, List<Song>> out = new LinkedHashMap<>();
        try {
            JSONObject o = new JSONObject(prefs.getString("playlists", "{}"));
            java.util.Iterator<String> it = o.keys();
            while (it.hasNext()) {
                String k = it.next(); List<Song> l = new ArrayList<>();
                JSONArray a = o.optJSONArray(k);
                if (a != null) for (int i = 0; i < a.length(); i++) l.add(Song.fromJson(a.optJSONObject(i)));
                out.put(k, l);
            }
        } catch (Exception ignored) {}
        return out;
    }
    void savePlaylists(Map<String, List<Song>> m) {
        try {
            JSONObject o = new JSONObject();
            for (Map.Entry<String, List<Song>> e : m.entrySet()) {
                JSONArray a = new JSONArray();
                for (Song x : e.getValue()) a.put(x.toJson());
                o.put(e.getKey(), a);
            }
            prefs.edit().putString("playlists", o.toString()).apply();
        } catch (Exception ignored) {}
    }
    void songMenu(final Song x) {
        final String[] opts = {isLiked(x) ? "♥ Remover das curtidas" : "♥ Curtir",
            "＋ Adicionar a playlist", "◎ Ver álbum", "♟ Ver artista"};
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle(songTitle(x) + " — " + songArtist(x))
            .setItems(opts, new android.content.DialogInterface.OnClickListener() {
                public void onClick(android.content.DialogInterface d, int w) {
                    if (w == 0) toggleLike(x);
                    else if (w == 1) addToPlaylistDialog(x);
                    else if (w == 2 && x.albumId != null && !x.albumId.isEmpty()) {
                        Item it = new Item(); it.id = x.albumId; it.title = x.album; it.image = x.image; it.sub = x.artist;
                        showAlbum(it);
                    } else if (w == 3 && x.artistId != null && !x.artistId.isEmpty()) {
                        Item it = new Item(); it.id = x.artistId; it.title = x.artist; it.image = x.image;
                        showArtist(it);
                    }
                }
            }).show();
    }
    void addToPlaylistDialog(final Song x) {
        final Map<String, List<Song>> m = localPlaylists();
        final List<String> names = new ArrayList<>(m.keySet());
        names.add("＋ Nova playlist…");
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Adicionar a playlist")
            .setItems(names.toArray(new String[0]), new android.content.DialogInterface.OnClickListener() {
                public void onClick(android.content.DialogInterface d, int w) {
                    if (w == names.size() - 1) {
                        textInputDialog("Nome da playlist", new Cb<String>() {
                            public void ok(String name) {
                                if (name.trim().isEmpty()) return;
                                Map<String, List<Song>> mm = localPlaylists();
                                List<Song> l = mm.get(name.trim());
                                if (l == null) l = new ArrayList<>();
                                l.add(x); mm.put(name.trim(), l); savePlaylists(mm);
                                toast("Adicionada a " + name.trim());
                            }
                        });
                    } else {
                        List<Song> l = m.get(names.get(w));
                        l.add(x); savePlaylists(m);
                        toast("Adicionada a " + names.get(w));
                    }
                }
            }).show();
    }
    void textInputDialog(String title, final Cb<String> cb) {
        textInputDialog(title, "", cb);
    }
    void textInputDialog(String title, String initial, final Cb<String> cb) {
        final android.widget.EditText et = new android.widget.EditText(this);
        et.setHint(PHONE ? "Digite ou cole aqui"
            : "Digite com o teclado do controle/celular");
        if (initial != null && !initial.isEmpty()) {
            et.setText(initial);
            et.setSelection(et.getText().length());
        }
        et.setSingleLine(false);
        et.setMaxLines(4);
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle(title).setView(et)
            .setPositiveButton("OK", new android.content.DialogInterface.OnClickListener() {
                public void onClick(android.content.DialogInterface d, int w) { cb.ok(et.getText().toString()); }
            })
            .setNegativeButton("Cancelar", null).show();
    }


    // ---------- ajustes por categoria ----------
    int settingsCategory = 0;
    String settingsFocusTag = null;
    View settingsValueRow(String tag, String label, String value, String sub,
            View.OnClickListener click) {
        LinearLayout r = col();
        r.setTag(tag);
        pad(r, 28, 20, 28, 20);
        focusable(r, CARD, 16);
        LinearLayout top = row();
        top.setGravity(Gravity.CENTER_VERTICAL);
        TextView name = tv(label, 18, TXT, true);
        name.setMaxLines(2);
        top.addView(name, lpM(0, -2, 0, 0, 18, 0));
        ((LinearLayout.LayoutParams) name.getLayoutParams()).weight = 1;
        TextView val = tv(value, 16, GREEN, true);
        val.setGravity(Gravity.RIGHT);
        val.setMaxLines(2);
        top.addView(val, lpM(PHONE ? s(300) : s(430), -2, 0, 0, 0, 0));
        r.addView(top);
        if (sub != null && !sub.isEmpty()) {
            TextView d = tv(sub, 14, MUT, false);
            r.addView(d, lpM(-1, -2, 0, 7, 0, 2));
        }
        if (click != null) r.setOnClickListener(click);
        return r;
    }
    View settingsInfo(String title, String body) {
        LinearLayout r = col();
        pad(r, 28, 20, 28, 20);
        r.setBackground(round(0xFF101A13, 16));
        r.addView(tv(title, 17, TXT, true));
        if (body != null && !body.isEmpty())
            r.addView(tv(body, 14, MUT, false), lpM(-1, -2, 0, 7, 0, 2));
        return r;
    }
    View settingsRow(final String label, final String prefKey, final boolean secret,
            final String dialogTitle) {
        return settingsRow(label, prefKey, secret, dialogTitle, null);
    }
    View settingsRow(final String label, final String prefKey, final boolean secret,
            final String dialogTitle, String sub) {
        final String cur = prefs.getString(prefKey, "");
        String shown = cur.isEmpty() ? "Não configurado"
            : secret ? "Configurado  ••••" + (cur.length() > 4 ? cur.substring(cur.length() - 4) : "")
            : cur;
        String hint = (sub == null || sub.isEmpty() ? "" : sub + "  ")
            + "OK para editar · vazio desativa · fica só neste aparelho.";
        return settingsValueRow("set_" + prefKey, label, shown, hint,
            new View.OnClickListener() { public void onClick(View v) {
                textInputDialog(dialogTitle, prefs.getString(prefKey, ""), new Cb<String>() {
                    public void ok(String val) {
                        prefs.edit().putString(prefKey, val.trim()).apply();
                        toast(val.trim().isEmpty() ? label + " desativado" : label + " salvo");
                        settingsFocusTag = "set_" + prefKey;
                        showSettings();
                    }
                });
            }});
    }
    View actionRow(String label, String sub, View.OnClickListener click) {
        return settingsValueRow(null, label, "›", sub, click);
    }
    void addSettingsRow(LinearLayout page, View row) {
        page.addView(row, lpM(-1, -2, 0, 0, 0, 12));
    }
    // Linha que alterna entre opcoes ao apertar OK (persistida).
    View cycleRow(final String tag, String label, final String prefKey,
            final String[] options, String sub, final int def) {
        int cur = prefs.getInt(prefKey, def);
        if (cur < 0 || cur >= options.length) cur = def;
        return settingsValueRow(tag, label, options[cur], sub,
            new View.OnClickListener() { public void onClick(View v) {
                int c = prefs.getInt(prefKey, def);
                prefs.edit().putInt(prefKey, (c + 1) % options.length).apply();
                settingsFocusTag = tag; showSettings();
            }});
    }
    View toggleRow(final String tag, String label, final String prefKey,
            String sub, final boolean def) {
        boolean cur = prefs.getBoolean(prefKey, def);
        return settingsValueRow(tag, label, cur ? "Ligado" : "Desligado", sub,
            new View.OnClickListener() { public void onClick(View v) {
                prefs.edit().putBoolean(prefKey,
                    !prefs.getBoolean(prefKey, def)).apply();
                settingsFocusTag = tag; showSettings();
            }});
    }
    LinearLayout settingsPanel(int cat) {
        LinearLayout page = col();
        pad(page, 8, 2, 18, 48);
        if (cat == 0) {
            page.addView(tv("Perfil e recomendações", 30, TXT, true));
            page.addView(tv("Quem está usando e o que o Lil Hub aprendeu do gosto dessa pessoa.",
                15, MUT, false), lpM(-1, -2, 0, 8, 0, 22));
            // Perfis criados pelas pessoas (sem nomes embutidos):
            // tocar num perfil ativa; cada um aprende o proprio gosto.
            for (final String[] prof : taste.profiles()) {
                final boolean active = prof[0].equals(taste.profileId());
                int colorIdx = 0;
                try { colorIdx = Integer.parseInt(prof[2]); } catch (Exception ignored) {}
                String colorName = colorIdx >= 0 && colorIdx < Taste.PROFILE_COLOR_NAMES.length
                    ? Taste.PROFILE_COLOR_NAMES[colorIdx] : "";
                String initial = prof[1].isEmpty() ? "?"
                    : prof[1].substring(0, 1).toUpperCase(Locale.ROOT);
                addSettingsRow(page, settingsValueRow("set_profile_" + prof[0],
                    (active ? "● " : "○ ") + initial + " · " + prof[1],
                    active ? "Ativo" : "Usar este",
                    "Avatar " + colorName + (active
                        ? " · é quem está usando agora."
                        : " · OK troca para este perfil."),
                    new View.OnClickListener() { public void onClick(View v) {
                        taste.setProfile(prof[0]);
                        toast("Perfil: " + taste.profileName());
                        settingsFocusTag = "set_profile_" + prof[0];
                        showSettings();
                    }}));
            }
            addSettingsRow(page, settingsValueRow("set_profile_create",
                "＋ Criar perfil", "Novo",
                "Cada pessoa cria o seu: nome e cor do avatar. Gosto separado.",
                new View.OnClickListener() { public void onClick(View v) {
                    textInputDialog("Nome do perfil", new Cb<String>() {
                        public void ok(final String name) {
                            if (name == null || name.trim().isEmpty()) return;
                            new AlertDialog.Builder(MainActivity.this,
                                android.R.style.Theme_Material_Dialog_Alert)
                                .setTitle("Cor do avatar de " + name.trim())
                                .setItems(Taste.PROFILE_COLOR_NAMES,
                                    new android.content.DialogInterface.OnClickListener() {
                                        public void onClick(android.content.DialogInterface d, int w) {
                                            taste.createProfile(name, w);
                                            toast("Perfil criado: " + taste.profileName());
                                            settingsFocusTag = "set_profile_create";
                                            showSettings();
                                        }
                                    }).show();
                        }
                    });
                }}));
            if (!taste.isGuest()) {
                addSettingsRow(page, settingsValueRow("set_profile_rename",
                    "Renomear perfil ativo", taste.profileName(),
                    "Muda o nome de quem está usando agora.",
                    new View.OnClickListener() { public void onClick(View v) {
                        final String id = taste.profileId();
                        textInputDialog("Novo nome do perfil", taste.profileName(),
                            new Cb<String>() { public void ok(String name) {
                                if (taste.renameProfile(id, name))
                                    toast("Perfil: " + taste.profileName());
                                settingsFocusTag = "set_profile_rename";
                                showSettings();
                            }});
                    }}));
                addSettingsRow(page, settingsValueRow("set_profile_color",
                    "Cor do avatar", "Trocar",
                    "Cor do círculo com a inicial do perfil ativo.",
                    new View.OnClickListener() { public void onClick(View v) {
                        final String id = taste.profileId();
                        new AlertDialog.Builder(MainActivity.this,
                            android.R.style.Theme_Material_Dialog_Alert)
                            .setTitle("Cor do avatar")
                            .setItems(Taste.PROFILE_COLOR_NAMES,
                                new android.content.DialogInterface.OnClickListener() {
                                    public void onClick(android.content.DialogInterface d, int w) {
                                        taste.setProfileColor(id, w);
                                        settingsFocusTag = "set_profile_color";
                                        showSettings();
                                    }
                                }).show();
                    }}));
                addSettingsRow(page, settingsValueRow("set_profile_delete",
                    "Apagar perfil ativo", "Apagar",
                    "Apaga " + taste.profileName() + " e o gosto aprendido dele. Sem volta.",
                    new View.OnClickListener() { public void onClick(View v) {
                        final String id = taste.profileId();
                        final String nm = taste.profileName();
                        new AlertDialog.Builder(MainActivity.this,
                            android.R.style.Theme_Material_Dialog_Alert)
                            .setTitle("Apagar o perfil " + nm + "?")
                            .setMessage("O gosto aprendido deste perfil some junto.")
                            .setPositiveButton("Apagar",
                                new android.content.DialogInterface.OnClickListener() {
                                    public void onClick(android.content.DialogInterface d, int w) {
                                        if (taste.deleteProfile(id))
                                            toast("Perfil " + nm + " apagado");
                                        else toast("Este perfil não pode ser apagado");
                                        settingsFocusTag = "set_profile_create";
                                        showSettings();
                                    }
                                })
                            .setNegativeButton("Cancelar", null).show();
                    }}));
            }
            addSettingsRow(page, settingsValueRow("set_taste", "Recomendações personalizadas",
                taste.enabled() ? "Ligadas" : "Desligadas",
                "Aprende localmente do que você escuta/assiste: artistas, gêneros, tempo, pulos e curtidas.",
                new View.OnClickListener() { public void onClick(View v) {
                    taste.setEnabled(!taste.enabled());
                    toast(taste.enabled() ? "Recomendações ligadas" : "Recomendações desligadas");
                    settingsFocusTag = "set_taste"; showSettings();
                }}));
            StringBuilder learned = new StringBuilder();
            for (String line : taste.summaryLines()) {
                if (learned.length() > 0) learned.append("\n");
                learned.append("·  ").append(line);
            }
            addSettingsRow(page, settingsInfo("O que aprendeu deste perfil",
                learned.length() == 0 ? "Ainda aprendendo. Use o app que as fileiras personalizam."
                    : learned.toString()));
            addSettingsRow(page, settingsValueRow("set_clear", "Apagar o que aprendeu",
                "Limpar", "Limpa o gosto de " + taste.profileName()
                    + " e volta aos destaques do Brasil.",
                new View.OnClickListener() { public void onClick(View v) {
                    taste.clear(); toast("Gosto apagado. Começando do zero.");
                    settingsFocusTag = "set_clear"; showSettings();
                }}));
        } else if (cat == 1) {
            page.addView(tv("Lil Cine e addons", 30, TXT, true));
            page.addView(tv("Filmes e séries dublados em português brasileiro, com as suas contas e addons Stremio.",
                15, MUT, false), lpM(-1, -2, 0, 8, 0, 22));
            addSettingsRow(page, cycleRow("set_default_mode", "Modo padrão do filme",
                "set_default_mode", new String[]{"Dublado PT-BR", "Legendado"},
                "Qual botão vem primeiro no detalhe do título.", 0));
            addSettingsRow(page, cycleRow("set_quality", "Qualidade preferida",
                "set_quality",
                new String[]{"Automática", "4K primeiro", "Até 1080p", "Até 720p (leve)"},
                "Ordena as fontes e limita a resolução adaptativa. 720p economiza internet.",
                0));
            addSettingsRow(page, settingsRow("Real-Debrid (token)", "rd_token", true,
                "Cole o token de real-debrid.com/apitoken (vazio desativa)",
                "Libera as fontes premium do Torrentio."));
            addSettingsRow(page, toggleRow("set_pluto_cine",
                "Pluto TV no Lil Cine", "pluto_cine",
                "Catálogo grátis dublado PT (com anúncios do serviço): fileiras, "
                + "busca e fonte no detalhe quando o título casa. Sem conta. "
                + "Os canais ficam em Ajustes > TV ao vivo.", true));
            addSettingsRow(page, settingsInfo("Addons Stremio",
                "Públicos PT-BR já na lista: King Cine e Kydra Web (ative/desative "
                + "abaixo). Embutidos: Torrentio (com seu Real-Debrid), HdHub, "
                + "Brazuca e MediaFusion. Os seus entram abaixo: catálogos viram "
                + "fileiras no Lil Cine, busca e streams entram no detalhe, e "
                + "addon de TV vira canal."));
            final JSONArray stored = addonsStored();
            for (int i = 0; i < stored.length(); i++) {
                final int idx = i;
                JSONObject o = stored.optJSONObject(i);
                if (o == null) continue;
                final String aname = o.optString("name", "Addon");
                final boolean enabled = o.optBoolean("enabled", true);
                final boolean dubbedOnly = o.optBoolean("dubbedOnly", false);
                String host;
                try { host = new URL(jamManifestBase(o.optString("base"))).getHost(); }
                catch (Exception e) { host = o.optString("base"); }
                addSettingsRow(page, settingsValueRow("set_addon" + idx,
                    aname + (o.optBoolean("builtin", false) ? "  ·  público PT-BR" : "")
                        + (dubbedOnly ? "  ·  só dublados" : ""),
                    enabled ? "Ativo" : "Desativado",
                    host + " · OK ativa/desativa · segurar OK testa · botão ao lado remove.",
                    new View.OnClickListener() { public void onClick(View v) {
                        try {
                            JSONObject a = stored.optJSONObject(idx);
                            a.put("enabled", !a.optBoolean("enabled", true));
                            addonsSave(stored);
                            toast(aname + (a.optBoolean("enabled", true)
                                ? " ativado" : " desativado"));
                        } catch (Exception ignored) {}
                        settingsFocusTag = "set_addon" + idx; showSettings();
                    }}));
                LinearLayout acts = row();
                TextView test = tv("Testar addon", 15, TXT, true);
                pad(test, 30, 13, 30, 13);
                focusable(test, CARD, 40);
                test.setTag("set_addontest" + idx);
                test.setOnClickListener(new View.OnClickListener() {
                    public void onClick(View v) {
                        toast("Testando " + aname + "…");
                        JSONObject a = stored.optJSONObject(idx);
                        addonValidate(a == null ? "" : a.optString("base"),
                            new Cb<JSONObject>() { public void ok(JSONObject info) {
                                if (info == null) {
                                    toast(aname + " não respondeu ou manifest inválido.");
                                    return;
                                }
                                toast(aname + " OK · v" + info.optString("version")
                                    + " · " + info.optString("resources")
                                    + " · " + info.optInt("catalogs") + " catálogos");
                            }});
                    }});
                acts.addView(test);
                TextView dubbed = tv(dubbedOnly ? "✓ Só dublados" : "Marcar só dublados",
                    15, TXT, true);
                pad(dubbed, 30, 13, 30, 13);
                focusable(dubbed, CARD, 40);
                dubbed.setTag("set_addondub" + idx);
                dubbed.setOnClickListener(new View.OnClickListener() {
                    public void onClick(View v) {
                        try {
                            JSONObject a = stored.optJSONObject(idx);
                            a.put("dubbedOnly", !a.optBoolean("dubbedOnly", false));
                            addonsSave(stored);
                        } catch (Exception ignored) {}
                        settingsFocusTag = "set_addondub" + idx; showSettings();
                    }});
                acts.addView(dubbed, lpM(-2, -2, 14, 0, 0, 0));
                TextView remove = tv("Remover", 15, 0xFFFF8A80, true);
                pad(remove, 30, 13, 30, 13);
                focusable(remove, CARD, 40);
                remove.setTag("set_addonrm" + idx);
                remove.setOnClickListener(new View.OnClickListener() {
                    public void onClick(View v) {
                        JSONArray next = new JSONArray();
                        for (int j = 0; j < stored.length(); j++)
                            if (j != idx) next.put(stored.optJSONObject(j));
                        addonsSave(next);
                        toast(aname + " removido");
                        settingsFocusTag = "set_addon_add"; showSettings();
                    }});
                acts.addView(remove, lpM(-2, -2, 14, 0, 0, 0));
                addSettingsRow(page, PHONE ? hRow(acts) : acts);
            }
            addSettingsRow(page, settingsValueRow("set_addon_add",
                "+  Adicionar addon Stremio", "Colar link",
                "Cole o link .../manifest.json (FrostStream, FastCine, Comet, AIOStreams, "
                + "Jackettio, Fenix, ou o seu link pessoal configurado de Sessão "
                + "Fechada/GuIndex). Link pessoal fica só neste aparelho, nunca "
                + "embutido. O app valida o manifest antes de salvar.",
                new View.OnClickListener() { public void onClick(View v) {
                    textInputDialog("Link do manifest do addon (.../manifest.json)", "",
                        new Cb<String>() { public void ok(final String val) {
                            if (val.trim().isEmpty()) return;
                            toast("Validando addon…");
                            addonValidate(val, new Cb<JSONObject>() {
                                public void ok(JSONObject info) {
                                    if (info == null) {
                                        toast("Manifest inválido ou addon não respondeu. Confira o link.");
                                        return;
                                    }
                                    if (info.optBoolean("configurationRequired", false)) {
                                        toast("Esse addon pede configuração: gere o link configurado na página dele e cole aqui.");
                                        return;
                                    }
                                    try {
                                        JSONArray cur = addonsStored();
                                        String base = info.optString("base");
                                        for (int j = 0; j < cur.length(); j++) {
                                            JSONObject a = cur.optJSONObject(j);
                                            if (a != null && jamManifestBase(
                                                    a.optString("base")).equals(base)) {
                                                toast("Esse addon já está na lista.");
                                                return;
                                            }
                                        }
                                        JSONObject a = new JSONObject();
                                        a.put("name", info.optString("name"));
                                        a.put("base", base);
                                        a.put("enabled", true);
                                        a.put("dubbedOnly",
                                            jamDubbedOnlyOrigin(info.optString("name")));
                                        cur.put(a);
                                        addonsSave(cur);
                                        toast(info.optString("name") + " adicionado · "
                                            + info.optInt("catalogs") + " catálogos");
                                    } catch (Exception ignored) {}
                                    settingsFocusTag = "set_addon_add";
                                    showSettings();
                                }});
                        }});
                }}));
            addSettingsRow(page, settingsInfo("Sua biblioteca",
                "Se o título estiver no seu Jellyfin, ele aparece como fonte no detalhe."));
            addSettingsRow(page, settingsRow("Jellyfin (URL do servidor)", "jelly_url", false,
                "Ex.: http://100.x.x.x:8096 (vazio desativa)", null));
            addSettingsRow(page, settingsRow("Jellyfin (chave de API)", "jelly_key", true,
                "Chave criada no painel do Jellyfin (vazio desativa)", null));
            addSettingsRow(page, settingsInfo("Outras fontes de filmes (sem addons)",
                "Pluto TV (acima) e Archive.org entram sozinhos na busca de fontes. "
                + "Abaixo: seu Plex, sua lista VOD e sua biblioteca do Real-Debrid "
                + "também viram fontes."));
            addSettingsRow(page, settingsRow("Plex (URL do servidor)", "plex_url", false,
                "Ex.: http://100.x.x.x:32400 (vazio desativa)", null));
            addSettingsRow(page, settingsRow("Plex (token)", "plex_token", true,
                "X-Plex-Token da sua conta/servidor (vazio desativa)", null));
            addSettingsRow(page, settingsRow("Minha lista VOD M3U (URL)", "vod_m3u_url", false,
                "URL de playlist M3U de filmes/séries (vazio desativa)",
                "A lista é procurada pelo nome do título ao abrir as fontes."));
        } else if (cat == 2) {
            page.addView(tv("Player de vídeo", 30, TXT, true));
            page.addView(tv("Como o filme, a série e a TV ao vivo tocam. OK alterna o valor.",
                15, MUT, false), lpM(-1, -2, 0, 8, 0, 22));
            addSettingsRow(page, cycleRow("set_player", "Player de vídeo",
                "set_player",
                new String[]{"Interno IPTV (novo)", "Interno Cinema",
                    "Interno Compacto", "Externo: VLC", "Externo: MX Player",
                    "Externo: Just Player", "Externo: mpv",
                    "Externo: escolher app"},
                "IPTV/Cinema/Compacto são interfaces do Lil Hub (motor Media3 + "
                + "FFmpeg p/ AC3/DTS). Externo abre o filme/canal no app escolhido "
                + "(VLC, MX, Just, mpv), com título, posição e legenda quando dá. "
                + "Vale pro Lil Cine e pra TV ao vivo.", 0));
            addSettingsRow(page, settingsInfo("Players externos detectados",
                externalPlayersSummary()));
            addSettingsRow(page, cycleRow("set_buffer", "Buffer de reprodução",
                "set_buffer",
                new String[]{"Rápido (começa já)", "Equilibrado", "Estável (internet fraca)"},
                "Rápido começa em ~0,5s. Estável carrega mais antes e trava menos. "
                + "Vale ao reabrir o app.", 0));
            addSettingsRow(page, cycleRow("set_decoder", "Decoder de áudio",
                "set_decoder",
                new String[]{"Automático", "Software primeiro", "Só hardware"},
                "Automático: hardware e, se não tiver (AC3/DTS no projetor), "
                + "FFmpeg do app. Vale ao reabrir o app.", 0));
            addSettingsRow(page, toggleRow("set_auto_source", "Próxima fonte automática",
                "set_auto_source",
                "Se a fonte falhar ou o canal cair, pula pra próxima sozinho.", true));
            addSettingsRow(page, toggleRow("set_auto_episode", "Próximo episódio automático",
                "set_auto_episode",
                "Ao terminar um episódio, já emenda o seguinte.", true));
            addSettingsRow(page, cycleRow("set_ctrl_hide", "Esconder controles",
                "set_ctrl_hide",
                new String[]{"3 segundos", "5 segundos", "8 segundos", "Nunca"},
                "Tempo até os controles do player sumirem sozinhos.", 1));
            // ctrl_hide guarda segundos de verdade (0=nunca): traduz indice
            final float[] speeds = {0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f};
            float curSpeed = prefs.getFloat("jam_speed", 1f);
            addSettingsRow(page, settingsValueRow("set_speed", "Velocidade do filme",
                (curSpeed == (int) curSpeed ? String.valueOf((int) curSpeed) : String.valueOf(curSpeed)) + "x",
                "Velocidade padrão de filmes e séries.",
                new View.OnClickListener() { public void onClick(View v) {
                    float cur = prefs.getFloat("jam_speed", 1f); int next = 0;
                    for (int i = 0; i < speeds.length; i++) if (speeds[i] == cur) next = (i + 1) % speeds.length;
                    prefs.edit().putFloat("jam_speed", speeds[next]).apply();
                    settingsFocusTag = "set_speed"; showSettings();
                }}));
            addSettingsRow(page, cycleRow("set_sub_default", "Legenda padrão",
                "set_sub_default",
                new String[]{"Automática", "Sempre ligada (PT)", "Sempre desligada"},
                "Automática: desligada no dublado, ligada no legendado.", 0));
            final float[] sizes = {18f, 21f, 24f, 28f, 32f};
            float curSize = prefs.getFloat("sub_size", 24f);
            addSettingsRow(page, settingsValueRow("set_subsize", "Tamanho da legenda",
                curSize <= 18 ? "Pequena" : curSize <= 21 ? "Média" : curSize <= 24 ? "Grande"
                    : curSize <= 28 ? "Muito grande" : "Enorme",
                "Tamanho do texto da legenda no player de filme.",
                new View.OnClickListener() { public void onClick(View v) {
                    float cur = prefs.getFloat("sub_size", 24f); int next = 0;
                    for (int i = 0; i < sizes.length; i++) if (sizes[i] == cur) next = (i + 1) % sizes.length;
                    prefs.edit().putFloat("sub_size", sizes[next]).apply();
                    jamApplySubStyle();
                    settingsFocusTag = "set_subsize"; showSettings();
                }}));
            int curBg = prefs.getInt("sub_bg", 0);
            addSettingsRow(page, settingsValueRow("set_subbg", "Fundo da legenda",
                curBg == 1 ? "Caixa escura" : curBg == 2 ? "Sombra" : "Sem fundo",
                "Ajuda a ler em cenas claras.",
                new View.OnClickListener() { public void onClick(View v) {
                    prefs.edit().putInt("sub_bg", (prefs.getInt("sub_bg", 0) + 1) % 3).apply();
                    jamApplySubStyle();
                    settingsFocusTag = "set_subbg"; showSettings();
                }}));
            boolean yellow = prefs.getInt("sub_color", TXT) != TXT;
            addSettingsRow(page, settingsValueRow("set_subcolor", "Cor da legenda",
                yellow ? "Amarela" : "Branca", "Cor do texto da legenda.",
                new View.OnClickListener() { public void onClick(View v) {
                    boolean y = prefs.getInt("sub_color", TXT) != TXT;
                    prefs.edit().putInt("sub_color", y ? TXT : 0xFFFFFF00).apply();
                    jamApplySubStyle();
                    settingsFocusTag = "set_subcolor"; showSettings();
                }}));
            int curPos = prefs.getInt("sub_pos", 0);
            addSettingsRow(page, settingsValueRow("set_subpos", "Posição da legenda",
                curPos == 1 ? "Meio" : curPos == 2 ? "Topo" : "Embaixo",
                "Onde a legenda aparece na tela do filme.",
                new View.OnClickListener() { public void onClick(View v) {
                    prefs.edit().putInt("sub_pos", (prefs.getInt("sub_pos", 0) + 1) % 3).apply();
                    jamApplySubStyle();
                    settingsFocusTag = "set_subpos"; showSettings();
                }}));
            long off = prefs.getLong("sub_offset", 0);
            addSettingsRow(page, settingsValueRow("set_suboff", "Sincronia da legenda",
                off == 0 ? "Sem ajuste" : (off > 0 ? "+" : "") + (off / 1000.0) + "s",
                "OK soma 0,5s (volta ao zero depois de +3s). No player dá para ajustar fino.",
                new View.OnClickListener() { public void onClick(View v) {
                    long o = prefs.getLong("sub_offset", 0) + 500;
                    if (o > 3000) o = -3000;
                    prefs.edit().putLong("sub_offset", o).apply();
                    settingsFocusTag = "set_suboff"; showSettings();
                }}));
        } else if (cat == 3) {
            page.addView(tv("Música", 30, TXT, true));
            page.addView(tv("Qualidade e comportamento da reprodução de música, sem PC.",
                15, MUT, false), lpM(-1, -2, 0, 8, 0, 22));
            addSettingsRow(page, cycleRow("set_audio_quality", "Qualidade do áudio",
                "set_audio_quality",
                new String[]{"Automática", "Econômica (AAC)", "Alta (Opus)"},
                "Alta usa Opus ~160k quando tiver; Econômica gasta menos internet.", 0));
            addSettingsRow(page, toggleRow("set_autoplay_radio", "Rádio automática",
                "set_autoplay_radio",
                "Depois da música clicada, continua com relacionadas novas sem parar.", true));
            addSettingsRow(page, settingsInfo("Fontes de música",
                "Proxy público provado primeiro, depois extrator local, SoundCloud "
                + "e JioSaavn. Tudo no aparelho, sem computador ligado."));
            addSettingsRow(page, settingsRow("Resolvedor opcional (URL)", "resolver_url", false,
                "URL do seu resolvedor, ex.: http://IP:8797/resolve (vazio desativa)",
                "Avançado e opcional: só último recurso. Não precisa para usar o app."));
        } else if (cat == 4) {
            page.addView(tv("TV ao vivo", 30, TXT, true));
            page.addView(tv("Fontes de canais e comportamento da grade. Ligar uma fonte recarrega os canais.",
                15, MUT, false), lpM(-1, -2, 0, 8, 0, 22));
            for (final String[] def : tvSourceDefs()) {
                addSettingsRow(page, settingsValueRow("set_" + def[0],
                    "Fonte: " + def[1],
                    prefs.getBoolean(def[0], def[3].equals("1")) ? "Ligada" : "Desligada",
                    def[0].equals("tv_src_samsung")
                        ? "Canais FAST brasileiros da Samsung TV Plus (lista pública)."
                    : def[0].equals("tv_src_lgbr")
                        ? "Só os canais brasileiros do LG Channels (filtrados da lista mundial)."
                    : def[0].equals("tv_src_pluto")
                        ? "Canais do Pluto TV Brasil, grátis com anúncios, sem conta. "
                            + "O catálogo segue o país da sua internet."
                    : def[0].equals("tv_src_fast")
                        ? "LG Channels do mundo inteiro (1286 canais). Desligado por "
                            + "padrão; o Brasil já entra na fonte LG Channels Brasil."
                    : "Lista pública de canais. Categorias trazem muitos canais "
                        + "internacionais e alguns fora do ar.",
                    new View.OnClickListener() { public void onClick(View v) {
                        boolean cur = prefs.getBoolean(def[0], def[3].equals("1"));
                        prefs.edit().putBoolean(def[0], !cur).apply();
                        tvAll = null;
                        settingsFocusTag = "set_" + def[0]; showSettings();
                    }}));
            }
            addSettingsRow(page, settingsRow("Minha playlist M3U (URL)", "tv_custom_m3u", false,
                "URL(s) de playlist M3U separadas por vírgula (vazio desativa)",
                "Sua lista IPTV entra junto na grade e na busca de canais."));
            addSettingsRow(page, settingsValueRow("set_tv_hide_dead", "Esconder canais fora do ar",
                prefs.getBoolean("set_tv_hide_dead", true) ? "Ligado" : "Desligado",
                "Canal que falhar ao tocar some da grade. Desligado só marca offline?.",
                new View.OnClickListener() { public void onClick(View v) {
                    prefs.edit().putBoolean("set_tv_hide_dead",
                        !prefs.getBoolean("set_tv_hide_dead", true)).apply();
                    tvAll = null;
                    settingsFocusTag = "set_tv_hide_dead"; showSettings();
                }}));
            addSettingsRow(page, settingsValueRow("set_tv_clear_dead", "Limpar canais marcados",
                "Limpar", "Esquece os canais marcados como fora do ar e mostra todos de novo.",
                new View.OnClickListener() { public void onClick(View v) {
                    prefs.edit().remove("tv_dead_urls").apply();
                    tvAll = null; toast("Marcações limpas");
                    settingsFocusTag = "set_tv_clear_dead"; showSettings();
                }}));
            String lastCh = prefs.getString("tv_last_channel", "");
            addSettingsRow(page, settingsInfo("Último canal assistido",
                lastCh.isEmpty() ? "Nenhum ainda." : lastCh
                    + " — fica em Seus canais e no topo da busca."));
        } else {
            page.addView(tv("Sobre", 30, TXT, true));
            page.addView(tv(PHONE ? "Lil Hub para celular, feito para o toque."
                : "Lil Hub para TV e projetor, feito para o controle.",
                15, MUT, false), lpM(-1, -2, 0, 8, 0, 22));
            addSettingsRow(page, settingsInfo("Lil Hub v" + appVersionName(),
                "Música, Lil Cine, TV ao vivo e rádio num lugar só. Sem conta, sem anúncios."));
            addSettingsRow(page, settingsInfo("Seus dados ficam aqui",
                "Perfil, gosto aprendido, favoritos, playlists, continuar assistindo "
                + "e configurações ficam salvos neste aparelho, nada em nuvem. "
                + "Tokens e links pessoais nunca saem daqui."));
            String lastCrash = prefs.getString("last_crash_saved", "");
            if (lastCrash != null && !lastCrash.isEmpty()) {
                String[] lines = lastCrash.split("\n");
                StringBuilder brief = new StringBuilder();
                for (int i = 0; i < Math.min(4, lines.length); i++)
                    brief.append(lines[i].trim()).append("\n");
                addSettingsRow(page, settingsInfo("Último fechamento inesperado",
                    brief.toString().trim()));
            }
            addSettingsRow(page, settingsInfo("Fontes",
                "Música por fontes públicas e extrator local; filmes pelo catálogo "
                + "Cinemeta, addons Stremio (King Cine/Kydra públicos PT-BR e os "
                + "seus) e Pluto TV; TV ao vivo por iptv-org, Samsung TV Plus "
                + "Brasil, LG Channels Brasil, Pluto TV Brasil, sua M3U e addons "
                + "de TV; rádio pela Radio Browser."));
        }
        return page;
    }
    void showSettings() {
        LinearLayout page = col();
        if (PHONE) pad(page, 36, 10, 36, 18); else pad(page, 56, 10, 56, 18);
        page.addView(tv("AJUSTES", 14, GREEN, true));
        page.addView(tv("Configurações", 36, TXT, true), lpM(-2, -2, 0, 4, 0, 2));
        page.addView(tv(PHONE ? "Escolha uma categoria e ajuste abaixo. Tudo salvo no aparelho."
            : "Escolha uma categoria à esquerda e ajuste à direita. Tudo salvo no aparelho.",
            14, MUT, false), lpM(-1, -2, 0, 0, 0, 18));
        LinearLayout split = PHONE ? col() : row();
        LinearLayout cats = PHONE ? row() : col();
        String[][] items = {
            {"◉  Perfil e recomendações", "Quem usa e o gosto aprendido"},
            {"▶  Lil Cine e addons", "Real-Debrid, addons Stremio e Jellyfin"},
            {"🎬  Player de vídeo", "Buffer, decoder, controles e legenda"},
            {"♪  Música", "Qualidade do áudio e rádio automática"},
            {"📺  TV ao vivo", "Fontes de canais e sua playlist M3U"},
            {"ⓘ  Sobre", "Versão, dados e fontes"}};
        for (int i = 0; i < items.length; i++) {
            final int idx = i;
            LinearLayout b = col();
            b.setTag("set_cat" + i);
            pad(b, 24, 18, 24, 18);
            boolean active = settingsCategory == i;
            focusable(b, active ? 0xFF12351F : CARD, 16);
            TextView name = tv(items[i][0], 17, active ? GREEN : TXT, true);
            name.setMaxLines(2);
            b.addView(name);
            b.addView(tv(items[i][1], 13, MUT, false), lpM(-1, -2, 0, 5, 0, 2));
            b.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                settingsCategory = idx;
                settingsFocusTag = "set_cat" + idx;
                showSettings();
            }});
            if (PHONE) {
                // chip compacto: so o nome, sem subtitulo
                b.removeViewAt(1);
                cats.addView(b, lpM(-2, -2, 0, 0, 12, 0));
            } else cats.addView(b, lpM(-1, -2, 0, 0, 0, 12));
        }
        if (PHONE) split.addView(hRow(cats), lpM(-1, -2, 0, 0, 0, 14));
        else split.addView(cats, lpM(s(470), -1, 0, 0, 34, 0));
        ScrollView panel = new ScrollView(this);
        panel.setBackgroundColor(BG);
        panel.setFillViewport(true);
        panel.setClipChildren(true); panel.setClipToPadding(true);
        panel.addView(settingsPanel(settingsCategory), new ViewGroup.LayoutParams(-1, -2));
        split.addView(panel, PHONE ? lpM(-1, 0, 0, 0, 0, 0) : lpM(0, -1, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) panel.getLayoutParams()).weight = 1;
        page.addView(split, lpM(-1, 0, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) split.getLayoutParams()).weight = 1;
        setContent(page, "settings");
        final String tag = settingsFocusTag;
        settingsFocusTag = null;
        ui.post(new Runnable() { public void run() {
            if (!screen.equals("settings")) return;
            View f = tag == null ? null : page.findViewWithTag(tag);
            if (f == null) f = page.findViewWithTag("set_cat" + settingsCategory);
            if (f != null) f.requestFocus();
        }});
    }

    // ---------- player ----------
    Song currentSong() {
        return qIndex >= 0 && qIndex < queue.size() ? queue.get(qIndex) : null;
    }
    void playQueue(List<Song> songs, int idx) { playQueue(songs, idx, MODE_RADIO); }
    void playQueue(List<Song> songs, int idx, int mode) {
        if (songs == null || songs.isEmpty() || idx < 0 || idx >= songs.size()) return;
        if (!prefs.getBoolean("set_autoplay_radio", true)) mode = MODE_ORDERED;
        queueGen++; relatedRound = 0; fetchingRelated = false; pendingAdvance = false;
        if (mode == MODE_ORDERED) {
            queue = new ArrayList<>(songs); qIndex = idx;
        } else {
            // Radio: so a musica clicada entra; o resto da fila sao
            // relacionadas novas buscadas na hora (nunca o historico).
            queue = new ArrayList<>(); queue.add(songs.get(idx)); qIndex = 0;
        }
        android.util.Log.i("JammifyTV", "playQueue modo=" + (mode == MODE_ORDERED ? "ordenado" : "radio")
            + " fila=" + queue.size() + " idx=" + qIndex + " " + songs.get(idx).title);
        playCurrent();
        if (prefs.getBoolean("set_autoplay_radio", true)) ensureRelated();
    }
    // ---------- autoplay: relacionadas / radio infinita ----------
    String normTitle(String s) {
        if (s == null) return "";
        String x = s.toLowerCase(Locale.ROOT);
        x = x.replaceAll("\\([^)]*\\)", " ").replaceAll("\\[[^]]*\\]", " ");
        x = x.replaceAll("[^a-z0-9 ]", " ").replaceAll("\\s+", " ").trim();
        return x;
    }
    boolean relatedWanted(Song x, java.util.Set<String> seenIds, java.util.Set<String> seenTitles) {
        if (x == null || x.id == null || x.id.isEmpty()) return false;
        if (seenIds.contains(x.id)) return false;
        String nt = normTitle(x.title);
        if (!nt.isEmpty() && seenTitles.contains(nt)) return false;
        String lt = (x.title == null ? "" : x.title.toLowerCase(Locale.ROOT));
        String[] bad = {"karaoke", "instrumental", "lyrics", "sped up", "slowed",
            "nightcore", "8d audio", "reaction", "cover", "tribute", "backing track"};
        for (String b : bad) if (lt.contains(b)) return false;
        if (x.duration > 0 && (x.duration < 45 || x.duration > 900)) return false;
        return true;
    }
    void ensureRelated() {
        if (!prefs.getBoolean("set_autoplay_radio", true)) return;
        if (queue.isEmpty() || fetchingRelated) return;
        if (queue.size() - qIndex > 6) return; // fila ainda tem folego
        final Song seed = queue.get(queue.size() - 1);
        final int gen = queueGen;
        final int round = relatedRound++;
        fetchingRelated = true;
        android.util.Log.i("JammifyTV", "autoplay buscando relacionadas seed=" + seed.title
            + " artista=" + seed.artist + " round=" + round);
        fetchRelated(seed, round, new Cb<List<Song>>() {
            public void ok(List<Song> found) {
                if (gen != queueGen) return;
                fetchingRelated = false;
                java.util.Set<String> seenIds = new java.util.HashSet<>();
                java.util.Set<String> seenTitles = new java.util.HashSet<>();
                for (Song q : queue) { seenIds.add(q.id); seenTitles.add(normTitle(q.title)); }
                for (int i = 0; i < Math.min(20, sessionPlayed.size()); i++) seenIds.add(sessionPlayed.get(i));
                List<Song> hist = historySongs();
                for (int i = 0; i < Math.min(20, hist.size()); i++) seenIds.add(hist.get(i).id);
                int added = 0;
                if (found != null) found = sortByTaste(found);
                if (found != null) for (Song x : found) {
                    if (!relatedWanted(x, seenIds, seenTitles)) continue;
                    seenIds.add(x.id); seenTitles.add(normTitle(x.title));
                    queue.add(x); added++;
                    if (added >= 15) break;
                }
                Song nx = qIndex + 1 < queue.size() ? queue.get(qIndex + 1) : null;
                android.util.Log.i("JammifyTV", "autoplay relacionadas +" + added
                    + " fila=" + queue.size() + " proxima=" + (nx == null ? "-" : nx.title));
                refreshPlayerBar(); refreshUpNext();
                if (pendingAdvance) {
                    if (qIndex + 1 < queue.size()) {
                        pendingAdvance = false;
                        qIndex++; playCurrent(); ensureRelated();
                    } else if (round < 3) {
                        ensureRelated(); // outra consulta, mantendo o avanco pendente
                    } else {
                        pendingAdvance = false;
                        toast("Sem próximas relacionadas agora.");
                    }
                } else if (added == 0 && round < 3 && queue.size() - qIndex <= 2) {
                    ensureRelated(); // tenta outra consulta antes de desistir
                }
            }
        });
    }
    void fetchRelated(final Song seed, final int round, final Cb<List<Song>> cb) {
        final List<Song> out = new ArrayList<>();
        String artist = seed.artist == null ? "" : seed.artist.split(",")[0].trim();
        // consultas rotativas p/ nao devolver sempre o mesmo lote
        final String[] queries;
        if (round % 4 == 0) queries = new String[]{artist + " official audio", artist + " hits"};
        else if (round % 4 == 1) queries = new String[]{artist + " mix playlist", seed.title + " " + artist + " similar"};
        else if (round % 4 == 2) {
            String seedA = taste != null && taste.enabled() ? taste.seedArtist() : "";
            queries = seedA != null && !seedA.isEmpty() && !seedA.equalsIgnoreCase(artist)
                ? new String[]{artist + " top songs", seedA + " hits oficial"}
                : new String[]{artist + " top songs", "musicas parecidas com " + artist};
        }
        else queries = new String[]{artist + " featuring", artist + " official video"};
        final int[] step = {0};
        final Cb<List<Song>>[] nextQuery = new Cb[1];
        nextQuery[0] = new Cb<List<Song>>() {
            public void ok(List<Song> ignored) {
                if (out.size() >= 18 || step[0] >= queries.length) { cb.ok(out); return; }
                String q = queries[step[0]++];
                if (q.trim().isEmpty()) { ok(null); return; }
                searchSongs(q, 20, new Cb<List<Song>>() {
                    public void ok(List<Song> songs) {
                        if (songs != null) out.addAll(songs);
                        nextQuery[0].ok(null);
                    }
                });
            }
        };
        // 1) recomendados do proprio video (Invidious), se for YouTube
        if ("yt".equals(seed.source) && seed.id != null && seed.id.length() == 11 && round == 0) {
            getJson(INVIDIOUS[0] + "/api/v1/videos/" + seed.id, new Cb<JSONObject>() {
                public void ok(JSONObject o) {
                    JSONArray rec = o == null ? null : o.optJSONArray("recommendedVideos");
                    if (rec != null) for (int i = 0; i < rec.length() && out.size() < 18; i++) {
                        JSONObject v = rec.optJSONObject(i);
                        if (v == null || v.optString("videoId").isEmpty()) continue;
                        if (v.optBoolean("liveNow")) continue;
                        int dur = v.optInt("lengthSeconds");
                        if (dur <= 0 || dur > 900) continue;
                        out.add(parseYtVideo(v));
                    }
                    android.util.Log.i("JammifyTV", "autoplay recomendados=" + out.size());
                    nextQuery[0].ok(null);
                }
            });
        } else nextQuery[0].ok(null);
    }
    void playCurrent() {
        final Song x = currentSong();
        android.util.Log.i("JammifyTV", "playCurrent idx=" + qIndex + " " + (x == null ? "null" : x.title));
        if (x == null) return;
        nowKind = "music"; nowItem = null;
        sessionPlayed.remove(x.id); sessionPlayed.add(0, x.id);
        while (sessionPlayed.size() > 40) sessionPlayed.remove(sessionPlayed.size() - 1);
        curCands = new ArrayList<>(); curCand = -1; curSource = "";
        showLoading();
        refreshPlayerBar();
        if (!"yt".equals(x.source)) {
            String u = streamUrl(x);
            if (u == null) { onAllSourcesFailed(); return; }
            curCands.add(new Cand(u, "jiosaavn"));
            // fallback: busca a mesma música no YouTube e resolve local
            curCand = 0; playCandidate();
            addHistory(x);
            if (expandedOpen) showExpanded();
            return;
        }
        playReqAt = System.currentTimeMillis(); playGen++;
        optimisticTried = false; cascadeTried = false;
        resumePosMs = 0; bufferingSince = 0;
        // PLAY OTIMISTA (v1.9.6): a primaria (proxy Invidious) ja
        // provou que toca; a sonda alem de 1 MiB antes do play era
        // o que restava dos 5-8s (a instancia busca o pedaco, e o
        // player reabria a URL do zero). Toca direto no itag 140
        // (AAC menor, comeca antes); watchdog de 5s, erro do player
        // e stall de 7s caem pra proxima fonte/cascata completa,
        // preservando a posicao. Cache quente ou proxy que falhou
        // ha pouco seguem o caminho com sonda de sempre.
        List<Cand> hit = candCache.get(x.id);
        Long hitAt = candCacheAt.get(x.id);
        boolean cacheHot = hit != null && hitAt != null
            && System.currentTimeMillis() - hitAt < 30 * 60 * 1000L;
        if (!cacheHot && proxyHealthy()) {
            optimisticTried = true;
            curCands = invidiousCands(x.id); curCand = 0;
            android.util.Log.i("JammifyTV", "play otimista " + x.id + " sem sonda");
            playCandidate();
            addHistory(x);
            prefetchNext();
            if (expandedOpen) showExpanded();
            return;
        }
        resolving = true; cascadeTried = true; refreshPlayerBar();
        resolveCandidates(x, new Cb<List<Cand>>() {
            public void ok(List<Cand> cands) {
                resolving = false;
                if (currentSong() != x) return;
                curCands = cands; curCand = 0;
                if (cands.isEmpty()) { onAllSourcesFailed(); return; }
                playCandidate();
                addHistory(x);
                prefetchNext();
                if (expandedOpen) showExpanded();
            }
        });
    }
    void setSource(String url) { setSource(url, null); }
    void setSource(String url, String ua) { setSource(url, ua, null); }
    void setSource(String url, String ua, java.util.Map<String,String> headers) {
        if (url == null || url.isEmpty()) {
            android.util.Log.e("JammifyTV", "setSource sem URL");
            hideLoading(); toast("Fonte sem endereço de reprodução.");
            return;
        }
        // proxyHeaders do addon (King Cine etc.): Referer/Origin vao
        // como header padrao e o User-Agent vira o UA do player
        // (duplicar UA em defaultProperties conflita).
        java.util.Map<String,String> hdrs = null;
        String effUa = ua;
        if (headers != null && !headers.isEmpty()) {
            hdrs = new java.util.HashMap<>();
            for (Map.Entry<String,String> e : headers.entrySet()) {
                if (e.getKey() != null && e.getKey().equalsIgnoreCase("User-Agent")
                        && e.getValue() != null && !e.getValue().isEmpty())
                    effUa = e.getValue();
                else if (e.getKey() != null && e.getValue() != null)
                    hdrs.put(e.getKey(), e.getValue());
            }
        }
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setUserAgent(effUa != null && !effUa.isEmpty() ? effUa : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36")
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(4000).setReadTimeoutMs(10000);
        if (hdrs != null && !hdrs.isEmpty())
            http.setDefaultRequestProperties(hdrs);
        // DefaultDataSource abre http(s) E file:// (cache local googlevideo);
        // so HTTP puro rejeitava o arquivo baixado com IO_UNSPECIFIED
        DefaultDataSource.Factory f = new DefaultDataSource.Factory(this, http);
        String lowUrl = url.toLowerCase(Locale.ROOT);
        if (lowUrl.contains(".m3u8") || lowUrl.contains("/m3u8/")
                || lowUrl.contains("master.txt") || lowUrl.contains("playlist"))
            player.setMediaSource(new HlsMediaSource.Factory(f).createMediaSource(MediaItem.fromUri(url)));
        else
            player.setMediaSource(new ProgressiveMediaSource.Factory(f)
                .createMediaSource(MediaItem.fromUri(url)));
    }
    void playStreamItem(Item it, String kind) {
        nowKind = kind; nowItem = it;
        if (taste != null && kind.equals("radio"))
            taste.recordChannel(it.title, it.sub, 0.6);
        setSource(it.url, null, it.headers);
        player.prepare(); player.play();
        refreshPlayerBar();
    }
    void onSongEnded() {
        Song done = currentSong();
        if (done != null && taste != null)
            taste.recordSong(done.id, songTitle(done), songArtist(done), done.album, 1.5, "complete");
        if (repeat == 2) {
            if (done != null && taste != null)
                taste.recordSong(done.id, songTitle(done), songArtist(done), done.album, 1.0, "repeat");
            player.seekTo(0); player.play(); return;
        }
        nextSong(true);
    }
    void nextSong(boolean auto) {
        if (queue.isEmpty()) return;
        if (!auto && taste != null) {
            Song cur = currentSong();
            long pos = player.getCurrentPosition(), dur = player.getDuration();
            // Pulo rapido = sinal negativo; pulo no fim nao pune.
            if (cur != null && pos < 30000 && (dur <= 0 || pos < dur / 4))
                taste.recordSong(cur.id, songTitle(cur), songArtist(cur), cur.album, -1.2, "skip");
        }
        if (shuffle && queue.size() > 1) {
            int pick = qIndex;
            for (int tries = 0; tries < 12 && pick == qIndex; tries++)
                pick = new Random().nextInt(queue.size());
            qIndex = pick;
            playCurrent(); ensureRelated(); return;
        }
        if (qIndex + 1 < queue.size()) {
            qIndex++;
            android.util.Log.i("JammifyTV", "next idx=" + qIndex + "/" + queue.size()
                + " " + queue.get(qIndex).title);
            playCurrent(); ensureRelated(); return;
        }
        // fim da fila: autoplay busca relacionadas e continua (sem voltar
        // pro comeco/historico). Repeat-all e a unica excecao.
        if (repeat == 1) { qIndex = 0; playCurrent(); return; }
        pendingAdvance = true;
        showLoading();
        if (!fetchingRelated) ensureRelated();
        refreshPlayerBar(); refreshUpNext();
    }
    void prevSong() {
        if (player.getCurrentPosition() > 4000 || qIndex <= 0) { player.seekTo(0); return; }
        qIndex--;
        playCurrent(); refreshUpNext();
    }
    void togglePlay() {
        if (player.isPlaying()) { player.pause(); hideLoading(); } else player.play();
        refreshPlayerBar();
    }
    TextView barTitle, barSub, barPlay, barTime;
    SeekBar barSeek;
    ImageView barCover;
    TextView barHeart;
    // Mini player do canto (menus fora de home/musica)
    TextView miniTitle, miniSub, miniPlay, miniHeart;
    SeekBar miniSeek;
    ImageView miniCover;
    boolean fullPlayerScreen() {
        return screen.equals("home") || screen.equals("music");
    }
    // Busca do menu ocupando o lugar da barra do player nos menus
    // onde o player vira mini no canto. Home/Musica: player completo
    // continua (a busca da Musica fica logo abaixo dele, no conteudo).
    void updateSearchBar() {
        if (searchBarHost == null) return;
        String label = null, mode = null;
        Runnable back = null;
        if (screen.equals("jamflix")) {
            label = "\u2315  Buscar filme ou s\u00e9rie"; mode = "cine";
            back = new Runnable() { public void run() { showJamflix(); } };
        } else if (screen.equals("tv") || screen.equals("tvcat")) {
            label = "\u2315  Buscar canal"; mode = "tv";
            back = new Runnable() { public void run() { showTv(); } };
        } else if (screen.equals("library") || screen.equals("community")
                || screen.equals("radio") || screen.equals("mood")
                || screen.equals("playlists") || screen.equals("liked")
                || screen.equals("recent") || screen.equals("localplaylist")
                || screen.equals("album") || screen.equals("artist")
                || screen.equals("playlist")) {
            label = "\u2315  Buscar m\u00fasica, \u00e1lbum ou artista"; mode = "music";
            final String scr = screen;
            back = new Runnable() { public void run() { go(scr.equals("album")
                || scr.equals("artist") || scr.equals("playlist") ? "music" : scr); } };
        }
        searchBarHost.removeAllViews(); searchBarPill = null;
        if (label == null) { searchBarHost.setVisibility(View.GONE); return; }
        searchBarHost.setVisibility(View.VISIBLE);
        TextView pill = (TextView) searchPill(label, mode, back);
        searchBarPill = pill;
        pill.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, 17 * S * 1.9f);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pad(pill, 36, 16, 36, 16);
        FrameLayout.LayoutParams pp = new FrameLayout.LayoutParams(-1, -1);
        if (PHONE) pp.setMargins(s(36), s(8), s(36), s(8));
        else pp.setMargins(s(64), s(10), s(64), s(10));
        searchBarHost.addView(pill, pp);
    }
    void refreshPlayerBar() {
        if (PHONE) {
            playerBarHost.setVisibility(View.GONE);
            if (nowKind.isEmpty() || expandedOpen || jamPlayerOpen) {
                phoneMiniHost.removeAllViews();
                phoneMiniHost.setVisibility(View.GONE);
                return;
            }
            phoneMiniHost.setVisibility(View.VISIBLE);
            if (phoneMiniHost.getChildCount() == 0) buildMiniPlayer(phoneMiniHost);
        } else if (nowKind.isEmpty()) {
            playerBarHost.removeAllViews();
            playerBarHost.setVisibility(View.GONE);
            if (miniPlayerHost != null) {
                miniPlayerHost.removeAllViews();
                miniPlayerHost.setVisibility(View.GONE);
            }
            return;
        }
        // Barra completa em cima SO na tela inicial e na Musica.
        // Nos outros menus, mini player no canto superior direito
        // (onde ficavam hora/data) pra aproveitar melhor a tela.
        boolean full = !PHONE && fullPlayerScreen();
        if (!PHONE) {
            playerBarHost.setVisibility(full ? View.VISIBLE : View.GONE);
            if (miniPlayerHost != null)
                miniPlayerHost.setVisibility(full ? View.GONE : View.VISIBLE);
        }
        if (full && playerBarHost.getChildCount() == 0) buildPlayerBar();
        if (!PHONE && !full && miniPlayerHost != null && miniPlayerHost.getChildCount() == 0)
            buildMiniPlayer(miniPlayerHost);
        String title = "", sub = "", img = "";
        Song x = nowKind.equals("music") ? currentSong() : null;
        if (x != null) { title = songTitle(x) + " \u2014 " + songArtist(x);
            Song nx = qIndex + 1 < queue.size() ? queue.get(qIndex + 1) : null;
            sub = resolving ? "Carregando stream\u2026"
                : "Tocando agora" + (nx != null ? " \u00b7 a seguir: " + songTitle(nx) + " \u2014 " + songArtist(nx) : "");
            img = x.image; }
        else if (nowItem != null) { title = nz(nowItem.title); sub = nz(nowItem.sub); img = nz(nowItem.image); }
        if (barTitle != null) {
            barTitle.setText(title); barSub.setText(sub);
            if (barHeart != null && x != null) {
                barHeart.setText(isLiked(x) ? "\u2665" : "\u2661");
                barHeart.setTextColor(isLiked(x) ? GREEN : MUT);
            }
            loadImg(barCover, img, s(72));
            barPlay.setText(resolving ? "\u2026" : (player.isPlaying() ? "\u275a\u275a" : "\u25b6"));
        }
        if (miniTitle != null) {
            miniTitle.setText(title);
            miniSub.setText(x != null ? songArtist(x)
                : nowKind.equals("tv") ? "TV ao vivo" : sub);
            if (miniHeart != null) {
                miniHeart.setVisibility(x != null ? View.VISIBLE : View.GONE);
                if (x != null) {
                    miniHeart.setText(isLiked(x) ? "\u2665" : "\u2661");
                    miniHeart.setTextColor(isLiked(x) ? GREEN : MUT);
                }
            }
            loadImg(miniCover, img, s(52));
            miniPlay.setText(resolving ? "\u2026" : (player.isPlaying() ? "\u275a\u275a" : "\u25b6"));
        }
        refreshProgress();
    }
    View miniBtn(String label, float size, int color, int bg, View.OnClickListener click) {
        TextView v = tv(label, size, color, true);
        v.setGravity(Gravity.CENTER);
        pad(v, 10, 8, 10, 8);
        focusable(v, bg, 40);
        v.setOnClickListener(click);
        return v;
    }
    void openNowPlaying() {
        if (nowKind.equals("music")) showExpanded();
        else if (nowKind.equals("tv")) showTvPlayer();
        else if (nowKind.equals("jam")) showJamPlayer();
    }
    void buildMiniPlayer(final FrameLayout host) {
        LinearLayout bar = col();
        bar.setBackground(roundStroke(0xF2161616, 40, 0xFF333333, 2));
        pad(bar, 18, 10, 18, 14);
        bar.setClipChildren(false); bar.setClipToPadding(false);
        LinearLayout r = row();
        r.setGravity(Gravity.CENTER_VERTICAL);
        miniCover = new ImageView(this);
        miniCover.setScaleType(ImageView.ScaleType.CENTER_CROP);
        miniCover.setBackground(round(CARD2, 8));
        r.addView(miniCover, lp(s(52), s(52)));
        LinearLayout t = col();
        miniTitle = tv("", 15, TXT, true);
        miniTitle.setMaxLines(1); miniTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        miniSub = tv("", 12, MUT, false);
        miniSub.setMaxLines(1); miniSub.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.addView(miniTitle); t.addView(miniSub);
        focusable(t, 0x00000000, 12);
        t.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { openNowPlaying(); } });
        r.addView(t, lpM(0, -2, 12, 0, 4, 0));
        ((LinearLayout.LayoutParams) t.getLayoutParams()).weight = 1;
        r.addView(miniBtn("\u23ee", 18, TXT, 0x00000000, new View.OnClickListener() {
            public void onClick(View v) {
                if (nowKind.equals("music")) prevSong(); else if (nowKind.equals("tv")) tvZap(-1);
                else if (nowKind.equals("jam")) jamSeekTo(jamEffectivePos() - 10000);
            }}));
        miniPlay = (TextView) miniBtn("\u25b6", 20, TXT, GREEN, new View.OnClickListener() {
            public void onClick(View v) { togglePlay(); } });
        r.addView(miniPlay, lp(s(58), s(58)));
        r.addView(miniBtn("\u23ed", 18, TXT, 0x00000000, new View.OnClickListener() {
            public void onClick(View v) {
                if (nowKind.equals("music")) nextSong(false); else if (nowKind.equals("tv")) tvZap(1);
                else if (nowKind.equals("jam")) jamSeekTo(jamEffectivePos() + 10000);
            }}));
        miniHeart = (TextView) miniBtn("\u2661", 19, MUT, 0x00000000,
            new View.OnClickListener() {
            public void onClick(View v) { Song c = currentSong(); if (c != null) toggleLike(c); }
        });
        r.addView(miniHeart);
        bar.addView(r);
        if (PHONE) {
            // Toque no mini player (fora dos botoes) abre a tela cheia.
            bar.setClickable(true);
            bar.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { openNowPlaying(); } });
            miniCover.setClickable(true);
            miniCover.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { openNowPlaying(); } });
        }
        miniSeek = new SeekBar(this);
        miniSeek.setFocusable(false); // so visual, igual a barra completa
        // Bolinha de andamento inteira: thumb pequeno + respiro nas
        // pontas e altura suficiente (antes saia cortada).
        GradientDrawable thumb = new GradientDrawable();
        thumb.setShape(GradientDrawable.OVAL); thumb.setColor(GREEN);
        thumb.setSize(s(18), s(18));
        miniSeek.setThumb(thumb);
        miniSeek.setThumbOffset(s(9));
        miniSeek.setPadding(s(12), 0, s(12), 0);
        miniSeek.setSplitTrack(false);
        bar.addView(miniSeek, lpM(-1, s(32), 2, 4, 2, 2));
        host.removeAllViews();
        FrameLayout.LayoutParams blp = new FrameLayout.LayoutParams(-1, -1);
        if (PHONE) blp.setMargins(s(20), s(8), s(20), s(8));
        host.addView(bar, blp);
    }
    void refreshProgress() {
        long dur = nowKind.equals("jam") ? jamEffectiveDur() : player.getDuration();
        long pos = nowKind.equals("jam") ? jamEffectivePos() : player.getCurrentPosition();
        if (barSeek != null && dur > 0) {
            barSeek.setMax((int) (dur / 1000)); barSeek.setProgress((int) (pos / 1000));
        }
        if (miniSeek != null && dur > 0) {
            miniSeek.setMax((int) (dur / 1000)); miniSeek.setProgress((int) (pos / 1000));
        }
        if (barTime != null)
            barTime.setText(nowKind.equals("tv") ? "AO VIVO" : fmtTime(pos) + " / " + fmtTime(Math.max(dur, 0)));
    }
    View ctrlBtn(String label, float size, int color, View.OnClickListener click) {
        return ctrlBtn(label, size, color, 0x00000000, click);
    }
    View ctrlBtn(String label, float size, int color, int bg, View.OnClickListener click) {
        TextView v = tv(label, size, color, true);
        v.setGravity(Gravity.CENTER);
        pad(v, 18, 12, 18, 12);
        focusable(v, bg, 40);
        v.setOnClickListener(click);
        return v;
    }
    void buildPlayerBar() {
        LinearLayout bar = row();
        bar.setBackground(roundStroke(0xF2161616, 44, 0xFF333333, 2));
        bar.setGravity(Gravity.CENTER_VERTICAL);
        pad(bar, 30, 12, 30, 12);
        barCover = new ImageView(this);
        barCover.setScaleType(ImageView.ScaleType.CENTER_CROP);
        barCover.setBackground(round(CARD2, 8));
        bar.addView(barCover, lp(s(72), s(72)));
        LinearLayout t = col();
        barTitle = tv("", 17, TXT, true);
        barTitle.setMaxLines(1); barTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        barSub = tv("", 13, MUT, false);
        barSub.setMaxLines(1); barSub.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.addView(barTitle); t.addView(barSub);
        focusable(t, 0x00000000, 12);
        t.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            if (nowKind.equals("music")) showExpanded();
            else if (nowKind.equals("tv")) showTvPlayer();
            else if (nowKind.equals("jam")) showJamPlayer();
        }});
        bar.addView(t, lpM(s(400), -2, 16, 0, 6, 0));
        bar.addView(ctrlBtn("⏮", 22, TXT, new View.OnClickListener() { public void onClick(View v) {
            if (nowKind.equals("music")) prevSong(); else if (nowKind.equals("tv")) tvZap(-1);
            else if (nowKind.equals("jam")) jamSeekTo(jamEffectivePos() - 10000);
        }}));
        barPlay = (TextView) ctrlBtn("▶", 26, TXT, GREEN, new View.OnClickListener() { public void onClick(View v) { togglePlay(); } });
        bar.addView(barPlay, lp(s(76), s(76)));
        bar.addView(ctrlBtn("⏭", 22, TXT, new View.OnClickListener() { public void onClick(View v) {
            if (nowKind.equals("music")) nextSong(false); else if (nowKind.equals("tv")) tvZap(1);
            else if (nowKind.equals("jam")) jamSeekTo(jamEffectivePos() + 10000);
        }}));
        barHeart = (TextView) ctrlBtn("♡", 24, MUT, new View.OnClickListener() {
            public void onClick(View v) { Song c = currentSong(); if (c != null) toggleLike(c); }
        });
        bar.addView(barHeart);
        barSeek = new SeekBar(this);
        barSeek.setFocusable(false); // visual na barra; seek no expandido
        barSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar sb, int p, boolean user) {
                if (user && nowKind.equals("music")) player.seekTo(p * 1000L);
            }
            public void onStartTrackingTouch(SeekBar sb) {}
            public void onStopTrackingTouch(SeekBar sb) {}
        });
        bar.addView(barSeek, lpM(0, -2, 24, 0, 16, 0));
        ((LinearLayout.LayoutParams) barSeek.getLayoutParams()).weight = 1;
        barTime = tv("", 13, MUT, false);
        bar.addView(barTime);
        bar.addView(ctrlBtn("⤢ Abrir", 17, TXT, new View.OnClickListener() { public void onClick(View v) {
            if (nowKind.equals("music")) showExpanded();
            else if (nowKind.equals("tv")) showTvPlayer();
            else if (nowKind.equals("jam")) showJamPlayer();
        }}));
        playerBarHost.removeAllViews();
        FrameLayout.LayoutParams blp = new FrameLayout.LayoutParams(-1, -1);
        blp.setMargins(s(48), s(6), s(48), s(6));
        playerBarHost.addView(bar, blp);
    }

    // ---------- player expandido + letras ----------
    // Conceito 4 aprovado (minimalista cinematografico), fiel a previa:
    // fundo da arte, verso atual grande a direita, capa + titulo embaixo
    // a esquerda, seek em largura total e controles centralizados.
    // Nada cortado: tudo dentro das margens seguras (72px).
    TextView expTitle, expArtist, expPlay, expTime, expDur, expShuffle, expRepeat, expHeart, expNext;
    TextView expLyricNow, expLyricNext, expSource;
    SeekBar expSeek;
    List<long[]> lyricTimes = new ArrayList<>();
    List<String> lyricLines = new ArrayList<>();
    List<String> plainLines = new ArrayList<>();
    int lyricIdx = -1;
    void showExpanded() {
        Song x = currentSong(); if (x == null) return;
        expandedOpen = true;
        FrameLayout fr = new FrameLayout(this);
        fr.setBackgroundColor(0xFF0A0505);
        ImageView bg = new ImageView(this);
        bg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        bg.setAlpha(0.45f);
        fr.addView(bg, new FrameLayout.LayoutParams(-1, -1));
        loadImg(bg, img500(x.image), s(768));
        // veu escuro pra leitura (degrade transparente -> preto)
        View veil = new View(this);
        veil.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{0x66000000, 0x33000000, 0xE6000000}));
        fr.addView(veil, new FrameLayout.LayoutParams(-1, -1));

        LinearLayout page = col();
        if (PHONE) pad(page, 40, 36, 40, 32); else pad(page, 64, 32, 64, 32);
        // topo: logo a esquerda
        LinearLayout head = row();
        head.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout headL = col();
        headL.addView(tv("LIL HUB ●", 24, TXT, true));
        headL.addView(tv("Música · tela cheia", 14, MUT, false), lpM(-2, -2, 0, 2, 0, 0));
        head.addView(headL);
        LinearLayout spacer = col();
        head.addView(spacer, lpM(0, 1, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) spacer.getLayoutParams()).weight = 1;
        // Sem indicativo de fonte no player de musica em tela cheia
        // (pedido dele 16/12); a fonte continua no player de filme.
        expSource = null;
        page.addView(head);

        // verso atual grande a direita (como na previa)
        LinearLayout lyricCol = col();
        lyricCol.setGravity(PHONE ? Gravity.LEFT : Gravity.RIGHT);
        expLyricNow = tv("Buscando letra…", PHONE ? 28 : 34, TXT, true);
        expLyricNow.setGravity(PHONE ? Gravity.LEFT : Gravity.RIGHT);
        expLyricNow.setMaxLines(3);
        expLyricNow.setEllipsize(android.text.TextUtils.TruncateAt.END);
        lyricCol.addView(expLyricNow, lpM(PHONE ? -1 : s(900), -2, 0, 0, 0, 14));
        View underline = new View(this);
        underline.setBackground(round(GREEN, 3));
        LinearLayout uRow = row(); uRow.setGravity(PHONE ? Gravity.LEFT : Gravity.RIGHT);
        uRow.addView(underline, lp(s(110), s(6)));
        lyricCol.addView(uRow, lpM(-1, -2, 0, 0, 0, 16));
        expLyricNext = tv("", 19, 0xFFBBBBBB, false);
        expLyricNext.setGravity(PHONE ? Gravity.LEFT : Gravity.RIGHT);
        expLyricNext.setMaxLines(2);
        expLyricNext.setEllipsize(android.text.TextUtils.TruncateAt.END);
        lyricCol.addView(expLyricNext, lpM(PHONE ? -1 : s(900), -2, 0, 0, 0, 0));
        page.addView(lyricCol, lpM(-1, -2, 0, 54, 0, 0));

        LinearLayout spring = col();
        page.addView(spring, lpM(-1, 0, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) spring.getLayoutParams()).weight = 1;

        // capa + titulo/artista/curtida embaixo a esquerda
        LinearLayout mid = PHONE ? col() : row();
        if (!PHONE) mid.setGravity(Gravity.CENTER_VERTICAL);
        ImageView cover = new ImageView(this);
        cover.setScaleType(ImageView.ScaleType.CENTER_CROP);
        cover.setBackground(round(CARD2, 16));
        if (PHONE) {
            LinearLayout coverWrap = row();
            coverWrap.setGravity(Gravity.CENTER);
            coverWrap.addView(cover, lp(s(560), s(560)));
            mid.addView(coverWrap, lpM(-1, -2, 0, 6, 0, 28));
            loadImg(cover, img500(x.image), s(560));
        } else {
            mid.addView(cover, lp(s(288), s(288)));
            loadImg(cover, img500(x.image), s(288));
        }
        LinearLayout meta = col();
        expTitle = tv(songTitle(x), PHONE ? 36 : 46, TXT, true);
        expTitle.setMaxLines(2); expTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        meta.addView(expTitle, lpM(PHONE ? -1 : s(920), -2, 0, 0, 0, 10));
        expArtist = tv(songArtist(x) + (nz(x.album).isEmpty() ? "" : " · " + x.album), 19, 0xFFDDDDDD, false);
        expArtist.setMaxLines(1); expArtist.setEllipsize(android.text.TextUtils.TruncateAt.END);
        meta.addView(expArtist, lpM(PHONE ? -1 : s(920), -2, 0, 0, 0, 14));
        expHeart = (TextView) ctrlBtn(isLiked(x) ? "♥ Curtida" : "♡ Curtir", 17,
            isLiked(x) ? GREEN : TXT, new View.OnClickListener() {
            public void onClick(View v) { Song c = currentSong(); if (c != null) { toggleLike(c);
                expHeart.setText(isLiked(c) ? "♥ Curtida" : "♡ Curtir");
                expHeart.setTextColor(isLiked(c) ? GREEN : TXT); } }
        });
        meta.addView(expHeart, lpM(-2, -2, -18, 0, 0, 0));
        mid.addView(meta, PHONE ? lpM(-1, -2, 0, 0, 0, 6)
            : lpM(-2, -2, 76, 0, 0, 0));
        page.addView(mid);

        expNext = tv("", 15, MUT, false);
        expNext.setMaxLines(1); expNext.setEllipsize(android.text.TextUtils.TruncateAt.END);
        page.addView(expNext, lpM(-1, -2, 0, 22, 0, 4));

        // seek em largura total + tempos nas pontas
        expSeek = new SeekBar(this);
        expSeek.setFocusable(true);
        expSeek.setBackground(round(0x00000000, 20));
        expSeek.setOnFocusChangeListener(new View.OnFocusChangeListener() {
            public void onFocusChange(View x2, boolean f) {
                x2.setBackground(f ? roundStroke(0x33FFFFFF, 20, Color.WHITE, 4)
                                   : round(0x00000000, 20));
            }
        });
        expSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar sb, int p, boolean user) { if (user) player.seekTo(p * 1000L); }
            public void onStartTrackingTouch(SeekBar sb) {}
            public void onStopTrackingTouch(SeekBar sb) {}
        });
        page.addView(expSeek, lpM(-1, s(44), 0, 0, 0, 0));
        LinearLayout times = row();
        expTime = tv("0:00", 14, MUT, false);
        times.addView(expTime);
        LinearLayout tsp = col();
        times.addView(tsp, lpM(0, 1, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) tsp.getLayoutParams()).weight = 1;
        expDur = tv("0:00", 14, MUT, false);
        times.addView(expDur);
        page.addView(times, lpM(-1, -2, 0, 2, 0, 10));

        // controles centralizados: Aleatorio, anterior, play, proxima, Repetir
        LinearLayout ctrls = row();
        ctrls.setGravity(Gravity.CENTER);
        expShuffle = (TextView) ctrlBtn("Aleatório", 17, shuffle ? GREEN : MUT, new View.OnClickListener() {
            public void onClick(View v) { shuffle = !shuffle; expShuffle.setTextColor(shuffle ? GREEN : MUT); }
        });
        ctrls.addView(expShuffle);
        ctrls.addView(ctrlBtn("⏮", 28, TXT, new View.OnClickListener() { public void onClick(View v) { prevSong(); } }),
            lpM(-2, -2, 26, 0, 26, 0));
        expPlay = (TextView) ctrlBtn(player.isPlaying() ? "❚❚" : "▶", 30, TXT, GREEN, new View.OnClickListener() {
            public void onClick(View v) { togglePlay(); }
        });
        ctrls.addView(expPlay, lp(s(92), s(92)));
        ctrls.addView(ctrlBtn("⏭", 28, TXT, new View.OnClickListener() { public void onClick(View v) { nextSong(false); } }),
            lpM(-2, -2, 26, 0, 26, 0));
        expRepeat = (TextView) ctrlBtn("Repetir", 17, repeat > 0 ? GREEN : MUT, new View.OnClickListener() {
            public void onClick(View v) {
                repeat = (repeat + 1) % 3;
                expRepeat.setText(repeat == 2 ? "Repetir 1" : "Repetir");
                expRepeat.setTextColor(repeat > 0 ? GREEN : MUT);
            }
        });
        ctrls.addView(expRepeat);
        page.addView(ctrls, lpM(-1, -2, 0, 0, 0, 0));

        if (PHONE) {
            // Paisagem no celular e baixa: pagina rolavel com o dedo.
            ScrollView esv = new ScrollView(this);
            esv.setFillViewport(true);
            esv.addView(page, new ViewGroup.LayoutParams(-1, -2));
            fr.addView(esv, new FrameLayout.LayoutParams(-1, -1));
        } else fr.addView(page, new FrameLayout.LayoutParams(-1, -1));
        showOverlay(fr);
        expPlay.requestFocus();
        fetchLyrics(x);
        refreshExpanded(); refreshUpNext();
    }
    void refreshUpNext() {
        if (expNext == null) return;
        if (!expandedOpen) return;
        Song nx = qIndex + 1 < queue.size() ? queue.get(qIndex + 1) : null;
        if (nx != null) expNext.setText("A seguir:  " + nx.title + " — " + nx.artist);
        else expNext.setText(fetchingRelated ? "A seguir: buscando relacionadas…" : "A seguir: autoplay relacionado");
    }
    void refreshExpanded() {
        if (!expandedOpen || expSeek == null) return;
        long dur = player.getDuration(), pos = player.getCurrentPosition();
        if (dur > 0) { expSeek.setMax((int) (dur / 1000)); expSeek.setProgress((int) (pos / 1000)); }
        if (expTime != null) expTime.setText(fmtTime(pos));
        if (expDur != null) expDur.setText(fmtTime(Math.max(dur, 0)));
        if (expPlay != null) expPlay.setText(player.isPlaying() ? "❚❚" : "▶");
        refreshUpNext();
        // letra sincronizada: verso atual grande + proximo embaixo
        if (!lyricTimes.isEmpty() && expLyricNow != null) {
            int idx = -1;
            for (int i = 0; i < lyricTimes.size(); i++) if (pos >= lyricTimes.get(i)[0]) idx = i;
            if (idx != lyricIdx) {
                lyricIdx = idx;
                expLyricNow.setText(idx >= 0 && idx < lyricLines.size()
                    ? lyricLines.get(idx) : "♪");
                expLyricNext.setText(idx + 1 < lyricLines.size() ? lyricLines.get(idx + 1) : "");
            }
        }
    }
    void fetchLyrics(final Song x) {
        lyricTimes = new ArrayList<>(); lyricLines = new ArrayList<>();
        plainLines = new ArrayList<>(); lyricIdx = -1;
        String artist = songArtist(x).split(",")[0].trim();
        String url = "https://lrclib.net/api/get?artist_name=" + enc(artist) +
            "&track_name=" + enc(songTitle(x)) + (nz(x.album).isEmpty() ? "" : "&album_name=" + enc(x.album));
        getJson(url, new Cb<JSONObject>() {
            public void ok(JSONObject o) {
                if (!expandedOpen) return;
                String synced = o == null ? "" : o.optString("syncedLyrics");
                String plain = o == null ? "" : o.optString("plainLyrics");
                if (synced != null && !synced.isEmpty()) {
                    for (String line : synced.split("\n")) {
                        java.util.regex.Matcher m = java.util.regex.Pattern
                            .compile("\\[(\\d+):(\\d+)(?:\\.(\\d+))?\\]\\s*(.*)").matcher(line);
                        if (m.find()) {
                            long t = Long.parseLong(m.group(1)) * 60000 + Long.parseLong(m.group(2)) * 1000
                                + (m.group(3) == null ? 0 : Long.parseLong((m.group(3) + "00").substring(0, 3)));
                            String txt = m.group(4).trim();
                            if (txt.isEmpty()) txt = "♪";
                            lyricTimes.add(new long[]{t}); lyricLines.add(txt);
                        }
                    }
                    lyricIdx = -2; // forca atualizar o verso na proxima tick
                    refreshExpanded();
                } else if (plain != null && !plain.isEmpty()) {
                    for (String line : plain.split("\n"))
                        if (!line.trim().isEmpty()) plainLines.add(line.trim());
                    if (!plainLines.isEmpty() && expLyricNow != null) {
                        expLyricNow.setText(plainLines.get(0));
                        expLyricNext.setText(plainLines.size() > 1 ? plainLines.get(1) : "");
                    }
                } else if (expLyricNow != null) {
                    expLyricNow.setText("Letra não encontrada");
                    expLyricNext.setText("para esta música");
                }
            }
        });
    }

    // ---------- busca ----------
    String searchQuery = "";
    String searchMode = "all"; // all | music | cine | tv (busca propria de cada menu)
    final Map<String, String> searchQueries = new HashMap<>();
    TextView searchField, searchHint;
    android.widget.EditText phoneSearchInput;
    LinearLayout searchResults;
    View searchKeyboard, lastKbFocus;
    boolean kbHidden = false;
    int searchTab = 0; // 0 all 1 songs 2 albums 3 artists 4 playlists
    int cineSearchFilter = 0; // 0 todos 1 filmes 2 series (busca Lil Cine)
    final List<TextView> cineFilterBtns = new ArrayList<>();
    // Teclado estilo YouTube TV: some ao buscar/descer pros resultados
    // (resultados ganham a tela) e volta ao subir alem da 1a fileira,
    // com texto e foco preservados. Transicao curta so de alpha/
    // translacao (sem animar layout, pra nao custar fluidez).
    // Busca lado a lado (pedido dele): teclado a esquerda, resultados
    // a direita na area que ficava vazia, ao vivo conforme digita.
    // O teclado NAO some mais; GO/categoria so move o foco pros resultados.
    void hideKeyboard(boolean focusResults) {
        kbHidden = false;
        if (focusResults && searchResults != null) {
            View f = firstFocusable(searchResults);
            if (f != null) f.requestFocus();
        }
    }
    void showKeyboard(boolean focusKb) {
        kbHidden = false;
        if (searchKeyboard != null) {
            searchKeyboard.setVisibility(View.VISIBLE);
            ((ViewGroup) searchKeyboard).setDescendantFocusability(
                ViewGroup.FOCUS_BEFORE_DESCENDANTS);
        }
        if (focusKb && searchKeyboard != null) {
            View t = (lastKbFocus != null && lastKbFocus.isAttachedToWindow()
                && isDescendant(lastKbFocus, searchKeyboard))
                ? lastKbFocus : firstFocusable(searchKeyboard);
            if (t != null) t.requestFocus();
        }
    }
    void showSearch() { showSearchMode("all"); }
    void refreshCineFilterButtons() {
        for (int i = 0; i < cineFilterBtns.size(); i++) {
            TextView b = cineFilterBtns.get(i);
            boolean active = cineSearchFilter == i;
            b.setTextColor(active ? Color.BLACK : TXT);
            if (!b.isFocused())
                b.setBackground(roundStroke(active ? GREEN : CARD2, 30,
                    active ? GREEN : 0xFF3A3A3A, 2));
        }
    }
    void showSearchMode(final String mode) {
        searchQueries.put(searchMode, searchQuery);
        searchMode = mode;
        searchQuery = searchQueries.containsKey(mode) ? searchQueries.get(mode) : "";
        kbHidden = false; lastKbFocus = null; searchTab = 0;
        cineFilterBtns.clear();
        if (PHONE) { showSearchPhone(mode); return; }
        LinearLayout page = col();
        page.setBackgroundColor(BG);
        // Resultados comecam logo abaixo do cabecalho: titulo, campo,
        // seletor e teclado vivem na coluna da esquerda.
        pad(page, 48, 2, 48, 10);
        LinearLayout split = row();
        LinearLayout left = col();
        String title = mode.equals("music") ? "Buscar música"
            : mode.equals("cine") ? "Buscar no Lil Cine"
            : mode.equals("tv") ? "Buscar canal" : "Buscar";
        left.addView(tv(title, 26, TXT, true));
        searchField = tv("", 18, TXT, false);
        pad(searchField, 24, 10, 24, 10);
        focusable(searchField, 0xFF242424, 40);
        searchField.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            View down = v.focusSearch(View.FOCUS_DOWN);
            if (down != null) down.requestFocus();
        }});
        left.addView(searchField, lpM(-1, -2, 0, 8, 0, 6));
        if (mode.equals("cine")) {
            LinearLayout filter = row();
            filter.setGravity(Gravity.CENTER_VERTICAL);
            filter.addView(tv("Procurar:", 14, MUT, true), lpM(-2, -2, 2, 0, 12, 0));
            String[] labels = {"Todos", "Filmes", "Séries"};
            for (int i = 0; i < labels.length; i++) {
                final int idx = i;
                TextView b = tv(labels[i], 15, TXT, true);
                b.setGravity(Gravity.CENTER);
                pad(b, 26, 9, 26, 9);
                focusable(b, CARD2, 30);
                b.setOnFocusChangeListener(new View.OnFocusChangeListener() {
                    public void onFocusChange(View x, boolean f) {
                        boolean active = cineSearchFilter == idx;
                        x.setScaleX(f ? 1.025f : 1f); x.setScaleY(f ? 1.025f : 1f);
                        ((TextView) x).setTextColor(active ? Color.BLACK : TXT);
                        x.setBackground(f
                            ? roundStroke(active ? GREEN : CARD2, 30, Color.WHITE, 5)
                            : roundStroke(active ? GREEN : CARD2, 30,
                                active ? GREEN : 0xFF3A3A3A, 2));
                    }
                });
                b.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                    cineSearchFilter = idx;
                    refreshCineFilterButtons();
                    if (searchQuery.trim().isEmpty()) showSearchEmpty(); else runCineSearch();
                    v.requestFocus();
                }});
                cineFilterBtns.add(b);
                filter.addView(b, lpM(-2, -2, 0, 0, 10, 0));
            }
            left.addView(filter, lpM(-1, -2, 0, 2, 0, 6));
            refreshCineFilterButtons();
        }
        searchHint = tv("Digite e veja ao lado · → resultados · ← teclado", 12, MUT, false);
        left.addView(searchHint, lpM(-2, -2, 4, 0, 0, 8));
        searchKeyboard = buildKeyboard();
        left.addView(searchKeyboard, lpM(-1, 0, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) searchKeyboard.getLayoutParams()).weight = 1;
        split.addView(left, lpM(s(760), -1, 0, 0, 30, 0));
        searchResults = col();
        searchResults.setPadding(s(8), 0, s(12), s(28));
        ScrollView rsv = new ScrollView(this);
        rsv.setBackgroundColor(BG); rsv.setFillViewport(true);
        rsv.setClipChildren(true); rsv.setClipToPadding(true);
        rsv.addView(searchResults, new ViewGroup.LayoutParams(-1, -2));
        split.addView(rsv, lpM(0, -1, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) rsv.getLayoutParams()).weight = 1;
        page.addView(split, lpM(-1, 0, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) split.getLayoutParams()).weight = 1;
        String scr = mode.equals("all") ? "search" : "search-" + mode;
        setContent(page, scr);
        updateSearchField();
        if (searchQuery.trim().isEmpty()) showSearchEmpty(); else runSearch();
    }
    void showSearchPhone(final String mode) {
        LinearLayout page = col();
        page.setBackgroundColor(BG);
        pad(page, 36, 16, 36, 10);
        String title = mode.equals("music") ? "Buscar música"
            : mode.equals("cine") ? "Buscar no Lil Cine"
            : mode.equals("tv") ? "Buscar canal" : "Buscar";
        page.addView(tv(title, 28, TXT, true));
        phoneSearchInput = new android.widget.EditText(this);
        phoneSearchInput.setHint(searchPlaceholder());
        phoneSearchInput.setText(searchQuery);
        phoneSearchInput.setSelection(phoneSearchInput.getText().length());
        phoneSearchInput.setSingleLine(true);
        phoneSearchInput.setTextColor(TXT);
        phoneSearchInput.setHintTextColor(MUT);
        phoneSearchInput.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, 18 * S * 1.9f);
        phoneSearchInput.setBackground(roundStroke(0xFF242424, 40, 0xFF3A3A3A, 2));
        pad(phoneSearchInput, 30, 18, 30, 18);
        phoneSearchInput.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);
        phoneSearchInput.addTextChangedListener(new android.text.TextWatcher() {
            public void beforeTextChanged(CharSequence c, int a, int b, int d) {}
            public void onTextChanged(CharSequence c, int a, int b, int d) {
                searchQuery = c.toString();
                debounceSearch();
            }
            public void afterTextChanged(android.text.Editable e) {}
        });
        phoneSearchInput.setOnEditorActionListener(
            new android.widget.TextView.OnEditorActionListener() {
            public boolean onEditorAction(android.widget.TextView v, int actionId,
                    KeyEvent event) {
                runSearch();
                android.view.inputmethod.InputMethodManager imm =
                    (android.view.inputmethod.InputMethodManager)
                    getSystemService(INPUT_METHOD_SERVICE);
                if (imm != null) imm.hideSoftInputFromWindow(v.getWindowToken(), 0);
                return true;
            } });
        page.addView(phoneSearchInput, lpM(-1, -2, 0, 16, 0, 6));
        if (mode.equals("cine")) {
            LinearLayout filter = row();
            filter.setGravity(Gravity.CENTER_VERTICAL);
            String[] labels = {"Todos", "Filmes", "Séries"};
            for (int i = 0; i < labels.length; i++) {
                final int idx = i;
                TextView b = tv(labels[i], 16, TXT, true);
                b.setGravity(Gravity.CENTER);
                pad(b, 30, 13, 30, 13);
                focusable(b, CARD2, 30);
                b.setOnClickListener(new View.OnClickListener() {
                    public void onClick(View v) {
                        cineSearchFilter = idx;
                        refreshCineFilterButtons();
                        if (searchQuery.trim().isEmpty()) showSearchEmpty();
                        else runCineSearch();
                    } });
                cineFilterBtns.add(b);
                filter.addView(b, lpM(-2, -2, 0, 0, 12, 0));
            }
            page.addView(filter, lpM(-1, -2, 0, 10, 0, 6));
            refreshCineFilterButtons();
        }
        searchResults = col();
        searchResults.setPadding(0, s(8), 0, s(40));
        ScrollView rsv = new ScrollView(this);
        rsv.setBackgroundColor(BG); rsv.setFillViewport(true);
        rsv.setClipChildren(true); rsv.setClipToPadding(true);
        rsv.addView(searchResults, new ViewGroup.LayoutParams(-1, -2));
        page.addView(rsv, lpM(-1, 0, 0, 6, 0, 0));
        ((LinearLayout.LayoutParams) rsv.getLayoutParams()).weight = 1;
        String scr = mode.equals("all") ? "search" : "search-" + mode;
        setContent(page, scr);
        if (searchQuery.trim().isEmpty()) showSearchEmpty(); else runSearch();
        phoneSearchInput.requestFocus();
        ui.postDelayed(new Runnable() { public void run() {
            android.view.inputmethod.InputMethodManager imm =
                (android.view.inputmethod.InputMethodManager)
                getSystemService(INPUT_METHOD_SERVICE);
            if (imm != null) imm.showSoftInput(phoneSearchInput,
                android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
        }}, 250);
    }
    String searchPlaceholder() {
        return searchMode.equals("cine") ? "⌕  Filme ou série…"
            : searchMode.equals("tv") ? "⌕  Nome do canal…"
            : searchMode.equals("music") ? "⌕  Música, álbum ou artista…"
            : "⌕  O que você quer ouvir?";
    }
    View searchPill(String label, final String mode, final Runnable back) {
        TextView b = tv(label, 16, TXT, true);
        pad(b, 28, 13, 28, 13);
        focusable(b, CARD2, 40);
        b.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            if (back != null) pushBack(back);
            showSearchMode(mode);
        }});
        return b;
    }
    View buildKeyboard() {
        LinearLayout kb = col();
        String[] rows = {"1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"};
        for (String r : rows) {
            LinearLayout line = row();
            for (int i = 0; i < r.length(); i++) {
                final char ch = r.charAt(i);
                TextView k = tv(String.valueOf(ch), 18, TXT, true);
                k.setGravity(Gravity.CENTER);
                pad(k, 0, 14, 0, 14);
                focusable(k, CARD, 10);
                k.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                    searchQuery += ch; updateSearchField(); debounceSearch();
                }});
                line.addView(k, lpM(s(68), -1, 0, 0, 8, 8));
            }
            line.setLayoutParams(lpM(-1, 0, 0, 0, 0, 0));
            ((LinearLayout.LayoutParams) line.getLayoutParams()).weight = 1;
            kb.addView(line);
        }
        LinearLayout line = row();
        String[][] specials = {{"ESPAÇO", " "}, {"⌫ Apagar", "DEL"}, {"Limpar", "CLR"}, {"⌕ Buscar", "GO"}};
        for (final String[] sp : specials) {
            TextView k = tv(sp[0], 16, sp[1].equals("GO") ? Color.BLACK : TXT, true);
            k.setGravity(Gravity.CENTER);
            pad(k, 0, 14, 0, 14);
            focusable(k, sp[1].equals("GO") ? GREEN : CARD2, 10);
            k.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                if (sp[1].equals("DEL")) { if (!searchQuery.isEmpty()) searchQuery = searchQuery.substring(0, searchQuery.length() - 1); }
                else if (sp[1].equals("CLR")) searchQuery = "";
                else if (sp[1].equals("GO")) {
                    // Buscar: foco vai pros resultados ao lado.
                    focusSearchResults = true; runSearch(); hideKeyboard(true); return;
                }
                else searchQuery += " ";
                updateSearchField(); debounceSearch();
            }});
            line.addView(k, lpM(s(178), -1, 0, 0, 8, 8));
        }
        line.setLayoutParams(lpM(-1, 0, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) line.getLayoutParams()).weight = 1;
        kb.addView(line);
        return kb;
    }
    void updateSearchField() {
        if (PHONE && phoneSearchInput != null
                && !phoneSearchInput.getText().toString().equals(searchQuery)) {
            phoneSearchInput.setText(searchQuery);
            phoneSearchInput.setSelection(phoneSearchInput.getText().length());
        }
        if (searchField != null) {
            searchField.setText(searchQuery.isEmpty() ? searchPlaceholder() : searchQuery);
            searchField.setTextColor(searchQuery.isEmpty() ? MUT : TXT);
        }
    }
    Runnable searchDeb;
    void debounceSearch() {
        if (searchDeb != null) ui.removeCallbacks(searchDeb);
        searchDeb = new Runnable() { public void run() { runSearch(); } };
        ui.postDelayed(searchDeb, 600); // ao vivo, ao lado
    }
    void showSearchEmpty() {
        if (searchResults == null) return;
        searchResults.removeAllViews();
        if (searchMode.equals("tv")) {
            searchResults.addView(firstSectionTitle("Canais em destaque"));
            final LinearLayout slot = col();
            slot.addView(loadingRow("Carregando canais…"));
            searchResults.addView(slot);
            loadTvChannels(new Cb<List<Item>>() { public void ok(List<Item> all) {
                if (!screen.equals("search-tv") || !searchQuery.trim().isEmpty()) return;
                slot.removeAllViews();
                if (all.isEmpty()) { slot.addView(loadingRow("Sem canais agora.")); return; }
                addChannelGrid(slot, all.subList(0, Math.min(12, all.size())));
            }});
            return;
        }
        if (searchMode.equals("cine")) {
            searchResults.addView(firstSectionTitle(cineSearchFilter == 1 ? "Explorar filmes"
                : cineSearchFilter == 2 ? "Explorar séries" : "Explorar no Lil Cine"));
            String[] cats = {"Ação", "Comédia", "Drama", "Animação", "Terror", "Romance"};
            LinearLayout grid = col();
            for (int i = 0; i < cats.length; i += 2) {
                LinearLayout r = row();
                for (int j = i; j < Math.min(i + 2, cats.length); j++) {
                    final String name = cats[j];
                    TextView c = tv(name, 20, TXT, true);
                    pad(c, 24, 24, 24, 24);
                    c.setGravity(Gravity.BOTTOM | Gravity.START);
                    focusable(c, CARD2, 14);
                    c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                        searchQuery = name; updateSearchField();
                        focusSearchResults = true; runSearch();
                    }});
                    r.addView(c, lpM(0, s(130), 0, 0, 16, 16));
                    ((LinearLayout.LayoutParams) c.getLayoutParams()).weight = 1;
                }
                grid.addView(r);
            }
            searchResults.addView(grid);
            return;
        }
        showSearchCategories();
    }
    void showSearchCategories() {
        searchResults.removeAllViews();
        searchResults.addView(firstSectionTitle("Explorar"));
        Object[][] cats = {
            {"Pop", 0xFFE13300}, {"Hip-Hop", 0xFFBA5D07}, {"Rock", 0xFF777777}, {"Brasil", 0xFF148A08},
            {"Dance", 0xFF0D73EC}, {"Chill", 0xFF7358FF}, {"Treino", 0xFFE8115B}, {"Anos 80", 0xFF8D67AB},
            {"Sertanejo", 0xFFA5673F}, {"Funk", 0xFF503750}, {"Lo-fi", 0xFF477D95}, {"Jazz", 0xFF1E3264}};
        LinearLayout grid = col();
        for (int i = 0; i < cats.length; i += 2) {
            LinearLayout r = row();
            for (int j = i; j < Math.min(i + 2, cats.length); j++) {
                final String name = (String) cats[j][0];
                TextView c = tv(name, 22, TXT, true);
                pad(c, 24, 24, 24, 24);
                c.setGravity(Gravity.BOTTOM | Gravity.START);
                focusable(c, (Integer) cats[j][1], 14);
                c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                    searchQuery = name; updateSearchField();
                    focusSearchResults = true; runSearch();
                }});
                r.addView(c, lpM(0, PHONE ? s(170) : s(150), 0, 0, 16, 16));
                ((LinearLayout.LayoutParams) c.getLayoutParams()).weight = 1;
            }
            grid.addView(r);
        }
        searchResults.addView(grid);
    }
    // Grade de canais (busca TV + destaque), 2 por fileira na coluna.
    void addChannelGrid(LinearLayout body, final List<Item> chans) {
        int cols = PHONE ? 1 : 2;
        for (int i = 0; i < chans.size(); i += cols) {
            LinearLayout r = row();
            for (int j = i; j < Math.min(i + cols, chans.size()); j++) {
                final Item it = chans.get(j);
                final int idx = j;
                LinearLayout c = row();
                c.setGravity(Gravity.CENTER_VERTICAL);
                pad(c, 16, 14, 16, 14);
                focusable(c, CARD, 12);
                ImageView iv = new ImageView(this);
                iv.setScaleType(ImageView.ScaleType.FIT_CENTER);
                iv.setBackground(round(0xFF222222, 8));
                c.addView(iv, lp(s(96), s(64)));
                loadImg(iv, it.image, s(96));
                LinearLayout t = col();
                TextView tt = tv(it.title, 15, TXT, true);
                tt.setMaxLines(2); tt.setEllipsize(android.text.TextUtils.TruncateAt.END);
                t.addView(tt);
                t.addView(tv(it.sub, 12, MUT, false));
                c.addView(t, lpM(0, -2, 14, 0, 0, 0));
                ((LinearLayout.LayoutParams) t.getLayoutParams()).weight = 1;
                c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                    tvChannels = chans; tvIndex = idx; playTvChannel();
                }});
                r.addView(c, lpM(0, s(120), 0, 0, 14, 14));
                ((LinearLayout.LayoutParams) c.getLayoutParams()).weight = 1;
            }
            body.addView(r);
        }
    }
    // Grade de posters (busca Lil Cine), 3 por fileira na coluna.
    void addPosterGrid(LinearLayout body, List<Item> items) {
        int cols = PHONE ? 2 : 3;
        for (int i = 0; i < items.size(); i += cols) {
            LinearLayout r = row();
            for (int j = i; j < Math.min(i + cols, items.size()); j++) {
                final Item it = items.get(j);
                LinearLayout c = col();
                focusable(c, 0xFF1F1F1F, 10);
                pad(c, 8, 8, 8, 12);
                ImageView iv = new ImageView(this);
                iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
                iv.setBackground(round(CARD2, 8));
                if (PHONE) {
                    c.addView(iv, lp(-1, s(470)));
                    loadImg(iv, it.image, s(340));
                } else {
                    c.addView(iv, lp(s(240), s(360)));
                    loadImg(iv, it.image, s(240));
                }
                TextView t = tv(it.title, 15, TXT, true);
                t.setMaxLines(1); t.setEllipsize(android.text.TextUtils.TruncateAt.END);
                c.addView(t, lpM(PHONE ? -1 : s(240), -2, 4, 10, 0, 2));
                TextView sub = tv(it.sub, 12, MUT, false);
                sub.setMaxLines(1); sub.setEllipsize(android.text.TextUtils.TruncateAt.END);
                c.addView(sub, lpM(PHONE ? -1 : s(240), -2, 4, 0, 0, 0));
                c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                    showJamDetail(it);
                }});
                if (PHONE) {
                    r.addView(c, lpM(0, -2, 0, 0, 16, 16));
                    ((LinearLayout.LayoutParams) c.getLayoutParams()).weight = 1;
                } else r.addView(c, lpM(-2, -2, 0, 0, 16, 16));
            }
            body.addView(r);
        }
    }
    boolean focusSearchResults = false;
    void runSearch() {
        if (searchResults == null) return;
        updateSearchField();
        if (searchQuery.trim().isEmpty()) { showSearchEmpty(); return; }
        if (searchMode.equals("cine")) { runCineSearch(); return; }
        if (searchMode.equals("tv")) { runTvSearch(); return; }
        final String q = searchQuery.trim();
        searchResults.removeAllViews();
        // abas
        LinearLayout tabs = row();
        tabs.setLayoutParams(lpM(-2, -2, 0, 0, 0, 6));
        String[] tabNames = {"All", "Músicas", "Albums", "Artistas", "Playlists"};
        for (int i = 0; i < tabNames.length; i++) {
            final int idx = i;
            TextView t = tv(tabNames[i], 15, searchTab == i ? Color.BLACK : TXT, true);
            pad(t, 22, 10, 22, 10);
            focusable(t, searchTab == i ? TXT : CARD2, 30);
            t.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                searchTab = idx; runSearch();
            }});
            tabs.addView(t, lpM(-2, -2, 0, 0, 12, 0));
        }
        searchResults.addView(PHONE ? hRow(tabs) : tabs);
        final LinearLayout slot = col();
        searchResults.addView(slot);
        if (searchTab == 0 || searchTab == 1) {
            searchSongs(q, 20, new Cb<List<Song>>() {
                public void ok(List<Song> songs) {
                    if (!q.equals(searchQuery.trim())) return;
                    slot.removeAllViews();
                    if (songs.isEmpty()) { slot.addView(loadingRow("Nada encontrado.")); return; }
                    final boolean wantFocus = focusSearchResults; focusSearchResults = false;
                    if (searchTab == 0) {
                        slot.addView(firstSectionTitle("Melhor resultado"));
                        slot.addView(songRowCompact(songs.get(0), songs, 1), lpM(-1, -2, 0, 0, 0, 6));
                    }
                    slot.addView(sectionTitle("Músicas"));
                    for (int i = 0; i < songs.size(); i++)
                        slot.addView(songRowCompact(songs.get(i), songs, i + 1), lpM(-1, -2, 0, 0, 0, 8));
                    if (wantFocus) ui.post(new Runnable() { public void run() {
                        View f = firstFocusable(slot); if (f != null) f.requestFocus();
                    }});
                }
            });
        }
        if (searchTab == 0 || searchTab == 2) {
            getJson(saavn("search.getAlbumResults", "n=12&p=1&q=" + enc(q)), new Cb<JSONObject>() {
                public void ok(JSONObject o) {
                    if (o == null || !q.equals(searchQuery.trim())) return;
                    addAlbumRow(searchResults, "Albums", parseItems(o.optJSONArray("results"), "Álbum"), false);
                }
            });
        }
        if (searchTab == 0 || searchTab == 3) {
            getJsonArr(INVIDIOUS[0] + "/api/v1/search?q=" + enc(q) + "&type=channel&region=BR", new Cb<JSONArray>() {
                public void ok(JSONArray a) {
                    if (a == null || !q.equals(searchQuery.trim())) return;
                    List<Item> artists = new ArrayList<>();
                    for (int i = 0; i < a.length() && artists.size() < 12; i++) {
                        JSONObject o = a.optJSONObject(i);
                        if (o == null || !"channel".equals(o.optString("type"))) continue;
                        Item it = new Item();
                        it.id = o.optString("authorId");
                        it.title = clean(o.optString("author"));
                        JSONArray th = o.optJSONArray("authorThumbnails");
                        if (th != null && th.length() > 0)
                            it.image = th.optJSONObject(th.length() - 1).optString("url");
                        it.sub = "Artista";
                        artists.add(it);
                    }
                    if (artists.isEmpty()) return;
                    searchResults.addView(sectionTitle("Artistas"));
                    LinearLayout r = row();
                    for (final Item a2 : artists) {
                        LinearLayout c = col();
                        c.setGravity(Gravity.CENTER_HORIZONTAL);
                        pad(c, 16, 16, 16, 16);
                        focusable(c, CARD, 18);
                        ImageView iv = new ImageView(MainActivity.this);
                        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
                        c.addView(iv, lp(s(190), s(190)));
                        loadImg(iv, a2.image, s(190));
                        TextView t = tv(a2.title, 16, TXT, true);
                        t.setMaxLines(1); t.setEllipsize(android.text.TextUtils.TruncateAt.END);
                        c.addView(t, lpM(s(200), -2, 0, 12, 0, 2));
                        c.addView(tv("Artista", 13, MUT, false));
                        c.setLayoutParams(lpM(-2, -2, 0, 0, 18, 8));
                        c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { showArtist(a2); } });
                        r.addView(c);
                    }
                    searchResults.addView(hRow(r));
                }
            });
        }
        if (searchTab == 0 || searchTab == 4) {
            getJsonArr(INVIDIOUS[0] + "/api/v1/search?q=" + enc(q) + "&type=playlist&region=BR", new Cb<JSONArray>() {
                public void ok(JSONArray a) {
                    if (a == null || !q.equals(searchQuery.trim())) return;
                    List<Item> pls = new ArrayList<>();
                    for (int i = 0; i < a.length() && pls.size() < 12; i++) {
                        JSONObject o = a.optJSONObject(i);
                        if (o == null || !"playlist".equals(o.optString("type"))) continue;
                        Item it = new Item();
                        it.id = o.optString("playlistId");
                        it.title = clean(o.optString("title"));
                        it.sub = clean(o.optString("author")) + " · " + o.optInt("videoCount") + " músicas";
                        it.image = o.optString("playlistThumbnail");
                        it.extra = "yt";
                        pls.add(it);
                    }
                    addAlbumRow(searchResults, "Playlists", pls, true);
                }
            });
        }
    }

    void runCineSearch() {
        final String q = searchQuery.trim();
        final int filter = cineSearchFilter;
        searchResults.removeAllViews();
        final LinearLayout slot = col();
        searchResults.addView(slot);
        final LinearLayout plutoSlot = col();
        searchResults.addView(plutoSlot);
        plutoCatalogSearch(plutoSlot, q, filter);
        final List<Item> movies = new ArrayList<>(), series = new ArrayList<>();
        java.util.List<String> typeList = new ArrayList<>();
        if (filter != 2) typeList.add("movie");
        if (filter != 1) typeList.add("series");
        final int[] pending = {typeList.size()};
        for (final String type : typeList) {
            getJson("https://v3-cinemeta.strem.io/catalog/" + type + "/top/search="
                    + enc(q) + ".json", new Cb<JSONObject>() {
                public void ok(JSONObject o) {
                    if (!q.equals(searchQuery.trim()) || !searchMode.equals("cine")
                            || filter != cineSearchFilter) return;
                    JSONArray metas = o == null ? null : o.optJSONArray("metas");
                    List<Item> dst = type.equals("movie") ? movies : series;
                    if (metas != null) for (int i = 0; i < metas.length() && dst.size() < 18; i++) {
                        Item it = parseMeta(metas.optJSONObject(i), type);
                        if (!it.id.isEmpty() && !it.image.isEmpty()) dst.add(it);
                    }
                    if (--pending[0] > 0) return;
                    slot.removeAllViews();
                    if (movies.isEmpty() && series.isEmpty()) {
                        addonCatalogSearch(slot, q, filter);
                        slot.addView(loadingRow("Nada encontrado para \u201C" + q + "\u201D"
                            + (filter == 1 ? " em filmes." : filter == 2 ? " em séries." : ".")));
                        return;
                    }
                    if (!movies.isEmpty()) {
                        slot.addView(firstSectionTitle("Filmes"));
                        addPosterGrid(slot, movies);
                    }
                    if (!series.isEmpty()) {
                        slot.addView(movies.isEmpty()
                            ? firstSectionTitle("Séries") : sectionTitle("Séries"));
                        addPosterGrid(slot, series);
                    }
                    if (focusSearchResults) { focusSearchResults = false;
                        ui.post(new Runnable() { public void run() {
                            View f = firstFocusable(slot); if (f != null) f.requestFocus();
                        }});
                    }
                    addonCatalogSearch(slot, q, filter);
                }
            });
        }
    }
    void runTvSearch() {
        final String q = searchQuery.trim();
        searchResults.removeAllViews();
        final LinearLayout slot = col();
        searchResults.addView(slot);
        loadTvChannels(new Cb<List<Item>>() { public void ok(List<Item> all) {
            if (!q.equals(searchQuery.trim()) || !searchMode.equals("tv")) return;
            slot.removeAllViews();
            String nq = norm(q);
            List<Item> found = new ArrayList<>();
            for (Item it : all)
                if (norm(it.title).contains(nq)
                        || (it.extra != null && norm(it.extra).contains(nq))) found.add(it);
            if (found.isEmpty()) {
                slot.addView(loadingRow("Nenhum canal com \u201C" + q + "\u201D."));
                return;
            }
            slot.addView(firstSectionTitle(found.size() + (found.size() == 1 ? " canal" : " canais")));
            addChannelGrid(slot, found);
            if (focusSearchResults) { focusSearchResults = false;
                ui.post(new Runnable() { public void run() {
                    View f = firstFocusable(slot); if (f != null) f.requestFocus();
                }});
            }
        }});
    }

    // ---------- detalhe álbum / playlist / artista ----------
    View detailHeader(String image, String kind, String title, String sub, final List<Song> songs) {
        LinearLayout head = row();
        head.setGravity(Gravity.BOTTOM);
        head.setBackground(grad(0xFF3A3A3A, BG2, 0));
        if (PHONE) pad(head, 36, 32, 36, 28); else pad(head, 48, 40, 48, 30);
        ImageView iv = new ImageView(this);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        iv.setBackground(round(CARD2, 8));
        int coverSz = PHONE ? s(220) : s(300);
        head.addView(iv, lp(coverSz, coverSz));
        loadImg(iv, img500(image), coverSz);
        LinearLayout t = col();
        t.addView(tv(kind, 14, TXT, true));
        TextView big = tv(title, PHONE ? 34 : 52, TXT, true);
        big.setMaxLines(2);
        t.addView(big, lpM(-2, -2, 0, 8, 0, 10));
        t.addView(tv(sub, 16, 0xFFD9D9D9, false));
        LinearLayout actions = row();
        actions.setLayoutParams(lpM(-2, -2, 0, 24, 0, 0));
        TextView play = tv("▶  Play", 18, Color.BLACK, true);
        pad(play, 34, 14, 34, 14);
        focusable(play, GREEN, 40);
        play.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            if (songs != null && !songs.isEmpty()) playQueue(songs, 0, MODE_ORDERED);
            else toast("Carregando faixas…");
        }});
        actions.addView(play);
        TextView sh = tv("⇄ Shuffle", 16, TXT, true);
        pad(sh, 28, 14, 28, 14);
        focusable(sh, CARD2, 40);
        sh.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            shuffle = true;
            if (songs != null && !songs.isEmpty()) playQueue(songs, new Random().nextInt(songs.size()), MODE_ORDERED);
        }});
        actions.addView(sh, lpM(-2, -2, 16, 0, 0, 0));
        t.addView(actions);
        head.addView(t, lpM(0, -2, PHONE ? 28 : 40, 0, 0, 0));
        ((LinearLayout.LayoutParams) t.getLayoutParams()).weight = 1;
        return head;
    }
    void showTrackList(LinearLayout page, List<Song> songs) { showTrackList(page, songs, MODE_ORDERED); }
    void showTrackList(LinearLayout page, List<Song> songs, int mode) {
        if (songs.isEmpty()) { page.addView(loadingRow("Nenhuma faixa disponível.")); return; }
        for (int i = 0; i < songs.size(); i++)
            page.addView(songRowCompact(songs.get(i), songs, i + 1, mode), lpM(-1, -2, 0, 0, 0, 8));
    }
    void showAlbum(final Item it) {
        final LinearLayout page = col();
        page.setPadding(0, 0, 0, s(60));
        final LinearLayout headSlot = col();
        headSlot.addView(detailHeader(it.image, "Álbum", it.title, it.sub, null));
        page.addView(headSlot);
        final LinearLayout body = col();
        if (PHONE) pad(body, 36, 26, 36, 0); else pad(body, 48, 26, 48, 0);
        body.addView(loadingRow("Carregando faixas…"));
        page.addView(body);
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(BG2); sv.setFillViewport(true);
        sv.addView(page, new ViewGroup.LayoutParams(-1, -2));
        final String prev = screen;
        pushBack(new Runnable() { public void run() { go(prev.equals("album") ? "home" : prev); } });
        setContent(sv, "album");
        getJson("https://www.jiosaavn.com/api.php?__call=content.getAlbumDetails&_format=json&cc=in&albumid=" + it.id,
            new Cb<JSONObject>() {
                public void ok(JSONObject o) {
                    body.removeAllViews();
                    if (o == null) { body.addView(loadingRow("Não consegui carregar o álbum.")); return; }
                    List<Song> songs = parseSongs(o.optJSONArray("songs"));
                    headSlot.removeAllViews();
                    String sub = clean(o.optString("primary_artists")) + " · " + o.optString("year") +
                        " · " + songs.size() + " músicas";
                    headSlot.addView(detailHeader(o.optString("image"), "Álbum",
                        clean(o.optString("title")), sub, songs));
                    showTrackList(body, songs);
                }
            });
    }
    void showPlaylist(final Item it) {
        final LinearLayout page = col();
        page.setPadding(0, 0, 0, s(60));
        final LinearLayout headSlot = col();
        headSlot.addView(detailHeader(it.image, "Playlist", it.title, it.sub, null));
        page.addView(headSlot);
        final LinearLayout body = col();
        if (PHONE) pad(body, 36, 26, 36, 0); else pad(body, 48, 26, 48, 0);
        body.addView(loadingRow("Carregando faixas…"));
        page.addView(body);
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(BG2); sv.setFillViewport(true);
        sv.addView(page, new ViewGroup.LayoutParams(-1, -2));
        final String prev = screen;
        pushBack(new Runnable() { public void run() { go(prev.equals("playlist") ? "home" : prev); } });
        setContent(sv, "playlist");
        if ("yt".equals(it.extra) || it.id.length() > 20) {
            getJson(INVIDIOUS[0] + "/api/v1/playlists/" + it.id, new Cb<JSONObject>() {
                public void ok(JSONObject o) {
                    body.removeAllViews();
                    if (o == null) { body.addView(loadingRow("Não consegui carregar a playlist.")); return; }
                    List<Song> songs = parseYtVideos(o.optJSONArray("videos"), 100);
                    headSlot.removeAllViews();
                    headSlot.addView(detailHeader(it.image, "Playlist",
                        clean(o.optString("title")), songs.size() + " músicas", songs));
                    showTrackList(body, songs);
                }
            });
            return;
        }
        getJson("https://www.jiosaavn.com/api.php?__call=playlist.getDetails&_format=json&cc=in&listid=" + it.id,
            new Cb<JSONObject>() {
                public void ok(JSONObject o) {
                    body.removeAllViews();
                    if (o == null) { body.addView(loadingRow("Não consegui carregar a playlist.")); return; }
                    List<Song> songs = parseSongs(o.optJSONArray("songs"));
                    headSlot.removeAllViews();
                    headSlot.addView(detailHeader(o.optString("image"), "Playlist",
                        clean(o.optString("listname")), songs.size() + " músicas", songs));
                    showTrackList(body, songs);
                }
            });
    }
    void showArtist(final Item it) {
        LinearLayout page = col();
        page.addView(tv(it.title, 44, TXT, true));
        page.addView(tv("Artista", 16, MUT, false), lpM(-2, -2, 0, 6, 0, 10));
        final LinearLayout body = col();
        body.addView(loadingRow("Carregando…"));
        page.addView(body);
        final String prev = screen;
        pushBack(new Runnable() { public void run() { go(prev.equals("artist") ? "home" : prev); } });
        setContent(scrollPage(page), "artist");
        if (it.id != null && it.id.startsWith("UC")) {
            getJson(INVIDIOUS[0] + "/api/v1/channels/" + it.id + "/videos", new Cb<JSONObject>() {
                public void ok(JSONObject o) {
                    body.removeAllViews();
                    List<Song> songs = parseYtVideos(o == null ? null : o.optJSONArray("videos"), 30);
                    if (!songs.isEmpty()) {
                        body.addView(sectionTitle("Populares"));
                        showTrackList(body, songs, MODE_RADIO);
                    } else body.addView(loadingRow("Nenhuma música encontrada."));
                }
            });
        } else {
            searchSongs(it.title, 15, new Cb<List<Song>>() {
                public void ok(List<Song> songs) {
                    body.removeAllViews();
                    if (!songs.isEmpty()) {
                        body.addView(sectionTitle("Populares"));
                        showTrackList(body, songs, MODE_RADIO);
                    }
                }
            });
        }
        if (it.id == null || !it.id.startsWith("UC")) {
            getJson(saavn("search.getAlbumResults", "n=12&p=1&q=" + enc(it.title)), new Cb<JSONObject>() {
                public void ok(JSONObject o) {
                    if (o != null) addAlbumRow(body, "Álbuns", parseItems(o.optJSONArray("results"), "Álbum"), false);
                }
            });
        }
    }

    // ---------- biblioteca / favoritos / playlists locais / community / mood ----------
    void showLiked() {
        LinearLayout page = col();
        List<Song> liked = likedSongs();
        page.addView(detailHeader("", "Playlist", "Favoritos", liked.size() + " músicas curtidas", liked));
        LinearLayout body = col();
        if (PHONE) pad(body, 36, 26, 36, 0); else pad(body, 48, 26, 48, 0);
        if (liked.isEmpty()) body.addView(loadingRow("Nenhuma música curtida ainda. Segure OK numa música ou toque no ♥ do player."));
        else showTrackList(body, liked);
        LinearLayout wrap = col();
        wrap.addView(page); wrap.addView(body);
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(BG2); sv.setFillViewport(true);
        sv.addView(wrap, new ViewGroup.LayoutParams(-1, -2));
        setContent(sv, "liked");
    }
    void showLibrary() {
        LinearLayout page = col();
        page.addView(tv("Biblioteca", 34, TXT, true));
        page.addView(tv("Suas músicas, playlists e o que você deixou pela metade",
            15, MUT, false), lpM(-2, -2, 0, 6, 0, 0));
        LinearLayout r = row();
        r.setLayoutParams(lpM(-1, -2, 0, 24, 0, 0));
        // Altura com folga de verdade: o texto renderiza ~1,9x e a
        // contagem saia cortada embaixo com 236.
        int libH = PHONE ? s(300) : s(330);
        r.addView(libCard("♥", "Favoritos", likedSongs().size() + " músicas", 0xFF450AF5, "liked"), lpM(0, libH, 0, 0, 18, 0));
        ((LinearLayout.LayoutParams) r.getChildAt(0).getLayoutParams()).weight = 1;
        r.addView(libCard("☰", "Minhas playlists", localPlaylists().size() + " playlists", CARD, "playlists"), lpM(0, libH, 0, 0, 18, 0));
        ((LinearLayout.LayoutParams) r.getChildAt(1).getLayoutParams()).weight = 1;
        r.addView(libCard("↺", "Ouvido recentemente", historySongs().size() + " músicas", CARD, "recent"), lpM(0, libH, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) r.getChildAt(2).getLayoutParams()).weight = 1;
        page.addView(r);
        LinearLayout r2 = row();
        r2.setLayoutParams(lpM(-1, -2, 0, 18, 0, 0));
        r2.addView(libCard("▶", "Continuar assistindo", jamContinueItems().size() + " títulos no Lil Cine", 0xFF7F1D1D, "jamflix"), lpM(0, libH, 0, 0, 18, 0));
        ((LinearLayout.LayoutParams) r2.getChildAt(0).getLayoutParams()).weight = 1;
        r2.addView(libCard("＋", "Minha lista", jamMyList().size() + " filmes e séries salvos", CARD, "jamflix"), lpM(0, libH, 0, 0, 18, 0));
        ((LinearLayout.LayoutParams) r2.getChildAt(1).getLayoutParams()).weight = 1;
        r2.addView(libCard("◉", "Rádio de humor", "Treino, chill, noite, foco e festa", CARD, "mood"), lpM(0, libH, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) r2.getChildAt(2).getLayoutParams()).weight = 1;
        page.addView(r2);
        List<Song> recent = historySongs();
        if (!recent.isEmpty()) {
            page.addView(sectionTitle("Continue ouvindo"));
            int n = Math.min(4, recent.size());
            for (int i = 0; i < n; i++)
                page.addView(songRowCompact(recent.get(i), recent, i + 1), lpM(-1, -2, 0, 0, 0, 10));
        }
        setContent(scrollPage(page), "library");
    }
    View libCard(String icon, String title, String sub, int color, final String dest) {
        LinearLayout c = col();
        pad(c, 26, 26, 26, 26);
        focusable(c, color, 16);
        c.addView(tv(icon, 36, TXT, true));
        TextView libTitle = tv(title, PHONE ? 17 : 21, TXT, true);
        libTitle.setMaxLines(2);
        c.addView(libTitle, lpM(-1, -2, 0, 18, 0, 6));
        TextView subView = tv(sub, 14, 0xFFD8D8D8, false);
        subView.setMaxLines(2);
        c.addView(subView, lpM(-1, -2, 0, 0, 0, 8));
        c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            if (dest.equals("recent")) {
                LinearLayout p = col();
                p.addView(tv("Ouvido recentemente", 34, TXT, true));
                LinearLayout b = col(); b.setLayoutParams(lpM(-1, -2, 0, 26, 0, 0));
                showTrackList(b, historySongs(), MODE_RADIO);
                p.addView(b);
                pushBack(new Runnable() { public void run() { showLibrary(); } });
                setContent(scrollPage(p), "recent");
            } else go(dest);
        }});
        return c;
    }
    void showPlaylists() {
        LinearLayout page = col();
        page.addView(tv("Minhas playlists", 34, TXT, true));
        TextView create = tv("＋ Nova playlist", 17, Color.BLACK, true);
        pad(create, 28, 14, 28, 14);
        focusable(create, GREEN, 40);
        create.setLayoutParams(lpM(-2, -2, 0, 24, 0, 26));
        create.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            textInputDialog("Nome da playlist", new Cb<String>() {
                public void ok(String name) {
                    if (name.trim().isEmpty()) return;
                    Map<String, List<Song>> m = localPlaylists();
                    if (!m.containsKey(name.trim())) m.put(name.trim(), new ArrayList<Song>());
                    savePlaylists(m); showPlaylists();
                }
            });
        }});
        page.addView(create);
        Map<String, List<Song>> m = localPlaylists();
        if (m.isEmpty()) page.addView(loadingRow("Nenhuma playlist ainda. Crie uma e adicione músicas segurando OK nelas."));
        for (final Map.Entry<String, List<Song>> e : m.entrySet()) {
            LinearLayout r = row();
            r.setGravity(Gravity.CENTER_VERTICAL);
            pad(r, 22, 18, 22, 18);
            focusable(r, CARD, 14);
            r.setLayoutParams(lpM(-1, -2, 0, 0, 0, 12));
            r.addView(tv("☰", 24, MUT, true), lp(s(56), -2));
            LinearLayout t = col();
            t.addView(tv(e.getKey(), 19, TXT, true));
            t.addView(tv(e.getValue().size() + " músicas", 13, MUT, false));
            r.addView(t, lpM(0, -2, 10, 0, 0, 0));
            ((LinearLayout.LayoutParams) t.getLayoutParams()).weight = 1;
            r.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                LinearLayout p = col();
                p.addView(detailHeader(e.getValue().isEmpty() ? "" : e.getValue().get(0).image,
                    "Playlist", e.getKey(), e.getValue().size() + " músicas", e.getValue()));
                LinearLayout b = col(); if (PHONE) pad(b, 36, 26, 36, 0); else pad(b, 48, 26, 48, 0);
                showTrackList(b, e.getValue());
                LinearLayout wrap = col(); wrap.addView(p); wrap.addView(b);
                ScrollView sv = new ScrollView(MainActivity.this);
                sv.setBackgroundColor(BG2); sv.setFillViewport(true);
                sv.addView(wrap, new ViewGroup.LayoutParams(-1, -2));
                pushBack(new Runnable() { public void run() { showPlaylists(); } });
                setContent(sv, "localplaylist");
            }});
            page.addView(r);
        }
        setContent(scrollPage(page), "playlists");
    }
    void showCommunity() {
        LinearLayout page = col();
        page.addView(tv("Comunidade", 34, TXT, true));
        page.addView(tv("Playlists em alta da comunidade", 15, MUT, false), lpM(-2, -2, 0, 6, 0, 10));
        final LinearLayout body = col();
        body.addView(loadingRow("Carregando…"));
        page.addView(body);
        setContent(scrollPage(page), "community");
        getJsonArr(INVIDIOUS[0] + "/api/v1/search?q=" + enc("playlist hits brasil sertanejo funk") + "&type=playlist&region=BR",
            new Cb<JSONArray>() {
                public void ok(JSONArray a) {
                    body.removeAllViews();
                    List<Item> pls = new ArrayList<>();
                    if (a != null) for (int i = 0; i < a.length() && pls.size() < 20; i++) {
                        JSONObject o = a.optJSONObject(i);
                        if (o == null || !"playlist".equals(o.optString("type"))) continue;
                        Item it = new Item();
                        it.id = o.optString("playlistId");
                        it.title = clean(o.optString("title"));
                        it.sub = clean(o.optString("author")) + " · " + o.optInt("videoCount") + " músicas";
                        it.image = o.optString("playlistThumbnail");
                        it.extra = "yt";
                        pls.add(it);
                    }
                    if (pls.isEmpty()) body.addView(loadingRow("Sem conexão."));
                    else addAlbumRow(body, "Community Playlists", pls, true);
                }
            });
    }
    void showMood() {
        LinearLayout page = col();
        page.addView(tv("Rádio de humor", 34, TXT, true));
        LinearLayout chips = row();
        chips.setLayoutParams(lpM(-2, -2, 0, 22, 0, 6));
        String[] langs = {"Português", "English", "Español", "Hindi"};
        for (final String l : langs) {
            TextView c = tv(l, 15, TXT, true);
            pad(c, 22, 10, 22, 10);
            focusable(c, CARD2, 30);
            c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { toast("Idioma: " + l); } });
            chips.addView(c, lpM(-2, -2, 0, 0, 12, 0));
        }
        page.addView(PHONE ? hRow(chips) : chips);
        final LinearLayout body = col();
        page.addView(body);
        Object[][] moods = {
            {"😊 Feliz", "happy songs feel good", 0xFFF59E0B}, {"😢 Triste", "sad songs emotional", 0xFF3B82F6},
            {"💪 Treino", "workout motivation songs", 0xFFEF4444}, {"🌙 Relaxar", "relax chill acoustic", 0xFF8B5CF6},
            {"❤️ Romance", "romantic love songs", 0xFFEC4899}, {"🎉 Festa", "party dance hits", 0xFF22C55E},
            {"🎧 Foco", "lofi focus beats", 0xFF14B8A6}, {"🚗 Estrada", "road trip songs", 0xFFF97316}};
        LinearLayout grid = col();
        grid.setLayoutParams(lpM(-1, -2, 0, 20, 0, 0));
        int moodCols = PHONE ? 2 : 4;
        for (int i = 0; i < moods.length; i += moodCols) {
            LinearLayout r = row();
            for (int j = i; j < Math.min(i + moodCols, moods.length); j++) {
                final Object[] m = moods[j];
                TextView c = tv((String) m[0], 21, TXT, true);
                pad(c, 24, 24, 24, 24);
                c.setGravity(Gravity.BOTTOM);
                focusable(c, (Integer) m[2], 14);
                c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                    body.removeAllViews();
                    body.addView(loadingRow("Montando rádio " + m[0] + "…"));
                    searchSongs((String) m[1], 25, new Cb<List<Song>>() {
                        public void ok(List<Song> songs) {
                            body.removeAllViews();
                            addSongRow(body, (String) m[0], songs);
                            if (!songs.isEmpty()) playQueue(songs, 0, MODE_ORDERED);
                        }
                    });
                }});
                r.addView(c, lpM(0, PHONE ? s(170) : s(150), 0, 0, 16, 16));
                ((LinearLayout.LayoutParams) c.getLayoutParams()).weight = 1;
            }
            grid.addView(r);
        }
        page.addView(grid, 2);
        setContent(scrollPage(page), "mood");
    }

    // ---------- World Radio ----------
    void showRadio() {
        LinearLayout page = col();
        page.addView(tv("Rádio mundial", 34, TXT, true));
        page.addView(tv("Estações ao vivo do mundo todo · Brasil primeiro", 15, MUT, false), lpM(-2, -2, 0, 6, 0, 18));
        LinearLayout chips = row();
        String[][] opts = {{"Brasil", "bycountry/Brazil"}, {"Top mundial", "topvote/40"},
            {"Rock", "bytag/rock"}, {"Pop", "bytag/pop"}, {"Jazz", "bytag/jazz"},
            {"Sertanejo", "bytag/sertanejo"}, {"Notícias", "bytag/news"}};
        final LinearLayout body = col();
        for (final String[] o : opts) {
            TextView c = tv(o[0], 15, TXT, true);
            pad(c, 22, 10, 22, 10);
            focusable(c, CARD2, 30);
            c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { loadStations(body, o[1]); } });
            chips.addView(c, lpM(-2, -2, 0, 0, 12, 0));
        }
        page.addView(PHONE ? hRow(chips) : chips);
        page.addView(body);
        setContent(scrollPage(page), "radio");
        loadStations(body, "bycountry/Brazil");
    }
    void loadStations(final LinearLayout body, String path) {
        body.removeAllViews();
        body.addView(loadingRow("Buscando estações…"));
        String url = "https://de1.api.radio-browser.info/json/stations/" + path +
            (path.contains("?") ? "" : "?limit=40&order=votes&reverse=true&hidebroken=true");
        getJsonArr(url, new Cb<JSONArray>() {
            public void ok(JSONArray a) {
                body.removeAllViews();
                if (a == null || a.length() == 0) { body.addView(loadingRow("Nenhuma estação encontrada.")); return; }
                LinearLayout grid = col();
                grid.setLayoutParams(lpM(-1, -2, 0, 22, 0, 0));
                List<Item> stations = new ArrayList<>();
                for (int i = 0; i < a.length(); i++) {
                    JSONObject o = a.optJSONObject(i);
                    Item it = new Item();
                    it.title = clean(o.optString("name"));
                    it.sub = o.optString("country") + (o.optString("state").isEmpty() ? "" : " · " + o.optString("state"));
                    it.image = o.optString("favicon");
                    it.url = o.optString("url_resolved");
                    if (it.url.isEmpty()) it.url = o.optString("url");
                    if (!it.url.isEmpty()) stations.add(it);
                }
                int stCols = PHONE ? 1 : 3;
                for (int i = 0; i < stations.size(); i += stCols) {
                    LinearLayout r = row();
                    for (int j = i; j < Math.min(i + stCols, stations.size()); j++) {
                        final Item it = stations.get(j);
                        LinearLayout c = row();
                        c.setGravity(Gravity.CENTER_VERTICAL);
                        pad(c, 18, 16, 18, 16);
                        focusable(c, CARD, 14);
                        ImageView iv = new ImageView(MainActivity.this);
                        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
                        iv.setBackground(round(CARD2, 10));
                        c.addView(iv, lp(s(72), s(72)));
                        loadImg(iv, it.image, s(72));
                        LinearLayout t = col();
                        TextView tt = tv(it.title, 16, TXT, true);
                        tt.setMaxLines(2); tt.setEllipsize(android.text.TextUtils.TruncateAt.END);
                        t.addView(tt);
                        t.addView(tv(it.sub, 13, MUT, false));
                        c.addView(t, lpM(0, -2, 16, 0, 0, 0));
                        ((LinearLayout.LayoutParams) t.getLayoutParams()).weight = 1;
                        c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                            playStreamItem(it, "radio");
                            toast("📻 " + it.title);
                        }});
                        r.addView(c, lpM(0, s(132), 0, 0, 16, 16));
                        ((LinearLayout.LayoutParams) c.getLayoutParams()).weight = 1;
                    }
                    grid.addView(r);
                }
                body.addView(grid);
            }
        });
    }

    // ---------- Live TV (iptv-org BR) ----------
    List<Item> tvAll = null;
    void showTv() {
        LinearLayout page = col();
        TextView h = tv("TV ao vivo", 38, TXT, true);
        page.addView(h);
        page.addView(tv("Canais ao vivo · Brasil", 15, MUT, false), lpM(-2, -2, 0, 6, 0, 16));
        final LinearLayout body = col();
        body.addView(loadingRow("Carregando canais…"));
        page.addView(body);
        setContent(scrollPage(page), "tv");
        loadTvChannels(new Cb<List<Item>>() {
            public void ok(List<Item> all) {
                body.removeAllViews();
                if (all.isEmpty()) { body.addView(loadingRow("Não consegui carregar a lista de canais.")); return; }
                Map<String, List<Item>> cats = new LinkedHashMap<>();
                for (Item it : all) {
                    String cat = it.extra == null || it.extra.isEmpty() ? "Geral" : it.extra.split(";")[0].trim();
                    if (!cats.containsKey(cat)) cats.put(cat, new ArrayList<Item>());
                    cats.get(cat).add(it);
                }
                int[] colors = {0xFFEC4899, 0xFF8B5CF6, 0xFF3B82F6, 0xFF22C55E, 0xFFF59E0B, 0xFFEF4444, 0xFF14B8A6, 0xFFF97316};
                if (taste != null && taste.enabled() && taste.hasTaste()
                        && !taste.topChannels(1).isEmpty()) {
                    final List<String> favCh = taste.topChannels(8);
                    List<Item> mine = new ArrayList<>();
                    for (Item it : all) if (favCh.contains(it.title)) mine.add(it);
                    if (!mine.isEmpty()) addChannelRow(body, "Seus canais · " + taste.profileName(), mine);
                }
                addChannelRow(body, "Em destaque", all.subList(0, Math.min(20, all.size())));
                body.addView(sectionTitle("Categorias"));
                LinearLayout grid = col();
                List<String> keys = new ArrayList<>(cats.keySet());
                int catCols = PHONE ? 2 : 4;
                for (int i = 0; i < keys.size(); i += catCols) {
                    LinearLayout r = row();
                    for (int j = i; j < Math.min(i + catCols, keys.size()); j++) {
                        final String cat = keys.get(j);
                        final List<Item> chans = cats.get(cat);
                        LinearLayout c = col();
                        pad(c, 24, 22, 24, 22);
                        focusable(c, colors[j % colors.length], 14);
                        c.addView(tv(cat, 20, TXT, true));
                        c.addView(tv(chans.size() + " canais", 14, 0xFFEEEEEE, false), lpM(-2, -2, 0, 6, 0, 0));
                        c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                            showTvCategory(cat, chans);
                        }});
                        r.addView(c, lpM(0, s(146), 0, 0, 16, 16));
                        ((LinearLayout.LayoutParams) c.getLayoutParams()).weight = 1;
                    }
                    grid.addView(r);
                }
                body.addView(grid);
            }
        });
    }
    void addChannelRow(LinearLayout body, String title, final List<Item> chans) {
        body.addView(sectionTitle(title));
        LinearLayout r = row();
        for (int i = 0; i < chans.size(); i++) {
            final Item it = chans.get(i);
            final int idx = i;
            LinearLayout c = col();
            c.setGravity(Gravity.CENTER_HORIZONTAL);
            pad(c, 16, 16, 16, 16);
            focusable(c, CARD, 14);
            ImageView iv = new ImageView(this);
            iv.setScaleType(ImageView.ScaleType.FIT_CENTER);
            iv.setBackground(round(0xFF222222, 10));
            c.addView(iv, lp(s(200), s(112)));
            loadImg(iv, it.image, s(200));
            TextView t = tv(it.title, 15, TXT, true);
            t.setMaxLines(1); t.setEllipsize(android.text.TextUtils.TruncateAt.END);
            t.setGravity(Gravity.CENTER);
            c.addView(t, lpM(s(200), -2, 0, 12, 0, 2));
            c.addView(tv(it.sub, 12, MUT, false));
            c.setLayoutParams(lpM(-2, -2, 0, 0, 18, 8));
            c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                tvChannels = chans; tvIndex = idx; playTvChannel();
            }});
            r.addView(c);
        }
        body.addView(hRow(r));
    }
    void showTvCategory(final String cat, final List<Item> chans) {
        LinearLayout page = col();
        page.addView(tv(cat, 34, PINK, true));
        page.addView(tv(chans.size() + " canais", 15, MUT, false), lpM(-2, -2, 0, 6, 0, 20));
        LinearLayout grid = col();
        int chCols = PHONE ? 1 : 4;
        for (int i = 0; i < chans.size(); i += chCols) {
            LinearLayout r = row();
            for (int j = i; j < Math.min(i + chCols, chans.size()); j++) {
                final Item it = chans.get(j);
                final int idx = j;
                LinearLayout c = row();
                c.setGravity(Gravity.CENTER_VERTICAL);
                pad(c, 16, 14, 16, 14);
                focusable(c, CARD, 12);
                ImageView iv = new ImageView(this);
                iv.setScaleType(ImageView.ScaleType.FIT_CENTER);
                iv.setBackground(round(0xFF222222, 8));
                c.addView(iv, lp(s(96), s(64)));
                loadImg(iv, it.image, s(96));
                LinearLayout t = col();
                TextView tt = tv(it.title, 15, TXT, true);
                tt.setMaxLines(2); tt.setEllipsize(android.text.TextUtils.TruncateAt.END);
                t.addView(tt);
                t.addView(tv(it.sub, 12, MUT, false));
                c.addView(t, lpM(0, -2, 14, 0, 0, 0));
                ((LinearLayout.LayoutParams) t.getLayoutParams()).weight = 1;
                c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                    tvChannels = chans; tvIndex = idx; playTvChannel();
                }});
                r.addView(c, lpM(0, s(120), 0, 0, 14, 14));
                ((LinearLayout.LayoutParams) c.getLayoutParams()).weight = 1;
            }
            grid.addView(r);
        }
        page.addView(grid);
        pushBack(new Runnable() { public void run() { showTv(); } });
        setContent(scrollPage(page), "tvcat");
    }
    // Fontes de canais (Ajustes > TV ao vivo liga/desliga cada uma):
    // iptv-org Brasil/Portugues/Portugal, categorias mundiais,
    // FAST (LG Channels), playlists M3U do usuario e addons Stremio
    // com catalogo de TV. Dedupe por URL, BR conhecidos primeiro.
    String[][] tvSourceDefs() {
        return new String[][]{
            {"tv_src_br", "Brasil · iptv-org",
                "https://iptv-org.github.io/iptv/countries/br.m3u", "1"},
            {"tv_src_por", "Português · iptv-org",
                "https://iptv-org.github.io/iptv/languages/por.m3u", "1"},
            {"tv_src_pt", "Portugal · iptv-org",
                "https://iptv-org.github.io/iptv/countries/pt.m3u", "1"},
            {"tv_src_samsung", "Samsung TV Plus Brasil",
                "https://apsattv.com/ssungbra.m3u", "1"},
            {"tv_src_lgbr", "LG Channels Brasil",
                "https://apsattv.com/lg.m3u", "1"},
            {"tv_src_pluto", "Pluto TV Brasil", "pluto:", "1"},
            {"tv_src_cats", "Categorias mundiais · iptv-org",
                "https://iptv-org.github.io/iptv/categories/movies.m3u|"
                + "https://iptv-org.github.io/iptv/categories/news.m3u|"
                + "https://iptv-org.github.io/iptv/categories/sports.m3u|"
                + "https://iptv-org.github.io/iptv/categories/kids.m3u|"
                + "https://iptv-org.github.io/iptv/categories/music.m3u|"
                + "https://iptv-org.github.io/iptv/categories/documentary.m3u", "0"},
            {"tv_src_fast", "FAST · LG Channels (mundial)",
                "https://apsattv.com/lg.m3u", "0"},
            {"tv_src_usa", "USA TV · addon Stremio",
                "addon:https://raw.githubusercontent.com/yowmamasita/usa-tv-next/main", "0"},
        };
    }
    void parseM3u(String m3u, String sourceLabel, List<Item> out,
            java.util.Set<String> seenUrls) {
        parseM3u(m3u, sourceLabel, out, seenUrls, false, "");
    }
    // filterBr: so canais "(BR)" da lista (LG Channels: 42 BR de
    // 1286 mundiais). groupOverride: categoria propria da fonte
    // (Samsung/LG Brasil nao tem group-title na lista).
    void parseM3u(String m3u, String sourceLabel, List<Item> out,
            java.util.Set<String> seenUrls, boolean filterBr,
            String groupOverride) {
        String name = "", logo = "", group = "";
        java.util.Map<String,String> hdrs = null;
        for (String line : m3u.split("\n")) {
            line = line.trim();
            if (line.startsWith("#EXTINF")) {
                name = line.contains(",") ? line.substring(line.lastIndexOf(',') + 1).trim() : "Canal";
                logo = attr(line, "tvg-logo");
                group = attr(line, "group-title");
                hdrs = null;
            } else if (line.startsWith("#EXTVLCOPT:")) {
                String opt = line.substring("#EXTVLCOPT:".length());
                int eq = opt.indexOf('=');
                if (eq > 0) {
                    String k = opt.substring(0, eq).trim().toLowerCase(Locale.ROOT);
                    String v = opt.substring(eq + 1).trim();
                    String hk = k.equals("http-referrer") || k.equals("http-referer")
                        ? "Referer" : k.equals("http-user-agent") ? "User-Agent" : "";
                    if (!hk.isEmpty() && !v.isEmpty()) {
                        if (hdrs == null) hdrs = new java.util.HashMap<>();
                        hdrs.put(hk, v);
                    }
                }
            } else if (line.startsWith("http") && !name.isEmpty()) {
                String url = line.replace("cdn.live.br1.jmvstream.com/w/LVW-10801/LVW10801_Xvg4R0u57n/chunklist.m3u8",
                    "cdn.jmvstream.com/w/LVW-10801/LVW10801_Xvg4R0u57n/playlist.m3u8");
                boolean br = name.contains("(BR)");
                if ((!filterBr || br) && seenUrls.add(url)) {
                    Item it = new Item();
                    String clean = name.replaceAll("\\s*\\(\\d+p\\)", "")
                        .replaceAll("\\s*\\[[^]]*]", "")
                        .replaceAll("\\s*\\(BR\\)\\s*$", "").trim();
                    // Samsung: "2038 Record News" -> "Record News"
                    if (groupOverride.startsWith("Samsung"))
                        clean = clean.replaceAll("^\\d{3,5}\\s+", "");
                    if (clean.equals("TV Globo Brasilia")) clean = "Globo";
                    it.title = clean; it.image = logo; it.url = url;
                    it.headers = hdrs;
                    it.sub = sourceLabel;
                    it.extra = !groupOverride.isEmpty() ? groupOverride
                        : group == null || group.isEmpty() ? sourceLabel : group;
                    out.add(it);
                }
                name = ""; hdrs = null;
            }
        }
    }

    void parseAddonTv(String base, String label, List<Item> out,
            java.util.Set<String> seen) throws Exception {
        JSONObject m = new JSONObject(httpGet(base + "/manifest.json"));
        JSONArray cats = m.optJSONArray("catalogs");
        if (cats == null) return;
        for (int j = 0; j < cats.length(); j++) {
            JSONObject c = cats.optJSONObject(j);
            if (c == null) continue;
            String type = c.optString("type");
            if (!type.equals("tv") && !type.equals("channel")) continue;
            String cid = c.optString("id");
            if (cid.isEmpty()) continue;
            JSONObject r = new JSONObject(httpGet(base
                + "/catalog/" + type + "/" + enc(cid) + ".json"));
            JSONArray metas = r.optJSONArray("metas");
            if (metas == null) continue;
            for (int k = 0; k < metas.length(); k++) {
                JSONObject meta = metas.optJSONObject(k);
                if (meta == null) continue;
                String mid = meta.optString("id");
                if (mid.isEmpty()) continue;
                String key = "addon-tv:" + base + ":" + type + ":" + mid;
                if (!seen.add(key)) continue;
                Item it = new Item();
                it.id = mid; it.kind2 = "addon-tv";
                it.title = meta.optString("name", "Canal");
                it.image = meta.optString("poster");
                if (it.image.isEmpty()) it.image = meta.optString("logo");
                it.url = key;
                it.sub = label;
                JSONArray genres = meta.optJSONArray("genres");
                it.extra = genres != null && genres.length() > 0
                    && !genres.optString(0).isEmpty()
                    ? genres.optString(0) : c.optString("name", label);
                it.extra2 = base + "\n" + type;
                out.add(it);
            }
        }
    }
    void loadTvChannels(final Cb<List<Item>> cb) {
        if (tvAll != null) { cb.ok(tvAll); return; }
        net.execute(new Runnable() { public void run() {
            final List<Item> out = new ArrayList<>();
            java.util.Set<String> seen = new java.util.HashSet<>();
            for (String[] def : tvSourceDefs()) {
                if (!prefs.getBoolean(def[0], def[3].equals("1"))) continue;
                for (String url : def[2].split("\\|")) {
                    try {
                        if (url.startsWith("addon:"))
                            parseAddonTv(url.substring(6), def[1], out, seen);
                        else if (url.startsWith("pluto:"))
                            plutoChannels(out, seen);
                        else if (def[0].equals("tv_src_lgbr"))
                            parseM3u(httpGet(url), def[1], out, seen,
                                true, "LG Channels Brasil");
                        else if (def[0].equals("tv_src_samsung"))
                            parseM3u(httpGet(url), def[1], out, seen,
                                false, "Samsung TV Plus Brasil");
                        else parseM3u(httpGet(url), def[1], out, seen);
                    } catch (Exception e) {
                        android.util.Log.i("JammifyTV", "tv fonte falhou " + def[1]);
                    }
                }
            }
            // Playlists M3U proprias do usuario (Ajustes)
            String custom = prefs.getString("tv_custom_m3u", "");
            for (String part : custom.split("[,\\s]+")) {
                String u = part.trim();
                if (!u.startsWith("http")) continue;
                try { parseM3u(httpGet(u), "Minha lista", out, seen); }
                catch (Exception ignored) {}
            }
            // Addons Stremio com catalogo tv/channel (King Cine TV
            // entra aqui): metas viram canais, stream ao tocar.
            try {
                JSONArray stored = addonsStored();
                for (int i = 0; i < stored.length(); i++) {
                    JSONObject o = stored.optJSONObject(i);
                    if (o == null || !o.optBoolean("enabled", true)) continue;
                    String base = jamManifestBase(o.optString("base"));
                    if (base.isEmpty()) continue;
                    try {
                        parseAddonTv(base, o.optString("name", "Addon"), out, seen);
                    } catch (Exception ignored) {}
                }
            } catch (Exception ignored) {}
            // Canais mortos conhecidos (falharam ao tocar): esconde
            // se o ajuste estiver ligado, senao marca no subtitulo.
            java.util.Set<String> dead = prefs.getStringSet("tv_dead_urls",
                new java.util.HashSet<String>());
            boolean hideDead = prefs.getBoolean("set_tv_hide_dead", true);
            List<Item> alive = new ArrayList<>();
            for (Item it : out) {
                if (dead.contains(it.url)) {
                    if (hideDead) continue;
                    it.sub = it.sub + " · offline?";
                }
                alive.add(it);
            }
            String[] fav = {"Globo", "GloboNews", "SBT", "Record", "Band", "TV Cultura", "Cultura",
                "TV Brasil", "CNN", "Jovem Pan", "RedeTV", "Gazeta", "Futura", "Senado", "Câmara"};
            Collections.sort(alive, new Comparator<Item>() {
                public int compare(Item a, Item b) { return rank(a) - rank(b); }
                int rank(Item it) {
                    for (int i = 0; i < fav.length; i++)
                        if (it.title.toLowerCase().contains(fav[i].toLowerCase())) return i;
                    return 100;
                }
            });
            android.util.Log.i("JammifyTV", "tv canais=" + alive.size()
                + " fontes=" + out.size() + " mortos=" + dead.size());
            tvAll = alive;
            ui.post(new Runnable() { public void run() { cb.ok(alive); } });
        }});
    }
    void tvMarkDead(Item it) {
        if (it == null || it.url == null || it.url.isEmpty()) return;
        java.util.Set<String> dead = new java.util.HashSet<>(
            prefs.getStringSet("tv_dead_urls", new java.util.HashSet<String>()));
        dead.add(it.url);
        prefs.edit().putStringSet("tv_dead_urls", dead).apply();
        tvAll = null; // recarrega sem o morto
    }
    String attr(String line, String key) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile(key + "=\"([^\"]*)\"").matcher(line);
        return m.find() ? m.group(1) : "";
    }
    void playTvChannel() {
        if (tvIndex < 0 || tvIndex >= tvChannels.size()) return;
        final Item it = tvChannels.get(tvIndex);
        if (taste != null) taste.recordChannel(it.title, it.extra, 1.0);
        prefs.edit().putString("tv_last_channel", it.title).apply();
        if ("pluto-tv".equals(it.kind2)) {
            // Pluto: JWT da sessao anonima resolve na hora de tocar.
            showLoading();
            net.execute(new Runnable() { public void run() {
                try {
                    final String url = plutoStitchChannel(it.id);
                    ui.post(new Runnable() { public void run() {
                        hideLoading();
                        Item play = new Item();
                        play.title = it.title; play.image = it.image;
                        play.url = url; play.sub = it.sub; play.extra = it.extra;
                        if (externalPlayer()) {
                            nowKind = "tv"; nowItem = play; extDurMs = 0;
                            launchExternal(url, it.title, 0, "", null, "tv");
                            return;
                        }
                        playStreamItem(play, "tv");
                        showTvPlayer();
                    }});
                } catch (Exception e) {
                    ui.post(new Runnable() { public void run() {
                        hideLoading();
                        toast("Pluto TV não respondeu agora. Tente de novo.");
                    }});
                }
            }});
            return;
        }
        if ("addon-tv".equals(it.kind2)) {
            // Canal de addon Stremio: resolve o stream ao tocar.
            showLoading();
            String[] bt = it.extra2.split("\n", 2);
            final String base = bt.length > 0 ? bt[0] : "";
            final String type = bt.length > 1 ? bt[1] : "tv";
            getJson(base + "/stream/" + type + "/" + enc(it.id) + ".json",
                new Cb<JSONObject>() { public void ok(JSONObject o) {
                    JSONArray streams = o == null ? null : o.optJSONArray("streams");
                    String url = "";
                    java.util.Map<String,String> hdrs = null;
                    if (streams != null) for (int i = 0; i < streams.length(); i++) {
                        JSONObject st = streams.optJSONObject(i);
                        if (st != null && !st.optString("url").isEmpty()) {
                            url = jamEncodeUrl(st.optString("url"));
                            hdrs = jamStreamHeaders(st);
                            break;
                        }
                    }
                    hideLoading();
                    if (url.isEmpty()) {
                        toast("Este canal do addon não devolveu stream agora.");
                        tvMarkDead(it); return;
                    }
                    Item play = new Item();
                    play.title = it.title; play.image = it.image;
                    play.url = url; play.sub = it.sub; play.extra = it.extra;
                    play.headers = hdrs;
                    if (externalPlayer()) {
                        nowKind = "tv"; nowItem = play; extDurMs = 0;
                        launchExternal(url, it.title, 0, "", hdrs, "tv");
                        return;
                    }
                    playStreamItem(play, "tv");
                    showTvPlayer();
                }});
            return;
        }
        if (externalPlayer()) {
            nowKind = "tv"; nowItem = it; extDurMs = 0;
            launchExternal(it.url, it.title, 0, "", it.headers, "tv");
            return;
        }
        playStreamItem(it, "tv");
        showTvPlayer();
    }
    void toggleOrientation() {
        int cur = getResources().getConfiguration().orientation;
        setRequestedOrientation(cur == android.content.res.Configuration.ORIENTATION_LANDSCAPE
            ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            : android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
    }
    void tvZap(int dir) {
        if (tvChannels.isEmpty()) return;
        tvIndex = (tvIndex + dir + tvChannels.size()) % tvChannels.size();
        playTvChannel();
    }
    void showTvPlayer() {
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        FrameLayout fr = new FrameLayout(this);
        fr.setBackgroundColor(Color.BLACK);
        android.view.SurfaceView pv = new android.view.SurfaceView(this);
        try { player.setVideoSurfaceView(pv); }
        catch (Throwable e) { android.util.Log.e("JammifyTV", "surface falhou", e); }
        fr.addView(pv, new FrameLayout.LayoutParams(-1, -1));
        // Toque na tela do filme: 1x mostra/esconde, 2x fecha.
        View.OnClickListener tap = new View.OnClickListener() {
            public void onClick(View v) { if (!jamSettingsOpen) jamGestureClick(); }
        };
        pv.setClickable(true); pv.setOnClickListener(tap);
        fr.setOnClickListener(tap);
        final int tvStyle = externalPlayer() ? 0 : playerMode();
        LinearLayout info = col();
        info.setBackground(tvStyle == 0
            ? roundStroke(0xF20A0F0C, 0, 0xFF1E3A28, 2) : null);
        if (tvStyle != 0) info.setBackgroundColor(0xAA000000);
        pad(info, 40, tvStyle == 2 ? 16 : 28, 40, tvStyle == 2 ? 16 : 28);
        info.addView(tv((tvStyle == 0 ? "📺  " : "")
            + (nowItem == null ? "" : nowItem.title), 30, TXT, true));
        if (tvStyle != 2)
            info.addView(tv((tvStyle == 0 ? "CANAL " : "Server 1 · ")
                + (tvIndex + 1) + "/" + tvChannels.size() +
                (PHONE ? " · toque nos botões pra trocar de canal"
                       : " · ◀ ▶ trocam de canal · VOLTAR sai"), 15,
                tvStyle == 0 ? GREEN : MUT, tvStyle == 0), lpM(-2, -2, 0, 6, 0, 0));
        if (PHONE) {
            LinearLayout tvBtns = row();
            tvBtns.addView(ctrlBtn("← Voltar", 18, TXT, new View.OnClickListener() {
                public void onClick(View v) { closeOverlay(); } }));
            tvBtns.addView(ctrlBtn("◀ Canal", 18, TXT, new View.OnClickListener() {
                public void onClick(View v) { tvZap(-1); } }), lpM(-2, -2, 16, 0, 0, 0));
            tvBtns.addView(ctrlBtn(player.isPlaying() ? "❚❚" : "▶", 20, TXT,
                new View.OnClickListener() {
                public void onClick(View v) { togglePlay(); } }), lpM(-2, -2, 16, 0, 0, 0));
            tvBtns.addView(ctrlBtn("Canal ▶", 18, TXT, new View.OnClickListener() {
                public void onClick(View v) { tvZap(1); } }), lpM(-2, -2, 16, 0, 0, 0));
            tvBtns.addView(ctrlBtn("⛶ Girar", 18, TXT, new View.OnClickListener() {
                public void onClick(View v) { toggleOrientation(); } }), lpM(-2, -2, 16, 0, 0, 0));
            info.addView(hRow(tvBtns), lpM(-1, -2, 0, 16, 0, 0));
        }
        FrameLayout.LayoutParams ip = new FrameLayout.LayoutParams(-1, -2);
        ip.gravity = Gravity.BOTTOM;
        fr.addView(info, ip);
        showOverlay(fr);
        fr.setFocusable(true); fr.requestFocus();
    }

    // ---------- Pluto TV Brasil (anonimo, sem conta) ----------
    // Varredura 16/12/2026: boot anonimo devolve JWT (~8h) e os
    // servidores da regiao do IP (no aparelho BR, catalogo BR
    // dublado PT). VOD: categorias + busca; stream HLS stitch com
    // anuncios SSAI do servico (mantidos, e o modelo gratis dele),
    // sem Widevine. Live: guide/channels + stitch de canal.
    final Object plutoLock = new Object();
    String plutoToken = "", plutoStitcher = "", plutoVod = "",
        plutoSearchBase = "", plutoChannelsBase = "";
    long plutoExpiry = 0;
    java.util.Map<String,String> plutoEpIds = new HashMap<>();
    List<int[]> plutoEpOrder = new ArrayList<>();
    boolean plutoCineEnabled() { return prefs.getBoolean("pluto_cine", true); }
    void plutoSession() throws Exception {
        synchronized (plutoLock) {
            if (!plutoToken.isEmpty()
                    && System.currentTimeMillis() < plutoExpiry - 300000) return;
            String clientId = prefs.getString("pluto_client_id", "");
            if (clientId.isEmpty()) {
                clientId = java.util.UUID.randomUUID().toString();
                prefs.edit().putString("pluto_client_id", clientId).apply();
            }
            String[][] params = {
                {"appName", "web"}, {"appVersion", "9.0.0"},
                {"deviceVersion", "unknown"}, {"deviceModel", "web"},
                {"deviceMake", "chrome"}, {"deviceType", "web"},
                {"clientID", clientId}, {"clientModelNumber", "1.0.0"},
                {"serverSideAds", "false"}, {"constraints", ""},
                {"drmCapabilities", "widevine:L3"}, {"blockingMode", ""},
                {"advertisingId", ""},
                {"sessionID", java.util.UUID.randomUUID().toString()},
                {"userId", ""}};
            StringBuilder u = new StringBuilder("https://boot.pluto.tv/v4/start?");
            for (int i = 0; i < params.length; i++) {
                if (i > 0) u.append('&');
                u.append(params[i][0]).append('=').append(enc(params[i][1]));
            }
            java.util.Map<String,String> h = new HashMap<>();
            h.put("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                + "AppleWebKit/537.36 Chrome/120 Safari/537.36");
            h.put("Origin", "https://pluto.tv");
            h.put("Referer", "https://pluto.tv/");
            JSONObject boot = new JSONObject(httpReq(u.toString(), "GET", h, null));
            plutoToken = boot.optString("sessionToken");
            JSONObject srv = boot.optJSONObject("servers");
            plutoStitcher = srv == null ? "" : srv.optString("stitcher");
            plutoVod = srv == null ? "" : srv.optString("vod");
            plutoSearchBase = srv == null ? "" : srv.optString("search");
            plutoChannelsBase = srv == null ? "" : srv.optString("channels");
            if (plutoVod.isEmpty()) plutoVod = "https://service-vod.clusters.pluto.tv";
            if (plutoSearchBase.isEmpty())
                plutoSearchBase = "https://service-media-search.clusters.pluto.tv";
            if (plutoChannelsBase.isEmpty())
                plutoChannelsBase = "https://service-channels.clusters.pluto.tv";
            long refresh = boot.optLong("refreshInSec", 28800);
            if (refresh <= 0 || refresh > 28800) refresh = 28800;
            plutoExpiry = System.currentTimeMillis() + refresh * 1000;
            JSONObject sess = boot.optJSONObject("session");
            android.util.Log.i("JammifyTV", "pluto sessao pais="
                + (sess == null ? "?" : sess.optString("countryCode"))
                + " refresh=" + refresh + "s");
            if (plutoToken.isEmpty()) throw new Exception("pluto sem token");
        }
    }
    JSONObject plutoGet(String base, String path) throws Exception {
        for (int attempt = 0; attempt < 2; attempt++) {
            plutoSession();
            String b = base.equals("vod") ? plutoVod
                : base.equals("search") ? plutoSearchBase : plutoChannelsBase;
            java.util.Map<String,String> h = new HashMap<>();
            h.put("Authorization", "Bearer " + plutoToken);
            h.put("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                + "AppleWebKit/537.36 Chrome/120 Safari/537.36");
            h.put("Origin", "https://pluto.tv");
            h.put("Referer", "https://pluto.tv/");
            try {
                return new JSONObject(httpReq(b + path, "GET", h, null));
            } catch (Exception e) {
                if (attempt == 1) throw e;
                synchronized (plutoLock) { plutoToken = ""; plutoExpiry = 0; }
            }
        }
        throw new Exception("pluto falhou");
    }
    String plutoStitchEpisode(String episodeId) throws Exception {
        plutoSession();
        return plutoStitcher + "/v2/stitch/hls/episode/" + enc(episodeId)
            + "/master.m3u8?jwt=" + enc(plutoToken);
    }
    String plutoStitchChannel(String channelId) throws Exception {
        plutoSession();
        return plutoStitcher + "/v2/stitch/hls/channel/" + enc(channelId)
            + "/master.m3u8?jwt=" + enc(plutoToken);
    }
    Item plutoItem(JSONObject o) {
        Item it = new Item();
        it.id = o.optString("_id", o.optString("id"));
        boolean series = "series".equals(o.optString("type"));
        it.kind2 = series ? "pluto-series" : "pluto-movie";
        it.title = o.optString("name");
        JSONArray covers = o.optJSONArray("covers");
        if (covers != null) for (int i = 0; i < covers.length(); i++) {
            JSONObject c = covers.optJSONObject(i);
            if (c != null && "347:500".equals(c.optString("aspectRatio")))
                it.image = c.optString("url");
        }
        if (it.image.isEmpty() && !it.id.isEmpty())
            it.image = "https://images.pluto.tv/" + (series ? "series" : "episodes")
                + "/" + it.id + "/poster.jpg";
        JSONObject feat = o.optJSONObject("featuredImage");
        it.backdrop = feat == null ? "" : feat.optString("path");
        if (it.backdrop.isEmpty()) {
            JSONObject p169 = o.optJSONObject("poster16_9");
            it.backdrop = p169 == null ? it.image : p169.optString("path", it.image);
        }
        String year = "";
        JSONObject clip = o.optJSONObject("clip");
        if (clip != null && clip.optString("originalReleaseDate").length() >= 4)
            year = clip.optString("originalReleaseDate").substring(0, 4);
        if (year.isEmpty()) {
            java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("(19|20)\\d\\d").matcher(o.optString("slug"));
            if (m.find()) year = m.group();
        }
        it.sub = (year.isEmpty() ? "" : year + "  ·  ")
            + "Pluto TV · grátis com anúncios";
        it.extra = o.optString("genre");
        it.extra2 = o.optString("description", o.optString("summary"));
        return it;
    }
    // Fileiras do catalogo VOD no Lil Cine (primeiras categorias).
    void plutoRows(final LinearLayout body) {
        if (!plutoCineEnabled()) return;
        final LinearLayout slot = col();
        body.addView(slot);
        net.execute(new Runnable() { public void run() {
            try {
                JSONObject d = plutoGet("vod",
                    "/v4/vod/categories?includeItems=true&offset=20");
                JSONArray cats = d.optJSONArray("categories");
                if (cats == null) return;
                final List<String> titles = new ArrayList<>();
                final List<List<Item>> rows = new ArrayList<>();
                for (int i = 0; i < cats.length() && rows.size() < 6; i++) {
                    JSONObject c = cats.optJSONObject(i);
                    if (c == null) continue;
                    JSONArray items = c.optJSONArray("items");
                    if (items == null || items.length() < 4) continue;
                    List<Item> rowItems = new ArrayList<>();
                    java.util.Set<String> seen = new java.util.HashSet<>();
                    for (int j = 0; j < items.length() && rowItems.size() < 20; j++) {
                        JSONObject o = items.optJSONObject(j);
                        if (o == null) continue;
                        String type = o.optString("type");
                        if (!type.equals("movie") && !type.equals("series")) continue;
                        Item it = plutoItem(o);
                        if (!it.id.isEmpty() && !it.title.isEmpty()
                                && seen.add(it.id)) rowItems.add(it);
                    }
                    if (rowItems.size() >= 4) {
                        titles.add("Pluto TV · " + c.optString("name", "Catálogo"));
                        rows.add(rowItems);
                    }
                }
                android.util.Log.i("JammifyTV", "pluto fileiras=" + rows.size());
                ui.post(new Runnable() { public void run() {
                    if (!screen.equals("jamflix")) return;
                    for (int i = 0; i < rows.size(); i++)
                        addPosterRow(slot, titles.get(i), rows.get(i));
                }});
            } catch (Exception e) {
                android.util.Log.i("JammifyTV", "pluto fileiras falhou " + e.getMessage());
            }
        }});
    }
    // Busca do Pluto dentro da busca do Lil Cine.
    void plutoCatalogSearch(final LinearLayout slot, final String q, final int filter) {
        if (!plutoCineEnabled()) return;
        net.execute(new Runnable() { public void run() {
            try {
                JSONObject d = plutoGet("search", "/v1/search?q=" + enc(q));
                JSONArray data = d.optJSONArray("data");
                if (data == null) return;
                final List<Item> items = new ArrayList<>();
                java.util.Set<String> seen = new java.util.HashSet<>();
                for (int i = 0; i < data.length() && items.size() < 18; i++) {
                    JSONObject o = data.optJSONObject(i);
                    if (o == null) continue;
                    String type = o.optString("type");
                    if (!type.equals("movie") && !type.equals("series")) continue;
                    if (filter == 1 && !type.equals("movie")) continue;
                    if (filter == 2 && !type.equals("series")) continue;
                    Item it = plutoItem(o);
                    if (!it.id.isEmpty() && !it.title.isEmpty()
                            && seen.add(it.id)) items.add(it);
                }
                if (items.isEmpty()) return;
                ui.post(new Runnable() { public void run() {
                    if (!q.equals(searchQuery.trim())
                            || !searchMode.equals("cine")) return;
                    slot.addView(sectionTitle("Pluto TV · grátis com anúncios"));
                    addPosterGrid(slot, items);
                }});
            } catch (Exception e) {
                android.util.Log.i("JammifyTV", "pluto busca falhou " + e.getMessage());
            }
        }});
    }
    // Canais ao vivo do Pluto (fonte "Pluto TV Brasil").
    void plutoChannels(List<Item> out, java.util.Set<String> seen) throws Exception {
        JSONObject d = plutoGet("channels", "/v2/guide/channels");
        JSONArray data = d.optJSONArray("data");
        if (data == null) return;
        int added = 0;
        for (int i = 0; i < data.length(); i++) {
            JSONObject o = data.optJSONObject(i);
            if (o == null) continue;
            String id = o.optString("id");
            String name = o.optString("name");
            if (id.isEmpty() || name.isEmpty()) continue;
            String key = "pluto-tv:" + id;
            if (!seen.add(key)) continue;
            Item it = new Item();
            it.id = id; it.kind2 = "pluto-tv";
            it.title = name; it.url = key;
            JSONArray imgs = o.optJSONArray("images");
            if (imgs != null) for (int j = 0; j < imgs.length(); j++) {
                JSONObject im = imgs.optJSONObject(j);
                if (im == null) continue;
                String type = im.optString("type");
                String url = im.optString("url");
                if (url.endsWith(".svg")) continue;
                if (type.equals("colorLogoPNG") || type.equals("logo")) {
                    it.image = url;
                    if (type.equals("colorLogoPNG")) break;
                }
            }
            it.sub = "Pluto TV Brasil";
            it.extra = "Pluto TV Brasil";
            out.add(it); added++;
        }
        android.util.Log.i("JammifyTV", "pluto canais=" + added);
    }
    // Fonte Pluto no detalhe de um titulo do catalogo comum: so
    // entra quando a busca casa o titulo (e o ano, se der).
    void jamExtraPluto(final Item it, final int season, final int episode,
                       final List<JamSource> all, final Runnable done) {
        if (!plutoCineEnabled() || nz(it.kind2).startsWith("pluto-")) {
            ui.post(done); return;
        }
        net.execute(new Runnable() { public void run() {
            int added = 0;
            try {
                JSONObject d = plutoGet("search", "/v1/search?q=" + enc(it.title));
                JSONArray data = d.optJSONArray("data");
                String year = "";
                java.util.regex.Matcher ym = java.util.regex.Pattern
                    .compile("(19|20)\\d\\d").matcher(nz(it.sub));
                if (ym.find()) year = ym.group();
                JSONObject best = null;
                if (data != null) for (int i = 0; i < data.length(); i++) {
                    JSONObject o = data.optJSONObject(i);
                    if (o == null || !it.kind2.equals(o.optString("type"))) continue;
                    String name = o.optString("name");
                    boolean exact = jamNorm(name).equals(jamNorm(it.title));
                    if (!exact && !jamTitleMatch(name, it.title)) continue;
                    if (!year.isEmpty() && !o.optString("slug").contains(year)
                            && !exact) continue;
                    best = o;
                    if (exact) break;
                }
                if (best != null) {
                    String epId = best.optString("id");
                    long durMs = 0;
                    if ("series".equals(it.kind2)) {
                        JSONObject sd = plutoGet("vod",
                            "/v4/vod/series/" + enc(epId) + "/seasons");
                        epId = "";
                        JSONArray seasons = sd.optJSONArray("seasons");
                        if (seasons != null) for (int i = 0; i < seasons.length(); i++) {
                            JSONObject sn = seasons.optJSONObject(i);
                            if (sn == null || sn.optInt("number") != season) continue;
                            JSONArray eps = sn.optJSONArray("episodes");
                            if (eps == null) continue;
                            for (int j = 0; j < eps.length(); j++) {
                                JSONObject ep = eps.optJSONObject(j);
                                if (ep != null && ep.optInt("number") == episode) {
                                    epId = ep.optString("_id");
                                    durMs = ep.optLong("originalContentDuration",
                                        ep.optLong("duration"));
                                }
                            }
                        }
                    }
                    if (!epId.isEmpty()) {
                        JamSource src = jamExtraSource("Pluto TV",
                            it.title + " · dublado PT-BR · com anúncios",
                            "Pluto TV Brasil · áudio PT · HLS AAC · anúncios do serviço",
                            plutoStitchEpisode(epId));
                        src.dubbed = true; src.dubbedOnly = true;
                        src.codec = "AAC"; src.compatible = true;
                        src.durMs = durMs;
                        all.add(src); added++;
                    }
                }
            } catch (Exception e) {
                android.util.Log.i("JammifyTV", "pluto fonte falhou " + e.getMessage());
            }
            android.util.Log.i("JammifyTV", "pluto fonte fontes=" + added);
            if (added > 0 && jamFastFinish != null)
                ui.post(jamFastFinish);
            ui.post(done);
        }});
    }
    // Tocar titulo do proprio catalogo Pluto (filme ou episodio).
    void plutoPlay(final Item it, final int season, final int episode,
                   final long resumeMs) {
        jamItem = it; jamSeason = season; jamEpisode = episode;
        jamPendingSeek = resumeMs; jamTries = 0;
        jamLegendado = false;
        showLoading();
        net.execute(new Runnable() { public void run() {
            try {
                String epId = it.id;
                long durMs = 0;
                if ("pluto-series".equals(it.kind2)) {
                    if (plutoEpIds.isEmpty()) plutoLoadSeasons(it.id);
                    epId = plutoEpIds.get(season + ":" + episode);
                    if (epId == null || epId.isEmpty())
                        throw new Exception("episodio nao encontrado");
                }
                final JamSource src = jamExtraSource("Pluto TV",
                    it.title + " · dublado PT-BR · com anúncios",
                    "Pluto TV Brasil · áudio PT · HLS AAC · anúncios do serviço",
                    plutoStitchEpisode(epId));
                src.dubbed = true; src.dubbedOnly = true;
                src.codec = "AAC"; src.compatible = true; src.durMs = durMs;
                ui.post(new Runnable() { public void run() {
                    jamSources = new ArrayList<>(); jamSources.add(src);
                    jamCands = jamSources; jamTotalFound = 1;
                    jamStartSource(0);
                }});
            } catch (Exception e) {
                android.util.Log.i("JammifyTV", "pluto play falhou " + e.getMessage());
                ui.post(new Runnable() { public void run() {
                    hideLoading();
                    toast("Pluto TV não respondeu agora. Tente de novo.");
                }});
            }
        }});
    }
    JSONArray plutoLoadSeasons(String seriesId) throws Exception {
        JSONObject d = plutoGet("vod",
            "/v4/vod/series/" + enc(seriesId) + "/seasons");
        JSONArray seasons = d.optJSONArray("seasons");
        plutoEpIds = new HashMap<>();
        plutoEpOrder = new ArrayList<>();
        if (seasons != null) for (int i = 0; i < seasons.length(); i++) {
            JSONObject sn = seasons.optJSONObject(i);
            if (sn == null) continue;
            int snum = sn.optInt("number", i + 1);
            JSONArray eps = sn.optJSONArray("episodes");
            if (eps == null) continue;
            for (int j = 0; j < eps.length(); j++) {
                JSONObject ep = eps.optJSONObject(j);
                if (ep == null) continue;
                int enum_ = ep.optInt("number", j + 1);
                plutoEpIds.put(snum + ":" + enum_, ep.optString("_id"));
                plutoEpOrder.add(new int[]{snum, enum_});
            }
        }
        return seasons == null ? new JSONArray() : seasons;
    }
    void showPlutoDetail(final Item it) {
        final FrameLayout fr = new FrameLayout(this);
        fr.setBackground(grad(0xFF161616, BG, 0));
        LinearLayout modal = col();
        ImageView bg = new ImageView(this);
        bg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        bg.setAlpha(0.85f);
        modal.addView(bg, lp(-1, s(360)));
        loadImg(bg, nz(it.backdrop).isEmpty() ? it.image : it.backdrop, s(768));
        LinearLayout t = col();
        if (PHONE) pad(t, 36, 28, 36, 64); else pad(t, 64, 28, 64, 48);
        t.addView(tv("LIL CINE · PLUTO TV", 18, RED, true));
        TextView big = tv(nz(it.title), PHONE ? 34 : 42, TXT, true);
        big.setMaxLines(2);
        t.addView(big, lpM(-2, -2, 0, 8, 0, 8));
        t.addView(tv(nz(it.sub) + (nz(it.extra).isEmpty() ? "" : "  ·  " + it.extra),
            16, 0xFF46D369, true));
        final TextView syn = tv(nz(it.extra2).isEmpty()
            ? "Grátis no Pluto TV, dublado em português, com anúncios do serviço."
            : it.extra2, 16, 0xFFDDDDDD, false);
        syn.setMaxLines(4); syn.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.addView(syn, lpM(-1, -2, 0, 14, 0, 20));
        final boolean isSeries = "pluto-series".equals(it.kind2);
        final int sHint = Math.max(1, it.seasonHint);
        final int eHint = Math.max(1, it.episodeHint);
        final long saved = jamSavedPos(it, it.seasonHint, it.episodeHint);
        LinearLayout actions = row();
        TextView play = tv(saved > 60000
            ? "▶  Continuar dublado PT de " + fmtTime(saved)
            : isSeries ? "▶  Assistir dublado PT T" + sHint + ":E" + eHint
            : "▶  Assistir dublado PT", 18, Color.BLACK, true);
        pad(play, 38, 14, 38, 14);
        focusable(play, TXT, 8);
        play.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { plutoPlay(it, sHint, eHint, saved); }
        });
        actions.addView(play);
        TextView listBtn = tv(jamInMyList(it) ? "✓  Na minha lista" : "+  Minha lista",
            16, TXT, true);
        pad(listBtn, 28, 14, 28, 14);
        focusable(listBtn, CARD2, 8);
        listBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                boolean added = jamToggleMyList(it);
                listBtn.setText(added ? "✓  Na minha lista" : "+  Minha lista");
                toast(added ? "Adicionado à sua lista" : "Removido da sua lista");
            }
        });
        actions.addView(listBtn, lpM(-2, -2, 14, 0, 0, 0));
        TextView close = tv("✕ Fechar", 16, TXT, true);
        pad(close, 28, 14, 28, 14);
        focusable(close, CARD2, 8);
        close.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { closeOverlay(); }
        });
        actions.addView(close, lpM(-2, -2, 14, 0, 0, 0));
        t.addView(PHONE ? hRow(actions) : actions,
            PHONE ? lpM(-1, -2, 0, 0, 0, 0) : lpM(-2, -2, 0, 0, 0, 0));
        final LinearLayout extra = col();
        t.addView(extra);
        modal.addView(t);
        ScrollView msv = new ScrollView(this);
        msv.setClipChildren(true); msv.setClipToPadding(true);
        msv.setVerticalScrollBarEnabled(false);
        msv.addView(modal, new ViewGroup.LayoutParams(-1, -2));
        fr.addView(msv, new FrameLayout.LayoutParams(-1, -1));
        overlayKind = "jamDetail";
        showOverlay(fr);
        play.requestFocus();
        if (isSeries) {
            extra.addView(loadingRow("Carregando episódios…"),
                lpM(-2, -2, 0, 24, 0, 0));
            net.execute(new Runnable() { public void run() {
                try {
                    final JSONArray seasons = plutoLoadSeasons(it.id);
                    ui.post(new Runnable() { public void run() {
                        extra.removeAllViews();
                        if (seasons.length() == 0) {
                            extra.addView(tv("Episódios indisponíveis no Pluto TV.",
                                15, MUT, false), lpM(-2, -2, 0, 24, 0, 0));
                            return;
                        }
                        final LinearLayout epBox = col();
                        LinearLayout chips = row();
                        chips.setLayoutParams(lpM(-2, -2, 0, 26, 0, 6));
                        final java.util.Map<Integer, TextView> chipViews =
                            new java.util.HashMap<>();
                        for (int i = 0; i < seasons.length(); i++) {
                            JSONObject sn = seasons.optJSONObject(i);
                            if (sn == null) continue;
                            final int snum = sn.optInt("number", i + 1);
                            final TextView chip = tv((snum == sHint ? "● " : "")
                                + "Temporada " + snum, 15,
                                snum == sHint ? GREEN : TXT, true);
                            pad(chip, 24, 11, 24, 11);
                            focusable(chip, CARD2, 24);
                            chipViews.put(snum, chip);
                            chip.setOnClickListener(new View.OnClickListener() {
                                public void onClick(View v) {
                                    for (java.util.Map.Entry<Integer, TextView> en
                                            : chipViews.entrySet()) {
                                        boolean sel = en.getKey() == snum;
                                        en.getValue().setText((sel ? "● " : "")
                                            + "Temporada " + en.getKey());
                                        en.getValue().setTextColor(sel ? GREEN : TXT);
                                    }
                                    plutoEpisodeList(it, epBox, seasons, snum);
                                }
                            });
                            chips.addView(chip, lpM(-2, -2, 0, 0, 12, 0));
                        }
                        HorizontalScrollView hs =
                            new HorizontalScrollView(MainActivity.this);
                        hs.setClipChildren(false); hs.setClipToPadding(false);
                        hs.setHorizontalScrollBarEnabled(false);
                        hs.addView(chips, new ViewGroup.LayoutParams(-2, -2));
                        extra.addView(hs);
                        extra.addView(epBox);
                        plutoEpisodeList(it, epBox, seasons, sHint);
                    }});
                } catch (Exception e) {
                    ui.post(new Runnable() { public void run() {
                        extra.removeAllViews();
                        extra.addView(tv("Não consegui carregar os episódios do Pluto TV.",
                            15, MUT, false), lpM(-2, -2, 0, 24, 0, 0));
                    }});
                }
            }});
        } else if (nz(it.extra2).isEmpty()) {
            net.execute(new Runnable() { public void run() {
                try {
                    JSONObject d = plutoGet("vod",
                        "/v4/vod/episodes/" + enc(it.id));
                    final String desc = d.optString("description");
                    if (!desc.isEmpty()) ui.post(new Runnable() {
                        public void run() { syn.setText(desc); }});
                } catch (Exception ignored) {}
            }});
        }
    }
    void plutoEpisodeList(final Item it, LinearLayout epBox,
                          JSONArray seasons, int season) {
        epBox.removeAllViews();
        for (int i = 0; i < seasons.length(); i++) {
            JSONObject sn = seasons.optJSONObject(i);
            if (sn == null || sn.optInt("number", i + 1) != season) continue;
            JSONArray eps = sn.optJSONArray("episodes");
            if (eps == null) continue;
            for (int j = 0; j < eps.length(); j++) {
                JSONObject ep = eps.optJSONObject(j);
                if (ep == null) continue;
                final int enum_ = ep.optInt("number", j + 1);
                LinearLayout r = row();
                r.setGravity(Gravity.CENTER_VERTICAL);
                pad(r, 14, 10, 14, 10);
                focusable(r, 0xFF1F1F1F, 12);
                ImageView iv = new ImageView(this);
                iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
                iv.setBackground(round(CARD2, 8));
                r.addView(iv, lp(PHONE ? s(200) : s(220), PHONE ? s(112) : s(124)));
                String thumb = "https://images.pluto.tv/episodes/"
                    + ep.optString("_id") + "/screenshot16_9.jpg";
                loadImg(iv, thumb, PHONE ? s(200) : s(220));
                r.addView(tv(String.valueOf(enum_), 22, GREEN, true),
                    lpM(s(56), -2, 8, 0, 0, 0));
                LinearLayout tx = col();
                long savedEp = jamSavedPos(it, season, enum_);
                tx.addView(tv(ep.optString("name", "Episódio " + enum_)
                    + (savedEp > 60000
                        ? "   ·   continuar de " + fmtTime(savedEp) : ""),
                    17, TXT, true));
                TextView ov = tv(ep.optString("description"), 14, MUT, false);
                ov.setMaxLines(2);
                ov.setEllipsize(android.text.TextUtils.TruncateAt.END);
                if (!PHONE) tx.addView(ov, lpM(-1, -2, 0, 6, 0, 0));
                r.addView(tx, lpM(0, -2, 20, 0, 0, 0));
                ((LinearLayout.LayoutParams) tx.getLayoutParams()).weight = 1;
                r.setLayoutParams(lpM(-1, -2, 0, 6, 0, 6));
                r.setOnClickListener(new View.OnClickListener() {
                    public void onClick(View v) {
                        plutoPlay(it, season, enum_,
                            jamSavedPos(it, season, enum_));
                    }
                });
                epBox.addView(r);
            }
        }
        if (epBox.getChildCount() == 0)
            epBox.addView(tv("Sem episódios nesta temporada.", 15, MUT, false),
                lpM(-2, -2, 0, 16, 0, 0));
    }

    // ---------- Jamflix (Cinemeta + Torrentio/Real-Debrid + Jellyfin + Archive.org) ----------
    // Catalogo publico sem chave: Cinemeta (Stremio). Reproducao:
    //  - Real-Debrid com token DO USUARIO (Ajustes): Torrentio devolve
    //    links diretos ja resolvidos no RD; nada de token embutido.
    //  - Jellyfin do usuario (URL + chave nos Ajustes), biblioteca propria.
    //  - Classicos do Archive.org: tocam direto, sem conta nenhuma.
    // Legendas: addon publico OpenSubtitles do Stremio (PT-BR > PT > EN).
    static class JamSource {
        String name = "", title = "", url = "", codec = "", vcodec = "", origin = "", langs = "";
        int score, audioStream = -1, origAudioStream = -1;
        // dubbed = rotulo da fonte (NAO e prova: "dual" latino vinha
        // rotulado dublado PT e tocava espanhol). verified = faixa de
        // audio portugues brasileiro confirmada por ffprobe.
        boolean dubbed, compatible, incompatible, probed;
        boolean verified, rejected, probeFailed;
        boolean dubbedOnly; // addon so de dublados: entra/toca sem probe
        boolean triedTranscode;
        java.util.Map<String,String> headers;
        long durMs;
        // [index, lang, title, codec] de TODAS as faixas de audio (probe)
        java.util.List<String[]> audioTracks = new ArrayList<>();
    }
    // Cache de verificacao de idioma por URL da fonte (sessao).
    static final java.util.Map<String, JamSource> jamProbeCache =
        Collections.synchronizedMap(new java.util.HashMap<String, JamSource>());
    static class JamEp { int season, episode; String name, thumb, overview; }
    Item jamItem; int jamSeason = 0, jamEpisode = 0;
    List<JamSource> jamSources = new ArrayList<>();
    List<JamSource> jamCands = new ArrayList<>();
    int jamTotalFound = 0;
    List<JamEp> jamEpisodes = new ArrayList<>();
    int jamSourceIdx = -1, jamTries = 0;
    long jamPendingSeek = 0;
    boolean jamPlayerOpen = false;
    boolean jamLegendado = false; // false=dublado PT-BR (padrao), true=audio original + legenda PT
    // Transcode pelo resolvedor: posicao real = offset + posicao do
    // player; duracao vem do ffprobe (stream fragmentado nao tem).
    boolean jamTranscoded = false, jamAudioChecked = false;
    long jamPosOffset = 0, jamDurOverride = 0;
    View jamLastCtrlFocus;
    TextView jamSubView, jamCtrlTitle, jamCtrlTime, jamPlayBtn, jamSubBtn, jamSourceView;
    LinearLayout jamControls;
    SeekBar jamSeek;
    List<long[]> subTimes = new ArrayList<>();
    List<String> subTexts = new ArrayList<>();
    int subMode = 0; // 0=PT 1=EN 2=off
    long subOffset = 0;
    final List<String[]> subUrls = new ArrayList<>(); // [lang, url, encoding]
    int jamSaveCounter = 0;
    FrameLayout jamPlayerRoot;
    LinearLayout jamSettingsPanel;
    boolean jamSettingsOpen = false;
    int jamAudioOverride = -1; // faixa escolhida no player (transcode)
    float jamSpeed = 1f;
    TextView jamSpeedBtn;
    // Player externo (VLC/MX/Just/mpv): retorno de posicao.
    long jamExternalPosOverride = -1, extStartedAt = 0, extStartPos = 0, extDurMs = 0;
    String extKind = "";

    Item parseMeta(JSONObject o, String type) {
        Item it = new Item();
        if (o == null) return it;
        it.id = o.optString("imdb_id", o.optString("id"));
        it.kind2 = type;
        it.title = o.optString("name");
        it.image = o.optString("poster");
        it.backdrop = o.optString("background");
        String rating = o.optString("imdbRating");
        try { it.rating = Double.parseDouble(rating); } catch (Exception ignored) {}
        String year = o.optString("year", o.optString("releaseInfo"));
        it.sub = year + (it.rating > 0 ? "  ·  ★ " + rating : "") +
            (o.optString("runtime").isEmpty() ? "" : "  ·  " + o.optString("runtime"));
        JSONArray genres = o.optJSONArray("genre");
        if (genres == null) genres = o.optJSONArray("genres");
        StringBuilder g = new StringBuilder();
        if (genres != null) for (int i = 0; i < genres.length(); i++) {
            if (g.length() > 0) g.append(", ");
            g.append(genres.optString(i));
        }
        it.extra = g.toString();
        it.extra2 = o.optString("description");
        return it;
    }
    // Destaque rotativo do Lil Cine (previa aprovada, aproveitando
    // a tela de forma premium): mistura gosto da pessoa + novidades.
    List<Item> jamHeroItems = new ArrayList<>();
    List<Boolean> jamHeroTaste = new ArrayList<>();
    int jamHeroIdx = 0;
    ImageView jamHeroBg;
    TextView jamHeroBadge, jamHeroTitle, jamHeroMeta, jamHeroReason,
        jamHeroSyn, jamHeroDots, jamHeroPlay, jamHeroList;
    LinearLayout jamHeroThumbs;
    List<View> jamHeroThumbBorders = new ArrayList<>();
    final Runnable jamHeroRotate = new Runnable() { public void run() {
        if (!screen.equals("jamflix") || jamHeroItems.size() < 2) return;
        boolean busy = overlayHost.getVisibility() == View.VISIBLE
            || (jamHeroThumbs != null && getCurrentFocus() != null
                && isDescendant(getCurrentFocus(), jamHeroThumbs));
        if (!busy) jamHeroRender((jamHeroIdx + 1) % jamHeroItems.size());
        ui.postDelayed(this, 9000);
    }};
    Item jamHeroCurrent() {
        return jamHeroItems.isEmpty() ? null
            : jamHeroItems.get(Math.min(jamHeroIdx, jamHeroItems.size() - 1));
    }
    List<Item> jamMyList() {
        List<Item> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(prefs.getString("jam_mylist", "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.optJSONObject(i);
                if (o == null) continue;
                Item it = new Item();
                it.id = o.optString("id"); it.title = o.optString("title");
                it.sub = o.optString("sub"); it.image = o.optString("image");
                it.backdrop = o.optString("backdrop"); it.extra = o.optString("extra");
                it.extra2 = o.optString("extra2"); it.kind2 = o.optString("kind2");
                it.rating = o.optDouble("rating");
                if (!it.id.isEmpty()) out.add(it);
            }
        } catch (Exception ignored) {}
        return out;
    }
    boolean jamInMyList(Item it) {
        if (it == null) return false;
        for (Item x : jamMyList()) if (nz(x.id).equals(nz(it.id))) return true;
        return false;
    }
    boolean jamToggleMyList(Item it) {
        List<Item> list = jamMyList();
        boolean removed = false;
        for (int i = list.size() - 1; i >= 0; i--)
            if (list.get(i).id.equals(it.id)) { list.remove(i); removed = true; }
        if (!removed) list.add(0, it);
        try {
            JSONArray a = new JSONArray();
            for (Item x : list) {
                JSONObject o = new JSONObject();
                o.put("id", x.id); o.put("title", x.title); o.put("sub", x.sub);
                o.put("image", x.image); o.put("backdrop", x.backdrop);
                o.put("extra", x.extra); o.put("extra2", x.extra2);
                o.put("kind2", x.kind2); o.put("rating", x.rating);
                a.put(o);
            }
            prefs.edit().putString("jam_mylist", a.toString()).apply();
        } catch (Exception ignored) {}
        return !removed;
    }
    String jamGenresPt(String extra) {
        if (extra == null || extra.isEmpty()) return "";
        StringBuilder b = new StringBuilder();
        for (String g : extra.split(",")) {
            String x = genrePt(g.trim());
            if (x.isEmpty()) continue;
            if (b.length() > 0) b.append(", ");
            b.append(Character.toUpperCase(x.charAt(0))).append(x.substring(1));
        }
        return b.toString();
    }
    void showJamflix() {
        jamFirstPoster = null;
        ui.removeCallbacks(jamHeroRotate);
        jamHeroItems = new ArrayList<>(); jamHeroTaste = new ArrayList<>();
        jamHeroIdx = 0;
        LinearLayout page = col();
        page.setPadding(0, 0, 0, s(60));
        page.addView(buildJamHero());
        final LinearLayout body = col();
        if (PHONE) pad(body, 36, 10, 36, 0); else pad(body, 64, 10, 64, 0);
        page.addView(body);
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(0xFF141414); sv.setFillViewport(true);
        sv.setClipChildren(true); sv.setClipToPadding(true);
        sv.addView(page, new ViewGroup.LayoutParams(-1, -2));
        setContent(sv, "jamflix");
        loadJamHero();
        // Continuar assistindo (local) logo abaixo do destaque
        List<Item> cont = jamContinueItems();
        if (!cont.isEmpty()) addPosterRow(body, "Continuar assistindo", cont);
        List<Item> mine = jamMyList();
        if (!mine.isEmpty()) addPosterRow(body, "Minha lista", mine);
        // Recomendacao pelo gosto (genero mais assistido)
        if (taste != null && taste.enabled() && taste.hasTaste()) {
            String g = taste.seedVideoGenre();
            if (g != null && !g.isEmpty()) {
                final LinearLayout slot = col();
                body.addView(slot);
                String lastV = taste.lastVideoTitle();
                jamRow(slot, null,
                    lastV != null && !lastV.isEmpty()
                        ? "Porque você assistiu " + lastV
                        : "Feito pra você · " + genrePt(g),
                    "series", "top", g, false);
            }
        }
        jamRow(body, null, "Filmes em alta", "movie", "top", null, false);
        jamRow(body, null, "Séries em alta", "series", "top", null, false);
        jamRow(body, null, "Anime", "series", "top", "Animation", false);
        jamRow(body, null, "Ação", "movie", "top", "Action", false);
        jamRow(body, null, "Comédia", "movie", "top", "Comedy", false);
        jamRow(body, null, "Drama", "series", "top", "Drama", false);
        plutoRows(body);
        addonCatalogRows(body);
        // Sem fileira de classicos em ingles: so filme dublado PT.
    }
    View buildJamHero() {
        // Destaque editorial integrado (conceito 1 aprovado 16/12):
        // cartao emoldurado na grade da interface, backdrop fundido
        // no preto/verde com veu forte a esquerda e embaixo, slots
        // de altura FIXA p/ titulo/motivo/sinopse (sinopse grande
        // nao empurra mais os botoes pra fora) e acoes ancoradas
        // no rodape, sempre visiveis.
        FrameLayout fr = new FrameLayout(this);
        jamHeroFrame = fr;
        fr.setBackground(roundStroke(BG, 24, 0xFF2E2E2E, 2));
        fr.setClipChildren(true); fr.setClipToPadding(true);
        fr.setOutlineProvider(new android.view.ViewOutlineProvider() {
            public void getOutline(View v, android.graphics.Outline o) {
                o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), s(24));
            }});
        fr.setClipToOutline(true);
        jamHeroBg = new ImageView(this);
        jamHeroBg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        jamHeroBg.setAlpha(0.72f);
        fr.addView(jamHeroBg, new FrameLayout.LayoutParams(-1, -1));
        // Veu geral: backdrop claro nao destoa mais da interface
        View veilAll = new View(this);
        veilAll.setBackgroundColor(0x59050505);
        fr.addView(veilAll, new FrameLayout.LayoutParams(-1, -1));
        // Veu esquerdo forte (leitura do titulo/sinopse)
        View veilL = new View(this);
        veilL.setBackground(new GradientDrawable(
            GradientDrawable.Orientation.LEFT_RIGHT,
            new int[]{0xF7050505, 0xE0050505, 0x73050505, 0x00050505}));
        fr.addView(veilL, new FrameLayout.LayoutParams(-1, -1));
        // Veu inferior fundindo no fundo da tela (sem faixa branca)
        View veilB = new View(this);
        veilB.setBackground(new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{0x00050505, 0x00050505, 0xB3050505, 0xFF050505}));
        fr.addView(veilB, new FrameLayout.LayoutParams(-1, -1));
        // Brilho verde discreto no canto inferior esquerdo
        View glow = new View(this);
        GradientDrawable gd = new GradientDrawable();
        gd.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        gd.setColors(new int[]{0x2E1DB954, 0x001DB954});
        gd.setGradientRadius(s(720));
        gd.setGradientCenter(0.12f, 1f);
        glow.setBackground(gd);
        fr.addView(glow, new FrameLayout.LayoutParams(-1, -1));
        // Conteudo principal ancorado embaixo (foco nasce no Play)
        LinearLayout t = col();
        t.setGravity(Gravity.BOTTOM);
        if (PHONE) pad(t, 40, 40, 40, 40); else pad(t, 56, 40, 56, 44);
        LinearLayout badges = row();
        jamHeroBadge = tv("DESTAQUE", 13, Color.BLACK, true);
        pad(jamHeroBadge, 20, 8, 20, 8);
        jamHeroBadge.setBackground(round(GREEN, 40));
        badges.addView(jamHeroBadge);
        t.addView(badges);
        // Titulo em slot fixo de 2 linhas, ancorado embaixo: titulo
        // de 1 ou 2 linhas nao move o resto.
        jamHeroTitle = tv("Carregando destaques…", PHONE ? 36 : 44, TXT, true);
        jamHeroTitle.setMaxLines(2);
        jamHeroTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        jamHeroTitle.setGravity(Gravity.BOTTOM);
        jamHeroTitle.setLineSpacing(0, 0.98f);
        t.addView(jamHeroTitle, lpM(PHONE ? -1 : s(1050),
            PHONE ? s(176) : s(196), 0, 16, 0, 10));
        jamHeroMeta = tv("", 15, 0xFFE8E8E8, false);
        jamHeroMeta.setMaxLines(1);
        jamHeroMeta.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.addView(jamHeroMeta, lpM(PHONE ? -1 : s(920), s(38), 0, 0, 0, 2));
        // Motivo em verde, 1 linha em slot fixo
        jamHeroReason = tv("Destaques do seu gosto misturados com novidades.",
            15, 0xFF7BE495, false);
        jamHeroReason.setMaxLines(1);
        jamHeroReason.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.addView(jamHeroReason, lpM(PHONE ? -1 : s(920), s(38), 0, 2, 0, 4));
        // Sinopse: 2 linhas com reticencias em slot fixo
        jamHeroSyn = tv("", 14, 0xFFD6D6D6, false);
        jamHeroSyn.setMaxLines(2);
        jamHeroSyn.setEllipsize(android.text.TextUtils.TruncateAt.END);
        jamHeroSyn.setLineSpacing(0, 1.05f);
        t.addView(jamHeroSyn, lpM(PHONE ? -1 : s(920),
            PHONE ? s(72) : s(66), 0, 2, 0, 0));
        LinearLayout actions = row();
        actions.setLayoutParams(lpM(-2, -2, 0, 24, 0, 0));
        jamHeroPlay = tv("▶  Assistir dublado", 17, Color.BLACK, true);
        pad(jamHeroPlay, 42, 15, 42, 15);
        jamHeroPlay.setBackground(round(GREEN, 40));
        focusable(jamHeroPlay, GREEN, 40);
        jamHeroPlay.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                Item it = jamHeroCurrent(); if (it == null) return;
                jamLegendado = prefs.getInt("set_default_mode", 0) == 1;
                jamPlay(it, Math.max(1, it.seasonHint), Math.max(1, it.episodeHint),
                    jamSavedPos(it, it.seasonHint, it.episodeHint), false);
            }});
        actions.addView(jamHeroPlay);
        TextView details = tv("Detalhes", 16, TXT, true);
        pad(details, 36, 15, 36, 15);
        details.setBackground(roundStroke(0xE61C1C1C, 40, 0xFF3A3A3A, 2));
        focusable(details, 0xFF2A2A2A, 40);
        details.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                Item it = jamHeroCurrent(); if (it != null) showJamDetail(it);
            }});
        actions.addView(details, lpM(-2, -2, 16, 0, 0, 0));
        TextView sources = tv("Fontes", 16, TXT, true);
        pad(sources, 36, 15, 36, 15);
        sources.setBackground(roundStroke(0xE61C1C1C, 40, 0xFF3A3A3A, 2));
        focusable(sources, 0xFF2A2A2A, 40);
        sources.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                Item it = jamHeroCurrent(); if (it == null) return;
                jamLegendado = false;
                jamPlay(it, Math.max(1, it.seasonHint), Math.max(1, it.episodeHint),
                    jamSavedPos(it, it.seasonHint, it.episodeHint), true);
            }});
        actions.addView(sources, lpM(-2, -2, 16, 0, 0, 0));
        jamHeroList = tv("+  Minha lista", 16, TXT, true);
        pad(jamHeroList, 36, 15, 36, 15);
        jamHeroList.setBackground(roundStroke(0xE61C1C1C, 40, 0xFF3A3A3A, 2));
        focusable(jamHeroList, 0xFF2A2A2A, 40);
        jamHeroList.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                Item it = jamHeroCurrent(); if (it == null) return;
                boolean added = jamToggleMyList(it);
                jamHeroList.setText(added ? "✓  Na minha lista" : "+  Minha lista");
                toast(added ? "Adicionado à sua lista" : "Removido da sua lista");
            }});
        actions.addView(jamHeroList, lpM(-2, -2, 16, 0, 0, 0));
        if (PHONE) t.addView(hRow(actions), lpM(-1, -2, 0, 0, 0, 0));
        else t.addView(actions);
        fr.addView(t, new FrameLayout.LayoutParams(-1, -1));
        // Canto inferior direito: bolinhas + miniaturas da rotacao
        LinearLayout rot = col();
        rot.setGravity(Gravity.RIGHT);
        if (PHONE) pad(rot, 0, 0, 40, 150); else pad(rot, 0, 0, 56, 44);
        jamHeroDots = tv("", 13, GREEN, true);
        jamHeroDots.setGravity(Gravity.RIGHT);
        rot.addView(jamHeroDots, lpM(-2, -2, 0, 0, 0, 12));
        jamHeroThumbs = row();
        jamHeroThumbs.setGravity(Gravity.RIGHT);
        if (PHONE) jamHeroThumbs.setVisibility(View.GONE);
        rot.addView(jamHeroThumbs);
        FrameLayout.LayoutParams rp = new FrameLayout.LayoutParams(-2, -2);
        rp.gravity = Gravity.BOTTOM | Gravity.RIGHT;
        fr.addView(rot, rp);
        // Cartao emoldurado na grade (margens iguais as das fileiras)
        fr.setLayoutParams(PHONE ? lpM(-1, s(700), 36, 16, 36, 14)
                                 : lpM(-1, s(600), 64, 18, 64, 12));
        return fr;
    }
    void jamHeroRender(int idx) {
        if (jamHeroItems.isEmpty() || jamHeroTitle == null) return;
        jamHeroIdx = idx;
        Item it = jamHeroCurrent();
        boolean fromTaste = idx < jamHeroTaste.size() && jamHeroTaste.get(idx);
        loadImg(jamHeroBg, it.backdrop == null || it.backdrop.isEmpty()
            ? it.image : it.backdrop, s(1400));
        jamHeroBadge.setText("DESTAQUE");
        jamHeroBadge.setBackground(round(GREEN, 40));
        jamHeroBadge.setTextColor(Color.BLACK);
        jamHeroTitle.setText(it.title);
        String genres = jamGenresPt(it.extra);
        jamHeroMeta.setText(it.sub + (genres.isEmpty() ? "" : "  ·  " + genres)
            + ("series".equals(it.kind2) ? "  ·  série" : ""));
        String lastV = taste == null ? null : taste.lastVideoTitle();
        jamHeroReason.setText(fromTaste
            ? (lastV != null && !lastV.isEmpty()
                ? "Porque você assistiu " + lastV
                : "Do seu gosto, misturado com os lançamentos novos.")
            : "Novidade em alta agora");
        jamHeroSyn.setText(it.extra2 == null ? "" : it.extra2);
        long saved = jamSavedPos(it, it.seasonHint, it.episodeHint);
        boolean legMode = prefs.getInt("set_default_mode", 0) == 1;
        jamHeroPlay.setText(saved > 60000
            ? (legMode ? "▶  Continuar legendado" : "▶  Continuar dublado")
            : (legMode ? "▶  Assistir legendado" : "▶  Assistir dublado"));
        jamHeroList.setText(jamInMyList(it) ? "✓  Na minha lista" : "+  Minha lista");
        android.text.SpannableStringBuilder dots =
            new android.text.SpannableStringBuilder();
        for (int i = 0; i < jamHeroItems.size(); i++) {
            if (i > 0) dots.append("  ");
            int st = dots.length();
            dots.append("●");
            dots.setSpan(new android.text.style.ForegroundColorSpan(
                i == idx ? GREEN : 0xFF6B6B6B), st, dots.length(), 0);
        }
        jamHeroDots.setText(dots);
        for (int i = 0; i < jamHeroThumbBorders.size(); i++)
            jamHeroThumbBorders.get(i).setVisibility(
                i == idx ? View.VISIBLE : View.INVISIBLE);
    }
    void jamHeroBuildThumbs() {
        if (jamHeroThumbs == null) return;
        jamHeroThumbs.removeAllViews();
        jamHeroThumbBorders = new ArrayList<>();
        for (int i = 0; i < jamHeroItems.size(); i++) {
            final int idx = i;
            FrameLayout th = new FrameLayout(this);
            ImageView iv = new ImageView(this);
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            iv.setBackground(round(CARD2, 10));
            th.addView(iv, new FrameLayout.LayoutParams(-1, -1));
            loadImg(iv, jamHeroItems.get(i).image, s(90));
            TextView thTitle = tv(jamHeroItems.get(i).title, 8, TXT, true);
            thTitle.setMaxLines(1);
            thTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
            thTitle.setBackgroundColor(0xB3000000);
            pad(thTitle, 8, 4, 8, 5);
            FrameLayout.LayoutParams tp = new FrameLayout.LayoutParams(-1, -2);
            tp.gravity = Gravity.BOTTOM;
            th.addView(thTitle, tp);
            View border = new View(this);
            border.setBackground(roundStroke(0x00000000, 10, GREEN, 4));
            border.setVisibility(View.INVISIBLE);
            th.addView(border, new FrameLayout.LayoutParams(-1, -1));
            jamHeroThumbBorders.add(border);
            focusable(th, CARD2, 10);
            th.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    jamHeroRender(idx);
                    ui.removeCallbacks(jamHeroRotate);
                    ui.postDelayed(jamHeroRotate, 9000);
                }});
            jamHeroThumbs.addView(th, lpM(s(88), s(126), i == 0 ? 0 : 12, 0, 0, 0));
        }
    }
    int jamYearOf(Item it) {
        try { return Integer.parseInt(it.sub.trim().substring(0, 4)); }
        catch (Exception e) { return 0; }
    }
    void loadJamHero() {
        final List<Item> all = new ArrayList<>();
        final int[] pending = {0};
        final Runnable done = new Runnable() { public void run() {
            if (!screen.equals("jamflix") || all.isEmpty()) return;
            // Gosto: melhor pontuacao do algoritmo. Novidade: ano/nota.
            List<Item> byTaste = new ArrayList<>(all);
            Collections.sort(byTaste, new Comparator<Item>() {
                public int compare(Item a, Item b) {
                    double d = (taste == null ? 0 : taste.scoreVideo(b.title, b.extra))
                        - (taste == null ? 0 : taste.scoreVideo(a.title, a.extra));
                    return d > 0 ? 1 : d < 0 ? -1 : 0;
                }});
            List<Item> byNew = new ArrayList<>(all);
            Collections.sort(byNew, new Comparator<Item>() {
                public int compare(Item a, Item b) {
                    int d = jamYearOf(b) - jamYearOf(a);
                    if (d != 0) return d;
                    double r = b.rating - a.rating;
                    return r > 0 ? 1 : r < 0 ? -1 : 0;
                }});
            jamHeroItems = new ArrayList<>(); jamHeroTaste = new ArrayList<>();
            java.util.Set<String> seen = new java.util.HashSet<>();
            int ti = 0, ni = 0;
            boolean hasTaste = taste != null && taste.enabled() && taste.hasTaste();
            while (jamHeroItems.size() < 6 && (ti < byTaste.size() || ni < byNew.size())) {
                // Alterna gosto/novidade pra rotacao ficar variada
                if (hasTaste && jamHeroItems.size() % 2 == 0) {
                    while (ti < byTaste.size()
                            && (seen.contains(byTaste.get(ti).id)
                                || taste.scoreVideo(byTaste.get(ti).title,
                                    byTaste.get(ti).extra) <= 0.05)) ti++;
                    if (ti < byTaste.size()) {
                        Item it = byTaste.get(ti++);
                        seen.add(it.id); jamHeroItems.add(it); jamHeroTaste.add(true);
                        continue;
                    }
                }
                while (ni < byNew.size() && seen.contains(byNew.get(ni).id)) ni++;
                if (ni < byNew.size()) {
                    Item it = byNew.get(ni++);
                    seen.add(it.id); jamHeroItems.add(it); jamHeroTaste.add(false);
                } else if (!hasTaste) break;
                else {
                    // Sem novidade nova: completa com o gosto
                    while (ti < byTaste.size() && seen.contains(byTaste.get(ti).id)) ti++;
                    if (ti >= byTaste.size()) break;
                    Item it = byTaste.get(ti++);
                    seen.add(it.id); jamHeroItems.add(it); jamHeroTaste.add(true);
                }
            }
            if (jamHeroItems.isEmpty()) return;
            jamHeroBuildThumbs();
            jamHeroRender(0);
            ui.removeCallbacks(jamHeroRotate);
            ui.postDelayed(jamHeroRotate, 9000);
        }};
        String genre = taste == null ? null : taste.seedVideoGenre();
        String[] urls = {
            "https://v3-cinemeta.strem.io/catalog/movie/top.json",
            "https://v3-cinemeta.strem.io/catalog/series/top.json",
            genre == null || genre.isEmpty() ? null
                : "https://v3-cinemeta.strem.io/catalog/movie/top/genre="
                    + enc(genre) + ".json"};
        String[] types = {"movie", "series", "movie"};
        for (int i = 0; i < urls.length; i++) {
            if (urls[i] == null) continue;
            final String type = types[i];
            pending[0]++;
            getJson(urls[i], new Cb<JSONObject>() { public void ok(JSONObject o) {
                JSONArray metas = o == null ? null : o.optJSONArray("metas");
                if (metas != null) {
                    java.util.Set<String> have = new java.util.HashSet<>();
                    for (Item x : all) have.add(x.id);
                    for (int j = 0; j < metas.length() && j < 25; j++) {
                        Item it = parseMeta(metas.optJSONObject(j), type);
                        if (!it.id.isEmpty() && !it.image.isEmpty()
                                && !have.contains(it.id)) all.add(it);
                    }
                }
                if (--pending[0] <= 0) done.run();
            }});
        }
        if (pending[0] == 0) done.run();
    }
    void jamRow(final LinearLayout body, final LinearLayout heroSlot, final String title,
                final String type, String catalog, String genre, final boolean hero) {
        String url = "https://v3-cinemeta.strem.io/catalog/" + type + "/" + catalog +
            (genre == null ? "" : "/genre=" + enc(genre)) + ".json";
        getJson(url, new Cb<JSONObject>() { public void ok(JSONObject o) {
            JSONArray metas = o == null ? null : o.optJSONArray("metas");
            if (metas == null || metas.length() == 0) return;
            List<Item> items = new ArrayList<>();
            for (int i = 0; i < metas.length() && items.size() < 20; i++) {
                Item it = parseMeta(metas.optJSONObject(i), type);
                if (!it.id.isEmpty() && !it.image.isEmpty()) items.add(it);
            }
            if (items.isEmpty()) return;
            addPosterRow(body, title, items);
        }});
    }

    // Catalogos dos addons do usuario (movie/series) viram fileiras
    // no Lil Cine; catalogo com extra de busca entra na busca.
    void addonCatalogRows(final LinearLayout body) {
        JSONArray stored = addonsStored();
        final int[] budget = {6};
        for (int i = 0; i < stored.length(); i++) {
            JSONObject o = stored.optJSONObject(i);
            if (o == null || !o.optBoolean("enabled", true)) continue;
            final String name = o.optString("name", "Addon");
            final String base = jamManifestBase(o.optString("base"));
            if (base.isEmpty()) continue;
            getJson(base + "/manifest.json", new Cb<JSONObject>() {
                public void ok(JSONObject m) {
                    if (m == null || !screen.equals("jamflix")) return;
                    JSONArray cats = m.optJSONArray("catalogs");
                    if (cats == null) return;
                    int added = 0;
                    for (int j = 0; j < cats.length() && added < 2 && budget[0] > 0; j++) {
                        JSONObject c = cats.optJSONObject(j);
                        if (c == null) continue;
                        final String type = c.optString("type");
                        if (!type.equals("movie") && !type.equals("series")) continue;
                        final String cid = c.optString("id");
                        if (cid.isEmpty()) continue;
                        JSONArray extra = c.optJSONArray("extra");
                        boolean searchOnly = false;
                        if (extra != null) for (int k = 0; k < extra.length(); k++) {
                            JSONObject e = extra.optJSONObject(k);
                            if (e != null && "search".equals(e.optString("name"))
                                    && e.optBoolean("isRequired", false)) searchOnly = true;
                        }
                        if (searchOnly) continue;
                        added++; budget[0]--;
                        final String rowTitle = name + " · "
                            + c.optString("name", cid);
                        final LinearLayout slot = col();
                        body.addView(slot);
                        getJson(base + "/catalog/" + type + "/" + enc(cid) + ".json",
                            new Cb<JSONObject>() { public void ok(JSONObject r) {
                                if (r == null || !screen.equals("jamflix")) return;
                                JSONArray metas = r.optJSONArray("metas");
                                if (metas == null) return;
                                List<Item> items = new ArrayList<>();
                                for (int k = 0; k < metas.length() && items.size() < 20; k++) {
                                    Item it = parseMeta(metas.optJSONObject(k), type);
                                    if (!it.id.isEmpty() && !it.image.isEmpty()) items.add(it);
                                }
                                if (!items.isEmpty()) addPosterRow(slot, rowTitle, items);
                            }});
                    }
                }});
        }
    }
    // Busca nos catalogos dos addons que declaram extra "search".
    void addonCatalogSearch(final LinearLayout slot, final String q, final int filter) {
        JSONArray stored = addonsStored();
        for (int i = 0; i < stored.length(); i++) {
            JSONObject o = stored.optJSONObject(i);
            if (o == null || !o.optBoolean("enabled", true)) continue;
            final String name = o.optString("name", "Addon");
            final String base = jamManifestBase(o.optString("base"));
            if (base.isEmpty()) continue;
            getJson(base + "/manifest.json", new Cb<JSONObject>() {
                public void ok(JSONObject m) {
                    if (m == null || !q.equals(searchQuery.trim())
                            || !searchMode.equals("cine")) return;
                    JSONArray cats = m.optJSONArray("catalogs");
                    if (cats == null) return;
                    for (int j = 0; j < cats.length(); j++) {
                        JSONObject c = cats.optJSONObject(j);
                        if (c == null) continue;
                        final String type = c.optString("type");
                        if (!type.equals("movie") && !type.equals("series")) continue;
                        if (filter == 1 && !type.equals("movie")) continue;
                        if (filter == 2 && !type.equals("series")) continue;
                        JSONArray extra = c.optJSONArray("extra");
                        boolean hasSearch = false;
                        if (extra != null) for (int k = 0; k < extra.length(); k++) {
                            JSONObject e = extra.optJSONObject(k);
                            if (e != null && "search".equals(e.optString("name")))
                                hasSearch = true;
                        }
                        if (!hasSearch) continue;
                        final String cid = c.optString("id");
                        if (cid.isEmpty()) continue;
                        getJson(base + "/catalog/" + type + "/" + enc(cid)
                                + "/search=" + enc(q) + ".json",
                            new Cb<JSONObject>() { public void ok(JSONObject r) {
                                if (r == null || !q.equals(searchQuery.trim())
                                        || !searchMode.equals("cine")) return;
                                JSONArray metas = r.optJSONArray("metas");
                                if (metas == null || metas.length() == 0) return;
                                List<Item> items = new ArrayList<>();
                                for (int k = 0; k < metas.length() && items.size() < 18; k++) {
                                    Item it = parseMeta(metas.optJSONObject(k), type);
                                    if (!it.id.isEmpty() && !it.image.isEmpty()) items.add(it);
                                }
                                if (items.isEmpty()) return;
                                slot.addView(sectionTitle(name + " · "
                                    + (type.equals("movie") ? "Filmes" : "Séries")));
                                addPosterGrid(slot, items);
                            }});
                        break; // um catalogo de busca por tipo/addon basta
                    }
                }});
        }
    }
    void jamArchiveRow(final LinearLayout body) {
        String url = "https://archive.org/advancedsearch.php?q=" +
            enc("collection:feature_films AND mediatype:movies") +
            "&fl[]=identifier&fl[]=title&fl[]=year&sort[]=downloads+desc&rows=15&page=1&output=json";
        getJson(url, new Cb<JSONObject>() { public void ok(JSONObject o) {
            try {
                JSONArray docs = o.getJSONObject("response").optJSONArray("docs");
                if (docs == null || docs.length() == 0) return;
                List<Item> items = new ArrayList<>();
                for (int i = 0; i < docs.length(); i++) {
                    JSONObject d = docs.optJSONObject(i);
                    Item it = new Item();
                    it.id = d.optString("identifier");
                    it.kind2 = "archive";
                    it.title = d.optString("title");
                    it.image = "https://archive.org/services/img/" + it.id;
                    it.backdrop = it.image;
                    it.sub = d.optString("year") + "  ·  grátis";
                    it.extra = "Clássico · Archive.org";
                    it.extra2 = "Filme clássico em domínio público, direto do Archive.org. Toca sem conta e sem configuração.";
                    if (!it.id.isEmpty()) items.add(it);
                }
                if (!items.isEmpty()) addPosterRow(body, "Clássicos grátis (Archive.org)", items);
            } catch (Exception ignored) {}
        }});
    }
    void addPosterRow(LinearLayout body, String title, List<Item> itemsIn) {
        if (itemsIn.isEmpty()) return;
        List<Item> items = new ArrayList<>(itemsIn);
        if (taste != null && taste.enabled() && taste.hasTaste()
                && !title.startsWith("Continuar")) {
            Collections.sort(items, new Comparator<Item>() {
                public int compare(Item a, Item b) {
                    double d = taste.scoreVideo(b.title, b.extra) - taste.scoreVideo(a.title, a.extra);
                    return d > 0 ? 1 : d < 0 ? -1 : 0;
                }
            });
        }
        body.addView(sectionTitle(title));
        LinearLayout r = row();
        for (final Item it : items) {
            LinearLayout c = col();
            focusable(c, 0xFF1F1F1F, 10);
            pad(c, 8, 8, 8, 12);
            ImageView iv = new ImageView(this);
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            iv.setBackground(round(CARD2, 8));
            c.addView(iv, lp(s(220), s(330)));
            loadImg(iv, it.image, s(220));
            TextView t = tv(it.title, 15, TXT, true);
            t.setMaxLines(1); t.setEllipsize(android.text.TextUtils.TruncateAt.END);
            c.addView(t, lpM(s(220), -2, 4, 10, 0, 2));
            TextView sub = tv(it.sub, 12, MUT, false);
            sub.setMaxLines(1); sub.setEllipsize(android.text.TextUtils.TruncateAt.END);
            c.addView(sub, lpM(s(220), -2, 4, 0, 0, 0));
            if (it.rating > 0) {
                long pos = jamSavedPos(it, it.seasonHint, it.episodeHint);
                // barra de progresso simples no continuar assistindo
            }
            c.setLayoutParams(lpM(-2, -2, 0, 0, 16, 8));
            c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { showJamDetail(it); } });
            if (screen.equals("jamflix") && jamFirstPoster == null) jamFirstPoster = c;
            r.addView(c);
        }
        body.addView(hRow(r));
    }

    // ---------- detalhe + episódios ----------
    void showJamDetail(final Item it) {
        if (it == null) { toast("Título indisponível agora."); return; }
        if (nz(it.kind2).startsWith("pluto-")) { showPlutoDetail(it); return; }
        // Tela cheia (nao modal flutuando): nada atras visivel nem
        // focavel; descer vai pras temporadas/episodios daqui.
        final FrameLayout fr = new FrameLayout(this);
        fr.setBackground(grad(0xFF161616, BG, 0));
        LinearLayout modal = col();
        ImageView bg = new ImageView(this);
        bg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        bg.setAlpha(0.85f);
        modal.addView(bg, lp(-1, s(360)));
        loadImg(bg, nz(it.backdrop).isEmpty() ? it.image : it.backdrop, s(768));
        LinearLayout t = col();
        if (PHONE) pad(t, 36, 28, 36, 64); else pad(t, 64, 28, 64, 48);
        t.addView(tv("LIL CINE", 18, RED, true));
        TextView big = tv(nz(it.title), PHONE ? 34 : 42, TXT, true);
        big.setMaxLines(2);
        t.addView(big, lpM(-2, -2, 0, 8, 0, 8));
        t.addView(tv(nz(it.sub) + (nz(it.extra).isEmpty() ? "" : "  ·  " + it.extra), 16, 0xFF46D369, true));
        TextView syn = tv(nz(it.extra2).isEmpty() ? "Sem sinopse disponível." : it.extra2, 16, 0xFFDDDDDD, false);
        syn.setMaxLines(4); syn.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.addView(syn, lpM(-1, -2, 0, 14, 0, 20));
        final LinearLayout actions = row();
        t.addView(PHONE ? hRow(actions) : actions,
            PHONE ? lpM(-1, -2, 0, 0, 0, 0) : lpM(-2, -2, 0, 0, 0, 0));
        // Segunda fileira de opcoes: uma fileira so estourava a
        // largura e o foco saia da tela.
        final LinearLayout actions2 = row();
        actions2.setLayoutParams(lpM(-2, -2, 0, 14, 0, 0));
        t.addView(PHONE ? hRow(actions2) : actions2,
            PHONE ? lpM(-1, -2, 0, 0, 0, 0) : lpM(-2, -2, 0, 0, 0, 0));
        t.addView(tv(PHONE ? "Role para temporadas e episódios  ·  volte para fechar"
            : "↓ temporadas e episódios  ·  Voltar fecha",
            13, MUT, false), lpM(-2, -2, 0, 16, 0, 0));
        final LinearLayout extra = col();
        t.addView(extra);
        modal.addView(t);
        ScrollView msv = new ScrollView(this);
        msv.setClipChildren(true); msv.setClipToPadding(true);
        msv.setVerticalScrollBarEnabled(false);
        msv.addView(modal, new ViewGroup.LayoutParams(-1, -2));
        fr.addView(msv, new FrameLayout.LayoutParams(-1, -1));
        overlayKind = "jamDetail";
        showOverlay(fr);

        boolean isSeries = "series".equals(it.kind2);
        final int sHint = it.seasonHint, eHint = it.episodeHint;
        long saved = jamSavedPos(it, sHint, eHint);
        TextView play = tv(saved > 60000 ? "▶  Continuar dublado PT de " + fmtTime(saved) :
            (isSeries ? "▶  Assistir dublado PT T" + Math.max(1, sHint) + ":E" + Math.max(1, eHint) : "▶  Assistir dublado PT"),
            18, Color.BLACK, true);
        pad(play, 38, 14, 38, 14);
        focusable(play, TXT, 8);
        play.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            jamLegendado = false;
            jamPlay(it, Math.max(1, sHint), Math.max(1, eHint), saved, false);
        }});
        actions.addView(play);
        if (saved > 60000) {
            TextView restart = tv("↺ Do início", 16, TXT, true);
            pad(restart, 28, 14, 28, 14);
            focusable(restart, CARD2, 8);
            restart.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                jamLegendado = false;
                jamPlay(it, Math.max(1, sHint), Math.max(1, eHint), 0, false);
            }});
            actions.addView(restart, lpM(-2, -2, 14, 0, 0, 0));
        }
        TextView sources = tv("Fontes dubladas PT", 16, TXT, true);
        pad(sources, 28, 14, 28, 14);
        focusable(sources, CARD2, 8);
        sources.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            jamLegendado = false;
            jamPlay(it, Math.max(1, sHint), Math.max(1, eHint), saved, true);
        }});
        actions2.addView(sources, lpM(-2, -2, 14, 0, 0, 0));
        TextView leg = tv("▶  Legendado (original + legenda PT)", 16, TXT, true);
        pad(leg, 28, 14, 28, 14);
        focusable(leg, CARD2, 8);
        leg.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            jamLegendado = true;
            jamPlay(it, Math.max(1, sHint), Math.max(1, eHint), saved, false);
        }});
        actions2.addView(leg, lpM(-2, -2, 14, 0, 0, 0));
        TextView legSrc = tv("Fontes legendadas", 16, TXT, true);
        pad(legSrc, 28, 14, 28, 14);
        focusable(legSrc, CARD2, 8);
        legSrc.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            jamLegendado = true;
            jamPlay(it, Math.max(1, sHint), Math.max(1, eHint), saved, true);
        }});
        actions2.addView(legSrc, lpM(-2, -2, 14, 0, 0, 0));
        TextView close = tv("✕ Fechar", 16, TXT, true);
        pad(close, 28, 14, 28, 14);
        focusable(close, CARD2, 8);
        close.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { closeOverlay(); } });
        actions2.addView(close, lpM(-2, -2, 14, 0, 0, 0));
        if (prefs.getInt("set_default_mode", 0) == 1) leg.requestFocus();
        else play.requestFocus();

        // Jellyfin do usuario: se tiver na biblioteca, botao direto
        jamJellyfinButton(it, actions2);
        // Series: temporadas + episodios do Cinemeta
        if (isSeries) {
            extra.addView(loadingRow("Carregando episódios…"), lpM(-2, -2, 0, 24, 0, 0));
            getJson("https://v3-cinemeta.strem.io/meta/series/" + it.id + ".json",
                new Cb<JSONObject>() { public void ok(JSONObject o) {
                    extra.removeAllViews();
                    JSONObject meta = o == null ? null : o.optJSONObject("meta");
                    JSONArray vids = meta == null ? null : meta.optJSONArray("videos");
                    if (vids == null || vids.length() == 0) {
                        extra.addView(tv("Episódios indisponíveis no catálogo.", 15, MUT, false),
                            lpM(-2, -2, 0, 24, 0, 0));
                        return;
                    }
                    jamEpisodes = new ArrayList<>();
                    java.util.TreeSet<Integer> seasons = new java.util.TreeSet<>();
                    for (int i = 0; i < vids.length(); i++) {
                        JSONObject v = vids.optJSONObject(i);
                        if (v == null) continue;
                        JamEp ep = new JamEp();
                        ep.season = v.optInt("season"); ep.episode = v.optInt("episode", v.optInt("number"));
                        ep.name = v.optString("name"); ep.thumb = v.optString("thumbnail");
                        ep.overview = v.optString("overview", v.optString("description"));
                        if (ep.season > 0 && ep.episode > 0) { jamEpisodes.add(ep); seasons.add(ep.season); }
                    }
                    Collections.sort(jamEpisodes, new Comparator<JamEp>() {
                        public int compare(JamEp a, JamEp b) {
                            return a.season != b.season ? a.season - b.season : a.episode - b.episode;
                        }
                    });
                    final LinearLayout epBox = col();
                    LinearLayout chips = row();
                    chips.setLayoutParams(lpM(-2, -2, 0, 26, 0, 6));
                    final java.util.Map<Integer, TextView> chipViews =
                        new java.util.HashMap<>();
                    final int firstSeason = Math.max(1, sHint);
                    for (final Integer sn : seasons) {
                        final TextView chip = tv((sn == firstSeason ? "● " : "")
                            + "Temporada " + sn, 15,
                            sn == firstSeason ? GREEN : TXT, true);
                        pad(chip, 24, 11, 24, 11);
                        focusable(chip, CARD2, 24);
                        chipViews.put(sn, chip);
                        chip.setOnClickListener(new View.OnClickListener() {
                            public void onClick(View v) {
                                for (java.util.Map.Entry<Integer, TextView> en
                                        : chipViews.entrySet()) {
                                    boolean sel = en.getKey().equals(sn);
                                    en.getValue().setText((sel ? "● " : "")
                                        + "Temporada " + en.getKey());
                                    en.getValue().setTextColor(sel ? GREEN : TXT);
                                }
                                jamEpisodeList(it, epBox, sn);
                            }
                        });
                        chips.addView(chip, lpM(-2, -2, 0, 0, 12, 0));
                    }
                    HorizontalScrollView hs = new HorizontalScrollView(MainActivity.this);
                    hs.setClipChildren(false); hs.setClipToPadding(false);
                    hs.setHorizontalScrollBarEnabled(false);
                    hs.addView(chips, new ViewGroup.LayoutParams(-2, -2));
                    extra.addView(hs);
                    extra.addView(epBox);
                    jamEpisodeList(it, epBox, Math.max(1, sHint));
                }});
        }
    }
    void jamEpisodeList(final Item it, LinearLayout epBox, int season) {
        epBox.removeAllViews();
        for (final JamEp ep : jamEpisodes) {
            if (ep.season != season) continue;
            LinearLayout r = row();
            r.setGravity(Gravity.CENTER_VERTICAL);
            pad(r, 14, 10, 14, 10);
            focusable(r, 0xFF1F1F1F, 12);
            ImageView iv = new ImageView(this);
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            iv.setBackground(round(CARD2, 8));
            r.addView(iv, lp(PHONE ? s(200) : s(220), PHONE ? s(112) : s(124)));
            loadImg(iv, ep.thumb, PHONE ? s(200) : s(220));
            r.addView(tv(String.valueOf(ep.episode), 22, GREEN, true),
                lpM(s(56), -2, 8, 0, 0, 0));
            LinearLayout tx = col();
            long saved = jamSavedPos(it, ep.season, ep.episode);
            tx.addView(tv(ep.name +
                (saved > 60000 ? "   ·   continuar de " + fmtTime(saved) : ""), 17, TXT, true));
            TextView ov = tv(ep.overview == null ? "" : ep.overview, 14, MUT, false);
            ov.setMaxLines(2); ov.setEllipsize(android.text.TextUtils.TruncateAt.END);
            if (!PHONE) tx.addView(ov, lpM(-1, -2, 0, 6, 0, 0));
            r.addView(tx, lpM(0, -2, 20, 0, 0, 0));
            ((LinearLayout.LayoutParams) tx.getLayoutParams()).weight = 1;
            r.setLayoutParams(lpM(-1, -2, 0, 6, 0, 6));
            r.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                jamPlay(it, ep.season, ep.episode, jamSavedPos(it, ep.season, ep.episode), false);
            }});
            epBox.addView(r);
        }
        if (epBox.getChildCount() == 0)
            epBox.addView(tv("Sem episódios nesta temporada.", 15, MUT, false), lpM(-2, -2, 0, 16, 0, 0));
    }

    // ---------- fontes: SO DUBLADO EM PORTUGUES ----------
    // O projetor nao tem decoder AC3/EAC3/DTS (so AAC/MP3/Opus/Vorbis/
    // FLAC): fonte 1080p comum tocava muda. Fonte com audio incompativel
    // vai pelo transcode do resolvedor (audio vira AAC); AAC toca direto.
    boolean jamIsDubbed(String t) {
        // Apenas dica de rotulo p/ priorizar candidatos a sonda. Quem
        // decide e o ffprobe (faixa por/pt-BR de verdade).
        String x = " " + t.toLowerCase(Locale.ROOT) + " ";
        String[] marks = {"dublado", "portuguese", "português", "portugues",
            "pt-br", "ptbr", "pt br", "🇧🇷", "áudio português",
            "audio portugues", "brazilian", "brasileiro"};
        for (String m : marks) if (x.contains(m)) return true;
        return false;
    }
    boolean jamDubbedOnlyOrigin(String origin) {
        String o = origin == null ? "" : origin.toLowerCase(Locale.ROOT);
        return o.equals("froststream") || o.equals("fastcine")
            || o.equals("brazuca") || o.contains("fenix");
    }
    boolean jamLabelSpanish(String t) {
        String x = t.toLowerCase(Locale.ROOT);
        String[] marks = {"latino", "mexican", "castellano", "español",
            "espanol", "spanish", "dual latino", "audio latino"};
        for (String m : marks) if (x.contains(m)) return true;
        return false;
    }
    void jamClassify(JamSource src) {
        String x = (src.name + " " + src.title).toLowerCase(Locale.ROOT);
        src.dubbed = jamIsDubbed(x);
        // HLS dos backends PT-BR (King/Kydra/Pluto): audio AAC
        // confirmado na varredura, toca direto sem transcode.
        String lowUrl = nz(src.url).toLowerCase(Locale.ROOT);
        if (lowUrl.contains(".m3u8") || lowUrl.contains("/m3u8/")
                || lowUrl.contains("master.txt")) {
            src.codec = "AAC"; src.compatible = true;
        }
        if (x.contains("aac")) { src.codec = "AAC"; src.compatible = true; }
        else if (x.contains("mp3")) { src.codec = "MP3"; src.compatible = true; }
        else if (x.contains("opus")) { src.codec = "Opus"; src.compatible = true; }
        else if (x.contains("dts") || x.contains("truehd") || x.contains("atmos")) {
            src.codec = "DTS/TrueHD";
            if (jamCodecCompatible("dts")) src.compatible = true; else src.incompatible = true;
        } else if (x.contains("eac3") || x.contains("ddp") || x.contains("dd+") || x.contains("dolby digital plus")) {
            src.codec = "EAC3";
            if (jamCodecCompatible("eac3")) src.compatible = true; else src.incompatible = true;
        } else if (x.contains("ac3") || x.contains("dd5") || x.contains("dd 5") || x.contains("5.1")) {
            src.codec = "AC3";
            if (jamCodecCompatible("ac3")) src.compatible = true; else src.incompatible = true;
        }
        src.score = jamScore(x, src);
    }
    int jamScore(String x, JamSource src) {
        int s = 0;
        if (jamLabelSpanish(x) && !jamIsDubbed(x)) s -= 500;
        if (src.dubbedOnly || jamDubbedOnlyOrigin(src.origin)) s += 80; // so dublados: caminho rapido
        // Fontes PT-BR diretas aprovadas: HLS AAC, sem torrent/RD.
        String org = nz(src.origin).toLowerCase(Locale.ROOT);
        if (org.contains("king")) s += 65;
        else if (org.contains("pluto")) s += 60;
        else if (org.contains("kydra")) s += 50;
        if (x.contains("[rd+]") || x.contains("rd+")) s += 100;       // cache no RD: instantaneo
        if (src.compatible) s += 60;                                  // toca direto, sem transcode
        if (src.incompatible) s -= 90; // sem decoder nem software: evita
        int qp = prefs == null ? 0 : prefs.getInt("set_quality", 0);
        if (qp == 1) {           // 4K primeiro
            if (x.contains("2160p") || x.contains("4k")) s += 60;
            else if (x.contains("1080p")) s += 30;
        } else if (qp == 3) {    // ate 720p: leve e rapido
            if (x.contains("720p")) s += 50;
            else if (x.contains("480p")) s += 30;
            else if (x.contains("1080p")) s -= 20;
            else if (x.contains("2160p") || x.contains("4k")) s -= 60;
        } else {                 // automatico / 1080p
            if (x.contains("1080p")) s += 40;
            else if (x.contains("2160p") || x.contains("4k")) s += qp == 2 ? -30 : 10;
        }
        if (qp != 3 && x.contains("720p")) s += 20;
        else if (qp != 3 && x.contains("480p")) s += 5;
        if (x.contains("cam") || x.contains("hdcam") || x.contains(" telesync") || x.contains(" ts ")) s -= 200;
        if (x.contains("bluray") || x.contains("web-dl") || x.contains("webrip")) s += 10;
        try {
            java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("([0-9]+(?:\\.[0-9]+)?)\\s*gb").matcher(x);
            if (m.find()) {
                double gb = Double.parseDouble(m.group(1));
                if (gb > 20) s -= 40; else if (gb > 12) s -= 20; else if (gb < 1) s -= 5;
            }
        } catch (Exception ignored) {}
        return s;
    }
    String jamResolverBase() {
        String u = prefs.getString("resolver_url", "").trim();
        if (u.isEmpty()) return "";
        if (u.endsWith("/resolve")) u = u.substring(0, u.length() - "/resolve".length());
        return u.replaceAll("/+$", "");
    }
    // Addons Stremio consultados em paralelo; fontes identificadas.
    // Embutidos sem configuracao: Torrentio+RD (token do usuario),
    // HdHub (links diretos), Brazuca Torrents, MediaFusion.
    // Com link pessoal do usuario (Ajustes): FrostStream, FastCine e
    // manifests extras (Comet, AIOStreams, Jackettio etc. configurados).
    static class JamAddon { String origin, base; boolean enabled = true, dubbedOnly; }
    String jamManifestBase(String manifest) {
        String u = manifest == null ? "" : manifest.trim();
        if (u.startsWith("stremio://")) u = "https://" + u.substring("stremio://".length());
        if (!u.isEmpty() && !u.startsWith("http://") && !u.startsWith("https://"))
            u = "https://" + u;
        int q = u.indexOf('?');
        if (q > 0 && u.substring(0, q).endsWith("/manifest.json")) u = u.substring(0, q);
        if (u.endsWith("/manifest.json")) u = u.substring(0, u.length() - "/manifest.json".length());
        return u.replaceAll("/+$", "");
    }

    // ---------- gerenciador de addons Stremio ----------
    // Lista do usuario em addons_v2: [{name,base,enabled,dubbedOnly}].
    // Migra FrostStream/FastCine/extras antigos sem perder nada.
    JSONArray addonsStored() {
        JSONArray out = null;
        try {
            String raw = prefs.getString("addons_v2", "");
            if (!raw.isEmpty()) out = new JSONArray(raw);
        } catch (Exception ignored) {}
        if (out == null) {
            out = new JSONArray();
            try {
                String[][] old = {
                    {"FrostStream", prefs.getString("frost_manifest", ""), "1"},
                    {"FastCine", prefs.getString("fastcine_manifest", ""), "1"}};
                for (String[] o : old) {
                    String base = jamManifestBase(o[1]);
                    if (base.isEmpty()) continue;
                    JSONObject a = new JSONObject();
                    a.put("name", o[0]); a.put("base", base);
                    a.put("enabled", true); a.put("dubbedOnly", true);
                    out.put(a);
                }
                String extra = prefs.getString("extra_manifests", "");
                for (String part : extra.split("[,\\s]+")) {
                    String base = jamManifestBase(part);
                    if (base.isEmpty() || !base.startsWith("http")) continue;
                    String host;
                    try { host = new URL(base).getHost(); }
                    catch (Exception e) { host = "Addon extra"; }
                    JSONObject a = new JSONObject();
                    a.put("name", host); a.put("base", base);
                    a.put("enabled", true);
                    a.put("dubbedOnly", jamDubbedOnlyOrigin(host));
                    out.put(a);
                }
                prefs.edit().putString("addons_v2", out.toString()).apply();
            } catch (Exception ignored) {}
        }
        // Addons publicos PT-BR aprovados na varredura 16/12/2026:
        // entram uma vez na lista do gerenciador (ativar/desativar/
        // remover vale e nao volta). King Cine = principal, Kydra =
        // reserva (mesmos backends, menos fontes). Nao sao "so
        // dublados": o rotulo de cada fonte decide (dublado x
        // legendado), espanhol continua rejeitado.
        if (!prefs.getBoolean("addons_defaults_v22", false)) {
            try {
                String[][] defaults = {
                    {"King Cine", "https://king-cine.onrender.com"},
                    {"Kydra Web", "https://kydra-web-addon-ljv0.onrender.com"}};
                for (String[] d : defaults) {
                    boolean have = false;
                    for (int i = 0; i < out.length(); i++) {
                        JSONObject a = out.optJSONObject(i);
                        if (a != null && jamManifestBase(
                                a.optString("base")).equals(d[1])) have = true;
                    }
                    if (have) continue;
                    JSONObject a = new JSONObject();
                    a.put("name", d[0]); a.put("base", d[1]);
                    a.put("enabled", true); a.put("dubbedOnly", false);
                    a.put("builtin", true);
                    out.put(a);
                }
                prefs.edit().putString("addons_v2", out.toString())
                    .putBoolean("addons_defaults_v22", true).apply();
            } catch (Exception ignored) {}
        }
        return out;
    }
    void addonsSave(JSONArray a) {
        prefs.edit().putString("addons_v2", a.toString()).apply();
    }
    // Valida um manifest de verdade: baixa, confere nome/recursos/
    // catalogos e devolve resumo. cb(null) = invalido/sem resposta.
    void addonValidate(final String manifestUrl, final Cb<JSONObject> cb) {
        final String base = jamManifestBase(manifestUrl);
        if (base.isEmpty() || !base.startsWith("http")) { cb.ok(null); return; }
        getJson(base + "/manifest.json", new Cb<JSONObject>() {
            public void ok(JSONObject m) {
                if (m == null || m.optString("name").isEmpty()
                        || m.optString("id").isEmpty()) { cb.ok(null); return; }
                try {
                    JSONObject info = new JSONObject();
                    info.put("name", m.optString("name"));
                    info.put("base", base);
                    info.put("version", m.optString("version"));
                    info.put("description", m.optString("description"));
                    JSONArray res = m.optJSONArray("resources");
                    StringBuilder rb = new StringBuilder();
                    if (res != null) for (int i = 0; i < res.length(); i++) {
                        Object r = res.opt(i);
                        String rn = r instanceof JSONObject
                            ? ((JSONObject) r).optString("name") : String.valueOf(r);
                        if (rb.length() > 0) rb.append(", ");
                        rb.append(rn);
                    }
                    info.put("resources", rb.toString());
                    JSONArray types = m.optJSONArray("types");
                    info.put("types", types == null ? "" : types.toString());
                    JSONArray cats = m.optJSONArray("catalogs");
                    info.put("catalogs", cats == null ? 0 : cats.length());
                    info.put("catalogsJson", cats == null ? "[]" : cats.toString());
                    JSONObject bh = m.optJSONObject("behaviorHints");
                    info.put("configurationRequired", bh != null
                        && bh.optBoolean("configurationRequired", false));
                    cb.ok(info);
                } catch (Exception e) { cb.ok(null); }
            }});
    }
    List<JamAddon> jamAddons() {
        List<JamAddon> out = new ArrayList<>();
        String rd = prefs.getString("rd_token", "").trim();
        if (!rd.isEmpty()) {
            JamAddon a = new JamAddon(); a.origin = "Torrentio";
            a.base = "https://torrentio.strem.fun/realdebrid=" + rd; out.add(a);
        }
        String[][] builtin = {
            {"HdHub", "https://hdhub.thevolecitor.qzz.io"},
            {"Brazuca", "https://94c8cb9f702d-brazuca-torrents.baby-beamup.club"},
            {"MediaFusion", "https://mediafusion.elfhosted.com"},
        };
        for (String[] b : builtin) {
            JamAddon a = new JamAddon(); a.origin = b[0]; a.base = b[1]; out.add(a);
        }
        JSONArray stored = addonsStored();
        java.util.Set<String> seenBase = new java.util.HashSet<>();
        for (JamAddon a : out) seenBase.add(a.base);
        for (int i = 0; i < stored.length(); i++) {
            JSONObject o = stored.optJSONObject(i);
            if (o == null || !o.optBoolean("enabled", true)) continue;
            String base = jamManifestBase(o.optString("base"));
            if (base.isEmpty() || !seenBase.add(base)) continue;
            JamAddon a = new JamAddon();
            a.origin = o.optString("name", "Addon");
            a.base = base;
            a.dubbedOnly = o.optBoolean("dubbedOnly", false)
                || jamDubbedOnlyOrigin(a.origin);
            out.add(a);
        }
        return out;
    }
    // Headers de uma stream Stremio: behaviorHints.proxyHeaders
    // .request (padrao) + campo "headers" no topo (King Cine manda
    // os dois). Sem repassar Referer/UA, varios backends dao 403.
    java.util.Map<String,String> jamStreamHeaders(JSONObject st) {
        java.util.Map<String,String> out = null;
        try {
            JSONObject[] maps = new JSONObject[2];
            maps[0] = st.optJSONObject("headers");
            JSONObject bh = st.optJSONObject("behaviorHints");
            JSONObject ph = bh == null ? null : bh.optJSONObject("proxyHeaders");
            maps[1] = ph == null ? null : ph.optJSONObject("request");
            if (maps[1] == null && ph != null) maps[1] = ph;
            for (JSONObject m : maps) {
                if (m == null) continue;
                java.util.Iterator<String> ks = m.keys();
                while (ks.hasNext()) {
                    String k = ks.next();
                    Object v = m.opt(k);
                    if (v instanceof String && !((String) v).isEmpty()) {
                        if (out == null) out = new java.util.HashMap<>();
                        out.put(k, (String) v);
                    }
                }
            }
        } catch (Exception ignored) {}
        return out;
    }
    // URL-encode conservador: espaco/aspas/nao-ASCII viram %XX sem
    // tocar em :/?#&=% ja validos (query assinada nao pode mudar).
    String jamEncodeUrl(String url) {
        if (url == null) return "";
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < url.length(); i++) {
            char c = url.charAt(i);
            if (c <= 32 || c == '"' || c == '<' || c == '>' || c == '\\'
                    || c == '^' || c == '`' || c == '{' || c == '}' || c == '|') {
                b.append(String.format(Locale.US, "%%%02X", (int) c));
            } else if (c > 127) {
                try {
                    for (byte by : String.valueOf(c).getBytes("UTF-8"))
                        b.append(String.format(Locale.US, "%%%02X", by & 0xff));
                } catch (Exception e) { b.append(c); }
            } else b.append(c);
        }
        return b.toString();
    }
    Runnable jamFastFinish;
    void jamPlay(final Item it, int season, int episode, long resumeMs, final boolean pickSource) {
        if (it != null && nz(it.kind2).startsWith("pluto-")) {
            plutoPlay(it, Math.max(1, season), Math.max(1, episode), resumeMs);
            return;
        }
        // Filme/serie usa o resolvedor (sonda/transcode): acorda o
        // PC em paralelo com a busca de fontes, sem travar nada.
        // WoL cancelado: nao acorda PC p/ filme
        jamItem = it; jamSeason = season; jamEpisode = episode;
        jamPendingSeek = resumeMs; jamTries = 0; jamSources = new ArrayList<>(); jamSourceIdx = -1;
        showLoading();
        if ("archive".equals(it.kind2)) { jamArchivePlay(it); return; }
        final String streamId = "series".equals(it.kind2) ? it.id + ":" + season + ":" + episode : it.id;
        final List<JamAddon> addons = jamAddons();
        final List<JamSource> all = Collections.synchronizedList(new ArrayList<JamSource>());
        // Addons + fontes alem dos addons (Archive/RD/Jellyfin/Plex/VOD/Pluto).
        final int[] remaining = {addons.size() + 6};
        final boolean[] finished = {false};
        final Runnable finish = new Runnable() { public void run() {
            synchronized (finished) { if (finished[0]) return; finished[0] = true; }
            List<JamSource> sorted = new ArrayList<>(all);
            // dedupe por URL (mesma fonte repetida fazia o erro repetir)
            java.util.Set<String> seen = new java.util.HashSet<>();
            List<JamSource> dedup = new ArrayList<>();
            for (JamSource s2 : sorted) if (seen.add(s2.url)) dedup.add(s2);
            Collections.sort(dedup, new Comparator<JamSource>() {
                public int compare(JamSource a, JamSource b) { return b.score - a.score; }
            });
            int labeled = 0;
            for (JamSource s2 : dedup) if (s2.dubbed) labeled++;
            android.util.Log.i("JammifyTV", "jamflix fontes=" + dedup.size()
                + " rotuladasPT=" + labeled + " " + it.title);
            if (dedup.isEmpty()) {
                hideLoading(); toast("Nenhuma fonte respondeu para este título agora.");
                return;
            }
            if (jamLegendado) {
                // Legendado: audio original, fontes genericas separadas
                // das dubladas (addon so de dublados fica fora).
                List<JamSource> leg = new ArrayList<>();
                for (JamSource s2 : dedup) if (!s2.dubbedOnly) leg.add(s2);
                if (leg.isEmpty()) { hideLoading(); toast("Nenhuma fonte legendada para este título agora."); return; }
                jamCands = leg; jamSources = leg; jamTotalFound = dedup.size();
                android.util.Log.i("JammifyTV", "jamflix legendado fontes=" + leg.size());
                if (pickSource) jamSourcePicker(); else jamStartSource(0);
                return;
            }
            if (true) {
                // Sem PC (celular E projetor, v1.9.8): nada de sonda/
                // transcode no caminho. Addons so de dublados primeiro,
                // depois rotuladas PT-BR (espanhol fora); a trava de
                // idioma do player confere a faixa real e pula se nao
                // for portugues. AC3/EAC3/DTS decodifica por software.
                List<JamSource> phoneList = new ArrayList<>();
                for (JamSource s2 : dedup)
                    if (s2.dubbedOnly) phoneList.add(s2);
                for (JamSource s2 : dedup) {
                    if (s2.dubbedOnly || !s2.dubbed) continue;
                    String low = (s2.name + " " + s2.title).toLowerCase(Locale.ROOT);
                    if (jamLabelSpanish(low)) continue;
                    phoneList.add(s2);
                }
                jamTotalFound = dedup.size();
                jamCands = phoneList;
                android.util.Log.i("JammifyTV", "jamflix celular semPC fontes="
                    + phoneList.size() + " de " + dedup.size());
                if (phoneList.isEmpty()) { jamNoDubbed(it); return; }
                jamSources = phoneList;
                if (pickSource) jamSourcePicker(); else jamStartSource(0);
                return;
            }
            jamNoDubbed(it); return;
        }};
        // Deadline: addon lento (ex.: extra que nao responde) nao pode
        // travar a busca inteira por 20s.
        ui.postDelayed(finish, 9000);
        for (final JamAddon addon : addons) {
            String url = addon.base + "/stream/" + it.kind2 + "/" + streamId + ".json";
            final long t0 = System.currentTimeMillis();
            getJson(url, new Cb<JSONObject>() { public void ok(JSONObject o) {
                int found = 0;
                JSONArray streams = o == null ? null : o.optJSONArray("streams");
                if (streams != null) for (int i = 0; i < streams.length(); i++) {
                    JSONObject st = streams.optJSONObject(i);
                    if (st == null || st.optString("url").isEmpty()) continue;
                    String name = st.optString("name").replace("\n", " · ");
                    String title = st.optString("title");
                    if (title.isEmpty()) title = st.optString("description");
                    String low = (name + " " + title).toLowerCase(Locale.ROOT);
                    if (low.contains("donation") || low.contains("discord")
                            || low.contains("rd error") || low.contains("invalid")) continue;
                    JamSource src = new JamSource();
                    src.origin = addon.origin;
                    src.name = addon.origin + " · " + name;
                    src.title = title;
                    src.url = jamEncodeUrl(st.optString("url"));
                    src.headers = jamStreamHeaders(st);
                    if (src.headers != null && !src.headers.isEmpty())
                        android.util.Log.i("JammifyTV", "jamflix headers origem="
                            + addon.origin + " nomes=" + src.headers.keySet());
                    jamClassify(src);
                    // FrostStream/FastCine/Brazuca: catalogos PT, mas o
                    // rotulo NAO prova idioma. So prioriza na sonda.
                    if (addon.dubbedOnly || jamDubbedOnlyOrigin(addon.origin)) {
                        src.dubbed = true; src.dubbedOnly = true;
                    }
                    all.add(src); found++;
                }
                android.util.Log.i("JammifyTV", "jamflix addon " + addon.origin
                    + " fontes=" + found + " ms=" + (System.currentTimeMillis() - t0)
                    + (o == null ? " ERRO/timeout" : ""));
                if (o == null && addon.origin.equals("FrostStream"))
                    android.util.Log.i("JammifyTV", "FrostStream nao respondeu (conferir link em Ajustes)");
                // Caminho rapido de verdade: addon so de dublados (ou
                // King/Kydra com fonte dublada) ja respondeu -> nao
                // espera addon lento (deadline era 9s). Carencia
                // curta p/ os outros rapidos entrarem na lista.
                String orgLow = addon.origin.toLowerCase(Locale.ROOT);
                if (!pickSource && found > 0
                        && (addon.dubbedOnly || jamDubbedOnlyOrigin(addon.origin)
                            || orgLow.contains("king") || orgLow.contains("kydra")))
                    ui.postDelayed(finish, 1500);
                synchronized (remaining) {
                    if (--remaining[0] > 0) return;
                }
                ui.removeCallbacks(finish);
                finish.run();
            }});
        }
        final Runnable extraDone = new Runnable() { public void run() {
            synchronized (remaining) { if (--remaining[0] > 0) return; }
            ui.removeCallbacks(finish);
            finish.run();
        }};
        jamFastFinish = new Runnable() { public void run() {
            if (!pickSource) ui.postDelayed(finish, 1500);
        }};
        jamExtraArchive(it, season, episode, all, extraDone);
        jamExtraRd(it, season, episode, all, extraDone);
        jamExtraJellyfin(it, season, episode, all, extraDone);
        jamExtraPlex(it, season, episode, all, extraDone);
        jamExtraVod(it, season, episode, all, extraDone);
        jamExtraPluto(it, season, episode, all, extraDone);
    }

    // ---------- fontes de filmes alem dos addons Stremio ----------
    // Archive.org (publico, sem conta), Pluto TV (anonimo, dublado
    // PT com anuncios), biblioteca Real-Debrid do usuario (token
    // dele), Jellyfin/Plex do usuario e lista VOD M3U do usuario.
    // Rejeitados com prova na varredura 16/12/2026 (nao integrar):
    // SuperFlixAPI/StreamBetter/MegaEmbed/RedeFlix (Turnstile/
    // Cloudflare/chave), UPNS (API morta), Tubi/ViX (fora do Brasil),
    // Mercado Play/Globoplay/Tela Brasil (login+DRM), Iracemaflix
    // Xtream (risco) e embeds so legendados vendidos como dublados.
    String jamNorm(String t) {
        String x = java.text.Normalizer.normalize(nz(t),
            java.text.Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return x.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim();
    }
    boolean jamTitleMatch(String candidate, String title) {
        String c = " " + jamNorm(candidate) + " ";
        int hit = 0, total = 0;
        for (String w : jamNorm(title).split(" ")) {
            if (w.length() < 3) continue;
            total++;
            if (c.contains(" " + w + " ") || c.contains(" " + w)) hit++;
        }
        return total > 0 && hit >= Math.max(1, (total * 2 + 2) / 3);
    }
    JamSource jamExtraSource(String origin, String name, String title, String url) {
        JamSource src = new JamSource();
        src.origin = origin; src.name = origin + " · " + name;
        src.title = title; src.url = url;
        jamClassify(src);
        src.score += 45; // fonte direta conhecida, sem addon no meio
        return src;
    }
    void jamExtraArchive(final Item it, final int season, final int episode,
                         final List<JamSource> all, final Runnable done) {
        net.execute(new Runnable() { public void run() {
            try {
                String year = "";
                java.util.regex.Matcher ym = java.util.regex.Pattern
                    .compile("(19|20)\\d\\d").matcher(nz(it.sub));
                if (ym.find()) year = ym.group();
                String q = "title:(\"" + it.title.replace("\"", "") + "\")"
                    + " AND mediatype:movies"
                    + (year.isEmpty() ? "" : " AND year:" + year);
                String url = "https://archive.org/advancedsearch.php?q=" + enc(q)
                    + "&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=year"
                    + "&fl%5B%5D=language&fl%5B%5D=downloads"
                    + "&sort%5B%5D=downloads+desc&rows=8&output=json";
                JSONObject o = new JSONObject(httpGet(url));
                JSONArray docs = o.optJSONObject("response") == null ? null
                    : o.optJSONObject("response").optJSONArray("docs");
                int added = 0;
                if (docs != null) for (int i = 0; i < docs.length() && added < 3; i++) {
                    JSONObject d = docs.optJSONObject(i);
                    if (d == null) continue;
                    String ident = d.optString("identifier");
                    String dtitle = d.optString("title");
                    String low = (ident + " " + dtitle).toLowerCase(Locale.ROOT);
                    if (ident.isEmpty() || low.contains("trailer")
                            || low.contains("sample") || low.contains("featurette")
                            || !jamTitleMatch(dtitle + " " + ident, it.title)) continue;
                    JSONObject meta = new JSONObject(
                        httpGet("https://archive.org/metadata/" + ident));
                    JSONArray files = meta.optJSONArray("files");
                    String best = null; long bestSize = 0;
                    if (files != null) for (int j = 0; j < files.length(); j++) {
                        JSONObject f = files.optJSONObject(j);
                        if (f == null) continue;
                        String name = f.optString("name");
                        String nl = name.toLowerCase(Locale.ROOT);
                        if (!(nl.endsWith(".mp4") || nl.endsWith(".mkv")
                                || nl.endsWith(".webm"))) continue;
                        if (nl.contains("trailer") || nl.contains("sample")) continue;
                        if ("series".equals(it.kind2)) {
                            String pat1 = String.format(Locale.US, "s%02de%02d", season, episode);
                            String pat2 = season + "x" + episode;
                            if (!nl.contains(pat1) && !nl.contains(pat2)) continue;
                        }
                        long size = f.optLong("size", 0);
                        if (size > 0 && size < 30L * 1024 * 1024) continue;
                        if (best == null || (size > bestSize && size < 4L * 1024 * 1024 * 1024)) {
                            best = name; bestSize = size;
                        }
                    }
                    if (best == null) continue;
                    String lang = d.optString("language").toLowerCase(Locale.ROOT);
                    JamSource src = jamExtraSource("Archive.org", dtitle,
                        best + (lang.contains("por") ? " dublado portugues" : ""),
                        "https://archive.org/download/" + ident + "/"
                            + enc(best).replace("+", "%20"));
                    if (lang.contains("por") || jamIsDubbed(low)) src.dubbed = true;
                    all.add(src); added++;
                }
                android.util.Log.i("JammifyTV", "jamflix archive fontes=" + added);
            } catch (Exception e) {
                android.util.Log.i("JammifyTV", "jamflix archive falhou " + e.getMessage());
            }
            ui.post(done);
        }});
    }
    void jamExtraRd(final Item it, final int season, final int episode,
                    final List<JamSource> all, final Runnable done) {
        final String rd = prefs.getString("rd_token", "").trim();
        if (rd.isEmpty()) { ui.post(done); return; }
        net.execute(new Runnable() { public void run() {
            int added = 0;
            try {
                java.util.Map<String,String> h = new HashMap<>();
                h.put("Authorization", "Bearer " + rd);
                String epPat = "series".equals(it.kind2)
                    ? String.format(Locale.US, "s%02de%02d", season, episode) : "";
                JSONArray downloads = new JSONArray(httpReq(
                    "https://api.real-debrid.com/rest/1.0/downloads?limit=100",
                    "GET", h, null));
                for (int i = 0; i < downloads.length() && added < 3; i++) {
                    JSONObject d = downloads.optJSONObject(i);
                    if (d == null) continue;
                    String fn = d.optString("filename");
                    String link = d.optString("download");
                    if (link.isEmpty() || !jamTitleMatch(fn, it.title)) continue;
                    if (!epPat.isEmpty() && !fn.toLowerCase(Locale.ROOT).contains(epPat)) continue;
                    all.add(jamExtraSource("Meu Real-Debrid", fn, fn, link));
                    added++;
                }
                if (added == 0) {
                    JSONArray torrents = new JSONArray(httpReq(
                        "https://api.real-debrid.com/rest/1.0/torrents?limit=100",
                        "GET", h, null));
                    for (int i = 0; i < torrents.length() && added < 2; i++) {
                        JSONObject t = torrents.optJSONObject(i);
                        if (t == null || !"downloaded".equals(t.optString("status"))) continue;
                        String fn = t.optString("filename");
                        if (!jamTitleMatch(fn, it.title)) continue;
                        JSONArray links = t.optJSONArray("links");
                        if (links == null || links.length() == 0) continue;
                        JSONObject un = new JSONObject(httpReq(
                            "https://api.real-debrid.com/rest/1.0/unrestrict/link",
                            "POST", h, "link=" + enc(links.optString(0))));
                        String link = un.optString("download");
                        if (link.isEmpty()) continue;
                        all.add(jamExtraSource("Meu Real-Debrid",
                            un.optString("filename", fn), fn, link));
                        added++;
                    }
                }
            } catch (Exception e) {
                android.util.Log.i("JammifyTV", "jamflix RD biblioteca falhou " + e.getMessage());
            }
            android.util.Log.i("JammifyTV", "jamflix RD biblioteca fontes=" + added);
            ui.post(done);
        }});
    }
    void jamExtraJellyfin(final Item it, final int season, final int episode,
                          final List<JamSource> all, final Runnable done) {
        final String base = prefs.getString("jelly_url", "").trim().replaceAll("/+$", "");
        final String key = prefs.getString("jelly_key", "").trim();
        if (base.isEmpty() || key.isEmpty()) { ui.post(done); return; }
        String types = "series".equals(it.kind2) ? "Episode,Series" : "Movie";
        getJson(base + "/Items?Recursive=true&IncludeItemTypes=" + types
            + "&SearchTerm=" + enc(it.title)
            + "&Fields=ProductionYear,ParentIndexNumber,IndexNumber&api_key=" + enc(key),
            new Cb<JSONObject>() { public void ok(JSONObject o) {
                JSONArray items = o == null ? null : o.optJSONArray("Items");
                int added = 0;
                if (items != null) for (int i = 0; i < items.length() && added < 2; i++) {
                    JSONObject m = items.optJSONObject(i);
                    if (m == null || m.optString("Id").isEmpty()) continue;
                    if ("series".equals(it.kind2) && "Episode".equals(m.optString("Type"))
                            && (m.optInt("ParentIndexNumber", -1) != season
                                || m.optInt("IndexNumber", -1) != episode)) continue;
                    if (!jamTitleMatch(m.optString("Name") + " "
                            + m.optString("SeriesName"), it.title)) continue;
                    JamSource src = jamExtraSource("Jellyfin",
                        m.optString("Name", it.title), it.title,
                        base + "/Videos/" + m.optString("Id")
                            + "/stream?static=true&api_key=" + enc(key));
                    src.dubbed = true; // biblioteca do usuario: faixa PT preferida no player
                    all.add(src); added++;
                }
                android.util.Log.i("JammifyTV", "jamflix jellyfin fontes=" + added);
                done.run();
            }});
    }
    void jamExtraPlex(final Item it, final int season, final int episode,
                      final List<JamSource> all, final Runnable done) {
        final String base = prefs.getString("plex_url", "").trim().replaceAll("/+$", "");
        final String token = prefs.getString("plex_token", "").trim();
        if (base.isEmpty() || token.isEmpty()) { ui.post(done); return; }
        net.execute(new Runnable() { public void run() {
            int added = 0;
            try {
                java.util.Map<String,String> h = new HashMap<>();
                h.put("Accept", "application/json");
                JSONObject o = new JSONObject(httpReq(base + "/search?query="
                    + enc(it.title) + "&X-Plex-Token=" + enc(token), "GET", h, null));
                JSONObject mc = o.optJSONObject("MediaContainer");
                JSONArray meta = mc == null ? null : mc.optJSONArray("Metadata");
                if (meta != null) for (int i = 0; i < meta.length() && added < 2; i++) {
                    JSONObject m = meta.optJSONObject(i);
                    if (m == null) continue;
                    String type = m.optString("type");
                    if ("series".equals(it.kind2)) {
                        if (!"episode".equals(type)) continue;
                        if (m.optInt("parentIndex", -1) != season
                                || m.optInt("index", -1) != episode) continue;
                    } else if (!"movie".equals(type)) continue;
                    if (!jamTitleMatch(m.optString("title") + " "
                            + m.optString("grandparentTitle"), it.title)) continue;
                    JSONArray media = m.optJSONArray("Media");
                    if (media == null || media.length() == 0) continue;
                    JSONArray parts = media.optJSONObject(0) == null ? null
                        : media.optJSONObject(0).optJSONArray("Part");
                    if (parts == null || parts.length() == 0) continue;
                    String key = parts.optJSONObject(0) == null ? ""
                        : parts.optJSONObject(0).optString("key");
                    if (key.isEmpty()) continue;
                    JamSource src = jamExtraSource("Plex",
                        m.optString("title", it.title), it.title,
                        base + key + "?X-Plex-Token=" + enc(token));
                    src.dubbed = true;
                    all.add(src); added++;
                }
            } catch (Exception e) {
                android.util.Log.i("JammifyTV", "jamflix plex falhou " + e.getMessage());
            }
            android.util.Log.i("JammifyTV", "jamflix plex fontes=" + added);
            ui.post(done);
        }});
    }
    void jamExtraVod(final Item it, final int season, final int episode,
                     final List<JamSource> all, final Runnable done) {
        final String m3uUrl = prefs.getString("vod_m3u_url", "").trim();
        if (m3uUrl.isEmpty()) { ui.post(done); return; }
        net.execute(new Runnable() { public void run() {
            int added = 0;
            try {
                String m3u = httpGet(m3uUrl);
                String[] lines = m3u.split("\\n");
                String epPat = "series".equals(it.kind2)
                    ? String.format(Locale.US, "s%02de%02d", season, episode) : "";
                for (int i = 0; i < lines.length - 1 && added < 3; i++) {
                    String line = lines[i].trim();
                    if (!line.startsWith("#EXTINF")) continue;
                    String name = line.contains(",")
                        ? line.substring(line.lastIndexOf(',') + 1).trim() : line;
                    String url = "";
                    for (int j = i + 1; j < Math.min(lines.length, i + 4); j++) {
                        String cand = lines[j].trim();
                        if (cand.startsWith("http")) { url = cand; break; }
                        if (cand.startsWith("#EXTINF")) break;
                    }
                    if (url.isEmpty() || !jamTitleMatch(name, it.title)) continue;
                    if (!epPat.isEmpty() && !name.toLowerCase(Locale.ROOT).contains(epPat)) continue;
                    all.add(jamExtraSource("Minha lista VOD", name, name, url));
                    added++;
                }
            } catch (Exception e) {
                android.util.Log.i("JammifyTV", "jamflix VOD falhou " + e.getMessage());
            }
            android.util.Log.i("JammifyTV", "jamflix VOD fontes=" + added);
            ui.post(done);
        }});
    }
    // Verificacao REAL de idioma: sonda em paralelo (lotes de 6) as
    // melhores candidatas e so aceita faixa PT-BR confirmada por
    // ffprobe. Rotulo "dublado/dual" ja tocou espanhol: nao vale.
    void jamVerifyDubbed(List<JamSource> sorted, final boolean pickSource) {
        // Sondagem ampla e diversa: rotuladas PT primeiro, alternando
        // origens (Torrentio/FrostStream/FastCine/Brazuca/HdHub/extras)
        // p/ nenhuma origem monopolizar; depois as demais. Ate 60
        // candidatas — antes eram 24 e o auto parava no 1o lote, o que
        // deixava a lista de fontes com 1 item so.
        jamTotalFound = sorted.size();
        List<JamSource> cands = new ArrayList<>();
        jamAddDiverse(cands, sorted, true, 36);
        jamAddDiverse(cands, sorted, false, 60);
        jamCands = cands;
        android.util.Log.i("JammifyTV", "jamflix candidatasSonda=" + cands.size()
            + " de " + jamTotalFound + " fontes");
        // CAMINHO RAPIDO: addon so de dublados (FrostStream/Fenix/
        // FastCine/Brazuca) aparece e toca JA, sem probe bloqueante.
        // A trava de idioma continua no player: faixa selecionada em
        // idioma conhecido != PT pula pra proxima. Genericas sondam
        // em segundo plano p/ virar fallback/lista completa.
        List<JamSource> fast = jamVerifiedList();
        boolean hasTrusted = false;
        for (JamSource s2 : fast) if (s2.dubbedOnly) { hasTrusted = true; break; }
        if (hasTrusted) {
            jamSources = fast;
            android.util.Log.i("JammifyTV", "jamflix caminhoRapido fontes=" + fast.size()
                + " " + jamProbeSummary());
            if (pickSource) jamSourcePicker(); else jamStartSource(0);
            jamProbeBackground();
            return;
        }
        jamVerifyBatch(cands, 0, pickSource, new ArrayList<JamSource>());
    }
    void jamAddDiverse(List<JamSource> cands, List<JamSource> sorted,
                       boolean dubbedOnly, int cap) {
        java.util.Map<String, List<JamSource>> byOrigin = new java.util.LinkedHashMap<>();
        for (JamSource s2 : sorted) {
            if (s2.dubbed != dubbedOnly || cands.contains(s2)) continue;
            List<JamSource> l = byOrigin.get(s2.origin);
            if (l == null) { l = new ArrayList<>(); byOrigin.put(s2.origin, l); }
            l.add(s2);
        }
        boolean added = true;
        while (added && cands.size() < cap) {
            added = false;
            for (List<JamSource> l : byOrigin.values()) {
                if (!l.isEmpty() && cands.size() < cap) {
                    cands.add(l.remove(0)); added = true;
                }
            }
        }
    }
    List<JamSource> jamVerifiedList() {
        List<JamSource> v = new ArrayList<>();
        for (JamSource s2 : jamCands) if (s2.verified || s2.dubbedOnly) v.add(s2);
        Collections.sort(v, new Comparator<JamSource>() {
            public int compare(JamSource a, JamSource b) { return b.score - a.score; }
        });
        return v;
    }
    String jamProbeSummary() {
        int probed = 0, verified = 0, rejected = 0, failed = 0, trusted = 0;
        for (JamSource s2 : jamCands) {
            if (s2.probed) probed++;
            if (s2.verified) verified++;
            else if (s2.dubbedOnly) trusted++;
            else if (s2.probeFailed) failed++;
            else if (s2.rejected) rejected++;
        }
        int unprobed = 0;
        for (JamSource s2 : jamCands) if (!s2.probed && !s2.dubbedOnly) unprobed++;
        StringBuilder b = new StringBuilder();
        b.append(verified).append(verified == 1 ? " fonte PT-BR verificada" : " fontes PT-BR verificadas");
        if (trusted > 0) b.append("  ·  ").append(trusted)
            .append(trusted == 1 ? " dublada (addon só de dublados)" : " dubladas (addons só de dublados)");
        b.append("  ·  ").append(probed).append(" sondadas de ")
         .append(jamTotalFound).append(" encontradas");
        if (rejected > 0) b.append("  ·  ").append(rejected).append(" sem PT-BR (rejeitadas)");
        if (failed > 0) b.append("  ·  ").append(failed).append(" não responderam");
        if (unprobed > 0) b.append("  ·  ").append(unprobed).append(" ainda não sondadas");
        return b.toString();
    }
    // Abre a lista sondando o restante das candidatas (o auto toca no
    // 1o lote p/ ser rapido; a lista nao pode ficar com 1 fonte so).
    void jamExpandPicker() {
        if (jamLegendado) { jamSourcePicker(); return; }
        if (jamResolverBase().isEmpty()) { jamSourcePicker(); return; }
        List<JamSource> verified = jamVerifiedList();
        boolean hasTrusted = false;
        for (JamSource s2 : verified) if (s2.dubbedOnly) { hasTrusted = true; break; }
        if (hasTrusted) {
            jamSources = verified;
            jamSourcePicker();
            jamProbeBackground();
            return;
        }
        boolean pending = false;
        for (JamSource s2 : jamCands) if (!s2.probed && !s2.dubbedOnly) { pending = true; break; }
        if (!pending || verified.size() >= 12) {
            jamSources = verified;
            android.util.Log.i("JammifyTV", "jamflix listaFontes " + jamProbeSummary());
            jamSourcePicker();
            return;
        }
        showLoading();
        jamVerifyBatch(jamCands, 0, true, new ArrayList<JamSource>());
    }
    void jamVerifyBatch(final List<JamSource> cands, final int from,
                        final boolean pickSource, final List<JamSource> verifiedIn) {
        final List<JamSource> verified = jamVerifiedList();
        if (from >= cands.size()) { jamVerifiedDone(verified, pickSource); return; }
        final List<JamSource> batch = new ArrayList<>();
        int next = from;
        while (next < cands.size() && batch.size() < 12) {
            JamSource s2 = cands.get(next++);
            if (!s2.probed && !s2.dubbedOnly) batch.add(s2);
        }
        final int nextFrom = next;
        if (batch.isEmpty()) { jamVerifyBatch(cands, nextFrom, pickSource, verified); return; }
        final int[] left = {batch.size()};
        for (final JamSource src : batch) {
            jamProbe(src, new Cb<Boolean>() { public void ok(Boolean hasPt) {
                synchronized (left) {
                    if (src.verified && !verified.contains(src)) verified.add(src);
                    if (--left[0] > 0) return;
                }
                Collections.sort(verified, new Comparator<JamSource>() {
                    public int compare(JamSource a, JamSource b) { return b.score - a.score; }
                });
                // Auto: primeiro lote com verificada ja toca. Picker:
                // sonda mais p/ encher a lista (ate 12 verificadas).
                List<JamSource> v2 = jamVerifiedList();
                if (!v2.isEmpty() && (!pickSource || v2.size() >= 12))
                    jamVerifiedDone(v2, pickSource);
                else jamVerifyBatch(cands, nextFrom, pickSource, v2);
            }});
        }
    }
    boolean jamBgProbing = false;
    void jamProbeBackground() {
        if (jamBgProbing || jamResolverBase().isEmpty()) return;
        jamBgProbing = true;
        jamBgBatch(0);
    }
    void jamBgBatch(final int from) {
        final List<JamSource> batch = new ArrayList<>();
        int next = from;
        while (next < jamCands.size() && batch.size() < 12) {
            JamSource s2 = jamCands.get(next++);
            if (!s2.probed && !s2.dubbedOnly) batch.add(s2);
        }
        final int nextFrom = next;
        if (batch.isEmpty()) {
            jamBgProbing = false;
            // Acrescenta verificadas novas sem mexer no indice tocando.
            for (JamSource s2 : jamVerifiedList())
                if (!jamSources.contains(s2)) jamSources.add(s2);
            android.util.Log.i("JammifyTV", "jamflix sondaFundo fim " + jamProbeSummary());
            if ("jamSources".equals(overlayKind)) jamSourcePicker();
            return;
        }
        final int[] left = {batch.size()};
        for (final JamSource src : batch) {
            jamProbe(src, new Cb<Boolean>() { public void ok(Boolean hasPt) {
                synchronized (left) { if (--left[0] > 0) return; }
                jamBgBatch(nextFrom);
            }});
        }
    }
    void jamVerifiedDone(List<JamSource> verified, boolean pickSource) {
        android.util.Log.i("JammifyTV", "jamflix verificadasPTBR=" + verified.size() + " " + jamProbeSummary());
        if (verified.isEmpty()) { jamNoDubbed(jamItem); return; }
        jamSources = verified;
        if (pickSource) jamSourcePicker(); else jamStartSource(0);
    }
    // Sonda faixas via resolvedor; so verifica PT-BR de verdade:
    // lang por/pt/pt-BR/pob ou titulo portugues/brazil/brasil.
    // "dublado" no titulo da faixa NAO prova (faixa espanhola vinha
    // assim). Espanhol (spa/es/latino/mexicano) e rejeitado.
    void jamProbe(final JamSource src, final Cb<Boolean> cb) {
        JamSource hit = jamProbeCache.get(src.url);
        if (hit != null) {
            src.verified = hit.verified; src.rejected = hit.rejected;
            src.probeFailed = hit.probeFailed; src.probed = true;
            src.audioStream = hit.audioStream; src.origAudioStream = hit.origAudioStream; src.codec = hit.codec;
            src.vcodec = hit.vcodec; src.durMs = hit.durMs; src.langs = hit.langs;
            src.compatible = hit.compatible; src.incompatible = hit.incompatible;
            src.audioTracks = hit.audioTracks;
            cb.ok(src.verified); return;
        }
        String base = jamResolverBase();
        if (base.isEmpty()) { src.probeFailed = true; cb.ok(false); return; }
        getJson(base + "/probe?url=" + enc(src.url) + jamHeadersParam(src), new Cb<JSONObject>() {
            public void ok(JSONObject o) {
                JSONArray streams = o == null ? null : o.optJSONArray("streams");
                if (streams == null || streams.length() == 0) {
                    src.probeFailed = true; src.probed = true;
                    String host = "?"; int port = -1; String ext = "";
                    try {
                        URL u = new URL(src.url); host = u.getHost(); port = u.getPort();
                        String path = u.getPath().toLowerCase(Locale.ROOT);
                        int dot = path.lastIndexOf('.');
                        if (dot > 0 && path.length() - dot <= 6) ext = path.substring(dot);
                    } catch (Exception ignored) {}
                    android.util.Log.i("JammifyTV", "jamflix probe FALHOU origem=" + src.origin
                        + " host=" + host + " porta=" + port + " ext=" + ext
                        + " erro=" + (o == null ? "sem resposta" : o.optString("error")));
                    jamProbeCache.put(src.url, src);
                    cb.ok(false); return;
                }
                src.probed = true;
                src.durMs = (long) (o.optDouble("duration", 0) * 1000);
                boolean hasPt = false;
                StringBuilder langs = new StringBuilder();
                for (int i = 0; i < streams.length(); i++) {
                    JSONObject st = streams.optJSONObject(i);
                    if (st == null) continue;
                    if ("video".equals(st.optString("type"))) {
                        src.vcodec = st.optString("codec"); continue;
                    }
                    if (!"audio".equals(st.optString("type"))) continue;
                    src.audioTracks.add(new String[]{String.valueOf(st.optInt("index", -1)),
                        st.optString("lang"), st.optString("title"),
                        st.optString("codec").toUpperCase(Locale.ROOT)});
                    if (src.origAudioStream < 0) src.origAudioStream = st.optInt("index", -1);
                    String lang = st.optString("lang").toLowerCase(Locale.ROOT);
                    String title = st.optString("title").toLowerCase(Locale.ROOT);
                    if (langs.length() > 0) langs.append(",");
                    langs.append(lang.isEmpty() ? "?" : lang);
                    boolean pt = lang.equals("por") || lang.equals("pt")
                        || lang.equals("pob") || lang.startsWith("pt-")
                        || title.contains("portugu") || title.contains("brazil")
                        || title.contains("brasil") || title.contains("pt-br");
                    if (pt && !hasPt) {
                        hasPt = true;
                        src.audioStream = st.optInt("index", -1);
                        src.codec = st.optString("codec").toUpperCase(Locale.ROOT);
                        src.compatible = jamCodecCompatible(src.codec);
                        src.incompatible = !src.compatible;
                    }
                }
                src.langs = langs.toString();
                src.verified = hasPt;
                src.rejected = !hasPt;
                android.util.Log.i("JammifyTV", "jamflix probe origem=" + src.origin
                    + " ptBR=" + hasPt + " idiomas=[" + src.langs + "] codec="
                    + src.codec + " faixa=" + src.audioStream);
                jamProbeCache.put(src.url, src);
                cb.ok(hasPt);
            }
        });
    }
    String jamHeadersParam(JamSource src) {
        if (src.headers == null || src.headers.isEmpty()) return "";
        try {
            JSONObject o = new JSONObject();
            for (java.util.Map.Entry<String,String> e : src.headers.entrySet())
                o.put(e.getKey(), e.getValue());
            return "&headers=" + enc(o.toString());
        } catch (Exception e) { return ""; }
    }
    boolean jamCodecCompatible(String codec) {
        String c = codec == null ? "" : codec.toLowerCase(Locale.ROOT);
        if (c.equals("aac") || c.equals("mp3") || c.equals("opus")
                || c.equals("vorbis") || c.equals("flac")) return true;
        // AC3/EAC3/DTS/TrueHD: decoder FFmpeg por software embarcado
        // (v1.9.8) decodifica em qualquer aparelho, projetor incluso,
        // sem PC. So cai fora se a lib nativa nao carregar.
        if (c.equals("ac3") || c.equals("eac3") || c.equals("dts")
                || c.equals("truehd") || c.equals("ddp") || c.equals("dd5"))
            return ffmpegAudioOk() || deviceSupportsAudio(c);
        return deviceSupportsAudio(c);
    }
    java.util.Set<String> deviceAudioMimes = null;
    boolean deviceSupportsAudio(String codecLower) {
        String mime = codecLower.contains("eac3") || codecLower.contains("ddp")
                || codecLower.contains("dd+") ? "audio/eac3"
            : codecLower.contains("ac3") || codecLower.contains("dd5") ? "audio/ac3"
            : codecLower.contains("truehd") ? "audio/true-hd"
            : codecLower.contains("dts") ? "audio/vnd.dts"
            : "";
        if (mime.isEmpty()) return false;
        if (deviceAudioMimes == null) {
            deviceAudioMimes = new java.util.HashSet<>();
            try {
                android.media.MediaCodecList list = new android.media.MediaCodecList(
                    android.media.MediaCodecList.REGULAR_CODECS);
                for (android.media.MediaCodecInfo info : list.getCodecInfos()) {
                    if (info.isEncoder()) continue;
                    for (String t : info.getSupportedTypes())
                        deviceAudioMimes.add(t.toLowerCase(Locale.ROOT));
                }
            } catch (Exception ignored) {}
            android.util.Log.i("JammifyTV", "codecs audio aparelho: " + deviceAudioMimes);
        }
        if (deviceAudioMimes.contains(mime)) return true;
        if (mime.equals("audio/vnd.dts"))
            return deviceAudioMimes.contains("audio/vnd.dts.hd")
                || deviceAudioMimes.contains("audio/vnd.dts.hd;profile=ma");
        return false;
    }
    Boolean ffmpegOkCache = null;
    boolean ffmpegAudioOk() {
        if (ffmpegOkCache == null) {
            boolean ok = false;
            try {
                ok = androidx.media3.decoder.ffmpeg.FfmpegLibrary.isAvailable()
                    && androidx.media3.decoder.ffmpeg.FfmpegLibrary
                        .supportsFormat(androidx.media3.common.MimeTypes.AUDIO_AC3)
                    && androidx.media3.decoder.ffmpeg.FfmpegLibrary
                        .supportsFormat(androidx.media3.common.MimeTypes.AUDIO_E_AC3)
                    && androidx.media3.decoder.ffmpeg.FfmpegLibrary
                        .supportsFormat(androidx.media3.common.MimeTypes.AUDIO_DTS);
            } catch (Throwable ignored) {}
            ffmpegOkCache = ok;
            android.util.Log.i("JammifyTV", "decoder FFmpeg software disponivel=" + ok);
        }
        return ffmpegOkCache;
    }
    String deviceCodecSummary() {
        StringBuilder b = new StringBuilder("AAC/MP3/Opus");
        if (ffmpegAudioOk()) b.append(", AC3/EAC3/DTS/TrueHD (software, sem PC)");
        else {
            if (deviceSupportsAudio("ac3")) b.append(", AC3");
            if (deviceSupportsAudio("eac3")) b.append(", EAC3");
            if (deviceSupportsAudio("dts")) b.append(", DTS");
        }
        return b.toString();
    }
    void jamNoDubbed(final Item it) {
        hideLoading();
        FrameLayout fr = new FrameLayout(this);
        fr.setBackgroundColor(0xCC000000);
        LinearLayout modal = col();
        modal.setBackground(round(0xFF181818, 16));
        pad(modal, 44, 36, 44, 36);
        modal.addView(tv("Sem fonte em português brasileiro", 30, TXT, true));
        modal.addView(tv(PHONE
            ? "Nenhuma fonte dublada em português brasileiro para “"
                + (it == null ? "" : it.title) + "” agora (sem depender de PC). "
                + "Fontes em espanhol foram rejeitadas. Tente a opção "
                + "legendada (áudio original + legenda PT) ou outro título."
            : "Nenhuma fonte com áudio em português brasileiro "
                + "verificado para “" + (it == null ? "" : it.title) + "” agora. "
                + "Fontes rotuladas dubladas mas em espanhol/inglês foram rejeitadas, "
                + "então não vou tocar fingindo dublagem. Confira se o PC do "
                + "resolvedor está ligado (ele verifica o idioma) e tente outro título.",
            16, 0xFFDDDDDD, false), lpM(-1, -2, 0, 16, 0, 24));
        LinearLayout actions = row();
        TextView back = tv("← Voltar ao título", 17, Color.BLACK, true);
        pad(back, 34, 14, 34, 14); focusable(back, TXT, 8);
        back.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            closeOverlay(); if (jamItem != null) showJamDetail(jamItem);
        }});
        actions.addView(back);
        TextView home = tv("Lil Cine", 16, TXT, true);
        pad(home, 28, 14, 28, 14); focusable(home, CARD2, 8);
        home.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            closeOverlay(); showJamflix();
        }});
        actions.addView(home, lpM(-2, -2, 14, 0, 0, 0));
        modal.addView(actions);
        FrameLayout.LayoutParams mp = new FrameLayout.LayoutParams(PHONE ? -1 : s(1050), -2);
        if (PHONE) mp.setMargins(s(28), 0, s(28), 0);
        mp.gravity = Gravity.CENTER;
        fr.addView(modal, mp);
        overlayKind = "jamNoDub";
        showOverlay(fr);
        back.requestFocus();
    }
    void jamNoSource(final Item it) {
        FrameLayout fr = new FrameLayout(this);
        fr.setBackgroundColor(0xCC000000);
        LinearLayout modal = col();
        modal.setBackground(round(0xFF181818, 16));
        pad(modal, 44, 36, 44, 36);
        modal.addView(tv("Falta configurar a fonte", 30, TXT, true));
        modal.addView(tv("Para assistir filmes e séries, o Lil Cine usa a sua conta Real-Debrid " +
            "(igual ao Stremio/Nuvio): cole o seu token em Ajustes → Real-Debrid. " +
            "O token fica só neste aparelho e não vai embutido no app.\n\n" +
            "Sem token, os Clássicos grátis do Archive.org já tocam, e se você tiver Jellyfin " +
            "configurado, o que estiver na sua biblioteca aparece no detalhe do título.",
            16, 0xFFDDDDDD, false), lpM(-1, -2, 0, 16, 0, 24));
        LinearLayout actions = row();
        TextView go = tv("⚙ Ir para Ajustes", 17, Color.BLACK, true);
        pad(go, 34, 14, 34, 14); focusable(go, TXT, 8);
        go.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            closeOverlay(); go("settings");
        }});
        actions.addView(go);
        TextView close = tv("✕ Fechar", 16, TXT, true);
        pad(close, 28, 14, 28, 14); focusable(close, CARD2, 8);
        close.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { closeOverlay(); } });
        actions.addView(close, lpM(-2, -2, 14, 0, 0, 0));
        modal.addView(actions);
        FrameLayout.LayoutParams mp = new FrameLayout.LayoutParams(PHONE ? -1 : s(1050), -2);
        if (PHONE) mp.setMargins(s(28), 0, s(28), 0);
        mp.gravity = Gravity.CENTER;
        fr.addView(modal, mp);
        overlayKind = "jamNoSource";
        showOverlay(fr);
        go.requestFocus();
    }
    void jamSourcePicker() {
        hideLoading();
        FrameLayout fr = new FrameLayout(this);
        fr.setBackgroundColor(0xF2000000);
        LinearLayout modal = col();
        modal.setBackground(round(0xFF181818, 16));
        pad(modal, 40, 32, 40, 32);
        modal.addView(tv(jamLegendado ? "Fontes legendadas (áudio original + legenda PT)" : "Fontes em português brasileiro verificado", 28, TXT, true));
        modal.addView(tv(jamItem == null ? "" : jamItem.title +
            ("series".equals(jamItem.kind2) ? "  ·  T" + jamSeason + ":E" + jamEpisode : "") +
            "  ·  idioma conferido faixa a faixa  ·  [RD+] = já em cache", 15, MUT, false), lpM(-2, -2, 0, 8, 0, 4));
        modal.addView(tv(jamLegendado
            ? jamSources.size() + " fontes com áudio original · legenda PT ligada ao tocar"
            : jamProbeSummary() +
            (jamSources.size() == 1 ? "  ·  só 1 fonte dublada para este título nas fontes sondadas" : ""),
            15, 0xFF9BE29B, false), lpM(-2, -2, 0, 0, 0, 18));
        LinearLayout list = col();
        int n = Math.min(15, jamSources.size());
        View first = null;
        for (int i = 0; i < n; i++) {
            final int idx = i;
            JamSource src = jamSources.get(i);
            LinearLayout r = col();
            pad(r, 20, 12, 20, 12);
            focusable(r, 0xFF1F1F1F, 12);
            String badge = src.compatible ? "  ·  áudio " + src.codec + " (direto)"
                : src.incompatible ? "  ·  áudio " + src.codec
                    + " (sem decoder)"
                : "  ·  áudio a confirmar";
            r.addView(tv((i == 0 ? "★ " : "") + (jamLegendado
                ? "💬 Legendado  ·  " : src.verified
                ? "🇧🇷 PT-BR verificado  ·  " : "🇧🇷 Dublado  ·  ") + src.name + badge, 16, TXT, true));
            TextView d = tv(src.title.replace("\n", "  ·  "), 13, MUT, false);
            d.setMaxLines(2); d.setEllipsize(android.text.TextUtils.TruncateAt.END);
            r.addView(d, lpM(-1, -2, 0, 4, 0, 0));
            r.setLayoutParams(lpM(-1, -2, 0, 5, 0, 5));
            r.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { jamStartSource(idx); } });
            list.addView(r);
            if (first == null) first = r;
        }
        ScrollView sv = new ScrollView(this);
        sv.setClipChildren(true); sv.setClipToPadding(true);
        sv.addView(list, new ViewGroup.LayoutParams(-1, -2));
        modal.addView(sv, lp(-1, PHONE ? s(1050) : s(640)));
        FrameLayout.LayoutParams mp = new FrameLayout.LayoutParams(PHONE ? -1 : s(1400), -2);
        if (PHONE) mp.setMargins(s(24), 0, s(24), 0);
        mp.gravity = Gravity.CENTER;
        fr.addView(modal, mp);
        overlayKind = "jamSources";
        showOverlay(fr);
        if (first != null) first.requestFocus();
    }
    void jamArchivePlay(final Item it) {
        getJson("https://archive.org/metadata/" + it.id, new Cb<JSONObject>() {
            public void ok(JSONObject o) {
                JSONArray files = o == null ? null : o.optJSONArray("files");
                String best = null; long bestSize = Long.MAX_VALUE;
                if (files != null) for (int i = 0; i < files.length(); i++) {
                    JSONObject f = files.optJSONObject(i);
                    if (f == null) continue;
                    String name = f.optString("name");
                    if (!name.toLowerCase(Locale.ROOT).endsWith(".mp4")) continue;
                    long size = f.optLong("size", 0);
                    // prefere a versao leve (512kb) p/ wifi do projetor
                    int pref = name.contains("512kb") ? 0 : 1;
                    int bestPref = best != null && best.contains("512kb") ? 0 : 1;
                    if (best == null || pref < bestPref || (pref == bestPref && size > 0 && size < bestSize)) {
                        best = name; bestSize = size == 0 ? Long.MAX_VALUE : size;
                    }
                }
                if (best == null) { toast("Sem arquivo de vídeo neste clássico."); return; }
                JamSource src = new JamSource();
                src.name = "Archive.org";
                src.title = best;
                src.url = "https://archive.org/download/" + it.id + "/" + enc(best).replace("+", "%20");
                jamSources = new ArrayList<>(); jamSources.add(src);
                jamStartSource(0);
            }
        });
    }
    void jamJellyfinButton(final Item it, final LinearLayout actions) {
        final String base = prefs.getString("jelly_url", "").trim().replaceAll("/+$", "");
        final String key = prefs.getString("jelly_key", "").trim();
        if (base.isEmpty() || key.isEmpty() || "archive".equals(it.kind2)) return;
        String url = base + "/Items?Recursive=true&IncludeItemTypes=Movie,Series&SearchTerm=" +
            enc(it.title) + "&Fields=ProductionYear&api_key=" + enc(key);
        getJson(url, new Cb<JSONObject>() { public void ok(JSONObject o) {
            JSONArray items = o == null ? null : o.optJSONArray("Items");
            if (items == null || items.length() == 0) return;
            JSONObject match = items.optJSONObject(0);
            if (match == null) return;
            final String jellyId = match.optString("Id");
            if (jellyId.isEmpty()) return;
            TextView jb = tv("▶  Jellyfin (minha biblioteca)", 16, TXT, true);
            pad(jb, 28, 14, 28, 14);
            focusable(jb, 0xFF0B4F6C, 8);
            jb.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                jamItem = it; jamSeason = Math.max(1, it.seasonHint); jamEpisode = Math.max(1, it.episodeHint);
                jamPendingSeek = jamSavedPos(it, jamSeason, jamEpisode); jamTries = 0;
                JamSource src = new JamSource();
                src.name = "Jellyfin";
                src.title = it.title;
                src.url = base + "/Videos/" + jellyId + "/stream?static=true&api_key=" + enc(key);
                jamSources = new ArrayList<>(); jamSources.add(src);
                jamStartSource(0);
            }});
            actions.addView(jb, lpM(-2, -2, 14, 0, 0, 0));
        }});
    }

    // ---------- player de vídeo ----------
    long jamEffectivePos() {
        if (jamExternalPosOverride >= 0) return jamExternalPosOverride;
        return jamTranscoded ? jamPosOffset + Math.max(0, player.getCurrentPosition())
                             : Math.max(0, player.getCurrentPosition());
    }
    long jamEffectiveDur() {
        long d = player.getDuration();
        if (jamTranscoded && jamDurOverride > 0) return jamDurOverride;
        return d > 0 ? d : jamDurOverride;
    }
    void jamSeekTo(long targetMs) {
        long dur = jamEffectiveDur();
        if (dur > 0) targetMs = Math.max(0, Math.min(targetMs, dur - 5000));
        else targetMs = Math.max(0, targetMs);
        if (!jamTranscoded) { player.seekTo(targetMs); jamRefreshCtrl(); return; }
        // Stream transcodificado: seek reinicia o ffmpeg no ponto pedido.
        JamSource src = jamSourceIdx >= 0 && jamSourceIdx < jamSources.size()
            ? jamSources.get(jamSourceIdx) : null;
        if (src == null) return;
        showLoading();
        jamPlayTranscoded(src, targetMs);
    }
    void jamStartSource(final int idx) {
        if (jamSources == null || idx < 0 || idx >= jamSources.size()) return;
        if (nz(jamSources.get(idx).url).isEmpty()) {
            if (idx + 1 < jamSources.size()) { jamStartSource(idx + 1); return; }
            hideLoading(); toast("Nenhuma fonte com endereço válido para este título.");
            return;
        }
        jamSourceIdx = idx; jamAudioOverride = -1; jamSettingsOpen = false;
        final JamSource src = jamSources.get(idx);
        boolean exempt = jamLegendado || src.dubbedOnly
            || src.dubbed
            || (jamItem != null && ("archive".equals(jamItem.kind2)
            || "Jellyfin".equals(src.origin)));
        if (!src.verified && !exempt) {
            android.util.Log.i("JammifyTV", "jamflix fonte nao verificada barrada origem="
                + src.origin + " idiomas=[" + src.langs + "]");
            if (idx + 1 < jamSources.size()) { jamStartSource(idx + 1); return; }
            jamNoDubbed(jamItem); return;
        }
        final long resume = jamPendingSeek;
        boolean archive = jamItem != null && "archive".equals(jamItem.kind2);
        if (PHONE && src.incompatible && !archive) {
            // Sem PC pra converter: aviso honesto e proxima fonte.
            if (idx + 1 < jamSources.size()) {
                showLoading();
                jamStartSource(idx + 1);
            } else {
                hideLoading(); toast("Só achei fonte com áudio " + src.codec
                    + ", que este celular não decodifica. Tente o legendado ou outro título.");
                jamPlayerOpen = false;
                if (jamItem != null) showJamDetail(jamItem); else closeOverlay();
            }
            return;
        }
        // Direto sempre (TV e celular): AC3/EAC3/DTS decodifica por
        // software (FFmpeg embarcado), sem sonda e sem PC. Transcode
        // pelo resolvedor virou ultimo recurso se o direto falhar.
        jamPlayDirect(src, resume);
    }
    void jamPlayDirect(JamSource src, long resume) {
        if (externalPlayer()) { jamLaunchExternal(src, resume); return; }
        showLoading();
        jamTranscoded = false; jamPosOffset = 0; jamDurOverride = src.durMs;
        jamAudioChecked = false;
        nowKind = "jam"; nowItem = jamItem;
        curSource = "jamflix/direto/" + src.name;
        jamPendingSeek = resume;
        setSource(src.url, null, src.headers);
        player.prepare(); player.play();
        refreshPlayerBar();
        showJamPlayer();
        jamFetchSubtitles();
        android.util.Log.i("JammifyTV", "jamflix play "
            + (jamItem == null ? "?" : nz(jamItem.title))
            + " direto codec=" + src.codec + " fonte=" + src.name);
    }
    void jamPlayTranscoded(JamSource src, long startMs) {
        showLoading();
        String base = jamResolverBase();
        if (base.isEmpty()) { jamPlayDirect(src, startMs); return; }
        jamTranscoded = true; jamPosOffset = startMs;
        jamDurOverride = src.durMs; jamAudioChecked = false;
        nowKind = "jam"; nowItem = jamItem;
        curSource = "jamflix/transcode/" + src.name;
        jamPendingSeek = 0;
        String url = base + "/transcode?url=" + enc(src.url)
            + "&astream=" + (jamAudioOverride >= 0 ? jamAudioOverride
                : jamLegendado && src.origAudioStream >= 0 ? src.origAudioStream : src.audioStream)
            + "&start=" + (startMs / 1000)
            + "&vcodec=" + enc(src.vcodec == null ? "" : src.vcodec)
            + jamHeadersParam(src);
        setSource(url);
        player.prepare(); player.play();
        refreshPlayerBar();
        showJamPlayer();
        jamFetchSubtitles();
        android.util.Log.i("JammifyTV", "jamflix play "
            + (jamItem == null ? "?" : nz(jamItem.title))
            + " transcode faixa=" + src.audioStream + " codec=" + src.codec
            + " start=" + (startMs / 1000) + "s fonte=" + src.name);
    }
    // Depois do READY, confirma que existe faixa de audio selecionada e
    // suportada. Sem isso o filme tocava MUDO (AC3/DTS sem decoder).
    void jamCheckAudio() {
        if (jamAudioChecked || !nowKind.equals("jam")) return;
        jamAudioChecked = true;
        boolean hasAudio = false, selected = false;
        String selLang = "";
        StringBuilder log = new StringBuilder("jamflix faixas:");
        try {
            for (androidx.media3.common.Tracks.Group g : player.getCurrentTracks().getGroups()) {
                if (g.getType() != androidx.media3.common.C.TRACK_TYPE_AUDIO) continue;
                hasAudio = true;
                for (int i = 0; i < g.length; i++) {
                    androidx.media3.common.Format f = g.getTrackFormat(i);
                    boolean sel = g.isTrackSelected(i);
                    if (sel) { selected = true; selLang = f.language == null ? "" : f.language; }
                    log.append(" [").append(f.sampleMimeType).append(" lang=")
                       .append(f.language).append(" sel=").append(sel)
                       .append(" sup=").append(g.isTrackSupported(i)).append("]");
                }
            }
        } catch (Exception ignored) {}
        android.util.Log.i("JammifyTV", log.toString());
        // Ultima trava: faixa selecionada em espanhol/outro idioma
        // conhecido nunca toca como "dublado PT".
        String sl = selLang.toLowerCase(Locale.ROOT);
        boolean exempt2 = jamItem != null && "archive".equals(jamItem.kind2);
        if (!jamLegendado && !exempt2 && hasAudio && selected && !sl.isEmpty()
                && !sl.startsWith("pt") && !sl.equals("por") && !sl.equals("pob")
                && !sl.equals("und")) {
            showLoading();
            android.util.Log.i("JammifyTV", "jamflix idioma errado barrado lang=" + sl);
            jamOnError();
            return;
        }
        if (hasAudio && selected) return;
        // Mudo mesmo com decoder software: proxima fonte; PC so no fim.
        showLoading();
        jamOnError();
    }
    void jamOnError() {
        jamSaveProgress();
        JamSource cur = jamSourceIdx >= 0 && jamSourceIdx < jamSources.size()
            ? jamSources.get(jamSourceIdx) : null;
        if (prefs.getBoolean("set_auto_source", true)
                && jamTries < 4 && jamSourceIdx + 1 < jamSources.size()) {
            jamTries++;
            jamPendingSeek = jamEffectivePos();
            showLoading();
            jamStartSource(jamSourceIdx + 1);
        } else if (!PHONE && cur != null && !jamTranscoded && !cur.triedTranscode
                && !jamResolverBase().isEmpty()) {
            // Ultimo recurso: conversao pelo PC, se configurado.
            cur.triedTranscode = true;
            showLoading();
            android.util.Log.i("JammifyTV", "jamflix ultimo recurso via PC origem=" + cur.origin);
            jamPlayTranscoded(cur, jamEffectivePos());
            return;
        } else {
            hideLoading(); toast(jamLegendado ? "Não consegui tocar. Escolha outra fonte legendada." : "Não consegui tocar. Escolha outra fonte dublada PT.");
            jamPlayerOpen = false;
            if (!jamCands.isEmpty() || !jamSources.isEmpty()) jamExpandPicker();
            else if (jamItem != null) showJamDetail(jamItem);
            else closeOverlay();
        }
    }
    // Indicativo da fonte em uso (some junto com os controles).
    String jamSourceLabel() {
        JamSource src = jamSourceIdx >= 0 && jamSourceIdx < jamSources.size()
            ? jamSources.get(jamSourceIdx) : null;
        if (src == null) return "";
        String x = (src.name + " " + src.title).toLowerCase(Locale.ROOT);
        String q = x.contains("2160p") || x.contains("4k") ? "4K"
            : x.contains("1080p") ? "1080p" : x.contains("720p") ? "720p"
            : x.contains("480p") ? "480p" : "";
        String origin = src.origin.isEmpty() ? src.name : src.origin;
        if (origin.equals("Torrentio")) origin = "Torrentio/RD";
        StringBuilder b = new StringBuilder("Fonte: ").append(origin);
        if (!q.isEmpty()) b.append(" · ").append(q);
        if (jamLegendado) b.append(" · 💬 legendado PT");
        else if (src.verified) b.append(" · 🇧🇷 PT-BR verificado");
        else if (src.dubbedOnly) b.append(" · 🇧🇷 dublado");
        if (!src.codec.isEmpty()) b.append(" · áudio ").append(src.codec);
        b.append(jamTranscoded ? " · convertido pelo PC" : " · direto");
        return b.toString();
    }

    // ---------- players: internos (IPTV/Cinema/Compacto) e externos ----------
    // 0=IPTV 1=Cinema 2=Compacto 3=VLC 4=MX 5=Just 6=mpv 7=escolher app.
    // Internos: motor Media3 + FFmpeg (AC3/DTS), interfaces diferentes
    // estilo apps IPTV. Externos: Intent ACTION_VIEW com superset de
    // extras (title/position/subs/headers); retorno de posicao lido em
    // onActivityResult. libVLC embarcado foi avaliado: LGPL, mas
    // +21-27 MB por ABI (APK 5x maior) — externo entrega o mesmo motor
    // sem inchar; mpv embarcado contaminaria GPL-3.0 no app inteiro.
    int playerMode() {
        int m = prefs.getInt("set_player", 0);
        return m < 0 || m > 7 ? 0 : m;
    }
    boolean externalPlayer() { return playerMode() >= 3; }
    static final String[][] EXT_PLAYERS = {
        {"VLC", "org.videolan.vlc", "org.videolan.vlc.gui.video.VideoPlayerActivity"},
        {"MX Player", "com.mxtech.videoplayer.ad", "com.mxtech.videoplayer.ad.ActivityScreen"},
        {"MX Player Pro", "com.mxtech.videoplayer.pro", "com.mxtech.videoplayer.ActivityScreen"},
        {"Just Player", "com.brouken.player", "com.brouken.player.PlayerActivity"},
        {"mpv", "is.xyz.mpv", "is.xyz.mpv.MPVActivity"},
    };
    boolean pkgInstalled(String pkg) {
        try { getPackageManager().getPackageInfo(pkg, 0); return true; }
        catch (Exception e) { return false; }
    }
    String externalPlayersSummary() {
        StringBuilder b = new StringBuilder();
        for (String[] p : EXT_PLAYERS) {
            if (b.length() > 0) b.append("  ·  ");
            b.append(p[0]).append(pkgInstalled(p[1]) ? " ✓ instalado" : " — não instalado");
        }
        b.append(". Se o escolhido não estiver instalado, o app avisa e oferece instalar; "
            + "sem player externo, os internos IPTV/Cinema/Compacto tocam tudo.");
        return b.toString();
    }
    String jamBestSubUrl() {
        for (String lang : new String[]{"pob", "por", "eng"})
            for (String[] u : subUrls)
                if (lang.equals(u[0]) && u[1] != null && !u[1].isEmpty()) return u[1];
        return "";
    }
    void launchExternal(String url, String title, long posMs, String subUrl,
                        java.util.Map<String,String> headers, String kind) {
        if (url == null || url.isEmpty()) { toast("Fonte sem endereço."); return; }
        int mode = playerMode();
        player.pause();
        hideLoading();
        extKind = kind; extStartedAt = System.currentTimeMillis();
        extStartPos = Math.max(0, posMs);
        String lowU = url.toLowerCase(Locale.ROOT);
        boolean hls = lowU.contains(".m3u8") || lowU.contains("/m3u8/")
            || lowU.contains("master.txt");
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(Uri.parse(url), hls ? "application/x-mpegURL" : "video/*");
        i.putExtra("title", title == null ? "" : title);
        if (posMs > 0) {
            i.putExtra("position", (int) Math.min(posMs, Integer.MAX_VALUE));
            i.putExtra("from_start", false);
        }
        i.putExtra("return_result", true);
        if (subUrl != null && !subUrl.isEmpty()) {
            Uri su = Uri.parse(subUrl);
            i.putExtra("subs", new Uri[]{su});
            i.putExtra("subs.enable", new Uri[]{su});
            i.putExtra("subs.name", new String[]{"Português"});
            i.putExtra("subs.filename", new String[]{"legenda.srt"});
            i.putExtra("subtitles_location", subUrl);
        }
        if (headers != null && !headers.isEmpty()) {
            java.util.List<String> hs = new ArrayList<>();
            for (Map.Entry<String,String> e : headers.entrySet()) {
                hs.add(e.getKey()); hs.add(e.getValue());
            }
            i.putExtra("headers", hs.toArray(new String[0]));
            // VLC/mpv leem opcoes nomeadas; MX le o array "headers".
            for (Map.Entry<String,String> e : headers.entrySet()) {
                if (e.getKey().equalsIgnoreCase("Referer"))
                    i.putExtra("http-referrer", e.getValue());
                else if (e.getKey().equalsIgnoreCase("User-Agent"))
                    i.putExtra("http-user-agent", e.getValue());
            }
        }
        try {
            if (mode == 7) {
                startActivityForResult(Intent.createChooser(i, "Abrir com"), 7701);
                toast("Abrindo em player externo…");
                return;
            }
            int idx = mode == 3 ? 0 : mode == 4 ? 1 : mode == 5 ? 3 : 4;
            String[] pl = EXT_PLAYERS[idx];
            if (mode == 4 && !pkgInstalled(pl[1]) && pkgInstalled(EXT_PLAYERS[2][1]))
                pl = EXT_PLAYERS[2];
            if (!pkgInstalled(pl[1])) {
                final String[] fpl = pl;
                new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
                    .setTitle(pl[0] + " não está instalado")
                    .setMessage("Instale o " + pl[0] + " para usar como player externo, "
                        + "ou troque o player em Ajustes → Player de vídeo.")
                    .setPositiveButton("Instalar", new android.content.DialogInterface.OnClickListener() {
                        public void onClick(android.content.DialogInterface d, int w) {
                            try {
                                startActivity(new Intent(Intent.ACTION_VIEW,
                                    Uri.parse("market://details?id=" + fpl[1])));
                            } catch (Exception e) {
                                try { startActivity(new Intent(Intent.ACTION_VIEW,
                                    Uri.parse("https://play.google.com/store/apps/details?id=" + fpl[1]))); }
                                catch (Exception ignored) {}
                            }
                        }})
                    .setNegativeButton("Agora não", null).show();
                return;
            }
            i.setPackage(pl[1]);
            try { i.setClassName(pl[1], pl[2]); } catch (Exception ignored) {}
            startActivityForResult(i, 7701);
            toast("Abrindo no " + pl[0] + "…");
        } catch (Exception e) {
            android.util.Log.e("JammifyTV", "player externo falhou", e);
            toast("Não consegui abrir o player externo. Troque em Ajustes → Player.");
        }
    }
    @Override protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (req != 7701) return;
        long pos = -1, dur = extDurMs;
        if (data != null) {
            if (data.hasExtra("extra_position")) pos = data.getLongExtra("extra_position", -1);
            else if (data.hasExtra("position")) pos = data.getIntExtra("position", -1);
            if (data.hasExtra("extra_duration")) dur = data.getLongExtra("extra_duration", dur);
            else if (data.hasExtra("duration")) dur = data.getIntExtra("duration", (int) dur);
        }
        if (pos < 0 && result == RESULT_OK && dur > 0) pos = dur; // terminou
        if (pos < 0) { // sem retorno: estima pelo tempo decorrido
            long elapsed = System.currentTimeMillis() - extStartedAt;
            pos = extStartPos + Math.max(0, elapsed);
            if (dur > 0) pos = Math.min(pos, dur);
        }
        android.util.Log.i("JammifyTV", "player externo voltou kind=" + extKind
            + " pos=" + pos + " dur=" + dur + " result=" + result);
        if ("jam".equals(extKind) && jamItem != null) {
            nowKind = "jam"; nowItem = jamItem;
            jamExternalPosOverride = pos;
            if (dur > 0) jamDurOverride = dur;
            jamSaveProgress();
            jamExternalPosOverride = -1;
            jamPlayerOpen = false;
            showJamDetail(jamItem);
        } else if ("tv".equals(extKind)) {
            showTv();
        }
        extKind = "";
    }
    void jamLaunchExternal(final JamSource src, final long resume) {
        nowKind = "jam"; nowItem = jamItem;
        jamTranscoded = false; jamPosOffset = 0; jamDurOverride = src.durMs;
        extDurMs = src.durMs;
        curSource = "jamflix/externo/" + src.name;
        String title = jamItem == null ? src.title
            : jamItem.title + ("series".equals(jamItem.kind2)
                ? " T" + jamSeason + ":E" + jamEpisode : "");
        final String ftitle = title;
        // Legenda: busca antes de abrir (legendado precisa dela no VLC/MX).
        if (jamLegendado && subUrls.isEmpty()
                && jamItem != null && !"archive".equals(jamItem.kind2)) {
            showLoading();
            jamFetchSubtitles();
            ui.postDelayed(new Runnable() { public void run() {
                launchExternal(src.url, ftitle, resume, jamBestSubUrl(), src.headers, "jam");
            }}, 3500);
        } else {
            jamFetchSubtitles();
            launchExternal(src.url, ftitle, resume, jamBestSubUrl(), src.headers, "jam");
        }
    }
    void showJamPlayer() {
        jamPlayerOpen = true;
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        overlayKind = "jamPlayer";
        FrameLayout fr = new FrameLayout(this);
        jamPlayerRoot = fr; jamSettingsOpen = false; jamSettingsPanel = null;
        jamSpeed = prefs.getFloat("jam_speed", 1f);
        try { player.setPlaybackSpeed(jamSpeed); } catch (Exception ignored) {}
        fr.setBackgroundColor(Color.BLACK);
        android.view.SurfaceView pv = new android.view.SurfaceView(this);
        player.setVideoSurfaceView(pv);
        fr.addView(pv, new FrameLayout.LayoutParams(-1, -1));
        jamSubView = tv("", 24, TXT, true);
        jamSubView.setGravity(Gravity.CENTER);
        jamSubView.setShadowLayer(6, 2, 2, Color.BLACK);
        pad(jamSubView, 30, 10, 30, 10);
        FrameLayout.LayoutParams sp = new FrameLayout.LayoutParams(PHONE ? -1 : s(1500), -2);
        if (PHONE) sp.setMargins(s(24), 0, s(24), s(30));
        sp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        fr.addView(jamSubView, sp);
        jamApplySubStyle();
        // Estilos de player interno: 0=IPTV (dock solido + barra de
        // info no topo, igual apps IPTV), 1=Cinema (minimalista),
        // 2=Compacto (so o essencial embaixo).
        final int pStyle = externalPlayer() ? 0 : playerMode();
        if (pStyle == 0) {
            LinearLayout topBar = row();
            topBar.setGravity(Gravity.CENTER_VERTICAL);
            topBar.setBackgroundColor(0xCC0A0A0A);
            pad(topBar, 48, 22, 48, 22);
            TextView tb1 = tv("▶  LIL CINE · IPTV", 18, GREEN, true);
            topBar.addView(tb1, lpM(0, -2, 0, 0, 24, 0));
            ((LinearLayout.LayoutParams) tb1.getLayoutParams()).weight = 1;
            topBar.addView(tv(jamSourceLabel(), 15, MUT, false));
            FrameLayout.LayoutParams tp = new FrameLayout.LayoutParams(-1, -2);
            tp.gravity = Gravity.TOP;
            fr.addView(topBar, tp);
        }
        jamControls = col();
        jamControls.setBackground(pStyle == 0
            ? roundStroke(0xF20A0F0C, 0, 0xFF1E3A28, 2)
            : grad(0x00000000, 0xE6000000, 0));
        if (PHONE) pad(jamControls, 36, pStyle == 2 ? 18 : 48, 36, pStyle == 2 ? 20 : 36);
        else pad(jamControls, 84, pStyle == 0 ? 34 : pStyle == 2 ? 20 : 60,
                 84, pStyle == 2 ? 22 : 40);
        jamCtrlTitle = tv(pStyle == 0
            ? (jamItem == null ? "" : jamItem.title +
                ("series".equals(jamItem.kind2) ? "  ·  T" + jamSeason + ":E" + jamEpisode : ""))
            : "LIL CINE\n" + (jamItem == null ? "" : jamItem.title +
                ("series".equals(jamItem.kind2) ? "  ·  T" + jamSeason + ":E" + jamEpisode : ""))
                + "  ·  🇧🇷 PT-BR", pStyle == 0 ? 30 : 26, TXT, true);
        if (pStyle != 2) jamControls.addView(jamCtrlTitle);
        jamSourceView = tv("●  " + jamSourceLabel(), 15, 0xFFB7E4C7, true);
        if (pStyle == 1) jamControls.addView(jamSourceView, lpM(-2, -2, 0, 4, 0, 0));
        jamSeek = new SeekBar(this);
        jamSeek.setFocusable(true);
        jamSeek.setKeyProgressIncrement(30);
        jamSeek.setBackground(roundStroke(CARD2, 12, MUT, 2));
        jamSeek.setOnFocusChangeListener(new View.OnFocusChangeListener() {
            public void onFocusChange(View v, boolean f) {
                v.setBackground(f ? roundStroke(0xFF2E2E2E, 12, Color.WHITE, 5)
                                  : roundStroke(CARD2, 12, MUT, 2));
                if (f) jamLastCtrlFocus = v;
            }
        });
        jamSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar sb, final int p, boolean user) {
                if (!user) return;
                if (jamCtrlTime != null)
                    jamCtrlTime.setText("Ir para " + fmtTime(p * 1000L) + "  /  "
                        + fmtTime(Math.max(jamEffectiveDur(), 0)));
                ui.removeCallbacks(jamSeekCommit);
                jamSeekTarget = p * 1000L;
                ui.postDelayed(jamSeekCommit, 900);
            }
            public void onStartTrackingTouch(SeekBar sb) {}
            public void onStopTrackingTouch(SeekBar sb) {}
        });
        jamControls.addView(jamSeek, lpM(-1, s(44), 0, 18, 0, 12));
        LinearLayout rowBtns = row();
        rowBtns.setGravity(Gravity.LEFT);
        rowBtns.addView(ctrlBtn("← Voltar", 19, TXT, new View.OnClickListener() {
            public void onClick(View v) { jamExitPlayer(); }
        }));
        rowBtns.addView(ctrlBtn("⏪ 10s", 20, TXT, new View.OnClickListener() {
            public void onClick(View v) { jamSeekTo(jamEffectivePos() - 10000); jamShowControls(); }
        }), lpM(-2, -2, 18, 0, 0, 0));
        jamPlayBtn = (TextView) ctrlBtn(player.isPlaying() ? "❚❚" : "▶", 26, Color.BLACK, TXT,
            new View.OnClickListener() { public void onClick(View v) { togglePlay(); jamRefreshCtrl(); jamShowControls(); } });
        rowBtns.addView(jamPlayBtn, lpM(s(110), s(84), 18, 0, 18, 0));
        rowBtns.addView(ctrlBtn("10s ⏩", 20, TXT, new View.OnClickListener() {
            public void onClick(View v) { jamSeekTo(jamEffectivePos() + 10000); jamShowControls(); }
        }));
        jamControls.addView(PHONE ? hRow(rowBtns) : rowBtns,
            PHONE ? lpM(-1, -2, 0, 0, 0, 0) : lpM(-2, -2, 0, 0, 0, 0));
        // Segunda fileira: player de verdade (audio, legendas,
        // velocidade, proximo episodio, fontes).
        LinearLayout row2 = row();
        row2.setGravity(Gravity.LEFT);
        row2.setLayoutParams(lpM(-2, -2, 0, 10, 0, 0));
        row2.addView(ctrlBtn("🎧  Áudio", 18, TXT, new View.OnClickListener() {
            public void onClick(View v) { jamOpenSettings("audio"); }
        }));
        jamSubBtn = (TextView) ctrlBtn("💬  Legendas", 18, TXT,
            new View.OnClickListener() {
            public void onClick(View v) { jamOpenSettings("subs"); }
        });
        row2.addView(jamSubBtn, lpM(-2, -2, 18, 0, 0, 0));
        jamSpeedBtn = (TextView) ctrlBtn("Velocidade " + jamSpeedLabel(), 18, TXT,
            new View.OnClickListener() {
            public void onClick(View v) { jamOpenSettings("speed"); }
        });
        row2.addView(jamSpeedBtn, lpM(-2, -2, 18, 0, 0, 0));
        if (jamItem != null && "series".equals(jamItem.kind2)) {
            row2.addView(ctrlBtn("⏭  Próximo episódio", 18, TXT,
                new View.OnClickListener() {
                public void onClick(View v) { jamNextEpisode(); }
            }), lpM(-2, -2, 18, 0, 0, 0));
        }
        row2.addView(ctrlBtn("Fontes", 18, TXT, new View.OnClickListener() {
            public void onClick(View v) {
                jamSaveProgress(); jamPendingSeek = jamEffectivePos();
                jamPlayerOpen = false; player.pause(); jamExpandPicker();
            }
        }), lpM(-2, -2, 18, 0, 0, 0));
        if (PHONE) {
            row2.addView(ctrlBtn("⛶  Girar", 18, TXT, new View.OnClickListener() {
                public void onClick(View v) { toggleOrientation(); jamShowControls(); }
            }), lpM(-2, -2, 18, 0, 0, 0));
            jamControls.addView(hRow(row2), lpM(-1, -2, 0, 10, 0, 0));
        } else jamControls.addView(row2);
        jamCtrlTime = tv("", 17, MUT, false);
        jamCtrlTime.setGravity(Gravity.LEFT);
        jamControls.addView(jamCtrlTime, lpM(-1, -2, 0, 12, 0, 0));
        TextView hint = tv(PHONE
            ? "1 toque mostra/esconde  ·  2 toques fecha  ·  arraste a barra pra buscar"
            : "1 clique (OK na barra de progresso ou toque) mostra/esconde  ·  2 cliques fecha o player  ·  OK no ▶ pausa/toca  ·  ◀ ▶ ±10s  ·  VOLTAR volta pro título",
            14, MUT, false);
        hint.setGravity(Gravity.LEFT);
        if (pStyle != 2) jamControls.addView(hint, lpM(-1, -2, 0, 6, 0, 0));
        FrameLayout.LayoutParams cp = new FrameLayout.LayoutParams(-1, -2);
        cp.gravity = Gravity.BOTTOM;
        fr.addView(jamControls, cp);
        showOverlay(fr);
        jamLastCtrlFocus = jamPlayBtn;
        jamPlayBtn.requestFocus();
        jamShowControls();
        ui.removeCallbacks(jamSubTick);
        ui.post(jamSubTick);
    }
    long jamSeekTarget = -1;
    long jamLastGestureAt = 0;
    // Gesto pedido: 1 clique some/mostra as funcoes, 2 cliques fecha
    // o player. No controle, o "clique" e OK com os controles
    // escondidos ou OK na barra de progresso (OK nos botoes continua
    // ativando o botao, ex.: play/pause) ou toque na tela do filme.
    void jamToggleControls() {
        if (jamControls == null) return;
        if (jamControls.getVisibility() == View.VISIBLE) {
            ui.removeCallbacks(jamHideCtrl);
            jamControls.setVisibility(View.INVISIBLE);
        } else jamShowControls();
    }
    void jamGestureClick() {
        long now = System.currentTimeMillis();
        if (now - jamLastGestureAt < 500) {
            jamLastGestureAt = 0;
            jamExitPlayer();
            return;
        }
        jamLastGestureAt = now;
        jamToggleControls();
    }
    final Runnable jamSeekCommit = new Runnable() { public void run() {
        if (jamSeekTarget >= 0) { long t = jamSeekTarget; jamSeekTarget = -1; jamSeekTo(t); }
    }};
    final Runnable jamHideCtrl = new Runnable() { public void run() {
        if (jamPlayerOpen && !jamSettingsOpen && jamControls != null && player.isPlaying())
            jamControls.setVisibility(View.INVISIBLE);
    }};
    void jamShowControls() {
        if (jamControls == null) return;
        boolean wasHidden = jamControls.getVisibility() != View.VISIBLE;
        jamControls.setVisibility(View.VISIBLE);
        ui.removeCallbacks(jamHideCtrl);
        int hideIdx = prefs.getInt("set_ctrl_hide", 1);
        int hideSec = hideIdx == 0 ? 3 : hideIdx == 2 ? 8 : hideIdx == 3 ? 0 : 5;
        if (hideSec > 0) ui.postDelayed(jamHideCtrl, hideSec * 1000L);
        jamRefreshCtrl();
        if (wasHidden) {
            View f = jamLastCtrlFocus != null && jamLastCtrlFocus.isAttachedToWindow()
                ? jamLastCtrlFocus : jamPlayBtn;
            if (f != null) f.requestFocus();
        }
    }
    void jamRefreshCtrl() {
        if (jamSourceView != null) {
            String lbl = jamSourceLabel();
            if (!lbl.equals(jamSourceView.getText().toString())) jamSourceView.setText(lbl);
        }
        if (!jamPlayerOpen || jamSeek == null) return;
        long dur = jamEffectiveDur(), pos = jamEffectivePos();
        if (dur > 0 && jamSeekTarget < 0) {
            jamSeek.setMax((int) (dur / 1000));
            jamSeek.setProgress((int) (pos / 1000));
        }
        if (jamCtrlTime != null && jamSeekTarget < 0)
            jamCtrlTime.setText(fmtTime(pos) + " / " + fmtTime(Math.max(dur, 0)));
        if (jamPlayBtn != null)
            jamPlayBtn.setText(player.isPlaying() ? "❚❚" : "▶");
    }
    final Runnable jamSubTick = new Runnable() { public void run() {
        if (!jamPlayerOpen) return;
        jamRefreshCtrl();
        if (jamSubView != null) {
            String line = "";
            if (subMode != 2 && !subTimes.isEmpty()) {
                long pos = jamEffectivePos() + subOffset;
                for (int i = 0; i < subTimes.size(); i++) {
                    long[] t = subTimes.get(i);
                    if (pos >= t[0] && pos <= t[1]) { line = subTexts.get(i); break; }
                    if (t[0] > pos) break;
                }
            }
            if (!line.equals(jamSubView.getText().toString())) jamSubView.setText(line);
        }
        ui.postDelayed(this, 250);
    }};

    // ---------- player de verdade: audio, legendas, velocidade ----------
    String jamSpeedLabel() {
        return jamSpeed == 1f ? "1x" : String.valueOf(jamSpeed).replace(".0", "") + "x";
    }
    String jamLangName(String lang) {
        String l = lang == null ? "" : lang.toLowerCase(Locale.ROOT);
        if (l.startsWith("pt") || l.equals("por") || l.equals("pob")) return "Português (BR)";
        if (l.startsWith("en") || l.equals("eng")) return "Inglês";
        if (l.startsWith("es") || l.equals("spa")) return "Espanhol";
        if (l.startsWith("ja") || l.equals("jpn")) return "Japonês";
        if (l.startsWith("ko") || l.equals("kor")) return "Coreano";
        if (l.startsWith("fr") || l.equals("fra") || l.equals("fre")) return "Francês";
        if (l.startsWith("de") || l.equals("deu") || l.equals("ger")) return "Alemão";
        if (l.startsWith("it") || l.equals("ita")) return "Italiano";
        if (l.isEmpty() || l.equals("und")) return "Idioma não informado";
        return lang.toUpperCase(Locale.ROOT);
    }
    void jamApplySubStyle() {
        if (jamSubView == null) return;
        float size = prefs.getFloat("sub_size", 24f);
        jamSubView.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, size * S * 1.9f);
        jamSubView.setTextColor(prefs.getInt("sub_color", TXT));
        int bg = prefs.getInt("sub_bg", 0);
        jamSubView.setBackground(bg == 1 ? round(0xCC000000, 10)
            : bg == 2 ? round(0x66000000, 10) : null);
        FrameLayout.LayoutParams sp =
            (FrameLayout.LayoutParams) jamSubView.getLayoutParams();
        if (sp != null) {
            int pos = prefs.getInt("sub_pos", 0); // 0 baixo 1 medio 2 alto
            sp.bottomMargin = s(pos == 2 ? 520 : pos == 1 ? 340 : 230);
            jamSubView.setLayoutParams(sp);
        }
    }
    View jamSettingRow(String label, boolean selected, View.OnClickListener click) {
        TextView v = tv((selected ? "●  " : "○  ") + label, 17,
            selected ? GREEN : TXT, true);
        pad(v, 22, 14, 22, 14);
        focusable(v, selected ? 0xFF14301D : CARD, 12);
        v.setLayoutParams(lpM(-1, -2, 0, 5, 0, 5));
        v.setOnClickListener(click);
        return v;
    }
    View jamSettingHead(String t) {
        TextView v = tv(t, 20, TXT, true);
        v.setLayoutParams(lpM(-2, -2, 0, 22, 0, 8));
        return v;
    }
    void jamCloseSettings() {
        jamSettingsOpen = false;
        if (jamSettingsPanel != null && jamPlayerRoot != null)
            jamPlayerRoot.removeView(jamSettingsPanel);
        jamSettingsPanel = null;
        jamShowControls();
        if (jamLastCtrlFocus != null && jamLastCtrlFocus.isAttachedToWindow())
            jamLastCtrlFocus.requestFocus();
        else if (jamPlayBtn != null) jamPlayBtn.requestFocus();
    }
    void jamOpenSettings(final String section) {
        if (jamPlayerRoot == null) return;
        jamShowControls();
        ui.removeCallbacks(jamHideCtrl);
        if (jamSettingsPanel != null) jamPlayerRoot.removeView(jamSettingsPanel);
        jamSettingsOpen = true;
        LinearLayout panel = col();
        panel.setBackground(grad(0xF21C1C1C, 0xF20A0A0A, 0));
        pad(panel, 36, 30, 36, 36);
        panel.addView(tv("⚙  Player", 26, TXT, true));
        panel.addView(tv(jamSourceLabel(), 14, 0xFFB7E4C7, false),
            lpM(-2, -2, 0, 6, 0, 4));
        final LinearLayout body = col();
        ScrollView sv = new ScrollView(this);
        sv.setClipChildren(true); sv.setClipToPadding(true);
        sv.setVerticalScrollBarEnabled(false);
        sv.addView(body, new ViewGroup.LayoutParams(-1, -2));
        panel.addView(sv, lp(-1, 0));
        ((LinearLayout.LayoutParams) sv.getLayoutParams()).weight = 1;
        TextView close = tv("✕  Fechar (Voltar)", 16, TXT, true);
        pad(close, 24, 13, 24, 13); focusable(close, CARD2, 10);
        close.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { jamCloseSettings(); }
        });
        panel.addView(close, lpM(-1, -2, 0, 16, 0, 0));
        FrameLayout.LayoutParams pp = new FrameLayout.LayoutParams(
            PHONE ? Math.min(s(700), getResources().getDisplayMetrics().widthPixels) : s(640), -1);
        pp.gravity = Gravity.RIGHT;
        jamPlayerRoot.addView(panel, pp);
        jamSettingsPanel = panel;
        jamFillSettings(body, section);
        View first = firstFocusable(body);
        if (first != null) first.requestFocus(); else close.requestFocus();
    }
    void jamFillSettings(final LinearLayout body, final String section) {
        body.removeAllViews();
        // ----- AUDIO -----
        body.addView(jamSettingHead("🎧  Faixa de áudio"));
        final JamSource src = jamSourceIdx >= 0 && jamSourceIdx < jamSources.size()
            ? jamSources.get(jamSourceIdx) : null;
        if (jamTranscoded || (src != null && !src.audioTracks.isEmpty())) {
            if (src == null || src.audioTracks.isEmpty()) {
                body.addView(tv("Faixas indisponíveis nesta fonte.", 15, MUT, false));
            } else {
                int curStream = jamAudioOverride >= 0 ? jamAudioOverride
                    : jamLegendado && src.origAudioStream >= 0
                        ? src.origAudioStream : src.audioStream;
                for (final String[] tr : src.audioTracks) {
                    final int idx = Integer.parseInt(tr[0]);
                    String label = jamLangName(tr[1])
                        + (tr[2] == null || tr[2].isEmpty() ? "" : " · " + tr[2])
                        + "  ·  " + tr[3]
                        + (jamCodecCompatible(tr[3]) ? " (direto)" : " (sem decoder)");
                    body.addView(jamSettingRow(label, idx == curStream,
                        new View.OnClickListener() {
                        public void onClick(View v) { jamSelectAudioProbe(src, idx, tr); }
                    }));
                }
            }
        } else {
            // Direto: faixas reais do ExoPlayer
            boolean any = false;
            try {
                for (final androidx.media3.common.Tracks.Group g
                        : player.getCurrentTracks().getGroups()) {
                    if (g.getType() != androidx.media3.common.C.TRACK_TYPE_AUDIO) continue;
                    for (int i = 0; i < g.length; i++) {
                        any = true;
                        final int ti = i;
                        androidx.media3.common.Format f = g.getTrackFormat(i);
                        String label = jamLangName(f.language)
                            + (f.label == null || f.label.isEmpty() ? "" : " · " + f.label)
                            + "  ·  " + (f.sampleMimeType == null ? "" : f.sampleMimeType)
                            + (f.channelCount > 0 ? "  ·  " + f.channelCount + " canais" : "")
                            + (g.isTrackSupported(i) ? "" : "  ·  sem decoder");
                        body.addView(jamSettingRow(label, g.isTrackSelected(i),
                            new View.OnClickListener() {
                            public void onClick(View v) { jamSelectAudioDirect(g, ti); }
                        }));
                    }
                }
            } catch (Exception ignored) {}
            if (!any) {
                body.addView(tv(src != null && !jamResolverBase().isEmpty()
                    ? "Sondando faixas…" : "Faixas indisponíveis nesta fonte.",
                    15, MUT, false));
                if (src != null && !jamResolverBase().isEmpty() && !src.probed) {
                    jamProbe(src, new Cb<Boolean>() { public void ok(Boolean b) {
                        if (jamSettingsOpen) jamOpenSettings(section);
                    }});
                }
            }
        }
        // ----- LEGENDAS -----
        body.addView(jamSettingHead("💬  Legendas"));
        body.addView(jamSettingRow("Desligadas", subMode == 2,
            new View.OnClickListener() { public void onClick(View v) {
                subMode = 2; if (jamSubView != null) jamSubView.setText("");
                jamOpenSettings(section);
            }}));
        body.addView(jamSettingRow("Português (externa)", subMode == 0,
            new View.OnClickListener() { public void onClick(View v) {
                subMode = 0; jamLoadSub(true); jamOpenSettings(section);
            }}));
        body.addView(jamSettingRow("Inglês (externa)", subMode == 1,
            new View.OnClickListener() { public void onClick(View v) {
                subMode = 1; jamLoadSub(false); jamOpenSettings(section);
            }}));
        // faixas de legenda embutidas (direto)
        try {
            for (final androidx.media3.common.Tracks.Group g
                    : player.getCurrentTracks().getGroups()) {
                if (g.getType() != androidx.media3.common.C.TRACK_TYPE_TEXT) continue;
                for (int i = 0; i < g.length; i++) {
                    final int ti = i;
                    androidx.media3.common.Format f = g.getTrackFormat(i);
                    body.addView(jamSettingRow("Embutida: " + jamLangName(f.language)
                        + (f.label == null || f.label.isEmpty() ? "" : " · " + f.label),
                        g.isTrackSelected(i), new View.OnClickListener() {
                        public void onClick(View v) {
                            subMode = 2;
                            if (jamSubView != null) jamSubView.setText("");
                            try {
                                player.setTrackSelectionParameters(
                                    player.getTrackSelectionParameters().buildUpon()
                                    .setOverrideForType(new androidx.media3.common
                                        .TrackSelectionOverride(g.getMediaTrackGroup(), ti))
                                    .build());
                            } catch (Exception ignored) {}
                            toast("Legenda embutida ativada");
                            jamOpenSettings(section);
                        }
                    }));
                }
            }
        } catch (Exception ignored) {}
        body.addView(jamSettingHead("Configurar legenda"));
        final float[] sizes = {19f, 24f, 30f, 36f};
        final String[] sizeNames = {"Pequena", "Média", "Grande", "Extra grande"};
        int curSize = 1;
        for (int i = 0; i < sizes.length; i++)
            if (prefs.getFloat("sub_size", 24f) == sizes[i]) curSize = i;
        final int nextSize = (curSize + 1) % sizes.length;
        body.addView(jamSettingRow("Tamanho: " + sizeNames[curSize] + "  (OK muda)", false,
            new View.OnClickListener() { public void onClick(View v) {
                prefs.edit().putFloat("sub_size", sizes[nextSize]).apply();
                jamApplySubStyle(); jamOpenSettings(section);
            }}));
        final String[] bgNames = {"Sem fundo", "Fundo preto", "Fundo translúcido"};
        final int curBg = prefs.getInt("sub_bg", 0);
        body.addView(jamSettingRow("Fundo: " + bgNames[curBg % 3] + "  (OK muda)", false,
            new View.OnClickListener() { public void onClick(View v) {
                prefs.edit().putInt("sub_bg", (curBg + 1) % 3).apply();
                jamApplySubStyle(); jamOpenSettings(section);
            }}));
        final boolean yellow = prefs.getInt("sub_color", TXT) != TXT;
        body.addView(jamSettingRow("Cor: " + (yellow ? "Amarela" : "Branca") + "  (OK muda)",
            false, new View.OnClickListener() { public void onClick(View v) {
                prefs.edit().putInt("sub_color", yellow ? TXT : 0xFFFFEB3B).apply();
                jamApplySubStyle(); jamOpenSettings(section);
            }}));
        final String[] posNames = {"Baixa", "Média", "Alta"};
        final int curPos = prefs.getInt("sub_pos", 0);
        body.addView(jamSettingRow("Posição: " + posNames[curPos % 3] + "  (OK muda)", false,
            new View.OnClickListener() { public void onClick(View v) {
                prefs.edit().putInt("sub_pos", (curPos + 1) % 3).apply();
                jamApplySubStyle(); jamOpenSettings(section);
            }}));
        LinearLayout sync = row();
        TextView minus = tv("Sincronia −0,5s", 16, TXT, true);
        pad(minus, 20, 13, 20, 13); focusable(minus, CARD, 10);
        minus.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                subOffset -= 500;
                prefs.edit().putLong("sub_offset", subOffset).apply();
                toast("Legenda " + (subOffset / 1000f) + "s");
                jamOpenSettings(section);
            }});
        sync.addView(minus, lpM(0, -2, 0, 5, 8, 5));
        ((LinearLayout.LayoutParams) minus.getLayoutParams()).weight = 1;
        TextView plus = tv("Sincronia +0,5s", 16, TXT, true);
        pad(plus, 20, 13, 20, 13); focusable(plus, CARD, 10);
        plus.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                subOffset += 500;
                prefs.edit().putLong("sub_offset", subOffset).apply();
                toast("Legenda " + (subOffset / 1000f) + "s");
                jamOpenSettings(section);
            }});
        sync.addView(plus, lpM(0, -2, 8, 5, 0, 5));
        ((LinearLayout.LayoutParams) plus.getLayoutParams()).weight = 1;
        body.addView(sync);
        body.addView(tv("Sincronia atual: " + (subOffset / 1000f) + "s", 14, MUT, false),
            lpM(-2, -2, 4, 2, 0, 0));
        // ----- VELOCIDADE -----
        body.addView(jamSettingHead("⏩  Velocidade"));
        final float[] speeds = {0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f};
        for (final float sp : speeds) {
            body.addView(jamSettingRow(sp == 1f ? "Normal (1x)" : sp + "x",
                jamSpeed == sp, new View.OnClickListener() {
                public void onClick(View v) {
                    jamSpeed = sp;
                    prefs.edit().putFloat("jam_speed", sp).apply();
                    try { player.setPlaybackSpeed(sp); } catch (Exception ignored) {}
                    if (jamSpeedBtn != null)
                        jamSpeedBtn.setText("Velocidade " + jamSpeedLabel());
                    toast("Velocidade " + jamSpeedLabel());
                    jamOpenSettings(section);
                }
            }));
        }
    }
    void jamSelectAudioDirect(final androidx.media3.common.Tracks.Group g, final int ti) {
        if (!g.isTrackSupported(ti)) {
            // Codec sem decoder aqui (AC3/DTS): sonda e converte pelo PC
            // com a faixa equivalente.
            final JamSource src = jamSourceIdx >= 0 && jamSourceIdx < jamSources.size()
                ? jamSources.get(jamSourceIdx) : null;
            if (src == null || jamResolverBase().isEmpty()) {
                toast("Esta faixa não toca direto neste aparelho e o PC não está configurado.");
                return;
            }
            final String wantLang = g.getTrackFormat(ti).language;
            showLoading();
            jamProbe(src, new Cb<Boolean>() { public void ok(Boolean b) {
                int pick = -1;
                for (String[] tr : src.audioTracks)
                    if (tr[1] != null && tr[1].equalsIgnoreCase(
                            wantLang == null ? "" : wantLang)) {
                        pick = Integer.parseInt(tr[0]); break;
                    }
                if (pick < 0 && !src.audioTracks.isEmpty())
                    pick = Integer.parseInt(src.audioTracks.get(
                        Math.min(ti, src.audioTracks.size() - 1))[0]);
                jamAudioOverride = pick;
                jamCloseSettings();
                jamPlayTranscoded(src, jamEffectivePos());
            }});
            return;
        }
        try {
            player.setTrackSelectionParameters(player.getTrackSelectionParameters()
                .buildUpon().setOverrideForType(new androidx.media3.common
                    .TrackSelectionOverride(g.getMediaTrackGroup(), ti)).build());
            toast("Áudio: " + jamLangName(g.getTrackFormat(ti).language));
        } catch (Exception e) { toast("Não consegui trocar a faixa."); }
        jamCloseSettings();
    }
    void jamSelectAudioProbe(JamSource src, int streamIdx, String[] tr) {
        jamAudioOverride = streamIdx;
        toast("Áudio: " + jamLangName(tr[1]));
        jamCloseSettings();
        if (PHONE && !jamCodecCompatible(tr[3])) {
            toast("Esta faixa (" + tr[3] + ") não toca neste celular sem PC.");
            return;
        }
        if (jamTranscoded || !jamCodecCompatible(tr[3])) {
            // Reinicia o stream convertido no ponto atual, nova faixa.
            jamPlayTranscoded(src, jamEffectivePos());
        } else {
            // AAC direto mas tocando convertido: volta pro direto.
            jamPlayDirect(src, jamEffectivePos());
        }
    }
    void jamNextEpisode() {
        if (jamItem == null || !"series".equals(jamItem.kind2)) return;
        for (JamEp ep : jamEpisodes) {
            if (ep.season == jamSeason && ep.episode == jamEpisode + 1) {
                toast("Próximo episódio: T" + ep.season + ":E" + ep.episode + " " + ep.name);
                jamSaveProgress();
                jamPlay(jamItem, ep.season, ep.episode, 0, false);
                return;
            }
        }
        toast("Próximo episódio não encontrado no catálogo.");
    }
    void jamCycleSubs() {
        // Dublado: legenda comeca desligada; ciclo off -> PT -> EN.
        subMode = subMode == 2 ? 0 : subMode == 0 ? 1 : 2;
        if (jamSubBtn != null) jamSubBtn.setText("💬  Legendas");
        if (subMode != 2) jamLoadSub(subMode == 0);
        else if (jamSubView != null) jamSubView.setText("");
    }
    void jamFetchSubtitles() {
        if (jamItem != null && nz(jamItem.kind2).startsWith("pluto-")) return;
        subUrls.clear(); subTimes = new ArrayList<>(); subTexts = new ArrayList<>();
        int subDef = prefs.getInt("set_sub_default", 0);
        subMode = subDef == 1 ? 0 : subDef == 2 ? 2 : (jamLegendado ? 0 : 2); subOffset = prefs.getLong("sub_offset", 0);
        if (jamItem == null || "archive".equals(jamItem.kind2)) return;
        String id = "series".equals(jamItem.kind2)
            ? jamItem.id + ":" + jamSeason + ":" + jamEpisode : jamItem.id;
        getJson("https://opensubtitles-v3.strem.io/subtitles/" + jamItem.kind2 + "/" + id + ".json",
            new Cb<JSONObject>() { public void ok(JSONObject o) {
                JSONArray subs = o == null ? null : o.optJSONArray("subtitles");
                if (subs == null) return;
                String[] wanted = {"pob", "por", "eng"};
                for (String lang : wanted) {
                    for (int i = 0; i < subs.length(); i++) {
                        JSONObject s = subs.optJSONObject(i);
                        if (s != null && lang.equals(s.optString("lang"))) {
                            subUrls.add(new String[]{lang, s.optString("url"), s.optString("SubEncoding", "UTF-8")});
                            break;
                        }
                    }
                }
                android.util.Log.i("JammifyTV", "jamflix legendas=" + subUrls.size());
                if (jamLegendado && subMode == 0) jamLoadSub(true);
            }});
    }
    void jamLoadSub(final boolean pt) {
        String[] pick = null;
        for (String[] u : subUrls) {
            if (pt && (u[0].equals("pob") || u[0].equals("por"))) { pick = u; break; }
            if (!pt && u[0].equals("eng")) { pick = u; break; }
        }
        if (pick == null && pt) { // sem PT: cai pro EN avisando
            for (String[] u : subUrls) if (u[0].equals("eng")) { pick = u; break; }
            if (pick != null) toast("Sem legenda PT nesta fonte, usando EN");
        }
        if (pick == null) { if (jamSubView != null) jamSubView.setText(""); return; }
        final String[] fp = pick;
        net.execute(new Runnable() { public void run() {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(fp[1]).openConnection();
                c.setConnectTimeout(12000); c.setReadTimeout(20000);
                c.setRequestProperty("User-Agent", "Mozilla/5.0 JammifyTV/1.0");
                byte[] data = readAll(c.getInputStream());
                String charset = fp[2] != null && fp[2].toUpperCase(Locale.ROOT).contains("1252")
                    ? "windows-1252" : "UTF-8";
                final String srt = new String(data, charset);
                ui.post(new Runnable() { public void run() { parseSrt(srt); } });
            } catch (Exception e) {
                android.util.Log.e("JammifyTV", "legenda falhou " + e.getMessage());
            }
        }});
    }
    void parseSrt(String srt) {
        List<long[]> times = new ArrayList<>();
        List<String> texts = new ArrayList<>();
        java.util.regex.Matcher m = java.util.regex.Pattern.compile(
            "(\\d+):(\\d+):(\\d+)[,.](\\d+)\\s*-->\\s*(\\d+):(\\d+):(\\d+)[,.](\\d+)\\s*\\n([\\s\\S]*?)(?=\\n\\s*\\n|$)").matcher(srt);
        while (m.find()) {
            long start = ((Long.parseLong(m.group(1)) * 60 + Long.parseLong(m.group(2))) * 60
                + Long.parseLong(m.group(3))) * 1000 + Long.parseLong(m.group(4));
            long end = ((Long.parseLong(m.group(5)) * 60 + Long.parseLong(m.group(6))) * 60
                + Long.parseLong(m.group(7))) * 1000 + Long.parseLong(m.group(8));
            String text = m.group(9).replaceAll("<[^>]+>", "").replaceAll("\\{[^}]+\\}", "").trim();
            if (!text.isEmpty()) { times.add(new long[]{start, end}); texts.add(text); }
        }
        subTimes = times; subTexts = texts;
        android.util.Log.i("JammifyTV", "jamflix legenda linhas=" + times.size());
    }

    // ---------- continuar assistindo ----------
    JSONArray jamContinueArr() {
        try { return new JSONArray(prefs.getString("jam_continue", "[]")); }
        catch (Exception e) { return new JSONArray(); }
    }
    long jamSavedPos(Item it, int season, int episode) {
        if (it == null || nz(it.id).isEmpty()) return 0;
        JSONArray a = jamContinueArr();
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o != null && o.optString("id").equals(it.id)
                    && o.optInt("season") == season && o.optInt("episode") == episode)
                return o.optLong("pos", 0);
        }
        return 0;
    }
    List<Item> jamContinueItems() {
        List<Item> out = new ArrayList<>();
        JSONArray a = jamContinueArr();
        for (int i = 0; i < a.length() && out.size() < 15; i++) {
            JSONObject o = a.optJSONObject(i);
            if (o == null) continue;
            Item it = new Item();
            it.id = o.optString("id"); it.kind2 = o.optString("type");
            it.title = o.optString("title"); it.image = o.optString("image");
            it.backdrop = o.optString("backdrop");
            it.seasonHint = o.optInt("season"); it.episodeHint = o.optInt("episode");
            long pos = o.optLong("pos"), dur = o.optLong("dur");
            it.sub = ("series".equals(it.kind2) ? "T" + it.seasonHint + ":E" + it.episodeHint + " · " : "") +
                "faltam " + fmtTime(Math.max(0, dur - pos));
            it.extra = o.optString("extra"); it.extra2 = o.optString("extra2");
            out.add(it);
        }
        return out;
    }
    void jamSaveProgress() {
        if (jamItem == null || !nowKind.equals("jam")) return;
        long pos = jamEffectivePos(), dur = jamEffectiveDur();
        JSONArray old = jamContinueArr();
        JSONArray a = new JSONArray();
        boolean finished = dur > 0 && pos > dur * 0.95;
        if (pos > 60000 && !finished) {
            try {
                JSONObject o = new JSONObject();
                o.put("id", jamItem.id); o.put("type", jamItem.kind2);
                o.put("title", jamItem.title); o.put("image", jamItem.image);
                o.put("backdrop", jamItem.backdrop == null ? "" : jamItem.backdrop);
                o.put("season", jamSeason); o.put("episode", jamEpisode);
                o.put("pos", pos); o.put("dur", dur);
                o.put("extra", jamItem.extra == null ? "" : jamItem.extra);
                o.put("extra2", jamItem.extra2 == null ? "" : jamItem.extra2);
                a.put(o);
            } catch (Exception ignored) {}
        }
        for (int i = 0; i < old.length() && a.length() < 20; i++) {
            JSONObject o = old.optJSONObject(i);
            if (o == null) continue;
            if (o.optString("id").equals(jamItem.id)
                    && o.optInt("season") == jamSeason && o.optInt("episode") == jamEpisode) continue;
            a.put(o);
        }
        prefs.edit().putString("jam_continue", a.toString()).apply();
        // Tempo assistido alimenta o gosto (peso pequeno por salvamento).
        if (taste != null && pos > 60000)
            taste.recordVideo(jamItem.id, jamItem.title, jamItem.extra,
                jamItem.kind2, finished ? 2.0 : 0.15);
    }
    void jamOnEnded() {
        jamSaveProgress(); // >95% sai do continuar
        if (prefs.getBoolean("set_auto_episode", true)
                && jamItem != null && "pluto-series".equals(jamItem.kind2)) {
            for (int i = 0; i < plutoEpOrder.size(); i++) {
                int[] cur = plutoEpOrder.get(i);
                if (cur[0] == jamSeason && cur[1] == jamEpisode
                        && i + 1 < plutoEpOrder.size()) {
                    int[] nxt = plutoEpOrder.get(i + 1);
                    toast("Próximo episódio: T" + nxt[0] + ":E" + nxt[1]);
                    plutoPlay(jamItem, nxt[0], nxt[1], 0);
                    return;
                }
            }
        }
        if (prefs.getBoolean("set_auto_episode", true)
                && jamItem != null && "series".equals(jamItem.kind2)) {
            for (JamEp ep : jamEpisodes) {
                boolean next = ep.season == jamSeason && ep.episode == jamEpisode + 1;
                if (next) {
                    toast("Próximo episódio: T" + ep.season + ":E" + ep.episode + " " + ep.name);
                    jamPlay(jamItem, ep.season, ep.episode, 0, false);
                    return;
                }
            }
        }
        toast("Fim. Voltando ao título.");
        jamPlayerOpen = false;
        closeOverlay();
        if (jamItem != null) showJamDetail(jamItem); else showJamflix();
    }


    // ---------- teclas ----------
    @Override public boolean onKeyDown(int code, KeyEvent e) {
        View focused = getCurrentFocus();
        boolean overlayOpen = overlayHost.getVisibility() == View.VISIBLE;
        // Trava de seguranca: se por qualquer caminho o foco estiver
        // atras do overlay, a seta traz o foco pra dentro e nao mexe
        // em nada atras.
        if (overlayOpen && !jamPlayerOpen && focused != null
                && !isDescendant(focused, overlayHost)
                && code >= KeyEvent.KEYCODE_DPAD_UP && code <= KeyEvent.KEYCODE_DPAD_RIGHT) {
            View first = firstFocusable(overlayHost);
            if (first != null) first.requestFocus();
            return true;
        }
        // Busca estilo YouTube TV: com o teclado escondido, subir alem
        // da 1a fileira dos resultados traz o teclado de volta (texto
        // preservado, foco na ultima tecla usada). Vem antes da regra
        // do player no topo pra nao pular direto pra barra.
        if (!overlayOpen && code == KeyEvent.KEYCODE_DPAD_UP && focused != null
                && screen.startsWith("search") && kbHidden
                && searchResults != null && isDescendant(focused, searchResults)) {
            View up = focused.focusSearch(View.FOCUS_UP);
            if (up == null || !isDescendant(up, searchResults)) {
                showKeyboard(true);
                return true;
            }
        }
        if (!overlayOpen && code == KeyEvent.KEYCODE_DPAD_DOWN && focused != null
                && screen.startsWith("search") && kbHidden && focused == searchField) {
            showKeyboard(true);
            return true;
        }
        // Lil Cine deterministico: busca <-> destaque <-> fileiras,
        // um toque por degrau. Sem isto o focusSearch as vezes pulava
        // o destaque (botoes baixos/miniaturas a direita) e exigia
        // dois cimas pra chegar na busca.
        if (!overlayOpen && screen.equals("jamflix") && focused != null && !PHONE) {
            boolean inHero = jamHeroFrame != null && isDescendant(focused, jamHeroFrame);
            if (code == KeyEvent.KEYCODE_DPAD_UP && inHero) {
                if (searchBarPill != null) { searchBarPill.requestFocus(); return true; }
            }
            if (code == KeyEvent.KEYCODE_DPAD_DOWN && focused == searchBarPill) {
                if (jamHeroPlay != null) { jamHeroPlay.requestFocus(); return true; }
            }
            if (code == KeyEvent.KEYCODE_DPAD_DOWN && inHero) {
                if (jamFirstPoster != null && jamFirstPoster.isAttachedToWindow()) {
                    jamFirstPoster.requestFocus(); return true;
                }
            }
            if (code == KeyEvent.KEYCODE_DPAD_UP && isDescendant(focused, content) && !inHero) {
                View up = focused.focusSearch(View.FOCUS_UP);
                if (up == null || !isDescendant(up, content)
                        || (jamHeroFrame != null && isDescendant(up, jamHeroFrame))) {
                    if (jamHeroPlay != null) { jamHeroPlay.requestFocus(); return true; }
                }
            }
        }
        // Subir pro buscar direto: um cima do destaque/conteudo chega
        // na busca do menu, sem paradas intermediarias (2-3 cimas).
        if (!overlayOpen && code == KeyEvent.KEYCODE_DPAD_UP && focused != null
                && searchBarPill != null && searchBarHost.getVisibility() == View.VISIBLE
                && isDescendant(focused, content)) {
            boolean inHero = screen.equals("jamflix") && jamHeroFrame != null
                && isDescendant(focused, jamHeroFrame);
            View up = focused.focusSearch(View.FOCUS_UP);
            if (inHero || up == null || !isDescendant(up, content)) {
                searchBarPill.requestFocus(); return true;
            }
        }
        // Mini player no canto: cima a partir das pilulas chega nele;
        // baixo a partir dele volta pras pilulas (sem atrapalhar).
        if (!overlayOpen && code == KeyEvent.KEYCODE_DPAD_UP && focused != null
                && sidebar != null && isDescendant(focused, sidebar)
                && miniPlayerHost != null
                && miniPlayerHost.getVisibility() == View.VISIBLE
                && miniPlay != null) {
            miniPlay.requestFocus(); return true;
        }
        if (!overlayOpen && code == KeyEvent.KEYCODE_DPAD_DOWN && focused != null
                && miniPlayerHost != null && isDescendant(focused, miniPlayerHost)) {
            View target = null;
            if (sidebar != null) {
                for (int i = 0; i < sidebar.getChildCount(); i++) {
                    View c = sidebar.getChildAt(i);
                    if (c.getTag() instanceof String && isNavActive((String) c.getTag()))
                        target = c;
                }
                if (target == null && sidebar.getChildCount() > 0)
                    target = sidebar.getChildAt(0);
            }
            if (target != null) { target.requestFocus(); return true; }
            focusFirstContent(); return true;
        }
        // Player EM CIMA: baixo a partir dele volta pro conteudo onde
        // estava; cima alem da primeira fileira do conteudo chega no
        // play (sem pular pras pilulas nem ficar inalcancavel).
        if (!overlayOpen && code == KeyEvent.KEYCODE_DPAD_DOWN && focused != null
                && isDescendant(focused, playerBarHost)) {
            if (lastContentFocus != null && lastContentFocus.isAttachedToWindow())
                lastContentFocus.requestFocus();
            else focusFirstContent();
            return true;
        }
        if (!overlayOpen && code == KeyEvent.KEYCODE_DPAD_UP && focused != null
                && isDescendant(focused, content)
                && playerBarHost.getChildCount() > 0
                && playerBarHost.getVisibility() == View.VISIBLE
                && !screen.startsWith("search")) {
            View up = focused.focusSearch(View.FOCUS_UP);
            if (up == null || !isDescendant(up, content)) {
                if (barPlay != null) { barPlay.requestFocus(); return true; }
            }
        }
        if (code == KeyEvent.KEYCODE_MENU && nowKind.equals("music")
                && overlayHost.getVisibility() != View.VISIBLE) { showExpanded(); return true; }
        if (jamPlayerOpen && overlayHost.getVisibility() == View.VISIBLE) {
            if (jamSettingsOpen) {
                if (code == KeyEvent.KEYCODE_BACK) { jamCloseSettings(); return true; }
                if (code >= KeyEvent.KEYCODE_DPAD_UP
                        && code <= KeyEvent.KEYCODE_DPAD_RIGHT && focused != null) {
                    int dir = code == KeyEvent.KEYCODE_DPAD_UP ? View.FOCUS_UP
                        : code == KeyEvent.KEYCODE_DPAD_DOWN ? View.FOCUS_DOWN
                        : code == KeyEvent.KEYCODE_DPAD_LEFT ? View.FOCUS_LEFT
                        : View.FOCUS_RIGHT;
                    View nxt = focused.focusSearch(dir);
                    if (nxt == null || jamSettingsPanel == null
                            || !isDescendant(nxt, jamSettingsPanel)) return true;
                }
                return super.onKeyDown(code, e);
            }
            if (code == KeyEvent.KEYCODE_BACK) { jamExitPlayer(); return true; }
            boolean ctrlHidden = jamControls != null && jamControls.getVisibility() != View.VISIBLE;
            boolean okKey = code == KeyEvent.KEYCODE_DPAD_CENTER
                || code == KeyEvent.KEYCODE_ENTER;
            if (ctrlHidden) {
                // Controles escondidos: ◀ ▶ = -/+10s; OK e o "clique"
                // do gesto (1x mostra, 2x fecha); outra seta mostra.
                if (code == KeyEvent.KEYCODE_DPAD_LEFT) {
                    jamSeekTo(jamEffectivePos() - 10000); jamShowControls(); return true;
                }
                if (code == KeyEvent.KEYCODE_DPAD_RIGHT) {
                    jamSeekTo(jamEffectivePos() + 10000); jamShowControls(); return true;
                }
                if (okKey) { jamGestureClick(); return true; }
                jamShowControls(); return true;
            }
            // Segundo clique do gesto fecha mesmo com o foco ja de
            // volta num botao (o 1o clique mostrou os controles).
            if (okKey && jamLastGestureAt > 0
                    && System.currentTimeMillis() - jamLastGestureAt < 500) {
                jamGestureClick(); return true;
            }
            // OK na barra de progresso = clique do gesto (esconde;
            // outro OK em seguida fecha). OK nos botoes ativa o botao.
            if (okKey && focused != null && focused == jamSeek) {
                jamGestureClick(); return true;
            }
            jamShowControls(); // renova o tempo visivel a cada tecla
        }
        boolean tvPlayer = overlayHost.getVisibility() == View.VISIBLE && nowKind.equals("tv");
        if (tvPlayer && (code == KeyEvent.KEYCODE_DPAD_RIGHT || code == KeyEvent.KEYCODE_CHANNEL_UP)) { tvZap(1); return true; }
        if (tvPlayer && (code == KeyEvent.KEYCODE_DPAD_LEFT || code == KeyEvent.KEYCODE_CHANNEL_DOWN)) { tvZap(-1); return true; }
        if (code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || code == KeyEvent.KEYCODE_MEDIA_PLAY
                || code == KeyEvent.KEYCODE_MEDIA_PAUSE) { if (!nowKind.isEmpty()) { togglePlay(); return true; } }
        if (code == KeyEvent.KEYCODE_MEDIA_NEXT) { if (nowKind.equals("music")) nextSong(false); else if (nowKind.equals("tv")) tvZap(1); return true; }
        if (code == KeyEvent.KEYCODE_MEDIA_PREVIOUS) { if (nowKind.equals("music")) prevSong(); else if (nowKind.equals("tv")) tvZap(-1); return true; }
        if (code == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD && nowKind.equals("jam")) {
            jamSeekTo(jamEffectivePos() + 10000); return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_REWIND && nowKind.equals("jam")) {
            jamSeekTo(jamEffectivePos() - 10000); return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD && nowKind.equals("music")) {
            player.seekTo(player.getCurrentPosition() + 10000); return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_REWIND && nowKind.equals("music")) {
            player.seekTo(Math.max(0, player.getCurrentPosition() - 10000)); return true;
        }
        return super.onKeyDown(code, e);
    }
}
