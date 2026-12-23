package com.lilgoat.jammifytv;

import java.util.ArrayList;
import java.util.List;

/**
 * Logica pura dos blocos Android (celular fraco, fila na TV,
 * Cast pra TV e exclusao de conta), sem Android: roda em
 * harness javac comum. A tela/servico/HubFeatures so aplicam.
 *
 * Invariantes que este nucleo nao quebra:
 * - Connect continua o schema v2 do ConnectCore (documento
 *   music_now, campos now/queue). Cast de video viaja como
 *   comando novo "castVideo" DENTRO de sessions[perfil].command
 *   (mesmo documento/campos); quem nao conhece o tipo confirma
 *   sem aplicar, como ja acontece com tipo desconhecido.
 * - E2E continua com escrita desligada (WRITE_V3_ENABLED
 *   false no E2eCore): nada aqui liga escrita cifrada.
 * - Isolamento conta/perfil/convidado e infantil/PIN sao
 *   conferidos por quem chama; aqui so a regra de decisao.
 */
final class AndroidBlocksCore {
    private AndroidBlocksCore() {}

    // ---------- rede: backoff sem matar servico/tela ----------

    /** Espera da proxima tentativa: dobra ate o teto, com
     *  respiro deterministico (sem rajada sincronizada).
     *  attempt comeca em 0. Nunca zero/negativo. */
    static long backoffMs(int attempt, long baseMs, long capMs) {
        long base = Math.max(250, baseMs);
        long cap = Math.max(base, capMs);
        int a = Math.max(0, Math.min(10, attempt));
        long wait = base << a;
        if (wait <= 0 || wait > cap) wait = cap;
        // Respiro de ate 25% derivado da tentativa (estavel,
        // sem Random: harness e aparelho concordam).
        long jitter = (wait / 4) * ((a * 37L + 11) % 5) / 4;
        return Math.min(cap + cap / 4, wait + jitter);
    }

    /** Falha de rede/poll: tenta de novo com backoff ate o
     *  teto de tentativas; depois espera o ciclo normal
     *  (nunca derruba servico nem Activity). */
    static boolean shouldRetry(int attempt, int maxAttempts) {
        return attempt >= 0 && attempt < Math.max(0, maxAttempts);
    }

    // ---------- memoria / segundo plano so com musica ----------

    static final int PRESSURE_NONE = 0;
    static final int PRESSURE_MODERATE = 1;
    static final int PRESSURE_HIGH = 2;

    /** Nivel de trim do Android -> pressao interna.
     *  Valores de ComponentCallbacks2 (literais pra nao
     *  depender do android.jar no harness):
     *  RUNNING_MODERATE=5, RUNNING_LOW=10, RUNNING_CRITICAL=15,
     *  UI_HIDDEN=20, BACKGROUND=40, MODERATE=60, COMPLETE=80. */
    static int pressureFromTrim(int level) {
        if (level >= 60) return PRESSURE_HIGH;
        if (level >= 15) return PRESSURE_MODERATE;
        if (level >= 5) return PRESSURE_MODERATE;
        return PRESSURE_NONE;
    }

    /** So musica em segundo plano: libera WebView/decoder de
     *  video/thumbs/listeners nao essenciais. Filme, TV, radio
     *  ou videoclipe em segundo plano NAO entram (PiP/surface
     *  sao deles). Pausado tambem nao: nada tocando, o sistema
     *  ja pode recolher o processo sem protecao de servico.
     *  eligibleDevice = celular normal ou edicao Segura
     *  (quem chama decide; TV normal fica como sempre foi). */
    static boolean bgMusicOnly(boolean eligibleDevice,
            boolean resumed, String nowKind, boolean wantPlay,
            boolean clipActive, boolean pipActive) {
        return eligibleDevice && !resumed
            && "music".equals(nowKind) && wantPlay
            && !clipActive && !pipActive;
    }

    /** Quantas proximas pre-carregar (lookahead). Pressao de
     *  memoria ou economia de bateria cortam antes da rede:
     *  no Galaxy A17 e melhor a atual inteira do que tres
     *  comecos disputando RAM/CPU com o servico. */
    static int lookaheadCount(boolean metered, boolean weakNet,
            int pressure, boolean powerSave, boolean bgMusic) {
        if (pressure >= PRESSURE_HIGH) return 0;
        if (powerSave) return bgMusic ? 1 : 0;
        if (pressure >= PRESSURE_MODERATE) return 1;
        // Segundo plano so com musica: so a proxima. Tres
        // pre-cargas disputando rede/RAM com o servico era
        // justamente o que derrubava o celular fraco.
        if (bgMusic) return 1;
        if (weakNet) return 1;
        return metered ? 1 : 3;
    }

    /** Pre-carga de videoclipe e so visual: em segundo plano
     *  so com musica, pressao ou economia, adia inteira. */
    static boolean clipPreloadMayRun(int pressure,
            boolean powerSave, boolean bgMusic) {
        return pressure < PRESSURE_MODERATE && !powerSave
            && !bgMusic;
    }

    /** Lado maximo da capa da notificacao/sessao. Compacta de
     *  proposito: a notificacao nao precisa de 512px e cada
     *  bitmap grande em segundo plano ajuda o sistema a
     *  matar o processo no celular fraco. */
    static int notificationArtPx(int pressure) {
        if (pressure >= PRESSURE_HIGH) return 192;
        if (pressure >= PRESSURE_MODERATE) return 256;
        return 320;
    }

    /** Teto de bytes da capa baixada pra notificacao. */
    static int notificationArtMaxBytes(int pressure) {
        return pressure >= PRESSURE_MODERATE
            ? 1024 * 1024 : 2 * 1024 * 1024;
    }

    /** Posicao extrapolada da sessao (MediaSession/notificacao):
     *  tocando anda com o relogio, pausado/buffering congela,
     *  nunca passa da duracao nem volta abaixo de zero. */
    static long extrapolatedPos(long posMs, long posAtElapsed,
            long nowElapsed, long durMs, boolean playing,
            boolean buffering) {
        long p = Math.max(0, posMs);
        if (playing && !buffering && posAtElapsed > 0
                && nowElapsed > posAtElapsed)
            p += nowElapsed - posAtElapsed;
        if (durMs > 0) p = Math.min(p, durMs);
        return Math.max(0, p);
    }

    // ---------- fila na TV: rebind sem pular/reabrir ----------

    static final int QUEUE_UI_NONE = 0;
    static final int QUEUE_UI_REBIND = 1;

    /** Fila remota mudou (PC/celular mexeu) com a MESMA faixa
     *  atual: so redesenha lista + capa/titulo "a seguir",
     *  sem pular faixa nem reabrir player. Geracao velha
     *  (snapshot atrasado) nao redesenha por cima da nova;
     *  assinatura igual nao redesenha (poll repetido). */
    static int queueUiDecision(String shownSig, String remoteSig,
            boolean generationNewerOrEqual, boolean sameSong) {
        if (!sameSong) return QUEUE_UI_NONE;
        if (!generationNewerOrEqual) return QUEUE_UI_NONE;
        String shown = shownSig == null ? "" : shownSig;
        String remote = remoteSig == null ? "" : remoteSig;
        if (remote.isEmpty() || remote.equals(shown))
            return QUEUE_UI_NONE;
        return QUEUE_UI_REBIND;
    }

    // ---------- Cast / Transmitir pra TV ----------

    static final String CAST_TYPE = "castVideo";
    static final long CAST_TIMEOUT_MS = 20000;

    /** Alvo valido de Cast: TV/projetor (tv ou androidtv
     *  Segura) online, mesmo perfil, nao sou eu. Celular e PC
     *  nao entram nesta lista (o botao e "pra TV"); presenca
     *  velha nao aparece como se estivesse ligada. */
    static boolean castTargetOk(String platform, String deviceId,
            String myDeviceId, String deviceProfile,
            String myProfile, long lastSeen, long now) {
        if (deviceId == null || deviceId.isEmpty()) return false;
        if (deviceId.equals(myDeviceId)) return false;
        if (myProfile == null || myProfile.isEmpty()
                || !myProfile.equals(deviceProfile)) return false;
        if (!"tv".equals(platform)
                && !"androidtv".equals(platform)) return false;
        return now - lastSeen <= ConnectCore.ONLINE_MS;
    }

    /** Conteudo que pode ir pra TV sem URL assinada/token no
     *  payload: so identidade do titulo (id/tipo/temporada/
     *  episodio/posicao); a TV resolve a fonte dela, com as
     *  fontes/addons do perfil dela. Musica com clipe vai
     *  pela transferencia Connect existente, nao por aqui. */
    static boolean castKindOk(String kind) {
        return "movie".equals(kind) || "series".equals(kind)
            || "archive".equals(kind);
    }

    /** URL com cara de assinada (capa/backdrop de CDN com
     *  token na query nao atravessa no Cast; quem envia
     *  troca por vazio e a TV resolve pelo titulo). */
    static boolean signedUrlLike(String url) {
        if (url == null) return false;
        String u = url.toLowerCase(java.util.Locale.ROOT);
        String[] marks = {"token=", "signature=", "sig=",
            "expires=", "x-amz-", "x-goog-signature",
            "policy=", "auth=", "access_token"};
        for (String m : marks) if (u.contains(m)) return true;
        return false;
    }

    /** Payload de Cast limpo: nenhum campo de URL/token/
     *  cabecalho atravessa, mesmo se quem monta errar; capa
     *  assinada tambem nao (valor, nao so o nome do campo). */
    static boolean castPayloadClean(
            java.util.Map<String, Object> payload) {
        if (payload == null) return false;
        String[] banned = {"url", "stream", "token", "headers",
            "authorization", "cookie", "password", "dek"};
        for (String k : banned) {
            for (String key : payload.keySet())
                if (key != null
                        && key.toLowerCase(java.util.Locale.ROOT)
                            .contains(k))
                    return false;
        }
        java.util.Map<String, Object> item =
            ConnectCore.asMap(payload.get("item"));
        if (item == null) return false;
        for (String k : banned) {
            for (String key : item.keySet())
                if (key != null
                        && key.toLowerCase(java.util.Locale.ROOT)
                            .contains(k))
                    return false;
        }
        if (signedUrlLike(ConnectCore.asStr(item.get("image")))
                || signedUrlLike(
                    ConnectCore.asStr(item.get("backdrop"))))
            return false;
        return castKindOk(ConnectCore.asStr(item.get("kind2")))
            && !ConnectCore.asStr(item.get("id")).isEmpty();
    }

    static final int CAST_WAITING = 0;
    static final int CAST_CONFIRMED = 1;
    static final int CAST_TIMEOUT = 2;
    static final int CAST_REFUSED = 3;

    /** Confirmacao do Cast: ack do alvo (lastCommandId igual
     *  ao comando) confirma; ack com recusa no payload da
     *  sessao nao existe no schema, entao recusa explicita
     *  vem como comando expirado/devolvido -- aqui so
     *  confirmado x esperando x timeout honesto. */
    static int castState(String commandId, String ackedId,
            long sentAt, long now, long timeoutMs) {
        if (commandId != null && !commandId.isEmpty()
                && commandId.equals(ackedId))
            return CAST_CONFIRMED;
        if (now - sentAt >= Math.max(1000, timeoutMs))
            return CAST_TIMEOUT;
        return CAST_WAITING;
    }

    // ---------- exclusao de conta ----------

    static final int REAUTH_PASSWORD = 0;
    static final int REAUTH_GOOGLE = 1;
    static final int REAUTH_SESSION = 2;

    /** Como reconfirmar identidade antes de apagar, pelo
     *  provedor da sessao. Google nao tem senha pra digitar:
     *  a confirmacao explicita + sessao recente valem, e se
     *  o servidor exigir login recente o erro aparece honesto
     *  (nada e apagado pela metade em silencio). */
    static int reauthKind(String provider) {
        if ("google.com".equals(provider)) return REAUTH_GOOGLE;
        if ("password".equals(provider)) return REAUTH_PASSWORD;
        return REAUTH_SESSION;
    }

    /** Documentos da conta na nuvem, na ordem de apagar:
     *  primeiro o que sincroniza (pacote + chunks), depois
     *  musica/Connect, por ultimo os embrulhos E2E. So paths
     *  do proprio uid; chunks tem teto (meta adulterada nao
     *  vira varredura infinita). Apagar documento que nao
     *  existe conta como apagado (404 = ja nao esta la). */
    static List<String> accountCloudPaths(String uid,
            long chunks) {
        List<String> out = new ArrayList<>();
        if (uid == null || uid.isEmpty()) return out;
        String base = "users/" + uid;
        long n = Math.max(0, Math.min(chunks,
            E2eCore.MAX_CHUNKS));
        for (long i = 0; i < n; i++)
            out.add(base + "/chunks/" + i);
        out.add(base + "/state/lilhub");
        out.add(base + "/state/music_now");
        out.add(base + "/security/e2e_keys");
        return out;
    }

    static final int DELETE_OK = 0;
    static final int DELETE_REFUSED = 1;
    static final int DELETE_PARTIAL = 2;
    static final int DELETE_FAILED = 3;

    /** Resultado honesto da exclusao na nuvem a partir dos
     *  codigos HTTP de cada DELETE (200/204/404 = apagado;
     *  401/403 = regra/servidor recusou). A conta de login
     *  (Identity Toolkit) so apaga depois da nuvem: apagar o
     *  login antes deixaria documento orfao sem dono pra
     *  limpar. */
    static int deleteCloudResult(List<Integer> codes) {
        if (codes == null || codes.isEmpty())
            return DELETE_FAILED;
        int ok = 0, refused = 0;
        for (Integer c : codes) {
            int code = c == null ? 0 : c.intValue();
            if (code == 200 || code == 204 || code == 404) ok++;
            else if (code == 401 || code == 403) refused++;
        }
        if (ok == codes.size()) return DELETE_OK;
        if (ok == 0 && refused > 0) return DELETE_REFUSED;
        if (ok > 0) return DELETE_PARTIAL;
        return DELETE_FAILED;
    }

    /** A conta de login so pode apagar com a nuvem limpa ou
     *  recusada por regra publicada ausente? Nao: recusada
     *  tambem nao, senao o dado fica na nuvem sem login pra
     *  apagar depois. So com tudo apagado. */
    static boolean mayDeleteLogin(int cloudResult) {
        return cloudResult == DELETE_OK;
    }

    /** Texto curto de privacidade (Ajustes > Conta). Sem
     *  prometer o que nao existe: escrita cifrada E2E esta
     *  desligada, entao a nuvem atual nao e cifrada de ponta
     *  a ponta; o que e local fica local. */
    static String privacyNotice(boolean e2eWriteEnabled) {
        return "Neste aparelho: perfis, PIN infantil, "
            + "downloads e a chave da nuvem. Na conta: perfis, "
            + "curtidas, playlists, onde parou, addons e "
            + "música sincronizada. "
            + (e2eWriteEnabled
                ? "A nuvem protegida cifra com chave que só "
                    + "seus aparelhos abrem."
                : "A escrita cifrada ainda está desligada: a "
                    + "conta não é cifrada de ponta a ponta.")
            + " Apagar remove nuvem e este aparelho; outros "
            + "aparelhos só limpam ao abrir sem a conta.";
    }
}
