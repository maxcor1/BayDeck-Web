#!/bin/sh
# Ouvre BayDeck web dans ton navigateur (le fichier unique, sans serveur).
cd "$(dirname "$0")" || exit 1
exec xdg-open "$PWD/baydeck-web.html"
