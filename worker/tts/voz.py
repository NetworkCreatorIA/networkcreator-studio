#!/usr/bin/env python3
"""Voz en off gratis del worker: guion (frase a frase) -> voz.wav + tiempos.

Lo llama worker/voice.mjs. Entrada: JSON por stdin
  {"lines": ["frase 1", ...], "voice": "hombre-dave", "out": "/tmp/x/voz.wav",
   "speed": 1.0,            # multiplica la velocidad propia de la voz (0,95 / 1,0 / 1,1)
   "pause": 0.35, "lead": 0.5, "tail": 1.2,
   "line_speed": [1, 0.95, ...]}  # opcional: ajuste por frase (para repetir una que salió mal)
Salida: JSON por stdout {"duration", "voice", "lines": [{"i","text","s","e","words":[{"w","s","e"}]}]}.
Los tiempos de palabra se reparten por letras dentro de cada frase; el worker los
afina después transcribiendo voz.wav con whisper.

Motores: Kokoro (kokoro-onnx, Apache-2.0/MIT) y Piper (piper-tts, GPL-3.0, con espeak-ng).
Solo corren aquí, en el servidor: nunca se reparten dentro de la app ni del navegador.
Los modelos se descargan al construir la imagen (STUDIO_VOICES_DIR), nunca en una petición.
"""
import json, os, sys
import numpy as np

DIR = os.environ.get("STUDIO_VOICES_DIR", "/models/voces")
KOKORO_MODEL = os.environ.get("STUDIO_KOKORO_MODEL", "kokoro-v1.0.int8.onnx")
SR = 48000

# Debe coincidir con lib/voices.ts (motor y modelo de cada voz gratis).
VOICES = {
    "hombre-dave":   dict(engine="piper", model="es_ES-davefx-medium", speed=1.08),
    "hombre-alex":   dict(engine="kokoro", voice="em_alex", speed=1.08),
    "hombre-santa":  dict(engine="kokoro", voice="em_santa", speed=1.08),
    "mujer-dora":    dict(engine="kokoro", voice="ef_dora", speed=1.08),
    "mujer-sara":    dict(engine="piper", model="es_ES-sharvard-medium", speaker=1, speed=1.08),
    "mujer-valeria": dict(engine="piper", model="es_MX-claude-high", speed=1.05),
}

_engines = {}


def synth(v, text, speed):
    """Audio float32 mono y su frecuencia."""
    if v["engine"] == "kokoro":
        if "kokoro" not in _engines:
            from kokoro_onnx import Kokoro
            _engines["kokoro"] = Kokoro(os.path.join(DIR, KOKORO_MODEL), os.path.join(DIR, "voices-v1.0.bin"))
        a, sr = _engines["kokoro"].create(text, voice=v["voice"], speed=speed, lang="es")
        return np.asarray(a, dtype=np.float32), sr
    try:
        from piper_tts import PiperVoice, SynthesisConfig
    except ImportError:  # piper-tts < 1.9
        from piper import PiperVoice, SynthesisConfig
    key = v["model"]
    if key not in _engines:
        _engines[key] = PiperVoice.load(os.path.join(DIR, key + ".onnx"))
    cfg = SynthesisConfig(speaker_id=v.get("speaker"), length_scale=1.0 / speed)
    chunks = list(_engines[key].synthesize(text, syn_config=cfg))
    return np.concatenate([c.audio_float_array for c in chunks]).astype(np.float32), chunks[0].sample_rate


def trim(a, sr, thr_db=-45, keep=0.03):
    """Quita el silencio de los bordes (deja 30 ms)."""
    n = int(0.01 * sr)
    if len(a) <= n:
        return a
    rms = np.sqrt(np.mean(a[: len(a) // n * n].reshape(-1, n) ** 2, axis=1) + 1e-12)
    on = np.where(20 * np.log10(rms) > thr_db)[0]
    if len(on) == 0:
        return a
    s = max(on[0] * n - int(keep * sr), 0)
    e = min((on[-1] + 1) * n + int(keep * sr), len(a))
    return a[s:e]


def to48k(a, sr):
    if sr == SR:
        return a
    t = np.arange(int(len(a) * SR / sr)) * sr / SR
    return np.interp(t, np.arange(len(a)), a).astype(np.float32)


def main():
    req = json.load(sys.stdin)
    vid = req["voice"]
    if vid not in VOICES:
        raise SystemExit(f"voz desconocida: {vid}")
    v = VOICES[vid]
    lines = [l.strip() for l in req["lines"] if l and l.strip()]
    if not lines:
        raise SystemExit("guion vacío")
    base = v["speed"] * float(req.get("speed", 1.0))
    per = req.get("line_speed") or []
    pause, lead, tail = float(req.get("pause", 0.35)), float(req.get("lead", 0.5)), float(req.get("tail", 1.2))

    track = [np.zeros(int(lead * SR), np.float32)]
    t = lead
    out = []
    for i, text in enumerate(lines):
        k = float(per[i]) if i < len(per) and per[i] else 1.0
        audio, r = synth(v, text, base * k)
        audio = to48k(trim(audio, r), r)
        peak = float(np.max(np.abs(audio))) or 1.0
        audio = audio / peak * 0.7
        d = len(audio) / SR
        words = text.split()
        letters = sum(len(w) for w in words) or 1
        ws, c = [], t
        for w in words:
            wd = d * len(w) / letters
            ws.append({"w": w, "s": round(c, 3), "e": round(c + wd, 3)})
            c += wd
        out.append({"i": i + 1, "text": text, "s": round(t, 3), "e": round(t + d, 3), "words": ws})
        track.append(audio)
        t += d
        if i < len(lines) - 1:
            track.append(np.zeros(int(pause * SR), np.float32))
            t += pause
    track.append(np.zeros(int(tail * SR), np.float32))
    t += tail

    import soundfile as sf
    sf.write(req["out"], np.concatenate(track), SR, subtype="PCM_16")
    json.dump({"duration": round(t, 3), "voice": vid, "lines": out}, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
