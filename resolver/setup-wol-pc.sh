#!/usr/bin/env bash
# setup-wol-pc.sh - Wake-on-LAN + suspensao por ociosidade no PC (CachyOS/Arch)
#
# O que faz (idempotente: pode rodar de novo sem duplicar nada):
#   1. Detecta a placa de rede CABEADA e mostra o MAC (cole no app em
#      Ajustes -> Musica e resolvedor -> "Wake-on-LAN: MAC do PC").
#   2. Mostra o suporte a Wake-on-LAN (ethtool) e ativa o magic packet
#      (wol g) agora e de forma persistente: servico systemd no boot +
#      hook de resume (alguns drivers resetam ao suspender/acordar).
#   3. Configura suspensao por ociosidade LONGA via logind
#      (IdleAction=suspend, padrao 30 min) p/ economizar energia sem
#      derrubar uso normal: quem estiver usando (ou um video tocando
#      com inibidor de suspensao) nao e interrompido. Desligue com
#      --no-idle ou ajuste com --idle-minutes N.
#   4. Garante o jammify-resolver (servico do usuario) enabled, com
#      Restart=on-failure e linger, p/ ele subir sozinho ao acordar/
#      ligar, mesmo sem login grafico.
#   5. Imprime as instrucoes de BIOS e como reverter cada passo.
#
# Uso:
#   bash setup-wol-pc.sh              # aplica (pede sudo)
#   bash setup-wol-pc.sh --dry-run    # so detecta e mostra, nao muda nada
#   bash setup-wol-pc.sh --idle-minutes 45
#   bash setup-wol-pc.sh --no-idle    # sem suspensao automatica
#   bash setup-wol-pc.sh --iface enp3s0
#
# Requer: cabo de rede conectado no PC (Wi-Fi nao acorda de forma
# confiavel) e Wake-on-LAN ligado na BIOS (instrucoes no fim).
set -euo pipefail

DRY_RUN=0
IDLE_MINUTES=30
USE_IDLE=1
IFACE_OVERRIDE=""

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --no-idle) USE_IDLE=0 ;;
    --idle-minutes) IDLE_MINUTES="${2:?--idle-minutes precisa de um numero}"; shift ;;
    --iface) IFACE_OVERRIDE="${2:?--iface precisa do nome da interface}"; shift ;;
    -h|--help) sed -n '2,32p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "opcao desconhecida: $1 (use --help)" >&2; exit 2 ;;
  esac
  shift
done
case "$IDLE_MINUTES" in
  ''|*[!0-9]*) echo "--idle-minutes deve ser um numero inteiro de minutos" >&2; exit 2 ;;
esac
if [ "$IDLE_MINUTES" -lt 5 ]; then
  echo "AVISO: ociosidade de ${IDLE_MINUTES}min e curta e pode suspender no meio do uso;" >&2
  echo "       o recomendado e 30min ou mais." >&2
fi

say()  { printf '\n== %s\n' "$*"; }
info() { printf '   %s\n' "$*"; }
warn() { printf '   AVISO: %s\n' "$*" >&2; }

# ---------- 1. detectar interface cabeada + MAC ----------
say "Detectando a placa de rede cabeada"
IFACE=""
is_wired() { # ethernet (type 1) e sem diretorio wireless
  [ -d "/sys/class/net/$1" ] || return 1
  [ ! -d "/sys/class/net/$1/wireless" ] || return 1
  [ "$(cat "/sys/class/net/$1/type" 2>/dev/null || echo 0)" = "1" ] || return 1
  case "$1" in lo|docker*|veth*|virbr*|tailscale*|wg*|tun*|tap*) return 1 ;; esac
  return 0
}
has_carrier() { [ "$(cat "/sys/class/net/$1/carrier" 2>/dev/null || echo 0)" = "1" ]; }

if [ -n "$IFACE_OVERRIDE" ]; then
  IFACE="$IFACE_OVERRIDE"
  is_wired "$IFACE" || warn "'$IFACE' nao parece placa cabeada; seguindo mesmo assim (voce forcou)."
else
  # Preferencia: interface da rota padrao, se for cabeada e com cabo.
  DEFAULT_IFACE="$(ip route show default 2>/dev/null | awk '/^default/ {print $5; exit}' || true)"
  if [ -n "${DEFAULT_IFACE:-}" ] && is_wired "$DEFAULT_IFACE" && has_carrier "$DEFAULT_IFACE"; then
    IFACE="$DEFAULT_IFACE"
  else
    for d in /sys/class/net/*; do
      n="$(basename "$d")"
      if is_wired "$n" && has_carrier "$n"; then IFACE="$n"; break; fi
    done
    if [ -z "$IFACE" ]; then
      for d in /sys/class/net/*; do
        n="$(basename "$d")"
        if is_wired "$n"; then IFACE="$n"; break; fi
      done
    fi
  fi
fi

if [ -z "$IFACE" ] || [ ! -d "/sys/class/net/$IFACE" ]; then
  echo "ERRO: nenhuma placa de rede cabeada encontrada." >&2
  echo "Wake-on-LAN confiavel precisa de CABO de rede no PC (Wi-Fi nao serve)." >&2
  echo "Interfaces existentes: $(ls /sys/class/net 2>/dev/null | tr '\n' ' ')" >&2
  exit 1
fi
MAC="$(cat "/sys/class/net/$IFACE/address")"
info "Interface cabeada: $IFACE"
info "MAC do PC:         $MAC   <-- cole este MAC no app"
if has_carrier "$IFACE"; then
  info "Cabo: conectado (carrier=1)"
else
  warn "cabo NAO detectado nesta placa (carrier=0). Conecte o cabo de rede;"
  warn "sem cabo o magic packet nao chega e o PC nao acorda."
fi

# ---------- 2. ethtool: suporte + ativar magic packet ----------
say "Suporte a Wake-on-LAN (ethtool)"
if ! command -v ethtool >/dev/null 2>&1; then
  if [ "$DRY_RUN" = "1" ]; then
    warn "ethtool nao instalado. Instale com: sudo pacman -S ethtool"
  elif command -v pacman >/dev/null 2>&1; then
    info "Instalando ethtool (pacman)..."
    sudo pacman -S --needed --noconfirm ethtool
  else
    echo "ERRO: ethtool nao encontrado e pacman indisponivel. Instale o ethtool e rode de novo." >&2
    exit 1
  fi
fi
if command -v ethtool >/dev/null 2>&1; then
  SUPPORTS="$(ethtool "$IFACE" 2>/dev/null | grep -i 'Supports Wake-on' || true)"
  CURRENT="$(ethtool "$IFACE" 2>/dev/null | grep -i '^\s*Wake-on:' || true)"
  [ -n "$SUPPORTS" ] && info "$SUPPORTS"
  [ -n "$CURRENT" ] && info "$CURRENT"
  case "$SUPPORTS" in
    *g*) info "Magic packet (g) suportado pela placa/driver." ;;
    "")  warn "nao consegui ler o suporte via ethtool (precisa de root em alguns drivers)." ;;
    *)   warn "a placa/driver NAO anuncia magic packet (g). Confira BIOS e driver;" 
         warn "pode ser que o Wake-on-LAN nao funcione neste hardware." ;;
  esac
fi

if [ "$DRY_RUN" = "1" ]; then
  say "Dry-run: nada foi alterado"
  info "Rodando sem --dry-run, este script iria:"
  info "  - sudo ethtool -s $IFACE wol g  (agora e a cada boot/resume)"
  info "  - criar /etc/systemd/system/wol-enable.service + hook de resume"
  if [ "$USE_IDLE" = "1" ]; then
    info "  - suspender apos ${IDLE_MINUTES}min ocioso (logind IdleAction)"
  else
    info "  - (sem suspensao automatica: --no-idle)"
  fi
  info "  - systemctl --user enable jammify-resolver (+ linger)"
  info "MAC p/ o app: $MAC"
  exit 0
fi

# Daqui pra frente muda o sistema: pede sudo uma vez.
sudo -v

say "Ativando magic packet (wol g) em $IFACE"
sudo ethtool -s "$IFACE" wol g
info "Agora: $(ethtool "$IFACE" 2>/dev/null | grep -i '^\s*Wake-on:' | sed 's/^[[:space:]]*//' || echo 'wol g aplicado')"

# Persistente no boot (alguns drivers voltam p/ 'd' a cada boot).
sudo tee /etc/systemd/system/wol-enable.service >/dev/null <<EOF
[Unit]
Description=Wake-on-LAN (magic packet) em $IFACE - Lil Hub
After=network-pre.target
Before=network.target

[Service]
Type=oneshot
ExecStart=/usr/bin/ethtool -s $IFACE wol g
RemainAfterExit=yes

[Install]
WantedBy=multi-user.target
EOF
# E apos acordar de suspensao (driver pode resetar o wol no resume;
# reaplicar no pre-suspend tambem e inofensivo e garante o estado).
sudo tee /usr/lib/systemd/system-sleep/wol-enable >/dev/null <<EOF
#!/bin/sh
# Lil Hub: garante magic packet ligado ao suspender/acordar.
[ "\$1" = "pre" ] || [ "\$1" = "post" ] || exit 0
/usr/bin/ethtool -s $IFACE wol g 2>/dev/null || true
EOF
sudo chmod +x /usr/lib/systemd/system-sleep/wol-enable
sudo systemctl daemon-reload
sudo systemctl enable wol-enable.service >/dev/null
info "Persistente: wol-enable.service (boot) + hook de resume instalados."

# ---------- 3. suspensao por ociosidade (segura, so ocioso longo) ----------
if [ "$USE_IDLE" = "1" ]; then
  say "Suspensao por ociosidade: ${IDLE_MINUTES} min sem uso"
  info "Via logind (IdleAction=suspend). Nao derruba uso normal:"
  info "so suspende apos ${IDLE_MINUTES}min de ociosidade da sessao, e"
  info "inibidores (video tocando, download com systemd-inhibit etc.)"
  info "seguram a suspensao. Acesso remoto/SSH ocioso tambem conta"
  info "como ocioso: se isso atrapalhar, rode de novo com --no-idle"
  info "ou um --idle-minutes maior."
  sudo mkdir -p /etc/systemd/logind.conf.d
  sudo tee /etc/systemd/logind.conf.d/50-lilhub-idle-suspend.conf >/dev/null <<EOF
# Lil Hub: economizar energia - suspender so apos ociosidade longa.
# Reverter: sudo rm /etc/systemd/logind.conf.d/50-lilhub-idle-suspend.conf
[Login]
IdleAction=suspend
IdleActionSec=${IDLE_MINUTES}min
EOF
  info "Gravado em /etc/systemd/logind.conf.d/50-lilhub-idle-suspend.conf"
  info "Vale a partir do proximo boot (nao reinicio o logind agora"
  info "p/ nao arriscar a sua sessao aberta)."
  info "Obs.: alguns ambientes graficos tem a propria economia de"
  info "energia (Configuracoes > Energia): deixe ela coerente (suspender"
  info "em ${IDLE_MINUTES}min ou 'nunca', deixando o logind cuidar)."
else
  say "Suspensao por ociosidade: pulada (--no-idle)"
  if [ -f /etc/systemd/logind.conf.d/50-lilhub-idle-suspend.conf ]; then
    sudo rm -f /etc/systemd/logind.conf.d/50-lilhub-idle-suspend.conf
    info "Removi a configuracao anterior do Lil Hub (vale no proximo boot)."
  fi
fi

# ---------- 4. resolvedor sobe ao acordar/ligar ----------
say "Resolvedor (jammify-resolver) ao acordar"
if systemctl --user cat jammify-resolver.service >/dev/null 2>&1; then
  systemctl --user enable jammify-resolver.service >/dev/null
  # Se o bind no IP do Tailscale perder a corrida com a rede ao
  # acordar/ligar, tenta de novo sozinho em vez de ficar morto.
  mkdir -p "$HOME/.config/systemd/user/jammify-resolver.service.d"
  cat > "$HOME/.config/systemd/user/jammify-resolver.service.d/10-wol.conf" <<'EOF'
# Lil Hub/WoL: sobreviver a corrida com a rede ao acordar/ligar.
[Service]
Restart=on-failure
RestartSec=5
EOF
  systemctl --user daemon-reload
  # Linger: servicos do usuario sobem no boot/WoL sem login grafico.
  if loginctl enable-linger "$USER" 2>/dev/null || sudo loginctl enable-linger "$USER"; then
    info "Linger ligado: o resolvedor sobe mesmo sem login grafico."
  else
    warn "nao consegui ligar o linger; o resolvedor pode so subir apos login."
  fi
  if systemctl --user is-active --quiet jammify-resolver.service; then
    info "jammify-resolver: enabled e rodando."
  else
    systemctl --user start jammify-resolver.service || true
    if systemctl --user is-active --quiet jammify-resolver.service; then
      info "jammify-resolver: enabled e iniciado agora."
    else
      warn "jammify-resolver enabled, mas nao subiu agora."
      warn "Confira: systemctl --user status jammify-resolver"
    fi
  fi
  info "Ao suspender, o servico congela junto e volta ao acordar;"
  info "ao ligar pelo WoL, sobe no boot (enabled + linger)."
else
  warn "servico de usuario 'jammify-resolver' nao encontrado."
  warn "Crie-o como no README (secao Resolvedor) e rode este script de novo;"
  warn "sem ele o PC acorda, mas o app nao acha o /health do resolvedor."
fi

# ---------- 5. resumo + BIOS + como reverter ----------
say "Pronto. No app (TV e celular)"
info "Ajustes -> Musica e resolvedor -> Wake-on-LAN: MAC do PC"
info "  $MAC"
info "Deixe 'Acordar o PC automaticamente' ligado. Em casa o app"
info "acorda direto; fora de casa, configure tambem o relay"
info "(resolver/wol-relay.py num aparelho sempre ligado, via Tailscale)."

say "BIOS/UEFI (faca uma vez, nomes variam por placa-mae)"
info "- Ligue: Wake on LAN / Power On By PCI-E / Resume by LAN Device."
info "- Desligue: ErP / EuP Ready (corta a energia da placa de rede"
info "  com o PC desligado e mata o Wake-on-LAN)."
info "- Cabo de rede conectado; com o PC suspenso/desligado, o LED da"
info "  placa de rede deve continuar aceso/piscando."
info "- Dual-boot com Windows: desligue a Inicializacao Rapida"
info "  (Fast Startup) do Windows, senao acordar do desligamento falha."
info "- Suspender (sleep/S3) acorda mais facil que desligar de vez;"
info "  teste os dois: suspenda e use 'Acordar o PC agora' no app."

say "Como reverter"
info "- WoL persistente: sudo systemctl disable --now wol-enable.service"
info "  sudo rm /etc/systemd/system/wol-enable.service /usr/lib/systemd/system-sleep/wol-enable"
info "  sudo ethtool -s $IFACE wol d"
info "- Suspensao automatica: sudo rm /etc/systemd/logind.conf.d/50-lilhub-idle-suspend.conf"
info "  (vale no proximo boot; ou rode este script com --no-idle)"
info "- Linger: loginctl disable-linger $USER"
