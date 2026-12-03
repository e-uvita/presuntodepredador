/**
 * Motor WebGL2 del efecto (copiado de water/, con tipos estrictos). No hace
 * falta editarlo para ajustar el look: todo se controla desde config.ts.
 */
import vert from './shaders/quad.vert.glsl?raw';
import blurFrag from './shaders/blur.frag.glsl?raw';
import aguaFrag from './shaders/agua.frag.glsl?raw';
import type { AguaConfig } from './config';

type Tex = { tex: WebGLTexture };
type Valor = number | number[] | Tex;
type Programa = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
type Destino = { t: WebGLTexture; f: WebGLFramebuffer; w: number; h: number };

export type Vista = 'final' | 'campo' | 'quieto';

export interface AppAgua {
  config: AguaConfig;
  vista: Vista;
  pausado: boolean;
  /** Rehace la máscara de la silueta (tamaño, posición, desenfoque). */
  rehornear(): void;
  /** Vuelve a dibujar el texto (contenido o fuente). */
  redibujarTexto(): Promise<void>;
  cargarSilueta(url: string): Promise<void>;
  /** Profundidad actual del fondo (0 superficie, 1 fondo), ya suavizada. */
  profundidad: number;
  /** Fija la profundidad para revisarla; null la vuelve a ligar al scroll. */
  profundidadFija: number | null;
  pausar(valor: boolean): void;
  destruir(): void;
}

const MW = 2048, MH = 1024;
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const rad = (g: number) => (g * Math.PI) / 180;

export async function crearAguaTiburon(canvas: HTMLCanvasElement, config: AguaConfig): Promise<AppAgua> {
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false });
  if (!gl) throw new Error('WebGL2 no disponible');

  /* ---------- utilidades GL ---------- */
  const compilar = (tipo: number, src: string) => {
    const s = gl.createShader(tipo)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    return s;
  };
  const programa = (frag: string): Programa => {
    const p = gl.createProgram()!;
    gl.attachShader(p, compilar(gl.VERTEX_SHADER, vert));
    gl.attachShader(p, compilar(gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
    const u: Programa['u'] = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i)!;
      u[info.name] = gl.getUniformLocation(p, info.name);
    }
    return { p, u };
  };
  const textura = (w: number, h: number) => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const destino = (w: number, h: number): Destino => {
    const t = textura(w, h), f = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { t, f, w, h };
  };
  const subir = (t: WebGLTexture, src: TexImageSource) => {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  };
  const dibujar = (pr: Programa, d: Destino | null, uni: Record<string, Valor>) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, d ? d.f : null);
    gl.viewport(0, 0, d ? d.w : canvas.width, d ? d.h : canvas.height);
    gl.useProgram(pr.p);
    let unidad = 0;
    for (const [k, v] of Object.entries(uni)) {
      const l = pr.u[k];
      if (l == null) continue;
      if (typeof v === 'number') gl.uniform1f(l, v);
      else if ('tex' in v) { gl.activeTexture(gl.TEXTURE0 + unidad); gl.bindTexture(gl.TEXTURE_2D, v.tex); gl.uniform1i(l, unidad++); }
      else if (v.length === 2) gl.uniform2fv(l, v);
      else if (v.length === 3) gl.uniform3fv(l, v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const BL = programa(blurFrag), MN = programa(aguaFrag);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  /* ---------- texturas ---------- */
  const maskCv = document.createElement('canvas'); maskCv.width = MW; maskCv.height = MH;
  const textCv = document.createElement('canvas'); textCv.width = 2048; textCv.height = 512;
  const maskRaw = textura(MW, MH), textTex = textura(2048, 512);
  const bA = destino(1024, 512), bS = destino(1024, 512), bL = destino(1024, 512);
  type Vb = [number, number, number, number];
  let silueta: { vb: Vb; paths: string[] } | { img: HTMLImageElement } | null = null;

  const cargarImagen = (url: string) => new Promise<HTMLImageElement>((ok, mal) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => mal(new Error('No se pudo cargar ' + url));
    im.src = url;
  });

  /** Lee el SVG como vector (viewBox + trazos) para rasterizarlo nítido a cualquier tamaño. */
  async function cargarSilueta(url: string) {
    if (/\.svg(\?|#|$)/i.test(url)) {
      const txt = await (await fetch(url)).text();
      const doc = new DOMParser().parseFromString(txt, 'image/svg+xml');
      const svg = doc.querySelector('svg');
      const vb = (svg?.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
      const paths = [...doc.querySelectorAll('path')].map((p) => p.getAttribute('d') || '').filter(Boolean);
      if (vb.length !== 4 || vb.some((n) => !Number.isFinite(n)) || !paths.length)
        throw new Error('El SVG necesita viewBox y al menos un <path>');
      silueta = { vb: vb as Vb, paths };
    } else {
      silueta = { img: await cargarImagen(url) };
    }
    rehornear();
  }

  function dibujarMascara() {
    const x = maskCv.getContext('2d')!;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = '#000';
    x.fillRect(0, 0, MW, MH);
    if (!silueta) return;
    const c = config.composicion;
    const sw = 'img' in silueta ? silueta.img.width : silueta.vb[2];
    const sh = 'img' in silueta ? silueta.img.height : silueta.vb[3];
    const w = MW * 0.81 * c.tamano, h = (w * sh) / sw;
    const cx = MW / 2, cy = MH * (0.5 + c.posicionY / 100);
    if ('img' in silueta) {
      const tmp = document.createElement('canvas');
      tmp.width = Math.round(w); tmp.height = Math.round(h);
      const tx = tmp.getContext('2d')!;
      tx.drawImage(silueta.img, 0, 0, w, h);
      tx.globalCompositeOperation = 'source-in';
      tx.fillStyle = '#fff';
      tx.fillRect(0, 0, w, h);
      x.drawImage(tmp, cx - w / 2, cy - h / 2);
    } else {
      const [vx, vy, vw, vh] = silueta.vb;
      x.translate(cx - w / 2, cy - h / 2);
      x.scale(w / vw, h / vh);
      x.translate(-vx, -vy);
      x.fillStyle = '#fff';
      for (const d of silueta.paths) x.fill(new Path2D(d));
      x.setTransform(1, 0, 0, 1, 0, 0);
    }
  }

  function rehornear() {
    dibujarMascara();
    subir(maskRaw, maskCv);
    const b = config.composicion.desenfoque;
    const s1 = Math.max(0.5, 13 * b), s2 = Math.max(1, 60 * b);
    dibujar(BL, bA, { uSrc: { tex: maskRaw }, uDir: [1 / 1024, 0], uSigma: s1 });
    dibujar(BL, bS, { uSrc: { tex: bA.t }, uDir: [0, 1 / 512], uSigma: s1 });
    dibujar(BL, bA, { uSrc: { tex: bS.t }, uDir: [1 / 1024, 0], uSigma: s2 });
    dibujar(BL, bL, { uSrc: { tex: bA.t }, uDir: [0, 1 / 512], uSigma: s2 });
  }

  async function redibujarTexto() {
    const t = config.texto;
    const familia = `"${t.fuente}", "Arial Black", sans-serif`;
    try { await document.fonts?.load(`200px ${familia}`, t.contenido); } catch { /* sin fuente: usa la alternativa */ }
    const x = textCv.getContext('2d')!;
    x.clearRect(0, 0, 2048, 512);
    let s = 400;
    x.font = `${s}px ${familia}`;
    const w = x.measureText(t.contenido || ' ').width;
    if (w > 1900) { s *= 1900 / w; x.font = `${s}px ${familia}`; }
    x.fillStyle = '#fff';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(t.contenido || ' ', 1024, 262);
    subir(textTex, textCv);
  }

  /* ---------- tamaño, visibilidad y bucle ---------- */
  const ajustar = () => {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = Math.min(devicePixelRatio || 1, config.calidad.pixelRatioMax);
    canvas.width = Math.max(2, Math.min(2400, Math.round(r.width * dpr)));
    canvas.height = Math.max(2, Math.round((canvas.width * r.height) / r.width));
  };
  const ro = new ResizeObserver(ajustar);
  ro.observe(canvas);
  ajustar();

  let visible = true;
  const io = new IntersectionObserver(([e]) => { visible = Boolean(e?.isIntersecting); });
  io.observe(canvas);

  const app: AppAgua = {
    config,
    vista: 'final',
    pausado: matchMedia('(prefers-reduced-motion: reduce)').matches,
    rehornear,
    redibujarTexto,
    cargarSilueta,
    profundidad: 0,
    profundidadFija: null,
    pausar(v) { app.pausado = v; },
    destruir() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };

  await Promise.all([cargarSilueta(config.archivos.silueta), redibujarTexto()]);

  // Profundidad según el scroll: 0 arriba (superficie) y 1 al final de la
  // página, o tras `recorrido` pantallas. Empieza en la posición actual para
  // no animar al cargar.
  const profundidadScroll = () => {
    const final = document.documentElement.scrollHeight - window.innerHeight;
    const tramo = config.fondo.hastaElFinal ? final : config.fondo.recorrido * window.innerHeight;
    return Math.min(1, Math.max(0, window.scrollY / Math.max(1, tramo)));
  };
  app.profundidad = profundidadScroll();

  let tiempo = 6, ultimo = performance.now(), raf = 0;
  const vistas: Record<Vista, number> = { final: 0, campo: 1, quieto: 2 };
  const modos = { oculto: 0, agua: 1, flota: 2 } as const;
  const cuadro = (ahora: number) => {
    raf = requestAnimationFrame(cuadro);
    const dt = Math.min((ahora - ultimo) / 1000, 0.1);
    ultimo = ahora;
    if (!visible) return;
    const m = config.movimiento, c = config.composicion, t = config.texto, f = config.fondo;
    const objetivo = app.profundidadFija ?? profundidadScroll();
    app.profundidad += (objetivo - app.profundidad) * Math.min(1, dt * Math.max(0.1, f.suavizado));
    const g = (i: number) => hex(config.degradado[i] ?? '#000000');
    if (!app.pausado) tiempo += dt * m.velocidad;
    dibujar(MN, null, {
      uRes: [canvas.width, canvas.height], uTime: tiempo,
      uMaskS: { tex: bS.t }, uMaskL: { tex: bL.t }, uText: { tex: textTex },
      uDepth: app.profundidad, uLumTop: f.claroArriba, uLumDeep: f.oscuroAbajo, uVert: f.gradienteVertical,
      uBlobs: f.manchas, uBlobScale: f.escalaManchas, uRays: f.rayos,
      uAmp: m.amplitud, uScale: m.tamanoOndas, uAng: rad(m.direccion), uTurb: m.turbulencia,
      uFlow: m.corriente, uPar: m.profundidad, uBob: m.vaiven,
      uHalo: c.halo, uStreak: c.desenfoqueMovimiento, uSharkOp: c.opacidad, uGrain: c.grano,
      uView: vistas[app.vista],
      uTextMode: modos[t.modo] ?? 0, uTextSize: t.tamano / 100, uTextY: 1 - t.posicionY / 100, uTextOp: t.opacidad,
      uC0: g(0), uC1: g(1), uC2: g(2), uC3: g(3), uC4: g(4),
    });
  };
  raf = requestAnimationFrame(cuadro);
  return app;
}
