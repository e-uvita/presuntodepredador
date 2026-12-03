/**
 * Panel de ajustes con lil-gui. Solo valores: nada técnico.
 * Aparece en /referencia/agua, o en cualquier página que use el
 * componente si se añade ?gui a la URL.
 */
import GUI from 'lil-gui';
import type { AppAgua, Vista } from './engine';
import { copiaConfig, mezclar, preajustes, type AguaConfig } from './config';

const CLAVE = 'agua-tiburon:ajustes';

export function leerGuardado(): Partial<AguaConfig> | null {
  try { return JSON.parse(localStorage.getItem(CLAVE) || 'null'); } catch { return null; }
}

export function crearPanel(app: AppAgua, opciones: { guardar?: boolean; contenedor?: HTMLElement } = {}) {
  const c = app.config;
  const gui = new GUI({ title: 'Agua · tiburón', width: 300, container: opciones.contenedor });
  const guardar = () => { if (opciones.guardar) try { localStorage.setItem(CLAVE, JSON.stringify(c)); } catch { /* sin almacenamiento */ } };
  gui.onChange(guardar);

  const acciones = {
    preajuste: 'Corriente',
    vista: app.vista as Vista,
    pausa: () => { app.pausar(!app.pausado); bPausa.name(app.pausado ? 'Reproducir' : 'Pausa'); },
    copiar: async () => {
      const texto = `export const aguaTiburonConfig: AguaConfig = ${JSON.stringify(c, null, 2)};`;
      try { await navigator.clipboard.writeText(texto); bCopiar.name('Copiado ✓'); }
      catch { console.log(texto); bCopiar.name('Copiado en la consola'); }
      setTimeout(() => bCopiar.name('Copiar valores'), 1800);
    },
    restablecer: () => {
      try { localStorage.removeItem(CLAVE); } catch { /* nada */ }
      mezclar(c, copiaConfig());
      todo();
    },
  };
  const todo = () => {
    gui.controllersRecursive().forEach((k) => k.updateDisplay());
    app.rehornear();
    app.redibujarTexto();
    guardar();
  };

  gui.add(acciones, 'preajuste', Object.keys(preajustes)).name('Preajuste').onChange((n: string) => {
    mezclar(c, JSON.parse(JSON.stringify(preajustes[n])));
    todo();
  });
  const bPausa = gui.add(acciones, 'pausa').name(app.pausado ? 'Reproducir' : 'Pausa');

  const m = gui.addFolder('Movimiento del agua');
  m.add(c.movimiento, 'amplitud', 0, 3, 0.01).name('Amplitud');
  m.add(c.movimiento, 'tamanoOndas', 0.3, 3, 0.01).name('Tamaño de las ondas');
  m.add(c.movimiento, 'velocidad', 0, 3, 0.01).name('Velocidad');
  m.add(c.movimiento, 'direccion', 0, 360, 1).name('Dirección (°)');
  m.add(c.movimiento, 'turbulencia', 0, 2, 0.01).name('Turbulencia');
  m.add(c.movimiento, 'corriente', 0, 2, 0.01).name('Corriente del fondo');
  m.add(c.movimiento, 'profundidad', 0, 1.5, 0.01).name('Profundidad del fondo');
  m.add(c.movimiento, 'vaiven', 0, 2, 0.01).name('Vaivén del tiburón');

  const k = gui.addFolder('Composición');
  k.add(c.composicion, 'color', { 'Mapa de degradado': 'degradado', 'Colores del fondo': 'original' }).name('Color');
  k.add(c.composicion, 'desenfoque', 0, 2.5, 0.01).name('Desenfoque').onChange(app.rehornear);
  k.add(c.composicion, 'halo', 0, 1, 0.01).name('Halo oscuro');
  k.add(c.composicion, 'desenfoqueMovimiento', 0, 2, 0.01).name('Desenfoque de movimiento');
  k.add(c.composicion, 'opacidad', 0, 1, 0.01).name('Opacidad de la silueta');
  k.add(c.composicion, 'tamano', 0.5, 1.3, 0.01).name('Tamaño de la silueta').onChange(app.rehornear);
  k.add(c.composicion, 'posicionY', -30, 30, 0.5).name('Posición vertical (%)').onChange(app.rehornear);
  k.add(c.composicion, 'nivelFondo', 0.3, 1, 0.01).name('Nivel del fondo');
  k.add(c.composicion, 'grano', 0, 1.5, 0.01).name('Grano');

  const d = gui.addFolder('Mapa de degradado');
  ['Sombras', 'Oscuros', 'Medios', 'Brillo', 'Luces'].forEach((n, i) => d.addColor(c.degradado as unknown as Record<string, string>, String(i)).name(n));
  d.close();

  const t = gui.addFolder('Tipografía');
  t.add(c.texto, 'contenido').name('Texto').onFinishChange(app.redibujarTexto);
  t.add(c.texto, 'modo', { Oculto: 'oculto', 'Se mueve con el agua': 'agua', 'Flota encima': 'flota' }).name('Modo');
  t.add(c.texto, 'fuente').name('Fuente').onFinishChange(app.redibujarTexto);
  t.add(c.texto, 'tamano', 5, 50, 0.5).name('Tamaño (%)');
  t.add(c.texto, 'posicionY', 5, 95, 0.5).name('Posición desde arriba (%)');
  t.add(c.texto, 'opacidad', 0, 1, 0.01).name('Opacidad');
  t.close();

  const v = gui.addFolder('Revisar');
  v.add(acciones, 'vista', { Final: 'final', 'Campo de movimiento': 'campo', Quieto: 'quieto' }).name('Vista')
    .onChange((x: Vista) => { app.vista = x; });
  const bCopiar = v.add(acciones, 'copiar').name('Copiar valores');
  v.add(acciones, 'restablecer').name('Restablecer');

  return gui;
}
