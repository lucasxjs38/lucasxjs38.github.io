/**
 * HARBOR AIR · golden-hour atmosphere kit (procedural, no external assets)
 *
 * Exports:
 *   createAtmosphere({ THREE, scene, camera, sunDir }) -> { update(t, dt), setOccluders(list), group }
 *   createFlareUniforms(THREE)                        -> shared uniforms for the grade pass
 *   FLARE_GLSL                                        -> fragment chunk that consumes those uniforms
 *
 * What it adds
 *   - skydome shader: gradient depth, warm horizon fade, sun disk + Mie scatter, drifting cloud bands
 *   - 3 layered additive sun halos (depth-tested, so the gantry cuts them)
 *   - volumetric shafts through the crane: 1 draw call of axis-billboarded quads
 *   - slow dust motes: 1 draw call of Points, wrapped around the camera
 *   - layered skyline silhouettes (two rings + far cranes/ship)
 *   - horizon haze curtain (fake height fog)
 *   - lens flare ghosts + anamorphic streak uniforms, driven by a sun occlusion raycast
 */

const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position.z = gl_Position.w; // pin to far plane
  }
`;

const SKY_FRAG = /* glsl */`
  precision highp float;
  varying vec3 vDir;

  uniform vec3  uSunDir;
  uniform vec3  uZenith;
  uniform vec3  uMid;
  uniform vec3  uHorizon;
  uniform vec3  uHorizonGlow;
  uniform vec3  uGround;
  uniform float uTime;
  uniform float uDisk;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.55;
    for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = p * 2.07 + 11.3; a *= 0.5; }
    return v;
  }

  void main() {
    vec3 dir = normalize(vDir);
    float h = clamp(dir.y, -1.0, 1.0);
    float up = max(h, 0.0);

    // --- vertical gradient: warm at the horizon, cool and deep overhead
    vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.26, up));
    sky = mix(sky, uZenith, smoothstep(0.13, 0.70, up));
    sky = mix(sky, uGround, smoothstep(0.015, -0.10, h));

    float sd = max(dot(dir, uSunDir), 0.0);

    // --- horizon band strongest on the sun side (azimuth falloff)
    vec2 dh = normalize(vec3(dir.x, 0.0, dir.z) + 1e-5).xz;
    vec2 sh = normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + 1e-5).xz;
    float az = pow(max(dot(dh, sh), 0.0), 2.2);
    float band = exp(-up * 15.0) * (0.35 + 0.9 * az);
    sky += uHorizonGlow * band * 0.12;

    // --- Mie halo around the sun
    float mie = pow(sd, 4.0) * 0.46 + pow(sd, 26.0) * 0.85 + pow(sd, 220.0) * 0.9;
    sky += uHorizonGlow * mie * 0.30;

    // --- soft cloud streaks projected on a plane (warm-lit near the sun)
    vec2 cuv = dir.xz / (up + 0.30);
    float cl = fbm(cuv * vec2(0.75, 1.85) + vec2(uTime * 0.0035, 0.0));
    cl = smoothstep(0.58, 0.92, cl) * smoothstep(0.02, 0.16, up) * smoothstep(0.95, 0.55, up);
    float cl2 = fbm(cuv * vec2(1.65, 4.1) + vec2(uTime * 0.006, 4.2));
    cl2 = smoothstep(0.64, 0.98, cl2) * smoothstep(0.06, 0.26, up) * smoothstep(0.98, 0.62, up);
    float cloudA = clamp(cl * 0.7 + cl2 * 0.35, 0.0, 1.0);
    vec3 cloudLit = mix(vec3(0.70, 0.68, 0.66), vec3(1.24, 1.08, 0.90), pow(sd, 2.6) * 0.8 + 0.12);
    sky = mix(sky, cloudLit, cloudA * 0.24);

    // --- sun disk + hot core
    float disk = smoothstep(0.99962, 0.99986, sd);
    float core = smoothstep(0.99985, 0.99996, sd);
    vec3 sunCol = vec3(1.0, 0.90, 0.75);
    sky += sunCol * disk * 6.0 * uDisk;
    sky += vec3(1.0, 0.95, 0.85) * core * 8.0 * uDisk;

    // 整体轻微去饱和，避免橙粉天空压过战术灰绿基调
    sky = mix(vec3(dot(sky, vec3(0.2126, 0.7152, 0.0722))), sky, 0.84);
    gl_FragColor = vec4(sky, 1.0);
  }
`;

const SHAFT_VERT = /* glsl */`
  attribute vec3 aCenter;
  attribute vec2 aCorner;  // -1..1 quad corner
  attribute vec2 aSize;    // width, length
  attribute float aSeed;

  uniform vec3  uAxis;     // shaft direction (from sun downward)
  uniform float uTime;

  varying vec2  vUv;
  varying float vSeed;
  varying float vFade;
  varying vec3  vWorld;

  void main() {
    vec3 toCam = normalize(cameraPosition - aCenter);
    vec3 right = normalize(cross(uAxis, toCam) + 1e-5);
    vec3 p = aCenter + right * (aCorner.x * aSize.x * 0.5) + uAxis * (aCorner.y * aSize.y * 0.5);

    vFade = 1.0;
    vUv = aCorner * 0.5 + 0.5;
    vSeed = aSeed;
    vWorld = p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const SHAFT_FRAG = /* glsl */`
  precision highp float;
  uniform vec3  uSunDir;
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3  uColor;
  uniform float uSunVis;

  varying vec2  vUv;
  varying float vSeed;
  varying float vFade;
  varying vec3  vWorld;

  void main() {
    // soft lens across the width, long soft tails
    float x = vUv.x;
    float y = vUv.y;
    float across = smoothstep(0.0, 0.42, x) * smoothstep(1.0, 0.58, x);
    across = pow(across, 2.3);
    float along = smoothstep(0.0, 0.30, y) * smoothstep(1.0, 0.62, y);
    float a = across * along;

    // flicker + slow drift
    a *= 0.65 + 0.35 * sin(uTime * 0.55 + vSeed * 6.2831);
    a *= 0.8 + 0.2 * sin(uTime * 0.21 + vSeed * 12.0);

    // fade when staring into the sun: there the screen-space rays carry the look
    float frontal = clamp(dot(normalize(cameraPosition - vWorld), uSunDir), 0.0, 1.0);
    float sideGain = mix(0.05, 1.0, 1.0 - pow(frontal, 0.95));
    float distFade = smoothstep(9.0, 42.0, distance(vWorld, cameraPosition));

    gl_FragColor = vec4(uColor * a * uOpacity * sideGain * distFade * (0.35 + 0.65 * uSunVis), 1.0);
  }
`;

const HAZE_VERT = /* glsl */`
  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying vec2 vUv2;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vUv2 = uv;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const HAZE_FRAG = /* glsl */`
  precision highp float;
  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying vec2  vUv2;
  uniform vec3  uColor;
  uniform vec3  uSunDir;
  uniform float uStrength;
  void main() {
    float h = vWorld.y;
    float band = exp(-max(h, 0.0) * 0.085) * smoothstep(0.0, 0.20, vUv2.y) * smoothstep(1.0, 0.55, vUv2.y);
    vec3 vdir = normalize(vWorld - cameraPosition);
    float az = pow(max(dot(normalize(vec3(vdir.x, 0.0, vdir.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0), 3.0);
    float a = band * (0.24 + 0.95 * az) * uStrength;
    gl_FragColor = vec4(uColor * a, 1.0);
  }
`;

export function createFlareUniforms(THREE) {
  return {
    uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
    uSunVis: { value: 0 },
    uAspect: { value: 1 },
    uFlareStrength: { value: 1 },
    uStreak: { value: 1 },
  };
}

export const FLARE_GLSL = /* glsl */`
  uniform vec2  uSunScreen;
  uniform float uSunVis;
  uniform float uAspect;
  uniform float uFlareStrength;
  uniform float uStreak;

  vec3 flareLayer(vec2 uv) {
    if (uSunVis <= 0.002) return vec3(0.0);
    vec2 p = (uv - uSunScreen) * vec2(uAspect, 1.0);
    vec3 acc = vec3(0.0);

    // wide warm veil
    float r = length(p);
    acc += vec3(1.0, 0.82, 0.58) * 0.075 * exp(-r * 4.2);

    // ghosts along the sun->center axis
    vec2 axis = vec2(0.5, 0.5) - uSunScreen;
    float ks[5];
    ks[0] = 0.55; ks[1] = 0.98; ks[2] = 1.42; ks[3] = 1.95; ks[4] = 2.55;
    vec3 tint[5];
    tint[0] = vec3(1.00, 0.80, 0.50);
    tint[1] = vec3(1.00, 0.62, 0.42);
    tint[2] = vec3(0.88, 0.78, 0.72);
    tint[3] = vec3(0.72, 0.68, 0.92);
    tint[4] = vec3(0.95, 0.55, 0.40);
    float rad[5];
    rad[0] = 0.030; rad[1] = 0.055; rad[2] = 0.022; rad[3] = 0.075; rad[4] = 0.040;
    float amt[5];
    amt[0] = 0.16; amt[1] = 0.10; amt[2] = 0.15; amt[3] = 0.055; amt[4] = 0.07;

    for (int i = 0; i < 5; i++) {
      vec2 gp = (uSunScreen + axis * ks[i]);
      vec2 q = (uv - gp) * vec2(uAspect, 1.0);
      float d = length(q) / rad[i];
      float disc = smoothstep(1.0, 0.15, d);
      float ring = smoothstep(0.0, 0.25, d - 0.55) * smoothstep(1.0, 0.75, d);
      acc += tint[i] * (disc * 0.85 + ring * 0.55) * amt[i];
    }

    // anamorphic streak: thin horizontal band through the sun
    float sx = exp(-abs(p.x) * 1.15);
    float sy = exp(-abs(p.y) * 34.0);
    float core = exp(-abs(p.y) * 7.0) * exp(-abs(p.x) * 3.4);
    acc += vec3(0.95, 0.78, 0.62) * (sx * sy * 0.55 + core * 0.35) * uStreak;

    return acc * uSunVis * uFlareStrength;
  }
`;

function makeDotTexture(THREE) {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0.0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,245,225,.75)');
  grd.addColorStop(1.0, 'rgba(255,236,200,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeGlowTexture(THREE) {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0.0, 'rgba(255,250,236,1)');
  grd.addColorStop(0.16, 'rgba(255,232,190,.70)');
  grd.addColorStop(0.42, 'rgba(255,196,132,.26)');
  grd.addColorStop(0.72, 'rgba(240,150,90,.07)');
  grd.addColorStop(1.0, 'rgba(230,130,70,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createAtmosphere({ THREE, scene, camera, renderer, sunDir, flare, dustCount = 520 }) {
  const sun = sunDir.clone().normalize();
  const group = new THREE.Group();
  group.name = 'atmosphere';
  scene.add(group);

  /* ---------------- sky dome ---------------- */
  const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
  const skyUniforms = {
    uSunDir: { value: sun.clone() },
    uZenith: { value: lin(0x56697c) },
    uMid: { value: lin(0x94a0a9) },
    uHorizon: { value: lin(0xc3c0b7) },
    uHorizonGlow: { value: lin(0xe9c8ac) },
    uGround: { value: lin(0x4f463b) },
    uTime: { value: 0 },
    uDisk: { value: 0.40 },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(60, 48, 32),
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    })
  );
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  sky.userData.noOcclude = true;
  group.add(sky);

  /* ---------------- environment from the sky itself ---------------- */
  let envTex = null;
  {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 24), sky.material);
      envSky.frustumCulled = false;
      envScene.add(envSky);
      // a dark warm floor so reflections are not lit from below
      const floorMat = new THREE.MeshBasicMaterial({ color: 0x2a2119, side: THREE.DoubleSide });
      const floorM = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), floorMat);
      floorM.rotation.x = -Math.PI / 2;
      floorM.position.y = -12;
      envScene.add(floorM);
      envTex = pmrem.fromScene(envScene, 0.02, 1, 120).texture;
      scene.environment = envTex;
      pmrem.dispose();
      envSky.geometry.dispose();
      floorM.geometry.dispose();
    } catch (e) {
      console.warn('atmosphere: env map failed', e);
    }
  }

  /* ---------------- layered sun halos (depth-tested) ---------------- */
  const glowTex = makeGlowTexture(THREE);
  const haloGroup = new THREE.Group();
  group.add(haloGroup);
  const haloSpecs = [
    { d: 300, s: 330, o: 0.042, c: 0xffc9a2 },
    { d: 300, s: 170, o: 0.058, c: 0xffdcbe },
    { d: 300, s: 70, o: 0.13, c: 0xfff2de },
  ];
  const halos = haloSpecs.map((sp) => {
    const m = new THREE.SpriteMaterial({
      map: glowTex, transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending, opacity: sp.o, color: sp.c, fog: false,
    });
    const spr = new THREE.Sprite(m);
    spr.scale.set(sp.s, sp.s, 1);
    spr.position.copy(sun).multiplyScalar(sp.d);
    spr.userData.noOcclude = true;
    spr.userData.baseOpacity = sp.o;
    haloGroup.add(spr);
    return spr;
  });

  /* ---------------- volumetric shafts (1 draw call) ---------------- */
  const SHAFT_COUNT = 18;
  const centers = [];
  const corners = [];
  const sizes = [];
  const seeds = [];
  const indices = [];
  // cluster around the gantry crane footprint (legs at x = +-9, z = -13/-21 world)
  for (let i = 0; i < SHAFT_COUNT; i++) {
    const cx = -20 + Math.random() * 26;
    const cz = -46 + Math.random() * 20;
    const cy = 9 + Math.random() * 8;
    const w = 0.75 + Math.random() * 1.5;
    const len = 24 + Math.random() * 16;
    for (let k = 0; k < 4; k++) {
      // aCenter is a per-VERTEX attribute (4 verts per quad). Pushing it once
      // per shaft left the buffer 4x too small: WebGL rejected the draw with
      // "vertex buffer not big enough" and the shafts silently vanished.
      centers.push(cx, cy, cz);
      corners.push(k === 0 || k === 3 ? -1 : 1, k < 2 ? -1 : 1);
      sizes.push(w, len);
      seeds.push(i / SHAFT_COUNT);
    }
    const b = i * 4;
    indices.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const shaftGeo = new THREE.BufferGeometry();
  shaftGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(SHAFT_COUNT * 4 * 3), 3));
  shaftGeo.setAttribute('aCenter', new THREE.Float32BufferAttribute(centers, 3));
  shaftGeo.setAttribute('aCorner', new THREE.Float32BufferAttribute(corners, 2));
  shaftGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 2));
  shaftGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  shaftGeo.setIndex(indices);
  // positions are computed in the vertex shader; keep a valid bounding sphere
  shaftGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 12, -12), 60);

  const shaftUniforms = {
    uAxis: { value: sun.clone().negate() },
    uSunDir: { value: sun.clone() },
    uTime: { value: 0 },
    uOpacity: { value: 0.11 },
    uColor: { value: new THREE.Color(0xffdcb8) },
    uSunVis: { value: 0 },
  };
  const shafts = new THREE.Mesh(shaftGeo, new THREE.ShaderMaterial({
    uniforms: shaftUniforms,
    vertexShader: SHAFT_VERT,
    fragmentShader: SHAFT_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  }));
  shafts.frustumCulled = false;
  shafts.renderOrder = 5;
  shafts.userData.noOcclude = true;
  group.add(shafts);

  /* ---------------- dust motes (1 draw call) ---------------- */
  const DUST_COUNT = dustCount;
  const dustPos = new Float32Array(DUST_COUNT * 3);
  const dustSeed = new Float32Array(DUST_COUNT);
  const R = 26, HY = 15;
  for (let i = 0; i < DUST_COUNT; i++) {
    dustPos[i * 3 + 0] = (Math.random() * 2 - 1) * R;
    dustPos[i * 3 + 1] = Math.random() * HY;
    dustPos[i * 3 + 2] = (Math.random() * 2 - 1) * R;
    dustSeed[i] = Math.random() * 6.2831;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    size: 0.030,
    map: makeDotTexture(THREE),
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
    color: 0xffe2b8,
    fog: true,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  dust.userData.noOcclude = true;
  group.add(dust);

  /* ---------------- skyline silhouettes ---------------- */
  const skyMatFar = new THREE.MeshBasicMaterial({ color: 0x60534a, fog: false });
  const skyMatMid = new THREE.MeshBasicMaterial({ color: 0x352e28, fog: false });
  const cityGeo = new THREE.BoxGeometry(1, 1, 1);
  const cityGroup = new THREE.Group();
  group.add(cityGroup);

  function addCityRing(count, radius, hMin, hMax, wMin, wMax, mat) {
    const inst = new THREE.InstancedMesh(cityGeo, mat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const a = -Math.PI * 0.15 + (i / count) * Math.PI * 1.45 + Math.random() * 0.03;
      const r = radius * (0.92 + Math.random() * 0.16);
      const h = hMin + Math.random() * (hMax - hMin);
      const w = wMin + Math.random() * (wMax - wMin);
      p.set(Math.cos(a) * r, h * 0.5 - 1.0, Math.sin(a) * r);
      s.set(w, h, w * (0.5 + Math.random()));
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 3.14);
      m.compose(p, q, s);
      inst.setMatrixAt(i, m);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.userData.noOcclude = true;
    cityGroup.add(inst);
    return inst;
  }
  // two layers so distance reads as stacked planes
  addCityRing(54, 158, 3, 11, 3, 10, skyMatFar);
  addCityRing(30, 108, 2.5, 8, 3, 8, skyMatMid);

  // far cranes on the horizon (thin silhouettes)
  const craneSil = new THREE.Group();
  cityGroup.add(craneSil);
  for (let i = 0; i < 5; i++) {
    const a = -0.55 + i * 0.31;
    const r = 128 + Math.random() * 12;
    const g = new THREE.Group();
    const legGeo = new THREE.BoxGeometry(0.9, 26, 0.9);
    const mM = new THREE.MeshBasicMaterial({ color: 0x4b4036, fog: false });
    for (const dx of [-5, 5]) {
      const leg = new THREE.Mesh(legGeo, mM);
      leg.position.set(dx, 13, 0);
      g.add(leg);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(16, 1.4, 1.6), mM);
    beam.position.set(0, 25, 0);
    g.add(beam);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 34), mM);
    boom.position.set(0, 26.4, -9);
    boom.rotation.x = -0.12;
    g.add(boom);
    g.position.set(Math.cos(a) * r, -1, Math.sin(a) * r);
    g.rotation.y = -a + Math.PI / 2;
    g.userData.noOcclude = true;
    craneSil.add(g);
  }

  /* ---------------- horizon haze curtain (fake height fog) ---------------- */
  const hazeGeo = new THREE.CylinderGeometry(105, 118, 46, 48, 1, true);
  const hazeMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xf6c894) },
      uSunDir: { value: sun.clone() },
      uStrength: { value: 0.42 },
    },
    vertexShader: HAZE_VERT,
    fragmentShader: HAZE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const haze = new THREE.Mesh(hazeGeo, hazeMat);
  haze.position.y = 14;
  haze.renderOrder = 4;
  haze.userData.noOcclude = true;
  group.add(haze);

  /* ---------------- occlusion + per-frame ---------------- */
  const ray = new THREE.Raycaster();
  ray.far = 320;
  let occluders = [];
  let boxes = [];
  let vis = 0;
  let lastHit = -1;
  let frame = 0;
  let viewDot = 1;

  function setOccluders(list) { occluders = list || []; }
  // fast ray vs AABB (slab method); returns distance or -1
  function rayBox(ox, oy, oz, dx, dy, dz, b) {
    let tmin = 0, tmax = 200;
    if (Math.abs(dx) < 1e-6) { if (ox < b.minX || ox > b.maxX) return -1; }
    else {
      let t1 = (b.minX - ox) / dx, t2 = (b.maxX - ox) / dx;
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) return -1;
    }
    if (Math.abs(dy) < 1e-6) { if (oy < b.minY || oy > b.maxY) return -1; }
    else {
      let t1 = (b.minY - oy) / dy, t2 = (b.maxY - oy) / dy;
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) return -1;
    }
    if (Math.abs(dz) < 1e-6) { if (oz < b.minZ || oz > b.maxZ) return -1; }
    else {
      let t1 = (b.minZ - oz) / dz, t2 = (b.maxZ - oz) / dz;
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) return -1;
    }
    return tmin;
  }
  function setOccluderBoxes(list) { boxes = list || []; }

  const tmpV = new THREE.Vector3();
  const ndc = new THREE.Vector3();

  function update(t, dt) {
    group.position.set(0, 0, 0);
    sky.position.copy(camera.position);
    haloGroup.position.copy(camera.position);
    shaftUniforms.uTime.value = t;
    skyUniforms.uTime.value = t;

    // dust drifts slowly, wrapped in a box that follows the camera
    const arr = dustGeo.attributes.position.array;
    const cx = camera.position.x, cz = camera.position.z;
    for (let i = 0; i < DUST_COUNT; i++) {
      const j = i * 3;
      const sd = dustSeed[i];
      arr[j + 0] += Math.sin(t * 0.17 + sd) * 0.0035 + 0.0035;
      arr[j + 1] += (0.02 + Math.sin(t * 0.41 + sd) * 0.012) * 0.25;
      arr[j + 2] += Math.cos(t * 0.13 + sd * 1.7) * 0.0035;
      if (arr[j + 1] > HY) arr[j + 1] -= HY;
      // wrap relative to camera
      let dx = arr[j] - cx, dz = arr[j + 2] - cz;
      if (dx > R) arr[j] -= 2 * R; else if (dx < -R) arr[j] += 2 * R;
      if (dz > R) arr[j + 2] -= 2 * R; else if (dz < -R) arr[j + 2] += 2 * R;
    }
    dustGeo.attributes.position.needsUpdate = true;

    // sun visibility: frustum + raycast (cheap, every 3rd frame)
    camera.getWorldDirection(tmpV);
    viewDot = tmpV.dot(sun);
    ndc.copy(camera.position).addScaledVector(sun, 200).project(camera);
    const onScreen = ndc.z < 1 && Math.abs(ndc.x) < 1.35 && Math.abs(ndc.y) < 1.35;

    if (onScreen && frame % 2 === 0) {
      const cp = camera.position;
      // 5 rays across a small cone: thin members cut the glow partially instead of hard on/off
      let blockedN = 0;
      lastHit = -1;
      if (boxes.length) {
        const m = camera.matrixWorld.elements;
        const rx = m[0], ry = m[1], rz = m[2];
        const ux = m[4], uy = m[5], uz = m[6];
        const offs = [0, 0, 1, 0, -1, 0, 0, 1, 0, -1];
        for (let k = 0; k < 5; k++) {
          const ox = offs[k * 2] * 0.030, oy = offs[k * 2 + 1] * 0.030;
          const dx = sun.x + rx * ox + ux * oy;
          const dy = sun.y + ry * ox + uy * oy;
          const dz = sun.z + rz * ox + uz * oy;
          const il = 1 / Math.hypot(dx, dy, dz);
          let hit = false;
          for (let i = 0; i < boxes.length; i++) {
            const t = rayBox(cp.x, cp.y, cp.z, dx * il, dy * il, dz * il, boxes[i]);
            if (t >= 0 && t < 200) { hit = true; if (lastHit < 0 || t < lastHit) lastHit = t; break; }
          }
          if (hit) blockedN++;
        }
      } else if (occluders.length) {
        ray.set(cp, sun);
        const hits = ray.intersectObjects(occluders, false);
        lastHit = hits.length ? hits[0].distance : -1;
        blockedN = hits.length > 0 && hits[0].distance < 200 ? 5 : 0;
      }
      const target = 1 - (blockedN / 5) * 0.94;
      vis += (target - vis) * 0.45;
    } else if (!onScreen) {
      vis += (0 - vis) * 0.25;
      lastHit = -1;
    }
    frame++;
    const frontal = Math.max(0, viewDot);
    const fade = Math.min(1, Math.max(0, (frontal - 0.02) * 6));
    const sunVis = Math.max(0, Math.min(1, vis)) * fade;

    shaftUniforms.uSunVis.value = sunVis;
    haloGroup.visible = true;
    halos.forEach((h) => { h.material.opacity = h.userData.baseOpacity * (0.35 + 0.65 * sunVis) * (0.6 + 0.4 * fade); });

    if (flare) {
      flare.uSunScreen.value.set(ndc.x * 0.5 + 0.5, ndc.y * 0.5 + 0.5);
      flare.uSunVis.value = sunVis;
      flare.uAspect.value = camera.aspect;
    }
    dust.material.opacity = 0.26 + 0.20 * sunVis;
  }

  const debug = {
    shafts, halos: haloGroup, haze, city: cityGroup, sky, dust,
    sunVis: () => vis,
    occluderCount: () => occluders.length,
    lastHit: () => lastHit,
    toggle(name, on) {
      const map = { shafts, halos: haloGroup, haze, city: cityGroup, dust };
      if (map[name]) map[name].visible = on !== false;
    },
  };
  return { group, update, setOccluders, setOccluderBoxes, sunDir: sun, uniforms: shaftUniforms, debug };
}

export default createAtmosphere;
