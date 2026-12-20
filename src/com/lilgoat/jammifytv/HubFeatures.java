package com.lilgoat.jammifytv;

import android.app.AlertDialog;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.media.audiofx.BassBoost;
import android.media.audiofx.Equalizer;
import android.net.Uri;
import android.os.Build;
import android.text.InputType;
import android.text.method.PasswordTransformationMethod;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.graphics.Bitmap;
import android.provider.Settings;
import android.widget.ImageView;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.Charset;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.zip.GZIPInputStream;

/**
 * Funcoes v2.15.0+: conta/sincronizacao (Firebase, servidor
 * proprio e rede local), OAuth Spotify/YouTube,
 * EPG, download de filme, sleep timer, equalizador/crossfade,
 * controle do projetor pelo celular e backup.
 *
 * Conta/sync sem servidor pago: (1) rede local com codigo de
 * pareamento entre celular e projetor; (2) servidor proprio
 * opcional (sync-server/ no repo, Node zero dependencias) com
 * e-mail/senha -> token, pensando na futura versao navegador.
 * Senha nunca fica salva no app nem no codigo: so o token.
 */
class HubFeatures {
    final MainActivity a;
    static final int REQ_EXPORT = 8801, REQ_IMPORT = 8802;
    static final int LAN_PORT = 8799;
    ServerSocket server;
    volatile boolean serverOn = false;
    java.util.concurrent.ThreadPoolExecutor lanPool;
    Equalizer equalizer;
    BassBoost bassBoost;
    int eqSession = -1;
    String fadeSongId = "";
    long lastReminderCheck = 0;
    volatile boolean fbSyncing = false;
    // Fila/coalescencia do sync: pedido durante um sync em
    // andamento nao e mais descartado (logout inclusive) --
    // vira UMA rodada seguinte com todos os callbacks.
    static class SyncReq {
        boolean announce, localWins;
        final java.util.List<Runnable> onOk = new ArrayList<>();
        final java.util.List<Runnable> onFail = new ArrayList<>();
    }
    SyncReq fbSyncPending;
    long lastSessionToastAt = 0;
    final java.util.Set<String> downloadingMovies =
        java.util.Collections.synchronizedSet(new java.util.HashSet<String>());
    volatile boolean googleAuthCancel = false;
    // Login pelo celular (QR): sessao temporaria de uso unico.
    volatile String qrSession = "", qrKey = "";
    volatile int qrAttempts = 0;
    JSONObject pendingQrSession; // aguardando OK na TV
    String pendingQrProvider = "";
    volatile long qrExpiresAt = 0;
    volatile int qrGeneration = 0;
    String pendingQrUri = "";
    long lastAutoSyncAt = 0;
    volatile boolean applyingRemote = false;
    volatile boolean syncDeferredBg = false;
    volatile long syncPendingAt = 0;
    final Map<String, String> lastKnownLists = new HashMap<>();
    SharedPreferences.OnSharedPreferenceChangeListener prefsListener;
    List<JSONObject> epgProgrammes; // cache em memoria
    Map<String, String> epgChannelNames;

    HubFeatures(MainActivity a) { this.a = a; }

    void init() {
        // Conta agora e so Firebase: servidor proprio e pareamento
        // local sairam da interface e nao sobem mais em segundo plano.
        reconcileDownloads();
        applyEqualizer();
        snapshotLists();
        prefsListener = new SharedPreferences.OnSharedPreferenceChangeListener() {
            public void onSharedPreferenceChanged(SharedPreferences sp, String key) {
                onLocalDataChanged(key);
            }
        };
        a.prefs.registerOnSharedPreferenceChangeListener(prefsListener);
        handleIntent(a.getIntent());
        lastAutoSyncAt = System.currentTimeMillis();
        if (a.prefs.getBoolean("fb_sync_auto", true) && firebaseLogged())
            firebaseSyncNow(false);
        // Login obrigatorio (19/12): sem lembrete ocasional;
        // o portao na abertura cuida de quem nao entrou.
    }
    void destroy() {
        serverOn = false;
        try { if (server != null) server.close(); } catch (Exception ignored) {}
        try { if (equalizer != null) equalizer.release(); } catch (Exception ignored) {}
        try { if (bassBoost != null) bassBoost.release(); } catch (Exception ignored) {}
    }
    void tick() {
        try { musicSyncTick(); } catch (Exception ignored) {}
        try { sleepTick(); } catch (Exception ignored) {}
        try { crossfadeTick(); } catch (Exception ignored) {}
        try { applyEqualizer(); } catch (Exception ignored) {}
        long now = System.currentTimeMillis();
        // Logado: sincroniza nos dois sentidos sozinho a cada
        // 2 min (alem de ao abrir e logo apos qualquer mudanca),
        // sem a pessoa precisar apertar nada. Antes era so upload
        // com "local vence": o aparelho aberto nunca recebia o
        // que o outro criava e ainda apagava a novidade da conta.
        // Sync grande espera a tela voltar se a musica esta
        // tocando em segundo plano no celular (music_now, o
        // tempo real, continua a cada 2,5s).
        boolean bgMusic = a.PHONE && !a.activityResumed
            && "music".equals(a.nowKind) && a.musicWantPlay;
        if (firebaseLogged() && a.prefs.getBoolean("fb_sync_auto", true)
                && now - lastAutoSyncAt > 2 * 60 * 1000) {
            if (bgMusic) { syncDeferredBg = true; lastAutoSyncAt = now - 90000; }
            else { lastAutoSyncAt = now; firebaseSyncNow(false); }
        }
        if (syncPendingAt > 0 && now >= syncPendingAt) {
            if (bgMusic) { syncDeferredBg = true; syncPendingAt = now + 30000; }
            else {
                syncPendingAt = 0;
                lastAutoSyncAt = now;
                firebaseSyncNow(false);
            }
        }
        if (now - lastReminderCheck > 30000) {
            lastReminderCheck = now;
            try { reminderTick(); } catch (Exception ignored) {}
        }
    }

    // ---------- musica sincronizada em tempo real ----------
    // Pedido dele (17/12): mesma musica e mesmo minuto no PC,
    // celular e TV, nos dois sentidos, em tempo real e ao
    // trocar de aparelho. Documento pequeno da conta
    // users/{uid}/state/music_now (regra: so o dono), separado
    // do pacote grande: quem esta tocando e o lider e publica
    // play/pause/seek/troca na hora + heartbeat a cada 8s com a
    // posicao; os outros consultam a cada 2,5s, extrapolam a
    // posicao pelo relogio e corrigem deriva > 2,5s. Acao em
    // qualquer aparelho (pausar no celular) vira lideranca e
    // vale nos outros. Fechar o app do lider libera (released):
    // quem ja tocava junto assume e continua; aparelho que
    // abre depois pega a musica pausada no mesmo minuto.
    // Filme/TV tocando aqui nunca e interrompido: fica pendente
    // e entra quando liberar. Sem login ou com o ajuste
    // desligado, nada muda.
    String msDeviceId = "", msLeader = "";
    long msLastRemoteAt = 0, msLastPollAt = 0, msLastPublishAt = 0;
    long msApplyingUntil = 0, msSeq = 0;
    volatile boolean msPolling = false, msPublishing = false;
    volatile boolean msPublishAgain = false;
    String msPrevSongId = null, msPrevQueueSig = null;
    boolean msPrevWant = false;
    long msPrevPos = 0, msPrevPosAt = 0;
    String msPublishedQueueSig = "";
    JSONObject msPendingNow = null, msPendingQueue = null;
    boolean msFirstApply = true;

    boolean musicLiveOn() {
        return firebaseLogged()
            && a.prefs.getBoolean("fb_sync_auto", true)
            && a.prefs.getBoolean("sync_music_live", true);
    }
    String musicDeviceId() {
        if (!msDeviceId.isEmpty()) return msDeviceId;
        msDeviceId = a.prefs.getString("sync_device_id", "");
        if (msDeviceId.isEmpty()) {
            msDeviceId = (a.PHONE ? "phone-" : "tv-")
                + Long.toHexString(new SecureRandom().nextLong());
            a.prefs.edit().putString("sync_device_id", msDeviceId).apply();
        }
        return msDeviceId;
    }
    boolean musicFollowerFresh() {
        return musicLiveOn() && !msLeader.isEmpty()
            && !msLeader.equals(musicDeviceId())
            && System.currentTimeMillis() - msLastRemoteAt < 20000;
    }
    String musicQueueSig() {
        StringBuilder sb = new StringBuilder();
        sb.append(a.qIndex).append('|').append(a.shuffle)
            .append('|').append(a.repeat);
        for (MainActivity.Song x : a.queue) sb.append('|').append(x.id);
        return sb.toString();
    }
    JSONObject musicQueueJson() throws Exception {
        JSONArray arr = new JSONArray();
        int from = Math.max(0, a.qIndex - 5);
        for (int i = from; i < a.queue.size() && arr.length() < 80; i++)
            arr.put(a.queue.get(i).toJson());
        JSONObject o = new JSONObject();
        o.put("songs", arr); o.put("index", a.qIndex - from);
        o.put("shuffle", a.shuffle); o.put("repeat", a.repeat);
        o.put("at", System.currentTimeMillis());
        o.put("device", musicDeviceId());
        return o;
    }
    JSONObject musicNowJson(boolean released) throws Exception {
        MainActivity.Song cur = a.currentSong();
        long pos = cur != null && cur.id != null
                && cur.id.equals(a.queueResumeSongId)
            ? a.queueResumePos : 0;
        long dur = 0;
        try {
            if (a.player != null && cur != null && cur.id != null
                    && cur.id.equals(a.loadedSongId)
                    && a.player.getPlaybackState()
                        != androidx.media3.common.Player.STATE_IDLE) {
                pos = Math.max(0, a.player.getCurrentPosition());
                dur = Math.max(0, a.player.getDuration());
            }
        } catch (Exception ignored) {}
        if (dur <= 0 && cur != null) dur = cur.duration * 1000L;
        JSONObject o = new JSONObject();
        o.put("v", 1); o.put("device", musicDeviceId());
        o.put("kind", a.PHONE ? "phone" : "tv");
        o.put("song", cur == null ? new JSONObject() : cur.toJson());
        o.put("posMs", pos); o.put("durMs", dur);
        o.put("playing", "music".equals(a.nowKind) && a.musicWantPlay);
        o.put("released", released);
        o.put("profile", a.prefs.getString("taste_profile", ""));
        o.put("updatedAt", System.currentTimeMillis());
        o.put("seq", ++msSeq);
        return o;
    }
    void musicPublish(final boolean released) {
        if (!musicLiveOn() || !"music".equals(a.nowKind)
                || a.currentSong() == null) return;
        if (msPublishing) { msPublishAgain = true; return; }
        final JSONObject nowJ, queueJ;
        final String sig = musicQueueSig();
        try {
            nowJ = musicNowJson(released);
            queueJ = sig.equals(msPublishedQueueSig)
                ? null : musicQueueJson();
        } catch (Exception e) { return; }
        msLeader = musicDeviceId();
        msLastPublishAt = System.currentTimeMillis();
        msPublishing = true;
        a.net.execute(new Runnable() { public void run() {
            boolean ok = false;
            try {
                String token = firebaseIdToken();
                if (!token.isEmpty()) {
                    String uid = a.prefs.getString("fb_uid", "");
                    JSONObject fields = new JSONObject();
                    fields.put("now", fsString(nowJ.toString()));
                    String mask = "?updateMask.fieldPaths=now";
                    if (queueJ != null) {
                        fields.put("queue", fsString(queueJ.toString()));
                        mask += "&updateMask.fieldPaths=queue";
                    }
                    JSONObject doc = new JSONObject();
                    doc.put("fields", fields);
                    Resp r = http(firestoreDocUrl("users/" + a.enc(uid)
                        + "/state/music_now") + mask, "PATCH",
                        doc.toString(), "application/json", bearer(token));
                    ok = r.code == 200;
                }
            } catch (Exception ignored) {}
            msPublishing = false;
            if (ok && queueJ != null) msPublishedQueueSig = sig;
            if (!ok) msLastPublishAt =
                System.currentTimeMillis() - 5000;
            if (msPublishAgain) {
                msPublishAgain = false;
                a.ui.post(new Runnable() { public void run() {
                    musicPublish(false);
                }});
            }
        }});
    }
    // Fechar o app libera a lideranca sem pausar os outros.
    void musicRelease() {
        if (!musicLiveOn() || !msLeader.equals(musicDeviceId())
                || !"music".equals(a.nowKind)
                || a.currentSong() == null) return;
        try {
            final JSONObject nowJ = musicNowJson(true);
            Thread t = new Thread(new Runnable() { public void run() {
                try {
                    String token = firebaseIdToken();
                    if (token.isEmpty()) return;
                    String uid = a.prefs.getString("fb_uid", "");
                    JSONObject fields = new JSONObject();
                    fields.put("now", fsString(nowJ.toString()));
                    JSONObject doc = new JSONObject();
                    doc.put("fields", fields);
                    http(firestoreDocUrl("users/" + a.enc(uid)
                        + "/state/music_now")
                        + "?updateMask.fieldPaths=now", "PATCH",
                        doc.toString(), "application/json", bearer(token));
                } catch (Exception ignored) {}
            }});
            t.start(); t.join(700);
        } catch (Exception ignored) {}
    }
    void musicPoll() {
        if (msPolling) return;
        msPolling = true;
        msLastPollAt = System.currentTimeMillis();
        a.net.execute(new Runnable() { public void run() {
            JSONObject nowJ = null, queueJ = null;
            boolean empty = false;
            try {
                String token = firebaseIdToken();
                if (!token.isEmpty()) {
                    String uid = a.prefs.getString("fb_uid", "");
                    Resp r = http(firestoreDocUrl("users/" + a.enc(uid)
                        + "/state/music_now"), "GET", null, null,
                        bearer(token));
                    if (r.code == 404) empty = true;
                    else if (r.code == 200) {
                        JSONObject doc = new JSONObject(r.body);
                        String ns = fsFieldString(doc, "now");
                        String qs = fsFieldString(doc, "queue");
                        if (!ns.isEmpty()) nowJ = new JSONObject(ns);
                        if (!qs.isEmpty()) queueJ = new JSONObject(qs);
                        if (nowJ == null) empty = true;
                    }
                }
            } catch (Exception ignored) {}
            msPolling = false;
            final JSONObject fNow = nowJ, fQueue = queueJ;
            final boolean fEmpty = empty;
            a.ui.post(new Runnable() { public void run() {
                if (fNow != null) applyRemoteMusic(fNow, fQueue);
                else if (fEmpty && "music".equals(a.nowKind)
                        && a.musicWantPlay && a.currentSong() != null
                        && msLeader.isEmpty())
                    musicPublish(false);
            }});
        }});
    }
    boolean musicVideoBusy() {
        return ("cine".equals(a.nowKind) || "tv".equals(a.nowKind))
            && a.player != null && a.player.isPlaying();
    }
    void musicSyncTick() {
        if (!musicLiveOn()) return;
        long now = System.currentTimeMillis();
        if (msPendingNow != null && !musicVideoBusy()) {
            JSONObject pn = msPendingNow, pq = msPendingQueue;
            msPendingNow = null; msPendingQueue = null;
            applyRemoteMusic(pn, pq);
        }
        if (now - msLastPollAt >= 2500) musicPoll();
        MainActivity.Song cur = a.currentSong();
        if (!"music".equals(a.nowKind) || cur == null) {
            msPrevSongId = null; msPrevQueueSig = null;
            return;
        }
        boolean want = a.musicWantPlay;
        long pos = cur.id != null && cur.id.equals(a.queueResumeSongId)
            ? a.queueResumePos : 0;
        boolean ready = false;
        try {
            if (a.player != null && cur.id != null
                    && cur.id.equals(a.loadedSongId)
                    && a.player.getPlaybackState()
                        != androidx.media3.common.Player.STATE_IDLE) {
                pos = Math.max(0, a.player.getCurrentPosition());
                ready = a.player.getPlaybackState()
                    == androidx.media3.common.Player.STATE_READY;
            }
        } catch (Exception ignored) {}
        String sig = musicQueueSig();
        boolean changed = false;
        if (msPrevSongId != null
                && (!cur.id.equals(msPrevSongId) || want != msPrevWant))
            changed = true;
        if (!changed && msPrevSongId != null
                && cur.id.equals(msPrevSongId) && want == msPrevWant
                && ready && !a.crossfading) {
            long expected = msPrevPos
                + (msPrevWant ? now - msPrevPosAt : 0);
            if (Math.abs(pos - expected) > 3500) changed = true;
        }
        boolean queueChanged = msPrevQueueSig != null
            && !sig.equals(msPrevQueueSig);
        msPrevSongId = cur.id; msPrevWant = want;
        msPrevPos = pos; msPrevPosAt = now; msPrevQueueSig = sig;
        if ((changed || queueChanged) && now > msApplyingUntil) {
            musicPublish(false);
            return;
        }
        if (want && msLeader.equals(musicDeviceId())
                && now - msLastPublishAt >= 8000) {
            musicPublish(false);
            return;
        }
        // Lider sumiu (fechou/caiu) e aqui a musica segue: assume.
        if (want && !msLeader.isEmpty()
                && !msLeader.equals(musicDeviceId())
                && msLastRemoteAt > 0 && now - msLastRemoteAt > 20000)
            musicPublish(false);
    }
    boolean adoptRemoteQueue(JSONObject queueJ,
            MainActivity.Song song) {
        try {
            JSONArray arr = queueJ == null ? null
                : queueJ.optJSONArray("songs");
            List<MainActivity.Song> list = new ArrayList<>();
            if (arr != null) for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o != null && !o.optString("id").isEmpty())
                    list.add(MainActivity.Song.fromJson(o));
            }
            if (list.isEmpty()) { list.add(song); }
            int idx = queueJ == null ? 0 : queueJ.optInt("index", 0);
            idx = Math.max(0, Math.min(idx, list.size() - 1));
            if (!list.get(idx).id.equals(song.id)) {
                int found = -1;
                for (int i = 0; i < list.size(); i++)
                    if (list.get(i).id.equals(song.id)) { found = i; break; }
                if (found >= 0) idx = found;
                else { list.clear(); list.add(song); idx = 0; }
            }
            a.queue = list; a.qIndex = idx;
            a.queueContextSeed = a.currentSong();
            a.queueOrderedContext = false;
            for (int i = idx + 1; i < list.size(); i++)
                if (list.get(i).contextQueue) {
                    a.queueOrderedContext = true; break;
                }
            if (queueJ != null) {
                a.shuffle = queueJ.optBoolean("shuffle", a.shuffle);
                a.repeat = queueJ.optInt("repeat", a.repeat);
            }
            return true;
        } catch (Exception e) { return false; }
    }
    void applyRemoteMusic(JSONObject nowJ, JSONObject queueJ) {
        try {
            String device = nowJ.optString("device");
            long updatedAt = nowJ.optLong("updatedAt");
            if (device.isEmpty() || updatedAt <= 0) return;
            long now = System.currentTimeMillis();
            if (device.equals(musicDeviceId())) {
                msLeader = device;
                msLastRemoteAt = Math.max(msLastRemoteAt, updatedAt);
                msFirstApply = false;
                return;
            }
            if (updatedAt <= msLastRemoteAt
                    && device.equals(msLeader)) return;
            long age = now - updatedAt;
            // Abrindo o app: estado velho nao derruba fila local
            // mais nova (este aparelho foi o ultimo usado).
            if (msFirstApply && age > 45000
                    && a.prefs.getLong("queue_updated_at", 0) > updatedAt) {
                msFirstApply = false;
                return;
            }
            msFirstApply = false;
            JSONObject songJ = nowJ.optJSONObject("song");
            if (songJ == null) return;
            MainActivity.Song song = MainActivity.Song.fromJson(songJ);
            if (song.id.isEmpty()) return;
            boolean playing = nowJ.optBoolean("playing");
            boolean released = nowJ.optBoolean("released");
            msLeader = device; msLastRemoteAt = updatedAt;
            MainActivity.Song cur = a.currentSong();
            boolean same = "music".equals(a.nowKind) && cur != null
                && cur.id.equals(song.id);
            // Lider fechou o app tocando e aqui ja toca junto:
            // assume sem pausar.
            if (released && playing && same && a.musicWantPlay) {
                musicPublish(false);
                return;
            }
            if (musicVideoBusy()) {
                msPendingNow = nowJ; msPendingQueue = queueJ;
                return;
            }
            boolean effPlaying = playing && !released && age <= 45000;
            long target = nowJ.optLong("posMs")
                + (effPlaying ? Math.max(0, age) : 0);
            long dur = nowJ.optLong("durMs");
            if (dur > 0) target = Math.min(target,
                Math.max(0, dur - 1000));
            target = Math.max(0, target);
            msApplyingUntil = now + 1800;
            if (!same) {
                adoptRemoteQueue(queueJ, song);
                a.setNowKind("music"); a.nowItem = null;
                a.queueRestored = true;
                a.setMusicResume(target, song.id);
                applyingRemote = true;
                try { a.saveQueueState(); }
                finally { applyingRemote = false; }
                if (effPlaying) {
                    a.playCurrent();
                } else {
                    a.musicWantPlay = false;
                    a.loadedSongId = "";
                    try {
                        a.player.pause(); a.player.stop();
                        a.player.clearMediaItems();
                    } catch (Exception ignored) {}
                    a.refreshPlayerBar();
                }
            } else {
                if (queueJ != null
                        && !musicUpcomingSig().equals(remoteQueueSig(queueJ))) {
                    adoptRemoteQueue(queueJ, song);
                    applyingRemote = true;
                    try { a.saveQueueState(); }
                    finally { applyingRemote = false; }
                }
                long pos = 0;
                boolean idle = true, ready = false;
                try {
                    idle = a.player.getPlaybackState()
                        == androidx.media3.common.Player.STATE_IDLE;
                    ready = a.player.getPlaybackState()
                        == androidx.media3.common.Player.STATE_READY;
                    if (!idle) pos = Math.max(0,
                        a.player.getCurrentPosition());
                } catch (Exception ignored) {}
                if (effPlaying) {
                    if (!a.musicWantPlay) {
                        a.musicWantPlay = true;
                        if (idle) {
                            a.setMusicResume(target, song.id);
                            a.playCurrent();
                        } else {
                            a.player.play();
                            if (ready && Math.abs(pos - target) > 2500)
                                a.player.seekTo(target);
                        }
                    } else if (ready && !a.crossfading
                            && Math.abs(pos - target) > 2500) {
                        a.player.seekTo(target);
                    }
                } else {
                    a.musicWantPlay = false;
                    try { a.player.pause(); } catch (Exception ignored) {}
                    if (!idle && Math.abs(pos - target) > 1500) {
                        try { a.player.seekTo(target); }
                        catch (Exception ignored) {}
                    }
                    a.setMusicResume(target, song.id);
                }
                a.refreshPlayerBar();
            }
            msPrevSongId = song.id; msPrevWant = effPlaying;
            msPrevPos = target; msPrevPosAt = now;
            msPrevQueueSig = musicQueueSig();
            a.updatePipParams();
        } catch (Exception ignored) {}
    }
    // Compara so do indice atual pra frente (a fatia remota
    // corta o historico): e o que importa tocar a seguir.
    String musicUpcomingSig() {
        StringBuilder sb = new StringBuilder();
        sb.append(a.shuffle).append('|').append(a.repeat);
        for (int i = Math.max(0, a.qIndex); i < a.queue.size(); i++)
            sb.append('|').append(a.queue.get(i).id);
        return sb.toString();
    }
    String remoteQueueSig(JSONObject queueJ) {
        try {
            StringBuilder sb = new StringBuilder();
            sb.append(queueJ.optBoolean("shuffle")).append('|')
                .append(queueJ.optInt("repeat"));
            JSONArray arr = queueJ.optJSONArray("songs");
            int from = Math.max(0, queueJ.optInt("index", 0));
            if (arr != null) for (int i = from; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                sb.append('|').append(o == null ? "" : o.optString("id"));
            }
            return sb.toString();
        } catch (Exception e) { return ""; }
    }

    String nz(String s) { return s == null ? "" : s; }
    void toast(final String m) { a.ui.post(new Runnable() { public void run() { a.toast(m); } }); }
    void refreshSettings() {
        a.ui.post(new Runnable() { public void run() {
            if ("settings".equals(a.screen)) a.showSettings();
        }});
    }

    // ---------- dados: exportar / aplicar / mesclar ----------
    static final Set<String> SECRET_KEYS = new HashSet<>();
    static {
        String[] ks = {"rd_token", "jelly_key", "plex_token", "sync_token",
            "fb_api_key", "fb_google_client_secret", "fb_id_token_enc",
            "fb_refresh_token_enc",
            "spotify_token", "spotify_refresh", "yt_token", "yt_refresh",
            "yt_client_secret", "frost_manifest", "fastcine_manifest",
            "extra_manifests", "addons_v2", "addons_deleted",
            "resolver_url", "jelly_url",
            "plex_url", "vod_m3u_url", "tv_custom_m3u"};
        for (String k : ks) SECRET_KEYS.add(k);
    }
    boolean deviceKey(String k) {
        // So deste aparelho: sessao, caches de rede/fonte/categoria
        // e avisos. Perfil ATIVO (taste_profile) SINCRONIZA desde a
        // v2.37.8 (pedido dele: logou no PC e o perfil nao veio,
        // ficou "Perfil 1"): quem troca de perfil num aparelho
        // troca em todos. A fila (queue_state/index) tambem
        // sincroniza: da pra continuar no outro aparelho.
        return k.startsWith("sync_") || k.startsWith("fb_")
            || k.startsWith("guest_") || k.startsWith("jam_src_")
            || k.startsWith("clipvid2_")
            || k.startsWith("remote_")
            || k.startsWith("oauth_") || k.startsWith("last_crash")
            || k.startsWith("proxy_") || k.startsWith("upd_")
            || k.startsWith("goodsrc_") || k.startsWith("addons_defaults_")
            || k.startsWith("skip_cache_") || k.startsWith("catcache_")
            || k.equals("tv_dead_urls") || k.equals("tv_dead_map")
            || k.equals("movie_downloads") || k.equals("music_downloads")
            || k.equals("pluto_client_id") || k.equals("sc_client_id")
            || k.equals("epg_cache_at") || k.equals("sleep_deadline");
    }
    // ---------- allowlist do applyData (auditoria 20/12) ----------
    // So chave conhecida, com o tipo certo, entra vinda de
    // fora (conta/backup/servidor). Chave desconhecida do PC
    // nao e aplicada aqui, mas continua no pacote mesclado
    // que volta pra conta (mergeData), entao nada se perde.
    // Tipo errado e ignorado sem crash (confusao de tipo de
    // backup/sync hostil nao derruba nem corrompe a pref).
    static final Map<String, String> APPLY_ALLOW = new HashMap<>();
    static {
        String[][] rows = {
            {"s", "addons_deleted addons_v2 epg_reminders "
                + "epg_url extra_manifests fastcine_manifest "
                + "followed_artists frost_manifest hero_seen history "
                + "jam_continue jam_favorites jam_mylist jelly_key "
                + "jelly_url liked lilhub_key_at lilhub_readded "
                + "lilhub_tombstones plex_token plex_url playlists "
                + "recent_searches resolver_url saved_albums "
                + "skip_segments_v2 spotify_client_id spotify_refresh "
                + "spotify_token sync_token taste_profile "
                + "taste_profiles_deleted taste_profiles_v2 "
                + "tv_custom_m3u tv_favorites tv_last_channel "
                + "vod_m3u_url wol_mac wol_relay_url yt_client_id "
                + "yt_client_secret yt_refresh yt_token rd_token"},
            {"b", "backup_include_secrets pluto_cine queue_shuffle "
                + "set_auto_episode set_auto_quality set_auto_source "
                + "set_autoplay_radio set_boot_start set_clip_mode "
                + "set_clip_only set_karaoke set_music_cover_bg "
                + "set_player_v240 set_skip_intro set_tv_hide_dead "
                + "set_tv_lyrics taste_enabled wol_auto"},
            {"i", "crossfade_secs eq_bass eq_preset jam_aspect "
                + "queue_index queue_repeat set_accent "
                + "set_audio_quality set_buffer set_clip_quality "
                + "set_crossfade_sec set_ctrl_hide set_decoder "
                + "set_default_mode set_eq_preset set_player "
                + "set_quality set_skin set_sub_default sleep_minutes "
                + "sub_bg sub_color sub_pos"},
            {"l", "queue_pos queue_updated_at spotify_token_at "
                + "sub_offset yt_token_at"},
            {"f", "jam_speed sub_size"},
        };
        for (String[] row : rows)
            for (String k : row[1].split(" "))
                if (!k.isEmpty())
                    APPLY_ALLOW.put(k, row[0]);
    }
    // Prefixos dinamicos legitimos (perfil/fonte de TV/EQ).
    static String applyAllowType(String k) {
        String t = APPLY_ALLOW.get(k);
        if (t != null) return t;
        if (k.startsWith("taste_") && k.length() > 6
                && k.length() <= 80) return "s";
        if (k.startsWith("cine_finished_") && k.length() <= 80)
            return "s";
        if (k.startsWith("skip_intro_") && k.length() <= 120)
            return "s";
        if (k.startsWith("tv_src_") && k.length() <= 40) return "b";
        if (k.startsWith("eq_custom_") && k.length() <= 20)
            return "i";
        return null;
    }
    // Origem do pacote aplicado: conta (segredos/addons da
    // propria pessoa continuam), backup importado (segredo
    // so com o toggle ligado), servidor proprio/LAN (sem
    // segredo). guest_* e jam_src_* sao deviceKey: nunca
    // entram por nenhuma origem.
    static final int APPLY_ACCOUNT = 0, APPLY_IMPORT = 1,
        APPLY_SERVER = 2;
    boolean applySecretAllowed(int origin) {
        if (origin == APPLY_ACCOUNT) return true;
        if (origin == APPLY_IMPORT)
            return a.prefs.getBoolean("backup_include_secrets",
                false);
        return false;
    }

    // ---------- segredos de terceiros cifrados nas prefs ----------
    // Token guardado vira "enc1:" + AES/GCM do AndroidKeyStore
    // (mesmo helper da sessao). Leitura migra o texto puro
    // antigo na hora. Exportar (conta ou backup com toggle)
    // decifra: o outro aparelho recebe o token utilizavel e
    // cifra com a chave dele ao aplicar -- por isso a dica
    // honesta nos Ajustes de que token sincroniza na conta.
    static final Set<String> ENCRYPTED_KEYS = new HashSet<>();
    static {
        String[] ks = {"rd_token", "jelly_key", "plex_token",
            "spotify_token", "spotify_refresh", "yt_token",
            "yt_refresh", "yt_client_secret", "sync_token"};
        for (String k : ks) ENCRYPTED_KEYS.add(k);
    }
    String secretPref(String key) {
        String raw = "";
        try { raw = a.prefs.getString(key, ""); }
        catch (Exception e) { return ""; }
        if (raw == null || raw.isEmpty()) return "";
        if (raw.startsWith("enc1:")) return fbDecrypt(raw.substring(5));
        // Migracao transparente: texto puro antigo cifra agora,
        // sem carimbar sync (o valor logico nao mudou).
        String enc = fbEncrypt(raw);
        if (!enc.isEmpty()) {
            boolean prev = applyingRemote;
            applyingRemote = true;
            try {
                a.prefs.edit().putString(key, "enc1:" + enc).apply();
            } finally { applyingRemote = prev; }
        }
        return raw;
    }
    void putSecretPref(SharedPreferences.Editor ed, String key,
            String plain) {
        if (plain == null || plain.isEmpty()) {
            ed.putString(key, "");
            return;
        }
        String enc = fbEncrypt(plain);
        // Cifra falhou (KeyStore fora): guarda como veio pra
        // nao quebrar a funcao; a proxima leitura tenta migrar.
        ed.putString(key, enc.isEmpty() ? plain : "enc1:" + enc);
    }
    void saveSecretPref(String key, String plain) {
        SharedPreferences.Editor ed = a.prefs.edit();
        putSecretPref(ed, key, plain);
        ed.apply();
    }

    static final String[] UNION_KEYS = {"liked", "history",
        "jam_mylist", "jam_favorites", "tv_favorites"};
    void snapshotLists() {
        for (String k : UNION_KEYS)
            lastKnownLists.put(k, a.prefs.getString(k, "[]"));
        lastKnownLists.put("playlists", a.prefs.getString("playlists", "{}"));
    }
    // Qualquer mudanca local relevante agenda um sync em ~6s
    // (debounce) e marca a hora da mudanca p/ o "mais recente
    // vence" ser de verdade. Exclusoes em listas viram lapides,
    // senao a uniao traria o item apagado de volta.
    // Timestamp por chave (v2.37.8, formato compartilhado com o
    // PC): lilhub_key_at = {chave: epochMs da ultima mudanca
    // local}. Sincroniza com merge max por chave e decide, chave
    // a chave, qual lado vence no mergeData -- sem isso o PC
    // sobrescrevia addon/token/config mexido no Android (e o
    // contrario) so por ter sincronizado depois. Lapides e a
    // propria lilhub_key_at nao ganham timestamp.
    JSONObject keyAtCache = null;
    boolean stampExemptKey(String key) {
        return key.equals("lilhub_key_at")
            || key.equals("lilhub_tombstones")
            || key.equals("lilhub_readded")
            || key.equals("taste_profiles_deleted")
            || key.equals("addons_deleted");
    }
    synchronized void stampKeyAt(String key, long now) {
        try {
            if (keyAtCache == null) keyAtCache = new JSONObject(
                a.prefs.getString("lilhub_key_at", "{}"));
            if (now <= keyAtCache.optLong(key, 0)) return;
            keyAtCache.put(key, now);
            a.prefs.edit().putString("lilhub_key_at",
                keyAtCache.toString()).apply();
        } catch (Exception ignored) {}
    }
    void onLocalDataChanged(String key) {
        if (applyingRemote || key == null) return;
        if (key.equals("lilhub_key_at")) return;
        boolean isList = key.equals("playlists");
        for (String k : UNION_KEYS) if (k.equals(key)) isList = true;
        if (isList) recordListDiff(key);
        if (deviceKey(key)) return;
        long now = System.currentTimeMillis();
        if (!stampExemptKey(key)) stampKeyAt(key, now);
        // Fila/posicao mudam a cada 15s tocando: agendar o sync
        // grande (exportar+subir+baixar+mesclar tudo) a cada
        // mudanca era CPU/rede/bateria sem parar em segundo
        // plano -- e o sistema fechava o app. Tempo real quem
        // faz e o music_now; a fila viaja no sync periodico,
        // ao pausar/sair e ao abrir. Sincronizacao intacta.
        if (key.startsWith("queue_")) return;
        a.prefs.edit().putLong("fb_data_changed_at", now).apply();
        // Fila+posicao tambem sincronizam (continuar no outro
        // aparelho); o debounce de 6s evita escrita a cada tick.
        if (firebaseLogged() && a.prefs.getBoolean("fb_sync_auto", true))
            syncPendingAt = System.currentTimeMillis() + 6000;
    }
    Set<String> itemIds(String json, boolean playlists) {
        Set<String> out = new HashSet<>();
        try {
            if (playlists) {
                JSONObject o = new JSONObject(json == null ? "{}" : json);
                Iterator<String> it = o.keys();
                while (it.hasNext()) out.add(it.next());
            } else {
                JSONArray arr = new JSONArray(json == null ? "[]" : json);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.optJSONObject(i);
                    if (o != null) out.add(o.optString("id") + "|"
                        + o.optString("title"));
                    else {
                        String str = arr.optString(i);
                        if (!str.isEmpty()) out.add(str);
                    }
                }
            }
        } catch (Exception ignored) {}
        return out;
    }
    void recordListDiff(String key) {
        try {
            boolean pl = key.equals("playlists");
            String nowJson = a.prefs.getString(key, pl ? "{}" : "[]");
            Set<String> before = itemIds(lastKnownLists.get(key), pl);
            Set<String> after = itemIds(nowJson, pl);
            lastKnownLists.put(key, nowJson);
            long now = System.currentTimeMillis();
            JSONObject tomb = new JSONObject(
                a.prefs.getString("lilhub_tombstones", "{}"));
            JSONObject readded = new JSONObject(
                a.prefs.getString("lilhub_readded", "{}"));
            JSONObject tk = tomb.optJSONObject(key);
            if (tk == null) { tk = new JSONObject(); tomb.put(key, tk); }
            JSONObject rk = readded.optJSONObject(key);
            if (rk == null) { rk = new JSONObject(); readded.put(key, rk); }
            boolean changed = false;
            for (String id : before) if (!after.contains(id)) {
                tk.put(id, now); changed = true;
            }
            for (String id : after) if (!before.contains(id)) {
                rk.put(id, now); changed = true;
            }
            if (changed) a.prefs.edit()
                .putString("lilhub_tombstones", tomb.toString())
                .putString("lilhub_readded", readded.toString()).apply();
        } catch (Exception ignored) {}
    }
    // Nunca vao para a conta: sessao do proprio login, tokens de
    // outros servicos (Spotify/YouTube) e indice de downloads
    // (arquivo fica no aparelho, nao na conta).
    static final Set<String> NEVER_ACCOUNT_KEYS = new HashSet<>();
    static {
        String[] ks = {"spotify_token", "spotify_refresh", "yt_token",
            "yt_refresh", "yt_client_secret", "movie_downloads", "music_downloads",
            "backup_include_secrets"};
        for (String k : ks) NEVER_ACCOUNT_KEYS.add(k);
    }
    JSONObject exportData(boolean includeSecrets) {
        return exportData(includeSecrets, false);
    }
    // Conta da pessoa: addons, links pessoais e tokens dela
    // (Real-Debrid/Jellyfin/Plex) vao junto, senao ao logar em
    // outro aparelho os addons nao voltam. Ficam so na conta dela
    // (Firestore users/{uid}, regra so o dono le/escreve).
    JSONObject exportAccountData() { return exportData(true, true); }
    JSONObject exportData(boolean includeSecrets, boolean account) {
        JSONObject data = new JSONObject();
        try {
            for (Map.Entry<String, ?> e : a.prefs.getAll().entrySet()) {
                String k = e.getKey();
                if (deviceKey(k)) continue;
                if (account && NEVER_ACCOUNT_KEYS.contains(k)) continue;
                if (!includeSecrets && SECRET_KEYS.contains(k)) continue;
                Object v = e.getValue();
                if (ENCRYPTED_KEYS.contains(k) && v instanceof String) {
                    String raw = (String) v;
                    if (raw.startsWith("enc1:")) {
                        String plain = fbDecrypt(raw.substring(5));
                        if (plain.isEmpty() && raw.length() > 5)
                            continue; // cifra de outro aparelho
                        v = plain;
                    }
                }
                JSONObject o = new JSONObject();
                if (v instanceof String) { o.put("t", "s"); o.put("v", v); }
                else if (v instanceof Boolean) { o.put("t", "b"); o.put("v", v); }
                else if (v instanceof Integer) { o.put("t", "i"); o.put("v", v); }
                else if (v instanceof Long) { o.put("t", "l"); o.put("v", v); }
                else if (v instanceof Float) { o.put("t", "f"); o.put("v", ((Float) v).doubleValue()); }
                else if (v instanceof Set) {
                    o.put("t", "set");
                    JSONArray arr = new JSONArray();
                    for (Object x : (Set<?>) v) arr.put(String.valueOf(x));
                    o.put("v", arr);
                } else continue;
                data.put(k, o);
            }
        } catch (Exception ignored) {}
        return data;
    }
    JSONObject exportBundle(boolean includeSecrets) {
        JSONObject root = new JSONObject();
        try {
            root.put("app", "lilhub");
            root.put("version", 1);
            root.put("exportedAt", System.currentTimeMillis());
            root.put("data", exportData(includeSecrets));
        } catch (Exception ignored) {}
        return root;
    }
    void applyData(JSONObject data, boolean replace) {
        applyData(data, replace, APPLY_ACCOUNT);
    }
    void applyData(JSONObject data, boolean replace, int origin) {
        if (data == null) return;
        int skinBefore = a.prefs.getInt("set_skin", 0);
        int accentBefore = a.prefs.getInt("set_accent", 0);
        boolean coverBgBefore =
            a.prefs.getBoolean("set_music_cover_bg", true);
        int clipQBefore = a.prefs.getInt("set_clip_quality", 0);
        String profilesBefore = a.prefs.getString("taste_profiles_v2", "")
            + "|" + a.prefs.getString("taste_profile", "");
        String queueBefore = a.prefs.getString("queue_state", "")
            + a.prefs.getLong("queue_updated_at", 0);
        applyingRemote = true;
        try { applyDataInner(data, replace, origin); }
        finally { applyingRemote = false; }
        snapshotLists();
        boolean profilesChanged = !profilesBefore.equals(
            a.prefs.getString("taste_profiles_v2", "")
            + "|" + a.prefs.getString("taste_profile", ""));
        boolean queueChanged = !queueBefore.equals(
            a.prefs.getString("queue_state", "")
            + a.prefs.getLong("queue_updated_at", 0));
        // Fila nova da conta entra sem interromper o que toca aqui.
        if (queueChanged && !(a.nowKind.equals("music")
                && a.player != null && a.player.isPlaying())) {
            a.restoreQueueState();
            a.refreshPlayerBar();
        }
        // Qualidade do clipe vinda da conta: fonte resolvida na
        // qualidade antiga nao fica em cache.
        if (a.prefs.getInt("set_clip_quality", 0) != clipQBefore)
            a.clipSrcCache.clear();
        // Skin/destaque/fundo-segue-capa vindos da conta aplicam
        // na hora (antes so no proximo abrir do app).
        boolean skinChanged =
            a.prefs.getInt("set_skin", 0) != skinBefore
            || a.prefs.getInt("set_accent", 0) != accentBefore
            || a.prefs.getBoolean("set_music_cover_bg", true)
                != coverBgBefore;
        if (skinChanged) {
            a.applySkinLive();
            if ("music".equals(a.screen)) a.applyMusicHomePalette();
        }
        // Perfil vindo da conta aparece na hora onde a pessoa
        // esta (foto dele 19/12: entrou na conta e a tela Perfil
        // continuou "Perfil 1" porque o sync chegou depois e
        // nada redesenhava): avatar do topo + tela atual.
        if (profilesChanged) a.fillHeaderAvatar();
        if ("settings".equals(a.screen)) a.showSettings();
        else if (skinChanged || profilesChanged)
            a.redrawCurrentScreen();
    }
    void applyDataInner(JSONObject data, boolean replace, int origin) {
        SharedPreferences.Editor ed = a.prefs.edit();
        if (replace) {
            for (String k : new ArrayList<>(a.prefs.getAll().keySet())) {
                if (deviceKey(k) || data.has(k)) continue;
                // Backup sem segredos nao apaga addons/tokens/links
                // pessoais que ja estao neste aparelho.
                if (SECRET_KEYS.contains(k)) continue;
                if (applyAllowType(k) == null) continue;
                ed.remove(k);
            }
        }
        boolean secretsOk = applySecretAllowed(origin);
        Iterator<String> it = data.keys();
        while (it.hasNext()) {
            String k = it.next();
            if (deviceKey(k)) continue;
            String want = applyAllowType(k);
            if (want == null) continue;
            if (SECRET_KEYS.contains(k) && !secretsOk) continue;
            JSONObject o = data.optJSONObject(k);
            if (o == null) continue;
            String t = o.optString("t");
            if (!want.equals(t)) continue; // tipo errado: ignora
            Object v = o.opt("v");
            try {
                if (t.equals("s")) {
                    if (!(v instanceof String)) continue;
                    String sv = (String) v;
                    if (sv.length() > 8 * 1024 * 1024) continue;
                    if (ENCRYPTED_KEYS.contains(k)) {
                        // Cifra de outro aparelho nao abre aqui:
                        // nao sobrescreve o token bom local.
                        if (sv.startsWith("enc1:")) continue;
                        putSecretPref(ed, k, sv);
                    } else ed.putString(k, sv);
                } else if (t.equals("b")) {
                    if (!(v instanceof Boolean)) continue;
                    ed.putBoolean(k, (Boolean) v);
                } else if (t.equals("i")) {
                    if (!(v instanceof Number)) continue;
                    long lv = ((Number) v).longValue();
                    if (lv < Integer.MIN_VALUE
                            || lv > Integer.MAX_VALUE) continue;
                    ed.putInt(k, (int) lv);
                } else if (t.equals("l")) {
                    if (!(v instanceof Number)) continue;
                    ed.putLong(k, ((Number) v).longValue());
                } else if (t.equals("f")) {
                    if (!(v instanceof Number)) continue;
                    double dv = ((Number) v).doubleValue();
                    if (Double.isNaN(dv) || Double.isInfinite(dv))
                        continue;
                    ed.putFloat(k, (float) dv);
                } else if (t.equals("set")) {
                    JSONArray arr = o.optJSONArray("v");
                    if (arr == null || arr.length() > 1000) continue;
                    Set<String> set = new HashSet<>();
                    for (int i = 0; i < arr.length(); i++) {
                        Object x = arr.opt(i);
                        if (x instanceof String
                                && ((String) x).length() <= 4096)
                            set.add((String) x);
                    }
                    ed.putStringSet(k, set);
                }
            } catch (Exception ignored) {}
        }
        ed.apply();
        keyAtCache = null; // lilhub_key_at pode ter vindo do remoto
        fixActiveProfileAfterApply();
        a.taste = new Taste(a.prefs);
        a.likedIdCache = null;
        a.tvAll = null;
    }
    // Perfil ativo vindo da conta pode nao existir mais na lista
    // (apagado em outro aparelho, backup antigo sem ativo): cai
    // pro primeiro perfil real (nao Convidado), nunca fica orfao.
    void fixActiveProfileAfterApply() {
        try {
            JSONArray profs = new JSONArray(
                a.prefs.getString("taste_profiles_v2", "[]"));
            if (profs.length() == 0) return;
            String active = a.prefs.getString("taste_profile", "");
            String firstReal = "", firstAny = "";
            for (int i = 0; i < profs.length(); i++) {
                JSONObject o = profs.optJSONObject(i);
                if (o == null || o.optString("id").isEmpty()) continue;
                String id = o.optString("id");
                if (firstAny.isEmpty()) firstAny = id;
                if (firstReal.isEmpty() && !id.equals("convidado"))
                    firstReal = id;
                if (id.equals(active)) return; // ativo valido
            }
            String pick = !firstReal.isEmpty() ? firstReal : firstAny;
            if (!pick.isEmpty())
                a.prefs.edit().putString("taste_profile", pick).apply();
        } catch (Exception ignored) {}
    }
    // Uniao das listas pessoais (curtidas/historico/playlists/
    // continuar/minha lista/favoritos) para sync nao apagar nada.
    JSONObject mergeData(JSONObject local, JSONObject remote, boolean remoteNewer) {
        JSONObject out = new JSONObject();
        try {
            // Generico chave a chave: vence o lado com
            // lilhub_key_at maior pra aquela chave; sem timestamp
            // (dado antigo) mantem a regra de antes (remoteNewer).
            // Chaves especiais (unioes/lapides/fila/addons/perfil
            // ativo) sao refeitas logo abaixo e sobrescrevem isto.
            JSONObject lKeyAt = stampObj(local, "lilhub_key_at");
            JSONObject rKeyAt = stampObj(remote, "lilhub_key_at");
            Set<String> allKeys = new HashSet<>();
            if (local != null) {
                Iterator<String> it = local.keys();
                while (it.hasNext()) allKeys.add(it.next());
            }
            if (remote != null) {
                Iterator<String> it = remote.keys();
                while (it.hasNext()) allKeys.add(it.next());
            }
            for (String k : allKeys) {
                boolean inL = local != null && local.has(k);
                boolean inR = remote != null && remote.has(k);
                JSONObject src;
                if (inL && inR) {
                    long lt = lKeyAt == null ? 0 : lKeyAt.optLong(k, 0);
                    long rt = rKeyAt == null ? 0 : rKeyAt.optLong(k, 0);
                    if (lt != rt) src = lt > rt ? local : remote;
                    else src = remoteNewer ? remote : local;
                } else {
                    // Chave apagada num lado (timestamp da exclusao
                    // maior que o da copia que sobrou) nao ressuscita
                    // do outro aparelho.
                    long lt = lKeyAt == null ? 0 : lKeyAt.optLong(k, 0);
                    long rt = rKeyAt == null ? 0 : rKeyAt.optLong(k, 0);
                    if (inL && rt > lt && rt > 0) continue;
                    if (inR && lt > rt && lt > 0) continue;
                    src = inL ? local : remote;
                }
                out.put(k, src.opt(k));
            }
            JSONObject keyAt = mergeFlatStamps(local, remote,
                "lilhub_key_at");
            if (keyAt != null) {
                JSONObject o = new JSONObject();
                o.put("t", "s"); o.put("v", keyAt.toString());
                out.put("lilhub_key_at", o);
            }
            JSONObject tomb = mergeStampMap(local, remote, "lilhub_tombstones");
            JSONObject readded = mergeStampMap(local, remote, "lilhub_readded");
            if (tomb != null) {
                JSONObject o = new JSONObject();
                o.put("t", "s"); o.put("v", tomb.toString());
                out.put("lilhub_tombstones", o);
            }
            if (readded != null) {
                JSONObject o = new JSONObject();
                o.put("t", "s"); o.put("v", readded.toString());
                out.put("lilhub_readded", o);
            }
            for (String k : UNION_KEYS) {
                JSONArray merged = unionSongArrays(local, remote, k);
                if (merged != null) {
                    merged = filterTombstoned(merged, k, tomb, readded);
                    JSONObject o = new JSONObject();
                    o.put("t", "s"); o.put("v", merged.toString());
                    out.put(k, o);
                }
            }
            JSONObject pl = mergePlaylists(local, remote);
            if (pl != null) {
                // Playlist apagada num aparelho nao volta do outro.
                JSONObject tk = tomb == null ? null
                    : tomb.optJSONObject("playlists");
                JSONObject rk = readded == null ? null
                    : readded.optJSONObject("playlists");
                if (tk != null) {
                    List<String> names = new ArrayList<>();
                    Iterator<String> it = pl.keys();
                    while (it.hasNext()) names.add(it.next());
                    for (String name : names) {
                        long del = tk.optLong(name, 0);
                        long add = rk == null ? 0 : rk.optLong(name, 0);
                        if (del > add) pl.remove(name);
                    }
                }
                JSONObject o = new JSONObject();
                o.put("t", "s"); o.put("v", pl.toString());
                out.put("playlists", o);
            }
            JSONArray profs = mergeProfiles(local, remote, remoteNewer);
            if (profs != null) {
                JSONObject o = new JSONObject();
                o.put("t", "s"); o.put("v", profs.toString());
                out.put("taste_profiles_v2", o);
            }
            JSONObject profTomb = mergeFlatStamps(local, remote,
                "taste_profiles_deleted");
            if (profTomb != null) {
                JSONObject o = new JSONObject();
                o.put("t", "s"); o.put("v", profTomb.toString());
                out.put("taste_profiles_deleted", o);
                // Gosto de perfil apagado sai junto.
                Iterator<String> it = profTomb.keys();
                while (it.hasNext()) out.remove("taste_" + it.next());
            }
            // Perfil ATIVO sincroniza (v2.37.8): vence o lado que
            // trocou por ultimo (lilhub_key_at), mas aparelho novo
            // so com padroes (Perfil 1 updatedAt 0 + Convidado)
            // nunca derruba o perfil real da conta -- era o bug
            // "logou no PC e ficou Perfil 1". Ativo orfao cai pro
            // primeiro perfil real da lista mesclada.
            String active = mergeActiveProfile(local, remote,
                remoteNewer, profs, lKeyAt, rKeyAt);
            if (active != null && !active.isEmpty()) {
                JSONObject o = new JSONObject();
                o.put("t", "s"); o.put("v", active);
                out.put("taste_profile", o);
            }
            // Addons: uniao com lapide de remocao (v2.37.8, formato
            // compartilhado com o PC). Instalar no PC aparece na
            // TV/celular e vice-versa; remover num nao volta do
            // outro; reinstalar depois vence a lapide.
            JSONObject addonsDeleted = mergeFlatStamps(local, remote,
                "addons_deleted");
            if (addonsDeleted != null) {
                JSONObject o = new JSONObject();
                o.put("t", "s"); o.put("v", addonsDeleted.toString());
                out.put("addons_deleted", o);
            }
            JSONArray addons = mergeAddons(local, remote, remoteNewer,
                addonsDeleted, lKeyAt, rKeyAt);
            if (addons != null) {
                JSONObject o = new JSONObject();
                o.put("t", "s"); o.put("v", addons.toString());
                out.put("addons_v2", o);
            }
            // Fila+posicao: lado que mexeu por ultimo vence inteiro,
            // senao misturava fila de um com posicao do outro.
            long lq = stampLong(local, "queue_updated_at");
            long rq = stampLong(remote, "queue_updated_at");
            JSONObject qsrc = rq > lq ? remote : local;
            String[] qkeys = {"queue_state", "queue_index", "queue_pos",
                "queue_song_id", "queue_updated_at", "queue_shuffle",
                "queue_repeat"};
            for (String qk : qkeys)
                if (qsrc != null && qsrc.has(qk)) out.put(qk, qsrc.opt(qk));
            // Aprendizado de abertura: amostras dos dois aparelhos
            // unem (mediana), correcao de episodio mais recente vence.
            JSONObject skipL = stampObj(local, "skip_segments_v2");
            JSONObject skipR = stampObj(remote, "skip_segments_v2");
            if (skipL != null || skipR != null) {
                JSONObject o = new JSONObject();
                o.put("t", "s");
                o.put("v", SkipSegments.mergeStores(
                    SkipSegments.store(skipL == null ? "" : skipL.toString()),
                    SkipSegments.store(skipR == null ? "" : skipR.toString()))
                    .toString());
                out.put("skip_segments_v2", o);
            }
            JSONArray cont = mergeContinue(local, remote);
            if (cont != null) {
                JSONObject o = new JSONObject();
                o.put("t", "s"); o.put("v", cont.toString());
                out.put("jam_continue", o);
            }
            // Destaque do dia: merge próprio (não LWW na chave
            // inteira, que fazia o histórico de 30 dias regredir
            // e o destaque trocar no meio do dia).
            JSONObject hero = mergeHeroSeen(local, remote);
            if (hero != null) {
                JSONObject o = new JSONObject();
                o.put("t", "s"); o.put("v", hero.toString());
                out.put("hero_seen", o);
            }
        } catch (Exception ignored) {}
        return out;
    }
    String stampStr(JSONObject data, String key) {
        try {
            JSONObject o = data == null ? null : data.optJSONObject(key);
            return o == null ? null : o.optString("v", null);
        } catch (Exception e) { return null; }
    }
    // Perfil generico de fabrica: "Perfil 1" sem foto, mesmo que
    // algum toque tenha carimbado updatedAt nele. Generico nunca
    // vence perfil personalizado da conta (nome/foto de verdade).
    static boolean profileGeneric(JSONObject o) {
        if (o == null) return true;
        String name = o.optString("name").trim();
        String avatar = o.optString("avatar").trim();
        return avatar.isEmpty()
            && (name.isEmpty() || name.matches("Perfil \\d+"));
    }
    // So padroes de fabrica: nenhum perfil personalizado.
    boolean profilesDefaultOnly(JSONArray profs) {
        if (profs == null) return true;
        for (int i = 0; i < profs.length(); i++) {
            JSONObject o = profs.optJSONObject(i);
            if (o == null) continue;
            String id = o.optString("id");
            if (id.isEmpty() || id.equals("convidado")) continue;
            if (profileGeneric(o)) continue;
            return false;
        }
        return true;
    }
    JSONObject profileById(JSONArray profs, String id) {
        if (profs == null || id == null) return null;
        for (int i = 0; i < profs.length(); i++) {
            JSONObject o = profs.optJSONObject(i);
            if (o != null && id.equals(o.optString("id"))) return o;
        }
        return null;
    }
    String mergeActiveProfile(JSONObject local, JSONObject remote,
            boolean remoteNewer, JSONArray mergedProfs,
            JSONObject lKeyAt, JSONObject rKeyAt) {
        try {
            String la = stampStr(local, "taste_profile");
            String ra = stampStr(remote, "taste_profile");
            boolean lDef = profilesDefaultOnly(
                songArray(local, "taste_profiles_v2"));
            boolean rDef = profilesDefaultOnly(
                songArray(remote, "taste_profiles_v2"));
            // Ativo generico ("Perfil 1" sem foto) de um lado nao
            // segura o aparelho quando o outro lado tem o perfil
            // personalizado da conta ativo: adota o da conta.
            boolean lGen = profileGeneric(profileById(
                songArray(local, "taste_profiles_v2"), la));
            boolean rGen = profileGeneric(profileById(
                songArray(remote, "taste_profiles_v2"), ra));
            String pick;
            if (lDef && !rDef && ra != null && !ra.isEmpty()) pick = ra;
            else if (rDef && !lDef && la != null && !la.isEmpty())
                pick = la;
            else if (lGen && !rGen && ra != null && !ra.isEmpty()
                    && !"convidado".equals(ra)) pick = ra;
            else if (rGen && !lGen && la != null && !la.isEmpty()
                    && !"convidado".equals(la)) pick = la;
            else if (la == null || la.isEmpty()) pick = ra;
            else if (ra == null || ra.isEmpty()) pick = la;
            else {
                long lt = lKeyAt == null ? 0
                    : lKeyAt.optLong("taste_profile", 0);
                long rt = rKeyAt == null ? 0
                    : rKeyAt.optLong("taste_profile", 0);
                if (lt != rt) pick = lt > rt ? la : ra;
                else pick = remoteNewer ? ra : la;
            }
            if (mergedProfs == null || mergedProfs.length() == 0)
                return pick;
            String firstReal = "", firstAny = "";
            for (int i = 0; i < mergedProfs.length(); i++) {
                JSONObject o = mergedProfs.optJSONObject(i);
                if (o == null || o.optString("id").isEmpty()) continue;
                String id = o.optString("id");
                if (firstAny.isEmpty()) firstAny = id;
                if (firstReal.isEmpty() && !id.equals("convidado"))
                    firstReal = id;
                if (id.equals(pick)) return pick;
            }
            return !firstReal.isEmpty() ? firstReal : firstAny;
        } catch (Exception e) { return null; }
    }
    // Chave do addon no sync (mesma regra no PC): base sem
    // /manifest.json e sem barra final; sem base, cai pro nome.
    static String normalizeAddonBase(String base) {
        String u = base == null ? "" : base.trim();
        while (u.endsWith("/")) u = u.substring(0, u.length() - 1);
        if (u.endsWith("/manifest.json"))
            u = u.substring(0, u.length() - "/manifest.json".length());
        while (u.endsWith("/")) u = u.substring(0, u.length() - 1);
        return u;
    }
    static String addonSyncKey(JSONObject a) {
        if (a == null) return "";
        String base = normalizeAddonBase(a.optString("base"));
        if (!base.isEmpty()) return base;
        String name = a.optString("name").trim();
        return name.isEmpty() ? "" : "name:" + name;
    }
    // addons_v2: uniao por chave; entrada com updatedAt maior
    // vence (instalar/atualizar/ativar/desativar/reordenar grava
    // updatedAt=agora); ordem = lista mais recente primeiro +
    // extras da outra; lapide addons_deleted {base: ts} descarta
    // entrada com updatedAt menor que a remocao.
    JSONArray mergeAddons(JSONObject local, JSONObject remote,
            boolean remoteNewer, JSONObject deleted,
            JSONObject lKeyAt, JSONObject rKeyAt) {
        try {
            JSONArray la = songArray(local, "addons_v2");
            JSONArray ra = songArray(remote, "addons_v2");
            if (la == null && ra == null) return null;
            long lt = lKeyAt == null ? 0
                : lKeyAt.optLong("addons_v2", 0);
            long rt = rKeyAt == null ? 0
                : rKeyAt.optLong("addons_v2", 0);
            if (lt == 0 && la != null)
                for (int i = 0; i < la.length(); i++) {
                    JSONObject o = la.optJSONObject(i);
                    if (o != null) lt = Math.max(lt,
                        o.optLong("updatedAt", 0));
                }
            if (rt == 0 && ra != null)
                for (int i = 0; i < ra.length(); i++) {
                    JSONObject o = ra.optJSONObject(i);
                    if (o != null) rt = Math.max(rt,
                        o.optLong("updatedAt", 0));
                }
            JSONArray primary, secondary;
            if (la == null) { primary = ra; secondary = null; }
            else if (ra == null) { primary = la; secondary = null; }
            else if (lt != rt) {
                primary = lt > rt ? la : ra;
                secondary = lt > rt ? ra : la;
            } else {
                primary = remoteNewer ? ra : la;
                secondary = remoteNewer ? la : ra;
            }
            Map<String, JSONObject> winner = new HashMap<>();
            JSONArray[] both = {primary, secondary};
            for (JSONArray arr : both) {
                if (arr == null) continue;
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.optJSONObject(i);
                    String key = addonSyncKey(o);
                    if (key.isEmpty()) continue;
                    JSONObject cur = winner.get(key);
                    // Empate: fica a da lista mais recente (primary
                    // entra primeiro e so troca por mais nova).
                    if (cur == null || o.optLong("updatedAt", 0)
                            > cur.optLong("updatedAt", 0))
                        winner.put(key, o);
                }
            }
            JSONArray out = new JSONArray();
            Set<String> placed = new HashSet<>();
            for (JSONArray arr : both) {
                if (arr == null) continue;
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.optJSONObject(i);
                    String key = addonSyncKey(o);
                    if (key.isEmpty() || !placed.add(key)) continue;
                    JSONObject w = winner.get(key);
                    long del = deleted == null ? 0
                        : deleted.optLong(key, 0);
                    if (del > w.optLong("updatedAt", 0)) continue;
                    out.put(w);
                }
            }
            return out;
        } catch (Exception e) { return null; }
    }
    long stampLong(JSONObject data, String key) {
        try {
            JSONObject o = data == null ? null : data.optJSONObject(key);
            return o == null ? 0 : o.optLong("v", 0);
        } catch (Exception e) { return 0; }
    }
    JSONObject stampObj(JSONObject data, String key) {
        try {
            JSONObject o = data == null ? null : data.optJSONObject(key);
            return o == null ? null : new JSONObject(o.optString("v", "{}"));
        } catch (Exception e) { return null; }
    }
    // {chave:{item:timestamp}} dos dois lados, maior timestamp vence.
    JSONObject mergeStampMap(JSONObject local, JSONObject remote, String key) {
        JSONObject lo = stampObj(local, key), ro = stampObj(remote, key);
        if (lo == null && ro == null) return null;
        JSONObject out = new JSONObject();
        try {
            JSONObject[] both = {lo, ro};
            for (JSONObject src : both) {
                if (src == null) continue;
                Iterator<String> it = src.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    JSONObject inner = src.optJSONObject(k);
                    if (inner == null) continue;
                    JSONObject cur = out.optJSONObject(k);
                    if (cur == null) { cur = new JSONObject(); out.put(k, cur); }
                    Iterator<String> i2 = inner.keys();
                    while (i2.hasNext()) {
                        String id = i2.next();
                        long ts = inner.optLong(id, 0);
                        if (ts > cur.optLong(id, 0)) cur.put(id, ts);
                    }
                }
            }
        } catch (Exception ignored) {}
        return out;
    }
    JSONObject mergeFlatStamps(JSONObject local, JSONObject remote, String key) {
        JSONObject lo = stampObj(local, key), ro = stampObj(remote, key);
        if (lo == null && ro == null) return null;
        JSONObject out = new JSONObject();
        try {
            JSONObject[] both = {lo, ro};
            for (JSONObject src : both) {
                if (src == null) continue;
                Iterator<String> it = src.keys();
                while (it.hasNext()) {
                    String id = it.next();
                    long ts = src.optLong(id, 0);
                    if (ts > out.optLong(id, 0)) out.put(id, ts);
                }
            }
        } catch (Exception ignored) {}
        return out;
    }
    // FNV-1a 32-bit, mesma conta do PC (hashStr em pc/app.js e
    // pc/merge.js): desempate determinístico igual nos dois.
    static int fnv1a(String str) {
        int h = 0x811c9dc5;
        String t = str == null ? "" : str;
        for (int i = 0; i < t.length(); i++) {
            h ^= t.charAt(i);
            h *= 16777619;
        }
        return h;
    }
    static String heroPicksKey(JSONArray picks) {
        StringBuilder b = new StringBuilder();
        if (picks != null) for (int i = 0; i < picks.length(); i++) {
            JSONObject o = picks.optJSONObject(i);
            if (b.length() > 0) b.append('|');
            b.append(o == null ? "" : o.optString("id"));
        }
        return b.toString();
    }
    static int heroValidPicks(JSONArray picks) {
        int n = 0;
        if (picks != null) for (int i = 0; i < picks.length(); i++) {
            JSONObject o = picks.optJSONObject(i);
            if (o != null && !o.optString("id").isEmpty()
                    && !o.optString("backdrop").isEmpty()) n++;
        }
        return n;
    }
    // hero_seen {profiles:{<perfil>:{day,picks,seen{id:ms}}}}:
    // seen une por id com o maior timestamp (histórico de 30
    // dias nunca regride); picks vencem pelo dia mais recente
    // e, no mesmo dia, pelo menor hash dos ids — os dois
    // aparelhos convergem pro mesmo destaque sem trocar no
    // meio do dia a cada sync. Chaves desconhecidas preservadas.
    JSONObject mergeHeroSeen(JSONObject local, JSONObject remote) {
        JSONObject lo = stampObj(local, "hero_seen");
        JSONObject ro = stampObj(remote, "hero_seen");
        if (lo == null && ro == null) return null;
        try {
            JSONObject out = new JSONObject();
            JSONObject[] both = {lo, ro};
            for (JSONObject src : both) {
                if (src == null) continue;
                Iterator<String> it = src.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    if (!k.equals("profiles") && !out.has(k))
                        out.put(k, src.opt(k));
                }
            }
            JSONObject lProf = lo == null ? null
                : lo.optJSONObject("profiles");
            JSONObject rProf = ro == null ? null
                : ro.optJSONObject("profiles");
            Set<String> profIds = new HashSet<>();
            if (lProf != null) {
                Iterator<String> it = lProf.keys();
                while (it.hasNext()) profIds.add(it.next());
            }
            if (rProf != null) {
                Iterator<String> it = rProf.keys();
                while (it.hasNext()) profIds.add(it.next());
            }
            JSONObject profiles = new JSONObject();
            long cutoff = System.currentTimeMillis()
                - 30L * 86400000L;
            for (String pid : profIds) {
                JSONObject lp = lProf == null ? null
                    : lProf.optJSONObject(pid);
                JSONObject rp = rProf == null ? null
                    : rProf.optJSONObject(pid);
                // seen: união, maior timestamp por id.
                Map<String, Long> seenMap = new HashMap<>();
                JSONObject[] profs = {lp, rp};
                for (JSONObject pr : profs) {
                    JSONObject seen = pr == null ? null
                        : pr.optJSONObject("seen");
                    if (seen == null) continue;
                    Iterator<String> it = seen.keys();
                    while (it.hasNext()) {
                        String id = it.next();
                        long ts = seen.optLong(id, 0);
                        Long cur = seenMap.get(id);
                        if (cur == null || ts > cur)
                            seenMap.put(id, ts);
                    }
                }
                List<String> seenIds = new ArrayList<>();
                for (Map.Entry<String, Long> e
                        : seenMap.entrySet())
                    if (e.getValue() >= cutoff)
                        seenIds.add(e.getKey());
                Collections.sort(seenIds,
                    new Comparator<String>() {
                        public int compare(String a, String b) {
                            return Long.compare(seenMap.get(b),
                                seenMap.get(a));
                        }});
                JSONObject seenOut = new JSONObject();
                for (int i = 0; i < seenIds.size() && i < 400; i++)
                    seenOut.put(seenIds.get(i),
                        seenMap.get(seenIds.get(i)));
                // picks: dia mais recente; mesmo dia, menor hash
                // dos ids. Picks inválidos (<3 com backdrop) não
                // derrubam picks válidos do outro aparelho.
                JSONObject winner = lp;
                if (lp == null) winner = rp;
                else if (rp != null) {
                    String ld = lp.optString("day");
                    String rd = rp.optString("day");
                    boolean lOk = heroValidPicks(
                        lp.optJSONArray("picks")) >= 3;
                    boolean rOk = heroValidPicks(
                        rp.optJSONArray("picks")) >= 3;
                    if (lOk != rOk) winner = lOk ? lp : rp;
                    else if (!ld.equals(rd))
                        winner = ld.compareTo(rd) > 0 ? lp : rp;
                    else {
                        int lh = fnv1a(heroPicksKey(
                            lp.optJSONArray("picks")));
                        int rh = fnv1a(heroPicksKey(
                            rp.optJSONArray("picks")));
                        winner = Integer.compareUnsigned(lh, rh) <= 0
                            ? lp : rp;
                    }
                }
                JSONObject profOut = new JSONObject();
                // Desconhecidas dos dois lados, depois o vencedor
                // manda em day/picks.
                for (JSONObject pr : profs) {
                    if (pr == null) continue;
                    Iterator<String> it = pr.keys();
                    while (it.hasNext()) {
                        String k = it.next();
                        if (!k.equals("seen") && !profOut.has(k))
                            profOut.put(k, pr.opt(k));
                    }
                }
                if (winner != null) {
                    profOut.put("day", winner.optString("day"));
                    JSONArray picks = winner.optJSONArray("picks");
                    profOut.put("picks",
                        picks == null ? new JSONArray() : picks);
                }
                profOut.put("seen", seenOut);
                profiles.put(pid, profOut);
            }
            out.put("profiles", profiles);
            return out;
        } catch (Exception e) { return null; }
    }
    JSONArray filterTombstoned(JSONArray arr, String key,
            JSONObject tomb, JSONObject readded) {
        try {
            JSONObject tk = tomb == null ? null : tomb.optJSONObject(key);
            if (tk == null) return arr;
            JSONObject rk = readded == null ? null : readded.optJSONObject(key);
            JSONArray out = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                String id;
                if (o != null) id = o.optString("id") + "|"
                    + o.optString("title");
                else {
                    id = arr.optString(i);
                    if (id.isEmpty()) continue;
                }
                long del = tk.optLong(id, 0);
                long add = rk == null ? 0 : rk.optLong(id, 0);
                if (del <= add) out.put(arr.opt(i));
            }
            return out;
        } catch (Exception e) { return arr; }
    }
    // Perfis: uniao por id (criar num aparelho aparece no outro),
    // edicao mais recente vence, exclusao (lapide) vence edicao
    // antiga. Convidado sempre fica; nunca sobra zero perfil.
    JSONArray mergeProfiles(JSONObject local, JSONObject remote,
            boolean remoteNewer) {
        try {
            JSONArray la = songArray(local, "taste_profiles_v2");
            JSONArray ra = songArray(remote, "taste_profiles_v2");
            if (la == null && ra == null) return null;
            JSONObject tomb = mergeFlatStamps(local, remote,
                "taste_profiles_deleted");
            Map<String, JSONObject> byId = new HashMap<>();
            List<String> order = new ArrayList<>();
            JSONArray[] both = remoteNewer
                ? new JSONArray[]{la, ra} : new JSONArray[]{ra, la};
            for (JSONArray arr : both) {
                if (arr == null) continue;
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.optJSONObject(i);
                    if (o == null || o.optString("id").isEmpty()) continue;
                    String id = o.optString("id");
                    JSONObject cur = byId.get(id);
                    if (cur == null) { byId.put(id, o); order.add(id); }
                    else if (profileGeneric(cur) && !profileGeneric(o))
                        byId.put(id, o);
                    else if (!profileGeneric(o) || profileGeneric(cur)) {
                        if (o.optLong("updatedAt", 0)
                                >= cur.optLong("updatedAt", 0))
                            byId.put(id, o);
                    }
                }
            }
            JSONArray out = new JSONArray();
            int real = 0;
            for (String id : order) {
                JSONObject o = byId.get(id);
                // Sem perfil "Convidado" pronto (19/12): some da
                // lista mesclada; convidado e sessao, nao perfil.
                if (id.equals("convidado")) continue;
                long del = tomb == null ? 0 : tomb.optLong(id, 0);
                if (del > o.optLong("updatedAt", 0)) continue;
                out.put(o); real++;
            }
            if (real == 0) {
                // Todos apagados dos dois lados: mantem o mais novo.
                JSONObject best = null;
                for (String id : order) {
                    if (id.equals("convidado")) continue;
                    JSONObject o = byId.get(id);
                    if (best == null || o.optLong("updatedAt", 0)
                            > best.optLong("updatedAt", 0)) best = o;
                }
                if (best != null) out.put(best);
            }
            return out;
        } catch (Exception e) { return null; }
    }
    JSONArray songArray(JSONObject data, String key) {
        try {
            JSONObject o = data == null ? null : data.optJSONObject(key);
            if (o == null) return null;
            return new JSONArray(o.optString("v", "[]"));
        } catch (Exception e) { return null; }
    }
    JSONArray unionSongArrays(JSONObject local, JSONObject remote, String key) {
        JSONArray la = songArray(local, key), ra = songArray(remote, key);
        if (la == null && ra == null) return null;
        JSONArray out = new JSONArray();
        Set<String> seen = new HashSet<>();
        JSONArray[] both = {la, ra};
        for (JSONArray arr : both) {
            if (arr == null) continue;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                String id;
                if (o != null) id = o.optString("id") + "|"
                    + o.optString("title");
                else {
                    id = arr.optString(i);
                    if (id.isEmpty()) continue;
                }
                if (seen.add(id)) out.put(arr.opt(i));
            }
        }
        return out;
    }
    JSONObject mergePlaylists(JSONObject local, JSONObject remote) {
        try {
            JSONObject lo = null, ro = null;
            JSONObject lk = local == null ? null : local.optJSONObject("playlists");
            JSONObject rk = remote == null ? null : remote.optJSONObject("playlists");
            if (lk != null) lo = new JSONObject(lk.optString("v", "{}"));
            if (rk != null) ro = new JSONObject(rk.optString("v", "{}"));
            if (lo == null && ro == null) return null;
            JSONObject out = new JSONObject();
            JSONObject[] both = {lo, ro};
            for (JSONObject src : both) {
                if (src == null) continue;
                Iterator<String> it = src.keys();
                while (it.hasNext()) {
                    String name = it.next();
                    JSONArray cur = out.optJSONArray(name);
                    JSONArray add = src.optJSONArray(name);
                    if (cur == null) { out.put(name, add == null ? new JSONArray() : add); continue; }
                    Set<String> seen = new HashSet<>();
                    for (int i = 0; i < cur.length(); i++) {
                        JSONObject o = cur.optJSONObject(i);
                        if (o != null) seen.add(o.optString("id") + "|" + o.optString("title"));
                    }
                    if (add != null) for (int i = 0; i < add.length(); i++) {
                        JSONObject o = add.optJSONObject(i);
                        if (o != null && seen.add(o.optString("id") + "|" + o.optString("title")))
                            cur.put(o);
                    }
                }
            }
            return out;
        } catch (Exception e) { return null; }
    }
    JSONArray mergeContinue(JSONObject local, JSONObject remote) {
        try {
            JSONObject lk = local == null ? null : local.optJSONObject("jam_continue");
            JSONObject rk = remote == null ? null : remote.optJSONObject("jam_continue");
            if (lk == null && rk == null) return null;
            // jam_continue pode ser array ou objeto; uniao por id/titulo
            // mantendo a maior posicao quando der para comparar.
            JSONArray la = null, ra = null;
            try { if (lk != null) la = new JSONArray(lk.optString("v", "[]")); } catch (Exception ignored) {}
            try { if (rk != null) ra = new JSONArray(rk.optString("v", "[]")); } catch (Exception ignored) {}
            if (la == null && ra == null) return null;
            Map<String, JSONObject> byKey = new HashMap<>();
            JSONArray[] both = {la, ra};
            for (JSONArray arr : both) {
                if (arr == null) continue;
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.optJSONObject(i);
                    if (o == null) continue;
                    String k = o.optString("profile") + "|" + o.optString("id")
                        + "|" + o.optString("title")
                        + "|" + o.optInt("season") + "|" + o.optInt("episode");
                    JSONObject old = byKey.get(k);
                    // Mais recente vence (nao a maior posicao): se a
                    // pessoa voltou atras no outro aparelho, vale isso.
                    if (old == null
                            || o.optLong("updatedAt") > old.optLong("updatedAt")
                            || (o.optLong("updatedAt") == old.optLong("updatedAt")
                                && o.optLong("pos") > old.optLong("pos")))
                        byKey.put(k, o);
                }
            }
            List<JSONObject> vals = new ArrayList<>(byKey.values());
            Collections.sort(vals, new Comparator<JSONObject>() {
                public int compare(JSONObject x, JSONObject y) {
                    return Long.compare(y.optLong("updatedAt"),
                        x.optLong("updatedAt"));
                }});
            JSONArray out = new JSONArray();
            for (JSONObject o : vals) if (out.length() < 20) out.put(o);
            return out;
        } catch (Exception e) { return null; }
    }

    // ---------- HTTP generico ----------
    static class Resp { int code; String body = ""; }
    Resp http(String url, String method, String body, String contentType,
              Map<String, String> headers) {
        Resp r = new Resp();
        HttpURLConnection c = null;
        try {
            // Redirect manual: https->http com credencial e
            // recusado; trocar de host derruba Authorization/
            // Cookie (NetGuard.openFollowing).
            c = NetGuard.openFollowing(url, method, headers,
                body == null ? null : body.getBytes("UTF-8"),
                contentType, "LilHub/2.15", "application/json",
                10000, 30000);
            r.code = c.getResponseCode();
            InputStream in = r.code >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in != null) {
                // Teto de leitura: resposta gigante/hostil nao
                // estoura a memoria (chunk do sync tem 400 mil).
                BufferedReader br = new BufferedReader(new InputStreamReader(in, "UTF-8"));
                StringBuilder sb = new StringBuilder();
                char[] buf = new char[16384]; int n;
                while ((n = br.read(buf)) > 0) {
                    if (sb.length() + n > 20 * 1024 * 1024)
                        throw new Exception("resposta grande demais");
                    sb.append(buf, 0, n);
                }
                br.close(); r.body = sb.toString();
            }
        } catch (Exception e) { r.code = -1; r.body = String.valueOf(e.getMessage()); }
        finally { if (c != null) c.disconnect(); }
        return r;
    }
    String form(Map<String, String> m) {
        StringBuilder sb = new StringBuilder();
        try {
            for (Map.Entry<String, String> e : m.entrySet()) {
                if (sb.length() > 0) sb.append('&');
                sb.append(URLEncoder.encode(e.getKey(), "UTF-8")).append('=')
                  .append(URLEncoder.encode(e.getValue(), "UTF-8"));
            }
        } catch (Exception ignored) {}
        return sb.toString();
    }
    Map<String, String> bearer(String token) {
        Map<String, String> h = new HashMap<>();
        h.put("Authorization", "Bearer " + token);
        return h;
    }

    // ---------- conta propria + sync (servidor do usuario) ----------
    String syncBase() {
        String u = a.prefs.getString("sync_server_url", "").trim();
        while (u.endsWith("/")) u = u.substring(0, u.length() - 1);
        return u;
    }
    void passwordDialog(String title, final MainActivity.Cb<String> cb) {
        final EditText et = new EditText(a);
        et.setHint("Senha (não fica salva no app)");
        et.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        et.setTransformationMethod(PasswordTransformationMethod.getInstance());
        et.setSingleLine(true);
        new AlertDialog.Builder(a, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle(title).setView(et)
            .setPositiveButton("OK", new DialogInterface.OnClickListener() {
                public void onClick(DialogInterface d, int w) { cb.ok(et.getText().toString()); }
            })
            .setNegativeButton("Cancelar", null).show();
    }
    void accountAuth(final boolean register) {
        final String base = syncBase();
        final String email = a.prefs.getString("sync_email", "").trim();
        if (base.isEmpty()) { toast("Configure a URL do servidor de sincronização."); return; }
        if (email.isEmpty() || !email.contains("@")) { toast("Configure seu e-mail da conta Lil Hub."); return; }
        passwordDialog(register ? "Criar conta Lil Hub" : "Entrar na conta Lil Hub",
            new MainActivity.Cb<String>() { public void ok(final String pass) {
                if (pass == null || pass.length() < 8) {
                    toast("Senha precisa de pelo menos 8 caracteres."); return;
                }
                toast(register ? "Criando conta…" : "Entrando…");
                a.net.execute(new Runnable() { public void run() {
                    try {
                        JSONObject body = new JSONObject();
                        body.put("email", email); body.put("password", pass);
                        Resp r = http(base + (register ? "/auth/register" : "/auth/login"),
                            "POST", body.toString(), "application/json", null);
                        JSONObject o = new JSONObject(r.body);
                        if ((r.code == 200 || r.code == 201) && !o.optString("token").isEmpty()) {
                            saveSecretPref("sync_token", o.optString("token"));
                            toast(register ? "Conta criada. Guardando suas coisas…" : "Bem-vindo de volta!");
                            syncNow(true);
                        } else toast("Não deu: " + o.optString("error", "servidor respondeu " + r.code));
                    } catch (Exception e) {
                        toast("Servidor de sincronização não respondeu. Confira a URL.");
                    }
                    refreshSettings();
                }});
            }});
    }
    void syncNow(final boolean announce) {
        final String base = syncBase();
        final String token = secretPref("sync_token");
        if (base.isEmpty() || token.isEmpty()) {
            if (announce) toast("Entre na conta e configure o servidor para sincronizar.");
            return;
        }
        if (announce) toast("Sincronizando…");
        a.net.execute(new Runnable() { public void run() {
            try {
                Resp g = http(base + "/sync", "GET", null, null, bearer(token));
                if (g.code != 200) { toast("Sync falhou (servidor " + g.code + ")."); return; }
                JSONObject remote = new JSONObject(g.body);
                JSONObject remoteData = remote.optJSONObject("data");
                long remoteAt = parseIso(remote.optString("updatedAt"));
                long localAt = a.prefs.getLong("sync_updated_at", 0);
                JSONObject local = exportData(false);
                JSONObject merged = remoteData == null ? local
                    : mergeData(local, remoteData, remoteAt > localAt);
                final JSONObject fMerged = merged;
                a.ui.post(new Runnable() { public void run() { applyData(fMerged, false, APPLY_SERVER); }});
                JSONObject put = new JSONObject();
                put.put("data", merged);
                Resp p = http(base + "/sync", "PUT", put.toString(),
                    "application/json", bearer(token));
                if (p.code == 200) {
                    long at = parseIso(new JSONObject(p.body).optString("updatedAt"));
                    a.prefs.edit().putLong("sync_updated_at",
                        at > 0 ? at : System.currentTimeMillis()).apply();
          if (announce) toast("Sincronizado");
                } else if (announce) toast("Baixei, mas não consegui enviar (servidor " + p.code + ").");
            } catch (Exception e) {
                if (announce) toast("Sync falhou: servidor não respondeu.");
            }
            refreshSettings();
        }});
    }
    long parseIso(String s) {
        if (s == null || s.isEmpty() || s.equals("null")) return 0;
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            f.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            return f.parse(s).getTime();
        } catch (Exception e) {
            try { return Long.parseLong(s); } catch (Exception e2) { return 0; }
        }
    }



    // Lembrete ocasional removido em 19/12: login virou
    // obrigatorio, com portao na abertura (showLoginGate).

    // ---------- Firebase Auth + Firestore (REST oficial, sem SDK) ----------
    // Configuracao e do usuario (Ajustes): API key web + project id do
    // projeto Firebase gratuito dele. Nada embutido no codigo. Senha
    // nunca salva; id/refresh token ficam cifrados no AndroidKeyStore.
    boolean firebaseLogged() {
        return !a.prefs.getString("fb_uid", "").isEmpty()
            && !a.prefs.getString("fb_refresh_token_enc", "").isEmpty();
    }
    // ---------- login obrigatorio (decisao dele 19/12) ----------
    // Portao na abertura: sem sessao guardada, tela de login em
    // tela cheia, sem pular. Com sessao guardada entra direto,
    // inclusive offline (a sincronizacao espera a rede). Trava
    // de seguranca: build sem configuracao do login NAO tranca
    // ninguem fora -- libera e registra no log.
    boolean loginGateActive = false;
    // Convidado (pedido dele 19/12): ID gerado neste aparelho,
    // guardado nas preferencias. Usa na hora, sem conta; os
    // dados ficam neste aparelho e mesclam na conta quando a
    // pessoa fizer login depois. Desinstalar ou trocar de
    // aparelho sem login perde o convidado -- dito na tela.
    boolean guestActive() {
        return a.prefs.getBoolean("guest_active", false)
            && !a.prefs.getString("guest_id", "").isEmpty();
    }
    boolean hasSession() { return firebaseLogged() || guestActive(); }
    String ensureGuestId() {
        String id = a.prefs.getString("guest_id", "");
        if (id.isEmpty()) {
            id = "convidado-" + java.util.UUID.randomUUID().toString();
            a.prefs.edit().putString("guest_id", id).apply();
        }
        return id;
    }
    void enterAsGuest() {
        ensureGuestId();
        a.prefs.edit().putBoolean("guest_active", true).apply();
        toast("Você entrou como convidado.");
        closeLoginModal();
    }
    void exitGuest() {
        // Sai do convidado sem apagar nada: o ID e os dados
        // ficam neste aparelho; entrar como convidado de novo
        // retoma o mesmo ID. Volta pro portao de login.
        a.prefs.edit().putBoolean("guest_active", false).apply();
        refreshSettings();
        showLoginGate();
    }
    boolean loginRequired() {
        if (hasSession()) return false;
        if (!firebaseConfigured()) {
            android.util.Log.w("LilHub", "login obrigatorio "
                + "desligado: configuracao ausente nesta build");
            return false;
        }
        return true;
    }
    boolean showLoginGate() {
        if (!loginRequired()) { loginGateActive = false; return false; }
        loginGateActive = true;
        // Nada do app atras: esconde a interface inteira, nao
        // so cobre. Toque/tecla nao alcanca home, menus nem
        // player enquanto nao houver sessao.
        if (a.mainLayout != null)
            a.mainLayout.setVisibility(View.INVISIBLE);
        showLoginModal(false);
        return true;
    }
    // Fundo do portao consome todo toque: apertar em lugar
    // vazio nao atravessa pra interface de tras (furo que ele
    // achou na v2.37.42).
    void sealGateFrame(android.widget.FrameLayout fr) {
        fr.setClickable(true);
        fr.setFocusable(true);
        fr.setOnTouchListener(new View.OnTouchListener() {
            public boolean onTouch(View v, android.view.MotionEvent e) {
                return true;
            }});
    }
    JSONObject fbAssetConfig;
    String fbCfg(String key) {
        // Configuracao do projeto fica fora da interface: arquivo local
        // assets/firebase-config.json preenchido pelo desenvolvedor
        // (ver firebase/README.md; nunca commitar o Secret). Prefs
        // antigas valem como fallback para nao quebrar quem ja configurou.
        if (fbAssetConfig == null) {
            fbAssetConfig = new JSONObject();
            try {
                InputStream in = a.getAssets().open("firebase-config.json");
                BufferedReader br = new BufferedReader(
                    new InputStreamReader(in, "UTF-8"));
                StringBuilder sb = new StringBuilder(); String line;
                while ((line = br.readLine()) != null) sb.append(line);
                br.close();
                fbAssetConfig = new JSONObject(sb.toString());
            } catch (Exception ignored) {}
        }
        String assetKey = key.equals("fb_api_key") ? "apiKey"
            : key.equals("fb_project_id") ? "projectId"
            : key.equals("fb_google_client_id") ? "googleOAuthClientId"
            : key.equals("fb_google_broker_url") ? "googleAuthBrokerUrl"
            : key.equals("fb_google_web_client_id") ? "googleWebClientId"
            : "";
        String v = assetKey.isEmpty() ? "" : fbAssetConfig.optString(assetKey).trim();
        if (!v.isEmpty() && !v.startsWith("COLE_")) return v;
        return a.prefs.getString(key, "").trim();
    }
    boolean firebaseConfigured() {
        return !fbCfg("fb_api_key").isEmpty() && !fbCfg("fb_project_id").isEmpty();
    }
    SecretKey fbKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias("lilhub_firebase_session")) {
            return ((KeyStore.SecretKeyEntry) ks.getEntry(
                "lilhub_firebase_session", null)).getSecretKey();
        }
        KeyGenerator kg = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder("lilhub_firebase_session",
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
        return kg.generateKey();
    }
    String fbEncrypt(String plain) {
        if (plain == null || plain.isEmpty()) return "";
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, fbKey());
            byte[] iv = c.getIV();
            byte[] out = c.doFinal(plain.getBytes("UTF-8"));
            return android.util.Base64.encodeToString(iv, android.util.Base64.NO_WRAP)
                + ":" + android.util.Base64.encodeToString(out, android.util.Base64.NO_WRAP);
        } catch (Exception e) { return ""; }
    }
    String fbDecrypt(String stored) {
        if (stored == null || stored.isEmpty() || !stored.contains(":")) return "";
        try {
            String[] parts = stored.split(":", 2);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, fbKey(), new GCMParameterSpec(128,
                android.util.Base64.decode(parts[0], android.util.Base64.NO_WRAP)));
            return new String(c.doFinal(android.util.Base64.decode(
                parts[1], android.util.Base64.NO_WRAP)), "UTF-8");
        } catch (Exception e) { return ""; }
    }
    String firebaseError(Resp r) {
        String msg = "";
        try {
            JSONObject o = new JSONObject(r.body);
            JSONObject err = o.optJSONObject("error");
            msg = err == null ? o.optString("error") : err.optString("message");
        } catch (Exception ignored) {}
        if (msg.contains("EMAIL_EXISTS")) return "Esse e-mail já tem conta. Use Entrar.";
        if (msg.contains("INVALID_LOGIN_CREDENTIALS") || msg.contains("INVALID_PASSWORD")
                || msg.contains("EMAIL_NOT_FOUND"))
            return "E-mail ou senha não conferem.";
        if (msg.contains("WEAK_PASSWORD")) return "Senha fraca: use pelo menos 6 caracteres.";
        if (msg.contains("OPERATION_NOT_ALLOWED"))
            return "Esse jeito de entrar ainda não está liberado. Tente outro.";
        if (msg.contains("TOO_MANY_ATTEMPTS")) return "Muitas tentativas. Espere um pouco.";
        if (msg.contains("INVALID_EMAIL")) return "E-mail inválido.";
        if (msg.contains("API key not valid") || r.code == 400 && msg.contains("API_KEY"))
            return "Não consegui entrar agora. Tente de novo em instantes.";
        return "Não consegui entrar agora. Tente de novo em instantes.";
    }
    void firebaseSaveSession(JSONObject o, String provider) {
        String idToken = o.optString("idToken", o.optString("id_token"));
        String refresh = o.optString("refreshToken", o.optString("refresh_token"));
        long expires = o.optLong("expiresIn", o.optLong("expires_in", 3600));
        SharedPreferences.Editor ed = a.prefs.edit();
        ed.putString("fb_uid", o.optString("localId", o.optString("user_id",
            a.prefs.getString("fb_uid", ""))));
        String email = o.optString("email");
        if (!email.isEmpty()) ed.putString("fb_email", email);
        if (!provider.isEmpty()) ed.putString("fb_provider", provider);
        // Criptografia falhou (vazio): mantem o token guardado,
        // nunca sobrescreve sessao boa com vazio.
        if (!idToken.isEmpty()) {
            String enc = fbEncrypt(idToken);
            if (!enc.isEmpty()) ed.putString("fb_id_token_enc", enc);
        }
        if (!refresh.isEmpty()) {
            String enc = fbEncrypt(refresh);
            if (!enc.isEmpty()) ed.putString("fb_refresh_token_enc", enc);
        }
        ed.putLong("fb_token_expires_at",
            System.currentTimeMillis() + Math.max(60, expires - 120) * 1000L);
        ed.apply();
    }
    // ---------- login em painel (igual referencia, cores Lil Hub) ----------
    // Criar conta/Entrar abre este painel sobre os Ajustes, nao a
    // tela antiga "Sua conta": titulo, conta/e-mail, senha,
    // esqueceu a senha, botao principal e outras opcoes reais
    // (Google). Sem termo tecnico, sem botao morto.
    void showLoginModal(final boolean register) {
        final boolean gate = loginGateActive && loginRequired();
        android.widget.FrameLayout fr = new android.widget.FrameLayout(a);
        // Portao: fundo opaco cobrindo tudo, nada da home atras.
        fr.setBackgroundColor(gate ? MainActivity.BG : 0xB3000000);
        if (gate) sealGateFrame(fr);
        LinearLayout panel = a.col();
        panel.setClickable(true);
        panel.setBackground(a.settingsGrad(MainActivity.CARD2, MainActivity.BG, 26));
        if (a.PHONE) a.pad(panel, 40, 34, 40, 36);
        else a.pad(panel, 54, 40, 54, 44);
        // topo: marca + fechar
        LinearLayout top = a.row();
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.addView(a.tv("LIL HUB {dot}", 13, MainActivity.GREEN, true));
        LinearLayout tsp = a.col();
        top.addView(tsp, a.lpM(0, 1, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) tsp.getLayoutParams()).weight = 1;
        if (!gate) {
            TextView close = a.tv("{close}", 20, MainActivity.MUT, true);
            close.setGravity(Gravity.CENTER);
            a.pad(close, 18, 10, 18, 10);
            a.focusable(close, MainActivity.CARD2, 40);
            close.setContentDescription("Fechar");
            close.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { a.closeOverlay(); } });
            top.addView(close);
        }
        panel.addView(top);
        TextView title = a.tv(register ? "Criar conta" : "Login",
            30, MainActivity.TXT, true);
        title.setGravity(Gravity.CENTER);
        panel.addView(title, a.lpM(-1, -2, 0, 10, 0, 4));
        TextView sub = a.tv(gate
            ? "Entre pra guardar seus favoritos e continuar de onde "
                + "parou em qualquer aparelho."
            : "Suas coisas iguais no celular e no projetor.",
            14, MainActivity.MUT, false);
        sub.setGravity(Gravity.CENTER);
        panel.addView(sub, a.lpM(-1, -2, 0, 0, 0, 30));
        panel.addView(a.tv("Conta:", 15, MainActivity.TXT, true),
            a.lpM(-1, -2, 0, 0, 0, 8));
        final EditText emailEt = loginField("Seu e-mail", false);
        emailEt.setText(a.prefs.getString("fb_email", ""));
        emailEt.setSelection(emailEt.getText().length());
        panel.addView(emailEt, a.lpM(-1, -2, 0, 0, 0, 22));
        panel.addView(a.tv("Senha:", 15, MainActivity.TXT, true),
            a.lpM(-1, -2, 0, 0, 0, 8));
        final EditText passEt = loginField("Sua senha", true);
        panel.addView(passEt, a.lpM(-1, -2, 0, 0, 0, 10));
        LinearLayout forgotRow = a.row();
        forgotRow.setGravity(Gravity.RIGHT);
        TextView forgot = a.tv("Esqueceu a senha", 14,
            MainActivity.GREEN, true);
        a.pad(forgot, 16, 10, 16, 10);
        a.focusable(forgot, MainActivity.CARD2, 40);
        forgot.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                String email = emailEt.getText().toString().trim();
                if (email.isEmpty() || !email.contains("@")) {
                    toast("Digite seu e-mail primeiro.");
                    emailEt.requestFocus(); return;
                }
                a.prefs.edit().putString("fb_email", email).apply();
                firebaseResetPasswordWith(email);
            }});
        forgotRow.addView(forgot);
        panel.addView(forgotRow, a.lpM(-1, -2, 0, 0, 0, 22));
        TextView main = a.tv(register ? "Criar conta" : "Login",
            18, android.graphics.Color.BLACK, true);
        main.setGravity(Gravity.CENTER);
        a.pad(main, 30, 18, 30, 18);
        main.setBackground(a.settingsGrad(MainActivity.GREEN, 0xFF0E9F6E, 40));
        a.focusable(main, MainActivity.GREEN, 40);
        main.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                String email = emailEt.getText().toString().trim();
                String pass = passEt.getText().toString();
                if (email.isEmpty() || !email.contains("@")) {
                    toast("Digite seu e-mail.");
                    emailEt.requestFocus(); return;
                }
                if (pass.length() < 6) {
                    toast("Senha precisa de pelo menos 6 caracteres.");
                    passEt.requestFocus(); return;
                }
                a.prefs.edit().putString("fb_email", email).apply();
                firebaseEmailAuthWith(email, pass, register);
            }});
        panel.addView(main, a.lpM(-1, -2, 0, 0, 0, 30));
        // divisor + outras opcoes reais
        LinearLayout div = a.row();
        div.setGravity(Gravity.CENTER_VERTICAL);
        View line1 = new View(a);
        line1.setBackgroundColor(0x33FFFFFF);
        div.addView(line1, a.lpM(0, a.s(2), 0, 0, 18, 0));
        ((LinearLayout.LayoutParams) line1.getLayoutParams()).weight = 1;
        div.addView(a.tv("Outras opções de login", 14,
            MainActivity.MUT, true));
        View line2 = new View(a);
        line2.setBackgroundColor(0x33FFFFFF);
        div.addView(line2, a.lpM(0, a.s(2), 18, 0, 0, 0));
        ((LinearLayout.LayoutParams) line2.getLayoutParams()).weight = 1;
        panel.addView(div, a.lpM(-1, -2, 0, 0, 0, 24));
        LinearLayout opts = a.row();
        opts.setGravity(Gravity.CENTER);
        LinearLayout google = a.col();
        google.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView gIcon = a.tv("G", 24, MainActivity.TXT, true);
        gIcon.setGravity(Gravity.CENTER);
        gIcon.setBackground(a.roundStroke(0x1FFFFFFF, 100,
            MainActivity.GREEN, 3));
        google.addView(gIcon, a.lp(a.s(84), a.s(84)));
        TextView gLabel = a.tv("Google", 14, MainActivity.TXT, true);
        gLabel.setGravity(Gravity.CENTER);
        google.addView(gLabel, a.lpM(-1, -2, 0, 10, 0, 0));
        a.pad(google, 26, 14, 26, 14);
        a.focusable(google, MainActivity.CARD2, 24);
        google.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { firebaseGoogleAuth(); } });
        opts.addView(google);
        if (!a.PHONE) {
            LinearLayout qrOpt = a.col();
            qrOpt.setGravity(Gravity.CENTER_HORIZONTAL);
            TextView qIcon = a.tv("{qr}", 24, MainActivity.TXT, true);
            qIcon.setGravity(Gravity.CENTER);
            qIcon.setBackground(a.roundStroke(0x1FFFFFFF, 100,
                MainActivity.GREEN, 3));
            qrOpt.addView(qIcon, a.lp(a.s(84), a.s(84)));
            TextView qLabel = a.tv("Pelo celular", 14,
                MainActivity.TXT, true);
            qLabel.setGravity(Gravity.CENTER);
            qrOpt.addView(qLabel, a.lpM(-1, -2, 0, 10, 0, 0));
            a.pad(qrOpt, 26, 14, 26, 14);
            a.focusable(qrOpt, MainActivity.CARD2, 24);
            qrOpt.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { startQrLogin(); } });
            opts.addView(qrOpt, a.lpM(-2, -2, 36, 0, 0, 0));
        }
        panel.addView(opts, a.lpM(-1, -2, 0, 0, 0, 24));
        TextView toggle = a.tv(register
            ? "Já tem conta? Entrar" : "Primeira vez? Criar conta",
            15, MainActivity.GREEN, true);
        toggle.setGravity(Gravity.CENTER);
        a.pad(toggle, 20, 12, 20, 12);
        a.focusable(toggle, MainActivity.CARD2, 40);
        toggle.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { showLoginModal(!register); } });
        panel.addView(toggle, a.lpM(-1, -2, 0, 0, 0, gate ? 18 : 0));
        if (gate) {
            TextView guest = a.tv("Entrar como convidado", 17,
                MainActivity.TXT, true);
            guest.setGravity(Gravity.CENTER);
            a.pad(guest, 30, 16, 30, 16);
            guest.setBackground(a.roundStroke(0x2EFFFFFF, 40,
                0x33FFFFFF, 2));
            a.focusable(guest, MainActivity.CARD2, 40);
            guest.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { enterAsGuest(); } });
            panel.addView(guest, a.lpM(-1, -2, 0, 0, 0, 12));
            TextView guestNote = a.tv("Convidado usa na hora, sem "
                + "conta. Suas coisas ficam só neste aparelho: pra "
                + "sincronizar e não perder ao trocar de celular, "
                + "faça login depois.", 13, MainActivity.MUT, false);
            guestNote.setGravity(Gravity.CENTER);
            panel.addView(guestNote, a.lpM(-1, -2, 0, 0, 0, 0));
        }
        android.widget.FrameLayout.LayoutParams mp =
            new android.widget.FrameLayout.LayoutParams(
                a.PHONE ? -1 : a.s(780), -2);
        if (a.PHONE) mp.setMargins(a.s(30), a.s(30), a.s(30), a.s(30));
        mp.gravity = Gravity.CENTER;
        fr.addView(panel, mp);
        a.overlayKind = gate ? "loginGate" : "login";
        a.showOverlay(fr);
        a.ui.post(new Runnable() { public void run() {
            emailEt.requestFocus();
        }});
    }
    EditText loginField(String hint, boolean password) {
        EditText et = new EditText(a);
        et.setHint(hint);
        et.setHintTextColor(0xFF8A8A8A);
        et.setTextColor(MainActivity.TXT);
        et.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX,
            17 * a.S * 1.9f);
        et.setSingleLine(true);
        et.setBackground(a.roundStroke(0x2EFFFFFF, 16, 0x33FFFFFF, 2));
        a.pad(et, 26, 18, 26, 18);
        if (password) {
            et.setInputType(InputType.TYPE_CLASS_TEXT
                | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            et.setTransformationMethod(
                PasswordTransformationMethod.getInstance());
        } else {
            et.setInputType(InputType.TYPE_CLASS_TEXT
                | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        }
        return et;
    }
    void closeLoginModal() {
        a.ui.post(new Runnable() { public void run() {
            if (loginGateActive) {
                if (!hasSession()) { showLoginModal(false); return; }
                if (firebaseLogged() && guestActive())
                    a.prefs.edit().putBoolean("guest_active", false)
                        .apply();
                loginGateActive = false;
                if (a.mainLayout != null)
                    a.mainLayout.setVisibility(View.VISIBLE);
                a.closeOverlay();
                a.showHome();
                if (!pendingQrUri.isEmpty()) {
                    String u = pendingQrUri; pendingQrUri = "";
                    showQrApproveModal(Uri.parse(u));
                }
                return;
            }
            if ("login".equals(a.overlayKind)
                    || "loginGate".equals(a.overlayKind)
                    || "googleQr".equals(a.overlayKind)
                    || "qrConfirm".equals(a.overlayKind)
                    || "qrLogin".equals(a.overlayKind)) a.closeOverlay();
            if (!pendingQrUri.isEmpty() && firebaseLogged()) {
                String u = pendingQrUri; pendingQrUri = "";
                showQrApproveModal(Uri.parse(u));
                return;
            }
            if ("settings".equals(a.screen)) {
                a.settingsDetailOpen = false;
                a.settingsFocusTag = "set_acct_primary";
                a.showSettings();
            }
        }});
    }
    // ---------- QR code (login Google e login pelo celular) ----------
    Bitmap qrBitmap(String content, int sizePx) {
        try {
            java.util.EnumMap<com.google.zxing.EncodeHintType, Object> hints =
                new java.util.EnumMap<>(com.google.zxing.EncodeHintType.class);
            hints.put(com.google.zxing.EncodeHintType.MARGIN, 2);
            hints.put(com.google.zxing.EncodeHintType.CHARACTER_SET, "UTF-8");
            com.google.zxing.common.BitMatrix m =
                new com.google.zxing.MultiFormatWriter().encode(content,
                    com.google.zxing.BarcodeFormat.QR_CODE, sizePx, sizePx, hints);
            Bitmap bmp = Bitmap.createBitmap(sizePx, sizePx,
                Bitmap.Config.ARGB_8888);
            for (int y = 0; y < sizePx; y++)
                for (int x = 0; x < sizePx; x++)
                    bmp.setPixel(x, y, m.get(x, y)
                        ? android.graphics.Color.BLACK
                        : android.graphics.Color.WHITE);
            return bmp;
        } catch (Exception e) { return null; }
    }
    ImageView qrImage(String content, int size) {
        ImageView iv = new ImageView(a);
        Bitmap bmp = qrBitmap(content, 640);
        if (bmp != null) iv.setImageBitmap(bmp);
        iv.setBackgroundColor(android.graphics.Color.WHITE);
        iv.setContentDescription("Código para escanear com a câmera do celular");
        a.pad(iv, 16, 16, 16, 16);
        return iv;
    }
    String deviceDisplayName() {
        String name = "";
        try {
            name = Settings.Global.getString(a.getContentResolver(),
                Settings.Global.DEVICE_NAME);
        } catch (Exception ignored) {}
        if (name == null || name.trim().isEmpty()) name = Build.MODEL;
        if (name == null || name.trim().isEmpty())
            name = a.PHONE ? "Celular" : "Projetor";
        name = name.trim();
        return name.length() > 40 ? name.substring(0, 40) : name;
    }
    // Painel generico com QR grande no centro, igual desenho do login.
    LinearLayout qrPanel(String title, String subtitle, String qrContent,
            int qrSize) {
        LinearLayout panel = a.col();
        panel.setBackground(a.settingsGrad(MainActivity.CARD2, MainActivity.BG, 26));
        if (a.PHONE) a.pad(panel, 40, 34, 40, 36);
        else a.pad(panel, 54, 36, 54, 40);
        panel.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView t = a.tv(title, 28, MainActivity.TXT, true);
        t.setGravity(Gravity.CENTER);
        panel.addView(t, a.lpM(-1, -2, 0, 0, 0, 10));
        TextView sub = a.tv(subtitle, 15, MainActivity.MUT, false);
        sub.setGravity(Gravity.CENTER);
        panel.addView(sub, a.lpM(-1, -2, 0, 0, 0, 26));
        panel.addView(qrImage(qrContent, qrSize), a.lp(qrSize, qrSize));
        return panel;
    }
    android.widget.FrameLayout qrFrame(LinearLayout panel) {
        android.widget.FrameLayout fr = new android.widget.FrameLayout(a);
        fr.setBackgroundColor(loginGateActive && loginRequired()
            ? MainActivity.BG : 0xB3000000);
        if (loginGateActive && loginRequired()) sealGateFrame(fr);
        android.widget.FrameLayout.LayoutParams mp =
            new android.widget.FrameLayout.LayoutParams(
                a.PHONE ? -1 : a.s(860), -2);
        if (a.PHONE) mp.setMargins(a.s(30), a.s(30), a.s(30), a.s(30));
        mp.gravity = Gravity.CENTER;
        fr.addView(panel, mp);
        return fr;
    }
    TextView qrCancelButton(final Runnable action) {
        TextView cancel = a.tv("Cancelar", 16, MainActivity.TXT, true);
        cancel.setGravity(Gravity.CENTER);
        a.pad(cancel, 44, 16, 44, 16);
        cancel.setBackground(a.roundStroke(0x2EFFFFFF, 40, 0x33FFFFFF, 2));
        a.focusable(cancel, MainActivity.CARD2, 40);
        cancel.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { action.run(); } });
        return cancel;
    }
    void showGoogleQrModal(String link, String userCode) {
        LinearLayout panel = qrPanel("Entrar com Google",
            "Aponte a câmera do celular para o código, "
            + "entre com sua conta Google e autorize.",
            link, a.s(430));
        TextView or = a.tv("Ou abra google.com/device e digite:",
            14, MainActivity.MUT, false);
        or.setGravity(Gravity.CENTER);
        panel.addView(or, a.lpM(-1, -2, 0, 26, 0, 6));
        TextView code = a.tv(userCode, 30, MainActivity.GREEN, true);
        code.setGravity(Gravity.CENTER);
        panel.addView(code, a.lpM(-1, -2, 0, 0, 0, 26));
        panel.addView(qrCancelButton(new Runnable() { public void run() {
            googleAuthCancel = true;
            a.closeOverlay();
            showLoginModal(false);
        }}));
        a.overlayKind = "googleQr";
        a.showOverlay(qrFrame(panel));
    }
    // No celular nao faz sentido mostrar QR para escanear com o
    // proprio celular: abre o link direto (ja com o codigo) no
    // navegador e espera a autorizacao aqui no app.
    void openGoogleLink(String link) {
        try {
            a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(link)));
        } catch (Exception e) {
            toast("Não consegui abrir o navegador. Toque em Abrir o Google.");
        }
    }
    void showGooglePhoneModal(final String link, String userCode) {
        LinearLayout panel = a.col();
        panel.setBackground(a.settingsGrad(MainActivity.CARD2, MainActivity.BG, 26));
        a.pad(panel, 40, 34, 40, 36);
        panel.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView t = a.tv("Entrar com Google", 28, MainActivity.TXT, true);
        t.setGravity(Gravity.CENTER);
        panel.addView(t, a.lpM(-1, -2, 0, 0, 0, 12));
        TextView sub = a.tv("Abrimos o Google no navegador. Entre com sua "
            + "conta, autorize e volte para o Lil Hub — a entrada "
            + "termina sozinha aqui.", 15, MainActivity.MUT, false);
        sub.setGravity(Gravity.CENTER);
        panel.addView(sub, a.lpM(-1, -2, 0, 0, 0, 28));
        TextView open = a.tv("Abrir o Google", 17,
            android.graphics.Color.BLACK, true);
        open.setGravity(Gravity.CENTER);
        a.pad(open, 44, 18, 44, 18);
        open.setBackground(a.settingsGrad(MainActivity.GREEN, 0xFF0E9F6E, 40));
        a.focusable(open, MainActivity.GREEN, 40);
        open.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { openGoogleLink(link); } });
        panel.addView(open, a.lpM(-2, -2, 0, 0, 0, 26));
        TextView or = a.tv("Se pedir um código, digite:", 14,
            MainActivity.MUT, false);
        or.setGravity(Gravity.CENTER);
        panel.addView(or, a.lpM(-1, -2, 0, 0, 0, 6));
        TextView code = a.tv(userCode, 30, MainActivity.GREEN, true);
        code.setGravity(Gravity.CENTER);
        panel.addView(code, a.lpM(-1, -2, 0, 0, 0, 26));
        panel.addView(qrCancelButton(new Runnable() { public void run() {
            googleAuthCancel = true;
            a.closeOverlay();
            showLoginModal(false);
        }}));
        a.overlayKind = "googleQr";
        a.showOverlay(qrFrame(panel));
        openGoogleLink(link);
    }
    // TV mostra o QR; o celular logado escaneia e aprova.
    // A sessao vale 5 minutos, e de uso unico, e a conta viaja
    // cifrada com a chave que so existe dentro do QR (rede local).
    void startQrLogin() {
        if (!firebaseConfigured()) {
            toast("O login ainda não está liberado nesta versão."); return;
        }
        final String ip = localIp();
        if (ip.isEmpty()) {
            toast("Conecte este aparelho no Wi-Fi para entrar pelo celular.");
            return;
        }
        try {
            byte[] sid = new byte[16], key = new byte[32];
            SecureRandom rnd = new SecureRandom();
            rnd.nextBytes(sid); rnd.nextBytes(key);
            qrSession = b64Url(sid);
            qrKey = b64Url(key);
            qrExpiresAt = System.currentTimeMillis() + 5 * 60 * 1000L;
            qrAttempts = 0; pendingQrSession = null;
            final int gen = ++qrGeneration;
            startLanServer();
            String name = deviceDisplayName();
            String link = "lilhub://login?ip=" + a.enc(ip)
                + "&port=" + LAN_PORT
                + "&s=" + a.enc(qrSession)
                + "&k=" + a.enc(qrKey)
                + "&name=" + a.enc(name)
                + "&exp=" + qrExpiresAt;
            LinearLayout panel = qrPanel("Entrar pelo celular",
                "Abra a câmera do celular, aponte para o código "
                + "e aprove a entrada neste aparelho.",
                link, a.s(430));
            final TextView confirm = a.tv("Digite no celular o código: "
                + qrConfirmCode(qrSession), 18, MainActivity.GREEN, true);
            confirm.setGravity(Gravity.CENTER);
            panel.addView(confirm, a.lpM(-1, -2, 0, 26, 0, 8));
            final TextView wait = a.tv("Esperando o celular… vale por 5 minutos. "
                + "Celular e este aparelho no mesmo Wi-Fi.",
                14, MainActivity.MUT, false);
            wait.setGravity(Gravity.CENTER);
            panel.addView(wait, a.lpM(-1, -2, 0, 0, 0, 26));
            panel.addView(qrCancelButton(new Runnable() { public void run() {
                cancelQrLogin();
                a.closeOverlay();
                showLoginModal(false);
            }}));
            a.overlayKind = "qrLogin";
            a.showOverlay(qrFrame(panel));
            // Vence sozinho: fecha e avisa, sem deixar sessao aberta.
            a.ui.postDelayed(new Runnable() { public void run() {
                if (gen != qrGeneration || qrSession.isEmpty()) return;
                cancelQrLogin();
                if ("qrLogin".equals(a.overlayKind)) {
                    a.closeOverlay();
                    toast("O código venceu. Tente de novo.");
                    showLoginModal(false);
                }
            }}, 5 * 60 * 1000L);
        } catch (Exception e) {
            toast("Não consegui abrir a entrada pelo celular. Tente de novo.");
        }
    }
    String qrConfirmCode(String session) {
        try {
            byte[] h = MessageDigest.getInstance("SHA-256")
                .digest(session.getBytes("UTF-8"));
            int n = ((h[0] & 0xFF) << 8 | (h[1] & 0xFF)) % 10000;
            return String.format(Locale.US, "%04d", n);
        } catch (Exception e) { return "----"; }
    }
    void cancelQrLogin() {
        qrGeneration++;
        qrSession = ""; qrKey = ""; qrExpiresAt = 0;
        qrAttempts = 0; pendingQrSession = null;
        pendingQrProvider = "";
        stopLanServer();
    }
    void stopLanServer() {
        serverOn = false;
        try { if (server != null) server.close(); } catch (Exception ignored) {}
        server = null;
        if (lanPool != null) { lanPool.shutdownNow(); lanPool = null; }
    }
    byte[] b64UrlDecode(String s) {
        String b = s.replace('-', '+').replace('_', '/');
        while (b.length() % 4 != 0) b += "=";
        return android.util.Base64.decode(b, android.util.Base64.NO_WRAP);
    }
    String qrEncrypt(String plain, String keyB64) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,
            new javax.crypto.spec.SecretKeySpec(b64UrlDecode(keyB64), "AES"));
        byte[] iv = c.getIV();
        byte[] out = c.doFinal(plain.getBytes("UTF-8"));
        return android.util.Base64.encodeToString(iv, android.util.Base64.NO_WRAP)
            + ":" + android.util.Base64.encodeToString(out,
                android.util.Base64.NO_WRAP);
    }
    String qrDecrypt(String stored, String keyB64) throws Exception {
        String[] parts = stored.split(":", 2);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,
            new javax.crypto.spec.SecretKeySpec(b64UrlDecode(keyB64), "AES"),
            new GCMParameterSpec(128, android.util.Base64.decode(parts[0],
                android.util.Base64.NO_WRAP)));
        return new String(c.doFinal(android.util.Base64.decode(parts[1],
            android.util.Base64.NO_WRAP)), "UTF-8");
    }
    boolean isPrivateIpv4(String ip) {
        // So IPv4 numerico literal privado: nome, forma curta,
        // hex ou zero a esquerda nao passam (a sessao nao vai
        // pra endereco disfarcado).
        return NetGuard.isPrivateIpv4Literal(ip);
    }
    boolean qrParamSizeOk(String v, int bytes) {
        try {
            if (v == null || v.isEmpty()) return false;
            for (int i = 0; i < v.length(); i++) {
                char c = v.charAt(i);
                boolean ok = (c >= 'A' && c <= 'Z')
                    || (c >= 'a' && c <= 'z')
                    || (c >= '0' && c <= '9') || c == '-' || c == '_';
                if (!ok) return false;
            }
            return b64UrlDecode(v).length == bytes;
        } catch (Exception e) { return false; }
    }
    // Celular: escaneou o QR da TV -> janelinha de aprovacao.
    void showQrApproveModal(final Uri uri) {
        final String ip = nz(uri.getQueryParameter("ip"));
        final String session = nz(uri.getQueryParameter("s"));
        final String key = nz(uri.getQueryParameter("k"));
        String name = nz(uri.getQueryParameter("name"))
            .replaceAll("[\\p{Cntrl}]", " ").trim();
        if (name.isEmpty()) name = "outro aparelho";
        if (name.length() > 40) name = name.substring(0, 40);
        long exp = 0;
        try { exp = Long.parseLong(nz(uri.getQueryParameter("exp"))); }
        catch (Exception ignored) {}
        String port = nz(uri.getQueryParameter("port"));
        long nowMs = System.currentTimeMillis();
        if (!qrParamSizeOk(session, 16) || !qrParamSizeOk(key, 32)
                || !isPrivateIpv4(ip)
                || (!port.isEmpty() && !port.equals(
                    String.valueOf(LAN_PORT)))
                || exp < nowMs || exp > nowMs + 15 * 60 * 1000L) {
            toast("Esse código já venceu. Gere outro na TV.");
            return;
        }
        final String fName = name;
        LinearLayout panel = a.col();
        panel.setBackground(a.settingsGrad(MainActivity.CARD2, MainActivity.BG, 26));
        a.pad(panel, 44, 38, 44, 40);
        panel.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView t = a.tv("Entrar em " + fName + "?", 26,
            MainActivity.TXT, true);
        t.setGravity(Gravity.CENTER);
        panel.addView(t, a.lpM(-1, -2, 0, 0, 0, 14));
        String email = a.prefs.getString("fb_email", "");
        TextView sub = a.tv(firebaseLogged()
            ? "Sua conta" + (email.isEmpty() ? "" : " " + email)
                + " vai entrar em " + fName
                + " e suas coisas ficam iguais nos dois."
            : "Entre na sua conta neste celular primeiro. "
                + "Depois a gente volta para esta aprovação.",
            15, MainActivity.MUT, false);
        sub.setGravity(Gravity.CENTER);
        panel.addView(sub, a.lpM(-1, -2, 0, 0, 0, 14));
        TextView dest = a.tv("Aparelho: " + fName + " · IP " + ip,
            14, MainActivity.MUT, false);
        dest.setGravity(Gravity.CENTER);
        panel.addView(dest, a.lpM(-1, -2, 0, 0, 0, 18));
        TextView confirm = a.tv(
            "Digite o código de 4 dígitos que aparece na TV:",
            15, MainActivity.TXT, true);
        confirm.setGravity(Gravity.CENTER);
        panel.addView(confirm, a.lpM(-1, -2, 0, 0, 0, 10));
        final EditText codeEt = loginField("0000", false);
        codeEt.setInputType(InputType.TYPE_CLASS_NUMBER);
        codeEt.setGravity(Gravity.CENTER);
        codeEt.setFilters(new android.text.InputFilter[]{
            new android.text.InputFilter.LengthFilter(4)});
        panel.addView(codeEt, a.lpM(-1, -2, 0, 0, 0, 26));
        LinearLayout row = a.row();
        row.setGravity(Gravity.CENTER);
        TextView no = a.tv("Agora não", 16, MainActivity.TXT, true);
        no.setGravity(Gravity.CENTER);
        a.pad(no, 36, 16, 36, 16);
        no.setBackground(a.roundStroke(0x2EFFFFFF, 40, 0x33FFFFFF, 2));
        a.focusable(no, MainActivity.CARD2, 40);
        no.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                pendingQrUri = "";
                if (loginGateActive && loginRequired())
                    showLoginModal(false);
                else a.closeOverlay();
            } });
        row.addView(no, a.lpM(-2, -2, 0, 0, 18, 0));
        TextView yes = a.tv(firebaseLogged() ? "Entrar nesse aparelho"
            : "Fazer login", 16, android.graphics.Color.BLACK, true);
        yes.setGravity(Gravity.CENTER);
        a.pad(yes, 36, 16, 36, 16);
        yes.setBackground(a.settingsGrad(MainActivity.GREEN, 0xFF0E9F6E, 40));
        a.focusable(yes, MainActivity.GREEN, 40);
        yes.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                String typed = codeEt.getText().toString().trim();
                if (!typed.equals(qrConfirmCode(session))) {
                    toast("Código não confere. Veja os 4 dígitos "
                        + "na tela da TV e digite de novo.");
                    codeEt.requestFocus();
                    return;
                }
                if (!firebaseLogged()) {
                    pendingQrUri = uri.toString();
                    showLoginModal(false);
                    return;
                }
                approveQrLogin(ip, session, key, fName);
            }});
        row.addView(yes);
        panel.addView(row);
        a.overlayKind = "qrApprove";
        a.showOverlay(qrFrame(panel));
        a.ui.post(new Runnable() { public void run() {
            codeEt.requestFocus();
        }});
    }
    void approveQrLogin(final String ip, final String session,
            final String key, final String name) {
        toast("Entrando em " + name + "…");
        a.net.execute(new Runnable() { public void run() {
            try {
                String idToken = firebaseIdToken();
                String refresh = fbDecrypt(
                    a.prefs.getString("fb_refresh_token_enc", ""));
                if (idToken.isEmpty() || refresh.isEmpty()) {
                    toast("Entre na sua conta de novo neste celular.");
                    return;
                }
                JSONObject payload = new JSONObject();
                payload.put("uid", a.prefs.getString("fb_uid", ""));
                payload.put("email", a.prefs.getString("fb_email", ""));
                payload.put("provider",
                    a.prefs.getString("fb_provider", "password"));
                payload.put("idToken", idToken);
                payload.put("refreshToken", refresh);
                payload.put("expiresIn", 3600);
                JSONObject body = new JSONObject();
                body.put("s", session);
                body.put("data", qrEncrypt(payload.toString(), key));
                Resp r = http("http://" + ip + ":" + LAN_PORT + "/qr-login",
                    "POST", body.toString(), "application/json", null);
                if (r.code == 200) {
                    a.ui.post(new Runnable() { public void run() {
                        if ("qrApprove".equals(a.overlayKind)) a.closeOverlay();
                    }});
                    toast("Confira na TV e aperte OK no controle "
                        + "para concluir a entrada.");
                } else {
                    toast("Não consegui entrar em " + name
                        + ". Mesmo Wi-Fi e código ainda na tela?");
                }
            } catch (Exception e) {
                    toast("Não consegui entrar em " + name
                    + ". Mesmo Wi-Fi e código ainda na tela?");
            }
        }});
    }
    // TV: recebe a aprovacao do celular (rota /qr-login da
    // rede local). NAO aplica direto: mostra o e-mail recebido
    // e so entra depois do OK no controle (quem esta na frente
    // da TV confirma que e a conta dele).
    boolean handleQrLogin(String bodyJson) {
        try {
            if (qrSession.isEmpty()
                    || System.currentTimeMillis() > qrExpiresAt)
                return false;
            JSONObject body = new JSONObject(bodyJson);
            String sent = body.optString("s");
            boolean same = sent.length() == qrSession.length()
                && MessageDigest.isEqual(sent.getBytes("UTF-8"),
                    qrSession.getBytes("UTF-8"));
            if (!same) { qrBadAttempt(); return false; }
            String data = body.optString("data");
            if (data.isEmpty() || data.length() > 16384) {
                qrBadAttempt(); return false;
            }
            String plain = qrDecrypt(data, qrKey);
            JSONObject payload = new JSONObject(plain);
            String uid = payload.optString("uid");
            String email = payload.optString("email");
            String refresh = payload.optString("refreshToken");
            String idToken = payload.optString("idToken");
            if (uid.isEmpty() || uid.length() > 128
                    || refresh.isEmpty() || refresh.length() > 4096
                    || idToken.length() > 8192
                    || email.length() > 254
                    || (!email.isEmpty() && !email.contains("@")))
                { qrBadAttempt(); return false; }
            // Uso unico: fecha a sessao antes de confirmar.
            qrGeneration++;
            qrSession = ""; qrKey = ""; qrExpiresAt = 0;
            JSONObject session = new JSONObject();
            session.put("localId", uid);
            session.put("email", email);
            session.put("idToken", idToken);
            session.put("refreshToken", refresh);
            long expIn = payload.optLong("expiresIn", 3600);
            session.put("expiresIn",
                Math.max(60, Math.min(86400, expIn)));
            pendingQrSession = session;
            String prov = payload.optString("provider", "password");
            pendingQrProvider = prov.length() <= 32 ? prov
                : "password";
            final String fEmail = email;
            a.ui.post(new Runnable() { public void run() {
                stopLanServer();
                showQrConfirmModal(fEmail);
            }});
            return true;
        } catch (Exception e) { qrBadAttempt(); return false; }
    }
    void qrBadAttempt() {
        if (++qrAttempts >= 5) {
            cancelQrLogin();
            a.ui.post(new Runnable() { public void run() {
                if ("qrLogin".equals(a.overlayKind)) {
                    a.closeOverlay();
                    toast("Muitas tentativas. Gere um código novo.");
                    showLoginModal(false);
                }
            }});
        }
    }
    void showQrConfirmModal(String email) {
        LinearLayout panel = a.col();
        panel.setBackground(a.settingsGrad(MainActivity.CARD2,
            MainActivity.BG, 26));
        if (a.PHONE) a.pad(panel, 40, 34, 40, 36);
        else a.pad(panel, 54, 40, 54, 44);
        panel.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView t = a.tv("Entrar neste aparelho?", 26,
            MainActivity.TXT, true);
        t.setGravity(Gravity.CENTER);
        panel.addView(t, a.lpM(-1, -2, 0, 0, 0, 14));
        TextView sub = a.tv("O celular aprovou a conta"
            + (email == null || email.isEmpty() ? ""
                : " " + email)
            + ". Aperte OK no controle para entrar aqui.",
            15, MainActivity.MUT, false);
        sub.setGravity(Gravity.CENTER);
        panel.addView(sub, a.lpM(-1, -2, 0, 0, 0, 30));
        LinearLayout row = a.row();
        row.setGravity(Gravity.CENTER);
        TextView no = a.tv("Não fui eu", 16, MainActivity.TXT, true);
        no.setGravity(Gravity.CENTER);
        a.pad(no, 36, 16, 36, 16);
        no.setBackground(a.roundStroke(0x2EFFFFFF, 40,
            0x33FFFFFF, 2));
        a.focusable(no, MainActivity.CARD2, 40);
        no.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                pendingQrSession = null; pendingQrProvider = "";
                toast("Entrada recusada neste aparelho.");
                if (loginGateActive && loginRequired())
                    showLoginModal(false);
                else a.closeOverlay();
            } });
        row.addView(no, a.lpM(-2, -2, 0, 0, 18, 0));
        TextView yes = a.tv("Entrar", 16,
            android.graphics.Color.BLACK, true);
        yes.setGravity(Gravity.CENTER);
        a.pad(yes, 44, 16, 44, 16);
        yes.setBackground(a.settingsGrad(MainActivity.GREEN,
            0xFF0E9F6E, 40));
        a.focusable(yes, MainActivity.GREEN, 40);
        yes.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                JSONObject session = pendingQrSession;
                String prov = pendingQrProvider;
                pendingQrSession = null; pendingQrProvider = "";
                if (session == null) {
                    showLoginModal(false); return;
                }
                firebaseSaveSession(session, prov);
                toast("Bem-vindo de volta!");
                closeLoginModal();
                firebaseSyncNow(true);
                refreshSettings();
            } });
        row.addView(yes);
        panel.addView(row);
        a.overlayKind = "qrConfirm";
        a.showOverlay(qrFrame(panel));
        a.ui.post(new Runnable() { public void run() {
            yes.requestFocus();
        }});
    }

    void firebaseEmailAuthWith(final String email, final String pass,
            final boolean register) {
        if (!firebaseConfigured()) {
            toast("O login ainda não está liberado nesta versão.");
            return;
        }
                toast(register ? "Criando conta…" : "Entrando…");
        a.net.execute(new Runnable() { public void run() {
            try {
                JSONObject body = new JSONObject();
                body.put("email", email); body.put("password", pass);
                body.put("returnSecureToken", true);
                String endpoint = register ? "accounts:signUp"
                    : "accounts:signInWithPassword";
                Resp r = http("https://identitytoolkit.googleapis.com/v1/"
                    + endpoint + "?key=" + a.enc(fbCfg("fb_api_key")),
                    "POST", body.toString(), "application/json", null);
                JSONObject o = new JSONObject(r.body);
                if (r.code == 200 && !o.optString("idToken").isEmpty()) {
                    firebaseSaveSession(o, "password");
                    toast(register ? "Conta criada. Guardando suas coisas…"
                        : "Bem-vindo de volta!");
                    closeLoginModal();
                    firebaseSyncNow(true);
                } else toast(firebaseError(r));
            } catch (Exception e) {
                toast("Sem internet agora. Tente de novo.");
            }
            refreshSettings();
        }});
    }
    void firebaseResetPasswordWith(final String email) {
        if (!firebaseConfigured()) {
            toast("O login ainda não está liberado nesta versão.");
            return;
        }
        a.net.execute(new Runnable() { public void run() {
            try {
                JSONObject body = new JSONObject();
                body.put("requestType", "PASSWORD_RESET");
                body.put("email", email);
                Resp r = http("https://identitytoolkit.googleapis.com/v1/"
                    + "accounts:sendOobCode?key="
                    + a.enc(fbCfg("fb_api_key")), "POST",
                    body.toString(), "application/json", null);
                toast(r.code == 200
                    ? "Enviamos um e-mail para você trocar a senha."
                    : firebaseError(r));
            } catch (Exception e) {
                toast("Sem internet agora. Tente de novo.");
            }
        }});
    }

    void firebaseEmailAuth(final boolean register) {
        showLoginModal(register);
    }
    void firebaseResetPassword() {
        String email = fbCfg("fb_email");
        if (email.isEmpty() || !email.contains("@")) {
            showLoginModal(false); return;
        }
        firebaseResetPasswordWith(email);
    }
    // Google sem segredo no aparelho: o fluxo de codigo pra TVs
    // exige client_secret na troca do token (conferido no Google:
    // sem ele volta "Missing required parameter: client_secret"),
    // entao quem troca e um servidor nosso (auth-broker/, segredo
    // so la). O app so recebe o codigo pra pessoa autorizar e,
    // no fim, o id_token pra entrar no Firebase. Sem servidor
    // configurado, Google fica em manutencao: e-mail e convidado
    // funcionam, e quem ja esta logado continua logado.
    boolean isGoogleDeviceUrl(String url) {
        try {
            java.net.URL u = new java.net.URL(url);
            String host = u.getHost().toLowerCase(Locale.ROOT);
            return "https".equalsIgnoreCase(u.getProtocol())
                && (host.equals("google.com")
                    || host.equals("www.google.com"))
                && u.getPath().startsWith("/device");
        } catch (Exception e) { return false; }
    }

    // Troca o id_token do Google por sessao Firebase. Vale pro
    // seletor nativo do celular e pro broker da TV/PC: mesmo
    // caminho, mesma mescla de dados e perfil da conta.
    void firebaseSignInWithGoogleIdToken(final String googleIdToken) {
        a.net.execute(new Runnable() { public void run() {
            try {
                JSONObject body = new JSONObject();
                body.put("postBody", "id_token="
                    + a.enc(googleIdToken)
                    + "&providerId=google.com");
                body.put("requestUri", "http://localhost");
                body.put("returnIdpCredential", true);
                body.put("returnSecureToken", true);
                Resp fr = http("https://identitytoolkit.googleapis.com/v1/"
                    + "accounts:signInWithIdp?key=" + a.enc(fbCfg("fb_api_key")),
                    "POST", body.toString(), "application/json", null);
                JSONObject fo = new JSONObject(fr.body);
                if (fr.code == 200 && !fo.optString("idToken").isEmpty()) {
                    firebaseSaveSession(fo, "google.com");
                    toast("Bem-vindo de volta!");
                    closeLoginModal();
                    firebaseSyncNow(true);
                } else toast(firebaseError(fr));
            } catch (Exception e) {
                toast("Não consegui entrar com Google. Confira a internet e tente de novo.");
            }
            refreshSettings();
        }});
    }
    // Celular: seletor de contas nativo do Google (a folha
    // "Escolha uma conta" com as contas do aparelho, um toque
    // entra), igual aos apps grandes. Sem navegador, sem
    // codigo e sem segredo: o id_token vem direto pro Firebase
    // com o Client ID Web publico, entao o celular nao depende
    // do servidor de login. TV nao tem seletor: segue QR/broker.
    void firebaseGoogleNativeAuth(final String webClientId) {
        try {
            byte[] nonceBytes = new byte[16];
            new SecureRandom().nextBytes(nonceBytes);
            StringBuilder nb = new StringBuilder();
            for (byte b : nonceBytes) nb.append(String.format("%02x", b));
            com.google.android.libraries.identity.googleid
                .GetGoogleIdOption option =
                new com.google.android.libraries.identity.googleid
                    .GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)
                    .setServerClientId(webClientId)
                    .setAutoSelectEnabled(false)
                    .setNonce(nb.toString())
                    .build();
            androidx.credentials.GetCredentialRequest request =
                new androidx.credentials.GetCredentialRequest.Builder()
                    .addCredentialOption(option)
                    .build();
            androidx.credentials.CredentialManager manager =
                androidx.credentials.CredentialManager.create(a);
            java.util.concurrent.Executor executor =
                new java.util.concurrent.Executor() {
                    public void execute(final Runnable r) {
                        a.ui.post(r);
                    }};
            manager.getCredentialAsync(a, request, null, executor,
                new androidx.credentials.CredentialManagerCallback<
                    androidx.credentials.GetCredentialResponse,
                    androidx.credentials.exceptions.GetCredentialException>() {
                    public void onResult(
                            androidx.credentials.GetCredentialResponse res) {
                        try {
                            androidx.credentials.Credential cred =
                                res.getCredential();
                            if (cred instanceof androidx.credentials
                                    .CustomCredential
                                && com.google.android.libraries.identity
                                    .googleid.GoogleIdTokenCredential
                                    .TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                                    .equals(cred.getType())) {
                                com.google.android.libraries.identity
                                    .googleid.GoogleIdTokenCredential g =
                                    com.google.android.libraries.identity
                                        .googleid.GoogleIdTokenCredential
                                        .createFrom(cred.getData());
                                String token = g.getIdToken();
                                if (token == null || token.isEmpty()) {
                                    toast("Não consegui entrar com Google. Tente de novo.");
                                    return;
                                }
                                toast("Entrando…");
                                firebaseSignInWithGoogleIdToken(token);
                            } else {
                                toast("Não consegui entrar com Google. Tente de novo.");
                            }
                        } catch (Exception e) {
                            toast("Não consegui entrar com Google. Tente de novo.");
                        }
                    }
                    public void onError(androidx.credentials.exceptions
                            .GetCredentialException e) {
                        if (e instanceof androidx.credentials.exceptions
                                .GetCredentialCancellationException) {
                            toast("Login cancelado.");
                        } else if (e instanceof androidx.credentials
                                .exceptions.NoCredentialException) {
                            toast("Nenhuma conta Google neste aparelho. "
                                + "Use e-mail ou entre como convidado.");
                        } else {
                            toast("Não consegui abrir as contas do Google. "
                                + "Confira a internet ou use e-mail/convidado.");
                        }
                    }
                });
        } catch (Exception e) {
            toast("Não consegui abrir as contas do Google. "
                + "Use e-mail ou entre como convidado.");
        }
    }
    void firebaseGoogleAuth() {
        if (!firebaseConfigured()) { toast("O login ainda não está liberado nesta versão."); return; }
        // Apaga qualquer copia antiga do segredo que tenha ficado
        // nas preferencias de versoes anteriores.
        a.prefs.edit().remove("fb_google_client_secret").apply();
        if (a.PHONE) {
            String webClientId = fbCfg("fb_google_web_client_id");
            if (!webClientId.isEmpty()) {
                firebaseGoogleNativeAuth(webClientId);
                return;
            }
        }
        final String broker = fbCfg("fb_google_broker_url");
        if (broker.isEmpty() || !broker.startsWith("https://")) {
            toast("Entrar com Google está em manutenção. Use e-mail ou entre como convidado.");
            return;
        }
        final String base = broker.endsWith("/")
            ? broker.substring(0, broker.length() - 1) : broker;
        googleAuthCancel = false;
        toast("Abrindo o login do Google…");
        a.net.execute(new Runnable() { public void run() {
            try {
                Resp r = http(base + "/device/start", "POST", "{}",
                    "application/json", null);
                JSONObject o = new JSONObject(r.body);
                final String session = o.optString("session");
                final String userCode = o.optString("userCode");
                String rawLink = o.optString("url",
                    "https://www.google.com/device");
                // Broker comprometido nao manda a pessoa pra
                // pagina falsa: so google.com/device (https).
                final String qrLink = isGoogleDeviceUrl(rawLink)
                    ? rawLink : "https://www.google.com/device";
                final int interval = Math.max(5,
                    Math.min(60, o.optInt("interval", 5)));
                final long deadline = System.currentTimeMillis()
                    + Math.max(120,
                        Math.min(1800, o.optInt("expiresIn", 1800)))
                        * 1000L;
                if (session.isEmpty() || userCode.isEmpty()) {
                    toast("Não consegui abrir o login do Google. Tente de novo.");
                    return;
                }
                a.ui.post(new Runnable() { public void run() {
                    if (a.PHONE) showGooglePhoneModal(qrLink, userCode);
                    else showGoogleQrModal(qrLink, userCode);
                }});
                while (System.currentTimeMillis() < deadline) {
                    for (int i = 0; i < interval && !googleAuthCancel; i++)
                        Thread.sleep(1000L);
                    if (googleAuthCancel) return;
                    JSONObject poll = new JSONObject();
                    poll.put("session", session);
                    Resp tr = http(base + "/device/poll", "POST",
                        poll.toString(), "application/json", null);
                    JSONObject to = new JSONObject(tr.body);
                    String status = to.optString("status");
                    String googleIdToken = to.optString("idToken");
                    if ("ok".equals(status) && !googleIdToken.isEmpty()) {
                        JSONObject body = new JSONObject();
                        body.put("postBody", "id_token="
                            + a.enc(googleIdToken)
                            + "&providerId=google.com");
                        body.put("requestUri", "http://localhost");
                        body.put("returnIdpCredential", true);
                        body.put("returnSecureToken", true);
                        Resp fr = http("https://identitytoolkit.googleapis.com/v1/"
                            + "accounts:signInWithIdp?key=" + a.enc(fbCfg("fb_api_key")),
                            "POST", body.toString(), "application/json", null);
                        JSONObject fo = new JSONObject(fr.body);
                        if (fr.code == 200 && !fo.optString("idToken").isEmpty()) {
                            firebaseSaveSession(fo, "google.com");
                            toast("Bem-vindo de volta!");
                            closeLoginModal();
                            firebaseSyncNow(true);
                        } else toast(firebaseError(fr));
                        refreshSettings();
                        return;
                    }
                    if (!"pending".equals(status)
                            && !"slow_down".equals(status)) {
                        a.ui.post(new Runnable() { public void run() {
                            if ("googleQr".equals(a.overlayKind)) {
                                a.closeOverlay(); showLoginModal(false);
                            }
                        }});
                        toast("Não consegui entrar com Google. Tente de novo.");
                        refreshSettings();
                        return;
                    }
                }
                a.ui.post(new Runnable() { public void run() {
                    if ("googleQr".equals(a.overlayKind)) {
                        a.closeOverlay(); showLoginModal(false);
                    }
                }});
                toast("O código venceu. Tente entrar de novo.");
            } catch (Exception e) { toast("Não consegui entrar com Google. Tente de novo."); }
            refreshSettings();
        }});
    }
    String firebaseIdToken() {
        String token = fbDecrypt(a.prefs.getString("fb_id_token_enc", ""));
        if (!token.isEmpty()
                && System.currentTimeMillis() < a.prefs.getLong("fb_token_expires_at", 0))
            return token;
        String refresh = fbDecrypt(a.prefs.getString("fb_refresh_token_enc", ""));
        if (refresh.isEmpty() || !firebaseConfigured()) return "";
        Map<String, String> form = new HashMap<>();
        form.put("grant_type", "refresh_token");
        form.put("refresh_token", refresh);
        Resp r = http("https://securetoken.googleapis.com/v1/token?key="
            + a.enc(fbCfg("fb_api_key")), "POST", form(form),
            "application/x-www-form-urlencoded", null);
        try {
            JSONObject o = new JSONObject(r.body);
            if (r.code == 200 && !o.optString("id_token").isEmpty()) {
                firebaseSaveSession(o, "");
                return o.optString("id_token");
            }
        } catch (Exception ignored) {}
        if (r.code == 400 || r.code == 401) {
            // Sessao revogada/expirada de verdade (o servidor
            // recusou, nao e falta de rede): limpa a sessao e
            // volta pra tela de entrar, com aviso claro.
            android.util.Log.w("LilHub", "sessao recusada code=" + r.code);
            a.prefs.edit().remove("fb_uid")
                .remove("fb_id_token_enc")
                .remove("fb_refresh_token_enc")
                .remove("fb_token_expires_at").apply();
            a.ui.post(new Runnable() { public void run() {
                if (showLoginGate())
                    toast("Sua sessão venceu. Precisa de internet "
                        + "pra entrar de novo.");
            }});
        }
        return "";
    }
    String firestoreDocUrl(String path) {
        return "https://firestore.googleapis.com/v1/projects/"
            + a.enc(fbCfg("fb_project_id"))
            + "/databases/(default)/documents/" + path;
    }
    JSONObject fsString(String v) throws Exception {
        JSONObject o = new JSONObject(); o.put("stringValue", v); return o;
    }
    JSONObject fsInt(long v) throws Exception {
        JSONObject o = new JSONObject(); o.put("integerValue", String.valueOf(v)); return o;
    }
    String fsFieldString(JSONObject doc, String field) {
        try {
            JSONObject fields = doc == null ? null : doc.optJSONObject("fields");
            JSONObject f = fields == null ? null : fields.optJSONObject(field);
            return f == null ? "" : f.optString("stringValue");
        } catch (Exception e) { return ""; }
    }
    long fsFieldInt(JSONObject doc, String field) {
        try {
            JSONObject fields = doc == null ? null : doc.optJSONObject("fields");
            JSONObject f = fields == null ? null : fields.optJSONObject(field);
            return f == null ? 0 : Long.parseLong(f.optString("integerValue", "0"));
        } catch (Exception e) { return 0; }
    }
    void firebaseSyncNow(final boolean announce) {
        firebaseSyncInternal(announce, false, null, null);
    }
    // Upload silencioso do estado deste aparelho (local vence nas
    // configuracoes/addons; listas pessoais fazem uniao).
    void firebaseSyncUpload() {
        if (firebaseLogged() && a.prefs.getBoolean("fb_sync_auto", true))
            firebaseSyncInternal(false, true, null, null);
    }
    void firebaseSyncInternal(final boolean announce, final boolean localWins,
            final Runnable onOk, final Runnable onFail) {
        if (!firebaseConfigured() || !firebaseLogged()) {
            if (announce) toast("Entre na sua conta para manter tudo igual nos aparelhos.");
            if (onFail != null) a.ui.post(onFail);
            return;
        }
        synchronized (this) {
            if (fbSyncing) {
                if (fbSyncPending == null) fbSyncPending = new SyncReq();
                fbSyncPending.announce |= announce;
                fbSyncPending.localWins |= localWins;
                if (onOk != null) fbSyncPending.onOk.add(onOk);
                if (onFail != null) fbSyncPending.onFail.add(onFail);
                return;
            }
            fbSyncing = true;
        }
        if (announce) toast("Atualizando suas coisas…");
        a.net.execute(new Runnable() { public void run() {
            boolean ok = false;
            try { ok = firebaseSyncBody(announce, localWins); }
            catch (Exception ignored) {}
            final Runnable cb = ok ? onOk : onFail;
            if (cb != null) a.ui.post(cb);
            SyncReq next;
            synchronized (HubFeatures.this) {
                next = fbSyncPending; fbSyncPending = null;
                fbSyncing = false;
            }
            if (next != null) {
                final java.util.List<Runnable> oks = next.onOk;
                final java.util.List<Runnable> fails = next.onFail;
                firebaseSyncInternal(next.announce, next.localWins,
                    new Runnable() { public void run() {
                        for (Runnable r : oks) r.run(); }},
                    new Runnable() { public void run() {
                        for (Runnable r : fails) r.run(); }});
            }
        }});
    }
    boolean firebaseSyncBody(final boolean announce, final boolean localWins) {
            boolean success = false;
            try {
                String token = firebaseIdToken();
                if (token.isEmpty()) {
                    long nowMs = System.currentTimeMillis();
                    if (announce || nowMs - lastSessionToastAt > 10 * 60 * 1000L) {
                        lastSessionToastAt = nowMs;
                        toast("Sua sessão venceu. Entre de novo.");
                    }
                    refreshSettings(); return false;
                }
                String uid = a.prefs.getString("fb_uid", "");
                String base = "users/" + a.enc(uid);
                // Snapshot local ANTES de baixar: alteracao feita
                // durante o download nao entra neste merge nem e
                // sobrescrita por ele (re-mescla ao aplicar e
                // agenda rodada seguinte).
                final long syncStartAt = System.currentTimeMillis();
                long localAt = a.prefs.getLong("fb_data_changed_at", 0);
                JSONObject local = exportAccountData();
                JSONObject remoteData = null;
                long remoteAt = 0;
                // Reparo de generation: outro aparelho escrevendo
                // no meio gera mismatch de chunk; tenta de novo e,
                // se persistir, repara subindo o merge local (nova
                // generation inteira) em vez de falhar sempre.
                for (int attempt = 0; attempt < 3; attempt++) {
                    Resp metaResp = http(firestoreDocUrl(base + "/state/lilhub"),
                        "GET", null, null, bearer(token));
                    if (metaResp.code == 404) { remoteData = null; break; }
                    if (metaResp.code != 200) {
                        if (announce) toast("Não consegui atualizar agora. Tente de novo.");
                        return false;
                    }
                    try {
                        JSONObject meta = new JSONObject(metaResp.body);
                        remoteAt = fsFieldInt(meta, "updatedAt");
                        String direct = fsFieldString(meta, "dataJson");
                        if (!direct.isEmpty()) {
                            remoteData = new JSONObject(direct);
                        } else {
                            String generation = fsFieldString(meta, "generation");
                            long chunks = fsFieldInt(meta, "chunks");
                            if (chunks < 0 || chunks > 50) throw new Exception("chunks");
                            StringBuilder sb = new StringBuilder();
                            for (int i = 0; i < chunks; i++) {
                                Resp cr = http(firestoreDocUrl(base + "/chunks/" + i),
                                    "GET", null, null, bearer(token));
                                if (cr.code != 200) throw new Exception("chunk " + i);
                                JSONObject chunk = new JSONObject(cr.body);
                                if (!generation.equals(fsFieldString(chunk, "generation")))
                                    throw new Exception("generation");
                                sb.append(fsFieldString(chunk, "data"));
                                if (sb.length() > 24 * 1024 * 1024)
                                    throw new Exception("grande demais");
                            }
                            if (sb.length() > 0) remoteData = new JSONObject(sb.toString());
                        }
                        break;
                    } catch (Exception e) {
                        remoteData = null;
                        android.util.Log.i("LilHub", "sync leitura tentativa "
                            + (attempt + 1) + " falhou: " + e.getMessage());
                        if (attempt < 2) Thread.sleep(700L * (attempt + 1));
                        else android.util.Log.i("LilHub",
                            "sync reparando generation com merge local");
                    }
                }
                final JSONObject merged = remoteData == null ? local
                    : mergeData(local, remoteData,
                        !localWins && remoteAt > localAt);
                if (!localWins)
                    a.ui.post(new Runnable() { public void run() {
                        JSONObject nowLocal = exportAccountData();
                        applyData(mergeData(nowLocal, merged, false), false);
                    }});
                String json = merged.toString();
                int chunkSize = 400000;
                int chunks = Math.max(1, (json.length() + chunkSize - 1) / chunkSize);
                if (chunks > 50) { toast("Você tem muita coisa guardada. Não consegui atualizar tudo."); return false; }
                String generation = Long.toHexString(System.currentTimeMillis())
                    + Long.toHexString(new SecureRandom().nextLong());
                for (int i = 0; i < chunks; i++) {
                    int from = i * chunkSize;
                    int to = Math.min(json.length(), from + chunkSize);
                    JSONObject fields = new JSONObject();
                    fields.put("generation", fsString(generation));
                    fields.put("index", fsInt(i));
                    fields.put("data", fsString(json.substring(from, to)));
                    JSONObject doc = new JSONObject(); doc.put("fields", fields);
                    Resp pr = http(firestoreDocUrl(base + "/chunks/" + i)
                        + "?updateMask.fieldPaths=generation"
                        + "&updateMask.fieldPaths=index&updateMask.fieldPaths=data",
                        "PATCH", doc.toString(), "application/json", bearer(token));
                    if (pr.code != 200) {
                        toast("Não consegui guardar tudo agora. Tente de novo.");
                        return false;
                    }
                }
                long now = System.currentTimeMillis();
                JSONObject metaFields = new JSONObject();
                metaFields.put("generation", fsString(generation));
                metaFields.put("chunks", fsInt(chunks));
                metaFields.put("updatedAt", fsInt(now));
                metaFields.put("version", fsInt(2));
                JSONObject metaDoc = new JSONObject(); metaDoc.put("fields", metaFields);
                Resp mr = http(firestoreDocUrl(base + "/state/lilhub")
                    + "?updateMask.fieldPaths=generation&updateMask.fieldPaths=chunks"
                    + "&updateMask.fieldPaths=updatedAt&updateMask.fieldPaths=version",
                    "PATCH", metaDoc.toString(), "application/json", bearer(token));
                if (mr.code == 200) {
                    success = true;
                    a.prefs.edit().putLong("fb_sync_updated_at", now).apply();
                    if (a.prefs.getLong("fb_data_changed_at", 0) > syncStartAt
                            && a.prefs.getBoolean("fb_sync_auto", true))
                        syncPendingAt = System.currentTimeMillis() + 3000;
          if (announce) toast("Tudo atualizado");
                } else if (announce) {
                    toast("Não consegui concluir agora. Tente de novo.");
                }
            } catch (Exception e) {
                if (announce) toast("Não consegui atualizar. Confira a internet e tente de novo.");
            }
            refreshSettings();
            return success;
    }
    void firebaseLogout() { firebaseLogout(true, null); }
    // Deslogar: primeiro guarda tudo na conta (addons,
    // configuracoes, progressos); so depois tira tudo deste
    // aparelho. Se nao conseguir guardar (sem internet), nao
    // desloga nem apaga nada. Ao logar de novo, volta tudo.
    // Quem usa sem conta nao e afetado: nada e apagado sem login.
    void firebaseLogout(final boolean announce, final Runnable after) {
        if (!firebaseLogged() && guestActive()) { exitGuest(); return; }
        if (!firebaseLogged()) {
            clearAccountFromDevice();
            if (!showLoginGate() && after != null) after.run();
            return;
        }
        toast("Guardando suas coisas na conta…");
        firebaseSyncInternal(false, true, new Runnable() {
            public void run() {
                clearAccountFromDevice();
                if (announce)
                    toast("Você saiu. Suas coisas ficaram guardadas na conta.");
                refreshSettings();
                // Login obrigatorio: sair volta pra tela de entrar
                // (o "depois" de Ajustes so vale sem portao).
                if (!showLoginGate() && after != null) after.run();
            }
        }, new Runnable() {
            public void run() {
                toast("Não consegui guardar na conta. Confira a "
                    + "internet e tente sair de novo.");
                refreshSettings();
            }
        });
    }
    void clearAccountFromDevice() {
        // Fica so o que e do aparelho/uso sem conta; addons,
        // configuracoes, curtidas, playlists, perfis, historico
        // e progressos saem. Downloads offline tambem.
        Set<String> keep = new HashSet<>();
        String[] ks = {"fb_login_opens", "fb_login_reminder_at",
            "fb_login_reminder_off", "fb_sync_auto", "pluto_client_id",
            "sc_client_id", "proxy_fail_at", "proxy_ok_at",
            "epg_cache_at", "pluto_dead_cleaned_v280",
            "guest_id"};
        for (String k : ks) keep.add(k);
        // Sem carimbar lilhub_key_at nem agendar sync com as
        // remocoes do logout (senao os timestamps da conta
        // ressuscitavam no aparelho limpo).
        applyingRemote = true;
        try {
            SharedPreferences.Editor ed = a.prefs.edit();
            for (String k : new ArrayList<>(a.prefs.getAll().keySet()))
                if (!keep.contains(k)) ed.remove(k);
            ed.apply();
            keyAtCache = null;
            a.taste = new Taste(a.prefs);
        } finally { applyingRemote = false; }
        try {
            if (a.player != null) { a.player.stop(); a.player.clearMediaItems(); }
        } catch (Exception ignored) {}
        a.queue.clear(); a.qIndex = -1; a.setNowKind(""); a.nowItem = null;
        a.likedIdCache = null;
        a.tvAll = null;
        // Caches em memoria com dado da conta nao sobrevivem
        // ao logout (capa/avatar/fonte/clipe/busca).
        try { a.clearAccountCaches(); } catch (Exception ignored) {}
        lastKnownLists.clear();
        epgProgrammes = null; epgChannelNames = null;
        deleteDir(new File(a.getExternalFilesDir(null), "filmes"));
        deleteDir(new File(a.getExternalFilesDir(null), "musicas"));
    }
    void deleteDir(File dir) {
        try {
            File[] fs = dir == null ? null : dir.listFiles();
            if (fs != null) for (File f : fs) {
                if (f.isDirectory()) deleteDir(f); else f.delete();
            }
        } catch (Exception ignored) {}
    }

    // ---------- rede local: pareamento, sync e controle ----------
    String ensurePairCode() {
        String code = a.prefs.getString("remote_pair_code", "");
        if (code.length() != 6) {
            code = String.format(Locale.US, "%06d",
                new SecureRandom().nextInt(1000000));
            a.prefs.edit().putString("remote_pair_code", code).apply();
        }
        return code;
    }
    String localIp() {
        try {
            Enumeration<NetworkInterface> ifs = NetworkInterface.getNetworkInterfaces();
            while (ifs.hasMoreElements()) {
                NetworkInterface ni = ifs.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                Enumeration<InetAddress> addrs = ni.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress ip = addrs.nextElement();
                    if (ip instanceof Inet4Address && ip.isSiteLocalAddress())
                        return ip.getHostAddress();
                }
            }
        } catch (Exception ignored) {}
        return "";
    }
    // Servidor local SO durante o login por QR: duas rotas
    // (/qr-login e /health). As rotas legadas /sync e /remote
    // foram removidas -- pareamento/sync local nao tem mais
    // interface e nao fica escutando na rede. Executor
    // limitado, teto de header/corpo e bind no IP da rede
    // local (nao em todas as interfaces).
    void startLanServer() {
        if (serverOn) return;
        serverOn = true;
        lanPool = new java.util.concurrent.ThreadPoolExecutor(
            1, 4, 30, java.util.concurrent.TimeUnit.SECONDS,
            new java.util.concurrent.ArrayBlockingQueue<Runnable>(8),
            new java.util.concurrent.ThreadFactory() {
                public Thread newThread(Runnable r) {
                    Thread th = new Thread(r);
                    th.setDaemon(true);
                    return th;
                }
            });
        Thread t = new Thread(new Runnable() { public void run() {
            try {
                String ip = localIp();
                server = ip.isEmpty()
                    ? new ServerSocket(LAN_PORT, 8)
                    : new ServerSocket(LAN_PORT, 8,
                        InetAddress.getByName(ip));
                while (serverOn) {
                    final Socket s = server.accept();
                    try {
                        lanPool.execute(new Runnable() {
                            public void run() { handleLan(s); }
                        });
                    } catch (Exception full) {
                        try { s.close(); } catch (Exception ignored) {}
                    }
                }
            } catch (Exception e) {
                if (serverOn) android.util.Log.i("LilHub",
                    "servidor local nao subiu");
            }
            serverOn = false;
        }});
        t.setDaemon(true); t.start();
    }
    void handleLan(Socket s) {
        try {
            s.setSoTimeout(10000);
            InputStream raw = s.getInputStream();
            // Header com teto: le byte a byte ate a linha vazia.
            java.io.ByteArrayOutputStream head =
                new java.io.ByteArrayOutputStream();
            int matched = 0;
            while (head.size() <= 16384) {
                int b = raw.read();
                if (b < 0) break;
                head.write(b);
                if ((matched == 0 || matched == 2) && b == '\r')
                    matched++;
                else if ((matched == 1 || matched == 3) && b == '\n')
                    matched++;
                else matched = b == '\r' ? 1 : 0;
                if (matched == 4) break;
            }
            if (head.size() > 16384 || matched != 4) {
                s.close(); return;
            }
            String[] lines = new String(head.toByteArray(), "UTF-8")
                .split("\r\n");
            if (lines.length == 0 || lines[0].length() > 2048) {
                s.close(); return;
            }
            String[] parts = lines[0].split(" ");
            String method = parts.length > 0 ? parts[0] : "";
            String path = parts.length > 1 ? parts[1] : "/";
            if (path.length() > 2048) { s.close(); return; }
            int len = 0;
            for (int i = 1; i < lines.length; i++) {
                if (lines[i].length() > 4096) { s.close(); return; }
                if (lines[i].toLowerCase(Locale.ROOT)
                        .startsWith("content-length:"))
                    try {
                        len = Integer.parseInt(
                            lines[i].substring(15).trim());
                    } catch (Exception e) { len = -1; }
            }
            String route = path.split("\\?")[0];
            int status = 200; String out;
            if (route.equals("/health") && method.equals("GET")) {
                out = "{\"ok\":true,\"app\":\"lilhub\",\"device\":\""
                    + (a.PHONE ? "celular" : "tv") + "\"}";
            } else if (route.equals("/qr-login")
                    && method.equals("POST")) {
                if (len <= 0 || len > 32768) {
                    status = 413;
                    out = "{\"error\":\"corpo grande demais\"}";
                } else {
                    byte[] buf = new byte[len];
                    int got = 0;
                    while (got < len) {
                        int n = raw.read(buf, got, len - got);
                        if (n < 0) break;
                        got += n;
                    }
                    String body = got == len
                        ? new String(buf, "UTF-8") : "";
                    if (!body.isEmpty() && handleQrLogin(body))
                        out = "{\"ok\":true}";
                    else {
                        status = 401;
                        out = "{\"error\":\"codigo vencido\"}";
                    }
                }
            } else {
                status = 404;
                out = "{\"error\":\"rota nao encontrada\"}";
            }
            OutputStream os = s.getOutputStream();
            byte[] bytes = out.getBytes("UTF-8");
            String respHead = "HTTP/1.1 " + status
                + " OK\r\nContent-Type: application/json\r\n"
                + "Content-Length: " + bytes.length
                + "\r\nConnection: close\r\n\r\n";
            os.write(respHead.getBytes("UTF-8"));
            os.write(bytes); os.flush();
            s.close();
        } catch (Exception e) {
            try { s.close(); } catch (Exception ignored) {}
        }
    }
    String queryParam(String path, String name) {
        int q = path.indexOf('?');
        if (q < 0) return "";
        for (String part : path.substring(q + 1).split("&")) {
            String[] kv = part.split("=", 2);
            if (kv.length == 2 && kv[0].equals(name)) {
                try { return java.net.URLDecoder.decode(kv[1], "UTF-8"); }
                catch (Exception e) { return kv[1]; }
            }
        }
        return "";
    }
    void remoteKey(String key) {
        if (key == null) return;
        int code = -1;
        if (key.equals("UP")) code = KeyEvent.KEYCODE_DPAD_UP;
        else if (key.equals("DOWN")) code = KeyEvent.KEYCODE_DPAD_DOWN;
        else if (key.equals("LEFT")) code = KeyEvent.KEYCODE_DPAD_LEFT;
        else if (key.equals("RIGHT")) code = KeyEvent.KEYCODE_DPAD_RIGHT;
        else if (key.equals("OK")) code = KeyEvent.KEYCODE_DPAD_CENTER;
        else if (key.equals("BACK")) code = KeyEvent.KEYCODE_BACK;
        else if (key.equals("PLAY")) code = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
        else if (key.equals("NEXT")) code = KeyEvent.KEYCODE_MEDIA_NEXT;
        else if (key.equals("PREV")) code = KeyEvent.KEYCODE_MEDIA_PREVIOUS;
        else if (key.equals("HOME")) { a.go("home"); return; }
        else if (key.equals("VOL_UP") || key.equals("VOL_DOWN")) {
            AudioManager am = (AudioManager) a.getSystemService(Context.AUDIO_SERVICE);
            if (am != null) am.adjustStreamVolume(AudioManager.STREAM_MUSIC,
                key.equals("VOL_UP") ? AudioManager.ADJUST_RAISE : AudioManager.ADJUST_LOWER,
                AudioManager.FLAG_SHOW_UI);
            return;
        }
        if (code < 0) return;
        a.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, code));
        a.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, code));
    }
    String lanBase() {
        String ip = a.prefs.getString("remote_ip", "").trim();
        if (ip.isEmpty()) return "";
        if (!ip.startsWith("http")) ip = "http://" + ip;
        if (!ip.contains(":" + LAN_PORT) && ip.lastIndexOf(':') <= 6) ip = ip + ":" + LAN_PORT;
        while (ip.endsWith("/")) ip = ip.substring(0, ip.length() - 1);
        return ip;
    }
    void lanSync() {
        final String base = lanBase();
        final String code = a.prefs.getString("remote_code", "").trim();
        if (base.isEmpty() || code.isEmpty()) {
            toast("Configure o IP do projetor e o código de pareamento."); return;
        }
        toast("Sincronizando com o projetor…");
        a.net.execute(new Runnable() { public void run() {
            Resp g = http(base + "/sync?code=" + code, "GET", null, null, null);
            if (g.code != 200) {
                toast(g.code == 401 ? "Código de pareamento errado."
                    : "Projetor não respondeu. Mesmo Wi-Fi e app aberto nele?");
                return;
            }
            try {
                JSONObject remote = new JSONObject(g.body);
                JSONObject merged = mergeData(exportData(false),
                    remote.optJSONObject("data"), true);
                final JSONObject fMerged = merged;
                a.ui.post(new Runnable() { public void run() { applyData(fMerged, false, APPLY_SERVER); }});
                JSONObject put = new JSONObject(); put.put("data", merged);
                Resp p = http(base + "/sync?code=" + code, "POST",
                    put.toString(), "application/json", null);
        toast(p.code == 200 ? "Sincronizado com o projetor "
                    : "Baixei do projetor, mas não consegui enviar de volta.");
            } catch (Exception e) { toast("Sync local falhou."); }
            refreshSettings();
        }});
    }
    void sendRemote(final String key) {
        final String base = lanBase();
        final String code = a.prefs.getString("remote_code", "").trim();
        if (base.isEmpty() || code.isEmpty()) {
            toast("Configure o IP do projetor e o código em Ajustes → Conta e sincronização.");
            return;
        }
        a.net.execute(new Runnable() { public void run() {
            try {
                JSONObject o = new JSONObject(); o.put("key", key);
                Resp r = http(base + "/remote?code=" + code, "POST",
                    o.toString(), "application/json", null);
                if (r.code == 401) toast("Código de pareamento errado.");
                else if (r.code != 200) toast("Projetor não respondeu.");
            } catch (Exception ignored) {}
        }});
    }
    void showRemoteControl() {
        LinearLayout page = a.col();
        a.pad(page, 36, 24, 36, 24);
        page.addView(a.tv("Controle do projetor", 30, MainActivity.TXT, true));
        page.addView(a.tv("IP " + a.prefs.getString("remote_ip", "não configurado")
            + " · mesma rede Wi-Fi, app aberto no projetor",
            14, MainActivity.MUT, false), a.lpM(-1, -2, 0, 8, 0, 22));
        String[][] rows = {
            {"", "{chevronUp}", ""},
            {"{chevronLeft}", "OK", "{chevronRight}"},
            {"", "{chevronDown}", ""},
            {"Voltar", "Início", "Play/Pause"},
            {"Anterior", "Próxima", "Vol -"},
            {"Vol +", "", ""}};
        String[][] keys = {
            {"", "UP", ""},
            {"LEFT", "OK", "RIGHT"},
            {"", "DOWN", ""},
            {"BACK", "HOME", "PLAY"},
            {"PREV", "NEXT", "VOL_DOWN"},
            {"VOL_UP", "", ""}};
        for (int i = 0; i < rows.length; i++) {
            LinearLayout r = a.row();
            for (int j = 0; j < 3; j++) {
                final String key = keys[i][j];
                TextView b = a.tv(rows[i][j], 20, MainActivity.TXT, true);
                b.setGravity(Gravity.CENTER);
                a.pad(b, 18, 26, 18, 26);
                a.focusable(b, key.equals("OK") ? MainActivity.GREEN : MainActivity.CARD, 18);
                if (!key.isEmpty()) b.setOnClickListener(new View.OnClickListener() {
                    public void onClick(View v) { sendRemote(key); }
                });
                r.addView(b, a.lpM(0, -2, 0, 0, 14, 14));
                ((LinearLayout.LayoutParams) b.getLayoutParams()).weight = 1;
            }
            page.addView(r);
        }
        TextView close = a.tv("Fechar controle", 17, MainActivity.TXT, true);
        close.setGravity(Gravity.CENTER);
        a.pad(close, 24, 20, 24, 20);
        a.focusable(close, MainActivity.CARD, 16);
        close.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { a.closeOverlay(); }
        });
        page.addView(close, a.lpM(-1, -2, 0, 10, 0, 0));
        ScrollView sv = new ScrollView(a);
        sv.setBackgroundColor(MainActivity.BG);
        sv.addView(page);
        a.overlayKind = "remote";
        a.showOverlay(sv);
    }

    // ---------- OAuth Spotify (PKCE) / YouTube (device flow) ----------
    String b64Url(byte[] b) {
        return android.util.Base64.encodeToString(b,
            android.util.Base64.URL_SAFE | android.util.Base64.NO_WRAP
            | android.util.Base64.NO_PADDING);
    }
    void connectSpotify() {
        String clientId = a.prefs.getString("spotify_client_id", "").trim();
        if (clientId.isEmpty()) {
            toast("Configure o Client ID do seu app Spotify primeiro."); return;
        }
        try {
            byte[] rnd = new byte[32];
            SecureRandom sr = new SecureRandom();
            sr.nextBytes(rnd);
            String verifier = b64Url(rnd);
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            String challenge = b64Url(md.digest(verifier.getBytes("UTF-8")));
            // State independente do verifier, 32 bytes proprios.
            byte[] stateRnd = new byte[32];
            sr.nextBytes(stateRnd);
            String state = b64Url(stateRnd);
            a.prefs.edit().putString("oauth_spotify_verifier", verifier)
                .putString("oauth_spotify_state", state).apply();
            String url = "https://accounts.spotify.com/authorize?client_id=" + clientId
                + "&response_type=code&redirect_uri=" + a.enc("lilhub://oauth/spotify")
                + "&scope=" + a.enc("user-library-read playlist-read-private playlist-read-collaborative")
                + "&code_challenge_method=S256&code_challenge=" + challenge
                + "&state=" + state;
            a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            toast("Autorize no navegador e volte pro Lil Hub.");
        } catch (Exception e) { toast("Não consegui abrir o login do Spotify."); }
    }
    void handleIntent(Intent intent) {
        if (intent == null || intent.getData() == null) return;
        Uri uri = intent.getData();
        if (!"lilhub".equals(uri.getScheme())) return;
        if ("login".equals(uri.getHost())) {
            final Uri fUri = uri;
            a.ui.postDelayed(new Runnable() { public void run() {
                showQrApproveModal(fUri);
            }}, 350);
            return;
        }
        if (loginRequired()) return;
        // So o retorno do Spotify (host oauth) entra aqui.
        if (!"oauth".equals(uri.getHost())) return;
        String code = uri.getQueryParameter("code");
        String state = uri.getQueryParameter("state");
        String savedState = a.prefs.getString("oauth_spotify_state", "");
        String savedVerifier =
            a.prefs.getString("oauth_spotify_verifier", "");
        // Uso unico: limpa state/verifier antes de qualquer
        // caminho, certo ou errado.
        a.prefs.edit().remove("oauth_spotify_state")
            .remove("oauth_spotify_verifier").apply();
        if (code == null || code.isEmpty()) return;
        if (savedState.isEmpty() || state == null || state.isEmpty()
                || !MessageDigest.isEqual(
                    state.getBytes(java.nio.charset.Charset
                        .forName("UTF-8")),
                    savedState.getBytes(java.nio.charset.Charset
                        .forName("UTF-8")))) {
            toast("Retorno do Spotify não confere. Tente conectar de novo."); return;
        }
        final String fVerifier = savedVerifier;
        final String fCode = code;
        toast("Conectando Spotify…");
        a.net.execute(new Runnable() { public void run() {
            Map<String, String> form = new HashMap<>();
            form.put("grant_type", "authorization_code");
            form.put("code", fCode);
            form.put("redirect_uri", "lilhub://oauth/spotify");
            form.put("client_id", a.prefs.getString("spotify_client_id", "").trim());
            form.put("code_verifier", fVerifier);
            Resp r = http("https://accounts.spotify.com/api/token", "POST",
                form(form), "application/x-www-form-urlencoded", null);
            try {
                JSONObject o = new JSONObject(r.body);
                if (!o.optString("access_token").isEmpty()) {
                    SharedPreferences.Editor ed = a.prefs.edit();
                    putSecretPref(ed, "spotify_token",
                        o.optString("access_token"));
                    putSecretPref(ed, "spotify_refresh",
                        o.optString("refresh_token"));
                    ed.putLong("spotify_token_at",
                        System.currentTimeMillis()).apply();
          toast("Spotify conectado Importando biblioteca…");
                    importSpotifyLibrary();
                } else toast("Spotify recusou: " + o.optString("error_description",
                    o.optString("error", "resposta " + r.code)));
            } catch (Exception e) { toast("Login do Spotify falhou."); }
            refreshSettings();
        }});
    }
    String spotifyToken() {
        // Token dura 1h; refresh com PKCE nao pede segredo.
        long at = a.prefs.getLong("spotify_token_at", 0);
        String token = secretPref("spotify_token");
        if (!token.isEmpty() && System.currentTimeMillis() - at < 50 * 60 * 1000) return token;
        String refresh = secretPref("spotify_refresh");
        if (refresh.isEmpty()) return token;
        Map<String, String> form = new HashMap<>();
        form.put("grant_type", "refresh_token");
        form.put("refresh_token", refresh);
        form.put("client_id", a.prefs.getString("spotify_client_id", "").trim());
        Resp r = http("https://accounts.spotify.com/api/token", "POST",
            form(form), "application/x-www-form-urlencoded", null);
        try {
            JSONObject o = new JSONObject(r.body);
            if (!o.optString("access_token").isEmpty()) {
                SharedPreferences.Editor ed = a.prefs.edit();
                putSecretPref(ed, "spotify_token",
                    o.optString("access_token"));
                ed.putLong("spotify_token_at",
                    System.currentTimeMillis()).apply();
                return o.optString("access_token");
            }
        } catch (Exception ignored) {}
        return token;
    }
    void importSpotifyLibrary() {
        toast("Importando biblioteca do Spotify…");
        a.net.execute(new Runnable() { public void run() {
            String token = spotifyToken();
            if (token.isEmpty()) { toast("Conecte o Spotify primeiro."); return; }
            int imported = 0;
            try {
                // Curtidas
                List<String[]> liked = new ArrayList<>();
                String next = "https://api.spotify.com/v1/me/tracks?limit=50";
                while (next != null && !next.isEmpty() && liked.size() < 200
                        && "api.spotify.com".equals(
                            NetGuard.hostOfUrl(next))
                        && NetGuard.schemeOf(next).equals("https")) {
                    Resp r = http(next, "GET", null, null, bearer(token));
                    if (r.code != 200) break;
                    JSONObject o = new JSONObject(r.body);
                    JSONArray items = o.optJSONArray("items");
                    if (items != null) for (int i = 0; i < items.length(); i++) {
                        JSONObject tr = items.optJSONObject(i) == null ? null
                            : items.optJSONObject(i).optJSONObject("track");
                        if (tr != null) liked.add(spotifyPair(tr));
                    }
                    next = o.isNull("next") ? "" : o.optString("next");
                }
                if (!liked.isEmpty()) {
                    final List<String[]> fLiked = liked;
                    a.ui.post(new Runnable() { public void run() {
                        a.matchAndSavePlaylist("Spotify · Curtidas", fLiked);
                    }});
                    imported++;
                }
                // Playlists da conta (privadas incluidas)
                Resp rp = http("https://api.spotify.com/v1/me/playlists?limit=50",
                    "GET", null, null, bearer(token));
                if (rp.code == 200) {
                    JSONArray pls = new JSONObject(rp.body).optJSONArray("items");
                    if (pls != null) for (int i = 0; i < pls.length() && i < 20; i++) {
                        JSONObject pl = pls.optJSONObject(i);
                        if (pl == null) continue;
                        String pid = pl.optString("id");
                        String pname = pl.optString("name", "Spotify");
                        List<String[]> pairs = new ArrayList<>();
                        String n2 = "https://api.spotify.com/v1/playlists/" + pid
                            + "/tracks?limit=100";
                        while (n2 != null && !n2.isEmpty() && pairs.size() < 200
                                && "api.spotify.com".equals(
                                    NetGuard.hostOfUrl(n2))
                                && NetGuard.schemeOf(n2)
                                    .equals("https")) {
                            Resp rt = http(n2, "GET", null, null, bearer(token));
                            if (rt.code != 200) break;
                            JSONObject ot = new JSONObject(rt.body);
                            JSONArray its = ot.optJSONArray("items");
                            if (its != null) for (int j = 0; j < its.length(); j++) {
                                JSONObject tr = its.optJSONObject(j) == null ? null
                                    : its.optJSONObject(j).optJSONObject("track");
                                if (tr != null && !tr.isNull("name")) pairs.add(spotifyPair(tr));
                            }
                            n2 = ot.isNull("next") ? "" : ot.optString("next");
                        }
                        if (!pairs.isEmpty()) {
                            final String fName = pname;
                            final List<String[]> fPairs = pairs;
                            a.ui.post(new Runnable() { public void run() {
                                a.matchAndSavePlaylist(fName, fPairs);
                            }});
                            imported++;
                        }
                    }
                }
                toast(imported > 0
                    ? "Spotify: importando " + imported + " listas (casando músicas)…"
                    : "Spotify conectado, mas nenhuma lista veio. Confira as permissões do app.");
            } catch (Exception e) { toast("Importação do Spotify falhou."); }
            refreshSettings();
        }});
    }
    String[] spotifyPair(JSONObject tr) {
        String artist = "";
        JSONArray arts = tr.optJSONArray("artists");
        if (arts != null && arts.length() > 0 && arts.optJSONObject(0) != null)
            artist = arts.optJSONObject(0).optString("name");
        return new String[]{tr.optString("name"), artist};
    }
    void connectYoutube() {
        final String clientId = a.prefs.getString("yt_client_id", "").trim();
        final String clientSecret = secretPref("yt_client_secret").trim();
        if (clientId.isEmpty() || clientSecret.isEmpty()) {
            toast("Configure Client ID e Secret do seu app Google (TVs e dispositivos).");
            return;
        }
        toast("Pedindo código do YouTube…");
        a.net.execute(new Runnable() { public void run() {
            Map<String, String> form = new HashMap<>();
            form.put("client_id", clientId);
            form.put("scope", "https://www.googleapis.com/auth/youtube.readonly");
            Resp r = http("https://oauth2.googleapis.com/device/code", "POST",
                form(form), "application/x-www-form-urlencoded", null);
            try {
                JSONObject o = new JSONObject(r.body);
                final String deviceCode = o.optString("device_code");
                final String userCode = o.optString("user_code");
                String rawVerify = o.optString("verification_url", "https://www.google.com/device");
                final String verify = isGoogleDeviceUrl(rawVerify)
                    ? rawVerify : "https://www.google.com/device";
                final int interval = Math.max(5,
                    Math.min(60, o.optInt("interval", 5)));
                if (deviceCode.isEmpty()) {
                    toast("Não consegui abrir o login do Google. Tente de novo.");
                    return;
                }
                a.ui.post(new Runnable() { public void run() {
                    new AlertDialog.Builder(a, android.R.style.Theme_Material_Dialog_Alert)
                        .setTitle("Conectar YouTube Music")
                        .setMessage("No celular ou PC, abra:\n" + verify
                            + "\n\ne digite o código:\n\n" + userCode
                            + "\n\nDepois autorize. O Lil Hub detecta sozinho.")
                        .setPositiveButton("Entendi", null).show();
                }});
                for (int tries = 0; tries < 60; tries++) {
                    Thread.sleep(interval * 1000L);
                    Map<String, String> tf = new HashMap<>();
                    tf.put("client_id", clientId);
                    tf.put("client_secret", clientSecret);
                    tf.put("device_code", deviceCode);
                    tf.put("grant_type", "urn:ietf:params:oauth:grant-type:device_code");
                    Resp tr = http("https://oauth2.googleapis.com/token", "POST",
                        form(tf), "application/x-www-form-urlencoded", null);
                    JSONObject to = new JSONObject(tr.body);
                    if (!to.optString("access_token").isEmpty()) {
                        SharedPreferences.Editor ed = a.prefs.edit();
                        putSecretPref(ed, "yt_token",
                            to.optString("access_token"));
                        putSecretPref(ed, "yt_refresh",
                            to.optString("refresh_token"));
                        ed.putLong("yt_token_at",
                            System.currentTimeMillis()).apply();
            toast("YouTube conectado Importando biblioteca…");
                        importYoutubeLibrary();
                        refreshSettings();
                        return;
                    }
                    String err = to.optString("error");
                    if (!err.equals("authorization_pending") && !err.equals("slow_down")) {
                        toast("Login do YouTube falhou: " + err);
                        return;
                    }
                }
                toast("Código do YouTube expirou. Tente conectar de novo.");
            } catch (Exception e) { toast("Login do YouTube falhou."); }
            refreshSettings();
        }});
    }
    String youtubeToken() {
        long at = a.prefs.getLong("yt_token_at", 0);
        String token = secretPref("yt_token");
        if (!token.isEmpty() && System.currentTimeMillis() - at < 50 * 60 * 1000) return token;
        String refresh = secretPref("yt_refresh");
        if (refresh.isEmpty()) return token;
        Map<String, String> form = new HashMap<>();
        form.put("client_id", a.prefs.getString("yt_client_id", "").trim());
        form.put("client_secret", secretPref("yt_client_secret").trim());
        form.put("refresh_token", refresh);
        form.put("grant_type", "refresh_token");
        Resp r = http("https://oauth2.googleapis.com/token", "POST",
            form(form), "application/x-www-form-urlencoded", null);
        try {
            JSONObject o = new JSONObject(r.body);
            if (!o.optString("access_token").isEmpty()) {
                SharedPreferences.Editor ed = a.prefs.edit();
                putSecretPref(ed, "yt_token",
                    o.optString("access_token"));
                ed.putLong("yt_token_at",
                    System.currentTimeMillis()).apply();
                return o.optString("access_token");
            }
        } catch (Exception ignored) {}
        return token;
    }
    void importYoutubeLibrary() {
        toast("Importando biblioteca do YouTube…");
        a.net.execute(new Runnable() { public void run() {
            String token = youtubeToken();
            if (token.isEmpty()) { toast("Conecte o YouTube primeiro."); return; }
            int imported = 0;
            try {
                // Curtidos
                List<MainActivity.Song> liked = ytSongs(token,
                    "https://www.googleapis.com/youtube/v3/videos?part=snippet"
                    + "&myRating=like&maxResults=50");
                if (!liked.isEmpty()) {
                    final List<MainActivity.Song> f = liked;
                    a.ui.post(new Runnable() { public void run() {
                        a.saveImported("YouTube · Curtidos", f);
                    }});
                    imported++;
                }
                // Playlists da conta
                Resp rp = http("https://www.googleapis.com/youtube/v3/playlists"
                    + "?part=snippet&mine=true&maxResults=50",
                    "GET", null, null, bearer(token));
                if (rp.code == 200) {
                    JSONArray items = new JSONObject(rp.body).optJSONArray("items");
                    if (items != null) for (int i = 0; i < items.length() && i < 20; i++) {
                        JSONObject pl = items.optJSONObject(i);
                        if (pl == null) continue;
                        String pid = pl.optString("id");
                        String pname = pl.optJSONObject("snippet") == null ? "YouTube"
                            : pl.optJSONObject("snippet").optString("title", "YouTube");
                        List<MainActivity.Song> songs = ytPlaylistSongs(token, pid);
                        if (!songs.isEmpty()) {
                            final String fName = pname;
                            final List<MainActivity.Song> fSongs = songs;
                            a.ui.post(new Runnable() { public void run() {
                                a.saveImported(fName, fSongs);
                            }});
                            imported++;
                        }
                    }
                }
        toast(imported > 0 ? "YouTube: " + imported + " listas importadas "
                    : "YouTube conectado, mas nenhuma lista veio.");
            } catch (Exception e) { toast("Importação do YouTube falhou."); }
            refreshSettings();
        }});
    }
    List<MainActivity.Song> ytSongs(String token, String url) throws Exception {
        List<MainActivity.Song> out = new ArrayList<>();
        Resp r = http(url, "GET", null, null, bearer(token));
        if (r.code != 200) return out;
        JSONArray items = new JSONObject(r.body).optJSONArray("items");
        if (items == null) return out;
        for (int i = 0; i < items.length(); i++) {
            JSONObject it = items.optJSONObject(i);
            if (it == null) continue;
            JSONObject sn = it.optJSONObject("snippet");
            if (sn == null) continue;
            MainActivity.Song x = new MainActivity.Song();
            x.id = it.optString("id");
            x.title = sn.optString("title");
            x.artist = sn.optString("channelTitle");
            x.source = "yt";
            JSONObject th = sn.optJSONObject("thumbnails");
            if (th != null && th.optJSONObject("high") != null)
                x.image = th.optJSONObject("high").optString("url");
            if (!x.id.isEmpty()) out.add(x);
        }
        return out;
    }
    List<MainActivity.Song> ytPlaylistSongs(String token, String playlistId) throws Exception {
        List<MainActivity.Song> out = new ArrayList<>();
        String page = "";
        while (out.size() < 200) {
            String url = "https://www.googleapis.com/youtube/v3/playlistItems"
                + "?part=snippet&maxResults=50&playlistId=" + playlistId
                + (page.isEmpty() ? "" : "&pageToken=" + page);
            Resp r = http(url, "GET", null, null, bearer(token));
            if (r.code != 200) break;
            JSONObject o = new JSONObject(r.body);
            JSONArray items = o.optJSONArray("items");
            if (items != null) for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it == null) continue;
                JSONObject sn = it.optJSONObject("snippet");
                if (sn == null) continue;
                JSONObject res = sn.optJSONObject("resourceId");
                MainActivity.Song x = new MainActivity.Song();
                x.id = res == null ? "" : res.optString("videoId");
                x.title = sn.optString("title");
                x.artist = sn.optString("videoOwnerChannelTitle",
                    sn.optString("channelTitle"));
                x.source = "yt";
                JSONObject th = sn.optJSONObject("thumbnails");
                if (th != null && th.optJSONObject("high") != null)
                    x.image = th.optJSONObject("high").optString("url");
                if (!x.id.isEmpty() && !x.title.equals("Private video")
                        && !x.title.equals("Deleted video")) out.add(x);
            }
            page = o.optString("nextPageToken");
            if (page.isEmpty()) break;
        }
        return out;
    }

    // ---------- sleep timer / equalizador / crossfade ----------
    void setSleepMinutes(int minutes) {
        if (minutes <= 0) {
            a.prefs.edit().remove("sleep_deadline").putInt("sleep_minutes", 0).apply();
            toast("Sleep timer desligado.");
        } else {
            a.prefs.edit().putLong("sleep_deadline",
                System.currentTimeMillis() + minutes * 60000L)
                .putInt("sleep_minutes", minutes).apply();
            toast("Sleep timer: para em " + minutes + " min.");
        }
    }
    String sleepLabel() {
        long dl = a.prefs.getLong("sleep_deadline", 0);
        if (dl <= System.currentTimeMillis()) return "Desligado";
        long left = (dl - System.currentTimeMillis()) / 60000;
        return "Para em " + Math.max(1, left) + " min";
    }
    void sleepTick() {
        long dl = a.prefs.getLong("sleep_deadline", 0);
        if (dl > 0 && System.currentTimeMillis() >= dl) {
            a.prefs.edit().remove("sleep_deadline").putInt("sleep_minutes", 0).apply();
            try { a.player.pause(); } catch (Exception ignored) {}
            a.hideLoading();
            a.refreshPlayerBar();
      toast("Sleep timer: reprodução pausada. Boa noite");
        }
    }
    void applyEqualizer() {
        try {
            if (a.player == null) return;
            int session = a.player.getAudioSessionId();
            int preset = a.prefs.getInt("eq_preset", -1);
            int bass = a.prefs.getInt("eq_bass", 0);
            if (preset < 0 && bass <= 0) {
                if (equalizer != null) { equalizer.setEnabled(false); }
                if (bassBoost != null) { bassBoost.setEnabled(false); }
                return;
            }
            if (session == 0) return;
            if (equalizer == null || eqSession != session) {
                if (equalizer != null) equalizer.release();
                if (bassBoost != null) bassBoost.release();
                equalizer = new Equalizer(0, session);
                bassBoost = new BassBoost(0, session);
                eqSession = session;
            }
            if (preset >= 0 && preset < equalizer.getNumberOfPresets()) {
                equalizer.usePreset((short) preset);
                equalizer.setEnabled(true);
            } else equalizer.setEnabled(false);
            if (bass > 0) {
                bassBoost.setStrength((short) Math.min(1000, bass * 200));
                bassBoost.setEnabled(true);
            } else bassBoost.setEnabled(false);
        } catch (Exception e) {
            android.util.Log.i("LilHub", "equalizador indisponivel: " + e.getMessage());
        }
    }
    String eqPresetName() {
        int preset = a.prefs.getInt("eq_preset", -1);
        if (preset < 0) return "Desligado";
        try {
            Equalizer eq = new Equalizer(0, 0);
            String name = preset < eq.getNumberOfPresets()
                ? eq.getPresetName((short) preset) : "Preset " + preset;
            eq.release();
            return name;
        } catch (Exception e) { return "Preset " + preset; }
    }
    void cycleEqPreset() {
        int count = 0;
        try {
            Equalizer eq = new Equalizer(0, 0);
            count = eq.getNumberOfPresets();
            eq.release();
        } catch (Exception ignored) {}
        if (count <= 0) { toast("Este aparelho não expõe equalizador."); return; }
        int cur = a.prefs.getInt("eq_preset", -1);
        int next = cur + 1 >= count ? -1 : cur + 1;
        a.prefs.edit().putInt("eq_preset", next).apply();
        eqSession = -1;
        applyEqualizer();
        toast("Equalizador: " + eqPresetName());
    }
    void crossfadeTick() {
        int secs = a.prefs.getInt("crossfade_secs", 0);
        if (secs <= 0 || a.player == null) return;
        if (!"music".equals(a.nowKind)) return;
        MainActivity.Song cur = a.currentSong();
        String id = cur == null ? "" : cur.id;
        long dur = a.player.getDuration();
        long pos = a.player.getCurrentPosition();
        if (!id.equals(fadeSongId)) {
            fadeSongId = id;
            // Comeco da faixa: sobe o volume suavemente.
            fadeVolume(0.25f, 1f, Math.min(secs, 6) * 1000L);
            return;
        }
        if (dur > 0 && pos > 0 && dur - pos <= secs * 1000L && a.player.isPlaying()) {
            float frac = Math.max(0.15f, (dur - pos) / (float) (secs * 1000L));
            a.player.setVolume(frac);
        }
    }
    void fadeVolume(final float from, final float to, final long ms) {
        if (a.player == null) return;
        final long start = System.currentTimeMillis();
        a.player.setVolume(from);
        a.ui.postDelayed(new Runnable() { public void run() {
            if (a.player == null) return;
            float f = Math.min(1f, (System.currentTimeMillis() - start) / (float) ms);
            a.player.setVolume(from + (to - from) * f);
            if (f < 1f) a.ui.postDelayed(this, 120);
        }}, 120);
    }

    // ---------- download de filme offline ----------
    File movieDir() {
        File dir = new File(a.getExternalFilesDir(null), "filmes");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }
    JSONArray movieIndex() {
        try { return new JSONArray(a.prefs.getString("movie_downloads", "[]")); }
        catch (Exception e) { return new JSONArray(); }
    }
    void saveMovieIndex(JSONArray arr) {
        a.prefs.edit().putString("movie_downloads", arr.toString()).apply();
    }
    // Ao abrir: download "downloading" de processo anterior
    // esta preso -- marca falhou e limpa temporarios, sem
    // apagar arquivo pronto.
    void reconcileDownloads() {
        try {
            JSONArray idx = movieIndex(); boolean changed = false;
            for (int i = 0; i < idx.length(); i++) {
                JSONObject o = idx.optJSONObject(i);
                if (o != null && "downloading".equals(o.optString("state"))) {
                    o.put("state", "failed"); changed = true;
                }
            }
            if (changed) saveMovieIndex(idx);
            JSONArray midx = new JSONArray(
                a.prefs.getString("music_downloads", "[]"));
            changed = false;
            for (int i = 0; i < midx.length(); i++) {
                JSONObject o = midx.optJSONObject(i);
                if (o != null && "downloading".equals(o.optString("state"))) {
                    o.put("state", "failed"); changed = true;
                }
            }
            if (changed) a.prefs.edit().putString("music_downloads",
                midx.toString()).apply();
            String[] dirs = {"filmes", "musicas"};
            for (String d : dirs) {
                File[] fs = new File(a.getExternalFilesDir(null), d)
                    .listFiles();
                if (fs != null) for (File f : fs)
                    if (f.getName().endsWith(".tmp")
                            || f.getName().endsWith(".part")) f.delete();
            }
        } catch (Exception ignored) {}
    }
    void downloadCurrentMovie() {
        MainActivity.CineSource src = a.cineSourceIdx >= 0
            && a.cineSourceIdx < a.cineSources.size()
            ? a.cineSources.get(a.cineSourceIdx) : null;
        String title = a.cineItem == null ? "Filme" : a.cineItem.title
            + ("series".equals(a.cineItem.kind2)
                ? " T" + a.cineSeason + ":E" + a.cineEpisode : "");
        if (src == null || nz(src.url).isEmpty()) {
            toast("Abra o filme e comece a assistir; depois baixe por aqui.");
            return;
        }
        downloadMovie(title, src.url, src.headers,
            a.cineItem == null ? "" : a.cineItem.image);
    }
    void saveMovieProgress(String title, String file, String image,
            String state, int pct, long size) {
        try {
            JSONArray idx = movieIndex(), kept = new JSONArray();
            for (int i = 0; i < idx.length(); i++) {
                JSONObject o = idx.optJSONObject(i);
                if (o != null && !o.optString("title").equals(title)) kept.put(o);
            }
            JSONObject o = new JSONObject();
            o.put("title", title); o.put("file", file == null ? "" : file);
            o.put("image", image == null ? "" : image);
            o.put("state", state); o.put("pct", pct); o.put("size", size);
            o.put("at", System.currentTimeMillis());
            kept.put(o); saveMovieIndex(kept);
        } catch (Exception ignored) {}
    }
    void downloadMovie(final String title, final String url,
            final Map<String, String> headers, final String image) {
        MainActivity.CineSource one = new MainActivity.CineSource();
        one.url = url; one.headers = headers;
        java.util.List<MainActivity.CineSource> list = new ArrayList<>();
        list.add(one);
        downloadMovieList(title, list, image);
    }
    // Baixa tentando as fontes dubladas em ordem: fonte invalida,
    // pequena, playlist disfarcada ou HTTP ruim e pulada em silencio
    // pra proxima; erro so aparece se TODAS falharem.
    void downloadMovieList(final String title,
            final java.util.List<MainActivity.CineSource> candidates,
            final String image) {
        final java.util.List<MainActivity.CineSource> list = new ArrayList<>();
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (MainActivity.CineSource c : candidates) {
            String low = nz(c.url).toLowerCase(Locale.ROOT);
            if (!NetGuard.isHttpUrl(c.url)
                    || low.contains(".m3u8")
                    || low.contains("/m3u8/") || low.contains("master.txt"))
                continue;
            if (seen.add(c.url)) list.add(c);
            if (list.size() >= 12) break;
        }
        if (list.isEmpty()) {
            a.showDownloadDone(title, false);
            toast("Só achei fonte streaming (HLS) para este título, "
                + "que não baixa como arquivo. Tente Assistir.");
            return;
        }
        if (!downloadingMovies.add(title)) {
            toast("Já está baixando: " + title); return;
        }
        saveMovieProgress(title, "", image, "downloading", 0, 0);
        a.showDownloadProgress(title, 0);
        a.net.execute(new Runnable() { public void run() {
            Exception last = null;
            for (int i = 0; i < list.size(); i++) {
                MainActivity.CineSource c = list.get(i);
                try {
                    android.util.Log.i("LilHub", "download tentativa " + (i + 1) + "/" + list.size() + " fonte=" + nz(c.origin));
                    saveMovieProgress(title, "", image, "downloading", 0, 0);
                    a.showDownloadProgress(title, 0);
                    long done = attemptDownload(title, c, image);
                    android.util.Log.i("LilHub", "download ok fonte="
                        + nz(c.origin) + " bytes=" + done);
                    downloadingMovies.remove(title);
                    a.showDownloadDone(title, true);
                    refreshSettings();
                    return;
                } catch (Exception e) {
                    last = e;
                    android.util.Log.i("LilHub", "download fonte pulada (" + nz(c.origin) + "): "
                        + e.getMessage());
                }
            }
            downloadingMovies.remove(title);
            saveMovieProgress(title, "", image, "failed", 0, 0);
            a.showDownloadDone(title, false);
            toast("Não consegui baixar este título agora. "
                + "Tente Assistir ou baixar de novo daqui a pouco.");
            if (last != null) android.util.Log.i("LilHub",
                "download todas as fontes falharam: " + last.getMessage());
            refreshSettings();
        }});
    }
    // Uma tentativa: valida tamanho/tipo antes e durante; devolve
    // os bytes baixados ou lanca excecao pra pular pra proxima fonte.
    long attemptDownload(String title, MainActivity.CineSource src,
            String image) throws Exception {
        String url = src.url;
        String ext = ".mp4";
        String low = url.toLowerCase(Locale.ROOT);
        if (low.contains(".mkv")) ext = ".mkv";
        else if (low.contains(".avi")) ext = ".avi";
        else if (low.contains(".webm")) ext = ".webm";
        String safe = title.replaceAll("[^A-Za-z0-9 _-]", "_").trim();
        if (safe.isEmpty()) safe = "filme";
        if (safe.length() > 120) safe = safe.substring(0, 120).trim();
        File dir = movieDir();
        File out = new File(dir, safe + ext);
        // Caminho canonico dentro da pasta de filmes, sempre.
        if (!out.getCanonicalPath().startsWith(
                dir.getCanonicalPath() + File.separator))
            throw new Exception("caminho invalido");
        // Teto: espaco livre menos reserva, no maximo 32 GB.
        long free = dir.getUsableSpace();
        long cap = Math.min(32L * 1024 * 1024 * 1024,
            Math.max(0, free - 200L * 1024 * 1024));
        if (cap < 1000000)
            throw new Exception("sem espaco livre no aparelho");
        File tmp = new File(out.getAbsolutePath() + "."
            + System.nanoTime() + ".tmp");
        HttpURLConnection c = null;
        InputStream in = null;
        FileOutputStream fos = null;
        try {
            // Segue redirect manual (inclusive http<->https): varias
            // fontes respondem 302 pra CDN e o automatico nao cruza.
            String cur = url;
            Map<String, String> dlHeaders =
                NetGuard.sanitizeAddonHeaders(src.headers);
            for (int hop = 0; hop < 6; hop++) {
                if (!NetGuard.isHttpUrl(cur))
                    throw new Exception("fonte com endereco invalido");
                c = (HttpURLConnection) new URL(NetGuard.secure(cur)).openConnection();
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(15000); c.setReadTimeout(45000);
                c.setRequestProperty("User-Agent",
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36");
                if (dlHeaders != null)
                    for (Map.Entry<String, String> e : dlHeaders.entrySet())
                        c.setRequestProperty(e.getKey(), e.getValue());
                int code = c.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = c.getHeaderField("Location");
                    c.disconnect();
                    if (loc == null || loc.isEmpty())
                        throw new Exception("redirect sem destino");
                    String next = new URL(NetGuard.secure(
                        new URL(new URL(cur), loc).toString()))
                        .toString();
                    if (!NetGuard.isHttpUrl(next))
                        throw new Exception("redirect invalido");
                    if (NetGuard.schemeOf(cur).equals("https")
                            && NetGuard.schemeOf(next).equals("http")
                            && NetGuard.hasSensitiveHeader(dlHeaders))
                        throw new Exception("redirect rebaixaria");
                    if (!NetGuard.hostOfUrl(cur).equals(
                            NetGuard.hostOfUrl(next))
                            && dlHeaders != null) {
                        Map<String, String> kept = new HashMap<>();
                        for (Map.Entry<String, String> e
                                : dlHeaders.entrySet())
                            if (!NetGuard.isSensitiveHeader(
                                    e.getKey()))
                                kept.put(e.getKey(), e.getValue());
                        dlHeaders = kept;
                    }
                    cur = next;
                    continue;
                }
                if (code >= 400) throw new Exception("HTTP " + code);
                break;
            }
            String type = nz(c.getContentType()).toLowerCase(Locale.ROOT);
            if (type.contains("text/html") || type.contains("application/json")
                    || type.contains("mpegurl") || type.contains("text/plain"))
                throw new Exception("fonte nao e arquivo (" + type + ")");
            long total = c.getContentLengthLong();
            if (total > 0 && total < 1000000)
                throw new Exception("arquivo pequeno demais (" + total + ")");
            if (total > cap)
                throw new Exception("arquivo maior que o espaco livre");
            in = c.getInputStream();
            fos = new FileOutputStream(tmp);
            byte[] buf = new byte[131072]; int n; long done = 0; int lastPct = -1;
            boolean sniffed = false;
            while ((n = in.read(buf)) > 0) {
                if (!sniffed) {
                    sniffed = true;
                    String head = new String(buf, 0, Math.min(n, 64),
                        Charset.forName("UTF-8")).trim();
                    if (head.startsWith("#EXTM3U") || head.startsWith("<")
                            || head.startsWith("{"))
                        throw new Exception("fonte nao e arquivo de video");
                }
                if (done + n > cap)
                    throw new Exception(
                        "download passou do teto de espaco");
                fos.write(buf, 0, n); done += n;
                if (total > 0) {
                    int pct = (int) (done * 100 / total);
                    if (pct >= lastPct + 2) {
                        lastPct = pct;
                        saveMovieProgress(title, "", image,
                            "downloading", pct, done);
                        a.showDownloadProgress(title, pct);
                    }
                }
            }
            fos.close(); fos = null;
            in.close(); in = null;
            if (total > 0 && done < total)
                throw new Exception("download truncado (" + done
                    + "/" + total + ")");
            if (done < 1000000)
                throw new Exception("arquivo pequeno demais (" + done + ")");
            if (out.exists()) out.delete();
            if (!tmp.renameTo(out)) throw new Exception("nao consegui salvar");
            JSONArray idx = movieIndex();
            JSONArray kept = new JSONArray();
            for (int i = 0; i < idx.length(); i++) {
                JSONObject o = idx.optJSONObject(i);
                if (o != null && !o.optString("file").equals(out.getName())
                        && !o.optString("title").equals(title)) kept.put(o);
            }
            JSONObject o = new JSONObject();
            o.put("title", title); o.put("file", out.getName());
            o.put("image", image == null ? "" : image);
            o.put("state", "done"); o.put("pct", 100);
            o.put("size", done); o.put("at", System.currentTimeMillis());
            kept.put(o);
            saveMovieIndex(kept);
            return done;
        } catch (Exception e) {
            if (tmp != null) tmp.delete();
            throw e;
        } finally {
            try { if (fos != null) fos.close(); } catch (Exception ignored) {}
            try { if (in != null) in.close(); } catch (Exception ignored) {}
            if (c != null) c.disconnect();
        }
    }
    void playDownloaded(JSONObject o) {
        if (!o.optString("state", "done").equals("done")) {
            toast("Ainda baixando: " + o.optInt("pct") + "%"); return;
        }
        File dir = movieDir();
        File f = new File(dir, o.optString("file"));
        try {
            if (!f.getCanonicalPath().startsWith(
                    dir.getCanonicalPath() + File.separator)) {
                toast("Arquivo não está mais no aparelho."); return;
            }
        } catch (Exception e) {
            toast("Arquivo não está mais no aparelho."); return;
        }
        if (!f.exists()) { toast("Arquivo não está mais no aparelho."); return; }
        MainActivity.Item it = new MainActivity.Item();
        it.title = o.optString("title");
        it.image = o.optString("image");
        it.url = Uri.fromFile(f).toString();
        it.sub = "Download offline";
        a.setNowKind("cine"); a.nowItem = it;
        a.cineItem = it;
        a.playStreamItem(it, "cine");
        a.showJamPlayer();
    }
    String fmtSize(long bytes) {
        if (bytes > 1024L * 1024 * 1024)
            return String.format(Locale.US, "%.1f GB", bytes / 1073741824.0);
        if (bytes > 1024 * 1024)
            return String.format(Locale.US, "%.0f MB", bytes / 1048576.0);
        return Math.max(1, bytes / 1024) + " KB";
    }

    // ---------- backup exportar / importar (SAF) ----------
    void exportBackup() {
        // Aviso ANTES de exportar com segredos: o arquivo vira
        // a chave das contas da pessoa.
        if (a.prefs.getBoolean("backup_include_secrets", false)) {
            new AlertDialog.Builder(a,
                    android.R.style.Theme_Material_Dialog_Alert)
                .setTitle("Backup com tokens?")
                .setMessage("Este arquivo vai conter seus tokens "
                    + "(Real-Debrid, Jellyfin, Plex) e links de "
                    + "addon em texto legível. Quem tiver o arquivo "
                    + "usa suas contas. Guarde em lugar seguro e "
                    + "não envie para ninguém.")
                .setPositiveButton("Exportar assim mesmo",
                    new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d, int w) {
                            exportBackupNow();
                        } })
                .setNegativeButton("Cancelar", null).show();
            return;
        }
        exportBackupNow();
    }
    void exportBackupNow() {
        try {
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("application/json");
            i.putExtra(Intent.EXTRA_TITLE, "lilhub-backup.json");
            a.startActivityForResult(i, REQ_EXPORT);
        } catch (Exception e) { toast("Não consegui abrir o seletor de arquivos."); }
    }
    void importBackup() {
        try {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            a.startActivityForResult(i, REQ_IMPORT);
        } catch (Exception e) { toast("Não consegui abrir o seletor de arquivos."); }
    }
    boolean onActivityResult(int req, int result, Intent data) {
        if (req != REQ_EXPORT && req != REQ_IMPORT) return false;
        if (result != android.app.Activity.RESULT_OK || data == null
                || data.getData() == null) return true;
        final Uri uri = data.getData();
        if (req == REQ_EXPORT) {
            a.net.execute(new Runnable() { public void run() {
                try {
                    boolean secrets = a.prefs.getBoolean("backup_include_secrets", false);
                    String json = exportBundle(secrets).toString(2);
                    OutputStream os = a.getContentResolver().openOutputStream(uri, "wt");
                    os.write(json.getBytes("UTF-8")); os.close();
          toast("Backup exportado " + (secrets
                        ? " (com tokens: guarde o arquivo com cuidado)" : ""));
                } catch (Exception e) { toast("Exportar backup falhou."); }
            }});
        } else {
            a.net.execute(new Runnable() { public void run() {
                try {
                    InputStream in = a.getContentResolver().openInputStream(uri);
                    BufferedReader br = new BufferedReader(
                        new InputStreamReader(in, "UTF-8"));
                    StringBuilder sb = new StringBuilder();
                    char[] buf = new char[16384]; int n;
                    while ((n = br.read(buf)) > 0) {
                        if (sb.length() + n > 32 * 1024 * 1024)
                            throw new Exception("backup grande demais");
                        sb.append(buf, 0, n);
                    }
                    br.close();
                    JSONObject root = new JSONObject(sb.toString());
                    JSONObject dataObj = root.optJSONObject("data");
                    if (dataObj == null) { toast("Arquivo não é um backup do Lil Hub."); return; }
                    final JSONObject fData = dataObj;
                    a.ui.post(new Runnable() { public void run() {
                        new AlertDialog.Builder(a, android.R.style.Theme_Material_Dialog_Alert)
                            .setTitle("Importar backup?")
                            .setMessage("Substitui configurações, perfis, curtidas, "
                                + "playlists e continuar pelos do arquivo. "
                                + "Conta e pareamento deste aparelho ficam. "
                                + (a.prefs.getBoolean(
                                        "backup_include_secrets", false)
                                    ? "Tokens do arquivo também entram "
                                        + "(opção ligada nos Ajustes)."
                                    : "Tokens do arquivo NÃO entram "
                                        + "(ligue \"Incluir tokens no "
                                        + "backup\" para importar)."))
                            .setPositiveButton("Importar", new DialogInterface.OnClickListener() {
                                public void onClick(DialogInterface d, int w) {
                                    applyData(fData, true, APPLY_IMPORT);
                  toast("Backup importado");
                                    refreshSettings();
                                }
                            })
                            .setNegativeButton("Cancelar", null).show();
                    }});
                } catch (Exception e) { toast("Importar backup falhou: arquivo inválido."); }
            }});
        }
        return true;
    }

    // ---------- EPG (grade de programacao + lembrete) ----------
    static final String EPG_DEFAULT =
        "https://epgshare01.online/epgshare01/epg_ripper_BR2.xml.gz";
    String epgUrl() {
        String u = a.prefs.getString("epg_url", "").trim();
        return u.isEmpty() ? EPG_DEFAULT : u;
    }
    File epgFile() { return new File(a.getFilesDir(), "epg.xml"); }
    void refreshEpg(final boolean announce) {
        if (announce) toast("Atualizando grade de programação…");
        a.net.execute(new Runnable() { public void run() {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(NetGuard.secure(epgUrl())).openConnection();
                c.setConnectTimeout(12000); c.setReadTimeout(60000);
                c.setRequestProperty("User-Agent", "LilHub/2.15");
                if (c.getResponseCode() >= 400) throw new Exception("HTTP " + c.getResponseCode());
                InputStream in = c.getInputStream();
                if (epgUrl().endsWith(".gz")) in = new GZIPInputStream(in);
                File tmp = new File(epgFile().getAbsolutePath() + "."
                    + System.nanoTime() + ".tmp");
                FileOutputStream out = new FileOutputStream(tmp);
                byte[] buf = new byte[65536]; int n; long total = 0;
                while ((n = in.read(buf)) > 0) {
                    total += n;
                    if (total > 64L * 1024 * 1024)
                        throw new Exception("grade grande demais");
                    out.write(buf, 0, n);
                }
                out.close(); in.close();
                if (total < 10000) throw new Exception("grade vazia");
                if (epgFile().exists()) epgFile().delete();
                tmp.renameTo(epgFile());
                a.prefs.edit().putLong("epg_cache_at", System.currentTimeMillis()).apply();
                epgProgrammes = null;
        if (announce) toast("Grade de programação atualizada");
            } catch (Exception e) {
                if (announce) toast("Não consegui baixar a grade: " + e.getMessage());
            }
            refreshSettings();
        }});
    }
    String normChannel(String s) {
        String n = a.normTitle(nz(s).replaceAll("@.*$", ""));
        n = n.replaceAll("\\b(sao paulo|sp|rj|brasilia)\\b", " ");
        n = n.replaceAll("\\b(hd|fhd|sd|4k|br|brasil hd)\\b", " ");
        n = n.replaceAll("\\s+", " ").trim();
        // Aliases iptv-org x EPG (ids nao casam crus: 0/409 no teste).
        if (n.equals("rede globo") || n.startsWith("tv globo")) return "globo";
        if (n.equals("sbt nacional")) return "sbt";
        if (n.equals("record tv")) return "record";
        if (n.equals("rede tv")) return "redetv";
        return n;
    }
    // Parse XMLTV leve com regex (arquivo ~200KB-2MB, cache em memoria).
    boolean loadEpg() {
        if (epgProgrammes != null) return true;
        File f = epgFile();
        if (!f.exists()) return false;
        try {
            StringBuilder sb = new StringBuilder();
            BufferedReader br = new BufferedReader(new InputStreamReader(
                new FileInputStream(f), "UTF-8"));
            char[] buf = new char[16384]; int n;
            while ((n = br.read(buf)) > 0) sb.append(buf, 0, n);
            br.close();
            String xml = sb.toString();
            epgChannelNames = new HashMap<>();
            java.util.regex.Matcher cm = java.util.regex.Pattern.compile(
                "<channel id=\"([^\"]+)\">.*?<display-name[^>]*>([^<]+)</display-name>",
                java.util.regex.Pattern.DOTALL).matcher(xml);
            while (cm.find()) epgChannelNames.put(cm.group(1), cm.group(2).trim());
            epgProgrammes = new ArrayList<>();
            java.util.regex.Matcher pm = java.util.regex.Pattern.compile(
                "<programme start=\"([^\"]+)\" stop=\"([^\"]+)\" channel=\"([^\"]+)\">"
                + ".*?<title[^>]*>([^<]*)</title>",
                java.util.regex.Pattern.DOTALL).matcher(xml);
            long now = System.currentTimeMillis();
            while (pm.find()) {
                long start = parseXmltvDate(pm.group(1));
                long stop = parseXmltvDate(pm.group(2));
                if (stop < now - 3600000 || start > now + 48L * 3600000) continue;
                JSONObject o = new JSONObject();
                o.put("start", start); o.put("stop", stop);
                o.put("channel", pm.group(3));
                o.put("title", pm.group(4).trim());
                epgProgrammes.add(o);
            }
            Collections.sort(epgProgrammes, new java.util.Comparator<JSONObject>() {
                public int compare(JSONObject x, JSONObject y) {
                    long d = x.optLong("start") - y.optLong("start");
                    return d < 0 ? -1 : d > 0 ? 1 : 0;
                }
            });
            return !epgProgrammes.isEmpty();
        } catch (Exception e) {
            android.util.Log.i("LilHub", "epg parse falhou: " + e.getMessage());
            return false;
        }
    }
    long parseXmltvDate(String s) {
        try {
            String d = s.trim();
            SimpleDateFormat f = new SimpleDateFormat("yyyyMMddHHmmss Z", Locale.US);
            if (d.length() >= 20) return f.parse(d.substring(0, 14) + " " + d.substring(15)).getTime();
            SimpleDateFormat f2 = new SimpleDateFormat("yyyyMMddHHmmss", Locale.US);
            f2.setTimeZone(java.util.TimeZone.getTimeZone("America/Sao_Paulo"));
            return f2.parse(d.substring(0, 14)).getTime();
        } catch (Exception e) { return 0; }
    }
    // Agora/a seguir de um canal da grade (casa por tvg-id ou nome).
    JSONObject[] epgNowNext(MainActivity.Item channel) {
        if (!loadEpg() || channel == null) return null;
        String wantId = nz(channel.id);
        String wantName = normChannel(channel.title);
        long now = System.currentTimeMillis();
        JSONObject cur = null, next = null;
        for (JSONObject o : epgProgrammes) {
            String cid = o.optString("channel");
            String cname = epgChannelNames == null ? "" : nz(epgChannelNames.get(cid));
            boolean match = (!wantId.isEmpty() && wantId.equals(cid))
                || normChannel(cname).equals(wantName)
                || normChannel(cid.replace('.', ' ')).contains(wantName);
            if (!match) continue;
            long start = o.optLong("start"), stop = o.optLong("stop");
            if (start <= now && stop > now) cur = o;
            else if (start > now && (next == null || start < next.optLong("start"))) next = o;
        }
        if (cur == null && next == null) return null;
        return new JSONObject[]{cur, next};
    }
    String fmtHour(long ms) {
        return new SimpleDateFormat("HH:mm", Locale.getDefault())
            .format(new java.util.Date(ms));
    }
    void showEpg() {
        if (!epgFile().exists()
                || System.currentTimeMillis() - a.prefs.getLong("epg_cache_at", 0)
                    > 12L * 3600000) {
            refreshEpg(true);
            toast("Baixando a grade; abra de novo em instantes.");
            return;
        }
        a.loadTvChannels(new MainActivity.Cb<List<MainActivity.Item>>() {
            public void ok(final List<MainActivity.Item> chans) {
                a.net.execute(new Runnable() { public void run() {
                    final List<Object[]> rows = new ArrayList<>();
                    for (MainActivity.Item ch : chans) {
                        JSONObject[] nn = epgNowNext(ch);
                        if (nn != null) rows.add(new Object[]{ch, nn});
                        if (rows.size() >= 80) break;
                    }
                    a.ui.post(new Runnable() { public void run() {
                        LinearLayout page = a.col();
                        a.pad(page, 36, 24, 36, 24);
                        page.addView(a.tv("Grade de programação", 30,
                            MainActivity.TXT, true));
                        page.addView(a.tv(rows.isEmpty()
                            ? "Nenhum canal casou com a grade ainda. Atualize a grade nos Ajustes."
                            : "Agora e a seguir · OK assiste · segurar cria lembrete do próximo",
                            14, MainActivity.MUT, false), a.lpM(-1, -2, 0, 8, 0, 20));
                        for (Object[] rowObj : rows) {
                            final MainActivity.Item ch = (MainActivity.Item) rowObj[0];
                            JSONObject[] nn = (JSONObject[]) rowObj[1];
                            final JSONObject cur = nn[0], next = nn[1];
                            LinearLayout r = a.col();
                            a.pad(r, 22, 18, 22, 18);
                            a.focusable(r, MainActivity.CARD, 14);
                            r.addView(a.tv(ch.title, 19, MainActivity.TXT, true));
                            if (cur != null) r.addView(a.tv("Agora · "
                                + fmtHour(cur.optLong("start")) + "–"
                                + fmtHour(cur.optLong("stop")) + " · "
                                + cur.optString("title"),
                                15, MainActivity.GREEN, false), a.lpM(-1, -2, 0, 6, 0, 0));
                            if (next != null) r.addView(a.tv("A seguir · "
                                + fmtHour(next.optLong("start")) + " · "
                                + next.optString("title"),
                                15, MainActivity.MUT, false), a.lpM(-1, -2, 0, 4, 0, 0));
                            r.setLayoutParams(a.lpM(-1, -2, 0, 0, 0, 12));
                            r.setOnClickListener(new View.OnClickListener() {
                                public void onClick(View v) {
                                    a.closeOverlay();
                                    a.tvChannels = chans;
                                    a.tvIndex = chans.indexOf(ch);
                                    a.playTvChannel();
                                }
                            });
                            r.setOnLongClickListener(new View.OnLongClickListener() {
                                public boolean onLongClick(View v) {
                                    if (next != null) addReminder(ch.title, next);
                                    else toast("Sem próximo programa na grade.");
                                    return true;
                                }
                            });
                            page.addView(r);
                        }
                        TextView close = a.tv("Fechar grade", 17, MainActivity.TXT, true);
                        close.setGravity(Gravity.CENTER);
                        a.pad(close, 24, 20, 24, 20);
                        a.focusable(close, MainActivity.CARD, 16);
                        close.setOnClickListener(new View.OnClickListener() {
                            public void onClick(View v) { a.closeOverlay(); }
                        });
                        page.addView(close, a.lpM(-1, -2, 0, 10, 0, 0));
                        ScrollView sv = new ScrollView(a);
                        sv.setBackgroundColor(MainActivity.BG);
                        sv.addView(page);
                        a.overlayKind = "epg";
                        a.showOverlay(sv);
                    }});
                }});
            }
        });
    }
    void addReminder(String channel, JSONObject prog) {
        try {
            JSONArray arr = new JSONArray(a.prefs.getString("epg_reminders", "[]"));
            JSONObject o = new JSONObject();
            o.put("channel", channel);
            o.put("title", prog.optString("title"));
            o.put("start", prog.optLong("start"));
            arr.put(o);
            a.prefs.edit().putString("epg_reminders", arr.toString()).apply();
            toast("Lembrete criado: " + prog.optString("title")
                + " às " + fmtHour(prog.optLong("start")));
        } catch (Exception ignored) {}
    }
    void reminderTick() {
        try {
            JSONArray arr = new JSONArray(a.prefs.getString("epg_reminders", "[]"));
            if (arr.length() == 0) return;
            long now = System.currentTimeMillis();
            JSONArray kept = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                long start = o.optLong("start");
                if (start - now <= 2 * 60000 && start - now > -10 * 60000) {
                    String msg = "Começando: " + o.optString("title")
                        + " em " + o.optString("channel");
          toast(msg);
                    notifyUser("Lil Hub · TV ao vivo", msg);
                } else if (start > now) kept.put(o);
            }
            if (kept.length() != arr.length())
                a.prefs.edit().putString("epg_reminders", kept.toString()).apply();
        } catch (Exception ignored) {}
    }
    void notifyUser(String title, String text) {
        try {
            NotificationManager nm = (NotificationManager)
                a.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel("lilhub_epg",
                    "Lembretes de TV", NotificationManager.IMPORTANCE_DEFAULT);
                nm.createNotificationChannel(ch);
            }
            android.app.Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new android.app.Notification.Builder(a, "lilhub_epg")
                : new android.app.Notification.Builder(a);
            b.setSmallIcon(android.R.drawable.ic_dialog_info)
        .setContentTitle(title).setContentText(text)
                .setAutoCancel(true);
            nm.notify((int) (System.currentTimeMillis() % 100000), b.build());
        } catch (Exception ignored) {}
    }

    // ---------- telas de Ajustes ----------
    View action(String tag, String label, String value, String sub,
            View.OnClickListener click) {
        return a.settingsValueRow(tag, label, value, sub, click);
    }
    void addMusicRows(LinearLayout page) {
        final int[] sleeps = {0, 15, 30, 45, 60, 90};
        a.addSettingsRow(page, action("set_sleep", "Sleep timer", sleepLabel(),
            "Pausa a reprodução sozinho depois do tempo escolhido.",
            new View.OnClickListener() { public void onClick(View v) {
                int cur = a.prefs.getInt("sleep_minutes", 0);
                int next = sleeps[0];
                for (int i = 0; i < sleeps.length; i++)
                    if (sleeps[i] == cur) next = sleeps[(i + 1) % sleeps.length];
                setSleepMinutes(next);
                a.settingsFocusTag = "set_sleep"; a.showSettings();
            }}));
        final int[] fades = {0, 3, 6, 10};
        a.addSettingsRow(page, action("set_crossfade", "Crossfade entre músicas",
            a.prefs.getInt("crossfade_secs", 0) == 0 ? "Desligado"
                : a.prefs.getInt("crossfade_secs", 0) + " segundos",
            "Suaviza a troca de faixa baixando e subindo o volume.",
            new View.OnClickListener() { public void onClick(View v) {
                int cur = a.prefs.getInt("crossfade_secs", 0);
                int next = fades[0];
                for (int i = 0; i < fades.length; i++)
                    if (fades[i] == cur) next = fades[(i + 1) % fades.length];
                a.prefs.edit().putInt("crossfade_secs", next).apply();
                if (next == 0 && a.player != null) a.player.setVolume(1f);
                a.settingsFocusTag = "set_crossfade"; a.showSettings();
            }}));
        a.addSettingsRow(page, action("set_eq", "Equalizador", eqPresetName(),
            "Presets de som do aparelho (rock, pop, jazz…). OK troca.",
            new View.OnClickListener() { public void onClick(View v) {
                cycleEqPreset();
                a.settingsFocusTag = "set_eq"; a.showSettings();
            }}));
        final int[] basses = {0, 1, 2, 3, 4, 5};
        a.addSettingsRow(page, action("set_bass", "Reforço de graves",
            a.prefs.getInt("eq_bass", 0) == 0 ? "Desligado"
                : "Nível " + a.prefs.getInt("eq_bass", 0),
            "Bass boost do aparelho. OK aumenta, volta ao zero no fim.",
            new View.OnClickListener() { public void onClick(View v) {
                int cur = a.prefs.getInt("eq_bass", 0);
                int next = basses[(cur + 1) % basses.length];
                a.prefs.edit().putInt("eq_bass", next).apply();
                eqSession = -1; applyEqualizer();
                a.settingsFocusTag = "set_bass"; a.showSettings();
            }}));
    }
    void addTvRows(LinearLayout page) {
        long at = a.prefs.getLong("epg_cache_at", 0);
        a.addSettingsRow(page, action("set_epg_show", "Grade de programação (EPG)",
            at == 0 ? "Baixar e ver" : "Ver agora",
            at == 0 ? "Baixa a grade brasileira e mostra agora/a seguir de cada canal."
                : "Atualizada em " + new SimpleDateFormat("dd/MM HH:mm",
                    Locale.getDefault()).format(new java.util.Date(at))
                    + " · segurar num programa cria lembrete.",
            new View.OnClickListener() { public void onClick(View v) { showEpg(); } }));
        a.addSettingsRow(page, action("set_epg_refresh", "Atualizar grade agora",
            "Atualizar", "Baixa a grade de novo da fonte configurada abaixo.",
            new View.OnClickListener() { public void onClick(View v) { refreshEpg(true); } }));
        a.addSettingsRow(page, a.settingsRow("Fonte da grade (URL XMLTV)", "epg_url",
            false, "URL da grade XMLTV (.xml ou .xml.gz); vazio usa a brasileira padrão",
            "Padrão: grade brasileira pública. Troque se quiser outra fonte."));
        int reminders = 0;
        try { reminders = new JSONArray(
            a.prefs.getString("epg_reminders", "[]")).length(); }
        catch (Exception ignored) {}
        if (reminders > 0) {
            a.addSettingsRow(page, action("set_epg_reminders",
                "Lembretes de programa", reminders + " ativo(s)",
                "OK apaga todos os lembretes.",
                new View.OnClickListener() { public void onClick(View v) {
                    a.prefs.edit().remove("epg_reminders").apply();
                    toast("Lembretes apagados.");
                    a.settingsFocusTag = "set_epg_show"; a.showSettings();
                }}));
        }
    }
    void addCineRows(LinearLayout page) {
        a.addSettingsRow(page, action("set_movie_dl", "Baixar filme/série atual",
            "Baixar",
            "Baixa a fonte que está tocando para assistir offline. "
            + "Fontes streaming (HLS) não baixam; escolha outra em Fontes.",
            new View.OnClickListener() { public void onClick(View v) {
                downloadCurrentMovie();
            }}));
        a.addSettingsRow(page, action("set_movie_list", "Meus downloads de filmes",
            movieIndex().length() + " filme(s)",
            "Assistir e apagar downloads ficam em Ajustes → Backup e downloads.",
            new View.OnClickListener() { public void onClick(View v) {
                a.settingsCategory = 10; a.settingsDetailOpen = true;
                a.showSettings();
            }}));
    }
    void settingsPanel(LinearLayout page, int cat) {
        if (cat == 9) accountPanel(page);
        else backupPanel(page);
    }
    void accountPanel(LinearLayout page) {
        page.addView(a.tv("Sua conta", 30, MainActivity.TXT, true));
        boolean fbLogged = firebaseLogged();
        if (fbLogged) {
            page.addView(a.tv("Você está conectado como "
                + a.prefs.getString("fb_email", "") + ". Seus addons, "
                + "configurações, músicas curtidas, playlists, filmes salvos "
                + "e o ponto onde você parou ficam guardados na conta e "
                + "iguais no celular e no projetor.",
                15, MainActivity.MUT, false), a.lpM(-1, -2, 0, 8, 0, 22));
            a.addSettingsRow(page, action("set_fb_sync", "Atualizar agora",
                "Atualizar", "Deixa tudo igual nos seus aparelhos.",
                new View.OnClickListener() { public void onClick(View v) {
                    firebaseSyncNow(true);
                }}));
            a.addSettingsRow(page, a.toggleRow("set_fb_auto",
                "Atualizar sozinho ao abrir", "fb_sync_auto",
                "Toda vez que abrir o app, suas coisas ficam em dia.", true));
            a.addSettingsRow(page, a.toggleRow("set_music_live",
                "Música sincronizada entre aparelhos", "sync_music_live",
                "Mesma música e mesmo minuto no celular, projetor e PC, em tempo real.", true));
            a.addSettingsRow(page, action("set_fb_logout", "Sair da conta",
                "Sair", "Guarda tudo na conta e tira deste aparelho. "
                    + "Ao entrar de novo, volta tudo.",
                new View.OnClickListener() { public void onClick(View v) {
                    firebaseLogout(true, new Runnable() { public void run() {
                        a.settingsFocusTag = "set_fb_login"; a.showSettings();
                    }});
                }}));
            return;
        }
        page.addView(a.tv(guestActive()
            ? "Você está como convidado neste aparelho. Suas coisas "
                + "ficam só aqui: faça login pra sincronizar entre "
                + "celular e projetor e não perder ao trocar de "
                + "aparelho. Ao entrar, tudo que você já tem se "
                + "junta à conta."
            : "Faça login para suas coisas ficarem iguais "
                + "no celular e no projetor.",
            15, MainActivity.MUT, false), a.lpM(-1, -2, 0, 8, 0, 22));
        a.addSettingsRow(page, action("set_fb_login", "Entrar",
            "Entrar", "Já tem conta? Entre com e-mail e senha.",
            new View.OnClickListener() { public void onClick(View v) {
                showLoginModal(false);
            }}));
        a.addSettingsRow(page, action("set_fb_register", "Criar conta",
            "Criar", "Primeira vez? Crie sua conta com e-mail e senha.",
            new View.OnClickListener() { public void onClick(View v) {
                showLoginModal(true);
            }}));
        if (guestActive()) {
            a.addSettingsRow(page, action("set_guest_exit",
                "Sair do convidado", "Sair",
                "Volta pra tela de entrar. Suas coisas ficam neste "
                    + "aparelho e voltam se entrar como convidado "
                    + "de novo.",
                new View.OnClickListener() { public void onClick(View v) {
                    exitGuest();
                }}));
        }
    }
    void backupPanel(LinearLayout page) {
        page.addView(a.tv("Backup e downloads", 30, MainActivity.TXT, true));
        page.addView(a.tv("Exporte tudo para um arquivo, importe em outro aparelho "
            + "e gerencie filmes baixados.",
            15, MainActivity.MUT, false), a.lpM(-1, -2, 0, 8, 0, 22));
        a.addSettingsRow(page, action("set_backup_export", "Exportar backup",
            "Exportar", "Configurações, addons, perfis, curtidas, playlists e continuar.",
            new View.OnClickListener() { public void onClick(View v) { exportBackup(); } }));
        a.addSettingsRow(page, a.toggleRow("set_backup_secrets",
            "Incluir tokens no backup", "backup_include_secrets",
            "Real-Debrid, Jellyfin, Plex e links de addon. Arquivo vira segredo: "
            + "guarde com cuidado. Na conta do Lil Hub esses tokens "
            + "também sincronizam entre seus aparelhos.", false));
        a.addSettingsRow(page, action("set_backup_import", "Importar backup",
            "Importar", "Substitui os dados pelos do arquivo (conta/pareamento ficam).",
            new View.OnClickListener() { public void onClick(View v) { importBackup(); } }));
        page.addView(a.tv("Músicas baixadas", 24, MainActivity.TXT, true),
            a.lpM(-1, -2, 0, 18, 0, 14));
        JSONArray songs = a.musicDownloadIndex();
        if (songs.length() == 0) {
            a.addSettingsRow(page, a.settingsInfo("Nenhuma música baixada",
                "Segure numa música e escolha Baixar para ouvir offline."));
        }
        for (int i = 0; i < songs.length(); i++) {
            final JSONObject o = songs.optJSONObject(i);
            if (o == null) continue;
            String st = o.optString("state", "done");
            String sub = st.equals("downloading")
                ? "Baixando… " + o.optInt("pct") + "%"
                : st.equals("failed") ? "Falhou · segurar apaga"
                : fmtSize(o.optLong("size")) + " · OK toca offline · segurar apaga";
            a.addSettingsRow(page, action("set_song_dl_" + i,
                o.optString("title"), "Tocar", sub,
                new View.OnClickListener() { public void onClick(View v) {
                    a.playDownloadedSong(o);
                }}));
            View srow = page.getChildAt(page.getChildCount() - 1);
            srow.setOnLongClickListener(new View.OnLongClickListener() {
                public boolean onLongClick(View v) {
                    a.removeDownload(MainActivity.Song.fromJson(o));
                    a.showSettings(); return true;
                }
            });
        }
        page.addView(a.tv("Filmes baixados", 24, MainActivity.TXT, true),
            a.lpM(-1, -2, 0, 18, 0, 14));
        JSONArray idx = movieIndex();
        if (idx.length() == 0) {
            a.addSettingsRow(page, a.settingsInfo("Nenhum filme baixado",
                "Abra um filme, comece a assistir e baixe em Ajustes → Lil Cine "
                + "→ Baixar filme/série atual."));
        }
        for (int i = 0; i < idx.length(); i++) {
            final JSONObject o = idx.optJSONObject(i);
            if (o == null) continue;
            final int fIdx = i;
            String mst = o.optString("state", "done");
            String msub = mst.equals("downloading")
                ? "Baixando… " + o.optInt("pct") + "%"
                : mst.equals("failed") ? "Falhou · segurar apaga"
                : fmtSize(o.optLong("size")) + " · OK assiste offline · segurar apaga";
            a.addSettingsRow(page, action("set_movie_" + i, o.optString("title"),
                "Assistir", msub,
                new View.OnClickListener() { public void onClick(View v) {
                    playDownloaded(o);
                }}));
            View row = page.getChildAt(page.getChildCount() - 1);
            row.setOnLongClickListener(new View.OnLongClickListener() {
                public boolean onLongClick(View v) {
                    try {
                        new File(movieDir(), o.optString("file")).delete();
                        JSONArray cur = movieIndex();
                        JSONArray kept = new JSONArray();
                        for (int j = 0; j < cur.length(); j++)
                            if (j != fIdx) kept.put(cur.opt(j));
                        saveMovieIndex(kept);
                        toast("Download apagado.");
                        a.showSettings();
                    } catch (Exception ignored) {}
                    return true;
                }
            });
        }
        page.addView(a.tv("Assinatura do app", 24, MainActivity.TXT, true),
            a.lpM(-1, -2, 0, 18, 0, 14));
        a.addSettingsRow(page, a.settingsInfo("Assinatura própria preparada",
            "Hoje o app ainda usa a assinatura pública antiga para atualizar por "
            + "cima sem perder dados. Trocar para uma chave própria é mais seguro, "
            + "mas exige desinstalar e reinstalar uma vez (exporte o backup antes). "
            + "O passo a passo e os scripts estão em tools/signing no projeto; "
            + "a troca só acontece quando você confirmar."));
    }
}
