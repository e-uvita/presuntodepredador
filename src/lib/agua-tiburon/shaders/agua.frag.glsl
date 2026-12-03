#version 300 es
// Tiburón mecido por el agua. El fondo se genera por código (la imagen de
// water/ era solo referencia) y su luz depende de la profundidad del scroll:
// claro en la superficie, oscuro al bajar.
precision highp float;
in vec2 vUv;
out vec4 o;

uniform vec2 uRes;
uniform float uTime;
uniform sampler2D uMaskS, uMaskL, uText;
uniform float uAmp, uScale, uAng, uTurb, uFlow, uPar, uBob;
uniform float uHalo, uStreak, uSharkOp, uGrain, uView;
// Fondo: profundidad (0 superficie, 1 fondo) y forma de la luz.
uniform float uDepth, uLumTop, uLumDeep, uVert, uBlobs, uBlobScale, uRays;
uniform float uTextMode, uTextSize, uTextY, uTextOp;
uniform vec3 uC0, uC1, uC2, uC3, uC4;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), u.x), u.y);
}
const mat2 M = mat2(0.8, 0.6, -0.6, 0.8);
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = M * p * 2.02; a *= 0.5; } return s; }
vec2 dir(float a) { return vec2(cos(a), sin(a)); }

// Campo de movimiento del agua (desplazamiento en unidades de altura)
vec2 water(vec2 p, float t) {
  vec2 d1 = dir(uAng), d2 = dir(uAng + 0.6), d3 = dir(uAng - 0.8);
  float k = uScale;
  // 1 · Oleaje: tres ondas direccionales (desplazamiento tipo Gerstner)
  vec2 D = d1 * sin(dot(p, d1) * 3.1 * k - t * 1.05) * 0.55
         + d2 * sin(dot(p, d2) * 5.3 * k - t * 1.55) * 0.28
         + d3 * sin(dot(p, d3) * 8.7 * k - t * 2.20) * 0.14;
  // 2 · Turbulencia: domain warping de fbm arrastrado por la corriente
  vec2 q = p * 1.4 * k - d1 * t * 0.12;
  vec2 w = vec2(fbm(q + vec2(0.0, t * 0.05)), fbm(q + vec2(5.2, 1.3) - t * 0.04));
  vec2 w2 = vec2(fbm(q + 3.0 * w + vec2(1.7, 9.2)), fbm(q + 3.0 * w + vec2(8.3, 2.8)));
  D += (w2 - 0.5) * 2.4 * uTurb;
  return D * 0.018 * uAmp;
}
vec2 cover(vec2 uv, float a) {
  float s = uRes.x / uRes.y; vec2 p = uv - 0.5;
  if (s > a) p.y *= a / s; else p.x *= s / a;
  return p + 0.5;
}
// Fondo generado: luminancia (0..1) que luego pasa por el mapa de degradado.
// `uv` ya incluye el desplazamiento del agua; `flow` arrastra las manchas.
float fondoLum(vec2 uv, vec2 flow, float t) {
  float asp = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * asp, uv.y);
  // Luz según la profundidad del scroll, y más luz arriba del cuadro.
  float lum = mix(uLumTop, uLumDeep, uDepth) + (uv.y - 0.5) * uVert;
  // Manchas suaves como las de la referencia: fbm con deformación de dominio.
  vec2 q = p * uBlobScale - flow;
  vec2 w = vec2(fbm(q * 0.7 + vec2(t * 0.02, 0.0)), fbm(q * 0.7 + vec2(4.1, 7.3) - t * 0.015));
  float b = fbm(q + 2.2 * w);
  lum += (smoothstep(0.3, 0.75, b) - 0.5) * 0.55 * uBlobs;
  // Rayos de luz que bajan de la superficie y se apagan al bajar.
  float shaft = noise(vec2((p.x + p.y * 0.35) * 2.6, t * 0.06));
  lum += pow(shaft, 3.0) * smoothstep(0.1, 1.0, uv.y) * uRays * (1.0 - uDepth);
  return lum;
}
vec3 ramp(float x) {
  x = clamp(x, 0.0, 1.0);
  if (x < 0.30) return mix(uC0, uC1, x / 0.30);
  if (x < 0.55) return mix(uC1, uC2, (x - 0.30) / 0.25);
  if (x < 0.78) return mix(uC2, uC3, (x - 0.55) / 0.23);
  return mix(uC3, uC4, (x - 0.78) / 0.22);
}
float textA(vec2 uv) {
  vec2 p = vec2((uv.x - 0.5) * uRes.x / uRes.y, uv.y - uTextY);
  vec2 t = vec2(p.x / (uTextSize * 4.0) + 0.5, p.y / uTextSize + 0.5);
  if (t.x < 0.0 || t.x > 1.0 || t.y < 0.0 || t.y > 1.0) return 0.0;
  return texture(uText, t).a;
}

void main() {
  float asp = uRes.x / uRes.y, t = uTime;
  vec2 p = vec2(vUv.x * asp, vUv.y);
  bool still = uView > 1.5;
  vec2 D = still ? vec2(0.0) : water(p, t);
  vec2 Dx = vec2(D.x / asp, D.y);

  // 3 · Corriente del fondo: al ser generado, basta con arrastrarlo (sin
  // las dos fases que necesitaba la imagen para no estirarse).
  vec2 flow = still ? vec2(0.0) : dir(uAng) * t * 0.06 * uFlow;
  vec2 ub = vUv + Dx * uPar;
  float bgLum = fondoLum(ub, flow, still ? 0.0 : t);

  // Silueta: campo completo + vaivén + desenfoque de movimiento
  vec2 bob = still ? vec2(0.0) : vec2(sin(t * 0.37) * 0.006, sin(t * 0.51 + 1.0) * 0.009) * uBob;
  vec2 us = cover(vUv + Dx + bob, 2.0);
  vec2 sd = dir(uAng) * vec2(0.5, 1.0) * 0.02 * uStreak;
  float ms = 0.0, ml = 0.0;
  for (int i = 0; i < 6; i++) {
    vec2 o2 = sd * (float(i) / 5.0 - 0.5);
    ms += texture(uMaskS, us + o2).r;
    ml += texture(uMaskL, us + o2 * 1.5).r;
  }
  ms = ms / 6.0 * uSharkOp;
  ml = ml / 6.0 * uSharkOp;

  // Tipografía: 1 = se mueve con el agua, 2 = flota encima
  float ta = 0.0;
  if (uTextMode > 0.5) ta = textA(uTextMode < 1.5 ? vUv + Dx : vUv + Dx * 0.25) * uTextOp;

  float g = (hash(gl_FragCoord.xy + fract(t) * 91.0) - 0.5);
  float lum = bgLum;
  lum = mix(lum, 0.07, smoothstep(0.02, 0.6, ml) * uHalo);
  lum = mix(lum, 0.93, ta);
  lum = mix(lum, 1.0, smoothstep(0.1, 0.85, ms));
  vec3 col = ramp(lum + g * uGrain * 0.12);
  if (uView > 0.5 && uView < 1.5) col = vec3(0.5 + D * 16.0, 0.55); // depuración: R/G = desplazamiento
  o = vec4(col, 1.0);
}
