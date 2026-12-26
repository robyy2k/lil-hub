package com.lilgoat.jammifytv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

/**
 * Abrir ao iniciar (v2.34.0, só versão TV/projetor): ligou a TV
 * ou o projetor, o Lil Hub abre sozinho e vira a tela da casa.
 * Opt-in em Ajustes → Aparelho → Sobre e atualização → Abrir ao iniciar (desligado por
 * padrão). Espera a tela inicial do aparelho assentar antes de
 * abrir, pra não brigar com o launcher no boot.
 */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(final Context ctx, Intent intent) {
        String action = intent == null ? "" : intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
                && !"android.intent.action.QUICKBOOT_POWERON".equals(action)
                && !"com.htc.intent.action.QUICKBOOT_POWERON".equals(action))
            return;
        SharedPreferences prefs =
            ctx.getSharedPreferences("lilhub", Context.MODE_PRIVATE);
        if (!prefs.getBoolean("set_boot_start", false)) return;
        final PendingResult pending = goAsync();
        new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
            public void run() {
                try {
                    Intent open = new Intent(ctx, MainActivity.class);
                    open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    open.putExtra("boot_start", true);
                    ctx.startActivity(open);
                    android.util.Log.i("LilHub", "abrir ao iniciar: hub aberto no boot");
                } catch (Exception e) {
                    android.util.Log.i("LilHub", "abrir ao iniciar falhou: " + e);
                } finally {
                    pending.finish();
                }
            }
        }, 2500);
    }
}
