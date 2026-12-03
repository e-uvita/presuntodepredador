# Tiburón mecido por el agua · para Astro

El efecto ya está armado: el fondo y la silueta de la alumna, solo con movimiento de agua (oleaje, turbulencia, corriente del fondo y vaivén). Para ajustarlo no hace falta tocar shaders, solo valores.

Probado con Astro 7.4 y lil-gui 0.21.

## 1. Instalar

Copia las carpetas `src/` y `public/` de este zip en la raíz del proyecto (se suman a las que ya existen, no reemplazan nada) e instala el panel:

```bash
npm i lil-gui
```

Quedan así:

```
public/agua-tiburon/fondo.png        ← fondo (exportado de fondo.svg)
public/agua-tiburon/tiburon.svg      ← silueta (blanco.svg)
src/components/AguaTiburon.astro     ← el componente
src/lib/agua-tiburon/config.ts       ← ★ los valores: lo único que se edita
src/lib/agua-tiburon/engine.ts       ← motor WebGL2 (no tocar)
src/lib/agua-tiburon/montar.ts       ← lo monta en el navegador (no tocar)
src/lib/agua-tiburon/panel.ts        ← panel lil-gui
src/lib/agua-tiburon/shaders/*.glsl  ← shaders
src/pages/referencia/agua.astro      ← URL de referencia
```

## 2. La URL de referencia

Abre **`/referencia/agua`** (`npm run dev` → http://localhost:4321/referencia/agua).

- Ves el efecto con el panel abierto.
- Lo que muevas se recuerda en ese navegador, aunque recargues.
- **Copiar valores** copia el bloque completo de configuración.
- **Restablecer** vuelve a lo que diga `config.ts`.
- **Revisar → Vista → Campo de movimiento** muestra en color hacia dónde se desplaza cada zona; **Quieto** muestra la composición sin animar.

## 3. Fijar los valores

1. Ajusta en `/referencia/agua`.
2. Pulsa **Copiar valores**.
3. En `src/lib/agua-tiburon/config.ts`, reemplaza el bloque entre `↓↓↓` y `↑↑↑` con lo copiado.

Desde ese momento todas las páginas usan esos valores.

## 4. Usarlo en cualquier página

```astro
---
import AguaTiburon from '../components/AguaTiburon.astro';
---
<AguaTiburon />
```

Cambiar solo algunos valores en una página concreta:

```astro
<AguaTiburon config={{ movimiento: { amplitud: 1.4, velocidad: 0.7 } }} />
```

Ver el panel en cualquier página sin tocar código: añade `?gui` a la URL (por ejemplo `/proyecto?gui`). Sin `?gui` el panel no se descarga.

El componente ocupa el 100 % del ancho con proporción 2:1, como el PSD. Para otro tamaño, pásale una clase: `<AguaTiburon class="mi-cartel" />`. Lo que pongas dentro de `<AguaTiburon>…</AguaTiburon>` se dibuja encima del lienzo (útil para el texto HTML de la escena).

## Qué hace cada valor

| Grupo | Valor | Efecto |
|---|---|---|
| movimiento | amplitud | Cuánto se desplaza la imagen. 0 la deja quieta. |
| | tamanoOndas | Menos de 1: ondas largas y lentas. Más de 1: ondas cortas. |
| | velocidad | Ritmo general. |
| | direccion | Hacia dónde va el agua, en grados (0 = derecha, 90 = arriba). |
| | turbulencia | Remolinos que rompen la regularidad. |
| | corriente | El fondo fluye continuamente. |
| | profundidad | Cuánto se mueve el fondo comparado con el tiburón; menos = más lejos. |
| | vaiven | Balanceo propio, lento, del tiburón. |
| composicion | color | `'degradado'` (como el PSD) u `'original'` (colores del fondo). |
| | desenfoque | Suavidad del borde de la silueta. 0 = nítido. |
| | halo | Sombra oscura alrededor de la silueta. |
| | desenfoqueMovimiento | Arrastre de la silueta en la dirección del agua. |
| | tamano, posicionY | Escala y posición vertical (%) de la silueta. |
| | nivelFondo | Brillo del fondo antes del mapa de degradado. |
| | grano | Ruido fino (como el "Añadir ruido" del PSD). |
| degradado | 5 colores | Mapa de degradado, de oscuro a claro. |
| texto | modo | `'oculto'`, `'agua'` (se mueve con el agua) o `'flota'` (casi quieto, encima). |
| | fuente | Nombre CSS de la fuente; tiene que estar cargada en la página. |
| archivos | fondo, silueta | Rutas dentro de `public/`. |
| calidad | pixelRatioMax | Bájalo a 1 si va lento en algún equipo. |

## Cambiar los archivos

- **Fondo:** el PNG que viene dentro de `fondo.svg` mide solo 192 × 98 px, por eso se ve tan suave. Para la pieza final exporta el fondo a la resolución del cartel (por ejemplo 3840 × 1920, PNG o JPG) y reemplaza `public/agua-tiburon/fondo.png`, o cambia la ruta en `archivos.fondo`.
- **Silueta:** cualquier SVG con `viewBox` y uno o más `<path>` rellenos (como `blanco.svg`). Se rasteriza desde el vector, así que no pierde calidad. Si el SVG trae `transform` en grupos, aplánalos antes en Illustrator (Objeto → Expandir). También acepta PNG con transparencia.

## Notas

- Usa WebGL2 (todos los navegadores actuales).
- Se pausa solo cuando sale de la pantalla y arranca en pausa si el sistema pide movimiento reducido.
- Compatible con View Transitions (`<ClientRouter />`): se desmonta y se vuelve a montar al cambiar de página.
- Para quitar la página de referencia en producción, borra `src/pages/referencia/agua.astro`. Ya lleva `noindex`.
