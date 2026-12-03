lume.render.interpolation(400);
var pos = signal(20);
var root = View({style:{width:480,height:480,background:'#000000'}});
var box = View({parent:root,style:{position:'absolute',x:function(){return pos();},y:80,width:40,height:40,background:'#FF0000'}});
lume.system.setTimeout(function(){pos.set(200);},100);
