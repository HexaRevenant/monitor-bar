//! Preferencias de la extensión: máximos de red y visibilidad de cada grupo.
//!
//! Se abren desde la aplicación Extensiones o con
//! `gnome-extensions prefs monitor-bar@hexarevenant.github.io`.

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {
    MAX_MAX_MBPS,
    MIN_MAX_MBPS,
    NET_LIMIT_OPTIONS,
    VISIBILITY_OPTIONS,
} from './lib/preferences.js';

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
    }
}
