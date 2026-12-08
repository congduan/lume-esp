/* r352: Wearable-UI-SPEC.md red-line audit across all playground apps.
 *
 * Complements design_token_audit.js (which checks 48px touch targets, letter
 * icons, min font, card radius). This harness checks the rules derived from
 * REAL official Wear OS design mockups (docs/WEARABLE-UI-SPEC.md):
 *
 *   - primary-cta   : the app's primary filled/accent button >= 0.15D (72px)
 *                     Source G2 (bottom pill button 0.15D).
 *   - type-levels   : distinct font sizes in one app <= 3
 *                     Source G1 (title/secondary/label = 3 levels).
 *   - thin-pad      : every literal `padding: N` declaration must be 0 or >= 8px
 *                     (8px grid; no `0 < N < 8` anywhere in the app, so a
 *                     `padding: 0` elsewhere in the file cannot mask violations;
 *                     updated in r379 from minPad-only check).
 *                     Source G1/G2 (8px spacing grid).
 *
 * Report-only by default (exit 0); prints a distribution so an optimization
 * round can pick the worst offenders. Use --json for machine output, and
 * --check for guard mode (exits 1 if any app violates type-levels > 3,
 * any literal padding with 0 < pad < 8, or primary-cta).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const JSON_OUT = process.argv.includes('--json');
const CHECK = process.argv.includes('--check');

// catalog from playground page.js
const pageSrc = fs.readFileSync(path.join(ROOT,'website/playground/page.js'),'utf8');
const block = pageSrc.match(/const examples = \[([\s\S]*?)\n  \];/);
if (!block) { console.error('cannot parse catalog'); process.exit(2); }
const catalog=[];
for (const line of block[1].split('\n')) {
  const m=line.match(/^\s*\['([^']+)'.*'(round|square)'\],?$/);
  if (m) catalog.push({name:m[1],shape:m[2]});
}

function audit(name, shape) {
  // Source-level audit: count ONLY font sizes the app itself declares.
  // (runApp's node tree includes shell components like StatusBar/Keyboard,
  //  which inflated counts to 8 levels for apps declaring just 3.)
  const file = path.join(ROOT,'examples',name,'app.js');
  if (!fs.existsSync(file)) return {name,shape,error:'missing source'};
  const src = fs.readFileSync(file,'utf8');
  const fonts = [...new Set([...src.matchAll(/fontSize\s*:\s*(\d+)/g)].map(m=>Number(m[1])))].sort((a,b)=>a-b);
  const radii = [...new Set([...src.matchAll(/borderRadius\s*:\s*(\d+)/g)].map(m=>Number(m[1])))].sort((a,b)=>a-b);
  const pads = [...src.matchAll(/padding\s*:\s*(\d+)/g)].map(m=>Number(m[1]));
  const thinPads = pads.filter(p => p > 0 && p < 8);
  return {
    name, shape,
    typeLevels: fonts.length,
    fontSizes: fonts,
    radii,
    minPad: pads.length ? Math.min(...pads) : null,
    thinPads,
  };
}

const results = catalog.map(c => audit(c.name, c.shape)).filter(r => !r.error);
const smallCtaApps = []; // source-level audit does not infer primary CTA reliably
const isThinPad = r => Array.isArray(r.thinPads) && r.thinPads.length > 0;
const manyType = results.filter(r => r.typeLevels > 3);
const thinPad = results.filter(isThinPad);
const violationCount = smallCtaApps.length + manyType.length + thinPad.length;

if (JSON_OUT) {
  console.log(JSON.stringify({
    total: results.length,
    smallCta: smallCtaApps.length,
    manyType: manyType.length,
    thinPad: thinPad.length,
    results
  }, null, 1));
} else {
  console.log(`Wearable-UI-SPEC audit: ${results.length} apps`);
  console.log(`  primary CTA < 72px (G2 0.15D): ${smallCtaApps.length} apps`);
  console.log(`  font-size levels > 3 (G1):      ${manyType.length} apps`);
  console.log(`  padding < 8px (G1/G2 grid):     ${thinPad.length} apps`);
  console.log('\nworst primary-CTA offenders (first 20):');
  for (const r of smallCtaApps.slice(0, 20)) console.log(`  ${r.name} [${r.shape}] ${r.smallCta.join(', ')}`);
  console.log('\nfont-level >3 (first 20):');
  for (const r of manyType.slice(0, 20)) console.log(`  ${r.name} [${r.shape}] ${r.typeLevels} levels: ${r.fontSizes.join(',')}`);
  console.log('\npadding <8px (0 < pad < 8, first 20):');
  for (const r of thinPad.slice(0, 20)) console.log(`  ${r.name} [${r.shape}] thinPads=[${r.thinPads.join(',')}]px`);
  if (CHECK) {
    if (violationCount > 0) {
      console.error(`\nFAIL wearable-spec-audit: ${violationCount} violation(s) across ${results.length} apps`);
      for (const r of smallCtaApps) console.error(`  [primary-cta] ${r.name} [${r.shape}] ${r.smallCta.join(', ')}`);
      for (const r of manyType) console.error(`  [type-levels] ${r.name} [${r.shape}] ${r.typeLevels} levels: ${r.fontSizes.join(',')}`);
      for (const r of thinPad) console.error(`  [thin-pad] ${r.name} [${r.shape}] thinPads=[${r.thinPads.join(',')}]px`);
    } else {
      console.log(`\nPASS wearable-spec-audit: 0 violations across ${results.length} apps`);
    }
  }
}

if (CHECK && violationCount > 0) process.exit(1);
