/** El botón de la barra: una etiqueta que dibuja la línea compacta.
 *
 *  Va con «Hack Nerd Font» porque los iconos son Private Use Area: la fuente de
 *  interfaz del shell no los tiene. Si falta, cae a «Symbols Nerd Font» y
 *  después a la monoespaciada del sistema (se verían cuadraditos, no se rompe).
 */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

const STYLE = 'font-family: "Hack Nerd Font", "Symbols Nerd Font", monospace; ' +
    'font-size: 11px;';

// `GObject.registerClass` es obligatorio: una subclase de `PanelMenu.Button` sin
// registrar no tiene GType y el shell falla con «Tried to construct an object
// without a GType» al crearla.
export const MonitorIndicator = GObject.registerClass(
class MonitorIndicator extends PanelMenu.Button {
    constructor() {
        // Sin menú: el indicador solo muestra datos, no despliega nada.
        super(0.0, 'Monitor del sistema', true);

        this._label = new St.Label({
            text: '',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._label.set_style(STYLE);
        this.add_child(this._label);
    }

    setText(text) {
        if (this._label && this._label.text !== text)
            this._label.text = text;
    }

    destroy() {
        this._label = null;
        super.destroy();
    }
});
