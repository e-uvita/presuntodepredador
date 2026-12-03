/**
 * URLs de vídeo servidas por Cloudinary (envía CORS `*`, necesario para usar
 * el vídeo como textura WebGL y para el fundido de audio en iOS).
 *
 * `transformations` usa la sintaxis de URL de Cloudinary, p. ej. "q_auto" o
 * "w_1280,q_auto". Cada combinación nueva se genera en la cuenta con la
 * primera petición y consume cuota de transformaciones.
 */
const CLOUD_NAME = "dsvsyrtoz";

export function cloudinaryVideo(path: string, transformations?: string) {
  const prefix = transformations ? `${transformations}/` : "";
  return `https://res.cloudinary.com/${CLOUD_NAME}/video/upload/${prefix}${path.replace(/^\//, "")}`;
}
