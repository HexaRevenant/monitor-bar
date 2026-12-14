//! Muestra la línea de la barra en la terminal, con los mismos módulos que usa
//! la extensión. Sirve para verificar que los datos salen bien sin reiniciar la
//! sesión:
//!
//!   gjs -m tools/live.js --once   # una sola muestra, ya estabilizada
//!   gjs -m tools/live.js          # imprime la línea cada 2 s
//!
//! Los iconos son de Nerd Fonts: en una terminal con «Hack Nerd Font» se ven
//! igual que en la barra.

import System from 'system';
import GLib from 'gi://GLib';

import * as metrics from '../extension/lib/metrics.js';
import {readFile, readGpu, readHwmonCpuTemps} from '../extension/lib/system.js';

// La primera muestra no tiene con qué comparar: CPU y red necesitan dos.
const once = System.programArgs.includes('--once');
const loop = new GLib.MainLoop(null, false);

let cpu = null;
let net = null;
let sampledAt = null;
let gpu = null;

function tick(report) {
    const now = GLib.get_monotonic_time() / 1e6;
    const currentCpu = metrics.parseCpuStat(readFile('/proc/stat'));
    const currentNet = metrics.parseNetDev(readFile('/proc/net/dev'));
    const elapsed = sampledAt === null ? 0 : now - sampledAt;

    readGpu(null, output => {
        gpu = metrics.parseNvidiaSmi(output);
    });

    if (report) {
        print(metrics.formatLine({
            cpu: metrics.cpuPercent(cpu, currentCpu),
            memory: metrics.parseMeminfo(readFile('/proc/meminfo')),
            gpu,
            cpuTemp: metrics.pickCpuTemp(readHwmonCpuTemps()),
            net: elapsed > 0 ? metrics.rates(net, currentNet, elapsed) : null,
        }));
    }

    cpu = currentCpu;
    net = currentNet;
    sampledAt = now;
}

tick(false);

if (once) {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
        tick(true);
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
            loop.quit();
            return GLib.SOURCE_REMOVE;
        });
        return GLib.SOURCE_REMOVE;
    });
} else {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => {
        tick(true);
        return GLib.SOURCE_CONTINUE;
    });
}

loop.run();
