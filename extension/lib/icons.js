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
];

export const ICON_OPTIONS = Object.freeze([
    {key: 'cpu', setting: 'icon-cpu', title: 'CPU', choices: [
        {glyph: ICONS.cpu, label: 'Microchip'}, {glyph: '\u{f0ee0}', label: 'CPU de 64 bits'},
        {glyph: '\uf4bc', label: 'Procesador'}]},
    {key: 'cpuTemp', setting: 'icon-cpu-temp', title: 'Temperatura de CPU',
        choices: temperatureChoices},
    {key: 'ram', setting: 'icon-ram', title: 'RAM', choices: [
        {glyph: ICONS.ram, label: 'Base de datos'}, {glyph: '\u{f061a}', label: 'Memoria'},
        {glyph: '\ue266', label: 'Módulo'}]},
    {key: 'gpu', setting: 'icon-gpu', title: 'VGA', choices: [
        {glyph: ICONS.gpu, label: 'Pantalla'}, {glyph: '\u{f08ae}', label: 'Tarjeta gráfica'},
        {glyph: '\uf4a9', label: 'Monitor'}]},
    {key: 'gpuTemp', setting: 'icon-gpu-temp', title: 'Temperatura de VGA',
        choices: temperatureChoices},
    {key: 'vram', setting: 'icon-vram', title: 'VRAM', choices: [
        {glyph: ICONS.vram, label: 'Servidor'}, {glyph: '\u{f035b}', label: 'Memoria de video'},
        {glyph: '\uf0a0', label: 'Almacenamiento'}]},
    {key: 'net', setting: 'icon-net', title: 'NET', choices: [
        {glyph: '', label: 'Sin icono'}, {glyph: '\uf108', label: 'Equipo'},
        {glyph: '\uf1eb', label: 'Wi-Fi'}]},
]);

export const DEFAULT_ICON_CHOICE = 0;
export const MAX_ICON_CHOICE = 2;

/** Acepta solo las tres elecciones de la tabla; el resto vuelve a la actual. */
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
