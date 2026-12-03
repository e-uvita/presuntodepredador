/**
 * Panel de ajustes del agua del hero con dat.gui (porte del panel lil-gui de
 * water/). Comparte el panel con el título (src/lib/gui.ts). Aparece en
 * /exploracion/agua/, o en cualquier página que use el componente con ?gui.
 */
import type { GUI, GUIController } from "dat.gui";
import { getGui } from "../gui";
import type { AppAgua, Vista } from "./engine";
import { copiaConfig, fondos, mezclar, preajustes, type AguaConfig } from "./config";

const CLAVE = "agua-tiburon:ajustes";

export function leerGuardado(): Partial<AguaConfig> | null {
  try {
    return JSON.parse(localStorage.getItem(CLAVE) || "null");
  } catch {
    return null;
  }
}

/** Todos los controladores de una carpeta y sus subcarpetas. */
function controladores(gui: GUI): GUIController[] {
  const internals = gui as GUI & { __controllers: GUIController[]; __folders: Record<string, GUI> };
  return [
    ...internals.__controllers,
    ...Object.values(internals.__folders).flatMap(controladores),
  ];
}

export async function crearPanel(
  app: AppAgua,
  opciones: { guardar?: boolean; raiz?: HTMLElement } = {},
) {
  const c = app.config;
  const raiz = await getGui();
  const gui = raiz.addFolder("Agua · tiburón (hero)");
  const guardar = () => {
    if (!opciones.guardar) return;
    try {
      localStorage.setItem(CLAVE, JSON.stringify(c));
    } catch {
      // Sin almacenamiento: los ajustes duran hasta recargar.
    }
  };
  // dat.gui no tiene un onChange global: cada control llama a `cambio`.
  const cambio = (extra?: () => void) => () => {
    extra?.();
    guardar();
  };
  const fondoLista = Object.values(fondos);
  const sombra = opciones.raiz?.closest(".hero")?.querySelector<HTMLElement>(".hero__shade");

  const acciones = {
    preajuste: "Corriente",
    vista: app.vista as Vista,
    sombra: 1,
    pausa: () => {
      app.pausar(!app.pausado);
      bPausa.name(app.pausado ? "Reproducir" : "Pausa");
    },
    copiar: async () => {
      const texto = `export const aguaTiburonConfig: AguaConfig = ${JSON.stringify(c, null, 2)};`;
      console.info(`[agua-tiburon]\n${texto}`);
      try {
        await navigator.clipboard.writeText(texto);
        bCopiar.name("Copiado ✓");
      } catch {
        bCopiar.name("Copiado en la consola");
      }
      setTimeout(() => bCopiar.name("Copiar valores"), 1800);
    },
    restablecer: () => {
      try {
        localStorage.removeItem(CLAVE);
      } catch {
        // nada
      }
      mezclar(c, copiaConfig());
      todo();
      void app.cargarFondo(c.archivos.fondo);
    },
  };
  const todo = () => {
    controladores(gui).forEach((k) => k.updateDisplay());
    app.rehornear();
    void app.redibujarTexto();
    guardar();
  };

  gui
    .add(acciones, "preajuste", Object.keys(preajustes))
    .name("Preajuste")
    .onChange((n: string) => {
      mezclar(c, JSON.parse(JSON.stringify(preajustes[n] ?? {})));
      todo();
    });
  const bPausa = gui.add(acciones, "pausa").name(app.pausado ? "Reproducir" : "Pausa");

  // Un ajuste guardado puede apuntar a un fondo que ya no está en la lista.
  if (!fondoLista.includes(c.archivos.fondo)) c.archivos.fondo = fondoLista[0] ?? c.archivos.fondo;
  const h = gui.addFolder("Hero");
  h.add(c.archivos, "fondo", fondos)
    .name("Fondo")
    .onChange(cambio(() => void app.cargarFondo(c.archivos.fondo)));
  if (sombra) {
    h.add(acciones, "sombra", 0, 1, 0.01)
      .name("Sombra del hero")
      .onChange((v: number) => {
        sombra.style.opacity = String(v);
      });
  }
  h.open();

  const m = gui.addFolder("Movimiento del agua");
  m.add(c.movimiento, "amplitud", 0, 3, 0.01).name("Amplitud").onChange(cambio());
  m.add(c.movimiento, "tamanoOndas", 0.3, 3, 0.01).name("Tamaño de las ondas").onChange(cambio());
  m.add(c.movimiento, "velocidad", 0, 3, 0.01).name("Velocidad").onChange(cambio());
  m.add(c.movimiento, "direccion", 0, 360, 1).name("Dirección (°)").onChange(cambio());
  m.add(c.movimiento, "turbulencia", 0, 2, 0.01).name("Turbulencia").onChange(cambio());
  m.add(c.movimiento, "corriente", 0, 2, 0.01).name("Corriente del fondo").onChange(cambio());
  m.add(c.movimiento, "profundidad", 0, 1.5, 0.01).name("Profundidad del fondo").onChange(cambio());
  m.add(c.movimiento, "vaiven", 0, 2, 0.01).name("Vaivén del tiburón").onChange(cambio());
  m.open();

  const k = gui.addFolder("Composición");
  k.add(c.composicion, "color", { "Mapa de degradado": "degradado", "Colores del fondo": "original" })
    .name("Color")
    .onChange(cambio());
  k.add(c.composicion, "desenfoque", 0, 2.5, 0.01).name("Desenfoque").onChange(cambio(app.rehornear));
  k.add(c.composicion, "halo", 0, 1, 0.01).name("Halo oscuro").onChange(cambio());
  k.add(c.composicion, "desenfoqueMovimiento", 0, 2, 0.01).name("Desenfoque de movimiento").onChange(cambio());
  k.add(c.composicion, "opacidad", 0, 1, 0.01).name("Opacidad de la silueta").onChange(cambio());
  k.add(c.composicion, "tamano", 0.5, 1.3, 0.01).name("Tamaño de la silueta").onChange(cambio(app.rehornear));
  k.add(c.composicion, "posicionY", -30, 30, 0.5).name("Posición vertical (%)").onChange(cambio(app.rehornear));
  k.add(c.composicion, "nivelFondo", 0.3, 1, 0.01).name("Nivel del fondo").onChange(cambio());
  k.add(c.composicion, "grano", 0, 1.5, 0.01).name("Grano").onChange(cambio());
  k.open();

  const d = gui.addFolder("Mapa de degradado");
  ["Sombras", "Oscuros", "Medios", "Brillo", "Luces"].forEach((n, i) =>
    d.addColor(c.degradado as unknown as Record<string, string>, String(i)).name(n).onChange(cambio()),
  );

  const t = gui.addFolder("Tipografía en el agua");
  t.add(c.texto, "contenido").name("Texto").onFinishChange(cambio(() => void app.redibujarTexto()));
  t.add(c.texto, "modo", { Oculto: "oculto", "Se mueve con el agua": "agua", "Flota encima": "flota" })
    .name("Modo")
    .onChange(cambio());
  t.add(c.texto, "fuente").name("Fuente").onFinishChange(cambio(() => void app.redibujarTexto()));
  t.add(c.texto, "tamano", 5, 50, 0.5).name("Tamaño (%)").onChange(cambio());
  t.add(c.texto, "posicionY", 5, 95, 0.5).name("Posición desde arriba (%)").onChange(cambio());
  t.add(c.texto, "opacidad", 0, 1, 0.01).name("Opacidad").onChange(cambio());

  const v = gui.addFolder("Revisar");
  v.add(acciones, "vista", { Final: "final", "Campo de movimiento": "campo", Quieto: "quieto" })
    .name("Vista")
    .onChange((x: Vista) => {
      app.vista = x;
    });
  const bCopiar = v.add(acciones, "copiar").name("Copiar valores");
  v.add(acciones, "restablecer").name("Restablecer");
  v.open();

  gui.open();
  return { destroy: () => raiz.removeFolder(gui) };
}
