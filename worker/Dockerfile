# syntax=docker/dockerfile:1
# Worker de Network Creator Studio: render (FFmpeg), clasificación (Silero VAD)
# y subtítulos (whisper.cpp). Se construye desde la raíz del repo:
#   docker build -f worker/Dockerfile -t studio-worker .
# Para probarlo:  docker build -f worker/Dockerfile --target test .

ARG NODE_IMAGE=node:22-bookworm-slim

# ---- whisper.cpp + modelo -----------------------------------------------------
FROM debian:bookworm-slim AS whisper
ARG WHISPER_REF=v1.9.6
# Modelo multilingüe: "small" es el equilibrio para español (base se queda corto, medium va lento en CPU).
# Cuantizado (q5_1): casi la misma calidad y la mitad de memoria (el worker tiene 1 GB).
ARG WHISPER_MODEL=small-q5_1
# Binario portable para VPS x86 modernos (AVX2). En ARM, pasa WHISPER_CPU_FLAGS="-DGGML_NATIVE=OFF".
ARG WHISPER_CPU_FLAGS="-DGGML_NATIVE=OFF -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON"
RUN apt-get update \
 && apt-get install -y --no-install-recommends git cmake g++ make ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch "$WHISPER_REF" https://github.com/ggml-org/whisper.cpp /src
RUN cmake -S /src -B /build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
      -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF $WHISPER_CPU_FLAGS \
 && cmake --build /build -j"$(nproc)" --target whisper-cli
RUN curl -fsSL --retry 3 -o /ggml-model.bin \
      "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${WHISPER_MODEL}.bin" \
 && test "$(stat -c %s /ggml-model.bin)" -gt 100000000

# ---- voces gratis (Python: Kokoro + Piper) y sus modelos ---------------------
# Se descargan aquí, al construir; nunca en una petición. Kokoro va cuantizado
# (int8): suena igual y usa ~300 MB en vez de ~560 MB (el worker tiene 1 GB).
FROM ${NODE_IMAGE} AS voices
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY worker/tts/requirements.txt /tmp/requirements.txt
RUN python3 -m venv /opt/voces && /opt/voces/bin/pip install --no-cache-dir -r /tmp/requirements.txt
ARG KOKORO=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
ARG PIPER=https://huggingface.co/rhasspy/piper-voices/resolve/main/es
RUN mkdir -p /models/voces && cd /models/voces \
 && curl -fsSL --retry 3 -o kokoro-v1.0.int8.onnx "$KOKORO/kokoro-v1.0.int8.onnx" \
 && curl -fsSL --retry 3 -o voices-v1.0.bin "$KOKORO/voices-v1.0.bin" \
 && for m in es_ES/davefx/medium/es_ES-davefx-medium es_ES/sharvard/medium/es_ES-sharvard-medium es_MX/claude/high/es_MX-claude-high; do \
      b="$(basename "$m")"; \
      curl -fsSL --retry 3 -o "$b.onnx" "$PIPER/$m.onnx" && curl -fsSL --retry 3 -o "$b.onnx.json" "$PIPER/$m.onnx.json" \
      && curl -fsSL --retry 3 -o "$b.MODEL_CARD" "$PIPER/$(dirname "$m")/MODEL_CARD" || exit 1; \
    done \
 && test "$(stat -c %s kokoro-v1.0.int8.onnx)" -gt 80000000 && test "$(stat -c %s es_ES-davefx-medium.onnx)" -gt 50000000

# ---- dependencias de Node -----------------------------------------------------
FROM ${NODE_IMAGE} AS deps
WORKDIR /app/worker
COPY worker/package.json worker/package-lock.json ./
# onnxruntime trae binarios de todas las plataformas y de GPU (CUDA/TensorRT).
# Aquí todo va por CPU: dejamos solo Linux de esta arquitectura (~300 MB menos).
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
RUN npm ci --omit=dev \
 && ARCH="$(node -p process.arch)" \
 && find node_modules/onnxruntime-node/bin -mindepth 2 -maxdepth 2 ! -name linux -exec rm -rf {} + \
 && find node_modules/onnxruntime-node/bin -mindepth 3 -maxdepth 3 ! -name "$ARCH" -exec rm -rf {} + \
 && rm -f node_modules/onnxruntime-node/bin/*/linux/*/libonnxruntime_providers_cuda.so \
          node_modules/onnxruntime-node/bin/*/linux/*/libonnxruntime_providers_tensorrt.so

# ---- imagen final -------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fonts-inter fontconfig tini ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=whisper /build/bin/whisper-cli /usr/local/bin/whisper-cli
COPY --from=whisper /ggml-model.bin /models/ggml-model.bin
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
COPY --from=voices /opt/voces /opt/voces
COPY --from=voices /models/voces /models/voces

WORKDIR /app
# lib/*.ts se cargan tal cual (Node 22 quita los tipos); necesitan "type": "module".
RUN echo '{"type":"module","private":true}' > /app/package.json
COPY lib/transcript.ts lib/overlays.ts lib/cuts.ts lib/textlayout.ts lib/takes.ts lib/fonts.ts lib/scenes.ts lib/voices.ts lib/trends.ts lib/animation.ts lib/hashtags.ts lib/igtoken.ts lib/instagram.ts lib/reference.ts lib/frameCheck.ts ./lib/
COPY --from=deps /app/worker/node_modules ./worker/node_modules
# Escenas animadas (worker/scenes.mjs): Chromium ligero de Playwright (headless shell)
# y sus librerías. Pinta las tarjetas y se cierra antes de que monte FFmpeg.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN node worker/node_modules/playwright-core/cli.js install --with-deps --only-shell chromium \
 && chmod -R a+rX /ms-playwright && rm -rf /var/lib/apt/lists/*
COPY worker/package.json worker/index.mjs worker/render.mjs worker/classify.mjs worker/subtitles.mjs worker/music.mjs worker/style.mjs worker/placement.mjs worker/faces.mjs worker/sfx.mjs worker/takes.mjs worker/scenes.mjs worker/voice.mjs worker/audiocheck.mjs worker/board.mjs worker/animmix.mjs worker/igpublish.mjs worker/stock.mjs worker/keyframes.mjs ./worker/
COPY worker/tts ./worker/tts
COPY worker/models ./worker/models
# Fuentes de la marca (OFL, lib/fonts.ts): el top 25 de Mi estilo/top-25-tipografias
# (Montserrat, TikTok Sans, Poppins, Anton, Instrument Serif, Playfair y las
# alternativas). Inter e Inter Display vienen de fonts-inter.
COPY worker/fonts ./worker/fonts
# Efectos de sonido: CC0 (worker/sfx) y Pixabay. Los de Pixabay, SOLO dentro del
# render, en el servidor: no se suben a ningún bucket ni se enseñan en la app.
COPY worker/sfx ./worker/sfx
COPY .claude/skills/media-use/audio/assets/sfx/impact-bass-1.mp3 .claude/skills/media-use/audio/assets/sfx/impact-bass-2.mp3 .claude/skills/media-use/audio/assets/sfx/whoosh.mp3 .claude/skills/media-use/audio/assets/sfx/pop.mp3 .claude/skills/media-use/audio/assets/sfx/ping.mp3 .claude/skills/media-use/audio/assets/sfx/typing.mp3 .claude/skills/media-use/audio/assets/sfx/click.mp3 /pixabay/
RUN mkdir -p /usr/local/share/fonts/studio && cp worker/fonts/*.ttf worker/fonts/*.otf /usr/local/share/fonts/studio/ && fc-cache -f

ENV NODE_ENV=production \
    STUDIO_WHISPER_BIN=whisper-cli \
    STUDIO_WHISPER_MODEL=/models/ggml-model.bin \
    STUDIO_MUSIC_DIR=/music \
    STUDIO_PIXABAY_DIR=/pixabay \
    STUDIO_PYTHON=/opt/voces/bin/python \
    STUDIO_VOICES_DIR=/models/voces

# Comprobación al construir: carga los módulos y las herramientas responden.
RUN node -e "const fs0 = await import('node:fs'); await import('/app/worker/style.mjs'); await import('/app/worker/classify.mjs'); await import('/app/worker/faces.mjs'); const { renderScenes } = await import('/app/worker/scenes.mjs'); const sc = await renderScenes([{ type: 'cifra', start: 0, end: 0.2, props: { value: '15 DÍAS' } }], { dir: '/tmp/scn', accent: '#FCEB0D', font: 'gruesa' }); fs0.statSync('/tmp/scn/scene0/0000.png'); const { LIBRARY } = await import('/app/worker/sfx.mjs'); const fs = await import('node:fs'); for (const f of Object.values(LIBRARY).flat()) fs.statSync(f.file); if (Object.keys(LIBRARY).length < 15) throw new Error('faltan sonidos')" \
 && fc-match --format='%{family[0]} %{weight}' 'Montserrat:weight=205' | grep -q '^Montserrat 205' \
 && fc-match --format='%{family[0]}' 'Instrument Serif' | grep -q '^Instrument Serif' \
 && fc-match --format='%{family[0]}' 'Anton' | grep -q '^Anton' \
 && fc-match --format='%{family[0]} %{weight}' 'Montserrat:weight=210' | grep -q '^Montserrat 210' \
 && fc-match --format='%{family[0]} %{weight}' 'Poppins:weight=200' | grep -q '^Poppins 200' \
 && fc-match --format='%{family[0]} %{weight}' 'Poppins:weight=180' | grep -q '^Poppins 180' \
 && fc-match --format='%{family[0]} %{weight}' 'Inter Display:weight=200' | grep -q '^Inter Display 200' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'TikTok Sans:weight=180' | grep -q '^TikTok Sans 180' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'TikTok Sans:weight=205' | grep -q '^TikTok Sans 205' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'DM Sans:weight=180' | grep -q '^DM Sans 180' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'DM Sans:weight=205' | grep -q '^DM Sans 205' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Plus Jakarta Sans:weight=180' | grep -q '^Plus Jakarta Sans 180' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Plus Jakarta Sans:weight=205' | grep -q '^Plus Jakarta Sans 205' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'League Spartan:weight=205' | grep -q '^League Spartan 205' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Archivo Black' | grep -q '^Archivo Black' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Bricolage Grotesque:weight=205' | grep -q '^Bricolage Grotesque 205' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Outfit:weight=200' | grep -q '^Outfit 200' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Manrope:weight=180' | grep -q '^Manrope 180' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Space Grotesk:weight=180' | grep -q '^Space Grotesk 180' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Sora:weight=180' | grep -q '^Sora 180' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Oswald:weight=180' | grep -q '^Oswald 180' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Bodoni Moda:weight=200' | grep -q '^Bodoni Moda 200' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Syne:weight=205' | grep -q '^Syne 205' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Unbounded:weight=205' | grep -q '^Unbounded 205' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'DM Serif Display:italic' | grep -q '^DM Serif Display 80 100' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Fraunces:weight=100' | grep -q '^Fraunces 100 0' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Fraunces:weight=180:italic' | grep -q '^Fraunces 180 100' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Cormorant Garamond:weight=180:italic' | grep -q '^Cormorant Garamond 180 100' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'Cormorant Garamond:weight=200:italic' | grep -q '^Cormorant Garamond 200 100' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'EB Garamond:weight=100' | grep -q '^EB Garamond 100 0' \
 && fc-match --format='%{family[0]} %{weight} %{slant}' 'EB Garamond:weight=100:italic' | grep -q '^EB Garamond 100 100' \
 && fc-match --format='%{family[0]} %{weight}' 'Playfair Display:weight=100' | grep -q '^Playfair Display 100' \
 && fc-match --format='%{family[0]} %{slant}' 'Playfair Display:weight=200:italic' | grep -q '^Playfair Display 100' \
 && fc-match --format='%{family[0]} %{weight}' 'Inter:weight=205' | grep -q '^Inter 205' \
 && fc-match --format='%{family[0]} %{slant}' 'Inter:italic' | grep -q '^Inter 100' \
 && ffmpeg -hide_banner -filters | grep -q ' ass ' \
 && whisper-cli --help > /dev/null 2>&1 \
 && node -e "const { freeVoiceover } = await import('/app/worker/voice.mjs'); for (const voice of ['hombre-dave', 'mujer-dora']) { const t = await freeVoiceover({ lines: ['Prueba de voz.'], voice, outWav: '/tmp/voz.wav' }); if (!(t.duration > 1)) throw new Error('voz ' + voice); }" \
 && rm -rf /tmp/scn /tmp/voz.wav

USER node
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "worker/index.mjs"]

# ---- tests dentro de la imagen (no se despliega) ------------------------------
FROM runtime AS test
USER root
COPY worker/*.test.mjs ./worker/
COPY worker/fixtures ./worker/fixtures
USER node
RUN node --test worker/*.test.mjs

# ---- imagen final (la que se despliega por defecto, sin --target) ------------
# Va la última para que Railway y docker compose construyan esta y no "test".
FROM runtime AS app
