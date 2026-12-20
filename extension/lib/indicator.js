/** El botón de la barra: un grupo por indicador, con icono y valor separados.
 *
 *  Cada grupo es un St.BoxLayout: el icono prefiere «Hack Nerd Font» con
 *  «Symbols Nerd Font» de respaldo, el texto nombra el dato y el valor usa
 *  la fuente del panel; si hay aviso, solo el prefijo numérico del valor se
 *  pinta con el color del aviso en el mismo label. El grupo final NET puede
 *  no llevar icono; sin él sus dos direcciones se dibujan en un solo label de
 *  valor.
 *  El aire entre ellos es el `padding-right` de `.monitor-bar-icon` y
 *  `.monitor-bar-label` en stylesheet.css, así no depende del espacio de la
 *  fuente ni de que un glifo se desborde hacia el número. Entre grupos va un
 *  separador tenue con su propio padding, también en el CSS.
 */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

import {SEPARATOR} from './metrics.js';
import {paintValue} from './alerts.js';
import {DetailMenu} from './detailMenu.js';

const GROUP_CLASS = 'monitor-bar-group';
const ICON_CLASS = 'monitor-bar-icon';
const LABEL_CLASS = 'monitor-bar-label';
const VALUE_CLASS = 'monitor-bar-value';
const SEPARATOR_CLASS = 'monitor-bar-separator';

// GNOME 51 aplica el color del tema como atributo Pango y tapa los avisos.
// Como color base de Clutter deja que paintValue pinte solo las cifras, tanto
// en la barra como en el desplegable.
function valueLabel(styleClass, text = '') {
    const label = new St.Label({text, style_class: styleClass, y_align: Clutter.ActorAlign.CENTER});
    label.connect_after('style-changed', actor => {
        const content = actor.clutter_text;
        const attrs = content.get_attributes()?.copy();
        if (attrs?.filter(attr => attr.as_color() !== null)) {
            content.set_color(actor.get_theme_node().get_foreground_color());
            content.set_attributes(attrs);
        }
    });
    return label;
}

function hasIcon(group) {
    return typeof group?.icon === 'string' && group.icon !== '';
}

function validGroup(group) {
    if (!group || typeof group.label !== 'string' || group.label === '')
        return false;
    if (Array.isArray(group.parts)) {
        return group.parts.length > 0 && group.parts.every(part =>
            part && ((typeof part.text === 'string' && part.text !== '') ||
                (typeof part.value === 'string' && part.value !== '')));
    }
    return hasIcon(group) && typeof group.value === 'string' && group.value !== '';
}

// `GObject.registerClass` es obligatorio: una subclase de `PanelMenu.Button` sin
// registrar no tiene GType y el shell falla con «Tried to construct an object
// without a GType» al crearla.
export const MonitorIndicator = GObject.registerClass(
class MonitorIndicator extends PanelMenu.Button {
    constructor() {
        super(0.5, 'Monitor de la barra');
        this._details = new DetailMenu(this.menu, valueLabel);

        this._box = new St.BoxLayout({y_align: Clutter.ActorAlign.CENTER});
        this.add_child(this._box);

        this._separators = [];
        this._icons = [];
        this._labels = [];
        this._values = [];
    }

    setDetails(sample, rates, preferences, disks, options) {
        this._details.update(sample, rates, preferences, disks, options);
    }

    /** Recibe los grupos de `formatGroups` ({icon, label, value}) y el grupo
     *  compuesto sin icono de NET ({label, parts}). Si cambió la cantidad o la
     *  presencia de icono, se rearman los hijos; si no, solo se reescribe lo
     *  que cambió. */
    setGroups(groups) {
        const list = (groups ?? []).filter(validGroup);
        if (!this._box)
            return;

        this._last = list;
        this.visible = list.length > 0;
        const sameShape = this._icons.length === list.length &&
            list.every((group, index) =>
                Boolean(this._icons[index]) === hasIcon(group));

        if (!sameShape)
            this._rebuild(list);
        else
            this._write(list);
    }

    /** Rehace los hijos para que tomen un stylesheet.css recién recargado: los
     *  labels ya creados no se reestilan solos. El texto se repone en el mismo
     *  gesto, así que no hay parpadeo. */
    refresh() {
        if (!this._box || !this._last)
            return;

        this.visible = this._last.length > 0;
        this._rebuild(this._last);
    }

    _write(list) {
        list.forEach((group, index) => {
            const icon = this._icons[index];
            const label = this._labels[index];
            const value = this._values[index];
            if (icon && icon.text !== group.icon)
                icon.text = group.icon;
            if (label && label.text !== group.label)
                label.text = group.label;
            if (value)
                paintValue(value, group);
        });
    }

    _rebuild(list) {
        for (const child of this._box.get_children())
            child.destroy();

        this._separators = [];
        this._icons = [];
        this._labels = [];
        this._values = [];

        for (let index = 0; index < list.length; index++) {
            if (index > 0) {
                const separator = new St.Label({
                    text: SEPARATOR,
                    style_class: SEPARATOR_CLASS,
                    y_align: Clutter.ActorAlign.CENTER,
                });
                this._box.add_child(separator);
                this._separators.push(separator);
            }

            const group = new St.BoxLayout({
                style_class: GROUP_CLASS,
                y_align: Clutter.ActorAlign.CENTER,
            });
            let icon = null;
            if (hasIcon(list[index])) {
                icon = new St.Label({
                    text: list[index].icon,
                    style_class: ICON_CLASS,
                    y_align: Clutter.ActorAlign.CENTER,
                });
                group.add_child(icon);
            }
            const label = new St.Label({
                text: list[index].label,
                style_class: LABEL_CLASS,
                y_align: Clutter.ActorAlign.CENTER,
            });
            const value = valueLabel(VALUE_CLASS,
                typeof list[index].value === 'string' ? list[index].value : '');
            group.add_child(label);
            group.add_child(value);
            this._box.add_child(group);

            this._icons.push(icon);
            this._labels.push(label);
            this._values.push(value);
            paintValue(value, list[index]);
        }
    }

    destroy() {
        this._details = null;
        this._box = null;
        this._last = null;
        this._separators = [];
        this._icons = [];
        this._labels = [];
        this._values = [];
        super.destroy();
    }
});
