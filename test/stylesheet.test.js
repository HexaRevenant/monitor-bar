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
import Gio from 'gi://Gio';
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

const cssPath = GLib.build_filenamev([repoRoot(), 'extension', 'stylesheet.css']);
const provider = new Gtk.CssProvider();
const parseErrors = [];
provider.connect('parsing-error', (_provider, _section, error) => {
    parseErrors.push(error.message);
});

let loaded = true;
try {
    provider.load_from_file(Gio.File.new_for_path(cssPath));
} catch (e) {
    loaded = false;
    parseErrors.push(e.message);
}

check('stylesheet.css no tiene errores de sintaxis', parseErrors.length === 0,
    parseErrors.join(' | '));
check('stylesheet.css se carga entero', loaded);

const css = read('extension/stylesheet.css');

// Las clases que usa la barra, tomadas del propio JS: si alguien renombra una
// en un solo lado, esto falla.
const indicator = read('extension/lib/indicator.js');
const classes = [...indicator.matchAll(/'(monitor-bar-[a-z-]+)'/g)]
    .map(match => match[1]);
check('indicator.js usa clases del prefijo monitor-bar', classes.length >= 2,
    JSON.stringify(classes));

for (const name of [...new Set(classes)])
    check(`stylesheet.css define .${name}`, css.includes(`.${name}`));

printerr(`${total - failures}/${total} comprobaciones OK`);
System.exit(failures === 0 ? 0 : 1);