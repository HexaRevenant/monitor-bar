/** Ajustes del desplegable, independientes de «Mostrar en la barra». */
function durations(seconds) {
    return Object.freeze(seconds.map(value => Object.freeze({
        value: String(value),
        label: value < 60 ? `${value} s` : `${value / 60} min`,
    })));
}

const DETAIL_INTERVAL_OPTIONS = durations([1, 2, 3, 5, 6, 10, 15, 30]);
const DETAIL_HISTORY_OPTIONS = durations([30, 60, 120, 300, 600]);

const DETAIL_LAYOUT_OPTIONS = Object.freeze([
    Object.freeze({value: 'summary', label: 'Resumen visual'}),
    Object.freeze({value: 'trends', label: 'Último minuto'}),
    Object.freeze({value: 'compact', label: 'Detalle compacto'}),
]);

export const DETAIL_SELECTORS = Object.freeze([
    Object.freeze({
        key: 'intervalSeconds',
        setting: 'refresh-seconds',
        numeric: true,
        title: 'Intervalo de actualización',
        defaultValue: '5',
        options: DETAIL_INTERVAL_OPTIONS,
    }),
    Object.freeze({
        key: 'layout',
        setting: 'panel-layout',
        numeric: false,
        title: 'Diseño del panel',
        defaultValue: 'trends',
        options: DETAIL_LAYOUT_OPTIONS,
    }),
    Object.freeze({
        key: 'historySeconds',
        setting: 'history-seconds',
        numeric: true,
        title: 'Duración del historial',
        defaultValue: '60',
        options: DETAIL_HISTORY_OPTIONS,
    }),
]);

export const DETAIL_VISIBILITY_OPTIONS = Object.freeze([
    Object.freeze({key: 'cpu', setting: 'detail-cpu', title: 'CPU'}),
    Object.freeze({key: 'cpuTemp', setting: 'detail-cpu-temp', title: 'Temperatura de CPU'}),
    Object.freeze({key: 'ram', setting: 'detail-ram', title: 'RAM'}),
    Object.freeze({key: 'gpu', setting: 'detail-gpu', title: 'VGA'}),
    Object.freeze({key: 'gpuTemp', setting: 'detail-gpu-temp', title: 'Temperatura de VGA'}),
    Object.freeze({key: 'vram', setting: 'detail-vram', title: 'VRAM'}),
    Object.freeze({key: 'download', setting: 'detail-download', title: 'Bajada de red'}),
    Object.freeze({key: 'upload', setting: 'detail-upload', title: 'Subida de red'}),
    Object.freeze({key: 'disks', setting: 'detail-disks', title: 'Discos'}),
]);

export function hasDetailSetting(settings, key) {
    return settings?.settings_schema?.has_key(key) ?? false;
}

// Una instalación enlazada puede conservar la caché de un esquema anterior.
function read(settings, key, method) {
    try {
        return hasDetailSetting(settings, key) ? settings[method](key) : null;
    } catch {
        return null;
    }
}

export function readDetailPreferences(settings = null) {
    const result = {};
    for (const {key, setting, defaultValue, options, numeric} of DETAIL_SELECTORS) {
        const stored = read(settings, setting, 'get_string');
        const value = options.some(option => option.value === stored) ? stored : defaultValue;
        result[key] = numeric ? Number(value) : value;
    }
    const visible = {};
    for (const {key, setting} of DETAIL_VISIBILITY_OPTIONS)
        visible[key] = read(settings, setting, 'get_boolean') !== false;
    return {intervalSeconds: result.intervalSeconds, historySeconds: result.historySeconds,
        layout: result.layout, visible};
}
