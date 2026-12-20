/** Iconos de la barra: glifos base, alternativas y resolución de elecciones.
 *
 *  Una sola tabla alimenta las preferencias y la barra. Cada elección se
 *  identifica por la clave de su indicador, no por la posición entre los
 *  grupos visibles, el glifo ni el texto.
 */

export const ICONS = Object.freeze({
    cpu: '\uf2db',  // nf-fa-microchip
    ram: '\uf1c0',  // nf-fa-database
    gpu: '\uf26c',  // nf-fa-tv
    vram: '\uf233', // nf-fa-server
    temp: '\uf2c9', // nf-fa-thermometer_half
    down: '\uf019', // nf-fa-download
    up: '\uf093',   // nf-fa-upload
});

const temperatureChoices = [
    {glyph: ICONS.temp, label: 'Termómetro medio'},
    {glyph: '\u{f050f}', label: 'Termómetro'},
    {glyph: '\uf2c7', label: 'Termómetro lleno'},
    {glyph: '\uf2cb', label: 'Termómetro vacío'},
    {glyph: '\uf2ca', label: 'Termómetro a un cuarto'},
    {glyph: '\uf2c8', label: 'Termómetro a tres cuartos'},
    {glyph: '\u{f0504}', label: 'Grados Celsius'},
    {glyph: '\u{f10c2}', label: 'Termómetro alto'},
    {glyph: '\u{f10c3}', label: 'Termómetro bajo'},
    {glyph: '\u{f0393}', label: 'Termostato'},
];

export const ICON_OPTIONS = Object.freeze([
    {key: 'cpu', setting: 'icon-cpu', title: 'CPU', choices: [
        {glyph: ICONS.cpu, label: 'Microchip'}, {glyph: '\u{f0ee0}', label: 'CPU de 64 bits'},
        {glyph: '\uf4bc', label: 'Procesador'}, {glyph: '\u{f0edf}', label: 'CPU de 32 bits'},
        {glyph: '\u{f1913}', label: 'Circuito integrado'}, {glyph: '\u{f0697}', label: 'Placa de desarrollo'},
        {glyph: '\u{f061a}', label: 'Chip'}, {glyph: '\ueabe', label: 'Placa de circuito'},
        {glyph: '\u{f01c5}', label: 'Torre'}, {glyph: '\u{f0322}', label: 'Portátil'}]},
    {key: 'cpuTemp', setting: 'icon-cpu-temp', title: 'Temperatura de CPU',
        choices: temperatureChoices},
    {key: 'ram', setting: 'icon-ram', title: 'RAM', choices: [
        {glyph: ICONS.ram, label: 'Base de datos'}, {glyph: '\u{f061a}', label: 'Memoria'},
        {glyph: '\ue266', label: 'Módulo'}, {glyph: '\uefc5', label: 'Memoria RAM'},
        {glyph: '\u{f02ca}', label: 'Disco duro'}, {glyph: '\u{f104b}', label: 'Disco duro ampliado'},
        {glyph: '\u{f129e}', label: 'Memoria USB'}, {glyph: '\uef61', label: 'Tarjeta SD'},
        {glyph: '\u{f0249}', label: 'Disquete'}, {glyph: '\u{f0a23}', label: 'Disco ZIP'}]},
    {key: 'gpu', setting: 'icon-gpu', title: 'VGA', choices: [
        {glyph: ICONS.gpu, label: 'Pantalla'}, {glyph: '\u{f08ae}', label: 'Tarjeta gráfica'},
        {glyph: '\uf4a9', label: 'Monitor'}, {glyph: '\u{f0379}', label: 'Monitor de escritorio'},
        {glyph: '\u{f037a}', label: 'Varios monitores'}, {glyph: '\u{f07c0}', label: 'Equipo de escritorio'},
        {glyph: '\u{f01c4}', label: 'Equipo todo en uno'}, {glyph: '\u{f07fd}', label: 'Video 3D'},
        {glyph: '\u{f0118}', label: 'Transmitir'}, {glyph: '\u{f02e9}', label: 'Imagen'}]},
    {key: 'gpuTemp', setting: 'icon-gpu-temp', title: 'Temperatura de VGA',
        choices: temperatureChoices},
    {key: 'vram', setting: 'icon-vram', title: 'VRAM', choices: [
        {glyph: ICONS.vram, label: 'Servidor'}, {glyph: '\u{f035b}', label: 'Memoria de video'},
        {glyph: '\u{f0a0}', label: 'Almacenamiento'}, {glyph: '\u{f048d}', label: 'Servidor en red'},
        {glyph: '\u{f0490}', label: 'Servidor ampliado'}, {glyph: '\u{f0492}', label: 'Servidor seguro'},
        {glyph: '\u{f01bc}', label: 'Base de datos'}, {glyph: '\u{f0567}', label: 'Video'},
        {glyph: '\u{f152e}', label: 'Video de alta definición'}, {glyph: '\u{f1c8}', label: 'Archivo de video'}]},
    {key: 'net', setting: 'icon-net', title: 'NET', choices: [
        {glyph: '', label: 'Sin icono'}, {glyph: '\uf108', label: 'Equipo'},
        {glyph: '\uf1eb', label: 'Wi-Fi'}, {glyph: '\uef09', label: 'Red cableada'},
        {glyph: '\uef44', label: 'Ethernet'}, {glyph: '\uf0ac', label: 'Globo terráqueo'},
        {glyph: '\u{f0469}', label: 'Router inalámbrico'}, {glyph: '\u{f11e2}', label: 'Router'},
        {glyph: '\u{f0317}', label: 'Red local'}, {glyph: '\uf0c2', label: 'Nube'}]},
]);

export const DEFAULT_ICON_CHOICE = 0;
export const MAX_ICON_CHOICE = 9;

/** Acepta solo las diez elecciones de la tabla; el resto vuelve a la actual. */
export function sanitizeIconChoice(value) {
    const number = Number(value);
    if (!Number.isInteger(number) || number < DEFAULT_ICON_CHOICE || number > MAX_ICON_CHOICE)
        return DEFAULT_ICON_CHOICE;
    return number;
}

/** Glifos elegidos por indicador. NET vacío significa sin icono. */
export function resolveIcons(choices = null) {
    const icons = {};
    for (const option of ICON_OPTIONS) {
        const choice = sanitizeIconChoice(choices?.[option.key]);
        icons[option.key] = option.choices[choice].glyph;
    }
    return icons;
}
