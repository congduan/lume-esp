const profile = window.__LUME_DEVICE || { w: 480, h: 480, shape: 'square' };
const device = document.getElementById('device');
// Size the preview before the renderer measures anything. index.html keeps the
// 480px square defaults for the no-JS case; these inline styles override them.
device.style.width = profile.w + 'px';
device.style.height = profile.h + 'px';
device.style.borderRadius = profile.shape === 'round' ? '50%' : '24px';
device.dataset.shape = profile.shape;
if (profile.id) device.dataset.device = profile.id;
const caption = document.querySelector('header span');
if (caption) caption.textContent = `${profile.w} \u00d7 ${profile.h} ${profile.shape === 'round' ? 'round' : 'square'}`;
const renderer = new LumeRenderer(device, input => fetch('/input', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
}).catch(e => { document.getElementById('error').textContent = String(e); }));
let generation = 0, since = 0, polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  try {
    const response = await fetch(`/messages?generation=${generation}&since=${since}`, { cache: 'no-store' });
    const data = await response.json();
    if (data.reset) renderer.reset();
    renderer.replay(data.messages);
    generation = data.generation; since = data.next;
    document.getElementById('error').textContent = data.error || '';
  } catch (e) { document.getElementById('error').textContent = String(e); }
  finally { polling = false; }
}
poll(); setInterval(poll, 120);
