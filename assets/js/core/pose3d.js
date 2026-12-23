/* ============================================================
   pose3d.js — the exercise poses of form.js, in three dimensions.

   form.js keeps each movement as two flat poses (start and end of the rep,
   seen from the side or the front). This turns them into a body in metres
   that moves properly between the two:

   - Joints turn rather than slide. Each bone keeps its length and swings
     through the angle between the two poses, starting from the joint that
     moves least (the feet in a squat, the hands on the bar in a pull-up),
     so a curl's hand travels an arc instead of a straight line.
   - Side-view poses get depth: the near arm and leg where the drawing has
     them, the far ones mirrored behind (or as drawn, where a pose gives
     them, like a split squat's back leg).
   - The tempo is a lifter's: up in about a second, a short squeeze, down
     slower, a breath at the bottom.

   Pure maths, no drawing: core/form3d.js renders it. Unit-tested.
   ============================================================ */

import { POSES } from './form.js';

export const SCALE = 60;            // drawing units per metre
const FLOOR = 114;                  // the drawing's floor line, in drawing units
const SIDE = { sh: 0.19, el: 0.23, ha: 0.24, hp: 0.1, kn: 0.11, an: 0.12 };

/* The skeleton, as pairs. A pose uses the ones whose joints it has. */
export const BONES = [
  ['sh', 'el'], ['el', 'ha'], ['sh', 'hd'], ['sh', 'hp'], ['hp', 'kn'], ['kn', 'an'],
  ['sh2', 'el2'], ['el2', 'ha2'], ['sh', 'sh2'], ['sh2', 'hp'], ['hp', 'kn2'], ['kn2', 'an2'],
];

export const isFront = key => !!POSES[key]?.A.sh2;

/* The joint that moves least between the two ends: everything is built out from it. */
const PREFER = ['an', 'hp', 'kn', 'ha', 'sh', 'hd', 'el'];
export function rootOf(key){
  const { A, B } = POSES[key];
  let best = null, bestD = Infinity;
  for (const k of Object.keys(A)){
    const b = B[k] || A[k];
    const d = Math.hypot(b[0] - A[k][0], b[1] - A[k][1]) + PREFER.indexOf(k) * 0.01 + (PREFER.includes(k) ? 0 : 0.5);
    if (d < bestD){ bestD = d; best = k; }
  }
  return best;
}

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/** The flat pose at t (0 start, 1 end), with every bone turning about its parent joint. */
export function pose2dAt(key, t){
  const { A, B: B0 } = POSES[key];
  const B = { ...A, ...B0 };
  const root = rootOf(key);
  const out = { [root]: [A[root][0] + (B[root][0] - A[root][0]) * t, A[root][1] + (B[root][1] - A[root][1]) * t] };
  const queue = [root];
  while (queue.length){
    const u = queue.shift();
    for (const [a, b] of BONES){
      const v = a === u ? b : b === u ? a : null;
      if (!v || out[v] || !A[v] || !A[u]) continue;
      const va = [A[v][0] - A[u][0], A[v][1] - A[u][1]], vb = [B[v][0] - B[u][0], B[v][1] - B[u][1]];
      const la = Math.hypot(...va), lb = Math.hypot(...vb);
      const aa = Math.atan2(va[1], va[0]), ab = Math.atan2(vb[1], vb[0]);
      const ang = aa + wrap(ab - aa) * t, len = la + (lb - la) * t;
      out[v] = [out[u][0] + Math.cos(ang) * len, out[u][1] + Math.sin(ang) * len];
      queue.push(v);
    }
  }
  for (const k of Object.keys(A)) if (!out[k]) out[k] = [A[k][0] + (B[k][0] - A[k][0]) * t, A[k][1] + (B[k][1] - A[k][1]) * t];
  return out;
}

const m = ([x, y]) => [(x - 60) / SCALE, (FLOOR - y) / SCALE];

/** A flat pose as joints in metres: x forward (side view) or across (front view), y up, z toward the viewer's side. */
export function joints3d(key, p2){
  const J = {};
  if (isFront(key)){
    for (const [k, v] of Object.entries(p2)){ const [x, y] = m(v); J[k] = [x, y, 0]; }
    if (!J.kn2){ J.kn2 = [-J.kn[0] + 0, J.kn[1], 0]; J.an2 = [-J.an[0], J.an[1], 0]; }
    return J;
  }
  for (const [k, v] of Object.entries(p2)){
    const [x, y] = m(v);
    const base = k.replace('2', '');
    const z = SIDE[base] ?? 0;
    if (k.endsWith('2')) J[k] = [x, y, -z];
    else if (k === 'hd') J[k] = [x, y, 0];
    else J[k] = [x, y, z];
  }
  // The far side: mirrored unless the pose draws it.
  for (const k of ['el', 'ha', 'kn', 'an']){
    if (!J[k + '2'] && J[k]) J[k + '2'] = [J[k][0], J[k][1], -J[k][2]];
  }
  J.sh2 = J.sh2 || [J.sh[0], J.sh[1], -J.sh[2]];
  J.hp2 = [J.hp[0], J.hp[1], -J.hp[2]];
  return J;
}

/** Equipment in metres: boards (bench tops, legs, a cable tower) as [a, b, depth], bars as [a, b], cable anchors as points. */
export function gear3d(key){
  const P = POSES[key], front = isFront(key);
  const boards = [], bars = [];
  for (const [x1, y1, x2, y2] of P.props || []){
    const [ax, ay] = m([x1, y1]), [bx, by] = m([x2, y2]);
    // Overhead and level: a bar to hang from, running across the body.
    if (ay > 1.75 && by > 1.75 && Math.abs(ay - by) < 0.05){
      const x = front ? 0 : (ax + bx) / 2;
      bars.push(front ? [[ax, ay, 0], [bx, by, 0]] : [[x, ay, -0.75], [x, ay, 0.75]]);
    } else boards.push([[ax, ay, 0], [bx, by, 0], front ? 0.3 : 0.44]);
  }
  const anchors = (P.anchor || []).map(([x, y], i) => {
    const [ax, ay] = m([x, y]);
    return front ? [ax, ay, -0.15] : [ax, ay, i ? -SIDE.ha : SIDE.ha];
  });
  return { boards, bars, anchors };
}

/* The muscles each movement works: [primary, secondary], by the names the
   anatomy model uses (core/form3d.js), and the words shown under it. */
export const MUSCLES = {
  curl:[['biceps'], ['forearms']], bayesian:[['biceps'], ['forearms']],
  pushdown:[['triceps'], []], skull:[['triceps'], []], ohext:[['triceps'], []],
  flatpress:[['pecs'], ['triceps', 'frontdelts']], inclinepress:[['pecs', 'frontdelts'], ['triceps']],
  pushup:[['pecs'], ['triceps', 'frontdelts', 'abs']], dip:[['pecs', 'triceps'], ['frontdelts']], fly:[['pecs'], ['frontdelts']],
  ohp:[['delts'], ['triceps', 'traps']], lateral:[['delts'], ['traps']], frontraise:[['frontdelts'], ['delts']],
  rearfly:[['reardelts'], ['traps']], facepull:[['reardelts', 'traps'], ['delts']], shrug:[['traps'], ['forearms']],
  wallslide:[['traps', 'delts'], []],
  row:[['lats', 'traps'], ['biceps', 'reardelts']], pulldown:[['lats'], ['biceps']], pullup:[['lats'], ['biceps', 'forearms']],
  pullover:[['lats'], ['triceps']], hang:[['lats', 'forearms'], []],
  squat:[['quads', 'glutes'], ['hamstrings']], legpress:[['quads', 'glutes'], []], lunge:[['quads', 'glutes'], ['hamstrings']],
  legext:[['quads'], []], legcurl:[['hamstrings'], ['calves']], hinge:[['hamstrings', 'glutes'], ['lowerback']],
  thrust:[['glutes'], ['hamstrings']], calf:[['calves'], []],
  crunch:[['abs'], ['obliques']], legraise:[['abs'], ['obliques']], abwheel:[['abs'], ['obliques', 'lats']],
  deadbug:[['abs'], ['obliques']], antirot:[['obliques'], ['abs']],
};
export const MUSCLE_WORDS = {
  biceps:'biceps', triceps:'triceps', forearms:'forearms', pecs:'chest', frontdelts:'front delts', delts:'side delts',
  reardelts:'rear delts', traps:'traps', lats:'lats', abs:'abs', obliques:'obliques', lowerback:'lower back',
  quads:'quads', hamstrings:'hamstrings', glutes:'glutes', calves:'calves',
};
/** "biceps, with forearms" for the line under the figure. */
export function worksLine(key){
  const [a = [], b = []] = MUSCLES[key] || [];
  const w = x => x.map(k => MUSCLE_WORDS[k]).join(' and ');
  return a.length ? `${w(a)}${b.length ? `, helped by ${w(b)}` : ''}` : '';
}
// Older name, kept for the tests and anything still asking by body part.
export const WORKS = Object.fromEntries(Object.entries(MUSCLES).map(([k, [a]]) => [k, a]));
export const worked = key => new Set((MUSCLES[key] || [[]])[0]);

/* The rep's timing, in seconds: up, squeeze, down, pause. */
export const TEMPO = [1.0, 0.35, 1.7, 0.45];
const ease = x => x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
/** Where in the rep a moment falls (0 start, 1 end), for a clock in seconds. */
export function repT(sec){
  const total = TEMPO.reduce((a, b) => a + b, 0);
  let s = ((sec % total) + total) % total;
  if (s < TEMPO[0]) return ease(s / TEMPO[0]);
  s -= TEMPO[0]; if (s < TEMPO[1]) return 1;
  s -= TEMPO[1]; if (s < TEMPO[2]) return 1 - ease(s / TEMPO[2]);
  return 0;
}

/** Everything a frame needs, for a movement at a point in the rep. */
export function frame3d(key, t){
  return joints3d(key, pose2dAt(key, t));
}
