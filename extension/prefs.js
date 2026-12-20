//! Preferencias de la extensión: máximos de red, visibilidad e iconos.
//!
//! Se abren desde la aplicación Extensiones o con
//! `gnome-extensions prefs monitor-bar@hexarevenant.github.io`.

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import Pango from 'gi://Pango';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {ICON_OPTIONS} from './lib/icons.js';
import {
    MAX_MAX_MBPS,
    MIN_MAX_MBPS,
    NET_LIMIT_OPTIONS,
    VISIBILITY_OPTIONS,
} from './lib/preferences.js';

function iconItemFactory() {
    const factory = new Gtk.SignalListItemFactory();
    factory.connect('setup', (_factory, listItem) => {
        const box = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 8});
        const glyph = new Gtk.Label({width_chars: 2});
        const attributes = Pango.AttrList.new();
        attributes.insert(Pango.attr_family_new('Hack Nerd Font, Symbols Nerd Font'));
        attributes.insert(Pango.attr_scale_new(1.2));
        glyph.set_attributes(attributes);
        box.append(glyph);
        box.append(new Gtk.Label({xalign: 0}));
        listItem.set_child(box);
    });
    factory.connect('bind', (_factory, listItem) => {
        const text = listItem.get_item().get_string();
        const space = text.indexOf(' ');
        const box = listItem.get_child();
        const glyph = box.get_first_child();
        glyph.set_text(text.slice(0, space));
        glyph.get_next_sibling().set_text(text.slice(space + 1));
    });
    return factory;
}

export default class MonitorBarPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage({
            name: 'panel',
            title: 'Barra',
            icon_name: 'view-list-symbolic',
        });

        const limits = new Adw.PreferencesGroup({
            title: 'Límites de red',
            description: 'Cada velocidad cambia a naranja al 75 % de su máximo y a rojo al 90 %.',
        });
        for (const {setting, title} of NET_LIMIT_OPTIONS) {
            const row = Adw.SpinRow.new_with_range(MIN_MAX_MBPS, MAX_MAX_MBPS, 1);
            row.title = `${title} (Mbps)`;
            row.numeric = true;
            settings.bind(setting, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            limits.add(row);
        }
        page.add(limits);

        const visibility = new Adw.PreferencesGroup({title: 'Mostrar en la barra'});
        for (const {setting, title, group} of VISIBILITY_OPTIONS) {
            const row = new Adw.SwitchRow({
                title: group === 'network' ? `${title} de red` : title,
            });
            settings.bind(setting, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            visibility.add(row);
        }
        page.add(visibility);
        window.add(page);

        const iconPage = new Adw.PreferencesPage({
            name: 'icons', title: 'Iconos',
            icon_name: 'applications-graphics-symbolic',
        });
        const iconGroup = new Adw.PreferencesGroup({
            title: 'Iconos de la barra',
            description: 'Elige un icono de Hack Nerd Font para cada indicador.',
        });
        const iconFactory = iconItemFactory();
        for (const option of ICON_OPTIONS) {
            if (settings.settings_schema &&
                !settings.settings_schema.has_key(option.setting))
                continue;

            const row = new Adw.ComboRow({title: option.title});
            row.factory = iconFactory;
            row.model = Gtk.StringList.new(option.choices.map(choice =>
                `${choice.glyph} ${choice.label}`));
            settings.bind(option.setting, row, 'selected', Gio.SettingsBindFlags.DEFAULT);
            iconGroup.add(row);
        }
        iconPage.add(iconGroup);
        window.add(iconPage);
    }
}
