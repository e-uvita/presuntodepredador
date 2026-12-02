/**
 * Navegación suave entre capítulos.
 *
 * Carga la página del capítulo con fetch y sustituye el <main>, pero conserva
 * los mismos <video> y <audio>. Safari en iOS concede el permiso de reproducir
 * con sonido al elemento que recibió el gesto del usuario, y Chrome a la
 * activación del documento: mantener ambos hace que el clic inicial siga
 * valiendo en los capítulos siguientes. La pantalla completa del documento
 * tampoco se interrumpe. Si algo falla, se recurre a la navegación normal.
 */
import { fadeOutAudio } from "./audio-fade";

export interface PlayerHandle {
  root: HTMLElement;
  video: HTMLVideoElement;
  audio: HTMLAudioElement;
  master: HTMLMediaElement;
  dispose(): void;
}

export type MountPlayer = (
  root: HTMLElement,
  options: { continuation: boolean },
) => PlayerHandle;

const PLAYER = "[data-panorama-player]";
const pages = new Map<string, Promise<Document>>();
let mount: MountPlayer | undefined;
let current: PlayerHandle | undefined;
let currentKey = "";
let ticket = 0;

function keyOf(href: string) {
  const url = new URL(href, location.href);
  return url.origin === location.origin ? url.pathname + url.search : undefined;
}

function fade(element: HTMLElement, to: 0 | 1, duration: number) {
  if (
    typeof element.animate !== "function" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return Promise.resolve();
  return element
    .animate([{ opacity: to ? 0 : 1 }, { opacity: to }], {
      duration,
      easing: "ease",
      fill: to ? "none" : "forwards",
    })
    .finished.then(
      () => undefined,
      () => undefined,
    );
}

export function prefetchChapter(href: string) {
  const key = keyOf(href);
  if (!key) return;
  let page = pages.get(key);
  if (!page) {
    page = fetch(key, { credentials: "same-origin" })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      })
      .then((html) => new DOMParser().parseFromString(html, "text/html"));
    pages.set(key, page);
    page.catch(() => pages.delete(key));
  }
  return page;
}

export function prefetchWhenIdle(href: string) {
  const run = () => void prefetchChapter(href)?.catch(() => {});
  if (typeof window.requestIdleCallback === "function")
    window.requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 1500);
}

function syncVideo(live: HTMLVideoElement, next: HTMLVideoElement) {
  for (const name of ["poster", "aria-label"]) {
    const value = next.getAttribute(name);
    if (value === null) live.removeAttribute(name);
    else live.setAttribute(name, value);
  }
  live.className = next.className;
  const src = next.getAttribute("src");
  if (src && live.getAttribute("src") !== src) live.setAttribute("src", src);
  else live.currentTime = 0;
}

function copyMeta(next: Document, selector: string) {
  const content = next.head.querySelector(selector)?.getAttribute("content");
  const target = document.head.querySelector(selector);
  if (target && content != null) target.setAttribute("content", content);
}

export async function goToChapter(href: string, { push = true } = {}) {
  const fallback = () =>
    push ? window.location.assign(href) : window.location.reload();
  const key = keyOf(href);
  const page = prefetchChapter(href);
  const leaving = current;
  if (!mount || !leaving || !key || !page) return fallback();

  const id = ++ticket;
  let next: Document;
  try {
    [next] = await Promise.all([
      page,
      fade(leaving.root, 0, 450),
      fadeOutAudio(leaving.master, 450),
    ]);
  } catch {
    return fallback();
  }
  if (id !== ticket || leaving !== current) return;

  const nextMain = next.querySelector<HTMLElement>("main#contenido");
  const currentMain = leaving.root.closest("main");
  if (!nextMain || !currentMain) return fallback();
  // Se clona y prepara en el documento inerte para que el <video> nuevo nunca
  // empiece a cargar: su lugar lo ocupan los elementos que ya tienen permiso.
  const fresh = nextMain.cloneNode(true) as HTMLElement;
  const root = fresh.querySelector<HTMLElement>(PLAYER);
  const nextVideo = root?.querySelector("video");
  const nextAudio = root?.querySelector("audio");
  if (!root || !nextVideo || !nextAudio) return fallback();

  leaving.dispose();
  syncVideo(leaving.video, nextVideo);
  const slots = [nextVideo, nextAudio].map((element) => {
    const slot = next.createComment("media");
    element.replaceWith(slot);
    return slot;
  });
  document.adoptNode(fresh);
  slots[0]!.replaceWith(leaving.video);
  slots[1]!.replaceWith(leaving.audio);
  currentMain.replaceWith(fresh);

  document.title = next.title;
  for (const selector of [
    'meta[name="description"]',
    'meta[property="og:title"]',
    'meta[property="og:description"]',
  ])
    copyMeta(next, selector);
  if (push) history.pushState({ chapter: key }, "", key);
  currentKey = key;
  current = mount(root, { continuation: true });
  root.focus({ preventScroll: true });
  void fade(root, 1, 600);
}

export function startChapterNavigation(
  root: HTMLElement,
  mountPlayer: MountPlayer,
) {
  mount = mountPlayer;
  currentKey = keyOf(location.href) ?? "";
  current = mount(root, { continuation: false });
  window.addEventListener("popstate", () => {
    const key = keyOf(location.href);
    // Cambios solo de hash (p. ej. el enlace "Saltar al contenido").
    if (!key || key === currentKey) return;
    void goToChapter(location.href, { push: false });
  });
}
