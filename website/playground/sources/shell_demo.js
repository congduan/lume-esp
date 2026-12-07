/** Status bar and edge navigation; the host controls the active page.
 *  The page content is centered by flex; StatusBar/EdgeNavigation are layered
 *  on top (created after the root so they stay on top of it). */
import '../../runtime/shell.js';

const page = signal(0);
const pages = ['Home', 'Sensors', 'Settings'];
/* r260: the only state is this signal; Stepper's +/- report clamped values
 * straight back through onChange (no internal copy). */
const amount = signal(5);
/* r261: Checkbox joins the same controlled family; the checked state lives
 * in this signal and the component holds no copy. */
const wifiOn = signal(false);

View({ style: {
  width: '100%', height: '100%', background: '#0B1E3F', scroll: 'none',
  display: 'flex', flexDirection: 'column', alignItems: 'center',
  justifyContent: 'center', padding: 40, paddingTop: 144, paddingBottom: 76, gap: 10
} }, [
  Text({ text: () => pages[page()], style: { textAlign: 'center' } }),
  Text({ text: () => 'selected ' + (page() + 1), style: {} }),
  Text({ text: () => 'page ' + (page() + 1) + ' / 3', style: {} }),
  Button({ title: 'Next', style: { width: 180, height: 48, borderRadius: 12 },
    onPress: () => page.set((page() + 1) % pages.length) }),
  Button({ title: 'Dialog', style: { width: 180, height: 48 },
    onPress: () => lume.ui.shell.Dialog({title:'Sample dialog',message:'A shell component demo.',
      buttons:[{label:'Cancel',style:'plain'},
        {label:'OK',style:'primary',onPress:() => lume.ui.shell.Toast.show('Confirmed')} ]}) }),
  Button({ title: 'Toast', style: { width: 180, height: 48 },
    onPress: () => lume.ui.shell.Toast.show('Saved', {durationMs:2000}) }),
  Text({ text: () => 'stepper ' + amount(), style: {} }),
  Text({ text: () => 'wifi ' + (wifiOn() ? 'on' : 'off'), style: {} }),
]);

/* r256: controlled three-way selector. The signal is the only state; the
 * component's onChange writes straight back to it (no internal copy). */
lume.ui.shell.SegmentedControl({
  options: pages,
  value: () => page(),
  onChange: i => page.set(i),
  x: 72, y: 96, width: 336, height: 48,
});

/* r260: controlled three-segment numeric stepper; the value Text follows the
 * signal via a bound getter, so a +/- press only posts ATTR changes. */
lume.ui.shell.Stepper({
  value: () => amount(),
  min: 1, max: 60, step: 1,
  onChange: v => amount.set(v),
  x: 72, y: 160, width: 336, height: 48,
});

/* r261: controlled checkbox; a press only reports the suggested next value,
 * the signal write-back keeps the glyph and status Text in sync (ATTR only). */
lume.ui.shell.Checkbox({
  value: () => wifiOn(),
  label: () => 'wifi ' + (wifiOn() ? 'on' : 'off'),
  onChange: v => wifiOn.set(v),
  x: 72, y: 224, boxSize: 40,
});

lume.ui.shell.StatusBar({ shape: 'round', left: 'Shell demo',
  right: () => 'page ' + (page() + 1), background: '#111111' });
lume.ui.shell.EdgeNavigation({
  onBack: () => { if (page() > 0) { page.set(page() - 1); return true; } return false; },
  onPageSwipe: dir => page.set((page() + (dir === 'left' ? 1 : -1) + pages.length) % pages.length),
  indicator: true,
});
