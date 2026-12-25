package com.lilgoat.jammifytv;
import java.util.*;
/** Harness puro: javac YtmPlaylistCore + este arquivo, java Harness. */
public class Harness {
    static int n = 0;
    static void ok(boolean c, String msg) {
        n++; if (!c) throw new AssertionError(msg);
    }
    public static void main(String[] a) {
        // id/dedupe
        ok(YtmPlaylistCore.playlistKey("VLPLabc").equals("PLabc"), "VL");
        ok(YtmPlaylistCore.playlistKey("RDAMVMx").isEmpty(), "radio fora");
        ok(YtmPlaylistCore.browseId("PLabc").equals("VLPLabc"), "browse");
        ok(YtmPlaylistCore.browseId("VLPLabc").equals("VLPLabc"), "browse2");
        List<String> keys = YtmPlaylistCore.dedupeKeys(
            Arrays.asList("VLPL1", "PL1", "VLPL2", "VLPL3"),
            Arrays.asList("Hits", "Hits", "hits", "Trap"), 10);
        ok(keys.size() == 2, "dedupe id+titulo " + keys);
        // sementes
        List<String> adult = YtmPlaylistCore.homeSeeds(false,
            Arrays.asList("Matue", "Matue", "WIU"),
            Arrays.asList("trap"), null);
        ok(adult.size() == 3 && adult.get(0).contains("Matue"), "seeds adulto");
        List<String> kids = YtmPlaylistCore.homeSeeds(true,
            Arrays.asList("Matue"), Arrays.asList("trap"),
            Arrays.asList("cantigas de roda infantil"));
        ok(kids.size() == 1 && !kids.get(0).contains("Matue"), "kids sem adulto");
        ok(!YtmPlaylistCore.homeSeeds(false, null, null, null).isEmpty(), "fallback");
        ok(!YtmPlaylistCore.homeCacheKey("p1", false, adult)
            .equals(YtmPlaylistCore.homeCacheKey("p1", true, kids)), "cache perfil/kids");
        ok(YtmPlaylistCore.cacheFresh(1000, 2000, 5000), "ttl fresco");
        ok(!YtmPlaylistCore.cacheFresh(1000, 9000, 5000), "ttl velho");
        // castSafe
        ok(YtmPlaylistCore.castSafeImage(
            "http://i.ytimg.com/vi/x/hq.jpg").startsWith("https://"), "cast https");
        ok(YtmPlaylistCore.castSafeImage(
            "https://x/y.jpg?sig=abc").isEmpty(), "cast assinada fora");
        ok(YtmPlaylistCore.castSafeImage(
            "http://evil.example/y.jpg").isEmpty(), "cast http fora");
        // salvar existente
        ok(YtmPlaylistCore.mergeCount(
            Arrays.asList("id:1", "id:2"),
            Arrays.asList("id:2", "id:3", "id:3"), 200) == 1, "merge");
        ok(YtmPlaylistCore.songKey("", "A B", "C").startsWith("t:"), "songkey");
        // segundo plano
        ok(YtmPlaylistCore.retainPlayer(false, true, true, true), "reter");
        ok(!YtmPlaylistCore.retainPlayer(true, true, true, true), "sair libera");
        ok(YtmPlaylistCore.sticky(true, false), "sticky");
        ok(!YtmPlaylistCore.sticky(true, true), "stop nao ressuscita");
        ok(YtmPlaylistCore.ongoing(true, false), "ongoing pausado");
        ok(YtmPlaylistCore.reassertOnTaskRemoved(true, false), "taskRemoved");
        ok(!YtmPlaylistCore.reassertOnTaskRemoved(false, false), "pausado nao reafirma");
        System.out.println("ytm-playlists harness OK (" + n + " checks)");
    }
}
