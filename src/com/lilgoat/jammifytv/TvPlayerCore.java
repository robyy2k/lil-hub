package com.lilgoat.jammifytv;

/**
 * Players de musica da TV: catalogo proprio, separado do
 * celular e do PC. As referencias sao de linguagem visual
 * (palco, galeria, fluxo, cinema, vinil e monolito), sem
 * nome, logo, cor-assinatura ou layout copiado de outro
 * app. Logica pura para harness: geometria 16:9, ordem de
 * foco D-pad e chaves por superficie/perfil.
 */
final class TvPlayerCore {
    private TvPlayerCore() {}

    static final String PALCO = "palco";
    static final String GALERIA = "galeria";
    static final String FLUXO = "fluxo";
    static final String CINEMA = "cinema";
    static final String VINIL = "vinil-sala";
    static final String MONOLITO = "monolito-sala";
    static final String[] PRESETS = {PALCO, GALERIA, FLUXO,
        CINEMA, VINIL, MONOLITO};
    static final String[] LABELS = {"Palco Vivo",
        "Galeria Serena", "Fluxo Neon", "Cinema Sonoro",
        "Vinil Lounge", "Monólito Sala"};
    static final String[] DESCRIPTIONS = {
        "Capa à esquerda, fila viva e controles na base",
        "Carrossel de capas com ambiente da música",
        "Letra em coluna e energia de pista",
        "Arte larga de cinema e próximas em faixa",
        "Disco, créditos e respiro de sala de audição",
        "Preto absoluto, tipo grande e o essencial"};
    static final String[] CHIPS = {"Palco", "Galeria",
        "Fluxo", "Cinema", "Vinil", "Monólito"};

    static String norm(String raw) {
        return raw == null ? "" : raw.trim()
            .toLowerCase(java.util.Locale.ROOT)
            .replace("á", "a").replace("ó", "o")
            .replace(" ", "-");
    }
    static String presetOf(String raw) {
        String s = norm(raw);
        if ("palco-vivo".equals(s)) return PALCO;
        if ("galeria-serena".equals(s)) return GALERIA;
        if ("fluxo-neon".equals(s)) return FLUXO;
        if ("cinema-sonoro".equals(s)) return CINEMA;
        if ("vinil".equals(s) || "vinil-lounge".equals(s))
            return VINIL;
        if ("monolito".equals(s)
                || "monolito-sala".equals(s)) return MONOLITO;
        for (String p : PRESETS) if (p.equals(s)) return p;
        return GALERIA;
    }
    static int indexOf(String raw) {
        String p = presetOf(raw);
        for (int i = 0; i < PRESETS.length; i++)
            if (PRESETS[i].equals(p)) return i;
        return 1;
    }
    static String label(String raw) { return LABELS[indexOf(raw)]; }
    static String description(String raw) {
        return DESCRIPTIONS[indexOf(raw)];
    }
    static String chip(String raw) { return CHIPS[indexOf(raw)]; }

    /** Superficie manda na chave; perfil manda no dono.
     *  Celular, TV e PC sincronizam na conta sem se
     *  sobrescrever. Convidado fica no namespace dele. */
    static String surfaceKey(String surface, String profile) {
        String p = profile == null || profile.isEmpty()
            ? "padrao" : profile;
        String s = norm(surface);
        if ("tv".equals(s)) return "set_tv_player_preset_" + p;
        if ("pc".equals(s)) return "set_pc_player_preset_" + p;
        return "set_player_preset_" + p;
    }
    static boolean isSurfacePresetKey(String key) {
        return key != null && key.length() <= 90
            && (key.startsWith("set_player_preset_")
                || key.startsWith("set_tv_player_preset_")
                || key.startsWith("set_pc_player_preset_"));
    }
    static String surfaceOfKey(String key) {
        if (key == null) return "";
        if (key.startsWith("set_tv_player_preset_")) return "tv";
        if (key.startsWith("set_pc_player_preset_")) return "pc";
        if (key.startsWith("set_player_preset_")) return "phone";
        return "";
    }

    static final class Spec {
        String preset, layout, artMode, metaAlign;
        String lyricsMode, queueMode, controlsMode;
        String progressMode, backdropMode;
        boolean pureBlack, discArt, ambientArt;
        int sidePad, coverSize, neighborSize, titleSize;
        String[] focusOrder;
    }
    static Spec specOf(String raw) {
        Spec sp = new Spec();
        sp.preset = presetOf(raw);
        sp.sidePad = 64; sp.coverSize = 510;
        sp.neighborSize = 430; sp.titleSize = 21;
        sp.ambientArt = true;
        if (PALCO.equals(sp.preset)) {
            sp.layout = "cover-left|meta+queue-right>transport";
            sp.artMode = "square-stage"; sp.metaAlign = "left";
            sp.lyricsMode = "toggle"; sp.queueMode = "side-list";
            sp.controlsMode = "transport-pill";
            sp.progressMode = "straight";
            sp.backdropMode = "ambient-veil";
            sp.coverSize = 560; sp.titleSize = 30;
            sp.focusOrder = new String[]{"clipVideo", "shuffle",
                "repeat", "infinity", "lyricsToggle", "playerSwitch", "devices",
                "carousel", "queue", "add", "menu", "prev",
                "play", "next", "seek"};
        } else if (FLUXO.equals(sp.preset)) {
            sp.layout = "cover-left|lyrics-right>dock";
            sp.artMode = "square-pulse"; sp.metaAlign = "left";
            sp.lyricsMode = "column"; sp.queueMode = "on-demand";
            sp.controlsMode = "dock";
            sp.progressMode = "straight";
            sp.backdropMode = "neon-veil";
            sp.coverSize = 470; sp.titleSize = 27;
            sp.focusOrder = new String[]{"clipVideo", "shuffle",
                "repeat", "infinity", "lyricsToggle", "playerSwitch", "devices",
                "carousel", "add", "menu", "prev", "play",
                "next", "seek"};
        } else if (CINEMA.equals(sp.preset)) {
            sp.layout = "wide-art>meta+queue-strip>transport";
            sp.artMode = "wide-16x9"; sp.metaAlign = "left";
            sp.lyricsMode = "toggle"; sp.queueMode = "strip";
            sp.controlsMode = "transport";
            sp.progressMode = "thin";
            sp.backdropMode = "cinema-veil";
            sp.coverSize = 760; sp.titleSize = 28;
            sp.focusOrder = new String[]{"clipVideo", "shuffle",
                "repeat", "infinity", "lyricsToggle", "playerSwitch", "devices",
                "carousel", "queue", "add", "menu", "prev",
                "play", "next", "seek"};
        } else if (VINIL.equals(sp.preset)) {
            sp.layout = "disc-left|credits-right>hairline";
            sp.artMode = "disc"; sp.metaAlign = "left-credits";
            sp.lyricsMode = "toggle"; sp.queueMode = "on-demand";
            sp.controlsMode = "minimal";
            sp.progressMode = "hairline";
            sp.backdropMode = "warm-veil";
            sp.discArt = true; sp.coverSize = 540;
            sp.titleSize = 29;
            sp.focusOrder = new String[]{"clipVideo", "shuffle",
                "repeat", "infinity", "lyricsToggle", "playerSwitch", "devices",
                "carousel", "add", "menu", "prev", "play",
                "next", "seek"};
        } else if (MONOLITO.equals(sp.preset)) {
            sp.layout = "type-left|cover-right>hairline";
            sp.artMode = "contained-right";
            sp.metaAlign = "left-huge";
            sp.lyricsMode = "toggle"; sp.queueMode = "side-list";
            sp.controlsMode = "minimal";
            sp.progressMode = "hairline";
            sp.backdropMode = "pure-black";
            sp.pureBlack = true; sp.ambientArt = false;
            sp.coverSize = 520; sp.titleSize = 42;
            sp.focusOrder = new String[]{"clipVideo", "shuffle",
                "repeat", "infinity", "lyricsToggle", "playerSwitch", "devices",
                "carousel", "queue", "add", "menu", "prev",
                "play", "next", "seek"};
        } else {
            sp.layout = "carousel-center>meta>actions";
            sp.artMode = "carousel"; sp.metaAlign = "center";
            sp.lyricsMode = "toggle"; sp.queueMode = "on-demand";
            sp.controlsMode = "cover";
            sp.progressMode = "thin";
            sp.backdropMode = "ambient";
            sp.focusOrder = new String[]{"clipVideo", "shuffle",
                "repeat", "infinity", "lyricsToggle", "playerSwitch", "devices",
                "carousel", "add", "menu", "seek"};
        }
        return sp;
    }

    /** Zonas 16:9 [x,y,w,h] normalizadas: capa, meta,
     *  letra/fila, controles, progresso. Sem sobreposicao
     *  entre capa e texto/controles. */
    static float[][] layoutBoxes(String raw, int w, int h) {
        String p = presetOf(raw);
        float[][] b;
        if (PALCO.equals(p)) b = new float[][]{
            {.05f,.16f,.30f,.54f},{.39f,.16f,.34f,.20f},
            {.39f,.40f,.34f,.30f},{.39f,.74f,.34f,.10f},
            {.05f,.90f,.90f,.05f}};
        else if (FLUXO.equals(p)) b = new float[][]{
            {.06f,.18f,.27f,.48f},{.06f,.70f,.27f,.14f},
            {.40f,.16f,.54f,.56f},{.40f,.76f,.54f,.10f},
            {.06f,.90f,.88f,.05f}};
        else if (CINEMA.equals(p)) b = new float[][]{
            {.08f,.13f,.62f,.50f},{.08f,.66f,.42f,.14f},
            {.54f,.66f,.38f,.14f},{.08f,.82f,.42f,.09f},
            {.08f,.93f,.84f,.04f}};
        else if (VINIL.equals(p)) b = new float[][]{
            {.07f,.15f,.30f,.54f},{.43f,.20f,.48f,.30f},
            {.43f,.54f,.48f,.14f},{.43f,.72f,.48f,.10f},
            {.07f,.90f,.86f,.04f}};
        else if (MONOLITO.equals(p)) b = new float[][]{
            {.62f,.16f,.30f,.54f},{.06f,.18f,.50f,.30f},
            {.06f,.52f,.50f,.18f},{.06f,.74f,.50f,.10f},
            {.06f,.90f,.88f,.03f}};
        else b = new float[][]{
            {.30f,.14f,.40f,.54f},{.25f,.70f,.50f,.12f},
            {0,0,0,0},{.42f,.84f,.16f,.08f},
            {.06f,.93f,.88f,.04f}};
        float[][] out = new float[b.length][4];
        for (int i = 0; i < b.length; i++) {
            out[i][0] = b[i][0] * w; out[i][1] = b[i][1] * h;
            out[i][2] = b[i][2] * w; out[i][3] = b[i][3] * h;
        }
        return out;
    }
    static boolean overlaps(float[] a, float[] b) {
        return a[2] > 0 && b[2] > 0 && a[3] > 0 && b[3] > 0
            && a[0] < b[0] + b[2] && b[0] < a[0] + a[2]
            && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
    }
    /** Proximo foco na ordem declarada; borda nao gira. */
    static String nextFocus(String raw, String role, int dir) {
        String[] order = specOf(raw).focusOrder;
        for (int i = 0; i < order.length; i++) {
            if (!order[i].equals(role)) continue;
            int n = i + (dir < 0 ? -1 : 1);
            return n < 0 || n >= order.length ? role : order[n];
        }
        return "carousel";
    }
    static boolean previewIsTv(String family, boolean phone) {
        return "tvpreset".equals(family) || !phone;
    }
}
