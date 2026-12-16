#!/bin/bash
# Instala la sincronización automática de la carpeta de música en este Mac.
# Uso:  bash instalar-sync-musica.sh https://tu-studio.vercel.app TU_SYNC_TOKEN
set -eu
URL="${1:?Uso: bash instalar-sync-musica.sh <URL de Studio> <STUDIO_SYNC_TOKEN>}"
TOKEN="${2:?Falta el STUDIO_SYNC_TOKEN}"
HERE="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/.config/networkcreator"
MUSIC="$HOME/Documents/Reels con Claude/Música"
PLIST="$HOME/Library/LaunchAgents/com.networkcreator.sync-musica.plist"

mkdir -p "$DEST" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cp "$HERE/sync-musica.sh" "$DEST/sync-musica.sh"
chmod 700 "$DEST/sync-musica.sh"
umask 077
printf 'STUDIO_URL=%q\nSTUDIO_SYNC_TOKEN=%q\nMUSIC_DIR=%q\n' "$URL" "$TOKEN" "$MUSIC" > "$DEST/sync.env"

# Se lanza al cambiar la carpeta y, por si acaso, cada hora.
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.networkcreator.sync-musica</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$DEST/sync-musica.sh</string></array>
  <key>WatchPaths</key><array><string>$MUSIC</string></array>
  <key>StartInterval</key><integer>3600</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/networkcreator-sync.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/networkcreator-sync.log</string>
</dict></plist>
PL

launchctl unload "$PLIST" 2>/dev/null || true
launchctl load "$PLIST"
echo "Instalado. Primera sincronización en marcha; mira el registro con:"
echo "  tail -f ~/Library/Logs/networkcreator-sync.log"
