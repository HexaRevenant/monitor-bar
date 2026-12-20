//! Valida el CSS de la barra fuera del shell.
//!
//! St deriva del parser de libcroco, el mismo que GTK, así que GTK es un
//! detector fiel de sintaxis: un `/*` dentro de un comentario, por ejemplo,
//! rompe la carga en los dos. Y el shell falla en silencio: la extensión queda
//! sin estilo en vez de avisar.
//!
//! Además cruza los nombres de clase: si `indicator.js` pide una clase que el
//! CSS no define, la barra pierde el aspecto y nada lo delata.
//!
//! Se ejecuta fuera del shell:  gjs -m test/stylesheet.test.js

import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=3.0';
import System from 'system';

let failures = 0;
let total = 0;

function check(name, condition, detail = '') {
    total++;
    if (condition)
        return;
    failures++;
    printerr(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
}

function read(relative) {
    const path = GLib.build_filenamev([repoRoot(), relative]);
    const [ok, bytes] = GLib.file_get_contents(path);
    return ok ? new TextDecoder().decode(bytes) : '';
}

/** La raíz del repo, calculada desde este archivo: el test no depende del cwd. */
function repoRoot() {
    const here = GLib.path_get_dirname(
        GLib.filename_from_uri(import.meta.url)[0]);
    return GLib.path_get_dirname(here);
}

Gtk.init_check([]);

const css = read('extension/stylesheet.css');

const provider = new Gtk.CssProvider();
const parseErrors = [];
provider.connect('parsing-error', (_provider, _section, error) => {
    parseErrors.push(error.message);
});

let loaded = true;
try {
    provider.load_from_data(new TextEncoder().encode(css));
} catch (e) {
    loaded = false;
    parseErrors.push(e.message);
}

check('stylesheet.css no tiene errores de sintaxis', parseErrors.length === 0,
    parseErrors.join(' | '));
check('stylesheet.css se carga entero', loaded);

// Las clases que usa la barra, tomadas del propio JS: si alguien renombra una
// en un solo lado, esto falla.
const indicator = read('extension/lib/indicator.js');
const classes = [...indicator.matchAll(/'(monitor-bar-[a-z-]+)'/g)]
    .map(match => match[1]);
check('indicator.js usa clases del prefijo monitor-bar', classes.length >= 2,
    JSON.stringify(classes));

for (const name of [...new Set(classes)])
    check(`stylesheet.css define .${name}`, css.includes(`.${name}`));

for (const name of ['monitor-bar-icon', 'monitor-bar-label', 'monitor-bar-value'])
    check(`stylesheet.css define .${name}`, css.includes(`.${name}`));

// El hueco icono↔valor no puede depender de un espacio de texto ni de `spacing`
// (St 51 no aplica `spacing` CSS a St.BoxLayout): va como padding del icono.
check('stylesheet.css separa icono y texto con padding del icono',
    /\.monitor-bar-icon[^}]*\{[^}]*padding-right:\s*[1-9]\d*px/s.test(css));
check('stylesheet.css separa texto y valor con padding del texto',
    /\.monitor-bar-label[^}]*\{[^}]*padding-right:\s*[1-9]\d*px/s.test(css));
check('stylesheet.css prefiere Hack Nerd Font con Symbols Nerd Font de respaldo',
    /\.monitor-bar-icon\s*\{[^}]*font-family:\s*"Hack Nerd Font,\s*Symbols Nerd Font"\s*;/s.test(css));

const iconWidth = css.match(/\.monitor-bar-icon\s*\{[^}]*min-width:\s*([\d.]+)em/s);
check('el icono de dos celdas de Hack no se superpone al texto de NET',
    Number(iconWidth?.[1]) >= 1.2);

// La columna de valor tiene ancho fijo por CSS: así cambiar 9% por 12% no
// mueve los separadores ni el resto de la barra, y se recarga en vivo.
check('stylesheet.css fija el ancho de la columna de valor',
    /\.monitor-bar-value\s*\{[^}]*min-width:\s*[1-9]\d*(?:\.\d+)?em/s.test(css));
check('stylesheet.css no usa spacing CSS (St 51 no lo aplica a StBoxLayout)',
    !/^\s*spacing\s*:/m.test(css));

printerr(`${total - failures}/${total} comprobaciones OK`);
System.exit(failures === 0 ? 0 : 1);