package com.lilgoat.jammifytv;

/** Logica pura do foco D-pad de Ajustes e do painel de
 * atualizacao na TV. Sem Android: harness exercita as decisoes
 * que MainActivity/UpdateChecker aplicam nas Views reais. */
final class TvSettingsUpdateCore {
    private TvSettingsUpdateCore() {}

    static final int UPDATE_IDLE = 0;
    static final int UPDATE_CHECKING = 1;
    static final int UPDATE_CURRENT = 2;
    static final int UPDATE_AVAILABLE = 3;
    static final int UPDATE_DOWNLOADING = 4;
    static final int UPDATE_READY = 5;
    static final int UPDATE_ERROR = 6;
    static final int UPDATE_PERMISSION = 7;
    static final int UPDATE_INSTALLING = 8;

    /** Rebuild de Ajustes vindo de listener/tick nunca pode
     * substituir um modal que esta por cima (atualizacao,
     * login, editor). Ele fica pendente ate o modal fechar. */
    static boolean deferSettingsRebuild(boolean overlayVisible,
            String overlayKind) {
        return overlayVisible
            && !"settingsMenu".equals(overlayKind == null
                ? "" : overlayKind);
    }

    /** Tag que deve receber foco apos rebuild: pedido explicito
     * da acao, depois ultimo item realmente focado, depois
     * categoria de origem. Nunca "primeiro da tela" se existe
     * memoria valida. */
    static String restoreFocusTag(String requested, String lastFocused,
            String categoryTag) {
        if (requested != null && !requested.isEmpty()) return requested;
        if (lastFocused != null && !lastFocused.isEmpty())
            return lastFocused;
        return categoryTag == null ? "" : categoryTag;
    }

    /** Vizinho numa cadeia vertical deterministica. Nas bordas
     * fica no proprio item: descer no fim nao volta ao topo. */
    static int chainNeighbor(int index, int count, int delta) {
        if (count <= 0) return -1;
        if (index < 0) return delta < 0 ? count - 1 : 0;
        int next = index + delta;
        if (next < 0) return 0;
        if (next >= count) return count - 1;
        return next;
    }

    /** Grade de categorias: esquerda/direita dentro da fileira,
     * cima/baixo mesma coluna. Borda fica no item (ou -1 para
     * esquerda da primeira coluna cair no painel da conta). */
    static int gridNeighbor(int index, int count, int cols,
            int dx, int dy) {
        if (count <= 0 || cols <= 0 || index < 0 || index >= count)
            return -1;
        int col = index % cols;
        if (dx < 0) return col == 0 ? -1 : index - 1;
        if (dx > 0) {
            int next = index + 1;
            return col == cols - 1 || next >= count ? index : next;
        }
        if (dy < 0) return index - cols < 0 ? index : index - cols;
        if (dy > 0) return index + cols >= count ? index : index + cols;
        return index;
    }

    /** Uma acao de atualizacao por vez: clique repetido nao
     * abre outra checagem/download/instalacao. */
    static boolean updateActionBusy(int state) {
        return state == UPDATE_CHECKING
            || state == UPDATE_DOWNLOADING
            || state == UPDATE_INSTALLING;
    }

    static boolean canStartCheck(int state) {
        return !updateActionBusy(state);
    }
    static boolean canStartDownload(int state) {
        return state == UPDATE_AVAILABLE || state == UPDATE_ERROR;
    }
    static boolean canStartInstall(int state) {
        return state == UPDATE_READY || state == UPDATE_PERMISSION
            || state == UPDATE_ERROR;
    }

    /** Resultado atrasado de uma sessao fechada/reiniciada nao
     * reabre painel nem troca o estado atual. */
    static boolean acceptUpdateResult(int session, int currentSession,
            boolean panelDismissed) {
        return session == currentSession && !panelDismissed;
    }

    /** Home agrupada: pos[i] = {fileira visual, coluna}.
     * Esquerda/direita so dentro da fileira; cima/baixo cai
     * na coluna mais perto da fileira vizinha (grupos tem
     * quantidades diferentes de cards, fileira de 1 card
     * largo e coluna 0). Borda fica no proprio card. */
    static int groupedNeighbor(int[][] pos, int index,
            int dx, int dy) {
        if (pos == null || index < 0 || index >= pos.length
                || pos[index] == null || pos[index].length < 2)
            return index;
        int row = pos[index][0], col = pos[index][1];
        if (dx != 0) {
            for (int i = 0; i < pos.length; i++)
                if (pos[i] != null && pos[i].length >= 2
                        && pos[i][0] == row
                        && pos[i][1] == col + dx) return i;
            return index;
        }
        if (dy != 0) {
            int best = index, bestDist = Integer.MAX_VALUE;
            for (int i = 0; i < pos.length; i++) {
                if (pos[i] == null || pos[i].length < 2
                        || pos[i][0] != row + dy) continue;
                int dist = Math.abs(pos[i][1] - col);
                if (dist < bestDist || (dist == bestDist
                        && pos[i][1] < pos[best][1])) {
                    best = i; bestDist = dist;
                }
            }
            return best;
        }
        return index;
    }

    static String updateStateTitle(int state) {
        switch (state) {
            case UPDATE_CHECKING: return "Verificando atualização…";
            case UPDATE_CURRENT:
                return "Versão atual já instalada";
            case UPDATE_AVAILABLE: return "Nova versão disponível";
            case UPDATE_DOWNLOADING: return "Baixando…";
            case UPDATE_READY: return "Pronto para instalar";
            case UPDATE_ERROR: return "Não consegui atualizar";
            case UPDATE_PERMISSION:
                return "Falta uma permissão do aparelho";
            case UPDATE_INSTALLING: return "Abrindo o instalador…";
            default: return "Atualização";
        }
    }

    /** Causa curta e honesta, sem URL/token/detalhe interno. */
    static String friendlyUpdateError(String raw) {
        String s = raw == null ? "" : raw.toLowerCase(
            java.util.Locale.ROOT);
        if (s.contains("http 403") || s.contains("http 429"))
            return "O servidor de atualização recusou o pedido agora. "
                + "Espere um pouco e tente novamente.";
        if (s.contains("http "))
            return "O servidor de atualização respondeu com erro. "
                + "Tente novamente mais tarde.";
        if (s.contains("fonte") || s.contains("host")
                || s.contains("https") || s.contains("ssl")
                || s.contains("certificate"))
            return "A fonte da atualização não passou na conferência "
                + "de segurança. Nada foi baixado.";
        if (s.contains("arquivo") || s.contains("asset")
                || s.contains("edicao") || s.contains("edição"))
            return "Não achei o arquivo certo para esta edição do "
                + "Lil Hub nesta versão.";
        if (s.contains("manifesto") || s.contains("json")
                || s.contains("versao") || s.contains("versão"))
            return "A resposta da atualização veio incompleta. "
                + "Tente novamente mais tarde.";
        if (s.contains("espaco") || s.contains("espaço")
                || s.contains("no space"))
            return "Falta espaço livre no aparelho para baixar a "
                + "atualização.";
        if (s.contains("instalador") || s.contains("fileprovider")
                || s.contains("activitynotfound"))
            return "O aparelho não abriu a tela de instalação. "
                + "Tente novamente.";
        return "Confira sua internet e tente novamente. "
            + "Nada foi instalado.";
    }
}
