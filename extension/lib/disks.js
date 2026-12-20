/** Espacio y actividad de los volúmenes locales. El reloj lo lleva la extensión. */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {readFile} from './system.js';

const MOUNTINFO = '/proc/self/mountinfo';
const SPACE_FIELDS = ['filesystem::size', 'filesystem::free', 'filesystem::used'];

function localVolumes(text) {
    const volumes = new Map();
    for (const line of text.split('\n')) {
        const [head, tail] = line.split(' - ');
        if (!tail)
            continue;
        const [id, , device, root, path] = head.split(' ');
        const [type, source] = tail.split(' ');
        if (!/^\d+$/.test(id) || !/^\d+:\d+$/.test(device) || !root?.startsWith('/') ||
            !path?.startsWith('/') || !source?.startsWith('/dev/'))
            continue;

        // Btrfs y fuseblk pueden asignar un número virtual a un volumen de bloques.
        const anonymous = device.startsWith('0:');
        if (anonymous && type !== 'btrfs' && type !== 'fuseblk')
            continue;
        if (device.startsWith('7:') || type === 'squashfs' ||
            /^\/dev\/(?:loop|z?ram|nbd|rbd)\d/.test(source))
            continue;

        // Un solo punto por dispositivo, incluso con bind mounts o subvolúmenes
        // Btrfs de distinto minor. Preferir / y luego el montaje completo.
        const key = anonymous ? source : device;
        const priority = path === '/' ? 0 : root === '/' ? 1 : 2;
        const previous = volumes.get(key);
        if (previous && previous.priority <= priority)
            continue;
        const mount = path.replace(/\\(040|011|012|134)/g, (_, octal) =>
            String.fromCharCode(parseInt(octal, 8)));
        volumes.set(key, {mount, device, line, priority});
    }
    return [...volumes.values()].sort((a, b) => a.priority - b.priority);
}

function deviceCounters(text, micros) {
    const devices = new Map();
    for (const line of text.split('\n')) {
        const fields = line.trim().split(/\s+/);
        const read = Number(fields[5]);
        const write = Number(fields[9]);
        if (!Number.isSafeInteger(read) || read < 0 || !Number.isSafeInteger(write) || write < 0)
            continue;
        devices.set(`${fields[0]}:${fields[1]}`, {name: fields[2], read, write, micros});
    }
    return devices;
}

function rates(before, after) {
    if (!before || !after || before.name !== after.name || after.micros <= before.micros ||
        after.read < before.read || after.write < before.write)
        return {readBps: null, writeBps: null};

    // diskstats cuenta sectores de 512 bytes, incluso en discos de sectores físicos de 4 KiB.
    const seconds = (after.micros - before.micros) / 1e6;
    return {
        readBps: (after.read - before.read) * 512 / seconds,
        writeBps: (after.write - before.write) * 512 / seconds,
    };
}

function filesystemInfo(file, cancellable) {
    return new Promise((resolve, reject) => {
        file.query_filesystem_info_async(SPACE_FIELDS.join(','), GLib.PRIORITY_DEFAULT,
            cancellable, (source, result) => {
                try {
                    resolve(source.query_filesystem_info_finish(result));
                } catch (error) {
                    reject(error);
                }
            });
    });
}

export class DiskSampler {
    constructor({read = readFile, now = GLib.get_monotonic_time, fileForPath = Gio.File.new_for_path} = {}) {
        this._read = read;
        this._now = now;
        this._fileForPath = fileForPath;
        this._active = null;
        this._previous = new Map();
    }

    async _space(mount, cancellable) {
        try {
            const info = await filesystemInfo(this._fileForPath(mount), cancellable);
            if (!SPACE_FIELDS.every(field => info.has_attribute(field)))
                return null;
            // Los bloques reservados no son espacio usado ni libre para el usuario.
            const [total, free, used] = SPACE_FIELDS.map(field => info.get_attribute_uint64(field));
            if (!total || free + used > total)
                return null;
            return {total, free, used};
        } catch {
            return null;
        }
    }

    /** Una entrega por lote. Si la consulta anterior sigue en curso, omite este tick. */
    async refresh(onResult) {
        if (this._active)
            return;
        const batch = new Gio.Cancellable();
        this._active = batch;
        const volumes = localVolumes(this._read(MOUNTINFO));
        const counters = deviceCounters(this._read('/proc/diskstats'), this._now());
        const spaces = await Promise.all(volumes.map(({mount}) => this._space(mount, batch)));
        if (this._active !== batch)
            return;

        // Tras un desmontaje, Gio podría haber leído el sistema de archivos padre.
        // La línea incluye el ID del montaje: tampoco reutilizamos su base al remontar.
        const mounted = new Set(this._read(MOUNTINFO).split('\n'));
        const next = new Map();
        const rows = [];
        for (const [index, {mount, device, line}] of volumes.entries()) {
            if (!spaces[index] || !mounted.has(line))
                continue;
            const current = counters.get(device);
            rows.push({mount, ...spaces[index], ...rates(this._previous.get(line), current)});
            if (current)
                next.set(line, current);
        }
        this._previous = next;
        this._active = null;
        onResult(rows);
    }

    stop() {
        const batch = this._active;
        this._active = null;
        this._previous.clear();
        batch?.cancel();
    }
}
