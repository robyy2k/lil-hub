package com.lilgoat.jammifytv;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.media.MediaMetadata;
import android.media.Rating;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Servico em primeiro plano do celular: mantem a musica tocando
 *  com a tela apagada / fora do app.
 *
 *  Notificacao conceito "Fundo da capa" (escolha dele): MediaSession
 *  + MediaStyle, capa como arte grande e cor dominante da capa
 *  tingindo o cartao (Android 12+ tinge os controles de midia pela
 *  arte; setColorized cobre os anteriores). Controles: aleatorio,
 *  anterior, tocar/pausar, proxima, repetir -- e curtir como acao
 *  personalizada da sessao (aparece nos controles de midia quando
 *  o sistema tem espaco). Barra de progresso vem do PlaybackState
 *  (posicao + duracao nos metadados), igual Spotify/YT Music.
 *
 *  Causa raiz da musica parando em segundo plano: o player
 *  vivia so na Activity e o onDestroy liberava tudo; este
 *  servico era so a notificacao. Agora o player e RETIDO
 *  aqui (contexto do app, sem Activity): Activity nova
 *  reusa o mesmo player/faixa, e sem Activity viva os
 *  botoes basicos agem direto nele. Fila/resolucao seguem
 *  na MainActivity (proxima/anterior relancam e ela
 *  executa o comando pendente ao abrir). */
public class MusicService extends Service {
    public interface Controls {
        void onToggle();
        void onNext();
        void onPrev();
        void onStop();
        void onShuffle();
        void onRepeat();
        void onLike();
        void onSeek(long posMs);
    }
    public static Controls controls;
    /** Player retido pelo servico: sobrevive a Activity
     *  (recriacao/morte em segundo plano) enquanto a musica
     *  quer tocar. Sair de verdade/parar libera. */
    public static volatile
        androidx.media3.exoplayer.ExoPlayer retainedPlayer;
    public static volatile String retainedSongId = "";
    /** Comando que precisa da fila (next/prev/shuffle/
     *  repeat/like) pedido sem Activity viva. */
    public static volatile String pendingAction = "";
    /** A MainActivity consulta pra saber se o servico esta vivo:
     *  morto com musica tocando, ela religa o foreground. */
    public static volatile boolean running = false;

    MediaSession session;
    String curTitle = "Lil Hub", curArtist = "", curAlbum = "", curImage = "";
    boolean curPlaying = true, curBuffering = false;
    boolean hasSong = false, stoppedByUser = false;
    boolean curShuffle = false, curLiked = false;
    int curRepeat = 0;
    long curPos = 0, curDur = 0;
    long curPosAt = 0; // elapsedRealtime de curPos (extrapola)
    PowerManager.WakeLock wakeLock;
    WifiManager.WifiLock wifiLock;
    final Handler handler = new Handler(Looper.getMainLooper());
    // Enquanto toca: grava a posicao a cada 15s (retomada do
    // ponto certo se o sistema matar o processo) e reafirma
    // foreground/locks a cada minuto.
    int heartbeatCount = 0;
    final Runnable heartbeat = new Runnable() {
        public void run() {
            try { heartbeatInner(); } catch (Throwable ignored) {
                handler.postDelayed(this, 15000);
            }
        }
        void heartbeatInner() {
            if (!curPlaying) return;
            persistState();
            updateLocks();
            // A cada ~1 min reafirma notificacao/foreground:
            // OEM agressivo nao ve o servico como abandonado.
            if (++heartbeatCount >= 4) {
                heartbeatCount = 0;
                publish(); // publish reagenda o heartbeat
                return;
            }
            handler.postDelayed(this, 15000);
        }
    };
    long effectivePos() {
        return AndroidBlocksCore.extrapolatedPos(curPos, curPosAt,
            SystemClock.elapsedRealtime(), curDur, curPlaying,
            curBuffering);
    }
    @Override public void onLowMemory() {
        super.onLowMemory();
        onTrimMemory(android.content.ComponentCallbacks2
            .TRIM_MEMORY_RUNNING_CRITICAL);
    }
    // Pressao de memoria vista pelo servico (trim): capa da
    // notificacao encolhe antes de o sistema matar o processo
    // no celular fraco. So a arte encolhe; musica e sessao nao.
    volatile int memPressure = AndroidBlocksCore.PRESSURE_NONE;
    volatile int artGen = 0;
    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        try {
            memPressure = AndroidBlocksCore.pressureFromTrim(level);
            int px = AndroidBlocksCore.notificationArtPx(memPressure);
            if (art != null && (art.getWidth() > px
                    || art.getHeight() > px)) {
                double k = (double) px
                    / Math.max(art.getWidth(), art.getHeight());
                Bitmap small = Bitmap.createScaledBitmap(art,
                    Math.max(1, (int) Math.round(
                        art.getWidth() * k)),
                    Math.max(1, (int) Math.round(
                        art.getHeight() * k)), true);
                if (small != art) {
                    Bitmap old = art;
                    art = small;
                    try { old.recycle(); }
                    catch (Exception ignored) {}
                }
                publish();
            }
        } catch (Throwable ignored) {}
    }
    // CPU + Wi-Fi acordados enquanto a musica quer tocar,
    // segurados pelo SERVICO (sobrevive a tela/activity): sem
    // o WifiLock o Wi-Fi dormia com a tela apagada e a musica
    // caia em segundo plano no Samsung.
    void updateLocks() {
        try {
            if (curPlaying) {
                if (wakeLock == null) {
                    PowerManager pm = (PowerManager)
                        getSystemService(POWER_SERVICE);
                    if (pm != null) {
                        wakeLock = pm.newWakeLock(
                            PowerManager.PARTIAL_WAKE_LOCK,
                            "LilHub:musica-servico");
                        wakeLock.setReferenceCounted(false);
                    }
                }
                if (wakeLock != null && !wakeLock.isHeld())
                    wakeLock.acquire(12L * 60 * 60 * 1000);
                if (wifiLock == null) {
                    WifiManager wm = (WifiManager)
                        getApplicationContext()
                            .getSystemService(WIFI_SERVICE);
                    if (wm != null) {
                        // HIGH_PERF de proposito: o modo de baixa
                        // latencia so vale com tela acesa/app na
                        // frente; musica em segundo plano precisa
                        // do radio acordado com a tela apagada.
                        int mode =
                            WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                        wifiLock = wm.createWifiLock(mode,
                            "LilHub:musica-wifi");
                        wifiLock.setReferenceCounted(false);
                    }
                }
                if (wifiLock != null && !wifiLock.isHeld())
                    wifiLock.acquire();
            } else {
                if (wakeLock != null && wakeLock.isHeld())
                    wakeLock.release();
                if (wifiLock != null && wifiLock.isHeld())
                    wifiLock.release();
            }
        } catch (Exception ignored) {}
    }
    Bitmap art;
    String artUrl = "";
    int artColor = 0xFF12261A;

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        running = true;
        session = new MediaSession(this, "LilHub");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { if (!curPlaying) fire("toggle"); }
            @Override public void onPause() { if (curPlaying) fire("toggle"); }
            @Override public void onSkipToNext() { fire("next"); }
            @Override public void onSkipToPrevious() { fire("prev"); }
            @Override public void onStop() { fire("stop"); }
            @Override public void onSeekTo(long pos) {
                curPos = Math.max(0, pos);
                curPosAt = SystemClock.elapsedRealtime();
                if (controls != null) controls.onSeek(curPos);
                else if (retainedPlayer != null) {
                    try { retainedPlayer.seekTo(curPos); }
                    catch (Throwable ignored) {}
                    persistState();
                } else {
                    // Sem Activity viva: guarda o ponto e
                    // relanca retomando dele, em vez de mover
                    // so a sessao e dessincronizar do audio.
                    persistState();
                    launchAppToResume();
                }
                publish();
            }
            @Override public void onSetRating(Rating rating) { fire("like"); }
            @Override public void onCustomAction(String action, Bundle extras) {
                fire(action);
            }
        });
        session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS
            | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.putExtra("auto_resume", true);
        session.setSessionActivity(PendingIntent.getActivity(this, 0, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        session.setActive(true);
    }

    void fire(String action) {
      try {
        if (controls == null) {
            if ("stop".equals(action)) {
                stoppedByUser = true; hasSong = false;
                curPlaying = false; updateLocks();
                handler.removeCallbacks(heartbeat);
                pendingAction = "";
                try {
                    if (retainedPlayer != null)
                        retainedPlayer.pause();
                } catch (Throwable ignored) {}
                getSharedPreferences("lilhub", MODE_PRIVATE).edit()
                    .putBoolean("sync_music_was_playing", false).apply();
                stopForeground(true); stopSelf();
            } else if (retainedPlayer != null
                    && ("toggle".equals(action)
                        || "play".equals(action)
                        || "pause".equals(action))) {
                // Sem Activity: play/pause direto no player
                // retido (foco de audio do Media3 vale igual).
                boolean want = "play".equals(action)
                    || ("toggle".equals(action) && !curPlaying);
                curPlaying = want;
                curBuffering = false;
                curPosAt = SystemClock.elapsedRealtime();
                if (want) retainedPlayer.play();
                else retainedPlayer.pause();
                getSharedPreferences("lilhub", MODE_PRIVATE)
                    .edit().putBoolean(
                        "sync_music_was_playing", want)
                    .apply();
                persistState(); publish();
            } else {
                // Next/prev/shuffle/repeat/like precisam da
                // fila: guarda o comando e relanca retomando;
                // a MainActivity executa ao abrir. Processo
                // morto idem (retomada da mesma faixa/minuto).
                pendingAction = action;
                launchAppToResume();
            }
            return;
        }
        if (action.equals("toggle")) controls.onToggle();
        else if (action.equals("next")) controls.onNext();
        else if (action.equals("prev")) controls.onPrev();
        else if (action.equals("shuffle")) controls.onShuffle();
        else if (action.equals("repeat")) controls.onRepeat();
        else if (action.equals("like")) controls.onLike();
        else if (action.equals("stop")) {
            stoppedByUser = true; hasSong = false;
            pendingAction = "";
            curPlaying = false; updateLocks();
            handler.removeCallbacks(heartbeat);
            controls.onStop();
            stopForeground(true);
            stopSelf();
        }
      } catch (Throwable ignored) {
        // Botao da notificacao/sessao nunca derruba o servico:
        // estado atual republicado e a musica segue.
        try { publish(); } catch (Throwable ignored2) {}
      }
    }

    void launchAppToResume() {
        try {
            Intent open = new Intent(this, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            open.putExtra("auto_resume", true);
            startActivity(open);
        } catch (Exception ignored) {
            // Abertura em segundo plano barrada: a notificacao
            // continua viva e tocar nela retoma do mesmo ponto.
        }
    }
    void persistState() {
        try {
            getSharedPreferences("lilhub", MODE_PRIVATE).edit()
                .putString("sync_svc_title", curTitle)
                .putString("sync_svc_artist", curArtist)
                .putString("sync_svc_album", curAlbum)
                .putString("sync_svc_image", curImage)
                .putLong("sync_svc_pos", effectivePos())
                .putLong("sync_svc_dur", curDur)
                .apply();
        } catch (Exception ignored) {}
    }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        try { return onStartCommandInner(intent, flags, startId); }
        catch (Throwable ignored) {
            try { publish(); } catch (Throwable ignored2) {}
            return YtmPlaylistCore.sticky(curPlaying,
                stoppedByUser)
                ? START_STICKY : START_NOT_STICKY;
        }
    }
    int onStartCommandInner(Intent intent, int flags, int startId) {
        // Restart pelo sistema (START_STICKY) vem sem intent:
        // o processo foi morto em segundo plano (v2.37.10, era a
        // musica parando do nada). Se estava tocando, mantem a
        // notificacao em foreground e relanca o app retomando a
        // mesma faixa/minuto -- antes o servico se encerrava e a
        // musica morria de vez. Pausado/parado nao ressuscita.
        if (intent == null) {
            if (controls == null) {
                android.content.SharedPreferences sp =
                    getSharedPreferences("lilhub", MODE_PRIVATE);
                if (!sp.getBoolean("sync_music_was_playing", false)) {
                    stopForeground(true);
                    stopSelf();
                    return START_NOT_STICKY;
                }
                curTitle = sp.getString("sync_svc_title", "Lil Hub");
                curArtist = sp.getString("sync_svc_artist", "");
                curAlbum = sp.getString("sync_svc_album", "");
                curPos = Math.max(0, sp.getLong("sync_svc_pos", 0));
                curDur = Math.max(0, sp.getLong("sync_svc_dur", 0));
                curPlaying = true; curBuffering = true;
                hasSong = true; stoppedByUser = false;
                String img = sp.getString("sync_svc_image", "");
                if (img != null && !img.isEmpty() && !img.equals(curImage)) {
                    curImage = img; loadArt(img);
                }
                publish();
                launchAppToResume();
                return START_STICKY;
            }
            publish();
            return YtmPlaylistCore.sticky(curPlaying,
                stoppedByUser)
                ? START_STICKY : START_NOT_STICKY;
        }
        String action = intent.getStringExtra("action");
        if (action != null && !action.isEmpty()) {
            fire(action);
            // Parar pelo usuario nunca ressuscita.
            if (action.equals("stop")) return START_NOT_STICKY;
            // Acao de botao: a MainActivity manda um novo intent com o
            // estado atualizado em seguida; publica o atual por ora.
            publish();
            return YtmPlaylistCore.sticky(curPlaying,
                stoppedByUser)
                ? START_STICKY : START_NOT_STICKY;
        }
        String t = intent.getStringExtra("title");
        if (t != null && !t.isEmpty()) {
            curTitle = t; hasSong = true;
            stoppedByUser = false;
        }
        String a = intent.getStringExtra("artist");
        curArtist = a == null ? "" : a;
        String al = intent.getStringExtra("album");
        curAlbum = al == null ? "" : al;
        curPlaying = intent.getBooleanExtra("playing", true);
        curBuffering = intent.getBooleanExtra("buffering", false);
        curShuffle = intent.getBooleanExtra("shuffle", false);
        curRepeat = intent.getIntExtra("repeat", 0);
        curLiked = intent.getBooleanExtra("liked", false);
        curPos = Math.max(0, intent.getLongExtra("pos", 0));
        curPosAt = SystemClock.elapsedRealtime();
        curDur = Math.max(0, intent.getLongExtra("dur", 0));
        String img = intent.getStringExtra("image");
        if (img == null) img = "";
        if (!img.equals(curImage)) {
            curImage = img;
            art = null; artUrl = "";
            loadArt(img);
        }
        persistState();
        publish();
        // Tocando (inclui buffering/resolvendo): se o sistema
        // matar o servico, ele volta. Pausado: nao ressuscita.
        return YtmPlaylistCore.sticky(curPlaying,
                stoppedByUser)
                ? START_STICKY : START_NOT_STICKY;
    }

    @Override public void onTaskRemoved(Intent rootIntent) {
        // Arrastar o app dos recentes nao para a musica
        // (stopWithTask=false no manifesto): reafirma
        // foreground/locks/posicao na hora, alguns OEMs
        // tentam matar o processo logo depois do swipe.
        // Pausado/parado nao ressuscita.
        if (YtmPlaylistCore.reassertOnTaskRemoved(
                curPlaying, stoppedByUser)) {
            persistState();
            updateLocks();
            publish();
        }
        super.onTaskRemoved(rootIntent);
    }

    /** Baixa a capa fora da thread principal e republica tingindo o
     *  cartao com a cor dominante dela. */
    void loadArt(final String urlIn) {
        final String url =
            YtmPlaylistCore.castSafeImage(urlIn);
        if (url.isEmpty()) return;
        final int gen = ++artGen;
        new Thread(new Runnable() { public void run() {
            // Capa compacta com backoff: falha de rede nao vira
            // rajada nem thread acumulada; troca de faixa
            // invalida a busca antiga pela geracao.
            for (int attempt = 0;
                    AndroidBlocksCore.shouldRetry(attempt, 3);
                    attempt++) {
                if (gen != artGen || !url.equals(YtmPlaylistCore.castSafeImage(curImage))) return;
                Bitmap bmp = fetchArt(url);
                if (bmp != null) {
                    if (gen != artGen || !url.equals(YtmPlaylistCore.castSafeImage(curImage)))
                        return;
                    Bitmap oldArt = art;
                    art = bmp; artUrl = url;
                    if (oldArt != null && oldArt != bmp) {
                        try { oldArt.recycle(); }
                        catch (Exception ignored) {}
                    }
                    artColor = dominantColor(bmp);
                    handler.post(new Runnable() {
                        public void run() {
                            if (gen == artGen
                                    && url.equals(YtmPlaylistCore.castSafeImage(curImage)))
                                publish();
                        }});
                    return;
                }
                if (!AndroidBlocksCore.shouldRetry(attempt + 1, 3))
                    return;
                try {
                    Thread.sleep(AndroidBlocksCore.backoffMs(
                        attempt, 1500, 12000));
                } catch (Exception e) { return; }
            }
        }}).start();
    }
    Bitmap fetchArt(String url) {
        HttpURLConnection c = null;
        InputStream in = null;
        try {
            int px = AndroidBlocksCore.notificationArtPx(memPressure);
            int maxBytes =
                AndroidBlocksCore.notificationArtMaxBytes(memPressure);
            c = (HttpURLConnection)
                new URL(NetGuard.secure(url)).openConnection();
            c.setConnectTimeout(6000); c.setReadTimeout(9000);
            c.setRequestProperty("User-Agent", "Mozilla/5.0 LilHub/1.0");
            in = c.getInputStream();
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[16384]; int n;
            while ((n = in.read(buf)) > 0) {
                bos.write(buf, 0, n);
                if (bos.size() > maxBytes) return null;
            }
            byte[] data = bos.toByteArray();
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(data, 0, data.length, o);
            if (o.outWidth <= 0 || o.outHeight <= 0) return null;
            // Amostra pela MAIOR dimensao com teto: capa alta/
            // estreita passava inteira olhando so a largura, e
            // a escala final esticava a altura sem limite.
            int sample = 1;
            while (Math.max(o.outWidth, o.outHeight)
                    / (sample * 2) >= px && sample < 128)
                sample *= 2;
            o.inJustDecodeBounds = false; o.inSampleSize = sample;
            Bitmap bmp = BitmapFactory.decodeByteArray(
                data, 0, data.length, o);
            if (bmp != null && (bmp.getWidth() > px
                    || bmp.getHeight() > px)) {
                double k = (double) px
                    / Math.max(bmp.getWidth(), bmp.getHeight());
                int nw = Math.max(1, (int) Math.round(
                    bmp.getWidth() * k));
                int nh = Math.max(1, (int) Math.round(
                    bmp.getHeight() * k));
                Bitmap small = Bitmap.createScaledBitmap(
                    bmp, nw, nh, true);
                if (small != bmp) { bmp.recycle(); bmp = small; }
            }
            return bmp;
        } catch (Throwable ignored) { return null; }
        finally {
            try { if (in != null) in.close(); }
            catch (Exception ignored) {}
            try { if (c != null) c.disconnect(); }
            catch (Exception ignored) {}
        }
    }

    /** Cor media da capa, escurecida pra texto branco continuar
     *  legivel em cima -- o "fundo da capa" do conceito. */
    int dominantColor(Bitmap bmp) {
        try {
            Bitmap small = Bitmap.createScaledBitmap(bmp, 24, 24, true);
            long r = 0, g = 0, b = 0; int cnt = 0;
            for (int y = 0; y < 24; y++) for (int x = 0; x < 24; x++) {
                int px = small.getPixel(x, y);
                int pr = Color.red(px), pg = Color.green(px), pb = Color.blue(px);
                int mx = Math.max(pr, Math.max(pg, pb));
                int mn = Math.min(pr, Math.min(pg, pb));
                if (mx < 24 || mx > 245) continue;      // preto/branco puro fora
                int w = 1 + (mx - mn) / 32;             // cor viva pesa mais
                r += (long) pr * w; g += (long) pg * w; b += (long) pb * w;
                cnt += w;
            }
            if (small != bmp) small.recycle();
            if (cnt == 0) return 0xFF12261A;
            float[] hsv = new float[3];
            Color.RGBToHSV((int) (r / cnt), (int) (g / cnt), (int) (b / cnt), hsv);
            hsv[1] = Math.min(0.85f, Math.max(0.35f, hsv[1]));
            hsv[2] = 0.30f;                            // fundo escuro tingido
            return Color.HSVToColor(hsv);
        } catch (Throwable e) { return 0xFF12261A; }
    }

    void publish() {
        try { publishInner(); }
        catch (Throwable ignored) {
            // Notificacao/sessao falhando nao mata o servico
            // nem a musica; o heartbeat republica em seguida.
        }
    }
    void publishInner() {
        if (session == null) return;
        // Posicao de verdade agora (a guardada era do ultimo
        // estado; republicar com ela fazia o progresso voltar).
        curPos = effectivePos();
        curPosAt = SystemClock.elapsedRealtime();
        updateLocks();
        handler.removeCallbacks(heartbeat);
        if (curPlaying) handler.postDelayed(heartbeat, 15000);
        // Metadados: titulo, artista, album, duracao e capa.
        MediaMetadata.Builder mb = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, curTitle)
            .putString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE, curTitle)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, curArtist)
            .putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, curArtist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, curAlbum)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, curDur)
            .putRating(MediaMetadata.METADATA_KEY_USER_RATING,
                Rating.newHeartRating(curLiked));
        if (art != null) {
            mb.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art);
            mb.putBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON, art);
        }
        session.setMetadata(mb.build());

        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
            | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT
            | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_STOP
            | PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_SET_RATING;
        PlaybackState.Builder pb = new PlaybackState.Builder()
            .setActions(actions)
            .setState(curPlaying && curBuffering
                    ? PlaybackState.STATE_BUFFERING
                    : curPlaying ? PlaybackState.STATE_PLAYING
                                 : PlaybackState.STATE_PAUSED,
                curPos, curPlaying && !curBuffering ? 1f : 0f,
                SystemClock.elapsedRealtime())
            .addCustomAction(new PlaybackState.CustomAction.Builder(
                "like", curLiked ? "Remover das curtidas" : "Curtir",
                curLiked ? resId("ic_notif_heart")
                         : resId("ic_notif_heart_off")).build())
            .addCustomAction(new PlaybackState.CustomAction.Builder(
                "shuffle", "Aleatório",
                curShuffle ? resId("ic_notif_shuffle_on")
                           : resId("ic_notif_shuffle")).build())
            .addCustomAction(new PlaybackState.CustomAction.Builder(
                "repeat", "Repetir",
                curRepeat == 2 ? resId("ic_notif_repeat_one")
                    : curRepeat == 1 ? resId("ic_notif_repeat_on")
                    : resId("ic_notif_repeat")).build());
        session.setPlaybackState(pb.build());
        // Aleatorio/repetir vao como acoes personalizadas acima: o
        // MediaSession do framework nao tem setShuffleMode/
        // setRepeatMode (isso e da lib de suporte).

        NotificationManager nm = (NotificationManager)
            getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null) {
            NotificationChannel ch = new NotificationChannel(
                "musica", "Música", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.putExtra("auto_resume", true);
        PendingIntent openPi = PendingIntent.getActivity(this, 0, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, "musica")
            : new Notification.Builder(this);
    b.setContentTitle(curTitle)
      .setContentText(curArtist)
            .setSubText(curAlbum.isEmpty() ? null : curAlbum)
            .setSmallIcon(resId("ic_notif_small"))
            .setContentIntent(openPi)
            .setOngoing(YtmPlaylistCore.ongoing(hasSong,
                stoppedByUser))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setColor(artColor)
            .setColorized(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .addAction(curShuffle ? resId("ic_notif_shuffle_on")
                                  : resId("ic_notif_shuffle"),
                "Aleatório", act("shuffle", 5))
            .addAction(resId("ic_notif_prev"), "Anterior", act("prev", 1))
            .addAction(curPlaying ? resId("ic_notif_pause")
                                  : resId("ic_notif_play"),
                curPlaying ? "Pausar" : "Tocar", act("toggle", 2))
            .addAction(resId("ic_notif_next"), "Próxima", act("next", 3))
            .addAction(curRepeat == 2 ? resId("ic_notif_repeat_one")
                    : curRepeat == 1 ? resId("ic_notif_repeat_on")
                    : resId("ic_notif_repeat"),
                "Repetir", act("repeat", 6))
            .setStyle(new Notification.MediaStyle()
                .setMediaSession(session.getSessionToken())
                .setShowActionsInCompactView(1, 2, 3));
        if (art != null) b.setLargeIcon(art);
        Notification notif = b.build();
        try {
            if (Build.VERSION.SDK_INT >= 29)
                startForeground(42, notif,
                    android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(42, notif);
        } catch (Exception e) {
            try { startForeground(42, notif); } catch (Exception ignored) {}
        }
    }

    /** R muda de pacote entre TV e celular; resolve pelo nome. */
    int resId(String name) {
        int id = getResources().getIdentifier(name, "drawable", getPackageName());
        return id != 0 ? id : android.R.drawable.ic_media_play;
    }

    PendingIntent act(String action, int code) {
        Intent i = new Intent(this, MusicService.class);
        i.putExtra("action", action);
        return PendingIntent.getService(this, code, i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override public void onDestroy() {
        running = false;
        artGen++;
        handler.removeCallbacks(heartbeat);
        curPlaying = false;
        curBuffering = false;
        updateLocks();
        try { stopForeground(true); } catch (Exception ignored) {}
        if (art != null) {
            try { art.recycle(); } catch (Exception ignored) {}
        }
        art = null; artUrl = ""; curImage = "";
        if (session != null) { session.setActive(false); session.release(); }
        super.onDestroy();
    }
}
