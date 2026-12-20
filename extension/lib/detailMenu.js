/** Desplegable nativo de Monitor de la barra. El botón y PopupMenu se ocupan
 *  de la apertura, el cierre, Escape y la devolución del foco. */

import Cairo from 'cairo';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {paintValue} from './alerts.js';
import {AlternateView} from './alternateViews.js';
import {DetailHistory, trendSegments} from './details.js';

const SECTIONS = [
    ['Procesador y memoria', ['cpu', 'cpuTemp', 'ram']],
    ['Gráfica y VRAM', ['gpu', 'gpuTemp', 'vram']],
    ['Red', ['down', 'up']],
];

function column(styleClass = '') {
    const box = new St.BoxLayout({style_class: styleClass});
    // St.BoxLayout pasó de vertical a orientation en GNOME 48.
    if ('orientation' in box)
        box.orientation = Clutter.Orientation.VERTICAL;
    else
        box.vertical = true;
    return box;
}

function label(styleClass, text = '') {
    return new St.Label({style_class: styleClass, text, y_align: Clutter.ActorAlign.CENTER});
}

function caption() {
    const actor = label('monitor-bar-caption');
    actor.clutter_text.single_line_mode = false;
    actor.clutter_text.line_wrap = true;
    actor.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return actor;
}

function drawTrend(area, runs) {
    const [width, height] = area.get_surface_size();
    const scale = height / 30;
    const x = point => 3 * scale + point.x * (width - 8 * scale);
    const y = point => 4 * scale + point.y * (height - 8 * scale);
    const cr = area.get_context();
    try {
        cr.setLineWidth(1.6 * scale);
        cr.setLineJoin(Cairo.LineJoin.ROUND);
        cr.setLineCap(Cairo.LineCap.ROUND);
        for (const run of runs) {
            const last = run.at(-1);
            if (run.length > 1) {
                cr.moveTo(x(run[0]), y(run[0]));
                for (let i = 1; i < run.length; i++)
                    cr.lineTo(x(run[i]), y(run[i]));
                cr.setSourceRGBA(0.91, 0.92, 0.94, 1);
                cr.strokePreserve();
                cr.lineTo(x(last), height - 4 * scale);
                cr.lineTo(x(run[0]), height - 4 * scale);
                cr.closePath();
                cr.setSourceRGBA(1, 1, 1, 0.07);
                cr.fill();
            }
            if (last.x === 1 || run.length === 1) {
                cr.arc(x(last), y(last), 2.2 * scale, 0, Math.PI * 2);
                cr.setSourceRGBA(1, 1, 1, 1);
                cr.fill();
            }
        }
    } finally {
        cr.$dispose();
    }
}

class TrendRow {
    constructor(makeValueLabel, disk = false) {
        this._icon = label('monitor-bar-icon');
        this._name = label('monitor-bar-reading');
        this._name.x_expand = disk;
        this._name.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
        this._value = makeValueLabel('monitor-bar-current');
        this._value.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        this._sub = caption();
        this._spark = new St.DrawingArea({style_class: 'monitor-bar-spark',
            y_align: Clutter.ActorAlign.CENTER});
        this._runs = [];
        this._spark.connect('repaint', area => drawTrend(area, this._runs));

        const name = new St.BoxLayout();
        name.add_child(this._icon);
        name.add_child(this._name);
        if (disk) {
            this.actor = column('monitor-bar-volume');
            this.actor.x_expand = true;
            this.actor.style = 'width: 206px;';
            name.add_child(this._value);
            this.actor.add_child(name);
            this.actor.add_child(this._sub);
            this.actor.add_child(this._spark);
            this._io = caption();
            this.actor.add_child(this._io);
        } else {
            this.actor = new St.BoxLayout({style_class: 'monitor-bar-trend'});
            name.style = 'width: 104px;';
            this.actor.add_child(name);
            const now = column();
            now.x_expand = true;
            now.add_child(this._value);
            now.add_child(this._sub);
            this.actor.add_child(now);
            this.actor.add_child(this._spark);
        }
    }

    update(row) {
        this.actor.visible = Boolean(row);
        if (!row)
            return;
        this._icon.visible = Boolean(row.icon);
        this._icon.text = row.icon;
        this._name.text = row.label; // El montaje es texto literal, nunca markup.
        paintValue(this._value, row.current);
        this._sub.text = row.sub;
        if (this._io) {
            this._io.text = row.activity;
            this._io.visible = Boolean(row.activity);
        }
        this.actor.accessible_name = [row.label, this._value.text, row.sub, row.activity,
            row.state && !row.sub.includes(row.state) ? row.state : null].filter(Boolean).join(', ');
        this._runs = trendSegments(row.history, row.positions);
        this._spark.queue_repaint();
    }
}

function adjustment(scroll) {
    return scroll.vadjustment ?? scroll.vscroll.adjustment;
}

function scrollKey(scroll, event) {
    const a = adjustment(scroll);
    switch (event.get_key_symbol()) {
    case Clutter.KEY_Up: a.value -= a.step_increment; break;
    case Clutter.KEY_Down: a.value += a.step_increment; break;
    case Clutter.KEY_Page_Up: a.value -= a.page_size; break;
    case Clutter.KEY_Page_Down: a.value += a.page_size; break;
    case Clutter.KEY_Home: a.value = a.lower; break;
    case Clutter.KEY_End: a.value = a.upper - a.page_size; break;
    default: return Clutter.EVENT_PROPAGATE;
    }
    return Clutter.EVENT_STOP;
}

class TrendView {
    constructor(makeValueLabel) {
        this._makeValueLabel = makeValueLabel;
        this.actor = column();
        this._groups = SECTIONS.map(([heading, keys]) => {
            const box = column();
            box.add_child(label('monitor-bar-heading', heading));
            const rows = keys.map(key => {
                const row = new TrendRow(makeValueLabel);
                box.add_child(row.actor);
                return {key, row};
            });
            this.actor.add_child(box);
            return {box, rows};
        });
        this._disks = column('monitor-bar-section');
        const diskHeader = new St.BoxLayout();
        const diskTitle = label('monitor-bar-heading', 'Discos');
        diskTitle.x_expand = true;
        diskHeader.add_child(diskTitle);
        this._message = caption();
        diskHeader.add_child(this._message);
        this._disks.add_child(diskHeader);
        this.actor.add_child(this._disks);
        this._pairs = [];
    }

    update({readings, volumes, diskMessage, showDisks}) {
        const byKey = new Map(readings.map(row => [row.key, row]));
        let first = true;
        for (const {box, rows} of this._groups) {
            box.visible = rows.some(({key}) => byKey.has(key));
            if (!box.visible)
                continue;
            box.style_class = first ? '' : 'monitor-bar-section';
            first = false;
            for (const {key, row} of rows)
                row.update(byKey.get(key));
        }

        this._disks.visible = showDisks;
        this._disks.style_class = first ? '' : 'monitor-bar-section';
        this._message.visible = Boolean(diskMessage);
        this._message.text = diskMessage;
        const count = Math.ceil(volumes.length / 2);
        while (this._pairs.length > count)
            this._pairs.pop().box.destroy();
        while (this._pairs.length < count) {
            const box = new St.BoxLayout();
            const left = new TrendRow(this._makeValueLabel, true);
            const right = new TrendRow(this._makeValueLabel, true);
            right.actor.add_style_class_name('monitor-bar-volume-right');
            box.add_child(left.actor);
            box.add_child(right.actor);
            this._disks.add_child(box);
            this._pairs.push({box, left, right});
        }
        this._pairs.forEach(({left, right}, i) => {
            left.update(volumes[i * 2]);
            right.update(volumes[i * 2 + 1]);
        });
    }
}

function historyTitle(seconds) {
    if (seconds === 60)
        return 'Último minuto';
    if (seconds < 60)
        return `Últimos ${seconds} segundos`;
    return `Últimos ${seconds / 60} minutos`;
}

export class DetailMenu {
    constructor(menu, makeValueLabel) {
        this._menu = menu;
        this._makeValueLabel = makeValueLabel;
        this._history = new DetailHistory();
        const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        item.style_class = 'monitor-bar-details';
        const scroll = new St.ScrollView({
            reactive: true, can_focus: true,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
        });
        const content = column();
        content.style = 'width: 436px; padding-right: 8px;';
        if (scroll.set_child)
            scroll.set_child(content);
        else
            scroll.add_actor(content);
        item.add_child(scroll);
        menu.addMenuItem(item);

        const header = new St.BoxLayout();
        this._scroll = scroll;
        this._content = content;
        this._title = label('monitor-bar-title');
        this._title.x_expand = true;
        this._cadence = label('monitor-bar-caption');
        header.add_child(this._title);
        header.add_child(this._cadence);
        content.add_child(header);
        this._empty = caption();
        content.add_child(this._empty);

        scroll.connect('key-press-event', scrollKey);
        menu.connectObject('open-state-changed', (_menu, open) => {
            if (!open)
                return;
            const area = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
            const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
            scroll.style = `max-height: ${Math.floor(area.height / scale) - 96}px;`;
            this._refresh();
            adjustment(scroll).value = 0;
            scroll.grab_key_focus();
        }, scroll);
    }

    update(sample, rates, preferences, disks, options) {
        const next = this._history.update(sample, rates, preferences, disks, options);
        // No repetir valores en el historial mientras Gio termina la consulta.
        if (next.showDisks && disks === null && this._data?.volumes.length) {
            next.volumes = this._data.volumes;
            // Evitar que el aviso desplace las filas en cada actualización.
            if (!this._pending || this._pending === sample)
                next.diskMessage = '';
        }
        this._pending = disks === null ? sample : null;
        this._data = next;
        this._options = options;
        if (this._menu.isOpen)
            this._refresh();
    }

    _refresh() {
        if (!this._data)
            return;
        const {layout, historySeconds, intervalSeconds, visible} = this._options;
        this._title.text = layout === 'trends' ? historyTitle(historySeconds) : 'Monitor de la barra';
        this._cadence.text = `Cada ${intervalSeconds} s`;
        this._scroll.accessible_name = this._title.text;
        if (layout !== this._layout) {
            this._view?.actor.destroy();
            this._layout = layout;
            this._view = layout === 'trends'
                ? new TrendView(this._makeValueLabel)
                : new AlternateView(layout, this._makeValueLabel);
            this._content.add_child(this._view.actor);
            adjustment(this._scroll).value = 0;
        }
        this._empty.visible = !this._data.readings.length && !this._data.showDisks;
        this._view.actor.visible = !this._empty.visible;
        if (this._empty.visible) {
            this._empty.text = Object.values(visible).some(Boolean)
                ? 'Sin lecturas disponibles'
                : 'Elige las lecturas en Preferencias → Panel desplegable.';
            return;
        }
        this._view.update(this._data);
    }
}
