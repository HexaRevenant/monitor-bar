//! Datos de las vistas alternativas (resumen y detalle compacto), sin abrir
//! el shell: gjs -m test/alternateViews.test.js

import System from 'system';

import * as alerts from '../extension/lib/alerts.js';
import * as details from '../extension/lib/details.js';
import {rates} from '../extension/lib/metrics.js';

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
    check(name, JSON.stringify(actual) === JSON.stringify(expected),
        `esperaba ${JSON.stringify(expected)}, obtuve ${JSON.stringify(actual)}`);
}

function near(name, actual, expected, tolerance = 1e-6) {
    check(name, Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
        `esperaba ~${expected}, obtuve ${JSON.stringify(actual)}`);
}

function formatDetails(...args) {
    return new details.DetailHistory().update(...args);
}

// Solo el valor actual recibe markup. El resto se entrega como texto plano.
function current(row) {
    let result;
    alerts.paintValue({clutter_text: {set_markup: text => { result = text; }}}, row.current);
    return result;
}

const MiB = 1024 ** 2;
const GiB = 1024 ** 3;
const sample = {
    cpu: 82, cpuTemp: 55, memory: {used: 33.4 * GiB, total: 61 * GiB},
    gpu: {util: 24, temp: 86, vramUsed: Math.ceil(9.2 * GiB), vramTotal: 16 * GiB},
};
const net = rates({rx: 0, tx: 0}, {rx: 88 * MiB * 5.5, tx: 105 * MiB * 5.5}, 5.5);
const preferences = {
    visible: {cpu: false, cpuTemp: false, ram: false, gpu: false, gpuTemp: false,
        vram: false, download: false, upload: false},
    icons: {cpu: 2, cpuTemp: 2, ram: 3, gpu: 2, gpuTemp: 3, vram: 3, net: 1},
};
const root = {mount: '/', used: 96 * GiB, total: 256 * GiB, free: 160 * GiB,
    readBps: 18 * MiB, writeBps: 4 * MiB};

const complete = formatDetails(sample, net, preferences, [root]);
const byKey = new Map(complete.readings.map(row => [row.key, row]));

// --- Campos nuevos, sin cambiar los existentes -----------------------------
equal('las lecturas conservan key, current y sub ya formateados',
    complete.readings.map(row => [row.key, current(row), row.sub]), [
        ['cpu', '<span foreground="#ffb020">82</span>%', 'Alerta ámbar'],
        ['cpuTemp', '55 °C', 'Normal'],
        ['ram', '33.4/61 GiB', '27.6 libres · 55%'],
        ['gpu', '24%', 'Normal'],
        ['gpuTemp', '<span foreground="#ff6b6b">86</span> °C', 'Alerta roja'],
        ['vram', '9.2/16 GiB', '6.8 libres · 58%'],
        ['down', '↓ <span foreground="#ffb020">88</span> MiB/s', 'Alerta ámbar · 738/940 Mbps'],
        ['up', '↑ <span foreground="#ff6b6b">105</span> MiB/s', 'Alerta roja · 881/940 Mbps'],
    ]);
equal('las lecturas nuevas conservan raw y etiquetas',
    complete.readings.map(row => [row.key, row.raw, row.label]),
    complete.readings.map((row, i) => [row.key, i === 0 ? 82 : row.raw, row.label]));
near('CPU guarda su proporción para el medidor', byKey.get('cpu').fraction, 0.82);
near('RAM guarda proporción y espacio libre con unidad',
    byKey.get('ram').fraction, 33.4 / 61);
equal('RAM expone unidad, libre y porcentaje del espacio',
    [byKey.get('ram').unit, byKey.get('ram').free, byKey.get('ram').percent],
    ['GiB', 27.6, 55]);
near('VRAM guarda su proporción', byKey.get('vram').fraction, Math.ceil(9.2 * GiB) / (16 * GiB));
near('la bajada expone Mbps reales, máximo y proporción',
    byKey.get('down').mbps, 88 * MiB * 8 / 1e6);
equal('la bajada usa el máximo configurado', byKey.get('down').maxMbps, 940);
near('la proporción de red sale de Mbps/máximo',
    byKey.get('down').fraction, (88 * MiB * 8 / 1e6) / 940);
near('la subida expone Mbps reales, máximo y proporción',
    byKey.get('up').mbps, 105 * MiB * 8 / 1e6);
equal('la subida usa su máximo configurado', byKey.get('up').maxMbps, 940);

const volume = complete.volumes[0];
equal('los volúmenes conservan current, sub y actividad ya formateados',
    [volume.key, volume.label, current(volume), volume.sub, volume.activity],
    ['disk:/', 'Sistema /', '96/256 GiB', '160 GiB libres · 38% usados',
        'Lectura 18 MiB/s · Escritura 4 MiB/s']);
equal('los volúmenes exponen el montaje literal y espacio libre',
    [volume.mount, volume.unit, volume.free, volume.percent], ['/', 'GiB', 160, 38]);
near('los volúmenes guardan su proporción usada', volume.fraction, 96 / 256);
equal('se conservan los mensajes de discos y los montajes largos literales', [
    complete.diskMessage,
    formatDetails(null, null, null, []).diskMessage,
    formatDetails(null, null, null, [{...root, mount: '/<a&b>'}]).volumes[0].label,
    formatDetails(null, null, null, [{...root, mount: '/<a&b>'}]).volumes[0].mount,
], ['', 'Sin volúmenes locales', '/<a&b>', '/<a&b>']);

// --- Umbrales de la tabla ---------------------------------------------------
equal('alerts.js exporta los cuatro pares de límites congelados',
    [alerts.USAGE, alerts.MEMORY, alerts.CPU_TEMP, alerts.GPU_TEMP].map(limits =>
        limits && [limits.amber, limits.red]), [
        [75, 90], [0.8, 0.95], [75, 90], [70, 85],
    ]);
check('los límites exportados siguen congelados',
    [alerts.USAGE, alerts.MEMORY, alerts.CPU_TEMP, alerts.GPU_TEMP]
        .every(limits => Object.isFrozen(limits)));

const limits = formatDetails(sample,
    rates({rx: 0, tx: 0}, {rx: 88 * MiB * 5.5, tx: 105 * MiB * 5.5}, 5.5),
    preferences, [root]);
const limitsByKey = new Map(limits.readings.map(row => [row.key, row]));
equal('cada lectura de la tabla muestra sus umbrales del módulo de avisos',
    limits.readings.map(row => [row.key, details.readingLimits?.(row)]), [
        ['cpu', ['Ámbar ≥ 75%', 'Rojo ≥ 90%']],
        ['cpuTemp', ['Ámbar ≥ 75 °C', 'Rojo ≥ 90 °C']],
        ['ram', ['Ámbar ≥ 80%', 'Rojo ≥ 95%']],
        ['gpu', ['Ámbar ≥ 75%', 'Rojo ≥ 90%']],
        ['gpuTemp', ['Ámbar ≥ 70 °C', 'Rojo ≥ 85 °C']],
        ['vram', ['Ámbar ≥ 80%', 'Rojo ≥ 95%']],
        ['down', ['Máx. 940 Mbps', '79% del máximo']],
        ['up', ['Máx. 940 Mbps', '94% del máximo']],
    ]);
equal('cada dirección usa su máximo y su porcentaje propios',
    details.readingLimits?.(limitsByKey.get('up')), ['Máx. 940 Mbps', '94% del máximo']);

const custom = formatDetails(sample, {down: 46875000, up: 105750000},
    {maxDownMbps: 500, maxUpMbps: 940}, [root]);
const customByKey = new Map(custom.readings.map(row => [row.key, row]));
equal('la tabla respeta máximos distintos por dirección',
    [details.readingLimits?.(customByKey.get('down')),
        details.readingLimits?.(customByKey.get('up'))], [
        ['Máx. 500 Mbps', '75% del máximo'],
        ['Máx. 940 Mbps', '90% del máximo'],
    ]);
const over = formatDetails({cpu: 130}, {down: 20 * MiB}, {maxDownMbps: 100}).readings;
const overByKey = new Map(over.map(row => [row.key, row]));
equal('un valor por encima del máximo conserva su porcentaje real',
    details.readingLimits?.(overByKey.get('down')), ['Máx. 100 Mbps', '168% del máximo']);
equal('el medidor se satura al 100% y nunca retrocede bajo cero',
    [details.meterFraction?.(overByKey.get('cpu')),
        details.meterFraction?.(overByKey.get('down')), details.meterFraction?.({fraction: -1})],
    [1, 1, 0]);

// --- Contenido de las dos vistas -------------------------------------------
equal('la tabla compacta nombra uso y dirección sin cambiar la etiqueta de la barra',
    limits.readings.map(row => details.readingTitle?.(row)), [
        'CPU uso', 'Temp. CPU', 'RAM', 'VGA uso', 'Temp. VGA', 'VRAM',
        'NET bajada', 'NET subida',
    ]);
equal('el subtítulo de la tabla compacta no repite el estado ni el máximo',
    limits.readings.map(row => [row.key, details.readingNowSub?.(row)]), [
        ['cpu', ''], ['cpuTemp', ''], ['ram', '27.6 libres · 55%'],
        ['gpu', ''], ['gpuTemp', ''], ['vram', '6.8 libres · 58%'],
        ['down', '738 Mbps'], ['up', '881 Mbps'],
    ]);
equal('el resumen de red muestra tasa y porcentaje del máximo en dos líneas',
    [details.networkDetail?.(limitsByKey.get('down')),
        details.networkDetail?.(limitsByKey.get('up'))], [
        ['738 / 940 Mbps', '79% del máximo'],
        ['881 / 940 Mbps', '94% del máximo'],
    ]);
equal('el resumen de memoria y discos usa el espacio libre con unidad y el porcentaje',
    [details.capacityDetail?.(byKey.get('ram')), details.capacityDetail?.(volume)],
    ['27.6 GiB libres · 55% usados', '160 GiB libres · 38% usados']);
equal('las proporciones del medidor salen de los datos reales',
    [details.meterFraction?.(byKey.get('cpu')),
        details.meterFraction?.(byKey.get('ram')),
        details.meterFraction?.(byKey.get('down')),
        details.meterFraction?.(volume)].map(value => Number(value.toFixed(9))),
    [0.82, 33.4 / 61, (88 * MiB * 8 / 1e6) / 940, 96 / 256].map(value => Number(value.toFixed(9))));

// --- Sensores ausentes, ceros y entradas vacías ----------------------------
const partial = formatDetails({
    cpu: 0, cpuTemp: null, memory: {used: 0, total: 8 * GiB},
    gpu: {util: 0, temp: null, vramUsed: null, vramTotal: GiB},
}, {down: null, up: 0});
const partialByKey = new Map(partial.readings.map(row => [row.key, row]));
equal('un cero es una lectura y los sensores ausentes no inventan filas',
    partial.readings.map(row => row.key), ['cpu', 'ram', 'gpu', 'up']);
check('las filas ausentes no tienen proporción ni umbrales',
    !partialByKey.has('cpuTemp') && !partialByKey.has('gpuTemp') &&
        !partialByKey.has('vram') && !partialByKey.has('down'));
near('un cero real produce proporción cero', partialByKey.get('cpu').fraction, 0);
equal('red en cero conserva máximo, subtítulo y detalle coherentes', [
    details.readingLimits?.(partialByKey.get('up')),
    details.readingNowSub?.(partialByKey.get('up')),
    details.networkDetail?.(partialByKey.get('up')),
    details.meterFraction?.(partialByKey.get('up')),
], [
    ['Máx. 940 Mbps', '0% del máximo'], '0 Mbps',
    ['0 / 940 Mbps', '0% del máximo'], 0,
]);
equal('las utilidades devuelven vacío o cero ante entradas ausentes o inválidas', [
    details.readingTitle?.(null), details.readingLimits?.(null),
    details.readingNowSub?.(null), details.networkDetail?.(null),
    details.capacityDetail?.(null), details.meterFraction?.(null),
    details.readingLimits?.({key: 'down', maxMbps: 0, fraction: 0}),
    details.networkDetail?.({key: 'down', mbps: NaN, maxMbps: 940}),
], ['', [], '', [], '', 0, [], []]);
equal('una lista de discos vacía conserva el mensaje sin crear volúmenes',
    [formatDetails(null, null, null, []).volumes, formatDetails(null, null, null, []).diskMessage],
    [[], 'Sin volúmenes locales']);
equal('sin datos no hay lecturas ni volúmenes', [
    formatDetails(null, null).readings.length,
    formatDetails(null, null).volumes.length,
    formatDetails(null, null, null, []).volumes.length,
], [0, 0, 0]);

printerr(`${total - failures}/${total} comprobaciones OK`);
System.exit(failures === 0 ? 0 : 1);
