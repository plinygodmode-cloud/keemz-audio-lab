/* ==========================================================================
   KEEMZ AUDIO LAB — WebGL2 Depth-Mapped Light Particle Portrait Engine
   --------------------------------------------------------------------------
   Constructs KEEMZ's original photograph (/assets/img/keemz-hero.webp) from
   104,000–128,000 depth-mapped, normal-lit WebGL2 light particles while
   preserving exact facial identity and 1:1 photographic aspect proportions.

   Interactions:
     · Dynamic particle assembly on load / entry reveal
     · Natural 3D head tracking following cursor / touch
     · 3D surface-normal relighting of the particle relief under cursor
     · Temporary organic cursor/touch hole that swirls and heals smoothly
     · Click/tap harmonic light ripple across the particle field
     · Smooth scroll-driven atmospheric transitions
     · Subtle audio-reactive low-end luminescence breathing
     · Full prefers-reduced-motion & background-tab performance handling
   ========================================================================== */
(() => {
  'use strict';

  const canvas = document.getElementById('portrait-field') || document.getElementById('bg');
  if (!canvas) return;

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    premultipliedAlpha: true,
    powerPreference: 'high-performance'
  });

  if (!gl) {
    document.body.classList.add('webgl-unavailable');
    canvas.dataset.renderer = 'fallback';
    return;
  }

  const MAX_HOLES = 6;

  const VERTEX_SHADER = `#version 300 es
  precision highp float;

  in vec3 aPosition;   // Aspect-locked world XYZ (face-preserved)
  in vec3 aNormal;     // 3D sculpted + Sobel photo normal
  in vec3 aColor;      // Preserved photographic warm-cinematic RGB
  in vec3 aScatter;    // Organic initial assembly scatter vector
  in vec4 aMeta;       // x: seed, y: headWeight, z: detailWeight, w: size

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uAspect;
  uniform float uAssemble;
  uniform float uScroll;
  uniform float uAudioBass;
  uniform float uAudioEnergy;
  uniform vec2 uPointer;
  uniform vec2 uPointerNDC;
  uniform float uPointerActive;
  uniform vec4 uHoles[${MAX_HOLES}]; // xy: NDC pos, z: strength [0..1], w: radius
  uniform vec2 uRipplePos;
  uniform float uRippleAge;

  out vec3 vColor;
  out float vRelight;
  out float vRimGlow;
  out float vRipple;
  out float vAlpha;

  float smoothEase(float x) {
    float t = clamp(x, 0.0, 1.0);
    return 1.0 - pow(1.0 - t, 3.4);
  }

  void main() {
    float seed = aMeta.x;
    float headWeight = aMeta.y;
    float detailWeight = aMeta.z;
    float baseSize = aMeta.w;

    // 1. Dynamic staggered assembly (face converges first, coat & smoke settle smoothly)
    float delay = (1.0 - headWeight) * 0.24 + seed * 0.22;
    float localAssemble = smoothEase((uAssemble - delay * 0.62) / max(0.32, 1.0 - delay * 0.62));
    float scatterAmt = 1.0 - localAssemble;

    vec3 p = aPosition;
    vec3 n = normalize(aNormal);

    // Subtle organic swirl during assembly
    float swirlAngle = scatterAmt * (1.8 + seed * 1.4) * (seed > 0.5 ? 1.0 : -1.0);
    float cs = cos(swirlAngle);
    float ss = sin(swirlAngle);
    vec3 scattered = aScatter;
    scattered.xy = mat2(cs, -ss, ss, cs) * scattered.xy;
    p += scattered * scatterAmt;

    // 2. Smooth scroll-driven atmospheric drift & expansion
    float scrollEase = smoothstep(0.0, 1.0, uScroll);
    float wavePhase = uTime * 0.65 + p.y * 2.8 + seed * 6.2831;
    p.x += sin(wavePhase) * 0.045 * scrollEase * (1.3 - detailWeight * 0.5);
    p.y += scrollEase * 0.22 + cos(wavePhase * 0.8) * 0.03 * scrollEase;
    p.z += (seed - 0.5) * 0.42 * scrollEase;
    p *= (1.0 + scrollEase * 0.14);

    // 3. Natural head-tracking following cursor around anatomical portrait pivot
    //    Head turns subtly more than lower torso with smooth neck falloff (zero distortion)
    float pivotY = 0.58;
    float trackWeight = mix(0.54, 1.0, headWeight);
    float yaw = uPointer.x * 0.25 * trackWeight;
    float pitch = -uPointer.y * 0.13 * trackWeight;

    vec3 rel = vec3(p.x, p.y - pivotY, p.z);
    float cy = cos(yaw), sy = sin(yaw);
    float cx = cos(pitch), sx = sin(pitch);

    // Rotate position and surface normal consistently
    rel.xz = mat2(cy, -sy, sy, cy) * rel.xz;
    rel.yz = mat2(cx, -sx, sx, cx) * rel.yz;
    p = vec3(rel.x, rel.y + pivotY, rel.z);

    n.xz = mat2(cy, -sy, sy, cy) * n.xz;
    n.yz = mat2(cx, -sx, sx, cx) * n.yz;

    // Gentle living breath + audio low-end relief resonance
    float breath = sin(uTime * 0.85 + seed * 9.0) * 0.005 * (1.0 - detailWeight * 0.4);
    p.z += breath + uAudioBass * 0.032 * detailWeight;

    // 4. Exact 1:1 aspect-preserving perspective projection (NEVER stretches or squashes face)
    float fitScale = min(0.92, uAspect * 1.46);
    float camZ = 3.25;
    float persp = camZ / max(0.9, camZ - p.z);
    vec2 ndc = vec2(p.x * fitScale / uAspect, p.y * fitScale) * persp;

    // 5. Organic temporary cursor & touch holes (computed in exact aspect-corrected NDC space)
    vec2 holeOffset = vec2(0.0);
    float rimGlow = 0.0;
    float holeFade = 1.0;

    for (int i = 0; i < ${MAX_HOLES}; i++) {
      vec4 h = uHoles[i];
      if (h.z <= 0.004) continue;
      vec2 delta = (ndc - h.xy) * vec2(uAspect, 1.0);
      float dist = length(delta);
      float rad = max(0.04, h.w);
      float gauss = exp(-(dist * dist) / (rad * rad));
      float strength = h.z * gauss;

      vec2 dir = dist > 0.0008 ? (delta / dist) : vec2(cos(seed * 6.2831), sin(seed * 6.2831));
      // Subtle organic tangential curl as particles part and heal back
      vec2 tang = vec2(-dir.y, dir.x);
      float curl = sin(uTime * 3.2 + seed * 12.0) * 0.24;
      vec2 push = (dir + tang * curl) * strength * (0.15 + 0.06 * seed);
      holeOffset += vec2(push.x / uAspect, push.y);

      // Luminous golden rim around the healing void
      float ring = exp(-pow((dist - rad * 1.05) / (rad * 0.52), 2.0));
      rimGlow += ring * h.z * 0.42;
      holeFade *= (1.0 - strength * 0.68);
    }

    // Expanding concentric harmonic ripple on click / tap
    float ripple = 0.0;
    if (uRippleAge >= 0.0 && uRippleAge < 2.2) {
      vec2 rDelta = (ndc - uRipplePos) * vec2(uAspect, 1.0);
      float rDist = length(rDelta);
      float waveRadius = uRippleAge * 0.72;
      float band = 1.0 - smoothstep(0.0, 0.13, abs(rDist - waveRadius));
      float decay = pow(1.0 - uRippleAge / 2.2, 1.4);
      ripple = band * decay;
      vec2 rDir = rDist > 0.001 ? (rDelta / rDist) : vec2(0.0, 1.0);
      holeOffset += vec2(rDir.x / uAspect, rDir.y) * ripple * 0.022;
    }

    vec2 finalNDC = ndc + holeOffset;

    // 6. Real 3D cursor relief relighting (key light positioned at cursor in front of portrait)
    vec2 lightDelta = (finalNDC - uPointerNDC) * vec2(uAspect, 1.0);
    float lightDist = length(lightDelta);
    float spotFalloff = exp(-(lightDist * lightDist) * 4.8) * uPointerActive;

    vec3 lightDir = normalize(vec3(
      (uPointerNDC.x - finalNDC.x) * uAspect * 1.4,
      (uPointerNDC.y - finalNDC.y) * 1.4,
      0.68
    ));
    vec3 viewDir = vec3(0.0, 0.0, 1.0);
    vec3 halfVec = normalize(lightDir + viewDir);
    float ndotl = max(dot(n, lightDir), 0.0);
    float spec = pow(max(dot(n, halfVec), 0.0), 18.0);
    float relight = spotFalloff * (0.45 + ndotl * 1.25 + spec * 1.45);

    gl_Position = vec4(finalNDC, clamp(-p.z * 0.1, -0.95, 0.95), 1.0);

    // Crisp micro-point sizing with slight bloom on relit / rim particles
    float audioLift = 1.0 + uAudioBass * 0.22;
    float sizePx = baseSize * (0.86 + localAssemble * 0.2 + relight * 0.22 + rimGlow * 0.35 + ripple * 0.28) * audioLift;
    gl_PointSize = clamp(sizePx * uPixelRatio, 1.0, 5.2);

    vColor = aColor;
    vRelight = relight;
    vRimGlow = min(rimGlow, 1.4);
    vRipple = ripple;

    // Dim smoothly as user scrolls deeper so editorial content stays sharp
    float scrollDim = mix(1.0, 0.34, scrollEase);
    float assembleAlpha = mix(0.28, 1.0, localAssemble);
    vAlpha = clamp((0.52 + detailWeight * 0.42 + uAudioEnergy * 0.16) * assembleAlpha * scrollDim * holeFade, 0.08, 1.0);
  }
  `;

  const FRAGMENT_SHADER = `#version 300 es
  precision highp float;

  in vec3 vColor;
  in float vRelight;
  in float vRimGlow;
  in float vRipple;
  in float vAlpha;

  out vec4 outColor;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float r = length(uv);
    if (r > 0.5) discard;

    // Crisp luminous core with silky Gaussian halo
    float core = 1.0 - smoothstep(0.08, 0.5, r);
    float halo = exp(-r * r * 11.0);
    float shape = mix(core, halo, 0.45);

    // Warm studio champagne-gold key light relighting + ivory specular highlight
    vec3 warmLight = vec3(0.96, 0.80, 0.48);
    vec3 ivorySpec = vec3(1.0, 0.96, 0.88);

    vec3 col = vColor * (0.94 + vRelight * 0.85);
    col += warmLight * (vRelight * 0.28 + vRimGlow * 0.36);
    col += ivorySpec * (vRipple * 0.36 + max(0.0, vRelight - 0.85) * 0.26);
    col = min(col, vec3(1.0));

    float alpha = shape * vAlpha * clamp(0.76 + vRelight * 0.22 + vRimGlow * 0.22 + vRipple * 0.28, 0.0, 1.0);
    outColor = vec4(col * alpha, alpha);
  }
  `;

  function compileShader(type, source) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) || 'Shader compile error';
      gl.deleteShader(sh);
      throw new Error(log);
    }
    return sh;
  }

  let program;
  try {
    program = gl.createProgram();
    gl.attachShader(program, compileShader(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(program, compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'Program link error');
    }
  } catch (err) {
    console.error('[KEEMZ WebGL2]', err);
    document.body.classList.add('webgl-unavailable');
    canvas.dataset.renderer = 'fallback';
    return;
  }

  // Soft anatomical figure mask & head zone matching keemz-hero.webp (1000x563)
  function figureMask(u, v) {
    // Head + hair ellipse
    const hx = (u - 0.492) / 0.062;
    const hy = (v - 0.238) / 0.125;
    const headD = Math.sqrt(hx * hx + hy * hy);
    const headMask = Math.max(0, Math.min(1, (1.28 - headD) / 0.38));

    // Neck + upper chest bridge
    const nx = (u - 0.495) / 0.068;
    const ny = (v - 0.365) / 0.085;
    const neckD = Math.sqrt(nx * nx + ny * ny);
    const neckMask = Math.max(0, Math.min(1, (1.2 - neckD) / 0.35));

    // Tailored shoulders + overcoat silhouette
    const torsoHalfW = v < 0.44
      ? 0.08 + Math.max(0, (v - 0.31) / 0.13) * 0.072
      : 0.152 - Math.max(0, (v - 0.56) * 0.055);
    const tx = Math.abs(u - 0.498) / Math.max(0.05, torsoHalfW);
    const torsoV = v >= 0.31 && v <= 0.995 ? 1 : 0;
    const torsoMask = torsoV * Math.max(0, Math.min(1, (1.16 - tx) / 0.28));

    return Math.max(headMask, neckMask, torsoMask);
  }

  function faceZoneWeight(u, v) {
    const dx = (u - 0.492) / 0.068;
    const dy = (v - 0.255) / 0.125;
    const d = Math.sqrt(dx * dx + dy * dy);
    return Math.exp(-d * d * 1.45);
  }

  function smoothHeadTrackWeight(v) {
    // 1.0 across head/neck (v <= 0.34), smoothly blends to 0.0 across chest/coat
    const t = Math.max(0, Math.min(1, (0.50 - v) / 0.18));
    return t * t * (3 - 2 * t);
  }

  // Deterministic PRNG for consistent, repeatable high-craft particle distribution
  let prngState = 0x4b45454d;
  function rand() {
    prngState = (prngState * 1664525 + 1013904223) >>> 0;
    return prngState / 4294967296;
  }

  const portraitSrc = canvas.dataset.portraitSrc || '/assets/img/keemz-hero.webp';
  const portraitImage = new Image();
  portraitImage.decoding = 'async';
  portraitImage.src = portraitSrc;

  portraitImage.onload = () => {
    try {
      const imgW = portraitImage.naturalWidth || 1000;
      const imgH = portraitImage.naturalHeight || 563;
      const imgAspect = imgW / imgH;

      const offscreen = document.createElement('canvas');
      offscreen.width = imgW;
      offscreen.height = imgH;
      const ctx = offscreen.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(portraitImage, 0, 0);
      const rgba = ctx.getImageData(0, 0, imgW, imgH).data;

      // Precompute luminance grid for fast Sobel gradient & surface-normal computation
      const lumGrid = new Float32Array(imgW * imgH);
      for (let i = 0, p = 0; i < lumGrid.length; i++, p += 4) {
        lumGrid[i] = (0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2]) / 255;
      }

      function samplePixel(u, v) {
        const ix = Math.max(1, Math.min(imgW - 2, Math.floor(u * imgW)));
        const iy = Math.max(1, Math.min(imgH - 2, Math.floor(v * imgH)));
        const idx = iy * imgW + ix;
        const k = idx * 4;
        const r = rgba[k] / 255;
        const g = rgba[k + 1] / 255;
        const b = rgba[k + 2] / 255;
        const lum = lumGrid[idx];

        // 3x3 Sobel gradient for edge importance & photo micro-normals
        const gx =
          -lumGrid[idx - imgW - 1] + lumGrid[idx - imgW + 1]
          - 2 * lumGrid[idx - 1] + 2 * lumGrid[idx + 1]
          - lumGrid[idx + imgW - 1] + lumGrid[idx + imgW + 1];
        const gy =
          -lumGrid[idx - imgW - 1] - 2 * lumGrid[idx - imgW] - lumGrid[idx - imgW + 1]
          + lumGrid[idx + imgW - 1] + 2 * lumGrid[idx + imgW] + lumGrid[idx + imgW + 1];
        const edge = Math.min(1, Math.hypot(gx, gy) * 0.9);
        return { r, g, b, lum, gx, gy, edge };
      }

      const isCompact = Math.min(window.innerWidth, window.innerHeight) < 640;
      const COUNT = isCompact ? 104000 : 128000;

      const positions = new Float32Array(COUNT * 3);
      const normals = new Float32Array(COUNT * 3);
      const colors = new Float32Array(COUNT * 3);
      const scatters = new Float32Array(COUNT * 3);
      const metas = new Float32Array(COUNT * 4);

      const SCALE = 2.18;
      const U_CENTER = 0.496;
      const V_CENTER = 0.535;

      const atmoTarget = Math.floor(COUNT * 0.10);
      const torsoTarget = Math.floor(COUNT * 0.56);
      let made = 0;

      function writeParticle(u, v, px, detailBoost, isAtmosphere) {
        const wx = (u - U_CENTER) * imgAspect * SCALE;
        const wy = (V_CENTER - v) * SCALE;

        // Anatomically coherent depth relief (keeps head & sunglasses properly forward!)
        const hx = (u - 0.492) / 0.058;
        const hy = (v - 0.245) / 0.115;
        const headRelief = Math.exp(-(hx * hx + hy * hy) * 1.15) * 0.26;

        const tx = (u - 0.498) / 0.145;
        const ty = (v - 0.65) / 0.38;
        const torsoRelief = Math.exp(-(tx * tx * 0.85 + ty * ty * 0.5)) * 0.17;

        const baseDepth = isAtmosphere
          ? -0.18 + (px.lum - 0.35) * 0.14 + (rand() - 0.5) * 0.16
          : (headRelief + torsoRelief - 0.06) + (px.lum - 0.32) * 0.14 + px.edge * 0.045 + (rand() - 0.5) * 0.014;

        // Combine analytical anatomical normal with photographic Sobel gradient
        let nx = isAtmosphere ? (rand() - 0.5) * 0.3 : (hx * headRelief * 1.8 + tx * torsoRelief * 1.1) - px.gx * 0.55;
        let ny = isAtmosphere ? (rand() - 0.5) * 0.3 : -(hy * headRelief * 1.2 + ty * torsoRelief * 0.5) + px.gy * 0.55;
        let nz = 0.82;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;

        // Preserve KEEMZ's original photographic palette with subtle luxury dark-cinema grading
        // Warm ivory highlights on skin/chains, deep espresso-burgundy coat tones, silver-warm smoke
        const lift = isAtmosphere ? 0.18 : 0.24;
        const gamma = 0.84;
        let cr = Math.min(1, Math.pow(Math.max(0.02, px.r), gamma) * 0.94 + lift * px.lum * 0.35);
        let cg = Math.min(1, Math.pow(Math.max(0.02, px.g), gamma) * 0.90 + lift * px.lum * 0.30);
        let cb = Math.min(1, Math.pow(Math.max(0.02, px.b), gamma) * 0.86 + lift * px.lum * 0.24);

        // Preserve silhouette contour clarity on dark sunglasses & coat edges without washing them out
        const minLuma = isAtmosphere ? 0.14 : (0.24 + px.edge * 0.38);
        const curLuma = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
        if (curLuma < minLuma) {
          const boost = minLuma - curLuma;
          cr = Math.min(1, cr + boost * 1.04);
          cg = Math.min(1, cg + boost * 0.98);
          cb = Math.min(1, cb + boost * 0.90);
        }

        // Subtle champagne-white micro-glints on bright specular edges
        if (!isAtmosphere && px.edge > 0.38 && rand() > 0.84) {
          cr = Math.min(1, cr + 0.2);
          cg = Math.min(1, cg + 0.18);
          cb = Math.min(1, cb + 0.12);
        }

        // Coherent radial/frequency scatter vector for dynamic assembly animation
        const angle = Math.atan2(wy, wx) + (rand() - 0.5) * 1.1;
        const spread = (0.45 + rand() * 1.55) * (isAtmosphere ? 1.4 : 1.0);
        const sx = Math.cos(angle) * spread;
        const sy = Math.sin(angle) * spread * 0.82 + (rand() - 0.5) * 0.35;
        const sz = (rand() - 0.5) * 1.4;

        const seed = rand();
        const headTrack = smoothHeadTrackWeight(v);
        const size = isAtmosphere
          ? 0.85 + seed * 1.1
          : 0.95 + (1.0 - detailBoost * 0.25) * seed * 1.15 + px.edge * 0.35;

        const i3 = made * 3;
        const i4 = made * 4;
        positions[i3] = wx;
        positions[i3 + 1] = wy;
        positions[i3 + 2] = baseDepth;

        normals[i3] = nx;
        normals[i3 + 1] = ny;
        normals[i3 + 2] = nz;

        colors[i3] = cr;
        colors[i3 + 1] = cg;
        colors[i3 + 2] = cb;

        scatters[i3] = sx;
        scatters[i3 + 1] = sy;
        scatters[i3 + 2] = sz;

        metas[i4] = seed;
        metas[i4 + 1] = headTrack;
        metas[i4 + 2] = detailBoost;
        metas[i4 + 3] = size;

        made++;
      }

      // Tier 1 (drawn first / back layer): Subtle Studio Smoke & Atmospheric Halo from original backdrop
      let guard = 0;
      while (made < atmoTarget && guard++ < atmoTarget * 22) {
        const u = 0.14 + rand() * 0.72;
        const v = 0.06 + rand() * 0.92;
        const px = samplePixel(u, v);
        const dx = (u - 0.5) / 0.36;
        const dy = (v - 0.52) / 0.46;
        const radial = Math.exp(-(dx * dx + dy * dy) * 0.9);
        if (rand() > Math.min(1, px.lum * radial * 0.92)) continue;

        writeParticle(u, v, px, 0.18, true);
      }

      // Tier 2 (drawn second / midground): Full Shoulders, Overcoat, Lapels, Arms & Silhouette
      guard = 0;
      while (made < torsoTarget && guard++ < (torsoTarget - atmoTarget) * 24) {
        const u = 0.31 + rand() * 0.38;
        const v = 0.26 + rand() * 0.73;
        const mask = figureMask(u, v);
        if (mask < 0.05 || rand() > mask) continue;

        const tu = (u - 0.5) / 0.19;
        const tv = (v - 0.62) / 0.37;
        const torsoFeather = Math.max(0, 1.0 - Math.pow(tu * tu + tv * tv, 1.5));
        if (torsoFeather <= 0.02) continue;

        const px = samplePixel(u, v);
        const acceptProb = (0.34 + px.lum * 0.56 + px.edge * 0.62) * (0.35 + torsoFeather * 0.65);
        if (rand() > Math.min(1, acceptProb)) continue;

        writeParticle(u, v, px, 0.45 + px.edge * 0.35, false);
      }

      // Tier 3 (drawn last / foreground): High-detail Face, Hair, Sunglasses, Neck & Chains
      guard = 0;
      while (made < COUNT && guard++ < (COUNT - torsoTarget) * 28) {
        const u = 0.385 + rand() * 0.23;
        const v = 0.095 + rand() * 0.42;
        const mask = figureMask(u, v);
        if (mask < 0.08 || rand() > mask) continue;

        // Smooth elliptical feathering eliminates any rectangular sampling boundary across chest/shoulders
        const fu = (u - 0.5) / 0.115;
        const fv = (v - 0.305) / 0.21;
        const faceEllipse = Math.max(0, 1.0 - Math.pow(fu * fu + fv * fv, 1.35));
        if (faceEllipse <= 0.02) continue;

        const px = samplePixel(u, v);
        const fz = faceZoneWeight(u, v);
        // Retain both highlights AND dark sunglasses/hair/beard contours via edge + face zone priority
        const acceptProb = (0.36 + px.lum * 0.48 + px.edge * 0.65 + fz * 0.28) * faceEllipse;
        if (rand() > Math.min(1, acceptProb)) continue;

        writeParticle(u, v, px, Math.min(1, 0.65 + fz * 0.35), false);
      }

      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);

      function bindAttribute(name, data, size) {
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        const location = gl.getAttribLocation(program, name);
        if (location >= 0) {
          gl.enableVertexAttribArray(location);
          gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
        }
      }

      bindAttribute('aPosition', positions, 3);
      bindAttribute('aNormal', normals, 3);
      bindAttribute('aColor', colors, 3);
      bindAttribute('aScatter', scatters, 3);
      bindAttribute('aMeta', metas, 4);
      gl.bindVertexArray(null);

      const uLoc = {
        time: gl.getUniformLocation(program, 'uTime'),
        pixelRatio: gl.getUniformLocation(program, 'uPixelRatio'),
        aspect: gl.getUniformLocation(program, 'uAspect'),
        assemble: gl.getUniformLocation(program, 'uAssemble'),
        scroll: gl.getUniformLocation(program, 'uScroll'),
        audioBass: gl.getUniformLocation(program, 'uAudioBass'),
        audioEnergy: gl.getUniformLocation(program, 'uAudioEnergy'),
        pointer: gl.getUniformLocation(program, 'uPointer'),
        pointerNDC: gl.getUniformLocation(program, 'uPointerNDC'),
        pointerActive: gl.getUniformLocation(program, 'uPointerActive'),
        holes: gl.getUniformLocation(program, 'uHoles[0]') || gl.getUniformLocation(program, 'uHoles'),
        ripplePos: gl.getUniformLocation(program, 'uRipplePos'),
        rippleAge: gl.getUniformLocation(program, 'uRippleAge')
      };

      const reducedQuery = typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : { matches: false, addEventListener() {} };

      // Smooth interactive state
      const pointerTarget = [0, 0];
      const pointerSmooth = [0, 0];
      const pointerNDC = [0, 0];
      let pointerActiveTarget = 0;
      let pointerActiveSmooth = 0;

      // Living organic healing hole ring buffer (6 slots: x, y, strength, radius)
      const holes = new Float32Array(MAX_HOLES * 4);
      let holeCursor = 0;
      let lastHoleX = 99;
      let lastHoleY = 99;

      const ripplePos = [0, 0];
      let rippleStart = -100;

      let assembleProgress = reducedQuery.matches ? 1.0 : 0.0;
      let assembleStart = performance.now();
      const ASSEMBLE_DURATION_MS = 2350;

      let scrollTarget = 0;
      let scrollSmooth = 0;
      let audioBassSmooth = 0;
      let audioEnergySmooth = 0;

      let dpr = 1;
      let aspect = 1;
      let raf = 0;
      let running = false;
      let visible = !document.hidden;
      let startTime = performance.now();
      let lastFrameTime = startTime;

      function updateScrollTarget() {
        const doc = document.documentElement;
        const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
        // Smooth transition completes over first 1.15 viewport heights so hero melts cleanly into content
        const heroSpan = Math.min(maxScroll, window.innerHeight * 1.15);
        scrollTarget = maxScroll <= 2 ? 0 : Math.max(0, Math.min(1, window.scrollY / Math.max(1, heroSpan)));
        if (window.KEEMZAudio && typeof window.KEEMZAudio.setScrollProgress === 'function') {
          window.KEEMZAudio.setScrollProgress(Math.max(0, Math.min(1, window.scrollY / maxScroll)));
        }
      }

      function depositHole(nx, ny, strength, radius) {
        const idx = holeCursor * 4;
        holes[idx] = nx;
        holes[idx + 1] = ny;
        holes[idx + 2] = Math.min(1.0, strength);
        holes[idx + 3] = radius;
        holeCursor = (holeCursor + 1) % MAX_HOLES;
      }

      function resize() {
        const w = Math.max(1, window.innerWidth);
        const h = Math.max(1, window.innerHeight);
        dpr = Math.min(window.devicePixelRatio || 1, w < 768 ? 1.6 : 2.0);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        aspect = w / h;
        gl.viewport(0, 0, canvas.width, canvas.height);
        updateScrollTarget();
        if (reducedQuery.matches) draw(performance.now());
      }

      function toNDC(clientX, clientY) {
        return [
          (clientX / Math.max(1, window.innerWidth)) * 2 - 1,
          -((clientY / Math.max(1, window.innerHeight)) * 2 - 1)
        ];
      }

      function onPointerMove(e) {
        const [nx, ny] = toNDC(e.clientX, e.clientY);
        pointerTarget[0] = nx;
        pointerTarget[1] = ny;
        pointerActiveTarget = 1.0;

        if (window.KEEMZAudio && typeof window.KEEMZAudio.setPointer === 'function') {
          window.KEEMZAudio.setPointer(nx, ny);
        }

        // Only deposit hover cavity when moving smoothly across the portrait zone
        if (!reducedQuery.matches && scrollSmooth < 0.72) {
          const distMoved = Math.hypot((nx - lastHoleX) * aspect, ny - lastHoleY);
          if (distMoved > 0.055) {
            const velBoost = Math.min(0.68, 0.34 + distMoved * 0.9);
            depositHole(nx, ny, velBoost, 0.135);
            lastHoleX = nx;
            lastHoleY = ny;
          }
        }
      }

      function onPointerDown(e) {
        if (e.target instanceof Element && e.target.closest('a, button, input, select, textarea, form, .cart-drawer, .checkout-modal')) {
          return;
        }
        const [nx, ny] = toNDC(e.clientX, e.clientY);
        pointerTarget[0] = nx;
        pointerTarget[1] = ny;
        pointerActiveTarget = 1.0;
        if (!reducedQuery.matches) {
          depositHole(nx, ny, 1.0, 0.19);
          ripplePos[0] = nx;
          ripplePos[1] = ny;
          rippleStart = performance.now();
          lastHoleX = nx;
          lastHoleY = ny;
        }
      }

      function onPointerLeave() {
        pointerActiveTarget = 0.0;
        pointerTarget[0] = 0;
        pointerTarget[1] = 0;
      }

      function triggerAssembly() {
        if (reducedQuery.matches) {
          assembleProgress = 1.0;
          draw(performance.now());
          return;
        }
        assembleProgress = 0.0;
        assembleStart = performance.now();
        if (!running && visible) start();
      }

      function draw(now) {
        const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
        lastFrameTime = now;
        const elapsed = (now - startTime) / 1000;

        if (reducedQuery.matches) {
          assembleProgress = 1.0;
          scrollSmooth = scrollTarget;
          pointerSmooth[0] = 0;
          pointerSmooth[1] = 0;
          pointerActiveSmooth = 0;
        } else {
          // Hold assembly until entry screen closes, then smoothly assemble into portrait
          if (document.documentElement.classList.contains('entry-active')) {
            assembleStart = now;
            assembleProgress = 0.0;
          } else if (assembleProgress < 1.0) {
            assembleProgress = Math.min(1.0, (now - assembleStart) / ASSEMBLE_DURATION_MS);
          }

          // Smooth pointer tracking & relighting decay
          const followRate = 1 - Math.exp(-dt * 5.8);
          pointerSmooth[0] += (pointerTarget[0] - pointerSmooth[0]) * followRate;
          pointerSmooth[1] += (pointerTarget[1] - pointerSmooth[1]) * followRate;
          pointerNDC[0] += (pointerTarget[0] - pointerNDC[0]) * (1 - Math.exp(-dt * 10.5));
          pointerNDC[1] += (pointerTarget[1] - pointerNDC[1]) * (1 - Math.exp(-dt * 10.5));
          pointerActiveSmooth += (pointerActiveTarget - pointerActiveSmooth) * (1 - Math.exp(-dt * 4.0));

          // Smooth scroll transition
          scrollSmooth += (scrollTarget - scrollSmooth) * (1 - Math.exp(-dt * 7.5));

          // Organic exponential healing of all temporary holes
          const healFactor = Math.exp(-dt * 1.95);
          for (let i = 0; i < MAX_HOLES; i++) {
            const sIdx = i * 4 + 2;
            if (holes[sIdx] > 0.002) {
              holes[sIdx] *= healFactor;
              // Gently contract radius as particles flow home
              holes[i * 4 + 3] = Math.max(0.05, holes[i * 4 + 3] * (1 - dt * 0.14));
            } else {
              holes[sIdx] = 0;
            }
          }

          // Subtle audio reactivity when sound is playing
          const audio = window.KEEMZAudio && typeof window.KEEMZAudio.getEnergy === 'function'
            ? window.KEEMZAudio.getEnergy()
            : { bass: 0, energy: 0 };
          const audioRate = 1 - Math.exp(-dt * 12.0);
          audioBassSmooth += (audio.bass - audioBassSmooth) * audioRate;
          audioEnergySmooth += (audio.energy - audioEnergySmooth) * audioRate;
        }

        const rippleAge = (now - rippleStart) / 1000;

        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

        gl.useProgram(program);
        gl.bindVertexArray(vao);

        gl.uniform1f(uLoc.time, elapsed);
        gl.uniform1f(uLoc.pixelRatio, dpr);
        gl.uniform1f(uLoc.aspect, aspect);
        gl.uniform1f(uLoc.assemble, assembleProgress);
        gl.uniform1f(uLoc.scroll, scrollSmooth);
        gl.uniform1f(uLoc.audioBass, audioBassSmooth);
        gl.uniform1f(uLoc.audioEnergy, audioEnergySmooth);
        gl.uniform2f(uLoc.pointer, pointerSmooth[0], pointerSmooth[1]);
        gl.uniform2f(uLoc.pointerNDC, pointerNDC[0], pointerNDC[1]);
        gl.uniform1f(uLoc.pointerActive, pointerActiveSmooth);
        gl.uniform4fv(uLoc.holes, holes);
        gl.uniform2f(uLoc.ripplePos, ripplePos[0], ripplePos[1]);
        gl.uniform1f(uLoc.rippleAge, rippleAge);

        gl.drawArrays(gl.POINTS, 0, made);
        gl.bindVertexArray(null);
      }

      function tick(now) {
        if (!running || !visible || reducedQuery.matches) return;
        draw(now);
        raf = window.requestAnimationFrame(tick);
      }

      function start() {
        if (running || !visible || reducedQuery.matches) return;
        running = true;
        lastFrameTime = performance.now();
        raf = window.requestAnimationFrame(tick);
      }

      function stop() {
        running = false;
        if (raf) window.cancelAnimationFrame(raf);
        raf = 0;
      }

      window.addEventListener('pointermove', onPointerMove, { passive: true });
      window.addEventListener('pointerdown', onPointerDown, { passive: true });
      document.addEventListener('pointerleave', onPointerLeave, { passive: true });
      window.addEventListener('scroll', updateScrollTarget, { passive: true });
      window.addEventListener('resize', resize, { passive: true });
      document.addEventListener('visibilitychange', () => {
        visible = !document.hidden;
        if (visible && !reducedQuery.matches) start();
        else stop();
      });

      if (typeof reducedQuery.addEventListener === 'function') {
        reducedQuery.addEventListener('change', () => {
          if (reducedQuery.matches) {
            stop();
            assembleProgress = 1.0;
            draw(performance.now());
          } else {
            start();
          }
        });
      }

      canvas.dataset.points = String(made);
      canvas.dataset.renderer = 'webgl2';
      canvas.dataset.source = 'keemz-original-photo';
      document.body.classList.add('webgl-ready');

      window.KEEMZScene = {
        points: made,
        triggerAssembly,
        setScrollProgress: val => { scrollTarget = Math.max(0, Math.min(1, Number(val) || 0)); }
      };

      // Update any particle count telemetry slots cleanly
      document.querySelectorAll('[data-particle-count]').forEach(el => {
        el.textContent = `${made.toLocaleString('en-US')} LIGHT PARTICLES`;
      });

      resize();
      // Delay assembly start slightly if entry screen is active on index.html
      if (document.documentElement.classList.contains('entry-active') && !reducedQuery.matches) {
        assembleProgress = 0.0;
      }
      draw(performance.now());
      if (!reducedQuery.matches) start();
    } catch (err) {
      console.error('[KEEMZ portrait sample]', err);
      document.body.classList.add('webgl-unavailable');
      canvas.dataset.renderer = 'fallback';
    }
  };

  portraitImage.onerror = () => {
    console.error('[KEEMZ] portrait image failed to load:', portraitSrc);
    document.body.classList.add('webgl-unavailable');
    canvas.dataset.renderer = 'fallback';
  };
})();
