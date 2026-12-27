package com.lilgoat.jammifytv;

/** Harness do watchdog do volume interno da musica
 *  (PlayerGuardCore, sem Android): volume preso baixo fora
 *  de fade legitimo restaura; crossfade e janela final do
 *  sleep nao sao brigados. Rodar com javac junto de
 *  PlayerGuardCore.java para /tmp (sem build/APK). */
public class Harness {
    static int n = 0;
    static void ok(boolean cond, String msg) {
        n++;
        if (!cond) throw new AssertionError(msg);
    }
    public static void main(String[] args) {
        long now = 1000000L;
        // Preso baixo tocando musica: restaura (fade legado
        // no repeat/clipe, crossfade cancelado, skip).
        ok(PlayerGuardCore.shouldRestoreVolume(
            0.15f, true, true, false, 0, now), "preso 0.15");
        ok(PlayerGuardCore.shouldRestoreVolume(
            0f, true, true, false, 0, now), "preso 0");
        ok(PlayerGuardCore.shouldRestoreVolume(
            Float.NaN, true, true, false, 0, now), "NaN");
        // Sleep apenas armado (longe da janela) nao segura
        // volume baixo: era o bug do cancelFade/playCurrent.
        ok(PlayerGuardCore.shouldRestoreVolume(
            0.1f, true, true, false, now + 10 * 60000L, now),
            "sleep armado longe restaura");
        ok(!PlayerGuardCore.sleepFadeActive(
            now + 10 * 60000L, now), "janela longe inativa");
        ok(!PlayerGuardCore.sleepFadeActive(0, now),
            "sem sleep inativa");
        // Janela final do sleep: fade legitimo, nao briga.
        ok(PlayerGuardCore.sleepFadeActive(now + 20000, now),
            "janela final ativa");
        ok(!PlayerGuardCore.shouldRestoreVolume(
            0.5f, true, true, false, now + 20000, now),
            "fade do sleep preservado");
        // Crossfade em andamento: mistura legitima.
        ok(!PlayerGuardCore.shouldRestoreVolume(
            0.3f, true, true, true, 0, now),
            "crossfade preservado");
        // Volume normal nao mexe.
        ok(!PlayerGuardCore.shouldRestoreVolume(
            1f, true, true, false, 0, now), "volume 1 intacto");
        ok(!PlayerGuardCore.shouldRestoreVolume(
            0.995f, true, true, false, 0, now), "quase 1 intacto");
        // Fora da musica / sem intencao de tocar: nao mexe
        // (filme/TV/radio e seguidor do Connect intactos).
        ok(!PlayerGuardCore.shouldRestoreVolume(
            0.1f, false, true, false, 0, now), "nao-musica");
        ok(!PlayerGuardCore.shouldRestoreVolume(
            0.1f, true, false, false, 0, now), "pausado");
        System.out.println("volume-guard OK " + n + " casos");
    }
}
