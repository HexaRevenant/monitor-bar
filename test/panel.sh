#!/usr/bin/env bash
# Abre un GNOME Shell anidado en una ventana, con la extensión habilitada.
#
#   ./test/panel.sh        # Ctrl-C para cerrar
#
# Es el ciclo de desarrollo para el panel en Wayland: el shell anidado es una
# ventana normal, así que se puede cerrar y volver a abrir las veces que haga
# falta para probar cambios. La sesión real no se toca: ahí el código nuevo
# entra recién al iniciar sesión, porque GNOME 45+ cachea el módulo y
# `gnome-extensions disable/enable` no lo vuelve a importar.

set -uo pipefail

readonly UUID="monitor-bar@hexarevenant.github.io"
readonly LOG="/tmp/monitor-bar-panel.log"
readonly DISPLAY_NAME="wayland-monitor-bar-dev"

cd -- "$(dirname -- "$0")/.."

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

dbus-run-session -- bash -c "
    gnome-shell --wayland --wayland-display=${DISPLAY_NAME} > '${LOG}' 2>&1 &
    shell=\$!
    sleep 15
    gnome-extensions enable ${UUID} 2>/dev/null
    echo '==> estado de la extensión en el shell anidado:'
    gnome-extensions info ${UUID} 2>/dev/null | grep -E 'Activado|Estado'
    echo '==> errores:'
    grep -E 'Extension ${UUID}|JS ERROR|Tried to construct' '${LOG}' || echo '    sin errores'
    wait \$shell
" 2>/dev/null
