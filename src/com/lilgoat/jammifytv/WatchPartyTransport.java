package com.lilgoat.jammifytv;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Transporte do Watch Party ("Assistir juntos" /
 * "Ouvir juntos"): interface limpa entre a UI e o canal
 * que leva o estado da sala de um aparelho pra outro.
 *
 * O que PODE viajar, e so isso:
 *   - WatchPartyCore.Descriptor JA sanitizado por
 *     WatchPartyCore.sanitizeDescriptor (tipo, id do
 *     titulo, temporada, episodio, titulo, capa publica);
 *   - posicao em ms, tocando/pausado, revision,
 *     generation e o instante do envio;
 *   - gate de prontidao (intentPlaying/waitingReady/
 *     allReady/readyCount/startAtMs/mediaGeneration) e
 *     caps de origem: hash de 32 hex do NOME normalizado
 *     do addon/origem (WatchPartyCore.capFor), incluindo
 *     o sourceCap preferido do anfitriao. Nome, link,
 *     base e URL de stream da origem NUNCA viajam;
 *   - apelido temporario da sala (nunca nome da conta);
 *   - texto de chat ja passado por
 *     WatchPartyCore.sanitizeChat.
 *
 * O que NUNCA viaja por aqui: URL de stream/fonte,
 * token, cabecalho, e-mail, UID de conta, id de perfil
 * ou de aparelho, senha, PIN ou qualquer segredo. Cada
 * participante resolve a propria fonte no proprio
 * aparelho (audio, legenda, qualidade e volume sao
 * locais); a sala sincroniza so o conteudo escolhido,
 * play/pause e a linha do tempo.
 *
 * Erros e fechamentos chegam como CODIGO curto
 * ("room_not_found", "room_full", "host_left",
 * "invalid_code", "closed", "transport_error"), nunca
 * como mensagem livre do servidor: a UI traduz o codigo
 * e nada de detalhe interno/segredo aparece em tela
 * ou log.
 *
 * Implementacoes:
 *   - Loopback (abaixo): sala em memoria, no mesmo
 *     processo, pra teste deterministico de host+guest
 *     e pro fluxo de UI enquanto nao existe canal de
 *     producao entre contas (ver auditoria no relatorio
 *     da entrega: Firestore atual so permite documento
 *     do proprio dono e o Connect v2 e da mesma conta/
 *     perfil; sala entre contas pede colecao/regra nova,
 *     que NAO foi criada nem publicada aqui).
 *   - WatchPartyWsTransport: cliente online (POST
 *     /api/wp/rooms + WebSocket /api/wp/rooms/{code}/ws)
 *     atras desta mesma interface; endpoint vazio mantem
 *     o Loopback e a UI nao muda.
 *
 * Contrato de threading: callbacks podem vir de outra
 * thread numa implementacao de rede; quem recebe (UI)
 * posta pra thread principal. O Loopback entrega de
 * forma sincrona, na thread de quem chamou, sem
 * temporizador nem aleatoriedade alem do codigo da
 * sala (WatchPartyCore.generateCode).
 */
interface WatchPartyTransport {

    /**
     * Quem esta na sala, so pelo apelido temporario.
     * ready/buffering sao o estado de carregamento dele
     * nesta midia (gate); caps sao os hashes das origens
     * que ele tem (nunca nome/link). capsKnown=false =
     * transporte/servidor antigo sem esse dado (nao e o
     * mesmo que "nao tem addon nenhum").
     */
    final class Participant {
        final String nickname;
        final boolean host;
        final boolean ready;
        final boolean buffering;
        final List<String> caps;
        final boolean capsKnown;
        Participant(String nickname, boolean host) {
            this(nickname, host, false, false, null, false);
        }
        Participant(String nickname, boolean host,
                boolean ready, boolean buffering,
                List<String> caps, boolean capsKnown) {
            this.nickname = nickname == null ? "" : nickname;
            this.host = host;
            this.ready = ready;
            this.buffering = buffering;
            this.caps = WatchPartyCore.sanitizeCaps(caps);
            this.capsKnown = capsKnown;
        }
    }

    /**
     * Estado sincronizado da sala. descriptor ja vem
     * sanitizado de quem cria o pacote; fromHost e
     * carimbado pelo transporte na entrega (quem recebe
     * nao confia num campo vindo do remetente).
     *
     * Gate (27/12, "so toca se carregar nos dois"):
     * playing e o estado EFETIVO; intentPlaying e a
     * vontade do anfitriao; waitingReady/allReady/
     * readyCount/participantCount dizem quem ja carregou;
     * startAtMs e a largada combinada (relogio LOCAL de
     * quem recebe, ja convertido pelo transporte; 0 = sem
     * largada agendada); mediaGeneration sobe a cada
     * troca/fechamento de midia no servidor. action e o
     * motivo do snapshot ("play", "ready", "sourceFailed",
     * "closeMedia", ...; "" = sem motivo/sem dado).
     * commonCaps/failedCaps/sourceCap sao hashes de origem
     * (ver WatchPartyCore.capFor); capsKnown=false em
     * servidor antigo, e ai a UI nao segura nada pelo
     * gate (compatibilidade, nao fingimento: sem dado de
     * ready nao ha como saber quem carregou).
     * descriptor null + action closeMedia (ou media null
     * do servidor) = anfitriao fechou o filme/musica e a
     * sala continua aberta aguardando ele.
     */
    final class StatePacket {
        final WatchPartyCore.Descriptor descriptor;
        final long positionMs;
        final boolean playing;
        final long revision;
        final long generation;
        final long sentAtMs;
        final String nickname;
        final boolean fromHost;
        // Regra da sala publicada pelo anfitriao (nao e
        // segredo): convidado pode pedir play/pause.
        final boolean guestPauseAllowed;
        final boolean intentPlaying;
        final boolean waitingReady;
        final boolean allReady;
        final int readyCount;
        final int participantCount;
        final long startAtMs;
        final long mediaGeneration;
        final String action;
        final List<String> commonCaps;
        final List<String> failedCaps;
        final String sourceCap;
        final boolean capsKnown;
        StatePacket(WatchPartyCore.Descriptor descriptor,
                long positionMs, boolean playing,
                long revision, long generation,
                long sentAtMs, String nickname,
                boolean fromHost, boolean guestPauseAllowed) {
            this(descriptor, positionMs, playing, revision,
                generation, sentAtMs, nickname, fromHost,
                guestPauseAllowed, playing, false, true,
                0, 0, 0, 0, "", null, null, "", false);
        }
        StatePacket(WatchPartyCore.Descriptor descriptor,
                long positionMs, boolean playing,
                long revision, long generation,
                long sentAtMs, String nickname,
                boolean fromHost, boolean guestPauseAllowed,
                boolean intentPlaying, boolean waitingReady,
                boolean allReady, int readyCount,
                int participantCount, long startAtMs,
                long mediaGeneration, String action,
                List<String> commonCaps,
                List<String> failedCaps, String sourceCap,
                boolean capsKnown) {
            this.descriptor = descriptor;
            this.positionMs = Math.max(0, positionMs);
            this.playing = playing;
            this.revision = Math.max(0, revision);
            this.generation = Math.max(0, generation);
            this.sentAtMs = Math.max(0, sentAtMs);
            this.nickname = nickname == null ? "" : nickname;
            this.fromHost = fromHost;
            this.guestPauseAllowed = guestPauseAllowed;
            this.intentPlaying = intentPlaying;
            this.waitingReady = waitingReady;
            this.allReady = allReady;
            this.readyCount = Math.max(0, readyCount);
            this.participantCount =
                Math.max(0, participantCount);
            this.startAtMs = Math.max(0, startAtMs);
            this.mediaGeneration =
                Math.max(0, mediaGeneration);
            this.action = action == null ? "" : action;
            this.commonCaps =
                WatchPartyCore.sanitizeCaps(commonCaps);
            this.failedCaps =
                WatchPartyCore.sanitizeCaps(failedCaps);
            this.sourceCap = WatchPartyCore.isCap(sourceCap)
                ? sourceCap : "";
            this.capsKnown = capsKnown;
        }
        StatePacket withFromHost(boolean host) {
            return new StatePacket(descriptor, positionMs,
                playing, revision, generation, sentAtMs,
                nickname, host, guestPauseAllowed,
                intentPlaying, waitingReady, allReady,
                readyCount, participantCount, startAtMs,
                mediaGeneration, action, commonCaps,
                failedCaps, sourceCap, capsKnown);
        }
        /** Copia com o gate/caps recalculados (Loopback e
         *  testes montam o pacote base e o transporte
         *  carimba o estado da sala na entrega). */
        StatePacket withGate(boolean effPlaying,
                boolean intent, boolean waiting,
                boolean allRdy, int readyN, int partN,
                long startAt, long mediaGen, String act,
                List<String> common, List<String> failed,
                String srcCap, boolean known) {
            return new StatePacket(descriptor, positionMs,
                effPlaying, revision, generation, sentAtMs,
                nickname, fromHost, guestPauseAllowed,
                intent, waiting, allRdy, readyN, partN,
                startAt, mediaGen, act, common, failed,
                srcCap, known);
        }
    }

    /** Mensagem de chat ja sanitizada. */
    final class ChatMessage {
        final String nickname;
        final String text;
        final long sentAtMs;
        final boolean fromHost;
        ChatMessage(String nickname, String text,
                long sentAtMs, boolean fromHost) {
            this.nickname = nickname == null ? "" : nickname;
            this.text = text == null ? "" : text;
            this.sentAtMs = Math.max(0, sentAtMs);
            this.fromHost = fromHost;
        }
    }

    interface Listener {
        /** Sala criada/entrada confirmada, com o codigo. */
        void onRoom(String code, boolean host);
        /** Estado novo de outro participante. */
        void onState(StatePacket packet);
        /** Chat de outro participante (sem eco do proprio). */
        void onChat(ChatMessage message);
        /** Lista atual de participantes (apelidos). */
        void onParticipants(List<Participant> participants);
        /** Sala encerrada pra este participante (codigo). */
        void onClosed(String reasonCode);
        /** Falha (codigo curto, sem detalhe interno). */
        void onError(String errorCode);
    }

    void setListener(Listener listener);

    /**
     * Cria a sala como anfitriao. descriptor precisa vir
     * de WatchPartyCore.sanitizeDescriptor; nickname e o
     * apelido temporario (sanitizado aqui de novo).
     * Resultado chega em onRoom/onError.
     */
    void createRoom(WatchPartyCore.Descriptor descriptor,
            String nickname);

    /** Entra numa sala pelo codigo (normalizado aqui). */
    void joinRoom(String code, String nickname);

    /** Sai da sala. Anfitriao saindo encerra a sala. */
    void leave();

    /**
     * Publica estado (anfitriao: fonte da verdade;
     * convidado: pedido de play/pause, que o anfitriao
     * decide aplicar e republicar). Quem pode controlar
     * o que e regra do WatchPartyCore.canControl na UI,
     * nao do transporte: ele so entrega, carimbando
     * fromHost de verdade.
     */
    void sendState(StatePacket packet);

    /** Envia chat (sanitizado aqui; vazio nao viaja). */
    void sendChat(String text);

    /**
     * Ready real deste aparelho pra midia atual (gate):
     * mediaKey = WatchPartyCore.descriptorKey do conteudo
     * aberto aqui ("" sem midia). So vai o booleano + a
     * chave publica do titulo; fonte/URL nunca.
     */
    void sendReady(boolean ready, String mediaKey);

    /**
     * Caps das origens locais (addons instalados +
     * builtin): so hashes de 32 hex, sanitizados aqui de
     * novo. Nome/link/base do addon nunca atravessam.
     */
    void sendCapabilities(List<String> caps);

    /**
     * A origem atual (cap) nao carregou nesta midia:
     * servidor marca failedCaps e o anfitriao troca pra
     * proxima origem comum quando der. Cap invalido nao
     * viaja.
     */
    void sendSourceFailed(String cap, String mediaKey);

    /**
     * Anfitriao fechou o filme/musica (voltar/fechar
     * player, nao minimizar/PiP): convidados fecham o
     * player e voltam a aguardar na sala, sem sair dela.
     * Convidado chamando nao fecha nada dos outros.
     */
    void sendCloseMedia();

    /**
     * Apelido temporario seguro: sem controle de linha,
     * sem cara de e-mail, teto curto. Vazio vira
     * "Pessoa". Nunca usa nome/e-mail da conta.
     */
    static String sanitizeNickname(String raw) {
        if (raw == null) return "Pessoa";
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < raw.length() && b.length() < 24; i++) {
            char c = raw.charAt(i);
            if (c < 0x20 || c == 0x7f) continue;
            b.append(c);
        }
        String s = b.toString().trim();
        // Apelido nao e lugar de e-mail/identificador.
        if (s.isEmpty() || s.contains("@")) return "Pessoa";
        return s;
    }

    /**
     * Loopback em memoria: varias instancias no mesmo
     * processo dividem um registro de salas, entao um
     * host e um guest de teste conversam de verdade
     * (entrega sincrona e deterministica, sem rede,
     * sem thread, sem relogio proprio: sentAtMs vem do
     * pacote de quem envia).
     *
     * Limites honestos: nao sai do processo (outro
     * aparelho nao entra), nao expira sala sozinho
     * (WatchPartyCore.isRoomExpired e da camada de
     * producao/UI) e o teto de participantes espelha
     * WatchPartyCore.MAX_PARTICIPANTS, o mesmo de
     * WatchPartyCore.Session.canAddParticipant.
     */
    final class Loopback implements WatchPartyTransport {
        static final int MAX_PARTICIPANTS =
            WatchPartyCore.MAX_PARTICIPANTS;
        // Largada combinada quando todos ficam prontos:
        // tempo pros dois aparelhos receberem o snapshot e
        // darem play no mesmo instante.
        static final long START_DELAY_MS = 1200;

        private static final class Room {
            final String code;
            final long createdAtMs;
            WatchPartyCore.Descriptor descriptor;
            StatePacket lastState;
            final List<Loopback> members =
                new ArrayList<Loopback>();
            // Gate: so ativa quando alguem manda ready/
            // capabilities (cliente novo). Sem isso, o
            // Loopback antigo entrega playing como veio
            // (harness/testes de compatibilidade).
            boolean gateActive = false;
            boolean mediaClosed = false;
            long mediaGeneration = 1;
            long revision = 0;
            long startAtMs = 0;
            String sourceCap = "";
            final java.util.Set<String> failedCaps =
                new java.util.LinkedHashSet<String>();
            Room(String code, long createdAtMs) {
                this.code = code;
                this.createdAtMs = createdAtMs;
            }
        }

        // Registro compartilhado do processo. Chave e so
        // o codigo da sala; nada de conta/perfil aqui.
        private static final Map<String, Room> ROOMS =
            new LinkedHashMap<String, Room>();

        private Listener listener;
        private Room room;
        private String nickname = "Pessoa";
        private boolean host;
        // Estado de gate DESTE participante.
        private boolean myReady = false;
        private String myReadyKey = "";
        private List<String> myCaps =
            Collections.emptyList();
        private boolean myCapsKnown = false;

        public void setListener(Listener listener) {
            this.listener = listener;
        }

        public void createRoom(
                WatchPartyCore.Descriptor descriptor,
                String nickname) {
            Listener l = listener;
            if (descriptor == null) {
                if (l != null) l.onError("invalid_descriptor");
                return;
            }
            leaveLocked();
            Room r;
            synchronized (ROOMS) {
                String code = null;
                for (int i = 0; i < 16 && code == null; i++) {
                    String candidate = WatchPartyCore
                        .normalizeCode(
                            WatchPartyCore.generateCode());
                    if (WatchPartyCore.isValidCode(candidate)
                            && !ROOMS.containsKey(candidate))
                        code = candidate;
                }
                if (code == null) {
                    if (l != null) l.onError("transport_error");
                    return;
                }
                r = new Room(code,
                    System.currentTimeMillis());
                r.descriptor = descriptor;
                ROOMS.put(code, r);
                room = r;
                host = true;
                this.nickname = sanitizeNickname(nickname);
                myReady = false;
                myReadyKey = "";
                myCaps = Collections.emptyList();
                myCapsKnown = false;
                r.members.add(this);
            }
            if (l != null) {
                l.onRoom(r.code, true);
                l.onParticipants(participantsOf(r));
            }
        }

        public void joinRoom(String code, String nickname) {
            Listener l = listener;
            String normalized =
                WatchPartyCore.normalizeCode(code);
            if (!WatchPartyCore.isValidCode(normalized)) {
                if (l != null) l.onError("invalid_code");
                return;
            }
            leaveLocked();
            Room r;
            StatePacket snapshot;
            synchronized (ROOMS) {
                r = ROOMS.get(normalized);
                if (r == null) {
                    if (l != null) l.onError("room_not_found");
                    return;
                }
                if (r.members.size() >= MAX_PARTICIPANTS) {
                    if (l != null) l.onError("room_full");
                    return;
                }
                room = r;
                host = false;
                this.nickname = sanitizeNickname(nickname);
                myReady = false;
                myReadyKey = "";
                myCaps = Collections.emptyList();
                myCapsKnown = false;
                r.members.add(this);
                // Entrada nova derruba a largada agendada:
                // quem entrou ainda nao carregou.
                recomputeGateLocked(r);
                snapshot = r.lastState == null
                    && !r.mediaClosed ? null
                    : snapshotLocked(r, r.mediaClosed
                        ? "closeMedia" : "join", false);
            }
            if (l != null) {
                l.onRoom(r.code, false);
                l.onParticipants(participantsOf(r));
                // Quem entra ja recebe o ultimo estado do
                // anfitriao (conteudo/posicao/gate), sem
                // esperar o proximo heartbeat. Midia fechada
                // tambem chega: aguardando o anfitriao.
                if (snapshot != null) l.onState(snapshot);
            }
            broadcastParticipants(r, this);
            // Os outros precisam saber que o gate voltou a
            // esperar (readyCount caiu com a entrada).
            synchronized (ROOMS) {
                if (r.gateActive && r.lastState != null)
                    broadcastSnapshotLocked(r, "join", this);
            }
        }

        public void leave() { leaveLocked(); }

        // Sai sem disparar onClosed pra quem saiu (sair
        // foi escolha dele); os outros sao avisados.
        private void leaveLocked() {
            Room r;
            boolean wasHost;
            synchronized (ROOMS) {
                r = room;
                if (r == null) return;
                wasHost = host;
                room = null;
                host = false;
                myReady = false;
                myReadyKey = "";
                r.members.remove(this);
                if (wasHost) ROOMS.remove(r.code);
                else recomputeGateLocked(r);
            }
            if (wasHost) {
                List<Loopback> rest;
                synchronized (ROOMS) {
                    rest = new ArrayList<Loopback>(r.members);
                    r.members.clear();
                    for (Loopback m : rest) {
                        m.room = null;
                        m.host = false;
                    }
                }
                for (Loopback m : rest)
                    if (m.listener != null)
                        m.listener.onClosed("host_left");
            } else {
                broadcastParticipants(r, null);
                synchronized (ROOMS) {
                    if (r.gateActive && r.lastState != null)
                        broadcastSnapshotLocked(r, "leave",
                            null);
                }
            }
        }

        public void sendState(StatePacket packet) {
            if (packet == null) return;
            Room r;
            boolean fromHost;
            synchronized (ROOMS) {
                r = room;
                if (r == null) return;
                fromHost = host;
                if (!fromHost) {
                    // Pedido de convidado: entrega como veio
                    // (fromHost=false), quem decide e o
                    // anfitriao na UI.
                    StatePacket delivered =
                        packet.withFromHost(false);
                    for (Loopback m : new ArrayList<Loopback>(
                            r.members)) {
                        if (m == this || m.listener == null)
                            continue;
                        m.listener.onState(delivered);
                    }
                    return;
                }
                String prevKey = WatchPartyCore
                    .descriptorKey(r.descriptor);
                if (packet.descriptor != null) {
                    String newKey = WatchPartyCore
                        .descriptorKey(packet.descriptor);
                    if (r.mediaClosed
                            || !newKey.equals(prevKey)) {
                        // Troca/reabertura de midia: gate
                        // recomeca, falhas da midia velha
                        // nao valem pra nova.
                        r.mediaGeneration++;
                        r.failedCaps.clear();
                        r.startAtMs = 0;
                        for (Loopback m : r.members) {
                            m.myReady = false;
                            m.myReadyKey = "";
                        }
                    }
                    r.descriptor = packet.descriptor;
                    r.mediaClosed = false;
                }
                if (WatchPartyCore.isCap(packet.sourceCap))
                    r.sourceCap = packet.sourceCap;
                else if (packet.capsKnown)
                    r.sourceCap = "";
                r.lastState = packet;
                recomputeGateLocked(r);
                if (r.gateActive) {
                    // Com gate, o anfitriao tambem recebe o
                    // snapshot (waitingReady/startAt): e ele
                    // que segura a largada dos dois lados.
                    broadcastSnapshotLocked(r,
                        packet.action.isEmpty()
                            ? "sync" : packet.action, null);
                } else {
                    StatePacket delivered =
                        packet.withFromHost(true);
                    for (Loopback m : new ArrayList<Loopback>(
                            r.members)) {
                        if (m == this || m.listener == null)
                            continue;
                        m.listener.onState(delivered);
                    }
                }
            }
        }

        public void sendReady(boolean ready,
                String mediaKey) {
            Room r;
            synchronized (ROOMS) {
                r = room;
                if (r == null) return;
                String key = mediaKey == null ? ""
                    : mediaKey.trim();
                String current = r.mediaClosed ? ""
                    : WatchPartyCore.descriptorKey(
                        r.descriptor);
                // Ready de outra midia nao conta: troca de
                // filme invalida o ready velho na hora.
                boolean eff = ready && !current.isEmpty()
                    && current.equals(key);
                boolean changed = eff != myReady
                    || !key.equals(myReadyKey)
                    || !r.gateActive;
                myReady = eff;
                myReadyKey = key;
                r.gateActive = true;
                recomputeGateLocked(r);
                if (!changed || r.lastState == null) return;
                broadcastParticipantsLocked(r, null);
                broadcastSnapshotLocked(r, "ready", null);
            }
        }

        public void sendCapabilities(List<String> caps) {
            Room r;
            synchronized (ROOMS) {
                r = room;
                if (r == null) return;
                List<String> clean =
                    WatchPartyCore.sanitizeCaps(caps);
                boolean changed = !myCapsKnown
                    || !clean.equals(myCaps)
                    || !r.gateActive;
                myCaps = clean;
                myCapsKnown = true;
                r.gateActive = true;
                if (!changed) return;
                broadcastParticipantsLocked(r, null);
                if (r.lastState != null)
                    broadcastSnapshotLocked(r,
                        "capabilities", null);
            }
        }

        public void sendSourceFailed(String cap,
                String mediaKey) {
            if (!WatchPartyCore.isCap(cap)) return;
            Room r;
            synchronized (ROOMS) {
                r = room;
                if (r == null || r.mediaClosed) return;
                String current = WatchPartyCore
                    .descriptorKey(r.descriptor);
                String key = mediaKey == null ? ""
                    : mediaKey.trim();
                if (!key.isEmpty()
                        && !key.equals(current)) return;
                r.gateActive = true;
                r.failedCaps.add(cap);
                // Quem falhou nao esta ready ate carregar
                // a proxima fonte; o gate segura os dois.
                myReady = false;
                recomputeGateLocked(r);
                broadcastParticipantsLocked(r, null);
                if (r.lastState != null)
                    broadcastSnapshotLocked(r,
                        "sourceFailed", null);
            }
        }

        public void sendCloseMedia() {
            Room r;
            synchronized (ROOMS) {
                r = room;
                if (r == null || !host || r.mediaClosed)
                    return;
                r.mediaClosed = true;
                r.descriptor = null;
                r.mediaGeneration++;
                r.failedCaps.clear();
                r.startAtMs = 0;
                r.sourceCap = "";
                for (Loopback m : r.members) {
                    m.myReady = false;
                    m.myReadyKey = "";
                }
                broadcastParticipantsLocked(r, null);
                broadcastSnapshotLocked(r, "closeMedia",
                    null);
            }
        }

        // Agenda/cancela a largada conforme intencao +
        // ready de todos. Chamado com ROOMS travado.
        private static void recomputeGateLocked(Room r) {
            boolean intent = !r.mediaClosed
                && r.lastState != null && r.lastState.playing;
            int partN = r.members.size();
            int readyN = readyCountLocked(r);
            boolean allReady = partN > 0 && readyN >= partN;
            if (r.gateActive && intent && partN > 1
                    && allReady) {
                if (r.startAtMs == 0)
                    r.startAtMs = System.currentTimeMillis()
                        + START_DELAY_MS;
            } else if (!intent || !allReady) {
                r.startAtMs = 0;
            }
        }

        private static int readyCountLocked(Room r) {
            if (r.mediaClosed) return 0;
            String current = WatchPartyCore
                .descriptorKey(r.descriptor);
            if (current.isEmpty()) return 0;
            int n = 0;
            for (Loopback m : r.members)
                if (m.myReady
                        && current.equals(m.myReadyKey))
                    n++;
            return n;
        }

        private static List<String> commonCapsLocked(
                Room r) {
            List<List<String>> per =
                new ArrayList<List<String>>();
            for (Loopback m : r.members) {
                if (!m.myCapsKnown)
                    return Collections.emptyList();
                per.add(m.myCaps);
            }
            return WatchPartyCore.commonCaps(per);
        }

        // Snapshot autoritativo da sala (gate calculado
        // aqui, igual ao servidor). bump=false no snapshot
        // de entrada (revision atual, sem consumir nova).
        private static StatePacket snapshotLocked(Room r,
                String action, boolean bump) {
            if (bump) r.revision++;
            if (r.revision < 1) r.revision = 1;
            StatePacket base = r.lastState;
            long now = System.currentTimeMillis();
            int partN = r.members.size();
            int readyN = readyCountLocked(r);
            boolean allReady = partN > 0 && readyN >= partN;
            boolean intent = !r.mediaClosed && base != null
                && base.playing;
            boolean waiting = r.gateActive && intent
                && partN > 1 && !allReady;
            boolean effPlaying = intent && !waiting
                && (r.startAtMs == 0 || now >= r.startAtMs
                    || partN <= 1 || !r.gateActive);
            String hostNick = "Pessoa";
            for (Loopback m : r.members)
                if (m.host) hostNick = m.nickname;
            WatchPartyCore.Descriptor desc = r.mediaClosed
                ? null : r.descriptor;
            long pos = base == null ? 0 : base.positionMs;
            long sent = base == null ? now : base.sentAtMs;
            // Segurado/largada futura: posicao e a do
            // comeco combinado, sem projetar pra frente.
            if (waiting || (intent && r.startAtMs > now))
                sent = now;
            return new StatePacket(desc, pos, effPlaying,
                r.revision,
                base == null ? 1
                    : Math.max(1, base.generation),
                sent, hostNick, true,
                base != null && base.guestPauseAllowed,
                intent, waiting, allReady, readyN, partN,
                r.startAtMs, r.mediaGeneration,
                action == null ? "" : action,
                commonCapsLocked(r),
                new ArrayList<String>(r.failedCaps),
                r.sourceCap, r.gateActive);
        }

        // Entrega snapshot pra todos (excepto except).
        // Chamado com ROOMS travado; listener da UI posta
        // pra thread dela, igual ao resto do Loopback.
        private static void broadcastSnapshotLocked(Room r,
                String action, Loopback except) {
            StatePacket snap = snapshotLocked(r, action,
                true);
            for (Loopback m : new ArrayList<Loopback>(
                    r.members)) {
                if (m == except || m.listener == null)
                    continue;
                m.listener.onState(snap);
            }
        }

        public void sendChat(String text) {
            String clean = WatchPartyCore.sanitizeChat(text);
            if (clean == null || clean.trim().isEmpty()) return;
            Room r;
            List<Loopback> targets;
            ChatMessage msg;
            synchronized (ROOMS) {
                r = room;
                if (r == null) return;
                targets = new ArrayList<Loopback>(r.members);
                msg = new ChatMessage(nickname, clean,
                    System.currentTimeMillis(), host);
            }
            for (Loopback m : targets) {
                if (m == this || m.listener == null) continue;
                m.listener.onChat(msg);
            }
        }

        private static List<Participant> participantsOf(
                Room r) {
            List<Participant> out =
                new ArrayList<Participant>();
            synchronized (ROOMS) {
                String current = r.mediaClosed ? ""
                    : WatchPartyCore.descriptorKey(
                        r.descriptor);
                for (Loopback m : r.members) {
                    boolean ready = m.myReady
                        && !current.isEmpty()
                        && current.equals(m.myReadyKey);
                    out.add(new Participant(m.nickname,
                        m.host, ready,
                        r.gateActive && !ready
                            && !current.isEmpty(),
                        m.myCaps, m.myCapsKnown));
                }
            }
            return Collections.unmodifiableList(out);
        }

        private static void broadcastParticipants(Room r,
                Loopback except) {
            List<Participant> list = participantsOf(r);
            List<Loopback> targets;
            synchronized (ROOMS) {
                targets = new ArrayList<Loopback>(r.members);
            }
            for (Loopback m : targets) {
                if (m == except || m.listener == null) continue;
                m.listener.onParticipants(list);
            }
        }

        // Variante com ROOMS ja travado (gate): monta e
        // entrega sem destravar no meio do snapshot.
        private static void broadcastParticipantsLocked(
                Room r, Loopback except) {
            List<Participant> list = participantsOf(r);
            for (Loopback m : new ArrayList<Loopback>(
                    r.members)) {
                if (m == except || m.listener == null)
                    continue;
                m.listener.onParticipants(list);
            }
        }

        // So pra teste/diagnostico local: codigo atual
        // ou "" fora de sala. Nao registra em log.
        String currentCode() {
            synchronized (ROOMS) {
                return room == null ? "" : room.code;
            }
        }
        boolean isHost() { return host; }

    }
}
