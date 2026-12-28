package com.lilgoat.jammifytv;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Metadados em portugues (pedido dele 17/12): titulo PT-BR igual
 * Netflix quando existe e sinopse PT-BR pra todo filme/serie/
 * dorama/K-drama/C-drama, inclusive quando o catalogo nao traz
 * sinopse nenhuma.
 *
 * Cadeia (sem chave pessoal embutida):
 *  1. Addon publico do TMDB configurado pt-BR (meta pelo ID do
 *     IMDb/tmdb, busca pelo titulo original) — titulo e sinopse
 *     oficiais em PT-BR na maioria dos casos.
 *  2. Wikidata + Wikipedia PT pelo ID do IMDb.
 *  3. Sinopse completa do Cinemeta/TVmaze traduzida.
 *  4. Traducao da sinopse que veio no catalogo.
 *  5. Sinopse gerada em PT a partir dos dados reais (genero,
 *     ano, duracao, nota) — nunca "sem sinopse" e nunca ingles.
 * Titulo sem versao PT conhecida fica o original (a Netflix
 * tambem mantem varios, ex. All of Us Are Dead), em vez de
 * traducao literal errada de nome proprio.
 */
class PtMeta {
    interface Host {
        String httpGet(String url) throws Exception;
        String enc(String q);
        String genrePt(String g);
        String clean(String t);
    }

    static class Info {
        String title = "", detailTitle = "", syn = "", genres = "", imdbId = "";
        // Elenco/direcao como vieram do meta (nomes separados
        // por ", "). castPhotos = URLs de foto alinhadas por
        // posicao com cast, separadas por "|" (slot vazio =
        // sem foto daquela pessoa); o meta Stremio/TMDB atual
        // so manda nome, entao a foto vem do parse quando o
        // objeto traz photo/profile_path ou da busca
        // fetchCastPhotos (TVmaze/Wikidata, so detalhe do
        // celular). castChecked = ja buscamos e a fonte nao
        // tinha; sem isso o detalhe refazia a busca toda vez.
        String cast = "", directors = "", castPhotos = "";
        boolean castChecked;
        JSONArray videos;
        boolean complete; // sinopse real em PT (nao gerada)
        boolean anime;    // origem anime comprovada/marcada
        boolean titleOk;  // titulo PT/BR resolvido (anime)
        boolean titleSameOriginal; // TMDB pt-BR confirmou: o
        // titulo oficial no Brasil e o proprio original (sem
        // versao PT cadastrada). Nao e falha: nao traduzir.
        // Pronto de verdade: sinopse PT e, se anime, titulo
        // resolvido. Anime sem titulo PT = incompleto (cache
        // curto, tenta de novo), nao congela por 180 dias.
        boolean ready() { return complete && (!anime || titleOk); }
    }

    // Titulos PT-BR conhecidos (Netflix/Brasil), principalmente
    // doramas/K-dramas/C-dramas e filmes famosos cujo nome no
    // Brasil nao e traducao literal. Chave = titulo original
    // normalizado (sem acento/pontuacao, minusculo).
    static final Map<String, String> KNOWN = new HashMap<>();
    // SO animes de verdade (26/12): KNOWN mistura filme/serie
    // ocidental pra titulo PT (Dexter, Vingadores...); usar
    // KNOWN como sinal de anime vazava esses titulos pra aba
    // Animes. Este conjunto e a lista fechada de animes.
    static final java.util.Set<String> ANIME_KNOWN =
        new java.util.HashSet<>(java.util.Arrays.asList(
            "a place further than the universe",
            "a silent voice",
            "arrietty",
            "attack on titan",
            "berserk",
            "black clover",
            "bleach",
            "bleach thousand year blood war",
            "blue lock",
            "boku no hero academia",
            "boruto naruto next generations",
            "case closed",
            "chainsaw man",
            "chainsaw man the movie reze arc",
            "classroom of the elite",
            "code geass",
            "cowboy bebop",
            "cyberpunk edgerunners",
            "dandadan",
            "death note",
            "delicious in dungeon",
            "demon slayer",
            "demon slayer kimetsu no yaiba",
            "demon slayer kimetsu no yaiba the movie mugen train",
            "detective conan",
            "digimon adventure",
            "doraemon",
            "dr stone",
            "dragon ball",
            "dragon ball daima",
            "dragon ball super",
            "dragon ball super super hero",
            "dragon ball z",
            "dungeon meshi",
            "enen no shouboutai",
            "fairy tail",
            "fire force",
            "frieren beyond journeys end",
            "fullmetal alchemist",
            "fullmetal alchemist brotherhood",
            "gintama",
            "gotoubun no hanayome",
            "grave of the fireflies",
            "haikyu",
            "haikyuu",
            "horimiya",
            "howls moving castle",
            "hunter x hunter",
            "jojos bizarre adventure",
            "jujutsu kaisen",
            "jujutsu kaisen 0",
            "kaguya sama love is war",
            "kaiju no 8",
            "kanojo okarishimasu",
            "kimetsu no yaiba",
            "kimi tachi wa dou ikiru ka",
            "kiseijuu sei no kakuritsu",
            "knights of the zodiac",
            "koe no katachi",
            "kono subarashii sekai ni shukufuku wo",
            "konosuba",
            "kusuriya no hitorigoto",
            "look back",
            "made in abyss",
            "mashle",
            "mob psycho 100",
            "mushoku tensei jobless reincarnation",
            "my hero academia",
            "my neighbor totoro",
            "naruto",
            "naruto shippuden",
            "neon genesis evangelion",
            "no game no life",
            "one piece",
            "one piece film red",
            "one punch man",
            "overlord",
            "parasyte the maxim",
            "pokemon",
            "ponyo",
            "princess mononoke",
            "re zero kara hajimeru isekai seikatsu",
            "re zero starting life in another world",
            "rent a girlfriend",
            "sailor moon",
            "saint seiya",
            "sakamoto days",
            "shigatsu wa kimi no uso",
            "shingeki no kyojin",
            "slam dunk",
            "solo leveling",
            "sora yori mo tooi basho",
            "sousou no frieren",
            "spy x family",
            "spy x family code white",
            "steins gate",
            "suzume",
            "suzume no tojimari",
            "sword art online",
            "tate no yuusha no nariagari",
            "tenki no ko",
            "tensei shitara slime datta ken",
            "that time i got reincarnated as a slime",
            "the apothecary diaries",
            "the boy and the heron",
            "the promised neverland",
            "the quintessential quintuplets",
            "the rising of the shield hero",
            "the wind rises",
            "tokyo ghoul",
            "tokyo revengers",
            "tower of god",
            "vinland saga",
            "violet evergarden",
            "weathering with you",
            "wind breaker",
            "yakusoku no neverland",
            "youkoso jitsuryoku shijou shugi no kyoushitsu e",
            "your lie in april",
            "yu gi oh",
            "yu yu hakusho"));
    static {
        String[][] pairs = {
            // Doramas / K-dramas
            {"squid game", "Round 6"},
            {"crash landing on you", "Pousando no Amor"},
            {"queen of tears", "Rainha das Lágrimas"},
            {"descendants of the sun", "Descendentes do Sol"},
            {"business proposal", "Pretendente Surpresa"},
            {"our beloved summer", "Nosso Eterno Verão"},
            {"twenty five twenty one", "Vinte e Cinco, Vinte e Um"},
            {"its okay to not be okay", "Tudo Bem Não Ser Normal"},
            {"my demon", "Meu Demônio Favorito"},
            {"the kings affection", "O Rei de Porcelana"},
            {"lovely runner", "Adorável Corredora"},
            {"marry my husband", "A Esposa do Meu Marido"},
            {"the heirs", "Os Herdeiros"},
            {"my love from the star", "Meu Amor das Estrelas"},
            {"w two worlds apart", "W: Dois Mundos"},
            {"w", "W: Dois Mundos"},
            {"strong woman do bong soon", "Mulher Forte, Do Bong-soon"},
            {"whats wrong with secretary kim", "O Que Houve com a Secretária Kim?"},
            {"start up", "Apostando Alto"},
            {"move to heaven", "A Caminho do Céu"},
            {"extraordinary attorney woo", "Uma Advogada Extraordinária"},
            {"the glory", "A Lição"},
            {"king the land", "Sorriso Real"},
            {"alchemy of souls", "Alquimia das Almas"},
            {"mr queen", "Sr. Rainha"},
            {"true beauty", "Beleza Verdadeira"},
            {"pinocchio", "Pinóquio"},
            {"weightlifting fairy kim bok joo", "A Fada do Levantamento de Peso"},
            {"fight for my way", "Lutando pelo Meu Caminho"},
            {"because this is my first life", "Porque Esta É Minha Primeira Vida"},
            {"my name", "Meu Nome"},
            {"hellbound", "Profecia do Inferno"},
            {"gyeongseong creature", "A Criatura de Gyeongseong"},
            {"the silent sea", "Mar da Tranquilidade"},
            {"juvenile justice", "Tribunal de Menores"},
            {"little women", "As Três Irmãs"},
            {"narco saints", "Narco-Santos"},
            {"money heist korea", "La Casa de Papel: Coreia"},
            {"money heist korea joint economic area", "La Casa de Papel: Coreia"},
            {"crash course in romance", "Intensivão de Amor"},
            {"doctor slump", "Médicos em Colapso"},
            {"mr plankton", "Sr. Plâncton"},
            {"when the phone rings", "Quando o Telefone Toca"},
            {"the trunk", "O Baú"},
            {"see you in my 19th life", "Vejo Você na Minha 19ª Vida"},
            {"a time called you", "O Tempo Traz Você pra Mim"},
            {"daily dose of sunshine", "Uma Dose Diária de Sol"},
            {"song of the bandits", "Canção dos Bandidos"},
            {"the good bad mother", "Uma Família Inusitada"},
            {"moon lovers scarlet heart ryeo", "Moon Lovers: Scarlet Heart Ryeo"},
            {"the world of the married", "O Mundo dos Casados"},
            {"flower of evil", "Flor do Mal"},
            {"beyond evil", "Além do Mal"},
            {"my liberation notes", "Meu Diário para a Liberdade"},
            {"memories of the alhambra", "Memórias de Alhambra"},
            {"while you were sleeping", "Enquanto Você Dormia"},
            {"i hear your voice", "Ouço Sua Voz"},
            {"the masters sun", "O Sol do Mestre"},
            {"secret garden", "Jardim Secreto"},
            {"love in the moonlight", "Amor ao Luar"},
            {"youre beautiful", "Você É Linda"},
            {"my id is gangnam beauty", "Minha Identidade É Beleza de Gangnam"},
            {"the uncanny counter", "Caçadores de Demônios"},
            {"strangers from hell", "Estranhos do Inferno"},
            {"the crowned clown", "O Palhaço Coroado"},
            {"100 days my prince", "100 Dias Meu Príncipe"},
            {"just between lovers", "Apenas Entre Apaixonados"},
            {"life on mars", "Vida em Marte"},
            // C-dramas
            {"hidden love", "Amor Oculto"},
            {"the untamed", "Os Indomáveis"},
            {"nirvana in fire", "Nirvana em Chamas"},
            {"story of yanxi palace", "História do Palácio Yanxi"},
            {"eternal love", "Amor Eterno"},
            {"ashes of love", "Cinzas do Amor"},
            {"love between fairy and devil", "Amor Entre Fada e Demônio"},
            {"till the end of the moon", "Até o Fim da Lua"},
            {"the long ballad", "A Longa Balada"},
            {"who rules the world", "Quem Governa o Mundo"},
            {"you are my glory", "Você É Minha Glória"},
            {"a love so beautiful", "Um Amor Tão Lindo"},
            {"meteor garden", "Jardim de Meteoros"},
            {"the kings avatar", "O Avatar do Rei"},
            {"joy of life", "Alegria da Vida"},
            {"the longest day in changan", "O Dia Mais Longo em Chang'an"},
            {"the bad kids", "As Crianças Más"},
            {"day and night", "Dia e Noite"},
            {"like a flowing river", "Como um Rio que Flui"},
            {"ode to joy", "Ode à Alegria"},
            {"all is well", "Tudo Está Bem"},
            {"nothing but thirty", "Nada Além dos Trinta"},
            {"the double", "A Dupla"},
            {"the legend of shen li", "A Lenda de Shen Li"},
            {"lighter and princess", "Isqueiro e Princesa"},
            {"love like the galaxy", "Amor Como a Galáxia"},
            {"princess agents", "Agentes Princesas"},
            // Filmes/series famosos com nome brasileiro proprio
            {"home alone", "Esqueceram de Mim"},
            {"home alone 2 lost in new york", "Esqueceram de Mim 2: Perdido em Nova York"},
            {"the shawshank redemption", "Um Sonho de Liberdade"},
            {"the godfather", "O Poderoso Chefão"},
            {"the dark knight", "Batman: O Cavaleiro das Trevas"},
            {"pulp fiction", "Pulp Fiction: Tempo de Violência"},
            {"the lord of the rings the fellowship of the ring", "O Senhor dos Anéis: A Sociedade do Anel"},
            {"the lord of the rings the two towers", "O Senhor dos Anéis: As Duas Torres"},
            {"the lord of the rings the return of the king", "O Senhor dos Anéis: O Retorno do Rei"},
            {"harry potter and the philosophers stone", "Harry Potter e a Pedra Filosofal"},
            {"harry potter and the sorcerers stone", "Harry Potter e a Pedra Filosofal"},
            {"spirited away", "A Viagem de Chihiro"},
            {"your name", "Your Name"},
            {"money heist", "La Casa de Papel"},
            {"stranger things", "Stranger Things"},
            {"wednesday", "Wandinha"},
            {"the witcher", "The Witcher"},
            {"breaking bad", "Breaking Bad"},
            {"game of thrones", "Game of Thrones"},
            {"the last of us", "The Last of Us"},
            {"friends", "Friends"},
            {"the office", "The Office"},
            {"clayface", "Cara de Barro"},
            // Animes: nome usado no Brasil (chaves em ingles e
            // romanizado apontam pro mesmo nome daqui).
            {"attack on titan", "Attack on Titan"},
            {"shingeki no kyojin", "Attack on Titan"},
            {"demon slayer", "Demon Slayer: Kimetsu no Yaiba"},
            {"demon slayer kimetsu no yaiba", "Demon Slayer: Kimetsu no Yaiba"},
            {"kimetsu no yaiba", "Demon Slayer: Kimetsu no Yaiba"},
            {"jujutsu kaisen", "Jujutsu Kaisen"},
            {"frieren beyond journeys end", "Frieren e a Jornada para o Além"},
            {"sousou no frieren", "Frieren e a Jornada para o Além"},
            {"solo leveling", "Solo Leveling"},
            {"one piece", "One Piece"}, {"naruto", "Naruto"},
            {"naruto shippuden", "Naruto Shippuden"},
            {"boruto naruto next generations", "Boruto: Naruto Next Generations"},
            {"dragon ball", "Dragon Ball"}, {"dragon ball z", "Dragon Ball Z"},
            {"dragon ball super", "Dragon Ball Super"},
            {"dragon ball daima", "Dragon Ball Daima"},
            {"death note", "Death Note"},
            {"fullmetal alchemist brotherhood", "Fullmetal Alchemist: Brotherhood"},
            {"fullmetal alchemist", "Fullmetal Alchemist"},
            {"hunter x hunter", "Hunter x Hunter"},
            {"bleach", "Bleach"},
            {"bleach thousand year blood war", "Bleach: A Guerra Sangrenta de Mil Anos"},
            {"tokyo ghoul", "Tokyo Ghoul"},
            {"my hero academia", "My Hero Academia"},
            {"boku no hero academia", "My Hero Academia"},
            {"chainsaw man", "Chainsaw Man"},
            {"spy x family", "Spy x Family"},
            {"one punch man", "One Punch Man"},
            {"mob psycho 100", "Mob Psycho 100"},
            {"vinland saga", "Vinland Saga"}, {"berserk", "Berserk"},
            {"cowboy bebop", "Cowboy Bebop"},
            {"neon genesis evangelion", "Neon Genesis Evangelion"},
            {"code geass", "Code Geass"}, {"steins gate", "Steins;Gate"},
            {"re zero starting life in another world", "Re:Zero - Começando uma Vida em Outro Mundo"},
            {"re zero kara hajimeru isekai seikatsu", "Re:Zero - Começando uma Vida em Outro Mundo"},
            {"sword art online", "Sword Art Online"},
            {"fairy tail", "Fairy Tail"}, {"black clover", "Black Clover"},
            {"haikyu", "Haikyu!!"}, {"haikyuu", "Haikyu!!"},
            {"slam dunk", "Slam Dunk"}, {"yu yu hakusho", "Yu Yu Hakusho"},
            {"saint seiya", "Os Cavaleiros do Zodíaco"},
            {"knights of the zodiac", "Os Cavaleiros do Zodíaco"},
            {"sailor moon", "Sailor Moon"}, {"pokemon", "Pokémon"},
            {"digimon adventure", "Digimon Adventure"},
            {"yu gi oh", "Yu-Gi-Oh!"}, {"doraemon", "Doraemon"},
            {"detective conan", "Detetive Conan"},
            {"case closed", "Detetive Conan"}, {"gintama", "Gintama"},
            {"jojos bizarre adventure", "JoJo's Bizarre Adventure"},
            {"kaguya sama love is war", "Kaguya-sama: O Amor é Guerra"},
            {"the promised neverland", "The Promised Neverland"},
            {"yakusoku no neverland", "The Promised Neverland"},
            {"dr stone", "Dr. Stone"}, {"fire force", "Fire Force"},
            {"enen no shouboutai", "Fire Force"},
            {"that time i got reincarnated as a slime", "That Time I Got Reincarnated as a Slime"},
            {"tensei shitara slime datta ken", "That Time I Got Reincarnated as a Slime"},
            {"mushoku tensei jobless reincarnation", "Mushoku Tensei"},
            {"overlord", "Overlord"},
            {"classroom of the elite", "Classroom of the Elite"},
            {"youkoso jitsuryoku shijou shugi no kyoushitsu e", "Classroom of the Elite"},
            {"horimiya", "Horimiya"},
            {"your lie in april", "Your Lie in April"},
            {"shigatsu wa kimi no uso", "Your Lie in April"},
            {"a silent voice", "A Voz do Silêncio"},
            {"koe no katachi", "A Voz do Silêncio"},
            {"weathering with you", "O Tempo com Você"},
            {"tenki no ko", "O Tempo com Você"},
            {"suzume", "Suzume"}, {"suzume no tojimari", "Suzume"},
            {"howls moving castle", "O Castelo Animado"},
            {"my neighbor totoro", "Meu Amigo Totoro"},
            {"princess mononoke", "Princesa Mononoke"},
            {"grave of the fireflies", "Túmulo dos Vagalumes"},
            {"ponyo", "Ponyo"},
            {"arrietty", "O Mundo dos Pequeninos"},
            {"the wind rises", "Vidas ao Vento"},
            {"demon slayer kimetsu no yaiba the movie mugen train", "Demon Slayer: Mugen Train - O Filme"},
            {"kaiju no 8", "Kaiju No. 8"}, {"dandadan", "Dandadan"},
            {"sakamoto days", "Sakamoto Days"}, {"blue lock", "Blue Lock"},
            {"wind breaker", "Wind Breaker"}, {"mashle", "Mashle"},
            {"the apothecary diaries", "Diários de uma Apotecária"},
            {"kusuriya no hitorigoto", "Diários de uma Apotecária"},
            {"delicious in dungeon", "Delicious in Dungeon"},
            {"dungeon meshi", "Delicious in Dungeon"},
            {"tower of god", "Tower of God"},
            {"parasyte the maxim", "Parasyte: The Maxim"},
            {"kiseijuu sei no kakuritsu", "Parasyte: The Maxim"},
            {"made in abyss", "Made in Abyss"},
            {"violet evergarden", "Violet Evergarden"},
            {"a place further than the universe", "Um Lugar Além do Universo"},
            {"sora yori mo tooi basho", "Um Lugar Além do Universo"},
            {"the rising of the shield hero", "The Rising of the Shield Hero"},
            {"tate no yuusha no nariagari", "The Rising of the Shield Hero"},
            {"konosuba", "KonoSuba"},
            {"kono subarashii sekai ni shukufuku wo", "KonoSuba"},
            {"no game no life", "No Game No Life"},
            {"the quintessential quintuplets", "As Quíntuplas"},
            {"gotoubun no hanayome", "As Quíntuplas"},
            {"rent a girlfriend", "Rent-A-Girlfriend"},
            {"kanojo okarishimasu", "Rent-A-Girlfriend"},
            {"tokyo revengers", "Tokyo Revengers"},
            {"jujutsu kaisen 0", "Jujutsu Kaisen 0"},
            {"one piece film red", "One Piece Film: Red"},
            {"dragon ball super super hero", "Dragon Ball Super: Super Hero"},
            {"spy x family code white", "Spy x Family: Código Branco"},
            {"the boy and the heron", "O Menino e a Garça"},
            {"kimi tachi wa dou ikiru ka", "O Menino e a Garça"},
            {"look back", "Look Back"},
            {"chainsaw man the movie reze arc", "Chainsaw Man: O Filme - Arco da Reze"},
            // Famosos vistos em ingles no video dele (26/12):
            // titulo oficial de distribuicao no Brasil.
            {"iron man", "Homem de Ferro"},
            {"iron man 2", "Homem de Ferro 2"},
            {"iron man 3", "Homem de Ferro 3"},
            {"avengers doomsday", "Vingadores: Doutor Destino"},
            {"avengers endgame", "Vingadores: Ultimato"},
            {"avengers infinity war", "Vingadores: Guerra Infinita"},
            {"spider man brand new day", "Homem-Aranha: Um Novo Dia"},
            {"spider man no way home", "Homem-Aranha: Sem Volta para Casa"},
            {"spider man far from home", "Homem-Aranha: Longe de Casa"},
            {"spider man homecoming", "Homem-Aranha: De Volta ao Lar"},
            {"home alone", "Esqueceram de Mim"},
            {"home alone 2 lost in new york", "Esqueceram de Mim 2: Perdido em Nova York"},
            {"dexter resurrection", "Dexter: Ressurreição"},
            {"emily in paris", "Emily em Paris"},
            {"teen titans", "Os Jovens Titãs"},
            {"cyberpunk edgerunners", "Cyberpunk: Mercenários"},
            {"invincible", "Invencível"},
            {"the boys", "The Boys"},
            {"stranger things", "Stranger Things"},

        };
        for (String[] p : pairs) KNOWN.put(p[0], p[1]);
    }

    static String norm(String t) {
        if (t == null) return "";
        String n = java.text.Normalizer.normalize(
            t.toLowerCase(Locale.ROOT), java.text.Normalizer.Form.NFD)
            .replaceAll("[^a-z0-9 ]", " ");
        return n.replaceAll(" +", " ").trim();
    }

    static String knownTitle(String orig) {
        // "Journey's" vira "journey s" no norm; a chave e
        // "journeys": tenta tambem colando o possessivo.
        String base = norm(orig).replace(" s ", "s ")
            .replaceAll(" (dublado|legendado|dub|sub)$", "").trim();
        String k = KNOWN.get(base);
        if (k != null) return k;
        // Sem sufixo de temporada/arco: "Attack on Titan
        // Season 4", "... The Final Season", "... Parte 2",
        // "... Swordsmith Village Arc" casam com a obra.
        String t = base;
        for (int i = 0; i < 4; i++) {
            String stripped = t
                .replaceAll(" (the )?(final )?season( \\d+)?$", "")
                .replaceAll(" temporada( \\d+)?$", "")
                .replaceAll(" (part|parte|cour)( \\d+)?$", "")
                .replaceAll(" \\d+(st|nd|rd|th) season$", "")
                .trim();
            if (stripped.equals(t)) break;
            t = stripped;
            k = KNOWN.get(t);
            if (k != null) return k;
        }
        if (t.endsWith(" arc")) {
            String[] words = t.split(" ");
            for (int drop = 2; drop <= 5 && drop < words.length;
                    drop++) {
                StringBuilder b = new StringBuilder();
                for (int i = 0; i < words.length - drop; i++) {
                    if (b.length() > 0) b.append(' ');
                    b.append(words[i]);
                }
                k = KNOWN.get(b.toString());
                if (k != null) return k;
            }
        }
        return "";
    }

    // Anime conhecido pelo nome (lista fechada ANIME_KNOWN,
    // nunca o mapa KNOWN de titulos PT em geral).
    static boolean knownAnime(String orig) {
        String base = norm(orig).replace(" s ", "s ")
            .replaceAll(" (dublado|legendado|dub|sub)$", "").trim();
        if (ANIME_KNOWN.contains(base)) return true;
        String t = base;
        for (int i = 0; i < 4; i++) {
            String stripped = t
                .replaceAll(" (the )?(final )?season( \\d+)?$", "")
                .replaceAll(" temporada( \\d+)?$", "")
                .replaceAll(" (part|parte|cour)( \\d+)?$", "")
                .replaceAll(" \\d+(st|nd|rd|th) season$", "")
                .trim();
            if (stripped.equals(t)) break;
            t = stripped;
            if (ANIME_KNOWN.contains(t)) return true;
        }
        // Franquia conhecida com sufixo de arco/filme:
        // prefixo exato de obra da lista + resto.
        for (String k : ANIME_KNOWN)
            if (k.length() >= 6 && base.startsWith(k + " "))
                return true;
        return false;
    }

    // Anime ESTRITO (26/12): Animacao sozinha NAO basta
    // (Jovens Titas/Invencivel sao ocidentais) e nome no mapa
    // de titulos PT tambem nao (Dexter/Breaking Bad/Vingadores
    // vazavam pra aba Animes). Entra quem tem: fonte exclusiva
    // de anime (AnimesFHD/Kitsu/MAL/AniList), tag explicita
    // "anime" da fonte, OU genero Animacao + origem asiatica
    // marcada (japones/coreano/chines), OU nome na lista
    // fechada de animes, OU escrita CJK no titulo original
    // com genero Animacao.
    static boolean isStrongAnime(MainActivity.Item it) {
        if (it == null) return false;
        String g = norm(it.extra), sub = norm(it.sub);
        String id = nz(it.id).toLowerCase(Locale.ROOT);
        if (id.startsWith("afhd:") || id.startsWith("anilist:")
            || id.startsWith("kitsu:") || id.startsWith("mal:")
            || id.startsWith("nikaanime")
            || id.startsWith("goyabu:")
            || id.startsWith("betteranime:")) return true;
        String orig = nz(it.origTitle).isEmpty()
            ? nz(it.title) : it.origTitle;
        if (knownAnime(orig) || knownAnime(it.title)) return true;
        boolean anim = g.contains("animation")
            || g.contains("animacao");
        if (!anim) return false;
        if (g.contains("anime") || sub.contains("anime"))
            return true;
        String all = g + " " + sub;
        if (all.contains("japan") || all.contains("japones")
            || all.contains("korean") || all.contains("corean")
            || all.contains("chinese") || all.contains("chines"))
            return true;
        return orig.matches(".*[\\u3040-\\u30ff\\u3400-\\u9fff].*");
    }
    static boolean isAnime(MainActivity.Item it) {
        return isStrongAnime(it);
    }

    // Nome de obra nao se traduz automaticamente (21/12):
    // titulo oficial PT-BR do TMDB ou o original, igual
    // Netflix. A funcao de traducao literal de titulo que
    // existia pro detalhe de anime foi removida de proposito.
    // Nomes de episodio em lote (uma chamada): so aceita se a
    // quantidade de linhas voltar igual, senao mantem original.
    // Nome curto ja em portugues (episodio/titulo): acento ou
    // palavras portuguesas bastam pra nao mandar traduzir.
    static boolean looksPortugueseName(String t) {
        if (t == null || t.trim().isEmpty()) return false;
        if (looksPortuguese(t)) return true;
        String x = " " + norm(t) + " ";
        String[] pt = {" de ", " do ", " da ", " dos ", " das ",
            " em ", " no ", " na ", " nos ", " nas ", " um ",
            " uma ", " que ", " para ", " com ", " sem ", " ao ",
            " os ", " as ", " meu ", " minha ", " seu ", " sua ",
            " volta ", " retorno ", " comeco ", " fim ", " noite ",
            " amor ", " coracao ", " segredo ", " verdade ",
            " mundo ", " cidade ", " escola ", " amizade ",
            " grande ", " pequeno ", " ultima ", " primeiro ",
            " batalha ", " poder ", " destino ", " sonho "};
        int hits = 0;
        for (String w : pt) if (x.contains(w)) hits++;
        boolean accent = t.matches(".*[áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ].*");
        return hits >= 2 || (accent && hits >= 1);
    }
    // Nome generico do catalogo ("Episode 3", "Chapter 2"):
    // nao e titulo de verdade, a tela mostra "Episodio N".
    static boolean isGenericEpisodeName(String t) {
        if (t == null) return true;
        // Tira o acento antes do norm, senao "Episodio" com
        // acento vira duas palavras e nao casa.
        String x = norm(java.text.Normalizer.normalize(t,
            java.text.Normalizer.Form.NFD).replaceAll("\\p{M}+", ""));
        return x.isEmpty() || x.matches(
            "(episode|episodio|chapter|capitulo|part|parte) [0-9]+")
            || x.matches("[0-9]+");
    }
    // Precisa traduzir? Vazio/generico e o que ja esta em
    // portugues ficam como estao (nome proprio nao se mexe).
    static boolean episodeNameNeedsPt(String t) {
        return t != null && !t.trim().isEmpty()
            && !isGenericEpisodeName(t) && !looksPortugueseName(t);
    }
    // Motivo real da ultima falha de traducao (classe/mensagem
    // sem URL), pro log de diagnostico de quem chama. Sem isso
    // a falha era muda: titulo ficava em ingles e ninguem via
    // se era HTTP, cota ou timeout (teste real 21/12).
    static volatile String lastTranslateError = "";
    static String translateErr(Exception e) {
        String m = e == null ? "" : String.valueOf(e.getMessage());
        m = m.replaceAll("https?://\\S+", "[url]");
        return (e == null ? "?" : e.getClass().getSimpleName())
            + (m.isEmpty() || m.equals("null") ? "" : ": " + m);
    }
    // Traduz nomes curtos em lote (uma chamada por lote de ate
    // ~3000 chars). Devolve lista do mesmo tamanho, com ""
    // onde falhou (quem chama mantem o original). Lote que
    // falha ou volta com linhas trocadas cai pro Google nome
    // a nome e depois pro MyMemory, sem derrubar os outros
    // lotes. Linha que volta igual ao original nao conta
    // como traducao. Roda fora da UI: quem chama garante a
    // thread de fundo.
    static java.util.List<String> translateNames(Host h,
            java.util.List<String> names) {
        java.util.List<String> out = new java.util.ArrayList<>();
        if (names == null) return out;
        for (int i = 0; i < names.size(); i++) out.add("");
        int at = 0;
        while (at < names.size()) {
            StringBuilder batch = new StringBuilder();
            int end = at;
            while (end < names.size()
                    && batch.length() + names.get(end).length() + 1
                        <= 3000) {
                if (batch.length() > 0) batch.append("\n");
                batch.append(names.get(end).replace("\n", " "));
                end++;
            }
            if (end == at) end = at + 1; // nome gigante sozinho
            String done = translateChunkGoogle(h, batch.toString());
            String[] lines = done.isEmpty()
                ? new String[0] : done.split("\n");
            if (lines.length == end - at) {
                for (int j = at; j < end; j++) {
                    String t = lines[j - at].trim();
                    if (!t.isEmpty() && !norm(t).equals(
                            norm(names.get(j))))
                        out.set(j, t);
                }
            }
            for (int j = at; j < end; j++) {
                if (!out.get(j).isEmpty()) continue;
                String t = translateChunkGoogle(h, names.get(j));
                if (t.isEmpty() || norm(t).equals(norm(names.get(j))))
                    t = translateChunkMyMemory(h, names.get(j));
                if (!t.isEmpty() && !norm(t).equals(
                        norm(names.get(j))))
                    out.set(j, t.trim());
            }
            at = end;
        }
        return out;
    }
    static void translateEpisodeNames(Host h, Info info) {
        if (info == null || info.videos == null) return;
        java.util.List<Integer> idx = new java.util.ArrayList<>();
        java.util.List<String> names = new java.util.ArrayList<>();
        for (int i = 0; i < info.videos.length() && idx.size() < 240;
                i++) {
            JSONObject v = info.videos.optJSONObject(i);
            if (v == null) continue;
            String name = v.optString("name").trim();
            if (!episodeNameNeedsPt(name)) continue;
            idx.add(i);
            names.add(name);
        }
        java.util.List<String> done = translateNames(h, names);
        try {
            for (int j = 0; j < idx.size(); j++) {
                String t = done.get(j).trim();
                if (!t.isEmpty())
                    info.videos.optJSONObject(idx.get(j))
                        .put("name", t);
            }
        } catch (Exception ignored) {}
    }

    // Heuristica simples e conservadora: portugues de verdade tem
    // palavras-funcao/acento; ingles tem the/and/of... Titulo curto
    // nao entra aqui (so sinopse).
    static boolean looksPortuguese(String t) {
        if (t == null) return false;
        String x = " " + norm(t) + " ";
        if (x.trim().length() < 25) return false;
        String[] pt = {" de ", " da ", " do ", " das ", " dos ", " em ",
            " uma ", " um ", " que ", " para ", " com ", " sua ", " seu ",
            " ao ", " aos ", " na ", " no ", " nas ", " nos ", " por ",
            " pelo ", " pela ", " quando ", " depois ", " sobre "};
        String[] en = {" the ", " and ", " of ", " to ", " in ", " a ",
            " his ", " her ", " with ", " when ", " after ", " from ",
            " who ", " their ", " he ", " she ", " they ", " is ", " are "};
        int p = 0, e = 0;
        for (String w : pt) if (x.contains(w)) p++;
        for (String w : en) if (x.contains(w)) e++;
        boolean accent = t.matches(".*[áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ].*");
        return p >= 3 && p >= e || accent && p >= 2 && p > e;
    }

    // Entidades HTML que as fontes mandam dentro de nome/
    // titulo/sinopse (ex.: "Emma D&apos;Arcy" do meta TMDB).
    // O Html.fromHtml do Android nao conhece &apos; (so
    // existe em XML), entao ela vazava pra tela. Decodifica
    // numa passada so: "&amp;apos;" vira "&apos;" literal,
    // nunca apostrofo (sem dupla decodificacao). Entidade
    // desconhecida fica como veio.
    static final Map<String, String> ENTITIES = new HashMap<>();
    static {
        String[][] e = {
            {"apos", "'"}, {"quot", "\""}, {"amp", "&"},
            {"lt", "<"}, {"gt", ">"}, {"nbsp", " "},
            {"ndash", "\u2013"}, {"mdash", "\u2014"},
            {"hellip", "\u2026"}, {"lsquo", "\u2018"},
            {"rsquo", "\u2019"}, {"ldquo", "\u201c"},
            {"rdquo", "\u201d"}, {"laquo", "\u00ab"},
            {"raquo", "\u00bb"}, {"middot", "\u00b7"},
            {"copy", "\u00a9"}, {"reg", "\u00ae"},
            {"trade", "\u2122"}, {"deg", "\u00b0"},
            {"eacute", "\u00e9"}, {"egrave", "\u00e8"},
            {"agrave", "\u00e0"}, {"aacute", "\u00e1"},
            {"acirc", "\u00e2"}, {"atilde", "\u00e3"},
            {"ccedil", "\u00e7"}, {"ecirc", "\u00ea"},
            {"iacute", "\u00ed"}, {"oacute", "\u00f3"},
            {"ocirc", "\u00f4"}, {"otilde", "\u00f5"},
            {"uacute", "\u00fa"}, {"uuml", "\u00fc"},
            {"ntilde", "\u00f1"}, {"szlig", "\u00df"},
        };
        for (String[] x : e) ENTITIES.put(x[0], x[1]);
    }
    static String decodeEntities(String t) {
        if (t == null) return "";
        if (t.indexOf('&') < 0) return t;
        java.util.regex.Matcher m = java.util.regex.Pattern
            .compile("&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]+);")
            .matcher(t);
        StringBuffer b = new StringBuffer();
        while (m.find()) {
            String body = m.group(1), rep = null;
            if (body.startsWith("#x") || body.startsWith("#X")) {
                try {
                    int cp = Integer.parseInt(body.substring(2), 16);
                    if (cp > 0 && cp <= 0x10FFFF)
                        rep = new String(Character.toChars(cp));
                } catch (Exception ignored) {}
            } else if (body.startsWith("#")) {
                try {
                    int cp = Integer.parseInt(body.substring(1));
                    if (cp > 0 && cp <= 0x10FFFF)
                        rep = new String(Character.toChars(cp));
                } catch (Exception ignored) {}
            } else {
                rep = ENTITIES.get(body.toLowerCase(Locale.ROOT));
            }
            m.appendReplacement(b, java.util.regex.Matcher
                .quoteReplacement(rep == null ? m.group() : rep));
        }
        m.appendTail(b);
        return b.toString();
    }

    static String stripHtml(Host h, String t) {
        if (t == null) return "";
        return decodeEntities(h.clean(t.replaceAll("<[^>]+>", " ")))
            .replaceAll(" +", " ").trim();
    }

    // Sinopse gerada em PT com dados reais do titulo. Ultimo
    // recurso: melhor que ingles ou "sem sinopse", sem inventar
    // enredo que nao veio de fonte nenhuma.
    static String fallbackSyn(Host h, MainActivity.Item it) {
        boolean series = nz(it.kind2).contains("series");
        String year = "";
        java.util.regex.Matcher ym = java.util.regex.Pattern
            .compile("(19|20)\\d\\d").matcher(nz(it.sub));
        if (ym.find()) year = ym.group();
        String genres = "";
        if (!nz(it.extra).isEmpty()) {
            StringBuilder b = new StringBuilder();
            for (String g : it.extra.split(",")) {
                String x = h.genrePt(g.trim());
                if (x.isEmpty() || b.toString().contains(x)) continue;
                if (b.length() > 0) b.append(", ");
                b.append(x);
                if (b.toString().split(",").length >= 3) break;
            }
            genres = b.toString();
        }
        StringBuilder s = new StringBuilder();
        s.append(series ? "Série" : "Filme");
        if (!genres.isEmpty()) s.append(" de ").append(genres);
        if (!year.isEmpty()) s.append(", de ").append(year);
        s.append(". ");
        if (series)
            s.append("Uma história pra acompanhar episódio a episódio, "
                + "com personagens e reviravoltas que prendem do "
                + "começo ao fim de cada temporada. ");
        else
            s.append("Uma história completa pra assistir de uma vez, "
                + "daquelas que prendem a atenção até o fim. ");
        if (it.rating > 0)
            s.append("Nota ").append(String.format(Locale.US, "%.1f",
                it.rating).replace('.', ',')).append(" no catálogo. ");
        s.append("Disponível dublado e legendado no Droppi Cine.");
        return s.toString();
    }

    static String nz(String v) { return v == null ? "" : v; }

    static String typeOf(MainActivity.Item it) {
        return nz(it.kind2).contains("series") ? "series" : "movie";
    }

    static String tmdbBase(Host h, String host) {
        String cfg = "{\"language\":\"pt-BR\",\"provideImdbId\":true}";
        return host + "/" + h.enc(cfg);
    }

    static final String[] TMDB_HOSTS = {
        "https://94c8cb9f702d-tmdb-addon.baby-beamup.club",
        "https://tmdb.elfhosted.com"
    };

    // cast/director do meta Stremio: array de nomes (string)
    // ou de objetos {name}. Dedupe mantendo a ordem do
    // catalogo (protagonistas primeiro) e corta no teto.
    // Nome sempre decodificado (D&apos;Arcy -> D'Arcy).
    static String peopleLine(JSONArray arr, int cap) {
        return peopleWithPhotos(arr, cap)[0];
    }
    // Elenco com foto quando o objeto do meta traz: campos
    // conhecidos (photo/profile_path/image/avatar/headshot),
    // URL completa ou caminho TMDB ("/abc.jpg" vira
    // image.tmdb.org/t/p/w342). Devolve {nomes ", ", fotos
    // "|" alinhadas por posicao}; sem foto o slot fica "".
    // O meta atual (TMDB addon/Cinemeta) so manda nome: ai a
    // foto vem de fetchCastPhotos, nao daqui.
    static String[] peopleWithPhotos(JSONArray arr, int cap) {
        StringBuilder names = new StringBuilder();
        StringBuilder photos = new StringBuilder();
        if (arr != null) {
            java.util.Set<String> seen = new java.util.HashSet<>();
            for (int i = 0; i < arr.length()
                    && seen.size() < cap; i++) {
                String name = arr.optString(i).trim();
                String photo = "";
                if (name.isEmpty() || name.startsWith("{")) {
                    JSONObject o = arr.optJSONObject(i);
                    name = o == null ? ""
                        : o.optString("name").trim();
                    if (o != null) photo = castPhotoOf(o);
                }
                name = decodeEntities(name).trim();
                if (name.isEmpty() || !seen.add(norm(name)))
                    continue;
                if (names.length() > 0) {
                    names.append(", ");
                    photos.append("|");
                }
                names.append(name);
                photos.append(photo);
            }
        }
        return new String[]{names.toString(), photos.toString()};
    }
    static String castPhotoOf(JSONObject o) {
        for (String f : new String[]{"photo", "profile_path",
                "profilePath", "image", "avatar", "headshot"}) {
            String v = o.optString(f).trim();
            String url = castPhotoUrl(v);
            if (!url.isEmpty()) return url;
        }
        return "";
    }
    // Normaliza foto de pessoa: caminho TMDB ganha host e
    // tamanho de card (w342); URL completa so https (http
    // publico sobe pra https); resto e descartado.
    static String castPhotoUrl(String v) {
        if (v == null) return "";
        String u = v.trim();
        if (u.startsWith("/") && u.length() > 1
                && !u.contains(" ") && !u.contains("|"))
            return "https://image.tmdb.org/t/p/w342" + u;
        if (u.startsWith("http://"))
            u = "https://" + u.substring(7);
        if (!u.startsWith("https://") || u.contains(" ")
                || u.contains("|")) return "";
        return u;
    }
    // Foto ja conhecida em alguma posicao? ("|" sozinho nao
    // conta: e slot vazio de todo mundo.)
    static boolean hasCastPhoto(String photos) {
        return photos != null
            && !photos.replace("|", "").trim().isEmpty();
    }

    static Info fromMeta(Host h, JSONObject meta, MainActivity.Item it) {
        if (meta == null) return null;
        Info info = new Info();
        info.title = stripHtml(h, meta.optString("name"));
        String syn = stripHtml(h, meta.optString("description",
            meta.optString("overview")));
        if (looksPortuguese(syn)) { info.syn = syn; info.complete = true; }
        JSONArray gs = meta.optJSONArray("genres");
        if (gs == null) gs = meta.optJSONArray("genre");
        if (gs != null) {
            StringBuilder b = new StringBuilder();
            for (int i = 0; i < gs.length(); i++) {
                String g = decodeEntities(gs.optString(i)).trim();
                if (g.isEmpty()) continue;
                if (b.length() > 0) b.append(", ");
                b.append(g);
            }
            info.genres = b.toString();
        }
        info.imdbId = meta.optString("imdb_id", meta.optString("imdbId"));
        if (!info.imdbId.startsWith("tt")) {
            String id = meta.optString("id");
            if (id.startsWith("tt")) info.imdbId = id;
            else info.imdbId = "";
        }
        info.videos = meta.optJSONArray("videos");
        if (info.videos != null) {
            // Nome/sinopse de episodio tambem vem com
            // entidade as vezes; decodifica no parse.
            for (int i = 0; i < info.videos.length(); i++) {
                JSONObject v = info.videos.optJSONObject(i);
                if (v == null) continue;
                try {
                    if (v.has("name")) v.put("name",
                        decodeEntities(v.optString("name")));
                    if (v.has("overview")) v.put("overview",
                        decodeEntities(v.optString("overview")));
                    if (v.has("description")) v.put("description",
                        decodeEntities(v.optString("description")));
                } catch (Exception ignored) {}
            }
        }
        String[] castArr = peopleWithPhotos(
            meta.optJSONArray("cast"), 10);
        info.cast = castArr[0];
        info.castPhotos = castArr[1];
        JSONArray dirs = meta.optJSONArray("director");
        if (dirs == null) dirs = meta.optJSONArray("directors");
        info.directors = peopleLine(dirs, 4);
        if (!info.cast.isEmpty() || !info.directors.isEmpty())
            info.castChecked = true;
        // Titulo igual ao original: ou nao ha titulo oficial
        // PT-BR cadastrado (TMDB devolve o original, mesmo com
        // sinopse PT) ou a config foi ignorada. Nos dois casos
        // esse nome nao pode sobrescrever um titulo PT ja
        // conhecido; marca confirmado-sem-versao-PT e limpa,
        // pra merge/cache negativo tratarem certo. Titulo
        // oficial curto/sem acento (ex. "Round 6", "Wandinha")
        // difere do original e passa direto, sem heuristica
        // de portugues barrando.
        if (!info.title.isEmpty() && !nz(it.origTitle).isEmpty()
                && norm(info.title).equals(norm(it.origTitle))) {
            info.titleSameOriginal = true;
            info.title = "";
        }
        return info;
    }

    static Info tmdbMeta(Host h, MainActivity.Item it, String id) {
        if (id == null || id.isEmpty()) return null;
        for (String host : TMDB_HOSTS) {
            try {
                String url = tmdbBase(h, host) + "/meta/" + typeOf(it)
                    + "/" + h.enc(id) + ".json";
                JSONObject o = new JSONObject(h.httpGet(url));
                Info info = fromMeta(h, o.optJSONObject("meta"), it);
                if (info != null && (!info.title.isEmpty()
                        || !info.syn.isEmpty()
                        || !info.cast.isEmpty()
                        || info.titleSameOriginal)) return info;
            } catch (Exception ignored) {}
        }
        return null;
    }

    static int yearOf(MainActivity.Item it) {
        java.util.regex.Matcher m = java.util.regex.Pattern
            .compile("(19|20)\\d\\d").matcher(nz(it.sub));
        return m.find() ? Integer.parseInt(m.group()) : 0;
    }

    // Busca no TMDB pt-BR pelo titulo original (Pluto/Archive/
    // addon sem ID do IMDb) e casa por ano + titulo.
    static Info tmdbSearch(Host h, MainActivity.Item it) {
        String want = nz(it.origTitle).isEmpty() ? it.title : it.origTitle;
        if (want == null || want.trim().isEmpty()) return null;
        for (String host : TMDB_HOSTS) {
            try {
                String url = tmdbBase(h, host) + "/catalog/" + typeOf(it)
                    + "/tmdb.search/search=" + h.enc(want.trim()) + ".json";
                JSONObject o = new JSONObject(h.httpGet(url));
                JSONArray metas = o.optJSONArray("metas");
                if (metas == null) continue;
                JSONObject best = null; int bestScore = -1;
                int wantYear = yearOf(it);
                for (int i = 0; i < metas.length(); i++) {
                    JSONObject m = metas.optJSONObject(i);
                    if (m == null) continue;
                    int sc = 0;
                    String name = m.optString("name");
                    if (norm(name).equals(norm(want))
                            || norm(name).equals(norm(knownTitle(want))))
                        sc += 50;
                    else if (norm(name).contains(norm(want))
                            || norm(want).contains(norm(name))) sc += 20;
                    String rel = m.optString("releaseInfo",
                        m.optString("year"));
                    java.util.regex.Matcher ym = java.util.regex.Pattern
                        .compile("(19|20)\\d\\d").matcher(rel);
                    if (wantYear > 0 && ym.find()) {
                        int y = Integer.parseInt(ym.group());
                        if (y == wantYear) sc += 40;
                        else if (Math.abs(y - wantYear) == 1) sc += 10;
                        else sc -= 30;
                    }
                    if (looksPortuguese(m.optString("description"))) {
                        sc += 5;
                        if (!norm(name).equals(norm(want))
                                && !name.trim().isEmpty())
                            sc += 15;
                    }
                    if (sc > bestScore) { bestScore = sc; best = m; }
                }
                if (best == null || bestScore < 20) continue;
                Info info = fromMeta(h, best, it);
                String bid = best.optString("imdb_id",
                    best.optString("id"));
                if (bid != null && !bid.isEmpty()
                        && (info == null || info.syn.isEmpty()
                            || info.videos == null)) {
                    Info full = tmdbMeta(h, it, bid);
                    if (full != null) {
                        if (info != null && full.title.isEmpty())
                            full.title = info.title;
                        if (info != null && full.syn.isEmpty())
                            full.syn = info.syn;
                        // Elenco do meta do catalogo nao se
                        // perde se o meta completo nao trouxer.
                        return merge(full, info);
                    }
                }
                if (info != null && (!info.title.isEmpty()
                        || !info.syn.isEmpty()
                        || info.titleSameOriginal)) return info;
            } catch (Exception ignored) {}
        }
        return null;
    }

    static Info wikidata(Host h, MainActivity.Item it) {
        String id = nz(it.id);
        if (!id.startsWith("tt")) return null;
        try {
            String q = "SELECT ?item ?labelBr ?label ?desc ?article WHERE { "
                + "VALUES ?imdb { \"" + id + "\" } "
                + "?item wdt:P345 ?imdb. "
                + "OPTIONAL { ?item rdfs:label ?labelBr. "
                + "FILTER(LANG(?labelBr) = \"pt-br\") } "
                + "OPTIONAL { ?item rdfs:label ?label. "
                + "FILTER(LANG(?label) = \"pt\") } "
                + "OPTIONAL { ?item schema:description ?desc. "
                + "FILTER(LANG(?desc) = \"pt\") } "
                + "OPTIONAL { ?article schema:about ?item; "
                + "schema:isPartOf <https://pt.wikipedia.org/>. } } LIMIT 1";
            String url = "https://query.wikidata.org/sparql?format=json&query="
                + h.enc(q);
            JSONObject o = new JSONObject(h.httpGet(url));
            JSONArray rows = o.getJSONObject("results")
                .optJSONArray("bindings");
            if (rows == null || rows.length() == 0) return null;
            JSONObject r = rows.optJSONObject(0);
            if (r == null) return null;
            Info info = new Info();
            // pt-BR primeiro; rotulo "pt" generico so como
            // reserva (pode ser pt-PT, nunca ganha do pt-BR).
            JSONObject label = r.optJSONObject("labelBr");
            if (label == null) label = r.optJSONObject("label");
            if (label != null) info.title =
                decodeEntities(label.optString("value"));
            if (!info.title.isEmpty()
                    && norm(info.title).equals(norm(it.origTitle))) {
                info.titleSameOriginal = true;
                info.title = "";
            }
            JSONObject article = r.optJSONObject("article");
            if (article != null) {
                String aurl = article.optString("value");
                String page = aurl.substring(aurl.lastIndexOf('/') + 1);
                try {
                    JSONObject s = new JSONObject(h.httpGet(
                        "https://pt.wikipedia.org/api/rest_v1/page/summary/"
                            + page));
                    String extract = stripHtml(h, s.optString("extract"));
                    if (extract.length() >= 80
                            && looksPortuguese(extract)) {
                        // Resumo enciclopedico: corta em ~600 chars
                        // numa frase inteira.
                        if (extract.length() > 620) {
                            int cut = extract.lastIndexOf(". ", 620);
                            extract = cut > 200
                                ? extract.substring(0, cut + 1)
                                : extract.substring(0, 620) + "…";
                        }
                        info.syn = extract;
                        info.complete = true;
                    }
                    String wt = decodeEntities(s.optString("title"));
                    if (info.title.isEmpty() && !wt.isEmpty()
                            && !wt.contains("(")) info.title = wt;
                } catch (Exception ignored) {}
            }
            if (info.syn.isEmpty()) {
                JSONObject desc = r.optJSONObject("desc");
                if (desc != null) {
                    String d = decodeEntities(desc.optString("value"));
                    if (d.length() >= 30 && looksPortuguese(d)) {
                        info.syn = Character.toUpperCase(d.charAt(0))
                            + d.substring(1) + ".";
                        info.complete = true;
                    }
                }
            }
            return info.title.isEmpty() && info.syn.isEmpty() ? null : info;
        } catch (Exception e) { return null; }
    }

    static String englishSynopsis(Host h, MainActivity.Item it) {
        if (!nz(it.origSyn).isEmpty()) return it.origSyn;
        String id = nz(it.id);
        if (id.startsWith("tt")) {
            try {
                JSONObject o = new JSONObject(h.httpGet(
                    "https://v3-cinemeta.strem.io/meta/" + typeOf(it)
                        + "/" + id + ".json"));
                JSONObject meta = o.optJSONObject("meta");
                if (meta != null) {
                    String d = stripHtml(h, meta.optString("description"));
                    if (!d.isEmpty()) return d;
                }
            } catch (Exception ignored) {}
            if (typeOf(it).equals("series")) {
                try {
                    JSONObject o = new JSONObject(h.httpGet(
                        "https://api.tvmaze.com/lookup/shows?imdb=" + id));
                    String d = stripHtml(h, o.optString("summary"));
                    if (!d.isEmpty()) return d;
                } catch (Exception ignored) {}
            }
        }
        return "";
    }

    // ---------- foto do elenco (so detalhe do celular) ----------
    // O meta Stremio (TMDB addon/Cinemeta) entrega elenco so
    // com nome, sem profile_path: por isso o card caia na
    // inicial. Foto real, sem chave embutida, das fontes que
    // o app ja usa: serie no TVmaze (lookup por IMDb ->
    // /shows/{id}/cast, person.image) e filme/serie no
    // Wikidata (P161 elenco + P18 foto, pelo IMDb). Casa
    // pelo nome normalizado com o elenco ja exibido: nunca
    // troca a lista de nomes nem inventa pessoa. Sem foto
    // na fonte o slot fica "" e a inicial e o fallback.
    // Retorna fotos "|" alinhadas com it.cast, ou null se
    // nenhuma fonte respondeu (rede fora: nao gravar
    // negativo). Roda fora da UI.
    static String fetchCastPhotos(Host h, MainActivity.Item it) {
        if (it == null || nz(it.cast).isEmpty()) return null;
        String[] names = it.cast.split(",");
        String[] photos = new String[names.length];
        java.util.Arrays.fill(photos, "");
        // Foto que ja veio no meta fica; busca so completa.
        String[] have = nz(it.castPhotos).split("\\|", -1);
        for (int i = 0; i < names.length && i < have.length; i++)
            photos[i] = castPhotoUrl(have[i]);
        boolean missing = false;
        for (String ph : photos) if (ph.isEmpty()) missing = true;
        if (!missing) return joinPhotos(photos);
        String imdb = nz(it.imdbId).startsWith("tt") ? it.imdbId
            : nz(it.id).startsWith("tt") ? it.id : "";
        if (imdb.isEmpty()) return null;
        boolean responded = false;
        if (typeOf(it).equals("series")) {
            Map<String, String> tv = tvmazeCastPhotos(h, imdb);
            if (tv != null) {
                responded = true;
                alignCastPhotos(names, photos, tv);
            }
        }
        missing = false;
        for (String ph : photos) if (ph.isEmpty()) missing = true;
        if (missing) {
            Map<String, String> wd = wikidataCastPhotos(h, imdb);
            if (wd != null) {
                responded = true;
                alignCastPhotos(names, photos, wd);
            }
        }
        return responded ? joinPhotos(photos) : null;
    }
    static String joinPhotos(String[] photos) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < photos.length; i++) {
            if (i > 0) b.append("|");
            b.append(nz(photos[i]));
        }
        return b.toString();
    }
    static void alignCastPhotos(String[] names, String[] photos,
            Map<String, String> byNormName) {
        for (int i = 0; i < names.length; i++) {
            if (!photos[i].isEmpty()) continue;
            String url = byNormName.get(
                norm(decodeEntities(names[i])));
            if (url != null && !url.isEmpty()) photos[i] = url;
        }
    }
    // TVmaze: nome normalizado -> foto da pessoa (medium,
    // retrato 210x295, tamanho do card). null = nao respondeu
    // (404 de lookup conta como resposta sem elenco: mapa
    // vazio, pra nao refazer a busca toda abertura).
    static Map<String, String> tvmazeCastPhotos(Host h,
            String imdb) {
        try {
            JSONObject show = new JSONObject(h.httpGet(
                "https://api.tvmaze.com/lookup/shows?imdb=" + imdb));
            int id = show.optInt("id");
            if (id <= 0) return new HashMap<>();
            JSONArray cast = new JSONArray(h.httpGet(
                "https://api.tvmaze.com/shows/" + id + "/cast"));
            Map<String, String> out = new HashMap<>();
            // Guest cast completa quem o elenco principal
            // nao traz (participacoes com foto).
            try {
                JSONArray guest = new JSONArray(h.httpGet(
                    "https://api.tvmaze.com/shows/" + id
                    + "/guestcast"));
                for (int i = 0; i < guest.length(); i++)
                    cast.put(guest.optJSONObject(i));
            } catch (Exception ignored) {}
            for (int i = 0; i < cast.length(); i++) {
                JSONObject c = cast.optJSONObject(i);
                JSONObject person = c == null ? null
                    : c.optJSONObject("person");
                if (person == null) continue;
                JSONObject img = person.optJSONObject("image");
                String url = img == null ? ""
                    : castPhotoUrl(img.optString("medium",
                        img.optString("original")));
                String key = norm(decodeEntities(
                    person.optString("name")));
                if (!key.isEmpty() && !url.isEmpty()
                        && !out.containsKey(key))
                    out.put(key, url);
            }
            return out;
        } catch (Exception e) {
            // httpGet lanca em 404 (serie fora do TVmaze):
            // trata como "respondeu sem foto" so se a falha
            // for HTTP; rede fora volta null e tenta depois.
            String m = String.valueOf(e.getMessage());
            if (m.contains("404")) return new HashMap<>();
            return null;
        }
    }
    // Wikidata: elenco (P161) com foto (P18) da obra pelo
    // IMDb (P345). Rotulo em ingles primeiro (casa com o
    // nome do meta), pt como reserva. A URL do Commons
    // ganha ?width=342 (miniatura, nao o arquivo cheio).
    static Map<String, String> wikidataCastPhotos(Host h,
            String imdb) {
        try {
            String q = "SELECT ?personLabel ?image WHERE { "
                + "?item wdt:P345 \"" + imdb + "\". "
                + "?item wdt:P161 ?person. "
                + "?person wdt:P18 ?image. "
                + "SERVICE wikibase:label { "
                + "bd:serviceParam wikibase:language "
                + "\"en,pt-br,pt\". } }";
            String url = "https://query.wikidata.org/sparql"
                + "?format=json&query=" + h.enc(q);
            JSONObject o = new JSONObject(h.httpGet(url));
            JSONArray rows = o.getJSONObject("results")
                .optJSONArray("bindings");
            Map<String, String> out = new HashMap<>();
            if (rows == null) return out;
            for (int i = 0; i < rows.length(); i++) {
                JSONObject r = rows.optJSONObject(i);
                if (r == null) continue;
                JSONObject label = r.optJSONObject("personLabel");
                JSONObject image = r.optJSONObject("image");
                if (label == null || image == null) continue;
                String img = image.optString("value").trim();
                if (img.startsWith("http://"))
                    img = "https://" + img.substring(7);
                if (img.contains("Special:FilePath")
                        && !img.contains("?"))
                    img = img + "?width=342";
                img = castPhotoUrl(img);
                String key = norm(decodeEntities(
                    label.optString("value")));
                if (!key.isEmpty() && !img.isEmpty()
                        && !out.containsKey(key))
                    out.put(key, img);
            }
            return out;
        } catch (Exception e) { return null; }
    }

    static String translateChunkGoogle(Host h, String text) {
        try {
            String url = "https://translate.googleapis.com/translate_a/single"
                + "?client=gtx&sl=auto&tl=pt-BR&dt=t&q=" + h.enc(text);
            JSONArray a = new JSONArray(h.httpGet(url));
            JSONArray parts = a.optJSONArray(0);
            if (parts == null) return "";
            StringBuilder b = new StringBuilder();
            for (int i = 0; i < parts.length(); i++) {
                JSONArray p = parts.optJSONArray(i);
                if (p != null) b.append(p.optString(0));
            }
            return decodeEntities(b.toString()).trim();
        } catch (Exception e) {
            lastTranslateError = "google " + translateErr(e);
            return "";
        }
    }

    static String translateChunkMyMemory(Host h, String text) {
        try {
            String src = text.matches(".*[\\u4e00-\\u9fff].*") ? "zh-CN"
                : text.matches(".*[\\uac00-\\ud7af].*") ? "ko"
                : text.matches(".*[\\u3040-\\u30ff].*") ? "ja" : "en";
            String url = "https://api.mymemory.translated.net/get?q="
                + h.enc(text) + "&langpair=" + h.enc(src + "|pt-BR");
            JSONObject o = new JSONObject(h.httpGet(url));
            JSONObject rd = o.optJSONObject("responseData");
            String t = rd == null ? "" : rd.optString("translatedText");
            String up = t.toUpperCase(Locale.ROOT);
            // Aviso de cota do MyMemory vem como se fosse a
            // traducao: nunca pode ir pra tela nem pro cache.
            if (up.contains("QUERY LENGTH LIMIT")
                    || up.contains("QUOTA")
                    || up.contains("MYMEMORY WARNING")
                    || up.contains("USED ALL AVAILABLE")
                    || up.contains("VISIT HTTPS")) {
                lastTranslateError = "mymemory cota esgotada";
                return "";
            }
            return decodeEntities(t).trim();
        } catch (Exception e) {
            lastTranslateError = "mymemory " + translateErr(e);
            return "";
        }
    }

    static String translate(Host h, String text) {
        if (text == null || text.trim().isEmpty()) return "";
        if (looksPortuguese(text)) return text.trim();
        // Pedaços por frase, teto seguro pros dois tradutores.
        java.util.List<String> chunks = new java.util.ArrayList<>();
        String rest = text.trim();
        while (rest.length() > 420) {
            int cut = rest.lastIndexOf(". ", 420);
            if (cut < 120) cut = rest.lastIndexOf(' ', 420);
            if (cut < 120) cut = 420;
            chunks.add(rest.substring(0, cut + 1).trim());
            rest = rest.substring(cut + 1).trim();
        }
        if (!rest.isEmpty()) chunks.add(rest);
        StringBuilder out = new StringBuilder();
        for (String c : chunks) {
            String t = translateChunkGoogle(h, c);
            if (t.isEmpty() || !looksPortuguese(t))
                t = translateChunkMyMemory(h, c);
            if (t.isEmpty()) return "";
            if (out.length() > 0) out.append(' ');
            out.append(t);
        }
        String done = out.toString().trim();
        return looksPortuguese(done) ? done : "";
    }

    /** Busca PT-BR completa. Roda fora da UI. */
    static Info fetch(Host h, MainActivity.Item it) {
        Info info = new Info();
        info.title = knownTitle(it.origTitle);
        if (looksPortuguese(it.origSyn)) {
            info.syn = it.origSyn.trim();
            info.complete = true;
        }
        String id = nz(it.id);
        Info tmdb = null;
        if (id.startsWith("tt") || id.startsWith("tmdb:"))
            tmdb = tmdbMeta(h, it, id);
        if (tmdb == null || (tmdb.syn.isEmpty() && !info.complete))
            tmdb = merge(tmdb, tmdbSearch(h, it), it.origTitle);
        info = merge(info, tmdb, it.origTitle);
        if (info.syn.isEmpty() || info.title.isEmpty())
            info = merge(info, wikidata(h, it), it.origTitle);
        if (info.syn.isEmpty()) {
            String en = englishSynopsis(h, it);
            String pt = translate(h, en);
            if (!pt.isEmpty()) { info.syn = pt; info.complete = true; }
        }
        if (info.title.isEmpty()) info.title = knownTitle(it.origTitle);
        info.anime = isStrongAnime(it);
        // Nome de obra NUNCA passa por tradutor automatico
        // (pedido 21/12, estilo Netflix): sem titulo oficial
        // PT-BR, fica o original. Episodio continua traduzindo.
        if (info.anime) translateEpisodeNames(h, info);
        info.titleOk = !knownTitle(it.origTitle).isEmpty()
            || info.titleSameOriginal
            || (!info.title.isEmpty()
                && !norm(info.title).equals(norm(it.origTitle)))
            || looksPortugueseName(info.title);
        if (info.syn.isEmpty()) info.syn = fallbackSyn(h, it);
        return info;
    }

    // Titulo que ganha: conhecido PT-BR > oficial diferente do
    // original > qualquer um. Nome igual ao original nunca
    // derruba titulo PT ja resolvido (bug do merge antigo:
    // primeiro nao-vazio ganhava, mesmo sendo o ingles).
    static String betterTitle(String a, String b, String orig) {
        String known = knownTitle(orig);
        if (!known.isEmpty()) return known;
        boolean aDiff = !nz(a).isEmpty()
            && !norm(a).equals(norm(orig));
        boolean bDiff = !nz(b).isEmpty()
            && !norm(b).equals(norm(orig));
        if (aDiff) return a;
        if (bDiff) return b;
        return nz(a).isEmpty() ? nz(b) : a;
    }
    static Info merge(Info a, Info b, String orig) {
        Info m = merge(a, b);
        if (m != null) {
            m.title = betterTitle(a == null ? "" : a.title,
                b == null ? "" : b.title, orig);
            m.titleSameOriginal = (a != null && a.titleSameOriginal)
                || (b != null && b.titleSameOriginal);
            if (!m.title.isEmpty()
                    && !norm(m.title).equals(norm(orig)))
                m.titleSameOriginal = false;
        }
        return m;
    }
    // Busca LEVE so do titulo oficial (cards/grades): uma
    // chamada ao TMDB pt-BR, sem sinopse, sem Wikidata, sem
    // tradutor. Antes cada card esperava a cadeia inteira do
    // fetch() na fila de 4 threads e o ingles ficava na tela.
    // Retorna null quando nao deu pra confirmar (rede fora):
    // quem chama nao grava cache negativo nesse caso.
    static Info fetchTitle(Host h, MainActivity.Item it) {
        Info info = new Info();
        info.title = knownTitle(it.origTitle);
        if (!info.title.isEmpty()) { info.titleOk = true; return info; }
        String id = nz(it.id);
        Info tmdb = null;
        if (id.startsWith("tt") || id.startsWith("tmdb:"))
            tmdb = tmdbMeta(h, it, id);
        if (tmdb == null) tmdb = tmdbSearch(h, it);
        if (tmdb == null) return null;
        info = merge(info, tmdb, it.origTitle);
        if (info.titleSameOriginal)
            info = merge(info, wikidata(h, it), it.origTitle);
        info.titleOk = !info.titleSameOriginal
            && !info.title.isEmpty()
            && !norm(info.title).equals(norm(it.origTitle));
        return info;
    }
    static Info merge(Info a, Info b) {
        if (b == null) return a;
        if (a == null) return b;
        if (a.title.isEmpty()) a.title = b.title;
        if (a.detailTitle.isEmpty()) a.detailTitle = b.detailTitle;
        if (a.syn.isEmpty() && !b.syn.isEmpty()) {
            a.syn = b.syn; a.complete = b.complete;
        }
        if (a.genres.isEmpty()) a.genres = b.genres;
        // Nome e foto alinhados por posicao: so troca o par
        // inteiro, ou completa foto de elenco identico.
        if (a.cast.isEmpty()) {
            a.cast = b.cast;
            a.castPhotos = b.castPhotos;
        } else if (!hasCastPhoto(a.castPhotos)
                && a.cast.equals(b.cast)
                && hasCastPhoto(b.castPhotos))
            a.castPhotos = b.castPhotos;
        if (a.directors.isEmpty()) a.directors = b.directors;
        a.castChecked = a.castChecked || b.castChecked;
        if (a.imdbId.isEmpty()) a.imdbId = b.imdbId;
        if (a.videos == null) a.videos = b.videos;
        a.anime = a.anime || b.anime;
        a.titleOk = a.titleOk || b.titleOk;
        return a;
    }
}
