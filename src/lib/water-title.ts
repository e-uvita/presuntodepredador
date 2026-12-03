// Distort the title texture using the noise + waves supplied for the project.
// Native WebGL keeps the landing independent of the panorama's Three.js bundle.
//
// Alignment: the canvas bleeds outside its element by exactly the maximum
// displacement the waves can produce (the "safe area"), so undistorted glyphs
// land on the same pixels as the static fallback and stay aligned with the
// surrounding copy, whatever the parameters are.
//
// Every parameter can be set from HTML with `data-water-<param>` (kebab-case),
// and `data-water-multiline-<param>` applies only when the text wraps to two or
// more lines. The resolved line count is exposed as `data-water-lines`.
// Add `?gui` to the URL to tune the effect live with dat.gui.
//
// Depth: besides the 2D water waves, the plane carries a relief (a mix of a
// sinusoid and 3D simplex noise). Peaks come forward (perspective), the
// surface slope bends the glyphs and shades them, and a depth-of-field pass
// blurs what lies away from the focus level, which can follow the pointer.

import { guiRequested } from "./gui";

export interface WaterParams {
  /** Wave displacement, as a fraction of the element width. */
  amplitude: number;
  /** Wave crests per line. */
  frequency: number;
  /** Wave speed multiplier. */
  speed: number;
  /** Noise texture scale. */
  noiseScale: number;
  /** How much the noise bends the waves. */
  noiseStrength: number;
  /** Noise drift speed. */
  noiseSpeed: number;
  /** Radius of the pointer influence, in element heights. */
  hoverRadius: number;
  /** Extra amplitude under the pointer (1 doubles it). */
  hoverStrength: number;
  /** Ripple rings around the pointer. */
  hoverRipple: number;
  /** Sensitive margin around the zone, in CSS pixels. */
  hoverZone: number;
  /** How fast the pointer influence fades in and out. */
  hoverEase: number;
  /** Pointer smoothing: 0 follows immediately, 1 holds its current position. */
  pointerFriction: number;
  /** Relief perspective: how much the peaks come forward (0–0.5). */
  depth: number;
  /** Relief cells per element height. */
  depthScale: number;
  /** Relief drift speed. */
  depthSpeed: number;
  /** Relief shape: 0 is a sinusoid, 1 is simplex noise. */
  depthNoise: number;
  /** Glyph offset along the relief slope, in element heights. */
  depthFold: number;
  /** Light and shadow on the relief slopes. */
  depthShade: number;
  /** Largest depth-of-field blur, in CSS pixels. */
  dofBlur: number;
  /** Relief level in focus, from -1 (back) to 1 (front). */
  dofFocus: number;
  /** Relief distance around the focus that stays sharp. */
  dofRange: number;
  /** How much the focus moves to the relief under the pointer (0–1). */
  dofPointer: number;
}

export const waterDefaults: WaterParams = {
  amplitude: 0.025,
  frequency: 10,
  speed: 1,
  noiseScale: 3,
  noiseStrength: 10,
  noiseSpeed: 0.25,
  hoverRadius: 0.6,
  hoverStrength: 1.6,
  hoverRipple: 1,
  hoverZone: 48,
  hoverEase: 5,
  pointerFriction: 0.82,
  depth: 0.06,
  depthScale: 1.1,
  depthSpeed: 0.12,
  depthNoise: 0.7,
  depthFold: 0.02,
  depthShade: 0.2,
  dofBlur: 3,
  dofFocus: 0.2,
  dofRange: 0.25,
  dofPointer: 0.8,
};

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

// Two-line titles are twice as tall: per-line wave coordinates keep the crest
// density, and these softer values keep the lines legible and apart.
export const waterMultilineDefaults: Partial<WaterParams> = {
  amplitude: 0.016,
  noiseScale: 2.2,
  noiseStrength: 7,
  hoverRadius: 0.45,
};

const paramKeys = Object.keys(waterDefaults) as (keyof WaterParams)[];
const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function readAttributes(root: HTMLElement, prefix: string) {
  const values: Partial<WaterParams> = {};
  for (const key of paramKeys) {
    const raw = root.getAttribute(`data-water-${prefix}${kebab(key)}`);
    const value = raw === null ? Number.NaN : Number.parseFloat(raw);
    if (Number.isFinite(value)) values[key] = value;
  }
  return values;
}

export function resolveWaterParams(root: HTMLElement, lines: number): WaterParams {
  const params = {
    ...waterDefaults,
    ...readAttributes(root, ""),
    ...(lines > 1 ? waterMultilineDefaults : {}),
    ...(lines > 1 ? readAttributes(root, "multiline-") : {}),
  };
  params.pointerFriction = clamp(params.pointerFriction, 0, 1);
  params.depth = clamp(params.depth, 0, 0.5);
  params.depthNoise = clamp(params.depthNoise, 0, 1);
  params.dofPointer = clamp(params.dofPointer, 0, 1);
  params.dofBlur = Math.max(0, params.dofBlur);
  return params;
}

/**
 * Safe area per side, in element-relative units, for the given params. The
 * depth-of-field blur is in CSS pixels and is added on top by the layout.
 */
export function waterBleed(params: WaterParams, lines: number, aspect: number) {
  const boost = 1 + Math.max(0, params.hoverStrength);
  const ripple = 0.5 * Math.max(0, params.hoverRipple) * params.amplitude;
  // A peak scales the plane by 1 + depth around its centre: at most half the
  // element (plus margin) pushed outwards. The fold moves up to depthFold.
  const depth = clamp(params.depth, 0, 0.5);
  const relief = (0.5 * depth) / (1 - depth);
  const fold = Math.max(0, params.depthFold);
  return {
    x: params.amplitude * boost + ripple / Math.max(aspect, 0.01) + relief + fold / Math.max(aspect, 0.01),
    y: (params.amplitude * boost) / Math.max(lines, 1) + ripple + relief + fold,
  };
}

const vertexSource = `
  attribute vec2 position;
  varying vec2 vTexCoord;
  void main() {
    vTexCoord = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const fragmentSource = `
  precision highp float;
  uniform float uTime;
  uniform sampler2D tex0;
  uniform vec2 uBleed;
  uniform vec2 uPixel;
  uniform float uAspect;
  uniform float uLines;
  uniform float uAmplitude;
  uniform float uFrequency;
  uniform float uSpeed;
  uniform float uNoiseScale;
  uniform float uNoiseStrength;
  uniform float uNoiseSpeed;
  uniform vec2 uPointer;
  uniform float uHover;
  uniform float uHoverRadius;
  uniform float uHoverStrength;
  uniform float uHoverRipple;
  uniform float uDepth;
  uniform float uDepthScale;
  uniform float uDepthSpeed;
  uniform float uDepthNoise;
  uniform float uDepthFold;
  uniform float uDepthShade;
  uniform float uDofBlur;
  uniform float uDofFocus;
  uniform float uDofRange;
  uniform float uDofPointer;
  varying vec2 vTexCoord;

  float rand(vec2 n) {
    return fract(sin(dot(n, vec2(12.9898, 4.1414))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 ip = floor(p);
    vec2 u = fract(p);
    u = u*u*(3.0-2.0*u);
    float res = mix(
      mix(rand(ip), rand(ip+vec2(1.0,0.0)), u.x),
      mix(rand(ip+vec2(0.0,1.0)), rand(ip+vec2(1.0,1.0)), u.x), u.y);
    return res*res;
  }

  // 3D simplex noise, Ashima Arts / Stefan Gustavson (MIT licence).
  vec4 permute(vec4 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + 2.0 * C.xxx;
    vec3 x3 = x0 - 1.0 + 3.0 * C.xxx;
    i = mod(i, 289.0);
    vec4 p = permute(permute(permute(
      i.z + vec4(0.0, i1.z, i2.z, 1.0))
      + i.y + vec4(0.0, i1.y, i2.y, 1.0))
      + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    vec3 ns = (1.0 / 7.0) * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
  }

  // Plane relief in -1..1: sinusoid mixed with simplex noise. Measured in
  // element heights so the cells stay round on wide titles.
  float relief(vec2 uv) {
    vec2 p = vec2(uv.x * uAspect, uv.y) * uDepthScale;
    float t = uTime * uDepthSpeed;
    float wave = sin(p.x * 1.7 + t * 2.0) * cos(p.y * 2.3 + p.x * 0.6 - t * 1.3);
    return mix(wave, snoise(vec3(p, t)), uDepthNoise);
  }

  // Title texel with premultiplied alpha, transparent outside the element.
  vec4 sampleTitle(vec2 uv) {
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
    vec4 c = texture2D(tex0, uv);
    return vec4(c.rgb * c.a, c.a);
  }

  void main() {
    // Canvas coordinates -> element coordinates (0..1 inside the element).
    vec2 uv = vTexCoord * (1.0 + 2.0 * uBleed) - uBleed;

    // Relief: peaks come forward (perspective around the centre) and the
    // slope bends and lights the glyphs.
    float height = relief(uv);
    vec3 normal = vec3(0.0, 0.0, 1.0);
    if (uDepthFold > 0.0 || uDepthShade > 0.0) {
      const float eps = 0.01;
      float hx = relief(uv + vec2(eps / uAspect, 0.0));
      float hy = relief(uv + vec2(0.0, eps));
      normal = normalize(vec3((height - hx) / eps * 0.15, (height - hy) / eps * 0.15, 1.0));
    }
    uv = 0.5 + (uv - 0.5) / (1.0 + height * uDepth);
    uv -= vec2(normal.x / uAspect, normal.y) * uDepthFold;

    // Per-line coordinates keep the same wave density on two-line titles.
    vec2 lineUv = vec2(uv.x, uv.y * uLines);
    float noi = noise(lineUv * uNoiseScale + uTime * uNoiseSpeed) * uNoiseStrength;

    vec2 toPointer = (uv - uPointer) * vec2(uAspect, 1.0);
    float dist = length(toPointer);
    float influence = uHover * (1.0 - smoothstep(0.0, uHoverRadius, dist));

    float amp = uAmplitude * (1.0 + influence * uHoverStrength);
    float phase = lineUv.y * uFrequency + noi + uTime * uSpeed * 2.0;
    uv.x += sin(phase) * amp;
    uv.y += cos(phase) * amp / uLines;

    vec2 dir = dist > 0.0001 ? toPointer / dist : vec2(0.0);
    float ring = sin(dist * 40.0 - uTime * 8.0) * influence * uHoverRipple;
    uv -= dir / vec2(uAspect, 1.0) * ring * uAmplitude * 0.5;

    // Depth of field: blur grows with the distance to the focus level, which
    // moves to the relief under the pointer while hovering.
    float focus = mix(uDofFocus, relief(uPointer), uDofPointer * uHover);
    float coc = uDofBlur * smoothstep(uDofRange, uDofRange + 0.5, abs(height - focus));
    vec4 color = sampleTitle(uv);
    if (coc > 0.25) {
      // Golden-angle disc of 16 taps plus the centre.
      for (int i = 0; i < 16; i++) {
        float fi = float(i) + 0.5;
        float angle = fi * 2.39996323;
        color += sampleTitle(uv + vec2(cos(angle), sin(angle)) * sqrt(fi / 16.0) * coc * uPixel);
      }
      color /= 17.0;
    }

    vec3 light = normalize(vec3(-0.35, 0.55, 0.75));
    color.rgb *= max(0.0, 1.0 + (dot(normal, light) - light.z) * uDepthShade * 2.0);
    gl_FragColor = color;
  }
`;

export interface WaterTitle {
  root: HTMLElement;
  /** Live, mutable parameters. Call `refresh()` after changing them. */
  params: WaterParams;
  lines: number;
  refresh: () => void;
  reset: () => void;
  draw: (time: number) => void;
  dispose: () => void;
}

export function initWaterTitle(root: HTMLElement): WaterTitle {
  const canvas = root.querySelector("canvas")!;
  let lines = 1;
  const instance: WaterTitle = {
    root,
    params: resolveWaterParams(root, lines),
    lines,
    refresh: () => {},
    reset: () => {},
    draw: () => {},
    dispose: () => {},
  };
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) return instance;

  const shaders: WebGLShader[] = [];
  function compile(type: number, source: string) {
    const shader = gl!.createShader(type)!;
    gl!.shaderSource(shader, source);
    gl!.compileShader(shader);
    shaders.push(shader);
    return gl!.getShaderParameter(shader, gl!.COMPILE_STATUS) ? shader : null;
  }
  const vertex = compile(gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram()!;
  let ready = false;
  let disposed = false;
  let lastTime = 0;
  let width = 0;
  let height = 0;
  let bleed = { x: 0, y: 0 };
  let pointer = [0.5, 0.5];
  let pointerTarget = [0.5, 0.5];
  let hover = 0;
  let hoverTarget = 0;
  let texture: WebGLTexture | null = null;
  let buffer: WebGLBuffer | null = null;

  if (vertex && fragment) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
  }
  const linked =
    vertex && fragment && gl.getProgramParameter(program, gl.LINK_STATUS);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const locations = {
    time: uniform("uTime"),
    bleed: uniform("uBleed"),
    pixel: uniform("uPixel"),
    aspect: uniform("uAspect"),
    lines: uniform("uLines"),
    pointer: uniform("uPointer"),
    hover: uniform("uHover"),
    hoverRadius: uniform("uHoverRadius"),
  };
  // Every param maps to `u<Param>`; those the shader doesn't use resolve to
  // null, and WebGL ignores uniforms set on a null location.
  const paramLocations = paramKeys.map(
    (key) => [key, uniform(`u${key[0]!.toUpperCase()}${key.slice(1)}`)] as const,
  );

  function draw(time: number) {
    if (!ready || disposed) return;
    const delta = Math.min(Math.max(time - lastTime, 0), 0.1);
    lastTime = time;
    const params = instance.params;
    hover += (hoverTarget - hover) * Math.min(1, delta * params.hoverEase);
    const friction = Math.max(0, Math.min(1, params.pointerFriction));
    const pointerLerp = 1 - Math.pow(friction, delta * 60);
    pointer[0] =
      pointer[0]! + (pointerTarget[0]! - pointer[0]!) * pointerLerp;
    pointer[1] =
      pointer[1]! + (pointerTarget[1]! - pointer[1]!) * pointerLerp;
    gl!.uniform1f(locations.time, time);
    gl!.uniform2f(locations.bleed, bleed.x, bleed.y);
    gl!.uniform2f(locations.pixel, 1 / width, 1 / height);
    gl!.uniform1f(locations.aspect, width / Math.max(height, 1));
    gl!.uniform1f(locations.lines, lines);
    gl!.uniform2f(locations.pointer, pointer[0]!, pointer[1]!);
    gl!.uniform1f(locations.hover, hover);
    for (const [key, location] of paramLocations) {
      gl!.uniform1f(location, params[key]);
    }
    gl!.uniform1f(locations.hoverRadius, Math.max(params.hoverRadius, 0.001));
    gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);
    root.dataset.ready = "true";
  }

  // Size the canvas to the element plus its safe area on every side.
  function layout() {
    width = Math.max(1, root.clientWidth);
    height = Math.max(1, root.clientHeight);
    const safe = waterBleed(instance.params, lines, width / height);
    // The depth-of-field blur spreads glyphs by up to dofBlur CSS pixels.
    const blur = Math.ceil(instance.params.dofBlur);
    const bleedX = Math.ceil(safe.x * width) + blur + 1;
    const bleedY = Math.ceil(safe.y * height) + blur + 1;
    bleed = { x: bleedX / width, y: bleedY / height };
    Object.assign(canvas.style, {
      inset: "auto",
      left: `${-bleedX}px`,
      top: `${-bleedY}px`,
      width: `${width + bleedX * 2}px`,
      height: `${height + bleedY * 2}px`,
    });
    const ratio = Math.min(window.devicePixelRatio, 2);
    canvas.width = Math.round((width + bleedX * 2) * ratio);
    canvas.height = Math.round((height + bleedY * 2) * ratio);
    gl!.viewport(0, 0, canvas.width, canvas.height);
    draw(lastTime);
  }

  function setLines(count: number) {
    if (count === lines) return;
    lines = count;
    instance.lines = count;
    root.dataset.waterLines = String(count);
    // Mutate in place so live references (dat.gui) keep working.
    Object.assign(instance.params, resolveWaterParams(root, count));
  }

  function uploadSource(source: TexImageSource) {
    if (disposed) return;
    gl!.bindTexture(gl!.TEXTURE_2D, texture);
    gl!.texImage2D(
      gl!.TEXTURE_2D,
      0,
      gl!.RGBA,
      gl!.RGBA,
      gl!.UNSIGNED_BYTE,
      source,
    );
    ready = true;
    layout();
  }

  const title = root.querySelector<HTMLElement>("[data-water-source]");
  let textSize = "";
  function renderText() {
    if (disposed || !title || !root.dataset.text) return;
    const style = getComputedStyle(title);
    const textWidth = Math.max(1, root.clientWidth);
    const textHeight = Math.max(1, root.clientHeight);
    textSize = `${textWidth}x${textHeight}`;
    const scale = 2;
    const source = document.createElement("canvas");
    source.width = Math.round(textWidth * scale);
    source.height = Math.round(textHeight * scale);
    const context = source.getContext("2d");
    if (!context) return;
    context.scale(scale, scale);
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    context.fillStyle = style.color;
    context.textBaseline = "top";
    const words = root.dataset.text.split(/\s+/);
    const rows: string[] = [];
    let row = "";
    for (const word of words) {
      const candidate = row ? `${row} ${word}` : word;
      if (row && context.measureText(candidate).width > textWidth) {
        rows.push(row);
        row = word;
      } else row = candidate;
    }
    if (row) rows.push(row);
    const fontSize = Number.parseFloat(style.fontSize) || 48;
    const lineHeight = Number.parseFloat(style.lineHeight) || fontSize;
    const top = Math.max(0, (textHeight - rows.length * lineHeight) / 2);
    rows.forEach((text, index) => {
      context.fillText(text, 0, top + index * lineHeight, textWidth);
    });
    setLines(Math.max(1, rows.length));
    uploadSource(source);
  }

  const observer = new ResizeObserver(() => {
    if (!ready) return;
    const size = `${root.clientWidth}x${root.clientHeight}`;
    // Text titles re-wrap on resize, which can change the line count.
    if (root.dataset.text && size !== textSize) renderText();
    else layout();
  });

  if (linked) {
    gl.useProgram(program);
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.uniform1i(gl.getUniformLocation(program, "tex0"), 0);
    root.dataset.waterLines = "1";
    observer.observe(root);
    if (root.dataset.text) {
      void document.fonts.ready.then(renderText);
    } else {
      const image = new Image();
      image.onload = () => uploadSource(image);
      image.src = root.dataset.logo!;
    }
  }

  // Sensitive zone: the element itself, or `data-water-zone` (a selector
  // matched against ancestors first, then the document), plus `hoverZone`.
  const zoneSelector = root.dataset.waterZone;
  const zone =
    (zoneSelector &&
      (root.closest<HTMLElement>(zoneSelector) ??
        document.querySelector<HTMLElement>(zoneSelector))) ||
    root;
  const pointerMove = (event: PointerEvent) => {
    const area = zone.getBoundingClientRect();
    const margin = instance.params.hoverZone;
    const inside =
      event.clientX >= area.left - margin &&
      event.clientX <= area.right + margin &&
      event.clientY >= area.top - margin &&
      event.clientY <= area.bottom + margin;
    hoverTarget = inside ? 1 : 0;
    if (!inside) return;
    const rect = root.getBoundingClientRect();
    // Texture rows are flipped (UNPACK_FLIP_Y), so y grows upwards.
    pointerTarget = [
      (event.clientX - rect.left) / Math.max(rect.width, 1),
      1 - (event.clientY - rect.top) / Math.max(rect.height, 1),
    ];
  };
  const pointerEnd = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") hoverTarget = 0;
  };
  const pointerOut = (event: PointerEvent) => {
    if (!event.relatedTarget) hoverTarget = 0;
  };
  const contextLost = (event: Event) => {
    event.preventDefault();
    ready = false;
    delete root.dataset.ready;
  };
  window.addEventListener("pointermove", pointerMove, { passive: true });
  window.addEventListener("pointerdown", pointerMove, { passive: true });
  window.addEventListener("pointerup", pointerEnd, { passive: true });
  window.addEventListener("pointercancel", pointerEnd, { passive: true });
  document.addEventListener("pointerout", pointerOut, { passive: true });
  canvas.addEventListener("webglcontextlost", contextLost);

  instance.draw = draw;
  instance.refresh = () => {
    if (ready) layout();
  };
  instance.reset = () => {
    Object.assign(instance.params, resolveWaterParams(root, lines));
    instance.refresh();
  };
  instance.dispose = () => {
    disposed = true;
    observer.disconnect();
    window.removeEventListener("pointermove", pointerMove);
    window.removeEventListener("pointerdown", pointerMove);
    window.removeEventListener("pointerup", pointerEnd);
    window.removeEventListener("pointercancel", pointerEnd);
    document.removeEventListener("pointerout", pointerOut);
    canvas.removeEventListener("webglcontextlost", contextLost);
    shaders.forEach((shader) => gl.deleteShader(shader));
    gl.deleteProgram(program);
    gl.deleteTexture(texture);
    gl.deleteBuffer(buffer);
  };

  if (guiRequested(root)) {
    void import("./water-gui").then(({ addWaterTitleToGui }) => {
      if (!disposed) addWaterTitleToGui(instance);
    });
  }
  return instance;
}
