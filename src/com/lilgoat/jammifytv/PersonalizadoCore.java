package com.lilgoat.jammifytv;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Logica pura do Personalizado do Droppi Cine (sem Android):
 * qualidade da fonte pelo rotulo e agrupamento por
 * lingua+qualidade. Quem escolhe 1080p so tenta 1080p:
 * o failover roda dentro da lista filtrada daqui, nunca
 * cai pra outra qualidade ou lingua sozinho.
 */
final class PersonalizadoCore {
    private PersonalizadoCore() {}

    static final String[] QUALITY_ORDER = {
        "4K", "1080p", "720p", "480p", "1440p", "360p",
        "Não informada"};

    /** Qualidade pelo rotulo (nome+titulo da fonte). */
    static String qualityOf(String label) {
        String x = " " + (label == null ? "" : label
            .toLowerCase(Locale.ROOT)
            .replaceAll("[^a-z0-9]+", " ")) + " ";
        if (x.contains(" 2160p ") || x.contains(" 2160 ")
                || x.contains(" 4k ") || x.contains(" uhd "))
            return "4K";
        if (x.contains(" 1440p ") || x.contains(" 1440 ")
                || x.contains(" qhd "))
            return "1440p";
        if (x.contains(" 1080p ") || x.contains(" 1080 ")
                || x.contains(" full hd ") || x.contains(" fhd "))
            return "1080p";
        if (x.contains(" 720p ") || x.contains(" 720 "))
            return "720p";
        if (x.contains(" 480p ") || x.contains(" 480 ")
                || x.contains(" sd "))
            return "480p";
        if (x.contains(" 360p ") || x.contains(" 360 "))
            return "360p";
        return "Não informada";
    }

    static int qualityRank(String quality) {
        for (int i = 0; i < QUALITY_ORDER.length; i++)
            if (QUALITY_ORDER[i].equals(quality)) return i;
        return QUALITY_ORDER.length;
    }

    /** Indices das fontes da mesma qualidade, na ordem dada. */
    static List<Integer> sameQualityIndices(
            List<String> qualities, String wanted) {
        List<Integer> out = new ArrayList<>();
        if (qualities == null) return out;
        for (int i = 0; i < qualities.size(); i++)
            if (wanted != null && wanted.equals(qualities.get(i)))
                out.add(i);
        return out;
    }

    /**
     * Ordem de tentativa do grupo: a fonte apertada primeiro,
     * depois as outras da mesma qualidade na ordem da lista.
     * Devolve indices na lista original.
     */
    static List<Integer> tryOrder(List<String> qualities,
                                  int clicked) {
        List<Integer> out = new ArrayList<>();
        if (qualities == null || clicked < 0
                || clicked >= qualities.size()) return out;
        String wanted = qualities.get(clicked);
        out.add(clicked);
        for (int i : sameQualityIndices(qualities, wanted))
            if (i != clicked) out.add(i);
        return out;
    }

    /** Mensagem quando o grupo inteiro falha. */
    static String groupFailedMessage(String quality,
                                     boolean legendado) {
        String q = quality == null || quality.isEmpty()
            ? "Não informada" : quality;
        String lang = legendado ? "legendadas" : "dubladas";
        if ("Não informada".equals(q))
            return "As fontes " + lang + " sem qualidade "
                + "informada não funcionaram. Teste outra "
                + "qualidade na lista.";
        return "As fontes " + lang + " em " + q
            + " não funcionaram. Teste outra qualidade "
            + "na lista.";
    }
}
