#!/bin/sh
# Compila las redes a web/cara.wasm y, si están sus fuentes, web/ojo.wasm (modo máscara).
set -eu
cd "$(dirname "$0")/.."
[ -n "${BLOOD_CC:-}" ] || { [ -x /usr/lib/llvm22/bin/clang ] && export BLOOD_CC=/usr/lib/llvm22/bin/clang; }
blood check
[ ! -f web.blood ] || blood build ojo.web --target wasm32-unknown-unknown --emit cdylib -o web/ojo.wasm
blood build ojo.web_cara --target wasm32-unknown-unknown --emit cdylib -o web/cara.wasm
cp cara.bin web/cara.bin
