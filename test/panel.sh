#!/usr/bin/env bash
# Abre un GNOME Shell anidado en una ventana, con la extensión habilitada.
#
#   ./test/panel.sh
#
# OJO: en GNOME 51 mutter no puede tomar la sesión para el shell anidado
# (`Failed to setup: … EBUSY`), así que este script avisa y sale. Para el ciclo
# de desarrollo usá `./test/dev.sh` (carga + medidas reales de layout en un shell
# headless) y, para el aspecto, editá `extension/stylesheet.css`: la barra real
# lo recarga sola, sin reiniciar nada.
#
# En un GNOME donde el anidado sí funciona, esta sigue siendo la forma cómoda de
# ver el panel sin tocar la sesión: se cierra y se vuelve a abrir la ventana las
# veces que haga falta.

set -uo pipefail

readonly UUID="monitor-bar@hexarevenant.github.io"
readonly LOG="/tmp/monitor-bar-panel.log"
readonly DISPLAY_NAME="wayland-monitor-bar-dev"

cd -- "$(dirname -- "$0")/.." || exit 1

echo "==> abriendo GNOME Shell anidado (ventana aparte)"
echo "    log: ${LOG}"
echo "    Ctrl-C para cerrar"
echo

cleanup() {
    echo
    echo "==> cerrando"
    pkill -f "wayland-display=${DISPLAY_NAME}" 2>/dev/null
    exit 0
}
trap cleanup INT TERM

MUUID="${UUID}" MLOG="${LOG}" MDISPLAY="${DISPLAY_NAME}" \
dbus-run-session -- bash -c '
    gnome-shell --wayland --wayland-display="${MDISPLAY}" > "${MLOG}" 2>&1 &
    shell=$!
    sleep 15

    # Si mutter no pudo tomar la sesión, muere: no hay shell al que preguntar.
    if ! kill -0 "${shell}" 2>/dev/null || grep -q "Failed to setup" "${MLOG}"; then
        echo "Este GNOME no puede abrir un shell anidado: mutter no toma la sesión." >&2
        echo "Detalle en ${MLOG}." >&2
        echo "Usá ./test/dev.sh para cargar y medir, o mirá la barra real." >&2
        exit 1
    fi

    gnome-extensions enable "${MUUID}" 2>/dev/null
    echo "==> estado de la extensión en el shell anidado:"
    gnome-extensions info "${MUUID}" 2>/dev/null | grep -E "Activado|Estado"
    echo "==> errores:"
    grep -E "Extension ${MUUID}|JS ERROR|Tried to construct" "${MLOG}" || echo "    sin errores"
    wait "${shell}"
'
