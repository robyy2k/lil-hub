#!/usr/bin/env python3
"""Relay Wake-on-LAN do Lil Hub (opcional, p/ acordar o PC de fora de casa).

Magic packet e broadcast na rede local: nao atravessa a internet.
Este relay roda num aparelho SEMPRE LIGADO dentro de casa (Raspberry
Pi, mini-PC, celular velho com Termux, roteador com Python...) e o
app chama a URL dele (de preferencia via Tailscale); ele dispara o
pacote na LAN e o PC acorda.

Uso:
  WOL_MAC=AA:BB:CC:DD:EE:FF WOL_RELAY_TOKEN=um-segredo-seu \\
      python3 wol-relay.py --host <IP-do-Tailscale-deste-aparelho> --port 8798

  # ou: python3 wol-relay.py --mac AA:BB:CC:DD:EE:FF --host <IP> --port 8798
  #     (token continua vindo do ambiente WOL_RELAY_TOKEN, p/ nao
  #      aparecer na lista de processos)

No app: Ajustes -> Musica e resolvedor -> Relay Wake-on-LAN (URL):
  http://<IP>:8798/wake?token=um-segredo-seu

Rotas:
  GET /wake[?token=...]  -> envia o magic packet (3x) e responde {"ok": true}
  GET /health            -> {"ok": true} (sem disparar nada)

Seguranca:
  - Escute SO num IP privado (Tailscale ou LAN), nunca na internet
    publica. O padrao e 127.0.0.1; passe --host de proposito.
  - Com WOL_RELAY_TOKEN definido, /wake exige ?token=... ou o header
    X-WOL-Token (comparacao em tempo constante). Sem token, qualquer
    um que alcance a porta acorda o PC: so aceite isso dentro do
    Tailscale/LAN confiavel.
  - Rate limit: no maximo 1 disparo a cada 10s.
  - Nenhum MAC/segredo vem embutido: MAC por --mac/WOL_MAC, token
    so pelo ambiente. O log nunca imprime a query (token).
"""
import argparse
import hmac
import json
import os
import re
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

MAC = None          # bytes de 6
TOKEN = ""          # vazio = sem token (so rede privada confiavel)
EXTRA_BROADCAST = ""  # broadcast dirigido extra (ex.: 192.168.1.255)
LAST_WAKE = [0.0]
LOCK = threading.Lock()
MIN_INTERVAL = 10.0  # segundos entre disparos


def parse_mac(raw):
    hexpart = re.sub(r"[:\-.\s]", "", (raw or "").strip())
    if len(hexpart) != 12:
        return None
    try:
        mac = bytes(int(hexpart[i:i + 2], 16) for i in range(0, 12, 2))
    except ValueError:
        return None
    if mac in (b"\x00" * 6, b"\xff" * 6):
        return None
    return mac


def broadcast_targets():
    targets = {"255.255.255.255"}
    if EXTRA_BROADCAST:
        targets.add(EXTRA_BROADCAST)
    # Broadcast dirigido da rede local (assume /24, o comum em casa):
    # descobre o IP local sem enviar nada (connect UDP nao transmite).
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        probe.connect(("8.8.8.8", 80))
        local_ip = probe.getsockname()[0]
        probe.close()
        if not local_ip.startswith("127."):
            targets.add(local_ip.rsplit(".", 1)[0] + ".255")
    except OSError:
        pass
    return sorted(targets)


def send_magic_packet(mac):
    packet = b"\xff" * 6 + mac * 16
    sent = 0
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for _ in range(3):
            for target in broadcast_targets():
                try:
                    sock.sendto(packet, (target, 9))
                    sent += 1
                except OSError as e:
                    sys.stderr.write("wol-relay: envio p/ %s falhou: %s\n" % (target, e))
            time.sleep(0.3)
    finally:
        sock.close()
    return sent


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        # Nunca logar a query: ela pode conter o token.
        sys.stderr.write("%s %s\n" % (self.address_string(), urlparse(self.path).path))

    def send_json(self, obj, code=200):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def token_ok(self, qs):
        if not TOKEN:
            return True
        given = (qs.get("token") or [""])[0] or self.headers.get("X-WOL-Token") or ""
        return hmac.compare_digest(given, TOKEN)

    def do_GET(self):
        u = urlparse(self.path)
        qs = parse_qs(u.query)
        try:
            if u.path == "/health":
                return self.send_json({"ok": True})
            if u.path != "/wake":
                return self.send_json({"error": "rota desconhecida"}, 404)
            if not self.token_ok(qs):
                return self.send_json({"error": "token invalido"}, 401)
            with LOCK:
                now = time.time()
                if now - LAST_WAKE[0] < MIN_INTERVAL:
                    return self.send_json(
                        {"ok": True, "throttled": True,
                         "retry_after_s": round(MIN_INTERVAL - (now - LAST_WAKE[0]), 1)})
                LAST_WAKE[0] = now
            sent = send_magic_packet(MAC)
            if sent == 0:
                return self.send_json({"error": "nenhum pacote saiu"}, 502)
            return self.send_json({"ok": True, "sent": sent})
        except Exception as e:  # nao derrubar o relay por um pedido ruim
            try:
                self.send_json({"error": str(e)[:200]}, 502)
            except Exception:
                pass


def main():
    global MAC, TOKEN, EXTRA_BROADCAST
    ap = argparse.ArgumentParser(description="Relay Wake-on-LAN do Lil Hub")
    ap.add_argument("--mac", default=os.environ.get("WOL_MAC", ""),
                    help="MAC da placa cabeada do PC (ou ambiente WOL_MAC)")
    ap.add_argument("--host", default="127.0.0.1",
                    help="IP p/ escutar: use o IP do Tailscale/LAN deste "
                         "aparelho (padrao 127.0.0.1, so local)")
    ap.add_argument("--port", type=int, default=8798)
    ap.add_argument("--broadcast", default=os.environ.get("WOL_BROADCAST", ""),
                    help="broadcast dirigido extra, ex.: 192.168.1.255 "
                         "(ou ambiente WOL_BROADCAST)")
    args = ap.parse_args()

    MAC = parse_mac(args.mac)
    if MAC is None:
        sys.stderr.write(
            "erro: MAC invalido/ausente. Passe --mac AA:BB:CC:DD:EE:FF "
            "ou defina WOL_MAC (o setup-wol-pc.sh mostra o MAC no PC).\n")
        return 2
    TOKEN = os.environ.get("WOL_RELAY_TOKEN", "")
    EXTRA_BROADCAST = args.broadcast.strip()

    if not TOKEN:
        sys.stderr.write(
            "AVISO: WOL_RELAY_TOKEN nao definido: quem alcancar esta porta "
            "acorda o PC. Escute so no Tailscale/LAN confiavel.\n")
    print("relay Wake-on-LAN em http://%s:%d/wake (broadcast: %s)"
          % (args.host, args.port, ", ".join(broadcast_targets())), flush=True)
    ThreadingHTTPServer((args.host, args.port), Handler).serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
