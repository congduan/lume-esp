/* r166: ColorPicker -> live app tint -> KV on SAVE. ASCII-only app layer. */
import '../../runtime/shell.js';

/* r319: component tokens, deep-merge inheritance and token() lookup.
 * r320: D/L now crossfades themed colors in the engine (240 ms). */
var baseTheme = {
  colors: {bg:'#07111D',primary:'#07111D',surface:'#132435',surfaceAlt:'#1C3449',
    text:'#F2F7FB',textDim:'#9EB3C6',accent:'#40D8B0',danger:'#FF6B79',success:'#40D8B0'},
  components: {
    card: {bg:'#132435',ink:'#F2F7FB'},
    text: {muted:'#9EB3C6'},
    button: {'primary.bg':'#40D8B0'}
  },
  radius:12,spacing:12,fontScale:1
};
var darkTheme = lume.theme.extend(baseTheme, {
  colors: {bg:'#040A12',surface:'#0C1826',surfaceAlt:'#152A3D'},
  components: {card: {bg:'#0C1826',ink:'#DCEAF2'},text: {muted:'#7E97A8'}}
});
lume.theme.set(baseTheme);
var isDark = false;

var stored = lume.storage.kv.get('demo.color');
var initial = lume.ui.shell.hexToHsv(stored) ? stored : '#40D8B0';
var selected = signal(initial);
var saved = signal(false);
/* r203: compact 210x252 picker plus title / live value / swatches all inside
 * the 466 px round safe area [75,405]. Default ColorPicker remains 300x360. */
var frame = View({style:{width:'100%',height:'100%',display:'flex',flexDirection:'column',padding:40,gap:0,background:'bg',scroll:'none'}});
var root = View({parent:frame,style:{width:'100%',height:'100%',padding:0,gap:0,background:'bg',scroll:'none'}});
Text({parent:root,text:'COLOR STUDIO',style:{x:95,y:36,width:210,height:20,
  fontSize:16,textAlign:'center',color:function(){return lume.theme.token('text.muted');}}});
/* ColorPicker stays screen-rooted so its gesture hit-test matches screen x/y. */
var picker = lume.ui.shell.ColorPicker({x:135,y:104,compact:true,initialHex:initial,
  onChange:function (hex) { selected.set(hex); saved.set(false); },
  onConfirm:function (hex) {
    selected.set(hex);
    if (lume.storage.kv.set('demo.color',hex) === 0) saved.set(true);
  }});
var themeButton = Button({parent:root,title:'D/L',
  style:{x:38,y:108,width:48,height:48,borderRadius:10,background:'surfaceAlt'},
  onPress:function () {
    isDark = !isDark;
    lume.theme.set(isDark ? darkTheme : baseTheme, {transitionMs:240});
  }});
var display = Text({parent:root,text:function () { return selected(); },
  style:{x:120,y:320,width:160,height:18,fontSize:14,
    color:function(){return lume.theme.token('card.ink');},textAlign:'center'}});
var circle = View({parent:root,style:{x:110,y:342,width:22,height:22,borderRadius:11,
  background:function () { return selected(); }}});
var rectangle = View({parent:root,style:{x:174,y:344,width:34,height:18,borderRadius:5,
  background:function () { return selected(); }}});
var sample = Canvas({parent:root,width:28,height:22,style:{x:245,y:342},
  onDraw:function (c) { c.fillColor('#07111D'); c.fillRect(0,0,28,22);
    c.text(5,5,'Aa',selected()); }});
var toast = Text({parent:root,text:function () { return saved() ? 'SAVED' : 'LIVE'; },
  style:{x:290,y:36,width:72,height:20,fontSize:14,textAlign:'center',
    color:function(){return lume.theme.token('button.primary.bg');}}});
globalThis.colorDemo = {picker:picker,display:display,circle:circle,rectangle:rectangle,
  sample:sample,toast:toast,themeButton:themeButton,darkTheme:darkTheme};
