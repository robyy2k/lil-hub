package com.lilgoat.jammifytv;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Catalogo de avatares de personagem (estilo Netflix/Disney+),
 * logica pura sem Android.
 *
 * A lista curada (personagem, titulo, tipo, ano, categoria)
 * fica aqui e a arte de cada entrada vem do manifest embutido
 * (AvatarManifestCore): uma URL image.tmdb.org especifica por
 * personagem -- foto do elenco do personagem ou arte do titulo
 * exato -- resolvida na geracao do manifest, nunca buscada no
 * aparelho. O picker so carrega imagem (prefetch de todas pro
 * cache em disco + loadImg), sem busca, sem inicial generica
 * esperando resolucao e sem "carregando" por celula. Nenhuma
 * imagem com copyright e embutida no app: so URLs remotas,
 * como as capas do Droppi Cine. No perfil sincroniza so
 * "tmdbimg:<url>|<rotulo>"; quem renderiza (celular, TV e PC)
 * aceita SOMENTE esse host/caminho (allowlist abaixo): valor
 * vindo de sync/backup com outro host volta pra inicial, nunca
 * vira URL arbitraria carregada no avatar.
 */
final class AvatarCatalogCore {
    private AvatarCatalogCore() {}

    static final String PREFIX = "tmdbimg:";
    /** Celulas montadas por leva (grade nao nasce com 192). */
    static final int CHUNK = 24;

    // {chave, rotulo} -- "todos" e filtro, nao categoria.
    static final String[][] CATEGORIES = {
        {"herois", "Heróis"},
        {"cinema", "Cinema"},
        {"series", "Séries"},
        {"animacao", "Animação e família"},
        {"anime", "Anime"},
        {"dorama", "Dorama"},
        {"terror", "Terror"},
    };

    // {categoria, id, personagem, titulo pt-BR (busca),
    //  titulo original (casamento), tipo, ano}
    // Id unico e estavel: e a chave do cache de URL resolvida
    // no aparelho. Ano = estreia do titulo buscado (serie:
    // primeira temporada), usado pra nao pegar remake xara.
    static final String[][] ENTRIES = {
        // ---- Heróis ----
        {"herois", "homem-aranha", "Homem-Aranha", "Homem-Aranha: Sem Volta Para Casa", "Spider-Man: No Way Home", "movie", "2021"},
        {"herois", "batman", "Batman", "Batman", "The Batman", "movie", "2022"},
        {"herois", "superman", "Superman", "Superman", "Superman", "movie", "2025"},
        {"herois", "mulher-maravilha", "Mulher-Maravilha", "Mulher-Maravilha", "Wonder Woman", "movie", "2017"},
        {"herois", "homem-de-ferro", "Homem de Ferro", "Homem de Ferro", "Iron Man", "movie", "2008"},
        {"herois", "capitao-america", "Capitão América", "Capitão América: O Primeiro Vingador", "Captain America: The First Avenger", "movie", "2011"},
        {"herois", "thor", "Thor", "Thor", "Thor", "movie", "2011"},
        {"herois", "hulk", "Hulk", "O Incrível Hulk", "The Incredible Hulk", "movie", "2008"},
        {"herois", "viuva-negra", "Viúva Negra", "Viúva Negra", "Black Widow", "movie", "2021"},
        {"herois", "pantera-negra", "Pantera Negra", "Pantera Negra", "Black Panther", "movie", "2018"},
        {"herois", "doutor-estranho", "Doutor Estranho", "Doutor Estranho", "Doctor Strange", "movie", "2016"},
        {"herois", "deadpool", "Deadpool", "Deadpool", "Deadpool", "movie", "2016"},
        {"herois", "wolverine", "Wolverine", "Logan", "Logan", "movie", "2017"},
        {"herois", "coringa", "Coringa", "Coringa", "Joker", "movie", "2019"},
        {"herois", "aquaman", "Aquaman", "Aquaman", "Aquaman", "movie", "2018"},
        {"herois", "flash", "Flash", "The Flash", "The Flash", "movie", "2023"},
        {"herois", "shazam", "Shazam", "Shazam!", "Shazam!", "movie", "2019"},
        {"herois", "homem-formiga", "Homem-Formiga", "Homem-Formiga", "Ant-Man", "movie", "2015"},
        {"herois", "capita-marvel", "Capitã Marvel", "Capitã Marvel", "Captain Marvel", "movie", "2019"},
        {"herois", "guardioes", "Guardiões da Galáxia", "Guardiões da Galáxia", "Guardians of the Galaxy", "movie", "2014"},
        {"herois", "loki", "Loki", "Loki", "Loki", "series", "2021"},
        {"herois", "wanda", "Wanda", "WandaVision", "WandaVision", "series", "2021"},
        {"herois", "venom", "Venom", "Venom", "Venom", "movie", "2018"},
        {"herois", "arlequina", "Arlequina", "Aves de Rapina", "Birds of Prey", "movie", "2020"},
        {"herois", "x-men", "X-Men", "X-Men: Dias de um Futuro Esquecido", "X-Men: Days of Future Past", "movie", "2014"},
        {"herois", "quarteto-fantastico", "Quarteto Fantástico", "Quarteto Fantástico: Primeiros Passos", "The Fantastic Four: First Steps", "movie", "2025"},
        {"herois", "miles-morales", "Miles Morales", "Homem-Aranha: Através do Aranhaverso", "Spider-Man: Across the Spider-Verse", "movie", "2023"},
        {"herois", "thanos", "Thanos", "Vingadores: Guerra Infinita", "Avengers: Infinity War", "movie", "2018"},
        {"herois", "demolidor", "Demolidor", "Demolidor", "Daredevil", "series", "2015"},
        {"herois", "justiceiro", "Justiceiro", "O Justiceiro", "The Punisher", "series", "2017"},
        // ---- Cinema ----
        {"cinema", "harry-potter", "Harry Potter", "Harry Potter e a Pedra Filosofal", "Harry Potter and the Philosopher's Stone", "movie", "2001"},
        {"cinema", "john-wick", "John Wick", "John Wick: De Volta ao Jogo", "John Wick", "movie", "2014"},
        {"cinema", "dominic-toretto", "Dominic Toretto", "Velozes e Furiosos 7", "Furious 7", "movie", "2015"},
        {"cinema", "ethan-hunt", "Ethan Hunt", "Missão: Impossível - Efeito Fallout", "Mission: Impossible - Fallout", "movie", "2018"},
        {"cinema", "james-bond", "James Bond", "007: Operação Skyfall", "Skyfall", "movie", "2012"},
        {"cinema", "jack-sparrow", "Jack Sparrow", "Piratas do Caribe: A Maldição do Pérola Negra", "Pirates of the Caribbean: The Curse of the Black Pearl", "movie", "2003"},
        {"cinema", "frodo", "Frodo", "O Senhor dos Anéis: A Sociedade do Anel", "The Lord of the Rings: The Fellowship of the Ring", "movie", "2001"},
        {"cinema", "bilbo", "Bilbo", "O Hobbit: Uma Jornada Inesperada", "The Hobbit: An Unexpected Journey", "movie", "2012"},
        {"cinema", "rey", "Rey", "Star Wars: O Despertar da Força", "Star Wars: The Force Awakens", "movie", "2015"},
        {"cinema", "darth-vader", "Darth Vader", "Rogue One: Uma História Star Wars", "Rogue One: A Star Wars Story", "movie", "2016"},
        {"cinema", "owen-jurassic", "Owen", "Jurassic World: O Mundo dos Dinossauros", "Jurassic World", "movie", "2015"},
        {"cinema", "neytiri", "Neytiri", "Avatar: O Caminho da Água", "Avatar: The Way of Water", "movie", "2022"},
        {"cinema", "paul-atreides", "Paul Atreides", "Duna: Parte Dois", "Dune: Part Two", "movie", "2024"},
        {"cinema", "neo", "Neo", "Matrix", "The Matrix", "movie", "1999"},
        {"cinema", "maximus", "Maximus", "Gladiador", "Gladiator", "movie", "2000"},
        {"cinema", "jack-e-rose", "Jack e Rose", "Titanic", "Titanic", "movie", "1997"},
        {"cinema", "barbie", "Barbie", "Barbie", "Barbie", "movie", "2023"},
        {"cinema", "oppenheimer", "Oppenheimer", "Oppenheimer", "Oppenheimer", "movie", "2023"},
        {"cinema", "maverick", "Maverick", "Top Gun: Maverick", "Top Gun: Maverick", "movie", "2022"},
        {"cinema", "indiana-jones", "Indiana Jones", "Indiana Jones e a Última Cruzada", "Indiana Jones and the Last Crusade", "movie", "1989"},
        {"cinema", "marty-mcfly", "Marty McFly", "De Volta para o Futuro", "Back to the Future", "movie", "1985"},
        {"cinema", "caca-fantasmas", "Caça-Fantasmas", "Os Caça-Fantasmas", "Ghostbusters", "movie", "1984"},
        {"cinema", "furiosa", "Furiosa", "Mad Max: Estrada da Fúria", "Mad Max: Fury Road", "movie", "2015"},
        {"cinema", "noa-macacos", "Noa", "Planeta dos Macacos: O Reinado", "Kingdom of the Planet of the Apes", "movie", "2024"},
        {"cinema", "godzilla", "Godzilla", "Godzilla Minus One", "Godzilla Minus One", "movie", "2023"},
        {"cinema", "king-kong", "King Kong", "Kong: A Ilha da Caveira", "Kong: Skull Island", "movie", "2017"},
        {"cinema", "optimus-prime", "Optimus Prime", "Transformers: O Despertar das Feras", "Transformers: Rise of the Beasts", "movie", "2023"},
        {"cinema", "katniss", "Katniss", "Jogos Vorazes", "The Hunger Games", "movie", "2012"},
        {"cinema", "bella-e-edward", "Bella e Edward", "Crepúsculo", "Twilight", "movie", "2008"},
        {"cinema", "detetive-pikachu", "Detetive Pikachu", "Pokémon: Detetive Pikachu", "Pokémon Detective Pikachu", "movie", "2019"},
        // ---- Séries ----
        {"series", "wandinha", "Wandinha", "Wandinha", "Wednesday", "series", "2022"},
        {"series", "onze", "Onze", "Stranger Things", "Stranger Things", "series", "2016"},
        {"series", "round-6", "Round 6", "Round 6", "Squid Game", "series", "2021"},
        {"series", "professor", "Professor", "La Casa de Papel", "Money Heist", "series", "2017"},
        {"series", "walter-white", "Walter White", "Breaking Bad", "Breaking Bad", "series", "2008"},
        {"series", "saul-goodman", "Saul Goodman", "Better Call Saul", "Better Call Saul", "series", "2015"},
        {"series", "rick-grimes", "Rick Grimes", "The Walking Dead", "The Walking Dead", "series", "2010"},
        {"series", "daenerys", "Daenerys", "Game of Thrones", "Game of Thrones", "series", "2011"},
        {"series", "rhaenyra", "Rhaenyra", "A Casa do Dragão", "House of the Dragon", "series", "2022"},
        {"series", "joel-e-ellie", "Joel e Ellie", "The Last of Us", "The Last of Us", "series", "2023"},
        {"series", "geralt", "Geralt", "The Witcher", "The Witcher", "series", "2019"},
        {"series", "tommy-shelby", "Tommy Shelby", "Peaky Blinders", "Peaky Blinders", "series", "2013"},
        {"series", "ragnar", "Ragnar", "Vikings", "Vikings", "series", "2013"},
        {"series", "jonas-dark", "Jonas", "Dark", "Dark", "series", "2017"},
        {"series", "lupin", "Lupin", "Lupin", "Lupin", "series", "2021"},
        {"series", "bridgerton", "Bridgerton", "Bridgerton", "Bridgerton", "series", "2020"},
        {"series", "emily-paris", "Emily", "Emily em Paris", "Emily in Paris", "series", "2020"},
        {"series", "johnny-lawrence", "Johnny Lawrence", "Cobra Kai", "Cobra Kai", "series", "2018"},
        {"series", "capitao-patria", "Capitão Pátria", "The Boys", "The Boys", "series", "2019"},
        {"series", "lucy-fallout", "Lucy", "Fallout", "Fallout", "series", "2024"},
        {"series", "sherlock", "Sherlock", "Sherlock", "Sherlock", "series", "2010"},
        {"series", "doutor-who", "Doutor", "Doctor Who", "Doctor Who", "series", "2005"},
        {"series", "friends", "Friends", "Friends", "Friends", "series", "1994"},
        {"series", "michael-scott", "Michael Scott", "The Office", "The Office", "series", "2005"},
        {"series", "jake-peralta", "Jake Peralta", "Brooklyn Nine-Nine", "Brooklyn Nine-Nine", "series", "2013"},
        {"series", "meredith-grey", "Meredith Grey", "Grey's Anatomy", "Grey's Anatomy", "series", "2005"},
        {"series", "sam-e-dean", "Sam e Dean", "Supernatural", "Supernatural", "series", "2005"},
        {"series", "lucifer", "Lúcifer", "Lucifer", "Lucifer", "series", "2016"},
        {"series", "joe-goldberg", "Joe Goldberg", "You", "Você", "series", "2018"},
        {"series", "jinx", "Jinx", "Arcane", "Arcane", "series", "2021"},
        // ---- Animação e família (também é a lista infantil) ----
        {"animacao", "mickey", "Mickey", "A Casa do Mickey Mouse", "Mickey Mouse Clubhouse", "series", "2006"},
        {"animacao", "moana", "Moana", "Moana: Um Mar de Aventuras", "Moana", "movie", "2016"},
        {"animacao", "elsa", "Elsa", "Frozen: Uma Aventura Congelante", "Frozen", "movie", "2013"},
        {"animacao", "simba", "Simba", "O Rei Leão", "The Lion King", "movie", "1994"},
        {"animacao", "woody", "Woody", "Toy Story", "Toy Story", "movie", "1995"},
        {"animacao", "buzz", "Buzz", "Toy Story 4", "Toy Story 4", "movie", "2019"},
        {"animacao", "nemo", "Nemo", "Procurando Nemo", "Finding Nemo", "movie", "2003"},
        {"animacao", "dory", "Dory", "Procurando Dory", "Finding Dory", "movie", "2016"},
        {"animacao", "shrek", "Shrek", "Shrek", "Shrek", "movie", "2001"},
        {"animacao", "fiona", "Fiona", "Shrek 2", "Shrek 2", "movie", "2004"},
        {"animacao", "po", "Po", "Kung Fu Panda", "Kung Fu Panda", "movie", "2008"},
        {"animacao", "sonic", "Sonic", "Sonic: O Filme", "Sonic the Hedgehog", "movie", "2020"},
        {"animacao", "mario", "Mario", "Super Mario Bros.: O Filme", "The Super Mario Bros. Movie", "movie", "2023"},
        {"animacao", "minions", "Minions", "Minions", "Minions", "movie", "2015"},
        {"animacao", "gru", "Gru", "Meu Malvado Favorito", "Despicable Me", "movie", "2010"},
        {"animacao", "stitch", "Stitch", "Lilo & Stitch", "Lilo & Stitch", "movie", "2002"},
        {"animacao", "mirabel", "Mirabel", "Encanto", "Encanto", "movie", "2021"},
        {"animacao", "miguel-coco", "Miguel", "Viva: A Vida é uma Festa", "Coco", "movie", "2017"},
        {"animacao", "alegria", "Alegria", "Divertida Mente", "Inside Out", "movie", "2015"},
        {"animacao", "ansiedade", "Ansiedade", "Divertida Mente 2", "Inside Out 2", "movie", "2024"},
        {"animacao", "mcqueen", "Relâmpago McQueen", "Carros", "Cars", "movie", "2006"},
        {"animacao", "bob-esponja", "Bob Esponja", "Bob Esponja: O Filme", "The SpongeBob SquarePants Movie", "movie", "2004"},
        {"animacao", "chase-patrulha", "Chase", "Patrulha Canina: O Filme", "PAW Patrol: The Movie", "movie", "2021"},
        {"animacao", "bluey", "Bluey", "Bluey", "Bluey", "series", "2018"},
        {"animacao", "peppa", "Peppa", "Peppa Pig", "Peppa Pig", "series", "2004"},
        {"animacao", "masha", "Masha", "Masha e o Urso", "Masha and the Bear", "series", "2009"},
        {"animacao", "monica", "Mônica", "Turma da Mônica: Laços", "Turma da Mônica: Laços", "movie", "2019"},
        {"animacao", "aladdin", "Aladdin", "Aladdin", "Aladdin", "movie", "1992"},
        {"animacao", "mulan", "Mulan", "Mulan", "Mulan", "movie", "1998"},
        {"animacao", "tarzan", "Tarzan", "Tarzan", "Tarzan", "movie", "1999"},
        {"animacao", "rapunzel", "Rapunzel", "Enrolados", "Tangled", "movie", "2010"},
        {"animacao", "bela-e-a-fera", "Bela e a Fera", "A Bela e a Fera", "Beauty and the Beast", "movie", "1991"},
        {"animacao", "cinderela", "Cinderela", "Cinderela", "Cinderella", "movie", "1950"},
        {"animacao", "branca-de-neve", "Branca de Neve", "Branca de Neve e os Sete Anões", "Snow White and the Seven Dwarfs", "movie", "1937"},
        {"animacao", "pinoquio", "Pinóquio", "Pinóquio", "Pinocchio", "movie", "1940"},
        {"animacao", "aang", "Aang", "Avatar: A Lenda de Aang", "Avatar: The Last Airbender", "series", "2005"},
        {"animacao", "ben-10", "Ben 10", "Ben 10", "Ben 10", "series", "2005"},
        {"animacao", "meninas-superpoderosas", "Meninas Superpoderosas", "As Meninas Superpoderosas", "The Powerpuff Girls", "series", "1998"},
        {"animacao", "finn-e-jake", "Finn e Jake", "Hora de Aventura", "Adventure Time", "series", "2010"},
        {"animacao", "gumball", "Gumball", "O Incrível Mundo de Gumball", "The Amazing World of Gumball", "series", "2011"},
        {"animacao", "steven-universo", "Steven", "Steven Universo", "Steven Universe", "series", "2013"},
        // ---- Anime ----
        {"anime", "naruto", "Naruto", "Naruto", "Naruto", "series", "2002"},
        {"anime", "sasuke", "Sasuke", "Naruto Shippuden", "Naruto: Shippuden", "series", "2007"},
        {"anime", "goku", "Goku", "Dragon Ball Z", "Dragon Ball Z", "series", "1989"},
        {"anime", "vegeta", "Vegeta", "Dragon Ball Super", "Dragon Ball Super", "series", "2015"},
        {"anime", "luffy", "Luffy", "One Piece", "One Piece", "series", "1999"},
        {"anime", "shanks", "Shanks", "One Piece Film: Red", "One Piece Film: Red", "movie", "2022"},
        {"anime", "tanjiro", "Tanjiro", "Demon Slayer: Kimetsu no Yaiba", "Demon Slayer: Kimetsu no Yaiba", "series", "2019"},
        {"anime", "gojo", "Satoru Gojo", "Jujutsu Kaisen", "Jujutsu Kaisen", "series", "2020"},
        {"anime", "itadori", "Yuji Itadori", "Jujutsu Kaisen 0: O Filme", "Jujutsu Kaisen 0", "movie", "2021"},
        {"anime", "eren", "Eren Yeager", "Attack on Titan", "Attack on Titan", "series", "2013"},
        {"anime", "deku", "Izuku Midoriya", "My Hero Academia", "My Hero Academia", "series", "2016"},
        {"anime", "pikachu", "Pikachu", "Pokémon: O Filme", "Pokémon: The First Movie", "movie", "1998"},
        {"anime", "sailor-moon", "Sailor Moon", "Sailor Moon", "Sailor Moon", "series", "1992"},
        {"anime", "gon", "Gon", "Hunter x Hunter", "Hunter x Hunter", "series", "2011"},
        {"anime", "edward-elric", "Edward Elric", "Fullmetal Alchemist: Brotherhood", "Fullmetal Alchemist: Brotherhood", "series", "2009"},
        {"anime", "l-death-note", "L", "Death Note", "Death Note", "series", "2006"},
        {"anime", "saitama", "Saitama", "One-Punch Man", "One-Punch Man", "series", "2015"},
        {"anime", "mob", "Mob", "Mob Psycho 100", "Mob Psycho 100", "series", "2016"},
        {"anime", "anya", "Anya", "Spy x Family", "SPY x FAMILY", "series", "2022"},
        {"anime", "frieren", "Frieren", "Frieren e a Jornada para o Além", "Frieren: Beyond Journey's End", "series", "2023"},
        {"anime", "denji", "Denji", "Chainsaw Man", "Chainsaw Man", "series", "2022"},
        {"anime", "ichigo", "Ichigo", "Bleach", "Bleach", "series", "2004"},
        {"anime", "natsu", "Natsu", "Fairy Tail", "Fairy Tail", "series", "2009"},
        {"anime", "asta", "Asta", "Black Clover", "Black Clover", "series", "2017"},
        {"anime", "hinata", "Hinata", "Haikyu!!", "Haikyu!!", "series", "2014"},
        {"anime", "totoro", "Totoro", "Meu Amigo Totoro", "My Neighbor Totoro", "movie", "1988"},
        {"anime", "chihiro", "Chihiro", "A Viagem de Chihiro", "Spirited Away", "movie", "2001"},
        {"anime", "howl", "Howl", "O Castelo Animado", "Howl's Moving Castle", "movie", "2004"},
        // ---- Dorama ----
        {"dorama", "yoon-se-ri", "Yoon Se-ri", "Pousando no Amor", "Crash Landing on You", "series", "2019"},
        {"dorama", "kim-shin", "Kim Shin", "Goblin", "Guardian: The Lonely and Great God", "series", "2016"},
        {"dorama", "descendentes-do-sol", "Descendentes do Sol", "Descendentes do Sol", "Descendants of the Sun", "series", "2016"},
        {"dorama", "beleza-verdadeira", "Beleza Verdadeira", "Beleza Verdadeira", "True Beauty", "series", "2020"},
        {"dorama", "vincenzo", "Vincenzo", "Vincenzo", "Vincenzo", "series", "2021"},
        {"dorama", "rainha-das-lagrimas", "Rainha das Lágrimas", "Rainha das Lágrimas", "Queen of Tears", "series", "2024"},
        {"dorama", "meu-demonio-favorito", "Meu Demônio Favorito", "Meu Demônio Favorito", "My Demon", "series", "2023"},
        {"dorama", "sorriso-real", "Sorriso Real", "Sorriso Real", "King the Land", "series", "2023"},
        {"dorama", "pretendente-surpresa", "Pretendente Surpresa", "Pretendente Surpresa", "Business Proposal", "series", "2022"},
        {"dorama", "hometown-cha-cha-cha", "Hometown Cha-Cha-Cha", "Hometown Cha-Cha-Cha", "Hometown Cha-Cha-Cha", "series", "2021"},
        {"dorama", "ae-sun", "Ae-sun", "Se a Vida Te Der Tangerinas", "When Life Gives You Tangerines", "series", "2025"},
        {"dorama", "amor-oculto", "Amor Oculto", "Amor Oculto", "Hidden Love", "series", "2023"},
        {"dorama", "tudo-bem-nao-ser-normal", "Tudo Bem Não Ser Normal", "Tudo Bem Não Ser Normal", "It's Okay to Not Be Okay", "series", "2020"},
        {"dorama", "jang-man-wol", "Jang Man-wol", "Hotel Del Luna", "Hotel Del Luna", "series", "2019"},
        {"dorama", "woo-young-woo", "Woo Young-woo", "Uma Advogada Extraordinária", "Extraordinary Attorney Woo", "series", "2022"},
        {"dorama", "nosso-eterno-verao", "Nosso Eterno Verão", "Nosso Eterno Verão", "Our Beloved Summer", "series", "2021"},
        // ---- Terror ----
        {"terror", "pennywise", "Pennywise", "It: A Coisa", "It", "movie", "2017"},
        {"terror", "annabelle", "Annabelle", "Annabelle", "Annabelle", "movie", "2014"},
        {"terror", "ed-e-lorraine", "Ed e Lorraine", "Invocação do Mal", "The Conjuring", "movie", "2013"},
        {"terror", "a-freira", "A Freira", "A Freira", "The Nun", "movie", "2018"},
        {"terror", "michael-myers", "Michael Myers", "Halloween", "Halloween", "movie", "2018"},
        {"terror", "jason", "Jason", "Sexta-Feira 13", "Friday the 13th", "movie", "1980"},
        {"terror", "freddy-krueger", "Freddy Krueger", "A Hora do Pesadelo", "A Nightmare on Elm Street", "movie", "1984"},
        {"terror", "ghostface", "Ghostface", "Pânico", "Scream", "movie", "1996"},
        {"terror", "jigsaw", "Jigsaw", "Jogos Mortais", "Saw", "movie", "2004"},
        {"terror", "o-exorcista", "O Exorcista", "O Exorcista", "The Exorcist", "movie", "1973"},
        {"terror", "hereditario", "Hereditário", "Hereditário", "Hereditary", "movie", "2018"},
        {"terror", "corra", "Corra!", "Corra!", "Get Out", "movie", "2017"},
        {"terror", "um-lugar-silencioso", "Um Lugar Silencioso", "Um Lugar Silencioso", "A Quiet Place", "movie", "2018"},
        {"terror", "a-bruxa", "A Bruxa", "A Bruxa", "The Witch", "movie", "2015"},
        {"terror", "sorria", "Sorria", "Sorria", "Smile", "movie", "2022"},
        {"terror", "fale-comigo", "Fale Comigo", "Fale Comigo", "Talk to Me", "movie", "2022"},
        {"terror", "art-o-palhaco", "Art, o Palhaço", "Terrifier 2", "Terrifier 2", "movie", "2022"},
    };

    static int total() { return ENTRIES.length; }

    static String categoryLabel(String key) {
        for (String[] c : CATEGORIES)
            if (c[0].equals(key)) return c[1];
        return "Todos";
    }

    /** Sem acento/caixa/pontuacao: "Homem-Aranha" ~ "homem aranha". */
    static String norm(String s) {
        if (s == null) return "";
        String n = Normalizer.normalize(s, Normalizer.Form.NFD)
            .replaceAll("\\p{Mn}+", "")
            .toLowerCase(Locale.ROOT)
            .replaceAll("[^a-z0-9]+", " ")
            .trim();
        return n.replaceAll(" +", " ");
    }

    /**
     * Filtro da grade: categoria ("todos" ou chave) + busca por
     * personagem/titulo/categoria, token a token sem acento.
     * Perfil infantil so ve Animacao e familia, mesmo buscando
     * (a restricao nao vaza pela busca de avatar).
     */
    static List<String[]> filter(String category, String query,
            boolean kidsOnly) {
        List<String[]> out = new ArrayList<String[]>();
        String q = norm(query);
        String[] tokens = q.isEmpty() ? new String[0] : q.split(" ");
        for (String[] e : ENTRIES) {
            if (kidsOnly && !"animacao".equals(e[0])) continue;
            if (category != null && !"todos".equals(category)
                    && !category.equals(e[0])) continue;
            if (tokens.length > 0) {
                String hay = norm(e[2] + " " + e[3] + " " + e[4]
                    + " " + categoryLabel(e[0]));
                boolean ok = true;
                for (String t : tokens)
                    if (!hay.contains(t)) { ok = false; break; }
                if (!ok) continue;
            }
            out.add(e);
        }
        return out;
    }

    // ---------- URL remota guardada no perfil ----------

    /**
     * Allowlist estrita da arte: so https em image.tmdb.org,
     * tamanho conhecido do TMDB e arquivo simples. Qualquer
     * outra coisa (outro host, query, caminho estranho) nao e
     * avatar valido, venha de onde vier.
     */
    static boolean isTmdbImageUrl(String url) {
        if (url == null || url.length() > 200) return false;
        return url.matches("https://image\\.tmdb\\.org/t/p/"
            + "(w185|w342|w500|w780|original)/"
            + "[A-Za-z0-9._-]+\\.(jpg|jpeg|png|webp)");
    }

    /**
     * Variante da celula/prefetch: w342 pra todas (elenco ja
     * nasce w342; backdrop w780 e poster w500 rebaixam). E a
     * chave exata que o loadImg usa em tamanho de celula, entao
     * o prefetch grava no disco o que o picker vai pedir. A
     * URL guardada no perfil mantem o tamanho do manifest
     * (previa grande/TV nao perde qualidade).
     */
    static String cellUrl(String url) {
        if (!isTmdbImageUrl(url)) return "";
        return url.replaceFirst(
            "/t/p/(w500|w780|original)/", "/t/p/w342/");
    }

    /** URL do manifest pra entrada, ou "" se faltar. */
    static String manifestUrl(String[] entry) {
        return entry == null || entry.length < 2 ? ""
            : AvatarManifestCore.urlFor(entry[1]);
    }

    static String cleanLabel(String label) {
        String s = label == null ? "" : label.replace('|', ' ')
            .replaceAll("\\s+", " ").trim();
        if (s.length() > 40) s = s.substring(0, 40).trim();
        return s;
    }

    /** Valor guardavel no perfil, ou "" se a URL nao passa. */
    static String encode(String url, String label) {
        if (!isTmdbImageUrl(url)) return "";
        return PREFIX + url + "|" + cleanLabel(label);
    }

    static boolean isStored(String avatar) {
        return avatar != null && avatar.startsWith(PREFIX)
            && isTmdbImageUrl(urlOf(avatar));
    }

    static String urlOf(String avatar) {
        if (avatar == null || !avatar.startsWith(PREFIX)) return "";
        String rest = avatar.substring(PREFIX.length());
        int bar = rest.indexOf('|');
        return bar >= 0 ? rest.substring(0, bar) : rest;
    }

    static String labelOf(String avatar) {
        if (!isStored(avatar)) return "";
        int bar = avatar.indexOf('|');
        return bar >= 0 ? cleanLabel(avatar.substring(bar + 1)) : "";
    }

    /**
     * Avatar de personagem compativel com perfil infantil:
     * rotulo de uma entrada de Animacao e familia. Ligar o
     * infantil com avatar de outra categoria volta pra inicial
     * (a restricao nao vaza pela ordem dos toques).
     */
    static boolean isKidsSafeAvatar(String avatar) {
        if (!isStored(avatar)) return false;
        String label = labelOf(avatar);
        for (String[] e : ENTRIES)
            if ("animacao".equals(e[0]) && e[2].equals(label))
                return true;
        return false;
    }
}
