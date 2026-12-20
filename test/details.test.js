//! El detalle que recibe el menú, sin abrir el shell: gjs -m test/details.test.js

import System from 'system';

import {paintValue} from '../extension/lib/alerts.js';
import {DetailHistory, trendSegments} from '../extension/lib/details.js';
import {formatLine, rates} from '../extension/lib/metrics.js';
import {formatPanelGroups} from '../extension/lib/panel.js';

let failures = 0;
let total = 0;
function equal(name, actual, expected) {
    total++;
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        failures++;
        printerr(`FAIL ${name}: esperaba ${JSON.stringify(expected)}, obtuve ${JSON.stringify(actual)}`);
    }
}

function formatDetails(...args) {
    return new DetailHistory().update(...args);
}

// Solo el valor actual recibe markup. El resto se entrega como texto plano.
function current(row) {
    let result;
    paintValue({clutter_text: {set_markup: text => { result = text; }}}, row.current);
    return result;
}

// GNOME 51 puede conservar el color anterior al cambiar el texto marcado.
const display = {
    useMarkup: false,
    set_use_markup(enabled) {
        this.useMarkup = enabled;
    },
    set_markup(markup) {
        if (!this.useMarkup)
            this.visible = markup;
        this.useMarkup = true;
    },
};
const label = {clutter_text: display};
const frames = [null, 'amber', 'red', null].map(alert => {
    paintValue(label, {value: '82%', alert});
    return display.visible;
});
equal('una cifra estable se repinta al cambiar de nivel sin colorear la unidad', frames, [
    '82%', '<span foreground="#ffb020">82</span>%',
    '<span foreground="#ff6b6b">82</span>%', '82%',
]);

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
const {readings} = formatDetails(sample, net, preferences);
equal('lecturas completas aunque estén ocultas arriba; solo la cifra lleva color',
    readings.map(r => [r.label, current(r), r.sub]), [
        ['CPU', '<span foreground="#ffb020">82</span>%', 'Alerta ámbar'],
        ['Temp. CPU', '55 °C', 'Normal'],
        ['RAM', '33.4/61 GiB', '27.6 libres · 55%'],
        ['VGA', '24%', 'Normal'],
        ['Temp. VGA', '<span foreground="#ff6b6b">86</span> °C', 'Alerta roja'],
        ['VRAM', '9.2/16 GiB', '6.8 libres · 58%'],
        ['Bajada', '↓ <span foreground="#ffb020">88</span> MiB/s', 'Alerta ámbar · 738/940 Mbps'],
        ['Subida', '↑ <span foreground="#ff6b6b">105</span> MiB/s', 'Alerta roja · 881/940 Mbps'],
    ]);
equal('los iconos elegidos se conservan por lectura y NET comparte el suyo',
    readings.map(r => r.icon), ['\uf4bc', '\uf2c7', '\uefc5', '\uf4a9', '\uf2cb', '\u{f048d}', '\uf108', '\uf108']);
equal('cada gráfica empieza con su única medición real, sin redondeo ni relleno',
    readings.map(r => r.history), [[82], [55], [33.4 * GiB], [24], [86], [Math.ceil(9.2 * GiB)],
        [88 * MiB], [105 * MiB]]);

const near = formatDetails({cpu: 74.9, cpuTemp: 89.9, memory: {used: 94.96 * GiB, total: 100 * GiB},
    gpu: {util: 89.9, temp: 69.9, vramUsed: 12.79 * GiB, vramTotal: 16 * GiB}},
    {down: 46874999, up: 105749999}, {maxDownMbps: 500, maxUpMbps: 940}).readings;
equal('los avisos se deciden antes de redondear, también en memoria y con máximos distintos',
    near.map(r => [current(r), r.state]), [
        ['75%', 'Normal'], ['<span foreground="#ffb020">90</span> °C', 'Alerta ámbar'],
        ['<span foreground="#ffb020">95</span>/100 GiB', 'Alerta ámbar'],
        ['<span foreground="#ffb020">90</span>%', 'Alerta ámbar'], ['70 °C', 'Normal'],
        ['12.8/16 GiB', 'Normal'], ['↓ 45 MiB/s', 'Normal'],
        ['↑ <span foreground="#ffb020">101</span> MiB/s', 'Alerta ámbar'],
    ]);
const at = formatDetails({cpu: 75, cpuTemp: 90, memory: {used: 95, total: 100},
    gpu: {util: 90, temp: 70, vramUsed: 80, vramTotal: 100}},
    {down: 46875000, up: 105750000}, {maxDownMbps: 500}).readings;
equal('límites inclusivos para todas las lecturas', at.map(r => r.state), [
    'Alerta ámbar', 'Alerta roja', 'Alerta roja', 'Alerta roja', 'Alerta ámbar', 'Alerta ámbar', 'Alerta ámbar', 'Alerta roja',
]);
equal('cada dirección usa su propio máximo decimal', at.slice(-2).map(r => r.sub),
    ['Alerta ámbar · 375/500 Mbps', 'Alerta roja · 846/940 Mbps']);

const partial = formatDetails({cpu: 0, cpuTemp: null, memory: {used: 0, total: 8 * GiB},
    gpu: {util: 0, temp: null, vramUsed: null, vramTotal: GiB}}, {down: null, up: 0});
equal('un cero sí es una lectura; se omiten sensores y direcciones ausentes',
    partial.readings.map(r => [r.label, current(r), r.sub]), [
        ['CPU', '0%', 'Normal'], ['RAM', '0/8 GiB', '8 libres · 0%'],
        ['VGA', '0%', 'Normal'], ['Subida', '↑ 0 B/s', 'Normal · 0/940 Mbps'],
    ]);
equal('NET no inventa un icono por defecto', partial.readings.at(-1)?.icon, '');
equal('sin datos no se inventan lecturas', formatDetails(null, null).readings, []);
equal('totales inválidos y tasas no fiables no se presentan como ceros',
    formatDetails({memory: {used: 0, total: 0}, gpu: {vramUsed: 0, vramTotal: null}},
        {down: -1, up: NaN}).readings, []);

const root = {mount: '/', used: 96 * GiB, total: 256 * GiB, free: 160 * GiB,
    readBps: 18 * MiB, writeBps: 4 * MiB};
const disks = [root, {mount: '/datos', used: 640 * GiB, total: 1000 * GiB, free: 350 * GiB,
    readBps: null, writeBps: 0}, {mount: '/<a&b>', used: 0, total: 512 * MiB, free: 512 * MiB,
    readBps: null, writeBps: null}];
const volumes = formatDetails(null, null, null, disks);
equal('espacio libre informado, unidades binarias, nombres literales y solo actividad fiable',
    volumes.volumes.map(r => [r.label, current(r), r.sub, r.activity]), [
        ['Sistema /', '96/256 GiB', '160 GiB libres · 38% usados', 'Lectura 18 MiB/s · Escritura 4 MiB/s'],
        ['/datos', '640/1000 GiB', '350 GiB libres · 64% usados', 'Escritura 0 B/s'],
        ['/<a&b>', '0/512 MiB', '512 MiB libres · 0% usados', ''],
    ]);
equal('se distinguen la consulta en curso, la lista vacía y los volúmenes medidos',
    [partial.diskMessage, formatDetails(null, null, null, []).diskMessage, volumes.diskMessage],
    ['Midiendo discos…', 'Sin volúmenes locales', '']);
const many = Array.from({length: 50}, (_, i) => ({...root, mount: `/mnt/${'datos'.repeat(12)}-${i}`}));
equal('se entregan todas las filas al desplazamiento sin cortar rutas largas',
    formatDetails(null, null, null, many).volumes.map(r => r.label), many.map(d => d.mount));

// El mismo objeto de muestra identifica el tick, incluso si los discos llegan después.
const history = new DetailHistory();
const first = {cpu: 0};
const speed = {down: 46875000};
history.update(first, speed, null, null);
const changed = history.update(first, speed, {maxDownMbps: 500}, disks);
equal('un cambio de máximo recalcula el aviso sin duplicar la tasa',
    changed.readings.map(r => [r.history, r.state]), [[[0], 'Normal'], [[46875000], 'Alerta ámbar']]);
const revised = history.update(first, speed, null, [{...root, used: 95 * GiB}, disks[1]]);
equal('los resultados tardíos reemplazan el punto de su volumen en el mismo tick',
    revised.volumes.map(r => r.history), [[95 * GiB], [640 * GiB]]);
history.update({}, null, null, [disks[1]]);
const resumed = history.update({cpu: 70, gpu: {util: 0}}, null, null, [disks[1], root]);
equal('una lectura ausente deja un hueco; una nueva no hereda la posición de otra',
    resumed.readings.map(r => r.history), [[0, null, 70], [0]]);
equal('el historial sigue a cada montaje aunque cambie el orden y falte un volumen',
    resumed.volumes.map(r => r.history), [[640 * GiB, 640 * GiB, 640 * GiB], [95 * GiB, null, 96 * GiB]]);
const rolling = new DetailHistory();
let last;
for (let i = 0; i < 16; i++) {
    const tick = {cpu: i};
    rolling.update(tick, null, preferences, null);
    last = rolling.update(tick, null, preferences, [{...root, used: i * GiB}]);
}
const minute = Array.from({length: 13}, (_, i) => i + 3);
equal('60 s incluyen los dos extremos y expulsan lo anterior sin depender de abrir el menú',
    [last.readings[0]?.history, last.volumes[0]?.history], [minute, minute.map(i => i * GiB)]);
equal('las líneas se cortan en los huecos y terminan a la derecha sin estirar el minuto',
    trendSegments([0, 0, null, 70]).map(run => run.map(point => point.x)), [[9 / 12, 10 / 12], [1]]);
equal('el primer dato se dibuja como un único punto, incluso con cero',
    trendSegments([0]).map(run => run.map(point => [point.x, Number.isFinite(point.y)])), [[[1, true]]]);
equal('sin datos no hay trazo', trendSegments([null]), []);

const panel = {intervalSeconds: 2, historySeconds: 30, visible: {ram: false, download: false, disks: false}};
const custom = new DetailHistory();
let tick, latest;
for (let i = 0; i <= 17; i++) {
    tick = {...sample, cpu: i, sampledAt: i * 2.001};
    latest = custom.update(tick, net, preferences, disks, panel);
}
equal('la ventana de 30 s a 2 s incluye ambos extremos y descarta los puntos anteriores',
    latest.readings[0].history, Array.from({length: 16}, (_, i) => i + 2));
equal('los interruptores del panel no son los de la barra y distinguen subida de bajada',
    [latest.readings.map(row => row.key), latest.showDisks, latest.volumes, latest.diskMessage],
    [['cpu', 'cpuTemp', 'gpu', 'gpuTemp', 'vram', 'up'], false, [], '']);
const switched = custom.update(tick, net, preferences, disks,
    {...panel, layout: 'compact', visible: {upload: false}});
equal('cambiar de vista en la misma muestra mantiene las lecturas sin duplicarlas',
    [switched.readings.map(row => row.key), switched.readings[0].history,
        switched.volumes[0]?.history.length, switched.showDisks],
    [['cpu', 'cpuTemp', 'ram', 'gpu', 'gpuTemp', 'vram', 'down'], latest.readings[0].history, 16, true]);
const shorter = custom.update({...tick, sampledAt: 44, cpu: 90}, net, preferences, disks,
    {intervalSeconds: 10, historySeconds: 30}).readings[0];
equal('cambiar de intervalo conserva la posición temporal y no inventa puntos intermedios',
    trendSegments(shorter.history, shorter.positions)[0].map(p => Math.round(p.x * 30)),
    [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 30]);
const long = new DetailHistory();
for (let i = 0; i <= 62; i++)
    latest = long.update({sampledAt: i * 10, cpu: 1}, null, null, [], {intervalSeconds: 10, historySeconds: 600});
equal('el historial de diez minutos no crece sin límite', latest.readings[0].history.length, 61);
const reduced = long.update({sampledAt: 630, cpu: 1}, null, null, [], {intervalSeconds: 10, historySeconds: 30});
equal('reducir la duración recorta todo el historial sobrante inmediatamente', reduced.readings[0].history.length, 4);

equal('la barra sí respeta los ocho interruptores', formatPanelGroups(sample, net, preferences), []);
equal('la línea plana sigue sin red, discos ni markup', formatLine(sample),
    '\uf2db CPU 82% │ \uf2c9 CPU 55° │ \uf1c0 RAM 33.4/61G │ \uf26c VGA 24% │ \uf2c9 VGA 86° │ \uf233 VRAM 9.2/16G');
printerr(`${total - failures}/${total} comprobaciones OK`);
System.exit(failures === 0 ? 0 : 1);
