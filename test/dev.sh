#!/usr/bin/env bash
# Ciclo de desarrollo del panel en un solo comando.
#
#   ./test/dev.sh
#
# 1. Verifica que la extensión cargue limpia en un gnome-shell headless
#    (`carga.sh`, su propio bus D-Bus). Si hay un `JS ERROR`, corta ahí.
# 2. Mide el render real dentro de ese shell: cuánto ocupa cada grupo y cada
#    separador. Es la forma de ver el efecto de un cambio de aire o de ancho sin
#    abrir nada.
#
# No hay ventana: GNOME 49+ eliminó el modo anidado, así que no existe un shell
# de prueba dibujado aparte. La sesión abierta no se toca en ningún paso, y el
# JavaScript nuevo entra en la barra recién al iniciar sesión (el shell importa
# los módulos una vez por proceso). El aspecto de `stylesheet.css` sí se recarga
# solo en la barra real: para eso no hay que reiniciar nada.

set -uo pipefail

readonly UUID="monitor-bar@hexarevenant.github.io"
readonly LOG="/tmp/monitor-bar-dev.log"
readonly DISPLAY_NAME="wayland-monitor-bar-dev"

cd -- "$(dirname -- "$0")/.." || exit 1

# Un log de una corrida anterior haría pasar las comprobaciones de abajo.
: > "${LOG}"

echo "==> 1/2 carga en shell headless"
if ! ./test/carga.sh; then
    echo
    echo "Cortado: la extensión no carga limpia (log: /tmp/monitor-bar-carga.log)." >&2
    echo "Arreglá el error antes de medir nada." >&2
    exit 1
fi

echo
echo "==> 2/2 medidas del render real"

# El hook de medición de la extensión solo imprime si esta variable existe.
timeout 70 dbus-run-session -- bash -c "
    export MONITOR_BAR_MEDIDA=1
    gnome-shell --headless --wayland-display=${DISPLAY_NAME} > '${LOG}' 2>&1 &
    shell=\$!
    sleep 12
    gnome-extensions enable ${UUID} 2>/dev/null
    sleep 8
    kill \$shell 2>/dev/null
" >/dev/null 2>&1

if grep -qE "Tried to construct|JS ERROR" "${LOG}"; then
    echo "REVISAR: hay errores de JS en ${LOG}" >&2
    exit 1
fi

last="$(grep -o 'monitor-bar-medida .*' "${LOG}" | tail -1)"
if [ -z "${last}" ]; then
    echo "No hubo medidas: la extensión no llegó a dibujar (log: ${LOG})." >&2
    exit 1
fi

echo "${last}" | tr ' ' '\n' | awk -F= '
    /^monitor-bar-group/     {groups++; groupPx += $2}
    /^monitor-bar-separator/ {seps++;   sepsPx  += $2}
    END {
        if (seps == 0)
            printf "  %d grupos, %.0fpx (sin separadores)\n", groups, groupPx
        else
            printf "  %d grupos: %.0fpx  |  %d separadores de %.0fpx c/u  |  total %.0fpx\n",
                groups, groupPx, seps, sepsPx / seps, groupPx + sepsPx
    }'

echo
echo "Para el aire, editá extension/stylesheet.css y guardá: la barra real lo"
echo "toma al instante. Lo que cambies en el JS sí pide iniciar sesión."
