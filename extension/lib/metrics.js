/** Parseo y formato de las métricas. Sin IO: todo entra como texto y sale
 *  como número o como la línea de la barra. Así se prueba con `gjs -m`, fuera
 *  del shell.
 *
 *  Iconos: Nerd Fonts, cubiertos por «Symbols Nerd Font» y «Hack Nerd Font».
 *  Se verificaron contra la cobertura de ambas fuentes.
 */

import * as alerts from './alerts.js';
import {ICONS} from './icons.js';

export {ICONS};

/** Separador entre grupos. La extensión dibuja uno tenue por su cuenta; en
 *  texto plano queda este carácter. */
export const SEPARATOR = '\u2502';

const GIB = 1024 ** 3;

function number(text) {
    const value = Number(String(text ?? '').trim());
    return Number.isFinite(value) && value >= 0 ? value : null;
}

/** Línea global de `/proc/stat`: busy y total en ticks. */
export function parseCpuStat(text) {
    const line = String(text ?? '').split('\n')
        .find(entry => entry.trim().startsWith('cpu '));
    if (!line)
        return null;

    const fields = line.trim().split(/\s+/).slice(1).map(Number);
    if (fields.length < 4 || fields.some(Number.isNaN))
        return null;

    const [user = 0, nice = 0, system = 0, idle = 0, iowait = 0,
        irq = 0, softirq = 0, steal = 0] = fields;
    const total = user + nice + system + idle + iowait + irq + softirq + steal;
    return {busy: user + nice + system + irq + softirq + steal, total};
}

/** Porcentaje de CPU entre dos muestras. `null` sin muestra previa válida. */
export function cpuPercent(before, after) {
    if (!before || !after)
        return null;

    const total = after.total - before.total;
    const busy = after.busy - before.busy;
    if (total <= 0 || busy < 0)
        return null;

    return Math.min(100, Math.max(0, (busy / total) * 100));
}

/** Memoria usada y total, en bytes. `used` = total - disponible. */
export function parseMeminfo(text) {
    const body = String(text ?? '');
    const total = Number(body.match(/^MemTotal:\s+(\d+) kB/m)?.[1]);
    const available = Number(body.match(/^MemAvailable:\s+(\d+) kB/m)?.[1]);
    if (!Number.isFinite(total) || !Number.isFinite(available) || total <= 0)
        return null;

    return {used: Math.max(0, total - available) * 1024, total: total * 1024};
}

/** Bytes recibidos y transmitidos por todas las interfaces menos loopback. */
export function parseNetDev(text) {
    let rx = 0;
    let tx = 0;
    let found = false;

    for (const line of String(text ?? '').split('\n')) {
        const colon = line.indexOf(':');
        if (colon < 0)
            continue;

        const name = line.slice(0, colon).trim();
        if (name === 'lo' || name === '')
            continue;

        const fields = line.slice(colon + 1).trim().split(/\s+/).map(Number);
        if (fields.length < 9 || fields.some(Number.isNaN))
            continue;

        rx += fields[0];
        tx += fields[8];
        found = true;
    }

    return found ? {rx, tx} : null;
}

/** Bytes por segundo entre dos contadores. Un reset de interfaz da 0, no menos. */
export function rates(before, after, seconds) {
    if (!before || !after || !Number.isFinite(seconds) || seconds <= 0)
        return null;

    const delta = (previous, current) => Math.max(0, current - previous);
    return {
        down: delta(before.rx, after.rx) / seconds,
        up: delta(before.tx, after.tx) / seconds,
    };
}

/** Salida de `nvidia-smi --format=csv,noheader,nounits`: util, usada, total, temp. */
export function parseNvidiaSmi(text) {
    const line = String(text ?? '').split('\n').find(entry => entry.trim() !== '');
    if (!line)
        return null;

    const fields = line.split(',').map(number);
    if (fields.length < 4 || fields.every(field => field === null))
        return null;

    const [util, used, total, temp] = fields;
    return {
        util,
        vramUsed: used === null ? null : used * 1024 * 1024,
        vramTotal: total === null ? null : total * 1024 * 1024,
        temp: temp === null ? null : Math.round(temp),
    };
}

/** El paquete del procesador si está; si no, el sensor más caliente. */
export function pickCpuTemp(readings) {
    const valid = (readings ?? []).filter(reading =>
        reading && Number.isFinite(reading.celsius) && reading.celsius > 0 && reading.celsius < 120);
    if (valid.length === 0)
        return null;

    const pkg = valid.find(reading => /package id/i.test(reading.label ?? ''));
    if (pkg)
        return Math.round(pkg.celsius);

    return Math.round(Math.max(...valid.map(reading => reading.celsius)));
}

/** Bytes por segundo abreviado: 900B, 8.2K, 488K, 8.4M, 1.1G. */
export function formatRate(bytesPerSecond) {
    const units = ['B', 'K', 'M', 'G', 'T'];
    const value = Number(bytesPerSecond);
    if (!Number.isFinite(value) || value <= 0)
        return '0B';

    let scaled = value;
    let index = 0;
    while (scaled >= 1024 && index < units.length - 1) {
        scaled /= 1024;
        index++;
    }

    const text = index > 0 && scaled < 10 ? scaled.toFixed(1) : String(Math.round(scaled));
    return `${text}${units[index]}`;
}

/** `usada/total` en GiB, con el total redondeado: 37.2/61G. */
export function formatMemory(used, total) {
    if (!Number.isFinite(used) || !Number.isFinite(total) || total <= 0)
        return null;

    const clamped = Math.min(total, Math.max(0, used));
    return `${(clamped / GIB).toFixed(1)}/${Math.round(total / GIB)}G`;
}

/** Arma un grupo con la forma de siempre. `alert` solo se agrega cuando hay
 *  aviso, así los grupos normales conservan exactamente icono, etiqueta y
 *  valor. */
function group(icon, label, value, alert = null) {
    const result = {icon, label, value};
    if (alert)
        result.alert = alert;
    return result;
}

/** Elige el glifo de una métrica; sin elección usa el icono actual. */
function iconFor(icons, key, fallback) {
    const glyph = icons?.[key];
    return typeof glyph === 'string' && glyph !== '' ? glyph : fallback;
}

/** Los grupos de la barra, en el orden pedido: CPU, temperatura de CPU, RAM,
 *  GPU, temperatura de GPU y VRAM.
 *
 *  Cada grupo viaja con icono, texto y valor separados: la extensión dibuja un
 *  label para cada uno y el hueco lo fija el padding del CSS. Así el aire no
 *  depende del espacio de la fuente ni de si el glifo desborda su celda. Si hay
 *  aviso, el grupo agrega `alert` (`amber` o `red`) solo cuando está activo.
 *  `icons` es opcional y llega con las claves de cada métrica. */
export function formatGroups(sample, icons = null) {
    const source = sample ?? {};
    const gpu = source.gpu ?? null;
    const groups = [];

    if (Number.isFinite(source.cpu))
        groups.push(group(iconFor(icons, 'cpu', ICONS.cpu), 'CPU', `${Math.round(source.cpu)}%`,
            alerts.usageAlert(source.cpu)));

    if (Number.isFinite(source.cpuTemp))
        groups.push(group(iconFor(icons, 'cpuTemp', ICONS.temp), 'CPU', `${source.cpuTemp}°`,
            alerts.cpuTempAlert(source.cpuTemp)));

    const memory = source.memory ? formatMemory(source.memory.used, source.memory.total) : null;
    if (memory)
        groups.push(group(iconFor(icons, 'ram', ICONS.ram), 'RAM', memory,
            alerts.memoryAlert(source.memory.used, source.memory.total)));

    if (gpu && Number.isFinite(gpu.util))
        groups.push(group(iconFor(icons, 'gpu', ICONS.gpu), 'VGA', `${Math.round(gpu.util)}%`,
            alerts.usageAlert(gpu.util)));

    if (gpu && Number.isFinite(gpu.temp))
        groups.push(group(iconFor(icons, 'gpuTemp', ICONS.temp), 'VGA', `${gpu.temp}°`,
            alerts.gpuTempAlert(gpu.temp)));

    const vram = gpu && gpu.vramUsed !== null && gpu.vramTotal
        ? formatMemory(gpu.vramUsed, gpu.vramTotal) : null;
    if (vram)
        groups.push(group(iconFor(icons, 'vram', ICONS.vram), 'VRAM', vram,
            alerts.memoryAlert(gpu.vramUsed, gpu.vramTotal)));

    return groups;
}

/** La línea completa en texto plano: icono, texto, valor y grupos unidos por │. */
export function formatLine(sample) {
    return formatGroups(sample)
        .map(group => `${group.icon} ${group.label} ${group.value}`)
        .join(` ${SEPARATOR} `);
}
