/* r300 P1 verification app: tactile press button scale + expanding ripple +
 * opacity fade driven purely by native lume.anim.to() (zero setInterval!).
 * Mirrors mobile_motion Scene 2 visuals using native View nodes so ON-path
 * lume.anim (x/y/width/height/opacity + easing + onComplete + cancel) can be
 * verified end-to-end in esp32sim. Plain global script, ASCII-only. */
var root = View({ style: { width: 480, height: 480, background: '#0D1420', scroll: 'none' } });

var title = Text({ parent: root, text: 'LUME.ANIM PRESS DEMO',
  style: { position: 'absolute', x: 76, y: 76, width: 328, height: 24,
    fontSize: 16, color: '#F2F7FB', textAlign: 'center', borderRadius: 0 } });

var statusSig = signal('READY');
var statusTxt = Text({ parent: root, text: function () { return statusSig(); },
  style: { position: 'absolute', x: 76, y: 104, width: 328, height: 22,
    fontSize: 14, color: '#40D8B0', textAlign: 'center', borderRadius: 0 } });

/* Card stage matching mobile_motion safe square */
var card = View({ parent: root,
  style: { position: 'absolute', x: 92, y: 144, width: 296, height: 146,
    background: '#16202E', borderRadius: 12, scroll: 'none' } });

/* Expanding translucent ripple ring (animated width/height/x/y/opacity) */
var ripple = View({ parent: root,
  style: { position: 'absolute', x: 220, y: 197, width: 40, height: 40,
    background: '#F2F7FB', borderRadius: 999, opacity: 0, scroll: 'none' } });

/* Tactile button body (animated x/y/width/height/opacity via lume.anim) */
var btn = View({ parent: root,
  style: { position: 'absolute', x: 134, y: 178, width: 212, height: 78,
    background: '#40D8B0', borderRadius: 14, opacity: 1, scroll: 'none' } });

var btnLabel = Text({ parent: root, text: 'ANIMATED PRESS',
  style: { position: 'absolute', x: 134, y: 207, width: 212, height: 24,
    fontSize: 16, color: '#0D1420', textAlign: 'center', borderRadius: 0 } });

var completed = 0;

function runPressAnim() {
  /* Phase 1: tactile dip (0.92x scale) + ripple burst */
  statusSig.set('DIP');
  lume.anim.to(btn, { attr: 'x', from: 134, to: 143, durationMs: 120, easing: 'ease-out' });
  lume.anim.to(btn, { attr: 'y', from: 178, to: 181, durationMs: 120, easing: 'ease-out' });
  lume.anim.to(btn, { attr: 'width', from: 212, to: 194, durationMs: 120, easing: 'ease-out' });
  lume.anim.to(btn, { attr: 'height', from: 78, to: 72, durationMs: 120, easing: 'ease-out' });
  lume.anim.to(btn, { attr: 'opacity', from: 1, to: 0.72, durationMs: 120, easing: 'ease-out',
    onComplete: function () {
      completed++;
      lume.log('ANIM_COMPLETE phase=dip count=' + completed);
      statusSig.set('RELEASE #' + completed);
      /* Phase 2: spring-like ease-in-out return */
      lume.anim.to(btn, { attr: 'x', to: 134, durationMs: 220, easing: 'ease-in-out' });
      lume.anim.to(btn, { attr: 'y', to: 178, durationMs: 220, easing: 'ease-in-out' });
      lume.anim.to(btn, { attr: 'width', to: 212, durationMs: 220, easing: 'ease-in-out' });
      lume.anim.to(btn, { attr: 'height', to: 78, durationMs: 220, easing: 'ease-in-out' });
      lume.anim.to(btn, { attr: 'opacity', to: 1, durationMs: 220, easing: 'ease-in-out',
        onComplete: function () {
          completed++;
          lume.log('ANIM_COMPLETE phase=release count=' + completed);
          statusSig.set('DONE #' + completed);
        }
      });
    }
  });

  /* Simultaneous translucent ripple expansion + fade */
  lume.anim.to(ripple, { attr: 'x', from: 220, to: 168, durationMs: 320, easing: 'ease-out' });
  lume.anim.to(ripple, { attr: 'y', from: 197, to: 145, durationMs: 320, easing: 'ease-out' });
  lume.anim.to(ripple, { attr: 'width', from: 40, to: 144, durationMs: 320, easing: 'ease-out' });
  lume.anim.to(ripple, { attr: 'height', from: 40, to: 144, durationMs: 320, easing: 'ease-out' });
  lume.anim.to(ripple, { attr: 'opacity', from: 0.85, to: 0, durationMs: 320, easing: 'ease-out',
    onComplete: function () {
      completed++;
      lume.log('ANIM_COMPLETE phase=ripple count=' + completed);
    }
  });
}

/* Trigger automatically on start so headless esp32sim captures full lifecycle */
lume.system.setTimeout(runPressAnim, 200);
lume.log('R300_PRESS_ANIM_DEMO READY');
