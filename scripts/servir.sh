#!/bin/sh
# Abre la app en http://localhost:8790
cd "$(dirname "$0")/../web" && exec python3 -m http.server 8790 --bind 127.0.0.1
