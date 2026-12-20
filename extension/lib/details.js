/** Último minuto: lecturas y trazos del desplegable, sin St ni E/S. */

import * as alerts from './alerts.js';
import {resolveIcons} from './icons.js';
import {formatRate} from './metrics.js';
import {formatNetGroup} from './network.js';
import {normalizePreferences} from './preferences.js';

const POINTS = 13; // Doce intervalos de cinco segundos, incluidos ambos extremos.
const UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
const valid = value => Number.isFinite(value) && value >= 0;

function stateOf(alert) {
    return {amber: 'Alerta ámbar', red: 'Alerta roja'}[alert] ?? 'Normal';
}

// Mantiene la escala binaria de formatRate y explicita la unidad abreviada.
function speed(bytes, short = `${formatRate(bytes)}/s`) {
    if (bytes > 0 && bytes < 1)
        return '<1 B/s';
    return short.replace(/(?:\.0)?([BKMGT])\/s$/, (_match, unit) =>
        unit === 'B' ? ' B/s' : ` ${unit}iB/s`);
}

function capacity(used, total, free) {
    if (!valid(total) || !total || !valid(used) || used > total || !valid(free) || free > total)
        return null;

    let index = 0;
    while (index < UNITS.length - 1 && total >= 1024 ** (index + 1))
        index++;
    const unit = UNITS[index];
    const amount = bytes => {
        const size = bytes / 1024 ** index;
        return size > 0 && size < 0.1 ? '<0.1' : Number(size.toFixed(1));
    };
    return {value: `${amount(used)}/${amount(total)} ${unit}`, unit,
        free: amount(free), percent: Math.round(used / total * 100)};
}

function readingsFor(sample, rates, preferences) {
    const config = normalizePreferences(preferences);
    const icons = resolveIcons(config.icons);
    const rows = [];

    function sensor(key, label, raw, unit, alertFor) {
        if (!valid(raw))
            return;
        const alert = alertFor(raw);
        const state = stateOf(alert);
        const row = {key, label, icon: icons[key], raw, state, sub: state,
            current: {value: `${Math.round(raw)}${unit}`, alert}};
        if (key === 'cpu' || key === 'gpu')
            row.fraction = raw / 100;
        rows.push(row);
    }

    function memory(key, used, total) {
        const space = capacity(used, total, total - used);
        if (!space)
            return;
        const alert = alerts.memoryAlert(used, total);
        rows.push({key, label: key.toUpperCase(), icon: icons[key], raw: used,
            current: {value: space.value, alert}, state: stateOf(alert),
            sub: `${space.free} libres · ${space.percent}%`,
            fraction: used / total, unit: space.unit, free: space.free,
            percent: space.percent});
    }

    function network(key, label, max) {
        const raw = rates?.[key];
        const group = formatNetGroup({[key]: raw}, config);
        if (!group)
            return;
        const [arrow, part] = group.parts;
        const state = stateOf(part.alert);
        const mbps = raw * 8 / 1e6;
        const now = mbps > 0 && mbps < 1 ? '<1' : Math.round(mbps);
        rows.push({key, label, icon: icons.net, raw, state, sub: `${state} · ${now}/${max} Mbps`,
            current: {parts: [arrow, {...part, value: speed(raw, part.value)}]},
            mbps, maxMbps: max, fraction: mbps / max});
    }

    const gpu = sample?.gpu;
    sensor('cpu', 'CPU', sample?.cpu, '%', alerts.usageAlert);
    sensor('cpuTemp', 'Temp. CPU', sample?.cpuTemp, ' °C', alerts.cpuTempAlert);
    memory('ram', sample?.memory?.used, sample?.memory?.total);
    sensor('gpu', 'VGA', gpu?.util, '%', alerts.usageAlert);
    sensor('gpuTemp', 'Temp. VGA', gpu?.temp, ' °C', alerts.gpuTempAlert);
    memory('vram', gpu?.vramUsed, gpu?.vramTotal);
    network('down', 'Bajada', config.maxDownMbps);
    network('up', 'Subida', config.maxUpMbps);
    return rows;
}

function volumeRows(disks) {
    const rows = [];
    for (const {mount, total, used, free, readBps, writeBps} of disks ?? []) {
        const space = capacity(used, total, free);
        if (!space)
            continue;
        const activity = [];
        if (valid(readBps))
            activity.push(`Lectura ${speed(readBps)}`);
        if (valid(writeBps))
            activity.push(`Escritura ${speed(writeBps)}`);
        rows.push({key: `disk:${mount}`, label: mount === '/' ? 'Sistema /' : mount,
            icon: '\u{f02ca}', current: {value: space.value}, raw: used,
            sub: `${space.free} ${space.unit} libres · ${space.percent}% usados`,
            activity: activity.join(' · '), mount, fraction: used / total,
            unit: space.unit, free: space.free, percent: space.percent});
    }
    return rows;
}

function mbpsText(value) {
    if (!valid(value))
        return '';
    return value > 0 && value < 1 ? '<1' : String(Math.round(value));
}

/** Proporción 0..1 para las barras de las vistas alternativas. */
export function meterFraction(row) {
    const fraction = row?.fraction;
    if (!Number.isFinite(fraction) || fraction <= 0)
        return 0;
    return Math.min(1, fraction);
}

/** Nombre de la lectura en la tabla compacta. */
export function readingTitle(row) {
    if (!row)
        return '';
    return {cpu: 'CPU uso', gpu: 'VGA uso', down: 'NET bajada', up: 'NET subida'}[row.key]
        ?? row.label ?? '';
}

/** Límites visibles de la tabla, tomados de alerts.js sin repetir cifras. */
export function readingLimits(row) {
    if (!row)
        return [];
    const usage = limits => [`Ámbar ≥ ${limits.amber}%`, `Rojo ≥ ${limits.red}%`];
    const temperature = limits => [
        `Ámbar ≥ ${limits.amber} °C`, `Rojo ≥ ${limits.red} °C`,
    ];
    switch (row.key) {
    case 'cpu':
    case 'gpu':
        return usage(alerts.USAGE);
    case 'cpuTemp':
        return temperature(alerts.CPU_TEMP);
    case 'gpuTemp':
        return temperature(alerts.GPU_TEMP);
    case 'ram':
    case 'vram':
        return [
            `Ámbar ≥ ${Math.round(alerts.MEMORY.amber * 100)}%`,
            `Rojo ≥ ${Math.round(alerts.MEMORY.red * 100)}%`,
        ];
    case 'down':
    case 'up':
        if (!Number.isFinite(row.maxMbps) || row.maxMbps <= 0 || !Number.isFinite(row.fraction))
            return [];
        return [`Máx. ${row.maxMbps} Mbps`, `${Math.round(row.fraction * 100)}% del máximo`];
    default:
        return [];
    }
}

/** Subtítulo bajo el valor actual en la tabla compacta. */
export function readingNowSub(row) {
    if (!row)
        return '';
    if (row.key === 'ram' || row.key === 'vram')
        return row.sub ?? '';
    if (row.key === 'down' || row.key === 'up') {
        const text = mbpsText(row.mbps);
        return text ? `${text} Mbps` : '';
    }
    return '';
}

/** Detalle de red del resumen: tasa frente al máximo y porcentaje. */
export function networkDetail(row) {
    if (!row || !valid(row.mbps) || !valid(row.maxMbps) || row.maxMbps <= 0)
        return [];
    return [
        `${mbpsText(row.mbps)} / ${row.maxMbps} Mbps`,
        `${Math.round(row.mbps / row.maxMbps * 100)}% del máximo`,
    ];
}

/** Espacio libre y porcentaje usados como los muestra el resumen. */
export function capacityDetail(row) {
    if (!row || !Number.isFinite(row.percent) || row.free === undefined || !row.unit)
        return row?.sub ?? '';
    return `${row.free} ${row.unit} libres · ${row.percent}% usados`;
}

/** La identidad de la muestra une el tick, la respuesta de Gio y cualquier
 *  cambio de preferencias. Solo se guardan cifras, nunca actores ni etiquetas. */
export class DetailHistory {
    _frames = [];

    update(sample, rates, preferences, disks = null, options = {}) {
        const {historySeconds = 60, intervalSeconds = 5, visible = {}} = options;
        const readings = readingsFor(sample, rates, preferences);
        const volumes = volumeRows(disks);
        const rows = [...readings, ...volumes];

        const previous = this._frames.at(-1);
        const same = sample === this._lastSample;
        const at = sample?.sampledAt ?? (previous ? previous.at + (same ? 0 : intervalSeconds) : 0);
        if (same)
            this._frames.pop();
        this._lastSample = sample;
        this._frames.push({at, values: new Map(rows.map(row => [row.key, row.raw]))});

        // El reloj monotónico mantiene la distancia entre muestras al cambiar
        // de intervalo. Redondear al segundo absorbe la deriva de GLib (ms).
        const age = frame => Math.round(at - frame.at);
        while (this._frames.length > historySeconds + 1 || age(this._frames[0]) > historySeconds)
            this._frames.shift();

        const positions = this._frames.map(frame => (historySeconds - age(frame)) / historySeconds);
        for (const row of rows) {
            const start = this._frames.findIndex(frame => frame.values.has(row.key));
            row.history = this._frames.slice(start).map(frame => frame.values.get(row.key) ?? null);
            row.positions = positions.slice(start);
        }

        const flag = {down: 'download', up: 'upload'};
        const showDisks = visible.disks !== false;
        const diskMessage = disks === null ? 'Midiendo discos…' :
            volumes.length ? '' : 'Sin volúmenes locales';
        return {
            readings: readings.filter(({key}) => visible[flag[key] ?? key] !== false),
            volumes: showDisks ? volumes : [],
            diskMessage: showDisks ? diskMessage : '',
            showDisks,
        };
    }
}

/** Coordenadas relativas para Cairo: la última muestra queda a la derecha.
 *  No se unen tramos separados por una lectura ausente ni se amplifica el
 *  ruido de una serie casi constante, por ejemplo la ocupación de un disco. */
export function trendSegments(values, positions) {
    const points = values.filter(Number.isFinite);
    if (!points.length)
        return [];
    const min = Math.min(...points);
    const max = Math.max(...points);
    const margin = Math.max((max - min) * 0.15, max * 0.05, 1);
    const bottom = Math.max(0, min - margin);
    const runs = [];
    let run = null;
    values.forEach((value, i) => {
        if (!Number.isFinite(value)) {
            run = null;
            return;
        }
        if (!run) {
            run = [];
            runs.push(run);
        }
        run.push({x: positions?.[i] ?? (POINTS - values.length + i) / (POINTS - 1),
            y: (max + margin - value) / (max + margin - bottom)});
    });
    return runs;
}
