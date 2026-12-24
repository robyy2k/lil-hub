package com.lilgoat.jammifytv;

import java.util.ArrayList;
import java.util.List;

/**
 * Logica pura das patch notes (sem Android): notas por
 * versao vindas de assets/patch-notes.json, mostradas uma
 * unica vez na primeira abertura apos atualizar. Versao
 * sem notas cadastradas nao mostra nada; versao ja vista
 * nao repete.
 */
final class PatchNotesCore {
    private PatchNotesCore() {}

    static class Item {
        String icon = "";
        String title = "";
        String text = "";
    }

    static class Notes {
        String version = "";
        String title = "";
        final List<Item> items = new ArrayList<>();
    }

    /** "2.37.62-androidtv" -> "2.37.62". */
    static String cleanVersion(String v) {
        return UpdateCore.cleanVersion(v);
    }

    static boolean shouldShow(String installed, String seen,
                              Notes notes) {
        if (notes == null || notes.items.isEmpty()) return false;
        String inst = cleanVersion(installed);
        if (inst.isEmpty()) return false;
        if (!inst.equals(cleanVersion(notes.version)))
            return false;
        return !inst.equals(cleanVersion(seen));
    }

    /** Resumo curto do aviso de atualizacao: ate 3 itens. */
    static String shortSummary(Notes notes) {
        if (notes == null) return "";
        StringBuilder b = new StringBuilder();
        int n = Math.min(3, notes.items.size());
        for (int i = 0; i < n; i++) {
            Item it = notes.items.get(i);
            if (b.length() > 0) b.append('\n');
            b.append("• ").append(it.title);
        }
        return b.toString();
    }
}
