// r319 host harness: component tokens, theme inheritance and transition intent.
const assert = require('node:assert/strict');
const { prelude } = require('./lib/prelude_runner.js');
const vm = require('node:vm');

function fresh() {
  let now = 0, nextNode = 0;
  const messages = [];
  const ctx = vm.createContext({
    lume: {
      _nowMs: () => now,
      createNode: () => ++nextNode,
      nativeAnimate: () => 1,
      nativeAnimateCancel: () => {},
      setAttr: (...a) => messages.push(a),
      setPressEvent: () => {},
      log: () => {}
    }
  });
  vm.runInContext(prelude, ctx, { filename: 'lume_prelude.js' });
  return {
    ctx, messages,
    run: js => vm.runInContext(js, ctx),
    pass: name => console.log('PASS ' + name)
  };
}

// 1. components validation: legal two-level structure, all malformed forms throw.
{
  const h = fresh();
  h.run("lume.theme.set({colors:{text:'#FFFFFF'},components:{card:{bg:'#132435',pad:8},text:{'muted.fg':'#9EB3C6'}},radius:12,fontScale:1})");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(h.run('lume.theme.get().components'))),
    {card:{bg:'#132435',pad:8},text:{'muted.fg':'#9EB3C6'}});
  for (const bad of ['7', '[]', 'null', '"x"']) {
    assert.throws(() => h.run('lume.theme.set({components:' + bad + '})'), /theme components must be an object/, bad);
  }
  assert.throws(() => h.run("lume.theme.set({components:{card:7}})"), /component tokens must be an object/);
  assert.throws(() => h.run("lume.theme.set({components:{card:[]}})"), /component tokens must be an object/);
  assert.throws(() => h.run("lume.theme.set({components:{card:{bg:'red'}}})"), /component color must be #RRGGBB/);
  assert.throws(() => h.run("lume.theme.set({components:{card:{bg:{r:1,g:2}}}})"), /component token must be #RRGGBB or a finite number/);
  assert.throws(() => h.run("lume.theme.set({components:{card:{bg:NaN}}})"), /component token must be #RRGGBB or a finite number/);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(h.run('lume.theme.get().colors'))), {text:'#FFFFFF'});
  h.pass('components two-level validation; bad shapes/colors/depth throw');
}

// 2. token() reads components + top-level colors; styles resolve the same table.
{
  const h = fresh();
  h.run("lume.theme.set({colors:{text:'#F2F7FB'},components:{card:{bg:'#132435'},button:{'primary.bg':'#40D8B0'}}})");
  assert.equal(h.run("lume.theme.token('card.bg')"), '#132435');
  assert.equal(h.run("lume.theme.token('button.primary.bg')"), '#40D8B0');
  assert.equal(h.run("lume.theme.token('text')"), '#F2F7FB');
  assert.equal(h.run("lume.theme.token('missing')"), undefined);
  assert.equal(h.run("lume.theme.token('card')"), undefined);
  assert.throws(() => h.run("lume.theme.token('')"), /token path must be a nonempty string/);
  h.run("var c=View({style:{background:'card.bg'}})");
  assert.deepStrictEqual(h.messages, [[1,1,0x132435]]);
  h.run("var t=View({style:{background:function(){return lume.theme.token('button.primary.bg');}}})");
  assert.deepStrictEqual(h.messages.slice(-1), [[2,1,0x40D8B0]]);
  h.messages.length = 0;
  h.run("lume.theme.set({colors:{text:'#F2F7FB'},components:{card:{bg:'#000000'},button:{'primary.bg':'#111111'}}})");
  assert.deepStrictEqual(h.messages, [[1,1,0x000000],[2,1,0x111111]]);
  h.pass('token() resolves components/colors and tracks named styles');
}

// 3. extend() is a pure deep merge: recursion, array replace, undefined skip.
{
  const h = fresh();
  const merged = h.run(`lume.theme.extend(
    {colors:{text:'#FFFFFF',bg:'#000000'},radius:12,components:{card:{bg:'#112233',pad:4}},order:[1,2,3]},
    {colors:{text:'#F2F7FB'},radius:undefined,components:{card:{bg:'#445566'}},order:[9]})`);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(merged)), {
    colors:{text:'#F2F7FB',bg:'#000000'}, radius:12,
    components:{card:{bg:'#445566',pad:4}}, order:[9]
  });
  const kept = h.run(`lume.theme.extend({colors:{text:'#FFFFFF'},radius:8},
    {colors:{},radius:undefined,fontScale:undefined})`);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(kept)), {colors:{text:'#FFFFFF'},radius:8});
  const originalBase = {colors:{card:{bg:'#000000'}},list:[1,2]};
  const originalPatch = {colors:{card:{bg:'#FFFFFF'}}};
  const derived = h.run('lume.theme.extend(' + JSON.stringify(originalBase) + ',' + JSON.stringify(originalPatch) + ')');
  assert.deepStrictEqual(originalBase, {colors:{card:{bg:'#000000'}},list:[1,2]});
  assert.deepStrictEqual(originalPatch, {colors:{card:{bg:'#FFFFFF'}}});
  h.run('globalThis.derived = lume.theme.extend(' + JSON.stringify(originalBase) + ',{})');
  h.run('derived.colors.card.bg = "#123456"');
  assert.equal(originalBase.colors.card.bg, '#000000');
  for (const args of ['null,{}', '{},null', '7,{}', '{},[]', '"x",{}', '{},7']) {
    assert.throws(() => h.run('lume.theme.extend(' + args + ')'), /theme extend (base|patch) must be an object/, args);
  }
  // Derived theme is accepted by set() and keeps its structure.
  h.run(`globalThis.dark = lume.theme.extend({colors:{text:'#FFFFFF'},components:{card:{bg:'#112233'}}},
    {colors:{text:'#F2F7FB'},components:{card:{bg:'#0D1B2A'}}})`);
  h.run('lume.theme.set(dark)');
  assert.equal(h.run("lume.theme.token('card.bg')"), '#0D1B2A');
  assert.equal(h.run("lume.theme.get().colors.text"), '#F2F7FB');
  h.pass('extend() deep merge, arrays replace, undefined ignored, pure');
}

// 4. set() without options stays byte-equivalent to the legacy behavior.
{
  const h = fresh();
  h.run("lume.theme.set({colors:{primary:'#0B1E3F',text:'#FFFFFF'},radius:12,fontScale:1.25})");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(h.run('lume.theme.get()'))),
    {colors:{primary:'#0B1E3F',text:'#FFFFFF'},radius:12,fontScale:1.25});
  h.run("var themed = View({style:{background:'primary',borderColor:'text'}})");
  assert.deepStrictEqual(h.messages, [[1,1,0x0B1E3F],[1,12,12],[1,14,0xffffff]]);
  h.run("lume.theme.set({colors:{primary:'#E9F2FA',text:'#23425F'},radius:16,fontScale:1})");
  assert.deepStrictEqual(h.messages.slice(3), [[1,1,0xE9F2FA],[1,12,16],[1,14,0x23425F]]);
  assert.throws(() => h.run("lume.theme.set({colors:{primary:'broken'}})"), /theme color/);
  assert.throws(() => h.run("lume.theme.set({radius:-1})"), /theme radius/);
  assert.throws(() => h.run("lume.theme.set({fontScale:0})"), /theme fontScale/);
  assert.throws(() => h.run("lume.theme.set(null)"), /theme must be an object/);
  h.pass('set() legacy snapshot, ATTR repaint and error messages unchanged');
}

// 5. transitionMs validation + transition() status query.
{
  const h = fresh();
  h.run("lume.theme.set({colors:{text:'#FFFFFF'}},{transitionMs:200})");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(h.run('lume.theme.transition()'))), {transitionMs:200});
  for (const bad of ['-1', '2001', '1.5', 'NaN', '"200"']) {
    assert.throws(() => h.run('lume.theme.set({colors:{text:"#000000"}},{transitionMs:' + bad + '})'),
      /theme transitionMs must be an integer 0\.\.2000/, bad);
  }
  for (const bad of ['7', '[]', 'null', '"x"']) {
    assert.throws(() => h.run('lume.theme.set({colors:{text:"#000000"}},' + bad + ')'),
      /theme options must be an object/, bad);
  }
  // A failed set is atomic: neither the theme nor the transition intent moves.
  assert.equal(h.run("lume.theme.get().colors.text"), '#FFFFFF');
  assert.equal(h.run('lume.theme.transition().transitionMs'), 200);
  h.run("lume.theme.set({colors:{text:'#F2F7FB'}})");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(h.run('lume.theme.transition()'))), {transitionMs:0});
  h.run("lume.theme.set({colors:{text:'#000000'}},{transitionMs:0})");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(h.run('lume.theme.transition()'))), {transitionMs:0});
  h.run("lume.theme.set({colors:{text:'#111111'}},{})");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(h.run('lume.theme.transition()'))), {transitionMs:0});
  h.pass('transitionMs 0..2000 integer validation; transition() records intent');
}

// 6. get() snapshot is a deep copy at both levels, including components.
{
  const h = fresh();
  h.run("lume.theme.set({colors:{text:'#FFFFFF'},radius:12,components:{card:{bg:'#112233',pad:4}}})");
  h.run("lume.theme.get().colors.text = '#000000'");
  h.run("lume.theme.get().components.card.bg = '#000000'");
  h.run("lume.theme.get().components.card.pad = 99");
  assert.equal(h.run("lume.theme.get().colors.text"), '#FFFFFF');
  assert.equal(h.run("lume.theme.get().components.card.bg"), '#112233');
  assert.equal(h.run("lume.theme.get().components.card.pad"), 4);
  assert.equal(h.run("lume.theme.token('card.bg')"), '#112233');
  h.pass('get() returns an isolated deep copy of colors and components');
}

// 7. transition intent must not create a scheduler or a resident interval.
{
  const h = fresh();
  assert.equal(h.run('Object.keys(__timers).length'), 0);
  assert.equal(h.run('__animTimer'), 0);
  for (let i = 0; i < 5; i++) {
    h.run(`lume.theme.set({colors:{text:'#000000'},components:{card:{bg:'#112233'}}},{transitionMs:200})`);
  }
  assert.equal(h.run('Object.keys(__timers).length'), 0, 'no theme-owned timer');
  assert.equal(h.run('__animTimer'), 0, 'no shared anim interval started');
  assert.equal(h.run('Object.keys(__animSoft).length'), 0, 'no soft anim entries');
  h.pass('theme.set never starts an interval; no second scheduler');
}

console.log('ALL R319 THEME TOKEN CASES PASSED');
