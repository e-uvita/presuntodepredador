import { initWaterTitle } from "./water-title";

export function initHero(root: HTMLElement) {
  const synopsis = document.querySelector<HTMLElement>("#sinopsis");
  let scrollGestureHandled = false;
  let touchStartY = 0;

  function moveToSynopsis() {
    if (
      !synopsis ||
      scrollGestureHandled ||
      Math.abs(root.getBoundingClientRect().top) > 2
    ) {
      return false;
    }
    scrollGestureHandled = true;
    synopsis.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => {
      scrollGestureHandled = false;
    }, 900);
    return true;
  }

  const onWheel = (event: WheelEvent) => {
    if (event.deltaY > 0 && moveToSynopsis()) event.preventDefault();
  };
  const onTouchStart = (event: TouchEvent) => {
    touchStartY = event.touches[0]?.clientY ?? 0;
  };
  const onTouchMove = (event: TouchEvent) => {
    const currentY = event.touches[0]?.clientY ?? touchStartY;
    if (touchStartY - currentY > 24 && moveToSynopsis()) event.preventDefault();
  };
  root.addEventListener("wheel", onWheel, { passive: false });
  root.addEventListener("touchstart", onTouchStart, { passive: true });
  root.addEventListener("touchmove", onTouchMove, { passive: false });

  const title = root.querySelector<HTMLElement>("[data-water-title]")!;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const connection = (
    navigator as Navigator & { connection?: { saveData: boolean } }
  ).connection;
  let paused = reduceMotion.matches || Boolean(connection?.saveData);
  let visible = true;
  let frame = 0;
  let previous = 0;
  let time = 0;
  let water: ReturnType<typeof initWaterTitle> | undefined;

  function animate(now: number) {
    if (now - previous >= 1000 / 30) {
      time += Math.min((now - previous) / 1000, 0.1);
      previous = now;
      water?.draw(time);
    }
    frame = requestAnimationFrame(animate);
  }

  function update() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (paused || !visible || document.hidden) {
      return;
    }
    water ??= initWaterTitle(title);
    previous = performance.now();
    frame = requestAnimationFrame(animate);
  }

  const observer = new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting);
    update();
  });
  observer.observe(root);
  const preferenceChanged = () => {
    paused = reduceMotion.matches;
    update();
  };
  reduceMotion.addEventListener("change", preferenceChanged);
  document.addEventListener("visibilitychange", update);
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    cancelAnimationFrame(frame);
    observer.disconnect();
    water?.dispose();
    reduceMotion.removeEventListener("change", preferenceChanged);
    document.removeEventListener("visibilitychange", update);
    root.removeEventListener("wheel", onWheel);
    root.removeEventListener("touchstart", onTouchStart);
    root.removeEventListener("touchmove", onTouchMove);
  });
  update();
}
