package com.lilgoat.jammifytv;

import java.nio.charset.Charset;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.text.Normalizer;
import java.util.Base64;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

/**
 * Logica pura do perfil infantil, sem Android: criterio de
 * filtragem do catalogo/busca e PIN local (hash, tentativas,
 * codigo de recuperacao).
 *
 * Criterio honesto (os metadados do catalogo nem sempre trazem
 * classificacao etaria; quando trazem, ela manda):
 * - Classificacao conhecida ate 12 anos (L, 10, 12, G, PG,
 *   TV-Y, TV-Y7, TV-G, TV-PG): entra.
 * - Classificacao conhecida acima de 12 (14, 16, 18, PG-13,
 *   TV-14, R, TV-MA...): nao entra, mesmo com genero Familia.
 * - Excecao a regra acima: lista curta de titulos adultos
 *   conhecidos (sitcoms adultas/familiares adultas, ex.
 *   Todo Mundo Odeia o Chris e The Nanny/A Baba) nunca
 *   entra, mesmo se o catalogo errar genero/classificacao.
 * - Sem classificacao conhecida: so entra com genero
 *   Infantil/Kids/Children explicito, ou Familia combinado
 *   com Animacao/Fantasia/Aventura, ou franquia infantil
 *   conhecida no titulo; e nenhum genero adulto (terror,
 *   suspense, crime, guerra, reality, novela...) nem palavra
 *   adulta forte no titulo. Familia sozinho NAO basta: e o
 *   genero tipico de sitcom adulta live-action (Chris e
 *   A Baba sao Comedy/Family). Animacao sozinha tambem NAO
 *   basta (existe animacao adulta). Sem sinal seguro,
 *   esconde. Isso pode esconder filme familia live-action
 *   sem classificacao e titulo infantil sem genero completo
 *   no catalogo; e o lado seguro do erro, nao um filtro
 *   perfeito.
 *
 * Musica (musicAllowed/musicExplicit): metadado musical
 * raramente traz classificacao etaria ou selo de explicito
 * estruturado; quando a fonte traz o selo, passe-o na
 * sobrecarga com explicitFlag. Sem selo, vale o mesmo lado
 * seguro do Droppi Cine: sinal de explicito/adulto forte
 * (explicit/explicito/parental advisory/marcador [E] ou (E),
 * palavroes e termos adultos fortes) bloqueia sempre; e sem
 * sinal infantil/familia conhecido (artista/franquia/termo
 * infantil, cantiga, desenho, Disney/Pixar e franquias
 * infantis conhecidas) a faixa nao entra, mesmo sem nenhum
 * sinal adulto -- trap/funk/pop adulto sem marcador fica
 * fora por falta de sinal seguro, nao por deteccao.
 *
 * PIN: 4 a 6 digitos, guardado so como hash PBKDF2 com sal
 * (nunca texto puro, nunca sincroniza: a chave e local do
 * aparelho e da identidade). 5 erros seguidos travam por
 * 5 minutos. Recuperacao por codigo de 8 digitos mostrado uma
 * unica vez ao criar o PIN e guardado tambem so como hash;
 * usar o codigo troca o PIN e gera codigo novo.
 */
final class KidsProfileCore {
    private KidsProfileCore() {}

    static final int MAX_AGE = 12;
    static final int PIN_ITERATIONS = 30000;
    static final int MAX_TRIES = 5;
    static final long LOCK_MS = 5 * 60 * 1000L;

    // ---------- classificacao etaria ----------

    /** Idade minima da classificacao, ou -1 se desconhecida. */
    static int parseAge(String rating) {
        if (rating == null) return -1;
        String r = norm(rating).replace(" ", "");
        if (r.isEmpty()) return -1;
        if (r.equals("l") || r.equals("livre") || r.equals("g")
                || r.equals("tv-y") || r.equals("tvy")
                || r.equals("0") || r.equals("al"))
            return 0;
        if (r.equals("tv-y7") || r.equals("tvy7")) return 7;
        if (r.equals("pg") || r.equals("tv-pg")
                || r.equals("tvpg")) return 10;
        if (r.equals("pg-13") || r.equals("pg13")) return 13;
        if (r.equals("tv-14") || r.equals("tv14")) return 14;
        if (r.equals("r")) return 17;
        if (r.equals("nc-17") || r.equals("nc17")
                || r.equals("tv-ma") || r.equals("tvma")
                || r.equals("18+") || r.equals("a18"))
            return 18;
        // BR numerico puro: "10", "12", "14", "16", "18"
        // (com sufixo opcional tipo "12 anos"/"a12" ja limpo).
        String digits = r.replaceAll("[^0-9]", "");
        if (digits.equals(r) && digits.length() <= 2) {
            try {
                int v = Integer.parseInt(digits);
                if (v == 10 || v == 12 || v == 14 || v == 16
                        || v == 18) return v;
            } catch (Exception ignored) {}
        }
        return -1;
    }

    static String norm(String s) {
        if (s == null) return "";
        String n = Normalizer.normalize(s, Normalizer.Form.NFD)
            .replaceAll("\\p{M}", "");
        return n.toLowerCase(java.util.Locale.ROOT).trim();
    }

    private static boolean hasGenre(String genresNorm,
            String... names) {
        for (String g : genresNorm.split("[,;/|]")) {
            String t = g.trim();
            for (String name : names)
                if (t.equals(name)) return true;
        }
        return false;
    }

    /** Texto normalizado so com letras/digitos e espacos,
     *  cercado por espacos: " titulo " p/ casar palavra
     *  inteira ou prefixo (" assassin" casa assassino). */
    private static String words(String s) {
        return " " + norm(s).replaceAll("[^a-z0-9]+", " ")
            .trim() + " ";
    }

    private static boolean hasAny(String paddedWords,
            String... stems) {
        for (String stem : stems)
            if (paddedWords.contains(" " + stem)) return true;
        return false;
    }

    /** Sitcoms adultas/familiares adultas conhecidas: nunca
     *  entram, mesmo com genero Family/Comedy (ou Kids errado)
     *  e mesmo com classificacao baixa errada no catalogo. */
    private static boolean blockedKnownTitle(String title) {
        String t = words(title);
        return hasAny(t,
            "everybody hates chris", "todo mundo odeia o chris",
            "the nanny", "a baba ",
            "two and a half men", "dois homens e meio",
            "how i met your mother", "the big bang theory",
            "married with children", "um amor de familia",
            "everybody loves raymond", "modern family",
            "that 70s show", "seinfeld", "king of queens",
            "um maluco no pedaco", "fresh prince");
    }

    /** Franquia infantil/familia conhecida no titulo: sinal
     *  seguro mesmo se o genero vier incompleto. */
    private static boolean knownKidsTitle(String title) {
        String t = words(title);
        return hasAny(t,
            "peppa pig", "peppa", "patrulha canina",
            "paw patrol", "galinha pintadinha", "mundo bita",
            "baby shark", "cocomelon", "bluey", "pj masks",
            "turma da monica", "mickey mouse", "clube do mickey",
            "minions", "meu malvado favorito", "kung fu panda",
            "era do gelo", "ice age", "toy story",
            "procurando nemo", "procurando dory", "finding nemo",
            "divertida mente", "inside out", "rei leao",
            "lion king", "pequena sereia", "little mermaid",
            "bela e a fera", "beauty and the beast",
            "branca de neve", "snow white", "cinderela",
            "cinderella", "lilo e stitch", "lilo stitch",
            "monstros sa", "monsters inc", "ratatouille",
            "zootopia", "frozen", "moana", "encanto",
            "enrolados", "tangled", "valente", "brave",
            "shrek", "madagascar", "os smurfs", "smurfs",
            "my little pony", "hello kitty", "pokemon",
            "dora aventureira", "dora the explorer",
            "castelo ra tim bum", "sitio do picapau amarelo",
            "quintal da cultura", "bob zoom", "bento e toto",
            "miraculous ladybug", "paddington", "matilda",
            "esqueceram de mim", "home alone");
    }

    private static boolean blockedAdultTitle(String title) {
        String t = words(title);
        return hasAny(t,
            "terror ", "horror ", "assassin", "sexo ",
            "erotic", "porn", "drogas ", "massacre",
            "serial killer", "estupro", "abuso sexual",
            "prostitu", "strip tease", "nudez ", "fetiche",
            "sadomaso", "incesto", "pedofil", "suicid",
            "automutila", "cartel ", "narcotrafico",
            "homicid", "tortura", "decapita", "canibal",
            "exorcis", "possessao demoniaca", "satanic",
            "ocultismo", "bruxaria", "vampiro assassino");
    }

    /**
     * Titulo pode aparecer no perfil infantil? kind fora do
     * Droppi Cine (musica, canal) nao e assunto deste filtro --
     * musica tem musicAllowed(). genres: lista como vem do
     * catalogo ("Animation, Family").
     */
    static boolean allowed(String kind, String title,
            String genres, String ageRating) {
        String k = kind == null ? "" : kind;
        boolean cine = k.equals("movie") || k.equals("series")
            || k.startsWith("pluto-") || k.equals("archive");
        if (!cine) return true;
        if (blockedKnownTitle(title)) return false;
        int age = parseAge(ageRating);
        if (age >= 0) return age <= MAX_AGE;
        // Sem classificacao: sinal seguro exigido (ver doc).
        String g = norm(genres);
        boolean kidsGenre = hasGenre(g, "kids", "infantil",
            "children", "criancas", "kid", "family & kids",
            "kids & family", "children & family",
            "family and kids", "infantojuvenil");
        boolean familyGenre = hasGenre(g, "family", "familia");
        boolean familyCombo = familyGenre && hasGenre(g,
            "animation", "animacao", "fantasy", "fantasia",
            "adventure", "aventura");
        if (!kidsGenre && !familyCombo
                && !knownKidsTitle(title))
            return false;
        boolean blockedGenre = hasGenre(g, "horror", "terror",
            "thriller", "suspense", "crime", "war", "guerra",
            "mystery", "misterio", "western", "faroeste",
            "erotic", "erotico", "adult", "adulto", "reality",
            "talk show", "news", "noticias", "soap",
            "telenovela", "novela");
        if (blockedGenre) return false;
        if (blockedAdultTitle(title)) return false;
        return true;
    }

    // ---------- musica ----------

    /**
     * Ha sinal de explicito/adulto forte em titulo/artista/
     * album? explicitFlag e o selo estruturado da fonte,
     * quando ela traz (raro); sem ele, so texto: marcadores
     * [E]/(E)/explicit/explicito/parental advisory e palavras
     * adultas fortes. Ausencia de sinal NAO prova que a
     * faixa e infantil -- quem decide entrada e
     * musicAllowed(), que exige sinal infantil conhecido.
     */
    static boolean musicExplicit(String title, String artist,
            String album, boolean explicitFlag) {
        if (explicitFlag) return true;
        String raw = ((title == null ? "" : title) + " "
            + (artist == null ? "" : artist) + " "
            + (album == null ? "" : album))
            .toLowerCase(java.util.Locale.ROOT);
        if (raw.matches("(?s).*\\[\\s*e\\s*\\].*")
                || raw.matches("(?s).*\\(\\s*e\\s*\\).*"))
            return true;
        String w = words(title) + words(artist) + words(album);
        return hasAny(w,
            "explicit", "explicito", "explicita",
            "parental advisory", "conteudo explicito",
            // PT forte
            "porra", "caralho", "buceta", "piroca", "foder",
            "fodase", "foda se", "puta ", "putaria",
            "sexo ", "sexual", "erotic", "porn", "nudez ",
            "strip tease", "maconha", "cocaina", "crack ",
            "heroina", "ecstasy", "lanca perfume", "trafico",
            "cartel ", "prostitu", "estupro", "pedofil",
            "safada", "safado", "rebolando a raba", "raba ",
            // EN forte
            "fuck", "bitch", "nigga", "nigger", "pussy",
            "whore", "slut", "sex ", "cocaine", "marijuana",
            "xanax", "percocet", "molly ", "lean ",
            "gangster", "shooting", "killers");
    }

    static boolean musicExplicit(String title, String artist,
            String album) {
        return musicExplicit(title, artist, album, false);
    }

    /** Sinal infantil/familia conhecido em algum campo. */
    private static boolean kidsMusicSignal(String title,
            String artist, String album) {
        String all = words(title) + words(artist) + words(album);
        // Artista/franquia/cantiga conhecida, em qualquer campo.
        if (hasAny(all,
                "mundo bita", "galinha pintadinha",
                "patati patata", "cocomelon", "baby shark",
                "pinkfong", "peppa", "patrulha canina",
                "paw patrol", "disney", "pixar", "dreamworks",
                "nickelodeon", "discovery kids", "tv cultura",
                "quintal da cultura", "castelo ra tim bum",
                "sitio do picapau amarelo", "turma da monica",
                "chico bento", "palavra cantada", "grupo triii",
                "bento e toto", "bob zoom", "os amiguinhos",
                "little angel", "super simple songs",
                "mother goose club", "bounce patrol", "blippi",
                "ms rachel", "gracies corner", "bluey",
                "pj masks", "miraculous ladybug",
                "mickey mouse", "clube do mickey", "minnie",
                "pato donald", "donald duck", "frozen", "moana",
                "encanto", "toy story", "procurando nemo",
                "finding nemo", "divertida mente", "inside out",
                "shrek", "minions", "meu malvado favorito",
                "kung fu panda", "madagascar", "era do gelo",
                "ice age", "zootopia", "monstros sa",
                "ratatouille", "enrolados", "tangled",
                "rei leao", "lion king", "pequena sereia",
                "bela e a fera", "branca de neve", "cinderela",
                "lilo e stitch", "stitch", "pokemon", "sonic",
                "super mario", "hello kitty", "my little pony",
                "moranguinho", "strawberry shortcake", "smurfs",
                "trolls", "dora aventureira", "dora the explorer",
                "xuxa so para baixinhos", "so para baixinhos",
                // cantigas conhecidas
                "borboletinha", "o sapo nao lava o pe",
                "ciranda cirandinha", "escravos de jo",
                "alecrim dourado", "se essa rua fosse minha",
                "marcha soldado", "pirulito que bate bate",
                "caranguejo nao e peixe", "a canoa virou",
                "cabeca ombro joelho e pe",
                "head shoulders knees", "wheels on the bus",
                "rodas do onibus", "old macdonald",
                "twinkle twinkle", "brilha brilha estrelinha",
                "itsy bitsy spider", "dona aranha",
                "se voce esta contente", "if youre happy",
                "cinco patinhos", "five little ducks",
                "baa baa black sheep", "humpty dumpty",
                "mary had a little lamb", "london bridge"))
            return true;
        // Termos/frases infantis fortes, em qualquer campo.
        if (hasAny(all,
                "musica infantil", "cancoes infantis",
                "infantil", "infantis",
                "cantiga", "cantigas de roda",
                "para criancas", "criancas", "children",
                "childrens", "nursery rhyme", "nursery rhymes",
                "lullaby", "lullabies", "cancao de ninar",
                "musica para bebe", "cancoes para bebe",
                "baby songs", "for kids", "kids songs",
                "kids music", "desenho animado",
                "tema de desenho", "abertura de desenho",
                "abc song", "cancao do alfabeto",
                "aprendendo as cores", "aprendendo os numeros",
                "aprendendo as letras", "tabuada", "vogais"))
            return true;
        // "kids" sozinho no titulo e fraco (musica adulta
        // chamada Kids existe): vale em artista/album.
        String who = words(artist) + words(album);
        return hasAny(who, "kids ", "kidz ");
    }

    /**
     * Faixa pode aparecer no perfil infantil? Explicito/
     * adulto forte bloqueia sempre; sem sinal infantil/
     * familia conhecido nao entra (lado seguro, ver doc da
     * classe: metadado musical raramente traz classificacao
     * ou selo estruturado, entao ausencia de sinal adulto
     * nao basta).
     */
    static boolean musicAllowed(String title, String artist,
            String album, boolean explicitFlag) {
        if (musicExplicit(title, artist, album, explicitFlag))
            return false;
        return kidsMusicSignal(title, artist, album);
    }

    static boolean musicAllowed(String title, String artist,
            String album) {
        return musicAllowed(title, artist, album, false);
    }

    // ---------- variedade: consultas infantis ----------

    /**
     * Consultas de musica infantil p/ a MainActivity rodar/
     * combinar entre fontes e categorias (variedade sem
     * depender de uma busca so). Resultado ainda passa por
     * musicAllowed(). Nova copia a cada chamada.
     */
    static String[] kidsMusicQueries() {
        return new String[]{
            "musica infantil", "cantigas de roda",
            "cancoes para criancas", "Mundo Bita",
            "Galinha Pintadinha", "Patati Patata",
            "Cocomelon portugues", "Baby Shark portugues",
            "Palavra Cantada", "Bob Zoom", "Bento e Toto",
            "Disney infantil portugues",
            "abertura desenho animado portugues",
            "Turma da Monica musica", "Patrulha Canina musica",
            "Bluey musica infantil", "cancao de ninar infantil",
            "nursery rhymes", "kids songs",
            "Super Simple Songs", "Pinkfong portugues"};
    }

    /**
     * Consultas/categorias de cine infantil p/ a
     * MainActivity rodar/combinar entre fontes. Resultado
     * ainda passa por allowed(). Nova copia a cada chamada.
     */
    static String[] kidsCineQueries() {
        return new String[]{
            "animacao familia infantil",
            "desenho animado infantil",
            "filme infantil familia",
            "series infantis desenho",
            "Disney Pixar animacao",
            "DreamWorks animacao familia",
            "filme familia aventura animacao",
            "Patrulha Canina", "Peppa Pig", "Bluey",
            "Turma da Monica desenho", "Mundo Bita desenho",
            "Galinha Pintadinha desenho", "Cocomelon desenho",
            "kids animation family",
            "children family animation"};
    }

    // ---------- PIN ----------

    static boolean validPinFormat(String pin) {
        return pin != null && pin.matches("[0-9]{4,6}");
    }

    static byte[] newSalt() {
        byte[] salt = new byte[16];
        new SecureRandom().nextBytes(salt);
        return salt;
    }

    /** "v1$iteracoes$salBase64$hashBase64" -- nunca o PIN. */
    static String hashSecret(String secret, byte[] salt,
            int iterations) {
        try {
            PBEKeySpec spec = new PBEKeySpec(
                secret.toCharArray(), salt, iterations, 256);
            byte[] hash = SecretKeyFactory
                .getInstance("PBKDF2WithHmacSHA256")
                .generateSecret(spec).getEncoded();
            return "v1$" + iterations + "$"
                + Base64.getEncoder().encodeToString(salt)
                + "$" + Base64.getEncoder().encodeToString(hash);
        } catch (Exception e) {
            return "";
        }
    }

    static boolean verifySecret(String secret, String stored) {
        if (secret == null || stored == null) return false;
        String[] parts = stored.split("\\$");
        if (parts.length != 4 || !"v1".equals(parts[0]))
            return false;
        try {
            int iterations = Integer.parseInt(parts[1]);
            if (iterations < 1000 || iterations > 500000)
                return false;
            byte[] salt = Base64.getDecoder().decode(parts[2]);
            byte[] expected = Base64.getDecoder().decode(parts[3]);
            PBEKeySpec spec = new PBEKeySpec(
                secret.toCharArray(), salt, iterations,
                expected.length * 8);
            byte[] actual = SecretKeyFactory
                .getInstance("PBKDF2WithHmacSHA256")
                .generateSecret(spec).getEncoded();
            return MessageDigest.isEqual(expected, actual);
        } catch (Exception e) {
            return false;
        }
    }

    /** Codigo de recuperacao: 8 digitos, exibido XXXX-XXXX. */
    static String newRecoveryCode() {
        int v = new SecureRandom().nextInt(100000000);
        return String.format(java.util.Locale.US, "%08d", v);
    }

    static String formatRecovery(String code) {
        String c = normalizeRecovery(code);
        return c.length() == 8
            ? c.substring(0, 4) + "-" + c.substring(4) : c;
    }

    static String normalizeRecovery(String code) {
        return code == null ? ""
            : code.replaceAll("[^0-9]", "");
    }

    static boolean validRecoveryFormat(String code) {
        return normalizeRecovery(code).length() == 8;
    }

    // ---------- tentativas / trava ----------

    /** Estado guardado: "errosSeguidos|travadoAteMs". */
    static long[] parseTries(String stored) {
        long[] out = {0, 0};
        if (stored == null) return out;
        String[] p = stored.split("\\|");
        try {
            if (p.length > 0) out[0] = Long.parseLong(p[0]);
            if (p.length > 1) out[1] = Long.parseLong(p[1]);
        } catch (Exception ignored) { return new long[]{0, 0}; }
        if (out[0] < 0) out[0] = 0;
        if (out[1] < 0) out[1] = 0;
        return out;
    }

    static String formatTries(long fails, long lockedUntilMs) {
        return fails + "|" + lockedUntilMs;
    }

    static boolean locked(String stored, long nowMs) {
        return parseTries(stored)[1] > nowMs;
    }

    static long lockRemainingMs(String stored, long nowMs) {
        return Math.max(0, parseTries(stored)[1] - nowMs);
    }

    /** Novo estado depois de um erro (trava no 5o). */
    static String afterFail(String stored, long nowMs) {
        long[] t = parseTries(stored);
        if (t[1] > nowMs) return formatTries(t[0], t[1]);
        // Trava antiga vencida: comeca a contagem de novo.
        long fails = t[1] > 0 && t[1] <= nowMs ? 1 : t[0] + 1;
        long until = fails >= MAX_TRIES ? nowMs + LOCK_MS : 0;
        return formatTries(fails, until);
    }

    static String afterSuccess() { return formatTries(0, 0); }

    /** Bytes UTF-8 sem depender de charset padrao. */
    static byte[] utf8(String s) {
        try {
            return s.getBytes(Charset.forName("UTF-8"));
        } catch (Exception e) {
            return new byte[0];
        }
    }
}
