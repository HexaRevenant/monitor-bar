/** Preferencias de la barra: esquema, valores por defecto y lectura segura.
 *
 *  La ruta y las claves coinciden con extension/schemas. Si la caché compilada
 *  no existe (un checkout limpio), la extensión lee `null` y este módulo
 *  devuelve los valores por defecto sin tumbar el panel.
 */

export const SCHEMA_ID = 'org.gnome.shell.extensions.monitor-bar';
export const SCHEMA_PATH = '/org/gnome/shell/extensions/monitor-bar/';

export const DEFAULT_MAX_MBPS = 940;
export const MIN_MAX_MBPS = 1;
export const MAX_MAX_MBPS = 100000;

/** Filas de los dos máximos de red, en el orden del panel de preferencias. */
export const NET_LIMIT_OPTIONS = Object.freeze([
    Object.freeze({key: 'maxDownMbps', setting: 'download-mbps', title: 'Bajada'}),
    Object.freeze({key: 'maxUpMbps', setting: 'upload-mbps', title: 'Subida'}),
]);

/** Los ocho interruptores de visibilidad y su lectura en la muestra. */
export const VISIBILITY_OPTIONS = Object.freeze([
    Object.freeze({key: 'cpu', setting: 'show-cpu', title: 'CPU', group: 'device'}),
    Object.freeze({key: 'cpuTemp', setting: 'show-cpu-temp', title: 'Temperatura de CPU', group: 'device'}),
    Object.freeze({key: 'ram', setting: 'show-ram', title: 'RAM', group: 'device'}),
    Object.freeze({key: 'gpu', setting: 'show-gpu', title: 'VGA', group: 'device'}),
    Object.freeze({key: 'gpuTemp', setting: 'show-gpu-temp', title: 'Temperatura de VGA', group: 'device'}),
    Object.freeze({key: 'vram', setting: 'show-vram', title: 'VRAM', group: 'device'}),
    Object.freeze({key: 'download', setting: 'show-download', title: 'Bajada', group: 'network'}),
    Object.freeze({key: 'upload', setting: 'show-upload', title: 'Subida', group: 'network'}),
]);

const defaultVisible = {};
for (const option of VISIBILITY_OPTIONS)
    defaultVisible[option.key] = true;

export const DEFAULT_PREFERENCES = Object.freeze({
    maxDownMbps: DEFAULT_MAX_MBPS,
    maxUpMbps: DEFAULT_MAX_MBPS,
    visible: Object.freeze(defaultVisible),
});

/** Convierte el valor de un máximo de red en un entero positivo y acotado. */
export function sanitizeMaxMbps(value) {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0)
        return DEFAULT_MAX_MBPS;

    return Math.min(MAX_MAX_MBPS, Math.max(MIN_MAX_MBPS, Math.round(number)));
}

/** Completa un objeto de preferencias con los valores por defecto. */
export function normalizePreferences(preferences = null) {
    const source = preferences ?? {};
    const sourceVisible = source.visible ?? {};
    const visible = {};

    for (const option of VISIBILITY_OPTIONS)
        visible[option.key] = sourceVisible[option.key] === undefined
            ? true : Boolean(sourceVisible[option.key]);

    return {
        maxDownMbps: sanitizeMaxMbps(source.maxDownMbps),
        maxUpMbps: sanitizeMaxMbps(source.maxUpMbps),
        visible,
    };
}

/** Lee las claves de GSettings, o devuelve los valores por defecto si no hay
 *  esquema disponible o una clave no se puede leer. */
export function readPreferences(settings = null) {
    if (!settings)
        return normalizePreferences(DEFAULT_PREFERENCES);

    const readInt = key => {
        try {
            return settings.get_int(key);
        } catch {
            return DEFAULT_MAX_MBPS;
        }
    };
    const readBoolean = key => {
        try {
            return settings.get_boolean(key);
        } catch {
            return true;
        }
    };

    const visible = {};
    for (const option of VISIBILITY_OPTIONS)
        visible[option.key] = readBoolean(option.setting);

    return normalizePreferences({
        maxDownMbps: readInt('download-mbps'),
        maxUpMbps: readInt('upload-mbps'),
        visible,
    });
}
