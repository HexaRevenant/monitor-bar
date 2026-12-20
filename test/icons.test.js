//! Tests del selector de iconos: tabla compartida, esquema GSettings,
//! elecciones independientes, persistencia, omisiones y glifos por defecto.
//!
//! Se ejecutan fuera del shell:  gjs -m test/icons.test.js

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import * as icons from '../extension/lib/icons.js';
import * as metrics from '../extension/lib/metrics.js';
import * as panel from '../extension/lib/panel.js';
import * as preferences from '../extension/lib/preferences.js';

let failures = 0;
let total = 0;

function check(name, ok, detail = '') {
    total++;
    if (ok) return;
    failures++;
    printerr(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
}

const equal = (name, actual, expected) =>
    check(name, actual === expected, `esperaba «${expected}», obtuve «${actual}»`);
const equalJson = (name, actual, expected) =>
    equal(name, JSON.stringify(actual), JSON.stringify(expected));

const tempRoot = GLib.dir_make_tmp('monitor-bar-icons-XXXXXX');
const tempPath = (...parts) => GLib.build_filenamev([tempRoot, ...parts]);
for (const dir of ['home', 'config', 'cache', 'data', 'state', 'runtime', 'schemas'])
    GLib.mkdir_with_parents(tempPath(dir), 0o700);
for (const [key, dir] of Object.entries({HOME: 'home', XDG_CONFIG_HOME: 'config',
    XDG_CACHE_HOME: 'cache', XDG_DATA_HOME: 'data', XDG_STATE_HOME: 'state', XDG_RUNTIME_DIR: 'runtime'}))
    GLib.setenv(key, tempPath(dir), true);
GLib.setenv('GSETTINGS_BACKEND', 'memory', true);

function removeTree(path) {
    const file = Gio.File.new_for_path(path);
    if (!file.query_exists(null)) return;
    if (file.query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null) === Gio.FileType.DIRECTORY) {
        const children = file.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        for (let info; (info = children.next_file(null));) removeTree(`${path}/${info.get_name()}`);
        children.close(null);
    }
    try { file.delete(null); } catch { /* resto temporal sin efecto en fallos */ }
}

const GIB = 1024 ** 3;
const FULL_SAMPLE = {cpu: 25, cpuTemp: 65, memory: {used: 32 * GIB, total: 64 * GIB},
    gpu: {util: 20, temp: 40, vramUsed: 2 * GIB, vramTotal: 16 * GIB}};
const FULL_RATES = {down: 88125000, up: 500000};
const EXPECTED = [
    ['cpu', 'icon-cpu', 'CPU', [0xf2db, 0xf0ee0, 0xf4bc]],
    ['cpuTemp', 'icon-cpu-temp', 'Temperatura de CPU', [0xf2c9, 0xf050f, 0xf2c7]],
    ['ram', 'icon-ram', 'RAM', [0xf1c0, 0xf061a, 0xe266]],
    ['gpu', 'icon-gpu', 'VGA', [0xf26c, 0xf08ae, 0xf4a9]],
    ['gpuTemp', 'icon-gpu-temp', 'Temperatura de VGA', [0xf2c9, 0xf050f, 0xf2c7]],
    ['vram', 'icon-vram', 'VRAM', [0xf233, 0xf035b, 0xf0a0]],
    ['net', 'icon-net', 'NET', [null, 0xf108, 0xf1eb]],
].map(([key, setting, title, codepoints]) => ({key, setting, title, codepoints}));

const glyphAt = (entry, choice) => entry.codepoints[choice] === null ? '' : String.fromCodePoint(entry.codepoints[choice]);
const choiceMap = (key, choice) => Object.fromEntries(EXPECTED.map(entry => [entry.key, entry.key === key ? choice : 0]));
const stripIcons = groups => groups.map(({icon, ...rest}) => rest);
const hideAll = {cpu: false, cpuTemp: false, ram: false, gpu: false, gpuTemp: false, vram: false, download: false, upload: false};
const onlyVisible = key => key === 'net' ? {...hideAll, download: true} : {...hideAll, [key]: true};

let schema;
function setupSchema() {
    const root = GLib.path_get_dirname(GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]));
    const [ok, out, err, status] = GLib.spawn_sync(null,
        ['glib-compile-schemas', '--strict', `--targetdir=${tempPath('schemas')}`,
            GLib.build_filenamev([root, 'extension', 'schemas'])],
        null, GLib.SpawnFlags.SEARCH_PATH, null);
    if (!ok || status !== 0) throw new Error(`glib-compile-schemas falló (${status}): ${new TextDecoder().decode(err)}${new TextDecoder().decode(out)}`);
    schema = Gio.SettingsSchemaSource.new_from_directory(tempPath('schemas'), null, false).lookup(preferences.SCHEMA_ID, true);
    if (!schema) throw new Error(`no se encontró el esquema ${preferences.SCHEMA_ID}`);
}

function freshSettings() {
    const settings = new Gio.Settings({settings_schema: schema});
    for (const entry of EXPECTED) if (schema.has_key(entry.setting)) settings.reset(entry.setting);
    return settings;
}
function run() {
    setupSchema();
    equal('la tabla compartida tiene siete indicadores', icons.ICON_OPTIONS.length, EXPECTED.length);
    for (const entry of EXPECTED) {
        const option = icons.ICON_OPTIONS.find(item => item.key === entry.key);
        equalJson(`${entry.key}: metadatos y glifos verificados`, [option?.setting, option?.title,
            option?.choices?.map(item => item.glyph ? item.glyph.codePointAt(0) : null)], [entry.setting, entry.title, entry.codepoints]);
        check(`${entry.key}: nombres legibles en español`, option?.choices?.every(item =>
            typeof item.label === 'string' && item.label.length > 0 && !item.label.includes('nf-')));
        const settings = freshSettings();
        check(`${entry.setting}: clave 0..2 y valor por defecto 0`,
            schema.has_key(entry.setting) && settings.get_uint(entry.setting) === 0 &&
            JSON.stringify(settings.get_range(entry.setting).recursiveUnpack()[1]) === '[0,2]');
    }

    const zeros = choiceMap(null, 0);
    const defaults = preferences.readPreferences(freshSettings());
    equalJson('por defecto: DEFAULT_PREFERENCES y lectura coinciden en cero', [preferences.DEFAULT_PREFERENCES.icons, defaults.icons], [zeros, zeros]);
    equalJson('resolveIcons sin datos conserva los iconos actuales', icons.resolveIcons(null), Object.fromEntries(EXPECTED.map(entry => [entry.key, glyphAt(entry, 0)])));

    for (const entry of EXPECTED) for (const choice of [0, 1, 2]) {
        const settings = freshSettings();
        if (choice !== 0) settings.set_uint(entry.setting, choice);
        const read = preferences.readPreferences(new Gio.Settings({settings_schema: schema}));
        equalJson(`${entry.setting}=${choice}: persiste sin alterar otros`, read.icons, choiceMap(entry.key, choice));
        equalJson(`${entry.setting}=${choice}: glifos por indicador`, icons.resolveIcons(read.icons), Object.fromEntries(EXPECTED.map(other => [other.key, glyphAt(other, other.key === entry.key ? choice : 0)])));
        const groups = panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES, preferences.normalizePreferences({...read, visible: onlyVisible(entry.key)}));
        const glyph = glyphAt(entry, choice);
        equal(`${entry.setting}=${choice}: deja solo su grupo`, groups.length, 1);
        if (glyph) equal(`${entry.setting}=${choice}: dibuja su glifo`, groups[0]?.icon, glyph);
        else check(`${entry.setting}=${choice}: omite el icono vacío`, !Object.hasOwn(groups[0] ?? {}, 'icon'));
    }

    const normalized = preferences.normalizePreferences({icons: {cpu: 9, cpuTemp: -1, ram: 'x', gpu: 1, gpuTemp: 2, vram: 1.5, net: 2}});
    equalJson('normaliza elecciones válidas y descarta inválidas', normalized.icons, {cpu: 0, cpuTemp: 0, ram: 0, gpu: 1, gpuTemp: 2, vram: 0, net: 2});

    const allSecond = Object.fromEntries(EXPECTED.map(entry => [entry.key, 2]));
    const chosen = preferences.normalizePreferences({icons: allSecond});
    const defaultFull = panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES, null);
    const chosenFull = panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES, chosen);
    equalJson('elegir iconos no cambia textos, avisos ni NET', stripIcons(chosenFull), stripIcons(defaultFull));
    equalJson('todo oculto con iconos elegidos no deja grupos', panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES, preferences.normalizePreferences({icons: allSecond, visible: hideAll})), []);
    equalJson('sin sensores ni tasas no aparecen grupos con iconos elegidos', panel.formatPanelGroups({}, null, chosen), []);
    equalJson('sin tasas no aparece NET aunque tenga icono elegido', panel.formatPanelGroups(FULL_SAMPLE, null, chosen).filter(g => g.label === 'NET'), []);
    equalJson('un sensor parcial solo muestra su grupo con el icono elegido', panel.formatPanelGroups({cpu: 7}, null, chosen), [{icon: glyphAt(EXPECTED[0], 2), label: 'CPU', value: '7%'}]);

    equalJson('formatGroups usa el icono de la métrica presente, no la posición', metrics.formatGroups({gpu: {util: 20}}, {cpu: '\uf4bc', gpu: '\u{f08ae}'}), [{icon: '\u{f08ae}', label: 'VGA', value: '20%'}]);

    let legacyReads = 0;
    const legacy = {settings_schema: {has_key: key => !key.startsWith('icon-')}, get_int: () => 940, get_boolean: () => true,
        get_uint: () => { legacyReads++; throw new Error('clave inexistente en el esquema compilado'); }};
    const legacyPrefs = preferences.readPreferences(legacy);
    equal('el esquema viejo no consulta claves de icono ausentes', legacyReads, 0);
    equalJson('el esquema viejo usa las elecciones por defecto', legacyPrefs.icons, zeros);
}

try {
    run();
} catch (e) {
    failures++; printerr(`FAIL error inesperado: ${e.message}`);
} finally {
    removeTree(tempRoot);
}

printerr(`${total - failures}/${total} comprobaciones OK`);
System.exit(failures === 0 ? 0 : 1);
