package com.lilgoat.jammifytv;

import java.nio.charset.Charset;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Set;

/**
 * Namespace local por identidade (conta ou convidado), logica
 * pura sem Android: quem e o dono dos dados que estao nas
 * preferencias ativas, qual cofre (arquivo de preferencias
 * separado) guarda os dados de cada identidade quando ela sai
 * e quais chaves sao do aparelho (nunca entram no cofre de
 * ninguem nem viajam pra outra conta).
 *
 * Dono: "uid:<uid>" logado, "guest:<guest_id>" convidado,
 * "" desconhecido (instalacao antiga sem dono registrado).
 * O nome do cofre e hash do dono: o arquivo nao carrega uid
 * nem e-mail no nome.
 */
final class AccountScope {
    private AccountScope() {}

    static String ownerFor(String uid, String guestId,
            boolean guestActive) {
        if (uid != null && !uid.isEmpty()) return "uid:" + uid;
        if (guestActive && guestId != null && !guestId.isEmpty())
            return "guest:" + guestId;
        return "";
    }
    static boolean isGuestOwner(String owner) {
        return owner != null && owner.startsWith("guest:");
    }
    static boolean isAccountOwner(String owner) {
        return owner != null && owner.startsWith("uid:");
    }
    static String vaultName(String owner) {
        if (owner == null || owner.isEmpty()) return "";
        try {
            byte[] h = MessageDigest.getInstance("SHA-256")
                .digest(owner.getBytes(Charset.forName("UTF-8")));
            StringBuilder sb = new StringBuilder("lilhub_ns_");
            for (int i = 0; i < 16; i++)
                sb.append(String.format("%02x", h[i] & 0xFF));
            return sb.toString();
        } catch (Exception e) { return ""; }
    }

    // Chaves do aparelho: ficam nas preferencias ativas em
    // qualquer troca e nunca entram no cofre de uma identidade
    // (nem sao restauradas por cima da outra). Inclui as flags
    // do Tempo A (guest_migration_*) e o guest_id: preparo de
    // migracao e do aparelho, nao da conta que saiu.
    private static final Set<String> DEVICE_KEEP = new HashSet<String>();
    static {
        String[] ks = {"fb_login_opens", "fb_login_reminder_at",
            "fb_login_reminder_off", "fb_sync_auto",
            "sync_music_live", "pluto_client_id", "sc_client_id",
            "proxy_fail_at", "proxy_ok_at", "epg_cache_at",
            "pluto_dead_cleaned_v280", "guest_id",
            "guest_migration_ready", "guest_migration_ready_at",
            "guest_migration_ready_how",
            "guest_migration_notice_at",
            "guest_migration_notice_count", "acct_owner",
            "sync_device_id",
            // Internet fraca e do aparelho, nao da conta.
            "set_weak_net"};
        for (String k : ks) DEVICE_KEEP.add(k);
    }
    static boolean isDeviceKeepKey(String k) {
        return k != null && DEVICE_KEEP.contains(k);
    }
    // Sessao da conta: nunca vai pro cofre (token nao descansa
    // em arquivo de namespace) e some na troca.
    static boolean isSessionKey(String k) {
        return k != null && (k.equals("fb_uid")
            || k.equals("fb_email") || k.equals("fb_provider")
            || k.equals("fb_id_token_enc")
            || k.equals("fb_refresh_token_enc")
            || k.equals("fb_token_expires_at")
            || k.equals("fb_google_client_secret")
            || k.equals("guest_active"));
    }
    // Indice de downloads nao vai pro cofre: o arquivo baixado
    // e apagado na saida da identidade (comportamento
    // existente) e indice restaurado sem arquivo viraria
    // download fantasma.
    static boolean isDownloadIndexKey(String k) {
        return "movie_downloads".equals(k)
            || "music_downloads".equals(k);
    }
    // Chave de dados da identidade (perfil, biblioteca,
    // historico, Continuar, fila, addons, ajustes pessoais):
    // tudo que nao e do aparelho, sessao nem indice de download.
    static boolean isIdentityKey(String k) {
        return k != null && !isDeviceKeepKey(k)
            && !isSessionKey(k) && !isDownloadIndexKey(k);
    }

    // Resposta assincrona so vale se a identidade nao trocou
    // no caminho: geracao e uid capturados no inicio precisam
    // continuar sendo os atuais.
    static boolean stillCurrent(long genAtStart, long genNow,
            String uidAtStart, String uidNow) {
        if (genAtStart != genNow) return false;
        String a = uidAtStart == null ? "" : uidAtStart;
        String b = uidNow == null ? "" : uidNow;
        return a.equals(b);
    }
}
