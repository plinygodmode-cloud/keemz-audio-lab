/* ==========================================================================
   KEEMZ AUDIO LAB — WebGL2 Transform-Feedback Depth-Mapped Particle Portrait
   --------------------------------------------------------------------------
   Reconstructs KEEMZ's original photograph (/assets/img/keemz-hero.webp) from
   106,000–138,000 photorealistic, depth-mapped, normal-lit WebGL2 particles
   while preserving exact facial identity and 1:1 photographic proportions.

   GPU Architecture (WebGL2 GLSL ES 3.00):
     Pass 1 · Transform Feedback Ping-Pong Spring-Damper Physics
              Per-particle (dispX, dispY, velX, velY) integrated on GPU:
              - Continuous cursor/touch particle-hole repulsion + fluid wake
              - Underdamped Hooke's law elastic recovery (organic rebound)
              - Click/tap radial pressure impulse
     Pass 2 · Depth-Mapped Photorealistic Rendering
              - Staggered cinematic assembly into exact portrait likeness
              - Depth-based 3D head tracking around anatomical neck pivot
              - Directional 3D cursor key-light + Blinn-Phong specular relief
              - Opposite-parallax sync with monumental Bodoni KEEMZ wordmark
              - Subtle ambient life + low-end Web Audio luminescence
              - Full prefers-reduced-motion & WebGL fallback support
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

  /* ------------------------------------------------------------------------
     PASS 1: GPU Transform Feedback Spring-Damper Physics Vertex Shader
     Integrates real elastic (dispX, dispY, velX, velY) per particle every frame.
     ------------------------------------------------------------------------ */
  const PHYSICS_VS = `#version 300 es
  precision highp float;

  in vec3 aPosition;   // Aspect-locked world XYZ
  in vec4 aMeta;       // x: seed, y: headWeight, z: detailWeight, w: size
  in vec4 aState;      // xy: elastic displacement (aspect-scaled space), zw: velocity

  uniform float uDt;
  uniform float uTime;
  uniform float uAspect;
  uniform float uAssemble;
  uniform float uScroll;
  uniform vec2 uPointer;
  uniform vec2 uPointerNDC;
  uniform vec2 uPointerVel;
  uniform float uPointerActive;
  uniform float uPointerDown;
  uniform vec2 uRipplePos;
  uniform float uRippleAge;

  out vec4 vState;

  void main() {
    float seed = aMeta.x;
    float headWeight = aMeta.y;
    float detailWeight = aMeta.z;

    vec2 disp = aState.xy;
    vec2 vel = aState.zw;

    // Mirror exact 3D head-tracked projection to test true cursor proximity
    float pivotY = 0.62;
    float trackWeight = mix(0.24, 1.0, headWeight);
    float yaw = uPointer.x * 0.24 * trackWeight;
    float pitch = -uPointer.y * 0.13 * trackWeight;

    vec3 p = aPosition;
    vec3 rel = vec3(p.x, p.y - pivotY, p.z);
    float cy = cos(yaw), sy = sin(yaw);
    float cx = cos(pitch), sx = sin(pitch);
    rel.xz = mat2(cy, -sy, sy, cy) * rel.xz;
    rel.yz = mat2(cx, -sx, sx, cx) * rel.yz;
    p = vec3(rel.x, rel.y + pivotY, rel.z);

    // Depth-weighted subtle parallax
    p.x += uPointer.x * p.z * 0.16;
    p.y += uPointer.y * p.z * 0.10;

    float fitScale = min(0.90, uAspect * 1.18);
    float camZ = 3.10;
    float persp = camZ / max(0.85, camZ - p.z);
    float yShift = uAspect < 0.85 ? -0.02 : -0.11;
    vec2 baseNdc = vec2(p.x * fitScale / uAspect, p.y * fitScale) * persp + vec2(0.0, yShift);

    // Work in isotropic aspect-corrected screen space so circular holes stay perfectly round
    vec2 curIso = vec2(baseNdc.x * uAspect, baseNdc.y) + disp;
    vec2 ptrIso = vec2(uPointerNDC.x * uAspect, uPointerNDC.y);
    vec2 ptrVelIso = vec2(uPointerVel.x * uAspect, uPointerVel.y);

    vec2 force = vec2(0.0);

    // 1. Continuous temporary cursor hole (repulsion + organic swirl + fluid wake)
    float interactMask = uPointerActive * smoothstep(0.45, 0.92, uAssemble) * (1.0 - smoothstep(0.45, 0.85, uScroll));
    if (interactMask > 0.001) {
      vec2 delta = curIso - ptrIso;
      float dist = length(delta);
      float speed = min(2.4, length(ptrVelIso));
      float holeRadius = mix(0.165, 0.235, uPointerDown) + speed * 0.032;

      if (dist < holeRadius * 2.15) {
        vec2 dir = dist > 0.0008
          ? (delta / dist)
          : vec2(cos(seed * 6.28318), sin(seed * 6.28318));
        vec2 tang = vec2(-dir.y, dir.x);

        // Smooth intense inner core repulsion carves a crisp dark aperture revealing KEEMZ behind
        float inner = 1.0 - smoothstep(0.0, holeRadius, dist);
        float outer = exp(-(dist * dist) / (holeRadius * holeRadius * 0.82));
        float repelMag = (inner * 9.5 + outer * 5.2) * (1.0 + uPointerDown * 1.15 + speed * 0.42);

        // Subtle organic vortex curl + cursor velocity wake so flow feels liquid, never rigid
        float swirlSign = seed > 0.5 ? 1.0 : -1.0;
        float swirl = sin(uTime * 2.4 + seed * 12.56) * 0.28 * swirlSign;
        force += (dir * repelMag + tang * repelMag * swirl) * interactMask;
        force += ptrVelIso * outer * 1.15 * interactMask;
      }
    }

    // 2. Click / tap radial elastic pressure wave
    if (uRippleAge >= 0.0 && uRippleAge < 1.6) {
      vec2 ripIso = vec2(uRipplePos.x * uAspect, uRipplePos.y);
      vec2 rDelta = curIso - ripIso;
      float rDist = length(rDelta);
      float waveR = uRippleAge * 0.88;
      float band = exp(-pow((rDist - waveR) / 0.085, 2.0));
      float decay = pow(1.0 - uRippleAge / 1.6, 1.5);
      vec2 rDir = rDist > 0.001 ? (rDelta / rDist) : vec2(0.0, 1.0);
      force += rDir * band * decay * 7.8;
    }

    // 3. Underdamped Hooke's law spring-damper recovery (fluid elastic snap-back!)
    //    damping ratio zeta = c / (2 * sqrt(k)) ~= 0.54 -> silky organic rebound without jitter
    float stiffness = 22.0 + seed * 11.0 + detailWeight * 7.0;
    float damping = 5.4 + seed * 1.45;
    vec2 acc = force - stiffness * disp - damping * vel;

    vel += acc * uDt;
    disp += vel * uDt;

    // Stability clamp prevents blow-up after long background tab sleeps
    float maxDisp = 0.52;
    float dLen = length(disp);
    if (dLen > maxDisp) {
      disp *= (maxDisp / dLen);
      vel *= 0.65;
    }
    if (dLen < 0.00015 && length(vel) < 0.00015) {
      disp = vec2(0.0);
      vel = vec2(0.0);
    }

    vState = vec4(disp, vel);
  }
  `;

  const PHYSICS_FS = `#version 300 es
  precision lowp float;
  void main() {}
  `;

  /* ------------------------------------------------------------------------
     PASS 2: Photorealistic Depth-Mapped Light Particle Render Shaders
     ------------------------------------------------------------------------ */
  const VERTEX_SHADER = `#version 300 es
  precision highp float;

  in vec3 aPosition;   // Aspect-locked world XYZ (exact original face preserved)
  in vec3 aNormal;     // 3D sculpted + photographic Sobel surface normal
  in vec3 aColor;      // Faithful photographic RGB from original KEEMZ portrait
  in vec3 aScatter;    // Cinematic horizontal/depth assembly origin vector
  in vec4 aMeta;       // x: seed, y: headWeight, z: detailWeight, w: size
  in vec4 aState;      // xy: GPU spring displacement (iso), zw: GPU velocity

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
  uniform vec4 uHoles[${MAX_HOLES}]; // Secondary fallback / trail rim field
  uniform vec2 uRipplePos;
  uniform float uRippleAge;

  out vec3 vColor;
  out float vRelight;
  out float vSpec;
  out float vRimGlow;
  out float vRipple;
  out float vAlpha;
  out float vDetail;

  float easeOutExpo(float x) {
    float t = clamp(x, 0.0, 1.0);
    return t >= 1.0 ? 1.0 : 1.0 - pow(2.0, -9.0 * t);
  }

  void main() {
    float seed = aMeta.x;
    float headWeight = aMeta.y;
    float detailWeight = aMeta.z;
    float baseSize = aMeta.w;

    // 1. Staggered cinematic assembly (face locks into focus first, coat & rim settle seamlessly)
    float delay = (1.0 - headWeight) * 0.20 + seed * 0.22;
    float localAssemble = easeOutExpo((uAssemble - delay * 0.52) / max(0.36, 1.0 - delay * 0.52));
    float scatterAmt = 1.0 - localAssemble;

    vec3 p = aPosition;
    vec3 n = normalize(aNormal);

    // Subtle organic architectural drift during assembly
    float swirlAngle = scatterAmt * (1.25 + seed * 0.9) * (seed > 0.5 ? 1.0 : -1.0);
    float cs = cos(swirlAngle);
    float ss = sin(swirlAngle);
    vec3 scattered = aScatter;
    scattered.xy = mat2(cs, -ss, ss, cs) * scattered.xy;
    p += scattered * scatterAmt;

    // 2. Smooth scroll-driven atmospheric dissipation as user enters lower chapters
    float scrollEase = smoothstep(0.0, 1.0, uScroll);
    float wavePhase = uTime * 0.55 + p.y * 2.4 + seed * 6.2831;
    p.x += sin(wavePhase) * 0.04 * scrollEase * (1.25 - detailWeight * 0.45);
    p.y += scrollEase * 0.24 + cos(wavePhase * 0.75) * 0.025 * scrollEase;
    p.z += (seed - 0.5) * 0.36 * scrollEase;
    p *= (1.0 + scrollEase * 0.11);

    // 3. Natural depth-based 3D head tracking around anatomical neck pivot
    float pivotY = 0.62;
    float trackWeight = mix(0.24, 1.0, headWeight);
    float yaw = uPointer.x * 0.24 * trackWeight;
    float pitch = -uPointer.y * 0.13 * trackWeight;

    vec3 rel = vec3(p.x, p.y - pivotY, p.z);
    float cy = cos(yaw), sy = sin(yaw);
    float cx = cos(pitch), sx = sin(pitch);

    rel.xz = mat2(cy, -sy, sy, cy) * rel.xz;
    rel.yz = mat2(cx, -sx, sx, cx) * rel.yz;
    p = vec3(rel.x, rel.y + pivotY, rel.z);

    // Depth-proportional parallax makes nose/sunglasses glide subtly ahead of shoulders & wordmark
    p.x += uPointer.x * p.z * 0.16;
    p.y += uPointer.y * p.z * 0.10;

    n.xz = mat2(cy, -sy, sy, cy) * n.xz;
    n.yz = mat2(cx, -sx, sx, cx) * n.yz;

    // Subtle living ambient motion (imperceptible breath + delicate atmospheric shimmer)
    float breath = sin(uTime * 0.72 + p.y * 1.4 + seed * 6.2831) * 0.0038 * (1.0 - detailWeight * 0.55);
    float microDrift = cos(uTime * 0.48 + seed * 18.0) * 0.0018 * (1.0 - detailWeight * 0.72);
    p.x += microDrift;
    p.z += breath + uAudioBass * 0.026 * detailWeight;

    // 4. Exact 1:1 aspect-preserving perspective projection (NEVER distorts face)
    float fitScale = min(0.90, uAspect * 1.18);
    float camZ = 3.10;
    float persp = camZ / max(0.85, camZ - p.z);
    float yShift = uAspect < 0.85 ? -0.02 : -0.11;
    vec2 ndc = vec2(p.x * fitScale / uAspect, p.y * fitScale) * persp + vec2(0.0, yShift);

    // 5. Apply GPU Transform-Feedback elastic displacement + fallback hole compatibility
    vec2 springDispNdc = vec2(aState.x / uAspect, aState.y);
    float springAmt = length(aState.xy);
    float springSpeed = length(aState.zw);

    vec2 holeOffset = springDispNdc;
    float rimGlow = clamp(springAmt * 4.4 + springSpeed * 0.55, 0.0, 1.35);
    float holeFade = 1.0 - smoothstep(0.06, 0.24, springAmt) * 0.32;

    // Subtle secondary rim & click ripple resonance
    for (int i = 0; i < ${MAX_HOLES}; i++) {
      vec4 h = uHoles[i];
      if (h.z <= 0.004) continue;
      vec2 delta = (ndc - h.xy) * vec2(uAspect, 1.0);
      float dist = length(delta);
      float rad = max(0.04, h.w);
      float ring = exp(-pow((dist - rad * 1.02) / (rad * 0.48), 2.0));
      rimGlow += ring * h.z * 0.24;
    }

    float ripple = 0.0;
    if (uRippleAge >= 0.0 && uRippleAge < 1.8) {
      vec2 rDelta = (ndc - uRipplePos) * vec2(uAspect, 1.0);
      float rDist = length(rDelta);
      float waveRadius = uRippleAge * 0.88;
      float band = 1.0 - smoothstep(0.0, 0.10, abs(rDist - waveRadius));
      float decay = pow(1.0 - uRippleAge / 1.8, 1.45);
      ripple = band * decay;
    }

    vec2 finalNDC = ndc + holeOffset;

    // 6. Real 3D cursor studio illumination (warm directional key light + Blinn-Phong specular)
    vec2 lightDelta = (finalNDC - uPointerNDC) * vec2(uAspect, 1.0);
    float lightDist = length(lightDelta);
    float spotFalloff = exp(-(lightDist * lightDist) * 3.8) * uPointerActive;

    vec3 lightDir = normalize(vec3(
      (uPointerNDC.x - finalNDC.x) * uAspect * 1.55,
      (uPointerNDC.y - finalNDC.y) * 1.55,
      0.62
    ));
    vec3 viewDir = vec3(0.0, 0.0, 1.0);
    vec3 halfVec = normalize(lightDir + viewDir);
    float ndotl = max(dot(n, lightDir), 0.0);
    float spec = pow(max(dot(n, halfVec), 0.0), 24.0) * spotFalloff;

    // Fixed subtle overhead studio rim light so portrait feels sculpted even before cursor enters
    vec3 keyStudioDir = normalize(vec3(0.28, 0.55, 0.78));
    float baseSculpt = 0.84 + max(dot(n, keyStudioDir), 0.0) * 0.24;
    float relight = spotFalloff * (0.34 + ndotl * 1.05);

    gl_Position = vec4(finalNDC, clamp(-p.z * 0.1, -0.95, 0.95), 1.0);

    // Tight, refined photographic point sizing (crisp facial fidelity, velvety opaque coat coverage)
    float audioLift = 1.0 + uAudioBass * 0.14;
    float sizePx = baseSize * (0.94 + localAssemble * 0.12 + relight * 0.14 + rimGlow * 0.18 + ripple * 0.20) * audioLift;
    gl_PointSize = clamp(sizePx * uPixelRatio, 1.0, 5.4);

    vColor = aColor * baseSculpt;
    vRelight = relight;
    vSpec = spec;
    vRimGlow = min(rimGlow, 1.25);
    vRipple = ripple;
    vDetail = detailWeight;

    // High opaque figure presence so KEEMZ cleanly overlaps & occludes the giant Bodoni wordmark
    float scrollDim = mix(1.0, 0.24, scrollEase);
    float assembleAlpha = mix(0.24, 1.0, localAssemble);
    float baseAlpha = detailWeight < 0.25 ? 0.30 : mix(0.97, 1.0, detailWeight);
    vAlpha = clamp((baseAlpha + uAudioEnergy * 0.04) * assembleAlpha * scrollDim * holeFade, 0.05, 1.0);
  }
  `;

  const FRAGMENT_SHADER = `#version 300 es
  precision highp float;

  in vec3 vColor;
  in float vRelight;
  in float vSpec;
  in float vRimGlow;
  in float vRipple;
  in float vAlpha;
  in float vDetail;

  out vec4 outColor;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float r = length(uv);
    if (r > 0.5) discard;

    // Solid photographic micro-core with silky anti-aliased edge so coat solidly occludes wordmark
    float solidDisc = 1.0 - smoothstep(0.32, 0.50, r);
    float softGlow = exp(-r * r * 9.5);
    float shape = mix(softGlow, solidDisc, vDetail < 0.25 ? 0.18 : 0.90);

    // Controlled studio light palette: warm champagne-ivory key + crisp silver-ivory specular
    vec3 studioKey = vec3(0.95, 0.85, 0.66);
    vec3 silverSpec = vec3(1.0, 0.97, 0.91);

    // Dark shadows stay richly dark until directly kissed by cursor light or hole rim
    vec3 col = vColor * (1.0 + vRelight * 0.92);
    col += studioKey * (vRelight * 0.14 + vRimGlow * 0.19);
    col += silverSpec * (vSpec * 0.52 + vRipple * 0.26);
    col = min(col, vec3(1.0));

    float alpha = shape * vAlpha;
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

  let physicsProgram = null;
  let renderProgram = null;
  let useTransformFeedback = false;

  try {
    renderProgram = gl.createProgram();
    gl.attachShader(renderProgram, compileShader(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(renderProgram, compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(renderProgram);
    if (!gl.getProgramParameter(renderProgram, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(renderProgram) || 'Render program link error');
    }

    if (typeof gl.createTransformFeedback === 'function') {
      physicsProgram = gl.createProgram();
      gl.attachShader(physicsProgram, compileShader(gl.VERTEX_SHADER, PHYSICS_VS));
      gl.attachShader(physicsProgram, compileShader(gl.FRAGMENT_SHADER, PHYSICS_FS));
      gl.transformFeedbackVaryings(physicsProgram, ['vState'], gl.SEPARATE_ATTRIBS);
      gl.linkProgram(physicsProgram);
      if (gl.getProgramParameter(physicsProgram, gl.LINK_STATUS)) {
        useTransformFeedback = true;
      } else {
        console.warn('[KEEMZ WebGL2] Transform Feedback link fallback:', gl.getProgramInfoLog(physicsProgram));
        physicsProgram = null;
      }
    }
  } catch (err) {
    console.error('[KEEMZ WebGL2]', err);
    document.body.classList.add('webgl-unavailable');
    canvas.dataset.renderer = 'fallback';
    return;
  }

  /* ------------------------------------------------------------------------
     Pixel-accurate anatomical silhouette & depth map for keemz-hero.webp (1000x563)
     Derived directly from source photograph measurements — preserves KEEMZ's
     exact face, hair, sunglasses, neck chains, shoulders, and tailored coat
     while cleanly excluding the concrete wall & cast shadow behind him.
     ------------------------------------------------------------------------ */
  function lerp(a, b, t) {
    return a + (b - a) * Math.max(0, Math.min(1, t));
  }

  function coatBoundsAtV(v) {
    // Tightly measured piecewise silhouette edges of KEEMZ's shoulders & tailored overcoat
    let uLeft;
    if (v < 0.39) uLeft = lerp(0.430, 0.392, (v - 0.34) / 0.05);
    else if (v < 0.56) uLeft = lerp(0.392, 0.378, (v - 0.39) / 0.17);
    else if (v < 0.74) uLeft = lerp(0.378, 0.394, (v - 0.56) / 0.18);
    else uLeft = lerp(0.394, 0.412, (v - 0.74) / 0.26);

    let uRight;
    if (v < 0.39) uRight = lerp(0.564, 0.602, (v - 0.34) / 0.05);
    else if (v < 0.58) uRight = lerp(0.602, 0.622, (v - 0.39) / 0.19);
    else if (v < 0.76) uRight = lerp(0.622, 0.600, (v - 0.58) / 0.18);
    else uRight = lerp(0.600, 0.582, (v - 0.76) / 0.24);

    return { uLeft, uRight };
  }

  function isConcreteWallPixel(px) {
    if (!px) return false;
    const chroma = Math.max(px.r, px.g, px.b) - Math.min(px.r, px.g, px.b);
    const warm = px.r - px.b;
    // The concrete studio wall is neutral cool-beige grey (low chroma, medium-bright luma),
    // while KEEMZ's hair/sunglasses/coat are dark (<0.23) and sunlit skin is distinctly warm.
    return px.lum > 0.23 && chroma < 0.115 && warm < 0.095;
  }

  function figureMask(u, v, px) {
    // 1. Head + curly hair silhouette (tightened to exclude wall behind left cheek/ear)
    const hx = (u - 0.491) / 0.041;
    const hy = (v - 0.236) / 0.106;
    const headD = Math.hypot(hx, hy);
    let headMask = Math.max(0, Math.min(1, (1.06 - headD) / 0.18));

    // Hard-strip bright neutral concrete wall pixels anywhere along the head perimeter
    if (headMask > 0 && px) {
      if (isConcreteWallPixel(px) && headD > 0.62) {
        headMask = 0;
      } else if (headD > 0.80 && px.lum > 0.30 && (px.r - px.b) < 0.11) {
        headMask *= 0.15;
      }
    }

    // 2. Neck + open collar bridge
    const nx = (u - 0.495) / 0.042;
    const ny = (v - 0.352) / 0.058;
    const neckD = Math.hypot(nx, ny);
    let neckMask = Math.max(0, Math.min(1, (1.08 - neckD) / 0.22));
    if (neckMask > 0 && neckD > 0.65 && isConcreteWallPixel(px)) {
      neckMask = 0;
    }

    // 3. Tailored shoulders & overcoat body
    let coatMask = 0;
    if (v >= 0.335 && v <= 0.996) {
      const { uLeft, uRight } = coatBoundsAtV(v);
      const pad = 0.011;
      const leftEdge = Math.max(0, Math.min(1, (u - (uLeft - pad)) / (pad * 1.45)));
      const rightEdge = Math.max(0, Math.min(1, ((uRight + pad) - u) / (pad * 1.45)));
      const topShoulder = Math.max(0, Math.min(1, (v - 0.335) / 0.040));
      const shoulderCorner = v < 0.415
        ? Math.max(0, Math.min(1, 1.0 - Math.max(0, Math.abs(u - 0.498) - (0.070 + (v - 0.335) * 0.50)) / 0.028))
        : 1.0;
      coatMask = leftEdge * rightEdge * topShoulder * shoulderCorner;

      // Strip any concrete wall pixels leaking along the outer coat rim (especially lower-right)
      if (coatMask > 0 && px) {
        const edgeDist = Math.min(u - uLeft, uRight - u);
        if (isConcreteWallPixel(px) && edgeDist < 0.028) {
          coatMask = 0;
        }
      }
    }

    return Math.max(headMask, neckMask, coatMask);
  }

  function faceZoneWeight(u, v) {
    const dx = (u - 0.490) / 0.056;
    const dy = (v - 0.252) / 0.118;
    const d = Math.hypot(dx, dy);
    return Math.exp(-d * d * 1.55);
  }

  function smoothHeadTrackWeight(v) {
    // 1.0 across full head & neck (v <= 0.33), cubic blend smoothly into shoulders (0.33..0.54)
    const t = Math.max(0, Math.min(1, (0.54 - v) / 0.21));
    return t * t * (3 - 2 * t);
  }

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

        const gx =
          -lumGrid[idx - imgW - 1] + lumGrid[idx - imgW + 1]
          - 2 * lumGrid[idx - 1] + 2 * lumGrid[idx + 1]
          - lumGrid[idx + imgW - 1] + lumGrid[idx + imgW + 1];
        const gy =
          -lumGrid[idx - imgW - 1] - 2 * lumGrid[idx - imgW] - lumGrid[idx - imgW + 1]
          + lumGrid[idx + imgW - 1] + 2 * lumGrid[idx + imgW] + lumGrid[idx + imgW + 1];
        const edge = Math.min(1, Math.hypot(gx, gy) * 0.85);
        return { r, g, b, lum, gx, gy, edge };
      }

      const isCompact = Math.min(window.innerWidth, window.innerHeight) < 640;
      const COUNT = isCompact ? 106000 : 138000;

      const positions = new Float32Array(COUNT * 3);
      const normals = new Float32Array(COUNT * 3);
      const colors = new Float32Array(COUNT * 3);
      const scatters = new Float32Array(COUNT * 3);
      const metas = new Float32Array(COUNT * 4);

      // Monumental framing: portrait sits cleanly below nav bar and solidly overlaps giant Bodoni KEEMZ
      const SCALE = 2.12;
      const U_CENTER = 0.495;
      const V_CENTER = 0.510;

      let made = 0;

      function writeParticle(u, v, px, detailWeight, isAtmosphere, customSize) {
        if (made >= COUNT) return;
        const wx = (u - U_CENTER) * imgAspect * SCALE;
        const wy = (V_CENTER - v) * SCALE;

        // Anatomically faithful 3D depth relief:
        // Nose/sunglasses closest (+0.40) -> face/neck/chains (+0.28) -> chest/lapels (+0.18) -> shoulders (+0.08)
        const hx = (u - 0.490) / 0.048;
        const hy = (v - 0.244) / 0.105;
        const headRelief = Math.exp(-(hx * hx + hy * hy) * 1.15) * 0.30;

        // Subtle forward bridge for sunglasses & nose
        const nx0 = (u - 0.490) / 0.032;
        const ny0 = (v - 0.258) / 0.038;
        const glassRelief = Math.exp(-(nx0 * nx0 + ny0 * ny0) * 1.6) * 0.09;

        const tx = (u - 0.498) / 0.135;
        const ty = (v - 0.64) / 0.36;
        const torsoRelief = Math.exp(-(tx * tx * 0.92 + ty * ty * 0.55)) * 0.20;

        const baseDepth = isAtmosphere
          ? -0.20 + (px.lum - 0.35) * 0.12 + (rand() - 0.5) * 0.14
          : (headRelief + glassRelief + torsoRelief - 0.04) + (px.lum - 0.26) * 0.09 + px.edge * 0.035 + (rand() - 0.5) * 0.008;

        // 3D normal combining anatomical relief slope with Sobel photo micro-relief
        let nx = isAtmosphere
          ? (rand() - 0.5) * 0.25
          : (hx * headRelief * 1.85 + tx * torsoRelief * 1.15) - px.gx * 0.62;
        let ny = isAtmosphere
          ? (rand() - 0.5) * 0.25
          : -(hy * headRelief * 1.25 + ty * torsoRelief * 0.45) + px.gy * 0.62;
        let nz = 0.84;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;

        // Faithful photographic dark-cinema grading (ZERO washed-out beige snow!)
        // Deep velvet coat tones & black sunglasses stay genuinely dark & authoritative,
        // while warm skin highlights & gold chains preserve natural photographic luminescence.
        let cr, cg, cb;
        if (isAtmosphere) {
          const vTone = Math.min(0.65, px.lum * 0.72 + 0.08);
          cr = vTone * 0.96;
          cg = vTone * 0.90;
          cb = vTone * 0.80;
        } else {
          // Gentle S-curve contrast preserves deep darks while keeping facial planes luminous
          const tone = c => {
            const clamped = Math.max(0, Math.min(1, c));
            const lifted = Math.pow(clamped, 0.92);
            return Math.min(1, lifted * 1.06 + (px.edge * 0.055));
          };
          cr = tone(px.r * 1.03);
          cg = tone(px.g * 0.99);
          cb = tone(px.b * 0.94);

          // Tiny minimum tonal floor purely so coat silhouettes stay visible against pure #040405 black
          const floor = 0.048 + px.edge * 0.075;
          cr = Math.max(floor * 1.18, cr);
          cg = Math.max(floor * 0.92, cg);
          cb = Math.max(floor * 0.86, cb);
        }

        // Architectural horizontal/depth frequency strata scatter for assembly
        const angle = Math.atan2(wy, wx) + (rand() - 0.5) * 0.75;
        const spread = (0.38 + rand() * 1.25) * (isAtmosphere ? 1.5 : 1.0);
        const sx = Math.cos(angle) * spread * 1.18;
        const sy = Math.sin(angle) * spread * 0.64 + (rand() - 0.5) * 0.24;
        const sz = (rand() - 0.5) * 1.55;

        const seed = rand();
        const headTrack = smoothHeadTrackWeight(v);
        const size = customSize || (isAtmosphere ? 0.9 + seed * 1.0 : 1.55 + seed * 0.65);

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
        metas[i4 + 2] = detailWeight;
        metas[i4 + 3] = size;

        made++;
      }

      // ----------------------------------------------------------------------
      // TIER 1 (back layer ~6%): Delicate atmospheric depth dust around backlit rim
      // ----------------------------------------------------------------------
      const atmoTarget = Math.floor(COUNT * 0.06);
      let guard = 0;
      while (made < atmoTarget && guard++ < atmoTarget * 28) {
        const u = 0.24 + rand() * 0.52;
        const v = 0.07 + rand() * 0.90;
        const px = samplePixel(u, v);
        const dx = (u - 0.495) / 0.24;
        const dy = (v - 0.50) / 0.44;
        const radial = Math.exp(-(dx * dx + dy * dy) * 1.45);
        if (rand() > Math.min(1, px.lum * radial * 0.78)) continue;
        writeParticle(u, v, px, 0.14, true, 0.85 + rand() * 0.95);
      }

      // ----------------------------------------------------------------------
      // TIER 2 (midground ~64%): Dense Jittered Photographic Grid over Full Figure
      // Guarantees uniform, rich photorealistic coat & shoulder coverage with ZERO snow!
      // ----------------------------------------------------------------------
      const bodyStep = isCompact ? 1.12 : 0.98; // sub-pixel grid step in 1000x563 photo space
      const bodyTarget = Math.floor(COUNT * 0.70);
      const uStartPx = 362;
      const uEndPx = 640;
      const vStartPx = 70;
      const vEndPx = 561;

      for (let py = vStartPx; py < vEndPx && made < bodyTarget; py += bodyStep) {
        for (let pxCoord = uStartPx; pxCoord < uEndPx && made < bodyTarget; pxCoord += bodyStep) {
          const u = (pxCoord + (rand() - 0.5) * bodyStep * 0.85) / imgW;
          const v = (py + (rand() - 0.5) * bodyStep * 0.85) / imgH;
          const px = samplePixel(u, v);
          const mask = figureMask(u, v, px);
          if (mask < 0.18 || (mask < 0.92 && rand() > mask)) continue;

          // Slightly feather the very bottom 5% coat hem so it melts into the dark room cleanly
          const bottomFade = v > 0.94 ? Math.max(0, (0.996 - v) / 0.056) : 1.0;
          if (bottomFade < 1 && rand() > bottomFade) continue;

          const fz = faceZoneWeight(u, v);
          // Velvety opaque coat coverage (3.1px) tapers to razor-fine facial detail (1.6px)
          const ptSize = isCompact
            ? (2.25 + rand() * 0.50 - fz * 0.65)
            : (3.05 + rand() * 0.62 - fz * 1.25);
          writeParticle(u, v, px, Math.min(0.86, 0.54 + px.edge * 0.22 + fz * 0.18), false, ptSize);
        }
      }

      // ----------------------------------------------------------------------
      // TIER 3 (foreground ~30%): Ultra-High-Resolution Supersampled Face, Sunglasses,
      // Hair, Beard, Neck & Gold Chains Grid — Razor-Sharp Identity Preservation!
      // ----------------------------------------------------------------------
      const faceStep = isCompact ? 0.62 : 0.52;
      const fUStart = 436;
      const fUEnd = 548;
      const fVStart = 70;
      const fVEnd = 266;

      for (let py = fVStart; py < fVEnd && made < COUNT; py += faceStep) {
        for (let pxCoord = fUStart; pxCoord < fUEnd && made < COUNT; pxCoord += faceStep) {
          const u = (pxCoord + (rand() - 0.5) * faceStep * 0.82) / imgW;
          const v = (py + (rand() - 0.5) * faceStep * 0.82) / imgH;
          const px = samplePixel(u, v);
          const mask = figureMask(u, v, px);
          if (mask < 0.22 || (mask < 0.95 && rand() > mask)) continue;

          // Smooth elliptical blend at lower neck/chest transition so there is never a hard seam
          const feU = (u - 0.492) / 0.058;
          const feV = (v - 0.285) / 0.185;
          const ellipse = Math.max(0, 1.0 - Math.pow(feU * feU + feV * feV, 1.6));
          if (ellipse <= 0.02 || (ellipse < 0.85 && rand() > ellipse)) continue;

          const fz = faceZoneWeight(u, v);
          const ptSize = 1.25 + rand() * 0.52 + px.edge * 0.22;
          writeParticle(u, v, px, Math.min(1.0, 0.78 + fz * 0.22), false, ptSize);
        }
      }

      // Top up any remaining slots up to exact COUNT with edge-weighted portrait micro-detail
      guard = 0;
      while (made < COUNT && guard++ < (COUNT - made + 2000) * 40) {
        const u = 0.378 + rand() * 0.244;
        const v = 0.132 + rand() * 0.84;
        const px = samplePixel(u, v);
        const mask = figureMask(u, v, px);
        if (mask < 0.38 || rand() > mask) continue;
        const accept = 0.32 + px.edge * 0.68 + faceZoneWeight(u, v) * 0.38;
        if (rand() > Math.min(1, accept)) continue;
        writeParticle(u, v, px, 0.74, false, 1.35 + rand() * 0.55);
      }

      // Static attribute GPU buffers
      function createStaticBuffer(data) {
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        return buf;
      }

      const bufPosition = createStaticBuffer(positions);
      const bufNormal = createStaticBuffer(normals);
      const bufColor = createStaticBuffer(colors);
      const bufScatter = createStaticBuffer(scatters);
      const bufMeta = createStaticBuffer(metas);

      // Ping-pong dynamic physics buffers (dispX, dispY, velX, velY)
      const zeroState = new Float32Array(COUNT * 4);
      const stateBuffers = [gl.createBuffer(), gl.createBuffer()];
      for (const sb of stateBuffers) {
        gl.bindBuffer(gl.ARRAY_BUFFER, sb);
        gl.bufferData(gl.ARRAY_BUFFER, zeroState, gl.DYNAMIC_COPY);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      function bindAttr(prog, buf, name, size) {
        const loc = gl.getAttribLocation(prog, name);
        if (loc >= 0) {
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
        }
      }

      // Build paired Render VAOs & Physics VAOs for ping-ponging without rebinding every frame
      const renderVAOs = [gl.createVertexArray(), gl.createVertexArray()];
      for (let i = 0; i < 2; i++) {
        gl.bindVertexArray(renderVAOs[i]);
        bindAttr(renderProgram, bufPosition, 'aPosition', 3);
        bindAttr(renderProgram, bufNormal, 'aNormal', 3);
        bindAttr(renderProgram, bufColor, 'aColor', 3);
        bindAttr(renderProgram, bufScatter, 'aScatter', 3);
        bindAttr(renderProgram, bufMeta, 'aMeta', 4);
        bindAttr(renderProgram, stateBuffers[i], 'aState', 4);
      }

      const physicsVAOs = [null, null];
      const transformFeedbacks = [null, null];
      if (useTransformFeedback && physicsProgram) {
        for (let i = 0; i < 2; i++) {
          physicsVAOs[i] = gl.createVertexArray();
          gl.bindVertexArray(physicsVAOs[i]);
          bindAttr(physicsProgram, bufPosition, 'aPosition', 3);
          bindAttr(physicsProgram, bufMeta, 'aMeta', 4);
          bindAttr(physicsProgram, stateBuffers[i], 'aState', 4);

          transformFeedbacks[i] = gl.createTransformFeedback();
          gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedbacks[i]);
          gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, stateBuffers[1 - i]);
        }
        gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
      }
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      const pLoc = useTransformFeedback && physicsProgram ? {
        dt: gl.getUniformLocation(physicsProgram, 'uDt'),
        time: gl.getUniformLocation(physicsProgram, 'uTime'),
        aspect: gl.getUniformLocation(physicsProgram, 'uAspect'),
        assemble: gl.getUniformLocation(physicsProgram, 'uAssemble'),
        scroll: gl.getUniformLocation(physicsProgram, 'uScroll'),
        pointer: gl.getUniformLocation(physicsProgram, 'uPointer'),
        pointerNDC: gl.getUniformLocation(physicsProgram, 'uPointerNDC'),
        pointerVel: gl.getUniformLocation(physicsProgram, 'uPointerVel'),
        pointerActive: gl.getUniformLocation(physicsProgram, 'uPointerActive'),
        pointerDown: gl.getUniformLocation(physicsProgram, 'uPointerDown'),
        ripplePos: gl.getUniformLocation(physicsProgram, 'uRipplePos'),
        rippleAge: gl.getUniformLocation(physicsProgram, 'uRippleAge')
      } : null;

      const uLoc = {
        time: gl.getUniformLocation(renderProgram, 'uTime'),
        pixelRatio: gl.getUniformLocation(renderProgram, 'uPixelRatio'),
        aspect: gl.getUniformLocation(renderProgram, 'uAspect'),
        assemble: gl.getUniformLocation(renderProgram, 'uAssemble'),
        scroll: gl.getUniformLocation(renderProgram, 'uScroll'),
        audioBass: gl.getUniformLocation(renderProgram, 'uAudioBass'),
        audioEnergy: gl.getUniformLocation(renderProgram, 'uAudioEnergy'),
        pointer: gl.getUniformLocation(renderProgram, 'uPointer'),
        pointerNDC: gl.getUniformLocation(renderProgram, 'uPointerNDC'),
        pointerActive: gl.getUniformLocation(renderProgram, 'uPointerActive'),
        holes: gl.getUniformLocation(renderProgram, 'uHoles[0]') || gl.getUniformLocation(renderProgram, 'uHoles'),
        ripplePos: gl.getUniformLocation(renderProgram, 'uRipplePos'),
        rippleAge: gl.getUniformLocation(renderProgram, 'uRippleAge')
      };

      const reducedQuery = typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : { matches: false, addEventListener() {} };

      const wordmarkEl = document.querySelector('.stage-wordmark, .signal-stage .wordmark');
      const depthShadowEl = document.querySelector('.stage-depth-shadow');

      // Interactive pointer & fluid physics state
      const pointerTarget = [0, 0];
      const pointerSmooth = [0, 0];
      const pointerNDC = [0, 0];
      const prevPointerNDC = [0, 0];
      const pointerVel = [0, 0];
      let pointerActiveTarget = 0;
      let pointerActiveSmooth = 0;
      let pointerDownTarget = 0;
      let pointerDownSmooth = 0;

      const holes = new Float32Array(MAX_HOLES * 4);
      let holeCursor = 0;
      let lastHoleX = 99;
      let lastHoleY = 99;

      const ripplePos = [0, 0];
      let rippleStart = -100;

      let assembleProgress = reducedQuery.matches ? 1.0 : 0.0;
      let assembleStart = performance.now();
      const ASSEMBLE_DURATION_MS = 2200;

      let scrollTarget = 0;
      let scrollSmooth = 0;
      let audioBassSmooth = 0;
      let audioEnergySmooth = 0;

      let ping = 0;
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

        if (!reducedQuery.matches && scrollSmooth < 0.72) {
          const distMoved = Math.hypot((nx - lastHoleX) * aspect, ny - lastHoleY);
          if (distMoved > 0.045) {
            depositHole(nx, ny, Math.min(0.75, 0.36 + distMoved * 0.9), 0.145);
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
        pointerDownTarget = 1.0;
        if (!reducedQuery.matches) {
          depositHole(nx, ny, 1.0, 0.20);
          ripplePos[0] = nx;
          ripplePos[1] = ny;
          rippleStart = performance.now();
          lastHoleX = nx;
          lastHoleY = ny;
        }
      }

      function onPointerUp() {
        pointerDownTarget = 0.0;
      }

      function onPointerLeave() {
        pointerActiveTarget = 0.0;
        pointerDownTarget = 0.0;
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

      function syncTypographyDepth() {
        const dim = Math.max(0.08, 1 - scrollSmooth * 0.92);
        if (wordmarkEl) {
          // Subtle opposite parallax creates unmistakable foreground-over-background depth
          const tx = (-pointerSmooth[0] * 18).toFixed(2);
          const ty = (pointerSmooth[1] * 10 + scrollSmooth * -28).toFixed(2);
          wordmarkEl.style.transform = `translate3d(calc(-50% + ${tx}px), calc(-50% + ${ty}px), 0)`;
          wordmarkEl.style.opacity = String(dim.toFixed(3));
        }
        if (depthShadowEl) {
          const sx = (pointerSmooth[0] * 12).toFixed(2);
          const sy = (-pointerSmooth[1] * 7).toFixed(2);
          depthShadowEl.style.transform = `translate3d(calc(-50% + ${sx}px), calc(-50% + ${sy}px), 0)`;
          depthShadowEl.style.opacity = String((dim * 0.95).toFixed(3));
        }
      }

      function draw(now) {
        const dt = Math.min(0.033, Math.max(0.004, (now - lastFrameTime) / 1000));
        lastFrameTime = now;
        const elapsed = (now - startTime) / 1000;

        if (reducedQuery.matches) {
          assembleProgress = 1.0;
          scrollSmooth = scrollTarget;
          pointerSmooth[0] = 0;
          pointerSmooth[1] = 0;
          pointerActiveSmooth = 0;
          pointerDownSmooth = 0;
          pointerVel[0] = 0;
          pointerVel[1] = 0;
        } else {
          if (assembleProgress < 1.0) {
            assembleProgress = Math.min(1.0, (now - assembleStart) / ASSEMBLE_DURATION_MS);
          }

          const followRate = 1 - Math.exp(-dt * 5.2);
          pointerSmooth[0] += (pointerTarget[0] - pointerSmooth[0]) * followRate;
          pointerSmooth[1] += (pointerTarget[1] - pointerSmooth[1]) * followRate;

          prevPointerNDC[0] = pointerNDC[0];
          prevPointerNDC[1] = pointerNDC[1];
          const ndcRate = 1 - Math.exp(-dt * 14.0);
          pointerNDC[0] += (pointerTarget[0] - pointerNDC[0]) * ndcRate;
          pointerNDC[1] += (pointerTarget[1] - pointerNDC[1]) * ndcRate;

          pointerVel[0] = (pointerNDC[0] - prevPointerNDC[0]) / dt;
          pointerVel[1] = (pointerNDC[1] - prevPointerNDC[1]) / dt;

          pointerActiveSmooth += (pointerActiveTarget - pointerActiveSmooth) * (1 - Math.exp(-dt * 6.0));
          pointerDownSmooth += (pointerDownTarget - pointerDownSmooth) * (1 - Math.exp(-dt * 12.0));
          scrollSmooth += (scrollTarget - scrollSmooth) * (1 - Math.exp(-dt * 7.5));

          const healFactor = Math.exp(-dt * 2.1);
          for (let i = 0; i < MAX_HOLES; i++) {
            const sIdx = i * 4 + 2;
            if (holes[sIdx] > 0.002) {
              holes[sIdx] *= healFactor;
              holes[i * 4 + 3] = Math.max(0.05, holes[i * 4 + 3] * (1 - dt * 0.14));
            } else {
              holes[sIdx] = 0;
            }
          }

          const audio = window.KEEMZAudio && typeof window.KEEMZAudio.getEnergy === 'function'
            ? window.KEEMZAudio.getEnergy()
            : { bass: 0, energy: 0 };
          const audioRate = 1 - Math.exp(-dt * 12.0);
          audioBassSmooth += (audio.bass - audioBassSmooth) * audioRate;
          audioEnergySmooth += (audio.energy - audioEnergySmooth) * audioRate;
        }

        const rippleAge = (now - rippleStart) / 1000;
        syncTypographyDepth();

        // PASS 1: WebGL2 Transform Feedback spring-damper physics step
        if (useTransformFeedback && physicsProgram && pLoc && !reducedQuery.matches) {
          gl.useProgram(physicsProgram);
          gl.bindVertexArray(physicsVAOs[ping]);
          gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedbacks[ping]);

          gl.uniform1f(pLoc.dt, dt);
          gl.uniform1f(pLoc.time, elapsed);
          gl.uniform1f(pLoc.aspect, aspect);
          gl.uniform1f(pLoc.assemble, assembleProgress);
          gl.uniform1f(pLoc.scroll, scrollSmooth);
          gl.uniform2f(pLoc.pointer, pointerSmooth[0], pointerSmooth[1]);
          gl.uniform2f(pLoc.pointerNDC, pointerNDC[0], pointerNDC[1]);
          gl.uniform2f(pLoc.pointerVel, pointerVel[0], pointerVel[1]);
          gl.uniform1f(pLoc.pointerActive, pointerActiveSmooth);
          gl.uniform1f(pLoc.pointerDown, pointerDownSmooth);
          gl.uniform2f(pLoc.ripplePos, ripplePos[0], ripplePos[1]);
          gl.uniform1f(pLoc.rippleAge, rippleAge);

          gl.enable(gl.RASTERIZER_DISCARD);
          gl.beginTransformFeedback(gl.POINTS);
          gl.drawArrays(gl.POINTS, 0, made);
          gl.endTransformFeedback();
          gl.disable(gl.RASTERIZER_DISCARD);

          gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
          gl.bindVertexArray(null);
          ping = 1 - ping;
        }

        // PASS 2: Render depth-mapped photorealistic light particles
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

        gl.useProgram(renderProgram);
        gl.bindVertexArray(renderVAOs[ping]);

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
      window.addEventListener('pointerup', onPointerUp, { passive: true });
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
      canvas.dataset.physics = useTransformFeedback ? 'transform-feedback' : 'uniform-holes';
      canvas.dataset.source = 'keemz-original-photo';
      document.body.classList.add('webgl-ready');

      window.KEEMZScene = {
        points: made,
        physics: useTransformFeedback ? 'transform-feedback' : 'uniform-holes',
        triggerAssembly,
        setScrollProgress: val => { scrollTarget = Math.max(0, Math.min(1, Number(val) || 0)); },
        // Clean telemetry / automated QA inspection hook (read-only state)
        getState: () => ({
          points: made,
          physics: useTransformFeedback ? 'transform-feedback' : 'uniform-holes',
          assembleProgress,
          pointer: [...pointerSmooth],
          pointerNDC: [...pointerNDC],
          pointerActive: pointerActiveSmooth
        })
      };

      document.querySelectorAll('[data-particle-count]').forEach(el => {
        el.textContent = `${made.toLocaleString('en-US')} DEPTH PARTICLES`;
      });

      resize();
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
