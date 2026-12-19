#!/bin/bash
# Qwen3-VL-2B als OpenAI-kompatibler Server für receipt-dash.
# Profil wählen mit VLM_PROFIL:
#   q8-cpuproj (Standard)  Sprachteil Q8_0 auf der GPU, Bild-Encoder auf der CPU. Spitze rund 2,26 GB VRAM.
#   q4-gpu                 Sprachteil Q4_K_M, alles auf der GPU. Spitze rund 2,23 GB, schneller, etwas ungenauer abgeschrieben.
#   q8-gpu                 Alles Q8_0 auf der GPU. Spitze rund 2,92 GB: für eine 3-GB-Karte zu knapp.
# Gemessen am 19.12.2026 auf einer RTX 3060, siehe SPEC.md Abschnitt 9.
set -euo pipefail
MODELLE=${VLM_MODELLE:-$HOME/models/Qwen3-VL-2B-Instruct-GGUF}
SERVER=${LLAMA_SERVER:-$HOME/llama.cpp/build/bin/llama-server}
PORT=${VLM_PORT:-8091}
HOST=${VLM_HOST:-127.0.0.1}
MMPROJ="$MODELLE/mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf"

case "${VLM_PROFIL:-q8-cpuproj}" in
  q8-cpuproj) MODELL="$MODELLE/Qwen3VL-2B-Instruct-Q8_0.gguf";   EXTRA=(--no-mmproj-offload) ;;
  q4-gpu)     MODELL="$MODELLE/Qwen3VL-2B-Instruct-Q4_K_M.gguf"; EXTRA=() ;;
  q8-gpu)     MODELL="$MODELLE/Qwen3VL-2B-Instruct-Q8_0.gguf";   EXTRA=() ;;
  *) echo "Unbekanntes VLM_PROFIL: $VLM_PROFIL" >&2; exit 1 ;;
esac

exec "$SERVER" -m "$MODELL" --mmproj "$MMPROJ" "${EXTRA[@]}" \
  -ngl 99 -c 4096 -np 1 -fa on --fit off \
  -ctk q8_0 -ctv q8_0 \
  --image-max-tokens 1280 \
  --host "$HOST" --port "$PORT" "$@"
