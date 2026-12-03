/**
 * Panorama 360 en un único pase: un triángulo a pantalla completa cuyo
 * fragment shader calcula el rayo de cada píxel y lo convierte en coordenadas
 * del vídeo (equirectangular o EAC). Sin geometría teselada, sin render target
 * intermedio y sin MSAA.
 *
 * Aberración cromática: dispersión por rayo, como la luz que cruza el agua y
 * el visor plano de unas gafas de buceo. Cada canal se lee con el rayo
 * magnificado de forma distinta, creciendo con el cuadrado de la distancia al
 * centro (nítido al centro, flecos en los bordes). Cuesta 3 lecturas de
 * textura en lugar de 1, y cada canal calcula su propia tesela EAC, así que
 * no hay sangrado entre caras ni costura en el borde del equirectangular.
 */

/**
 * Proporción rojo/azul de la dispersión del agua respecto al verde:
 * n(450 nm) − n(550 nm) = 0,0039; n(550 nm) − n(650 nm) = 0,0024.
 */
const RED_RATIO = (0.0024 / 0.0039).toFixed(4);

export const panoramaVertexShader = /* glsl */ `
varying vec2 vNdc;

void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const panoramaFragmentShader = /* glsl */ `
#define PI 3.141592653589793

uniform sampler2D map;
uniform mat3 rotation;    // orientación de la cámara en la escena
uniform vec2 tanHalfFov;  // tan(fov/2)·aspecto, tan(fov/2)
uniform vec2 videoSize;   // píxeles del vídeo (margen EAC)
uniform float dispersion; // 0 = sin aberración cromática

varying vec2 vNdc;

#ifdef EAC
// Réplica de eacUv() en src/lib/eac.ts (mapeo de FFmpeg v360=input=eac).
vec2 panoramaUv(vec3 d) {
  vec3 f = -d.zyx;
  vec3 m = abs(f);
  float a;
  float b;
  float column;
  float row;
  if (m.x >= m.y && m.x >= m.z) {
    a = -f.z / f.x;
    b = f.x > 0.0 ? f.y / f.x : -f.y / f.x;
    column = f.x > 0.0 ? 2.0 : 0.0;
    row = 0.0;
  } else if (m.y > m.x && m.y >= m.z) {
    float a0 = f.y < 0.0 ? -f.x / f.y : f.x / f.y;
    float b0 = -f.z / f.y;
    a = b0; // rotación 270°
    b = -a0;
    column = f.y < 0.0 ? 2.0 : 0.0;
    row = 1.0;
  } else {
    a = f.x / f.z;
    b = f.z > 0.0 ? f.y / f.z : -f.y / f.z;
    column = 1.0;
    row = f.z > 0.0 ? 0.0 : 1.0;
    if (f.z < 0.0) {
      float a0 = a; // rotación 90°
      a = -b;
      b = a0;
    }
  }
  vec2 pad = 2.0 / videoSize;
  vec2 face = (2.0 / PI) * atan(vec2(a, b) * (1.0 - pad)) + 0.5;
  float u = (face.x + column) * (1.0 - 2.0 * pad.x) / 3.0 + pad.x;
  float v = face.y * (0.5 - 2.0 * pad.y) + pad.y + 0.5 * row;
  return vec2(u, 1.0 - v);
}
#else
// Misma orientación que la SphereGeometry escalada (-1, 1, 1) anterior.
vec2 panoramaUv(vec3 d) {
  d = normalize(d);
  float u = atan(d.z, d.x) / (2.0 * PI);
  float v = acos(clamp(d.y, -1.0, 1.0)) / PI;
  return vec2(fract(u), 1.0 - v);
}
#endif

void main() {
  // Punto del plano a distancia 1 de la cámara (espacio de vista).
  vec2 p = vNdc * tanHalfFov;
  vec4 color = texture2D(map, panoramaUv(rotation * vec3(p, -1.0)));
  if (dispersion > 0.0) {
    float spread = dispersion * dot(p, p);
    // El azul se magnifica más que el verde y el rojo menos: se leen más
    // cerca y más lejos del centro, respectivamente.
    color.r = texture2D(map, panoramaUv(rotation * vec3(p * (1.0 + ${RED_RATIO} * spread), -1.0))).r;
    color.b = texture2D(map, panoramaUv(rotation * vec3(p * (1.0 - spread), -1.0))).b;
  }
  gl_FragColor = vec4(color.rgb, 1.0);
}
`;
