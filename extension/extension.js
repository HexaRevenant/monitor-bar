//! Extensión del shell: CPU, RAM, GPU, VRAM, temperaturas y red en la barra
//! superior, visibles por defecto y configurables desde Preferencias.
//!
//! Todo sale de archivos del kernel (`/proc/stat`, `/proc/meminfo`,
//! `/proc/net/dev`, `hwmon`) más `nvidia-smi` para la placa. No hay daemon: el
//! propio shell muestrea cada cinco segundos mientras la extensión está activa.
//!
//! Los iconos son de Nerd Fonts, así que la etiqueta fija «Hack Nerd Font» en
//! lib/indicator.js.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {readDetailPreferences} from './lib/detailPreferences.js';
import {DiskSampler} from './lib/disks.js';
import {MonitorIndicator} from './lib/indicator.js';
import * as metrics from './lib/metrics.js';
import {formatPanelGroups} from './lib/panel.js';
import {readPreferences} from './lib/preferences.js';
import {readFile, readGpu, readHwmonCpuTemps} from './lib/system.js';

// Los editores guardan con varios eventos seguidos (o con renombrar): se espera
// un instante y se recarga una sola vez.
const STYLESHEET_DEBOUNCE_MS = 200;
const STYLESHEET = 'stylesheet.css';

export default class MonitorBarExtension extends Extension {
    enable() {
        this._indicator = new MonitorIndicator();
        // Caja izquierda, después de «Actividades».
        Main.panel.addToStatusArea(this.uuid, this._indicator, 1, 'left');

        this._cancellable = new Gio.Cancellable();
        this._diskSampler = new DiskSampler();
        this._disks = null;
        this._cpu = null;
        this._gpu = null;
        this._gpuPending = null;
        this._net = null;
        this._netSampledAt = null;
        this._sample = null;
        this._rates = null;
        this._settings = this._loadSettings();
        this._settingsChangedId = this._settings?.connect('changed', () => {
            const previous = this._options;
            this._options = readDetailPreferences(this._settings);
            if (this._options.intervalSeconds !== previous.intervalSeconds)
                this._schedule();
            // Redibujar no equivale a tomar otra muestra.
            this._render();
        });
        this._options = readDetailPreferences(this._settings);
        this._enabled = true;

        this._tick();
        this._schedule();
        this._watchStylesheet();
        this._startMeasure();
    }

    _schedule() {
        if (this._timer)
            GLib.source_remove(this._timer);
        const intervalMs = this._options.intervalSeconds * 1000;
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, intervalMs, () => {
            this._tick();
            return GLib.SOURCE_CONTINUE;
        });
    }

    /** Hook de medición para `test/vivo.sh`: sin `MONITOR_BAR_MEDIDA` en el
     *  entorno no hace nada. Sirve para comprobar desde afuera que el CSS
     *  recargado cambió el ancho de los separadores. */
    _startMeasure() {
        if (!GLib.getenv('MONITOR_BAR_MEDIDA'))
            return;

        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
            if (!this._enabled || !this._indicator)
                return GLib.SOURCE_REMOVE;

            const children = (this._indicator._box?.get_children() ?? [])
                .map(child => `${child.style_class}=${Math.round(child.width)}`)
                .join(' ');
            printerr(`monitor-bar-medida ${children}`);
            return GLib.SOURCE_CONTINUE;
        });
    }

    disable() {
        this._enabled = false;
        this._diskSampler?.stop();
        this._diskSampler = null;
        this._disks = null;

        if (this._settings && this._settingsChangedId) {
            this._settings.disconnect(this._settingsChangedId);
        }
        this._settingsChangedId = 0;
        this._settings = null;
        this._options = null;
        this._sample = null;
        this._rates = null;
        this._cpu = null;
        this._gpu = null;

        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = null;
        }

        this._cancellable?.cancel();
        this._cancellable = null;
        this._gpuPending = null;
        this._net = null;
        this._netSampledAt = null;

        this._stylesheetMonitor?.cancel();
        this._stylesheetMonitor = null;
        this._stylesheet = null;

        if (this._fallbackStylesheet) {
            try {
                St.ThemeContext.get_for_stage(global.stage).get_theme()
                    .unload_stylesheet(this._fallbackStylesheet);
            } catch {
                // El tema pudo haberlo descartado ya.
            }
            try {
                this._fallbackStylesheet.delete(null);
            } catch {
                // Queda en el runtime dir de la sesión.
            }
            this._fallbackStylesheet = null;
        }

        if (this._stylesheetTimeout) {
            GLib.source_remove(this._stylesheetTimeout);
            this._stylesheetTimeout = null;
        }

        this._indicator?.destroy();
        this._indicator = null;
    }

    _tick() {
        if (!this._enabled)
            return;

        const now = GLib.get_monotonic_time() / 1e6;
        const cpu = metrics.parseCpuStat(readFile('/proc/stat'));
        const currentNet = metrics.parseNetDev(readFile('/proc/net/dev'));
        const elapsed = this._netSampledAt === null
            ? 0 : now - this._netSampledAt;

        // La GPU se consulta aparte: si la anterior sigue en vuelo, se usa la
        // última lectura en vez de encadenar procesos de nvidia-smi.
        if (!this._gpuPending)
            this._queryGpu();

        const sample = {
            sampledAt: now,
            cpu: metrics.cpuPercent(this._cpu, cpu),
            memory: metrics.parseMeminfo(readFile('/proc/meminfo')),
            gpu: this._gpu,
            cpuTemp: metrics.pickCpuTemp(readHwmonCpuTemps()),
        };
        this._sample = sample;
        this._rates = elapsed > 0
            ? metrics.rates(this._net, currentNet, elapsed) : null;
        this._disks = null;
        this._render();

        // El espacio pertenece a esta muestra, aunque Gio termine más tarde.
        this._diskSampler.refresh(disks => {
            if (this._sample !== sample)
                return;
            this._disks = disks;
            this._render();
        });

        this._cpu = cpu;
        this._net = currentNet;
        this._netSampledAt = now;
    }

    /** Sin caché compilada el panel sigue con los valores por defecto. */
    _loadSettings() {
        try {
            return this.getSettings();
        } catch {
            return null;
        }
    }

    _render() {
        if (!this._enabled || !this._indicator)
            return;

        const preferences = readPreferences(this._settings);
        this._indicator.setGroups(
            formatPanelGroups(this._sample, this._rates, preferences));
        this._indicator.setDetails(this._sample, this._rates, preferences, this._disks, this._options);
    }

    /** El aspecto vive en stylesheet.css, que el shell carga al activar la
     *  extensión. Acá se vuelve a cargar cuando el archivo cambia, así que
     *  mover el aire, el color del separador o el tamaño de fuente no pide
     *  cerrar sesión. El JavaScript sí lo pide: el shell importa los módulos
     *  una sola vez por sesión.
     *
     *  Se vigila el directorio y no el archivo porque un editor que guarda con
     *  renombrar (vim, sed -i) deja muerto el monitor del archivo. */
    _watchStylesheet() {
        const file = this.dir.get_child(STYLESHEET);
        if (!file.query_exists(null))
            return;

        this._stylesheet = file;
        // La copia de lo último que cargó bien: es lo que se repone si un
        // guardado viene roto.
        try {
            const [ok, bytes] = GLib.file_get_contents(file.get_path());
            if (ok)
                this._lastGood = bytes;
        } catch {
            // Sin copia previa: si el primer guardado es inválido no hay qué reponer.
        }
        try {
            this._stylesheetMonitor = this.dir.monitor_directory(
                Gio.FileMonitorFlags.WATCH_MOVES, null);
        } catch (e) {
            // Sin monitor no hay recarga en caliente, pero la barra anda igual:
            // vigilar el archivo es opcional y no puede tumbar la activación.
            logError(e, 'monitor-bar: no se pudo vigilar stylesheet.css');
            this._stylesheet = null;
            return;
        }
        this._stylesheetMonitor.connect('changed', (_monitor, file, otherFile) => {
            // Los editores guardan con renombrar: el evento puede traer el
            // temporal en `file` y el nombre real en `otherFile`.
            const touched = [file, otherFile]
                .filter(Boolean)
                .map(changed => changed.get_basename());
            if (touched.includes(STYLESHEET))
                this._queueStylesheetReload();
        });
    }

    _queueStylesheetReload() {
        if (this._stylesheetTimeout)
            GLib.source_remove(this._stylesheetTimeout);

        this._stylesheetTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT,
            STYLESHEET_DEBOUNCE_MS, () => {
                this._stylesheetTimeout = null;
                this._reloadStylesheet();
                return GLib.SOURCE_REMOVE;
            });
    }

    /** Recarga stylesheet.css y, si el archivo tiene un error de sintaxis, repone
     *  el último contenido válido: un typo no puede dejar la barra sin estilo. */
    _reloadStylesheet() {
        if (!this._stylesheet)
            return;

        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();

        let bytes = null;
        try {
            const [ok, contents] = GLib.file_get_contents(this._stylesheet.get_path());
            if (ok)
                bytes = contents;
        } catch (e) {
            logError(e, 'monitor-bar: no se pudo leer stylesheet.css');
            return;
        }

        try {
            theme.unload_stylesheet(this._stylesheet);
        } catch {
            // No estaba cargado.
        }

        try {
            theme.load_stylesheet(this._stylesheet);
            this._lastGood = bytes;
            // Si había una hoja de repuesto cargada, se desmonta: quedó vieja.
            this._unloadFallback(theme);
        } catch (e) {
            logError(e, 'monitor-bar: stylesheet.css tiene un error; se repone el último bueno');
            this._restoreLastGood(theme);
        }

        // Los labels ya creados no se reestilan solos: se rehacen.
        this._indicator?.refresh();
    }

    /** Repone el último CSS que sí cargó, desde el runtime dir de la sesión. */
    _restoreLastGood(theme) {
        const runtime = GLib.get_user_runtime_dir();
        if (!this._lastGood || !runtime)
            return;

        const file = Gio.File.new_for_path(GLib.build_filenamev([
            runtime, 'monitor-bar-ultimo-bueno.css']));

        try {
            file.replace_contents(this._lastGood, null, false,
                Gio.FileCreateFlags.REPLACE_DESTINATION, null);
            theme.load_stylesheet(file);
            // Se registra: si no, queda cargada para siempre, incluso después
            // de desactivar la extensión.
            this._fallbackStylesheet = file;
        } catch (e) {
            logError(e, 'monitor-bar: no se pudo reponer el CSS anterior');
        }
    }

    _unloadFallback(theme) {
        if (!this._fallbackStylesheet)
            return;

        try {
            theme.unload_stylesheet(this._fallbackStylesheet);
        } catch {
            // Ya no estaba cargada.
        }

        try {
            this._fallbackStylesheet.delete(null);
        } catch {
            // Queda en el runtime dir de la sesión.
        }

        this._fallbackStylesheet = null;
    }

    _queryGpu() {        this._gpuPending = readGpu(this._cancellable, output => {
            this._gpuPending = null;
            if (!this._enabled)
                return;

            // Una placa sin soporte deja `null` y la GPU simplemente no aparece.
            this._gpu = metrics.parseNvidiaSmi(output);
        });
    }
}
