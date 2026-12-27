package com.lilgoat.jammifytv;

import android.app.AlertDialog;
import android.content.DialogInterface;
import android.graphics.Color;
import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/**
 * Criar/editar perfil estilo Netflix, celular e projetor (HY320):
 * previa grande, nome, grade de avatares (inicial/cor, fotos
 * prontas e galeria) e cores, num modal so.
 *
 * Tudo e rascunho (ProfileEditorCore.Draft): nada grava ate
 * Salvar. Cancelar, toque fora e Voltar descartam sem salvar --
 * inclusive foto recem-escolhida na galeria. Criar nao troca o
 * perfil ativo e editar outro perfil tambem nao: sessao Connect,
 * fila e sync de quem esta usando ficam intactos. Perfil
 * infantil e extensao do rascunho (flag + PIN local): ligar/
 * desligar a restricao e apagar perfil infantil pedem o PIN;
 * criar/editar continua sem trocar o ativo.
 *
 * D-pad previsivel: nome -> grade (4x2, trava nas bordas) ->
 * catalogo de personagens (AvatarPicker, manifest TMDB) ->
 * cores -> infantil/PIN -> botoes, com nextFocus explicito.
 * Foco e anel branco (focusable); selecionado e anel verde +
 * selo de check, pra nao confundir "onde estou" com "o que
 * escolhi". Textos curtos: estado (ativo/infantil/PIN neste
 * aparelho) vai em selos e linhas de estado, nao em paragrafo.
 * Infantil ligado veste o editor de cores vivas e cantos bem
 * arredondados (sem blur); o PIN nunca aparece, so o estado
 * dele neste aparelho.
 */
class ProfileEditor {
    final MainActivity a;

    ProfileEditorCore.Draft draft;
    String returnFocusTag;
    boolean wasSettingsDetail;

    LinearLayout panelView;
    FrameLayout previewRing;
    FrameLayout previewHost;
    TextView previewName;
    TextView previewSub;
    TextView previewPill;
    EditText nameField;
    TextView nameHint;
    TextView avatarSelLabel;
    TextView colorSelLabel;
    TextView saveBtn;
    TextView cancelBtn;
    TextView deleteBtn;
    TextView moreAvatarsBtn;
    AvatarPicker avatarPicker;
    LinearLayout kidsPanel;
    TextView kidsStatePill;
    TextView kidsPinState;
    TextView kidsBtn;
    TextView kidsPinBtn;
    // Tema infantil aplicado por ultimo (evita recriar fundo a
    // cada tecla do nome, que chama refresh()).
    boolean themeKidsApplied;
    int themeColorApplied = -1;

    // Cores vivas do tema infantil (locais a este editor).
    static final int KIDS_VIOLET = 0xFF7C3AED;
    static final int KIDS_AMBER = 0xFFF59E0B;
    static final int KIDS_PANEL_A = 0xFF2A1454;
    static final int KIDS_PANEL_B = 0xFF0B3B4D;

    // Celulas da grade: 0 inicial, 1..6 presets, 7 galeria.
    final List<View> gridCells = new ArrayList<View>();
    final List<FrameLayout> gridRings = new ArrayList<FrameLayout>();
    final List<FrameLayout> gridHosts = new ArrayList<FrameLayout>();
    final List<TextView> gridBadges = new ArrayList<TextView>();
    final List<TextView> gridLabels = new ArrayList<TextView>();
    final List<View> colorCells = new ArrayList<View>();
    final List<FrameLayout> colorRings = new ArrayList<FrameLayout>();
    final List<TextView> colorChecks = new ArrayList<TextView>();

    ProfileEditor(MainActivity a) { this.a = a; }

    static String[] presetIds() {
        String[] ids = new String[MainActivity.AVATAR_PRESETS.length];
        for (int i = 0; i < ids.length; i++)
            ids[i] = MainActivity.AVATAR_PRESETS[i][0];
        return ids;
    }

    /** editingId null = criar; returnTag = foco ao voltar. */
    void open(String editingId, String returnTag) {
        String[] prof = null;
        if (editingId != null)
            for (String[] p : a.taste.profiles())
                if (p[0].equals(editingId)) prof = p;
        if (editingId != null && prof == null) {
            a.toast("Este perfil não está mais aqui.");
            return;
        }
        int colorIdx = prof == null
            ? a.taste.profiles().size() % Taste.PROFILE_COLORS.length
            : parseColor(prof[2]);
        draft = new ProfileEditorCore.Draft(editingId,
            a.taste.profileId(),
            prof == null ? "" : prof[1], colorIdx,
            prof == null ? "" : (prof.length > 3 ? prof[3] : ""),
            Taste.PROFILE_COLORS.length, presetIds(),
            prof != null && prof.length > 4
                && "1".equals(prof[4]));
        returnFocusTag = returnTag;
        wasSettingsDetail = a.settingsDetailOpen;
        // Artes do catalogo baixando em paralelo enquanto a
        // pessoa edita: abrir o picker ja encontra tudo no
        // disco/memoria, sem espera por celula.
        AvatarPicker.prefetchAll(a, true);
        build();
    }

    int parseColor(String raw) {
        try { return Integer.parseInt(raw); }
        catch (Exception ignored) { return 0; }
    }

    boolean isOpen() {
        return draft != null
            && "profileEditor".equals(a.overlayKind);
    }

    AvatarPicker avatarPicker() {
        if (avatarPicker == null)
            avatarPicker = new AvatarPicker(a, this);
        return avatarPicker;
    }

    /** Voltar do catalogo: editor de volta, rascunho intacto. */
    void closeAvatarPicker() {
        avatarPicker().close();
    }

    /** Voltar/toque fora/Cancelar: descarta o rascunho. */
    void cancel() {
        if (draft == null) return;
        finish(returnFocusTag);
    }

    void finish(String focusTag) {
        draft = null;
        a.closeOverlay();
        if (wasSettingsDetail || "settings".equals(a.screen)) {
            a.settingsFocusTag = focusTag;
            a.showSettings();
        }
    }

    // ---------- construcao ----------

    void build() {
        gridCells.clear(); gridRings.clear(); gridHosts.clear();
        gridBadges.clear(); gridLabels.clear();
        colorCells.clear(); colorRings.clear(); colorChecks.clear();
        deleteBtn = null;

        FrameLayout fr = new FrameLayout(a);
        fr.setBackgroundColor(0xE6000000);
        fr.setClickable(true);
        fr.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { cancel(); }
        });

        LinearLayout panel = a.col();
        panelView = panel;
        themeKidsApplied = false;
        themeColorApplied = -1;
        panel.setBackground(a.roundStroke(MainActivity.CARD, 28,
            MainActivity.CARD2, 2));
        panel.setClickable(true);
        panel.setFocusable(true);
        panel.setFocusableInTouchMode(true);
        if (a.PHONE) a.pad(panel, 36, 30, 36, 30);
        else a.pad(panel, 44, 26, 44, 24);

        ScrollView scroll = new MainActivity.FocusScrollView(a, !a.PHONE);
        scroll.setVerticalScrollBarEnabled(false);
        scroll.setClipChildren(false);
        scroll.setClipToPadding(false);
        LinearLayout inner = a.col();
        scroll.addView(inner, new ViewGroup.LayoutParams(-1, -2));
        if (a.PHONE) {
            panel.addView(scroll,
                new LinearLayout.LayoutParams(-1, -1));
        } else {
            // TV: scroll ocupa o meio e o rodape com
            // Cancelar/Criar fica fixo embaixo, sempre
            // visivel (antes os botoes caiam pra fora da
            // tela, depois do painel infantil).
            LinearLayout.LayoutParams slp =
                new LinearLayout.LayoutParams(-1, 0);
            slp.weight = 1;
            panel.addView(scroll, slp);
        }

        // Cabecalho
        inner.addView(a.tv(draft.creating()
            ? "Criar perfil" : "Editar perfil",
            a.PHONE ? 30 : 34, MainActivity.TXT, true));
        String sub = draft.creating()
            ? "Gosto e fila próprios. Não troca o perfil em uso."
            : draft.editingActive()
                ? "Perfil em uso. Salvar não para a reprodução."
                : "Editar não troca o perfil em uso.";
        TextView subTv = a.tv(sub, 14, MainActivity.MUT, false);
        subTv.setMaxLines(1);
        subTv.setEllipsize(android.text.TextUtils.TruncateAt.END);
        inner.addView(subTv, a.lpM(-1, -2, 0, 8, 0, a.PHONE ? 24 : 20));

        LinearLayout body = a.PHONE ? a.col() : a.row();
        inner.addView(body, new LinearLayout.LayoutParams(-1, -2));
        body.addView(previewColumn(),
            a.PHONE ? new LinearLayout.LayoutParams(-1, -2)
                    : a.lp(a.s(300), -2));
        LinearLayout form = formColumn();
        if (a.PHONE) body.addView(form, a.lpM(-1, -2, 0, 28, 0, 0));
        else {
            body.addView(form, a.lpM(0, -2, 36, 0, 0, 0));
            ((LinearLayout.LayoutParams) form.getLayoutParams()).weight = 1;
        }

        if (a.PHONE) {
            inner.addView(buttonsRow(),
                a.lpM(-1, -2, 0, 26, 0, 0));
        } else {
            panel.addView(buttonsRow(),
                a.lpM(-1, -2, 0, 18, 0, 0));
        }
        if (a.PHONE && deleteBtn != null)
            inner.addView(deleteBtn, a.lpM(-1, -2, 0, 18, 0, 0));

        FrameLayout.LayoutParams mp = new FrameLayout.LayoutParams(
            a.PHONE ? -1 : a.s(1360), a.PHONE ? -1 : a.s(960));
        if (a.PHONE) mp.setMargins(a.s(24), a.s(28), a.s(24), a.s(28));
        mp.gravity = Gravity.CENTER;
        fr.addView(panel, mp);
        a.overlayKind = "profileEditor";
        a.showOverlay(fr);
        refresh();
        wireFocus();
        if (a.PHONE) {
            // Sem teclado abrindo sozinho ao entrar no modal.
            panel.requestFocus();
        } else {
            final View target = draft.creating()
                ? nameField : gridCells.get(selectedGridIndex());
            a.ui.post(new Runnable() { public void run() {
                if (isOpen()) target.requestFocus();
            }});
        }
    }

    LinearLayout previewColumn() {
        LinearLayout col = a.col();
        col.setGravity(Gravity.CENTER_HORIZONTAL);
        int size = a.PHONE ? 172 : 176;
        previewRing = new FrameLayout(a);
        a.pad(previewRing, 8, 8, 8, 8);
        previewHost = new FrameLayout(a);
        previewRing.addView(previewHost,
            new FrameLayout.LayoutParams(a.s(size), a.s(size)));
        col.addView(previewRing, new LinearLayout.LayoutParams(
            a.s(size + 16), a.s(size + 16)));
        previewName = a.tv("", a.PHONE ? 22 : 25,
            MainActivity.TXT, true);
        previewName.setGravity(Gravity.CENTER);
        previewName.setMaxLines(1);
        previewName.setEllipsize(
            android.text.TextUtils.TruncateAt.END);
        col.addView(previewName,
            a.lpM(a.PHONE ? -1 : a.s(300), -2, 0, 14, 0, 0));
        previewSub = a.tv("", 13, MainActivity.MUT, false);
        previewSub.setGravity(Gravity.CENTER);
        previewSub.setMaxLines(1);
        previewSub.setEllipsize(
            android.text.TextUtils.TruncateAt.END);
        col.addView(previewSub,
            a.lpM(a.PHONE ? -1 : a.s(300), -2, 0, 6, 0, 0));
        // Selo de estado; refresh() troca pra Infantil (ambar)
        // quando a restricao esta ligada no rascunho.
        previewPill = a.tv("", 12, MainActivity.GREEN, true);
        previewPill.setGravity(Gravity.CENTER);
        previewPill.setMaxLines(1);
        a.pad(previewPill, 22, 9, 22, 9);
        col.addView(previewPill, a.lpM(-2, -2, 0, 16, 0, 0));
        return col;
    }

    LinearLayout formColumn() {
        LinearLayout form = a.col();

        form.addView(a.tv("Nome", 14, MainActivity.TXT, true));
        nameField = new EditText(a);
        nameField.setId(View.generateViewId());
        nameField.setHint("Nome do perfil");
        nameField.setHintTextColor(0xFFB8B8B8);
        nameField.setTextColor(MainActivity.TXT);
        nameField.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX,
            17 * a.S * 1.9f);
        nameField.setSingleLine(true);
        nameField.setInputType(InputType.TYPE_CLASS_TEXT
            | InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        nameField.setImeOptions(
            android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
        nameField.setFilters(new InputFilter[]{
            new InputFilter.LengthFilter(ProfileEditorCore.MAX_NAME)});
        nameField.setBackground(a.roundStroke(0x1AFFFFFF, 18,
            0x59FFFFFF, 2));
        a.pad(nameField, 24, a.PHONE ? 16 : 12, 24, a.PHONE ? 16 : 12);
        nameField.setText(draft.name);
        nameField.setSelection(nameField.getText().length());
        nameField.setOnFocusChangeListener(
            new View.OnFocusChangeListener() {
                public void onFocusChange(View v, boolean focused) {
                    v.setBackground(a.roundStroke(0x1AFFFFFF, 18,
                        focused ? MainActivity.GREEN : 0x59FFFFFF,
                        focused ? 3 : 2));
                }});
        nameField.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence c, int s,
                    int n, int after) {}
            public void onTextChanged(CharSequence c, int s,
                    int before, int n) {}
            public void afterTextChanged(Editable e) {
                if (draft == null) return;
                draft.name = e.toString();
                if (draft.valid()) setNameHint(false);
                refresh();
            }});
        form.addView(nameField, a.lpM(-1, -2, 0, 10, 0, 0));
        nameHint = a.tv("", 12, MainActivity.MUT, false);
        setNameHint(false);
        form.addView(nameHint, a.lpM(-1, -2, 2, 6, 0, a.PHONE ? 18 : 12));

        LinearLayout avatarHead = a.row();
        avatarHead.setGravity(Gravity.CENTER_VERTICAL);
        avatarHead.addView(a.tv("Avatar", 14, MainActivity.TXT, true));
        avatarSelLabel = a.tv("", 13, MainActivity.MUT, false);
        avatarSelLabel.setGravity(Gravity.RIGHT);
        avatarHead.addView(avatarSelLabel, a.lpM(0, -2, 16, 0, 0, 0));
        ((LinearLayout.LayoutParams)
            avatarSelLabel.getLayoutParams()).weight = 1;
        form.addView(avatarHead, a.lpM(-1, -2, 0, 0, 0, 10));
        form.addView(avatarGrid());
        // Catalogo de personagens (192, categorias e
        // busca): abre por cima sem perder o rascunho; escolher
        // la volta pra ca com a previa atualizada. Rotulo sai
        // no refresh() (infantil ve so animacao e familia).
        moreAvatarsBtn = a.tv("", 15, MainActivity.TXT, true);
        moreAvatarsBtn.setId(View.generateViewId());
        moreAvatarsBtn.setGravity(Gravity.CENTER);
        moreAvatarsBtn.setMaxLines(1);
        moreAvatarsBtn.setEllipsize(
            android.text.TextUtils.TruncateAt.END);
        a.pad(moreAvatarsBtn, 28, 16, 28, 16);
        moreAvatarsBtn.setBackground(a.roundStroke(
            MainActivity.CARD2, 40, MainActivity.GREEN, 2));
        a.focusable(moreAvatarsBtn, MainActivity.CARD2, 40);
        moreAvatarsBtn.setOnClickListener(
            new View.OnClickListener() {
                public void onClick(View v) {
                    avatarPicker().open();
                }});
        form.addView(moreAvatarsBtn,
            a.lpM(-1, -2, 0, a.PHONE ? 18 : 14, 0, 0));

        LinearLayout colorHead = a.row();
        colorHead.setGravity(Gravity.CENTER_VERTICAL);
        colorHead.addView(a.tv("Cor do avatar", 14,
            MainActivity.TXT, true));
        colorSelLabel = a.tv("", 13, MainActivity.MUT, false);
        colorSelLabel.setGravity(Gravity.RIGHT);
        colorHead.addView(colorSelLabel, a.lpM(0, -2, 16, 0, 0, 0));
        ((LinearLayout.LayoutParams)
            colorSelLabel.getLayoutParams()).weight = 1;
        form.addView(colorHead, a.lpM(-1, -2, 0, a.PHONE ? 20 : 14, 0, 6));
        form.addView(colorRow());

        // Perfil infantil + PIN num painel proprio, sempre
        // visivel: titulo + selo LIGADO/DESLIGADO, regra curta,
        // estado do PIN neste aparelho e as duas acoes (ligar/
        // desligar, definir/trocar PIN). A flag e rascunho; o
        // PIN e pedido ao Salvar quando a restricao muda, ou
        // definido no passo seguinte a criacao. Sem trocar o
        // perfil ativo, como o resto. Fundo dos botoes e fixo
        // (focusable captura o fundo); quem muda de cor com o
        // estado e o painel/selos, que nao recebem foco.
        kidsPanel = a.col();
        a.pad(kidsPanel, 24, a.PHONE ? 20 : 14, 24, a.PHONE ? 20 : 14);
        LinearLayout kidsHead = a.row();
        kidsHead.setGravity(Gravity.CENTER_VERTICAL);
        TextView kidsTitle = a.tv("{lock}  Perfil infantil",
            16, MainActivity.TXT, true);
        kidsHead.addView(kidsTitle);
        View kidsSpacer = new View(a);
        kidsHead.addView(kidsSpacer, a.lpM(0, 1, 12, 0, 12, 0));
        ((LinearLayout.LayoutParams)
            kidsSpacer.getLayoutParams()).weight = 1;
        kidsStatePill = a.tv("", 12, MainActivity.MUT, true);
        kidsStatePill.setGravity(Gravity.CENTER);
        kidsStatePill.setMaxLines(1);
        a.pad(kidsStatePill, 20, 8, 20, 8);
        kidsHead.addView(kidsStatePill);
        kidsPanel.addView(kidsHead);
        TextView kidsHint = a.tv(
            "Só conteúdo até 12 anos ou Família/Infantil.",
            13, MainActivity.MUT, false);
        kidsHint.setMaxLines(1);
        kidsHint.setEllipsize(
            android.text.TextUtils.TruncateAt.END);
        kidsPanel.addView(kidsHint, a.lpM(-1, -2, 0, 8, 0, 0));
        kidsPinState = a.tv("", 13, MainActivity.MUT, true);
        kidsPinState.setLineSpacing(0, 1.15f);
        kidsPanel.addView(kidsPinState, a.lpM(-1, -2, 0, 10, 0, 0));
        kidsBtn = a.tv("", 15, Color.WHITE, true);
        kidsBtn.setId(View.generateViewId());
        kidsBtn.setGravity(Gravity.CENTER);
        kidsBtn.setMaxLines(1);
        a.pad(kidsBtn, 24, 17, 24, 17);
        kidsBtn.setBackground(a.round(KIDS_VIOLET, 40));
        a.focusable(kidsBtn, KIDS_VIOLET, 40);
        kidsBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                if (draft == null) return;
                draft.kids = !draft.kids;
                // Ligou o infantil com personagem de outra
                // categoria: volta pra inicial (catalogo
                // infantil so tem animacao e familia).
                if (draft.kids
                        && AvatarCatalogCore.isStored(draft.avatar)
                        && !AvatarCatalogCore
                            .isKidsSafeAvatar(draft.avatar)) {
                    draft.selectInitial();
                    a.toast("Avatar voltou pra inicial: perfil "
                        + "infantil usa animação e família.");
                }
                refresh();
            }});
        if (a.PHONE)
            kidsPanel.addView(kidsBtn, a.lpM(-1, -2, 0, 16, 0, 0));
        kidsPinBtn = a.tv("", 15, MainActivity.TXT, true);
        kidsPinBtn.setId(View.generateViewId());
        kidsPinBtn.setGravity(Gravity.CENTER);
        kidsPinBtn.setMaxLines(1);
        kidsPinBtn.setEllipsize(
            android.text.TextUtils.TruncateAt.END);
        a.pad(kidsPinBtn, 24, 17, 24, 17);
        kidsPinBtn.setBackground(a.roundStroke(0x00000000, 40,
            KIDS_AMBER, 2));
        a.focusable(kidsPinBtn, 0x00000000, 40);
        kidsPinBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { changePin(); }});
        if (a.PHONE) {
            kidsPanel.addView(kidsPinBtn,
                a.lpM(-1, -2, 0, 12, 0, 0));
        } else {
            LinearLayout kidsRow = a.row();
            kidsRow.addView(kidsBtn, a.lpM(0, -2, 0, 0, 8, 0));
            ((LinearLayout.LayoutParams)
                kidsBtn.getLayoutParams()).weight = 1;
            kidsRow.addView(kidsPinBtn, a.lpM(0, -2, 8, 0, 0, 0));
            ((LinearLayout.LayoutParams)
                kidsPinBtn.getLayoutParams()).weight = 1;
            kidsPanel.addView(kidsRow, a.lpM(-1, -2, 0, 12, 0, 0));
        }
        form.addView(kidsPanel,
            a.lpM(-1, -2, 0, a.PHONE ? 24 : 16, 0, 0));
        return form;
    }

    // Definir/trocar o PIN. Perfil novo ainda nao tem id, entao
    // o botao de PIN encadeia o fluxo inteiro: cria (sem trocar
    // o ativo) e abre o prompt de PIN logo em seguida, igual
    // ao Salvar. Existente: com PIN atual, confirma ele antes;
    // sem PIN neste aparelho (flag veio do sync), define direto.
    // O PIN em si nunca aparece aqui, so o estado dele.
    void changePin() {
        if (draft == null || !draft.kids) return;
        if (draft.creating()) { save(); return; }
        final String id = draft.editingId;
        if (!a.kidsPinSet(id)) {
            a.kidsPinSetPrompt(id, new MainActivity.Cb<Boolean>() {
                public void ok(Boolean v) {
                    if (v) a.toast("PIN definido neste aparelho.");
                    refresh();
                }});
            return;
        }
        a.kidsPinPrompt(id, "Confirmar o PIN atual",
            new MainActivity.Cb<Boolean>() {
                public void ok(Boolean v) {
                    if (!v) return;
                    a.kidsPinSetPrompt(id,
                        new MainActivity.Cb<Boolean>() {
                            public void ok(Boolean v2) {
                                if (v2) a.toast(
                                    "PIN trocado neste aparelho.");
                                refresh();
                            }});
                }});
    }

    void setNameHint(boolean error) {
        nameHint.setText(error
            ? "Dê um nome ao perfil pra salvar."
            : "Até " + ProfileEditorCore.MAX_NAME + " caracteres.");
        nameHint.setTextColor(error
            ? 0xFFFF8A80 : MainActivity.MUT);
    }

    LinearLayout avatarGrid() {
        LinearLayout grid = a.col();
        int cols = ProfileEditorCore.GRID_COLS;
        int total = MainActivity.AVATAR_PRESETS.length + 2;
        for (int r = 0; r * cols < total; r++) {
            LinearLayout rowL = a.row();
            for (int c = 0; c < cols; c++) {
                int idx = r * cols + c;
                if (idx < total) {
                    View cell = avatarCell(idx);
                    rowL.addView(cell, a.lpM(0, -2,
                        c == 0 ? 0 : 6, r == 0 ? 0 : 12,
                        c == cols - 1 ? 0 : 6, 0));
                    ((LinearLayout.LayoutParams)
                        cell.getLayoutParams()).weight = 1;
                } else {
                    View spacer = new View(a);
                    rowL.addView(spacer, a.lpM(0, 1, 6, 0, 0, 0));
                    ((LinearLayout.LayoutParams)
                        spacer.getLayoutParams()).weight = 1;
                }
            }
            grid.addView(rowL);
        }
        return grid;
    }

    String gridLabel(int idx) {
        if (idx == 0) return "Inicial";
        if (idx == gridTotal() - 1)
            return ProfileEditorCore.isGalleryPhoto(draft.avatar)
                ? "Foto sua" : "Galeria";
        return MainActivity.AVATAR_PRESETS[idx - 1][1];
    }

    int gridTotal() { return MainActivity.AVATAR_PRESETS.length + 2; }

    String gridAvatarValue(int idx) {
        if (idx == 0) return "";
        if (idx == gridTotal() - 1)
            return ProfileEditorCore.isGalleryPhoto(draft.avatar)
                ? draft.avatar : null; // galeria sem foto: nada sel.
        return "preset:" + MainActivity.AVATAR_PRESETS[idx - 1][0];
    }

    int selectedGridIndex() {
        for (int i = 0; i < gridTotal(); i++) {
            String v = gridAvatarValue(i);
            if (v != null && draft.avatarSelected(v)) return i;
        }
        return 0;
    }

    View avatarCell(final int idx) {
        LinearLayout cell = a.col();
        cell.setId(View.generateViewId());
        cell.setGravity(Gravity.CENTER_HORIZONTAL);
        a.pad(cell, 10, 11, 10, 10);
        a.focusable(cell, MainActivity.CARD2, 20);
        int size = a.PHONE ? 92 : 86;
        FrameLayout ring = new FrameLayout(a);
        a.pad(ring, 5, 5, 5, 5);
        FrameLayout host = new FrameLayout(a);
        ring.addView(host, new FrameLayout.LayoutParams(
            a.s(size), a.s(size)));
        TextView badge = a.tv("{check}", 12, Color.BLACK, true);
        badge.setGravity(Gravity.CENTER);
        a.pad(badge, 7, 3, 7, 3);
        badge.setBackground(a.round(MainActivity.GREEN, 40));
        FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(
            -2, -2, Gravity.BOTTOM | Gravity.RIGHT);
        ring.addView(badge, bp);
        cell.addView(ring, new LinearLayout.LayoutParams(
            a.s(size + 10), a.s(size + 10)));
        TextView label = a.tv(gridLabel(idx), 13,
            MainActivity.TXT, true);
        label.setGravity(Gravity.CENTER);
        label.setMaxLines(1);
        label.setEllipsize(android.text.TextUtils.TruncateAt.END);
        cell.addView(label, a.lpM(-1, -2, 0, 8, 0, 0));
        cell.setContentDescription("Avatar " + gridLabel(idx));
        cell.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { onGridTap(idx); }
        });
        gridCells.add(cell);
        gridRings.add(ring);
        gridHosts.add(host);
        gridBadges.add(badge);
        gridLabels.add(label);
        fillGridHost(idx);
        return cell;
    }

    void fillGridHost(int idx) {
        FrameLayout host = gridHosts.get(idx);
        host.removeAllViews();
        int size = a.PHONE ? 92 : 86;
        String name = draft.cleanName().isEmpty()
            ? "Novo" : draft.cleanName();
        int color = Taste.PROFILE_COLORS[draft.colorIdx];
        if (idx == 0) {
            host.addView(a.avatarView(name, color, "", size, 26),
                new FrameLayout.LayoutParams(-1, -1));
        } else if (idx == gridTotal() - 1) {
            if (ProfileEditorCore.isGalleryPhoto(draft.avatar)) {
                host.addView(a.avatarView(name, color, draft.avatar,
                    size, 26), new FrameLayout.LayoutParams(-1, -1));
            } else {
                FrameLayout circle = new FrameLayout(a);
                circle.setBackground(a.round(MainActivity.CARD, 999));
                PlayerIcon icon = new PlayerIcon(a, "user",
                    MainActivity.MUT);
                circle.addView(icon, new FrameLayout.LayoutParams(
                    a.s(54), a.s(54), Gravity.CENTER));
                host.addView(circle,
                    new FrameLayout.LayoutParams(-1, -1));
            }
        } else {
            String[] pr = MainActivity.AVATAR_PRESETS[idx - 1];
            host.addView(a.avatarView(pr[1], MainActivity.CARD2,
                "preset:" + pr[0], size, 20),
                new FrameLayout.LayoutParams(-1, -1));
        }
    }

    void onGridTap(int idx) {
        if (draft == null) return;
        if (idx == 0) draft.selectInitial();
        else if (idx == gridTotal() - 1) {
            // Galeria: foto entra no rascunho, so grava ao Salvar.
            a.pickAvatarFromGallery(new MainActivity.Cb<String>() {
                public void ok(String value) {
                    if (draft == null) return;
                    draft.selectGalleryPhoto(value);
                    refresh();
                }});
            return;
        } else draft.selectPreset(
            MainActivity.AVATAR_PRESETS[idx - 1][0]);
        refresh();
    }

    LinearLayout colorRow() {
        LinearLayout rowL = a.row();
        for (int i = 0; i < Taste.PROFILE_COLORS.length; i++) {
            final int idx = i;
            FrameLayout cell = new FrameLayout(a);
            cell.setId(View.generateViewId());
            a.pad(cell, 6, 8, 6, 8);
            a.focusable(cell, 0x00000000, 18);
            FrameLayout ring = new FrameLayout(a);
            a.pad(ring, 4, 4, 4, 4);
            int size = a.PHONE ? 58 : 50;
            View dot = new View(a);
            dot.setBackground(a.round(Taste.PROFILE_COLORS[i], 999));
            ring.addView(dot, new FrameLayout.LayoutParams(
                a.s(size), a.s(size)));
            TextView check = a.tv("{check}", 14, Color.WHITE, true);
            check.setGravity(Gravity.CENTER);
            ring.addView(check, new FrameLayout.LayoutParams(
                -1, -1, Gravity.CENTER));
            FrameLayout.LayoutParams rp = new FrameLayout.LayoutParams(
                a.s(size + 8), a.s(size + 8), Gravity.CENTER);
            cell.addView(ring, rp);
            cell.setContentDescription(
                "Cor " + Taste.PROFILE_COLOR_NAMES[i]);
            cell.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    if (draft == null) return;
                    draft.selectColor(idx,
                        Taste.PROFILE_COLORS.length);
                    refresh();
                }});
            rowL.addView(cell, a.lpM(0, -2,
                i == 0 ? 0 : 4, 0,
                i == Taste.PROFILE_COLORS.length - 1 ? 0 : 4, 0));
            ((LinearLayout.LayoutParams)
                cell.getLayoutParams()).weight = 1;
            colorCells.add(cell);
            colorRings.add(ring);
            colorChecks.add(check);
        }
        return rowL;
    }

    LinearLayout buttonsRow() {
        LinearLayout rowL = a.row();
        rowL.setGravity(Gravity.CENTER_VERTICAL);
        boolean canDelete = ProfileEditorCore.canDelete(
            draft.editingId, a.taste.profiles().size(),
            Taste.GUEST_ID);
        if (canDelete) {
            deleteBtn = a.tv("Apagar perfil", 15, 0xFFFF8A80, true);
            deleteBtn.setId(View.generateViewId());
            deleteBtn.setGravity(Gravity.CENTER);
            deleteBtn.setMaxLines(1);
            a.pad(deleteBtn, 34, 17, 34, 17);
            deleteBtn.setBackground(a.roundStroke(0x00000000, 40,
                0xFFFF8A80, 2));
            a.focusable(deleteBtn, 0x00000000, 40);
            deleteBtn.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { confirmDelete(); }
            });
            if (!a.PHONE) rowL.addView(deleteBtn);
        }
        View spacer = new View(a);
        rowL.addView(spacer, a.lpM(0, 1, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) spacer.getLayoutParams()).weight = 1;

        cancelBtn = a.tv("Cancelar", 16, MainActivity.TXT, true);
        cancelBtn.setId(View.generateViewId());
        cancelBtn.setGravity(Gravity.CENTER);
        cancelBtn.setMaxLines(1);
        if (!a.PHONE) cancelBtn.setMinWidth(a.s(190));
        a.pad(cancelBtn, a.PHONE ? 28 : 44, 17,
            a.PHONE ? 28 : 44, 17);
        a.focusable(cancelBtn, MainActivity.CARD2, 40);
        cancelBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { cancel(); }
        });

        // Rotulo final sai no refresh(): criar infantil vira
        // "Criar e definir PIN" (fluxo encadeado, ver save()).
        saveBtn = a.tv(draft.creating()
            ? "Criar perfil" : "Salvar", 16, Color.BLACK, true);
        saveBtn.setId(View.generateViewId());
        saveBtn.setGravity(Gravity.CENTER);
        saveBtn.setMaxLines(1);
        saveBtn.setEllipsize(android.text.TextUtils.TruncateAt.END);
        if (!a.PHONE) saveBtn.setMinWidth(a.s(230));
        a.pad(saveBtn, a.PHONE ? 28 : 48, 17,
            a.PHONE ? 28 : 48, 17);
        saveBtn.setBackground(a.round(MainActivity.GREEN, 40));
        a.focusableLight(saveBtn, MainActivity.GREEN, 40);
        saveBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { save(); }
        });

        if (a.PHONE) {
            rowL.addView(cancelBtn, a.lpM(0, -2, 0, 0, 8, 0));
            ((LinearLayout.LayoutParams)
                cancelBtn.getLayoutParams()).weight = 1;
            rowL.addView(saveBtn, a.lpM(0, -2, 8, 0, 0, 0));
            ((LinearLayout.LayoutParams)
                saveBtn.getLayoutParams()).weight = 1;
        } else {
            rowL.addView(cancelBtn, a.lpM(-2, -2, 0, 0, 16, 0));
            rowL.addView(saveBtn);
        }
        return rowL;
    }

    // ---------- estado visual ----------

    void refresh() {
        if (draft == null) return;
        int color = Taste.PROFILE_COLORS[draft.colorIdx];
        String clean = draft.cleanName();
        int pSize = a.PHONE ? 172 : 176;
        previewRing.setBackground(a.roundStroke(0x00000000, 999,
            draft.kids ? KIDS_AMBER : color, draft.kids ? 6 : 4));
        previewHost.removeAllViews();
        previewHost.addView(a.avatarView(
            clean.isEmpty() ? "Novo" : clean, color, draft.avatar,
            pSize, 44), new FrameLayout.LayoutParams(-1, -1));
        previewName.setText(clean.isEmpty()
            ? (draft.creating() ? "Novo perfil" : "Sem nome")
            : clean);
        previewName.setTextColor(clean.isEmpty()
            ? MainActivity.MUT : MainActivity.TXT);
        String avatarName = a.avatarLabel(draft.avatar);
        previewSub.setText(avatarName + " · "
            + Taste.PROFILE_COLOR_NAMES[draft.colorIdx]);
        avatarSelLabel.setText(avatarName);
        if (moreAvatarsBtn != null) {
            boolean remote = AvatarCatalogCore.isStored(draft.avatar);
            moreAvatarsBtn.setText(draft.kids
                ? "Personagens de animação e família"
                : "Personagens de filmes e séries ("
                    + AvatarCatalogCore.total() + "+)"
                    + (remote ? " · " + avatarName : ""));
            moreAvatarsBtn.setContentDescription(
                "Abrir o catálogo de avatares de personagem"
                + (remote ? ". Atual: " + avatarName : ""));
        }
        colorSelLabel.setText(
            Taste.PROFILE_COLOR_NAMES[draft.colorIdx]);

        for (int i = 0; i < gridCells.size(); i++) {
            String v = gridAvatarValue(i);
            boolean sel = v != null && draft.avatarSelected(v);
            gridRings.get(i).setBackground(sel
                ? a.roundStroke(0x00000000, 999,
                    MainActivity.GREEN, 4)
                : a.roundStroke(0x00000000, 999, 0x00000000, 4));
            gridBadges.get(i).setVisibility(
                sel ? View.VISIBLE : View.GONE);
            gridLabels.get(i).setText(gridLabel(i));
            gridLabels.get(i).setTextColor(sel
                ? MainActivity.GREEN : MainActivity.TXT);
            gridCells.get(i).setContentDescription("Avatar "
                + gridLabel(i) + (sel ? ", selecionado" : ""));
            if (i == 0 || i == gridTotal() - 1) fillGridHost(i);
        }
        for (int i = 0; i < colorCells.size(); i++) {
            boolean sel = i == draft.colorIdx;
            colorRings.get(i).setBackground(sel
                ? a.roundStroke(0x00000000, 999,
                    MainActivity.TXT, 3)
                : a.roundStroke(0x00000000, 999, 0x00000000, 3));
            colorChecks.get(i).setVisibility(
                sel ? View.VISIBLE : View.GONE);
            colorCells.get(i).setContentDescription("Cor "
                + Taste.PROFILE_COLOR_NAMES[i]
                + (sel ? ", selecionada" : ""));
        }
        if (previewPill != null) {
            previewPill.setText(draft.kids ? "{lock}  Infantil"
                : draft.creating() ? "Novo perfil"
                : draft.editingActive() ? "Perfil em uso"
                : "Editando outro perfil");
            previewPill.setTextColor(draft.kids
                ? KIDS_AMBER : MainActivity.GREEN);
            previewPill.setBackground(a.round(a.skinAlpha(
                draft.kids ? KIDS_AMBER : MainActivity.GREEN,
                0x2E), 40));
        }
        refreshKids(color);
        saveBtn.setText(draft.creating()
            ? (draft.kids ? "Criar e definir PIN" : "Criar perfil")
            : "Salvar");
        saveBtn.setContentDescription(draft.creating()
            && draft.kids
            ? "Criar o perfil e definir o PIN em seguida, "
                + "sem trocar o perfil em uso"
            : saveBtn.getText());
        saveBtn.setAlpha(draft.valid() ? 1f : 0.45f);
        if (!a.PHONE) wireFocus();
    }

    // Estado do painel infantil: selo, linha do PIN neste
    // aparelho (definido/sem PIN/passo seguinte), acoes e tema.
    // So estado, nunca o PIN. Tema infantil: painel em gradiente
    // violeta->petroleo com borda na cor do perfil, editor com
    // fundo tingido e cantos bem arredondados, sem blur.
    void refreshKids(int color) {
        if (kidsPanel == null) return;
        boolean pinSet = draft.editingId != null
            && a.kidsPinSet(draft.editingId);
        kidsStatePill.setText(draft.kids ? "LIGADO" : "DESLIGADO");
        kidsStatePill.setTextColor(draft.kids
            ? Color.BLACK : MainActivity.MUT);
        kidsStatePill.setBackground(draft.kids
            ? a.round(KIDS_AMBER, 40)
            : a.round(MainActivity.CARD2, 40));
        kidsBtn.setText(draft.kids
            ? "{unlock}  Desligar perfil infantil"
            : "{lock}  Ligar perfil infantil");
        kidsBtn.setContentDescription("Perfil infantil "
            + (draft.kids ? "ligado. Desligar" : "desligado. Ligar"));
        String pinState;
        int pinColor = MainActivity.MUT;
        if (draft.creating()) {
            pinState = draft.kids
                ? "PIN: passo seguinte, ao criar. "
                    + "Pedido para sair ou mudar a restrição."
                : "PIN: só com o infantil ligado, "
                    + "definido ao criar.";
            if (draft.kids) pinColor = KIDS_AMBER;
        } else if (draft.kids && pinSet) {
            pinState = "PIN neste aparelho: definido. "
                + "Pedido para sair, desligar ou apagar.";
            pinColor = MainActivity.GREEN;
        } else if (draft.kids) {
            pinState = "Sem PIN neste aparelho: sair ainda "
                + "não está travado aqui. Defina agora.";
            pinColor = KIDS_AMBER;
        } else if (draft.kidsChanged() && pinSet) {
            pinState = "Ao salvar, o PIN atual é pedido "
                + "para desligar a restrição.";
            pinColor = KIDS_AMBER;
        } else if (pinSet) {
            pinState = "PIN guardado neste aparelho: "
                + "volta a valer se ligar o infantil.";
        } else {
            pinState = "PIN: só com o infantil ligado, "
                + "definido neste aparelho.";
        }
        kidsPinState.setText(pinState);
        kidsPinState.setTextColor(pinColor);
        // Botao de PIN aparece sempre que o infantil esta
        // ligado no rascunho (criando inclusive: encadeia
        // criar -> definir PIN, ver changePin/save).
        kidsPinBtn.setVisibility(draft.kids
            ? View.VISIBLE : View.GONE);
        if (draft.kids) {
            kidsPinBtn.setText(draft.creating()
                ? "{key}  Criar e definir o PIN"
                : pinSet ? "{key}  Trocar PIN deste aparelho"
                : "{key}  Definir PIN deste aparelho");
            kidsPinBtn.setTextColor(pinSet
                ? MainActivity.TXT : KIDS_AMBER);
            kidsPinBtn.setContentDescription(draft.creating()
                ? "Criar o perfil e definir o PIN em seguida"
                : pinSet ? "Trocar o PIN deste aparelho"
                : "Definir o PIN deste aparelho");
        }
        if (themeKidsApplied != draft.kids
                || themeColorApplied != draft.colorIdx) {
            themeKidsApplied = draft.kids;
            themeColorApplied = draft.colorIdx;
            if (draft.kids) {
                android.graphics.drawable.GradientDrawable g =
                    a.grad(KIDS_PANEL_A, KIDS_PANEL_B, 30);
                g.setStroke(a.s(3), color);
                kidsPanel.setBackground(g);
                if (panelView != null)
                    panelView.setBackground(a.roundStroke(
                        0xFF170E2E, 34, KIDS_VIOLET, 2));
            } else {
                kidsPanel.setBackground(a.roundStroke(
                    MainActivity.CARD2, 26,
                    MainActivity.CARD, 2));
                if (panelView != null)
                    panelView.setBackground(a.roundStroke(
                        MainActivity.CARD, 28,
                        MainActivity.CARD2, 2));
            }
        }
    }

    // ---------- D-pad ----------

    void wireFocus() {
        if (a.PHONE) return;
        int cols = ProfileEditorCore.GRID_COLS;
        int total = gridTotal();
        nameField.setNextFocusDownId(
            gridCells.get(selectedGridIndex()).getId());
        nameField.setNextFocusUpId(nameField.getId());
        // Esq/dir no campo e cursor; na borda do texto o foco
        // fica no campo em vez de pular pra grade/previa.
        nameField.setNextFocusLeftId(nameField.getId());
        nameField.setNextFocusRightId(nameField.getId());
        for (int i = 0; i < total; i++) {
            View cell = gridCells.get(i);
            int left = ProfileEditorCore.gridMove(i, 0, -1, cols, total);
            int right = ProfileEditorCore.gridMove(i, 0, 1, cols, total);
            int up = ProfileEditorCore.gridMove(i, -1, 0, cols, total);
            int down = ProfileEditorCore.gridMove(i, 1, 0, cols, total);
            cell.setNextFocusLeftId(gridCells.get(left).getId());
            cell.setNextFocusRightId(gridCells.get(right).getId());
            cell.setNextFocusUpId(up < 0
                ? nameField.getId() : gridCells.get(up).getId());
            cell.setNextFocusDownId(down < 0
                ? moreAvatarsBtn.getId()
                : gridCells.get(down).getId());
        }
        // Grade -> catalogo de personagens -> cores, sem pular.
        moreAvatarsBtn.setNextFocusUpId(
            gridCells.get(selectedGridIndex()).getId());
        moreAvatarsBtn.setNextFocusDownId(
            colorCells.get(0).getId());
        moreAvatarsBtn.setNextFocusLeftId(moreAvatarsBtn.getId());
        moreAvatarsBtn.setNextFocusRightId(moreAvatarsBtn.getId());
        for (int j = 0; j < colorCells.size(); j++) {
            View cell = colorCells.get(j);
            cell.setNextFocusLeftId(
                colorCells.get(Math.max(0, j - 1)).getId());
            cell.setNextFocusRightId(colorCells.get(
                Math.min(colorCells.size() - 1, j + 1)).getId());
            cell.setNextFocusUpId(moreAvatarsBtn.getId());
            cell.setNextFocusDownId(kidsBtn.getId());
        }
        // Infantil -> PIN (se visivel) -> botoes, sem pular zona.
        boolean pinVisible = kidsPinBtn.getVisibility()
            == View.VISIBLE;
        kidsBtn.setNextFocusUpId(
            colorCells.get(colorCells.size() - 1).getId());
        kidsBtn.setNextFocusDownId(pinVisible
            ? kidsPinBtn.getId() : saveBtn.getId());
        kidsBtn.setNextFocusLeftId(kidsBtn.getId());
        kidsBtn.setNextFocusRightId(kidsBtn.getId());
        kidsPinBtn.setNextFocusUpId(kidsBtn.getId());
        kidsPinBtn.setNextFocusDownId(saveBtn.getId());
        kidsPinBtn.setNextFocusLeftId(kidsPinBtn.getId());
        kidsPinBtn.setNextFocusRightId(kidsPinBtn.getId());
        List<View> buttons = new ArrayList<View>();
        if (deleteBtn != null) buttons.add(deleteBtn);
        buttons.add(cancelBtn);
        buttons.add(saveBtn);
        for (int k = 0; k < buttons.size(); k++) {
            View b = buttons.get(k);
            b.setNextFocusLeftId(
                buttons.get(Math.max(0, k - 1)).getId());
            b.setNextFocusRightId(buttons.get(
                Math.min(buttons.size() - 1, k + 1)).getId());
            b.setNextFocusUpId(pinVisible
                ? kidsPinBtn.getId() : kidsBtn.getId());
            b.setNextFocusDownId(b.getId());
        }
    }

    // ---------- lista de perfis (Ajustes > Perfil) ----------

    /** Selo curto de estado (ativo/infantil/PIN), sem foco. */
    TextView statePill(String text, int bg, int fg) {
        TextView p = a.tv(text, 12, fg, true);
        p.setGravity(Gravity.CENTER);
        p.setMaxLines(1);
        a.pad(p, 18, 7, 18, 7);
        p.setBackground(a.roundStroke(bg, 40, a.setBorder(), 1.5f));
        p.setClickable(false); p.setFocusable(false);
        return p;
    }

    /**
     * Card de um perfil: avatar em destaque, nome, selos de
     * estado (Ativo/Infantil/PIN neste aparelho ou Sem PIN
     * aqui) e Usar este/Editar com a mesma largura em todos
     * os cards, pra coluna alinhar no toque e no D-pad.
     * Infantil ganha fundo violeta/petroleo e anel ambar.
     */
    View profileCard(final String[] prof) {
        final boolean active = prof[0].equals(a.taste.profileId());
        int colorIdx = ProfileEditorCore.clampColor(
            parseColor(prof[2]), Taste.PROFILE_COLORS.length);
        String avatar = prof.length > 3 ? prof[3] : "";
        boolean kidsProf = prof.length > 4
            && "1".equals(prof[4]);
        boolean pinSet = kidsProf && a.kidsPinSet(prof[0]);
        LinearLayout card = a.row();
        card.setGravity(Gravity.CENTER_VERTICAL);
        a.pad(card, 26, 22, 26, 22);
        if (kidsProf) {
            android.graphics.drawable.GradientDrawable g =
                a.grad(KIDS_PANEL_A, KIDS_PANEL_B, 26);
            g.setStroke(a.s(active ? 3 : 2),
                active ? MainActivity.GREEN : KIDS_AMBER);
            card.setBackground(g);
        } else {
            card.setBackground(a.roundStroke(a.setCard(), 20,
                active ? a.setAccent() : a.setBorder(),
                active ? 2.5f : 1.5f));
        }
        FrameLayout ring = new FrameLayout(a);
        a.pad(ring, 5, 5, 5, 5);
        ring.setBackground(a.roundStroke(0x00000000, 999,
            active ? a.setAccent()
                : kidsProf ? KIDS_AMBER
                : Taste.PROFILE_COLORS[colorIdx],
            active || kidsProf ? 4 : 2));
        int avSize = a.PHONE ? 104 : 120;
        ring.addView(a.avatarView(prof[1],
            Taste.PROFILE_COLORS[colorIdx], avatar, avSize, 40),
            new FrameLayout.LayoutParams(a.s(avSize), a.s(avSize)));
        card.addView(ring, new LinearLayout.LayoutParams(
            a.s(avSize + 10), a.s(avSize + 10)));

        LinearLayout texts = a.col();
        TextView nm = a.tv(prof[1], 21, MainActivity.TXT, true);
        nm.setMaxLines(1);
        nm.setEllipsize(android.text.TextUtils.TruncateAt.END);
        texts.addView(nm);
        TextView st = a.tv(a.avatarLabel(avatar) + " · "
            + Taste.PROFILE_COLOR_NAMES[colorIdx],
            13, a.setMut(), false);
        st.setMaxLines(1);
        st.setEllipsize(android.text.TextUtils.TruncateAt.END);
        texts.addView(st, a.lpM(-1, -2, 0, 6, 0, 0));
        if (active || kidsProf) {
            LinearLayout pills = a.col();
            LinearLayout pillRow = a.row();
            pillRow.setGravity(Gravity.CENTER_VERTICAL);
            boolean anyPill = false;
            if (active) {
                pillRow.addView(statePill("{check}  Ativo",
                    a.skinAlpha(a.setAccent(), 0x2E),
                    a.kidsActive() ? MainActivity.TXT
                        : SettingsStyleCore.ACCENT_LIGHT));
                anyPill = true;
            }
            if (kidsProf) {
                pillRow.addView(statePill("{lock}  Infantil",
                    KIDS_AMBER, Color.BLACK),
                    a.lpM(-2, -2, anyPill ? 10 : 0, 0, 0, 0));
                anyPill = true;
            }
            if (anyPill) pills.addView(pillRow);
            if (kidsProf) {
                LinearLayout pinRow = a.row();
                pinRow.addView(statePill(pinSet
                    ? "{key}  PIN ativo" : "{key}  Sem PIN aqui",
                    a.skinAlpha(pinSet ? a.setAccent() : KIDS_AMBER, 0x2E),
                    pinSet ? (a.kidsActive() ? MainActivity.TXT
                        : SettingsStyleCore.ACCENT_LIGHT) : KIDS_AMBER));
                pills.addView(pinRow,
                    a.lpM(-2, -2, 0, anyPill ? 10 : 0, 0, 0));
            }
            texts.addView(pills, a.lpM(-2, -2, 0, 12, 0, 0));
        }
        card.addView(texts, a.lpM(0, -2, 24, 0, 20, 0));
        ((LinearLayout.LayoutParams) texts.getLayoutParams()).weight = 1;

        TextView use = a.tv(active ? "{check} Ativo" : "Usar",
            15, active ? (a.kidsActive() ? MainActivity.TXT
                : SettingsStyleCore.ACCENT_LIGHT) : Color.WHITE, true);
        use.setTag("set_profile_" + prof[0]);
        use.setId(View.generateViewId());
        use.setGravity(Gravity.CENTER);
        use.setMaxLines(1);
        use.setMinWidth(a.s(a.PHONE ? 152 : 172));
        a.pad(use, 28, 17, 28, 17);
        if (active) {
            use.setBackground(a.roundStroke(
                a.skinAlpha(a.setAccent(), 0x2E), 40,
                a.setAccent(), 2));
            a.focusable(use, a.setCard(), 40);
        } else {
            use.setBackground(a.round(a.setAccent(), 40));
            a.focusableLight(use, a.setAccent(), 40);
        }
        use.setContentDescription(active
            ? "Perfil " + prof[1] + ", ativo agora"
            : "Usar o perfil " + prof[1]);
        use.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                if (prof[0].equals(a.taste.profileId())) {
                    a.toast("Este já é o perfil ativo.");
                    return;
                }
                // Troca explicita pelo mecanismo existente;
                // sair do infantil pede o PIN antes.
                a.kidsExitGuard(new Runnable() {
                    public void run() {
                        a.beforeProfileSwitchUi();
                        a.taste.setProfile(prof[0]);
                        a.onProfileSwitchedUi();
                        a.toast("Perfil: "
                            + a.taste.profileName());
                        a.settingsFocusTag =
                            "set_profile_" + prof[0];
                        a.showSettings();
                    }});
            }});

        TextView edit = a.tv("Editar", 15, MainActivity.TXT, true);
        edit.setTag("set_profile_edit_" + prof[0]);
        edit.setId(View.generateViewId());
        edit.setGravity(Gravity.CENTER);
        edit.setMaxLines(1);
        edit.setMinWidth(a.s(a.PHONE ? 152 : 172));
        a.pad(edit, 28, 17, 28, 17);
        edit.setBackground(a.roundStroke(a.setChip(), 40,
            a.setBorder(), 1.5f));
        a.focusable(edit, a.setChip(), 40);
        edit.setContentDescription("Editar o perfil " + prof[1]
            + (kidsProf
                ? pinSet ? ", infantil com PIN neste aparelho"
                    : ", infantil sem PIN neste aparelho"
                : ""));
        edit.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                open(prof[0], "set_profile_edit_" + prof[0]);
            }});
        // Celular: acoes empilhadas a direita (alvo de toque
        // largo, nome/selos respiram). TV: lado a lado, mesma
        // largura em todos os cards pro D-pad andar em coluna.
        LinearLayout actions = a.PHONE ? a.col() : a.row();
        actions.setGravity(Gravity.CENTER);
        actions.addView(use, a.PHONE
            ? a.lpM(-1, -2, 0, 0, 0, 0) : a.lpM(-2, -2, 0, 0, 0, 0));
        actions.addView(edit, a.PHONE
            ? a.lpM(-1, -2, 0, 12, 0, 0) : a.lpM(-2, -2, 14, 0, 0, 0));
        card.addView(actions);
        return card;
    }

    /** Card de criar: contorno verde, sem trocar o ativo. */
    View createCard() {
        LinearLayout card = a.row();
        card.setTag("set_profile_create");
        card.setId(View.generateViewId());
        card.setGravity(Gravity.CENTER_VERTICAL);
        a.pad(card, 26, 22, 26, 22);
        android.graphics.drawable.GradientDrawable dashed =
            a.roundStroke(a.setCard(), 20, a.setAccent(), 2);
        dashed.setStroke(a.s(2), a.setAccent(), a.s(10), a.s(8));
        card.setBackground(dashed);
        a.focusable(card, a.setCard(), 20);
        FrameLayout circle = new FrameLayout(a);
        circle.setBackground(a.round(
            a.skinAlpha(a.setAccent(), 0x2E), 999));
        int avSize = a.PHONE ? 104 : 120;
        TextView plus = a.tv("{plus}", 34, a.setAccent(), true);
        plus.setGravity(Gravity.CENTER);
        circle.addView(plus, new FrameLayout.LayoutParams(
            -1, -1, Gravity.CENTER));
        card.addView(circle, new LinearLayout.LayoutParams(
            a.s(avSize + 10), a.s(avSize + 10)));
        LinearLayout texts = a.col();
        texts.addView(a.tv("Criar perfil", 21,
            MainActivity.TXT, true));
        TextView st = a.tv(
            "Gosto separado. Não troca o perfil em uso.",
            13, a.setMut(), false);
        st.setMaxLines(1);
        st.setEllipsize(android.text.TextUtils.TruncateAt.END);
        texts.addView(st, a.lpM(-1, -2, 0, 6, 0, 0));
        card.addView(texts, a.lpM(0, -2, 24, 0, 0, 0));
        ((LinearLayout.LayoutParams) texts.getLayoutParams()).weight = 1;
        card.setContentDescription("Criar perfil");
        card.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                open(null, "set_profile_create");
            }});
        return card;
    }

    // ---------- acoes ----------

    void save() {
        if (draft == null) return;
        draft.name = nameField.getText().toString();
        if (!draft.valid()) {
            setNameHint(true);
            a.toast("Dê um nome ao perfil pra salvar.");
            nameField.requestFocus();
            return;
        }
        final String clean = draft.cleanName();
        if (draft.creating()) {
            // Criar nao troca o ativo nem toca Connect/fila.
            // Infantil novo: passo 1 cria, passo 2 (logo em
            // seguida) define o PIN neste aparelho. Cancelar o
            // PIN nao desfaz o perfil: volta pra lista focado
            // no Editar dele, com o selo "Sem PIN aqui".
            final String id = a.taste.createProfile(clean,
                draft.colorIdx, draft.avatar, draft.kids);
            if (draft.kids) {
                a.kidsPinSetPrompt(id,
                    new MainActivity.Cb<Boolean>() {
                        public void ok(Boolean v) {
                            finish(v ? "set_profile_" + id
                                : "set_profile_edit_" + id);
                            a.toast(v
                                ? "Perfil infantil criado: "
                                    + clean
                                : "Perfil criado sem PIN aqui. "
                                    + "Defina em Editar antes "
                                    + "de usar.");
                        }});
            } else {
                finish("set_profile_" + id);
                a.toast("Perfil criado: " + clean
                    + ". Toque em Usar este pra trocar.");
            }
            return;
        }
        final String id = draft.editingId;
        // Mudar a restricao (ligar/desligar infantil) pede o
        // PIN: desligar confirma o atual; ligar sem PIN neste
        // aparelho define um na hora. Nome/avatar/cor sozinhos
        // nao pedem PIN.
        if (draft.kidsChanged() && !draft.kids) {
            a.kidsPinPrompt(id, "Desligar o perfil infantil",
                new MainActivity.Cb<Boolean>() {
                    public void ok(Boolean v) {
                        if (v) saveEdited(id, clean);
                    }});
            return;
        }
        if (draft.kidsChanged() && draft.kids
                && !a.kidsPinSet(id)) {
            a.kidsPinSetPrompt(id,
                new MainActivity.Cb<Boolean>() {
                    public void ok(Boolean v) {
                        if (v) saveEdited(id, clean);
                        else a.toast("Sem PIN, o perfil "
                            + "infantil não foi ligado.");
                    }});
            return;
        }
        saveEdited(id, clean);
    }

    void saveEdited(String id, String clean) {
        if (draft == null) return;
        boolean wasActive = draft.editingActive();
        boolean ok = a.taste.updateProfile(id, clean,
            draft.colorIdx, draft.avatar, draft.kids);
        if (wasActive) a.fillHeaderAvatar();
        finish(ok ? "set_profile_edit_" + id
            : "set_profile_create");
        a.toast(ok ? "Perfil salvo: " + clean
            : "Este perfil não está mais aqui.");
    }

    void confirmDelete() {
        if (draft == null || draft.editingId == null) return;
        final String id = draft.editingId;
        // Apagar perfil infantil pede o PIN antes da
        // confirmacao (senao apagar vira atalho pra sair).
        if (a.taste.isKids(id)) {
            a.kidsPinPrompt(id, "Apagar o perfil infantil",
                new MainActivity.Cb<Boolean>() {
                    public void ok(Boolean v) {
                        if (v) confirmDeleteNow(id);
                    }});
            return;
        }
        confirmDeleteNow(id);
    }

    void confirmDeleteNow(final String id) {
        if (draft == null) return;
        final String nm = draft.cleanName().isEmpty()
            ? "este perfil" : draft.cleanName();
        final boolean wasActive = draft.editingActive();
        AlertDialog dlg = new AlertDialog.Builder(a,
            android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Apagar o perfil " + nm + "?")
            .setMessage("O gosto aprendido deste perfil some junto. "
                + "Sem volta.")
            .setPositiveButton("Apagar",
                new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int w) {
                        // So apagar o ATIVO troca de perfil (pelo
                        // mecanismo existente); apagar outro nao
                        // toca quem esta usando.
                        if (wasActive) a.beforeProfileSwitchUi();
                        boolean ok = a.taste.deleteProfile(id);
                        draft = null;
                        a.closeOverlay();
                        if (ok && wasActive) a.onProfileSwitchedUi();
                        if (wasSettingsDetail
                                || "settings".equals(a.screen)) {
                            a.settingsFocusTag = "set_profile_create";
                            a.showSettings();
                        }
                        a.toast(ok ? "Perfil " + nm + " apagado"
                            : "Este perfil não pode ser apagado");
                    }})
            .setNegativeButton("Cancelar", null).show();
        a.focusDialogFirst(dlg, DialogInterface.BUTTON_NEGATIVE);
    }
}
