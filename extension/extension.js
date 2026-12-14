//! Extensión del shell: CPU, RAM, GPU, VRAM, temperaturas y red en la barra
//! superior, siempre visibles.
//!
//! Todo sale de archivos del kernel (`/proc/stat`, `/proc/meminfo`,
//! `/proc/net/dev`, `hwmon`) más `nvidia-smi` para la placa. No hay daemon: el
//! propio shell muestrea cada dos segundos mientras la extensión está activa.
//!
//! Los iconos son de Nerd Fonts, así que la etiqueta fija «Hack Nerd Font» en
//! lib/indicator.js.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {MonitorIndicator} from './lib/indicator.js';
import * as metrics from './lib/metrics.js';
import {readFile, readGpu, readHwmonCpuTemps} from './lib/system.js';

const INTERVAL_MS = 2000;

export default class MonitorBarExtension extends Extension {
    enable() {
        this._indicator = new MonitorIndicator();
        // Caja izquierda, después de «Actividades».
        Main.panel.addToStatusArea(this.uuid, this._indicator, 1, 'left');

        this._cancellable = new Gio.Cancellable();
        this._cpu = null;
        this._gpu = null;
        this._gpuPending = null;
        this._enabled = true;

        this._tick();
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, INTERVAL_MS, () => {
            this._tick();
            return GLib.SOURCE_CONTINUE;
        });
    }

    disable() {
        this._enabled = false;

        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = null;
        }

        this._cancellable?.cancel();
        this._cancellable = null;
        this._gpuPending = null;

        this._indicator?.destroy();
        this._indicator = null;
    }

    _tick() {
        if (!this._enabled)
            return;

        const cpu = metrics.parseCpuStat(readFile('/proc/stat'));

        // La GPU se consulta aparte: si la anterior sigue en vuelo, se usa la
        // última lectura en vez de encadenar procesos de nvidia-smi.
        if (!this._gpuPending)
            this._queryGpu();

        this._indicator?.setText(metrics.formatLine({
            cpu: metrics.cpuPercent(this._cpu, cpu),
            memory: metrics.parseMeminfo(readFile('/proc/meminfo')),
            gpu: this._gpu,
            cpuTemp: metrics.pickCpuTemp(readHwmonCpuTemps()),
        }));

        this._cpu = cpu;
    }

    _queryGpu() {
        this._gpuPending = readGpu(this._cancellable, output => {
            this._gpuPending = null;
            if (!this._enabled)
                return;

            // Una placa sin soporte deja `null` y la GPU simplemente no aparece.
            this._gpu = metrics.parseNvidiaSmi(output);
        });
    }
}
