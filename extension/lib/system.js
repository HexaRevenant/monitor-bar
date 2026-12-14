/** Lectura del sistema: `/proc`, `hwmon` y `nvidia-smi`.
 *
 *  Sin daemon ni permisos especiales: son archivos del kernel y un comando que
 *  ya está instalado con el driver de NVIDIA. La GPU se consulta en segundo
 *  plano porque `nvidia-smi` es un proceso aparte.
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

/** Controladores de `hwmon` que exponen la temperatura del procesador. */
const CPU_DRIVERS = ['coretemp', 'k10temp', 'zenpower', 'cpu_thermal'];

const NVIDIA_ARGV = [
    'nvidia-smi',
    '--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu',
    '--format=csv,noheader,nounits',
];

/** Contenido de un archivo, o `''` si no existe o no se puede leer. */
export function readFile(path) {
    try {
        const [, bytes] = GLib.file_get_contents(path);
        return new TextDecoder().decode(bytes);
    } catch {
        return '';
    }
}

/** Entradas de `<base>/<hwmon>/` como [{name, label, celsius}]. */
export function readHwmonCpuTemps(base = '/sys/class/hwmon') {
    const readings = [];
    const dir = GLib.Dir.open(base, 0);

    try {
        for (let name = dir.read_name(); name; name = dir.read_name()) {
            const root = `${base}/${name}`;
            const driver = readFile(`${root}/name`).trim();
            if (!CPU_DRIVERS.some(candidate => driver.startsWith(candidate)))
                continue;

            for (let index = 1; index <= 64; index++) {
                const raw = readFile(`${root}/temp${index}_input`).trim();
                if (raw === '')
                    continue;

                const celsius = Number(raw) / 1000;
                if (!Number.isFinite(celsius))
                    continue;

                readings.push({label: readFile(`${root}/temp${index}_label`).trim(), celsius});
            }
        }
    } finally {
        dir.close();
    }

    return readings;
}

/** Consulta la GPU sin bloquear el shell. El callback recibe la salida cruda. */
export function readGpu(cancellable, callback) {
    let subprocess;
    try {
        subprocess = Gio.Subprocess.new(NVIDIA_ARGV,
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    } catch {
        callback(null);
        return null;
    }

    subprocess.communicate_utf8_async(null, cancellable, (process, result) => {
        try {
            const [, stdout] = process.communicate_utf8_finish(result);
            callback(stdout);
        } catch {
            callback(null);
        }
    });

    return subprocess;
}
