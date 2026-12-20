//! Tests de las preferencias de la barra: esquema GSettings, valores por
//! defecto, persistencia, límites de red y visibilidad de cada indicador.
//!
//! Se ejecutan fuera del shell:  gjs -m test/preferences.test.js

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import * as metrics from '../extension/lib/metrics.js';
import * as panel from '../extension/lib/panel.js';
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

function equal(name, actual, expected) {
    check(name, actual === expected, `esperaba «${expected}», obtuve «${actual}»`);
}

function repoRoot() {
    const here = GLib.path_get_dirname(
        GLib.filename_from_uri(import.meta.url)[0]);
    return GLib.path_get_dirname(here);
}

const tempRoot = GLib.dir_make_tmp('monitor-bar-prefs-XXXXXX');

function tempPath(...parts) {
    return GLib.build_filenamev([tempRoot, ...parts]);
}

for (const dir of ['home', 'config', 'cache', 'data', 'state', 'runtime', 'schemas'])
    GLib.mkdir_with_parents(tempPath(dir), 0o700);

const isolatedEnv = {
    HOME: tempPath('home'),
    XDG_CONFIG_HOME: tempPath('config'),
    XDG_CACHE_HOME: tempPath('cache'),
    XDG_DATA_HOME: tempPath('data'),
    XDG_STATE_HOME: tempPath('state'),
    XDG_RUNTIME_DIR: tempPath('runtime'),
    GSETTINGS_BACKEND: 'memory',
};
for (const [key, value] of Object.entries(isolatedEnv))
    GLib.setenv(key, value, true);

function removeTree(path) {
    const file = Gio.File.new_for_path(path);
    if (!file.query_exists(null))
        return;

    if (file.query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null) ===
        Gio.FileType.DIRECTORY) {
        let enumerator = null;
        try {
            enumerator = file.enumerate_children('standard::name',
                Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
            const names = [];
            for (let info = enumerator.next_file(null); info; info = enumerator.next_file(null))
                names.push(info.get_name());
            enumerator.close(null);
            enumerator = null;
            for (const name of names)
                removeTree(GLib.build_filenamev([path, name]));
        } catch {
            if (enumerator)
                enumerator.close(null);
        }
    }

    try {
        file.delete(null);
    } catch {
        // El directorio temporal se limpia al final; si algo quedó, no oculta fallos.
    }
}

const schemaFile = 'org.gnome.shell.extensions.monitor-bar.gschema.xml';
let schema = null;

function setupSchema() {
    const sourcePath = GLib.build_filenamev([
        repoRoot(), 'extension', 'schemas', schemaFile,
    ]);
    const [ok, bytes] = GLib.file_get_contents(sourcePath);
    if (!ok)
        throw new Error(`no se pudo leer ${sourcePath}`);

    const target = tempPath('schemas', schemaFile);
    if (!GLib.file_set_contents(target, bytes))
        throw new Error(`no se pudo copiar ${schemaFile} al temporal`);

    const [spawned, stdout, stderr, status] = GLib.spawn_sync(
        null,
        ['glib-compile-schemas', '--strict', tempPath('schemas')],
        null,
        GLib.SpawnFlags.SEARCH_PATH,
        null);
    if (!spawned || status !== 0) {
        throw new Error(`glib-compile-schemas falló (${status}): ${
            new TextDecoder().decode(stderr)}${new TextDecoder().decode(stdout)}`);
    }

    const source = Gio.SettingsSchemaSource.new_from_directory(
        tempPath('schemas'), null, false);
    schema = source.lookup(preferences.SCHEMA_ID, true);
    if (!schema)
        throw new Error(`el esquema ${preferences.SCHEMA_ID} no se compiló`);
}

function newSettings() {
    return new Gio.Settings({settings_schema: schema});
}

function freshSettings() {
    const settings = newSettings();
    for (const option of preferences.NET_LIMIT_OPTIONS)
        settings.reset(option.setting);
    for (const option of preferences.VISIBILITY_OPTIONS)
        settings.reset(option.setting);
    return settings;
}

const GIB = 1024 ** 3;
const EQUIPMENT_GROUPS = [
    {icon: metrics.ICONS.cpu, label: 'CPU', value: '25%'},
    {icon: metrics.ICONS.temp, label: 'CPU', value: '65°'},
    {icon: metrics.ICONS.ram, label: 'RAM', value: '33.4/61G'},
    {icon: metrics.ICONS.gpu, label: 'VGA', value: '20%'},
    {icon: metrics.ICONS.temp, label: 'VGA', value: '40°'},
    {icon: metrics.ICONS.vram, label: 'VRAM', value: '2.7/16G'},
];
const FULL_SAMPLE = {
    cpu: 25,
    cpuTemp: 65,
    memory: {used: 33.4 * GIB, total: 61 * GIB},
    gpu: {util: 20, temp: 40, vramUsed: 2.7 * GIB, vramTotal: 16 * GIB},
};
const FULL_RATES = {down: 88125000, up: 500000};
const EXPECTED_NET = {
    label: 'NET',
    parts: [
        {text: '↓'},
        {value: '84M/s', alert: 'amber'},
        {text: '↑'},
        {value: '488K/s'},
    ],
};

function netAlerts(group) {
    const result = {down: null, up: null};
    const parts = group?.parts ?? [];
    for (let index = 0; index + 1 < parts.length; index += 2) {
        if (parts[index].text === '↓')
            result.down = parts[index + 1].alert ?? null;
        if (parts[index].text === '↑')
            result.up = parts[index + 1].alert ?? null;
    }
    return result;
}

function run() {
    setupSchema();

    // --- Esquema, metadatos y valores por defecto --------------------------
    equal('el esquema usa el id de la extensión',
        schema.get_id(), preferences.SCHEMA_ID);
    equal('el esquema usa la ruta bajo /org/gnome/shell/extensions',
        schema.get_path(), preferences.SCHEMA_PATH);

    const metadataPath = GLib.build_filenamev([repoRoot(), 'extension', 'metadata.json']);
    const [metaOk, metaBytes] = GLib.file_get_contents(metadataPath);
    if (!metaOk)
        throw new Error(`no se pudo leer ${metadataPath}`);
    const metadata = JSON.parse(new TextDecoder().decode(metaBytes));
    equal('metadata.json declara settings-schema',
        metadata['settings-schema'], preferences.SCHEMA_ID);
    check('la descripción anuncia la red y la visibilidad configurable',
        /red/i.test(metadata.description) && /visibilidad/i.test(metadata.description),
        metadata.description);

    for (const option of preferences.NET_LIMIT_OPTIONS)
        check(`el esquema define ${option.setting}`, schema.has_key(option.setting));
    for (const option of preferences.VISIBILITY_OPTIONS)
        check(`el esquema define ${option.setting}`, schema.has_key(option.setting));

    const defaults = freshSettings();
    equal('download-mbps arranca en 940', defaults.get_int('download-mbps'), 940);
    equal('upload-mbps arranca en 940', defaults.get_int('upload-mbps'), 940);
    for (const option of preferences.VISIBILITY_OPTIONS)
        equal(`${option.setting} arranca activo`, defaults.get_boolean(option.setting), true);

    for (const option of preferences.NET_LIMIT_OPTIONS) {
        const range = defaults.get_range(option.setting).recursiveUnpack()[1];
        equal(`${option.setting} acepta el mínimo sensible`,
            range[0], preferences.MIN_MAX_MBPS);
        equal(`${option.setting} acepta el máximo sensible`,
            range[1], preferences.MAX_MAX_MBPS);
    }

    const byDefault = preferences.readPreferences(freshSettings());
    equal('sin datos guardados coincide con DEFAULT_PREFERENCES',
        JSON.stringify(byDefault), JSON.stringify(preferences.DEFAULT_PREFERENCES));
    equal('sin GSettings la bajada usa 940', preferences.readPreferences(null).maxDownMbps, 940);
    equal('sin GSettings la subida usa 940', preferences.readPreferences(null).maxUpMbps, 940);

    // --- Persistencia y límites separados ----------------------------------
    const saved = freshSettings();
    saved.set_int('download-mbps', 300);
    saved.set_int('upload-mbps', 940);
    equal('persiste el máximo de bajada',
        preferences.readPreferences(saved).maxDownMbps, 300);
    equal('persiste el máximo de subida',
        preferences.readPreferences(saved).maxUpMbps, 940);
    equal('otra instancia lee el máximo de bajada guardado',
        preferences.readPreferences(newSettings()).maxDownMbps, 300);
    equal('otra instancia lee el máximo de subida guardado',
        preferences.readPreferences(newSettings()).maxUpMbps, 940);

    const values = freshSettings();
    values.set_boolean('show-cpu', false);
    values.set_boolean('show-upload', false);
    const partialRead = preferences.readPreferences(values);
    equal('ocultar CPU se recuerda', partialRead.visible.cpu, false);
    equal('ocultar subida se recuerda', partialRead.visible.upload, false);
    equal('las demás visibilidades siguen activas', partialRead.visible.ram, true);
    equal('la bajada no se afecta al ocultar la subida', partialRead.visible.download, true);

    // --- Validación de máximos ---------------------------------------------
    equal('un máximo en cero vuelve a 940', preferences.sanitizeMaxMbps(0), 940);
    equal('un máximo negativo vuelve a 940', preferences.sanitizeMaxMbps(-50), 940);
    equal('un máximo no numérico vuelve a 940',
        preferences.sanitizeMaxMbps(Number.NaN), 940);
    equal('un máximo menor que 1 se limita a 1',
        preferences.sanitizeMaxMbps(0.4), preferences.MIN_MAX_MBPS);
    equal('un máximo por encima del rango se limita al tope',
        preferences.sanitizeMaxMbps(200000), preferences.MAX_MAX_MBPS);
    // --- Panel: valores por defecto y máximos separados -------------------
    equal('hay dos filas de máximo de red', preferences.NET_LIMIT_OPTIONS.length, 2);
    equal('hay ocho interruptores de visibilidad', preferences.VISIBILITY_OPTIONS.length, 8);

    const defaultGroups = panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES, null);
    equal('sin preferencias se ven todos los grupos con 940 Mbps por defecto',
        JSON.stringify(defaultGroups),
        JSON.stringify([...EQUIPMENT_GROUPS, EXPECTED_NET]));

    const savedLimits = freshSettings();
    savedLimits.set_int('download-mbps', 500);
    savedLimits.set_int('upload-mbps', 940);
    const persistedNet = panel.formatPanelGroups(FULL_SAMPLE,
        {down: 46875000, up: 105750000},
        preferences.readPreferences(newSettings())).at(-1);
    equal('el máximo de bajada persistido decide su aviso',
        netAlerts(persistedNet).down, 'amber');
    equal('el máximo de subida persistido decide su aviso',
        netAlerts(persistedNet).up, 'red');

    const asymmetricCases = [
        ['bajada a 500 y subida a 940',
            {maxDownMbps: 500, maxUpMbps: 940},
            {down: 46875000, up: 105750000},
            {down: 'amber', up: 'red'}],
        ['bajada a 940 y subida a 500',
            {maxDownMbps: 940, maxUpMbps: 500},
            {down: 105750000, up: 46875000},
            {down: 'red', up: 'amber'}],
        ['bajada a 500 justo por debajo de 75 %',
            {maxDownMbps: 500, maxUpMbps: 940},
            {down: 46874999, up: 0},
            {down: null, up: null}],
    ];
    for (const [name, limits, rates, expected] of asymmetricCases) {
        const net = panel.formatPanelGroups(FULL_SAMPLE, rates, limits).at(-1);
        equal(`${name}: aviso de bajada`, netAlerts(net).down, expected.down);
        equal(`${name}: aviso de subida`, netAlerts(net).up, expected.up);
    }

    const sameRate = panel.formatPanelGroups(FULL_SAMPLE, {down: 46875000, up: 0},
        {maxDownMbps: 940, maxUpMbps: 940}).at(-1);
    equal('la tasa de 500 Mbps queda sin aviso si el máximo es 940',
        netAlerts(sameRate).down, null);

    // --- Visibilidad independiente de cada grupo --------------------------
    const equipmentToggles = [
        ['show-cpu', 0],
        ['show-cpu-temp', 1],
        ['show-ram', 2],
        ['show-gpu', 3],
        ['show-gpu-temp', 4],
        ['show-vram', 5],
    ];
    for (const [setting, hiddenIndex] of equipmentToggles) {
        const settings = freshSettings();
        settings.set_boolean(setting, false);
        const groups = panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES,
            preferences.readPreferences(settings));
        const expected = EQUIPMENT_GROUPS.filter((_group, index) => index !== hiddenIndex);
        equal(`ocultar ${setting} quita solo su grupo y conserva NET`,
            JSON.stringify(groups), JSON.stringify([...expected, EXPECTED_NET]));
    }

    const onlyUploadSettings = freshSettings();
    onlyUploadSettings.set_boolean('show-download', false);
    const onlyUpload = panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES,
        preferences.readPreferences(onlyUploadSettings));
    equal('ocultar la bajada deja solo la subida en NET',
        JSON.stringify(onlyUpload),
        JSON.stringify([...EQUIPMENT_GROUPS, {label: 'NET', parts: [
            {text: '↑'}, {value: '488K/s'},
        ]}]));

    const onlyDownloadSettings = freshSettings();
    onlyDownloadSettings.set_boolean('show-upload', false);
    const onlyDownload = panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES,
        preferences.readPreferences(onlyDownloadSettings));
    equal('ocultar la subida conserva el aviso propio de la bajada',
        JSON.stringify(onlyDownload),
        JSON.stringify([...EQUIPMENT_GROUPS, {label: 'NET', parts: [
            {text: '↓'}, {value: '84M/s', alert: 'amber'},
        ]}]));

    const noNetSettings = freshSettings();
    noNetSettings.set_boolean('show-download', false);
    noNetSettings.set_boolean('show-upload', false);
    const noNet = panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES,
        preferences.readPreferences(noNetSettings));
    equal('sin las dos direcciones NET no deja grupo ni flechas',
        JSON.stringify(noNet), JSON.stringify(EQUIPMENT_GROUPS));

    // --- Todo oculto y vuelta a activar -----------------------------------
    const offSettings = freshSettings();
    for (const option of preferences.VISIBILITY_OPTIONS)
        offSettings.set_boolean(option.setting, false);
    const offPreferences = preferences.readPreferences(offSettings);
    const allOff = Object.values(offPreferences.visible).every(value => value === false);
    check('las ocho visibilidades se guardan apagadas', allOff,
        JSON.stringify(offPreferences.visible));
    const hiddenGroups = panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES, offPreferences);
    equal('con todo oculto no quedan grupos ni separadores',
        JSON.stringify(hiddenGroups), '[]');

    offSettings.set_boolean('show-ram', true);
    const restoredOne = panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES,
        preferences.readPreferences(offSettings));
    equal('volver a activar RAM recupera solo su grupo',
        JSON.stringify(restoredOne), JSON.stringify([EQUIPMENT_GROUPS[2]]));

    for (const option of preferences.VISIBILITY_OPTIONS)
        offSettings.set_boolean(option.setting, true);
    const restoredAll = panel.formatPanelGroups(FULL_SAMPLE, FULL_RATES,
        preferences.readPreferences(offSettings));
    equal('volver a activar todo recupera los siete grupos',
        JSON.stringify(restoredAll), JSON.stringify([...EQUIPMENT_GROUPS, EXPECTED_NET]));

    // --- Sensores ausentes o datos parciales ------------------------------
    const partialGroups = panel.formatPanelGroups({
        cpu: 7,
        memory: {used: 8 * GIB, total: 16 * GIB},
    }, null);
    equal('con datos parciales salen solo los grupos disponibles',
        JSON.stringify(partialGroups), JSON.stringify([
            {icon: metrics.ICONS.cpu, label: 'CPU', value: '7%'},
            {icon: metrics.ICONS.ram, label: 'RAM', value: '8.0/16G'},
        ]));

    const hiddenPartial = panel.formatPanelGroups({cpu: 7, cpuTemp: 65}, null,
        {visible: {cpu: false, cpuTemp: false}});
    equal('ocultar lecturas ausentes tampoco crea grupos vacíos',
        JSON.stringify(hiddenPartial), '[]');

    const gpuPartial = panel.formatPanelGroups({
        gpu: {util: 20, temp: null, vramUsed: null, vramTotal: null},
    }, null);
    equal('una GPU parcial solo muestra el dato que sí existe',
        JSON.stringify(gpuPartial), JSON.stringify([
            {icon: metrics.ICONS.gpu, label: 'VGA', value: '20%'},
        ]));
    const hiddenGpuPartial = panel.formatPanelGroups({
        gpu: {util: 20, temp: null, vramUsed: null, vramTotal: null},
    }, null, {visible: {gpu: false}});
    equal('ocultar la GPU parcial no deja grupos ni avisos',
        JSON.stringify(hiddenGpuPartial), '[]');

    const zeroMemory = panel.formatPanelGroups({
        memory: {used: 10 * GIB, total: 0},
    }, null);
    equal('una memoria con total cero no inventa un grupo',
        JSON.stringify(zeroMemory), '[]');

    const partialDown = panel.formatPanelGroups({}, {down: 500000});
    equal('sin subida NET dibuja solo la bajada',
        JSON.stringify(partialDown), JSON.stringify([{label: 'NET', parts: [
            {text: '↓'}, {value: '488K/s'},
        ]}]));
    const partialDownHidden = panel.formatPanelGroups({},
        {down: 500000}, {visible: {download: false}});
    equal('si se oculta la única dirección presente no queda NET',
        JSON.stringify(partialDownHidden), '[]');

    const partialUp = panel.formatPanelGroups({}, {up: 500000},
        {visible: {download: false}});
    equal('con subida presente y bajada oculta queda solo la subida',
        JSON.stringify(partialUp), JSON.stringify([{label: 'NET', parts: [
            {text: '↑'}, {value: '488K/s'},
        ]}]));

    const noData = panel.formatPanelGroups({}, null, null);
    equal('sin ninguna lectura no hay grupos', JSON.stringify(noData), '[]');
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
