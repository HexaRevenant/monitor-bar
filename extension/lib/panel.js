/** Arma los grupos visibles de la barra a partir de la muestra y las tasas.
 *
 *  La selección se hace sobre las claves de la muestra, no sobre el texto ya
 *  formateado ni sobre el orden de los grupos. Cada interruptor decide si su
 *  lectura entra a `metrics.formatGroups` y si su dirección entra a
 *  `formatNetGroup`. Un sensor ausente no crea un grupo vacío.
 */

import * as metrics from './metrics.js';
import {resolveIcons} from './icons.js';
import {formatNetGroup} from './network.js';
import {normalizePreferences} from './preferences.js';

/** Deja en la muestra solo las lecturas habilitadas para la barra. */
export function selectSample(sample, visible = {}) {
    const source = sample ?? {};
    const selected = {};

    if (visible.cpu)
        selected.cpu = source.cpu;
    if (visible.cpuTemp)
        selected.cpuTemp = source.cpuTemp;
    if (visible.ram)
        selected.memory = source.memory;

    const gpu = source.gpu ?? null;
    if (gpu) {
        selected.gpu = {
            util: visible.gpu ? gpu.util : null,
            temp: visible.gpuTemp ? gpu.temp : null,
            vramUsed: visible.vram ? gpu.vramUsed : null,
            vramTotal: visible.vram ? gpu.vramTotal : null,
        };
    }

    return selected;
}

/** Deja en las tasas solo las direcciones habilitadas. */
export function selectRates(rates, visible = {}) {
    if (!rates)
        return null;

    const selected = {};
    if (visible.download)
        selected.down = rates.down;
    if (visible.upload)
        selected.up = rates.up;
    return selected;
}

/** Los grupos de la barra: los del equipo en su orden habitual y, al final,
 *  NET con las direcciones visibles, los máximos configurados y el icono
 *  elegido (vacío en NET significa sin icono). */
export function formatPanelGroups(sample, rates, preferences = null) {
    const config = normalizePreferences(preferences);
    const icons = resolveIcons(config.icons);
    const groups = metrics.formatGroups(selectSample(sample, config.visible), icons);
    const netGroup = formatNetGroup(selectRates(rates, config.visible), {
        maxDownMbps: config.maxDownMbps,
        maxUpMbps: config.maxUpMbps,
    });

    if (netGroup && icons.net)
        netGroup.icon = icons.net;
    if (netGroup)
        groups.push(netGroup);
    return groups;
}
