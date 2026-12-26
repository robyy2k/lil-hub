package com.lilgoat.jammifytv;

/**
 * Players de musica da TV/projetor: catalogo proprio,
 * separado do celular e do PC. So tres: o Classico
 * (galeria anterior/atual/proxima, exatamente como era
 * antes das previas de 25/12/2026), D Cinema Letra e
 * E Mesa TV. Spotify TV saiu a pedido dele; valor
 * guardado dele e dos antigos cai no mais parecido.
 * Logica pura: geometria 16:9, foco D-pad e chaves.
 */
final class TvPlayerCore {
    private TvPlayerCore() {}

    static final String CLASSICO = "classico";
    static final String CINEMA_LETRA = "cinema-letra";
    static final String MESA_TV = "mesa-tv";
    static final String[] PRESETS = {CLASSICO,
        CINEMA_LETRA, MESA_TV};
    static final String[] LABELS = {"Clássico",
        "Cinema Letra", "Mesa TV"};
    // Sem descricao no menu de trocar player (pedido dele
    // 25/12): a pessoa sabe olhando a previa viva.
    static final String[] DESCRIPTIONS = {"", "", ""};
    static final String[] CHIPS = {"Clássico", "Cinema",
        "Mesa"};

    static String norm(String raw) {
        return raw == null ? "" : raw.trim()
            .toLowerCase(java.util.Locale.ROOT)
            .replace("á", "a").replace("ó", "o")
            .replace(" ", "-");
    }
    static String presetOf(String raw) {
        String s = norm(raw);
        for (String p : PRESETS) if (p.equals(s)) return p;
        if ("cinema-letra".equals(s) || "cinema".equals(s)
                || "cinema-sonoro".equals(s)
                || "fluxo".equals(s) || "fluxo-neon".equals(s))
            return CINEMA_LETRA;
        if ("galeria".equals(s) || "galeria-serena".equals(s))
            return CLASSICO;
        // Spotify TV removido e demais antigos/desconhecidos
        // caem na Mesa TV.
        return MESA_TV;
    }
    static int indexOf(String raw) {
        String p = presetOf(raw);
        for (int i = 0; i < PRESETS.length; i++)
            if (PRESETS[i].equals(p)) return i;
        return 2;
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
        // Poucos icones visiveis (curtir/fila/menu ou as
        // pilulas do Spotify); o resto vive no menu.
        String[] focus = {"carousel", "prev", "play",
            "next", "heart", "queue", "menu", "seek"};
        if (CINEMA_LETRA.equals(sp.preset)) {
            sp.layout = "lyrics-left|cover-right>transport";
            sp.artMode = "contained-right"; sp.metaAlign = "left";
            sp.lyricsMode = "column"; sp.queueMode = "on-demand";
            sp.controlsMode = "transport";
            sp.progressMode = "straight";
            sp.backdropMode = "ambient";
            sp.coverSize = 560; sp.titleSize = 34;
            sp.focusOrder = focus;
        } else if (CLASSICO.equals(sp.preset)) {
            // Spec exata da Galeria Serena (o classico do
            // projetor) como estava no historico.
            sp.layout = "carousel-center>meta>actions";
            sp.artMode = "carousel"; sp.metaAlign = "center";
            sp.lyricsMode = "toggle"; sp.queueMode = "on-demand";
            sp.controlsMode = "cover";
            sp.progressMode = "thin";
            sp.backdropMode = "ambient";
            sp.focusOrder = new String[]{"clipVideo", "shuffle",
                "repeat", "infinity", "lyricsToggle",
                "playerSwitch", "devices", "carousel", "add",
                "menu", "seek"};
        } else {
            sp.layout = "cover-left|meta+lyrics-right>wave";
            sp.artMode = "square-stage"; sp.metaAlign = "left";
            sp.lyricsMode = "column"; sp.queueMode = "up-next-card";
            sp.controlsMode = "transport";
            sp.progressMode = "wave";
            sp.backdropMode = "ambient";
            sp.coverSize = 450; sp.titleSize = 34;
            sp.focusOrder = focus;
        }
        return sp;
    }
    /** Letra sempre na tela (D e E); no Classico ela
     *  liga/desliga no botao de letras do topo, como era. */
    static boolean lyricsAlways(String raw) {
        return !"toggle".equals(specOf(raw).lyricsMode);
    }

    /** Zonas 16:9 [x,y,w,h] normalizadas: capa, meta,
     *  letra/fila, controles, progresso. Sem sobreposicao
     *  entre capa e texto/controles. */
    static float[][] layoutBoxes(String raw, int w, int h) {
        String p = presetOf(raw);
        float[][] b;
        if (CINEMA_LETRA.equals(p)) b = new float[][]{
            {.64f,.10f,.31f,.56f},{.04f,.12f,.54f,.16f},
            {.04f,.32f,.54f,.42f},{.04f,.84f,.54f,.10f},
            {.04f,.78f,.92f,.05f}};
        else if (CLASSICO.equals(p)) b = new float[][]{
            {.30f,.14f,.40f,.54f},{.25f,.70f,.50f,.12f},
            {0,0,0,0},{.42f,.84f,.16f,.08f},
            {.06f,.93f,.88f,.04f}};
        else b = new float[][]{
            {.04f,.12f,.25f,.46f},{.33f,.14f,.60f,.16f},
            {.33f,.34f,.60f,.34f},{.28f,.84f,.44f,.10f},
            {.04f,.70f,.92f,.10f}};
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
        return CLASSICO.equals(presetOf(raw)) ? "carousel" : "play";
    }
    static boolean previewIsTv(String family, boolean phone) {
        return "tvpreset".equals(family) || !phone;
    }
}
