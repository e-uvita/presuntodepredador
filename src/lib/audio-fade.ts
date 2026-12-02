/**
 * Fundidos de audio para el reproductor.
 *
 * Escritorio y Android permiten escribir `volume`, así que el fundido es una
 * rampa sobre el propio elemento. iOS fija `volume` en 1: allí el fundido pasa
 * por un `GainNode` de Web Audio, que solo se crea durante un gesto (para que
 * el `AudioContext` arranque) y cuando existe `navigator.audioSession`, que
 * evita que el interruptor de silencio del iPhone apague el sonido. Si no se
 * cumple, el audio se activa sin fundido.
 */

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

interface Ramp {
  timer: number;
  done?: () => void;
}

const ramps = new WeakMap<HTMLMediaElement, Ramp>();
const gains = new WeakMap<HTMLMediaElement, GainNode>();
let context: AudioContext | undefined;
let volumeWritable: boolean | undefined;

function canWriteVolume() {
  if (volumeWritable === undefined) {
    const probe = document.createElement("audio");
    probe.volume = 0.5;
    volumeWritable = Math.abs(probe.volume - 0.5) < 0.01;
  }
  return volumeWritable;
}

function stopRamp(media: HTMLMediaElement) {
  const ramp = ramps.get(media);
  if (!ramp) return;
  window.clearInterval(ramp.timer);
  ramps.delete(media);
  ramp.done?.();
}

function rampVolume(
  media: HTMLMediaElement,
  from: number,
  to: number,
  duration: number,
  done?: () => void,
) {
  stopRamp(media);
  media.volume = from;
  const started = performance.now();
  // setInterval en lugar de requestAnimationFrame: en segundo plano se
  // ralentiza, pero termina igualmente la rampa.
  const timer = window.setInterval(() => {
    const progress = Math.min(1, (performance.now() - started) / duration);
    media.volume = from + (to - from) * (1 - (1 - progress) ** 2);
    if (progress === 1) stopRamp(media);
  }, 30);
  ramps.set(media, { timer, done });
}

function gainFor(media: HTMLMediaElement, gesture: boolean) {
  const existing = gains.get(media);
  if (existing) return existing;
  const session = (navigator as AudioSessionNavigator).audioSession;
  if (!gesture || !session || typeof AudioContext === "undefined") return;
  try {
    session.type = "playback";
    context ??= new AudioContext();
    const gain = context.createGain();
    context
      .createMediaElementSource(media)
      .connect(gain)
      .connect(context.destination);
    gains.set(media, gain);
    return gain;
  } catch {
    return;
  }
}

/** Reanuda el grafo de Web Audio si iOS lo suspendió (interrupciones, llamadas). */
export function resumeAudio() {
  if (context && context.state !== "running")
    void context.resume().catch(() => {});
}

/**
 * Quita el silencio con un fundido de entrada. `gesture` indica que la llamada
 * ocurre dentro de un clic/tap/tecla del usuario.
 */
export function fadeInAudio(
  media: HTMLMediaElement,
  { gesture, duration = 900 }: { gesture: boolean; duration?: number },
) {
  if (canWriteVolume()) {
    rampVolume(media, 0, 1, duration);
    media.muted = false;
    return;
  }
  stopRamp(media);
  const gain = gainFor(media, gesture);
  media.muted = false;
  if (!gain || !context) return;
  resumeAudio();
  const now = context.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(1, now + duration / 1000);
}

/** Fundido de salida; se resuelve al terminar o si otro fundido lo interrumpe. */
export function fadeOutAudio(media: HTMLMediaElement, duration = 450) {
  if (media.muted || media.paused) return Promise.resolve();
  const gain = gains.get(media);
  if (gain && context) {
    const now = context.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + duration / 1000);
    return new Promise<void>((resolve) => window.setTimeout(resolve, duration));
  }
  if (!canWriteVolume()) return Promise.resolve();
  return new Promise<void>((resolve) =>
    rampVolume(media, media.volume, 0, duration, resolve),
  );
}

/** Silencia al instante y deja el volumen listo para el próximo fundido. */
export function muteAudio(media: HTMLMediaElement) {
  stopRamp(media);
  media.muted = true;
  media.volume = 1;
  const gain = gains.get(media);
  if (gain && context) {
    gain.gain.cancelScheduledValues(context.currentTime);
    gain.gain.setValueAtTime(1, context.currentTime);
  }
}
