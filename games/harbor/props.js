/**
 * props.js — procedural yard props for the harbour scene.
 *
 * Forklift, yard truck + container trailer, tire stacks, jersey barriers,
 * cable reels, pallet stacks, traffic cones, warning signs, generator/AC unit,
 * quay railings + stairs.
 *
 * Everything is built from boxes / cylinders / torus / a custom jersey prism
 * and canvas textures. Geometry is merged per material, so the whole yard
 * costs only ~18 draw calls.
 *
 * Usage:
 *   const props = createYardProps({ THREE, scene });
 *   colliders.push(...props.colliders);
 *   props.update(t);
 */

export function createYardProps({ THREE, scene }) {
  const root = new THREE.Group();
  root.name = 'yard-props';
  scene.add(root);

  const colliders = [];
  const updaters = [];

  // ---------------------------------------------------------------------------
  // Canvas textures
  // ---------------------------------------------------------------------------
  function canvasTex(w, h, draw, rx = 1, ry = 1) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    draw(g, w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.anisotropy = 4;
    return t;
  }

  const grime = (g, w, h, n, alpha) => {
    for (let i = 0; i < n; i++) {
      const x = Math.random() * w, y = Math.random() * h;
      const r = 1 + Math.random() * 12;
      g.fillStyle = `rgba(20,16,10,${alpha * (0.35 + Math.random() * 0.65)})`;
      g.beginPath(); g.ellipse(x, y, r, r * (0.4 + Math.random()), Math.random() * 3, 0, 7); g.fill();
    }
  };

  const hazardTex = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#c79c1d'; g.fillRect(0, 0, w, h);
    g.save();
    g.translate(w / 2, h / 2); g.rotate(-Math.PI / 4);
    g.fillStyle = '#191817';
    for (let x = -w * 2; x < w * 2; x += 40) g.fillRect(x, -h * 2, 20, h * 4);
    g.restore();
    // paint wear
    g.globalAlpha = 0.5;
    for (let i = 0; i < 40; i++) {
      g.fillStyle = i % 2 ? '#6b5220' : '#3a352c';
      g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 9, 1 + Math.random() * 3);
    }
    g.globalAlpha = 1;
    grime(g, w, h, 26, 0.35);
  }, 1, 1);

  const containerTex = canvasTex(512, 256, (g, w, h) => {
    // faded oxide red base
    const base = g.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0, '#6f423a');
    base.addColorStop(0.55, '#623a33');
    base.addColorStop(1, '#452a25');
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    // vertical corrugation
    for (let x = 0; x < w; x += 16) {
      const shade = ((x / 16) % 2 === 0) ? 0.16 : -0.20;
      g.fillStyle = shade > 0 ? `rgba(255,220,200,${shade})` : `rgba(0,0,0,${-shade})`;
      g.fillRect(x, 0, 8, h);
    }
    // horizontal ribs
    g.fillStyle = 'rgba(0,0,0,.25)';
    g.fillRect(0, 16, w, 6); g.fillRect(0, h - 26, w, 8);
    // rust streaks from top rail
    for (let i = 0; i < 26; i++) {
      const x = Math.random() * w;
      const len = 20 + Math.random() * 120;
      const grad = g.createLinearGradient(0, 0, 0, len);
      grad.addColorStop(0, 'rgba(58,28,14,.55)');
      grad.addColorStop(1, 'rgba(58,28,14,0)');
      g.fillStyle = grad;
      g.fillRect(x, 20, 1 + Math.random() * 5, len);
    }
    // bottom filth
    const fil = g.createLinearGradient(0, h - 70, 0, h);
    fil.addColorStop(0, 'rgba(18,14,10,0)');
    fil.addColorStop(1, 'rgba(18,14,10,.75)');
    g.fillStyle = fil; g.fillRect(0, h - 70, w, 70);
    // stencil code
    g.save();
    g.font = 'bold 30px "Helvetica Neue", Arial, sans-serif';
    g.fillStyle = 'rgba(226,222,205,.78)';
    g.fillText('MSCU 482 913 7', 54, 84);
    g.font = 'bold 17px Arial';
    g.fillStyle = 'rgba(226,222,205,.55)';
    g.fillText('42G1  30 480 KG', 58, 112);
    g.restore();
    grime(g, w, h, 40, 0.28);
  }, 1, 1);

  const woodTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#8a6a45'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 26) {
      g.fillStyle = 'rgba(40,26,14,.55)'; g.fillRect(0, y, w, 2);
      g.fillStyle = `rgba(255,225,180,${0.03 + Math.random() * 0.05})`;
      g.fillRect(0, y + 2, w, 24);
    }
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = `rgba(52,34,18,${0.1 + Math.random() * 0.25})`;
      g.lineWidth = 1;
      const y = Math.random() * h;
      g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + 4, w * 0.6, y - 3, w, y + 1); g.stroke();
    }
    grime(g, w, h, 20, 0.22);
  }, 1, 1);

  const concreteTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#8e8e86'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2400; i++) {
      const v = 90 + Math.random() * 90;
      g.fillStyle = `rgba(${v},${v},${v - 4},${0.16 + Math.random() * 0.2})`;
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3);
    }
    // stains / drip
    for (let i = 0; i < 8; i++) {
      const x = Math.random() * w;
      g.fillStyle = 'rgba(46,44,38,.22)';
      g.fillRect(x, Math.random() * h * 0.4, 2 + Math.random() * 8, 20 + Math.random() * 90);
    }
    grime(g, w, h, 26, 0.2);
  }, 1, 1);

  // generic painted-steel grime map (near-white, tinted per material)
  const paintTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#e9e6dc'; g.fillRect(0, 0, w, h);
    // vertical rain streaks
    for (let i = 0; i < 46; i++) {
      const x = Math.random() * w;
      const len = 30 + Math.random() * 130;
      const grad = g.createLinearGradient(0, 0, 0, len);
      grad.addColorStop(0, `rgba(70,64,52,${0.05 + Math.random() * 0.13})`);
      grad.addColorStop(1, 'rgba(70,64,52,0)');
      g.fillStyle = grad;
      g.fillRect(x, Math.random() * h * 0.5, 1 + Math.random() * 3, len);
    }
    // rust specks + scratches
    for (let i = 0; i < 90; i++) {
      g.fillStyle = `rgba(${90 + Math.random() * 40},${60 + Math.random() * 30},40,${0.05 + Math.random() * 0.16})`;
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 2);
    }
    // 掉漆露钢：边缘不规则的灰钢斑 + 深色描边 + 锈晕
    for (let i = 0; i < 34; i++) {
      const cx = Math.random() * w, cy = Math.random() * h;
      const r = 1.1 + Math.random() * 4.4;
      g.beginPath();
      const N = 5 + (Math.random() * 5 | 0);
      for (let k = 0; k < N; k++) {
        const a = k / N * Math.PI * 2;
        const rr = r * (0.5 + Math.random() * 0.8);
        const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr * 0.8;
        k ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      g.closePath();
      g.fillStyle = `rgba(${104 + Math.random() * 34 | 0},${104 + Math.random() * 32 | 0},${102 + Math.random() * 30 | 0},${0.55 + Math.random() * 0.3})`;
      g.fill();
      g.strokeStyle = `rgba(58,46,36,${0.4 + Math.random() * 0.35})`;
      g.lineWidth = 0.8;
      g.stroke();
      g.strokeStyle = `rgba(120,72,40,${0.10 + Math.random() * 0.16})`;
      g.beginPath(); g.arc(cx, cy, r * 1.7, 0, Math.PI * 2); g.stroke();
    }
    // 细划痕
    for (let i = 0; i < 26; i++) {
      const x = Math.random() * w, y = Math.random() * h;
      g.strokeStyle = `rgba(226,224,214,${0.05 + Math.random() * 0.10})`;
      g.lineWidth = 0.6;
      g.beginPath(); g.moveTo(x, y);
      g.lineTo(x + 4 + Math.random() * 26, y + (Math.random() - 0.5) * 5); g.stroke();
    }
    // bottom dust
    const dust = g.createLinearGradient(0, h - 70, 0, h);
    dust.addColorStop(0, 'rgba(64,58,46,0)');
    dust.addColorStop(1, 'rgba(64,58,46,.2)');
    g.fillStyle = dust; g.fillRect(0, h - 70, w, 70);
  }, 1, 1);

  const shadowTex = canvasTex(128, 128, (g, w, h) => {
    const grd = g.createRadialGradient(64, 64, 2, 64, 64, 63);
    grd.addColorStop(0, 'rgba(0,0,0,.78)');
    grd.addColorStop(0.5, 'rgba(0,0,0,.42)');
    grd.addColorStop(0.82, 'rgba(0,0,0,.12)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  }, 1, 1);

  const stainTex = canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) {
      const x = 30 + Math.random() * 68, y = 34 + Math.random() * 60;
      const rx = 12 + Math.random() * 26, ry = 9 + Math.random() * 20;
      const grd = g.createRadialGradient(x, y, 1, x, y, Math.max(rx, ry));
      grd.addColorStop(0, 'rgba(10,9,7,.34)');
      grd.addColorStop(0.55, 'rgba(12,10,8,.2)');
      grd.addColorStop(1, 'rgba(12,10,8,0)');
      g.fillStyle = grd;
      g.beginPath(); g.ellipse(x, y, rx, ry, Math.random() * 3, 0, 7); g.fill();
    }
  }, 1, 1);

  const signWarnTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#d8b12a'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#17150f'; g.lineWidth = 12; g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = '#17150f';
    g.beginPath(); g.moveTo(w / 2, 34); g.lineTo(w - 40, 150); g.lineTo(40, 150); g.closePath(); g.fill();
    g.fillStyle = '#d8b12a';
    g.beginPath(); g.moveTo(w / 2, 62); g.lineTo(w - 66, 136); g.lineTo(66, 136); g.closePath(); g.fill();
    g.fillStyle = '#d8b12a';
    g.font = 'bold 96px "Helvetica Neue", Arial, sans-serif';
    g.textAlign = 'center';
    g.fillText('!', w / 2, 138);
    g.fillStyle = '#17150f';
    g.font = 'bold 34px "Helvetica Neue", Arial, sans-serif';
    g.fillText('CAUTION', w / 2, 196);
    g.font = 'bold 22px Arial';
    g.fillText('MOVING VEHICLES', w / 2, 226);
    grime(g, w, h, 24, 0.3);
  }, 1, 1);

  const signInfoTex = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#d9d6c6'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#22282c'; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = '#22282c';
    g.font = 'bold 34px "Helvetica Neue", Arial, sans-serif';
    g.textAlign = 'center';
    g.fillText('BERTH 07', w / 2, 56);
    g.font = 'bold 18px Arial';
    g.fillText('KEEP CLEAR  保持畅通', w / 2, 90);
    grime(g, w, h, 12, 0.25);
  }, 1, 1);

  // ---------------------------------------------------------------------------
  // Materials
  // ---------------------------------------------------------------------------
  const std = (color, roughness, metalness, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  const M = {
    yellow: new THREE.MeshStandardMaterial({ map: paintTex, color: 0x9d8232, roughness: 0.72, metalness: 0.2, envMapIntensity: 0.45 }),
    yellowDark: std(0x8d6b14, 0.7, 0.3),
    hazard: new THREE.MeshStandardMaterial({ map: hazardTex, roughness: 0.62, metalness: 0.25 }),
    steel: std(0x9aa3a8, 0.46, 0.75),
    steelDark: std(0x30363c, 0.6, 0.62),
    steelBlack: std(0x181b1e, 0.68, 0.5),
    rubber: std(0x121416, 0.96, 0.03),
    concrete: new THREE.MeshStandardMaterial({ map: concreteTex, color: 0xbfbfb8, roughness: 0.92, metalness: 0.03 }),
    wood: new THREE.MeshStandardMaterial({ map: woodTex, color: 0xb99a72, roughness: 0.9, metalness: 0.02 }),
    cardboard: std(0x8a6a44, 0.88, 0.02),
    orange: std(0x9d4d28, 0.76, 0.06),
    white: new THREE.MeshStandardMaterial({ map: paintTex, color: 0xd6d0c2, roughness: 0.68, metalness: 0.05 }),
    glass: std(0x10171c, 0.34, 0.35, { envMapIntensity: 0.55 }),
    cable: std(0x24282c, 0.78, 0.25),
    cableBlue: std(0x2e5570, 0.8, 0.2),
    container: new THREE.MeshStandardMaterial({ map: containerTex, roughness: 0.66, metalness: 0.32 }),
    sign: new THREE.MeshStandardMaterial({ map: signWarnTex, roughness: 0.7, metalness: 0.1 }),
    signInfo: new THREE.MeshStandardMaterial({ map: signInfoTex, roughness: 0.7, metalness: 0.1 }),
    amber: std(0x2a1a02, 0.4, 0.2, { emissive: 0xffa32b, emissiveIntensity: 3.0 }),
    headlamp: std(0x2b2a24, 0.4, 0.3, { emissive: 0xffd9a0, emissiveIntensity: 0.9 }),
    greenUnit: std(0x55604e, 0.64, 0.4),
    redUnit: std(0x8c3527, 0.66, 0.3),
    shadow: new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 1.0, depthWrite: false }),
    stain: new THREE.MeshBasicMaterial({ map: stainTex, transparent: true, depthWrite: false }),
  };

  // ---------------------------------------------------------------------------
  // Merge helper: transform geometry and bucket it per material
  // ---------------------------------------------------------------------------
  const BOX = new THREE.BoxGeometry(1, 1, 1);
  const CYL = new THREE.CylinderGeometry(1, 1, 1, 12, 1, false);
  const CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8, 1, false);
  const CONE = new THREE.CylinderGeometry(0.02, 1, 1, 12, 1, false);
  const TOR = new THREE.TorusGeometry(1, 0.16, 7, 14);
  const TIRE = new THREE.TorusGeometry(0.4, 0.135, 8, 18);
  const PLANE = new THREE.PlaneGeometry(1, 1);

  // jersey barrier cross-section prism (unit: length 1 along X, 0.86 high)
  function prismGeo() {
    const profile = [
      [-0.31, 0.0], [0.31, 0.0], [0.245, 0.26], [0.115, 0.60],
      [0.10, 0.86], [-0.10, 0.86], [-0.115, 0.60], [-0.245, 0.26],
    ];
    const pos = [];
    const half = 0.5;
    const quad = (a, b, c, d) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    };
    for (let i = 0; i < profile.length; i++) {
      const [z0, y0] = profile[i];
      const [z1, y1] = profile[(i + 1) % profile.length];
      // side wall (two triangles) both faces
      quad([-half, y0, z0], [half, y0, z0], [half, y1, z1], [-half, y1, z1]);
      quad([half, y0, z0], [-half, y0, z0], [-half, y1, z1], [half, y1, z1]);
    }
    const cap = (x, flip) => {
      for (let i = 1; i < profile.length - 1; i++) {
        const [z0, y0] = profile[0];
        const [z1, y1] = profile[i];
        const [z2, y2] = profile[i + 1];
        if (!flip) pos.push(x, y0, z0, x, y1, z1, x, y2, z2);
        else pos.push(x, y0, z0, x, y2, z2, x, y1, z1);
      }
    };
    cap(-half, false); cap(half, true);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }
  const PRISM = prismGeo();
  const PRISM_UV = (() => {
    const g = PRISM.clone();
    const p = g.getAttribute('position');
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) + 0.5; uv[i * 2 + 1] = p.getY(i); }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return g;
  })();

  const batches = new Map();
  const _eul = new THREE.Euler();
  const _quat = new THREE.Quaternion();
  const _pos = new THREE.Vector3();
  const _scl = new THREE.Vector3();
  const _m4 = new THREE.Matrix4();

  function addMat(geo, mat, m, uvMul) {
    let b = batches.get(mat);
    if (!b) { b = { pos: [], nor: [], uv: [] }; batches.set(mat, b); }
    const src = geo.index ? geo.toNonIndexed() : geo.clone();
    src.applyMatrix4(m);
    const p = src.getAttribute('position');
    const n = src.getAttribute('normal');
    const u = src.getAttribute('uv');
    if (u && uvMul) {
      for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * uvMul[0], u.getY(i) * uvMul[1]);
    }
    for (let i = 0; i < p.count; i++) {
      b.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      b.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      b.uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
    src.dispose?.();
  }

  function add(geo, mat, px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, uvMul) {
    _eul.set(rx, ry, rz, 'XYZ');
    _quat.setFromEuler(_eul);
    _m4.compose(_pos.set(px, py, pz), _quat, _scl.set(sx, sy, sz));
    addMat(geo, mat, _m4, uvMul);
  }

  // hazard-striped panel: UV scaled by physical size so stripes stay ~45°
  function hazardBox(w, h, d, x, y, z, rot = 0, w2 = w) {
    add(BOX, M.hazard, x, y, z, 0, rot, 0, w, h, d, [Math.max(w, d) / 0.85, h / 0.85]);
  }

  // straight beam between two world points (used for stair handrails)
  function beamBetween(mat, x1, y1, z1, x2, y2, z2, w, h) {
    const a = new THREE.Vector3(x1, y1, z1);
    const b2 = new THREE.Vector3(x2, y2, z2);
    const dir = b2.clone().sub(a);
    const len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
    const m = new THREE.Matrix4().compose(
      a.clone().add(b2).multiplyScalar(0.5), q, new THREE.Vector3(w, h, len)
    );
    addMat(BOX, mat, m);
  }

  // soft contact shadow decal (sits 2cm above the wet floor)
  function groundShadow(x, z, w, d, rot = 0) {
    add(PLANE, M.shadow, x, 0.022, z, -Math.PI / 2, rot, 0, w, d, 1);
  }

  function oilStain(x, z, w, d, rot = 0) {
    add(PLANE, M.stain, x, 0.014, z, -Math.PI / 2, rot, 0, w, d, 1);
  }

  function pipeBetween(mat, x1, y1, z1, x2, y2, z2, r) {
    const a = new THREE.Vector3(x1, y1, z1);
    const b2 = new THREE.Vector3(x2, y2, z2);
    const dir = b2.clone().sub(a);
    const len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const m = new THREE.Matrix4().compose(
      a.clone().add(b2).multiplyScalar(0.5), q, new THREE.Vector3(r, len, r)
    );
    addMat(CYL8, mat, m);
  }

  // local frame rotation helper (yaw only)
  function frame(ox, oz, rot) {
    const c = Math.cos(rot), s = Math.sin(rot);
    return (lx, lz) => [ox + lx * c + lz * s, oz - lx * s + lz * c];
  }

  // box/cylinder in a local frame
  function lbox(f, rot, mat, w, h, d, lx, y, lz, yaw = 0) {
    const [x, z] = f(lx, lz);
    add(BOX, mat, x, y, z, 0, rot + yaw, 0, w, h, d);
  }
  function lhazard(f, rot, w, h, d, lx, y, lz, yaw = 0) {
    const [x, z] = f(lx, lz);
    hazardBox(w, h, d, x, y, z, rot + yaw);
  }
  function lcyl(f, rot, mat, r, h, lx, y, lz, axis = 'y', yaw = 0) {
    const [x, z] = f(lx, lz);
    if (axis === 'y') add(CYL, mat, x, y, z, 0, rot + yaw, 0, r, h, r);
    else if (axis === 'x') add(CYL, mat, x, y, z, 0, rot + yaw, Math.PI / 2, r, h, r);
    else add(CYL, mat, x, y, z, Math.PI / 2, rot + yaw, 0, r, h, r);
  }

  function collide(x, z, hw, hd, h, rot = 0) {
    const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
    const ex = hw * c + hd * s, ez = hw * s + hd * c;
    colliders.push({
      minX: x - ex, maxX: x + ex, minY: 0, maxY: h,
      minZ: z - ez, maxZ: z + ez,
    });
  }

  // ---------------------------------------------------------------------------
  // FORKLIFT
  // ---------------------------------------------------------------------------
  function forklift(x, z, rot) {
    const f = frame(x, z, rot);
    const B = (mat, w, h, d, lx, y, lz) => lbox(f, rot, mat, w, h, d, lx, y, lz);

    // chassis + counterweight
    B(M.steelDark, 1.1, 0.28, 2.05, 0, 0.42, 0.05);
    B(M.yellow, 1.32, 0.62, 1.6, 0, 0.84, 0.18);
    B(M.yellow, 1.36, 0.86, 0.74, 0, 0.92, 1.18);      // counterweight
    lhazard(f, rot, 1.2, 0.34, 0.06, 0, 0.72, 1.56);    // rear hazard panel
    B(M.steelDark, 1.4, 0.16, 1.9, 0, 0.5, 0.1);        // skirt
    // engine hood / cowl
    B(M.yellow, 1.2, 0.4, 0.7, 0, 1.24, 0.86);
    B(M.steelDark, 1.02, 0.06, 0.6, 0, 1.46, 0.86);
    // seat
    B(M.steelBlack, 0.56, 0.12, 0.5, 0, 1.18, 0.12);
    B(M.steelBlack, 0.56, 0.46, 0.12, 0, 1.42, 0.36);
    // steering column + wheel
    lcyl(f, rot, M.steelDark, 0.04, 0.5, 0, 1.28, -0.34, 'y');
    {
      const [wx, wz] = f(0, -0.36);
      add(TOR, M.steelBlack, wx, 1.52, wz, Math.PI / 2 - 0.4, rot, 0, 0.17, 0.17, 0.17);
    }
    // overhead guard
    for (const [lx, lz] of [[-0.55, -0.42], [0.55, -0.42], [-0.55, 0.52], [0.55, 0.52]]) {
      B(M.steelBlack, 0.075, 1.1, 0.075, lx, 1.7, lz);
    }
    B(M.steelBlack, 1.26, 0.07, 1.16, 0, 2.26, 0.05);
    for (let i = -2; i <= 2; i++) B(M.steelBlack, 0.05, 0.05, 1.1, i * 0.26, 2.2, 0.05);
    // mast
    B(M.steelDark, 0.11, 2.15, 0.13, -0.5, 1.35, -1.02);
    B(M.steelDark, 0.11, 2.15, 0.13, 0.5, 1.35, -1.02);
    for (const y of [0.55, 1.5, 2.18]) B(M.steelDark, 1.06, 0.09, 0.1, 0, y, -1.02);
    // carriage + forks
    B(M.steel, 1.0, 0.62, 0.09, 0, 0.62, -1.1);
    // load backrest above the carriage
    for (let i = -2; i <= 2; i++) B(M.steel, 0.05, 0.8, 0.05, i * 0.18, 1.3, -1.13);
    B(M.steel, 1.02, 0.06, 0.06, 0, 1.7, -1.13);
    // lift chains
    for (const s of [-1, 1]) B(M.steelDark, 0.04, 1.55, 0.04, s * 0.42, 1.85, -1.06);
    for (const lx of [-0.34, 0.34]) {
      B(M.steel, 0.12, 0.5, 0.07, lx, 0.55, -1.16);
      B(M.steel, 0.12, 0.06, 0.95, lx, 0.3, -1.6);
      B(M.steel, 0.12, 0.14, 0.1, lx, 0.36, -2.04);
    }
    // wheels: front big, rear small
    const wheel = (lx, lz, r, w) => {
      const [wx, wz] = f(lx, lz);
      add(CYL, M.rubber, wx, r, wz, 0, rot, Math.PI / 2, r, w, r);
      add(CYL, M.steelDark, wx, r, wz, 0, rot, Math.PI / 2, r * 0.5, w + 0.01, r * 0.5);
    };
    wheel(-0.62, -0.62, 0.34, 0.24); wheel(0.62, -0.62, 0.34, 0.24);
    wheel(-0.62, 0.92, 0.27, 0.2); wheel(0.62, 0.92, 0.27, 0.2);
    // LPG tank on top of the counterweight + exhaust
    lcyl(f, rot, M.white, 0.14, 0.8, 0, 1.5, 1.16, 'x');
    B(M.steelDark, 0.5, 0.06, 0.08, 0, 1.38, 1.16);
    B(M.steelDark, 0.9, 0.05, 0.06, 0, 1.4, 0.98);
    B(M.steelBlack, 0.08, 0.6, 0.08, -0.52, 1.55, -0.9);
    B(M.steelBlack, 0.11, 0.05, 0.11, -0.52, 1.87, -0.9);
    // beacon (own mesh so it can blink)
    const [bx, bz] = f(0.3, 0.32);
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.14, 10), M.amber);
    beacon.position.set(bx, 2.37, bz);
    beacon.castShadow = true;
    root.add(beacon);
    const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 10), M.steelBlack);
    beaconBase.position.set(bx, 2.29, bz);
    root.add(beaconBase);

    // grille detail front
    for (let i = 0; i < 4; i++) B(M.steelBlack, 0.9, 0.035, 0.03, 0, 0.95 + i * 0.09, 1.56);

    collide(x, z, 0.75, 1.55, 2.4, rot);
    groundShadow(x, z, 3.5, 2.9, rot);
    updaters.push((t) => {
      const k = Math.sin(t * 5.0) > 0.55 ? 1 : 0.18;
      M.amber.emissiveIntensity = 2.4 * k + 0.6;
    });
  }

  // ---------------------------------------------------------------------------
  // YARD TRUCK + TRAILER
  // ---------------------------------------------------------------------------
  function truck(x, z, rot) {
    const f = frame(x, z, rot);
    const B = (mat, w, h, d, lx, y, lz) => lbox(f, rot, mat, w, h, d, lx, y, lz);
    const C = (mat, r, h, lx, y, lz, axis = 'x') => lcyl(f, rot, mat, r, h, lx, y, lz, axis);

    const CZ = -3.35;                 // cab centre
    const BZ = 1.55;                  // trailer bed centre
    const BED = 6.6, BEDTOP = 1.41;

    // cab shell
    B(M.white, 2.35, 1.75, 2.2, 0, 1.72, CZ);
    B(M.white, 2.2, 0.55, 2.3, 0, 0.85, CZ);
    B(M.white, 2.3, 0.34, 0.7, 0, 2.7, CZ + 0.3);
    B(M.steelDark, 2.32, 0.22, 2.15, 0, 0.56, CZ);
    // windshield + side glass, each seated in a black frame
    B(M.steelBlack, 2.02, 0.94, 0.06, 0, 2.06, CZ - 1.09);
    B(M.glass, 1.88, 0.8, 0.06, 0, 2.06, CZ - 1.13);
    for (const s of [-1, 1]) {
      B(M.steelBlack, 0.05, 0.74, 1.34, s * 1.12, 1.98, CZ - 0.18);
      B(M.glass, 0.06, 0.6, 1.2, s * 1.15, 1.98, CZ - 0.18);
    }
    // rear cab window
    B(M.glass, 1.3, 0.5, 0.05, 0, 2.15, CZ + 1.12);
    // door seams, handles, steps
    for (const s of [-1, 1]) {
      B(M.steelDark, 0.02, 1.2, 0.02, s * 1.181, 1.7, CZ + 0.62);
      B(M.steelBlack, 0.05, 0.05, 0.26, s * 1.2, 1.42, CZ + 0.3);
      B(M.steelDark, 0.5, 0.08, 0.34, s * 1.05, 0.6, CZ + 0.45);
    }
    // roof marker lights
    for (const lx of [-0.7, 0, 0.7]) {
      B(M.headlamp, 0.14, 0.07, 0.06, lx, 2.9, CZ - 0.34);
    }
    // sun visor over the windshield
    B(M.white, 2.12, 0.12, 0.3, 0, 2.56, CZ - 1.05);
    // grille + lights + hazard bumper
    for (let i = 0; i < 3; i++) B(M.steelBlack, 1.5, 0.06, 0.06, 0, 1.06 + i * 0.13, CZ - 1.165);
    B(M.headlamp, 0.3, 0.16, 0.05, -0.85, 0.9, CZ - 1.175);
    B(M.headlamp, 0.3, 0.16, 0.05, 0.85, 0.9, CZ - 1.175);
    lhazard(f, rot, 2.3, 0.16, 0.05, 0, 0.66, CZ - 1.18);
    // mirrors
    for (const s of [-1, 1]) {
      B(M.steelDark, 0.05, 0.05, 0.5, s * 1.2, 2.2, CZ - 1.0);
      B(M.steelBlack, 0.05, 0.34, 0.2, s * 1.38, 2.1, CZ - 1.15);
    }
    // exhaust stack + fuel tank
    C(M.steel, 0.06, 1.6, 1.05, 2.2, CZ + 1.05, 'y');
    B(M.steel, 0.14, 0.06, 0.14, 1.05, 3.0, CZ + 1.05);
    C(M.steel, 0.3, 1.1, -1.12, 0.72, CZ + 0.85, 'z');

    // chassis rails
    for (const s of [-1, 1]) B(M.steelDark, 0.16, 0.26, 8.0, s * 0.55, 1.06, 0.6);
    // fifth wheel
    B(M.steelDark, 1.1, 0.12, 1.1, 0, 1.18, -1.5);
    B(M.steel, 0.5, 0.16, 0.5, 0, 1.22, -1.5);

    // wheels
    const w = (lx, lz, r, ww) => {
      const [wx, wz] = f(lx, lz);
      add(CYL, M.rubber, wx, r, wz, 0, rot, Math.PI / 2, r, ww, r);
      add(CYL, M.steel, wx, r, wz, 0, rot, Math.PI / 2, r * 0.52, ww + 0.01, r * 0.52);
    };
    w(-1.12, CZ, 0.52, 0.32); w(1.12, CZ, 0.52, 0.32);

    // trailer bed + rails
    B(M.steelDark, 2.5, 0.22, BED, 0, 1.3, BZ);
    B(M.steelDark, 0.16, 0.3, BED, -1.25, 1.32, BZ);
    B(M.steelDark, 0.16, 0.3, BED, 1.25, 1.32, BZ);
    // landing legs
    for (const s of [-1, 1]) {
      B(M.steelDark, 0.14, 1.15, 0.14, s * 0.75, 0.6, -0.7);
      B(M.steelDark, 0.34, 0.08, 0.34, s * 0.75, 0.06, -0.7);
    }
    // rear bumper + mud flaps
    B(M.steelDark, 2.4, 0.16, 0.16, 0, 0.72, BZ + BED / 2 + 0.1);
    B(M.steelBlack, 0.6, 0.5, 0.04, -0.85, 0.5, BZ + BED / 2 + 0.17);
    B(M.steelBlack, 0.6, 0.5, 0.04, 0.85, 0.5, BZ + BED / 2 + 0.17);
    // side underride guards between cab and rear axles
    for (const s of [-1, 1]) {
      B(M.steelDark, 0.07, 0.12, 3.9, s * 1.27, 0.6, 0.6);
      B(M.steelDark, 0.06, 0.46, 0.06, s * 1.27, 0.34, -1.3);
      B(M.steelDark, 0.06, 0.46, 0.06, s * 1.27, 0.34, 2.45);
    }
    // trailer wheels (two axles)
    for (const az of [BZ + 1.75, BZ + 2.67]) {
      w(-1.14, az, 0.5, 0.3); w(1.14, az, 0.5, 0.3);
    }
    // container on the bed
    const cw = 2.44, ch = 2.6, cd = 6.05;
    const [cx, cz] = f(0, BZ);
    add(BOX, M.container, cx, BEDTOP + ch / 2, cz, 0, rot, 0, cw, ch, cd);
    // top/bottom rails + corner castings
    for (const s of [-1, 1]) {
      const [ex, ez] = f(0, BZ + s * cd * 0.5);
      add(BOX, M.steelDark, ex, BEDTOP + ch, ez, 0, rot, 0, cw + 0.04, 0.12, 0.12);
      add(BOX, M.steelDark, ex, BEDTOP + 0.06, ez, 0, rot, 0, cw + 0.04, 0.12, 0.12);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const [ex, ez] = f(sx * (cw / 2 - 0.09), BZ + sz * (cd / 2 - 0.09));
      add(BOX, M.steelDark, ex, BEDTOP + ch - 0.11, ez, 0, rot, 0, 0.22, 0.24, 0.22);
      add(BOX, M.steelDark, ex, BEDTOP + 0.12, ez, 0, rot, 0, 0.22, 0.24, 0.22);
    }
    // container rear doors: 4 lock rods + handles + centre seam
    const rz0 = BZ + cd / 2 + 0.03;
    for (const lx of [-0.86, -0.29, 0.29, 0.86]) {
      const [ex, ez] = f(lx, rz0);
      add(CYL8, M.steel, ex, BEDTOP + ch / 2, ez, 0, rot, 0, 0.028, ch - 0.28, 0.028);
      const [hx, hz] = f(lx, rz0 + 0.05);
      add(BOX, M.steel, hx, BEDTOP + ch * 0.62, hz, 0, rot, 0, 0.04, 0.3, 0.04);
      add(BOX, M.steel, hx, BEDTOP + ch * 0.34, hz, 0, rot, 0, 0.04, 0.3, 0.04);
    }
    {
      const [sx2, sz2] = f(0, rz0 + 0.02);
      add(BOX, M.steelDark, sx2, BEDTOP + ch / 2, sz2, 0, rot, 0, 0.035, ch - 0.3, 0.02);
    }
    // side marker lights on the trailer
    for (const s of [-1, 1]) {
      for (const lz of [BZ - 2.2, BZ + 2.2]) {
        const [ex, ez] = f(s * 1.26, lz);
        add(BOX, M.headlamp, ex, 1.18, ez, 0, rot, 0, 0.03, 0.1, 0.16);
      }
    }

    // collider: cab nose to trailer tail (built in local space, then rotated)
    const noseL = CZ - 1.2, tailL = BZ + BED / 2 + 0.28;
    const [n1x, n1z] = f(-1.28, noseL);
    const [n2x, n2z] = f(1.28, noseL);
    const [t1x, t1z] = f(-1.28, tailL);
    const [t2x, t2z] = f(1.28, tailL);
    colliders.push({
      minX: Math.min(n1x, n2x, t1x, t2x), maxX: Math.max(n1x, n2x, t1x, t2x),
      minY: 0, maxY: 4.2,
      minZ: Math.min(n1z, n2z, t1z, t2z), maxZ: Math.max(n1z, n2z, t1z, t2z),
    });
    groundShadow(x, z + 0.6, 3.5, 11.6, rot);
  }

  // ---------------------------------------------------------------------------
  // TIRE STACKS
  // ---------------------------------------------------------------------------
  function tireStack(x, z, layers, tilt = 0) {
    for (let i = 0; i < layers; i++) {
      const y = 0.16 + i * 0.29;
      const jx = (i % 2 ? 1 : -1) * 0.02;
      add(TIRE, M.rubber, x + jx, y, z, Math.PI / 2, tilt + i * 0.06, 0, 1, 1, 1);
      add(CYL, M.steelDark, x + jx, y, z, 0, 0, 0, 0.2, 0.24, 0.2);
    }
    collide(x, z, 0.54, 0.54, 0.16 + layers * 0.29);
    groundShadow(x, z, 1.45, 1.45);
  }
  function looseTire(x, z, rot) {
    add(TIRE, M.rubber, x, 0.15, z, Math.PI / 2, rot, 0, 1, 1, 1);
    add(CYL, M.steelDark, x, 0.15, z, 0, rot, 0, 0.2, 0.22, 0.2);
    groundShadow(x, z, 1.05, 1.05);
  }

  // ---------------------------------------------------------------------------
  // JERSEY BARRIERS
  // ---------------------------------------------------------------------------
  function jersey(x, z, rot, len = 2.0) {
    add(PRISM_UV, M.concrete, x, 0, z, 0, rot, 0, len, 1, 1);
    // hazard stripes on the ends
    const c = Math.cos(rot), s = Math.sin(rot);
    for (const sgn of [-1, 1]) {
      hazardBox(0.02, 0.3, 0.5, x + c * sgn * (len / 2 + 0.012), 0.2, z - s * sgn * (len / 2 + 0.012), rot);
    }
    // top reflectors
    add(BOX, M.white, x, 0.88, z, 0, rot, 0, len * 0.86, 0.02, 0.1);
    collide(x, z, len / 2, 0.34, 0.88, rot);
    groundShadow(x, z, len + 0.24, 1.0, rot);
  }

  // ---------------------------------------------------------------------------
  // CABLE REELS
  // ---------------------------------------------------------------------------
  function cableReel(x, z, rot, r = 0.95, cableMat = M.cable) {
    const f = frame(x, z, rot);
    // wooden cheeks
    for (const s of [-1, 1]) {
      const [px, pz] = f(s * 0.46, 0);
      add(CYL, M.wood, px, r + 0.06, pz, 0, rot, Math.PI / 2, r, 0.1, r);
      // plank lines on the cheek face
      for (let i = 0; i < 3; i++) {
        const [bx, bz] = f(s * 0.52, 0);
        add(BOX, M.wood, bx, r + 0.06 + (i - 1) * r * 0.48, bz, 0, rot, 0, 0.012, 0.05, r * 1.75);
      }
    }
    // hub
    const [hx, hz] = f(0, 0);
    add(CYL, M.steelDark, hx, r + 0.06, hz, 0, rot, Math.PI / 2, 0.2, 1.02, 0.2);
    // coiled cable (fills most of the reel)
    for (let i = 0; i < 6; i++) {
      const rr = 0.34 + i * 0.095;
      const [cx2, cz2] = f((i % 2 ? 0.09 : -0.09), 0);
      add(TOR, cableMat, cx2, r + 0.06, cz2, 0, rot + Math.PI / 2, 0, rr, rr, rr);
    }
    // cable tail spilling onto the ground
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const [tx, tz] = f(0.1 + Math.sin(t * 2.4) * 0.55, 0.95 + t * 1.15);
      add(CYL8, cableMat, tx, 0.06, tz, 0, rot + (i % 2 ? 0.55 : -0.35), Math.PI / 2, 0.05, 0.32, 0.05);
    }
    // A-frame stand
    for (const s of [-1, 1]) {
      const [ax, az] = f(s * 0.62, 0);
      add(BOX, M.steelDark, ax, 0.45, az, 0, rot, 0, 0.1, 0.9, 1.5);
      add(BOX, M.steelDark, ax, 0.05, az, 0, rot, 0, 0.14, 0.1, 1.7);
    }
    collide(x, z, 1.0, 0.85, r + 0.1, rot);
    groundShadow(x, z, 2.4, 1.4, rot);
  }

  // ---------------------------------------------------------------------------
  // PALLETS
  // ---------------------------------------------------------------------------
  function pallet(x, y, z, rot) {
    // 7 deck boards across 3 stringers + 3 bottom boards (1.2 x 1.0 x 0.16 m)
    for (let i = 0; i < 7; i++) {
      const off = -0.45 + i * 0.15;
      add(BOX, M.wood, x, y + 0.152, z, 0, rot, 0, 0.158, 0.036, 1.0);
    }
    for (const off of [-0.48, 0, 0.48]) {
      add(BOX, M.wood, x, y + 0.095, z, 0, rot, 0, 0.1, 0.07, 1.0);
    }
    // bottom runners along X
    for (const off of [-0.45, 0, 0.45]) {
      add(BOX, M.wood, x, y + 0.03, z, 0, rot, 0, 1.2, 0.06, 0.12);
    }
    // stringers sit on the runners
  }
  function palletStack(x, z, layers, rot) {
    const f = frame(x, z, rot);
    let y = 0;
    for (let i = 0; i < layers; i++) {
      const [px, pz] = f(0, 0);
      pallet(px, y, pz, rot + (i % 2 ? 0.02 : -0.015));
      y += 0.172;
    }
    // one cardboard box on top
    const [bx, bz] = f(0, 0);
    add(BOX, M.cardboard, bx, y + 0.39, bz, 0, rot, 0, 0.82, 0.44, 0.7);
    add(BOX, M.cardboard, bx, y + 0.79, bz - 0.02, 0, rot + 0.05, 0, 0.62, 0.36, 0.56);
    add(BOX, M.steelDark, bx, y + 0.612, bz, 0, rot, 0, 0.68, 0.018, 0.02);
    // shipping labels on the cartons
    {
      const [lx, lz] = f(0.16, 0.352);
      add(BOX, M.white, lx, y + 0.4, lz, 0, rot, 0, 0.24, 0.15, 0.008);
      const [tx, tz] = f(-0.1, 0.262);
      add(BOX, M.steelBlack, tx, y + 0.8, tz, 0, rot + 0.05, 0, 0.2, 0.03, 0.008);
    }
    collide(x, z, 0.68, 0.58, y + 0.8, rot);
    groundShadow(x, z, 1.8, 1.6, rot);
  }

  // ---------------------------------------------------------------------------
  // TRAFFIC CONES
  // ---------------------------------------------------------------------------
  function cone(x, z, rot = 0) {
    add(BOX, M.steelBlack, x, 0.025, z, 0, rot, 0, 0.34, 0.05, 0.34);
    add(CONE, M.orange, x, 0.31, z, 0, rot, 0, 0.16, 0.56, 0.16);
    add(CYL8, M.white, x, 0.3, z, 0, rot, 0, 0.09, 0.07, 0.09);
    add(CYL8, M.white, x, 0.41, z, 0, rot, 0, 0.062, 0.055, 0.062);
    colliders.push({ minX: x - 0.18, maxX: x + 0.18, minY: 0, maxY: 0.6, minZ: z - 0.18, maxZ: z + 0.18 });
  }

  // ---------------------------------------------------------------------------
  // SIGNS
  // ---------------------------------------------------------------------------
  function warnSign(x, z, rot, h = 1.9) {
    const f = frame(x, z, rot);
    const [px, pz] = f(0, 0);
    add(CYL8, M.steel, px, h / 2, pz, 0, rot, 0, 0.045, h, 0.045);
    add(BOX, M.steelDark, px, 0.05, pz, 0, rot, 0, 0.4, 0.1, 0.4);
    const [sx, sz] = f(0, 0);
    add(BOX, M.sign, sx, h - 0.36, sz, 0, rot, 0, 0.9, 0.72, 0.035);
    collide(x, z, 0.3, 0.3, h);
    groundShadow(x, z, 1.0, 1.0);
  }
  function infoSign(x, z, rot) {
    const f = frame(x, z, rot);
    for (const s of [-1, 1]) {
      const [px, pz] = f(s * 0.55, 0);
      add(CYL8, M.steel, px, 1.0, pz, 0, rot, 0, 0.05, 2.0, 0.05);
    }
    const [sx, sz] = f(0, 0);
    add(BOX, M.signInfo, sx, 1.65, sz, 0, rot, 0, 1.3, 0.62, 0.05);
    const [bx, bz] = f(0, 0.04);
    add(BOX, M.steelDark, bx, 1.65, bz, 0, rot, 0, 1.38, 0.7, 0.05);
    collide(x, z, 0.7, 0.2, 2.0);
    groundShadow(x, z, 1.8, 0.75);
  }

  // ---------------------------------------------------------------------------
  // GENERATOR / AC UNIT
  // ---------------------------------------------------------------------------
  function generator(x, z, rot) {
    const f = frame(x, z, rot);
    const B = (mat, w, h, d, lx, y, lz) => lbox(f, rot, mat, w, h, d, lx, y, lz);
    const C = (mat, r, h, lx, y, lz, axis) => lcyl(f, rot, mat, r, h, lx, y, lz, axis);

    // skid
    B(M.steelBlack, 2.45, 0.14, 1.25, 0, 0.07, 0);
    B(M.steelDark, 0.16, 0.14, 1.0, -1.0, 0.07, 0);
    B(M.steelDark, 0.16, 0.14, 1.0, 1.0, 0.07, 0);
    // housing
    B(M.greenUnit, 2.3, 1.3, 1.1, 0, 0.82, 0);
    B(M.greenUnit, 2.16, 0.12, 1.0, 0, 1.53, 0);
    B(M.steelDark, 2.32, 0.08, 1.12, 0, 0.17, 0);
    // louver vents (front)
    for (let i = 0; i < 8; i++) B(M.steel, 1.05, 0.055, 0.05, -0.42, 0.4 + i * 0.13, -0.56);
    B(M.steelDark, 1.12, 0.08, 0.05, -0.42, 0.34, -0.56);
    // fan housing + blades (separate for spin)
    B(M.steelDark, 0.72, 0.72, 0.06, 0.52, 0.86, -0.57);
    const fanGroup = new THREE.Group();
    const [fx, fz] = f(0.52, -0.6);
    fanGroup.position.set(fx, 0.86, fz);
    fanGroup.rotation.y = rot;
    const bladeMat = M.steelDark;
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.26, 0.02), bladeMat);
      blade.position.set(Math.cos(i * Math.PI / 2) * 0.13, Math.sin(i * Math.PI / 2) * 0.13, 0);
      blade.rotation.z = i * Math.PI / 2;
      fanGroup.add(blade);
    }
    const fanHub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 8), M.steel);
    fanHub.rotation.x = Math.PI / 2;
    fanGroup.add(fanHub);
    root.add(fanGroup);
    updaters.push((t) => { fanGroup.rotation.z = t * 2.2; });
    // control panel + warning labels
    B(M.steelDark, 0.5, 0.4, 0.04, 0.55, 0.55, -0.57);
    lhazard(f, rot, 0.34, 0.2, 0.03, 0.55, 0.32, -0.58);
    B(M.white, 0.4, 0.12, 0.02, 0.55, 0.72, -0.585);
    // fuel cap + exhaust
    B(M.steel, 0.16, 0.08, 0.16, 0.6, 1.62, 0.2);
    C(M.steel, 0.055, 0.7, -0.8, 1.85, 0.3, 'y');
    B(M.steelDark, 0.13, 0.06, 0.13, -0.8, 2.2, 0.3);

    collide(x, z, 1.25, 0.7, 1.6, rot);
    groundShadow(x, z, 2.9, 1.7, rot);
  }

  // ---------------------------------------------------------------------------
  // RAILINGS + STAIRS
  // ---------------------------------------------------------------------------
  function railingRun(x1, z1, x2, z2, h = 1.1) {
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const rot = Math.atan2(-dz, dx); // rotate box length axis (X) to run direction
    const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
    const n = Math.max(2, Math.round(len / 2));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const px = x1 + dx * t, pz = z1 + dz * t;
      add(CYL8, M.yellow, px, h / 2, pz, 0, rot, 0, 0.055, h, 0.055);
    }
    for (const ry of [h * 0.52, h - 0.07]) {
      add(BOX, M.yellow, cx, ry, cz, 0, rot, 0, len, 0.075, 0.075);
    }
    add(BOX, M.yellow, cx, 0.1, cz, 0, rot, 0, len, 0.1, 0.1);
    // thin collider
    const hw = len / 2;
    const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
    colliders.push({
      minX: cx - (hw * c + 0.12 * s), maxX: cx + (hw * c + 0.12 * s),
      minY: 0, maxY: h,
      minZ: cz - (hw * s + 0.12 * c), maxZ: cz + (hw * s + 0.12 * c),
    });
  }

  function dockStairs(x, z, rot, w = 1.7) {
    // 4 steps up to a 1.12m platform against the quay wall (south side)
    const f = frame(x, z, rot);
    const B = (mat, ww, h, d, lx, y, lz) => lbox(f, rot, mat, ww, h, d, lx, y, lz);
    // platform
    B(M.steelDark, 3.2, 0.14, 1.15, 0, 1.05, 0.72);
    for (const s of [-0.8, 0.8]) B(M.steelDark, 0.1, 1.05, 0.1, s * 1.05, 0.525, 0.25);
    // open steel treads, descending away from the platform
    for (let i = 0; i < 4; i++) {
      const y = 1.12 - i * 0.28;
      const lz = 0.05 - i * 0.31;
      B(M.steelDark, w, 0.05, 0.3, 0, y - 0.025, lz);
      lhazard(f, rot, w, 0.035, 0.07, 0, y - 0.01, lz + 0.15);
    }
    // sloped stringers under the treads
    for (const s of [-1, 1]) {
      const [ax, az] = f(s * 0.86, 0.12);
      const [bx, bz] = f(s * 0.86, -0.98);
      beamBetween(M.steelDark, ax, 1.19, az, bx, 0.22, bz, 0.07, 0.22);
    }
    // handrails following the stair slope
    for (const s of [-1, 1]) {
      const [ax, az] = f(s * 0.9, 0.06);
      const [bx, bz] = f(s * 0.9, -0.9);
      add(CYL8, M.yellow, ax, 1.6, az, 0, rot, 0, 0.04, 0.96, 0.04);
      add(CYL8, M.yellow, bx, 0.76, bz, 0, rot, 0, 0.04, 0.96, 0.04);
      beamBetween(M.yellow, ax, 2.08, az, bx, 1.24, bz, 0.05, 0.05);
      beamBetween(M.yellow, ax, 1.67, az, bx, 0.83, bz, 0.04, 0.04);
    }
    // side rails on platform
    const rail = (lx, lz, len, yaw) => {
      const [px, pz] = f(lx, lz);
      for (let i = 0; i <= 2; i++) {
        const t = i / 2;
        const [qx, qz] = f(lx - len / 2 + len * t, lz);
        add(CYL8, M.yellow, qx, 1.6, qz, 0, rot + yaw, 0, 0.04, 1.0, 0.04);
      }
      add(BOX, M.yellow, px, 2.06, pz, 0, rot + yaw, 0, len, 0.06, 0.06);
      add(BOX, M.yellow, px, 1.62, pz, 0, rot + yaw, 0, len, 0.05, 0.05);
    };
    rail(0, 1.28, 3.0, 0);
    rail(-1.55, 0.72, 1.1, Math.PI / 2);
    rail(1.55, 0.72, 1.1, Math.PI / 2);

    collide(x, z, 1.6, 1.05, 1.2, rot);
    groundShadow(x, z, 3.5, 2.9, rot);
    // steps collider
    const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
    const sx = x - s * 0.7, sz = z - c * 0.7;
    colliders.push({ minX: sx - (0.85 * c + 0.7 * s), maxX: sx + (0.85 * c + 0.7 * s), minY: 0, maxY: 0.9, minZ: sz - (0.85 * s + 0.7 * c), maxZ: sz + (0.85 * s + 0.7 * c) });
  }

  function cableRamp(x, z, rot) {
    const f = frame(x, z, rot);
    lbox(f, rot, M.steelBlack, 0.92, 0.025, 0.64, 0, 0.012, 0);
    lhazard(f, rot, 0.56, 0.08, 0.5, 0, 0.055, 0);
    lhazard(f, rot, 0.3, 0.07, 0.34, 0, 0.128, 0);
    for (const s of [-1, 1]) lbox(f, rot, M.steelBlack, 0.84, 0.06, 0.1, 0, 0.03, s * 0.27);
    groundShadow(x, z, 1.15, 0.85, rot);
  }

  function dunnage(x, z, rot, len = 3.2) {
    const f = frame(x, z, rot);
    for (let i = 0; i < 3; i++) {
      const [bx, bz] = f(0, (i - 1) * 0.26);
      add(BOX, M.wood, bx, 0.07 + (i === 2 ? 0.0 : 0), bz, 0, rot + (i - 1) * 0.02, 0, len, 0.13, 0.16);
    }
    groundShadow(x, z, len + 0.3, 1.0, rot);
  }

  function chock(x, z, rot) {
    const f = frame(x, z, rot);
    lhazard(f, rot, 0.3, 0.1, 0.42, 0, 0.05, 0);
    lhazard(f, rot, 0.3, 0.11, 0.22, 0, 0.155, 0.08);
    groundShadow(x, z, 0.5, 0.6, rot);
  }

  // ---------------------------------------------------------------------------
  // LAYOUT  (clear of spawn 0,0 / relays (-12,-6)(12,-4)(0,13) / extract 0,-18)
  // ---------------------------------------------------------------------------
  forklift(-8.6, 12.2, -0.55);
  truck(18.5, -2.4, 0);

  tireStack(-15.9, 11.6, 4);
  tireStack(-14.4, 12.3, 3, 0.05);
  tireStack(20.2, 10.9, 3);
  tireStack(21.1, 4.4, 3);
  tireStack(-19.4, -9.6, 2);
  looseTire(-13.3, 13.3, 0.4);
  looseTire(19.4, 12.4, 1.1);
  looseTire(21.0, 5.9, 0.2);

  jersey(-17.4, -20.6, 0); jersey(-15.3, -20.6, 0); jersey(-13.2, -20.6, 0);
  jersey(-11.1, -20.6, 0);
  jersey(8.4, -20.6, 0); jersey(10.5, -20.6, 0); jersey(12.6, -20.6, 0);
  jersey(14.7, -20.6, 0);
  jersey(15.2, -10.4, 0.35); jersey(15.2, -8.3, 0.35);

  cableReel(-16.4, -12.3, 0.25);
  cableReel(13.4, 13.6, -0.15, 0.8);
  cableReel(-18.6, 4.0, 0.9, 0.75);
  cableReel(-14.8, -13.1, -0.2, 0.7, M.cableBlue);

  palletStack(15.3, 7.2, 4, 0.12);
  palletStack(-12.9, 6.0, 3, -0.2);
  palletStack(16.6, 9.4, 2, 0.35);

  generator(10.9, 11.9, -0.18);

  // generator feed cable running to a junction box
  pipeBetween(M.cable, 11.9, 0.1, 11.35, 12.45, 0.075, 12.05, 0.06);
  pipeBetween(M.cable, 12.45, 0.075, 12.05, 13.0, 0.06, 12.6, 0.06);
  pipeBetween(M.cable, 13.0, 0.06, 12.6, 13.55, 0.06, 13.0, 0.06);
  {
    const jx = 13.72, jz = 13.2, jrot = -0.3;
    const jf = frame(jx, jz, jrot);
    add(BOX, M.steelDark, jx, 0.36, jz, 0, jrot, 0, 0.34, 0.72, 0.22);
    add(BOX, M.steel, jx, 0.75, jz, 0, jrot, 0, 0.4, 0.06, 0.28);
    lhazard(jf, jrot, 0.2, 0.13, 0.02, 0, 0.46, 0.115);
    colliders.push({ minX: jx - 0.3, maxX: jx + 0.3, minY: 0, maxY: 0.8, minZ: jz - 0.3, maxZ: jz + 0.3 });
    groundShadow(jx, jz, 0.7, 0.6);
  }

  warnSign(-2.2, 11.3, 2.5);
  warnSign(14.6, -13.3, -0.7);
  warnSign(5.4, -18.6, 2.9);
  infoSign(19.0, 14.2, -1.2);

  // forklift safety cones
  cone(-6.3, 10.9); cone(-10.6, 10.5); cone(-6.8, 14.0); cone(-10.8, 13.8, 0.4);
  // trailer / loading cones
  cone(16.4, 3.2); cone(16.4, 5.4); cone(14.9, 1.0, 0.8);
  // extraction approach cones
  cone(-4.6, -18.3); cone(4.6, -18.6); cone(-5.2, -15.6); cone(5.3, -15.2, 0.6);

  // quay railings: gaps at the extraction approach and both stair landings
  railingRun(-20.8, -21.4, -19.6, -21.4);
  railingRun(-16.2, -21.4, -4.4, -21.4);
  railingRun(4.4, -21.4, 16.2, -21.4);
  railingRun(19.6, -21.4, 20.8, -21.4);
  railingRun(-21.6, -21.4, -21.6, -12.8);
  railingRun(21.6, -21.4, 21.6, -12.8);

  dockStairs(17.9, -22.6, Math.PI);
  dockStairs(-18.1, -22.6, Math.PI);

  // low clutter: cable ramps and dunnage beams
  cableRamp(13.4, 5.6, 1.15);
  cableRamp(9.2, -11.4, 0.45);
  dunnage(19.8, 12.9, 0.12, 3.4);
  dunnage(-19.6, -4.4, 1.42, 2.8);

  // oil / hydraulic stains by the working machines
  oilStain(-6.1, 10.4, 2.2, 1.6, 0.4);
  oilStain(-10.8, 10.9, 1.4, 1.0, -0.5);
  oilStain(15.8, 2.6, 2.6, 1.8, 0.1);
  oilStain(11.4, 10.6, 1.6, 1.1, 1.1);

  // trailer wheel chocks + a small tool chest by the generator
  chock(17.3, 2.68, 0);
  chock(19.7, 4.82, 0);
  {
    const [bx, bz] = frame(12.05, 12.65, 0)(0, 0);
    add(BOX, M.redUnit, bx, 0.2, bz, 0, 0.2, 0, 0.62, 0.4, 0.36);
    add(BOX, M.steelBlack, bx, 0.42, bz, 0, 0.2, 0, 0.64, 0.04, 0.38);
  }

  // ---------------------------------------------------------------------------
  // Flush merged batches
  // ---------------------------------------------------------------------------
  for (const [mat, b] of batches) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = mat !== M.shadow && mat !== M.stain;
    mesh.receiveShadow = mat !== M.shadow && mat !== M.stain;
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
  }

  const triangleCount = (() => {
    let n = 0;
    root.traverse((o) => {
      if (o.isMesh && o.geometry?.getAttribute('position')) n += o.geometry.getAttribute('position').count / 3;
    });
    return Math.round(n);
  })();

  return {
    root,
    colliders,
    update(t) { for (const fn of updaters) fn(t); },
    info() {
      return {
        meshes: root.children.length,
        triangles: triangleCount,
        colliders: colliders.length,
        materials: batches.size,
      };
    },
  };
}
