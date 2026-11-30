#!/bin/sh
# Ouvre DevStation web dans ton navigateur (le fichier unique, sans serveur).
cd "$(dirname "$0")" || exit 1
exec xdg-open "$PWD/devstation-web.html"
