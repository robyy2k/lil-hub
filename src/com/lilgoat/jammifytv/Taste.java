package com.lilgoat.jammifytv;

import android.content.SharedPreferences;

import org.json.JSONException;
import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * Motor local de recomendação do Lil Hub.
 *
 * Tudo fica no aparelho, em SharedPreferences, separado por perfil
 * (chave "taste_&lt;profileId&gt;"). Nada sai daqui: só pesos agregados de
 * artistas, estilos, gêneros de vídeo e canais, com decaimento temporal
 * (meia-vida de ~30 dias) para o gosto antigo ir perdendo força.
 *
 * Scores ficam mais ou menos entre -3 e 3: positivo = combina com o
 * perfil, 0 = desconhecido/sem sinal, negativo = a pessoa costuma pular.
 */
public class Taste {

    private static final String PREF_PROFILE = "taste_profile";
    private static final String PREF_ENABLED = "taste_enabled";
    private static final String PREF_PROFILES = "taste_profiles_v2";
    public static final String GUEST_ID = "convidado";
    // Cores de avatar dos perfis (escolhidas na criacao/edicao).
    public static final int[] PROFILE_COLORS = {
        0xFF1DB954, 0xFFE50914, 0xFFEC4899, 0xFF3B82F6,
        0xFFF59E0B, 0xFF8B5CF6, 0xFF06B6D4, 0xFFF97316};
    public static final String[] PROFILE_COLOR_NAMES = {
        "Verde", "Vermelho", "Rosa", "Azul",
        "Amarelo", "Roxo", "Ciano", "Laranja"};

    private static final int MAX_ENTRIES = 120;          // teto de cada mapa de pesos
    private static final double HALF_LIFE_DAYS = 30.0;   // meia-vida do decaimento
    private static final double MIN_WEIGHT = 0.02;       // abaixo disso o peso é podado
    private static final double MAX_EVENT_WEIGHT = 5.0;  // trava contra peso absurdo

    // Termos musicais: {termo exibido, palavras-chave normalizadas...}.
    // A busca é por palavra inteira no título/artista/álbum normalizados
    // (minúsculas, sem acento, pontuação virando espaço).
    private static final String[][] TERM_KEYWORDS = {
            {"trap", "trap", "trap music"},
            {"hip-hop", "hip hop", "rap", "boom bap", "hiphop"},
            {"drill", "drill"},
            {"phonk", "phonk"},
            {"funk", "funk", "baile funk", "funk carioca", "mandelao", "proibidao"},
            {"sertanejo", "sertanejo", "modao", "sofrencia", "universitario"},
            {"pagode", "pagode"},
            {"samba", "samba", "partido alto"},
            {"forró", "forro", "piseiro", "pisadinha", "vaquejada", "xote", "baiao"},
            {"arrocha", "arrocha"},
            {"brega", "brega", "tecnobrega"},
            {"axé", "axe", "carnaval", "trio eletrico"},
            {"pop", "pop", "pop rock"},
            {"K-pop", "kpop", "k pop", "j pop", "jpop"},
            {"rock", "rock", "hard rock", "grunge", "rock alternativo"},
            {"indie", "indie"},
            {"metal", "metal", "heavy metal", "death metal", "thrash"},
            {"punk", "punk", "hardcore punk"},
            {"chill", "chill", "lofi", "lo fi", "acustico", "acoustic", "relax"},
            {"gospel", "gospel", "louvor", "worship", "adoracao", "cristao", "crista"},
            {"MPB", "mpb", "bossa nova"},
            {"eletrônica", "eletronica", "edm", "house", "techno", "trance",
                    "dubstep", "electro", "dance music", "dj"},
            {"R&B", "r b", "rnb", "rhythm and blues"},
            {"soul", "soul"},
            {"jazz", "jazz"},
            {"blues", "blues"},
            {"reggae", "reggae"},
            {"latino", "reggaeton", "latino", "latina", "dembow", "salsa",
                    "bachata", "cumbia"},
            {"afro", "afrobeat", "afrobeats", "amapiano"},
            {"country", "country"},
            {"clássica", "classica", "classical", "sinfonia", "orquestra", "opera"},
            {"infantil", "infantil", "kids", "criancas"},
            {"anime", "anime", "opening"},
    };

    // Gêneros de vídeo em inglês -> nome exibido em PT-BR.
    private static final String[][] GENRE_ALIASES = {
            {"action", "Ação"}, {"acao", "Ação"},
            {"adventure", "Aventura"}, {"aventura", "Aventura"},
            {"animation", "Animação"}, {"animacao", "Animação"},
            {"anime", "Anime"},
            {"comedy", "Comédia"}, {"comedia", "Comédia"},
            {"crime", "Crime"},
            {"documentary", "Documentário"}, {"documentario", "Documentário"},
            {"drama", "Drama"},
            {"family", "Família"}, {"familia", "Família"},
            {"fantasy", "Fantasia"}, {"fantasia", "Fantasia"},
            {"history", "História"}, {"historia", "História"},
            {"horror", "Terror"}, {"terror", "Terror"},
            {"music", "Musical"}, {"musical", "Musical"},
            {"mystery", "Mistério"}, {"misterio", "Mistério"},
            {"romance", "Romance"},
            {"science fiction", "Ficção científica"}, {"sci fi", "Ficção científica"},
            {"ficcao cientifica", "Ficção científica"}, {"ficcao", "Ficção científica"},
            {"thriller", "Suspense"}, {"suspense", "Suspense"},
            {"war", "Guerra"}, {"guerra", "Guerra"},
            {"western", "Faroeste"}, {"faroeste", "Faroeste"},
            {"kids", "Infantil"}, {"infantil", "Infantil"},
            {"sport", "Esporte"}, {"esporte", "Esporte"},
            {"reality", "Reality"}, {"news", "Notícias"}, {"noticias", "Notícias"},
            {"novela", "Novela"}, {"serie", "Série"},
    };

    // Palavras no título que sugerem gênero quando a fonte não informa.
    private static final String[][] TITLE_GENRE_KEYWORDS = {
            {"Anime", "anime"},
            {"Terror", "terror", "horror", "assombrad"},
            {"Comédia", "comedia", "comedy", "engracad"},
            {"Romance", "romance", "amor"},
            {"Ação", "acao", "action"},
            {"Documentário", "documentario", "documentary"},
            {"Infantil", "infantil", "kids", "desenho"},
            {"Novela", "novela", "capitulo"},
            {"Esporte", "futebol", "jogo ao vivo", "esporte"},
            {"Notícias", "noticias", "jornal"},
    };

    private final SharedPreferences prefs;
    private String profileId;
    private boolean enabled;

    // Estado do perfil ativo (carregado do JSON, gravado a cada evento).
    private final Map<String, Double> artists = new HashMap<String, Double>();
    private final Map<String, Double> terms = new HashMap<String, Double>();
    private final Map<String, Double> videoGenres = new HashMap<String, Double>();
    private final Map<String, Double> channels = new HashMap<String, Double>();
    private final Map<String, Double> channelCats = new HashMap<String, Double>();
    private final Map<String, Double> videoTypes = new HashMap<String, Double>();
    private final Map<String, Double> bucketCounts = new HashMap<String, Double>();
    private final Map<String, Double> bucketArtists = new HashMap<String, Double>();
    private final Map<String, Double> bucketTerms = new HashMap<String, Double>();
    private final Map<String, Double> bucketGenres = new HashMap<String, Double>();
    private int events;
    private int plays;
    private int likes;
    private int skips;
    private int completes;
    private int repeats;
    private String lastSongTitle = "";
    private String lastSongArtist = "";
    private String lastVideoTitle = "";
    private String lastChannel = "";
    private long updatedAt;

    // Perfis dinamicos: [{id,name,color}] em PREF_PROFILES. Sem nome
    // pessoal embutido: nasce UM perfil so ("Perfil 1"); perfil extra
    // so existe se a pessoa criar (pedido dele 19/12: nada de segundo
    // perfil pronto, o "Convidado" da lista saiu -- entrar como
    // convidado e sessao, nao perfil). Migracao: gosto dos perfis
    // fixos antigos vira Perfil 1..N (na ordem, ativo primeiro).
    private final List<String[]> profiles = new ArrayList<String[]>();

    public Taste(SharedPreferences prefs) {
        this.prefs = prefs;
        this.profileId = "perfil1";
        this.enabled = true;
        if (prefs != null) {
            try {
                enabled = prefs.getBoolean(PREF_ENABLED, true);
                loadProfiles();
                String saved = prefs.getString(PREF_PROFILE, "");
                if (indexOfProfile(saved) >= 0) profileId = saved;
                else if (!profiles.isEmpty()) {
                    // Ativo orfao (apagado/sync): primeiro perfil
                    // real, nao o Convidado.
                    profileId = profiles.get(0)[0];
                    for (String[] pr : profiles)
                        if (!GUEST_ID.equals(pr[0])) {
                            profileId = pr[0]; break;
                        }
                }
            } catch (Exception ignored) {
                if (profiles.isEmpty())
                    profiles.add(new String[]{"perfil1", "Perfil 1", "0", "0", "", "0"});
                profileId = profiles.get(0)[0];
            }
        } else {
            profiles.add(new String[]{"perfil1", "Perfil 1", "0", "0", "", "0"});
        }
        load();
    }

    private void loadProfiles() {
        profiles.clear();
        String raw = prefs.getString(PREF_PROFILES, "");
        if (raw != null && !raw.isEmpty()) {
            try {
                JSONArray a = new JSONArray(raw);
                for (int i = 0; i < a.length(); i++) {
                    JSONObject o = a.optJSONObject(i);
                    if (o == null || o.optString("id").isEmpty()) continue;
                    // Indice 5: perfil infantil ("1"/"0"). A
                    // flag viaja no sync dentro do perfil; o
                    // PIN nao (hash local, ver MainActivity).
                    profiles.add(new String[]{o.optString("id"),
                        o.optString("name", "Perfil"),
                        String.valueOf(o.optInt("color", 0)),
                        String.valueOf(o.optLong("updatedAt", 0)),
                        o.optString("avatar", ""),
                        o.optBoolean("kids", false) ? "1" : "0"});
                }
            } catch (Exception ignored) { profiles.clear(); }
        }
        if (!profiles.isEmpty()) { dropGuestProfile(); return; }
        // Migracao generica dos perfis antigos (sem ids pessoais
        // embutidos): qualquer chave taste_<id> com gosto vira
        // Perfil 1..N, ativo primeiro, sem perder aprendizado.
        // Cobre os ids fixos de versoes antigas e qualquer outro.
        String active = prefs.getString(PREF_PROFILE, "");
        List<String> order = new ArrayList<String>();
        java.util.Set<String> reserved = new java.util.HashSet<String>(
            java.util.Arrays.asList(PREF_PROFILE, PREF_ENABLED,
                PREF_PROFILES, "taste_profiles_deleted"));
        List<String> found = new ArrayList<String>();
        for (String key : prefs.getAll().keySet()) {
            if (!key.startsWith("taste_") || reserved.contains(key))
                continue;
            String id = key.substring("taste_".length());
            if (id.isEmpty() || GUEST_ID.equals(id)) continue;
            Object v = prefs.getAll().get(key);
            if (!(v instanceof String)
                    || ((String) v).isEmpty()) continue;
            found.add(id);
        }
        java.util.Collections.sort(found);
        if (active != null && !active.isEmpty()
                && !GUEST_ID.equals(active)) order.add(active);
        for (String id : found) if (!order.contains(id)) order.add(id);
        SharedPreferences.Editor ed = prefs.edit();
        int n = 0;
        for (String oldId : order) {
            String taste = prefs.getString("taste_" + oldId, null);
            if ((taste == null || taste.isEmpty())
                    && !oldId.equals(active)) continue;
            // Id ja no formato novo (perfilN) mantem o proprio id.
            String newId;
            int num;
            if (oldId.matches("perfil\\d+")) {
                newId = oldId;
                num = Integer.parseInt(oldId.substring(6));
                n = Math.max(n, num);
            } else {
                num = ++n;
                newId = "perfil" + num;
            }
            profiles.add(new String[]{newId, "Perfil " + num,
                String.valueOf((num - 1) % PROFILE_COLORS.length),
                "0", "", "0"});
            if (taste != null && !taste.isEmpty()
                    && !newId.equals(oldId))
                ed.putString("taste_" + newId, taste);
            if (oldId.equals(active)) profileId = newId;
            if (!newId.equals(oldId)) ed.remove("taste_" + oldId);
        }
        if (profiles.isEmpty())
            profiles.add(new String[]{"perfil1", "Perfil 1", "0", "0", "", "0"});
        ed.apply();
        dropGuestProfile();
        saveProfiles();
        prefs.edit().putString(PREF_PROFILE, profileId).apply();
    }

    // Tira o perfil "Convidado" que versoes antigas criavam
    // sozinhas: ele era o segundo perfil pronto que ele mandou
    // remover. O gosto guardado dele nao e apagado; se era o
    // ativo, cai pro primeiro perfil de verdade.
    private void dropGuestProfile() {
        int at = indexOfProfile(GUEST_ID);
        if (at < 0) return;
        profiles.remove(at);
        if (profiles.isEmpty())
            profiles.add(new String[]{"perfil1", "Perfil 1", "0", "0", "", "0"});
        if (GUEST_ID.equals(profileId)) profileId = profiles.get(0)[0];
        saveProfiles();
        if (prefs != null)
            prefs.edit().putString(PREF_PROFILE, profileId).apply();
    }

    private void saveProfiles() {
        if (prefs == null) return;
        try {
            JSONArray a = new JSONArray();
            for (String[] p : profiles) {
                JSONObject o = new JSONObject();
                o.put("id", p[0]); o.put("name", p[1]);
                o.put("color", Integer.parseInt(p[2]));
                o.put("updatedAt", p.length > 3 ? Long.parseLong(p[3]) : 0);
                // Foto do perfil viaja no sync dentro do perfil:
                // "preset:goat" ou data URI jpeg pequeno.
                o.put("avatar", p.length > 4 && p[4] != null ? p[4] : "");
                o.put("kids", p.length > 5 && "1".equals(p[5]));
                a.put(o);
            }
            prefs.edit().putString(PREF_PROFILES, a.toString()).apply();
        } catch (Exception ignored) {}
    }

    // ---------------------------------------------------------------- perfis

    public synchronized String profileId() {
        return profileId;
    }

    public synchronized String profileName() {
        int i = indexOfProfile(profileId);
        return i >= 0 ? profiles.get(i)[1] : "Perfil";
    }

    public synchronized int profileColor() {
        int i = indexOfProfile(profileId);
        int c = 0;
        if (i >= 0) try { c = Integer.parseInt(profiles.get(i)[2]); }
            catch (Exception ignored) {}
        if (c < 0 || c >= PROFILE_COLORS.length) c = 0;
        return PROFILE_COLORS[c];
    }

    /**
     * Lista [id, nome, indiceCor, avatar, infantil "1"/"0"] de
     * todos os perfis.
     */
    public synchronized List<String[]> profiles() {
        List<String[]> out = new ArrayList<String[]>();
        for (String[] p : profiles) out.add(new String[]{p[0], p[1], p[2],
            p.length > 4 && p[4] != null ? p[4] : "",
            p.length > 5 && "1".equals(p[5]) ? "1" : "0"});
        return out;
    }

    public synchronized boolean isGuest() { return GUEST_ID.equals(profileId); }

    /** Perfil infantil (flag do perfil; PIN e local, fora daqui). */
    public synchronized boolean isKids(String id) {
        int i = indexOfProfile(id);
        return i >= 0 && profiles.get(i).length > 5
            && "1".equals(profiles.get(i)[5]);
    }

    public synchronized boolean activeKids() {
        return isKids(profileId);
    }

    // Garante os 6 campos internos sem perder os existentes.
    private String[] ensureShape(int i) {
        String[] p = profiles.get(i);
        if (p.length >= 6) return p;
        String[] np = new String[6];
        System.arraycopy(p, 0, np, 0, p.length);
        if (np[4] == null) np[4] = "";
        np[5] = "0";
        profiles.set(i, np);
        return np;
    }

    public synchronized String createProfile(String name, int color) {
        return createProfile(name, color, "");
    }

    /**
     * Cria perfil SEM trocar o ativo: quem esta usando continua
     * usando (sessao Connect, fila e sync do perfil atual nao sao
     * tocados). Trocar pro perfil novo e acao explicita na lista
     * de perfis / "Quem esta assistindo?".
     */
    public synchronized String createProfile(String name, int color,
            String avatar) {
        return createProfile(name, color, avatar, false);
    }

    public synchronized String createProfile(String name, int color,
            String avatar, boolean kids) {
        String clean = name == null ? "" : name.trim();
        if (clean.isEmpty()) clean = "Perfil " + (profiles.size() + 1);
        if (clean.length() > 24) clean = clean.substring(0, 24);
        String id = "p" + System.currentTimeMillis();
        int suffix = 1;
        while (indexOfProfile(id) >= 0)
            id = "p" + System.currentTimeMillis() + "-" + (suffix++);
        int c = color < 0 || color >= PROFILE_COLORS.length
            ? profiles.size() % PROFILE_COLORS.length : color;
        String[] p = new String[]{id, clean, String.valueOf(c),
            String.valueOf(System.currentTimeMillis()),
            avatar == null ? "" : avatar, kids ? "1" : "0"};
        profiles.add(p);
        saveProfiles();
        return id;
    }

    /**
     * Edita nome/cor/avatar de um perfil de uma vez (um unico
     * save/sync), sem trocar o perfil ativo: editar outro perfil
     * nao muda quem esta usando agora.
     */
    public synchronized boolean updateProfile(String id, String name,
            int color, String avatar) {
        return updateProfile(id, name, color, avatar, isKids(id));
    }

    public synchronized boolean updateProfile(String id, String name,
            int color, String avatar, boolean kids) {
        if (GUEST_ID.equals(id)) return false;
        int i = indexOfProfile(id);
        String clean = name == null ? "" : name.trim();
        if (i < 0 || clean.isEmpty()
                || color < 0 || color >= PROFILE_COLORS.length)
            return false;
        if (clean.length() > 24) clean = clean.substring(0, 24);
        String[] p = ensureShape(i);
        p[1] = clean;
        p[2] = String.valueOf(color);
        p[4] = avatar == null ? "" : avatar;
        p[5] = kids ? "1" : "0";
        p[3] = String.valueOf(System.currentTimeMillis());
        saveProfiles();
        return true;
    }

    public synchronized boolean renameProfile(String id, String name) {
        if (GUEST_ID.equals(id)) return false;
        int i = indexOfProfile(id);
        String clean = name == null ? "" : name.trim();
        if (i < 0 || clean.isEmpty()) return false;
        if (clean.length() > 24) clean = clean.substring(0, 24);
        profiles.get(i)[1] = clean;
        if (profiles.get(i).length > 3)
            profiles.get(i)[3] = String.valueOf(System.currentTimeMillis());
        saveProfiles();
        return true;
    }

    public synchronized boolean setProfileColor(String id, int color) {
        int i = indexOfProfile(id);
        if (i < 0 || color < 0 || color >= PROFILE_COLORS.length) return false;
        profiles.get(i)[2] = String.valueOf(color);
        if (profiles.get(i).length > 3)
            profiles.get(i)[3] = String.valueOf(System.currentTimeMillis());
        saveProfiles();
        return true;
    }

    /** Foto do perfil ativo: "", "preset:<id>" ou data URI. */
    public synchronized String profileAvatar() {
        int i = indexOfProfile(profileId);
        return i >= 0 && profiles.get(i).length > 4
            && profiles.get(i)[4] != null ? profiles.get(i)[4] : "";
    }

    public synchronized boolean setProfileAvatar(String id, String avatar) {
        int i = indexOfProfile(id);
        if (i < 0) return false;
        String[] p = ensureShape(i);
        p[4] = avatar == null ? "" : avatar;
        if (p.length > 3)
            p[3] = String.valueOf(System.currentTimeMillis());
        saveProfiles();
        return true;
    }

    /** Apaga perfil + gosto dele. O ultimo perfil nao apaga. */
    public synchronized boolean deleteProfile(String id) {
        if (GUEST_ID.equals(id) || profiles.size() <= 1) return false;
        int i = indexOfProfile(id);
        if (i < 0) return false;
        profiles.remove(i);
        if (prefs != null) {
            // Lápide da exclusão: sem isso a sincronização traria o
            // perfil de volta do outro aparelho.
            try {
                org.json.JSONObject tomb = new org.json.JSONObject(
                    prefs.getString("taste_profiles_deleted", "{}"));
                tomb.put(id, System.currentTimeMillis());
                prefs.edit().remove("taste_" + id)
                    .putString("taste_profiles_deleted", tomb.toString())
                    .apply();
            } catch (Exception ignored) {
                prefs.edit().remove("taste_" + id).apply();
            }
            // PIN/recuperacao/tentativas e legenda do perfil
            // apagado somem junto (nada orfao pra um perfil
            // futuro com o mesmo id).
            try {
                SharedPreferences.Editor ed = prefs.edit();
                ed.remove("kids_pin_" + id)
                    .remove("kids_pin_rec_" + id)
                    .remove("kids_pin_try_" + id);
                String[] subBases = {"sub_size", "sub_bg",
                    "sub_color", "sub_pos", "sub_offset",
                    "set_sub_default"};
                for (String b : subBases)
                    ed.remove(b + "_" + id);
                // Ultima fonte do perfil apagado sai junto
                // (o merge tambem poda pela lapide).
                try {
                    org.json.JSONArray lastSrc =
                        new org.json.JSONArray(prefs.getString(
                            "cine_last_source_v2", "[]"));
                    org.json.JSONArray kept =
                        new org.json.JSONArray();
                    for (int j = 0; j < lastSrc.length(); j++) {
                        org.json.JSONObject e =
                            lastSrc.optJSONObject(j);
                        if (e != null && !id.equals(
                                e.optString("profile")))
                            kept.put(e);
                    }
                    ed.putString("cine_last_source_v2",
                        kept.toString());
                } catch (Exception ignored2) {}
                ed.apply();
            } catch (Exception ignored) {}
        }
        saveProfiles();
        if (id.equals(profileId)) setProfile(profiles.get(0)[0]);
        return true;
    }

    public synchronized void setProfile(String id) {
        if (indexOfProfile(id) < 0) return;
        profileId = id;
        if (prefs != null) {
            try {
                prefs.edit().putString(PREF_PROFILE, profileId).apply();
            } catch (Exception ignored) {}
        }
        load();
    }

    /** Avança para o próximo perfil, persiste a escolha e retorna o novo id. */
    public synchronized String cycleProfile() {
        int next = (indexOfProfile(profileId) + 1) % profiles.size();
        setProfile(profiles.get(next)[0]);
        return profileId;
    }

    public synchronized boolean enabled() {
        return enabled;
    }

    public synchronized void setEnabled(boolean v) {
        enabled = v;
        if (prefs != null) {
            try {
                prefs.edit().putBoolean(PREF_ENABLED, v).apply();
            } catch (Exception ignored) {
            }
        }
    }

    private int indexOfProfile(String id) {
        if (id != null) {
            for (int i = 0; i < profiles.size(); i++) {
                if (profiles.get(i)[0].equals(id)) return i;
            }
        }
        return -1;
    }

    // ------------------------------------------------------------- aprendizado

    /**
     * Registra um evento de música. O peso já vem calibrado de quem chama;
     * aqui só garantimos o sinal certo (skip/unlike sempre negativos,
     * like/complete/repeat sempre positivos) e um teto de segurança.
     */
    public synchronized void recordSong(String id, String title, String artist,
                                        String album, double weight, String event) {
        if (!enabled) return;
        String ev = event == null ? "play" : event.trim().toLowerCase();
        double w = clampWeight(weight);
        if ("skip".equals(ev)) {
            w = w == 0 ? -0.5 : -Math.abs(w);
            skips++;
        } else if ("unlike".equals(ev)) {
            w = w == 0 ? -2.0 : -Math.abs(w);
            if (likes > 0) likes--;
        } else if ("like".equals(ev)) {
            w = w == 0 ? 2.0 : Math.abs(w);
            likes++;
        } else if ("complete".equals(ev)) {
            w = w == 0 ? 1.0 : Math.abs(w);
            completes++;
        } else if ("repeat".equals(ev)) {
            w = w == 0 ? 1.5 : Math.abs(w);
            repeats++;
        } else { // play e qualquer outro: respeita o peso como veio
            if (w == 0) w = 0.5;
            plays++;
        }

        applyDecay(System.currentTimeMillis());
        String cleanArtist = cleanArtist(artist);
        String bucket = currentBucket();
        bump(bucketCounts, bucket, 1.0);

        if (cleanArtist.length() > 0) {
            bumpIgnoreCase(artists, cleanArtist, w);
            bump(bucketArtists, bucket + "|" + normalize(cleanArtist), w * 0.5);
        }
        List<String> found = inferTerms(join(title, artist, album));
        double termWeight = found.isEmpty() ? 0
                : (w * 0.7) / (1.0 + 0.3 * (found.size() - 1));
        for (int i = 0; i < found.size(); i++) {
            bump(terms, found.get(i), termWeight);
            bump(bucketTerms, bucket + "|" + found.get(i), termWeight * 0.5);
        }

        // "Última música" é a última de que a pessoa gostou/ouvia, não a pulada.
        if (w > 0 && title != null && title.trim().length() > 0) {
            lastSongTitle = title.trim();
            lastSongArtist = cleanArtist;
        }
        events++;
        save();
    }

    /** Registra um vídeo assistido (type: movie/series/anime/tv). */
    public synchronized void recordVideo(String id, String title, String genres,
                                         String type, double weight) {
        if (!enabled) return;
        double w = clampWeight(weight);
        if (w == 0) w = 1.0;
        applyDecay(System.currentTimeMillis());
        String bucket = currentBucket();
        bump(bucketCounts, bucket, 1.0);

        List<String> found = parseGenres(genres);
        if (found.isEmpty()) found = inferTitleGenres(title);
        double genreWeight = found.isEmpty() ? 0 : (w * 0.9) / Math.sqrt(found.size());
        for (int i = 0; i < found.size(); i++) {
            bump(videoGenres, found.get(i), genreWeight);
            bump(bucketGenres, bucket + "|" + found.get(i), genreWeight * 0.5);
        }
        if (type != null && type.trim().length() > 0) {
            bump(videoTypes, type.trim().toLowerCase(), w);
        }
        if (w > 0 && title != null && title.trim().length() > 0) {
            lastVideoTitle = title.trim();
        }
        events++;
        save();
    }

    /** Registra um canal de TV assistido. */
    public synchronized void recordChannel(String name, String category, double weight) {
        if (!enabled) return;
        double w = clampWeight(weight);
        if (w == 0) w = 1.0;
        applyDecay(System.currentTimeMillis());
        bump(bucketCounts, currentBucket(), 1.0);

        String cleanName = name == null ? "" : name.trim();
        if (cleanName.length() > 0) {
            bumpIgnoreCase(channels, cleanName, w);
            if (w > 0) lastChannel = cleanName;
        }
        if (category != null && category.trim().length() > 0) {
            List<String> cats = splitList(category);
            for (int i = 0; i < cats.size(); i++) {
                bumpIgnoreCase(channelCats, cats.get(i), w * 0.6);
            }
        }
        events++;
        save();
    }

    // --------------------------------------------------------------- consulta

    /** Há sinal positivo suficiente para recomendar? (Desligado = não.) */
    public synchronized boolean hasTaste() {
        if (!enabled || events <= 0) return false;
        return hasPositive(artists) || hasPositive(terms)
                || hasPositive(videoGenres) || hasPositive(channels);
    }

    public synchronized int eventCount() {
        return events;
    }

    public synchronized List<String> topArtists(int n) {
        return enabled ? topKeys(artists, n) : new ArrayList<String>();
    }

    public synchronized List<String> topVideoGenres(int n) {
        return enabled ? topKeys(videoGenres, n) : new ArrayList<String>();
    }

    public synchronized List<String> topMusicTerms(int n) {
        return enabled ? topKeys(terms, n) : new ArrayList<String>();
    }

    public synchronized List<String> topChannels(int n) {
        return enabled ? topKeys(channels, n) : new ArrayList<String>();
    }

    /** Artista favorito para semear busca/recomendação, ou null. */
    public synchronized String seedArtist() {
        List<String> top = topArtists(1);
        return top.isEmpty() ? null : top.get(0);
    }

    /** Gênero de vídeo favorito para semear busca/recomendação, ou null. */
    public synchronized String seedVideoGenre() {
        List<String> top = topVideoGenres(1);
        return top.isEmpty() ? null : top.get(0);
    }

    public synchronized String lastSongTitle() {
        return lastSongTitle;
    }

    public synchronized String lastSongArtist() {
        return lastSongArtist;
    }

    public synchronized String lastVideoTitle() {
        return lastVideoTitle;
    }

    /**
     * Quanto a música combina com o perfil: artista conhecido pesa mais,
     * estilos inferidos do título/artista somam, e o horário atual dá um
     * empurrão leve no que a pessoa costuma ouvir nesse período.
     */
    public synchronized double scoreSong(String title, String artist) {
        if (!enabled) return 0;
        applyDecay(System.currentTimeMillis());
        double score = 0;
        String cleanArtist = cleanArtist(artist);
        if (cleanArtist.length() > 0) {
            score += 2.0 * squash(weightIgnoreCase(artists, cleanArtist));
            Double bucketW = bucketArtists.get(
                    currentBucket() + "|" + normalize(cleanArtist));
            if (bucketW != null) score += 0.3 * squash(bucketW.doubleValue());
        }
        List<String> found = inferTerms(join(title, artist, null));
        double termScore = 0;
        for (int i = 0; i < found.size(); i++) {
            termScore += squash(weightOf(terms, found.get(i)));
            Double bucketW = bucketTerms.get(currentBucket() + "|" + found.get(i));
            if (bucketW != null) termScore += 0.25 * squash(bucketW.doubleValue());
        }
        if (!found.isEmpty()) {
            score += 1.2 * (termScore / Math.sqrt(found.size()));
        }
        return score;
    }

    /** Quanto o vídeo combina com o perfil, pelos gêneros (e título). */
    public synchronized double scoreVideo(String title, String genres) {
        if (!enabled) return 0;
        applyDecay(System.currentTimeMillis());
        List<String> found = parseGenres(genres);
        if (found.isEmpty()) found = inferTitleGenres(title);
        if (found.isEmpty()) return 0;
        double sum = 0;
        double best = -1;
        for (int i = 0; i < found.size(); i++) {
            double s = squash(weightOf(videoGenres, found.get(i)));
            Double bucketW = bucketGenres.get(currentBucket() + "|" + found.get(i));
            if (bucketW != null) s += 0.25 * squash(bucketW.doubleValue());
            sum += s;
            if (s > best) best = s;
        }
        return 1.6 * (sum / found.size()) + 0.6 * best;
    }

    /** Resumo legível em PT-BR do que foi aprendido (sem dado sensível). */
    public synchronized List<String> summaryLines() {
        List<String> lines = new ArrayList<String>();
        String name = profileName();
        if (!enabled) {
            lines.add("Recomendações desligadas para " + name + ".");
            if (events > 0) {
                lines.add("O gosto aprendido continua guardado, mas não é usado.");
            }
            return lines;
        }
        if (!hasTaste()) {
            lines.add("Ainda estou aprendendo o gosto de " + name + ".");
            lines.add("Ouça músicas, curta faixas e assista a vídeos "
                    + "para as recomendações ficarem boas.");
            return lines;
        }
        lines.add("Perfil: " + name + " • " + events
                + (events == 1 ? " sinal aprendido" : " sinais aprendidos"));
        addLine(lines, "Artistas favoritos", topKeys(artists, 3));
        addLine(lines, "Estilos musicais", topKeys(terms, 4));
        addLine(lines, "Vídeos que combinam", topKeys(videoGenres, 4));
        addLine(lines, "Canais frequentes", topKeys(channels, 3));
        if (lastSongTitle.length() > 0) {
            lines.add("Última música: " + lastSongTitle
                    + (lastSongArtist.length() > 0 ? " — " + lastSongArtist : ""));
        }
        if (lastVideoTitle.length() > 0) {
            lines.add("Último vídeo: " + lastVideoTitle);
        }
        String bucket = dominantBucket();
        if (bucket != null) {
            lines.add("Costuma usar mais " + bucketLabel(bucket) + ".");
        }
        if (likes > 0 || skips > 0) {
            lines.add("Curtidas: " + likes + " • Puladas: " + skips);
        }
        return lines;
    }

    /** Apaga só o aprendizado do perfil ativo (perfil e liga/desliga ficam). */
    public synchronized void clear() {
        resetState();
        if (prefs != null) {
            try {
                prefs.edit().remove("taste_" + profileId).apply();
            } catch (Exception ignored) {
            }
        }
    }

    // ------------------------------------------------------------ persistência

    private void resetState() {
        artists.clear();
        terms.clear();
        videoGenres.clear();
        channels.clear();
        channelCats.clear();
        videoTypes.clear();
        bucketCounts.clear();
        bucketArtists.clear();
        bucketTerms.clear();
        bucketGenres.clear();
        events = plays = likes = skips = completes = repeats = 0;
        lastSongTitle = lastSongArtist = lastVideoTitle = lastChannel = "";
        updatedAt = System.currentTimeMillis();
    }

    private void load() {
        resetState();
        if (prefs == null) return;
        try {
            String raw = prefs.getString("taste_" + profileId, null);
            if (raw == null || raw.length() == 0) return;
            JSONObject o = new JSONObject(raw);
            events = Math.max(0, o.optInt("events", 0));
            plays = Math.max(0, o.optInt("plays", 0));
            likes = Math.max(0, o.optInt("likes", 0));
            skips = Math.max(0, o.optInt("skips", 0));
            completes = Math.max(0, o.optInt("completes", 0));
            repeats = Math.max(0, o.optInt("repeats", 0));
            lastSongTitle = o.optString("lastSongTitle", "");
            lastSongArtist = o.optString("lastSongArtist", "");
            lastVideoTitle = o.optString("lastVideoTitle", "");
            lastChannel = o.optString("lastChannel", "");
            updatedAt = o.optLong("updatedAt", System.currentTimeMillis());
            readMap(o.optJSONObject("artists"), artists);
            readMap(o.optJSONObject("terms"), terms);
            readMap(o.optJSONObject("videoGenres"), videoGenres);
            readMap(o.optJSONObject("channels"), channels);
            readMap(o.optJSONObject("channelCats"), channelCats);
            readMap(o.optJSONObject("videoTypes"), videoTypes);
            readMap(o.optJSONObject("bucketCounts"), bucketCounts);
            readMap(o.optJSONObject("bucketArtists"), bucketArtists);
            readMap(o.optJSONObject("bucketTerms"), bucketTerms);
            readMap(o.optJSONObject("bucketGenres"), bucketGenres);
            // Decai já na leitura; se nada for gravado, o próximo load
            // recalcula do mesmo timestamp e dá o mesmo resultado.
            applyDecay(System.currentTimeMillis());
        } catch (Exception ignored) {
            // JSON corrompido: começa do zero em vez de quebrar o app.
            resetState();
        }
    }

    private void save() {
        pruneAll();
        updatedAt = System.currentTimeMillis();
        if (prefs == null) return;
        try {
            JSONObject o = new JSONObject();
            o.put("v", 1);
            o.put("updatedAt", updatedAt);
            o.put("events", events);
            o.put("plays", plays);
            o.put("likes", likes);
            o.put("skips", skips);
            o.put("completes", completes);
            o.put("repeats", repeats);
            o.put("lastSongTitle", lastSongTitle);
            o.put("lastSongArtist", lastSongArtist);
            o.put("lastVideoTitle", lastVideoTitle);
            o.put("lastChannel", lastChannel);
            o.put("artists", writeMap(artists));
            o.put("terms", writeMap(terms));
            o.put("videoGenres", writeMap(videoGenres));
            o.put("channels", writeMap(channels));
            o.put("channelCats", writeMap(channelCats));
            o.put("videoTypes", writeMap(videoTypes));
            o.put("bucketCounts", writeMap(bucketCounts));
            o.put("bucketArtists", writeMap(bucketArtists));
            o.put("bucketTerms", writeMap(bucketTerms));
            o.put("bucketGenres", writeMap(bucketGenres));
            prefs.edit().putString("taste_" + profileId, o.toString()).apply();
        } catch (JSONException ignored) {
            // Se não deu para serializar, o estado em memória continua válido.
        } catch (Exception ignored) {
        }
    }

    private static void readMap(JSONObject o, Map<String, Double> into) {
        if (o == null) return;
        Iterator<String> keys = o.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            double v = o.optDouble(k, 0);
            if (k != null && k.length() > 0 && !Double.isNaN(v)
                    && !Double.isInfinite(v) && Math.abs(v) >= MIN_WEIGHT) {
                into.put(k, Double.valueOf(v));
            }
        }
    }

    private static JSONObject writeMap(Map<String, Double> map) throws JSONException {
        JSONObject o = new JSONObject();
        for (Map.Entry<String, Double> e : map.entrySet()) {
            o.put(e.getKey(), e.getValue().doubleValue());
        }
        return o;
    }

    // ----------------------------------------------------------------- pesos

    /** Aplica o decaimento temporal (meia-vida ~30 dias) em todos os pesos. */
    private void applyDecay(long now) {
        if (updatedAt <= 0 || now <= updatedAt) {
            if (updatedAt <= 0) updatedAt = now;
            return;
        }
        double days = (now - updatedAt) / 86400000.0;
        double factor = Math.pow(0.5, days / HALF_LIFE_DAYS);
        // Nao avancar o relogio sem aplicar: chamadas frequentes
        // resetavam o decaimento acumulado e a meia-vida de 30
        // dias nunca acontecia em uso ativo.
        if (factor > 0.999) return;
        updatedAt = now;
        decayMap(artists, factor);
        decayMap(terms, factor);
        decayMap(videoGenres, factor);
        decayMap(channels, factor);
        decayMap(channelCats, factor);
        decayMap(videoTypes, factor);
        decayMap(bucketCounts, factor);
        decayMap(bucketArtists, factor);
        decayMap(bucketTerms, factor);
        decayMap(bucketGenres, factor);
    }

    private static void decayMap(Map<String, Double> map, double factor) {
        Iterator<Map.Entry<String, Double>> it = map.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, Double> e = it.next();
            double v = e.getValue().doubleValue() * factor;
            if (Math.abs(v) < MIN_WEIGHT) it.remove();
            else e.setValue(Double.valueOf(v));
        }
    }

    private void pruneAll() {
        prune(artists);
        prune(terms);
        prune(videoGenres);
        prune(channels);
        prune(channelCats);
        prune(videoTypes);
        prune(bucketCounts);
        prune(bucketArtists);
        prune(bucketTerms);
        prune(bucketGenres);
    }

    /** Mantém só as ~120 entradas de maior peso (positivo ou negativo). */
    private static void prune(Map<String, Double> map) {
        Iterator<Map.Entry<String, Double>> it = map.entrySet().iterator();
        while (it.hasNext()) {
            if (Math.abs(it.next().getValue().doubleValue()) < MIN_WEIGHT) it.remove();
        }
        if (map.size() <= MAX_ENTRIES) return;
        List<Map.Entry<String, Double>> entries =
                new ArrayList<Map.Entry<String, Double>>(map.entrySet());
        Collections.sort(entries, new Comparator<Map.Entry<String, Double>>() {
            public int compare(Map.Entry<String, Double> a,
                               Map.Entry<String, Double> b) {
                return Double.compare(Math.abs(b.getValue().doubleValue()),
                        Math.abs(a.getValue().doubleValue()));
            }
        });
        map.clear();
        for (int i = 0; i < MAX_ENTRIES && i < entries.size(); i++) {
            map.put(entries.get(i).getKey(), entries.get(i).getValue());
        }
    }

    private static void bump(Map<String, Double> map, String key, double delta) {
        if (key == null || key.length() == 0 || delta == 0) return;
        Double cur = map.get(key);
        map.put(key, Double.valueOf((cur == null ? 0 : cur.doubleValue()) + delta));
    }

    /** Como bump, mas reaproveita a chave já gravada ignorando maiúsculas. */
    private static void bumpIgnoreCase(Map<String, Double> map, String key, double delta) {
        if (key == null || key.length() == 0 || delta == 0) return;
        for (String k : map.keySet()) {
            if (k.equalsIgnoreCase(key)) {
                bump(map, k, delta);
                return;
            }
        }
        bump(map, key, delta);
    }

    private static double weightOf(Map<String, Double> map, String key) {
        Double v = key == null ? null : map.get(key);
        return v == null ? 0 : v.doubleValue();
    }

    private static double weightIgnoreCase(Map<String, Double> map, String key) {
        if (key == null) return 0;
        Double direct = map.get(key);
        if (direct != null) return direct.doubleValue();
        for (Map.Entry<String, Double> e : map.entrySet()) {
            if (e.getKey().equalsIgnoreCase(key)) return e.getValue().doubleValue();
        }
        return 0;
    }

    private static boolean hasPositive(Map<String, Double> map) {
        for (Double v : map.values()) {
            if (v != null && v.doubleValue() > MIN_WEIGHT) return true;
        }
        return false;
    }

    /** Chaves de peso positivo, da maior para a menor (empate: alfabético). */
    private static List<String> topKeys(Map<String, Double> map, int n) {
        List<String> out = new ArrayList<String>();
        if (n <= 0) return out;
        List<Map.Entry<String, Double>> entries =
                new ArrayList<Map.Entry<String, Double>>();
        for (Map.Entry<String, Double> e : map.entrySet()) {
            if (e.getValue().doubleValue() > MIN_WEIGHT) entries.add(e);
        }
        Collections.sort(entries, new Comparator<Map.Entry<String, Double>>() {
            public int compare(Map.Entry<String, Double> a,
                               Map.Entry<String, Double> b) {
                int byWeight = Double.compare(b.getValue().doubleValue(),
                        a.getValue().doubleValue());
                return byWeight != 0 ? byWeight
                        : a.getKey().compareToIgnoreCase(b.getKey());
            }
        });
        for (int i = 0; i < entries.size() && out.size() < n; i++) {
            out.add(entries.get(i).getKey());
        }
        return out;
    }

    /** Achata um peso qualquer para (-1, 1), saturando devagar. */
    private static double squash(double w) {
        return w / (3.0 + Math.abs(w));
    }

    private static double clampWeight(double w) {
        if (Double.isNaN(w) || Double.isInfinite(w)) return 0;
        if (w > MAX_EVENT_WEIGHT) return MAX_EVENT_WEIGHT;
        if (w < -MAX_EVENT_WEIGHT) return -MAX_EVENT_WEIGHT;
        return w;
    }

    // --------------------------------------------------------------- horário

    private static String currentBucket() {
        int hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        if (hour < 6) return "madrugada";
        if (hour < 12) return "manha";
        if (hour < 18) return "tarde";
        return "noite";
    }

    private static String bucketLabel(String bucket) {
        if ("manha".equals(bucket)) return "de manhã";
        if ("tarde".equals(bucket)) return "à tarde";
        if ("noite".equals(bucket)) return "à noite";
        return "de madrugada";
    }

    /** Período dominante, só se tiver massa mínima para não chutar. */
    private String dominantBucket() {
        String best = null;
        double bestW = 0;
        double total = 0;
        for (Map.Entry<String, Double> e : bucketCounts.entrySet()) {
            double v = Math.max(0, e.getValue().doubleValue());
            total += v;
            if (v > bestW) {
                bestW = v;
                best = e.getKey();
            }
        }
        if (best == null || total < 5 || bestW / total < 0.4) return null;
        return best;
    }

    // ----------------------------------------------------------------- texto

    /** Minúsculas, sem acento, pontuação vira espaço, espaços colapsados. */
    private static String normalize(String s) {
        if (s == null) return "";
        String lower = s.toLowerCase();
        StringBuilder sb = new StringBuilder(lower.length());
        boolean lastSpace = true;
        for (int i = 0; i < lower.length(); i++) {
            char c = stripAccent(lower.charAt(i));
            if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) {
                sb.append(c);
                lastSpace = false;
            } else if (!lastSpace) {
                sb.append(' ');
                lastSpace = true;
            }
        }
        return sb.toString().trim();
    }

    private static char stripAccent(char c) {
        switch (c) {
            case 'á': case 'à': case 'â': case 'ã': case 'ä': return 'a';
            case 'é': case 'è': case 'ê': case 'ë': return 'e';
            case 'í': case 'ì': case 'î': case 'ï': return 'i';
            case 'ó': case 'ò': case 'ô': case 'õ': case 'ö': return 'o';
            case 'ú': case 'ù': case 'û': case 'ü': return 'u';
            case 'ç': return 'c';
            case 'ñ': return 'n';
            case 'ý': case 'ÿ': return 'y';
            default: return c;
        }
    }

    private static String join(String a, String b, String c) {
        StringBuilder sb = new StringBuilder();
        if (a != null) sb.append(a).append(' ');
        if (b != null) sb.append(b).append(' ');
        if (c != null) sb.append(c);
        return sb.toString();
    }

    /** Limpa sufixos típicos de canal do YouTube ("X - Topic", "XVEVO"). */
    private static String cleanArtist(String artist) {
        if (artist == null) return "";
        String a = artist.trim().replaceAll("\\s+", " ");
        String lower = a.toLowerCase();
        if (lower.endsWith(" - topic")) {
            a = a.substring(0, a.length() - " - topic".length()).trim();
        } else if (lower.endsWith("vevo") && a.length() > 4) {
            a = a.substring(0, a.length() - 4).trim();
        }
        return a;
    }

    /** Estilos musicais cujas palavras-chave aparecem no texto. */
    private static List<String> inferTerms(String text) {
        List<String> out = new ArrayList<String>();
        String padded = " " + normalize(text) + " ";
        if (padded.trim().length() == 0) return out;
        for (int i = 0; i < TERM_KEYWORDS.length; i++) {
            for (int j = 1; j < TERM_KEYWORDS[i].length; j++) {
                if (padded.indexOf(" " + TERM_KEYWORDS[i][j] + " ") >= 0) {
                    out.add(TERM_KEYWORDS[i][0]);
                    break;
                }
            }
        }
        return out;
    }

    /** Quebra "Ação, Drama / Suspense" em itens limpos, sem repetir. */
    private static List<String> splitList(String s) {
        List<String> out = new ArrayList<String>();
        if (s == null) return out;
        String[] parts = s.split("[,;/|•·]");
        for (int i = 0; i < parts.length; i++) {
            String p = parts[i].trim().replaceAll("\\s+", " ");
            if (p.length() == 0) continue;
            boolean dup = false;
            for (int j = 0; j < out.size(); j++) {
                if (out.get(j).equalsIgnoreCase(p)) {
                    dup = true;
                    break;
                }
            }
            if (!dup) out.add(p);
        }
        return out;
    }

    /** Gêneros informados pela fonte, traduzidos e com caixa arrumada. */
    private static List<String> parseGenres(String genres) {
        List<String> raw = splitList(genres);
        List<String> out = new ArrayList<String>();
        for (int i = 0; i < raw.size(); i++) {
            String norm = normalize(raw.get(i));
            String display = null;
            for (int j = 0; j < GENRE_ALIASES.length; j++) {
                if (GENRE_ALIASES[j][0].equals(norm)) {
                    display = GENRE_ALIASES[j][1];
                    break;
                }
            }
            if (display == null) display = capitalize(raw.get(i));
            if (!out.contains(display)) out.add(display);
        }
        return out;
    }

    private static List<String> inferTitleGenres(String title) {
        List<String> out = new ArrayList<String>();
        String padded = " " + normalize(title) + " ";
        if (padded.trim().length() == 0) return out;
        for (int i = 0; i < TITLE_GENRE_KEYWORDS.length; i++) {
            for (int j = 1; j < TITLE_GENRE_KEYWORDS[i].length; j++) {
                // Sem exigir palavra inteira no fim: pega "assombrada" etc.
                if (padded.indexOf(" " + TITLE_GENRE_KEYWORDS[i][j]) >= 0) {
                    out.add(TITLE_GENRE_KEYWORDS[i][0]);
                    break;
                }
            }
        }
        return out;
    }

    private static String capitalize(String s) {
        if (s == null || s.length() == 0) return "";
        return Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }

    private static void addLine(List<String> lines, String label, List<String> items) {
        if (items == null || items.isEmpty()) return;
        StringBuilder sb = new StringBuilder(label).append(": ");
        for (int i = 0; i < items.size(); i++) {
            if (i > 0) sb.append(", ");
            sb.append(items.get(i));
        }
        lines.add(sb.toString());
    }
}
