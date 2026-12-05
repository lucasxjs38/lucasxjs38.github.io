/**
 * distance.js — round 3 "distance & detail" pass for the harbour scene.
 *
 * Adds, without any external asset:
 *   1. FAR SHORE across the water: an industrial terminal silhouette made of
 *      warehouses / offices / silos with instanced window grids, rooftop
 *      structures, five lattice gantry cranes and a moored container ship.
 *      Everything is pre-blended by hand towards the horizon haze (aerial
 *      perspective) instead of relying on scene fog, which would flatten it.
 *   2. MID GROUND beyond the play area: a second ring of container stacks with
 *      varied heights plus floodlight masts with tiny emissive lamp heads.
 *   3. SCALE CUES near the player: painted lane markings / ground number
 *      stencils (one atlas decal), a coiled mooring rope, a chain run between
 *      bollards and scattered debris (paper, straps, cartons, cans).
 *
 * Everything is either merged or instanced: the whole module costs roughly
 * 25 draw calls.
 *
 * Usage:
 *   const dist = createDistance({ THREE, scene, sunDir });
 *   dist.update(t);
 */

export function createDistance({
  THREE,
  scene,
  sunDir = null,
  fogColor = 0x9ba09e,
  haziness = 1.0,
} = {}) {
  if (!THREE) throw new Error('createDistance: THREE is required');
  if (!scene) throw new Error('createDistance: scene is required');

  const group = new THREE.Group();
  group.name = 'distance-detail';
  scene.add(group);

  const HAZE = new THREE.Color(fogColor);
  const HALF_PI = Math.PI / 2;
  const UP = new THREE.Vector3(0, 1, 0);

  /* deterministic RNG so the skyline does not reshuffle every reload */
  let _seed = 20261129;
  const rnd = () => {
    _seed = (_seed * 1664525 + 1013904223) % 4294967296;
    return _seed / 4294967296;
  };
  const rr = (a, b) => a + (b - a) * rnd();
  const pick = (arr) => arr[(rnd() * arr.length) | 0];

  /** blend a colour toward the horizon haze (aerial perspective) */
  const aerial = (hex, t) => new THREE.Color(hex).lerp(HAZE, Math.min(1, t * haziness));

  function markNoOcclude(obj) {
    obj.traverse((o) => { o.userData.noOcclude = true; });
    return obj;
  }

  /* shared grime map for the instanced mid-ground containers: neutral base so
     each instance colour still reads, plus rust drips / streaks / bottom dirt */
  function makeMidGrime() {
    const W = 512, H = 256;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#c6c6c6';
    g.fillRect(0, 0, W, H);
    let s = 991;
    const rand = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };

    // faded panels / large blotches
    for (let i = 0; i < 50; i++) {
      const x = rand() * W, y = rand() * H, r = 14 + rand() * 70;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      const dark = rand() > 0.5;
      grd.addColorStop(0, dark ? 'rgba(40,36,32,.10)' : 'rgba(238,236,228,.08)');
      grd.addColorStop(1, 'rgba(198,198,198,0)');
      g.fillStyle = grd; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // vertical rust drips from the top rail
    for (let i = 0; i < 26; i++) {
      const x = rand() * W, len = 20 + rand() * 150, w = 1 + rand() * 5;
      const grd = g.createLinearGradient(0, 0, 0, len);
      grd.addColorStop(0, `rgba(118,62,32,${0.18 + rand() * 0.28})`);
      grd.addColorStop(0.55, `rgba(96,52,28,${0.08 + rand() * 0.16})`);
      grd.addColorStop(1, 'rgba(96,52,28,0)');
      g.fillStyle = grd; g.fillRect(x, 0, w, len);
    }
    // rust blooms at panel seams
    for (let i = 0; i < 16; i++) {
      const x = rand() * W, y = rand() * H, r = 3 + rand() * 12;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, `rgba(126,68,34,${0.20 + rand() * 0.24})`);
      grd.addColorStop(1, 'rgba(126,68,34,0)');
      g.fillStyle = grd; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // chipped paint
    for (let i = 0; i < 40; i++) {
      const x = rand() * W, y = rand() * H, r = 1 + rand() * 3.4;
      g.fillStyle = `rgba(150,150,148,${0.4 + rand() * 0.3})`;
      g.beginPath(); g.ellipse(x, y, r, r * 0.7, rand() * 3, 0, 7); g.fill();
    }
    // bottom filth
    const fil = g.createLinearGradient(0, H * 0.66, 0, H);
    fil.addColorStop(0, 'rgba(24,20,16,0)');
    fil.addColorStop(1, 'rgba(24,20,16,.52)');
    g.fillStyle = fil; g.fillRect(0, H * 0.66, W, H * 0.34);
    // faint vertical corrugation shading
    for (let x = 0; x < W; x += 10) {
      g.fillStyle = (x / 10) % 2 ? 'rgba(0,0,0,.045)' : 'rgba(255,255,255,.035)';
      g.fillRect(x, 0, 5, H);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  }

  /* vertical corrugation normal for the same containers */
  function makeRibNormal() {
    const S = 128;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const img = g.createImageData(S, S);
    const periods = 16;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const nx = -Math.cos(u * Math.PI * 2 * periods) * 0.85;
        const len = Math.hypot(nx, 1);
        const i = (y * S + x) * 4;
        img.data[i] = Math.round((nx / len * 0.5 + 0.5) * 255);
        img.data[i + 1] = 128;
        img.data[i + 2] = Math.round((1 / len * 0.5 + 0.5) * 255);
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  /** build one InstancedMesh from a list of {m: Matrix4, c: Color} */
  function instanced(geo, mat, list, { cast = false, receive = false, order, parent = group } = {}) {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
    for (let i = 0; i < list.length; i++) {
      mesh.setMatrixAt(i, list[i].m);
      if (list[i].c) mesh.setColorAt(i, list[i].c);
    }
    mesh.count = list.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.frustumCulled = false;
    if (order !== undefined) mesh.renderOrder = order;
    parent.add(mesh);
    return mesh;
  }

  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _e = new THREE.Euler();
  function mat4(x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0) {
    _e.set(rx, ry, rz, 'YXZ');
    _q.setFromEuler(_e);
    _p.set(x, y, z);
    _s.set(sx, sy, sz);
    return new THREE.Matrix4().compose(_p, _q, _s);
  }

  const BOX = new THREE.BoxGeometry(1, 1, 1);
  const PLANE = new THREE.PlaneGeometry(1, 1);
  const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);

  /* =========================================================================
   * 0. GROUND APRON — the wet reflector only covers 56 x 56 m; without this the
   *    yard simply ends in mid air once you look sideways.
   * ========================================================================= */
  function apronTexture() {
    const S = 512;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = '#4a4d52';
    g.fillRect(0, 0, S, S);
    // aggregate speckle
    for (let i = 0; i < 9000; i++) {
      const v = 30 + Math.random() * 60;
      g.fillStyle = `rgba(${v},${v},${v + 4},${0.18 + Math.random() * 0.3})`;
      const s = Math.random() < 0.9 ? 1 : 2;
      g.fillRect(Math.random() * S, Math.random() * S, s, s);
    }
    // faint patch seams / repairs
    for (let i = 0; i < 7; i++) {
      g.strokeStyle = `rgba(20,22,25,${0.10 + Math.random() * 0.12})`;
      g.lineWidth = 1 + Math.random() * 3;
      g.beginPath();
      g.moveTo(Math.random() * S, Math.random() * S);
      g.bezierCurveTo(Math.random() * S, Math.random() * S, Math.random() * S, Math.random() * S, Math.random() * S, Math.random() * S);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.repeat.set(46, 30);
    return tex;
  }

  const apronMat = new THREE.MeshStandardMaterial({
    map: apronTexture(),
    color: 0x9aa0a6,
    roughness: 0.62,
    metalness: 0.06,
  });
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(420, 262), apronMat);
  apron.rotation.x = -HALF_PI;
  apron.position.set(0, -0.035, -16.25 + 131);
  apron.receiveShadow = true;
  apron.userData.noOcclude = true;
  apron.name = 'apron';
  group.add(apron);

  /* =========================================================================
   * 1. FAR SHORE (across the water, ~120 m out)
   * ========================================================================= */
  const shore = new THREE.Group();
  shore.name = 'far-shore';
  group.add(shore);

  // land strip + embankment edge (above the water plane at y = -1.72)
  const shoreLandMat = new THREE.MeshBasicMaterial({ color: aerial(0x222425, 0.22), fog: false });
  shoreLandMat.name = 'shore-land';
  const shoreLand = new THREE.Mesh(new THREE.BoxGeometry(400, 2.4, 92), shoreLandMat);
  shoreLand.position.set(0, -0.5, -140);
  shore.add(shoreLand);

  const shoreLipMat = new THREE.MeshBasicMaterial({ color: aerial(0x53504a, 0.2), fog: false });
  const shoreLip = new THREE.Mesh(new THREE.BoxGeometry(400, 1.6, 1.6), shoreLipMat);
  shoreLip.position.set(0, 0.42, -94.4);
  shore.add(shoreLip);

  // ---- buildings -------------------------------------------------------
  const bodyList = [];
  const roofList = [];
  const winList = [];
  const mastList = [];

  const WARM = [0xffd8a0, 0xffc98a, 0xffe3bd];
  const COOL = [0xbcd8ff, 0xd8ecff, 0xa9c7ff];

  /** add a slab building with a window grid on its +Z facade */
  function slab(x, z, w, d, h, tone, t, winDensity, litChance) {
    const col = aerial(tone, t).multiplyScalar(0.78);
    bodyList.push({ m: mat4(x, h / 2, z, w, h, d), c: col });
    // flat roof cap
    roofList.push({ m: mat4(x, h + 0.18, z, w + 0.6, 0.36, d + 0.6), c: col.clone().multiplyScalar(0.82) });

    const frontZ = z + d / 2 + 0.09;
    const cols = Math.max(2, Math.floor(w / 2.7));
    const rows = Math.max(1, Math.floor((h - 3.2) / 3.0));
    const cw = w / cols;
    const winW = Math.min(1.9, cw * 0.6);
    const winH = 1.35;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rnd() > winDensity) continue;
        const wx = x - w / 2 + cw * (c + 0.5);
        const wy = 3.4 + r * 3.0;
        const lit = rnd() < litChance;
        const base = lit ? pick(WARM.concat(COOL, WARM)) : 0x2a2b2a;
        const cc = new THREE.Color(base).lerp(HAZE, t * 0.40);
        if (!lit) cc.multiplyScalar(0.55);
        winList.push({ m: mat4(wx, wy, frontZ, winW, winH, 1), c: cc });
      }
    }
    // rooftop clutter: AC boxes / bulkheads, deterministic
    const n = 1 + ((rnd() * 3) | 0);
    for (let i = 0; i < n; i++) {
      const bw = rr(1.2, Math.min(5, w * 0.35));
      const bh = rr(0.7, 2.2);
      roofList.push({
        m: mat4(x + rr(-w / 2 + bw, w / 2 - bw), h + 0.2 + bh / 2, z + rr(-d / 3, d / 3), bw, bh, bw * rr(0.7, 1.3)),
        c: col.clone().multiplyScalar(0.7),
      });
    }
    if (rnd() < 0.35) {
      const mh = rr(4, 11);
      mastList.push({
        m: mat4(x + rr(-w / 3, w / 3), h + mh / 2, z, 0.22, mh, 0.22),
        c: col.clone().multiplyScalar(0.6),
      });
    }
  }

  function silo(x, z, r, h, t) {
    const col = aerial(0x8f8b80, t);
    bodyList.push({ m: mat4(x, h / 2, z, r * 2, h, r * 2), c: col });
    roofList.push({ m: mat4(x, h + 0.3, z, r * 2.1, 0.6, r * 2.1), c: col.clone().multiplyScalar(0.8) });
    winList.push({ m: mat4(x, h - 1.5, z + r + 0.09, 1.1, 0.9, 1), c: aerial(0xffcf95, t * 0.6) });
  }

  const TONES = [0x4e4c47, 0x565149, 0x44484a, 0x504a44, 0x3f4346, 0x5a5148, 0x494640];

  // row A: front line of warehouses, tallest silhouette group
  for (let x = -180; x < 180; x += rr(10, 17)) {
    const w = rr(8, 16);
    const d = rr(9, 16);
    const h = rr(7.5, 15);
    if (rnd() < 0.1) { silo(x, -101 + rr(-2, 2), rr(2.2, 3.6), rr(10, 16), 0.16); continue; }
    slab(x + w / 2, -101 + rr(-2.5, 2.5), w, d, h, pick(TONES), 0.18, 0.55, 0.44);
  }
  // row B: taller blocks further back
  for (let x = -160; x < 160; x += rr(13, 21)) {
    const w = rr(10, 22);
    const d = rr(10, 18);
    const h = rr(12, 27);
    slab(x + w / 2, -119 + rr(-4, 4), w, d, h, pick(TONES), 0.30, 0.42, 0.34);
  }
  // row C: faint towers on the crest of the haze
  for (let x = -140; x < 140; x += rr(18, 30)) {
    const w = rr(9, 16);
    const h = rr(18, 38);
    slab(x + w / 2, -140 + rr(-5, 5), w, rr(10, 16), h, pick(TONES), 0.44, 0.3, 0.26);
  }


  // ---- extra industrial furniture along the shore ---------------------
  const cylList = [];
  const yardList = [];
  const quayLights = [];

  // chimney stacks (two, brick-red banded) + a couple of thin flue pipes
  for (const [cx, cz, h, r] of [[-88, -112, 41, 2.3], [-84, -112, 34, 1.6], [96, -124, 38, 2.0]]) {
    cylList.push({ m: mat4(cx, h / 2, cz, r * 2, h, r * 2), c: aerial(0x54463e, 0.3) });
    cylList.push({ m: mat4(cx, h * 0.82, cz, r * 2.16, 1.6, r * 2.16), c: aerial(0x8a4638, 0.34) });
    cylList.push({ m: mat4(cx, h + 0.8, cz, r * 1.3, 1.6, r * 1.3), c: aerial(0x2e2c29, 0.3) });
  }
  // rooftop water tanks on legs
  for (let i = 0; i < 7; i++) {
    const tx = rr(-150, 150);
    const tz = rr(-128, -104);
    const ty = rr(11, 19);
    const tr = rr(1.4, 2.3);
    cylList.push({ m: mat4(tx, ty, tz, tr * 2, tr * 1.6, tr * 2), c: aerial(0x5c574f, 0.34) });
    for (const sx of [-1, 1]) {
      cylList.push({ m: mat4(tx + sx * tr * 0.6, ty - tr * 1.1, tz, 0.24, tr * 2.2, 0.24), c: aerial(0x3c3a36, 0.34) });
    }
  }

  // container yard along the shore quay (colour blocks = scale cue)
  const SHORE_COLS = [0x6d3a30, 0x33465a, 0x3d4f3a, 0x7a5628, 0x53303f, 0x4c5258];
  for (let x = -176; x < 176; x += rr(6.4, 13.5)) {
    const n = 1 + ((rnd() * 3) | 0);
    const L = rnd() < 0.4 ? 12.19 : 6.06;
    const col = new THREE.Color(pick(SHORE_COLS)).lerp(HAZE, 0.34 * haziness);
    for (let lv = 0; lv < n; lv++) {
      yardList.push({ m: mat4(x, 1.3 + lv * 2.6, -96 + rr(-1.4, 1.4), L, 2.5, 2.44), c: col });
    }
  }

  // quay edge lights along the far terminal (tiny warm dots)
  for (let x = -170; x < 170; x += 16) {
    quayLights.push(x, 7.2, -94.5);
  }

  // one tall landmark tower behind row B for skyline rhythm
  slab(-42, -126, 13, 13, 56, 0x4a4d50, 0.34, 0.5, 0.42);
  slab(-42, -126, 9, 9, 61, 0x3f4245, 0.34, 0.2, 0.0);
  roofList.push({ m: mat4(-42, 63.4, -126, 2.2, 6, 2.2), c: aerial(0x3a3a36, 0.34) });
  winList.push({ m: mat4(-42, 63.9, -119.2, 6.5, 0.8, 1), c: new THREE.Color(0xff4136).lerp(HAZE, 0.3) });

  const bodyMat = new THREE.MeshBasicMaterial({ fog: false });
  instanced(BOX, bodyMat, bodyList, { parent: shore });
  const roofMat = new THREE.MeshBasicMaterial({ fog: false });
  instanced(BOX, roofMat, roofList, { parent: shore });
  const mastMat = new THREE.MeshBasicMaterial({ fog: false });
  instanced(BOX, mastMat, mastList, { parent: shore });

  const winMat = new THREE.MeshBasicMaterial({
    fog: false,
    transparent: true,
    opacity: 1.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const windows = instanced(PLANE, winMat, winList, { order: 2, parent: shore });
  instanced(CYL, new THREE.MeshBasicMaterial({ fog: false }), cylList, { parent: shore });
  instanced(BOX, new THREE.MeshBasicMaterial({ fog: false }), yardList, { parent: shore });
  {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(quayLights, 3));
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const cx3 = c.getContext('2d');
    const grd = cx3.createRadialGradient(16, 16, 0, 16, 16, 16);
    grd.addColorStop(0, 'rgba(255,226,180,1)');
    grd.addColorStop(0.4, 'rgba(255,196,120,0.55)');
    grd.addColorStop(1, 'rgba(255,170,90,0)');
    cx3.fillStyle = grd;
    cx3.fillRect(0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 3.2, map: tex, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false, sizeAttenuation: true, color: 0xffd9a8,
    }));
    pts.frustumCulled = false;
    shore.add(pts);
  }

  // ---- far gantry cranes (lattice silhouettes) -------------------------
  const craneBeams = [];
  const craneBeacon = [];
  function farCrane(cx, cz, H, span, boom, t, tone = 0x5b5348) {
    const col = aerial(tone, t);
    const dark = col.clone().multiplyScalar(0.8);
    const legT = 1.1;
    const legZ = 4.2;
    // four legs
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        craneBeams.push({ m: mat4(cx + sx * span / 2, H / 2, cz + sz * legZ, legT, H, legT), c: col });
      }
    }
    // lower + upper portal beams (across z)
    for (const y of [H * 0.42, H]) {
      for (const sx of [-1, 1]) {
        craneBeams.push({ m: mat4(cx + sx * span / 2, y, cz, legT * 0.8, legT * 0.8, legZ * 2), c: dark });
      }
    }
    // sill / rail beam
    craneBeams.push({ m: mat4(cx, 1.4, cz, span + 2.4, 1.6, 2.2), c: dark });
    // top girder across x
    craneBeams.push({ m: mat4(cx, H + 0.6, cz, span + 5, 1.5, 1.6), c: col });
    // boom cantilevered over the water (+Z)
    craneBeams.push({ m: mat4(cx + span * 0.1, H + 2.1, cz + boom / 2 + 3, 1.4, 1.4, boom), c: col });
    craneBeams.push({ m: mat4(cx + span * 0.1, H + 1.2, cz + boom / 2 + 3, 0.9, 0.9, boom), c: dark });
    // A-frame + tie stays
    const apexY = H + 9;
    for (const sx of [-1, 1]) {
      craneBeams.push({ m: mat4(cx + sx * span * 0.17, (H + apexY) / 2, cz - 1, 0.85, apexY - H, 0.85, 0, 0, sx * 0.30), c: col });
    }
    craneBeams.push({ m: mat4(cx, (apexY + H + 2.2) / 2, cz + boom * 0.34 + 2, 1.5, 0.55, Math.hypot(boom * 0.66, apexY - H) * 0.98, 0, -0.62, 0), c: dark });
    craneBeams.push({ m: mat4(cx, (apexY + H + 2.2) / 2, cz - 6, 1.2, 0.5, 8, 0, 0.55, 0), c: dark });
    // machinery house on the sill
    craneBeams.push({ m: mat4(cx - span * 0.28, H * 0.42 + 2.4, cz - legZ - 1.6, 5.5, 4.5, 5, 0, 0, 0), c: dark });
    // apex beacon
    craneBeacon.push({ m: mat4(cx, apexY + 0.5, cz - 1, 0.9, 0.9, 0.9), c: new THREE.Color(0xff3a2a) });
  }
  const craneLayout = [
    [-118, -94, 46, 24, -0.02],
    [-46, -96, 50, 26, 0.0],
    [30, -93, 44, 22, 0.01],
    [104, -97, 48, 27, -0.01],
  ];
  for (const [x, z, h, b] of craneLayout) farCrane(x, z, h, 22, b, 0.12, 0x3a352e);

  const beamMat = new THREE.MeshBasicMaterial({ fog: false });
  instanced(BOX, beamMat, craneBeams, { parent: shore });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff4530, fog: false });
  instanced(BOX, beaconMat, craneBeacon.map((b) => ({ m: b.m })), { parent: shore });

  // ---- distant moored container ship ----------------------------------
  const shipSil = new THREE.Group();
  shipSil.position.set(86, 0, -104);
  shipSil.rotation.y = 0.02;
  shore.add(shipSil);
  const shipT = 0.16;
  const hullSil = new THREE.Mesh(
    new THREE.BoxGeometry(116, 9, 20),
    new THREE.MeshBasicMaterial({ color: aerial(0x3a3c3d, shipT), fog: false })
  );
  hullSil.position.set(0, 3.3, 0);
  shipSil.add(hullSil);
  const deckBand = new THREE.Mesh(
    new THREE.BoxGeometry(117, 1.2, 20.4),
    new THREE.MeshBasicMaterial({ color: aerial(0x6a4030, shipT * 0.9), fog: false })
  );
  deckBand.position.set(0, 8.0, 0);
  shipSil.add(deckBand);
  // deck containers: 3 rows of colour blocks
  const silBoxes = [];
  const silCols = [0x8d3b2f, 0x2f4f66, 0x3f5a3c, 0x9a6a2c, 0x6a3148, 0x5c626a];
  for (let i = 0; i < 26; i++) {
    const tier = 1 + ((rnd() * 3) | 0);
    for (let l = 0; l < tier; l++) {
      silBoxes.push({
        m: mat4(-52 + i * 3.9, 9.2 + l * 2.5, rr(-6.4, 6.4), 3.6, 2.4, 2.35),
        c: aerial(pick(silCols), shipT + 0.06),
      });
    }
  }
  // bridge + funnel aft-ish
  silBoxes.push({ m: mat4(40, 14, 0, 16, 20, 16), c: aerial(0x7c7a72, shipT) });
  silBoxes.push({ m: mat4(40, 24.4, 0, 11, 3.2, 12), c: aerial(0x5e5d57, shipT) });
  silBoxes.push({ m: mat4(32, 26.5, 0, 5, 6, 5), c: aerial(0x3e3b37, shipT) });
  instanced(BOX, new THREE.MeshBasicMaterial({ fog: false }), silBoxes, { parent: shipSil });
  {
    const nav = [];
    nav.push({ m: mat4(-57, 12.5, 0, 1.1, 1.1, 1.1), c: new THREE.Color(0xff3524) });
    nav.push({ m: mat4(57, 12.5, 0, 1.1, 1.1, 1.1), c: new THREE.Color(0x3dff86) });
    nav.push({ m: mat4(46, 27.6, 0, 0.9, 0.9, 0.9), c: new THREE.Color(0xffe6b0) });
    nav.push({ m: mat4(-30, 9.6, 0, 0.7, 0.7, 0.7), c: new THREE.Color(0xffcf90) });
    instanced(BOX, new THREE.MeshBasicMaterial({ fog: false }), nav, { parent: shipSil });
  }

  /* =========================================================================
   * 2. MID GROUND — container rows beyond the arena + floodlight masts
   * ========================================================================= */
  const mid = new THREE.Group();
  mid.name = 'mid-ground';
  group.add(mid);

  const MID_PALETTE = [0x6b3d35, 0x364b58, 0x43503c, 0x74603f, 0x543a44, 0x4e5357, 0x5f473b];
  const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
  const bodyList2 = [];
  const trimList = [];
  const ribList = [];

  function midContainer(x, z, len, y, rotY, color) {
    const col = new THREE.Color(color);
    bodyList2.push({ m: mat4(x, y + 1.29, z, len - 0.22, 2.4, 2.3, rotY), c: col });
    // top + bottom rails
    const cTrim = col.clone().multiplyScalar(0.5);
    trimList.push({ m: mat4(x, y + 0.08, z, len, 0.16, 2.44, rotY), c: cTrim });
    trimList.push({ m: mat4(x, y + 2.5, z, len, 0.18, 2.44, rotY), c: cTrim });
    // corner posts
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const dx = Math.cos(rotY) * sx * (len / 2 - 0.1) - Math.sin(rotY) * sz * 1.12;
        const dz = -Math.sin(rotY) * sx * (len / 2 - 0.1) - Math.cos(rotY) * sz * 1.12;
        trimList.push({ m: mat4(x + dx, y + 1.29, z + dz, 0.2, 2.56, 0.2, rotY), c: cTrim });
      }
    }
    // corrugation on both long faces (cheap: a few thin ribs per bay)
    const n = Math.max(4, Math.round(len / 1.15));
    for (const sz of [-1, 1]) {
      for (let i = 0; i <= n; i++) {
        const t = -len / 2 + 0.35 + (i * (len - 0.7)) / n;
        const dx = Math.cos(rotY) * t - Math.sin(rotY) * sz * 1.16;
        const dz = -Math.sin(rotY) * t - Math.cos(rotY) * sz * 1.16;
        ribList.push({ m: mat4(x + dx, y + 1.29, z + dz, 0.16, 2.15, 0.07, rotY), c: col.clone().multiplyScalar(0.8) });
      }
    }
  }

  // three rows per side, outside the arena (|x| > 24)
  const rowsSpec = [
    { axis: 'x', base: 27.5, zFrom: -12, count: 8, heights: [2, 3, 2, 4, 3] },
    { axis: 'x', base: 34.6, zFrom: -10, count: 7, heights: [3, 4, 2, 3, 4] },
    { axis: 'x', base: 41.4, zFrom: -12, count: 8, heights: [4, 3, 5, 3, 4] },
  ];
  for (const spec of rowsSpec) {
    for (const side of [-1, 1]) {
      const bx = side * spec.base;
      for (let i = 0; i < spec.count; i++) {
        const z = spec.zFrom + i * 3.6 + rr(-0.3, 0.3);
        const h = spec.heights[(i + (side > 0 ? 1 : 0)) % spec.heights.length];
        const len = i % 3 === 0 ? 12.19 : 6.06;
        const col = MID_PALETTE[(i * 3 + (side > 0 ? 2 : 0)) % MID_PALETTE.length];
        for (let lv = 0; lv < h; lv++) {
          midContainer(bx + rr(-0.06, 0.06), z, len, lv * 2.6, rr(-0.01, 0.01), col);
        }
      }
    }
  }
  // back row behind the spawn (visible when turning around)
  for (let i = 0; i < 9; i++) {
    const x = -40 + i * 9.6;
    const h = 2 + ((i * 5) % 4);
    const col = MID_PALETTE[(i * 5 + 3) % MID_PALETTE.length];
    for (let lv = 0; lv < h; lv++) midContainer(x, 32 + rr(-0.2, 0.2), i % 4 === 0 ? 12.19 : 6.06, lv * 2.6, 0, col);
  }

  const midGrime = makeMidGrime();
  const midRib = makeRibNormal();
  const midMat = new THREE.MeshStandardMaterial({
    map: midGrime, roughness: 0.68, metalness: 0.26, envMapIntensity: 0.5,
    normalMap: midRib, normalScale: new THREE.Vector2(0.45, 0.45),
  });
  instanced(bodyGeo, midMat, bodyList2, { cast: true, receive: true, parent: mid });
  const trimMat2 = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.45 });
  instanced(bodyGeo, trimMat2, trimList, { cast: true, receive: true, parent: mid });
  const ribMat = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.28 });
  instanced(bodyGeo, ribMat, ribList, { cast: false, receive: true, parent: mid });

  // ---- floodlight masts ------------------------------------------------
  const mastGeo = new THREE.CylinderGeometry(0.16, 0.26, 1, 8);
  const poleList = [];
  const headList = [];
  const lampList = [];
  const glowPts = [];

  function floodMast(x, z, h, arms = 2, yaw = 0) {
    poleList.push({ m: mat4(x, h / 2, z, 1, h, 1) });
    // base plinth
    poleList.push({ m: mat4(x, 0.35, z, 1.9, 0.7, 1.9) });
    for (let a = 0; a < arms; a++) {
      const sgn = arms === 1 ? 1 : (a === 0 ? -1 : 1);
      const ox = Math.cos(yaw) * sgn * 1.15;
      const oz = -Math.sin(yaw) * sgn * 1.15;
      headList.push({ m: mat4(x + ox, h + 0.35, z + oz, 1.15, 0.85, 2.2, yaw) });
      lampList.push({ m: mat4(x + ox, h - 0.12, z + oz, 0.95, 0.30, 1.9, yaw, -0.55, 0) });
      glowPts.push(x + ox, h - 0.2, z + oz);
    }
    // small ladder rungs
    for (let i = 0; i < 7; i++) headList.push({ m: mat4(x + 0.28, 3.2 + i * 1.5, z, 0.5, 0.07, 0.07) });
  }

  const mastSpots = [
    [-31, 30, 19, 2, 0], [31, 30, 19, 2, 0],
    [-30.5, -3, 16, 2, 0.35], [30.5, -3, 16, 2, -0.35],
    [-47, 16, 21, 2, 0.2], [47, 16, 21, 2, -0.2],
    [-18, 47, 17, 2, 0], [18, 47, 17, 2, 0],
  ];
  for (const [x, z, h, arms, yaw] of mastSpots) floodMast(x, z, h, arms, yaw);

  instanced(mastGeo, new THREE.MeshStandardMaterial({ color: 0x4a5057, roughness: 0.55, metalness: 0.7 }), poleList, { cast: true, parent: mid });
  instanced(BOX, new THREE.MeshStandardMaterial({ color: 0x343a40, roughness: 0.5, metalness: 0.6 }), headList, { cast: true, parent: mid });
  instanced(PLANE, new THREE.MeshBasicMaterial({ color: 0xfff1cf, fog: false }), lampList, { parent: mid });

  // soft glow so the lamps read from far away (one Points call)
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(glowPts, 3));
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const cx2 = c.getContext('2d');
    const grd = cx2.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,236,196,1)');
    grd.addColorStop(0.35, 'rgba(255,208,140,0.45)');
    grd.addColorStop(1, 'rgba(255,190,120,0)');
    cx2.fillStyle = grd;
    cx2.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const p = new THREE.Points(g, new THREE.PointsMaterial({
      size: 2.6, map: tex, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false, sizeAttenuation: true, color: 0xffe9c4,
    }));
    p.frustumCulled = false;
    mid.add(p);
  }

  /* =========================================================================
   * 3. SCALE CUES NEAR THE PLAYER
   * ========================================================================= */
  const near = new THREE.Group();
  near.name = 'near-detail';
  group.add(near);

  /* ---- painted apron markings (one canvas atlas decal) ---------------- */
  const PAINT = { x0: -28, x1: 28, z0: -15.6, z1: 20.4 };
  const PW = 2048, PH = 1024;
  const paintCanvas = () => {
    const c = document.createElement('canvas');
    c.width = PW; c.height = PH;
    const g = c.getContext('2d');
    const px = (x) => ((x - PAINT.x0) / (PAINT.x1 - PAINT.x0)) * PW;
    const py = (z) => ((z - PAINT.z0) / (PAINT.z1 - PAINT.z0)) * PH;
    const m = PW / (PAINT.x1 - PAINT.x0); // px per metre (36.6)
    const line = (x1, z1, x2, z2, wMetres, style, alpha = 1) => {
      g.globalAlpha = alpha;
      g.strokeStyle = style;
      g.lineWidth = wMetres * m;
      g.lineCap = 'butt';
      g.beginPath(); g.moveTo(px(x1), py(z1)); g.lineTo(px(x2), py(z2)); g.stroke();
      g.globalAlpha = 1;
    };
    const dashed = (x1, z1, x2, z2, w, style, dash, gap, alpha = 1) => {
      g.save();
      g.setLineDash([dash * m, gap * m]);
      line(x1, z1, x2, z2, w, style, alpha);
      g.restore();
    };
    const label = (text, x, z, hMetres, style, alpha = 0.9, rot = 0) => {
      g.save();
      g.translate(px(x), py(z));
      g.rotate(rot);
      g.globalAlpha = alpha;
      g.fillStyle = style;
      g.font = `bold ${hMetres * m}px ui-monospace, Menlo, monospace`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 0, 0);
      g.restore();
    };

    const WHITE = '#e8e4d8';
    const YELLOW = '#e0b63a';

    // ---- lane structure: two traffic lanes along the quay
    dashed(-13.6, 19.6, -13.6, -13.0, 0.16, WHITE, 2.4, 2.6, 0.42);
    dashed(13.6, 19.6, 13.6, -13.0, 0.16, WHITE, 2.4, 2.6, 0.42);
    // quay edge safety line (solid yellow)
    line(-27.6, -13.6, 27.6, -13.6, 0.20, YELLOW, 0.62);
    // outer solid edge lines
    line(-27.4, 19.8, -27.4, -13.4, 0.16, WHITE, 0.34);
    line(27.4, 19.8, 27.4, -13.4, 0.16, WHITE, 0.34);
    // stop bars
    for (const sx of [-1, 1]) {
      line(sx * 15.4, 14.2, sx * 24.0, 14.2, 0.30, WHITE, 0.48);
      line(sx * 15.4, 8.2, sx * 24.0, 8.2, 0.30, WHITE, 0.36);
    }
    // parking bay ticks along the yard rows
    for (let x = -24; x <= 24; x += 5.6) {
      line(x, 0.4, x, 2.0, 0.12, YELLOW, 0.36);
      line(x, 15.0, x, 16.6, 0.12, YELLOW, 0.36);
    }
    // pedestrian crossing near the crane
    for (let i = 0; i < 7; i++) {
      line(-6.2 + i * 2.05, -11.6, -5.2 + i * 2.05, -8.4, 0.52, WHITE, 0.44);
    }
    // chevron arrows in the lanes
    const arrow = (x, z, dir) => {
      g.save();
      g.globalAlpha = 0.5;
      g.strokeStyle = WHITE;
      g.lineWidth = 0.26 * m;
      g.beginPath();
      g.moveTo(px(x - 1.1), py(z + dir * 1.9));
      g.lineTo(px(x), py(z + dir * 0.2));
      g.lineTo(px(x + 1.1), py(z + dir * 1.9));
      g.stroke();
      g.beginPath();
      g.moveTo(px(x), py(z + dir * 0.2));
      g.lineTo(px(x), py(z + dir * 2.4));
      g.stroke();
      g.restore();
    };
    arrow(-19.5, 6.5, 1); arrow(-19.5, 12.5, 1);
    arrow(19.5, 12.5, -1); arrow(19.5, 6.5, -1);

    // ---- ground number stencils
    label('07', 0.6, 17.0, 2.1, WHITE, 0.55, Math.PI);
    label('12', 18.6, 16.6, 2.0, WHITE, 0.5, Math.PI);
    label('A3', -20.4, 18.0, 1.5, YELLOW, 0.5, Math.PI);
    label('SL-5', 22.0, -1.6, 1.0, WHITE, 0.42, Math.PI);
    label('23', -0.4, -6.2, 1.6, YELLOW, 0.4, Math.PI);
    label('30T', 24.4, -11.0, 0.8, YELLOW, 0.36, Math.PI);

    // ---- wear: scrub paint with blotches and streaks
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 7000; i++) {
      const r = 1 + Math.random() * 7;
      g.globalAlpha = 0.12 + Math.random() * 0.6;
      g.beginPath();
      g.arc(Math.random() * PW, Math.random() * PH, r, 0, Math.PI * 2);
      g.fill();
    }
    // tyre streaks
    for (let i = 0; i < 22; i++) {
      g.globalAlpha = 0.10 + Math.random() * 0.18;
      g.lineWidth = 4 + Math.random() * 14;
      g.beginPath();
      const x0 = Math.random() * PW, y0 = Math.random() * PH;
      g.moveTo(x0, y0);
      g.bezierCurveTo(x0 + 120, y0 + 40, x0 + 260, y0 - 30, x0 + 420, y0 + 20);
      g.strokeStyle = '#000';
      g.stroke();
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  };

  const paintMat = new THREE.MeshStandardMaterial({
    map: paintCanvas(),
    transparent: true,
    roughness: 0.66,
    metalness: 0.02,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const paint = new THREE.Mesh(
    new THREE.PlaneGeometry(PAINT.x1 - PAINT.x0, PAINT.z1 - PAINT.z0),
    paintMat
  );
  paint.rotation.x = -HALF_PI;
  paint.position.set((PAINT.x0 + PAINT.x1) / 2, 0.028, (PAINT.z0 + PAINT.z1) / 2);
  paint.receiveShadow = true;
  paint.userData.noOcclude = true;
  near.add(paint);

  /* ---- mooring rope + chain ------------------------------------------ */
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x8b7a5c, roughness: 0.95, metalness: 0.02 });
  // coiled rope lying on the quay beside a bollard
  {
    const pts = [];
    for (let i = 0; i <= 160; i++) {
      const t = i / 160;
      const a = t * Math.PI * 5.2;
      const r = 0.62 - t * 0.42;
      pts.push(new THREE.Vector3(
        -20.4 + Math.cos(a) * r + t * 0.9,
        0.055 + Math.sin(t * 9) * 0.012,
        -12.2 + Math.sin(a) * r + t * 1.4
      ));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 140, 0.048, 6, false), ropeMat);
    tube.castShadow = true;
    near.add(tube);
  }
  // rope running from a bollard over the quay edge toward the water
  {
    const pts = [
      new THREE.Vector3(9.6, 0.06, -12.4),
      new THREE.Vector3(10.4, 0.05, -13.0),
      new THREE.Vector3(11.6, 0.03, -14.2),
      new THREE.Vector3(12.4, -0.25, -15.6),
      new THREE.Vector3(13.0, -0.9, -17.2),
      new THREE.Vector3(13.4, -1.5, -19.0),
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 90, 0.055, 6, false), ropeMat);
    tube.castShadow = true;
    near.add(tube);
  }
  // chain between two bollards
  {
    const chainMat = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.5, metalness: 0.85 });
    const links = [];
    const x0 = -6.4, x1 = -1.2, zc = -13.4;
    const n = 26;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const x = x0 + (x1 - x0) * t;
      const y = 0.62 - Math.sin(t * Math.PI) * 0.34;
      links.push({ m: mat4(x, y, zc, 1, 1, 1, 0, 0, i % 2 ? HALF_PI : 0) });
    }
    const linkGeo = new THREE.TorusGeometry(0.09, 0.023, 5, 10);
    const mesh = new THREE.InstancedMesh(linkGeo, chainMat, links.length);
    links.forEach((l, i) => mesh.setMatrixAt(i, l.m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    near.add(mesh);
  }

  /* ---- debris --------------------------------------------------------- */
  {
    const paperMat = new THREE.MeshStandardMaterial({
      color: 0xa8a293, roughness: 0.98, metalness: 0,
      side: THREE.DoubleSide, transparent: true, opacity: 0.9,
    });
    const paper = [];
    const spots = [
      [-8.4, 16.6], [-7.1, 15.9], [-7.9, 14.1], [4.2, 15.2], [5.6, 16.9],
      [-16.2, 12.4], [-17.4, 11.1], [11.8, 12.2], [12.9, 13.6], [2.2, 10.4],
      [-11.2, 5.2], [-10.1, 4.1], [16.8, 3.4], [17.9, 4.8], [-21.4, 8.6],
      [-22.6, 9.8], [7.4, 2.2], [8.6, 1.1], [-3.2, 19.2], [-1.8, 18.6],
      [19.4, 9.4], [20.6, 10.6], [-13.8, 18.2], [14.2, 18.4], [0.8, 6.2],
    ];
    for (const [x, z] of spots) {
      paper.push({ m: mat4(x + rr(-0.2, 0.2), 0.045, z + rr(-0.2, 0.2), rr(0.18, 0.32), rr(0.14, 0.26), 1, rr(0, 6.28), -HALF_PI + rr(-0.06, 0.06)) });
    }
    const mesh = new THREE.InstancedMesh(PLANE, paperMat, paper.length);
    paper.forEach((p, i) => mesh.setMatrixAt(i, p.m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = false;
    mesh.frustumCulled = false;
    near.add(mesh);

    // plastic straps / banding
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x1e262c, roughness: 0.85, metalness: 0.05 });
    const straps = [];
    for (let i = 0; i < 14; i++) {
      straps.push({
        m: mat4(rr(-24, 24), 0.045, rr(-9, 19), rr(0.7, 1.3), 0.025, rr(0.06, 0.09), rr(0, 3.14), 0, rr(-0.04, 0.04)),
      });
    }
    const sm = new THREE.InstancedMesh(BOX, strapMat, straps.length);
    straps.forEach((p, i) => sm.setMatrixAt(i, p.m));
    sm.instanceMatrix.needsUpdate = true;
    sm.castShadow = true;
    sm.frustumCulled = false;
    near.add(sm);

    // flattened cartons
    const cartonMat = new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.95, metalness: 0.02 });
    const cartons = [];
    const cSpots = [[-5.6, 18.4], [-4.4, 19.1], [9.2, 18.2], [-18.6, 6.4], [21.2, 14.6]];
    for (const [x, z] of cSpots) {
      cartons.push({ m: mat4(x, 0.19, z, rr(0.5, 0.75), 0.34, rr(0.35, 0.5), rr(0, 3.14)) });
    }
    const cm = new THREE.InstancedMesh(BOX, cartonMat, cartons.length);
    cartons.forEach((p, i) => cm.setMatrixAt(i, p.m));
    cm.instanceMatrix.needsUpdate = true;
    cm.castShadow = true;
    cm.frustumCulled = false;
    near.add(cm);
  }

  markNoOcclude(shore);
  markNoOcclude(mid);

  /* =========================================================================
   * animation: distant beacons breathe, windows flicker very slightly
   * ========================================================================= */
  const winBase = winList.map((w) => w.c.clone());
  let lastWinPhase = -1;

  function update(t = 0) {
    // beacon pulse on the far cranes
    const ph = (t * 0.55) % 1;
    beaconMat.color.setRGB(1.0, 0.26 + 0.2 * (1 - ph), 0.18 * (1 - ph));
    // windows: cheap slow flicker, only touch the buffer 4x per second
    const step = Math.floor(t * 4);
    if (step !== lastWinPhase) {
      lastWinPhase = step;
      const amp = 0.06;
      for (let i = 0; i < winList.length; i++) {
        const f = 1 + amp * Math.sin(step * 1.7 + i * 0.73);
        windows.setColorAt(i, _tmpColor.copy(winBase[i]).multiplyScalar(f));
      }
      if (windows.instanceColor) windows.instanceColor.needsUpdate = true;
    }
  }
  const _tmpColor = new THREE.Color();
  update(0);

  return {
    group,
    shore,
    mid,
    near,
    apron,
    paint,
    update,
    counts: {
      buildings: bodyList.length,
      windows: winList.length,
      craneBeams: craneBeams.length,
      midContainers: bodyList2.length,
      ribs: ribList.length,
    },
  };
}

export default createDistance;
