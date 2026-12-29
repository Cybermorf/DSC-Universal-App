#!/usr/bin/env node
/**
 * repair-spell-data.mjs — repair upstream SRD 5.2.1 spell-data corruption.
 *
 * The shared spell corpus (core/js/spells-data.js and core/data/srd-5.2.1-pack.json,
 * both 338 spells and mirrored field-for-field) carries three classes of upstream
 * corruption in the SRD 5.2.1 source text:
 *
 *  1. Embedded spell headers. In ~16 (js) / 17 (pack) fields, a *different* spell's
 *     full SRD entry was appended inside another spell's summary/description. Such an
 *     entry always begins with the signature
 *        "<Name> Level <n> <School> (<classes>) Casting Time:"
 *     (cantrips drop "Level <n>" and insert "Cantrip"). The real spell text is always
 *     the prefix, so the field is truncated at the first such header.
 *
 *  2. Line-wrap hyphen damage. Words were split mid-word across source lines and
 *     flattened as " - " (585x) or "- " (146x). Fragments are rejoined. Five are true
 *     compounds where only the stray *space* is damage and the hyphen is kept:
 *     extra-dimensional, long-dead, foot-high, foot-by, nine-course. Every other
 *     "- " case is a genuine mid-word split (crea|ture, dura|tion, in|creases,
 *     non|magical, pre|requisite, ...) and rejoins with no hyphen.
 *
 *  3. One corrupted name in the pack: "Acid  SplASh" -> "Acid Splash".
 *
 * Both files are JSON.stringify(..., null, 2) with CRLF line endings and are
 * re-serialised byte-identically apart from the repaired strings; the round-trip is
 * asserted before anything is written. Idempotent: re-running on clean data is a
 * no-op, and a post-write pass re-loads from disk and re-checks every invariant.
 *
 * Usage: node core/tools/repair-spell-data.mjs [--dry-run]
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const DRY = process.argv.includes('--dry-run');

const CORE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JS_FILE = path.join(CORE, 'js', 'spells-data.js');
const PACK_FILE = path.join(CORE, 'data', 'srd-5.2.1-pack.json');
const JS_MARKER = 'window.SPELLS = ';
// fields where a concatenated spell header can be embedded (long text only)
const HEADER_FIELDS = ['summary', 'description'];
// every scalar text field where mid-word hyphen damage can appear
const TEXT_FIELDS = ['time', 'range', 'components', 'duration', 'source', 'summary', 'description'];
const ARRAY_FIELDS = ['classes'];
const EXPECTED_SPELLS = 338;

// "<Name> Level <n> <School> (<classes>) Casting Time:" (cantrip: no Level, + Cantrip)
const HEADER_RE = /([A-Z][A-Za-z' ]+?)\s+(?:Level\s+\d+\s+)?(?:Abjuration|Conjuration|Divination|Enchantment|Evocation|Illusion|Necromancy|Transmutation|Universal)(?:\s+Cantrip)?\s+\([^)]*\)\s+Casting\s+Time:/;

// Compounds whose hyphen is intentional; only the trailing space is damage.
const KEEP_HYPHEN = [
  ['extra- dimensional', 'extra-dimensional'],
  ['long- dead', 'long-dead'],
  ['foot- high', 'foot-high'],
  ['foot- by', 'foot-by'],
  ['nine- course', 'nine-course'],
];

const MIN_PREFIX = 15; // safety: never truncate away (almost) all real text

function repairField(txt, doTruncate) {
  const notes = [];
  let out = txt;

  if (doTruncate) {
    const m = out.match(HEADER_RE);
    if (m) {
      const prefix = out.slice(0, m.index);
      if (prefix.trim().length >= MIN_PREFIX) {
        out = prefix.replace(/\s+$/, '');
        notes.push(`embedded header removed @${m.index} ("${m[0].slice(0, 45)}...")`);
      } else {
        notes.push(`!! header @${m.index} but prefix too short - NOT truncated (review)`);
      }
    }
  }

  for (const [from, to] of KEEP_HYPHEN) {
    const n = out.split(from).length - 1;
    if (n > 0) { out = out.split(from).join(to); notes.push(`compound "${to}" x${n}`); }
  }

  const nDash = out.split(' - ').length - 1;
  if (nDash > 0) { out = out.split(' - ').join(''); notes.push(`" - " rejoins x${nDash}`); }

  const nHyp = out.split('- ').length - 1;
  if (nHyp > 0) { out = out.split('- ').join(''); notes.push(`"- " rejoins x${nHyp}`); }

  return { out, notes };
}

const md5 = (s) => createHash('md5').update(s).digest('hex');

// ---- load + round-trip assertion ----
const jsRaw = readFileSync(JS_FILE, 'utf8');
const packRaw = readFileSync(PACK_FILE, 'utf8');
if (!existsSync(JS_FILE) || !existsSync(PACK_FILE)) { console.error('missing input file(s)'); process.exit(1); }

const jsCtx = { window: {} };
vm.runInNewContext(jsRaw, jsCtx, { filename: 'spells-data.js' });
const SPELLS = jsCtx.window.SPELLS;
const jsHeader = jsRaw.slice(0, jsRaw.indexOf(JS_MARKER));
const rebuildJs = () => jsHeader + JS_MARKER + JSON.stringify(SPELLS, null, 2).replace(/\n/g, '\r\n') + ';\r\n';

const pack = JSON.parse(packRaw);
const rebuildPack = () => JSON.stringify(pack, null, 2).replace(/\n/g, '\r\n');

if (rebuildJs() !== jsRaw) { console.error('FATAL: spells-data.js round-trip mismatch - not writing.'); process.exit(1); }
if (rebuildPack() !== packRaw) { console.error('FATAL: srd-5.2.1-pack.json round-trip mismatch - not writing.'); process.exit(1); }
console.log('round-trip OK for both files (JSON.stringify, 2-space, CRLF).');

// ---- repair ----
let fieldsEdited = 0, headerFields = 0, dashJoins = 0, hypJoins = 0, compoundFixes = 0, nameFixes = 0;
const log = [];

function tally(notes) {
  if (notes.some((n) => n.startsWith('embedded header removed'))) headerFields++;
  for (const n of notes) {
    const mD = n.match(/" - " rejoins x(\d+)/);
    if (mD) dashJoins += Number(mD[1]);
    const mH = n.match(/"- " rejoins x(\d+)/);
    if (mH) hypJoins += Number(mH[1]);
    const mC = n.match(/^compound\b.*x(\d+)$/);
    if (mC) compoundFixes += Number(mC[1]);
  }
}

function repairList(list, label) {
  list.forEach((s, i) => {
    for (const f of TEXT_FIELDS) {
      if (typeof s[f] !== 'string') continue;
      const before = s[f];
      const { out, notes } = repairField(before, HEADER_FIELDS.includes(f));
      if (out !== before) {
        log.push(`${label}[${i}] ${s.id} :: ${f}`);
        notes.forEach((n) => log.push(`    ${n}`));
        fieldsEdited++;
        tally(notes);
        s[f] = out;
      }
    }
    for (const f of ARRAY_FIELDS) {
      if (!Array.isArray(s[f])) continue;
      s[f].forEach((e, j) => {
        if (typeof e !== 'string') return;
        const before = e;
        const { out, notes } = repairField(e, false);
        if (out !== before) {
          log.push(`${label}[${i}] ${s.id} :: ${f}[${j}]`);
          notes.forEach((n) => log.push(`    ${n}`));
          fieldsEdited++;
          tally(notes);
          s[f][j] = out;
        }
      });
    }
    if (s.id === 'acid-splash' && s.name !== 'Acid Splash') {
      log.push(`${label}[${i}] ${s.id} :: name "${s.name}" -> "Acid Splash"`);
      s.name = 'Acid Splash';
      nameFixes++;
    }
  });
}

repairList(SPELLS, 'js');
repairList(pack.spells, 'pack');

// ---- write (unless --dry-run) ----
const newJs = rebuildJs();
const newPack = rebuildPack();
const jsChanged = newJs !== jsRaw;
const packChanged = newPack !== packRaw;
if (!DRY && jsChanged) writeFileSync(JS_FILE, newJs);
if (!DRY && packChanged) writeFileSync(PACK_FILE, newPack);

console.log(`\nspells edited: ${fieldsEdited} field(s) | headers removed: ${headerFields} | " - " rejoins: ${dashJoins} | "- " rejoins: ${hypJoins} | compounds fixed: ${compoundFixes} | name fixes: ${nameFixes}`);
console.log(`js  : ${jsChanged ? (DRY ? 'CHANGED (dry-run)' : 'written') : 'unchanged'}  md5 ${md5(newJs).slice(0, 8)}`);
console.log(`pack: ${packChanged ? (DRY ? 'CHANGED (dry-run)' : 'written') : 'unchanged'}  md5 ${md5(newPack).slice(0, 8)}`);
if (log.length) { console.log('\n--- edit log ---'); log.forEach((l) => console.log(l)); }

// ---- verify: check the in-memory repaired data (works for dry-run too) ----
const problems = [];
function checkList(list, label) {
  if (list.length !== EXPECTED_SPELLS) problems.push(`${label}: expected ${EXPECTED_SPELLS} spells, got ${list.length}`);
  list.forEach((s, i) => {
    const id = `${label}[${i}] ${s.id}`;
    for (const f of TEXT_FIELDS) {
      const t = s[f];
      if (typeof t !== 'string') continue;
      if (HEADER_FIELDS.includes(f) && HEADER_RE.test(t)) problems.push(`${id}: embedded header still in ${f}`);
      if (t.includes(' - ')) problems.push(`${id}: " - " remains in ${f}`);
      if (t.includes('- ')) problems.push(`${id}: "- " remains in ${f}`);
    }
    for (const f of ARRAY_FIELDS) {
      if (!Array.isArray(s[f])) continue;
      s[f].forEach((e, j) => {
        if (typeof e !== 'string') return;
        if (e.includes(' - ')) problems.push(`${id}: " - " remains in ${f}[${j}]`);
        if (e.includes('- ')) problems.push(`${id}: "- " remains in ${f}[${j}]`);
      });
    }
    if (s.id === 'acid-splash' && s.name !== 'Acid Splash') problems.push(`${id}: acid-splash name not repaired`);
    if (/\s{2,}/.test(s.name)) problems.push(`${id}: name has run-on space: "${s.name}"`);
  });
}
checkList(SPELLS, 'js');
checkList(pack.spells, 'pack');

// cross-file consistency (by id)
const jsById = Object.fromEntries(SPELLS.map((s) => [s.id, s]));
const packById = Object.fromEntries(pack.spells.map((s) => [s.id, s]));
const mismatches = [];
for (const id of Object.keys(jsById)) {
  if (!packById[id]) { mismatches.push(`${id}: missing from pack`); continue; }
  for (const f of ['name', 'summary', 'description']) {
    if (jsById[id][f] !== packById[id][f]) mismatches.push(`${id}: ${f} differs js<->pack`);
  }
}
for (const id of Object.keys(packById)) if (!jsById[id]) mismatches.push(`${id}: missing from js`);

// ---- if a real write happened, confirm the bytes on disk match the rebuild ----
if (!DRY) {
  const diskJs = readFileSync(JS_FILE, 'utf8');
  const diskPack = readFileSync(PACK_FILE, 'utf8');
  if (diskJs !== newJs) problems.push('js: on-disk bytes != in-memory rebuild');
  if (diskPack !== newPack) problems.push('pack: on-disk bytes != in-memory rebuild');
  const dCtx = { window: {} };
  vm.runInNewContext(diskJs, dCtx, { filename: 'spells-data.js' });
  if (dCtx.window.SPELLS.length !== EXPECTED_SPELLS) problems.push('js: on-disk re-parse failed');
}

if (problems.length) { console.log(`\n!! VERIFICATION: ${problems.length} problem(s)`); problems.slice(0, 40).forEach((p) => console.log('  ' + p)); }
else console.log('\nverification: CLEAN (338/338 both files, no headers, no " - ", no "- ", acid-splash name OK).');

if (mismatches.length) { console.log(`\njs<->pack field mismatches: ${mismatches.length}`); mismatches.slice(0, 40).forEach((m) => console.log('  ' + m)); }
else console.log('js<->pack: name/summary/description fully consistent.');

process.exit(problems.length ? 1 : 0);