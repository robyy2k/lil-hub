package com.lilgoat.jammifytv;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.MulticastSocket;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.Charset;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Cast para TVs sem o Lil Hub (Samsung Tizen, LG, Sony etc.)
 * por DLNA/UPnP AVTransport, o protocolo que essas TVs ja
 * trazem de fabrica. Descoberta SSDP na rede local, controle
 * SOAP (tocar/pausar/parar/buscar/volume) e proxy local
 * efemero: a TV recebe so um endereco da rede local com
 * token temporario; a URL assinada e os headers da fonte
 * nunca saem deste aparelho nem vao pra log.
 *
 * Chromecast usa protocolo proprio com TLS e certificado do
 * receptor; sem o SDK do Google Cast ele nao e viavel aqui
 * (e a Samsung do Roberth nem tem Chromecast). AirPlay e
 * proprietario da Apple. DLNA cobre a Samsung e a maioria
 * das smart TVs sem app.
 */
final class LanCast {
    private LanCast() {}

    static final Charset UTF8 = Charset.forName("UTF-8");
    static final String AVT =
        "urn:schemas-upnp-org:service:AVTransport:1";
    static final String RCS =
        "urn:schemas-upnp-org:service:RenderingControl:1";

    static final class Device {
        String name = "TV", manufacturer = "", model = "";
        String udn = "", location = "", host = "";
        String avtControl = "", rcsControl = "";
        String avtType = AVT, rcsType = RCS;
        boolean samsung() {
            return (manufacturer + " " + model + " " + name)
                .toLowerCase(Locale.ROOT).contains("samsung");
        }
        String label() {
            String sub = model.isEmpty() ? manufacturer : model;
            return sub.isEmpty() ? name : name;
        }
        String sub() {
            String s = (manufacturer + " " + model).trim();
            return (s.isEmpty() ? "TV na rede local" : s)
                + " · sem precisar do app";
        }
    }

    static final class Media {
        String url = "";              // upstream (nunca vai pra TV)
        Map<String, String> headers;  // headers da fonte
        String title = "", artist = "", album = "";
        String artUrl = "";           // so capa sem assinatura
        String kind = "video";        // video | audio | image
        long durationMs = 0, posMs = 0;
        boolean playing = true;
        boolean kidsOk = true;
    }

    // ---------- helpers puros (harness) ----------

    static String xmlEsc(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;")
            .replace(">", "&gt;").replace("\"", "&quot;")
            .replace("'", "&apos;");
    }

    static String xmlUnesc(String s) {
        if (s == null) return "";
        return s.replace("&lt;", "<").replace("&gt;", ">")
            .replace("&quot;", "\"").replace("&apos;", "'")
            .replace("&#39;", "'").replace("&amp;", "&");
    }

    static String tag(String xml, String name) {
        if (xml == null) return "";
        Matcher m = Pattern.compile(
            "<(?:[A-Za-z0-9_-]+:)?" + Pattern.quote(name)
                + "(?:\\s[^>]*)?>(.*?)</(?:[A-Za-z0-9_-]+:)?"
                + Pattern.quote(name) + ">",
            Pattern.DOTALL | Pattern.CASE_INSENSITIVE)
            .matcher(xml);
        return m.find() ? xmlUnesc(m.group(1).trim()) : "";
    }

    /** Cabecalhos SSDP -> mapa em minusculas. */
    static Map<String, String> parseSsdp(String text) {
        Map<String, String> out = new HashMap<>();
        if (text == null) return out;
        for (String line : text.split("\r?\n")) {
            int c = line.indexOf(':');
            if (c <= 0) continue;
            out.put(line.substring(0, c).trim()
                    .toLowerCase(Locale.ROOT),
                line.substring(c + 1).trim());
        }
        return out;
    }

    static String resolveUrl(String base, String rel) {
        try {
            if (rel == null || rel.trim().isEmpty()) return "";
            return new URL(new URL(base), rel.trim())
                .toExternalForm();
        } catch (Exception e) { return ""; }
    }

    /**
     * Descricao UPnP da TV -> Device, ou null se nao tiver
     * AVTransport (sem ele nao da pra mandar tocar).
     */
    static Device parseDescription(String location, String xml) {
        if (xml == null || location == null) return null;
        Device d = new Device();
        d.location = location;
        try { d.host = new URL(location).getHost(); }
        catch (Exception e) { return null; }
        d.name = tag(xml, "friendlyName");
        if (d.name.isEmpty()) d.name = "TV";
        d.manufacturer = tag(xml, "manufacturer");
        d.model = tag(xml, "modelName");
        d.udn = tag(xml, "UDN");
        String urlBase = tag(xml, "URLBase");
        String base = urlBase.isEmpty() ? location : urlBase;
        Matcher m = Pattern.compile(
            "<service>(.*?)</service>",
            Pattern.DOTALL | Pattern.CASE_INSENSITIVE)
            .matcher(xml);
        while (m.find()) {
            String svc = m.group(1);
            String type = tag(svc, "serviceType");
            String control = resolveUrl(base,
                tag(svc, "controlURL"));
            if (control.isEmpty()) continue;
            String low = type.toLowerCase(Locale.ROOT);
            if (low.contains(":avtransport:")) {
                d.avtControl = control; d.avtType = type;
            } else if (low.contains(":renderingcontrol:")) {
                d.rcsControl = control; d.rcsType = type;
            }
        }
        return d.avtControl.isEmpty() ? null : d;
    }

    static String mimeOf(String url, String kind) {
        String p = url == null ? "" : url.toLowerCase(Locale.ROOT);
        int q = p.indexOf('?');
        if (q >= 0) p = p.substring(0, q);
        if (p.endsWith(".m3u8"))
            return "application/vnd.apple.mpegurl";
        if (p.endsWith(".mp4") || p.endsWith(".m4v"))
            return "video/mp4";
        if (p.endsWith(".mkv")) return "video/x-matroska";
        if (p.endsWith(".webm")) return "video/webm";
        if (p.endsWith(".mov")) return "video/quicktime";
        if (p.endsWith(".avi")) return "video/x-msvideo";
        if (p.endsWith(".ts") || p.endsWith(".m2ts"))
            return "video/mp2t";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".m4a") || p.endsWith(".aac"))
            return "audio/mp4";
        if (p.endsWith(".ogg") || p.endsWith(".opus"))
            return "audio/ogg";
        if (p.endsWith(".flac")) return "audio/flac";
        if (p.endsWith(".wav")) return "audio/wav";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg"))
            return "image/jpeg";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".webp")) return "image/webp";
        if ("audio".equals(kind)) return "audio/mpeg";
        if ("image".equals(kind)) return "image/jpeg";
        return "video/mp4";
    }

    static String extOf(String mime) {
        if (mime == null) return ".mp4";
        if (mime.contains("mpegurl")) return ".m3u8";
        if (mime.equals("video/x-matroska")) return ".mkv";
        if (mime.equals("video/webm")) return ".webm";
        if (mime.equals("video/quicktime")) return ".mov";
        if (mime.equals("video/mp2t")) return ".ts";
        if (mime.equals("audio/mpeg")) return ".mp3";
        if (mime.equals("audio/mp4")) return ".m4a";
        if (mime.equals("audio/ogg")) return ".ogg";
        if (mime.equals("audio/flac")) return ".flac";
        if (mime.equals("image/png")) return ".png";
        if (mime.startsWith("image/")) return ".jpg";
        return ".mp4";
    }

    /** Formatos que TV DLNA nao toca direto (honesto). */
    static boolean compatible(String url) {
        if (url == null || url.isEmpty()) return false;
        String p = url.toLowerCase(Locale.ROOT);
        int q = p.indexOf('?');
        String path = q >= 0 ? p.substring(0, q) : p;
        if (path.endsWith(".mpd")) return false; // DASH
        return p.startsWith("http://") || p.startsWith("https://")
            || p.startsWith("file:");
    }

    static String upnpClass(String kind) {
        if ("audio".equals(kind))
            return "object.item.audioItem.musicTrack";
        if ("image".equals(kind))
            return "object.item.imageItem.photo";
        return "object.item.videoItem.movie";
    }

    static String fmtDuration(long ms) {
        if (ms <= 0) return "";
        long s = ms / 1000;
        return String.format(Locale.ROOT, "%d:%02d:%02d",
            s / 3600, (s / 60) % 60, s % 60);
    }

    static long parseDuration(String v) {
        if (v == null) return 0;
        String[] p = v.trim().split(":");
        try {
            if (p.length == 3)
                return ((Long.parseLong(p[0]) * 3600)
                    + (Long.parseLong(p[1]) * 60)
                    + (long) Double.parseDouble(p[2])) * 1000;
            if (p.length == 2)
                return ((Long.parseLong(p[0]) * 60)
                    + (long) Double.parseDouble(p[1])) * 1000;
        } catch (Exception ignored) {}
        return 0;
    }

    /** DIDL-Lite que a Samsung/LG leem no SetAVTransportURI. */
    static String didl(Media media, String proxyUrl) {
        String mime = mimeOf(media.url, media.kind);
        StringBuilder b = new StringBuilder();
        b.append("<DIDL-Lite xmlns=\"urn:schemas-upnp-org:")
            .append("metadata-1-0/DIDL-Lite/\" ")
            .append("xmlns:dc=\"http://purl.org/dc/elements/1.1/\" ")
            .append("xmlns:upnp=\"urn:schemas-upnp-org:")
            .append("metadata-1-0/upnp/\">");
        b.append("<item id=\"lilhub-1\" parentID=\"0\" ")
            .append("restricted=\"1\">");
        b.append("<dc:title>").append(xmlEsc(media.title))
            .append("</dc:title>");
        if (!media.artist.isEmpty())
            b.append("<upnp:artist>").append(xmlEsc(media.artist))
                .append("</upnp:artist>");
        if (!media.album.isEmpty())
            b.append("<upnp:album>").append(xmlEsc(media.album))
                .append("</upnp:album>");
        if (media.artUrl != null && !media.artUrl.isEmpty()
                && !signedLike(media.artUrl))
            b.append("<upnp:albumArtURI>")
                .append(xmlEsc(media.artUrl))
                .append("</upnp:albumArtURI>");
        b.append("<upnp:class>").append(upnpClass(media.kind))
            .append("</upnp:class>");
        b.append("<res protocolInfo=\"http-get:*:")
            .append(mime)
            .append(":DLNA.ORG_OP=01;DLNA.ORG_CI=0;")
            .append("DLNA.ORG_FLAGS=01700000000000000000000000000000\"");
        String dur = fmtDuration(media.durationMs);
        if (!dur.isEmpty())
            b.append(" duration=\"").append(dur).append("\"");
        b.append(">").append(xmlEsc(proxyUrl)).append("</res>");
        b.append("</item></DIDL-Lite>");
        return b.toString();
    }

    /** Capa/URL com cara de assinada nao vai pra TV. */
    static boolean signedLike(String url) {
        if (url == null) return true;
        String p = url.toLowerCase(Locale.ROOT);
        return p.contains("token=") || p.contains("signature=")
            || p.contains("sig=") || p.contains("expires=")
            || p.contains("x-amz-") || p.contains("auth=")
            || p.contains("key=") || p.contains("policy=");
    }

    static String soapEnvelope(String serviceType, String action,
            Map<String, String> args) {
        StringBuilder b = new StringBuilder();
        b.append("<?xml version=\"1.0\" encoding=\"utf-8\"?>")
            .append("<s:Envelope xmlns:s=\"http://schemas.")
            .append("xmlsoap.org/soap/envelope/\" ")
            .append("s:encodingStyle=\"http://schemas.xmlsoap.org/")
            .append("soap/encoding/\"><s:Body>");
        b.append("<u:").append(action).append(" xmlns:u=\"")
            .append(xmlEsc(serviceType)).append("\">");
        if (args != null)
            for (Map.Entry<String, String> e : args.entrySet())
                b.append("<").append(e.getKey()).append(">")
                    .append(xmlEsc(e.getValue()))
                    .append("</").append(e.getKey()).append(">");
        b.append("</u:").append(action)
            .append("></s:Body></s:Envelope>");
        return b.toString();
    }

    // ---------- descoberta SSDP ----------

    static List<Device> discover(long timeoutMs) {
        Map<String, String> locations =
            new LinkedHashMap<>();
        MulticastSocket sock = null;
        try {
            sock = new MulticastSocket();
            sock.setReuseAddress(true);
            InetAddress group =
                InetAddress.getByName("239.255.255.250");
            String[] targets = {
                "urn:schemas-upnp-org:device:MediaRenderer:1",
                "urn:schemas-upnp-org:service:AVTransport:1",
                "ssdp:all"};
            for (String st : targets) {
                String req = "M-SEARCH * HTTP/1.1\r\n"
                    + "HOST: 239.255.255.250:1900\r\n"
                    + "MAN: \"ssdp:discover\"\r\n"
                    + "MX: 2\r\nST: " + st + "\r\n\r\n";
                byte[] data = req.getBytes(UTF8);
                try {
                    sock.send(new DatagramPacket(data, data.length,
                        group, 1900));
                } catch (Exception ignored) {}
            }
            long end = System.currentTimeMillis()
                + Math.max(800, timeoutMs);
            byte[] buf = new byte[4096];
            while (System.currentTimeMillis() < end) {
                sock.setSoTimeout((int) Math.max(100,
                    end - System.currentTimeMillis()));
                DatagramPacket pkt =
                    new DatagramPacket(buf, buf.length);
                try { sock.receive(pkt); }
                catch (Exception e) { break; }
                String text = new String(pkt.getData(), 0,
                    pkt.getLength(), UTF8);
                Map<String, String> h = parseSsdp(text);
                String loc = h.get("location");
                if (loc == null || !loc.startsWith("http"))
                    continue;
                // So rede local: descricao de fora nao entra.
                try {
                    String host = new URL(loc).getHost();
                    if (!isPrivateHost(host)) continue;
                } catch (Exception e) { continue; }
                locations.put(loc, loc);
            }
        } catch (Exception ignored) {
        } finally {
            if (sock != null) try { sock.close(); }
                catch (Exception ignored) {}
        }
        List<Device> out = new ArrayList<>();
        Map<String, Boolean> seen = new HashMap<>();
        for (String loc : locations.keySet()) {
            try {
                String xml = httpGetText(loc, 2500);
                Device d = parseDescription(loc, xml);
                if (d == null) continue;
                String key = d.udn.isEmpty()
                    ? d.host + d.avtControl : d.udn;
                if (seen.containsKey(key)) continue;
                seen.put(key, Boolean.TRUE);
                out.add(d);
            } catch (Exception ignored) {}
        }
        Collections.sort(out, new java.util.Comparator<Device>() {
            public int compare(Device x, Device y) {
                if (x.samsung() != y.samsung())
                    return x.samsung() ? -1 : 1;
                return x.name.compareToIgnoreCase(y.name);
            }
        });
        return out;
    }

    static boolean isPrivateHost(String host) {
        if (host == null) return false;
        try {
            InetAddress a = InetAddress.getByName(host);
            return a.isSiteLocalAddress()
                || a.isLoopbackAddress() || a.isLinkLocalAddress();
        } catch (Exception e) { return false; }
    }

    static String httpGetText(String url, int timeoutMs)
            throws Exception {
        HttpURLConnection c = (HttpURLConnection)
            new URL(url).openConnection(java.net.Proxy.NO_PROXY);
        c.setConnectTimeout(timeoutMs);
        c.setReadTimeout(timeoutMs);
        c.setRequestProperty("User-Agent", "LilHub/1.0 DLNA");
        InputStream in = new BufferedInputStream(
            c.getInputStream());
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
            if (out.size() > 512 * 1024) break;
        }
        in.close();
        return new String(out.toByteArray(), UTF8);
    }

    // ---------- controle SOAP ----------

    static String soap(Device d, boolean rendering,
            String action, Map<String, String> args)
            throws Exception {
        String control = rendering ? d.rcsControl : d.avtControl;
        String type = rendering ? d.rcsType : d.avtType;
        if (control == null || control.isEmpty())
            throw new IOException("sem servico");
        byte[] body = soapEnvelope(type, action, args)
            .getBytes(UTF8);
        HttpURLConnection c = (HttpURLConnection)
            new URL(control).openConnection(java.net.Proxy.NO_PROXY);
        c.setConnectTimeout(4000);
        c.setReadTimeout(6000);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setFixedLengthStreamingMode(body.length);
        c.setRequestProperty("Content-Type",
            "text/xml; charset=\"utf-8\"");
        c.setRequestProperty("SOAPAction",
            "\"" + type + "#" + action + "\"");
        c.setRequestProperty("User-Agent", "LilHub/1.0 DLNA");
        OutputStream os = c.getOutputStream();
        os.write(body);
        os.close();
        int code = c.getResponseCode();
        InputStream in = code >= 400 ? c.getErrorStream()
            : c.getInputStream();
        String text = "";
        if (in != null) {
            ByteArrayOutputStream out =
                new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            text = new String(out.toByteArray(), UTF8);
        }
        if (code >= 400)
            throw new IOException("TV recusou (" + code + ") " + tag(text, "errorCode"));
        return text;
    }

    private static Map<String, String> args(String... kv) {
        Map<String, String> m = new LinkedHashMap<>();
        for (int i = 0; i + 1 < kv.length; i += 2)
            m.put(kv[i], kv[i + 1]);
        return m;
    }

    static void play(Device d, Media media, String proxyUrl)
            throws Exception {
        soap(d, false, "SetAVTransportURI", args(
            "InstanceID", "0",
            "CurrentURI", proxyUrl,
            "CurrentURIMetaData", didl(media, proxyUrl)));
        // Samsung as vezes precisa de um respiro entre
        // SetAVTransportURI e Play.
        try { Thread.sleep(d.samsung() ? 350 : 120); }
        catch (InterruptedException ignored) {}
        try {
            soap(d, false, "Play", args(
                "InstanceID", "0", "Speed", "1"));
        } catch (Exception e) {
            // Samsung: 701 no Play as vezes ja esta tocando;
            // 705 = aguardando Allow na TV.
            String state = transportState(d);
            if (!"PLAYING".equals(state)
                    && !"TRANSITIONING".equals(state))
                throw e;
        }
        if (media.posMs > 3000) {
            try { Thread.sleep(600); }
            catch (InterruptedException ignored) {}
            try { seek(d, media.posMs); }
            catch (Exception ignored) {}
        }
        if (!media.playing) {
            try { pause(d); } catch (Exception ignored) {}
        }
    }

    static void resume(Device d) throws Exception {
        soap(d, false, "Play", args(
            "InstanceID", "0", "Speed", "1"));
    }

    static void pause(Device d) throws Exception {
        soap(d, false, "Pause", args("InstanceID", "0"));
    }

    static void stop(Device d) throws Exception {
        soap(d, false, "Stop", args("InstanceID", "0"));
    }

    static void seek(Device d, long posMs) throws Exception {
        soap(d, false, "Seek", args(
            "InstanceID", "0",
            "Unit", "REL_TIME",
            "Target", fmtDuration(Math.max(0, posMs))));
    }

    static void setVolume(Device d, int volume0to100)
            throws Exception {
        int v = Math.max(0, Math.min(100, volume0to100));
        soap(d, true, "SetVolume", args(
            "InstanceID", "0", "Channel", "Master",
            "DesiredVolume", String.valueOf(v)));
    }

    static int getVolume(Device d) {
        try {
            String r = soap(d, true, "GetVolume", args(
                "InstanceID", "0", "Channel", "Master"));
            return Integer.parseInt(tag(r, "CurrentVolume"));
        } catch (Exception e) { return -1; }
    }

    static String transportState(Device d) {
        try {
            String r = soap(d, false, "GetTransportInfo",
                args("InstanceID", "0"));
            return tag(r, "CurrentTransportState");
        } catch (Exception e) { return ""; }
    }

    static long positionMs(Device d) {
        try {
            String r = soap(d, false, "GetPositionInfo",
                args("InstanceID", "0"));
            return parseDuration(tag(r, "RelTime"));
        } catch (Exception e) { return 0; }
    }

    // ---------- proxy local efemero ----------

    /**
     * Serve a midia pra TV sem entregar a URL da fonte.
     * Token aleatorio, validade curta, so o IP da TV escolhida
     * entra, e os enderecos filhos do HLS vao cifrados no
     * caminho. Nada disso e registrado em log.
     */
    static final class Proxy {
        private ServerSocket server;
        private Thread thread;
        // Pool por sessao: stop() encerra de verdade
        // (shutdownNow + fecha sockets em voo); start()
        // recria. Pool final nunca desligado vazava thread
        // e continuava servindo apos troca de conta/perfil.
        private ExecutorService pool;
        private final java.util.Set<Socket> clients =
            Collections.synchronizedSet(
                new java.util.HashSet<Socket>());
        private final SecureRandom random = new SecureRandom();
        private final byte[] key = new byte[32];
        private String token = "";
        private Media media;
        private String allowedIp = "";
        private volatile long expiresAt = 0;
        private volatile boolean on = false;
        private volatile int generation = 0;

        synchronized String start(Media m, String rendererHost)
                throws Exception {
            stopLocked();
            media = m;
            allowedIp = rendererHost == null ? "" : rendererHost;
            random.nextBytes(key);
            byte[] t = new byte[18];
            random.nextBytes(t);
            token = hex(t);
            expiresAt = System.currentTimeMillis()
                + 6L * 60 * 60 * 1000;
            server = new ServerSocket(0);
            on = true;
            generation++;
            final int gen = generation;
            pool = Executors.newCachedThreadPool(
                new java.util.concurrent.ThreadFactory() {
                    public Thread newThread(Runnable r) {
                        Thread t = new Thread(r,
                            "lilhub-lancast-client");
                        t.setDaemon(true);
                        return t;
                    }
                });
            final ExecutorService sessionPool = pool;
            final ServerSocket srv = server;
            thread = new Thread(new Runnable() {
                public void run() {
                    while (on && gen == generation
                            && !srv.isClosed()) {
                        try {
                            final Socket s = srv.accept();
                            clients.add(s);
                            sessionPool.execute(new Runnable() {
                                public void run() {
                                    try { handle(s, gen); }
                                    finally {
                                        clients.remove(s);
                                        try { s.close(); }
                                        catch (Exception ignored) {}
                                    }
                                }
                            });
                        } catch (Exception e) {
                            if (!on || gen != generation) break;
                        }
                    }
                }
            }, "lilhub-lancast");
            thread.setDaemon(true);
            thread.start();
            String ip = localIpFor(rendererHost);
            if (ip.isEmpty()) {
                stopLocked();
                throw new IOException("sem IP local");
            }
            return "http://" + ip + ":" + srv.getLocalPort()
                + "/" + token + "/media"
                + extOf(mimeOf(m.url, m.kind));
        }

        synchronized void stop() { stopLocked(); }

        private void stopLocked() {
            on = false;
            generation++;
            expiresAt = 0;
            token = "";
            media = null;
            allowedIp = "";
            java.util.Arrays.fill(key, (byte) 0);
            if (server != null) {
                try { server.close(); } catch (Exception ignored) {}
                server = null;
            }
            // Corta quem ja esta servindo: socket fechado
            // derruba a copia em voo na hora.
            synchronized (clients) {
                for (Socket s : new ArrayList<>(clients)) {
                    try { s.close(); } catch (Exception ignored) {}
                }
                clients.clear();
            }
            if (pool != null) {
                pool.shutdownNow();
                pool = null;
            }
            if (thread != null) {
                thread.interrupt();
                thread = null;
            }
        }

        private boolean live(int gen) {
            return on && gen == generation && active();
        }

        boolean active() {
            return on && System.currentTimeMillis() < expiresAt;
        }

        private String childPath(String upstream) {
            return "/" + token + "/r/" + encrypt(upstream);
        }

        private String encrypt(String plain) {
            try {
                byte[] iv = new byte[12];
                random.nextBytes(iv);
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.ENCRYPT_MODE,
                    new SecretKeySpec(key, "AES"),
                    new GCMParameterSpec(128, iv));
                byte[] enc = c.doFinal(plain.getBytes(UTF8));
                byte[] all = new byte[iv.length + enc.length];
                System.arraycopy(iv, 0, all, 0, iv.length);
                System.arraycopy(enc, 0, all, iv.length,
                    enc.length);
                return b64url(all);
            } catch (Exception e) { return ""; }
        }

        private String decrypt(String data) {
            try {
                byte[] all = unb64url(data);
                if (all.length < 29) return "";
                byte[] iv = new byte[12];
                System.arraycopy(all, 0, iv, 0, 12);
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.DECRYPT_MODE,
                    new SecretKeySpec(key, "AES"),
                    new GCMParameterSpec(128, iv));
                return new String(c.doFinal(all, 12,
                    all.length - 12), UTF8);
            } catch (Exception e) { return ""; }
        }

        private void handle(Socket s, int gen) {
            try {
                s.setSoTimeout(30000);
                String remote = s.getInetAddress() == null ? ""
                    : s.getInetAddress().getHostAddress();
                BufferedInputStream in =
                    new BufferedInputStream(s.getInputStream());
                String head = readHead(in);
                String[] lines = head.split("\r\n");
                if (lines.length == 0) { s.close(); return; }
                String[] first = lines[0].split(" ");
                if (first.length < 2) { s.close(); return; }
                String method = first[0];
                String path = first[1];
                Map<String, String> req = new HashMap<>();
                for (int i = 1; i < lines.length; i++) {
                    int c = lines[i].indexOf(':');
                    if (c > 0) req.put(lines[i].substring(0, c)
                        .trim().toLowerCase(Locale.ROOT),
                        lines[i].substring(c + 1).trim());
                }
                OutputStream out =
                    new BufferedOutputStream(s.getOutputStream());
                if (!live(gen) || media == null
                        || (!allowedIp.isEmpty()
                            && !allowedIp.equals(remote))) {
                    reply(out, 403, "text/plain", null, method);
                    s.close(); return;
                }
                String upstream = "";
                String prefix = "/" + token + "/";
                if (path.startsWith(prefix + "media")) {
                    upstream = media.url;
                } else if (path.startsWith(prefix + "r/")) {
                    String enc = path.substring(
                        (prefix + "r/").length());
                    int q = enc.indexOf('?');
                    if (q >= 0) enc = enc.substring(0, q);
                    upstream = decrypt(enc);
                }
                if (upstream.isEmpty()
                        || !(upstream.startsWith("http://")
                            || upstream.startsWith("https://")
                            || upstream.startsWith("file:"))) {
                    reply(out, 404, "text/plain", null, method);
                    s.close(); return;
                }
                if (!live(gen)) {
                    reply(out, 403, "text/plain", null, method);
                    s.close(); return;
                }
                if (upstream.startsWith("file:"))
                    serveFile(out, upstream, req, method, gen);
                else
                    serveHttp(out, upstream, req, method,
                        s.getLocalAddress().getHostAddress(),
                        s.getLocalPort(), gen);
                out.flush();
                s.close();
            } catch (Exception ignored) {
                try { s.close(); } catch (Exception ignored2) {}
            }
        }

        // Copia que para na troca de conta/perfil/destroy:
        // geracao mudou ou proxy desligou, corta no meio.
        private void copy(InputStream in, OutputStream out,
                long limit, int gen) throws Exception {
            byte[] buf = new byte[65536];
            long left = limit;
            int n;
            while (live(gen) && (n = in.read(buf, 0,
                    left < 0 ? buf.length
                        : (int) Math.min(buf.length, left))) > 0) {
                out.write(buf, 0, n);
                if (left > 0) {
                    left -= n;
                    if (left <= 0) break;
                }
            }
            out.flush();
        }

        private void serveFile(OutputStream out, String url,
                Map<String, String> req, String method, int gen)
                throws Exception {
            File f = new File(new URL(url).getPath());
            if (!f.isFile()) {
                reply(out, 404, "text/plain", null, method);
                return;
            }
            long len = f.length();
            long[] range = parseRange(req.get("range"), len);
            if (range[2] == 2) { // insatisfazivel
                Map<String, String> h = new LinkedHashMap<>();
                h.put("Content-Range", "bytes */" + len);
                h.put("Content-Length", "0");
                writeHead(out, 416, "text/plain", h);
                return;
            }
            long start = range[0], end = range[1];
            long count = len == 0 ? 0 : end - start + 1;
            Map<String, String> h = new LinkedHashMap<>();
            h.put("Accept-Ranges", "bytes");
            h.put("Content-Length", String.valueOf(count));
            if (range[2] == 1) h.put("Content-Range",
                "bytes " + start + "-" + end + "/" + len);
            writeHead(out, range[2] == 1 ? 206 : 200,
                mimeOf(url, media.kind), h);
            if ("HEAD".equals(method) || count == 0) return;
            FileInputStream fis = new FileInputStream(f);
            long skipped = 0;
            while (skipped < start) {
                long n = fis.skip(start - skipped);
                if (n <= 0) {
                    if (fis.read() < 0) break;
                    n = 1;
                }
                skipped += n;
            }
            copy(fis, out, count, gen);
            fis.close();
        }

        private void serveHttp(OutputStream out, String upstream,
                Map<String, String> req, String method,
                String localIp, int localPort, int gen)
                throws Exception {
            HttpURLConnection c = (HttpURLConnection)
                new URL(upstream).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(30000);
            c.setInstanceFollowRedirects(true);
            c.setRequestMethod(
                "HEAD".equals(method) ? "HEAD" : "GET");
            c.setRequestProperty("User-Agent",
                header(media.headers, "User-Agent",
                    "Mozilla/5.0 (SMART-TV; Linux; Tizen) "
                        + "AppleWebKit/537.36"));
            if (media.headers != null)
                for (Map.Entry<String, String> e
                        : media.headers.entrySet()) {
                    String k = e.getKey();
                    if (k == null || e.getValue() == null) continue;
                    String low = k.toLowerCase(Locale.ROOT);
                    if (low.equals("user-agent")
                            || low.equals("host")
                            || low.equals("range")
                            || low.equals("cookie")
                            || low.equals("authorization"))
                        continue;
                    try { c.setRequestProperty(k, e.getValue()); }
                    catch (Exception ignored) {}
                }
            String range = req.get("range");
            // HLS sem extensao (proxy /play/<id>): so o
            // content-type/corpo dizem. Range nao vai pra
            // upstream sem extensao progressiva conhecida,
            // senao a playlist volta parcial (206) e a
            // reescrita quebra; progressivo conhecido mantem
            // Range (inclusive suffix, que o upstream entende).
            boolean hlsByUrl = mimeOf(upstream, media.kind)
                .contains("mpegurl");
            if (range != null && knownProgressive(upstream))
                c.setRequestProperty("Range", range);
            int code = c.getResponseCode();
            String type = c.getContentType();
            if (type == null || type.isEmpty())
                type = mimeOf(upstream, media.kind);
            boolean hls = hlsByUrl || isHlsContentType(type);
            InputStream in = code >= 400 ? c.getErrorStream()
                : c.getInputStream();
            if (in == null) {
                reply(out, 502, "text/plain", null, method);
                return;
            }
            if (!live(gen)) {
                in.close();
                reply(out, 403, "text/plain", null, method);
                return;
            }
            // Sniff do corpo: playlist com content-type
            // generico (octet-stream/text/plain) tambem
            // reescreve, senao a TV recebe segmento relativo
            // apontando pra fonte assinada.
            java.io.PushbackInputStream pin =
                new java.io.PushbackInputStream(in, 8192);
            if (!hls && code < 400
                    && !"HEAD".equals(method)
                    && !knownProgressive(upstream)) {
                byte[] head = new byte[8192];
                int got = pin.read(head);
                if (got > 0) {
                    pin.unread(head, 0, got);
                    String first = new String(head, 0,
                        Math.min(got, 64), UTF8).trim();
                    if (first.startsWith("#EXTM3U")) hls = true;
                }
            }
            if (hls && code < 400 && !"HEAD".equals(method)) {
                String playlist = readAll(pin);
                String base = c.getURL().toExternalForm();
                String rewritten = rewriteHls(playlist, base,
                    "http://" + localIp + ":" + localPort,
                    new ChildMapper() {
                        public String map(String abs) {
                            return childPath(abs);
                        }
                    });
                byte[] data = rewritten.getBytes(UTF8);
                Map<String, String> h = new LinkedHashMap<>();
                h.put("Content-Length",
                    String.valueOf(data.length));
                h.put("Cache-Control", "no-store");
                writeHead(out, 200,
                    "application/vnd.apple.mpegurl", h);
                out.write(data);
                return;
            }
            Map<String, String> h = new LinkedHashMap<>();
            // HEAD de HLS: tipo normalizado, sem prometer o
            // Content-Length da playlist nao reescrita.
            if (!(hls && "HEAD".equals(method)))
                copyHeader(c, h, "Content-Length");
            copyHeader(c, h, "Content-Range");
            copyHeader(c, h, "Accept-Ranges");
            if (!h.containsKey("Accept-Ranges"))
                h.put("Accept-Ranges", "bytes");
            writeHead(out, code,
                hls ? "application/vnd.apple.mpegurl" : type, h);
            if (!"HEAD".equals(method)) copy(pin, out, -1, gen);
            pin.close();
        }
    }

    /** Content-Type de playlist HLS (sem extensao na URL). */
    static boolean isHlsContentType(String type) {
        if (type == null) return false;
        String t = type.toLowerCase(Locale.ROOT);
        return t.contains("mpegurl")
            || t.contains("application/x-mpegurl")
            || t.contains("audio/x-mpegurl");
    }

    /** Extensao progressiva conhecida: Range pode ir direto. */
    static boolean knownProgressive(String url) {
        String p = url == null ? ""
            : url.toLowerCase(Locale.ROOT);
        int q = p.indexOf('?');
        if (q >= 0) p = p.substring(0, q);
        int f = p.indexOf('#');
        if (f >= 0) p = p.substring(0, f);
        for (String ext : new String[]{".mp4", ".m4v", ".mkv",
                ".webm", ".mov", ".avi", ".ts", ".m2ts",
                ".mp3", ".m4a", ".aac", ".ogg", ".opus",
                ".flac", ".wav", ".jpg", ".jpeg", ".png",
                ".webp"})
            if (p.endsWith(ext)) return true;
        return false;
    }

    interface ChildMapper { String map(String absoluteUrl); }

    /** Reescreve segmentos/chaves/variantes do HLS pro proxy. */
    static String rewriteHls(String playlist, String baseUrl,
            String proxyBase, ChildMapper mapper) {
        StringBuilder out = new StringBuilder();
        for (String line : playlist.split("\n", -1)) {
            String t = line.trim();
            if (t.isEmpty()) { out.append(line).append("\n"); continue; }
            if (t.startsWith("#")) {
                Matcher m = Pattern.compile(
                    "URI=(?:\"([^\"]+)\"|'([^']+)')")
                    .matcher(line);
                StringBuffer sb = new StringBuffer();
                while (m.find()) {
                    String uri = m.group(1) != null
                        ? m.group(1) : m.group(2);
                    String abs = resolveUrl(baseUrl, uri);
                    String rep = abs.isEmpty() ? uri
                        : proxyBase + mapper.map(abs);
                    m.appendReplacement(sb, Matcher.quoteReplacement(
                        "URI=\"" + rep + "\""));
                }
                m.appendTail(sb);
                out.append(sb.toString()).append("\n");
            } else {
                String abs = resolveUrl(baseUrl, t);
                out.append(abs.isEmpty() ? line
                    : proxyBase + mapper.map(abs)).append("\n");
            }
        }
        return out.toString();
    }

    private static String header(Map<String, String> headers,
            String name, String fallback) {
        if (headers != null)
            for (Map.Entry<String, String> e : headers.entrySet())
                if (e.getKey() != null
                        && e.getKey().equalsIgnoreCase(name)
                        && e.getValue() != null
                        && !e.getValue().isEmpty())
                    return e.getValue();
        return fallback;
    }

    private static void copyHeader(HttpURLConnection c,
            Map<String, String> h, String name) {
        String v = c.getHeaderField(name);
        if (v != null && !v.isEmpty()) h.put(name, v);
    }

    /**
     * Range de arquivo local -> {start, end, estado}:
     * estado 0 = inteiro, 1 = parcial (206), 2 =
     * insatisfazivel (416). Suffix "bytes=-N" e os ULTIMOS
     * N bytes (antes servia os primeiros). Multi-range e
     * formato invalido sao ignorados (200 inteiro, como
     * manda o HTTP); inicio alem do fim e 416.
     */
    static long[] parseRange(String range, long len) {
        long last = Math.max(0, len - 1);
        if (range == null || len <= 0
                || !range.trim().toLowerCase(Locale.ROOT)
                    .startsWith("bytes="))
            return new long[]{0, last, 0};
        String spec = range.trim().substring(6).trim();
        if (spec.contains(",")) // multi-range: ignora
            return new long[]{0, last, 0};
        int dash = spec.indexOf('-');
        if (dash < 0) return new long[]{0, last, 0};
        String a = spec.substring(0, dash).trim();
        String b = spec.substring(dash + 1).trim();
        try {
            if (a.isEmpty()) { // suffix
                if (b.isEmpty()) return new long[]{0, last, 0};
                long n = Long.parseLong(b);
                if (n <= 0) return new long[]{0, last, 2};
                return new long[]{Math.max(0, len - n), last, 1};
            }
            long start = Long.parseLong(a);
            if (start < 0) return new long[]{0, last, 0};
            if (start >= len) return new long[]{0, last, 2};
            long end = b.isEmpty() ? last
                : Math.min(Long.parseLong(b), last);
            if (end < start) return new long[]{0, last, 2};
            return new long[]{start, end, 1};
        } catch (Exception e) {
            return new long[]{0, last, 0};
        }
    }

    private static String readHead(InputStream in)
            throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        int matched = 0;
        int b;
        while ((b = in.read()) >= 0) {
            out.write(b);
            if ((matched == 0 || matched == 2) && b == '\r')
                matched++;
            else if ((matched == 1 || matched == 3) && b == '\n')
                matched++;
            else matched = b == '\r' ? 1 : 0;
            if (matched == 4 || out.size() > 16384) break;
        }
        return new String(out.toByteArray(), UTF8);
    }

    private static String readAll(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
            if (out.size() > 4 * 1024 * 1024) break;
        }
        in.close();
        return new String(out.toByteArray(), UTF8);
    }

    private static void copy(InputStream in, OutputStream out,
            long limit) throws Exception {
        byte[] buf = new byte[65536];
        long left = limit;
        int n;
        while ((n = in.read(buf, 0,
                left < 0 ? buf.length
                    : (int) Math.min(buf.length, left))) > 0) {
            out.write(buf, 0, n);
            if (left > 0) {
                left -= n;
                if (left <= 0) break;
            }
        }
        out.flush();
    }

    private static void reply(OutputStream out, int code,
            String type, byte[] body, String method)
            throws Exception {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Content-Length",
            String.valueOf(body == null ? 0 : body.length));
        writeHead(out, code, type, h);
        if (body != null && !"HEAD".equals(method))
            out.write(body);
    }

    private static void writeHead(OutputStream out, int code,
            String type, Map<String, String> headers)
            throws Exception {
        String reason = code == 200 ? "OK"
            : code == 206 ? "Partial Content"
            : code == 403 ? "Forbidden"
            : code == 404 ? "Not Found" : "Error";
        StringBuilder b = new StringBuilder();
        b.append("HTTP/1.1 ").append(code).append(" ")
            .append(reason).append("\r\n");
        b.append("Content-Type: ").append(type).append("\r\n");
        b.append("Connection: close\r\n");
        b.append("Cache-Control: no-store\r\n");
        b.append("transferMode.dlna.org: Streaming\r\n");
        b.append("contentFeatures.dlna.org: ")
            .append("DLNA.ORG_OP=01;DLNA.ORG_CI=0;")
            .append("DLNA.ORG_FLAGS=")
            .append("01700000000000000000000000000000\r\n");
        if (headers != null)
            for (Map.Entry<String, String> e : headers.entrySet())
                b.append(e.getKey()).append(": ")
                    .append(e.getValue()).append("\r\n");
        b.append("\r\n");
        out.write(b.toString().getBytes(UTF8));
    }

    static String localIpFor(String remoteHost) {
        try {
            InetAddress remote = remoteHost == null
                || remoteHost.isEmpty() ? null
                : InetAddress.getByName(remoteHost);
            String fallback = "";
            Enumeration<NetworkInterface> ifs =
                NetworkInterface.getNetworkInterfaces();
            while (ifs.hasMoreElements()) {
                NetworkInterface ni = ifs.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                Enumeration<InetAddress> addrs =
                    ni.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress a = addrs.nextElement();
                    if (!(a instanceof Inet4Address)
                            || !a.isSiteLocalAddress()) continue;
                    String ip = a.getHostAddress();
                    if (fallback.isEmpty()) fallback = ip;
                    if (remote != null && sameSubnet24(
                            ip, remote.getHostAddress()))
                        return ip;
                }
            }
            if (fallback.isEmpty() && remote != null
                    && remote.isLoopbackAddress())
                return "127.0.0.1";
            return fallback;
        } catch (Exception e) { return ""; }
    }

    private static boolean sameSubnet24(String a, String b) {
        if (a == null || b == null) return false;
        int da = a.lastIndexOf('.'), db = b.lastIndexOf('.');
        return da > 0 && db > 0
            && a.substring(0, da).equals(b.substring(0, db));
    }

    private static String hex(byte[] data) {
        StringBuilder b = new StringBuilder();
        for (byte x : data)
            b.append(String.format(Locale.ROOT, "%02x", x & 0xff));
        return b.toString();
    }

    private static final String B64 =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

    static String b64url(byte[] data) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < data.length; i += 3) {
            int n = Math.min(3, data.length - i);
            int v = (data[i] & 0xff) << 16;
            if (n > 1) v |= (data[i + 1] & 0xff) << 8;
            if (n > 2) v |= data[i + 2] & 0xff;
            b.append(B64.charAt((v >> 18) & 63));
            b.append(B64.charAt((v >> 12) & 63));
            if (n > 1) b.append(B64.charAt((v >> 6) & 63));
            if (n > 2) b.append(B64.charAt(v & 63));
        }
        return b.toString();
    }

    static byte[] unb64url(String s) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        int val = 0, bits = 0;
        for (int i = 0; i < s.length(); i++) {
            int idx = B64.indexOf(s.charAt(i));
            if (idx < 0) continue;
            val = (val << 6) | idx;
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                out.write((val >> bits) & 0xff);
            }
        }
        return out.toByteArray();
    }
}
