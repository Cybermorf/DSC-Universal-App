#!/usr/bin/env node
/**
 * dedupe-custom-content.mjs — Phase 0 custom-content canonicalisation.
 *
 * The DSCToolkt custom-content seed (50b9f1d2, 3.0 MB) was auto-generated from
 * two import passes ("import.zip" + "official table fill-ins") and contains 23
 * conflicting duplicate ids (18 subcllasses, 1 spell, 4 items) with differing
 * content (parentClass metadata, summaries, even names). Duplicate ids make
 * lookups ambiguous, so the canonical layer must have exactly one entry per id.
 *
 * Rule (deterministic, documented): FIRST occurrence in file order wins.
 * Every dropped variant is archived losslessly to
 * core/custom-content-dedup-archive.json so nothing is silently lost and a
 * later review can swap variants in deliberately.
 *
 * Usage: node core/tools/dedupe-custom-content.mjs   (idempotent; re-running
 * on an already-deduped file archives nothing and rewrites identical content)
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const CORE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(CORE, 'js', 'custom-content-data.js');
const ARCHIVE = path.join(CORE, 'custom-content-dedup-archive.json');

if (!existsSync(DATA)) { console.error('missing', DATA); process.exit(1); }

const src = readFileSync(DATA, 'utf8');
const sandbox = { window: {}, console: { warn() {}, log() {} } };
vm.runInNewContext(src, sandbox, { filename: 'custom-content-data.js' });

const header = src.split('\n').filter(l => l.trimStart().startsWith('//')).join('\n');
const outLines = header ? [header] : [];
const archive = { generated: new Date().toISOString(), source: 'DSCToolkt custom-content-data.js (50b9f1d2) + fill-in pass', rule: 'first occurrence in file order wins; dropped variants archived here', sections: {} };
let totalKept = 0, totalDropped = 0;

for (const name of Object.keys(sandbox.window)) {
  if (name === 'window') continue;
  const arr = sandbox.window[name];
  if (!Array.isArray(arr)) { console.warn(`skip ${name}: not an array`); continue; }
  const seen = new Map();
  const kept = [];
  const dropped = [];
  arr.forEach((it, i) => {
    const id = it && typeof it === 'object' && typeof it.id === 'string' ? it.id : null;
    if (id === null) { kept.push(it); return; } // entries without ids: keep all
    if (seen.has(id)) { dropped.push({ index: i, id, item: it }); }
    else { seen.set(id, i); kept.push(it); }
  });
  archive.sections[name] = { kept: kept.length, dropped: dropped.length, droppedItems: dropped };
  outLines.push(`window.${name} = ${JSON.stringify(kept)};`);
  totalKept += kept.length;
  totalDropped += dropped.length;
  if (dropped.length) console.log(`${name}: ${arr.length} -> ${kept.length} (dropped ${dropped.length} duplicate-id variant(s))`);
}

writeFileSync(DATA, outLines.join('\n') + '\n');
writeFileSync(ARCHIVE, JSON.stringify(archive, null, 1));

const h = createHash('md5').update(readFileSync(DATA)).digest('hex');
console.log(`custom-content-data.js: kept ${totalKept}, archived ${totalDropped} dropped variant(s)`);
console.log(`new md5: ${h.slice(0, 8)}`);
console.log(`archive: ${path.relative(CORE, ARCHIVE).replace(/\\/, '/')} (${Math.round(readFileSync(ARCHIVE).length / 1024)} KB)`);