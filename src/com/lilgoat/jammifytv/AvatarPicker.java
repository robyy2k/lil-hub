package com.lilgoat.jammifytv;

import android.graphics.Bitmap;
import android.graphics.Color;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Catalogo de avatares de personagem (celular e TV, mesmo
 * codigo do editor de perfil): categorias, busca e grade em
 * levas, estilo Netflix/Disney+.
 *
 * Arte instantanea: cada entrada ja nasce com a URL especifica
 * do manifest embutido (AvatarManifestCore -- foto do elenco do
 * personagem ou arte do titulo exato), entao o picker nao busca
 * nada, nao mostra inicial generica esperando resolucao e nao
 * tem "carregando" por celula nem nota tecnica. prefetchAll()
 * baixa em paralelo a variante w342 de TODAS as entradas pro
 * cache em disco (a mesma chave que o loadImg pede na celula)
 * e decodifica as primeiras pra memoria com teto proprio;
 * dispara na abertura do app (ocioso, sem internet fraca), do
 * editor e do picker. Grade monta so a leva visivel
 * (AvatarCatalogCore.CHUNK celulas, "Mostrar mais" acrescenta);
 * celula fora da memoria sai do disco, sem rede.
 *
 * Perfil infantil so ve Animacao e familia, inclusive na busca.
 * Escolher grava so no rascunho do editor; Voltar retorna ao
 * editor com nome/cor/infantil intactos.
 */
class AvatarPicker {
    final MainActivity a;
    final ProfileEditor editor;

    String category = "todos";
    String query = "";
    boolean kidsOnly = false;
    int shown = AvatarCatalogCore.CHUNK;

    EditText searchField;
    LinearLayout chipsRow;
    LinearLayout gridHost;
    ScrollView gridScroll;
    TextView countLabel;
    TextView moreBtn;
    TextView backBtn;
    final List<View> chipViews = new ArrayList<View>();
    final List<String> chipKeys = new ArrayList<String>();
    final List<View> cellViews = new ArrayList<View>();
    List<String[]> filtered = new ArrayList<String[]>();
    Runnable searchDebounce;

    AvatarPicker(MainActivity a, ProfileEditor editor) {
        this.a = a;
        this.editor = editor;
    }

    boolean isOpen() {
        return editor.draft != null
            && "avatarPicker".equals(a.overlayKind);
    }

    void open() {
        if (editor.draft == null) return;
        // Nome digitado entra no rascunho antes de trocar de
        // tela: voltar do catalogo nao perde o que foi escrito.
        if (editor.nameField != null)
            editor.draft.name = editor.nameField.getText().toString();
        kidsOnly = editor.draft.kids;
        category = kidsOnly ? "animacao" : "todos";
        query = "";
        shown = AvatarCatalogCore.CHUNK;
        prefetchAll(a, true);
        build();
    }

    /** Voltar/toque fora: retorna ao editor, rascunho intacto. */
    void close() {
        if (editor.draft == null) { a.closeOverlay(); return; }
        editor.build();
        if (editor.moreAvatarsBtn != null) {
            final View target = editor.moreAvatarsBtn;
            a.ui.post(new Runnable() { public void run() {
                if (editor.isOpen()) target.requestFocus();
            }});
        }
    }

    void select(String[] entry, String url) {
        if (editor.draft == null || url == null || url.isEmpty())
            return;
        editor.draft.selectRemote(url, entry[2]);
        close();
    }

    // ---------- prefetch de todas as artes ----------

    private static final Object PREFETCH_LOCK = new Object();
    private static boolean prefetchRunning = false;
    private static long prefetchDoneAt = 0;
    private static int prefetchFailures = -1;
    /** Teto de bitmaps de avatar decodificados na memoria. */
    private static final int PREFETCH_MEM_BYTES = 4 * 1024 * 1024;
    private static final long PREFETCH_FRESH_MS =
        6L * 3600 * 1000;
    private static final long PREFETCH_RETRY_MS = 60 * 1000;

    /**
     * Baixa em paralelo a arte w342 de todas as entradas do
     * manifest pro cache em disco (192 imagens, ~5 MB na
     * primeira vez; depois so confere o disco e baixa o que
     * faltar/expirar). urgent=true e intencao explicita (editor
     * ou picker abertos): roda mesmo com internet fraca, em
     * pool menor. urgent=false e o ocioso pos-home: internet
     * fraca nao gasta dados com avatar. Uma rodada por vez;
     * rodada limpa vale 6h, rodada com falha pode repetir apos
     * 1 min na proxima abertura do editor/picker.
     */
    static void prefetchAll(final MainActivity a,
            final boolean urgent) {
        if (a == null) return;
        if (!urgent && a.weakNet()) return;
        synchronized (PREFETCH_LOCK) {
            if (prefetchRunning) return;
            long now = System.currentTimeMillis();
            if (prefetchFailures == 0
                    && now - prefetchDoneAt < PREFETCH_FRESH_MS)
                return;
            if (prefetchFailures > 0
                    && now - prefetchDoneAt < PREFETCH_RETRY_MS)
                return;
            prefetchRunning = true;
        }
        final int threads = a.weakNet() ? 2 : a.WEAK ? 3 : 6;
        final ExecutorService pool =
            Executors.newFixedThreadPool(threads);
        final String[][] entries = AvatarCatalogCore.ENTRIES;
        final AtomicInteger remaining =
            new AtomicInteger(entries.length);
        final AtomicInteger failures = new AtomicInteger();
        final AtomicInteger memBytes = new AtomicInteger();
        // Bucket exato do loadImg na celula (alvo 192/256): o
        // bitmap pre-decodificado entra na mesma chave.
        final int bucket = a.PHONE ? 192 : 256;
        for (final String[] entry : entries) {
            pool.execute(new Runnable() { public void run() {
                try {
                    if (!prefetchOne(a, entry, bucket, memBytes))
                        failures.incrementAndGet();
                } catch (Throwable ignored) {
                    failures.incrementAndGet();
                } finally {
                    if (remaining.decrementAndGet() == 0) {
                        // Ultima tarefa: fecha a rodada e poda
                        // o cache uma vez so.
                        synchronized (PREFETCH_LOCK) {
                            prefetchRunning = false;
                            prefetchDoneAt =
                                System.currentTimeMillis();
                            prefetchFailures = failures.get();
                        }
                        pool.shutdown();
                        try { a.diskCachePruneNow("img"); }
                        catch (Throwable ignored) {}
                    }
                }
            }});
        }
    }

    /**
     * Uma arte do prefetch: disco fresco dispensa rede; senao
     * baixa, valida decodificando e grava no disco na chave da
     * celula. Bitmap so entra na memoria ate o teto proprio
     * (primeiras entradas = primeira tela do picker) e nunca
     * em aparelho fraco, onde o disco ja resolve sem rede.
     */
    private static boolean prefetchOne(MainActivity a,
            String[] entry, int bucket, AtomicInteger memBytes) {
        String url = AvatarCatalogCore.manifestUrl(entry);
        String cell = AvatarCatalogCore.cellUrl(url);
        if (cell.isEmpty()) return false;
        boolean wantMem = !a.WEAK
            && memBytes.get() < PREFETCH_MEM_BYTES
            && a.imgCache.get(cell + "@" + bucket) == null;
        byte[] data = null;
        if (a.diskCacheHas("img", cell,
                30L * 24 * 3600 * 1000)) {
            if (!wantMem) return true;
            data = a.diskCacheRead("img", cell,
                30L * 24 * 3600 * 1000);
            if (data == null) return true; // disco basta
        } else {
            try {
                HttpURLConnection c = (HttpURLConnection)
                    new URL(NetGuard.secure(cell)).openConnection();
                c.setConnectTimeout(8000);
                c.setReadTimeout(12000);
                c.setRequestProperty("User-Agent",
                    "Mozilla/5.0 LilHub/1.0");
                if (c.getResponseCode() >= 400) return false;
                InputStream in = c.getInputStream();
                data = a.readAll(in, 2 * 1024 * 1024);
                in.close();
            } catch (Exception ignored) {
                return false;
            }
            if (data == null || data.length == 0) return false;
        }
        Bitmap bmp = a.decodeImgBytes(data, bucket);
        if (bmp == null) return false; // nao cacheia lixo/erro
        a.diskCacheWriteNow("img", cell, data);
        if (wantMem
                && memBytes.addAndGet(bmp.getByteCount())
                    <= PREFETCH_MEM_BYTES) {
            try { a.imgCache.put(cell + "@" + bucket, bmp); }
            catch (Throwable ignored) {}
        }
        return true;
    }

    // ---------- construcao ----------

    void build() {
        FrameLayout fr = new FrameLayout(a);
        fr.setBackgroundColor(0xE6000000);
        fr.setClickable(true);
        fr.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { close(); }
        });

        LinearLayout panel = a.col();
        panel.setBackground(a.roundStroke(MainActivity.CARD, 28,
            MainActivity.CARD2, 2));
        panel.setClickable(true);
        panel.setFocusable(true);
        panel.setFocusableInTouchMode(true);
        if (a.PHONE) a.pad(panel, 32, 28, 32, 24);
        else a.pad(panel, 44, 26, 44, 22);

        panel.addView(a.tv("Escolher avatar",
            a.PHONE ? 28 : 32, MainActivity.TXT, true));
        TextView sub = a.tv(kidsOnly
            ? "Personagens de animação e família pro perfil "
                + "infantil."
            : AvatarCatalogCore.total()
                + " personagens de filmes, séries, anime e "
                + "dorama.",
            14, MainActivity.MUT, false);
        sub.setMaxLines(1);
        sub.setEllipsize(android.text.TextUtils.TruncateAt.END);
        panel.addView(sub, a.lpM(-1, -2, 0, 8, 0, 18));

        searchField = new EditText(a);
        searchField.setId(View.generateViewId());
        searchField.setHint("Buscar personagem ou título");
        searchField.setHintTextColor(0xFFB8B8B8);
        searchField.setTextColor(MainActivity.TXT);
        searchField.setTextSize(
            android.util.TypedValue.COMPLEX_UNIT_PX,
            16 * a.S * 1.9f);
        searchField.setSingleLine(true);
        searchField.setInputType(InputType.TYPE_CLASS_TEXT);
        searchField.setImeOptions(
            android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);
        searchField.setBackground(a.roundStroke(0x1AFFFFFF, 18,
            0x59FFFFFF, 2));
        a.pad(searchField, 24, a.PHONE ? 15 : 11, 24,
            a.PHONE ? 15 : 11);
        searchField.setOnFocusChangeListener(
            new View.OnFocusChangeListener() {
                public void onFocusChange(View v, boolean focused) {
                    v.setBackground(a.roundStroke(0x1AFFFFFF, 18,
                        focused ? MainActivity.GREEN : 0x59FFFFFF,
                        focused ? 3 : 2));
                }});
        searchField.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence c, int s,
                    int n, int after) {}
            public void onTextChanged(CharSequence c, int s,
                    int before, int n) {}
            public void afterTextChanged(Editable e) {
                if (!isOpen()) return;
                if (searchDebounce != null)
                    a.ui.removeCallbacks(searchDebounce);
                final String text = e.toString();
                searchDebounce = new Runnable() {
                    public void run() {
                        if (!isOpen()) return;
                        query = text;
                        shown = AvatarCatalogCore.CHUNK;
                        renderGrid(true);
                    }};
                a.ui.postDelayed(searchDebounce, 250);
            }});
        panel.addView(searchField);

        HorizontalScrollView chipsScroll =
            new MainActivity.FocusHScrollView(a, !a.PHONE);
        chipsScroll.setHorizontalScrollBarEnabled(false);
        chipsScroll.setClipChildren(false);
        chipsScroll.setClipToPadding(false);
        chipsRow = a.row();
        chipsScroll.addView(chipsRow,
            new ViewGroup.LayoutParams(-2, -2));
        panel.addView(chipsScroll, a.lpM(-1, -2, 0, 16, 0, 0));
        buildChips();

        countLabel = a.tv("", 13, MainActivity.MUT, false);
        countLabel.setMaxLines(1);
        panel.addView(countLabel, a.lpM(-1, -2, 2, 14, 0, 8));

        gridScroll = new MainActivity.FocusScrollView(a, !a.PHONE);
        gridScroll.setVerticalScrollBarEnabled(false);
        gridScroll.setClipChildren(false);
        gridScroll.setClipToPadding(false);
        gridHost = a.col();
        gridScroll.addView(gridHost,
            new ViewGroup.LayoutParams(-1, -2));
        LinearLayout.LayoutParams gslp =
            new LinearLayout.LayoutParams(-1, 0);
        gslp.weight = 1;
        panel.addView(gridScroll, gslp);

        LinearLayout footer = a.row();
        footer.setGravity(Gravity.CENTER_VERTICAL);
        moreBtn = a.tv("Mostrar mais", 15, MainActivity.TXT, true);
        moreBtn.setId(View.generateViewId());
        moreBtn.setGravity(Gravity.CENTER);
        moreBtn.setMaxLines(1);
        a.pad(moreBtn, 34, 16, 34, 16);
        a.focusable(moreBtn, MainActivity.CARD2, 40);
        moreBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                int firstNew = shown;
                shown += AvatarCatalogCore.CHUNK;
                renderGrid(false);
                if (!a.PHONE && firstNew < cellViews.size()) {
                    final View target = cellViews.get(firstNew);
                    a.ui.post(new Runnable() { public void run() {
                        if (isOpen()) target.requestFocus();
                    }});
                }
            }});
        footer.addView(moreBtn);
        View spacer = new View(a);
        footer.addView(spacer, a.lpM(0, 1, 0, 0, 0, 0));
        ((LinearLayout.LayoutParams) spacer.getLayoutParams())
            .weight = 1;
        backBtn = a.tv("Voltar", 15, Color.BLACK, true);
        backBtn.setId(View.generateViewId());
        backBtn.setGravity(Gravity.CENTER);
        backBtn.setMaxLines(1);
        if (!a.PHONE) backBtn.setMinWidth(a.s(190));
        a.pad(backBtn, 40, 16, 40, 16);
        backBtn.setBackground(a.round(MainActivity.GREEN, 40));
        a.focusableLight(backBtn, MainActivity.GREEN, 40);
        backBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { close(); }
        });
        footer.addView(backBtn);
        panel.addView(footer, a.lpM(-1, -2, 0, 16, 0, 0));

        FrameLayout.LayoutParams mp = new FrameLayout.LayoutParams(
            a.PHONE ? -1 : a.s(1360), a.PHONE ? -1 : a.s(960));
        if (a.PHONE) mp.setMargins(a.s(24), a.s(28), a.s(24), a.s(28));
        mp.gravity = Gravity.CENTER;
        fr.addView(panel, mp);
        a.overlayKind = "avatarPicker";
        a.showOverlay(fr);
        renderGrid(true);
        if (!a.PHONE) {
            final View target = chipViews.isEmpty()
                ? backBtn : chipViews.get(selectedChipIndex());
            a.ui.post(new Runnable() { public void run() {
                if (isOpen()) target.requestFocus();
            }});
        }
    }

    void buildChips() {
        chipsRow.removeAllViews();
        chipViews.clear();
        chipKeys.clear();
        List<String[]> chips = new ArrayList<String[]>();
        if (kidsOnly) {
            chips.add(new String[]{"animacao",
                AvatarCatalogCore.categoryLabel("animacao")});
        } else {
            chips.add(new String[]{"todos", "Todos"});
            for (String[] c : AvatarCatalogCore.CATEGORIES)
                chips.add(c);
        }
        for (int i = 0; i < chips.size(); i++) {
            final String key = chips.get(i)[0];
            boolean sel = key.equals(category);
            TextView chip = a.tv(chips.get(i)[1], 14,
                sel ? Color.BLACK : MainActivity.TXT, true);
            chip.setId(View.generateViewId());
            chip.setGravity(Gravity.CENTER);
            chip.setMaxLines(1);
            a.pad(chip, 26, 13, 26, 13);
            chip.setBackground(sel
                ? a.round(MainActivity.GREEN, 40)
                : a.roundStroke(MainActivity.CARD2, 40,
                    0x33FFFFFF, 1.5f));
            if (sel) a.focusableLight(chip, MainActivity.GREEN, 40);
            else a.focusable(chip, MainActivity.CARD2, 40);
            chip.setContentDescription("Categoria "
                + chips.get(i)[1] + (sel ? ", selecionada" : ""));
            chip.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    if (key.equals(category)) return;
                    category = key;
                    shown = AvatarCatalogCore.CHUNK;
                    buildChips();
                    renderGrid(true);
                    if (!a.PHONE) {
                        final View target =
                            chipViews.get(selectedChipIndex());
                        a.ui.post(new Runnable() {
                            public void run() {
                                if (isOpen()) target.requestFocus();
                            }});
                    }
                }});
            chipsRow.addView(chip,
                a.lpM(-2, -2, i == 0 ? 0 : 10, 4, 0, 4));
            chipViews.add(chip);
            chipKeys.add(key);
        }
        wireFocus();
    }

    int selectedChipIndex() {
        int i = chipKeys.indexOf(category);
        return i < 0 ? 0 : i;
    }

    int cols() { return a.PHONE ? 4 : 6; }

    // Celula pede a variante w342 do manifest (loadImg mantem;
    // a previa grande do editor usa a URL guardada w342/w500/
    // w780 conforme a arte).
    int cellTarget() { return a.PHONE ? 192 : 256; }

    boolean isSelected(String[] entry) {
        if (editor.draft == null) return false;
        String cur = editor.draft.avatar;
        return AvatarCatalogCore.isStored(cur)
            && entry[2].equals(AvatarCatalogCore.labelOf(cur));
    }

    void renderGrid(boolean scrollTop) {
        filtered = AvatarCatalogCore.filter(category, query,
            kidsOnly);
        int total = filtered.size();
        int count = Math.min(shown, total);
        gridHost.removeAllViews();
        cellViews.clear();
        if (total == 0) {
            TextView empty = a.tv(
                "Nenhum avatar com esse nome. Tente outro "
                + "personagem ou título.",
                15, MainActivity.MUT, false);
            empty.setGravity(Gravity.CENTER);
            a.pad(empty, 24, 36, 24, 36);
            gridHost.addView(empty);
        }
        int cols = cols();
        for (int r = 0; r * cols < count; r++) {
            LinearLayout rowL = a.row();
            for (int c = 0; c < cols; c++) {
                int idx = r * cols + c;
                if (idx < count) {
                    View cell = cell(filtered.get(idx));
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
            gridHost.addView(rowL);
        }
        countLabel.setText(total == 0 ? "Nenhum resultado"
            : "Mostrando " + count + " de " + total
                + (total == 1 ? " avatar" : " avatares")
                + (kidsOnly ? " · só animação e família" : ""));
        moreBtn.setVisibility(count < total
            ? View.VISIBLE : View.GONE);
        if (scrollTop) gridScroll.scrollTo(0, 0);
        wireFocus();
    }

    View cell(final String[] entry) {
        boolean sel = isSelected(entry);
        final String url = AvatarCatalogCore.manifestUrl(entry);
        LinearLayout cell = a.col();
        cell.setId(View.generateViewId());
        cell.setGravity(Gravity.CENTER_HORIZONTAL);
        a.pad(cell, 8, 12, 8, 10);
        a.focusable(cell, MainActivity.CARD2, 20);
        int size = a.PHONE ? 78 : 128;
        FrameLayout ring = new FrameLayout(a);
        a.pad(ring, 5, 5, 5, 5);
        ring.setBackground(sel
            ? a.roundStroke(0x00000000, 999, MainActivity.GREEN, 4)
            : a.roundStroke(0x00000000, 999, 0x00000000, 4));
        FrameLayout host = new FrameLayout(a);
        int color = Taste.PROFILE_COLORS[
            Math.abs(entry[1].hashCode())
                % Taste.PROFILE_COLORS.length];
        TextView letter = a.tv(entry[2].substring(0, 1)
            .toUpperCase(java.util.Locale.ROOT),
            a.PHONE ? 24 : 36, Color.BLACK, true);
        letter.setGravity(Gravity.CENTER);
        letter.setBackground(a.round(color, size / 2f));
        host.addView(letter, new FrameLayout.LayoutParams(-1, -1));
        ImageView iv = new ImageView(a);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        a.clipRound(iv, size / 2f);
        host.addView(iv, new FrameLayout.LayoutParams(-1, -1));
        ring.addView(host, new FrameLayout.LayoutParams(
            a.s(size), a.s(size)));
        if (sel) {
            TextView badge = a.tv("{check}", 12, Color.BLACK, true);
            badge.setGravity(Gravity.CENTER);
            a.pad(badge, 7, 3, 7, 3);
            badge.setBackground(a.round(MainActivity.GREEN, 40));
            ring.addView(badge, new FrameLayout.LayoutParams(
                -2, -2, Gravity.BOTTOM | Gravity.RIGHT));
        }
        cell.addView(ring, new LinearLayout.LayoutParams(
            a.s(size + 10), a.s(size + 10)));
        TextView label = a.tv(entry[2], 13,
            sel ? MainActivity.GREEN : MainActivity.TXT, true);
        label.setGravity(Gravity.CENTER);
        label.setMaxLines(1);
        label.setEllipsize(android.text.TextUtils.TruncateAt.END);
        cell.addView(label, a.lpM(-1, -2, 0, 8, 0, 0));
        TextView sub = a.tv(
            AvatarCatalogCore.categoryLabel(entry[0]),
            11, MainActivity.MUT, false);
        sub.setGravity(Gravity.CENTER);
        sub.setMaxLines(1);
        sub.setEllipsize(android.text.TextUtils.TruncateAt.END);
        cell.addView(sub, a.lpM(-1, -2, 0, 3, 0, 0));
        cell.setContentDescription("Avatar " + entry[2]
            + ", de " + entry[3]
            + (sel ? ", selecionado" : ""));
        cell.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { select(entry, url); }
        });
        cellViews.add(cell);
        // Arte do manifest direto: memoria/disco do prefetch,
        // sem busca e sem estado de carregamento na celula. A
        // inicial atras so aparece se a imagem falhar offline
        // antes do primeiro prefetch.
        if (!url.isEmpty())
            a.loadImg(iv, AvatarCatalogCore.cellUrl(url),
                cellTarget());
        return cell;
    }

    // ---------- D-pad ----------

    void wireFocus() {
        if (a.PHONE || searchField == null || backBtn == null)
            return;
        int cols = cols();
        int total = cellViews.size();
        View chip = chipViews.isEmpty() ? backBtn
            : chipViews.get(selectedChipIndex());
        searchField.setNextFocusDownId(chip.getId());
        searchField.setNextFocusUpId(searchField.getId());
        searchField.setNextFocusLeftId(searchField.getId());
        searchField.setNextFocusRightId(searchField.getId());
        for (int i = 0; i < chipViews.size(); i++) {
            View c = chipViews.get(i);
            c.setNextFocusLeftId(
                chipViews.get(Math.max(0, i - 1)).getId());
            c.setNextFocusRightId(chipViews.get(
                Math.min(chipViews.size() - 1, i + 1)).getId());
            c.setNextFocusUpId(searchField.getId());
            c.setNextFocusDownId(total > 0
                ? cellViews.get(0).getId() : backBtn.getId());
        }
        boolean moreVisible = moreBtn.getVisibility()
            == View.VISIBLE;
        for (int i = 0; i < total; i++) {
            View cell = cellViews.get(i);
            int left = ProfileEditorCore.gridMove(
                i, 0, -1, cols, total);
            int right = ProfileEditorCore.gridMove(
                i, 0, 1, cols, total);
            int up = ProfileEditorCore.gridMove(
                i, -1, 0, cols, total);
            int down = ProfileEditorCore.gridMove(
                i, 1, 0, cols, total);
            cell.setNextFocusLeftId(cellViews.get(left).getId());
            cell.setNextFocusRightId(cellViews.get(right).getId());
            cell.setNextFocusUpId(up < 0
                ? chip.getId() : cellViews.get(up).getId());
            cell.setNextFocusDownId(down < 0
                ? (moreVisible ? moreBtn.getId() : backBtn.getId())
                : cellViews.get(down).getId());
        }
        int lastCell = total > 0
            ? cellViews.get(total - 1).getId() : chip.getId();
        moreBtn.setNextFocusUpId(lastCell);
        moreBtn.setNextFocusDownId(moreBtn.getId());
        moreBtn.setNextFocusLeftId(moreBtn.getId());
        moreBtn.setNextFocusRightId(backBtn.getId());
        backBtn.setNextFocusUpId(lastCell);
        backBtn.setNextFocusDownId(backBtn.getId());
        backBtn.setNextFocusLeftId(moreVisible
            ? moreBtn.getId() : backBtn.getId());
        backBtn.setNextFocusRightId(backBtn.getId());
    }
}
