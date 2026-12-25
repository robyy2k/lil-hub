package com.lilgoat.jammifytv;

/**
 * Central de Personalizacao (Android + paridade PC em
 * pc/personalization.js): logica pura, sem Android, pra
 * harness. Presets do player de musica, modos de capa
 * animada/Canvas, intensidade, densidade e o limite real
 * de scroll (padding inferior dinamico). Tudo por perfil
 * neste aparelho; infantil manda por cima sem apagar a
 * escolha guardada. Nenhuma funcao le senha, token, DEK,
 * URL assinada, e-mail ou UID: arte animada so entra com
 * https publico sem assinatura (mesma regra do
 * castSafeImage), senao cai pra capa estatica/efeito local.
 */
final class PersonalizationCore {
    private PersonalizationCore() {}

    // ---------- presets do player ----------
    static final String CLASSICO = "classico";
    static final String EDITORIAL = "editorial";
    static final String COMPACTO = "compacto";
    static final String VINIL = "vinil";
    static final String AMOLED = "amoled";
    static final String SPLIT = "split";
    static final String[] PRESETS = {CLASSICO, EDITORIAL,
        COMPACTO, VINIL, AMOLED, SPLIT};
    static final String[] PRESET_LABELS = {
        "Clássico / Legado", "Editorial",
        "Deck / Spotify-like", "Vinil / Disco",
        "Monólito AMOLED", "Split / Estúdio"};
    static final String[] PRESET_DESCRIPTIONS = {
        "Capa inteira em destaque, pause grande e dock flutuante",
        "Capa ampla, tipografia limpa e respiro",
        "Capa compacta, chips e ações rápidas",
        "Palco circular com sulcos e controles laterais",
        "Preto absoluto, bordas finas, sem cartões",
        "Duas colunas: arte, controles e letra"};

    static String presetKey(String profilePart) {
        return TvPlayerCore.surfaceKey("phone", profilePart);
    }
    static String intensityKey(String profilePart) {
        return "set_cover_intensity_" + part(profilePart);
    }
    static String densityKey(String profilePart) {
        return "set_density_" + part(profilePart);
    }
    private static String part(String p) {
        return p == null || p.isEmpty() ? "padrao" : p;
    }

    static String presetOf(String raw) {
        String s = norm(raw);
        if ("legado".equals(s) || "classico/legado".equals(s))
            return CLASSICO;
        if ("disco".equals(s)) return VINIL;
        if ("minimalista".equals(s)
                || "minimalistaamoled".equals(s)) return AMOLED;
        if ("apple".equals(s)) return EDITORIAL;
        if ("spotify".equals(s) || "deck".equals(s))
            return COMPACTO;
        if ("estudio".equals(s)
                || "split/estudio".equals(s)) return SPLIT;
        if ("monolito".equals(s)
                || "monolitoamoled".equals(s)) return AMOLED;
        for (String p : PRESETS) if (p.equals(s)) return p;
        return CLASSICO;
    }
    static String nextPreset(String raw) {
        String cur = presetOf(raw);
        for (int i = 0; i < PRESETS.length; i++)
            if (PRESETS[i].equals(cur))
                return PRESETS[(i + 1) % PRESETS.length];
        return CLASSICO;
    }
    static String presetLabel(String raw) {
        return PRESET_LABELS[indexOf(PRESETS, presetOf(raw))];
    }
    static String presetDescription(String raw) {
        return PRESET_DESCRIPTIONS[
            indexOf(PRESETS, presetOf(raw))];
    }
    // Rotulos curtos da direcao editorial: chip nunca
    // precisa de reticencias pra caber.
    static final String[] PRESET_CHIPS = {"Clássico",
        "Editorial", "Deck", "Disco", "AMOLED",
        "Estúdio"};
    static String presetChip(String raw) {
        return PRESET_CHIPS[indexOf(PRESETS, presetOf(raw))];
    }
    static final String[] CANVAS_CHIPS = {"Estático",
        "Pulso", "Aurora", "Parallax", "Loop"};
    static String canvasChip(String mode) {
        String m = norm(mode);
        for (int i = 0; i < CANVAS_MODES.length; i++)
            if (CANVAS_MODES[i].equals(m)) return CANVAS_CHIPS[i];
        return "Parallax";
    }
    // Tres blocos da Central, um apoio curto por bloco.
    static final String[] EDITORIAL_BLOCKS = {"Aparência",
        "Player & Capa", "Comportamento & Espaço"};
    static final String[] EDITORIAL_SUPPORT = {
        "Tema e cor deste perfil",
        "Formato do player e movimento da capa",
        "Fundo, densidade e atalhos"};
    // Icones da previa (nunca texto concatenado).
    static final String[] PREVIEW_ICONS = {"shuffle",
        "repeat", "queue", "devices"};
    static final String[] PREVIEW_ICON_LABELS = {
        "Aleatório", "Repetir", "Fila", "Aparelhos"};

    /** Geometria do preset (fracoes/medidas de design):
     *  capa sangrada x contida, disco circular, fundo preto
     *  puro, tamanho do pause, dock flutuante e respiro. */
    static final class PresetSpec {
        String preset;
        boolean bleedArt;      // capa sangrada no topo
        boolean discArt;       // capa circular (vinil)
        boolean pureBlack;     // fundo AMOLED
        boolean floatingDock;  // dock inferior flutuante
        boolean backdropArt;   // OrbBackdrop pinta a capa
        boolean flowArt;       // capa ImageView no fluxo
        boolean waveProgress;  // onda so no legado
        float artFraction;     // altura da arte / tela
        float sidePad;         // respiro lateral (design)
        float playSize;        // botao central (design)
        float playRadius;      // canto do pause (design)
        float titleSize;
        boolean spinDisc;      // rotacao lenta do disco
        // Contrato estrutural (arvore propria por preset):
        String tree; String artMode; String metaAlign;
        String progressMode; String controlsMode;
        String queueMode; String lyricsMode; String dockMode;
        int columns;
    }
    // Zonas normalizadas [x,y,w,h] por preset, mesma
    // tabela do PC: auditoria de colisao mobile/TV/PC.
    static final String[] BOX_ZONES = {"art", "title",
        "lyrics", "progress", "controls", "queue", "dock"};
    /* Esqueleto vertical com pesos reais: a tela e
       distribuida de ponta a ponta. flexTop/flexMid
       absorvem o respiro, a fila (Deck/Split) tem peso 1
       e o flex de baixo nunca vira buraco morto: o dock/
       acoes ancora na base e o vao final fica <=15%. */
    static float[] skeletonWeights(String raw) {
        String p = presetOf(raw);
        // {flexTopo, flexMeio, fila, flexBaixo}
        if (COMPACTO.equals(p))
            return new float[]{1.7f, 0.65f, 0f, 0.35f};
        if (SPLIT.equals(p))
            return new float[]{1f, 0.7f, 0f, 0.4f};
        if (CLASSICO.equals(p))
            // Flex no topo empurra titulo/controles pra
            // baixo sobre o derretimento; pouco flex depois
            // dos controles fecha o buraco ate o dock
            // (print 25/12 15:12).
            return new float[]{0.45f, 0.18f, 0f, 0.08f};
        if (EDITORIAL.equals(p) || VINIL.equals(p))
            return new float[]{1.4f, 0.7f, 0f, 0.4f};
        return new float[]{1.5f, 1f, 0f, 1f}; // amoled
    }
    /* Assinatura do estado limpo do preset: trocar de modo
       reaplica isto do zero (params/margens/pesos/fundos/
       visibilidades), sem residuo do anterior. */
    static String skeletonSig(String raw, boolean landscape) {
        PresetSpec sp = specOf(raw);
        float[] w = skeletonWeights(raw);
        return sp.preset + "|" + (landscape ? "land" : "port")
            + "|backdrop=" + sp.backdropArt
            + "|flow=" + sp.flowArt + "|wave=" + sp.waveProgress
            + "|dock=" + sp.floatingDock
            + "|black=" + sp.pureBlack
            + "|progress=" + sp.progressMode
            + "|w=" + w[0] + "," + w[1] + "," + w[2]
            + "," + w[3];
    }
    /* Vao entre o ultimo bloco util e a base da tela. */
    static float bottomGapFraction(float[][] boxes, int h) {
        float bottom = 0f;
        for (float[] b : boxes)
            if (b[2] > 0 && b[3] > 0)
                bottom = Math.max(bottom, b[1] + b[3]);
        return h <= 0 ? 1f : Math.max(0f, (h - bottom) / h);
    }
    static float[][] layoutBoxes(String raw, int w, int h) {
        String p = presetOf(raw);
        boolean land = w >= h;
        float[][] b;
        if (land && SPLIT.equals(p)) b = new float[][]{
            {.04f,.05f,.40f,.62f},{.50f,.10f,.44f,.12f},
            {.50f,.25f,.44f,.16f},{.50f,.50f,.44f,.04f},
            {.50f,.58f,.44f,.14f},{0,0,0,0},
            {.50f,.86f,.44f,.09f}};
        else if (land && COMPACTO.equals(p)) b = new float[][]{
            {.05f,.08f,.26f,.42f},{.35f,.12f,.58f,.14f},
            {.35f,.30f,.58f,.07f},{.05f,.66f,.90f,.04f},
            {.26f,.74f,.48f,.11f},{0,0,0,0},
            {.05f,.90f,.90f,.06f}};
        else if (land) b = new float[][]{
            {.04f,.06f,.40f,.66f},{.50f,.10f,.44f,.14f},
            {.50f,.28f,.44f,.12f},{.50f,.46f,.44f,.04f},
            {.50f,.55f,.44f,.16f},{0,0,0,0},
            {.50f,.86f,.44f,.09f}};
        else if (EDITORIAL.equals(p)) b = new float[][]{
            {.08f,.04f,.84f,.42f},{.08f,.48f,.84f,.08f},
            {.08f,.58f,.84f,.07f},{.08f,.68f,.84f,.03f},
            {.14f,.74f,.72f,.09f},{0,0,0,0},
            {.08f,.88f,.84f,.07f}};
        else if (COMPACTO.equals(p)) b = new float[][]{
            {.06f,.05f,.34f,.20f},{.44f,.07f,.50f,.13f},
            {.06f,.42f,.88f,.05f},{.06f,.58f,.88f,.03f},
            {.14f,.66f,.72f,.10f},{0,0,0,0},
            {.06f,.90f,.88f,.06f}};
        else if (VINIL.equals(p)) b = new float[][]{
            {.10f,.03f,.80f,.44f},{.08f,.50f,.84f,.08f},
            {.08f,.60f,.84f,.05f},{.08f,.68f,.84f,.03f},
            {.14f,.74f,.72f,.09f},{0,0,0,0},
            {.08f,.88f,.84f,.07f}};
        else if (AMOLED.equals(p)) b = new float[][]{
            {.08f,.04f,.84f,.42f},{.08f,.49f,.84f,.08f},
            {.08f,.78f,.84f,.05f},{.08f,.60f,.84f,.02f},
            {.14f,.66f,.72f,.09f},{0,0,0,0},
            {.08f,.88f,.84f,.07f}};
        else if (SPLIT.equals(p)) b = new float[][]{
            {.08f,.03f,.84f,.40f},{.08f,.46f,.84f,.07f},
            {.08f,.55f,.84f,.04f},{.08f,.63f,.84f,.03f},
            {.14f,.70f,.72f,.09f},{0,0,0,0},
            {.08f,.90f,.84f,.06f}};
        else b = new float[][]{ // classico: artTouch 0-.50
            {0,0,1,.50f},{.08f,.515f,.84f,.075f},
            {.08f,.60f,.84f,.045f},{.08f,.66f,.84f,.04f},
            {.14f,.72f,.72f,.10f},{0,0,0,0},
            {.10f,.875f,.80f,.075f}};
        float[][] out = new float[b.length][4];
        for (int i = 0; i < b.length; i++) {
            out[i][0] = b[i][0] * w; out[i][1] = b[i][1] * h;
            out[i][2] = b[i][2] * w; out[i][3] = b[i][3] * h;
        }
        return out;
    }
    static PresetSpec specOf(String raw) {
        PresetSpec sp = new PresetSpec();
        sp.preset = presetOf(raw);
        // Raiz da colisao: so o legado pinta capa no fundo.
        // Os outros montam a arte no fluxo, com margem
        // propria: titulo/chips/fila nao alcancam a capa.
        sp.backdropArt = CLASSICO.equals(sp.preset);
        sp.flowArt = !sp.backdropArt;
        sp.waveProgress = sp.backdropArt;
        if (EDITORIAL.equals(sp.preset)) {
            sp.artFraction = 0.42f; sp.sidePad = 92;
            sp.playSize = 132; sp.playRadius = 999;
            sp.titleSize = 30; sp.floatingDock = false;
        } else if (COMPACTO.equals(sp.preset)) {
            sp.artFraction = 0.28f; sp.sidePad = 44;
            sp.playSize = 124; sp.playRadius = 999;
            sp.titleSize = 21; sp.floatingDock = false;
        } else if (VINIL.equals(sp.preset)) {
            sp.discArt = true; sp.spinDisc = true;
            sp.artFraction = 0.40f; sp.sidePad = 76;
            sp.playSize = 132; sp.playRadius = 999;
            sp.titleSize = 23; sp.floatingDock = false;
        } else if (SPLIT.equals(sp.preset)) {
            sp.artFraction = 0.34f; sp.sidePad = 44;
            sp.playSize = 126; sp.playRadius = 999;
            sp.titleSize = 22; sp.floatingDock = false;
        } else if (AMOLED.equals(sp.preset)) {
            sp.pureBlack = true;
            sp.artFraction = 0.40f; sp.sidePad = 76;
            sp.playSize = 132; sp.playRadius = 999;
            sp.titleSize = 23; sp.floatingDock = false;
        } else { // classico/legado da captura
            sp.bleedArt = true; sp.floatingDock = true;
            sp.artFraction = 0.485f; sp.sidePad = 76;
            sp.playSize = 148; sp.playRadius = 42;
            sp.titleSize = 23;
        }
        // Arvore/grade propria: nao e reskin de cor.
        if (EDITORIAL.equals(sp.preset)) {
            sp.tree = "square|meta+lyric>thin>minimal";
            sp.artMode = "square-clean";
            sp.metaAlign = "left-large";
            sp.progressMode = "thin";
            sp.controlsMode = "left-minimal";
            sp.queueMode = "on-demand"; sp.lyricsMode = "feature";
            sp.dockMode = "none"; sp.columns = 2;
        } else if (COMPACTO.equals(sp.preset)) {
            sp.tree = "compact+chips>lyric>straight";
            sp.artMode = "compact";
            sp.metaAlign = "right-of-art";
            sp.progressMode = "straight";
            sp.controlsMode = "center";
            sp.queueMode = "on-demand"; sp.lyricsMode = "row";
            sp.dockMode = "tools-top"; sp.columns = 2;
        } else if (VINIL.equals(sp.preset)) {
            sp.tree = "disc-stage>meta|side-controls>thin";
            sp.artMode = "disc-grooves";
            sp.metaAlign = "left-compact";
            sp.progressMode = "thin";
            sp.controlsMode = "side";
            sp.queueMode = "on-demand"; sp.lyricsMode = "row";
            sp.dockMode = "none"; sp.columns = 2;
        } else if (AMOLED.equals(sp.preset)) {
            sp.tree = "black>meta>hairline>left-controls";
            sp.artMode = "contained";
            sp.metaAlign = "left-contrast";
            sp.progressMode = "hairline";
            sp.controlsMode = "left";
            sp.queueMode = "on-demand"; sp.lyricsMode = "plain";
            sp.dockMode = "none"; sp.columns = 1;
        } else if (SPLIT.equals(sp.preset)) {
            sp.tree = "art|meta+lyric+controls";
            sp.artMode = "studio";
            sp.metaAlign = "under-art";
            sp.progressMode = "straight";
            sp.controlsMode = "under-art";
            sp.queueMode = "on-demand";
            sp.lyricsMode = "column";
            sp.dockMode = "none"; sp.columns = 2;
        } else {
            sp.tree = "bleed-hero>meta>wave>play>dock";
            sp.artMode = "bleed-hero"; sp.metaAlign = "left";
            sp.progressMode = "wave";
            sp.controlsMode = "center-big";
            sp.queueMode = "on-demand"; sp.lyricsMode = "row";
            sp.dockMode = "floating"; sp.columns = 1;
        }
        return sp;
    }

    /** Linha de letra so existe com verso sincronizado
     *  real: vazia/placeholder/nota = GONE, sem icone solto. */
    static boolean lyricRowVisible(boolean karaoke,
            String line) {
        if (!karaoke || line == null) return false;
        String s = line.trim();
        return !s.isEmpty() && !"{note}".equals(s)
            && !"Buscando letra…".equals(s)
            && !"Letra não encontrada".equals(s);
    }

    // Seletores sob demanda: linha compacta abre sheet com
    // previa + radio/grade/swatches, Voltar reverte e
    // Confirmar aplica. Sem lista longa nem "Usar".
    static final String[] SELECTOR_FAMILIES = {"skin",
        "accent", "preset", "canvas", "intensity",
        "density"};
    static final String[] SELECTOR_LABELS = {"Tema",
        "Cor de destaque", "Player", "Capa animada",
        "Movimento", "Densidade"};
    static final String[] SELECTOR_KINDS = {"swatch",
        "swatch", "grid", "radio", "radio", "radio"};
    static String selectorKind(String family) {
        for (int i = 0; i < SELECTOR_FAMILIES.length; i++)
            if (SELECTOR_FAMILIES[i].equals(family))
                return SELECTOR_KINDS[i];
        return "";
    }
    static final String[] CANVAS_DESCRIPTIONS = {
        "Capa parada, economia máxima",
        "Escala leve no play e na troca",
        "Luz suave na paleta da capa",
        "Câmera lenta na arte em alta qualidade",
        "Arte animada quando a fonte entrega"};

    // ---------- capa animada / canvas ----------
    static final String[] CANVAS_MODES = {"estatico",
        "pulso", "aurora", "parallax", "loop"};
    static final String[] CANVAS_LABELS = {"Estático",
        "Pulso", "Aurora / Atmosfera", "Parallax / Ken Burns",
        "Canvas / Loop"};
    /** Modo de capa -> estilo do CoverAnimCore. Loop sem
     *  midia animada compativel cai pro Ken Burns local. */
    static String coverStyleForMode(String mode,
            boolean hasAnimatedMedia) {
        String m = norm(mode);
        if ("estatico".equals(m)) return CoverAnimCore.ESTATICO;
        if ("pulso".equals(m)) return CoverAnimCore.PULSO;
        if ("aurora".equals(m) || "atmosfera".equals(m))
            return CoverAnimCore.AURORA;
        if ("loop".equals(m) || "canvas".equals(m))
            return hasAnimatedMedia
                ? CoverAnimCore.LOOP : CoverAnimCore.SUAVE;
        return CoverAnimCore.PARALLAX;
    }
    static String modeOfStyle(String style) {
        String s = CoverAnimCore.styleOf(style);
        if (CoverAnimCore.ESTATICO.equals(s)) return "estatico";
        if (CoverAnimCore.PULSO.equals(s)) return "pulso";
        if (CoverAnimCore.AURORA.equals(s)) return "aurora";
        if (CoverAnimCore.LOOP.equals(s)) return "loop";
        return "parallax";
    }
    /** Loop so toca com midia https publica sem assinatura,
     *  nivel cheio, tocando, tela visivel e sem economia/
     *  pressao; qualquer duvida = capa estatica/efeito. */
    static boolean loopMayPlay(String mediaUrl, int level,
            boolean playing, boolean visible,
            boolean powerSave, boolean memoryHigh) {
        return isPublicHttps(mediaUrl)
            && level == CoverAnimCore.LEVEL_FULL
            && playing && visible && !powerSave && !memoryHigh;
    }
    static boolean isPublicHttps(String url) {
        if (url == null) return false;
        String u = url.trim().toLowerCase(java.util.Locale.ROOT);
        if (!u.startsWith("https://")) return false;
        // Assinatura/token na query nunca entra (castSafe).
        String[] bad = {"token=", "signature=", "sig=",
            "expires=", "x-amz-", "auth=", "key="};
        for (String b : bad) if (u.contains(b)) return false;
        return u.length() > 12;
    }

    // ---------- intensidade e densidade ----------
    static final int INTENSITY_LOW = 0;
    static final int INTENSITY_NORMAL = 1;
    static final int INTENSITY_HIGH = 2;
    static int intensityOf(int raw) {
        return Math.max(0, Math.min(2, raw));
    }
    static int nextIntensity(int raw) {
        return (intensityOf(raw) + 1) % 3;
    }
    static String intensityLabel(int raw) {
        return new String[]{"Leve", "Normal", "Forte"}[
            intensityOf(raw)];
    }
    /** Fator aplicado ao movimento (zoom/pan/pulso). */
    static float intensityFactor(int raw) {
        return new float[]{0.55f, 1f, 1.5f}[intensityOf(raw)];
    }
    static String densityOf(String raw) {
        return "compact".equals(norm(raw))
            ? "compact" : "comfortable";
    }
    static String nextDensity(String raw) {
        return "compact".equals(densityOf(raw))
            ? "comfortable" : "compact";
    }
    static String densityLabel(String raw) {
        return "compact".equals(densityOf(raw))
            ? "Compacta" : "Confortável";
    }

    // ---------- limite real de scroll ----------
    /**
     * Padding inferior exato (design px): respiro base +
     * apenas o que realmente sobrepoe o conteudo. Barra/
     * mini-player no fluxo do layout (celular/TV) nao soma
     * nada; sobreposto (PC, modal) soma a altura real dele
     * uma vez so. Insets do sistema/teclado so somam o que
     * passar do que ja foi consumido pelo layout.
     */
    static int scrollBottomPad(int base, int overlayBarH,
            boolean barOverlays, boolean barVisible,
            boolean fullscreen, int navInset, int imeInset,
            int consumedInset) {
        int pad = Math.max(0, base);
        if (barOverlays && barVisible && !fullscreen)
            pad += Math.max(0, overlayBarH);
        int extra = Math.max(Math.max(0, navInset),
            Math.max(0, imeInset)) - Math.max(0, consumedInset);
        if (extra > 0) pad += extra;
        return pad;
    }
    /** Maximo rolavel: conteudo + padding - viewport, nunca
     *  negativo; tela curta nao rola (sem vao). */
    static int maxScroll(int contentH, int viewportH,
            int bottomPad) {
        return Math.max(0,
            contentH + Math.max(0, bottomPad) - viewportH);
    }
    /** Alvo de rolagem do D-pad preso no limite real: ultimo
     *  item totalmente visivel, sem salto pro topo. */
    static int clampScroll(int want, int contentH,
            int viewportH, int bottomPad) {
        return Math.max(0, Math.min(want,
            maxScroll(contentH, viewportH, bottomPad)));
    }
    /**
     * Ancora de Ajustes: rebind/callback preserva o scrollY
     * salvo (preso no fim real); so abertura limpa de rota
     * volta ao topo. Restaurar antes do layout clampava em
     * 0 e o foco antigo puxava a tela pro inicio.
     */
    static int restoredScrollY(int saved, int contentH,
            int viewportH, int bottomPad, boolean cleanOpen) {
        if (cleanOpen) return 0;
        return clampScroll(saved, contentH, viewportH,
            bottomPad);
    }
    /** Rebuild de fundo espera a interacao acabar (toque,
     *  rolagem ou D-pad recentes) e nunca entra sobre modal. */
    static boolean deferRebuild(boolean modalOpen,
            boolean interacting, long lastInteractAt, long now) {
        if (modalOpen || interacting) return true;
        return lastInteractAt > 0 && now >= lastInteractAt
            && now - lastInteractAt < 900;
    }
    /** No toque, foco antigo nao manda no scroll: so foco
     *  explicito (clique/D-pad) ou TV restauram o item. */
    static boolean restoreFocus(boolean phone,
            boolean explicitFocus) {
        return !phone || explicitFocus;
    }

    // ---------- previa App | Player ----------
    static final String PREVIEW_APP = "app";
    static final String PREVIEW_PLAYER = "player";
    static String previewMode(String raw) {
        return PREVIEW_PLAYER.equals(norm(raw))
            ? PREVIEW_PLAYER : PREVIEW_APP;
    }
    /** Familia aberta no sheet escolhe a previa certa. */
    static String previewModeForFamily(String family) {
        String f = norm(family);
        if ("preset".equals(f) || "tvpreset".equals(f)
                || "pcpreset".equals(f) || "canvas".equals(f)
                || "intensity".equals(f))
            return PREVIEW_PLAYER;
        return PREVIEW_APP;
    }
    /** Stage compacto: nunca come a tela inteira. */
    static int previewStageHeight(String mode, boolean phone) {
        return PREVIEW_PLAYER.equals(previewMode(mode))
            ? (phone ? 470 : 430) : (phone ? 450 : 410);
    }
    static int previewArtHeight(String preset, boolean phone) {
        String p = presetOf(preset);
        if (COMPACTO.equals(p)) return phone ? 118 : 108;
        if (VINIL.equals(p)) return phone ? 176 : 164;
        if (AMOLED.equals(p)) return phone ? 150 : 140;
        if (EDITORIAL.equals(p) || SPLIT.equals(p))
            return phone ? 168 : 156;
        return phone ? 188 : 176;
    }
    /** Densidade visivel nos 3 cards da previa App. */
    static int previewCardHeight(String density) {
        return "compact".equals(densityOf(density)) ? 64 : 92;
    }
    static int previewCardGap(String density) {
        return "compact".equals(densityOf(density)) ? 8 : 14;
    }
    /** Player limpo: sem fila/letra/espectro empilhados. */
    static boolean previewShowsQueue(String mode) { return false; }
    static boolean previewShowsLyrics(String mode) { return false; }
    static boolean previewShowsSpectrum(String mode) { return false; }
    static boolean previewControlsCentered(String mode) { return true; }
    /** Tokens reais [fundo, superficie, card, texto, muted]
     *  de cada skin; -1/infantil usa a paleta kids. */
    static int[] skinTokens(int skin, boolean kids) {
        if (kids || skin < 0) return new int[]{
            0xFF160A2E, 0xFF1E0F3D, 0xFF2A1B4A,
            0xFFFFFFFF, 0xFFD8CCF5};
        switch (Math.max(0, Math.min(5, skin))) {
            case 1: return new int[]{0xFF000000, 0xFF0A0A0A,
                0xFF141414, 0xFFFFFFFF, 0xFFB8B8B8};
            case 2: return new int[]{0xFF101114, 0xFF15171B,
                0xFF1C1E24, 0xFFF4F4F5, 0xFFA1A1AA};
            case 3: return new int[]{0xFF0D0716, 0xFF130B22,
                0xFF1C1230, 0xFFF5F0FF, 0xFFB8A9D9};
            case 4: return new int[]{0xFF04101F, 0xFF07182B,
                0xFF0D2338, 0xFFF0F7FF, 0xFFA9C2D9};
            case 5: return new int[]{0xFF04120B, 0xFF071A10,
                0xFF0D2A1A, 0xFFF0FFF5, 0xFFA9D9BB};
            default: return new int[]{0xFF050505, 0xFF0B0B0B,
                0xFF171717, 0xFFFFFFFF, 0xFFA7A7A7};
        }
    }

    // ---------- previa ao vivo ----------
    /** Estado que a previa mostra: escolha do perfil, com
     *  infantil mandando no tema sem apagar o guardado. */
    static final class Preview {
        String preset; String coverStyle; int intensity;
        String density; int skin; int accent; boolean kids;
        String mode;
    }
    static Preview preview(String preset, String coverStyle,
            int intensity, String density, int skin,
            int accent, boolean kids) {
        return preview(preset, coverStyle, intensity,
            density, skin, accent, kids, PREVIEW_APP);
    }
    static Preview preview(String preset, String coverStyle,
            int intensity, String density, int skin,
            int accent, boolean kids, String mode) {
        Preview p = new Preview();
        p.preset = presetOf(preset);
        p.coverStyle = CoverAnimCore.styleOf(coverStyle);
        p.intensity = intensityOf(intensity);
        p.density = densityOf(density);
        p.skin = kids ? -1 : skin;
        p.accent = accent;
        p.kids = kids;
        p.mode = previewMode(mode);
        return p;
    }
    /** Assinatura da previa: muda so quando algo visual muda
     *  (sem e-mail/UID/URL), pra redesenhar na hora. */
    static String previewSig(Preview p) {
        return p.preset + "|" + p.coverStyle + "|"
            + p.intensity + "|" + p.density + "|" + p.skin
            + "|" + p.accent + "|" + (p.kids ? 1 : 0)
            + "|" + p.mode;
    }

    private static int indexOf(String[] arr, String v) {
        for (int i = 0; i < arr.length; i++)
            if (arr[i].equals(v)) return i;
        return 0;
    }
    private static String norm(String raw) {
        if (raw == null) return "";
        return raw.trim().toLowerCase(java.util.Locale.ROOT)
            .replace("á", "a").replace("à", "a")
            .replace(" ", "");
    }
}
