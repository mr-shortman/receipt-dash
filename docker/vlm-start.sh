#!/bin/bash
# Einstieg des vlm-Containers. llama.cpp lädt die CPU-Variante (sse42, ivybridge, haswell, zen4 …), die zur CPU passt.
# VLM_CPU_VARIANTE erzwingt eine bestimmte, z. B. ivybridge für die Simulation des i7-3770K (AVX ohne AVX2/FMA).
# ggml sucht Backends im Ordner des Programms und im Arbeitsordner; die CPU-Varianten liegen deshalb getrennt
# unter /app/cpu und werden hier in einen Arbeitsordner verlinkt.
set -euo pipefail
ordner=$(mktemp -d)
cd "$ordner"
gefunden=0
for f in /app/cpu/libggml-cpu-*.so; do
  name=$(basename "$f" .so); name=${name#libggml-cpu-}
  if [[ -z "${VLM_CPU_VARIANTE:-}" || "$name" == "$VLM_CPU_VARIANTE" ]]; then ln -s "$f" .; gefunden=1; fi
done
if [[ $gefunden == 0 ]]; then
  echo "CPU-Variante '${VLM_CPU_VARIANTE}' gibt es nicht. Vorhanden: $(ls /app/cpu | sed 's/libggml-cpu-//; s/\.so//' | tr '\n' ' ')" >&2
  exit 1
fi
extra=()
[[ -n "${VLM_THREADS:-}" ]] && extra+=(-t "$VLM_THREADS")
exec /app/start-vlm.sh "${extra[@]}" "$@"
