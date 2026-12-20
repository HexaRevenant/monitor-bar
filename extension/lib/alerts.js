/** Umbrales y colores de los avisos de la barra.
 *
 *  El nivel se decide con la medición disponible antes de redondearla para
 *  mostrar. Los límites son inclusivos: `amber` desde el primer umbral y `red`
 *  desde el segundo.
 */

export const USAGE = Object.freeze({amber: 75, red: 90});
export const MEMORY = Object.freeze({amber: 0.80, red: 0.95});
export const CPU_TEMP = Object.freeze({amber: 75, red: 90});
export const GPU_TEMP = Object.freeze({amber: 70, red: 85});

/** Los colores aceptados para las cifras con aviso. */
export const ALERT_COLORS = Object.freeze({
    amber: '#ffb020',
    red: '#ff6b6b',
});

const VALUE_PREFIX = /^[0-9]+(?:\.[0-9]+)?/;
const painted = new WeakMap();

function level(value, limits) {
    if (!Number.isFinite(value) || value < limits.amber)
        return null;

    return value >= limits.red ? 'red' : 'amber';
}

/** Uso de CPU o GPU, en porcentaje. */
export function usageAlert(percent) {
    return level(percent, USAGE);
}

/** Memoria usada sobre el total real, no sobre la cifra redondeada. */
export function memoryAlert(used, total) {
    if (!Number.isFinite(used) || !Number.isFinite(total) || total <= 0)
        return null;

    return level(used / total, MEMORY);
}

/** Temperatura de CPU, en grados Celsius. */
export function cpuTempAlert(celsius) {
    return level(celsius, CPU_TEMP);
}

/** Temperatura de GPU, en grados Celsius. */
export function gpuTempAlert(celsius) {
    return level(celsius, GPU_TEMP);
}

function alertLevel(alert) {
    return typeof alert === 'string' && Object.hasOwn(ALERT_COLORS, alert)
        ? alert : null;
}

function alertColor(alert) {
    const level = alertLevel(alert);
    return level ? ALERT_COLORS[level] : null;
}

function escapeMarkup(text) {
    return String(text)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
}

/** Markup Pango para un valor: solo el prefijo numérico lleva color; el sufijo
 *  (%, ° o /total) queda heredando el blanco del panel. */
export function valueMarkup(value, alert) {
    const text = String(value ?? '');
    const color = alertColor(alert);
    if (!color)
        return escapeMarkup(text);

    const prefix = text.match(VALUE_PREFIX)?.[0] ?? '';
    if (!prefix)
        return escapeMarkup(text);

    const suffix = text.slice(prefix.length);
    return `<span foreground="${color}">${escapeMarkup(prefix)}</span>${escapeMarkup(suffix)}`;
}

/** El texto con formato de un grupo: un valor simple o varias partes (por
 *  ejemplo, las dos direcciones de NET) unidas por un espacio. Las flechas
 *  quedan planas y cada cifra numérica reutiliza `valueMarkup`. */
function groupMarkup(group) {
    if (!Array.isArray(group?.parts))
        return valueMarkup(group?.value, group?.alert);

    return group.parts.map(part =>
        typeof part?.text === 'string'
            ? escapeMarkup(part.text)
            : valueMarkup(part?.value, part?.alert)).join(' ');
}

/** Aplica el texto y el aviso a un único St.Label de valor. Un WeakMap guarda
 *  el último markup pintado en cada label: una muestra estable no vuelve a
 *  dibujar y un label nuevo (tras `_rebuild` o `refresh`) recibe de nuevo el
 *  aviso. */
export function paintValue(label, group) {
    const markup = groupMarkup(group);
    if (painted.get(label) === markup)
        return false;

    // En GNOME 51 un cambio de color con el menú abierto puede dejar el
    // dibujo anterior en caché, aunque el marcado de Pango ya sea correcto.
    label.clutter_text.set_use_markup?.(false);
    label.clutter_text.set_markup(markup);
    painted.set(label, markup);
    return true;
}
