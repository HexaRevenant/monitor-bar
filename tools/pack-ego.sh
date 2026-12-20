#!/usr/bin/env bash
# Arma el paquete para extensions.gnome.org.
#
# El sitio asigna la versión, así que rechaza el campo `version` en
# metadata.json. Acá se copia la extensión, se le quita ese campo y se comprime
# con el nombre que espera el sitio: <uuid>.shell-extension.zip con los archivos
# en la raíz del zip.
#
#   ./tools/pack-ego.sh [salida.zip]

set -euo pipefail

readonly UUID="monitor-bar@hexarevenant.github.io"
readonly DEST="${XDG_DOWNLOAD_DIR:-$(xdg-user-dir DOWNLOAD 2>/dev/null || echo "$HOME/Descargas")}"
readonly OUT="${1:-${DEST}/${UUID}.shell-extension.zip}"

cd -- "$(dirname -- "$0")/.."

stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT

cp -a extension/. "$stage/"
# La caché compilada es local (la ignora git) y el sitio compila el XML: no
# debe entrar al zip aunque exista en el checkout.
rm -f -- "$stage/schemas/gschemas.compiled"
python3 - "$stage/metadata.json" <<'PY'
import json
import sys

path = sys.argv[1]
with open(path, encoding="utf-8") as handle:
    meta = json.load(handle)

meta.pop("version", None)

with open(path, "w", encoding="utf-8") as handle:
    json.dump(meta, handle, ensure_ascii=False, indent=2)
    handle.write("\n")
PY

mkdir -p -- "$(dirname -- "$OUT")"
rm -f -- "$OUT"
(cd "$stage" && zip -qr "$OUT" .)

echo "paquete: $OUT"
unzip -l "$OUT" | tail -3
