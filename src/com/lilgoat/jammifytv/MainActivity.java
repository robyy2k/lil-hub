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
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.source.MergingMediaSource;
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
import java.util.HashSet;
import java.util.Set;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.crypto.Cipher;
import javax.crypto.spec.SecretKeySpec;

/** Lil Hub v1 — cliente nativo p/ TV/projetor, fontes públicas diretas, sem conta. */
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
    TextView headerAvatar;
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
    HubFeatures hub;
    UpdateChecker updater;
    // Rolagem infinita sem repetir: tudo que o feed ja mostrou na
    // sessao fica aqui (id + titulo normalizado) e nunca volta.
    final java.util.Set<String> feedSeenSongs = new java.util.HashSet<>();
    final java.util.Set<String> feedSeenVideos = new java.util.HashSet<>();
    final List<Song> feedSongsAll = new ArrayList<>();
    TextView headerClock, headerDate, headerTagline;
    View searchBarPill, cineHeroFrame, cineFirstPoster;
    View lastContentFocus, focusBeforeOverlay;
    String screen = "home";
    String overlayKind = "";
    final List<View> tvChrome = new ArrayList<>();
    boolean tvChromeVisible = true;
    int tvAutoZap = 0;
    long cineBufferingSince = 0;
    final Runnable tvHideChrome = new Runnable() { public void run() {
        tvChromeVisible = false;
        for (View v : tvChrome) v.setVisibility(View.GONE);
    }};
    final List<Runnable> backStack = new ArrayList<>();

    static class Song {
        String id = "", title = "", artist = "", album = "", albumId = "",
            artistId = "", image = "", enc = "", stream = "", source = "";
        int duration;
        long viewCount; int year;
        boolean manualQueue; String queueReason = ""; double queueScore;
        JSONObject toJson() { try { JSONObject o = new JSONObject();
            o.put("id", id); o.put("title", title); o.put("artist", artist); o.put("album", album);
            o.put("albumId", albumId); o.put("artistId", artistId); o.put("image", image);
            o.put("enc", enc); o.put("duration", duration); o.put("source", source == null ? "" : source);
            o.put("manualQueue", manualQueue); o.put("queueReason", queueReason == null ? "" : queueReason);
            o.put("viewCount", viewCount); o.put("year", year); return o; } catch (Exception e) { return new JSONObject(); } }
        static Song fromJson(JSONObject o) { Song x = new Song();
            x.id = o.optString("id"); x.title = o.optString("title"); x.artist = o.optString("artist");
            x.album = o.optString("album"); x.albumId = o.optString("albumId"); x.artistId = o.optString("artistId");
            x.image = o.optString("image"); x.enc = o.optString("enc"); x.duration = o.optInt("duration"); x.source = o.optString("source");
            x.manualQueue = o.optBoolean("manualQueue"); x.queueReason = o.optString("queueReason");
            x.viewCount = o.optLong("viewCount"); x.year = o.optInt("year"); return x; }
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
    boolean queueRestored = false;
    boolean fetchingRelated = false, pendingAdvance = false;
    long fetchingRelatedSince = 0;
    boolean svcStoppedByUser = false;
    // Fila infinita (v2.13.1): reposicao com retry/backoff sem
    // teto de rodadas. Antes, apos a rodada 5 uma busca vazia
    // encerrava a reposicao e a fila morria no fim (ou voltava
    // pro inicio se repetir fila estivesse ligado).
    int relatedFailStreak = 0;
    long lastRelatedFetchAt = 0;
    long relatedRetryAt = 0;
    boolean relatedRetryScheduled = false;
    static final int QUEUE_AHEAD_TARGET = 12; // proximas sempre prontas
    final List<String> sessionPlayed = new ArrayList<>(); // ids, recente primeiro
    String nowKind = "";
    Item nowItem;
    List<Item> tvChannels = new ArrayList<>(); int tvIndex = -1;
    boolean expandedOpen = false;
    // Videoclipe (v2.19.0): alternar Musica/Videoclipe igual
    // YouTube Music, sem perder posicao/fila/gosto. clipMode e a
    // escolha da pessoa (persistida); clipActive diz que a fonte
    // atual e o video. Sem clipe, volta pra musica com aviso.
    boolean clipMode = false, clipActive = false, clipResolving = false;
    String clipSongId = "", clipVideoId = "", clipFailedSongId = "";
    int clipGen = 0;
    boolean keepResumeOnce = false, suppressHistoryOnce = false;
    android.view.SurfaceView clipSurface; View clipRoot;
    TextView expMusicBtn, expClipBtn; View expClipToggle;
    // Deteccao de videoclipe (v2.19.1): botao e icone so aparecem
    // quando o clipe e conhecido de verdade (titulo explicito de
    // clipe oficial, ligacao guardada ou busca confirmando o clipe
    // oficial da mesma musica). Desconhecido entra numa fila lenta
    // em segundo plano (1 por vez, com pausa), sem travar a tela
    // nem atrasar o play; resultado fica guardado (positivo e
    // negativo com prazo) e o icone aparece sozinho ao confirmar.
    final Map<String, List<java.lang.ref.WeakReference<TextView>>> clipIconViews =
        new HashMap<>();
    final java.util.ArrayDeque<Song> clipDetectQueue = new java.util.ArrayDeque<>();
    final java.util.Set<String> clipDetectQueued = new java.util.HashSet<>();
    final Map<String, List<Cb<Boolean>>> clipDetectWaiters = new HashMap<>();
    final Map<String, Long> clipDetectCooldown = new HashMap<>();
    final java.util.Set<String> clipProbeFailed = new java.util.HashSet<>();
    int clipDetectRunning = 0;
    // Cache em memoria da ligacao musica->clipe, carregado uma vez
    // das prefs na abertura: icone/botao nao releem prefs a cada
    // card e aparecem na hora nas musicas ja conhecidas.
    final Map<String,String> clipLinkCache =
        new java.util.concurrent.ConcurrentHashMap<>();
    static class ClipSrc {
        String video = "", audio = "", altVideo = "", label = "";
        long at = 0;
    }
    final Map<String,ClipSrc> clipSrcCache =
        new java.util.concurrent.ConcurrentHashMap<>();
    final Map<String,List<Cb<ClipSrc>>> clipSrcWaiters = new HashMap<>();
    boolean clipAltTried = false;
    // Correcao videoclipe preto (v2.26.0): capa por cima ate o
    // primeiro frame de verdade + vigia de primeiro frame. Se o
    // audio toca e a imagem nao nasce (surface perdida na troca
    // de faixa/reconstrucao da tela), reanexa a surface, tenta a
    // qualidade reserva e so depois volta pra musica -- nunca
    // fica preto com som tocando.
    boolean clipFrameSeen = false;
    int clipRecoverStage = 0;
    View clipCover;
    // Modo So Clipe (v2.26.0, funcao surpresa, isolada p/ remover
    // facil): fila so com musicas que tem videoclipe conhecido,
    // um clipe atras do outro em tela cheia.
    boolean clipOnly = false;
    TextView expClipOnlyBtn;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = openPrefs();
        clipMode = prefs.getBoolean("set_clip_mode", false);
        clipOnly = prefs.getBoolean("set_clip_only", false);
        try {
            for (Map.Entry<String,?> e : prefs.getAll().entrySet())
                if (e.getKey().startsWith("clipvid_")
                        && e.getValue() instanceof String)
                    clipLinkCache.put(e.getKey().substring(8),
                        (String) e.getValue());
        } catch (Exception ignored) {}
        // v2.4.0: o player interno Classico (foto dele) virou o
        // padrao e entrou na frente da lista, deslocando os indices.
        // Migra uma vez: quem estava no IPTV (padrao antigo) cai no
        // Classico; Cinema/Compacto/externo escolhido e preservado.
        if (!prefs.getBoolean("set_player_v240", false)) {
            int oldMode = prefs.getInt("set_player", 0);
            int newMode = oldMode <= 0 ? 0 : Math.min(oldMode + 1, 8);
            prefs.edit().putInt("set_player", newMode)
                .putBoolean("set_player_v240", true).apply();
        }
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
        // Streaming: CPU/Wi-Fi acordados enquanto toca (TV e celular).
        // A TELA quem segura e o FLAG_KEEP_SCREEN_ON do
        // updateKeepScreenOn() -- sem ele o Dream do projetor
        // (timeout de 5 min) entrava no meio da musica.
        try { player.setWakeMode(androidx.media3.common.C.WAKE_MODE_NETWORK); }
        catch (Exception ignored) {}
        if (PHONE) {
            MusicService.controls = new MusicService.Controls() {
                public void onToggle() { ui.post(new Runnable() {
                    public void run() { togglePlay(); } }); }
                public void onNext() { ui.post(new Runnable() {
                    public void run() { nextSong(false); } }); }
                public void onPrev() { ui.post(new Runnable() {
                    public void run() { prevSong(); } }); }
                public void onStop() { ui.post(new Runnable() {
                    public void run() { svcStoppedByUser = true;
                        lastSvcKey = ""; player.pause(); hideLoading();
                        refreshPlayerBar(); } }); }
                public void onShuffle() { ui.post(new Runnable() {
                    public void run() {
                        shuffle = !shuffle; saveQueueState();
                        if (shuffle) smartShuffleUpcoming();
                        refreshPlayerBar(); } }); }
                public void onRepeat() { ui.post(new Runnable() {
                    public void run() {
                        repeat = (repeat + 1) % 3; saveQueueState();
                        refreshPlayerBar(); } }); }
                public void onLike() { ui.post(new Runnable() {
                    public void run() {
                        Song x = currentSong();
                        if (x != null) toggleLike(x);
                        refreshPlayerBar(); } }); }
                public void onSeek(final long pos) { ui.post(new Runnable() {
                    public void run() { player.seekTo(pos); } }); }
            };
            if (android.os.Build.VERSION.SDK_INT >= 33) {
                try { requestPermissions(new String[]{
                    "android.permission.POST_NOTIFICATIONS"}, 7); }
                catch (Exception ignored) {}
            }
        }
        player.addListener(new Player.Listener() {
            public void onPlaybackStateChanged(int st) {
                updateKeepScreenOn();
                if (st == Player.STATE_BUFFERING && player.getPlayWhenReady()
                        && (nowKind.equals("music") || nowKind.equals("cine"))) showLoading();
                if (st == Player.STATE_READY) { hideLoading(); if (nowKind.equals("tv")) tvAutoZap = 0; }
                if (st == Player.STATE_ENDED) hideLoading();
                if (st == Player.STATE_ENDED && nowKind.equals("music")) onSongEnded();
                if (st == Player.STATE_ENDED && nowKind.equals("cine")) cineOnEnded();
                if (st == Player.STATE_READY && nowKind.equals("cine")) {
                    if (cinePendingSeek > 0 && !cineTranscoded) {
                        player.seekTo(cinePendingSeek); cinePendingSeek = 0;
                    }
                    cineCheckAudio();
                }
                refreshPlayerBar();
            }
            public void onIsPlayingChanged(boolean p) {
                updateKeepScreenOn();
                if (p) hideLoading();
                if (p && nowKind.equals("music")) {
                    consecFail = 0; bufferingSince = 0;
                    Song x = currentSong();
                    if (playReqAt > 0) {
                        android.util.Log.i("LilHub", "tempo ate tocar "
                            + (System.currentTimeMillis() - playReqAt) + "ms fonte=" + curSource);
                        playReqAt = 0;
                    }
                    if (clipMode && !clipActive && !clipResolving
                            && x != null && !x.id.equals(clipFailedSongId)
                            && !x.id.equals(clipSongId))
                        ui.postDelayed(new Runnable() { public void run() {
                            Song c = currentSong();
                            if (clipMode && !clipActive && c != null
                                    && c.id.equals(x.id)) startClipSwitch(false);
                        }}, 600);
                    if (x != null && !curSource.isEmpty() && !clipActive) {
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
            public void onCues(androidx.media3.common.text.CueGroup cueGroup) {
                if (subMode != 3 || cineSubView == null) return;
                StringBuilder sb = new StringBuilder();
                for (androidx.media3.common.text.Cue c : cueGroup.cues)
                    if (c.text != null) {
                        if (sb.length() > 0) sb.append("\n");
                        sb.append(c.text);
                    }
                cineSubView.setText(sb.toString());
            }
            public void onRenderedFirstFrame() {
                if (nowKind.equals("music") && clipActive) {
                    clipFrameSeen = true;
                    if (clipCover != null) clipCover.setVisibility(View.GONE);
                    android.util.Log.i("LilHub", "videoclipe primeiro frame ok");
                }
            }
            public void onVideoSizeChanged(androidx.media3.common.VideoSize vs) {
                if (cinePlayerOpen) cineApplyAspect();
                if (nowKind.equals("tv")) tvApplyAspect();
                if (clipActive) clipApplyAspect();
            }
            public void onPlayerError(androidx.media3.common.PlaybackException e) {
                android.util.Log.e("LilHub", "player error " + e.getErrorCodeName() + " fonte=" + curSource);
                if (nowKind.equals("music") && clipActive) clipOnError();
                else if (nowKind.equals("music")) onStreamFailed();
                else if (nowKind.equals("cine")) cineOnError();
                else if (nowKind.equals("tv")) {
                    hideLoading();
                    if (tvIndex >= 0 && tvIndex < tvChannels.size())
                        tvMarkDead(tvChannels.get(tvIndex));
                    if (prefs.getBoolean("set_auto_source", true)
                            && tvChannels.size() > 1 && tvAutoZap < 5) {
                        tvAutoZap++;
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
        mainLayout.setBackground(PHONE ? auroraBg() : grad(0xFF0A1F12, BG, 0));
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
        if (!PHONE) content.setBackgroundColor(BG);
        content.setClipChildren(true); content.setClipToPadding(true);
        mainLayout.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
        if (PHONE) {
            // Mini player embaixo (padrao mobile), acima da navegacao.
            phoneMiniHost = new FrameLayout(this);
            phoneMiniHost.setVisibility(View.GONE);
            mainLayout.addView(phoneMiniHost, new LinearLayout.LayoutParams(-1, s(150)));
            bottomNav = buildBottomNav();
            // Navegacao em pilula de vidro flutuante (Aurora Glass).
            LinearLayout.LayoutParams navLp =
                new LinearLayout.LayoutParams(-1, s(138));
            navLp.setMargins(s(26), s(4), s(26), s(22));
            mainLayout.addView(bottomNav, navLp);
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
                    if (newF != null && cineControls != null && isDescendant(newF, cineControls))
                        cineLastCtrlFocus = newF;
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
        restoreQueueState();
        showHome();
        if (queueRestored) refreshPlayerBar();
        warmInvidious();
        ui.postDelayed(tick, 1000);
        // Wake-on-LAN: se configurado, acorda o PC do resolvedor ja
        // na abertura (em segundo plano, sem travar a interface).
        // WoL cancelado: app nao acorda PC ao abrir
        showLastCrashIfAny();
        hub = new HubFeatures(this);
        hub.init();
        // Nova versao: confere em segundo plano (sem travar a
        // abertura) e avisa no maximo 1x/dia, com botao direto
        // pro download. Falha de rede aqui e silenciosa.
        updater = new UpdateChecker(this);
        updater.checkOnOpen();
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (hub != null) hub.handleIntent(intent);
    }

    @Override protected void onResume() {
        super.onResume();
        // Video em segundo plano segue a regra do sistema (a
        // surface some, o audio continua pelo servico); ao voltar,
        // reanexa a surface pra imagem reaparecer sem reiniciar.
        if (clipActive && clipSurface != null && expandedOpen)
            clipAttachSurface();
    }
    @Override protected void onPause() {
        super.onPause();
        // Logado: guarda o estado na conta ao sair do app.
        if (hub != null) hub.firebaseSyncUpload();
    }
    @Override protected void onDestroy() {
        if (hub != null) hub.destroy();
        ui.removeCallbacks(tick);
        ui.removeCallbacks(tvHideChrome);
        MusicService.controls = null;
        keepScreenOnApplied = false;
        try { getWindow().clearFlags(
            android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); }
        catch (Exception ignored) {}
        if (player != null) player.release();
        super.onDestroy();
    }

    final Runnable tick = new Runnable() { public void run() {
        if (hub != null) hub.tick();
        updateClock();
        updateKeepScreenOn();
        boolean playing = player != null && player.isPlaying();
        if (playing && (playerBarHost.getChildCount() > 0
                || (miniPlayerHost != null && miniPlayerHost.getChildCount() > 0)
                || (phoneMiniHost != null && phoneMiniHost.getChildCount() > 0)))
            refreshProgress();
        if (expandedOpen) refreshExpanded();
        // Corte no meio (ex.: teto de 1 MiB numa fonte local):
        // buffering longo com musica ja andando troca de fonte
        // preservando a posicao, sem reiniciar do zero.
        if (nowKind.equals("music") && !clipActive && player != null && player.getPlayWhenReady()
                && player.getPlaybackState() == Player.STATE_BUFFERING
                && player.getCurrentPosition() > 3000) {
            if (bufferingSince == 0) bufferingSince = System.currentTimeMillis();
            else if (System.currentTimeMillis() - bufferingSince > 7000
                    && curCand + 1 < curCands.size()) {
                bufferingSince = 0;
                android.util.Log.i("LilHub", "stall 7s, trocando de fonte em "
                    + player.getCurrentPosition() + "ms");
                onStreamFailed();
            }
        } else bufferingSince = 0;
        if (nowKind.equals("cine") && playing && ++cineSaveCounter >= 10) { cineSaveCounter = 0; cineSaveProgress(); }
        // Fonte de filme/canal travada em buffering: sem watchdog
        // ficava no spinner pra sempre, sem cair pra proxima.
        if ((nowKind.equals("cine") || nowKind.equals("tv")) && player != null
                && player.getPlayWhenReady()
                && player.getPlaybackState() == Player.STATE_BUFFERING) {
            if (cineBufferingSince == 0) cineBufferingSince = System.currentTimeMillis();
            else if (System.currentTimeMillis() - cineBufferingSince > 20000) {
                cineBufferingSince = 0;
                android.util.Log.i("LilHub", "stall 20s " + nowKind + ", proxima fonte/canal");
                if (nowKind.equals("cine")) cineOnError();
                else if (tvAutoZap < 5) { tvAutoZap++; tvZap(1); }
            }
        } else cineBufferingSince = 0;
        // Fila infinita: vigia a reposicao a cada segundo enquanto
        // ha musica na fila (tocando, pulando ou esperando no fim).
        // ensureRelated tem trava de busca em andamento, alvo de
        // proximas e backoff, entao chamar sempre e barato e a
        // fila nunca seca por uma busca que voltou vazia.
        if (fetchingRelated && fetchingRelatedSince > 0
                && System.currentTimeMillis() - fetchingRelatedSince > 25000) {
            // Callback perdido/excecao: fila nao pode morrer pra sempre.
            fetchingRelated = false; fetchingRelatedSince = 0;
            android.util.Log.i("LilHub", "autoplay watchdog destravou reposicao");
        }
        if (nowKind.equals("music") && !queue.isEmpty()
                && queue.size() - qIndex <= QUEUE_AHEAD_TARGET)
            ensureRelated();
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
    // ---------- Aurora Glass (celular, conceito 1 aprovado 16/12) ----------
    // Vidro fosco: preenchimento translucido + borda clara fina.
    GradientDrawable glass(float r) {
        GradientDrawable g = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{0x2EFFFFFF, 0x14FFFFFF});
        g.setCornerRadius(s(r));
        g.setStroke(s(2), 0x33FFFFFF);
        return g;
    }
    GradientDrawable glassDark(float r) {
        GradientDrawable g = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{0xCC14201A, 0xB30A0F14});
        g.setCornerRadius(s(r));
        g.setStroke(s(2), 0x2EFFFFFF);
        return g;
    }
    // Fundo aurora: base escura + brilhos radiais verde (topo
    // esquerdo) e violeta (baixo direito), desenhados uma vez como
    // drawable (sem custo por frame, fluido).
    android.graphics.drawable.Drawable auroraBg() {
        GradientDrawable base = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{0xFF07130C, 0xFF05070D, 0xFF0B0614});
        GradientDrawable g1 = new GradientDrawable();
        g1.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        g1.setColors(new int[]{0x591DB954, 0x001DB954});
        g1.setGradientRadius(s(900)); g1.setGradientCenter(0.05f, 0.02f);
        GradientDrawable g2 = new GradientDrawable();
        g2.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        g2.setColors(new int[]{0x4D7C3AED, 0x007C3AED});
        g2.setGradientRadius(s(900)); g2.setGradientCenter(1f, 0.95f);
        GradientDrawable g3 = new GradientDrawable();
        g3.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        g3.setColors(new int[]{0x260EA5A4, 0x000EA5A4});
        g3.setGradientRadius(s(700)); g3.setGradientCenter(0.95f, 0.25f);
        return new android.graphics.drawable.LayerDrawable(
            new android.graphics.drawable.Drawable[]{base, g1, g3, g2});
    }
    void clipRound(final View v, final float r) {
        v.setOutlineProvider(new android.view.ViewOutlineProvider() {
            public void getOutline(View x, android.graphics.Outline o) {
                o.setRoundRect(0, 0, x.getWidth(), x.getHeight(), s(r));
            }});
        v.setClipToOutline(true);
    }
    // Capa borrada de fundo (player): reduz pra ~28px e amplia com
    // filtro = desfoque barato, sem RenderScript.
    void loadBlurred(final ImageView iv, final String url) {
        if (url == null || url.isEmpty()) return;
        final String u = url.replace("http://", "https://");
        net.execute(new Runnable() { public void run() {
            try {
                Bitmap src = imgCache.get(u + "@512");
                if (src == null) {
                    HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
                    c.setConnectTimeout(8000); c.setReadTimeout(12000);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 LilHub/1.0");
                    byte[] data = readAll(c.getInputStream());
                    if (data.length > 12 * 1024 * 1024) return;
                    BitmapFactory.Options o = new BitmapFactory.Options();
                    o.inSampleSize = 4; o.inPreferredConfig = Bitmap.Config.RGB_565;
                    src = BitmapFactory.decodeByteArray(data, 0, data.length, o);
                }
                if (src == null) return;
                int w = 28, h = Math.max(1, src.getHeight() * w / Math.max(1, src.getWidth()));
                Bitmap tiny = Bitmap.createScaledBitmap(src, w, h, true);
                final Bitmap blurred = Bitmap.createScaledBitmap(tiny, 280,
                    Math.max(1, h * 10), true);
                ui.post(new Runnable() { public void run() {
                    iv.setImageBitmap(blurred);
                    iv.setAlpha(0f);
                    iv.animate().alpha(0.85f).setDuration(450).start();
                }});
            } catch (Throwable ignored) {}
        }});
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
            // Aurora Glass: cards comuns viram vidro fosco.
            android.graphics.drawable.Drawable off = preset != null ? preset
                : (baseColor == CARD || baseColor == CARD2
                    || baseColor == 0xFF1F1F1F) ? glass(radius)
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
            // Toque premium: encolhe de leve ao pressionar.
            v.setOnTouchListener(new View.OnTouchListener() {
                public boolean onTouch(View x, android.view.MotionEvent e) {
                    if (e.getAction() == android.view.MotionEvent.ACTION_DOWN)
                        x.animate().scaleX(0.97f).scaleY(0.97f).setDuration(90).start();
                    else if (e.getAction() == android.view.MotionEvent.ACTION_UP
                            || e.getAction() == android.view.MotionEvent.ACTION_CANCEL)
                        x.animate().scaleX(1f).scaleY(1f).setDuration(160).start();
                    return false;
                }});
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
                        || par == searchBarHost || par == cineHeroFrame) break;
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
            || (dest.equals("lilcine") && screen.equals("search-cine"))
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
        pill.setBackground(PHONE ? glassDark(48) : roundStroke(0xE6161616, 48, 0xFF2E2E2E, 2));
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
        // Tres pontinhos pulsando em sequencia (animacao ao carregar).
        for (int i = 0; i < 3; i++) {
            View d = new View(this);
            GradientDrawable dg = new GradientDrawable();
            dg.setShape(GradientDrawable.OVAL); dg.setColor(GREEN);
            d.setBackground(dg);
            pill.addView(d, lpM(s(11), s(11), i == 0 ? 12 : 7, 0, 0, 0));
            android.animation.ObjectAnimator a =
                android.animation.ObjectAnimator.ofFloat(d, "alpha", 0.2f, 1f);
            a.setDuration(420); a.setStartDelay(i * 160L);
            a.setRepeatCount(android.animation.ValueAnimator.INFINITE);
            a.setRepeatMode(android.animation.ValueAnimator.REVERSE);
            a.start();
        }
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
        loadingHost.setAlpha(0f); loadingHost.setScaleX(0.94f); loadingHost.setScaleY(0.94f);
        loadingHost.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(220).start();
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
                    getSharedPreferences("lilhub", MODE_PRIVATE).edit()
                        .putString("last_crash", trace)
                        .putLong("last_crash_at", System.currentTimeMillis())
                        .commit();
                    android.util.Log.e("LilHub", "CRASH", e);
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
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) LilHub/1.0");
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
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) LilHub/1.0");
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
            android.util.Log.e("LilHub", "callback falhou", e);
            toast("Algo falhou ao carregar esta tela. Tente de novo.");
        }
    }
    void safeCbArr(Cb<JSONArray> cb, JSONArray a) {
        try { cb.ok(a); } catch (Throwable e) {
            android.util.Log.e("LilHub", "callback falhou", e);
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
            android.util.Log.e("LilHub", "wol envio: " + e);
        } finally {
            if (sock != null) sock.close();
            try { if (lock != null && lock.isHeld()) lock.release(); }
            catch (Exception ignored) {}
        }
        android.util.Log.i("LilHub", "wol magic packet -> " + targets + " ok=" + sent);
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
            android.util.Log.i("LilHub", "wol relay -> http " + code);
            return code >= 200 && code < 300;
        } catch (Exception e) {
            android.util.Log.e("LilHub", "wol relay: " + e);
            return false;
        } finally { if (c != null) c.disconnect(); }
    }

    boolean wolHealthOk() {
        String base = cineResolverBase();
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
            boolean hasResolver = !cineResolverBase().isEmpty();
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
        if (!wolAuto() || !wolConfigured() || cineResolverBase().isEmpty()) return;
        wolWakeAsync(false, false);
    }

    // Ao precisar do resolvedor na TV: se ele nao responde, acorda
    // o PC e espera (nesta thread de fundo) p/ a fonte ja sair do
    // PC. Se uma sequencia ja esta rodando (ex.: a da abertura),
    // espera ela terminar em vez de mandar pacote de novo.
    void wolEnsureResolverAwake() {
        if (!wolAuto() || !wolConfigured() || cineResolverBase().isEmpty()) return;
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
    // ---------- cache em disco (capas e buscas) ----------
    // So conteudo publico (capa, resultado de busca): nada pessoal,
    // nada de token/conta. Fica em cacheDir, o Android pode limpar
    // quando precisar de espaco, e tem teto com poda dos antigos.
    java.io.File diskCacheFile(String kind, String key) {
        try {
            java.security.MessageDigest md =
                java.security.MessageDigest.getInstance("SHA-256");
            byte[] h = md.digest((kind + "|" + key).getBytes("UTF-8"));
            StringBuilder sb = new StringBuilder();
            for (byte b : h) sb.append(String.format(Locale.US, "%02x", b));
            java.io.File dir = new java.io.File(getCacheDir(), kind);
            if (!dir.exists()) dir.mkdirs();
            return new java.io.File(dir, sb.toString());
        } catch (Exception e) { return null; }
    }
    byte[] diskCacheRead(String kind, String key, long maxAgeMs) {
        try {
            java.io.File f = diskCacheFile(kind, key);
            if (f == null || !f.exists() || f.length() == 0
                    || f.length() > 16 * 1024 * 1024) return null;
            if (maxAgeMs > 0
                    && System.currentTimeMillis() - f.lastModified() > maxAgeMs)
                return null;
            java.io.FileInputStream in = new java.io.FileInputStream(f);
            byte[] data = readAll(in); in.close();
            f.setLastModified(System.currentTimeMillis());
            return data;
        } catch (Exception e) { return null; }
    }
    void diskCacheWrite(final String kind, final String key,
            final byte[] data) {
        if (data == null || data.length == 0
                || data.length > 16 * 1024 * 1024) return;
        net.execute(new Runnable() { public void run() {
            try {
                java.io.File f = diskCacheFile(kind, key);
                if (f == null) return;
                java.io.File tmp = new java.io.File(
                    f.getParentFile(), f.getName() + ".tmp");
                java.io.FileOutputStream out =
                    new java.io.FileOutputStream(tmp);
                out.write(data); out.close();
                if (!tmp.renameTo(f)) { tmp.delete(); return; }
                // Poda: teto ~80 MB por tipo, apaga os mais antigos.
                java.io.File[] all = f.getParentFile().listFiles();
                if (all == null) return;
                long total = 0;
                for (java.io.File x : all) total += x.length();
                if (total <= 80L * 1024 * 1024) return;
                java.util.Arrays.sort(all,
                    new Comparator<java.io.File>() {
                        public int compare(java.io.File a,
                                java.io.File b) {
                            return Long.compare(a.lastModified(),
                                b.lastModified());
                        }});
                for (java.io.File x : all) {
                    if (total <= 64L * 1024 * 1024) break;
                    total -= x.length(); x.delete();
                }
            } catch (Exception ignored) {}
        }});
    }
    Bitmap decodeImgBytes(byte[] data, int bucket) {
        try {
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(data, 0, data.length, o);
            int sample = 1;
            while (o.outWidth / (sample * 2) >= bucket && sample < 32)
                sample *= 2;
            o.inJustDecodeBounds = false; o.inSampleSize = sample;
            o.inPreferredConfig = Bitmap.Config.RGB_565;
            Bitmap bmp = BitmapFactory.decodeByteArray(
                data, 0, data.length, o);
            if (bmp != null && (bmp.getWidth() > bucket
                    || (long) bmp.getWidth() * bmp.getHeight() > 1600000L)) {
                int w = Math.min(bucket, bmp.getWidth());
                int h = Math.max(1, bmp.getHeight() * w / bmp.getWidth());
                if ((long) w * h > 1600000L) {
                    double k = Math.sqrt(1600000.0 / ((double) w * h));
                    w = Math.max(1, (int) (w * k));
                    h = Math.max(1, (int) (h * k));
                }
                Bitmap scaled = Bitmap.createScaledBitmap(bmp, w, h, true);
                if (scaled != bmp) { bmp.recycle(); bmp = scaled; }
            }
            return bmp;
        } catch (Throwable e) { return null; }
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
            // Disco primeiro: capa ja vista nao baixa de novo ao
            // reabrir o app/tela (cache em memoria morria no fechar).
            byte[] data = diskCacheRead("img", u, 30L * 24 * 3600 * 1000);
            if (data != null) bmp = decodeImgBytes(data, bucket);
            if (bmp == null) {
                try {
                    HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
                    c.setConnectTimeout(10000); c.setReadTimeout(15000);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 LilHub/1.0");
                    data = readAll(c.getInputStream());
                    if (data.length > 12 * 1024 * 1024)
                        throw new Exception("imagem grande demais");
                    bmp = decodeImgBytes(data, bucket);
                    if (bmp != null) diskCacheWrite("img", u, data);
                } catch (Throwable ignored) {}
            }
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
        if (x.stream != null && !x.stream.isEmpty()) return x.stream;
        if (x.enc == null || x.enc.isEmpty()) return null;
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
        x.viewCount = o.optLong("viewCount");
        long pub = o.optLong("published");
        if (pub > 0) { java.util.Calendar c = java.util.Calendar.getInstance();
            c.setTimeInMillis(pub * 1000L); x.year = c.get(java.util.Calendar.YEAR); }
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
    void searchSongs(final String q, final int n, final Cb<List<Song>> cb) {
        String key = q.toLowerCase() + "|" + n;
        if (searchCache.containsKey(key)) { cb.ok(searchCache.get(key)); return; }
        // Disco (6h): prateleiras/buscas repetidas abrem na hora ao
        // reabrir o app, sem esperar a instancia de novo.
        net.execute(new Runnable() { public void run() {
            List<Song> hit = null;
            try {
                byte[] data = diskCacheRead("search",
                    q.toLowerCase() + "|" + n, 6L * 3600 * 1000);
                if (data != null) {
                    JSONArray a = new JSONArray(new String(data, "UTF-8"));
                    hit = new ArrayList<>();
                    for (int i = 0; i < a.length(); i++) {
                        JSONObject o = a.optJSONObject(i);
                        if (o != null) hit.add(Song.fromJson(o));
                    }
                    if (hit.isEmpty()) hit = null;
                }
            } catch (Exception ignored) { hit = null; }
            final List<Song> fh = hit;
            ui.post(new Runnable() { public void run() {
                if (fh != null) {
                    searchCache.put(q.toLowerCase() + "|" + n, fh);
                    cb.ok(fh);
                } else searchSongsTry(q, n, cb, 0);
            }});
        }});
    }
    void searchDiskPut(String q, int n, List<Song> songs) {
        try {
            JSONArray a = new JSONArray();
            for (Song x : songs) a.put(x.toJson());
            diskCacheWrite("search", q.toLowerCase() + "|" + n,
                a.toString().getBytes("UTF-8"));
        } catch (Exception ignored) {}
    }
    void searchSongsTry(final String q, final int n, final Cb<List<Song>> cb, final int attempt) {
        String key = q.toLowerCase() + "|" + n;
        if (searchCache.containsKey(key)) { cb.ok(searchCache.get(key)); return; }
        getJsonArr(INVIDIOUS[0] + "/api/v1/search?q=" + enc(q) + "&type=video&region=BR&sort_by=relevance",
            new Cb<JSONArray>() {
                public void ok(JSONArray a) {
                    List<Song> songs = parseYtVideos(a, n);
                    if (!songs.isEmpty()) {
                        searchCache.put(q.toLowerCase() + "|" + n, songs);
                        searchDiskPut(q, n, songs);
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
                c.setRequestProperty("User-Agent", "Mozilla/5.0 LilHub/1.0");
                int code = c.getResponseCode();
                try { readAll(c.getInputStream()); } catch (Exception ignored) {}
                android.util.Log.i("LilHub", "warm invidious " + code + " "
                    + (System.currentTimeMillis() - t0) + "ms");
            } catch (Exception e) {
                android.util.Log.i("LilHub", "warm invidious falhou " + e);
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
            android.util.Log.i("LilHub", "sonda " + c.label + " -> " + code);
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
                // 140 primeiro (AAC, compatibilidade), depois o resto.
                // Snapshot sincronizado: a sonda do outro itag ainda
                // pode adicionar em fastOk (CME crash 16/12 11:33).
                List<Cand> snap;
                synchronized (fastOk) { snap = new ArrayList<>(fastOk); }
                java.util.Collections.sort(snap, new Comparator<Cand>() {
                    public int compare(Cand a, Cand b) { return a.label.compareTo(b.label); } });
                List<Cand> res = new ArrayList<>(snap);
                for (Cand c : fast) if (!res.contains(c)) res.add(c);
                candCache.put(x.id, new ArrayList<>(res));
                candCacheAt.put(x.id, System.currentTimeMillis());
                android.util.Log.i("LilHub", "resolve rapido " + x.id + " "
                    + (System.currentTimeMillis() - t0) + "ms via " + res.get(0).label);
                ui.post(new Runnable() { public void run() { cb.ok(res); } });
                return;
            }
            android.util.Log.i("LilHub", "proxy falhou, cascata completa " + x.id);
            List<Cand> out = new ArrayList<>();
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
            // CRASH 16/12 11:33 (CME na sonda): apos o teto de 12s,
            // camadas lentas continuavam adicionando em out enquanto
            // esta thread ordenava/iterava. Snapshot isolado: quem
            // chegar depois do teto e descartado, sem crash.
            synchronized (syncOut) { out = new ArrayList<>(out); }
            out.addAll(invidiousCands(x.id));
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
            android.util.Log.i("LilHub", "candidatos " + x.id + ": " + out.size()
                + " em " + (System.currentTimeMillis() - t0) + "ms");
            final List<Cand> result = out;
            ui.post(new Runnable() { public void run() { cb.ok(result); } });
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
            android.util.Log.i("LilHub", "innertubePlayer " + c[0] + " erro " + e);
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
        android.util.Log.i("LilHub", "vision status=" + (ps == null ? "?" : ps.optString("status"))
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
        android.util.Log.i("LilHub", "pot2 visitorData=" + (visitorData == null ? "null" : "len" + visitorData.length()));
        String potVisitor = visitorData != null ? poToken.mint(visitorData) : null;
        String potVideo = poToken.mint(videoId);
        android.util.Log.i("LilHub", "pot2 potVisitor=" + (potVisitor == null ? "null" : "len" + potVisitor.length())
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
            android.util.Log.i("LilHub", "pot2 " + c[0] + " status=" + (ps == null ? "?" : ps.optString("status"))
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
            android.util.Log.i("LilHub", "pot3 IOS status=" + (ps == null ? "?" : ps.optString("status")));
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
                    android.util.Log.i("LilHub", "innertube " + c[0] + " " + (ps == null ? "?" : ps.optString("status")));
                    continue;
                }
                List<Cand> got = pickAudio(sd.optJSONArray("adaptiveFormats"), "mimeType", "local/" + c[0], c[2]);
                out.addAll(got);
                // não parar no IOS: ele resolve mas o googlevideo pode dar 403 no play; coletar todos os clients
            } catch (Exception e) {
                android.util.Log.i("LilHub", "innertube " + c[0] + " erro " + e.getClass().getSimpleName());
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
        } catch (Exception e) { android.util.Log.i("LilHub", "soundcloud: " + e); }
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
        android.util.Log.i("LilHub", "tocando " + x.title + " via " + c.label + " (" + (curCand + 1) + "/" + curCands.size() + ")"
            + (playReqAt > 0 ? " etapa +" + (System.currentTimeMillis() - playReqAt) + "ms" : ""));
        refreshPlayerBar();
        if (!c.url.contains("googlevideo")) {
            setSource(c.url, c.ua); player.prepare();
            if (resumePosMs > 3000) {
                player.seekTo(resumePosMs);
                android.util.Log.i("LilHub", "retomando em " + resumePosMs + "ms na nova fonte");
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
                    android.util.Log.i("LilHub", "watchdog 5s sem tocar, trocando de fonte");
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
                            android.util.Log.i("LilHub", "renovando URL " + c.label + " pos=" + pos + " tentativa=" + refreshes + " ok=" + (fresh != null));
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
                    android.util.Log.i("LilHub", "baixado " + x.title + " " + pos + " bytes via " + c.label);
                }
                ui.post(new Runnable() { public void run() {
                    if (currentSong() != x || curCand != myCand) return;
                    setSource(android.net.Uri.fromFile(f).toString(), null);
                    player.prepare();
                    if (resumePosMs > 3000) { player.seekTo(resumePosMs); resumePosMs = 0; }
                    player.play(); refreshPlayerBar();
                }});
            } catch (final Exception e) {
                android.util.Log.e("LilHub", "download falhou " + c.label + ": " + e.getMessage());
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
            android.util.Log.i("LilHub", "otimista falhou, cascata completa " + x.id);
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
        if (PHONE) { // transicao suave entre telas, sem custo de layout
            v.setAlpha(0f); v.setTranslationY(s(26));
            v.animate().alpha(1f).translationY(0).setDuration(240)
                .setInterpolator(new android.view.animation.DecelerateInterpolator())
                .start();
        }
        updateSidebarActive();
        updateBottomNav();
        if (headerAvatar != null) {
            String pn = taste.profileName();
            headerAvatar.setText(pn.isEmpty() ? "?"
                : pn.substring(0, 1).toUpperCase(Locale.ROOT));
        }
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
        // Lil Cine -> home -> confirmacao de saida.
        if (cinePlayerOpen) { cineBackPressed(); return; }
        if (overlayHost.getVisibility() == View.VISIBLE) {
            if (overlayKind.equals("settingsMenu")) {
                closeSettingsMenu(); return;
            }
            boolean toDetail = overlayKind.equals("cineSources")
                || overlayKind.equals("cineNoDub") || overlayKind.equals("cineNoSource");
            closeOverlay();
            if (toDetail && cineItem != null) showJamDetail(cineItem);
            return;
        }
        // Na busca com teclado escondido, Voltar traz o teclado antes
        // de sair da tela.
        if (screen.startsWith("search") && kbHidden) { showKeyboard(true); return; }
        // Dentro de um menu de Ajustes, Voltar retorna a lista de
        // menus (foco no menu de onde veio), nao pra home.
        if (screen.equals("settings") && settingsDetailOpen) {
            settingsDetailOpen = false;
            settingsFocusTag = "set_cat" + settingsCategory;
            showSettings(); return;
        }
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
    void cineExitPlayer() {
        if (PHONE) setRequestedOrientation(
            android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        cineSaveProgress();
        cinePlayerOpen = false;
        player.pause();
        try { player.setPlaybackSpeed(1f); } catch (Exception ignored) {}
        refreshPlayerBar();
        closeOverlay();
        if (cineItem != null) showJamDetail(cineItem);
        else showLilCine();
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
        exitFullscreen();
        if (cinePlayerOpen) { cineSaveProgress(); cinePlayerOpen = false; player.pause(); refreshPlayerBar(); }
        // TV ao vivo: fechar o player para o canal (antes o audio
        // vazava atras da interface e teclas zappavam invisivel).
        if ("tvPlayer".equals(overlayKind)) {
            player.pause(); nowKind = ""; nowItem = null;
            tvAutoZap = 0; refreshPlayerBar();
        }
        if (clipActive && clipSurface != null) {
            try { player.clearVideoSurfaceView(clipSurface); }
            catch (Exception ignored) {}
            clipRoot = null; clipCover = null;
        }
        updateKeepScreenOn();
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
        if (!PHONE) sv.setBackgroundColor(BG);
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
            {"Lil Cine", "lilcine"}, {"TV ao vivo", "tv"},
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
        pad(head, 36, 20, 36, 10);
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
        searchBtn.setBackground(glass(40));
        focusable(searchBtn, 0xFF1C1C1C, 40);
        searchBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { go("search"); } });
        top.addView(searchBtn);
        TextView setBtn = tv("\u2699", 24, TXT, true);
        setBtn.setGravity(Gravity.CENTER);
        pad(setBtn, 22, 8, 22, 8);
        setBtn.setBackground(glass(40));
        focusable(setBtn, 0xFF1C1C1C, 40);
        setBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { go("settings"); } });
        top.addView(setBtn, lpM(-2, -2, 12, 0, 0, 0));
        // Avatar do perfil ativo (inicial), toque abre Perfil.
        String pn = taste.profileName();
        TextView avatar = tv(pn.isEmpty() ? "?" : pn.substring(0, 1).toUpperCase(Locale.ROOT),
            20, Color.BLACK, true);
        headerAvatar = avatar;
        avatar.setGravity(Gravity.CENTER);
        avatar.setBackground(round(GREEN, 100));
        focusable(avatar, GREEN, 100);
        avatar.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                settingsCategory = 0; settingsDetailOpen = true; go("settings");
            }});
        top.addView(avatar, lpM(s(64), s(64), 12, 0, 0, 0));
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
        nav.setBackground(glassDark(46));
        nav.setGravity(Gravity.CENTER_VERTICAL);
        pad(nav, 14, 10, 14, 14);
        String[][] items = {
            {"\u2302", "In\u00edcio", "home"}, {"\u266a", "M\u00fasica", "music"},
            {"\u25b6", "Lil Cine", "lilcine"}, {"\u25a6", "TV ao vivo", "tv"},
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
                    || isNavActive("lilcine") || isNavActive("tv"))
                : isNavActive(dest);
            LinearLayout colB = (LinearLayout) b;
            ((TextView) colB.getChildAt(0)).setTextColor(active ? GREEN : MUT);
            ((TextView) colB.getChildAt(1)).setTextColor(active ? TXT : MUT);
            colB.setBackground(active ? roundStroke(0x3322C55E, 36, 0x551DB954, 2)
                : round(0x00000000, 36));
        }
    }
    void showMoreSheet() {
        FrameLayout fr = new FrameLayout(this);
        fr.setBackgroundColor(0xAA000000);
        fr.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { closeOverlay(); } });
        LinearLayout sheet = col();
        sheet.setBackground(glassDark(32));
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
        else if (dest.equals("lilcine")) showLilCine();
        else if (dest.equals("tv")) showTv();
        else if (dest.equals("youtube")) openYouTube();
        else if (dest.equals("community")) showCommunity();
        else if (dest.equals("library")) showLibrary();
        else if (dest.equals("playlists")) showPlaylists();
        else if (dest.equals("liked")) showLiked();
        else if (dest.equals("settings")) { settingsDetailOpen = false; showSettings(); }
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
        focusable(c, CARD, PHONE ? 26 : 18);
        ImageView iv = new ImageView(this);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        iv.setBackground(round(CARD2, 10));
        if (PHONE) clipRound(iv, 18);
        // Capa com iconezinho de videoclipe no canto (so quando a
        // musica tem clipe de verdade; ver deteccao em segundo plano).
        FrameLayout coverWrap = new FrameLayout(this);
        coverWrap.addView(iv, new FrameLayout.LayoutParams(-1, -1));
        TextView clipBadge = clipIconView(x);
        FrameLayout.LayoutParams badgeLp = new FrameLayout.LayoutParams(-2, -2);
        badgeLp.gravity = Gravity.BOTTOM | Gravity.END;
        badgeLp.setMargins(0, 0, s(8), s(8));
        coverWrap.addView(clipBadge, badgeLp);
        c.addView(coverWrap, lp(s(210), s(210)));
        loadImg(iv, img300(x.image), s(210));
        TextView t = tv(songTitle(x), 16, TXT, true);
        t.setMaxLines(1); t.setEllipsize(android.text.TextUtils.TruncateAt.END);
        c.addView(t, lpM(s(210), -2, 0, 12, 0, 2));
        TextView a = tv(songArtist(x), 13, MUT, false);
        a.setMaxLines(1); a.setEllipsize(android.text.TextUtils.TruncateAt.END);
        c.addView(a, lp(s(210), -2));
        c.setLayoutParams(lpM(-2, -2, 0, 0, 18, 8));
        c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            playQueueFromList(ctx, ctx.indexOf(x), mode);
        }});
        c.setOnLongClickListener(new View.OnLongClickListener() { public boolean onLongClick(View v) {
            songMenu(x); return true;
        }});
        return c;
    }
    View albumCard(final Item it, final boolean playlist) {
        LinearLayout c = col();
        pad(c, 16, 16, 16, 16);
        focusable(c, CARD, PHONE ? 26 : 18);
        ImageView iv = new ImageView(this);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        iv.setBackground(round(CARD2, 10));
        if (PHONE) clipRound(iv, 18);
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
        LinearLayout r = row(); r.setGravity(Gravity.CENTER_VERTICAL);
        android.widget.ProgressBar spin = new android.widget.ProgressBar(this);
        spin.setIndeterminate(true); spin.setFocusable(false);
        try { spin.setIndeterminateTintList(
            android.content.res.ColorStateList.valueOf(GREEN)); } catch (Exception ignored) {}
        r.addView(spin, lp(s(40), s(40)));
        TextView v = tv(msg, 16, MUT, false);
        r.addView(v, lpM(-2, -2, 14, 0, 0, 0));
        r.setLayoutParams(lpM(-2, -2, 0, 20, 0, 20));
        r.setAlpha(0f);
        r.animate().alpha(1f).setDuration(300).start();
        return r;
    }



    // ---------- Rolagem infinita recomendada (sem repetir) ----------
    String feedKey(String id, String title, String extra) {
        return nz(id) + "|" + nz(title).toLowerCase(Locale.ROOT).trim()
            + "|" + nz(extra).toLowerCase(Locale.ROOT).trim();
    }
    void attachInfiniteMusic(final ScrollView sv, LinearLayout body) {
        body.addView(sectionTitle("Pra você"));
        final TextView reason = tv("", 14, MUT, false);
        body.addView(reason, lpM(-1, -2, 4, 0, 0, 14));
        final LinearLayout grid = col();
        body.addView(grid);
        final LinearLayout loadSlot = col();
        body.addView(loadSlot);
        final List<String[]> queries = new ArrayList<>(); // {busca, motivo}
        if (taste != null && taste.enabled()) {
            for (String a : taste.topArtists(4))
                queries.add(new String[]{a + " hits oficial",
                    "Porque você ouve " + a});
            for (String t : taste.topMusicTerms(3))
                queries.add(new String[]{t + " brasileiro oficial",
                    "Do seu estilo: " + t});
        }
        String[][] explore = {
            {"hits brasil oficial", "Em alta no Brasil"},
            {"trap brasileiro oficial", "Pra explorar: trap BR"},
            {"sertanejo hits oficial", "Pra explorar: sertanejo"},
            {"funk hits oficial", "Pra explorar: funk"},
            {"pagode hits oficial", "Pra explorar: pagode"},
            {"pop hits oficial", "Novidades pop"},
            {"hip hop hits oficial", "Pra explorar: hip-hop"},
            {"R&B hits oficial", "Pra explorar: R&B"},
            {"rock hits oficial", "Pra explorar: rock"},
            {"forro piseiro hits oficial", "Pra explorar: forró"},
            {"lofi chill oficial", "Pra relaxar"},
            {"anos 2000 hits oficial", "Clássicos pra redescobrir"}};
        for (String[] e : explore) queries.add(e);
        final int[] page = {0};
        final boolean[] loading = {false};
        final Runnable[] load = new Runnable[1];
        load[0] = new Runnable() { public void run() {
            if (loading[0] || !screen.equals("music")) return;
            loading[0] = true;
            loadSlot.removeAllViews();
            loadSlot.addView(loadingRow("Buscando mais pra você…"));
            final String[] q = queries.get(page[0] % queries.size());
            final int pg = page[0]++;
            searchSongs(q[0], 28, new Cb<List<Song>>() {
                public void ok(List<Song> songs) {
                    loading[0] = false;
                    loadSlot.removeAllViews();
                    if (!screen.equals("music")) return;
                    List<Song> fresh = new ArrayList<>();
                    if (songs != null) for (Song x : songs) {
                        String k = feedKey(x.id, songTitle(x), songArtist(x));
                        if (feedSeenSongs.add(k)) fresh.add(x);
                    }
                    // Gosto manda, com pitada de exploracao: score
                    // do perfil + jitter pequeno p/ nao travar sempre
                    // nos mesmos artistas.
                    final java.util.Random rnd =
                        new java.util.Random(1234L + pg * 97L);
                    Collections.sort(fresh, new Comparator<Song>() {
                        public int compare(Song a, Song b) {
                            double sa = (taste == null ? 0
                                : taste.scoreSong(a.title, a.artist))
                                + rnd.nextDouble() * 0.35;
                            double sb = (taste == null ? 0
                                : taste.scoreSong(b.title, b.artist))
                                + rnd.nextDouble() * 0.35;
                            return sb > sa ? 1 : sb < sa ? -1 : 0;
                        }});
                    int take = Math.min(12, fresh.size());
                    for (int i = 0; i < take; i++) {
                        Song x = fresh.get(i);
                        feedSongsAll.add(x);
                        grid.addView(songRowCompact(x, feedSongsAll,
                            feedSongsAll.size()),
                            lpM(-1, -2, 0, 0, 0, 10));
                    }
                    if (take > 0) reason.setText(q[1]);
                    // Fonte repetida/esgotada: tenta a proxima sozinho
                    if (take < 6 && pg < queries.size() * 3) load[0].run();
                }});
        }};
        sv.setOnScrollChangeListener(new View.OnScrollChangeListener() {
            public void onScrollChange(View v, int x, int y, int ox, int oy) {
                View child = sv.getChildAt(0);
                if (child == null) return;
                if (child.getHeight() - (y + sv.getHeight()) < s(1000))
                    load[0].run();
            }});
        load[0].run();
    }
    String genreEn(String pt) {
        if (pt == null) return null;
        String x = pt.trim().toLowerCase(Locale.ROOT);
        if (x.contains("ação") || x.contains("acao")) return "Action";
        if (x.contains("comédia") || x.contains("comedia")) return "Comedy";
        if (x.contains("drama")) return "Drama";
        if (x.contains("anima")) return "Animation";
        if (x.contains("terror")) return "Horror";
        if (x.contains("romance")) return "Romance";
        if (x.contains("fic")) return "Science Fiction";
        if (x.contains("suspense")) return "Thriller";
        if (x.contains("crime")) return "Crime";
        if (x.contains("aventura")) return "Adventure";
        if (x.contains("fam")) return "Family";
        if (x.contains("fantasia")) return "Fantasy";
        if (x.contains("document")) return "Documentary";
        if (x.contains("mist")) return "Mystery";
        if (x.contains("guerra")) return "War";
        if (x.contains("faroeste")) return "Western";
        return null;
    }
    View feedPosterCard(final Item it) {
        LinearLayout c = col();
        focusable(c, 0xFF1F1F1F, PHONE ? 24 : 10);
        pad(c, 8, 8, 8, 12);
        ImageView iv = new ImageView(this);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        iv.setBackground(round(CARD2, 8));
        if (PHONE) clipRound(iv, 18);
        c.addView(iv, lp(-1, PHONE ? s(300) : s(330)));
        loadImg(iv, it.image, s(220));
        TextView t = tv(it.title, 15, TXT, true);
        t.setMaxLines(1); t.setEllipsize(android.text.TextUtils.TruncateAt.END);
        c.addView(t, lpM(-1, -2, 4, 10, 0, 2));
        TextView sub = tv(it.sub, 12, MUT, false);
        sub.setMaxLines(1); sub.setEllipsize(android.text.TextUtils.TruncateAt.END);
        c.addView(sub, lpM(-1, -2, 4, 0, 0, 0));
        c.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { showJamDetail(it); } });
        return c;
    }
    // Descobrir: fileiras por topico, a maior variedade possivel.
    // Carrega mais topicos ao rolar; no fim do catalogo de topicos
    // volta paginando (skip) os generos. Nada repete na sessao:
    // feedSeenVideos guarda tudo que ja apareceu nesta tela.
    // Doramas curados (so catalogo/recomendacao; capas e dados
    // vem do Cinemeta na hora, nada hospedado no app). Ordem =
    // fama/popularidade, classicos e atuais misturados.
    static final String[] DORAMAS_FAMOSOS = {
        "Squid Game", "Crash Landing on You", "Queen of Tears",
        "Goblin", "Descendants of the Sun", "Reply 1988",
        "Hospital Playlist", "Vincenzo", "Itaewon Class",
        "Hotel Del Luna", "Business Proposal", "Our Beloved Summer",
        "Twenty-Five Twenty-One", "Hometown Cha-Cha-Cha",
        "It's Okay to Not Be Okay", "My Demon",
        "The King's Affection", "Lovely Runner",
        "Marry My Husband", "Boys Over Flowers", "The Heirs",
        "My Love from the Star", "W: Two Worlds Apart",
        "Strong Woman Do Bong-soon",
        "What's Wrong with Secretary Kim", "Start-Up",
        "Move to Heaven", "Extraordinary Attorney Woo",
        "All of Us Are Dead", "Sweet Home", "The Glory",
        "King the Land", "Alchemy of Souls", "Mr. Queen",
        "True Beauty", "Nevertheless", "Pinocchio",
        "Weightlifting Fairy Kim Bok-joo", "Fight for My Way",
        "Because This Is My First Life"};
    static final String[] DORAMAS_NETFLIX = {
        "Squid Game", "All of Us Are Dead", "Sweet Home",
        "The Glory", "My Name", "D.P.", "Hellbound",
        "Extraordinary Attorney Woo", "Business Proposal",
        "Crash Landing on You", "Queen of Tears",
        "Hometown Cha-Cha-Cha", "Twenty-Five Twenty-One",
        "Our Beloved Summer", "My Demon", "King the Land",
        "Gyeongseong Creature", "Parasyte: The Grey",
        "Mask Girl", "Celebrity", "The Silent Sea",
        "Juvenile Justice", "Love Alarm", "Nevertheless",
        "Little Women", "Narco-Saints", "Money Heist: Korea",
        "Crash Course in Romance", "Doctor Slump",
        "The 8 Show", "Hierarchy", "Mr. Plankton",
        "When the Phone Rings", "The Trunk",
        "See You in My 19th Life", "A Time Called You",
        "Doona!", "Daily Dose of Sunshine", "Song of the Bandits",
        "The Good Bad Mother"};
    // Busca cada titulo no catalogo e monta a fileira na ordem
    // curada (quem nao achar no catalogo simplesmente nao entra).
    void loadDoramaRow(final LinearLayout slot, final String title,
            final String[] titles, final Runnable done) {
        final Item[] found = new Item[titles.length];
        final int[] left = {titles.length};
        for (int i = 0; i < titles.length; i++) {
            final int at = i;
            final String want = titles[i];
            String url = "https://v3-cinemeta.strem.io/catalog/series"
                + "/top/search=" + enc(want) + ".json";
            getJson(url, new Cb<JSONObject>() { public void ok(JSONObject o) {
                try {
                    JSONArray metas = o == null ? null
                        : o.optJSONArray("metas");
                    Item best = null;
                    if (metas != null) for (int j = 0; j < metas.length(); j++) {
                        Item it = parseMeta(metas.optJSONObject(j), "series");
                        if (it.id.isEmpty() || it.image.isEmpty()) continue;
                        if (best == null) best = it;
                        String a = it.title.toLowerCase(Locale.US);
                        String b = want.toLowerCase(Locale.US);
                        if (a.equals(b) || a.startsWith(b)) { best = it; break; }
                    }
                    found[at] = best;
                } catch (Exception ignored) {}
                if (--left[0] == 0) {
                    if (screen.equals("lilcine")) {
                        List<Item> row = new ArrayList<>();
                        Set<String> seen = new HashSet<>();
                        for (Item it : found)
                            if (it != null && seen.add(it.id)) row.add(it);
                        if (!row.isEmpty()) addPosterRow(slot, title, row);
                    }
                    done.run();
                }
            }});
        }
    }
    void attachInfiniteCine(final ScrollView sv, LinearLayout body) {
        body.addView(sectionTitle("Descobrir"));
        final LinearLayout grid = col();
        body.addView(grid);
        final LinearLayout loadSlot = col();
        body.addView(loadSlot);
        // {titulo, tipo, genero EN ou "search:termo" ou ""}
        final List<String[]> topics = new ArrayList<>();
        if (taste != null && taste.enabled()) {
            for (String g : taste.topVideoGenres(3)) {
                String en = genreEn(g);
                if (en != null) {
                    topics.add(new String[]{"Porque você assiste " + genrePt(en), "movie", en});
                    topics.add(new String[]{"Séries de " + genrePt(en), "series", en});
                }
            }
        }
        String[][] all = {
            {"Filmes em alta", "movie", ""},
            {"Séries em alta", "series", ""},
            {"Doramas mais famosos", "series", "doramas:famosos"},
            {"Doramas da Netflix", "series", "doramas:netflix"},
            {"Doramas e K-dramas", "series", "search:korean"},
            {"Ação", "movie", "Action"},
            {"Séries de ação", "series", "Action"},
            {"Terror", "movie", "Horror"},
            {"Natal", "movie", "search:christmas"},
            {"Comédia", "movie", "Comedy"},
            {"Séries de comédia", "series", "Comedy"},
            {"Romance", "movie", "Romance"},
            {"Séries de romance", "series", "Romance"},
            {"Ficção científica", "movie", "Science Fiction"},
            {"Séries de ficção", "series", "Science Fiction"},
            {"Anime e animação", "series", "Animation"},
            {"Animação pra família", "movie", "Animation"},
            {"Documentários", "movie", "Documentary"},
            {"Séries documentais", "series", "Documentary"},
            {"Família", "movie", "Family"},
            {"Suspense", "movie", "Thriller"},
            {"Séries de suspense", "series", "Thriller"},
            {"Crime", "movie", "Crime"},
            {"Séries policiais", "series", "Crime"},
            {"Aventura", "movie", "Adventure"},
            {"Fantasia", "movie", "Fantasy"},
            {"Séries de fantasia", "series", "Fantasy"},
            {"Faroeste", "movie", "Western"},
            {"Guerra", "movie", "War"},
            {"Musicais", "movie", "Musical"},
            {"Música e shows", "movie", "Music"},
            {"Drama", "movie", "Drama"},
            {"Séries de drama", "series", "Drama"},
            {"Mistério", "movie", "Mystery"},
            {"Séries de mistério", "series", "Mystery"},
            {"História", "movie", "History"},
            {"Biografias", "movie", "Biography"},
            {"Esporte", "movie", "Sport"},
            {"Super-heróis", "movie", "search:superhero"},
            {"Zumbis", "movie", "search:zombie"},
            {"Vampiros", "movie", "search:vampire"},
            {"Espaço", "movie", "search:space"},
            {"Máfia", "movie", "search:mafia"},
            {"Seul", "series", "search:seoul"},
            {"Novelas", "series", "search:novela"},
            {"Clássicos", "movie", "search:classic"},
            {"Anos 80", "movie", "search:1985"},
            {"Anos 90", "movie", "search:1995"},
            {"Pra maratonar", "series", "Drama"},
            {"Terror em série", "series", "Horror"},
            {"Aventura em família", "movie", "Adventure"},
            {"Romance de época", "movie", "search:period romance"}};
        for (String[] t : all) topics.add(t);
        final java.util.Map<String, Integer> skips = new java.util.HashMap<>();
        final int[] next = {0};
        final int[] inFlight = {0};
        final Runnable[] loadMore = new Runnable[1];
        loadMore[0] = new Runnable() { public void run() {
            if (!screen.equals("lilcine") || inFlight[0] >= 4) return;
            loadSlot.removeAllViews();
            loadSlot.addView(loadingRow("Carregando…"));
            for (int n = 0; n < 4; n++) {
                final String[] topic = topics.get(next[0] % topics.size());
                final int round = next[0] / topics.size();
                next[0]++;
                final String type = topic[1], spec = topic[2];
                final String key = type + "|" + spec;
                int skip = skips.containsKey(key) ? skips.get(key) : 0;
                if (spec.startsWith("doramas:")) {
                    if (round > 0) continue;
                    final LinearLayout dslot = col();
                    grid.addView(dslot);
                    inFlight[0]++;
                    final String dtitle = topic[0];
                    loadDoramaRow(dslot, dtitle,
                        spec.equals("doramas:netflix")
                            ? DORAMAS_NETFLIX : DORAMAS_FAMOSOS,
                        new Runnable() { public void run() {
                            inFlight[0]--;
                            if (inFlight[0] == 0) loadSlot.removeAllViews();
                        }});
                    continue;
                }
                String url;
                if (spec.startsWith("search:")) {
                    if (round > 0) continue; // busca nao pagina
                    url = "https://v3-cinemeta.strem.io/catalog/" + type
                        + "/top/search=" + enc(spec.substring(7)) + ".json";
                } else {
                    skips.put(key, skip + 100);
                    url = "https://v3-cinemeta.strem.io/catalog/" + type + "/top/"
                        + (spec.isEmpty() ? "" : "genre=" + enc(spec) + "&")
                        + "skip=" + skip + ".json";
                }
                final LinearLayout slot = col();
                grid.addView(slot);
                inFlight[0]++;
                final String title = round == 0 ? topic[0]
                    : topic[0] + " · mais";
                getJson(url, new Cb<JSONObject>() { public void ok(JSONObject o) {
                    inFlight[0]--;
                    if (inFlight[0] == 0) loadSlot.removeAllViews();
                    if (!screen.equals("lilcine")) return;
                    JSONArray metas = o == null ? null : o.optJSONArray("metas");
                    List<Item> fresh = new ArrayList<>();
                    if (metas != null) for (int i = 0; i < metas.length()
                            && fresh.size() < 20; i++) {
                        Item it = parseMeta(metas.optJSONObject(i), type);
                        if (it.id.isEmpty() || it.image.isEmpty()) continue;
                        if (feedSeenVideos.add(feedKey(it.id, it.title, type)))
                            fresh.add(it);
                    }
                    if (!fresh.isEmpty()) addPosterRow(slot, title, fresh);
                    else if (next[0] < topics.size() * 3) loadMore[0].run();
                }});
            }
        }};
        sv.setOnScrollChangeListener(new View.OnScrollChangeListener() {
            public void onScrollChange(View v, int x, int y, int ox, int oy) {
                View child = sv.getChildAt(0);
                if (child == null) return;
                if (child.getHeight() - (y + sv.getHeight()) < s(1400))
                    loadMore[0].run();
            }});
        loadMore[0].run();
    }
    // Celular: botoes do detalhe empilhados em largura total,
    // nenhum cortando na direita (foto dele 16/12).
    void stackPhoneActions(LinearLayout... rows) {
        if (!PHONE) return;
        for (LinearLayout r : rows) {
            r.setOrientation(LinearLayout.VERTICAL);
            for (int i = 0; i < r.getChildCount(); i++) {
                View b = r.getChildAt(i);
                if (b instanceof TextView)
                    ((TextView) b).setGravity(Gravity.CENTER);
                b.setLayoutParams(lpM(-1, -2, 0, 0, 0, 12));
            }
        }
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
        if (PHONE) {
            page.addView(tv(greeting() + ",", 20, MUT, false));
            page.addView(tv(taste.profileName(), 42, TXT, true),
                lpM(-2, -2, 0, 2, 0, 4));
            page.addView(tv("Música, cinema e TV num lugar só, sem login.",
                15, MUT, false), lpM(-1, -2, 0, 0, 0, 20));
            LinearLayout sp = row();
            sp.setGravity(Gravity.CENTER_VERTICAL);
            sp.setBackground(glass(44));
            pad(sp, 30, 20, 16, 20);
            focusable(sp, CARD, 44);
            TextView spt = tv("⌕  Buscar música, filme, canal…", 17, MUT, false);
            sp.addView(spt, lpM(0, -2, 0, 0, 0, 0));
            ((LinearLayout.LayoutParams) spt.getLayoutParams()).weight = 1;
            TextView spIcon = tv("♪", 20, Color.BLACK, true);
            spIcon.setGravity(Gravity.CENTER);
            spIcon.setBackground(round(GREEN, 100));
            sp.addView(spIcon, lp(s(58), s(58)));
            sp.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { go("search"); } });
            page.addView(sp, lpM(-1, -2, 0, 0, 0, 22));
            LinearLayout chips = row();
            String[][] chipDefs = {{"Tudo", "home"}, {"Música", "music"},
                {"Lil Cine", "lilcine"}, {"TV ao vivo", "tv"}, {"Rádio", "radio"}};
            for (int ci = 0; ci < chipDefs.length; ci++) {
                final String dest = chipDefs[ci][1];
                TextView chip = tv(chipDefs[ci][0], 15,
                    ci == 0 ? Color.BLACK : TXT, true);
                pad(chip, 26, 12, 26, 12);
                chip.setBackground(ci == 0 ? round(GREEN, 40) : glass(40));
                focusable(chip, ci == 0 ? GREEN : CARD, 40);
                chip.setOnClickListener(new View.OnClickListener() {
                    public void onClick(View v) { if (!dest.equals("home")) go(dest); } });
                chips.addView(chip, lpM(-2, -2, 0, 0, 12, 0));
            }
            page.addView(hRow(chips), lpM(-1, -2, 0, 0, 0, 22));
        }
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
            public void onClick(View v) { go("lilcine"); } });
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
        List<Item> cont = cineContinueItems();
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
                cineRow(slot, null,
                    lastV != null && !lastV.isEmpty()
                        ? "Porque você assistiu " + lastV
                        : "Feito pra você · " + genrePt(g),
                    "movie", "top", g, false);
            }
        }
        ScrollView sv = new ScrollView(this);
        if (!PHONE) sv.setBackgroundColor(BG);
        sv.setFillViewport(true);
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
                t.addView(tv(it.sub, 16, 0xFFE8E8E8, false));
                heroSlot.addView(t, new FrameLayout.LayoutParams(-1, -1));
                // Destaque da home abre o Lil Cine, nao o filme dele.
                heroSlot.setOnClickListener(new View.OnClickListener() {
                    public void onClick(View v) { go("lilcine"); } });
            }
        });
    }

    // ---------- MÚSICA (grade editorial) ----------
    void showMusic() {
        screen = "music";
        warmInvidious();
        LinearLayout hero = col();
        if (!PHONE) hero.setBackgroundColor(BG);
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
        if (PHONE) {
            LinearLayout chips = row();
            String[] chipLabels = {"Pra você", "Trap", "R&B", "Brasil", "Playlists"};
            for (int ci = 0; ci < chipLabels.length; ci++) {
                final int cIdx = ci;
                TextView chip = tv(chipLabels[ci], 15,
                    ci == 0 ? Color.BLACK : TXT, true);
                pad(chip, 26, 12, 26, 12);
                chip.setBackground(ci == 0 ? round(GREEN, 40) : glass(40));
                focusable(chip, ci == 0 ? GREEN : CARD, 40);
                chip.setOnClickListener(new View.OnClickListener() {
                    public void onClick(View v) {
                        if (cIdx == 4) { go("playlists"); return; }
                        if (cIdx == 0) { showMusic(); return; }
                        searchQueries.put("music", cIdx == 1 ? "trap brasileiro"
                            : cIdx == 2 ? "R&B" : "hits brasil");
                        showSearchMode("music");
                    }});
                chips.addView(chip, lpM(-2, -2, 0, 0, 12, 0));
            }
            hero.addView(hRow(chips), lpM(-1, -2, 0, 16, 0, 4));
        }
        ScrollView sv = new ScrollView(this);
        if (!PHONE) sv.setBackgroundColor(BG2);
        sv.setFillViewport(true);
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
        attachInfiniteMusic(sv, body);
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
        r.addView(t, lpM(0, -2, 16, 0, 8, 0));
        ((LinearLayout.LayoutParams) t.getLayoutParams()).weight = 1;
        r.addView(clipIconView(x), lpM(-2, -2, 0, 0, 10, 0));
        r.addView(tv(fmtTime(x.duration * 1000L), 13, MUT, false));
        r.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            playQueueFromList(ctx, ctx.indexOf(x), mode);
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
    // Cache de ids curtidos: isLiked era chamado por candidata na
    // pontuacao da fila e parseava o JSON inteiro a cada chamada.
    volatile java.util.Set<String> likedIdCache = null;
    boolean isLiked(Song x) {
        if (x == null || x.id == null) return false;
        if (likedIdCache == null) synchronized (this) {
            if (likedIdCache == null) {
                java.util.Set<String> c = new java.util.HashSet<>();
                for (Song y : likedSongs()) if (y.id != null) c.add(y.id);
                likedIdCache = c;
            }
        }
        return likedIdCache.contains(x.id);
    }
    void toggleLike(Song x) {
        List<Song> l = likedSongs();
        boolean found = false;
        for (int i = 0; i < l.size(); i++) if (l.get(i).id.equals(x.id)) { l.remove(i); found = true; break; }
        if (!found) l.add(0, x);
        saveSongList("liked", l); likedIdCache = null;
        if (taste != null) taste.recordSong(x.id, songTitle(x), songArtist(x), x.album,
            found ? -2.0 : 3.0, found ? "unlike" : "like");
        toast(found ? "Removida das curtidas" : "Adicionada às curtidas ♥");
        refreshPlayerBar();
    }
    void addHistory(Song x) {
        if (suppressHistoryOnce) { suppressHistoryOnce = false; return; }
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
        final String[] opts = {"⏭ Tocar a seguir", "＋ Adicionar à fila",
            "☰ Ver fila", isLiked(x) ? "♥ Remover das curtidas" : "♥ Curtir",
            "＋ Adicionar a playlist", "◎ Rádio desta música",
            "♟ Rádio do artista", "◎ Ver álbum", "♟ Ver artista",
            isDownloaded(x) ? "✓ Baixada (remover download)" : "⇩ Baixar para ouvir offline",
            "↗ Compartilhar"};
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle(songTitle(x) + " — " + songArtist(x))
            .setItems(opts, new android.content.DialogInterface.OnClickListener() {
                public void onClick(android.content.DialogInterface d, int w) {
                    if (w == 0) playNextInQueue(x);
                    else if (w == 1) addToQueue(x);
                    else if (w == 2) showQueue();
                    else if (w == 3) toggleLike(x);
                    else if (w == 4) addToPlaylistDialog(x);
                    else if (w == 5) startSongRadio(x);
                    else if (w == 6) startArtistRadio(songArtist(x));
                    else if (w == 7) openSongAlbum(x);
                    else if (w == 8) openSongArtist(x);
                    else if (w == 9) { if (isDownloaded(x)) removeDownload(x); else downloadSong(x); }
                    else if (w == 10) shareSong(x);
                }
            }).show();
    }
    void openSongAlbum(Song x) {
        if (x.albumId != null && !x.albumId.isEmpty()) {
            Item it = new Item(); it.id = x.albumId; it.title = x.album; it.image = x.image; it.sub = x.artist;
            showAlbum(it);
        } else searchSongs(songArtist(x) + " " + nz(x.album) + " album", 12,
            new Cb<List<Song>>() { public void ok(List<Song> songs) {
                if (songs == null || songs.isEmpty()) { toast("Álbum não encontrado."); return; }
                List<Song> one = new ArrayList<>(); one.add(x); playQueue(one, 0, MODE_RADIO);
            }});
    }
    void openSongArtist(final Song x) {
        if (x.artistId != null && !x.artistId.isEmpty()) {
            Item it = new Item(); it.id = x.artistId; it.title = songArtist(x); it.image = x.image;
            showArtist(it); return;
        }
        // Sem id do artista: busca os hits dele e abre como lista.
        searchSongs(songArtist(x) + " official audio", 20, new Cb<List<Song>>() {
            public void ok(List<Song> songs) {
                if (songs == null || songs.isEmpty()) { toast("Artista não encontrado."); return; }
                Item it = new Item(); it.id = ""; it.title = songArtist(x); it.image = x.image;
                pushBack(new Runnable() { public void run() { showMusic(); } });
                LinearLayout page = col(); pad(page, PHONE ? 36 : 64, 28, PHONE ? 36 : 64, 64);
                page.addView(detailHeader(x.image, "Artista", songArtist(x), songs.size() + " músicas", songs));
                LinearLayout body = col(); page.addView(body);
                showTrackList(body, songs, MODE_ORDERED);
                setContent(scrollPage(page), "artist");
            }});
    }
    void startSongRadio(Song x) {
        List<Song> one = new ArrayList<>(); one.add(x);
        playQueue(one, 0, MODE_RADIO);
        toast("Rádio de " + songTitle(x));
    }
    void startArtistRadio(final String artist) {
        if (artist == null || artist.trim().isEmpty()) return;
        searchSongs(artist + " official audio", 8, new Cb<List<Song>>() {
            public void ok(List<Song> songs) {
                if (songs == null || songs.isEmpty()) { toast("Artista não encontrado."); return; }
                playQueue(songs, 0, MODE_RADIO);
                toast("Rádio de " + artist);
            }});
    }
    void shareSong(Song x) {
        String txt = songTitle(x) + " — " + songArtist(x)
            + ("yt".equals(x.source) && x.id != null && x.id.length() == 11
                ? "\nhttps://www.youtube.com/watch?v=" + x.id : "");
        Intent i = new Intent(Intent.ACTION_SEND);
        i.setType("text/plain"); i.putExtra(Intent.EXTRA_TEXT, txt);
        try { startActivity(Intent.createChooser(i, "Compartilhar música")); }
        catch (Exception e) { toast(txt); }
    }
    // ---------- fila manual ----------
    Song queueCopy(Song x, boolean manual, String reason) {
        Song y = Song.fromJson(x.toJson());
        y.manualQueue = manual; y.queueReason = reason == null ? "" : reason;
        return y;
    }
    void ensureQueueStarted(Song x) {
        if (queue.isEmpty() || currentSong() == null) {
            List<Song> one = new ArrayList<>(); one.add(x);
            playQueue(one, 0, MODE_RADIO);
        }
    }
    void playNextInQueue(Song x) {
        if (queue.isEmpty() || currentSong() == null) { ensureQueueStarted(x); return; }
        // Remove duplicata futura da mesma faixa (manual vence).
        for (int i = queue.size() - 1; i > qIndex; i--)
            if (queue.get(i).id.equals(x.id)) queue.remove(i);
        queue.add(Math.min(qIndex + 1, queue.size()), queueCopy(x, true, "Você colocou a seguir"));
        saveQueueState(); refreshPlayerBar(); refreshUpNext();
        toast("A seguir: " + songTitle(x));
    }
    void addToQueue(Song x) {
        if (queue.isEmpty() || currentSong() == null) { ensureQueueStarted(x); return; }
        for (int i = qIndex + 1; i < queue.size(); i++)
            if (queue.get(i).id.equals(x.id) && queue.get(i).manualQueue) {
                toast("Já está na sua fila."); return; }
        // Manual entra antes do bloco automático: o que a pessoa
        // escolheu toca antes do que o algoritmo sugeriu.
        int at = queue.size();
        for (int i = qIndex + 1; i < queue.size(); i++)
            if (!queue.get(i).manualQueue) { at = i; break; }
        queue.add(at, queueCopy(x, true, "Você adicionou à fila"));
        saveQueueState(); refreshPlayerBar(); refreshUpNext();
        toast("Adicionada à fila: " + songTitle(x));
    }
    void removeFromQueue(int idx) {
        if (idx <= qIndex || idx >= queue.size()) return;
        Song gone = queue.remove(idx);
        saveQueueState(); refreshPlayerBar(); refreshUpNext();
        toast("Removida da fila: " + songTitle(gone));
        if (queue.size() - qIndex <= QUEUE_AHEAD_TARGET) ensureRelated();
    }
    void moveInQueue(int idx, int dir) {
        int to = idx + dir;
        if (idx <= qIndex || to <= qIndex || idx >= queue.size() || to >= queue.size()) return;
        Song x = queue.remove(idx); queue.add(to, x);
        saveQueueState(); refreshPlayerBar(); refreshUpNext();
    }
    void clearUpcomingQueue() {
        while (queue.size() > qIndex + 1) queue.remove(queue.size() - 1);
        saveQueueState(); refreshPlayerBar(); refreshUpNext();
        toast("Fila limpa.");
        ensureRelated();
    }
    void saveQueueAsPlaylist() {
        if (queue.isEmpty()) { toast("Fila vazia."); return; }
        textInputDialog("Nome da playlist", "Minha fila", new Cb<String>() {
            public void ok(String name) {
                if (name == null || name.trim().isEmpty()) return;
                Map<String, List<Song>> m = localPlaylists();
                List<Song> l = new ArrayList<>();
                for (Song x : queue) l.add(queueCopy(x, false, ""));
                m.put(name.trim(), l); savePlaylists(m);
                toast("Playlist \"" + name.trim() + "\" salva com " + l.size() + " músicas");
            }});
    }
    void smartShuffleUpcoming() {
        if (queue.size() - qIndex <= 2) { toast("Poucas músicas na fila para embaralhar."); return; }
        List<Song> manual = new ArrayList<>(), auto = new ArrayList<>();
        for (int i = qIndex + 1; i < queue.size(); i++)
            (queue.get(i).manualQueue ? manual : auto).add(queue.get(i));
        Collections.shuffle(auto, new Random());
        List<Song> diversified = diverseRadio(new ArrayList<>(auto));
        // diverseRadio limita a 28: o excedente volta pro fim,
        // nunca some da fila.
        for (Song x : auto) if (!diversified.contains(x)) diversified.add(x);
        auto = diversified;
        while (queue.size() > qIndex + 1) queue.remove(queue.size() - 1);
        queue.addAll(manual); queue.addAll(auto);
        shuffle = true;
        saveQueueState(); refreshPlayerBar(); refreshUpNext();
        toast("Aleatório inteligente ligado");
    }
    void saveQueueState() {
        try {
            JSONArray a = new JSONArray();
            int from = Math.max(0, qIndex - 5);
            for (int i = from; i < queue.size() && a.length() < 80; i++) a.put(queue.get(i).toJson());
            prefs.edit().putString("queue_state", a.toString())
                .putInt("queue_index", qIndex - from)
                .putBoolean("queue_shuffle", shuffle)
                .putInt("queue_repeat", repeat).apply();
        } catch (Exception ignored) {}
    }
    void restoreQueueState() {
        try {
            List<Song> saved = loadSongList("queue_state");
            if (saved.isEmpty()) return;
            queue = saved;
            qIndex = Math.max(0, Math.min(prefs.getInt("queue_index", 0), queue.size() - 1));
            shuffle = prefs.getBoolean("queue_shuffle", false);
            repeat = prefs.getInt("queue_repeat", 0);
            nowKind = "music"; queueRestored = true;
        } catch (Exception ignored) {}
    }
    void showQueue() {
        if (queue.isEmpty()) { toast("Nenhuma música tocando."); return; }
        FrameLayout fr = new FrameLayout(this);
        fr.setBackground(PHONE ? auroraBg() : round(BG, 0));
        LinearLayout page = col();
        pad(page, PHONE ? 36 : 72, 34, PHONE ? 36 : 72, 48);
        LinearLayout head = row(); head.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout ht = col();
        ht.addView(tv("Fila", PHONE ? 38 : 44, TXT, true));
        int manual = 0;
        for (int i = qIndex + 1; i < queue.size(); i++) if (queue.get(i).manualQueue) manual++;
        ht.addView(tv((queue.size() - qIndex - 1) + " a seguir"
            + (manual > 0 ? " · " + manual + " escolhidas por você" : "")
            + (shuffle ? " · aleatório" : "")
            + (repeat == 2 ? " · repetir esta" : repeat == 1 ? " · repetir fila" : ""),
            15, MUT, false), lpM(-2, -2, 0, 4, 0, 0));
        head.addView(ht);
        LinearLayout sp = col(); head.addView(sp, lpM(0, 1, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) sp.getLayoutParams()).weight = 1;
        head.addView(ctrlBtn("✕ Fechar", 16, TXT, new View.OnClickListener() {
            public void onClick(View v) { closeOverlay(); }}));
        page.addView(head);
        LinearLayout actions = row(); actions.setGravity(Gravity.CENTER_VERTICAL);
        actions.addView(ctrlBtn("⇄ Aleatório inteligente", 15, shuffle ? GREEN : TXT,
            new View.OnClickListener() { public void onClick(View v) { smartShuffleUpcoming(); showQueue(); }}));
        actions.addView(ctrlBtn(repeat == 2 ? "↻ Repetir esta" : repeat == 1 ? "↻ Repetir fila" : "↻ Repetir",
            15, repeat > 0 ? GREEN : TXT, new View.OnClickListener() {
                public void onClick(View v) { repeat = (repeat + 1) % 3; saveQueueState(); showQueue(); }}),
            lpM(-2, -2, 12, 0, 0, 0));
        actions.addView(ctrlBtn("＋ Salvar como playlist", 15, TXT,
            new View.OnClickListener() { public void onClick(View v) { saveQueueAsPlaylist(); }}),
            lpM(-2, -2, 12, 0, 0, 0));
        actions.addView(ctrlBtn("Limpar a seguir", 15, 0xFFFF8A80,
            new View.OnClickListener() { public void onClick(View v) { clearUpcomingQueue(); showQueue(); }}),
            lpM(-2, -2, 12, 0, 0, 0));
        page.addView(hRow(actions), lpM(-1, -2, 0, 18, 0, 8));
        LinearLayout list = col();
        for (int i = Math.max(0, qIndex); i < queue.size(); i++) {
            final int idx = i; final Song x = queue.get(i);
            LinearLayout r = row(); r.setGravity(Gravity.CENTER_VERTICAL);
            pad(r, 16, 13, 16, 13);
            focusable(r, i == qIndex ? 0xFF12351F : CARD, PHONE ? 22 : 14);
            r.addView(tv(i == qIndex ? "▶" : String.valueOf(i - qIndex), 15,
                i == qIndex ? GREEN : MUT, true), lp(s(44), -2));
            ImageView iv = new ImageView(this);
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            if (PHONE) clipRound(iv, 14);
            r.addView(iv, lp(s(66), s(66))); loadImg(iv, x.image, s(66));
            LinearLayout t = col();
            TextView tt = tv(songTitle(x), 17, TXT, true);
            tt.setMaxLines(1); tt.setEllipsize(android.text.TextUtils.TruncateAt.END);
            t.addView(tt);
            String sub = songArtist(x);
            if (x.queueReason != null && !x.queueReason.isEmpty()) sub += " · " + x.queueReason;
            else if (x.manualQueue) sub += " · sua escolha";
            TextView aa = tv(sub, 13, x.manualQueue ? GREEN : MUT, false);
            aa.setMaxLines(1); aa.setEllipsize(android.text.TextUtils.TruncateAt.END);
            t.addView(aa);
            r.addView(t, lpM(0, -2, 16, 0, 8, 0));
            ((LinearLayout.LayoutParams) t.getLayoutParams()).weight = 1;
            r.addView(clipIconView(x), lpM(-2, -2, 0, 0, 10, 0));
            if (i > qIndex) {
                r.addView(ctrlBtn("↑", 17, TXT, new View.OnClickListener() {
                    public void onClick(View v) { moveInQueue(idx, -1); showQueue(); }}));
                r.addView(ctrlBtn("↓", 17, TXT, new View.OnClickListener() {
                    public void onClick(View v) { moveInQueue(idx, 1); showQueue(); }}));
                r.addView(ctrlBtn("✕", 17, 0xFFFF8A80, new View.OnClickListener() {
                    public void onClick(View v) { removeFromQueue(idx); showQueue(); }}));
            } else {
                r.addView(tv(isLiked(x) ? "♥" : "♡", 20, isLiked(x) ? GREEN : MUT, true));
            }
            r.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                if (idx == qIndex) { showExpanded(); return; }
                qIndex = idx; saveQueueState(); playCurrent(); ensureRelated(); showQueue();
            }});
            r.setOnLongClickListener(new View.OnLongClickListener() {
                public boolean onLongClick(View v) { songMenu(x); return true; }});
            list.addView(r, lpM(-1, -2, 0, 0, 0, 9));
        }
        page.addView(list);
        ScrollView sv = new ScrollView(this);
        sv.setFillViewport(true);
        sv.addView(page, new ViewGroup.LayoutParams(-1, -2));
        fr.addView(sv, new FrameLayout.LayoutParams(-1, -1));
        overlayKind = "queue";
        showOverlay(fr);
    }
    // ---------- download/offline ----------
    java.io.File downloadFile(Song x) {
        java.io.File dir = new java.io.File(getExternalFilesDir(null), "musicas");
        if (!dir.exists()) dir.mkdirs();
        String safe = (x.id == null ? "musica" : x.id).replaceAll("[^A-Za-z0-9_-]", "_");
        return new java.io.File(dir, safe + ".audio");
    }
    boolean isDownloaded(Song x) {
        if (x == null) return false;
        java.io.File f = downloadFile(x);
        return f.exists() && f.length() > 100000;
    }
    void removeDownload(Song x) {
        try { downloadFile(x).delete(); } catch (Exception ignored) {}
        toast("Download removido.");
    }
    void downloadSong(final Song x) {
        toast("Baixando " + songTitle(x) + "…");
        if (!"yt".equals(x.source)) {
            String u = streamUrl(x);
            if (u == null) { toast("Não consegui baixar esta música."); return; }
            List<Cand> one = new ArrayList<>(); one.add(new Cand(u, "jiosaavn"));
            downloadFromCands(x, one); return;
        }
        resolveCandidates(x, new Cb<List<Cand>>() {
            public void ok(List<Cand> cands) { downloadFromCands(x, cands); }
        });
    }
    void downloadFromCands(final Song x, final List<Cand> cands) {
        if (cands == null || cands.isEmpty()) { toast("Não consegui baixar esta música."); return; }
        net.execute(new Runnable() { public void run() {
            boolean done = false;
            for (Cand c : cands) {
                java.io.File tmp = new java.io.File(downloadFile(x).getAbsolutePath() + ".tmp");
                try {
                    HttpURLConnection conn = (HttpURLConnection) new URL(c.url).openConnection();
                    conn.setConnectTimeout(10000); conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", c.ua != null ? c.ua
                        : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36");
                    if (conn.getResponseCode() >= 400) continue;
                    InputStream in = conn.getInputStream();
                    java.io.FileOutputStream out = new java.io.FileOutputStream(tmp);
                    byte[] buf = new byte[65536]; int n; long total = 0;
                    while ((n = in.read(buf)) > 0) { out.write(buf, 0, n); total += n; }
                    out.close(); in.close();
                    if (total > 100000 && tmp.renameTo(downloadFile(x))) { done = true; break; }
                    tmp.delete();
                } catch (Exception e) { try { tmp.delete(); } catch (Exception ignored) {} }
            }
            final boolean ok = done;
            ui.post(new Runnable() { public void run() {
                toast(ok ? "Baixada para ouvir offline: " + songTitle(x)
                         : "Não consegui baixar esta música.");
            }});
        }});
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


    // ---------- ajustes: grade de cards -> tela de cada menu ----------
    // A tela principal dos Ajustes segue a referencia dele (conta
    // a esquerda, banner + cards coloridos a direita); cada card
    // abre a tela propria do menu (settingsDetailOpen). Voltar na
    // tela do menu retorna a grade. Mexer numa opcao redesenha a
    // tela do menu (showSettings mantem o estado).
    int settingsCategory = 0;
    boolean settingsDetailOpen = false;
    String settingsFocusTag = null;
    View settingsValueRow(String tag, String label, String value, String sub,
            View.OnClickListener click) {
        LinearLayout r = col();
        r.setTag(tag);
        pad(r, 24, 18, 24, 18);
        focusable(r, CARD, 16);
        LinearLayout top = row();
        top.setGravity(Gravity.CENTER_VERTICAL);
        TextView name = tv(label, 17, TXT, true);
        name.setMaxLines(4);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        top.addView(name, lpM(0, -2, 0, 0, 18, 0));
        ((LinearLayout.LayoutParams) name.getLayoutParams()).weight = 1;
        TextView val = tv(value, 15, GREEN, true);
        val.setGravity(Gravity.RIGHT);
        val.setMaxLines(4);
        val.setEllipsize(android.text.TextUtils.TruncateAt.END);
        top.addView(val, lpM(PHONE ? s(250) : s(360), -2, 0, 0, 0, 0));
        r.addView(top);
        if (sub != null && !sub.isEmpty()) {
            TextView d = tv(sub, 13, MUT, false);
            d.setLineSpacing(0, 1.15f);
            r.addView(d, lpM(-1, -2, 0, 7, 0, 2));
        }
        if (click != null) r.setOnClickListener(click);
        return r;
    }
    View settingsInfo(String title, String body) {
        LinearLayout r = col();
        pad(r, 24, 18, 24, 18);
        r.setBackground(PHONE ? glass(22) : round(0xFF101A13, 16));
        r.addView(tv(title, 16, TXT, true));
        if (body != null && !body.isEmpty()) {
            TextView b = tv(body, 13, MUT, false);
            b.setLineSpacing(0, 1.15f);
            r.addView(b, lpM(-1, -2, 0, 7, 0, 2));
        }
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

    // ---------- addons: organizacao estilo Nuvio ----------
    // Instalar no topo, lista de instalados com selos e acoes por
    // addon (atualizar, subir/descer = prioridade, so dublados,
    // remover) e chave liga/desliga. Sem termo tecnico na tela.
    TextView addonBadge(String t, int bg, int fg) {
        TextView b = tv(t, 12, fg, true);
        pad(b, 16, 7, 16, 7);
        b.setBackground(round(bg, 40));
        b.setSingleLine(true);
        return b;
    }
    TextView addonAction(String label, int color, String tag,
            View.OnClickListener click) {
        TextView b = tv(label, 14, color, true);
        pad(b, 24, 12, 24, 12);
        focusable(b, CARD, 40);
        if (tag != null) b.setTag(tag);
        b.setOnClickListener(click);
        return b;
    }
    void addonStoreInfo(JSONObject a, JSONObject info) {
        try {
            a.put("version", info.optString("version"));
            a.put("catalogs", info.optInt("catalogs"));
            a.put("resources", info.optString("resources"));
            a.put("types", info.optString("types"));
            a.put("logo", info.optString("logo"));
        } catch (Exception ignored) {}
    }
    void addonInstallDialog(final boolean frost) {
        textInputDialog(frost ? "Seu link do FrostStream"
                : "Link do addon", "",
            new Cb<String>() { public void ok(final String val) {
                if (val.trim().isEmpty()) return;
                toast(frost ? "Conferindo FrostStream…" : "Conferindo addon…");
                addonValidate(val, new Cb<JSONObject>() {
                    public void ok(JSONObject info) {
                        if (info == null) {
                            toast(frost
                                ? "Link do FrostStream não respondeu. Gere de novo no site e cole inteiro."
                                : "Esse link não respondeu. Confira e tente de novo.");
                            return;
                        }
                        if (!frost && info.optBoolean("configurationRequired", false)) {
                            toast("Esse addon pede configuração: gere o link configurado na página dele e cole aqui.");
                            return;
                        }
                        try {
                            JSONArray cur = addonsStored();
                            String base = info.optString("base");
                            for (int j = 0; j < cur.length(); j++) {
                                JSONObject a = cur.optJSONObject(j);
                                if (a != null && cineManifestBase(
                                        a.optString("base")).equals(base)) {
                                    toast("Esse addon já está instalado.");
                                    return;
                                }
                            }
                            JSONObject a = new JSONObject();
                            String nm = frost ? "FrostStream" : info.optString("name");
                            a.put("name", nm);
                            a.put("base", base);
                            a.put("enabled", true);
                            a.put("dubbedOnly", frost
                                || cineDubbedOnlyOrigin(nm));
                            addonStoreInfo(a, info);
                            cur.put(a);
                            addonsSave(cur);
                            toast(nm + " instalado");
                        } catch (Exception ignored) {}
                        settingsFocusTag = frost ? "set_frost_add" : "set_addon_add";
                        showSettings();
                    }});
            }});
    }
    String addonTypesPlain(String types) {
        if (types == null) return "";
        StringBuilder b = new StringBuilder();
        if (types.contains("movie")) b.append("Filmes");
        if (types.contains("series")) {
            if (b.length() > 0) b.append(" · ");
            b.append("Séries");
        }
        if (types.contains("tv") || types.contains("channel")) {
            if (b.length() > 0) b.append(" · ");
            b.append("TV");
        }
        if (types.contains("anime")) {
            if (b.length() > 0) b.append(" · ");
            b.append("Anime");
        }
        return b.toString();
    }
    void addonsSettingsPage(LinearLayout page) {
        page.addView(tv("Addons", 30, TXT, true));
        page.addView(tv("Fontes de filmes e séries do Lil Cine. Quem está mais acima é procurado primeiro.",
            15, MUT, false), lpM(-1, -2, 0, 8, 0, 22));
        // Instalar no topo, igual ao Nuvio.
        addSettingsRow(page, settingsValueRow("set_addon_add",
            "+  Instalar addon", "Colar link",
            "Cole o link do addon. O app confere antes de instalar.",
            new View.OnClickListener() { public void onClick(View v) {
                addonInstallDialog(false);
            }}));
        // FrostStream exige link pessoal: pegar no site e colar.
        LinearLayout frost = row();
        frost.addView(addonAction("FrostStream: pegar meu link", TXT,
            "set_frost_get", new View.OnClickListener() {
                public void onClick(View v) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW,
                            Uri.parse("https://froststream.cc")));
                    } catch (Exception e) {
                        toast("Abra froststream.cc no navegador do celular.");
                    }
                }}));
        frost.addView(addonAction("FrostStream: colar meu link", TXT,
            "set_frost_add", new View.OnClickListener() {
                public void onClick(View v) { addonInstallDialog(true); }
            }), lpM(-2, -2, 14, 0, 0, 0));
        addSettingsRow(page, PHONE ? hRow(frost) : frost);

        final JSONArray stored = addonsStored();
        TextView head = tv("Addons instalados  ·  " + stored.length(),
            19, TXT, true);
        page.addView(head, lpM(-1, -2, 4, 18, 0, 14));
        if (stored.length() == 0)
            addSettingsRow(page, settingsInfo("Nenhum addon instalado",
                "Instale pelo link acima."));
        for (int i = 0; i < stored.length(); i++) {
            final int idx = i;
            JSONObject o = stored.optJSONObject(i);
            if (o == null) continue;
            final String aname = o.optString("name", "Addon");
            final boolean enabled = o.optBoolean("enabled", true);
            final boolean dubbedOnly = o.optBoolean("dubbedOnly", false);
            String host;
            try { host = new URL(cineManifestBase(o.optString("base"))).getHost(); }
            catch (Exception e) { host = o.optString("base"); }

            LinearLayout card = col();
            pad(card, 22, 18, 22, 18);
            card.setBackground(PHONE ? glass(20) : round(CARD, 18));
            LinearLayout top = row();
            top.setGravity(Gravity.CENTER_VERTICAL);
            String logo = o.optString("logo");
            if (!logo.isEmpty() && logo.startsWith("http")) {
                ImageView iv = new ImageView(this);
                iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
                iv.setBackground(round(CARD2, 16));
                top.addView(iv, lpM(s(76), s(76), 0, 0, 20, 0));
                loadImg(iv, logo, 160);
            } else {
                TextView av = tv(aname.isEmpty() ? "A"
                    : aname.substring(0, 1).toUpperCase(Locale.ROOT),
                    24, enabled ? 0xFF062B16 : MUT, true);
                av.setGravity(Gravity.CENTER);
                av.setBackground(round(enabled ? GREEN : CARD2, 18));
                top.addView(av, lpM(s(76), s(76), 0, 0, 20, 0));
            }
            LinearLayout mid = col();
            String ver = o.optString("version");
            TextView nm = tv(aname + (ver.isEmpty() ? "" : "  v" + ver),
                18, TXT, true);
            nm.setMaxLines(2);
            nm.setEllipsize(android.text.TextUtils.TruncateAt.END);
            mid.addView(nm);
            TextView hs = tv(host, 13, MUT, false);
            hs.setMaxLines(1);
            hs.setEllipsize(android.text.TextUtils.TruncateAt.END);
            mid.addView(hs, lpM(-1, -2, 0, 4, 0, 0));
            top.addView(mid, lpM(0, -2, 0, 0, 16, 0));
            ((LinearLayout.LayoutParams) mid.getLayoutParams()).weight = 1;
            TextView sw = tv(enabled ? "●  Ativo" : "○  Desativado",
                15, enabled ? 0xFF062B16 : MUT, true);
            pad(sw, 26, 13, 26, 13);
            sw.setBackground(round(enabled ? GREEN : CARD2, 40));
            focusable(sw, enabled ? GREEN : CARD2, 40);
            sw.setTag("set_addon" + idx);
            sw.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    try {
                        JSONObject a = stored.optJSONObject(idx);
                        a.put("enabled", !a.optBoolean("enabled", true));
                        addonsSave(stored);
                        toast(aname + (a.optBoolean("enabled", true)
                            ? " ativado" : " desativado"));
                    } catch (Exception ignored) {}
                    settingsFocusTag = "set_addon" + idx; showSettings();
                }});
            top.addView(sw);
            card.addView(top);

            LinearLayout badges = row();
            boolean anyBadge = false;
            if (o.optBoolean("builtin", false)) {
                badges.addView(addonBadge("Já vem no app", 0xFF123B22, GREEN));
                anyBadge = true;
            }
            if (dubbedOnly) {
                badges.addView(addonBadge("🇧🇷 Só dublados", 0xFF123B22, GREEN),
                    lpM(-2, -2, anyBadge ? 10 : 0, 0, 0, 0));
                anyBadge = true;
            }
            int cats = o.optInt("catalogs", -1);
            if (cats > 0) {
                badges.addView(addonBadge(cats + (cats == 1
                    ? " catálogo" : " catálogos"), CARD2, TXT),
                    lpM(-2, -2, anyBadge ? 10 : 0, 0, 0, 0));
                anyBadge = true;
            }
            String types = addonTypesPlain(o.optString("types"));
            if (!types.isEmpty()) {
                badges.addView(addonBadge(types, CARD2, TXT),
                    lpM(-2, -2, anyBadge ? 10 : 0, 0, 0, 0));
                anyBadge = true;
            }
            if (!enabled) {
                badges.addView(addonBadge("Desativado", CARD2, MUT),
                    lpM(-2, -2, anyBadge ? 10 : 0, 0, 0, 0));
                anyBadge = true;
            }
            if (anyBadge)
                card.addView(PHONE ? hRow(badges) : badges,
                    lpM(-1, -2, 0, 16, 0, 0));

            LinearLayout acts = row();
            acts.addView(addonAction("↻ Atualizar", TXT,
                "set_addontest" + idx, new View.OnClickListener() {
                    public void onClick(View v) {
                        toast("Atualizando " + aname + "…");
                        JSONObject a = stored.optJSONObject(idx);
                        addonValidate(a == null ? "" : a.optString("base"),
                            new Cb<JSONObject>() { public void ok(JSONObject info) {
                                if (info == null) {
                                    toast(aname + " não respondeu agora.");
                                    return;
                                }
                                try {
                                    JSONObject cur = stored.optJSONObject(idx);
                                    if (cur != null) {
                                        addonStoreInfo(cur, info);
                                        addonsSave(stored);
                                    }
                                } catch (Exception ignored) {}
                                toast(aname + " atualizado · "
                                    + info.optInt("catalogs") + " catálogos");
                                settingsFocusTag = "set_addontest" + idx;
                                showSettings();
                            }});
                    }}));
            if (idx > 0)
                acts.addView(addonAction("↑ Subir", TXT,
                    "set_addonup" + idx, new View.OnClickListener() {
                        public void onClick(View v) {
                            try {
                                JSONObject a = stored.optJSONObject(idx);
                                JSONObject b = stored.optJSONObject(idx - 1);
                                stored.put(idx - 1, a);
                                stored.put(idx, b);
                                addonsSave(stored);
                            } catch (Exception ignored) {}
                            settingsFocusTag = "set_addonup" + (idx - 1);
                            showSettings();
                        }}), lpM(-2, -2, 12, 0, 0, 0));
            if (idx < stored.length() - 1)
                acts.addView(addonAction("↓ Descer", TXT,
                    "set_addondn" + idx, new View.OnClickListener() {
                        public void onClick(View v) {
                            try {
                                JSONObject a = stored.optJSONObject(idx);
                                JSONObject b = stored.optJSONObject(idx + 1);
                                stored.put(idx + 1, a);
                                stored.put(idx, b);
                                addonsSave(stored);
                            } catch (Exception ignored) {}
                            settingsFocusTag = "set_addondn" + (idx + 1);
                            showSettings();
                        }}), lpM(-2, -2, 12, 0, 0, 0));
            acts.addView(addonAction(dubbedOnly ? "✓ Só dublados"
                    : "Só dublados", TXT, "set_addondub" + idx,
                new View.OnClickListener() { public void onClick(View v) {
                    try {
                        JSONObject a = stored.optJSONObject(idx);
                        a.put("dubbedOnly", !a.optBoolean("dubbedOnly", false));
                        addonsSave(stored);
                    } catch (Exception ignored) {}
                    settingsFocusTag = "set_addondub" + idx; showSettings();
                }}), lpM(-2, -2, 12, 0, 0, 0));
            acts.addView(addonAction("Remover", 0xFFFF8A80,
                "set_addonrm" + idx, new View.OnClickListener() {
                    public void onClick(View v) {
                        new android.app.AlertDialog.Builder(MainActivity.this)
                            .setTitle("Remover " + aname + "?")
                            .setMessage("Ele sai da lista. Dá pra instalar de novo pelo link.")
                            .setPositiveButton("Remover",
                                new android.content.DialogInterface.OnClickListener() {
                                    public void onClick(android.content.DialogInterface d, int w) {
                                        JSONArray next = new JSONArray();
                                        for (int j = 0; j < stored.length(); j++)
                                            if (j != idx) next.put(stored.optJSONObject(j));
                                        addonsSave(next);
                                        toast(aname + " removido");
                                        settingsFocusTag = "set_addon_add";
                                        showSettings();
                                    }})
                            .setNegativeButton("Cancelar", null).show();
                    }}), lpM(-2, -2, 12, 0, 0, 0));
            card.addView(PHONE ? hRow(acts) : acts, lpM(-1, -2, 0, 16, 0, 0));
            addSettingsRow(page, card);
        }
        addSettingsRow(page, settingsInfo("Fontes do app",
            "Torrentio (com seu Real-Debrid), HdHub, Brazuca, MediaFusion, "
            + "Pluto TV Brasil e Archive.org já entram sozinhos nas fontes."));
    }

    LinearLayout settingsPanel(int cat) {
        LinearLayout page = col();
        pad(page, 14, 2, 14, 48);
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
            page.addView(tv("Lil Cine", 30, TXT, true));
            page.addView(tv("Como os filmes e séries abrem: dublado ou legendado, qualidade e Pluto TV.",
                15, MUT, false), lpM(-1, -2, 0, 8, 0, 22));
            addSettingsRow(page, cycleRow("set_default_mode", "Modo padrão do filme",
                "set_default_mode", new String[]{"Dublado PT-BR", "Legendado"},
                "Qual botão vem primeiro no detalhe do título.", 0));
            addSettingsRow(page, cycleRow("set_quality", "Qualidade preferida",
                "set_quality",
                new String[]{"Automática", "4K primeiro", "Até 1080p", "Até 720p (leve)"},
                "Ordena as fontes e limita a resolução adaptativa. 720p economiza internet.",
                0));
            addSettingsRow(page, toggleRow("set_pluto_cine",
                "Pluto TV no Lil Cine", "pluto_cine",
                "Catálogo grátis dublado PT (com anúncios do serviço): fileiras, "
                + "busca e fonte no detalhe quando o título casa. Sem conta. "
                + "Os canais ficam em Ajustes > TV ao vivo.", true));
            if (hub != null) hub.addCineRows(page);
        } else if (cat == 2) {
            addonsSettingsPage(page);
        } else if (cat == 3) {
            page.addView(tv("Contas e fontes", 30, TXT, true));
            page.addView(tv("Suas contas e bibliotecas viram fontes no detalhe do filme. Tudo fica só neste aparelho.",
                15, MUT, false), lpM(-1, -2, 0, 8, 0, 22));
            addSettingsRow(page, settingsRow("Real-Debrid (token)", "rd_token", true,
                "Cole o token de real-debrid.com/apitoken (vazio desativa)",
                "Libera as fontes premium do Torrentio."));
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
        } else if (cat == 4) {
            page.addView(tv("Player de vídeo", 30, TXT, true));
            page.addView(tv("Como o filme, a série e a TV ao vivo tocam.",
                15, MUT, false), lpM(-1, -2, 0, 8, 0, 22));
            addSettingsRow(page, cycleRow("set_player", "Player de vídeo",
                "set_player",
                new String[]{"Interno Clássico (novo)", "Interno IPTV",
                    "Interno Cinema", "Interno Compacto", "Externo: VLC",
                    "Externo: MX Player", "Externo: Just Player",
                    "Externo: mpv", "Externo: escolher app"},
                "Clássico é o desenho limpo: título no topo, barra fina "
                + "com bolinha e ícones embaixo com play no centro. "
                + "Clássico/IPTV/Cinema/Compacto são interfaces do Lil Hub (motor Media3 + "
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
        } else if (cat == 5) {
            page.addView(tv("Legendas", 30, TXT, true));
            page.addView(tv("Como a legenda aparece no player de filme.",
                15, MUT, false), lpM(-1, -2, 0, 8, 0, 22));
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
                    cineApplySubStyle();
                    settingsFocusTag = "set_subsize"; showSettings();
                }}));
            int curBg = prefs.getInt("sub_bg", 0);
            addSettingsRow(page, settingsValueRow("set_subbg", "Fundo da legenda",
                curBg == 1 ? "Caixa escura" : curBg == 2 ? "Sombra" : "Sem fundo",
                "Ajuda a ler em cenas claras.",
                new View.OnClickListener() { public void onClick(View v) {
                    prefs.edit().putInt("sub_bg", (prefs.getInt("sub_bg", 0) + 1) % 3).apply();
                    cineApplySubStyle();
                    settingsFocusTag = "set_subbg"; showSettings();
                }}));
            boolean yellow = prefs.getInt("sub_color", TXT) != TXT;
            addSettingsRow(page, settingsValueRow("set_subcolor", "Cor da legenda",
                yellow ? "Amarela" : "Branca", "Cor do texto da legenda.",
                new View.OnClickListener() { public void onClick(View v) {
                    boolean y = prefs.getInt("sub_color", TXT) != TXT;
                    prefs.edit().putInt("sub_color", y ? TXT : 0xFFFFFF00).apply();
                    cineApplySubStyle();
                    settingsFocusTag = "set_subcolor"; showSettings();
                }}));
            int curPos = prefs.getInt("sub_pos", 0);
            addSettingsRow(page, settingsValueRow("set_subpos", "Posição da legenda",
                curPos == 1 ? "Meio" : curPos == 2 ? "Topo" : "Embaixo",
                "Onde a legenda aparece na tela do filme.",
                new View.OnClickListener() { public void onClick(View v) {
                    prefs.edit().putInt("sub_pos", (prefs.getInt("sub_pos", 0) + 1) % 3).apply();
                    cineApplySubStyle();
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
        } else if (cat == 6) {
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
            if (hub != null) hub.addMusicRows(page);
        } else if (cat == 7) {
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
            if (hub != null) hub.addTvRows(page);
        } else if (cat == 8) {
            page.addView(tv("Sobre", 30, TXT, true));
            page.addView(tv(PHONE ? "Lil Hub para celular, feito para o toque."
                : "Lil Hub para TV e projetor, feito para o controle.",
                15, MUT, false), lpM(-1, -2, 0, 8, 0, 22));
            addSettingsRow(page, settingsInfo("Lil Hub v" + appVersionName(),
                "Música, Lil Cine, TV ao vivo e rádio num lugar só. Sem conta, sem anúncios."));
            final String pendingUpdate = updater != null ? updater.pendingVersion() : "";
            addSettingsRow(page, settingsValueRow("set_update",
                "Procurar atualização",
                pendingUpdate.isEmpty() ? "v" + appVersionName()
                    : "Nova versão v" + pendingUpdate,
                pendingUpdate.isEmpty()
                    ? "O Lil Hub avisa aqui dentro quando sair uma versão nova. "
                      + "Toque para procurar agora."
                    : "Tem uma versão nova esperando. Toque para baixar e instalar "
                      + "por cima, sem perder suas coisas.",
                new View.OnClickListener() { public void onClick(View v) {
                    if (updater != null) updater.checkManual();
                }}));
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
        } else {
            if (hub != null) hub.settingsPanel(page, cat);
        }
        return page;
    }
    // ---------- ajustes: tela principal estilo referencia ----------
    // Painel da conta a esquerda (avatar, perfil/e-mail e botoes
    // embaixo), banner no topo a direita, grade de cards coloridos
    // grandes com icone e nome e fileira de baixo com o resto.
    // Mesmas categorias/funcoes de sempre, so a cara mudou.
    GradientDrawable settingsGrad(int c1, int c2, float r) {
        GradientDrawable g = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR, new int[]{c1, c2});
        g.setCornerRadius(s(r));
        return g;
    }
    void openSettingsCategory(int idx, String focusTag) {
        settingsCategory = idx;
        settingsDetailOpen = true;
        settingsFocusTag = focusTag;
        showSettings();
    }
    TextView settingsAccountButton(String tag, String label, boolean primary,
            View.OnClickListener click) {
        TextView b = tv(label, 15, primary ? Color.BLACK : TXT, true);
        b.setTag(tag);
        b.setId(View.generateViewId());
        b.setGravity(Gravity.CENTER);
        b.setMaxLines(2);
        b.setEllipsize(android.text.TextUtils.TruncateAt.END);
        pad(b, 16, 16, 16, 16);
        b.setBackground(primary ? settingsGrad(GREEN, 0xFF0E9F6E, 40)
            : round(0x2EFFFFFF, 40));
        focusable(b, primary ? GREEN : CARD2, 40);
        b.setOnClickListener(click);
        return b;
    }
    View settingsInfoPill(String label, String value) {
        LinearLayout r = row();
        r.setGravity(Gravity.CENTER);
        r.setBackground(round(0x1FFFFFFF, 40));
        pad(r, 20, 13, 20, 13);
        TextView l = tv(label + " : ", 11, MUT, true);
        l.setSingleLine(true);
        r.addView(l);
        TextView v = tv(value, 11, GREEN, true);
        v.setMaxLines(3);
        v.setEllipsize(android.text.TextUtils.TruncateAt.END);
        r.addView(v, lpM(0, -2, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) v.getLayoutParams()).weight = 1;
        return r;
    }
    LinearLayout settingsAccountPanel(final boolean logged, String email) {
        LinearLayout panel = col();
        panel.setBackground(settingsGrad(0xFF0E3325, 0xFF07130C, 26));
        if (PHONE) pad(panel, 34, 30, 34, 32); else pad(panel, 38, 34, 38, 34);
        // Avatar do perfil ativo com selo, igual a referencia.
        FrameLayout avatarWrap = new FrameLayout(this);
        String pn = taste.profileName();
        TextView avatar = tv(pn.isEmpty() ? "?"
            : pn.substring(0, 1).toUpperCase(Locale.ROOT), 44, TXT, true);
        avatar.setGravity(Gravity.CENTER);
        avatar.setBackground(round(taste.profileColor(), 100));
        int avatarSize = PHONE ? 128 : 152;
        FrameLayout.LayoutParams ap = new FrameLayout.LayoutParams(
            s(avatarSize), s(avatarSize));
        ap.gravity = Gravity.CENTER;
        avatarWrap.addView(avatar, ap);
        TextView badge = tv("♪", 17, Color.BLACK, true);
        badge.setGravity(Gravity.CENTER);
        badge.setBackground(round(GREEN, 100));
        FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(s(48), s(48));
        bp.gravity = Gravity.CENTER_HORIZONTAL | Gravity.BOTTOM;
        bp.setMargins(s(avatarSize - 30), 0, 0, 0);
        avatarWrap.addView(badge, bp);
        panel.addView(avatarWrap, lpM(-1, s(avatarSize + 8), 0, 0, 0, 0));
        TextView name = tv(pn, 25, TXT, true);
        name.setGravity(Gravity.CENTER);
        name.setMaxLines(2);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        panel.addView(name, lpM(-1, -2, 0, 18, 0, 0));
        TextView sub = tv(logged ? "Conta conectada" : "Sem conta neste aparelho",
            14, MUT, false);
        sub.setGravity(Gravity.CENTER);
        panel.addView(sub, lpM(-1, -2, 0, 7, 0, 26));
        panel.addView(settingsInfoPill("Perfil", pn));
        panel.addView(settingsInfoPill("E-mail",
            logged && email != null && !email.isEmpty() ? email : "Sem conta"),
            lpM(-1, -2, 0, 13, 0, 0));
        panel.addView(settingsInfoPill("Suas coisas",
            logged ? "Nos seus aparelhos" : "Neste aparelho"),
            lpM(-1, -2, 0, 13, 0, 0));
        if (!PHONE) {
            View spacer = new View(this);
            panel.addView(spacer, lpM(-1, 0, 0, 0, 0, 0));
            ((LinearLayout.LayoutParams) spacer.getLayoutParams()).weight = 1;
        }
        // Embaixo, igual a referencia: sem conta, Criar conta e
        // Entrar; logado, Entrar com outras contas e Deslogar.
        TextView primary = settingsAccountButton("set_acct_primary",
            logged ? "Entrar com outras contas" : "Criar conta", true,
            new View.OnClickListener() { public void onClick(View v) {
                if (logged) {
                    if (hub != null) hub.firebaseLogout(false, new Runnable() {
                        public void run() {
                            if (hub != null) hub.showLoginModal(false);
                        }});
                } else if (hub != null) hub.showLoginModal(true);
            }});
        TextView secondary = settingsAccountButton("set_acct_secondary",
            logged ? "Deslogar" : "Entrar", false,
            new View.OnClickListener() { public void onClick(View v) {
                if (logged) {
                    if (hub != null) hub.firebaseLogout(true, new Runnable() {
                        public void run() {
                            settingsFocusTag = "set_acct_primary";
                            showSettings();
                        }});
                } else if (hub != null) hub.showLoginModal(false);
            }});
        if (PHONE) {
            LinearLayout btns = row();
            btns.addView(primary, lpM(0, -2, 0, 0, 0, 0));
            ((LinearLayout.LayoutParams) primary.getLayoutParams()).weight = 1;
            btns.addView(secondary, lpM(0, -2, 16, 0, 0, 0));
            ((LinearLayout.LayoutParams) secondary.getLayoutParams()).weight = 1;
            panel.addView(btns, lpM(-1, -2, 0, 30, 0, 0));
        } else {
            panel.addView(primary, lpM(-1, -2, 0, 30, 0, 0));
            panel.addView(secondary, lpM(-1, -2, 0, 16, 0, 0));
        }
        return panel;
    }
    View settingsBanner(final boolean logged) {
        FrameLayout banner = new FrameLayout(this);
        banner.setTag("set_banner");
        banner.setId(View.generateViewId());
        banner.setBackground(settingsGrad(0xFF052E16, 0xFF3B0764, 24));
        pad(banner, 34, 18, 34, 18);
        LinearLayout texts = col();
        texts.addView(tv("LIL HUB ●", 12, GREEN, true));
        TextView title = tv("Música, cinema e TV num lugar só", PHONE ? 21 : 23, TXT, true);
        title.setMaxLines(2);
        title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        texts.addView(title, lpM(-1, -2, 0, 5, 0, 0));
        texts.addView(tv(logged
            ? "Suas coisas iguais no celular e no projetor."
            : "Entre para manter tudo igual nos seus aparelhos.",
            12, 0xFFD1D5DB, false), lpM(-1, -2, 0, 5, 0, 0));
        LinearLayout pillRow = row();
        TextView pill = tv(logged ? "Atualizar agora" : "Entrar na minha conta",
            13, Color.BLACK, true);
        pill.setGravity(Gravity.CENTER);
        pad(pill, 26, 10, 26, 10);
        pill.setBackground(round(GREEN, 40));
        pillRow.addView(pill);
        texts.addView(pillRow, lpM(-1, -2, 0, 12, 0, 0));
        banner.addView(texts, new FrameLayout.LayoutParams(-1, -2));
        if (!PHONE) {
            TextView deco = tv("♪  ▶  ▦", 38, 0x55FFFFFF, true);
            FrameLayout.LayoutParams dp = new FrameLayout.LayoutParams(-2, -2);
            dp.gravity = Gravity.RIGHT | Gravity.CENTER_VERTICAL;
            dp.setMargins(0, 0, s(30), 0);
            banner.addView(deco, dp);
        }
        focusable(banner, 0xFF052E16, 24);
        banner.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                if (logged) { if (hub != null) hub.firebaseSyncNow(true); }
                else if (hub != null) hub.showLoginModal(false);
            }});
        return banner;
    }
    View settingsCard(final int idx, String icon, String name, String desc,
            int c1, int c2, boolean wide) {
        LinearLayout card = wide ? row() : col();
        card.setTag("set_cat" + idx);
        card.setId(View.generateViewId());
        card.setBackground(settingsGrad(c1, c2, 20));
        pad(card, 20, 18, 20, 18);
        TextView ic = tv(icon, wide ? 28 : 32, TXT, true);
        ic.setGravity(Gravity.CENTER);
        if (wide) {
            card.setGravity(Gravity.CENTER_VERTICAL);
            card.addView(ic, lp(s(76), -2));
            LinearLayout texts = col();
            TextView n = tv(name, 15, TXT, true);
            n.setMaxLines(2);
            n.setEllipsize(android.text.TextUtils.TruncateAt.END);
            texts.addView(n);
            TextView d = tv(desc, 11, 0xE6FFFFFF, false);
            d.setMaxLines(3);
            d.setEllipsize(android.text.TextUtils.TruncateAt.END);
            texts.addView(d, lpM(-1, -2, 0, 6, 0, 0));
            card.addView(texts, lpM(0, -2, 10, 0, 0, 0));
            ((LinearLayout.LayoutParams) texts.getLayoutParams()).weight = 1;
        } else {
            card.addView(ic, lpM(-1, -2, 0, 4, 0, 0));
            View spacer = new View(this);
            card.addView(spacer, lpM(-1, 0, 0, 0, 0, 0));
            ((LinearLayout.LayoutParams) spacer.getLayoutParams()).weight = 1;
            TextView n = tv(name, 15, TXT, true);
            n.setMaxLines(2);
            n.setEllipsize(android.text.TextUtils.TruncateAt.END);
            card.addView(n);
            TextView d = tv(desc, 11, 0xE6FFFFFF, false);
            d.setMaxLines(3);
            d.setEllipsize(android.text.TextUtils.TruncateAt.END);
            card.addView(d, lpM(-1, -2, 0, 6, 0, 0));
        }
        focusable(card, c1, 20);
        card.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { openSettingsCategory(idx, null); }
        });
        return card;
    }
    View settingsHome() {
        boolean logged = hub != null && hub.firebaseLogged();
        String email = prefs.getString("fb_email", "");
        // Grade principal (4 por fileira na TV, 2 no celular) e
        // fileira de baixo, igual a referencia.
        int[] order = {0, 1, 6, 7, 4, 5, 2, 3};
        String[] icons = {"👤", "▶", "♪", "▦", "🎬", "💬", "🧩", "🔑"};
        String[] names = {"Perfil", "Lil Cine", "Música",
            "TV ao vivo", "Player", "Legendas", "Addons",
            "Contas e fontes"};
        String[] descs = {"Quem usa e seu gosto",
            "Dublado e qualidade", "Qualidade e rádio",
            "Canais e sua lista", "Interno e externo",
            "Tamanho, cor e posição",
            "Seus addons Stremio",
            "Suas contas e listas"};
        int[][] colors = {{0xFF2563EB, 0xFF1D4ED8}, {0xFFF59E0B, 0xFFD97706},
            {0xFF16A34A, 0xFF15803D}, {0xFFDC2626, 0xFF991B1B},
            {0xFF7C3AED, 0xFF5B21B6}, {0xFF0D9488, 0xFF0F766E},
            {0xFFDB2777, 0xFF9D174D}, {0xFFEA580C, 0xFFC2410C}};
        int[] bottomOrder = {9, 10, 8};
        String[] bottomIcons = {"👤", "💾", "ⓘ"};
        String[] bottomNames = {"Sua conta", "Backup e downloads", "Sobre"};
        String[] bottomDescs = {
            "Igual nos aparelhos",
            "Cópia e filmes offline",
            "Versão " + appVersionName()};
        int[][] bottomColors = {{0xFF14532D, 0xFF052E16},
            {0xFF334155, 0xFF1E293B}, {0xFF4C1D95, 0xFF2E1065}};
        LinearLayout right = col();
        right.addView(settingsBanner(logged),
            lpM(-1, PHONE ? s(262) : s(202), 0, 0, 0, 0));
        int cols = PHONE ? 2 : 4;
        for (int start = 0; start < order.length; start += cols) {
            LinearLayout gridRow = row();
            for (int i = start; i < Math.min(start + cols, order.length); i++) {
                View card = settingsCard(order[i], icons[i], names[i], descs[i],
                    colors[i][0], colors[i][1], false);
                gridRow.addView(card,
                    lpM(0, PHONE ? s(238) : s(194), i == start ? 0 : 16, 0, 0, 0));
                ((LinearLayout.LayoutParams) card.getLayoutParams()).weight = 1;
            }
            right.addView(gridRow, lpM(-1, -2, 0, 16, 0, 0));
        }
        right.addView(tv("Mais ajustes", 21, TXT, true),
            lpM(-1, -2, 2, 20, 0, 13));
        if (PHONE) {
            for (int i = 0; i < bottomOrder.length; i++)
                right.addView(settingsCard(bottomOrder[i], bottomIcons[i],
                    bottomNames[i], bottomDescs[i], bottomColors[i][0],
                    bottomColors[i][1], true),
                    lpM(-1, s(142), 0, i == 0 ? 0 : 14, 0, 0));
        } else {
            LinearLayout bottomRow = row();
            for (int i = 0; i < bottomOrder.length; i++) {
                View card = settingsCard(bottomOrder[i], bottomIcons[i],
                    bottomNames[i], bottomDescs[i], bottomColors[i][0],
                    bottomColors[i][1], true);
                bottomRow.addView(card, lpM(0, s(130), i == 0 ? 0 : 16, 0, 0, 0));
                ((LinearLayout.LayoutParams) card.getLayoutParams()).weight = 1;
            }
            right.addView(bottomRow);
        }
        View home;
        if (PHONE) {
            LinearLayout inner = col();
            pad(inner, 36, 14, 36, 96);
            inner.addView(settingsAccountPanel(logged, email));
            inner.addView(right, lpM(-1, -2, 0, 20, 0, 0));
            ScrollView scroll = new ScrollView(this);
            scroll.setFillViewport(true);
            scroll.setClipChildren(true); scroll.setClipToPadding(true);
            scroll.addView(inner, new ViewGroup.LayoutParams(-1, -2));
            home = scroll;
        } else {
            LinearLayout rootRow = row();
            pad(rootRow, 28, 16, 36, 22);
            rootRow.setClipChildren(false); rootRow.setClipToPadding(false);
            rootRow.addView(settingsAccountPanel(logged, email),
                lp(s(472), -1));
            rootRow.addView(right, lpM(0, -1, 26, 0, 0, 0));
            ((LinearLayout.LayoutParams) right.getLayoutParams()).weight = 1;
            home = rootRow;
        }
        // D-pad: esquerda da primeira coluna cai nos botoes da
        // conta, direita dos botoes volta pra grade/banner.
        View primary = home.findViewWithTag("set_acct_primary");
        View secondary = home.findViewWithTag("set_acct_secondary");
        View banner = home.findViewWithTag("set_banner");
        View firstCard = home.findViewWithTag("set_cat0");
        View secondRowCard = home.findViewWithTag("set_cat4");
        View bottomCard = home.findViewWithTag("set_cat9");
        if (primary != null && banner != null) {
            primary.setNextFocusRightId(banner.getId());
            banner.setNextFocusLeftId(primary.getId());
        }
        if (primary != null && firstCard != null)
            firstCard.setNextFocusLeftId(primary.getId());
        if (primary != null && secondRowCard != null)
            secondRowCard.setNextFocusLeftId(primary.getId());
        if (secondary != null && bottomCard != null) {
            secondary.setNextFocusRightId(bottomCard.getId());
            bottomCard.setNextFocusLeftId(secondary.getId());
        }
        return home;
    }
    void closeSettingsMenu() {
        settingsDetailOpen = false;
        settingsFocusTag = "set_cat" + settingsCategory;
        closeOverlay();
        final String tag = settingsFocusTag;
        settingsFocusTag = null;
        ui.post(new Runnable() { public void run() {
            View f = content == null ? null : content.findViewWithTag(tag);
            if (f != null) { f.requestFocus(); ensureFocusedVisible(f); }
        }});
    }
    void showSettings() {
        if (!settingsDetailOpen) {
            if ("settingsMenu".equals(overlayKind)) {
                overlayKind = "";
                overlayHost.setVisibility(View.GONE);
                overlayHost.removeAllViews();
                setBehindFocusBlocked(false);
            }
            // Tela principal dos Ajustes no desenho da referencia:
            // conta a esquerda, banner + grade de cards a direita.
            final View home = settingsHome();
            setContent(home, "settings");
            final String tag = settingsFocusTag;
            settingsFocusTag = null;
            ui.post(new Runnable() { public void run() {
                if (!screen.equals("settings") || settingsDetailOpen) return;
                View f = tag == null ? null : home.findViewWithTag(tag);
                if (f == null)
                    f = home.findViewWithTag("set_cat" + settingsCategory);
                if (f == null) f = firstFocusable(home);
                if (f != null) { f.requestFocus(); ensureFocusedVisible(f); }
            }});
            return;
        }
        // Todos os menus dos Ajustes abrem neste painel sobre a
        // grade (pedido dele 16/12, igual ao painel de login):
        // foco preso dentro, Voltar/X fecha e volta ao card.
        if (!screen.equals("settings") || content.getChildCount() == 0)
            setContent(settingsHome(), "settings");
        FrameLayout fr = new FrameLayout(this);
        fr.setBackgroundColor(0xB3000000);
        LinearLayout modal = col();
        modal.setBackground(settingsGrad(0xFF0E3325, 0xFF07130C, 26));
        if (PHONE) pad(modal, 34, 30, 34, 30);
        else pad(modal, 48, 36, 48, 36);
        LinearLayout top = row();
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.addView(tv("LIL HUB ●", 13, GREEN, true));
        LinearLayout tsp = col();
        top.addView(tsp, lpM(0, 1, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) tsp.getLayoutParams()).weight = 1;
        TextView close = tv("✕", 20, MUT, true);
        close.setTag("set_back");
        close.setGravity(Gravity.CENTER);
        pad(close, 18, 10, 18, 10);
        focusable(close, CARD2, 40);
        close.setContentDescription("Fechar");
        close.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { closeSettingsMenu(); } });
        top.addView(close);
        modal.addView(top, lpM(-1, -2, 0, 0, 0, 18));
        final LinearLayout panel = settingsPanel(settingsCategory);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setClipChildren(true); scroll.setClipToPadding(true);
        scroll.setVerticalScrollBarEnabled(false);
        scroll.addView(panel, new ViewGroup.LayoutParams(-1, -2));
        modal.addView(scroll, lpM(-1, 0, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) scroll.getLayoutParams()).weight = 1;
        FrameLayout.LayoutParams mp = new FrameLayout.LayoutParams(
            PHONE ? -1 : s(1120), PHONE ? -1 : s(920));
        if (PHONE) mp.setMargins(s(24), s(24), s(24), s(24));
        mp.gravity = Gravity.CENTER;
        fr.addView(modal, mp);
        overlayKind = "settingsMenu";
        showOverlay(fr);
        final String tag = settingsFocusTag;
        settingsFocusTag = null;
        ui.post(new Runnable() { public void run() {
            if (!"settingsMenu".equals(overlayKind)) return;
            View f = tag == null ? null : panel.findViewWithTag(tag);
            if (f == null) f = firstFocusable(panel);
            if (f == null) f = fr.findViewWithTag("set_back");
            if (f != null) { f.requestFocus(); ensureFocusedVisible(f); }
        }});
    }

    // ---------- player ----------

    // Preferencias do Lil Hub, com migracao do nome antigo: se a
    // nova estiver vazia e a antiga tiver dados, copia tudo uma vez
    // (token, addons, perfis, historico) sem apagar a antiga.
    SharedPreferences openPrefs() {
        SharedPreferences now = getSharedPreferences("lilhub", MODE_PRIVATE);
        if (now.getAll().isEmpty()) {
            SharedPreferences old = getSharedPreferences("jammifytv", MODE_PRIVATE);
            if (!old.getAll().isEmpty()) {
                SharedPreferences.Editor ed = now.edit();
                for (java.util.Map.Entry<String, ?> e : old.getAll().entrySet()) {
                    Object v = e.getValue();
                    if (v instanceof String) ed.putString(e.getKey(), (String) v);
                    else if (v instanceof Boolean) ed.putBoolean(e.getKey(), (Boolean) v);
                    else if (v instanceof Integer) ed.putInt(e.getKey(), (Integer) v);
                    else if (v instanceof Long) ed.putLong(e.getKey(), (Long) v);
                    else if (v instanceof Float) ed.putFloat(e.getKey(), (Float) v);
                    else if (v instanceof java.util.Set)
                        ed.putStringSet(e.getKey(), (java.util.Set<String>) v);
                }
                ed.apply();
            }
        }
        return now;
    }
    Song currentSong() {
        return qIndex >= 0 && qIndex < queue.size() ? queue.get(qIndex) : null;
    }
    // Toque numa musica: 1o toque toca; tocar de novo na MESMA que
    // ja esta tocando abre o player em tela cheia, sem reiniciar
    // (pedido dele 16/12). Vale card, linha e busca, D-pad e toque.
    void playQueueFromList(List<Song> songs, int idx, int mode) {
        if (songs == null || idx < 0 || idx >= songs.size()) return;
        Song clicked = songs.get(idx), cur = currentSong();
        if (cur != null && nowKind.equals("music")
                && clicked.id != null && !clicked.id.isEmpty()
                && clicked.id.equals(cur.id)
                && nz(clicked.source).equals(nz(cur.source))
                && player != null
                && player.getPlaybackState() != Player.STATE_IDLE
                && player.getPlaybackState() != Player.STATE_ENDED) {
            showExpanded(); return;
        }
        playQueue(songs, idx, mode);
    }
    void playQueue(List<Song> songs, int idx) { playQueue(songs, idx, MODE_RADIO); }
    void playQueue(List<Song> songs, int idx, int mode) {
        if (songs == null || songs.isEmpty() || idx < 0 || idx >= songs.size()) return;
        if (!prefs.getBoolean("set_autoplay_radio", true)) mode = MODE_ORDERED;
        queueGen++; relatedRound = 0; fetchingRelated = false; pendingAdvance = false;
        relatedFailStreak = 0; relatedRetryAt = 0; relatedRetryScheduled = false;
        if (mode == MODE_ORDERED) {
            queue = new ArrayList<>(songs); qIndex = idx;
        } else {
            // Radio: so a musica clicada entra; o resto da fila sao
            // relacionadas novas buscadas na hora (nunca o historico).
            queue = new ArrayList<>(); queue.add(songs.get(idx)); qIndex = 0;
        }
        android.util.Log.i("LilHub", "playQueue modo=" + (mode == MODE_ORDERED ? "ordenado" : "radio")
            + " fila=" + queue.size() + " idx=" + qIndex + " " + songs.get(idx).title);
        saveQueueState();
        playCurrent();
        if (prefs.getBoolean("set_autoplay_radio", true)) ensureRelated();
    }
    // ---------- autoplay: relacionadas / radio infinita ----------
    // Cache de normalizacao: a pontuacao da fila chama normTitle
    // milhares de vezes por lote; com regex recompilada a cada
    // chamada isso travava a thread principal no HY320 (ANR
    // 16/12, CPU 150%). Loop manual + cache resolve.
    final Map<String,String> normCache = new java.util.concurrent.ConcurrentHashMap<>();
    String normTitle(String s) {
        if (s == null) return "";
        String hit = normCache.get(s);
        if (hit != null) return hit;
        StringBuilder b = new StringBuilder(s.length());
        int depth = 0; boolean lastSpace = true;
        for (int i = 0; i < s.length(); i++) {
            char c = Character.toLowerCase(s.charAt(i));
            if (c == '(' || c == '[') { depth++; continue; }
            if (c == ')' || c == ']') { if (depth > 0) depth--; continue; }
            if (depth > 0) continue;
            if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) {
                b.append(c); lastSpace = false;
            } else if (!lastSpace) { b.append(' '); lastSpace = true; }
        }
        String x = b.toString().trim();
        if (normCache.size() > 4000) normCache.clear();
        normCache.put(s, x);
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
    // Agenda uma nova tentativa de reposicao (uma por vez, por
    // geracao de fila). Sem teto de tentativas: enquanto houver
    // musica na fila, a reposicao continua ate encher de novo.
    void scheduleRelatedRetry(final int gen, long delayMs) {
        if (relatedRetryScheduled) return;
        relatedRetryScheduled = true;
        ui.postDelayed(new Runnable() { public void run() {
            relatedRetryScheduled = false;
            if (gen != queueGen || queue.isEmpty()) return;
            if (!nowKind.equals("music")) return;
            ensureRelated();
        }}, delayMs);
    }
    void ensureRelated() {
        if (!prefs.getBoolean("set_autoplay_radio", true)) return;
        if (queue.isEmpty() || fetchingRelated) return;
        if (queue.size() - qIndex > QUEUE_AHEAD_TARGET) return; // fila ainda tem folego
        if (System.currentTimeMillis() < relatedRetryAt) {
            scheduleRelatedRetry(queueGen,
                Math.max(300, relatedRetryAt - System.currentTimeMillis()));
            return;
        }
        // Semente rotativa quando a busca volta vazia: variar a
        // faixa-base (ultimas da fila) destrava pool repetido.
        int back = relatedFailStreak == 0 ? 0
            : relatedFailStreak % Math.min(5, queue.size());
        final Song seed = queue.get(queue.size() - 1 - back);
        final int gen = queueGen;
        final int round = relatedRound++;
        // Freio: no maximo uma reposicao a cada 4s (o watchdog de
        // 1s + recursao imediata martelavam rede/CPU no projetor).
        long nowMs = System.currentTimeMillis();
        if (!pendingAdvance && nowMs - lastRelatedFetchAt < 4000) {
            scheduleRelatedRetry(queueGen, 4000 - (nowMs - lastRelatedFetchAt));
            return;
        }
        lastRelatedFetchAt = nowMs;
        fetchingRelated = true;
        fetchingRelatedSince = nowMs;
        android.util.Log.i("LilHub", "autoplay buscando relacionadas seed=" + seed.title
            + " artista=" + seed.artist + " round=" + round);
        fetchRelated(seed, round, new Cb<List<Song>>() {
            public void ok(final List<Song> found) {
                if (gen != queueGen) return; // nao desliga trava da busca nova
                // Filtro + pontuacao + diversidade FORA da thread
                // principal (era o ANR: lote inteiro pontuado na UI
                // no H713). So a fusao na fila volta pra UI.
                final List<Song> queueSnap = new ArrayList<>(queue);
                final int qSnap = qIndex;
                final List<String> sessionSnap = new ArrayList<>(sessionPlayed);
                net.execute(new Runnable() { public void run() {
                List<Song> rankedBg;
                try { rankedBg = rankRelated(found, seed, queueSnap, qSnap, sessionSnap); }
                catch (Throwable e) {
                    android.util.Log.e("LilHub", "rankRelated falhou", e);
                    rankedBg = new ArrayList<>();
                }
                final List<Song> ranked = rankedBg;
                ui.post(new Runnable() { public void run() {
                if (gen != queueGen) return; // nao desliga trava da busca nova
                fetchingRelated = false;
                int added = 0;
                for (Song x : ranked) {
                    if (clipOnly && knownClipVideoId(x) == null) {
                        if (!clipKnownNone(x)) enqueueClipDetect(x, false);
                        continue;
                    }
                    if (x.queueReason == null || x.queueReason.isEmpty())
                        x.queueReason = radioReason(x, seed);
                    queue.add(x); added++;
                    if (added >= 18) break;
                }
                if (clipOnly && added == 0) added += appendClipPool();
                saveQueueState();
                Song nx = null;
        if (clipOnly) {
            int ni = clipOnlyNextIndex();
            if (ni >= 0) nx = queue.get(ni);
        }
        if (nx == null)
            nx = qIndex + 1 < queue.size() ? queue.get(qIndex + 1) : null;
                android.util.Log.i("LilHub", "autoplay relacionadas +" + added
                    + " fila=" + queue.size() + " proxima=" + (nx == null ? "-" : nx.title)
                    + " pool=" + ranked.size());
                refreshPlayerBar(); refreshUpNext();
                if (added > 0) {
                    relatedFailStreak = 0; relatedRetryAt = 0;
                } else {
                    // Busca vazia nao encerra a fila: backoff curto
                    // e tenta de novo (semente rotativa na proxima),
                    // sem teto de rodadas. Era o teto round<5 que
                    // matava a reposicao em sessao longa.
                    relatedFailStreak++;
                    long backoff = Math.min(20000L,
                        1500L << Math.min(4, relatedFailStreak - 1));
                    relatedRetryAt = System.currentTimeMillis() + backoff;
                    android.util.Log.i("LilHub", "autoplay vazio, retry em "
                        + backoff + "ms streak=" + relatedFailStreak);
                    scheduleRelatedRetry(gen, backoff);
                }
                if (pendingAdvance) {
                    if (!nowKind.equals("music")) pendingAdvance = false;
                    else if (qIndex + 1 < queue.size()) {
                        pendingAdvance = false;
                        int ni = clipOnly ? clipOnlyNextIndex() : qIndex + 1;
                        qIndex = ni >= 0 ? ni : qIndex + 1;
                        saveQueueState(); playCurrent(); ensureRelated();
                    }
                    // Sem proxima ainda: pendingAdvance continua
                    // ligado e o retry acima avanca quando encher.
                    // Nunca volta pro inicio (so repetir fila, se
                    // ele ligar explicitamente, faz isso).
                } else if (queue.size() - qIndex <= QUEUE_AHEAD_TARGET) {
                    // Mantem sempre proximas prontas conforme toca/pula.
                    if (added > 0) ensureRelated();
                }
                }});
                }});
            }
        });
    }
    volatile List<Song> rankQueueSnap = null;
    // Filtro + pontuacao + diversidade do lote (thread de rede).
    List<Song> rankRelated(List<Song> found, Song seed, List<Song> queueSnap,
                           int qSnap, List<String> sessionSnap) {
        java.util.Set<String> seenIds = new java.util.HashSet<>();
        java.util.Set<String> seenTitles = new java.util.HashSet<>();
        for (int i = Math.max(0, qSnap - 40); i < queueSnap.size(); i++) {
            Song q = queueSnap.get(i);
            seenIds.add(q.id); seenTitles.add(normTitle(songTitle(q)));
        }
        for (int i = 0; i < Math.min(14, sessionSnap.size()); i++)
            seenIds.add(sessionSnap.get(i));
        List<Song> pool = new ArrayList<>();
        if (found != null) for (Song x : found) {
            if (pool.size() >= 120) break; // teto: lote gigante nao pontua
            if (!relatedWanted(x, seenIds, seenTitles)) continue;
            seenIds.add(x.id); seenTitles.add(normTitle(songTitle(x)));
            x.queueScore = radioScore(x, seed) + x.queueScore;
            pool.add(x);
        }
        rankQueueSnap = queueSnap;
        try { return diverseRadio(pool); }
        finally { rankQueueSnap = null; }
    }
    String artistKey(Song x) {
        String a = x == null ? "" : songArtist(x).split(",")[0];
        return normTitle(a);
    }
    // Pontuacao estilo Spotify/YouTube Music (sinais locais):
    // gosto do perfil (artista/estilo/horario, curtidas e pulos ja
    // entram no Taste), proximidade da semente, popularidade,
    // novidade/ano, duracao ideal e penalidade por repetir artista
    // que ja dominou a fila recente. Explora sem virar aleatorio:
    // um jitter pequeno e estavel por faixa+rodada quebra empates.
    double radioScore(Song x, Song seed) {
        double score = 0;
        if (taste != null && taste.enabled())
            score += 2.6 * taste.scoreSong(songTitle(x), songArtist(x));
        if (isLiked(x)) score += 1.1;
        String ak = artistKey(x), seedAk = artistKey(seed);
        if (!ak.isEmpty() && ak.equals(seedAk)) score += 0.55; // semente vale, mas nao domina
        if (x.viewCount > 0) score += Math.min(1.5, Math.log10(x.viewCount) / 6.0);
        int year = java.util.Calendar.getInstance().get(java.util.Calendar.YEAR);
        if (x.year > 0) {
            int age = year - x.year;
            if (age <= 1) score += 0.55;
            else if (age <= 3) score += 0.35;
            else if (age <= 8) score += 0.15;
            else if (age > 25) score -= 0.15;
        }
        if (x.duration >= 110 && x.duration <= 330) score += 0.35;
        else if (x.duration > 480) score -= 0.5;
        String lt = (x.title == null ? "" : x.title.toLowerCase(Locale.ROOT));
        if (lt.contains("official")) score += 0.25;
        // Penalidade progressiva: artista ja presente na fila recente.
        int recentSame = 0;
        List<Song> rq = rankQueueSnap != null ? rankQueueSnap : queue;
        for (int i = Math.max(0, rq.size() - 10); i < rq.size(); i++)
            if (artistKey(rq.get(i)).equals(ak)) recentSame++;
        score -= recentSame * 0.85;
        // Jitter estavel (exploracao controlada, nao muda a cada tick).
        int h = (x.id + "|" + relatedRound).hashCode();
        score += ((h & 0xffff) / 65535.0 - 0.5) * 0.7;
        return score;
    }
    String radioReason(Song x, Song seed) {
        if (x.manualQueue) return "Você adicionou à fila";
        if (isLiked(x)) return "Das suas curtidas";
        String ak = artistKey(x);
        if (!ak.isEmpty() && ak.equals(artistKey(seed)))
            return "Mais de " + songArtist(x);
        if (taste != null && taste.enabled()) {
            for (String top : taste.topArtists(5))
                if (normTitle(top).equals(ak)) return "Você ouve muito " + songArtist(x);
            List<String> terms = taste.topMusicTerms(4);
            String hay = normTitle(songTitle(x) + " " + songArtist(x));
            for (String term : terms)
                if (hay.contains(normTitle(term))) return "Na sua vibe de " + term;
        }
        if (x.viewCount >= 50000000L) return "Em alta";
        if (x.year >= java.util.Calendar.getInstance().get(java.util.Calendar.YEAR) - 1)
            return "Lançamento recente";
        return "Parecida com " + songArtist(seed);
    }
    // MMR (maximal marginal relevance): a cada escolha, melhor
    // pontuacao menos redundancia com o que ja foi escolhido/fila.
    // Teto de 2 por artista no lote, nunca duas seguidas do mesmo
    // havendo alternativa, e um slot de exploracao a cada ~6.
    List<Song> diverseRadio(List<Song> in) {
        List<Song> pool = new ArrayList<>(in), out = new ArrayList<>();
        java.util.Map<String,Integer> perArtist = new HashMap<>();
        List<Song> dq = rankQueueSnap != null ? rankQueueSnap : queue;
        String lastArtist = dq.isEmpty() ? "" : artistKey(dq.get(dq.size() - 1));
        // Pontua quem veio sem score (ex.: aleatorio inteligente).
        Song seed = dq.isEmpty() ? null
            : dq.get(Math.max(0, Math.min(qIndex, dq.size() - 1)));
        for (Song x : pool) if (x.queueScore == 0 && seed != null)
            x.queueScore = radioScore(x, seed) + x.queueScore;
        while (!pool.isEmpty() && out.size() < 28) {
            boolean exploreSlot = out.size() > 0 && (out.size() + 1) % 6 == 0;
            int pick = -1; double best = -1e9;
            for (int i = 0; i < pool.size(); i++) {
                Song x = pool.get(i);
                String k = artistKey(x);
                Integer c = perArtist.get(k);
                if (c != null && c >= 2) continue;
                if (k.equals(lastArtist) && pool.size() > 1) continue;
                double v = x.queueScore;
                if (c != null) v -= c * 1.15;
                // Redundancia de titulo/album com escolhidas.
                for (Song o : out) {
                    if (!nz(x.album).isEmpty() && nz(x.album).equalsIgnoreCase(nz(o.album))) v -= 0.6;
                    if (normTitle(songTitle(x)).equals(normTitle(songTitle(o)))) v -= 3;
                }
                if (exploreSlot) {
                    // Descoberta: prefere artista ainda nao escolhido,
                    // popularidade media, sem cair em lixo de score baixo.
                    if (c == null) v += 0.9;
                    if (x.viewCount > 0 && x.viewCount < 20000000L) v += 0.35;
                    if (x.queueScore < -1.5) v -= 2;
                }
                if (v > best) { best = v; pick = i; }
            }
            if (pick < 0) {
                if (!out.isEmpty()) break;
                pick = 0;
            }
            Song x = pool.remove(pick);
            String k = artistKey(x);
            perArtist.put(k, perArtist.containsKey(k) ? perArtist.get(k) + 1 : 1);
            lastArtist = k;
            out.add(x);
        }
        return out;
    }

    // Pool pessoal da fila automatica: musicas que a pessoa ja
    // ouve/curte (curtidas, playlists e historico) pontuadas pela
    // combinacao com a musica escolhida (mesmo artista, artistas
    // favoritos e gosto aprendido). E a maioria da fila; descoberta
    // parecida entra em menor proporcao nas consultas de rede.
    List<Song> knownSongsForRadio(Song seed, int round) {
        java.util.Map<String, Song> byId = new LinkedHashMap<>();
        java.util.Map<String, Double> base = new HashMap<>();
        java.util.Map<String, String> why = new HashMap<>();
        List<Song> liked = likedSongs();
        for (int i = 0; i < liked.size(); i++) {
            Song x = liked.get(i);
            if (x == null || x.id == null || x.id.equals(seed.id)) continue;
            byId.put(x.id, x); base.put(x.id, 3.4); why.put(x.id, "Das suas curtidas");
        }
        for (List<Song> pl : localPlaylists().values())
            for (Song x : pl) {
                if (x == null || x.id == null || x.id.equals(seed.id)) continue;
                if (!byId.containsKey(x.id)) {
                    byId.put(x.id, x); base.put(x.id, 2.8);
                    why.put(x.id, "Das suas playlists");
                }
            }
        List<Song> hist = historySongs();
        for (int i = 0; i < hist.size(); i++) {
            Song x = hist.get(i);
            if (x == null || x.id == null || x.id.equals(seed.id)) continue;
            if (!byId.containsKey(x.id)) {
                byId.put(x.id, x);
                base.put(x.id, 2.4 - Math.min(1.2, i * 0.04));
                why.put(x.id, "Você já ouve");
            }
        }
        List<Song> out = new ArrayList<>();
        String seedAk = artistKey(seed);
        List<String> tops = taste != null && taste.enabled()
            ? taste.topArtists(8) : new ArrayList<String>();
        java.util.Set<String> topKeys = new java.util.HashSet<>();
        for (String t : tops) topKeys.add(normTitle(t));
        for (Song x : byId.values()) {
            Song y = queueCopy(x, false, why.get(x.id));
            double sc = base.get(x.id);
            if (taste != null && taste.enabled())
                sc += 1.3 * taste.scoreSong(songTitle(x), songArtist(x));
            String ak = artistKey(x);
            if (!ak.isEmpty() && ak.equals(seedAk)) sc += 1.7;
            else if (topKeys.contains(ak)) sc += 0.9;
            y.queueScore = sc;
            out.add(y);
        }
        java.util.Collections.sort(out, new java.util.Comparator<Song>() {
            public int compare(Song a, Song b) {
                return Double.compare(b.queueScore, a.queueScore);
            }});
        // Rotaciona a janela a cada rodada pra nao repetir sempre
        // as mesmas conhecidas, mantendo as que mais combinam.
        if (out.size() > 26) {
            int start = (round * 7) % Math.max(1, out.size() - 20);
            List<Song> window = new ArrayList<>();
            for (int i = 0; i < out.size() && window.size() < 26; i++)
                window.add(out.get((start + i) % out.size()));
            out = window;
        }
        return out;
    }
    final java.util.Map<String,List<String>> relatedArtistsCache = new HashMap<>();
    void deezerRelated(final String artist, final Cb<List<String>> cb) {
        if (artist == null || artist.trim().isEmpty()) { cb.ok(new ArrayList<String>()); return; }
        List<String> hit = relatedArtistsCache.get(artist.toLowerCase(Locale.ROOT));
        if (hit != null) { cb.ok(hit); return; }
        getJson("https://api.deezer.com/search/artist?q=" + enc(artist) + "&limit=1",
            new Cb<JSONObject>() { public void ok(JSONObject o) {
                JSONArray d = o == null ? null : o.optJSONArray("data");
                JSONObject a0 = d == null || d.length() == 0 ? null : d.optJSONObject(0);
                if (a0 == null) { cb.ok(new ArrayList<String>()); return; }
                getJson("https://api.deezer.com/artist/" + a0.optLong("id") + "/related?limit=20",
                    new Cb<JSONObject>() { public void ok(JSONObject o2) {
                        List<String> names = new ArrayList<>();
                        JSONArray d2 = o2 == null ? null : o2.optJSONArray("data");
                        if (d2 != null) for (int i = 0; i < d2.length(); i++) {
                            String n = d2.optJSONObject(i).optString("name");
                            if (!n.isEmpty() && !n.equalsIgnoreCase(artist)) names.add(n);
                        }
                        relatedArtistsCache.put(artist.toLowerCase(Locale.ROOT), names);
                        android.util.Log.i("LilHub", "radio artistas relacionados de "
                            + artist + ": " + names);
                        cb.ok(names);
                    }});
            }});
    }
    // Sementes multiplas: ultima da fila + atual + artistas do
    // perfil + curtidas recentes. Consultas em PARALELO (antes era
    // sequencial, pool pequeno e enviesado pro mesmo artista).
    void fetchRelated(final Song seed, final int round, final Cb<List<Song>> cb) {
        // Pool pessoal (parse de curtidas/playlists/historico +
        // pontuacao) fora da thread principal; o resto segue por
        // callbacks de rede que ja voltam pra UI.
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
            net.execute(new Runnable() { public void run() {
                fetchRelated(seed, round, cb);
            }});
            return;
        }
        final List<Song> out = java.util.Collections.synchronizedList(new ArrayList<Song>());
        // Maioria da fila: o que a pessoa ja ouve/curte e combina
        // com a escolhida. Rede so completa com descoberta parecida.
        final List<Song> known = knownSongsForRadio(seed, round);
        out.addAll(known);
        final String artist = songArtist(seed).split(",")[0].trim();
        final List<String> seedArtists = new ArrayList<>();
        seedArtists.add(artist);
        Song cur = currentSong();
        if (cur != null && !seedArtists.contains(songArtist(cur)))
            seedArtists.add(songArtist(cur));
        if (taste != null && taste.enabled())
            for (String top : taste.topArtists(4))
                if (!seedArtists.contains(top)) seedArtists.add(top);
        List<Song> liked = likedSongs();
        for (int i = 0; i < Math.min(6, liked.size()); i++) {
            String a = songArtist(liked.get(i));
            if (!a.isEmpty() && !seedArtists.contains(a)) seedArtists.add(a);
            if (seedArtists.size() >= 7) break;
        }
        deezerRelated(artist, new Cb<List<String>>() {
            public void ok(final List<String> related) {
                String second = seedArtists.size() > 1 ? seedArtists.get(1) : "";
                deezerRelated(second, new Cb<List<String>>() {
                    public void ok(List<String> related2) {
                        final List<String[]> queries = new ArrayList<>(); // {consulta, motivo}
                        // 1) Artistas relacionados da semente (o coracao).
                        if (related != null)
                            for (int i = 0; i < Math.min(3, related.size()); i++) {
                                String rel = related.get((round * 3 + i) % related.size());
                                queries.add(new String[]{rel + " official audio",
                                    "Parecida com " + artist, "0.7"});
                            }
                        // 2) Relacionados de outra semente do perfil.
                        if (related2 != null)
                            for (int i = 0; i < Math.min(1, related2.size()); i++) {
                                String rel = related2.get((round * 2 + i) % related2.size());
                                queries.add(new String[]{rel + " official audio",
                                    "Na sua vibe", "0.55"});
                            }
                        // 3) Artistas do perfil (sem repetir a semente).
                        if (taste != null && taste.enabled())
                            for (String top : taste.topArtists(2))
                                if (!top.equalsIgnoreCase(artist))
                                    queries.add(new String[]{top + " official audio",
                                        "Você ouve muito " + top, "0.5"});
                        // 4) Vibe/genero + era (rotaciona ano pra variar).
                        if (taste != null && taste.enabled()) {
                            List<String> terms = taste.topMusicTerms(4);
                            int year = java.util.Calendar.getInstance()
                                .get(java.util.Calendar.YEAR);
                            for (int i = 0; i < Math.min(1, terms.size()); i++) {
                                String term = terms.get((round + i) % terms.size());
                                queries.add(new String[]{term + " hits " + (year - (round % 3))
                                    + " official audio", "Na sua vibe de " + term, "0.2"});
                            }
                        }
                        // 5) Exploracao: em alta no Brasil / descoberta.
                        String[] explore = {"top hits brasil official audio",
                            "musicas em alta brasil official audio",
                            "trap brasil hits official audio",
                            "pop brasil hits official audio"};
                        if (known.size() < 10)
                            queries.add(new String[]{explore[round % explore.length], "Em alta", "0"});
                        // 6) Semente so de vez em quando, faixa menos obvia.
                        if (round % 3 == 2)
                            queries.add(new String[]{artist + " official audio",
                                "Mais de " + artist, "0.35"});
                        if (queries.isEmpty())
                            queries.add(new String[]{artist + " hits official", "Parecida com " + artist, "0.4"});
                        final int[] pending = {queries.size()};
                        final boolean[] done = {false};
                        Runnable finish = new Runnable() { public void run() {
                            if (!done[0]) { done[0] = true; List<Song> snap; synchronized (out) { snap = new ArrayList<>(out); } cb.ok(snap); }
                        }};
                        // Recomendados do video semente + do atual.
                        final List<Song> recSeeds = new ArrayList<>();
                        recSeeds.add(seed);
                        Song c2 = currentSong();
                        if (c2 != null && !c2.id.equals(seed.id)) recSeeds.add(c2);
                        for (final Song rs : recSeeds) {
                            if (!"yt".equals(rs.source) || rs.id == null || rs.id.length() != 11) continue;
                            pending[0]++;
                            getJson(INVIDIOUS[0] + "/api/v1/videos/" + rs.id, new Cb<JSONObject>() {
                                public void ok(JSONObject o) {
                                    JSONArray rec = o == null ? null : o.optJSONArray("recommendedVideos");
                                    if (rec != null) for (int i = 0; i < rec.length(); i++) {
                                        JSONObject v = rec.optJSONObject(i);
                                        if (v == null || v.optString("videoId").isEmpty()) continue;
                                        if (v.optBoolean("liveNow")) continue;
                                        int dur = v.optInt("lengthSeconds");
                                        if (dur <= 0 || dur > 900) continue;
                                        Song x = parseYtVideo(v);
                                        x.queueReason = "Parecida com " + songArtist(rs);
                                        x.queueScore = 0.8;
                                        out.add(x);
                                    }
                                    if (--pending[0] <= 0) finish.run();
                                }
                            });
                        }
                        for (final String[] q : queries) {
                            searchSongs(q[0], 12, new Cb<List<Song>>() {
                                public void ok(List<Song> songs) {
                                    if (songs != null) for (Song x : songs) {
                                        if (x.queueReason == null || x.queueReason.isEmpty())
                                            x.queueReason = q[1];
                                        try { x.queueScore = Double.parseDouble(q[2]); }
                                        catch (Exception ignored) {}
                                        out.add(x);
                                    }
                                    if (--pending[0] <= 0) finish.run();
                                }
                            });
                        }
                        // Teto de espera: fonte lenta nao trava a fila.
                        ui.postDelayed(finish, 9000);
                    }
                });
            }
        });
    }
    void playCurrent() {
        final Song x = currentSong();
        android.util.Log.i("LilHub", "playCurrent idx=" + qIndex + " " + (x == null ? "null" : x.title));
        if (x == null) return;
        nowKind = "music"; nowItem = null;
        // Detecta videoclipe em segundo plano (fila lenta, pausa
        // enquanto a musica resolve): play nao espera por isso.
        enqueueClipDetect(x, false);
        // Pre-busca a fonte do clipe enquanto a musica toca: ao
        // apertar Videoclipe a troca e imediata.
        prefetchClipSource(x);
        if (!keepResumeOnce) { clipActive = false; clipVideoId = ""; clipSongId = ""; }
        svcStoppedByUser = false;
        playGen++;
        try { player.pause(); } catch (Exception ignored) {}
        updateKeepScreenOn();
        sessionPlayed.remove(x.id); sessionPlayed.add(0, x.id);
        while (sessionPlayed.size() > 40) sessionPlayed.remove(sessionPlayed.size() - 1);
        curCands = new ArrayList<>(); curCand = -1; curSource = "";
        saveQueueState();
        if (isDownloaded(x)) {
            curCands.add(new Cand(android.net.Uri.fromFile(downloadFile(x)).toString(), "offline"));
            curCand = 0; playCandidate(); addHistory(x);
            if (expandedOpen) showExpanded();
            return;
        }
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
        if (keepResumeOnce) keepResumeOnce = false; else resumePosMs = 0;
        bufferingSince = 0;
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
            android.util.Log.i("LilHub", "play otimista " + x.id + " sem sonda");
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
    DefaultDataSource.Factory dataFactory(String ua,
            java.util.Map<String,String> headers) {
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
            .setConnectTimeoutMs(6000).setReadTimeoutMs(25000);
        if (hdrs != null && !hdrs.isEmpty())
            http.setDefaultRequestProperties(hdrs);
        return new DefaultDataSource.Factory(this, http);
    }
    void setClipSource(ClipSrc src, boolean alt, long pos) {
        DefaultDataSource.Factory f = dataFactory(null, null);
        String v = alt && !src.altVideo.isEmpty() ? src.altVideo : src.video;
        MediaSource ms;
        if (src.audio == null || src.audio.isEmpty()
                || v.equals(src.audio)) {
            ms = new ProgressiveMediaSource.Factory(f)
                .createMediaSource(MediaItem.fromUri(v));
        } else {
            // Video e audio adaptativos separados, combinados no player:
            // e assim que o YouTube entrega hoje (sem formato progressivo
            // 18/22 -- era o 400 que quebrava o videoclipe).
            MediaSource vs = new ProgressiveMediaSource.Factory(f)
                .createMediaSource(MediaItem.fromUri(v));
            MediaSource as = new ProgressiveMediaSource.Factory(f)
                .createMediaSource(MediaItem.fromUri(src.audio));
            ms = new MergingMediaSource(vs, as);
        }
        // Posicao inicial direto na fonte: prepare()+seekTo() fazia o
        // player carregar o comeco e depois buscar o meio (duas
        // rodadas de range no proxy lento = stall na troca).
        player.setMediaSource(ms, Math.max(0, pos));
    }
    void setSource(String url) { setSource(url, null); }
    void setSource(String url, String ua) { setSource(url, ua, null); }
    void setSource(String url, String ua, java.util.Map<String,String> headers) {
        if (url == null || url.isEmpty()) {
            android.util.Log.e("LilHub", "setSource sem URL");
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
            .setConnectTimeoutMs(6000).setReadTimeoutMs(25000); // stitcher frio demora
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
        updateKeepScreenOn();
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
        // Modo So Clipe: pula direto pra proxima com videoclipe
        // conhecido (detectando as desconhecidas no caminho).
        if (clipOnly) {
            int ni = clipOnlyNextIndex();
            if (ni < 0) { appendClipPool(); ni = clipOnlyNextIndex(); }
            if (ni >= 0) {
                qIndex = ni;
                android.util.Log.i("LilHub", "so clipe next idx=" + qIndex
                    + " " + queue.get(qIndex).title);
                playCurrent(); ensureRelated(); return;
            }
            clipOnly = false;
            prefs.edit().putBoolean("set_clip_only", false).apply();
            toast("Nenhuma música com videoclipe por perto — Modo Só Clipe desligado.");
        }
        // Aleatorio embaralha ao ligar, nao a cada avanco (era
        // reordenacao + toast + save na UI a cada next).
        if (qIndex + 1 < queue.size()) {
            qIndex++;
            android.util.Log.i("LilHub", "next idx=" + qIndex + "/" + queue.size()
                + " " + queue.get(qIndex).title);
            playCurrent(); ensureRelated(); return;
        }
        // Fim da fila: NUNCA volta pro inicio sozinho. A reposicao
        // infinita busca relacionadas e continua; repetir a fila
        // inteira so acontece se ele ligar explicitamente (repeat=1).
        if (repeat == 1) { qIndex = 0; playCurrent(); ensureRelated(); return; }
        if (!prefs.getBoolean("set_autoplay_radio", true)) {
            // Radio automatica desligada por ele nos Ajustes: a
            // fila acaba aqui, sem voltar pro comeco.
            pendingAdvance = false; hideLoading();
            toast("Fim da fila.");
            refreshPlayerBar(); refreshUpNext();
            return;
        }
        pendingAdvance = true;
        showLoading();
        // Se uma busca ja esta em andamento, o callback dela (ou o
        // retry agendado / watchdog do tick) avanca quando encher.
        if (!fetchingRelated) ensureRelated();
        else scheduleRelatedRetry(queueGen, 3000);
        refreshPlayerBar(); refreshUpNext();
    }
    void prevSong() {
        pendingAdvance = false;
        if (player.getCurrentPosition() > 4000 || qIndex <= 0) { player.seekTo(0); return; }
        qIndex--;
        playCurrent(); refreshUpNext();
    }
    // Tela acordada enquanto algo TOCA (musica, radio, filme,
    // TV ao vivo): sem isso o protetor de tela (Dream) do
    // projetor entrava apos o timeout mesmo com musica tocando,
    // porque o FLAG_KEEP_SCREEN_ON so existia nos players de
    // video. Pausou/parou/acabou -> solta, o Dream volta ao
    // normal. No celular so segura no video (musica em segundo
    // plano nao deve travar a tela acesa).
    boolean keepScreenOnApplied = false;
    void updateKeepScreenOn() {
        boolean active = false;
        try {
            active = player != null && !nowKind.isEmpty()
                && (resolving || (player.getPlayWhenReady()
                    && player.getPlaybackState() != Player.STATE_ENDED
                    && player.getPlaybackState() != Player.STATE_IDLE))
                && (!PHONE || cinePlayerOpen || nowKind.equals("tv"));
        } catch (Exception ignored) {}
        if (active == keepScreenOnApplied) return;
        keepScreenOnApplied = active;
        try {
            if (active) getWindow().addFlags(
                android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getWindow().clearFlags(
                android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (root != null) root.setKeepScreenOn(active);
        } catch (Exception ignored) {}
        android.util.Log.i("LilHub", "keepScreenOn=" + active
            + " kind=" + nowKind);
    }
    void togglePlay() {
        if (player.isPlaying()) { player.pause(); hideLoading(); }
        else if (nowKind.equals("music") && currentSong() != null
                && player.getPlaybackState() == Player.STATE_IDLE) playCurrent();
        else player.play();
        updateKeepScreenOn();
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
        if (screen.equals("lilcine")) {
            label = "\u2315  Buscar filme ou s\u00e9rie"; mode = "cine";
            back = new Runnable() { public void run() { showLilCine(); } };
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
    String lastSvcKey = "";
    void updateMusicService() {
        if (!PHONE || svcStoppedByUser) return;
        Song x = nowKind.equals("music") ? currentSong() : null;
        if (x == null) {
            if (!lastSvcKey.isEmpty()) {
                lastSvcKey = "";
                try { stopService(new Intent(this, MusicService.class)); }
                catch (Exception ignored) {}
            }
            return;
        }
        boolean playing = player != null && player.isPlaying();
        boolean liked = isLiked(x);
        String key = x.id + "|" + playing + "|" + songTitle(x)
            + "|" + shuffle + "|" + repeat + "|" + liked;
        if (key.equals(lastSvcKey)) return;
        lastSvcKey = key;
        Intent i = new Intent(this, MusicService.class);
        i.putExtra("title", songTitle(x));
        i.putExtra("artist", songArtist(x));
        i.putExtra("album", x.album == null ? "" : x.album);
        i.putExtra("image", x.image == null ? "" : x.image);
        i.putExtra("playing", playing);
        i.putExtra("shuffle", shuffle);
        i.putExtra("repeat", repeat);
        i.putExtra("liked", liked);
        i.putExtra("pos", player == null ? 0 : Math.max(0, player.getCurrentPosition()));
        long dur = player == null ? 0 : player.getDuration();
        i.putExtra("dur", dur > 0 ? dur : (long) x.duration * 1000L);
        try {
            if (android.os.Build.VERSION.SDK_INT >= 26) startForegroundService(i);
            else startService(i);
        } catch (Exception ignored) {}
    }
    void refreshPlayerBar() {
        updateMusicService();
        if (PHONE) {
            playerBarHost.setVisibility(View.GONE);
            if (nowKind.isEmpty() || expandedOpen || cinePlayerOpen) {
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
        else if (nowKind.equals("cine")) showJamPlayer();
    }
    void buildMiniPlayer(final FrameLayout host) {
        LinearLayout bar = col();
        bar.setBackground(PHONE ? glassDark(36)
            : roundStroke(0xF2161616, 40, 0xFF333333, 2));
        pad(bar, 18, 10, 18, 14);
        bar.setClipChildren(false); bar.setClipToPadding(false);
        LinearLayout r = row();
        r.setGravity(Gravity.CENTER_VERTICAL);
        miniCover = new ImageView(this);
        miniCover.setScaleType(ImageView.ScaleType.CENTER_CROP);
        miniCover.setBackground(round(CARD2, 8));
        if (PHONE) clipRound(miniCover, 14);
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
                else if (nowKind.equals("cine")) cineSeekTo(cineEffectivePos() - 10000);
            }}));
        miniPlay = (TextView) miniBtn("\u25b6", 20, TXT, GREEN, new View.OnClickListener() {
            public void onClick(View v) { togglePlay(); } });
        r.addView(miniPlay, lp(s(58), s(58)));
        r.addView(miniBtn("\u23ed", 18, TXT, 0x00000000, new View.OnClickListener() {
            public void onClick(View v) {
                if (nowKind.equals("music")) nextSong(false); else if (nowKind.equals("tv")) tvZap(1);
                else if (nowKind.equals("cine")) cineSeekTo(cineEffectivePos() + 10000);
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
        long dur = nowKind.equals("cine") ? cineEffectiveDur() : player.getDuration();
        long pos = nowKind.equals("cine") ? cineEffectivePos() : player.getCurrentPosition();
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
            else if (nowKind.equals("cine")) showJamPlayer();
        }});
        bar.addView(t, lpM(s(400), -2, 16, 0, 6, 0));
        bar.addView(ctrlBtn("⏮", 22, TXT, new View.OnClickListener() { public void onClick(View v) {
            if (nowKind.equals("music")) prevSong(); else if (nowKind.equals("tv")) tvZap(-1);
            else if (nowKind.equals("cine")) cineSeekTo(cineEffectivePos() - 10000);
        }}));
        barPlay = (TextView) ctrlBtn("▶", 26, TXT, GREEN, new View.OnClickListener() { public void onClick(View v) { togglePlay(); } });
        bar.addView(barPlay, lp(s(76), s(76)));
        bar.addView(ctrlBtn("⏭", 22, TXT, new View.OnClickListener() { public void onClick(View v) {
            if (nowKind.equals("music")) nextSong(false); else if (nowKind.equals("tv")) tvZap(1);
            else if (nowKind.equals("cine")) cineSeekTo(cineEffectivePos() + 10000);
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
        bar.addView(ctrlBtn("☰ Fila", 17, TXT, new View.OnClickListener() { public void onClick(View v) {
            if (nowKind.equals("music")) showQueue();
        }}));
        bar.addView(ctrlBtn("⤢ Abrir", 17, TXT, new View.OnClickListener() { public void onClick(View v) {
            if (nowKind.equals("music")) showExpanded();
            else if (nowKind.equals("tv")) showTvPlayer();
            else if (nowKind.equals("cine")) showJamPlayer();
        }}));
        playerBarHost.removeAllViews();
        FrameLayout.LayoutParams blp = new FrameLayout.LayoutParams(-1, -1);
        blp.setMargins(s(48), s(6), s(48), s(6));
        playerBarHost.addView(bar, blp);
    }

    // ---------- videoclipe (Musica / Videoclipe) ----------
    // Igual YouTube Music: alterna sem perder posicao, fila nem
    // gosto. O clipe vem do mesmo video quando ele ja e o clipe;
    // faixa so de audio (Topic, "official audio", letra) busca o
    // clipe oficial da mesma musica. Fonte: proxy Invidious com
    // itag progressivo 22 (720p) e 18 (360p), que ja traz audio e
    // video juntos -- mesma rota provada da musica, sem PC.
    boolean clipLooksAudioOnly(Song x) {
        String t = nz(x.title).toLowerCase(Locale.ROOT);
        String a = nz(x.artist).toLowerCase(Locale.ROOT);
        return a.endsWith("- topic") || a.endsWith("topic")
            || t.contains("official audio") || t.contains("audio oficial")
            || t.contains("(audio)") || t.contains("[audio]")
            || t.contains("lyric") || t.contains("letra")
            || !"yt".equals(x.source);
    }
    Song pickClipCandidate(Song x, List<Song> songs) {
        Song best = null; double bestScore = 0;
        String wantT = normTitle(songTitle(x));
        String wantA = normTitle(songArtist(x));
        for (Song c : songs) {
            if (c == null || c.id == null || c.id.length() != 11) continue;
            if (c.id.equals(x.id)) continue;
            String ct = nz(c.title).toLowerCase(Locale.ROOT);
            String nct = normTitle(c.title);
            String nca = normTitle(c.artist);
            if (!nct.contains(wantT) && !wantT.contains(nct)) continue;
            double score = 2;
            if (!wantA.isEmpty() && (nct.contains(wantA) || nca.contains(wantA)
                    || wantA.contains(nca))) score += 3;
            if (ct.contains("official video") || ct.contains("music video")
                    || ct.contains("videoclipe") || ct.contains("clipe oficial")
                    || ct.contains("(official") || ct.contains("[official")) score += 4;
            if (ct.contains("lyric") || ct.contains("letra")
                    || ct.contains("official audio") || ct.contains("audio oficial")
                    || ct.contains("cover") || ct.contains("karaoke")
                    || ct.contains("live") || ct.contains("ao vivo")
                    || ct.contains("remix") || ct.contains("reaction")
                    || ct.contains("sped") || ct.contains("slowed")) score -= 6;
            if (x.duration > 0 && c.duration > 0) {
                int diff = c.duration - x.duration;
                if (diff < -45 || diff > 120) continue;
                score -= Math.abs(diff) / 30.0;
            }
            if (score > bestScore) { bestScore = score; best = c; }
        }
        return bestScore >= 4 ? best : null;
    }
    // ---------- deteccao: so mostra botao/icone com clipe de verdade ----------
    boolean clipTitleExplicit(String title) {
        String t = nz(title).toLowerCase(Locale.ROOT);
        if (t.contains("lyric") || t.contains("letra")
                || t.contains("official audio") || t.contains("audio oficial")
                || t.contains("cover") || t.contains("karaoke")
                || t.contains("live") || t.contains("ao vivo")
                || t.contains("remix")) return false;
        return t.contains("visualizer") || t.contains("official video") || t.contains("music video")
            || t.contains("videoclipe") || t.contains("clipe oficial")
            || t.contains("video oficial") || t.contains("vídeo oficial")
            || t.contains("(official music") || t.contains("[official music");
    }
    boolean songIsClipItself(Song x) {
        return x != null && "yt".equals(x.source) && x.id != null
            && x.id.length() == 11 && !clipLooksAudioOnly(x)
            && clipTitleExplicit(x.title);
    }
    void putClipLink(String songId, String value) {
        clipLinkCache.put(songId, value);
        prefs.edit().putString("clipvid_" + songId, value).apply();
    }
    String knownClipVideoId(Song x) {
        if (x == null || x.id == null || x.id.isEmpty()) return null;
        String cached = clipLinkCache.get(x.id);
        if (cached == null) cached = "";
        if (cached.length() == 11) return cached;
        if (songIsClipItself(x)) {
            putClipLink(x.id, x.id);
            return x.id;
        }
        return null;
    }
    boolean clipKnownNone(Song x) {
        if (x == null || x.id == null) return false;
        String cached = clipLinkCache.get(x.id);
        if (cached == null) cached = "";
        if (!cached.startsWith("none:")) return false;
        try {
            long at = Long.parseLong(cached.substring(5));
            return System.currentTimeMillis() - at < 7L * 24 * 3600 * 1000;
        } catch (Exception e) { return false; }
    }
    TextView clipIconView(final Song x) {
        TextView badge = tv("🎬", 12, TXT, true);
        badge.setBackground(round(0xCC12351F, 20));
        pad(badge, 8, 3, 8, 3);
        badge.setContentDescription("Tem videoclipe");
        boolean has = knownClipVideoId(x) != null;
        // INVISIBLE (nao GONE) reserva o espacinho: o icone aparece
        // sem empurrar nem cortar o texto do lado.
        badge.setVisibility(has ? View.VISIBLE : View.INVISIBLE);
        if (x != null && x.id != null && !x.id.isEmpty()) {
            List<java.lang.ref.WeakReference<TextView>> list = clipIconViews.get(x.id);
            if (list == null) {
                list = new ArrayList<>();
                clipIconViews.put(x.id, list);
            }
            list.add(new java.lang.ref.WeakReference<TextView>(badge));
            if (!has) enqueueClipDetect(x, false);
        }
        return badge;
    }
    void refreshClipIcons(String songId) {
        if (songId == null) return;
        List<java.lang.ref.WeakReference<TextView>> list = clipIconViews.get(songId);
        if (list == null) return;
        String cached = clipLinkCache.get(songId);
        boolean has = cached != null && cached.length() == 11;
        java.util.Iterator<java.lang.ref.WeakReference<TextView>> it = list.iterator();
        while (it.hasNext()) {
            TextView badge = it.next().get();
            if (badge == null) { it.remove(); continue; }
            badge.setVisibility(has ? View.VISIBLE : View.INVISIBLE);
        }
        if (list.isEmpty()) clipIconViews.remove(songId);
    }
    void notifyClipWaiters(String songId, boolean found) {
        List<Cb<Boolean>> waiters = clipDetectWaiters.remove(songId);
        if (waiters == null) return;
        for (Cb<Boolean> w : waiters) {
            try { w.ok(found); } catch (Throwable e) {
                android.util.Log.e("LilHub", "espera videoclipe falhou", e);
            }
        }
    }
    void enqueueClipDetect(Song x, boolean priority) {
        detectClip(x, priority, null);
    }
    void detectClip(final Song x, boolean priority, Cb<Boolean> waiter) {
        if (x == null || x.id == null || x.id.isEmpty()
                || songTitle(x).isEmpty()) {
            if (waiter != null) waiter.ok(false);
            return;
        }
        if (knownClipVideoId(x) != null) {
            refreshClipIcons(x.id);
            if (waiter != null) waiter.ok(true);
            return;
        }
        if (clipKnownNone(x)) {
            if (waiter != null) waiter.ok(false);
            return;
        }
        Long cool = clipDetectCooldown.get(x.id);
        if (cool != null && System.currentTimeMillis() - cool < 2 * 60 * 1000L) {
            if (waiter != null) waiter.ok(false);
            return;
        }
        if (waiter != null) {
            List<Cb<Boolean>> list = clipDetectWaiters.get(x.id);
            if (list == null) {
                list = new ArrayList<>();
                clipDetectWaiters.put(x.id, list);
            }
            list.add(waiter);
        }
        if (clipDetectQueued.contains(x.id)) {
            if (priority) {
                // Musica atual/player aberto passa na frente da fila.
                java.util.Iterator<Song> it = clipDetectQueue.iterator();
                while (it.hasNext()) if (x.id.equals(it.next().id)) it.remove();
                clipDetectQueue.addFirst(x);
            }
        } else {
            if (clipDetectQueue.size() >= 160) {
                if (!priority) { notifyClipWaiters(x.id, false); return; }
                Song dropped = clipDetectQueue.pollLast();
                if (dropped != null) {
                    clipDetectQueued.remove(dropped.id);
                    notifyClipWaiters(dropped.id, false);
                }
            }
            clipDetectQueued.add(x.id);
            if (priority) clipDetectQueue.addFirst(x);
            else clipDetectQueue.addLast(x);
        }
        // Respiro antes de comecar: renderizar a tela e dar play
        // vem primeiro, a deteccao nunca segura a interface.
        ui.postDelayed(new Runnable() { public void run() {
            processClipDetectQueue();
        }}, priority ? 0 : 300);
    }
    void processClipDetectQueue() {
        // Paralelo (4 por vez): uma busca por vez com pausa fazia o
        // icone demorar dezenas de segundos numa tela cheia de
        // musicas. Resultado continua guardado (memoria + prefs) e
        // a busca em si usa o cache de busca em disco.
        while (clipDetectRunning < 4 && !clipDetectQueue.isEmpty()) {
            final Song x = clipDetectQueue.pollFirst();
            clipDetectQueued.remove(x.id);
            if (knownClipVideoId(x) != null) {
                refreshClipIcons(x.id);
                notifyClipWaiters(x.id, true);
                continue;
            }
            if (clipKnownNone(x)) {
                notifyClipWaiters(x.id, false);
                continue;
            }
            clipDetectRunning++;
            String q = songArtist(x) + " " + songTitle(x) + " official video";
            searchSongs(q, 12, new Cb<List<Song>>() {
                public void ok(List<Song> songs) {
                    clipDetectRunning--;
                    if (songs == null || songs.isEmpty()) {
                        // Rede/instancia falhou: nao marca "sem clipe",
                        // so espera pra tentar de novo depois.
                        clipDetectCooldown.put(x.id, System.currentTimeMillis());
                        notifyClipWaiters(x.id, false);
                    } else {
                        Song clip = pickClipCandidate(x, songs);
                        if (clip != null) {
                            putClipLink(x.id, clip.id);
                            android.util.Log.i("LilHub", "videoclipe detectado: "
                                + x.title + " -> " + clip.id);
                            refreshClipIcons(x.id);
                            notifyClipWaiters(x.id, true);
                            Song cur = currentSong();
                            if (cur != null && cur.id.equals(x.id))
                                prefetchClipSource(x);
                        } else {
                            putClipLink(x.id,
                                "none:" + System.currentTimeMillis());
                            refreshClipIcons(x.id);
                            notifyClipWaiters(x.id, false);
                        }
                    }
                    refreshClipToggle();
                    processClipDetectQueue();
                }
            });
        }
    }
    void setClipMode(boolean on) {
        Song x = currentSong();
        if (x == null || !nowKind.equals("music")) return;
        // Botao so existe com clipe conhecido; guarda extra aqui.
        if (on && knownClipVideoId(x) == null && !clipActive) return;
        clipMode = on;
        prefs.edit().putBoolean("set_clip_mode", on).apply();
        if (!on && clipOnly) {
            clipOnly = false;
            prefs.edit().putBoolean("set_clip_only", false).apply();
        }
        refreshClipToggle();
        if (on) {
            clipFailedSongId = "";
            clipProbeFailed.remove(x.id);
            if (!clipActive) startClipSwitch(true);
        } else if (clipActive) {
            clipGen++; clipResolving = false;
            restartAudioAt(player.getCurrentPosition(),
                player.getPlayWhenReady());
        } else { clipGen++; clipResolving = false; hideLoading(); }
    }
    void refreshClipToggle() {
        // Alternador inteiro so aparece quando a musica atual tem
        // videoclipe de verdade (ou ja esta tocando o clipe).
        Song cur = currentSong();
        boolean show = clipActive
            || (cur != null && nowKind.equals("music")
                && knownClipVideoId(cur) != null);
        if (expClipToggle != null)
            expClipToggle.setVisibility(show ? View.VISIBLE : View.GONE);
        if (expMusicBtn != null) {
            expMusicBtn.setTextColor(clipMode ? MUT : Color.BLACK);
            expMusicBtn.setBackground(round(clipMode ? CARD2 : GREEN, 40));
        }
        if (expClipBtn != null) {
            expClipBtn.setTextColor(clipMode ? Color.BLACK : MUT);
            expClipBtn.setBackground(round(clipMode ? GREEN : CARD2, 40));
        }
    }
    View clipToggleView() {
        LinearLayout seg = row();
        seg.setBackground(round(0xCC161616, 40));
        pad(seg, 6, 6, 6, 6);
        expMusicBtn = (TextView) ctrlBtn("♪ Música", PHONE ? 14 : 16, TXT,
            new View.OnClickListener() {
                public void onClick(View v) { setClipMode(false); } });
        expClipBtn = (TextView) ctrlBtn("▶ Videoclipe", PHONE ? 14 : 16, TXT,
            new View.OnClickListener() {
                public void onClick(View v) { setClipMode(true); } });
        seg.addView(expMusicBtn);
        seg.addView(expClipBtn, lpM(-2, -2, 6, 0, 0, 0));
        expClipToggle = seg;
        refreshClipToggle();
        prefetchClipSource(currentSong());
        // Ainda nao sabe se tem clipe: detecta na frente da fila e
        // o botao aparece sozinho se confirmar (sem travar nada).
        final Song cur = currentSong();
        if (cur != null && !clipActive && knownClipVideoId(cur) == null
                && !clipKnownNone(cur)) {
            detectClip(cur, true, new Cb<Boolean>() {
                public void ok(Boolean found) {
                    Song now = currentSong();
                    if (now == null || !cur.id.equals(now.id)) return;
                    refreshClipToggle();
                    if (found && clipMode && !clipActive && !clipResolving)
                        startClipSwitch(false);
                }
            });
        }
        return seg;
    }
    void prefetchClipSource(Song x) {
        if (x == null) return;
        String videoId = knownClipVideoId(x);
        if (videoId == null) return;
        resolveClipSource(videoId, null);
    }
    void resolveClipSource(final String videoId, final Cb<ClipSrc> cb) {
        ClipSrc hit = clipSrcCache.get(videoId);
        if (hit != null
                && System.currentTimeMillis() - hit.at < 2L * 3600 * 1000) {
            if (cb != null) cb.ok(hit);
            return;
        }
        synchronized (clipSrcWaiters) {
            List<Cb<ClipSrc>> w = clipSrcWaiters.get(videoId);
            if (w != null) { if (cb != null) w.add(cb); return; }
            w = new ArrayList<>();
            if (cb != null) w.add(cb);
            clipSrcWaiters.put(videoId, w);
        }
        net.execute(new Runnable() { public void run() {
            ClipSrc src = null;
            // Duas tentativas: a API da instancia as vezes demora/
            // falha uma vez (foi o que jogou o DARE na reserva
            // deterministica em 720p, pesada demais pro proxy).
            for (int attempt = 0; attempt < 2 && src == null; attempt++) {
                try {
                    JSONObject o = new JSONObject(httpGet(INVIDIOUS[0]
                        + "/api/v1/videos/" + enc(videoId) + "?local=true"));
                    src = parseClipFormats(o);
                } catch (Exception e) {
                    android.util.Log.i("LilHub",
                        "videoclipe formatos falhou " + e);
                }
            }
            if (src == null) {
                // Reserva instantanea: URLs deterministicas do proxy
                // nos itags adaptativos (135=480p AVC, 134=360p,
                // 140=AAC), mesmo caminho provado do audio. 480p e nao
                // 720p: sondado no HY320 em 16/12, o range do 720p
                // estourou 15s e o clipe nunca saia do buffering.
                src = new ClipSrc();
                src.video = INVIDIOUS[0] + "/latest_version?id="
                    + enc(videoId) + "&itag=135&local=true";
                src.altVideo = INVIDIOUS[0] + "/latest_version?id="
                    + enc(videoId) + "&itag=134&local=true";
                src.audio = INVIDIOUS[0] + "/latest_version?id="
                    + enc(videoId) + "&itag=140&local=true";
                src.label = "videoclipe/proxy-480";
            }
            src.at = System.currentTimeMillis();
            clipSrcCache.put(videoId, src);
            final ClipSrc fs = src;
            final List<Cb<ClipSrc>> waiters;
            synchronized (clipSrcWaiters) {
                waiters = clipSrcWaiters.remove(videoId);
            }
            if (waiters != null && !waiters.isEmpty())
                ui.post(new Runnable() { public void run() {
                    for (Cb<ClipSrc> w : waiters) {
                        try { w.ok(fs); } catch (Throwable e) {
                            android.util.Log.e("LilHub",
                                "espera videoclipe falhou", e);
                        }
                    }
                }});
        }});
    }
    ClipSrc parseClipFormats(JSONObject o) {
        if (o == null) return null;
        JSONArray fmts = o.optJSONArray("adaptiveFormats");
        if (fmts == null || fmts.length() == 0) return null;
        String v720 = "", v480 = "", v360 = "", vAny = "";
        String a140 = "", aMp4 = "", aAny = "";
        for (int i = 0; i < fmts.length(); i++) {
            JSONObject f = fmts.optJSONObject(i);
            if (f == null) continue;
            String url = f.optString("url");
            String type = f.optString("type");
            int itag = f.optInt("itag");
            if (url.isEmpty()) continue;
            if (type.startsWith("video/mp4")
                    && type.contains("avc1")) {
                if (itag == 136) v720 = url;
                else if (itag == 135) v480 = url;
                else if (itag == 134) v360 = url;
                else if (vAny.isEmpty()) vAny = url;
            } else if (type.startsWith("audio/")) {
                if (itag == 140) a140 = url;
                else if (type.startsWith("audio/mp4") && aMp4.isEmpty())
                    aMp4 = url;
                else if (aAny.isEmpty()) aAny = url;
            }
        }
        // TV/projetor comeca em 480p AVC + AAC: sondado no HY320
        // em 16/12, o range de video do proxy e lento/instavel
        // (720p estourou 15s no meio do DARE e o clipe nunca saiu
        // do buffering; 360p respondeu em ~1s). 480p comeca rapido
        // e 360p fica de reserva. Celular mantem 720p.
        String video = PHONE
            ? (!v720.isEmpty() ? v720
                : !v480.isEmpty() ? v480
                : !v360.isEmpty() ? v360 : vAny)
            : (!v480.isEmpty() ? v480
                : !v360.isEmpty() ? v360
                : !v720.isEmpty() ? v720 : vAny);
        String audio = !a140.isEmpty() ? a140
            : !aMp4.isEmpty() ? aMp4 : aAny;
        if (video.isEmpty() || audio.isEmpty()) return null;
        ClipSrc src = new ClipSrc();
        src.video = video; src.audio = audio;
        src.altVideo = !v360.isEmpty() && !v360.equals(video) ? v360
            : !v480.isEmpty() && !v480.equals(video) ? v480 : "";
        src.label = "videoclipe/" + (video.equals(v720) ? "720"
            : video.equals(v480) ? "480" : "360");
        return src;
    }
    void startClipSwitch(final boolean manual) {
        final Song x = currentSong();
        if (x == null || !nowKind.equals("music") || clipActive
                || clipResolving) return;
        if (!manual && x.id.equals(clipFailedSongId)) return;
        String videoId = knownClipVideoId(x);
        if (videoId == null) {
            // Sem confirmacao nao troca nem mostra botao: detecta
            // primeiro (musica continua tocando) e so entao decide.
            detectClip(x, true, new Cb<Boolean>() {
                public void ok(Boolean found) {
                    Song now = currentSong();
                    if (now == null || !x.id.equals(now.id)) return;
                    refreshClipToggle();
                    if (found && clipMode) startClipSwitch(manual);
                    else clipFail(x, manual);
                }
            });
            return;
        }
        clipResolving = true;
        final int gen = ++clipGen;
        showLoading();
        final String vid = videoId;
        // Sem sonda: a sonda nos itags 22/18 era a causa do
        // "videoclipe nao funciona" (400 -- nao existe mais formato
        // progressivo) e ainda atrasava a troca. Fonte pre-buscada
        // = troca imediata; erro/stall cai pra reserva e pra musica.
        resolveClipSource(vid, new Cb<ClipSrc>() {
            public void ok(ClipSrc src) {
                if (gen != clipGen || currentSong() != x
                        || !nowKind.equals("music")) {
                    clipResolving = false; return;
                }
                clipResolving = false;
                if (src == null) { clipFail(x, manual); return; }
                switchToClip(x, vid, src, false);
            }
        });
    }
    // Surface unica reaproveitada entre reconstrucoes da tela
    // cheia: criar uma SurfaceView nova a cada troca de faixa
    // fazia a antiga ser destruida depois da nova entrar e o
    // player perdia a imagem (preto com audio tocando).
    android.view.SurfaceView clipSurfaceView() {
        if (clipSurface == null) {
            clipSurface = new android.view.SurfaceView(this);
            clipSurface.getHolder().addCallback(
                new android.view.SurfaceHolder.Callback() {
                    public void surfaceCreated(android.view.SurfaceHolder h) {
                        if (clipActive && expandedOpen) clipAttachSurface();
                    }
                    public void surfaceChanged(android.view.SurfaceHolder h,
                            int f, int w, int hh) {
                        if (clipActive) clipApplyAspect();
                    }
                    public void surfaceDestroyed(android.view.SurfaceHolder h) {
                        android.util.Log.i("LilHub", "surface clipe destruida");
                    }
                });
        }
        android.view.ViewParent parent = clipSurface.getParent();
        if (parent instanceof ViewGroup)
            ((ViewGroup) parent).removeView(clipSurface);
        return clipSurface;
    }
    void clipAttachSurface() {
        if (clipSurface == null || player == null) return;
        try { player.setVideoSurfaceView(clipSurface); }
        catch (Throwable e) {
            android.util.Log.e("LilHub", "reanexar surface clipe falhou", e);
        }
        clipApplyAspect();
    }
    // Vigia de primeiro frame: audio tocando (READY/playing) sem
    // imagem por 6s = tela preta. Reanexa a surface uma vez,
    // depois qualidade reserva, depois volta pra musica (ou pula
    // pra proxima com clipe, no Modo So Clipe).
    void clipFrameWatchdog(final int gen, final long startedAt) {
        ui.postDelayed(new Runnable() { public void run() {
            if (gen != clipGen || !clipActive || clipFrameSeen
                    || !nowKind.equals("music")) return;
            boolean ready = player.getPlaybackState() == Player.STATE_READY
                || player.isPlaying();
            if (!ready) {
                if (System.currentTimeMillis() - startedAt < 45000)
                    clipFrameWatchdog(gen, startedAt);
                return;
            }
            if (!expandedOpen) return; // sem tela, sem preto p/ corrigir
            Song x = currentSong();
            if (clipRecoverStage == 0) {
                clipRecoverStage = 1;
                android.util.Log.i("LilHub",
                    "videoclipe sem imagem, reanexando surface");
                try { player.clearVideoSurfaceView(clipSurface); }
                catch (Exception ignored) {}
                ui.postDelayed(new Runnable() { public void run() {
                    if (gen == clipGen && clipActive) clipAttachSurface();
                }}, 250);
                clipFrameWatchdog(gen, System.currentTimeMillis());
            } else if (!clipAltTried && x != null
                    && !clipVideoId.isEmpty()) {
                ClipSrc src = clipSrcCache.get(clipVideoId);
                if (src != null && !src.altVideo.isEmpty()) {
                    android.util.Log.i("LilHub",
                        "videoclipe sem imagem, qualidade reserva");
                    switchToClip(x, clipVideoId, src, true);
                    return;
                }
                clipFallbackToAudio();
            } else clipFallbackToAudio();
        }}, 6000);
    }
    // ---------- Modo So Clipe (v2.26.0) ----------
    int clipOnlyNextIndex() {
        int detects = 0;
        for (int i = qIndex + 1; i < queue.size(); i++) {
            Song q = queue.get(i);
            if (knownClipVideoId(q) != null) return i;
            if (detects < 4 && !clipKnownNone(q)) {
                enqueueClipDetect(q, false); detects++;
            }
        }
        return -1;
    }
    int appendClipPool() {
        java.util.Set<String> inQueue = new java.util.HashSet<>();
        for (Song q : queue) if (q.id != null) inQueue.add(q.id);
        List<Song> pool = new ArrayList<>();
        for (Song q : likedSongs())
            if (q.id != null && !inQueue.contains(q.id)
                    && knownClipVideoId(q) != null) pool.add(q);
        for (Song q : historySongs())
            if (q.id != null && !inQueue.contains(q.id)
                    && knownClipVideoId(q) != null
                    && !pool.contains(q)) pool.add(q);
        java.util.Collections.shuffle(pool);
        int added = 0;
        for (Song q : pool) {
            if (added >= 12) break;
            Song c = queueCopy(q, false, "Só videoclipes");
            queue.add(c); added++;
        }
        if (added > 0) saveQueueState();
        return added;
    }
    void setClipOnly(boolean on) {
        clipOnly = on;
        prefs.edit().putBoolean("set_clip_only", on).apply();
        if (!on) { toast("Modo Só Clipe desligado."); return; }
        clipMode = true;
        prefs.edit().putBoolean("set_clip_mode", true).apply();
        appendClipPool();
        Song cur = currentSong();
        toast("Modo Só Clipe ligado: só músicas com videoclipe, um atrás do outro.");
        if (cur != null && knownClipVideoId(cur) != null) {
            if (!clipActive && !clipResolving) startClipSwitch(false);
        } else if (cur != null) {
            toast("Esta não tem videoclipe, indo pra próxima com clipe…");
            ui.postDelayed(new Runnable() { public void run() {
                if (clipOnly) nextSong(false);
            }}, 600);
        }
        refreshClipToggle(); refreshUpNext();
    }
    void switchToClip(Song x, String videoId, ClipSrc src, boolean alt) {
        long pos = Math.max(0, player.getCurrentPosition());
        boolean playing = player.getPlayWhenReady();
        clipActive = true; clipSongId = x.id; clipVideoId = videoId;
        clipAltTried = alt;
        clipFrameSeen = false; clipRecoverStage = 0;
        clipProbeFailed.remove(x.id);
        putClipLink(x.id, videoId);
        refreshClipIcons(x.id);
        curSource = src.label + (alt ? "-reserva" : "");
        android.util.Log.i("LilHub", "videoclipe " + x.title
            + " via " + curSource + " em " + pos + "ms");
        // Surface primeiro, fonte depois: o primeiro frame ja nasce
        // na tela. Fora da tela cheia, o video toca e a surface
        // entra quando a pessoa abrir o player.
        if (expandedOpen) showExpanded();
        setClipSource(src, alt, pos);
        player.prepare();
        if (playing) player.play(); else player.pause();
        refreshPlayerBar();
        // Watchdog com progresso: o range de video do proxy pode
        // levar >8s so pra comecar no projetor (provado no DARE:
        // watchdog fixo de 8s desistia com o buffer ainda andando).
        // So desiste se o buffer ficar 12s sem avancar, ou 35s no
        // total; ai tenta a qualidade reserva uma vez e so depois
        // volta pra musica na posicao.
        final int gen = clipGen; final Song sx = x;
        final ClipSrc fsrc = src; final String fvid = videoId;
        clipWatchdog(gen, sx, fvid, fsrc,
            System.currentTimeMillis(), -1, System.currentTimeMillis());
        clipFrameWatchdog(gen, System.currentTimeMillis());
    }
    void clipWatchdog(final int gen, final Song sx, final String fvid,
            final ClipSrc fsrc, final long startedAt,
            final long lastBuffered, final long lastProgressAt) {
        ui.postDelayed(new Runnable() { public void run() {
            if (gen != clipGen || !clipActive || currentSong() != sx
                    || !player.getPlayWhenReady() || player.isPlaying()
                    || player.getPlaybackState() != Player.STATE_BUFFERING)
                return;
            long now = System.currentTimeMillis();
            long buffered = player.getBufferedPosition();
            long progressAt = buffered > lastBuffered ? now : lastProgressAt;
            android.util.Log.i("LilHub", "videoclipe buffer "
                + buffered + "ms estado=" + player.getPlaybackState()
                + " fonte=" + curSource);
            if (now - progressAt < 12000 && now - startedAt < 35000) {
                clipWatchdog(gen, sx, fvid, fsrc, startedAt,
                    Math.max(buffered, lastBuffered), progressAt);
                return;
            }
            if (!clipAltTried && !fsrc.altVideo.isEmpty()) {
                android.util.Log.i("LilHub",
                    "videoclipe travou, qualidade reserva");
                switchToClip(sx, fvid, fsrc, true);
            } else {
                android.util.Log.i("LilHub",
                    "videoclipe nao andou, voltando pra musica");
                clipFallbackToAudio();
            }
        }}, 4000);
    }
    void clipFail(Song x, boolean manual) {
        clipResolving = false;
        clipFailedSongId = x.id;
        hideLoading();
        android.util.Log.i("LilHub", "sem videoclipe para " + x.title);
        refreshClipToggle();
        if (manual) {
            // Aviso honesto e continua a musica de onde estava.
            clipMode = false;
            prefs.edit().putBoolean("set_clip_mode", false).apply();
            refreshClipToggle();
            String hadV = clipLinkCache.get(x.id);
            boolean had = hadV != null && hadV.length() == 11;
            toast(had ? "Videoclipe falhou, voltando pra música."
                      : "Sem videoclipe para esta música.");
        }
    }
    void clipOnError() {
        Song x = currentSong();
        ClipSrc src = clipVideoId.isEmpty() ? null
            : clipSrcCache.get(clipVideoId);
        if (x != null && src != null && !clipAltTried
                && !src.altVideo.isEmpty()) {
            android.util.Log.i("LilHub",
                "videoclipe erro, qualidade reserva");
            switchToClip(x, clipVideoId, src, true);
            return;
        }
        clipFallbackToAudio();
    }
    void clipFallbackToAudio() {
        Song x = currentSong();
        if (clipOnly && x != null) {
            clipActive = false;
            clipFailedSongId = x.id;
            if (!clipVideoId.isEmpty()) clipSrcCache.remove(clipVideoId);
            clipVideoId = "";
            hideLoading();
            toast("Esse clipe falhou, indo pro próximo…");
            ui.postDelayed(new Runnable() { public void run() {
                if (clipOnly) nextSong(true);
            }}, 500);
            return;
        }
        long pos = player == null ? 0 : player.getCurrentPosition();
        boolean playing = player != null && player.getPlayWhenReady();
        clipActive = false;
        if (x != null) {
            clipFailedSongId = x.id;
            if (!clipVideoId.isEmpty()) clipSrcCache.remove(clipVideoId);
            refreshClipIcons(x.id);
        }
        clipVideoId = "";
        hideLoading();
        toast("Videoclipe falhou, voltando pra música.");
        restartAudioAt(pos, playing);
    }
    void restartAudioAt(long pos, boolean playing) {
        clipActive = false; clipVideoId = ""; clipSongId = "";
        resumePosMs = pos;
        keepResumeOnce = true;
        suppressHistoryOnce = true;
        playCurrent();
        if (!playing) ui.postDelayed(new Runnable() { public void run() {
            if (!clipActive) player.pause();
        }}, 400);
        if (expandedOpen) showExpanded();
    }
    void clipApplyAspect() {
        // Ajustar inteiro com tarjas, sem depender da proporcao
        // escolhida pro filme: clipe sempre inteiro na tela.
        final android.view.SurfaceView surf = clipSurface;
        final View rootV = clipRoot;
        if (surf == null || rootV == null) return;
        ui.post(new Runnable() { public void run() {
            int pw = rootV.getWidth(), ph = rootV.getHeight();
            if (pw <= 0 || ph <= 0) return;
            float target = 16f / 9f;
            try {
                androidx.media3.common.VideoSize vs = player.getVideoSize();
                if (vs.width > 0 && vs.height > 0)
                    target = vs.width / (float) vs.height;
            } catch (Exception ignored) {}
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-1, -1);
            lp.gravity = Gravity.CENTER;
            float pa = pw / (float) ph;
            if (target > pa) { lp.width = pw; lp.height = Math.round(pw / target); }
            else { lp.height = ph; lp.width = Math.round(ph * target); }
            surf.setLayoutParams(lp);
        }});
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
        if (PHONE && !clipActive) fr.setBackground(auroraBg());
        if (clipActive) {
            // Videoclipe em tela cheia atras dos controles.
            fr.setBackgroundColor(Color.BLACK);
            clipRoot = fr;
            FrameLayout.LayoutParams svlp = new FrameLayout.LayoutParams(-1, -1);
            svlp.gravity = Gravity.CENTER;
            fr.addView(clipSurfaceView(), svlp);
            clipAttachSurface();
            // Capa da musica por cima ate o primeiro frame chegar:
            // na troca de faixa a tela mostra a capa, nunca preto.
            ImageView coverPh = new ImageView(this);
            coverPh.setScaleType(ImageView.ScaleType.CENTER_CROP);
            coverPh.setAlpha(0.85f);
            coverPh.setVisibility(clipFrameSeen ? View.GONE : View.VISIBLE);
            fr.addView(coverPh, new FrameLayout.LayoutParams(-1, -1));
            clipCover = coverPh;
            loadImg(coverPh, img500(x.image), s(768));
            View veil = new View(this);
            veil.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{0x99000000, 0x00000000, 0x00000000, 0xF2000000}));
            fr.addView(veil, new FrameLayout.LayoutParams(-1, -1));
        } else {
            // Mantem a surface p/ reaproveitar no proximo clipe;
            // so solta do player enquanto e so musica.
            if (clipSurface != null) {
                try { player.clearVideoSurfaceView(clipSurface); }
                catch (Exception ignored) {}
            }
            clipRoot = null; clipCover = null;
            ImageView bg = new ImageView(this);
            bg.setScaleType(ImageView.ScaleType.CENTER_CROP);
            bg.setAlpha(0.45f);
            fr.addView(bg, new FrameLayout.LayoutParams(-1, -1));
            if (PHONE) loadBlurred(bg, img500(x.image));
            else loadImg(bg, img500(x.image), s(768));
            // veu escuro pra leitura (degrade transparente -> preto)
            View veil = new View(this);
            veil.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{0x66000000, 0x33000000, 0xE6000000}));
            fr.addView(veil, new FrameLayout.LayoutParams(-1, -1));
        }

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
        head.addView(clipToggleView());
        page.addView(head);

        // verso atual grande a direita (como na previa)
        LinearLayout lyricCol = col();
        lyricCol.setGravity(PHONE ? Gravity.LEFT : Gravity.RIGHT);
        if (PHONE) { lyricCol.setBackground(glass(26)); pad(lyricCol, 30, 24, 30, 24); }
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
        if (!clipActive) page.addView(lyricCol, lpM(-1, -2, 0, 54, 0, 0));
        else { expLyricNow = null; expLyricNext = null; }

        LinearLayout spring = col();
        page.addView(spring, lpM(-1, 0, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) spring.getLayoutParams()).weight = 1;

        // capa + titulo/artista/curtida embaixo a esquerda
        LinearLayout mid = PHONE ? col() : row();
        if (!PHONE) mid.setGravity(Gravity.CENTER_VERTICAL);
        ImageView cover = new ImageView(this);
        cover.setScaleType(ImageView.ScaleType.CENTER_CROP);
        cover.setBackground(round(CARD2, 16));
        if (PHONE) clipRound(cover, 34);
        if (!clipActive && PHONE) {
            LinearLayout coverWrap = row();
            coverWrap.setGravity(Gravity.CENTER);
            coverWrap.addView(cover, lp(s(560), s(560)));
            mid.addView(coverWrap, lpM(-1, -2, 0, 6, 0, 28));
            loadImg(cover, img500(x.image), s(560));
        } else if (!clipActive) {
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
        LinearLayout heartRow = row(); heartRow.setGravity(Gravity.CENTER_VERTICAL);
        heartRow.addView(expHeart);
        heartRow.addView(ctrlBtn("☰ Fila", 17, TXT, new View.OnClickListener() {
            public void onClick(View v) { showQueue(); }}), lpM(-2, -2, 10, 0, 0, 0));
        heartRow.addView(ctrlBtn("＋ Fila", 17, TXT, new View.OnClickListener() {
            public void onClick(View v) { Song c = currentSong(); if (c != null) songMenu(c); }}),
            lpM(-2, -2, 6, 0, 0, 0));
        expClipOnlyBtn = (TextView) ctrlBtn(
            clipOnly ? "📺 Só clipes ✓" : "📺 Só clipes", 17,
            clipOnly ? GREEN : TXT, new View.OnClickListener() {
                public void onClick(View v) {
                    setClipOnly(!clipOnly);
                    if (expandedOpen) showExpanded();
                }});
        heartRow.addView(expClipOnlyBtn, lpM(-2, -2, 6, 0, 0, 0));
        if (PHONE && clipActive) heartRow.addView(
            ctrlBtn("⛶ Tela cheia", 17, TXT, new View.OnClickListener() {
                public void onClick(View v) {
                    phoneFullscreen = !phoneFullscreen;
                    applyFullscreen();
                }}), lpM(-2, -2, 6, 0, 0, 0));
        meta.addView(heartRow, lpM(-2, -2, -18, 0, 0, 0));
        mid.addView(meta, PHONE ? lpM(-1, -2, 0, 0, 0, 6)
            : lpM(-2, -2, clipActive ? 0 : 76, 0, 0, 0));
        page.addView(mid);

        expNext = tv("", 15, MUT, false);
        expNext.setMaxLines(1); expNext.setEllipsize(android.text.TextUtils.TruncateAt.END);
        if (PHONE) { expNext.setBackground(glass(22)); pad(expNext, 26, 16, 26, 16); }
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
            public void onClick(View v) {
                shuffle = !shuffle;
                expShuffle.setTextColor(shuffle ? GREEN : MUT);
                if (shuffle) smartShuffleUpcoming();
                saveQueueState(); refreshUpNext();
            }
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
                repeat = (repeat + 1) % 3; saveQueueState();
                expRepeat.setText(repeat == 2 ? "Repetir 1" : repeat == 1 ? "Repetir fila" : "Repetir");
                expRepeat.setTextColor(repeat > 0 ? GREEN : MUT);
            }
        });
        ctrls.addView(expRepeat);
        page.addView(ctrls, lpM(-1, -2, 0, 0, 0, 0));

        if (PHONE && !clipActive) {
            // Paisagem no celular e baixa: pagina rolavel com o dedo.
            ScrollView esv = new ScrollView(this);
            esv.setFillViewport(true);
            esv.addView(page, new ViewGroup.LayoutParams(-1, -2));
            fr.addView(esv, new FrameLayout.LayoutParams(-1, -1));
        } else fr.addView(page, new FrameLayout.LayoutParams(-1, -1));
        showOverlay(fr);
        expPlay.requestFocus();
        if (!clipActive) fetchLyrics(x);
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
        searchHint = tv("", 12, MUT, false);
        left.addView(searchHint, lpM(-2, -2, 4, 0, 0, 8));
        searchKeyboard = buildKeyboard();
        left.addView(searchKeyboard, lpM(-1, 0, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) searchKeyboard.getLayoutParams()).weight = 1;
        split.addView(left, lpM(s(760), -1, 0, 0, 30, 0));
        searchResults = col();
        searchResults.setPadding(s(8), 0, s(12), s(28));
        ScrollView rsv = new ScrollView(this);
        rsv.setFillViewport(true);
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
        phoneSearchInput.setBackground(glass(44));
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
        // Sem faixa preta: o fundo aurora aparece atras dos cards.
        rsv.setFillViewport(true);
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
                addChannelGrid(slot, all.subList(0, Math.min(12, all.size())), PHONE ? 2 : 3);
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
                    if (PHONE) c.setBackground(glass(20));
                    focusable(c, CARD2, 20);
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
                if (PHONE) {
                    int cc = (Integer) cats[j][1];
                    GradientDrawable gg = new GradientDrawable(
                        GradientDrawable.Orientation.TL_BR,
                        new int[]{(cc & 0x00FFFFFF) | 0xD9000000,
                                  (cc & 0x00FFFFFF) | 0x73000000});
                    gg.setCornerRadius(s(20));
                    gg.setStroke(s(2), 0x33FFFFFF);
                    c.setBackground(gg);
                }
                focusable(c, (Integer) cats[j][1], 20);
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
    // Grade de canais (pedido dele 16/12): cards de vidro com logo
    // em cima, nome e fonte embaixo. Celular 2 por fileira, TV 4
    // (busca TV na coluna: 3). D-pad e toque.
    void addChannelGrid(LinearLayout body, final List<Item> chans) {
        addChannelGrid(body, chans, PHONE ? 2 : 4);
    }
    void addChannelGrid(LinearLayout body, final List<Item> chans, int cols) {
        for (int i = 0; i < chans.size(); i += cols) {
            LinearLayout r = row();
            for (int j = i; j < Math.min(i + cols, chans.size()); j++) {
                final Item it = chans.get(j);
                final int idx = j;
                LinearLayout c = col();
                c.setGravity(Gravity.CENTER_HORIZONTAL);
                pad(c, 14, 16, 14, 14);
                if (PHONE) c.setBackground(glass(20));
                focusable(c, CARD, 20);
                ImageView iv = new ImageView(this);
                iv.setScaleType(ImageView.ScaleType.FIT_CENTER);
                iv.setBackground(round(0x33FFFFFF, 12));
                c.addView(iv, lp(-1, PHONE ? s(110) : s(96)));
                loadImg(iv, it.image, s(220));
                TextView tt = tv(it.title, 15, TXT, true);
                tt.setMaxLines(1);
                tt.setEllipsize(android.text.TextUtils.TruncateAt.END);
                tt.setGravity(Gravity.CENTER);
                c.addView(tt, lpM(-1, -2, 0, 12, 0, 2));
                TextView sb = tv(it.sub, 12, MUT, false);
                sb.setMaxLines(1);
                sb.setEllipsize(android.text.TextUtils.TruncateAt.END);
                sb.setGravity(Gravity.CENTER);
                c.addView(sb, lpM(-1, -2, 0, 0, 0, 0));
                c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                    tvChannels = chans; tvIndex = idx; playTvChannel();
                }});
                r.addView(c, lpM(0, -2, 0, 0, 14, 14));
                ((LinearLayout.LayoutParams) c.getLayoutParams()).weight = 1;
            }
            // Completa a ultima fileira pra grade nao esticar.
            for (int j = chans.size(); j < i + cols; j++) {
                View sp = new View(this);
                r.addView(sp, lpM(0, -2, 0, 0, 14, 14));
                ((LinearLayout.LayoutParams) sp.getLayoutParams()).weight = 1;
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
            addChannelGrid(slot, found, PHONE ? 2 : 3);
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
        if (liked.isEmpty()) body.addView(loadingRow("Nenhuma música curtida ainda."));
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
        r2.addView(libCard("▶", "Continuar assistindo", cineContinueItems().size() + " títulos no Lil Cine", 0xFF7F1D1D, "lilcine"), lpM(0, libH, 0, 0, 18, 0));
        ((LinearLayout.LayoutParams) r2.getChildAt(0).getLayoutParams()).weight = 1;
        r2.addView(libCard("＋", "Minha lista", cineMyList().size() + " filmes e séries salvos", CARD, "lilcine"), lpM(0, libH, 0, 0, 18, 0));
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
        TextView imp = tv("⇩ Importar playlist (Spotify / YouTube Music)", 17, TXT, true);
        pad(imp, 28, 14, 28, 14);
        focusable(imp, CARD, 40);
        imp.setLayoutParams(lpM(-2, -2, 0, 0, 0, 26));
        imp.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            importPlaylistDialog();
        }});
        page.addView(imp);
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
    // ---------- importar playlist (link publico / lista) ----------
    // Spotify: playlist publica pelo embed oficial (sem login, sem
    // senha). YouTube Music/YouTube: playlist publica pelo id da
    // lista. Biblioteca privada (curtidas etc.) exige login oficial
    // de cada servico e nao entra por link; lista de texto
    // "Artista - Musica" por linha tambem importa.
    void importPlaylistDialog() {
        textInputDialog("Cole o link da playlist pública ou uma lista (Artista - Música por linha)",
            new Cb<String>() { public void ok(String raw) {
                String in = raw == null ? "" : raw.trim();
                if (in.isEmpty()) return;
                java.util.regex.Matcher sp = java.util.regex.Pattern
                    .compile("spotify\\.com/(?:intl-[a-z-]+/)?playlist/([A-Za-z0-9]+)").matcher(in);
                java.util.regex.Matcher yt = java.util.regex.Pattern
                    .compile("[?&]list=([A-Za-z0-9_-]+)").matcher(in);
                if (sp.find()) importSpotify(sp.group(1));
                else if (yt.find() && (in.contains("youtube") || in.contains("youtu.be")))
                    importYoutubePlaylist(yt.group(1));
                else if (in.contains("\n") || in.contains(" - ")) {
                    List<String[]> pairs = new ArrayList<>();
                    for (String line : in.split("\n")) {
                        String l = line.trim();
                        if (l.isEmpty()) continue;
                        int dash = l.indexOf(" - ");
                        if (dash > 0) pairs.add(new String[]{l.substring(dash + 3).trim(),
                            l.substring(0, dash).trim()});
                        else pairs.add(new String[]{l, ""});
                    }
                    matchAndSavePlaylist("Importada", pairs);
                } else toast("Link não reconhecido. Use playlist pública do Spotify ou YouTube Music.");
            }});
    }
    void importSpotify(final String id) {
        toast("Importando do Spotify…");
        net.execute(new Runnable() { public void run() {
            String name = "Spotify"; final List<String[]> pairs = new ArrayList<>();
            try {
                String html = httpGet("https://open.spotify.com/embed/playlist/" + id);
                int a = html.indexOf("__NEXT_DATA__");
                int b = a < 0 ? -1 : html.indexOf(">", a);
                int c = b < 0 ? -1 : html.indexOf("</script>", b);
                if (b > 0 && c > b) {
                    JSONObject root = new JSONObject(html.substring(b + 1, c));
                    JSONObject entity = root.optJSONObject("props")
                        .optJSONObject("pageProps").optJSONObject("state")
                        .optJSONObject("data").optJSONObject("entity");
                    if (entity != null) {
                        name = entity.optString("title", "Spotify");
                        JSONArray tl = entity.optJSONArray("trackList");
                        if (tl != null) for (int i = 0; i < tl.length() && pairs.size() < 60; i++) {
                            JSONObject t = tl.optJSONObject(i);
                            if (t == null) continue;
                            String sub = t.optString("subtitle")
                                .replace("\u00a0", " ").split(",")[0].trim();
                            pairs.add(new String[]{t.optString("title"), sub});
                        }
                    }
                }
            } catch (Exception ignored) {}
            final String fname = name;
            ui.post(new Runnable() { public void run() {
                if (pairs.isEmpty())
                    toast("Não consegui ler essa playlist. Ela precisa ser pública.");
                else matchAndSavePlaylist(fname, pairs);
            }});
        }});
    }
    void importYoutubePlaylist(final String id) {
        if (id.startsWith("LM") || id.startsWith("LL") || id.equals("WL")) {
            toast("Essa é uma lista privada da conta. Torne a playlist pública e cole o link dela.");
            return;
        }
        toast("Importando do YouTube Music…");
        getJson(INVIDIOUS[0] + "/api/v1/playlists/" + id, new Cb<JSONObject>() {
            public void ok(JSONObject o) {
                JSONArray vids = o == null ? null : o.optJSONArray("videos");
                if (vids == null || vids.length() == 0) {
                    toast("Não consegui ler essa playlist. Ela precisa ser pública.");
                    return;
                }
                List<Song> songs = new ArrayList<>();
                for (int i = 0; i < vids.length() && songs.size() < 100; i++) {
                    JSONObject v = vids.optJSONObject(i);
                    if (v == null || v.optString("videoId").isEmpty()) continue;
                    songs.add(parseYtVideo(v));
                }
                saveImported(o.optString("title", "YouTube Music"), songs);
            }
        });
    }
    void matchAndSavePlaylist(final String name, final List<String[]> pairs) {
        toast("Casando " + pairs.size() + " músicas…");
        final List<Song> found = new ArrayList<>();
        final int[] idx = {0};
        final Cb<List<Song>>[] step = new Cb[1];
        step[0] = new Cb<List<Song>>() { public void ok(List<Song> ignored) {
            if (idx[0] >= pairs.size()) { saveImported(name, found); return; }
            final String[] pr = pairs.get(idx[0]++);
            searchSongs((pr[1] + " " + pr[0]).trim(), 5, new Cb<List<Song>>() {
                public void ok(List<Song> songs) {
                    Song best = null;
                    if (songs != null) for (Song x : songs) {
                        if (normTitle(x.title).contains(normTitle(pr[0]))
                                || normTitle(pr[0]).contains(normTitle(x.title))) { best = x; break; }
                    }
                    if (best == null && songs != null && !songs.isEmpty()) best = songs.get(0);
                    if (best != null) found.add(best);
                    step[0].ok(null);
                }
            });
        }};
        step[0].ok(null);
    }
    void saveImported(String name, List<Song> songs) {
        if (songs.isEmpty()) { toast("Nenhuma música casou na importação."); return; }
        Map<String, List<Song>> m = localPlaylists();
        String key = name == null || name.trim().isEmpty() ? "Importada" : name.trim();
        if (m.containsKey(key)) key = key + " (importada)";
        m.put(key, songs); savePlaylists(m);
        toast("Playlist \"" + key + "\" importada com " + songs.size() + " músicas");
        if (screen.equals("playlists")) showPlaylists();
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
                body.addView(sectionTitle("Em destaque"));
                addChannelGrid(body, all.subList(0, Math.min(20, all.size())));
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
        addChannelGrid(page, chans);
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
        String name = "", logo = "", group = "", tvgId = "";
        java.util.Map<String,String> hdrs = null;
        for (String line : m3u.split("\n")) {
            line = line.trim();
            if (line.startsWith("#EXTINF")) {
                name = line.contains(",") ? line.substring(line.lastIndexOf(',') + 1).trim() : "Canal";
                logo = attr(line, "tvg-logo");
                tvgId = attr(line, "tvg-id");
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
                    it.title = clean; it.image = logo; it.url = url; it.id = tvgId;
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
                        android.util.Log.i("LilHub", "tv fonte falhou " + def[1]);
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
                    String base = cineManifestBase(o.optString("base"));
                    if (base.isEmpty()) continue;
                    try {
                        parseAddonTv(base, o.optString("name", "Addon"), out, seen);
                    } catch (Exception ignored) {}
                }
            } catch (Exception ignored) {}
            // Canais mortos conhecidos (falharam ao tocar): esconde
            // se o ajuste estiver ligado, senao marca no subtitulo.
            java.util.Set<String> dead = new java.util.HashSet<>(
                prefs.getStringSet("tv_dead_urls",
                new java.util.HashSet<String>()));
            // Limpeza unica v2.8.0: canais Pluto marcados mortos pelo
            // bug do JWT voltam pra grade.
            if (!prefs.getBoolean("pluto_dead_cleaned_v280", false)) {
                java.util.Iterator<String> dit = dead.iterator();
                while (dit.hasNext())
                    if (dit.next().startsWith("pluto-tv:")) dit.remove();
                prefs.edit().putStringSet("tv_dead_urls", dead)
                    .putBoolean("pluto_dead_cleaned_v280", true).apply();
            }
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
            android.util.Log.i("LilHub", "tv canais=" + alive.size()
                + " fontes=" + out.size() + " mortos=" + dead.size());
            tvAll = alive;
            ui.post(new Runnable() { public void run() { cb.ok(alive); } });
        }});
    }
    void tvMarkDead(Item it) {
        if (it == null || it.url == null || it.url.isEmpty()) return;
        if ("pluto-tv".equals(it.kind2)) return; // sessao, nao canal morto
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
                            url = cineEncodeUrl(st.optString("url"));
                            hdrs = cineStreamHeaders(st);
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
    boolean phoneFullscreen = false;
    // Tela cheia de verdade no celular (pedido dele 16/12, troca o
    // Girar): paisagem + barras do sistema escondidas (immersive
    // sticky) + video ocupando a tela inteira. Tocar de novo ou
    // sair do player volta ao normal.
    void toggleFullscreen() {
        if (!PHONE) return;
        phoneFullscreen = !phoneFullscreen;
        applyFullscreen();
    }
    void applyFullscreen() {
        android.view.View decor = getWindow().getDecorView();
        if (phoneFullscreen) {
            setRequestedOrientation(
                android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            getWindow().addFlags(
                android.view.WindowManager.LayoutParams.FLAG_FULLSCREEN);
            decor.setSystemUiVisibility(
                android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | android.view.View.SYSTEM_UI_FLAG_FULLSCREEN
                | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        } else {
            setRequestedOrientation(
                android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            getWindow().clearFlags(
                android.view.WindowManager.LayoutParams.FLAG_FULLSCREEN);
            decor.setSystemUiVisibility(
                android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
        // Reaplica a proporcao no novo tamanho da tela.
        ui.postDelayed(new Runnable() { public void run() {
            cineApplyAspect(); tvApplyAspect(); clipApplyAspect();
        }}, 350);
    }
    void exitFullscreen() {
        if (phoneFullscreen) { phoneFullscreen = false; applyFullscreen(); }
    }
    void tvZap(int dir) {
        if (tvChannels.isEmpty()) return;
        tvIndex = (tvIndex + dir + tvChannels.size()) % tvChannels.size();
        playTvChannel();
    }
    void showTvPlayer() {
        updateKeepScreenOn();
        FrameLayout fr = new FrameLayout(this);
        fr.setBackgroundColor(Color.BLACK);
        android.view.SurfaceView pv = new android.view.SurfaceView(this);
        tvSurface = pv; tvPlayerRoot = fr;
        cineAspect = prefs.getInt("jam_aspect", 0);
        try { player.setVideoSurfaceView(pv); }
        catch (Throwable e) { android.util.Log.e("LilHub", "surface falhou", e); }
        FrameLayout.LayoutParams pvlp2 = new FrameLayout.LayoutParams(-1, -1);
        pvlp2.gravity = Gravity.CENTER;
        fr.addView(pv, pvlp2);
        tvApplyAspect();
        overlayKind = "tvPlayer";
        tvChrome.clear(); tvChromeVisible = true;
        // Toque no canal: 1x mostra/esconde as barras da TV (antes
        // usava o gesto do filme e 2 toques abriam o detalhe do
        // ultimo filme). Fechar e pelo Voltar/botao voltar.
        View.OnClickListener tap = new View.OnClickListener() {
            public void onClick(View v) {
                tvChromeVisible = !tvChromeVisible;
                for (View c : tvChrome)
                    c.setVisibility(tvChromeVisible ? View.VISIBLE : View.GONE);
                ui.removeCallbacks(tvHideChrome);
                if (tvChromeVisible) ui.postDelayed(tvHideChrome, 4500);
            }
        };
        pv.setClickable(true); pv.setOnClickListener(tap);
        fr.setOnClickListener(tap);
        final int tvStyle = externalPlayer() ? 0 : playerMode();
        if (tvStyle == 0) {
            // Classico na TV ao vivo: topo voltar + canal + menu,
            // embaixo icones espacados com play circular no centro.
            LinearLayout topBar = row();
            topBar.setGravity(Gravity.CENTER_VERTICAL);
            topBar.setBackground(grad(0xE6000000, 0x00000000, 0));
            if (PHONE) pad(topBar, 24, 18, 24, 34);
            else pad(topBar, 56, 26, 56, 44);
            TextView back = tv("‹", 30, TXT, true);
            back.setGravity(Gravity.CENTER);
            pad(back, 20, 8, 20, 8);
            focusable(back, 0x00000000, 40);
            back.setContentDescription("Voltar");
            back.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { closeOverlay(); } });
            topBar.addView(back);
            LinearLayout titleCol = col();
            TextView chTitle = tv(nowItem == null ? "" : nowItem.title, 19, TXT, true);
            chTitle.setMaxLines(1);
            chTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
            titleCol.addView(chTitle);
            titleCol.addView(tv("● AO VIVO · canal " + (tvIndex + 1) + "/"
                + tvChannels.size(), 12, 0xFFB7E4C7, true), lpM(-1, -2, 0, 3, 0, 0));
            LinearLayout.LayoutParams tcp = lpM(0, -2, 10, 0, 18, 0);
            tcp.weight = 1;
            topBar.addView(titleCol, tcp);
            TextView menu = tv("•••", 20, TXT, true);
            menu.setGravity(Gravity.CENTER);
            pad(menu, 20, 10, 20, 10);
            focusable(menu, 0x00000000, 40);
            menu.setContentDescription("Menu do canal");
            menu.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    final List<String> items = new ArrayList<>();
                    items.add("◀  Canal anterior");
                    items.add("Canal seguinte  ▶");
                    if (PHONE) items.add("⛶  Tela cheia");
                    items.add("Sair do canal");
                    new AlertDialog.Builder(MainActivity.this,
                        android.R.style.Theme_Material_Dialog_Alert)
                        .setTitle(nowItem == null ? "TV ao vivo" : nowItem.title)
                        .setItems(items.toArray(new String[0]),
                            new android.content.DialogInterface.OnClickListener() {
                                public void onClick(android.content.DialogInterface d, int w) {
                                    String it = items.get(w);
                                    if (it.startsWith("◀")) tvZap(-1);
                                    else if (it.startsWith("Canal seguinte")) tvZap(1);
                                    else if (it.startsWith("⛶")) toggleFullscreen();
                                    else closeOverlay();
                                }})
                        .setNegativeButton("Fechar", null).show();
                } });
            topBar.addView(menu);
            FrameLayout.LayoutParams tp = new FrameLayout.LayoutParams(-1, -2);
            tp.gravity = Gravity.TOP;
            fr.addView(topBar, tp); tvChrome.add(topBar);
            LinearLayout bottom = col();
            bottom.setBackground(grad(0x00000000, 0xF2000000, 0));
            if (PHONE) pad(bottom, 30, 44, 30, 24);
            else pad(bottom, 72, 56, 72, 34);
            LinearLayout rowBtns = row();
            rowBtns.setGravity(Gravity.CENTER_VERTICAL);
            classicAddIcon(rowBtns, classicIconBtn("⏮", "Canal -",
                new View.OnClickListener() {
                    public void onClick(View v) { tvZap(-1); } }));
            LinearLayout playCell = col();
            playCell.setGravity(Gravity.CENTER);
            final TextView playBtn = tv(player.isPlaying() ? "❚❚" : "▶",
                24, Color.BLACK, true);
            playBtn.setGravity(Gravity.CENTER);
            playBtn.setBackground(round(GREEN, 100));
            focusable(playBtn, GREEN, 100);
            playBtn.setContentDescription("Tocar ou pausar");
            playBtn.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    boolean was = player.isPlaying();
                    togglePlay();
                    playBtn.setText(was ? "▶" : "❚❚");
                } });
            int playSize = PHONE ? s(104) : s(92);
            playCell.addView(playBtn, lp(playSize, playSize));
            LinearLayout.LayoutParams pcp = lpM(0, -2, 2, 0, 2, 0);
            pcp.weight = 1.3f;
            rowBtns.addView(playCell, pcp);
            classicAddIcon(rowBtns, classicIconBtn("⏭", "Canal +",
                new View.OnClickListener() {
                    public void onClick(View v) { tvZap(1); } }));
            classicAddIcon(rowBtns, classicIconBtn("▭", "Proporção",
                new View.OnClickListener() {
                    public void onClick(View v) {
                        cycleAspect(); toast("Proporção: " + cineAspectLabel()); } }));
            if (PHONE) {
                classicAddIcon(rowBtns, classicIconBtn("⛶", "Tela cheia",
                    new View.OnClickListener() {
                        public void onClick(View v) { toggleFullscreen(); } }));
            }
            bottom.addView(rowBtns);
            FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(-1, -2);
            bp.gravity = Gravity.BOTTOM;
            fr.addView(bottom, bp); tvChrome.add(bottom);
        } else {
        LinearLayout info = col();
        info.setBackground(tvStyle == 1
            ? roundStroke(0xF20A0F0C, 0, 0xFF1E3A28, 2) : null);
        if (tvStyle != 1) info.setBackgroundColor(0xAA000000);
        pad(info, 40, tvStyle == 3 ? 16 : 28, 40, tvStyle == 3 ? 16 : 28);
        info.addView(tv((tvStyle == 1 ? "📺  " : "")
            + (nowItem == null ? "" : nowItem.title), 30, TXT, true));
        if (tvStyle != 3)
            info.addView(tv((tvStyle == 1 ? "CANAL " : "Server 1 · ")
                + (tvIndex + 1) + "/" + tvChannels.size(), 15,
                tvStyle == 1 ? GREEN : MUT, tvStyle == 1), lpM(-2, -2, 0, 6, 0, 0));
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
            tvBtns.addView(ctrlBtn("▭ Proporção", 18, TXT, new View.OnClickListener() {
                public void onClick(View v) {
                    cycleAspect(); toast("Proporção: " + cineAspectLabel()); } }),
                lpM(-2, -2, 16, 0, 0, 0));
            tvBtns.addView(ctrlBtn("⛶ Tela cheia", 18, TXT, new View.OnClickListener() {
                public void onClick(View v) { toggleFullscreen(); } }), lpM(-2, -2, 16, 0, 0, 0));
            info.addView(hRow(tvBtns), lpM(-1, -2, 0, 16, 0, 0));
        }
        if (!PHONE) {
            LinearLayout tvBtns2 = row();
            tvBtns2.addView(ctrlBtn("▭  Proporção: " + cineAspectLabel(), 18, TXT,
                new View.OnClickListener() {
                    public void onClick(View v) {
                        cycleAspect(); toast("Proporção: " + cineAspectLabel()); } }));
            info.addView(tvBtns2, lpM(-1, -2, 0, 16, 0, 0));
        }
        FrameLayout.LayoutParams ip = new FrameLayout.LayoutParams(-1, -2);
        ip.gravity = Gravity.BOTTOM;
        fr.addView(info, ip); tvChrome.add(info);
        }
        showOverlay(fr);
        ui.removeCallbacks(tvHideChrome);
        ui.postDelayed(tvHideChrome, 4500);
        fr.setFocusable(true); fr.requestFocus();
    }

    // ---------- Pluto TV Brasil (anonimo, sem conta) ----------
    // Varredura 16/12/2026: boot anonimo devolve JWT (~8h) e os
    // servidores da regiao do IP (no aparelho BR, catalogo BR
    // dublado PT). VOD: categorias + busca; stream HLS stitch com
    // anuncios SSAI do servico (mantidos, e o modelo gratis dele),
    // sem Widevine. Live: guide/channels + stitch de canal.
    final Object plutoLock = new Object();
    String plutoToken = "", plutoStitcher = "", plutoStitcherParams = "", plutoVod = "",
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
            plutoStitcherParams = boot.optString("stitcherParams");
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
            android.util.Log.i("LilHub", "pluto sessao pais="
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
                synchronized (plutoLock) { plutoToken = ""; plutoStitcherParams = ""; plutoExpiry = 0; }
            }
        }
        throw new Exception("pluto falhou");
    }
    // masterJWTPassthrough=true e obrigatorio: sem ele o master vem
    // 200 mas as playlists filhas vao sem jwt e tomam 401 (provado
    // 16/12, era o "nenhum canal do Pluto funciona"). stitcherParams
    // vai verbatim do boot (ja query-encoded, nao passar por enc()).
    String plutoStitchUrl(String kind, String id) throws Exception {
        plutoSession();
        String q = (plutoStitcherParams.isEmpty() ? ""
                : plutoStitcherParams + "&")
            + "jwt=" + enc(plutoToken)
            + "&masterJWTPassthrough=true&includeExtendedEvents=true";
        return plutoStitcher + "/v2/stitch/hls/" + kind + "/"
            + enc(id) + "/master.m3u8?" + q;
    }
    String plutoStitchEpisode(String episodeId) throws Exception {
        return plutoStitchUrl("episode", episodeId);
    }
    String plutoStitchChannel(String channelId) throws Exception {
        return plutoStitchUrl("channel", channelId);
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
                android.util.Log.i("LilHub", "pluto fileiras=" + rows.size());
                ui.post(new Runnable() { public void run() {
                    if (!screen.equals("lilcine")) return;
                    for (int i = 0; i < rows.size(); i++)
                        addPosterRow(slot, titles.get(i), rows.get(i));
                }});
            } catch (Exception e) {
                android.util.Log.i("LilHub", "pluto fileiras falhou " + e.getMessage());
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
                android.util.Log.i("LilHub", "pluto busca falhou " + e.getMessage());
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
        android.util.Log.i("LilHub", "pluto canais=" + added);
    }
    // Fonte Pluto no detalhe de um titulo do catalogo comum: so
    // entra quando a busca casa o titulo (e o ano, se der).
    void cineExtraPluto(final Item it, final int season, final int episode,
                       final List<CineSource> all, final Runnable done) {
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
                    boolean exact = cineNorm(name).equals(cineNorm(it.title));
                    if (!exact && !cineTitleMatch(name, it.title)) continue;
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
                        CineSource src = cineExtraSource("Pluto TV",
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
                android.util.Log.i("LilHub", "pluto fonte falhou " + e.getMessage());
            }
            android.util.Log.i("LilHub", "pluto fonte fontes=" + added);
            if (added > 0 && cineFastFinish != null)
                ui.post(cineFastFinish);
            ui.post(done);
        }});
    }
    // Tocar titulo do proprio catalogo Pluto (filme ou episodio).
    void plutoPlay(final Item it, final int season, final int episode,
                   final long resumeMs) {
        cineItem = it; cineSeason = season; cineEpisode = episode;
        cinePendingSeek = resumeMs; cineTries = 0;
        cineLegendado = false;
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
                final CineSource src = cineExtraSource("Pluto TV",
                    it.title + " · dublado PT-BR · com anúncios",
                    "Pluto TV Brasil · áudio PT · HLS AAC · anúncios do serviço",
                    plutoStitchEpisode(epId));
                src.dubbed = true; src.dubbedOnly = true;
                src.codec = "AAC"; src.compatible = true; src.durMs = durMs;
                ui.post(new Runnable() { public void run() {
                    cineSources = new ArrayList<>(); cineSources.add(src);
                    cineCands = cineSources; cineTotalFound = 1;
                    cineStartSource(0);
                }});
            } catch (Exception e) {
                android.util.Log.i("LilHub", "pluto play falhou " + e.getMessage());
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

    // ---------- detalhe Aurora Glass (conceito 3 aprovado 16/12) ----------
    // Backdrop em cartao arredondado (voltar/busca + selo), cartao de
    // vidro sobreposto (titulo/meta/nota/progresso/Continuar-Assistir
    // + acoes circulares), chips, sinopse e episodios em cartoes,
    // sobre o fundo aurora. Mesmo desenho no detalhe comum e no
    // Pluto; celular fiel a previa, TV com foco D-pad na mesma ordem
    // visual (voltar/busca -> principal/circulos -> chips -> episodios).
    static class DetailChip {
        String label; boolean green; View.OnClickListener click;
        DetailChip(String l, boolean g, View.OnClickListener c) {
            label = l; green = g; click = c;
        }
    }
    class DetailUi {
        LinearLayout extra, moreRow;
        TextView meta, syn, primary;
        final List<TextView> chipViews = new ArrayList<>();
    }
    interface SeasonPick { void pick(int season); }

    boolean cineIsFavorite(Item it) {
        if (it == null || nz(it.id).isEmpty()) return false;
        try {
            JSONArray a = new JSONArray(prefs.getString("jam_favorites", "[]"));
            for (int i = 0; i < a.length(); i++)
                if (a.optString(i).equals(it.id)) return true;
        } catch (Exception ignored) {}
        return false;
    }
    boolean cineToggleFavorite(Item it) {
        boolean now = !cineIsFavorite(it);
        try {
            JSONArray old = new JSONArray(prefs.getString("jam_favorites", "[]"));
            JSONArray a = new JSONArray();
            for (int i = 0; i < old.length(); i++)
                if (!old.optString(i).equals(it.id)) a.put(old.optString(i));
            if (now) a.put(it.id);
            prefs.edit().putString("jam_favorites", a.toString()).apply();
        } catch (Exception ignored) {}
        if (now && taste != null)
            taste.recordVideo(it.id, it.title, it.extra, it.kind2, 1.5);
        return now;
    }
    // Meta da previa: ano - temporadas/duracao - generos (sem nota,
    // que vai na linha de baixo; sem classificacao inventada).
    String detailMeta(Item it, boolean isSeries, int seasons) {
        List<String> parts = new ArrayList<>();
        java.util.regex.Matcher ym = java.util.regex.Pattern
            .compile("(19|20)\\d\\d").matcher(nz(it.sub));
        if (ym.find()) parts.add(ym.group());
        if (isSeries && seasons > 0)
            parts.add(seasons + (seasons == 1 ? " temporada" : " temporadas"));
        if (!isSeries) {
            java.util.regex.Matcher rm = java.util.regex.Pattern
                .compile("(\\d+)\\s*min").matcher(nz(it.sub));
            if (rm.find()) parts.add(rm.group(1) + " min");
        }
        String g = cineGenresPt(it.extra);
        if (!g.isEmpty()) {
            String[] gs = g.split(", ");
            parts.add(gs.length > 1 ? gs[0] + ", " + gs[1] : gs[0]);
        }
        if (parts.isEmpty()) return nz(it.sub);
        StringBuilder b = new StringBuilder();
        for (String x : parts) {
            if (b.length() > 0) b.append("  \u2022  ");
            b.append(x);
        }
        return b.toString();
    }
    List<DetailChip> genreChips(Item it) {
        List<DetailChip> out = new ArrayList<>();
        String g = cineGenresPt(it.extra);
        if (!g.isEmpty()) for (String x : g.split(", ")) {
            if (out.size() >= 3 || x.trim().isEmpty()) break;
            out.add(new DetailChip(x.trim(), false, null));
        }
        return out;
    }
    TextView detailChipView(DetailChip c) {
        TextView v = tv(c.label, PHONE ? 15 : 16,
            c.green ? Color.BLACK : TXT, true);
        v.setSingleLine(true);
        pad(v, 30, 13, 30, 13);
        v.setBackground(c.green ? round(GREEN, 40) : glass(40));
        if (c.click != null) {
            focusable(v, c.green ? GREEN : CARD2, 40);
            v.setOnClickListener(c.click);
        }
        return v;
    }
    TextView detailCircle(String glyph, int color, float size) {
        TextView v = tv(glyph, size, color, true);
        v.setGravity(Gravity.CENTER);
        v.setBackground(roundStroke(0x33FFFFFF, 100, 0x55FFFFFF, 2));
        focusable(v, CARD2, 100);
        return v;
    }
    DetailUi buildAuroraDetail(final Item it, String badge,
            final boolean isSeries, String primaryLabel,
            View.OnClickListener primaryClick,
            List<DetailChip> chips, List<DetailChip> moreChips,
            boolean myListChip, String audioLine) {
        final DetailUi ui2 = new DetailUi();
        final int sHint = Math.max(1, it.seasonHint);
        final int eHint = Math.max(1, it.episodeHint);
        final long saved = cineSavedPos(it, sHint, eHint);
        final long savedDur = cineSavedDur(it, sHint, eHint);
        FrameLayout fr = new FrameLayout(this);
        fr.setBackground(auroraBg());
        LinearLayout modal = col();
        if (PHONE) pad(modal, 36, 28, 36, 64); else pad(modal, 64, 36, 64, 56);
        // Backdrop em cartao arredondado.
        FrameLayout hero = new FrameLayout(this);
        hero.setBackground(glassDark(36));
        clipRound(hero, 36);
        ImageView bg = new ImageView(this);
        bg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        hero.addView(bg, new FrameLayout.LayoutParams(-1, -1));
        loadImg(bg, nz(it.backdrop).isEmpty() ? it.image : it.backdrop, s(1024));
        View veil = new View(this);
        veil.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{0x33000000, 0x00000000, 0x00000000, 0x59000000}));
        hero.addView(veil, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout heroTop = row();
        heroTop.setGravity(Gravity.CENTER_VERTICAL);
        if (PHONE) pad(heroTop, 28, 28, 28, 0); else pad(heroTop, 36, 32, 36, 0);
        TextView back = tv("\u2039", PHONE ? 30 : 32, TXT, true);
        back.setGravity(Gravity.CENTER);
        back.setBackground(roundStroke(0x66000000, 100, 0x33FFFFFF, 2));
        focusable(back, CARD2, 100);
        back.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { closeOverlay(); } });
        int circle = PHONE ? s(80) : s(88);
        heroTop.addView(back, lp(circle, circle));
        LinearLayout heroSpacer = col();
        heroTop.addView(heroSpacer, lpM(0, 1, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) heroSpacer.getLayoutParams()).weight = 1;
        TextView search = tv("\u2315", PHONE ? 24 : 26, TXT, true);
        search.setGravity(Gravity.CENTER);
        search.setBackground(roundStroke(0x66000000, 100, 0x33FFFFFF, 2));
        focusable(search, CARD2, 100);
        search.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                closeOverlay(); showSearchMode("cine");
            } });
        heroTop.addView(search, lp(circle, circle));
        hero.addView(heroTop, new FrameLayout.LayoutParams(-1, -2));
        TextView seal = tv(badge, 15, 0xFF4ADE80, true);
        seal.setLetterSpacing(0.08f);
        pad(seal, 24, 10, 24, 10);
        seal.setBackground(round(0xB3000000, 40));
        FrameLayout.LayoutParams sealLp =
            new FrameLayout.LayoutParams(-2, -2);
        sealLp.gravity = Gravity.TOP | Gravity.LEFT;
        sealLp.setMargins(PHONE ? s(28) : s(36),
            PHONE ? s(128) : s(140), 0, 0);
        hero.addView(seal, sealLp);
        modal.addView(hero, lp(-1, PHONE ? s(540) : s(620)));
        // Cartao de vidro sobreposto ao backdrop.
        LinearLayout card = col();
        card.setBackground(glassDark(36));
        if (PHONE) pad(card, 40, 34, 40, 36); else pad(card, 48, 38, 48, 40);
        TextView big = tv(nz(it.title), PHONE ? 36 : 46, TXT, true);
        big.setMaxLines(2);
        big.setEllipsize(android.text.TextUtils.TruncateAt.END);
        card.addView(big);
        ui2.meta = tv(detailMeta(it, isSeries, 0), 16, 0xFFC7D8D2, false);
        ui2.meta.setMaxLines(2);
        card.addView(ui2.meta, lpM(-1, -2, 0, 10, 0, 0));
        LinearLayout ratingRow = row();
        ratingRow.setGravity(Gravity.CENTER_VERTICAL);
        if (it.rating > 0) {
            ratingRow.addView(tv("\u2605", 17, 0xFFFFC83C, true));
            ratingRow.addView(tv(String.format(Locale.US, "%.1f", it.rating)
                .replace('.', ','), 17, TXT, true), lpM(-2, -2, 10, 0, 0, 0));
            ratingRow.addView(tv("\u2022  " + audioLine, 16, 0xFFB9CFC8, false),
                lpM(-2, -2, 22, 0, 0, 0));
        } else {
            ratingRow.addView(tv(audioLine, 16, 0xFFB9CFC8, false));
        }
        card.addView(ratingRow, lpM(-1, -2, 0, 12, 0, 0));
        if (saved > 60000) {
            card.addView(tv(isSeries
                ? "Continuar de onde parou \u2014 T" + sHint + ":E" + eHint
                : "Continuar de onde parou \u2014 " + fmtTime(saved),
                16, 0xFFE1F0EA, true), lpM(-1, -2, 0, 24, 0, 0));
            if (savedDur > 0) {
                FrameLayout track = new FrameLayout(this);
                track.setBackground(round(0x40FFFFFF, 8));
                clipRound(track, 8);
                View fill = new View(this);
                fill.setBackground(round(GREEN, 8));
                float frac = Math.max(0.03f,
                    Math.min(1f, (float) saved / (float) savedDur));
                int trackW = PHONE ? s(688) : s(1696);
                track.addView(fill, new FrameLayout.LayoutParams(
                    Math.round(trackW * frac), -1));
                card.addView(track, lpM(-1, s(12), 0, 14, 0, 0));
            }
        }
        // Principal verde + acoes circulares (+ lista, favorito, compartilhar).
        LinearLayout actions = row();
        actions.setGravity(Gravity.CENTER_VERTICAL);
        if (primaryLabel != null && primaryClick != null) {
            ui2.primary = tv(primaryLabel, PHONE ? 19 : 20, Color.BLACK, true);
            ui2.primary.setGravity(Gravity.CENTER);
            ui2.primary.setSingleLine(true);
            ui2.primary.setBackground(round(GREEN, 48));
            focusable(ui2.primary, GREEN, 48);
            ui2.primary.setOnClickListener(primaryClick);
            actions.addView(ui2.primary,
                lpM(0, PHONE ? s(96) : s(100), 0, 0, 0, 0));
            ((LinearLayout.LayoutParams) ui2.primary.getLayoutParams()).weight = 1;
        } else {
            LinearLayout sp = col();
            actions.addView(sp, lpM(0, 1, 0, 0, 0, 0));
            ((LinearLayout.LayoutParams) sp.getLayoutParams()).weight = 1;
        }
        final TextView plus = detailCircle(
            cineInMyList(it) ? "\u2713" : "+", TXT, 24);
        final TextView heart = detailCircle(
            cineIsFavorite(it) ? "\u2665" : "\u2661",
            cineIsFavorite(it) ? 0xFFFF6E8C : TXT, 22);
        TextView share = detailCircle("\u2197", TXT, 22);
        final TextView[] listChipRef = new TextView[1];
        View.OnClickListener toggleList = new View.OnClickListener() {
            public void onClick(View v) {
                boolean added = cineToggleMyList(it);
                plus.setText(added ? "\u2713" : "+");
                if (listChipRef[0] != null)
                    listChipRef[0].setText(added ? "\u2713  Na minha lista"
                        : "Minha lista");
                toast(added ? "Adicionado \u00e0 sua lista"
                    : "Removido da sua lista");
            } };
        plus.setOnClickListener(toggleList);
        heart.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                boolean fav = cineToggleFavorite(it);
                heart.setText(fav ? "\u2665" : "\u2661");
                heart.setTextColor(fav ? 0xFFFF6E8C : TXT);
                toast(fav ? "Adicionado aos favoritos"
                    : "Removido dos favoritos");
            } });
        share.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                try {
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType("text/plain");
                    i.putExtra(Intent.EXTRA_SUBJECT, nz(it.title));
                    i.putExtra(Intent.EXTRA_TEXT, nz(it.title)
                        + (nz(it.sub).isEmpty() ? "" : " \u2014 " + it.sub)
                        + "\nLil Hub \u00b7 Lil Cine");
                    startActivity(Intent.createChooser(i, nz(it.title)));
                } catch (Exception e) {
                    toast("N\u00e3o consegui compartilhar agora.");
                }
            } });
        int act = PHONE ? s(84) : s(92);
        actions.addView(plus, lpM(act, act, 18, 0, 0, 0));
        actions.addView(heart, lpM(act, act, 14, 0, 0, 0));
        actions.addView(share, lpM(act, act, 14, 0, 0, 0));
        card.addView(actions, lpM(-1, -2, 0, 28, 0, 0));
        LinearLayout.LayoutParams cardLp = lpM(-1, -2, 0, 0, 0, 0);
        cardLp.topMargin = PHONE ? -s(90) : -s(110);
        modal.addView(card, cardLp);
        // Chips (audio/lista no filme; generos + lista na serie).
        LinearLayout chipsRow = row();
        chipsRow.setGravity(Gravity.CENTER_VERTICAL);
        if (chips != null) for (DetailChip c : chips) {
            TextView v = detailChipView(c);
            ui2.chipViews.add(v);
            chipsRow.addView(v, lpM(-2, -2, 0, 0, 14, 0));
        }
        if (myListChip) {
            TextView v = detailChipView(new DetailChip(
                cineInMyList(it) ? "\u2713  Na minha lista" : "Minha lista",
                false, toggleList));
            listChipRef[0] = v;
            ui2.chipViews.add(v);
            chipsRow.addView(v, lpM(-2, -2, 0, 0, 14, 0));
        }
        if (chipsRow.getChildCount() > 0) {
            HorizontalScrollView hs = new HorizontalScrollView(this);
            hs.setClipChildren(false); hs.setClipToPadding(false);
            hs.setHorizontalScrollBarEnabled(false);
            hs.addView(chipsRow, new ViewGroup.LayoutParams(-2, -2));
            modal.addView(hs, lpM(-1, -2, 0, 28, 0, 0));
        }
        // Segunda fileira: fontes / do inicio / Jellyfin (filme).
        ui2.moreRow = row();
        ui2.moreRow.setGravity(Gravity.CENTER_VERTICAL);
        if (moreChips != null) for (DetailChip c : moreChips) {
            TextView v = detailChipView(c);
            ui2.moreRow.addView(v, lpM(-2, -2, 0, 0, 14, 0));
        }
        HorizontalScrollView hs2 = new HorizontalScrollView(this);
        hs2.setClipChildren(false); hs2.setClipToPadding(false);
        hs2.setHorizontalScrollBarEnabled(false);
        hs2.addView(ui2.moreRow, new ViewGroup.LayoutParams(-2, -2));
        modal.addView(hs2, lpM(-1, -2, 0,
            ui2.moreRow.getChildCount() > 0 ? 16 : 0, 0, 0));
        ui2.syn = tv(nz(it.extra2).isEmpty() ? "Sem sinopse dispon\u00edvel."
            : it.extra2, 16, 0xFFD8E6E2, false);
        ui2.syn.setLineSpacing(s(7), 1f);
        ui2.syn.setMaxLines(PHONE ? 8 : 5);
        ui2.syn.setEllipsize(android.text.TextUtils.TruncateAt.END);
        modal.addView(ui2.syn, lpM(-1, -2, 0, 28, 0, 0));
        ui2.extra = col();
        modal.addView(ui2.extra);
        ScrollView msv = new ScrollView(this);
        msv.setClipChildren(true); msv.setClipToPadding(true);
        msv.setVerticalScrollBarEnabled(false);
        msv.addView(modal, new ViewGroup.LayoutParams(-1, -2));
        fr.addView(msv, new FrameLayout.LayoutParams(-1, -1));
        overlayKind = "cineDetail";
        showOverlay(fr);
        if (!PHONE && ui2.primary != null) ui2.primary.requestFocus();
        return ui2;
    }
    // Cabecalho Episodios + seletor de temporada (pilula da previa).
    LinearLayout episodesHeader(final List<Integer> seasons, int current,
            final SeasonPick cb) {
        LinearLayout head = row();
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = tv("Epis\u00f3dios", PHONE ? 24 : 26, TXT, true);
        head.addView(title, lpM(0, -2, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) title.getLayoutParams()).weight = 1;
        final int[] cur = new int[]{current};
        final TextView sel = tv("Temporada " + current + "  \u2304",
            16, TXT, true);
        sel.setSingleLine(true);
        pad(sel, 30, 13, 30, 13);
        sel.setBackground(glass(40));
        focusable(sel, CARD2, 40);
        sel.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                final android.app.Dialog dlg = new android.app.Dialog(MainActivity.this);
                LinearLayout box = col();
                box.setBackground(PHONE ? glassDark(32)
                    : roundStroke(0xFF161616, 24, 0xFF333333, 2));
                pad(box, 32, 28, 32, 28);
                View focusRow = null;
                ScrollView sv = new ScrollView(MainActivity.this);
                sv.setVerticalScrollBarEnabled(false);
                LinearLayout list = col();
                for (final Integer sn : seasons) {
                    boolean isCur = sn == cur[0];
                    TextView r = tv((isCur ? "\u25cf  " : "")
                        + "Temporada " + sn, 18,
                        isCur ? GREEN : TXT, true);
                    pad(r, 28, 16, 28, 16);
                    r.setBackground(glass(18));
                    focusable(r, CARD2, 18);
                    r.setOnClickListener(new View.OnClickListener() {
                        public void onClick(View x) {
                            dlg.dismiss();
                            cur[0] = sn;
                            sel.setText("Temporada " + sn + "  \u2304");
                            cb.pick(sn);
                        } });
                    if (isCur) focusRow = r;
                    list.addView(r, lpM(-1, -2, 0, 0, 0, 10));
                }
                sv.addView(list, new ViewGroup.LayoutParams(-1, -2));
                box.addView(sv, lp(-1, Math.min(s(760),
                    seasons.size() * s(96))));
                dlg.setContentView(box);
                if (dlg.getWindow() != null) {
                    dlg.getWindow().setBackgroundDrawable(
                        new android.graphics.drawable.ColorDrawable(0x00000000));
                    dlg.getWindow().setLayout(PHONE ? s(620) : s(720),
                        android.view.ViewGroup.LayoutParams.WRAP_CONTENT);
                }
                dlg.show();
                if (!PHONE && focusRow != null) focusRow.requestFocus();
            } });
        head.addView(sel);
        head.setLayoutParams(lpM(-1, -2, 0, 36, 0, 18));
        return head;
    }
    // Cartao de episodio da previa: thumb com play (+ progresso),
    // titulo, duracao, descricao embaixo.
    View episodeCard(String thumb, String titleLine, String durLine,
            String overview, long saved, long dur,
            View.OnClickListener click) {
        LinearLayout card = col();
        card.setBackground(glassDark(28));
        if (PHONE) pad(card, 22, 20, 22, 22); else pad(card, 26, 22, 26, 24);
        focusable(card, 0xFF1F1F1F, 28);
        LinearLayout top = row();
        top.setGravity(Gravity.CENTER_VERTICAL);
        int tw = PHONE ? s(252) : s(320), th = PHONE ? s(142) : s(180);
        FrameLayout thumbFr = new FrameLayout(this);
        thumbFr.setBackground(round(CARD2, 16));
        clipRound(thumbFr, 16);
        ImageView iv = new ImageView(this);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        thumbFr.addView(iv, new FrameLayout.LayoutParams(-1, -1));
        loadImg(iv, thumb, tw);
        TextView playIc = tv("\u25b6", 17, TXT, true);
        playIc.setGravity(Gravity.CENTER);
        playIc.setBackground(roundStroke(0x66000000, 100, 0xCCFFFFFF, 2));
        FrameLayout.LayoutParams playLp =
            new FrameLayout.LayoutParams(s(64), s(64));
        playLp.gravity = Gravity.CENTER;
        thumbFr.addView(playIc, playLp);
        if (saved > 60000 && dur > 0) {
            FrameLayout track = new FrameLayout(this);
            track.setBackground(round(0x66000000, 6));
            clipRound(track, 6);
            View fill = new View(this);
            fill.setBackground(round(GREEN, 6));
            float frac = Math.max(0.03f,
                Math.min(1f, (float) saved / (float) dur));
            track.addView(fill, new FrameLayout.LayoutParams(
                Math.round((tw - s(20)) * frac), -1));
            FrameLayout.LayoutParams trackLp =
                new FrameLayout.LayoutParams(-1, s(9));
            trackLp.gravity = Gravity.BOTTOM;
            trackLp.setMargins(s(10), 0, s(10), s(10));
            thumbFr.addView(track, trackLp);
        }
        top.addView(thumbFr, lp(tw, th));
        LinearLayout tx = col();
        TextView name = tv(titleLine, PHONE ? 18 : 20, TXT, true);
        name.setMaxLines(2);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        tx.addView(name);
        if (durLine != null && !durLine.isEmpty())
            tx.addView(tv(durLine, 15, 0xFFB2C6C0, false),
                lpM(-1, -2, 0, 8, 0, 0));
        top.addView(tx, lpM(0, -2, 24, 0, 0, 0));
        ((LinearLayout.LayoutParams) tx.getLayoutParams()).weight = 1;
        card.addView(top);
        if (overview != null && !overview.trim().isEmpty()) {
            TextView ov = tv(overview, 15, 0xFFB2C6C0, false);
            ov.setLineSpacing(s(5), 1f);
            ov.setMaxLines(PHONE ? 3 : 2);
            ov.setEllipsize(android.text.TextUtils.TruncateAt.END);
            card.addView(ov, lpM(-1, -2, 0, 16, 0, 0));
        }
        card.setLayoutParams(lpM(-1, -2, 0, 0, 0, 16));
        card.setOnClickListener(click);
        return card;
    }
    String episodeDurLine(long durMs, long saved) {
        String d = durMs > 0 ? Math.max(1, Math.round(durMs / 60000f)) + " min" : "";
        if (saved > 60000)
            d = (d.isEmpty() ? "" : d + "  \u00b7  ")
                + "continuar de " + fmtTime(saved);
        return d;
    }

    void showPlutoDetail(final Item it) {
        final boolean isSeries = "pluto-series".equals(it.kind2);
        final int sHint = Math.max(1, it.seasonHint);
        final int eHint = Math.max(1, it.episodeHint);
        final long saved = cineSavedPos(it, sHint, eHint);
        List<DetailChip> chips = new ArrayList<>();
        String primaryLabel = null;
        View.OnClickListener primaryClick = null;
        if (!isSeries) {
            primaryLabel = saved > 60000 ? "\u25b6  Continuar" : "\u25b6  Assistir";
            primaryClick = new View.OnClickListener() {
                public void onClick(View v) { plutoPlay(it, sHint, eHint, saved); } };
            chips.add(new DetailChip("Assistir dublado", true, primaryClick));
        } else {
            // Serie: sem Assistir dublado/Legendado no detalhe; com
            // progresso, o Continuar volta ao episodio salvo.
            if (saved > 60000) {
                primaryLabel = "\u25b6  Continuar";
                primaryClick = new View.OnClickListener() {
                    public void onClick(View v) { plutoPlay(it, sHint, eHint, saved); } };
            }
            chips.addAll(genreChips(it));
        }
        final DetailUi ui2 = buildAuroraDetail(it, "LIL CINE \u00b7 PLUTO TV",
            isSeries, primaryLabel, primaryClick, chips,
            new ArrayList<DetailChip>(), true,
            "Dublado \u00b7 gr\u00e1tis com an\u00fancios");
        if (nz(it.extra2).isEmpty())
            ui2.syn.setText("Gr\u00e1tis no Pluto TV, dublado em portugu\u00eas, com an\u00fancios do servi\u00e7o.");
        final LinearLayout extra = ui2.extra;
        if (isSeries) {
            extra.addView(loadingRow("Carregando epis\u00f3dios\u2026"),
                lpM(-2, -2, 0, 36, 0, 0));
            net.execute(new Runnable() { public void run() {
                try {
                    final JSONArray seasons = plutoLoadSeasons(it.id);
                    ui.post(new Runnable() { public void run() {
                        extra.removeAllViews();
                        if (seasons.length() == 0) {
                            extra.addView(tv("Epis\u00f3dios indispon\u00edveis no Pluto TV.",
                                15, MUT, false), lpM(-2, -2, 0, 36, 0, 0));
                            return;
                        }
                        final List<Integer> seasonNums = new ArrayList<>();
                        for (int i = 0; i < seasons.length(); i++) {
                            JSONObject sn = seasons.optJSONObject(i);
                            if (sn != null) seasonNums.add(sn.optInt("number", i + 1));
                        }
                        Collections.sort(seasonNums);
                        final int firstSeason = seasonNums.contains(sHint)
                            ? sHint : seasonNums.get(0);
                        ui2.meta.setText(detailMeta(it, true, seasonNums.size()));
                        final LinearLayout epBox = col();
                        extra.addView(episodesHeader(seasonNums, firstSeason,
                            new SeasonPick() { public void pick(int season) {
                                plutoEpisodeList(it, epBox, seasons, season);
                            } }));
                        extra.addView(epBox);
                        plutoEpisodeList(it, epBox, seasons, firstSeason);
                        if (!PHONE && epBox.getChildCount() > 0)
                            epBox.getChildAt(0).requestFocus();
                    }});
                } catch (Exception e) {
                    ui.post(new Runnable() { public void run() {
                        extra.removeAllViews();
                        extra.addView(tv("N\u00e3o consegui carregar os epis\u00f3dios do Pluto TV.",
                            15, MUT, false), lpM(-2, -2, 0, 36, 0, 0));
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
                        public void run() { ui2.syn.setText(desc); }});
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
                long durMs = ep.optLong("originalContentDuration",
                    ep.optLong("duration"));
                if (durMs > 0 && durMs < 43200) durMs *= 1000;
                final long savedEp = cineSavedPos(it, season, enum_);
                String name = ep.optString("name");
                String titleLine = name.isEmpty() ? "Epis\u00f3dio " + enum_
                    : enum_ + ". " + name;
                String thumb = "https://images.pluto.tv/episodes/"
                    + ep.optString("_id") + "/screenshot16_9.jpg";
                epBox.addView(episodeCard(thumb, titleLine,
                    episodeDurLine(durMs, savedEp),
                    ep.optString("description"), savedEp, durMs,
                    new View.OnClickListener() {
                        public void onClick(View v) {
                            plutoPlay(it, season, enum_,
                                cineSavedPos(it, season, enum_));
                        }
                    }));
            }
        }
        if (epBox.getChildCount() == 0)
            epBox.addView(tv("Sem epis\u00f3dios nesta temporada.", 15, MUT, false),
                lpM(-2, -2, 0, 16, 0, 0));
    }

    // ---------- Lil Cine (Cinemeta + Torrentio/Real-Debrid + Jellyfin + Archive.org) ----------
    // Catalogo publico sem chave: Cinemeta (Stremio). Reproducao:
    //  - Real-Debrid com token DO USUARIO (Ajustes): Torrentio devolve
    //    links diretos ja resolvidos no RD; nada de token embutido.
    //  - Jellyfin do usuario (URL + chave nos Ajustes), biblioteca propria.
    //  - Classicos do Archive.org: tocam direto, sem conta nenhuma.
    // Legendas: addon publico OpenSubtitles do Stremio (PT-BR > PT > EN).
    static class CineSource {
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
    static final java.util.Map<String, CineSource> cineProbeCache =
        Collections.synchronizedMap(new java.util.HashMap<String, CineSource>());
    static class CineEp { int season, episode; String name, thumb, overview; long durMs; }
    Item cineItem; int cineSeason = 0, cineEpisode = 0;
    List<CineSource> cineSources = new ArrayList<>();
    List<CineSource> cineCands = new ArrayList<>();
    int cineTotalFound = 0;
    List<CineEp> cineEpisodes = new ArrayList<>();
    int cineSourceIdx = -1, cineTries = 0;
    long cinePendingSeek = 0;
    boolean cinePlayerOpen = false;
    boolean cineLegendado = false; // false=dublado PT-BR (padrao), true=audio original + legenda PT
    // Transcode pelo resolvedor: posicao real = offset + posicao do
    // player; duracao vem do ffprobe (stream fragmentado nao tem).
    boolean cineTranscoded = false, cineAudioChecked = false;
    long cinePosOffset = 0, cineDurOverride = 0;
    View cineLastCtrlFocus;
    TextView cineSubView, cineCtrlTitle, cineCtrlTime, cinePlayBtn, cineSubBtn, cineSourceView;
    TextView cineTimePos, cineTimeDur;
    LinearLayout cineControls, cineTopBar;
    boolean cineClassicStyle = false;
    SeekBar cineSeek;
    List<long[]> subTimes = new ArrayList<>();
    List<String> subTexts = new ArrayList<>();
    int subMode = 0; // 0=PT 1=EN 2=off
    long subOffset = 0;
    final List<String[]> subUrls = new ArrayList<>(); // [lang, url, encoding]
    int cineSaveCounter = 0;
    FrameLayout cinePlayerRoot;
    LinearLayout cineSettingsPanel;
    boolean cineSettingsOpen = false;
    int cineAudioOverride = -1; // faixa escolhida no player (transcode)
    float cineSpeed = 1f;
    TextView cineSpeedBtn;
    // v2.5.0: seek fino progressivo + funcoes essenciais do player.
    TextView cineHud, cineLockBtn;
    android.view.SurfaceView cineSurface;
    boolean cineLocked = false, cineSeekHolding = false;
    int cineAspect = 0; // 0 ajustar 1 preencher(zoom) 2 esticar
    long cineABa = -1, cineABb = -1;
    long cineSeekHoldStart = 0, cineSeekBasePos = 0;
    int cineSeekHoldDir = 0;
    final Runnable cineHudHide = new Runnable() { public void run() {
        if (cineHud != null) cineHud.setVisibility(View.GONE); } };
    // Player externo (VLC/MX/Just/mpv): retorno de posicao.
    long cineExternalPosOverride = -1, extStartedAt = 0, extStartPos = 0, extDurMs = 0;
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
    List<Item> cineHeroItems = new ArrayList<>();
    List<Boolean> cineHeroTaste = new ArrayList<>();
    int cineHeroIdx = 0;
    ImageView cineHeroBg;
    TextView cineHeroBadge, cineHeroTitle, cineHeroMeta, cineHeroReason,
        cineHeroSyn, cineHeroDots, cineHeroPlay, cineHeroList;
    LinearLayout cineHeroThumbs;
    List<View> cineHeroThumbBorders = new ArrayList<>();
    final Runnable cineHeroRotate = new Runnable() { public void run() {
        if (!screen.equals("lilcine") || cineHeroItems.size() < 2) return;
        boolean busy = overlayHost.getVisibility() == View.VISIBLE
            || (cineHeroThumbs != null && getCurrentFocus() != null
                && isDescendant(getCurrentFocus(), cineHeroThumbs));
        if (!busy) cineHeroRender((cineHeroIdx + 1) % cineHeroItems.size());
        ui.postDelayed(this, 9000);
    }};
    Item cineHeroCurrent() {
        return cineHeroItems.isEmpty() ? null
            : cineHeroItems.get(Math.min(cineHeroIdx, cineHeroItems.size() - 1));
    }
    List<Item> cineMyList() {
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
    boolean cineInMyList(Item it) {
        if (it == null) return false;
        for (Item x : cineMyList()) if (nz(x.id).equals(nz(it.id))) return true;
        return false;
    }
    boolean cineToggleMyList(Item it) {
        List<Item> list = cineMyList();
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
    String cineGenresPt(String extra) {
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
    void showLilCine() {
        feedSeenVideos.clear();
        cineFirstPoster = null;
        ui.removeCallbacks(cineHeroRotate);
        cineHeroItems = new ArrayList<>(); cineHeroTaste = new ArrayList<>();
        cineHeroIdx = 0;
        LinearLayout page = col();
        page.setPadding(0, 0, 0, s(60));
        page.addView(buildJamHero());
        final LinearLayout body = col();
        if (PHONE) pad(body, 36, 10, 36, 0); else pad(body, 64, 10, 64, 0);
        page.addView(body);
        ScrollView sv = new ScrollView(this);
        if (!PHONE) sv.setBackgroundColor(0xFF141414);
        sv.setFillViewport(true);
        sv.setClipChildren(true); sv.setClipToPadding(true);
        sv.addView(page, new ViewGroup.LayoutParams(-1, -2));
        setContent(sv, "lilcine");
        loadJamHero();
        // Continuar assistindo (local) logo abaixo do destaque
        List<Item> cont = cineContinueItems();
        if (!cont.isEmpty()) addPosterRow(body, "Continuar assistindo", cont);
        List<Item> mine = cineMyList();
        if (!mine.isEmpty()) addPosterRow(body, "Minha lista", mine);
        // Recomendacao pelo gosto (genero mais assistido)
        if (taste != null && taste.enabled() && taste.hasTaste()) {
            String g = taste.seedVideoGenre();
            if (g != null && !g.isEmpty()) {
                final LinearLayout slot = col();
                body.addView(slot);
                String lastV = taste.lastVideoTitle();
                cineRow(slot, null,
                    lastV != null && !lastV.isEmpty()
                        ? "Porque você assistiu " + lastV
                        : "Feito pra você · " + genrePt(g),
                    "series", "top", g, false);
            }
        }
        cineRow(body, null, "Filmes em alta", "movie", "top", null, false);
        cineRow(body, null, "Séries em alta", "series", "top", null, false);
        cineRow(body, null, "Anime", "series", "top", "Animation", false);
        cineRow(body, null, "Ação", "movie", "top", "Action", false);
        cineRow(body, null, "Comédia", "movie", "top", "Comedy", false);
        cineRow(body, null, "Drama", "series", "top", "Drama", false);
        plutoRows(body);
        addonCatalogRows(body);
        attachInfiniteCine(sv, body);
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
        cineHeroFrame = fr;
        fr.setBackground(roundStroke(BG, 24, 0xFF2E2E2E, 2));
        fr.setClipChildren(true); fr.setClipToPadding(true);
        fr.setOutlineProvider(new android.view.ViewOutlineProvider() {
            public void getOutline(View v, android.graphics.Outline o) {
                o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), s(24));
            }});
        fr.setClipToOutline(true);
        cineHeroBg = new ImageView(this);
        cineHeroBg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        cineHeroBg.setAlpha(0.72f);
        fr.addView(cineHeroBg, new FrameLayout.LayoutParams(-1, -1));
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
        cineHeroBadge = tv("DESTAQUE", 13, Color.BLACK, true);
        pad(cineHeroBadge, 20, 8, 20, 8);
        cineHeroBadge.setBackground(round(GREEN, 40));
        badges.addView(cineHeroBadge);
        t.addView(badges);
        // Titulo em slot fixo de 2 linhas, ancorado embaixo: titulo
        // de 1 ou 2 linhas nao move o resto.
        cineHeroTitle = tv("Carregando destaques…", PHONE ? 36 : 44, TXT, true);
        cineHeroTitle.setMaxLines(2);
        cineHeroTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        cineHeroTitle.setGravity(Gravity.BOTTOM);
        cineHeroTitle.setLineSpacing(0, 0.98f);
        t.addView(cineHeroTitle, lpM(PHONE ? -1 : s(1050),
            PHONE ? s(176) : s(196), 0, 16, 0, 10));
        cineHeroMeta = tv("", 15, 0xFFE8E8E8, false);
        cineHeroMeta.setMaxLines(1);
        cineHeroMeta.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.addView(cineHeroMeta, lpM(PHONE ? -1 : s(920), s(38), 0, 0, 0, 2));
        // Motivo em verde, 1 linha em slot fixo
        cineHeroReason = tv("Destaques do seu gosto misturados com novidades.",
            15, 0xFF7BE495, false);
        cineHeroReason.setMaxLines(1);
        cineHeroReason.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.addView(cineHeroReason, lpM(PHONE ? -1 : s(920), s(38), 0, 2, 0, 4));
        // Sinopse: 2 linhas com reticencias em slot fixo
        cineHeroSyn = tv("", 14, 0xFFD6D6D6, false);
        cineHeroSyn.setMaxLines(2);
        cineHeroSyn.setEllipsize(android.text.TextUtils.TruncateAt.END);
        cineHeroSyn.setLineSpacing(0, 1.05f);
        t.addView(cineHeroSyn, lpM(PHONE ? -1 : s(920),
            PHONE ? s(72) : s(66), 0, 2, 0, 0));
        LinearLayout actions = row();
        actions.setLayoutParams(lpM(-2, -2, 0, 24, 0, 0));
        cineHeroPlay = tv("▶  Assistir dublado", 17, Color.BLACK, true);
        pad(cineHeroPlay, 42, 15, 42, 15);
        cineHeroPlay.setBackground(round(GREEN, 40));
        focusable(cineHeroPlay, GREEN, 40);
        cineHeroPlay.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                Item it = cineHeroCurrent(); if (it == null) return;
                cineLegendado = prefs.getInt("set_default_mode", 0) == 1;
                cinePlay(it, Math.max(1, it.seasonHint), Math.max(1, it.episodeHint),
                    cineSavedPos(it, it.seasonHint, it.episodeHint), false);
            }});
        actions.addView(cineHeroPlay);
        TextView details = tv("Detalhes", 16, TXT, true);
        pad(details, 36, 15, 36, 15);
        details.setBackground(roundStroke(0xE61C1C1C, 40, 0xFF3A3A3A, 2));
        focusable(details, 0xFF2A2A2A, 40);
        details.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                Item it = cineHeroCurrent(); if (it != null) showJamDetail(it);
            }});
        actions.addView(details, lpM(-2, -2, 16, 0, 0, 0));
        TextView sources = tv("Fontes", 16, TXT, true);
        pad(sources, 36, 15, 36, 15);
        sources.setBackground(roundStroke(0xE61C1C1C, 40, 0xFF3A3A3A, 2));
        focusable(sources, 0xFF2A2A2A, 40);
        sources.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                Item it = cineHeroCurrent(); if (it == null) return;
                cineLegendado = false;
                cinePlay(it, Math.max(1, it.seasonHint), Math.max(1, it.episodeHint),
                    cineSavedPos(it, it.seasonHint, it.episodeHint), true);
            }});
        actions.addView(sources, lpM(-2, -2, 16, 0, 0, 0));
        cineHeroList = tv("+  Minha lista", 16, TXT, true);
        pad(cineHeroList, 36, 15, 36, 15);
        cineHeroList.setBackground(roundStroke(0xE61C1C1C, 40, 0xFF3A3A3A, 2));
        focusable(cineHeroList, 0xFF2A2A2A, 40);
        cineHeroList.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                Item it = cineHeroCurrent(); if (it == null) return;
                boolean added = cineToggleMyList(it);
                cineHeroList.setText(added ? "✓  Na minha lista" : "+  Minha lista");
                toast(added ? "Adicionado à sua lista" : "Removido da sua lista");
            }});
        actions.addView(cineHeroList, lpM(-2, -2, 16, 0, 0, 0));
        if (PHONE) t.addView(hRow(actions), lpM(-1, -2, 0, 0, 0, 0));
        else t.addView(actions);
        fr.addView(t, new FrameLayout.LayoutParams(-1, -1));
        // Canto inferior direito: bolinhas + miniaturas da rotacao
        LinearLayout rot = col();
        rot.setGravity(Gravity.RIGHT);
        if (PHONE) pad(rot, 0, 0, 40, 150); else pad(rot, 0, 0, 56, 44);
        cineHeroDots = tv("", 13, GREEN, true);
        cineHeroDots.setGravity(Gravity.RIGHT);
        rot.addView(cineHeroDots, lpM(-2, -2, 0, 0, 0, 12));
        cineHeroThumbs = row();
        cineHeroThumbs.setGravity(Gravity.RIGHT);
        if (PHONE) cineHeroThumbs.setVisibility(View.GONE);
        rot.addView(cineHeroThumbs);
        FrameLayout.LayoutParams rp = new FrameLayout.LayoutParams(-2, -2);
        rp.gravity = Gravity.BOTTOM | Gravity.RIGHT;
        fr.addView(rot, rp);
        // Cartao emoldurado na grade (margens iguais as das fileiras)
        fr.setLayoutParams(PHONE ? lpM(-1, s(700), 36, 16, 36, 14)
                                 : lpM(-1, s(600), 64, 18, 64, 12));
        return fr;
    }
    void cineHeroRender(int idx) {
        if (cineHeroItems.isEmpty() || cineHeroTitle == null) return;
        cineHeroIdx = idx;
        Item it = cineHeroCurrent();
        boolean fromTaste = idx < cineHeroTaste.size() && cineHeroTaste.get(idx);
        loadImg(cineHeroBg, it.backdrop == null || it.backdrop.isEmpty()
            ? it.image : it.backdrop, s(1400));
        cineHeroBadge.setText("DESTAQUE");
        cineHeroBadge.setBackground(round(GREEN, 40));
        cineHeroBadge.setTextColor(Color.BLACK);
        cineHeroTitle.setText(it.title);
        String genres = cineGenresPt(it.extra);
        cineHeroMeta.setText(it.sub + (genres.isEmpty() ? "" : "  ·  " + genres)
            + ("series".equals(it.kind2) ? "  ·  série" : ""));
        String lastV = taste == null ? null : taste.lastVideoTitle();
        cineHeroReason.setText(fromTaste
            ? (lastV != null && !lastV.isEmpty()
                ? "Porque você assistiu " + lastV
                : "Do seu gosto, misturado com os lançamentos novos.")
            : "Novidade em alta agora");
        cineHeroSyn.setText(it.extra2 == null ? "" : it.extra2);
        long saved = cineSavedPos(it, it.seasonHint, it.episodeHint);
        boolean legMode = prefs.getInt("set_default_mode", 0) == 1;
        cineHeroPlay.setText(saved > 60000
            ? (legMode ? "▶  Continuar legendado" : "▶  Continuar dublado")
            : (legMode ? "▶  Assistir legendado" : "▶  Assistir dublado"));
        cineHeroList.setText(cineInMyList(it) ? "✓  Na minha lista" : "+  Minha lista");
        android.text.SpannableStringBuilder dots =
            new android.text.SpannableStringBuilder();
        for (int i = 0; i < cineHeroItems.size(); i++) {
            if (i > 0) dots.append("  ");
            int st = dots.length();
            dots.append("●");
            dots.setSpan(new android.text.style.ForegroundColorSpan(
                i == idx ? GREEN : 0xFF6B6B6B), st, dots.length(), 0);
        }
        cineHeroDots.setText(dots);
        for (int i = 0; i < cineHeroThumbBorders.size(); i++)
            cineHeroThumbBorders.get(i).setVisibility(
                i == idx ? View.VISIBLE : View.INVISIBLE);
    }
    void cineHeroBuildThumbs() {
        if (cineHeroThumbs == null) return;
        cineHeroThumbs.removeAllViews();
        cineHeroThumbBorders = new ArrayList<>();
        for (int i = 0; i < cineHeroItems.size(); i++) {
            final int idx = i;
            FrameLayout th = new FrameLayout(this);
            ImageView iv = new ImageView(this);
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            iv.setBackground(round(CARD2, 10));
            th.addView(iv, new FrameLayout.LayoutParams(-1, -1));
            loadImg(iv, cineHeroItems.get(i).image, s(90));
            TextView thTitle = tv(cineHeroItems.get(i).title, 8, TXT, true);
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
            cineHeroThumbBorders.add(border);
            focusable(th, CARD2, 10);
            th.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    cineHeroRender(idx);
                    ui.removeCallbacks(cineHeroRotate);
                    ui.postDelayed(cineHeroRotate, 9000);
                }});
            cineHeroThumbs.addView(th, lpM(s(88), s(126), i == 0 ? 0 : 12, 0, 0, 0));
        }
    }
    int cineYearOf(Item it) {
        try { return Integer.parseInt(it.sub.trim().substring(0, 4)); }
        catch (Exception e) { return 0; }
    }
    void loadJamHero() {
        final List<Item> all = new ArrayList<>();
        final int[] pending = {0};
        final Runnable done = new Runnable() { public void run() {
            if (!screen.equals("lilcine") || all.isEmpty()) return;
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
                    int d = cineYearOf(b) - cineYearOf(a);
                    if (d != 0) return d;
                    double r = b.rating - a.rating;
                    return r > 0 ? 1 : r < 0 ? -1 : 0;
                }});
            cineHeroItems = new ArrayList<>(); cineHeroTaste = new ArrayList<>();
            java.util.Set<String> seen = new java.util.HashSet<>();
            int ti = 0, ni = 0;
            boolean hasTaste = taste != null && taste.enabled() && taste.hasTaste();
            while (cineHeroItems.size() < 6 && (ti < byTaste.size() || ni < byNew.size())) {
                // Alterna gosto/novidade pra rotacao ficar variada
                if (hasTaste && cineHeroItems.size() % 2 == 0) {
                    while (ti < byTaste.size()
                            && (seen.contains(byTaste.get(ti).id)
                                || taste.scoreVideo(byTaste.get(ti).title,
                                    byTaste.get(ti).extra) <= 0.05)) ti++;
                    if (ti < byTaste.size()) {
                        Item it = byTaste.get(ti++);
                        seen.add(it.id); cineHeroItems.add(it); cineHeroTaste.add(true);
                        continue;
                    }
                }
                while (ni < byNew.size() && seen.contains(byNew.get(ni).id)) ni++;
                if (ni < byNew.size()) {
                    Item it = byNew.get(ni++);
                    seen.add(it.id); cineHeroItems.add(it); cineHeroTaste.add(false);
                } else if (!hasTaste) break;
                else {
                    // Sem novidade nova: completa com o gosto
                    while (ti < byTaste.size() && seen.contains(byTaste.get(ti).id)) ti++;
                    if (ti >= byTaste.size()) break;
                    Item it = byTaste.get(ti++);
                    seen.add(it.id); cineHeroItems.add(it); cineHeroTaste.add(true);
                }
            }
            if (cineHeroItems.isEmpty()) return;
            cineHeroBuildThumbs();
            cineHeroRender(0);
            ui.removeCallbacks(cineHeroRotate);
            ui.postDelayed(cineHeroRotate, 9000);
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
    void cineRow(final LinearLayout body, final LinearLayout heroSlot, final String title,
                final String type, String catalog, String genre, final boolean hero) {
        String url = "https://v3-cinemeta.strem.io/catalog/" + type + "/" + catalog +
            (genre == null ? "" : "/genre=" + enc(genre)) + ".json";
        getJson(url, new Cb<JSONObject>() { public void ok(JSONObject o) {
            JSONArray metas = o == null ? null : o.optJSONArray("metas");
            if (metas == null || metas.length() == 0) return;
            List<Item> items = new ArrayList<>();
            for (int i = 0; i < metas.length() && items.size() < 20; i++) {
                Item it = parseMeta(metas.optJSONObject(i), type);
                if (!it.id.isEmpty() && !it.image.isEmpty()
                        && feedSeenVideos.add(feedKey(it.id, it.title, type)))
                    items.add(it);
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
            final String base = cineManifestBase(o.optString("base"));
            if (base.isEmpty()) continue;
            getJson(base + "/manifest.json", new Cb<JSONObject>() {
                public void ok(JSONObject m) {
                    if (m == null || !screen.equals("lilcine")) return;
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
                                if (r == null || !screen.equals("lilcine")) return;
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
            final String base = cineManifestBase(o.optString("base"));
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
    void cineArchiveRow(final LinearLayout body) {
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
                && !title.startsWith("Continuar")
                && !title.startsWith("Doramas")) {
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
            focusable(c, 0xFF1F1F1F, PHONE ? 24 : 10);
            pad(c, 8, 8, 8, 12);
            ImageView iv = new ImageView(this);
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            iv.setBackground(round(CARD2, 8));
            if (PHONE) clipRound(iv, 18);
            c.addView(iv, lp(s(220), s(330)));
            loadImg(iv, it.image, s(220));
            TextView t = tv(it.title, 15, TXT, true);
            t.setMaxLines(1); t.setEllipsize(android.text.TextUtils.TruncateAt.END);
            c.addView(t, lpM(s(220), -2, 4, 10, 0, 2));
            TextView sub = tv(it.sub, 12, MUT, false);
            sub.setMaxLines(1); sub.setEllipsize(android.text.TextUtils.TruncateAt.END);
            c.addView(sub, lpM(s(220), -2, 4, 0, 0, 0));
            if (it.rating > 0) {
                long pos = cineSavedPos(it, it.seasonHint, it.episodeHint);
                // barra de progresso simples no continuar assistindo
            }
            c.setLayoutParams(lpM(-2, -2, 0, 0, 16, 8));
            c.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { showJamDetail(it); } });
            if (screen.equals("lilcine") && cineFirstPoster == null) cineFirstPoster = c;
            r.addView(c);
        }
        body.addView(hRow(r));
    }

    // ---------- detalhe + episódios ----------
    void showJamDetail(final Item it) {
        if (it == null) { toast("T\u00edtulo indispon\u00edvel agora."); return; }
        if (nz(it.kind2).startsWith("pluto-")) { showPlutoDetail(it); return; }
        final boolean isSeries = "series".equals(it.kind2);
        final int sHint = Math.max(1, it.seasonHint);
        final int eHint = Math.max(1, it.episodeHint);
        final long saved = cineSavedPos(it, sHint, eHint);
        List<DetailChip> chips = new ArrayList<>();
        List<DetailChip> more = new ArrayList<>();
        String primaryLabel = null;
        View.OnClickListener primaryClick = null;
        if (!isSeries) {
            // Filme: fluxo atual (dublado/legendado/fontes/lista).
            primaryLabel = saved > 60000 ? "\u25b6  Continuar" : "\u25b6  Assistir";
            primaryClick = new View.OnClickListener() {
                public void onClick(View v) {
                    cineLegendado = false;
                    cinePlay(it, sHint, eHint, saved, false);
                } };
            chips.add(new DetailChip("Assistir dublado", true, primaryClick));
            chips.add(new DetailChip("Legendado", false,
                new View.OnClickListener() { public void onClick(View v) {
                    cineLegendado = true;
                    cinePlay(it, sHint, eHint, saved, false);
                } }));
            more.add(new DetailChip("Fontes dubladas PT", false,
                new View.OnClickListener() { public void onClick(View v) {
                    cineLegendado = false;
                    cinePlay(it, sHint, eHint, saved, true);
                } }));
            more.add(new DetailChip("Fontes legendadas", false,
                new View.OnClickListener() { public void onClick(View v) {
                    cineLegendado = true;
                    cinePlay(it, sHint, eHint, saved, true);
                } }));
            if (saved > 60000)
                more.add(new DetailChip("\u21ba  Do in\u00edcio", false,
                    new View.OnClickListener() { public void onClick(View v) {
                        cineLegendado = false;
                        cinePlay(it, sHint, eHint, 0, false);
                    } }));
        } else {
            // Serie (regra dele): SEM Assistir dublado/Fontes/
            // Legendado no detalhe; chips sao os generos e apertar
            // num episodio pergunta Padrao/Legendado/Personalizado.
            // Com progresso, o Continuar abre essa mesma pergunta
            // pro episodio salvo.
            if (saved > 60000) {
                primaryLabel = "\u25b6  Continuar";
                primaryClick = new View.OnClickListener() {
                    public void onClick(View v) {
                        CineEp ep = new CineEp();
                        ep.season = sHint; ep.episode = eHint; ep.name = "";
                        for (CineEp x : cineEpisodes)
                            if (x.season == sHint && x.episode == eHint) {
                                ep.name = x.name; break;
                            }
                        cineEpisodeOptions(it, ep);
                    } };
            }
            chips.addAll(genreChips(it));
        }
        final DetailUi ui2 = buildAuroraDetail(it, "LIL CINE", isSeries,
            primaryLabel, primaryClick, chips, more, true,
            "Dublado e legendado");
        final LinearLayout extra = ui2.extra;
        if (!isSeries) {
            cineJellyfinButton(it, ui2.moreRow);
            if (!PHONE && prefs.getInt("set_default_mode", 0) == 1
                    && ui2.chipViews.size() > 1)
                ui2.chipViews.get(1).requestFocus();
            return;
        }
        extra.addView(loadingRow("Carregando epis\u00f3dios\u2026"),
            lpM(-2, -2, 0, 36, 0, 0));
        getJson("https://v3-cinemeta.strem.io/meta/series/" + it.id + ".json",
            new Cb<JSONObject>() { public void ok(JSONObject o) {
                extra.removeAllViews();
                JSONObject meta = o == null ? null : o.optJSONObject("meta");
                JSONArray vids = meta == null ? null : meta.optJSONArray("videos");
                if (vids == null || vids.length() == 0) {
                    extra.addView(tv("Epis\u00f3dios indispon\u00edveis no cat\u00e1logo.",
                        15, MUT, false), lpM(-2, -2, 0, 36, 0, 0));
                    return;
                }
                long seriesDurMs = 0;
                java.util.regex.Matcher rm = java.util.regex.Pattern
                    .compile("(\\d+)\\s*min")
                    .matcher(meta.optString("runtime") + " " + nz(it.sub));
                if (rm.find()) seriesDurMs = Long.parseLong(rm.group(1)) * 60000L;
                cineEpisodes = new ArrayList<>();
                java.util.TreeSet<Integer> seasons = new java.util.TreeSet<>();
                for (int i = 0; i < vids.length(); i++) {
                    JSONObject v = vids.optJSONObject(i);
                    if (v == null) continue;
                    CineEp ep = new CineEp();
                    ep.season = v.optInt("season");
                    ep.episode = v.optInt("episode", v.optInt("number"));
                    ep.name = v.optString("name");
                    ep.thumb = v.optString("thumbnail");
                    ep.overview = v.optString("overview",
                        v.optString("description"));
                    ep.durMs = v.optLong("duration",
                        v.optLong("runtimeMs"));
                    if (ep.durMs > 0 && ep.durMs < 43200) ep.durMs *= 1000;
                    if (ep.durMs <= 0) ep.durMs = seriesDurMs;
                    if (ep.season > 0 && ep.episode > 0) {
                        cineEpisodes.add(ep); seasons.add(ep.season);
                    }
                }
                Collections.sort(cineEpisodes, new Comparator<CineEp>() {
                    public int compare(CineEp a, CineEp b) {
                        return a.season != b.season ? a.season - b.season
                            : a.episode - b.episode;
                    }
                });
                final List<Integer> seasonNums = new ArrayList<>(seasons);
                if (seasonNums.isEmpty()) return;
                final int firstSeason = seasonNums.contains(sHint)
                    ? sHint : seasonNums.get(0);
                ui2.meta.setText(detailMeta(it, true, seasonNums.size()));
                final LinearLayout epBox = col();
                extra.addView(episodesHeader(seasonNums, firstSeason,
                    new SeasonPick() { public void pick(int season) {
                        cineEpisodeList(it, epBox, season);
                    } }));
                extra.addView(epBox);
                cineEpisodeList(it, epBox, firstSeason);
                if (!PHONE && epBox.getChildCount() > 0)
                    epBox.getChildAt(0).requestFocus();
            }});
    }
    void cineEpisodeList(final Item it, LinearLayout epBox, int season) {
        epBox.removeAllViews();
        for (final CineEp ep : cineEpisodes) {
            if (ep.season != season) continue;
            long saved = cineSavedPos(it, ep.season, ep.episode);
            long dur = cineSavedDur(it, ep.season, ep.episode);
            if (dur <= 0) dur = ep.durMs;
            String name = nz(ep.name);
            String titleLine = name.isEmpty()
                ? "Epis\u00f3dio " + ep.episode
                : ep.episode + ". " + name;
            epBox.addView(episodeCard(ep.thumb, titleLine,
                episodeDurLine(ep.durMs, saved),
                ep.overview == null ? "" : ep.overview, saved, dur,
                new View.OnClickListener() { public void onClick(View v) {
                    cineEpisodeOptions(it, ep);
                }}));
        }
        if (epBox.getChildCount() == 0)
            epBox.addView(tv("Sem epis\u00f3dios nesta temporada.", 15, MUT, false),
                lpM(-2, -2, 0, 16, 0, 0));
    }

    // Apertar num episodio pergunta como assistir (pedido dele):
    // Padrao automatico dublado, Legendado ou Personalizado
    // (escolher a fonte na lista).
    void cineEpisodeOptions(final Item it, final CineEp ep) {
        final long saved = cineSavedPos(it, ep.season, ep.episode);
        final android.app.Dialog dlg = new android.app.Dialog(this);
        LinearLayout box = col();
        box.setBackground(PHONE ? glassDark(32) : roundStroke(0xFF161616, 24, 0xFF333333, 2));
        pad(box, 40, 34, 40, 34);
        box.addView(tv("T" + ep.season + ":E" + ep.episode
            + (nz(ep.name).isEmpty() ? "" : " · " + ep.name), 20, TXT, true));
        box.addView(tv(saved > 60000
            ? "Continuar de " + fmtTime(saved) + ". Como você quer assistir?"
            : "Como você quer assistir?", 15, MUT, false),
            lpM(-1, -2, 0, 8, 0, 20));
        String[][] opts = {
            {"▶  Padrão (automático dublado)", "A melhor fonte dublada PT, sem escolher"},
            {"💬  Legendado", "Original com legenda em português"},
            {"⚙  Personalizado", "Você escolhe a fonte na lista"}};
        TextView first = null;
        for (int i = 0; i < opts.length; i++) {
            final int idx = i;
            LinearLayout b = col();
            pad(b, 28, 18, 28, 18);
            focusable(b, i == 0 ? GREEN : CARD2, 18);
            if (i == 0) b.setBackground(round(GREEN, 18));
            b.addView(tv(opts[i][0], 18, i == 0 ? Color.BLACK : TXT, true));
            b.addView(tv(opts[i][1], 14, i == 0 ? 0xFF12351F : MUT, false),
                lpM(-1, -2, 0, 5, 0, 0));
            b.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    dlg.dismiss();
                    if (idx == 0) { cineLegendado = false;
                        cinePlay(it, ep.season, ep.episode, saved, false); }
                    else if (idx == 1) { cineLegendado = true;
                        cinePlay(it, ep.season, ep.episode, saved, false); }
                    else { cineLegendado = false;
                        cinePlay(it, ep.season, ep.episode, saved, true); }
                }});
            box.addView(b, lpM(-1, -2, 0, 0, 0, 12));
            if (first == null) first = (TextView) b.getChildAt(0);
            if (i == 0) b.setTag("ep_opt_first");
        }
        TextView cancel = tv("Cancelar", 16, MUT, true);
        cancel.setGravity(Gravity.CENTER);
        pad(cancel, 24, 14, 24, 14);
        focusable(cancel, CARD, 18);
        cancel.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { dlg.dismiss(); } });
        box.addView(cancel, lpM(-1, -2, 0, 4, 0, 0));
        dlg.setContentView(box);
        if (dlg.getWindow() != null) {
            dlg.getWindow().setBackgroundDrawable(
                new android.graphics.drawable.ColorDrawable(0x00000000));
            dlg.getWindow().setLayout(PHONE ? s(720) : s(860),
                android.view.ViewGroup.LayoutParams.WRAP_CONTENT);
        }
        dlg.show();
        View f = box.findViewWithTag("ep_opt_first");
        if (f != null) f.requestFocus();
    }

    // ---------- fontes: SO DUBLADO EM PORTUGUES ----------
    // O projetor nao tem decoder AC3/EAC3/DTS (so AAC/MP3/Opus/Vorbis/
    // FLAC): fonte 1080p comum tocava muda. Fonte com audio incompativel
    // vai pelo transcode do resolvedor (audio vira AAC); AAC toca direto.
    boolean cineIsDubbed(String t) {
        // Apenas dica de rotulo p/ priorizar candidatos a sonda. Quem
        // decide e o ffprobe (faixa por/pt-BR de verdade).
        String x = " " + t.toLowerCase(Locale.ROOT) + " ";
        String[] marks = {"dublado", "portuguese", "português", "portugues",
            "pt-br", "ptbr", "pt br", "🇧🇷", "áudio português",
            "audio portugues", "brazilian", "brasileiro"};
        for (String m : marks) if (x.contains(m)) return true;
        return false;
    }
    boolean cineDubbedOnlyOrigin(String origin) {
        String o = origin == null ? "" : origin.toLowerCase(Locale.ROOT);
        return o.equals("froststream") || o.equals("fastcine")
            || o.equals("brazuca") || o.contains("fenix");
    }
    boolean cineLabelSpanish(String t) {
        String x = t.toLowerCase(Locale.ROOT);
        String[] marks = {"latino", "mexican", "castellano", "español",
            "espanol", "spanish", "dual latino", "audio latino"};
        for (String m : marks) if (x.contains(m)) return true;
        return false;
    }
    void cineClassify(CineSource src) {
        String x = (src.name + " " + src.title).toLowerCase(Locale.ROOT);
        src.dubbed = cineIsDubbed(x);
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
            if (cineCodecCompatible("dts")) src.compatible = true; else src.incompatible = true;
        } else if (x.contains("eac3") || x.contains("ddp") || x.contains("dd+") || x.contains("dolby digital plus")) {
            src.codec = "EAC3";
            if (cineCodecCompatible("eac3")) src.compatible = true; else src.incompatible = true;
        } else if (x.contains("ac3") || x.contains("dd5") || x.contains("dd 5") || x.contains("5.1")) {
            src.codec = "AC3";
            if (cineCodecCompatible("ac3")) src.compatible = true; else src.incompatible = true;
        }
        src.score = cineScore(x, src);
    }
    int cineScore(String x, CineSource src) {
        int s = 0;
        if (cineLabelSpanish(x) && !cineIsDubbed(x)) s -= 500;
        if (src.dubbedOnly || cineDubbedOnlyOrigin(src.origin)) s += 80; // so dublados: caminho rapido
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
    String cineResolverBase() {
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
    String cineManifestBase(String manifest) {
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
                    String base = cineManifestBase(o[1]);
                    if (base.isEmpty()) continue;
                    JSONObject a = new JSONObject();
                    a.put("name", o[0]); a.put("base", base);
                    a.put("enabled", true); a.put("dubbedOnly", true);
                    out.put(a);
                }
                String extra = prefs.getString("extra_manifests", "");
                for (String part : extra.split("[,\\s]+")) {
                    String base = cineManifestBase(part);
                    if (base.isEmpty() || !base.startsWith("http")) continue;
                    String host;
                    try { host = new URL(base).getHost(); }
                    catch (Exception e) { host = "Addon extra"; }
                    JSONObject a = new JSONObject();
                    a.put("name", host); a.put("base", base);
                    a.put("enabled", true);
                    a.put("dubbedOnly", cineDubbedOnlyOrigin(host));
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
                        if (a != null && cineManifestBase(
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
        // FenixFlix pre-configurado (pedido dele 16/12): manifest
        // publico sem conta/link pessoal, conferido em 16/12/2026
        // (configurationRequired=false e stream PT-BR respondendo).
        // Entra uma vez; desativar/remover vale e nao volta. Se a
        // pessoa ja tiver um Fenix proprio, nao duplica.
        // FrostStream NAO entra: o manifest publico responde 403
        // "Acesso negado" e ele exige link pessoal com login --
        // embutir o link de alguem seria expor a conta da pessoa.
        if (!prefs.getBoolean("addons_defaults_v23", false)) {
            try {
                boolean have = false;
                for (int i = 0; i < out.length(); i++) {
                    JSONObject a = out.optJSONObject(i);
                    if (a == null) continue;
                    String nm = a.optString("name").toLowerCase(Locale.ROOT);
                    String bs = cineManifestBase(a.optString("base"))
                        .toLowerCase(Locale.ROOT);
                    if (nm.contains("fenix") || bs.contains("fenix")) have = true;
                }
                if (!have) {
                    JSONObject a = new JSONObject();
                    a.put("name", "FenixFlix");
                    a.put("base", "https://fenixflix.fenixhub.online");
                    a.put("enabled", true); a.put("dubbedOnly", true);
                    a.put("builtin", true);
                    out.put(a);
                }
                prefs.edit().putString("addons_v2", out.toString())
                    .putBoolean("addons_defaults_v23", true).apply();
            } catch (Exception ignored) {}
        }
        // Nika (anime dublado PT-BR) pre-configurado: manifest
        // publico sem conta, conferido em 16/12/2026 (Naruto T1E1
        // com fonte "Dublado - Audio: Portugues" respondendo).
        // So dublados; desativar/remover vale e nao volta.
        if (!prefs.getBoolean("addons_defaults_v24", false)) {
            try {
                boolean have = false;
                for (int i = 0; i < out.length(); i++) {
                    JSONObject a = out.optJSONObject(i);
                    if (a == null) continue;
                    String nm = a.optString("name").toLowerCase(Locale.ROOT);
                    String bs = cineManifestBase(a.optString("base"))
                        .toLowerCase(Locale.ROOT);
                    if (nm.equals("nika") || bs.contains("nika")) have = true;
                }
                if (!have) {
                    JSONObject a = new JSONObject();
                    a.put("name", "Nika (anime dublado)");
                    a.put("base", "https://b4b91c1c2864-nika.baby-beamup.club");
                    a.put("enabled", true); a.put("dubbedOnly", true);
                    a.put("builtin", true);
                    out.put(a);
                }
                prefs.edit().putString("addons_v2", out.toString())
                    .putBoolean("addons_defaults_v24", true).apply();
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
        final String base = cineManifestBase(manifestUrl);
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
                    info.put("logo", m.optString("logo"));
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
    List<JamAddon> cineAddons() {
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
            String base = cineManifestBase(o.optString("base"));
            if (base.isEmpty() || !seenBase.add(base)) continue;
            JamAddon a = new JamAddon();
            a.origin = o.optString("name", "Addon");
            a.base = base;
            a.dubbedOnly = o.optBoolean("dubbedOnly", false)
                || cineDubbedOnlyOrigin(a.origin);
            out.add(a);
        }
        return out;
    }
    // Headers de uma stream Stremio: behaviorHints.proxyHeaders
    // .request (padrao) + campo "headers" no topo (King Cine manda
    // os dois). Sem repassar Referer/UA, varios backends dao 403.
    java.util.Map<String,String> cineStreamHeaders(JSONObject st) {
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
    String cineEncodeUrl(String url) {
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
    // Fonte salva por titulo/episodio e perfil: ao continuar, a
    // mesma fonte toca primeiro na posicao salva; se ela nao
    // estiver mais na lista ou falhar, as outras entram sozinhas
    // (cineOnError avanca preservando a posicao).
    String cineSrcKey(Item it, int season, int episode) {
        String prof = taste == null ? "p1" : taste.profileId();
        return "jam_src_" + prof + "_" + nz(it == null ? "" : it.id)
            + "_" + season + "_" + episode;
    }
    void cineRememberSource(CineSource src) {
        if (cineItem == null || src == null || nz(src.url).isEmpty()) return;
        if ("archive".equals(cineItem.kind2)
                || nz(cineItem.kind2).startsWith("pluto-")) return;
        try {
            JSONObject o = new JSONObject();
            o.put("name", src.name); o.put("origin", src.origin);
            o.put("title", src.title); o.put("url", src.url);
            o.put("codec", src.codec); o.put("dubbed", src.dubbed);
            o.put("dubbedOnly", src.dubbedOnly);
            o.put("legendado", cineLegendado);
            if (src.headers != null && !src.headers.isEmpty()) {
                JSONObject h = new JSONObject();
                for (Map.Entry<String,String> e : src.headers.entrySet())
                    h.put(e.getKey(), e.getValue());
                o.put("headers", h);
            }
            prefs.edit().putString(
                cineSrcKey(cineItem, cineSeason, cineEpisode), o.toString()).apply();
        } catch (Exception ignored) {}
    }
    CineSource cineSavedSource(Item it, int season, int episode) {
        try {
            String raw = prefs.getString(cineSrcKey(it, season, episode), "");
            if (raw.isEmpty()) return null;
            JSONObject o = new JSONObject(raw);
            if (o.optBoolean("legendado") != cineLegendado) return null;
            CineSource src = new CineSource();
            src.name = o.optString("name"); src.origin = o.optString("origin");
            src.title = o.optString("title"); src.url = o.optString("url");
            src.codec = o.optString("codec");
            src.dubbed = o.optBoolean("dubbed");
            src.dubbedOnly = o.optBoolean("dubbedOnly");
            JSONObject h = o.optJSONObject("headers");
            if (h != null) {
                src.headers = new HashMap<>();
                java.util.Iterator<String> ks = h.keys();
                while (ks.hasNext()) { String k = ks.next();
                    src.headers.put(k, h.optString(k)); }
            }
            return src.url.isEmpty() ? null : src;
        } catch (Exception e) { return null; }
    }
    // Poe a fonte salva na frente da lista (casando por URL ou por
    // origem+nome quando o link foi renovado). Se ela sumiu da
    // lista e e um continuar, tenta o endereco salvo primeiro e
    // as outras ficam atras como reserva.
    List<CineSource> cinePreferSaved(List<CineSource> list, Item it,
            int season, int episode, long resumeMs, boolean pickSource) {
        CineSource saved = cineSavedSource(it, season, episode);
        if (saved == null) return list;
        int found = -1;
        for (int i = 0; i < list.size(); i++)
            if (list.get(i).url.equals(saved.url)) { found = i; break; }
        if (found < 0) for (int i = 0; i < list.size(); i++) {
            CineSource x = list.get(i);
            if (!saved.origin.isEmpty() && saved.origin.equals(x.origin)
                    && saved.name.equals(x.name)
                    && saved.title.equals(x.title)) { found = i; break; }
        }
        List<CineSource> out = new ArrayList<>(list);
        if (found >= 0) {
            CineSource x = out.remove(found);
            out.add(0, x);
            android.util.Log.i("LilHub", "lilcine continuar na mesma fonte: " + x.name);
        } else if (resumeMs > 0 && !pickSource) {
            out.add(0, saved);
            android.util.Log.i("LilHub",
                "lilcine fonte salva fora da lista, tentando ela primeiro: " + saved.name);
        }
        return out;
    }
    Runnable cineFastFinish;
    void cinePlay(final Item it, int season, int episode, long resumeMs, final boolean pickSource) {
        if (it != null && nz(it.kind2).startsWith("pluto-")) {
            plutoPlay(it, Math.max(1, season), Math.max(1, episode), resumeMs);
            return;
        }
        // Filme/serie usa o resolvedor (sonda/transcode): acorda o
        // PC em paralelo com a busca de fontes, sem travar nada.
        // WoL cancelado: nao acorda PC p/ filme
        cineItem = it; cineSeason = season; cineEpisode = episode;
        cinePendingSeek = resumeMs; cineTries = 0; cineSources = new ArrayList<>(); cineSourceIdx = -1;
        showLoading();
        if ("archive".equals(it.kind2)) { cineArchivePlay(it); return; }
        final String streamId = "series".equals(it.kind2) ? it.id + ":" + season + ":" + episode : it.id;
        final List<JamAddon> addons = cineAddons();
        final List<CineSource> all = Collections.synchronizedList(new ArrayList<CineSource>());
        // Addons + fontes alem dos addons (Archive/RD/Jellyfin/Plex/VOD/Pluto).
        final int[] remaining = {addons.size() + 6};
        final boolean[] finished = {false};
        final Runnable finish = new Runnable() { public void run() {
            synchronized (finished) { if (finished[0]) return; finished[0] = true; }
            List<CineSource> sorted; synchronized (all) { sorted = new ArrayList<>(all); }
            // dedupe por URL (mesma fonte repetida fazia o erro repetir)
            java.util.Set<String> seen = new java.util.HashSet<>();
            List<CineSource> dedup = new ArrayList<>();
            for (CineSource s2 : sorted) if (seen.add(s2.url)) dedup.add(s2);
            Collections.sort(dedup, new Comparator<CineSource>() {
                public int compare(CineSource a, CineSource b) { return b.score - a.score; }
            });
            int labeled = 0;
            for (CineSource s2 : dedup) if (s2.dubbed) labeled++;
            android.util.Log.i("LilHub", "lilcine fontes=" + dedup.size()
                + " rotuladasPT=" + labeled + " " + it.title);
            if (dedup.isEmpty()) {
                hideLoading(); toast("Nenhuma fonte respondeu para este título agora.");
                return;
            }
            if (cineLegendado) {
                // Legendado: audio original, fontes genericas separadas
                // das dubladas (addon so de dublados fica fora).
                List<CineSource> leg = new ArrayList<>();
                for (CineSource s2 : dedup) {
                    if (s2.dubbedOnly || s2.dubbed) continue;
                    if (cineLabelSpanish((s2.name + " " + s2.title)
                            .toLowerCase(Locale.ROOT))) continue;
                    leg.add(s2);
                }
                if (leg.isEmpty())
                    for (CineSource s2 : dedup) if (!s2.dubbedOnly) leg.add(s2);
                if (leg.isEmpty()) { hideLoading(); toast("Nenhuma fonte legendada para este título agora."); return; }
                leg = cinePreferSaved(leg, it, season, episode, resumeMs, pickSource);
                cineCands = leg; cineSources = leg; cineTotalFound = dedup.size();
                android.util.Log.i("LilHub", "lilcine legendado fontes=" + leg.size());
                if (pickSource) cineSourcePicker(); else cineStartSource(0);
                return;
            }
            if (true) {
                // Sem PC (celular E projetor, v1.9.8): nada de sonda/
                // transcode no caminho. Addons so de dublados primeiro,
                // depois rotuladas PT-BR (espanhol fora); a trava de
                // idioma do player confere a faixa real e pula se nao
                // for portugues. AC3/EAC3/DTS decodifica por software.
                List<CineSource> phoneList = new ArrayList<>();
                for (CineSource s2 : dedup) {
                    if (!s2.dubbedOnly) continue;
                    if (cineLabelSpanish((s2.name + " " + s2.title)
                            .toLowerCase(Locale.ROOT))) continue;
                    phoneList.add(s2);
                }
                for (CineSource s2 : dedup) {
                    if (s2.dubbedOnly || !s2.dubbed) continue;
                    String low = (s2.name + " " + s2.title).toLowerCase(Locale.ROOT);
                    if (cineLabelSpanish(low)) continue;
                    phoneList.add(s2);
                }
                cineTotalFound = dedup.size();
                cineCands = phoneList;
                android.util.Log.i("LilHub", "lilcine celular semPC fontes="
                    + phoneList.size() + " de " + dedup.size());
                phoneList = cinePreferSaved(phoneList, it, season, episode,
                    resumeMs, pickSource);
                if (phoneList.isEmpty()) { cineNoDubbed(it); return; }
                cineSources = phoneList;
                if (pickSource) cineSourcePicker(); else cineStartSource(0);
                return;
            }
            cineNoDubbed(it); return;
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
                    CineSource src = new CineSource();
                    src.origin = addon.origin;
                    src.name = addon.origin + " · " + name;
                    src.title = title;
                    src.url = cineEncodeUrl(st.optString("url"));
                    src.headers = cineStreamHeaders(st);
                    if (src.headers != null && !src.headers.isEmpty())
                        android.util.Log.i("LilHub", "lilcine headers origem="
                            + addon.origin + " nomes=" + src.headers.keySet());
                    cineClassify(src);
                    // FrostStream/FastCine/Brazuca: catalogos PT, mas o
                    // rotulo NAO prova idioma. So prioriza na sonda.
                    if (addon.dubbedOnly || cineDubbedOnlyOrigin(addon.origin)) {
                        src.dubbed = true; src.dubbedOnly = true;
                    }
                    all.add(src); found++;
                }
                android.util.Log.i("LilHub", "lilcine addon " + addon.origin
                    + " fontes=" + found + " ms=" + (System.currentTimeMillis() - t0)
                    + (o == null ? " ERRO/timeout" : ""));
                if (o == null && addon.origin.equals("FrostStream"))
                    android.util.Log.i("LilHub", "FrostStream nao respondeu (conferir link em Ajustes)");
                // Caminho rapido de verdade: addon so de dublados (ou
                // King/Kydra com fonte dublada) ja respondeu -> nao
                // espera addon lento (deadline era 9s). Carencia
                // curta p/ os outros rapidos entrarem na lista.
                String orgLow = addon.origin.toLowerCase(Locale.ROOT);
                if (!pickSource && found > 0
                        && (addon.dubbedOnly || cineDubbedOnlyOrigin(addon.origin)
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
        cineFastFinish = new Runnable() { public void run() {
            if (!pickSource) ui.postDelayed(finish, 1500);
        }};
        cineExtraArchive(it, season, episode, all, extraDone);
        cineExtraRd(it, season, episode, all, extraDone);
        cineExtraJellyfin(it, season, episode, all, extraDone);
        cineExtraPlex(it, season, episode, all, extraDone);
        cineExtraVod(it, season, episode, all, extraDone);
        cineExtraPluto(it, season, episode, all, extraDone);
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
    String cineNorm(String t) {
        String x = java.text.Normalizer.normalize(nz(t),
            java.text.Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return x.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim();
    }
    boolean cineTitleMatch(String candidate, String title) {
        String c = " " + cineNorm(candidate) + " ";
        int hit = 0, total = 0;
        for (String w : cineNorm(title).split(" ")) {
            if (w.length() < 3) continue;
            total++;
            if (c.contains(" " + w + " ") || c.contains(" " + w)) hit++;
        }
        return total > 0 && hit >= Math.max(1, (total * 2 + 2) / 3);
    }
    CineSource cineExtraSource(String origin, String name, String title, String url) {
        CineSource src = new CineSource();
        src.origin = origin; src.name = origin + " · " + name;
        src.title = title; src.url = url;
        cineClassify(src);
        src.score += 45; // fonte direta conhecida, sem addon no meio
        return src;
    }
    void cineExtraArchive(final Item it, final int season, final int episode,
                         final List<CineSource> all, final Runnable done) {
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
                            || !cineTitleMatch(dtitle + " " + ident, it.title)) continue;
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
                    CineSource src = cineExtraSource("Archive.org", dtitle,
                        best + (lang.contains("por") ? " dublado portugues" : ""),
                        "https://archive.org/download/" + ident + "/"
                            + enc(best).replace("+", "%20"));
                    if (lang.contains("por") || cineIsDubbed(low)) src.dubbed = true;
                    all.add(src); added++;
                }
                android.util.Log.i("LilHub", "lilcine archive fontes=" + added);
            } catch (Exception e) {
                android.util.Log.i("LilHub", "lilcine archive falhou " + e.getMessage());
            }
            ui.post(done);
        }});
    }
    void cineExtraRd(final Item it, final int season, final int episode,
                    final List<CineSource> all, final Runnable done) {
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
                    if (link.isEmpty() || !cineTitleMatch(fn, it.title)) continue;
                    if (!epPat.isEmpty() && !fn.toLowerCase(Locale.ROOT).contains(epPat)) continue;
                    all.add(cineExtraSource("Meu Real-Debrid", fn, fn, link));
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
                        if (!cineTitleMatch(fn, it.title)) continue;
                        JSONArray links = t.optJSONArray("links");
                        if (links == null || links.length() == 0) continue;
                        JSONObject un = new JSONObject(httpReq(
                            "https://api.real-debrid.com/rest/1.0/unrestrict/link",
                            "POST", h, "link=" + enc(links.optString(0))));
                        String link = un.optString("download");
                        if (link.isEmpty()) continue;
                        all.add(cineExtraSource("Meu Real-Debrid",
                            un.optString("filename", fn), fn, link));
                        added++;
                    }
                }
            } catch (Exception e) {
                android.util.Log.i("LilHub", "lilcine RD biblioteca falhou " + e.getMessage());
            }
            android.util.Log.i("LilHub", "lilcine RD biblioteca fontes=" + added);
            ui.post(done);
        }});
    }
    void cineExtraJellyfin(final Item it, final int season, final int episode,
                          final List<CineSource> all, final Runnable done) {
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
                    if (!cineTitleMatch(m.optString("Name") + " "
                            + m.optString("SeriesName"), it.title)) continue;
                    CineSource src = cineExtraSource("Jellyfin",
                        m.optString("Name", it.title), it.title,
                        base + "/Videos/" + m.optString("Id")
                            + "/stream?static=true&api_key=" + enc(key));
                    src.dubbed = true; // biblioteca do usuario: faixa PT preferida no player
                    all.add(src); added++;
                }
                android.util.Log.i("LilHub", "lilcine jellyfin fontes=" + added);
                done.run();
            }});
    }
    void cineExtraPlex(final Item it, final int season, final int episode,
                      final List<CineSource> all, final Runnable done) {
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
                    if (!cineTitleMatch(m.optString("title") + " "
                            + m.optString("grandparentTitle"), it.title)) continue;
                    JSONArray media = m.optJSONArray("Media");
                    if (media == null || media.length() == 0) continue;
                    JSONArray parts = media.optJSONObject(0) == null ? null
                        : media.optJSONObject(0).optJSONArray("Part");
                    if (parts == null || parts.length() == 0) continue;
                    String key = parts.optJSONObject(0) == null ? ""
                        : parts.optJSONObject(0).optString("key");
                    if (key.isEmpty()) continue;
                    CineSource src = cineExtraSource("Plex",
                        m.optString("title", it.title), it.title,
                        base + key + "?X-Plex-Token=" + enc(token));
                    src.dubbed = true;
                    all.add(src); added++;
                }
            } catch (Exception e) {
                android.util.Log.i("LilHub", "lilcine plex falhou " + e.getMessage());
            }
            android.util.Log.i("LilHub", "lilcine plex fontes=" + added);
            ui.post(done);
        }});
    }
    void cineExtraVod(final Item it, final int season, final int episode,
                     final List<CineSource> all, final Runnable done) {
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
                    if (url.isEmpty() || !cineTitleMatch(name, it.title)) continue;
                    if (!epPat.isEmpty() && !name.toLowerCase(Locale.ROOT).contains(epPat)) continue;
                    all.add(cineExtraSource("Minha lista VOD", name, name, url));
                    added++;
                }
            } catch (Exception e) {
                android.util.Log.i("LilHub", "lilcine VOD falhou " + e.getMessage());
            }
            android.util.Log.i("LilHub", "lilcine VOD fontes=" + added);
            ui.post(done);
        }});
    }
    // Verificacao REAL de idioma: sonda em paralelo (lotes de 6) as
    // melhores candidatas e so aceita faixa PT-BR confirmada por
    // ffprobe. Rotulo "dublado/dual" ja tocou espanhol: nao vale.
    void cineVerifyDubbed(List<CineSource> sorted, final boolean pickSource) {
        // Sondagem ampla e diversa: rotuladas PT primeiro, alternando
        // origens (Torrentio/FrostStream/FastCine/Brazuca/HdHub/extras)
        // p/ nenhuma origem monopolizar; depois as demais. Ate 60
        // candidatas — antes eram 24 e o auto parava no 1o lote, o que
        // deixava a lista de fontes com 1 item so.
        cineTotalFound = sorted.size();
        List<CineSource> cands = new ArrayList<>();
        cineAddDiverse(cands, sorted, true, 36);
        cineAddDiverse(cands, sorted, false, 60);
        cineCands = cands;
        android.util.Log.i("LilHub", "lilcine candidatasSonda=" + cands.size()
            + " de " + cineTotalFound + " fontes");
        // CAMINHO RAPIDO: addon so de dublados (FrostStream/Fenix/
        // FastCine/Brazuca) aparece e toca JA, sem probe bloqueante.
        // A trava de idioma continua no player: faixa selecionada em
        // idioma conhecido != PT pula pra proxima. Genericas sondam
        // em segundo plano p/ virar fallback/lista completa.
        List<CineSource> fast = cineVerifiedList();
        boolean hasTrusted = false;
        for (CineSource s2 : fast) if (s2.dubbedOnly) { hasTrusted = true; break; }
        if (hasTrusted) {
            cineSources = fast;
            android.util.Log.i("LilHub", "lilcine caminhoRapido fontes=" + fast.size()
                + " " + cineProbeSummary());
            if (pickSource) cineSourcePicker(); else cineStartSource(0);
            cineProbeBackground();
            return;
        }
        cineVerifyBatch(cands, 0, pickSource, new ArrayList<CineSource>());
    }
    void cineAddDiverse(List<CineSource> cands, List<CineSource> sorted,
                       boolean dubbedOnly, int cap) {
        java.util.Map<String, List<CineSource>> byOrigin = new java.util.LinkedHashMap<>();
        for (CineSource s2 : sorted) {
            if (s2.dubbed != dubbedOnly || cands.contains(s2)) continue;
            List<CineSource> l = byOrigin.get(s2.origin);
            if (l == null) { l = new ArrayList<>(); byOrigin.put(s2.origin, l); }
            l.add(s2);
        }
        boolean added = true;
        while (added && cands.size() < cap) {
            added = false;
            for (List<CineSource> l : byOrigin.values()) {
                if (!l.isEmpty() && cands.size() < cap) {
                    cands.add(l.remove(0)); added = true;
                }
            }
        }
    }
    List<CineSource> cineVerifiedList() {
        List<CineSource> v = new ArrayList<>();
        for (CineSource s2 : cineCands) if (s2.verified || s2.dubbedOnly) v.add(s2);
        Collections.sort(v, new Comparator<CineSource>() {
            public int compare(CineSource a, CineSource b) { return b.score - a.score; }
        });
        return v;
    }
    String cineProbeSummary() {
        int probed = 0, verified = 0, rejected = 0, failed = 0, trusted = 0;
        for (CineSource s2 : cineCands) {
            if (s2.probed) probed++;
            if (s2.verified) verified++;
            else if (s2.dubbedOnly) trusted++;
            else if (s2.probeFailed) failed++;
            else if (s2.rejected) rejected++;
        }
        int unprobed = 0;
        for (CineSource s2 : cineCands) if (!s2.probed && !s2.dubbedOnly) unprobed++;
        StringBuilder b = new StringBuilder();
        b.append(verified).append(verified == 1 ? " fonte PT-BR verificada" : " fontes PT-BR verificadas");
        if (trusted > 0) b.append("  ·  ").append(trusted)
            .append(trusted == 1 ? " dublada (addon só de dublados)" : " dubladas (addons só de dublados)");
        b.append("  ·  ").append(probed).append(" sondadas de ")
         .append(cineTotalFound).append(" encontradas");
        if (rejected > 0) b.append("  ·  ").append(rejected).append(" sem PT-BR (rejeitadas)");
        if (failed > 0) b.append("  ·  ").append(failed).append(" não responderam");
        if (unprobed > 0) b.append("  ·  ").append(unprobed).append(" ainda não sondadas");
        return b.toString();
    }
    // Abre a lista sondando o restante das candidatas (o auto toca no
    // 1o lote p/ ser rapido; a lista nao pode ficar com 1 fonte so).
    void cineExpandPicker() {
        if (cineLegendado) { cineSourcePicker(); return; }
        if (cineResolverBase().isEmpty()) { cineSourcePicker(); return; }
        List<CineSource> verified = cineVerifiedList();
        boolean hasTrusted = false;
        for (CineSource s2 : verified) if (s2.dubbedOnly) { hasTrusted = true; break; }
        if (hasTrusted) {
            cineSources = verified;
            cineSourcePicker();
            cineProbeBackground();
            return;
        }
        boolean pending = false;
        for (CineSource s2 : cineCands) if (!s2.probed && !s2.dubbedOnly) { pending = true; break; }
        if (!pending || verified.size() >= 12) {
            cineSources = verified;
            android.util.Log.i("LilHub", "lilcine listaFontes " + cineProbeSummary());
            cineSourcePicker();
            return;
        }
        showLoading();
        cineVerifyBatch(cineCands, 0, true, new ArrayList<CineSource>());
    }
    void cineVerifyBatch(final List<CineSource> cands, final int from,
                        final boolean pickSource, final List<CineSource> verifiedIn) {
        final List<CineSource> verified = cineVerifiedList();
        if (from >= cands.size()) { cineVerifiedDone(verified, pickSource); return; }
        final List<CineSource> batch = new ArrayList<>();
        int next = from;
        while (next < cands.size() && batch.size() < 12) {
            CineSource s2 = cands.get(next++);
            if (!s2.probed && !s2.dubbedOnly) batch.add(s2);
        }
        final int nextFrom = next;
        if (batch.isEmpty()) { cineVerifyBatch(cands, nextFrom, pickSource, verified); return; }
        final int[] left = {batch.size()};
        for (final CineSource src : batch) {
            cineProbe(src, new Cb<Boolean>() { public void ok(Boolean hasPt) {
                synchronized (left) {
                    if (src.verified && !verified.contains(src)) verified.add(src);
                    if (--left[0] > 0) return;
                }
                Collections.sort(verified, new Comparator<CineSource>() {
                    public int compare(CineSource a, CineSource b) { return b.score - a.score; }
                });
                // Auto: primeiro lote com verificada ja toca. Picker:
                // sonda mais p/ encher a lista (ate 12 verificadas).
                List<CineSource> v2 = cineVerifiedList();
                if (!v2.isEmpty() && (!pickSource || v2.size() >= 12))
                    cineVerifiedDone(v2, pickSource);
                else cineVerifyBatch(cands, nextFrom, pickSource, v2);
            }});
        }
    }
    boolean cineBgProbing = false;
    void cineProbeBackground() {
        if (cineBgProbing || cineResolverBase().isEmpty()) return;
        cineBgProbing = true;
        cineBgBatch(0);
    }
    void cineBgBatch(final int from) {
        final List<CineSource> batch = new ArrayList<>();
        int next = from;
        while (next < cineCands.size() && batch.size() < 12) {
            CineSource s2 = cineCands.get(next++);
            if (!s2.probed && !s2.dubbedOnly) batch.add(s2);
        }
        final int nextFrom = next;
        if (batch.isEmpty()) {
            cineBgProbing = false;
            // Acrescenta verificadas novas sem mexer no indice tocando.
            for (CineSource s2 : cineVerifiedList())
                if (!cineSources.contains(s2)) cineSources.add(s2);
            android.util.Log.i("LilHub", "lilcine sondaFundo fim " + cineProbeSummary());
            if ("cineSources".equals(overlayKind)) cineSourcePicker();
            return;
        }
        final int[] left = {batch.size()};
        for (final CineSource src : batch) {
            cineProbe(src, new Cb<Boolean>() { public void ok(Boolean hasPt) {
                synchronized (left) { if (--left[0] > 0) return; }
                cineBgBatch(nextFrom);
            }});
        }
    }
    void cineVerifiedDone(List<CineSource> verified, boolean pickSource) {
        android.util.Log.i("LilHub", "lilcine verificadasPTBR=" + verified.size() + " " + cineProbeSummary());
        if (verified.isEmpty()) { cineNoDubbed(cineItem); return; }
        cineSources = verified;
        if (pickSource) cineSourcePicker(); else cineStartSource(0);
    }
    // Sonda faixas via resolvedor; so verifica PT-BR de verdade:
    // lang por/pt/pt-BR/pob ou titulo portugues/brazil/brasil.
    // "dublado" no titulo da faixa NAO prova (faixa espanhola vinha
    // assim). Espanhol (spa/es/latino/mexicano) e rejeitado.
    void cineProbe(final CineSource src, final Cb<Boolean> cb) {
        CineSource hit = cineProbeCache.get(src.url);
        if (hit != null) {
            src.verified = hit.verified; src.rejected = hit.rejected;
            src.probeFailed = hit.probeFailed; src.probed = true;
            src.audioStream = hit.audioStream; src.origAudioStream = hit.origAudioStream; src.codec = hit.codec;
            src.vcodec = hit.vcodec; src.durMs = hit.durMs; src.langs = hit.langs;
            src.compatible = hit.compatible; src.incompatible = hit.incompatible;
            src.audioTracks = hit.audioTracks;
            cb.ok(src.verified); return;
        }
        String base = cineResolverBase();
        if (base.isEmpty()) { src.probeFailed = true; cb.ok(false); return; }
        getJson(base + "/probe?url=" + enc(src.url) + cineHeadersParam(src), new Cb<JSONObject>() {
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
                    android.util.Log.i("LilHub", "lilcine probe FALHOU origem=" + src.origin
                        + " host=" + host + " porta=" + port + " ext=" + ext
                        + " erro=" + (o == null ? "sem resposta" : o.optString("error")));
                    cineProbeCache.put(src.url, src);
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
                        src.compatible = cineCodecCompatible(src.codec);
                        src.incompatible = !src.compatible;
                    }
                }
                src.langs = langs.toString();
                src.verified = hasPt;
                src.rejected = !hasPt;
                android.util.Log.i("LilHub", "lilcine probe origem=" + src.origin
                    + " ptBR=" + hasPt + " idiomas=[" + src.langs + "] codec="
                    + src.codec + " faixa=" + src.audioStream);
                cineProbeCache.put(src.url, src);
                cb.ok(hasPt);
            }
        });
    }
    String cineHeadersParam(CineSource src) {
        if (src.headers == null || src.headers.isEmpty()) return "";
        try {
            JSONObject o = new JSONObject();
            for (java.util.Map.Entry<String,String> e : src.headers.entrySet())
                o.put(e.getKey(), e.getValue());
            return "&headers=" + enc(o.toString());
        } catch (Exception e) { return ""; }
    }
    boolean cineCodecCompatible(String codec) {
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
            android.util.Log.i("LilHub", "codecs audio aparelho: " + deviceAudioMimes);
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
            android.util.Log.i("LilHub", "decoder FFmpeg software disponivel=" + ok);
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
    void cineNoDubbed(final Item it) {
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
            closeOverlay(); if (cineItem != null) showJamDetail(cineItem);
        }});
        actions.addView(back);
        TextView home = tv("Lil Cine", 16, TXT, true);
        pad(home, 28, 14, 28, 14); focusable(home, CARD2, 8);
        home.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
            closeOverlay(); showLilCine();
        }});
        actions.addView(home, lpM(-2, -2, 14, 0, 0, 0));
        modal.addView(actions);
        FrameLayout.LayoutParams mp = new FrameLayout.LayoutParams(PHONE ? -1 : s(1050), -2);
        if (PHONE) mp.setMargins(s(28), 0, s(28), 0);
        mp.gravity = Gravity.CENTER;
        fr.addView(modal, mp);
        overlayKind = "cineNoDub";
        showOverlay(fr);
        back.requestFocus();
    }
    void cineNoSource(final Item it) {
        FrameLayout fr = new FrameLayout(this);
        fr.setBackgroundColor(0xCC000000);
        LinearLayout modal = col();
        modal.setBackground(round(0xFF181818, 16));
        pad(modal, 44, 36, 44, 36);
        modal.addView(tv("Falta configurar a fonte", 30, TXT, true));
        modal.addView(tv("Para assistir filmes e séries, o Lil Cine usa a sua conta Real-Debrid " +
            "(igual ao Stremio/Nuvio): cole o seu token em Ajustes → Contas e fontes. " +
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
        overlayKind = "cineNoSource";
        showOverlay(fr);
        go.requestFocus();
    }
    void cineSourcePicker() {
        hideLoading();
        FrameLayout fr = new FrameLayout(this);
        fr.setBackgroundColor(0xF2000000);
        LinearLayout modal = col();
        modal.setBackground(round(0xFF181818, 16));
        pad(modal, 40, 32, 40, 32);
        modal.addView(tv(cineLegendado ? "Fontes legendadas (áudio original + legenda PT)" : "Fontes em português brasileiro verificado", 28, TXT, true));
        modal.addView(tv(cineItem == null ? "" : cineItem.title +
            ("series".equals(cineItem.kind2) ? "  ·  T" + cineSeason + ":E" + cineEpisode : "") +
            "  ·  idioma conferido faixa a faixa  ·  [RD+] = já em cache", 15, MUT, false), lpM(-2, -2, 0, 8, 0, 4));
        modal.addView(tv(cineLegendado
            ? cineSources.size() + " fontes com áudio original · legenda PT ligada ao tocar"
            : cineProbeSummary() +
            (cineSources.size() == 1 ? "  ·  só 1 fonte dublada para este título nas fontes sondadas" : ""),
            15, 0xFF9BE29B, false), lpM(-2, -2, 0, 0, 0, 18));
        LinearLayout list = col();
        int n = Math.min(15, cineSources.size());
        View first = null;
        for (int i = 0; i < n; i++) {
            final int idx = i;
            CineSource src = cineSources.get(i);
            LinearLayout r = col();
            pad(r, 20, 12, 20, 12);
            focusable(r, 0xFF1F1F1F, 12);
            String badge = src.compatible ? "  ·  áudio " + src.codec + " (direto)"
                : src.incompatible ? "  ·  áudio " + src.codec
                    + " (sem decoder)"
                : "  ·  áudio a confirmar";
            r.addView(tv((i == 0 ? "★ " : "") + (cineLegendado
                ? "💬 Legendado  ·  " : src.verified
                ? "🇧🇷 PT-BR verificado  ·  " : "🇧🇷 Dublado  ·  ") + src.name + badge, 16, TXT, true));
            TextView d = tv(src.title.replace("\n", "  ·  "), 13, MUT, false);
            d.setMaxLines(2); d.setEllipsize(android.text.TextUtils.TruncateAt.END);
            r.addView(d, lpM(-1, -2, 0, 4, 0, 0));
            r.setLayoutParams(lpM(-1, -2, 0, 5, 0, 5));
            r.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { cineTries = 0; cineStartSource(idx); } });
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
        overlayKind = "cineSources";
        showOverlay(fr);
        if (first != null) first.requestFocus();
    }
    void cineArchivePlay(final Item it) {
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
                CineSource src = new CineSource();
                src.name = "Archive.org";
                src.title = best;
                src.url = "https://archive.org/download/" + it.id + "/" + enc(best).replace("+", "%20");
                cineSources = new ArrayList<>(); cineSources.add(src);
                cineStartSource(0);
            }
        });
    }
    void cineJellyfinButton(final Item it, final LinearLayout actions) {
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
            TextView jb = tv("▶  Jellyfin (minha biblioteca)", PHONE ? 15 : 16, TXT, true);
            jb.setSingleLine(true);
            pad(jb, 30, 13, 30, 13);
            jb.setBackground(roundStroke(0x330EA5A4, 40, 0x550EA5A4, 2));
            focusable(jb, 0xFF0B4F6C, 40);
            jb.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
                cineItem = it; cineSeason = Math.max(1, it.seasonHint); cineEpisode = Math.max(1, it.episodeHint);
                cinePendingSeek = cineSavedPos(it, cineSeason, cineEpisode); cineTries = 0;
                CineSource src = new CineSource();
                src.name = "Jellyfin";
                src.title = it.title;
                src.url = base + "/Videos/" + jellyId + "/stream?static=true&api_key=" + enc(key);
                cineSources = new ArrayList<>(); cineSources.add(src);
                cineStartSource(0);
            }});
            actions.addView(jb, lpM(-2, -2, 0, 0, 14, 0));
        }});
    }

    // ---------- player de vídeo ----------
    long cineEffectivePos() {
        if (cineExternalPosOverride >= 0) return cineExternalPosOverride;
        return cineTranscoded ? cinePosOffset + Math.max(0, player.getCurrentPosition())
                             : Math.max(0, player.getCurrentPosition());
    }
    long cineEffectiveDur() {
        long d = player.getDuration();
        if (cineTranscoded && cineDurOverride > 0) return cineDurOverride;
        return d > 0 ? d : cineDurOverride;
    }
    // HUD central do player (seek/brilho/volume), some sozinho.
    void cineHudShow(String txt) {
        if (cineHud == null) return;
        cineHud.setText(txt);
        cineHud.setVisibility(View.VISIBLE);
        ui.removeCallbacks(cineHudHide);
        ui.postDelayed(cineHudHide, 1000);
    }
    String cineDeltaLabel(long deltaMs) {
        long a = Math.abs(deltaMs) / 1000;
        String t = a >= 60 ? (a / 60) + "min" + (a % 60 > 0 ? " " + (a % 60) + "s" : "")
                           : a + "s";
        return (deltaMs < 0 ? "-" : "+") + t;
    }
    void cineSeekPreview(long targetMs, long deltaMs) {
        long dur = cineEffectiveDur();
        if (dur > 0) targetMs = Math.max(0, Math.min(targetMs, dur - 1000));
        else targetMs = Math.max(0, targetMs);
        cineSeekTarget = targetMs;
        if (cineSeek != null && dur > 0) {
            cineSeek.setMax((int) (dur / 1000));
            cineSeek.setProgress((int) (targetMs / 1000));
        }
        if (cineTimePos != null) cineTimePos.setText(fmtTime(targetMs));
        if (cineCtrlTime != null)
            cineCtrlTime.setText("Ir para " + fmtTime(targetMs) + "  /  "
                + fmtTime(Math.max(dur, 0)));
        cineHudShow(cineDeltaLabel(deltaMs) + "   " + fmtTime(targetMs)
            + " / " + fmtTime(Math.max(dur, 0)));
        ui.removeCallbacks(cineSeekCommit);
        ui.postDelayed(cineSeekCommit, 850);
    }
    // Seek fino: toque = 10s. Segurando, o alvo acelera DEVAGAR
    // com o tempo de segurar (10s -> ~19s em 1s -> ~30s em 2s ->
    // ~43s em 3s -> ~75s em 5s). A formula antiga era quadratica
    // agressiva (10+8t+10t^2): ~6min em 5,5s segurando, era o
    // salto de 7:36 -> 13:30 -> 19:23 do video dele. Commit ao
    // soltar (onKeyUp/touch) ou 850ms depois do ultimo evento.
    void cineSeekNudge(int dir, int repeatCount) {
        if (cineLocked) return;
        long now = System.currentTimeMillis();
        if (repeatCount == 0 || dir != cineSeekHoldDir || !cineSeekHolding) {
            cineSeekHolding = true; cineSeekHoldDir = dir;
            cineSeekHoldStart = now;
            cineSeekBasePos = cineSeekTarget >= 0 ? cineSeekTarget : cineEffectivePos();
            cineSeekPreview(cineSeekBasePos + dir * 10000, dir * 10000);
            return;
        }
        double t = (now - cineSeekHoldStart) / 1000.0;
        long delta = Math.round((10 + 8 * t + t * t) * 1000);
        cineSeekPreview(cineSeekBasePos + dir * delta, dir * delta);
    }
    void cineSeekRelease() {
        if (!cineSeekHolding) return;
        cineSeekHolding = false;
        ui.removeCallbacks(cineSeekCommit);
        cineSeekCommit.run();
    }
    // Segurar nos botoes -10s/+10s repete e acelera igual a barra.
    View cineAttachHoldSeek(final View btn, final int dir) {
        btn.setOnTouchListener(new View.OnTouchListener() {
            int reps = 0;
            final Runnable rep = new Runnable() { public void run() {
                cineSeekNudge(dir, ++reps);
                ui.postDelayed(this, 300);
            }};
            public boolean onTouch(View v, android.view.MotionEvent e) {
                if (e.getAction() == android.view.MotionEvent.ACTION_DOWN) {
                    reps = 0; cineSeekNudge(dir, 0); cineShowControls();
                    ui.postDelayed(rep, 500);
                    return true;
                }
                if (e.getAction() == android.view.MotionEvent.ACTION_UP
                        || e.getAction() == android.view.MotionEvent.ACTION_CANCEL) {
                    ui.removeCallbacks(rep);
                    cineSeekRelease();
                    return true;
                }
                return false;
            }
        });
        return btn;
    }
    // Toque/arrasto na barra: toque = passo de 10s pro lado tocado
    // (nao pula pra posicao tocada); arrasto = scrub relativo fino
    // (largura inteira = no maximo 2min; antes 10min, arrastar
    // meia tela saltava ~5min), com HUD do alvo.
    void cineAttachSeekTouch() {
        if (cineSeek == null) return;
        cineSeek.setOnTouchListener(new View.OnTouchListener() {
            float downX = 0; long base = 0; boolean moved = false;
            public boolean onTouch(View v, android.view.MotionEvent e) {
                if (cineLocked) return true;
                long dur = cineEffectiveDur();
                switch (e.getAction()) {
                    case android.view.MotionEvent.ACTION_DOWN:
                        downX = e.getX(); moved = false;
                        base = cineSeekTarget >= 0 ? cineSeekTarget : cineEffectivePos();
                        v.getParent().requestDisallowInterceptTouchEvent(true);
                        cineShowControls();
                        return true;
                    case android.view.MotionEvent.ACTION_MOVE: {
                        float dx = e.getX() - downX;
                        if (Math.abs(dx) > s(14)) moved = true;
                        if (moved && v.getWidth() > 0 && dur > 0) {
                            long span = Math.min(dur / 10, 120000);
                            long delta = Math.round(dx / v.getWidth() * span);
                            cineSeekPreview(base + delta, delta);
                        }
                        return true;
                    }
                    case android.view.MotionEvent.ACTION_UP:
                    case android.view.MotionEvent.ACTION_CANCEL:
                        if (!moved && dur > 0 && v.getWidth() > 0) {
                            float thumbX = v.getPaddingLeft()
                                + (v.getWidth() - v.getPaddingLeft() - v.getPaddingRight())
                                * (cineEffectivePos() / (float) dur);
                            int dir = e.getX() < thumbX ? -1 : 1;
                            cineSeekPreview(base + dir * 10000, dir * 10000);
                        }
                        ui.removeCallbacks(cineSeekCommit);
                        cineSeekCommit.run();
                        cineShowControls();
                        return true;
                }
                return false;
            }
        });
    }
    void cineSetLocked(boolean lock) {
        cineLocked = lock;
        if (lock) {
            ui.removeCallbacks(cineHideCtrl);
            if (cineControls != null) cineControls.setVisibility(View.INVISIBLE);
            if (cineTopBar != null) cineTopBar.setVisibility(View.INVISIBLE);
            if (cineLockBtn != null) {
                cineLockBtn.setText("🔒");
                cineLockBtn.setVisibility(View.VISIBLE);
                cineLockBtn.requestFocus();
            }
            cineHudShow("🔒  Tela travada");
        } else {
            if (cineLockBtn != null) cineLockBtn.setText("🔓");
            cineHudShow("🔓  Tela destravada");
            cineShowControls();
        }
    }
    String cineAspectLabel() {
        switch (cineAspect) {
            case 1: return "Preencher (zoom)";
            case 2: return "Esticar";
            case 3: return "16:9";
            case 4: return "4:3";
            case 5: return "21:9";
            case 6: return "1:1";
            default: return "Ajustar";
        }
    }
    // Aplica a proporcao escolhida numa surface dentro da raiz:
    // Ajustar (inteiro), Preencher (corta), Esticar (tela toda) ou
    // proporcao forcada 16:9/4:3/21:9/1:1 com tarjas.
    void applyAspectTo(final android.view.SurfaceView surf, final View rootV) {
        if (surf == null || rootV == null) return;
        ui.post(new Runnable() { public void run() {
            int pw = rootV.getWidth(), ph = rootV.getHeight();
            if (pw <= 0 || ph <= 0) return;
            float target = 0;
            if (cineAspect == 3) target = 16f / 9f;
            else if (cineAspect == 4) target = 4f / 3f;
            else if (cineAspect == 5) target = 21f / 9f;
            else if (cineAspect == 6) target = 1f;
            else if (cineAspect != 2) {
                try {
                    androidx.media3.common.VideoSize vs = player.getVideoSize();
                    if (vs.width > 0 && vs.height > 0)
                        target = vs.width / (float) vs.height;
                } catch (Exception ignored) {}
            }
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-1, -1);
            lp.gravity = Gravity.CENTER;
            if (target > 0) {
                float pa = pw / (float) ph;
                if (cineAspect == 1) { // preencher: cobre, corta bordas
                    if (target > pa) { lp.height = ph; lp.width = Math.round(ph * target); }
                    else { lp.width = pw; lp.height = Math.round(pw / target); }
                } else { // ajustar / forcada: inteiro, com tarjas
                    if (target > pa) { lp.width = pw; lp.height = Math.round(pw / target); }
                    else { lp.height = ph; lp.width = Math.round(ph * target); }
                }
            }
            surf.setLayoutParams(lp);
        }});
    }
    android.view.SurfaceView tvSurface; View tvPlayerRoot;
    void tvApplyAspect() { applyAspectTo(tvSurface, tvPlayerRoot); }
    void cycleAspect() {
        cineAspect = (cineAspect + 1) % 7;
        prefs.edit().putInt("jam_aspect", cineAspect).apply();
        cineApplyAspect(); tvApplyAspect();
    }
    void cineApplyAspect() { applyAspectTo(cineSurface, cinePlayerRoot); }
    void cineCycleAspect() {
        cycleAspect();
        cineHudShow("▭  " + cineAspectLabel());
    }
    void cineEnterPip() {
        if (!PHONE || android.os.Build.VERSION.SDK_INT < 26) {
            toast("PiP só no celular."); return;
        }
        try {
            int vw = 16, vh = 9;
            androidx.media3.common.VideoSize vs = player.getVideoSize();
            if (vs.width > 0 && vs.height > 0) { vw = vs.width; vh = vs.height; }
            enterPictureInPictureMode(new android.app.PictureInPictureParams.Builder()
                .setAspectRatio(new android.util.Rational(vw, vh)).build());
        } catch (Exception e) { toast("PiP não disponível neste aparelho."); }
    }
    void cineScreenshot() {
        if (cineSurface == null
                || android.os.Build.VERSION.SDK_INT < 26) {
            toast("Captura não disponível."); return;
        }
        try {
            final Bitmap bmp = Bitmap.createBitmap(Math.max(1, cineSurface.getWidth()),
                Math.max(1, cineSurface.getHeight()), Bitmap.Config.ARGB_8888);
            android.view.PixelCopy.request(cineSurface, bmp,
                new android.view.PixelCopy.OnPixelCopyFinishedListener() {
                    public void onPixelCopyFinished(int result) {
                        if (result != android.view.PixelCopy.SUCCESS) {
                            toast("Captura falhou (fonte protegida?)."); return;
                        }
                        net.execute(new Runnable() { public void run() {
                            try {
                                android.content.ContentValues cv =
                                    new android.content.ContentValues();
                                cv.put(android.provider.MediaStore.Images.Media.DISPLAY_NAME,
                                    "LilHub-" + System.currentTimeMillis() + ".png");
                                cv.put(android.provider.MediaStore.Images.Media.MIME_TYPE,
                                    "image/png");
                                if (android.os.Build.VERSION.SDK_INT >= 29)
                                    cv.put(android.provider.MediaStore.Images.Media.RELATIVE_PATH,
                                        "Pictures/LilHub");
                                Uri uri = getContentResolver().insert(
                                    android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                                java.io.OutputStream os =
                                    getContentResolver().openOutputStream(uri);
                                bmp.compress(Bitmap.CompressFormat.PNG, 100, os);
                                os.close();
                                ui.post(new Runnable() { public void run() {
                                    toast("📸  Captura salva em Pictures/LilHub"); }});
                            } catch (Exception e) {
                                ui.post(new Runnable() { public void run() {
                                    toast("Não consegui salvar a captura."); }});
                            }
                        }});
                    }
                }, ui);
        } catch (Exception e) { toast("Captura não disponível."); }
    }
    void cineSeekTo(long targetMs) {
        long dur = cineEffectiveDur();
        if (dur > 0) targetMs = Math.max(0, Math.min(targetMs, dur - 5000));
        else targetMs = Math.max(0, targetMs);
        if (!cineTranscoded) { player.seekTo(targetMs); cineRefreshCtrl(); return; }
        // Stream transcodificado: seek reinicia o ffmpeg no ponto pedido.
        CineSource src = cineSourceIdx >= 0 && cineSourceIdx < cineSources.size()
            ? cineSources.get(cineSourceIdx) : null;
        if (src == null) return;
        showLoading();
        cinePlayTranscoded(src, targetMs);
    }
    void cineStartSource(final int idx) {
        if (cineSources == null || idx < 0 || idx >= cineSources.size()) return;
        if (nz(cineSources.get(idx).url).isEmpty()) {
            if (idx + 1 < cineSources.size()) { cineStartSource(idx + 1); return; }
            hideLoading(); toast("Nenhuma fonte com endereço válido para este título.");
            return;
        }
        cineSourceIdx = idx; cineAudioOverride = -1; cineSettingsOpen = false;
        final CineSource src = cineSources.get(idx);
        // Fonte salva so depois que tocar (cineCheckAudio): fonte
        // que falhou nao vira a fonte do continuar.
        boolean exempt = cineLegendado || src.dubbedOnly
            || src.dubbed
            || (cineItem != null && ("archive".equals(cineItem.kind2)
            || "Jellyfin".equals(src.origin)));
        if (!src.verified && !exempt) {
            android.util.Log.i("LilHub", "lilcine fonte nao verificada barrada origem="
                + src.origin + " idiomas=[" + src.langs + "]");
            if (idx + 1 < cineSources.size()) { cineStartSource(idx + 1); return; }
            cineNoDubbed(cineItem); return;
        }
        final long resume = cinePendingSeek;
        boolean archive = cineItem != null && "archive".equals(cineItem.kind2);
        if (PHONE && src.incompatible && !archive) {
            // Sem PC pra converter: aviso honesto e proxima fonte.
            if (idx + 1 < cineSources.size()) {
                showLoading();
                cineStartSource(idx + 1);
            } else {
                hideLoading(); toast("Só achei fonte com áudio " + src.codec
                    + ", que este celular não decodifica. Tente o legendado ou outro título.");
                cinePlayerOpen = false;
                if (cineItem != null) showJamDetail(cineItem); else closeOverlay();
            }
            return;
        }
        // Direto sempre (TV e celular): AC3/EAC3/DTS decodifica por
        // software (FFmpeg embarcado), sem sonda e sem PC. Transcode
        // pelo resolvedor virou ultimo recurso se o direto falhar.
        cinePlayDirect(src, resume);
    }
    void cinePlayDirect(CineSource src, long resume) {
        if (externalPlayer()) { cineLaunchExternal(src, resume); return; }
        showLoading();
        cineTranscoded = false; cinePosOffset = 0; cineDurOverride = src.durMs;
        cineAudioChecked = false;
        nowKind = "cine"; nowItem = cineItem;
        curSource = "lilcine/direto/" + src.name;
        cinePendingSeek = resume;
        setSource(src.url, null, src.headers);
        player.prepare(); player.play();
        refreshPlayerBar();
        showJamPlayer();
        cineFetchSubtitles();
        android.util.Log.i("LilHub", "lilcine play "
            + (cineItem == null ? "?" : nz(cineItem.title))
            + " direto codec=" + src.codec + " fonte=" + src.name);
    }
    void cinePlayTranscoded(CineSource src, long startMs) {
        showLoading();
        String base = cineResolverBase();
        if (base.isEmpty()) { cinePlayDirect(src, startMs); return; }
        cineTranscoded = true; cinePosOffset = startMs;
        cineDurOverride = src.durMs; cineAudioChecked = false;
        nowKind = "cine"; nowItem = cineItem;
        curSource = "lilcine/transcode/" + src.name;
        cinePendingSeek = 0;
        String url = base + "/transcode?url=" + enc(src.url)
            + "&astream=" + (cineAudioOverride >= 0 ? cineAudioOverride
                : cineLegendado && src.origAudioStream >= 0 ? src.origAudioStream : src.audioStream)
            + "&start=" + (startMs / 1000)
            + "&vcodec=" + enc(src.vcodec == null ? "" : src.vcodec)
            + cineHeadersParam(src);
        setSource(url);
        player.prepare(); player.play();
        refreshPlayerBar();
        showJamPlayer();
        cineFetchSubtitles();
        android.util.Log.i("LilHub", "lilcine play "
            + (cineItem == null ? "?" : nz(cineItem.title))
            + " transcode faixa=" + src.audioStream + " codec=" + src.codec
            + " start=" + (startMs / 1000) + "s fonte=" + src.name);
    }
    // Depois do READY, confirma que existe faixa de audio selecionada e
    // suportada. Sem isso o filme tocava MUDO (AC3/DTS sem decoder).
    void cineCheckAudio() {
        if (cineAudioChecked || !nowKind.equals("cine")) return;
        cineAudioChecked = true;
        boolean hasAudio = false, selected = false;
        String selLang = "";
        StringBuilder log = new StringBuilder("lilcine faixas:");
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
        android.util.Log.i("LilHub", log.toString());
        // Ultima trava: faixa selecionada em espanhol/outro idioma
        // conhecido nunca toca como "dublado PT".
        String sl = selLang.toLowerCase(Locale.ROOT);
        boolean exempt2 = cineItem != null && "archive".equals(cineItem.kind2);
        if (!cineLegendado && !exempt2 && hasAudio && selected && !sl.isEmpty()
                && !(sl.startsWith("pt") && !sl.equals("pt-pt"))
                && !sl.equals("por") && !sl.equals("pob")
                && !sl.equals("und")) {
            showLoading();
            android.util.Log.i("LilHub", "lilcine idioma errado barrado lang=" + sl);
            cineOnError();
            return;
        }
        if (hasAudio && selected) {
            if (cineSourceIdx >= 0 && cineSourceIdx < cineSources.size())
                cineRememberSource(cineSources.get(cineSourceIdx));
            return;
        }
        // Mudo mesmo com decoder software: proxima fonte; PC so no fim.
        showLoading();
        cineOnError();
    }
    void cineOnError() {
        cineSaveProgress();
        CineSource cur = cineSourceIdx >= 0 && cineSourceIdx < cineSources.size()
            ? cineSources.get(cineSourceIdx) : null;
        if (prefs.getBoolean("set_auto_source", true)
                && cineTries < 4 && cineSourceIdx + 1 < cineSources.size()) {
            cineTries++;
            cinePendingSeek = Math.max(cineEffectivePos(), cinePendingSeek);
            showLoading();
            cineStartSource(cineSourceIdx + 1);
        } else if (!PHONE && cur != null && !cineTranscoded && !cur.triedTranscode
                && !cineResolverBase().isEmpty()) {
            // Ultimo recurso: conversao pelo PC, se configurado.
            cur.triedTranscode = true;
            showLoading();
            android.util.Log.i("LilHub", "lilcine ultimo recurso via PC origem=" + cur.origin);
            cinePlayTranscoded(cur, cineEffectivePos());
            return;
        } else {
            hideLoading(); toast(cineLegendado ? "Não consegui tocar. Escolha outra fonte legendada." : "Não consegui tocar. Escolha outra fonte dublada PT.");
            cinePlayerOpen = false;
            if (!cineCands.isEmpty() || !cineSources.isEmpty()) cineExpandPicker();
            else if (cineItem != null) showJamDetail(cineItem);
            else closeOverlay();
        }
    }
    // Indicativo da fonte em uso (some junto com os controles).
    String cineSourceLabel() {
        CineSource src = cineSourceIdx >= 0 && cineSourceIdx < cineSources.size()
            ? cineSources.get(cineSourceIdx) : null;
        if (src == null) return "";
        String x = (src.name + " " + src.title).toLowerCase(Locale.ROOT);
        String q = x.contains("2160p") || x.contains("4k") ? "4K"
            : x.contains("1080p") ? "1080p" : x.contains("720p") ? "720p"
            : x.contains("480p") ? "480p" : "";
        String origin = src.origin.isEmpty() ? src.name : src.origin;
        if (origin.equals("Torrentio")) origin = "Torrentio/RD";
        StringBuilder b = new StringBuilder("Fonte: ").append(origin);
        if (!q.isEmpty()) b.append(" · ").append(q);
        if (cineLegendado) b.append(" · 💬 legendado PT");
        else if (src.verified) b.append(" · 🇧🇷 PT-BR verificado");
        else if (src.dubbedOnly) b.append(" · 🇧🇷 dublado");
        if (!src.codec.isEmpty()) b.append(" · áudio ").append(src.codec);
        b.append(cineTranscoded ? " · convertido pelo PC" : " · direto");
        return b.toString();
    }

    // ---------- players: internos e externos ----------
    // 0=Classico (foto, padrao) 1=IPTV 2=Cinema 3=Compacto
    // 4=VLC 5=MX 6=Just 7=mpv 8=escolher app.
    // Internos: motor Media3 + FFmpeg (AC3/DTS), interfaces diferentes
    // estilo apps IPTV. Externos: Intent ACTION_VIEW com superset de
    // extras (title/position/subs/headers); retorno de posicao lido em
    // onActivityResult. libVLC embarcado foi avaliado: LGPL, mas
    // +21-27 MB por ABI (APK 5x maior) — externo entrega o mesmo motor
    // sem inchar; mpv embarcado contaminaria GPL-3.0 no app inteiro.
    int playerMode() {
        int m = prefs.getInt("set_player", 0);
        return m < 0 || m > 8 ? 0 : m;
    }
    boolean externalPlayer() { int m = playerMode(); return m >= 4 && m <= 8; }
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
            + "sem player externo, os internos Clássico/IPTV/Cinema/Compacto tocam tudo.");
        return b.toString();
    }
    String cineBestSubUrl() {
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
            if (mode == 8) {
                startActivityForResult(Intent.createChooser(i, "Abrir com"), 7701);
                toast("Abrindo em player externo…");
                return;
            }
            int idx = mode == 4 ? 0 : mode == 5 ? 1 : mode == 6 ? 3 : 4;
            String[] pl = EXT_PLAYERS[idx];
            if (mode == 5 && !pkgInstalled(pl[1]) && pkgInstalled(EXT_PLAYERS[2][1]))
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
            android.util.Log.e("LilHub", "player externo falhou", e);
            toast("Não consegui abrir o player externo. Troque em Ajustes → Player.");
        }
    }
    @Override protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (hub != null && hub.onActivityResult(req, result, data)) return;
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
        android.util.Log.i("LilHub", "player externo voltou kind=" + extKind
            + " pos=" + pos + " dur=" + dur + " result=" + result);
        if ("cine".equals(extKind) && cineItem != null) {
            nowKind = "cine"; nowItem = cineItem;
            cineExternalPosOverride = pos;
            if (dur > 0) cineDurOverride = dur;
            cineSaveProgress();
            cineExternalPosOverride = -1;
            cinePlayerOpen = false;
            showJamDetail(cineItem);
        } else if ("tv".equals(extKind)) {
            showTv();
        }
        extKind = "";
    }
    void cineLaunchExternal(final CineSource src, final long resume) {
        nowKind = "cine"; nowItem = cineItem;
        cineTranscoded = false; cinePosOffset = 0; cineDurOverride = src.durMs;
        extDurMs = src.durMs;
        curSource = "lilcine/externo/" + src.name;
        String title = cineItem == null ? src.title
            : cineItem.title + ("series".equals(cineItem.kind2)
                ? " T" + cineSeason + ":E" + cineEpisode : "");
        final String ftitle = title;
        // Legenda: busca antes de abrir (legendado precisa dela no VLC/MX).
        if (cineLegendado && subUrls.isEmpty()
                && cineItem != null && !"archive".equals(cineItem.kind2)) {
            showLoading();
            cineFetchSubtitles();
            ui.postDelayed(new Runnable() { public void run() {
                launchExternal(src.url, ftitle, resume, cineBestSubUrl(), src.headers, "cine");
            }}, 3500);
        } else {
            cineFetchSubtitles();
            launchExternal(src.url, ftitle, resume, cineBestSubUrl(), src.headers, "cine");
        }
    }
    // ---------- player interno Classico (desenho da foto dele) ----------
    // Topo: voltar + titulo a esquerda, menu a direita. Meio limpo.
    // Embaixo: barra fina com bolinha, tempos nas pontas e fileira
    // de icones espacados com play/pause circular no centro, nas
    // cores do Lil Hub (verde no progresso e no play). Os botoes
    // sao os mesmos do player atual, adaptados ao desenho.
    View classicIconBtn(String icon, String label, View.OnClickListener click) {
        LinearLayout b = col();
        b.setGravity(Gravity.CENTER);
        pad(b, 6, 10, 6, 10);
        focusable(b, 0x00000000, 18);
        b.setContentDescription(label);
        TextView ic = tv(icon, 21, TXT, true);
        ic.setGravity(Gravity.CENTER);
        b.addView(ic, lpM(-1, -2, 0, 0, 0, 0));
        TextView lb = tv(label, 11, MUT, true);
        lb.setGravity(Gravity.CENTER);
        lb.setMaxLines(1);
        lb.setEllipsize(android.text.TextUtils.TruncateAt.END);
        b.addView(lb, lpM(-1, -2, 0, 5, 0, 0));
        b.setOnClickListener(click);
        return b;
    }
    void classicAddIcon(LinearLayout rowBtns, View btn) {
        LinearLayout.LayoutParams lp = lpM(0, -2, 2, 0, 2, 0);
        lp.weight = 1;
        rowBtns.addView(btn, lp);
    }
    void cineOpenSources() {
        cineSaveProgress(); cinePendingSeek = cineEffectivePos();
        cinePlayerOpen = false; player.pause(); cineExpandPicker();
    }
    void cineClassicMenu() {
        final List<String> items = new ArrayList<>();
        items.add("🎧  Áudio");
        items.add("💬  Legendas");
        items.add("Velocidade  (" + cineSpeedLabel() + ")");
        if (cineItem != null && "series".equals(cineItem.kind2))
            items.add("⏭  Próximo episódio");
        items.add("Fontes");
        items.add("⛶  Proporção: " + cineAspectLabel());
        items.add("⏭  Pular abertura (+85s)");
        items.add(cineABa < 0 ? "🔁  Repetir trecho: marcar início (A)"
                 : cineABb < 0 ? "🔁  Repetir trecho: marcar fim (B)"
                 : "🔁  Repetir trecho A-B: desligar");
        items.add("🔒  Travar tela");
        if (PHONE) items.add("▣  Miniatura (PiP)");
        items.add("📸  Capturar tela");
        items.add("ℹ  Informações");
        if (PHONE) items.add("⛶  Tela cheia");
        items.add("Ocultar controles");
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle(cineItem == null ? "Player" : cineItem.title)
            .setMessage(cineSourceLabel())
            .setItems(items.toArray(new String[0]),
                new android.content.DialogInterface.OnClickListener() {
                    public void onClick(android.content.DialogInterface d, int w) {
                        String it = items.get(w);
                        if (it.startsWith("🎧")) cineOpenSettings("audio");
                        else if (it.startsWith("💬")) cineOpenSettings("subs");
                        else if (it.startsWith("Velocidade")) cineOpenSettings("speed");
                        else if (it.startsWith("⏭  Pular")) {
                            cineSeekPreview(cineEffectivePos() + 85000, 85000);
                            cineShowControls(); }
                        else if (it.startsWith("⏭")) cineNextEpisode();
                        else if (it.equals("Fontes")) cineOpenSources();
                        else if (it.startsWith("⛶  Proporção")) { cineCycleAspect(); cineShowControls(); }
                        else if (it.startsWith("🔁")) { cineToggleAB(); cineShowControls(); }
                        else if (it.startsWith("🔒")) cineSetLocked(true);
                        else if (it.startsWith("▣")) cineEnterPip();
                        else if (it.startsWith("📸")) { cineScreenshot(); cineShowControls(); }
                        else if (it.startsWith("ℹ")) cineOpenSettings("player");
                        else if (it.startsWith("⛶")) { toggleFullscreen(); cineShowControls(); }
                        else cineToggleControls();
                    }})
            .setNegativeButton("Fechar", null).show();
    }
    void buildJamClassic(FrameLayout fr) {
        String title = cineItem == null ? "" : cineItem.title +
            ("series".equals(cineItem.kind2)
                ? "  ·  T" + cineSeason + ":E" + cineEpisode : "");
        // ----- topo: voltar + titulo | menu -----
        cineTopBar = row();
        cineTopBar.setGravity(Gravity.CENTER_VERTICAL);
        cineTopBar.setBackground(grad(0xE6000000, 0x00000000, 0));
        if (PHONE) pad(cineTopBar, 24, 18, 24, 34);
        else pad(cineTopBar, 56, 26, 56, 44);
        TextView back = tv("‹", 30, TXT, true);
        back.setGravity(Gravity.CENTER);
        pad(back, 20, 8, 20, 8);
        focusable(back, 0x00000000, 40);
        back.setContentDescription("Voltar");
        back.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { cineExitPlayer(); } });
        cineTopBar.addView(back);
        LinearLayout titleCol = col();
        cineCtrlTitle = tv(title, 19, TXT, true);
        cineCtrlTitle.setMaxLines(1);
        cineCtrlTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        titleCol.addView(cineCtrlTitle);
        cineSourceView = tv("●  " + cineSourceLabel(), 12, 0xFFB7E4C7, true);
        cineSourceView.setMaxLines(1);
        cineSourceView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        titleCol.addView(cineSourceView, lpM(-1, -2, 0, 3, 0, 0));
        LinearLayout.LayoutParams tcp = lpM(0, -2, 10, 0, 18, 0);
        tcp.weight = 1;
        cineTopBar.addView(titleCol, tcp);
        TextView menu = tv("•••", 20, TXT, true);
        menu.setGravity(Gravity.CENTER);
        pad(menu, 20, 10, 20, 10);
        focusable(menu, 0x00000000, 40);
        menu.setContentDescription("Menu do player");
        menu.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { cineClassicMenu(); } });
        cineTopBar.addView(menu);
        FrameLayout.LayoutParams tp = new FrameLayout.LayoutParams(-1, -2);
        tp.gravity = Gravity.TOP;
        fr.addView(cineTopBar, tp);
        // ----- embaixo: barra fina + tempos + icones -----
        cineControls = col();
        cineControls.setBackground(grad(0x00000000, 0xF2000000, 0));
        if (PHONE) pad(cineControls, 30, 44, 30, 24);
        else pad(cineControls, 72, 56, 72, 34);
        cineSeek = new SeekBar(this);
        cineSeek.setFocusable(true);
        cineSeek.setKeyProgressIncrement(10); // toque = 10s, segurar acelera
        // Barra fina: trilho cinza, progresso verde, bolinha branca.
        GradientDrawable track = round(0xFF4A4A4A, 3);
        GradientDrawable prog = round(GREEN, 3);
        android.graphics.drawable.ClipDrawable clip =
            new android.graphics.drawable.ClipDrawable(prog,
                Gravity.LEFT, android.graphics.drawable.ClipDrawable.HORIZONTAL);
        android.graphics.drawable.LayerDrawable layers =
            new android.graphics.drawable.LayerDrawable(
                new android.graphics.drawable.Drawable[]{track, clip});
        layers.setId(0, android.R.id.background);
        layers.setId(1, android.R.id.progress);
        layers.setLayerHeight(0, s(6));
        layers.setLayerHeight(1, s(6));
        layers.setLayerGravity(0, Gravity.CENTER_VERTICAL);
        layers.setLayerGravity(1, Gravity.CENTER_VERTICAL);
        cineSeek.setProgressDrawable(layers);
        GradientDrawable thumb = new GradientDrawable();
        thumb.setShape(GradientDrawable.OVAL);
        thumb.setColor(Color.WHITE);
        thumb.setStroke(s(2), GREEN);
        thumb.setSize(s(22), s(22));
        cineSeek.setThumb(thumb);
        cineSeek.setThumbOffset(s(11));
        cineSeek.setSplitTrack(false);
        cineSeek.setPadding(s(14), 0, s(14), 0);
        cineSeek.setBackground(roundStroke(0x00000000, 12, 0x00000000, 2));
        cineSeek.setOnFocusChangeListener(new View.OnFocusChangeListener() {
            public void onFocusChange(View v, boolean f) {
                v.setBackground(f ? roundStroke(0x33FFFFFF, 12, Color.WHITE, 3)
                                  : roundStroke(0x00000000, 12, 0x00000000, 2));
                if (f) cineLastCtrlFocus = v;
            }
        });
        cineSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar sb, final int p, boolean user) {
                if (!user) return;
                if (cineTimePos != null) cineTimePos.setText(fmtTime(p * 1000L));
                ui.removeCallbacks(cineSeekCommit);
                cineSeekTarget = p * 1000L;
                ui.postDelayed(cineSeekCommit, 900);
            }
            public void onStartTrackingTouch(SeekBar sb) {}
            public void onStopTrackingTouch(SeekBar sb) {}
        });
        cineControls.addView(cineSeek, lpM(-1, s(40), 0, 0, 0, 2));
        LinearLayout times = row();
        cineTimePos = tv("0:00", 13, TXT, true);
        times.addView(cineTimePos, lpM(0, -2, 2, 0, 0, 0));
        ((LinearLayout.LayoutParams) cineTimePos.getLayoutParams()).weight = 1;
        cineTimeDur = tv("0:00", 13, MUT, true);
        cineTimeDur.setGravity(Gravity.RIGHT);
        times.addView(cineTimeDur);
        cineControls.addView(times, lpM(-1, -2, 0, 0, 0, 10));
        cineCtrlTime = null;
        LinearLayout rowBtns = row();
        rowBtns.setGravity(Gravity.CENTER_VERTICAL);
        classicAddIcon(rowBtns, classicIconBtn("🎧", "Áudio",
            new View.OnClickListener() {
                public void onClick(View v) { cineOpenSettings("audio"); } }));
        View subBtn = classicIconBtn("💬", "Legendas",
            new View.OnClickListener() {
                public void onClick(View v) { cineOpenSettings("subs"); } });
        cineSubBtn = (TextView) ((LinearLayout) subBtn).getChildAt(1);
        classicAddIcon(rowBtns, subBtn);
        View speedBtn = classicIconBtn("◷", cineSpeedLabel(),
            new View.OnClickListener() {
                public void onClick(View v) { cineOpenSettings("speed"); } });
        cineSpeedBtn = (TextView) ((LinearLayout) speedBtn).getChildAt(1);
        classicAddIcon(rowBtns, speedBtn);
        classicAddIcon(rowBtns, cineAttachHoldSeek(classicIconBtn("⏪", "-10s",
            new View.OnClickListener() {
                public void onClick(View v) {
                    cineSeekTo(cineEffectivePos() - 10000); cineShowControls(); } }), -1));
        // Play/pause circular em destaque, no centro.
        LinearLayout playCell = col();
        playCell.setGravity(Gravity.CENTER);
        cinePlayBtn = tv(player.isPlaying() ? "❚❚" : "▶", 24, Color.BLACK, true);
        cinePlayBtn.setGravity(Gravity.CENTER);
        cinePlayBtn.setBackground(round(GREEN, 100));
        focusable(cinePlayBtn, GREEN, 100);
        cinePlayBtn.setContentDescription("Tocar ou pausar");
        cinePlayBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { togglePlay(); cineRefreshCtrl(); cineShowControls(); } });
        int playSize = PHONE ? s(104) : s(92);
        playCell.addView(cinePlayBtn, lp(playSize, playSize));
        LinearLayout.LayoutParams pcp = lpM(0, -2, 2, 0, 2, 0);
        pcp.weight = 1.3f;
        rowBtns.addView(playCell, pcp);
        classicAddIcon(rowBtns, cineAttachHoldSeek(classicIconBtn("⏩", "+10s",
            new View.OnClickListener() {
                public void onClick(View v) {
                    cineSeekTo(cineEffectivePos() + 10000); cineShowControls(); } }), 1));
        if (cineItem != null && "series".equals(cineItem.kind2)) {
            classicAddIcon(rowBtns, classicIconBtn("⏭", "Próx. ep.",
                new View.OnClickListener() {
                    public void onClick(View v) { cineNextEpisode(); } }));
        }
        classicAddIcon(rowBtns, classicIconBtn("▦", "Fontes",
            new View.OnClickListener() {
                public void onClick(View v) { cineOpenSources(); } }));
        classicAddIcon(rowBtns, classicIconBtn("▭", "Proporção",
            new View.OnClickListener() {
                public void onClick(View v) { cineCycleAspect(); cineShowControls(); } }));
        if (PHONE) {
            classicAddIcon(rowBtns, classicIconBtn("⛶", "Tela cheia",
                new View.OnClickListener() {
                    public void onClick(View v) { toggleFullscreen(); cineShowControls(); } }));
        } else {
            classicAddIcon(rowBtns, classicIconBtn("⛶", "Ocultar",
                new View.OnClickListener() {
                    public void onClick(View v) { cineToggleControls(); } }));
        }
        cineControls.addView(rowBtns, lpM(-1, -2, 0, 4, 0, 0));
        FrameLayout.LayoutParams cp = new FrameLayout.LayoutParams(-1, -2);
        cp.gravity = Gravity.BOTTOM;
        fr.addView(cineControls, cp);
    }
    // Gestos do celular no video: 1 toque mostra/esconde controles,
    // 2 toques nas laterais -/+10s (centro = play/pause), arrastar
    // na vertical esquerda = brilho, direita = volume, arrastar na
    // horizontal = scrub fino com HUD.
    View cineGestureLayer() {
        View g = new View(this);
        g.setOnTouchListener(new View.OnTouchListener() {
            float downX = 0, downY = 0, startBright = -1;
            int startVol = -1, mode = 0; // 0 indeciso 1 brilho 2 volume 3 scrub
            long downAt = 0, scrubBase = 0, lastTapAt = 0;
            float lastTapX = -1;
            public boolean onTouch(View v, android.view.MotionEvent e) {
                if (cineLocked || cineSettingsOpen) return true;
                android.media.AudioManager am = (android.media.AudioManager)
                    getSystemService(AUDIO_SERVICE);
                switch (e.getAction()) {
                    case android.view.MotionEvent.ACTION_DOWN:
                        downX = e.getX(); downY = e.getY(); mode = 0;
                        downAt = System.currentTimeMillis();
                        scrubBase = cineSeekTarget >= 0 ? cineSeekTarget : cineEffectivePos();
                        startBright = getWindow().getAttributes().screenBrightness;
                        if (startBright < 0) startBright = 0.6f;
                        startVol = am == null ? 0
                            : am.getStreamVolume(android.media.AudioManager.STREAM_MUSIC);
                        return true;
                    case android.view.MotionEvent.ACTION_MOVE: {
                        float dx = e.getX() - downX, dy = e.getY() - downY;
                        if (mode == 0 && Math.abs(dy) > s(36)
                                && Math.abs(dy) > Math.abs(dx))
                            mode = downX < v.getWidth() / 2f ? 1 : 2;
                        else if (mode == 0 && Math.abs(dx) > s(36))
                            mode = 3;
                        if (mode == 1) {
                            float b = Math.max(0.02f, Math.min(1f,
                                startBright - dy / Math.max(1, v.getHeight())));
                            android.view.WindowManager.LayoutParams a =
                                getWindow().getAttributes();
                            a.screenBrightness = b; getWindow().setAttributes(a);
                            cineHudShow("☀  " + Math.round(b * 100) + "%");
                        } else if (mode == 2 && am != null) {
                            int max = am.getStreamMaxVolume(
                                android.media.AudioManager.STREAM_MUSIC);
                            int vol = Math.max(0, Math.min(max, startVol
                                + Math.round(-dy / Math.max(1, v.getHeight()) * max)));
                            am.setStreamVolume(
                                android.media.AudioManager.STREAM_MUSIC, vol, 0);
                            cineHudShow("🔊  " + Math.round(vol * 100f / Math.max(1, max)) + "%");
                        } else if (mode == 3 && v.getWidth() > 0) {
                            long dur = cineEffectiveDur();
                            long span = Math.min(dur / 10, 120000);
                            long delta = Math.round(dx / v.getWidth() * span);
                            cineSeekPreview(scrubBase + delta, delta);
                        }
                        return true;
                    }
                    case android.view.MotionEvent.ACTION_UP:
                    case android.view.MotionEvent.ACTION_CANCEL: {
                        long now = System.currentTimeMillis();
                        if (mode == 3) {
                            ui.removeCallbacks(cineSeekCommit);
                            cineSeekCommit.run();
                        } else if (mode == 0 && now - downAt < 300) {
                            if (now - lastTapAt < 380
                                    && Math.abs(e.getX() - lastTapX) < v.getWidth() / 3f) {
                                lastTapAt = 0;
                                float fx = e.getX() / Math.max(1, v.getWidth());
                                if (fx < 0.36f) cineSeekPreview(
                                    cineEffectivePos() - 10000, -10000);
                                else if (fx > 0.64f) cineSeekPreview(
                                    cineEffectivePos() + 10000, 10000);
                                else { togglePlay(); cineRefreshCtrl(); }
                                cineShowControls();
                            } else {
                                lastTapAt = now; lastTapX = e.getX();
                                ui.postDelayed(new Runnable() { public void run() {
                                    if (lastTapAt > 0
                                            && System.currentTimeMillis() - lastTapAt >= 380
                                            && cinePlayerOpen && !cineLocked) {
                                        lastTapAt = 0; cineToggleControls();
                                    }
                                }}, 400);
                            }
                        }
                        return true;
                    }
                }
                return false;
            }
        });
        return g;
    }
    @Override protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (PHONE && cinePlayerOpen && player != null && player.isPlaying())
            cineEnterPip();
    }
    @Override public void onPictureInPictureModeChanged(boolean inPip,
            android.content.res.Configuration cfg) {
        super.onPictureInPictureModeChanged(inPip, cfg);
        if (inPip && cineControls != null) {
            cineControls.setVisibility(View.INVISIBLE);
            if (cineTopBar != null) cineTopBar.setVisibility(View.INVISIBLE);
            if (cineLockBtn != null) cineLockBtn.setVisibility(View.GONE);
        } else if (cinePlayerOpen) cineShowControls();
    }
    void showJamPlayer() {
        cinePlayerOpen = true;
        updateKeepScreenOn();
        overlayKind = "cinePlayer";
        FrameLayout fr = new FrameLayout(this);
        cinePlayerRoot = fr; cineSettingsOpen = false; cineSettingsPanel = null;
        cineSpeed = prefs.getFloat("jam_speed", 1f);
        try { player.setPlaybackSpeed(cineSpeed); } catch (Exception ignored) {}
        fr.setBackgroundColor(Color.BLACK);
        cineLocked = false; cineABa = -1; cineABb = -1; cineSeekHolding = false;
        cineAspect = prefs.getInt("jam_aspect", 0);
        android.view.SurfaceView pv = new android.view.SurfaceView(this);
        cineSurface = pv;
        player.setVideoSurfaceView(pv);
        FrameLayout.LayoutParams pvlp = new FrameLayout.LayoutParams(-1, -1);
        pvlp.gravity = Gravity.CENTER;
        fr.addView(pv, pvlp);
        if (PHONE) fr.addView(cineGestureLayer(),
            new FrameLayout.LayoutParams(-1, -1));
        cineSubView = tv("", 24, TXT, true);
        cineSubView.setGravity(Gravity.CENTER);
        cineSubView.setShadowLayer(6, 2, 2, Color.BLACK);
        pad(cineSubView, 30, 10, 30, 10);
        FrameLayout.LayoutParams sp = new FrameLayout.LayoutParams(PHONE ? -1 : s(1500), -2);
        if (PHONE) sp.setMargins(s(24), 0, s(24), s(30));
        sp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        fr.addView(cineSubView, sp);
        cineApplySubStyle();
        // Estilos de player interno: 0=Classico (foto, padrao),
        // 1=IPTV (dock solido + barra de info no topo, igual apps
        // IPTV), 2=Cinema (minimalista), 3=Compacto (so o essencial).
        final int pStyle = externalPlayer() ? 0 : playerMode();
        cineClassicStyle = pStyle == 0;
        cineTopBar = null; cineTimePos = null; cineTimeDur = null;
        if (cineClassicStyle) {
            buildJamClassic(fr);
        } else {
        if (pStyle == 1) {
            LinearLayout topBar = row();
            topBar.setGravity(Gravity.CENTER_VERTICAL);
            topBar.setBackgroundColor(0xCC0A0A0A);
            pad(topBar, 48, 22, 48, 22);
            TextView tb1 = tv("▶  LIL CINE · IPTV", 18, GREEN, true);
            topBar.addView(tb1, lpM(0, -2, 0, 0, 24, 0));
            ((LinearLayout.LayoutParams) tb1.getLayoutParams()).weight = 1;
            topBar.addView(tv(cineSourceLabel(), 15, MUT, false));
            FrameLayout.LayoutParams tp = new FrameLayout.LayoutParams(-1, -2);
            tp.gravity = Gravity.TOP;
            fr.addView(topBar, tp);
        }
        cineControls = col();
        cineControls.setBackground(pStyle == 1
            ? roundStroke(0xF20A0F0C, 0, 0xFF1E3A28, 2)
            : grad(0x00000000, 0xE6000000, 0));
        if (PHONE) pad(cineControls, 36, pStyle == 3 ? 18 : 48, 36, pStyle == 3 ? 20 : 36);
        else pad(cineControls, 84, pStyle == 1 ? 34 : pStyle == 3 ? 20 : 60,
                 84, pStyle == 3 ? 22 : 40);
        cineCtrlTitle = tv(pStyle == 1
            ? (cineItem == null ? "" : cineItem.title +
                ("series".equals(cineItem.kind2) ? "  ·  T" + cineSeason + ":E" + cineEpisode : ""))
            : "LIL CINE\n" + (cineItem == null ? "" : cineItem.title +
                ("series".equals(cineItem.kind2) ? "  ·  T" + cineSeason + ":E" + cineEpisode : ""))
                + "  ·  🇧🇷 PT-BR", pStyle == 1 ? 30 : 26, TXT, true);
        if (pStyle != 3) cineControls.addView(cineCtrlTitle);
        cineSourceView = tv("●  " + cineSourceLabel(), 15, 0xFFB7E4C7, true);
        if (pStyle == 2) cineControls.addView(cineSourceView, lpM(-2, -2, 0, 4, 0, 0));
        cineSeek = new SeekBar(this);
        cineSeek.setFocusable(true);
        cineSeek.setKeyProgressIncrement(10); // toque = 10s, segurar acelera
        cineSeek.setBackground(roundStroke(CARD2, 12, MUT, 2));
        cineSeek.setOnFocusChangeListener(new View.OnFocusChangeListener() {
            public void onFocusChange(View v, boolean f) {
                v.setBackground(f ? roundStroke(0xFF2E2E2E, 12, Color.WHITE, 5)
                                  : roundStroke(CARD2, 12, MUT, 2));
                if (f) cineLastCtrlFocus = v;
            }
        });
        cineSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar sb, final int p, boolean user) {
                if (!user) return;
                if (cineCtrlTime != null)
                    cineCtrlTime.setText("Ir para " + fmtTime(p * 1000L) + "  /  "
                        + fmtTime(Math.max(cineEffectiveDur(), 0)));
                ui.removeCallbacks(cineSeekCommit);
                cineSeekTarget = p * 1000L;
                ui.postDelayed(cineSeekCommit, 900);
            }
            public void onStartTrackingTouch(SeekBar sb) {}
            public void onStopTrackingTouch(SeekBar sb) {}
        });
        cineControls.addView(cineSeek, lpM(-1, s(44), 0, 18, 0, 12));
        LinearLayout rowBtns = row();
        rowBtns.setGravity(Gravity.LEFT);
        rowBtns.addView(ctrlBtn("← Voltar", 19, TXT, new View.OnClickListener() {
            public void onClick(View v) { cineExitPlayer(); }
        }));
        rowBtns.addView(cineAttachHoldSeek(ctrlBtn("⏪ 10s", 20, TXT, new View.OnClickListener() {
            public void onClick(View v) { cineSeekTo(cineEffectivePos() - 10000); cineShowControls(); }
        }), -1), lpM(-2, -2, 18, 0, 0, 0));
        cinePlayBtn = (TextView) ctrlBtn(player.isPlaying() ? "❚❚" : "▶", 26, Color.BLACK, TXT,
            new View.OnClickListener() { public void onClick(View v) { togglePlay(); cineRefreshCtrl(); cineShowControls(); } });
        rowBtns.addView(cinePlayBtn, lpM(s(110), s(84), 18, 0, 18, 0));
        rowBtns.addView(cineAttachHoldSeek(ctrlBtn("10s ⏩", 20, TXT, new View.OnClickListener() {
            public void onClick(View v) { cineSeekTo(cineEffectivePos() + 10000); cineShowControls(); }
        }), 1));
        cineControls.addView(PHONE ? hRow(rowBtns) : rowBtns,
            PHONE ? lpM(-1, -2, 0, 0, 0, 0) : lpM(-2, -2, 0, 0, 0, 0));
        // Segunda fileira: player de verdade (audio, legendas,
        // velocidade, proximo episodio, fontes).
        LinearLayout row2 = row();
        row2.setGravity(Gravity.LEFT);
        row2.setLayoutParams(lpM(-2, -2, 0, 10, 0, 0));
        row2.addView(ctrlBtn("🎧  Áudio", 18, TXT, new View.OnClickListener() {
            public void onClick(View v) { cineOpenSettings("audio"); }
        }));
        cineSubBtn = (TextView) ctrlBtn("💬  Legendas", 18, TXT,
            new View.OnClickListener() {
            public void onClick(View v) { cineOpenSettings("subs"); }
        });
        row2.addView(cineSubBtn, lpM(-2, -2, 18, 0, 0, 0));
        cineSpeedBtn = (TextView) ctrlBtn("Velocidade " + cineSpeedLabel(), 18, TXT,
            new View.OnClickListener() {
            public void onClick(View v) { cineOpenSettings("speed"); }
        });
        row2.addView(cineSpeedBtn, lpM(-2, -2, 18, 0, 0, 0));
        if (cineItem != null && "series".equals(cineItem.kind2)) {
            row2.addView(ctrlBtn("⏭  Próximo episódio", 18, TXT,
                new View.OnClickListener() {
                public void onClick(View v) { cineNextEpisode(); }
            }), lpM(-2, -2, 18, 0, 0, 0));
        }
        row2.addView(ctrlBtn("Fontes", 18, TXT, new View.OnClickListener() {
            public void onClick(View v) { cineOpenSources(); }
        }), lpM(-2, -2, 18, 0, 0, 0));
        row2.addView(ctrlBtn("▭  Proporção", 18, TXT, new View.OnClickListener() {
            public void onClick(View v) { cineCycleAspect(); cineShowControls(); }
        }), lpM(-2, -2, 18, 0, 0, 0));
        if (PHONE) {
            row2.addView(ctrlBtn("⛶  Tela cheia", 18, TXT, new View.OnClickListener() {
                public void onClick(View v) { toggleFullscreen(); cineShowControls(); }
            }), lpM(-2, -2, 18, 0, 0, 0));
            cineControls.addView(hRow(row2), lpM(-1, -2, 0, 10, 0, 0));
        } else cineControls.addView(row2);
        cineCtrlTime = tv("", 17, MUT, false);
        cineCtrlTime.setGravity(Gravity.LEFT);
        cineControls.addView(cineCtrlTime, lpM(-1, -2, 0, 12, 0, 0));
        FrameLayout.LayoutParams cp = new FrameLayout.LayoutParams(-1, -2);
        cp.gravity = Gravity.BOTTOM;
        fr.addView(cineControls, cp);
        }
        // HUD central (seek/brilho/volume) + cadeado, por cima de tudo.
        cineHud = tv("", 26, TXT, true);
        cineHud.setGravity(Gravity.CENTER);
        cineHud.setBackground(round(0xCC0A0F0C, 18));
        pad(cineHud, 36, 20, 36, 20);
        cineHud.setVisibility(View.GONE);
        FrameLayout.LayoutParams hudLp = new FrameLayout.LayoutParams(-2, -2);
        hudLp.gravity = Gravity.CENTER;
        fr.addView(cineHud, hudLp);
        cineLockBtn = tv("🔓", 22, TXT, true);
        cineLockBtn.setGravity(Gravity.CENTER);
        cineLockBtn.setBackground(round(0x990A0F0C, 100));
        cineLockBtn.setContentDescription("Travar ou destravar a tela");
        focusable(cineLockBtn, 0x990A0F0C, 100);
        cineLockBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { cineSetLocked(!cineLocked); } });
        FrameLayout.LayoutParams lockLp = new FrameLayout.LayoutParams(s(76), s(76));
        lockLp.gravity = Gravity.TOP | Gravity.RIGHT;
        lockLp.setMargins(0, s(PHONE ? 120 : 150), s(PHONE ? 24 : 56), 0);
        fr.addView(cineLockBtn, lockLp);
        cineAttachSeekTouch();
        cineApplyAspect();
        showOverlay(fr);
        cineLastCtrlFocus = cinePlayBtn;
        cinePlayBtn.requestFocus();
        cineShowControls();
        ui.removeCallbacks(cineSubTick);
        ui.post(cineSubTick);
    }
    long cineSeekTarget = -1;
    long cineLastGestureAt = 0;
    long cineBackAt = 0; // regra dele 16/12: 2 Voltar rapidos saem
    void cineBackPressed() {
        long now = System.currentTimeMillis();
        if (cineLocked) { cineSetLocked(false); cineBackAt = 0; return; }
        if (now - cineBackAt < 1500) { cineBackAt = 0; cineExitPlayer(); return; }
        cineBackAt = now;
        if (cineSettingsOpen) cineCloseSettings();
        else if (cineControls != null
                && cineControls.getVisibility() == View.VISIBLE)
            cineToggleControls(); // 1 clique: so fecha os menus
        else cineShowControls(); // sem menu: Voltar mostra o menu
        toast("Aperte Voltar de novo para sair do player");
    }
    // Gesto pedido: 1 clique some/mostra as funcoes, 2 cliques fecha
    // o player. No controle, o "clique" e OK com os controles
    // escondidos ou OK na barra de progresso (OK nos botoes continua
    // ativando o botao, ex.: play/pause) ou toque na tela do filme.
    void cineToggleControls() {
        if (cineControls == null) return;
        if (cineLocked) return;
        if (cineControls.getVisibility() == View.VISIBLE) {
            ui.removeCallbacks(cineHideCtrl);
            cineControls.setVisibility(View.INVISIBLE);
            if (cineTopBar != null) cineTopBar.setVisibility(View.INVISIBLE);
            if (cineLockBtn != null) cineLockBtn.setVisibility(View.GONE);
        } else cineShowControls();
    }
    void cineGestureClick() {
        long now = System.currentTimeMillis();
        if (now - cineLastGestureAt < 500) {
            cineLastGestureAt = 0;
            cineExitPlayer();
            return;
        }
        cineLastGestureAt = now;
        cineToggleControls();
    }
    final Runnable cineSeekCommit = new Runnable() { public void run() {
        if (cineSeekTarget >= 0) { long t = cineSeekTarget; cineSeekTarget = -1; cineSeekTo(t); }
    }};
    final Runnable cineHideCtrl = new Runnable() { public void run() {
        if (cinePlayerOpen && !cineSettingsOpen && !cineLocked
                && cineControls != null && player.isPlaying()) {
            cineControls.setVisibility(View.INVISIBLE);
            if (cineTopBar != null) cineTopBar.setVisibility(View.INVISIBLE);
            if (cineLockBtn != null) cineLockBtn.setVisibility(View.GONE);
        }
    }};
    void cineShowControls() {
        if (cineControls == null || cineLocked) return;
        if (cineLockBtn != null) cineLockBtn.setVisibility(View.VISIBLE);
        boolean wasHidden = cineControls.getVisibility() != View.VISIBLE;
        cineControls.setVisibility(View.VISIBLE);
        if (cineTopBar != null) cineTopBar.setVisibility(View.VISIBLE);
        ui.removeCallbacks(cineHideCtrl);
        int hideIdx = prefs.getInt("set_ctrl_hide", 1);
        int hideSec = hideIdx == 0 ? 3 : hideIdx == 2 ? 8 : hideIdx == 3 ? 0 : 5;
        if (hideSec > 0) ui.postDelayed(cineHideCtrl, hideSec * 1000L);
        cineRefreshCtrl();
        if (wasHidden) {
            View f = cineLastCtrlFocus != null && cineLastCtrlFocus.isAttachedToWindow()
                ? cineLastCtrlFocus : cinePlayBtn;
            if (f != null) f.requestFocus();
        }
    }
    void cineRefreshCtrl() {
        if (cineSourceView != null) {
            String lbl = cineSourceLabel();
            if (!lbl.equals(cineSourceView.getText().toString())) cineSourceView.setText(lbl);
        }
        if (!cinePlayerOpen || cineSeek == null) return;
        long dur = cineEffectiveDur(), pos = cineEffectivePos();
        if (dur > 0 && cineSeekTarget < 0) {
            cineSeek.setMax((int) (dur / 1000));
            cineSeek.setProgress((int) (pos / 1000));
        }
        if (cineCtrlTime != null && cineSeekTarget < 0)
            cineCtrlTime.setText(fmtTime(pos) + " / " + fmtTime(Math.max(dur, 0)));
        if (cineTimePos != null && cineSeekTarget < 0)
            cineTimePos.setText(fmtTime(pos));
        if (cineTimeDur != null)
            cineTimeDur.setText(fmtTime(Math.max(dur, 0)));
        if (cinePlayBtn != null)
            cinePlayBtn.setText(player.isPlaying() ? "❚❚" : "▶");
    }
    final Runnable cineSubTick = new Runnable() { public void run() {
        if (!cinePlayerOpen) return;
        if (cineABa >= 0 && cineABb > cineABa && cineSeekTarget < 0
                && cineEffectivePos() >= cineABb)
            cineSeekTo(cineABa);
        cineRefreshCtrl();
        if (cineSubView != null && subMode != 3) {
            String line = "";
            if (subMode != 2 && !subTimes.isEmpty()) {
                long pos = cineEffectivePos() + subOffset;
                for (int i = 0; i < subTimes.size(); i++) {
                    long[] t = subTimes.get(i);
                    if (pos >= t[0] && pos <= t[1]) { line = subTexts.get(i); break; }
                    if (t[0] > pos) break;
                }
            }
            if (!line.equals(cineSubView.getText().toString())) cineSubView.setText(line);
        }
        ui.postDelayed(this, 250);
    }};

    // ---------- player de verdade: audio, legendas, velocidade ----------
    String cineSpeedLabel() {
        return cineSpeed == 1f ? "1x" : String.valueOf(cineSpeed).replace(".0", "") + "x";
    }
    String cineLangName(String lang) {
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
    void cineApplySubStyle() {
        if (cineSubView == null) return;
        float size = prefs.getFloat("sub_size", 24f);
        cineSubView.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, size * S * 1.9f);
        cineSubView.setTextColor(prefs.getInt("sub_color", TXT));
        int bg = prefs.getInt("sub_bg", 0);
        cineSubView.setBackground(bg == 1 ? round(0xCC000000, 10)
            : bg == 2 ? round(0x66000000, 10) : null);
        FrameLayout.LayoutParams sp =
            (FrameLayout.LayoutParams) cineSubView.getLayoutParams();
        if (sp != null) {
            int pos = prefs.getInt("sub_pos", 0); // 0 baixo 1 medio 2 alto
            sp.bottomMargin = s(pos == 2 ? 520 : pos == 1 ? 340 : 230);
            cineSubView.setLayoutParams(sp);
        }
    }
    View cineSettingRow(String label, boolean selected, View.OnClickListener click) {
        TextView v = tv((selected ? "●  " : "○  ") + label, 17,
            selected ? GREEN : TXT, true);
        pad(v, 22, 14, 22, 14);
        focusable(v, selected ? 0xFF14301D : CARD, 12);
        v.setLayoutParams(lpM(-1, -2, 0, 5, 0, 5));
        v.setOnClickListener(click);
        return v;
    }
    View cineSettingHead(String t) {
        TextView v = tv(t, 20, TXT, true);
        v.setLayoutParams(lpM(-2, -2, 0, 22, 0, 8));
        return v;
    }
    void cineCloseSettings() {
        cineSettingsOpen = false;
        if (cineSettingsPanel != null && cinePlayerRoot != null)
            cinePlayerRoot.removeView(cineSettingsPanel);
        cineSettingsPanel = null;
        cineShowControls();
        if (cineLastCtrlFocus != null && cineLastCtrlFocus.isAttachedToWindow())
            cineLastCtrlFocus.requestFocus();
        else if (cinePlayBtn != null) cinePlayBtn.requestFocus();
    }
    void cineOpenSettings(final String section) {
        if (cinePlayerRoot == null) return;
        cineShowControls();
        ui.removeCallbacks(cineHideCtrl);
        if (cineSettingsPanel != null) cinePlayerRoot.removeView(cineSettingsPanel);
        cineSettingsOpen = true;
        LinearLayout panel = col();
        panel.setBackground(grad(0xF21C1C1C, 0xF20A0A0A, 0));
        pad(panel, 36, 30, 36, 36);
        panel.addView(tv("⚙  Player", 26, TXT, true));
        panel.addView(tv(cineSourceLabel(), 14, 0xFFB7E4C7, false),
            lpM(-2, -2, 0, 6, 0, 4));
        final LinearLayout body = col();
        ScrollView sv = new ScrollView(this);
        sv.setClipChildren(true); sv.setClipToPadding(true);
        sv.setVerticalScrollBarEnabled(false);
        sv.addView(body, new ViewGroup.LayoutParams(-1, -2));
        panel.addView(sv, lp(-1, 0));
        ((LinearLayout.LayoutParams) sv.getLayoutParams()).weight = 1;
        TextView close = tv("✕  Fechar", 16, TXT, true);
        pad(close, 24, 13, 24, 13); focusable(close, CARD2, 10);
        close.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { cineCloseSettings(); }
        });
        panel.addView(close, lpM(-1, -2, 0, 16, 0, 0));
        FrameLayout.LayoutParams pp = new FrameLayout.LayoutParams(
            PHONE ? Math.min(s(700), getResources().getDisplayMetrics().widthPixels) : s(640), -1);
        pp.gravity = Gravity.RIGHT;
        cinePlayerRoot.addView(panel, pp);
        cineSettingsPanel = panel;
        cineFillSettings(body, section);
        View first = firstFocusable(body);
        if (first != null) first.requestFocus(); else close.requestFocus();
    }
    void cineToggleAB() {
        if (cineABa < 0) {
            cineABa = cineEffectivePos();
            cineHudShow("🔁  Início do trecho (A): " + fmtTime(cineABa));
        } else if (cineABb < 0) {
            cineABb = cineEffectivePos();
            if (cineABb <= cineABa) { cineABb = -1; toast("Fim do trecho precisa ser depois do início."); return; }
            cineHudShow("🔁  Repetindo " + fmtTime(cineABa) + " → " + fmtTime(cineABb));
        } else {
            cineABa = -1; cineABb = -1;
            cineHudShow("🔁  Repetição desligada");
        }
    }
    void cineFillPlayerSection(final LinearLayout body, final String section) {
        body.addView(cineSettingHead("🎬  Player"));
        body.addView(cineSettingRow("Proporção: " + cineAspectLabel() + "  (OK muda)", false,
            new View.OnClickListener() { public void onClick(View v) {
                cineCycleAspect(); cineOpenSettings(section); }}));
        body.addView(cineSettingRow("Pular abertura/resumo (+85s)", false,
            new View.OnClickListener() { public void onClick(View v) {
                cineCloseSettings();
                cineSeekPreview(cineEffectivePos() + 85000, 85000); }}));
        body.addView(cineSettingRow(cineABa < 0 ? "Repetir trecho: marcar início (A)"
                : cineABb < 0 ? "Repetir trecho: marcar fim (B)  ·  A=" + fmtTime(cineABa)
                : "Repetir trecho A-B ligado (" + fmtTime(cineABa) + "→"
                    + fmtTime(cineABb) + "): desligar", false,
            new View.OnClickListener() { public void onClick(View v) {
                cineToggleAB(); cineOpenSettings(section); }}));
        body.addView(cineSettingRow("Travar tela", false,
            new View.OnClickListener() { public void onClick(View v) {
                cineCloseSettings(); cineSetLocked(true); }}));
        if (PHONE) body.addView(cineSettingRow("Miniatura flutuante (PiP)", false,
            new View.OnClickListener() { public void onClick(View v) {
                cineCloseSettings(); cineEnterPip(); }}));
        body.addView(cineSettingRow("Capturar tela (salva em Pictures/LilHub)", false,
            new View.OnClickListener() { public void onClick(View v) {
                cineCloseSettings(); cineScreenshot(); }}));
        body.addView(cineSettingHead("ℹ  Informações"));
        body.addView(tv(cineSourceLabel(), 15, 0xFFB7E4C7, false));
        StringBuilder info = new StringBuilder();
        try {
            for (androidx.media3.common.Tracks.Group g
                    : player.getCurrentTracks().getGroups()) {
                for (int i = 0; i < g.length; i++) {
                    if (!g.isTrackSelected(i)) continue;
                    androidx.media3.common.Format f = g.getTrackFormat(i);
                    if (g.getType() == androidx.media3.common.C.TRACK_TYPE_VIDEO)
                        info.append("Vídeo: ").append(f.width).append("×").append(f.height)
                            .append("  ·  ").append(f.sampleMimeType)
                            .append(f.bitrate > 0 ? "  ·  " + (f.bitrate / 1000) + " kbps" : "")
                            .append(f.frameRate > 0 ? "  ·  " + Math.round(f.frameRate) + " fps" : "")
                            .append("\n");
                    if (g.getType() == androidx.media3.common.C.TRACK_TYPE_AUDIO)
                        info.append("Áudio: ").append(cineLangName(f.language))
                            .append("  ·  ").append(f.sampleMimeType)
                            .append(f.channelCount > 0 ? "  ·  " + f.channelCount + " canais" : "")
                            .append(f.bitrate > 0 ? "  ·  " + (f.bitrate / 1000) + " kbps" : "")
                            .append("\n");
                }
            }
        } catch (Exception ignored) {}
        info.append("Posição: ").append(fmtTime(cineEffectivePos()))
            .append(" / ").append(fmtTime(Math.max(cineEffectiveDur(), 0)))
            .append("  ·  Velocidade ").append(cineSpeedLabel());
        body.addView(tv(info.toString(), 15, MUT, false), lpM(-2, -2, 0, 6, 0, 0));
    }
    void cineFillSettings(final LinearLayout body, final String section) {
        body.removeAllViews();
        if ("player".equals(section)) cineFillPlayerSection(body, section);
        // ----- AUDIO -----
        body.addView(cineSettingHead("🎧  Faixa de áudio"));
        final CineSource src = cineSourceIdx >= 0 && cineSourceIdx < cineSources.size()
            ? cineSources.get(cineSourceIdx) : null;
        if (cineTranscoded || (src != null && !src.audioTracks.isEmpty())) {
            if (src == null || src.audioTracks.isEmpty()) {
                body.addView(tv("Faixas indisponíveis nesta fonte.", 15, MUT, false));
            } else {
                int curStream = cineAudioOverride >= 0 ? cineAudioOverride
                    : cineLegendado && src.origAudioStream >= 0
                        ? src.origAudioStream : src.audioStream;
                for (final String[] tr : src.audioTracks) {
                    final int idx = Integer.parseInt(tr[0]);
                    String label = cineLangName(tr[1])
                        + (tr[2] == null || tr[2].isEmpty() ? "" : " · " + tr[2])
                        + "  ·  " + tr[3]
                        + (cineCodecCompatible(tr[3]) ? " (direto)" : " (sem decoder)");
                    body.addView(cineSettingRow(label, idx == curStream,
                        new View.OnClickListener() {
                        public void onClick(View v) { cineSelectAudioProbe(src, idx, tr); }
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
                        String label = cineLangName(f.language)
                            + (f.label == null || f.label.isEmpty() ? "" : " · " + f.label)
                            + "  ·  " + (f.sampleMimeType == null ? "" : f.sampleMimeType)
                            + (f.channelCount > 0 ? "  ·  " + f.channelCount + " canais" : "")
                            + (g.isTrackSupported(i) ? "" : "  ·  sem decoder");
                        body.addView(cineSettingRow(label, g.isTrackSelected(i),
                            new View.OnClickListener() {
                            public void onClick(View v) { cineSelectAudioDirect(g, ti); }
                        }));
                    }
                }
            } catch (Exception ignored) {}
            if (!any) {
                body.addView(tv(src != null && !cineResolverBase().isEmpty()
                    ? "Sondando faixas…" : "Faixas indisponíveis nesta fonte.",
                    15, MUT, false));
                if (src != null && !cineResolverBase().isEmpty() && !src.probed) {
                    cineProbe(src, new Cb<Boolean>() { public void ok(Boolean b) {
                        if (cineSettingsOpen) cineOpenSettings(section);
                    }});
                }
            }
        }
        // ----- LEGENDAS -----
        body.addView(cineSettingHead("💬  Legendas"));
        body.addView(cineSettingRow("Desligadas", subMode == 2,
            new View.OnClickListener() { public void onClick(View v) {
                subMode = 2; if (cineSubView != null) cineSubView.setText("");
                try {
                    player.setTrackSelectionParameters(
                        player.getTrackSelectionParameters().buildUpon()
                        .clearOverridesOfType(
                            androidx.media3.common.C.TRACK_TYPE_TEXT)
                        .setTrackTypeDisabled(
                            androidx.media3.common.C.TRACK_TYPE_TEXT, true)
                        .build());
                } catch (Exception ignored) {}
                cineOpenSettings(section);
            }}));
        body.addView(cineSettingRow("Português (externa)", subMode == 0,
            new View.OnClickListener() { public void onClick(View v) {
                subMode = 0; cineLoadSub(true); cineOpenSettings(section);
            }}));
        body.addView(cineSettingRow("Inglês (externa)", subMode == 1,
            new View.OnClickListener() { public void onClick(View v) {
                subMode = 1; cineLoadSub(false); cineOpenSettings(section);
            }}));
        // faixas de legenda embutidas (direto)
        try {
            for (final androidx.media3.common.Tracks.Group g
                    : player.getCurrentTracks().getGroups()) {
                if (g.getType() != androidx.media3.common.C.TRACK_TYPE_TEXT) continue;
                for (int i = 0; i < g.length; i++) {
                    final int ti = i;
                    androidx.media3.common.Format f = g.getTrackFormat(i);
                    body.addView(cineSettingRow("Embutida: " + cineLangName(f.language)
                        + (f.label == null || f.label.isEmpty() ? "" : " · " + f.label),
                        g.isTrackSelected(i), new View.OnClickListener() {
                        public void onClick(View v) {
                            subMode = 3;
                            if (cineSubView != null) cineSubView.setText("");
                            try {
                                player.setTrackSelectionParameters(
                                    player.getTrackSelectionParameters().buildUpon()
                                    .setTrackTypeDisabled(
                                        androidx.media3.common.C.TRACK_TYPE_TEXT, false)
                                    .setOverrideForType(new androidx.media3.common
                                        .TrackSelectionOverride(g.getMediaTrackGroup(), ti))
                                    .build());
                            } catch (Exception ignored) {}
                            toast("Legenda embutida ativada");
                            cineOpenSettings(section);
                        }
                    }));
                }
            }
        } catch (Exception ignored) {}
        body.addView(cineSettingHead("Configurar legenda"));
        final float[] sizes = {19f, 24f, 30f, 36f};
        final String[] sizeNames = {"Pequena", "Média", "Grande", "Extra grande"};
        int curSize = 1;
        for (int i = 0; i < sizes.length; i++)
            if (prefs.getFloat("sub_size", 24f) == sizes[i]) curSize = i;
        final int nextSize = (curSize + 1) % sizes.length;
        body.addView(cineSettingRow("Tamanho: " + sizeNames[curSize] + "  (OK muda)", false,
            new View.OnClickListener() { public void onClick(View v) {
                prefs.edit().putFloat("sub_size", sizes[nextSize]).apply();
                cineApplySubStyle(); cineOpenSettings(section);
            }}));
        final String[] bgNames = {"Sem fundo", "Fundo preto", "Fundo translúcido"};
        final int curBg = prefs.getInt("sub_bg", 0);
        body.addView(cineSettingRow("Fundo: " + bgNames[curBg % 3] + "  (OK muda)", false,
            new View.OnClickListener() { public void onClick(View v) {
                prefs.edit().putInt("sub_bg", (curBg + 1) % 3).apply();
                cineApplySubStyle(); cineOpenSettings(section);
            }}));
        final boolean yellow = prefs.getInt("sub_color", TXT) != TXT;
        body.addView(cineSettingRow("Cor: " + (yellow ? "Amarela" : "Branca") + "  (OK muda)",
            false, new View.OnClickListener() { public void onClick(View v) {
                prefs.edit().putInt("sub_color", yellow ? TXT : 0xFFFFEB3B).apply();
                cineApplySubStyle(); cineOpenSettings(section);
            }}));
        final String[] posNames = {"Baixa", "Média", "Alta"};
        final int curPos = prefs.getInt("sub_pos", 0);
        body.addView(cineSettingRow("Posição: " + posNames[curPos % 3] + "  (OK muda)", false,
            new View.OnClickListener() { public void onClick(View v) {
                prefs.edit().putInt("sub_pos", (curPos + 1) % 3).apply();
                cineApplySubStyle(); cineOpenSettings(section);
            }}));
        LinearLayout sync = row();
        TextView minus = tv("Sincronia −0,5s", 16, TXT, true);
        pad(minus, 20, 13, 20, 13); focusable(minus, CARD, 10);
        minus.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                subOffset -= 500;
                prefs.edit().putLong("sub_offset", subOffset).apply();
                toast("Legenda " + (subOffset / 1000f) + "s");
                cineOpenSettings(section);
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
                cineOpenSettings(section);
            }});
        sync.addView(plus, lpM(0, -2, 8, 5, 0, 5));
        ((LinearLayout.LayoutParams) plus.getLayoutParams()).weight = 1;
        body.addView(sync);
        body.addView(tv("Sincronia atual: " + (subOffset / 1000f) + "s", 14, MUT, false),
            lpM(-2, -2, 4, 2, 0, 0));
        // ----- VELOCIDADE -----
        body.addView(cineSettingHead("⏩  Velocidade"));
        final float[] speeds = {0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f};
        for (final float sp : speeds) {
            body.addView(cineSettingRow(sp == 1f ? "Normal (1x)" : sp + "x",
                cineSpeed == sp, new View.OnClickListener() {
                public void onClick(View v) {
                    cineSpeed = sp;
                    prefs.edit().putFloat("jam_speed", sp).apply();
                    try { player.setPlaybackSpeed(sp); } catch (Exception ignored) {}
                    if (cineSpeedBtn != null)
                        cineSpeedBtn.setText(cineClassicStyle ? cineSpeedLabel()
                            : "Velocidade " + cineSpeedLabel());
                    toast("Velocidade " + cineSpeedLabel());
                    cineOpenSettings(section);
                }
            }));
        }
        if (!"player".equals(section)) cineFillPlayerSection(body, section);
    }
    void cineSelectAudioDirect(final androidx.media3.common.Tracks.Group g, final int ti) {
        if (!g.isTrackSupported(ti)) {
            // Codec sem decoder aqui (AC3/DTS): sonda e converte pelo PC
            // com a faixa equivalente.
            final CineSource src = cineSourceIdx >= 0 && cineSourceIdx < cineSources.size()
                ? cineSources.get(cineSourceIdx) : null;
            if (src == null || cineResolverBase().isEmpty()) {
                toast("Esta faixa não toca direto neste aparelho e o PC não está configurado.");
                return;
            }
            final String wantLang = g.getTrackFormat(ti).language;
            showLoading();
            cineProbe(src, new Cb<Boolean>() { public void ok(Boolean b) {
                int pick = -1;
                for (String[] tr : src.audioTracks)
                    if (tr[1] != null && tr[1].equalsIgnoreCase(
                            wantLang == null ? "" : wantLang)) {
                        pick = Integer.parseInt(tr[0]); break;
                    }
                if (pick < 0 && !src.audioTracks.isEmpty())
                    pick = Integer.parseInt(src.audioTracks.get(
                        Math.min(ti, src.audioTracks.size() - 1))[0]);
                cineAudioOverride = pick;
                cineCloseSettings();
                cinePlayTranscoded(src, cineEffectivePos());
            }});
            return;
        }
        try {
            player.setTrackSelectionParameters(player.getTrackSelectionParameters()
                .buildUpon().setOverrideForType(new androidx.media3.common
                    .TrackSelectionOverride(g.getMediaTrackGroup(), ti)).build());
            toast("Áudio: " + cineLangName(g.getTrackFormat(ti).language));
        } catch (Exception e) { toast("Não consegui trocar a faixa."); }
        cineCloseSettings();
    }
    void cineSelectAudioProbe(CineSource src, int streamIdx, String[] tr) {
        cineAudioOverride = streamIdx;
        toast("Áudio: " + cineLangName(tr[1]));
        cineCloseSettings();
        if (PHONE && !cineCodecCompatible(tr[3])) {
            toast("Esta faixa (" + tr[3] + ") não toca neste celular sem PC.");
            return;
        }
        if (cineTranscoded || !cineCodecCompatible(tr[3])) {
            // Reinicia o stream convertido no ponto atual, nova faixa.
            cinePlayTranscoded(src, cineEffectivePos());
        } else {
            // AAC direto mas tocando convertido: volta pro direto.
            cinePlayDirect(src, cineEffectivePos());
        }
    }
    void cineNextEpisode() {
        if (cineItem == null || !"series".equals(cineItem.kind2)) return;
        boolean pastCur = false;
        for (CineEp ep : cineEpisodes) {
            if (ep.season == cineSeason && ep.episode == cineEpisode) {
                pastCur = true; continue;
            }
            if (pastCur) {
                toast("Próximo episódio: T" + ep.season + ":E" + ep.episode + " " + ep.name);
                cineSaveProgress();
                cinePlay(cineItem, ep.season, ep.episode, 0, false);
                return;
            }
        }
        toast("Próximo episódio não encontrado no catálogo.");
    }
    void cineCycleSubs() {
        // Dublado: legenda comeca desligada; ciclo off -> PT -> EN.
        subMode = subMode == 2 ? 0 : subMode == 0 ? 1 : 2;
        if (cineSubBtn != null)
            cineSubBtn.setText(cineClassicStyle ? "Legendas" : "💬  Legendas");
        if (subMode != 2) cineLoadSub(subMode == 0);
        else if (cineSubView != null) cineSubView.setText("");
    }
    void cineFetchSubtitles() {
        if (cineItem != null && nz(cineItem.kind2).startsWith("pluto-")) return;
        subUrls.clear(); subTimes = new ArrayList<>(); subTexts = new ArrayList<>();
        int subDef = prefs.getInt("set_sub_default", 0);
        subMode = subDef == 1 ? 0 : subDef == 2 ? 2 : (cineLegendado ? 0 : 2); subOffset = prefs.getLong("sub_offset", 0);
        if (cineItem == null || "archive".equals(cineItem.kind2)) return;
        String id = "series".equals(cineItem.kind2)
            ? cineItem.id + ":" + cineSeason + ":" + cineEpisode : cineItem.id;
        getJson("https://opensubtitles-v3.strem.io/subtitles/" + cineItem.kind2 + "/" + id + ".json",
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
                android.util.Log.i("LilHub", "lilcine legendas=" + subUrls.size());
                if (cineLegendado && subMode == 0) cineLoadSub(true);
            }});
    }
    void cineLoadSub(final boolean pt) {
        String[] pick = null;
        for (String[] u : subUrls) {
            if (pt && (u[0].equals("pob") || u[0].equals("por"))) { pick = u; break; }
            if (!pt && u[0].equals("eng")) { pick = u; break; }
        }
        if (pick == null && pt) { // sem PT: cai pro EN avisando
            for (String[] u : subUrls) if (u[0].equals("eng")) { pick = u; break; }
            if (pick != null) toast("Sem legenda PT nesta fonte, usando EN");
        }
        if (pick == null) { if (cineSubView != null) cineSubView.setText(""); return; }
        final String[] fp = pick;
        net.execute(new Runnable() { public void run() {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(fp[1]).openConnection();
                c.setConnectTimeout(12000); c.setReadTimeout(20000);
                c.setRequestProperty("User-Agent", "Mozilla/5.0 LilHub/1.0");
                byte[] data = readAll(c.getInputStream());
                String charset = fp[2] != null && fp[2].toUpperCase(Locale.ROOT).contains("1252")
                    ? "windows-1252" : "UTF-8";
                final String srt = new String(data, charset);
                ui.post(new Runnable() { public void run() { parseSrt(srt); } });
            } catch (Exception e) {
                android.util.Log.e("LilHub", "legenda falhou " + e.getMessage());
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
        android.util.Log.i("LilHub", "lilcine legenda linhas=" + times.size());
    }

    // ---------- continuar assistindo ----------
    JSONArray cineContinueArr() {
        try { return new JSONArray(prefs.getString("jam_continue", "[]")); }
        catch (Exception e) { return new JSONArray(); }
    }
    boolean cineOwnContinue(JSONObject o) {
        String prof = o.optString("profile");
        return prof.isEmpty() || taste == null || prof.equals(taste.profileId());
    }
    long cineSavedPos(Item it, int season, int episode) {
        if (it == null || nz(it.id).isEmpty()) return 0;
        JSONArray a = cineContinueArr();
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o != null && cineOwnContinue(o) && o.optString("id").equals(it.id)
                    && o.optInt("season") == season && o.optInt("episode") == episode)
                return o.optLong("pos", 0);
        }
        return 0;
    }
    long cineSavedDur(Item it, int season, int episode) {
        if (it == null || nz(it.id).isEmpty()) return 0;
        JSONArray a = cineContinueArr();
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o != null && cineOwnContinue(o) && o.optString("id").equals(it.id)
                    && o.optInt("season") == season && o.optInt("episode") == episode)
                return o.optLong("dur", 0);
        }
        return 0;
    }
    List<Item> cineContinueItems() {
        List<Item> out = new ArrayList<>();
        JSONArray a = cineContinueArr();
        for (int i = 0; i < a.length() && out.size() < 15; i++) {
            JSONObject o = a.optJSONObject(i);
            if (o == null || !cineOwnContinue(o)) continue;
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
    void cineSaveProgress() {
        if (cineItem == null || !nowKind.equals("cine")) return;
        long pos = cineEffectivePos(), dur = cineEffectiveDur();
        JSONArray old = cineContinueArr();
        JSONArray a = new JSONArray();
        boolean finished = dur > 0 && pos > dur * 0.95;
        if (pos > 60000 && !finished) {
            try {
                JSONObject o = new JSONObject();
                o.put("id", cineItem.id); o.put("type", cineItem.kind2);
                o.put("title", cineItem.title); o.put("image", cineItem.image);
                o.put("backdrop", cineItem.backdrop == null ? "" : cineItem.backdrop);
                o.put("season", cineSeason); o.put("episode", cineEpisode);
                o.put("profile", taste == null ? "" : taste.profileId());
                o.put("pos", pos); o.put("dur", dur);
                o.put("extra", cineItem.extra == null ? "" : cineItem.extra);
                o.put("extra2", cineItem.extra2 == null ? "" : cineItem.extra2);
                a.put(o);
            } catch (Exception ignored) {}
        }
        for (int i = 0; i < old.length() && a.length() < 20; i++) {
            JSONObject o = old.optJSONObject(i);
            if (o == null) continue;
            if (o.optString("id").equals(cineItem.id)
                    && o.optInt("season") == cineSeason && o.optInt("episode") == cineEpisode) {
                // Fonte falhou antes de tocar (pos ~0): mantem o
                // continuar antigo. Reassistindo do inicio (pos real
                // mas <60s): apaga o velho, senao o Continuar pula
                // de volta pra posicao antiga.
                if (pos <= 5000 && !finished) a.put(o);
                continue;
            }
            a.put(o);
        }
        prefs.edit().putString("jam_continue", a.toString()).apply();
        // Tempo assistido alimenta o gosto (peso pequeno por salvamento).
        if (taste != null && pos > 60000)
            taste.recordVideo(cineItem.id, cineItem.title, cineItem.extra,
                cineItem.kind2, finished ? 2.0 : 0.15);
    }
    void cineOnEnded() {
        cineSaveProgress(); // >95% sai do continuar
        if (prefs.getBoolean("set_auto_episode", true)
                && cineItem != null && "pluto-series".equals(cineItem.kind2)) {
            for (int i = 0; i < plutoEpOrder.size(); i++) {
                int[] cur = plutoEpOrder.get(i);
                if (cur[0] == cineSeason && cur[1] == cineEpisode
                        && i + 1 < plutoEpOrder.size()) {
                    int[] nxt = plutoEpOrder.get(i + 1);
                    toast("Próximo episódio: T" + nxt[0] + ":E" + nxt[1]);
                    plutoPlay(cineItem, nxt[0], nxt[1], 0);
                    return;
                }
            }
        }
        if (prefs.getBoolean("set_auto_episode", true)
                && cineItem != null && "series".equals(cineItem.kind2)) {
            boolean pastCur = false;
            for (CineEp ep : cineEpisodes) {
                if (ep.season == cineSeason && ep.episode == cineEpisode) {
                    pastCur = true; continue;
                }
                boolean next = pastCur;
                if (next) {
                    toast("Próximo episódio: T" + ep.season + ":E" + ep.episode + " " + ep.name);
                    cinePlay(cineItem, ep.season, ep.episode, 0, false);
                    return;
                }
            }
        }
        toast("Fim. Voltando ao título.");
        cinePlayerOpen = false;
        closeOverlay();
        if (cineItem != null) showJamDetail(cineItem); else showLilCine();
    }


    // ---------- teclas ----------
    @Override public boolean onKeyDown(int code, KeyEvent e) {
        View focused = getCurrentFocus();
        boolean overlayOpen = overlayHost.getVisibility() == View.VISIBLE;
        // Trava de seguranca: se por qualquer caminho o foco estiver
        // atras do overlay, a seta traz o foco pra dentro e nao mexe
        // em nada atras.
        if (overlayOpen && !cinePlayerOpen && focused != null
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
        if (!overlayOpen && screen.equals("lilcine") && focused != null && !PHONE) {
            boolean inHero = cineHeroFrame != null && isDescendant(focused, cineHeroFrame);
            if (code == KeyEvent.KEYCODE_DPAD_UP && inHero) {
                if (searchBarPill != null) { searchBarPill.requestFocus(); return true; }
            }
            if (code == KeyEvent.KEYCODE_DPAD_DOWN && focused == searchBarPill) {
                if (cineHeroPlay != null) { cineHeroPlay.requestFocus(); return true; }
            }
            if (code == KeyEvent.KEYCODE_DPAD_DOWN && inHero) {
                if (cineFirstPoster != null && cineFirstPoster.isAttachedToWindow()) {
                    cineFirstPoster.requestFocus(); return true;
                }
            }
            if (code == KeyEvent.KEYCODE_DPAD_UP && isDescendant(focused, content) && !inHero) {
                View up = focused.focusSearch(View.FOCUS_UP);
                if (up == null || !isDescendant(up, content)
                        || (cineHeroFrame != null && isDescendant(up, cineHeroFrame))) {
                    if (cineHeroPlay != null) { cineHeroPlay.requestFocus(); return true; }
                }
            }
        }
        // Subir pro buscar direto: um cima do destaque/conteudo chega
        // na busca do menu, sem paradas intermediarias (2-3 cimas).
        if (!overlayOpen && code == KeyEvent.KEYCODE_DPAD_UP && focused != null
                && searchBarPill != null && searchBarHost.getVisibility() == View.VISIBLE
                && isDescendant(focused, content)) {
            boolean inHero = screen.equals("lilcine") && cineHeroFrame != null
                && isDescendant(focused, cineHeroFrame);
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
        if (cinePlayerOpen && overlayHost.getVisibility() == View.VISIBLE) {
            if (cineLocked) {
                if (code == KeyEvent.KEYCODE_BACK
                        || code == KeyEvent.KEYCODE_DPAD_CENTER
                        || code == KeyEvent.KEYCODE_ENTER) {
                    cineSetLocked(false); cineBackAt = 0;
                }
                return true;
            }
            if (cineSettingsOpen) {
                if (code == KeyEvent.KEYCODE_BACK) { cineBackPressed(); return true; }
                if (code >= KeyEvent.KEYCODE_DPAD_UP
                        && code <= KeyEvent.KEYCODE_DPAD_RIGHT && focused != null) {
                    int dir = code == KeyEvent.KEYCODE_DPAD_UP ? View.FOCUS_UP
                        : code == KeyEvent.KEYCODE_DPAD_DOWN ? View.FOCUS_DOWN
                        : code == KeyEvent.KEYCODE_DPAD_LEFT ? View.FOCUS_LEFT
                        : View.FOCUS_RIGHT;
                    View nxt = focused.focusSearch(dir);
                    if (nxt == null || cineSettingsPanel == null
                            || !isDescendant(nxt, cineSettingsPanel)) return true;
                }
                return super.onKeyDown(code, e);
            }
            if (code == KeyEvent.KEYCODE_BACK) { cineBackPressed(); return true; }
            boolean ctrlHidden = cineControls != null && cineControls.getVisibility() != View.VISIBLE;
            boolean okKey = code == KeyEvent.KEYCODE_DPAD_CENTER
                || code == KeyEvent.KEYCODE_ENTER;
            if (ctrlHidden) {
                // Controles escondidos: ◀ ▶ = -/+10s; OK e o "clique"
                // do gesto (1x mostra, 2x fecha); outra seta mostra.
                if (code == KeyEvent.KEYCODE_DPAD_LEFT) {
                    cineShowControls(); cineSeekNudge(-1, e.getRepeatCount()); return true;
                }
                if (code == KeyEvent.KEYCODE_DPAD_RIGHT) {
                    cineShowControls(); cineSeekNudge(1, e.getRepeatCount()); return true;
                }
                if (okKey) { cineGestureClick(); return true; }
                cineShowControls(); return true;
            }
            // Segundo clique do gesto fecha mesmo com o foco ja de
            // volta num botao (o 1o clique mostrou os controles).
            if (okKey && cineLastGestureAt > 0
                    && System.currentTimeMillis() - cineLastGestureAt < 500) {
                cineGestureClick(); return true;
            }
            // OK na barra de progresso = clique do gesto (esconde;
            // outro OK em seguida fecha). OK nos botoes ativa o botao.
            if (okKey && focused != null && focused == cineSeek) {
                cineGestureClick(); return true;
            }
            // Barra focada: setas = seek fino de 10s, segurar acelera
            // (sem o incremento fixo de 30s do SeekBar).
            if (focused != null && focused == cineSeek
                    && (code == KeyEvent.KEYCODE_DPAD_LEFT
                        || code == KeyEvent.KEYCODE_DPAD_RIGHT)) {
                cineShowControls();
                cineSeekNudge(code == KeyEvent.KEYCODE_DPAD_LEFT ? -1 : 1,
                    e.getRepeatCount());
                return true;
            }
            cineShowControls(); // renova o tempo visivel a cada tecla
        }
        boolean tvPlayer = overlayHost.getVisibility() == View.VISIBLE && nowKind.equals("tv");
        if (tvPlayer && (code == KeyEvent.KEYCODE_DPAD_RIGHT || code == KeyEvent.KEYCODE_CHANNEL_UP)) { tvZap(1); return true; }
        if (tvPlayer && (code == KeyEvent.KEYCODE_DPAD_LEFT || code == KeyEvent.KEYCODE_CHANNEL_DOWN)) { tvZap(-1); return true; }
        if (code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || code == KeyEvent.KEYCODE_MEDIA_PLAY
                || code == KeyEvent.KEYCODE_MEDIA_PAUSE) { if (!nowKind.isEmpty()) { togglePlay(); return true; } }
        if (code == KeyEvent.KEYCODE_MEDIA_NEXT) { if (nowKind.equals("music")) nextSong(false); else if (nowKind.equals("tv")) tvZap(1); return true; }
        if (code == KeyEvent.KEYCODE_MEDIA_PREVIOUS) { if (nowKind.equals("music")) prevSong(); else if (nowKind.equals("tv")) tvZap(-1); return true; }
        if (code == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD && nowKind.equals("cine")) {
            cineSeekNudge(1, e.getRepeatCount()); return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_REWIND && nowKind.equals("cine")) {
            cineSeekNudge(-1, e.getRepeatCount()); return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD && nowKind.equals("music")) {
            player.seekTo(player.getCurrentPosition() + 10000); return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_REWIND && nowKind.equals("music")) {
            player.seekTo(Math.max(0, player.getCurrentPosition() - 10000)); return true;
        }
        return super.onKeyDown(code, e);
    }
    @Override public boolean onKeyUp(int code, KeyEvent e) {
        if (cinePlayerOpen && (code == KeyEvent.KEYCODE_DPAD_LEFT
                || code == KeyEvent.KEYCODE_DPAD_RIGHT
                || code == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD
                || code == KeyEvent.KEYCODE_MEDIA_REWIND))
            cineSeekRelease();
        return super.onKeyUp(code, e);
    }
}
