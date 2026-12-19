//! Tests de los parsers y del formato de la línea compacta.
//!
//! Se ejecutan fuera del shell:  gjs -m test/metrics.test.js

import System from 'system';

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

equal('la línea de texto separa los grupos con │',
    metrics.formatLine(sample),
    '\uf2db CPU 25% \u2502 \uf2c9 CPU 65° \u2502 \uf1c0 RAM 37.2/61G \u2502 \uf26c VGA 20% \u2502 \uf2c9 VGA 40° \u2502 \uf233 VRAM 2.7/16G');

equal('sin GPU ni temperatura no deja huecos',
    metrics.formatLine({cpu: 7, memory: {used: 8589934592, total: 17179869184}}),
    '\uf2db CPU 7% \u2502 \uf1c0 RAM 8.0/16G');
equal('sin ningún dato la línea queda vacía', metrics.formatLine({}), '');
equal('no rompe con entradas nulas', metrics.formatLine({cpu: null, memory: null, gpu: null, cpuTemp: null, net: null}), '');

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
