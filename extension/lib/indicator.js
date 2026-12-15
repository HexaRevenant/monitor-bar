/** El botón de la barra: un label por grupo de la línea compacta.
 *
 *  Va con «Hack Nerd Font» porque los iconos son Private Use Area: la fuente de
 *  interfaz del shell no los tiene. Si falta, cae a «Symbols Nerd Font» y
 *  después a la monoespaciada del sistema (se verían cuadraditos, no se rompe).
 *
 *  El hueco entre indicadores se dibuja, no se teclea: con todo en un solo
 *  label, el icono de caja ancha (base de datos, monitor) termina tocando el
 *  número del grupo siguiente y cualquier espacio cuenta distinto según la
 *  fuente. Acá cada grupo es su propio label y entre medio va un separador
 *  tenue, así el aire no depende de cuántos espacios haya en la cadena.
 */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

import {SEPARATOR} from './metrics.js';

// Los iconos son Private Use Area: sin este `font-family` se ven cuadraditos.
// Va inline, no solo en stylesheet.css, para que la barra siga legible si el
// archivo de estilo falta o tiene un error de sintaxis.
const ICON_FONT = 'font-family: "Hack Nerd Font", "Symbols Nerd Font", monospace;';

// El resto del aspecto (tamaño, color y aire entre indicadores) vive en
// stylesheet.css, que se recarga al guardarlo: ver _reloadStylesheet en
// extension.js. Con padding 0 10px, entre grupos quedan ~24px y el hueco
// interno icono↔valor queda en el espacio de la cadena.
const GROUP_CLASS = 'monitor-bar-group';
const SEPARATOR_CLASS = 'monitor-bar-separator';

// `GObject.registerClass` es obligatorio: una subclase de `PanelMenu.Button` sin
// registrar no tiene GType y el shell falla con «Tried to construct an object
// without a GType» al crearla.
export const MonitorIndicator = GObject.registerClass(
class MonitorIndicator extends PanelMenu.Button {
    constructor() {
        // Sin menú: el indicador solo muestra datos, no despliega nada.
        super(0.0, 'Monitor del sistema', true);

        this._box = new St.BoxLayout({y_align: Clutter.ActorAlign.CENTER});
        this.add_child(this._box);

        this._groups = [];   // separadores dibujados entre grupos
        this._texts = [];    // un label por grupo
    }

    /** Recibe los grupos de `formatGroups`. Si cambió la cantidad, se
     *  rearman los hijos; si no, solo se reescribe el texto que cambió. */
    setGroups(groups) {
        const list = (groups ?? []).filter(text => typeof text === 'string' && text !== '');
        if (!this._box)
            return;

        this._last = list;

        if (this._texts.length !== list.length)
            this._rebuild(list);
        else
            this._writeTexts(list);
    }

    /** Rehace los hijos para que tomen un stylesheet.css recién recargado: los
     *  labels ya creados no se reestilan solos. El texto se repone en el mismo
     *  gesto, así que no hay parpadeo. */
    refresh() {
        if (!this._box || !this._last)
            return;

        this._rebuild(this._last);
    }

    _writeTexts(list) {
        list.forEach((text, index) => {
            const label = this._texts[index];
            if (label && label.text !== text)
                label.text = text;
        });
    }

    _rebuild(list) {
        for (const child of this._box.get_children())
            child.destroy();

        this._groups = [];
        this._texts = [];

        for (let index = 0; index < list.length; index++) {
            if (index > 0) {
                const separator = new St.Label({
                    text: SEPARATOR,
                    style_class: SEPARATOR_CLASS,
                    style: ICON_FONT,
                    y_align: Clutter.ActorAlign.CENTER,
                });
                this._box.add_child(separator);
                this._groups.push(separator);
            }

            const label = new St.Label({
                text: list[index],
                style_class: GROUP_CLASS,
                style: ICON_FONT,
                y_align: Clutter.ActorAlign.CENTER,
            });
            this._box.add_child(label);
            this._texts.push(label);
        }
    }

    destroy() {
        this._box = null;
        this._last = null;
        this._groups = [];
        this._texts = [];
        super.destroy();
    }
});
