package com.lilgoat.jammifytv;

import android.content.SharedPreferences;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.text.InputType;
import android.text.method.PasswordTransformationMethod;
import android.view.Gravity;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Integracao Android da criptografia de ponta a ponta
 * (etapas 3A/3B): chave da conta (DEK) guardada neste
 * aparelho, tela Seguranca da nuvem nos Ajustes, aprovacao
 * de outro aparelho por QR + codigo curto na rede local e
 * embrulhos sincronizaveis no documento
 * users/{uid}/security/e2e_keys (schema fechado igual ao PC).
 *
 * O que esta etapa faz e nao faz:
 *  - LE pacote/music_now v3 cifrados quando a DEK local abre;
 *    sem DEK ou com tag quebrada, falha limpa sem gravar nada
 *    por cima (HubFeatures).
 *  - Cria a DEK, embrulha com senha da conta (PBKDF2 + sal) e
 *    com codigo de recuperacao de 128 bits, e transfere a DEK
 *    embrulhada para outro aparelho aprovado (QR X25519,
 *    uso unico, 5 minutos, mesmo Wi-Fi, mesma conta).
 *  - BAIXA embrulhos da nuvem (leitura, vale com a trava
 *    desligada): valida formato/tipo/keyId/integridade do
 *    schema antes de importar, mescla por metodo sem
 *    sobrescrever embrulho de outra chave e, se as regras
 *    novas ainda nao estiverem publicadas, a recusa e limpa
 *    e nada muda neste aparelho.
 *  - NAO escreve v3 nem sobe embrulho com a trava desligada:
 *    E2eCore.WRITE_V3_ENABLED e false por padrao (escrita de
 *    teste desligada) e a recusa acontece antes de qualquer
 *    pedido de escrita. O caminho de subida esta pronto e
 *    so anda com a trava ligada, depois das regras
 *    publicadas. A tela diz isso sem rodeio.
 *
 * A DEK aberta so existe em memoria durante o uso e e limpa
 * depois. Em repouso fica cifrada com chave AES-256 do
 * AndroidKeyStore (alias proprio), com AAD amarrando conta e
 * keyId. Nenhum log carrega DEK, senha, codigo ou embrulho.
 * Convidado nao cria chave: convidado e so local. Perfil
 * infantil passa pelo PIN (kidsExitGuard) em toda acao de
 * chave. Trocar de conta cancela aprovacao pendente.
 */
class E2eHub {
    final HubFeatures h;
    final MainActivity a;

    static final String P_DEK = "e2e_dek_enc";
    static final String P_KEY_ID = "e2e_key_id";
    static final String P_WRAP_PW = "e2e_wrap_password";
    static final String P_WRAP_REC = "e2e_wrap_recovery";
    static final String P_CREATED = "e2e_created_at";
    static final String P_CLOUD = "e2e_cloud_state";
    // Sync de embrulhos (security/e2e_keys): carimbo local do
    // documento, estado, hash sincronizado e ultima conferencia
    // das regras publicadas. Tudo e2e_*: fora de sync/backup.
    static final String P_WRAPS_AT = "e2e_wraps_updated_at";
    static final String P_WRAPS_STATE = "e2e_wraps_state";
    static final String P_WRAPS_SYNCED_AT =
        "e2e_wraps_synced_at";
    static final String P_WRAPS_HASH = "e2e_wraps_synced_hash";
    static final String P_RULES_STATE = "e2e_rules_state";
    static final String P_RULES_AT = "e2e_rules_checked_at";

    // Resultado do sync de embrulhos (thread de rede).
    static final int SYNC_OK = 0;        // igual/sincronizado
    static final int SYNC_DOWNLOADED = 1;
    static final int SYNC_PENDING = 2;   // subiria, trava off
    static final int SYNC_REFUSED = 3;   // regras nao publicadas
    static final int SYNC_CONFLICT = 4;  // outra chave/invalido
    static final int SYNC_NONE = 5;      // nenhum embrulho
    static final int SYNC_FAIL = 6;      // rede/sessao

    // Aprovacao pendente neste aparelho (quem pede a chave).
    private E2eCore.Approval approval;
    private int approvalAttempts;
    private long approvalGen = -1;

    E2eHub(HubFeatures h) {
        this.h = h;
        this.a = h.a;
    }

    // ---------- DEK local (AndroidKeyStore) ----------

    boolean hasDekStored() {
        return !a.prefs.getString(P_DEK, "").isEmpty();
    }

    boolean hasWrap(String method) {
        String raw = a.prefs.getString(
            E2eCore.METHOD_PASSWORD.equals(method)
                ? P_WRAP_PW : P_WRAP_REC, "");
        return E2eCore.wrapPresent(raw, method);
    }

    String cloudState() {
        return a.prefs.getString(P_CLOUD, "");
    }

    void setCloudState(String state) {
        if (state == null) state = "";
        if (!state.equals(cloudState()))
            a.prefs.edit().putString(P_CLOUD, state).apply();
    }

    private SecretKey storeKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        String alias = "lilhub_e2e_store";
        if (ks.containsAlias(alias)) {
            return ((KeyStore.SecretKeyEntry) ks.getEntry(
                alias, null)).getSecretKey();
        }
        KeyGenerator kg = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder(alias,
                KeyProperties.PURPOSE_ENCRYPT
                    | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(
                KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return kg.generateKey();
    }

    private byte[] localAad(String uid, String kid) {
        try {
            return ("lilhub-dek-local-v1|" + uid + "|" + kid)
                .getBytes("UTF-8");
        } catch (Exception e) { return new byte[0]; }
    }

    /** Grava a DEK cifrada pelo Keystore no editor dado.
     *  false = nao gravou nada (Keystore fora do ar). */
    private boolean putDek(SharedPreferences.Editor ed, byte[] dek,
            String uid) {
        try {
            String kid = E2eCore.keyId(dek);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, storeKey());
            c.updateAAD(localAad(uid, kid));
            byte[] iv = c.getIV();
            byte[] out = c.doFinal(dek);
            ed.putString(P_DEK, "enc2:"
                + E2eCore.b64(iv) + ":" + E2eCore.b64(out));
            ed.putString(P_KEY_ID, kid);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    boolean storeDek(byte[] dek, String uid) {
        if (!E2eCore.dekUsable(dek) || uid == null
                || !uid.equals(h.currentUid())) return false;
        SharedPreferences.Editor ed = a.prefs.edit();
        if (!putDek(ed, dek, uid)) return false;
        if (a.prefs.getLong(P_CREATED, 0) <= 0)
            ed.putLong(P_CREATED, System.currentTimeMillis());
        return ed.commit();
    }

    /** DEK aberta em memoria (quem chama limpa com wipe), ou
     *  null: sem chave, outra conta ou Keystore nao abriu.
     *  Nao apaga o guardado em caso de falha. */
    byte[] loadDek() {
        String raw = a.prefs.getString(P_DEK, "");
        String uid = h.currentUid();
        if (raw.isEmpty() || uid.isEmpty()
                || !raw.startsWith("enc2:")) return null;
        String kid = a.prefs.getString(P_KEY_ID, "");
        byte[] dek = null;
        try {
            String[] parts = raw.substring(5).split(":", 2);
            if (parts.length != 2) return null;
            byte[] iv = java.util.Base64.getDecoder()
                .decode(parts[0]);
            byte[] data = java.util.Base64.getDecoder()
                .decode(parts[1]);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, storeKey(),
                new GCMParameterSpec(E2eCore.TAG_BITS, iv));
            c.updateAAD(localAad(uid, kid));
            dek = c.doFinal(data);
            if (!E2eCore.dekUsable(dek)
                    || !kid.equals(E2eCore.keyId(dek))) {
                BackupCryptoCore.wipe(dek);
                return null;
            }
            byte[] out = dek;
            dek = null;
            return out;
        } catch (Exception e) {
            BackupCryptoCore.wipe(dek);
            return null;
        }
    }

    /** Recomecar do zero NESTE aparelho: apaga so chave e
     *  embrulhos locais. Dados locais ficam; a nuvem (pacote,
     *  music_now e embrulhos) nao e tocada nem apagada. */
    void clearKeyLocal() {
        cancelApproval(false);
        a.prefs.edit()
            .remove(P_DEK).remove(P_KEY_ID)
            .remove(P_WRAP_PW).remove(P_WRAP_REC)
            .remove(P_CREATED).remove(P_CLOUD)
            .remove(P_WRAPS_AT).remove(P_WRAPS_STATE)
            .remove(P_WRAPS_SYNCED_AT).remove(P_WRAPS_HASH)
            .commit();
    }

    // ---------- embrulhos: documento security/e2e_keys ----------
    // Baixar e leitura (trava desligada ok). Subir e escrita:
    // so com WRITE_V3_ENABLED ligado; desligado, recusa antes
    // de qualquer PATCH. Nada aqui mostra senha, codigo, DEK,
    // token, e-mail ou uid na tela ou em log.

    String wrapsState() {
        return a.prefs.getString(P_WRAPS_STATE, "");
    }

    private void setWrapsState(String state) {
        a.prefs.edit().putString(P_WRAPS_STATE, state).apply();
    }

    private void setRulesState(String state) {
        a.prefs.edit().putString(P_RULES_STATE, state)
            .putLong(P_RULES_AT, System.currentTimeMillis())
            .apply();
    }

    /** keyId local conhecido: da DEK guardada ou dos
     *  embrulhos (que precisam concordar). "" = nenhum;
     *  null = embrulhos locais discordando (nao mexe). */
    String localKeyId() {
        if (hasDekStored()) {
            String kid = a.prefs.getString(P_KEY_ID, "");
            return E2eCore.isKeyId(kid) ? kid : null;
        }
        String pw = E2eCore.wrapKeyId(
            a.prefs.getString(P_WRAP_PW, ""));
        String rec = E2eCore.wrapKeyId(
            a.prefs.getString(P_WRAP_REC, ""));
        if (!pw.isEmpty() && !rec.isEmpty()
                && !pw.equals(rec)) return null;
        return !pw.isEmpty() ? pw : rec;
    }

    private boolean hasAnyWrapRaw() {
        return !a.prefs.getString(P_WRAP_PW, "").isEmpty()
            || !a.prefs.getString(P_WRAP_REC, "").isEmpty();
    }

    /** Documento local validado pra subir/comparar, ou null
     *  se nao ha embrulho ou o guardado nao passa no schema
     *  da nuvem (nesse caso nao sobrescreve nada). */
    E2eCore.KeysDoc localKeysDoc() {
        String kid = localKeyId();
        if (kid == null || kid.isEmpty()) return null;
        String pw = a.prefs.getString(P_WRAP_PW, "");
        String rec = a.prefs.getString(P_WRAP_REC, "");
        long at = a.prefs.getLong(P_WRAPS_AT, 0);
        if (at <= 0) at = a.prefs.getLong(P_CREATED, 0);
        if (at <= 0) at = 1;
        return E2eCore.validateKeysDoc(kid, at,
            pw.isEmpty() ? null : pw,
            rec.isEmpty() ? null : rec);
    }

    private static final class KeysFetch {
        int code; // HTTP, 0 = documento invalido, -1 = rede
        E2eCore.KeysDoc doc;
    }

    /** GET do documento de embrulhos com schema fechado:
     *  campo extra, tipo errado ou embrulho invalido vira
     *  code 0 e nada e importado. 401/403 = regras novas
     *  ainda nao publicadas (ou sessao recusada). */
    private KeysFetch fetchKeysDoc(String token, String uid,
            long gen) {
        KeysFetch out = new KeysFetch();
        try {
            String path = "users/" + a.enc(uid)
                + "/security/e2e_keys";
            HubFeatures.Resp r = h.http(
                h.firestoreDocUrl(path), "GET", null, null,
                h.bearer(token));
            out.code = r.code;
            if (!h.stillCurrent(gen, uid)) {
                out.code = -1;
                return out;
            }
            if (r.code == 200) {
                out.doc = parseKeysFields(
                    new JSONObject(r.body)
                        .optJSONObject("fields"));
                if (out.doc == null) out.code = 0;
            }
            if (r.code == 200 || r.code == 404)
                setRulesState("ok");
            else if (r.code == 401 || r.code == 403)
                setRulesState("refused");
            return out;
        } catch (Exception e) {
            out.code = -1;
            return out;
        }
    }

    // Schema canonico unico (Android + regras + PC):
    // {format,version,keyId,updatedAt,passwordWrap:string,
    // recoveryWrap:string}. Leitura compativel com o schema
    // antigo do PC ({version,keyId,updatedAt,
    // password:mapa,recovery:mapa}, embrulho com updatedAt
    // dentro): converte pro canonico e valida igual.
    // Misto (canonico + legado) e campo extra recusam.
    private E2eCore.KeysDoc parseKeysFields(JSONObject fields) {
        try {
            if (fields == null) return null;
            boolean canonical = fields.has("format")
                || fields.has("passwordWrap")
                || fields.has("recoveryWrap");
            boolean legacy = fields.has("password")
                || fields.has("recovery");
            if (canonical && legacy) return null;
            java.util.Iterator<String> it = fields.keys();
            while (it.hasNext()) {
                String k = it.next();
                boolean ok = canonical
                    ? (k.equals("format") || k.equals("version")
                        || k.equals("keyId")
                        || k.equals("updatedAt")
                        || k.equals("passwordWrap")
                        || k.equals("recoveryWrap"))
                    : (k.equals("version") || k.equals("keyId")
                        || k.equals("updatedAt")
                        || k.equals("password")
                        || k.equals("recovery"));
                if (!ok) return null;
            }
            Long version = fsTypedInt(fields, "version");
            String kid = fsTypedString(fields, "keyId");
            Long at = fsTypedInt(fields, "updatedAt");
            if (version == null
                    || version.longValue()
                        != E2eCore.KEYS_DOC_VERSION
                    || kid == null || at == null)
                return null;
            String pw = null, rec = null;
            long docAt = at.longValue();
            if (canonical) {
                String format = fsTypedString(fields, "format");
                if (!E2eCore.KEYS_FORMAT.equals(format))
                    return null;
                pw = fsTypedString(fields, "passwordWrap");
                rec = fsTypedString(fields, "recoveryWrap");
                // Campo presente com tipo errado: fsTyped
                // devolve null igual a ausente; distingue
                // pela presenca.
                if ((fields.has("passwordWrap") && pw == null)
                        || (fields.has("recoveryWrap")
                            && rec == null))
                    return null;
            } else {
                long[] methodAt = new long[2];
                if (fields.has("password")) {
                    pw = legacyWrapJson(fields, "password",
                        methodAt, 0);
                    if (pw == null) return null;
                }
                if (fields.has("recovery")) {
                    rec = legacyWrapJson(fields, "recovery",
                        methodAt, 1);
                    if (rec == null) return null;
                }
                docAt = Math.max(docAt,
                    Math.max(methodAt[0], methodAt[1]));
            }
            return E2eCore.validateKeysDoc(kid, docAt, pw, rec);
        } catch (Exception e) {
            return null;
        }
    }

    // Embrulho legado do PC (mapValue com updatedAt dentro)
    // -> JSON canonico de 9 campos, ou null se tipo/campo
    // errado. A validacao fina (faixa/tamanho/keyId) e do
    // E2eCore.validateKeysDoc, igual ao canonico.
    private String legacyWrapJson(JSONObject fields,
            String name, long[] methodAt, int slot) {
        JSONObject f = fields.optJSONObject(name);
        if (f == null || f.length() != 1
                || !f.has("mapValue")) return null;
        JSONObject map = f.optJSONObject("mapValue");
        JSONObject inner = map == null ? null
            : map.optJSONObject("fields");
        if (inner == null) return null;
        String[] allowed = {"format", "version", "kind",
            "kdf", "iterations", "salt", "iv", "keyId",
            "data", "updatedAt"};
        java.util.Iterator<String> it = inner.keys();
        while (it.hasNext()) {
            String k = it.next();
            boolean ok = false;
            for (String a : allowed) if (a.equals(k)) ok = true;
            if (!ok) return null;
        }
        String format = fsTypedString(inner, "format");
        Long version = fsTypedInt(inner, "version");
        String kind = fsTypedString(inner, "kind");
        String kdf = fsTypedString(inner, "kdf");
        Long iterations = fsTypedInt(inner, "iterations");
        String salt = fsTypedString(inner, "salt");
        String iv = fsTypedString(inner, "iv");
        String kid = fsTypedString(inner, "keyId");
        String data = fsTypedString(inner, "data");
        Long at = fsTypedInt(inner, "updatedAt");
        if (format == null || version == null || kind == null
                || kdf == null || iterations == null
                || salt == null || iv == null || kid == null
                || data == null || at == null
                || at.longValue() <= 0
                || at.longValue() >= 4102444800000L)
            return null;
        methodAt[slot] = at.longValue();
        try {
            JSONObject wrap = new JSONObject();
            wrap.put("format", format);
            wrap.put("version", version.longValue());
            wrap.put("kind", kind);
            wrap.put("kdf", kdf);
            wrap.put("iterations", iterations.longValue());
            wrap.put("salt", salt);
            wrap.put("iv", iv);
            wrap.put("keyId", kid);
            wrap.put("data", data);
            return wrap.toString();
        } catch (Exception e) { return null; }
    }

    /** stringValue estrito: campo com um unico tipo certo. */
    private String fsTypedString(JSONObject fields,
            String name) {
        JSONObject f = fields.optJSONObject(name);
        if (f == null || f.length() != 1
                || !f.has("stringValue")) return null;
        Object v = f.opt("stringValue");
        return v instanceof String ? (String) v : null;
    }

    private Long fsTypedInt(JSONObject fields, String name) {
        JSONObject f = fields.optJSONObject(name);
        if (f == null || f.length() != 1
                || !f.has("integerValue")) return null;
        Object v = f.opt("integerValue");
        if (!(v instanceof String)) return null;
        try {
            return Long.valueOf(Long.parseLong((String) v));
        } catch (Exception e) { return null; }
    }

    /** Importa documento validado pros embrulhos locais.
     *  Outra chave que a DEK/embrulhos locais aborta, salvo
     *  force (so depois de abrir a chave com senha/codigo,
     *  provando que o documento e da pessoa). */
    boolean importKeysDoc(E2eCore.KeysDoc doc, boolean force,
            boolean synced) {
        if (doc == null) return false;
        String kid = localKeyId();
        if (!force && kid != null && !kid.isEmpty()
                && !kid.equals(doc.keyId)) return false;
        if (hasDekStored() && !doc.keyId.equals(
                a.prefs.getString(P_KEY_ID, ""))) return false;
        SharedPreferences.Editor ed = a.prefs.edit();
        if (doc.passwordWrap != null)
            ed.putString(P_WRAP_PW, doc.passwordWrap);
        else ed.remove(P_WRAP_PW);
        if (doc.recoveryWrap != null)
            ed.putString(P_WRAP_REC, doc.recoveryWrap);
        else ed.remove(P_WRAP_REC);
        ed.putLong(P_WRAPS_AT, doc.updatedAt);
        if (synced) {
            ed.putString(P_WRAPS_STATE, "synced");
            ed.putLong(P_WRAPS_SYNCED_AT,
                System.currentTimeMillis());
            ed.putString(P_WRAPS_HASH, doc.hash());
        } else {
            ed.putString(P_WRAPS_STATE, "pending");
        }
        return ed.commit();
    }

    /** PATCH do documento inteiro (mascara canonica +
     *  legados: metodo ausente apaga o campo na nuvem).
     *  Trava desligada recusa ANTES de qualquer pedido. */
    private int putKeysDoc(String token, String uid, long gen,
            E2eCore.KeysDoc doc) {
        if (!E2eCore.WRITE_V3_ENABLED) return SYNC_PENDING;
        try {
            JSONObject fields = new JSONObject();
            fields.put("format",
                h.fsString(E2eCore.KEYS_FORMAT));
            fields.put("version",
                h.fsInt(E2eCore.KEYS_DOC_VERSION));
            fields.put("keyId", h.fsString(doc.keyId));
            fields.put("updatedAt", h.fsInt(doc.updatedAt));
            if (doc.passwordWrap != null)
                fields.put("passwordWrap",
                    h.fsString(doc.passwordWrap));
            if (doc.recoveryWrap != null)
                fields.put("recoveryWrap",
                    h.fsString(doc.recoveryWrap));
            JSONObject body = new JSONObject();
            body.put("fields", fields);
            String path = "users/" + a.enc(uid)
                + "/security/e2e_keys";
            // Mascara canonica + campos legados do PC: a
            // primeira escrita canonica apaga password/
            // recovery antigos (mascara sem campo = delete).
            String mask = "?updateMask.fieldPaths=format"
                + "&updateMask.fieldPaths=version"
                + "&updateMask.fieldPaths=keyId"
                + "&updateMask.fieldPaths=updatedAt"
                + "&updateMask.fieldPaths=passwordWrap"
                + "&updateMask.fieldPaths=recoveryWrap"
                + "&updateMask.fieldPaths=password"
                + "&updateMask.fieldPaths=recovery";
            HubFeatures.Resp r = h.http(
                h.firestoreDocUrl(path) + mask, "PATCH",
                body.toString(), "application/json",
                h.bearer(token));
            if (!h.stillCurrent(gen, uid)) return SYNC_FAIL;
            if (r.code == 200) {
                setRulesState("ok");
                return SYNC_OK;
            }
            if (r.code == 401 || r.code == 403) {
                setRulesState("refused");
                return SYNC_REFUSED;
            }
            return SYNC_FAIL;
        } catch (Exception e) {
            return SYNC_FAIL;
        }
    }

    /** Sincroniza embrulhos (thread de rede): baixa, valida,
     *  mescla por metodo, importa o que veio e sobe o que
     *  falta so com a trava ligada. Conflito de chave ou
     *  documento invalido nao sobrescreve nada, nem local
     *  nem nuvem. Perfil infantil nao mexe: acao de chave
     *  pede PIN na tela antes de chegar aqui. */
    int syncWrapsBlocking() {
        final long gen = h.accountGeneration;
        final String uid = h.currentUid();
        if (!h.firebaseLogged() || h.guestActive()
                || uid.isEmpty()) return SYNC_FAIL;
        if (hasAnyWrapRaw() && localKeysDoc() == null) {
            setWrapsState("conflict");
            return SYNC_CONFLICT;
        }
        String token = h.firebaseIdToken();
        if (token.isEmpty() || !h.stillCurrent(gen, uid))
            return SYNC_FAIL;
        KeysFetch fetch = fetchKeysDoc(token, uid, gen);
        if (fetch.code == 401 || fetch.code == 403) {
            setWrapsState(hasAnyWrapRaw()
                ? "local_only" : "none");
            return SYNC_REFUSED;
        }
        if (fetch.code == 0) {
            setWrapsState("conflict");
            return SYNC_CONFLICT;
        }
        if (fetch.code != 200 && fetch.code != 404)
            return SYNC_FAIL;
        E2eCore.KeysDoc local = localKeysDoc();
        E2eCore.KeysDoc cloud = fetch.doc;
        int decision = E2eCore.decideKeysSync(local, cloud,
            E2eCore.WRITE_V3_ENABLED);
        if (decision == E2eCore.KEYS_NONE) {
            setWrapsState("none");
            return SYNC_NONE;
        }
        if (decision == E2eCore.KEYS_CONFLICT) {
            setWrapsState("conflict");
            return SYNC_CONFLICT;
        }
        E2eCore.KeysDoc merged =
            E2eCore.mergeKeysDocs(local, cloud);
        if (merged == null) {
            setWrapsState("conflict");
            return SYNC_CONFLICT;
        }
        boolean needDownload = local == null
            || !merged.sameContent(local);
        boolean needUpload = cloud == null
            || !merged.sameContent(cloud);
        if (!h.stillCurrent(gen, uid)) return SYNC_FAIL;
        if (needDownload
                && !importKeysDoc(merged, false, !needUpload))
            return SYNC_CONFLICT;
        if (!needUpload) {
            // Igual dos dois lados: marca sincronizado.
            a.prefs.edit().putString(P_WRAPS_STATE, "synced")
                .putLong(P_WRAPS_SYNCED_AT,
                    System.currentTimeMillis())
                .putString(P_WRAPS_HASH, merged.hash())
                .putLong(P_WRAPS_AT, merged.updatedAt)
                .apply();
            return needDownload ? SYNC_DOWNLOADED : SYNC_OK;
        }
        if (!E2eCore.WRITE_V3_ENABLED) {
            setWrapsState("pending");
            return needDownload ? SYNC_DOWNLOADED
                : SYNC_PENDING;
        }
        int put = putKeysDoc(token, uid, gen, merged);
        if (put == SYNC_OK) {
            a.prefs.edit().putString(P_WRAPS_STATE, "synced")
                .putLong(P_WRAPS_SYNCED_AT,
                    System.currentTimeMillis())
                .putString(P_WRAPS_HASH, merged.hash())
                .putLong(P_WRAPS_AT, merged.updatedAt)
                .apply();
            return SYNC_OK;
        }
        setWrapsState(put == SYNC_REFUSED
            ? "local_only" : "pending");
        return put;
    }

    /** A conta ja tem embrulhos na nuvem? null = nao deu pra
     *  saber (rede/recusa/invalido). Usado antes de gravar
     *  legivel com a trava ligada e sem DEK local. */
    Boolean cloudKeysExist() {
        final long gen = h.accountGeneration;
        final String uid = h.currentUid();
        if (!h.firebaseLogged() || uid.isEmpty()) return null;
        String token = h.firebaseIdToken();
        if (token.isEmpty() || !h.stillCurrent(gen, uid))
            return null;
        KeysFetch fetch = fetchKeysDoc(token, uid, gen);
        if (fetch.code == 200) return Boolean.TRUE;
        if (fetch.code == 404) return Boolean.FALSE;
        return null;
    }

    /** Antes de gravar v3 (trava ligada): embrulhos da chave
     *  precisam estar sincronizados, senao perder este
     *  aparelho tranca a nuvem. Cache de 10 min pelo hash. */
    boolean ensureWrapsSyncedForWrite() {
        if (!E2eCore.WRITE_V3_ENABLED) return false;
        E2eCore.KeysDoc local = localKeysDoc();
        if (local == null || !hasDekStored()
                || !local.keyId.equals(
                    a.prefs.getString(P_KEY_ID, "")))
            return false;
        long syncedAt = a.prefs.getLong(P_WRAPS_SYNCED_AT, 0);
        if ("synced".equals(wrapsState())
                && local.hash().equals(
                    a.prefs.getString(P_WRAPS_HASH, ""))
                && System.currentTimeMillis() - syncedAt
                    < 10 * 60 * 1000L)
            return true;
        int result = syncWrapsBlocking();
        return (result == SYNC_OK
                || result == SYNC_DOWNLOADED)
            && "synced".equals(wrapsState());
    }

    // ---------- tela: Ajustes > Conta > Seguranca da nuvem ----------

    void addSettingsRows(LinearLayout page) {
        a.settingsSection(page, "Segurança da nuvem");
        if (!h.firebaseLogged()) {
            a.addSettingsRow(page, a.settingsInfo(
                "Segurança da nuvem",
                h.guestActive()
                    ? "Você está como convidado: suas coisas "
                        + "ficam só neste aparelho e não há "
                        + "chave da conta. Entre na sua conta "
                        + "para preparar a proteção da nuvem."
                    : "Entre na sua conta para preparar a "
                        + "proteção da nuvem."));
            return;
        }
        boolean hasDek = hasDekStored();
        String state = cloudState();
        String label, sub;
        if ("no_dek".equals(state) && !hasDek) {
            label = "Nuvem protegida, sem chave aqui";
            sub = "Suas coisas na nuvem estão protegidas, mas "
                + "este aparelho ainda não tem a chave. Nada "
                + "foi apagado. Receba a chave de outro "
                + "aparelho ou use seu código de recuperação.";
        } else if ("bad".equals(state)) {
            label = "Não consegui abrir a nuvem protegida";
            sub = "A chave deste aparelho não abriu suas "
                + "coisas protegidas. Nada foi apagado nem "
                + "enviado por cima.";
        } else if ("unsupported".equals(state)) {
            label = "Nuvem em formato mais novo";
            sub = "Atualize o Lil Hub neste aparelho para ler "
                + "suas coisas protegidas. Nada foi apagado.";
        } else if (hasDek) {
            label = "Chave neste aparelho";
            sub = "Leitura protegida pronta neste aparelho. "
                + "Nesta versão a escrita protegida de teste "
                + "está desligada: o que sobe continua como "
                + "hoje, até seus aparelhos estarem prontos.";
        } else {
            label = "Sem chave neste aparelho";
            sub = "Crie a chave da conta aqui, receba de outro "
                + "aparelho ou baixe os embrulhos da nuvem e "
                + "abra com senha ou código. A escrita "
                + "protegida de teste está desligada nesta "
                + "versão.";
        }
        a.addSettingsRow(page, h.action("set_e2e_state",
            "Estado da chave", label, sub, null));
        // Embrulhos sincronizados: baixar/mesclar agora;
        // subir so com a escrita de teste ligada.
        a.addSettingsRow(page, h.action("set_e2e_wraps",
            "Embrulhos da chave na nuvem",
            wrapsLabel(), wrapsSub(),
            new View.OnClickListener() {
                public void onClick(View v) {
                    guard(new Runnable() {
                        public void run() { syncWrapsFlow(); }
                    });
                } }));
        a.addSettingsRow(page, a.settingsInfo(
            "Regras da nuvem", rulesSub()));
        a.addSettingsRow(page, h.action("set_e2e_write_test",
            "Escrita protegida de teste",
            E2eCore.WRITE_V3_ENABLED ? "Ligada" : "Desligada",
            E2eCore.WRITE_V3_ENABLED
                ? "Pacote, música e embrulhos sobem "
                    + "protegidos neste aparelho."
                : "Desligada nesta versão: nada sobe "
                    + "protegido ainda e nada legível passa "
                    + "por cima de nuvem já protegida. "
                    + "Baixar embrulhos e ler o protegido "
                    + "já funciona.",
            new View.OnClickListener() {
                public void onClick(View v) {
                    guard(new Runnable() {
                        public void run() {
                            h.toast(E2eCore.WRITE_V3_ENABLED
                                ? "Escrita protegida ligada "
                                    + "neste aparelho."
                                : "Escrita protegida de teste "
                                    + "desligada nesta versão. "
                                    + "Nada foi enviado.");
                        } });
                } }));
        if (!hasDek) {
            a.addSettingsRow(page, h.action("set_e2e_create",
                "Criar chave da conta", "Criar",
                "Cria a chave neste aparelho e mostra seu "
                    + "código de recuperação uma vez. Guarde "
                    + "o código: sem ele, sem aparelho aprovado "
                    + "e sem a senha, ninguém recupera a nuvem "
                    + "protegida.",
                new View.OnClickListener() {
                    public void onClick(View v) {
                        guard(new Runnable() {
                            public void run() { createFlow(); }
                        });
                    } }));
            a.addSettingsRow(page, h.action("set_e2e_receive",
                "Receber chave de outro aparelho", "QR",
                "Mostra um código para o aparelho que já tem "
                    + "a chave aprovar este. Mesma conta, mesmo "
                    + "Wi-Fi, vale 5 minutos e uma vez só.",
                new View.OnClickListener() {
                    public void onClick(View v) {
                        guard(new Runnable() {
                            public void run() { receiveFlow(); }
                        });
                    } }));
            {
                a.addSettingsRow(page, h.action(
                    "set_e2e_unlock_rec",
                    "Abrir com código de recuperação", "Abrir",
                    hasWrap(E2eCore.METHOD_RECOVERY)
                        ? "Usa o código guardado para abrir a "
                            + "chave neste aparelho."
                        : "Baixa os embrulhos da nuvem e usa "
                            + "seu código para abrir a chave "
                            + "neste aparelho.",
                    new View.OnClickListener() {
                        public void onClick(View v) {
                            guard(new Runnable() {
                                public void run() {
                                    unlockRecoveryFlow();
                                } });
                        } }));
            }
            if ("password".equals(a.prefs.getString(
                    "fb_provider", ""))
                    || hasWrap(E2eCore.METHOD_PASSWORD)) {
                a.addSettingsRow(page, h.action(
                    "set_e2e_unlock_pw",
                    "Abrir com a senha da conta", "Abrir",
                    hasWrap(E2eCore.METHOD_PASSWORD)
                        ? "Usa a senha da sua conta para abrir "
                            + "a chave neste aparelho."
                        : "Baixa os embrulhos da nuvem e usa "
                            + "a senha da sua conta para abrir "
                            + "a chave neste aparelho.",
                    new View.OnClickListener() {
                        public void onClick(View v) {
                            guard(new Runnable() {
                                public void run() {
                                    unlockPasswordFlow();
                                } });
                        } }));
            }
        } else {
            a.addSettingsRow(page, h.action("set_e2e_approve",
                "Aprovar outro aparelho", "Como faz",
                "No aparelho novo, peça para receber a chave "
                    + "e aponte a câmera deste celular para o "
                    + "código dele. Confira o código curto nas "
                    + "duas telas.",
                new View.OnClickListener() {
                    public void onClick(View v) {
                        guard(new Runnable() {
                            public void run() {
                                approveInfoFlow();
                            } });
                    } }));
            a.addSettingsRow(page, h.action("set_e2e_recovery",
                "Gerar código de recuperação novo", "Gerar",
                "Mostra um código novo uma vez e aposenta o "
                    + "antigo. Guarde em lugar seguro, fora do "
                    + "celular.",
                new View.OnClickListener() {
                    public void onClick(View v) {
                        guard(new Runnable() {
                            public void run() {
                                regenerateRecoveryFlow();
                            } });
                    } }));
            if ("password".equals(a.prefs.getString(
                    "fb_provider", ""))) {
                a.addSettingsRow(page, h.action("set_e2e_pw",
                    hasWrap(E2eCore.METHOD_PASSWORD)
                        ? "Atualizar proteção com a senha"
                        : "Proteger com a senha da conta",
                    "Senha",
                    "A senha da sua conta passa a abrir a "
                        + "chave. Trocar a senha depois não abre "
                        + "a nuvem protegida sozinha: atualize "
                        + "aqui com a senha nova.",
                    new View.OnClickListener() {
                        public void onClick(View v) {
                            guard(new Runnable() {
                                public void run() {
                                    passwordWrapFlow();
                                } });
                        } }));
            } else {
                a.addSettingsRow(page, a.settingsInfo(
                    "Conta Google",
                    "Sua conta entra com Google e não tem "
                        + "senha da conta para proteger a chave. "
                        + "Use o código de recuperação e a "
                        + "aprovação por outro aparelho."));
            }
        }
        if (hasDek || hasWrap(E2eCore.METHOD_PASSWORD)
                || hasWrap(E2eCore.METHOD_RECOVERY)) {
            a.addSettingsRow(page, h.action("set_e2e_reset",
                "Recomeçar do zero neste aparelho",
                "Recomeçar",
                "Apaga só a chave e os embrulhos deste "
                    + "aparelho. Suas coisas locais ficam como "
                    + "estão e a nuvem não é apagada. Se ela já "
                    + "estiver protegida e nenhum outro "
                    + "aparelho tiver a chave, ela não abre "
                    + "mais.",
                new View.OnClickListener() {
                    public void onClick(View v) {
                        guard(new Runnable() {
                            public void run() { resetFlow(); }
                        });
                    } }));
        }
    }

    private String wrapsLabel() {
        String state = wrapsState();
        if ("synced".equals(state)) return "Sincronizados";
        if ("pending".equals(state)) return "Pendentes";
        if ("conflict".equals(state)) return "Conflito";
        if ("local_only".equals(state))
            return "Só neste aparelho";
        if (hasAnyWrapRaw()) return "Neste aparelho";
        return "Nenhum ainda";
    }

    private String wrapsSub() {
        String state = wrapsState();
        if ("synced".equals(state))
            return "Senha e código de recuperação abrem a "
                + "chave em outro aparelho da mesma conta. "
                + "A chave aberta nunca sobe.";
        if ("pending".equals(state))
            return "Embrulhos prontos neste aparelho, "
                + "esperando a escrita protegida ligar para "
                + "subir. Baixar da nuvem já funciona.";
        if ("conflict".equals(state))
            return "Os embrulhos da nuvem são de outra chave "
                + "ou não passaram na conferência. Nada foi "
                + "sobrescrito, nem aqui nem na nuvem.";
        if ("local_only".equals(state))
            return "A nuvem recusou a conferência dos "
                + "embrulhos: as regras novas podem ainda "
                + "não estar publicadas. Eles ficam neste "
                + "aparelho.";
        return "Toque para baixar e conferir os embrulhos da "
            + "chave guardados na sua conta. Subir embrulho "
            + "é escrita e espera a escrita de teste ligar.";
    }

    private String rulesSub() {
        String state = a.prefs.getString(P_RULES_STATE, "");
        if ("ok".equals(state))
            return "Regras novas preparadas no app e a nuvem "
                + "já respondeu no formato novo na última "
                + "conferência. A escrita de teste continua "
                + "desligada nesta versão.";
        if ("refused".equals(state))
            return "Regras novas preparadas no app, mas a "
                + "nuvem recusou na última conferência: as "
                + "regras publicadas podem ainda ser as "
                + "antigas. Nada foi enviado.";
        return "Regras novas preparadas no app; só valem "
            + "depois de publicadas na nuvem. Toque em "
            + "Embrulhos da chave na nuvem para conferir.";
    }

    void syncWrapsFlow() {
        h.toast("Conferindo os embrulhos da chave…");
        a.net.execute(new Runnable() { public void run() {
            final int result = syncWrapsBlocking();
            a.ui.post(new Runnable() { public void run() {
                switch (result) {
                    case SYNC_OK:
                        h.toast("Embrulhos sincronizados.");
                        break;
                    case SYNC_DOWNLOADED:
                        h.toast("Embrulhos baixados da nuvem. "
                            + "Subir espera a escrita de "
                            + "teste ligar.");
                        break;
                    case SYNC_PENDING:
                        h.toast("Embrulhos prontos aqui. "
                            + "Subir espera a escrita "
                            + "protegida de teste ligar.");
                        break;
                    case SYNC_REFUSED:
                        h.toast("A nuvem recusou: as regras "
                            + "novas podem ainda não estar "
                            + "publicadas. Nada foi alterado.");
                        break;
                    case SYNC_CONFLICT:
                        h.toast("Embrulhos de outra chave ou "
                            + "inválidos. Nada foi "
                            + "sobrescrito.");
                        break;
                    case SYNC_NONE:
                        h.toast("Ainda não há embrulho da "
                            + "chave para sincronizar.");
                        break;
                    default:
                        h.toast("Não consegui conferir os "
                            + "embrulhos agora. Nada foi "
                            + "alterado.");
                }
                h.refreshSettings();
            } });
        } });
    }

    /** Toda acao de chave: conta logada, nao convidado e
     *  perfil infantil so depois do PIN. */
    void guard(final Runnable action) {
        if (!h.firebaseLogged() || h.guestActive()) {
            h.toast("Entre na sua conta para mexer na chave "
                + "da nuvem.");
            return;
        }
        a.kidsExitGuard(action);
    }

    // ---------- paineis (fundo #111018, acento #8B5CF6) ----------

    private LinearLayout panelBase(String title, String body) {
        LinearLayout panel = a.col();
        panel.setBackground(a.roundStroke(SettingsStyleCore.BG,
            26, SettingsStyleCore.BORDER, 1.5f));
        if (a.PHONE) a.pad(panel, 36, 30, 36, 32);
        else a.pad(panel, 54, 40, 54, 44);
        panel.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView t = a.tv(title, 27, SettingsStyleCore.TXT,
            true);
        t.setGravity(Gravity.CENTER);
        panel.addView(t, a.lpM(-1, -2, 0, 0, 0, 14));
        if (body != null && !body.isEmpty()) {
            TextView b = a.tv(body, 15, SettingsStyleCore.MUT,
                false);
            b.setGravity(Gravity.CENTER);
            b.setLineSpacing(0, 1.2f);
            panel.addView(b, a.lpM(-1, -2, 0, 0, 0, 24));
        }
        return panel;
    }

    private TextView panelButton(String label, boolean primary,
            View.OnClickListener click) {
        TextView b = a.tv(label, 16,
            primary ? android.graphics.Color.WHITE
                : SettingsStyleCore.TXT, true);
        b.setGravity(Gravity.CENTER);
        b.setMaxLines(2);
        a.pad(b, 34, 16, 34, 16);
        b.setBackground(primary
            ? a.round(SettingsStyleCore.ACCENT, 40)
            : a.roundStroke(SettingsStyleCore.CARD, 40,
                SettingsStyleCore.BORDER, 1.5f));
        a.focusable(b, primary ? SettingsStyleCore.ACCENT
            : SettingsStyleCore.CARD, 40);
        b.setContentDescription(label);
        b.setOnClickListener(click);
        return b;
    }

    private void panelButtons(LinearLayout panel,
            TextView[] buttons) {
        LinearLayout row = a.row();
        row.setGravity(Gravity.CENTER);
        for (int i = 0; i < buttons.length; i++) {
            row.addView(buttons[i],
                a.lpM(0, -2, i == 0 ? 0 : 14, 0, 0, 0));
            ((LinearLayout.LayoutParams)
                buttons[i].getLayoutParams()).weight = 1;
        }
        panel.addView(row, a.lpM(-1, -2, 0, 6, 0, 0));
    }

    private void showPanel(LinearLayout panel, String kind,
            final View focus) {
        android.widget.FrameLayout fr =
            new android.widget.FrameLayout(a);
        fr.setBackgroundColor(0xB3000000);
        fr.setClickable(true);
        fr.setFocusable(true);
        fr.setOnTouchListener(new View.OnTouchListener() {
            public boolean onTouch(View v,
                    android.view.MotionEvent e) {
                return true;
            } });
        android.widget.FrameLayout.LayoutParams mp =
            new android.widget.FrameLayout.LayoutParams(
                a.PHONE ? -1 : a.s(900), -2);
        if (a.PHONE) mp.setMargins(a.s(28), a.s(28), a.s(28),
            a.s(28));
        mp.gravity = Gravity.CENTER;
        fr.addView(panel, mp);
        a.overlayKind = kind;
        a.showOverlay(fr);
        a.ui.post(new Runnable() { public void run() {
            if (focus != null) focus.requestFocus();
        } });
    }

    private EditText panelField(String hint, boolean password,
            boolean numeric, int maxLen) {
        EditText et = new EditText(a);
        et.setHint(hint);
        et.setHintTextColor(SettingsStyleCore.MUT);
        et.setTextColor(SettingsStyleCore.TXT);
        et.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX,
            17 * a.S * 1.9f);
        et.setSingleLine(true);
        et.setGravity(Gravity.CENTER);
        et.setBackground(a.roundStroke(SettingsStyleCore.CARD,
            18, SettingsStyleCore.BORDER, 1.5f));
        a.pad(et, 24, 20, 24, 20);
        et.setFocusable(true);
        et.setFocusableInTouchMode(true);
        et.setOnFocusChangeListener(
            new View.OnFocusChangeListener() {
                public void onFocusChange(View v,
                        boolean focused) {
                    v.setBackground(a.roundStroke(
                        SettingsStyleCore.CARD, 18,
                        focused ? SettingsStyleCore.ACCENT
                            : SettingsStyleCore.BORDER,
                        focused ? 3 : 1.5f));
                } });
        if (password) {
            et.setInputType(InputType.TYPE_CLASS_TEXT
                | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            et.setTransformationMethod(
                PasswordTransformationMethod.getInstance());
            et.setAutofillHints(View.AUTOFILL_HINT_PASSWORD);
        } else if (numeric) {
            et.setInputType(InputType.TYPE_CLASS_NUMBER);
        } else {
            et.setInputType(InputType.TYPE_CLASS_TEXT
                | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
        }
        if (maxLen > 0)
            et.setFilters(new android.text.InputFilter[]{
                new android.text.InputFilter.LengthFilter(
                    maxLen)});
        return et;
    }

    private void closeToSettings() {
        a.closeOverlay();
        h.refreshSettings();
    }

    // ---------- criar chave / recuperacao / senha ----------

    void createFlow() {
        if (hasDekStored()) {
            h.toast("Este aparelho já tem a chave da conta.");
            return;
        }
        LinearLayout panel = panelBase("Criar chave da conta",
            "Uma chave forte vai ser criada neste aparelho, "
            + "depois de conferir se a conta já não tem "
            + "embrulhos na nuvem. Nesta versão ela lê suas "
            + "coisas protegidas e prepara seus aparelhos: a "
            + "escrita protegida de teste está desligada, "
            + "então o que sobe continua como hoje.\n\n"
            + "Quando a escrita protegida ligar, só "
            + "aparelhos com a chave abrem suas coisas na "
            + "nuvem. Sem chave, sem código de recuperação e "
            + "sem aparelho aprovado, ninguém recupera — nem "
            + "o Lil Hub. Trocar a senha da conta não abre a "
            + "nuvem protegida.");
        TextView cancel = panelButton("Agora não", false,
            new View.OnClickListener() {
                public void onClick(View v) {
                    closeToSettings();
                } });
        TextView create = panelButton("Criar chave", true,
            new View.OnClickListener() {
                public void onClick(View v) { createNow(); }
            });
        panelButtons(panel, new TextView[]{cancel, create});
        showPanel(panel, "e2e", create);
    }

    private void createNow() {
        final String uid = h.currentUid();
        final long gen = h.accountGeneration;
        a.closeOverlay();
        h.toast("Conferindo a conta e criando sua chave…");
        a.net.execute(new Runnable() { public void run() {
            // Conta ja tem embrulhos na nuvem: criar outra
            // chave aqui partiria a conta em duas. Baixa e
            // importa os embrulhos e orienta a abrir/receber.
            String token = h.firebaseIdToken();
            if (!token.isEmpty() && h.stillCurrent(gen, uid)) {
                KeysFetch fetch = fetchKeysDoc(token, uid, gen);
                if (fetch.code == 200 && fetch.doc != null) {
                    final boolean imported =
                        importKeysDoc(fetch.doc, false, true);
                    a.ui.post(new Runnable() {
                        public void run() {
                            if (!h.stillCurrent(gen, uid))
                                return;
                            h.toast(imported
                                ? "Esta conta já tem uma chave. "
                                    + "Baixei os embrulhos: abra "
                                    + "com senha ou código, ou "
                                    + "receba de outro aparelho."
                                : "Esta conta já tem embrulhos "
                                    + "de outra chave. Nada foi "
                                    + "sobrescrito.");
                            h.refreshSettings();
                        } });
                    return;
                }
                if (fetch.code == 0) {
                    a.ui.post(new Runnable() {
                        public void run() {
                            if (!h.stillCurrent(gen, uid))
                                return;
                            setWrapsState("conflict");
                            h.toast("Os embrulhos da nuvem não "
                                + "passaram na conferência. "
                                + "Nada foi criado nem "
                                + "sobrescrito.");
                            h.refreshSettings();
                        } });
                    return;
                }
                // 404 = sem embrulho; 401/403 = regras novas
                // ainda nao publicadas, entao nao ha documento
                // pra conflitar: cria local, como na 3A.
            }
            byte[] dek = E2eCore.newDek();
            try {
                E2eCore.RecoveryCode code =
                    E2eCore.newRecoveryCode();
                String wrap = E2eCore.wrapWithRecovery(dek,
                    code.canonical, uid);
                boolean ok = wrap != null
                    && h.stillCurrent(gen, uid);
                if (ok) {
                    SharedPreferences.Editor ed =
                        a.prefs.edit();
                    ok = putDek(ed, dek, uid);
                    if (ok) {
                        long now = System.currentTimeMillis();
                        ed.putString(P_WRAP_REC, wrap);
                        // Embrulho de senha de chave antiga nao
                        // pode ressuscitar a DEK anterior.
                        ed.remove(P_WRAP_PW);
                        ed.putLong(P_CREATED, now);
                        ed.putLong(P_WRAPS_AT, now);
                        ed.putString(P_WRAPS_STATE, "pending");
                        ed.remove(P_WRAPS_HASH);
                        ok = ed.commit();
                    }
                }
                final boolean done = ok;
                final String display = code.display;
                a.ui.post(new Runnable() { public void run() {
                    if (!h.stillCurrent(gen, uid)) return;
                    if (!done) {
                        h.toast("Não consegui criar a chave "
                            + "neste aparelho. Nada foi "
                            + "alterado.");
                        h.refreshSettings();
                        return;
                    }
                    showRecoveryCode(display, true);
                } });
            } finally {
                BackupCryptoCore.wipe(dek);
            }
        } });
    }

    private void showRecoveryCode(final String display,
            final boolean offerPassword) {
        LinearLayout panel = panelBase(
            "Seu código de recuperação",
            "Guarde este código em lugar seguro, fora do "
            + "celular. Ele aparece uma vez só. Quem tiver o "
            + "código e acesso à sua conta abre a chave.\n\n"
            + "Nesta versão o envio de embrulhos está "
            + "desligado para teste, então ele fica neste "
            + "aparelho por enquanto. Aprove outro aparelho "
            + "pelo QR para não depender de um só.");
        TextView code = a.tv(display, a.PHONE ? 24 : 30,
            SettingsStyleCore.ACCENT_LIGHT, true);
        code.setGravity(Gravity.CENTER);
        code.setTypeface(android.graphics.Typeface.MONOSPACE);
        code.setTextIsSelectable(true);
        code.setContentDescription("Código de recuperação");
        a.pad(code, 20, 22, 20, 22);
        code.setBackground(a.roundStroke(SettingsStyleCore.CARD,
            18, SettingsStyleCore.ACCENT, 1.5f));
        panel.addView(code, a.lpM(-1, -2, 0, 0, 0, 24));
        TextView saved = panelButton("Guardei o código", true,
            new View.OnClickListener() {
                public void onClick(View v) {
                    a.closeOverlay();
                    if (offerPassword && "password".equals(
                            a.prefs.getString("fb_provider",
                                "")))
                        passwordWrapFlow();
                    else {
                        h.toast("Chave criada neste aparelho.");
                        h.refreshSettings();
                    }
                } });
        panelButtons(panel, new TextView[]{saved});
        showPanel(panel, "e2e", saved);
    }

    void regenerateRecoveryFlow() {
        LinearLayout panel = panelBase(
            "Código de recuperação novo",
            "Um código novo vai ser mostrado uma vez e o "
            + "antigo deixa de abrir a chave. Guarde o novo "
            + "antes de fechar.");
        TextView cancel = panelButton("Agora não", false,
            new View.OnClickListener() {
                public void onClick(View v) {
                    closeToSettings();
                } });
        TextView gen = panelButton("Gerar código novo", true,
            new View.OnClickListener() {
                public void onClick(View v) {
                    regenerateRecoveryNow();
                } });
        panelButtons(panel, new TextView[]{cancel, gen});
        showPanel(panel, "e2e", gen);
    }

    private void regenerateRecoveryNow() {
        final String uid = h.currentUid();
        final long gen = h.accountGeneration;
        a.closeOverlay();
        h.toast("Gerando código novo…");
        a.net.execute(new Runnable() { public void run() {
            byte[] dek = loadDek();
            try {
                E2eCore.RecoveryCode code =
                    E2eCore.newRecoveryCode();
                String wrap = dek == null ? null
                    : E2eCore.wrapWithRecovery(dek,
                        code.canonical, uid);
                boolean ok = wrap != null
                    && h.stillCurrent(gen, uid)
                    && a.prefs.edit()
                        .putString(P_WRAP_REC, wrap)
                        .putLong(P_WRAPS_AT,
                            System.currentTimeMillis())
                        .putString(P_WRAPS_STATE, "pending")
                        .remove(P_WRAPS_HASH)
                        .commit();
                if (ok) syncWrapsBlocking();
                final boolean done = ok;
                final String display = code.display;
                a.ui.post(new Runnable() { public void run() {
                    if (!h.stillCurrent(gen, uid)) return;
                    if (!done) {
                        h.toast("Não consegui gerar o código. "
                            + "O antigo continua valendo.");
                        h.refreshSettings();
                        return;
                    }
                    showRecoveryCode(display, false);
                } });
            } finally {
                BackupCryptoCore.wipe(dek);
            }
        } });
    }

    void passwordWrapFlow() {
        if (!"password".equals(a.prefs.getString(
                "fb_provider", ""))) {
            h.toast("Sua conta entra com Google: use o código "
                + "de recuperação e a aprovação por outro "
                + "aparelho.");
            return;
        }
        LinearLayout panel = panelBase(
            "Proteger com a senha da conta",
            "Digite a senha da sua conta. Conferimos a senha "
            + "no login e ela passa a abrir a chave. A senha "
            + "não fica salva no app.");
        final EditText field = panelField("Senha da conta",
            true, false, 0);
        panel.addView(field, a.lpM(-1, -2, 0, 0, 0, 20));
        TextView cancel = panelButton("Agora não", false,
            new View.OnClickListener() {
                public void onClick(View v) {
                    field.setText("");
                    closeToSettings();
                } });
        TextView save = panelButton("Proteger com a senha",
            true, new View.OnClickListener() {
                public void onClick(View v) {
                    char[] pw = h.fieldChars(field);
                    field.setText("");
                    if (pw.length == 0) {
                        BackupCryptoCore.wipe(pw);
                        h.toast("Digite a senha da conta.");
                        field.requestFocus();
                        return;
                    }
                    a.closeOverlay();
                    passwordWrapNow(pw);
                } });
        panelButtons(panel, new TextView[]{cancel, save});
        showPanel(panel, "e2e", field);
    }

    private void passwordWrapNow(final char[] password) {
        final String uid = h.currentUid();
        final long gen = h.accountGeneration;
        final String email = a.prefs.getString("fb_email", "");
        h.toast("Conferindo a senha…");
        a.net.execute(new Runnable() { public void run() {
            byte[] dek = null;
            try {
                if (!verifyAccountPassword(email, password)) {
                    a.ui.post(new Runnable() {
                        public void run() {
                            h.toast("Senha não confere. Nada "
                                + "foi alterado.");
                            h.refreshSettings();
                        } });
                    return;
                }
                dek = loadDek();
                String wrap = dek == null ? null
                    : E2eCore.wrapWithPassword(dek, password,
                        uid);
                boolean ok = wrap != null
                    && h.stillCurrent(gen, uid)
                    && a.prefs.edit()
                        .putString(P_WRAP_PW, wrap)
                        .putLong(P_WRAPS_AT,
                            System.currentTimeMillis())
                        .putString(P_WRAPS_STATE, "pending")
                        .remove(P_WRAPS_HASH)
                        .commit();
                if (ok) syncWrapsBlocking();
                final boolean done = ok;
                a.ui.post(new Runnable() { public void run() {
                    if (!h.stillCurrent(gen, uid)) return;
                    h.toast(done
                        ? "Pronto: a senha da conta abre a "
                            + "chave. Subir o embrulho espera "
                            + "a escrita de teste ligar."
                        : "Não consegui proteger com a senha. "
                            + "Nada foi alterado.");
                    h.refreshSettings();
                } });
            } finally {
                BackupCryptoCore.wipe(password);
                BackupCryptoCore.wipe(dek);
            }
        } });
    }

    /** Confere a senha no Firebase sem salvar a sessao nova:
     *  embrulhar com senha errada nao serviria pra nada. */
    private boolean verifyAccountPassword(String email,
            char[] password) {
        try {
            if (email == null || !email.contains("@"))
                return false;
            JSONObject body = new JSONObject();
            body.put("email", email);
            body.put("password", new String(password));
            body.put("returnSecureToken", true);
            HubFeatures.Resp r = h.http(
                "https://identitytoolkit.googleapis.com/v1/"
                    + "accounts:signInWithPassword?key="
                    + a.enc(h.fbCfg("fb_api_key")),
                "POST", body.toString(), "application/json",
                null);
            if (r.code != 200) return false;
            JSONObject o = new JSONObject(r.body);
            return h.currentUid().equals(
                o.optString("localId"));
        } catch (Exception e) {
            return false;
        }
    }

    void unlockRecoveryFlow() {
        LinearLayout panel = panelBase(
            "Abrir com código de recuperação",
            "Digite o código guardado, com ou sem os "
            + "hifens.");
        final EditText field = panelField(
            "XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX", false,
            false, 40);
        panel.addView(field, a.lpM(-1, -2, 0, 0, 0, 20));
        TextView cancel = panelButton("Cancelar", false,
            new View.OnClickListener() {
                public void onClick(View v) {
                    field.setText("");
                    closeToSettings();
                } });
        TextView open = panelButton("Abrir a chave", true,
            new View.OnClickListener() {
                public void onClick(View v) {
                    String code = field.getText().toString();
                    field.setText("");
                    if (E2eCore.canonicalRecovery(code)
                            == null) {
                        h.toast("Esse código não confere. "
                            + "Confira e tente de novo.");
                        field.requestFocus();
                        return;
                    }
                    a.closeOverlay();
                    unlockNow(code, null);
                } });
        panelButtons(panel, new TextView[]{cancel, open});
        showPanel(panel, "e2e", field);
    }

    void unlockPasswordFlow() {
        LinearLayout panel = panelBase(
            "Abrir com a senha da conta",
            "Digite a senha da sua conta para abrir a chave "
            + "neste aparelho. A senha não fica salva.");
        final EditText field = panelField("Senha da conta",
            true, false, 0);
        panel.addView(field, a.lpM(-1, -2, 0, 0, 0, 20));
        TextView cancel = panelButton("Cancelar", false,
            new View.OnClickListener() {
                public void onClick(View v) {
                    field.setText("");
                    closeToSettings();
                } });
        TextView open = panelButton("Abrir a chave", true,
            new View.OnClickListener() {
                public void onClick(View v) {
                    char[] pw = h.fieldChars(field);
                    field.setText("");
                    if (pw.length == 0) {
                        BackupCryptoCore.wipe(pw);
                        h.toast("Digite a senha da conta.");
                        field.requestFocus();
                        return;
                    }
                    a.closeOverlay();
                    unlockNow(null, pw);
                } });
        panelButtons(panel, new TextView[]{cancel, open});
        showPanel(panel, "e2e", field);
    }

    private void unlockNow(final String recoveryCode,
            final char[] password) {
        final String uid = h.currentUid();
        final long gen = h.accountGeneration;
        h.toast("Baixando os embrulhos e abrindo a chave…");
        a.net.execute(new Runnable() { public void run() {
            byte[] dek = null;
            try {
                // Baixa primeiro (leitura): embrulho da nuvem
                // validado entra na mescla; outra chave nao
                // sobrescreve o local sem abrir de verdade.
                E2eCore.KeysDoc cloud = null;
                String token = h.firebaseIdToken();
                if (!token.isEmpty()
                        && h.stillCurrent(gen, uid)) {
                    KeysFetch fetch =
                        fetchKeysDoc(token, uid, gen);
                    if (fetch.code == 200) cloud = fetch.doc;
                    else if (fetch.code == 0)
                        setWrapsState("conflict");
                }
                if (cloud != null) {
                    E2eCore.KeysDoc local = localKeysDoc();
                    E2eCore.KeysDoc merged = E2eCore
                        .mergeKeysDocs(local, cloud);
                    if (merged != null
                            && (local == null
                                || !merged.sameContent(local)))
                        importKeysDoc(merged, false,
                            merged.sameContent(cloud));
                }
                String kind = recoveryCode != null
                    ? E2eCore.METHOD_RECOVERY
                    : E2eCore.METHOD_PASSWORD;
                String localWrap = a.prefs.getString(
                    recoveryCode != null ? P_WRAP_REC
                        : P_WRAP_PW, "");
                dek = recoveryCode != null
                    ? E2eCore.unwrapWithRecovery(localWrap,
                        recoveryCode, uid)
                    : E2eCore.unwrapWithPassword(localWrap,
                        password, uid);
                boolean fromCloud = false;
                if (dek == null && cloud != null
                        && cloud.wrap(kind) != null
                        && !cloud.wrap(kind).equals(localWrap)) {
                    // Embrulho local de outra chave/velho: tenta
                    // o da nuvem sem sobrescrever nada ainda.
                    dek = recoveryCode != null
                        ? E2eCore.unwrapWithRecovery(
                            cloud.wrap(kind), recoveryCode, uid)
                        : E2eCore.unwrapWithPassword(
                            cloud.wrap(kind), password, uid);
                    fromCloud = dek != null;
                }
                boolean ok = dek != null
                    && h.stillCurrent(gen, uid)
                    && storeDek(dek, uid);
                if (ok && fromCloud)
                    // Abriu com o documento da nuvem: ele vira
                    // o local (provado pela tag GCM + keyId).
                    importKeysDoc(cloud, true, true);
                final boolean done = ok;
                a.ui.post(new Runnable() { public void run() {
                    if (!h.stillCurrent(gen, uid)) return;
                    if (done) {
                        setCloudState("");
                        h.toast("Chave aberta neste aparelho.");
                        h.firebaseSyncNow(false);
                    } else {
                        h.toast("Não consegui abrir a chave. "
                            + "Confira e tente de novo. Nada "
                            + "foi apagado.");
                    }
                    h.refreshSettings();
                } });
            } finally {
                BackupCryptoCore.wipe(password);
                BackupCryptoCore.wipe(dek);
            }
        } });
    }

    void resetFlow() {
        LinearLayout panel = panelBase(
            "Recomeçar do zero neste aparelho",
            "Isto apaga só a chave e os embrulhos deste "
            + "aparelho. Suas coisas locais ficam como estão "
            + "e a nuvem não é tocada nem apagada.\n\n"
            + "Se a nuvem já "
            + "estiver protegida e nenhum outro aparelho tiver "
            + "a chave, ela não abre mais — nem trocando a "
            + "senha da conta. Depois você pode criar uma "
            + "chave nova ou receber de outro aparelho.");
        TextView cancel = panelButton("Manter a chave", false,
            new View.OnClickListener() {
                public void onClick(View v) {
                    closeToSettings();
                } });
        TextView reset = panelButton("Apagar a chave daqui",
            true, new View.OnClickListener() {
                public void onClick(View v) {
                    clearKeyLocal();
                    a.closeOverlay();
                    h.toast("Chave apagada deste aparelho. "
                        + "Suas coisas locais ficaram.");
                    h.refreshSettings();
                } });
        panelButtons(panel, new TextView[]{cancel, reset});
        showPanel(panel, "e2e", cancel);
    }

    void approveInfoFlow() {
        LinearLayout panel = panelBase("Aprovar outro aparelho",
            "No aparelho novo, entre na mesma conta e abra "
            + "Ajustes > Você > Conta > Segurança da "
            + "nuvem > Receber chave de outro aparelho.\n\n"
            + "Aponte a câmera deste celular para o código "
            + "que aparecer lá, confira o código curto nas "
            + "duas telas e aprove. Mesmo Wi-Fi, vale 5 "
            + "minutos e uma vez só.");
        TextView ok = panelButton("Entendi", true,
            new View.OnClickListener() {
                public void onClick(View v) {
                    closeToSettings();
                } });
        panelButtons(panel, new TextView[]{ok});
        showPanel(panel, "e2e", ok);
    }

    // ---------- aprovacao: quem pede a chave (QR) ----------

    void receiveFlow() {
        if (hasDekStored()) {
            h.toast("Este aparelho já tem a chave da conta.");
            return;
        }
        final String ip = h.localIp();
        if (ip.isEmpty()) {
            h.toast("Conecte este aparelho no Wi-Fi para "
                + "receber a chave de outro aparelho.");
            return;
        }
        final String uid = h.currentUid();
        final E2eCore.Approval ap = E2eCore.newApproval(uid,
            System.currentTimeMillis());
        if (ap == null) {
            h.toast("Não consegui preparar a aprovação. "
                + "Tente de novo.");
            return;
        }
        synchronized (this) {
            if (approval != null) approval.cancel();
            approval = ap;
            approvalAttempts = 0;
            approvalGen = h.accountGeneration;
        }
        h.startLanServer();
        // Pedido no formato do contrato (payload X25519);
        // ip/porta/nome sao so o transporte local do Android.
        String link = "lilhub://e2e?ip=" + a.enc(ip)
            + "&port=" + HubFeatures.LAN_PORT
            + "&name=" + a.enc(h.deviceDisplayName())
            + "&req=" + a.enc(ap.payload());
        LinearLayout panel = panelBase(
            "Receber chave de outro aparelho",
            "Aponte a câmera do aparelho que já tem a chave "
            + "para este código e aprove lá. Mesma conta, "
            + "mesmo Wi-Fi.");
        int qrSize = a.s(a.PHONE ? 430 : 470);
        panel.addView(h.qrImage(link, qrSize),
            a.lp(qrSize, qrSize));
        TextView code = a.tv("Código de conferência: "
            + ap.shortCode(), 20, SettingsStyleCore.ACCENT,
            true);
        code.setGravity(Gravity.CENTER);
        panel.addView(code, a.lpM(-1, -2, 0, 24, 0, 8));
        TextView wait = a.tv("Esperando a aprovação… vale por "
            + "5 minutos e uma vez só.", 14,
            SettingsStyleCore.MUT, false);
        wait.setGravity(Gravity.CENTER);
        panel.addView(wait, a.lpM(-1, -2, 0, 0, 0, 24));
        TextView cancel = panelButton("Cancelar", false,
            new View.OnClickListener() {
                public void onClick(View v) {
                    cancelApproval(true);
                    closeToSettings();
                } });
        panelButtons(panel, new TextView[]{cancel});
        showPanel(panel, "e2eQr", cancel);
        a.ui.postDelayed(new Runnable() { public void run() {
            boolean mine;
            synchronized (E2eHub.this) {
                mine = approval == ap && !ap.done();
            }
            if (!mine) return;
            cancelApproval(true);
            if ("e2eQr".equals(a.overlayKind)) {
                a.closeOverlay();
                h.toast("O código venceu. Gere outro quando "
                    + "quiser.");
                h.refreshSettings();
            }
        } }, E2eCore.APPROVAL_TTL_MS + 500);
    }

    /** Cancela a aprovacao pendente (botao, Voltar, troca de
     *  conta/perfil, fechar o app). A chave efemera e limpa. */
    void cancelApproval(boolean stopServer) {
        synchronized (this) {
            if (approval != null) approval.cancel();
            approval = null;
            approvalAttempts = 0;
            approvalGen = -1;
        }
        if (stopServer && h.qrSession.isEmpty())
            h.stopLanServer();
    }

    /** Rota local /e2e-approve: recebe o payload de
     *  resposta com a DEK embrulhada (X25519). Uso unico: a
     *  sessao e consumida antes de abrir; lixo sem o
     *  requestId certo nao consome (so conta tentativa). */
    boolean handleApprovalBody(String bodyJson) {
        E2eCore.Approval ap;
        synchronized (this) { ap = approval; }
        if (ap == null) return false;
        byte[] dek = null;
        try {
            JSONObject body = new JSONObject(bodyJson);
            String data = body.optString("data");
            if (data.isEmpty() || data.length() > 8192) {
                approvalBadAttempt(ap);
                return false;
            }
            String rid = E2eCore.responseRequestId(data);
            boolean consumed;
            synchronized (this) {
                consumed = approval == ap && ap.consume(
                    System.currentTimeMillis(), h.currentUid(),
                    rid)
                    && approvalGen == h.accountGeneration;
                if (consumed) {
                    approval = null;
                    approvalAttempts = 0;
                }
            }
            if (!consumed) {
                approvalBadAttempt(ap);
                return false;
            }
            dek = E2eCore.unwrapApprovalResponse(ap, data,
                System.currentTimeMillis());
            // Embrulho guardado de outra chave: aprovar uma
            // DEK diferente criaria duas chaves pra conta.
            boolean wrapMismatch = dek != null
                && ((hasWrap(E2eCore.METHOD_PASSWORD)
                        && !E2eCore.keyId(dek).equals(
                            E2eCore.wrapKeyId(a.prefs.getString(
                                P_WRAP_PW, ""))))
                    || (hasWrap(E2eCore.METHOD_RECOVERY)
                        && !E2eCore.keyId(dek).equals(
                            E2eCore.wrapKeyId(a.prefs.getString(
                                P_WRAP_REC, "")))));
            boolean ok = dek != null && !wrapMismatch
                && storeDek(dek, ap.uid);
            ap.cancel(); // limpa o escalar efemero
            // Chave recebida: baixa/mescla os embrulhos da
            // conta (leitura). Outra chave na nuvem vira
            // conflito sem sobrescrever nada.
            if (ok) syncWrapsBlocking();
            if (h.qrSession.isEmpty()) h.stopLanServer();
            final boolean done = ok;
            a.ui.post(new Runnable() { public void run() {
                if (done) {
                    setCloudState("");
                    if ("e2eQr".equals(a.overlayKind))
                        a.closeOverlay();
                    h.toast("Chave recebida neste aparelho.");
                    h.firebaseSyncNow(false);
                } else {
                    h.toast("Não consegui receber a chave. "
                        + "Gere outro código e tente de novo.");
                }
                h.refreshSettings();
            } });
            return done;
        } catch (Exception e) {
            approvalBadAttempt(ap);
            return false;
        } finally {
            BackupCryptoCore.wipe(dek);
        }
    }

    private void approvalBadAttempt(E2eCore.Approval ap) {
        boolean kill = false;
        synchronized (this) {
            if (approval == ap && ++approvalAttempts >= 5) {
                approval.cancel();
                approval = null;
                kill = true;
            }
        }
        if (kill) {
            if (h.qrSession.isEmpty()) h.stopLanServer();
            a.ui.post(new Runnable() { public void run() {
                if ("e2eQr".equals(a.overlayKind)) {
                    a.closeOverlay();
                    h.toast("Muitas tentativas. Gere um "
                        + "código novo.");
                    h.refreshSettings();
                }
            } });
        }
    }

    // ---------- aprovacao: quem aprova (escaneou o QR) ----------

    void showApproveModal(final Uri uri) {
        final String ip = h.nz(uri.getQueryParameter("ip"));
        final String reqPayload = h.nz(
            uri.getQueryParameter("req"));
        String name = h.nz(uri.getQueryParameter("name"))
            .replaceAll("[\\p{Cntrl}]", " ").trim();
        if (name.isEmpty()) name = "outro aparelho";
        if (name.length() > 40) name = name.substring(0, 40);
        String port = h.nz(uri.getQueryParameter("port"));
        long now = System.currentTimeMillis();
        E2eCore.ApprovalRequest req =
            E2eCore.parseApprovalRequest(reqPayload);
        if (req == null || !h.isPrivateIpv4(ip)
                || (!port.isEmpty() && !port.equals(
                    String.valueOf(HubFeatures.LAN_PORT)))
                || req.expiresAt < now
                || req.expiresAt
                    > now + E2eCore.APPROVAL_TTL_MS + 60000) {
            h.toast("Esse código já venceu. Gere outro no "
                + "outro aparelho.");
            return;
        }
        if (!h.firebaseLogged() || h.guestActive()) {
            h.toast("Entre na sua conta neste aparelho "
                + "primeiro. Depois escaneie de novo.");
            return;
        }
        if (!req.uid.equals(h.currentUid())) {
            h.toast("Esse aparelho está em outra conta. "
                + "Entre na mesma conta nos dois e tente de "
                + "novo.");
            return;
        }
        if (!hasDekStored()) {
            h.toast("Este aparelho ainda não tem a chave da "
                + "conta para aprovar outro.");
            return;
        }
        final String fName = name;
        guard(new Runnable() { public void run() {
            approveModal(ip, reqPayload, fName);
        } });
    }

    private void approveModal(final String ip,
            final String reqPayload, final String name) {
        LinearLayout panel = panelBase(
            "Enviar a chave para " + name + "?",
            "Aparelho: " + name + " · IP " + ip + "\n"
            + "A chave da sua conta vai embrulhada para ele, "
            + "uma vez só. Confira o código curto que "
            + "aparece na tela dele:");
        final EditText field = panelField("XXXX-XXXX", false,
            false, 9);
        panel.addView(field, a.lpM(-1, -2, 0, 0, 0, 20));
        TextView cancel = panelButton("Agora não", false,
            new View.OnClickListener() {
                public void onClick(View v) {
                    field.setText("");
                    a.closeOverlay();
                } });
        TextView send = panelButton("Enviar a chave", true,
            new View.OnClickListener() {
                public void onClick(View v) {
                    String typed = field.getText().toString()
                        .trim();
                    field.setText("");
                    if (E2eCore.normalizeShortCode(typed)
                            .length() != 8) {
                        h.toast("Digite o código curto da "
                            + "tela do outro aparelho.");
                        field.requestFocus();
                        return;
                    }
                    a.closeOverlay();
                    sendApproval(ip, reqPayload, typed, name);
                } });
        panelButtons(panel, new TextView[]{cancel, send});
        showPanel(panel, "e2eApprove", field);
    }

    private void sendApproval(final String ip,
            final String reqPayload, final String typedCode,
            final String name) {
        final String uid = h.currentUid();
        final long gen = h.accountGeneration;
        h.toast("Enviando a chave para " + name + "…");
        a.net.execute(new Runnable() { public void run() {
            byte[] dek = null;
            try {
                if (!h.stillCurrent(gen, uid)) return;
                dek = loadDek();
                String response = dek == null ? null
                    : E2eCore.approveRequest(dek, uid,
                        reqPayload, typedCode,
                        System.currentTimeMillis());
                if (response == null) {
                    h.toast("Código não confere ou já venceu. "
                        + "Confira as duas telas e tente de "
                        + "novo.");
                    return;
                }
                JSONObject body = new JSONObject();
                body.put("data", response);
                HubFeatures.Resp r = h.http("http://" + ip + ":"
                    + HubFeatures.LAN_PORT + "/e2e-approve",
                    "POST", body.toString(),
                    "application/json", null);
                h.toast(r.code == 200
                    ? "Chave enviada. Confira no outro "
                        + "aparelho."
                    : "Não consegui enviar para " + name
                        + ". Mesmo Wi-Fi e código ainda na "
                        + "tela?");
            } catch (Exception e) {
                h.toast("Não consegui enviar para " + name
                    + ". Mesmo Wi-Fi e código ainda na tela?");
            } finally {
                BackupCryptoCore.wipe(dek);
            }
        } });
    }
}
