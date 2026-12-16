# Puesta en marcha de Network Creator Studio

Pasos en orden. Lo marcado como **(Claude)** lo hago yo en el código; el resto es tuyo.

## 0. Empieza hoy (tardan semanas)

- [ ] **Meta**: verificación del negocio en el Business Manager y crear la app de desarrollador
      (producto "Instagram API with Instagram Login"). Sin esto no hay publicación automática ni
      lectura de sus Reels.
- [ ] **Música con licencia**: un proveedor cuya licencia cubra usarla en los vídeos de tus
      clientes (no solo en los tuyos). Pide por escrito que permite uso en cuentas de terceros.

## 1. Anthropic (frases, ideas, títulos y hashtags)

- [ ] Crear una API key en console.anthropic.com.
- [ ] Poner un límite de gasto mensual (Billing → Limits). Con 20 ideas/día por usuario como
      tope y una llamada por clip, el coste por usuario son céntimos al día.

## 2. Vercel (la web)

- [ ] Importar el repo `NetworkCreatorIA/networkcreator-studio` como proyecto nuevo
      (no toques el proyecto de la app antigua).
- [ ] Variables de entorno (Settings → Environment Variables):

| Variable | De dónde sale |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | La misma que la app antigua |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | La misma que la app antigua |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Settings → API Keys (secreta) |
| `ANTHROPIC_API_KEY` | Paso 1 |
| `STUDIO_MODEL` | `claude-opus-5-5` (o `claude-sonnet-5-5`, la mitad de precio) |
| `HOTMART_HOTTOK` | Hotmart → Herramientas → Webhook (el mismo de la app antigua) |
| `HOTMART_PRODUCT_BASICO` | Paso 5 |
| `HOTMART_PRODUCT_PRO` | Paso 5 |
| `STUDIO_SITE_URL` | La URL de Studio sin barra final, p. ej. `https://studio.tudominio.com` |
| `STUDIO_SYNC_TOKEN` | Clave larga inventada (`openssl rand -hex 24`): la usa el Mac para subir la música de su carpeta |
| `STUDIO_ADMIN_EMAILS` | Tu email (y el de tu socio), separados por comas: ven la pestaña **Equipo** |

- [ ] Dominio: por ejemplo `studio.tudominio.com` (Settings → Domains).

## 3. Supabase (mismo proyecto que la app antigua)

- [ ] Authentication → URL Configuration → **Redirect URLs**: añadir `https://studio.tudominio.com`
      y `https://studio.tudominio.com/**`. **No cambies el Site URL**: es el de la app antigua.
- [ ] Authentication → Emails → plantillas **Confirm signup** y **Reset password**: donde ponga
      `{{ .SiteURL }}`, cámbialo por `{{ .RedirectTo }}` (solo eso, el resto igual).
      Así el enlace del email lleva a la app desde la que se pidió. La app antigua no pasa ninguna
      URL, así que para ella `{{ .RedirectTo }}` vale lo mismo que `{{ .SiteURL }}` y sigue igual.
      Si la plantilla usa `{{ .ConfirmationURL }}`, no hace falta tocarla.
- [ ] Prueba: regístrate en Studio con un email nuevo → el enlace del email debe abrir **Studio**.
      Luego "¿Olvidaste la contraseña?" → el enlace debe llevar a Studio a poner la nueva.
      Repite la recuperación desde la app antigua para comprobar que allí sigue igual.
- [ ] Las tablas `studio_*` y el bucket ya están creados.

## 4. Servidor del worker (vídeos)

- [ ] VPS x86 con 4 vCPU y 8 GB (unos 15-30 €/mes; Hetzner, OVH, Contabo…), con Docker.
- [ ] Clonar el repo. Si es privado, con una *deploy key* de solo lectura
      (GitHub → repo → Settings → Deploy keys).
- [ ] En `worker/`:
  ```bash
  cp .env.example .env            # pon SUPABASE_SERVICE_ROLE_KEY
  docker compose up -d --build
  docker compose logs -f          # debe salir "Worker de Studio en marcha"
  ```
- [ ] Música: se sube desde la app, pestaña **Equipo → Subir música** (al menos 2-3 por estilo).
      Sin música, los clips de fondo no se renderizan (a propósito). La carpeta `worker/music/` sigue
      valiendo como reserva si la librería está vacía.

## 5. Hotmart (cobros)

- [ ] Crear dos productos de suscripción mensual: **Básico 49 €** (10 vídeos/día) y **Pro 89 €** (20/día).
- [ ] Copiar el id de cada producto a `HOTMART_PRODUCT_BASICO` / `HOTMART_PRODUCT_PRO` en Vercel y redesplegar.
- [ ] Webhook nuevo → URL `https://studio.tudominio.com/api/hotmart`, **solo los productos de Studio**,
      eventos: compra aprobada, completa, reembolsada, contracargo, cancelada y expirada.
- [ ] **Importante**: edita el webhook de la app antigua para que reciba **solo sus productos**.
      Hoy no filtra por producto: una compra o un reembolso de Studio le cambiaría el PRO en la app antigua.
- [ ] Prueba real: compra el Básico con tu tarjeta → mira que te sale el plan → pide el reembolso
      → mira que se quita. Fíjate en qué avisos manda Hotmart al cancelar una suscripción
      (el código asume que el plan se quita con "cancelada/expirada", no con "cancelación de suscripción").

## 6. Prueba completa (con tu cuenta, que ya tiene Pro)

- [ ] Entrar → rellenar el perfil (30+ palabras, temáticas, tono).
- [ ] Ideas → pedir 5 → grabar una → "Ya lo he grabado: subir".
- [ ] Biblioteca → subir 2-3 clips de fondo y uno "mezclado" → esperar a que pongan "De fondo" / "Hablando".
- [ ] Vídeo hablando → revisar subtítulos, corregir una palabra, añadir el logo en la esquina.
- [ ] Variantes → generar 10 de un clip de fondo y 10 del vídeo hablando → esperar a "Lista".
- [ ] Hoy → "Programar el día" → descargar 2-3 vídeos y verlos en el móvil:
      vertical, sin el audio original en los de fondo, subtítulos legibles, 5 hashtags.

## 7. Lo que falta en el código

- [x] **(Claude)** Registro y "he olvidado mi contraseña" en Studio (necesita el cambio de plantillas del paso 3).
- [ ] **(Claude)** Página de planes con los enlaces de pago de Hotmart.
- [ ] **(Claude)** Publicar en Instagram como Trial Reels (cuando Meta apruebe la app).
- [ ] **(Claude)** Leer sus Reels y resultados para afinar las ideas (misma aprobación de Meta).
