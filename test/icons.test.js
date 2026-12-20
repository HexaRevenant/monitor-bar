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
    ['cpu', 'icon-cpu', 'CPU', [0xf2db, 0xf0ee0, 0xf4bc, 0xf0edf, 0xf1913, 0xf0697, 0xf061a, 0xeabe, 0xf01c5, 0xf0322]],
    ['cpuTemp', 'icon-cpu-temp', 'Temperatura de CPU', [0xf2c9, 0xf050f, 0xf2c7, 0xf2cb, 0xf2ca, 0xf2c8, 0xf0504, 0xf10c2, 0xf10c3, 0xf0393]],
    ['ram', 'icon-ram', 'RAM', [0xf1c0, 0xf061a, 0xe266, 0xefc5, 0xf02ca, 0xf104b, 0xf129e, 0xef61, 0xf0249, 0xf0a23]],
    ['gpu', 'icon-gpu', 'VGA', [0xf26c, 0xf08ae, 0xf4a9, 0xf0379, 0xf037a, 0xf07c0, 0xf01c4, 0xf07fd, 0xf0118, 0xf02e9]],
    ['gpuTemp', 'icon-gpu-temp', 'Temperatura de VGA', [0xf2c9, 0xf050f, 0xf2c7, 0xf2cb, 0xf2ca, 0xf2c8, 0xf0504, 0xf10c2, 0xf10c3, 0xf0393]],
    ['vram', 'icon-vram', 'VRAM', [0xf233, 0xf035b, 0xf0a0, 0xf048d, 0xf0490, 0xf0492, 0xf01bc, 0xf0567, 0xf152e, 0xf1c8]],
    ['net', 'icon-net', 'NET', [null, 0xf108, 0xf1eb, 0xef09, 0xef44, 0xf0ac, 0xf0469, 0xf11e2, 0xf0317, 0xf0c2]],
].map(([key, setting, title, codepoints]) => ({key, setting, title, codepoints}));

const CHOICE_COUNT = 10;
const LEGACY_LABELS = {
    cpu: ['Microchip', 'CPU de 64 bits', 'Procesador'],
    cpuTemp: ['Termómetro medio', 'Termómetro', 'Termómetro lleno'],
    ram: ['Base de datos', 'Memoria', 'Módulo'],
    gpu: ['Pantalla', 'Tarjeta gráfica', 'Monitor'],
    gpuTemp: ['Termómetro medio', 'Termómetro', 'Termómetro lleno'],
    vram: ['Servidor', 'Memoria de video', 'Almacenamiento'],
    net: ['Sin icono', 'Equipo', 'Wi-Fi'],
};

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
    equal('MAX_ICON_CHOICE es la última de diez opciones', icons.MAX_ICON_CHOICE, CHOICE_COUNT - 1);
    for (const entry of EXPECTED) {
        const option = icons.ICON_OPTIONS.find(item => item.key === entry.key);
        equalJson(`${entry.key}: metadatos y glifos verificados`, [option?.setting, option?.title,
            option?.choices?.map(item => item.glyph ? item.glyph.codePointAt(0) : null)], [entry.setting, entry.title, entry.codepoints]);
        check(`${entry.key}: nombres legibles en español`, option?.choices?.every(item =>
            typeof item.label === 'string' && item.label.length > 0 && !item.label.includes('nf-')));
        equal(`${entry.key}: diez opciones por selector`, option?.choices?.length, CHOICE_COUNT);
        check(`${entry.key}: glifos y nombres distintos`, option?.choices &&
            new Set(option.choices.map(item => item.glyph)).size === CHOICE_COUNT &&
            new Set(option.choices.map(item => item.label)).size === CHOICE_COUNT);
        equalJson(`${entry.key}: conserva las tres elecciones originales en orden`,
            option?.choices?.slice(0, 3).map(item => [item.label, item.glyph]),
            LEGACY_LABELS[entry.key].map((label, index) => [label, glyphAt(entry, index)]));
        const settings = freshSettings();
        check(`${entry.setting}: clave 0..9 y valor por defecto 0`,
            schema.has_key(entry.setting) && settings.get_uint(entry.setting) === 0 &&
            JSON.stringify(settings.get_range(entry.setting).recursiveUnpack()[1]) === '[0,9]');
    }

    const zeros = choiceMap(null, 0);
    const defaults = preferences.readPreferences(freshSettings());
    equalJson('por defecto: DEFAULT_PREFERENCES y lectura coinciden en cero', [preferences.DEFAULT_PREFERENCES.icons, defaults.icons], [zeros, zeros]);
    equalJson('resolveIcons sin datos conserva los iconos actuales', icons.resolveIcons(null), Object.fromEntries(EXPECTED.map(entry => [entry.key, glyphAt(entry, 0)])));

    for (const entry of EXPECTED) for (let choice = 0; choice < CHOICE_COUNT; choice++) {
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

    const fullRange = {cpu: 3, cpuTemp: 4, ram: 5, gpu: 6, gpuTemp: 7, vram: 8, net: 9};
    const fullSettings = freshSettings();
    for (const entry of EXPECTED) fullSettings.set_uint(entry.setting, fullRange[entry.key]);
    const fullRead = preferences.readPreferences(new Gio.Settings({settings_schema: schema}));
    equalJson('las siete elecciones altas persisten juntas', fullRead.icons, fullRange);
    equalJson('resolveIcons resuelve las siete elecciones altas', icons.resolveIcons(fullRead.icons),
        Object.fromEntries(EXPECTED.map(entry => [entry.key, glyphAt(entry, fullRange[entry.key])])));

    const normalized = preferences.normalizePreferences({icons: {cpu: 10, cpuTemp: -1, ram: 'x', gpu: 9, gpuTemp: 2, vram: 1.5, net: 10}});
    equalJson('normaliza índice 9 válido y descarta inválidos como 10', normalized.icons, {cpu: 0, cpuTemp: 0, ram: 0, gpu: 9, gpuTemp: 2, vram: 0, net: 0});
    equalJson('el índice 10 vuelve al icono por defecto', icons.resolveIcons({cpu: 10, gpu: 9}),
        Object.fromEntries(EXPECTED.map(entry => [entry.key, glyphAt(entry, entry.key === 'gpu' ? 9 : 0)])));

    const allNine = Object.fromEntries(EXPECTED.map(entry => [entry.key, 9]));
    const chosen = preferences.normalizePreferences({icons: allNine});
    const defaultFull = panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES, null);
    const chosenFull = panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES, chosen);
    equalJson('elegir iconos no cambia textos, avisos ni NET', stripIcons(chosenFull), stripIcons(defaultFull));
    equalJson('todo oculto con iconos elegidos no deja grupos', panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES, preferences.normalizePreferences({icons: allNine, visible: hideAll})), []);
    equalJson('sin sensores ni tasas no aparecen grupos con iconos elegidos', panel.formatPanelGroups({}, null, chosen), []);
    equalJson('sin tasas no aparece NET aunque tenga icono elegido', panel.formatPanelGroups(FULL_SAMPLE, null, chosen).filter(g => g.label === 'NET'), []);
    equalJson('un sensor parcial solo muestra su grupo con el icono elegido', panel.formatPanelGroups({cpu: 7}, null, chosen), [{icon: glyphAt(EXPECTED[0], 9), label: 'CPU', value: '7%'}]);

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
