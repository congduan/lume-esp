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
  const S = shape==='round'?466:480;
  // Use the packed playground bundle so ESM apps (import/export) are covered too.
  const bundle = fs.readFileSync(path.join(ROOT,'website/playground/apps',name+'.js'),'utf8');
  const m = bundle.match(/window\.LUME_APPS\["[^"]+"\]\s*=\s*"((?:[^"\\]|\\.)*)";?\s*$/);
  if (!m) return {name,shape,error:'cannot extract bundle source'};
  const script = JSON.parse('"'+m[1]+'"');
  const preamble = "if(!lume.raycast)lume.raycast={setMap:function(){},setTextures:function(){},render:function(){}};\n";
  let h;
  try { h = runApp(preamble+script, { screen:{w:S,h:S} }); }
  catch(e){ return {name,shape,error:String(e.message||e)}; }

  const nodes=new Map(); const press=new Set(); const removed=new Set();
  for (const m of h.messages) {
    if (m[0]==='create') { nodes.set(m[1],{id:m[1],kind:m[2],parent:m[3],cw:m[4],ch:m[5],attrs:{}}); }
    else if (m[0]==='attr') {
      const n=nodes.get(m[1]); if(!n) continue; n.attrs[m[2]]=m[3];
    } else if (m[0]==='press') press.add(m[1]);
    else if (m[0]==='remove') removed.add(m[1]);
  }
  const alive=id=>{let c=nodes.get(id);while(c){if(removed.has(c.id))return false;c=nodes.get(c.parent);}return true;};

  const fonts=new Set(); const cta=[]; const pads=[];
  for (const [id,n] of nodes) {
    if (!alive(id)) continue;
    const a=n.attrs;
    if (typeof a[ATTR.FONT]==='number') fonts.add(a[ATTR.FONT]);
    const isBtn = n.kind===2 || press.has(id);
    if (isBtn) {
      const hgt = typeof a[ATTR.HEIGHT]==='number'?a[ATTR.HEIGHT]:n.ch;
      const txt = typeof a[ATTR.TEXT]==='string'?a[ATTR.TEXT]:'';
      const bg = a[ATTR.BG];
      cta.push({text:txt.slice(0,18),h:hgt,bg});
    }
    // root-level container padding
    if (n.parent===1 || n.parent===0 || n.parent===undefined) {
      if (typeof a[ATTR.PADDING]==='number') pads.push(a[ATTR.PADDING]);
    }
  }
  // primary CTA = button with accent-ish background; among them the smallest explicit height
  const accentCta = cta.filter(c=>c.bg==='accent'||c.bg==='primary'||c.bg==='success');
  const primaryH = accentCta.length ? Math.min(...accentCta.map(c=>typeof c.h==='number'?c.h:S)) : null;
  const smallCta = accentCta.filter(c=>typeof c.h==='number' && c.h<72);

  return {
    name, shape,
    typeLevels: fonts.size,
    fontSizes: [...fonts].sort((a,b)=>a-b),
    primaryH,
    smallCta: smallCta.map(c=>`${c.text}(${c.h})`),
    rootPad: pads.length?Math.max(...pads):null,
  };
}

const results=catalog.map(c=>audit(c.name,c.shape)).filter(r=>!r.error);
const smallCtaApps=results.filter(r=>r.smallCta&&r.smallCta.length);
const manyType=results.filter(r=>r.typeLevels>3);
const thinPad=results.filter(r=>r.rootPad!==null&&r.rootPad<40);

if (JSON_OUT) {
  console.log(JSON.stringify({total:results.length,smallCta:smallCtaApps.length,manyType:manyType.length,thinPad:thinPad.length,results},null,1));
} else {
  console.log(`Wearable-UI-SPEC audit: ${results.length} apps`);
  console.log(`  primary CTA < 72px (G2 0.15D): ${smallCtaApps.length} apps`);
  console.log(`  font-size levels > 3 (G1):      ${manyType.length} apps`);
  console.log(`  root padding < 40px (G1/G2):    ${thinPad.length} apps`);
  console.log('\nworst primary-CTA offenders (first 20):');
  for (const r of smallCtaApps.slice(0,20)) console.log(`  ${r.name} [${r.shape}] ${r.smallCta.join(', ')}`);
  console.log('\nfont-level >3 (first 20):');
  for (const r of manyType.slice(0,20)) console.log(`  ${r.name} [${r.shape}] ${r.typeLevels} levels: ${r.fontSizes.join(',')}`);
}
