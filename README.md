# monitor-bar

CPU, temperaturas, RAM, GPU, VRAM y velocidad de red **arriba a la izquierda
de la barra superior**, visibles por defecto y configurables desde
Preferencias, en una sola línea:

```
 CPU 7% │  CPU 57° │  RAM 32.9/61G │  VGA 19% │  VGA 38° │  VRAM 2.7/16G │ NET ↓ 8.4M/s ↑ 488K/s
```

Haz clic en el indicador para abrir el panel de GNOME debajo de la barra.
La vista inicial, **Último minuto**, muestra las lecturas, las gráficas y el
espacio de los discos. Desplázate con la rueda o las flechas y cierra el
panel con otro clic o `Esc`.

Por defecto se toma una muestra al activar la extensión y después **cada
5 segundos**. Las gráficas conservan **13 muestras en 60 segundos**, incluidos
los dos extremos. Empiezan con un punto y dejan un hueco si falta una lectura.
El historial se mantiene en memoria con el panel cerrado y se descarta al
desactivar la extensión.

Los iconos son de Nerd Fonts y usan **Hack Nerd Font** con **Symbols Nerd Font**
de respaldo; el texto (`CPU`, `RAM`, `VGA`, `VRAM`), el prefijo `NET` y los
valores usan la fuente del panel. La red va al final sin icono por defecto; la app y
`tools/live.js --once` conservan la misma línea de texto plano sin NET ni
markup.

## Qué mide y de dónde sale

| Dato | Origen |
| --- | --- |
| CPU % | `/proc/stat`, delta de la línea global entre dos muestras |
| RAM usada / total | `/proc/meminfo`: total − disponible |
| GPU % y VRAM | `nvidia-smi --query-gpu=...` (utilización, memoria usada y total) |
| Temperaturas (CPU/GPU) | `hwmon` (`coretemp` y compañía) y `nvidia-smi` |
| Red bajada / subida | `/proc/net/dev`, suma de las interfaces sin loopback; delta entre muestras en segundos reales, abreviado en bytes por segundo con `/s` |
| Discos (solo en el panel) | Volúmenes locales montados según `/proc/self/mountinfo`; Gio consulta el espacio usado, total y libre de forma asíncrona. Las tasas de lectura y escritura aparecen a partir de dos muestras fiables del mismo dispositivo en `/proc/diskstats`. |

El shell toma las muestras sin daemon ni servicio. `nvidia-smi` corre en
segundo plano y, si la consulta anterior todavía está en vuelo, se reusa la
última lectura.

Una placa sin `nvidia-smi` o un sensor ausente no rompen nada: ese segmento
desaparece de la línea.

## Avisos de color

Al pasar un umbral, **solo la cifra** cambia de color: ámbar `#ffb020` o rojo
`#ff6b6b`. Iconos, etiquetas, unidades, totales (`/61G`) y separadores siguen en
blanco. La decisión usa la medición disponible antes del redondeo de
presentación; en memoria, la fracción usada/total real, no la cifra redondeada.

| Dato | Ámbar | Rojo |
| --- | --- | --- |
| Uso de CPU o GPU | ≥ 75 % | ≥ 90 % |
| RAM o VRAM usada | ≥ 80 % | ≥ 95 % |
| Temperatura de CPU | ≥ 75 °C | ≥ 90 °C |
| Temperatura de GPU | ≥ 70 °C | ≥ 85 °C |
| Red: bajada o subida | ≥ 75 % de su máximo | ≥ 90 % de su máximo |

Los umbrales son inclusivos y las cifras vuelven al blanco al bajarlos. En la
red cada dirección usa su propio máximo en Mbps decimales (1 Mbps = 125000
bytes/s), con 940 Mbps por defecto y configurable por separado en Preferencias
(enteros de 1 a 100000): con 940, el 75 % son 705 Mbps (88 125 000 bytes/s) y
el 90 % son 846 Mbps (105 750 000 bytes/s). El aviso se decide con la tasa real
antes de abreviarla; las flechas `↓`/`↑`, la unidad `M/s` o `K/s` y la cifra de
la otra dirección no cambian de color. Colores y porcentajes de umbral viven en
`extension/lib/alerts.js`, no en `stylesheet.css`; los máximos de red se
configuran en Preferencias.

## Preferencias

Se abren desde la aplicación **Extensiones** → **Monitor de la barra** →
**Preferencias**, o con:

```bash
gnome-extensions prefs monitor-bar@hexarevenant.github.io
```

En **Barra** hay dos grupos:

- **Límites de red**: ajusta **Bajada (Mbps)** y **Subida (Mbps)** por separado.
  Cada una empieza en 940 Mbps y admite enteros entre 1 y 100000.
- **Mostrar en la barra**: elige el uso y la temperatura de CPU y VGA, RAM,
  VRAM y cada dirección de NET. Al principio se muestra todo lo disponible.
  Si desactivas los ocho indicadores, la barra queda libre. Puedes volver a
  activarlos en esta misma ventana.

En **Panel desplegable** puedes cambiar cuatro ajustes:

- **Intervalo de actualización**: cada 1, 2, 3, 5, 6, 10, 15 o 30 segundos.
  Se aplica a la barra y al panel, no a la aplicación ni a `tools/live.js`.
- **Diseño del panel**: **Resumen visual** compara el uso con barras,
  **Último minuto** muestra gráficas y **Detalle compacto** reúne lecturas,
  límites y estados en una tabla.
- **Duración del historial**: 30 segundos o 1, 2, 5 o 10 minutos. El título de
  la vista de gráficas indica el periodo elegido. Ampliarlo no recupera
  muestras que ya se descartaron.
- **Lecturas del panel**: activa o desactiva las nueve lecturas, incluidos
  los discos y cada dirección de red. No cambia **Mostrar en la barra**.
  Deja al menos un indicador visible en la barra para poder abrir el panel.

En **Iconos** puedes elegir entre diez opciones para cada indicador: CPU,
temperatura de CPU, RAM, VGA, temperatura de VGA, VRAM y NET. Cada menú muestra
una vista previa y el nombre en español. NET incluye «Sin icono».

GNOME guarda los cambios en GSettings y los aplica sin reiniciar la sesión.
El esquema `org.gnome.shell.extensions.monitor-bar` está en `extension/schemas/`.

**Instalación local.** `./install.sh` compila el esquema antes de crear el
enlace. Si tienes una copia enlazada y actualizaste el XML, ejecuta:

```bash
glib-compile-schemas --strict extension/schemas
```

Sin la caché compilada, el panel usa los valores predeterminados y las filas de
iconos o del desplegable que no figuren en una caché anterior se omiten sin fallar. El paquete
para extensions.gnome.org incluye el XML, no la caché local. Los cambios de
JavaScript requieren cerrar y volver a iniciar sesión.

## Por qué una extensión

La barra superior se dibuja dentro del proceso `gnome-shell`. No hay clave de
`gsettings` ni método de D-Bus para poner un indicador: la única vía es código
cargado en el shell.

## Dos formas de verlo

| Forma | Dónde se ve | ¿Pide reiniciar? |
| --- | --- | --- |
| **Aplicación** (`monitor-bar-app`) | Ventana chica flotante, siempre arriba | **No**: se abre al instante |
| **Extensión** (uuid `monitor-bar@…`) | Arriba a la izquierda, con menú al hacer clic | Sí, una vez: el shell escanea su directorio al iniciar sesión |

Una app no puede escribir en la barra de GNOME: en Wayland el único canal en
caliente es el indicador de bandeja, y ese solo dibuja un ícono de 16 px (el
`XAyatanaLabel` que expone `ubuntu-appindicators` no se dibuja en el panel, y
`AyatanaAppIndicator3` no está instalada). Por eso la app es una ventana y la
barra es una extensión.

```bash
monitor-bar-app            # la ventana
monitor-bar-app --once     # imprime una línea y sale
```

La app y la extensión comparten `extension/lib/metrics.js` y `system.js`: mismo
parseo, mismo formato, mismos tests.

## Instalación

```bash
./install.sh
```

Deja la extensión enlazada en `~/.local/share/gnome-shell/extensions/monitor-bar@hexarevenant.github.io`
y la habilita, con el esquema GSettings ya compilado. GNOME lee ese directorio
al iniciar la sesión, así que la barra aparece al **cerrar y volver a entrar**.
En Wayland no se puede reiniciar el
shell en caliente: es el compositor, no hay `Alt+F2 r`, y `org.gnome.Shell.Eval`
está cerrado a clientes externos (devuelve `false`). Instalar la extensión con
`gnome-extensions install` tampoco la carga en la sesión abierta: el listado del
shell se arma al iniciar sesión y no se reescanea.

> **Cuidado:** no corras `gnome-extensions install --force` sobre este uuid
> mientras el camino sea el enlace al repo. El instalador de GNOME borra el
> contenido *siguiendo el symlink* y vacía `extension/`. `install.sh` ya
> reemplaza una copia real por el enlace, pero la herramienta oficial no sabe de
> symlinks.

Si falta la fuente, el instalador avisa: los iconos se verían como cuadraditos
(el texto y los números se leen igual).

## Ver sin reiniciar sesión

```bash
./test/carga.sh                 # carga real en un shell headless aparte
./test/dev.sh                   # carga + medidas del layout, en un comando
```

Levanta un `gnome-shell --headless` en su propio bus, habilita la extensión y
reporta el estado: `ACTIVE` es lo esperado, `ERROR` viene con el `JS ERROR` en
`/tmp/monitor-bar-carga.log`. No toca la sesión abierta. Sirve porque el código
del lado del shell no se puede ejecutar fuera del shell, y el sintaxis-check no
ve errores como una subclase de `PanelMenu.Button` sin `GObject.registerClass`.

Y para ver los datos sin reiniciar sesión:

```bash
gjs -m tools/live.js --once   # una muestra estabilizada, con la línea exacta
gjs -m tools/live.js          # la línea cada 2 s, Ctrl-C para salir
```

Usa los mismos módulos que la extensión, así que si ahí sale bien, en la barra
también.

## Costo

Los archivos de `/proc` y `hwmon` son lecturas de kernel sin costo medible.
`nvidia-smi` es un proceso aparte: ~30 ms de CPU por muestra, o sea ~0,6 % de un
hilo con el intervalo inicial de 5 segundos. Si la consulta anterior sigue en vuelo,
se reusa la última lectura en vez de encolar otra.

## Iconos

Los glifos están verificados contra `HackNerdFont-Regular.ttf` y
`SymbolsNerdFont-Regular.ttf` (cobertura de codepoint). La barra usa
**Hack Nerd Font** solo en la clase del icono, con **Symbols Nerd Font** de
respaldo; el texto y los valores heredan la fuente del panel.

El catálogo de `extension/lib/icons.js` conserva las tres opciones originales
en las posiciones 0–2 y añade las nuevas en las posiciones 3–9. Así, al
actualizar la extensión se mantiene la selección guardada para cada indicador.

| Segmento | Codepoint | Nerd Font |
| --- | --- | --- |
| CPU | `U+F2DB` | `nf-fa-microchip` |
| RAM | `U+F1C0` | `nf-fa-database` |
| GPU | `U+F26C` | `nf-fa-tv` |
| VRAM | `U+F233` | `nf-fa-server` |
| Temperaturas | `U+F2C9` | `nf-fa-thermometer_half` |
| Bajada | `U+F019` | `nf-fa-download` |
| Subida | `U+F093` | `nf-fa-upload` |

RAM usa la base de datos por defecto. Para mostrar un módulo de memoria,
elige **Memoria RAM** (`nf-fa-memory`, `U+EFC5`).

Cada indicador es un `St.BoxLayout` con un label para el
icono, otro para el texto (`CPU`, `RAM`, `VGA`, `VRAM`) y otro para el valor:
el hueco lo fija el `padding-right` del icono y del texto en el CSS, así que no
depende de contar espacios ni de que un glifo desborde su celda. Cuando NET está configurado sin
icono, no se crea el label vacío ni su padding y usa las flechas `↓` y `↑`
en el mismo label de valor, con cada cifra coloreada por separado. St 51 no
aplica `spacing` como propiedad CSS a un `St.BoxLayout`; por eso ese aire va
como padding.

## Ajustar el aspecto sin cerrar sesión

El tamaño de fuente, el color del separador, el aire icono↔valor, el ancho fijo
de las columnas de valor y el aire entre indicadores viven en
`extension/stylesheet.css`. La extensión vigila ese archivo y lo vuelve a cargar
al guardarlo, así que el cambio aparece en la barra al instante:

```css
.monitor-bar-icon,
.monitor-bar-label {
    padding-right: 4px;  /* huecos icono↔texto↔valor */
}

.monitor-bar-icon {
    min-width: 1.2em;    /* dos celdas de Hack, sin invadir la etiqueta */
}

.monitor-bar-separator {
    padding: 0 10px;     /* cada lado suma: 10px son ~24px entre grupos */
}

.monitor-bar-value {
    min-width: 3em;      /* 100% y 100°: columna de ancho fijo */
}
```

El `min-width` de la columna de valor hace que pasar de un dígito a dos no
mueva los separadores ni la barra en porcentajes y temperaturas. Los valores de
memoria (`36.0/61G`, `8.4/16G`) ya son más anchos que esa columna, así que
conservan su ancho natural: solo podrían mover la barra al cruzar de un dígito
entero a dos (9.9 → 10.0 G). Fijarlos por tipo exigiría una clase asignada
desde JavaScript y reiniciar sesión, lo que rompería la recarga en vivo. Todo
el aspecto vive en el CSS y se recarga en vivo, sin cerrar sesión.

Cada indicador es un `St.BoxLayout` con un label para el icono (`Hack Nerd
Font`, con `Symbols Nerd Font` de respaldo), otro para el texto y otro para el
valor (la fuente del panel); NET omite el icono si se elige «Sin icono». Entre
grupos va el separador tenue. El hueco no depende de contar espacios en una
cadena ni del ancho del glifo.

Lo que **no** se recarga es el JavaScript. Desde GNOME 45 el shell importa los
módulos de una extensión una sola vez por sesión (`// Extensions can only be
imported once`, en `js/ui/extensionSystem.js`) y, si encuentra otra versión,
avisa «You need to log out for changes to take effect». Tocar `extension.js` o
algo de `extension/lib/` sí pide volver a entrar a la sesión; `install.sh` no lo
resuelve, porque lo instalado es un symlink al repo y `gnome-extensions
disable/enable` reusa el módulo cacheado.

Para probar sin tocar la sesión abierta:

```bash
./test/dev.sh     # carga en shell headless + medidas reales del layout
```

Una ventana aparte no es posible en GNOME 51: mutter no puede tomar la sesión
para un shell anidado (`Failed to setup: … EBUSY`), y `test/panel.sh` lo detecta
y lo dice en vez de dejar una ventana vacía. Las medidas del headless son el
reemplazo: dicen cuánto ocupa cada grupo y cada separador, sin abrir nada.

## Tests

```bash
gjs -m test/metrics.test.js
gjs -m test/details.test.js     # lecturas, visibilidad e historial de las gráficas
gjs -m test/detailPreferences.test.js # intervalo, diseño, duración y lecturas
gjs -m test/disks.test.js       # montajes, espacio, tasas y cancelación
gjs -m test/alternateViews.test.js # resumen y tabla de límites
gjs -m test/network.test.js     # grupo NET, umbrales por dirección y markup
gjs -m test/preferences.test.js # esquema, persistencia, límites y visibilidad
gjs -m test/icons.test.js       # selector de iconos, esquema y persistencia
gjs -m test/stylesheet.test.js  # sintaxis del CSS y clases que usa la barra
./test/vivo.sh                  # la recarga en caliente, medida en un shell real
./test/carga.sh                 # la extensión carga sin errores en un shell headless
```

Cubre los parsers con muestras sintéticas (incluido contador de CPU e interfaz
de red que se reinician), el formato de la línea, el grupo NET con sus umbrales
independientes, los iconos y una lectura real de `/proc` y `hwmon` en esta
máquina. `test/preferences.test.js` compila el XML en un directorio temporal
con `HOME`/`XDG` aislados y `GSETTINGS_BACKEND=memory`, y cubre valores por
defecto, límites asimétricos persistidos, cada interruptor, todo oculto y la
vuelta a activar, y sensores ausentes o parciales.
