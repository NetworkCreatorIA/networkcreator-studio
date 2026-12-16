#!/bin/bash
# Sube a Network Creator Studio las canciones nuevas de tu carpeta de música.
# Solo usa lo que ya trae el Mac (bash + curl). Lo lanza solo launchd cuando
# cambia la carpeta (ver instalar-sync-musica.sh) o puedes ejecutarlo a mano.
#
# Config en ~/.config/networkcreator/sync.env:
#   STUDIO_URL=https://tu-studio.vercel.app
#   STUDIO_SYNC_TOKEN=...        (el mismo que en Vercel)
#   MUSIC_DIR="$HOME/Documents/Reels con Claude/Música"   (opcional)
#
# Subcarpetas opcionales para fijar el estilo: energetica/, epica/, chill/, lofi/.
# Si la canción está suelta, el estilo se deduce del título (se cambia en Equipo).

set -u
CONF="$HOME/.config/networkcreator/sync.env"
[ -f "$CONF" ] && . "$CONF"
: "${STUDIO_URL:?Falta STUDIO_URL en $CONF}"
: "${STUDIO_SYNC_TOKEN:?Falta STUDIO_SYNC_TOKEN en $CONF}"
MUSIC_DIR="${MUSIC_DIR:-$HOME/Documents/Reels con Claude/Música}"
STUDIO_URL="${STUDIO_URL%/}"
LOCK="/tmp/networkcreator-sync.lock"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }
json_str() { local s=${1//\\/\\\\}; s=${s//\"/\\\"}; printf '"%s"' "$s"; }

mkdir "$LOCK" 2>/dev/null || { log "Ya hay una sincronización en marcha"; exit 0; }
trap 'rmdir "$LOCK"' EXIT

[ -d "$MUSIC_DIR" ] || { log "No existe la carpeta: $MUSIC_DIR"; exit 1; }
cd "$MUSIC_DIR" || exit 1

# Lista de canciones (hasta 1 subcarpeta de profundidad).
FILES=()
while IFS= read -r -d '' f; do FILES+=("${f#./}"); done < <(
  find . -maxdepth 2 -type f \( -iname '*.mp3' -o -iname '*.m4a' -o -iname '*.aac' -o -iname '*.wav' \) ! -name '.*' -print0
)
[ ${#FILES[@]} -gt 0 ] || { log "No hay canciones en $MUSIC_DIR"; exit 0; }

BODY='{"files":['
for i in "${!FILES[@]}"; do
  size=$(stat -f%z "${FILES[$i]}" 2>/dev/null || stat -c%s "${FILES[$i]}")
  [ "$i" -gt 0 ] && BODY+=','
  BODY+="{\"id\":\"f$i\",\"name\":$(json_str "${FILES[$i]}"),\"size\":$size}"
done
BODY+=']}'

AUTH="Authorization: Bearer $STUDIO_SYNC_TOKEN"
PLAN=$(curl -sS --fail-with-body -X POST "$STUDIO_URL/api/music-sync?format=tsv" \
  -H "$AUTH" -H 'Content-Type: application/json' --data-binary "$BODY") || { log "Error al consultar la app: $PLAN"; exit 1; }

head_line=$(printf '%s\n' "$PLAN" | head -1)
log "Canciones en la carpeta: ${#FILES[@]} · ya en la app: $(echo "$head_line" | awk '{print $3}')"

ok=0; fail=0
while IFS=$'\t' read -r id style path ctype url; do
  [ -z "$id" ] || [ "${id:0:1}" = "#" ] && continue
  file="${FILES[${id#f}]}"
  if curl -sS --fail -X PUT -H "Content-Type: $ctype" -H 'x-upsert: true' --data-binary @"$file" "$url" >/dev/null; then
    size=$(stat -f%z "$file" 2>/dev/null || stat -c%s "$file")
    reg="{\"register\":{\"name\":$(json_str "$file"),\"size\":$size,\"path\":$(json_str "$path"),\"style\":\"$style\"}}"
    if curl -sS --fail -X POST "$STUDIO_URL/api/music-sync" -H "$AUTH" -H 'Content-Type: application/json' --data-binary "$reg" >/dev/null; then
      log "Subida: $file ($style)"; ok=$((ok + 1))
    else
      log "Subida pero sin apuntar (se reintenta la próxima vez): $file"; fail=$((fail + 1))
    fi
  else
    log "No se pudo subir: $file"; fail=$((fail + 1))
  fi
done <<< "$PLAN"

log "Listo: $ok nuevas, $fail con error"
[ "$fail" -eq 0 ]
