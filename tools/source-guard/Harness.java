package com.lilgoat.jammifytv;

/** Harness da estabilidade da fonte que ja tocou
 *  (PlayerGuardCore.SourceGuard, sem Android): fonte que
 *  nunca tocou mantem failover rapido; fonte tocada retenta
 *  a mesma em erro transitorio/stall com teto, watchdog
 *  tolerante com buffer avancando, e so depois failover.
 *  Rodar com javac junto de PlayerGuardCore.java para /tmp
 *  (sem build/APK). */
public class Harness {
    static int n = 0;
    static void ok(boolean cond, String msg) {
        n++;
        if (!cond) throw new AssertionError(msg);
    }
    // Toca de verdade: avanco compativel com o relogio.
    static void play(PlayerGuardCore.SourceGuard g,
            long t0, long pos0, int secs) {
        for (int i = 0; i <= secs; i++)
            g.onPlayingTick(t0 + i * 1000L, pos0 + i * 1000L);
    }
    public static void main(String[] args) {
        long t = 1000000L;
        // Fonte que nunca tocou: failover rapido de sempre.
        PlayerGuardCore.SourceGuard g =
            new PlayerGuardCore.SourceGuard();
        ok(!g.played(), "nasce sem tocar");
        ok(g.onError(true) == PlayerGuardCore.FAILOVER,
            "erro sem tocar: failover");
        ok(!g.consumeStallRetry(), "stall sem tocar: sem retry");
        ok(g.onBufferingTick(t, t, 0, 25000)
            == PlayerGuardCore.FAILOVER,
            "buffering sem tocar: regra antiga");
        // Seek nao vira "ja tocou": salto de posicao ignorado.
        g.onPlayingTick(t, 0);
        g.onPlayingTick(t + 1000, 3600000);
        ok(!g.played(), "seek nao conta como avanco");
        // Avanco real de 3s: ja tocou.
        play(g, t + 2000, 3600000, 3);
        ok(g.played(), "avancou 3s: tocou");
        // Erro fatal nao consome tentativa nem retenta.
        ok(g.onError(false) == PlayerGuardCore.FAILOVER,
            "fatal: failover");
        ok(g.errorRetries() == 0, "fatal nao consome");
        // Transitorio: 3 tentativas na mesma fonte, backoff.
        ok(g.onError(true) == PlayerGuardCore.RETRY, "erro 1 retry");
        ok(g.errorRetryDelayMs() == 1500, "backoff 1");
        ok(g.onError(true) == PlayerGuardCore.RETRY, "erro 2 retry");
        ok(g.errorRetryDelayMs() == 3000, "backoff 2");
        ok(g.onError(true) == PlayerGuardCore.RETRY, "erro 3 retry");
        ok(g.errorRetryDelayMs() == 6000, "backoff 3");
        ok(g.onError(true) == PlayerGuardCore.FAILOVER,
            "erro 4: teto, failover");
        // Recuperou e tocou 30s saudavel: orcamento zera.
        play(g, t + 10000, 3610000, 31);
        ok(g.errorRetries() == 0, "saudavel zera erro");
        ok(g.onError(true) == PlayerGuardCore.RETRY,
            "hiccup novo retenta de novo");
        // Stall sem progresso de buffer: nao cai nos 12s
        // antigos; qualidade (adaptativa) aos 18s, retry da
        // mesma fonte aos 25s, limite maior na 2a, depois
        // failover. Sem loop.
        PlayerGuardCore.SourceGuard s =
            new PlayerGuardCore.SourceGuard();
        play(s, t, 60000, 5);
        ok(s.played(), "stall: tocou antes");
        long b0 = t + 10000;
        int d = PlayerGuardCore.WAIT;
        for (int i = 0; i <= 12; i++)
            d = s.onBufferingTick(b0 + i * 1000L, b0, 70000,
                25000);
        ok(d == PlayerGuardCore.WAIT, "12s stall: segura");
        for (int i = 13; i <= 19; i++)
            d = s.onBufferingTick(b0 + i * 1000L, b0, 70000,
                25000);
        ok(d == PlayerGuardCore.QUALITY,
            "19s sem progresso: so degrau adaptativo");
        for (int i = 20; i <= 26
                && d != PlayerGuardCore.RETRY; i++)
            d = s.onBufferingTick(b0 + i * 1000L, b0, 70000,
                25000);
        ok(d == PlayerGuardCore.RETRY, "25s+: mesma fonte");
        ok(s.stallRetries() == 1, "stall retry 1");
        long b1 = b0 + 30000;
        for (int i = 0; i <= 30; i++)
            d = s.onBufferingTick(b1 + i * 1000L, b1, 70000,
                25000);
        ok(d != PlayerGuardCore.RETRY
            && d != PlayerGuardCore.FAILOVER,
            "2o stall espera mais (35s)");
        for (int i = 31; i <= 36
                && d != PlayerGuardCore.RETRY; i++)
            d = s.onBufferingTick(b1 + i * 1000L, b1, 70000,
                25000);
        ok(d == PlayerGuardCore.RETRY, "2o stall: mesma fonte");
        long b2 = b1 + 40000;
        for (int i = 0; i <= 50; i++)
            d = s.onBufferingTick(b2 + i * 1000L, b2, 70000,
                25000);
        ok(d == PlayerGuardCore.FAILOVER,
            "stall esgotado: failover, sem loop");
        // Buffer avancando (espelho lento mas vivo): segura
        // muito alem dos 12s antigos, ate o teto do
        // incidente, ai retenta a mesma fonte.
        PlayerGuardCore.SourceGuard p =
            new PlayerGuardCore.SourceGuard();
        play(p, t, 60000, 5);
        long p0 = t + 10000;
        d = PlayerGuardCore.WAIT;
        for (int i = 0; i <= 30; i++)
            d = p.onBufferingTick(p0 + i * 1000L, p0,
                70000 + i * 2000L, 25000);
        ok(d == PlayerGuardCore.QUALITY,
            "buffer avancando 30s: nao abandona");
        ok(p.stallRetries() == 0, "progresso nao consome");
        for (int i = 31; i <= 61
                && d != PlayerGuardCore.RETRY; i++)
            d = p.onBufferingTick(p0 + i * 1000L, p0,
                70000 + i * 2000L, 25000);
        ok(d == PlayerGuardCore.RETRY,
            "teto do incidente: mesma fonte");
        // Pausa/background entre ticks nao consome a
        // tolerancia (gap desloca o relogio).
        PlayerGuardCore.SourceGuard q =
            new PlayerGuardCore.SourceGuard();
        play(q, t, 60000, 5);
        long q0 = t + 10000;
        q.onBufferingTick(q0, q0, 70000, 25000);
        d = q.onBufferingTick(q0 + 120000, q0, 70000, 25000);
        ok(d == PlayerGuardCore.WAIT,
            "gap de background nao derruba");
        // Fonte nova zera tudo: espelho morto cai rapido.
        q.onNewSource();
        ok(!q.played() && q.errorRetries() == 0
            && q.stallRetries() == 0, "fonte nova zera");
        ok(q.onError(true) == PlayerGuardCore.FAILOVER,
            "fonte nova sem tocar: failover rapido");
        // Sequencia de retentativa e monotonica.
        int seq1 = q.nextRetrySeq();
        ok(q.nextRetrySeq() == seq1 + 1, "seq monotonica");
        System.out.println("source-guard OK " + n + " casos");
    }
}
