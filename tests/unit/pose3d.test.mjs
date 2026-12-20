/* The 3D exercise figure: bones keep their length, joints turn, gear is placed, the tempo is a lifter's. */
import { ok, done } from '../lib.mjs';
import { POSES, formOf } from '../../assets/js/core/form.js';
import { pose2dAt, frame3d, gear3d, rootOf, repT, TEMPO, WORKS, isFront } from '../../assets/js/core/pose3d.js';

const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
for (const key of Object.keys(POSES)){
  const A = pose2dAt(key, 0), B = pose2dAt(key, 1), M = pose2dAt(key, 0.5);
  const off = Object.keys(POSES[key].A).filter(k => d(A[k], POSES[key].A[k]) > 0.01 || d(B[k], { ...POSES[key].A, ...POSES[key].B }[k]) > 0.01);
  ok(off.length === 0, `${key}: the ends land exactly on the drawn poses ${off.join(',')}`);
  ok(Object.values(M).every(p => Number.isFinite(p[0]) && Number.isFinite(p[1])), `${key}: mid-rep is all real numbers`);
  const J = frame3d(key, 0.5);
  ok(['hd', 'sh', 'hp', 'el', 'ha', 'kn', 'an', 'el2', 'ha2', 'kn2', 'an2', 'sh2'].every(k => J[k]?.length === 3 && J[k].every(Number.isFinite)), `${key}: a full body in 3D`);
  ok(WORKS[key]?.length > 0, `${key}: knows which muscle to light up`);
}
// a curl: the forearm keeps its length through the rep, so the hand moves on an arc
const fa = t => d(pose2dAt('curl', t).el, pose2dAt('curl', t).ha);
ok(Math.abs(fa(0.5) - fa(0)) < 0.5 && Math.abs(fa(0.5) - fa(1)) < 0.5, `curl: forearm length holds mid-rep (${fa(0).toFixed(1)}, ${fa(0.5).toFixed(1)}, ${fa(1).toFixed(1)})`);
ok(rootOf('squat') === 'an' && rootOf('pullup') === 'ha', 'built from the feet in a squat, the hands in a pull-up');
const pu = pose2dAt('pullup', 0.5).ha, pu0 = POSES.pullup.A.ha;
ok(d(pu, pu0) < 0.01, 'pull-up: the hands stay on the bar the whole way');
// depth and gear
const sq = frame3d('squat', 0);
ok(sq.an[2] > 0 && sq.an2[2] < 0 && Math.abs(sq.an[2] + sq.an2[2]) < 1e-9, 'side view: near and far legs either side');
ok(Math.abs(sq.hd[1] - (114 - 14) / 60) < 1e-9 && sq.an[1] < 0.1, 'standing: head about 1.67 m up, feet at the floor');
ok(isFront('lateral') && !isFront('curl'), 'front and side views known');
ok(gear3d('pullup').bars.length === 1 && gear3d('pullup').bars[0][0][2] === -0.75, 'pull-up bar runs across the body');
ok(gear3d('flatpress').boards.length === 3, 'a bench: top and two legs');
ok(gear3d('bayesian').anchors[0][0] < -0.8, 'Bayesian curl: the cable comes from behind');
ok(formOf('Bayesian cable curl') === 'bayesian' && formOf('Incline DB curl') === 'curl', 'Bayesian curl has its own movement');
// tempo
ok(repT(0) === 0 && Math.abs(repT(TEMPO[0]) - 1) < 1e-9 && repT(TEMPO[0] + 0.2) === 1, 'up in a second, then a squeeze');
ok(repT(TEMPO[0] + TEMPO[1] + TEMPO[2] / 2) > 0.4 && repT(TEMPO[0] + TEMPO[1] + TEMPO[2] / 2) < 0.6, 'down slower');
done('pose3d');
