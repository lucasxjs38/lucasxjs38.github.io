/**
 * water.js — original wet-ground / harbor-water overlay for Three.js r160.
 *
 * A dark base asphalt plane + one Reflector overlay with a custom shader:
 *   - macro wet mask (procedural canvas texture or supplied maskTexture),
 *     broken up with fbm so shorelines are crinkly, not blobby
 *   - roughness-driven anisotropic blur: 9 taps on the reflection target,
 *     stretched along the receding view direction (per-pixel rotated so the
 *     taps read as grain, not as ghost copies). Radius grows with
 *     roughness / distance; dry patches stay matte
 *   - high-frequency normal perturbation (noise gradients, not sine waves)
 *     plus rain-ring slopes that visibly bend the reflection
 *   - luminance speckle that shatters the sun's mirror image into a
 *     shimmering wet path
 *   - wet/dry rim darkening and a thin-film colour shift toward the horizon
 *   - Fresnel-driven alpha (max 0.42, so it reads wet rather than mirror)
 *   - 26 animated rain-impact rings evaluated in-shader (no extra pass)
 *   - slight blue tint
 *   - optional merged puddle discs that reuse the SAME reflection render target
 *     (they are children of the Reflector, so they are skipped during its
 *      reflection pass automatically: no feedback, no extra render target)
 *
 * Usage:
 *   import { createWetGround } from './water.js';
 *   const wet = createWetGround({ THREE, scene, size: 60 });
 *   scene.add(wet.mesh);          // mesh is a Group (base + reflector + puddles)
 *   wet.update(elapsedSeconds);   // once per frame
 */

import { Reflector } from 'three/addons/objects/Reflector.js';

const RIPPLE_COUNT = 26;

/* ------------------------------------------------------------------ */
/* small deterministic helpers                                         */
/* ------------------------------------------------------------------ */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas2d(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { canvas: c, ctx: c.getContext('2d') };
}

/* ------------------------------------------------------------------ */
/* procedural asphalt                                                 */
/* ------------------------------------------------------------------ */

function makeAsphaltTexture(THREE) {
  const S = 512;
  const { canvas, ctx } = canvas2d(S, S);
  const rnd = mulberry32(0x51a7);
  const img = ctx.createImageData(S, S);
  const d = img.data;

  for (let i = 0; i < d.length; i += 4) {
    const base = 50 + (rnd() - 0.5) * 22;
    const g = base + (rnd() - 0.5) * 10;
    d[i] = base * 0.94;
    d[i + 1] = g;
    d[i + 2] = g * 1.06;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // coarse aggregate speckles
  for (let i = 0; i < 8200; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 0.6 + rnd() * 1.6;
    const v = rnd();
    ctx.fillStyle = v > 0.55
      ? `rgba(200,206,214,${0.08 + rnd() * 0.22})`
      : `rgba(8,9,12,${0.10 + rnd() * 0.28})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // faint tar seams / cracks
  ctx.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    let x = rnd() * S;
    let y = rnd() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.strokeStyle = `rgba(14,15,18,${0.25 + rnd() * 0.3})`;
    ctx.lineWidth = 0.8 + rnd() * 2.2;
    const steps = 8 + Math.floor(rnd() * 10);
    for (let s = 0; s < steps; s++) {
      x += (rnd() - 0.5) * 46;
      y += (rnd() - 0.5) * 46;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // worn lighter patches
  for (let i = 0; i < 16; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 24 + rnd() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(150,155,164,${0.025 + rnd() * 0.05})`);
    g.addColorStop(1, 'rgba(150,155,164,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/* ------------------------------------------------------------------ */
/* macro wet mask                                                     */
/* ------------------------------------------------------------------ */

function makeWetMaskTexture(THREE) {
  const S = 1024;
  const { canvas, ctx } = canvas2d(S, S);
  const rnd = mulberry32(0x9e3779b9);

  ctx.fillStyle = 'rgb(52,52,52)';
  ctx.fillRect(0, 0, S, S);

  // big water basins
  for (let i = 0; i < 78; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 55 + rnd() * 250;
    const a = 0.10 + rnd() * 0.34;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(235,245,255,${a})`);
    g.addColorStop(0.55, `rgba(215,232,245,${a * 0.55})`);
    g.addColorStop(1, 'rgba(200,220,235,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // dry islands
  for (let i = 0; i < 130; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 12 + rnd() * 70;
    const a = 0.10 + rnd() * 0.22;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${a})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // fine grain so mask edges are not perfectly smooth
  for (let i = 0; i < 26000; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const v = rnd() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${0.02 + rnd() * 0.05})`;
    ctx.fillRect(x, y, 1 + rnd() * 2, 1 + rnd() * 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  return tex;
}

/* ------------------------------------------------------------------ */
/* shaders                                                            */
/* ------------------------------------------------------------------ */

const VERT = /* glsl */`
  uniform mat4 textureMatrix;
  varying vec4 vUv4;
  varying vec3 vWorldPos;
  varying vec2 vAway;      // NDC direction from this point toward the viewer

  void main() {
    vUv4 = textureMatrix * vec4(position, 1.0);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;

    vec4 clip = projectionMatrix * viewMatrix * wp;
    gl_Position = clip;

    // screen-space direction of "away from the camera" (the receding axis
    // of the wet plane). Used to streak the reflection blur along view depth.
    vec3 away = wp.xyz - cameraPosition;
    away.y = 0.0;
    float al = length(away);
    away = al > 1e-4 ? away / al : vec3(0.0, 0.0, 1.0);
    vec4 clip2 = projectionMatrix * viewMatrix * (wp + vec4(away * 2.0, 0.0));
    vec2 s0 = clip.xy / max(clip.w, 1e-4);
    vec2 s1 = clip2.xy / max(clip2.w, 1e-4);
    vAway = s1 - s0;
  }
`;

const FRAG = /* glsl */`
  precision highp float;

  #define RIPPLE_COUNT ${RIPPLE_COUNT}

  uniform vec3 color;
  uniform sampler2D tDiffuse;
  uniform sampler2D uWetMask;
  uniform float uMaskScale;
  uniform float uTime;
  uniform vec4 uRipples[RIPPLE_COUNT];
  uniform vec3 uTint;
  uniform float uRain;
  uniform float uFogMode;
  uniform float uFogDensity;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform vec2 uTexel;
  uniform float uAspect;
  uniform float uSlopeGain;
  uniform float uHalfSize;

  varying vec4 vUv4;
  varying vec3 vWorldPos;
  varying vec2 vAway;

  float hash12(vec2 p) {
    p = fract(p * vec2(443.8975, 441.4237));
    p += dot(p, p + 19.19);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec2 q = vWorldPos.xz;

    /* --- macro wet mask ------------------------------------------ */
    vec2 maskUv = q * uMaskScale + 0.5;
    float macro = texture2D(uWetMask, maskUv).r;

    // break the soft blobby mask into crinkly, organic shorelines
    float f1 = vnoise(q * 1.05 + 3.7);
    float f2 = vnoise(q * 3.30 - 1.3);
    float f3 = vnoise(q * 9.10 + 7.9);
    float dNear = 1.0 - smoothstep(9.0, 26.0, distance(cameraPosition, vWorldPos));
    float fbm = f1 * 0.55 + f2 * 0.30 + f3 * 0.15 * dNear;

    float wet = smoothstep(0.26, 0.56, macro * 0.78 + fbm * 0.34 - 0.05);
    wet = clamp(wet, 0.0, 1.0);
    float sheen = mix(0.40, 1.0, wet);        // permanent damp sheen

    /* --- view / fresnel ------------------------------------------ */
    vec3 V = normalize(cameraPosition - vWorldPos);
    float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 2.7);
    float graze = mix(0.26, 1.0, fres);
    float camDist = distance(cameraPosition, vWorldPos);

    /* --- micro relief -------------------------------------------- */
    float blotch = vnoise(q * 0.55 + vec2(0.0, uTime * 0.015));
    float filmN = vnoise(q * 2.90 - vec2(uTime * 0.02, 0.0));
    float grain = vnoise(q * 13.0 + vec2(uTime * 0.42, uTime * 0.27));
    // near-field aggregate: 2-8 cm stone bumps that make the film read as
    // rough asphalt rather than a polished slab. Fades out past ~14 m so it
    // never aliases into sparkle noise at the far end of the yard.
    float nearAgg = 1.0 - smoothstep(6.0, 16.0, camDist);
    float agg1 = vnoise(q * 27.0 + 3.3);
    float agg2 = vnoise(q * 61.0 + vec2(0.0, 8.1));
    float agg = (agg1 * 0.62 + agg2 * 0.38);

    // fine slopes: high-frequency noise only, so the breakup shimmers
    // like gravel under a film of water instead of rolling in sine waves
    vec2 micro = vec2(
      vnoise(q * 6.5 + vec2(0.0, uTime * 0.07)) - 0.5,
      vnoise(q * 6.5 + vec2(41.7, 11.3)) - 0.5
    ) * 0.0021;
    micro += vec2(
      vnoise(q * 15.0 + vec2(uTime * 0.11, 3.1)) - 0.5,
      vnoise(q * 15.0 + vec2(7.7, 53.1)) - 0.5
    ) * 0.0009;
    // isotropic stone slopes (agg2 is the finest octave -> 1-3 cm at eye
    // height); this is what breaks the sun's reflection into grit.
    micro += vec2(
      vnoise(q * 61.0 + vec2(19.1, 3.7)) - 0.5,
      vnoise(q * 61.0 + vec2(4.3, 44.9)) - 0.5
    ) * 0.0011 * nearAgg;
    micro *= 0.30 + 0.70 * sheen;

    // wind ripples
    float w1 = sin(dot(q, vec2(1.35, 0.42)) + uTime * 1.05)
             + 0.55 * sin(dot(q, vec2(-0.62, 2.05)) - uTime * 0.72);
    float w2 = sin(dot(q, vec2(0.55, -1.9)) + uTime * 1.65 + 1.7)
             + 0.5 * sin(dot(q, vec2(2.4, 0.9)) + uTime * 1.22);
    vec2 slope = vec2(w1, w2) * 0.00035 + vec2(w2, -w1) * 0.00022;
    slope += micro;
    slope *= (0.35 + 0.65 * sheen) * (0.55 + 0.85 * uRain);
    slope *= 0.75 + 0.50 * blotch;             // calm / windy patches
    slope *= 0.80 + 0.40 * filmN;

    /* --- rain impact rings (single pass, in-shader) --------------- */
    float ringSum = 0.0;
    vec2 ringDir = vec2(0.0);
    float ringSharp = 0.0;

    for (int i = 0; i < RIPPLE_COUNT; i++) {
      vec4 rp = uRipples[i];
      float age = rp.z;
      float life = rp.w;
      if (age >= life) continue;

      vec2 diff = q - rp.xy;
      float dlen = sqrt(max(dot(diff, diff), 1e-6));
      float radius = age * 0.48 + 0.02;
      float width = 0.034 + age * 0.052;
      float band = 1.0 - smoothstep(0.0, width, abs(dlen - radius));
      float fade = 1.0 - age / life;
      float ring = band * fade * fade;

      ringSum += ring;
      ringSharp = max(ringSharp, ring);
      ringDir += diff / max(dlen, 1e-4) * ring;
    }
    ringSum = clamp(ringSum, 0.0, 1.0);

    // do not let a ring right at the player's feet become a giant decal
    float ringFade = smoothstep(1.5, 6.0, camDist);
    float ringA = ringSum * ringFade;

    // a ring is a real surface slope: it bends the reflection
    slope += ringDir * 0.030 * ringFade * (0.30 + 0.70 * sheen);
    slope += vec2(-ringDir.y, ringDir.x) * 0.014 * ringFade * sheen;
    slope *= uSlopeGain;

    /* --- roughness: dry = matte, wet = glossy, far = blurrier ------ */
    float rough = mix(0.92, 0.19, wet);
    rough = mix(rough, 1.0, 0.28 * (1.0 - blotch));
    // aggregate roughness jitter: some stones stay proud of the film (matte)
    // while the hollows hold water (glossy). Without this the whole plane
    // takes the same blur radius and reads like a mirror.
    rough += (agg - 0.5) * 0.24 * nearAgg;
    rough += clamp(camDist, 0.0, 60.0) * 0.0110;
    rough += uRain * 0.035;
    rough = clamp(rough, 0.0, 1.0);

    /* --- reflection uv ------------------------------------------- */
    vec2 uv = vUv4.xy / max(vUv4.w, 1e-4);
    // near field: shimmer; far field: let the blur do the work instead of
    // sliding the whole silhouette around
    // bounded overall: the distortion must never slide a whole silhouette
    float offGain = min(1.15, (0.35 + 0.95 * sheen) * (0.55 + 0.80 * graze))
                  * clamp(1.9 / (1.0 + camDist * 0.11), 0.22, 1.35);
    vec2 off = slope * offGain;

    // per-pixel grain keeps the specular blob from being a flat plateau
    float gj = hash12(gl_FragCoord.xy * 1.31);
    off += (vec2(gj, hash12(gl_FragCoord.xy + 17.3)) - 0.5) * 0.0022 * (0.25 + rough);

    /* --- anisotropic blur along the receding direction ------------ */
    vec2 sdir = vAway * vec2(uAspect, 1.0);
    float sl = length(sdir);
    sdir = sl > 1e-5 ? sdir / sl : vec2(0.0, 1.0);
    // stretch the kernel along the receding axis (long wet smears)
    sdir = normalize(vec2(sdir.x, sdir.y * 2.4));
    vec2 pdir = vec2(-sdir.y, sdir.x);

    // per-pixel rotate: only a slight jitter now; the mip chain below does
    // the actual de-patterning (a fixed 9-tap kernel used to leave a
    // chevron / "watermark" grid on smooth wet areas).
    float ka = (hash12(gl_FragCoord.xy * 0.731) - 0.5) * 0.44;
    float ca = cos(ka), sa = sin(ka);
    sdir = vec2(sdir.x * ca - sdir.y * sa, sdir.x * sa + sdir.y * ca);
    pdir = vec2(-sdir.y, sdir.x);

    float R = (2.40 + 22.0 * rough * rough) * uTexel.y;
    vec2 base = uv + off;

    // Blur by sampling the reflection RT's mip chain: a wide gaussian-ish
    // footprint per tap, so no discrete ghost offsets / zig-zag edges.
    float lodBias = clamp(0.92 + rough * 4.15 + camDist * 0.006, 0.0, 4.8);
    vec3 refl = texture2D(tDiffuse, base, lodBias).rgb * 0.32;
    refl += texture2D(tDiffuse, base + sdir * R, lodBias).rgb * 0.185;
    refl += texture2D(tDiffuse, base - sdir * R, lodBias).rgb * 0.185;
    refl += texture2D(tDiffuse, base + pdir * R * 0.60, lodBias).rgb * 0.155;
    refl += texture2D(tDiffuse, base - pdir * R * 0.60, lodBias).rgb * 0.155;

    /* --- highlight roll-off: sun becomes a streak, not a slab ----- */
    float reflLum = dot(refl, vec3(0.2126, 0.7152, 0.0722));
    refl *= 1.0 / (1.0 + max(0.0, reflLum - 0.30) * 1.05);
    reflLum = dot(refl, vec3(0.2126, 0.7152, 0.0722));
    refl *= mix(0.50, 1.22, smoothstep(0.002, 0.055, reflLum));

    // broken glints inside the sun path
    float glint = smoothstep(0.50, 0.84, grain) * smoothstep(0.10, 0.55, reflLum);
    refl *= 1.0 + glint * 0.50 * sheen;

    // fine wet-asphalt speckle: breaks the sun's mirror image into a
    // shimmering path instead of one smooth blob
    float sp1 = vnoise(q * 23.0 + vec2(0.0, uTime * 0.05));
    float sp2 = vnoise(q * 6.5 + vec2(uTime * 0.03, 11.0));
    float sp3 = vnoise(q * 61.0 + 5.0);
    float sn = sp1 * 0.50 + sp2 * 0.34 + sp3 * 0.16;
    float speck = mix(0.45, 1.55, smoothstep(0.24, 0.78, sn));
    float speckAmt = smoothstep(0.03, 0.24, reflLum) * (0.30 + 0.70 * sheen);
    refl *= mix(1.0, speck, speckAmt);

    // soft shoulder on the sun's core so the tone map keeps the grain
    refl = refl / (1.0 + max(vec3(0.0), refl - 0.55) * 1.5);

    /* --- water tint / thin-film colour shift ---------------------- */
    vec3 tinted = mix(refl, refl * vec3(1.00, 0.985, 0.95), 0.55);
    tinted += uTint * 0.070 * sheen;

    float filmEdge = smoothstep(0.55, 1.0, fres) * smoothstep(6.0, 44.0, camDist);
    tinted = mix(tinted, tinted * vec3(0.82, 0.96, 1.14) + uTint * 0.035, filmEdge * 0.55);

    // wet/dry rim: darkening where the film thins out
    float rim = clamp(4.0 * wet * (1.0 - wet), 0.0, 1.0);
    tinted *= 1.0 - 0.30 * rim;

    tinted += uTint * ringA * 0.12 * sheen;
    tinted += vec3(0.95, 0.86, 0.70) * ringSharp * 0.16 * sheen * ringFade;

    /* --- alpha, hard-capped so it never becomes a mirror ---------- */
    float alpha = wet * graze * 0.34;
    alpha *= 0.55 + 0.45 * wet;
    // dry stones poke through the film -> the wet sheet gets pinholes
    alpha *= mix(1.0, 0.72 + 0.52 * smoothstep(0.30, 0.72, agg), nearAgg);
    alpha += ringA * (0.35 + 0.65 * wet) * 0.26;
    alpha = max(alpha, 0.025 * graze * sheen);
    alpha = clamp(alpha, 0.0, 0.36);

    // never let the overlay's own plane edge show as a hard line
    vec2 edgeD = vec2(uHalfSize - abs(q.x), uHalfSize - abs(q.y));
    alpha *= smoothstep(0.0, 5.0, min(edgeD.x, edgeD.y));

    /* --- fade with scene fog so the overlay dies at the horizon --- */
    float fogAmt = 0.0;
    if (uFogMode > 0.5 && uFogMode < 1.5) {
      float fd = uFogDensity * camDist;
      fogAmt = 1.0 - exp(-fd * fd);
    } else if (uFogMode >= 1.5) {
      fogAmt = smoothstep(uFogNear, uFogFar, camDist);
    }
    alpha *= (1.0 - clamp(fogAmt, 0.0, 0.985));

    gl_FragColor = vec4(tinted, alpha);

    // NOTE: output stays linear here; the composer's OutputPass does the
    // tone map + sRGB encode once for the whole frame (no double grade).
  }
`;

const PUDDLE_VERT = /* glsl */`
  uniform mat4 textureMatrix;
  attribute vec2 aCenter;
  attribute float aRadius;
  varying vec4 vUv4;
  varying vec3 vWorldPos;
  varying vec2 vLocal;
  varying vec2 vCenter;
  varying float vRadius;
  varying vec2 vAway;

  void main() {
    vUv4 = textureMatrix * vec4(position, 1.0);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vLocal = position.xy;
    vCenter = aCenter;
    vRadius = aRadius;

    vec4 clip = projectionMatrix * viewMatrix * wp;
    gl_Position = clip;

    vec3 away = wp.xyz - cameraPosition;
    away.y = 0.0;
    float al = length(away);
    away = al > 1e-4 ? away / al : vec3(0.0, 0.0, 1.0);
    vec4 clip2 = projectionMatrix * viewMatrix * (wp + vec4(away * 2.0, 0.0));
    vAway = clip2.xy / max(clip2.w, 1e-4) - clip.xy / max(clip.w, 1e-4);
  }
`;

const PUDDLE_FRAG = /* glsl */`
  precision highp float;

  #define RIPPLE_COUNT ${RIPPLE_COUNT}

  uniform vec3 color;
  uniform sampler2D tDiffuse;
  uniform float uTime;
  uniform vec4 uRipples[RIPPLE_COUNT];
  uniform vec3 uTint;
  uniform float uRain;
  uniform float uFogMode;
  uniform float uFogDensity;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform vec2 uTexel;
  uniform float uAspect;

  varying vec4 vUv4;
  varying vec3 vWorldPos;
  varying vec2 vLocal;
  varying vec2 vCenter;
  varying float vRadius;
  varying vec2 vAway;

  float hash12(vec2 p) {
    p = fract(p * vec2(443.8975, 441.4237));
    p += dot(p, p + 19.19);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec2 q = vWorldPos.xz;

    /* puddle footprint: soft irregular edge */
    vec2 lp = vLocal - vCenter;
    float rr = length(lp) / max(vRadius, 1e-3);
    float wob = 0.06 * sin(atan(lp.y, lp.x) * 5.0 + vRadius * 9.0)
              + 0.025 * sin(atan(lp.y, lp.x) * 11.0 - vRadius * 17.0);
    float edge = 1.0 - smoothstep(0.58, 1.0, rr + wob);
    if (edge <= 0.001) discard;

    vec3 V = normalize(cameraPosition - vWorldPos);
    float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 2.4);
    float graze = mix(0.3, 1.0, fres);
    float camDist = distance(cameraPosition, vWorldPos);

    /* --- slopes: wind + fine film + rain rings -------------------- */
    float grain = vnoise(q * 12.0 + vec2(uTime * 0.4, uTime * 0.3));
    vec2 micro = vec2(
      sin(q.x * 8.1 + q.y * 2.4 + uTime * 1.4)
        + 0.6 * sin(q.x * 21.0 - q.y * 15.0 - uTime * 2.3),
      cos(q.y * 7.2 - q.x * 2.9 + uTime * 1.2)
        + 0.6 * cos(q.y * 18.5 + q.x * 12.7 + uTime * 2.0)
    ) * 0.0020;

    float w1 = sin(dot(q, vec2(1.9, 0.5)) + uTime * 1.2)
             + 0.5 * sin(dot(q, vec2(-0.8, 2.4)) - uTime * 0.8);
    float w2 = sin(dot(q, vec2(0.7, -2.2)) + uTime * 1.8 + 2.1)
             + 0.5 * sin(dot(q, vec2(2.7, 1.1)) + uTime * 1.35);
    vec2 slope = vec2(w1, w2) * 0.0011 + vec2(w2, -w1) * 0.0007 + micro * 0.8;
    slope *= 0.65 + 0.55 * uRain;

    float ringSum = 0.0;
    vec2 ringDir = vec2(0.0);
    float ringSharp = 0.0;
    for (int i = 0; i < RIPPLE_COUNT; i++) {
      vec4 rp = uRipples[i];
      float age = rp.z;
      float life = rp.w;
      if (age >= life) continue;
      vec2 diff = q - rp.xy;
      float dlen = sqrt(max(dot(diff, diff), 1e-6));
      float radius = age * 0.42 + 0.02;
      float width = 0.026 + age * 0.040;
      float band = 1.0 - smoothstep(0.0, width, abs(dlen - radius));
      float fade = 1.0 - age / life;
      float ring = band * fade * fade;
      ringSum += ring;
      ringSharp = max(ringSharp, ring);
      ringDir += diff / max(dlen, 1e-4) * ring;
    }
    ringSum = clamp(ringSum, 0.0, 1.0);

    float ringFade = smoothstep(1.5, 6.0, camDist);
    float ringA = ringSum * ringFade;

    slope += ringDir * 0.013 * ringFade;
    slope += vec2(-ringDir.y, ringDir.x) * 0.006 * ringFade;

    /* --- roughness / blur ---------------------------------------- */
    float filmDirt = vnoise(q * 1.7 + 4.0);
    float rough = 0.11 + camDist * 0.0035 + uRain * 0.02;
    rough += (vnoise(q * 33.0 + 9.2) - 0.5) * 0.11;
    rough = clamp(rough + (1.0 - edge) * 0.25, 0.0, 1.0);

    vec2 uv = vUv4.xy / max(vUv4.w, 1e-4);
    float offGain = (0.40 + 0.35 * graze) * (0.80 + clamp(camDist, 0.0, 45.0) * 0.012);
    vec2 off = slope * offGain;
    float gj = hash12(gl_FragCoord.xy * 1.37);
    off += (vec2(gj, hash12(gl_FragCoord.xy + 23.1)) - 0.5) * 0.0018 * (0.3 + rough);

    vec2 sdir = vAway * vec2(uAspect, 1.0);
    float sl = length(sdir);
    sdir = sl > 1e-5 ? sdir / sl : vec2(0.0, 1.0);
    vec2 pdir = vec2(-sdir.y, sdir.x);

    float R = (0.55 + 9.0 * rough * rough) * uTexel.y;
    vec2 base = uv + off;

    // puddles are near-mirrors: keep the mip bias tiny and use the same
    // 5-tap footprint so the shared RT's mip chain smooths hard edges.
    float lodBias = clamp(0.35 + rough * 2.20 + camDist * 0.003, 0.0, 3.0);
    vec3 refl = texture2D(tDiffuse, base, lodBias).rgb * 0.32;
    refl += texture2D(tDiffuse, base + sdir * R, lodBias).rgb * 0.185;
    refl += texture2D(tDiffuse, base - sdir * R, lodBias).rgb * 0.185;
    refl += texture2D(tDiffuse, base + pdir * R * 0.60, lodBias).rgb * 0.155;
    refl += texture2D(tDiffuse, base - pdir * R * 0.60, lodBias).rgb * 0.155;

    float reflLum = dot(refl, vec3(0.2126, 0.7152, 0.0722));
    refl *= 1.0 / (1.0 + max(0.0, reflLum - 0.30) * 1.05);
    reflLum = dot(refl, vec3(0.2126, 0.7152, 0.0722));
    refl *= mix(0.50, 1.22, smoothstep(0.002, 0.055, reflLum));

    float glint = smoothstep(0.55, 0.88, grain) * smoothstep(0.12, 0.5, reflLum);
    refl *= 1.0 + glint * 0.45;

    vec3 tinted = mix(refl, refl * vec3(0.97, 0.975, 0.95), 0.55) * 0.80;
    tinted += uTint * 0.045;

    // thin film cools toward the horizon
    float filmEdge = smoothstep(0.55, 1.0, fres) * smoothstep(6.0, 44.0, camDist);
    tinted = mix(tinted, tinted * vec3(0.82, 0.96, 1.14) + uTint * 0.03, filmEdge * 0.5);

    // wet rim darkening
    float rim = pow(1.0 - edge, 1.4);
    tinted *= 1.0 - 0.38 * rim;

    tinted += uTint * ringA * 0.22;
    tinted += vec3(0.90, 0.82, 0.66) * ringSharp * 0.12 * ringFade;

    // patchy coverage: silt / thin film breaks the disc into uneven pools
    float cover = mix(0.55, 1.0, smoothstep(0.30, 0.76, filmDirt));
    float alpha = edge * cover * (0.24 + 0.25 * fres);
    alpha += edge * ringA * 0.16;
    alpha = clamp(alpha, 0.0, 0.36);

    float fogAmt = 0.0;
    if (uFogMode > 0.5 && uFogMode < 1.5) {
      float fd = uFogDensity * camDist;
      fogAmt = 1.0 - exp(-fd * fd);
    } else if (uFogMode >= 1.5) {
      fogAmt = smoothstep(uFogNear, uFogFar, camDist);
    }
    alpha *= (1.0 - clamp(fogAmt, 0.0, 0.985));

    gl_FragColor = vec4(tinted, alpha);

    // NOTE: output stays linear here; the composer's OutputPass does the
    // tone map + sRGB encode once for the whole frame (no double grade).
  }
`;

/* ------------------------------------------------------------------ */
/* puddle geometry (merged, one draw call)                            */
/* ------------------------------------------------------------------ */

function buildPuddleGeometry(THREE, size) {
  const spots = [
    [3.4, -1.8, 2.5],
    [-4.6, 2.4, 1.9],
    [7.2, 4.2, 1.45],
    [-1.2, -8.6, 2.3],
    [10.2, -6.2, 1.25],
    [-8.3, -3.4, 1.7],
  ];

  const seg = 40;
  const positions = [];
  const centers = [];
  const radii = [];
  const indices = [];
  let base = 0;

  for (const [cx, cz, radius] of spots) {
    // clamp inside the lot
    const lim = size * 0.42;
    const x = Math.max(-lim, Math.min(lim, cx));
    const z = Math.max(-lim, Math.min(lim, cz));
    const r = Math.min(radius, size * 0.12);
    const ly = -z; // reflector local Y maps to world -Z after rotation

    // center vertex
    positions.push(x, ly, 0.004);
    centers.push(x, ly);
    radii.push(r);

    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      positions.push(x + Math.cos(a) * r, ly + Math.sin(a) * r, 0.004);
      centers.push(x, ly);
      radii.push(r);
    }

    for (let i = 0; i < seg; i++) {
      const c = base;
      const p0 = base + 1 + i;
      const p1 = base + 1 + i + 1;
      indices.push(c, p0, p1);
    }
    base += seg + 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aCenter', new THREE.Float32BufferAttribute(centers, 2));
  geo.setAttribute('aRadius', new THREE.Float32BufferAttribute(radii, 1));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/* ------------------------------------------------------------------ */
/* main factory                                                       */
/* ------------------------------------------------------------------ */

export function createWetGround({
  THREE,
  scene,
  size = 40,
  maskTexture = null,
  puddles = true,
  base = true,
  reflectionResolution = 1536,
  reflectionMsaa = 0,
} = {}) {
  if (!THREE) throw new Error('createWetGround: THREE is required');
  if (!scene) throw new Error('createWetGround: scene is required');

  const group = new THREE.Group();
  group.name = 'WetGround';

  /* ---------------- base asphalt ---------------- */
  let baseMesh = null;
  if (base) {
    const asphalt = makeAsphaltTexture(THREE);
    const repeat = Math.max(1, Math.round(size / 7));
    asphalt.repeat.set(repeat, repeat);

    const baseMat = new THREE.MeshStandardMaterial({
      map: asphalt,
      bumpMap: asphalt,
      bumpScale: 0.02,
      color: 0x33373d,
      roughness: 0.40,
      metalness: 0.12,
    });

    baseMesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), baseMat);
    baseMesh.rotation.x = -Math.PI / 2;
    baseMesh.position.y = 0;
    baseMesh.name = 'WetGroundBase';
    group.add(baseMesh);
  }

  /* ---------------- shared uniforms ---------------- */
  const fog = scene.fog;
  const fogMode = fog ? (fog.isFogExp2 ? 1 : 2) : 0;

  const shared = {
    uTime: { value: 0 },
    uRipples: {
      value: Array.from({ length: RIPPLE_COUNT }, () => new THREE.Vector4(0, 0, 9, 1)),
    },
    uTint: { value: new THREE.Color(0x5b8fc4) },
    uRain: { value: 1 },
    uFogMode: { value: fogMode },
    uFogDensity: { value: fog && fog.isFogExp2 ? fog.density : 0 },
    uFogNear: { value: fog && fog.isFog ? fog.near : 1 },
    uFogFar: { value: fog && fog.isFog ? fog.far : 1000 },
    uSlopeGain: { value: 1 },
    uHalfSize: { value: size * 0.5 },
    uTexel: { value: new THREE.Vector2(1 / reflectionResolution, 1 / reflectionResolution) },
    uAspect: { value: (typeof window !== 'undefined' && window.innerHeight)
      ? window.innerWidth / window.innerHeight : 1.6 },
  };

  /* ---------------- wet mask ---------------- */
  const mask = maskTexture || makeWetMaskTexture(THREE);
  mask.wrapS = mask.wrapT = THREE.ClampToEdgeWrapping;

  /* ---------------- reflector overlay ---------------- */
  const shader = {
    name: 'WetHarborGround',
    uniforms: {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      uWetMask: { value: mask },
      uMaskScale: { value: 1 / size },
      uTime: shared.uTime,
      uRipples: shared.uRipples,
      uTint: shared.uTint,
      uRain: shared.uRain,
      uFogMode: shared.uFogMode,
      uFogDensity: shared.uFogDensity,
      uFogNear: shared.uFogNear,
      uFogFar: shared.uFogFar,
      uTexel: shared.uTexel,
      uAspect: shared.uAspect,
      uSlopeGain: shared.uSlopeGain,
      uHalfSize: shared.uHalfSize,
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
  };

  const reflector = new Reflector(new THREE.PlaneGeometry(size, size), {
    clipBias: 0.0025,
    textureWidth: reflectionResolution,
    textureHeight: reflectionResolution,
    color: 0xa89a86,
    multisample: reflectionMsaa,
    shader,
  });

  reflector.rotation.x = -Math.PI / 2;
  reflector.position.y = 0.006; // sit a few mm over the base to avoid z-fighting
  reflector.name = 'WetGroundReflection';
  reflector.renderOrder = 1;

  // The blur kernel samples the reflection RT's mip chain (see FRAG). Enable
  // mipmaps so each tap covers a wide, smooth footprint instead of a single
  // texel: this removes the discrete 9-tap zig-zag on smooth wet ground.
  {
    const rt = reflector.getRenderTarget();
    rt.texture.generateMipmaps = true;
    rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
    rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.anisotropy = 4;
    rt.texture.needsUpdate = true;
  }

  const mat = reflector.material;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.blending = THREE.NormalBlending;

  // Reflector clones the uniforms; re-point them at the shared objects so the
  // puddle material and update() can keep them in sync cheaply.
  const u = mat.uniforms;
  u.uTime = shared.uTime;
  u.uRipples = shared.uRipples;
  u.uTint = shared.uTint;
  u.uRain = shared.uRain;
  u.uFogMode = shared.uFogMode;
  u.uFogDensity = shared.uFogDensity;
  u.uFogNear = shared.uFogNear;
  u.uFogFar = shared.uFogFar;
  u.uTexel = shared.uTexel;
  u.uAspect = shared.uAspect;
  u.uSlopeGain = shared.uSlopeGain;
  u.uHalfSize = shared.uHalfSize;
  u.uMaskScale.value = 1 / size;
  u.uWetMask.value = mask;

  group.add(reflector);

  // Objects the host does not want to see mirrored (volumetric cones, rain,
  // big glow sprites) can be excluded from the extra pass.
  const hiddenInReflection = [];
  function excludeFromReflection(...objects) {
    for (const o of objects) {
      if (o && !hiddenInReflection.includes(o)) hiddenInReflection.push(o);
    }
  }

  const originalOnBeforeRender = reflector.onBeforeRender;
  reflector.onBeforeRender = function (renderer, sceneArg, cameraArg) {
    const vis = hiddenInReflection.map((o) => o.visible);
    for (let i = 0; i < hiddenInReflection.length; i++) hiddenInReflection[i].visible = false;
    originalOnBeforeRender.call(this, renderer, sceneArg, cameraArg);
    for (let i = 0; i < hiddenInReflection.length; i++) hiddenInReflection[i].visible = vis[i];
  };

  /* ---------------- puddles (share reflector target) ---------------- */
  let puddleMesh = null;
  if (puddles) {
    const pgeo = buildPuddleGeometry(THREE, size);
    const pmat = new THREE.ShaderMaterial({
      name: 'WetHarborPuddles',
      uniforms: {
        // required by the Reflector-adjacent code path
        color: { value: new THREE.Color(0xffffff) },
        tDiffuse: u.tDiffuse,
        textureMatrix: u.textureMatrix,
        uTime: shared.uTime,
        uRipples: shared.uRipples,
        uTint: shared.uTint,
        uRain: shared.uRain,
        uFogMode: shared.uFogMode,
        uFogDensity: shared.uFogDensity,
        uFogNear: shared.uFogNear,
        uFogFar: shared.uFogFar,
        uTexel: shared.uTexel,
        uAspect: shared.uAspect,
      },
      vertexShader: PUDDLE_VERT,
      fragmentShader: PUDDLE_FRAG,
      transparent: true,
      depthWrite: false,
    });
    puddleMesh = new THREE.Mesh(pgeo, pmat);
    puddleMesh.name = 'WetGroundPuddles';
    puddleMesh.renderOrder = 2;
    // Child of the reflector: skipped automatically while the reflector
    // renders its own pass (no feedback loop, no second render target).
    reflector.add(puddleMesh);
  }

  /* ---------------- rain rings ---------------- */
  const rand = mulberry32(0xa53f9);
  const limit = size * 0.34;
  const ripples = [];

  function spawn(initial) {
    return {
      x: (rand() * 2 - 1) * limit,
      z: (rand() * 2 - 1) * limit,
      life: 0.75 + rand() * 0.85,
      age: initial ? rand() * 0.9 : 0,
    };
  }

  for (let i = 0; i < RIPPLE_COUNT; i++) ripples.push(spawn(true));

  const tmp = new THREE.Vector4();

  function syncRipples() {
    const arr = shared.uRipples.value;
    for (let i = 0; i < RIPPLE_COUNT; i++) {
      const r = ripples[i];
      tmp.set(r.x, r.z, r.age, r.life);
      arr[i].copy(tmp);
    }
  }
  syncRipples();

  /* ---------------- api ---------------- */
  let lastTime = null;

  function update(t) {
    const now = typeof t === 'number' ? t : performance.now() / 1000;
    let dt = lastTime === null ? 1 / 60 : now - lastTime;
    if (!(dt > 0)) dt = 0;
    dt = Math.min(dt, 0.05);
    lastTime = now;

    shared.uTime.value = now;

    if (typeof window !== 'undefined' && window.innerHeight) {
      const aspect = window.innerWidth / window.innerHeight;
      if (Math.abs(shared.uAspect.value - aspect) > 1e-3) shared.uAspect.value = aspect;
    }

    for (let i = 0; i < RIPPLE_COUNT; i++) {
      const r = ripples[i];
      r.age += dt;
      if (r.age >= r.life) {
        const nr = spawn(false);
        r.x = nr.x;
        r.z = nr.z;
        r.life = nr.life;
        r.age = 0;
      }
    }
    syncRipples();

    const f = scene.fog;
    if (f) {
      if (f.isFogExp2) {
        shared.uFogMode.value = 1;
        shared.uFogDensity.value = f.density;
      } else if (f.isFog) {
        shared.uFogMode.value = 2;
        shared.uFogNear.value = f.near;
        shared.uFogFar.value = f.far;
      }
    }

    // keep the puddle material in sync even if a host swaps the target
    if (puddleMesh) {
      puddleMesh.material.uniforms.tDiffuse = mat.uniforms.tDiffuse;
      puddleMesh.material.uniforms.textureMatrix = mat.uniforms.textureMatrix;
    }
  }

  function setReflectionEnabled(on) {
    reflector.visible = !!on;
    if (puddleMesh) puddleMesh.visible = !!on;
  }

  return {
    mesh: group,
    reflector,
    base: baseMesh,
    puddles: puddleMesh,
    ripples,
    update,
    setReflectionEnabled,
    excludeFromReflection,
    size,
    rippleCount: RIPPLE_COUNT,
  };
}

export default createWetGround;
