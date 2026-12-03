#version 300 es
// Desenfoque gaussiano separable (una dirección por pasada).
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uSrc;
uniform vec2 uDir;    // 1/ancho, 0  ó  0, 1/alto
uniform float uSigma; // en píxeles
void main() {
  float st = max(uSigma * 3.0 / 12.0, 0.5), s = 0.0, w = 0.0;
  for (int i = -12; i <= 12; i++) {
    float x = float(i) * st, g = exp(-x * x / (2.0 * uSigma * uSigma));
    s += texture(uSrc, vUv + uDir * x).r * g;
    w += g;
  }
  o = vec4(vec3(s / w), 1.0);
}
