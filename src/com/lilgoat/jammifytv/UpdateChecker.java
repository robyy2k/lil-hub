package com.lilgoat.jammifytv;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.core.content.FileProvider;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Atualizacao dentro do proprio app (item 13, 19/12/2026).
 *
 * Ao abrir (depois de alguns segundos, em segundo plano e sem
 * travar nada), confere a versao mais recente publicada. Se
 * houver versao nova: aviso dentro do app, no maximo 1x por dia
 * para a mesma versao; no celular, tambem notificacao.
 *
 * "Atualizar agora" baixa o arquivo certo da edicao (celular,
 * TV/projetor ou Android TV Segura) em segundo plano, pelo
 * proprio app, com progresso na tela, cancelavel e sem travar o
 * uso. Ao terminar, confere pacote, versao maior e mesma
 * assinatura do app instalado; so entao aparece na tela o pedido
 * para instalar pelo instalador do sistema. A pessoa nunca abre
 * navegador nem pagina de download. Erro de rede mostra
 * mensagem simples com "Tentar de novo".
 *
 * A fonte por tras continua sendo a versao publica
 * (UpdateEndpoint, gerado no build: producao por padrao; URL de
 * teste local so entra em build de teste via LILHUB_UPDATE_URL).
 * Na tela, linguagem para leigos: nada de termo tecnico.
 */
class UpdateChecker {
    private static final long CHECK_EVERY_MS = 60L * 60 * 1000;      // 1h
    private static final long NOTICE_EVERY_MS = 24L * 60 * 60 * 1000; // 1 dia
    private static final int NOTIF_ID = 2501;

    private final MainActivity a;
    private boolean checking = false;
    private int deferrals = 0;

    // Estado do download em segundo plano.
    private volatile boolean downloading = false;
    private volatile boolean cancelRequested = false;
    private volatile long downloadDone = 0;
    private volatile long downloadTotal = -1;
    private Release downloadingRelease = null;
    private boolean waitingPermission = false;
    // Views da janela de progresso (atualizadas sem reabrir).
    private TextView progressText = null;
    private View progressFill = null;
    private FrameLayout progressTrack = null;
    private long lastProgressUiAt = 0;

    UpdateChecker(MainActivity activity) { a = activity; }

    static class Release {
        String version = "";   // sem o "v" da frente
        String downloadUrl = ""; // arquivo certo p/ este aparelho
        long size = -1;
        String digest = "";    // sha256 da API, quando houver
        String notes = "";     // resumo curto, ja limpo
        boolean signatureMigration = false; // Tempo A
    }

    // Trava do Tempo A: versao com troca de assinatura so
    // entra com preparo confirmado (conta sincronizada ou
    // backup exportado). Vale em todos os caminhos.
    private boolean migrationBlocked(Release rel) {
        return rel != null && UpdateCore.signatureMigrationBlocked(
            rel.signatureMigration,
            a.hub != null && a.hub.guestMigrationReady());
    }
    private boolean downloadedMigrationBlocked() {
        return a.prefs.getBoolean("upd_downloaded_migration", false)
            && !(a.hub != null && a.hub.guestMigrationReady());
    }
    private void showMigrationBlocked(final Release rel) {
        String version = rel != null ? rel.version : readyVersion();
        LinearLayout modal = modal("Antes de atualizar, guarde suas coisas",
            "A versão " + version + " troca a assinatura do app. "
            + "Sem conta nem backup, suas coisas podem apagar "
            + "nessa troca, e downloads offline precisam baixar "
            + "de novo.\n\n"
            + "Por isso o app ainda não vai baixar essa versão. "
            + "Crie uma conta grátis ou guarde um backup agora; "
            + "depois a atualização libera.");
        modal.addView(button("Criar conta grátis", true,
            new View.OnClickListener() {
            public void onClick(View v) {
                a.closeOverlay();
                if (a.hub != null) a.hub.showLoginModal(true);
            }}), a.lpM(-1, -2, 0, 26, 0, 0));
        modal.addView(button("Guardar backup agora", false,
            new View.OnClickListener() {
            public void onClick(View v) {
                a.closeOverlay();
                if (a.hub != null) a.hub.exportBackup();
            }}), a.lpM(-1, -2, 0, 12, 0, 0));
        modal.addView(button("Agora não", false,
            new View.OnClickListener() {
            public void onClick(View v) { a.closeOverlay(); }
        }), a.lpM(-1, -2, 0, 12, 0, 0));
        present(modal, "update-migration");
    }

    private long installedCode() {
        try {
            PackageInfo info = a.getPackageManager()
                .getPackageInfo(a.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28
                ? info.getLongVersionCode() : info.versionCode;
        } catch (Throwable e) { return 0; }
    }

    // ---------- entrada ----------
    /** Checagem automatica ao abrir: discreta e silenciosa. */
    void checkOnOpen() {
        a.ui.postDelayed(new Runnable() { public void run() {
            // Ja baixou numa sessao anterior e nao instalou:
            // oferece instalar antes de procurar de novo.
            if (readyFile() != null) { maybeShowInstallReady(); return; }
            long last = a.prefs.getLong("upd_last_check_at", 0);
            if (System.currentTimeMillis() - last < CHECK_EVERY_MS) return;
            check(false);
        }}, 4000);
    }

    /** Botao "Procurar atualizacao" (Ajustes -> Sobre). */
    void checkManual() {
        if (downloading) { showProgress(); return; }
        if (readyFile() != null) { showInstallReady(); return; }
        if (a.prefs.getBoolean("upd_available_migration", false)
                && !(a.hub != null && a.hub.guestMigrationReady())
                && !pendingVersionRaw().isEmpty()) {
            Release rel = new Release();
            rel.version = pendingVersionRaw();
            rel.signatureMigration = true;
            showMigrationBlocked(rel);
            return;
        }
        if (checking) { a.toast("Procurando atualização…"); return; }
        a.toast("Procurando atualização…");
        check(true);
    }

    /** Versao nova ja conhecida e ainda nao instalada ("" se nao). */
    private String pendingVersionRaw() {
        String v = a.prefs.getString("upd_available_version", "");
        if (v == null || v.isEmpty()) return "";
        return UpdateCore.compareVersions(v, a.appVersionName()) > 0 ? v : "";
    }
    String pendingVersion() {
        // Migrada sem preparo nao e empurrada nem pela tela
        // Sobre: so aparece depois de guardar conta/backup.
        if (a.prefs.getBoolean("upd_available_migration", false)
                && !(a.hub != null && a.hub.guestMigrationReady()))
            return "";
        return pendingVersionRaw();
    }

    /** Atualizacao ja baixada e conferida, esperando instalar. */
    boolean hasDownloadedUpdate() { return readyFile() != null; }

    boolean isDownloading() { return downloading; }

    /** Voltou da tela de permissao do sistema: se liberou,
     *  mostra o instalar de novo sem a pessoa procurar. */
    void onResume() {
        if (!waitingPermission) return;
        if (!canInstall()) return;
        waitingPermission = false;
        if (readyFile() != null && !a.isFinishing()) showInstallReady();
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
                    // Automatica: silencio. Manual: resposta honesta
                    // com caminho de tentar de novo.
                    if (manual) showError("Não consegui procurar agora",
                        "Confira sua internet e tente de novo.",
                        new Runnable() { public void run() {
                            checkManual();
                        }});
                    return;
                }
                a.prefs.edit()
                    .putLong("upd_last_check_at", System.currentTimeMillis())
                    .apply();
                String current = a.appVersionName();
                boolean alreadyInstalled =
                    !found.digest.isEmpty()
                    && found.digest.equals(a.prefs.getString(
                        "upd_last_verified_digest", ""))
                    && installedCode() >= a.prefs.getLong(
                        "upd_last_verified_code", Long.MAX_VALUE);
                // Numeracao unificada desde a v2.37.58 (celular,
                // TV e Segura com o mesmo numero da tag): a
                // comparacao com a tag vale para toda edicao e
                // nao reoferece a build ja instalada.
                if (alreadyInstalled
                        || UpdateCore.compareVersions(
                            found.version, current) <= 0) {
                    a.prefs.edit().remove("upd_available_version")
                        .remove("upd_available_url")
                        .remove("upd_available_migration").apply();
                    if (manual) showInfo("Você já está na versão mais nova",
                        "O Lil Hub v" + current + " é a versão mais recente. "
                        + "Quando sair uma nova, o app avisa aqui dentro.");
                    return;
                }
                // Versao nova existe: guarda p/ a tela Sobre mostrar.
                a.prefs.edit()
                    .putString("upd_available_version", found.version)
                    .putString("upd_available_url", found.downloadUrl)
                    .putBoolean("upd_available_migration",
                        found.signatureMigration)
                    .apply();
                if (migrationBlocked(found)) {
                    // Nao anuncia como atualizacao comum: manual
                    // explica; automatica chama o aviso de
                    // preparo (cadencia de 7 dias do Tempo A).
                    if (manual) showMigrationBlocked(found);
                    else if (a.hub != null)
                        a.hub.maybeShowGuestMigrationNotice();
                    return;
                }
                if (manual) { showUpdate(found, current); return; }
                maybeNotify(found, current);
            }});
        }});
    }

    // ---------- aviso (maximo 1x/dia por versao) ----------
    private void maybeNotify(final Release rel, final String current) {
        if (migrationBlocked(rel)) return;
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
            // Toque abre o proprio app (a atualizacao baixa e
            // instala dentro dele; nada de navegador).
            Intent open = new Intent(a, MainActivity.class);
            open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(a, NOTIF_ID, open, flags);
            android.app.Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new android.app.Notification.Builder(a, "lilhub_updates")
                : new android.app.Notification.Builder(a);
            b.setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("Nova versão do Lil Hub")
                .setContentText("A versão " + rel.version
                    + " já está disponível. Toque para atualizar no app.")
                .setContentIntent(pi)
                .setAutoCancel(true);
            nm.notify(NOTIF_ID, b.build());
        } catch (Throwable ignored) {}
    }

    // ---------- download em segundo plano ----------
    private File updateDir() { return new File(a.getFilesDir(), "updates"); }

    private File updateFile(String version) {
        return new File(updateDir(), "lilhub-" + version + ".apk");
    }

    /** Arquivo baixado e conferido esperando instalar, ou null. */
    private File readyFile() {
        if (downloadedMigrationBlocked()) {
            // Baixada antes da trava/sem preparo: apaga em vez
            // de oferecer instalar e falhar na assinatura.
            String stale = a.prefs.getString("upd_downloaded_path", "");
            if (stale != null && !stale.isEmpty())
                new File(stale).delete();
            a.prefs.edit().remove("upd_downloaded_path")
                .remove("upd_downloaded_version")
                .remove("upd_downloaded_migration").apply();
            return null;
        }
        String path = a.prefs.getString("upd_downloaded_path", "");
        String version = a.prefs.getString("upd_downloaded_version", "");
        long code = a.prefs.getLong("upd_downloaded_code", 0);
        // Tag da release usa numeracao da TV (v2.37.57) e o
        // celular outra (v2.37.50): quem decide e o codigo.
        if (code > 0 && code <= installedCode()) {
            a.prefs.edit().remove("upd_downloaded_path")
                .remove("upd_downloaded_version")
                .remove("upd_downloaded_code")
                .remove("upd_downloaded_migration").apply();
            return null;
        }
        if (path == null || path.isEmpty() || version == null
                || (code <= 0 && UpdateCore.compareVersions(
                    version, a.appVersionName()) <= 0))
            return null;
        File f = new File(path);
        return f.isFile() && f.length() > 0 ? f : null;
    }

    private String readyVersion() {
        String v = a.prefs.getString("upd_downloaded_version", "");
        return v == null ? "" : v;
    }

    private void startDownload(final Release rel) {
        if (migrationBlocked(rel)) {
            showMigrationBlocked(rel); return;
        }
        if (downloading) { showProgress(); return; }
        if (rel.downloadUrl == null || rel.downloadUrl.isEmpty()) {
            showError("Atualização indisponível",
                "Não achei o arquivo da versão " + rel.version
                + " para este aparelho. Tente de novo mais tarde.",
                new Runnable() { public void run() { checkManual(); }});
            return;
        }
        downloading = true;
        cancelRequested = false;
        downloadDone = 0;
        downloadTotal = rel.size;
        downloadingRelease = rel;
        showProgress();
        final File dest = updateFile(rel.version);
        a.net.execute(new Runnable() { public void run() {
            Throwable failure = null;
            boolean cancelled = false;
            final UpdateCore.VerifyResult[] verified =
                new UpdateCore.VerifyResult[1];
            try {
                UpdateCore.download(rel.downloadUrl, dest, rel.size,
                    new UpdateCore.Progress() {
                        public void onProgress(long done, long total) {
                            downloadDone = done;
                            if (total > 0) downloadTotal = total;
                            maybeRefreshProgress();
                        }
                    },
                    new UpdateCore.Cancel() {
                        public boolean cancelled() {
                            return cancelRequested;
                        }
                    },
                    new UpdateCore.Rewriter() {
                        public String rewrite(String url) {
                            return NetGuard.secure(url);
                        }
                    });
                // Confere antes de oferecer instalar: mesmo app,
                // versao maior, mesma assinatura.
                // Digest da API (quando fornece) confere antes
                // de qualquer outra conferencia.
                if (rel.digest != null
                        && rel.digest.startsWith("sha256:")
                        && !UpdateCore.sha256Hex(dest).equals(
                            rel.digest.substring(7))) {
                    dest.delete();
                    throw new IllegalStateException(
                        "conferencia: digest");
                }
                UpdateCore.VerifyResult vr = verifyApk(dest);
                verified[0] = vr;
                if (!vr.ok) {
                    dest.delete();
                    failure = new IllegalStateException(
                        "conferencia: " + vr.reason);
                }
            } catch (UpdateCore.CancelledException e) {
                cancelled = true;
            } catch (Throwable e) {
                failure = e;
            }
            final Throwable fail = failure;
            final boolean wasCancelled = cancelled;
            a.ui.post(new Runnable() { public void run() {
                downloading = false;
                downloadingRelease = null;
                if (a.isFinishing()) return;
                boolean progressOpen = "update-download".equals(a.overlayKind)
                    && a.overlayHost.getVisibility() == View.VISIBLE;
                if (wasCancelled) {
                    if (progressOpen) a.closeOverlay();
                    a.toast("Download cancelado");
                    return;
                }
                if (fail != null) {
                    boolean conference = fail instanceof IllegalStateException;
                    showError(conference
                            ? "A atualização não passou na conferência"
                            : "Não consegui baixar a atualização",
                        conference
                            ? conferenceMessage(fail)
                              + " Nada foi instalado. Tente de novo."
                            : "Confira sua internet e tente de novo. "
                              + "Nada foi instalado.",
                        new Runnable() { public void run() {
                            startDownload(rel);
                        }});
                    return;
                }
                a.prefs.edit()
                    .putString("upd_downloaded_path", dest.getAbsolutePath())
                    .putString("upd_downloaded_version",
                        verified[0] != null
                            && !verified[0].archiveVersion.isEmpty()
                            ? verified[0].archiveVersion : rel.version)
                    .putLong("upd_downloaded_code",
                        verified[0] == null ? 0 : verified[0].archiveCode)
                    .putString("upd_last_verified_digest",
                        rel.digest == null ? "" : rel.digest)
                    .putLong("upd_last_verified_code",
                        verified[0] == null ? 0 : verified[0].archiveCode)
                    .putBoolean("upd_downloaded_migration",
                        rel.signatureMigration)
                    .apply();
                // Aparece na tela para instalar, sem interromper
                // filme/canal nem outra janela: nesse caso avisa e
                // fica em Ajustes > Sobre.
                if (progressOpen
                        || (!a.cinePlayerOpen
                            && a.overlayHost.getVisibility() != View.VISIBLE)) {
                    showInstallReady();
                } else {
                    a.toast("Atualização baixada. Para instalar, abra "
                        + "Ajustes, Sobre, Procurar atualização.");
                }
            }});
        }});
    }

    private void cancelDownload() {
        if (!downloading) return;
        cancelRequested = true;
        if (progressText != null)
            progressText.setText("Cancelando…");
    }

    private String conferenceMessage(Throwable fail) {
        String msg = fail == null ? "" : String.valueOf(fail.getMessage());
        return conferenceMessage(msg.startsWith("conferencia: ")
            ? msg.substring(13) : msg);
    }
    private String conferenceMessage(String reason) {
        if ("package".equals(reason))
            return "O arquivo baixado é de outra edição do Lil Hub.";
        if ("code".equals(reason))
            return "O arquivo baixado não é mais novo que o app instalado.";
        if ("signature".equals(reason))
            return "A assinatura do arquivo baixado não confere com a deste app.";
        if ("digest".equals(reason))
            return "O arquivo baixado veio diferente do publicado.";
        return "Não consegui conferir o arquivo baixado.";
    }

    // ---------- conferencia do APK baixado ----------
    private UpdateCore.VerifyResult verifyApk(File file) {
        try {
            PackageManager pm = a.getPackageManager();
            // Arquivo ainda nao instalado: pedir as duas
            // fontes. Em alguns Android, archive com so
            // GET_SIGNING_CERTIFICATES volta sem signingInfo e
            // a conferencia acusava assinatura sem ler nada.
            int flags = PackageManager.GET_SIGNATURES;
            if (Build.VERSION.SDK_INT >= 28)
                flags |= PackageManager.GET_SIGNING_CERTIFICATES;
            PackageInfo archive = pm.getPackageArchiveInfo(
                file.getAbsolutePath(), flags);
            PackageInfo installed = pm.getPackageInfo(a.getPackageName(), flags);
            if (archive == null || installed == null)
                return new UpdateCore.VerifyResult(false, "unreadable");
            long archiveCode = Build.VERSION.SDK_INT >= 28
                ? archive.getLongVersionCode() : archive.versionCode;
            long installedCode = Build.VERSION.SDK_INT >= 28
                ? installed.getLongVersionCode() : installed.versionCode;
            UpdateCore.VerifyResult vr = UpdateCore.verify(
                a.getPackageName(), installedCode,
                archive.packageName, archiveCode,
                certDigests(installed), certDigests(archive));
            vr.archiveCode = archiveCode;
            vr.archiveVersion = archive.versionName == null
                ? "" : archive.versionName;
            return vr;
        } catch (Throwable e) {
            return new UpdateCore.VerifyResult(false, "unreadable");
        }
    }

    private Set<String> certDigests(PackageInfo info) {
        Set<String> out = new HashSet<String>();
        try {
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= 28 && info.signingInfo != null) {
                sigs = info.signingInfo.getApkContentsSigners();
                if (sigs == null || sigs.length == 0)
                    sigs = info.signingInfo
                        .getSigningCertificateHistory();
            }
            if (sigs == null || sigs.length == 0)
                sigs = info.signatures;
            if (sigs == null) return out;
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            for (Signature sig : sigs) {
                if (sig == null) continue;
                out.add(UpdateCore.hex(md.digest(sig.toByteArray())));
            }
        } catch (Throwable ignored) {}
        return out;
    }

    // ---------- instalar pelo instalador do sistema ----------
    private boolean canInstall() {
        // Edicao Segura nao pede a permissao de instalar apps
        // (scanner de TV aponta): chama o instalador do sistema
        // direto e ele decide na tela.
        if (Edition.SECURE_ONLY) return true;
        if (Build.VERSION.SDK_INT < 26) return true;
        try { return a.getPackageManager().canRequestPackageInstalls(); }
        catch (Throwable e) { return false; }
    }

    private void maybeShowInstallReady() {
        if (a.cinePlayerOpen || a.overlayHost.getVisibility() == View.VISIBLE) {
            if (deferrals < 5) {
                deferrals++;
                a.ui.postDelayed(new Runnable() { public void run() {
                    if (!a.isFinishing() && readyFile() != null)
                        maybeShowInstallReady();
                }}, 60000);
            }
            return;
        }
        showInstallReady();
    }

    private void tryInstall() {
        if (downloadedMigrationBlocked()) {
            readyFile(); // limpa o arquivo incompativel
            showMigrationBlocked(null);
            return;
        }
        final File file = readyFile();
        if (file == null) {
            showError("Atualização não encontrada",
                "O arquivo baixado sumiu. Procure a atualização de novo.",
                new Runnable() { public void run() { checkManual(); }});
            return;
        }
        if (!canInstall()) { showPermission(); return; }
        // Confere de novo na hora de chamar o instalador.
        a.net.execute(new Runnable() { public void run() {
            final UpdateCore.VerifyResult vr = verifyApk(file);
            a.ui.post(new Runnable() { public void run() {
                if (a.isFinishing()) return;
                if (!vr.ok) {
                    file.delete();
                    a.prefs.edit().remove("upd_downloaded_path")
                        .remove("upd_downloaded_version")
                        .remove("upd_downloaded_migration").apply();
                    showError("A atualização não passou na conferência",
                        conferenceMessage(vr.reason)
                        + " Nada foi instalado. "
                        + "Procure a atualização de novo.",
                        new Runnable() { public void run() {
                            checkManual();
                        }});
                    return;
                }
                launchInstaller(file);
            }});
        }});
    }

    private void launchInstaller(File file) {
        try {
            String authority = a.getPackageName() + ".fileprovider";
            Uri uri = FileProvider.getUriForFile(a, authority, file);
            UpdateCore.IntentSpec spec =
                UpdateCore.installIntentSpec(authority, file.getName());
            Intent intent = new Intent(spec.action);
            intent.setDataAndType(uri, spec.mime);
            intent.addFlags(spec.flags);
            a.startActivity(intent);
        } catch (Throwable e) {
            showError("Não consegui abrir o instalador",
                "O aparelho não abriu a tela de instalação. "
                + "Tente de novo.",
                new Runnable() { public void run() { tryInstall(); }});
        }
    }

    private void openInstallPermission() {
        waitingPermission = true;
        try {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + a.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(intent);
            return;
        } catch (Throwable ignored) {}
        try {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(intent);
        } catch (Throwable e) {
            waitingPermission = false;
            a.toast("Não consegui abrir a permissão. Abra os Ajustes "
                + "do aparelho, Apps, Lil Hub, e permita instalar "
                + "aplicativos.");
        }
    }

    // ---------- janelas ----------
    private void showUpdate(final Release rel, String current) {
        String body = "Saiu a versão " + rel.version + " do Lil Hub. "
            + "Você está na versão " + current + ".\n\n"
            + "Toque em Atualizar agora: o próprio app baixa a nova "
            + "versão em segundo plano e, quando terminar, mostra "
            + "na tela para instalar. Suas coisas continuam salvas.";
        if (!rel.notes.isEmpty()) body += "\n\nNovidades:\n" + rel.notes;
        LinearLayout modal = modal("Nova versão disponível", body);
        modal.addView(button("Atualizar agora", true, new View.OnClickListener() {
            public void onClick(View v) { startDownload(rel); }}),
            a.lpM(-1, -2, 0, 26, 0, 0));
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
        present(modal, "update");
    }

    private void showProgress() {
        String version = downloadingRelease != null
            ? downloadingRelease.version : "";
        LinearLayout modal = modal("Baixando atualização",
            "Baixando a versão " + version + " em segundo plano. "
            + "Você pode continuar usando o app: quando terminar, "
            + "aparece na tela para instalar.");
        progressTrack = new FrameLayout(a);
        progressTrack.setBackground(a.round(MainActivity.CARD2, 8));
        progressFill = new View(a);
        progressFill.setBackground(a.round(MainActivity.GREEN, 8));
        progressTrack.addView(progressFill,
            new FrameLayout.LayoutParams(0, -1));
        modal.addView(progressTrack, a.lpM(-1, a.s(14), 0, 22, 0, 0));
        progressText = a.tv(progressLabel(), 16, MainActivity.MUT, false);
        modal.addView(progressText, a.lpM(-1, -2, 0, 12, 0, 0));
        modal.addView(button("Continuar usando o app", true,
            new View.OnClickListener() {
            public void onClick(View v) { a.closeOverlay(); }
        }), a.lpM(-1, -2, 0, 24, 0, 0));
        modal.addView(button("Cancelar download", false,
            new View.OnClickListener() {
            public void onClick(View v) { cancelDownload(); }
        }), a.lpM(-1, -2, 0, 12, 0, 0));
        present(modal, "update-download");
        refreshProgress();
    }

    private String progressLabel() {
        if (downloadTotal > 0) {
            long pct = Math.min(100, downloadDone * 100 / downloadTotal);
            return pct + "% · " + mb(downloadDone) + " de "
                + mb(downloadTotal);
        }
        return mb(downloadDone) + " baixados";
    }

    private String mb(long bytes) {
        return String.format(Locale.ROOT, "%.1f MB",
            bytes / 1048576.0).replace('.', ',');
    }

    private void maybeRefreshProgress() {
        long now = System.currentTimeMillis();
        if (now - lastProgressUiAt < 200) return;
        lastProgressUiAt = now;
        a.ui.post(new Runnable() { public void run() { refreshProgress(); }});
    }

    private void refreshProgress() {
        if (progressText == null || progressTrack == null
                || !"update-download".equals(a.overlayKind)) return;
        progressText.setText(cancelRequested
            ? "Cancelando…" : progressLabel());
        final int trackWidth = progressTrack.getWidth();
        if (trackWidth <= 0 || progressFill == null) {
            if (progressTrack != null)
                progressTrack.post(new Runnable() {
                    public void run() { refreshProgress(); }});
            return;
        }
        double frac = downloadTotal > 0
            ? Math.min(1.0, (double) downloadDone / downloadTotal) : 0;
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams)
            progressFill.getLayoutParams();
        lp.width = (int) Math.round(trackWidth * frac);
        progressFill.setLayoutParams(lp);
    }

    private void showInstallReady() {
        String version = readyVersion();
        LinearLayout modal = modal("Atualização pronta",
            "A versão " + version + " já baixou e foi conferida. "
            + "Toque em Instalar agora e confirme na tela do "
            + "aparelho. Suas coisas continuam salvas.");
        modal.addView(button("Instalar agora", true,
            new View.OnClickListener() {
            public void onClick(View v) { tryInstall(); }
        }), a.lpM(-1, -2, 0, 26, 0, 0));
        modal.addView(button("Instalar depois", false,
            new View.OnClickListener() {
            public void onClick(View v) { a.closeOverlay(); }
        }), a.lpM(-1, -2, 0, 12, 0, 0));
        present(modal, "update-install");
    }

    private void showPermission() {
        LinearLayout modal = modal("Falta uma permissão do aparelho",
            "Para instalar a atualização, o aparelho pede sua "
            + "permissão para o Lil Hub instalar aplicativos.\n\n"
            + "Toque em Abrir permissão, ligue a opção para o "
            + "Lil Hub e volte aqui: a tela de instalar aparece "
            + "de novo sozinha.");
        modal.addView(button("Abrir permissão", true,
            new View.OnClickListener() {
            public void onClick(View v) { openInstallPermission(); }
        }), a.lpM(-1, -2, 0, 26, 0, 0));
        modal.addView(button("Já permiti, instalar agora", false,
            new View.OnClickListener() {
            public void onClick(View v) {
                if (canInstall()) tryInstall();
                else a.toast("Ainda falta ligar a permissão "
                    + "para o Lil Hub.");
            }
        }), a.lpM(-1, -2, 0, 12, 0, 0));
        modal.addView(button("Voltar", false, new View.OnClickListener() {
            public void onClick(View v) { showInstallReady(); }
        }), a.lpM(-1, -2, 0, 12, 0, 0));
        present(modal, "update-permission");
    }

    private void showInfo(String title, String body) {
        LinearLayout modal = modal(title, body);
        modal.addView(button("Fechar", true, new View.OnClickListener() {
            public void onClick(View v) { a.closeOverlay(); }
        }), a.lpM(-1, -2, 0, 26, 0, 0));
        present(modal, "update");
    }

    private void showError(String title, String body,
            final Runnable retry) {
        LinearLayout modal = modal(title, body);
        if (retry != null) {
            modal.addView(button("Tentar de novo", true,
                new View.OnClickListener() {
                public void onClick(View v) { retry.run(); }
            }), a.lpM(-1, -2, 0, 26, 0, 0));
            modal.addView(button("Fechar", false,
                new View.OnClickListener() {
                public void onClick(View v) { a.closeOverlay(); }
            }), a.lpM(-1, -2, 0, 12, 0, 0));
        } else {
            modal.addView(button("Fechar", true,
                new View.OnClickListener() {
                public void onClick(View v) { a.closeOverlay(); }
            }), a.lpM(-1, -2, 0, 26, 0, 0));
        }
        present(modal, "update-error");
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

    private void present(LinearLayout modal, String kind) {
        FrameLayout fr = new FrameLayout(a);
        fr.setBackgroundColor(0xCC000000);
        FrameLayout.LayoutParams mp = new FrameLayout.LayoutParams(
            a.PHONE ? -1 : a.s(880), -2);
        if (a.PHONE) mp.setMargins(a.s(36), 0, a.s(36), 0);
        mp.gravity = Gravity.CENTER;
        fr.addView(modal, mp);
        a.overlayKind = kind;
        a.showOverlay(fr);
        // Foco nasce no primeiro botao (D-pad alcanca todos).
        final View first = a.firstFocusable(modal);
        if (first != null) a.ui.post(new Runnable() { public void run() {
            first.requestFocus();
        }});
    }

    // ---------- rede / leitura da versao publicada ----------
    private Release fetchLatest() throws Exception {
        // Manifesto so da fonte permitida (https + host da
        // lista), redirect idem, teto de 1 MB.
        if (!UpdateCore.allowedUpdateUrl(UpdateEndpoint.LATEST_URL))
            return null;
        HttpURLConnection c = NetGuard.openFollowing(
            UpdateEndpoint.LATEST_URL, "GET", null, null, null,
            "LilHub/" + a.appVersionName(),
            "application/vnd.github+json", 8000, 10000,
            new java.util.function.Predicate<String>() {
                public boolean test(String u) {
                    return UpdateCore.allowedUpdateUrl(u);
                }
            });
        try {
        if (!UpdateCore.allowedUpdateUrl(c.getURL().toString()))
            return null;
        if (c.getResponseCode() != 200) return null;
        InputStream in = c.getInputStream();
        BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
        StringBuilder sb = new StringBuilder();
        char[] buf = new char[16384]; int n;
        while ((n = r.read(buf)) > 0) {
            if (sb.length() + n > UpdateCore.MAX_MANIFEST_BYTES)
                return null;
            sb.append(buf, 0, n);
        }
        r.close();
        UpdateCore.Manifest m = UpdateCore.parseManifest(sb.toString());
        if (m.draft || m.prerelease || m.version.isEmpty()) return null;
        Release rel = new Release();
        rel.version = m.version;
        rel.notes = m.notes;
        rel.signatureMigration = m.signatureMigration;
        // Edicao pelo pacote instalado, nunca pela largura
        // da tela: celular baixa so LilHub-celular.apk, TV so
        // LilHub-TV.apk e Segura so LilHub-AndroidTV-Segura.apk.
        UpdateCore.Asset asset = UpdateCore.pickAssetForPackage(
            m, a.getPackageName());
        if (asset != null
                && UpdateCore.allowedUpdateUrl(asset.url)) {
            rel.downloadUrl = asset.url;
            rel.size = asset.size;
            rel.digest = asset.digest;
        }
        return rel;
        } finally { c.disconnect(); }
    }
}
