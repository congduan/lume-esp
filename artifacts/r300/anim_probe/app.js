var root = View({style:{width:480,height:480,background:'#000000'}});
var box = View({parent:root,style:{position:'absolute',x:20,y:80,width:80,height:80,background:'#FF0000'}});
lume.anim.to(box,{attr:'x',from:20,to:200,durationMs:240,easing:'ease-in-out',onComplete:function(){lume.log('R300 ANIM X COMPLETE');}});
lume.anim.to(box,{attr:'opacity',from:0,to:1,durationMs:240,easing:'linear',onComplete:function(){lume.log('R300 ANIM OPACITY COMPLETE');}});
