#!/usr/bin/env python3
"""Resolvedor do Lil Hub (opcional, auto-hospedado).
  GET /resolve?videoId=ID -> {"url": "http://HOST/stream?videoId=ID"}
  GET /stream?videoId=ID  -> audio de musica (cache local, Range)
  GET /probe?url=URL      -> faixas/duracao de um filme (ffprobe)
  GET /transcode?url=URL&astream=N&start=SEG
                          -> filme em MP4 fragmentado: video copiado,
                             audio convertido p/ AAC estereo (projetores
                             sem decoder AC3/EAC3/DTS tocam com som)
  GET /health             -> {"ok": true, "yt_dlp": "versao", "ffmpeg": true}
Escute so no IP do Tailscale/LAN (--host), nunca na internet publica.
URLs de filme so http/https com host publico de verdade
(ip.is_global: bloqueia privado, loopback, CGNAT 100.64/10 — que
inclui a faixa do Tailscale —, link-local, reservado e multicast).

Token opcional: defina LILHUB_RESOLVER_TOKEN (ou --token) e toda rota
menos /health passa a exigir o cabecalho X-LilHub-Token ou ?token=.
O /resolve devolve a URL do /stream ja com o token, pro player que
nao manda cabecalho. ATENCAO: os apps atuais ainda nao enviam token;
so ligue se o cliente que chama ja mandar (ou atras de um proxy que
injete o cabecalho), senao resolve/probe/transcode param de funcionar.

Limites (variaveis de ambiente):
  LILHUB_RESOLVER_CACHE_MB       teto do cache de audio (padrao 2048)
  LILHUB_RESOLVER_MAX_TRANSCODES transcodes simultaneos (padrao 3;
                                 acima disso, 503 e o app tenta outro
                                 caminho)
"""
import argparse, collections, hashlib, hmac, ipaddress, json, os, re
import socket, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, quote
YTDLP = "yt-dlp"
CACHE_DIR = os.path.expanduser("~/lilhub-resolver/cache")
TOKEN = os.environ.get("LILHUB_RESOLVER_TOKEN", "")
CACHE_MAX_BYTES = max(16, int(os.environ.get(
    "LILHUB_RESOLVER_CACHE_MB", "2048"))) * 1024 * 1024
TRANSCODE_SEM = threading.BoundedSemaphore(max(1, int(os.environ.get(
    "LILHUB_RESOLVER_MAX_TRANSCODES", "3"))))
LOCK = threading.Lock(); DL_LOCKS = {}
VID_RE = re.compile(r"^[A-Za-z0-9_-]{6,20}$")
PROBE_CACHE = collections.OrderedDict()  # LRU, teto abaixo
PROBE_CACHE_MAX = 128
HEALTH_CACHE = {"at": 0.0, "body": None}
UA_PADRAO = "Mozilla/5.0 (X11; Linux x86_64) LilHub/1.0"
# So estes cabecalhos do cliente chegam ao ffmpeg/ffprobe. Host,
# Content-Length, Range e qualquer X-* arbitrario ficam de fora:
# cabecalho injetado com CRLF viraria requisicao forjada no CDN.
HEADERS_OK = {
    "referer": "Referer", "origin": "Origin",
    "user-agent": "User-Agent", "cookie": "Cookie",
    "authorization": "Authorization",
    "accept-language": "Accept-Language",
}

def prune_cache(keep=None):
    """Teto LRU do cache de audio: apaga os menos usados (mtime,
    renovado a cada serve) ate caber. Nunca apaga o `keep`."""
    try:
        entries = []
        total = 0
        for name in os.listdir(CACHE_DIR):
            path = os.path.join(CACHE_DIR, name)
            try:
                st = os.stat(path)
            except OSError:
                continue
            if name.endswith(".part"):
                if time.time() - st.st_mtime > 86400:
                    try: os.remove(path)
                    except OSError: pass
                continue
            if not name.endswith(".audio"):
                continue
            entries.append((st.st_mtime, st.st_size, path))
            total += st.st_size
        entries.sort()  # mais velho primeiro
        for _mtime, size, path in entries:
            if total <= CACHE_MAX_BYTES:
                break
            if keep and os.path.abspath(path) == os.path.abspath(keep):
                continue
            try:
                os.remove(path)
                total -= size
            except OSError:
                pass
    except OSError:
        pass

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
            # Cauda do stderr so no log do servidor, nunca na resposta.
            sys.stderr.write("yt-dlp falhou: %s\n"
                             % (out.stderr.strip()[-300:] or "?"))
            raise RuntimeError("nao consegui baixar o audio")
        os.rename(tmp, path)
        prune_cache(keep=path)
        return path

def check_public_url(url):
    if not url or len(url) > 8192:
        raise ValueError("url invalida")
    u = urlparse(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        raise ValueError("url invalida")
    if u.username or u.password:
        raise ValueError("url invalida")
    # Porta publica qualquer: CDNs de addon (FrostStream etc.) usam
    # portas nao padrao; o que importa e o host ser publico. TODOS os
    # enderecos resolvidos precisam ser globais (um registro misto
    # publico+privado e o truque classico de rebinding). Nota: o
    # ffmpeg resolve de novo ao conectar, entao isto reduz, nao
    # elimina, DNS rebinding — por isso o resolvedor e so LAN/Tailscale.
    try:
        infos = socket.getaddrinfo(u.hostname, None)
    except OSError:
        raise ValueError("host nao resolve")
    if not infos:
        raise ValueError("host nao resolve")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        mapped = getattr(ip, "ipv4_mapped", None)
        if mapped is not None:
            ip = mapped
        if not ip.is_global or ip.is_multicast or ip.is_unspecified:
            raise ValueError("host privado nao permitido")
    return url

def parse_headers(qs):
    raw = (qs.get("headers") or [""])[0]
    if not raw or len(raw) > 8192:
        return None
    try:
        data = json.loads(raw)
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    out = {}
    for k, v in list(data.items())[:16]:
        canon = HEADERS_OK.get(str(k).strip().lower())
        if not canon or not isinstance(v, str):
            continue
        v = v.strip()
        # Sem CRLF/controle: valor de cabecalho e uma linha so.
        if not v or len(v) > 4096 or any(ord(c) < 32 or ord(c) == 127
                                         for c in v):
            continue
        out[canon] = v
    return out or None

def ffmpeg_input_args(headers):
    """Opcoes de entrada compartilhadas: so protocolos de rede
    http/https (nada de file:/concat:/data: via URL ou playlist) e
    cabecalhos ja filtrados pela allowlist."""
    headers = dict(headers or {})
    ua = headers.pop("User-Agent", UA_PADRAO)
    args = ["-protocol_whitelist", "http,https,tcp,tls,crypto",
            "-user_agent", ua]
    if headers:
        args += ["-headers",
                 "".join("%s: %s\r\n" % kv for kv in headers.items())]
    args += ["-reconnect", "1", "-reconnect_streamed", "1",
             "-reconnect_delay_max", "5"]
    return args

def probe(url, headers=None):
    # A chave inclui os cabecalhos: mesmo filme com Referer/Cookie
    # diferente pode responder diferente.
    key = hashlib.sha256(
        (url + "\0" + json.dumps(headers or {}, sort_keys=True))
        .encode()).hexdigest()
    with LOCK:
        hit = PROBE_CACHE.get(key)
        if hit and time.time() - hit[0] < 3600:
            PROBE_CACHE.move_to_end(key)
            return hit[1]
    cmd = (["ffprobe", "-v", "error"] + ffmpeg_input_args(headers)
           + ["-show_streams", "-show_format", "-of", "json", url])
    out = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    if out.returncode != 0:
        sys.stderr.write("ffprobe falhou: %s\n"
                         % (out.stderr.strip()[-300:] or "?"))
        raise RuntimeError("nao consegui ler o filme")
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
    with LOCK:
        PROBE_CACHE[key] = (time.time(), res)
        PROBE_CACHE.move_to_end(key)
        while len(PROBE_CACHE) > PROBE_CACHE_MAX:
            PROBE_CACHE.popitem(last=False)
    return res

def health():
    # Leve: versoes conferidas no maximo a cada 10 min, nao a cada
    # chamada (health e pra monitoramento, nao pra spawnar processo).
    now = time.time()
    with LOCK:
        if HEALTH_CACHE["body"] is not None and now - HEALTH_CACHE["at"] < 600:
            return HEALTH_CACHE["body"]
    try:
        v = subprocess.run([YTDLP, "--version"], capture_output=True,
                           text=True, timeout=5)
        yt = v.stdout.strip()[:64]
    except Exception:
        yt = ""
    try:
        f = subprocess.run(["ffmpeg", "-version"], capture_output=True,
                           text=True, timeout=5)
        ffmpeg_ok = f.returncode == 0
    except Exception:
        ffmpeg_ok = False
    body = {"ok": True, "yt_dlp": yt, "ffmpeg": ffmpeg_ok}
    with LOCK:
        HEALTH_CACHE["at"] = now
        HEALTH_CACHE["body"] = body
    return body

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, fmt, *args):
        # Nunca logar query (pode conter link direto do Real-Debrid).
        sys.stderr.write("%s %s\n" % (self.address_string(), urlparse(self.path).path))
    def send_json(self, obj, code=200):
        body = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def authorized(self, qs):
        if not TOKEN:
            return True
        given = self.headers.get("X-LilHub-Token") \
            or (qs.get("token") or [""])[0]
        return hmac.compare_digest(str(given), TOKEN)
    def do_GET(self):
        u = urlparse(self.path); qs = parse_qs(u.query); vid = (qs.get("videoId") or [""])[0]
        try:
            if u.path == "/health":
                return self.send_json(health())
            if not self.authorized(qs):
                return self.send_json({"error": "nao autorizado"}, 401)
            if u.path in ("/resolve", "/stream"):
                if not VID_RE.match(vid): return self.send_json({"error": "videoId invalido"}, 400)
                if u.path == "/resolve":
                    host = self.headers.get("Host") or "localhost"
                    url = "http://%s/stream?videoId=%s" % (host, vid)
                    if TOKEN:
                        url += "&token=" + quote(TOKEN, safe="")
                    return self.send_json({"url": url})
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
        except ValueError as e:
            # Mensagens nossas, curtas e sem URL/segredo dentro.
            try: self.send_json({"error": str(e)[:120]}, 400)
            except Exception: pass
        except RuntimeError as e:
            try: self.send_json({"error": str(e)[:120]}, 502)
            except Exception: pass
        except Exception:
            sys.stderr.write("erro interno no resolvedor\n")
            try: self.send_json({"error": "erro interno"}, 500)
            except Exception: pass
    def transcode(self, url, astream, start, vcodec, headers=None):
        if not TRANSCODE_SEM.acquire(blocking=False):
            return self.send_json(
                {"error": "transcodes simultaneos no limite"}, 503)
        try:
            return self._transcode(url, astream, start, vcodec, headers)
        finally:
            TRANSCODE_SEM.release()
    def _transcode(self, url, astream, start, vcodec, headers=None):
        cmd = (["ffmpeg", "-hide_banner", "-loglevel", "error"]
               + ffmpeg_input_args(headers))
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
        try: os.utime(path, None)  # LRU: uso recente nao e apagado
        except OSError: pass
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
    ap.add_argument("--token", default="",
                    help="token opcional (ou env LILHUB_RESOLVER_TOKEN); "
                         "vazio = sem token, so LAN/Tailscale")
    a = ap.parse_args(); YTDLP = a.yt_dlp
    if a.token: TOKEN = a.token
    if a.host in ("0.0.0.0", "::"):
        sys.stderr.write(
            "AVISO: escutando em todas as interfaces (%s). O resolvedor "
            "nao foi feito pra internet publica; prefira o IP do "
            "Tailscale/LAN e considere LILHUB_RESOLVER_TOKEN.\n" % a.host)
    print("resolvedor em http://%s:%d" % (a.host, a.port), flush=True)
    ThreadingHTTPServer((a.host, a.port), Handler).serve_forever()
