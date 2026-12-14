#!/usr/bin/env gjs -m
//! Medidor como aplicación: ventana chica, siempre arriba, con la misma línea
//! que dibuja la extensión de la barra.
//!
//!   gjs -m app.js          # la ventana
//!   gjs -m app.js --once   # imprime una línea y sale
//!
//! Reusa `../extension/lib/metrics.js` y `system.js`, así que el parseo y el
//! formato son los mismos que están cubiertos por test/metrics.test.js.
//!
//! Una app no puede escribir en la barra de GNOME: en Wayland el único canal en
//! caliente es el indicador de bandeja, y ese solo dibuja un ícono. Por eso esto
//! es una ventana flotante, que se abre al instante y no pide reiniciar nada.

import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk?version=3.0';
import Gtk from 'gi://Gtk?version=3.0';

import * as metrics from './extension/lib/metrics.js';
import {readFile, readGpu, readHwmonCpuTemps} from './extension/lib/system.js';

const INTERVAL_MS = 2000;
const DEBUG = ARGV.includes('--debug');

function log(...parts) {
    if (DEBUG)
        printerr('[monitor] ' + parts.join(' '));
}

Gtk.init(null);

const CSS = `
window { background-color: rgba(0, 0, 0, 0.9); border-radius: 8px; border: 1px solid #777777; }
label {
    color: #ffffff;
    font-family: "Hack Nerd Font", "Symbols Nerd Font", monospace;
    font-size: 16px;
    padding: 10px 14px;
}`;

const state = {cpu: null, gpu: null, pending: false};

function sample() {
    const cpu = metrics.parseCpuStat(readFile('/proc/stat'));

    if (!state.pending) {
        state.pending = true;
        readGpu(null, output => {
            state.pending = false;
            state.gpu = metrics.parseNvidiaSmi(output);
        });
    }

    const line = metrics.formatLine({
        cpu: metrics.cpuPercent(state.cpu, cpu),
        memory: metrics.parseMeminfo(readFile('/proc/meminfo')),
        gpu: state.gpu,
        cpuTemp: metrics.pickCpuTemp(readHwmonCpuTemps()),
    });

    state.cpu = cpu;
    return line;
}

if (ARGV.includes('--once')) {
    sample();
    const loop = new GLib.MainLoop(null, false);
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
        print(sample());
        loop.quit();
        return GLib.SOURCE_REMOVE;
    });
    loop.run();
} else {
    const provider = new Gtk.CssProvider();
    provider.load_from_data(CSS);
    Gtk.StyleContext.add_provider_for_screen(
        Gdk.Screen.get_default(), provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

    const window = new Gtk.Window({type: Gtk.WindowType.TOPLEVEL});
    window.set_title('Monitor');
    window.set_decorated(false);
    window.set_resizable(false);
    window.connect('destroy', () => Gtk.main_quit());

    const label = new Gtk.Label({label: '…'});
    window.add(label);

    window.show_all();
    window.present();
    log('display', String(Gdk.Display.get_default()?.get_name()));

    // Wayland no permite posicionar ventanas: si el compositor no acepta el
    // pedido, la ventana se queda donde la puso y se arrastra a mano una vez.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
        const [width, height] = window.get_size();
        log('ventana', width + 'x' + height, 'visible=' + window.get_visible());
        return GLib.SOURCE_REMOVE;
    });

    sample();
    label.set_text(sample());
    print('ventana abierta: ' + label.get_text());
    print('Ctrl-C en esta terminal para cerrarla.');
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, INTERVAL_MS, () => {
        const text = sample();
        label.set_text(text);
        log('tick', text);
        return GLib.SOURCE_CONTINUE;
    });

    Gtk.main();
}
