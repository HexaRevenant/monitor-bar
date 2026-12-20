#!/usr/bin/env bash
# Instala la extensión en el shell. No hay daemon ni servicio: el shell muestrea
# mientras la extensión está activa.

set -euo pipefail

readonly BIN_DIR="${HOME}/.local/bin"
readonly APP_DIR="${HOME}/.local/share/applications"
readonly EXT_DIR="${HOME}/.local/share/gnome-shell/extensions"
readonly UUID="monitor-bar@hexarevenant.github.io"

cd -- "$(dirname -- "$0")"

echo "==> esquema GSettings"
if ! command -v glib-compile-schemas >/dev/null; then
    echo "error: falta glib-compile-schemas; instalalo y volvé a correr ./install.sh." >&2
    exit 1
fi
# Antes de tocar la copia instalada: el symlink lee esta caché desde el repo y
# el archivo compilado queda ignorado por git.
glib-compile-schemas --strict extension/schemas

if ! fc-match -f '%{family[0]}' "Symbols Nerd Font" | grep -qx "Symbols Nerd Font"; then
    echo "aviso: falta «Symbols Nerd Font»; los iconos se verán como cuadraditos." >&2
    echo "       Instalá Nerd Fonts en ~/.local/share/fonts y volvé a entrar a la sesión." >&2
fi

echo "==> extensión del panel en ${EXT_DIR}/${UUID}"
mkdir -p "${EXT_DIR}"

# Si alguna vez se instaló una copia con `gnome-extensions install`, hay un
# directorio real en ese camino y `ln -sfn` metería el enlace adentro. Se
# reemplaza solo ese uuid, nunca otro.
if [ -e "${EXT_DIR}/${UUID}" ] && [ ! -L "${EXT_DIR}/${UUID}" ]; then
    rm -rf -- "${EXT_DIR}/${UUID}"
fi

ln -sfn "$(pwd)/extension" "${EXT_DIR}/${UUID}"

# El shell solo relee el directorio de extensiones al iniciar sesión: sobre la
# marcha `gnome-extensions enable` no conoce el uuid todavía. Para que aparezca
# ya activa después de reiniciar, se anota en enabled-extensions.
enable_in_settings() {
    python3 - "${UUID}" <<'PY'
import ast, subprocess, sys

uuid = sys.argv[1]
value = subprocess.check_output(
    ['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'], text=True).strip()
items = ast.literal_eval(value) if value.startswith('[') else []
if uuid in items:
    print('    (ya figuraba en enabled-extensions)')
    raise SystemExit(0)

items.append(uuid)
rendered = '[%s]' % ', '.join("'%s'" % item.replace("'", "\\'") for item in items)
subprocess.check_call(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', rendered])
print('    (anotada en enabled-extensions: queda activa al iniciar sesión)')
PY
}

if command -v gnome-extensions >/dev/null && gnome-extensions enable "${UUID}" 2>/dev/null; then
    echo "==> extensión habilitada"
elif command -v python3 >/dev/null; then
    enable_in_settings
else
    echo "    habilitá «Monitor de la barra» en la aplicación Extensiones"
fi

echo
 echo "==> aplicación en ${BIN_DIR} y ${APP_DIR}"
mkdir -p "${BIN_DIR}" "${APP_DIR}"
sed "s|@APP@|$(pwd)/app.js|" bin/monitor-bar-app.in > "${BIN_DIR}/monitor-bar-app"
chmod 755 "${BIN_DIR}/monitor-bar-app"
sed "s|@EXEC@|${BIN_DIR}/monitor-bar-app|" \
    desktop/monitor-bar.desktop.in > "${APP_DIR}/monitor-bar.desktop"
command -v update-desktop-database >/dev/null &&
    update-desktop-database "${APP_DIR}" || true

echo
echo "Listo."
echo "  Ventana ahora:  ${BIN_DIR}/monitor-bar-app   (o «Medidor» en el menú)"
echo "  En la barra:    al iniciar sesión (el shell escanea su directorio una vez)"
