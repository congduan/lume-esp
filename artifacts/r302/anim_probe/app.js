/* r302 esp32sim probe: a real lume.anim 'bg' animation on a retained View.
 * Full-screen target makes the final frame's pixel colour directly assertable;
 * the completion token proves frames actually advanced beyond registration. */
var probeRoot = View({style:{width:480, height:480, background:'#000000', scroll:'none'}});
var probeBox = View({parent:probeRoot, style:{position:'absolute', x:0, y:0,
  width:480, height:480, background:'#000000', scroll:'none'}});
lume.system.setTimeout(function () {
  lume.log('R302 PROBE bg start from=0x000000 to=0x26A589');
  lume.anim.to(probeBox, { attr:'bg', from:0x000000, to:0x26A589,
    durationMs:800, easing:'linear', onComplete:function () {
      lume.log('R302 PROBE bg COMPLETE token fired');
    } });
}, 3200);
