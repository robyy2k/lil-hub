package com.lilgoat.jammifytv;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;

/**
 * Aviso de nova versao (v2.25.0).
 *
 * Ao abrir o app (depois de alguns segundos, em segundo plano e
 * sem travar nada), confere a versao mais recente publicada em
 * github.com/robyy2k/lil-hub. Se houver versao nova:
 *  - aviso dentro do app, no maximo 1x por dia para a mesma
 *    versao, com "Atualizar agora", "Lembrar depois" e
 *    "Nao lembrar desta versao";
 *  - no celular, tambem uma notificacao (mesmo limite de 1x/dia).
 * "Atualizar agora" abre direto o download do arquivo certo
 * (TV ou celular) da nova versao; se nao houver arquivo, abre a
 * pagina da versao. Falha de rede na checagem automatica e
 * silenciosa: nada aparece. Em Ajustes -> Sobre, "Procurar
 * atualizacao" confere na hora e sempre responde.
 *
 * Na tela, linguagem para leigos: nada de termo tecnico.
 */
class UpdateChecker {
    private static final String LATEST_URL =
        "https://api.github.com/repos/robyy2k/lil-hub/releases/latest";
    private static final String RELEASES_PAGE =
        "https://github.com/robyy2k/lil-hub/releases";
    private static final long CHECK_EVERY_MS = 60L * 60 * 1000;      // 1h
    private static final long NOTICE_EVERY_MS = 24L * 60 * 60 * 1000; // 1 dia
    private static final int NOTIF_ID = 2501;

    private final MainActivity a;
    private boolean checking = false;
    private int deferrals = 0;

    UpdateChecker(MainActivity activity) { a = activity; }

    static class Release {
        String version = "";   // sem o "v" da frente
        String pageUrl = "";   // pagina da versao
        String downloadUrl = ""; // arquivo certo p/ este aparelho
        String notes = "";     // resumo curto, ja limpo
    }

    // ---------- entrada ----------
    /** Checagem automatica ao abrir: discreta e silenciosa. */
    void checkOnOpen() {
        a.ui.postDelayed(new Runnable() { public void run() {
            long last = a.prefs.getLong("upd_last_check_at", 0);
            if (System.currentTimeMillis() - last < CHECK_EVERY_MS) return;
            check(false);
        }}, 4000);
    }

    /** Botao "Procurar atualizacao" (Ajustes -> Sobre). */
    void checkManual() {
        if (checking) { a.toast("Procurando atualização…"); return; }
        a.toast("Procurando atualização…");
        check(true);
    }

    /** Versao nova ja conhecida e ainda nao instalada ("" se nao). */
    String pendingVersion() {
        String v = a.prefs.getString("upd_available_version", "");
        if (v == null || v.isEmpty()) return "";
        return compareVersions(v, a.appVersionName()) > 0 ? v : "";
    }

    private void check(final boolean manual) {
        if (checking) return;
        checking = true;
        a.net.execute(new Runnable() { public void run() {
            Release rel = null;
            try { rel = fetchLatest(); } catch (Throwable ignored) {}
            final Release found = rel;
            a.ui.post(new Runnable() { public void run() {
                checking = false;
                if (a.isFinishing()) return;
                if (found == null) {
                    // Automatica: silencio. Manual: resposta honesta.
                    if (manual) showInfo("Não consegui procurar agora",
                        "Confira sua internet e tente de novo daqui a pouco.");
                    return;
                }
                a.prefs.edit()
                    .putLong("upd_last_check_at", System.currentTimeMillis())
                    .apply();
                String current = a.appVersionName();
                if (compareVersions(found.version, current) <= 0) {
                    a.prefs.edit().remove("upd_available_version")
                        .remove("upd_available_url").apply();
                    if (manual) showInfo("Você já está na versão mais nova",
                        "O Lil Hub v" + current + " é a versão mais recente. "
                        + "Quando sair uma nova, o app avisa aqui dentro.");
                    return;
                }
                // Versao nova existe: guarda p/ a tela Sobre mostrar.
                a.prefs.edit()
                    .putString("upd_available_version", found.version)
                    .putString("upd_available_url", found.downloadUrl)
                    .apply();
                if (manual) { showUpdate(found, current); return; }
                maybeNotify(found, current);
            }});
        }});
    }

    // ---------- aviso (maximo 1x/dia por versao) ----------
    private void maybeNotify(final Release rel, final String current) {
        String dismissed = a.prefs.getString("upd_dismissed_version", "");
        if (rel.version.equals(dismissed)) return;
        long now = System.currentTimeMillis();
        String noticedVersion = a.prefs.getString("upd_notice_version", "");
        long noticedAt = a.prefs.getLong("upd_notice_at", 0);
        if (rel.version.equals(noticedVersion)
                && now - noticedAt < NOTICE_EVERY_MS) return;
        // Nao interrompe filme/canal nem outra janela aberta:
        // tenta de novo em 1 minuto, algumas vezes nesta sessao.
        if (a.cinePlayerOpen || a.overlayHost.getVisibility() == View.VISIBLE) {
            if (deferrals < 5) {
                deferrals++;
                a.ui.postDelayed(new Runnable() { public void run() {
                    if (!a.isFinishing()) maybeNotify(rel, current);
                }}, 60000);
            }
            return;
        }
        a.prefs.edit()
            .putString("upd_notice_version", rel.version)
            .putLong("upd_notice_at", now)
            .apply();
        if (a.PHONE) notifyPhone(rel);
        showUpdate(rel, current);
    }

    private void notifyPhone(Release rel) {
        try {
            if (Build.VERSION.SDK_INT >= 33
                    && a.checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                        != PackageManager.PERMISSION_GRANTED) return;
            NotificationManager nm = (NotificationManager)
                a.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(
                    "lilhub_updates", "Atualizações do Lil Hub",
                    NotificationManager.IMPORTANCE_DEFAULT);
                nm.createNotificationChannel(ch);
            }
            Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(rel.downloadUrl));
            int flags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(a, NOTIF_ID, open, flags);
            android.app.Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new android.app.Notification.Builder(a, "lilhub_updates")
                : new android.app.Notification.Builder(a);
            b.setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("Nova versão do Lil Hub")
                .setContentText("A versão " + rel.version
                    + " já está disponível. Toque para baixar.")
                .setContentIntent(pi)
                .setAutoCancel(true);
            nm.notify(NOTIF_ID, b.build());
        } catch (Throwable ignored) {}
    }

    // ---------- janelas ----------
    private void showUpdate(final Release rel, String current) {
        String body = "Saiu a versão " + rel.version + " do Lil Hub. "
            + "Você está na versão " + current + ".\n\n"
            + "Toque em Atualizar agora para baixar a nova versão. "
            + "Depois de baixar, abra o arquivo e confirme a instalação: "
            + "suas coisas continuam salvas.";
        if (!rel.notes.isEmpty()) body += "\n\nNovidades:\n" + rel.notes;
        LinearLayout modal = modal("Nova versão disponível", body);
        modal.addView(button("Atualizar agora", true, new View.OnClickListener() {
            public void onClick(View v) {
                a.closeOverlay();
                openDownload(rel.downloadUrl);
            }}), a.lpM(-1, -2, 0, 26, 0, 0));
        modal.addView(button("Lembrar depois", false, new View.OnClickListener() {
            public void onClick(View v) { a.closeOverlay(); }
        }), a.lpM(-1, -2, 0, 12, 0, 0));
        modal.addView(button("Não lembrar desta versão", false,
            new View.OnClickListener() {
            public void onClick(View v) {
                a.prefs.edit().putString("upd_dismissed_version", rel.version)
                    .apply();
                a.closeOverlay();
            }}), a.lpM(-1, -2, 0, 12, 0, 0));
        present(modal);
    }

    private void showInfo(String title, String body) {
        LinearLayout modal = modal(title, body);
        modal.addView(button("Fechar", true, new View.OnClickListener() {
            public void onClick(View v) { a.closeOverlay(); }
        }), a.lpM(-1, -2, 0, 26, 0, 0));
        present(modal);
    }

    private LinearLayout modal(String title, String body) {
        LinearLayout modal = a.col();
        modal.setBackground(a.PHONE ? a.glassDark(28)
            : a.round(0xFF181818, 16));
        a.pad(modal, 44, 36, 44, 36);
        modal.addView(a.tv(title, 27, MainActivity.TXT, true));
        TextView text = a.tv(body, 16, MainActivity.MUT, false);
        text.setLineSpacing(0, 1.2f);
        modal.addView(text, a.lpM(-1, -2, 0, 14, 0, 0));
        return modal;
    }

    private TextView button(String label, boolean primary,
            View.OnClickListener click) {
        TextView b = a.tv(label, 18, primary ? Color.BLACK : MainActivity.TXT, true);
        b.setGravity(Gravity.CENTER);
        a.pad(b, 36, 17, 36, 17);
        if (primary) b.setBackground(a.round(MainActivity.GREEN, 12));
        a.focusable(b, primary ? MainActivity.GREEN : MainActivity.CARD2, 12);
        b.setOnClickListener(click);
        return b;
    }

    private void present(LinearLayout modal) {
        FrameLayout fr = new FrameLayout(a);
        fr.setBackgroundColor(0xCC000000);
        FrameLayout.LayoutParams mp = new FrameLayout.LayoutParams(
            a.PHONE ? -1 : a.s(880), -2);
        if (a.PHONE) mp.setMargins(a.s(36), 0, a.s(36), 0);
        mp.gravity = Gravity.CENTER;
        fr.addView(modal, mp);
        a.overlayKind = "update";
        a.showOverlay(fr);
        // Foco nasce no primeiro botao (Atualizar agora / Fechar).
        final View first = a.firstFocusable(modal);
        if (first != null) a.ui.post(new Runnable() { public void run() {
            first.requestFocus();
        }});
    }

    private void openDownload(String url) {
        try {
            a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Throwable e) {
            a.toast("Não consegui abrir o download. Abra no navegador: "
                + RELEASES_PAGE);
        }
    }

    // ---------- rede / leitura da versao publicada ----------
    private Release fetchLatest() throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(NetGuard.secure(LATEST_URL)).openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(10000);
        c.setRequestProperty("Accept", "application/vnd.github+json");
        c.setRequestProperty("User-Agent", "LilHub/" + a.appVersionName());
        if (c.getResponseCode() != 200) return null;
        InputStream in = c.getInputStream();
        BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
        StringBuilder sb = new StringBuilder();
        String line;
        while ((line = r.readLine()) != null) sb.append(line).append('\n');
        r.close();
        JSONObject o = new JSONObject(sb.toString());
        if (o.optBoolean("draft") || o.optBoolean("prerelease")) return null;
        Release rel = new Release();
        rel.version = cleanVersion(o.optString("tag_name"));
        if (rel.version.isEmpty()) return null;
        rel.pageUrl = o.optString("html_url");
        if (rel.pageUrl.isEmpty()) rel.pageUrl = RELEASES_PAGE;
        rel.downloadUrl = pickDownload(o.optJSONArray("assets"), rel.pageUrl);
        rel.notes = cleanNotes(o.optString("body"));
        return rel;
    }

    /** Arquivo certo para este aparelho; sem arquivo, a pagina. */
    private String pickDownload(JSONArray assets, String pageUrl) {
        if (assets == null) return pageUrl;
        boolean phone = a.getPackageName().endsWith(".phone") || a.PHONE;
        // Edicao Android TV Segura baixa o APK dela, nunca o da
        // TV normal (pacote diferente, nao instala por cima).
        String exact = Edition.SECURE_ONLY ? "lilhub-androidtv-segura.apk"
            : phone ? "lilhub-celular.apk" : "lilhub-tv.apk";
        String word = Edition.SECURE_ONLY ? "androidtv"
            : phone ? "celular" : "tv";
        String otherWord = phone ? "tv" : "celular";
        String byWord = "", onlyApk = "";
        int apkCount = 0;
        for (int i = 0; i < assets.length(); i++) {
            JSONObject asset = assets.optJSONObject(i);
            if (asset == null) continue;
            String name = asset.optString("name").toLowerCase(Locale.ROOT);
            String url = asset.optString("browser_download_url");
            if (!name.endsWith(".apk") || url.isEmpty()) continue;
            apkCount++;
            onlyApk = url;
            if (name.equals(exact)) return url;
            if (name.contains(word) && !name.contains(otherWord)) byWord = url;
        }
        if (!byWord.isEmpty()) return byWord;
        if (apkCount == 1) return onlyApk;
        return pageUrl;
    }

    static String cleanVersion(String tag) {
        if (tag == null) return "";
        String v = tag.trim();
        if (v.startsWith("v") || v.startsWith("V")) v = v.substring(1);
        int cut = v.length();
        for (int i = 0; i < v.length(); i++) {
            char ch = v.charAt(i);
            if (!(Character.isDigit(ch) || ch == '.')) { cut = i; break; }
        }
        v = v.substring(0, cut);
        while (v.endsWith(".")) v = v.substring(0, v.length() - 1);
        return v;
    }

    /** >0 se x e mais nova que y, 0 se iguais, <0 se mais velha. */
    static int compareVersions(String x, String y) {
        int[] a = parts(cleanVersion(x)), b = parts(cleanVersion(y));
        for (int i = 0; i < Math.max(a.length, b.length); i++) {
            int av = i < a.length ? a[i] : 0;
            int bv = i < b.length ? b[i] : 0;
            if (av != bv) return av < bv ? -1 : 1;
        }
        return 0;
    }

    private static int[] parts(String v) {
        if (v.isEmpty()) return new int[0];
        String[] raw = v.split("\\.");
        int[] out = new int[raw.length];
        for (int i = 0; i < raw.length; i++) {
            try { out[i] = Integer.parseInt(raw[i]); }
            catch (NumberFormatException e) { out[i] = 0; }
        }
        return out;
    }

    /** Resumo das novidades sem marcacao, curto e legivel. */
    private String cleanNotes(String body) {
        if (body == null) return "";
        StringBuilder out = new StringBuilder();
        for (String raw : body.split("\n")) {
            String line = raw.trim()
                .replaceAll("^#+\\s*", "")
                .replaceAll("^[-*]\\s+", "• ")
                .replace("**", "").replace("__", "").replace("`", "")
                .trim();
            if (line.isEmpty()) continue;
            if (out.length() > 0) out.append('\n');
            out.append(line);
            if (out.length() > 320) break;
        }
        String notes = out.toString().trim();
        if (notes.length() > 360) notes = notes.substring(0, 357).trim() + "…";
        return notes;
    }
}
