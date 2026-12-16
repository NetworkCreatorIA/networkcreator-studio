# Prueba piloto: tú y tu socio, editando hoy

Sin pagos, sin Instagram. Lo mínimo para entrar, subir clips y ver los vídeos.
Unos 20-30 minutos. Lo completo está en [PUESTA_EN_MARCHA.md](PUESTA_EN_MARCHA.md).

## 1. La web en Vercel (10 min)

1. vercel.com → **Add New → Project** → importa `NetworkCreatorIA/networkcreator-studio`
   (proyecto NUEVO; no toques el de la app antigua).
2. Antes de darle a Deploy, en **Environment Variables**:

| Variable | Valor |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://msbatcrkrphwmdrrekup.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | La misma que la app antigua (`sb_publishable_…`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Settings → API Keys → *secret* (no la compartas) |
| `ANTHROPIC_API_KEY` | console.anthropic.com → API Keys (pon 20-50 € de saldo) |
| `STUDIO_MODEL` | `claude-opus-5-5` |
| `STUDIO_ADMIN_EMAILS` | `tuemail@…,emaildelsocio@…` |
| `STUDIO_SYNC_TOKEN` | Una clave larga inventada. En el Terminal del Mac: `openssl rand -hex 24` |
| `STUDIO_SITE_URL` | La URL que te dé Vercel, p. ej. `https://networkcreator-studio.vercel.app` |

3. Deploy. Si la URL final cambia, actualiza `STUDIO_SITE_URL` y redespliega.

Los emails de `STUDIO_ADMIN_EMAILS` entran **siempre con plan Pro** y ven la pestaña **Equipo**.

## 2. El worker (los vídeos) — elige uno

Sin worker la web funciona, pero los clips se quedan en "Analizando" y las variantes en "En cola".

**A) Railway (lo más rápido, sin servidor):**
1. railway.app → New Project → Deploy from GitHub → este repo.
2. No hay que configurar el build: el `railway.json` del repo ya le dice que use `worker/Dockerfile`.
3. Variables: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `STUDIO_CONCURRENCY=2`.
4. Plan con al menos 4 vCPU / 8 GB si podéis. La primera build tarda ~10 min (compila whisper).

**B) Un VPS con Docker** (Hetzner, OVH… 4 vCPU / 8 GB):
```bash
git clone https://github.com/NetworkCreatorIA/networkcreator-studio.git && cd networkcreator-studio/worker
cp .env.example .env     # rellena NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY
docker compose up -d --build
docker compose logs -f   # debe salir "Worker de Studio en marcha"
```

Tiempos medidos con 4 vCPU: vídeo de fondo ~5 s, vídeo hablando ~20 s (más ~9 s de transcripción la primera vez).

## 3. Entrar (2 min)

1. Abre la web → **Crear cuenta** con tu email (el de `STUDIO_ADMIN_EMAILS`).
   - Si el email de confirmación no llega o lleva a la app antigua: no pierdas tiempo.
     Desde otra cuenta del equipo, o pídemelo, se crea con **Equipo → Dar acceso**.
2. Tu socio: en **Equipo → Dar acceso**, pon su email y una contraseña temporal →
   cuenta creada, confirmada y con Pro. Que entre en `/login` con eso.
   (Si ya tiene cuenta, solo le activa el Pro.)

> Tu cuenta actual ya tiene Pro activado.

## 4. La demo en el Zoom

1. **Perfil**: descripción de vuestro contenido (≥30 palabras) y temas.
2. **Ideas** → "Necesito ideas": guiones con gancho para grabar.
3. **Biblioteca**: sube unos clips (de fondo y hablando). Se analizan solos (la página se actualiza sola).
   Hasta que haya música (paso 5), las variantes se pueden hacer solo con vídeos **hablando** sin música;
   con uno de fondo la app avisa de que falta música en vez de fallar.
4. En un clip hablando: **Subtítulos y fotos** → corrige subtítulos, sube el logo y elige en qué segundo sale.
5. **Variantes** → elige clip → Generar. En 1-2 min aparecen los 10 vídeos para ver y descargar.
6. **Hoy**: el reparto del día (la publicación en Instagram llega cuando Meta apruebe).

## 5. Último paso: música (automática desde el Mac)

Lo que metas en `Documentos/Reels con Claude/Música/` se sube solo a la app.

1. En el Mac, abre Terminal en la carpeta del repo (o descarga `scripts/mac/` de GitHub) y ejecuta:
   ```bash
   bash scripts/mac/instalar-sync-musica.sh https://TU-STUDIO.vercel.app EL_STUDIO_SYNC_TOKEN
   ```
2. La primera vez sube las 29 canciones (unos minutos). Para ver qué hace:
   `tail -f ~/Library/Logs/networkcreator-sync.log`
3. A partir de ahí, cada vez que añadas una canción a la carpeta se sube sola (y cada hora, por si acaso).
   Solo sube las nuevas; las que ya están no se repiten.

**El estilo:** si la canción está suelta, se deduce del título; si la metes en una subcarpeta
`energetica/`, `epica/`, `chill/` o `lofi/`, manda la subcarpeta. Siempre se puede cambiar en **Equipo**,
igual que desactivar o borrar una canción. Borrar un archivo del Mac **no** la borra de la app.

Cada variante coge al azar una canción activa de su estilo, empieza en su parte con más energía y,
en los vídeos hablando, queda 12 dB por debajo de la voz sea cual sea su volumen.

También se pueden subir a mano: **Equipo → Subir música**.

⚠️ Música en tendencia = música con derechos de otros. Para probar entre vosotros vale;
para clientes necesitáis licencia, o Instagram silenciará los vídeos.
