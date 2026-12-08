#!/usr/bin/env node
/* r380: small-screen information-density audit.
 *
 * The existing audits enforce single-widget rules (touch>=48, font>=12,
 * type-levels<=3, padding>=8). They do NOT catch the core wrist principle the
 * user cares about: "a small screen can't show too much, or too small, info".
 * This measures per-app density from source and flags overloaded screens.
 *
 * Heuristic thresholds (wrist, from Wear OS glanceable guidance):
 *   - visible text nodes        <= 14   (more => crowded)
 *   - interactive controls      <= 6    (buttons+switches+sliders; >6 => pick-1-of-many overload)
 *   - total UI string chars     <= 260  (dev readouts / params push this up)
 * Reads examples/<app>/app.js. Run: node tests/wrist_density_audit.js [--json]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const EX = path.join(ROOT, 'examples');

const LIMITS = { texts: 14, controls: 6, chars: 260 };

function loadApp(dir) {
  const f = path.join(EX, dir, 'app.js');
  if (!fs.existsSync(f)) return null;
  return fs.readFileSync(f, 'utf8');
}

function measure(src) {
  // Text nodes: __A_Text( or Text( calls
  const textCalls = (src.match(/__A_Text\s*\(/g) || []).length + (src.match(/[^_]Text\s*\(/g) || []).length;
  // Buttons / interactive: __A_Button(, Button(, Switch(, Slider(
  const buttons = (src.match(/__A_Button\s*\(/g) || []).length + (src.match(/[^_]\bButton\s*\(/g) || []).length;
  const switches = (src.match(/Switch\s*\(/g) || []).length;
  const sliders = (src.match(/Slider(?:Widget)?\s*\(/g) || []).length;
  // Count distinct UI string literals (rough char budget). Grab quoted strings
  // that look like UI copy (not identifiers/hex), sum their lengths.
  let chars = 0; let strings = 0;
  const re = /(['"])((?:\\.|(?!\1).)*)\1/g; let m;
  while ((m = re.exec(src)) !== null) {
    const s = m[2];
    if (/^#[0-9A-Fa-f]{3,8}$/.test(s)) continue;      // hex color
    if (/^[a-z_][a-z0-9_]*$/.test(s)) continue;         // identifier-ish
    if (/^(row|column|none|absolute|flex|center|left|right|top|bottom)$/.test(s)) continue;
    chars += s.length; strings++;
  }
  return {
    texts: textCalls,
    controls: buttons + switches + sliders,
    chars,
    strings,
  };
}

function classify(m) {
  const over = [];
  if (m.texts > LIMITS.texts) over.push(`texts ${m.texts}>${LIMITS.texts}`);
  if (m.controls > LIMITS.controls) over.push(`controls ${m.controls}>${LIMITS.controls}`);
  if (m.chars > LIMITS.chars) over.push(`chars ${m.chars}>${LIMITS.chars}`);
  return over;
}

const dirs = fs.readdirSync(EX).filter(d => {
  try { return fs.statSync(path.join(EX, d)).isDirectory(); } catch { return false; }
}).sort();

const rows = [];
for (const d of dirs) {
  const src = loadApp(d);
  if (!src) continue;
  const m = measure(src);
  const over = classify(m);
  rows.push({ app: d, ...m, over, overloaded: over.length > 0 });
}

rows.sort((a, b) => (b.over.length - a.over.length) || (b.chars - a.chars));

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(rows, null, 2));
} else {
  const over = rows.filter(r => r.overloaded);
  console.log(`apps scanned: ${rows.length}`);
  console.log(`overloaded (density over wrist limits): ${over.length}`);
  console.log(`\nlimits: texts<=${LIMITS.texts} controls<=${LIMITS.controls} chars<=${LIMITS.chars}\n`);
  console.log('OVERLOADED (sorted by #limits broken, then char count):');
  for (const r of over) {
    console.log(`  ${r.app.padEnd(24)} texts=${String(r.texts).padStart(3)} ctrl=${String(r.controls).padStart(2)} chars=${String(r.chars).padStart(4)}  [${r.over.join(', ')}]`);
  }
}
