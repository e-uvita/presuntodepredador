/**
 * Monta el efecto en cada <AguaTiburon />. Se ejecuta en el cliente.
 * Compatible con View Transitions de Astro.
 */
import { crearAguaTiburon, type AppAgua } from "./engine";
import { copiaConfig, mezclar } from "./config";
import { guiRequested } from "../gui";

const activos = new Set<{ app: AppAgua; gui?: { destroy(): void } }>();

export function montarTodos() {
  document
    .querySelectorAll<HTMLElement>("[data-agua-tiburon]:not([data-montado])")
    .forEach(async (el) => {
      el.dataset.montado = "1";
      const canvas = el.querySelector("canvas")!;
      const conGui = el.dataset.gui === "1" || guiRequested(el);
      const guardar = el.dataset.guardar === "1";
      const config = mezclar(copiaConfig(), JSON.parse(el.dataset.config || "{}"));
      try {
        if (conGui && guardar) {
          const { leerGuardado } = await import("./panel");
          mezclar(config, leerGuardado());
        }
        const app = await crearAguaTiburon(canvas, config);
        const item: { app: AppAgua; gui?: { destroy(): void } } = { app };
        if (conGui) {
          const { crearPanel } = await import("./panel");
          item.gui = await crearPanel(app, { guardar, raiz: el });
        }
        activos.add(item);
        el.dataset.listo = "1";
      } catch (e) {
        el.dataset.error = "1";
        console.error("[agua-tiburon]", e);
      }
    });
}

document.addEventListener("astro:before-swap", () => {
  activos.forEach(({ app, gui }) => {
    app.destruir();
    gui?.destroy();
  });
  activos.clear();
});
