//! Muestreo de discos sin leer /proc ni consultar los montajes del equipo.
//! Se ejecuta fuera del shell: gjs -m test/disks.test.js

import Gio from 'gi://Gio';
import System from 'system';

import {DiskSampler} from '../extension/lib/disks.js';

let failures = 0;
let total = 0;

function equal(name, actual, expected) {
    total++;
    const encode = value => JSON.stringify(value, (_, item) =>
        typeof item === 'number' && !Number.isFinite(item) ? String(item) : item);
    if (encode(actual) === encode(expected))
        return;
    failures++;
    printerr(`FAIL ${name}: esperaba ${encode(expected)}, obtuve ${encode(actual)}`);
}

const ROOT = '36 1 253:2 / / rw shared:1 - ext4 /dev/mapper/vg-root rw';
const DATA = '37 36 259:3 / /media/Mis\\040datos\\134hoy rw - xfs /dev/nvme0n1p3 rw';
const DATA_PATH = '/media/Mis datos\\hoy';

function info(totalBytes = 1000, free = 190, used = 750) {
    const result = new Gio.FileInfo();
    result.set_attribute_uint64('filesystem::size', totalBytes);
    result.set_attribute_uint64('filesystem::free', free);
    if (used !== null)
        result.set_attribute_uint64('filesystem::used', used);
    return result;
}

function row(mount, readBps = null, writeBps = null) {
    return {mount, total: 1000, free: 190, used: 750, readBps, writeBps};
}

function counters(read, write, name = 'dm-2') {
    return ` 253  2 ${name} 6 7 ${read} 9 10 11 ${write} 13 0 15 16`;
}

// Cada consulta de Gio queda pendiente hasta que la prueba entrega su resultado.
function fixture(mounts = ROOT) {
    const io = {mounts, stats: '', micros: 1e6, pending: [], batches: []};
    const sampler = new DiskSampler({
        read: path => ({'/proc/self/mountinfo': io.mounts, '/proc/diskstats': io.stats})[path],
        now: () => io.micros,
        fileForPath: mount => ({
            query_filesystem_info_async(attributes, priority, cancellable, callback) {
                io.pending.push({mount, cancellable, finish: result => callback(this, result)});
            },
            query_filesystem_info_finish(result) {
                if (result instanceof Error)
                    throw result;
                return result;
            },
        }),
    });
    io.start = () => sampler.refresh(rows => io.batches.push(rows));
    io.stop = () => sampler.stop();
    io.sample = async () => {
        const task = io.start();
        for (const request of io.pending.splice(0))
            request.finish(info());
        await task;
        return io.batches.at(-1);
    };
    return io;
}

{
    const io = fixture([
        '35 36 253:2 /etc /copia rw - ext4 /dev/dm-2 rw', ROOT, DATA,
        '38 36 259:3 /docs /documentos rw - xfs /dev/nvme0n1p3 rw',
        '39 36 0:28 /@home /home rw - btrfs /dev/sda2 rw,subvol=/@home',
        '40 36 0:29 /@log /var/log rw - btrfs /dev/sda2 rw,subvol=/@log',
        '41 36 0:31 / /run rw - tmpfs tmpfs rw',
        '42 36 0:32 / /red rw - nfs4 servidor:/docs rw',
        '43 36 0:33 / /remoto rw - fuse.sshfs /dev/fuse rw',
        '44 36 7:0 / /snap/app/1 ro - squashfs /dev/loop0 ro',
        '45 36 7:1 / /imagen ro - ext4 /dev/loop1 ro',
        '46 36 252:0 / /ram rw - ext4 /dev/zram0 rw',
        'línea incompleta',
    ].join('\n'));
    io.stats = counters(200, 40);
    const task = io.start();
    equal('solo se consultan volúmenes locales distintos, con rutas decodificadas',
        io.pending.map(request => request.mount), ['/', DATA_PATH, '/home']);
    equal('no publica antes de recibir el espacio', io.batches, []);
    for (const {mount, finish} of io.pending.reverse())
        finish(mount === DATA_PATH ? info(2000, 0, 1980) : info());
    await task;
    equal('una entrega en orden, sin sumar la reserva al uso ni inventar tasas', io.batches,
        [[row('/'), {...row(DATA_PATH), total: 2000, free: 0, used: 1980}, row('/home')]]);
}

{
    const io = fixture(`${ROOT}\n${DATA}`);
    io.stats = [counters(100, 20), '259 0 nvme0n1 1 0 100 1 2 0 300 1 0 2 4',
        '259 3 nvme0n1p3 5 0 30 1 2 0 40 1 0 2 4'].join('\n');
    const first = io.start();
    io.micros += 1e6;
    for (const request of io.pending.splice(0))
        request.finish(info());
    await first;
    io.micros += 1.5e6;
    io.stats = [counters(120, 25), '259 0 nvme0n1 1 0 9000 1 2 0 8000 1 0 2 4',
        '259 3 nvme0n1p3 5 0 30 1 2 0 65 1 0 2 4'].join('\n');
    equal('sectores de cada dispositivo × 512 en 2,5 s entre lecturas, no entre respuestas',
        await io.sample(), [row('/', 4096, 1024), row(DATA_PATH, 0, 5120)]);
    io.micros += 5e6;
    io.stats = '259 0 nvme0n1 1 0 9900 1 2 0 8100 1 0 2 4';
    equal('sin coincidencia exacta no usa el disco padre', await io.sample(), [row('/'), row(DATA_PATH)]);
}

{
    const io = fixture();
    for (const [name, stats, read = null, write = null] of [
        ['primera lectura', counters(800, 100)],
        ['reinicio de un contador', counters(2, 105)],
        ['recuperación tras el reinicio', counters(3, 107), 512, 1024],
        ['contadores incompletos', '253 2 dm-2 1 0 400 1 1 0'],
        ['reaparición sin base anterior', counters(500, 900)],
        ['otro dispositivo con el mismo major:minor', counters(600, 950, 'dm-7')],
    ]) {
        io.micros += 1e6;
        io.stats = stats;
        equal(name, await io.sample(), [row('/', read, write)]);
    }
    io.mounts = ROOT.replace('36 1', '70 1');
    io.micros += 1e6;
    io.stats = counters(700, 1000, 'dm-7');
    equal('remontar el volumen invalida la base', await io.sample(), [row('/')]);
    io.stats = counters(800, 1100, 'dm-7');
    equal('sin tiempo transcurrido no divide por cero', await io.sample(), [row('/')]);
}

{
    const io = fixture([ROOT, DATA, '38 36 8:1 / /error rw - ext4 /dev/sda1 rw',
        '39 36 8:2 / /parcial rw - ext4 /dev/sda2 rw'].join('\n'));
    const task = io.start();
    io.mounts = io.mounts.replace(DATA, '');
    for (const {mount, finish} of io.pending.splice(0)) {
        if (mount === '/error')
            finish(new Error('no disponible'));
        else
            finish(mount === '/parcial' ? info(1000, 190, null) : info());
    }
    await task;
    equal('un desmontaje durante la consulta, un error y un campo ausente no ocultan la raíz',
        io.batches, [[row('/')]]);
    io.mounts = '';
    await io.sample();
    equal('sin montajes se entrega una lista vacía', io.batches, [[row('/')], []]);
}

{
    const io = fixture();
    io.stats = counters(10, 20);
    await io.sample();
    io.micros += 5e6;
    io.stats = counters(20, 30);
    const closing = io.start();
    const delayed = io.pending.splice(0);
    const overlap = io.start();
    equal('un tick durante la consulta no abre otro lote', io.pending.length, 0);
    io.stop();
    equal('cerrar cancela la consulta', delayed.map(q => q.cancellable.is_cancelled()), [true]);
    io.micros += 5e6;
    io.stats = counters(30, 40);
    const reopened = io.start();
    for (const request of delayed)
        request.finish(info());
    await closing;
    equal('la respuesta antigua no se publica', io.batches, [[row('/')]]);
    const another = io.start();
    equal('la respuesta antigua tampoco libera el lote nuevo', io.pending.length, 1);
    for (const request of io.pending.splice(0))
        request.finish(info());
    await Promise.all([reopened, overlap, another]);
    equal('reabrir comienza sin tasas', io.batches, [[row('/')], [row('/')]]);
    io.micros += 5e6;
    io.stats = counters(35, 50);
    equal('solo se usa la base posterior a la apertura', await io.sample(), [row('/', 512, 1024)]);
}

printerr(`${total - failures}/${total} comprobaciones OK`);
System.exit(failures === 0 ? 0 : 1);
