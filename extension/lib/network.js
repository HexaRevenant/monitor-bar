/** Grupo NET del panel: una sola pieza sin icono con la bajada y la subida.
 *
 *  Las tasas llegan en bytes por segundo desde `metrics.rates`. Cada dirección
 *  usa su propio máximo en Mbps decimales (1 Mbps = 125000 bytes/s), con 940
 *  por defecto. El aviso se decide con la tasa real antes de abreviar la cifra
 *  para mostrar. Si falta una dirección, se dibuja solo la presente; sin
 *  ninguna no hay grupo.
 */

import {formatRate} from './metrics.js';
import {usageAlert} from './alerts.js';

export const DEFAULT_NET_MAX_MBPS = 940;
const BYTES_PER_MBPS = 125000;
const ARROWS = Object.freeze({down: '↓', up: '↑'});

function maxBytesPerSecond(maxMbps) {
    const limit = Number.isFinite(maxMbps) && maxMbps > 0
        ? maxMbps : DEFAULT_NET_MAX_MBPS;
    return limit * BYTES_PER_MBPS;
}

function rateParts(bytesPerSecond, arrow, maxMbps) {
    if (!Number.isFinite(bytesPerSecond) || bytesPerSecond < 0)
        return [];

    const percent = bytesPerSecond / maxBytesPerSecond(maxMbps) * 100;
    const alert = usageAlert(percent);
    const part = {value: `${formatRate(bytesPerSecond)}/s`};
    if (alert)
        part.alert = alert;
    return [{text: arrow}, part];
}

/** Arma el grupo final de la barra. `rates` puede traer solo una dirección;
 *  `options.maxDownMbps` y `options.maxUpMbps` se pueden pasar por separado. */
export function formatNetGroup(rates, options = {}) {
    const {maxDownMbps = DEFAULT_NET_MAX_MBPS,
        maxUpMbps = DEFAULT_NET_MAX_MBPS} = options ?? {};
    const parts = [
        ...rateParts(rates?.down, ARROWS.down, maxDownMbps),
        ...rateParts(rates?.up, ARROWS.up, maxUpMbps),
    ];

    if (parts.length === 0)
        return null;
    return {label: 'NET', parts};
}
