package com.lilgoat.jammifytv;

/**
 * Logica pura do editor de perfil (criar/editar), sem Android:
 * rascunho pendente, validacao de nome, selecao de avatar/cor e
 * navegacao da grade no D-pad. Nada aqui grava: o modal so chama
 * Taste ao Salvar; Cancelar/Voltar descarta o rascunho inteiro
 * (inclusive foto recem-escolhida na galeria).
 *
 * Regra central (isolamento): criar perfil NAO troca o perfil
 * ativo e editar outro perfil tambem nao. Quem esta usando
 * continua usando; sessao Connect, fila e sync do perfil atual
 * nao sao tocados. Trocar de perfil e acao explicita separada
 * (lista de perfis / "Quem esta assistindo?").
 */
final class ProfileEditorCore {
    static final int MAX_NAME = 24;
    static final int GRID_COLS = 4;

    private ProfileEditorCore() {}

    /** Nome limpo igual ao Taste: apara e corta em 24. */
    static String cleanName(String name) {
        String clean = name == null ? "" : name.trim();
        if (clean.length() > MAX_NAME)
            clean = clean.substring(0, MAX_NAME).trim();
        return clean;
    }

    static boolean validName(String name) {
        return !cleanName(name).isEmpty();
    }

    /** Indice de cor sempre dentro da paleta (0 se invalido). */
    static int clampColor(int idx, int count) {
        if (count <= 0 || idx < 0 || idx >= count) return 0;
        return idx;
    }

    /**
     * Avatar guardavel: "" (inicial), "preset:<id conhecido>",
     * data URI de foto ou "tmdbimg:<url image.tmdb.org>|<rotulo>"
     * do catalogo de personagens (AvatarCatalogCore, allowlist
     * estrita de host). Qualquer outro valor (sync/backup de
     * outra versao) volta pra inicial em vez de virar caminho
     * ou URL estranha.
     */
    static String normalizeAvatar(String avatar, String[] presetIds) {
        if (avatar == null || avatar.isEmpty()) return "";
        if (avatar.startsWith("data:image")) return avatar;
        if (AvatarCatalogCore.isStored(avatar)) return avatar;
        if (avatar.startsWith("preset:") && presetIds != null) {
            String id = avatar.substring(7);
            for (String known : presetIds)
                if (known != null && known.equals(id)) return avatar;
        }
        return "";
    }

    static boolean isPreset(String avatar) {
        return avatar != null && avatar.startsWith("preset:");
    }

    static boolean isGalleryPhoto(String avatar) {
        return avatar != null && avatar.startsWith("data:image");
    }

    /** Excluir so existe editando perfil real, com outro sobrando. */
    static boolean canDelete(String editingId, int profileCount,
            String guestId) {
        return editingId != null && !editingId.isEmpty()
            && !editingId.equals(guestId) && profileCount > 1;
    }

    /**
     * Proxima celula da grade no D-pad, com trava nas bordas:
     * esquerda na 1a coluna fica (nao pula pra previa/nome),
     * direita na ultima fica, cima/baixo respeitam a coluna e
     * a ultima fileira incompleta cai na ultima celula.
     * Retorna -1 quando o movimento sai da grade (quem chama
     * decide a zona seguinte: nome acima, cores abaixo).
     */
    static int gridMove(int index, int dRow, int dCol,
            int cols, int count) {
        if (cols <= 0 || count <= 0) return -1;
        if (index < 0 || index >= count) index = 0;
        int row = index / cols, col = index % cols;
        int rows = (count + cols - 1) / cols;
        if (dCol != 0) {
            int nextCol = col + (dCol > 0 ? 1 : -1);
            if (nextCol < 0 || nextCol >= cols) return index;
            int next = row * cols + nextCol;
            return next < count ? next : index;
        }
        if (dRow != 0) {
            int nextRow = row + (dRow > 0 ? 1 : -1);
            if (nextRow < 0 || nextRow >= rows) return -1;
            int next = nextRow * cols + col;
            return Math.min(next, count - 1);
        }
        return index;
    }

    /** Rascunho do modal: so vira perfil ao Salvar. */
    static final class Draft {
        /** null = criando; senao id do perfil editado. */
        final String editingId;
        /** Perfil ativo quando o modal abriu (nunca muda aqui). */
        final String activeIdAtOpen;
        String name;
        int colorIdx;
        String avatar;
        /** Perfil infantil (restricao) no rascunho. */
        boolean kids;
        /** Flag como estava ao abrir (pra exigir PIN na troca). */
        final boolean kidsAtOpen;

        Draft(String editingId, String activeIdAtOpen, String name,
                int colorIdx, String avatar, int colorCount,
                String[] presetIds) {
            this(editingId, activeIdAtOpen, name, colorIdx, avatar,
                colorCount, presetIds, false);
        }

        Draft(String editingId, String activeIdAtOpen, String name,
                int colorIdx, String avatar, int colorCount,
                String[] presetIds, boolean kids) {
            this.editingId = editingId;
            this.activeIdAtOpen = activeIdAtOpen == null
                ? "" : activeIdAtOpen;
            this.name = name == null ? "" : name;
            this.colorIdx = clampColor(colorIdx, colorCount);
            this.avatar = normalizeAvatar(avatar, presetIds);
            this.kids = kids;
            this.kidsAtOpen = kids;
        }

        /** Restricao mudou no rascunho (exige PIN pra salvar). */
        boolean kidsChanged() { return kids != kidsAtOpen; }

        boolean creating() { return editingId == null; }

        boolean editingActive() {
            return editingId != null
                && editingId.equals(activeIdAtOpen);
        }

        boolean editingOther() {
            return editingId != null && !editingActive();
        }

        /**
         * Salvar (criar ou editar) nunca troca o perfil ativo:
         * o ativo depois do Salvar e o mesmo de quando abriu.
         */
        String activeAfterSave() { return activeIdAtOpen; }

        boolean valid() { return validName(name); }

        String cleanName() { return ProfileEditorCore.cleanName(name); }

        void selectInitial() { avatar = ""; }

        void selectPreset(String presetId) {
            avatar = presetId == null || presetId.isEmpty()
                ? "" : "preset:" + presetId;
        }

        /** Foto da galeria entra no rascunho; so grava ao Salvar. */
        void selectGalleryPhoto(String dataUri) {
            if (isGalleryPhoto(dataUri)) avatar = dataUri;
        }

        /**
         * Personagem do catalogo remoto: so entra URL TMDB que
         * passa na allowlist; rotulo viaja junto pra previa e
         * lista mostrarem quem e sem nova busca.
         */
        void selectRemote(String url, String label) {
            String value = AvatarCatalogCore.encode(url, label);
            if (!value.isEmpty()) avatar = value;
        }

        void selectColor(int idx, int colorCount) {
            colorIdx = clampColor(idx, colorCount);
        }

        boolean avatarSelected(String value) {
            return avatar.equals(value == null ? "" : value);
        }
    }
}
