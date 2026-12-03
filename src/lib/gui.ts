// Panel dat.gui compartido: los efectos que se ajustan en vivo (título con
// agua, agua del hero) añaden sus carpetas al mismo panel. Se carga bajo
// demanda, así dat.gui nunca entra en el bundle normal.
import type { GUI } from "dat.gui";

let guiPromise: Promise<GUI> | undefined;

export function getGui() {
  guiPromise ??= import("dat.gui").then(({ GUI }) => {
    const gui = new GUI({ width: 320 });
    const container = gui.domElement.parentElement;
    if (container) container.style.zIndex = "1000";
    // En pantallas estrechas taparía la página: empieza cerrado.
    if (window.innerWidth < 700) gui.close();
    return gui;
  });
  return guiPromise;
}

/** Whether this page opens the panel: `?gui` in the URL or a `data-gui` ancestor. */
export function guiRequested(element?: Element) {
  return (
    new URLSearchParams(window.location.search).has("gui") ||
    Boolean(element?.closest("[data-gui]"))
  );
}
