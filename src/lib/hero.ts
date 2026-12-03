import { initWaterTitle } from "./water-title";

export function initHero(root: HTMLElement) {
  const synopsis = document.querySelector<HTMLElement>("#sinopsis");
  let scrollGestureHandled = false;
  let touchStartY = 0;
  let resizeTimer = 0;

  const waterTitle = root.querySelector<HTMLElement>("[data-water-title]");

  function setHeroHeight() {
    root.style.setProperty("--hero-height", `${window.innerHeight}px`);
    fitTitle();
  }

  // The hero's flexible spaces shrink first when the screen is short. If the
  // content still overflows with them at their minimum, the hero grows (the
  // CSS never clips it); here the title shrinks by that overflow instead so
  // the buttons stay on screen, down to a legible minimum.
  function fitTitle() {
    if (!waterTitle) return;
    root.style.removeProperty("--hero-title-max-width");
    const overflow = root.offsetHeight - window.innerHeight;
    if (overflow <= 0) return;
    const { width, height } = waterTitle.getBoundingClientRect();
    if (!width || !height) return;
    const minHeight = 3 * Number.parseFloat(getComputedStyle(root).fontSize);
    const fitted = Math.max(height - overflow, minHeight);
    root.style.setProperty("--hero-title-max-width", `${Math.floor((fitted * width) / height)}px`);
  }

  function moveToSynopsis(force = false) {
    if (
      !synopsis ||
      (scrollGestureHandled && !force) ||
      (!force && Math.abs(root.getBoundingClientRect().top) > 2) ||
      // On short screens the hero grows past the viewport so nothing is cut:
      // let the gesture scroll normally down to the buttons.
      (!force && root.offsetHeight > window.innerHeight + 2)
    ) {
      return false;
    }
    scrollGestureHandled = true;
    window.scrollTo({
      top: synopsis.getBoundingClientRect().top + window.scrollY,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
    window.setTimeout(() => {
      scrollGestureHandled = false;
    }, 900);
    return true;
  }

  const synopsisButton = root.querySelector<HTMLAnchorElement>(
    'a[href="#sinopsis"]',
  );
  const onSynopsisClick = (event: MouseEvent) => {
    if (!moveToSynopsis(true)) return;
    event.preventDefault();
    if (window.location.hash !== "#sinopsis") {
      history.pushState(null, "", "#sinopsis");
    }
  };
  const onResize = () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(setHeroHeight, 150);
  };

  setHeroHeight();
  // The fit depends on the height of everything around the title, and that
  // changes after the first layout: web fonts swap in (font-display: swap)
  // and rewrap the tagline and buttons, and `document.fonts.ready` can resolve
  // before they do. Re-fit whenever those elements actually change size, once
  // per frame. The title is not observed: fitTitle resizes it.
  let fitFrame = 0;
  const scheduleFit = () => {
    cancelAnimationFrame(fitFrame);
    fitFrame = requestAnimationFrame(fitTitle);
  };
  const fitObserver = new ResizeObserver(scheduleFit);
  root
    .querySelectorAll(".hero__nav, .hero__tagline, .hero__actions")
    .forEach((element) => fitObserver.observe(element));
  window.addEventListener("load", scheduleFit, { once: true });
  synopsisButton?.addEventListener("click", onSynopsisClick);
  window.addEventListener("resize", onResize, { passive: true });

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
    window.clearTimeout(resizeTimer);
    cancelAnimationFrame(frame);
    cancelAnimationFrame(fitFrame);
    fitObserver.disconnect();
    window.removeEventListener("load", scheduleFit);
    observer.disconnect();
    water?.dispose();
    reduceMotion.removeEventListener("change", preferenceChanged);
    document.removeEventListener("visibilitychange", update);
    root.removeEventListener("wheel", onWheel);
    root.removeEventListener("touchstart", onTouchStart);
    root.removeEventListener("touchmove", onTouchMove);
    synopsisButton?.removeEventListener("click", onSynopsisClick);
    window.removeEventListener("resize", onResize);
  });
  update();
}
