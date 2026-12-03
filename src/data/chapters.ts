import { asset } from "../lib/paths";
import { cloudinaryVideo } from "../lib/cloudinary";

export interface Chapter {
  slug: string;
  number: string;
  title: string;
  summary: string;
  videoSrc: string;
  posterSrc: string;
  durationLabel: string;
  /** "eac": cubemap equiangular 3×2 (YouTube/AirPano), se dibuja sin convertir. */
  projection: "flat" | "equirectangular" | "eac";
  hasAudio: boolean;
  isPreview: boolean;
  audioSrc?: string;
  subtitlesSrc?: string;
  loopVideo?: boolean;
}

// Episodios finales en Cloudinary: EAC 3×2 1920×1080 (AirPano), H.264 + AAC
// estéreo, ~90–100 MB cada uno. Se dibujan sin convertir (projection "eac").
const episode = (path: string) => ({
  videoSrc: cloudinaryVideo(path),
  projection: "eac" as const,
  hasAudio: true,
  isPreview: false,
});

// Subtítulos SRT generados con audio-subtitles-generator en public/transcripciones/.
// Cada capítulo apunta a su parte; el nombre se codifica porque incluye espacios.
const transcription = (name: string) => ({
  subtitlesSrc: asset(`transcripciones/${encodeURIComponent(name)}.srt`),
});

export const chapters: Chapter[] = [
  {
    ...episode("v1796333590/1-Ventral-Body-Upward-Movement_i36xca.mp4"),
    ...transcription("TIBURONES PT. 1"),
    slug: "ventral-body-upward-movement",
    durationLabel: "1:43 min",
    number: "1",
    title: "Ventral Body Upward Movement",
    summary:
      "A partir de sus años de observación en los arrecifes, <em>Inés Arriaga</em> descubre que los tiburones utilizan ciertos movimientos para <strong>reconocerse y comunicarse</strong> en puntos específicos, convirtiéndolos en espacios de <strong>encuentro y reconocimiento social</strong>.",
    posterSrc: asset("media/images/episode-1.webp"),
  },
  {
    ...episode("v1796332817/2-Tail-Slap_sdexfc.mp4"),
    ...transcription("TIBURONES PT. 2"),
    slug: "tail-slap",
    durationLabel: "1:59 min",
    number: "2",
    title: "Tail Slap",
    summary:
      "Durante sus encuentros con tiburones blancos, <em>Inés Arriaga</em> descubre que utilizan los golpes de sus aletas para <strong>comunicarse, coordinarse y compartir el alimento</strong>, revelando una forma de inteligencia colectiva basada en <strong>acuerdos y cooperación</strong>, más que en la competencia.",
    posterSrc: asset("media/images/episode-2.webp"),
  },
  {
    ...episode("v1796333275/3-Ampollas-Lorenzini_t7mnwq.mp4"),
    ...transcription("TIBURONES PT. 3"),
    slug: "ampollas-de-lorenzini",
    durationLabel: "2:40 min",
    number: "3",
    title: "Ampollas de Lorenzini",
    summary:
      "<em>Inés Arriaga</em> observa cómo los tiburones utilizan sus <strong>ampollas de Lorenzini</strong> para explorar las jaulas de buceo y descubre que, lejos de actuar por instinto, investigan lo desconocido y <strong>comparten información</strong> para comprenderlo colectivamente.",
    posterSrc: asset("media/images/episode-3.webp"),
  },
];
