//! Tests del grupo NET del panel: una sola pieza sin icono, con la bajada y la
//! subida pintadas por separado según su máximo en Mbps decimales.
//!
//! Se ejecutan fuera del shell:  gjs -m test/network.test.js

import System from 'system';

import * as alerts from '../extension/lib/alerts.js';
import * as metrics from '../extension/lib/metrics.js';
import * as network from '../extension/lib/network.js';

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

function netText(rx, tx) {
    return [
        'Inter-|   Receive                                                |  Transmit',
        ' face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed',
        '    lo: 999999999 100 0 0 0 0 0 0 999999999 100 0 0 0 0 0 0',
        `enp0s3: ${rx} 10 0 0 0 0 0 0 ${tx} 5 0 0 0 0 0 0`,
    ].join('\n');
}

function alertsByArrow(group) {
    const result = {};
    const parts = group?.parts ?? [];
    for (let index = 0; index + 1 < parts.length; index += 2) {
        const arrow = parts[index].text;
        result[arrow] = parts[index + 1].alert ?? null;
    }
    return result;
}

function fakeValueLabel() {
    return {
        clutter_text: {
            markup: null,
            set_markup(markup) {
                this.markup = markup;
            },
        },
    };
}

// --- Ejemplo aprobado ------------------------------------------------------
const before = metrics.parseNetDev(netText(0, 0));
const after = metrics.parseNetDev(netText(17616076, 1000000));
const exampleRates = metrics.rates(before, after, 2);
const example = network.formatNetGroup(exampleRates);
equal('el ejemplo aprobado sale en un solo grupo tras dos muestras de red',
    JSON.stringify(example),
    JSON.stringify({
        label: 'NET',
        parts: [
            {text: '↓'},
            {value: '8.4M/s'},
            {text: '↑'},
            {value: '488K/s'},
        ],
    }));

const amberGroup = network.formatNetGroup({down: 88125000, up: 500000});
equal('la bajada en 75 % de 940 Mbps pasa a ámbar',
    JSON.stringify(amberGroup.parts[1]),
    JSON.stringify({value: '84M/s', alert: 'amber'}));
equal('la subida baja conserva su cifra sin aviso',
    JSON.stringify(amberGroup.parts[3]),
    JSON.stringify({value: '488K/s'}));
equal('solo la cifra de la bajada recibe el markup ámbar',
    alerts.valueMarkup(amberGroup.parts[1].value, amberGroup.parts[1].alert),
    '<span foreground="#ffb020">84</span>M/s');
equal('la cifra de la subida queda plana',
    alerts.valueMarkup(amberGroup.parts[3].value, amberGroup.parts[3].alert),
    '488K/s');

const painted = fakeValueLabel();
check('paintValue acepta el grupo compuesto de red',
    alerts.paintValue(painted, amberGroup) === true);
equal('el markup pinta solo cada cifra, no flechas ni unidades',
    painted.clutter_text.markup,
    '↓ <span foreground="#ffb020">84</span>M/s ↑ 488K/s');
check('una muestra estable de red no vuelve a pintar',
    alerts.paintValue(painted, {...amberGroup}) === false);

// --- Umbrales por dirección a 75 y 90 % de 940 Mbps ------------------------
// 940 Mbps decimales = 940 * 125000 bytes/s = 117500000 bytes/s.
const amber940 = 88125000; // 75 % de 117500000
const red940 = 105750000; // 90 % de 117500000
const cutoffs = [
    ['1 byte/s antes del 75 %', amber940 - 1, null],
    ['exactamente en el 75 %', amber940, 'amber'],
    ['1 byte/s después del 75 %', amber940 + 1, 'amber'],
    ['1 byte/s antes del 90 %', red940 - 1, 'amber'],
    ['exactamente en el 90 %', red940, 'red'],
    ['1 byte/s después del 90 %', red940 + 1, 'red'],
];

for (const [directionName, key, arrow, otherArrow] of [
    ['bajada', 'down', '↓', '↑'],
    ['subida', 'up', '↑', '↓'],
]) {
    for (const [caseName, bytesPerSecond, expectedAlert] of cutoffs) {
        const rates = {down: 0, up: 0};
        rates[key] = bytesPerSecond;
        const group = network.formatNetGroup(rates);
        const arrows = alertsByArrow(group);
        equal(`${directionName} ${caseName} tiene el aviso propio`,
            arrows[arrow], expectedAlert);
        equal(`${directionName} ${caseName} no toca la otra dirección`,
            arrows[otherArrow], null);
    }
}

for (const [crossingName, belowBytes, atBytes, expectedValue, belowAlert, atAlert] of [
    ['75 %', amber940 - 1, amber940, '84M/s', null, 'amber'],
    ['90 %', red940 - 1, red940, '101M/s', 'amber', 'red'],
]) {
    const below = network.formatNetGroup({down: belowBytes, up: 0});
    const at = network.formatNetGroup({down: atBytes, up: 0});
    equal(`cruzar ${crossingName} no cambia el texto visible`,
        below.parts[1].value, expectedValue);
    equal(`en ${crossingName} el texto visible sigue igual`,
        at.parts[1].value, expectedValue);
    equal(`debajo de ${crossingName} no hay aviso`,
        alertsByArrow(below)['↓'], belowAlert);
    equal(`en ${crossingName} entra el aviso`,
        alertsByArrow(at)['↓'], atAlert);
}

// --- Alertas independientes y máximos por dirección ------------------------
const independentCases = [
    ['bajada ámbar y subida roja a la vez',
        {down: amber940, up: red940}, {}, {down: 'amber', up: 'red'}],
    ['bajada roja y subida ámbar a la vez',
        {down: red940, up: amber940}, {}, {down: 'red', up: 'amber'}],
    ['máximos distintos: 500 Mbps de bajada y 940 Mbps de subida',
        {down: 46875000, up: red940},
        {maxDownMbps: 500, maxUpMbps: 940},
        {down: 'amber', up: 'red'}],
];

for (const [name, rates, options, expected] of independentCases) {
    const arrows = alertsByArrow(network.formatNetGroup(rates, options));
    equal(`${name}: bajada`, arrows['↓'], expected.down);
    equal(`${name}: subida`, arrows['↑'], expected.up);
}

equal('los máximos por defecto son 940 Mbps en cada dirección',
    JSON.stringify(network.formatNetGroup({down: amber940, up: red940},
        {maxDownMbps: 940, maxUpMbps: 940})),
    JSON.stringify(network.formatNetGroup({down: amber940, up: red940})));
equal('el valor por defecto exportado es 940 Mbps',
    network.DEFAULT_NET_MAX_MBPS, 940);

// --- Direcciones omitidas y muestras incompletas ---------------------------
const onlyDown = network.formatNetGroup({down: 500000});
equal('sin subida queda una sola dirección con su flecha',
    JSON.stringify(onlyDown),
    JSON.stringify({label: 'NET', parts: [
        {text: '↓'}, {value: '488K/s'},
    ]}));
const onlyUp = network.formatNetGroup({up: 500000});
equal('sin bajada queda una sola dirección con su flecha',
    JSON.stringify(onlyUp),
    JSON.stringify({label: 'NET', parts: [
        {text: '↑'}, {value: '488K/s'},
    ]}));
equal('sin tasas no se arma el grupo NET',
    network.formatNetGroup(null), null);
equal('sin ninguna dirección no se arma el grupo NET',
    network.formatNetGroup({}), null);

const firstRates = metrics.rates(null, after, 2);
equal('la primera muestra de red no inventa un grupo ni un pico',
    network.formatNetGroup(firstRates), null);

const resetBefore = metrics.parseNetDev(netText(9000000, 9000000));
const resetAfter = metrics.parseNetDev(netText(10, 10));
const resetRates = metrics.rates(resetBefore, resetAfter, 2);
equal('un contador reiniciado queda en cero, sin pico',
    JSON.stringify(network.formatNetGroup(resetRates)),
    JSON.stringify({label: 'NET', parts: [
        {text: '↓'}, {value: '0B/s'},
        {text: '↑'}, {value: '0B/s'},
    ]}));

printerr(`${total - failures}/${total} comprobaciones OK`);
System.exit(failures === 0 ? 0 : 1);
