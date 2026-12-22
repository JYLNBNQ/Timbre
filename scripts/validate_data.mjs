// scripts/validate_data.mjs
// Automated CI quality gate for Timbre js/data.js, DSP invariants, and JS syntax
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { data } from '../js/data.js';
import { wearing, records, products, F, design, mid, bounds, classify } from '../js/dsp.js';

const errors = [];
const warnings = [];
const assert = (ok, msg) => { if (!ok) errors.push(msg); };

// 1. JS syntax check for all frontend ES modules
const jsDir = path.resolve('js');
for (const file of fs.readdirSync(jsDir)) {
  if (!file.endsWith('.js')) continue;
  try {
    execFileSync(process.execPath, ['--check', path.join(jsDir, file)], { stdio: 'pipe' });
  } catch (e) {
    errors.push(`Syntax error in js/${file}: ${e.stderr?.toString() || e.message}`);
  }
}

// 2. Envelope continuity check (same as js/check.js)
for (const f of [4000, 6000, 10000, 16000]) {
  const left = bounds(f - 0.001), right = bounds(f + 0.001);
  assert(left.every((v, i) => Math.abs(v - right[i]) < 1e-6), `Gain envelope discontinuity at ${f} Hz`);
}

// 3. Schema & uniqueness checks for data.js
const seenHp = new Set(), seenMeas = new Set(), seenCurve = new Set(), seenTarget = new Set();
const targetMap = new Map(data.targets.map(t => [t.targetId, t]));
const curveMap = new Map(data.curves.map(c => [c.curveId, c]));
const configMap = new Map(data.configurations.map(c => [c.configurationId, c]));
const rigSet = new Set(data.rigs.map(r => r.rigId));
const sourceSet = new Set(data.sources.map(s => s.sourceId));

for (const h of data.headphones) {
  assert(h.headphoneId && !seenHp.has(h.headphoneId), `Duplicate or empty headphoneId: ${h.headphoneId}`);
  seenHp.add(h.headphoneId);
  assert(Boolean(h.brand && h.model && h.displayName), `Missing brand/model/displayName on ${h.headphoneId}`);
  assert(['IEM', 'OVER_EAR'].includes(h.formFactor), `Invalid formFactor on ${h.headphoneId}: ${h.formFactor}`);
  if (!h.estimateOnly) {
    assert(Array.isArray(h.measurementIds) && h.measurementIds.length > 0, `Measured headphone ${h.headphoneId} has no measurementIds`);
  }
}

for (const t of data.targets) {
  assert(t.targetId && !seenTarget.has(t.targetId), `Duplicate or empty targetId: ${t.targetId}`);
  seenTarget.add(t.targetId);
  assert(curveMap.has(t.curveId), `Target ${t.targetId} missing curve ${t.curveId}`);
  assert(rigSet.has(t.rigId), `Target ${t.targetId} unknown rigId ${t.rigId}`);
}

for (const m of data.measurements) {
  assert(m.measurementId && !seenMeas.has(m.measurementId), `Duplicate or empty measurementId: ${m.measurementId}`);
  seenMeas.add(m.measurementId);
  assert(products.has(m.headphoneId), `Measurement ${m.measurementId} unknown headphoneId ${m.headphoneId}`);
  assert(configMap.has(m.configurationId), `Measurement ${m.measurementId} missing configuration ${m.configurationId}`);
  assert(targetMap.has(m.targetId), `Measurement ${m.measurementId} missing target ${m.targetId}`);
  assert(curveMap.has(m.rawCurveId), `Measurement ${m.measurementId} missing rawCurve ${m.rawCurveId}`);
  assert(rigSet.has(m.rigId) && sourceSet.has(m.sourceId), `Measurement ${m.measurementId} unknown rig/source`);
  if (m.validationStatus === 'VERIFIED') {
    assert(Array.isArray(m.rawFiles) && m.rawFiles.length > 0, `Verified measurement ${m.measurementId} missing rawFiles`);
    for (const rf of m.rawFiles || []) {
      assert(/^https?:\/\//.test(rf.url || ''), `Invalid rawFile url on ${m.measurementId}`);
      assert(/^[0-9a-f]{64}$/i.test(rf.sha256 || ''), `Invalid SHA-256 on ${m.measurementId}`);
    }
  }
}

// 4. Curve integrity checks (same as js/check.js + sanity bounds)
for (const c of data.curves) {
  assert(c.curveId && !seenCurve.has(c.curveId), `Duplicate or empty curveId: ${c.curveId}`);
  seenCurve.add(c.curveId);
  const f = c.frequencyHz, a = c.amplitudeDb;
  assert(Array.isArray(f) && Array.isArray(a), `Curve ${c.curveId} missing arrays`);
  assert(f.length >= 100 && f[0] <= 20 && f[f.length - 1] >= 20000, `Curve ${c.curveId} insufficient frequency coverage (${f[0]}..${f[f.length - 1]})`);
  assert(f.length === a.length, `Curve ${c.curveId} frequency/amplitude length mismatch`);
  assert(f.every((z, i) => Number.isFinite(z) && (i === 0 || z > f[i - 1])), `Curve ${c.curveId} frequencies not strictly increasing`);
  assert(a.every(v => Number.isFinite(v) && v > -60 && v < 220), `Curve ${c.curveId} amplitude out of sane range`);
}

// 5. Estimate-only wearing checks (e700, h1i)
const all = Array.from(records.values());
for (const id of ['e700', 'h1i']) {
  const p = products.get(id);
  assert(p && p.measurementStatus === 'UNAVAILABLE' && p.simulationAvailable && !p.calibrationAvailable, `Estimate-only invariant broken for ${id}`);
  assert(classify(wearing(id), all[0]).allowed, `Estimate-only classify failed for ${id}`);
}

// 6. Full pairwise DSP design(), symmetry, mid-alignment & bounds checks across ALL records
let pairCount = 0;
for (let i = 0; i < all.length; i++) {
  for (let j = i; j < all.length; j++) {
    const a = all[i], b = all[j];
    const info = classify(a, b);
    if (!info.allowed) continue;
    const q = design(a, b);
    assert(Math.abs(mid(F, q.safe)) < 1e-5, `Mid alignment > 1e-5 for ${a.measurementId} -> ${b.measurementId}`);
    for (let k = 0; k < F.length; k++) {
      const [lo, hi] = bounds(F[k]);
      if (q.safe[k] < lo - 1e-4 || q.safe[k] > hi + 1e-4) {
        errors.push(`Safe curve out of bounds at ${F[k].toFixed(1)} Hz for ${a.measurementId} -> ${b.measurementId}`);
        break;
      }
    }
    if (i === j) {
      const maxSelf = Math.max(...q.safe.map(Math.abs));
      assert(maxSelf < 1e-6, `Self-difference non-zero (${maxSelf}) for ${a.measurementId}`);
    } else {
      const rev = design(b, a);
      const maxAsym = Math.max(...q.raw.map((v, k) => Math.abs(v + rev.raw[k])));
      assert(maxAsym < 1e-6, `Raw asymmetry ${maxAsym} for ${a.measurementId} <-> ${b.measurementId}`);
    }
    pairCount++;
  }
}

// 7. README count sync check (warning only if slightly out of sync)
const readme = fs.readFileSync('README.md', 'utf8');
if (!readme.includes(`${data.headphones.length} 个产品`)) {
  warnings.push(`README.md may not reflect current headphone count (${data.headphones.length} 个产品)`);
}

console.log(`Timbre Data QA Summary:`);
console.log(`  Headphones:   ${data.headphones.length}`);
console.log(`  Measurements: ${data.measurements.length}`);
console.log(`  Targets:      ${data.targets.length}`);
console.log(`  Curves:       ${data.curves.length}`);
console.log(`  DSP Pairs OK: ${pairCount}`);
if (warnings.length) {
  console.log(`  Warnings (${warnings.length}):`);
  for (const w of warnings) console.log(`    - ${w}`);
}
if (errors.length) {
  console.error(`  FAILED with ${errors.length} error(s):`);
  for (const e of errors) console.error(`    - ${e}`);
  process.exit(1);
}
console.log('ALL CHECKS PASSED!');
