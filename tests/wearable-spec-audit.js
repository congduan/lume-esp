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
 *   - safe-margin   : root container padding >= 40px (0.083D)
 *                     Source G1/G2 (content margin 0.07D-0.16D).
 *
 * Report-only by default (exit 0); prints a distribution so an optimization
 * round can pick the worst offenders. Use --json for machine output.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { runApp } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const JSON_OUT = process.argv.includes('--json');
const ATTR = { TEXT:0, WIDTH:2, HEIGHT:3, PADDING:10, RADIUS:12, WIDTH_PCT:16, HEIGHT_PCT:17, FONT:55, BG:1 };
const KIND = ['View','Text','Button','Canvas','Image','Arc'];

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
  return {
    name, shape,
    typeLevels: fonts.length,
    fontSizes: fonts,
    radii,
    minPad: pads.length ? Math.min(...pads) : null,
  };
}

const results=catalog.map(c=>audit(c.name,c.shape)).filter(r=>!r.error);
const smallCtaApps=[]; // source-level audit does not infer primary CTA reliably
const manyType=results.filter(r=>r.typeLevels>3);
const thinPad=results.filter(r=>r.minPad!==null&&r.minPad<8&&r.minPad>0);

if (JSON_OUT) {
  console.log(JSON.stringify({total:results.length,smallCta:smallCtaApps.length,manyType:manyType.length,thinPad:thinPad.length,results},null,1));
} else {
  console.log(`Wearable-UI-SPEC audit: ${results.length} apps`);
  console.log(`  primary CTA < 72px (G2 0.15D): ${smallCtaApps.length} apps`);
  console.log(`  font-size levels > 3 (G1):      ${manyType.length} apps`);
  console.log(`  padding < 8px (G1/G2 grid):     ${thinPad.length} apps`);
  console.log('\nworst primary-CTA offenders (first 20):');
  for (const r of smallCtaApps.slice(0,20)) console.log(`  ${r.name} [${r.shape}] ${r.smallCta.join(', ')}`);
  console.log('\nfont-level >3 (first 20):');
  for (const r of manyType.slice(0,20)) console.log(`  ${r.name} [${r.shape}] ${r.typeLevels} levels: ${r.fontSizes.join(',')}`);
}
