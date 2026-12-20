/** Vistas alternativas del desplegable: resumen visual y detalle compacto.
 *  No abren el menú ni muestrean: reciben las filas ya filtradas y actualizan
 *  sus actores sin rehacer el árbol en cada tick. */

import Cairo from 'cairo';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {paintValue} from './alerts.js';
import {
    capacityDetail,
    meterFraction,
    networkDetail,
    readingLimits,
    readingNowSub,
    readingTitle,
} from './details.js';

const READING_KEYS = ['cpu', 'cpuTemp', 'ram', 'gpu', 'gpuTemp', 'vram', 'down', 'up'];
const DISK_ICON = '\u{f02ca}';

function column(styleClass = '') {
    const box = new St.BoxLayout({style_class: styleClass});
    // St.BoxLayout pasó de vertical a orientation en GNOME 48.
    if ('orientation' in box)
        box.orientation = Clutter.Orientation.VERTICAL;
    else
        box.vertical = true;
    return box;
}

function horizontal(styleClass = '') {
    return new St.BoxLayout({style_class: styleClass});
}

function label(styleClass, text = '') {
    return new St.Label({style_class: styleClass, text, y_align: Clutter.ActorAlign.CENTER});
}

function caption(styleClass) {
    const actor = label(styleClass);
    actor.clutter_text.single_line_mode = false;
    actor.clutter_text.line_wrap = true;
    actor.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    actor.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return actor;
}

function valueLabel(makeValueLabel, styleClass) {
    const actor = makeValueLabel(styleClass);
    actor.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return actor;
}

function alignRight(actor) {
    actor.x_align = Clutter.ActorAlign.END;
    actor.clutter_text.alignment = Pango.Alignment.RIGHT;
    return actor;
}

function setStyleClass(actor, styleClass) {
    if (actor.style_class !== styleClass)
        actor.style_class = styleClass;
}

function setIcon(iconLabel, row) {
    const icon = typeof row.icon === 'string' ? row.icon : '';
    iconLabel.visible = Boolean(icon);
    iconLabel.text = icon;
}

function roundedRect(cr, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    if (r <= 0) {
        cr.rectangle(x, y, width, height);
        return;
    }
    cr.newSubPath();
    cr.arc(x + width - r, y + r, r, -Math.PI / 2, 0);
    cr.arc(x + width - r, y + height - r, r, 0, Math.PI / 2);
    cr.arc(x + r, y + height - r, r, Math.PI / 2, Math.PI);
    cr.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
    cr.closePath();
}

class Meter {
    constructor() {
        this._fraction = 0;
        this.area = new St.DrawingArea({
            style_class: 'monitor-bar-alt-meter',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.area.x_expand = true;
        this.area.connect('repaint', area => this._draw(area));
    }

    update(row) {
        const fraction = meterFraction(row);
        if (fraction === this._fraction)
            return;
        this._fraction = fraction;
        this.area.queue_repaint();
    }

    _draw(area) {
        const [width, height] = area.get_surface_size();
        if (width <= 0 || height <= 0)
            return;

        const cr = area.get_context();
        try {
            roundedRect(cr, 0, 0, width, height, height / 2);
            cr.setSourceRGBA(1, 1, 1, 0.16);
            cr.fill();

            if (this._fraction > 0) {
                const fill = width * this._fraction;
                roundedRect(cr, 0, 0, fill, height, Math.min(height / 2, fill / 2));
                cr.setSourceRGBA(0.933, 0.941, 0.949, 1);
                cr.fill();
            }
        } finally {
            cr.$dispose();
        }
    }
}

function headingBox(title, icon = '') {
    const header = horizontal('monitor-bar-alt-heading-box');
    const iconLabel = label('monitor-bar-alt-heading-icon', icon);
    iconLabel.visible = Boolean(icon);
    header.add_child(iconLabel);
    header.add_child(label('monitor-bar-alt-heading', title));
    return {header, iconLabel};
}

function spacer() {
    return new St.Bin({x_expand: true});
}

class SummaryReadingRow {
    constructor(mode, makeValueLabel) {
        this._icon = label('monitor-bar-alt-icon');
        this._name = label('monitor-bar-alt-name');
        this._state = label('monitor-bar-alt-state');
        this._value = valueLabel(makeValueLabel, {
            usage: 'monitor-bar-alt-value monitor-bar-alt-value-metric',
            temperature: 'monitor-bar-alt-value monitor-bar-alt-value-sub',
            memory: 'monitor-bar-alt-value monitor-bar-alt-value-mem',
        }[mode]);

        const head = horizontal();
        head.add_child(this._icon);
        head.add_child(this._name);
        head.add_child(this._state);
        head.add_child(spacer());
        head.add_child(this._value);

        if (mode === 'temperature') {
            this.actor = head;
            this.actor.style_class = 'monitor-bar-alt-subrow';
        } else {
            this.actor = column(mode === 'memory'
                ? 'monitor-bar-alt-metric monitor-bar-alt-metric-gap'
                : 'monitor-bar-alt-metric');
            this.actor.add_child(head);
            this._meter = new Meter();
            this.actor.add_child(this._meter.area);
            if (mode === 'memory') {
                this._detail = caption('monitor-bar-alt-detail');
                this.actor.add_child(this._detail);
            }
        }
    }

    update(row) {
        this.actor.visible = Boolean(row);
        if (!row)
            return;

        setIcon(this._icon, row);
        this._name.text = row.label;
        const state = row.state && row.state !== 'Normal' ? row.state : '';
        this._state.visible = Boolean(state);
        this._state.text = state;
        paintValue(this._value, row.current);
        if (this._meter)
            this._meter.update(row);
        if (this._detail)
            this._detail.text = capacityDetail(row);
        this.actor.accessible_name = [row.label, this._value.text, state,
            this._detail?.text].filter(Boolean).join(', ');
    }
}

class SummaryNetworkColumn {
    constructor(makeValueLabel) {
        this.actor = column('monitor-bar-alt-col');
        this.actor.style = 'width: 206px;';
        this._name = label('monitor-bar-alt-name');
        this._state = label('monitor-bar-alt-state');
        const head = horizontal();
        head.add_child(this._name);
        head.add_child(this._state);
        this._value = valueLabel(makeValueLabel,
            'monitor-bar-alt-value monitor-bar-alt-value-net');
        this._meter = new Meter();
        this._detail = caption('monitor-bar-alt-detail monitor-bar-alt-net-detail');
        this.actor.add_child(head);
        this.actor.add_child(this._value);
        this.actor.add_child(this._meter.area);
        this.actor.add_child(this._detail);
    }

    update(row) {
        this.actor.visible = Boolean(row);
        if (!row)
            return;

        this._name.text = row.label;
        const state = row.state && row.state !== 'Normal' ? row.state : '';
        this._state.visible = Boolean(state);
        this._state.text = state;
        paintValue(this._value, row.current);
        this._meter.update(row);
        const lines = networkDetail(row);
        this._detail.visible = lines.length > 0;
        this._detail.text = lines.join('\n');
        this.actor.accessible_name = [row.label, this._value.text, state,
            lines.join(', ')].filter(Boolean).join(', ');
    }
}

class VolumeTitle {
    constructor() {
        this.actor = horizontal();
        this.actor.x_expand = true;
        this._icon = label('monitor-bar-alt-icon');
        this._names = horizontal();
        this._names.x_expand = true;
        this._name = caption('monitor-bar-alt-name monitor-bar-alt-volume-name');
        this._mount = label('monitor-bar-alt-mount');
        this._names.add_child(this._name);
        this._names.add_child(this._mount);
        this.actor.add_child(this._icon);
        this.actor.add_child(this._names);
    }

    update(row) {
        const mount = row.mount ?? row.label ?? '';
        const root = mount === '/';
        const name = root ? 'Sistema' : mount;
        setIcon(this._icon, row);
        this._name.text = name;
        this._name.x_expand = !root;
        this._mount.visible = root;
        this._mount.text = root ? '/' : '';
        return root ? `${name} /` : name;
    }
}

class SummaryVolumeCell {
    constructor(makeValueLabel) {
        this.actor = column('monitor-bar-alt-col');
        this.actor.style = 'width: 206px;';
        this._title = new VolumeTitle();
        this._value = valueLabel(makeValueLabel,
            'monitor-bar-alt-value monitor-bar-alt-value-disk');
        const head = horizontal();
        head.add_child(this._title.actor);
        head.add_child(this._value);
        this._meter = new Meter();
        this._detail = caption('monitor-bar-alt-detail');
        this._io = caption('monitor-bar-alt-io');
        this.actor.add_child(head);
        this.actor.add_child(this._meter.area);
        this.actor.add_child(this._detail);
        this.actor.add_child(this._io);
    }

    update(row) {
        this.actor.visible = Boolean(row);
        if (!row)
            return;

        const name = this._title.update(row);
        paintValue(this._value, row.current);
        this._meter.update(row);
        this._detail.text = capacityDetail(row);
        const activity = row.activity ?? '';
        this._io.visible = Boolean(activity);
        this._io.text = activity;
        this.actor.accessible_name = [name, this._value.text, this._detail.text,
            activity].filter(Boolean).join(', ');
    }
}

class SummaryView {
    constructor(makeValueLabel) {
        this._makeValueLabel = makeValueLabel;
        this.actor = column('monitor-bar-alt monitor-bar-alt-summary');
        this.actor.x_expand = true;
        this._groups = [];
        this._rows = new Map();
        this._columns = new Map();
        this._diskPairs = [];

        this._cpuGroup = this._addReadingGroup('Procesador y memoria', [
            ['cpu', 'usage'], ['cpuTemp', 'temperature'], ['ram', 'memory'],
        ]);
        this._gpuGroup = this._addReadingGroup('Gráfica y VRAM', [
            ['gpu', 'usage'], ['gpuTemp', 'temperature'], ['vram', 'memory'],
        ]);

        const netBox = column('monitor-bar-alt-group');
        const netHeader = headingBox('Red');
        netBox.add_child(netHeader.header);
        this.actor.add_child(netBox);
        this._netGroup = {box: netBox, keys: ['down', 'up'], headerIcon: netHeader.iconLabel};
        this._groups.push(this._netGroup);
        const grid = horizontal();
        for (const key of ['down', 'up']) {
            const col = new SummaryNetworkColumn(makeValueLabel);
            this._columns.set(key, col);
            grid.add_child(col.actor);
        }
        netBox.add_child(grid);

        const disksBox = column('monitor-bar-alt-group');
        const disksHeader = headingBox('Discos', DISK_ICON);
        disksBox.add_child(disksHeader.header);
        this._diskMessage = caption('monitor-bar-alt-detail monitor-bar-alt-disk-message');
        disksBox.add_child(this._diskMessage);
        this.actor.add_child(disksBox);
        this._diskGroup = {box: disksBox, keys: [], headerIcon: disksHeader.iconLabel};
        this._groups.push(this._diskGroup);
    }

    _addReadingGroup(title, specs) {
        const box = column('monitor-bar-alt-group');
        const header = headingBox(title);
        box.add_child(header.header);
        this.actor.add_child(box);
        const group = {box, keys: specs.map(([key]) => key), headerIcon: header.iconLabel};
        this._groups.push(group);
        for (const [key, mode] of specs) {
            const reading = new SummaryReadingRow(mode, this._makeValueLabel);
            this._rows.set(key, reading);
            box.add_child(reading.actor);
        }
        return group;
    }

    update(data) {
        const readings = data?.readings ?? [];
        const volumes = data?.volumes ?? [];
        const diskMessage = data?.diskMessage ?? '';
        const showDisks = data?.showDisks !== false;
        const byKey = new Map(readings.map(row => [row.key, row]));

        for (const [key, reading] of this._rows)
            reading.update(byKey.get(key));
        for (const [key, col] of this._columns)
            col.update(byKey.get(key));

        const bothNet = byKey.has('down') && byKey.has('up');
        setStyleClass(this._columns.get('down').actor, bothNet
            ? 'monitor-bar-alt-col monitor-bar-alt-col-left' : 'monitor-bar-alt-col');
        setStyleClass(this._columns.get('up').actor, bothNet
            ? 'monitor-bar-alt-col monitor-bar-alt-col-right' : 'monitor-bar-alt-col');

        const netRow = byKey.get('down') ?? byKey.get('up');
        const netIcon = netRow?.icon ?? '';
        this._netGroup.headerIcon.visible = Boolean(netIcon);
        this._netGroup.headerIcon.text = netIcon;

        for (const group of [this._cpuGroup, this._gpuGroup, this._netGroup])
            group.box.visible = group.keys.some(key => byKey.has(key));

        const diskVisible = showDisks && (volumes.length > 0 || Boolean(diskMessage));
        this._diskGroup.box.visible = diskVisible;
        if (diskVisible) {
            this._diskMessage.visible = Boolean(diskMessage);
            this._diskMessage.text = diskMessage;
            const count = Math.ceil(volumes.length / 2);
            while (this._diskPairs.length < count) {
                const pair = horizontal();
                const left = new SummaryVolumeCell(this._makeValueLabel);
                const right = new SummaryVolumeCell(this._makeValueLabel);
                left.actor.style_class = 'monitor-bar-alt-col monitor-bar-alt-col-left';
                right.actor.style_class = 'monitor-bar-alt-col monitor-bar-alt-col-right';
                pair.add_child(left.actor);
                pair.add_child(right.actor);
                this._diskGroup.box.add_child(pair);
                this._diskPairs.push({pair, left, right});
            }
            while (this._diskPairs.length > count)
                this._diskPairs.pop().pair.destroy();
            this._diskPairs.forEach(({left, right}, index) => {
                left.update(volumes[index * 2]);
                right.update(volumes[index * 2 + 1]);
            });
        }

        let first = true;
        for (const group of this._groups) {
            if (!group.box.visible)
                continue;
            setStyleClass(group.box, first
                ? 'monitor-bar-alt-group'
                : 'monitor-bar-alt-group monitor-bar-alt-group-top');
            first = false;
        }
    }
}

// Anchos compartidos por las cabeceras y las filas de cada tabla. El
// contenido mide 436 px lógicos; el espacio entre columnas va dentro de la celda.
const METRICS = [104, 124, 124, 84];
const VOLUMES = [97, 117, 106, 116];

function tableRow(widths, children, styleClass = 'monitor-bar-table-row') {
    const row = horizontal(styleClass);
    children.forEach((child, index) => {
        child.x_align = index === 1 ? Clutter.ActorAlign.END : Clutter.ActorAlign.START;
        const cell = new St.Bin({child, style: `width: ${widths[index]}px;`,
            y_align: Clutter.ActorAlign.CENTER});
        row.add_child(cell);
    });
    return row;
}

function tableHeader(widths, names) {
    const cells = names.map(name => label('monitor-bar-table-header', name));
    cells[2].style = 'padding-left: 8px;';
    return tableRow(widths, cells, 'monitor-bar-table-head');
}

class CompactRow {
    constructor(makeValueLabel, disk = false) {
        this._disk = disk;
        const reading = horizontal();
        this._icon = label('monitor-bar-alt-icon');
        this._title = caption('monitor-bar-alt-reading-title');
        reading.add_child(this._icon);
        reading.add_child(this._title);

        const now = column();
        this._value = alignRight(valueLabel(makeValueLabel, 'monitor-bar-alt-value-now'));
        this._sub = alignRight(caption('monitor-bar-table-note'));
        now.add_child(this._value);
        now.add_child(this._sub);
        this._limits = caption('monitor-bar-table-limits');
        this._state = caption('monitor-bar-table-note');
        this.actor = tableRow(disk ? VOLUMES : METRICS,
            [reading, now, this._limits, this._state]);
    }

    update(row) {
        this.actor.visible = Boolean(row);
        if (!row)
            return;
        setIcon(this._icon, row);
        this._title.text = this._disk ? row.label : readingTitle(row);
        paintValue(this._value, row.current);
        this._sub.text = this._disk ? '' : readingNowSub(row);
        this._sub.visible = Boolean(this._sub.text);
        this._limits.text = this._disk
            ? row.sub.replace(' · ', '\n') : readingLimits(row).join('\n');
        this._state.text = this._disk ? row.activity.replace(' · ', '\n') : row.state;
        this.actor.accessible_name = [this._title.text, this._value.text, this._sub.text,
            this._limits.text, this._state.text].filter(Boolean).join(', ');
    }
}

class CompactView {
    constructor(makeValueLabel) {
        this._makeValueLabel = makeValueLabel;
        this.actor = column('monitor-bar-alt');
        this._header = tableHeader(METRICS, ['Lectura', 'Ahora', 'Límites / máximo', 'Estado']);
        this.actor.add_child(this._header);
        this._rows = READING_KEYS.map(key => {
            const reading = new CompactRow(makeValueLabel);
            this.actor.add_child(reading.actor);
            return {key, reading};
        });

        this._disks = column('monitor-bar-table-disks');
        this._disks.add_child(headingBox('Discos', DISK_ICON).header);
        this._diskMessage = caption('monitor-bar-alt-detail monitor-bar-alt-disk-message');
        this._disks.add_child(this._diskMessage);
        this._diskHeader = tableHeader(VOLUMES, ['Volumen', 'Usado / total', 'Libre / uso', 'Actividad']);
        this._disks.add_child(this._diskHeader);
        this.actor.add_child(this._disks);
        this._volumeRows = [];
    }

    update({readings, volumes, diskMessage, showDisks}) {
        const byKey = new Map(readings.map(row => [row.key, row]));
        this._header.visible = readings.length > 0;
        for (const {key, reading} of this._rows)
            reading.update(byKey.get(key));

        this._disks.visible = showDisks;
        this._diskMessage.visible = Boolean(diskMessage);
        this._diskMessage.text = diskMessage;
        this._diskHeader.visible = volumes.length > 0;
        while (this._volumeRows.length < volumes.length) {
            const volume = new CompactRow(this._makeValueLabel, true);
            this._disks.add_child(volume.actor);
            this._volumeRows.push(volume);
        }
        while (this._volumeRows.length > volumes.length)
            this._volumeRows.pop().actor.destroy();
        this._volumeRows.forEach((row, i) => row.update(volumes[i]));
    }
}

export class AlternateView {
    constructor(layout, makeValueLabel) {
        if (layout !== 'summary' && layout !== 'compact')
            throw new Error(`Diseño desconocido: ${layout}`);
        this.layout = layout;
        this._view = layout === 'summary'
            ? new SummaryView(makeValueLabel)
            : new CompactView(makeValueLabel);
        this.actor = this._view.actor;
    }

    update(data) {
        this._view.update(data);
    }
}
