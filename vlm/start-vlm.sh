#!/bin/bash
# Qwen3-VL als OpenAI-kompatibler Server für receipt-dash (llama-server aus llama.cpp).
#
# Profil wählen mit VLM_PROFIL (SPEC.md Abschnitt 9 und 15):
#   2b-q8-cpuproj  Qwen3-VL-2B Q8_0 auf der GPU, Bild-Encoder auf der CPU. VRAM-Spitze rund 2,3 GB.
#   2b-q4-gpu      Qwen3-VL-2B Q4_K_M, alles auf der GPU. Rund 2,2 GB, liest Text ungenauer.
#   2b-q8-gpu      Qwen3-VL-2B Q8_0, alles auf der GPU. Rund 2,9 GB: für eine 3-GB-Karte zu knapp.
#   4b-q4-teil     Qwen3-VL-4B Q4_K_M, Bild-Encoder auf der CPU, VLM_GPU_SCHICHTEN Schichten auf der GPU (Rest CPU).
#   4b-q8-gpu      Qwen3-VL-4B Q8_0, alles auf der GPU (ab rund 6 GB VRAM).
#   8b-q4-teil     Qwen3-VL-8B Q4_K_M wie 4b-q4-teil.
# Die alten Namen q8-cpuproj, q4-gpu und q8-gpu gelten weiter für das 2B-Modell.
# Einzelne Werte lassen sich überschreiben: VLM_GPU_SCHICHTEN, VLM_KONTEXT.
set -euo pipefail
MODELLE=${VLM_MODELLE:-$HOME/models}
SERVER=${LLAMA_SERVER:-$HOME/llama.cpp/build/bin/llama-server}
PORT=${VLM_PORT:-8091}
HOST=${VLM_HOST:-127.0.0.1}

PROFIL=${VLM_PROFIL:-2b-q8-cpuproj}
case "$PROFIL" in
  q8-cpuproj) PROFIL=2b-q8-cpuproj ;;
  q4-gpu) PROFIL=2b-q4-gpu ;;
  q8-gpu) PROFIL=2b-q8-gpu ;;
esac
GROESSE=${PROFIL%%-*}; GROESSE=${GROESSE^^}           # 2B, 4B, 8B
case "$PROFIL" in
  *-q8-cpuproj) QUANT=Q8_0;   SCHICHTEN=99; EXTRA=(--no-mmproj-offload) ;;
  *-q4-gpu)     QUANT=Q4_K_M; SCHICHTEN=99; EXTRA=() ;;
  *-q8-gpu)     QUANT=Q8_0;   SCHICHTEN=99; EXTRA=() ;;
  *-q4-teil)    QUANT=Q4_K_M; SCHICHTEN=${VLM_GPU_SCHICHTEN:-20}; EXTRA=(--no-mmproj-offload) ;;
  *) echo "Unbekanntes VLM_PROFIL: $VLM_PROFIL" >&2; exit 1 ;;
esac
SCHICHTEN=${VLM_GPU_SCHICHTEN:-$SCHICHTEN}

# Dateien liegen direkt in $MODELLE oder im Unterordner des offiziellen Repos (Qwen3-VL-2B-Instruct-GGUF …)
finde() {
  for d in "$MODELLE" "$MODELLE/Qwen3-VL-$GROESSE-Instruct-GGUF"; do
    [[ -f "$d/$1" ]] && { echo "$d/$1"; return; }
  done
  echo "Modelldatei $1 fehlt unter $MODELLE" >&2; exit 1
}
MODELL=$(finde "Qwen3VL-$GROESSE-Instruct-$QUANT.gguf")
MMPROJ=$(finde "mmproj-Qwen3VL-$GROESSE-Instruct-Q8_0.gguf")

exec "$SERVER" -m "$MODELL" --mmproj "$MMPROJ" "${EXTRA[@]}" \
  -ngl "$SCHICHTEN" -c "${VLM_KONTEXT:-4096}" -np 1 -fa on --fit off \
  -ctk q8_0 -ctv q8_0 \
  --image-max-tokens 1280 \
  --host "$HOST" --port "$PORT" "$@"
