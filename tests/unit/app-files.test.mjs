/* The iPhone app's update list, and the version kept in step everywhere. */
import { ok, done } from '../lib.mjs';
import { readFileSync, mkdtempSync, cpSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appFiles } from '../../tools/app-files.mjs';
import { VERSION } from '../../assets/js/core/version.js';

const root = new URL('../../', import.meta.url).pathname;
const cache = /const CACHE = '([^']+)'/.exec(readFileSync(join(root, 'sw.js'), 'utf8'))[1];
ok(cache === VERSION, `sw.js CACHE (${cache}) and core/version.js (${VERSION}) match`);
ok(/^alexhq-v\d+$/.test(VERSION), 'the version reads alexhq-v<number>, which the iPhone app compares');

// the site as the deploy stages it
const site = mkdtempSync(join(tmpdir(), 'site-'));
for (const f of ['index.html', 'manifest.webmanifest', 'sw.js']) cpSync(join(root, f), join(site, f));
cpSync(join(root, 'assets'), join(site, 'assets'), { recursive: true });
writeFileSync(join(site, '.nojekyll'), '');
const m = appFiles(site);
ok(m.version === VERSION, 'the list carries the version');
const paths = m.files.map(f => f.p);
ok(paths.includes('index.html') && paths.includes('assets/js/main.js') && paths.includes('assets/js/core/version.js'), 'it lists the page and the scripts');
ok(!paths.includes('sw.js') && !paths.includes('.nojekyll') && !paths.includes('app-files.json'), 'not the service worker or itself');
ok(m.files.every(f => /^[0-9a-f]{64}$/.test(f.h) && !f.p.startsWith('/') && !f.p.includes('..')), 'every file has a SHA-256 and a safe path');
const shell = [...readFileSync(join(root, 'sw.js'), 'utf8').matchAll(/'\.\/([^']+)'/g)].map(x => x[1]).filter(p => p && p !== '');
const missing = shell.filter(p => !paths.includes(p));
ok(missing.length === 0, 'everything the service worker caches is in the list ' + missing.join(', '));
ok(JSON.stringify(appFiles(site)) === JSON.stringify(m), 'the same files give the same list');
done('app-files');
