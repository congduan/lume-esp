/* r375: guard the playground CSS layout contract.
 *
 * Root cause of the r375 mass "cut-off / uneven margin" reports: the browser
 * simulator renders the firmware layout with DOM nodes. Firmware computes
 * width:100% against the CONTENT box (parent.w - padding), so the simulator
 * MUST set box-sizing:border-box on .lume-node. Without it, every app using
 * `width:'100%' + padding:44` overflows by 2*padding (88px) and looks clipped.
 *
 * This is a static, dependency-free guard so the regression can't come back.
 */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const css=fs.readFileSync(path.resolve(__dirname,'../website/playground/playground.css'),'utf8');
const assert=require('node:assert/strict');
let fails=0;
function check(label,fn){try{fn();console.log('PASS '+label);}catch(e){fails++;console.error('FAIL '+label+': '+e.message);}}

function ruleBody(selector){
  // capture one or more rule blocks whose selector list contains `selector`
  const re=/([^{}]+)\{([^{}]*)\}/g; let m, bodies=[];
  while((m=re.exec(css))){ if(m[1].split(',').map(s=>s.trim()).includes(selector)) bodies.push(m[2]); }
  return bodies;
}

check('.lume-node uses box-sizing:border-box (firmware content-box parity)',()=>{
  const bodies=ruleBody('.lume-node');
  assert(bodies.length>0,'.lume-node rule missing');
  assert(bodies.some(b=>/box-sizing\s*:\s*border-box/.test(b)),
    '.lume-node lacks box-sizing:border-box -> width:100% + padding overflows like r375');
});

check('device wrap hides overflow (clips simulator to screen)',()=>{
  const bodies=ruleBody('.device-wrap');
  assert(bodies.some(b=>/overflow\s*:\s*hidden/.test(b)),'.device-wrap must clip to screen');
});

if(fails){process.exit(1);}
console.log('ALL PASS playground CSS contract');
