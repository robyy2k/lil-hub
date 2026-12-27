package com.lilgoat.jammifytv;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.Socket;
import java.net.URI;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.SNIHostName;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Cliente online do Watch Party sobre o backend de salas
 * (Worker + Durable Object), atras da mesma interface
 * WatchPartyTransport que a UI ja usa com o Loopback.
 *
 * CONTRATO COM O BACKEND (protocolo real de
 * workers/watch-party/README.md + src/room.js; sem ele
 * no ar ou com endpoint vazio, quem chama usa o
 * Loopback):
 *   POST {endpoint}/api/wp/rooms
 *     {"allowGuestPause":bool,"media":{...},
 *      "playback":{"playing":bool,"positionMs":...}}
 *     -> 201 {"code":"ABC234","hostToken":"<opaco>",
 *        "hostPeerId":"p_...","wsPath":"/api/wp/rooms/
 *        ABC234/ws","revision":1,"serverNowMs":...}
 *     hostToken fica so em memoria neste objeto e volta
 *     na mensagem join do host (inclusive reconexao);
 *     nunca na URL, log, UI ou broadcast. O servidor
 *     guarda so o hash, em memoria.
 *   GET {endpoint}/api/wp/rooms/{code}/ws (upgrade WS)
 *     Primeira mensagem obrigatoria (timeout 10s):
 *       {"type":"join","displayName":"...",
 *        "hostToken":"..."} (token so do host;
 *        convidado entra sem token)
 *     Servidor -> cliente:
 *       {"type":"joined","peerId":"p_...","role":
 *        "host"|"guest","chat":[...buffer...],
 *        ...snapshot}
 *       {"type":"state","action":"join|leave|play|
 *        pause|seek|sync|setMedia|setAllowGuestPause|
 *        lock|kick|host-offline|ready|capabilities|
 *        sourceFailed|closeMedia","actorPeerId":"p_...",
 *        ...snapshot} (revision e do SERVIDOR,
 *        monotonica por sala; snapshot = code, revision,
 *        hostPeerId, hostOnline, allowGuestPause,
 *        locked, media (null = host fechou a midia),
 *        commonCaps, failedCaps, sourceCap (opcional),
 *        playback{playing,intentPlaying,waitingReady,
 *        allReady,readyCount,participantCount,startAtMs,
 *        mediaGeneration,positionMs,updatedAtMs,
 *        sourceCap (opcional)}, participants[{peerId,
 *        displayName,role,ready,buffering,caps}],
 *        serverNowMs). Servidor antigo sem os campos do
 *        gate: capsKnown=false no pacote e a UI nao segura
 *        nada (compatibilidade).
 *       {"type":"chat","seq":...,"peerId":"p_...",
 *        "displayName":"...","text":"...","atMs":...}
 *       {"type":"pong","serverNowMs":...,
 *        "clientNowMs":<eco do ping>}
 *       {"type":"error","code":"room-not-found|..."}
 *       {"type":"kicked"} / {"type":"left"} /
 *       {"type":"closed","reason":"host-left|expired|
 *        empty"}
 *     Cliente -> servidor:
 *       {"type":"sync","playing":bool,"positionMs":...,
 *        "sourceCap":"<hash32|''>"} (host, tick; playing e
 *        a INTENCAO, o servidor segura pelo gate)
 *       {"type":"setMedia","media":{...},"playback":
 *        {...,"sourceCap":"<hash32|''>"},"sourceCap":...}
 *        (host, troca de conteudo)
 *       {"type":"ready","ready":bool,"mediaKey":
 *        "kind|mediaId|season|episode"} (gate: carregou
 *        aqui de verdade, com buffer)
 *       {"type":"capabilities","caps":["<hash32>",...]}
 *        (hashes das origens locais; nome/link/base do
 *        addon NUNCA viajam, ver WatchPartyCore.capFor)
 *       {"type":"sourceFailed","cap":"<hash32>",
 *        "mediaKey":"..."} (origem nao carregou aqui)
 *       {"type":"closeMedia"} (host fechou filme/musica;
 *        sala continua, convidado volta a aguardar)
 *       {"type":"setAllowGuestPause","value":bool}
 *         (host, toggle "convidado pode pausar" da UI)
 *       {"type":"play"|"pause","positionMs":...}
 *         (host ou convidado com allowGuestPause; o
 *         servidor confere e recusa com not-host)
 *       {"type":"chat","text":"..."}
 *       {"type":"ping","clientNowMs":...}
 *       {"type":"leave"} e close frame 1000 ao sair.
 *     lock/kick existem no backend, mas a UI Android
 *     atual nao expoe essas acoes: este cliente trata
 *     locked no snapshot e kicked/closed ao receber,
 *     sem inventar botao novo.
 *   Media canonica, sempre re-sanitizada aqui nos dois
 *   sentidos por WatchPartyCore.sanitizeDescriptor
 *   (capa via castSafeImage dentro do nucleo):
 *     {"kind":"movie|series|anime|dorama|music",
 *      "mediaId":"<id publico>","season":0,"episode":0,
 *      "title":"...","posterUrl":"<capa publica ou ''>"}
 *   NUNCA viaja: URL de stream/fonte, token de conta,
 *   cookie, e-mail, UID, id de perfil/aparelho, PIN.
 *   Cada aparelho resolve a propria fonte; a sala so
 *   sincroniza conteudo, play/pause e linha do tempo.
 *   Traducao pra UI: media vira descriptor, playback
 *   vira positionMs/playing/sentAtMs (relogio do
 *   servidor convertido pro local pelo offset), revision
 *   e a do servidor e generation e fixa 1 (backend nao
 *   tem generation). Play/pause de convidado volta como
 *   state autoritativo; pro host ele e entregue como
 *   pedido fromHost=false, que a UI ja sabe aplicar e
 *   republicar.
 *
 * Por que cliente WS proprio: nao ha OkHttp nem lib de
 * WebSocket nas dependencias (media3/androidx/guava); o
 * HTTP do app e HttpURLConnection e o JSON e org.json.
 * Aqui e RFC 6455 minimo sobre Socket/SSLSocket da
 * plataforma (handshake validado com Sec-WebSocket-
 * Accept, frames do cliente mascarados, fragmentacao,
 * ping/pong de protocolo e de aplicacao, teto de
 * tamanho), sem lib nova e sem tocar no player: falha
 * de rede vira codigo curto pra UI ("transport_error",
 * que a tela traduz pra "Sala online indisponivel no
 * momento") e o app segue estavel.
 *
 * Endpoint: DEFAULT_ENDPOINT vazio = online inativo e a
 * selecao (createDefault) devolve o Loopback, igual ao
 * fluxo atual. Pra ativar, preencher a constante com a
 * origem HTTPS publica do Worker (sem segredo, sem
 * usuario/senha/query na URL), ex.:
 *   "https://<worker>.workers.dev"
 * HTTP puro so e aceito em loopback (teste local); fora
 * disso e sempre TLS com verificacao de hostname, nas
 * duas edicoes (normal e Segura).
 *
 * Relogio: ping periodico estima offset servidor-local
 * pelo pong (serverNowMs); sentAtMs recebido (relogio do
 * servidor) e convertido pro relogio local antes de
 * entregar a UI, que projeta posicao com offset 0 e
 * aplica drift/anti-eco do WatchPartyCore como sempre.
 *
 * Reconexao: queda depois de entrar na sala tenta de
 * novo com backoff exponencial limitado (1s,2s,4s,...,
 * teto 30s, numero maximo de tentativas); o host volta
 * com o mesmo hostToken em memoria, convidado entra de
 * novo sem token; estado mais recente e chats pendentes
 * (teto curto) sao reenviados apos o "joined" da
 * reconexao, nunca antes dele. Esgotou: onClosed se ja
 * estava na sala, onError se nem entrou. Erro terminal
 * do servidor (sala nao existe/cheia/host saiu) nao
 * reconecta. leave() e limpo e nao bloqueia a UI:
 * manda leave+close em segundo plano e fecha o socket.
 *
 * Nada aqui loga: sem Log, sem excecao com payload, sem
 * URL/codigo/apelido em mensagem de erro.
 */
final class WatchPartyWsTransport
        implements WatchPartyTransport {

    /** Origem HTTPS do backend de salas. Vazio = online
     *  inativo (Loopback). Sem segredo aqui: e so host. */
    static final String DEFAULT_ENDPOINT =
        "https://lil-hub-watch-party.robinhoraymond09.workers.dev";

    static final int MAX_MESSAGE_BYTES = 64 * 1024;
    static final int MAX_HEADER_BYTES = 16 * 1024;
    static final long MAX_POSITION_MS =
        12L * 60 * 60 * 1000;
    static final long PING_INTERVAL_MS = 15L * 1000;
    static final long BACKOFF_BASE_MS = 1000;
    static final long BACKOFF_CAP_MS = 30L * 1000;
    static final int MAX_RECONNECT_ATTEMPTS = 8;
    static final int CONNECT_TIMEOUT_MS = 8000;
    static final int MAX_PENDING_CHATS = 20;

    private static final Charset UTF8 =
        Charset.forName("UTF-8");
    private static final String WS_GUID =
        "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

    private final String endpoint;
    private final long pingIntervalMs;
    private final long backoffBaseMs;
    private final int maxReconnectAttempts;
    private final SecureRandom random = new SecureRandom();

    private final Object lock = new Object();
    private final Object writeLock = new Object();
    private Listener listener;
    private int seq = 0;
    private boolean closedByUser = true;
    private boolean host;
    private String code = "";
    private String nickname = "Pessoa";
    private WatchPartyCore.Descriptor descriptor;
    // Token do host: so memoria, so no corpo do join.
    private String hostToken = "";
    private String peerId = "";
    private String hostPeerId = "";
    private boolean roomDelivered;
    private boolean joinedOnSocket;
    private boolean knownAllowGuestPause;
    private boolean lockedKnown;
    private String serverMediaKey = "";
    private String lastHostNickname = "Pessoa";
    private String lastParticipantsKey = "";
    private long lastChatSeq = 0;
    private Socket socket;
    private OutputStream socketOut;
    private ExecutorService writer;
    private ScheduledExecutorService pinger;
    private Thread connectThread;
    private long lastInboundMs = 0;
    private long clockOffsetMs = 0;
    private boolean offsetKnown = false;
    private StatePacket pendingPacket;
    private final ArrayDeque<String> pendingChats =
        new ArrayDeque<String>();
    // Gate local: caps/ready mais recentes (reenviados
    // apos cada joined, inclusive reconexao) e fila curta
    // de sourceFailed/closeMedia sem socket. So hashes e
    // booleanos aqui; nome/link de origem nunca entra.
    private List<String> myCaps = null;
    private Boolean myReady = null;
    private String myReadyKey = "";
    private String lastCapsJsonSent = "";
    private String lastReadyJsonSent = "";
    private final ArrayDeque<String> pendingGate =
        new ArrayDeque<String>();
    private final RevisionGate gate = new RevisionGate();

    WatchPartyWsTransport() {
        this(DEFAULT_ENDPOINT);
    }

    WatchPartyWsTransport(String endpoint) {
        this(endpoint, PING_INTERVAL_MS, BACKOFF_BASE_MS,
            MAX_RECONNECT_ATTEMPTS);
    }

    // Tempos injetaveis so pro harness local (/tmp):
    // producao usa os padroes acima.
    WatchPartyWsTransport(String endpoint,
            long pingIntervalMs, long backoffBaseMs,
            int maxReconnectAttempts) {
        this.endpoint = normalizeEndpoint(endpoint);
        this.pingIntervalMs = Math.max(100, pingIntervalMs);
        this.backoffBaseMs = Math.max(10, backoffBaseMs);
        this.maxReconnectAttempts =
            Math.max(0, maxReconnectAttempts);
    }

    /** Online configurado? Endpoint valido e nao vazio. */
    static boolean isConfigured() {
        return isConfigured(DEFAULT_ENDPOINT);
    }

    static boolean isConfigured(String endpoint) {
        return !normalizeEndpoint(endpoint).isEmpty();
    }

    /**
     * Selecao minima e segura do transporte: endpoint
     * vazio/invalido devolve o Loopback (fluxo atual
     * intacto, testes idem); endpoint HTTPS valido usa
     * o cliente online. Falha do online NAO cai pro
     * Loopback em silencio (codigo local fingindo sala
     * online seria mentira): vira erro tratavel na UI.
     */
    static WatchPartyTransport createDefault() {
        return isConfigured()
            ? new WatchPartyWsTransport()
            : new WatchPartyTransport.Loopback();
    }

    /**
     * Normaliza/valida a origem do backend. "" se
     * invalido: esquema https (http so loopback), host
     * presente, sem usuario/senha, query ou fragmento.
     * Caminho base opcional e mantido (sem barra final).
     */
    static String normalizeEndpoint(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.isEmpty()) return "";
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c <= 0x20 || c == 0x7f) return "";
        }
        try {
            URI u = new URI(s);
            String scheme = u.getScheme() == null ? ""
                : u.getScheme().toLowerCase(Locale.ROOT);
            String hostName = stripBrackets(u.getHost());
            if (hostName == null || hostName.isEmpty())
                return "";
            if (u.getUserInfo() != null
                    || u.getQuery() != null
                    || u.getFragment() != null)
                return "";
            boolean loopback = isLoopbackHost(hostName);
            if ("https".equals(scheme)) {
                // ok
            } else if ("http".equals(scheme) && loopback) {
                // so teste local
            } else {
                return "";
            }
            int port = u.getPort();
            if (port == 0 || port > 65535) return "";
            String path = u.getPath() == null ? ""
                : u.getPath();
            while (path.endsWith("/"))
                path = path.substring(0, path.length() - 1);
            if (path.contains("..")) return "";
            StringBuilder b = new StringBuilder();
            b.append(scheme).append("://");
            if (hostName.contains(":"))
                b.append('[').append(hostName).append(']');
            else
                b.append(hostName.toLowerCase(Locale.ROOT));
            if (port > 0) b.append(':').append(port);
            b.append(path);
            return b.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private static String stripBrackets(String hostName) {
        if (hostName != null && hostName.startsWith("[")
                && hostName.endsWith("]"))
            return hostName.substring(1,
                hostName.length() - 1);
        return hostName;
    }

    private static boolean isLoopbackHost(String hostName) {
        String h = hostName.toLowerCase(Locale.ROOT);
        return h.equals("localhost") || h.equals("127.0.0.1")
            || h.equals("::1") || h.endsWith(".localhost");
    }

    /** Backoff exponencial com teto: base, 2x, 4x, ... */
    static long backoffMs(int attempt, long baseMs,
            long capMs) {
        long base = Math.max(1, baseMs);
        long cap = Math.max(base, capMs);
        long v = base;
        for (int i = 0; i < attempt && v < cap; i++)
            v = Math.min(cap, v * 2);
        return Math.min(cap, v);
    }

    /** Offset servidor-local pelo pong (meio do RTT). */
    static long estimateOffsetMs(long serverNowMs,
            long sentLocalMs, long receivedLocalMs) {
        long mid = sentLocalMs
            + Math.max(0, receivedLocalMs - sentLocalMs) / 2;
        return serverNowMs - mid;
    }

    // ---------- interface WatchPartyTransport ----------

    public void setListener(Listener listener) {
        synchronized (lock) { this.listener = listener; }
    }

    public void createRoom(
            WatchPartyCore.Descriptor descriptor,
            String nickname) {
        WatchPartyCore.Descriptor clean =
            resanitize(descriptor);
        if (clean == null) {
            deliverError("invalid_descriptor");
            return;
        }
        start(true, "", clean, nickname);
    }

    public void joinRoom(String code, String nickname) {
        String normalized =
            WatchPartyCore.normalizeCode(code);
        if (!WatchPartyCore.isValidCode(normalized)) {
            deliverError("invalid_code");
            return;
        }
        start(false, normalized, null, nickname);
    }

    public void leave() {
        stopInternal(true);
    }

    public void sendState(StatePacket packet) {
        if (packet == null) return;
        try {
            final int mySeq;
            synchronized (lock) {
                if (closedByUser) return;
                // Host sem descriptor nao e sync: fechar a
                // midia e sendCloseMedia explicito, nunca um
                // sync com a midia velha do servidor.
                if (host && packet.descriptor == null)
                    return;
                // Convidado sem liberacao nao manda nada:
                // a UI ja barra pelo canControl e o
                // servidor recusaria com not-host.
                if (!host && !knownAllowGuestPause) return;
                mySeq = seq;
                if (packet.descriptor != null) {
                    WatchPartyCore.Descriptor clean =
                        resanitize(packet.descriptor);
                    if (clean != null) descriptor = clean;
                }
            }
            enqueueControl(mySeq, packet);
        } catch (Exception ignored) {
            // Transporte nunca derruba player/UI.
        }
    }

    public void sendChat(String text) {
        String clean = WatchPartyCore.sanitizeChat(text);
        if (clean == null || clean.trim().isEmpty()) return;
        try {
            final String json;
            final int mySeq;
            synchronized (lock) {
                if (closedByUser) return;
                mySeq = seq;
                json = chatMessageJson(clean);
            }
            if (json != null)
                enqueueJson(mySeq, json, true);
        } catch (Exception ignored) {
        }
    }

    public void sendReady(boolean ready, String mediaKey) {
        try {
            final int mySeq;
            final String json;
            synchronized (lock) {
                if (closedByUser) return;
                mySeq = seq;
                myReady = Boolean.valueOf(ready);
                myReadyKey = cleanMediaKey(mediaKey);
                json = readyJson(ready, myReadyKey);
                if (json.equals(lastReadyJsonSent)
                        && joinedOnSocket)
                    return;
            }
            enqueueGate(mySeq, json, "ready");
        } catch (Exception ignored) {
        }
    }

    public void sendCapabilities(List<String> caps) {
        try {
            final int mySeq;
            final String json;
            synchronized (lock) {
                if (closedByUser) return;
                mySeq = seq;
                myCaps = WatchPartyCore.sanitizeCaps(caps);
                json = capabilitiesJson(myCaps);
                if (json.equals(lastCapsJsonSent)
                        && joinedOnSocket)
                    return;
            }
            enqueueGate(mySeq, json, "caps");
        } catch (Exception ignored) {
        }
    }

    public void sendSourceFailed(String cap,
            String mediaKey) {
        String json = sourceFailedJson(cap, mediaKey);
        if (json == null) return;
        try {
            final int mySeq;
            synchronized (lock) {
                if (closedByUser) return;
                mySeq = seq;
            }
            enqueueGate(mySeq, json, "queue");
        } catch (Exception ignored) {
        }
    }

    public void sendCloseMedia() {
        try {
            final int mySeq;
            synchronized (lock) {
                if (closedByUser || !host) return;
                mySeq = seq;
                // Servidor volta a sem midia: proximo
                // setMedia nao pode ser suprimido como
                // "mesmo conteudo".
                serverMediaKey = "";
                descriptor = null;
            }
            enqueueGate(mySeq, closeMediaJson(), "queue");
        } catch (Exception ignored) {
        }
    }

    // So pra teste/diagnostico local, igual ao Loopback.
    String currentCode() {
        synchronized (lock) { return code; }
    }
    boolean isHost() {
        synchronized (lock) { return host; }
    }
    long clockOffsetMs() {
        synchronized (lock) { return clockOffsetMs; }
    }
    boolean roomDelivered() {
        synchronized (lock) { return roomDelivered; }
    }

    // ---------- ciclo de vida ----------

    private void start(boolean asHost, String roomCode,
            WatchPartyCore.Descriptor desc, String nick) {
        stopInternal(false);
        final int mySeq;
        synchronized (lock) {
            seq++;
            mySeq = seq;
            closedByUser = false;
            host = asHost;
            code = roomCode == null ? "" : roomCode;
            nickname = cleanNickname(nick);
            descriptor = desc;
            hostToken = "";
            peerId = "";
            hostPeerId = "";
            roomDelivered = false;
            joinedOnSocket = false;
            knownAllowGuestPause = false;
            lockedKnown = false;
            serverMediaKey = "";
            lastHostNickname = "Pessoa";
            lastParticipantsKey = "";
            lastChatSeq = 0;
            lastInboundMs = 0;
            clockOffsetMs = 0;
            offsetKnown = false;
            pendingPacket = null;
            pendingChats.clear();
            myCaps = null;
            myReady = null;
            myReadyKey = "";
            lastCapsJsonSent = "";
            lastReadyJsonSent = "";
            pendingGate.clear();
            gate.reset();
            // Fila com teto: rede travada nao acumula
            // broadcast do tick (2s) sem limite; o mais
            // velho cai, estado novo e o que importa.
            writer = new ThreadPoolExecutor(1, 1, 0,
                TimeUnit.MILLISECONDS,
                new ArrayBlockingQueue<Runnable>(64),
                daemonFactory("wp-ws-writer"),
                new ThreadPoolExecutor
                    .DiscardOldestPolicy());
            pinger = Executors
                .newSingleThreadScheduledExecutor(
                    daemonFactory("wp-ws-ping"));
        }
        if (endpoint.isEmpty()) {
            // Sem backend configurado: falha graciosa,
            // nunca excecao pra UI/player.
            synchronized (lock) { closedByUser = true; }
            shutdownExecutors();
            deliverError("transport_error");
            return;
        }
        startPinger(mySeq);
        Thread t = new Thread(new Runnable() {
            public void run() { connectLoop(mySeq); }
        }, "wp-ws-connect");
        t.setDaemon(true);
        synchronized (lock) { connectThread = t; }
        t.start();
    }

    /**
     * Sai/encerra sem bloquear quem chamou (UI/onDestroy):
     * leave+close vao pela fila de escrita e um fechador
     * garante o socket fechado mesmo se a rede travar.
     * Nao dispara onClosed pra quem saiu (escolha dele),
     * igual ao Loopback.
     */
    private void stopInternal(boolean sendLeave) {
        final Socket sock;
        final ExecutorService w;
        final boolean wasActive;
        synchronized (lock) {
            wasActive = !closedByUser;
            closedByUser = true;
            seq++;
            sock = socket;
            socket = null;
            socketOut = null;
            w = writer;
            writer = null;
            if (pinger != null) {
                pinger.shutdownNow();
                pinger = null;
            }
            pendingPacket = null;
            pendingChats.clear();
            pendingGate.clear();
            lastCapsJsonSent = "";
            lastReadyJsonSent = "";
            joinedOnSocket = false;
            // Token morre com a sala nesta instancia.
            hostToken = "";
        }
        if (w != null) {
            if (sendLeave && wasActive && sock != null) {
                try {
                    w.execute(new Runnable() {
                        public void run() {
                            try {
                                writeFrameTo(sock,
                                    "{\"type\":\"leave\"}");
                                writeCloseTo(sock);
                            } catch (Exception ignored) {
                            } finally {
                                closeQuietly(sock);
                            }
                        } });
                } catch (Exception ignored) {
                    closeQuietly(sock);
                }
            } else {
                closeQuietly(sock);
            }
            w.shutdown();
        } else {
            closeQuietly(sock);
        }
        if (sock != null) {
            Thread closer = new Thread(new Runnable() {
                public void run() {
                    try { Thread.sleep(700); }
                    catch (InterruptedException ignored) {}
                    closeQuietly(sock);
                } }, "wp-ws-closer");
            closer.setDaemon(true);
            closer.start();
        }
    }

    private void shutdownExecutors() {
        ExecutorService w;
        ScheduledExecutorService p;
        synchronized (lock) {
            w = writer;
            writer = null;
            p = pinger;
            pinger = null;
        }
        if (p != null) p.shutdownNow();
        if (w != null) w.shutdown();
    }

    private boolean isCurrent(int mySeq) {
        synchronized (lock) {
            return !closedByUser && seq == mySeq;
        }
    }

    private void connectLoop(int mySeq) {
        int attempt = 0;
        while (isCurrent(mySeq)) {
            String terminalError = null;
            String terminalClosed = null;
            try {
                boolean needCreate;
                synchronized (lock) {
                    needCreate = host && code.isEmpty();
                }
                if (needCreate) postCreate(mySeq);
                if (!isCurrent(mySeq)) break;
                runSocket(mySeq);
                // runSocket so volta em queda/fechamento
                // do servidor; terminal vem por excecao.
            } catch (Terminal e) {
                terminalError = e.errorCode;
                terminalClosed = e.closedCode;
            } catch (Exception e) {
                // Queda de rede/handshake: reconecta com
                // backoff, sem log e sem tocar no player.
            } finally {
                closeCurrentSocket(mySeq);
            }
            if (!isCurrent(mySeq)) break;
            if (terminalError != null
                    || terminalClosed != null) {
                finishTerminal(mySeq, terminalError,
                    terminalClosed);
                break;
            }
            attempt++;
            if (attempt > maxReconnectAttempts) {
                boolean inRoom;
                synchronized (lock) {
                    inRoom = roomDelivered;
                }
                finishTerminal(mySeq,
                    inRoom ? null : "transport_error",
                    inRoom ? "closed" : null);
                break;
            }
            long wait = backoffMs(attempt - 1,
                backoffBaseMs,
                Math.max(backoffBaseMs, BACKOFF_CAP_MS));
            // Jitter pequeno pra nao sincronizar clientes.
            wait += random.nextInt(
                (int) Math.min(250, wait / 4 + 1));
            if (!sleepInterruptible(mySeq, wait)) break;
        }
    }

    private boolean sleepInterruptible(int mySeq,
            long ms) {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) {
            if (!isCurrent(mySeq)) return false;
            try {
                Thread.sleep(Math.min(100,
                    Math.max(1,
                        end - System.currentTimeMillis())));
            } catch (InterruptedException e) {
                return isCurrent(mySeq);
            }
        }
        return isCurrent(mySeq);
    }

    private void finishTerminal(int mySeq,
            String errorCode, String closedCode) {
        synchronized (lock) {
            if (closedByUser || seq != mySeq) return;
            closedByUser = true;
            seq++;
            joinedOnSocket = false;
            hostToken = "";
        }
        shutdownExecutors();
        if (closedCode != null) deliverClosed(closedCode);
        else deliverError(errorCode == null
            ? "transport_error" : errorCode);
    }

    private static final class Terminal extends Exception {
        final String errorCode;
        final String closedCode;
        Terminal(String errorCode, String closedCode) {
            super("terminal");
            this.errorCode = errorCode;
            this.closedCode = closedCode;
        }
    }

    // ---------- POST /api/wp/rooms ----------

    private void postCreate(int mySeq) throws Exception {
        WatchPartyCore.Descriptor desc;
        synchronized (lock) { desc = descriptor; }
        // Corpo exato do backend: media + playback +
        // allowGuestPause (padrao desligado; o toggle da
        // UI liga depois via setAllowGuestPause). Apelido
        // nao vai no POST: ele entra no join.
        Map<String, Object> playback =
            new LinkedHashMap<String, Object>();
        playback.put("playing", Boolean.FALSE);
        playback.put("positionMs", 0L);
        Map<String, Object> body =
            new LinkedHashMap<String, Object>();
        body.put("allowGuestPause", Boolean.FALSE);
        body.put("media", descriptorMap(desc));
        body.put("playback", playback);
        byte[] payload = Json.stringify(body)
            .getBytes(UTF8);
        HttpURLConnection c = null;
        try {
            // Direto, sem proxy do sistema: codigo da sala
            // e apelido nao passam por intermediario.
            c = (HttpURLConnection) new URL(
                endpoint + "/api/wp/rooms")
                .openConnection(Proxy.NO_PROXY);
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(CONNECT_TIMEOUT_MS);
            c.setReadTimeout(CONNECT_TIMEOUT_MS);
            c.setRequestMethod("POST");
            c.setRequestProperty("Content-Type",
                "application/json");
            c.setRequestProperty("Accept",
                "application/json");
            c.setDoOutput(true);
            OutputStream os = c.getOutputStream();
            os.write(payload);
            os.close();
            int status = c.getResponseCode();
            String text = readBounded(
                status >= 200 && status < 300
                    ? c.getInputStream()
                    : c.getErrorStream());
            if (status < 200 || status >= 300) {
                String codeFromBody = errorCodeOf(text);
                if (status == 400 || status == 422)
                    throw new Terminal(
                        codeFromBody != null
                            ? codeFromBody
                            : "invalid_descriptor", null);
                if (status == 404)
                    throw new Terminal(
                        "transport_error", null);
                // 429/5xx/redirect: transitorio, reconecta
                // com backoff (sala orfa de POST sem
                // resposta expira vazia no servidor).
                throw new IOException("create_failed");
            }
            Map<String, Object> root = asMap(
                Json.parse(text));
            if (root == null)
                throw new IOException("create_bad_body");
            String roomCode = WatchPartyCore.normalizeCode(
                firstString(root, "code"));
            if (!WatchPartyCore.isValidCode(roomCode))
                throw new IOException("create_bad_code");
            String token = firstString(root, "hostToken");
            if (token == null || token.length() < 16
                    || token.length() > 128) {
                // Sem token nao da pra provar o host no
                // join: falha graciosa em vez de entrar
                // como convidado na propria sala.
                throw new Terminal("transport_error", null);
            }
            synchronized (lock) {
                if (seq != mySeq || closedByUser) return;
                code = roomCode;
                hostToken = token;
                String hp = firstString(root, "hostPeerId");
                hostPeerId = hp == null ? "" : hp;
                knownAllowGuestPause = false;
                serverMediaKey = mediaKey(desc);
                long serverNow = firstLong(root, 0,
                    "serverNowMs");
                if (serverNow > 0) {
                    clockOffsetMs = serverNow
                        - System.currentTimeMillis();
                    offsetKnown = true;
                }
            }
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String readBounded(InputStream in)
            throws IOException {
        if (in == null) return "";
        try {
            ByteArrayOutputStream out =
                new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) >= 0) {
                if (out.size() + n > MAX_MESSAGE_BYTES)
                    throw new IOException("body_too_large");
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), UTF8);
        } finally {
            try { in.close(); } catch (Exception ignored) {}
        }
    }

    private static String errorCodeOf(String jsonText) {
        try {
            Map<String, Object> root = asMap(
                Json.parse(jsonText));
            if (root == null) return null;
            String e = firstString(root, "error", "code",
                "reason");
            return whitelistError(e);
        } catch (Exception e) {
            return null;
        }
    }

    // ---------- WebSocket ----------

    private void runSocket(int mySeq) throws Exception {
        URI base = new URI(endpoint);
        boolean secure = "https".equalsIgnoreCase(
            base.getScheme());
        String hostName = stripBrackets(base.getHost());
        int port = base.getPort() > 0 ? base.getPort()
            : (secure ? 443 : 80);
        String roomCode;
        synchronized (lock) { roomCode = code; }
        if (!WatchPartyCore.isValidCode(roomCode))
            throw new Terminal("invalid_code", null);
        String basePath = base.getPath() == null ? ""
            : base.getPath();
        String path = basePath + "/api/wp/rooms/"
            + roomCode + "/ws";

        Socket sock;
        if (secure) {
            SSLSocket ssl = (SSLSocket) SSLSocketFactory
                .getDefault().createSocket();
            SSLParameters params = ssl.getSSLParameters();
            params.setEndpointIdentificationAlgorithm(
                "HTTPS");
            if (!isIpLiteral(hostName)) {
                try {
                    params.setServerNames(
                        Collections.singletonList(
                            new SNIHostName(hostName)));
                } catch (Exception ignored) {
                    // SNI e otimizacao; hostname continua
                    // verificado pelo algoritmo HTTPS.
                }
            }
            ssl.setSSLParameters(params);
            sock = ssl;
        } else {
            sock = new Socket();
        }
        sock.setTcpNoDelay(true);
        sock.connect(new InetSocketAddress(hostName, port),
            CONNECT_TIMEOUT_MS);
        if (sock instanceof SSLSocket)
            ((SSLSocket) sock).startHandshake();
        sock.setSoTimeout(CONNECT_TIMEOUT_MS);
        BufferedInputStream in = new BufferedInputStream(
            sock.getInputStream());
        OutputStream out = sock.getOutputStream();
        try {
            handshake(sock, in, out, hostName, port,
                secure, path);
        } catch (Terminal e) {
            closeQuietly(sock);
            throw e;
        } catch (Exception e) {
            closeQuietly(sock);
            throw e;
        }
        synchronized (lock) {
            if (seq != mySeq || closedByUser) {
                closeQuietly(sock);
                return;
            }
            socket = sock;
            socketOut = out;
            joinedOnSocket = false;
            lastInboundMs = System.currentTimeMillis();
        }
        sock.setSoTimeout(0);
        // Join e o primeiro frame, sempre (servidor
        // fecha em 10s sem ele e recusa o resto antes).
        writeFrame(joinJson());
        readLoop(mySeq, in);
    }

    private void handshake(Socket sock,
            BufferedInputStream in, OutputStream out,
            String hostName, int port, boolean secure,
            String path) throws Exception {
        byte[] keyBytes = new byte[16];
        random.nextBytes(keyBytes);
        String key = Base64.getEncoder()
            .encodeToString(keyBytes);
        String hostHeader = hostName.contains(":")
            ? "[" + hostName + "]" : hostName;
        if (port != (secure ? 443 : 80))
            hostHeader += ":" + port;
        String req = "GET " + path + " HTTP/1.1\r\n"
            + "Host: " + hostHeader + "\r\n"
            + "Upgrade: websocket\r\n"
            + "Connection: Upgrade\r\n"
            + "Sec-WebSocket-Key: " + key + "\r\n"
            + "Sec-WebSocket-Version: 13\r\n"
            + "\r\n";
        out.write(req.getBytes(UTF8));
        out.flush();
        String headers = readHeaders(in);
        String[] lines = headers.split("\r\n");
        if (lines.length == 0)
            throw new IOException("ws_no_response");
        String statusLine = lines[0];
        int status = parseStatus(statusLine);
        if (status != 101) {
            // Backend: 404 sala inexistente, 400 codigo
            // invalido; cheia/trancada vem como mensagem
            // error depois do join, nao no upgrade.
            if (status == 404)
                throw new Terminal("room_not_found", null);
            if (status == 400)
                throw new Terminal("invalid_code", null);
            throw new IOException("ws_upgrade_failed");
        }
        String accept = null;
        for (int i = 1; i < lines.length; i++) {
            int colon = lines[i].indexOf(':');
            if (colon <= 0) continue;
            String name = lines[i].substring(0, colon)
                .trim().toLowerCase(Locale.ROOT);
            if (name.equals("sec-websocket-accept"))
                accept = lines[i].substring(colon + 1)
                    .trim();
        }
        MessageDigest sha1 =
            MessageDigest.getInstance("SHA-1");
        String expected = Base64.getEncoder()
            .encodeToString(sha1.digest(
                (key + WS_GUID).getBytes(UTF8)));
        if (accept == null || !expected.equals(accept))
            throw new IOException("ws_bad_accept");
    }

    private static int parseStatus(String line) {
        try {
            String[] p = line.trim().split("\\s+");
            return p.length >= 2
                ? Integer.parseInt(p[1]) : 0;
        } catch (Exception e) {
            return 0;
        }
    }

    private static String readHeaders(InputStream in)
            throws IOException {
        ByteArrayOutputStream out =
            new ByteArrayOutputStream();
        int matched = 0;
        int b;
        while ((b = in.read()) >= 0) {
            out.write(b);
            if (out.size() > MAX_HEADER_BYTES)
                throw new IOException("ws_headers_large");
            // Procura CRLFCRLF.
            if ((matched == 0 || matched == 2)
                    && b == '\r') matched++;
            else if ((matched == 1 || matched == 3)
                    && b == '\n') matched++;
            else matched = b == '\r' ? 1 : 0;
            if (matched == 4) break;
        }
        if (matched != 4)
            throw new IOException("ws_headers_eof");
        return new String(out.toByteArray(), UTF8);
    }

    private static boolean isIpLiteral(String hostName) {
        if (hostName.contains(":")) return true;
        for (int i = 0; i < hostName.length(); i++) {
            char c = hostName.charAt(i);
            if (!Character.isDigit(c) && c != '.')
                return false;
        }
        return true;
    }

    private String joinJson() {
        Map<String, Object> m =
            new LinkedHashMap<String, Object>();
        synchronized (lock) {
            m.put("type", "join");
            m.put("displayName", nickname);
            // Token so do host, so em memoria, so aqui:
            // convidado entra sem e reconexao do host
            // reaproveita o mesmo.
            if (host && !hostToken.isEmpty())
                m.put("hostToken", hostToken);
        }
        return Json.stringify(m);
    }

    private void readLoop(int mySeq, InputStream in)
            throws Exception {
        ByteArrayOutputStream fragments = null;
        int fragmentOpcode = -1;
        while (isCurrent(mySeq)) {
            Frame frame = Frame.read(in, false);
            if (frame == null) return; // EOF: reconecta
            synchronized (lock) {
                lastInboundMs =
                    System.currentTimeMillis();
            }
            if (frame.opcode == 0x9) { // ping protocolo
                writeFrameBytes(Frame.encode(0xA,
                    frame.payload, maskKey()));
                continue;
            }
            if (frame.opcode == 0xA) continue; // pong
            if (frame.opcode == 0x8) { // close
                try {
                    writeFrameBytes(Frame.encode(0x8,
                        new byte[0], maskKey()));
                } catch (Exception ignored) {}
                return;
            }
            if (frame.opcode == 0x1
                    || frame.opcode == 0x2) {
                if (fragments != null)
                    throw new IOException("ws_fragment");
                if (frame.fin) {
                    if (frame.opcode == 0x1)
                        dispatch(mySeq,
                            decodeUtf8(frame.payload));
                    // binario nao faz parte do contrato
                } else {
                    fragments = new ByteArrayOutputStream();
                    fragments.write(frame.payload);
                    fragmentOpcode = frame.opcode;
                }
                continue;
            }
            if (frame.opcode == 0x0) {
                if (fragments == null)
                    throw new IOException("ws_continuation");
                if (fragments.size() + frame.payload.length
                        > MAX_MESSAGE_BYTES)
                    throw new IOException("ws_too_large");
                fragments.write(frame.payload);
                if (frame.fin) {
                    byte[] full = fragments.toByteArray();
                    int op = fragmentOpcode;
                    fragments = null;
                    fragmentOpcode = -1;
                    if (op == 0x1)
                        dispatch(mySeq, decodeUtf8(full));
                }
                continue;
            }
            throw new IOException("ws_bad_opcode");
        }
    }

    private static String decodeUtf8(byte[] bytes)
            throws IOException {
        try {
            return UTF8.newDecoder()
                .onMalformedInput(
                    CodingErrorAction.REPORT)
                .onUnmappableCharacter(
                    CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(bytes)).toString();
        } catch (CharacterCodingException e) {
            throw new IOException("ws_bad_utf8");
        }
    }

    // ---------- escrita / fila ----------

    private byte[] maskKey() {
        byte[] k = new byte[4];
        random.nextBytes(k);
        return k;
    }

    private void writeFrame(String text)
            throws IOException {
        writeFrameBytes(Frame.encode(0x1,
            text.getBytes(UTF8), maskKey()));
    }

    private void writeFrameBytes(byte[] frame)
            throws IOException {
        OutputStream out;
        synchronized (lock) { out = socketOut; }
        if (out == null) throw new IOException("ws_closed");
        synchronized (writeLock) {
            out.write(frame);
            out.flush();
        }
    }

    private void writeFrameTo(Socket sock, String text)
            throws IOException {
        byte[] frame = Frame.encode(0x1,
            text.getBytes(UTF8), maskKey());
        synchronized (writeLock) {
            OutputStream out = sock.getOutputStream();
            out.write(frame);
            out.flush();
        }
    }

    private void writeCloseTo(Socket sock)
            throws IOException {
        byte[] payload = new byte[] { 0x03, (byte) 0xE8 };
        byte[] frame = Frame.encode(0x8, payload,
            maskKey());
        synchronized (writeLock) {
            OutputStream out = sock.getOutputStream();
            out.write(frame);
            out.flush();
        }
    }

    /**
     * Chat/ping saem pela fila de escrita (UI nunca
     * bloqueia na rede). Nada atravessa antes do joined
     * deste socket: sem joined, chat fica pendente (teto
     * curto) e ping e descartado.
     */
    private void enqueueJson(final int mySeq,
            final String json,
            final boolean stashIfClosed) {
        ExecutorService w;
        synchronized (lock) { w = writer; }
        if (w == null) {
            if (stashIfClosed) stashPendingChat(mySeq, json);
            return;
        }
        try {
            w.execute(new Runnable() {
                public void run() {
                    if (!isCurrent(mySeq)) return;
                    boolean open;
                    synchronized (lock) {
                        open = socketOut != null
                            && joinedOnSocket;
                    }
                    if (!open) {
                        if (stashIfClosed)
                            stashPendingChat(mySeq, json);
                        return;
                    }
                    try {
                        writeFrame(json);
                    } catch (Exception e) {
                        if (stashIfClosed)
                            stashPendingChat(mySeq, json);
                        closeCurrentSocket(mySeq);
                    }
                } });
        } catch (Exception e) {
            if (stashIfClosed) stashPendingChat(mySeq, json);
        }
    }

    /**
     * Estado da UI vira mensagens reais do backend na
     * hora da escrita (fila serial): host manda
     * setAllowGuestPause se a regra mudou, setMedia se o
     * conteudo trocou, senao sync; convidado manda
     * play/pause. Sem joined, guarda so o pacote mais
     * recente e o flush da reconexao recalcula o que
     * ainda difere do que o servidor ja tem.
     */
    private void enqueueControl(final int mySeq,
            final StatePacket packet) {
        ExecutorService w;
        synchronized (lock) { w = writer; }
        if (w == null) {
            stashPendingPacket(mySeq, packet);
            return;
        }
        try {
            w.execute(new Runnable() {
                public void run() {
                    if (!isCurrent(mySeq)) return;
                    List<String> frames;
                    boolean open;
                    synchronized (lock) {
                        open = socketOut != null
                            && joinedOnSocket;
                        frames = open
                            ? controlMessageJsons(packet,
                                host, serverMediaKey,
                                knownAllowGuestPause)
                            : null;
                    }
                    if (!open) {
                        stashPendingPacket(mySeq, packet);
                        return;
                    }
                    if (frames == null || frames.isEmpty())
                        return;
                    try {
                        for (String frame : frames)
                            writeFrame(frame);
                        synchronized (lock) {
                            if (host) {
                                WatchPartyCore.Descriptor
                                    clean = resanitize(
                                        packet.descriptor);
                                if (clean != null)
                                    serverMediaKey =
                                        mediaKey(clean);
                                knownAllowGuestPause =
                                    packet.guestPauseAllowed;
                            }
                        }
                    } catch (Exception e) {
                        stashPendingPacket(mySeq, packet);
                        closeCurrentSocket(mySeq);
                    }
                } });
        } catch (Exception e) {
            stashPendingPacket(mySeq, packet);
        }
    }

    /**
     * Mensagem de gate (ready/capabilities/sourceFailed/
     * closeMedia) pela fila de escrita. Sem joined, caps/
     * ready mais recentes ficam guardados nos campos
     * myCaps/myReady (flush apos o joined) e os demais
     * numa fila curta; nada atravessa antes do joined.
     */
    private void enqueueGate(final int mySeq,
            final String json, final String slot) {
        ExecutorService w;
        synchronized (lock) { w = writer; }
        if (w == null) {
            stashPendingGate(mySeq, json, slot);
            return;
        }
        try {
            w.execute(new Runnable() {
                public void run() {
                    if (!isCurrent(mySeq)) return;
                    boolean open;
                    synchronized (lock) {
                        open = socketOut != null
                            && joinedOnSocket;
                    }
                    if (!open) {
                        stashPendingGate(mySeq, json, slot);
                        return;
                    }
                    try {
                        writeFrame(json);
                        synchronized (lock) {
                            if ("caps".equals(slot))
                                lastCapsJsonSent = json;
                            else if ("ready".equals(slot))
                                lastReadyJsonSent = json;
                        }
                    } catch (Exception e) {
                        stashPendingGate(mySeq, json, slot);
                        closeCurrentSocket(mySeq);
                    }
                } });
        } catch (Exception e) {
            stashPendingGate(mySeq, json, slot);
        }
    }

    private void stashPendingGate(int mySeq, String json,
            String slot) {
        synchronized (lock) {
            if (closedByUser || seq != mySeq) return;
            // caps/ready: o flush remonta do estado mais
            // recente (myCaps/myReady), sem fila velha.
            if ("queue".equals(slot)) {
                pendingGate.addLast(json);
                while (pendingGate.size() > 8)
                    pendingGate.removeFirst();
            }
        }
    }

    private void stashPendingPacket(int mySeq,
            StatePacket packet) {
        synchronized (lock) {
            if (closedByUser || seq != mySeq) return;
            pendingPacket = packet;
        }
    }

    private void stashPendingChat(int mySeq, String json) {
        synchronized (lock) {
            if (closedByUser || seq != mySeq) return;
            pendingChats.addLast(json);
            while (pendingChats.size()
                    > MAX_PENDING_CHATS)
                pendingChats.removeFirst();
        }
    }

    /** Apos o joined (inclusive reconexao): reenvia caps/
     *  ready atuais, gate pendente, o estado mais recente
     *  e os chats pendentes, nessa ordem. */
    private void flushPending(final int mySeq) {
        StatePacket packet;
        List<String> chats = new ArrayList<String>();
        List<String> gateMsgs = new ArrayList<String>();
        String capsJson = null;
        String readyJson = null;
        synchronized (lock) {
            packet = pendingPacket;
            pendingPacket = null;
            chats.addAll(pendingChats);
            pendingChats.clear();
            gateMsgs.addAll(pendingGate);
            pendingGate.clear();
            if (myCaps != null)
                capsJson = capabilitiesJson(myCaps);
            if (myReady != null)
                readyJson = readyJson(
                    myReady.booleanValue(), myReadyKey);
            // Socket novo: dedupe do socket velho nao vale.
            lastCapsJsonSent = "";
            lastReadyJsonSent = "";
        }
        if (capsJson != null)
            enqueueGate(mySeq, capsJson, "caps");
        if (readyJson != null)
            enqueueGate(mySeq, readyJson, "ready");
        for (String g : gateMsgs)
            enqueueGate(mySeq, g, "queue");
        if (packet != null) enqueueControl(mySeq, packet);
        for (String chat : chats)
            enqueueJson(mySeq, chat, true);
    }

    private void closeCurrentSocket(int mySeq) {
        Socket sock;
        synchronized (lock) {
            if (seq != mySeq) return;
            sock = socket;
            socket = null;
            socketOut = null;
            joinedOnSocket = false;
            lastCapsJsonSent = "";
            lastReadyJsonSent = "";
        }
        closeQuietly(sock);
    }

    private static void closeQuietly(Socket sock) {
        if (sock == null) return;
        try { sock.close(); } catch (Exception ignored) {}
    }

    private void startPinger(final int mySeq) {
        ScheduledExecutorService p;
        synchronized (lock) { p = pinger; }
        if (p == null) return;
        p.scheduleAtFixedRate(new Runnable() {
            public void run() {
                try {
                    if (!isCurrent(mySeq)) return;
                    boolean open;
                    long lastIn;
                    synchronized (lock) {
                        open = socketOut != null;
                        lastIn = lastInboundMs;
                    }
                    if (!open) return;
                    long now = System.currentTimeMillis();
                    long staleLimit = Math.max(
                        pingIntervalMs * 3, 45000);
                    if (lastIn > 0
                            && now - lastIn > staleLimit) {
                        // Silencio longo: derruba o socket
                        // pra reconexao assumir, sem travar
                        // player/UI.
                        closeCurrentSocket(mySeq);
                        return;
                    }
                    Map<String, Object> m =
                        new LinkedHashMap<String, Object>();
                    m.put("type", "ping");
                    m.put("clientNowMs", now);
                    // Ping nao vira pendente: se cair,
                    // o proximo ping da reconexao resolve.
                    enqueueJson(mySeq, Json.stringify(m),
                        false);
                } catch (Exception ignored) {
                }
            }
        }, pingIntervalMs, pingIntervalMs,
            TimeUnit.MILLISECONDS);
    }

    private static ThreadFactory daemonFactory(
            final String name) {
        return new ThreadFactory() {
            public Thread newThread(Runnable r) {
                Thread t = new Thread(r, name);
                t.setDaemon(true);
                return t;
            } };
    }

    // ---------- dispatch servidor -> UI ----------

    private void dispatch(int mySeq, String text)
            throws Terminal {
        if (text == null || text.length()
                > MAX_MESSAGE_BYTES) return;
        Map<String, Object> root;
        try {
            root = asMap(Json.parse(text));
        } catch (Exception e) {
            return; // lixo nao derruba a sala/player
        }
        if (root == null || !isCurrent(mySeq)) return;
        String type = firstString(root, "type");
        if (type == null) return;
        type = type.toLowerCase(Locale.ROOT);
        if (type.equals("pong")) {
            long serverNow = firstLong(root, 0,
                "serverNowMs");
            long clientNow = firstLong(root, 0,
                "clientNowMs");
            long now = System.currentTimeMillis();
            if (serverNow > 0) {
                synchronized (lock) {
                    clockOffsetMs = clientNow > 0
                        ? estimateOffsetMs(serverNow,
                            clientNow, now)
                        : serverNow - now;
                    offsetKnown = true;
                }
            }
            return;
        }
        if (type.equals("joined")) {
            onJoinedMessage(mySeq, root);
            return;
        }
        if (type.equals("state")
                || type.equals("ready")
                || type.equals("capabilities")
                || type.equals("sourcefailed")
                || type.equals("closemedia")) {
            synchronized (lock) {
                if (!joinedOnSocket) return;
            }
            applySnapshot(mySeq, root);
            return;
        }
        if (type.equals("chat")) {
            synchronized (lock) {
                if (!joinedOnSocket) return;
            }
            deliverChat(root);
            return;
        }
        if (type.equals("left")) return;
        if (type.equals("kicked")) {
            throw new Terminal(null, "kicked");
        }
        if (type.equals("closed")) {
            String reason = whitelistClosed(
                firstString(root, "reason"));
            throw new Terminal(null,
                reason == null ? "closed" : reason);
        }
        if (type.equals("error")) {
            String error = whitelistError(
                firstString(root, "code", "error"));
            if (error == null) error = "transport_error";
            boolean joined;
            boolean ever;
            synchronized (lock) {
                joined = joinedOnSocket;
                ever = roomDelivered;
            }
            boolean terminalError =
                error.equals("room_not_found")
                || error.equals("room_full")
                || error.equals("room_locked")
                || error.equals("invalid_code");
            if (!joined && !ever)
                throw new Terminal(error, null);
            if (terminalError
                    || error.equals("host_left")
                    || error.equals("room_expired")
                    || error.equals("closed"))
                throw new Terminal(null,
                    error.equals("host_left")
                        || error.equals("room_expired")
                        ? error : "closed");
            // Erro pontual em sala (not-host, rate-limited,
            // invalid-chat): nao derruba a sala nem o
            // player, e nao vira toast repetido.
            return;
        }
        // Tipo desconhecido: ignora.
    }

    private void onJoinedMessage(int mySeq,
            Map<String, Object> root)
            throws Terminal {
        String role = firstString(root, "role");
        boolean first;
        synchronized (lock) {
            if (seq != mySeq || closedByUser) return;
            boolean serverHost = "host".equals(role);
            if (serverHost != host) {
                // Host sem token valido cai pra convidado
                // no servidor: nao aceitar rebaixamento
                // calado (sala recriada, token perdido).
                throw new Terminal("transport_error", null);
            }
            String pid = firstString(root, "peerId");
            peerId = pid == null ? "" : pid;
            joinedOnSocket = true;
            first = !roomDelivered;
            roomDelivered = true;
            long serverNow = firstLong(root, 0,
                "serverNowMs");
            if (serverNow > 0 && !offsetKnown) {
                clockOffsetMs = serverNow
                    - System.currentTimeMillis();
                offsetKnown = true;
            }
        }
        if (first) {
            String c;
            boolean h;
            synchronized (lock) { c = code; h = host; }
            deliverRoom(c, h);
        }
        applySnapshot(mySeq, root);
        // Buffer curto de chat da sala (dedupe por seq
        // na reconexao, eco proprio fora pelo peerId).
        Object chatRaw = root.get("chat");
        if (chatRaw instanceof List) {
            for (Object item : (List<?>) chatRaw) {
                Map<String, Object> entry = asMap(item);
                if (entry != null) deliverChat(entry);
            }
        }
        flushPending(mySeq);
    }

    /**
     * Snapshot do servidor (joined/state): atualiza
     * participantes e regras, e entrega o estado pra UI
     * quando ele e autoritativo pra este aparelho.
     * Revision velha/repetida descarta o pacote inteiro.
     * Snapshot autoritativo volta pros DOIS lados (gate/
     * sourceFailed/closeMedia seguram host e convidado);
     * play/pause de convidado chega ao host como pedido
     * fromHost=false (a UI aplica a intencao e republica
     * via sync, sem furar o gate). media null vira pacote
     * sem descriptor com action closeMedia; sala sem o
     * campo media nao inventa descriptor.
     */
    private void applySnapshot(int mySeq,
            Map<String, Object> root) {
        long revision = firstLong(root, 0, "revision");
        long deliveredRevision = gate.accept(revision);
        if (deliveredRevision < 0) return;
        List<Participant> participants =
            parseParticipants(root.get("participants"));
        boolean amHost;
        String myPeerId;
        synchronized (lock) {
            amHost = host;
            myPeerId = peerId;
            Boolean allow = firstBool(root,
                "allowGuestPause");
            if (allow != null)
                knownAllowGuestPause = allow.booleanValue();
            Boolean locked = firstBool(root, "locked");
            if (locked != null)
                lockedKnown = locked.booleanValue();
            String hp = firstString(root, "hostPeerId");
            if (hp != null && !hp.isEmpty())
                hostPeerId = hp;
            if (participants != null) {
                for (Participant part : participants)
                    if (part.host)
                        lastHostNickname = part.nickname;
            }
        }
        if (participants != null) {
            StringBuilder key = new StringBuilder();
            for (Participant part : participants)
                key.append(part.nickname).append('|')
                    .append(part.host ? '1' : '0')
                    .append(part.ready ? 'R' : '-')
                    .append(part.buffering ? 'B' : '-')
                    .append(part.capsKnown
                        ? part.caps.size() : -1)
                    .append(';');
            boolean changed;
            synchronized (lock) {
                changed = !key.toString()
                    .equals(lastParticipantsKey);
                if (changed)
                    lastParticipantsKey = key.toString();
            }
            if (changed) deliverParticipants(participants);
        }
        String action = firstString(root, "action");
        if (action == null) {
            String t = firstString(root, "type");
            action = t == null ? "" : t;
        }
        action = action.trim();
        boolean closeAction =
            "closeMedia".equalsIgnoreCase(action);
        Map<String, Object> media = asMap(root.get("media"));
        boolean mediaKeyPresent = root.containsKey("media");
        WatchPartyCore.Descriptor desc = null;
        if (media != null) {
            desc = WatchPartyCore.sanitizeDescriptor(
                firstString(media, "kind"),
                firstString(media, "mediaId"),
                (int) firstLong(media, 0, "season"),
                (int) firstLong(media, 0, "episode"),
                firstString(media, "title"),
                firstString(media, "posterUrl"));
            if (desc == null) return; // payload sujo fora
            synchronized (lock) {
                serverMediaKey = mediaKey(desc);
                if (!amHost) descriptor = desc;
            }
        } else if (mediaKeyPresent || closeAction) {
            // media null / closeMedia: host fechou o filme
            // ou a musica; sala continua aguardando ele.
            synchronized (lock) {
                serverMediaKey = "";
                descriptor = null;
            }
            action = "closeMedia";
        }
        String actor = firstString(root, "actorPeerId");
        boolean guestRequest = amHost && actor != null
            && !actor.equals(myPeerId)
            && ("play".equals(action)
                || "pause".equals(action));
        // Host tambem recebe o snapshot autoritativo (gate/
        // sourceFailed/closeMedia valem pros dois lados);
        // a UI do host ignora o que nao e gate nem pedido.
        if (desc == null && !"closeMedia".equals(action))
            return;
        Map<String, Object> playback =
            asMap(root.get("playback"));
        long position = playback == null ? 0
            : firstLong(playback, 0, "positionMs");
        position = Math.max(0,
            Math.min(MAX_POSITION_MS, position));
        Boolean playing = playback == null ? null
            : firstBool(playback, "playing");
        boolean effPlaying = playing != null
            && playing.booleanValue()
            && desc != null;
        Boolean intent = playback == null ? null
            : firstBool(playback, "intentPlaying");
        boolean intentPlaying = desc != null
            && (intent != null ? intent.booleanValue()
                : effPlaying);
        Boolean waiting = playback == null ? null
            : firstBool(playback, "waitingReady");
        Boolean allRdy = playback == null ? null
            : firstBool(playback, "allReady");
        int readyCount = playback == null ? 0
            : (int) firstLong(playback, 0, "readyCount");
        int partCount = playback == null ? 0
            : (int) firstLong(playback, 0,
                "participantCount");
        if (partCount <= 0 && participants != null)
            partCount = participants.size();
        long startAtServer = playback == null ? 0
            : firstLong(playback, 0, "startAtMs");
        long mediaGen = playback == null
            ? firstLong(root, 0, "mediaGeneration")
            : firstLong(playback,
                firstLong(root, 0, "mediaGeneration"),
                "mediaGeneration");
        // sourceCap opcional: playback ou snapshot.
        String sourceCap = playback == null ? null
            : firstString(playback, "sourceCap");
        if (sourceCap == null)
            sourceCap = firstString(root, "sourceCap");
        if (!WatchPartyCore.isCap(sourceCap))
            sourceCap = "";
        List<String> common = parseCaps(
            root.get("commonCaps"));
        if (common == null && playback != null)
            common = parseCaps(playback.get("commonCaps"));
        List<String> failed = parseCaps(
            root.get("failedCaps"));
        if (failed == null && playback != null)
            failed = parseCaps(playback.get("failedCaps"));
        boolean capsKnown = common != null || failed != null
            || waiting != null || allRdy != null
            || intent != null
            || (participants != null
                && anyCapsKnown(participants));
        long updatedServer = playback == null ? 0
            : firstLong(playback, 0, "updatedAtMs");
        long sentLocal;
        long startAtLocal;
        boolean allow;
        String hostNick;
        synchronized (lock) {
            sentLocal = updatedServer > 0
                ? updatedServer - clockOffsetMs
                : System.currentTimeMillis();
            // Largada no relogio do servidor -> local.
            startAtLocal = startAtServer > 0
                ? startAtServer - clockOffsetMs : 0;
            allow = knownAllowGuestPause;
            hostNick = lastHostNickname;
        }
        StatePacket packet = new StatePacket(desc,
            position, effPlaying,
            Math.max(0, deliveredRevision), 1,
            Math.max(0, sentLocal), hostNick,
            !guestRequest, allow,
            intentPlaying,
            waiting != null && waiting.booleanValue(),
            allRdy == null || allRdy.booleanValue(),
            readyCount, partCount,
            Math.max(0, startAtLocal), mediaGen, action,
            common, failed, sourceCap, capsKnown);
        Listener l;
        synchronized (lock) {
            if (seq != mySeq || closedByUser) return;
            l = listener;
        }
        if (l != null) {
            try { l.onState(packet); }
            catch (Throwable ignored) {}
        }
    }

    private static boolean anyCapsKnown(
            List<Participant> participants) {
        for (Participant part : participants)
            if (part.capsKnown) return true;
        return false;
    }

    /** Caps vindos da rede: lista de hash32, resto fora.
     *  Null = campo ausente (servidor antigo). */
    private static List<String> parseCaps(Object raw) {
        if (!(raw instanceof List)) return null;
        List<String> out = new ArrayList<String>();
        for (Object item : (List<?>) raw) {
            if (item instanceof String
                    && WatchPartyCore.isCap((String) item))
                out.add((String) item);
            if (out.size() >= WatchPartyCore.MAX_CAPS)
                break;
        }
        return WatchPartyCore.sanitizeCaps(out);
    }

    private void deliverChat(Map<String, Object> root) {
        String text = WatchPartyCore.sanitizeChat(
            firstString(root, "text"));
        if (text == null) return;
        long seqChat = firstLong(root, 0, "seq");
        String fromPeer = firstString(root, "peerId");
        synchronized (lock) {
            // Eco proprio fora pelo peerId exato (a UI ja
            // mostrou a linha ao enviar); seq dedupe o
            // buffer do joined na reconexao.
            if (fromPeer != null && !peerId.isEmpty()
                    && fromPeer.equals(peerId))
                return;
            if (seqChat > 0) {
                if (seqChat <= lastChatSeq) return;
                lastChatSeq = seqChat;
            }
        }
        String nick = cleanNickname(
            firstString(root, "displayName"));
        long atServer = firstLong(root, 0, "atMs",
            "serverNowMs");
        long sentLocal;
        boolean fromHost;
        synchronized (lock) {
            sentLocal = atServer > 0
                ? atServer - clockOffsetMs
                : System.currentTimeMillis();
            fromHost = fromPeer != null
                && fromPeer.equals(hostPeerId);
        }
        Listener l;
        synchronized (lock) { l = listener; }
        if (l != null) {
            try {
                l.onChat(new ChatMessage(nick, text,
                    Math.max(0, sentLocal), fromHost));
            } catch (Throwable ignored) {}
        }
    }

    private List<Participant> parseParticipants(
            Object raw) {
        if (!(raw instanceof List)) return null;
        List<?> list = (List<?>) raw;
        List<Participant> out =
            new ArrayList<Participant>();
        for (Object item : list) {
            if (out.size()
                    >= WatchPartyCore.MAX_PARTICIPANTS)
                break;
            Map<String, Object> m = asMap(item);
            if (m == null) continue;
            String role = firstString(m, "role");
            Boolean ready = firstBool(m, "ready");
            Boolean buffering = firstBool(m, "buffering");
            List<String> caps = parseCaps(m.get("caps"));
            out.add(new Participant(
                cleanNickname(
                    firstString(m, "displayName")),
                "host".equals(role),
                ready != null && ready.booleanValue(),
                buffering != null
                    && buffering.booleanValue(),
                caps, caps != null || ready != null));
        }
        return Collections.unmodifiableList(out);
    }

    // ---------- entrega pra UI (nunca lanca) ----------

    private Listener currentListener() {
        synchronized (lock) { return listener; }
    }

    private void deliverRoom(String roomCode,
            boolean asHost) {
        Listener l = currentListener();
        if (l != null) {
            try { l.onRoom(roomCode, asHost); }
            catch (Throwable ignored) {}
        }
    }

    private void deliverParticipants(
            List<Participant> participants) {
        Listener l = currentListener();
        if (l != null) {
            try { l.onParticipants(participants); }
            catch (Throwable ignored) {}
        }
    }

    private void deliverClosed(String reason) {
        Listener l = currentListener();
        if (l != null) {
            try { l.onClosed(reason); }
            catch (Throwable ignored) {}
        }
    }

    private void deliverError(String error) {
        Listener l = currentListener();
        if (l != null) {
            try { l.onError(error); }
            catch (Throwable ignored) {}
        }
    }

    private static String whitelistError(String raw) {
        if (raw == null) return null;
        String e = raw.trim().toLowerCase(Locale.ROOT)
            .replace('-', '_');
        if (e.equals("room_not_found")
                || e.equals("room_full")
                || e.equals("room_locked")
                || e.equals("invalid_code")
                || e.equals("invalid_descriptor")
                || e.equals("host_left")
                || e.equals("room_expired")
                || e.equals("closed")
                || e.equals("not_host")
                || e.equals("rate_limited")
                || e.equals("invalid_chat")
                || e.equals("transport_error"))
            return e;
        if (e.equals("invalid_media"))
            return "invalid_descriptor";
        if (e.equals("room_closed")) return "closed";
        if (e.equals("expired")) return "room_expired";
        return null;
    }

    private static String whitelistClosed(String raw) {
        if (raw == null) return null;
        String e = raw.trim().toLowerCase(Locale.ROOT)
            .replace('-', '_');
        if (e.equals("host_left")
                || e.equals("room_expired")
                || e.equals("closed")
                || e.equals("kicked"))
            return e;
        if (e.equals("expired")) return "room_expired";
        if (e.equals("empty")) return "closed";
        return null;
    }

    // ---------- payload canonico ----------

    private static WatchPartyCore.Descriptor resanitize(
            WatchPartyCore.Descriptor d) {
        if (d == null) return null;
        return WatchPartyCore.sanitizeDescriptor(d.kind,
            d.mediaId, d.season, d.episode, d.title,
            d.posterUrl);
    }

    private static Map<String, Object> descriptorMap(
            WatchPartyCore.Descriptor d) {
        Map<String, Object> m =
            new LinkedHashMap<String, Object>();
        if (d == null) return m;
        m.put("kind", d.kind);
        m.put("mediaId", d.mediaId);
        m.put("season", d.season);
        m.put("episode", d.episode);
        m.put("title", d.title == null ? "" : d.title);
        m.put("posterUrl",
            d.posterUrl == null ? "" : d.posterUrl);
        return m;
    }

    static String mediaKey(
            WatchPartyCore.Descriptor d) {
        if (d == null) return "";
        return d.kind + "|" + d.mediaId + "|" + d.season
            + "|" + d.episode + "|"
            + (d.title == null ? "" : d.title) + "|"
            + (d.posterUrl == null ? "" : d.posterUrl);
    }

    /**
     * Estado da UI -> mensagens reais do backend, so
     * campos da allowlist montados campo a campo.
     * Host: setAllowGuestPause se a regra mudou,
     * setMedia se o conteudo trocou do que o servidor
     * tem, senao sync. Convidado: play/pause. Descriptor
     * sujo nao atravessa (lista vazia).
     */
    static List<String> controlMessageJsons(
            StatePacket packet, boolean asHost,
            String serverMediaKey,
            boolean knownAllowGuestPause) {
        List<String> out = new ArrayList<String>();
        if (packet == null) return out;
        long position = Math.max(0,
            Math.min(MAX_POSITION_MS, packet.positionMs));
        if (!asHost) {
            Map<String, Object> m =
                new LinkedHashMap<String, Object>();
            m.put("type", packet.playing ? "play" : "pause");
            m.put("positionMs", position);
            out.add(Json.stringify(m));
            return out;
        }
        WatchPartyCore.Descriptor clean =
            resanitize(packet.descriptor);
        if (clean == null && packet.descriptor != null)
            return out;
        if (packet.guestPauseAllowed
                != knownAllowGuestPause) {
            Map<String, Object> m =
                new LinkedHashMap<String, Object>();
            m.put("type", "setAllowGuestPause");
            m.put("value", packet.guestPauseAllowed);
            out.add(Json.stringify(m));
        }
        // sourceCap: hash da origem que o host esta usando
        // (mesma fonte pra todos quando der). "" limpa a
        // preferencia (origem pessoal/sem cap). Nunca nome,
        // link ou URL da origem.
        String sourceCap = WatchPartyCore.isCap(
                packet.sourceCap) ? packet.sourceCap : "";
        if (clean != null
                && !mediaKey(clean).equals(serverMediaKey)) {
            Map<String, Object> playback =
                new LinkedHashMap<String, Object>();
            playback.put("playing", packet.playing);
            playback.put("positionMs", position);
            playback.put("sourceCap", sourceCap);
            Map<String, Object> m =
                new LinkedHashMap<String, Object>();
            m.put("type", "setMedia");
            m.put("media", descriptorMap(clean));
            m.put("playback", playback);
            m.put("sourceCap", sourceCap);
            out.add(Json.stringify(m));
        } else {
            Map<String, Object> m =
                new LinkedHashMap<String, Object>();
            m.put("type", "sync");
            m.put("playing", packet.playing);
            m.put("positionMs", position);
            m.put("sourceCap", sourceCap);
            out.add(Json.stringify(m));
        }
        return out;
    }

    static String chatMessageJson(String text) {
        String clean = WatchPartyCore.sanitizeChat(text);
        if (clean == null) return null;
        Map<String, Object> m =
            new LinkedHashMap<String, Object>();
        m.put("type", "chat");
        m.put("text", clean);
        return Json.stringify(m);
    }

    /**
     * mediaKey publica do titulo (kind|mediaId|season|
     * episode). Qualquer outra forma (URL, e-mail, texto
     * livre) vira "": ready/sourceFailed de chave suja nao
     * atravessam.
     */
    static String cleanMediaKey(String raw) {
        if (raw == null) return "";
        String k = raw.trim();
        if (k.isEmpty() || k.length() > 200) return "";
        String[] parts = k.split("\\|", -1);
        if (parts.length != 4) return "";
        WatchPartyCore.Descriptor d =
            WatchPartyCore.sanitizeDescriptor(parts[0],
                parts[1], parseIntSafe(parts[2]),
                parseIntSafe(parts[3]), "", "");
        if (d == null) return "";
        return WatchPartyCore.descriptorKey(d);
    }

    private static int parseIntSafe(String s) {
        try {
            return Integer.parseInt(s.trim());
        } catch (Exception e) {
            return -1;
        }
    }

    static String readyJson(boolean ready, String mediaKey) {
        String key = cleanMediaKey(mediaKey);
        Map<String, Object> m =
            new LinkedHashMap<String, Object>();
        m.put("type", "ready");
        // Ready sem chave valida nao prova nada: sai false.
        m.put("ready", ready && !key.isEmpty());
        m.put("mediaKey", key);
        return Json.stringify(m);
    }

    static String capabilitiesJson(List<String> caps) {
        Map<String, Object> m =
            new LinkedHashMap<String, Object>();
        m.put("type", "capabilities");
        m.put("caps", new ArrayList<String>(
            WatchPartyCore.sanitizeCaps(caps)));
        return Json.stringify(m);
    }

    static String sourceFailedJson(String cap,
            String mediaKey) {
        if (!WatchPartyCore.isCap(cap)) return null;
        Map<String, Object> m =
            new LinkedHashMap<String, Object>();
        m.put("type", "sourceFailed");
        m.put("cap", cap);
        m.put("mediaKey", cleanMediaKey(mediaKey));
        return Json.stringify(m);
    }

    static String closeMediaJson() {
        Map<String, Object> m =
            new LinkedHashMap<String, Object>();
        m.put("type", "closeMedia");
        return Json.stringify(m);
    }

    static String cleanNickname(String raw) {
        String s = WatchPartyTransport
            .sanitizeNickname(raw);
        String low = s.toLowerCase(Locale.ROOT);
        if (low.contains("://") || low.startsWith("www."))
            return "Pessoa";
        return s;
    }

    // ---------- leitura tolerante de campos ----------

    @SuppressWarnings("unchecked")
    private static Map<String, Object> asMap(Object raw) {
        return raw instanceof Map
            ? (Map<String, Object>) raw : null;
    }

    private static String firstString(
            Map<String, Object> m, String... keys) {
        if (m == null) return null;
        for (String k : keys) {
            Object v = m.get(k);
            if (v instanceof String) return (String) v;
        }
        return null;
    }

    private static long firstLong(
            Map<String, Object> m, long fallback,
            String... keys) {
        if (m == null) return fallback;
        for (String k : keys) {
            Object v = m.get(k);
            if (v instanceof Number)
                return ((Number) v).longValue();
            if (v instanceof String) {
                try {
                    return Long.parseLong(
                        ((String) v).trim());
                } catch (Exception ignored) {}
            }
        }
        return fallback;
    }

    private static Boolean firstBool(
            Map<String, Object> m, String... keys) {
        if (m == null) return null;
        for (String k : keys) {
            Object v = m.get(k);
            if (v instanceof Boolean) return (Boolean) v;
            if (v instanceof String) {
                if ("true".equalsIgnoreCase((String) v))
                    return Boolean.TRUE;
                if ("false".equalsIgnoreCase((String) v))
                    return Boolean.FALSE;
            }
        }
        return null;
    }

    /**
     * Portao anti-eco/stale da revision do servidor:
     * aceita so revision maior que a ultima vista e
     * entrega valor >= 1 sempre crescente (servidor que
     * comeca em 0 nao quebra a sessao da UI, que exige
     * revision > 0 no primeiro pacote).
     */
    static final class RevisionGate {
        private long lastServer = -1;
        private long lastDelivered = 0;

        synchronized void reset() {
            lastServer = -1;
            lastDelivered = 0;
        }

        /** Revision entregue, ou -1 se stale/eco. */
        synchronized long accept(long serverRevision) {
            if (serverRevision < 0) return -1;
            if (lastServer >= 0
                    && serverRevision <= lastServer)
                return -1;
            lastServer = serverRevision;
            lastDelivered = Math.max(serverRevision,
                lastDelivered + 1);
            if (lastDelivered < 1) lastDelivered = 1;
            return lastDelivered;
        }
    }

    // ---------- frame RFC 6455 ----------

    static final class Frame {
        final boolean fin;
        final int opcode;
        final byte[] payload;

        Frame(boolean fin, int opcode, byte[] payload) {
            this.fin = fin;
            this.opcode = opcode;
            this.payload = payload;
        }

        /** maskKey null = frame sem mascara (so harness/
         *  servidor de teste; cliente sempre mascara). */
        static byte[] encode(int opcode, byte[] payload,
                byte[] maskKey) {
            int len = payload == null ? 0 : payload.length;
            ByteArrayOutputStream out =
                new ByteArrayOutputStream(len + 14);
            out.write(0x80 | (opcode & 0x0f));
            int maskBit = maskKey != null ? 0x80 : 0;
            if (len < 126) {
                out.write(maskBit | len);
            } else if (len <= 0xffff) {
                out.write(maskBit | 126);
                out.write((len >> 8) & 0xff);
                out.write(len & 0xff);
            } else {
                out.write(maskBit | 127);
                long v = len;
                for (int i = 7; i >= 0; i--)
                    out.write((int) (v >> (8 * i)) & 0xff);
            }
            if (maskKey != null) {
                out.write(maskKey, 0, 4);
                for (int i = 0; i < len; i++)
                    out.write(payload[i]
                        ^ maskKey[i % 4]);
            } else if (len > 0) {
                out.write(payload, 0, len);
            }
            return out.toByteArray();
        }

        /**
         * Le um frame. Null em EOF limpo antes do frame.
         * expectMasked: true no servidor de teste lendo
         * cliente; false no cliente lendo servidor (frame
         * mascarado do servidor e erro de protocolo).
         */
        static Frame read(InputStream in,
                boolean expectMasked) throws IOException {
            int b0 = in.read();
            if (b0 < 0) return null;
            int b1 = readByte(in);
            boolean fin = (b0 & 0x80) != 0;
            if ((b0 & 0x70) != 0)
                throw new IOException("ws_rsv");
            int opcode = b0 & 0x0f;
            boolean masked = (b1 & 0x80) != 0;
            if (masked != expectMasked)
                throw new IOException("ws_mask");
            long len = b1 & 0x7f;
            if (len == 126) {
                len = (readByte(in) << 8) | readByte(in);
            } else if (len == 127) {
                len = 0;
                for (int i = 0; i < 8; i++)
                    len = (len << 8) | readByte(in);
            }
            if (len < 0 || len > MAX_MESSAGE_BYTES)
                throw new IOException("ws_too_large");
            if (opcode >= 0x8 && (!fin || len > 125))
                throw new IOException("ws_control");
            byte[] mask = null;
            if (masked) {
                mask = new byte[4];
                readFully(in, mask);
            }
            byte[] payload = new byte[(int) len];
            readFully(in, payload);
            if (mask != null)
                for (int i = 0; i < payload.length; i++)
                    payload[i] ^= mask[i % 4];
            return new Frame(fin, opcode, payload);
        }

        private static int readByte(InputStream in)
                throws IOException {
            int b = in.read();
            if (b < 0) throw new IOException("ws_eof");
            return b;
        }

        private static void readFully(InputStream in,
                byte[] buf) throws IOException {
            int off = 0;
            while (off < buf.length) {
                int n = in.read(buf, off, buf.length - off);
                if (n < 0) throw new IOException("ws_eof");
                off += n;
            }
        }
    }

    // ---------- JSON minimo canonico ----------

    /**
     * JSON suficiente pro contrato (objeto/array/string/
     * numero/bool/null), com ordem de chaves estavel na
     * escrita (LinkedHashMap) e limites na leitura. Sem
     * org.json de proposito: o mesmo codigo roda no
     * harness JVM em /tmp e nao depende de stub Android.
     */
    static final class Json {
        private Json() {}

        static String stringify(Object value) {
            StringBuilder sb = new StringBuilder();
            write(sb, value);
            return sb.toString();
        }

        private static void write(StringBuilder sb,
                Object value) {
            if (value == null) {
                sb.append("null");
            } else if (value instanceof String) {
                writeString(sb, (String) value);
            } else if (value instanceof Boolean
                    || value instanceof Number) {
                sb.append(value.toString());
            } else if (value instanceof Map) {
                sb.append('{');
                boolean first = true;
                for (Map.Entry<?, ?> e
                        : ((Map<?, ?>) value).entrySet()) {
                    if (!first) sb.append(',');
                    first = false;
                    writeString(sb,
                        String.valueOf(e.getKey()));
                    sb.append(':');
                    write(sb, e.getValue());
                }
                sb.append('}');
            } else if (value instanceof List) {
                sb.append('[');
                boolean first = true;
                for (Object item : (List<?>) value) {
                    if (!first) sb.append(',');
                    first = false;
                    write(sb, item);
                }
                sb.append(']');
            } else {
                writeString(sb, String.valueOf(value));
            }
        }

        private static void writeString(StringBuilder sb,
                String s) {
            sb.append('"');
            for (int i = 0; i < s.length(); i++) {
                char c = s.charAt(i);
                switch (c) {
                    case '"': sb.append("\\\""); break;
                    case '\\': sb.append("\\\\"); break;
                    case '\n': sb.append("\\n"); break;
                    case '\r': sb.append("\\r"); break;
                    case '\t': sb.append("\\t"); break;
                    case '\b': sb.append("\\b"); break;
                    case '\f': sb.append("\\f"); break;
                    default:
                        if (c < 0x20) {
                            sb.append(String.format(
                                Locale.ROOT, "\\u%04x",
                                (int) c));
                        } else {
                            sb.append(c);
                        }
                }
            }
            sb.append('"');
        }

        static Object parse(String text) throws IOException {
            if (text == null) throw new IOException("json");
            Parser p = new Parser(text);
            Object v = p.value(0);
            p.ws();
            if (!p.end()) throw new IOException("json_tail");
            return v;
        }

        private static final class Parser {
            private final String s;
            private int i;

            Parser(String s) { this.s = s; }

            boolean end() { return i >= s.length(); }

            void ws() {
                while (i < s.length()) {
                    char c = s.charAt(i);
                    if (c == ' ' || c == '\t' || c == '\n'
                            || c == '\r') i++;
                    else break;
                }
            }

            Object value(int depth) throws IOException {
                if (depth > 12)
                    throw new IOException("json_depth");
                ws();
                if (end()) throw new IOException("json_eof");
                char c = s.charAt(i);
                if (c == '{') return object(depth);
                if (c == '[') return array(depth);
                if (c == '"') return string();
                if (c == 't') { literal("true");
                    return Boolean.TRUE; }
                if (c == 'f') { literal("false");
                    return Boolean.FALSE; }
                if (c == 'n') { literal("null");
                    return null; }
                return number();
            }

            private void literal(String lit)
                    throws IOException {
                if (!s.regionMatches(i, lit, 0,
                        lit.length()))
                    throw new IOException("json_literal");
                i += lit.length();
            }

            private Map<String, Object> object(int depth)
                    throws IOException {
                Map<String, Object> m =
                    new LinkedHashMap<String, Object>();
                i++; // {
                ws();
                if (!end() && s.charAt(i) == '}') {
                    i++;
                    return m;
                }
                while (true) {
                    ws();
                    if (end() || s.charAt(i) != '"')
                        throw new IOException("json_key");
                    String key = string();
                    ws();
                    if (end() || s.charAt(i) != ':')
                        throw new IOException("json_colon");
                    i++;
                    m.put(key, value(depth + 1));
                    ws();
                    if (end())
                        throw new IOException("json_eof");
                    char c = s.charAt(i++);
                    if (c == '}') return m;
                    if (c != ',')
                        throw new IOException("json_comma");
                }
            }

            private List<Object> array(int depth)
                    throws IOException {
                List<Object> list =
                    new ArrayList<Object>();
                i++; // [
                ws();
                if (!end() && s.charAt(i) == ']') {
                    i++;
                    return list;
                }
                while (true) {
                    list.add(value(depth + 1));
                    if (list.size() > 256)
                        throw new IOException("json_array");
                    ws();
                    if (end())
                        throw new IOException("json_eof");
                    char c = s.charAt(i++);
                    if (c == ']') return list;
                    if (c != ',')
                        throw new IOException("json_comma");
                }
            }

            private String string() throws IOException {
                StringBuilder sb = new StringBuilder();
                i++; // aspas
                while (i < s.length()) {
                    char c = s.charAt(i++);
                    if (c == '"') return sb.toString();
                    if (c < 0x20)
                        throw new IOException("json_ctrl");
                    if (c != '\\') {
                        sb.append(c);
                        continue;
                    }
                    if (i >= s.length())
                        throw new IOException("json_escape");
                    char e = s.charAt(i++);
                    switch (e) {
                        case '"': sb.append('"'); break;
                        case '\\': sb.append('\\'); break;
                        case '/': sb.append('/'); break;
                        case 'b': sb.append('\b'); break;
                        case 'f': sb.append('\f'); break;
                        case 'n': sb.append('\n'); break;
                        case 'r': sb.append('\r'); break;
                        case 't': sb.append('\t'); break;
                        case 'u':
                            if (i + 4 > s.length())
                                throw new IOException(
                                    "json_unicode");
                            try {
                                sb.append((char) Integer
                                    .parseInt(s.substring(
                                        i, i + 4), 16));
                            } catch (NumberFormatException ex) {
                                throw new IOException(
                                    "json_unicode");
                            }
                            i += 4;
                            break;
                        default:
                            throw new IOException(
                                "json_escape");
                    }
                }
                throw new IOException("json_string_eof");
            }

            private Number number() throws IOException {
                int start = i;
                if (!end() && s.charAt(i) == '-') i++;
                boolean any = false;
                boolean floating = false;
                while (!end()) {
                    char c = s.charAt(i);
                    if (c >= '0' && c <= '9') {
                        any = true;
                        i++;
                    } else if (c == '.' || c == 'e'
                            || c == 'E' || c == '+'
                            || c == '-') {
                        if (c == '.' || c == 'e'
                                || c == 'E')
                            floating = true;
                        i++;
                    } else break;
                }
                if (!any)
                    throw new IOException("json_number");
                String num = s.substring(start, i);
                try {
                    return floating
                        ? (Number) Double.valueOf(num)
                        : (Number) Long.valueOf(num);
                } catch (NumberFormatException e) {
                    try {
                        return Double.valueOf(num);
                    } catch (NumberFormatException e2) {
                        throw new IOException("json_number");
                    }
                }
            }
        }
    }
}
