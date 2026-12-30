#!/bin/sh
# Publica web/ en GitHub Pages (rama gh-pages) con la versión del último commit.
# Uso: scripts/publicar.sh            publica
#      scripts/publicar.sh CARPETA    solo deja la versión armada en CARPETA, para probarla
set -eu
cd "$(dirname "$0")/.."
[ -n "${1:-}" ] || [ -z "$(git status --porcelain -- web)" ] || { echo "Hay cambios sin commit en web/" >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -r "$tmp"' EXIT
cp -r web "$tmp/web"
python3 - "$tmp/web" "$(git log -1 --format=%h)" "$(git log -1 --date=format:%d-%m-%Y --format=%cd)" <<'PY'
import base64, hashlib, json, sys
from pathlib import Path
web, commit, fecha = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
def poner(archivo, antes, despues):
    t = (web / archivo).read_text()
    assert t.count(antes) == 1, (archivo, antes)
    (web / archivo).write_text(t.replace(antes, despues))
poner("version.js", "commit: 'local', fecha: ''", f"commit: '{commit}', fecha: '{fecha}'")
huella = lambda p: "sha256-" + base64.b64encode(hashlib.sha256(p.read_bytes()).digest()).decode()
archivos = {str(p.relative_to(web)): huella(p) for p in sorted(web.rglob("*")) if p.is_file() and p.name != "sw.js"}
archivos["./"] = archivos["index.html"]
# La huella del conjunto distingue dos armados del mismo commit.
marca = hashlib.sha256(json.dumps(archivos, sort_keys=True).encode()).hexdigest()[:8]
poner("sw.js", "VERSION = 'local'", f"VERSION = '{commit}-{marca}'")
poner("sw.js", "ARCHIVOS = {}", f"ARCHIVOS = {json.dumps(archivos)}")
PY
if [ -n "${1:-}" ]; then mkdir -p "$1"; cp -r "$tmp/web/." "$1/"; echo "Armada en $1"; exit; fi
git fetch -q origin gh-pages
arbol=$(export GIT_DIR="$PWD/.git" GIT_WORK_TREE="$tmp/web" GIT_INDEX_FILE="$tmp/indice"; cd "$tmp/web"; git add -A . && git write-tree)
c=$(git commit-tree "$arbol" -p FETCH_HEAD -m "Publicar $(git log -1 --format='%h %s')")
git push -q origin "$c:refs/heads/gh-pages"
echo "Publicada $(git log -1 --format=%h)"
