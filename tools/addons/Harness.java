package com.lilgoat.jammifytv;
// Harness puro (sem Android/APK):
//   mkdir -p /tmp/harness/com/lilgoat/jammifytv
//   printf 'package com.lilgoat.jammifytv;\nfinal class Edition { static final boolean SECURE_ONLY = false; }\n' \
//     > /tmp/harness/com/lilgoat/jammifytv/Edition.java
//   javac -d /tmp/harness/classes /tmp/harness/com/lilgoat/jammifytv/Edition.java \
//     src/com/lilgoat/jammifytv/CineSourceCore.java \
//     src/com/lilgoat/jammifytv/AddonTvCore.java \
//     src/com/lilgoat/jammifytv/NetGuard.java \
//     src/com/lilgoat/jammifytv/LiveTvCore.java \
//     tools/addons/Harness.java
//   java -cp /tmp/harness/classes com.lilgoat.jammifytv.Harness
public class Harness {
  static void eq(Object a,Object b,String m){ if(!java.util.Objects.equals(a,b)) throw new AssertionError(m+" "+a+" != "+b); }
  static void ok(boolean c,String m){ if(!c) throw new AssertionError(m); }
  public static void main(String[] a){
    eq(CineSourceCore.dubConfidence("Torrentio 1080p \uD83C\uDDF5\uD83C\uDDF9 Português"),1,"PT flag provavel");
    eq(CineSourceCore.dubConfidence("Filme PT-PT Dublado"),1,"PT-PT provavel");
    eq(CineSourceCore.dubConfidence("Filme \uD83C\uDDE7\uD83C\uDDF7 Português"),2,"BR confirmado");
    eq(CineSourceCore.dubTier(false,true,"1080p \uD83C\uDDF5\uD83C\uDDF9 Português"),2,"tier provavel");
    eq(CineSourceCore.dubTier(false,false,"Espanol Latino Dublado"),-1,"espanhol fora");
    eq(CineSourceCore.encodeStreamId("tt123:1:2"),"tt123:1:2","colon preservado");
    eq(CineSourceCore.validInfoHash("0123456789abcdef0123456789abcdef01234567"),true,"infohash");
    eq(CineSourceCore.dubbedOnlyOrigin("Mico Leão Dublado"),true,"mico");

    // ---- TV de addon (FrostStream) ----
    ok(AddonTvCore.isTvType("tv") && AddonTvCore.isTvType("Channel")
        && AddonTvCore.isTvType("live") && AddonTvCore.isTvType("live-tv")
        && AddonTvCore.isTvType("TV Channels")
        && !AddonTvCore.isTvType("movie"),
        "types de TV genericos");
    // Id com ":" literal na rota; id ja codificado nao dobra.
    eq(AddonTvCore.streamUrl("https://addon.ex/cfg","tv","frost:globo:live"),
        "https://addon.ex/cfg/stream/tv/frost:globo:live.json","stream id colon");
    eq(AddonTvCore.encId("frost%3Aglobo"),"frost:globo","id pre-codificado");
    eq(AddonTvCore.encId("a/b c"),"a%2Fb%20c","id barra/espaco");
    eq(AddonTvCore.catalogUrl("https://addon.ex/cfg/","channel","tv:br",
        AddonTvCore.extras("genre","Esportes","skip","100")),
        "https://addon.ex/cfg/catalog/channel/tv:br/genre=Esportes&skip=100.json",
        "catalog url");
    // Tentativas: meta, videos[], depois type alternativo.
    java.util.List<String[]> att = AddonTvCore.streamAttempts(
        "channel","meta:1",java.util.Arrays.asList("meta:1:live","meta:1"));
    eq(att.size(),4,"tentativas qtd");
    eq(att.get(0)[0]+"/"+att.get(0)[1],"channel/meta:1","tentativa 1");
    eq(att.get(1)[0]+"/"+att.get(1)[1],"channel/meta:1:live","tentativa videos");
    eq(att.get(2)[0]+"/"+att.get(2)[1],"tv/meta:1","tentativa type alt");
    // Type declarado no manifest entra antes do chute.
    java.util.List<String[]> att2 = AddonTvCore.streamAttempts(
        "channel","c:1",null,java.util.Arrays.asList("live-tv"));
    eq(att2.get(1)[0],"live-tv","tentativa resource type");
    eq(AddonTvCore.nextSkip(0,100,0,true,1000),100,
        "pagina duplicada nao encerra");
    // URL relativa/external contra a base (com config no caminho).
    eq(AddonTvCore.resolveUrl("https://addon.ex/cfg","/proxy/globo.m3u8"),
        "https://addon.ex/proxy/globo.m3u8","relativa raiz");
    eq(AddonTvCore.resolveUrl("https://addon.ex/cfg","play/globo"),
        "https://addon.ex/cfg/play/globo","relativa config");
    eq(AddonTvCore.resolveUrl("https://addon.ex/cfg","//cdn.ex/g.m3u8"),
        "https://cdn.ex/g.m3u8","protocol-relative");
    eq(AddonTvCore.resolveUrl("https://addon.ex/cfg","https://cdn.ex/g.m3u8?t=1"),
        "https://cdn.ex/g.m3u8?t=1","absoluta intacta");
    // Tipo de midia: HLS sem extensao, DASH, TS, pagina web.
    eq(AddonTvCore.mediaKind("https://cdn.ex/live/globo.m3u8?t=1",""),
        AddonTvCore.KIND_HLS,"hls ext");
    eq(AddonTvCore.mediaKind("https://addon.ex/proxy/abc123","Globo HLS"),
        AddonTvCore.KIND_HLS,"hls rotulo sem ext");
    eq(AddonTvCore.mediaKind("https://addon.ex/play?id=9&format=hls",""),
        AddonTvCore.KIND_HLS,"hls query");
    eq(AddonTvCore.mediaKind("https://cdn.ex/globo/manifest.mpd",""),
        AddonTvCore.KIND_DASH,"dash mpd");
    eq(AddonTvCore.mediaKind("https://cdn.ex/globo.ts?t=1",""),
        AddonTvCore.KIND_TS,"ts cru");
    eq(AddonTvCore.mediaKind("https://cdn.ex/filme.mp4?x=playlist",""),
        AddonTvCore.KIND_PROG,"mp4 nao vira hls");
    eq(AddonTvCore.mediaKind("https://addon.ex/proxy/abc123","Globo"),
        AddonTvCore.KIND_UNKNOWN,"proxy sem sinal");
    eq(AddonTvCore.expandKinds(AddonTvCore.KIND_UNKNOWN).length,2,
        "desconhecida tenta hls+prog");
    eq(AddonTvCore.mediaKind("https://site.ex/assistir/globo","",true),
        AddonTvCore.KIND_WEB,"externalUrl pagina");
    eq(AddonTvCore.mediaKind("https://cdn.ex/globo.m3u8","",true),
        AddonTvCore.KIND_HLS,"externalUrl midia");
    eq(AddonTvCore.expandKinds(AddonTvCore.KIND_WEB).length,0,
        "pagina nao entra");
    // Ranking: HLS < DASH < TS < desconhecida; DRM sem licenca no fim.
    ok(AddonTvCore.streamRank("https://c.ex/a.m3u8","")
        < AddonTvCore.streamRank("https://c.ex/a.mpd",""),"hls antes dash");
    ok(AddonTvCore.streamRank("https://c.ex/a.mpd","")
        < AddonTvCore.streamRank("https://c.ex/a.ts",""),"dash antes ts");
    ok(AddonTvCore.streamRank("https://c.ex/a.mpd","",
            AddonTvCore.KIND_DASH,AddonTvCore.DRM_BLOCKED)
        > AddonTvCore.streamRank("https://c.ex/a.ts",""),"drm bloqueado fim");
    // DRM: esquema e ClearKey embutido.
    eq(AddonTvCore.drmScheme("widevine license"),"widevine","drm widevine");
    eq(AddonTvCore.drmScheme("org.w3.clearkey"),"clearkey","drm clearkey");
    eq(AddonTvCore.drmScheme(""),"","sem drm");
    String ck = AddonTvCore.clearKeyJson(
        "00112233445566778899aabbccddeeff",
        "ffeeddccbbaa99887766554433221100");
    ok(ck.contains("\"kty\":\"oct\"") && ck.contains("temporary"),
        "clearkey json");
    eq(AddonTvCore.clearKeyJson("xyz",""),"","clearkey torto fora");
    // Headers: stream mantem Cookie do addon; restrito nao.
    java.util.Map<String,String> h = new java.util.HashMap<>();
    h.put("Referer","https://addon.ex/"); h.put("Cookie","s=1");
    h.put("Authorization","Bearer x"); h.put("X-Canal-Token","1");
    h.put("X-Forwarded-For","1.2.3.4");
    java.util.Map<String,String> streamH =
        NetGuard.sanitizeStreamHeaders(h);
    ok(streamH.containsKey("Cookie")
        && streamH.containsKey("Authorization")
        && streamH.containsKey("Referer")
        && streamH.containsKey("X-Canal-Token")
        && !streamH.containsKey("X-Forwarded-For"),"headers stream");
    java.util.Map<String,String> cineH =
        NetGuard.sanitizeAddonHeaders(h);
    ok(cineH.containsKey("Referer") && !cineH.containsKey("Cookie"),
        "headers cine restrito");
    System.out.println("addons harness OK");
  }
}
