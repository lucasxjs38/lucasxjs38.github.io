/**
 * water.js — original wet-ground / harbor-water overlay for Three.js r160.
 *
 * A dark base asphalt plane + one Reflector overlay with a custom shader:
 *   - macro wet mask (procedural canvas texture or supplied maskTexture)
 *   - Fresnel-driven alpha (max 0.55, so it reads wet rather than mirror)
 *   - two independent scrolling ripple layers distorting the reflection UVs
 *   - 22 animated rain-impact rings evaluated in-shader (no extra pass)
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

  void main() {
    vUv4 = textureMatrix * vec4(position, 1.0);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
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

  varying vec4 vUv4;
  varying vec3 vWorldPos;

  void main() {
    vec2 q = vWorldPos.xz;

    /* --- macro wet mask ------------------------------------------ */
    vec2 maskUv = q * uMaskScale + 0.5;
    float macro = texture2D(uWetMask, maskUv).r;
    float wet = smoothstep(0.22, 0.65, macro);
    wet = clamp(wet, 0.0, 1.0);
    // a little permanent sheen even on dry-looking asphalt
    wet = mix(0.17, 1.0, wet);

    /* --- Fresnel -------------------------------------------------- */
    vec3 V = normalize(cameraPosition - vWorldPos);
    float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 2.7);
    float graze = mix(0.26, 1.0, fres);

    /* --- two-layer ripple jitter ---------------------------------- */
    float w1 = sin(dot(q, vec2(1.35, 0.42)) + uTime * 1.05)
             + 0.55 * sin(dot(q, vec2(-0.62, 2.05)) - uTime * 0.72);
    float w2 = sin(dot(q, vec2(0.55, -1.9)) + uTime * 1.65 + 1.7)
             + 0.5 * sin(dot(q, vec2(2.4, 0.9)) + uTime * 1.22);
    vec2 jitter = vec2(w1, w2) * 0.00115;
    jitter += vec2(w2, -w1) * 0.0006;
    jitter *= (0.4 + 0.6 * wet) * (0.6 + 0.7 * uRain);

    /* --- rain impact rings (single pass, in-shader) --------------- */
    float ringSum = 0.0;
    vec2 ringDir = vec2(0.0);

    for (int i = 0; i < RIPPLE_COUNT; i++) {
      vec4 rp = uRipples[i];
      float age = rp.z;
      float life = rp.w;
      if (age >= life) continue;

      vec2 diff = q - rp.xy;
      float dlen = sqrt(max(dot(diff, diff), 1e-6));
      float radius = age * 0.50 + 0.02;
      float width = 0.030 + age * 0.055;
      float band = 1.0 - smoothstep(0.0, width, abs(dlen - radius));
      float fade = 1.0 - age / life;
      float ring = band * fade * fade;

      ringSum += ring;
      ringDir += diff / max(dlen, 1e-4) * ring;
    }
    ringSum = clamp(ringSum, 0.0, 1.0);

    float camDist = distance(cameraPosition, vWorldPos);
    // do not let a ring right at the player's feet become a giant decal
    float ringFade = smoothstep(1.5, 6.0, camDist);
    float ringA = ringSum * ringFade;

    jitter += ringDir * 0.0055 * (0.35 + 0.65 * wet) * ringFade;
    jitter += vec2(-ringDir.y, ringDir.x) * 0.0025 * wet * ringFade;

    /* --- reflection lookup ---------------------------------------- */
    vec2 uv = vUv4.xy / max(vUv4.w, 1e-4);
    vec3 refl = texture2D(tDiffuse, uv + jitter * 1.9).rgb;

    // keep the dark asphalt dark: dim reflections of the flat night sky,
    // keep the bright things (lamps, lit container faces, moon) punchy
    // compress the sun's mirror image so the wet ground keeps texture
    refl = refl / (1.0 + refl * 0.45);
    float reflLum = dot(refl, vec3(0.2126, 0.7152, 0.0722));
    refl *= mix(0.52, 1.20, smoothstep(0.002, 0.055, reflLum));

    // cool harbor tint + ring highlight
    vec3 tinted = mix(refl, refl * vec3(1.00, 0.985, 0.95), 0.55);
    tinted += uTint * 0.075 * wet;
    tinted += uTint * ringA * 0.30 * wet;
    tinted += vec3(0.95, 0.86, 0.70) * ringA * 0.20 * wet;

    /* --- alpha, hard-capped so it never becomes a mirror ---------- */
    float alpha = wet * graze * 0.40;
    alpha += ringA * (0.35 + 0.65 * wet) * 0.33;
    alpha = max(alpha, 0.03 * graze);
    alpha = clamp(alpha, 0.0, 0.42);

    /* --- fade with scene fog so the overlay dies at the horizon --- */
    float dist = camDist;
    float fog = 0.0;
    if (uFogMode > 0.5 && uFogMode < 1.5) {
      float fd = uFogDensity * dist;
      fog = 1.0 - exp(-fd * fd);
    } else if (uFogMode >= 1.5) {
      fog = smoothstep(uFogNear, uFogFar, dist);
    }
    alpha *= (1.0 - clamp(fog, 0.0, 0.985));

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

  void main() {
    vUv4 = textureMatrix * vec4(position, 1.0);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vLocal = position.xy;
    vCenter = aCenter;
    vRadius = aRadius;
    gl_Position = projectionMatrix * viewMatrix * wp;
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

  varying vec4 vUv4;
  varying vec3 vWorldPos;
  varying vec2 vLocal;
  varying vec2 vCenter;
  varying float vRadius;

  void main() {
    vec2 q = vWorldPos.xz;

    /* puddle footprint: soft irregular edge */
    vec2 lp = vLocal - vCenter;
    float rr = length(lp) / max(vRadius, 1e-3);
    float wob = 0.06 * sin(atan(lp.y, lp.x) * 5.0 + vRadius * 9.0);
    float edge = 1.0 - smoothstep(0.74, 1.0, rr + wob);
    if (edge <= 0.001) discard;

    vec3 V = normalize(cameraPosition - vWorldPos);
    float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 2.4);
    float graze = mix(0.3, 1.0, fres);

    float w1 = sin(dot(q, vec2(1.9, 0.5)) + uTime * 1.2)
             + 0.5 * sin(dot(q, vec2(-0.8, 2.4)) - uTime * 0.8);
    float w2 = sin(dot(q, vec2(0.7, -2.2)) + uTime * 1.8 + 2.1)
             + 0.5 * sin(dot(q, vec2(2.7, 1.1)) + uTime * 1.35);
    vec2 jitter = vec2(w1, w2) * 0.0012 + vec2(w2, -w1) * 0.0007;
    jitter *= 0.6 + 0.6 * uRain;

    float ringSum = 0.0;
    vec2 ringDir = vec2(0.0);
    for (int i = 0; i < RIPPLE_COUNT; i++) {
      vec4 rp = uRipples[i];
      float age = rp.z;
      float life = rp.w;
      if (age >= life) continue;
      vec2 diff = q - rp.xy;
      float dlen = sqrt(max(dot(diff, diff), 1e-6));
      float radius = age * 0.50 + 0.02;
      float width = 0.030 + age * 0.055;
      float band = 1.0 - smoothstep(0.0, width, abs(dlen - radius));
      float fade = 1.0 - age / life;
      float ring = band * fade * fade;
      ringSum += ring;
      ringDir += diff / max(dlen, 1e-4) * ring;
    }
    ringSum = clamp(ringSum, 0.0, 1.0);

    float camDist = distance(cameraPosition, vWorldPos);
    float ringFade = smoothstep(1.5, 6.0, camDist);
    float ringA = ringSum * ringFade;

    jitter += ringDir * 0.006 * ringFade;
    jitter += vec2(-ringDir.y, ringDir.x) * 0.003 * ringFade;

    vec2 uv = vUv4.xy / max(vUv4.w, 1e-4);
    vec3 refl = texture2D(tDiffuse, uv + jitter * 1.9).rgb;
    // compress the sun's mirror image so the wet ground keeps texture
    refl = refl / (1.0 + refl * 0.45);
    float reflLum = dot(refl, vec3(0.2126, 0.7152, 0.0722));
    refl *= mix(0.52, 1.20, smoothstep(0.002, 0.055, reflLum));
    vec3 tinted = mix(refl, refl * vec3(1.00, 0.985, 0.95), 0.55);
    tinted += uTint * 0.04 + uTint * ringA * 0.28;
    tinted += vec3(0.90, 0.82, 0.66) * ringA * 0.10;

    float alpha = edge * (0.20 + 0.25 * fres);
    alpha += edge * ringA * 0.18;
    alpha = clamp(alpha, 0.0, 0.42);

    float dist = distance(cameraPosition, vWorldPos);
    float fog = 0.0;
    if (uFogMode > 0.5 && uFogMode < 1.5) {
      float fd = uFogDensity * dist;
      fog = 1.0 - exp(-fd * fd);
    } else if (uFogMode >= 1.5) {
      fog = smoothstep(uFogNear, uFogFar, dist);
    }
    alpha *= (1.0 - clamp(fog, 0.0, 0.985));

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
  reflectionResolution = 1024,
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
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
  };

  const reflector = new Reflector(new THREE.PlaneGeometry(size, size), {
    clipBias: 0.0025,
    textureWidth: reflectionResolution,
    textureHeight: reflectionResolution,
    color: 0xa89a86,
    multisample: 0,
    shader,
  });

  reflector.rotation.x = -Math.PI / 2;
  reflector.position.y = 0.006; // sit a few mm over the base to avoid z-fighting
  reflector.name = 'WetGroundReflection';
  reflector.renderOrder = 1;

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
