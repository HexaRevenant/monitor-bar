//! Tests de las preferencias del panel desplegable: esquema GSettings
//! compilado, valores por defecto, cada elección e interruptor por separado,
//! independencia de la barra y tolerancia a esquemas o ajustes ausentes.
//!
//! Se ejecutan fuera del shell:  gjs -m test/detailPreferences.test.js

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import * as detailPreferences from '../extension/lib/detailPreferences.js';
import * as preferences from '../extension/lib/preferences.js';

let failures = 0;
let total = 0;

function check(name, condition, detail = '') {
    total++;
    if (condition)
        return;
    failures++;
    printerr(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
}

const equal = (name, actual, expected) =>
    check(name, actual === expected, `esperaba «${expected}», obtuve «${actual}»`);
const equalJson = (name, actual, expected) =>
    equal(name, JSON.stringify(actual), JSON.stringify(expected));

const tempRoot = GLib.dir_make_tmp('monitor-bar-detail-prefs-XXXXXX');
const tempPath = (...parts) => GLib.build_filenamev([tempRoot, ...parts]);
for (const dir of ['home', 'config', 'cache', 'data', 'state', 'runtime', 'tmp', 'schemas'])
    GLib.mkdir_with_parents(tempPath(dir), 0o700);
for (const [key, dir] of Object.entries({
    HOME: 'home',
    XDG_CONFIG_HOME: 'config',
    XDG_CACHE_HOME: 'cache',
    XDG_DATA_HOME: 'data',
    XDG_STATE_HOME: 'state',
    XDG_RUNTIME_DIR: 'runtime',
    TMPDIR: 'tmp',
}))
    GLib.setenv(key, tempPath(dir), true);
GLib.setenv('GSETTINGS_BACKEND', 'memory', true);

function removeTree(path) {
    const file = Gio.File.new_for_path(path);
    if (!file.query_exists(null))
        return;
    if (file.query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null) ===
        Gio.FileType.DIRECTORY) {
        const children = file.enumerate_children('standard::name',
            Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        for (let info; (info = children.next_file(null));)
            removeTree(GLib.build_filenamev([path, info.get_name()]));
        children.close(null);
    }
    try {
        file.delete(null);
    } catch {
        // El temporal se limpia al final; si algo queda, no oculta fallos.
    }
}

const SELECTOR_SPECS = [
    {
        setting: 'refresh-seconds',
        field: 'intervalSeconds',
        numeric: true,
        defaultValue: '5',
        choices: ['1', '2', '3', '5', '6', '10', '15', '30'],
    },
    {
        setting: 'history-seconds',
        field: 'historySeconds',
        numeric: true,
        defaultValue: '60',
        choices: ['30', '60', '120', '300', '600'],
    },
    {
        setting: 'panel-layout',
        field: 'layout',
        numeric: false,
        defaultValue: 'trends',
        choices: ['summary', 'trends', 'compact'],
    },
];

const FLAG_SPECS = [
    ['detail-cpu', 'cpu'],
    ['detail-cpu-temp', 'cpuTemp'],
    ['detail-ram', 'ram'],
    ['detail-gpu', 'gpu'],
    ['detail-gpu-temp', 'gpuTemp'],
    ['detail-vram', 'vram'],
    ['detail-download', 'download'],
    ['detail-upload', 'upload'],
    ['detail-disks', 'disks'],
];

const DEFAULT_VISIBLE = Object.fromEntries(FLAG_SPECS.map(([, key]) => [key, true]));
const DEFAULTS = {
    intervalSeconds: 5,
    historySeconds: 60,
    layout: 'trends',
    visible: DEFAULT_VISIBLE,
};

let schema;

function setupSchema() {
    const root = GLib.path_get_dirname(
        GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]));
    const [ok, out, err, status] = GLib.spawn_sync(null,
        ['glib-compile-schemas', '--strict', `--targetdir=${tempPath('schemas')}`,
            GLib.build_filenamev([root, 'extension', 'schemas'])],
        null, GLib.SpawnFlags.SEARCH_PATH, null);
    if (!ok || status !== 0) {
        throw new Error(`glib-compile-schemas falló (${status}): ${
            new TextDecoder().decode(err)}${new TextDecoder().decode(out)}`);
    }
    schema = Gio.SettingsSchemaSource
        .new_from_directory(tempPath('schemas'), null, false)
        .lookup(preferences.SCHEMA_ID, true);
    if (!schema)
        throw new Error(`no se encontró el esquema ${preferences.SCHEMA_ID}`);
}

function freshSettings() {
    const settings = new Gio.Settings({settings_schema: schema});
    for (const key of schema.list_keys())
        settings.reset(key);
    return settings;
}

function readFresh(settings) {
    return detailPreferences.readDetailPreferences(
        new Gio.Settings({settings_schema: schema}));
}

function run() {
    setupSchema();

    // --- Esquema compilado y valores por defecto ---------------------------
    equal('el esquema conserva el id de la extensión',
        schema.get_id(), preferences.SCHEMA_ID);
    equal('el esquema conserva la ruta de la extensión',
        schema.get_path(), preferences.SCHEMA_PATH);

    const defaults = freshSettings();
    for (const spec of SELECTOR_SPECS) {
        check(`el esquema compila ${spec.setting}`, schema.has_key(spec.setting));
        if (!schema.has_key(spec.setting))
            continue;
        equal(`${spec.setting} es un texto`, defaults.get_value(spec.setting).get_type_string(), 's');
        equal(`${spec.setting} arranca en ${spec.defaultValue}`,
            defaults.get_string(spec.setting), spec.defaultValue);
        const [kind, choices] = defaults.get_range(spec.setting).recursiveUnpack();
        equal(`${spec.setting} publica elecciones`, kind, 'enum');
        equalJson(`${spec.setting} ofrece exactamente las opciones previstas`,
            [...choices].sort(), [...spec.choices].sort());
    }
    for (const [setting, key] of FLAG_SPECS) {
        check(`el esquema compila ${setting}`, schema.has_key(setting));
        if (!schema.has_key(setting))
            continue;
        equal(`${setting} es un booleano`,
            defaults.get_value(setting).get_type_string(), 'b');
        equal(`${setting} (${key}) arranca activo`,
            defaults.get_boolean(setting), true);
    }

    equalJson('la lectura por defecto coincide con el contrato', readFresh(defaults), DEFAULTS);
    equalJson('sin GSettings devuelve los valores por defecto',
        detailPreferences.readDetailPreferences(null), DEFAULTS);
    equalJson('sin argumento devuelve los valores por defecto',
        detailPreferences.readDetailPreferences(), DEFAULTS);

    // --- Cada opción del selector, de forma independiente ------------------
    for (const spec of SELECTOR_SPECS) {
        for (const value of spec.choices) {
            const settings = freshSettings();
            settings.set_string(spec.setting, value);
            const expectedValue = spec.numeric ? Number(value) : value;
            equalJson(`${spec.setting}=${value} persiste y deja intacto el resto`,
                readFresh(settings), {...DEFAULTS, [spec.field]: expectedValue});
        }
    }

    // --- Cada lectura del panel, de forma independiente --------------------
    for (const [setting, key] of FLAG_SPECS) {
        const settings = freshSettings();
        settings.set_boolean(setting, false);
        equalJson(`ocultar ${key} solo apaga ${setting}`, readFresh(settings), {
            ...DEFAULTS,
            visible: {...DEFAULT_VISIBLE, [key]: false},
        });
        settings.set_boolean(setting, true);
        equalJson(`volver a activar ${key} restaura su valor`, readFresh(settings), DEFAULTS);
    }

    const hidden = freshSettings();
    for (const [setting] of FLAG_SPECS)
        hidden.set_boolean(setting, false);
    equalJson('ocultar todas las lecturas es una selección válida', readFresh(hidden), {
        ...DEFAULTS,
        visible: Object.fromEntries(FLAG_SPECS.map(([, key]) => [key, false])),
    });

    // --- Independencia de las preferencias de la barra ---------------------
    const bar = freshSettings();
    bar.set_int('download-mbps', 300);
    bar.set_int('upload-mbps', 500);
    bar.set_boolean('show-cpu', false);
    bar.set_boolean('show-upload', false);
    bar.set_uint('icon-cpu', 2);
    const barBefore = JSON.stringify(preferences.readPreferences(
        new Gio.Settings({settings_schema: schema})));

    for (const spec of SELECTOR_SPECS)
        bar.set_string(spec.setting, spec.choices.at(-1));
    for (const [setting] of FLAG_SPECS)
        bar.set_boolean(setting, false);

    const barAfter = JSON.stringify(preferences.readPreferences(
        new Gio.Settings({settings_schema: schema})));
    equal('cambiar todo el panel conserva las preferencias de la barra',
        barAfter, barBefore);
    equalJson('las opciones del panel guardadas se leen juntas', readFresh(bar), {
        intervalSeconds: 30,
        historySeconds: 600,
        layout: 'compact',
        visible: Object.fromEntries(FLAG_SPECS.map(([, key]) => [key, false])),
    });

    const touchedBar = freshSettings();
    touchedBar.set_boolean('show-cpu', false);
    touchedBar.set_boolean('show-download', false);
    touchedBar.set_int('download-mbps', 1);
    touchedBar.set_uint('icon-net', 5);
    equalJson('cambiar la barra no altera las preferencias del panel',
        readFresh(touchedBar), DEFAULTS);

    // --- Esquema antiguo, claves ausentes y lectura fallida ----------------
    const detailKeys = [...SELECTOR_SPECS.map(spec => spec.setting),
        ...FLAG_SPECS.map(([setting]) => setting)];
    let unknownReads = 0;
    const oldSchemaSettings = {
        settings_schema: {has_key: key => !detailKeys.includes(key)},
        get_string: key => {
            unknownReads++;
            throw new Error(`clave de texto ausente: ${key}`);
        },
        get_boolean: key => {
            unknownReads++;
            throw new Error(`clave booleana ausente: ${key}`);
        },
    };
    equalJson('un esquema antiguo usa los valores por defecto sin leer claves nuevas',
        detailPreferences.readDetailPreferences(oldSchemaSettings), DEFAULTS);
    equal('el esquema antiguo no consulta claves desconocidas', unknownReads, 0);

    let partialBoolReads = 0;
    const partialSettings = {
        settings_schema: {
            has_key: key => key === 'refresh-seconds',
        },
        get_string: () => '10',
        get_boolean: () => {
            partialBoolReads++;
            return false;
        },
    };
    equalJson('un esquema parcial lee solo la clave presente',
        detailPreferences.readDetailPreferences(partialSettings), {
            ...DEFAULTS,
            intervalSeconds: 10,
        });
    equal('el esquema parcial no consulta las claves ausentes',
        partialBoolReads, 0);

    const brokenSettings = {
        settings_schema: {has_key: () => true},
        get_string: () => {
            throw new Error('lectura fallida');
        },
        get_boolean: () => {
            throw new Error('lectura fallida');
        },
    };
    equalJson('si la lectura falla usa los valores por defecto',
        detailPreferences.readDetailPreferences(brokenSettings), DEFAULTS);

    const noSchemaSettings = {
        get_string: () => {
            throw new Error('sin esquema');
        },
        get_boolean: () => {
            throw new Error('sin esquema');
        },
    };
    equalJson('sin objeto de esquema usa los valores por defecto',
        detailPreferences.readDetailPreferences(noSchemaSettings), DEFAULTS);

    const invalidSettings = {
        settings_schema: {has_key: () => true},
        get_string: () => 'valor-no-admitido',
        get_boolean: () => 'no-es-booleano',
    };
    equalJson('valores inválidos vuelven a los valores por defecto',
        detailPreferences.readDetailPreferences(invalidSettings), DEFAULTS);
}

try {
    run();
} catch (e) {
    failures++;
    printerr(`FAIL error inesperado: ${e.message}`);
} finally {
    removeTree(tempRoot);
}

printerr(`${total - failures}/${total} comprobaciones OK`);
System.exit(failures === 0 ? 0 : 1);
