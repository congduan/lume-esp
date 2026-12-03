var root = View({style:{width:480,height:480,background:'#000000'}});
for (var i = 0; i < 120; i++) {
  View({parent:root,style:{position:'absolute',x:20+(i%12)*36,
    y:20+Math.floor(i/12)*40,width:28,height:28,
    background:'#3366AA',borderRadius:6,padding:2,margin:1}});
}
