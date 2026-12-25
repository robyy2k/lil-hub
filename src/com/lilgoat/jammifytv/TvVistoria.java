package com.lilgoat.jammifytv;

import java.util.HashMap;
import java.util.List;
import java.util.Set;

/**
 * Vistoria da TV ao vivo de 19/12/2026 (item 9 do plano).
 * EXTRAS: canais novos testados um a um daqui (manifesto HLS
 * valido + segmento acessivel, com repeticao em falha) a
 * partir das listas publicas iptv-org de categorias e
 * animacao. Sao canais latino-americanos/desenhos, em
 * espanhol ou ingles, que nao estavam nas fontes padrao.
 * DEAD: URLs das fontes padrao que responderam 404 ou
 * manifesto vazio nas duas tentativas. Timeout e 403 NAO
 * entraram: daqui o IP nao e brasileiro e canal com trava
 * de regiao pode funcionar na rede dele. Pluto tambem nao:
 * a sessao daqui caiu nos EUA, nao e o catalogo do Brasil.
 * Se uma lista remota corrigir a URL, o canal volta sozinho
 * (a trava e por URL exata, nao por nome). Favorito e por
 * nome, entao favorito nao some: se outro canal de mesmo
 * nome existir, ele assume.
 */
final class TvVistoria {
    private TvVistoria() {}

    // nome, categoria, url, logo, referer, user-agent
    static final String[][] EXTRAS = {
        {"A&E Latin America", "Variedades", "http://138.121.15.230:9002/A&E/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/d/df/A%26E_Network_logo.svg/960px-A%26E_Network_logo.svg.png", "", ""},
        {"AMC Series Latin America", "Séries", "http://45.171.64.30:6060/play/a005/index.m3u8", "https://amc-series.s3.amazonaws.com/menu/hbfen1Gom0_k1cyqi7rw4-amc-series-train-w.png", "", ""},
        {"AXN Latin America", "Filmes", "http://138.121.15.230:9002/AXN/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/5/52/AXN_logo_%282015%29.svg/960px-AXN_logo_%282015%29.svg.png", "", ""},
        {"Animal Planet Latin America HD", "Documentários", "https://cdnbarinas.tvzamora.com/animal_planet/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/2/20/2018_Animal_Planet_logo.svg/960px-2018_Animal_Planet_logo.svg.png", "", ""},
        {"CNN International Latin America", "Notícias", "http://168.228.44.241:9997/play/a073/index.m3u8", "https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b8/CNN-International-Logo.svg/960px-CNN-International-Logo.svg.png", "", ""},
        {"Cartoon Network Latin America South Pacific", "Animação", "https://cdnbarinas.tvzamora.com/cartoon_network/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/8/80/Cartoon_Network_2010_logo.svg/960px-Cartoon_Network_2010_logo.svg.png", "", "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36"},
        {"Cinemax Latin America", "Filmes", "https://streaming.onnethn.com/CINEMAX/playlist.m3u8", "https://i.imgur.com/cZWoJWD.png", "", ""},
        {"Cinemax Latin America HD", "Filmes", "https://cdnbarinas.tvzamora.com/cinemax/index.m3u8", "https://i.imgur.com/cZWoJWD.png", "", "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36"},
        {"De Pelicula Latin America", "Filmes", "http://15.204.196.147:22880/RECEPCION-DPELICULA-LATAM-FHD/video.m3u8", "https://i.imgur.com/aksM8pa.png", "", ""},
        {"Discovery Kids Latin America", "Infantil", "http://181.224.200.5:2277/play/a00o/index.m3u8", "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7f/Discovery_Kids_2021_2D_sin_wordmark.svg/960px-Discovery_Kids_2021_2D_sin_wordmark.svg.png", "", ""},
        {"Discovery Kids Latin America Chile", "Infantil", "http://38.224.231.176:8000/play/a01j/index.m3u8", "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7f/Discovery_Kids_2021_2D_sin_wordmark.svg/960px-Discovery_Kids_2021_2D_sin_wordmark.svg.png", "", ""},
        {"Discovery Kids Latin America Colombia", "Infantil", "http://38.134.250.110:8000/play/a003/index.m3u8", "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7f/Discovery_Kids_2021_2D_sin_wordmark.svg/960px-Discovery_Kids_2021_2D_sin_wordmark.svg.png", "", ""},
        {"Disney Channel Latin America Center", "Animação", "http://181.78.8.199:8000/play/a0dn/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/f/ff/2024_Disney_Channel_text_logo.svg", "", ""},
        {"Disney Channel Latin America North", "Animação", "http://138.121.15.230:9002/DISNEY-CHANNEL/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/f/ff/2024_Disney_Channel_text_logo.svg", "", ""},
        {"Disney Jr. Latin America South", "Animação", "http://45.185.163.75:8000/play/a016/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/e/e3/2024_Disney_Jr._Logo.svg", "", ""},
        {"ESPN 5 Latin America", "Esportes", "http://181.78.12.119:16123/play/ch19/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c7/ESPN_5_logo.svg/960px-ESPN_5_logo.svg.png", "", ""},
        {"ESPN 6 Latin America", "Esportes", "http://38.250.174.39:8199/play/a01a/index.m3u8", "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/33/ESPN_6_logo.svg/960px-ESPN_6_logo.svg.png", "", ""},
        {"FX Latin America", "Variedades", "http://15.204.246.24:8080/FXHD/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/4/4d/FX_International_logo.svg/960px-FX_International_logo.svg.png", "", ""},
        {"Golf Channel Latin America", "Esportes", "http://15.204.246.24:8080/GolfChannelHD/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/2/23/Golf_Channel_Logo_2018.png/960px-Golf_Channel_Logo_2018.png", "", ""},
        {"HBO 2 Latin America HD", "Filmes", "http://45.171.64.30:6060/play/a00i/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/6/6c/HBO2_logo.svg/960px-HBO2_logo.svg.png", "", ""},
        {"HBO Latin America", "Filmes", "https://cdnbarinas.tvzamora.com/hbohd/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/HBO_logo.svg/960px-HBO_logo.svg.png", "", "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36"},
        {"HBO Latin America SD", "Filmes", "https://streaming.onnethn.com/HBO/playlist.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/HBO_logo.svg/960px-HBO_logo.svg.png", "", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, como Gecko) Chrome/154.0.0.0 Safari/537.36 VLC/3.0.18 LibVLC/3.0.18"},
        {"HBO Xtreme Latin America", "Filmes", "https://cdnbarinas.tvzamora.com/hboxtreme/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/f/fc/HBO_Xtreme.svg/960px-HBO_Xtreme.svg.png", "", "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36"},
        {"HBO+ Latin America", "Filmes", "https://cdnbarinas.tvzamora.com/hbomas/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/f/f9/Logohboplus2019.svg/960px-Logohboplus2019.svg.png", "", "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36"},
        {"History 2 Latin America", "Documentários", "http://138.121.15.230:9002/HISTORY-2/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c9/History2_logo_%282022%29.svg/500px-History2_logo_%282022%29.svg.png", "", ""},
        {"History Latin America", "Documentários", "http://15.204.246.24:8080/HistoryHD/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/0/01/History_%282021%29.svg/500px-History_%282021%29.svg.png", "", ""},
        {"Investigation Discovery Latin America", "Documentários", "http://38.250.174.39:8199/play/a03f/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/3/35/InvestigationDiscoveryLogo2020.svg/960px-InvestigationDiscoveryLogo2020.svg.png", "", ""},
        {"Lifetime Latin America", "Variedades", "http://138.121.15.230:9002/LIFETIME/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9c/Logo_Lifetime_2020.svg/960px-Logo_Lifetime_2020.svg.png", "", ""},
        {"Lifetime Latin America Mexico", "Variedades", "https://streaming.onnethn.com/LIFETIME/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9c/Logo_Lifetime_2020.svg/960px-Logo_Lifetime_2020.svg.png", "", ""},
        {"MTV Latin America", "Variedades", "http://15.204.246.24:8080/MTVHD/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/6/68/MTV_2021_%28brand_version%29.svg/960px-MTV_2021_%28brand_version%29.svg.png", "", ""},
        {"National Geographic Latin America", "Documentários", "http://15.204.246.24:8080/NatGeoHD/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/f/fc/Natgeologo.svg/960px-Natgeologo.svg.png", "", ""},
        {"Nick Jr. Latin America", "Infantil", "https://streaming.onnethn.com/NICK_JR/playlist.m3u8", "https://i.imgur.com/KT4tdQs.png", "", ""},
        {"Nickelodeon Latin America", "Infantil", "http://181.78.79.131:8000/play/a0qm", "https://i.imgur.com/E84jnP8.png", "", ""},
        {"Pasiones Latin America", "Variedades", "http://15.204.246.24:8080/PasionesHD/index.m3u8", "https://i.imgur.com/VGnbWjO.png", "", ""},
        {"Pasiones Latin America HD", "Variedades", "https://cdnbarinas.tvzamora.com/pasiones/index.m3u8", "https://i.imgur.com/VGnbWjO.png", "", ""},
        {"Sony Movies Latin America", "Filmes", "https://cdnbarinas.tvzamora.com/sonymovies/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9b/Sony_Movies_Logo.svg/500px-Sony_Movies_Logo.svg.png", "", ""},
        {"Star Channel Latin America", "Filmes", "http://15.204.246.24:8080/STARCHANNELHD/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/8/89/Star_Channel_2020.svg/960px-Star_Channel_2020.svg.png", "", ""},
        {"TNT Latin America", "Variedades", "http://45.171.64.30:6060/play/a03i/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/2/24/TNT_Logo_2016.svg/960px-TNT_Logo_2016.svg.png", "", ""},
        {"TNT Latin America Colombia", "Variedades", "http://181.78.211.244:8005/play/a09g/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/2/24/TNT_Logo_2016.svg/960px-TNT_Logo_2016.svg.png", "", ""},
        {"TNT Latin America Pacific", "Variedades", "https://cdnbarinas.tvzamora.com/tnthd/index.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/2/24/TNT_Logo_2016.svg/960px-TNT_Logo_2016.svg.png", "", ""},
        {"Tlnovelas Latin America", "Séries", "http://138.121.15.230:9002/TELENOVELAS/index.m3u8", "https://i.imgur.com/Rvm38Mu.png", "", ""},
        {"Adult Swim Samurai Jack", "Animação", "https://adultswim-vodlive.cdn.turner.com/live/samurai-jack/stream.m3u8", "https://i.imgur.com/UOZ4VTH.png", "", ""},
        {"Cartoon Cartoons", "Animação", "https://cartooncartoons.thatsoretro.com/hls/stream.m3u8", "https://cartooncartoons.thatsoretro.com/logo", "", ""},
        {"Cartoon Network (United States)", "Animação", "https://turnerlive.warnermediacdn.com/hls/live/2023160/tooneast/noslate/VIDEO_1_5128000.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/8/80/Cartoon_Network_2010_logo.svg/960px-Cartoon_Network_2010_logo.svg.png", "", ""},
        {"MAX Anime", "Animação", "https://cdnlive.klicgo.net/maxanime/live/playlist.m3u8", "https://i.imgur.com/Oj3hEBh.jpg", "", ""},
        {"MeTV Toons", "Animação", "https://sr-live-weigel1.akamaized.net/out/v1/0d1dbf29e64e47bc991796cc24fbeb97/index_2.m3u8", "https://upload.wikimedia.org/wikipedia/commons/thumb/2/2b/MeTV_Toons.png/250px-MeTV_Toons.png", "", ""},
        {"Mr Bean Animated", "Animação", "https://amg00627-amg00627c23-samsung-au-4110.playouts.now.amagi.tv/playlist.m3u8", "https://static.wikia.nocookie.net/logopedia/images/2/25/Mr._Bean_Animated_Series_stacked_logo.png", "", ""},
        {"Naruto", "Animação", "https://d21vn5eki5qsdi.cloudfront.net/playlist.m3u8", "https://i.imgur.com/M8X3Kvc.png", "", ""},
        {"RetroCrush", "Animação", "https://linear-899.frequency.stream/dist/cineverse/899/hls/master/playlist.m3u8", "https://i.imgur.com/M40b4YI.png", "", ""},
        {"Sonic TV", "Animação", "https://stream-us-east-1.getpublica.com/playlist.m3u8?network_id=2260", "https://i.imgur.com/TKhRlrR.png", "", ""},
        {"Toon Time", "Animação", "https://playout.vidiyo.com/api/v1/streams/m9a4ueygv2dtetpxmjicauwey8mn3e0c/playlist/1080p.m3u8", "https://static.wikia.nocookie.net/logofanon2/images/8/8c/ToonTime_%28Europe%29_%282004-2007%29.png/revision/latest?cb=20240424122956", "", ""},
        {"Xtrema Cartoons", "Animação", "https://stmv6.voxtvhd.com.br/xtremacartoons/xtremacartoons/playlist.m3u8", "https://i.imgur.com/X2d8y4e.png", "https://xtrematv.com/?p=1390", ""},
        {"Yu-Gi-Oh!", "Animação", "https://amg01796-amg01796c19-rakuten-gb-7486.playouts.now.amagi.tv/playlist/amg01796-fastmediafast-yugioh2en-rakutengb/playlist.m3u8", "https://i.imgur.com/Tl6aW2u.png", "", ""},
        {"Yu-Gi-Oh! en espanol", "Animação", "https://amg01796-amg01796c18-rakuten-es-7491.playouts.now.amagi.tv/playlist/amg01796-fastmediafast-yugiohees-rakutenes/playlist.m3u8", "https://i.imgur.com/VH8RiHg.png", "", ""}
    };

    static final String[] DEAD = {
        "https://cdn.live.br1.jmvstream.com/w/LVW-11668/ngrp:LVW11668_wiJpjbMrks_all/playlist.m3u8",
        "https://stmv2.srvif.com/foratedio/foratedio/playlist.m3u8",
        "https://vs20.live.opencaster.com/globiosat_73a904af/index.m3u8",
        "http://168.205.87.198:8555/live/1368/123456/150.m3u8",
        "https://stmv1.video.brstream.com.br/retrotv/retrotv/chunklist_w1069200121.m3u8",
        "http://187.102.210.46/universo/index.m3u8",
        "https://183.giatvcdn.com/ssh101/ssh101/tele6/playlist.m3u8",
        "http://hls1.sua.tv/live/globotvbahiafhdbr2/s.m3u8",
        "https://stream3.camara.gov.br/tv2/manifest.m3u8",
        "https://tv02.zas.media:1936/tvfuturo/tvfuturo/playlist.m3u8",
        "https://5ad482a77183d.streamlock.net/tvnordesteegmail.com/tvnordesteegmail.com/playlist.m3u8",
        "https://5a2b083e9f360.streamlock.net/tvpantanal/tvpantanal.sdp/playlist.m3u8",
        "https://video09.logicahost.com.br/tvparaense/tvparaense/playlist.m3u",
        "https://5cf4a2c2512a2.streamlock.net/8104/8104/playlist.m3u8",
        "https://5cf4a2c2512a2.streamlock.net/8236/8236/playlist.m3u8",
        "http://streaming03.zas.media:1935/tvsol/tvsol/playlist.m3u8",
        "https://5cf4a2c2512a2.streamlock.net/tvsuldeminas/tvsuldeminas/playlist.m3u8",
        "http://flash.softhost.com.br:1935/ufg/tvufgweb/playlist.m3u8",
        "https://video05.logicahost.com.br/comunitariario/comunitariario/playlist.m3u8",
        "https://playout172.livextend.cloud/liveiframe/_definst_/liveartvabr/playlist.m3u8",
        "http://50.7.120.34:8080/DAZN1/index.m3u8",
        "https://www.khuwemultimedia.com/hls/mntv/mntv.m3u8",
        "https://streaming-live.rtp.pt/liverepeater/smil:rtpmem.smil/playlist.m3u8",
        "https://stmv1.srvif.com/tvvitoriamz/tvvitoriamz/playlist.m3u8",
        "https://f593663c.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/TEctYnJfVGltZXNCcmFzaWxsaWNlbmNpYWRvZXhjbHVzaXZvQ05CQ19ITFM/playlist.m3u8",
        "https://jmp2.uk/plu-63dac28760bc8f0008a7654b.m3u8",
        // Varredura 25/12/2026: 404/manifesto vazio nas DUAS
        // passadas (689 URLs unicas; timeout/403 ficaram, trava
        // de regiao nao prova canal morto no Brasil).
        "https://cpbr.appflux.com.br:2000/hls/1001noites/1001noites.m3u8",
        "http://187.102.210.46/universo/index.m3u8",
        "https://5b7f3c45ab7c2.streamlock.net/arapuan/ngrp:arapuan_all/playlist.m3u8",
        "http://wz4.dnip.com.br/fratevitv/fratevitv.sdp/playlist.m3u8",
        "http://50.7.120.34:8080/AXN_BLACK/index.m3u8",
        "http://45.184.109.10/live/69393EAE6ADBC65A68F942022362A202/69.m3u8",
        "http://45.184.109.10/live/69393EAE6ADBC65A68F942022362A202/10.m3u8"
    };

    static boolean isDead(String url) {
        if (url == null) return false;
        for (String d : DEAD) if (d.equals(url)) return true;
        return false;
    }

    static void addExtras(List<MainActivity.Item> out,
            Set<String> seen) {
        for (String[] e : EXTRAS) {
            // Edicao Segura: sem HTTP publico, so entra HTTPS.
            if (Edition.SECURE_ONLY && !e[2].startsWith("https://"))
                continue;
            if (!seen.add(e[2])) continue;
            MainActivity.Item it = new MainActivity.Item();
            it.title = e[0];
            it.extra = e[1];
            it.url = e[2];
            it.image = e[3];
            it.sub = "Mais canais";
            if (!e[4].isEmpty() || !e[5].isEmpty()) {
                it.headers = new HashMap<>();
                if (!e[4].isEmpty()) it.headers.put("Referer", e[4]);
                if (!e[5].isEmpty())
                    it.headers.put("User-Agent", e[5]);
            }
            out.add(it);
        }
    }
}
