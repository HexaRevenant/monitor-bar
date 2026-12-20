//! Tests de los parsers y del formato de la línea compacta.
//!
//! Se ejecutan fuera del shell:  gjs -m test/metrics.test.js

import System from 'system';

import * as alerts from '../extension/lib/alerts.js';
import * as metrics from '../extension/lib/metrics.js';
import {readFile, readHwmonCpuTemps} from '../extension/lib/system.js';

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

function near(name, actual, expected, tolerance = 0.05) {
    check(name, Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
        `esperaba ~${expected}, obtuve «${actual}»`);
}

// --- CPU -------------------------------------------------------------------
// Campos: user nice system idle iowait irq softirq steal
const cpuA = metrics.parseCpuStat('cpu  100 0 50 800 50 0 0 0 0 0\ncpu0 1 2 3 4 5 6 7 8\n');
const cpuB = metrics.parseCpuStat('cpu  125 0 50 875 50 0 0 0 0 0\n');
check('parsea la línea global de /proc/stat, no las de cpu0', cpuA && cpuA.total === 1000, JSON.stringify(cpuA));
equal('busy suma user+nice+system+irq+softirq+steal', cpuA.busy, 150);
equal('idle se cuenta aparte de busy', cpuA.total - cpuA.busy, 850);
near('cpu% sale del delta entre dos muestras', metrics.cpuPercent(cpuA, cpuB), 25);
equal('sin muestra previa no hay porcentaje', metrics.cpuPercent(null, cpuB), null);
equal('un contador que se reinicia no inventa un porcentaje',
    metrics.cpuPercent({busy: 900, total: 1000}, {busy: 10, total: 20}), null);
equal('un /proc/stat vacío no rompe', metrics.parseCpuStat(''), null);

// --- Memoria ---------------------------------------------------------------
const mem = metrics.parseMeminfo([
    'MemTotal:       64000000 kB',
    'MemFree:         1000000 kB',
    'MemAvailable:   25000000 kB',
].join('\n'));
equal('usada = total - disponible', mem.used, (64000000 - 25000000) * 1024);
equal('total en bytes', mem.total, 64000000 * 1024);
equal('meminfo sin MemAvailable no inventa datos', metrics.parseMeminfo('MemTotal: 100 kB\n'), null);
equal('meminfo vacío no rompe', metrics.parseMeminfo(''), null);

// --- Red -------------------------------------------------------------------
const netText = (rx, tx) => [
    'Inter-|   Receive                                                |  Transmit',
    ' face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed',
    `    lo: 999999999 100 0 0 0 0 0 0 999999999 100 0 0 0 0 0 0`,
    `enp0s3: ${rx} 10 0 0 0 0 0 0 ${tx} 5 0 0 0 0 0 0`,
].join('\n');
const netA = metrics.parseNetDev(netText(1000000, 2000000));
const netB = metrics.parseNetDev(netText(2000000, 3000000));
equal('suma recibido y descarta loopback', netB.rx, 2000000);
equal('toma transmitido del campo 9 de la interfaz', netB.tx, 3000000);
const rates = metrics.rates(netA, netB, 2);
near('la bajada es delta/segundos', rates.down, 500000, 1);
near('la subida es delta/segundos', rates.up, 500000, 1);
equal('sin muestra previa no hay tasa', metrics.rates(null, netB, 2), null);
equal('un intervalo inválido no divide por cero', metrics.rates(netA, netB, 0), null);
equal('una interfaz que se resetea no da tasa negativa',
    metrics.rates({rx: 5000, tx: 5000}, {rx: 10, tx: 10}, 1).down, 0);

// --- GPU -------------------------------------------------------------------
const gpu = metrics.parseNvidiaSmi('20, 2745, 16376, 39.91\n');
equal('usa el % de la GPU', gpu.util, 20);
equal('VRAM usada en bytes', gpu.vramUsed, 2745 * 1024 * 1024);
equal('VRAM total en bytes', gpu.vramTotal, 16376 * 1024 * 1024);
equal('temperatura redondeada', gpu.temp, 40);
const gpuPartial = metrics.parseNvidiaSmi('[N/A], 100, 16376, [N/A]');
equal('un campo que la placa no informa queda en null', gpuPartial.util, null);
equal('el resto de los campos se conserva', gpuPartial.vramUsed, 100 * 1024 * 1024);
equal('sin salida de nvidia-smi no hay GPU', metrics.parseNvidiaSmi(''), null);
equal('salida basura no inventa una GPU', metrics.parseNvidiaSmi('not a gpu'), null);

// --- Temperatura de CPU ----------------------------------------------------
equal('prefiere el paquete sobre los cores', metrics.pickCpuTemp([
    {label: 'Package id 0', celsius: 65},
    {label: 'Core 0', celsius: 90},
]), 65);
equal('sin paquete toma el core más caliente', metrics.pickCpuTemp([
    {label: 'Core 0', celsius: 58},
    {label: 'Core 1', celsius: 61},
]), 61);
equal('sin ninguna lectura no hay temperatura', metrics.pickCpuTemp([]), null);
equal('descarta lecturas fuera de rango', metrics.pickCpuTemp([{label: 'Core 0', celsius: 1e9}]), null);

// --- Formato ---------------------------------------------------------------
equal('bytes por segundo en B', metrics.formatRate(900), '900B');
equal('bytes por segundo en K con decimal', metrics.formatRate(8421), '8.2K');
equal('bytes por segundo en K sin decimal', metrics.formatRate(500000), '488K');
equal('bytes por segundo en M', metrics.formatRate(8808038), '8.4M');
equal('cero y negativos', metrics.formatRate(0), '0B');
equal('memoria con decimal en la usada', metrics.formatMemory(39936000000, 64000000 * 1024), '37.2/61G');

const ICONS = metrics.ICONS;
equal('icono CPU de Hack Nerd Font', ICONS.cpu.codePointAt(0), 0xf2db);
equal('icono RAM de Hack Nerd Font', ICONS.ram.codePointAt(0), 0xf1c0);
equal('icono GPU de Hack Nerd Font', ICONS.gpu.codePointAt(0), 0xf26c);
equal('icono de temperatura de Hack Nerd Font', ICONS.temp.codePointAt(0), 0xf2c9);
equal('icono de bajada de Hack Nerd Font', ICONS.down.codePointAt(0), 0xf019);
equal('icono de subida de Hack Nerd Font', ICONS.up.codePointAt(0), 0xf093);
// VRAM con el mismo glifo que RAM se lee como la RAM otra vez.
equal('icono de VRAM propio, distinto del de RAM', ICONS.vram.codePointAt(0), 0xf233);

const sample = {
    cpu: 25,
    memory: {used: 39936000000, total: 64000000 * 1024},
    gpu: {util: 20, vramUsed: 2745 * 1024 * 1024, vramTotal: 16376 * 1024 * 1024, temp: 40},
    cpuTemp: 65,
};

// --- Grupos de la barra ----------------------------------------------------
// Cada grupo viaja como icono, texto y valor por separado: la barra le da un
// label a cada uno y el hueco lo pone el padding del CSS, no un espacio de la
// cadena.
const fullGroups = [
    {icon: ICONS.cpu, label: 'CPU', value: '25%'},
    {icon: ICONS.temp, label: 'CPU', value: '65°'},
    {icon: ICONS.ram, label: 'RAM', value: '37.2/61G'},
    {icon: ICONS.gpu, label: 'VGA', value: '20%'},
    {icon: ICONS.temp, label: 'VGA', value: '40°'},
    {icon: ICONS.vram, label: 'VRAM', value: '2.7/16G'},
];
equal('los grupos en orden: CPU, temperatura, RAM, GPU, temperatura, VRAM',
    JSON.stringify(metrics.formatGroups(sample)),
    JSON.stringify(fullGroups));
equal('la GPU usa el mismo icono y valor que el resto, sin espacios dobles',
    JSON.stringify(metrics.formatGroups(sample)[3]),
    JSON.stringify({icon: ICONS.gpu, label: 'VGA', value: '20%'}));
equal('sin GPU quedan tres grupos: CPU, temperatura y RAM',
    JSON.stringify(metrics.formatGroups({
        cpu: 7, cpuTemp: 58, memory: {used: 8589934592, total: 17179869184},
    })),
    JSON.stringify([
        {icon: ICONS.cpu, label: 'CPU', value: '7%'},
        {icon: ICONS.temp, label: 'CPU', value: '58°'},
        {icon: ICONS.ram, label: 'RAM', value: '8.0/16G'},
    ]));
equal('sin ningún dato no hay grupos', JSON.stringify(metrics.formatGroups({})), '[]');

// --- Avisos de color: uso de CPU y GPU -------------------------------------
const GIB = 1024 ** 3;

function alertGroup(icon, label, value, alert = null) {
    const group = {icon, label, value};
    if (alert)
        group.alert = alert;
    return group;
}

const usageSample = {
    cpu: 82,
    cpuTemp: 55,
    memory: {used: 33.4 * GIB, total: 61 * GIB},
    gpu: {util: 96, temp: 38, vramUsed: 9.2 * GIB, vramTotal: 16 * GIB},
};
const temperatureSample = {
    cpu: 7,
    cpuTemp: 93,
    memory: {used: 33.4 * GIB, total: 61 * GIB},
    gpu: {util: 24, temp: 76, vramUsed: 9.2 * GIB, vramTotal: 16 * GIB},
};
const memorySample = {
    cpu: 7,
    cpuTemp: 55,
    memory: {used: 51.2 * GIB, total: 61 * GIB},
    gpu: {util: 24, temp: 38, vramUsed: 15.6 * GIB, vramTotal: 16 * GIB},
};
const memoryGroups = metrics.formatGroups(memorySample);

const ramSample = (used, total = 100) => ({
    memory: {used: used * GIB, total: total * GIB},
});
const vramSample = (used, total = 100) => ({
    gpu: {vramUsed: used * GIB, vramTotal: total * GIB},
});

const acceptedExamples = [
    {
        name: 'el ejemplo aceptado de uso marca solo 82 % ámbar y 96 % rojo',
        sample: usageSample,
        groups: [
            alertGroup(ICONS.cpu, 'CPU', '82%', 'amber'),
            alertGroup(ICONS.temp, 'CPU', '55°'),
            alertGroup(ICONS.ram, 'RAM', '33.4/61G'),
            alertGroup(ICONS.gpu, 'VGA', '96%', 'red'),
            alertGroup(ICONS.temp, 'VGA', '38°'),
            alertGroup(ICONS.vram, 'VRAM', '9.2/16G'),
        ],
        lineName: 'la línea plana del ejemplo con avisos conserva el texto exacto',
        line: '\uf2db CPU 82% \u2502 \uf2c9 CPU 55° \u2502 \uf1c0 RAM 33.4/61G \u2502 \uf26c VGA 96% \u2502 \uf2c9 VGA 38° \u2502 \uf233 VRAM 9.2/16G',
    },
    {
        name: 'el ejemplo aceptado de temperaturas marca CPU 93 roja y VGA 76 ámbar',
        sample: temperatureSample,
        groups: [
            alertGroup(ICONS.cpu, 'CPU', '7%'),
            alertGroup(ICONS.temp, 'CPU', '93°', 'red'),
            alertGroup(ICONS.ram, 'RAM', '33.4/61G'),
            alertGroup(ICONS.gpu, 'VGA', '24%'),
            alertGroup(ICONS.temp, 'VGA', '76°', 'amber'),
            alertGroup(ICONS.vram, 'VRAM', '9.2/16G'),
        ],
        lineName: 'la línea plana de temperaturas con avisos conserva el texto exacto',
        line: '\uf2db CPU 7% \u2502 \uf2c9 CPU 93° \u2502 \uf1c0 RAM 33.4/61G \u2502 \uf26c VGA 24% \u2502 \uf2c9 VGA 76° \u2502 \uf233 VRAM 9.2/16G',
    },
    {
        name: 'el ejemplo aceptado de memoria marca RAM 51.2 ámbar y VRAM 15.6 roja',
        sample: memorySample,
        groups: [
            alertGroup(ICONS.cpu, 'CPU', '7%'),
            alertGroup(ICONS.temp, 'CPU', '55°'),
            alertGroup(ICONS.ram, 'RAM', '51.2/61G', 'amber'),
            alertGroup(ICONS.gpu, 'VGA', '24%'),
            alertGroup(ICONS.temp, 'VGA', '38°'),
            alertGroup(ICONS.vram, 'VRAM', '15.6/16G', 'red'),
        ],
        lineName: 'la línea plana de memoria con avisos conserva el texto exacto',
        line: '\uf2db CPU 7% \u2502 \uf2c9 CPU 55° \u2502 \uf1c0 RAM 51.2/61G \u2502 \uf26c VGA 24% \u2502 \uf2c9 VGA 38° \u2502 \uf233 VRAM 15.6/16G',
    },
];

for (const {name, sample: exampleSample, groups, lineName, line} of acceptedExamples) {
    equal(name, JSON.stringify(metrics.formatGroups(exampleSample)), JSON.stringify(groups));
    equal(lineName, metrics.formatLine(exampleSample), line);
}

equal('un grupo sin aviso conserva solo icono, etiqueta y valor',
    JSON.stringify(metrics.formatGroups({cpu: 25})[0]),
    JSON.stringify(alertGroup(ICONS.cpu, 'CPU', '25%')));

const exactCases = [
    ['CPU 74.6 se ve 75 % y sigue sin aviso', {cpu: 74.6}, alertGroup(ICONS.cpu, 'CPU', '75%')],
    ['CPU en el límite inclusivo de 75 % pasa a ámbar', {cpu: 75}, alertGroup(ICONS.cpu, 'CPU', '75%', 'amber')],
    ['CPU 89.6 se ve 90 % pero queda ámbar', {cpu: 89.6}, alertGroup(ICONS.cpu, 'CPU', '90%', 'amber')],
    ['CPU en el límite inclusivo de 90 % pasa a rojo', {cpu: 90}, alertGroup(ICONS.cpu, 'CPU', '90%', 'red')],
    ['VGA 74.6 se ve 75 % y sigue sin aviso', {gpu: {util: 74.6}}, alertGroup(ICONS.gpu, 'VGA', '75%')],
    ['VGA en el límite inclusivo de 75 % pasa a ámbar', {gpu: {util: 75}}, alertGroup(ICONS.gpu, 'VGA', '75%', 'amber')],
    ['VGA 89.6 se ve 90 % pero queda ámbar', {gpu: {util: 89.6}}, alertGroup(ICONS.gpu, 'VGA', '90%', 'amber')],
    ['VGA en el límite inclusivo de 90 % pasa a rojo', {gpu: {util: 90}}, alertGroup(ICONS.gpu, 'VGA', '90%', 'red')],
    ['CPU 74.9 ° sigue sin aviso', {cpuTemp: 74.9}, alertGroup(ICONS.temp, 'CPU', '74.9°')],
    ['CPU en el límite inclusivo de 75 ° pasa a ámbar', {cpuTemp: 75}, alertGroup(ICONS.temp, 'CPU', '75°', 'amber')],
    ['CPU 89.9 ° queda ámbar', {cpuTemp: 89.9}, alertGroup(ICONS.temp, 'CPU', '89.9°', 'amber')],
    ['CPU en el límite inclusivo de 90 ° pasa a rojo', {cpuTemp: 90}, alertGroup(ICONS.temp, 'CPU', '90°', 'red')],
    ['VGA 69.9 ° sigue sin aviso', {gpu: {temp: 69.9}}, alertGroup(ICONS.temp, 'VGA', '69.9°')],
    ['VGA en el límite inclusivo de 70 ° pasa a ámbar', {gpu: {temp: 70}}, alertGroup(ICONS.temp, 'VGA', '70°', 'amber')],
    ['VGA 84.9 ° queda ámbar', {gpu: {temp: 84.9}}, alertGroup(ICONS.temp, 'VGA', '84.9°', 'amber')],
    ['VGA en el límite inclusivo de 85 ° pasa a rojo', {gpu: {temp: 85}}, alertGroup(ICONS.temp, 'VGA', '85°', 'red')],
    ['RAM 79.9 de 100 G sigue sin aviso', ramSample(79.9), alertGroup(ICONS.ram, 'RAM', '79.9/100G')],
    ['RAM en el límite inclusivo de 80 % pasa a ámbar', ramSample(80), alertGroup(ICONS.ram, 'RAM', '80.0/100G', 'amber')],
    ['RAM 94.9 de 100 G queda ámbar', ramSample(94.9), alertGroup(ICONS.ram, 'RAM', '94.9/100G', 'amber')],
    ['RAM en el límite inclusivo de 95 % pasa a rojo', ramSample(95), alertGroup(ICONS.ram, 'RAM', '95.0/100G', 'red')],
    ['VRAM 79.9 de 100 G sigue sin aviso', vramSample(79.9), alertGroup(ICONS.vram, 'VRAM', '79.9/100G')],
    ['VRAM en el límite inclusivo de 80 % pasa a ámbar', vramSample(80), alertGroup(ICONS.vram, 'VRAM', '80.0/100G', 'amber')],
    ['VRAM 94.9 de 100 G queda ámbar', vramSample(94.9), alertGroup(ICONS.vram, 'VRAM', '94.9/100G', 'amber')],
    ['VRAM en el límite inclusivo de 95 % pasa a rojo', vramSample(95), alertGroup(ICONS.vram, 'VRAM', '95.0/100G', 'red')],
    ['RAM 48.79/61 se ve 48.8/61G y sigue sin aviso', ramSample(48.79, 61), alertGroup(ICONS.ram, 'RAM', '48.8/61G')],
    ['RAM 48.81/61 se ve 48.8/61G y pasa a ámbar', ramSample(48.81, 61), alertGroup(ICONS.ram, 'RAM', '48.8/61G', 'amber')],
    ['RAM 94.96/100 se ve 95.0/100G y queda ámbar', ramSample(94.96), alertGroup(ICONS.ram, 'RAM', '95.0/100G', 'amber')],
    ['RAM 95.04/100 se ve 95.0/100G y pasa a rojo', ramSample(95.04), alertGroup(ICONS.ram, 'RAM', '95.0/100G', 'red')],
    ['VRAM 12.79/16 se ve 12.8/16G y sigue sin aviso', vramSample(12.79, 16), alertGroup(ICONS.vram, 'VRAM', '12.8/16G')],
    ['VRAM 12.81/16 se ve 12.8/16G y pasa a ámbar', vramSample(12.81, 16), alertGroup(ICONS.vram, 'VRAM', '12.8/16G', 'amber')],
];

for (const [name, sampleData, expectedGroup] of exactCases)
    equal(name, JSON.stringify(metrics.formatGroups(sampleData)), JSON.stringify([expectedGroup]));

const changeChecks = [
    {name: 'el aviso de CPU entra con el mismo 75 % visible y vuelve a salir', low: {cpu: 74.6}, high: {cpu: 75}, lowAlert: null, highAlert: 'amber', sameText: true},
    {name: 'CPU baja de rojo a ámbar con el mismo 90 % visible', low: {cpu: 89.6}, high: {cpu: 90}, lowAlert: 'amber', highAlert: 'red', sameText: true},
    {name: 'el aviso de VGA entra con el mismo 75 % visible y vuelve a salir', low: {gpu: {util: 74.6}}, high: {gpu: {util: 75}}, lowAlert: null, highAlert: 'amber', sameText: true},
    {name: 'VGA baja de rojo a ámbar con el mismo 90 % visible', low: {gpu: {util: 89.6}}, high: {gpu: {util: 90}}, lowAlert: 'amber', highAlert: 'red', sameText: true},
    {name: 'CPU quita el aviso al bajar de 75 °', low: {cpuTemp: 74.9}, high: {cpuTemp: 75}, lowAlert: null, highAlert: 'amber', highValue: '75°'},
    {name: 'VGA quita el aviso al bajar de 70 °', low: {gpu: {temp: 69.9}}, high: {gpu: {temp: 70}}, lowAlert: null, highAlert: 'amber', highValue: '70°'},
    {name: 'RAM quita el aviso al bajar de 80 %', low: ramSample(79.9), high: ramSample(80), lowAlert: null, highAlert: 'amber', highValue: '80.0/100G'},
    {name: 'VRAM quita el aviso al bajar de 80 %', low: vramSample(79.9), high: vramSample(80), lowAlert: null, highAlert: 'amber', highValue: '80.0/100G'},
    {name: 'el aviso de RAM cambia con el mismo texto redondeado', low: ramSample(48.79, 61), high: ramSample(48.81, 61), lowAlert: null, highAlert: 'amber', sameText: true},
    {name: 'RAM cruza el 95 % con el mismo texto redondeado', low: ramSample(94.96), high: ramSample(95.04), lowAlert: 'amber', highAlert: 'red', sameText: true},
    {name: 'VRAM cruza el 80 % con el mismo texto redondeado', low: vramSample(12.79, 16), high: vramSample(12.81, 16), lowAlert: null, highAlert: 'amber', sameText: true},
];

for (const {name, low, high, lowAlert, highAlert, sameText = false, highValue} of changeChecks) {
    const lowGroup = metrics.formatGroups(low)[0];
    const highGroup = metrics.formatGroups(high)[0];
    const lowState = lowAlert ? lowGroup.alert === lowAlert : !Object.hasOwn(lowGroup, 'alert');
    const highState = highAlert ? highGroup.alert === highAlert : !Object.hasOwn(highGroup, 'alert');
    const valueState = sameText ? lowGroup.value === highGroup.value : highGroup.value === highValue;
    check(name, lowState && highState && valueState);
}

equal('memoria con total cero no crea grupo ni aviso',
    JSON.stringify(metrics.formatGroups({memory: {used: 10 * GIB, total: 0}})), '[]');
equal('VRAM con total ausente no crea grupo ni aviso',
    JSON.stringify(metrics.formatGroups({gpu: {vramUsed: 15.6 * GIB, vramTotal: null}})), '[]');

// --- Pintado del valor: solo el prefijo numérico ----------------------------
const markupCases = [
    ['el aviso ámbar pinta solo el número de 82 %', '82%', 'amber', '<span foreground="#ffb020">82</span>%'],
    ['el aviso rojo pinta solo el número de 96 %', '96%', 'red', '<span foreground="#ff6b6b">96</span>%'],
    ['el porcentaje con decimal pinta el número y deja la unidad blanca', '51.2/61G', 'amber', '<span foreground="#ffb020">51.2</span>/61G'],
    ['la memoria roja pinta el decimal y deja el total blanco', '15.6/16G', 'red', '<span foreground="#ff6b6b">15.6</span>/16G'],
    ['la temperatura roja pinta el número y deja el grado blanco', '93°', 'red', '<span foreground="#ff6b6b">93</span>°'],
    ['la temperatura ámbar pinta el número y deja el grado blanco', '76°', 'amber', '<span foreground="#ffb020">76</span>°'],
    ['sin aviso el valor queda plano', '82%', null, '82%'],
    ['un nivel desconocido no agrega color ni markup', '82%', 'verde', '82%'],
    ['el texto peligroso se escapa fuera del prefijo numérico', '7<&%/61G', 'amber', '<span foreground="#ffb020">7</span>&lt;&amp;%/61G'],
    ['un valor sin prefijo numérico se escapa completo', '<&', 'red', '&lt;&amp;'],
];

for (const [name, value, alert, expected] of markupCases)
    equal(name, alerts.valueMarkup(value, alert), expected);

function fakeValueLabel() {
    const calls = [];
    return {
        text: '',
        calls,
        clutter_text: {
            set_markup(markup) {
                calls.push(markup);
            },
        },
    };
}

const cpuNormal75 = metrics.formatGroups({cpu: 74.6})[0];
const cpuAmber75 = metrics.formatGroups({cpu: 75})[0];
const cpuAmber90 = metrics.formatGroups({cpu: 89.9})[0];
const cpuRed90 = metrics.formatGroups({cpu: 90.1})[0];

const painted = fakeValueLabel();
const paintSteps = [
    ['pintar un valor nuevo aplica el markup del aviso', cpuAmber75, true],
    ['una muestra estable no vuelve a pintar el mismo valor', {...cpuAmber75}, false,
        'la muestra estable no agrega llamadas de dibujo', 1],
    ['el aviso se quita con el mismo 75 % visible', cpuNormal75, true],
    ['un valor plano estable tampoco se repinta', cpuNormal75, false,
        'quitar el aviso no agrega llamadas de más', 2],
    ['el aviso vuelve a entrar con el mismo 75 % visible', cpuAmber75, true],
];

for (const [name, group, expected, callsName, calls] of paintSteps) {
    check(name, alerts.paintValue(painted, group) === expected);
    if (callsName)
        equal(callsName, painted.calls.length, calls);
}

equal('el label nuevo recibe solo la cifra ámbar',
    painted.calls[0], '<span foreground="#ffb020">75</span>%');
equal('al quitar el aviso el label vuelve al texto plano', painted.calls[1], '75%');
equal('al reaparecer el aviso se recupera el color ámbar',
    painted.calls[2], '<span foreground="#ffb020">75</span>%');

const downgraded = fakeValueLabel();
alerts.paintValue(downgraded, cpuRed90);
check('rojo baja a ámbar con el mismo 90 % visible',
    alerts.paintValue(downgraded, cpuAmber90) === true);
equal('la bajada de color reemplaza el rojo por ámbar',
    downgraded.calls[1], '<span foreground="#ffb020">90</span>%');
check('de ámbar sube de nuevo a rojo con el mismo 90 % visible',
    alerts.paintValue(downgraded, cpuRed90) === true);
equal('la subida de color reemplaza el ámbar por rojo',
    downgraded.calls[2], '<span foreground="#ff6b6b">90</span>%');

const memoryLabel = fakeValueLabel();
alerts.paintValue(memoryLabel, memoryGroups[2]);
equal('al pintar RAM el total queda fuera del color',
    memoryLabel.calls[0], '<span foreground="#ffb020">51.2</span>/61G');
alerts.paintValue(memoryLabel, memoryGroups[5]);
equal('al pintar VRAM el total queda fuera del color',
    memoryLabel.calls[1], '<span foreground="#ff6b6b">15.6</span>/16G');

const beforeRefresh = fakeValueLabel();
alerts.paintValue(beforeRefresh, cpuAmber75);
const afterRefresh = fakeValueLabel();
check('un label nuevo tras refresh vuelve a pintar el aviso',
    alerts.paintValue(afterRefresh, cpuAmber75) === true);
equal('el label reconstruido conserva la cifra ámbar',
    afterRefresh.calls[0], '<span foreground="#ffb020">75</span>%');
const rebuiltPlain = fakeValueLabel();
check('un label reconstruido sin aviso se pinta en texto plano',
    alerts.paintValue(rebuiltPlain, cpuNormal75) === true);
equal('el label reconstruido sin aviso no conserva color',
    rebuiltPlain.calls[0], '75%');

equal('la línea de texto separa los grupos con │',
    metrics.formatLine(sample),
    '\uf2db CPU 25% \u2502 \uf2c9 CPU 65° \u2502 \uf1c0 RAM 37.2/61G \u2502 \uf26c VGA 20% \u2502 \uf2c9 VGA 40° \u2502 \uf233 VRAM 2.7/16G');

equal('sin GPU ni temperatura no deja huecos',
    metrics.formatLine({cpu: 7, memory: {used: 8589934592, total: 17179869184}}),
    '\uf2db CPU 7% \u2502 \uf1c0 RAM 8.0/16G');
equal('sin ningún dato la línea queda vacía', metrics.formatLine({}), '');
equal('no rompe con entradas nulas', metrics.formatLine({cpu: null, memory: null, gpu: null, cpuTemp: null, net: null}), '');

// La red es un grupo propio del panel: app.js y tools/live.js conservan la
// misma línea de texto plano, sin NET ni markup.
const sampleWithNet = {...sample, net: {down: 8808038, up: 500000}};
equal('la red no cambia la línea plana compartida con app.js y tools/live.js',
    metrics.formatLine(sampleWithNet), metrics.formatLine(sample));
equal('formatGroups no agrega NET: el panel lo arma con su helper',
    JSON.stringify(metrics.formatGroups(sampleWithNet)),
    JSON.stringify(fullGroups));
check('la línea plana no filtra markup',
    !metrics.formatLine(sampleWithNet).includes('<span'));

// --- Lectura real del sistema ---------------------------------------------
// La extensión corre fuera del shell en este test: el mismo módulo que usa en
// vivo. Verifica que las rutas existen en esta máquina.
const cpu1 = metrics.parseCpuStat(readFile('/proc/stat'));
const memReal = metrics.parseMeminfo(readFile('/proc/meminfo'));
const net1 = metrics.parseNetDev(readFile('/proc/net/dev'));
check('/proc/stat se puede leer', cpu1 && cpu1.total > 0, JSON.stringify(cpu1));
check('/proc/meminfo da memoria real', memReal && memReal.total > 1024 ** 3, JSON.stringify(memReal));
check('/proc/net/dev da contadores reales', net1 && net1.rx >= 0, JSON.stringify(net1));
const tempReal = metrics.pickCpuTemp(readHwmonCpuTemps());
check('hay temperatura de CPU en hwmon', tempReal === null || (tempReal > 0 && tempReal < 120), String(tempReal));

printerr(`${total - failures}/${total} comprobaciones OK`);
System.exit(failures === 0 ? 0 : 1);
