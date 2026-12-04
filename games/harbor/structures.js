/**
 * structures.js — procedural harbour structures for a Three.js night scene.
 *
 * All geometry is built from boxes, cylinders and thin tube/strut primitives
 * (plus two hand-made wedge prisms for the ship bow and stern).
 * No external models or textures are used.
 *
 * Usage:
 *   import { createHarborProps } from './structures.js';
 *   const props = createHarborProps({ THREE, scene, materials });
 *   // props.colliders : [{ name, min:[x,y,z], max:[x,y,z] }]
 *   // props.update(t) : drive beacons / trolley / radar (t in seconds)
 *
 * Coordinate conventions (metres):
 *   +X along the quay, +Y up, -Z out to sea.
 *   Quay apron z = -16 .. 32; water at z < -16, surface y = -1.72.
 *   Ship lies alongside at z ~ -25, bridge aft (-X), bow forward (+X).
 *   Gantry crane straddles the quay rails at z = -13 / -5.
 */

import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HALF_PI = Math.PI / 2;

export function createHarborProps({ THREE, scene, materials = {} } = {}) {
  if (!THREE) throw new Error('createHarborProps: THREE is required');
  if (!scene) throw new Error('createHarborProps: scene is required');

  const root = new THREE.Group();
  root.name = 'harbor-structures';
  scene.add(root);

  // ---------------------------------------------------------------------------
  // Materials (all MeshStandardMaterial; override any key through `materials`)
  // ---------------------------------------------------------------------------
  const std = (color, roughness, metalness, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  const DEFAULTS = {
    steel:       std(0x7d8790, 0.52, 0.72),
    steelDark:   std(0x3a4148, 0.6, 0.65),
    steelLight:  std(0x9aa6ad, 0.42, 0.7),
    paintYellow: std(0xb98b25, 0.62, 0.25),
    rust:        std(0x6b3f2a, 0.86, 0.32),
    hull:        std(0x2b3c49, 0.55, 0.42),
    hullRed:     std(0x5e2620, 0.68, 0.25),
    hullBlack:   std(0x14181c, 0.6, 0.3),
    deckGrey:    std(0x566168, 0.72, 0.35),
    white:       std(0xb9c0c3, 0.6, 0.1),
    superstructure: std(0x8e979b, 0.62, 0.15),
    windowDark:  std(0x0d151b, 0.2, 0.6),
    windowLit:   std(0x221b12, 0.35, 0.1, { emissive: 0xffc07a, emissiveIntensity: 0.95 }),
    windowCool:  std(0x121a1c, 0.35, 0.1, { emissive: 0x9fdcff, emissiveIntensity: 1.4 }),
    beacon:      std(0x2a0606, 0.4, 0.2, { emissive: 0xff1f22, emissiveIntensity: 3.4 }),
    navRed:      std(0x220406, 0.4, 0.2, { emissive: 0xff2b2b, emissiveIntensity: 2.6 }),
    navGreen:    std(0x04220d, 0.4, 0.2, { emissive: 0x39ff7a, emissiveIntensity: 2.4 }),
    lampWarm:    std(0x2a2418, 0.4, 0.2, { emissive: 0xffd08a, emissiveIntensity: 3.2 }),
    cable:       std(0x1a1c1e, 0.7, 0.5),
    rubber:      std(0x141618, 0.92, 0.05),
    wood:        std(0x8a6a45, 0.9, 0.03),
    concrete:    std(0x2c3037, 0.92, 0.04),
    trim:        std(0x2b3136, 0.62, 0.55),
    cA:          std(0x8d3b2f, 0.66, 0.34),
    cB:          std(0x2f4f66, 0.62, 0.38),
    cC:          std(0x3f5a3c, 0.7, 0.3),
    cD:          std(0x9a6a2c, 0.68, 0.3),
    cE:          std(0x5c626a, 0.58, 0.45),
    cF:          std(0x6a3148, 0.66, 0.3),
    cone:        std(0xc2501f, 0.78, 0.05),
    coneBand:    std(0xd9d9d2, 0.7, 0.02),
  };
  const M = {};
  for (const key of Object.keys(DEFAULTS)) {
    const supplied = materials && materials[key];
    M[key] = supplied && supplied.isMaterial ? supplied : DEFAULTS[key];
  }

  // ---------------------------------------------------------------------------
  // Shared geometry + helpers
  // ---------------------------------------------------------------------------
  const BOX = new THREE.BoxGeometry(1, 1, 1);
  const CYL = new THREE.CylinderGeometry(1, 1, 1, 12, 1, false);
  const geoCache = new Map();
  const boxInstBuckets = new Map(); // material -> Matrix4[]
  const cylInstBuckets = new Map(); // material -> Matrix4[]
  const _dummy = new THREE.Object3D();
  const _m = new THREE.Matrix4();

  const colliders = [];
  const addCollider = (name, x0, y0, z0, x1, y1, z1) => {
    colliders.push({
      name,
      min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)],
      max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)],
    });
  };

  function addBox(w, h, d, mat, x, y, z, opts = {}) {
    const mesh = new THREE.Mesh(BOX, mat);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    mesh.rotation.set(opts.rx || 0, opts.ry || 0, opts.rz || 0);
    mesh.castShadow = opts.cast !== false;
    mesh.receiveShadow = opts.receive !== false;
    if (opts.name) mesh.name = opts.name;
    (opts.parent || root).add(mesh);
    return mesh;
  }

  function cylGeo(rTop, rBot, h, seg) {
    const key = `${rTop.toFixed(3)}|${rBot.toFixed(3)}|${h.toFixed(3)}|${seg}`;
    if (!geoCache.has(key)) geoCache.set(key, new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, false));
    return geoCache.get(key);
  }

  function addCyl(rTop, rBot, h, seg, mat, x, y, z, opts = {}) {
    const mesh = new THREE.Mesh(cylGeo(rTop, rBot, h, seg), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(opts.rx || 0, opts.ry || 0, opts.rz || 0);
    mesh.castShadow = opts.cast !== false;
    mesh.receiveShadow = opts.receive !== false;
    (opts.parent || root).add(mesh);
    return mesh;
  }

  /** Thin cylinder between two points in root space. */
  function addStrut(a, b, r, mat, seg = 6) {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    const mesh = new THREE.Mesh(cylGeo(r, r, len, seg), mat);
    mesh.position.copy(start).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  }

  /** Thin cylinder between two points in a parent's local space. */
  function addStrutIn(parent, a, b, r, mat, seg = 6) {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    const mesh = new THREE.Mesh(cylGeo(r, r, len, seg), mat);
    mesh.position.copy(start).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /** Box-section strut between two points (cross bracing, welded frames). */
  function addBraceBox(a, b, thickness, mat, opts = {}) {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    const mesh = new THREE.Mesh(BOX, mat);
    mesh.scale.set(opts.width || thickness, len, thickness);
    mesh.position.copy(start).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    (opts.parent || root).add(mesh);
    return mesh;
  }

  // World-space instancing (for rail sleepers, yard details, ...)
  function pushInstance(bucket, mat, m) {
    if (!bucket.has(mat)) bucket.set(mat, []);
    bucket.get(mat).push(m.clone());
  }
  function instBox(mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
    _dummy.position.set(x, y, z);
    _dummy.rotation.set(rx, ry, rz);
    _dummy.scale.set(w, h, d);
    _dummy.updateMatrix();
    pushInstance(boxInstBuckets, mat, _dummy.matrix);
  }
  function instCyl(mat, r, h, x, y, z, rx = 0, ry = 0, rz = 0) {
    _dummy.position.set(x, y, z);
    _dummy.rotation.set(rx, ry, rz);
    _dummy.scale.set(r, h, r);
    _dummy.updateMatrix();
    pushInstance(cylInstBuckets, mat, _dummy.matrix);
  }
  // Local-space instancing: compose a detail matrix against an arbitrary group
  // (ship, container, cab) so baked instances follow their parent transform.
  function instBoxIn(obj, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
    obj.updateWorldMatrix(true, false);
    _dummy.position.set(x, y, z);
    _dummy.rotation.set(rx, ry, rz);
    _dummy.scale.set(w, h, d);
    _dummy.updateMatrix();
    _m.multiplyMatrices(obj.matrixWorld, _dummy.matrix);
    pushInstance(boxInstBuckets, mat, _m);
  }
  function instCylIn(obj, mat, r, h, x, y, z, rx = 0, ry = 0, rz = 0) {
    obj.updateWorldMatrix(true, false);
    _dummy.position.set(x, y, z);
    _dummy.rotation.set(rx, ry, rz);
    _dummy.scale.set(r, h, r);
    _dummy.updateMatrix();
    _m.multiplyMatrices(obj.matrixWorld, _dummy.matrix);
    pushInstance(cylInstBuckets, mat, _m);
  }

  function flushInstances() {
    for (const [mat, mats] of boxInstBuckets) {
      if (!mats.length) continue;
      const mesh = new THREE.InstancedMesh(BOX, mat, mats.length);
      for (let i = 0; i < mats.length; i++) mesh.setMatrixAt(i, mats[i]);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
    }
    for (const [mat, mats] of cylInstBuckets) {
      if (!mats.length) continue;
      const mesh = new THREE.InstancedMesh(CYL, mat, mats.length);
      for (let i = 0; i < mats.length; i++) mesh.setMatrixAt(i, mats[i]);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
    }
    boxInstBuckets.clear();
    cylInstBuckets.clear();
  }

  /** Tapered wedge prism along +X (ship bow / stern). */
  function addWedge(len, w0, w1, h, mat, x, y, z, opts = {}) {
    const hw0 = w0 / 2;
    const hw1 = w1 / 2;
    const rise = opts.rise || 0;
    const positions = new Float32Array([
      0, 0, -hw0, 0, 0, hw0, 0, h, hw0, 0, h, -hw0,
      len, 0, -hw1, len, 0, hw1, len, h + rise, hw1, len, h + rise, -hw1,
    ]);
    const idx = [
      0, 1, 2, 0, 2, 3,
      4, 6, 5, 4, 7, 6,
      0, 4, 5, 0, 5, 1,
      3, 2, 6, 3, 6, 7,
      0, 3, 7, 0, 7, 4,
      1, 5, 6, 1, 6, 2,
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = opts.ry || 0;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    (opts.parent || root).add(mesh);
    return mesh;
  }

  // ===========================================================================
  // 1. GANTRY CRANE
  // ===========================================================================
  const crane = new THREE.Group();
  crane.name = 'gantry-crane';
  root.add(crane);
  const CRANE = {
    xSpan: 9,
    zSea: -13,
    zLand: -5,
    legTop: 21.5,
    boomY: 23.2,
    boomTipZ: -37,
    boomEndZ: -1.5,
  };

  // --- rails + sleepers
  for (const z of [CRANE.zSea, CRANE.zLand]) {
    addBox(64, 0.16, 0.46, M.steelDark, 0, 0.08, z, { parent: crane, receive: false });
    addBox(64, 0.05, 0.1, M.steelLight, 0, 0.19, z, { parent: crane, receive: false });
    for (let x = -31; x <= 31; x += 1.55) {
      instBox(M.steelDark, 0.5, 0.06, 0.9, x, 0.03, z);
    }
  }

  function craneLeg(x, z, tag, ladder = false) {
    // bogie / rail clamp
    addBox(3.0, 0.55, 1.9, M.steelDark, x, 0.6, z, { parent: crane });
    addBox(2.2, 0.7, 1.5, M.steel, x, 1.05, z, { parent: crane });
    for (const dx of [-1.05, 1.05]) {
      for (const dz of [-0.62, 0.62]) {
        instCyl(M.cable, 0.26, 0.16, x + dx, 0.38, z + dz, HALF_PI, 0, 0);
      }
    }
    // main column + I-beam flanges
    addBox(1.15, 19.6, 1.15, M.steel, x, 11.65, z, { parent: crane });
    for (const dx of [-0.68, 0.68]) {
      addBox(0.2, 19.4, 1.45, M.steel, x + dx, 11.65, z, { parent: crane });
    }
    for (let y = 3.4; y < 21; y += 3.6) {
      instBox(M.steelDark, 1.55, 0.1, 1.55, x, y, z);
    }
    // hazard stripes at the base
    for (let i = 0; i < 4; i++) {
      instBox(i % 2 ? M.paintYellow : M.steelDark, 1.32, 0.25, 1.32, x, 2.2 + i * 0.27, z);
    }
    if (ladder) {
      const lx = x + 0.95;
      addBox(0.06, 18.4, 0.06, M.steelLight, lx, 11.2, z - 0.35, { parent: crane });
      addBox(0.06, 18.4, 0.06, M.steelLight, lx, 11.2, z + 0.35, { parent: crane });
      for (let y = 2.6; y < 20.4; y += 0.42) {
        instBox(M.steelLight, 0.05, 0.04, 0.72, lx, y, z);
      }
      addBox(0.8, 0.08, 0.7, M.steelLight, lx, 20.6, z, { parent: crane });
      addBox(0.05, 1.0, 0.05, M.steelLight, lx, 21.1, z - 0.35, { parent: crane });
      addBox(0.05, 1.0, 0.05, M.steelLight, lx, 21.1, z + 0.35, { parent: crane });
    }
    addCollider(`crane-leg-${tag}`, x - 1.55, 0, z - 1.05, x + 1.55, 21.6, z + 1.05);
  }

  craneLeg(-CRANE.xSpan, CRANE.zSea, 'seaA', true);
  craneLeg(CRANE.xSpan, CRANE.zSea, 'seaB');
  craneLeg(-CRANE.xSpan, CRANE.zLand, 'landA');
  craneLeg(CRANE.xSpan, CRANE.zLand, 'landB');

  // --- portal frames with X bracing (both sides and both ends)
  for (const z of [CRANE.zSea, CRANE.zLand]) {
    addBox(20.2, 0.9, 1.15, M.steel, 0, CRANE.legTop, z, { parent: crane });
    addBox(20.2, 0.7, 0.8, M.steel, 0, 11.0, z, { parent: crane });
    addBraceBox([-CRANE.xSpan, 1.9, z], [CRANE.xSpan, 20.9, z], 0.22, M.steelDark);
    addBraceBox([CRANE.xSpan, 1.9, z], [-CRANE.xSpan, 20.9, z], 0.22, M.steelDark);
  }
  for (const x of [-CRANE.xSpan, CRANE.xSpan]) {
    addBox(1.15, 0.9, 9.6, M.steel, x, CRANE.legTop, -9, { parent: crane });
    addBox(0.8, 0.7, 9.4, M.steel, x, 11.0, -9, { parent: crane });
    addBraceBox([x, 1.9, CRANE.zSea], [x, 20.9, CRANE.zLand], 0.22, M.steelDark);
    addBraceBox([x, 1.9, CRANE.zLand], [x, 20.9, CRANE.zSea], 0.22, M.steelDark);
  }
  // top frame ring + boom support pedestals
  addBox(19.4, 0.8, 1.0, M.steel, 0, 21.9, CRANE.zSea, { parent: crane });
  addBox(19.4, 0.8, 1.0, M.steel, 0, 21.9, CRANE.zLand, { parent: crane });
  for (const x of [-CRANE.xSpan, CRANE.xSpan]) {
    addBox(1.0, 0.8, 9.2, M.steel, x, 21.9, -9, { parent: crane });
  }
  for (const x of [-2.6, 2.6]) {
    addBox(1.5, 2.3, 1.6, M.steelDark, x, 22.35, -8.2, { parent: crane });
    addBox(1.9, 0.3, 2.0, M.steel, x, 23.5, -8.2, { parent: crane });
  }

  // --- boom: two plate girders out over the ship
  const boomLen = CRANE.boomEndZ - CRANE.boomTipZ;
  const boomMidZ = (CRANE.boomTipZ + CRANE.boomEndZ) / 2;
  for (const x of [-2.6, 2.6]) {
    addBox(1.05, 1.7, boomLen, M.steel, x, CRANE.boomY, boomMidZ, { parent: crane });
    addBox(1.5, 0.28, boomLen, M.steelLight, x, CRANE.boomY - 0.92, boomMidZ, { parent: crane });
    addBox(0.25, 0.55, boomLen, M.steelDark, x, CRANE.boomY + 0.72, boomMidZ, { parent: crane });
    for (let z = CRANE.boomTipZ + 1.2; z < CRANE.boomEndZ - 0.5; z += 1.55) {
      instBox(M.steelDark, 1.14, 1.35, 0.14, x, CRANE.boomY, z);
      instBox(M.steelLight, 0.16, 0.12, 1.4, x, CRANE.boomY - 0.3, z);
    }
  }
  // cross ties + lower lattice
  for (let z = CRANE.boomTipZ + 1.0; z < CRANE.boomEndZ - 0.5; z += 2.2) {
    addBox(6.4, 0.34, 0.3, M.steelDark, 0, CRANE.boomY - 0.85, z, { parent: crane });
    addBox(6.2, 0.16, 0.14, M.steelLight, 0, CRANE.boomY - 1.45, z, { parent: crane });
    // short gusset plates tying the bottom chords to the cross ties
    addBraceBox([-2.6, CRANE.boomY - 0.95, z], [-1.9, CRANE.boomY - 0.55, z], 0.12, M.steelDark);
    addBraceBox([2.6, CRANE.boomY - 0.95, z], [1.9, CRANE.boomY - 0.55, z], 0.12, M.steelDark);
  }
  // boom tip bumper + walkway handrails
  addBox(6.8, 0.5, 0.5, M.paintYellow, 0, CRANE.boomY - 0.7, CRANE.boomTipZ - 0.1, { parent: crane });
  for (const side of [-1, 1]) {
    const x = side * 3.75;
    addBox(0.1, 0.1, boomLen - 1.5, M.steelLight, x, CRANE.boomY + 1.15, boomMidZ, { parent: crane });
    for (let z = CRANE.boomTipZ + 1.5; z < CRANE.boomEndZ - 1; z += 2.4) {
      instBox(M.steelLight, 0.08, 1.05, 0.08, x, CRANE.boomY + 0.62, z);
    }
  }

  // --- A-frame + tension stays
  const apex = { x: 0, y: 30.4, z: -9.2 };
  for (const x of [-7.2, 7.2]) {
    addBraceBox([x, 21.9, -9.2], [apex.x, apex.y, apex.z], 0.55, M.steel);
    addBraceBox([x * 0.45, 22.6, -9.2], [apex.x, apex.y - 0.4, apex.z], 0.24, M.steelDark);
  }
  addBox(4.6, 0.5, 0.6, M.steel, 0, 28.6, -9.2, { parent: crane });
  addStrut([0, 30.1, -9.2], [0, 23.6, -34.5], 0.16, M.steelDark, 6);
  addStrut([-3.2, 29.6, -9.2], [-3.6, 23.8, -22], 0.1, M.steelDark, 6);
  addStrut([3.2, 29.6, -9.2], [3.6, 23.8, -22], 0.1, M.steelDark, 6);
  addStrut([-3.6, 28.8, -8.9], [-3.4, 22.4, -2.2], 0.11, M.steelDark, 6);
  addStrut([3.6, 28.8, -8.9], [3.4, 22.4, -2.2], 0.11, M.steelDark, 6);

  // --- machinery house, landside (clear of the boom envelope)
  addBox(7.2, 3.6, 5.0, M.steelDark, 0, 24.7, 2.6, { parent: crane });
  addBox(7.6, 0.35, 5.4, M.steelLight, 0, 26.65, 2.6, { parent: crane });
  addBox(1.4, 1.9, 0.12, M.steel, -2.2, 24.2, 5.16, { parent: crane });
  addBox(0.5, 0.18, 0.08, M.steelLight, -2.2, 24.1, 5.24, { parent: crane });
  for (let i = 0; i < 5; i++) {
    instBox(M.steelLight, 0.1, 1.4, 0.05, -1.2 + i * 0.22, 24.9, 5.14);
  }
  for (let i = 0; i < 4; i++) {
    instBox(M.steelLight, 1.5, 0.08, 0.06, 3.0, 23.9 + i * 0.4, 5.12);
  }
  // cable drums inside the open front
  addCyl(0.9, 0.9, 1.4, 14, M.steelDark, -1.7, 24.1, 3.4, { parent: crane, rx: HALF_PI });
  addCyl(0.9, 0.9, 1.4, 14, M.steelDark, 1.7, 24.1, 3.4, { parent: crane, rx: HALF_PI });
  // counterweight
  addBox(5.6, 2.2, 2.2, M.concrete, 0, 22.9, 4.1, { parent: crane });
  addBox(5.8, 0.2, 2.4, M.steelDark, 0, 24.1, 4.1, { parent: crane });
  // roof vents
  for (const x of [-2.2, 0, 2.2]) {
    addCyl(0.42, 0.42, 0.5, 10, M.steel, x, 27.05, 2.6, { parent: crane });
    addCyl(0.52, 0.52, 0.1, 10, M.steelDark, x, 27.34, 2.6, { parent: crane });
  }
  // machinery-house beacon mast
  addCyl(0.06, 0.06, 2.2, 6, M.steelLight, 3.1, 27.5, 2.6, { parent: crane });
  addCyl(0.16, 0.2, 0.16, 10, M.beacon, 3.1, 28.68, 2.6, { parent: crane, cast: false });

  // --- trolley + operator cab + hoist
  const trolley = new THREE.Group();
  trolley.position.set(0, 0, -25);
  trolley.userData.dynamic = true; // rides the crane; never merged
  crane.add(trolley);

  const trolleyBody = new THREE.Group();
  trolley.add(trolleyBody);
  addBox(4.0, 1.0, 4.2, M.steelDark, 0, 22.0, 0, { parent: trolleyBody });
  addBox(4.4, 0.25, 4.5, M.steel, 0, 22.55, 0, { parent: trolleyBody });
  for (const dx of [-1.55, 1.55]) {
    for (const dz of [-1.5, 1.5]) {
      addCyl(0.3, 0.3, 0.2, 12, M.cable, dx, 22.72, dz, { parent: trolleyBody, rz: HALF_PI });
    }
  }
  for (const dz of [-2.3, 2.3]) {
    addBox(3.2, 0.4, 0.35, M.paintYellow, 0, 21.55, dz, { parent: trolleyBody });
  }
  for (const dx of [-1.2, 1.2]) {
    addBox(0.55, 0.2, 0.35, M.steelDark, dx, 21.4, -1.85, { parent: trolleyBody });
    addBox(0.42, 0.06, 0.28, M.lampWarm, dx, 21.28, -1.85, { parent: trolleyBody, cast: false });
  }

  const cab = new THREE.Group();
  cab.position.set(3.3, 19.55, 0.2);
  trolley.add(cab);
  addBox(2.1, 2.25, 2.4, M.paintYellow, 0, 0, 0, { parent: cab });
  addBox(1.6, 0.12, 1.9, M.steelDark, 0, 1.18, 0, { parent: cab });
  // window frames + glass (front / side / side)
  addBox(0.08, 1.05, 1.95, M.windowDark, -1.0, 0.32, 0, { parent: cab });
  addBox(0.05, 0.9, 1.75, M.windowLit, -1.055, 0.34, 0, { parent: cab, cast: false });
  addBox(1.75, 0.95, 0.06, M.windowDark, 0, 0.34, -1.14, { parent: cab });
  addBox(1.55, 0.8, 0.04, M.windowLit, 0, 0.36, -1.18, { parent: cab, cast: false });
  addBox(1.75, 0.95, 0.06, M.windowDark, 0, 0.34, 1.14, { parent: cab });
  addBox(1.55, 0.8, 0.04, M.windowLit, 0, 0.36, 1.18, { parent: cab, cast: false });
  for (const dz of [-0.5, 0, 0.5]) {
    addBox(0.09, 1.0, 0.08, M.steelDark, -1.03, 0.34, dz, { parent: cab });
  }
  addCyl(0.13, 0.16, 0.18, 8, M.beacon, 0.55, 1.22, 0.7, { parent: cab, cast: false });
  for (const [rx, rz] of [[-0.9, -1.1], [0.9, -1.1], [-0.9, 1.1], [0.9, 1.1]]) {
    addBox(0.05, 0.55, 0.05, M.steelLight, rx, 1.4, rz, { parent: cab });
  }
  addBox(1.9, 0.05, 0.05, M.steelLight, 0, 1.66, -1.1, { parent: cab });
  addBox(1.9, 0.05, 0.05, M.steelLight, 0, 1.66, 1.1, { parent: cab });
  // support brackets tying the cab to the trolley frame
  addBox(0.14, 2.5, 0.14, M.steel, 2.35, 19.55, -0.95, { parent: trolley });
  addBox(0.14, 2.5, 0.14, M.steel, 2.35, 19.55, 1.35, { parent: trolley });
  addBox(1.5, 0.14, 0.14, M.steel, 2.9, 20.72, -0.95, { parent: trolley });
  addBox(1.5, 0.14, 0.14, M.steel, 2.9, 20.72, 1.35, { parent: trolley });
  addBox(0.08, 1.3, 0.08, M.steelLight, 3.3, 17.7, 1.15, { parent: trolley });
  addBox(0.08, 1.3, 0.08, M.steelLight, 3.3, 17.7, -0.75, { parent: trolley });
  for (let i = 0; i < 5; i++) {
    addBox(0.06, 0.05, 1.9, M.steelLight, 3.3, 17.3 + i * 0.28, 0.2, { parent: trolley });
  }

  const hoist = new THREE.Group();
  trolley.add(hoist);
  addCyl(0.42, 0.42, 0.9, 14, M.steelDark, 0, 21.4, 0, { parent: hoist, rx: HALF_PI });
  addBox(0.2, 0.25, 2.8, M.steel, 1.7, 21.15, 0, { parent: hoist });
  const spreaderY = 11.7;
  const cableTop = 21.2;
  for (const [dx, dz] of [[-1.15, -0.95], [1.15, -0.95], [-1.15, 0.95], [1.15, 0.95]]) {
    addStrutIn(hoist, [dx, cableTop, dz], [dx * 0.72, spreaderY + 0.15, dz * 0.72], 0.055, M.cable, 5);
  }
  addBox(6.5, 0.32, 0.55, M.paintYellow, 0, spreaderY, 0, { parent: hoist });
  addBox(6.5, 0.12, 1.9, M.steelDark, 0, spreaderY - 0.2, 0, { parent: hoist });
  for (const dx of [-3.05, 3.05]) {
    for (const dz of [-0.75, 0.75]) {
      addBox(0.22, 0.28, 0.22, M.steelLight, dx, spreaderY - 0.28, dz, { parent: hoist });
    }
  }
  // a 20 ft box riding the spreader (simple shell + framing so it travels with the trolley)
  {
    const lift = new THREE.Group();
    lift.position.set(0, spreaderY - 2.62, 0);
    hoist.add(lift);
    const lmat = M.cA;
    addBox(5.86, 2.26, 2.3, lmat, 0, 1.18, 0, { parent: lift });
    addBox(6.06, 0.14, 2.42, M.trim, 0, 0.09, 0, { parent: lift });
    addBox(6.06, 0.14, 2.42, M.trim, 0, 2.3, 0, { parent: lift });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addBox(0.17, 2.4, 0.17, M.trim, sx * 2.92, 1.2, sz * 1.13, { parent: lift });
      }
    }
    for (const sz of [-1, 1]) {
      for (let i = 0; i < 8; i++) {
        addBox(0.1, 1.9, 0.05, lmat, -2.55 + i * 0.73, 1.2, sz * 1.16, { parent: lift });
      }
    }
    for (const sz of [-1, 1]) {
      addBox(0.06, 1.95, 1.02, M.trim, 3.0, 1.2, sz * 0.58, { parent: lift });
    }
    for (const sz of [-0.55, 0.55]) {
      addBox(0.07, 1.9, 0.07, M.steelLight, 3.04, 1.2, sz, { parent: lift });
    }
    for (const dz of [-0.75, 0.75]) {
      addBox(0.1, 0.16, 0.3, M.steelLight, 3.06, 1.55, dz, { parent: lift });
    }
    for (let i = 0; i < 5; i++) {
      addBox(0.1, 0.04, 2.2, lmat, -2.2 + i * 1.1, 2.33, 0, { parent: lift });
    }
  }

  // beacon on the A-frame apex (pulsing)
  addCyl(0.3, 0.34, 0.1, 10, M.steelDark, 0, 30.5, -9.2, { parent: crane });
  const beaconMesh = addCyl(0.25, 0.3, 0.36, 12, M.beacon, 0, 30.72, -9.2, { parent: crane, cast: false });
  // aircraft-warning light on the boom tip
  addCyl(0.09, 0.11, 0.5, 8, M.steelDark, 0, 24.3, -36.6, { parent: crane });
  addCyl(0.14, 0.16, 0.18, 8, M.beacon, 0, 24.6, -36.6, { parent: crane, cast: false });
  const beaconLight = new THREE.PointLight(0xff2020, 0, 26, 2);
  beaconLight.position.set(0, 30.7, -9.2);
  crane.add(beaconLight);

  // container colour palette + deterministic jitter (shared by ship + yard)
  const containerPalette = [M.cA, M.cB, M.cC, M.cD, M.cE, M.cF];
  let rngState = 0x2f6e2b1;
  const rnd = () => {
    rngState ^= rngState << 13; rngState ^= rngState >>> 17; rngState ^= rngState << 5;
    return ((rngState >>> 0) % 1000) / 1000;
  };

  // ===========================================================================
  // 2. CONTAINER SHIP
  // ===========================================================================
  const ship = new THREE.Group();
  ship.name = 'container-ship';
  ship.position.set(4, 0, -25);
  root.add(ship);

  const hullW = 9.4;
  const deckY = 3.0;
  const hullH = 4.9;
  const hullY0 = -1.9;

  // main hull: local x -18 .. 26
  addBox(44, hullH, hullW, M.hull, 4, hullY0 + hullH / 2, 0, { parent: ship });
  addBox(44, 0.7, hullW - 1.2, M.hullBlack, 4, hullY0 + 0.35, 0, { parent: ship });
  // bow wedge, local x 26 .. 34.5
  addWedge(8.5, hullW, 1.0, hullH, M.hull, 26, hullY0, 0, { parent: ship, rise: 0.35 });
  // stern wedge: local x -18 .. -21, mirrored
  const stern = new THREE.Group();
  stern.rotation.y = Math.PI;
  stern.position.set(-18, 0, 0);
  ship.add(stern);
  addWedge(3.0, hullW, 7.2, hullH, M.hull, 0, hullY0, 0, { parent: stern });

  // hull bands (slightly proud of the plating)
  for (const z of [-hullW / 2 - 0.02, hullW / 2 + 0.02]) {
    addBox(44.2, 0.6, 0.08, M.hullBlack, 4, -0.85, z, { parent: ship });
    addBox(43.8, 0.72, 0.06, M.hullRed, 4, 0.05, z, { parent: ship });
    addBox(43.6, 0.1, 0.05, M.white, 4, 1.55, z, { parent: ship });
    // longitudinal weld seams
    for (const y of [-0.25, 0.55, 1.15, 2.1, 2.6]) {
      addBox(42.5, 0.025, 0.035, M.hullBlack, 4, y, z + Math.sign(z) * 0.005, { parent: ship, cast: false });
    }
  }

  // bulwark along both deck edges
  for (const z of [-hullW / 2 + 0.07, hullW / 2 - 0.07]) {
    addBox(43.6, 1.05, 0.1, M.hull, 4, deckY + 0.5, z, { parent: ship });
    addBox(43.6, 0.09, 0.16, M.steelLight, 4, deckY + 1.02, z, { parent: ship });
    for (let x = -17; x < 26; x += 1.8) {
      instBoxIn(ship, M.steelDark, 0.07, 0.95, 0.13, x, deckY + 0.48, z);
    }
  }
  // angled bow bulwark
  addBraceBox([26.4, deckY + 0.5, -4.6], [33.6, deckY + 0.5, -0.9], 0.12, M.hull, { parent: ship });
  addBraceBox([26.4, deckY + 0.5, 4.6], [33.6, deckY + 0.5, 0.9], 0.12, M.hull, { parent: ship });
  addBox(0.15, 1.05, 1.9, M.hull, 34.0, deckY + 0.5, 0, { parent: ship });

  // deck plating + hatches
  addBox(43.8, 0.22, hullW - 0.5, M.deckGrey, 4, deckY, 0, { parent: ship });
  addBox(3.4, 0.5, 7.6, M.deckGrey, 24.6, deckY + 0.2, 0, { parent: ship });
  addBox(2.0, 0.35, 7.8, M.steelDark, 22.9, deckY + 0.6, 0, { parent: ship });
  for (let i = 0; i < 5; i++) {
    const hx = 4 - 3 + i * 5.2;
    addBox(4.8, 0.55, 5.6, M.steelDark, hx, deckY + 0.3, 0, { parent: ship });
    addBox(4.8, 0.14, 5.9, M.deckGrey, hx, deckY + 0.62, 0, { parent: ship });
    for (let j = 0; j < 7; j++) {
      instBoxIn(ship, M.steelLight, 0.12, 0.08, 5.7, hx - 2.1 + j * 0.7, deckY + 0.7, 0);
    }
  }

  // deck containers forward of the accommodation
  const shipBoxes = [
    { x: 8.2, z: -2.6, h: 1, col: M.cA },
    { x: 14.4, z: -2.6, h: 2, col: M.cB },
    { x: 8.2, z: 2.6, h: 2, col: M.cD },
    { x: 14.4, z: 2.6, h: 1, col: M.cC },
    { x: 20.2, z: -2.4, h: 1, col: M.cE },
  ];
  for (const b of shipBoxes) {
    for (let level = 0; level < b.h; level++) {
      makeContainer({
        x: b.x, y: deckY + 0.72 + level * 2.44, z: b.z,
        len: 6.06, hei: 2.44, wid: 2.44, colorMat: b.col, parent: ship,
      });
    }
  }

  // accommodation block (aft)
  const acc = new THREE.Group();
  acc.position.set(-12.2, 0, 0);
  ship.add(acc);
  const WHITE = M.superstructure;
  addBox(7.6, 3.0, 7.8, WHITE, 0, deckY + 1.6, 0, { parent: acc });
  addBox(7.2, 3.0, 7.2, WHITE, 0, deckY + 4.6, 0, { parent: acc });
  addBox(7.0, 2.7, 6.9, WHITE, 0, deckY + 7.4, 0, { parent: acc });
  addBox(5.4, 2.5, 10.6, WHITE, 0.4, deckY + 10.0, 0, { parent: acc });
  addBox(5.8, 0.25, 11.0, M.steelLight, 0.4, deckY + 11.3, 0, { parent: acc });
  for (const z of [-5.3, 5.3]) {
    addBox(4.8, 0.15, 0.15, M.steelLight, 0.4, deckY + 10.9, z, { parent: acc });
    addBox(0.12, 1.1, 0.12, M.steelLight, 2.6, deckY + 10.4, z, { parent: acc, cast: false });
  }
  // forward window strips per tier
  for (const [wx, y, count, len, bright] of [
    [3.85, deckY + 2.1, 9, 6.9, 0],
    [3.65, deckY + 5.1, 9, 6.4, 0],
    [3.55, deckY + 7.9, 7, 6.2, 1],
    [3.15, deckY + 10.1, 8, 4.8, 1],
  ]) {
    addBox(0.06, 0.85, len, M.windowDark, wx, y, 0, { parent: acc });
    for (let i = 0; i < count; i++) {
      const z = -len / 2 + (len / (count - 1)) * i;
      const lit = bright && i % 3 !== 1;
      addBox(0.04, 0.56, len / count - 0.14, lit ? M.windowLit : M.windowCool,
        wx + 0.045, y, z, { parent: acc, cast: false });
    }
  }
  // side window bands
  for (const z of [-3.75, 3.75]) {
    for (const [y, lit] of [[deckY + 2.1, 1], [deckY + 5.1, 0], [deckY + 7.9, 1]]) {
      addBox(6.0, 0.75, 0.05, M.windowDark, 0, y, z, { parent: acc });
      for (let i = 0; i < 8; i++) {
        addBox(0.58, 0.5, 0.03, lit && i % 2 === 0 ? M.windowLit : M.windowCool,
          -2.55 + i * 0.73, y, z + Math.sign(z) * 0.035, { parent: acc, cast: false });
      }
    }
  }
  // bridge wrap windows
  for (const z of [-5.28, 5.28]) {
    addBox(5.0, 0.9, 0.06, M.windowDark, 0.4, deckY + 10.3, z, { parent: acc });
    addBox(4.7, 0.7, 0.03, M.windowLit, 0.4, deckY + 10.3, z + Math.sign(z) * 0.04, { parent: acc, cast: false });
  }
  // doors, vents, antennas
  addBox(0.9, 1.9, 0.08, M.steelDark, 2.6, deckY + 1.15, 3.85, { parent: acc });
  addBox(0.7, 0.1, 0.04, M.lampWarm, 2.6, deckY + 2.2, 3.95, { parent: acc, cast: false });
  for (const z of [-2.2, 2.2]) {
    addCyl(0.35, 0.35, 0.5, 8, M.steel, -2.8, deckY + 11.7, z, { parent: acc });
  }
  addCyl(0.06, 0.06, 3.2, 6, M.steelLight, -1.6, deckY + 13.0, -1.8, { parent: acc });
  addCyl(0.1, 0.1, 0.12, 8, M.navRed, -1.6, deckY + 14.65, -1.8, { parent: acc, cast: false });
  addCyl(0.06, 0.06, 2.2, 6, M.steelLight, -1.6, deckY + 12.5, 1.8, { parent: acc });

  // radar mast (bar rotates in update)
  addCyl(0.09, 0.12, 4.2, 8, M.steelLight, -0.4, deckY + 13.4, 0, { parent: acc });
  const radar = new THREE.Group();
  radar.position.set(-0.4, deckY + 15.2, 0);
  radar.userData.dynamic = true; // rotates in update()
  acc.add(radar);
  addBox(3.4, 0.14, 0.3, M.steelLight, 0, 0, 0, { parent: radar });
  addBox(0.5, 0.24, 0.24, M.steelDark, 0, -0.2, 0, { parent: radar });
  addCyl(0.06, 0.06, 0.4, 6, M.steelLight, 0, 0.25, 0, { parent: radar });

  // funnel
  addBox(3.0, 2.4, 2.4, WHITE, -0.2, deckY + 12.1, 0, { parent: acc });
  const funnel = new THREE.Group();
  funnel.position.set(-0.2, deckY + 13.3, 0);
  acc.add(funnel);
  addBox(2.4, 4.3, 1.9, M.steelDark, 0, 0, 0, { parent: funnel });
  addBox(2.5, 0.55, 2.0, M.hullBlack, 0, 1.85, 0, { parent: funnel });
  addBox(2.45, 0.3, 1.95, M.paintYellow, 0, -0.4, 0, { parent: funnel });
  addCyl(0.5, 0.62, 0.5, 10, M.hullBlack, 0, 2.35, 0, { parent: funnel });
  // company stripe wrapping the funnel
  for (const z of [-0.96, 0.96]) {
    addBox(2.25, 0.42, 0.04, M.white, 0, 0.55, z, { parent: funnel, cast: false });
    addBox(2.25, 0.1, 0.05, M.hullRed, 0, 0.31, z, { parent: funnel, cast: false });
  }
  addBox(0.04, 0.42, 1.8, M.white, 1.21, 0.55, 0, { parent: funnel, cast: false });
  addBox(0.04, 0.42, 1.8, M.white, -1.21, 0.55, 0, { parent: funnel, cast: false });

  // nav lights on bridge wings
  addCyl(0.1, 0.1, 0.16, 8, M.navRed, 2.8, deckY + 10.95, -5.1, { parent: acc, cast: false });
  addCyl(0.1, 0.1, 0.16, 8, M.navGreen, 2.8, deckY + 10.95, 5.1, { parent: acc, cast: false });

  // foremast + working lights
  addCyl(0.1, 0.16, 8.0, 8, M.steelLight, 24.4, deckY + 4.2, 0, { parent: ship });
  addBox(3.2, 0.16, 0.16, M.steelLight, 24.4, deckY + 6.4, 0, { parent: ship });
  addCyl(0.09, 0.09, 0.16, 8, M.lampWarm, 24.4, deckY + 8.25, 0, { parent: ship, cast: false });
  addCyl(0.07, 0.07, 0.5, 6, M.steelLight, 23.0, deckY + 3.4, -3.2, { parent: ship });
  addBox(0.3, 0.16, 0.2, M.lampWarm, 23.0, deckY + 3.7, -3.2, { parent: ship, cast: false });

  // anchors + hawse + windlass
  for (const z of [-3.4, 3.4]) {
    addCyl(0.55, 0.55, 0.7, 10, M.hullBlack, 28.6, -0.2, z, { parent: ship, rz: 0.25 });
    addBox(1.1, 1.5, 0.35, M.hullBlack, 29.5, -0.3, z * 0.97, { parent: ship, rz: 0.18 });
    addBox(0.9, 0.2, 0.5, M.steelDark, 29.5, 0.35, z * 0.97, { parent: ship });
  }
  addCyl(0.35, 0.35, 1.6, 10, M.steelDark, 25.8, deckY + 0.6, 0, { parent: ship, rz: HALF_PI });

  // forecastle railing following the bow taper
  for (const side of [-1, 1]) {
    let prev = null;
    for (let i = 0; i <= 6; i++) {
      const s = i / 6;
      const px = 26.2 + s * 7.0;
      const pz = side * (4.35 - s * 4.05);
      instBoxIn(ship, M.steelLight, 0.05, 1.0, 0.05, px, deckY + 0.7, pz);
      if (prev) {
        addBraceBox([prev[0], deckY + 1.15, prev[1]], [px, deckY + 1.15, pz], 0.06, M.steelLight, { parent: ship });
        addBraceBox([prev[0], deckY + 0.75, prev[1]], [px, deckY + 0.75, pz], 0.05, M.steelLight, { parent: ship });
      }
      prev = [px, pz];
    }
  }

  // deck bollards
  for (const [bx, bz] of [[-16.8, -3.1], [-16.8, 3.1], [23.6, -3.4], [23.6, 3.4]]) {
    addCyl(0.22, 0.26, 0.85, 8, M.steelDark, bx, deckY + 0.7, bz, { parent: ship });
    addCyl(0.34, 0.34, 0.15, 8, M.steelDark, bx, deckY + 1.2, bz, { parent: ship });
  }

  // pneumatic fenders on the near side (toward the quay)
  for (const x of [-14, 0, 14]) {
    addCyl(0.55, 0.55, 2.2, 10, M.rubber, x, -0.4, hullW / 2 + 0.45, { parent: ship });
    addBox(0.1, 1.4, 0.1, M.rubber, x, 0.2, hullW / 2 + 0.35, { parent: ship });
  }

  // mooring lines to quay bollards (world space; ship is unrotated)
  addStrut([4 - 16.8, deckY + 0.6, -25 - 3.1], [-14, 0.5, -14.9], 0.045, M.cable, 5);
  addStrut([4 - 16.8, deckY + 0.6, -25 + 3.1], [-12, 0.5, -14.9], 0.045, M.cable, 5);
  addStrut([4 + 23.6, deckY + 0.6, -25 - 3.4], [23, 0.5, -14.9], 0.045, M.cable, 5);
  addStrut([4 + 23.6, deckY + 0.6, -25 + 3.4], [25, 0.5, -14.9], 0.045, M.cable, 5);

  // draft marks at the bow
  for (let i = 0; i < 6; i++) {
    instBoxIn(ship, M.white, 0.35, 0.1, 0.03, 30.6 - i * 0.5, -1.6 + i * 0.38, -hullW / 2 - 0.06);
  }

  addCollider('ship-hull', 4 - 21, -2.0, -25 - hullW / 2, 4 + 34.5, deckY + 0.3, -25 + hullW / 2);
  addCollider('ship-superstructure', 4 - 16.4, 0, -25 - 5.4, 4 - 7.7, 15.4, -25 + 5.4);

  // ===========================================================================
  // 3. CONTAINER YARD (quay stacks)
  // ===========================================================================
  /**
   * Container with corner castings, corner posts, corrugated ribs, roof ridges,
   * a ribbed door end with locking bars and grab handles. Details are instanced
   * in the container's own local space so parents (ship/hoist) stay valid.
   */
  function makeContainer({ x, y, z, len = 6.06, hei = 2.59, wid = 2.44, colorMat, parent = root }) {
    const bodyMat = colorMat || containerPalette[0];
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);

    // shell + top/bottom rails
    addBox(len - 0.26, hei - 0.2, wid - 0.14, bodyMat, 0, hei / 2, 0, { parent: g });
    addBox(len + 0.02, 0.14, wid + 0.02, M.trim, 0, 0.07, 0, { parent: g });
    addBox(len + 0.02, 0.16, wid + 0.02, M.trim, 0, hei - 0.08, 0, { parent: g });

    // corner posts + castings
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        instBoxIn(g, M.trim, 0.18, hei, 0.18, sx * (len / 2 - 0.09), hei / 2, sz * (wid / 2 - 0.09));
        for (const sy of [0, 1]) {
          instBoxIn(g, M.trim, 0.34, 0.26, 0.32,
            sx * (len / 2 - 0.13), sy ? hei - 0.13 : 0.13, sz * (wid / 2 - 0.13));
        }
      }
    }

    // corrugated side ribs + roof ridges
    const nRibs = Math.max(6, Math.floor((len - 0.9) / 0.33));
    for (const sz of [-1, 1]) {
      for (let i = 0; i <= nRibs; i++) {
        const rx = -len / 2 + 0.5 + (i * (len - 1.0)) / nRibs;
        instBoxIn(g, bodyMat, 0.1, hei - 0.62, 0.06, rx, hei / 2, sz * (wid / 2));
      }
    }
    for (let i = 0; i <= nRibs; i++) {
      const rx = -len / 2 + 0.5 + (i * (len - 1.0)) / nRibs;
      instBoxIn(g, bodyMat, 0.09, 0.05, wid - 0.4, rx, hei + 0.005, 0);
    }

    // door end (+X): twin panels, locking bars, handles
    const dx = len / 2 + 0.02;
    addBox(0.07, hei - 0.34, wid / 2 - 0.22, M.trim, dx, hei / 2, -wid / 4, { parent: g });
    addBox(0.07, hei - 0.34, wid / 2 - 0.22, M.trim, dx, hei / 2, wid / 4, { parent: g });
    for (const zz of [-wid / 2 + 0.2, -wid / 4 + 0.12, wid / 4 - 0.12, wid / 2 - 0.2]) {
      instCylIn(g, M.steelLight, 0.032, hei - 0.5, dx + 0.08, hei / 2, zz);
    }
    for (const zz of [-wid / 4, wid / 4]) {
      instBoxIn(g, M.steelLight, 0.1, 0.1, 0.3, dx + 0.1, hei * 0.62, zz);
    }
    instBoxIn(g, M.trim, 0.06, 0.3, wid - 0.3, dx + 0.02, hei / 2, 0);

    // door end ribs (vertical, between locking bars)
    for (let i = 0; i < 4; i++) {
      instBoxIn(g, M.trim, 0.02, hei - 0.7, 0.05, dx + 0.06, hei / 2, -wid / 2 + 0.45 + i * 0.34);
      instBoxIn(g, M.trim, 0.02, hei - 0.7, 0.05, dx + 0.06, hei / 2, wid / 2 - 0.45 - i * 0.34);
    }

    // small stencil plate on the door end
    instBoxIn(g, M.white, 0.015, 0.18, 0.5, dx + 0.095, hei * 0.8, -wid / 4);
    return g;
  }

  // yard rows, 1–2 high with jitter and mixed 20ft / 40ft lengths
  const rows = [
    { z: 3.6, count: 7, len: 6.06, startX: -20.5, gap: 0.55 },
    { z: 6.9, count: 4, len: 12.19, startX: -21.0, gap: 0.7 },
    { z: 10.1, count: 7, len: 6.06, startX: -20.4, gap: 0.5 },
    { z: 13.4, count: 4, len: 12.19, startX: -21.0, gap: 0.8 },
  ];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let i = 0; i < row.count; i++) {
      const len = row.len;
      const x = row.startX + i * (len + row.gap) + (rnd() - 0.5) * 0.18;
      const z = row.z + (rnd() - 0.5) * 0.22;
      const levels = (r + i) % 3 === 0 ? 2 : 1;
      let top = 0;
      for (let lv = 0; lv < levels; lv++) {
        const y = 0.02 + lv * 2.59;
        const jitter = lv === 0 ? 0 : (rnd() - 0.5) * 0.22;
        makeContainer({
          x: x + jitter, y, z: z + (lv ? (rnd() - 0.5) * 0.18 : 0),
          len, hei: 2.59, wid: 2.44,
          colorMat: containerPalette[(r * 3 + i * 2 + lv + 1) % containerPalette.length],
          tag: 'yard',
        });
        top = y + 2.59;
      }
      addCollider(`container-${r}-${i}`, x - len / 2 - 0.1, 0, z - 1.35, x + len / 2 + 0.1, top, z + 1.35);
    }
  }

  // loose container staged near the crane
  makeContainer({ x: -0.6, y: 0.02, z: 18.4, len: 6.06, colorMat: M.cD });
  addCollider('container-staged', -3.7, 0, 17.2, 2.5, 2.6, 19.6);

  // ===========================================================================
  // 4. SMALL PROPS
  // ===========================================================================
  function bollard(x, z, parent = root, y0 = 0.02) {
    addCyl(0.5, 0.6, 0.18, 10, M.steelDark, x, y0 + 0.09, z, { parent });
    addCyl(0.27, 0.34, 0.88, 10, M.steelDark, x, y0 + 0.55, z, { parent });
    addCyl(0.4, 0.4, 0.2, 10, M.steel, x, y0 + 1.0, z, { parent });
    addCyl(0.12, 0.12, 0.5, 8, M.steel, x, y0 + 1.18, z, { parent, rz: HALF_PI });
    addCyl(0.12, 0.12, 0.3, 8, M.steel, x, y0 + 1.18, z, { parent });
    addCollider('quay-bollard', x - 0.55, 0, z - 0.55, x + 0.55, 1.3, z + 0.55);
  }
  for (let x = -30; x <= 30; x += 8.5) bollard(x, -15.0);
  bollard(10.5, -15.0);

  // cable reels
  function cableReel(x, z, ry = 0) {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = ry;
    root.add(g);
    addBox(2.2, 0.18, 0.5, M.steelDark, 0, 0.09, 0, { parent: g });
    addBox(2.2, 0.18, 0.5, M.steelDark, 0, 0.09, 1.5, { parent: g });
    for (const dz of [0.15, 1.35]) {
      addBox(0.2, 1.0, 0.35, M.steelDark, -0.85, 0.7, dz, { parent: g });
      addBox(0.2, 1.0, 0.35, M.steelDark, 0.85, 0.7, dz, { parent: g });
    }
    addCyl(1.5, 1.5, 0.14, 18, M.wood, 0, 1.55, 0.38, { parent: g, rx: HALF_PI });
    addCyl(1.5, 1.5, 0.14, 18, M.wood, 0, 1.55, 1.12, { parent: g, rx: HALF_PI });
    addCyl(1.15, 1.15, 0.62, 16, M.cable, 0, 1.55, 0.75, { parent: g, rx: HALF_PI });
    addCyl(0.35, 0.35, 1.0, 10, M.steel, 0, 1.55, 0.75, { parent: g, rx: HALF_PI });
    for (const dz of [0.3, 1.2]) {
      addBox(0.16, 0.2, 0.16, M.steelLight, 1.05, 1.55, dz, { parent: g });
    }
    addCollider('cable-reel', x - 1.6, 0, z - 0.8, x + 1.6, 3.0, z + 1.9);
  }
  cableReel(-27.2, 11.5, 0.15);
  cableReel(25.6, 9.4, -0.2);

  // pallets (stacked)
  function palletStack(x, z, count = 3) {
    for (let s = 0; s < count; s++) {
      const y = 0.02 + s * 0.18;
      addBox(1.25, 0.05, 1.05, M.wood, x, y + 0.13, z, { parent: root });
      for (let i = 0; i < 5; i++) {
        instBox(M.wood, 0.17, 0.05, 1.0, x - 0.46 + i * 0.23, y + 0.16, z);
      }
      for (const dz of [-0.4, 0, 0.4]) {
        instBox(M.wood, 1.2, 0.08, 0.14, x, y + 0.07, z + dz);
      }
    }
    addCollider('pallets', x - 0.75, 0, z - 0.65, x + 0.75, count * 0.18 + 0.1, z + 0.65);
  }
  palletStack(19.2, 17.2, 4);
  palletStack(-5.6, 20.6, 2);

  // warning cones
  function cone(x, z, ry = 0) {
    addBox(0.62, 0.06, 0.62, M.cone, x, 0.05, z, { parent: root, ry });
    addCyl(0.035, 0.27, 0.72, 10, M.cone, x, 0.44, z, { parent: root, ry });
    addCyl(0.155, 0.185, 0.14, 10, M.coneBand, x, 0.5, z, { parent: root, ry });
  }
  for (const [x, z] of [[-10.8, 16.8], [-9.4, 17.6], [3.4, 15.9], [4.8, 16.8], [17.5, 19.5], [18.6, 20.2]]) {
    cone(x, z, rnd() * 3);
  }

  // lashing-gear crate
  addBox(1.6, 1.0, 0.9, M.steelDark, -23.6, 0.52, 7.6, { parent: root });
  addBox(1.5, 0.08, 0.8, M.steel, -23.6, 1.05, 7.6, { parent: root });
  addBox(0.7, 0.5, 0.08, M.paintYellow, -23.6, 0.55, 8.06, { parent: root });

  // yard light pole
  addCyl(0.11, 0.16, 9.0, 8, M.steelDark, 29.5, 4.5, 2.4, { parent: root });
  addBox(1.2, 0.25, 0.4, M.steelDark, 29.1, 9.0, 2.4, { parent: root });
  addBox(0.7, 0.12, 0.36, M.lampWarm, 28.9, 8.86, 2.4, { parent: root, cast: false });

  // ===========================================================================
  // 5. QUAY / WATER DRESSING (shipped with the structures module)
  // ===========================================================================
  const quay = new THREE.Group();
  quay.name = 'quay';
  root.add(quay);

  // quay wall + edge curb
  addBox(78, 3.6, 1.3, M.concrete, 0, -1.75, -16.1, { parent: quay });
  addBox(78, 0.28, 0.65, M.concrete, 0, 0.11, -15.75, { parent: quay });
  addBox(78, 0.1, 0.12, M.paintYellow, 0, 0.27, -15.42, { parent: quay, receive: false });

  // expansion joints + lane markings + grates
  for (let x = -36; x <= 36; x += 12) {
    addBox(0.06, 0.012, 46, M.steelDark, x, 0.026, 9, { parent: quay, cast: false });
  }
  for (let z = -13; z <= 30; z += 8) {
    addBox(78, 0.012, 0.06, M.steelDark, 0, 0.026, z, { parent: quay, cast: false });
  }
  for (let x = -32; x <= 32; x += 6) {
    addBox(3.0, 0.012, 0.16, M.paintYellow, x, 0.03, 21.6, { parent: quay, cast: false });
  }
  addBox(70, 0.012, 0.12, M.paintYellow, 0, 0.03, 23.2, { parent: quay, cast: false });
  for (const x of [-24, -12, 0, 12, 24]) {
    addBox(1.6, 0.04, 0.5, M.steelDark, x, 0.04, -15.1, { parent: quay, cast: false });
    for (let i = 0; i < 6; i++) {
      instBox(M.steelLight, 0.06, 0.02, 0.44, x - 0.65 + i * 0.26, 0.065, -15.1);
    }
  }

  // wall fenders
  for (let x = -33; x <= 33; x += 11) {
    addCyl(0.55, 0.55, 2.0, 12, M.rubber, x, -1.0, -17.15, { parent: quay });
    addBox(0.12, 0.8, 0.12, M.steelDark, x, 0.3, -17.0, { parent: quay });
  }

  // water + fake light streaks (calm, dark, no textures)
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(260, 170),
    new THREE.MeshStandardMaterial({ color: 0x060b12, roughness: 0.28, metalness: 0.62 })
  );
  water.rotation.x = -HALF_PI;
  water.position.set(4, -1.72, -100);
  water.receiveShadow = true;
  quay.add(water);

  const streakMat = new THREE.MeshStandardMaterial({
    color: 0x0a0d11, roughness: 0.9, metalness: 0,
    emissive: 0xffb267, emissiveIntensity: 0.7,
    transparent: true, opacity: 0.1,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const streakMatCool = new THREE.MeshStandardMaterial({
    color: 0x0a0d11, roughness: 0.9, metalness: 0,
    emissive: 0x8fd0ff, emissiveIntensity: 0.6,
    transparent: true, opacity: 0.08,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  for (let i = 0; i < 16; i++) {
    const w = 1.2 + rnd() * 9;
    const z = -18.6 - rnd() * 34;
    const x = -26 + rnd() * 62;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, 0.09 + rnd() * 0.2),
      i % 3 ? streakMat : streakMatCool
    );
    m.rotation.x = -HALF_PI;
    m.position.set(x, -1.7, z);
    quay.add(m);
  }

  // flush baked instance batches
  flushInstances();

  // ===========================================================================
  // Animation
  // ===========================================================================
  const baseBeacon = M.beacon.emissiveIntensity ?? 3.4;
  const baseWindows = M.windowLit.emissiveIntensity ?? 2.2;

  function update(t = 0) {
    const time = t;
    const pulse = 0.5 + 0.5 * Math.sin(time * 3.1);
    const flash = Math.pow(pulse, 6);
    M.beacon.emissiveIntensity = baseBeacon * (0.25 + 1.2 * flash);
    beaconLight.intensity = 2.6 * flash;

    trolley.position.z = -25 + Math.sin(time * 0.17) * 5.5;
    hoist.rotation.x = Math.sin(time * 0.62) * 0.008;
    radar.rotation.y = time * 1.15;
    M.windowLit.emissiveIntensity = baseWindows * (0.94 + 0.06 * Math.sin(time * 1.7));
  }


  // ---------------------------------------------------------------------------
  // Static batching: merge every non-animated mesh of a top-level group into
  // one geometry per (material, attribute layout, shadow flags) bucket. The
  // groups are static scenery, so this trades per-object culling for far fewer
  // draw calls (the structure set is ~500 meshes otherwise).
  // ---------------------------------------------------------------------------
  function mergeStaticGroup(group) {
    group.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
    const buckets = new Map();
    const victims = [];

    group.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
      if (o.userData.noMerge) return;
      if (o.geometry && o.geometry.isInstancedBufferGeometry) return;
      if (o.geometry && o.geometry.morphAttributes &&
          Object.keys(o.geometry.morphAttributes).length) return;
      // never touch anything under an animated transform
      let p = o;
      while (p && p !== group) {
        if (p.userData.dynamic) return;
        p = p.parent;
      }
      const g = o.geometry;
      if (!g || !g.attributes.position || !o.material) return;
      if (Array.isArray(o.material)) return;
      const attrs = Object.keys(g.attributes).sort().join(',');
      const key = [
        o.material.uuid, attrs, g.index ? 'i' : 'n',
        o.castShadow ? 1 : 0, o.receiveShadow ? 1 : 0, o.renderOrder || 0,
      ].join('|');
      if (!buckets.has(key)) buckets.set(key, { mat: o.material, cast: o.castShadow, receive: o.receiveShadow, order: o.renderOrder || 0, geos: [] });
      const clone = g.clone();
      const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      clone.applyMatrix4(m);
      buckets.get(key).geos.push(clone);
      victims.push(o);
    });

    for (const [key, b] of buckets) {
      if (b.geos.length < 2) { b.geos.forEach((g) => g.dispose()); continue; }
      const merged = mergeGeometries(b.geos, false);
      b.geos.forEach((g) => g.dispose());
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, b.mat);
      mesh.name = 'merged-' + key.split('|')[0].slice(0, 6);
      mesh.castShadow = b.cast;
      mesh.receiveShadow = b.receive;
      mesh.renderOrder = b.order;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }

    for (const o of victims) {
      if (o.parent) o.parent.remove(o);
    }
  }

  for (const g of [crane, ship, quay]) mergeStaticGroup(g);

  update(0);

  return {
    root,
    colliders,
    update,
    materials: M,
    groups: { crane, ship, trolley, hoist, radar, beaconMesh, beaconLight },
  };
}

export default createHarborProps;
