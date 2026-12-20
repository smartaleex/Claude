/* Writes app-files.json into the published site: the version and every file
   with its SHA-256. The iPhone app reads it to fetch only what changed
   (ios/AlexHQ/BundleSchemeHandler.swift, WebUpdater). Run by the deploy:
       node tools/app-files.mjs _site                                       */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';

const SKIP = new Set(['app-files.json', '.nojekyll', 'sw.js']);

export function appFiles(dir){
  const files = [];
  const walk = d => {
    for (const name of readdirSync(d).sort()){
      const full = join(d, name);
      if (statSync(full).isDirectory()){ walk(full); continue; }
      const p = relative(dir, full).split(sep).join('/');
      if (SKIP.has(p) || name.startsWith('.')) continue;
      files.push({ p, h: createHash('sha256').update(readFileSync(full)).digest('hex') });
    }
  };
  walk(dir);
  const version = /VERSION\s*=\s*'([^']+)'/.exec(readFileSync(join(dir, 'assets/js/core/version.js'), 'utf8'))?.[1];
  if (!version) throw new Error('No VERSION in assets/js/core/version.js');
  return { version, files };
}

if (process.argv[1] && process.argv[1].endsWith('app-files.mjs')){
  const dir = process.argv[2] || '.';
  const out = appFiles(dir);
  writeFileSync(join(dir, 'app-files.json'), JSON.stringify(out));
  console.log(`app-files.json: ${out.version}, ${out.files.length} files`);
}
