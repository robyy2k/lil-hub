package com.lilgoat.jammifytv;

import android.app.AlertDialog;
import android.app.Dialog;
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
import android.database.Cursor;
import android.provider.OpenableColumns;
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
    long lastReminderCheck = 0;
    volatile boolean fbSyncing = false;
    // Fila/coalescencia do sync: pedido durante um sync em
    // andamento nao e mais descartado (logout inclusive) --
    // vira UMA rodada seguinte com todos os callbacks.
    static class SyncReq {
        boolean announce, localWins;
        long gen; String uid = "";
        final java.util.List<Runnable> onOk = new ArrayList<>();
        final java.util.List<Runnable> onFail = new ArrayList<>();
    }
    SyncReq fbSyncPending;
    long lastSessionToastAt = 0;
    static class DownloadPaused extends Exception {}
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
    // Isolamento por identidade: toda troca de conta/convidado
    // sobe a geracao; resposta assincrona (sync, Connect,
    // token, login) capturada antes da troca e descartada em
    // vez de aplicar dado da identidade anterior na nova.
    volatile long accountGeneration = 0;
    volatile int loginAttempt = 0;
    List<Bloco4Core.Prog> epgProgrammes; // cache em memoria
    Map<String, String> epgChannelNames;
    volatile Bloco4Core.EpgIndex epgIndex;
    // 0 desconhecido, 1 pronta, 2 indisponivel (fallback
    // honesto em vez de grade vazia esperando pra sempre).
    volatile int epgState = 0;
    final List<Runnable> epgWaiters = new ArrayList<>();
    // Timelines do Pluto (quando a fonte traz), por id do canal.
    final Map<String, List<Bloco4Core.Prog>> epgPluto =
        new java.util.concurrent.ConcurrentHashMap<>();
    volatile boolean epgLoading = false;

    // Criptografia de ponta a ponta (etapas 3A/3B): DEK
    // local, Seguranca da nuvem, aprovacao por QR e
    // embrulhos em security/e2e_keys (escrita v3 desligada).
    final E2eHub e2e;

    HubFeatures(MainActivity a) {
        this.a = a;
        this.e2e = new E2eHub(this);
    }

    void init() {
        // Conta agora e so Firebase: servidor proprio e pareamento
        // local sairam da interface e nao sobem mais em segundo plano.
        reconcileIdentityOnInit();
        // Exclusao parcial de antes do reinicio: sync continua
        // travado (upload ressuscitaria a parte apagada) ate
        // terminar de apagar em Ajustes > Conta.
        if (a.prefs.getBoolean("acct_delete_partial", false)
                && firebaseLogged())
            deletingAccount = true;
        reconcileDownloads();
        migrateLegacyMusicControls();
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
        accountGeneration++;
        stopCastState();
        e2e.cancelApproval(false);
        serverOn = false;
        try { if (server != null) server.close(); } catch (Exception ignored) {}
        try { if (equalizer != null) equalizer.release(); } catch (Exception ignored) {}
        try { if (bassBoost != null) bassBoost.release(); } catch (Exception ignored) {}
    }
    // ---------- isolamento por identidade ----------
    // Dados ativos nas preferencias tem um dono registrado
    // (acct_owner: uid:<uid> ou guest:<id>). Ao trocar, o dono
    // anterior e guardado no cofre dele (arquivo de prefs
    // separado, nome em hash) e o novo dono entra com o cofre
    // dele -- ou zerado, se nunca esteve neste aparelho.
    // Convidado nao herda a conta anterior, outra conta nao
    // herda nada da anterior, e a nuvem de ninguem e apagada:
    // logout continua guardando na conta antes de sair.
    // Excecao unica: convidado que faz o primeiro login leva
    // os dados dele pra conta (e o cofre do convidado some,
    // pra um convidado futuro comecar zerado).
    String currentOwner() {
        String o = a.prefs.getString("acct_owner", "");
        if (!o.isEmpty()) return o;
        return AccountScope.ownerFor(
            a.prefs.getString("fb_uid", ""),
            a.prefs.getString("guest_id", ""), guestActive());
    }
    String currentUid() {
        return a.prefs.getString("fb_uid", "");
    }
    boolean stillCurrent(long gen, String uid) {
        return AccountScope.stillCurrent(gen, accountGeneration,
            uid, currentUid());
    }
    // ---------- guard infantil de acoes sensiveis ----------
    // Backup (exportar/importar), conta (entrar/trocar/sair/
    // convidado) e fontes sensiveis nao sao acao de crianca:
    // no perfil infantil passam pelo PIN (kidsExitGuard) na
    // ENTRADA da funcao, valha o chamador que for (Ajustes,
    // banner, UpdateChecker, intent). PIN certo abre janela
    // curta pra fluxo nao pedir de novo a cada tela (login
    // que erra a senha, importar depois do seletor).
    volatile long kidsSensitiveUntil = 0;
    void guardSensitive(final Runnable action) {
        if (!a.kidsActive()
                || System.currentTimeMillis()
                    < kidsSensitiveUntil) {
            action.run();
            return;
        }
        a.kidsExitGuard(new Runnable() { public void run() {
            kidsSensitiveUntil =
                System.currentTimeMillis() + 2 * 60 * 1000L;
            action.run();
        }});
    }
    // Cast pendente/DLNA nao atravessa troca de conta,
    // perfil ou destroy: comando Connect aguardando ack,
    // item pendente, proxy local e a TV externa param.
    // O Stop na TV e melhor-esforco em thread propria
    // (destroy nao espera rede).
    void stopCastState() {
        castCommandId = ""; castTargetName = "";
        castProfile = ""; castSentAt = 0;
        castPendingItem = null;
        castPendingSeason = 1; castPendingEpisode = 1;
        castPendingPos = 0; castPendingPlaying = true;
        final LanCast.Device dev = lanDevice;
        lanDevice = null; lanMedia = null;
        lanPlaying = false;
        try { lanProxy.stop(); } catch (Exception ignored) {}
        if (dev != null) {
            Thread t = new Thread(new Runnable() {
                public void run() {
                    try { LanCast.stop(dev); }
                    catch (Exception ignored) {}
                }
            }, "lilhub-lancast-stop");
            t.setDaemon(true);
            t.start();
        }
    }
    // Cache de canais de TV em disco (cacheDir/tvchannels)
    // carrega URL/headers de addon da identidade: limpa na
    // troca de conta/perfil, nao so o cache em memoria.
    void clearTvDiskCache() {
        try {
            File dir = new File(a.getCacheDir(), "tvchannels");
            File[] fs = dir.listFiles();
            if (fs != null) for (File f : fs) f.delete();
        } catch (Exception ignored) {}
    }
    // Headers que podem ir pro cache de TV em disco: so os
    // nao sensiveis (Referer/Origin/UA/Accept). Cookie,
    // Authorization e X-* de sessao ficam so em memoria --
    // quem grava o cache (tvCacheSave) filtra por aqui e
    // quem le descarta sensivel de cache antigo.
    static Map<String, String> tvCacheHeaders(
            Map<String, String> headers) {
        if (headers == null || headers.isEmpty()) return null;
        Map<String, String> out = null;
        for (Map.Entry<String, String> e : headers.entrySet()) {
            if (e.getKey() == null || e.getValue() == null)
                continue;
            String k = e.getKey().trim()
                .toLowerCase(Locale.ROOT);
            if (!k.equals("referer") && !k.equals("referrer")
                    && !k.equals("origin")
                    && !k.equals("user-agent")
                    && !k.equals("accept")
                    && !k.equals("accept-language"))
                continue;
            if (out == null) out = new HashMap<>();
            out.put(e.getKey(), e.getValue());
        }
        return out;
    }
    // Contrato com a frente da interface: chamar quando a
    // troca de conta foi confirmada. Para listeners/timers/
    // polls/heartbeat da identidade anterior, pausa o audio
    // local e limpa a memoria; a transicao de dados em si
    // acontece em transitionToOwner (login/convidado/logout).
    public void onAccountSwitching() {
        accountGeneration++;
        loginAttempt++;
        googleAuthCancel = true;
        syncPendingAt = 0;
        syncDeferredBg = false;
        synchronized (this) { fbSyncPending = null; }
        cancelQrLogin();
        // Aprovacao de chave da conta anterior nao atravessa.
        e2e.cancelApproval(true);
        kidsSensitiveUntil = 0;
        stopCastState();
        clearTvDiskCache();
        stopConnectState();
        lastKnownLists.clear();
        epgProgrammes = null; epgChannelNames = null; epgIndex = null;
        epgState = 0; epgPluto.clear();
        keyAtCache = null;
        a.ui.post(new Runnable() { public void run() {
            a.musicWantPlay = false;
            try {
                if (a.player != null) a.player.pause();
            } catch (Exception ignored) {}
            a.queue.clear(); a.qIndex = -1;
            a.setNowKind(""); a.nowItem = null;
            a.loadedSongId = "";
            a.setMusicResume(0, "");
            a.likedIdCache = null;
            a.tvAll = null;
            try { a.clearAccountCaches(); }
            catch (Exception ignored) {}
            a.refreshPlayerBar();
        }});
    }
    // Para o Connect sem apagar a nuvem: snapshot/presenca/
    // fila otimista da identidade anterior nao atravessam.
    // O heartbeat para porque connectOn() cai (sem sessao ou
    // convidado) e as tarefas em voo conferem a geracao.
    void stopConnectState() {
        msSnapshot = null; msQueueSnapshot = null;
        msSnapshotAt = 0; msPolledOnce = false;
        msRemoteV3 = false; msRemoteUnreadable = false;
        msLeader = ""; msMyCommandId = "";
        msMySessionUpdatedAt = 0; msFollowerLabel = "";
        msPendingSession = null; msPendingQueueEntry = null;
        msPendingTransfer = false;
        msGateProceed = null; msGateExtra = null;
        msAfterPoll = null;
        msPushAgain = false; msPushAgainSession = null;
        msPushAgainQueue = null; msPushAgainPresence = false;
        msPushAgainCommand = null;
        msPrevSongId = null; msPrevQueueSig = null;
        msPublishedQueueSig = "";
        msFirstApply = true; msProfileSeen = "";
        msLastPresenceAt = 0; msLastPublishAt = 0;
        msLastPollAt = 0; msDialogOpen = false;
        msGateProfile = ""; msAfterPollProfile = "";
        msAdoptSig = ""; msCommandRetried = "";
        if (msDialog != null) {
            android.app.Dialog d = msDialog; msDialog = null;
            a.ui.post(new Runnable() { public void run() {
                try { d.dismiss(); } catch (Exception ignored) {}
            }});
        }
        msSeenCommandIds.clear();
        msAckedCommandId = "";
        clearOptimistic();
        msVolume.reset(); msVolumeTargetDevice = "";
        msVolumeSendScheduled = false;
    }
    // Fail-closed: devolve false se nao gravou de verdade
    // (excecao ou commit recusado). Sem clear() antes: se a
    // gravacao falhar, o cofre anterior continua inteiro.
    boolean vaultSave(String owner) {
        String name = AccountScope.vaultName(owner);
        if (name.isEmpty()) return false;
        try {
            JSONObject data = new JSONObject();
            for (Map.Entry<String, ?> e
                    : a.prefs.getAll().entrySet()) {
                String k = e.getKey();
                if (!AccountScope.isIdentityKey(k)) continue;
                Object v = e.getValue();
                JSONObject item = new JSONObject();
                if (v instanceof String) {
                    item.put("t", "s"); item.put("v", (String) v);
                } else if (v instanceof Boolean) {
                    item.put("t", "b");
                    item.put("v", ((Boolean) v).booleanValue());
                } else if (v instanceof Integer) {
                    item.put("t", "i");
                    item.put("v", ((Integer) v).intValue());
                } else if (v instanceof Long) {
                    item.put("t", "l");
                    item.put("v", ((Long) v).longValue());
                } else if (v instanceof Float) {
                    item.put("t", "f");
                    item.put("v", ((Float) v).doubleValue());
                } else if (v instanceof Set) {
                    item.put("t", "set");
                    JSONArray arr = new JSONArray();
                    for (Object x : (Set<?>) v)
                        arr.put(String.valueOf(x));
                    item.put("v", arr);
                } else continue;
                data.put(k, item);
            }
            String raw = data.toString();
            SharedPreferences vault =
                a.getSharedPreferences(name, Context.MODE_PRIVATE);
            boolean ok = vault.edit()
                .putString("data", raw)
                .putLong("saved_at", System.currentTimeMillis())
                .commit();
            // Confere a leitura: commit "ok" sem o dado no
            // arquivo nao conta como guardado.
            return ok && raw.equals(
                vault.getString("data", ""));
        } catch (Exception e) {
            return false;
        }
    }
    void vaultClear(String owner) {
        String name = AccountScope.vaultName(owner);
        if (name.isEmpty()) return;
        try {
            a.getSharedPreferences(name, Context.MODE_PRIVATE)
                .edit().clear().commit();
        } catch (Exception ignored) {}
    }
    // Esvazia as preferencias ativas (fica so o que e do
    // aparelho, Tempo A inclusive) e restaura o cofre do novo
    // dono, se houver. Sem cofre = identidade zerada.
    // Fail-closed sem vazar identidade: o cofre e lido e
    // validado ANTES de tocar nas prefs; cofre ilegivel ou
    // commit recusado NAO mantem o dado anterior ativo sob
    // a nova identidade (sync subiria dado alheio na conta
    // nova) -- limpa a identidade e devolve false.
    boolean applyVault(String owner) {
        // 1) Parse/valida o cofre sem tocar em nada.
        JSONObject data = null;
        String name = AccountScope.vaultName(owner);
        if (!name.isEmpty()) {
            try {
                String raw = a.getSharedPreferences(name,
                    Context.MODE_PRIVATE).getString("data", "");
                if (!raw.isEmpty()) {
                    if (raw.length() > 16 * 1024 * 1024)
                        throw new Exception("cofre grande demais");
                    data = new JSONObject(raw);
                }
            } catch (Exception e) {
                data = null; // ilegivel: entra zerado, nao vaza
            }
        }
        applyingRemote = true;
        try {
            SharedPreferences.Editor ed = a.prefs.edit();
            for (String k
                    : new ArrayList<>(a.prefs.getAll().keySet()))
                if (!AccountScope.isDeviceKeepKey(k)) ed.remove(k);
            if (data != null) {
                Iterator<String> keys = data.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    if (!AccountScope.isIdentityKey(k))
                        continue;
                    JSONObject item = data.optJSONObject(k);
                    if (item == null) continue;
                    String t = item.optString("t");
                    Object v = item.opt("v");
                    // Tipo confere com o declarado: cofre
                    // adulterado nao injeta tipo errado.
                    if ("s".equals(t) && v instanceof String)
                        ed.putString(k, (String) v);
                    else if ("b".equals(t)
                            && v instanceof Boolean)
                        ed.putBoolean(k,
                            ((Boolean) v).booleanValue());
                    else if ("i".equals(t)
                            && v instanceof Number)
                        ed.putInt(k, ((Number) v).intValue());
                    else if ("l".equals(t)
                            && v instanceof Number)
                        ed.putLong(k, ((Number) v).longValue());
                    else if ("f".equals(t)
                            && v instanceof Number)
                        ed.putFloat(k,
                            ((Number) v).floatValue());
                    else if ("set".equals(t)
                            && v instanceof JSONArray) {
                        JSONArray arr = (JSONArray) v;
                        Set<String> set = new HashSet<>();
                        for (int i = 0; i < arr.length(); i++) {
                            Object x = arr.opt(i);
                            if (x instanceof String)
                                set.add((String) x);
                        }
                        ed.putStringSet(k, set);
                    }
                }
            }
            ed.putString("acct_owner", owner);
            ed.putBoolean("guest_active",
                AccountScope.isGuestOwner(owner));
            boolean ok = ed.commit();
            if (!ok) {
                // Commit recusado: segunda tentativa so de
                // limpeza, pra identidade anterior nao ficar
                // ativa sob o novo dono de jeito nenhum.
                SharedPreferences.Editor wipe = a.prefs.edit();
                for (String k : new ArrayList<>(
                        a.prefs.getAll().keySet()))
                    if (!AccountScope.isDeviceKeepKey(k))
                        wipe.remove(k);
                wipe.putString("acct_owner", owner);
                wipe.putBoolean("guest_active",
                    AccountScope.isGuestOwner(owner));
                ok = wipe.commit();
                if (!ok) return false;
                // Limpou mas nao restaurou: falso honesto.
                keyAtCache = null;
                a.taste = new Taste(a.prefs);
                return false;
            }
            keyAtCache = null;
            a.taste = new Taste(a.prefs);
            return owner.equals(
                a.prefs.getString("acct_owner", ""));
        } catch (Exception e) {
            return false;
        } finally {
            applyingRemote = false;
            snapshotLists();
        }
    }
    boolean hasIdentityData() {
        for (String k : a.prefs.getAll().keySet())
            if (AccountScope.isIdentityKey(k)) return true;
        return false;
    }
    // Troca o dono dos dados ativos. mergeGuestData so vale
    // convidado -> conta (primeiro login leva os dados dele).
    // Fail-closed: se guardar o cofre antigo falhar, a troca
    // continua e limpa a tela ativa mesmo assim (dado da
    // identidade anterior nunca fica ativo/sincronizavel sob
    // a nova); o retorno false avisa quem chamou.
    boolean transitionToOwner(String newOwner,
            boolean mergeGuestData) {
        String old = currentOwner();
        if (old.equals(newOwner)) {
            return a.prefs.edit()
                .putString("acct_owner", newOwner).commit();
        }
        boolean guestMerge = mergeGuestData
            && AccountScope.isGuestOwner(old)
            && AccountScope.isAccountOwner(newOwner);
        if (guestMerge) {
            // Dados e audio continuam; so o Connect/sync da
            // identidade anterior param (convidado nem tinha).
            accountGeneration++;
            stopCastState();
            stopConnectState();
            syncPendingAt = 0; syncDeferredBg = false;
            synchronized (this) { fbSyncPending = null; }
            vaultClear(old);
            return a.prefs.edit()
                .putString("acct_owner", newOwner)
                .putBoolean("guest_active", false).commit();
        }
        onAccountSwitching();
        boolean saved = true;
        if (!old.isEmpty()) saved = vaultSave(old);
        else if (hasIdentityData())
            // Dono desconhecido com dado local (sessao apagada
            // por versao antiga): quarentena, nao entrega pra
            // proxima identidade nem apaga.
            saved = vaultSave("orphan:local");
        boolean applied = applyVault(newOwner);
        return saved && applied;
    }
    // Abertura: dono registrado x sessao atual precisam bater.
    // Divergencia e resto de versao sem isolamento: guarda o
    // dono antigo no cofre dele e entra com o dono da sessao.
    void reconcileIdentityOnInit() {
        try {
            String owner = a.prefs.getString("acct_owner", "");
            String uid = currentUid();
            if (owner.isEmpty()) {
                String inferred = currentOwner();
                if (!inferred.isEmpty())
                    a.prefs.edit()
                        .putString("acct_owner", inferred).apply();
                return;
            }
            if (AccountScope.isAccountOwner(owner)
                    && !owner.equals("uid:" + uid))
                transitionToOwner(uid.isEmpty() ? ""
                    : "uid:" + uid, false);
            else if (AccountScope.isGuestOwner(owner)
                    && !guestActive() && uid.isEmpty())
                transitionToOwner("", false);
            else if (AccountScope.isGuestOwner(owner)
                    && !uid.isEmpty())
                transitionToOwner("uid:" + uid, false);
        } catch (Exception ignored) {}
    }
    volatile boolean bgMusicOnly = false;
    void setBgMusicOnly(boolean on) { bgMusicOnly = on; }
    void tick() {
        try { musicSyncTick(); } catch (Exception ignored) {}
        try { sleepTick(); } catch (Exception ignored) {}
        // Sem fade legado aqui: o crossfade de verdade (dois
        // players, MainActivity) e o unico dono do volume
        // interno. O fade antigo de um player so brigava com
        // ele e deixava volume preso baixo (repeat/clipe/skip
        // na mesma faixa nunca restaurava).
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
        boolean bgMusic = (a.PHONE || Edition.SECURE_ONLY)
            && !a.activityResumed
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
        // Segundo plano so com musica: lembrete/grade nao sao
        // essenciais pro audio; Connect e sleep continuam.
        if (!bgMusicOnly && now - lastReminderCheck > 30000) {
            lastReminderCheck = now;
            try { reminderTick(); } catch (Exception ignored) {}
        }
    }

    // ---------- musica sincronizada: Connect v2 ----------
    // Antes (v1) todos os aparelhos TOCAVAM JUNTO na mesma
    // posicao. Agora e estilo Spotify Connect: uma sessao ativa
    // por (conta, perfil); quem toca e o activeDeviceId e publica
    // posicao a cada 8s + em mudancas; os outros aparelhos do
    // mesmo perfil adotam fila/faixa/posicao PAUSADOS, mostram
    // "Tocando em <aparelho>" e nunca tocam junto. Play local com
    // outro aparelho tocando pergunta onde ouvir; o botao de
    // aparelhos transfere nos dois sentidos. Outro perfil/conta
    // e independente; convidado, deslogado ou sync desligado e
    // tudo local, sem presenca nem dialogo.
    // Documento e o mesmo users/{uid}/state/music_now (regra: so
    // o dono), campos string now/queue; o v2 vive dentro das
    // strings (ConnectCore), sem path novo. Escrita e
    // read-modify-write sobre o ultimo snapshot lido, preservando
    // sessoes/filas de outros perfis; snapshot velho (>6s) busca
    // antes de escrever (presenca velha simplesmente pula).
    // Filme/TV/radio tocando aqui nunca e interrompido: sessao
    // que chega (inclusive transferencia pra ca) fica pendente,
    // com aviso na tela, e entra quando liberar.
    // A fila salva do pacote grande de sync tambem e por
    // perfil (queue_*_<profileId>, com queue_profile_id no
    // legado): fila do Perfil B nao sobrescreve a do A nem
    // no aparelho nem na conta. O perfil ATIVO e escolha do
    // aparelho: sync so adota o da conta num aparelho ainda
    // de fabrica, senao projetor no A e celular no B se
    // derrubavam a cada sincronizacao.
    String msDeviceId = "", msLeader = "";
    long msLastRemoteAt = 0, msLastPollAt = 0, msLastPublishAt = 0;
    long msApplyingUntil = 0, msSeq = 0;
    volatile boolean msPolling = false, msPublishing = false;
    String msPrevSongId = null, msPrevQueueSig = null;
    boolean msPrevWant = false;
    long msPrevPos = 0, msPrevPosAt = 0;
    String msPublishedQueueSig = "";
    boolean msFirstApply = true;
    // Snapshot v2 mais recente lido (ou escrito) deste documento.
    volatile ConnectCore.NowDoc msSnapshot;
    volatile ConnectCore.QueueDoc msQueueSnapshot;
    volatile long msSnapshotAt = 0;
    volatile boolean msPolledOnce = false;
    // music_now remoto esta em v3 (cifrado, lido ou nao):
    // enquanto a escrita v3 estiver desligada (padrao na
    // 3B), nenhuma escrita legivel pode passar por cima
    // dele. Campo v3 ilegivel (sem DEK/tag quebrada) trava
    // qualquer escrita do documento, mesmo com a trava
    // ligada: sobrescrever apagaria sessao/fila alheia.
    volatile boolean msRemoteV3 = false;
    volatile boolean msRemoteUnreadable = false;
    String msProfileSeen = "";
    String msMyCommandId = "";
    long msMySessionUpdatedAt = 0;
    String msFollowerLabel = "";
    long msLastPresenceAt = 0;
    // Geracao da sessao ja vista (claim/seq/updatedAt): publish
    // velho nao reverte faixa nova e geracao nova de outro
    // dono encerra a faixa antiga neste aparelho.
    long msSeenSessionAt = 0, msSeenSeq = 0, msSeenUpdatedAt = 0;
    boolean msWasOwner = false;
    // Transferencia aguardando o alvo confirmar (aviso de
    // falha/timeout em vez de silencio).
    String msHandoffTargetId = "", msHandoffTargetName = "";
    String msHandoffProfile = "";
    long msHandoffAt = 0;
    boolean msHandoffWasPlaying = false;
    int msBypass = 0; // play interno (transferencia/claim): sem gate
    boolean msDialogOpen = false;
    android.app.Dialog msDialog;
    String msGateProfile = "", msAfterPollProfile = "";
    long msPushStartedAt = 0;
    int msPushSeq = 0;
    String msAdoptSig = "";
    Runnable msGateProceed, msGateExtra;
    long msGateDeadline = 0;
    Runnable msAfterPoll;
    long msAfterPollDeadline = 0;
    boolean msClaimPublishQueued = false;
    ConnectCore.Session msPendingSession;
    ConnectCore.QueueEntry msPendingQueueEntry;
    boolean msPendingTransfer = false;
    // Coalescencia de escrita: pedido durante um PATCH em
    // andamento vira o proximo, com o estado mais novo.
    ConnectCore.Session msPushAgainSession;
    ConnectCore.QueueEntry msPushAgainQueue;
    boolean msPushAgain = false, msPushAgainPresence = false;
    ConnectCore.Command msPushAgainCommand;
    long msPushGen = -1, msPollGen = -1;
    // Backoff de rede do music_now/Connect: falha nao vira
    // rajada de poll/push nem mata servico/tela; sucesso zera.
    int msPollFail = 0, msPushFail = 0;
    long msNextPollAt = 0;
    boolean msAdoptGenOk = true;
    // Comando remoto: dedupe local + ack publicado na sessao.
    final java.util.Set<String> msSeenCommandIds =
        new java.util.LinkedHashSet<String>();
    String msAckedCommandId = "";
    String msCommandRetried = "";
    // Otimista do seguidor: estado ja mostrado na tela
    // esperando o ativo confirmar; snapshot anterior ao
    // comando nao reverte a tela (anti-snapshot).
    String msOptCommandId = "", msOptType = "", msOptSongId = "";
    String msOptProfile = "";
    long msOptUntil = 0, msOptCreatedAt = 0;
    // Fila otimista do arrastar (seguidor): snapshot anterior
    // ao comando nao reverte a ordem ja mostrada.
    String msOptQueueBaseSig = "", msOptQueueSig = "";
    long msOptQueueAt = 0;
    void noteOptimisticQueue(String baseSig, String optSig) {
        msOptQueueBaseSig = baseSig == null ? "" : baseSig;
        msOptQueueSig = optSig == null ? "" : optSig;
        msOptQueueAt = System.currentTimeMillis();
    }
    String remoteUpcomingIdsSig(ConnectCore.QueueEntry entry) {
        List<String> ids = new ArrayList<>();
        if (entry != null)
            for (int i = Math.max(0, entry.index);
                    i < entry.songs.size(); i++) {
                java.util.Map<String, Object> o =
                    ConnectCore.asMap(entry.songs.get(i));
                ids.add(o == null ? ""
                    : ConnectCore.asStr(o.get("id")));
            }
        return ConsolidacaoCore.idsSig(ids);
    }
    boolean holdOptimisticQueue(ConnectCore.QueueEntry entry) {
        if (msOptQueueSig.isEmpty() || entry == null)
            return false;
        int decision = ConsolidacaoCore.reconcileQueue(
            msOptQueueSig, msOptQueueBaseSig,
            remoteUpcomingIdsSig(entry), msOptQueueAt,
            System.currentTimeMillis(), 9000);
        if (decision == ConsolidacaoCore.QUEUE_HOLD_OPTIMISTIC)
            return true;
        msOptQueueSig = ""; msOptQueueBaseSig = "";
        return false;
    }
    boolean msOptPlaying = false;
    // Volume remoto: coalescedor puro (alvo absoluto, fila
    // de 1 slot com o ultimo nivel, reenvio ate confirmar).
    final ConnectCore.VolumeCoalescer msVolume =
        new ConnectCore.VolumeCoalescer();
    String msVolumeTargetDevice = "";
    boolean msVolumeSendScheduled = false;

    boolean musicLiveOn() {
        return firebaseLogged()
            && a.prefs.getBoolean("fb_sync_auto", true)
            && a.prefs.getBoolean("sync_music_live", true);
    }
    String connectProfileId() {
        if (a.taste != null) return nz(a.taste.profileId());
        return a.prefs.getString("taste_profile", "");
    }
    boolean connectOn() {
        if (deletingAccount) return false;
        String p = connectProfileId();
        return musicLiveOn() && !p.isEmpty()
            && !Taste.GUEST_ID.equals(p);
    }
    // A edicao Segura tem pacote proprio
    // (com.lilgoat.jammifytv.androidtv), entao da pra distinguir
    // da TV normal sem flag de build.
    String connectPlatform() {
        try {
            if (a.getPackageName().endsWith(".androidtv"))
                return "androidtv";
        } catch (Exception ignored) {}
        return a.PHONE ? "phone" : "tv";
    }
    // Nome real deste aparelho: nome dado no sistema
    // (ex.: "Galaxy A17", "TV da sala") quando existe;
    // senao fabricante + modelo. Nunca so "TV"/"Celular"
    // quando o aparelho sabe dizer quem ele e -- varias
    // TVs na lista nao podem virar a mesma linha.
    String connectDeviceModel() {
        String maker = Build.MANUFACTURER == null ? ""
            : Build.MANUFACTURER.trim();
        String model = Build.MODEL == null ? ""
            : Build.MODEL.trim();
        if (model.isEmpty()) return maker;
        if (maker.isEmpty()
                || model.toLowerCase(java.util.Locale.ROOT)
                    .startsWith(maker.toLowerCase(
                        java.util.Locale.ROOT)))
            return model;
        return maker + " " + model;
    }
    String connectDeviceRealName() {
        String system = "";
        try {
            system = Settings.Global.getString(
                a.getContentResolver(),
                Settings.Global.DEVICE_NAME);
        } catch (Exception ignored) {}
        system = system == null ? "" : system.trim()
            .replaceAll("\\s+", " ");
        String low = system.toLowerCase(java.util.Locale.ROOT);
        boolean generic = system.isEmpty()
            || low.equals("tv") || low.equals("android tv")
            || low.equals("celular") || low.equals("phone")
            || low.equals("projetor")
            || low.equals("unknown")
            || low.equals("android");
        if (!generic)
            return system.length() > 48
                ? system.substring(0, 48) : system;
        String model = connectDeviceModel();
        return model.isEmpty()
            ? ConnectCore.defaultDeviceName(connectPlatform())
            : model;
    }
    String connectDeviceNickname() {
        String nick = a.prefs.getString(
            "connect_device_nickname", "");
        nick = nick == null ? "" : nick.trim()
            .replaceAll("\\s+", " ");
        return nick.length() > 40 ? nick.substring(0, 40)
            : nick;
    }
    // Nome de exibicao publicado: apelido manda; sem
    // apelido, nome real. Modelo vai junto no subtitulo.
    String connectDeviceName() {
        String nick = connectDeviceNickname();
        return nick.isEmpty() ? connectDeviceRealName() : nick;
    }
    String connectPlatformLabel(String platform) {
        if ("phone".equals(platform)) return "Celular";
        if ("pc".equals(platform)) return "Computador";
        if ("androidtv".equals(platform)) return "Android TV";
        return "TV";
    }
    String connectDisplayName(String name, String model,
                              String nickname, String platform) {
        if (nickname != null && !nickname.trim().isEmpty())
            return nickname.trim();
        String n = name == null ? "" : name.trim();
        boolean generic = n.isEmpty() || n.equals("TV")
            || n.equals("Celular") || n.equals("PC")
            || n.equals("Computador")
            || n.equals("Android TV");
        if (!generic) return n;
        if (model != null && !model.trim().isEmpty())
            return model.trim();
        return ConnectCore.defaultDeviceName(platform);
    }
    String connectDeviceSubtitle(String display, String model,
                                 String platform, String status) {
        StringBuilder sb = new StringBuilder();
        if (model != null && !model.trim().isEmpty()
                && !display.toLowerCase(java.util.Locale.ROOT)
                    .contains(model.trim().toLowerCase(
                        java.util.Locale.ROOT)))
            sb.append(model.trim());
        String plat = connectPlatformLabel(platform);
        if (sb.length() > 0) sb.append(" · ");
        sb.append(plat);
        if (status != null && !status.isEmpty())
            sb.append(" · ").append(status);
        return sb.toString();
    }
    String connectSessionDisplay(ConnectCore.Session s) {
        if (s == null)
            return ConnectCore.defaultDeviceName("");
        return connectDisplayName(s.deviceName, s.deviceModel,
            s.deviceNickname, s.platform);
    }
    String connectDeviceDisplay(ConnectCore.Device d) {
        if (d == null) return "Aparelho";
        return connectDisplayName(d.deviceName, d.deviceModel,
            d.deviceNickname, d.platform);
    }
    // Duas TVs iguais (mesmo nome e modelo): desempata
    // com o final do codigo interno, so nessa linha.
    String connectUniqueDisplay(ConnectCore.Device d,
            java.util.List<ConnectCore.Device> all) {
        String display = connectDeviceDisplay(d);
        int same = 0;
        if (all != null) for (ConnectCore.Device o : all)
            if (connectDeviceDisplay(o).equals(display)
                    && nz(o.deviceModel).equals(
                        nz(d.deviceModel)))
                same++;
        if (same <= 1) return display;
        String id = nz(d.deviceId).replaceAll(
            "[^A-Za-z0-9]", "");
        String tail = id.length() > 4
            ? id.substring(id.length() - 4) : id;
        return display + " · código " + tail.toUpperCase(
            java.util.Locale.ROOT);
    }
    void connectEditNickname() {
        a.textInputDialog("Apelido deste aparelho",
            connectDeviceNickname(),
            new MainActivity.Cb<String>() {
            public void ok(String name) {
                String nick = name == null ? "" : name.trim()
                    .replaceAll("\\s+", " ");
                if (nick.length() > 40)
                    nick = nick.substring(0, 40);
                a.prefs.edit().putString(
                    "connect_device_nickname", nick).apply();
                a.toast(nick.isEmpty()
                    ? "Apelido removido. Vale o nome real: "
                        + connectDeviceRealName() + "."
                    : "Este aparelho agora aparece como "
                        + nick + ".");
                // Republica presenca/sessao com o nome novo
                // pros outros aparelhos verem na hora.
                if (connectOn())
                    connectPush(null, null, true);
                a.refreshPlayerBar();
            }
        });
    }
    String musicDeviceId() {
        if (!msDeviceId.isEmpty()) return msDeviceId;
        msDeviceId = a.prefs.getString("sync_device_id", "");
        if (msDeviceId.isEmpty()) {
            msDeviceId = connectPlatform() + "-"
                + Long.toHexString(new SecureRandom().nextLong());
            a.prefs.edit().putString("sync_device_id", msDeviceId).apply();
        }
        return msDeviceId;
    }
    // Igualdade estrita (uid, profileId): o documento e do
    // uid da sessao e a sessao/fila lidas sao so as do perfil
    // ativo NESTE aparelho. Outro perfil nao e enxergado,
    // adotado, sobrescrito nem comandado daqui.
    ConnectCore.Session connectSession() {
        ConnectCore.NowDoc doc = msSnapshot;
        if (doc == null) return null;
        String pid = connectProfileId();
        ConnectCore.Session s = doc.sessions.get(pid);
        return s != null && pid.equals(s.profileId) ? s : null;
    }
    ConnectCore.QueueEntry connectQueueEntry() {
        ConnectCore.QueueDoc doc = msQueueSnapshot;
        if (doc == null) return null;
        String pid = connectProfileId();
        ConnectCore.QueueEntry q = doc.byProfile.get(pid);
        return q != null && pid.equals(q.profileId) ? q : null;
    }
    boolean musicFollowerFresh() {
        return connectOn() && !connectLocalClaimFresh()
            && ConnectCore.isFollower(
            connectSession(), musicDeviceId(),
            System.currentTimeMillis(), connectProfileId());
    }
    String connectFollowerLabel() { return msFollowerLabel; }
    // Seguidor comandavel agora (sessao de outro aparelho do
    // mesmo perfil dentro do TTL ou com presenca online):
    // a tela inteira (icone, posicao, seek) segue a sessao
    // remota, mesmo pausada -- nao so quando o rotulo
    // "Tocando em ..." esta aceso.
    boolean connectLocalClaimFresh() {
        ConnectCore.Session s = connectSession();
        return msLeader.equals(musicDeviceId())
            && !msMyCommandId.isEmpty()
            && (s == null
                || msMySessionUpdatedAt >= s.sessionUpdatedAt);
    }
    boolean connectIsFollowerUi() {
        if (!connectOn() || connectLocalClaimFresh())
            return false;
        ConnectCore.NowDoc doc = msSnapshot;
        return ConnectCore.canCommand(connectSession(),
            doc == null ? null : doc.devices, musicDeviceId(),
            System.currentTimeMillis(), connectProfileId());
    }
    // Playing pra tela do seguidor: sessao remota, com o
    // otimista por cima ate o ack. null = nao e seguidor.
    Boolean connectFollowerPlaying() {
        if (!connectOn() || connectLocalClaimFresh())
            return null;
        ConnectCore.NowDoc doc = msSnapshot;
        // Otimista so vale pro perfil que enviou o comando:
        // trocar de perfil nao carrega o playing do outro.
        boolean optMine = !msOptCommandId.isEmpty()
            && connectProfileId().equals(msOptProfile);
        return ConnectCore.followerPlaying(connectSession(),
            doc == null ? null : doc.devices, musicDeviceId(),
            System.currentTimeMillis(),
            optMine, msOptPlaying, msOptUntil,
            connectProfileId());
    }
    // Rotulo de estado pro subtitulo do player: tocando ou
    // pausado no outro aparelho. "" = nao e seguidor.
    String connectFollowerStatusLabel() {
        Boolean playing = connectFollowerPlaying();
        if (playing == null) return "";
        ConnectCore.Session s = connectSession();
        String name = connectSessionDisplay(s);
        return (playing.booleanValue()
            ? "Tocando em " : "Pausado em ") + name;
    }
    String connectNewCommandId() {
        return musicDeviceId() + "-" + System.currentTimeMillis()
            + "-" + Long.toHexString(new SecureRandom().nextLong());
    }
    ConnectCore.Device connectMyDevice(long now) {
        return connectMyDevice(now, connectProfileId());
    }
    // Presenca carimbada com o perfil capturado no inicio da
    // escrita: trocar de perfil com o PATCH em voo nao
    // etiqueta este aparelho no perfil novo por engano.
    ConnectCore.Device connectMyDevice(long now, String profileId) {
        ConnectCore.Device d = new ConnectCore.Device();
        d.deviceId = musicDeviceId();
        d.deviceName = connectDeviceName();
        d.deviceModel = connectDeviceModel();
        d.deviceNickname = connectDeviceNickname();
        d.platform = connectPlatform();
        d.profileId = profileId == null ? "" : profileId;
        d.lastSeen = now;
        d.isPlaying = msLeader.equals(d.deviceId)
            && "music".equals(a.nowKind) && a.musicWantPlay;
        return d;
    }
    String musicQueueSig() {
        StringBuilder sb = new StringBuilder();
        sb.append(a.qIndex).append('|').append(a.shuffle)
            .append('|').append(a.repeat);
        // Titulo/artista/capa entram: metadado enriquecido
        // depois republica a fila, e a TV redesenha capa e
        // titulo "a seguir" sem esperar trocar de faixa.
        for (MainActivity.Song x : a.queue)
            sb.append('|').append(x.id).append('~')
                .append(nz(x.title)).append('~')
                .append(nz(x.artist)).append('~')
                .append(nz(x.image));
        return sb.toString();
    }
    ConnectCore.QueueEntry musicQueueEntry() {
        ConnectCore.QueueEntry q = new ConnectCore.QueueEntry();
        int from = Math.max(0, a.qIndex - 5);
        for (int i = from; i < a.queue.size() && q.songs.size() < 80; i++)
            q.songs.add(ConnectCore.parseJson(
                a.queue.get(i).toJson().toString()));
        q.index = a.qIndex - from;
        q.shuffle = a.shuffle; q.repeat = a.repeat;
        q.at = System.currentTimeMillis();
        q.device = musicDeviceId();
        q.profileId = connectProfileId();
        return q;
    }
    // Sessao local pronta pra publicar. claim=true nasce comando
    // novo (sessionUpdatedAt/commandId novos e este aparelho vira
    // o ativo na hora, antes mesmo do PATCH voltar); continuidade
    // mantem o comando do claim.
    ConnectCore.Session connectLocalSession(boolean released,
            boolean claim) {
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
        long now = System.currentTimeMillis();
        if (claim) {
            msMySessionUpdatedAt = now;
            msMyCommandId = connectNewCommandId();
            msLeader = musicDeviceId();
            msFollowerLabel = "";
        } else if (msMyCommandId.isEmpty()) {
            msMySessionUpdatedAt = now;
            msMyCommandId = connectNewCommandId();
        }
        ConnectCore.Session s = new ConnectCore.Session();
        s.profileId = connectProfileId();
        s.activeDeviceId = musicDeviceId();
        s.deviceName = connectDeviceName();
        s.deviceModel = connectDeviceModel();
        s.deviceNickname = connectDeviceNickname();
        s.platform = connectPlatform();
        s.song = cur == null ? null
            : ConnectCore.parseJson(cur.toJson().toString());
        s.posMs = pos; s.durMs = dur;
        s.playing = "music".equals(a.nowKind) && a.musicWantPlay;
        s.released = released;
        s.updatedAt = now;
        s.sessionUpdatedAt = msMySessionUpdatedAt;
        s.seq = ++msSeq;
        s.commandId = msMyCommandId;
        s.volume = localVolumeLevel();
        s.command = null; // ack abaixo limpa o pendente
        s.lastCommandId = msAckedCommandId;
        s.commandAckAt = msAckedCommandId.isEmpty() ? 0
            : System.currentTimeMillis();
        return s;
    }
    // Escrita read-modify-write do documento. presenceOnly so
    // atualiza meu aparelho em devices (sessao intocada); com
    // snapshot velho, busca antes -- se a busca falhar, presenca
    // pula a escrita e sessao escreve sobre o snapshot que tem.
    void connectPush(final ConnectCore.Session session,
            final ConnectCore.QueueEntry queueEntry,
            final boolean presenceOnly) {
        connectPush(session, queueEntry, presenceOnly, null);
    }
    void connectPush(final ConnectCore.Session session,
            final ConnectCore.QueueEntry queueEntry,
            final boolean presenceOnly,
            final ConnectCore.Command command) {
        if (!connectOn()) return;
        // Documento remoto em v3 e escrita v3 desligada (ou
        // campo v3 ilegivel): nao rebaixa pra legivel nem
        // apaga sessao alheia. A musica local segue tocando;
        // so o Connect espera.
        if (msRemoteUnreadable) return;
        if (msRemoteV3 && (!E2eCore.WRITE_V3_ENABLED
                || !e2e.hasDekStored())) return;
        // Escrita presa (rede morta na fila do pool) nao trava
        // o Connect pra sempre: passado o teto, libera e a
        // conclusao velha nao limpa a escrita nova (seq).
        if (msPublishing && System.currentTimeMillis()
                - msPushStartedAt > 20000)
            msPublishing = false;
        if (msPublishing) {
            msPushAgain = true;
            if (session != null) msPushAgainSession = session;
            if (queueEntry != null) msPushAgainQueue = queueEntry;
            if (command != null) {
                // Fila de 1 slot: o comando mais novo vence.
                // Volume descartado aqui e recuperado pelo
                // reenvio ate confirmar (alvo absoluto).
                if (msPushAgainCommand != null
                        && !msPushAgainCommand.commandId
                            .equals(command.commandId))
                    android.util.Log.i("LilHub",
                        "connect cmd coalescido tipo="
                            + msPushAgainCommand.type
                            + "->" + command.type);
                msPushAgainCommand = command;
            }
            msPushAgainPresence = presenceOnly
                && msPushAgainSession == null
                && msPushAgainCommand == null;
            return;
        }
        msPublishing = true;
        msPushStartedAt = System.currentTimeMillis();
        final int pushSeq = ++msPushSeq;
        final long gen = accountGeneration;
        msPushGen = gen;
        final String uid = currentUid();
        // Dono da escrita capturado agora: sessao/comando ja
        // carregam o profileId deles; presenca usa o mesmo.
        // Trocar de perfil com a escrita em voo escreve SO no
        // perfil de origem (merge preserva os outros).
        final String pushProfile = session != null
            ? session.profileId
            : command != null ? command.profileId
            : connectProfileId();
        msLastPresenceAt = System.currentTimeMillis();
        final String queueSig = queueEntry == null ? null
            : musicQueueSig();
        a.net.execute(new Runnable() { public void run() {
            boolean ok = false;
            try {
                String token = firebaseIdToken();
                if (!token.isEmpty() && stillCurrent(gen, uid)) {
                    String path = "users/" + a.enc(uid)
                        + "/state/music_now";
                    long now = System.currentTimeMillis();
                    boolean fetched = true;
                    // Le antes de escrever com snapshot de mais
                    // de 1s: a escrita e do documento inteiro,
                    // entao heartbeat/presenca sobre snapshot
                    // velho (antes ate 6s) apagava comando de
                    // volume recem-escrito pelo seguidor, que o
                    // merge nem chegava a ver. A janela que
                    // resta e so o GET->PATCH.
                    if (msSnapshot == null
                            || now - msSnapshotAt > 1000)
                        fetched = connectFetch(token, path, gen, uid);
                    // Escrita so sobre leitura fresca: snapshot
                    // velho ou busca que falhou nao sabe se o
                    // documento virou v3 no meio do caminho, e
                    // gravar legivel rebaixaria a nuvem. Pula e
                    // tenta de novo no proximo ciclo.
                    int decision = E2eCore.decideMusicWrite(
                        msRemoteV3, msRemoteUnreadable,
                        e2e.hasDekStored(),
                        E2eCore.WRITE_V3_ENABLED);
                    boolean mayWrite = fetched
                        && decision != E2eCore.WR_BLOCKED;
                    if (mayWrite && stillCurrent(gen, uid)) {
                        ConnectCore.NowDoc merged =
                            ConnectCore.mergeNow(msSnapshot, session,
                                connectMyDevice(now, pushProfile),
                                command, now);
                        String nowText =
                            ConnectCore.serializeNow(merged);
                        ConnectCore.QueueDoc mergedQueue = null;
                        String queueText = null;
                        if (queueEntry != null) {
                            // Fila velha (antes da proxima/
                            // crossfade) nao entra por cima da
                            // sessao nova: indice tem que apontar
                            // pra faixa da sessao mesclada.
                            ConnectCore.Session mergedSess = merged
                                .sessions.get(queueEntry.profileId);
                            List<String> qIds = new ArrayList<>();
                            for (Object o : queueEntry.songs) {
                                java.util.Map<String, Object> m =
                                    ConnectCore.asMap(o);
                                qIds.add(m == null ? ""
                                    : ConnectCore.asStr(
                                        m.get("id")));
                            }
                            String sessSongId = "";
                            if (mergedSess != null) {
                                java.util.Map<String, Object> sm =
                                    ConnectCore.asMap(
                                        mergedSess.song);
                                if (sm != null) sessSongId =
                                    ConnectCore.asStr(sm.get("id"));
                            }
                            boolean queueOk = mergedSess == null
                                || ConsolidacaoCore
                                    .queueMatchesSession(qIds,
                                        queueEntry.index,
                                        sessSongId);
                            mergedQueue = queueOk
                                ? ConnectCore.mergeQueue(
                                    msQueueSnapshot, queueEntry)
                                : msQueueSnapshot;
                            queueText = ConnectCore
                                .serializeQueue(mergedQueue);
                        } else if (decision == E2eCore.WR_V3) {
                            // Escrita v3 sela a fila conhecida
                            // junto: queue legivel orfa nao fica
                            // no documento protegido.
                            mergedQueue = msQueueSnapshot != null
                                ? msQueueSnapshot
                                : new ConnectCore.QueueDoc();
                            queueText = ConnectCore
                                .serializeQueue(mergedQueue);
                        }
                        if (decision == E2eCore.WR_V3) {
                            // Aborta antes do PATCH se embrulho
                            // nao sincronizou, DEK nao abre ou
                            // envelope estoura o teto: local e
                            // nuvem ficam como estavam.
                            if (!e2e.ensureWrapsSyncedForWrite())
                                throw new Exception("embrulhos");
                            byte[] dek = e2e.loadDek();
                            try {
                                nowText = E2eCore
                                    .sealMusicForCloud(nowText,
                                        E2eCore.SCOPE_NOW, uid,
                                        dek);
                                if (queueText != null)
                                    queueText = E2eCore
                                        .sealMusicForCloud(
                                            queueText,
                                            E2eCore.SCOPE_QUEUE,
                                            uid, dek);
                            } finally {
                                BackupCryptoCore.wipe(dek);
                            }
                            if (nowText == null
                                    || (mergedQueue != null
                                        && queueText == null)
                                    || nowText.length()
                                        + (queueText == null ? 0
                                            : queueText.length())
                                        > E2eCore
                                            .MAX_MUSIC_DOC_CHARS)
                                throw new Exception("envelope");
                        }
                        JSONObject fields = new JSONObject();
                        fields.put("now", fsString(nowText));
                        String mask = "?updateMask.fieldPaths=now";
                        if (queueText != null) {
                            fields.put("queue",
                                fsString(queueText));
                            mask += "&updateMask.fieldPaths=queue";
                        }
                        JSONObject doc = new JSONObject();
                        doc.put("fields", fields);
                        Resp r = http(firestoreDocUrl(path) + mask,
                            "PATCH", doc.toString(),
                            "application/json", bearer(token));
                        ok = r.code == 200;
                        if (ok && stillCurrent(gen, uid)) {
                            msSnapshot = merged;
                            msSnapshotAt =
                                System.currentTimeMillis();
                            if (mergedQueue != null)
                                msQueueSnapshot = mergedQueue;
                            msRemoteV3 =
                                decision == E2eCore.WR_V3;
                            msRemoteUnreadable = false;
                        }
                    }
                }
            } catch (Exception ignored) {}
            if (msPushSeq == pushSeq) msPublishing = false;
            if (!stillCurrent(gen, uid)) return;
            if (ok) msPushFail = 0;
            if (!ok && command != null
                    && !command.commandId.equals(msCommandRetried)) {
                msCommandRetried = command.commandId;
                final ConnectCore.Command retry = command;
                a.ui.postDelayed(new Runnable() {
                    public void run() {
                        connectPush(null, null, false, retry);
                    }}, AndroidBlocksCore.backoffMs(
                        msPushFail++, 1200, 20000));
            }
            if (!ok && session != null
                    && !msHandoffTargetId.isEmpty()
                    && msHandoffTargetId.equals(
                        session.activeDeviceId)) {
                // Escrita da transferencia falhou: avisa ja,
                // sem esperar o timeout.
                final String hName = msHandoffTargetName;
                msHandoffTargetId = ""; msHandoffTargetName = "";
                a.ui.post(new Runnable() { public void run() {
                    a.toast("Não consegui passar a música para "
                        + hName + " agora. Tente de novo.");
                }});
            }
            if (ok && queueSig != null)
                msPublishedQueueSig = queueSig;
            if (!ok && session != null)
                // Republicar com backoff, sem rajada: o
                // heartbeat de 8s tenta de novo ja espacado.
                msLastPublishAt = System.currentTimeMillis()
                    - 8000 + AndroidBlocksCore.backoffMs(
                        msPushFail++, 1000, 15000);
            if (msPushAgain) {
                msPushAgain = false;
                final ConnectCore.Session s2 = msPushAgainSession;
                final ConnectCore.QueueEntry q2 = msPushAgainQueue;
                final boolean p2 = msPushAgainPresence;
                final ConnectCore.Command c2 = msPushAgainCommand;
                msPushAgainSession = null; msPushAgainQueue = null;
                msPushAgainPresence = false;
                msPushAgainCommand = null;
                a.ui.post(new Runnable() { public void run() {
                    connectPush(s2, q2, p2, c2);
                }});
            }
        }});
    }
    // GET do documento e atualiza o snapshot. false = nao deu
    // pra ler (rede/token); 404 e documento vazio, leitura ok.
    boolean connectFetch(String token, String path) {
        return connectFetch(token, path, accountGeneration,
            currentUid());
    }
    boolean connectFetch(String token, String path, long gen,
            String uid) {
        try {
            Resp r = http(firestoreDocUrl(path), "GET", null, null,
                bearer(token));
            if (!stillCurrent(gen, uid)) return false;
            if (r.code == 404) {
                msSnapshot = new ConnectCore.NowDoc();
                msQueueSnapshot = new ConnectCore.QueueDoc();
                msSnapshotAt = System.currentTimeMillis();
                msRemoteV3 = false;
                msRemoteUnreadable = false;
                return true;
            }
            if (r.code != 200) return false;
            JSONObject doc = new JSONObject(r.body);
            String ns = fsFieldString(doc, "now");
            String qs = fsFieldString(doc, "queue");
            // v3 (leitura; escrita atras da trava): now/queue
            // podem vir
            // como envelope cifrado. Abre com a DEK local;
            // sem DEK ou tag quebrada, falha limpa: snapshot
            // antigo nao e aplicado como novo, nada e escrito
            // por cima (msRemoteV3 trava o connectPush) e o
            // estado aparece em Seguranca da nuvem.
            boolean nowV3 = E2eCore.isEnvelope(ns);
            boolean queueV3 = E2eCore.isEnvelope(qs);
            if (nowV3 || queueV3) {
                boolean wasV3 = msRemoteV3;
                msRemoteV3 = true;
                msRemoteUnreadable = false;
                byte[] dek = e2e.loadDek();
                try {
                    if (nowV3) {
                        E2eCore.OpenResult open =
                            E2eCore.openMusic(ns,
                                E2eCore.SCOPE_NOW, uid, dek);
                        if (!open.ok()) {
                            msRemoteUnreadable = true;
                            e2e.setCloudState(open.status
                                == E2eCore.ST_NO_DEK
                                ? "no_dek" : open.status
                                == E2eCore.ST_UNSUPPORTED
                                ? "unsupported" : "bad");
                            if (!wasV3)
                                toast(E2eCore.messagePt(
                                    open.status));
                            return false;
                        }
                        ns = open.plain;
                    }
                    if (queueV3) {
                        E2eCore.OpenResult open =
                            E2eCore.openMusic(qs,
                                E2eCore.SCOPE_QUEUE, uid, dek);
                        // Fila ilegivel nao derruba a leitura do
                        // now, mas trava qualquer escrita do
                        // documento (msRemoteUnreadable): gravar
                        // por cima apagaria a fila protegida.
                        qs = open.ok() ? open.plain : "";
                        if (!open.ok()) {
                            msRemoteUnreadable = true;
                            e2e.setCloudState(open.status
                                == E2eCore.ST_NO_DEK
                                ? "no_dek" : "bad");
                        }
                    }
                } finally {
                    BackupCryptoCore.wipe(dek);
                }
            } else {
                msRemoteV3 = false;
                msRemoteUnreadable = false;
            }
            ConnectCore.NowDoc nowDoc = ConnectCore.parseNow(ns);
            msSnapshot = nowDoc;
            msQueueSnapshot = ConnectCore.parseQueue(qs,
                nowDoc.fromV1 ? nowDoc.v1Profile : "");
            msSnapshotAt = System.currentTimeMillis();
            return true;
        } catch (Exception e) {
            // Envelope detectado e leitura quebrou no meio:
            // conservador, escrita travada ate ler de novo.
            if (msRemoteV3) msRemoteUnreadable = true;
            return false;
        }
    }
    void musicPublish(final boolean released) {
        if (!connectOn() || !"music".equals(a.nowKind)
                || a.currentSong() == null) return;
        ConnectCore.Session remote = connectSession();
        long now = System.currentTimeMillis();
        boolean iAmActive = msLeader.equals(musicDeviceId())
            && !msMyCommandId.isEmpty();
        if (!released && !iAmActive) {
            // Seguidor nao rouba a sessao publicando mudanca
            // local (seek, shuffle, fila adotada): quem decide
            // trocar de aparelho e o gate ou o seletor, que
            // fazem claim explicito antes de chegar aqui.
            if (remote != null && !remote.released
                    && !remote.activeDeviceId.equals(musicDeviceId())
                    && msMySessionUpdatedAt
                        < remote.sessionUpdatedAt)
                return;
            if (!a.musicWantPlay) return;
        }
        boolean claim = !iAmActive;
        ConnectCore.Session session =
            connectLocalSession(released, claim);
        String sig = musicQueueSig();
        ConnectCore.QueueEntry entry =
            sig.equals(msPublishedQueueSig) ? null : musicQueueEntry();
        msLastPublishAt = now;
        connectPush(session, entry, false);
    }
    // Publica ja (proxima/crossfade/troca): seguidor nao fica
    // na faixa antiga ate o heartbeat. So o dono publica;
    // fila vai junto pra proxima ser a mesma nos dois lados.
    void musicPublishImmediate() {
        if (!connectOn() || !"music".equals(a.nowKind)
                || a.currentSong() == null) return;
        if (!msLeader.equals(musicDeviceId())) return;
        msLastPublishAt = 0;
        msPublishedQueueSig = "";
        musicPublish(false);
    }
    // Confirma/falha/timeout da transferencia: alvo publicou
    // depois da transferencia = confirmou; sessao voltou pra
    // outro/liberou = falhou; silencio alem do prazo = timeout.
    // Falha avisa e retoma aqui se estava tocando aqui.
    void checkHandoff(ConnectCore.Session s, long now) {
        if (msHandoffTargetId.isEmpty()) return;
        if (!msHandoffProfile.equals(connectProfileId())) {
            msHandoffTargetId = ""; return;
        }
        int state = ConsolidacaoCore.handoffState(
            msHandoffTargetId, msHandoffAt,
            s == null ? "" : s.activeDeviceId,
            s == null ? 0 : s.sessionUpdatedAt,
            s != null && s.released, now, 12000);
        if (state == ConsolidacaoCore.HANDOFF_WAITING) return;
        String name = msHandoffTargetName;
        boolean wasPlaying = msHandoffWasPlaying;
        msHandoffTargetId = ""; msHandoffTargetName = "";
        msHandoffWasPlaying = false;
        if (state == ConsolidacaoCore.HANDOFF_CONFIRMED) return;
        a.toast(state == ConsolidacaoCore.HANDOFF_TIMEOUT
            ? "Não consegui passar a música para " + name
                + " agora. Tente de novo."
            : "A música não passou para " + name
                + ". Ela continua aqui.");
        if (wasPlaying && "music".equals(a.nowKind)
                && a.currentSong() != null
                && (s == null || s.released
                    || s.activeDeviceId.equals(musicDeviceId()))) {
            msBypass++;
            try {
                a.musicWantPlay = true;
                if (a.player != null) a.player.play();
            } finally { msBypass--; }
            a.refreshPlayerBar();
        }
    }
    // Fechar o app libera a sessao sem pausar quem assumiu:
    // released=true mantem o resto; quem ja era o ativo continua
    // sendo, e sessao released nao bloqueia o gate de ninguem.
    void musicRelease() {
        if (msRemoteUnreadable) return;
        if (msRemoteV3 && (!E2eCore.WRITE_V3_ENABLED
                || !e2e.hasDekStored())) return;
        if (!connectOn() || !msLeader.equals(musicDeviceId())
                || !"music".equals(a.nowKind)
                || a.currentSong() == null) return;
        try {
            final ConnectCore.Session session =
                connectLocalSession(true, false);
            final long gen = accountGeneration;
            final String uid = currentUid();
            Thread t = new Thread(new Runnable() { public void run() {
                try {
                    String token = firebaseIdToken();
                    if (token.isEmpty() || !stillCurrent(gen, uid))
                        return;
                    String path = "users/" + a.enc(uid)
                        + "/state/music_now";
                    long now = System.currentTimeMillis();
                    boolean fetched = true;
                    if (msSnapshot == null
                            || now - msSnapshotAt
                                > ConnectCore.SNAPSHOT_STALE_MS)
                        fetched = connectFetch(token, path,
                            gen, uid);
                    if (!fetched || !stillCurrent(gen, uid))
                        return;
                    // Busca pode ter descoberto v3/ilegivel:
                    // nao rebaixa nem apaga o documento.
                    int decision = E2eCore.decideMusicWrite(
                        msRemoteV3, msRemoteUnreadable,
                        e2e.hasDekStored(),
                        E2eCore.WRITE_V3_ENABLED);
                    if (decision == E2eCore.WR_BLOCKED) return;
                    ConnectCore.Device me = connectMyDevice(now);
                    me.isPlaying = false;
                    // Sai de cena na hora: nao aparece online
                    // fantasma por 35s depois de fechar.
                    me.lastSeen = now - ConnectCore.ONLINE_MS - 1000;
                    ConnectCore.NowDoc merged = ConnectCore.mergeNow(
                        msSnapshot, session, me, now);
                    String nowText =
                        ConnectCore.serializeNow(merged);
                    String queueText = null;
                    if (decision == E2eCore.WR_V3) {
                        if (!e2e.ensureWrapsSyncedForWrite())
                            return;
                        ConnectCore.QueueDoc queueDoc =
                            msQueueSnapshot != null
                                ? msQueueSnapshot
                                : new ConnectCore.QueueDoc();
                        queueText = ConnectCore
                            .serializeQueue(queueDoc);
                        byte[] dek = e2e.loadDek();
                        try {
                            nowText = E2eCore.sealMusicForCloud(
                                nowText, E2eCore.SCOPE_NOW, uid,
                                dek);
                            queueText = E2eCore
                                .sealMusicForCloud(queueText,
                                    E2eCore.SCOPE_QUEUE, uid,
                                    dek);
                        } finally {
                            BackupCryptoCore.wipe(dek);
                        }
                        if (nowText == null || queueText == null
                                || nowText.length()
                                    + queueText.length()
                                    > E2eCore.MAX_MUSIC_DOC_CHARS)
                            return;
                    }
                    JSONObject fields = new JSONObject();
                    fields.put("now", fsString(nowText));
                    String mask = "?updateMask.fieldPaths=now";
                    if (queueText != null) {
                        fields.put("queue", fsString(queueText));
                        mask += "&updateMask.fieldPaths=queue";
                    }
                    JSONObject doc = new JSONObject();
                    doc.put("fields", fields);
                    Resp r = http(firestoreDocUrl(path) + mask,
                        "PATCH", doc.toString(),
                        "application/json", bearer(token));
                    if (r.code == 200 && stillCurrent(gen, uid)) {
                        msRemoteV3 =
                            decision == E2eCore.WR_V3;
                        msRemoteUnreadable = false;
                    }
                } catch (Exception ignored) {}
            }});
            t.start(); t.join(900);
        } catch (Exception ignored) {}
    }
    void musicPoll() {
        // Poll preso na fila nao congela a ressincronizacao:
        // passado o teto, um novo pode sair.
        if (msPolling && System.currentTimeMillis()
                - msLastPollAt > 15000)
            msPolling = false;
        if (msPolling || !connectOn()) return;
        msPolling = true;
        final long gen = accountGeneration;
        msPollGen = gen;
        final String uid = currentUid();
        msLastPollAt = System.currentTimeMillis();
        a.net.execute(new Runnable() { public void run() {
            boolean ok = false;
            try {
                String token = firebaseIdToken();
                if (!token.isEmpty() && stillCurrent(gen, uid)) {
                    ok = connectFetch(token, "users/" + a.enc(uid)
                        + "/state/music_now", gen, uid);
                }
            } catch (Exception ignored) {}
            if (msPollGen == gen) msPolling = false;
            if (!stillCurrent(gen, uid)) return;
            if (!ok) {
                msNextPollAt = System.currentTimeMillis()
                    + AndroidBlocksCore.backoffMs(msPollFail++,
                        2500, 30000);
                return;
            }
            msPollFail = 0; msNextPollAt = 0;
            msPolledOnce = true;
            a.ui.post(new Runnable() { public void run() {
                if (!stillCurrent(gen, uid)) return;
                applyRemoteMusic();
                connectResolveWaiting();
            }});
        }});
    }
    boolean musicVideoBusy() {
        return ("cine".equals(a.nowKind) || "tv".equals(a.nowKind)
                || "radio".equals(a.nowKind))
            && a.player != null && a.player.isPlaying();
    }
    // Troca de perfil com reproducao ativa: nada do perfil
    // antigo atravessa (lider, otimista, ack, fila de escrita,
    // gate esperando, dialogo aberto, volume). O snapshot do
    // documento fica (tem todos os perfis; a leitura e pelo
    // perfil novo), mas o gate espera uma consulta nova.
    // Quem era o ativo libera a sessao do perfil antigo antes
    // de sair, sem bloquear a tela.
    public void onProfileSwitching() {
        // Aprovacao de chave aberta nao atravessa troca de
        // perfil (perfil infantil exige PIN pra mexer na chave).
        e2e.cancelApproval(true);
        ConnectCore.Session release = null;
        try {
            if (connectOn() && msLeader.equals(musicDeviceId())
                    && "music".equals(a.nowKind)
                    && a.currentSong() != null)
                release = connectLocalSession(true, false);
        } catch (Exception ignored) {}
        resetConnectForProfile();
        msProfileSeen = "";
        // Depois do reset pra escrita liberada nao ser apagada
        // da fila de coalescencia; o perfil dela ja esta
        // capturado na sessao.
        if (release != null) connectPush(release, null, false);
    }
    void resetConnectForProfile() {
        stopCastState();
        clearTvDiskCache();
        kidsSensitiveUntil = 0;
        msPolledOnce = false;
        msLeader = ""; msMyCommandId = "";
        msMySessionUpdatedAt = 0; msFollowerLabel = "";
        msFirstApply = true; msLastPresenceAt = 0;
        msPendingSession = null; msPendingQueueEntry = null;
        msPendingTransfer = false;
        msGateProceed = null; msGateExtra = null;
        msGateProfile = "";
        msAfterPoll = null; msAfterPollProfile = "";
        msPushAgain = false; msPushAgainSession = null;
        msPushAgainQueue = null; msPushAgainPresence = false;
        msPushAgainCommand = null;
        msPrevSongId = null; msPrevQueueSig = null;
        msPublishedQueueSig = ""; msAdoptSig = "";
        msSeenCommandIds.clear(); msAckedCommandId = "";
        msSeenSessionAt = 0; msSeenSeq = 0; msSeenUpdatedAt = 0;
        msWasOwner = false; msHandoffTargetId = "";
        msHandoffTargetName = ""; msHandoffProfile = "";
        msHandoffAt = 0; msHandoffWasPlaying = false;
        msCommandRetried = ""; msClaimPublishQueued = false;
        clearOptimistic();
        msVolume.reset(); msVolumeTargetDevice = "";
        msVolumeSendScheduled = false;
        if (msDialog != null) {
            android.app.Dialog d = msDialog; msDialog = null;
            msDialogOpen = false;
            try { d.dismiss(); } catch (Exception ignored) {}
        }
        a.refreshPlayerBar();
    }
    void musicSyncTick() {
        if (!connectOn()) {
            if (!msFollowerLabel.isEmpty()) {
                msFollowerLabel = "";
                a.refreshPlayerBar();
            }
            // Gate esperando consulta nao fica preso se o sync
            // desligar no meio: toca local.
            if (msGateProceed != null || msAfterPoll != null)
                connectResolveWaiting();
            return;
        }
        long now = System.currentTimeMillis();
        // Troca de perfil: a sessao passa a ser a do novo perfil;
        // ate consultar, o gate espera o poll como na abertura.
        String profile = connectProfileId();
        if (!profile.equals(msProfileSeen)) {
            boolean first = msProfileSeen.isEmpty();
            msProfileSeen = profile;
            if (!first) resetConnectForProfile();
        }
        // Gate/seletor esperando a primeira consulta: estourou o
        // prazo, decide sem ela (claim local / lista do snapshot).
        if ((msGateProceed != null && now > msGateDeadline)
                || (msAfterPoll != null && now > msAfterPollDeadline))
            connectResolveWaiting();
        if (msPendingSession != null && !musicVideoBusy()
                && (msPendingTransfer || "music".equals(a.nowKind)
                    || a.nowKind.isEmpty())) {
            msPendingSession = null; msPendingQueueEntry = null;
            boolean wasTransfer = msPendingTransfer;
            msPendingTransfer = false;
            applyRemoteMusic();
            if (wasTransfer) a.toast(
                "A música passou pra este aparelho.");
        }
        // Poll mais curto quando comando precisa chegar ou
        // ack precisa voltar: ativo tocando (recebe volume/
        // play do seguidor) ou seguidor esperando confirmacao
        // do otimista. Ocioso segue 2,5s.
        if (!msHandoffTargetId.isEmpty())
            checkHandoff(connectSession(), now);
        boolean fastPoll = !msOptCommandId.isEmpty()
            || !msHandoffTargetId.isEmpty()
            || (msLeader.equals(musicDeviceId())
                && "music".equals(a.nowKind) && a.musicWantPlay);
        // Backoff de falha vale tambem no poll rapido: sem
        // isto, lider tocando batia no servidor a cada 1,2s
        // mesmo com a rede caindo sem parar.
        if (now - msLastPollAt >= (fastPoll ? 1200 : 2500)
                && now >= msNextPollAt)
            musicPoll();
        // Presenca: mesmo ocioso, pra ser alvo de transferencia.
        // Celular em segundo plano sem musica nao anuncia: o
        // aparelho sai do ar sozinho pelo TTL.
        boolean bgIdlePhone = a.PHONE && !a.activityResumed
            && !a.musicWantPlay;
        if (!bgIdlePhone && now - msLastPresenceAt >= 12000
                && now - msLastPublishAt >= 12000)
            connectPush(null, null, true);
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
        // So o ativo publica mudanca/heartbeat; seguidor fica
        // quieto (musicPublish tambem barra, aqui e pra nao
        // gastar escrita a toa).
        boolean iAmActive = msLeader.equals(musicDeviceId());
        if (!iAmActive) return;
        if ((changed || queueChanged) && now > msApplyingUntil) {
            musicPublish(false);
            return;
        }
        if (want && now - msLastPublishAt >= 8000)
            musicPublish(false);
    }
    JSONObject queueEntryJson(ConnectCore.QueueEntry q) {
        try {
            java.util.Map<String, Object> m =
                new java.util.LinkedHashMap<String, Object>();
            m.put("songs", new ArrayList<Object>(q.songs));
            m.put("index", Long.valueOf(q.index));
            m.put("shuffle", Boolean.valueOf(q.shuffle));
            m.put("repeat", Long.valueOf(q.repeat));
            return new JSONObject(ConnectCore.stringify(m));
        } catch (Exception e) { return null; }
    }
    boolean adoptRemoteQueue(ConnectCore.QueueEntry entry,
            MainActivity.Song song) {
        JSONObject queueJ = entry == null ? null
            : queueEntryJson(entry);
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
            if (a.kidsActive()) {
                // Remoto do mesmo perfil infantil nao injeta
                // faixa fora da faixa neste aparelho.
                if (!a.kidsSongAllowed(song)) return false;
                list = a.kidsSongFilter(list);
                if (list.isEmpty()) return false;
            }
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
    MainActivity.Song songFromSession(ConnectCore.Session s) {
        try {
            if (s == null || s.song == null) return null;
            MainActivity.Song song = MainActivity.Song.fromJson(
                new JSONObject(ConnectCore.stringify(s.song)));
            return song.id.isEmpty() ? null : song;
        } catch (Exception e) { return null; }
    }
    void connectSetFollowerLabel(String label) {
        if (!label.equals(msFollowerLabel)) {
            msFollowerLabel = label;
            a.refreshPlayerBar();
        }
    }
    // Aplica a sessao do MEU perfil vinda do snapshot. Seguidor
    // nunca toca junto: adota pausado. So toca aqui se a sessao
    // disser que o ativo sou eu com comando novo (transferencia
    // pra ca) -- e mesmo assim nao por cima de filme/TV/radio.
    // Ativo trocou de faixa (outra musica, publicada depois
    // do meu comando): o otimista nao segura a tela na faixa
    // antiga -- tempo e proxima ficavam os da velha.
    boolean leaderChangedTrack(ConnectCore.Session s) {
        try {
            MainActivity.Song in = songFromSession(s);
            if (in == null || in.id.isEmpty()) return false;
            if (in.id.equals(msOptSongId)) return false;
            MainActivity.Song cur = a.currentSong();
            if (cur != null && in.id.equals(cur.id)) return true;
            return s.updatedAt > msOptCreatedAt;
        } catch (Exception e) { return false; }
    }
    void applyRemoteMusic() {
        try {
            ConnectCore.Session s = connectSession();
            long now = System.currentTimeMillis();
            String me = musicDeviceId();
            if (s == null || s.activeDeviceId.isEmpty()) {
                msLeader = "";
                connectSetFollowerLabel("");
                msFirstApply = false;
                if ("music".equals(a.nowKind) && a.musicWantPlay
                        && a.currentSong() != null)
                    musicPublish(false);
                return;
            }
            long age = now - s.updatedAt;
            // Cast pra esta TV: alvo nao precisa ser o ativo da
            // musica; aplica uma vez e confirma (ack).
            if (maybeApplyCastCommand(s, now)) return;
            // Comando remoto enderecado a mim: aplico uma vez
            // e publico o confirmado; o snapshot velho nao
            // continua daqui pra nao reverter o que apliquei.
            if (s.activeDeviceId.equals(me)
                    && maybeApplyRemoteCommand(s, now))
                return;
            // Otimista do seguidor esperando confirmacao:
            // snapshot sem o ack nao reverte a tela. Confirmou
            // (ack) ou venceu o prazo, adota o estado real.
            if (!msOptCommandId.isEmpty()) {
                if (msOptCommandId.equals(s.lastCommandId)) {
                    clearOptimistic();
                } else if (now < msOptUntil
                        && !s.activeDeviceId.equals(me)
                        && !leaderChangedTrack(s)) {
                    connectSetFollowerLabel(msOptPlaying
                        ? "Tocando em " + connectSessionDisplay(s)
                        : "");
                    return;
                } else {
                    clearOptimistic();
                }
            }
            // Abrindo o app: estado velho nao derruba fila local
            // mais nova (este aparelho foi o ultimo usado).
            if (msFirstApply && age > 45000
                    && a.savedQueueUpdatedAt(connectProfileId())
                        > s.updatedAt) {
                msFirstApply = false;
                return;
            }
            msFirstApply = false;
            MainActivity.Song song = songFromSession(s);
            if (song == null) return;
            boolean genNew = ConsolidacaoCore.generationNewer(
                s.sessionUpdatedAt, s.seq, s.updatedAt,
                msSeenSessionAt, msSeenSeq, msSeenUpdatedAt);
            // Snapshot de geracao mais velha que a ja vista nao
            // redesenha a fila por cima da nova (connectAdopt).
            msAdoptGenOk = ConsolidacaoCore.compareGeneration(
                s.sessionUpdatedAt, s.seq, s.updatedAt,
                msSeenSessionAt, msSeenSeq, msSeenUpdatedAt) >= 0;
            boolean ownerIsMe = s.activeDeviceId.equals(me);
            MainActivity.Song curBefore = a.currentSong();
            boolean songChanged = curBefore != null
                && !curBefore.id.equals(song.id);
            if (!ownerIsMe && ConsolidacaoCore.exitOldTrackUi(
                    false, msWasOwner, songChanged, genNew)
                    && "music".equals(a.nowKind))
                a.onConnectOwnershipLost();
            if (genNew) {
                msSeenSessionAt = s.sessionUpdatedAt;
                msSeenSeq = s.seq;
                msSeenUpdatedAt = s.updatedAt;
            }
            msWasOwner = ownerIsMe && !s.released;
            checkHandoff(s, now);
            ConnectCore.QueueEntry entry = connectQueueEntry();
            boolean mine = s.activeDeviceId.equals(me);
            boolean iWasPlaying = "music".equals(a.nowKind)
                && a.musicWantPlay && msLeader.equals(me);
            int decision = ConnectCore.applyDecision(s, me,
                msMyCommandId, msMySessionUpdatedAt, iWasPlaying, now);
            if (mine) {
                connectSetFollowerLabel("");
                msLeader = me;
                msLastRemoteAt = Math.max(msLastRemoteAt, s.updatedAt);
                if (decision == ConnectCore.APPLY_ECHO)
                    return; // eco do meu proprio claim
                // Transferencia pra ca (ou pausa remota de mim).
                msMyCommandId = s.commandId;
                msMySessionUpdatedAt = s.sessionUpdatedAt;
                if (musicVideoBusy()) {
                    msPendingSession = s;
                    msPendingQueueEntry = entry;
                    msPendingTransfer = s.playing;
                    if (s.playing) a.toast("A música foi transferida"
                        + " pra este aparelho e começa quando o"
                        + " vídeo terminar.");
                    return;
                }
                boolean playHere =
                    decision == ConnectCore.APPLY_PLAY_HERE;
                connectAdopt(s, entry, song, playHere);
                if (playHere) musicPublish(false);
                return;
            }
            // Sessao de outro aparelho. Se o meu claim e mais novo
            // que o registro, o documento esta atrasado (minha
            // escrita foi sobrescrita): reafirmo em vez de pausar.
            if (decision == ConnectCore.APPLY_REAFFIRM
                    && !s.released) {
                musicPublish(false);
                return;
            }
            msLeader = s.activeDeviceId;
            msLastRemoteAt = s.updatedAt;
            if (s.released) {
                // Liberou: nao bloqueia gate nem toca sozinho aqui.
                connectSetFollowerLabel("");
                if (decision == ConnectCore.APPLY_REAFFIRM)
                    musicPublish(false);
                else connectAdopt(s, entry, song, false);
                return;
            }
            boolean fresh = age <= ConnectCore.GATE_FRESH_MS;
            if (s.playing && fresh)
                connectSetFollowerLabel("Tocando em "
                    + connectSessionDisplay(s));
            else connectSetFollowerLabel("");
            if (decision == ConnectCore.APPLY_PAUSE_AND_ADOPT) {
                // Outro assumiu (claim pelo dialogo, transferencia
                // pra la ou corrida perdida): pauso na hora. So a
                // corrida simultanea abre o dialogo de escolha.
                int race = ConnectCore.raceResult(
                    msMySessionUpdatedAt, me, s);
                a.onConnectOwnershipLost();
                msMyCommandId = "";
                msMySessionUpdatedAt = 0;
                connectAdopt(s, entry, song, false);
                if (race < 0 && s.playing && fresh && !msDialogOpen)
                    connectShowGateDialog(s, new Runnable() {
                        public void run() {
                            // Ouvir aqui: retoma do ponto adotado.
                            msBypass++;
                            try { a.togglePlay(); }
                            finally { msBypass--; }
                        }
                    }, null);
                return;
            }
            if (musicVideoBusy() || "cine".equals(a.nowKind)
                    || "tv".equals(a.nowKind)
                    || "radio".equals(a.nowKind)) {
                // Nao sequestra a tela de filme/TV/radio, nem
                // pausada: adota quando voltar pra musica.
                msPendingSession = s;
                msPendingQueueEntry = entry;
                msPendingTransfer = false;
                return;
            }
            // Seguidor (ou sessao pausada/fantasma): adota a
            // fila/faixa/posicao sem tocar.
            connectAdopt(s, entry, song, false);
        } catch (Exception ignored) {}
    }
    // Adota fila/faixa/posicao da sessao. playHere so e true na
    // transferencia pra este aparelho; seguidor sempre pausado.
    void connectAdopt(ConnectCore.Session s,
            ConnectCore.QueueEntry entry, MainActivity.Song song,
            boolean playHere) {
        if (!a.kidsSongAllowed(song)) {
            // Sessao remota com faixa fora da faixa infantil:
            // nao adota, nao mostra no mini-player, nao toca.
            connectSetFollowerLabel("");
            a.musicWantPlay = false;
            try { a.player.pause(); } catch (Exception ignored) {}
            return;
        }
        long now = System.currentTimeMillis();
        boolean effPlaying = s.playing && !s.released
            && now - s.updatedAt <= 45000;
        long target = ConnectCore.extrapolatedPos(s, now);
        if (!effPlaying && !playHere)
            target = Math.max(0, s.posMs);
        msApplyingUntil = now + 1800;
        MainActivity.Song cur = a.currentSong();
        boolean same = "music".equals(a.nowKind) && cur != null
            && cur.id.equals(song.id);
        // Poll repetido com o mesmo estado (faixa/fila/playing
        // do mesmo perfil): so atualiza a posicao de retomada.
        // Sem isto cada poll de 1,2-2,5s fazia seek +
        // refreshPlayerBar + saveQueueState em cascata no
        // projetor fraco, mesmo sem nada ter mudado.
        String adoptSig = s.profileId + "|" + song.id + "|"
            + (s.playing && !s.released) + "|" + playHere + "|"
            + (entry == null ? "" : remoteQueueSig(entry));
        if (same && !playHere && adoptSig.equals(msAdoptSig)) {
            a.setMusicResume(target, song.id);
            if (a.expandedOpen) {
                a.refreshExpanded(); a.refreshUpNext();
            }
            msPrevSongId = song.id; msPrevWant = false;
            msPrevPos = target; msPrevPosAt = now;
            return;
        }
        msAdoptSig = adoptSig;
        if (!same) {
            adoptRemoteQueue(entry, song);
            a.setNowKind("music"); a.nowItem = null;
            a.queueRestored = true;
            a.setMusicResume(target, song.id);
            applyingRemote = true;
            try { a.saveQueueState(); }
            finally { applyingRemote = false; }
            if (playHere) {
                msBypass++;
                try { a.playCurrent(); } finally { msBypass--; }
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
            // Fila mudou no PC/celular com a mesma faixa: adota
            // e redesenha lista + capa/titulo "a seguir" na
            // hora, sem pular faixa nem reabrir o player.
            // Geracao velha nao redesenha por cima da nova.
            int queueUi = entry == null
                ? AndroidBlocksCore.QUEUE_UI_NONE
                : AndroidBlocksCore.queueUiDecision(
                    musicUpcomingSig(), remoteQueueSig(entry),
                    msAdoptGenOk, true);
            if (entry != null && !holdOptimisticQueue(entry)
                    && queueUi
                        == AndroidBlocksCore.QUEUE_UI_REBIND) {
                adoptRemoteQueue(entry, song);
                applyingRemote = true;
                try { a.saveQueueState(); }
                finally { applyingRemote = false; }
                a.refreshQueueViewsRemote();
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
            if (playHere) {
                a.musicWantPlay = true;
                if (idle) {
                    a.setMusicResume(target, song.id);
                    msBypass++;
                    try { a.playCurrent(); } finally { msBypass--; }
                } else {
                    a.player.play();
                    if (ready && Math.abs(pos - target) > 2500)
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
        if (!same) {
            // Troca remota remonta o player expandido inteiro:
            // titulo/capa/tempo/proxima novos na hora (antes
            // so a barra mudava e a tela ficava na antiga).
            a.progSongId = "";
            a.refreshQueueViewsRemote();
            if (a.expandedOpen) a.showExpanded();
            else a.refreshPlayerBar();
        }
        msPrevSongId = song.id; msPrevWant = playHere;
        msPrevPos = target; msPrevPosAt = now;
        msPrevQueueSig = musicQueueSig();
        a.updatePipParams();
    }
    // Compara so do indice atual pra frente (a fatia remota
    // corta o historico): e o que importa tocar a seguir.
    String musicUpcomingSig() {
        StringBuilder sb = new StringBuilder();
        sb.append(a.shuffle).append('|').append(a.repeat);
        for (int i = Math.max(0, a.qIndex); i < a.queue.size(); i++) {
            MainActivity.Song x = a.queue.get(i);
            sb.append('|').append(x.id).append('~')
                .append(nz(x.title)).append('~')
                .append(nz(x.artist)).append('~')
                .append(nz(x.image));
        }
        return sb.toString();
    }
    String remoteQueueSig(ConnectCore.QueueEntry entry) {
        try {
            StringBuilder sb = new StringBuilder();
            sb.append(entry.shuffle).append('|').append(entry.repeat);
            int from = Math.max(0, entry.index);
            for (int i = from; i < entry.songs.size(); i++) {
                java.util.Map<String, Object> o =
                    ConnectCore.asMap(entry.songs.get(i));
                if (o == null) { sb.append('|'); continue; }
                sb.append('|')
                    .append(ConnectCore.asStr(o.get("id")))
                    .append('~')
                    .append(ConnectCore.asStr(o.get("title")))
                    .append('~')
                    .append(ConnectCore.asStr(o.get("artist")))
                    .append('~')
                    .append(ConnectCore.asStr(o.get("image")));
            }
            return sb.toString();
        } catch (Exception e) { return ""; }
    }
    // ---------- gate de play local ----------
    // Antes de iniciar audio local: se outro aparelho do mesmo
    // perfil esta tocando agora, pergunta onde ouvir em vez de
    // tocar junto. extra roda so quando a escolha no dialogo e
    // "neste aparelho" (ex.: anterior pausado vira play aqui).
    void connectGate(Runnable proceed, Runnable extra) {
        if (!connectOn() || msBypass > 0) { proceed.run(); return; }
        if (!msPolledOnce) {
            // Nunca consultou nesta sessao: consulta e espera ate
            // ~1,5s sem travar a tela; timeout = claim local.
            msGateProceed = proceed; msGateExtra = extra;
            msGateProfile = connectProfileId();
            msGateDeadline = System.currentTimeMillis() + 1500;
            musicPoll();
            return;
        }
        connectGateDecide(proceed, extra);
    }
    void connectGateDecide(Runnable proceed, Runnable extra) {
        ConnectCore.Session s = connectSession();
        long now = System.currentTimeMillis();
        ConnectCore.NowDoc doc = msSnapshot;
        boolean ask = ConnectCore.gateAsk(s,
            doc == null ? null : doc.devices, musicDeviceId(), now,
                connectProfileId())
            && msMySessionUpdatedAt < s.sessionUpdatedAt;
        if (ask) {
            if (!msDialogOpen) connectShowGateDialog(s, proceed, extra);
            return;
        }
        connectClaimState(s);
        proceed.run();
        connectQueueClaimPublish();
    }
    // Marca este aparelho como ativo ja, sem esperar o PATCH:
    // playCurrent/next aninhados no proceed nao perguntam de novo.
    void connectClaimState(ConnectCore.Session s) {
        String me = musicDeviceId();
        if (s != null && s.activeDeviceId.equals(me) && !s.released
                && s.sessionUpdatedAt >= msMySessionUpdatedAt) {
            msLeader = me;
            msMyCommandId = s.commandId;
            msMySessionUpdatedAt = s.sessionUpdatedAt;
            connectSetFollowerLabel("");
            return;
        }
        if (msLeader.equals(me) && !msMyCommandId.isEmpty()
                && (s == null
                    || msMySessionUpdatedAt >= s.sessionUpdatedAt))
            return;
        msMySessionUpdatedAt = System.currentTimeMillis();
        msMyCommandId = connectNewCommandId();
        msLeader = me;
        connectSetFollowerLabel("");
    }
    void connectQueueClaimPublish() {
        if (msClaimPublishQueued) return;
        msClaimPublishQueued = true;
        a.ui.post(new Runnable() { public void run() {
            msClaimPublishQueued = false;
            // Depois do proceed assentar (ex.: restartAudioAt
            // pausa logo em seguida): publica o estado real.
            if ("music".equals(a.nowKind) && a.currentSong() != null)
                musicPublish(false);
        }});
    }
    void connectResolveWaiting() {
        if (msGateProceed != null) {
            Runnable p = msGateProceed, e = msGateExtra;
            String gateProfile = msGateProfile;
            msGateProceed = null; msGateExtra = null;
            msGateProfile = "";
            // Clique era de outro perfil: nao toca a escolha
            // antiga no perfil novo; a pessoa clica de novo.
            if (!gateProfile.isEmpty()
                    && !gateProfile.equals(connectProfileId())) {
                // descarta em silencio, sem claim nem dialogo
            } else if (msPolledOnce && connectOn())
                connectGateDecide(p, e);
            else {
                connectClaimState(connectSession());
                p.run();
                connectQueueClaimPublish();
            }
        }
        if (msAfterPoll != null) {
            Runnable r = msAfterPoll;
            String afterProfile = msAfterPollProfile;
            msAfterPoll = null; msAfterPollProfile = "";
            if (afterProfile.isEmpty()
                    || afterProfile.equals(connectProfileId()))
                r.run();
        }
    }
    // ---------- Cast / Transmitir pra TV ----------
    // Celular manda titulo+posicao pra TV/projetor do MESMO
    // perfil pela presenca Connect v2 (comando castVideo no
    // documento music_now, sem campo novo). Nenhuma URL
    // assinada/token atravessa: a TV resolve a fonte dela,
    // com os addons/perfil dela. Confirmacao e o ack da TV;
    // silencio vira timeout honesto em portugues.
    String castCommandId = "", castTargetName = "";
    String castProfile = "";
    long castSentAt = 0;
    MainActivity.Item castPendingItem;
    int castPendingSeason = 1, castPendingEpisode = 1;
    long castPendingPos = 0;
    boolean castPendingPlaying = true;


    // ---------- Cast pra TV SEM o app (DLNA/UPnP) ----------
    // Samsung Tizen/LG/Sony: descoberta SSDP + AVTransport.
    // A TV puxa de um proxy local efemero; URL assinada e
    // headers da fonte nunca saem deste aparelho.
    final LanCast.Proxy lanProxy = new LanCast.Proxy();
    LanCast.Device lanDevice;
    LanCast.Media lanMedia;
    volatile boolean lanPlaying = false;
    volatile int lanVolume = 30;

    LanCast.Media lanMediaForCine() {
        if (a.cineItem == null || a.cineSources == null
                || a.cineSourceIdx < 0
                || a.cineSourceIdx >= a.cineSources.size())
            return null;
        MainActivity.CineSource src =
            a.cineSources.get(a.cineSourceIdx);
        if (src == null || !LanCast.compatible(src.url))
            return null;
        LanCast.Media m = new LanCast.Media();
        m.url = src.url;
        m.headers = src.headers;
        m.kind = "video";
        m.title = a.cineItem.title
            + ("series".equals(a.cineItem.kind2)
                ? " · T" + a.cineSeason + ":E" + a.cineEpisode
                : "");
        m.artUrl = AndroidBlocksCore.signedUrlLike(
            nz(a.cineItem.image)) ? "" : nz(a.cineItem.image);
        m.posMs = Math.max(0, a.cineSavePos());
        m.durationMs = a.player != null
            && a.player.getDuration() > 0
            ? a.player.getDuration() : src.durMs;
        m.playing = a.player != null
            && a.player.getPlayWhenReady();
        m.kidsOk = !a.kidsActive()
            || a.kidsAllowed(a.cineItem);
        return m;
    }

    LanCast.Media lanMediaForMusic() {
        MainActivity.Song x = a.currentSong();
        if (x == null || !"music".equals(a.nowKind)) return null;
        String url = nz(x.stream);
        if (url.isEmpty()) url = nz(a.streamUrl(x));
        if (!LanCast.compatible(url)) return null;
        LanCast.Media m = new LanCast.Media();
        m.url = url;
        m.kind = "audio";
        m.title = a.songTitle(x);
        m.artist = a.songArtist(x);
        m.album = nz(x.album);
        m.artUrl = AndroidBlocksCore.signedUrlLike(nz(x.image))
            ? "" : nz(x.image);
        m.posMs = a.player != null
            ? Math.max(0, a.player.getCurrentPosition()) : 0;
        m.durationMs = x.duration > 0 ? x.duration * 1000L
            : (a.player != null ? a.player.getDuration() : 0);
        m.playing = a.player != null
            && a.player.getPlayWhenReady();
        m.kidsOk = !a.kidsActive() || a.kidsSongAllowed(x);
        return m;
    }

    // Escolha leiga do icone de cast: espelhar a tela inteira
    // (sistema/Smart View, so TV compativel) ou enviar so o
    // filme/musica (DLNA, TV sem app, celular livre).
    void castChoice(final boolean music) {
        List<ConnectRow> rows = new ArrayList<ConnectRow>();
        rows.add(new ConnectRow("devices", "Enviar para a TV",
            "Só o filme ou a música vai pra TV, mesmo sem o "
                + "Lil Hub nela (Samsung e outras smart TVs). "
                + "O celular fica livre.",
            new Runnable() { public void run() {
                if (music) lanCastShowDevices(
                    lanMediaForMusic());
                else castShowDevices(castPendingItem,
                    castPendingSeason, castPendingEpisode,
                    castPendingPos, castPendingPlaying);
            }}));
        rows.add(new ConnectRow("devices", "Espelhar a tela",
            "Mostra a tela inteira do celular na TV. Usa o "
                + "espelhamento do Android/Smart View e só "
                + "funciona em TV compatível.",
            new Runnable() { public void run() {
                mirrorScreen();
            }}));
        connectShowDialog("Transmitir para a TV",
            "Como você quer assistir na TV?", rows);
    }

    void mirrorScreen() {
        // Espelhamento de verdade e do sistema (Wi-Fi Display/
        // Smart View/Miracast): nenhum app consegue espelhar
        // pra Samsung sem passar por ele. Abrimos a tela certa
        // e explicamos o passo na TV.
        String[] actions = {
            "android.settings.CAST_SETTINGS",
            "android.settings.WIFI_DISPLAY_SETTINGS",
            android.provider.Settings.ACTION_WIFI_SETTINGS};
        for (String action : actions) {
            try {
                Intent i = new Intent(action);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                a.startActivity(i);
                a.toast("Escolha a TV na lista. Na Samsung, "
                    + "aceite em Smart View se ela perguntar. "
                    + "Celular e TV no mesmo Wi-Fi.");
                return;
            } catch (Exception ignored) {}
        }
        a.toast("Este celular não abriu o espelhamento. "
            + "Use o Smart View nos atalhos do celular.");
    }

    void lanCastShowDevices(final LanCast.Media media) {
        if (media == null) {
            a.toast("Esta mídia não dá pra enviar pra TV sem "
                + "o app. Tente outra fonte ou o espelhamento.");
            return;
        }
        if (!media.kidsOk) {
            a.toast("Este título não está disponível no "
                + "perfil infantil.");
            return;
        }
        final Runnable go = new Runnable() { public void run() {
            a.toast("Procurando TVs na rede...");
            final long gen = accountGeneration;
            final String profile = connectProfileId();
            a.net.execute(new Runnable() { public void run() {
                android.net.wifi.WifiManager.MulticastLock lock = null;
                try {
                    android.net.wifi.WifiManager wm =
                        (android.net.wifi.WifiManager)
                        a.getApplicationContext().getSystemService(
                            Context.WIFI_SERVICE);
                    if (wm != null) {
                        lock = wm.createMulticastLock("lilhub-dlna");
                        lock.setReferenceCounted(false);
                        lock.acquire();
                    }
                } catch (Exception ignored) {}
                final List<LanCast.Device> devices;
                try { devices = LanCast.discover(3500); }
                finally {
                    if (lock != null) try { lock.release(); }
                        catch (Exception ignored) {}
                }
                a.ui.post(new Runnable() { public void run() {
                    if (gen != accountGeneration
                            || !profile.equals(
                                connectProfileId()))
                        return;
                    List<ConnectRow> rows =
                        new ArrayList<ConnectRow>();
                    for (final LanCast.Device d : devices) {
                        // Nome real + modelo no subtitulo;
                        // TVs iguais desempatam pelo final
                        // do identificador da rede.
                        String lanName = d.label();
                        int sameLan = 0;
                        for (LanCast.Device o : devices)
                            if (o.label().equals(lanName)
                                    && nz(o.model).equals(
                                        nz(d.model)))
                                sameLan++;
                        if (sameLan > 1) {
                            String uid = nz(d.udn)
                                .replaceAll("[^A-Za-z0-9]", "");
                            String tail = uid.length() > 4
                                ? uid.substring(
                                    uid.length() - 4) : uid;
                            if (!tail.isEmpty())
                                lanName += " · código "
                                    + tail.toUpperCase(
                                        java.util.Locale.ROOT);
                        }
                        rows.add(new ConnectRow("devices",
                            lanName, d.sub(),
                            new Runnable() { public void run() {
                                lanCastSend(d, media);
                            }}, 3));
                    }
                    if (rows.isEmpty()) {
                        rows.add(new ConnectRow("check",
                            "Entendi", "", null));
                        connectShowDialog(
                            "TVs sem o aplicativo",
                            "Nenhuma TV encontrada na rede. "
                                + "Confira se a TV está ligada, "
                                + "no mesmo Wi-Fi do celular, e "
                                + "se ela aceita DLNA/Smart View. "
                                + "TV em standby some da rede.",
                            rows);
                        return;
                    }
                    connectShowDialog("TVs sem o aplicativo",
                        "Escolha a TV. Se ela perguntar, "
                            + "aceite a conexão nela.", rows);
                }});
            }});
        }};
        // TV externa nao tem perfil infantil: com PIN definido,
        // um adulto confirma antes de enviar.
        if (a.kidsActive()
                && a.kidsPinSet(connectProfileId())) {
            a.kidsPinPrompt(connectProfileId(),
                "Enviar para a TV",
                new MainActivity.Cb<Boolean>() {
                    public void ok(Boolean v) {
                        if (Boolean.TRUE.equals(v)) go.run();
                    }});
        } else go.run();
    }

    void lanCastSend(final LanCast.Device device,
            final LanCast.Media media) {
        final long gen = accountGeneration;
        final String profile = connectProfileId();
        if (media == null || !media.kidsOk) return;
        a.toast("Enviando para " + device.label() + "...");
        a.net.execute(new Runnable() { public void run() {
            try {
                // Trocaram conta/perfil com o envio pendente:
                // nao comeca a transmitir o do anterior.
                if (gen != accountGeneration
                        || !profile.equals(connectProfileId()))
                    return;
                String proxyUrl = lanProxy.start(media,
                    device.host);
                LanCast.play(device, media, proxyUrl);
                if (gen != accountGeneration
                        || !profile.equals(connectProfileId())) {
                    // Trocou no meio: para proxy e TV, nao
                    // adota a transmissao na identidade nova.
                    lanProxy.stop();
                    try { LanCast.stop(device); }
                    catch (Exception ignored) {}
                    return;
                }
                lanDevice = device;
                lanMedia = media;
                lanPlaying = media.playing;
                int v = LanCast.getVolume(device);
                if (v >= 0) lanVolume = v;
                a.ui.post(new Runnable() { public void run() {
                    if (gen != accountGeneration
                            || lanDevice != device) return;
                    try {
                        if (a.player != null) a.player.pause();
                    } catch (Exception ignored) {}
                    a.toast("Tocando em " + device.label()
                        + ".");
                    lanCastControls();
                }});
            } catch (final Exception e) {
                if (gen == accountGeneration
                        && (lanDevice == null
                            || lanDevice == device))
                    lanProxy.stop();
                a.ui.post(new Runnable() { public void run() {
                    if (gen != accountGeneration) return;
                    a.toast("A TV não aceitou agora. Se ela "
                        + "perguntou, aceite a conexão e tente "
                        + "de novo. Formato ou rede também "
                        + "podem barrar.");
                }});
            }
        }});
    }

    void lanCastControls() {
        if (lanDevice == null) return;
        final LanCast.Device d = lanDevice;
        List<ConnectRow> rows = new ArrayList<ConnectRow>();
        rows.add(new ConnectRow(lanPlaying ? "pause" : "play",
            lanPlaying ? "Pausar na TV" : "Continuar na TV",
            d.label(), new Runnable() { public void run() {
                lanCastCommand(lanPlaying ? "pause" : "resume");
            }}));
        rows.add(new ConnectRow("rew", "Voltar 30 segundos",
            "", new Runnable() { public void run() {
                lanCastSeekBy(-30000);
            }}));
        rows.add(new ConnectRow("fwd", "Avançar 30 segundos",
            "", new Runnable() { public void run() {
                lanCastSeekBy(30000);
            }}));
        rows.add(new ConnectRow("devices",
            "Volume da TV: " + lanVolume,
            "Toque para aumentar; segure no controle da TV "
                + "para ajustar fino",
            new Runnable() { public void run() {
                lanVolume = lanVolume >= 100 ? 20
                    : Math.min(100, lanVolume + 10);
                lanCastCommand("volume");
            }}));
        rows.add(new ConnectRow("check", "Parar na TV",
            "Encerra a transmissão",
            new Runnable() { public void run() {
                lanCastCommand("stop");
            }}));
        connectShowDialog("Controlando a TV",
            lanMedia == null ? d.label() : lanMedia.title,
            rows);
    }

    void lanCastCommand(final String cmd) {
        final LanCast.Device d = lanDevice;
        if (d == null) return;
        final long gen = accountGeneration;
        a.net.execute(new Runnable() { public void run() {
            if (gen != accountGeneration || lanDevice != d)
                return;
            try {
                if ("pause".equals(cmd)) {
                    LanCast.pause(d); lanPlaying = false;
                } else if ("resume".equals(cmd)) {
                    LanCast.resume(d); lanPlaying = true;
                } else if ("volume".equals(cmd)) {
                    LanCast.setVolume(d, lanVolume);
                } else if ("stop".equals(cmd)) {
                    try { LanCast.stop(d); }
                    catch (Exception ignored) {}
                    lanProxy.stop();
                    lanDevice = null; lanMedia = null;
                    lanPlaying = false;
                }
                a.ui.post(new Runnable() { public void run() {
                    if (gen != accountGeneration) return;
                    if (!"stop".equals(cmd)
                            && lanDevice == d) lanCastControls();
                    else if ("stop".equals(cmd))
                        a.toast("Transmissão encerrada.");
                }});
            } catch (Exception e) {
                a.ui.post(new Runnable() { public void run() {
                    if (gen != accountGeneration
                            || lanDevice != d) return;
                    a.toast("A TV não respondeu ao comando.");
                }});
            }
        }});
    }

    void lanCastSeekBy(final long deltaMs) {
        final LanCast.Device d = lanDevice;
        if (d == null) return;
        final long gen = accountGeneration;
        a.net.execute(new Runnable() { public void run() {
            if (gen != accountGeneration || lanDevice != d)
                return;
            try {
                long pos = LanCast.positionMs(d);
                if (gen != accountGeneration
                        || lanDevice != d) return;
                LanCast.seek(d, Math.max(0, pos + deltaMs));
                a.ui.post(new Runnable() { public void run() {
                    if (gen == accountGeneration
                            && lanDevice == d)
                        lanCastControls();
                }});
            } catch (Exception e) {
                a.ui.post(new Runnable() { public void run() {
                    if (gen != accountGeneration
                            || lanDevice != d) return;
                    a.toast("Esta TV não aceitou buscar "
                        + "nessa mídia.");
                }});
            }
        }});
    }

    void castShowDevices(MainActivity.Item item, int season,
            int episode, long posMs, boolean playing) {
        castPendingItem = item;
        castPendingSeason = Math.max(1, season);
        castPendingEpisode = Math.max(1, episode);
        castPendingPos = Math.max(0, posMs);
        castPendingPlaying = playing;
        if (!musicLiveOn()
                || Taste.GUEST_ID.equals(connectProfileId())) {
            // Sem conta/Connect ainda da pra TV sem app (DLNA).
            lanCastShowDevices(lanMediaForCine());
            return;
        }
        if (msRemoteUnreadable
                || (msRemoteV3 && !E2eCore.WRITE_V3_ENABLED)) {
            a.toast("A nuvem protegida está bloqueando o envio "
                + "agora. Confira em Ajustes → Você → Conta.");
            return;
        }
        if (!msPolledOnce
                || System.currentTimeMillis() - msSnapshotAt > 6000) {
            msAfterPoll = new Runnable() { public void run() {
                castShowDevicesNow();
            }};
            msAfterPollProfile = connectProfileId();
            msAfterPollDeadline = System.currentTimeMillis() + 1500;
            musicPoll();
            return;
        }
        castShowDevicesNow();
    }
    void castShowDevicesNow() {
        long now = System.currentTimeMillis();
        String profile = connectProfileId();
        List<ConnectRow> rows = new ArrayList<ConnectRow>();
        for (final ConnectCore.Device d
                : connectOnlineDevices(now)) {
            if (!AndroidBlocksCore.castTargetOk(d.platform,
                    d.deviceId, musicDeviceId(), d.profileId,
                    profile, d.lastSeen, now))
                continue;
            String castName = connectDeviceDisplay(d);
            rows.add(new ConnectRow(
                connectDeviceIcon(d.platform), castName,
                connectDeviceSubtitle(castName, d.deviceModel,
                    d.platform, "Online neste perfil"),
                new Runnable() { public void run() {
                    castSend(d);
                }}, 3));
        }
        rows.add(new ConnectRow("devices",
            "TV sem o aplicativo",
            "Samsung e outras smart TVs na rede (DLNA)",
            new Runnable() { public void run() {
                lanCastShowDevices(lanMediaForCine());
            }}, 3));
        if (rows.size() == 1) {
            connectShowDialog("Transmitir para a TV",
                "Nenhuma TV com o Lil Hub online neste perfil. "
                    + "Pra TV sem o app, escolha abaixo.",
                rows);
            return;
        }
        connectShowDialog("Transmitir para a TV",
            "O vídeo continua na TV do mesmo minuto. "
                + "Este celular fica livre.", rows);
    }
    void castSend(ConnectCore.Device target) {
        try {
            if (!connectOn() || target == null
                    || castPendingItem == null) return;
            if (!connectProfileId().equals(target.profileId)) {
                a.toast("A TV está em outro perfil. Troque o "
                    + "perfil na TV e tente de novo.");
                return;
            }
            if (a.kidsActive()
                    && !a.kidsAllowed(castPendingItem)) {
                a.toast("Este título não está disponível no "
                    + "perfil infantil.");
                return;
            }
            MainActivity.Item it = castPendingItem;
            // Posicao/temporada de agora, nao da abertura do
            // dialogo (o video seguiu tocando atras dele).
            if (a.cineItem != null
                    && nz(it.id).equals(nz(a.cineItem.id))) {
                castPendingSeason = Math.max(1, a.cineSeason);
                castPendingEpisode = Math.max(1, a.cineEpisode);
                castPendingPos = Math.max(0,
                    a.cineSavePos());
                castPendingPlaying = a.player != null
                    && a.player.getPlayWhenReady();
            }
            java.util.Map<String, Object> item =
                new java.util.LinkedHashMap<String, Object>();
            item.put("id", nz(it.id));
            item.put("kind2", nz(it.kind2));
            item.put("title", nz(it.title));
            item.put("origTitle", nz(it.origTitle));
            // Capa assinada nao atravessa: sem capa a TV
            // resolve pelo titulo do mesmo jeito.
            item.put("image", AndroidBlocksCore.signedUrlLike(
                nz(it.image)) ? "" : nz(it.image));
            item.put("backdrop", AndroidBlocksCore
                .signedUrlLike(nz(it.backdrop))
                ? "" : nz(it.backdrop));
            item.put("extra", nz(it.extra));
            item.put("extra2", nz(it.extra2));
            item.put("ageRating", nz(it.ageRating));
            item.put("imdbId", nz(it.imdbId));
            item.put("sub", nz(it.sub));
            java.util.Map<String, Object> payload =
                new java.util.LinkedHashMap<String, Object>();
            payload.put("item", item);
            payload.put("season",
                Long.valueOf(castPendingSeason));
            payload.put("episode",
                Long.valueOf(castPendingEpisode));
            payload.put("posMs", Long.valueOf(castPendingPos));
            payload.put("playing",
                Boolean.valueOf(castPendingPlaying));
            if (!AndroidBlocksCore.castPayloadClean(payload)) {
                a.toast("Este título não pode ser transmitido "
                    + "assim. Abra ele na TV.");
                return;
            }
            ConnectCore.Command cmd = new ConnectCore.Command();
            cmd.commandId = connectNewCommandId();
            cmd.targetDeviceId = target.deviceId;
            cmd.originDeviceId = musicDeviceId();
            cmd.profileId = connectProfileId();
            cmd.type = AndroidBlocksCore.CAST_TYPE;
            cmd.payload = payload;
            cmd.createdAt = System.currentTimeMillis();
            cmd.expiresAt = cmd.createdAt
                + ConnectCore.COMMAND_TTL_MS;
            castCommandId = cmd.commandId;
            castTargetName = connectDeviceDisplay(target);
            castProfile = cmd.profileId;
            castSentAt = cmd.createdAt;
            connectPush(null, null, false, cmd);
            a.toast("Transmitindo para " + connectDeviceDisplay(target)
                + "...");
            final long gen = accountGeneration;
            final String uid = currentUid();
            a.ui.postDelayed(new Runnable() { public void run() {
                castCheckAck(gen, uid);
            }}, 2000);
        } catch (Exception e) {
            a.toast("Não consegui transmitir agora. "
                + "Tente de novo.");
        }
    }
    void castCheckAck(final long gen, final String uid) {
        if (castCommandId.isEmpty()
                || !stillCurrent(gen, uid)) return;
        if (!castProfile.equals(connectProfileId())) {
            castCommandId = "";
            a.toast("Transmissão cancelada pela troca "
                + "de perfil.");
            return;
        }
        ConnectCore.Session s = connectSession();
        int state = AndroidBlocksCore.castState(castCommandId,
            s == null ? "" : s.lastCommandId, castSentAt,
            System.currentTimeMillis(),
            AndroidBlocksCore.CAST_TIMEOUT_MS);
        if (state == AndroidBlocksCore.CAST_CONFIRMED) {
            String name = castTargetName;
            castCommandId = "";
            a.toast("Transmitindo para " + name + ".");
            try {
                if (a.player != null) a.player.pause();
            } catch (Exception ignored) {}
            return;
        }
        if (state == AndroidBlocksCore.CAST_TIMEOUT) {
            String name = castTargetName;
            castCommandId = "";
            a.toast("A TV " + name + " não confirmou a "
                + "transmissão. Confira se ela está no mesmo "
                + "perfil (perfil infantil pode bloquear o "
                + "título) e tente de novo.");
            return;
        }
        musicPoll();
        a.ui.postDelayed(new Runnable() { public void run() {
            castCheckAck(gen, uid);
        }}, 2000);
    }
    // TV/projetor: aplica o Cast uma vez e confirma. Recusa
    // infantil/invalida nao confirma de proposito: o celular
    // mostra o timeout honesto em vez de "transmitindo".
    boolean maybeApplyCastCommand(ConnectCore.Session s,
            long now) {
        try {
            if (s == null || s.command == null) return false;
            ConnectCore.Command cmd = ConnectCore.normalizeCommand(
                s.command, connectProfileId(), s.activeDeviceId);
            if (cmd == null
                    || !AndroidBlocksCore.CAST_TYPE.equals(cmd.type))
                return false;
            String me = musicDeviceId();
            if (!me.equals(cmd.targetDeviceId)
                    || !connectProfileId().equals(cmd.profileId)
                    || me.equals(cmd.originDeviceId))
                return false;
            if (cmd.commandId.equals(s.lastCommandId)
                    || msSeenCommandIds.contains(cmd.commandId)) {
                // Duplicado: confirma de novo, sem reabrir.
                msAckedCommandId = cmd.commandId;
                publishCastAck(s);
                return true;
            }
            if (ConnectCore.commandExpired(cmd, now)) {
                msSeenCommandIds.add(cmd.commandId);
                return true;
            }
            msSeenCommandIds.add(cmd.commandId);
            while (msSeenCommandIds.size() > 64) {
                java.util.Iterator<String> it =
                    msSeenCommandIds.iterator();
                it.next(); it.remove();
            }
            java.util.Map<String, Object> payload =
                ConnectCore.asMap(cmd.payload);
            if (!AndroidBlocksCore.castPayloadClean(payload)) {
                a.toast("Recebi um pedido de transmissão "
                    + "inválido e ignorei.");
                return true;
            }
            java.util.Map<String, Object> m =
                ConnectCore.asMap(payload.get("item"));
            MainActivity.Item it = new MainActivity.Item();
            it.id = ConnectCore.asStr(m.get("id"));
            it.kind2 = ConnectCore.asStr(m.get("kind2"));
            it.title = ConnectCore.asStr(m.get("title"));
            it.origTitle = ConnectCore.asStr(m.get("origTitle"));
            it.image = ConnectCore.asStr(m.get("image"));
            it.backdrop = ConnectCore.asStr(m.get("backdrop"));
            it.extra = ConnectCore.asStr(m.get("extra"));
            it.extra2 = ConnectCore.asStr(m.get("extra2"));
            it.ageRating = ConnectCore.asStr(m.get("ageRating"));
            it.imdbId = ConnectCore.asStr(m.get("imdbId"));
            it.sub = ConnectCore.asStr(m.get("sub"));
            if (a.kidsActive() && !a.kidsAllowed(it)) {
                a.toast("Este título não está disponível no "
                    + "perfil infantil desta TV.");
                return true;
            }
            int season = (int) Math.max(1,
                ConnectCore.asLong(payload.get("season"), 1));
            int episode = (int) Math.max(1,
                ConnectCore.asLong(payload.get("episode"), 1));
            long pos = Math.max(0,
                ConnectCore.asLong(payload.get("posMs"), 0));
            boolean playing =
                ConnectCore.asBool(payload.get("playing"));
            a.toast("Recebendo transmissão do celular...");
            a.cinePlay(it, season, episode, pos, false);
            if (!playing) {
                final String itemId = it.id;
                a.ui.postDelayed(new Runnable() {
                    public void run() {
                        try {
                            if (a.cineItem != null
                                    && itemId.equals(a.cineItem.id)
                                    && a.player != null)
                                a.player.pause();
                        } catch (Exception ignored) {}
                    }}, 2500);
            }
            msAckedCommandId = cmd.commandId;
            publishCastAck(s);
            return true;
        } catch (Exception e) {
            return false;
        }
    }
    void publishCastAck(ConnectCore.Session s) {
        if (s == null) return;
        ConnectCore.Session ack = s.copy();
        ack.command = null;
        ack.lastCommandId = msAckedCommandId;
        ack.commandAckAt = System.currentTimeMillis();
        ack.updatedAt = ack.commandAckAt;
        connectPush(ack, null, false);
    }

    // ---------- dialogo de aparelhos (gate e seletor) ----------
    static class ConnectRow {
        String icon, title, sub;
        Runnable action;
        // 0 normal, 1 tocando agora, 2 ativo pausado, 3 online
        int state = 0;
        ConnectRow(String icon, String title, String sub,
                Runnable action) {
            this.icon = icon; this.title = title; this.sub = sub;
            this.action = action;
        }
        ConnectRow(String icon, String title, String sub,
                Runnable action, int state) {
            this(icon, title, sub, action);
            this.state = state;
        }
    }
    // Mesmo padrao visual dos menus do app: linhas focaveis no
    // D-pad e tocaveis no celular. A primeira linha recebe o
    // foco na TV (quem monta a lista poe a opcao segura primeiro:
    // continuar onde esta). Voltar fecha sem tocar em nada.
    void connectShowDialog(String title, String subtitle,
            List<ConnectRow> rows) {
        // Dialogo que sumiu sem onDismiss (troca de tela/
        // perfil) nao trava o seletor pra sempre.
        if (msDialogOpen && (msDialog == null
                || !msDialog.isShowing())) {
            msDialogOpen = false; msDialog = null;
        }
        if (msDialogOpen || a.isFinishing()) return;
        msDialogOpen = true;
        final String dialogProfile = connectProfileId();
        final View focusBefore = a.PHONE ? null
            : a.getCurrentFocus();
        // Superficie na familia do player expandido (Orb):
        // tingida pela capa atual (orbLastBase), translucida
        // escura com borda sutil e cantos largos -- nao o
        // bloco grafite solido de antes. Capa clara tambem
        // vira superficie escura tingida (texto branco legivel
        // em qualquer capa), sem blur novo: so gradiente.
        int base = a.orbLastBase;
        // Quase solido: com E8/F2 o texto da tela atras vazava
        // pelo dialogo no celular. Tingido pela capa, mas
        // escuro o bastante pra ler so o dialogo.
        int deepTop = a.orbWithAlpha(
            a.orbMix(base, android.graphics.Color.BLACK, 0.66f),
            0xF7);
        int deepBot = a.orbWithAlpha(
            a.orbMix(base, android.graphics.Color.BLACK, 0.82f),
            0xFF);
        android.graphics.drawable.GradientDrawable sheetBg =
            new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable
                    .Orientation.TOP_BOTTOM,
                new int[]{deepTop, deepBot});
        sheetBg.setCornerRadius(a.s(36));
        sheetBg.setStroke(Math.max(1, a.s(1.5f)),
            a.orbWithAlpha(android.graphics.Color.WHITE, 0x2E));
        LinearLayout box = a.col();
        box.setBackground(sheetBg);
        // Margem interna maior: cartao nao encosta na borda
        // da folha (celular principalmente).
        a.pad(box, a.PHONE ? 48 : 44, 36,
            a.PHONE ? 48 : 44, 36);
        TextView h = a.tv(title, 20, MainActivity.TXT, true);
        h.setMaxLines(2);
        box.addView(h, a.lpM(-1, -2, 0, 0, 0, 6));
        if (subtitle != null && !subtitle.isEmpty()) {
            TextView st = a.tv(subtitle, 14,
                a.orbWithAlpha(android.graphics.Color.WHITE, 0xB3),
                false);
            st.setMaxLines(3);
            box.addView(st, a.lpM(-1, -2, 0, 0, 0, 20));
        }
        final android.app.Dialog dlg = new android.app.Dialog(a);
        View firstRow = null;
        for (int i = 0; i < rows.size(); i++) {
            final ConnectRow row = rows.get(i);
            boolean playing = row.state == 1;
            boolean pausedActive = row.state == 2;
            LinearLayout r = a.row();
            r.setGravity(Gravity.CENTER_VERTICAL);
            // Cartao suave: vidro tingido da capa, sem
            // retangulo duro; tocando agora ganha tint e
            // borda do acento, ativo pausado fica no vidro
            // neutro com ponto apagado, online so o ponto.
            int cardTint = playing
                ? a.orbWithAlpha(MainActivity.GREEN, 0x2E)
                : a.orbWithAlpha(android.graphics.Color.WHITE,
                    pausedActive ? 0x1F : 0x14);
            int cardStroke = playing
                ? a.orbWithAlpha(MainActivity.GREEN, 0x8C)
                : a.orbWithAlpha(android.graphics.Color.WHITE,
                    0x24);
            r.setBackground(a.roundStroke(cardTint, 24,
                cardStroke, 1.5f));
            // Icone em circulo suave da mesma familia.
            android.widget.FrameLayout chip =
                new android.widget.FrameLayout(a);
            chip.setBackground(a.round(
                playing
                    ? a.orbWithAlpha(MainActivity.GREEN, 0x40)
                    : a.orbWithAlpha(
                        android.graphics.Color.WHITE, 0x1A),
                100));
            PlayerIcon icon = new PlayerIcon(a, row.icon,
                playing ? MainActivity.GREEN
                    : MainActivity.TXT);
            chip.addView(icon,
                new android.widget.FrameLayout.LayoutParams(
                    a.s(46), a.s(46), Gravity.CENTER));
            r.addView(chip, a.lp(a.s(72), a.s(72)));
            LinearLayout texts = a.col();
            TextView t = a.tv(row.title, 17, MainActivity.TXT, true);
            t.setMaxLines(1);
            t.setEllipsize(android.text.TextUtils.TruncateAt.END);
            texts.addView(t);
            if (row.sub != null && !row.sub.isEmpty()) {
                LinearLayout subRow = a.row();
                subRow.setGravity(Gravity.CENTER_VERTICAL);
                if (row.state > 0) {
                    View dot = new View(a);
                    dot.setBackground(a.round(
                        playing || row.state == 3
                            ? MainActivity.GREEN
                            : a.orbWithAlpha(
                                android.graphics.Color.WHITE,
                                0x66),
                        100));
                    subRow.addView(dot, a.lp(a.s(14), a.s(14)));
                }
                TextView sb = a.tv(row.sub, 13,
                    playing ? MainActivity.GREEN
                        : a.orbWithAlpha(
                            android.graphics.Color.WHITE, 0xB3),
                    playing);
                sb.setMaxLines(2);
                subRow.addView(sb, a.lpM(0, -2,
                    row.state > 0 ? 10 : 0, 0, 0, 0));
                ((LinearLayout.LayoutParams)
                    sb.getLayoutParams()).weight = 1;
                texts.addView(subRow, a.lpM(-1, -2, 0, 4, 0, 0));
            }
            r.addView(texts, a.lpM(0, -2, 22, 0, 0, 0));
            ((LinearLayout.LayoutParams) texts.getLayoutParams())
                .weight = 1;
            a.pad(r, 28, 22, 28, 22);
            // Fundo preset preservado pelo focusable (anel de
            // foco no foreground na TV, pressionado no celular).
            a.focusable(r, MainActivity.CARD, 24);
            r.setContentDescription(row.title
                + (row.sub == null || row.sub.isEmpty()
                    ? "" : ". " + row.sub));
            r.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    dlg.dismiss();
                    // Linha montada pra outro perfil nao age
                    // no perfil novo.
                    if (row.action != null
                            && dialogProfile.equals(
                                connectProfileId()))
                        row.action.run();
                }});
            box.addView(r, a.lpM(-1, -2, 4, i == 0 ? 0 : 16, 4, 0));
            if (firstRow == null) firstRow = r;
        }
        ScrollView sv = new ScrollView(a);
        sv.addView(box, new android.view.ViewGroup.LayoutParams(-1, -2));
        dlg.setContentView(sv);
        msDialog = dlg;
        dlg.setOnDismissListener(
            new DialogInterface.OnDismissListener() {
                public void onDismiss(DialogInterface d) {
                    msDialogOpen = false;
                    if (msDialog == dlg) msDialog = null;
                    // Foco D-pad recuperavel: volta pra onde
                    // estava; se sumiu (troca de perfil/tela),
                    // cai no play da barra, nunca em lugar
                    // nenhum.
                    if (!a.PHONE) a.ui.post(new Runnable() {
                        public void run() {
                            View cur = a.getCurrentFocus();
                            if (cur != null && cur.isShown())
                                return;
                            View back = focusBefore != null
                                    && focusBefore.isShown()
                                ? focusBefore
                                : a.barPlay != null
                                    && a.barPlay.isShown()
                                    ? a.barPlay : null;
                            if (back != null) back.requestFocus();
                        }});
                }});
        if (dlg.getWindow() != null) {
            dlg.getWindow().setBackgroundDrawable(
                new android.graphics.drawable.ColorDrawable(0x00000000));
            // Respiro nas bordas da tela: nao cola de ponta a
            // ponta como bloco reto.
            android.util.DisplayMetrics dm =
                a.getResources().getDisplayMetrics();
            int want = a.PHONE ? a.s(900) : a.s(980);
            int maxW = dm.widthPixels - a.s(a.PHONE ? 56 : 160);
            dlg.getWindow().setLayout(
                Math.min(want, Math.max(a.s(560), maxW)), -2);
            // Escurece o fundo: nada de texto da tela competindo
            // com o dialogo.
            dlg.getWindow().addFlags(android.view.WindowManager
                .LayoutParams.FLAG_DIM_BEHIND);
            android.view.WindowManager.LayoutParams wlp =
                dlg.getWindow().getAttributes();
            wlp.dimAmount = 0.62f;
            dlg.getWindow().setAttributes(wlp);
        }
        dlg.show();
        if (!a.PHONE && firstRow != null) {
            final View fr = firstRow;
            fr.requestFocus();
            a.ui.post(new Runnable() { public void run() {
                if (dlg.isShowing() && !fr.isFocused())
                    fr.requestFocus();
            }});
        }
    }
    // Ultima presenca conhecida por aparelho: escrita
    // concorrente que perdeu um device no documento nao faz
    // a TV sumir da lista por um ciclo.
    final Map<String, ConnectCore.Device> msKnownDevices =
        new HashMap<>();
    List<ConnectCore.Device> connectOnlineDevices(long now) {
        List<ConnectCore.Device> out =
            new ArrayList<ConnectCore.Device>();
        ConnectCore.NowDoc doc = msSnapshot;
        String profile = connectProfileId();
        Map<String, ConnectCore.Device> union = new HashMap<>();
        for (ConnectCore.Device d : msKnownDevices.values())
            union.put(d.deviceId, d);
        if (doc != null) {
            for (ConnectCore.Device d : doc.devices.values()) {
                ConnectCore.Device prev = union.get(d.deviceId);
                if (prev == null
                        || d.lastSeen >= prev.lastSeen)
                    union.put(d.deviceId, d);
            }
            msKnownDevices.clear();
            for (ConnectCore.Device d : union.values())
                if (now - d.lastSeen
                        <= ConnectCore.DEVICE_PRUNE_MS)
                    msKnownDevices.put(d.deviceId, d.copy());
        }
        ConnectCore.Session s = connectSession();
        for (ConnectCore.Device d : union.values()) {
            if (d.deviceId.equals(musicDeviceId())) continue;
            boolean activeFresh = s != null && !s.released
                && d.deviceId.equals(s.activeDeviceId)
                && now - s.updatedAt
                    <= ConnectCore.GATE_FRESH_MS * 3;
            if (ConsolidacaoCore.deviceVisible(d.lastSeen, now,
                    ConnectCore.ONLINE_MS, activeFresh,
                    profile.equals(d.profileId)))
                out.add(d);
        }
        return out;
    }
    String connectDeviceIcon(String platform) {
        if ("phone".equals(platform)) return "devices";
        if ("pc".equals(platform)) return "devices";
        return "tv";
    }
    void connectShowGateDialog(final ConnectCore.Session s,
            final Runnable proceed, final Runnable extra) {
        long now = System.currentTimeMillis();
        String activeName = connectSessionDisplay(s);
        MainActivity.Song song = songFromSession(s);
        List<ConnectRow> rows = new ArrayList<ConnectRow>();
        rows.add(new ConnectRow(connectDeviceIcon(s.platform),
            "Continuar em " + activeName,
            connectDeviceSubtitle(activeName, s.deviceModel,
                s.platform, song == null ? "Tocando agora"
                : "Tocando agora: " + a.songTitle(song)),
            new Runnable() { public void run() {
                // Fica mudo aqui, com a fila sincronizada visivel.
                applyRemoteMusic();
            }}, 1));
        rows.add(new ConnectRow("devices", "Ouvir neste aparelho",
            connectDeviceSubtitle(connectDeviceName(),
                connectDeviceModel(), connectPlatform(), ""),
            new Runnable() {
                public void run() {
                    msMySessionUpdatedAt =
                        System.currentTimeMillis();
                    msMyCommandId = connectNewCommandId();
                    msLeader = musicDeviceId();
                    connectSetFollowerLabel("");
                    proceed.run();
                    if (extra != null) extra.run();
                    connectQueueClaimPublish();
                }}));
        for (final ConnectCore.Device d : connectOnlineDevices(now)) {
            if (d.deviceId.equals(s.activeDeviceId)) continue;
            String gateName = connectDeviceDisplay(d);
            rows.add(new ConnectRow(connectDeviceIcon(d.platform),
                "Ouvir em " + gateName,
                connectDeviceSubtitle(gateName, d.deviceModel,
                    d.platform, "Transferir pra lá"),
                new Runnable() { public void run() {
                    connectTransferTo(d);
                }}, 3));
        }
        connectShowDialog("Onde você quer ouvir?",
            "Este perfil já está tocando em outro aparelho.", rows);
    }
    // Botao de aparelhos dos players: lista os online do mesmo
    // perfil, transfere nos dois sentidos e pausa o remoto.
    void connectShowDevices() {
        if (!musicLiveOn()
                && lanMediaForMusic() != null) {
            castChoice(true);
            return;
        }
        if (!musicLiveOn()) {
            List<ConnectRow> rows = new ArrayList<ConnectRow>();
            rows.add(new ConnectRow("check", "Entendi", "", null));
            connectShowDialog("Aparelhos",
                guestActive()
                    ? "Como convidado, a música fica só neste"
                        + " aparelho. Entre na conta pra ouvir em"
                        + " outro aparelho."
                    : "Entre na conta e ligue a música sincronizada"
                        + " nos Ajustes pra ouvir em outro aparelho.",
                rows);
            return;
        }
        if (Taste.GUEST_ID.equals(connectProfileId())) {
            List<ConnectRow> rows = new ArrayList<ConnectRow>();
            rows.add(new ConnectRow("check", "Entendi", "", null));
            connectShowDialog("Aparelhos",
                "O perfil Convidado fica só neste aparelho."
                    + " Troque pra um perfil da conta pra ouvir"
                    + " em outro aparelho.", rows);
            return;
        }
        if (!msPolledOnce
                || System.currentTimeMillis() - msSnapshotAt > 6000) {
            msAfterPoll = new Runnable() { public void run() {
                connectShowDevicesNow();
            }};
            msAfterPollProfile = connectProfileId();
            msAfterPollDeadline = System.currentTimeMillis() + 1500;
            musicPoll();
            return;
        }
        connectShowDevicesNow();
    }
    void connectShowDevicesNow() {
        long now = System.currentTimeMillis();
        final ConnectCore.Session s = connectSession();
        String me = musicDeviceId();
        boolean iAmActive = s != null && s.activeDeviceId.equals(me)
            && !s.released;
        boolean follower = ConnectCore.isFollower(s, me, now,
            connectProfileId());
        List<ConnectCore.Device> online = connectOnlineDevices(now);
        List<ConnectRow> rows = new ArrayList<ConnectRow>();
        // Opcao segura primeiro (foco inicial no D-pad): onde a
        // musica ja esta.
        if (follower) {
            String activeName = connectSessionDisplay(s);
            rows.add(new ConnectRow(connectDeviceIcon(s.platform),
                activeName,
                connectDeviceSubtitle(activeName, s.deviceModel,
                    s.platform, "Tocando agora"),
                new Runnable() { public void run() {
                    applyRemoteMusic();
                }}, 1));
        }
        rows.add(new ConnectRow("devices",
            "Este aparelho · " + connectDeviceName(),
            connectDeviceSubtitle(connectDeviceName(),
                connectDeviceModel(), connectPlatform(),
                iAmActive
                    ? (s.playing ? "Tocando agora"
                        : "Ativo pausado")
                    : follower ? "Ouvir aqui" : "Online"),
            new Runnable() { public void run() {
                boolean bringHere = follower || (s != null
                    && !s.released
                    && !s.activeDeviceId.equals(me)
                    && songFromSession(s) != null);
                if (!bringHere) return;
                msMySessionUpdatedAt = System.currentTimeMillis();
                msMyCommandId = connectNewCommandId();
                msLeader = musicDeviceId();
                connectSetFollowerLabel("");
                // Assume aqui de verdade: adota fila/faixa/
                // posicao e toca neste aparelho. Antes isto
                // chamava togglePlay, que lia o playing do
                // outro aparelho e mandava pause remoto --
                // o celular nunca assumia e o PC continuava.
                if (songFromSession(s) != null) {
                    connectAdopt(s, connectQueueEntry(),
                        songFromSession(s), true);
                    a.toast("Tocando neste aparelho.");
                    final String claimProfile =
                        connectProfileId();
                    final long claimAt = msMySessionUpdatedAt;
                    a.ui.postDelayed(new Runnable() {
                        public void run() {
                            if (!claimProfile.equals(
                                    connectProfileId())) return;
                            ConnectCore.Session cur =
                                connectSession();
                            boolean mine = cur != null
                                && cur.activeDeviceId.equals(
                                    musicDeviceId())
                                && !cur.released;
                            if (!mine && cur != null
                                    && !cur.released
                                    && cur.sessionUpdatedAt
                                        > claimAt
                                    && !a.musicWantPlay)
                                a.toast("Não consegui trazer a "
                                    + "música pra este aparelho "
                                    + "agora. Tente de novo.");
                        }}, 8000);
                }
                connectQueueClaimPublish();
            }}, iAmActive ? (s.playing ? 1 : 2) : 0));
        for (final ConnectCore.Device d : online) {
            if (s != null && d.deviceId.equals(s.activeDeviceId)
                    && follower) continue;
            boolean isActive = s != null
                && d.deviceId.equals(s.activeDeviceId) && !s.released;
            String devName = connectUniqueDisplay(d, online);
            rows.add(new ConnectRow(connectDeviceIcon(d.platform),
                devName,
                connectDeviceSubtitle(devName, d.deviceModel,
                    d.platform,
                    isActive ? (s.playing ? "Tocando agora"
                            : "Ativo pausado")
                        : "Online"),
                new Runnable() { public void run() {
                    connectTransferTo(d);
                }}, isActive ? (s.playing ? 1 : 2) : 3));
        }
        if (follower) {
            String activeName = connectSessionDisplay(s);
            // Painel de controle: play/pause, faixas, volume,
            // fila e busca pra tocar la (Connect existente).
            rows.add(new ConnectRow("devices",
                "Controlar " + activeName,
                "Tocar, pausar, volume, fila e buscar músicas",
                new Runnable() { public void run() {
                    a.showRemoteControl();
                }}));
            rows.add(new ConnectRow("pause",
                "Pausar em " + activeName, "",
                new Runnable() { public void run() {
                    connectPauseRemote();
                }}));
        }
        rows.add(new ConnectRow("devices",
            "Apelido deste aparelho",
            connectDeviceNickname().isEmpty()
                ? "Sem apelido · aparece como "
                    + connectDeviceRealName()
                : "Aparece como " + connectDeviceNickname()
                    + " · " + connectDeviceRealName(),
            new Runnable() { public void run() {
                connectEditNickname();
            }}));
        rows.add(new ConnectRow("devices",
            "TV sem o aplicativo",
            "Enviar a música pra Samsung/smart TV (DLNA)",
            new Runnable() { public void run() {
                lanCastShowDevices(lanMediaForMusic());
            }}, 3));
        if (lanDevice != null)
            rows.add(new ConnectRow("devices",
                "Controlar " + lanDevice.label(),
                "Pausar, buscar, volume e parar na TV",
                new Runnable() { public void run() {
                    lanCastControls();
                }}));
        String subtitle = online.isEmpty()
            ? "Nenhum outro aparelho online neste perfil agora."
                + " Abra o Lil Hub no outro aparelho, na mesma"
                + " conta e no mesmo perfil."
            : "Escolha onde a música toca.";
        connectShowDialog("Aparelhos", subtitle, rows);
    }
    // Transfere a sessao do perfil pro aparelho alvo: playing e
    // posicao extrapolada preservados, comando novo. O destino
    // comeca ao ver activeDeviceId == ele; a origem pausa ao ver.
    void connectTransferTo(ConnectCore.Device target) {
        if (!connectOn() || target == null) return;
        if (!connectProfileId().equals(target.profileId)) return;
        ConnectCore.Session s = connectSession();
        long now = System.currentTimeMillis();
        ConnectCore.Session out;
        if (s != null && songFromSession(s) != null) {
            // Se sou o ativo, a posicao/fila locais sao as mais
            // novas; senao transfiro a sessao como esta.
            if (s.activeDeviceId.equals(musicDeviceId())
                    && "music".equals(a.nowKind)
                    && a.currentSong() != null) {
                out = connectLocalSession(false, false);
                out = ConnectCore.transfer(out, target, now,
                    connectNewCommandId());
                String sig = musicQueueSig();
                ConnectCore.QueueEntry entry =
                    sig.equals(msPublishedQueueSig)
                        ? null : musicQueueEntry();
                connectPush(out, entry, false);
            } else {
                out = ConnectCore.transfer(s, target, now,
                    connectNewCommandId());
                connectPush(out, null, false);
            }
        } else if ("music".equals(a.nowKind)
                && a.currentSong() != null) {
            out = ConnectCore.transfer(
                connectLocalSession(false, false), target, now,
                connectNewCommandId());
            connectPush(out, musicQueueEntry(), false);
        } else {
            a.toast("Toque uma música primeiro pra transferir.");
            return;
        }
        msLeader = target.deviceId;
        msMyCommandId = "";
        msMySessionUpdatedAt = 0;
        msHandoffTargetId = target.deviceId;
        msHandoffTargetName = connectDeviceDisplay(target);
        msHandoffProfile = connectProfileId();
        msHandoffAt = now;
        msHandoffWasPlaying = out.playing
            && "music".equals(a.nowKind) && a.musicWantPlay;
        connectSetFollowerLabel(out.playing
            ? "Tocando em " + connectDeviceDisplay(target) : "");
        // Origem pausa ja, sem esperar o proximo poll.
        if ("music".equals(a.nowKind) && a.musicWantPlay) {
            a.musicWantPlay = false;
            try { a.player.pause(); } catch (Exception ignored) {}
            a.refreshPlayerBar();
        }
        a.toast("Música em " + connectDeviceDisplay(target) + ".");
    }
    void connectPauseRemote() {
        ConnectCore.Session s = connectSession();
        if (s == null || s.activeDeviceId.equals(musicDeviceId()))
            return;
        ConnectCore.Session out = ConnectCore.pauseRemote(s,
            System.currentTimeMillis(), connectNewCommandId());
        connectPush(out, null, false);
        connectSetFollowerLabel("");
    }

    // ---------- comando remoto do seguidor ----------
    // Contrato com a interface: true = sou seguidor e o
    // comando foi enviado pro aparelho ativo (sem audio
    // local); false = nao sou seguidor, a interface segue o
    // caminho local/gate de sempre.
    // Escrita SO canonica (ConnectCore): comando em
    // sessions[profileId].command com expiresAt, tipos e
    // payloads canonicos, volume 0..100. A interface pode
    // mandar aliases/payloads antigos (previous, jumpQueue,
    // playQueue, queuePlayNext, queueClear, seek
    // positionMs, volume 0..1): normaliza antes de enviar.
    // Operacao de fila vira queue (estado inteiro), o mais
    // novo vence. Payload e JSON (pode ser null/"{}").

    // Faixas que um comando faria tocar/entrar, do payload
    // generico (song/songs/queue.songs), p/ trava infantil.
    List<String[]> connectTargetSongs(
            java.util.Map<String, Object> payload) {
        List<String[]> out = new ArrayList<>();
        if (payload == null) return out;
        java.util.Map<String, Object> song =
            ConnectCore.asMap(payload.get("song"));
        if (song != null) out.add(songTriple(song));
        java.util.List<Object> songs =
            ConnectCore.asList(payload.get("songs"));
        if (songs == null) {
            java.util.Map<String, Object> q =
                ConnectCore.asMap(payload.get("queue"));
            if (q != null) songs = ConnectCore.asList(q.get("songs"));
        }
        if (songs != null) for (Object o : songs) {
            java.util.Map<String, Object> m = ConnectCore.asMap(o);
            if (m != null) out.add(songTriple(m));
        }
        return out;
    }
    String[] songTriple(java.util.Map<String, Object> m) {
        return new String[]{ConnectCore.asStr(m.get("title")),
            ConnectCore.asStr(m.get("artist")),
            ConnectCore.asStr(m.get("album"))};
    }
    boolean connectCurrentAllowed() {
        MainActivity.Song cur = a.currentSong();
        return cur != null && a.kidsSongAllowed(cur);
    }
    // Painel de controle (celular/TV): sessao comandavel do
    // mesmo perfil agora? Nome/volume do aparelho ativo.
    boolean connectCanCommandUi() {
        if (!connectOn()) return false;
        ConnectCore.NowDoc doc = msSnapshot;
        return ConnectCore.canCommand(connectSession(),
            doc == null ? null : doc.devices, musicDeviceId(),
            System.currentTimeMillis(), connectProfileId());
    }
    String connectActiveDeviceName() {
        ConnectCore.Session s = connectSession();
        if (s == null) return "";
        return connectSessionDisplay(s);
    }
    double connectActiveVolume() {
        ConnectCore.Session s = connectSession();
        return s == null ? -1 : s.volume;
    }
    public boolean connectRemoteCommand(String type,
            String payloadJson) {
        try {
            if (type == null || !connectOn() || msBypass > 0
                    || connectLocalClaimFresh())
                return false;
            long now = System.currentTimeMillis();
            ConnectCore.Session s = connectSession();
            ConnectCore.NowDoc doc = msSnapshot;
            if (!ConnectCore.canCommand(s,
                    doc == null ? null : doc.devices,
                    musicDeviceId(), now, connectProfileId()))
                return false;
            String t = ConnectCore.canonicalType(type);
            if (!ConnectCore.isCanonicalType(t)) return false;
            // Infantil: faixa fora da faixa nao comanda o outro
            // aparelho. Consome (true) pra UI nao cair em play
            // local; pausar/volume continuam liberados.
            if (a.kidsActive()) {
                java.util.Map<String, Object> peek =
                    ConnectCore.asMap(ConnectCore.parseJson(
                        payloadJson == null
                            || payloadJson.isEmpty()
                            ? "{}" : payloadJson));
                List<String[]> targets = connectTargetSongs(peek);
                // next/prev sem faixa no payload: alvo e a
                // proxima/anterior da fila espelhada.
                if (targets.isEmpty()
                        && ("next".equals(t) || "prev".equals(t))) {
                    int at = a.qIndex + ("next".equals(t) ? 1 : -1);
                    if (at >= 0 && at < a.queue.size()) {
                        MainActivity.Song x = a.queue.get(at);
                        targets.add(new String[]{a.songTitle(x),
                            a.songArtist(x), x.album});
                    }
                }
                if (Bloco4Core.remoteKidsBlocked(t, targets,
                        connectCurrentAllowed(), s.playing, true)) {
                    toast("Esta música não está disponível no "
                        + "perfil infantil.");
                    return true;
                }
            }
            java.util.Map<String, Object> payload =
                ConnectCore.asMap(ConnectCore.parseJson(
                    payloadJson == null || payloadJson.isEmpty()
                        ? "{}" : payloadJson));
            if (payload == null)
                payload = new java.util.LinkedHashMap<String, Object>();
            // Toggle vira estado explicito; next/prev repetidos
            // em sequencia coalescem em count (um comando por
            // perfil no documento, nada se perde).
            if ("toggle".equals(t)) {
                boolean playing = !msOptCommandId.isEmpty()
                    ? msOptPlaying : s.playing;
                t = playing ? "pause" : "play";
            }
            msOptStep = 1;
            if ("next".equals(t) || "prev".equals(t)) {
                long count = ConnectCore.asLong(
                    payload.get("count"), 1);
                msOptStep = (int) Math.max(1, Math.min(20, count));
                if (t.equals(msOptType)
                        && now - msOptCreatedAt < 1200)
                    count += msOptCount;
                payload.put("count", Long.valueOf(
                    Math.max(1, Math.min(20, count))));
            }
            ConnectCore.Command raw = new ConnectCore.Command();
            raw.commandId = connectNewCommandId();
            raw.targetDeviceId = s.activeDeviceId;
            raw.originDeviceId = musicDeviceId();
            raw.profileId = connectProfileId();
            raw.type = type;
            raw.payload = payload;
            raw.createdAt = now;
            raw.expiresAt = now + ConnectCore.COMMAND_TTL_MS;
            // Toggle ja virou play/pause acima.
            if ("play".equals(t) || "pause".equals(t))
                raw.type = t;
            ConnectCore.Command cmd =
                ConnectCore.normalizeCommand(raw,
                    raw.profileId, raw.targetDeviceId);
            if (cmd == null) return false;
            t = cmd.type;
            payload = ConnectCore.asMap(cmd.payload);
            applyOptimistic(cmd, s, payload);
            if (t.startsWith("queue") && !"queue".equals(t)) {
                // Operacao de fila vira estado inteiro da fila
                // (capturado depois que a interface aplicou a
                // mutacao local): comando unico por perfil com
                // o estado mais novo, nenhuma operacao se perde
                // em sequencia rapida.
                final ConnectCore.Command fCmd = cmd;
                final long gen = accountGeneration;
                final String uid = currentUid();
                final String cmdProfile = cmd.profileId;
                a.ui.post(new Runnable() { public void run() {
                    if (!stillCurrent(gen, uid)) return;
                    // Trocou de perfil: a fila local agora e a
                    // do outro perfil; mandar ela como comando
                    // do perfil antigo era o conflito. Descarta.
                    if (!cmdProfile.equals(connectProfileId()))
                        return;
                    ConnectCore.QueueEntry entry = musicQueueEntry();
                    java.util.Map<String, Object> q =
                        new java.util.LinkedHashMap<String, Object>();
                    q.put("songs", new ArrayList<Object>(entry.songs));
                    q.put("index", Long.valueOf(entry.index));
                    q.put("shuffle", Boolean.valueOf(entry.shuffle));
                    q.put("repeat", Long.valueOf(entry.repeat));
                    java.util.Map<String, Object> pl =
                        new java.util.LinkedHashMap<String, Object>();
                    pl.put("queue", q);
                    fCmd.type = "queue";
                    fCmd.payload = pl;
                    fCmd.createdAt = System.currentTimeMillis();
                    fCmd.expiresAt = fCmd.createdAt
                        + ConnectCore.COMMAND_TTL_MS;
                    ConnectCore.Command canon =
                        ConnectCore.normalizeCommand(fCmd,
                            fCmd.profileId, fCmd.targetDeviceId);
                    connectPush(null, null, false,
                        canon == null ? fCmd : canon);
                }});
                return true;
            }
            connectPush(null, null, false, cmd);
            return true;
        } catch (Exception e) { return false; }
    }
    int msOptCount = 0, msOptStep = 1;
    void clearOptimistic() {
        msOptCommandId = ""; msOptType = ""; msOptProfile = ""; msOptSongId = "";
        msOptUntil = 0; msOptCreatedAt = 0; msOptCount = 0;
        msOptQueueSig = ""; msOptQueueBaseSig = "";
        msOptQueueAt = 0;
    }
    // Segura o estado otimista que a interface ja mostrou
    // (ela espelha play/seek/fila na tela do seguidor sem
    // tocar audio local): aqui so registro o comando pra o
    // snapshot anterior ao ack nao reverter a tela, e ajusto
    // o rotulo "Tocando em ...". Mutacao duplicada aqui
    // avancaria a fila duas vezes.
    void applyOptimistic(ConnectCore.Command cmd,
            ConnectCore.Session s,
            java.util.Map<String, Object> payload) {
        if ("volume".equals(cmd.type)) return;
        msOptCommandId = cmd.commandId;
        msOptType = cmd.type;
        MainActivity.Song baseSong = songFromSession(s);
        msOptSongId = baseSong == null ? "" : baseSong.id;
        msOptProfile = cmd.profileId;
        msOptCreatedAt = cmd.createdAt;
        msOptUntil = cmd.createdAt + 7000;
        msOptPlaying = s.playing;
        msOptCount = (int) ConnectCore.asLong(
            payload.get("count"), 0);
        // playSong faltava: clicar outra musica com o ativo
        // pausado mostrava Play por ate 7s com a musica ja
        // tocando la (otimista herdava o pausado da sessao).
        if ("play".equals(cmd.type)
                || "next".equals(cmd.type)
                || "prev".equals(cmd.type)
                || "select".equals(cmd.type)
                || "playSong".equals(cmd.type))
            msOptPlaying = true;
        else if ("pause".equals(cmd.type))
            msOptPlaying = false;
        connectSetFollowerLabel(msOptPlaying
            ? "Tocando em " + connectSessionDisplay(s) : "");
    }
    // Fila inteira vinda no payload (add/remover/reordenar/
    // escolher): adota sem tocar, preservando a faixa atual.
    void adoptPayloadQueue(java.util.Map<String, Object> payload) {
        java.util.Map<String, Object> q =
            ConnectCore.asMap(payload.get("queue"));
        if (q == null
                && ConnectCore.asList(payload.get("songs"))
                    != null) {
            q = new java.util.LinkedHashMap<String, Object>();
            q.put("songs", payload.get("songs"));
            q.put("index", payload.get("index"));
            q.put("shuffle", payload.get("shuffle"));
            q.put("repeat", payload.get("repeat"));
        }
        if (q == null) return;
        ConnectCore.QueueEntry entry = new ConnectCore.QueueEntry();
        java.util.List<Object> songs =
            ConnectCore.asList(q.get("songs"));
        if (songs != null) entry.songs.addAll(songs);
        entry.index = (int) ConnectCore.asLong(q.get("index"), 0);
        entry.shuffle = ConnectCore.asBool(q.get("shuffle"));
        entry.repeat = (int) ConnectCore.asLong(q.get("repeat"), 0);
        entry.profileId = connectProfileId();
        MainActivity.Song cur = a.currentSong();
        if (cur != null && adoptRemoteQueue(entry, cur)) {
            applyingRemote = true;
            try { a.saveQueueState(); }
            finally { applyingRemote = false; }
        }
    }
    MainActivity.Song songFromPayload(
            java.util.Map<String, Object> payload) {
        try {
            Object song = payload.get("song");
            if (song == null) return null;
            MainActivity.Song out = MainActivity.Song.fromJson(
                new JSONObject(ConnectCore.stringify(song)));
            return out.id.isEmpty() ? null : out;
        } catch (Exception e) { return null; }
    }
    // Indice da fila conferido pelo songId: fila do ativo pode
    // ter mudado desde o comando; id manda, indice e pista.
    int queueIndexFromPayload(
            java.util.Map<String, Object> payload) {
        int idx = (int) ConnectCore.asLong(
            payload.containsKey("index")
                ? payload.get("index")
                : payload.get("fromIndex"), -1);
        String songId = ConnectCore.asStr(payload.get("songId"));
        if (idx >= 0 && idx < a.queue.size()
                && (songId.isEmpty()
                    || songId.equals(a.queue.get(idx).id)))
            return idx;
        if (!songId.isEmpty())
            for (int i = 0; i < a.queue.size(); i++)
                if (songId.equals(a.queue.get(i).id)) return i;
        return -1;
    }
    // Fila generica atual (pra logica pura do ConnectCore).
    java.util.List<Object> queueAsGeneric() {
        java.util.List<Object> out =
            new ArrayList<Object>();
        for (MainActivity.Song x : a.queue)
            out.add(ConnectCore.parseJson(
                x.toJson().toString()));
        return out;
    }
    // Aplica resultado da fila pura preservando a faixa atual.
    boolean applyQueueResult(ConnectCore.QueueResult out) {
        if (out == null || !out.changed) return false;
        java.util.List<MainActivity.Song> list =
            new ArrayList<MainActivity.Song>();
        for (Object o : out.songs) {
            try {
                MainActivity.Song song =
                    MainActivity.Song.fromJson(new JSONObject(
                        ConnectCore.stringify(o)));
                if (!song.id.isEmpty()
                        && a.kidsSongAllowed(song)) list.add(song);
            } catch (Exception ignored) {}
        }
        if (list.isEmpty()) return false;
        a.queue = list;
        a.qIndex = Math.max(0,
            Math.min(out.index, list.size() - 1));
        if (out.hasShuffle) a.shuffle = out.shuffle;
        if (out.hasRepeat) a.repeat = out.repeat;
        applyingRemote = true;
        try { a.saveQueueState(); }
        finally { applyingRemote = false; }
        return true;
    }
    // Escolher faixa com fila nova (playQueue): payload.songs
    // vira a fila do ativo; o indice do payload aponta nela.
    void adoptPayloadSongs(java.util.Map<String, Object> payload) {
        java.util.List<Object> songs =
            ConnectCore.asList(payload.get("songs"));
        if (songs == null || songs.isEmpty()) return;
        java.util.List<MainActivity.Song> list =
            new ArrayList<MainActivity.Song>();
        for (Object o : songs) {
            try {
                MainActivity.Song song = MainActivity.Song.fromJson(
                    new JSONObject(ConnectCore.stringify(o)));
                if (!song.id.isEmpty()
                        && a.kidsSongAllowed(song)) list.add(song);
            } catch (Exception ignored) {}
        }
        if (!list.isEmpty()) {
            a.queue = list;
            a.queueContextSeed = list.get(0);
        }
    }
    double localVolumeLevel() {
        try {
            AudioManager am = (AudioManager) a.getSystemService(
                Context.AUDIO_SERVICE);
            if (am == null) return -1;
            int max = am.getStreamMaxVolume(
                AudioManager.STREAM_MUSIC);
            if (max <= 0) return -1;
            // Canonico: percentual 0..100 (-1 desconhecido).
            return am.getStreamVolume(AudioManager.STREAM_MUSIC)
                * 100.0 / max;
        } catch (Exception e) { return -1; }
    }
    // Contrato com a interface: tecla de volume. true =
    // consumiu como comando pro outro aparelho (tocando
    // agora, audio local parado, app em primeiro plano);
    // false = tecla segue pro sistema/volume local.
    public boolean connectVolumeKey(int delta) {
        try {
            if (delta == 0 || !connectOn()) return false;
            long now = System.currentTimeMillis();
            ConnectCore.Session s = connectSession();
            ConnectCore.NowDoc doc = msSnapshot;
            boolean localPlaying = (a.player != null
                    && a.player.isPlaying())
                || ("music".equals(a.nowKind) && a.musicWantPlay);
            if (!ConnectCore.volumeKeyRemote(s,
                    doc == null ? null : doc.devices,
                    musicDeviceId(), now, localPlaying,
                    a.activityResumed, connectProfileId()))
                return false;
            if (!s.activeDeviceId.equals(msVolumeTargetDevice)) {
                // Trocou o aparelho ativo no meio: alvo antigo
                // nao vale pro novo.
                msVolume.reset();
                msVolumeTargetDevice = s.activeDeviceId;
            }
            double level = msVolume.press(s.volume, delta, now);
            // HUD otimista na hora, a cada tecla (pilula na
            // tela, sem fila de toast): mostra o alvo ja
            // coalescido, nao o volume velho da sessao.
            String name = connectSessionDisplay(s);
            a.showRemoteVolumeHud(level >= 0
                ? "Volume em " + name + ": "
                    + Math.round(level) + "%"
                : "Volume em " + name
                    + (delta > 0 ? " +" : " -"));
            // Coalescencia curta (~130ms desde a primeira
            // tecla da janela, sem esticar a cada tecla):
            // rajada vira um comando com o ultimo alvo.
            if (!msVolumeSendScheduled) {
                msVolumeSendScheduled = true;
                final long gen = accountGeneration;
                final String uid = currentUid();
                final String volProfile = connectProfileId();
                a.ui.postDelayed(new Runnable() {
                    public void run() {
                        msVolumeSendScheduled = false;
                        if (!stillCurrent(gen, uid)) return;
                        if (!volProfile.equals(
                                connectProfileId())) return;
                        connectVolumeSend(gen, uid);
                    }}, 130);
            }
            return true;
        } catch (Exception e) { return false; }
    }
    // Envia o alvo coalescido (fila de 1 slot no connectPush:
    // comando novo sobrescreve o pendente, e o alvo aqui ja
    // e o ultimo). Agenda a conferencia de confirmacao.
    void connectVolumeSend(final long gen, final String uid) {
        if (!msVolume.hasPending()) return;
        int presses = msVolume.presses;
        double[] send = msVolume.takeSend(
            System.currentTimeMillis());
        connectVolumeDispatch(send, presses, gen, uid);
    }
    void connectVolumeDispatch(double[] send, int presses,
            final long gen, final String uid) {
        JSONObject pj = new JSONObject();
        try {
            if (send[0] >= 0) {
                pj.put("level", send[0]);
                pj.put("levelScale", 100);
            } else {
                pj.put("delta", send[1]);
                pj.put("deltaScale", 100);
            }
        } catch (Exception ignored) {}
        android.util.Log.i("LilHub", "connect vol send lvl="
            + (send[0] >= 0 ? Math.round(send[0]) : -1)
            + " teclas=" + presses);
        final String dispatchProfile = connectProfileId();
        connectRemoteCommand("volume", pj.toString());
        // Ack/volume do ativo volta no poll: adianta um pra
        // confirmar sem esperar o ciclo normal.
        a.ui.postDelayed(new Runnable() { public void run() {
            if (stillCurrent(gen, uid)) musicPoll();
        }}, 1000);
        a.ui.postDelayed(new Runnable() { public void run() {
            if (!stillCurrent(gen, uid)) return;
            if (!dispatchProfile.equals(connectProfileId()))
                return;
            ConnectCore.Session cur = connectSession();
            double sessionLevel = cur == null ? -1 : cur.volume;
            if (msVolume.confirmDue(sessionLevel,
                    System.currentTimeMillis())) {
                // Ultimo alvo nao confirmado (comando perdido
                // em escrita concorrente/fila): reenvia o
                // mesmo nivel absoluto, sem somar delta.
                android.util.Log.i("LilHub",
                    "connect vol reenvio lvl="
                        + Math.round(msVolume.sentLevel));
                connectVolumeDispatch(msVolume.takeResend(
                    System.currentTimeMillis()), 0, gen, uid);
            }
        }}, 2000);
    }
    // Publica o ack: sessao com lastCommandId + commandAckAt
    // + command=null (merge limpa o pendente). Sem faixa
    // local, confirma sobre a sessao do snapshot.
    void publishCommandAck(ConnectCore.Session s) {
        msLastPublishAt = 0;
        if ("music".equals(a.nowKind) && a.currentSong() != null)
            musicPublish(false);
        else if (a.currentSong() != null)
            connectPush(connectLocalSession(false, false),
                null, false);
        else if (s != null) {
            ConnectCore.Session ack = s.copy();
            ack.command = null;
            ack.lastCommandId = msAckedCommandId;
            ack.commandAckAt = System.currentTimeMillis();
            ack.updatedAt = ack.commandAckAt;
            ack.volume = localVolumeLevel();
            connectPush(ack, null, false);
        }
    }
    // Aparelho ativo: aplica o comando do seguidor uma vez e
    // publica o estado confirmado (com ack). true se aplicou
    // ou limpou duplicado/expirado. Le o canonico
    // sessions[pid].command (legado commands[pid] ja dobrou
    // no parse) e os tipos/payloads das duas frentes.
    boolean maybeApplyRemoteCommand(ConnectCore.Session s,
            long now) {
        ConnectCore.NowDoc doc = msSnapshot;
        if (doc == null || s == null) return false;
        if (!connectProfileId().equals(s.profileId)) return false;
        ConnectCore.Command raw = s.command;
        if (raw == null) {
            ConnectCore.Command legacy =
                doc.commands.get(connectProfileId());
            raw = legacy;
        }
        if (raw == null) return false;
        ConnectCore.Command cmd = ConnectCore.normalizeCommand(
            raw, connectProfileId(), s.activeDeviceId);
        if (cmd == null) return false;
        String me = musicDeviceId();
        if (!me.equals(cmd.targetDeviceId)
                || !connectProfileId().equals(cmd.profileId)
                || me.equals(cmd.originDeviceId))
            return false;
        if (s.sessionUpdatedAt > msMySessionUpdatedAt) {
            msMySessionUpdatedAt = s.sessionUpdatedAt;
            msMyCommandId = s.commandId;
        }
        String acked = msAckedCommandId.isEmpty()
            ? s.lastCommandId : msAckedCommandId;
        if (!ConnectCore.shouldApplyCommand(cmd, me,
                connectProfileId(), now, msSeenCommandIds,
                acked)) {
            // Duplicado/expirado enderecado a mim: so confirma
            // (ack limpa), sem reaplicar.
            if (ConnectCore.commandExpired(cmd, now)
                    || msSeenCommandIds.contains(cmd.commandId)
                    || cmd.commandId.equals(acked)
                    || cmd.commandId.equals(s.lastCommandId)) {
                msSeenCommandIds.add(cmd.commandId);
                msAckedCommandId = cmd.commandId;
                msLeader = me;
                publishCommandAck(s);
                return true;
            }
            return false;
        }
        msSeenCommandIds.add(cmd.commandId);
        while (msSeenCommandIds.size() > 64) {
            java.util.Iterator<String> it =
                msSeenCommandIds.iterator();
            it.next(); it.remove();
        }
        msAckedCommandId = cmd.commandId;
        msLeader = me;
        java.util.Map<String, Object> payload =
            ConnectCore.asMap(cmd.payload);
        if (payload == null)
            payload = new java.util.LinkedHashMap<String, Object>();
        String t = cmd.type;
        // Infantil neste aparelho: comando que tocaria faixa
        // fora da faixa so confirma (ack), nao aplica. Pausar
        // e volume passam; o resto segue o caminho normal.
        if (a.kidsActive()) {
            List<String[]> targets = connectTargetSongs(payload);
            if (targets.isEmpty()
                    && ("next".equals(t) || "prev".equals(t))) {
                int count = (int) Math.max(1, Math.min(20,
                    ConnectCore.asLong(payload.get("count"), 1)));
                int at = a.qIndex
                    + ("next".equals(t) ? count : -count);
                if (at >= 0 && at < a.queue.size()) {
                    MainActivity.Song x = a.queue.get(at);
                    targets.add(new String[]{a.songTitle(x),
                        a.songArtist(x), x.album});
                }
            }
            boolean playingNow = "music".equals(a.nowKind)
                && a.musicWantPlay;
            if (Bloco4Core.remoteKidsBlocked(t, targets,
                    connectCurrentAllowed(), playingNow, true)) {
                // So play/toggle bloqueado pausa (a atual e a
                // fora da faixa); next/select bloqueado apenas
                // nao avanca/troca, a atual permitida segue.
                if ("play".equals(t) || "toggle".equals(t)) {
                    a.musicWantPlay = false;
                    try { a.player.pause(); }
                    catch (Exception ignored) {}
                }
                a.refreshPlayerBar();
                publishCommandAck(s);
                return true;
            }
        }
        boolean videoBusy = musicVideoBusy()
            || "cine".equals(a.nowKind) || "tv".equals(a.nowKind)
            || "radio".equals(a.nowKind);
        msBypass++;
        try {
            if ("volume".equals(t)) {
                applyRemoteVolume(payload);
            } else if (videoBusy) {
                // Filme/TV/radio aqui nao e sequestrado por
                // comando de musica; o ack confirma o estado.
            } else if ("play".equals(t)
                    || ("toggle".equals(t)
                        && !a.musicWantPlay)) {
                a.musicWantPlay = true;
                if ("music".equals(a.nowKind)
                        && a.currentSong() != null) {
                    if (a.player != null && a.player
                            .getPlaybackState()
                            == androidx.media3.common.Player
                                .STATE_IDLE)
                        a.playCurrent();
                    else if (a.player != null) a.player.play();
                }
            } else if ("pause".equals(t)
                    || "toggle".equals(t)) {
                a.musicWantPlay = false;
                try { a.player.pause(); }
                catch (Exception ignored) {}
            } else if ("next".equals(t) || "prev".equals(t)) {
                int count = (int) Math.max(1, Math.min(20,
                    ConnectCore.asLong(payload.get("count"), 1)));
                if ("next".equals(t)) {
                    a.qIndex = Math.min(a.queue.size() - 1,
                        a.qIndex + count);
                } else if (count == 1 && a.player != null
                        && a.player.getCurrentPosition() > 4000) {
                    a.player.seekTo(0);
                    count = 0;
                } else {
                    a.qIndex = Math.max(0, a.qIndex - count);
                }
                if (count > 0 && a.currentSong() != null) {
                    a.setMusicResume(0, a.currentSong().id);
                    a.musicWantPlay = true;
                    a.playCurrentFresh();
                }
            } else if ("seek".equals(t)) {
                long pos = Math.max(0, ConnectCore.asLong(
                    payload.containsKey("posMs")
                        ? payload.get("posMs")
                        : payload.get("positionMs"), 0));
                MainActivity.Song cur = a.currentSong();
                if (cur != null) a.setMusicResume(pos, cur.id);
                try {
                    if (a.player != null && a.player
                            .getPlaybackState()
                            != androidx.media3.common.Player
                                .STATE_IDLE)
                        a.player.seekTo(pos);
                } catch (Exception ignored) {}
            } else if ("shuffle".equals(t)) {
                a.shuffle = payload.containsKey("shuffle")
                    ? ConnectCore.asBool(payload.get("shuffle"))
                    : !a.shuffle;
                a.saveQueueState();
                a.refreshQueueViewsRemote();
            } else if ("repeat".equals(t)) {
                a.repeat = payload.containsKey("repeat")
                    ? (int) Math.max(0, Math.min(2,
                        ConnectCore.asLong(
                            payload.get("repeat"), 0)))
                    : (a.repeat + 1) % 3;
                a.saveQueueState();
                a.refreshQueueViewsRemote();
            } else if ("infinity".equals(t)) {
                boolean enabled = payload.containsKey("enabled")
                    ? ConnectCore.asBool(payload.get("enabled"))
                    : !a.prefs.getBoolean(
                        "set_autoplay_radio", true);
                a.prefs.edit().putBoolean("set_autoplay_radio",
                    enabled).apply();
            } else if ("queueAdd".equals(t)
                    || "queueRemove".equals(t)
                    || "queueMove".equals(t)
                    || "queueClearUpcoming".equals(t)
                    || "queueShuffle".equals(t)
                    || "queue".equals(t)) {
                if ("queueAdd".equals(t)) {
                    java.util.Map<String, Object> song =
                        ConnectCore.asMap(payload.get("song"));
                    if (song != null) {
                        song.put("manualQueue", Boolean.TRUE);
                        if (ConnectCore.asStr(
                                song.get("queueReason"))
                                .isEmpty())
                            song.put("queueReason",
                                "next".equals(ConnectCore.asStr(
                                    payload.get("position")))
                                    ? "Você colocou a seguir"
                                    : "Você adicionou à fila");
                    }
                }
                // HY320 tocando e o celular mexeu na fila:
                // lista, capa/titulo "a seguir" e vizinhas
                // redesenham na hora, sem pular nem reabrir.
                if (applyQueueResult(
                        ConnectCore.applyQueueCommand(
                            queueAsGeneric(), a.qIndex, cmd)))
                    a.refreshQueueViewsRemote();
            } else if ("select".equals(t)
                    || "playSong".equals(t)) {
                boolean applied = applyQueueResult(
                    ConnectCore.applyQueueCommand(
                        queueAsGeneric(), a.qIndex, cmd));
                if (!applied) {
                    // Sem fila no payload e indice fora: tenta
                    // pelo songId na fila atual.
                    int idx = queueIndexFromPayload(payload);
                    if (idx >= 0 && idx < a.queue.size()) {
                        a.qIndex = idx;
                        applied = true;
                    }
                }
                if (applied && a.currentSong() != null) {
                    a.queueContextSeed = a.currentSong();
                    a.setMusicResume(0, a.currentSong().id);
                    a.musicWantPlay = true;
                    a.setNowKind("music");
                    a.playCurrentFresh();
                }
            }
            // Tipo desconhecido: ack confirma sem aplicar.
        } catch (Exception ignored) {
        } finally { msBypass--; }
        a.refreshPlayerBar();
        // Confirmado: sessao com ack + volume + fila nova.
        publishCommandAck(s);
        return true;
    }
    void applyRemoteVolume(java.util.Map<String, Object> payload) {
        try {
            AudioManager am = (AudioManager) a.getSystemService(
                Context.AUDIO_SERVICE);
            if (am == null) return;
            int max = am.getStreamMaxVolume(
                AudioManager.STREAM_MUSIC);
            if (max <= 0) return;
            int cur = am.getStreamVolume(
                AudioManager.STREAM_MUSIC);
            double currentPercent = cur * 100.0 / max;
            // Canonico e legado viram percentual 0..100 aqui;
            // converte pra escala do stream do aparelho.
            double percent = ConnectCore.volumeAfterPercent(
                currentPercent, payload);
            int target = (int) Math.round(percent / 100.0 * max);
            java.util.Map<String, Object> canon =
                ConnectCore.canonicalPayload(
                    "volume", "volume", payload);
            if (!canon.containsKey("level")
                    && canon.containsKey("delta")
                    && ConnectCore.asDouble(
                        canon.get("delta"), 0) != 0
                    && target == cur)
                target = cur + (ConnectCore.asDouble(
                    canon.get("delta"), 0) > 0 ? 1 : -1);
            target = Math.max(0, Math.min(max, target));
            // Sem flag de UI: nada de painel do sistema
            // piscando no aparelho que esta tocando.
            am.setStreamVolume(AudioManager.STREAM_MUSIC,
                target, 0);
            android.util.Log.i("LilHub", "connect vol aplicado lvl="
                + Math.round(target * 100.0 / max));
        } catch (Exception ignored) {}
    }

    String nz(String s) { return s == null ? "" : s; }
    void toast(final String m) { a.ui.post(new Runnable() { public void run() { a.toast(m); } }); }
    void refreshSettings() {
        a.ui.post(new Runnable() { public void run() {
            if ("settings".equals(a.screen))
                a.showSettingsFromBackground();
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
            "plex_url", "vod_m3u_url", "tv_custom_m3u",
            // WOL/EPG: MAC do PC e URL que pode carregar
            // token na query sao segredo igual link pessoal.
            "wol_mac", "wol_relay_url", "epg_url"};
        for (String k : ks) SECRET_KEYS.add(k);
    }
    boolean deviceKey(String k) {
        // So deste aparelho: sessao, caches de rede/fonte/categoria
        // e avisos. Perfil ATIVO (taste_profile) viaja no pacote
        // so pra aparelho novo adotar (mergeActiveProfile): com
        // perfis reais neste aparelho, o ativo local vence e
        // trocar num aparelho NAO troca nos outros -- projetor
        // no Perfil A e celular no B sao independentes. A fila
        // salva sincroniza por perfil (queue_*_<profileId>).
        return k.equals("acct_owner")
            || k.equals("acct_delete_partial")
            || k.equals("sync_device_id")
            || k.startsWith("sync_") || k.startsWith("fb_")
            || k.startsWith("guest_") || k.startsWith("jam_src_")
            || k.startsWith("clipvid2_")
            || k.startsWith("remote_")
            || k.startsWith("oauth_") || k.startsWith("last_crash")
            // PIN do perfil infantil (hash/recuperacao/
            // tentativas) e erros de diagnostico: locais deste
            // aparelho e desta identidade, nunca sincronizam
            // nem entram em backup.
            || k.startsWith("kids_pin_") || k.startsWith("diag_")
            // Cache da biblioteca Trakt: so neste aparelho
            // (a config/token por perfil sincroniza; a lista
            // de titulos se busca de novo no outro aparelho).
            || ImportTraktCore.isTraktCacheKey(k)
            // Chave da conta e embrulhos (e2e_*): so neste
            // aparelho e nesta identidade, nunca sobem no
            // pacote nem entram em backup.
            || k.startsWith("e2e_")
            || k.startsWith("proxy_") || k.startsWith("upd_")
            || k.startsWith("goodsrc_") || k.startsWith("addons_defaults_")
            || k.startsWith("skip_cache_") || k.startsWith("catcache_")
            || k.equals("tv_dead_urls") || k.equals("tv_dead_map")
            || k.equals("movie_downloads") || k.equals("music_downloads")
            || k.equals("pluto_client_id") || k.equals("sc_client_id")
            || k.equals("epg_cache_at") || k.equals("epg_url_auto")
            || k.equals("sleep_deadline");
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
            {"s", "addons_deleted addons_v2 cine_last_source_v2 "
                + "epg_reminders "
                + "epg_url extra_manifests fastcine_manifest "
                + "followed_artists frost_manifest hero_seen history "
                + "jam_continue jam_favorites jam_mylist jelly_key "
                + "jelly_url liked lilhub_key_at lilhub_readded "
                + "lilhub_tombstones plex_token plex_url playlists "
                + "queue_profile_id queue_song_id queue_state "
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
            // crossfade_secs/eq_preset fora: sao os controles
            // legados migrados na abertura; se o sync os
            // reaplicasse depois, o fade/EQ antigos voltavam
            // escondidos brigando com os atuais.
            {"i", "eq_bass jam_aspect "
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
        // Fila salva por perfil: queue_state_<pid> etc.
        if ((k.startsWith("queue_state_")
                || k.startsWith("queue_song_id_"))
                && k.length() <= 90) return "s";
        if ((k.startsWith("queue_index_")
                || k.startsWith("queue_repeat_"))
                && k.length() <= 90) return "i";
        if ((k.startsWith("queue_pos_")
                || k.startsWith("queue_updated_at_"))
                && k.length() <= 90) return "l";
        if (k.startsWith("queue_shuffle_")
                && k.length() <= 90) return "b";
        if (TvPlayerCore.isSurfacePresetKey(k)
                && k.length() <= 90) return "s";
        if (k.startsWith("taste_") && k.length() > 6
                && k.length() <= 80) return "s";
        if (k.startsWith("cine_finished_") && k.length() <= 80)
            return "s";
        // Curtidas/historico por perfil (liked_<pid> etc).
        if ((k.startsWith("liked_") || k.startsWith("history_"))
                && k.length() <= 90) return "s";
        // Bloco 2 por perfil: layout da home, historico de
        // TV (sem URL/cabecalho) e datas do historico.
        if ((k.startsWith("home_layout_")
                || k.startsWith("tv_history_")
                || k.startsWith("history_at_"))
                && k.length() <= 90) return "s";
        if (k.startsWith("skip_intro_") && k.length() <= 120)
            return "s";
        if (k.startsWith("tv_src_") && k.length() <= 40) return "b";
        if (k.startsWith("eq_custom_") && k.length() <= 20)
            return "i";
        // Legenda avancada por perfil: sub_size_<profileId> etc.
        // (o profileId pode ter hifen; teto igual ao da fila).
        if (k.startsWith("sub_size_") && k.length() <= 90)
            return "f";
        if ((k.startsWith("sub_bg_") || k.startsWith("sub_color_")
                || k.startsWith("sub_pos_")
                || k.startsWith("set_sub_default_"))
                && k.length() <= 90) return "i";
        if (k.startsWith("sub_offset_") && k.length() <= 90)
            return "l";
        // Trakt opcional por perfil: client ID/token (segredo,
        // regra acima), toggle e lista escolhida.
        if (ImportTraktCore.isTraktSecretKey(k)) return "s";
        if (k.startsWith("trakt_use_") && k.length() <= 90)
            return "b";
        if (k.startsWith("trakt_expires_") && k.length() <= 90)
            return "l";
        if (k.startsWith("trakt_list_") && k.length() <= 90)
            return "s";
        // Bloco 4 por perfil: tema e playlists importadas
        // (dono conferido no texto, Bloco4Core).
        if ((k.startsWith("bloco4_theme_")
                || k.startsWith("bloco4_imports_"))
                && k.length() <= 90) return "s";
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
    // Trakt opcional por perfil: client ID/token pessoais da
    // pessoa seguem a mesma regra dos outros tokens (cifrados
    // neste aparelho, sincronizam so na conta dela, fora de
    // backup sem segredos). Nenhum segredo embutido.
    static boolean isSecretKey(String k) {
        return SECRET_KEYS.contains(k)
            || ImportTraktCore.isTraktSecretKey(k);
    }
    static boolean isEncryptedKey(String k) {
        return ENCRYPTED_KEYS.contains(k)
            || ImportTraktCore.isTraktSecretKey(k);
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
        // PIN infantil acertado em qualquer fluxo (ex.: linha
        // de Ajustes que ja pediu) abre a mesma janela curta:
        // guardSensitive nao pede PIN dobrado em seguida.
        if (key.startsWith("kids_pin_try_")
                && "0|0".equals(a.prefs.getString(key, "")))
            kidsSensitiveUntil =
                System.currentTimeMillis() + 2 * 60 * 1000L;
        if (key.equals("lilhub_key_at")) return;
        boolean isList = key.equals("playlists")
            || key.startsWith("liked_")
            || key.startsWith("history_");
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
                if (!includeSecrets && isSecretKey(k)) continue;
                Object v = e.getValue();
                if (isEncryptedKey(k) && v instanceof String) {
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
    String editionName() {
        if (Edition.SECURE_ONLY) return "segura";
        return a.PHONE ? "phone" : "tv";
    }
    int jsonArrayLen(String key) {
        try {
            return new JSONArray(a.prefs.getString(key, "[]")).length();
        } catch (Exception e) { return 0; }
    }
    int jsonObjectLen(String key) {
        try {
            return new JSONObject(a.prefs.getString(key, "{}")).length();
        } catch (Exception e) { return 0; }
    }
    // Downloads prontos de verdade (indice + arquivo no
    // aparelho). Baixando/falhou nao conta como perda na
    // troca de assinatura. Retorna {filmes, musicas}.
    int[] countOfflineDownloads() {
        int movies = 0, songs = 0;
        try {
            JSONArray idx = movieIndex();
            File dir = movieDir();
            for (int i = 0; i < idx.length(); i++) {
                JSONObject o = idx.optJSONObject(i);
                if (o == null
                        || !"done".equals(o.optString("state", "done")))
                    continue;
                String name = o.optString("file");
                if (name.isEmpty() || name.contains("/")
                        || name.contains("\\") || name.contains(".."))
                    continue;
                File f = new File(dir, name);
                if (f.isFile() && f.length() > 0) movies++;
            }
        } catch (Exception ignored) {}
        try {
            JSONArray idx = a.musicDownloadIndex();
            for (int i = 0; i < idx.length(); i++) {
                JSONObject o = idx.optJSONObject(i);
                if (o == null
                        || !"done".equals(o.optString("state", "done")))
                    continue;
                if (a.isDownloaded(MainActivity.Song.fromJson(o)))
                    songs++;
            }
        } catch (Exception ignored) {}
        return new int[]{movies, songs};
    }
    // JSONObject/JSONArray -> Map/List puros, para o checksum
    // canonico do UpdateCore conferir igual na volta.
    Object jsonToPure(Object v) {
        try {
            if (v == null || v == JSONObject.NULL) return null;
            if (v instanceof JSONObject) {
                JSONObject o = (JSONObject) v;
                Map<String, Object> map = new HashMap<>();
                Iterator<String> it = o.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    map.put(k, jsonToPure(o.opt(k)));
                }
                return map;
            }
            if (v instanceof JSONArray) {
                JSONArray arr = (JSONArray) v;
                List<Object> list = new ArrayList<>();
                for (int i = 0; i < arr.length(); i++)
                    list.add(jsonToPure(arr.opt(i)));
                return list;
            }
            return v;
        } catch (Exception e) { return null; }
    }
    // Bundle v2 (Tempo A): metadados + contagens + sha256 do
    // data canonico. Importacao antiga (v1) continua aceita;
    // app antigo lendo v2 ignora os campos novos e usa data.
    JSONObject exportBundle(boolean includeSecrets) {
        JSONObject root = new JSONObject();
        try {
            JSONObject data = exportData(includeSecrets);
            int[] downloads = countOfflineDownloads();
            JSONObject counts = new JSONObject();
            counts.put("keys", data.length());
            counts.put("profiles", jsonArrayLen("taste_profiles_v2"));
            counts.put("liked", jsonArrayLen("liked"));
            counts.put("playlists", jsonObjectLen("playlists"));
            counts.put("continue", jsonArrayLen("jam_continue"));
            counts.put("addons", includeSecrets
                ? jsonArrayLen("addons_v2") : 0);
            counts.put("downloadsNotIncludedMovies", downloads[0]);
            counts.put("downloadsNotIncludedSongs", downloads[1]);
            root.put("app", "lilhub");
            root.put("version", 2);
            root.put("exportedAt", System.currentTimeMillis());
            root.put("appVersion", a.appVersionName());
            root.put("edition", editionName());
            root.put("includesSecrets", includeSecrets);
            root.put("counts", counts);
            root.put("sha256", UpdateCore.sha256Hex(
                UpdateCore.canonicalJson(jsonToPure(data))));
            root.put("data", data);
        } catch (Exception ignored) {}
        return root;
    }
    UpdateCore.BackupReport applyData(JSONObject data,
            boolean replace) {
        return applyData(data, replace, APPLY_ACCOUNT);
    }
    UpdateCore.BackupReport applyData(JSONObject data,
            boolean replace, int origin) {
        if (data == null) return new UpdateCore.BackupReport();
        int skinBefore = a.prefs.getInt("set_skin", 0);
        int accentBefore = a.prefs.getInt("set_accent", 0);
        String themeBefore = a.prefs.getString(
            Bloco4Core.themeKey(a.profilePart()), "");
        boolean coverBgBefore =
            a.prefs.getBoolean("set_music_cover_bg", true);
        int clipQBefore = a.prefs.getInt("set_clip_quality", 0);
        String profilesBefore = a.prefs.getString("taste_profiles_v2", "")
            + "|" + a.prefs.getString("taste_profile", "");
        String queueBefore = a.prefs.getString("queue_state", "")
            + a.prefs.getLong("queue_updated_at", 0);
        applyingRemote = true;
        UpdateCore.BackupReport report;
        try { report = applyDataInner(data, replace, origin); }
        finally { applyingRemote = false; }
        snapshotLists();
        boolean profilesChanged = !profilesBefore.equals(
            a.prefs.getString("taste_profiles_v2", "")
            + "|" + a.prefs.getString("taste_profile", ""));
        boolean queueChanged = !queueBefore.equals(
            a.prefs.getString("queue_state", "")
            + a.prefs.getLong("queue_updated_at", 0));
        // Fila nova da conta entra sem interromper o que toca
        // aqui -- e so se for a fila DESTE perfil: o legado
        // queue_state de outro perfil nao sequestra a fila
        // local (restoreQueueState confere o dono).
        boolean queueMine = a.savedQueueIsMine();
        if ((queueChanged || profilesChanged) && queueMine
                && !(a.nowKind.equals("music")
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
            || !a.prefs.getString(
                Bloco4Core.themeKey(a.profilePart()), "")
                .equals(themeBefore)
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
        if (profilesChanged) {
            a.fillHeaderAvatar();
            // Perfis da conta chegando no sync inicial:
            // saudacao atualiza e o seletor "Quem esta
            // assistindo?" pode aparecer (so na abertura).
            a.maybeShowProfilePickerAfterSync();
        }
        if ("settings".equals(a.screen))
            a.showSettingsFromBackground();
        else if (skinChanged || profilesChanged) {
            // Player expandido aberto: nao remonta a tela por
            // sync (perdia foco D-pad e engasgava o projetor);
            // atualiza no lugar.
            if (a.expandedOpen) {
                a.refreshPlayerBar();
                a.refreshExpanded();
            } else a.redrawCurrentScreen();
        }
        return report;
    }
    // Previa de importação: mesma decisao do apply, sem
    // aplicar nada. secretsOk explicito para a tela poder
    // mostrar os dois cenarios (com/sem addons e tokens).
    UpdateCore.BackupReport previewImport(JSONObject data,
            boolean secretsOk) {
        UpdateCore.BackupReport report =
            new UpdateCore.BackupReport();
        if (data == null) return report;
        Iterator<String> it = data.keys();
        while (it.hasNext()) {
            String k = it.next();
            report.add(UpdateCore.classifyBackupEntry(k,
                applyAllowType(k), jsonToPure(data.opt(k)),
                isSecretKey(k), secretsOk, deviceKey(k)));
        }
        return report;
    }
    UpdateCore.BackupReport applyDataInner(JSONObject data,
            boolean replace, int origin) {
        UpdateCore.BackupReport report =
            new UpdateCore.BackupReport();
        SharedPreferences.Editor ed = a.prefs.edit();
        if (replace) {
            for (String k : new ArrayList<>(a.prefs.getAll().keySet())) {
                if (deviceKey(k) || data.has(k)) continue;
                // Backup sem segredos nao apaga addons/tokens/links
                // pessoais que ja estao neste aparelho.
                if (isSecretKey(k)) continue;
                if (applyAllowType(k) == null) continue;
                ed.remove(k);
            }
        }
        boolean secretsOk = applySecretAllowed(origin);
        Iterator<String> it = data.keys();
        while (it.hasNext()) {
            String k = it.next();
            // Mesma decisao da previa (UpdateCore): relatorio
            // real de aplicadas/ignoradas, sem silencio.
            String reason = UpdateCore.classifyBackupEntry(k,
                applyAllowType(k), jsonToPure(data.opt(k)),
                isSecretKey(k), secretsOk, deviceKey(k));
            if (!"applied".equals(reason)) {
                report.add(reason); continue;
            }
            // Perfil ativo vindo da conta/servidor nao troca o
            // perfil deste aparelho quando ele ja tem perfis
            // reais (isolamento A x B). Importacao explicita
            // (replace) continua valendo.
            if ("taste_profile".equals(k) && !replace
                    && origin != APPLY_IMPORT) {
                String incoming = stampStr(data, k);
                String current = a.prefs.getString(
                    "taste_profile", "");
                boolean localReal = false;
                try {
                    localReal = !profilesDefaultOnly(new JSONArray(
                        a.prefs.getString(
                            "taste_profiles_v2", "[]")));
                } catch (Exception ignored) {}
                if (localReal && incoming != null
                        && !incoming.isEmpty()
                        && !incoming.equals(current)) {
                    report.add("device");
                    continue;
                }
            }
            JSONObject o = data.optJSONObject(k);
            String t = o.optString("t");
            Object v = o.opt("v");
            try {
                if (t.equals("s")) {
                    String sv = (String) v;
                    if (isEncryptedKey(k)) {
                        // Cifra de outro aparelho nao abre aqui:
                        // nao sobrescreve o token bom local.
                        if (sv.startsWith("enc1:")) {
                            report.add("secret"); continue;
                        }
                        putSecretPref(ed, k, sv);
                    } else ed.putString(k, sv);
                } else if (t.equals("b")) {
                    ed.putBoolean(k, (Boolean) v);
                } else if (t.equals("i")) {
                    ed.putInt(k, ((Number) v).intValue());
                } else if (t.equals("l")) {
                    ed.putLong(k, ((Number) v).longValue());
                } else if (t.equals("f")) {
                    ed.putFloat(k, ((Number) v).floatValue());
                } else if (t.equals("set")) {
                    JSONArray arr = o.optJSONArray("v");
                    Set<String> set = new HashSet<>();
                    for (int i = 0; i < arr.length(); i++) {
                        Object x = arr.opt(i);
                        if (x instanceof String
                                && ((String) x).length() <= 4096)
                            set.add((String) x);
                    }
                    ed.putStringSet(k, set);
                } else {
                    report.add("type"); continue;
                }
                report.add("applied");
            } catch (Exception e) {
                report.add("malformed");
            }
        }
        ed.apply();
        keyAtCache = null; // lilhub_key_at pode ter vindo do remoto
        fixActiveProfileAfterApply();
        a.taste = new Taste(a.prefs);
        a.likedIdCache = null;
        a.tvAll = null;
        return report;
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
            // Trakt vinculado e na conta: credencial vazia nao
            // apaga token guardado so por carimbo mais novo
            // (PC recem-atualizado com namespace zerado nao
            // desconecta a conta inteira). Desconectar de
            // verdade escreve vazio + trakt_use=false com
            // carimbo >= o do token: so esse vazio vence.
            // Espelho da guarda do merge.js do PC.
            {
                String[] credPrefixes = {"trakt_client_id_",
                    "trakt_token_", "trakt_refresh_"};
                Set<String> pids = new HashSet<>();
                for (JSONObject side
                        : new JSONObject[]{local, remote}) {
                    if (side == null) continue;
                    Iterator<String> kit = side.keys();
                    while (kit.hasNext()) {
                        String kk = kit.next();
                        for (String p : credPrefixes)
                            if (kk.startsWith(p)
                                    && kk.length() > p.length())
                                pids.add(kk.substring(p.length()));
                    }
                }
                for (String pid : pids) {
                    String tokenKey = "trakt_token_" + pid;
                    String lt = entryStr(local, tokenKey);
                    String rt = entryStr(remote, tokenKey);
                    if (lt.isEmpty() == rt.isEmpty()) continue;
                    JSONObject full = !lt.isEmpty()
                        ? local : remote;
                    JSONObject empty = !lt.isEmpty()
                        ? remote : local;
                    JSONObject emptyKeyAt = !lt.isEmpty()
                        ? rKeyAt : lKeyAt;
                    JSONObject fullKeyAt = !lt.isEmpty()
                        ? lKeyAt : rKeyAt;
                    JSONObject useEntry = empty == null ? null
                        : empty.optJSONObject(
                            "trakt_use_" + pid);
                    boolean disconnectIntent = useEntry != null
                        && !useEntry.optBoolean("v", true)
                        && (emptyKeyAt == null ? 0
                            : emptyKeyAt.optLong(
                                "trakt_use_" + pid, 0))
                            >= (fullKeyAt == null ? 0
                                : fullKeyAt.optLong(tokenKey, 0));
                    if (disconnectIntent) continue;
                    for (String p : new String[]{
                            "trakt_client_id_", "trakt_token_",
                            "trakt_refresh_", "trakt_expires_"}) {
                        String k = p + pid;
                        if (full != null && full.has(k))
                            out.put(k, full.opt(k));
                        else out.remove(k);
                    }
                }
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
            java.util.Set<String> unionKeys =
                new java.util.HashSet<String>(
                    java.util.Arrays.asList(UNION_KEYS));
            for (JSONObject side : new JSONObject[]{local, remote}) {
                if (side == null) continue;
                Iterator<String> kit = side.keys();
                while (kit.hasNext()) {
                    String kk = kit.next();
                    if (kk.startsWith("liked_")
                            || kk.startsWith("history_"))
                        unionKeys.add(kk);
                }
            }
            for (String k : unionKeys) {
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
            // Legado leva o dono (queue_profile_id) junto; a fila
            // por perfil (queue_*_<pid>) mescla perfil a perfil,
            // entao o B do celular nao apaga o A do projetor.
            long lq = stampLong(local, "queue_updated_at");
            long rq = stampLong(remote, "queue_updated_at");
            JSONObject qsrc = rq > lq ? remote : local;
            String[] qkeys = {"queue_state", "queue_index", "queue_pos",
                "queue_song_id", "queue_updated_at", "queue_shuffle",
                "queue_repeat", "queue_profile_id"};
            for (String qk : qkeys)
                if (qsrc != null && qsrc.has(qk)) out.put(qk, qsrc.opt(qk));
            java.util.Set<String> queueProfiles =
                new java.util.HashSet<String>();
            for (JSONObject side : new JSONObject[]{local, remote}) {
                if (side == null) continue;
                Iterator<String> qit = side.keys();
                while (qit.hasNext()) {
                    String k = qit.next();
                    if (k.startsWith("queue_updated_at_")
                            && k.length() > 17)
                        queueProfiles.add(k.substring(17));
                }
            }
            String[] qbase = {"queue_state", "queue_index",
                "queue_pos", "queue_song_id", "queue_updated_at",
                "queue_shuffle", "queue_repeat"};
            for (String pid : queueProfiles) {
                long lp = stampLong(local,
                    "queue_updated_at_" + pid);
                long rp = stampLong(remote,
                    "queue_updated_at_" + pid);
                JSONObject src = rp > lp ? remote : local;
                for (String qb : qbase) {
                    String k = qb + "_" + pid;
                    if (src != null && src.has(k))
                        out.put(k, src.opt(k));
                }
            }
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
            // Ultima fonte: uniao entrada a entrada (perfil/
            // obra/episodio/modo), nao LWW na lista inteira.
            JSONArray lastSrc = mergeCineLastSource(local,
                remote, profTomb);
            if (lastSrc != null) {
                JSONObject o = new JSONObject();
                o.put("t", "s"); o.put("v", lastSrc.toString());
                out.put("cine_last_source_v2", o);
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
        // Perfil infantil nunca e generico: a restricao nao
        // pode perder o merge pra versao antiga sem a flag.
        if (o.optBoolean("kids", false)) return false;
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
            // Isolamento estrito: aparelho com perfis reais
            // mantem o perfil ativo dele. O da conta so entra
            // em aparelho de fabrica (primeiro login), que era
            // o pedido original -- trocar no celular nao pode
            // derrubar o projetor tocando em outro perfil.
            if (!lDef && la != null && !la.isEmpty()) pick = la;
            else if (lDef && !rDef && ra != null && !ra.isEmpty())
                pick = ra;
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
    String entryStr(JSONObject data, String key) {
        try {
            JSONObject o = data == null ? null
                : data.optJSONObject(key);
            return o == null ? "" : o.optString("v", "");
        } catch (Exception e) { return ""; }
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
    // Descritor da ultima fonte (cine_last_source_v2), mesma
    // regra do PC (merge.js): whitelist de campos, SEM url
    // nem headers -- pacote de fora nao injeta link nem
    // credencial aqui. Perfil apagado sai pela lapide.
    JSONObject cleanLastSourceEntry(JSONObject e) {
        try {
            if (e == null) return null;
            String profile = CineSourceCore.scrubSourceField(
                e.optString("profile"), 80);
            String id = CineSourceCore.scrubSourceField(
                e.optString("id"), 120);
            String origin = CineSourceCore.scrubSourceField(
                e.optString("origin"), 80);
            if (profile.isEmpty() || id.isEmpty()
                    || origin.isEmpty()) return null;
            boolean titleScope = e.optInt("season") < 0;
            String hash = e.optString("infoHash").trim()
                .toLowerCase(Locale.ROOT);
            JSONObject o = new JSONObject();
            o.put("profile", profile);
            o.put("id", id);
            o.put("type", "series".equals(e.optString("type"))
                ? "series" : "movie");
            o.put("season", titleScope ? -1
                : Math.max(0, e.optInt("season")));
            o.put("episode", titleScope ? -1
                : Math.max(0, e.optInt("episode")));
            o.put("mode", "leg".equals(e.optString("mode"))
                ? "leg" : "dub");
            o.put("origin", origin);
            o.put("name", titleScope ? ""
                : CineSourceCore.scrubSourceField(
                    e.optString("name"), 160));
            o.put("title", titleScope ? ""
                : CineSourceCore.scrubSourceField(
                    e.optString("title"), 240));
            o.put("infoHash", !titleScope
                    && CineSourceCore.validInfoHash(hash)
                ? hash : "");
            o.put("fileIdx", titleScope ? -1
                : e.optInt("fileIdx", -1));
            String q = e.optString("quality");
            o.put("quality", q.equals("4K") || q.equals("1080p")
                    || q.equals("720p") || q.equals("480p")
                ? q : "other");
            o.put("updatedAt",
                Math.max(0, e.optLong("updatedAt")));
            return o;
        } catch (Exception ex) { return null; }
    }
    JSONArray mergeCineLastSource(JSONObject local,
            JSONObject remote, JSONObject profTomb) {
        JSONArray la = songArray(local, "cine_last_source_v2");
        JSONArray ra = songArray(remote, "cine_last_source_v2");
        if (la == null && ra == null) return null;
        try {
            java.util.Map<String, JSONObject> byKey =
                new java.util.LinkedHashMap<>();
            for (JSONArray arr : new JSONArray[]{la, ra}) {
                if (arr == null) continue;
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject e = cleanLastSourceEntry(
                        arr.optJSONObject(i));
                    if (e == null) continue;
                    if (profTomb != null && profTomb.optLong(
                            e.optString("profile"), 0)
                            > e.optLong("updatedAt")) continue;
                    String k = e.optString("profile") + "|"
                        + e.optString("id") + "|"
                        + e.optInt("season") + "|"
                        + e.optInt("episode") + "|"
                        + e.optString("mode");
                    JSONObject cur = byKey.get(k);
                    if (cur == null || e.optLong("updatedAt")
                            >= cur.optLong("updatedAt"))
                        byKey.put(k, e);
                }
            }
            List<JSONObject> all =
                new ArrayList<>(byKey.values());
            Collections.sort(all, new Comparator<JSONObject>() {
                public int compare(JSONObject a, JSONObject b) {
                    long d = b.optLong("updatedAt")
                        - a.optLong("updatedAt");
                    return d > 0 ? 1 : d < 0 ? -1 : 0;
                } });
            JSONArray out = new JSONArray();
            java.util.Map<String, Integer> perProfile =
                new HashMap<>();
            for (JSONObject e : all) {
                String p = e.optString("profile");
                int n = perProfile.containsKey(p)
                    ? perProfile.get(p) + 1 : 1;
                perProfile.put(p, n);
                if (n <= 80 && out.length() < 240) out.put(e);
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
                    // Chave por perfil+obra+episodio, SEM titulo:
                    // titulo PT muda entre aparelhos e a mesma
                    // obra virava duas entradas (a velha podia
                    // voltar o filme pro comeco). imdb/id casam
                    // tmdb x tt; titulo so sem id nenhum.
                    String k = CineResumeCore.mergeKey(
                        o.optString("profile"), o.optString("id"),
                        o.optString("imdbId"), o.optString("type"),
                        PtMeta.norm(o.optString("origTitle",
                            o.optString("title"))),
                        o.optInt("season"), o.optInt("episode"));
                    JSONObject old = byKey.get(k);
                    // Mais recente vence (nao a maior posicao): se a
                    // pessoa voltou atras no outro aparelho, vale isso.
                    if (old == null || CineResumeCore.newerWins(
                            o.optLong("updatedAt"), o.optLong("pos"),
                            old.optLong("updatedAt"), old.optLong("pos")))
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
        final long gen = accountGeneration;
        final String uid = currentUid();
        a.net.execute(new Runnable() { public void run() {
            try {
                Resp g = http(base + "/sync", "GET", null, null, bearer(token));
                if (!stillCurrent(gen, uid)) return;
                if (g.code != 200) { toast("Sync falhou (servidor " + g.code + ")."); return; }
                JSONObject remote = new JSONObject(g.body);
                JSONObject remoteData = remote.optJSONObject("data");
                long remoteAt = parseIso(remote.optString("updatedAt"));
                long localAt = a.prefs.getLong("sync_updated_at", 0);
                JSONObject local = exportData(false);
                JSONObject merged = remoteData == null ? local
                    : mergeData(local, remoteData, remoteAt > localAt);
                final JSONObject fMerged = merged;
                a.ui.post(new Runnable() { public void run() {
                    if (stillCurrent(gen, uid))
                        applyData(fMerged, false, APPLY_SERVER);
                }});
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
    // ---------- Tempo A: preparo pra troca de assinatura ----
    // Marca so apos confirmacao real: sync da conta concluido
    // ou backup exportado e fechado sem erro. Prefixo guest_
    // e deviceKey: nao exporta, nao sincroniza, nao finge
    // preparo na instalacao nova.
    boolean guestMigrationReady() {
        return a.prefs.getBoolean("guest_migration_ready", false);
    }
    void markGuestMigrationReady(String how) {
        if (!"conta".equals(how) && !"backup".equals(how)) return;
        a.prefs.edit()
            .putBoolean("guest_migration_ready", true)
            .putLong("guest_migration_ready_at",
                System.currentTimeMillis())
            .putString("guest_migration_ready_how", how)
            .apply();
    }
    boolean hasLocalDataToProtect() {
        if (jsonArrayLen("liked") > 0
                || jsonArrayLen("history") > 0
                || jsonArrayLen("jam_continue") > 0
                || jsonArrayLen("jam_mylist") > 0
                || jsonArrayLen("jam_favorites") > 0
                || jsonArrayLen("tv_favorites") > 0
                || jsonArrayLen("addons_v2") > 0
                || jsonObjectLen("playlists") > 0)
            return true;
        int[] downloads = countOfflineDownloads();
        return downloads[0] + downloads[1] > 0;
    }
    // UI do aviso de troca de assinatura removida (assinatura
    // definitiva): nada aparece pra pessoa. O preparo interno
    // continua igual -- markGuestMigrationReady e os dados
    // guest_migration_* nao sao apagados nem alterados.
    void maybeShowGuestMigrationNotice() {}
    String ensureGuestId() {
        String id = a.prefs.getString("guest_id", "");
        if (id.isEmpty()) {
            id = "convidado-" + java.util.UUID.randomUUID().toString();
            a.prefs.edit().putString("guest_id", id).apply();
        }
        return id;
    }
    void enterAsGuest() {
        // Entrar como convidado troca a identidade e sai do
        // perfil infantil: PIN antes (cancelar fica no login).
        guardSensitive(new Runnable() { public void run() {
            enterAsGuestNow();
        }});
    }
    void enterAsGuestNow() {
        String id = ensureGuestId();
        // Convidado isolado: nao herda dado nem sessao da conta
        // anterior (ela fica no cofre/nuvem dela) e nao sobe
        // nada pra nuvem nem entra no Connect.
        transitionToOwner("guest:" + id, false);
        toast("Você entrou como convidado.");
        closeLoginModal();
    }
    void exitGuest() {
        // Sai do convidado sem apagar nada: os dados dele ficam
        // no cofre do convidado neste aparelho; entrar como
        // convidado de novo retoma o mesmo ID e os dados.
        // A tela ativa volta zerada pro portao de login.
        transitionToOwner("", false);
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
        if (msg.contains("INVALID_IDP_RESPONSE")
                || msg.contains("FEDERATED_USER_ID_ALREADY_LINKED")
                || msg.contains("Unable to verify"))
            return "Não consegui confirmar sua conta. Tente de novo.";
        if (msg.contains("TOO_MANY_ATTEMPTS")) return "Muitas tentativas. Espere um pouco.";
        if (msg.contains("INVALID_EMAIL")) return "E-mail inválido.";
        if (msg.contains("API key not valid") || r.code == 400 && msg.contains("API_KEY"))
            return "Não consegui entrar agora. Tente de novo em instantes.";
        return "Não consegui entrar agora. Tente de novo em instantes.";
    }
    // Codigo de erro do Firebase so pro log (nunca token/senha):
    // distingue provedor desligado de token recusado sem expor
    // termo tecnico na tela.
    String firebaseErrorCode(Resp r) {
        try {
            JSONObject o = new JSONObject(r.body);
            JSONObject err = o.optJSONObject("error");
            String msg = err == null ? o.optString("error")
                : err.optString("message");
            return "http=" + r.code + " " + msg;
        } catch (Exception e) { return "http=" + r.code; }
    }
    void firebaseSaveSession(JSONObject o, String provider) {
        String idToken = o.optString("idToken", o.optString("id_token"));
        String refresh = o.optString("refreshToken", o.optString("refresh_token"));
        long expires = o.optLong("expiresIn", o.optLong("expires_in", 3600));
        String newUid = o.optString("localId",
            o.optString("user_id", ""));
        // Troca de conta (ou primeiro login): isola ANTES de
        // gravar a sessao nova, pra sync nenhum misturar os
        // dados da identidade anterior na conta nova.
        // Convidado -> conta leva os dados do convidado.
        if (!newUid.isEmpty() && !newUid.equals(currentUid()))
            transitionToOwner("uid:" + newUid, true);
        SharedPreferences.Editor ed = a.prefs.edit();
        ed.putString("fb_uid", newUid.isEmpty()
            ? a.prefs.getString("fb_uid", "") : newUid);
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
    // Estado da tela de login: erro/aviso aparece NA tela (linha
    // fixa no painel), nunca so num toast que some -- foi assim
    // que o "nao funciona" do Google ficou sem pista nenhuma.
    TextView loginStatusView;
    LinearLayout googleBtnView;
    TextView googleBtnLabel;
    boolean googleBusy = false;
    int googleAttempt = 0;
    void loginStatus(final String msg, final boolean error) {
        if (error) android.util.Log.w("LilHub", "login: " + msg);
        a.ui.post(new Runnable() { public void run() {
            TextView v = loginStatusView;
            if (v != null && v.isShown()) {
                v.setText(msg);
                v.setTextColor(error ? 0xFFFF9E9E : MainActivity.GREEN);
                v.setVisibility(View.VISIBLE);
            } else toast(msg);
        }});
    }
    void loginError(String msg) { loginStatus(msg, true); }
    void loginInfo(String msg) { loginStatus(msg, false); }
    void setGoogleBusy(final boolean busy) {
        googleBusy = busy;
        a.ui.post(new Runnable() { public void run() {
            if (googleBtnLabel != null)
                googleBtnLabel.setText(busy
                    ? "Abrindo contas do Google…"
                    : "Continuar com Google");
            if (googleBtnView != null) {
                googleBtnView.setEnabled(!busy);
                googleBtnView.setAlpha(busy ? 0.65f : 1f);
            }
        }});
    }
    // "G" multicolor desenhado (logo oficial, sem glyph/emoji):
    // quatro arcos nas cores do Google + a barra azul do meio.
    class GoogleGView extends View {
        final android.graphics.Paint paint =
            new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        GoogleGView() {
            super(a);
            paint.setStyle(android.graphics.Paint.Style.STROKE);
            paint.setStrokeCap(android.graphics.Paint.Cap.BUTT);
            setContentDescription("Google");
        }
        protected void onMeasure(int wSpec, int hSpec) {
            int sz = a.s(46);
            setMeasuredDimension(sz, sz);
        }
        protected void onDraw(android.graphics.Canvas c) {
            float size = Math.min(getWidth(), getHeight());
            // Sem escala de Canvas aqui: traco proporcional ao
            // tamanho da View, uma vez so. Reset explicito pra
            // estilo/cap nao vazarem entre desenhos.
            paint.reset();
            paint.setFlags(android.graphics.Paint.ANTI_ALIAS_FLAG);
            paint.setStyle(android.graphics.Paint.Style.STROKE);
            paint.setStrokeCap(android.graphics.Paint.Cap.BUTT);
            paint.setStrokeJoin(android.graphics.Paint.Join.MITER);
            float w = size * 0.235f;
            float r = (size - w) / 2f;
            float cx = getWidth() / 2f, cy = getHeight() / 2f;
            android.graphics.RectF oval = new android.graphics.RectF(
                cx - r, cy - r, cx + r, cy + r);
            paint.setStrokeWidth(w);
            // Vermelho (topo), amarelo (esquerda), verde (baixo),
            // azul (direita): angulos do canvas, 0 = leste.
            paint.setColor(0xFFEA4335); c.drawArc(oval, 180, 132, false, paint);
            paint.setColor(0xFFFBBC05); c.drawArc(oval, 128, 54, false, paint);
            paint.setColor(0xFF34A853); c.drawArc(oval, 38, 92, false, paint);
            paint.setColor(0xFF4285F4); c.drawArc(oval, -48, 88, false, paint);
            // Barra horizontal azul do centro ate a borda direita.
            paint.setStyle(android.graphics.Paint.Style.FILL);
            c.drawRect(cx, cy - w / 2f, cx + r + w / 2f, cy + w / 2f, paint);
            paint.setStyle(android.graphics.Paint.Style.STROKE);
        }
    }
    // Botao Google oficial em largura total: branco no celular;
    // na TV a variante escura oficial, porque o anel de foco do
    // controle e branco e sumiria num botao branco.
    LinearLayout googleButton() {
        LinearLayout btn = a.row();
        btn.setGravity(Gravity.CENTER);
        btn.setBackground(a.roundStroke(
            a.PHONE ? 0xFFFFFFFF : 0xFF1F1F1F, 40,
            a.PHONE ? 0xFFDADCE0 : 0xFF5F6368, 2));
        a.pad(btn, 30, 16, 30, 16);
        btn.addView(new GoogleGView(), a.lp(a.s(46), a.s(46)));
        googleBtnLabel = a.tv("Continuar com Google", 16,
            a.PHONE ? 0xFF1F1F1F : 0xFFFFFFFF, true);
        googleBtnLabel.setGravity(Gravity.CENTER);
        btn.addView(googleBtnLabel, a.lpM(-2, -2, 18, 0, 0, 0));
        a.focusable(btn, a.PHONE ? 0xFFFFFFFF : 0xFF1F1F1F, 40);
        btn.setContentDescription("Continuar com Google");
        btn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { firebaseGoogleAuth(); } });
        googleBtnView = btn;
        return btn;
    }
    // Link de texto simples, sem pilula/fundo (Esqueceu a senha,
    // Mostrar senha, Criar conta): fundo transparente, so o
    // anel de foco da TV e o toque aparecem.
    TextView loginLink(String text, int color) {
        TextView v = a.tv(text, 14, color, true);
        v.setBackground(a.round(0x00000000, 40));
        a.pad(v, 10, 10, 10, 10);
        a.focusable(v, 0x00000000, 40);
        return v;
    }
    void showLoginModal(final boolean register) {
        // Trocar/criar conta no perfil infantil pede PIN.
        // No portao (sem sessao) nao: e a unica entrada e
        // cancelar prenderia a familia fora do app.
        if (!(loginGateActive && loginRequired())
                && a.kidsActive()
                && System.currentTimeMillis()
                    >= kidsSensitiveUntil) {
            guardSensitive(new Runnable() {
                public void run() { showLoginModalNow(register); }
            });
            return;
        }
        showLoginModalNow(register);
    }
    void showLoginModalNow(final boolean register) {
        // Tela nova de login: resposta atrasada da tentativa
        // anterior (e-mail/Google) nao entra por cima.
        loginAttempt++;
        final boolean gate = loginGateActive && loginRequired();
        android.widget.FrameLayout fr = new android.widget.FrameLayout(a);
        // Portao: fundo opaco cobrindo tudo, nada da home atras.
        // No celular, fundo aurora do app em vez de preto chapado
        // (o card nao fica flutuando num vazio enorme).
        if (gate && a.PHONE) fr.setBackground(a.auroraBg());
        else fr.setBackgroundColor(gate ? MainActivity.BG : 0xB3000000);
        if (gate) sealGateFrame(fr);
        LinearLayout panel = a.col();
        panel.setClickable(true);
        panel.setBackground(a.PHONE ? a.glassDark(36)
            : a.settingsGrad(MainActivity.CARD2, MainActivity.BG, 26));
        if (a.PHONE) a.pad(panel, 36, 30, 36, 32);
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
        TextView title = a.tv(register ? "Criar conta" : "Entrar",
            30, MainActivity.TXT, true);
        title.setGravity(Gravity.CENTER);
        panel.addView(title, a.lpM(-1, -2, 0, 14, 0, 6));
        TextView sub = a.tv(gate
            ? "Guarde seus favoritos e continue de onde parou "
                + "em qualquer aparelho."
            : "Suas coisas iguais no celular e no projetor.",
            14, MainActivity.MUT, false);
        sub.setGravity(Gravity.CENTER);
        panel.addView(sub, a.lpM(-1, -2, 0, 0, 0, 26));
        // Linha de erro/aviso fixa: nasce escondida, qualquer
        // falha de login escreve aqui (e no log), nunca some.
        loginStatusView = a.tv("", 14, 0xFFFF9E9E, true);
        loginStatusView.setGravity(Gravity.CENTER);
        loginStatusView.setVisibility(View.GONE);
        panel.addView(loginStatusView, a.lpM(-1, -2, 0, 0, 0, 18));
        // Google primeiro, largura total: um toque e a lista de
        // contas do aparelho abre (celular) ou o codigo (TV).
        panel.addView(googleButton(), a.lpM(-1, -2, 0, 0, 0, 14));
        if (!a.PHONE) {
            TextView qrBtn = a.tv("{qr}  Entrar pelo celular", 16,
                MainActivity.TXT, true);
            qrBtn.setGravity(Gravity.CENTER);
            a.pad(qrBtn, 30, 16, 30, 16);
            qrBtn.setBackground(a.roundStroke(0x2EFFFFFF, 40,
                0x33FFFFFF, 2));
            a.focusable(qrBtn, MainActivity.CARD2, 40);
            qrBtn.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { startQrLogin(); } });
            panel.addView(qrBtn, a.lpM(-1, -2, 0, 0, 0, 14));
        }
        // divisor + e-mail
        LinearLayout div = a.row();
        div.setGravity(Gravity.CENTER_VERTICAL);
        View line1 = new View(a);
        line1.setBackgroundColor(0x33FFFFFF);
        div.addView(line1, a.lpM(0, a.s(2), 0, 0, 18, 0));
        ((LinearLayout.LayoutParams) line1.getLayoutParams()).weight = 1;
        div.addView(a.tv("ou com e-mail", 14, MainActivity.MUT, true));
        View line2 = new View(a);
        line2.setBackgroundColor(0x33FFFFFF);
        div.addView(line2, a.lpM(0, a.s(2), 18, 0, 0, 0));
        ((LinearLayout.LayoutParams) line2.getLayoutParams()).weight = 1;
        panel.addView(div, a.lpM(-1, -2, 0, 8, 0, 22));
        final EditText emailEt = loginField("Seu e-mail", false);
        emailEt.setText(a.prefs.getString("fb_email", ""));
        emailEt.setSelection(emailEt.getText().length());
        emailEt.setImeOptions(android.view.inputmethod.EditorInfo
            .IME_ACTION_NEXT);
        panel.addView(emailEt, a.lpM(-1, -2, 0, 0, 0, 14));
        final EditText passEt = loginField("Sua senha", true);
        passEt.setImeOptions(android.view.inputmethod.EditorInfo
            .IME_ACTION_DONE);
        panel.addView(passEt, a.lpM(-1, -2, 0, 0, 0, 4));
        // Mostrar senha (esquerda) e Esqueceu a senha (direita),
        // links de texto na mesma linha, sem pilula solta.
        LinearLayout links = a.row();
        links.setGravity(Gravity.CENTER_VERTICAL);
        final TextView showPass = loginLink("Mostrar senha",
            MainActivity.MUT);
        showPass.setOnClickListener(new View.OnClickListener() {
            boolean shown = false;
            public void onClick(View v) {
                shown = !shown;
                int pos = passEt.getSelectionStart();
                passEt.setTransformationMethod(shown ? null
                    : PasswordTransformationMethod.getInstance());
                if (pos >= 0) passEt.setSelection(
                    Math.min(pos, passEt.getText().length()));
                showPass.setText(shown ? "Esconder senha"
                    : "Mostrar senha");
            }});
        links.addView(showPass);
        LinearLayout lsp = a.col();
        links.addView(lsp, a.lpM(0, 1, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) lsp.getLayoutParams()).weight = 1;
        if (!register) {
            TextView forgot = loginLink("Esqueceu a senha",
                MainActivity.GREEN);
            forgot.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    String email = emailEt.getText().toString().trim();
                    if (email.isEmpty() || !email.contains("@")) {
                        loginError("Digite seu e-mail primeiro.");
                        emailEt.requestFocus(); return;
                    }
                    a.prefs.edit().putString("fb_email", email).apply();
                    firebaseResetPasswordWith(email);
                }});
            links.addView(forgot);
        }
        panel.addView(links, a.lpM(-1, -2, 0, 0, 0, 16));
        TextView main = a.tv(register ? "Criar conta" : "Entrar",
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
                    loginError("Digite seu e-mail.");
                    emailEt.requestFocus(); return;
                }
                if (pass.length() < 6) {
                    loginError("Senha precisa de pelo menos 6 caracteres.");
                    passEt.requestFocus(); return;
                }
                a.prefs.edit().putString("fb_email", email).apply();
                firebaseEmailAuthWith(email, pass, register);
            }});
        panel.addView(main, a.lpM(-1, -2, 0, 0, 0, 18));
        // Enter no teclado da senha = tocar em Entrar.
        final TextView mainRef = main;
        passEt.setOnEditorActionListener(
            new TextView.OnEditorActionListener() {
                public boolean onEditorAction(TextView v, int actionId,
                        KeyEvent event) {
                    if (actionId == android.view.inputmethod
                            .EditorInfo.IME_ACTION_DONE) {
                        mainRef.performClick();
                        return true;
                    }
                    return false;
                }});
        TextView toggle = loginLink(register
            ? "Já tem conta? Entrar" : "Primeira vez? Criar conta",
            MainActivity.GREEN);
        toggle.setGravity(Gravity.CENTER);
        toggle.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX,
            15 * a.S * 1.9f);
        toggle.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { showLoginModal(!register); } });
        panel.addView(toggle, a.lpM(-1, -2, 0, 0, 0, gate ? 16 : 0));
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
            panel.addView(guest, a.lpM(-1, -2, 0, 0, 0, 10));
            TextView guestNote = a.tv("Convidado entra na hora, sem "
                + "conta. Suas coisas ficam só neste aparelho.",
                13, MainActivity.MUT, false);
            guestNote.setGravity(Gravity.CENTER);
            panel.addView(guestNote, a.lpM(-1, -2, 0, 0, 0, 0));
        }
        if (a.PHONE) {
            // Rolavel e centrado: em tela baixa/paisagem nada
            // corta; em retrato o card fica no meio, sem vazio
            // enorme dentro dele.
            ScrollView sv = new ScrollView(a);
            sv.setFillViewport(true);
            sv.setVerticalScrollBarEnabled(false);
            LinearLayout wrap = a.col();
            wrap.setGravity(Gravity.CENTER_VERTICAL);
            wrap.addView(panel, a.lpM(-1, -2, 0, 0, 0, 0));
            sv.addView(wrap, new android.widget.FrameLayout
                .LayoutParams(-1, -2));
            android.widget.FrameLayout.LayoutParams mp =
                new android.widget.FrameLayout.LayoutParams(-1, -1);
            mp.setMargins(a.s(24), a.s(24), a.s(24), a.s(24));
            fr.addView(sv, mp);
        } else {
            android.widget.FrameLayout.LayoutParams mp =
                new android.widget.FrameLayout.LayoutParams(a.s(780), -2);
            mp.gravity = Gravity.CENTER;
            fr.addView(panel, mp);
        }
        a.overlayKind = gate ? "loginGate" : "login";
        a.showOverlay(fr);
        if (!a.PHONE) a.ui.post(new Runnable() { public void run() {
            // Controle: seletor nasce visivel no botao principal.
            if (googleBtnView != null) googleBtnView.requestFocus();
        }});
        // Celular: sem foco automatico no e-mail (abriria o
        // teclado por cima da tela sem a pessoa pedir).
    }
    EditText loginField(String hint, boolean password) {
        EditText et = new EditText(a);
        et.setHint(hint);
        // Contraste de verdade: dica clara, borda visivel e
        // fundo um tom acima do painel (antes cinza apagado).
        et.setHintTextColor(0xFFB8B8B8);
        et.setTextColor(MainActivity.TXT);
        et.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX,
            17 * a.S * 1.9f);
        et.setSingleLine(true);
        et.setBackground(a.roundStroke(0x1AFFFFFF, 18, 0x59FFFFFF, 2));
        a.pad(et, 24, 20, 24, 20);
        et.setOnFocusChangeListener(new View.OnFocusChangeListener() {
            public void onFocusChange(View v, boolean focused) {
                v.setBackground(a.roundStroke(0x1AFFFFFF, 18,
                    focused ? MainActivity.GREEN : 0x59FFFFFF,
                    focused ? 3 : 2));
            }});
        if (password) {
            et.setInputType(InputType.TYPE_CLASS_TEXT
                | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            et.setTransformationMethod(
                PasswordTransformationMethod.getInstance());
            et.setAutofillHints(View.AUTOFILL_HINT_PASSWORD);
        } else {
            et.setInputType(InputType.TYPE_CLASS_TEXT
                | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
            et.setAutofillHints(View.AUTOFILL_HINT_EMAIL_ADDRESS);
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
                } else {
                    // Entrou/trocou de conta ou convidado:
                    // patch notes da versao, depois seletor.
                    a.maybeShowPatchNotesThenProfile();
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
                a.settingsFocusTag = "set_cat9";
                a.showSettings();
            }
            // Login/troca de conta fora do portao (Ajustes):
            // mesmo seletor, uma vez por escopo no processo.
            a.maybeShowProfilePicker();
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
        // Aprovar login da conta em outro aparelho e acao
        // de conta: PIN no perfil infantil.
        guardSensitive(new Runnable() { public void run() {
            showQrApproveModalNow(uri);
        }});
    }
    void showQrApproveModalNow(final Uri uri) {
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
            loginError("O login ainda não está liberado nesta versão.");
            return;
        }
        loginInfo(register ? "Criando conta…" : "Entrando…");
        final int attempt = ++loginAttempt;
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
                if (attempt != loginAttempt) return;
                if (r.code == 200 && !o.optString("idToken").isEmpty()) {
                    firebaseSaveSession(o, "password");
                    toast(register ? "Conta criada. Guardando suas coisas…"
                        : "Bem-vindo de volta!");
                    closeLoginModal();
                    firebaseSyncNow(true);
                } else {
                    android.util.Log.w("LilHub", "login e-mail: "
                        + firebaseErrorCode(r));
                    loginError(firebaseError(r));
                }
            } catch (Exception e) {
                loginError("Sem internet agora. Tente de novo.");
            }
            refreshSettings();
        }});
    }
    void firebaseResetPasswordWith(final String email) {
        if (!firebaseConfigured()) {
            loginError("O login ainda não está liberado nesta versão.");
            return;
        }
        loginInfo("Enviando e-mail pra trocar a senha…");
        a.net.execute(new Runnable() { public void run() {
            try {
                JSONObject body = new JSONObject();
                body.put("requestType", "PASSWORD_RESET");
                body.put("email", email);
                Resp r = http("https://identitytoolkit.googleapis.com/v1/"
                    + "accounts:sendOobCode?key="
                    + a.enc(fbCfg("fb_api_key")), "POST",
                    body.toString(), "application/json", null);
                if (r.code == 200)
                    loginInfo("Enviamos um e-mail para você "
                        + "trocar a senha. Trocar a senha não "
                        + "apaga suas coisas deste aparelho nem "
                        + "abre a nuvem protegida: guarde seu "
                        + "código de recuperação.");
                else {
                    android.util.Log.w("LilHub", "reset senha: "
                        + firebaseErrorCode(r));
                    loginError(firebaseError(r));
                }
            } catch (Exception e) {
                loginError("Sem internet agora. Tente de novo.");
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
    // Google sem segredo no aparelho. Ordem na TV/projetor:
    // 1) Credential Manager onde houver (conta Google no
    // aparelho + pacotes TV/Segura cadastrados no Firebase
    // com as fingerprints novas); 2) codigo/QR do broker, se
    // configurado (o fluxo de codigo pra TVs exige
    // client_secret na troca, entao quem troca e o servidor
    // auth-broker/, segredo so la); 3) entrar pelo celular
    // (QR local ja existente, D-pad, Voltar volta pro login).
    // Broker publicado em 21/12/2026 e ligado no
    // firebase-config.json: sem Credential Manager no
    // projetor, o fallback e codigo/QR do broker; QR pelo
    // celular so se o broker nao estiver configurado.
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
        firebaseSignInWithGoogleIdToken(googleIdToken, loginAttempt);
    }
    void firebaseSignInWithGoogleIdToken(final String googleIdToken,
            final int attempt) {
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
                if (attempt != loginAttempt) return;
                if (fr.code == 200 && !fo.optString("idToken").isEmpty()) {
                    firebaseSaveSession(fo, "google.com");
                    toast("Bem-vindo de volta!");
                    closeLoginModal();
                    firebaseSyncNow(true);
                } else {
                    android.util.Log.w("LilHub", "login Google "
                        + "no Firebase: " + firebaseErrorCode(fr));
                    loginError(firebaseError(fr));
                }
            } catch (Exception e) {
                loginError("Não consegui entrar com Google. "
                    + "Confira a internet e tente de novo.");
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
    // Traduz a falha do seletor do Google pra linguagem simples
    // e registra tipo + mensagem no log (sem valor de config):
    // sem isso, recusar por pacote/assinatura nao registrados
    // no console (erro 28444) virava um generico sem pista.
    String googleNativeErrorMessage(
            androidx.credentials.exceptions.GetCredentialException e) {
        String type = e.getClass().getSimpleName();
        String msg = e.getMessage() == null ? "" : e.getMessage();
        if (msg.length() > 240) msg = msg.substring(0, 240);
        android.util.Log.w("LilHub", "login Google nativo falhou: "
            + type + " " + msg);
        if (e instanceof androidx.credentials.exceptions
                .GetCredentialCancellationException)
            return "Entrada com Google cancelada.";
        if (e instanceof androidx.credentials.exceptions
                .NoCredentialException)
            return "Não achei uma conta Google pronta neste "
                + "aparelho. Confira se sua conta Google está "
                + "no celular ou entre com e-mail.";
        if (e instanceof androidx.credentials.exceptions
                .GetCredentialUnsupportedException)
            return "Este aparelho não abre a lista de contas "
                + "do Google. Entre com e-mail ou como convidado.";
        if (e instanceof androidx.credentials.exceptions
                .GetCredentialInterruptedException)
            return "A entrada foi interrompida. "
                + "Toque em Continuar com Google de novo.";
        if (msg.contains("28444") || msg.contains("Developer console")
                || e instanceof androidx.credentials.exceptions
                    .GetCredentialProviderConfigurationException)
            return "O Google recusou a entrada neste aparelho. "
                + "Entre com e-mail ou como convidado por enquanto.";
        if (msg.contains("12500") || msg.toLowerCase(Locale.ROOT)
                .contains("network"))
            return "Não consegui falar com o Google. "
                + "Confira a internet e tente de novo.";
        // Codigo numerico do Google, quando vem, ajuda a
        // diagnosticar sem transformar a tela em termo tecnico.
        java.util.regex.Matcher m = java.util.regex.Pattern
            .compile("\\[(\\d{4,6})\\]").matcher(msg);
        return "Não consegui abrir as contas do Google. "
            + "Tente de novo ou entre com e-mail."
            + (m.find() ? " (código " + m.group(1) + ")" : "");
    }
    void firebaseGoogleNativeAuth(final String webClientId) {
        firebaseGoogleNativeAuth(webClientId, null, ++loginAttempt);
    }
    void firebaseGoogleNativeAuth(final String webClientId,
            final Runnable fallback, final int attempt) {
        if (googleBusy) return;
        googleAttempt = attempt;
        setGoogleBusy(true);
        loginInfo("Abrindo suas contas do Google…");
        // Vigia: se o sistema nunca responder (provedor travado),
        // o botao destrava e a tela avisa -- nunca fica mudo.
        // Na TV o vigia e curto e cai pro fallback (QR/codigo);
        // resposta atrasada de verdade ainda entra, se a pessoa
        // nao tiver voltado pra tela de login no caminho.
        final long watchdogMs = a.PHONE ? 120000 : 30000;
        a.ui.postDelayed(new Runnable() { public void run() {
            if (googleBusy && googleAttempt == attempt
                    && attempt == loginAttempt) {
                android.util.Log.w("LilHub",
                    "login Google nativo sem resposta");
                setGoogleBusy(false);
                if (fallback != null) fallback.run();
                else loginInfo("Se a lista de contas não abriu, "
                    + "toque em Continuar com Google de novo ou "
                    + "entre com e-mail.");
            }
        }}, watchdogMs);
        try {
            byte[] nonceBytes = new byte[16];
            new SecureRandom().nextBytes(nonceBytes);
            StringBuilder nb = new StringBuilder();
            for (byte b : nonceBytes) nb.append(String.format("%02x", b));
            com.google.android.libraries.identity.googleid
                .GetGoogleIdOption option =
                new com.google.android.libraries.identity.googleid
                    .GetGoogleIdOption.Builder()
                    // false = mostrar todas as contas do aparelho
                    // (botao de entrar), nao so as ja autorizadas.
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
                        setGoogleBusy(false);
                        if (attempt != loginAttempt) return;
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
                                    android.util.Log.w("LilHub",
                                        "login Google: token vazio");
                                    loginError("Não consegui entrar "
                                        + "com Google. Tente de novo "
                                        + "ou entre com e-mail.");
                                    return;
                                }
                                loginInfo("Entrando…");
                                firebaseSignInWithGoogleIdToken(
                                    token, attempt);
                            } else {
                                android.util.Log.w("LilHub",
                                    "login Google: tipo inesperado "
                                    + cred.getType());
                                loginError("Não consegui entrar com "
                                    + "Google. Tente de novo ou "
                                    + "entre com e-mail.");
                            }
                        } catch (Throwable e) {
                            android.util.Log.w("LilHub",
                                "login Google: falha ao ler conta", e);
                            loginError("Não consegui entrar com "
                                + "Google. Tente de novo ou entre "
                                + "com e-mail.");
                        }
                    }
                    public void onError(androidx.credentials.exceptions
                            .GetCredentialException e) {
                        setGoogleBusy(false);
                        if (attempt != loginAttempt) return;
                        boolean cancelled = e instanceof
                            androidx.credentials.exceptions
                            .GetCredentialCancellationException;
                        String msg = googleNativeErrorMessage(e);
                        // TV sem seletor/conta/provedor: fallback
                        // QR/codigo em vez de beco sem saida.
                        // Cancelamento da pessoa nao forca QR.
                        if (fallback != null && !cancelled) {
                            loginInfo(msg);
                            fallback.run();
                        } else {
                            loginError(msg);
                        }
                    }
                });
        } catch (Throwable e) {
            setGoogleBusy(false);
            android.util.Log.w("LilHub",
                "login Google: falha ao abrir seletor", e);
            if (fallback != null && attempt == loginAttempt)
                fallback.run();
            else
                loginError("Não consegui abrir as contas do "
                    + "Google. Entre com e-mail ou como convidado.");
        }
    }
    // Fallback da TV quando nao ha Credential Manager: broker
    // (codigo google.com/device + QR) se configurado; senao o
    // QR de entrar pelo celular, que ja existe e funciona no
    // D-pad (Cancelar focavel, Voltar volta pro login).
    void googleTvFallback(final int attempt) {
        if (attempt != loginAttempt) return;
        String broker = fbCfg("fb_google_broker_url");
        // Diagnostico sem valor de config: QR do celular aqui
        // significa seletor nativo indisponivel/falho NESTE
        // aparelho (tipo ja logado) + broker ausente.
        android.util.Log.w("LilHub", "login Google TV: "
            + "fallback broker="
            + (GoogleFlow.brokerOk(broker) ? "configurado"
                : "ausente"));
        if (GoogleFlow.afterNativeError(false,
                GoogleFlow.brokerOk(broker)) == GoogleFlow.BROKER) {
            googleBrokerAuth(broker, attempt);
            return;
        }
        toast("Neste aparelho o Google não abriu a lista de "
            + "contas. Entre pelo celular pelo código da tela.");
        startQrLogin();
    }
    void firebaseGoogleAuth() {
        if (!firebaseConfigured()) {
            loginError("O login ainda não está liberado nesta versão.");
            return;
        }
        // Apaga qualquer copia antiga do segredo que tenha ficado
        // nas preferencias de versoes anteriores.
        a.prefs.edit().remove("fb_google_client_secret").apply();
        final int attempt = ++loginAttempt;
        String webClientId = fbCfg("fb_google_web_client_id");
        boolean webIdOk = GoogleFlow.webClientIdOk(webClientId);
        int flow = GoogleFlow.initial(a.PHONE, webIdOk,
            GoogleFlow.brokerOk(fbCfg("fb_google_broker_url")));
        if (a.PHONE) {
            // Celular e seletor nativo, sem cair no fluxo de
            // codigo da TV em silencio: config ausente ou fora
            // do formato avisa na tela e no log (sem o valor).
            if (webIdOk) {
                firebaseGoogleNativeAuth(webClientId, null, attempt);
            } else {
                android.util.Log.w("LilHub", "login Google: "
                    + "googleWebClientId ausente ou invalido "
                    + "nesta build");
                loginError("Entrar com Google ainda não está "
                    + "liberado nesta versão. Entre com e-mail "
                    + "ou como convidado.");
            }
            return;
        }
        // TV/projetor (HY320 inclusive): Credential Manager
        // onde houver; sem seletor/conta, fallback QR/codigo.
        if (flow == GoogleFlow.NATIVE) {
            firebaseGoogleNativeAuth(webClientId,
                new Runnable() { public void run() {
                    googleTvFallback(attempt);
                }}, attempt);
        } else {
            android.util.Log.w("LilHub", "login Google: "
                + "googleWebClientId ausente ou invalido "
                + "nesta build; usando fallback da TV");
            googleTvFallback(attempt);
        }
    }
    void googleBrokerAuth(final String broker, final int attempt) {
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
                    // Voltar fechou o QR: nao entra atrasado.
                    if (googleAuthCancel || attempt != loginAttempt
                            || !"googleQr".equals(a.overlayKind))
                        return;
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
                        if (attempt != loginAttempt
                                || googleAuthCancel) return;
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
        final String uidAtStart = currentUid();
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
                if (!uidAtStart.equals(currentUid())) return "";
                firebaseSaveSession(o, "");
                return o.optString("id_token");
            }
        } catch (Exception ignored) {}
        if (r.code == 400 || r.code == 401) {
            // Sessao revogada/expirada de verdade (o servidor
            // recusou, nao e falta de rede): guarda os dados
            // no cofre da conta, limpa a tela ativa e volta
            // pra tela de entrar -- convidado/outra conta nao
            // herdam nada desta conta.
            android.util.Log.w("LilHub", "sessao recusada code=" + r.code);
            if (uidAtStart.equals(currentUid()))
                transitionToOwner("", false);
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
        if (deletingAccount) return;
        if (firebaseLogged() && a.prefs.getBoolean("fb_sync_auto", true))
            firebaseSyncInternal(false, true, null, null);
    }
    void firebaseSyncInternal(final boolean announce, final boolean localWins,
            final Runnable onOk, final Runnable onFail) {
        if (deletingAccount) {
            if (onFail != null) a.ui.post(onFail);
            return;
        }
        if (!firebaseConfigured() || !firebaseLogged()) {
            if (announce) toast("Entre na sua conta para manter tudo igual nos aparelhos.");
            if (onFail != null) a.ui.post(onFail);
            return;
        }
        final long gen = accountGeneration;
        final String uid = currentUid();
        synchronized (this) {
            if (fbSyncing) {
                if (fbSyncPending == null) fbSyncPending = new SyncReq();
                fbSyncPending.announce |= announce;
                fbSyncPending.localWins |= localWins;
                fbSyncPending.gen = gen;
                fbSyncPending.uid = uid;
                if (onOk != null) fbSyncPending.onOk.add(onOk);
                if (onFail != null) fbSyncPending.onFail.add(onFail);
                return;
            }
            fbSyncing = true;
        }
        if (announce) toast("Atualizando suas coisas…");
        a.net.execute(new Runnable() { public void run() {
            boolean ok = false;
            try {
                ok = firebaseSyncBody(announce, localWins, gen, uid);
            } catch (Exception ignored) {}
            boolean current = stillCurrent(gen, uid);
            // Tempo A: sync concluido de verdade = preparo
            // confirmado pela conta (nao basta ter logado).
            if (ok && current && firebaseLogged())
                markGuestMigrationReady("conta");
            final Runnable cb = ok ? onOk : onFail;
            if (cb != null && current) a.ui.post(cb);
            SyncReq next;
            synchronized (HubFeatures.this) {
                next = fbSyncPending; fbSyncPending = null;
                fbSyncing = false;
            }
            if (next != null && stillCurrent(next.gen, next.uid)) {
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
    /** Desfaz escrita parcial de pacote: regrava os chunks e
     *  o meta antigos lidos no inicio do sync. Melhor esforco
     *  (rede pode estar fora); nunca apaga documento e nunca
     *  toca no local. Roda mesmo se a conta trocou no meio:
     *  so restaura a nuvem da conta capturada. */
    boolean rollbackPackage(String token, String base,
            String oldGeneration, String oldJoined,
            long oldChunks, long oldAt, long oldVersion) {
        try {
            if (oldGeneration == null || oldGeneration.isEmpty()
                    || oldJoined == null) return false;
            int count = (int) Math.max(1, oldChunks);
            for (int i = 0; i < count; i++) {
                int from = i * E2eCore.CHUNK_CHARS;
                if (from > oldJoined.length()) break;
                int to = Math.min(oldJoined.length(),
                    from + E2eCore.CHUNK_CHARS);
                JSONObject fields = new JSONObject();
                fields.put("generation", fsString(oldGeneration));
                fields.put("index", fsInt(i));
                fields.put("data", fsString(
                    oldJoined.substring(from, to)));
                JSONObject doc = new JSONObject();
                doc.put("fields", fields);
                Resp pr = http(firestoreDocUrl(
                    base + "/chunks/" + i)
                    + "?updateMask.fieldPaths=generation"
                    + "&updateMask.fieldPaths=index"
                    + "&updateMask.fieldPaths=data",
                    "PATCH", doc.toString(),
                    "application/json", bearer(token));
                if (pr.code != 200) return false;
            }
            JSONObject metaFields = new JSONObject();
            metaFields.put("generation", fsString(oldGeneration));
            metaFields.put("chunks", fsInt(oldChunks));
            metaFields.put("updatedAt", fsInt(oldAt));
            metaFields.put("version", fsInt(
                oldVersion >= 1 ? oldVersion : 2));
            JSONObject metaDoc = new JSONObject();
            metaDoc.put("fields", metaFields);
            Resp mr = http(firestoreDocUrl(base + "/state/lilhub")
                + "?updateMask.fieldPaths=generation"
                + "&updateMask.fieldPaths=chunks"
                + "&updateMask.fieldPaths=updatedAt"
                + "&updateMask.fieldPaths=version",
                "PATCH", metaDoc.toString(),
                "application/json", bearer(token));
            return mr.code == 200;
        } catch (Exception e) {
            return false;
        }
    }
    boolean firebaseSyncBody(final boolean announce,
            final boolean localWins, final long gen,
            final String uid) {
            boolean success = false;
            try {
                if (deletingAccount) return false;
                if (!stillCurrent(gen, uid)) return false;
                String token = firebaseIdToken();
                if (token.isEmpty()) {
                    long nowMs = System.currentTimeMillis();
                    if (announce || nowMs - lastSessionToastAt > 10 * 60 * 1000L) {
                        lastSessionToastAt = nowMs;
                        toast("Sua sessão venceu. Entre de novo.");
                    }
                    refreshSettings(); return false;
                }
                if (!stillCurrent(gen, uid)) return false;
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
                // v3 (leitura; escrita atras da trava): pacote
                // cifrado abre com a DEK local. Sem DEK, tag
                // quebrada ou versao futura = falha limpa
                // (remoteBlocked): nada aplicado, nada gravado
                // por cima e o reparo de generation abaixo NAO
                // sobe merge legivel sobre a nuvem protegida.
                boolean remoteV3 = false;
                boolean remoteEnvelope = false;
                boolean remoteExists = false;
                boolean remoteDirect = false;
                String remoteGeneration = "";
                String remoteJoined = null;
                long remoteChunks = 0;
                int remoteBlocked = 0;
                long remoteVersion = 0;
                // Reparo de generation: outro aparelho escrevendo
                // no meio gera mismatch de chunk; tenta de novo e,
                // se persistir, repara subindo o merge local (nova
                // generation inteira) em vez de falhar sempre.
                // So vale pra pacote legivel v1/v2.
                for (int attempt = 0; attempt < 3; attempt++) {
                    Resp metaResp = http(firestoreDocUrl(base + "/state/lilhub"),
                        "GET", null, null, bearer(token));
                    if (metaResp.code == 404) {
                        remoteData = null;
                        remoteExists = false;
                        e2e.setCloudState("");
                        break;
                    }
                    if (metaResp.code != 200) {
                        if (announce) toast("Não consegui atualizar agora. Tente de novo.");
                        return false;
                    }
                    try {
                        JSONObject meta = new JSONObject(metaResp.body);
                        remoteAt = fsFieldInt(meta, "updatedAt");
                        remoteVersion = fsFieldInt(meta, "version");
                        if (E2eCore.classifyMetaVersion(remoteVersion)
                                == E2eCore.ST_UNSUPPORTED) {
                            remoteBlocked = E2eCore.ST_UNSUPPORTED;
                            break;
                        }
                        String generation = fsFieldString(meta, "generation");
                        String direct = fsFieldString(meta, "dataJson");
                        String joined = null;
                        remoteExists = true;
                        remoteGeneration = generation;
                        remoteChunks = fsFieldInt(meta, "chunks");
                        remoteDirect = !direct.isEmpty();
                        if (remoteDirect) {
                            joined = direct;
                        } else {
                            long chunks = remoteChunks;
                            if (chunks < 0
                                    || chunks > E2eCore.MAX_CHUNKS)
                                throw new Exception("chunks");
                            if (chunks > 0 && generation.isEmpty())
                                throw new Exception("generation");
                            StringBuilder sb = new StringBuilder();
                            for (int i = 0; i < chunks; i++) {
                                Resp cr = http(firestoreDocUrl(base + "/chunks/" + i),
                                    "GET", null, null, bearer(token));
                                if (cr.code != 200) throw new Exception("chunk " + i);
                                JSONObject chunk = new JSONObject(cr.body);
                                if (!generation.equals(fsFieldString(chunk, "generation")))
                                    throw new Exception("generation");
                                if (fsFieldInt(chunk, "index") != i)
                                    throw new Exception("index");
                                String part = fsFieldString(chunk, "data");
                                if (part.length() > E2eCore.CHUNK_CHARS)
                                    throw new Exception("chunk grande");
                                if (i == 0 && E2eCore.isEnvelope(part))
                                    remoteEnvelope = true;
                                sb.append(part);
                                if (sb.length() > E2eCore.MAX_PACKAGE_ENVELOPE_CHARS)
                                    throw new Exception("grande demais");
                            }
                            joined = sb.toString();
                        }
                        remoteJoined = joined;
                        remoteEnvelope = remoteEnvelope
                            || E2eCore.isEnvelope(joined);
                        if (remoteVersion == E2eCore.VERSION
                                || E2eCore.isEnvelope(joined)) {
                            // Envelope manda: meta rebaixado pra
                            // v2 nao transforma cifrado em legivel.
                            remoteV3 = true;
                            byte[] dek = e2e.loadDek();
                            E2eCore.OpenResult open;
                            try {
                                open = E2eCore.openPackage(joined,
                                    uid, generation, dek);
                            } finally {
                                BackupCryptoCore.wipe(dek);
                            }
                            if (!open.ok()) {
                                remoteBlocked = open.status;
                                break;
                            }
                            remoteData = new JSONObject(open.plain);
                            e2e.setCloudState("v3_read");
                        } else {
                            if (joined != null && !joined.isEmpty())
                                remoteData = new JSONObject(joined);
                            e2e.setCloudState("");
                        }
                        break;
                    } catch (Exception e) {
                        remoteData = null;
                        android.util.Log.i("LilHub", "sync leitura tentativa "
                            + (attempt + 1) + " falhou: " + e.getMessage());
                        if (remoteVersion == E2eCore.VERSION
                                || remoteEnvelope) {
                            // Chunk/generation quebrado em v3
                            // (inclusive envelope sob meta
                            // rebaixado) nao vira reparo
                            // legivel: falha limpa, nuvem e
                            // local intactos.
                            remoteBlocked = E2eCore.ST_BAD;
                            break;
                        }
                        if (attempt < 2) Thread.sleep(700L * (attempt + 1));
                        else android.util.Log.i("LilHub",
                            "sync reparando generation com merge local");
                    }
                }
                if (!stillCurrent(gen, uid)) return false;
                if (remoteBlocked != 0) {
                    String state = remoteBlocked
                            == E2eCore.ST_NO_DEK ? "no_dek"
                        : remoteBlocked
                            == E2eCore.ST_UNSUPPORTED
                            ? "unsupported" : "bad";
                    boolean changed = !state.equals(
                        e2e.cloudState());
                    e2e.setCloudState(state);
                    if (announce || changed)
                        toast(E2eCore.messagePt(remoteBlocked));
                    refreshSettings();
                    return false;
                }
                final JSONObject merged = remoteData == null ? local
                    : mergeData(local, remoteData,
                        !localWins && remoteAt > localAt);
                if (!localWins)
                    a.ui.post(new Runnable() { public void run() {
                        // Resposta atrasada nao aplica dado da
                        // conta anterior na identidade nova.
                        if (!stillCurrent(gen, uid)) return;
                        JSONObject nowLocal = exportAccountData();
                        applyData(mergeData(nowLocal, merged, false), false);
                    }});
                // Decisao de escrita sem rebaixamento: nuvem
                // v3/envelope so aceita v3 com trava ligada e
                // DEK; trava desligada (padrao) leu/mesclou
                // local e nao envia nada de volta. Nuvem
                // legivel segue v2 com a trava desligada e
                // sobe v3 quando ela ligar e houver DEK com
                // embrulhos sincronizados.
                boolean hasDek = e2e.hasDekStored();
                Boolean cloudKeys = null;
                if (E2eCore.WRITE_V3_ENABLED && !hasDek
                        && !remoteV3)
                    cloudKeys = e2e.cloudKeysExist();
                int decision = E2eCore.decidePackageWrite(
                    remoteVersion, remoteEnvelope, hasDek,
                    E2eCore.WRITE_V3_ENABLED,
                    cloudKeys == null
                        || cloudKeys.booleanValue());
                if (decision == E2eCore.WR_BLOCKED) {
                    if (announce) toast(remoteV3
                        ? E2eCore.messagePt(
                            E2eCore.ST_WRITE_BLOCKED)
                        : "Não consegui enviar protegido "
                            + "agora. Nada foi apagado nem "
                            + "enviado por cima.");
                    refreshSettings();
                    return false;
                }
                String json = merged.toString();
                String generation = Long.toHexString(
                        System.currentTimeMillis())
                    + Long.toHexString(
                        new SecureRandom().nextLong());
                String payload = json;
                int writeVersion = 2;
                if (decision == E2eCore.WR_V3) {
                    // Prepara e confere o envelope ANTES de
                    // tocar a nuvem: embrulho sincronizado,
                    // AES-256-GCM IV 12, AAD formato/versao/
                    // tipo/conta/generation/keyId, teto de
                    // chunks e roundtrip local. Falhou, aborta
                    // sem gravar nada e sem apagar a nuvem.
                    if (!e2e.ensureWrapsSyncedForWrite()) {
                        if (announce) toast("Embrulhos da chave "
                            + "ainda não sincronizados. Nada "
                            + "foi enviado.");
                        refreshSettings();
                        return false;
                    }
                    byte[] dek = e2e.loadDek();
                    try {
                        payload = E2eCore.sealPackageForCloud(
                            json, uid, generation, dek);
                        if (payload != null) {
                            E2eCore.OpenResult check = E2eCore
                                .openPackage(payload, uid,
                                    generation, dek);
                            if (!check.ok()
                                    || !json.equals(check.plain))
                                payload = null;
                        }
                    } finally {
                        BackupCryptoCore.wipe(dek);
                    }
                    if (payload == null) {
                        if (announce) toast("Não consegui "
                            + "proteger suas coisas para "
                            + "enviar. Nada foi enviado nem "
                            + "apagado.");
                        refreshSettings();
                        return false;
                    }
                    writeVersion = E2eCore.VERSION;
                }
                int chunkSize = E2eCore.CHUNK_CHARS;
                int chunks = Math.max(1,
                    (payload.length() + chunkSize - 1)
                        / chunkSize);
                int chunkLimit = decision == E2eCore.WR_V3
                    ? E2eCore.MAX_CHUNKS
                    : E2eCore.MAX_PLAIN_CHUNKS;
                if (chunks > chunkLimit) {
                    toast("Você tem muita coisa guardada. "
                        + "Não consegui atualizar tudo.");
                    return false;
                }
                // Re-le o meta antes de sobrescrever chunk:
                // outro aparelho gravou (ou cifrou) no meio,
                // aborta e a proxima rodada mescla de novo.
                Resp checkResp = http(firestoreDocUrl(
                    base + "/state/lilhub"), "GET", null, null,
                    bearer(token));
                boolean metaSame = remoteExists
                    ? checkResp.code == 200
                        && remoteGeneration.equals(
                            fsFieldString(new JSONObject(
                                checkResp.body), "generation"))
                        && remoteVersion == fsFieldInt(
                            new JSONObject(checkResp.body),
                            "version")
                        && remoteAt == fsFieldInt(
                            new JSONObject(checkResp.body),
                            "updatedAt")
                    : checkResp.code == 404;
                if (!metaSame || !stillCurrent(gen, uid)) {
                    if (announce) toast("Suas coisas mudaram "
                        + "em outro aparelho. Tente de novo.");
                    refreshSettings();
                    return false;
                }
                int written = 0;
                for (int i = 0; i < chunks; i++) {
                    if (!stillCurrent(gen, uid)) {
                        if (written > 0 && remoteExists
                                && !remoteDirect)
                            rollbackPackage(token, base,
                                remoteGeneration, remoteJoined,
                                remoteChunks, remoteAt,
                                remoteVersion);
                        return false;
                    }
                    int from = i * chunkSize;
                    int to = Math.min(payload.length(),
                        from + chunkSize);
                    JSONObject fields = new JSONObject();
                    fields.put("generation", fsString(generation));
                    fields.put("index", fsInt(i));
                    fields.put("data", fsString(
                        payload.substring(from, to)));
                    JSONObject doc = new JSONObject();
                    doc.put("fields", fields);
                    Resp pr = http(firestoreDocUrl(
                        base + "/chunks/" + i)
                        + "?updateMask.fieldPaths=generation"
                        + "&updateMask.fieldPaths=index"
                        + "&updateMask.fieldPaths=data",
                        "PATCH", doc.toString(),
                        "application/json", bearer(token));
                    if (pr.code != 200) {
                        // Meta antigo continua apontando pra
                        // geracao antiga: restaura os chunks
                        // dela em vez de deixar a nuvem quebrada.
                        if (written > 0 && remoteExists
                                && !remoteDirect)
                            rollbackPackage(token, base,
                                remoteGeneration, remoteJoined,
                                remoteChunks, remoteAt,
                                remoteVersion);
                        toast("Não consegui guardar tudo "
                            + "agora. Tente de novo.");
                        return false;
                    }
                    written++;
                }
                long now = System.currentTimeMillis();
                JSONObject metaFields = new JSONObject();
                metaFields.put("generation", fsString(generation));
                metaFields.put("chunks", fsInt(chunks));
                metaFields.put("updatedAt", fsInt(now));
                metaFields.put("version", fsInt(writeVersion));
                JSONObject metaDoc = new JSONObject();
                metaDoc.put("fields", metaFields);
                Resp mr = http(firestoreDocUrl(base + "/state/lilhub")
                    + "?updateMask.fieldPaths=generation&updateMask.fieldPaths=chunks"
                    + "&updateMask.fieldPaths=updatedAt&updateMask.fieldPaths=version",
                    "PATCH", metaDoc.toString(), "application/json", bearer(token));
                if (mr.code == 200) {
                    success = true;
                    e2e.setCloudState(
                        decision == E2eCore.WR_V3
                            ? "v3_read" : "");
                    if (stillCurrent(gen, uid)) {
                        a.prefs.edit().putLong("fb_sync_updated_at", now).apply();
                        if (a.prefs.getLong("fb_data_changed_at", 0) > syncStartAt
                                && a.prefs.getBoolean("fb_sync_auto", true))
                            syncPendingAt = System.currentTimeMillis() + 3000;
                    }
                    if (announce) toast("Tudo atualizado");
                } else {
                    if (remoteExists && !remoteDirect)
                        rollbackPackage(token, base,
                            remoteGeneration, remoteJoined,
                            remoteChunks, remoteAt,
                            remoteVersion);
                    if (announce) {
                        toast("Não consegui concluir agora. Tente de novo.");
                    }
                }
            } catch (Exception e) {
                if (announce) toast("Não consegui atualizar. Confira a internet e tente de novo.");
            }
            refreshSettings();
            return success;
    }
    // ---------- exclusao real da conta ----------
    // Ordem segura: reconfirma identidade, apaga a nuvem do
    // proprio uid (regras atuais; sem alterar rules), so
    // depois apaga o login e limpa este aparelho. Recusa do
    // servidor nao vira sucesso: nada de apagar o login com
    // documento orfao na nuvem. Sync/Connect ficam travados
    // durante (e depois de exclusao parcial) pra nenhum
    // upload ressuscitar o que acabou de apagar.
    volatile boolean deletingAccount = false;

    void deleteAccountFlow() {
        if (!firebaseLogged()) return;
        // Perfil infantil: PIN antes de mexer na conta.
        a.kidsExitGuard(new Runnable() { public void run() {
            new AlertDialog.Builder(a,
                    android.R.style.Theme_Material_Dialog_Alert)
                .setTitle("Apagar sua conta?")
                .setMessage("Isso apaga para sempre seus "
                    + "perfis, curtidas, playlists, onde você "
                    + "parou, addons e a música sincronizada "
                    + "da nuvem, e limpa os dados deste "
                    + "aparelho. Não tem como desfazer. "
                    + "Cópias em outros aparelhos só somem "
                    + "quando eles abrirem o app sem a conta.")
                .setPositiveButton("Continuar",
                    new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d,
                                int w) {
                            deleteAccountReauth();
                        }})
                .setNegativeButton("Cancelar", null)
                .show();
        }});
    }
    void deleteAccountReauth() {
        String provider = a.prefs.getString("fb_provider", "");
        int kind = AndroidBlocksCore.reauthKind(provider);
        if (kind == AndroidBlocksCore.REAUTH_PASSWORD) {
            passwordDialog("Confirme sua senha para apagar a conta",
                new MainActivity.Cb<String>() {
                    public void ok(final String pass) {
                        if (pass == null || pass.isEmpty()) return;
                        deleteAccountRun(pass);
                    }});
        } else {
            // Google/sem senha: confirmacao explicita de novo;
            // se o servidor exigir login recente, o erro
            // aparece e nada e dado como apagado.
            new AlertDialog.Builder(a,
                    android.R.style.Theme_Material_Dialog_Alert)
                .setTitle("Apagar para sempre?")
                .setMessage("Sua conta entra com Google, sem "
                    + "senha para confirmar aqui. Apagar agora "
                    + "remove a nuvem e este aparelho.")
                .setPositiveButton("Apagar para sempre",
                    new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d,
                                int w) {
                            deleteAccountRun(null);
                        }})
                .setNegativeButton("Cancelar", null)
                .show();
        }
    }
    void deleteAccountRun(final String password) {
        if (!firebaseLogged() || !firebaseConfigured()) {
            toast("Entre na conta para apagar a conta.");
            return;
        }
        deletingAccount = true;
        stopConnectState();
        toast("Apagando sua conta...");
        final long gen = accountGeneration;
        final String uid = currentUid();
        final String email = a.prefs.getString("fb_email", "");
        a.net.execute(new Runnable() { public void run() {
            String token = "";
            final boolean[] touchedCloud = {false};
            try {
                if (password != null) {
                    JSONObject body = new JSONObject();
                    body.put("email", email);
                    body.put("password", password);
                    body.put("returnSecureToken", true);
                    Resp r = http(
                        "https://identitytoolkit.googleapis.com/v1/"
                        + "accounts:signInWithPassword?key="
                        + a.enc(fbCfg("fb_api_key")),
                        "POST", body.toString(),
                        "application/json", null);
                    JSONObject o = new JSONObject(r.body);
                    if (r.code != 200
                            || !uid.equals(o.optString("localId"))) {
                        deletingAccount = a.prefs.getBoolean(
                            "acct_delete_partial", false);
                        toast("Senha não confere. Nada foi apagado.");
                        refreshSettings();
                        return;
                    }
                    token = o.optString("idToken");
                } else {
                    token = firebaseIdToken();
                }
                if (token.isEmpty() || !stillCurrent(gen, uid)) {
                    deletingAccount = a.prefs.getBoolean(
                        "acct_delete_partial", false);
                    toast("Não consegui confirmar sua conta. "
                        + "Nada foi apagado.");
                    refreshSettings();
                    return;
                }
                String base = "users/" + a.enc(uid);
                Resp meta = http(
                    firestoreDocUrl(base + "/state/lilhub"),
                    "GET", null, null, bearer(token));
                if (meta.code == 401 || meta.code == 403) {
                    deletingAccount = a.prefs.getBoolean(
                        "acct_delete_partial", false);
                    toast("O servidor recusou apagar a nuvem "
                        + "agora. Nada foi apagado; tente de "
                        + "novo mais tarde.");
                    refreshSettings();
                    return;
                }
                long chunks = 0;
                if (meta.code == 200) {
                    try {
                        chunks = fsFieldInt(
                            new JSONObject(meta.body), "chunks");
                    } catch (Exception ignored) {}
                }
                // Pacote antigo maior deixou chunks orfaos
                // alem do meta atual (sync nunca apaga os que
                // sobraram ao encolher): sonda a faixa
                // contigua seguinte ate o primeiro vazio.
                int probeFail = 0;
                for (long i = Math.max(0, chunks);
                        i < E2eCore.MAX_CHUNKS; i++) {
                    Resp probe = http(firestoreDocUrl(
                        base + "/chunks/" + i),
                        "GET", null, null, bearer(token));
                    if (probe.code == 200) chunks = i + 1;
                    else if (probe.code == 404) break;
                    else {
                        // Sonda falhou: nao da pra afirmar
                        // que nao ha orfao alem daqui.
                        probeFail = probe.code;
                        chunks = i + 1; break;
                    }
                    if (!stillCurrent(gen, uid)) {
                        deletingAccount = a.prefs.getBoolean(
                            "acct_delete_partial", false);
                        return;
                    }
                }
                List<Integer> codes = new ArrayList<Integer>();
                if (probeFail != 0)
                    codes.add(Integer.valueOf(probeFail));
                touchedCloud[0] = true;
                for (String path : AndroidBlocksCore
                        .accountCloudPaths(a.enc(uid), chunks)) {
                    Resp del = http(firestoreDocUrl(path),
                        "DELETE", null, null, bearer(token));
                    codes.add(Integer.valueOf(del.code));
                    if (!stillCurrent(gen, uid)) {
                        // Identidade trocou no meio: a trava
                        // passa a ser a da identidade nova; a
                        // antiga retoma pelo cofre dela.
                        deletingAccount = a.prefs.getBoolean(
                            "acct_delete_partial", false);
                        return;
                    }
                }
                int cloud = AndroidBlocksCore
                    .deleteCloudResult(codes);
                if (!AndroidBlocksCore.mayDeleteLogin(cloud)) {
                    if (cloud
                            == AndroidBlocksCore.DELETE_PARTIAL) {
                        // Sync continua travado, inclusive apos
                        // reiniciar: upload novo ressuscitaria
                        // a parte apagada.
                        a.prefs.edit().putBoolean(
                            "acct_delete_partial", true).apply();
                        toast("Parte da nuvem apagou, mas não "
                            + "tudo. Sua conta continua ativa; "
                            + "tente apagar de novo para "
                            + "terminar.");
                    } else {
                        deletingAccount = a.prefs.getBoolean(
                            "acct_delete_partial", false);
                        toast("O servidor não deixou apagar a "
                            + "nuvem agora. Nada foi dado como "
                            + "apagado; tente de novo mais "
                            + "tarde.");
                    }
                    refreshSettings();
                    return;
                }
                // Nuvem limpa: agora o login.
                JSONObject delBody = new JSONObject();
                delBody.put("idToken", token);
                Resp delLogin = http(
                    "https://identitytoolkit.googleapis.com/v1/"
                    + "accounts:delete?key="
                    + a.enc(fbCfg("fb_api_key")),
                    "POST", delBody.toString(),
                    "application/json", null);
                final boolean loginGone = delLogin.code == 200;
                final boolean tooOld = delLogin.body != null
                    && delLogin.body.contains(
                        "CREDENTIAL_TOO_OLD_LOGIN_AGAIN");
                a.ui.post(new Runnable() { public void run() {
                    wipeDeletedAccountLocal(uid);
                    toast(loginGone
                        ? "Conta apagada. Seus dados saíram da "
                            + "nuvem e deste aparelho."
                        : tooOld
                        ? "Os dados da nuvem foram apagados e "
                            + "este aparelho foi limpo. O login "
                            + "pediu entrar de novo: entre e "
                            + "apague a conta outra vez para "
                            + "remover o login."
                        : "Os dados da nuvem foram apagados e "
                            + "este aparelho foi limpo, mas o "
                            + "login não confirmou a exclusão. "
                            + "Entre de novo e tente apagar "
                            + "outra vez.");
                }});
            } catch (Exception e) {
                if (touchedCloud[0]) {
                    a.prefs.edit().putBoolean(
                        "acct_delete_partial", true).apply();
                    toast("Parte da nuvem pode ter apagado. "
                        + "Sua conta continua ativa e a "
                        + "sincronização pausada; tente apagar "
                        + "de novo para terminar.");
                } else {
                    deletingAccount = a.prefs.getBoolean(
                        "acct_delete_partial", false);
                    toast("Não consegui apagar agora. Confira a "
                        + "internet e tente de novo.");
                }
                refreshSettings();
            }
        }});
    }
    // Limpeza local sem vazar perfil: cofre da conta apagado,
    // preferencias ativas zeradas (fica so o do aparelho,
    // Tempo A inclusive), downloads fora, player parado.
    // Cofres de outras identidades/convidado nao sao tocados.
    void wipeDeletedAccountLocal(String uid) {
        try {
            a.prefs.edit().remove("acct_delete_partial")
                .apply();
            vaultClear("uid:" + uid);
            onAccountSwitching();
            applyVault("");
            try {
                if (a.player != null) {
                    a.player.pause();
                    a.player.stop();
                    a.player.clearMediaItems();
                }
            } catch (Exception ignored) {}
            a.musicWantPlay = false;
            a.svcStoppedByUser = true;
            try {
                a.stopService(new android.content.Intent(a,
                    MusicService.class));
            } catch (Exception ignored) {}
            deleteDir(new File(a.getExternalFilesDir(null),
                "filmes"));
            deleteDir(new File(a.getExternalFilesDir(null),
                "musicas"));
            a.clearPlaybackCaches();
        } catch (Exception ignored) {}
        deletingAccount = false;
        refreshSettings();
        showLoginGate();
    }
    void deleteGuestLocalFlow() {
        a.kidsExitGuard(new Runnable() { public void run() {
            new AlertDialog.Builder(a,
                    android.R.style.Theme_Material_Dialog_Alert)
                .setTitle("Apagar dados do convidado?")
                .setMessage("Perfis, curtidas e playlists do "
                    + "convidado somem deste aparelho para "
                    + "sempre. Não há nuvem para apagar.")
                .setPositiveButton("Apagar",
                    new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d,
                                int w) {
                            String owner = currentOwner();
                            if (AccountScope.isGuestOwner(owner))
                                vaultClear(owner);
                            onAccountSwitching();
                            applyVault("");
                            deleteDir(new File(
                                a.getExternalFilesDir(null),
                                "filmes"));
                            deleteDir(new File(
                                a.getExternalFilesDir(null),
                                "musicas"));
                            a.clearPlaybackCaches();
                            toast("Dados do convidado apagados "
                                + "deste aparelho.");
                            refreshSettings();
                            showLoginGate();
                        }})
                .setNegativeButton("Cancelar", null)
                .show();
        }});
    }

    void firebaseLogout() { firebaseLogout(true, null); }
    // Deslogar: primeiro guarda tudo na conta (addons,
    // configuracoes, progressos); so depois tira tudo deste
    // aparelho. Se nao conseguir guardar (sem internet), nao
    // desloga nem apaga nada. Ao logar de novo, volta tudo.
    // Quem usa sem conta nao e afetado: nada e apagado sem login.
    void firebaseLogout(final boolean announce,
            final Runnable after) {
        guardSensitive(new Runnable() { public void run() {
            firebaseLogoutNow(announce, after);
        }});
    }
    void firebaseLogoutNow(final boolean announce,
            final Runnable after) {
        if (!firebaseLogged() && guestActive()) { exitGuest(); return; }
        if (!firebaseLogged()) {
            clearAccountFromDevice();
            if (!showLoginGate() && after != null) after.run();
            return;
        }
        toast("Guardando suas coisas na conta…");
        final long gen = accountGeneration;
        final String uid = currentUid();
        firebaseSyncInternal(false, true, new Runnable() {
            public void run() {
                // Trocaram de conta no caminho: nao limpa a
                // identidade nova por causa do logout antigo.
                if (!stillCurrent(gen, uid)) return;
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
        // Sai da identidade: dados vao pro cofre dela (a nuvem
        // ja foi guardada no logout), tela ativa fica zerada,
        // fica so o que e do aparelho (Tempo A inclusive).
        // Downloads offline saem, como sempre.
        transitionToOwner("", false);
        try {
            if (a.player != null) { a.player.stop(); a.player.clearMediaItems(); }
        } catch (Exception ignored) {}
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
    // Servidor local SO durante o login por QR e a aprovacao
    // de chave: tres rotas (/qr-login, /e2e-approve e
    // /health). As rotas legadas /sync e /remote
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
                // Sem IP local conhecido, nunca escuta em
                // todas as interfaces: loopback so (QR nao
                // funciona, mas nada fica exposto).
                server = new ServerSocket(LAN_PORT, 8,
                    InetAddress.getByName(ip.isEmpty()
                        ? "127.0.0.1" : ip));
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
            } else if (route.equals("/e2e-approve")
                    && method.equals("POST")) {
                // DEK embrulhada da aprovacao (uso unico,
                // validade curta; E2eHub confere sessao/conta).
                if (len <= 0 || len > 16384) {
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
                    if (!body.isEmpty()
                            && e2e.handleApprovalBody(body))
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
        final long gen = accountGeneration;
        final String uid = currentUid();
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
                a.ui.post(new Runnable() { public void run() {
                    if (stillCurrent(gen, uid))
                        applyData(fMerged, false, APPLY_SERVER);
                }});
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
            toast("Configure o IP do projetor e o código de pareamento.");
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
        if ("e2e".equals(uri.getHost())) {
            // Aprovacao de chave: escaneou o QR do aparelho
            // que pede a DEK. E2eHub confere conta, validade,
            // codigo curto e PIN infantil antes de enviar.
            final Uri fUri = uri;
            a.ui.postDelayed(new Runnable() { public void run() {
                e2e.showApproveModal(fUri);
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
        final long gen = accountGeneration;
        final String uid = currentUid();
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
                        if (stillCurrent(gen, uid))
                            a.matchAndSavePlaylist("Spotify · Curtidas",
                                tracksOf(fLiked), "Spotify", 0);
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
                                if (stillCurrent(gen, uid))
                                    a.matchAndSavePlaylist(fName,
                                    tracksOf(fPairs), "Spotify", 0);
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
    List<Bloco4Core.Track> tracksOf(List<String[]> pairs) {
        List<Bloco4Core.Track> out = new ArrayList<>();
        if (pairs != null) for (String[] pr : pairs)
            out.add(new Bloco4Core.Track(
                pr != null && pr.length > 0 ? pr[0] : "",
                pr != null && pr.length > 1 ? pr[1] : "", ""));
        return out;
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
        final long gen = accountGeneration;
        final String uid = currentUid();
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
                        if (stillCurrent(gen, uid))
                            a.saveImported("YouTube · Curtidos", f,
                                "YouTube", 0, 0, 0);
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
                                if (stillCurrent(gen, uid))
                                    a.saveImported(fName, fSongs,
                                    "YouTube", 0, 0, 0);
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
            // Mesmo disparo do sleep do player: cancela o
            // crossfade (o fadePlayer seguiria tocando),
            // limpa a intencao de tocar e devolve o volume
            // interno pra 1. Pausar so o player principal
            // deixava a proxima faixa muda ou tocando sozinha.
            a.sleepFire();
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
            o.put("profile", a.profilePart());
            if (a.cineItem != null
                    && title.startsWith(a.cineItem.title)) {
                o.put("genres", a.nz(a.cineItem.extra));
                o.put("ageRating", a.nz(a.cineItem.ageRating));
            }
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
            if (!NetGuard.isHttpUrl(c.url)
                    || CineSourceCore.isHlsUrl(c.url))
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
                } catch (DownloadPaused paused) {
                    downloadingMovies.remove(title);
                    toast("Download pausado: " + title);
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
                if (a.downloadPauseRequested(
                        Bloco3Core.DL_MOVIE, title, title)) {
                    a.pausedDownloadIds.remove(
                        Bloco3Core.DL_MOVIE + "|" + title);
                    saveMovieProgress(title, "", image,
                        "paused",
                        total > 0 ? (int) (done * 100 / total)
                            : 0, done);
                    throw new DownloadPaused();
                }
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
            o.put("profile", a.profilePart());
            if (a.cineItem != null
                    && title.startsWith(a.cineItem.title)) {
                o.put("genres", a.nz(a.cineItem.extra));
                o.put("ageRating", a.nz(a.cineItem.ageRating));
            }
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
    // Titulo ja baixado (mesmo perfil): toca do arquivo.
    // Usado quando o streaming falha em todas as fontes.
    boolean playDownloadedByTitle(String title) {
        try {
            JSONArray idx = movieIndex();
            for (int i = 0; i < idx.length(); i++) {
                JSONObject o = idx.optJSONObject(i);
                if (o == null) continue;
                if (!title.equals(o.optString("title"))) continue;
                if (!"done".equals(o.optString("state", "done")))
                    continue;
                String prof = o.optString("profile", "");
                if (!prof.isEmpty()
                        && !prof.equals(a.profilePart()))
                    continue;
                java.io.File f = new java.io.File(movieDir(),
                    o.optString("file"));
                if (!f.exists() || f.length() < 1000000)
                    continue;
                playDownloaded(o);
                return true;
            }
        } catch (Exception ignored) {}
        return false;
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
        // Download tambem continua onde parou: titulo do
        // arquivo carrega T:E da serie; posicao salva casa
        // pelo titulo (id vazio) no mesmo perfil/convidado.
        java.util.regex.Matcher em = java.util.regex.Pattern
            .compile(" T(\\d+):E(\\d+)$").matcher(it.title);
        if (em.find()) {
            it.kind2 = "series";
            a.cineSeason = Integer.parseInt(em.group(1));
            a.cineEpisode = Integer.parseInt(em.group(2));
            it.title = it.title.substring(0, em.start());
        } else {
            it.kind2 = "movie"; a.cineSeason = 1; a.cineEpisode = 1;
        }
        long saved = a.cineSavedPos(it, a.cineSeason, a.cineEpisode);
        a.cineExplicitRestart = saved <= 0;
        a.cineDurOverride = 0;
        a.cineArmPendingSeek(saved);
        a.cineSessionActive = true; a.cineStarted = false;
        a.setNowKind("cine"); a.nowItem = it;
        a.cineItem = it;
        a.playStreamItem(it, "cine", saved);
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
    // Tempo A: consentimento explicito sobre addons/tokens.
    // Padrao honesto: sem addons, sem links pessoais, sem
    // tokens. Com: dito antes. O arquivo sai sempre cifrado
    // com senha escolhida na hora (BackupCryptoCore); senha
    // perdida = backup irrecuperavel, dito antes tambem.
    // Importacao aceita o cifrado (pede a senha) e continua
    // aceitando o backup antigo legivel v1/v2.
    Boolean pendingExportSecrets = null;
    char[] pendingExportPassword = null;
    void clearPendingExport() {
        pendingExportSecrets = null;
        BackupCryptoCore.wipe(pendingExportPassword);
        pendingExportPassword = null;
    }
    void exportBackup() {
        guardSensitive(new Runnable() { public void run() {
            exportBackupGuarded();
        }});
    }
    void exportBackupGuarded() {
        int addons = jsonArrayLen("addons_v2");
        String msg = "O backup guarda perfis, curtidas, "
            + "playlists, continuar assistindo e ajustes, num "
            + "arquivo cifrado com uma senha que você escolhe "
            + "na próxima tela.\n\n"
            + "Sem addons e tokens: addons, links pessoais e "
            + "tokens NÃO vão no arquivo e não voltam na "
            + "importação.\n\n"
            + "Com addons e tokens: vão cifrados dentro do "
            + "arquivo"
            + (addons > 0 ? " (" + addons + " addon(s))" : "")
            + ". Quem tiver o arquivo E a senha usa suas "
            + "contas. Guarde os dois em lugar seguro e não "
            + "envie para ninguém.\n\n"
            + "Se esquecer a senha, o backup não abre: ninguém "
            + "consegue recuperar, nem o Lil Hub.\n\n"
            + "Downloads offline não vão em nenhum dos dois.";
        new AlertDialog.Builder(a,
                android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Guardar backup")
            .setMessage(msg)
            .setPositiveButton("Sem addons e tokens",
                new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int w) {
                        askExportBackupPassword(false);
                    } })
            .setNeutralButton("Com addons e tokens",
                new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int w) {
                        askExportBackupPassword(true);
                    } })
            .setNegativeButton("Cancelar", null).show();
    }
    // Campo de senha do backup: mascarado, foco alcancavel por
    // toque e por D-pad (a ordem de foco e ligada na mao nos
    // dialogos, campo -> campo -> botao).
    EditText backupPasswordField(String hint) {
        EditText et = new EditText(a);
        et.setHint(hint);
        et.setInputType(InputType.TYPE_CLASS_TEXT
            | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        et.setTransformationMethod(
            PasswordTransformationMethod.getInstance());
        et.setSingleLine(true);
        et.setFocusable(true);
        et.setFocusableInTouchMode(true);
        et.setAutofillHints(View.AUTOFILL_HINT_PASSWORD);
        return et;
    }
    LinearLayout backupPasswordBox(EditText first,
            EditText second) {
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (24 * a.getResources()
            .getDisplayMetrics().density);
        box.setPadding(pad, pad / 2, pad, 0);
        box.addView(first, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT));
        if (second != null) {
            LinearLayout.LayoutParams lp =
                new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.topMargin = pad / 2;
            box.addView(second, lp);
        }
        return box;
    }
    char[] fieldChars(EditText et) {
        int len = et.getText().length();
        char[] out = new char[len];
        et.getText().getChars(0, len, out, 0);
        return out;
    }
    // Senha da exportacao: minimo do BackupCryptoCore e
    // confirmacao igual. Erro nao fecha o dialogo (o botao e
    // religado depois do show) e nao guarda senha nenhuma.
    void askExportBackupPassword(final boolean secrets) {
        final EditText passEt = backupPasswordField(
            "Senha do backup (mínimo "
                + BackupCryptoCore.MIN_PASSWORD + " caracteres)");
        final EditText againEt = backupPasswordField(
            "Repita a senha");
        passEt.setId(View.generateViewId());
        againEt.setId(View.generateViewId());
        passEt.setNextFocusDownId(againEt.getId());
        againEt.setNextFocusDownId(android.R.id.button1);
        passEt.setImeOptions(
            android.view.inputmethod.EditorInfo.IME_ACTION_NEXT);
        againEt.setImeOptions(
            android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
        String msg = (secrets
            ? "Este backup vai com addons e tokens cifrados. "
                + "Quem tiver o arquivo e a senha usa suas "
                + "contas.\n\n"
            : "")
            + "Guarde a senha em lugar seguro: sem ela o "
            + "backup não abre e ninguém consegue recuperar.";
        final AlertDialog dlg = new AlertDialog.Builder(a,
                android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Senha do backup")
            .setMessage(msg)
            .setView(backupPasswordBox(passEt, againEt))
            .setPositiveButton("Continuar", null)
            .setNegativeButton("Cancelar",
                new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int w) {
                        clearPendingExport();
                    } })
            .create();
        dlg.setOnCancelListener(
            new DialogInterface.OnCancelListener() {
                public void onCancel(DialogInterface d) {
                    clearPendingExport();
                } });
        dlg.show();
        final View.OnClickListener confirm =
            new View.OnClickListener() {
                public void onClick(View v) {
                    char[] pass = fieldChars(passEt);
                    char[] again = fieldChars(againEt);
                    try {
                        if (pass.length
                                < BackupCryptoCore.MIN_PASSWORD) {
                            toast("Senha precisa de pelo menos "
                                + BackupCryptoCore.MIN_PASSWORD
                                + " caracteres.");
                            passEt.requestFocus();
                            return;
                        }
                        if (!java.util.Arrays.equals(pass, again)) {
                            toast("As senhas não são iguais. "
                                + "Confira e tente de novo.");
                            againEt.setText("");
                            againEt.requestFocus();
                            return;
                        }
                        clearPendingExport();
                        pendingExportSecrets =
                            Boolean.valueOf(secrets);
                        pendingExportPassword =
                            java.util.Arrays.copyOf(pass,
                                pass.length);
                    } finally {
                        BackupCryptoCore.wipe(pass);
                        BackupCryptoCore.wipe(again);
                    }
                    passEt.setText("");
                    againEt.setText("");
                    dlg.dismiss();
                    exportBackupNow();
                } };
        dlg.getButton(DialogInterface.BUTTON_POSITIVE)
            .setOnClickListener(confirm);
        againEt.setOnEditorActionListener(
            new TextView.OnEditorActionListener() {
                public boolean onEditorAction(TextView v,
                        int actionId, KeyEvent event) {
                    if (actionId == android.view.inputmethod
                            .EditorInfo.IME_ACTION_DONE) {
                        confirm.onClick(v);
                        return true;
                    }
                    return false;
                } });
        if (!a.PHONE) passEt.requestFocus();
    }
    void exportBackupNow() {
        try {
            String name = "lilhub-backup-"
                + new SimpleDateFormat("yyyy-MM-dd", Locale.US)
                    .format(new java.util.Date()) + ".json";
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("application/json");
            i.putExtra(Intent.EXTRA_TITLE, name);
            a.startActivityForResult(i, REQ_EXPORT);
        } catch (Exception e) {
            clearPendingExport();
            toast("Não consegui abrir o seletor de arquivos.");
        }
    }
    // Senha da importacao cifrada. Erro de abertura (senha
    // errada ou arquivo danificado, sem distinguir) volta para
    // este dialogo com aviso generico; nada e aplicado antes
    // de o envelope abrir e passar pela previa de sempre.
    void askImportBackupPassword(final String text,
            final boolean retry) {
        final EditText passEt = backupPasswordField(
            "Senha do backup");
        passEt.setId(View.generateViewId());
        passEt.setNextFocusDownId(android.R.id.button1);
        passEt.setImeOptions(
            android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
        final AlertDialog dlg = new AlertDialog.Builder(a,
                android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Backup cifrado")
            .setMessage(retry
                ? "Não consegui abrir este backup. Confira a "
                    + "senha e tente de novo; se o arquivo "
                    + "estiver danificado, ele não abre. Nada "
                    + "foi importado."
                : "Este backup está cifrado. Digite a senha "
                    + "escolhida quando ele foi guardado.")
            .setView(backupPasswordBox(passEt, null))
            .setPositiveButton("Abrir backup", null)
            .setNegativeButton("Cancelar", null)
            .create();
        dlg.show();
        final View.OnClickListener open =
            new View.OnClickListener() {
                public void onClick(View v) {
                    final char[] pass = fieldChars(passEt);
                    if (pass.length == 0) {
                        BackupCryptoCore.wipe(pass);
                        toast("Digite a senha do backup.");
                        passEt.requestFocus();
                        return;
                    }
                    passEt.setText("");
                    dlg.dismiss();
                    toast("Abrindo backup…");
                    a.net.execute(new Runnable() {
                        public void run() {
                            String inner;
                            try {
                                inner = BackupCryptoCore
                                    .decrypt(text, pass);
                            } finally {
                                BackupCryptoCore.wipe(pass);
                            }
                            if (inner == null) {
                                a.ui.post(new Runnable() {
                                    public void run() {
                                        askImportBackupPassword(
                                            text, true);
                                    } });
                                return;
                            }
                            handleImportedBackupText(inner);
                        } });
                } };
        dlg.getButton(DialogInterface.BUTTON_POSITIVE)
            .setOnClickListener(open);
        passEt.setOnEditorActionListener(
            new TextView.OnEditorActionListener() {
                public boolean onEditorAction(TextView v,
                        int actionId, KeyEvent event) {
                    if (actionId == android.view.inputmethod
                            .EditorInfo.IME_ACTION_DONE) {
                        open.onClick(v);
                        return true;
                    }
                    return false;
                } });
        if (!a.PHONE) passEt.requestFocus();
    }
    void importBackup() {
        guardSensitive(new Runnable() { public void run() {
            importBackupGuarded();
        }});
    }
    void importBackupGuarded() {
        try {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            a.startActivityForResult(i, REQ_IMPORT);
        } catch (Exception e) { toast("Não consegui abrir o seletor de arquivos."); }
    }
    String displayName(Uri uri) {
        Cursor c = null;
        try {
            c = a.getContentResolver().query(uri,
                new String[]{OpenableColumns.DISPLAY_NAME},
                null, null, null);
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(
                    OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return nz(c.getString(idx));
            }
        } catch (Exception ignored) {
        } finally { if (c != null) c.close(); }
        return "";
    }
    String readUriText(Uri uri, long maxBytes) throws Exception {
        InputStream in = a.getContentResolver().openInputStream(uri);
        if (in == null) throw new Exception("sem leitura");
        try {
            BufferedReader br = new BufferedReader(
                new InputStreamReader(in, "UTF-8"));
            StringBuilder sb = new StringBuilder();
            char[] buf = new char[16384]; int n;
            while ((n = br.read(buf)) > 0) {
                if (sb.length() + n > maxBytes)
                    throw new Exception("grande demais");
                sb.append(buf, 0, n);
            }
            br.close();
            return sb.toString();
        } finally {
            try { in.close(); } catch (Exception ignored) {}
        }
    }
    String backupReportText(UpdateCore.BackupReport r) {
        StringBuilder sb = new StringBuilder();
        sb.append(r.applied).append(" item(ns) entram");
        if (r.ignored() > 0) {
            sb.append(", ").append(r.ignored())
                .append(" ficam de fora");
            java.util.List<String> parts = new ArrayList<>();
            if (r.ignoredSecret > 0) parts.add(r.ignoredSecret
                + " de addons/tokens sem permissão");
            if (r.ignoredUnknown > 0) parts.add(r.ignoredUnknown
                + " desconhecido(s)");
            if (r.ignoredType > 0) parts.add(r.ignoredType
                + " com formato errado");
            if (r.ignoredTooBig > 0) parts.add(r.ignoredTooBig
                + " grande(s) demais");
            if (r.ignoredDevice > 0) parts.add(r.ignoredDevice
                + " so do outro aparelho");
            if (r.ignoredMalformed > 0) parts.add(
                r.ignoredMalformed + " ilegível(is)");
            sb.append(" (");
            for (int i = 0; i < parts.size(); i++) {
                if (i > 0) sb.append(", ");
                sb.append(parts.get(i));
            }
            sb.append(")");
        }
        sb.append(".");
        return sb.toString();
    }
    void applyImportedBackup(final JSONObject data,
            final boolean withSecrets) {
        guardSensitive(new Runnable() { public void run() {
            applyImportedBackupNow(data, withSecrets);
        }});
    }
    void applyImportedBackupNow(final JSONObject data,
            final boolean withSecrets) {
        // Zero itens uteis nunca substitui nada neste aparelho.
        boolean effectiveSecrets = withSecrets
            || a.prefs.getBoolean("backup_include_secrets", false);
        if (previewImport(data, effectiveSecrets).applied == 0) {
            toast("Nada foi importado: nenhum item do arquivo "
                + "pode ser usado neste aparelho.");
            return;
        }
        if (withSecrets)
            a.prefs.edit().putBoolean(
                "backup_include_secrets", true).apply();
        UpdateCore.BackupReport report =
            applyData(data, true, APPLY_IMPORT);
        refreshSettings();
        if (report.applied == 0) {
            toast("Nada foi importado: nenhum item do arquivo "
                + "pode ser usado neste aparelho.");
            return;
        }
        new AlertDialog.Builder(a,
                android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Backup importado")
            .setMessage(backupReportText(report)
                + "\n\nConta e pareamento deste aparelho ficaram.")
            .setPositiveButton("Fechar", null).show();
    }
    boolean onActivityResult(int req, int result, Intent data) {
        if (req != REQ_EXPORT && req != REQ_IMPORT) return false;
        if (result != android.app.Activity.RESULT_OK || data == null
                || data.getData() == null) {
            if (req == REQ_EXPORT) {
                clearPendingExport();
                toast("Backup não guardado: nada foi escolhido.");
            }
            return true;
        }
        final Uri uri = data.getData();
        if (req == REQ_EXPORT) {
            final boolean secrets = pendingExportSecrets != null
                ? pendingExportSecrets.booleanValue()
                : a.prefs.getBoolean("backup_include_secrets", false);
            final char[] password = pendingExportPassword;
            pendingExportSecrets = null;
            pendingExportPassword = null;
            if (password == null) {
                toast("Backup não guardado: escolha a senha "
                    + "de novo. Nada foi marcado como pronto.");
                return true;
            }
            toast("Guardando backup cifrado…");
            a.net.execute(new Runnable() { public void run() {
                try {
                    String json = exportBundle(secrets).toString(2);
                    String envelope = BackupCryptoCore
                        .encrypt(json, password);
                    if (envelope == null)
                        throw new Exception("cifra falhou");
                    OutputStream os = a.getContentResolver()
                        .openOutputStream(uri, "wt");
                    if (os == null) throw new Exception("sem escrita");
                    os.write(envelope.getBytes("UTF-8"));
                    os.flush(); os.close();
                    // Exportacao verificada quando o provedor
                    // permite reler: reler, decifrar com a senha
                    // escolhida e conferir o bundle de dentro.
                    // Sem releitura, diz a verdade em vez de
                    // fingir conferencia.
                    boolean verified = false;
                    String back = null;
                    try {
                        back = readUriText(uri, 32L * 1024 * 1024);
                    } catch (Exception e) {
                        back = null; // provedor nao deixou reler
                    }
                    if (back != null) {
                        String inner = BackupCryptoCore
                            .decrypt(back, password);
                        UpdateCore.BackupInfo info = inner == null
                            ? null
                            : UpdateCore.parseBackup(inner);
                        if (info == null || !info.valid) {
                            toast("O arquivo guardado nao passou "
                                + "na conferencia. Guarde de novo; "
                                + "nada foi marcado como pronto.");
                            return;
                        }
                        verified = info.checksumOk;
                    }
                    // Escrita cifrada fechada sem erro confirma o
                    // preparo (Tempo A, como antes); conferencia
                    // e bonus, nao condicao inventada.
                    markGuestMigrationReady("backup");
                    final String name = displayName(uri);
                    final boolean wasVerified = verified;
                    a.ui.post(new Runnable() { public void run() {
                        String where = name.isEmpty() ? ""
                            : " (" + name + ")";
                        toast(wasVerified
                            ? "Backup cifrado guardado e conferido"
                                + where + ". Guarde a senha: sem "
                                + "ela o backup não abre."
                                + (secrets ? " Tem addons e "
                                    + "tokens dentro." : "")
                            : "Backup cifrado guardado" + where
                                + ", mas não consegui reler para "
                                + "conferir. Confira onde guardou "
                                + "e guarde a senha.");
                        refreshSettings();
                    }});
                } catch (Exception e) {
                    toast("Guardar backup falhou. Nada foi marcado "
                        + "como pronto.");
                } finally {
                    BackupCryptoCore.wipe(password);
                }
            }});
        } else {
            a.net.execute(new Runnable() { public void run() {
                try {
                    final String text = readUriText(uri,
                        32L * 1024 * 1024);
                    if (BackupCryptoCore.isEncryptedBackup(text)) {
                        a.ui.post(new Runnable() {
                            public void run() {
                                askImportBackupPassword(text, false);
                            } });
                        return;
                    }
                    // Legado legivel v1/v2: caminho de sempre.
                    handleImportedBackupText(text);
                } catch (Exception e) {
                    toast("Importar backup falhou: arquivo inválido. "
                        + "Nada foi alterado.");
                }
            }});
        }
        return true;
    }
    // Bundle legivel (legado v1/v2 ou ja decifrado do envelope):
    // conferencia, previa e consentimento de sempre, com o
    // isolamento de perfil/infantil do applyData. Roda em
    // segundo plano e posta a previa na tela.
    void handleImportedBackupText(final String text) {
        try {
            final UpdateCore.BackupInfo info =
                UpdateCore.parseBackup(text);
            if (!info.valid) {
                toast("checksum".equals(info.error)
                    ? "Este backup está danificado: a "
                        + "conferência não bateu. Nada foi "
                        + "importado."
                    : "version".equals(info.error)
                    ? "Este backup é de uma versão mais nova "
                        + "do Lil Hub. Atualize o app antes "
                        + "de importar."
                    : "Arquivo não é um backup do Lil Hub. "
                        + "Nada foi importado.");
                return;
            }
            final JSONObject root = new JSONObject(text);
            final JSONObject fData = root.optJSONObject("data");
            if (fData == null) {
                toast("Arquivo não é um backup do Lil Hub.");
                return;
            }
            a.ui.post(new Runnable() { public void run() {
                boolean toggle = a.prefs.getBoolean(
                    "backup_include_secrets", false);
                UpdateCore.BackupReport preview =
                    previewImport(fData, toggle);
                if (preview.applied == 0
                        && !(info.includesSecrets && !toggle
                            && previewImport(fData, true)
                                .applied > 0)) {
                    new AlertDialog.Builder(a,
                        android.R.style
                            .Theme_Material_Dialog_Alert)
                        .setTitle("Nada para importar")
                        .setMessage(backupReportText(preview)
                            + "\n\nNada foi alterado neste "
                            + "aparelho.")
                        .setPositiveButton("Fechar", null)
                        .show();
                    return;
                }
                StringBuilder msg = new StringBuilder();
                msg.append("Substitui perfis, curtidas, "
                    + "playlists, continuar e ajustes pelos "
                    + "do arquivo. Conta e pareamento deste "
                    + "aparelho ficam.\n\n");
                msg.append("Prévia: ")
                    .append(backupReportText(preview))
                    .append("\n");
                if (info.version >= 2) {
                    msg.append(info.checksumOk
                        ? "Arquivo conferido.\n"
                        : "Arquivo sem conferência.\n");
                    if (!info.edition.isEmpty()
                            && !info.edition.equals(
                                editionName()))
                        msg.append("Backup feito em outra "
                            + "edição do app; alguns ajustes "
                            + "podem não servir aqui.\n");
                    Long movies = info.counts.get(
                        "downloadsNotIncludedMovies");
                    Long songs = info.counts.get(
                        "downloadsNotIncludedSongs");
                    long dl = (movies == null ? 0 : movies)
                        + (songs == null ? 0 : songs);
                    if (dl > 0)
                        msg.append("Downloads offline não "
                            + "vêm no backup e não voltam "
                            + "com a importação.\n");
                } else {
                    msg.append("Backup antigo, sem "
                        + "conferência de arquivo.\n");
                }
                if (info.includesSecrets && !toggle)
                    msg.append("\nO arquivo tem addons e "
                        + "tokens. Eles só entram se você "
                        + "escolher importar com eles.");
                else if (!info.includesSecrets)
                    msg.append("\nEste backup não tem "
                        + "addons nem tokens.");
                AlertDialog.Builder builder =
                    new AlertDialog.Builder(a,
                        android.R.style
                            .Theme_Material_Dialog_Alert)
                    .setTitle("Importar backup?")
                    .setMessage(msg.toString())
                    .setPositiveButton(toggle
                            || !info.includesSecrets
                        ? "Importar" : "Importar sem eles",
                        new DialogInterface.OnClickListener() {
                            public void onClick(
                                    DialogInterface d, int w) {
                                applyImportedBackup(fData,
                                    false);
                            } })
                    .setNegativeButton("Cancelar", null);
                if (info.includesSecrets && !toggle)
                    builder.setNeutralButton(
                        "Importar com addons e tokens",
                        new DialogInterface.OnClickListener() {
                            public void onClick(
                                    DialogInterface d, int w) {
                                applyImportedBackup(fData,
                                    true);
                            } });
                builder.show();
            }});
        } catch (Exception e) {
            toast("Importar backup falhou: arquivo inválido. "
                + "Nada foi alterado.");
        }
    }

    // ---------- EPG (grade de programacao + lembrete) ----------
    // Bloco 4: grade XMLTV (padrao brasileiro, URL do usuario
    // ou x-tvg-url da propria lista M3U) + timelines do Pluto
    // quando a fonte traz. Canal sem programa casado mostra
    // fallback honesto e continua na lista/player.
    // Infantil: so canal permitido e programa permitido.
    static final String EPG_DEFAULT =
        "https://epgshare01.online/epgshare01/epg_ripper_BR2.xml.gz";
    String epgUrl() {
        String u = a.prefs.getString("epg_url", "").trim();
        if (!u.isEmpty()) return u;
        String auto = a.prefs.getString("epg_url_auto", "").trim();
        if (Bloco4Core.validPublicHttpsUrl(auto)) return auto;
        return EPG_DEFAULT;
    }
    File epgFile() { return new File(a.getFilesDir(), "epg.xml"); }
    // Download sincrono (thread de rede): true se a grade nova
    // entrou no cache. O caminho antigo disparava o download
    // assincrono e parseava na hora o arquivo que ainda nao
    // existia -- grade vazia na primeira abertura.
    boolean refreshEpgBlocking() {
        File tmp = null;
        try {
            String url = epgUrl();
            HttpURLConnection c = (HttpURLConnection) new URL(
                NetGuard.secure(url)).openConnection();
            c.setConnectTimeout(12000); c.setReadTimeout(60000);
            c.setRequestProperty("User-Agent", "LilHub/2.15");
            if (c.getResponseCode() >= 400)
                throw new Exception("HTTP " + c.getResponseCode());
            InputStream in = c.getInputStream();
            if (url.endsWith(".gz")
                    || "gzip".equalsIgnoreCase(
                        c.getContentEncoding()))
                in = new GZIPInputStream(in);
            tmp = new File(epgFile().getAbsolutePath() + "."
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
            if (!tmp.renameTo(epgFile()))
                throw new Exception("cache");
            a.prefs.edit().putLong("epg_cache_at",
                System.currentTimeMillis()).apply();
            epgProgrammes = null; epgChannelNames = null;
            epgIndex = null; epgState = 0;
            return loadEpg();
        } catch (Exception e) {
            if (tmp != null) try { tmp.delete(); }
                catch (Exception ignored) {}
            android.util.Log.i("LilHub", "epg download falhou");
            return false;
        }
    }
    void refreshEpg(final boolean announce) {
        if (announce) toast("Atualizando grade de programação…");
        a.net.execute(new Runnable() { public void run() {
            boolean ok = refreshEpgBlocking();
            if (announce) toast(ok
                ? "Grade de programação atualizada"
                : "Não consegui baixar a grade agora.");
            if (ok) notifyEpgWaiters();
            refreshSettings();
        }});
    }
    String normChannel(String s) {
        return Bloco4Core.normChannelName(s);
    }
    // Parse XMLTV pelo Bloco4Core + indice por canal.
    // Chamado fora da thread da tela (showEpg/card async).
    boolean loadEpg() {
        if (epgProgrammes != null) return !epgProgrammes.isEmpty();
        File f = epgFile();
        if (!f.exists()) { epgState = 2; return false; }
        try {
            StringBuilder sb = new StringBuilder();
            BufferedReader br = new BufferedReader(
                new InputStreamReader(new FileInputStream(f),
                    "UTF-8"));
            char[] buf = new char[16384]; int n;
            while ((n = br.read(buf)) > 0) sb.append(buf, 0, n);
            br.close();
            Bloco4Core.EpgData data = Bloco4Core.parseXmltv(
                sb.toString(), System.currentTimeMillis(),
                3600000L, 48L * 3600000L);
            epgChannelNames = data.channelNames;
            epgProgrammes = data.progs;
            epgIndex = Bloco4Core.buildIndex(data.progs);
            epgState = data.progs.isEmpty() ? 2 : 1;
            return !data.progs.isEmpty();
        } catch (Exception e) {
            android.util.Log.i("LilHub", "epg parse falhou");
            epgState = 2;
            return false;
        }
    }
    void notifyEpgWaiters() {
        List<Runnable> waiters;
        synchronized (epgWaiters) {
            waiters = new ArrayList<>(epgWaiters);
            epgWaiters.clear();
        }
        for (final Runnable r : waiters) a.ui.post(r);
    }
    // Garante a grade em segundo plano sem bloquear a lista:
    // cache em disco entra primeiro (callback progressivo),
    // download so se ausente/velho, e todo callback registrado
    // e chamado (o segundo pedido nao some mais). Sem grade
    // no fim, epgState=2 e a tela mostra o fallback honesto.
    void ensureEpgAsync(final Runnable done) {
        if (epgState == 1 && epgProgrammes != null) {
            if (done != null) a.ui.post(done);
            return;
        }
        synchronized (epgWaiters) {
            if (done != null) epgWaiters.add(done);
            if (epgLoading) return;
            epgLoading = true;
        }
        final long gen = accountGeneration;
        a.net.execute(new Runnable() { public void run() {
            try {
                boolean have = loadEpg();
                if (have && gen == accountGeneration)
                    notifyEpgWaiters();
                long at = a.prefs.getLong("epg_cache_at", 0);
                boolean stale = !epgFile().exists()
                    || System.currentTimeMillis() - at
                        > 12L * 3600000L;
                if (stale && gen == accountGeneration) {
                    boolean ok = refreshEpgBlocking();
                    if (!ok && epgProgrammes == null)
                        epgState = 2;
                }
            } catch (Exception ignored) {
                if (epgProgrammes == null) epgState = 2;
            }
            epgLoading = false;
            if (gen == accountGeneration) notifyEpgWaiters();
            else synchronized (epgWaiters) { epgWaiters.clear(); }
        }});
    }
    // Programas do canal: Pluto usa as timelines da propria
    // fonte; o resto casa na grade XMLTV pelo indice.
    List<Bloco4Core.Prog> epgSchedule(MainActivity.Item channel,
            int limit) {
        if (channel == null) return new ArrayList<>();
        long now = System.currentTimeMillis();
        // Canal agrupado: a grade pode vir de qualquer fonte
        // dele (Pluto/addon), nao so do representante do card.
        List<MainActivity.Item> copies = new ArrayList<>();
        copies.add(channel);
        if (channel.tvAlts != null) copies.addAll(channel.tvAlts);
        for (MainActivity.Item copy : copies) {
            if ("pluto-tv".equals(copy.kind2)
                    || "addon-tv".equals(copy.kind2)) {
                String key = "addon-tv".equals(copy.kind2)
                    ? copy.url : copy.id;
                List<Bloco4Core.Prog> tl = epgPluto.get(key);
                if (tl != null && !tl.isEmpty())
                    return Bloco4Core.scheduleFor(tl, key,
                        channel.title, now, limit);
            }
        }
        if (epgIndex != null)
            return Bloco4Core.scheduleIndexed(epgIndex,
                channel.id, channel.title, now, limit);
        if (epgProgrammes == null) return new ArrayList<>();
        return Bloco4Core.scheduleFor(epgProgrammes, channel.id,
            channel.title, now, limit);
    }
    Bloco4Core.Prog[] epgNowNext(MainActivity.Item channel) {
        Bloco4Core.EpgCard card = epgCardFor(channel);
        return new Bloco4Core.Prog[]{card.cur, card.next};
    }
    // Card integrado do canal (atual + progresso + proximo),
    // infantil aplicado dentro do core.
    Bloco4Core.EpgCard epgCardFor(MainActivity.Item channel) {
        if (channel == null) return new Bloco4Core.EpgCard();
        return Bloco4Core.epgCard(epgSchedule(channel, 4),
            System.currentTimeMillis(), a.kidsActive(),
            channel.title, channel.extra);
    }
    boolean epgKnownFor(MainActivity.Item channel) {
        if (channel == null) return false;
        List<MainActivity.Item> copies = new ArrayList<>();
        copies.add(channel);
        if (channel.tvAlts != null) copies.addAll(channel.tvAlts);
        for (MainActivity.Item copy : copies) {
            if ("pluto-tv".equals(copy.kind2)
                    && epgPluto.containsKey(copy.id))
                return true;
            if ("addon-tv".equals(copy.kind2)
                    && epgPluto.containsKey(copy.url))
                return true;
        }
        return epgState != 0;
    }
    // Rotulo curto p/ card/player, so com a grade ja em
    // memoria (nunca IO na thread da tela). Carregando diz
    // carregando; pronta/indisponivel sem casamento diz o
    // fallback honesto. Nunca vazio com canal valido.
    String epgNowLabel(MainActivity.Item channel) {
        if (channel == null) return "";
        if (!epgKnownFor(channel)) return Bloco4Core.EPG_LOADING;
        Bloco4Core.EpgCard card = epgCardFor(channel);
        if (!card.hasProgramme) return Bloco4Core.EPG_FALLBACK;
        return card.curLabel
            + (card.nextLabel.isEmpty() ? ""
                : " · " + card.nextLabel);
    }
    String fmtHour(long ms) {
        return Bloco4Core.fmtHour(ms, null);
    }
    // Grade progressiva: a lista abre na hora (cache de canais
    // ou o que ja esta em memoria) com fechar explicito; a
    // programacao entra depois, em levas, sem bloquear a tela
    // nem esvaziar o que ja apareceu. Visual solido
    // #111018/#1B1926/#8B5CF6, sem blur; infantil so canal e
    // programa permitidos.
    void showEpg() {
        final long gen = accountGeneration;
        final String pid = a.profilePart();
        LinearLayout page = a.col();
        a.pad(page, a.PHONE ? 28 : 48, 24, a.PHONE ? 28 : 48, 32);
        page.setBackgroundColor(a.kidsActive()
            ? Bloco4Core.KIDS_BG : SettingsStyleCore.BG);
        LinearLayout head = a.row();
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = a.tv("Grade de programação", 28,
            SettingsStyleCore.TXT, true);
        head.addView(title, a.lpM(0, -2, 0, 0, 12, 0));
        ((LinearLayout.LayoutParams) title.getLayoutParams())
            .weight = 1;
        TextView closeTop = a.tv("Fechar", 16,
            SettingsStyleCore.TXT, true);
        a.pad(closeTop, 26, 13, 26, 13);
        closeTop.setBackground(a.round(
            a.kidsActive() ? Bloco4Core.KIDS_CARD
                : SettingsStyleCore.CARD, 40));
        a.focusable(closeTop, SettingsStyleCore.CARD, 40);
        closeTop.setContentDescription("Fechar grade");
        closeTop.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { a.closeOverlay(); }
        });
        head.addView(closeTop);
        page.addView(head);
        final TextView sub = a.tv("Carregando canais…", 14,
            SettingsStyleCore.MUT, false);
        page.addView(sub, a.lpM(-1, -2, 0, 8, 0, 18));
        final LinearLayout rowsBox = a.col();
        page.addView(rowsBox);
        TextView close = a.tv("Fechar grade", 17,
            SettingsStyleCore.TXT, true);
        close.setGravity(Gravity.CENTER);
        a.pad(close, 24, 20, 24, 20);
        close.setBackground(a.round(
            a.kidsActive() ? Bloco4Core.KIDS_CARD
                : SettingsStyleCore.CARD, 16));
        a.focusable(close, SettingsStyleCore.CARD, 16);
        close.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { a.closeOverlay(); }
        });
        page.addView(close, a.lpM(-1, -2, 0, 10, 0, 0));
        ScrollView sv = new ScrollView(a);
        sv.setBackgroundColor(a.kidsActive()
            ? Bloco4Core.KIDS_BG : SettingsStyleCore.BG);
        sv.addView(page);
        a.overlayKind = "epg";
        a.showOverlay(sv);
        // Canais do cache/memoria primeiro; rede completa depois
        // pelo loadTvChannels (que ja entrega cache na hora).
        a.loadTvChannels(new MainActivity.Cb<List<MainActivity.Item>>() {
            public void ok(final List<MainActivity.Item> chansIn) {
                if (gen != accountGeneration
                        || !pid.equals(a.profilePart())
                        || !"epg".equals(a.overlayKind)) return;
                final List<MainActivity.Item> chans =
                    a.kidsTvFilter(chansIn);
                renderEpgRows(rowsBox, sub, chans, gen, pid);
                ensureEpgAsync(new Runnable() { public void run() {
                    if (gen != accountGeneration
                            || !pid.equals(a.profilePart())
                            || !"epg".equals(a.overlayKind))
                        return;
                    renderEpgRows(rowsBox, sub, chans, gen, pid);
                }});
            }
        });
    }
    void renderEpgRows(final LinearLayout rowsBox,
            final TextView sub,
            final List<MainActivity.Item> chans,
            final long gen, final String pid) {
        rowsBox.removeAllViews();
        if (chans == null || chans.isEmpty()) {
            sub.setText(a.kidsActive()
                ? "Nenhum canal infantil agora."
                : "Nenhum canal agora.");
            rowsBox.addView(a.tv(Bloco4Core.EPG_FALLBACK, 15,
                SettingsStyleCore.MUT, false));
            return;
        }
        sub.setText(epgState == 0
            ? "Canais carregados · buscando a programação…"
            : "Agora e a seguir · toque assiste · segurar cria "
                + "lembrete do próximo");
        final int total = Math.min(chans.size(), 160);
        final int[] shown = {0};
        final Runnable[] leva = new Runnable[1];
        leva[0] = new Runnable() { public void run() {
            if (gen != accountGeneration
                    || !pid.equals(a.profilePart())
                    || !"epg".equals(a.overlayKind)) return;
            int from = shown[0];
            int to = Math.min(total, from + 24);
            for (int i = from; i < to; i++)
                rowsBox.addView(epgRowView(chans.get(i), chans,
                    pid));
            shown[0] = to;
            if (shown[0] < total)
                a.ui.postDelayed(leva[0], 16);
        }};
        leva[0].run();
    }
    View epgRowView(final MainActivity.Item ch,
            final List<MainActivity.Item> chans, final String pid) {
        final Bloco4Core.EpgCard card = epgCardFor(ch);
        boolean known = epgKnownFor(ch);
        LinearLayout r = a.row();
        r.setGravity(Gravity.CENTER_VERTICAL);
        a.pad(r, 20, 16, 20, 16);
        r.setBackground(a.round(a.kidsActive()
            ? Bloco4Core.KIDS_CARD : SettingsStyleCore.CARD, 16));
        a.focusable(r, SettingsStyleCore.CARD, 16);
        android.widget.ImageView logo =
            new android.widget.ImageView(a);
        logo.setScaleType(
            android.widget.ImageView.ScaleType.FIT_CENTER);
        logo.setBackground(a.round(
            a.kidsActive() ? Bloco4Core.KIDS_CARD2
                : SettingsStyleCore.CARD2, 10));
        r.addView(logo, a.lp(a.s(150), a.s(84)));
        a.loadImg(logo, ch.image, a.s(180));
        LinearLayout texts = a.col();
        TextView name = a.tv(ch.title, 18,
            SettingsStyleCore.TXT, true);
        name.setMaxLines(1);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        texts.addView(name);
        String curText = !known ? Bloco4Core.EPG_LOADING
            : card.hasProgramme ? card.curLabel
            : Bloco4Core.EPG_FALLBACK;
        TextView cur = a.tv(curText, 14,
            card.cur != null ? SettingsStyleCore.ACCENT_LIGHT
                : SettingsStyleCore.MUT, card.cur != null);
        cur.setMaxLines(2);
        cur.setEllipsize(android.text.TextUtils.TruncateAt.END);
        texts.addView(cur, a.lpM(-1, -2, 0, 5, 0, 0));
        if (card.cur != null) {
            // Progresso solido: trilho #1B1926, preenchimento
            // #8B5CF6 (infantil usa o acento kids).
            android.widget.FrameLayout track = new android.widget.FrameLayout(a);
            track.setBackground(a.round(
                SettingsStyleCore.BG, 100));
            View fill = new View(a);
            fill.setBackground(a.round(a.kidsActive()
                ? Bloco4Core.KIDS_ACCENT
                : SettingsStyleCore.ACCENT, 100));
            android.widget.FrameLayout.LayoutParams flp =
                new android.widget.FrameLayout.LayoutParams(0, -1);
            track.addView(fill, flp);
            final android.widget.FrameLayout ftrack = track;
            final View ffill = fill;
            final int pct = Math.max(2, card.progress);
            track.post(new Runnable() { public void run() {
                int w = ftrack.getWidth();
                if (w > 0) {
                    android.widget.FrameLayout.LayoutParams lp =
                        (android.widget.FrameLayout.LayoutParams)
                            ffill.getLayoutParams();
                    lp.width = Math.max(a.s(10), w * pct / 100);
                    ffill.setLayoutParams(lp);
                }
            }});
            texts.addView(track, a.lpM(-1, a.s(10), 0, 8, 0, 0));
            if (!card.cur.desc.isEmpty()) {
                TextView d = a.tv(card.cur.desc, 13,
                    SettingsStyleCore.MUT, false);
                d.setMaxLines(2);
                d.setEllipsize(
                    android.text.TextUtils.TruncateAt.END);
                texts.addView(d, a.lpM(-1, -2, 0, 6, 0, 0));
            }
        }
        if (!card.nextLabel.isEmpty()) {
            TextView next = a.tv(card.nextLabel, 13,
                SettingsStyleCore.MUT, false);
            next.setMaxLines(1);
            next.setEllipsize(
                android.text.TextUtils.TruncateAt.END);
            texts.addView(next, a.lpM(-1, -2, 0, 6, 0, 0));
        }
        r.addView(texts, a.lpM(0, -2, 18, 0, 0, 0));
        ((LinearLayout.LayoutParams) texts.getLayoutParams())
            .weight = 1;
        r.setLayoutParams(a.lpM(-1, -2, 0, 0, 0, 12));
        r.setContentDescription(ch.title + ". " + curText
            + (card.nextLabel.isEmpty() ? ""
                : ". " + card.nextLabel));
        r.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                if (!pid.equals(a.profilePart())) return;
                if (a.kidsActive() && !Bloco2Core.tvKidsAllowed(
                        ch.title, ch.extra)) return;
                a.closeOverlay();
                a.tvChannels = chans;
                a.tvIndex = chans.indexOf(ch);
                a.playTvChannel();
            }
        });
        r.setOnLongClickListener(new View.OnLongClickListener() {
            public boolean onLongClick(View v) {
                if (card.next != null)
                    addReminder(ch.title, card.next);
                else toast("Sem próximo programa na grade.");
                return true;
            }
        });
        return r;
    }
    void addReminder(String channel, Bloco4Core.Prog prog) {
        try {
            JSONArray arr = new JSONArray(a.prefs.getString("epg_reminders", "[]"));
            JSONObject o = new JSONObject();
            o.put("channel", channel);
            o.put("title", prog.title);
            o.put("start", prog.start);
            arr.put(o);
            a.prefs.edit().putString("epg_reminders", arr.toString()).apply();
            toast("Lembrete criado: " + prog.title
                + " às " + fmtHour(prog.start));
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
    // Migracao unica dos controles duplicados antigos de
    // Musica (crossfade/EQ do aparelho): roda na abertura e
    // ao abrir o painel, pra nada ficar ativo escondido se
    // um aparelho antigo sincronizar as chaves de volta.
    void migrateLegacyMusicControls() {
        // Migracao unica dos controles duplicados antigos:
        // crossfade_secs vira o crossfade canonico (se ele
        // nunca foi mexido) e o preset de EQ do aparelho e
        // desligado pra nao brigar com o equalizador do app.
        // Sem UI duplicada, nada fica ativo escondido.
        if (a.prefs.contains("crossfade_secs")) {
            if (!a.prefs.contains("set_crossfade_sec")) {
                int old = a.prefs.getInt("crossfade_secs", 0);
                int[] opts = {0, 3, 5, 8, 12};
                int best = 0;
                for (int o : opts)
                    if (Math.abs(o - old)
                            < Math.abs(best - old)) best = o;
                a.prefs.edit().putInt("set_crossfade_sec", best)
                    .apply();
            }
            a.prefs.edit().remove("crossfade_secs").apply();
        }
        if (a.prefs.getInt("eq_preset", -1) >= 0) {
            a.prefs.edit().putInt("eq_preset", -1).apply();
            eqSession = -1; applyEqualizer();
        }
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
        migrateLegacyMusicControls();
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
            new View.OnClickListener() { public void onClick(View v) {
                guardSensitive(new Runnable() {
                    public void run() { refreshEpg(true); }});
            } }));
        if (a.kidsActive()) {
            // Fonte sensivel: URL (pode ter token) nao aparece
            // nem edita no perfil infantil.
            a.addSettingsRow(page, a.settingsInfo(
                "Fonte da grade (URL XMLTV)",
                "Configurada pelo responsável fora do perfil "
                    + "infantil."));
        } else {
            a.addSettingsRow(page, a.settingsRow("Fonte da grade (URL XMLTV)", "epg_url",
                false, "URL da grade XMLTV (.xml ou .xml.gz); vazio usa a brasileira padrão",
                "Padrão: grade brasileira pública. Troque se quiser outra fonte."));
        }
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
    }
    void settingsPanel(LinearLayout page, int cat) {
        if (cat == 9) accountPanel(page);
        else backupPanel(page);
    }
    void accountPanel(LinearLayout page) {
        a.settingsHeader(page, "Sua conta", null);
        boolean fbLogged = firebaseLogged();
        if (fbLogged) {
            // Perfil infantil nao ve o e-mail da conta nem
            // mexe em sincronizacao: so o responsavel, com PIN
            // nas acoes e fora do infantil nos interruptores.
            page.addView(a.tv(a.kidsActive()
                ? "Conta conectada. As configurações da conta "
                    + "são do responsável."
                : "Você está conectado como "
                + a.prefs.getString("fb_email", "") + ". Seus addons, "
                + "configurações, músicas curtidas, playlists, filmes salvos "
                + "e o ponto onde você parou ficam guardados na conta e "
                + "iguais no celular e no projetor.",
                15, MainActivity.MUT, false), a.lpM(-1, -2, 0, 8, 0, 22));
            a.settingsSection(page, "Sincronização");
            a.addSettingsRow(page, action("set_fb_sync", "Atualizar agora",
                "Atualizar", "Deixa tudo igual nos seus aparelhos.",
                new View.OnClickListener() { public void onClick(View v) {
                    guardSensitive(new Runnable() {
                        public void run() {
                            firebaseSyncNow(true); }});
                }}));
            if (a.kidsActive()) {
                a.addSettingsRow(page, a.settingsInfo(
                    "Sincronização",
                    "Configurada pelo responsável fora do "
                        + "perfil infantil."));
            } else {
                a.addSettingsRow(page, a.toggleRow("set_fb_auto",
                    "Atualizar sozinho ao abrir", "fb_sync_auto",
                    "Toda vez que abrir o app, suas coisas ficam em dia.", true));
                a.addSettingsRow(page, a.toggleRow("set_music_live",
                    "Música sincronizada entre aparelhos", "sync_music_live",
                    "Mesma música e mesmo minuto no celular, projetor e PC, em tempo real.", true));
            }
            e2e.addSettingsRows(page);
            if (deletingAccount)
                a.addSettingsRow(page, a.settingsInfo(
                    "Exclusão incompleta",
                    "Parte da nuvem já apagou e a "
                        + "sincronização está pausada para "
                        + "nada voltar. Toque em Apagar "
                        + "minha conta para terminar."));
            a.addSettingsRow(page, a.settingsInfo(
                "Privacidade",
                AndroidBlocksCore.privacyNotice(
                    E2eCore.WRITE_V3_ENABLED)));
            a.settingsSection(page, "Conta");
            a.addSettingsRow(page, action("set_fb_delete",
                "Apagar minha conta", "Apagar",
                "Remove a nuvem e os dados deste aparelho "
                    + "para sempre. Pede confirmação e senha "
                    + "ou confirmação do Google.",
                new View.OnClickListener() {
                    public void onClick(View v) {
                        deleteAccountFlow();
                    }}));
            a.addSettingsRow(page, action("set_fb_switch",
                "Trocar de conta", "Trocar",
                "Sai desta conta neste aparelho e abre a tela "
                    + "de entrar. Suas coisas ficam guardadas "
                    + "na conta.",
                new View.OnClickListener() {
                    public void onClick(View v) {
                        a.kidsExitGuard(new Runnable() {
                            public void run() {
                                firebaseLogout(false,
                                    new Runnable() {
                                        public void run() {
                                            showLoginModal(false);
                                        }});
                            }});
                    }}));
            a.addSettingsRow(page, action("set_fb_logout", "Sair da conta",
                "Sair", "Guarda tudo na conta e tira deste aparelho. "
                    + "Ao entrar de novo, volta tudo.",
                new View.OnClickListener() { public void onClick(View v) {
                    // Guard infantil fica na entrada do
                    // firebaseLogout (sem PIN dobrado aqui).
                    firebaseLogout(true, new Runnable() {
                        public void run() {
                            a.settingsFocusTag =
                                "set_fb_login";
                            a.showSettings();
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
        a.addSettingsRow(page, a.settingsInfo("Privacidade",
            AndroidBlocksCore.privacyNotice(
                E2eCore.WRITE_V3_ENABLED)));
        if (guestActive()) {
            a.addSettingsRow(page, action("set_guest_delete",
                "Apagar dados do convidado", "Apagar",
                "Remove perfis e listas do convidado deste "
                    + "aparelho para sempre.",
                new View.OnClickListener() {
                    public void onClick(View v) {
                        deleteGuestLocalFlow();
                    }}));
            a.addSettingsRow(page, action("set_guest_exit",
                "Sair do convidado", "Sair",
                "Volta pra tela de entrar. Suas coisas ficam neste "
                    + "aparelho e voltam se entrar como convidado "
                    + "de novo.",
                new View.OnClickListener() { public void onClick(View v) {
                    a.kidsExitGuard(new Runnable() {
                        public void run() { exitGuest(); }});
                }}));
        }
    }
    void backupPanel(LinearLayout page) {
        a.settingsHeader(page, "Downloads e backup",
            "Filmes e músicas offline deste aparelho e cópia "
            + "dos seus dados pra guardar ou levar pra outro "
            + "aparelho.");
        a.settingsSection(page, "Músicas baixadas");
        // Manual + automatico (selo Automatico) da lista
        // unica de Downloads, ja filtrada por perfil/
        // infantil; manual da mesma faixa manda.
        java.util.Map<String, JSONObject> dlRaw =
            new java.util.HashMap<>();
        java.util.List<Bloco3Core.DlEntry> dlSongs =
            new java.util.ArrayList<>();
        for (Bloco3Core.DlEntry e : a.downloadEntries(dlRaw))
            if (Bloco3Core.DL_MUSIC.equals(e.kind)
                    && Bloco3Core.downloadVisible(e,
                        a.profilePart(), a.kidsActive()))
                dlSongs.add(e);
        if (dlSongs.isEmpty()) {
            a.addSettingsRow(page, a.settingsInfo("Nenhuma música baixada",
                "Segure numa música e escolha Baixar, ou ouça a mesma "
                + "mais de 4 vezes que ela baixa sozinha."));
        }
        for (int i = 0; i < dlSongs.size(); i++) {
            final Bloco3Core.DlEntry e = dlSongs.get(i);
            final JSONObject o = dlRaw.get(e.automatic
                ? "smart|" + e.id : "music|" + e.id);
            String sub = "downloading".equals(e.state)
                ? "Baixando… " + e.pct + "%"
                : "failed".equals(e.state)
                    ? "Falhou · segurar apaga"
                : fmtSize(e.size)
                    + " · OK toca offline · segurar apaga";
            if (e.automatic) sub = "Automático · " + sub;
            if (!e.sub.isEmpty()) sub = e.sub + " · " + sub;
            a.addSettingsRow(page, action(
                e.automatic ? "set_song_auto_" + i
                    : "set_song_dl_" + i,
                e.title,
                e.automatic ? "Automático" : "Tocar", sub,
                new View.OnClickListener() {
                    public void onClick(View v) {
                        if (o == null) return;
                        if (e.automatic)
                            a.playSmartDownloadedSong(o);
                        else a.playDownloadedSong(o);
                    }}));
            View srow = page.getChildAt(
                page.getChildCount() - 1);
            srow.setOnLongClickListener(
                new View.OnLongClickListener() {
                public boolean onLongClick(View v) {
                    if (o != null) {
                        if (e.automatic)
                            a.removeSmartDownload(
                                MainActivity.Song.fromJson(o));
                        else a.removeDownload(
                            MainActivity.Song.fromJson(o));
                    }
                    a.showSettings(); return true;
                }
            });
        }
        a.settingsSection(page, "Filmes baixados");
        JSONArray idx = movieIndex();
        if (idx.length() == 0) {
            a.addSettingsRow(page, a.settingsInfo("Nenhum filme baixado",
                "Abra um filme, comece a assistir e baixe em Assistir → Lil Cine "
                + "→ Baixar filme/série atual."));
        }
        for (int i = 0; i < idx.length(); i++) {
            final JSONObject o = idx.optJSONObject(i);
            if (o == null) continue;
            Bloco3Core.DlEntry de = new Bloco3Core.DlEntry();
            de.kind = Bloco3Core.DL_MOVIE;
            de.title = o.optString("title");
            de.profile = o.optString("profile");
            de.genres = o.optString("genres");
            de.ageRating = o.optString("ageRating");
            if (!Bloco3Core.downloadVisible(de,
                    a.profilePart(), a.kidsActive())) continue;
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
        a.settingsSection(page, "Cópia dos seus dados");
        a.addSettingsRow(page, action("set_backup_export", "Exportar backup",
            "Exportar", "Arquivo cifrado com senha que você escolhe: perfis, curtidas, playlists e continuar. Addons e tokens só se você escolher na hora. Senha esquecida, backup perdido.",
            new View.OnClickListener() { public void onClick(View v) { exportBackup(); } }));
        if (a.kidsActive()) {
            a.addSettingsRow(page, a.settingsInfo(
                "Permitir addons e tokens no backup",
                "Configurado pelo responsável fora do perfil "
                    + "infantil."));
        } else {
            a.addSettingsRow(page, a.toggleRow("set_backup_secrets",
                "Permitir addons e tokens no backup", "backup_include_secrets",
                "Sem isto, addons, links pessoais e tokens não entram nem saem no backup. Com isto, vão cifrados dentro do arquivo: "
                + "quem tiver o arquivo e a senha usa suas contas. Na conta do Lil Hub esses tokens "
                + "também sincronizam entre seus aparelhos.", false));
        }
        a.addSettingsRow(page, action("set_backup_import", "Importar backup",
            "Importar", "Aceita backup cifrado (pede a senha) e backup antigo. Substitui os dados pelos do arquivo (conta/pareamento ficam).",
            new View.OnClickListener() { public void onClick(View v) { importBackup(); } }));
    }
}
