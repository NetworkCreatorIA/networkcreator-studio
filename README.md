# Network Creator Studio

El usuario sube clips en bloque (de fondo o hablando). Studio saca 10 variantes
por clip (frase en tendencia, música con licencia, color, ritmo) y publica
Trial Reels cada día. Los que ganan pasan a su perfil.

**1 clip = 1 día = 10 vídeos** (plan Básico, 10 al día).

## Piezas

| Carpeta | Qué es | Dónde corre |
|---|---|---|
| `app/` | Web (Next.js 14): login, biblioteca, subida de clips | Vercel |
| `lib/` | Lógica compartida: planes, hashtags (siempre 5), frases con Claude | Vercel |
| `worker/` | Render con FFmpeg: coge trabajos de `studio_jobs` | Servidor propio |
| `supabase/migrations/` | Tablas `studio_*`, bucket `studio-clips` y seguridad (RLS) | Supabase |

Usa **el mismo proyecto de Supabase que NetworkCreator**: los clientes entran
con su cuenta de siempre. Todas las tablas nuevas llevan el prefijo `studio_`.

## Estado (fase 1)

- [x] Login con la cuenta de Network Creator
- [x] Biblioteca: subir clips de fondo / hablando / mezclados, previsión de días
- [x] Esquema de base de datos (aplicado en Supabase)
- [x] Motor de render probado: quita el audio de los clips de fondo, frase, color, ritmo, música
- [x] Frases + título + 5 hashtags con Claude
- [ ] Clasificación automática de clips mezclados
- [ ] Pantalla de variantes y cola del día
- [ ] Librería de música con licencia

## Puesta en marcha

1. La migración `supabase/migrations/0001_studio.sql` ya está aplicada.
2. Copiar `.env.example` a `.env.local` y rellenarlo.
3. `npm install`, luego `npm run dev`.
4. Worker (necesita `ffmpeg`): `npm run worker`.

## Tests

```bash
npm test          # hashtags, planes y render real con FFmpeg
npm run typecheck
```
