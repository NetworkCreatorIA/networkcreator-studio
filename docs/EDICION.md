# Parámetros de edición

Tomados del brief de edición (16-12-2026) y escritos desde cero en el worker:
no se usa código de la skill `editar-reels-claude`, porque su licencia no permite incluirlo en un producto.

## Ya aplicados (worker)

| Qué | Valor | Dónde |
|---|---|---|
| Cortes de pausas (vídeos hablando) | pausa > 0,4 s → se corta; 0,1 s de aire; 0,35 s de cola; fundido de 12 ms en cada corte | `lib/cuts.ts`, `worker/render.mjs` |
| Subtítulos y fotos tras los cortes | sus tiempos se recalculan sobre el vídeo cortado | `worker/index.mjs` |
| Cadena de voz | `highpass=f=80, afftdn=nf=-30:nr=8, acompressor=threshold=-20dB:ratio=2.5:attack=8:release=140:makeup=2` | `VOICE_CHAIN` |
| Música bajo la voz | ~12 dB por debajo; se agacha al hablar (ataque 40 ms, suelta 450 ms); entra en 0,6 s y sale en 1,5 s | `worker/render.mjs` |
| Tramo de la canción | empieza en su parte con energía (RMS cada 0,5 s), no siempre en el 0 | `worker/music.mjs` |
| Máster | −14 LUFS, pico −1,5 dBTP, dos pasadas, **medido sobre el MP4 final** | `masterAudio` |
| Subtítulos | a la altura del pecho (franja 1260-1520 px a 1080×1920), margen extra a la derecha | `worker/subtitles.mjs` |
| Formato | 1080×1920, 30 fps, H.264, AAC 48 kHz | `worker/render.mjs` |

## Pendiente (no encaja aún en un proceso automático o necesita más trabajo)

- Afinar los cortes con el RMS (Whisper alarga palabras sobre los silencios).
- Zoom suave con curva (máx. 5-10 %) y "un cambio visual cada 2-3 s".
- Una palabra clave por frase resaltada (fuente Anton, `#F2C84B`), elegida por la IA.
- Nada encima de la cara: necesita detección de caras por vídeo.
- Elegir canción por tono (catálogo de música con `uso_sugerido`) en vez de los 4 estilos.
- Revisión por fotogramas y aprobación humana: en la app, el usuario ve y descarga cada variante antes de publicar.
