/**
 * Equi-Angular Cubemap (EAC 3×2, formato de YouTube/AirPano) sin conversión.
 *
 * El vídeo trae las seis caras del cubo en dos filas: izquierda, frente y
 * derecha arriba; abajo, detrás y arriba (rotadas) abajo. En lugar de
 * convertirlo a equirectangular, el shader del reproductor
 * (`panorama-shader.ts`) replica esta función por píxel; aquí queda la
 * versión de referencia que verifican los tests.
 *
 * El mapeo reproduce `v360=input=eac` de FFmpeg (incluido su margen de 2 px
 * por tesela), así que la orientación coincide con la de los vídeos
 * convertidos con `scripts/prepare-media.py`. Verificado contra FFmpeg con un
 * mapa de coordenadas: error < 1,1 px en un fotograma de 1920×1080.
 */

/** Margen de FFmpeg alrededor de cada tesela, en píxeles del vídeo. */
const PAD = 2;

/**
 * Coordenadas de textura (u, v con v=1 arriba, como `flipY` de Three.js) para
 * la dirección (x, y, z) del espacio de la escena.
 */
export function eacUv(
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
): [number, number] {
  // Escena (y arriba, cámara mirando a −x al inicio) → convención de FFmpeg.
  const fx = -z;
  const fy = -y;
  const fz = -x;
  const ax = Math.abs(fx);
  const ay = Math.abs(fy);
  const az = Math.abs(fz);
  let a: number;
  let b: number;
  let column: number;
  let row: number;
  let rotation: 0 | 90 | 270 = 0;
  if (ax >= ay && ax >= az) {
    // Derecha (arriba-derecha) o izquierda (arriba-izquierda).
    a = -fz / fx;
    b = fx > 0 ? fy / fx : -fy / fx;
    column = fx > 0 ? 2 : 0;
    row = 0;
  } else if (ay > ax && ay >= az) {
    // Arriba (abajo-derecha) o abajo (abajo-izquierda), giradas 270°.
    a = fy < 0 ? -fx / fy : fx / fy;
    b = -fz / fy;
    column = fy < 0 ? 2 : 0;
    row = 1;
    rotation = 270;
  } else {
    // Frente (arriba-centro) o detrás (abajo-centro, girada 90°).
    a = fx / fz;
    b = fz > 0 ? fy / fz : -fy / fz;
    column = 1;
    row = fz > 0 ? 0 : 1;
    if (fz < 0) rotation = 90;
  }
  if (rotation === 90) [a, b] = [-b, a];
  else if (rotation === 270) [a, b] = [b, -a];

  const padU = PAD / width;
  const padV = PAD / height;
  const faceU = (2 / Math.PI) * Math.atan(a * (1 - padU)) + 0.5;
  const faceV = (2 / Math.PI) * Math.atan(b * (1 - padV)) + 0.5;
  const u = ((faceU + column) * (1 - 2 * padU)) / 3 + padU;
  const v = faceV * (0.5 - 2 * padV) + padV + 0.5 * row;
  return [u, 1 - v];
}
