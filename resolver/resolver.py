#!/usr/bin/env python3
"""Resolvedor do Jammify TV (opcional, auto-hospedado).
  GET /resolve?videoId=ID -> {"url": "http://HOST/stream?videoId=ID"}
  GET /stream?videoId=ID  -> audio de musica (cache local, Range)
  GET /probe?url=URL      -> faixas/duracao de um filme (ffprobe)
  GET /transcode?url=URL&astream=N&start=SEG
                          -> filme em MP4 fragmentado: video copiado,
                             audio convertido p/ AAC estereo (projetores
                             sem decoder AC3/EAC3/DTS tocam com som)
  GET /health             -> {"ok": true, "yt_dlp": "versao", "ffmpeg": true}
Escute so no IP do Tailscale/LAN (--host), nunca na internet publica.
URLs de filme so http/https publicas (sem IP privado/loopback).
"""
import argparse, hashlib, ipaddress, json, os, re, socket, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
YTDLP = "yt-dlp"
CACHE_DIR = os.path.expanduser("~/jammify-resolver/cache")
LOCK = threading.Lock(); DL_LOCKS = {}
VID_RE = re.compile(r"^[A-Za-z0-9_-]{6,20}$")
PROBE_CACHE = {}

def cached_file(video_id):
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, video_id + ".audio")
    if os.path.exists(path) and os.path.getsize(path) > 100000: return path
    with LOCK: lock = DL_LOCKS.setdefault(video_id, threading.Lock())
    with lock:
        if os.path.exists(path) and os.path.getsize(path) > 100000: return path
        tmp = path + ".part"
        cmd = [YTDLP, "--js-runtimes", "node", "--no-playlist", "--no-warnings",
               "-f", "140/251/139/bestaudio", "-o", tmp,
               "https://www.youtube.com/watch?v=" + video_id]
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
        if out.returncode != 0 or not os.path.exists(tmp):
            raise RuntimeError("yt-dlp download falhou: " + (out.stderr.strip()[-300:] or "?"))
        os.rename(tmp, path); return path

def check_public_url(url):
    u = urlparse(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        raise ValueError("url invalida")
    # Porta publica qualquer: CDNs de addon (FrostStream etc.) usam
    # portas nao padrao; o que importa e o host ser publico.
    for info in socket.getaddrinfo(u.hostname, None):
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise ValueError("host privado nao permitido")
    return url

def probe(url, headers=None):
    key = hashlib.sha256(url.encode()).hexdigest()
    hit = PROBE_CACHE.get(key)
    if hit and time.time() - hit[0] < 3600:
        return hit[1]
    cmd = ["ffprobe", "-v", "error",
           "-user_agent", "Mozilla/5.0 (X11; Linux x86_64) JammifyTV/1.0"]
    if headers:
        cmd += ["-headers", "".join("%s: %s\r\n" % kv for kv in headers.items())]
    cmd += [
           "-reconnect", "1", "-reconnect_streamed", "1",
           "-reconnect_delay_max", "5",
           "-show_streams", "-show_format", "-of", "json", url]
    out = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    if out.returncode != 0:
        raise RuntimeError("ffprobe falhou: " + (out.stderr.strip()[-160:] or "?"))
    data = json.loads(out.stdout or "{}")
    streams = []
    for st in data.get("streams", []):
        tags = st.get("tags") or {}
        streams.append({
            "index": st.get("index"), "type": st.get("codec_type"),
            "codec": st.get("codec_name"), "channels": st.get("channels"),
            "lang": (tags.get("language") or "").lower(),
            "title": tags.get("title") or "",
            "width": st.get("width"), "height": st.get("height"),
        })
    try:
        dur = float((data.get("format") or {}).get("duration") or 0)
    except Exception:
        dur = 0
    res = {"ok": True, "duration": dur, "streams": streams}
    PROBE_CACHE[key] = (time.time(), res)
    return res

def parse_headers(qs):
    raw = (qs.get("headers") or [""])[0]
    if not raw:
        return None
    try:
        data = json.loads(raw)
        if isinstance(data, dict):
            return {str(k): str(v) for k, v in data.items()
                    if k.lower() not in ("host", "content-length")}
    except Exception:
        pass
    return None

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, fmt, *args):
        # Nunca logar query (pode conter link direto do Real-Debrid).
        sys.stderr.write("%s %s\n" % (self.address_string(), urlparse(self.path).path))
    def send_json(self, obj, code=200):
        body = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        u = urlparse(self.path); qs = parse_qs(u.query); vid = (qs.get("videoId") or [""])[0]
        try:
            if u.path == "/health":
                v = subprocess.run([YTDLP, "--version"], capture_output=True, text=True, timeout=15)
                f = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True, timeout=15)
                return self.send_json({"ok": True, "yt_dlp": v.stdout.strip(),
                                       "ffmpeg": f.returncode == 0})
            if u.path in ("/resolve", "/stream"):
                if not VID_RE.match(vid): return self.send_json({"error": "videoId invalido"}, 400)
                if u.path == "/resolve":
                    host = self.headers.get("Host") or "localhost"
                    return self.send_json({"url": "http://%s/stream?videoId=%s" % (host, vid)})
                return self.serve(vid)
            if u.path == "/probe":
                url = check_public_url((qs.get("url") or [""])[0])
                return self.send_json(probe(url, parse_headers(qs)))
            if u.path == "/transcode":
                url = check_public_url((qs.get("url") or [""])[0])
                astream = int((qs.get("astream") or ["-1"])[0])
                start = max(0.0, float((qs.get("start") or ["0"])[0]))
                vcodec = (qs.get("vcodec") or [""])[0]
                return self.transcode(url, astream, start, vcodec, parse_headers(qs))
            return self.send_json({"error": "rota desconhecida"}, 404)
        except Exception as e:
            try: self.send_json({"error": str(e)[:300]}, 502)
            except Exception: pass
    def transcode(self, url, astream, start, vcodec, headers=None):
        cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error",
               "-user_agent", "Mozilla/5.0 (X11; Linux x86_64) JammifyTV/1.0",
               "-reconnect", "1", "-reconnect_streamed", "1",
               "-reconnect_delay_max", "5"]
        if headers:
            cmd += ["-headers", "".join("%s: %s\r\n" % kv for kv in headers.items())]
        if start > 0:
            cmd += ["-ss", "%.3f" % start]
        cmd += ["-i", url, "-map", "0:v:0"]
        if astream >= 0:
            cmd += ["-map", "0:%d" % astream]
        else:
            cmd += ["-map", "0:a:0"]
        cmd += ["-c:v", "copy"]
        if vcodec in ("hevc", "h265"):
            cmd += ["-tag:v", "hvc1"]
        cmd += ["-c:a", "aac", "-ac", "2", "-b:a", "192k",
                "-af", "aresample=async=1",
                "-avoid_negative_ts", "make_zero",
                "-movflags", "frag_keyframe+empty_moov+default_base_moof",
                "-frag_duration", "1000000",
                "-f", "mp4", "pipe:1"]
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        err_tail = []
        def drain_err():
            try:
                for line in proc.stderr:
                    err_tail.append(line.decode(errors="replace").strip())
                    del err_tail[:-5]
            except Exception:
                pass
        threading.Thread(target=drain_err, daemon=True).start()
        try:
            # Primeiro pedaco pequeno: manda os headers logo, senao o
            # player estoura o timeout de conexao esperando 64KB num
            # seek remoto (continuar de onde parou).
            first = proc.stdout.read(16384)
            if not first:
                proc.kill()
                sys.stderr.write("transcode falhou: %s\n" % " | ".join(err_tail)[-300:])
                return self.send_json({"error": "ffmpeg nao gerou video"}, 502)
            self.send_response(200)
            self.send_header("Content-Type", "video/mp4")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.end_headers()
            self.close_connection = True
            self.wfile.write(first)
            while True:
                chunk = proc.stdout.read(65536)
                if not chunk:
                    break
                self.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            try:
                proc.kill()
            except Exception:
                pass
    def serve(self, vid):
        path = cached_file(vid); size = os.path.getsize(path)
        start, end, code = 0, size - 1, 200
        m = re.match(r"bytes=(\d+)-(\d*)", self.headers.get("Range") or "")
        if m:
            start = int(m.group(1))
            if m.group(2): end = min(int(m.group(2)), size - 1)
            if start > end: self.send_response(416); self.end_headers(); return
            code = 206
        self.send_response(code); self.send_header("Content-Type", "audio/mp4")
        self.send_header("Accept-Ranges", "bytes"); self.send_header("Content-Length", str(end - start + 1))
        if code == 206: self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
        self.end_headers()
        with open(path, "rb") as f:
            f.seek(start); remaining = end - start + 1
            while remaining > 0:
                chunk = f.read(min(65536, remaining))
                if not chunk: break
                self.wfile.write(chunk); remaining -= len(chunk)
if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8797); ap.add_argument("--yt-dlp", default="yt-dlp")
    a = ap.parse_args(); YTDLP = a.yt_dlp
    print("resolvedor em http://%s:%d" % (a.host, a.port), flush=True)
    ThreadingHTTPServer((a.host, a.port), Handler).serve_forever()
