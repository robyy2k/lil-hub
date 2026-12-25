package com.lilgoat.jammifytv;

/**
 * Animacoes da capa dos players (Android celular/TV/Segura +
 * paridade PC em pc/cover-anim.js): logica pura, sem Android,
 * pra rodar em harness. Efeito em Ajustes > Musica >
 * "Efeito da capa": suave, flutuar, respirando, pulso,
 * parallax, brilho, inclinado ou desligado. So movimento
 * da capa contida em alta qualidade: sem video canvas,
 * sem selo e sem capa esticada em tela cheia.
 * Nivel efetivo cai sozinho: segundo plano/pressao alta de
 * memoria param, economia/internet fraca/pressao moderada
 * reduzem (sem movimento continuo), estatico desliga.
 * Generation guarda troca de faixa: resposta velha nunca
 * anima nem aplica por cima da atual. Fundo tingido pela cor
 * da capa e so gradiente (sem blur novo); fallback e tinta
 * da paleta #111018/#1B1926/#8B5CF6, nunca buraco preto.
 * Nenhuma funcao le token, URL assinada, e-mail ou UID.
 */
final class CoverAnimCore {
    private CoverAnimCore() {}

    static final String SUAVE = "suave";
    static final String FLUTUAR = "flutuar";
    static final String RESPIRANDO = "respirando";
    static final String PULSO = "pulso";
    static final String PARALLAX = "parallax";
    static final String BRILHO = "brilho";
    static final String INCLINADO = "inclinado";
    static final String AURORA = "aurora";
    static final String LOOP = "loop";
    static final String ESTATICO = "estatico";
    static final String[] STYLES = {SUAVE, FLUTUAR,
        RESPIRANDO, PULSO, PARALLAX, BRILHO, INCLINADO,
        AURORA, LOOP, ESTATICO};
    static final String[] LABELS = {
        "Suave", "Flutuar", "Zoom respirando",
        "Pulso no ritmo", "Parallax leve",
        "Brilho varrendo", "Inclinar 3D leve",
        "Aurora / Atmosfera", "Canvas / Loop",
        "Desligado"};
    static final String[] DESCRIPTIONS = {
        "Desliza e aproxima bem devagar",
        "Sobe e desce de leve, como flutuando",
        "Aproxima e afasta respirando",
        "Bate de leve no ritmo da música",
        "Desloca devagar em diagonal",
        "Um brilho passa pela capa",
        "Inclina de leve, efeito 3D discreto",
        "Luz suave acompanhando a cor da capa",
        "Arte animada em loop quando a fonte entrega; "
            + "sem ela, movimento suave na capa",
        "Capa parada, sem movimento"};

    static final int LEVEL_OFF = 0;
    static final int LEVEL_REDUCED = 1;
    static final int LEVEL_FULL = 2;

    // Paleta da casa (mesma dos Ajustes): fallback da capa.
    static final int FALLBACK_BG = 0xFF111018;
    static final int FALLBACK_CARD = 0xFF1B1926;
    static final int FALLBACK_ACCENT = 0xFF8B5CF6;

    /** Chave local por perfil: outro perfil nao herda. Fora
     *  do sync (nao entra na lista de chaves sincronizadas). */
    static String prefKey(String profilePart) {
        String p = profilePart == null || profilePart.isEmpty()
            ? "padrao" : profilePart;
        return "set_cover_style_" + p;
    }

    static String styleOf(String raw) {
        if (raw == null) return SUAVE;
        String s = raw.trim().toLowerCase(java.util.Locale.ROOT)
            .replace("á", "a").replace(" ", "");
        if ("desligado".equals(s)) return ESTATICO;
        if ("zoomrespirando".equals(s)) return RESPIRANDO;
        if ("pulsonoritmo".equals(s)) return PULSO;
        if ("parallaxleve".equals(s)) return PARALLAX;
        if ("brilhovarrendo".equals(s)) return BRILHO;
        if ("inclinar3dleve".equals(s)) return INCLINADO;
        if ("atmosfera".equals(s)) return AURORA;
        if ("canvas".equals(s) || "canvas/loop".equals(s))
            return LOOP;
        for (String st : STYLES) if (st.equals(s)) return st;
        return SUAVE;
    }

    static String nextStyle(String raw) {
        String cur = styleOf(raw);
        for (int i = 0; i < STYLES.length; i++)
            if (STYLES[i].equals(cur))
                return STYLES[(i + 1) % STYLES.length];
        return SUAVE;
    }

    static String descriptionOf(String raw) {
        String cur = styleOf(raw);
        for (int i = 0; i < STYLES.length; i++)
            if (STYLES[i].equals(cur)) return DESCRIPTIONS[i];
        return DESCRIPTIONS[0];
    }

    static String labelOf(String raw) {
        String cur = styleOf(raw);
        for (int i = 0; i < STYLES.length; i++)
            if (STYLES[i].equals(cur)) return LABELS[i];
        return LABELS[0];
    }

    /** Nivel efetivo: estatico/segundo plano/pressao alta
     *  param; economia, internet fraca ou pressao moderada
     *  reduzem; o resto e cheio. */
    static int levelOf(String style, boolean background,
            boolean memoryHigh, boolean memoryModerate,
            boolean powerSave, boolean weakNet) {
        if (ESTATICO.equals(styleOf(style))) return LEVEL_OFF;
        if (background || memoryHigh) return LEVEL_OFF;
        if (powerSave || weakNet || memoryModerate)
            return LEVEL_REDUCED;
        return LEVEL_FULL;
    }

    /** Parametros de uma superficie. */
    static final class Params {
        String style; int level;
        float scale; long springMs; float overshoot;
        long crossfadeMs;
        boolean kenBurns; long kenMs; float kenZoom;
        float kenPan; // fracao da largura (pan leve)
        boolean pulse; long pulseMs; float pulseScale;
        // Movimento generico (um ciclo = ida; volta em
        // REVERSE): escala, deslocamento em fracao do lado
        // da capa, inclinacao e brilho varrendo (-1..1).
        boolean motion; long motionMs;
        float zoomFrom, zoomTo, panX, panY;
        float rotZ, tiltY; boolean shine;
    }

    /** Pausado encolhe a capa com spring (Apple); pulso so
     *  efeito escolhido tocando em nivel cheio. Reduzido
     *  mantem crossfade curto e spring discreto, sem
     *  movimento continuo. Desligado: escala 1, sem anim. */
    static Params params(String style, int level,
            boolean playing) {
        return params(style, level, playing, 1f);
    }
    static Params params(String style, int level,
            boolean playing, float intensity) {
        Params p = new Params();
        p.style = styleOf(style);
        p.level = level;
        p.scale = 1f; p.kenZoom = 1f; p.pulseScale = 1f;
        if (level == LEVEL_OFF || ESTATICO.equals(p.style)) {
            p.level = LEVEL_OFF;
            return p;
        }
        boolean reduced = level == LEVEL_REDUCED;
        boolean pulso = PULSO.equals(p.style);
        float pauseScale = pulso ? 0.96f : 0.94f;
        p.scale = playing ? 1f
            : (reduced ? Math.max(pauseScale, 0.97f)
                : pauseScale);
        p.springMs = reduced ? 220 : (pulso ? 380 : 520);
        p.overshoot = reduced ? 0.4f : (pulso ? 1.1f : 1.6f);
        p.crossfadeMs = reduced ? 180 : (pulso ? 420 : 640);
        p.kenMs = 18000; p.kenZoom = 1.06f; p.kenPan = 0.012f;
        p.pulseMs = 2400; p.pulseScale = 1.035f;
        p.zoomFrom = 1f; p.zoomTo = 1f;
        // Movimento continuo so tocando em nivel cheio;
        // reduzido (economia/internet fraca/memoria) para o
        // loop e mantem so spring/crossfade discretos.
        p.motion = !reduced && playing;
        if (!p.motion) return p;
        if (SUAVE.equals(p.style)) {
            p.kenBurns = true;
            p.motionMs = 18000;
            p.zoomFrom = 1.01f; p.zoomTo = 1.06f;
            p.panX = 0.012f; p.panY = 0.008f;
        } else if (FLUTUAR.equals(p.style)) {
            p.motionMs = 3600;
            p.zoomFrom = 1f; p.zoomTo = 1.015f;
            p.panY = 0.014f;
        } else if (RESPIRANDO.equals(p.style)) {
            p.motionMs = 4200;
            p.zoomFrom = 1f; p.zoomTo = 1.045f;
        } else if (PULSO.equals(p.style)) {
            p.pulse = true;
            p.motionMs = 1200;
            p.zoomFrom = 1f; p.zoomTo = p.pulseScale;
        } else if (PARALLAX.equals(p.style)) {
            p.kenBurns = true;
            p.motionMs = 9000;
            p.zoomFrom = 1.05f; p.zoomTo = 1.05f;
            p.panX = 0.02f; p.panY = 0.014f;
        } else if (BRILHO.equals(p.style)) {
            p.motionMs = 3800;
            p.zoomFrom = 1.01f; p.zoomTo = 1.01f;
            p.shine = true;
        } else if (INCLINADO.equals(p.style)) {
            p.motionMs = 5200;
            p.zoomFrom = 1.02f; p.zoomTo = 1.02f;
            p.tiltY = 7f; p.rotZ = 1.2f;
        } else if (AURORA.equals(p.style)) {
            // Luz/gradiente da paleta respirando atras da
            // capa contida (sem blur): brilho lento + zoom
            // minimo. Quem desenha usa o tint da capa.
            p.motionMs = 7000;
            p.zoomFrom = 1.01f; p.zoomTo = 1.03f;
            p.shine = true;
        } else if (LOOP.equals(p.style)) {
            // Sem midia animada compativel o loop vira Ken
            // Burns local; com midia, o player toca o loop
            // por cima e este movimento fica de reserva.
            p.kenBurns = true;
            p.motionMs = 14000;
            p.zoomFrom = 1.02f; p.zoomTo = 1.07f;
            p.panX = 0.014f; p.panY = 0.010f;
        }
        float f = Math.max(0.2f, Math.min(2f, intensity));
        if (f != 1f) {
            p.zoomFrom = 1f + (p.zoomFrom - 1f) * f;
            p.zoomTo = 1f + (p.zoomTo - 1f) * f;
            p.panX *= f; p.panY *= f;
            p.pulseScale = 1f + (p.pulseScale - 1f) * f;
            p.tiltY *= f; p.rotZ *= f;
        }
        return p;
    }

    /** Generation da troca de faixa: so aplica/anima se o
     *  numero ainda for o atual E a faixa ainda for a mesma.
     *  Resposta velha e descartada sem tocar na tela. */
    static boolean isCurrent(int gen, int currentGen,
            String songId, String currentSongId) {
        return gen > 0 && gen == currentGen
            && songId != null && !songId.isEmpty()
            && songId.equals(currentSongId);
    }

    /** Sem capa ou capa que falhou: fundo tingido da paleta
     *  da casa (nunca buraco preto). Com capa: arte normal,
     *  com o fallback em cadeia de sempre por baixo. */
    static String coverDecision(boolean hasImage,
            boolean loadFailed) {
        return hasImage && !loadFailed
            ? "art" : "tint-fallback";
    }

    /** Tinta do fundo a partir da cor da capa: mistura com a
     *  base #111018, so cor solida/gradiente, sem blur. */
    static int tint(int coverColor) {
        int r = mixChan(0x11, (coverColor >> 16) & 0xFF);
        int g = mixChan(0x10, (coverColor >> 8) & 0xFF);
        int b = mixChan(0x18, coverColor & 0xFF);
        return 0xFF000000 | (r << 16) | (g << 8) | b;
    }

    private static int mixChan(int base, int v) {
        return Math.round(base + (v - base) * 0.45f);
    }
}
