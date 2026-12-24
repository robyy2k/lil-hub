package com.lilgoat.jammifytv;
import java.util.*;
/** Logica pura Internet Archive/Prelinger + Addon Pack + legendas.
 Sem rede/Android/segredo. HLS master > MP4<2GB > MP4>=2GB.
 audio_status honesto: pt-BR so confirmado; Prelinger sem PT
 = original; resto unconfirmed. Nunca original vira dublado. */
final class ArchiveCore {
 static final String USER_AGENT="LilHub-Stream/1.0";
 static final long MP4_LIGHT=2_000_000_000L;
 static final int SUB_MAX_BYTES=5*1024*1024;
 static final class FileInfo{String name="",format="";long size=-1;
  FileInfo(String n,String f,Object s){name=n==null?"":n;format=f==null?"":f;size=parseSize(s);}}
 static final class Pick{String name="",kind="",url="",audioStatus="unconfirmed";long size=-1;int priority=99;}
 static long parseSize(Object v){try{if(v==null)return -1;
  if(v instanceof Number)return ((Number)v).longValue();
  String s=String.valueOf(v).trim();if(s.isEmpty())return -1;
  return (long)Double.parseDouble(s);}catch(Exception e){return -1;}}
 static boolean identOk(String id){return id!=null&&id.matches("[A-Za-z0-9][A-Za-z0-9._-]*")&&!id.contains("..");}
 static String encSeg(String s){try{return java.net.URLEncoder.encode(s==null?"":s,"UTF-8").replace("+","%20").replace("%2F","/");}catch(Exception e){return "";}}
 static String downloadUrl(String id,String name){if(!identOk(id)||name==null||name.isEmpty())return "";
  StringBuilder b=new StringBuilder("https://archive.org/download/").append(encSeg(id));
  for(String p:name.split("/")){if(p.isEmpty()||p.equals(".")||p.equals(".."))return "";b.append('/').append(encSeg(p));}
  return b.toString();}
 static int priority(FileInfo f){if(f==null)return 99;String n=f.name.toLowerCase(Locale.ROOT),fmt=f.format.toLowerCase(Locale.ROOT);
  if(n.matches(".*\\.(jpg|jpeg|png|gif|pdf|txt|xml|json|srt|vtt|mp3|ogg|wav)$"))return 99;
  if(n.endsWith(".m3u8")||fmt.contains("hls")){
   // master/index primeiro; playlist comum ainda e HLS valido
   return (n.contains("master")||n.contains("index"))?0:1;}
  if(n.endsWith(".mp4")&&(fmt.contains("mpeg4")||fmt.contains("h.264")||fmt.contains("mp4")||fmt.isEmpty()))
   return (f.size>=0&&f.size<MP4_LIGHT)?2:3;
  return 99;}
 static Pick pick(String id,List<FileInfo> files,Object language,Object audio,Object collection){
  Pick best=null;if(files!=null)for(FileInfo f:files){int p=priority(f);if(p>=99)continue;
   if(best==null||p<best.priority||(p==best.priority&&f.size>=0&&(best.size<0||f.size<best.size))){
    best=new Pick();best.name=f.name;best.size=f.size;best.priority=p;
    best.kind=p<=1?"hls":"mp4";best.url=downloadUrl(id,f.name);}}
  if(best==null||best.url.isEmpty())return null;
  best.audioStatus=audioStatus(language,audio,collection);return best;}
 static void collectLang(Object v,Set<String> out){if(v==null)return;
  if(v instanceof Collection){for(Object x:(Collection<?>)v)collectLang(x,out);return;}
  if(v instanceof Map){Map<?,?>m=(Map<?,?>)v;collectLang(m.get("language"),out);collectLang(m.get("lang"),out);return;}
  for(String s:String.valueOf(v).toLowerCase(Locale.ROOT).split("[,;/| ]+"))if(!s.isEmpty())out.add(s);}
 static boolean isPrelinger(Object c){Set<String>s=new HashSet<>();collectLang(c,s);
  // collection pode vir string ou lista; collectLang cobre os dois
  for(String x:s)if(x.contains("prelinger"))return true;
  return c!=null&&String.valueOf(c).toLowerCase(Locale.ROOT).contains("prelinger");}
 static String audioStatus(Object language,Object audio,Object collection){
  Set<String> langs=new HashSet<>();collectLang(language,langs);collectLang(audio,langs);
  Set<String> pt=new HashSet<>(Arrays.asList("por","pt","pt-br","portuguese","português","portugues","pob"));
  for(String l:langs)if(pt.contains(l))return "pt-BR";
  return isPrelinger(collection)?"original":"unconfirmed";}
 static String audioLabel(String st){return "pt-BR".equals(st)?"Áudio PT-BR confirmado":
  "original".equals(st)?"Áudio original":"Áudio não confirmado";}
 static String searchUrl(String query,int rows){try{return "https://archive.org/advancedsearch.php?q="+
  java.net.URLEncoder.encode(query,"UTF-8")+"&fl[]=identifier&fl[]=title&fl[]=year&fl[]=language&fl[]=collection&sort[]=downloads+desc&rows="+
  Math.max(1,Math.min(50,rows))+"&page=1&output=json";}catch(Exception e){return "";}}
 static final String CLASSICS_QUERY="collection:feature_films AND mediatype:movies";
 static final String CARTOONS_QUERY="collection:prelinger AND mediatype:movies AND subject:(cartoon OR animation)";
 // ---- Addon Pack do usuario ----
 static boolean privateHost(String host){if(host==null)return true;String h=host.toLowerCase(Locale.ROOT);
  if(h.equals("localhost")||h.endsWith(".local")||h.endsWith(".lan"))return true;
  String[]p=h.split("\\.");if(p.length==4){try{int a=Integer.parseInt(p[0]),b=Integer.parseInt(p[1]);
   return a==10||a==127||a==0||(a==192&&b==168)||(a==172&&b>=16&&b<=31)||(a==169&&b==254);}catch(Exception e){}}
  return h.contains(":");} // IPv6 literal: fora do pack
 static String urlError(String raw){if(raw==null||raw.trim().isEmpty())return "URL vazia";
  String u=raw.trim(),low=u.toLowerCase(Locale.ROOT);
  if(low.startsWith("javascript:")||low.startsWith("data:")||low.startsWith("file:"))return "protocolo bloqueado";
  try{java.net.URI uri=new java.net.URI(u);
   if(!"https".equalsIgnoreCase(uri.getScheme()))return "só HTTPS";
   if(uri.getUserInfo()!=null)return "URL com credencial bloqueada";
   if(uri.getHost()==null||privateHost(uri.getHost()))return "host privado/bloqueado";
  }catch(Exception e){return "URL inválida";}return "";}
 static final class PackResult{boolean ok;List<String> errors=new ArrayList<>();String preview="";}
 /** items: lista de mapas {title,year,video:[{url,kind}],subtitles:[{url,language}]} */
 static PackResult validatePack(String packTitle,List<Map<String,Object>> items){
  PackResult r=new PackResult();
  if(items==null||items.isEmpty()){r.errors.add("pacote sem itens");return r;}
  if(items.size()>200)r.errors.add("pacote com itens demais (máx. 200)");
  StringBuilder prev=new StringBuilder(packTitle==null||packTitle.trim().isEmpty()?"Meu pacote":packTitle.trim());
  int shown=0;
  for(int i=0;i<items.size();i++){Map<String,Object>it=items.get(i);
   String title=it==null?"":String.valueOf(it.getOrDefault("title","")).trim();
   if(title.isEmpty())r.errors.add("item "+(i+1)+": falta title");
   Object v=it==null?null:it.get("video");
   if(!(v instanceof List)||((List<?>)v).isEmpty()){r.errors.add("item "+(i+1)+": falta video");continue;}
   for(Object o:(List<?>)v){String url=o instanceof Map?String.valueOf(((Map<?,?>)o).get("url")):String.valueOf(o);
    String e=urlError(url);if(!e.isEmpty())r.errors.add("item "+(i+1)+" video: "+e);}
   Object subs=it.get("subtitles");
   if(subs instanceof List)for(Object o:(List<?>)subs){String url=o instanceof Map?String.valueOf(((Map<?,?>)o).get("url")):String.valueOf(o);
    String e=urlError(url);if(!e.isEmpty())r.errors.add("item "+(i+1)+" legenda: "+e);}
   if(shown<5&&!title.isEmpty()){prev.append("\n• ").append(title);
    Object y=it.get("year");if(y!=null&&!String.valueOf(y).isEmpty())prev.append(" (").append(y).append(")");shown++;}}
  r.ok=r.errors.isEmpty();r.preview=prev.toString();return r;}
 // ---- Legendas OpenSubtitles (chave do usuario/servidor) ----
 static String subtitleState(String apiKey){return apiKey==null||apiKey.trim().isEmpty()?
  "Sem chave do OpenSubtitles: legenda PT-BR indisponível. Cole sua chave em Ajustes > Legendas.":
  "Chave do OpenSubtitles configurada neste aparelho.";}
 static boolean subtitleBytesOk(byte[] data){if(data==null||data.length==0||data.length>SUB_MAX_BYTES)return false;
  try{java.nio.charset.CharsetDecoder d=java.nio.charset.StandardCharsets.UTF_8.newDecoder()
   .onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
   .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT);
   d.decode(java.nio.ByteBuffer.wrap(data));return true;}catch(Exception e){return false;}}
}
