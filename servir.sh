#!/bin/sh
# Sert DevStation web sur http://localhost:8000 et ouvre le navigateur. Arrêt : Ctrl+C.
# (Les modules JavaScript ne se chargent pas depuis un fichier ouvert directement.)
cd "$(dirname "$0")" || exit 1
PORT="${1:-8000}"
echo "DevStation web : http://localhost:$PORT  (Ctrl+C pour arrêter)"
( sleep 1; xdg-open "http://localhost:$PORT" >/dev/null 2>&1 ) &
exec python3 -m http.server "$PORT" --bind 127.0.0.1
