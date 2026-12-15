#!/usr/bin/env bash
# Comprueba que stylesheet.css se recarga solo y que un error de sintaxis no
# rompe la barra.
#
#   ./test/vivo.sh
#
# Levanta un gnome-shell --headless en su propio bus, habilita la extensión y
# pasa por tres estados midiendo el ancho de los separadores:
#
#   10px (base)  ->  16px (guardado válido: tiene que ensanchar)
#                ->  CSS roto (tiene que quedarse en 16px, no perder el estilo)
#
# El ancho lo reporta la extensión solo si `MONITOR_BAR_MEDIDA` está en el
# entorno (hook en extension.js), así que la barra normal no imprime nada.
#
# Si falla, el log completo queda en /tmp/monitor-bar-vivo.log.

set -uo pipefail

readonly UUID="monitor-bar@hexarevenant.github.io"
readonly LOG="/tmp/monitor-bar-vivo.log"
readonly DISPLAY_NAME="wayland-monitor-bar-vivo"
readonly CSS="extension/stylesheet.css"
readonly BACKUP="$(mktemp -t monitor-bar-css-XXXXXX)"

cd -- "$(dirname -- "$0")/.." || exit 1

# Se restaura la copia exacta, sólo si la copia existe y tiene contenido: un
# trap que corra con el backup vacío truncaría el CSS del usuario.
restore() {
    if [ -s "${BACKUP}" ] && cp -- "${BACKUP}" "$CSS"; then
        rm -f -- "${BACKUP}"
    fi
}

# El guard va antes de tocar nada: si el archivo no está en su estado base (o
# quedó un fragmento roto de una corrida interrumpida), se aborta sin cambios.
if ! grep -q 'padding: 0 10px' "$CSS" || grep -q 'monitor-bar-roto' "$CSS"; then
    echo "El CSS no está en su estado base (padding 0 10px, sin restos): no se mide." >&2
    rm -f -- "${BACKUP}"
    exit 1
fi

# La copia se verifica ANTES de armar el trap: si falla, se aborta sin rollback
# armado, así que no hay ventana en la que un trap vacíe el archivo.
if ! cp -- "$CSS" "${BACKUP}"; then
    echo "No se pudo respaldar el CSS: se aborta sin tocarlo." >&2
    exit 1
fi

trap restore EXIT

# Un log viejo haría pasar la prueba sin observar nada: se vacía sí o sí.
: > "$LOG"

echo "==> gnome-shell --headless con MONITOR_BAR_MEDIDA=1"
timeout 100 dbus-run-session -- bash -c "
    export MONITOR_BAR_MEDIDA=1
    gnome-shell --headless --wayland-display=${DISPLAY_NAME} > '${LOG}' 2>&1 &
    shell=\$!
    sleep 12
    gnome-extensions enable ${UUID}
    sleep 7
    sed -i 's/padding: 0 10px/padding: 0 16px/' '${CSS}'
    sleep 7
    # CSS inválido a propósito: bloque sin cerrar.
    printf '\n.monitor-bar-roto { padding: 0 10px\n' >> '${CSS}'
    sleep 7
    kill \$shell 2>/dev/null
" 2>/dev/null

if grep -qE "Tried to construct" "$LOG"; then
    echo "REVISAR: la extensión no carga (log: ${LOG})" >&2
    exit 1
fi

# Un ancho de separador por muestra, en orden, sin repetidos consecutivos.
readarray -t widths < <(
    grep -o 'monitor-bar-separator=[0-9]*' "$LOG" | cut -d= -f2 | uniq
)

echo "==> anchos de separador vistos, en orden: ${widths[*]:-ninguno}"

if [ "${#widths[@]}" -ne 2 ]; then
    echo "FALLA: esperaba exactamente dos anchos (base y 16px); hubo ${#widths[@]}. Un tercero" >&2
    echo "       significa que el CSS roto se aplicó o que la recarga no ocurrió." >&2
    echo "       log: ${LOG}" >&2
    exit 1
fi

if [ "${widths[0]}" -ge "${widths[1]}" ]; then
    echo "FALLA: el guardado válido no ensanchó el separador (${widths[0]} -> ${widths[1]})." >&2
    exit 1
fi

if ! grep -q "se repone el último bueno" "$LOG"; then
    echo "FALLA: el CSS roto no dejó aviso en el log; revisá que se valide antes de aplicar." >&2
    echo "       log: ${LOG}" >&2
    exit 1
fi

echo "OK: ${widths[0]}px con padding 10, ${widths[1]}px con padding 16, y el CSS roto"
echo "    no cambió el estilo (quedó en ${widths[1]}px)."
