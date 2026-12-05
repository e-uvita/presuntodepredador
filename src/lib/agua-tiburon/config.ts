/**
 * Valores del efecto "tiburón mecido por el agua" (copiado de water/).
 *
 * Es el único archivo que hay que tocar para fijar el look. Abre
 * /water/, ajusta en el panel dat.GUI, pulsa "Copiar valores"
 * y pega el resultado aquí, sustituyendo el objeto de abajo.
 */
import { asset } from "../paths";
export interface AguaConfig {
  movimiento: { amplitud: number; tamanoOndas: number; velocidad: number; direccion: number; turbulencia: number; corriente: number; profundidad: number; vaiven: number };
  /** Fondo generado por código; su luz depende de la profundidad del scroll. */
  fondo: { claroArriba: number; oscuroAbajo: number; gradienteVertical: number; manchas: number; escalaManchas: number; rayos: number; hastaElFinal: boolean; recorrido: number; suavizado: number };
  composicion: { desenfoque: number; halo: number; desenfoqueMovimiento: number; opacidad: number; tamano: number; posicionY: number; grano: number };
  degradado: string[];
  texto: { contenido: string; modo: 'oculto' | 'agua' | 'flota'; fuente: string; tamano: number; posicionY: number; opacidad: number };
  archivos: { silueta: string };
  calidad: { pixelRatioMax: number };
}

// ↓↓↓ Pega aquí lo que copia el botón "Copiar valores" ↓↓↓
export const aguaTiburonConfig: AguaConfig = {
  movimiento: {
    amplitud: 1, // cuánto se desplaza la imagen (0 = quieta)
    tamanoOndas: 1, // < 1 ondas largas, > 1 ondas cortas
    velocidad: 1,
    direccion: 14, // grados, 0 = hacia la derecha
    turbulencia: 0.6, // remolinos que rompen la regularidad
    corriente: 0.4, // el fondo fluye continuamente
    profundidad: 0.55, // paralaje: cuánto se mueve el fondo respecto al tiburón (0–1.5)
    vaiven: 0.5, // balanceo propio del tiburón
  },
  fondo: {
    claroArriba: 0.78, // luz del fondo en la superficie (scroll arriba)
    oscuroAbajo: 0.32, // luz del fondo al bajar del todo (oscuro, pero visible)
    gradienteVertical: 0.35, // cuánto más claro es lo alto del cuadro
    manchas: 0.6, // manchas suaves (como la referencia water/public/agua-tiburon/fondo.png)
    escalaManchas: 1.1, // < 1 manchas grandes, > 1 pequeñas
    rayos: 0.35, // rayos de luz desde la superficie (se apagan al bajar)
    hastaElFinal: true, // la profundidad máxima llega al final de la página
    recorrido: 1, // si no: pantallas de scroll de la superficie al fondo
    suavizado: 4, // rapidez con que el color sigue al scroll
  },
  composicion: {
    desenfoque: 0.9, // borde de la silueta (0 = nítido)
    halo: 0.53, // sombra oscura alrededor de la silueta
    desenfoqueMovimiento: 0.4,
    opacidad: 1,
    tamano: 1, // escala de la silueta
    posicionY: 0, // % hacia abajo (−30 a 30)
    grano: 0.4,
  },
  // Mapa de degradado, de oscuro a claro
  degradado: ['#16172a', '#28345e', '#4a6aa6', '#6b98e0', '#cfd8ee'],
  texto: {
    contenido: 'TIBURÓN',
    modo: 'oculto', // 'oculto' | 'agua' | 'flota'
    fuente: 'Archivo Black', // debe estar cargada en la página
    tamano: 20, // % de la altura
    posicionY: 85, // % desde arriba
    opacidad: 0.8,
  },
  archivos: {
    silueta: asset('agua-tiburon/tiburon.svg'),
  },
  calidad: {
    pixelRatioMax: 2, // bajar a 1 en equipos lentos
  },
};
// ↑↑↑ Hasta aquí ↑↑↑
export type Parcial<T> = { [K in keyof T]?: T[K] extends readonly unknown[] ? T[K] : T[K] extends object ? Parcial<T[K]> : T[K] };

/** Preajustes de movimiento para el panel. */
export const preajustes: Record<string, Parcial<AguaConfig>> = {
  Calma: { movimiento: { amplitud: 0.5, velocidad: 0.55, turbulencia: 0.35, corriente: 0.2, vaiven: 0.3 } },
  Corriente: { movimiento: { ...aguaTiburonConfig.movimiento } },
  'Marea fuerte': { movimiento: { amplitud: 1.9, velocidad: 1.5, turbulencia: 1.1, corriente: 0.9, vaiven: 1, tamanoOndas: 1.3 } },
};

/** Mezcla profunda: los arreglos se reemplazan completos. */
export function mezclar<T>(base: T, extra: unknown): T {
  if (!extra || typeof extra !== 'object') return base;
  for (const [k, v] of Object.entries(extra as Record<string, unknown>)) {
    const actual = (base as Record<string, unknown>)[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && actual && typeof actual === 'object' && !Array.isArray(actual)) mezclar(actual, v);
    else if (actual !== undefined) (base as Record<string, unknown>)[k] = Array.isArray(v) ? [...v] : v;
  }
  return base;
}

export const copiaConfig = (): AguaConfig => JSON.parse(JSON.stringify(aguaTiburonConfig));
