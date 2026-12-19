# syntax=docker/dockerfile:1
# Erkennungsmodell: llama-server (llama.cpp) mit Qwen3-VL-2B. Die Modelldateien kommen per Volume nach /modelle.
#
# CUDA 12.4, weil
#  - CUDA 13 nicht mehr für Pascal (GTX 1060, sm_61) baut und
#  - der Treiber 550 aus Debian 13 höchstens CUDA 12.4 kann. Neuere Treiber führen 12.4 ebenfalls aus.
# llama.cpp ist auf den Stand festgelegt, mit dem SPEC.md Abschnitt 9 gemessen wurde.
ARG CUDA_VERSION=12.4.1

FROM docker.io/nvidia/cuda:${CUDA_VERSION}-devel-ubuntu22.04 AS bau
ARG LLAMA_CPP_COMMIT=65c49a2e29a4d87e03e2de4ad4a95141409a17e6
# Zielarchitekturen: 61 = GTX 1060 (Pascal), 86 = RTX 3060. setup.sh setzt die erkannte Karte ein.
ARG CUDA_ARCHS="61-real;86-real"
RUN apt-get update && apt-get install -y --no-install-recommends gcc-12 g++-12 cmake git ca-certificates libssl-dev \
    && rm -rf /var/lib/apt/lists/*
ENV CC=gcc-12 CXX=g++-12 CUDAHOSTCXX=g++-12
WORKDIR /src
RUN git init -q && git remote add origin https://github.com/ggml-org/llama.cpp.git \
    && git fetch -q --depth 1 origin "${LLAMA_CPP_COMMIT}" && git checkout -q FETCH_HEAD
# Portabel: keine Optimierung auf die CPU des Bau-Rechners (-march=native), stattdessen alle CPU-Varianten.
# Der i7-3770K des Zielservers kann AVX, aber kein AVX2/FMA: ein nativ auf dem Ryzen gebautes Programm stürzt dort ab.
RUN cmake -B build -DCMAKE_BUILD_TYPE=Release \
      -DGGML_NATIVE=OFF -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON \
      -DGGML_CUDA=ON "-DCMAKE_CUDA_ARCHITECTURES=${CUDA_ARCHS}" \
      -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_USE_PREBUILT_UI=OFF \
      -DCMAKE_EXE_LINKER_FLAGS=-Wl,--allow-shlib-undefined \
    && cmake --build build --config Release -j"$(nproc)"
RUN mkdir -p /out/bin /out/cpu \
    && cp build/bin/llama-server /out/bin/ \
    && find build -name 'libggml-cpu-*.so' -exec cp {} /out/cpu/ \; \
    && find build -name '*.so*' ! -name 'libggml-cpu-*' -exec cp -P {} /out/bin/ \;
COPY docker/vram-ballast.cu /src/vram-ballast.cu
RUN nvcc -O2 -o /out/vram-ballast /src/vram-ballast.cu

FROM docker.io/nvidia/cuda:${CUDA_VERSION}-runtime-ubuntu22.04
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 libssl3 curl \
    && rm -rf /var/lib/apt/lists/*
COPY --from=bau /out/ /app/
COPY vlm/start-vlm.sh /app/start-vlm.sh
COPY docker/vlm-start.sh /app/vlm-start.sh
ENV LD_LIBRARY_PATH=/app/bin LLAMA_SERVER=/app/bin/llama-server VLM_MODELLE=/modelle VLM_HOST=0.0.0.0 VLM_PORT=8091 \
    VLM_PROFIL=q8-cpuproj
EXPOSE 8091
HEALTHCHECK --interval=10s --timeout=5s --start-period=180s CMD curl -fsS http://127.0.0.1:8091/health || exit 1
ENTRYPOINT ["/app/vlm-start.sh"]
