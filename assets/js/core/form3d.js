/* ============================================================
   form3d.js — the exercise, rendered: a lit 3D figure doing the rep.

   A smooth mannequin (rounded limbs, shaped torso, hands and feet) built
   from the poses in pose3d.js, on a floor with a soft shadow, with the
   bench, bar, dumbbells or cable it uses. The muscle doing the work is
   lit in the skin's accent. It turns slowly so you see it from more than
   one side, and a drag turns it by hand. Colours come from the skin.

   three.js (MIT, assets/vendor) is loaded only when this opens.
   mountForm3D() resolves to null where WebGL is missing; the caller then
   shows the flat diagram.
   ============================================================ */

import { frame3d, gear3d, isFront, repT, MUSCLES } from './pose3d.js';
import { formOf, POSES } from './form.js';

let THREE = null;
const loadThree = async () => (THREE ||= await import('../../vendor/three.module.min.js'));

const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function palette(){
  const C = THREE.Color;
  const ink = new C(css('--ink') || '#222'), surf = new C(css('--surface') || '#f4f2ee'), bg = new C(css('--bg') || '#f4f2ee');
  const accent = new C(css('--accent-1') || '#c0502a');
  const dark = bg.getHSL({}).l < 0.4;
  return {
    dark,
    body: dark ? new C('#b9b4ac') : new C('#d9d2c7').lerp(ink, 0.06),
    joint: dark ? new C('#a39e96') : new C('#c9c1b5'),
    accent,
    metal: dark ? new C('#4a4d52') : new C('#3a3d42'),
    pad: dark ? new C('#2f3135') : ink.clone().lerp(surf, 0.18),
    floor: surf.clone().lerp(ink, dark ? 0.12 : 0.05),
  };
}

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const UP = () => new THREE.Vector3(0, 1, 0);

/* A round bone between two points: a cylinder plus a ball at each end. */
function limb(scene, mat, r, rEnd = r){
  const g = new THREE.CylinderGeometry(rEnd, r, 1, 20, 1, true);
  const mesh = new THREE.Mesh(g, mat);
  const ballA = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat);
  const ballB = new THREE.Mesh(new THREE.SphereGeometry(rEnd, 20, 14), mat);
  for (const x of [mesh, ballA, ballB]){ x.castShadow = true; x.receiveShadow = true; scene.add(x); }
  const q = new THREE.Quaternion(), dir = new THREE.Vector3();
  return {
    set(a, b){
      const A = V(a), B = V(b);
      dir.subVectors(B, A); const len = Math.max(1e-4, dir.length());
      mesh.position.copy(A).addScaledVector(dir, 0.5);
      q.setFromUnitVectors(UP(), dir.normalize());
      mesh.quaternion.copy(q);
      mesh.scale.set(1, len, 1);
      ballA.position.copy(A); ballB.position.copy(B);
    },
    material(m){ mesh.material = m; ballA.material = m; ballB.material = m; },
  };
}

/* An oval solid (torso, pelvis, head) placed by a basis: centre, up, across. */
function oval(scene, mat, rx, ry, rz){
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 22), mat);
  mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
  const m4 = new THREE.Matrix4();
  return {
    set(centre, up, across, sx = 1, sy = 1){
      const u = up.clone().normalize();
      const x = across.clone().addScaledVector(u, -across.dot(u)).normalize();
      const z = new THREE.Vector3().crossVectors(x, u).normalize();
      m4.makeBasis(x, u, z);
      mesh.quaternion.setFromRotationMatrix(m4);
      mesh.position.copy(centre);
      mesh.scale.set(rx * sx, ry * sy, rz);
    },
    material(m){ mesh.material = m; },
  };
}

/**
 * Mount the figure for an exercise name into an element. Resolves to { stop } or null.
 */
export async function mountForm3D(el, name){
  const key = formOf(name);
  if (!key || !el) return null;
  // No 3D on this phone: say so quietly, before downloading anything.
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2') || probe.getContext('webgl');
  if (!gl) return null;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  try{ await loadThree(); }catch{ return null; }
  let renderer;
  try{
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  }catch{ return null; }
  if (!renderer.getContext()) return null;

  const pal = palette();
  const W = () => Math.max(200, el.clientWidth), H = () => Math.max(220, el.clientHeight);
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(W(), H());
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  el.appendChild(renderer.domElement);
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab';

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, pal.dark ? 0x30302c : 0xb8b0a4, pal.dark ? 1.1 : 1.35));
  const sun = new THREE.DirectionalLight(0xffffff, pal.dark ? 2.2 : 2.4);
  sun.position.set(1.6, 3.4, 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -2; sun.shadow.camera.right = 2; sun.shadow.camera.top = 2.5; sun.shadow.camera.bottom = -1.5;
  sun.shadow.radius = 6; sun.shadow.bias = -0.0008;
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0xffffff, 0.7); rim.position.set(-2, 2, -2); scene.add(rim);

  // floor: a soft round patch, fading out at the edge, that takes the shadow
  const fade = document.createElement('canvas'); fade.width = fade.height = 128;
  const fx = fade.getContext('2d'), grad = fx.createRadialGradient(64, 64, 8, 64, 64, 64);
  // (an alpha map reads brightness: white shows, black is clear)
  grad.addColorStop(0, '#fff'); grad.addColorStop(0.55, '#ddd'); grad.addColorStop(1, '#000');
  fx.fillStyle = '#000'; fx.fillRect(0, 0, 128, 128); fx.fillStyle = grad; fx.fillRect(0, 0, 128, 128);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1.5, 64),
    new THREE.MeshStandardMaterial({ color: pal.floor, roughness: 1, transparent: true, alphaMap: new THREE.CanvasTexture(fade), depthWrite: false }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

  // ---- materials: an anatomy-class figure. Muscle in a deep red with fibres running
  // along it, tendons and joints pale, and the muscles the movement works lit bright
  // red, glowing harder as the rep is lifted.
  const fibre = document.createElement('canvas'); fibre.width = 256; fibre.height = 16;
  const fc = fibre.getContext('2d');
  for (let x = 0; x < 256; x++){ const v = 200 + Math.round(40 * Math.sin(x * 1.7) * Math.sin(x * 0.23) + 15 * Math.random()); fc.fillStyle = `rgb(${v},${v},${v})`; fc.fillRect(x, 0, 1, 16); }
  const fibreTex = new THREE.CanvasTexture(fibre); fibreTex.wrapS = fibreTex.wrapT = THREE.RepeatWrapping; fibreTex.repeat.set(3, 1);
  const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.48, metalness: 0.02, ...o });
  // The muscles at rest are a muted rose, so the ones working stand out in full red.
  const deep = M(pal.dark ? '#7d5a55' : '#a7817a');
  const muscle = M(pal.dark ? '#94706a' : '#c09a91', { map: fibreTex, bumpMap: fibreTex, bumpScale: 0.6 });
  const warm = M('#d0705c', { map: fibreTex, bumpMap: fibreTex, bumpScale: 0.6, emissive: new THREE.Color('#c8442c'), emissiveIntensity: 0.1 });
  const hot = M('#e02a17', { map: fibreTex, bumpMap: fibreTex, bumpScale: 0.6, emissive: new THREE.Color('#ff2a10'), emissiveIntensity: 0.3 });
  const tendon = M(pal.dark ? '#cdbfa9' : '#eadcc6', { roughness: 0.62 });
  const metal = new THREE.MeshStandardMaterial({ color: pal.metal, roughness: 0.32, metalness: 0.7 });
  const padMat = new THREE.MeshStandardMaterial({ color: pal.pad, roughness: 0.8 });
  const cableMat = new THREE.MeshStandardMaterial({ color: pal.accent, roughness: 0.5 });
  const [primary = [], secondary = []] = MUSCLES[key] || [];
  const matFor = name => primary.includes(name) ? hot : secondary.includes(name) ? warm : muscle;

  // ---- the body: deep tissue along each bone, then the muscles on top of it
  const parts = {
    upper: limb(scene, deep, 0.036, 0.03), fore: limb(scene, deep, 0.03, 0.022),
    upper2: limb(scene, deep, 0.036, 0.03), fore2: limb(scene, deep, 0.03, 0.022),
    thigh: limb(scene, deep, 0.06, 0.042), shin: limb(scene, deep, 0.04, 0.03),
    thigh2: limb(scene, deep, 0.06, 0.042), shin2: limb(scene, deep, 0.04, 0.03),
    neck: limb(scene, muscle, 0.045, 0.04),
    chest: oval(scene, deep, 0.15, 0.19, 0.1), belly: oval(scene, deep, 0.125, 0.15, 0.085), pelvis: oval(scene, deep, 0.14, 0.095, 0.095),
    head: oval(scene, tendon, 0.083, 0.105, 0.095),
    hand: oval(scene, tendon, 0.04, 0.05, 0.022), hand2: oval(scene, tendon, 0.04, 0.05, 0.022),
    foot: oval(scene, tendon, 0.045, 0.03, 0.115), foot2: oval(scene, tendon, 0.045, 0.03, 0.115),
  };
  const knees = [0, 1].map(() => oval(scene, tendon, 0.04, 0.045, 0.04));
  const elbows = [0, 1].map(() => oval(scene, tendon, 0.03, 0.03, 0.03));
  // one oval per muscle belly; [name, radii across, along (fraction of the bone), depth]
  const belly = (name, rx, ry, rz) => ({ m: oval(scene, matFor(name), rx, ry, rz), name });
  const mus = {
    pec: [belly('pecs', 0.085, 0.07, 0.034), belly('pecs', 0.085, 0.07, 0.034)],
    abs: [0, 1, 2, 3, 4, 5].map(() => belly('abs', 0.032, 0.036, 0.018)),
    obl: [belly('obliques', 0.04, 0.085, 0.055), belly('obliques', 0.04, 0.085, 0.055)],
    lat: [belly('lats', 0.06, 0.135, 0.04), belly('lats', 0.06, 0.135, 0.04)],
    trap: [belly('traps', 0.13, 0.06, 0.04)],
    low: [belly('lowerback', 0.03, 0.1, 0.03), belly('lowerback', 0.03, 0.1, 0.03)],
    glute: [belly('glutes', 0.075, 0.08, 0.06), belly('glutes', 0.075, 0.08, 0.06)],
    delt: [0, 1].map(() => ({ front: belly('frontdelts', 0.04, 0.055, 0.035), side: belly('delts', 0.045, 0.06, 0.04), rear: belly('reardelts', 0.04, 0.055, 0.035) })),
    bic: [belly('biceps', 0.032, 1, 0.034), belly('biceps', 0.032, 1, 0.034)],
    tri: [belly('triceps', 0.036, 1, 0.036), belly('triceps', 0.036, 1, 0.036)],
    flex: [belly('forearms', 0.028, 1, 0.026), belly('forearms', 0.028, 1, 0.026)],
    ext: [belly('forearms', 0.026, 1, 0.024), belly('forearms', 0.026, 1, 0.024)],
    quad: [belly('quads', 0.052, 1, 0.048), belly('quads', 0.052, 1, 0.048)],
    vmo: [belly('quads', 0.034, 0.07, 0.034), belly('quads', 0.034, 0.07, 0.034)],
    ham: [belly('hamstrings', 0.046, 1, 0.044), belly('hamstrings', 0.046, 1, 0.044)],
    add: [belly('quads', 0.035, 1, 0.035), belly('quads', 0.035, 1, 0.035)],
    calf: [0, 1].map(() => [belly('calves', 0.026, 1, 0.034), belly('calves', 0.026, 1, 0.034)]),
    tib: [belly('calves', 0.018, 1, 0.018), belly('calves', 0.018, 1, 0.018)],
  };
  mus.add.forEach(x => x.m.material(muscle));       // adductors: never the target here
  mus.tib.forEach(x => x.m.material(muscle));

  // ---- the gear
  const G = gear3d(key), front = isFront(key);
  for (const [a, b, depth] of G.boards){
    const A = V(a), B = V(b), len = A.distanceTo(B);
    // tall and upright: a post (a cable column), not a panel
    if (len > 1 && Math.abs(A.x - B.x) < 0.05){
      const z = front ? 0 : -0.3;
      limb(scene, metal, 0.03).set([A.x, A.y, z], [B.x, B.y, z]);
      continue;
    }
    const box = new THREE.Mesh(new THREE.BoxGeometry(len + 0.04, 0.055, depth), padMat);
    box.position.copy(A).add(B).multiplyScalar(0.5);
    box.rotation.z = Math.atan2(B.y - A.y, B.x - A.x);
    box.castShadow = true; box.receiveShadow = true; scene.add(box);
  }
  for (const [a, b] of G.bars){
    const bar = limb(scene, metal, 0.016); bar.set(a, b);
  }
  // Cable machines: a column off to the side of the body, an arm out to the pulley, the cable to the hand.
  const cables = G.anchors.map(a => {
    const side = front ? Math.sign(a[0] || 1) : 0;
    const col = front ? [a[0] + side * 0.12, 0, a[2]] : [a[0], 0, (a[2] >= 0 ? 1 : -1) * 0.55];
    const top = Math.max(a[1], 0.25) + 0.12;
    limb(scene, metal, 0.032).set(col, [col[0], top, col[2]]);
    limb(scene, metal, 0.018).set([col[0], a[1] + 0.06, col[2]], [a[0], a[1] + 0.06, a[2]]);
    const pulley = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.014, 10, 24), metal);
    pulley.position.copy(V(a)); pulley.rotation.y = front ? 0 : Math.PI / 2; pulley.castShadow = true; scene.add(pulley);
    return limb(scene, cableMat, 0.006);
  });
  const P = POSES[key] || {};   // gear flags: load (dumbbells), plate (leg press), pad (machine roller)
  const bells = [];
  if (P.load) for (let i = 0; i < 2; i++){
    const g = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 12), metal);
    handle.rotation.x = Math.PI / 2; g.add(handle);
    for (const z of [-0.085, 0.085]){
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.045, 24), metal);
      plate.rotation.x = Math.PI / 2; plate.position.z = z; plate.castShadow = true; g.add(plate);
    }
    scene.add(g); bells.push(g);
  }
  let sled = null, roller = null;
  if (P.plate){ sled = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 0.46), padMat); sled.castShadow = true; scene.add(sled); }
  if (P.pad){ roller = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.42, 20), padMat); roller.rotation.x = Math.PI / 2; roller.castShadow = true; scene.add(roller); }

  // ---- placing a frame
  const perp = (v, axis) => v.clone().addScaledVector(axis, -v.dot(axis));
  /* A muscle on a bone: `at` along it (0 at a, 1 at b), pushed toward `side` by `off`,
     its length a fraction `frac` of the bone. */
  const onBone = (o, a, b, at, side, off, frac = null) => {
    const A = V(a), B = V(b), axis = B.clone().sub(A), len = axis.length(); axis.normalize();
    const c = A.clone().addScaledVector(axis, len * at).addScaledVector(side, off);
    o.m.set(c, axis, new THREE.Vector3().crossVectors(axis, side), 1, frac == null ? 1 : len * frac);
  };
  // The side a limb bends toward (the biceps side of the upper arm, the calf side of the shin), or a fallback.
  const bendSide = (a, b, c, fallback) => {
    const axis = V(b).sub(V(a)).normalize();
    const p = perp(V(c).sub(V(b)), axis);
    if (p.length() < 0.04) return perp(fallback, axis).normalize();
    return p.normalize();
  };

  const place = t => {
    const J = frame3d(key, t);
    const shC = V(J.sh).add(V(J.sh2)).multiplyScalar(0.5);
    const hpC = front ? new THREE.Vector3(J.hp[0], J.hp[1], 0) : V(J.hp).add(V(J.hp2)).multiplyScalar(0.5);
    const up = shC.clone().sub(hpC), across = V(J.sh).sub(V(J.sh2));
    if (across.lengthSq() < 1e-6) across.set(0, 0, 1);
    const torsoLen = up.length(), u = up.clone().normalize();
    const ac = perp(across, u).normalize();
    // forward: the way the chest faces (side view: +x; front view: toward the viewer)
    const fwd = front ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3().crossVectors(u, ac).normalize();
    parts.chest.set(shC.clone().addScaledVector(up, -0.32), up, across, 1, torsoLen / 0.52);
    parts.belly.set(hpC.clone().addScaledVector(up, 0.38), up, across, 1, torsoLen / 0.6);
    parts.pelvis.set(hpC.clone().addScaledVector(up, 0.06), up, across);
    const headUp = V(J.hd).sub(shC);
    parts.neck.set(shC.clone().addScaledVector(up, -0.02).toArray(), shC.clone().addScaledVector(headUp, 0.55).toArray());
    parts.head.set(V(J.hd), headUp, across);

    // torso muscles, in the torso's own frame
    const at = (fy, fx, fz) => shC.clone().addScaledVector(u, -fy * torsoLen).addScaledVector(ac, fx).addScaledVector(fwd, fz);
    mus.pec.forEach((o, i) => o.m.set(at(0.2, i ? -0.075 : 0.075, 0.085), up, across));
    mus.abs.forEach((o, i) => o.m.set(at(0.5 + Math.floor(i / 2) * 0.13, i % 2 ? -0.034 : 0.034, 0.078), up, across));
    mus.obl.forEach((o, i) => o.m.set(at(0.68, i ? -0.11 : 0.11, 0.025), up, across));
    mus.lat.forEach((o, i) => o.m.set(at(0.38, i ? -0.1 : 0.1, -0.06), up.clone().addScaledVector(ac, i ? 0.25 : -0.25), across));
    mus.trap[0].m.set(at(0.02, 0, -0.045), up, across);
    mus.low.forEach((o, i) => o.m.set(at(0.78, i ? -0.035 : 0.035, -0.07), up, across));
    mus.glute.forEach((o, i) => o.m.set(hpC.clone().addScaledVector(u, -0.02).addScaledVector(ac, i ? -0.075 : 0.075).addScaledVector(fwd, -0.075), up, across));

    // arms
    const sh = V(J.sh).addScaledVector(u, -0.03), sh2 = V(J.sh2).addScaledVector(u, -0.03);
    parts.upper.set(sh.toArray(), J.el); parts.fore.set(J.el, J.ha);
    parts.upper2.set(sh2.toArray(), J.el2); parts.fore2.set(J.el2, J.ha2);
    [[sh, J.el, J.ha, 0], [sh2, J.el2, J.ha2, 1]].forEach(([s0, e, h, i]) => {
      const front1 = bendSide(s0.toArray(), e, h, fwd);                    // biceps side
      onBone(mus.bic[i], s0.toArray(), e, 0.55, front1, 0.026, 0.42);
      onBone(mus.tri[i], s0.toArray(), e, 0.42, front1, -0.03, 0.46);
      const ff = bendSide(e, h, s0.toArray(), front1.clone().negate()).negate(); // forearm flexors face the biceps
      onBone(mus.flex[i], e, h, 0.3, ff, 0.018, 0.36);
      onBone(mus.ext[i], e, h, 0.3, ff, -0.018, 0.36);
      elbows[i].set(V(e), V(e).sub(s0), across);
      const d = mus.delt[i], out = s0.clone().sub(shC); out.y = 0; out.normalize();
      d.side.m.set(s0.clone().addScaledVector(out, 0.035).addScaledVector(u, -0.01), V(e).sub(s0), across);
      d.front.m.set(s0.clone().addScaledVector(fwd, 0.035).addScaledVector(out, 0.012), V(e).sub(s0), across);
      d.rear.m.set(s0.clone().addScaledVector(fwd, -0.035).addScaledVector(out, 0.012), V(e).sub(s0), across);
    });

    // legs
    const hpL = front ? new THREE.Vector3(J.kn[0] * 0.6 + hpC.x * 0.4, hpC.y, 0) : V(J.hp);
    const hpR = front ? new THREE.Vector3(J.kn2[0] * 0.6 + hpC.x * 0.4, hpC.y, 0) : V(J.hp2);
    parts.thigh.set(hpL.toArray(), J.kn); parts.shin.set(J.kn, J.an);
    parts.thigh2.set(hpR.toArray(), J.kn2); parts.shin2.set(J.kn2, J.an2);
    const flat = fwd.clone(); flat.y = 0; if (flat.lengthSq() < 1e-4) flat.set(1, 0, 0); flat.normalize();
    [[hpL, J.kn, J.an, 0, parts.foot], [hpR, J.kn2, J.an2, 1, parts.foot2]].forEach(([h, k, an, i, foot]) => {
      const hamSide = bendSide(h.toArray(), k, an, fwd.clone().negate());  // the knee folds the shin toward the hamstrings
      const quadSide = hamSide.clone().negate();
      onBone(mus.quad[i], h.toArray(), k, 0.47, quadSide, 0.03, 0.46);
      onBone(mus.vmo[i], h.toArray(), k, 0.82, quadSide.clone().add(ac.clone().multiplyScalar(i ? 0.7 : -0.7)).normalize(), 0.035);
      onBone(mus.ham[i], h.toArray(), k, 0.5, hamSide, 0.03, 0.42);
      onBone(mus.add[i], h.toArray(), k, 0.32, ac.clone().multiplyScalar(i ? 1 : -1), 0.03, 0.32);
      knees[i].set(V(k), V(k).sub(h), across);
      // the calf is on the back of the shin: away from where the foot points
      const back = perp(flat.clone().negate(), V(an).sub(V(k)).normalize()).normalize();
      const sideV = new THREE.Vector3().crossVectors(V(an).sub(V(k)).normalize(), back);
      mus.calf[i].forEach((o, j) => onBone(o, k, an, 0.3, back.clone().addScaledVector(sideV, j ? 0.6 : -0.6).normalize(), 0.03, 0.26));
      onBone(mus.tib[i], k, an, 0.42, back.clone().negate(), 0.024, 0.34);
      // feet: flat to the floor when standing, toes the way the body faces, heel just behind the ankle
      const shinDir = V(an).sub(V(k)).normalize();
      foot.set(V(an).addScaledVector(flat, 0.055).add(new THREE.Vector3(0, -0.018, 0)), shinDir.clone().negate().lerp(UP(), 0.55),
        new THREE.Vector3().crossVectors(flat, UP()));
    });

    const fore = V(J.ha).sub(V(J.el)), fore2 = V(J.ha2).sub(V(J.el2));
    parts.hand.set(V(J.ha).addScaledVector(fore.clone().normalize(), 0.035), fore, across);
    parts.hand2.set(V(J.ha2).addScaledVector(fore2.clone().normalize(), 0.035), fore2, across);
    bells.forEach((g, i) => g.position.copy(V(i ? J.ha2 : J.ha)).addScaledVector((i ? fore2 : fore).clone().normalize(), 0.035));
    cables.forEach((c, i) => c.set(G.anchors[i], i ? J.ha2 : J.ha));
    if (sled){ sled.position.copy(V(J.an)).addScaledVector(V(J.an).sub(V(J.kn)).normalize(), 0.05); sled.position.z = 0;
      sled.rotation.z = Math.atan2(J.an[1] - J.kn[1], J.an[0] - J.kn[0]); }
    if (roller){ roller.position.set(J.an[0] + 0.02, J.an[1] + 0.05, 0); }
    // the working muscle glows harder as the weight goes up
    hot.emissiveIntensity = 0.2 + 0.45 * t;
    return J;
  };

  // ---- framing: everything the rep touches, from a three-quarter view
  const box = new THREE.Box3();
  for (const t of [0, 0.5, 1]){ const J = frame3d(key, t); for (const p of Object.values(J)) box.expandByPoint(V(p)); }
  for (const a of G.anchors) box.expandByPoint(V(a));
  for (const [a, b] of G.boards){ box.expandByPoint(V(a)); box.expandByPoint(V(b)); }
  box.expandByPoint(new THREE.Vector3(box.min.x, 0, box.min.z));
  const centre = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  floor.position.set(centre.x, 0, centre.z);
  const camera = new THREE.PerspectiveCamera(28, W() / H(), 0.05, 40);
  const radius = Math.max(size.x, size.y, size.z) * 0.55 + 0.28;
  const dist = radius / Math.sin((camera.fov * Math.PI / 180) / 2) * 0.9;
  const baseAz = front ? 0.45 : 0.6;           // side-on for side movements, a little round so depth reads
  let az = baseAz, el2 = 0.2, drag = null, lastTouch = 0;

  const aim = () => {
    camera.position.set(centre.x + Math.sin(az) * Math.cos(el2) * dist, centre.y + Math.sin(el2) * dist, centre.z + Math.cos(az) * Math.cos(el2) * dist);
    camera.lookAt(centre);
  };

  const cvs = renderer.domElement;
  // If the phone takes the graphics away (memory, too many at once), stop cleanly rather than throw every frame.
  cvs.addEventListener('webglcontextlost', e => { e.preventDefault(); stop(); el.dispatchEvent(new Event('form3d-lost')); });
  const down = e => { drag = { x: e.clientX, y: e.clientY, az, el: el2 }; cvs.setPointerCapture?.(e.pointerId); cvs.style.cursor = 'grabbing'; };
  const move = e => {
    if (!drag) return;
    az = drag.az - (e.clientX - drag.x) * 0.012;
    el2 = Math.max(-0.05, Math.min(0.9, drag.el + (e.clientY - drag.y) * 0.006));
    lastTouch = performance.now();
    if (still) draw(1);
  };
  const up2 = () => { drag = null; cvs.style.cursor = 'grab'; lastTouch = performance.now(); };
  cvs.addEventListener('pointerdown', down);
  cvs.addEventListener('pointermove', move);
  cvs.addEventListener('pointerup', up2); cvs.addEventListener('pointercancel', up2);

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const draw = t => { place(t); aim(); renderer.render(scene, camera); };
  const resize = () => { renderer.setSize(W(), H()); camera.aspect = W() / H(); camera.updateProjectionMatrix(); if (still) draw(1); };
  const ro = new ResizeObserver(resize); ro.observe(el);

  let raf = 0, alive = true;
  const t0 = performance.now();
  const loop = now => {
    if (!alive || !el.isConnected){ stop(); return; }
    const sec = (now - t0) / 1000;
    // a slow sway round the figure, unless it is being turned by hand
    if (!drag && now - lastTouch > 2500) az += ((baseAz + Math.sin(sec * 0.3) * 0.45) - az) * 0.02;
    draw(repT(sec));
    raf = requestAnimationFrame(loop);
  };
  if (still) draw(1); else raf = requestAnimationFrame(loop);

  function stop(){
    if (!alive) return;
    alive = false;
    cancelAnimationFrame(raf); ro.disconnect();
    scene.traverse(o => { o.geometry?.dispose?.(); });
    for (const m of [deep, muscle, warm, hot, tendon, metal, padMat, cableMat, floor.material]) m.dispose();
    fibreTex.dispose();
    renderer.dispose();
    renderer.forceContextLoss?.();
    cvs.remove();
  }
  return { stop, key };
}
