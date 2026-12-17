package com.lilgoat.jammifytv;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** Notificacoes de download: progresso enquanto baixa e aviso
 *  de baixado ao terminar (pedido dele 16/12). */
class DownloadUi {
    static int idFor(String title) {
        return 77000 + Math.abs((title == null ? "" : title).hashCode() % 900);
    }
    private static NotificationManager nm(Context c) {
        try {
            NotificationManager m = (NotificationManager)
                c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (m != null && Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(
                    "lilhub_downloads", "Downloads",
                    NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("Progresso dos downloads do Lil Hub");
                m.createNotificationChannel(ch);
            }
            return m;
        } catch (Exception e) { return null; }
    }
    private static Notification.Builder base(Context c, String title) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(c, "lilhub_downloads")
            : new Notification.Builder(c);
        try {
            Intent i = new Intent(c, MainActivity.class);
            i.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= 23
                    ? PendingIntent.FLAG_IMMUTABLE : 0);
            b.setContentIntent(PendingIntent.getActivity(
                c, idFor(title), i, flags));
        } catch (Exception ignored) {}
        return b;
    }
    static void progress(Context c, String title, int pct) {
        try {
            if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(
                    "android.permission.POST_NOTIFICATIONS")
                    != android.content.pm.PackageManager.PERMISSION_GRANTED)
                return;
            NotificationManager m = nm(c); if (m == null) return;
            int p = Math.max(0, Math.min(100, pct));
            Notification.Builder b = base(c, title)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle("Baixando " + title)
                .setContentText(p > 0 ? p + "%" : "Começando…")
                .setOngoing(true).setOnlyAlertOnce(true)
                .setProgress(100, p, p <= 0);
            m.notify(idFor(title), b.build());
        } catch (Exception ignored) {}
    }
    static void done(Context c, String title) {
        try {
            if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(
                    "android.permission.POST_NOTIFICATIONS")
                    != android.content.pm.PackageManager.PERMISSION_GRANTED)
                return;
            NotificationManager m = nm(c); if (m == null) return;
            Notification.Builder b = base(c, title)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("Baixado ✓")
                .setContentText(title + " já está no aparelho.")
                .setAutoCancel(true).setProgress(0, 0, false);
            m.notify(idFor(title), b.build());
        } catch (Exception ignored) {}
    }
    static void failed(Context c, String title) {
        try {
            NotificationManager m = nm(c); if (m == null) return;
            Notification.Builder b = base(c, title)
                .setSmallIcon(android.R.drawable.stat_notify_error)
                .setContentTitle("Download não concluído")
                .setContentText(title)
                .setAutoCancel(true).setProgress(0, 0, false);
            m.notify(idFor(title), b.build());
        } catch (Exception ignored) {}
    }
}
