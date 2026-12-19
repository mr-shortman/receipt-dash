#!/usr/bin/env bash
# receipt-dash einrichten und starten: Voraussetzungen prüfen, Hardware erkennen, .env schreiben, Modelle laden,
# Images bauen, Container starten, mit einem Testbon prüfen und per Tailscale (HTTPS) erreichbar machen.
# Mehrfach ausführbar: Vorhandenes (.env-Einträge, geprüfte Modelle) bleibt, Images werden nur neu gebaut, wenn sich etwas geändert hat.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

hilfe() {
  cat <<'EOF'
Aufruf: ./setup.sh [Optionen]

  --nur-pruefen     Nur Voraussetzungen und Hardware prüfen, das gewählte Profil zeigen. Ändert nichts.
  --simulieren      Den Zielserver nachbilden (i7-3770K, 16 GB, GTX 1060 3 GB), siehe compose.sim.yaml.
                    Eigene Einstellungen in .env.sim, Daten in daten-sim/, App auf Port 5191, kein Tailscale.
  --eval            Nach dem Start das ganze Goldset messen (vlm/testdaten und example-receipts), sonst nur den synthetischen Bon.
  --ohne-tailscale  Tailscale nicht einrichten. Die App lauscht dann im LAN (APP_BIND=0.0.0.0).
  -h, --help        Diese Hilfe.

Einstellungen stehen danach in .env (bzw. .env.sim) und gelten auch für `docker compose`. Ein Wert, der dort
schon steht, wird nie überschrieben: VLM_PROFIL, Ordner und Ports lassen sich so vor dem Aufruf festlegen.
EOF
}

NUR_PRUEFEN=0 SIM=0 EVAL=0 TAILSCALE=1
for arg in "$@"; do
  case "$arg" in
    --nur-pruefen) NUR_PRUEFEN=1 ;;
    --simulieren) SIM=1 ;;
    --eval) EVAL=1 ;;
    --ohne-tailscale) TAILSCALE=0 ;;
    -h|--help) hilfe; exit 0 ;;
    *) echo "Unbekannte Option: $arg" >&2; hilfe >&2; exit 2 ;;
  esac
done

# ---------- Ausgabe ----------
schritt() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
ok()      { printf '  \033[32m✓\033[0m %s\n' "$*"; }
info()    { printf '    %s\n' "$*"; }
warnung() { printf '  \033[33m!\033[0m %s\n' "$*"; }
abbruch() { printf '  \033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }

ENV_DATEI=.env
(( SIM )) && ENV_DATEI=.env.sim
(( SIM )) && TAILSCALE=0
dc() { docker compose --env-file "$ENV_DATEI" "$@"; }

# ---------- 1. Voraussetzungen ----------
schritt "Voraussetzungen"
for befehl in docker curl sha256sum; do
  command -v "$befehl" >/dev/null || abbruch "$befehl fehlt."
done
docker info >/dev/null 2>&1 || abbruch "Docker läuft nicht oder dieser Benutzer darf es nicht benutzen (Gruppe docker)."
docker compose version >/dev/null 2>&1 || abbruch "Docker Compose v2 fehlt (Paket docker-compose-plugin)."
ok "Docker $(docker version --format '{{.Server.Version}}'), $(docker compose version --short 2>/dev/null || echo Compose v2)"

command -v nvidia-smi >/dev/null && nvidia-smi -L >/dev/null 2>&1 || abbruch "Kein NVIDIA-Treiber (nvidia-smi). Debian 13: Paket nvidia-driver aus non-free (Treiber 550, kann Pascal)."
CUDA_TREIBER=$(nvidia-smi | grep -oE 'CUDA (UMD )?Version: [0-9.]+' | grep -oE '[0-9.]+$' || echo 0)
if [[ "$(printf '%s\n' 12.4 "$CUDA_TREIBER" | sort -V | head -1)" != 12.4 ]]; then
  abbruch "Der Treiber kann CUDA $CUDA_TREIBER, das Image braucht 12.4 oder neuer."
fi
ok "NVIDIA-Treiber $(nvidia-smi --query-gpu=driver_version --format=csv,noheader | head -1), CUDA bis $CUDA_TREIBER"

if docker info --format '{{json .Runtimes}}' | grep -q nvidia || ls /etc/cdi/nvidia.yaml /var/run/cdi/nvidia.yaml >/dev/null 2>&1; then
  ok "NVIDIA Container Toolkit"
else
  warnung "NVIDIA Container Toolkit fehlt: Container sehen die GPU nicht. Unter Debian:"
  cat <<'EOF'
    curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey | sudo gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg
    curl -fsSL https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list \
      | sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' \
      | sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list
    sudo apt-get update && sudo apt-get install -y nvidia-container-toolkit
    sudo nvidia-ctk runtime configure --runtime=docker && sudo systemctl restart docker
EOF
  info "Arch/CachyOS: sudo pacman -S nvidia-container-toolkit, dann die letzte Zeile oben."
  (( NUR_PRUEFEN )) || exit 1
fi

# ---------- 2. Hardware ----------
schritt "Hardware"
GPU_NAME=$(nvidia-smi --query-gpu=name --format=csv,noheader | head -1)
VRAM_MIB=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | head -1)
CC=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d .)
CPU_NAME=$(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2- | sed 's/^ *//')
KERNE=$(lscpu -p=CORE 2>/dev/null | grep -v '^#' | sort -u | wc -l); (( KERNE > 0 )) || KERNE=$(nproc)
AVX2=0; grep -qw avx2 /proc/cpuinfo && AVX2=1
RAM_GB=$(( $(grep MemTotal /proc/meminfo | grep -oE '[0-9]+') / 1024 / 1024 ))
info "Dieser Rechner: $GPU_NAME ($VRAM_MIB MiB, sm_$CC), $CPU_NAME, $KERNE Kerne, AVX2 $( ((AVX2)) && echo ja || echo nein ), $RAM_GB GB RAM"

CUDA_ARCHS="${CC}-real"
if (( SIM )); then
  # Werte des Zielservers. Gebaut wird zusätzlich für Pascal, damit der Build für die 1060 mitgeprüft wird.
  GPU_NAME="GTX 1060 3 GB (simuliert)"; VRAM_MIB=3072; KERNE=4; AVX2=0; RAM_GB=16
  CUDA_ARCHS="61-real;${CC}-real"
  info "Simuliert:      GTX 1060 3 GB, i7-3770K (4 Kerne, ohne AVX2), 16 GB RAM"
fi

# Profil (SPEC.md Abschnitt 9): Q8 ganz auf der GPU braucht ~2,9 GB VRAM. Bei weniger als 4 GB kommt der Bild-Encoder
# auf die CPU (q8-cpuproj). Das ist langsamer, aber q4-gpu las in der Simulation des Zielservers die echten Bons
# deutlich schlechter (Summe 2/3 statt 3/3, Zeichenfehler 25 % statt 0,4 %). Die Erkennung läuft im Hintergrund.
if (( VRAM_MIB >= 4096 )); then PROFIL=2b-q8-gpu
else PROFIL=2b-q8-cpuproj
fi
ok "Vorgeschlagenes Profil: $PROFIL"

# ---------- 3. Einstellungen ----------
schritt "Einstellungen ($ENV_DATEI)"
wert() { grep -sE "^$1=" "$ENV_DATEI" | tail -1 | cut -d= -f2- | sed 's/^"//; s/"$//'; }
setze() {  # nur, wenn der Schlüssel fehlt
  if grep -qE "^$1=" "$ENV_DATEI"; then info "$1=$(wert "$1") (vorhanden)"
  else printf '%s="%s"\n' "$1" "$2" >> "$ENV_DATEI"; info "$1=$2"
  fi
}
if (( NUR_PRUEFEN )); then
  if [[ -s "$ENV_DATEI" ]]; then info "Vorhanden, VLM_PROFIL=$(wert VLM_PROFIL)"; else info "Noch nicht angelegt"; fi
  echo; ok "Nur geprüft, nichts geändert."; exit 0
fi
touch "$ENV_DATEI"

BENUTZER_UID=${SUDO_UID:-$(id -u)} BENUTZER_GID=${SUDO_GID:-$(id -g)}
if (( SIM )); then
  setze COMPOSE_PROJECT_NAME receipt-dash-sim
  setze COMPOSE_FILE "compose.yaml:compose.sim.yaml"
  setze DATEN_ORDNER ./daten-sim
  setze EINGANG_ORDNER ""
  setze APP_PORT 5191
  setze VLM_PORT_HOST 8092
  setze APP_BIND 127.0.0.1
else
  setze DATEN_ORDNER ./daten
  setze EINGANG_ORDNER ""
  setze APP_PORT 5190
  setze VLM_PORT_HOST 8091
  if (( TAILSCALE )) && command -v tailscale >/dev/null; then setze APP_BIND 127.0.0.1
  else setze APP_BIND 0.0.0.0
  fi
  setze TAILSCALE_HTTPS_PORT 443
fi
setze VLM_PROFIL "$PROFIL"
setze CUDA_ARCHS "$CUDA_ARCHS"
setze MODELLE_ORDNER ./modelle
setze APP_UID "$BENUTZER_UID"
setze APP_GID "$BENUTZER_GID"
(( SIM )) && setze SIM_VRAM_FREI_MIB 2900

ordner_anlegen() {
  mkdir -p "$1"
  [[ -n "${SUDO_UID:-}" ]] && chown "$BENUTZER_UID:$BENUTZER_GID" "$1"
  return 0
}
ordner_anlegen "$(wert DATEN_ORDNER)"
ordner_anlegen "$(wert EINGANG_ORDNER | sed 's/^$/.\/eingang/')"
ordner_anlegen "$(wert MODELLE_ORDNER)"
ordner_anlegen eval/ergebnisse
ok "Ordner angelegt"

# ---------- 4. Modelle ----------
schritt "Modelle (Qwen3-VL-2B-Instruct, offizielle GGUF von Qwen)"
MODELLE=$(wert MODELLE_ORDNER)
QUELLE=https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF/resolve/main
while read -r summe datei; do
  ziel="$MODELLE/$datei"
  if [[ -f "$ziel" ]] && echo "$summe  $ziel" | sha256sum -c --status; then ok "$datei"; continue; fi
  info "Lade $datei …"
  curl -fL --retry 3 -C - --progress-bar -o "$ziel.teil" "$QUELLE/$datei"
  echo "$summe  $ziel.teil" | sha256sum -c --status || { rm -f "$ziel.teil"; abbruch "Prüfsumme von $datei stimmt nicht."; }
  mv "$ziel.teil" "$ziel"
  ok "$datei"
done < modelle.sha256

# ---------- 5. Images ----------
schritt "Images bauen"
info "Das Modell-Image baut llama.cpp mit CUDA ($CUDA_ARCHS). Beim ersten Mal dauert das: auf einem Rechner mit 4 Kernen schätzungsweise 15 bis 30 Minuten."
dc build vlm app
ok "Images gebaut"

# ---------- 6. Starten ----------
schritt "Starten"
vram() { nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits | head -1; }
dc stop vlm >/dev/null 2>&1 || true
if (( SIM )); then
  dc up -d vram-ballast
  for _ in $(seq 30); do [[ "$(dc ps -a --format '{{.State}} {{.Health}}' vram-ballast)" =~ healthy|exited|restarting ]] && break; sleep 2; done
  dc logs vram-ballast | grep -o 'vram-ballast:.*' | sed 's/^/    /'
  [[ "$(dc ps --format '{{.Health}}' vram-ballast)" == healthy ]] || abbruch "VRAM-Ballast läuft nicht (siehe oben)."
fi
VRAM_VORHER=$(vram)
dc up -d vlm app

warte_gesund() {  # Dienst, Sekunden
  local zustand
  for _ in $(seq "$(( $2 / 3 ))"); do
    zustand=$(dc ps -a --format '{{.State}} {{.Health}}' "$1")
    [[ "$zustand" == "running healthy" ]] && return 0
    sleep 3
  done
  warnung "$1 ist nach $2 s nicht bereit ($zustand). Letzte Zeilen:"
  dc logs --tail 25 "$1" | sed 's/^/    /'
  return 1
}
warte_gesund app 60 && ok "App bereit"
if warte_gesund vlm 300; then
  ok "Modell geladen ($(wert VLM_PROFIL)), VRAM +$(( $(vram) - VRAM_VORHER )) MiB"
else
  abbruch "Das Modell startet nicht. Bei zu wenig VRAM: VLM_PROFIL=2b-q4-gpu in $ENV_DATEI und erneut ausführen."
fi

# ---------- 7. Prüfen ----------
schritt "Erkennung prüfen"
spitze_datei=$(mktemp)
echo "$VRAM_VORHER" > "$spitze_datei"
( spitze=$VRAM_VORHER
  while sleep 0.2; do v=$(vram); (( v > spitze )) && { spitze=$v; echo "$v" > "$spitze_datei"; }; done ) &
messung=$!
eval_args=(); (( EVAL )) || eval_args=(--nur synthetisch)
if dc run --rm eval "${eval_args[@]}"; then eval_ok=1; else eval_ok=0; fi
kill "$messung" 2>/dev/null || true
SPITZE=$(( $(cat "$spitze_datei") - VRAM_VORHER )); rm -f "$spitze_datei"
(( eval_ok )) || abbruch "Die Prüfung ist fehlgeschlagen (Ausgabe oben)."
ok "VRAM-Spitze des Modells: $SPITZE MiB (Ziel auf der GTX 1060: unter 2600 MiB)"
(( SIM )) && info "Die Zeiten oben sind eine Untergrenze: die GPU der Simulation ist schneller als die GTX 1060."

# ---------- 8. Erreichbarkeit ----------
schritt "Erreichbarkeit"
APP_PORT=$(wert APP_PORT)
if (( TAILSCALE )) && command -v tailscale >/dev/null; then
  TS_PORT=$(wert TAILSCALE_HTTPS_PORT)
  mit_sudo=(); (( EUID == 0 )) || mit_sudo=(sudo)
  if "${mit_sudo[@]}" tailscale serve --bg --https="$TS_PORT" "http://127.0.0.1:$APP_PORT" >/dev/null; then
    ok "Tailscale (HTTPS, nur im Tailnet):"
    tailscale serve status 2>/dev/null | grep -E '^https://' | sed 's/^/    /' || true
  else
    warnung "tailscale serve ist fehlgeschlagen. Von Hand: sudo tailscale serve --bg --https=$TS_PORT http://127.0.0.1:$APP_PORT"
  fi
else
  ok "App: http://$(wert APP_BIND | sed 's/0.0.0.0/<IP dieses Rechners>/'):$APP_PORT"
  (( SIM )) || info "Ohne HTTPS lässt sich die PWA nicht installieren. Tailscale einrichten und ./setup.sh erneut ausführen."
fi

cat <<EOF

Fertig. Nützlich:
  docker compose --env-file $ENV_DATEI ps                 Zustand
  docker compose --env-file $ENV_DATEI logs -f app        Protokoll
  docker compose --env-file $ENV_DATEI stop vlm           GPU freigeben (bleibt auch nach Neustart aus, bis 'start vlm')
  docker compose --env-file $ENV_DATEI run --rm eval      ganzes Goldset messen
EOF
