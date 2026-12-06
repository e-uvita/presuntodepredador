import { cueAtTime, parseSrt, type SubtitleCue } from "./srt-parser";
import { initWaterTitle } from "./water-title";
import {
  panoramaFragmentShader,
  panoramaVertexShader,
} from "./panorama-shader";
import { fadeInAudio, muteAudio, resumeAudio } from "./audio-fade";
import {
  goToChapter,
  prefetchChapter,
  prefetchWhenIdle,
  startChapterNavigation,
  type PlayerHandle,
} from "./chapter-navigation";
const formatTime = (seconds: number) =>
  Number.isFinite(seconds)
    ? `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`
    : "00:00";
// Estado que sobrevive entre capítulos. `engaged` y `soundWanted` también se
// guardan en sessionStorage para las navegaciones completas (p. ej. desde el
// inicio); `immersive` solo tiene sentido dentro del mismo documento.
const SESSION_KEY = "presuntodepredador:player";
const session = { engaged: false, soundWanted: true, immersive: false };
try {
  const stored = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "{}");
  session.engaged = stored.engaged === true;
  session.soundWanted = stored.soundWanted !== false;
} catch {
  // sessionStorage no disponible: se empieza sin estado.
}
const saveSession = () => {
  try {
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        engaged: session.engaged,
        soundWanted: session.soundWanted,
      }),
    );
  } catch {
    // Sin persistencia; el estado en memoria basta para la navegación suave.
  }
};
const markEngaged = () => {
  if (session.engaged) return;
  session.engaged = true;
  saveSession();
};

/** Evita que iOS/Android abran el reproductor nativo a pantalla completa. */
function keepInline(video: HTMLVideoElement) {
  video.playsInline = true;
  for (const name of ["playsinline", "webkit-playsinline", "x5-playsinline"])
    video.setAttribute(name, "");
  video.disablePictureInPicture = true;
  video.disableRemotePlayback = true;
}

export function initPlayers() {
  const root = document.querySelector<HTMLElement>("[data-panorama-player]");
  if (root) startChapterNavigation(root, mountPlayer);
}

function mountPlayer(
  root: HTMLElement,
  { continuation }: { continuation: boolean },
): PlayerHandle {
  const video = root.querySelector("video")!;
  const audio = root.querySelector("audio")!;
  const canvas = root.querySelector("canvas")!;
  const controls = root.querySelector<HTMLElement>(".controls")!;
  const play = root.querySelector<HTMLButtonElement>("[data-play]")!;
  const mute = root.querySelector<HTMLButtonElement>("[data-mute]")!;
  const seek = root.querySelector<HTMLInputElement>("[data-seek]")!;
  const time = root.querySelector<HTMLOutputElement>("[data-time]")!;
  const subtitle = root.querySelector<HTMLElement>(".subtitle")!;
  const captions = root.querySelector<HTMLButtonElement>("[data-captions]");
  const nextHref = root.dataset.nextHref;
  const notice = root.querySelector<HTMLElement>("[data-notice]")!;
  const hint = root.querySelector<HTMLElement>(".hint")!;
  const status = root.querySelector<HTMLElement>("[data-status]")!;
  const retry = root.querySelector<HTMLButtonElement>("[data-retry]")!;
  const pausedInfo = root.querySelector<HTMLElement>("[data-paused-info]");
  const pausedTitle = pausedInfo?.querySelector<HTMLElement>("[data-water-title]");
  const endingCredits = root.querySelector<HTMLElement>("[data-ending-credits]");
  const creditsCountdown = endingCredits?.querySelector<HTMLElement>("[data-credits-countdown]");
  const separate = Boolean(root.dataset.audio);
  const hasAudio = separate || root.dataset.hasAudio === "true";
  const master = separate ? audio : video;
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  // Silenciado hasta que un gesto lo permita; true solo si el silencio lo
  // impuso el autoplay (no el usuario con el botón de volumen).
  let autoMuted = false;
  let cues: SubtitleCue[] = [];
  let captionsOn = true;
  let renderOnce = () => {};
  let startRendering = () => {};
  let stopRendering = () => {};
  let titleFrame = 0;
  let titlePrevious = 0;
  let titleTime = 0;
  let titleWater: ReturnType<typeof initWaterTitle> | undefined;
  let controlsIdleTimer = 0;
  let hintTimer = 0;
  let hintFadeTimer = 0;
  let hintStartedAt = 0;
  let introPending = true;
  let creditsTimer = 0;
  let creditsCountdownTimer = 0;
  const endingLeadSeconds = 10;
  const endingReturnSeconds = 20;
  // The hint starts as a prominent intro and, once it has been seen for
  // a few seconds of playback, settles into a discreet label at the top.
  const hintIntroDuration = 3000;
  let hintRemaining = hintIntroDuration;
  let panoramaReady = false;
  video.controls = false;
  keepInline(video);
  // La reproducción arranca desde autoplay(), siempre silenciada primero.
  video.autoplay = false;
  video.muted = true;
  controls.hidden = false;
  video.loop = root.dataset.loop === "true";
  const stopPausedTitle = () => {
    cancelAnimationFrame(titleFrame);
    titleFrame = 0;
  };
  const animatePausedTitle = (now: number) => {
    if (!pausedInfo || pausedInfo.hidden || !master.paused || document.hidden) {
      titleFrame = 0;
      return;
    }
    if (now - titlePrevious >= 1000 / 30) {
      titleTime += Math.min((now - titlePrevious) / 1000, 0.1);
      titlePrevious = now;
      titleWater?.draw(titleTime);
    }
    titleFrame = requestAnimationFrame(animatePausedTitle);
  };
  const startPausedTitle = () => {
    if (
      !pausedInfo ||
      !pausedTitle ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    titleWater ??= initWaterTitle(pausedTitle);
    titlePrevious = performance.now();
    if (!titleFrame) titleFrame = requestAnimationFrame(animatePausedTitle);
  };
  const hidePausedInfo = () => {
    stopPausedTitle();
    if (pausedInfo) {
      pausedInfo.hidden = true;
      pausedInfo.setAttribute("aria-hidden", "true");
    }
  };
  const showPausedInfo = () => {
    if (!pausedInfo || !master.paused || master.ended || !notice.hidden)
      return;
    pausedInfo.hidden = false;
    pausedInfo.setAttribute("aria-hidden", "false");
    startPausedTitle();
  };
  const stopHintCountdown = () => {
    if (!hintTimer) return;
    window.clearTimeout(hintTimer);
    hintTimer = 0;
    hintRemaining = Math.max(
      0,
      hintRemaining - (performance.now() - hintStartedAt),
    );
  };
  const showHint = () => {
    hint.hidden = false;
  };
  const settleHint = () => {
    window.clearTimeout(hintTimer);
    hintTimer = 0;
    hintRemaining = 0;
    if (hint.dataset.mode === "compact" || hintFadeTimer) return;
    hint.dataset.fading = "true";
    hintFadeTimer = window.setTimeout(() => {
      hint.dataset.mode = "compact";
      delete hint.dataset.fading;
      hintFadeTimer = 0;
    }, 700);
  };
  const startHintCountdown = () => {
    if (
      hint.hidden ||
      hint.dataset.mode === "compact" ||
      hint.dataset.fading === "true" ||
      !panoramaReady ||
      master.paused ||
      hintTimer
    )
      return;
    if (hintRemaining <= 0) {
      settleHint();
      return;
    }
    hintStartedAt = performance.now();
    hintTimer = window.setTimeout(settleHint, hintRemaining);
  };
  const revealControls = () => {
    if (
      master.paused &&
      !introPending &&
      pausedInfo &&
      !pausedInfo.hidden
    )
      hidePausedInfo();
    delete root.dataset.controlsHidden;
    if (!master.paused && panoramaReady) startHintCountdown();
    window.clearTimeout(controlsIdleTimer);
    controlsIdleTimer = window.setTimeout(() => {
      root.dataset.controlsHidden = "true";
      if (master.paused) {
        settleHint();
        showPausedInfo();
      }
    }, 3000);
  };
  const chromeTargets = Array.from(
    root.querySelectorAll<HTMLElement>(".back, .badge, .hint, .controls"),
  );
  const handlePointerActivity = (event: PointerEvent) => {
    if (master.paused && pausedInfo && !pausedInfo.hidden) {
      revealControls();
      return;
    }
    const proximity = 64;
    const nearChrome = chromeTargets.some((target) => {
      const rect = target.getBoundingClientRect();
      return (
        event.clientX >= rect.left - proximity &&
        event.clientX <= rect.right + proximity &&
        event.clientY >= rect.top - proximity &&
        event.clientY <= rect.bottom + proximity
      );
    });
    if (nearChrome) revealControls();
  };
  root.addEventListener("pointermove", handlePointerActivity, {
    passive: true,
  });
  root.addEventListener("pointerdown", handlePointerActivity, {
    passive: true,
  });
  root.addEventListener("keydown", revealControls);
  root.addEventListener("focusin", revealControls);
  revealControls();
  if (separate) {
    if (audio.getAttribute("src") !== root.dataset.audio)
      audio.src = root.dataset.audio!;
  } else if (audio.hasAttribute("src")) {
    // <audio> reutilizado de un capítulo anterior con pista separada.
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }
  const error = (message: string) => {
    status.textContent = message;
    notice.hidden = false;
    retry.hidden = false;
  };
  const update = () => {
    const current = master.currentTime || 0;
    const total = master.duration;
    if (
      endingCredits &&
      Number.isFinite(total) &&
      total > 0 &&
      total - current <= endingLeadSeconds
    ) {
      endingCredits.hidden = false;
      endingCredits.setAttribute("aria-hidden", "false");
    }
    seek.max = String(Number.isFinite(total) ? total : 0);
    seek.value = String(current);
    seek.setAttribute(
      "aria-valuetext",
      `${formatTime(current)} de ${formatTime(total)}`,
    );
    seek.style.setProperty(
      "--seek-progress",
      `${Number.isFinite(total) && total > 0 ? (current / total) * 100 : 0}%`,
    );
    time.value = `${formatTime(current)} / ${formatTime(total)}`;
    subtitle.textContent = captionsOn
      ? (cueAtTime(cues, current)?.text ?? "")
      : "";
    play.querySelector<HTMLElement>("[data-icon-play]")!.hidden =
      !master.paused;
    play.querySelector<HTMLElement>("[data-icon-pause]")!.hidden =
      master.paused;
    play.setAttribute(
      "aria-label",
      master.paused ? "Reproducir" : "Pausar",
    );
    mute.querySelector<HTMLElement>("[data-icon-sound]")!.hidden =
      !hasAudio || master.muted;
    mute.querySelector<HTMLElement>("[data-icon-muted]")!.hidden =
      hasAudio && !master.muted;
    mute.setAttribute(
      "aria-label",
      !hasAudio
        ? "Este video no tiene audio"
        : master.muted
          ? "Activar audio"
          : "Silenciar",
    );
  };
  const seekTo = (value: number) => {
    const target = Math.max(
      0,
      Math.min(
        Number.isFinite(master.duration) ? master.duration : 0,
        value,
      ),
    );
    master.currentTime = target;
    if (separate && Number.isFinite(video.duration) && video.duration > 0)
      video.currentTime = video.loop
        ? target % video.duration
        : Math.min(target, video.duration);
    update();
    renderOnce();
  };
  // play() se llama sin await previo para que siga dentro del gesto (iOS).
  const startPlayback = async () => {
    if (master.ended) seekTo(0);
    if (separate) {
      if (Number.isFinite(video.duration) && video.duration > 0)
        video.currentTime = video.loop
          ? audio.currentTime % video.duration
          : Math.min(audio.currentTime, video.duration);
      await Promise.all([video.play(), audio.play()]);
    } else await video.play();
    notice.hidden = true;
  };
  // Distingue una pausa pedida por la interfaz de una impuesta por el navegador.
  let pauseRequested = false;
  const pausePlayback = () => {
    pauseRequested = true;
    master.pause();
    video.pause();
  };
  const unmute = (gesture: boolean) => {
    autoMuted = false;
    if (separate) video.muted = true;
    fadeInAudio(master, { gesture });
  };
  // Ratón, tacto y teclado comparten estas tres acciones, así que escritorio
  // y móvil se comportan igual.
  const toggle = async () => {
    markEngaged();
    if (!master.paused) {
      pausePlayback();
      return;
    }
    // El gesto permite sonido: se recupera el que el autoplay silenció.
    if (hasAudio && autoMuted && session.soundWanted) unmute(true);
    try {
      await startPlayback();
    } catch {
      pausePlayback();
      error("No se pudo reproducir el video. Inténtalo de nuevo.");
    }
    update();
  };
  /** Tap/clic sobre la escena o Espacio: el primero da sonido sin pausar. */
  const activate = () => {
    if (!master.paused && hasAudio && autoMuted) {
      markEngaged();
      session.soundWanted = true;
      saveSession();
      unmute(true);
      update();
      return;
    }
    void toggle();
  };
  const toggleSound = () => {
    markEngaged();
    if (!hasAudio) return;
    if (master.muted) {
      session.soundWanted = true;
      unmute(true);
    } else {
      session.soundWanted = false;
      autoMuted = false;
      muteAudio(master);
    }
    saveSession();
    update();
  };
  const autoplayMuted = async () => {
    muteAudio(master);
    if (separate) video.muted = true;
    autoMuted = hasAudio;
    try {
      await startPlayback();
    } catch {
      if (!signal.aborted) showPausedInfo();
    }
    update();
  };
  // Chrome puede aceptar play() con sonido y pausarlo poco después si el
  // documento no tuvo gesto: en ese caso se sigue en silencio.
  const watchBlockedSound = () => {
    pauseRequested = false;
    const watch = new AbortController();
    const stop = () => watch.abort();
    window.setTimeout(stop, 1500);
    signal.addEventListener("abort", stop, { once: true });
    master.addEventListener(
      "pause",
      () => {
        stop();
        if (!pauseRequested && !master.ended && !signal.aborted)
          void autoplayMuted();
      },
      { signal: watch.signal },
    );
  };
  /**
   * Autoplay normalizado. Con sonido solo si el usuario ya lo activó y este
   * documento conserva el permiso (navegación suave, o activación previa en
   * el documento); si no, silenciado, y el primer tap lo recupera con fundido.
   * Si tampoco se puede en silencio (p. ej. ahorro de energía en iOS), queda
   * la pausa de presentación.
   */
  const autoplay = async () => {
    const soundAllowed =
      continuation || navigator.userActivation?.hasBeenActive === true;
    if (hasAudio && session.engaged && session.soundWanted && soundAllowed) {
      unmute(false);
      try {
        await startPlayback();
        watchBlockedSound();
        update();
        return;
      } catch {
        if (signal.aborted) return;
        pausePlayback();
      }
    }
    await autoplayMuted();
  };
  play.addEventListener("click", () => void toggle());
  // Keep the video tappable when WebGL falls back.
  video.addEventListener("click", activate, { signal });
  mute.addEventListener("click", toggleSound);
  seek.addEventListener("input", () => seekTo(Number(seek.value)));
  captions?.addEventListener("click", () => {
    captionsOn = !captionsOn;
    captions.setAttribute("aria-pressed", String(captionsOn));
    captions.setAttribute(
      "aria-label",
      captionsOn ? "Desactivar subtítulos" : "Activar subtítulos",
    );
    update();
  });
  const fullscreen = root.querySelector<HTMLButtonElement>("[data-fullscreen]")!;
  const fullscreenIcon = fullscreen.querySelector<HTMLElement>("[data-icon-fullscreen]")!;
  const fullscreenExitIcon = fullscreen.querySelector<HTMLElement>("[data-icon-fullscreen-exit]")!;
  const fullscreenClose = root.querySelector<HTMLButtonElement>("[data-fullscreen-close]");
  const webkitVideo = video as HTMLVideoElement & {
    webkitExitFullscreen?: () => void;
  };
  const webkitDocument = document as Document & {
    webkitFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => void;
  };
  // Se pone en pantalla completa el documento (no el reproductor) para que
  // se mantenga al cambiar de capítulo sin recargar.
  const page = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => void;
  };
  const fullscreenActive = () =>
    Boolean(document.fullscreenElement || webkitDocument.webkitFullscreenElement);
  const setImmersive = (on: boolean) => {
    session.immersive = on;
    if (on) root.dataset.immersive = "true";
    else delete root.dataset.immersive;
    updateFullscreenButton();
  };
  // Pantalla completa real (API) o inmersiva (iPhone): en ambos casos el
  // reproductor se fija a toda la pantalla y aparece el botón de cerrar.
  const updateFullscreenButton = () => {
    const isFullscreen = fullscreenActive() || root.dataset.immersive === "true";
    if (isFullscreen) root.dataset.fullscreen = "true";
    else delete root.dataset.fullscreen;
    page.classList.toggle("player-immersive", isFullscreen);
    if (fullscreenClose) fullscreenClose.hidden = !isFullscreen;
    fullscreenIcon.hidden = isFullscreen;
    fullscreenExitIcon.hidden = !isFullscreen;
    fullscreen.setAttribute(
      "aria-label",
      isFullscreen ? "Salir de pantalla completa" : "Pantalla completa",
    );
    fullscreen.title = isFullscreen
      ? "Salir de pantalla completa"
      : "Pantalla completa";
  };
  const exitFullscreen = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (webkitDocument.webkitFullscreenElement)
      webkitDocument.webkitExitFullscreen?.();
    if (root.dataset.immersive === "true") setImmersive(false);
  };
  fullscreenClose?.addEventListener("click", () => {
    markEngaged();
    void exitFullscreen().catch(() => setImmersive(false));
    fullscreen.focus({ preventScroll: true });
  });
  fullscreen.addEventListener("click", async () => {
    markEngaged();
    if (fullscreenActive() || root.dataset.immersive === "true") {
      await exitFullscreen().catch(() => setImmersive(false));
      return;
    }
    try {
      if (page.requestFullscreen)
        await page.requestFullscreen({ navigationUI: "hide" });
      else if (page.webkitRequestFullscreen) page.webkitRequestFullscreen();
      // iPhone solo ofrece pantalla completa para el <video> nativo, que
      // mostraría la imagen equirectangular sin la escena 360: se amplía el
      // reproductor dentro de la página.
      else setImmersive(true);
    } catch {
      setImmersive(true);
    }
  });
  document.addEventListener("fullscreenchange", updateFullscreenButton, {
    signal,
  });
  document.addEventListener("webkitfullscreenchange", updateFullscreenButton, {
    signal,
  });
  // Si iOS abre igualmente el reproductor nativo, se vuelve al modo en línea.
  video.addEventListener(
    "webkitbeginfullscreen",
    () => {
      webkitVideo.webkitExitFullscreen?.();
      setImmersive(true);
    },
    { signal },
  );
  if (continuation && session.immersive) setImmersive(true);
  else setImmersive(false);
  retry.addEventListener("click", () => {
    notice.hidden = true;
    video.load();
    if (separate) audio.load();
    void toggle();
  });
  for (const media of separate ? [video, audio] : [video])
    media.addEventListener(
      "error",
      () => error("No se pudo cargar el contenido."),
      { signal },
    );
  for (const event of [
    "timeupdate",
    "loadedmetadata",
    "durationchange",
    "play",
    "pause",
    "volumechange",
    "seeked",
  ])
    master.addEventListener(event, update, { signal });
  master.addEventListener(
    "pause",
    () => {
      stopHintCountdown();
      revealControls();
    },
    { signal },
  );
  master.addEventListener(
    "play",
    () => {
      introPending = false;
      resumeAudio();
      hidePausedInfo();
      revealControls();
      startHintCountdown();
    },
    { signal },
  );
  master.addEventListener("play", () => startRendering(), { signal });
  master.addEventListener("pause", () => stopRendering(), { signal });
  master.addEventListener("ended", () => {
    hidePausedInfo();
    revealControls();
    video.pause();
    stopRendering();
    update();
    // Sin recarga: el permiso de sonido pasa al capítulo siguiente.
    if (nextHref) {
      void goToChapter(nextHref);
      return;
    }
    if (!endingCredits) return;
    endingCredits.hidden = false;
    endingCredits.setAttribute("aria-hidden", "false");
    if (creditsCountdown) {
      let remaining = endingReturnSeconds;
      creditsCountdown.textContent = `Volverás al inicio en ${remaining} segundos.`;
      creditsCountdownTimer = window.setInterval(() => {
        remaining -= 1;
        if (creditsCountdown)
          creditsCountdown.textContent = `Volverás al inicio en ${remaining} segundos.`;
      }, 1000);
    }
    creditsTimer = window.setTimeout(() => {
      window.location.assign(root.dataset.homeHref || "/");
    }, endingReturnSeconds * 1000);
  }, { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) {
        stopRendering();
        stopPausedTitle();
      } else if (!master.paused) startRendering();
      else if (pausedInfo && !pausedInfo.hidden) startPausedTitle();
    },
    { signal: lifecycle.signal },
  );
  root.addEventListener("keydown", (event) => {
    if (
      event.target instanceof HTMLButtonElement ||
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLAnchorElement
    )
      return;
    if (event.key === " " || event.key.toLowerCase() === "k") {
      event.preventDefault();
      activate();
    } else if (event.key.toLowerCase() === "m" && hasAudio) {
      toggleSound();
    } else if (event.key === "Escape" && root.dataset.immersive === "true") {
      setImmersive(false);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      seekTo(master.currentTime + (event.key === "ArrowRight" ? 5 : -5));
    }
  });
  if (root.dataset.subtitles)
    fetch(root.dataset.subtitles)
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.text();
      })
      .then((text) => {
        cues = parseSrt(text);
        update();
      })
      .catch(() => {
        if (captions) {
          captions.disabled = true;
          captions.title = "Subtítulos no disponibles";
        }
      });
  const projection = root.dataset.projection;
  if (projection === "equirectangular" || projection === "eac") {
    const badge = root.querySelector<HTMLElement>(".badge")!;
    const fallback = () => {
      panoramaReady = false;
      canvas.hidden = true;
      video.classList.remove("canvas-video");
      window.clearTimeout(hintFadeTimer);
      hintFadeTimer = 0;
      delete hint.dataset.fading;
      hint.hidden = true;
      stopHintCountdown();
      badge.textContent = "Video";
    };
    void import("three")
      .then((THREE) => {
        let renderer: import("three").WebGLRenderer;
        try {
          // Sin MSAA: un triángulo a pantalla completa no tiene bordes que suavizar.
          renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
        } catch {
          fallback();
          return;
        }
        if (lifecycle.signal.aborted) {
          renderer.dispose();
          return;
        }
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
        // Un pase: triángulo a pantalla completa; el shader proyecta cada
        // píxel sobre el vídeo (ver lib/panorama-shader.ts).
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
          "position",
          new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
        );
        const texture = new THREE.VideoTexture(video);
        // Valores del vídeo tal cual: sin decodificar/recodificar sRGB.
        texture.colorSpace = THREE.NoColorSpace;
        // El equirectangular da la vuelta: el filtrado cruza la costura.
        if (projection !== "eac") texture.wrapS = THREE.RepeatWrapping;
        const uniforms = {
          map: { value: texture },
          rotation: { value: new THREE.Matrix3() },
          tanHalfFov: { value: new THREE.Vector2(1, 1) },
          videoSize: { value: new THREE.Vector2(1920, 1080) },
          // Intensidad desde el tema (--player-chromatic-aberration); 0 la desactiva.
          dispersion: {
            value: Math.max(
              0,
              Number.parseFloat(
                getComputedStyle(root).getPropertyValue(
                  "--player-chromatic-aberration",
                ),
              ) || 0,
            ),
          },
        };
        const material = new THREE.ShaderMaterial({
          uniforms,
          vertexShader: panoramaVertexShader,
          fragmentShader: panoramaFragmentShader,
          defines: projection === "eac" ? { EAC: "" } : {},
          depthTest: false,
          depthWrite: false,
        });
        const panorama = new THREE.Mesh(geometry, material);
        panorama.frustumCulled = false;
        scene.add(panorama);
        const updateVideoSize = () => {
          if (video.videoWidth && video.videoHeight)
            uniforms.videoSize.value.set(video.videoWidth, video.videoHeight);
        };
        updateVideoSize();
        video.addEventListener("loadedmetadata", updateVideoSize, { signal });
        let longitude = 180;
        let latitude = 0;
        let frame = 0;
        let lastRender = 0;
        let contextAvailable = true;
        let pointer:
          { x: number; y: number; lon: number; lat: number } | undefined;
        let dragged = false;
        const render = () => {
          const phi = THREE.MathUtils.degToRad(90 - latitude);
          const theta = THREE.MathUtils.degToRad(longitude);
          camera.lookAt(
            Math.sin(phi) * Math.cos(theta),
            Math.cos(phi),
            Math.sin(phi) * Math.sin(theta),
          );
          camera.updateMatrixWorld();
          uniforms.rotation.value.setFromMatrix4(camera.matrixWorld);
          renderer.render(scene, camera);
        };
        renderOnce = render;
        const showPanorama = () => {
          if (
            !contextAvailable ||
            video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
          )
            return;
          render();
          canvas.hidden = false;
          video.classList.add("canvas-video");
          panoramaReady = true;
          showHint();
          startHintCountdown();
          badge.textContent = "360°";
        };
        const loop = (now: number) => {
          if (now - lastRender >= 1000 / 30) {
            render();
            lastRender = now;
          }
          frame = requestAnimationFrame(loop);
        };
        startRendering = () => {
          if (
            !frame &&
            !document.hidden &&
            contextAvailable &&
            video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
          )
            frame = requestAnimationFrame(loop);
        };
        stopRendering = () => {
          cancelAnimationFrame(frame);
          frame = 0;
        };
        const resize = () => {
          renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
          renderer.setSize(root.clientWidth, root.clientHeight, false);
          camera.aspect = root.clientWidth / Math.max(root.clientHeight, 1);
          camera.updateProjectionMatrix();
          const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
          uniforms.tanHalfFov.value.set(tanY * camera.aspect, tanY);
          render();
        };
        const observer = new ResizeObserver(resize);
        observer.observe(root);
        lifecycle.signal.addEventListener(
          "abort",
          () => {
            observer.disconnect();
            stopRendering();
            geometry.dispose();
            texture.dispose();
            material.dispose();
            renderer.dispose();
            // Libera el contexto WebGL ya: cada capítulo crea uno nuevo.
            renderer.forceContextLoss();
          },
          { once: true },
        );
        // Tras un seek en pausa, el fotograma nuevo llega a la VideoTexture
        // cuando el navegador lo presenta, no en "seeked": se renderiza entonces.
        video.addEventListener(
          "seeked",
          () => {
            if ("requestVideoFrameCallback" in video)
              video.requestVideoFrameCallback(() => {
                if (!signal.aborted) renderOnce();
              });
            else requestAnimationFrame(() => renderOnce());
          },
          { signal },
        );
        video.addEventListener(
          "loadeddata",
          () => {
            showPanorama();
            if (!master.paused) startRendering();
          },
          {
            signal: lifecycle.signal,
          },
        );
        canvas.addEventListener("webglcontextlost", (event) => {
          event.preventDefault();
          contextAvailable = false;
          stopRendering();
          fallback();
        }, { signal });
        canvas.addEventListener("webglcontextrestored", () => {
          contextAvailable = true;
          resize();
          showPanorama();
          if (!master.paused) startRendering();
        }, { signal });
        canvas.addEventListener("pointerdown", (event) => {
          dragged = false;
          pointer = {
            x: event.clientX,
            y: event.clientY,
            lon: longitude,
            lat: latitude,
          };
          canvas.setPointerCapture(event.pointerId);
        }, { signal });
        canvas.addEventListener("pointermove", (event) => {
          if (!pointer) return;
          if (
            Math.abs(pointer.x - event.clientX) > 8 ||
            Math.abs(pointer.y - event.clientY) > 8
          )
            dragged = true;
          longitude = pointer.lon + (pointer.x - event.clientX) * 0.12;
          latitude = Math.max(
            -85,
            Math.min(85, pointer.lat + (event.clientY - pointer.y) * 0.12),
          );
          render();
        }, { signal });
        canvas.addEventListener("pointerup", () => {
          pointer = undefined;
        }, { signal });
        canvas.addEventListener("pointercancel", () => {
          pointer = undefined;
        }, { signal });
        // Once the panorama canvas covers the video, a tap on it should
        // still start or pause playback. A drag remains camera movement.
        canvas.addEventListener(
          "click",
          () => {
            if (!dragged) activate();
          },
          { signal },
        );
        root.addEventListener(
          "keydown",
          (event) => {
            if (event.target !== root || !event.shiftKey) return;
            if (event.key === "ArrowLeft") longitude -= 5;
            else if (event.key === "ArrowRight") longitude += 5;
            else if (event.key === "ArrowUp")
              latitude = Math.min(85, latitude + 5);
            else if (event.key === "ArrowDown")
              latitude = Math.max(-85, latitude - 5);
            else return;
            event.preventDefault();
            event.stopImmediatePropagation();
            render();
          },
          true,
        );
        resize();
        showPanorama();
        if (!master.paused) startRendering();
      })
      .catch(fallback);
  }
  update();
  // Metadata can fail before the deferred module attaches its listeners.
  if (video.error || (separate && audio.error)) {
    error("No se pudo cargar el contenido.");
  }
  root
    .querySelectorAll<HTMLAnchorElement>("a.episode-switch")
    .forEach((link) => {
      const warm = () => void prefetchChapter(link.href)?.catch(() => {});
      link.addEventListener("pointerenter", warm, { signal });
      link.addEventListener("focus", warm, { signal });
      link.addEventListener(
        "click",
        (event) => {
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          event.preventDefault();
          markEngaged();
          void goToChapter(link.href);
        },
        { signal },
      );
    });
  if (nextHref) prefetchWhenIdle(nextHref);
  void autoplay();
  // Al navegar entre capítulos <video> y <audio> se reutilizan: todos sus
  // listeners dependen de `signal` y se retiran aquí.
  const dispose = () => {
    if (signal.aborted) return;
    lifecycle.abort();
    window.clearTimeout(controlsIdleTimer);
    window.clearTimeout(hintTimer);
    window.clearTimeout(hintFadeTimer);
    window.clearTimeout(creditsTimer);
    window.clearInterval(creditsCountdownTimer);
    stopPausedTitle();
    titleWater?.dispose();
    video.pause();
    audio.pause();
  };
  window.addEventListener(
    "pagehide",
    (event) => {
      if (!event.persisted) dispose();
    },
    { signal },
  );
  return { root, video, audio, master, dispose };
}
