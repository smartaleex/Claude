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

import { frame3d, gear3d, isFront, worked, repT } from './pose3d.js';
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

  const skin = new THREE.MeshStandardMaterial({ color: pal.body, roughness: 0.55, metalness: 0.02 });
  const jointMat = new THREE.MeshStandardMaterial({ color: pal.joint, roughness: 0.6 });
  const hot = new THREE.MeshStandardMaterial({ color: pal.accent, roughness: 0.45, emissive: pal.accent, emissiveIntensity: 0.18 });
  const metal = new THREE.MeshStandardMaterial({ color: pal.metal, roughness: 0.32, metalness: 0.7 });
  const padMat = new THREE.MeshStandardMaterial({ color: pal.pad, roughness: 0.8 });
  const cableMat = new THREE.MeshStandardMaterial({ color: pal.accent, roughness: 0.5 });
  const work = worked(key);

  // ---- the body
  const parts = {
    upper: limb(scene, skin, 0.047, 0.041), fore: limb(scene, skin, 0.04, 0.032),
    upper2: limb(scene, skin, 0.047, 0.041), fore2: limb(scene, skin, 0.04, 0.032),
    thigh: limb(scene, skin, 0.075, 0.056), shin: limb(scene, skin, 0.054, 0.04),
    thigh2: limb(scene, skin, 0.075, 0.056), shin2: limb(scene, skin, 0.054, 0.04),
    neck: limb(scene, skin, 0.045, 0.045),
    chest: oval(scene, skin, 0.17, 0.2, 0.11), belly: oval(scene, skin, 0.14, 0.15, 0.1), pelvis: oval(scene, skin, 0.15, 0.1, 0.1),
    head: oval(scene, skin, 0.085, 0.105, 0.095),
    delt: oval(scene, jointMat, 0.06, 0.06, 0.06), delt2: oval(scene, jointMat, 0.06, 0.06, 0.06),
    hand: oval(scene, skin, 0.042, 0.05, 0.03), hand2: oval(scene, skin, 0.042, 0.05, 0.03),
    foot: oval(scene, skin, 0.05, 0.035, 0.11), foot2: oval(scene, skin, 0.05, 0.035, 0.11),
  };
  if (work.has('arm')) for (const k of ['upper', 'upper2']) parts[k].material(hot);
  if (work.has('thigh')) for (const k of ['thigh', 'thigh2']) parts[k].material(hot);
  if (work.has('shin')) for (const k of ['shin', 'shin2']) parts[k].material(hot);
  if (work.has('torso')) for (const k of ['chest', 'belly']) parts[k].material(hot);
  if (work.has('pelvis')) parts.pelvis.material(hot);
  if (work.has('shoulder')) for (const k of ['delt', 'delt2']) parts[k].material(hot);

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
  const place = t => {
    const J = frame3d(key, t);
    const shC = V(J.sh).add(V(J.sh2)).multiplyScalar(0.5);
    const hpC = V(J.hp).add(V(J.hp2 || [J.hp[0], J.hp[1], -J.hp[2]])).multiplyScalar(0.5);
    if (front){ hpC.set(J.hp[0], J.hp[1], 0); }
    const up = shC.clone().sub(hpC), across = V(J.sh).sub(V(J.sh2));
    if (across.lengthSq() < 1e-6) across.set(0, 0, 1);
    const torsoLen = up.length();
    parts.chest.set(shC.clone().addScaledVector(up, -0.32), up, across, 1, torsoLen / 0.52);
    parts.belly.set(hpC.clone().addScaledVector(up, 0.38), up, across, 1, torsoLen / 0.6);
    parts.pelvis.set(hpC.clone().addScaledVector(up, 0.06), up, across);
    const headUp = V(J.hd).sub(shC);
    parts.neck.set(shC.clone().addScaledVector(up, -0.02).toArray(), shC.clone().addScaledVector(headUp, 0.55).toArray());
    parts.head.set(V(J.hd), headUp, across);
    const sh = V(J.sh).addScaledVector(up, -0.06 / Math.max(0.2, torsoLen)), sh2 = V(J.sh2).addScaledVector(up, -0.06 / Math.max(0.2, torsoLen));
    parts.delt.set(sh, up, across); parts.delt2.set(sh2, up, across);
    parts.upper.set(sh.toArray(), J.el); parts.fore.set(J.el, J.ha);
    parts.upper2.set(sh2.toArray(), J.el2); parts.fore2.set(J.el2, J.ha2);
    const hpL = front ? new THREE.Vector3(J.kn[0] * 0.6 + hpC.x * 0.4, hpC.y, 0) : V(J.hp);
    const hpR = front ? new THREE.Vector3(J.kn2[0] * 0.6 + hpC.x * 0.4, hpC.y, 0) : V(J.hp2);
    parts.thigh.set(hpL.toArray(), J.kn); parts.shin.set(J.kn, J.an);
    parts.thigh2.set(hpR.toArray(), J.kn2); parts.shin2.set(J.kn2, J.an2);
    const fwd = new THREE.Vector3().crossVectors(across, up).normalize();
    if (front) fwd.set(0, 0, 1);
    const flat = fwd.clone(); flat.y = 0; if (flat.lengthSq() < 1e-4) flat.set(1, 0, 0); flat.normalize();
    for (const [f, a, k] of [[parts.foot, J.an, J.kn], [parts.foot2, J.an2, J.kn2]]){
      const shin = V(a).sub(V(k)).normalize();
      // feet point along the body's forward, flat to the floor when standing
      f.set(V(a).addScaledVector(flat, 0.06).add(new THREE.Vector3(0, -0.01, 0)), shin.clone().negate().lerp(UP(), 0.3), flat.clone().cross(UP()));
    }
    const fore = V(J.ha).sub(V(J.el)), fore2 = V(J.ha2).sub(V(J.el2));
    parts.hand.set(V(J.ha).addScaledVector(fore.normalize(), 0.035), fore, across);
    parts.hand2.set(V(J.ha2).addScaledVector(fore2.normalize(), 0.035), fore2, across);
    bells.forEach((g, i) => g.position.copy(V(i ? J.ha2 : J.ha)).addScaledVector(i ? fore2 : fore, 0.035));
    cables.forEach((c, i) => c.set(G.anchors[i], i ? J.ha2 : J.ha));
    if (sled){ sled.position.copy(V(J.an)).addScaledVector(V(J.an).sub(V(J.kn)).normalize(), 0.05); sled.position.z = 0;
      sled.rotation.z = Math.atan2(J.an[1] - J.kn[1], J.an[0] - J.kn[0]); }
    if (roller){ roller.position.set(J.an[0] + 0.02, J.an[1] + 0.05, 0); }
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
    for (const m of [skin, jointMat, hot, metal, padMat, cableMat, floor.material]) m.dispose();
    renderer.dispose();
    renderer.forceContextLoss?.();
    cvs.remove();
  }
  return { stop, key };
}
