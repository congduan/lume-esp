/* Optional shell components. Import this file into an app bundle after the embedded prelude. */
(function () {
  var shell = lume.ui && lume.ui.shell || {};
  var cleanups = {};
  /* Shell-owned spacing extension: the embedded prelude remains unchanged. */
  var nativeThemeSet = lume.theme.set, nativeThemeGet = lume.theme.get;
  var spacing, spaced = {}, declared = {};
  if (!Object.keys(nativeThemeGet().colors).length) {
    nativeThemeSet({colors:{bg:'#07111D',primary:'#07111D',surface:'#132435',
      surfaceAlt:'#1C3449',text:'#F2F7FB',textDim:'#9EB3C6',accent:'#40D8B0',
      danger:'#FF6B79',success:'#40D8B0'},radius:12,fontScale:1});
    spacing = 12;
  }
  lume.theme.set = function (next, options) {
    if (!next || typeof next !== 'object' || Array.isArray(next)) return nativeThemeSet(next, options);
    var value = next.spacing;
    if (value !== undefined && (typeof value !== 'number' || !isFinite(value) || value < 0 || Math.floor(value) !== value))
      throw new Error('lume: theme spacing must be nonnegative integer pixels');
    var prevSpacing = spacing;
    spacing = value;
    try {
      nativeThemeSet(next, options);
    } catch (e) {
      spacing = prevSpacing;
      throw e;
    }
    Object.keys(spaced).forEach(function (id) {
      var record = spaced[id];
      if (record.padding) {
        lume.setAttr(Number(id), 10, spacing === undefined ? 0 : spacing);
        Object.keys(record.sides).forEach(function (key) { lume.setAttr(Number(id), Number(key), record.sides[key]); });
      }
      if (record.gap) lume.setAttr(Number(id), 11, spacing === undefined ? 0 : spacing);
    });
  };
  lume.theme.get = function () { var current = nativeThemeGet(); current.spacing = spacing; return current; };
  var nativeView = View;
  var nativeDispatchRemove = __lume_dispatchRemove;
  __lume_dispatchRemove = function (id) { delete spaced[id]; delete declared[id]; nativeDispatchRemove(id); };
  View = function (props, children) {
    props = props || {};
    var style = props.style || {};
    if (spacing === undefined || (style.padding !== undefined && style.gap !== undefined)) {
      var plainId = nativeView(props, children);
      declared[plainId] = style;
      return plainId;
    }
    var copy = {}, styled = {};
    Object.keys(props).forEach(function (key) { copy[key] = props[key]; });
    Object.keys(style).forEach(function (key) { styled[key] = style[key]; });
    var inheritPadding = style.padding === undefined, inheritGap = style.gap === undefined;
    if (inheritPadding) styled.padding = spacing;
    if (inheritGap) styled.gap = spacing;
    copy.style = styled;
    var id = nativeView(copy, children);
    declared[id] = style;
    if (inheritPadding || inheritGap) {
      var sides = {};
      if (inheritPadding) ['Top','Right','Bottom','Left'].forEach(function (side, i) {
        var key = 'padding' + side;
        if (style[key] !== undefined) sides[30 + i] = style[key];
      });
      spaced[id] = { padding: inheritPadding, gap: inheritGap, sides: sides };
    }
    return id;
  };
  function color(name, fallback) { return function () { return lume.theme.get().colors[name] || fallback; }; }
  var cardWarnedNoLabel = false;
  function cardNoop() {}
  function cardToneBg(tone) {
    var cols = lume.theme.get().colors || {};
    if (tone === 'accent') return cols.accent || '#40D8B0';
    if (tone === 'danger') return cols.danger || '#FF6B79';
    if (tone === 'success') return cols.success || '#40D8B0';
    return cols.surface || '#132435';
  }
  function cardNonNegInt(name, value, fallback) {
    var n = value === undefined ? fallback : value;
    if (typeof n !== 'number' || !isFinite(n) || n < 0 || Math.floor(n) !== n) {
      throw new RangeError('lume: Card ' + name + ' must be nonnegative integer');
    }
    return n;
  }
  function Card(p) {
    p = (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
    var tone = p.tone === undefined ? 'surface' : p.tone;
    if (tone !== 'surface' && tone !== 'accent' && tone !== 'danger' && tone !== 'success') {
      throw new TypeError('lume: Card tone must be surface, accent, danger or success');
    }
    var themeRadius = lume.theme.get().radius;
    var defaultRadius = (typeof themeRadius === 'number' && isFinite(themeRadius) &&
      themeRadius >= 0 && Math.floor(themeRadius) === themeRadius) ? themeRadius : 12;
    var padding = cardNonNegInt('padding', p.padding, 16);
    var radius = cardNonNegInt('radius', p.radius, defaultRadius);
    var gap = cardNonNegInt('gap', p.gap, 12);
    var disabled = p.disabled === true;
    var children = Array.isArray(p.children) ? p.children : [];
    var a11yLabel = (typeof p.a11yLabel === 'string' && p.a11yLabel.length > 0) ? p.a11yLabel : '';
    if (!a11yLabel && children.length === 0 && !cardWarnedNoLabel) {
      cardWarnedNoLabel = true;
      if (typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn('lume: Card rendered without children or a11yLabel');
      }
    }
    var style = {
      background: tone === 'surface' ? 'surface' : function () { return cardToneBg(tone); },
      borderRadius: radius,
      padding: padding,
      gap: gap,
      display: 'flex',
      flexDirection: 'column',
      scroll: 'none'
    };
    if (disabled) style.opacity = 0.45;
    var userStyle = (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    if (userStyle) {
      Object.keys(userStyle).forEach(function (key) { style[key] = userStyle[key]; });
    }
    var handler = typeof p.onPress === 'function' ? p.onPress : undefined;
    var id = View({
      parent: p.parent,
      style: style,
      onPress: disabled ? cardNoop : handler
    }, children);
    cleanups[id] = function () {
      if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(id);
      lume.removeChild(id);
    };
    return id;
  }
  var iconButtonWarnedNoLabel = false;
  function iconButtonNoop() {}
  function iconButtonToneBg(tone) {
    var cols = lume.theme.get().colors || {};
    if (tone === 'primary') return cols.accent || '#40D8B0';
    if (tone === 'danger') return cols.danger || '#FF6B79';
    return cols.surfaceAlt || '#1C3449';
  }
  function iconButtonToneFg(tone) {
    var cols = lume.theme.get().colors || {};
    if (tone === 'primary' || tone === 'danger') return cols.surface || '#132435';
    return cols.text || '#F2F7FB';
  }
  function IconButton(p) {
    p = (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
    if (p.size !== undefined && (typeof p.size !== 'number' || !isFinite(p.size))) {
      throw new TypeError('lume: IconButton size must be a finite number');
    }
    var size = positive('IconButton size', p.size, 56, 120);
    var tone = p.tone === undefined ? 'neutral' : p.tone;
    if (tone !== 'neutral' && tone !== 'primary' && tone !== 'danger') {
      throw new TypeError('lume: IconButton tone must be neutral, primary or danger');
    }
    var disabled = p.disabled === true;
    var title = typeof p.title === 'string' ? p.title : '';
    var a11yLabel = (typeof p.a11yLabel === 'string' && p.a11yLabel.length > 0) ? p.a11yLabel : title;
    if (!a11yLabel && !iconButtonWarnedNoLabel) {
      iconButtonWarnedNoLabel = true;
      if (typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn('lume: IconButton rendered without title or a11yLabel');
      }
    }
    var style = { width: size, height: size, borderRadius: 999, background: 'surfaceAlt' };
    var fgFn = null;
    if (disabled) {
      style.opacity = 0.45;
    } else if (tone === 'primary' || tone === 'danger') {
      style.background = function () { return iconButtonToneBg(tone); };
      fgFn = function () { return iconButtonToneFg(tone); };
      style.color = fgFn;
    }
    var userStyle = (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    if (userStyle) {
      Object.keys(userStyle).forEach(function (key) { style[key] = userStyle[key]; });
    }
    var handler = typeof p.onPress === 'function' ? p.onPress : undefined;
    var id = Button({
      parent: p.parent,
      title: title,
      style: style,
      onPress: disabled ? iconButtonNoop : handler
    });
    if (fgFn && !(userStyle && Object.prototype.hasOwnProperty.call(userStyle, 'color'))) {
      var fgEff = effect(function () {
        var hex = fgFn();
        if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) {
          lume.setAttr(id, 58, parseInt(hex.slice(1), 16)); /* ATTR_TEXT_COLOR */
        }
      });
      if (typeof __ownedEffects === 'object' && __ownedEffects) {
        __ownedEffects[id] = __ownedEffects[id] || [];
        __ownedEffects[id].push(fgEff);
      }
    }
    cleanups[id] = function () {
      if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(id);
      lume.removeChild(id);
    };
    return id;
  }
  var dialogs = [], toast = null, actionSheet = null, tooltip = null, skeletons = [], avatars = [];
  var activeDatePicker = null;
  function closeActionSheet(entry) {
    if (!entry || entry.closed) return;
    entry.closed = true;
    if (actionSheet === entry) actionSheet = null;
    lume.removeChild(entry.mask);
    lume.removeChild(entry.card);
    if (entry.onClose) entry.onClose();
  }
  function ActionSheet(p) {
    p = p || {};
    if (!Array.isArray(p.items)) throw new TypeError('lume: ActionSheet items must be an array');
    if (p.items.length < 1 || p.items.length > 8)
      throw new RangeError('lume: ActionSheet items must have 1..8 entries');
    var seenKeys = {}, normalized = [];
    for (var i = 0; i < p.items.length; i++) {
      var item = p.items[i];
      if (!item || typeof item !== 'object' || Array.isArray(item))
        throw new TypeError('lume: ActionSheet item must be an object');
      if (typeof item.key !== 'string' || !item.key)
        throw new TypeError('lume: ActionSheet item key must be a nonempty string');
      if (Object.prototype.hasOwnProperty.call(seenKeys, item.key))
        throw new TypeError('lume: ActionSheet item keys must be unique');
      seenKeys[item.key] = true;
      if (typeof item.label !== 'string' || !item.label)
        throw new TypeError('lume: ActionSheet item label must be a nonempty string');
      var st = item.style === undefined ? 'plain' : item.style;
      if (st !== 'plain' && st !== 'danger')
        throw new TypeError('lume: ActionSheet item style must be plain or danger');
      if (item.disabled !== undefined && typeof item.disabled !== 'boolean')
        throw new TypeError('lume: ActionSheet item disabled must be a boolean');
      normalized.push({ key: item.key, label: item.label, style: st, disabled: item.disabled === true });
    }
    var shapeProp = p.shape === undefined ? 'auto' : p.shape;
    if (shapeProp !== 'auto' && shapeProp !== 'square' && shapeProp !== 'round')
      throw new TypeError('lume: ActionSheet shape must be auto, square or round');
    var anchorProp = p.anchor === undefined ? 'auto' : p.anchor;
    var anchorIsPoint = anchorProp && typeof anchorProp === 'object' && !Array.isArray(anchorProp);
    if (anchorIsPoint) {
      if (typeof anchorProp.x !== 'number' || !isFinite(anchorProp.x) ||
          typeof anchorProp.y !== 'number' || !isFinite(anchorProp.y))
        throw new TypeError('lume: ActionSheet anchor point must have finite numeric x and y');
    } else if (anchorProp !== 'auto' && anchorProp !== 'bottom' && anchorProp !== 'center') {
      throw new TypeError('lume: ActionSheet anchor must be auto, bottom, center or {x, y}');
    }
    if (p.modal !== undefined && typeof p.modal !== 'boolean')
      throw new TypeError('lume: ActionSheet modal must be a boolean');
    if (p.cancelLabel !== undefined && p.cancelLabel !== null && typeof p.cancelLabel !== 'string')
      throw new TypeError('lume: ActionSheet cancelLabel must be a string or null');
    callback('ActionSheet onSelect', p.onSelect);
    callback('ActionSheet onClose', p.onClose);

    if (actionSheet) closeActionSheet(actionSheet);

    var screen = typeof __lumeScreen === 'object' && __lumeScreen ? __lumeScreen : { w: 480, h: 480 };
    var sw = screen.w > 0 ? screen.w : 480;
    var sh = screen.h > 0 ? screen.h : 480;
    var resolvedShape = shapeProp;
    if (resolvedShape === 'auto') {
      if (screen.shape === 'round' || screen.shape === 'square') resolvedShape = screen.shape;
      else resolvedShape = (sw === 466 && sh === 466) ? 'round' : 'square';
    }
    var isRound = resolvedShape === 'round';
    var safeLeft, safeTop, safeRight, safeBottom;
    if (isRound) {
      var insets = safeInsets('round', Math.min(sw, sh));
      var rMargin = 8;
      safeLeft = insets.left + rMargin;
      safeTop = insets.top + rMargin;
      safeRight = sw - insets.right - rMargin;
      safeBottom = sh - insets.bottom - rMargin;
    } else {
      var sMargin = 16;
      safeLeft = sMargin;
      safeTop = sMargin;
      safeRight = sw - sMargin;
      safeBottom = sh - sMargin;
    }
    var safeW = Math.max(1, safeRight - safeLeft);
    var safeH = Math.max(1, safeBottom - safeTop);

    var themeObj = lume.theme.get();
    var radius = typeof themeObj.radius === 'number' ? themeObj.radius : 12;
    var rowRadius = Math.max(0, Math.min(radius, 8));
    var pad = 12, gap = 8, rowH = 48, rowGap = 6;
    var hasTitle = p.title !== undefined && p.title !== null && String(p.title) !== '';
    var hasMessage = p.message !== undefined && p.message !== null && String(p.message) !== '';
    var headerH = 0;
    if (hasTitle) headerH += 24;
    if (hasMessage) headerH += (headerH ? 4 : 0) + 20;
    var hasCancel = p.cancelLabel !== null;
    var cancelText = p.cancelLabel === undefined ? 'CANCEL' : p.cancelLabel;
    var chromeH = pad * 2 + (headerH ? headerH + gap : 0) + (hasCancel ? gap + rowH : 0);
    var fullRowsH = normalized.length * rowH + Math.max(0, normalized.length - 1) * rowGap;
    var visibleCount = Math.min(normalized.length, 4);
    var fourRowsH = visibleCount * rowH + Math.max(0, visibleCount - 1) * rowGap;
    var maxListH = Math.max(rowH, safeH - chromeH);
    var needsScroll = normalized.length > 4 || fullRowsH > maxListH;
    var listH = Math.min(fourRowsH, maxListH);
    var cardH = Math.min(safeH, chromeH + listH);

    var resolvedAnchor = anchorIsPoint ? anchorProp : (anchorProp === 'auto' ? (isRound ? 'center' : 'bottom') : anchorProp);
    var cardW = anchorIsPoint ? Math.min(safeW, 280) : (isRound ? safeW : Math.min(safeW, sw - 48));
    var cardX, cardY;
    if (resolvedAnchor === 'bottom') {
      cardX = Math.floor((sw - cardW) / 2);
      cardY = safeBottom - cardH;
    } else if (resolvedAnchor === 'center') {
      cardX = Math.floor((sw - cardW) / 2);
      cardY = Math.floor((sh - cardH) / 2);
    } else {
      cardX = Math.round(resolvedAnchor.x);
      cardY = Math.round(resolvedAnchor.y);
    }
    var maxX = Math.max(safeLeft, safeRight - cardW);
    var maxY = Math.max(safeTop, safeBottom - cardH);
    if (cardX < safeLeft) cardX = safeLeft;
    if (cardX > maxX) cardX = maxX;
    if (cardY < safeTop) cardY = safeTop;
    if (cardY > maxY) cardY = maxY;

    var entry = { closed: false, onClose: p.onClose };
    entry.mask = View({
      style: {
        x: 0, y: 0, width: sw, height: sh, background: '#000000',
        opacity: 0.65, borderRadius: 0, padding: 0, gap: 0, scroll: 'none',
      },
      onPress: function () {
        if (p.modal !== false && actionSheet === entry) closeActionSheet(entry);
      },
    });
    var children = [];
    if (hasTitle) children.push(Text({
      text: String(p.title),
      style: { fontSize: 18, color: color('text', '#F2F7FB') },
    }));
    if (hasMessage) children.push(Text({
      text: String(p.message),
      style: { fontSize: 14, color: color('textDim', '#9EB3C6'), longMode: 'wrap' },
    }));
    var itemNodes = [];
    for (var j = 0; j < normalized.length; j++) {
      (function (it) {
        var labelColor = it.disabled
          ? color('textDim', '#9EB3C6')
          : (it.style === 'danger' ? color('danger', '#FF6B79') : color('text', '#F2F7FB'));
        var rowStyle = {
          width: '100%', height: rowH, display: 'flex', alignItems: 'center',
          justifyContent: 'center', background: color('surfaceAlt', '#1C3449'),
          borderRadius: rowRadius, padding: 0, gap: 0, scroll: 'none',
        };
        if (it.disabled) rowStyle.opacity = 0.45;
        itemNodes.push(View({
          style: rowStyle,
          onPress: function () {
            if (it.disabled || actionSheet !== entry) return;
            closeActionSheet(entry);
            if (p.onSelect) p.onSelect(it.key);
          },
        }, [Text({ text: it.label, style: { fontSize: 16, color: labelColor, textAlign: 'center' } })]));
      })(normalized[j]);
    }
    children.push(View({
      style: {
        width: '100%', height: listH, display: 'flex', flexDirection: 'column',
        alignItems: 'stretch', padding: 0, gap: rowGap,
        scroll: needsScroll ? 'vertical' : 'none',
        scrollbar: needsScroll ? 'auto' : 'off',
      },
    }, itemNodes));
    if (hasCancel) {
      children.push(View({
        style: {
          width: '100%', height: rowH, display: 'flex', alignItems: 'center',
          justifyContent: 'center', background: color('primary', '#07111D'),
          borderRadius: rowRadius, padding: 0, gap: 0, scroll: 'none',
        },
        onPress: function () {
          if (actionSheet === entry) closeActionSheet(entry);
        },
      }, [Text({ text: cancelText, style: { fontSize: 16, color: color('textDim', '#9EB3C6'), textAlign: 'center' } })]));
    }
    entry.card = View({
      style: {
        x: cardX, y: cardY, width: cardW, height: cardH, display: 'flex',
        flexDirection: 'column', alignItems: 'stretch',
        background: color('surface', '#132435'), borderRadius: radius,
        padding: pad, gap: gap, scroll: 'none',
      },
      onPress: function () {},
    }, children);
    actionSheet = entry;
    return function () { closeActionSheet(entry); };
  }
  function closeDialog(entry) {
    if (entry.closed) return;
    entry.closed = true;
    var i = dialogs.indexOf(entry);
    if (i >= 0) dialogs.splice(i, 1);
    lume.removeChild(entry.mask);
    lume.removeChild(entry.card);
  }
  function Dialog(p) {
    p = p || {};
    if (!Array.isArray(p.buttons)) throw new TypeError('lume: Dialog buttons must be an array');
    var entry = { closed: false };
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480,h:480};
    entry.mask = View({ style: { x:0, y:0, width:screen.w, height:screen.h,
      background:'#000000', opacity:0.65, scroll:'none' },
      onPress: function () { if (p.modal !== false && dialogs[dialogs.length - 1] === entry) closeDialog(entry); } });
    var children = [Text({text:String(p.title || ''),style:{fontSize:20}})];
    if (p.message) children.push(Text({text:String(p.message),style:{longMode:'wrap'}}));
    p.buttons.forEach(function (button) {
      if (!button || ['plain','primary','danger'].indexOf(button.style || 'plain') < 0)
        throw new TypeError('lume: Dialog button style must be plain, primary or danger');
      callback('Dialog onPress', button.onPress);
      var press = function () { if (dialogs[dialogs.length - 1] !== entry) return; closeDialog(entry); if (button.onPress) button.onPress(); };
      if (button.style === 'plain' || !button.style) children.push(View({style:{height:56,width:'100%',
        display:'flex',alignItems:'center',justifyContent:'center',padding:0,gap:0},onPress:press},
        [Text({text:String(button.label),style:{}})]));
      else children.push(Button({title:String(button.label),style:{width:'100%',height:56,
        background:color(button.style === 'danger' ? 'danger' : 'primary', button.style === 'danger' ? '#C62828' : '#385CA5')},onPress:press}));
    });
    entry.card = View({style:{width:screen.w-48,height:'auto',alignItems:'stretch',display:'flex',
      flexDirection:'column',background:color('surface','#202632'),padding:16,gap:12,scroll:'none'},
      align:'center',onPress:function () {}},children);
    dialogs.push(entry);
    return function () { closeDialog(entry); };
  }
  function clearToast() {
    if (!toast) return;
    if (toast.timer) lume.system.clearTimeout(toast.timer);
    if (toast.fade) lume.system.clearTimeout(toast.fade);
    lume.anim.cancel(toast.id, 'opacity');
    lume.removeChild(toast.id);
    toast = null;
  }
  var Toast = { show: function (message, options) {
    options = options || {};
    var duration = options.durationMs === undefined ? 2000 : options.durationMs;
    if (!Number.isInteger(duration) || duration < 1) throw new RangeError('lume: Toast durationMs must be positive integer');
    clearToast();
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480,h:480};
    var opacity = signal(1);
    var id = Text({text:String(message),style:{x:24,y:options.position === 'top' ? 48 : screen.h - 80,
      width:screen.w - 48,height:56,background:'#222222',borderRadius:12,padding:12,
      textAlign:'center',opacity:opacity,transition:{property:'opacity',durationMs:180,easing:'ease-out'}}});
    var current = {id:id}; toast = current;
    current.timer = lume.system.setTimeout(function () {
      opacity.set(0);
      current.fade = lume.system.setTimeout(function () { if (toast === current) clearToast(); },180);
    },duration);
  }};
  function closeTooltip(entry) {
    if (!entry || entry.closed) return;
    entry.closed = true;
    if (tooltip === entry) tooltip = null;
    if (entry.timer) { lume.system.clearTimeout(entry.timer); entry.timer = 0; }
    if (entry.fade) { lume.system.clearTimeout(entry.fade); entry.fade = 0; }
    if (lume.anim && typeof lume.anim.cancel === 'function') {
      lume.anim.cancel(entry.bubble, 'opacity');
      for (var ci = 0; ci < entry.arrows.length; ci++) {
        lume.anim.cancel(entry.arrows[ci], 'opacity');
      }
    }
    if (entry.mask) lume.removeChild(entry.mask);
    for (var ri = 0; ri < entry.arrows.length; ri++) {
      lume.removeChild(entry.arrows[ri]);
    }
    lume.removeChild(entry.bubble);
    if (entry.onClose) entry.onClose();
  }
  function Tooltip(p) {
    p = (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
    if (typeof p.text !== 'string' || !p.text.trim().length)
      throw new TypeError('lume: Tooltip text must be a non-empty string');
    if (!p.anchor || typeof p.anchor !== 'object' || Array.isArray(p.anchor) ||
        typeof p.anchor.x !== 'number' || !isFinite(p.anchor.x) ||
        typeof p.anchor.y !== 'number' || !isFinite(p.anchor.y))
      throw new TypeError('lume: Tooltip anchor must be {x, y} with finite numbers');
    var placement = p.placement === undefined ? 'auto' : p.placement;
    if (placement !== 'auto' && placement !== 'top' && placement !== 'bottom' &&
        placement !== 'left' && placement !== 'right')
      throw new TypeError('lume: Tooltip placement must be auto, top, bottom, left or right');
    if (p.showArrow !== undefined && typeof p.showArrow !== 'boolean')
      throw new TypeError('lume: Tooltip showArrow must be a boolean');
    var showArrow = p.showArrow !== false;
    var durationMs;
    if (p.durationMs === undefined) {
      durationMs = p.text.length <= 16 ? 1800 : 2600;
    } else {
      if (typeof p.durationMs !== 'number' || !isFinite(p.durationMs) ||
          Math.floor(p.durationMs) !== p.durationMs ||
          p.durationMs < 0 || p.durationMs > 10000)
        throw new RangeError('lume: Tooltip durationMs must be integer 0..10000');
      durationMs = p.durationMs;
    }
    var shapeProp = p.shape === undefined ? 'auto' : p.shape;
    if (shapeProp !== 'auto' && shapeProp !== 'square' && shapeProp !== 'round')
      throw new TypeError('lume: Tooltip shape must be auto, square or round');
    if (p.modal !== undefined && typeof p.modal !== 'boolean')
      throw new TypeError('lume: Tooltip modal must be a boolean');
    var isModal = p.modal === true;
    callback('Tooltip onClose', p.onClose);

    if (tooltip) closeTooltip(tooltip);

    var screen = typeof __lumeScreen === 'object' && __lumeScreen ? __lumeScreen : { w: 480, h: 480 };
    var sw = screen.w > 0 ? screen.w : 480;
    var sh = screen.h > 0 ? screen.h : 480;
    var resolvedShape = shapeProp;
    if (resolvedShape === 'auto') {
      if (screen.shape === 'round' || screen.shape === 'square') resolvedShape = screen.shape;
      else resolvedShape = (sw === 466 && sh === 466) ? 'round' : 'square';
    }
    var isRound = resolvedShape === 'round';
    var safeLeft, safeTop, safeRight, safeBottom;
    if (isRound) {
      var insets = safeInsets('round', Math.min(sw, sh));
      var rMargin = 8;
      safeLeft = insets.left + rMargin;
      safeTop = insets.top + rMargin;
      safeRight = sw - insets.right - rMargin;
      safeBottom = sh - insets.bottom - rMargin;
    } else {
      var sMargin = 16;
      safeLeft = sMargin;
      safeTop = sMargin;
      safeRight = sw - sMargin;
      safeBottom = sh - sMargin;
    }
    var safeW = Math.max(1, safeRight - safeLeft);
    var safeH = Math.max(1, safeBottom - safeTop);

    var pad = 12;
    var maxBubbleW = Math.min(safeW, 260);
    var rawW = p.text.length * 8 + pad * 2;
    var lines = 1;
    if (p.text.indexOf('\n') >= 0) {
      var parts = p.text.split('\n');
      var longest = 0;
      for (var li = 0; li < parts.length; li++) {
        if (parts[li].length > longest) longest = parts[li].length;
      }
      rawW = longest * 8 + pad * 2;
      lines = Math.min(2, parts.length);
    } else if (rawW > maxBubbleW) {
      lines = 2;
    }
    var bubbleW = Math.max(48, Math.min(maxBubbleW, rawW));
    var bubbleH = Math.min(safeH, Math.max(48, pad * 2 + lines * 18));

    var ax = Math.round(p.anchor.x);
    var ay = Math.round(p.anchor.y);
    var gap = showArrow ? 10 : 8;
    var room = {
      top: ay - safeTop,
      bottom: safeBottom - ay,
      right: safeRight - ax,
      left: ax - safeLeft
    };
    function fits(side) {
      if (side === 'top') return ay - gap - bubbleH >= safeTop && bubbleH <= safeH;
      if (side === 'bottom') return ay + gap + bubbleH <= safeBottom && bubbleH <= safeH;
      if (side === 'right') return ax + gap + bubbleW <= safeRight && bubbleW <= safeW;
      if (side === 'left') return ax - gap - bubbleW >= safeLeft && bubbleW <= safeW;
      return false;
    }
    var order = ['top', 'bottom', 'right', 'left'];
    var opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
    var candidates;
    if (placement === 'auto') {
      candidates = order.slice().sort(function (a, b) {
        if (room[b] !== room[a]) return room[b] - room[a];
        return order.indexOf(a) - order.indexOf(b);
      });
    } else {
      candidates = [placement, opposite[placement]];
      for (var oi = 0; oi < order.length; oi++) {
        if (candidates.indexOf(order[oi]) < 0) candidates.push(order[oi]);
      }
    }
    var resolvedSide = 'center';
    for (var si = 0; si < candidates.length; si++) {
      if (fits(candidates[si])) { resolvedSide = candidates[si]; break; }
    }

    var bx, by;
    if (resolvedSide === 'top') {
      bx = Math.round(ax - bubbleW / 2);
      by = ay - gap - bubbleH;
    } else if (resolvedSide === 'bottom') {
      bx = Math.round(ax - bubbleW / 2);
      by = ay + gap;
    } else if (resolvedSide === 'right') {
      bx = ax + gap;
      by = Math.round(ay - bubbleH / 2);
    } else if (resolvedSide === 'left') {
      bx = ax - gap - bubbleW;
      by = Math.round(ay - bubbleH / 2);
    } else {
      bx = Math.floor(safeLeft + (safeW - bubbleW) / 2);
      by = Math.floor(safeTop + (safeH - bubbleH) / 2);
    }
    var maxX = Math.max(safeLeft, safeRight - bubbleW);
    var maxY = Math.max(safeTop, safeBottom - bubbleH);
    if (bx < safeLeft) bx = safeLeft;
    if (bx > maxX) bx = maxX;
    if (by < safeTop) by = safeTop;
    if (by > maxY) by = maxY;

    var entry = { closed: false, onClose: p.onClose, mask: 0, arrows: [], bubble: 0, timer: 0, fade: 0 };
    if (isModal) {
      entry.mask = View({
        style: {
          x: 0, y: 0, width: sw, height: sh, background: '#000000',
          opacity: 0.35, borderRadius: 0, padding: 0, gap: 0, scroll: 'none',
        },
        onPress: function () {
          if (tooltip === entry) closeTooltip(entry);
        },
      });
    }
    if (showArrow && resolvedSide !== 'center') {
      var aMaxX = Math.max(safeLeft, safeRight - 8);
      var aMaxY = Math.max(safeTop, safeBottom - 8);
      function clampA(x, y) {
        return {
          x: Math.max(safeLeft, Math.min(aMaxX, Math.round(x))),
          y: Math.max(safeTop, Math.min(aMaxY, Math.round(y)))
        };
      }
      var pts;
      if (resolvedSide === 'top') {
        var nxT = Math.max(bx + 12, Math.min(bx + bubbleW - 20, ax - 4));
        pts = [clampA(nxT - 2, by + bubbleH - 5), clampA(nxT + 2, by + bubbleH - 2)];
      } else if (resolvedSide === 'bottom') {
        var nxB = Math.max(bx + 12, Math.min(bx + bubbleW - 20, ax - 4));
        pts = [clampA(nxB - 2, by - 3), clampA(nxB + 2, by - 6)];
      } else if (resolvedSide === 'left') {
        var nyL = Math.max(by + 12, Math.min(by + bubbleH - 20, ay - 4));
        pts = [clampA(bx + bubbleW - 5, nyL - 2), clampA(bx + bubbleW - 2, nyL + 2)];
      } else {
        var nyR = Math.max(by + 12, Math.min(by + bubbleH - 20, ay - 4));
        pts = [clampA(bx - 3, nyR - 2), clampA(bx - 6, nyR + 2)];
      }
      for (var ai = 0; ai < pts.length; ai++) {
        entry.arrows.push(View({
          style: {
            x: pts[ai].x, y: pts[ai].y, width: 8, height: 8,
            background: color('surface', '#132435'), borderRadius: 2,
            padding: 0, gap: 0, scroll: 'none',
          },
        }));
      }
    }
    var textNode = Text({
      text: p.text,
      style: {
        width: Math.max(1, bubbleW - pad * 2),
        fontSize: 14, color: color('text', '#F2F7FB'),
        longMode: 'wrap', scroll: 'none',
      },
    });
    entry.bubble = View({
      style: {
        x: bx, y: by, width: bubbleW, height: bubbleH,
        display: 'flex', flexDirection: 'column', alignItems: 'start', justifyContent: 'center',
        background: color('surface', '#132435'), borderRadius: 12,
        padding: pad, gap: 0, scroll: 'none',
      },
      onPress: function () {
        if (tooltip === entry) closeTooltip(entry);
      },
    }, [textNode]);
    tooltip = entry;

    if (durationMs > 0) {
      var fadeMs = 180;
      var hasAnim = !!(lume.anim && typeof lume.anim.to === 'function');
      var deadline = lume._nowMs() + durationMs;
      if (hasAnim && durationMs > fadeMs) {
        entry.timer = lume.system.setTimeout(function () {
          entry.timer = 0;
          if (entry.closed || tooltip !== entry) return;
          var rem = deadline - lume._nowMs();
          if (rem <= 0) { closeTooltip(entry); return; }
          if (lume.anim && typeof lume.anim.to === 'function') {
            var fadeDur = Math.max(1, Math.min(fadeMs, Math.ceil(rem)));
            lume.anim.to(entry.bubble, { attr: 'opacity', to: 0, durationMs: fadeDur, easing: 'ease-out' });
            for (var fi = 0; fi < entry.arrows.length; fi++) {
              lume.anim.to(entry.arrows[fi], { attr: 'opacity', to: 0, durationMs: fadeDur, easing: 'ease-out' });
            }
            entry.fade = lume.system.setTimeout(function () {
              entry.fade = 0;
              if (tooltip === entry) closeTooltip(entry);
            }, fadeDur);
          } else {
            closeTooltip(entry);
          }
        }, durationMs - fadeMs);
      } else if (hasAnim) {
        lume.anim.to(entry.bubble, { attr: 'opacity', to: 0, durationMs: durationMs, easing: 'ease-out' });
        for (var fi2 = 0; fi2 < entry.arrows.length; fi2++) {
          lume.anim.to(entry.arrows[fi2], { attr: 'opacity', to: 0, durationMs: durationMs, easing: 'ease-out' });
        }
        entry.fade = lume.system.setTimeout(function () {
          entry.fade = 0;
          if (tooltip === entry) closeTooltip(entry);
        }, durationMs);
      } else {
        entry.timer = lume.system.setTimeout(function () {
          entry.timer = 0;
          if (tooltip === entry) closeTooltip(entry);
        }, durationMs);
      }
    }

    return function () { closeTooltip(entry); };
  }
  lume.app.onPause(function () { dialogs.slice().forEach(closeDialog); clearToast(); if (actionSheet) closeActionSheet(actionSheet); if (tooltip) closeTooltip(tooltip); if (activeTextField) activeTextField.close(); if (activeDatePicker) activeDatePicker.close(); skeletons.slice().forEach(disposeSkeleton); avatars.slice().forEach(disposeAvatar); });
  function positive(name, value, fallback, max, errorType) {
    var n = value === undefined ? fallback : value;
    if (typeof n !== 'number' || !isFinite(n) || Math.floor(n) !== n || n < 1 || n > max)
      throw new (errorType || RangeError)('lume: ' + name + ' must be 1..' + max + ' pixels');
    return n;
  }
  function safeInsets(shape, size) {
    if (shape !== 'square' && shape !== 'round')
      throw new TypeError('lume: SafeArea shape must be square or round');
    size = positive('SafeArea size', size, undefined, 16384, TypeError);
    if (shape === 'square') return {top:0,right:0,bottom:0,left:0};
    var side = Math.floor(size / Math.SQRT2);
    var near = Math.floor((size - side) / 2);
    var far = size - side - near;
    return {top:near,right:far,bottom:far,left:near};
  }
  function SafeArea(p) {
    p = p || {};
    var shape = p.shape === undefined ? 'square' : p.shape;
    var size = p.size === undefined ? (typeof __lumeScreen === 'object' ? __lumeScreen.w : 480) : p.size;
    var insets = safeInsets(shape, size);
    var side = size - insets.left - insets.right;
    var children = p.children === undefined ? [] : p.children;
    if (!Array.isArray(children)) throw new TypeError('lume: SafeArea children must be an array');
    if (shape === 'round') {
      for (var i = 0; i < children.length; i++) {
        var style = declared[children[i]];
        if (!style) continue;
        var x = typeof style.x === 'number' ? style.x : 0;
        var y = typeof style.y === 'number' ? style.y : 0;
        var width = style.width, height = style.height;
        if ((typeof width === 'number' && (x < 0 || x + width > side)) ||
            (typeof height === 'number' && (y < 0 || y + height > side))) {
          if (typeof console !== 'undefined' && typeof console.warn === 'function')
            console.warn('lume: SafeArea child exceeds ' + side + 'x' + side + ' safe bounds');
          break;
        }
      }
    }
    return View({parent:p.parent,style:{x:insets.left,y:insets.top,width:side,height:side,
      padding:0,gap:0,scroll:'none'}},children);
  }
  function callback(name, value) {
    if (value !== undefined && typeof value !== 'function') throw new TypeError('lume: ' + name + ' must be a function');
  }
  function dispose(id) {
    var fn = cleanups[id];
    if (fn) { delete cleanups[id]; fn(); }
  }
  /* r325: phone-style swipe-to-action row, generalised from the r324
   * examples/list_swipe hand-written pattern into a reusable shell component.
   * Pure View/Text/gesture/anim -- no Canvas, no native change. The caller owns
   * the data: onAction only reports the press, the component never mutates a
   * list. One open row at a time is enforced through a module-level registry of
   * live rows; dispose() unregisters so a long list cannot leak.
   *
   * Gesture contract used (all landed before this slice):
   *   - prelude.js:1719  pan.dx/dy is displacement from DOWN, not per-frame.
   *   - prelude.js:1747-1764/1790-1810  longpress wins the press and suppresses
   *     pan/swipe/tap, so a stationary hold cannot start a slide.
   *   - prelude.js:1421 + lume_ui_bridge.c:1360-1378/1442-1448  a vertical pan
   *     stays with a scrollable ancestor; we only claim HORIZONTAL presses.
   *   - ATTR_TRANSLATE_X = 49, ATTR_OPACITY = 15 (0..255 in the bridge).
   * Touch feel, threshold comfort and CO5300 contrast are deferred to board
   * bring-up; the host harness proves logic only. */
  var swipeRows = [];
  function closeSwipeRows(except) {
    for (var i = swipeRows.length - 1; i >= 0; i--) {
      var row = swipeRows[i];
      if (row !== except) row.close();
    }
  }
  function posInt(name, value, fallback, max) {
    var n = value === undefined ? fallback : value;
    if (typeof n !== 'number' || !isFinite(n) || Math.floor(n) !== n || n < 1 || n > max)
      throw new RangeError('lume: SwipeRow ' + name + ' must be 1..' + max + ' pixels');
    return n;
  }
  function SwipeRow(p) {
    p = p || {};
    callback('SwipeRow onAction', p.onAction);
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480,h:480};
    var width = posInt('width', p.width, Math.max(40, screen.w - 88), 16384);
    var height = posInt('height', p.height, 56, 480);
    var actionWidth = posInt('actionWidth', p.actionWidth, Math.min(96, width - 1), width - 1);
    var label = p.actionLabel === undefined ? 'DELETE' : p.actionLabel;
    if (typeof label !== 'string' || !label.length)
      throw new TypeError('lume: SwipeRow actionLabel must be a non-empty string');
    var actionBg = p.actionBackground === undefined ? '#B4232F' : p.actionBackground;
    var rowBg = p.background === undefined ? color('surfaceAlt', '#1C3449') : p.background;
    var radius = Math.min(12, Math.floor(height / 4));

    var root = View({ parent: p.parent, style: {
      width: width, height: height, background: rowBg,
      borderRadius: radius, scroll: 'none' } }, []);
    var action = View({ parent: root, style: {
      position: 'absolute', x: width - actionWidth, y: 0,
      width: actionWidth, height: height, background: actionBg, borderRadius: radius,
      opacity: 0, display: 'flex', flexDirection: 'row',
      justifyContent: 'center', alignItems: 'center', scroll: 'none' } }, [
      Text({ text: label, style: { fontSize: 14, scroll: 'none' } })
    ]);
    /* content is where the caller puts the row's foreground; it is the node
     * that translates, so action stays put underneath. */
    var content = View({ parent: root, style: {
      position: 'absolute', x: 0, y: 0, width: width, height: height,
      display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 10,
      paddingLeft: 12, paddingRight: 12, borderRadius: radius, scroll: 'none' } },
      p.content === undefined ? [] : (Array.isArray(p.content) ? p.content : [p.content]));

    var armed = false, base = 0, offset = 0, opened = false, disposed = false, horiz = false;
    function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
    function setOffset(x) {
      offset = clamp(x, -actionWidth, 0);
      lume.setAttr(content, 49, offset);              /* ATTR_TRANSLATE_X */
      lume.setAttr(action, 15, Math.round(-offset / actionWidth * 255));  /* ATTR_OPACITY 0..255 */
    }
    function settle(to, durationMs) {
      lume.anim.to(content, { attr: 'translateX', to: to, durationMs: durationMs, easing: 'ease-out' });
      lume.anim.to(action, { attr: 'opacity', to: (to === 0 ? 0 : 1), durationMs: durationMs, easing: 'ease-out' });
      offset = to;
      opened = to !== 0;
    }
    function close() {
      if (disposed) return;
      settle(0, 180);
    }
    var offs = [];
    /* A press is armed as soon as pan exists at all: by then the finger has
     * moved past panMinPx, so it is a drag and not a stationary hold. The
     * horizontal/vertical decision is deferred to each pan frame (see the pan
     * handler) because the first pan frame can still be dominated by dy while
     * a later one turns horizontal. Vertical frames simply write nothing, which
     * leaves the press to a scrollable ancestor exactly like before. */
    offs.push(lume.gesture.on(content, 'panstart', function (e) {
      if (disposed) return;
      armed = true; base = offset;
      if (offset === 0 && Math.abs(e.dx || 0) <= Math.abs(e.dy || 0)) horiz = false;
      else horiz = true;
    }));
    offs.push(lume.gesture.on(content, 'pan', function (e) {
      if (disposed) return;
      /* Vertical frames before any horizontal claim are not ours: the List
       * keeps scrolling. Once offset !== 0 (a slide is in progress) we never
       * hand it back. */
      /* The claim is a ratio test on the frame that follows panstart: a
       * first frame dominated by dy leaves horiz=false, and a later frame that
       * turns horizontal claims the row (no |dx| >= 12 escape hatch -- a 40px
       * sideways drift under a 40px vertical drift must not be swallowed). */
      if (!horiz) {
        var hx = Math.abs(e.dx || 0), hy = Math.abs(e.dy || 0);
        if (offset !== 0 || (hx > 0 && hx * 2 >= hy)) horiz = true;
        if (!horiz) return;
      }
      if (offset === 0 && base === 0) base = 0;
      setOffset(base + (e.dx || 0));
    }));
    offs.push(lume.gesture.on(content, 'panend', function (e) {
      if (!armed) return;
      armed = false;
      if (!horiz) return;              /* a vertical press belongs to the list */
      horiz = false;
      if (-offset >= actionWidth * 0.5) {
        closeSwipeRows(api);
        settle(-actionWidth, 160);
        opened = true;
      } else {
        settle(0, 180);
        opened = false;
      }
    }));
    offs.push(lume.gesture.on(action, 'tap', function () {
      if (disposed || !opened) return;
      if (p.onAction) p.onAction();
      close();
    }));

    var api = {
      row: root, content: content, action: action,
      /** Current translateX in px (0 closed, -actionWidth fully open). */
      offset: function () { return offset; },
      isOpen: function () { return opened; },
      /** Animate back to closed without firing onAction. */
      close: close,
      /** Unbind gestures, unregister from the one-open group, drop nodes. */
      dispose: function () {
        if (disposed) return;
        disposed = true;
        for (var i = 0; i < offs.length; i++) { try { offs[i](); } catch (err) {} }
        var at = swipeRows.indexOf(api);
        if (at >= 0) swipeRows.splice(at, 1);
        delete cleanups[root];
        lume.removeChild(root);
      }
    };
    swipeRows.push(api);
    cleanups[root] = api.dispose;
    return api;
  }
  /* Close every live swipe row (call on scroll/page change). */
  SwipeRow.closeAll = function () { closeSwipeRows(null); };
  function StatusBar(p) {
    p = p || {};
    var height = positive('StatusBar height', p.height, 56, 480);
    /* r109/r219: derive geometry from the screen via SafeArea's safeInsets().
     * Square screens keep the legacy 24px margin (432x24 at 480px; 320x24 at
     * 368px). Round screens add an 8px inner margin inside the inscribed square
     * so top corners stay inside the [75,405] safe box and clear the circular
     * bezel (480px -> [78..401, 78..134] Rmax=229.1; 466px -> [76..389, 76..132]
     * Rmax=222.0), matching Launcher's bx+8 / side-16 inset. No firmware or
     * prelude change. */
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480,h:480};
    var shape = p.shape === undefined ? 'square' : p.shape;
    if (shape !== 'square' && shape !== 'round')
      throw new TypeError('lume: StatusBar shape must be square or round');
    var insets = safeInsets(shape, screen.w);
    var margin = shape === 'round' ? 8 : 24;
    var barWidth = Math.max(1, screen.w - insets.left - insets.right - 2 * margin);
    var clock = signal('');
    var timer;
    if (p.clock) {
      function tickClock() {
        var now = new Date();
        clock.set(('0' + now.getHours()).slice(-2) + ':' + ('0' + now.getMinutes()).slice(-2));
      }
      tickClock();
      timer = lume.system.setInterval(tickClock, 60000);
    }
    var left = p.left === undefined ? (p.clock ? clock : '') : p.left;
    var right = p.right === undefined ? '' : p.right;
    var id = View({ parent: p.parent, style: {
      display: 'flex', flexDirection: 'row', justifyContent: 'space-between',
      alignItems: 'center', width: barWidth, height: height, padding: 0,
      background: p.background || '#111111', scroll: 'none',
      x: p.x === undefined ? insets.left + margin : p.x,
      y: p.y === undefined ? insets.top + margin : p.y,
    } }, [Text({ text: left, style: {} }), Text({ text: right, style: {} })]);
    cleanups[id] = function () { if (timer !== undefined) lume.system.clearInterval(timer); };
    return id;
  }
  function EdgeNavigation(p) {
    p = p || {};
    callback('onBack', p.onBack); callback('onPageSwipe', p.onPageSwipe);
    var width = positive('edgeWidth', p.edgeWidth, 24, 120);
    var height = positive('EdgeNavigation height', p.height, 480, 480);
    var screenWidth = positive('EdgeNavigation width', p.width, 480, 480);
    if (width * 2 > screenWidth) throw new RangeError('lume: edgeWidth exceeds screen');
    var mask = View({ parent: p.parent, visible: false, style: {
      x: width, y: 0, width: screenWidth - 2 * width, height: height,
      background: '#000000', opacity: 0.35, scroll: 'none',
    } });
    var offs = [], strips = [];
    function edge(side) {
      var progress = signal(0);
      var strip = View({ parent: p.parent, style: {
        x: side === 'left' ? 0 : screenWidth - width, y: 0,
        width: width, height: height, scroll: 'none',
      } });
      if (p.indicator !== false) Canvas({ parent: strip, width: width, height: 64,
        style: { x: 0, y: Math.floor((height - 64) / 2), scroll: 'none' },
        onDraw: function (c) {
          var amount = progress();
          c.clear();
          if (amount > 0) c.fillRect(side === 'left' ? 0 : width - Math.max(3, amount), 8,
            Math.max(3, amount), 48);
        },
      });
      function reset() {
        lume.setAttr(mask, 5, 0);
        if (progress() > 0) {
          progress.set(0);
          lume.anim.to(strip, { attr: 'opacity', from: 0.65, to: 1, durationMs: 180, easing: 'ease-out' });
        }
      }
      offs.push(lume.gesture.on(strip, 'pan', function (e) {
        var dx = side === 'left' ? e.dx : -e.dx;
        if (dx > 0 && Math.abs(e.dx) > Math.abs(e.dy)) {
          lume.setAttr(mask, 5, 1);
          progress.set(Math.min(width, Math.max(3, Math.round(dx / 4))));
        }
      }));
      offs.push(lume.gesture.on(strip, 'panend', reset));
      offs.push(lume.gesture.on(strip, 'swipe', function (e) {
        if ((side === 'left' && e.dir === 'right') || (side === 'right' && e.dir === 'left')) {
          var handled = side === 'left' && p.onBack ? p.onBack() === true : false;
          if (!handled && p.onPageSwipe) p.onPageSwipe(e.dir);
        }
        reset();
      }));
      strips.push(strip);
    }
    edge('left'); edge('right');
    cleanups[strips[0]] = function () {
      offs.forEach(function (off) { off(); });
      lume.anim.cancel(strips[0], 'opacity'); lume.anim.cancel(strips[1], 'opacity');
      lume.removeChild(mask); lume.removeChild(strips[0]); lume.removeChild(strips[1]);
    };
    return strips[0];
  }
  /* r148: QWERTY soft keyboard. Pure JS shell component: letter/control keys
   * are Buttons driven by the existing press pipeline, rows are shell Views so
   * theme.spacing still feeds unstyled children. All labels are ASCII (r64);
   * prelude / native ATTR semantics are untouched, touch feel is deferred to
   * board bring-up. */
  var KEY_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  /* r153: per-key state tint. keyStates maps a LOWERCASE letter to one of the
   * three Wordle verdicts: 'hit' (right letter, right slot, green), 'present'
   * (right letter, wrong slot, yellow), 'miss' (letter absent, grey). Any other
   * key or value is ignored and the key keeps its default background; SPACE /
   * BKSP / ENTER are never tinted. */
  var KEY_STATE_TINTS = { hit: '#166B3E', present: '#8A6A12', miss: '#30343E' };
  function Keyboard(p) {
    p = p || {};
    callback('Keyboard onKey', p.onKey);
    callback('Keyboard onBackspace', p.onBackspace);
    callback('Keyboard onSubmit', p.onSubmit);
    var keyStates = p.keyStates;
    if (keyStates !== undefined && typeof keyStates !== 'function' &&
        (typeof keyStates !== 'object' || keyStates === null || Array.isArray(keyStates)))
      throw new TypeError('lume: Keyboard keyStates must be an object or a signal function');
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480,h:480};
    var width = positive('Keyboard width', p.width, screen.w, 16384);
    var columns = KEY_ROWS[0].length;                 /* 10 letters on the top row */
    var maxGap = Math.floor((width - columns * 40) / (columns - 1));
    if (maxGap < 0) throw new RangeError('lume: Keyboard width too narrow for 40px keys');
    /* theme.spacing is the default key gap, clamped so ten columns keep the
     * 40 px touch target; an explicit gap wins and can fail validation loudly. */
    var gap = p.gap === undefined ? Math.min(spacing === undefined ? 8 : spacing, maxGap) : p.gap;
    if (typeof gap !== 'number' || !isFinite(gap) || Math.floor(gap) !== gap || gap < 0 || gap > 32)
      throw new RangeError('lume: Keyboard gap must be 0..32 pixels');
    var fitted = Math.floor((width - (columns - 1) * gap) / columns);
    var keySize = p.keySize === undefined ? fitted : p.keySize;
    if (typeof keySize !== 'number' || !isFinite(keySize) || Math.floor(keySize) !== keySize ||
        keySize < 40 || keySize > 128)
      throw new RangeError('lume: Keyboard keySize must be 40..128 pixels');
    /* r203/r217: BKSP / ENTER carry 4-5 character labels, scaled by opt-in
     * controlKeyRatio (1..3, default 1). r217 raises the keyHeight floor and
     * default from 40 to 48 px (Math.max(48, keySize)) to meet the 48 px
     * vertical touch target while keeping keySize >= 40 for 10-col QWERTY
     * inside a 480 px round display (10*48=480 exceeds R<=240 at any height). */
    var controlRatio = p.controlKeyRatio === undefined ? 1 : p.controlKeyRatio;
    if (typeof controlRatio !== 'number' || !isFinite(controlRatio) || controlRatio < 1 || controlRatio > 3)
      throw new RangeError('lume: Keyboard controlKeyRatio must be 1..3');
    var keyHeight = p.keyHeight === undefined ? Math.max(48, keySize) : p.keyHeight;
    if (typeof keyHeight !== 'number' || !isFinite(keyHeight) || Math.floor(keyHeight) !== keyHeight ||
        keyHeight < 48 || keyHeight > 128)
      throw new RangeError('lume: Keyboard keyHeight must be 48..128 pixels');
    var pad = 4;
    var height = 4 * keyHeight + 3 * gap + 2 * pad;
    var style = { x: p.x === undefined ? Math.floor((screen.w - width) / 2) : p.x,
      y: p.y === undefined ? Math.max(0, screen.h - height - 24) : p.y,
      width: width, height: height, display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', gap: gap, padding: pad,
      background: color('surfaceAlt', '#1C3449'), borderRadius: 12, scroll: 'none' };
    Object.keys(p.style || {}).forEach(function (key) { style[key] = p.style[key]; });
    var nodes = [], root = View({ parent: p.parent, style: style }, []);
    function row(children) {
      var id = View({ parent: root, style: { display: 'flex', flexDirection: 'row',
        alignItems: 'center', justifyContent: 'center', gap: gap, padding: 0,
        scroll: 'none' } }, []);
      nodes.push(id);
      children.forEach(function (child) { child(id); });
      return id;
    }
    /* SPACE already spans three keys (r217 tapered bottom row for 48 px key
     * height on a round screen); only BKSP / ENTER scale by controlRatio. */
    function controlWidth(label, keyWidth) {
      return (label === 'BKSP' || label === 'ENTER') ? Math.round(keyWidth * controlRatio) : keyWidth;
    }
    function key(label, keyWidth, onPress, background) {
      return function (parent) {
        nodes.push(Button({ parent: parent, title: label,
          style: { width: controlWidth(label, keyWidth), height: keyHeight, borderRadius: 8,
            background: background || color('surface', '#132435') },
          onPress: onPress }));
      };
    }
    /* r153: absent keyStates returns the exact r148 colour helper, so the node
     * and effect graph is unchanged. When present, each letter key binds its
     * own background getter: the prelude wraps a function background in an
     * owned effect, so a published state change rewrites only this key's
     * ATTR_BG_COLOR in place -- no node rebuild, no canvas, control keys stay
     * on their fixed backgrounds. */
    function letterBackground(ch) {
      var fallback = color('surface', '#132435');
      if (keyStates === undefined) return fallback;
      return function () {
        var states = typeof keyStates === 'function' ? keyStates() : keyStates;
        var tint = states && KEY_STATE_TINTS[states[ch]];
        return tint || fallback();
      };
    }
    KEY_ROWS.forEach(function (chars) {
      row(chars.split('').map(function (ch) {
        return key(ch.toUpperCase(), keySize, function () { if (p.onKey) p.onKey(ch); },
          letterBackground(ch));
      }));
    });
    var spaceWidth = 3 * keySize + 2 * gap;
    row([
      key('SPACE', spaceWidth, function () { if (p.onKey) p.onKey(' '); }),
      key('BKSP', keySize, function () { if (p.onBackspace) p.onBackspace(); }, color('danger', '#FF6B79')),
      key('ENTER', keySize, function () { if (p.onSubmit) p.onSubmit(); }, color('accent', '#40D8B0')),
    ]);
    cleanups[root] = function () { nodes.forEach(function (id) { lume.removeChild(id); }); };
    return root;
  }
  /* r151: controlled form primitives. All three keep state in the app's
   * signals (the component never stores it), use theme tokens for colour, and
   * register every node + gesture unsubscriber through the shell dispose chain.
   * Touch feel / on-device hit calibration is deferred to board bring-up. */
  function boolValue(name, value, fallback) {
    var v = value === undefined ? fallback : value;
    if (typeof v !== 'function' && typeof v !== 'boolean')
      throw new TypeError('lume: ' + name + ' must be a boolean or a signal function');
    return v;
  }
  function readBool(v) { return typeof v === 'function' ? !!v() : v; }
  function Switch(p) {
    p = p || {};
    callback('Switch onChange', p.onChange);
    var height = p.height === undefined ? 48 : p.height;
    if (!isFinite(height) || Math.floor(height) !== height || height < 40 || height > 128)
      throw new RangeError('lume: Switch height must be 40..128 pixels');
    var trackWidth = p.trackWidth === undefined ? 72 : p.trackWidth;
    if (!isFinite(trackWidth) || Math.floor(trackWidth) !== trackWidth || trackWidth < 48 || trackWidth > 480)
      throw new RangeError('lume: Switch trackWidth must be 48..480 pixels');
    var value = boolValue('Switch value', p.value, false);
    var onColor = color('accent', '#40D8B0'), offColor = color('surfaceAlt', '#1C3449');
    var knobColor = color('text', '#F2F7FB');
    function isOn() { return readBool(value); }
    function toggle() { if (p.onChange) p.onChange(!isOn()); }
    var trackHeight = height - 8, knobSize = height - 8, inset = 4;
    var travel = trackWidth - knobSize - 2 * inset;
    var labelWidth = p.label === undefined ? 0 : 200;
    var root = View({ parent: p.parent, style: {
      x: p.x === undefined ? 24 : p.x, y: p.y === undefined ? 24 : p.y,
      width: trackWidth + labelWidth, height: height, scroll: 'none' }, onPress: toggle }, []);
    var nodes = [root];
    nodes.push(View({ parent: root, style: { position: 'absolute', x: 0, y: inset,
      width: trackWidth, height: trackHeight, borderRadius: Math.floor(trackHeight / 2),
      background: function () { return isOn() ? onColor() : offColor(); }, scroll: 'none' } }));
    nodes.push(View({ parent: root, style: { position: 'absolute', y: inset,
      width: knobSize, height: knobSize, borderRadius: Math.floor(knobSize / 2),
      x: function () { return isOn() ? inset + travel : inset; },
      background: knobColor, scroll: 'none' } }));
    if (p.label !== undefined) nodes.push(Text({ parent: root,
      text: typeof p.label === 'function' ? p.label : String(p.label),
      style: { position: 'absolute', x: trackWidth + 12, y: 0,
        width: Math.max(1, labelWidth - 12), height: height, fontSize: 16,
        color: color('text', '#F2F7FB'), scroll: 'none' } }));
    cleanups[root] = function () { nodes.forEach(function (id) { lume.removeChild(id); }); };
    return root;
  }
  /* r256: controlled N-way segmented control. The selected index stays in the
   * app's signal (or as a plain number); the component holds no state copy,
   * exactly like the r151 form primitives. Pure View/Text composition: no
   * Canvas, no pixel budget, and every node joins the shell dispose chain.
   * Labels are printable ASCII (r64). Selected/unselected fills are bound
   * style functions, so a signal publish rewrites only ATTR_BG_COLOR on each
   * segment -- no node rebuild. On-device contrast/touch feel is deferred to
   * board bring-up. */
  function segmentedOptions(options) {
    if (!Array.isArray(options)) throw new TypeError('lume: SegmentedControl options must be an array');
    if (options.length < 2 || options.length > 6)
      throw new RangeError('lume: SegmentedControl requires 2..6 options');
    return options.map(function (entry) {
      var plain = typeof entry === 'string';
      var label = plain ? entry : (entry && !Array.isArray(entry) ? entry.label : undefined);
      if (typeof label !== 'string' || !/^[\x20-\x7E]*$/.test(label))
        throw new TypeError('lume: SegmentedControl labels must be printable ASCII strings');
      return { label: label, value: plain ? undefined : entry.value };
    });
  }
  function indexValue(name, value, fallback) {
    var v = value === undefined ? fallback : value;
    if (typeof v !== 'function' && (typeof v !== 'number' || !isFinite(v) || Math.floor(v) !== v))
      throw new TypeError('lume: ' + name + ' must be an integer index or a signal function');
    return v;
  }
  function readIndex(v, count) {
    var i = typeof v === 'function' ? v() : v;
    if (!isFinite(i) || Math.floor(i) !== i) return 0;
    return Math.max(0, Math.min(count - 1, i));
  }
  function SegmentedControl(p) {
    p = p || {};
    callback('SegmentedControl onChange', p.onChange);
    var options = segmentedOptions(p.options);
    var count = options.length;
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480,h:480};
    var width = positive('SegmentedControl width', p.width, Math.max(40, screen.w - 48), 16384);
    var height = p.height === undefined ? 48 : p.height;
    if (!isFinite(height) || Math.floor(height) !== height || height < 40 || height > 128)
      throw new RangeError('lume: SegmentedControl height must be 40..128 pixels');
    var value = indexValue('SegmentedControl value', p.value, 0);
    var gap = 2, radius = Math.min(12, Math.floor(height / 2));
    /* The ink getters mirror Switch's theme-token colouring. r257 added
     * LUME_ATTR_TEXT_COLOR, so the bound `color` below now posts a real
     * 0xRRGGBB foreground to the label; see docs/r257-report.md. */
    var accent = color('accent', '#40D8B0'), off = color('surfaceAlt', '#1C3449');
    var darkInk = color('bg', '#07111D'), ink = color('text', '#F2F7FB');
    function selected(i) { return readIndex(value, count) === i; }
    var style = { x: p.x === undefined ? Math.floor((screen.w - width) / 2) : p.x,
      y: p.y === undefined ? 24 : p.y, width: width, height: height,
      display: 'flex', flexDirection: 'row', gap: gap, padding: 0,
      borderRadius: radius, background: color('surface', '#132435'), scroll: 'none' };
    Object.keys(p.style || {}).forEach(function (key) { style[key] = p.style[key]; });
    var root = View({ parent: p.parent, style: style }, []);
    var nodes = [root];
    var segmentWidth = Math.floor((width - gap * (count - 1)) / count);
    function addSegment(i) {
      /* Give the last segment the rounding remainder so gaps + segments add
       * up to exactly `width` (deterministic ATTR_WIDTH on the host too). */
      var w = segmentWidth + (i === count - 1 ? width - gap * (count - 1) - segmentWidth * count : 0);
      var segment = View({ parent: root, style: {
        width: w, height: height, borderRadius: radius, padding: 0, gap: 0,
        display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
        background: function () { return selected(i) ? accent() : off(); }, scroll: 'none' },
        onPress: function () { if (p.onChange) p.onChange(i); } });
      nodes.push(segment);
      nodes.push(Text({ parent: segment, text: options[i].label,
        style: { fontSize: 14, scroll: 'none',
          color: function () { return selected(i) ? darkInk() : ink(); } } }));
    }
    for (var i = 0; i < count; i++) addSegment(i);
    cleanups[root] = function () { nodes.forEach(function (id) { lume.removeChild(id); }); };
    return root;
  }
  /* r260: controlled numeric stepper ("- value +"). Pure View/Text, three
   * equal segments in one row -- no Canvas, no state copy, exactly like the
   * r151/r256 controlled family. The value may be a plain number or a signal
   * getter (clamped to [min,max]); pressing a bound button only reports the
   * clamped +/- step through onChange. All fills/inks are theme-token getters
   * and the value Text is a bound getter, so a publish rewrites ATTRs only --
   * no node rebuild. CO5300 contrast, repeat-tap and mis-touch behaviour are
   * deferred to board bring-up. Labels stay printable ASCII (r64). */
  function stepDecimals(n) {
    /* Mirror Slider.quantize's drift kill, then count the step's decimals so
     * a fractional step keeps its precision in the displayed value. */
    var s = String(Math.round(n * 1e6) / 1e6);
    if (s.indexOf('e') >= 0) return 0;
    var dot = s.indexOf('.');
    return dot < 0 ? 0 : s.length - dot - 1;
  }
  function Stepper(p) {
    p = p || {};
    callback('Stepper onChange', p.onChange);
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480,h:480};
    var width = positive('Stepper width', p.width, Math.max(40, screen.w - 48), 16384);
    var height = p.height === undefined ? 48 : p.height;
    if (!isFinite(height) || Math.floor(height) !== height || height < 40 || height > 128)
      throw new RangeError('lume: Stepper height must be 40..128 pixels');
    var min = p.min === undefined ? 0 : p.min, max = p.max === undefined ? 100 : p.max;
    if (!isFinite(min) || !isFinite(max) || max <= min)
      throw new RangeError('lume: Stepper requires finite min < max');
    var step = p.step === undefined ? 1 : p.step;
    if (!isFinite(step) || step <= 0 || (max - min) / step > 4096)
      throw new RangeError('lume: Stepper step must be positive and yield <=4096 steps');
    var value = p.value === undefined ? min : p.value;
    if (typeof value !== 'function' && (typeof value !== 'number' || !isFinite(value)))
      throw new TypeError('lume: Stepper value must be a number or a signal function');
    var digits = stepDecimals(step);
    function current() {
      var v = typeof value === 'function' ? value() : value;
      if (!isFinite(v)) v = min;
      return Math.max(min, Math.min(max, v));
    }
    function format(v) {
      var q = Math.round(v * 1e6) / 1e6;         /* kill float drift */
      return digits ? q.toFixed(digits) : String(q);
    }
    function bump(direction) {
      var next = current() + direction * step;
      next = Math.round(next * 1e6) / 1e6;
      next = Math.max(min, Math.min(max, next));
      if (p.onChange) p.onChange(next);
    }
    var accent = color('accent', '#40D8B0'), off = color('surfaceAlt', '#1C3449');
    var darkInk = color('bg', '#07111D'), ink = color('text', '#F2F7FB');
    var gap = 2, radius = Math.min(12, Math.floor(height / 2));
    var style = { x: p.x === undefined ? Math.floor((screen.w - width) / 2) : p.x,
      y: p.y === undefined ? 24 : p.y, width: width, height: height,
      display: 'flex', flexDirection: 'row', gap: gap, padding: 0,
      borderRadius: radius, background: color('surface', '#132435'), scroll: 'none' };
    Object.keys(p.style || {}).forEach(function (key) { style[key] = p.style[key]; });
    var root = View({ parent: p.parent, style: style }, []);
    var nodes = [root];
    /* The last segment absorbs the rounding remainder so widths + gaps add
     * up to exactly `width` (deterministic ATTR_WIDTH on the host too). */
    var segmentWidth = Math.floor((width - gap * 2) / 3);
    function addSegment(i, w, label, background, foreground, onPress) {
      var segment = View({ parent: root, style: {
        width: w, height: height, borderRadius: radius, padding: 0, gap: 0,
        display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
        background: background, scroll: 'none' }, onPress: onPress });
      nodes.push(segment);
      nodes.push(Text({ parent: segment, text: label,
        style: { fontSize: i === 1 ? 16 : 20, scroll: 'none', color: foreground } }));
    }
    function valueText() { return format(current()); }
    addSegment(0, segmentWidth, '-', accent, darkInk, function () { bump(-1); });
    addSegment(1, segmentWidth, valueText, off, ink, function () {});
    addSegment(2, width - gap * 2 - segmentWidth * 2, '+', accent, darkInk, function () { bump(1); });
    cleanups[root] = function () { nodes.forEach(function (id) { lume.removeChild(id); }); };
    return root;
  }
  /* r261: controlled checkbox. A square check View plus an optional ASCII
   * label, following the r151/r256/r260 controlled family: the checked state
   * lives in the app's signal (or as a plain boolean), the component holds no
   * state copy, and a press only reports the suggested next value through
   * onChange. Pure View/Text -- no Canvas, no pixel budget. The check glyph
   * is the printable ASCII 'x' (r64: non-ASCII glyphs are tofu in the
   * firmware font), drawn through a bound text getter that stays empty while
   * unchecked, so a publish only posts ATTR_TEXT / ATTR_TEXT_COLOR /
   * ATTR_BG_COLOR -- no node rebuild. The whole row (box + label) is the
   * touch target, like Switch. On-device contrast, hit-target feel and label
   * wrapping are deferred to board bring-up. */
  function Checkbox(p) {
    p = p || {};
    callback('Checkbox onChange', p.onChange);
    var boxSize = p.boxSize === undefined ? 40 : p.boxSize;
    if (!isFinite(boxSize) || Math.floor(boxSize) !== boxSize || boxSize < 24 || boxSize > 128)
      throw new RangeError('lume: Checkbox boxSize must be 24..128 pixels');
    /* The touch target is the whole row; like Switch it never dips below the
     * 48px design-token minimum, even when the drawn box is smaller. The box
     * is vertically centered inside the taller row. */
    var height = p.height === undefined ? Math.max(48, boxSize) : p.height;
    if (!isFinite(height) || Math.floor(height) !== height || height < 48 || height > 128)
      throw new RangeError('lume: Checkbox height must be 48..128 pixels');
    var value = boolValue('Checkbox value', p.value, false);
    var label = p.label;
    if (label !== undefined && typeof label !== 'function' &&
        (typeof label !== 'string' || !/^[\x20-\x7E]*$/.test(label)))
      throw new TypeError('lume: Checkbox label must be a printable ASCII string or a signal function');
    function checked() { return readBool(value); }
    function toggle() { if (p.onChange) p.onChange(!checked()); }
    var accent = color('accent', '#40D8B0'), off = color('surfaceAlt', '#1C3449');
    var darkInk = color('bg', '#07111D'), ink = color('text', '#F2F7FB');
    var labelWidth = label === undefined ? 0 : 200;
    var radius = Math.min(8, Math.floor(boxSize / 4));
    var insetY = Math.floor((height - boxSize) / 2);
    var root = View({ parent: p.parent, style: {
      x: p.x === undefined ? 24 : p.x, y: p.y === undefined ? 24 : p.y,
      width: boxSize + labelWidth, height: height, scroll: 'none' }, onPress: toggle }, []);
    var nodes = [root];
    var box = View({ parent: root, style: {
      position: 'absolute', x: 0, y: insetY, width: boxSize, height: boxSize,
      borderRadius: radius, padding: 0, gap: 0, display: 'flex',
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      background: function () { return checked() ? accent() : off(); }, scroll: 'none' } }, []);
    nodes.push(box);
    nodes.push(Text({ parent: box, text: function () { return checked() ? 'x' : ''; },
      style: { fontSize: 20, scroll: 'none',
        color: function () { return checked() ? darkInk() : ink(); } } }));
    if (label !== undefined) nodes.push(Text({ parent: root,
      text: typeof label === 'function' ? label : String(label),
      style: { position: 'absolute', x: boxSize + 12, y: 0,
        width: Math.max(1, labelWidth - 12), height: height, fontSize: 16,
        color: ink, scroll: 'none' } }));
    cleanups[root] = function () { nodes.forEach(function (id) { lume.removeChild(id); }); };
    return root;
  }
  /* r338: controlled single-line text field. The text lives in the app's signal
   * (or as a plain string); the component never stores a copy. The ONLY source
   * of characters is shell.Keyboard, reused verbatim as a modal overlay: a
   * top-level mask plus the Keyboard root, mirroring the r337 ActionSheet
   * overlay model. Display text and ink are bound getters, so a signal publish
   * rewrites ATTR_TEXT / ATTR_TEXT_COLOR in place -- no node rebuild. The
   * cursor, clear glyph and every default label are printable ASCII (r64).
   * Touch feel and CO5300 contrast stay deferred to board bring-up. */
  var activeTextField = null;
  function textValue(name, value) {
    if (value === undefined) return '';
    if (typeof value !== 'function' && typeof value !== 'string')
      throw new TypeError('lume: ' + name + ' must be a string or a signal function');
    return value;
  }
  function TextField(p) {
    p = p || {};
    callback('TextField onChange', p.onChange);
    callback('TextField onSubmit', p.onSubmit);
    var value = textValue('TextField value', p.value);
    /* No value prop means there is nothing to write back, so the field is a
     * non-controlled read-only display: keyboard never opens and no callback
     * fires. Explicit readOnly:true has the same effect with a real value. */
    var locked = p.readOnly === true || p.value === undefined;
    var placeholder = p.placeholder === undefined ? 'Enter text' : p.placeholder;
    if (typeof placeholder !== 'string' || !/^[\x20-\x7E]*$/.test(placeholder))
      throw new TypeError('lume: TextField placeholder must be a printable ASCII string');
    var maxLength = p.maxLength === undefined ? 64 : p.maxLength;
    if (!Number.isInteger(maxLength) || maxLength < 1 || maxLength > 256)
      throw new RangeError('lume: TextField maxLength must be 1..256');
    ['clearable', 'readOnly', 'autoFocus'].forEach(function (key) {
      if (p[key] !== undefined && typeof p[key] !== 'boolean')
        throw new TypeError('lume: TextField ' + key + ' must be a boolean');
    });
    var screen = typeof __lumeScreen === 'object' && __lumeScreen ? __lumeScreen : { w: 480, h: 480 };
    var width = positive('TextField width', p.width, Math.max(40, screen.w - 48), 16384);
    var height = p.height === undefined ? 56 : p.height;
    if (!Number.isInteger(height) || height < 40 || height > 128)
      throw new RangeError('lume: TextField height must be 40..128 pixels');
    var clearable = (p.clearable === undefined ? true : p.clearable) && !locked;
    var clearSize = Math.min(48, height);
    var textInk = color('text', '#F2F7FB'), dimInk = color('textDim', '#9EB3C6');
    function current() {
      var v = typeof value === 'function' ? value() : value;
      return typeof v === 'string' ? v : '';
    }
    function emit(next) { if (!locked && p.onChange) p.onChange(next); }
    function append(ch) {
      var now = current();
      if (now.length >= maxLength) return;   /* overlong input: silent ignore */
      emit(now + ch);
    }
    function backspace() {
      var now = current();
      if (now.length) emit(now.slice(0, -1));
    }
    /* Left truncation keeps the tail, which is the part being edited. The
     * marker costs 3 glyphs; cap is floored at 8 so at least 5 stay visible. */
    function displayText() {
      var raw = current();
      var shown = raw || placeholder;
      var cap = Math.max(8, Math.floor((width - 24) / 10) - 1);
      if (shown.length > cap) shown = '...' + shown.slice(-(cap - 3));
      return shown + '|';
    }
    var field = { closed: false, mask: 0, keyboard: 0 };
    field.close = function () {
      if (activeTextField !== field || field.closed) return;
      field.closed = true;
      activeTextField = null;
      lume.removeChild(field.mask);
      lume.removeChild(field.keyboard);
      /* Keyboard only registers its rows/keys in the cleanup chain, so remove
       * its root here as well -- otherwise the overlay leaks a bare View. */
      dispose(field.keyboard);
    };
    function openKeyboard() {
      if (locked || activeTextField === field) return;
      if (activeTextField) activeTextField.close();
      field.closed = false;
      field.mask = View({ style: { x: 0, y: 0, width: screen.w, height: screen.h,
        background: '#000000', opacity: 0.65, borderRadius: 0, padding: 0,
        gap: 0, scroll: 'none' }, onPress: field.close });
      field.keyboard = Keyboard({
        onKey: append,
        onBackspace: backspace,
        onSubmit: function () { if (p.onSubmit) p.onSubmit(current()); },
      });
      activeTextField = field;
    }
    var rootStyle = {
      x: p.x === undefined ? Math.floor((screen.w - width) / 2) : p.x,
      y: p.y === undefined ? 24 : p.y, width: width, height: height,
      display: 'flex', flexDirection: 'row', alignItems: 'center',
      background: color('surface', '#132435'), borderRadius: 8,
      padding: 0, gap: 0, scroll: 'none' };
    Object.keys(p.style || {}).forEach(function (key) { rootStyle[key] = p.style[key]; });
    var root = View({ parent: p.parent, style: rootStyle, onPress: openKeyboard }, []);
    var nodes = [root];
    nodes.push(Text({ parent: root, text: displayText,
      style: { position: 'absolute', x: 12, y: 0, width: width - (clearable ? 80 : 24),
        height: height, fontSize: 18, color: function () {
          return current() ? textInk() : dimInk();
        }, scroll: 'none' } }));
    if (clearable) nodes.push(IconButton({ parent: root, title: 'X', size: clearSize,
      style: { position: 'absolute', x: width - clearSize - 8,
        y: Math.floor((height - clearSize) / 2), borderRadius: Math.floor(clearSize / 2) },
      onPress: function () { emit(''); } }));
    cleanups[root] = function () {
      nodes.forEach(function (id) { lume.removeChild(id); });
      field.close();
    };
    if (p.autoFocus === true) openKeyboard();
    return root;
  }
  /* r339: three-column wheel date/time picker. Columns are native View/Text/
   * Button nodes driven by the shared lume.gesture pan primitives (the same
   * panstart/pan/panend contract Slider and SwipeRow use) -- no Canvas, no new
   * bridge ATTR/OP, no prelude edit. One inner View per column holds every
   * option row; a single ATTR_Y write slides the whole strip so a drag reads
   * as a wheel, while bound Text colours highlight the centre row and fade
   * its neighbours. Invalid calendar days and out-of-range values are hidden
   * AND ignored by press, so the wheel cannot land on an illegal value. The
   * overlay follows the r337 ActionSheet lifecycle; `root` is a stable hidden
   * anchor owned by the shell dispose chain. All glyphs are ASCII (r64). */
  function pad2Date(n) { return ('0' + n).slice(-2); }
  function pad4Date(n) { return ('0000' + n).slice(-4); }
  function isLeapYear(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function daysInMonth(y, m) {
    if (m === 2) return isLeapYear(y) ? 29 : 28;
    return (m === 4 || m === 6 || m === 9 || m === 11) ? 30 : 31;
  }
  function parseDateValue(s) {
    var m = typeof s === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
    return { y: y, m: mo, d: d };
  }
  function dateOrdinal(v) { return v.y * 10000 + v.m * 100 + v.d; }
  function parseTimeValue(s) {
    var m = typeof s === 'string' ? /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s) : null;
    if (!m) return null;
    var h = +m[1], mi = +m[2], sec = m[3] === undefined ? 0 : +m[3];
    if (h > 23 || mi > 59 || sec > 59) return null;
    return { h: h, mi: mi, s: sec };
  }
  function timeOrdinal(v) { return (v.h * 60 + v.mi) * 60 + v.s; }
  function rangeValues(from, to) {
    var out = [];
    for (var i = from; i <= to; i++) out.push(i);
    return out;
  }
  function DatePicker(p) {
    p = p || {};
    callback('DatePicker onChange', p.onChange);
    callback('DatePicker onClose', p.onClose);
    var mode = p.mode === undefined ? 'date' : p.mode;
    if (mode !== 'date' && mode !== 'time')
      throw new TypeError('lume: DatePicker mode must be date or time');
    var isDate = mode === 'date';
    var parseValue = isDate ? parseDateValue : parseTimeValue;
    var ordinal = isDate ? dateOrdinal : timeOrdinal;
    var minText = p.min === undefined ? (isDate ? '1970-01-01' : '00:00') : p.min;
    var maxText = p.max === undefined ? (isDate ? '2100-12-31' : '23:59') : p.max;
    var min = parseValue(minText), max = parseValue(maxText);
    if (!min) throw new TypeError('lume: DatePicker min must be ' + (isDate ? 'YYYY-MM-DD' : 'HH:MM'));
    if (!max) throw new TypeError('lume: DatePicker max must be ' + (isDate ? 'YYYY-MM-DD' : 'HH:MM'));
    /* A minute-precision max ('23:59') must still allow second 59; the
     * serialised value stays HH:MM, so only the internal bound is widened. */
    if (!isDate && max && /^\d{2}:\d{2}$/.test(maxText)) max.s = 59;
    if (ordinal(min) > ordinal(max)) throw new RangeError('lume: DatePicker min must not exceed max');
    var value = p.value === undefined ? minText : p.value;
    if (typeof value !== 'string' && typeof value !== 'function')
      throw new TypeError('lume: DatePicker value must be a string or a signal function');
    var title = p.title === undefined ? '' : p.title;
    if (typeof title !== 'string' || !/^[\x20-\x7E]*$/.test(title))
      throw new TypeError('lume: DatePicker title must be printable ASCII');

    var screen = typeof __lumeScreen === 'object' && __lumeScreen ? __lumeScreen : { w: 480, h: 480 };
    var sw = screen.w > 0 ? screen.w : 480, sh = screen.h > 0 ? screen.h : 480;
    var shape = p.shape === undefined ? 'auto' : p.shape;
    if (shape !== 'auto' && shape !== 'square' && shape !== 'round')
      throw new TypeError('lume: DatePicker shape must be auto, square or round');
    if (shape === 'auto') {
      if (screen.shape === 'round' || screen.shape === 'square') shape = screen.shape;
      else shape = (sw === 466 && sh === 466) ? 'round' : 'square';
    }
    var safeLeft, safeTop, safeRight, safeBottom;
    if (shape === 'round') {
      var insets = safeInsets('round', Math.min(sw, sh)), edge = 8;
      safeLeft = insets.left + edge; safeTop = insets.top + edge;
      safeRight = sw - insets.right - edge; safeBottom = sh - insets.bottom - edge;
    } else {
      safeLeft = 16; safeTop = 16; safeRight = sw - 16; safeBottom = sh - 16;
    }
    var safeW = Math.max(1, safeRight - safeLeft), safeH = Math.max(1, safeBottom - safeTop);
    var pad = 12, gap = 8, colHeaderH = 28, footerH = 48;
    var hasTitle = title !== '';
    var fixedH = pad * 2 + gap * 2 + colHeaderH + footerH + (hasTitle ? 24 + gap : 0);
    var rowH = Math.max(16, Math.min(40, Math.floor((safeH - fixedH) / 5)));
    var wheelH = rowH * 5, centerY = 2 * rowH;
    var panelW = Math.max(1, Math.min(safeW, 420));
    var panelH = fixedH + wheelH;
    var cardX = Math.floor((sw - panelW) / 2), cardY = Math.floor((sh - panelH) / 2);
    if (cardX < safeLeft) cardX = safeLeft;
    if (cardX > safeRight - panelW) cardX = safeRight - panelW;
    if (cardY < safeTop) cardY = safeTop;
    if (cardY > safeBottom - panelH) cardY = safeBottom - panelH;
    var colW = Math.max(1, Math.floor((panelW - 2 * pad - 2 * gap) / 3));
    var themeRadius = lume.theme.get().radius;
    var radius = typeof themeRadius === 'number' ? themeRadius : 12;

    var columns = [], parts = [0, 0, 0], entry = null, drag = null;
    function clone(v) { return { y: v.y, m: v.m, d: v.d, h: v.h, mi: v.mi, s: v.s }; }
    function buildColumns(v) {
      /* Clamp BEFORE mapping to column indices: an out-of-range initial value
       * must never index before the first (or past the last) option. */
      if (ordinal(v) < ordinal(min)) v = clone(min);
      else if (ordinal(v) > ordinal(max)) v = clone(max);
      if (isDate) {
        columns = [
          { label: 'YEAR', values: rangeValues(min.y, max.y) },
          { label: 'MONTH', values: rangeValues(1, 12) },
          { label: 'DAY', values: rangeValues(1, 31) },
        ];
        parts = [v.y - min.y, v.m - 1, v.d - 1];
      } else {
        columns = [
          { label: 'HOUR', values: rangeValues(0, 23) },
          { label: 'MIN', values: rangeValues(0, 59) },
          { label: 'SEC', values: rangeValues(0, 59) },
        ];
        parts = [v.h, v.mi, v.s];
      }
    }
    function visible(ci, i) {
      if (isDate) {
        var y = columns[0].values[parts[0]], m = columns[1].values[parts[1]];
        if (ci === 0) return true;
        if (ci === 1) {
          if (y === min.y && m < min.m) return false;
          if (y === max.y && m > max.m) return false;
          return true;
        }
        var d = columns[2].values[i];
        if (d > daysInMonth(y, m)) return false;
        if (y === min.y && m === min.m && d < min.d) return false;
        if (y === max.y && m === max.m && d > max.d) return false;
        return true;
      }
      var h = parts[0], mi = ci === 1 ? i : parts[1];
      if (ci === 0) return h >= min.h && h <= max.h;
      if (ci === 1) {
        if (h === min.h && mi < min.mi) return false;
        if (h === max.h && mi > max.mi) return false;
      }
      return true;
    }
    function nearestVisible(ci, idx) {
      var n = columns[ci].values.length;
      if (idx < 0) idx = 0;
      if (idx >= n) idx = n - 1;
      if (visible(ci, idx)) return idx;
      for (var step = 1; step < n; step++) {
        if (idx - step >= 0 && visible(ci, idx - step)) return idx - step;
        if (idx + step < n && visible(ci, idx + step)) return idx + step;
      }
      return idx;
    }
    function currentValue() {
      if (isDate) return { y: columns[0].values[parts[0]], m: columns[1].values[parts[1]],
        d: columns[2].values[parts[2]] };
      return { h: parts[0], mi: parts[1], s: parts[2] };
    }
    function format() {
      var v = currentValue();
      return isDate ? pad4Date(v.y) + '-' + pad2Date(v.m) + '-' + pad2Date(v.d)
        : pad2Date(v.h) + ':' + pad2Date(v.mi);
    }
    function normalize() {
      var v = currentValue();
      if (ordinal(v) < ordinal(min)) v = clone(min);
      else if (ordinal(v) > ordinal(max)) v = clone(max);
      if (isDate) {
        var last = daysInMonth(v.y, v.m);
        if (v.d > last) v.d = last;
        parts = [v.y - min.y, v.m - 1, v.d - 1];
      } else parts = [v.h, v.mi, v.s];
      for (var ci = 0; ci < 3; ci++) parts[ci] = nearestVisible(ci, parts[ci]);
    }
    function sync() {
      for (var ci = 0; ci < 3; ci++) {
        var col = columns[ci];
        if (!col.sel) continue;
        col.sel.set(parts[ci]);
        lume.setAttr(col.inner, 19, centerY - parts[ci] * rowH);
        for (var i = 0; i < col.rows.length; i++)
          lume.setAttr(col.rows[i].node, 5, visible(ci, i) ? 1 : 0);
      }
    }
    function select(ci, idx) {
      if (!entry || entry.closed) return;
      parts[ci] = nearestVisible(ci, idx);
      normalize();
      sync();
    }
    function closeEntry(fireClose) {
      if (!entry || entry.closed) return;
      entry.closed = true;
      if (activeDatePicker === api) activeDatePicker = null;
      for (var i = 0; i < entry.offs.length; i++) {
        try { entry.offs[i](); } catch (err) {}
      }
      lume.removeChild(entry.mask);
      lume.removeChild(entry.card);
      if (fireClose && p.onClose) p.onClose();
    }
    function confirm() {
      if (!entry || entry.closed) return;
      var next = format();
      closeEntry(false);
      if (p.onChange) p.onChange(next);
      if (p.onClose) p.onClose();
    }
    function buildOverlay(v) {
      buildColumns(v);
      normalize();
      entry = { closed: false, offs: [] };
      entry.mask = View({ style: { x: 0, y: 0, width: sw, height: sh,
        background: '#000000', opacity: 0.65, borderRadius: 0, padding: 0,
        gap: 0, scroll: 'none' }, onPress: function () {
          if (activeDatePicker === api) api.close();
        } });
      var children = [], y = pad;
      if (hasTitle) {
        children.push(Text({ text: title, style: { fontSize: 16,
          color: color('text', '#F2F7FB') } }));
        y += 24 + gap;
      }
      var wheelY = y + colHeaderH + 4;
      children.push(View({ style: { position: 'absolute', x: pad, y: wheelY + centerY,
        width: panelW - 2 * pad, height: rowH, background: color('surfaceAlt', '#1C3449'),
        opacity: 0.35, borderRadius: 8, padding: 0, gap: 0, scroll: 'none' } }));
      for (var ci = 0; ci < 3; ci++) {
        (function (colIndex) {
          var col = columns[colIndex], colX = pad + colIndex * (colW + gap);
          children.push(View({ style: { position: 'absolute', x: colX, y: y,
            width: colW, height: colHeaderH, display: 'flex', flexDirection: 'row',
            alignItems: 'center', justifyContent: 'space-between', padding: 0,
            gap: 0, scroll: 'none' } }, [
            Button({ title: '-', style: { width: 28, height: 28, fontSize: 14,
              borderRadius: 6, background: color('surface', '#132435'),
              padding: 0, gap: 0 }, onPress: function () { select(colIndex, parts[colIndex] - 1); } }),
            Text({ text: col.label, style: { fontSize: 13,
              color: color('textDim', '#9EB3C6') } }),
            Button({ title: '+', style: { width: 28, height: 28, fontSize: 14,
              borderRadius: 6, background: color('surface', '#132435'),
              padding: 0, gap: 0 }, onPress: function () { select(colIndex, parts[colIndex] + 1); } }),
          ]));
          var outer = View({ style: { position: 'absolute', x: colX, y: wheelY,
            width: colW, height: wheelH, background: color('primary', '#07111D'),
            borderRadius: 8, padding: 0, gap: 0, scroll: 'none' } }, []);
          var inner = View({ parent: outer, style: { position: 'absolute', x: 0, y: 0,
            width: '100%', height: col.values.length * rowH, display: 'flex',
            flexDirection: 'column', padding: 0, gap: 0, scroll: 'none' } }, []);
          col.inner = inner; col.rows = []; col.sel = signal(parts[colIndex]);
          for (var i = 0; i < col.values.length; i++) {
            (function (index) {
              var label = isDate && colIndex === 0 ? pad4Date(col.values[index]) : pad2Date(col.values[index]);
              col.rows.push({ node: View({ parent: inner, style: { width: '100%', height: rowH,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                padding: 0, gap: 0, scroll: 'none' }, onPress: function () {
                  if (visible(colIndex, index)) select(colIndex, index);
                } }, [Text({ text: label, style: { fontSize: isDate && colIndex === 0 ? 16 : 18,
                  color: function () {
                    var distance = Math.abs(col.sel() - index);
                    if (distance === 0) return color('accent', '#40D8B0')();
                    if (distance === 1) return color('text', '#F2F7FB')();
                    return color('textDim', '#9EB3C6')();
                  } } })]) });
            })(i);
          }
          var baseIndex = 0, previewIndex = 0, dragging = false;
          entry.offs.push(lume.gesture.on(outer, 'panstart', function () {
            if (!entry || entry.closed) return;
            dragging = true;
            baseIndex = parts[colIndex];
            previewIndex = baseIndex;
          }));
          entry.offs.push(lume.gesture.on(outer, 'pan', function (e) {
            if (!dragging || !entry || entry.closed) return;
            var shifted = centerY - baseIndex * rowH + (e.dy || 0);
            lume.setAttr(inner, 19, Math.round(shifted));
            previewIndex = nearestVisible(colIndex, Math.round((centerY - shifted) / rowH));
            col.sel.set(previewIndex);
          }));
          entry.offs.push(lume.gesture.on(outer, 'panend', function () {
            if (!dragging) return;
            dragging = false;
            select(colIndex, previewIndex);
          }));
          children.push(outer);
        })(ci);
      }
      var footerY = wheelY + wheelH + gap;
      var cancelW = Math.floor((panelW - 2 * pad - gap) * 0.4);
      children.push(Button({ title: 'CANCEL', style: { position: 'absolute', x: pad,
        y: footerY, width: cancelW, height: footerH, borderRadius: 8,
        background: color('surfaceAlt', '#1C3449'), fontSize: 14 },
        onPress: function () { if (activeDatePicker === api) api.close(); } }));
      children.push(Button({ title: 'OK', style: { position: 'absolute',
        x: pad + cancelW + gap, y: footerY, width: panelW - 2 * pad - cancelW - gap,
        height: footerH, borderRadius: 8, background: color('accent', '#40D8B0'),
        fontSize: 16 }, onPress: confirm }));
      entry.card = View({ style: { x: cardX, y: cardY, width: panelW, height: panelH,
        display: 'flex', flexDirection: 'column', alignItems: 'stretch',
        background: color('surface', '#132435'), borderRadius: radius,
        padding: pad, gap: gap, scroll: 'none' }, onPress: function () {} }, children);
      sync();
    }

    var api = {
      root: View({ parent: p.parent, style: { width: 1, height: 1, visible: false,
        padding: 0, gap: 0, scroll: 'none' } }),
      /** Current wheel selection in the contract format ('YYYY-MM-DD' / 'HH:MM'). */
      value: function () { return columns.length ? format() : ''; },
      open: function () {
        if (activeDatePicker && activeDatePicker !== api) activeDatePicker.close();
        if (entry && !entry.closed) return api.root;
        var raw = typeof value === 'function' ? value() : value;
        buildOverlay(parseValue(raw) || min);
        activeDatePicker = api;
        return api.root;
      },
      close: function () { closeEntry(true); },
      dispose: function () {
        if (api.disposed) return;
        api.disposed = true;
        closeEntry(false);
        delete cleanups[api.root];
        lume.removeChild(api.root);
      },
    };
    cleanups[api.root] = api.dispose;
    return api;
  }
  function Slider(p) {
    p = p || {};
    callback('Slider onChange', p.onChange);
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480,h:480};
    var width = positive('Slider width', p.width, Math.max(40, screen.w - 48), 16384);
    var height = p.height === undefined ? 40 : p.height;
    if (!isFinite(height) || Math.floor(height) !== height || height < 40 || height > 128)
      throw new RangeError('lume: Slider height must be 40..128 pixels');
    var min = p.min === undefined ? 0 : p.min, max = p.max === undefined ? 100 : p.max;
    if (!isFinite(min) || !isFinite(max) || max <= min)
      throw new RangeError('lume: Slider requires finite min < max');
    var step = p.step === undefined ? 1 : p.step;
    if (!isFinite(step) || step <= 0 || (max - min) / step > 4096)
      throw new RangeError('lume: Slider step must be positive and yield <=4096 steps');
    var value = p.value === undefined ? min : p.value;
    if (typeof value !== 'function' && (typeof value !== 'number' || !isFinite(value)))
      throw new TypeError('lume: Slider value must be a number or a signal function');
    /* r321: 0 keeps today's immediate thumb follow (the default, so existing
     * apps keep their feel); positive values ease the DISPLAY value towards
     * the controlled value outside a drag. 60-120ms is the recommended range. */
    var animateMs = p.animateMs === undefined ? 0 : p.animateMs;
    if (typeof animateMs !== 'number' || !isFinite(animateMs) ||
        Math.floor(animateMs) !== animateMs || animateMs < 0 || animateMs > 2000)
      throw new RangeError('lume: Slider animateMs must be an integer 0..2000 milliseconds');
    /* r220: round thumb is the default (graduated from r203 opt-in); pass
     * roundThumb:false for the legacy square fillRect draw stream.
     * knobDiameter is floored to an integer radius because the prelude
     * Canvas.fillCircle takes an integer radius. */
    var roundThumb = p.roundThumb === undefined ? true : p.roundThumb;
    if (typeof roundThumb !== 'boolean')
      throw new TypeError('lume: Slider roundThumb must be a boolean');
    var maxKnob = Math.min(height, 64), knobDiameter = 36;
    if (p.knobDiameter !== undefined) {
      if (!isFinite(p.knobDiameter) || Math.floor(p.knobDiameter) !== p.knobDiameter ||
          p.knobDiameter < 32 || p.knobDiameter > maxKnob)
        throw new RangeError('lume: Slider knobDiameter must be 32..' + maxKnob + ' pixels');
      knobDiameter = p.knobDiameter;
    }
    function current() {
      var v = typeof value === 'function' ? value() : value;
      if (!isFinite(v)) v = min;
      return Math.max(min, Math.min(max, v));
    }
    function quantize(raw) {
      if (!isFinite(raw)) raw = min;
      var q = min + Math.round((raw - min) / step) * step;
      q = Math.round(q * 1e6) / 1e6;                 /* kill float drift */
      return Math.max(min, Math.min(max, q));
    }
    /* r321: the thumb is Canvas self-draw, so native anim attrs (x/y/width/
     * height/opacity) cannot touch it. The clean repaint path is a signal read
     * inside onDraw: the prelude's owned Canvas effect re-runs on every publish.
     * `display` is that shown value, `easeTo` the last observed target, `raf`
     * the ONLY interval this component creates (never at animateMs=0). */
    var display = signal(current());
    var easeFrom = display(), easeTo = easeFrom, easeStart = 0, raf = 0;
    var panning = false;
    function stopEase() {
      if (raf) { lume.system.clearInterval(raf); raf = 0; }
    }
    function tickEase() {
      var t = (lume.system.time() - easeStart) / animateMs;
      if (t <= 0) t = 0; else if (t >= 1) t = 1;
      var eased = 1 - Math.pow(1 - t, 3);              /* ease-out cubic */
      display.set(easeFrom + (easeTo - easeFrom) * eased);
      if (t >= 1) stopEase();
    }
    function startEase(target) {
      easeFrom = display(); easeTo = target;
      easeStart = lume.system.time();
      if (!raf) raf = lume.system.setInterval(tickEase, 16);
    }
    var knob = Math.min(24, Math.max(8, Math.floor(height / 2)));
    var mid = Math.floor(height / 2);
    var trackColor = color('surfaceAlt', '#1C3449'), fillColor = color('accent', '#40D8B0');
    var knobColor = color('text', '#F2F7FB');
    var canvas = Canvas({ parent: p.parent, width: width, height: height,
      style: { x: p.x === undefined ? Math.floor((screen.w - width) / 2) : p.x,
        y: p.y === undefined ? 24 : p.y, scroll: 'none' },
      onDraw: function (c) {
        c.clear();
        /* Reading current() keeps the owned effect subscribed to the caller's
         * value signal; reading display() subscribes it to the easing tick. */
        var target = current(), shown;
        if (animateMs > 0) {
          shown = display();
          if (panning) {
            /* Drag phase: follow the finger exactly, never interpolate. Render
             * the target directly; display is synced once on panend. */
            stopEase(); easeTo = target; shown = target;
          } else if (target !== easeTo) {
            startEase(target);
          }
        } else shown = target;
        var frac = (shown - min) / (max - min);
        if (roundThumb) {
          var r = Math.floor(knobDiameter / 2);
          var tx = Math.round(frac * (width - 2 * r));
          c.fillColor(trackColor()); c.fillRect(0, mid - 2, width, 4);
          c.fillColor(fillColor()); c.fillRect(0, mid - 2, tx + r, 4);
          c.fillCircle(tx + r, mid, r, knobColor());
          return;
        }
        var kx = Math.round(frac * (width - knob));
        c.fillColor(trackColor()); c.fillRect(0, mid - 2, width, 4);
        c.fillColor(fillColor()); c.fillRect(0, mid - 2, kx + knob, 4);
        c.fillColor(knobColor()); c.fillRect(kx, mid - Math.floor(knob / 2), knob, knob);
      } });
    /* dx is displacement from press start (prelude gesture state machine), so a
     * pan maps startValue + dx*(range/width) back into the value domain. onChange
     * fires only when the step-quantised value CHANGES during a drag: live
     * feedback with no per-move jitter. panend only ends the drag, no extra emit.
     * On LVGL a Canvas is a normal node id, so it can be a gesture target; the
     * piano overlay (transparent View + absolute e.x) is kept as a fallback. */
    var offs = [], startValue = min, lastQ = min, active = false;
    offs.push(lume.gesture.on(canvas, 'panstart', function () {
      active = true; panning = true;
      stopEase(); startValue = current(); easeTo = startValue; lastQ = quantize(startValue);
    }));
    offs.push(lume.gesture.on(canvas, 'pan', function (e) {
      if (!active) return;
      var q = quantize(startValue + (e.dx || 0) * (max - min) / width);
      if (q !== lastQ) { lastQ = q; if (p.onChange) p.onChange(q); }
    }));
    offs.push(lume.gesture.on(canvas, 'panend', function () {
      active = false; panning = false;
      /* The final dragged value is a legitimate non-drag source: keep the
       * display and the ease baseline in sync so no catch-up animation runs. */
      easeTo = current();
      if (display() !== easeTo) display.set(easeTo);
    }));
    cleanups[canvas] = function () {
      stopEase();
      offs.forEach(function (off) { off(); });
      lume.removeChild(canvas);
    };
    return canvas;
  }
  /* r341: two-arm range slider on ONE Canvas. Reuses Slider's Canvas self-draw
   * + signal-owned repaint + step quantisation + single 16ms ease interval;
   * no bridge ATTR/OP and no prelude/firmware change. */
  function RangeSlider(p) {
    p = p || {};
    callback('RangeSlider onChange', p.onChange);
    callback('RangeSlider onCommit', p.onCommit);
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480,h:480};
    var width = positive('RangeSlider width', p.width, Math.max(40, screen.w - 48), 16384);
    var height = p.height === undefined ? 40 : p.height;
    if (!isFinite(height) || Math.floor(height) !== height || height < 40 || height > 128)
      throw new RangeError('lume: RangeSlider height must be 40..128 pixels');
    var min = p.min === undefined ? 0 : p.min, max = p.max === undefined ? 100 : p.max;
    if (!isFinite(min) || !isFinite(max) || max <= min)
      throw new RangeError('lume: RangeSlider requires finite min < max');
    var step = p.step === undefined ? 1 : p.step;
    if (!isFinite(step) || step <= 0 || (max - min) / step > 4096)
      throw new RangeError('lume: RangeSlider step must be positive and yield <=4096 steps');
    var value = p.value === undefined ? [min, max] : p.value;
    if (typeof value !== 'function' && (!Array.isArray(value) || value.length < 2 ||
        !isFinite(value[0]) || !isFinite(value[1])))
      throw new TypeError('lume: RangeSlider value must be a [lo,hi] array or a signal function');
    var animateMs = p.animateMs === undefined ? 0 : p.animateMs;
    if (typeof animateMs !== 'number' || !isFinite(animateMs) ||
        Math.floor(animateMs) !== animateMs || animateMs < 0 || animateMs > 2000)
      throw new RangeError('lume: RangeSlider animateMs must be an integer 0..2000 milliseconds');
    var minSpan = p.minSpan === undefined ? step : p.minSpan;
    if (!isFinite(minSpan) || minSpan < 0 || minSpan > max - min)
      throw new RangeError('lume: RangeSlider minSpan must be 0..(max-min)');
    minSpan = Math.round(minSpan / step) * step;
    minSpan = Math.round(minSpan * 1e6) / 1e6;
    var maxKnob = Math.min(height, 64), knobDiameter = 36;
    if (p.knobDiameter !== undefined) {
      if (!isFinite(p.knobDiameter) || Math.floor(p.knobDiameter) !== p.knobDiameter ||
          p.knobDiameter < 32 || p.knobDiameter > maxKnob)
        throw new RangeError('lume: RangeSlider knobDiameter must be 32..' + maxKnob + ' pixels');
      knobDiameter = p.knobDiameter;
    }
    function current() {
      var v = typeof value === 'function' ? value() : value;
      var lo = min, hi = max;
      if (v && typeof v === 'object' && isFinite(v[0]) && isFinite(v[1])) {
        lo = Math.max(min, Math.min(max, v[0]));
        hi = Math.max(min, Math.min(max, v[1]));
        if (lo > hi) { var t = lo; lo = hi; hi = t; }   /* auto lo <= hi */
      }
      return [lo, hi];
    }
    function quantize(raw) {
      if (!isFinite(raw)) raw = min;
      var q = min + Math.round((raw - min) / step) * step;
      q = Math.round(q * 1e6) / 1e6;                   /* kill float drift */
      return Math.max(min, Math.min(max, q));
    }
    /* Two numeric display signals, not one array signal: signal.set() uses ===,
     * so an array would repaint on every tick even when both arms are idle. */
    var init = current();
    var externalLo = init[0], externalHi = init[1];
    var internalLo = init[0], internalHi = init[1], overridden = false;
    var displayLo = signal(init[0]), displayHi = signal(init[1]);
    var easeFromLo = init[0], easeToLo = init[0];
    var easeFromHi = init[1], easeToHi = init[1];
    var easeStart = 0, raf = 0, panning = false, active = false;
    function stopEase() { if (raf) { lume.system.clearInterval(raf); raf = 0; } }
    function tickEase() {
      var t = (lume.system.time() - easeStart) / animateMs;
      if (t <= 0) t = 0; else if (t >= 1) t = 1;
      var eased = 1 - Math.pow(1 - t, 3);              /* ease-out cubic */
      displayLo.set(easeFromLo + (easeToLo - easeFromLo) * eased);
      displayHi.set(easeFromHi + (easeToHi - easeFromHi) * eased);
      if (t >= 1) stopEase();
    }
    function startEase(lo, hi) {
      easeFromLo = displayLo(); easeToLo = lo;
      easeFromHi = displayHi(); easeToHi = hi;
      easeStart = lume.system.time();
      if (!raf) raf = lume.system.setInterval(tickEase, 16);
    }
    var r = Math.floor(knobDiameter / 2), span = width - 2 * r;
    var mid = Math.floor(height / 2);
    ['trackColor', 'fillColor', 'thumbColor'].forEach(function (key) {
      if (p[key] !== undefined && typeof p[key] !== 'string')
        throw new TypeError('lume: RangeSlider ' + key + ' must be a named colour token');
    });
    var trackColor = color(p.trackColor === undefined ? 'surfaceAlt' : p.trackColor, '#1C3449');
    var fillColor = color(p.fillColor === undefined ? 'accent' : p.fillColor, '#40D8B0');
    var knobColor = color(p.thumbColor === undefined ? 'text' : p.thumbColor, '#F2F7FB');
    function thumbX(frac) { return Math.round(frac * span) + r; }
    var canvas = Canvas({ parent: p.parent, width: width, height: height,
      style: { x: p.x === undefined ? Math.floor((screen.w - width) / 2) : p.x,
        y: p.y === undefined ? 24 : p.y, scroll: 'none' },
      onDraw: function (c) {
        c.clear();
        /* current() is read on every repaint so the owned Canvas effect stays
         * subscribed to the caller's value signal, exactly like Slider. */
        var ext = current();
        if (ext[0] !== externalLo || ext[1] !== externalHi) {
          externalLo = ext[0]; externalHi = ext[1];
          overridden = false; internalLo = ext[0]; internalHi = ext[1];
        }
        var lo = overridden ? internalLo : externalLo;
        var hi = overridden ? internalHi : externalHi;
        var shownLo, shownHi;
        if (animateMs > 0) {
          if (panning) {
            stopEase(); easeToLo = lo; easeToHi = hi;
            shownLo = lo; shownHi = hi;
          } else {
            shownLo = displayLo(); shownHi = displayHi();
            if (lo !== easeToLo || hi !== easeToHi) startEase(lo, hi);
          }
        } else {
          /* Read the pair at animateMs=0 too: the pan handler publishes the
           * dragged arms here, and that write is what repaints this canvas. */
          displayLo(); displayHi();
          shownLo = lo; shownHi = hi;
        }
        var xLo = thumbX((shownLo - min) / (max - min));
        var xHi = thumbX((shownHi - min) / (max - min));
        c.fillColor(trackColor()); c.fillRect(0, mid - 2, width, 4);
        c.fillColor(fillColor()); c.fillRect(xLo, mid - 2, xHi - xLo, 4);
        c.fillCircle(xLo, mid, r, knobColor());
        c.fillCircle(xHi, mid, r, knobColor());
      } });
    /* panstart.x is the finger's CURRENT absolute position (>= panMinPx past
     * DOWN), so e.x - e.dx reconstructs the true press point. Choose the nearer
     * thumb in pixel space. Overlapping thumbs start as 'lo'; the first right
     * drag latches onto 'hi' so the pair splits instead of one arm crossing. */
    var offs = [], panStartLo = min, panStartHi = max, arm = 'lo';
    var overlap = false, flipped = false, lastQLo = min, lastQHi = max;
    var commitLo = min, commitHi = max;
    offs.push(lume.gesture.on(canvas, 'panstart', function (e) {
      var ext = current();
      if (ext[0] !== externalLo || ext[1] !== externalHi) {
        externalLo = ext[0]; externalHi = ext[1];
        overridden = false; internalLo = ext[0]; internalHi = ext[1];
      }
      panStartLo = overridden ? internalLo : externalLo;
      panStartHi = overridden ? internalHi : externalHi;
      commitLo = panStartLo; commitHi = panStartHi;
      lastQLo = panStartLo; lastQHi = panStartHi;
      var pressX = (e && typeof e.x === 'number' ? e.x : 0) - ((e && e.dx) || 0);
      var xLo = thumbX((panStartLo - min) / (max - min));
      var xHi = thumbX((panStartHi - min) / (max - min));
      overlap = xLo === xHi;
      arm = overlap ? 'lo' : (Math.abs(pressX - xLo) <= Math.abs(pressX - xHi) ? 'lo' : 'hi');
      flipped = false;
      active = true; panning = true;
      stopEase(); easeToLo = panStartLo; easeToHi = panStartHi;
    }));
    offs.push(lume.gesture.on(canvas, 'pan', function (e) {
      if (!active) return;
      var raw = quantize((arm === 'lo' ? panStartLo : panStartHi) +
        ((e && e.dx) || 0) * (max - min) / width);
      var nLo = panStartLo, nHi = panStartHi;
      if (overlap && raw > panStartLo) { arm = 'hi'; flipped = true; }
      if (overlap && flipped) {
        nLo = panStartLo;
        nHi = Math.max(panStartLo + minSpan, Math.min(max, raw));
      } else if (arm === 'lo') {
        nLo = Math.max(min, Math.min(panStartHi - minSpan, raw));
      } else {
        nHi = Math.max(panStartLo + minSpan, Math.min(max, raw));
      }
      internalLo = nLo; internalHi = nHi; overridden = true;
      displayLo.set(nLo); displayHi.set(nHi);              /* repaint at any animateMs */
      if (nLo !== lastQLo || nHi !== lastQHi) {
        lastQLo = nLo; lastQHi = nHi;
        if (p.onChange) p.onChange(nLo, nHi);
      }
    }));
    offs.push(lume.gesture.on(canvas, 'panend', function () {
      if (!active) return;
      active = false; panning = false;
      var lo = overridden ? internalLo : externalLo;
      var hi = overridden ? internalHi : externalHi;
      easeToLo = lo; easeToHi = hi;
      if (displayLo() !== lo) displayLo.set(lo);
      if (displayHi() !== hi) displayHi.set(hi);
      if (p.onCommit && (lo !== commitLo || hi !== commitHi)) p.onCommit(lo, hi);
    }));
    var closed = false;
    var offPause = lume.app.onPause(function () { if (!closed) dispose(canvas); });
    cleanups[canvas] = function () {
      if (closed) return;
      closed = true; offPause(); stopEase();
      offs.forEach(function (off) { off(); });
      lume.removeChild(canvas);
    };
    return canvas;
  }
  /* r340: inline segmented page container. Tap a header or pan the content
   * area horizontally to switch pages. Pure View/Text/gesture/anim -- no
   * Canvas, no bridge ATTR/OP and no prelude change. The header reuses
   * SegmentedControl's accent/surfaceAlt/darkInk/ink tokens (shell.js:831-854).
   * The indicator slides with the prelude's native lume.anim.to on ATTR_X
   * (prelude.js:751-758 maps x, 831-847 runs the native animation).
   *
   * Inactive content is PARKED in a hidden sibling rather than passed to
   * lume.removeChild: OP_REMOVE deletes the whole LVGL subtree
   * (lume_ui_bridge.c:1254-1268) and __dispose tears down bound effects
   * (prelude.js:1175-1198), which would break the cached-node contract.
   * Parking keeps the node (and its bindings) alive and off screen; dispose()
   * removes the root once, taking every parked node with it. */
  var TABS_ATTR_PARENT = 6, TABS_ATTR_VISIBLE = 5, TABS_ATTR_X = 18;
  var TABS_PAN_PX = 40, TABS_HEADER_H = 48, TABS_GAP = 2;
  function Tabs(p) {
    p = p || {};
    callback('Tabs onChange', p.onChange);
    var defs = p.tabs === undefined ? [] : p.tabs;
    if (!Array.isArray(defs)) throw new TypeError('lume: Tabs tabs must be an array');
    var count = defs.length;
    var screen = typeof __lumeScreen === 'object' && __lumeScreen ? __lumeScreen : {w:480, h:480, shape:'square'};
    var sw = screen.w > 0 ? screen.w : 480, sh = screen.h > 0 ? screen.h : 480;
    var isRound = screen.shape === 'round' || (sw === 466 && sh === 466);
    var margin = isRound ? 8 : 16;
    var insets = safeInsets('round', Math.min(sw, sh));
    var left = isRound ? insets.left + margin : margin;
    var right = isRound ? sw - insets.right - margin : sw - margin;
    var top = isRound ? insets.top + margin : margin;
    var safeW = Math.max(1, right - left);
    var x = p.x === undefined ? left : p.x;
    var width = p.width === undefined ? safeW : p.width;
    var y = p.y === undefined ? top : p.y;
    var height = posInt('Tabs height', p.height,
      Math.max(TABS_HEADER_H + 112, Math.floor((sh - top * 2) * 0.7)), 4096);
    var rawIndex = typeof p.index === 'function' ? p.index() : p.index;
    var currentIndex = rawIndex === undefined || !isFinite(rawIndex) ? 0 :
      Math.max(0, Math.min(Math.max(0, count - 1), Math.floor(rawIndex)));
    var segW = count > 0 ? Math.max(1, Math.floor((width - TABS_GAP * (count - 1)) / count)) : width;
    function tabX(i) { return Math.max(0, i) * (segW + TABS_GAP); }
    var accent = color('accent', '#40D8B0'), off = color('surfaceAlt', '#1C3449');
    var darkInk = color('bg', '#07111D'), ink = color('text', '#F2F7FB');
    function selected(i) { return currentIndex === i; }
    var style = { x:x, y:y, width:width, height:height, display:'flex',
      flexDirection:'column', padding:0, gap:0, borderRadius:12,
      background: color('surface', '#132435'), scroll:'none' };
    Object.keys(p.style || {}).forEach(function (key) { style[key] = p.style[key]; });
    var root = View({ parent:p.parent, style:style }, []);
    var bar = View({ parent:root, style: {
      x:0, y:0, width:width, height:TABS_HEADER_H, display:'flex', flexDirection:'row',
      gap:TABS_GAP, padding:0, borderRadius:12,
      background: color('surfaceAlt', '#1C3449'), scroll:'none' } }, []);
    var indicator = View({ parent:bar, visible:count > 1, style: {
      position:'absolute', x:tabX(currentIndex), y:TABS_HEADER_H - 4,
      width:segW, height:4, borderRadius:2,
      background: color('accent', '#40D8B0'), scroll:'none' } }, []);
    for (var i = 0; i < count; i++) {
      (function (index) {
        var label = defs[index] && typeof defs[index].label === 'function' ?
          defs[index].label() : (defs[index] && defs[index].label !== undefined ? String(defs[index].label) : '');
        var head = View({ parent:bar, style: {
          width:segW, height:TABS_HEADER_H, borderRadius:12, padding:0, gap:0,
          display:'flex', flexDirection:'row', alignItems:'center', justifyContent:'center',
          background: function () { return selected(index) ? accent() : off(); },
          scroll:'none' }, onPress: function () { setIndex(index); } }, []);
        Text({ parent:head, text:label, style: { fontSize:14, scroll:'none',
          color: function () { return selected(index) ? darkInk() : ink(); } } });
      })(i);
    }
    var host = View({ parent:root, style: {
      x:0, y:TABS_HEADER_H, width:width, height:Math.max(1, height - TABS_HEADER_H),
      padding:0, gap:0, background: color('bg', '#07111D'), scroll:'none' } }, []);
    var parking = View({ parent:root, style: {
      position:'absolute', x:0, y:height, width:width, height:1,
      visible:0, scroll:'none' } }, []);
    var cache = new Array(count);
    var disposed = false, panArmed = false, panFired = false, offs = [];
    function mount(index) {
      var def = defs[index];
      if (!def) return 0;
      if (cache[index] === undefined) {
        var made = typeof def.content === 'function' ? def.content() : def.content;
        if (typeof made !== 'number' || !isFinite(made)) return 0;
        cache[index] = made;
      }
      lume.setAttr(cache[index], TABS_ATTR_PARENT, host);
      lume.setAttr(cache[index], TABS_ATTR_VISIBLE, 1);
      return cache[index];
    }
    function setIndex(value) {
      if (disposed) return 0;
      var next = value === undefined || !isFinite(value) ? currentIndex :
        Math.max(0, Math.min(Math.max(0, count - 1), Math.floor(value)));
      if (next === currentIndex) return 0;
      var old = currentIndex;
      currentIndex = next;
      var oldNode = cache[old];
      if (oldNode !== undefined) {
        lume.setAttr(oldNode, TABS_ATTR_VISIBLE, 0);
        lume.setAttr(oldNode, TABS_ATTR_PARENT, parking);
      }
      mount(next);
      if (count > 1) {
        var toX = tabX(next);
        if (lume.anim && typeof lume.anim.to === 'function') {
          try {
            lume.anim.to(indicator, { attr:'x', from:tabX(old), to:toX,
              durationMs:180, easing:'ease-out' });
          } catch (err) {
            lume.setAttr(indicator, TABS_ATTR_X, toX);
            console.log('lume: Tabs indicator anim: ' + err);
          }
        } else lume.setAttr(indicator, TABS_ATTR_X, toX);
      }
      if (typeof p.onChange === 'function') {
        try { p.onChange(next); }
        catch (err) { console.log('lume: Tabs onChange: ' + err); }
      }
      return 0;
    }
    offs.push(lume.gesture.on(host, 'panstart', function () {
      panArmed = true; panFired = false;
    }));
    offs.push(lume.gesture.on(host, 'pan', function (e) {
      /* e.dx/e.dy are displacement since DOWN (prelude.js:1861-1864). One
       * gesture commits at most once: panFired latches on the first frame
       * that clears both the distance and the horizontal-dominance gate. */
      if (disposed || !panArmed || panFired || count < 2) return;
      var dx = e.dx || 0, dy = e.dy || 0;
      if (Math.abs(dx) < TABS_PAN_PX || Math.abs(dx) < Math.abs(dy)) return;
      panFired = true;
      setIndex(currentIndex + (dx < 0 ? 1 : -1));
    }));
    offs.push(lume.gesture.on(host, 'panend', function () { panArmed = false; }));
    var api = {
      root: root,
      setIndex: setIndex,
      getIndex: function () { return currentIndex; },
      dispose: function () {
        if (disposed) return;
        disposed = true;
        for (var k = 0; k < offs.length; k++) { try { offs[k](); } catch (err) {} }
        delete cleanups[root];
        lume.removeChild(root);
      }
    };
    cleanups[root] = api.dispose;
    mount(currentIndex);
    return api;
  }
  /* r345: collapsible section container. Pure View/Text + signal + single
   * shared 16ms ease-out cubic interval -- no Canvas, no bridge ATTR/OP and
   * no prelude/firmware change. Each section reuses Card's surface/12px radius
   * visual baseline (shell.js:62-68). Header rows use View({onPress}) at 48px
   * height so title + two-state ASCII chevron ('>' closed / '\\/' open; r64
   * forbids Unicode arrows and design_token_audit forbids single ASCII letters)
   * share one flex row while meeting the 48x48 touch target floor.
   *
   * Content is built lazily on first expand and cached inside its section body;
   * collapsing hides the body (height=0, visible=0) without removeChild so the
   * cached node and its signal bindings survive re-expansion. All instances are
   * independent (no module-level singleton, unlike Dialog/ActionSheet). */
  var ACC_ATTR_HEIGHT = 3, ACC_ATTR_VISIBLE = 5, ACC_ATTR_PARENT = 6, ACC_ATTR_HEIGHT_AUTO = 44;
  var ACC_HEADER_H = 48, ACC_DEFAULT_BODY_H = 96;
  function accColor(val, tokenName, fallback) {
    if (val === undefined) return color(tokenName, fallback);
    if (typeof val !== 'string' || !val.length)
      throw new TypeError('lume: Accordion color must be a theme token or #RRGGBB string');
    if (val.charAt(0) === '#') return function () { return val; };
    return color(val, fallback);
  }
  function Accordion(p) {
    p = p || {};
    callback('Accordion onChange', p.onChange);
    if (!Array.isArray(p.items)) throw new TypeError('lume: Accordion items must be an array');
    var allowMultiple = p.allowMultiple === undefined ? false : p.allowMultiple;
    if (typeof allowMultiple !== 'boolean')
      throw new TypeError('lume: Accordion allowMultiple must be a boolean');
    var animateMs = p.animateMs === undefined ? 180 : p.animateMs;
    if (typeof animateMs !== 'number' || !isFinite(animateMs) ||
        Math.floor(animateMs) !== animateMs || animateMs < 0 || animateMs > 2000)
      throw new RangeError('lume: Accordion animateMs must be an integer 0..2000 milliseconds');
    var defs = [];
    for (var i = 0; i < p.items.length; i++) {
      var item = p.items[i];
      if (!item || typeof item !== 'object' || Array.isArray(item))
        throw new TypeError('lume: Accordion item must be an object');
      if (typeof item.title !== 'string')
        throw new TypeError('lume: Accordion item title must be a string');
      if (typeof item.content !== 'function' && (typeof item.content !== 'number' || !isFinite(item.content)))
        throw new TypeError('lume: Accordion item content must be a function or node id');
      if (item.open !== undefined && typeof item.open !== 'boolean')
        throw new TypeError('lume: Accordion item open must be a boolean');
      if (item.disabled !== undefined && typeof item.disabled !== 'boolean')
        throw new TypeError('lume: Accordion item disabled must be a boolean');
      defs.push({
        title: item.title,
        content: item.content,
        open: item.open === true,
        disabled: item.disabled === true
      });
    }
    var screen = typeof __lumeScreen === 'object' && __lumeScreen ? __lumeScreen : {w:480, h:480, shape:'square'};
    var sw = screen.w > 0 ? screen.w : 480, sh = screen.h > 0 ? screen.h : 480;
    var isRound = screen.shape === 'round' || (sw === 466 && sh === 466);
    var insets = safeInsets('round', Math.min(sw, sh));
    var safeLeft = isRound ? insets.left + 8 : 24;
    var safeTop = isRound ? insets.top + 8 : 24;
    var safeW = isRound ? Math.max(48, sw - insets.left - insets.right - 16) : Math.max(48, sw - 48);
    var width = positive('Accordion width', p.width, safeW, 16384);
    var hasFixedH = p.height !== undefined;
    var height = hasFixedH ? positive('Accordion height', p.height, 240, 16384) : 'auto';
    var cardBg = color('surface', '#132435');
    var titleInk = accColor(p.titleColor, 'text', '#F2F7FB');
    var bodyBg = accColor(p.bodyColor, 'surfaceAlt', '#1C3449');
    var chevronInk = accColor(p.chevronColor, 'accent', '#40D8B0');
    var dimInk = color('textDim', '#9EB3C6');
    var style = {
      width: width, height: height,
      display: 'flex', flexDirection: 'column', gap: 10, padding: 0,
      scroll: hasFixedH ? 'vertical' : 'none'
    };
    if (p.x !== undefined) style.x = p.x;
    else if (p.parent === undefined) style.x = isRound ? safeLeft : Math.floor((sw - width) / 2);
    if (p.y !== undefined) style.y = p.y;
    else if (p.parent === undefined) style.y = safeTop;
    Object.keys(p.style || {}).forEach(function (key) { style[key] = p.style[key]; });
    var root = View({ parent: p.parent, style: style }, []);
    var sections = [];
    var raf = 0, disposed = false;
    function stopAnim() {
      if (raf) { lume.system.clearInterval(raf); raf = 0; }
    }
    function tickAnim() {
      if (disposed) { stopAnim(); return; }
      var now = lume.system.time(), anyActive = false;
      for (var k = 0; k < sections.length; k++) {
        var s = sections[k];
        if (!s.animating) continue;
        var t = (now - s.startMs) / animateMs;
        if (t <= 0) t = 0; else if (t >= 1) t = 1;
        var eased = 1 - Math.pow(1 - t, 3);
        s.curH = Math.round(s.fromH + (s.toH - s.fromH) * eased);
        lume.setAttr(s.body, ACC_ATTR_HEIGHT, s.curH);
        if (t >= 1) {
          s.animating = false;
          if (!s.open) lume.setAttr(s.body, ACC_ATTR_VISIBLE, 0);
          else if (!s.fixedH) lume.setAttr(s.body, ACC_ATTR_HEIGHT_AUTO, 1);
        } else {
          anyActive = true;
        }
      }
      if (!anyActive) stopAnim();
    }
    function startAnim() {
      if (!raf) raf = lume.system.setInterval(tickAnim, 16);
    }
    function ensureBuilt(s) {
      if (s.built) return;
      s.built = true;
      var made = typeof s.def.content === 'function' ? s.def.content() : s.def.content;
      if (typeof made === 'number' && isFinite(made)) {
        s.node = made;
        var decl = declared[made];
        if (decl && typeof decl.height === 'number' && isFinite(decl.height) && decl.height > 0) {
          s.fixedH = true;
          s.targetH = Math.round(decl.height) + 24;
        } else {
          s.fixedH = false;
          s.targetH = ACC_DEFAULT_BODY_H;
        }
        lume.setAttr(made, ACC_ATTR_PARENT, s.slot);
      }
    }
    function setSectionOpen(s, nextOpen) {
      if (s.open === nextOpen) return;
      s.open = nextOpen;
      s.openSig.set(nextOpen);
      if (nextOpen) {
        ensureBuilt(s);
        lume.setAttr(s.body, ACC_ATTR_VISIBLE, 1);
        if (animateMs === 0) {
          s.animating = false;
          s.curH = s.targetH;
          lume.setAttr(s.body, ACC_ATTR_HEIGHT, s.targetH);
          if (!s.fixedH) lume.setAttr(s.body, ACC_ATTR_HEIGHT_AUTO, 1);
        } else {
          s.fromH = s.curH;
          s.toH = s.targetH;
          s.startMs = lume.system.time();
          s.animating = true;
          lume.setAttr(s.body, ACC_ATTR_HEIGHT, Math.round(s.curH));
          startAnim();
        }
      } else {
        if (animateMs === 0) {
          s.animating = false;
          s.curH = 0;
          lume.setAttr(s.body, ACC_ATTR_HEIGHT, 0);
          lume.setAttr(s.body, ACC_ATTR_VISIBLE, 0);
        } else {
          s.fromH = s.curH;
          s.toH = 0;
          s.startMs = lume.system.time();
          s.animating = true;
          lume.setAttr(s.body, ACC_ATTR_HEIGHT, Math.round(s.curH));
          startAnim();
        }
      }
    }
    function openIndices() {
      var out = [];
      for (var k = 0; k < sections.length; k++) {
        if (sections[k].open) out.push(k);
      }
      return out;
    }
    function toggle(index) {
      if (disposed) return;
      var s = sections[index];
      if (!s || s.def.disabled) return;
      var nextOpen = !s.open;
      if (nextOpen && !allowMultiple) {
        for (var k = 0; k < sections.length; k++) {
          if (k !== index && sections[k].open) setSectionOpen(sections[k], false);
        }
      }
      setSectionOpen(s, nextOpen);
      if (typeof p.onChange === 'function') {
        try { p.onChange(openIndices()); }
        catch (err) { console.log('lume: Accordion onChange: ' + err); }
      }
    }
    var initialOpenSeen = false;
    for (var j = 0; j < defs.length; j++) {
      (function (idx) {
        var def = defs[idx];
        var wantOpen = def.open;
        if (wantOpen && !allowMultiple && initialOpenSeen) wantOpen = false;
        if (wantOpen) initialOpenSeen = true;
        var openSig = signal(wantOpen);
        var card = View({ parent: root, style: {
          width: width, height: 'auto', background: cardBg, borderRadius: 12,
          padding: 0, gap: 0, display: 'flex', flexDirection: 'column', scroll: 'none'
        } }, []);
        var header = View({ parent: card, style: {
          width: width, height: ACC_HEADER_H,
          paddingLeft: 16, paddingRight: 16, paddingTop: 0, paddingBottom: 0, gap: 8,
          borderRadius: 12, background: cardBg,
          display: 'flex', flexDirection: 'row', alignItems: 'center',
          justifyContent: 'space-between', scroll: 'none'
        }, onPress: function () { toggle(idx); } }, []);
        Text({ parent: header, text: def.title, style: {
          width: Math.max(40, width - 64), fontSize: 16,
          color: def.disabled ? dimInk : titleInk,
          longMode: 'dots', scroll: 'none'
        } });
        Text({ parent: header, text: function () { return openSig() ? '\\/' : '>'; }, style: {
          width: 24, fontSize: 14, textAlign: 'center',
          color: def.disabled ? dimInk : chevronInk, scroll: 'none'
        } });
        var body = View({ parent: card, visible: wantOpen ? 1 : 0, style: {
          width: width, height: 0, padding: 0, gap: 0, borderRadius: 12,
          background: bodyBg, display: 'flex', flexDirection: 'column', scroll: 'none'
        } }, []);
        var slot = View({ parent: body, style: {
          width: width, height: 'auto', padding: 12, gap: 8, borderRadius: 12,
          background: bodyBg, display: 'flex', flexDirection: 'column', scroll: 'none'
        } }, []);
        var sec = {
          def: def, open: wantOpen, openSig: openSig,
          card: card, header: header, body: body, slot: slot,
          built: false, node: 0, fixedH: false, targetH: ACC_DEFAULT_BODY_H,
          curH: 0, fromH: 0, toH: 0, startMs: 0, animating: false
        };
        sections.push(sec);
        if (wantOpen) {
          ensureBuilt(sec);
          sec.curH = sec.targetH;
          lume.setAttr(sec.body, ACC_ATTR_HEIGHT, sec.targetH);
          if (!sec.fixedH) lume.setAttr(sec.body, ACC_ATTR_HEIGHT_AUTO, 1);
        }
      })(j);
    }
    var offPause = lume.app.onPause(function () {
      if (disposed) return;
      stopAnim();
      for (var k = 0; k < sections.length; k++) {
        var s = sections[k];
        if (!s.animating) continue;
        s.animating = false;
        s.curH = s.toH;
        lume.setAttr(s.body, ACC_ATTR_HEIGHT, s.curH);
        if (!s.open) lume.setAttr(s.body, ACC_ATTR_VISIBLE, 0);
        else if (!s.fixedH) lume.setAttr(s.body, ACC_ATTR_HEIGHT_AUTO, 1);
      }
    });
    cleanups[root] = function () {
      if (disposed) return;
      disposed = true;
      offPause();
      stopAnim();
      for (var k = 0; k < sections.length; k++) {
        var s = sections[k];
        if (s.built && s.node) {
          dispose(s.node);
          s.node = 0;
        }
      }
      lume.removeChild(root);
    };
    return root;
  }
  /* r155: polar gesture translation. The app owns selection and playback state. */
  function ClickWheel(p) {
    p = p || {};
    callback('ClickWheel onRotate', p.onRotate);
    callback('ClickWheel onCenterTap', p.onCenterTap);
    callback('ClickWheel onOuterTap', p.onOuterTap);
    var cx = p.cx, cy = p.cy, outerR = p.outerR, innerR = p.innerR;
    if (![cx, cy, outerR, innerR].every(function (n) { return typeof n === 'number' && isFinite(n); }) ||
        outerR < 40 || innerR < 1 || innerR >= outerR ||
        Math.floor(cx) !== cx || Math.floor(cy) !== cy ||
        Math.floor(outerR) !== outerR || Math.floor(innerR) !== innerR)
      throw new RangeError('lume: ClickWheel requires integer cx/cy and 1 <= innerR < outerR, outerR >= 40');
    var size = outerR * 2, stepAngle = Math.PI / 8;
    var canvas = Canvas({ parent: p.parent, width: size, height: size,
      style: { position: 'absolute', x: cx - outerR, y: cy - outerR, borderRadius: outerR, scroll: 'none' },
      onDraw: function (c) {
        var colors = lume.theme.get().colors;
        var track = colors.surfaceAlt || '#1C3449';
        var center = colors.surface || '#132435';
        var split = colors.textDim || '#9EB3C6';
        c.fillCircle(outerR, outerR, outerR, track);
        c.fillCircle(outerR, outerR, innerR, center);
        for (var i = 0; i < 4; i++) {
          var a = (i * 90 + 45) * Math.PI / 180;
          c.line(Math.round(outerR + Math.sin(a) * (innerR + 8)), Math.round(outerR - Math.cos(a) * (innerR + 8)),
            Math.round(outerR + Math.sin(a) * (outerR - 8)), Math.round(outerR - Math.cos(a) * (outerR - 8)), split, 2);
        }
      } });
    var last = null, remainder = 0, offs = [];
    function polar(e) {
      if (!e || !isFinite(e.x) || !isFinite(e.y)) return null;
      var dx = e.x - cx, dy = e.y - cy, radius = Math.sqrt(dx * dx + dy * dy);
      if (radius < innerR || radius > outerR) return null;
      return Math.atan2(dx, -dy); /* clockwise from 12 o'clock */
    }
    offs.push(lume.gesture.on(canvas, 'panstart', function (e) {
      last = e && isFinite(e.dx) && isFinite(e.dy) ?
        polar({x:e.x-e.dx,y:e.y-e.dy}) : polar(e);
      remainder = 0;
    }));
    offs.push(lume.gesture.on(canvas, 'pan', function (e) {
      var angle = polar(e);
      if (angle === null) { last = null; remainder = 0; return; }
      if (last === null) { last = angle; return; }
      var delta = angle - last;
      if (delta > Math.PI) delta -= 2 * Math.PI;
      if (delta < -Math.PI) delta += 2 * Math.PI;
      last = angle;
      /* Reject sparse, ambiguous jumps (half a turn or more). */
      if (Math.abs(delta) >= Math.PI) { remainder = 0; return; }
      remainder += delta;
      var steps = remainder > 0 ? Math.floor((remainder + 1e-9) / stepAngle)
                                : Math.ceil((remainder - 1e-9) / stepAngle);
      if (steps) {
        remainder -= steps * stepAngle;
        if (p.onRotate) for (var i = 0; i < Math.abs(steps); i++) p.onRotate(steps > 0 ? 1 : -1);
      }
    }));
    offs.push(lume.gesture.on(canvas, 'panend', function () { last = null; remainder = 0; }));
    offs.push(lume.gesture.on(canvas, 'tap', function (e) {
      if (!e || !isFinite(e.x) || !isFinite(e.y)) return;
      var dx = e.x - cx, dy = e.y - cy, radius = Math.sqrt(dx * dx + dy * dy);
      if (radius <= innerR) { if (p.onCenterTap) p.onCenterTap(); return; }
      if (radius > outerR) return;
      var degrees = ((Math.atan2(dx, -dy) * 180 / Math.PI) + 360) % 360;
      var quadrant = Math.floor((degrees + 45) / 90) % 4;
      var distance = Math.abs(((degrees - quadrant * 90 + 540) % 360) - 180);
      if (distance <= 22.5 + 1e-7 && p.onOuterTap) p.onOuterTap(quadrant);
    }));
    cleanups[canvas] = function () {
      offs.forEach(function (off) { off(); });
      lume.removeChild(canvas);
    };
    return canvas;
  }
  function hsvToHex(h, s, v) {
    h = ((h % 360) + 360) % 360;
    s = Math.max(0, Math.min(1, s)); v = Math.max(0, Math.min(1, v));
    var c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
    var rgb = h < 60 ? [c,x,0] : h < 120 ? [x,c,0] : h < 180 ? [0,c,x] :
      h < 240 ? [0,x,c] : h < 300 ? [x,0,c] : [c,0,x];
    return '#' + rgb.map(function (n) { return Math.round((n + m) * 255).toString(16).padStart(2, '0'); }).join('').toUpperCase();
  }
  function hexToHsv(hex) {
    if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
    var r = parseInt(hex.slice(1,3),16)/255, g = parseInt(hex.slice(3,5),16)/255;
    var b = parseInt(hex.slice(5,7),16)/255, hi = Math.max(r,g,b), lo = Math.min(r,g,b), d = hi-lo, h = 0;
    if (d) {
      if (hi === r) h = 60 * (((g-b)/d + 6) % 6);
      else if (hi === g) h = 60 * ((b-r)/d + 2);
      else h = 60 * ((r-g)/d + 4);
    }
    return {h:h, s:hi ? d/hi : 0, v:hi};
  }
  function pickerInk(hex) {
    var light = 0.299*parseInt(hex.slice(1,3),16) + 0.587*parseInt(hex.slice(3,5),16) + 0.114*parseInt(hex.slice(5,7),16);
    return light >= 145 ? '#07111D' : '#FFFFFF';
  }
  /* r203: compact mode scales Canvas coordinates through a thin context
   * wrapper, so the r166 hit-test and paint source stays verbatim. The 14px
   * canvas font cannot be scaled; labels keep their native size. k=1 bypasses
   * the wrapper entirely, preserving the pre-r203 draw stream byte-for-byte. */
  function scaledPickerContext(c, k) {
    var R = function (v) { return Math.round(v * k); };
    return {
      nodeId: c.nodeId,
      fillColor: function (color) { c.fillColor(color); },
      clear: function () { c.clear(); },
      fillRect: function (x, y, w, h) { c.fillRect(R(x), R(y), R(w), R(h)); },
      fillCircle: function (x, y, r, color) { c.fillCircle(R(x), R(y), R(r), color); },
      arc: function (x, y, r, from, to, width, color) { c.arc(R(x), R(y), R(r), from, to, R(width), color); },
      text: function (x, y, str, color) { c.text(R(x), R(y), str, color); }
    };
  }
  /* r166: one Canvas; local HSV state, gesture subscriptions and disposal. */
  function ColorPicker(p) {
    p = p || {};
    callback('ColorPicker onChange', p.onChange);
    callback('ColorPicker onConfirm', p.onConfirm);
    callback('ColorPicker onDismiss', p.onDismiss);
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480,h:480};
    var x = p.x === undefined ? Math.floor((screen.w-300)/2) : p.x;
    var y = p.y === undefined ? 8 : p.y;
    if (![x,y].every(function (n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }))
      throw new RangeError('lume: ColorPicker x/y must be integer pixels');
    /* r203: compact:true shrinks the 300x360 picker to 210x252 (k=0.7) so it
     * fits a round safe area; default false keeps the r166 geometry exactly. */
    var compact = p.compact === undefined ? false : p.compact;
    if (typeof compact !== 'boolean')
      throw new TypeError('lume: ColorPicker compact must be a boolean');
    var scale = compact ? 0.7 : 1;
    var hsv = hexToHsv(p.initialHex === undefined ? '#40D8B0' : p.initialHex);
    if (!hsv) {
      if (typeof console !== 'undefined' && console.warn) console.warn('lume: ColorPicker invalid initialHex; using #40D8B0');
      hsv = hexToHsv('#40D8B0');
    }
    var h = hsv.h, s = hsv.s, v = hsv.v, revision = signal(0);
    var lastEmit = -Infinity, pending = false, lastHex = hsvToHex(h,s,v), offs = [], closed = false;
    function redraw() { revision.set(revision()+1); }
    function emit(force) {
      var now = Date.now();
      if (p.onChange && (force || now-lastEmit >= 100)) { p.onChange(lastHex); lastEmit = now; pending = false; }
      else pending = true;
    }
    function set(nextH, nextS, nextV, immediate) {
      var next = hsvToHex(nextH,nextS,nextV);
      h = nextH; s = nextS; v = nextV;
      if (next !== lastHex) { lastHex = next; redraw(); emit(!!immediate); }
    }
    /* Local ring centre (150,110), annulus 82..98; strips x=30..270. */
    function hit(e) {
      if (!e || !isFinite(e.x) || !isFinite(e.y)) return null;
      var px=(e.x-x)/scale, py=(e.y-y)/scale, dx=px-150, dy=py-110, radius=Math.sqrt(dx*dx+dy*dy);
      if (radius >= 82 && radius <= 98) return {kind:'h', value:(Math.atan2(dy,dx)*180/Math.PI+360)%360};
      if (px >= 30 && px <= 270 && py >= 213 && py <= 249) return {kind:'s',value:(px-30)/240};
      if (px >= 30 && px <= 270 && py >= 263 && py <= 299) return {kind:'v',value:(px-30)/240};
      if (px >= 205 && px <= 282 && py >= 312 && py <= 356) return {kind:'confirm'};
      if (px >= 18 && px <= 88 && py >= 312 && py <= 356) return {kind:'dismiss'};
      return null;
    }
    function select(e, immediate) {
      var target=hit(e);
      if (!target) return;
      if (target.kind === 'h') set(target.value,s,v,immediate);
      else if (target.kind === 's') set(h,target.value,v,immediate);
      else if (target.kind === 'v') set(h,s,target.value,immediate);
    }
    var canvas = Canvas({parent:p.parent,width:Math.round(300*scale),height:Math.round(360*scale),
      style:{position:'absolute',x:x,y:y,scroll:'none'},onDraw:function (raw) {
        var c = scale === 1 ? raw : scaledPickerContext(raw, scale);
        revision();
        c.fillColor('#132435'); c.fillRect(0,0,300,360);
        for (var i=0;i<24;i++) c.arc(150,110,90,i*15,i*15+15,16,hsvToHex(i*15,1,1));
        var a=h*Math.PI/180;
        c.fillCircle(Math.round(150+90*Math.cos(a)),Math.round(110+90*Math.sin(a)),7,'#FFFFFF');
        c.fillCircle(150,110,55,lastHex);
        c.text(107,102,'COLOR',pickerInk(lastHex));
        c.text(12,224,'S','#F2F7FB');
        c.text(12,274,'V','#F2F7FB');
        for (var j=0;j<24;j++) {
          c.fillColor(hsvToHex(h,j/23,v)); c.fillRect(30+j*10,213,10,36);
          c.fillColor(hsvToHex(h,s,j/23)); c.fillRect(30+j*10,263,10,36);
        }
        c.fillColor('#FFFFFF'); c.fillRect(Math.round(30+s*240)-2,211,4,40);
        c.fillRect(Math.round(30+v*240)-2,261,4,40);
        c.fillColor(lastHex); c.fillRect(101,308,96,48);
        c.text(105,324,lastHex,pickerInk(lastHex));
        c.fillColor('#30445A'); c.fillRect(18,312,70,44); c.text(27,327,'CLOSE','#FFFFFF');
        c.fillColor('#40D8B0'); c.fillRect(205,312,77,44); c.text(220,327,'SAVE','#07111D');
      }});
    offs.push(lume.gesture.on(canvas,'tap',function (e) {
      var target=hit(e);
      if (!target) return;
      if (target.kind === 'confirm') { if (pending) emit(true); if (p.onConfirm) p.onConfirm(lastHex); }
      else if (target.kind === 'dismiss') { dispose(canvas); if (p.onDismiss) p.onDismiss(); }
      else select(e,true);
    }));
    offs.push(lume.gesture.on(canvas,'pan',select));
    offs.push(lume.gesture.on(canvas,'panend',function () { if (pending) emit(true); }));
    var offPause = lume.app.onPause(function () { if (!closed) dispose(canvas); });
    cleanups[canvas]=function () { closed=true; offPause(); offs.forEach(function (off) { off(); }); lume.removeChild(canvas); };
    return canvas;
  }
  function Progress(p) {
    p = p || {};
    var height = positive('Progress height', p.height, 12, 128);
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480,h:480};
    var width = positive('Progress width', p.width, Math.max(40, screen.w - 48), 16384);
    var value = p.value === undefined ? 0 : p.value;
    if (typeof value !== 'function' && (typeof value !== 'number' || !isFinite(value)))
      throw new TypeError('lume: Progress value must be a number or a signal function');
    /* r321: 0 keeps the immediate ATTR_WIDTH write. A positive duration uses
     * the prelude's declarative style.transition on the same owned numeric
     * effect -- calling lume.anim.to from here as well would double-drive
     * node:ATTR_WIDTH against that effect. */
    var transitionMs = p.transitionMs === undefined ? 0 : p.transitionMs;
    if (typeof transitionMs !== 'number' || !isFinite(transitionMs) ||
        Math.floor(transitionMs) !== transitionMs || transitionMs < 0 || transitionMs > 2000)
      throw new RangeError('lume: Progress transitionMs must be an integer 0..2000 milliseconds');
    function fraction() {
      var v = typeof value === 'function' ? value() : value;
      if (!isFinite(v)) v = 0;
      return Math.max(0, Math.min(1, v));
    }
    var nodes = [];
    var root = View({ parent: p.parent, style: {
      x: p.x === undefined ? 24 : p.x, y: p.y === undefined ? 24 : p.y,
      width: width, height: height, borderRadius: Math.floor(height / 2),
      background: color('surfaceAlt', '#1C3449'), scroll: 'none' } }, []);
    nodes.push(root);
    /* width is a bound numeric style: the prelude's owned effect calls
     * setAttr(fill, ATTR_WIDTH=2, px) on every signal change. No Canvas, no
     * pixel budget, and the effect dies with the node on dispose. */
    var fillStyle = { position: 'absolute', x: 0, y: 0,
      height: height, borderRadius: Math.floor(height / 2),
      width: function () { return Math.round(fraction() * width); },
      background: color('accent', '#40D8B0'), scroll: 'none' };
    if (transitionMs > 0)
      fillStyle.transition = { property: 'width', durationMs: transitionMs, easing: 'ease-out' };
    nodes.push(View({ parent: root, style: fillStyle }));
    if (p.label !== undefined) nodes.push(Text({ parent: p.parent,
      text: typeof p.label === 'function' ? p.label : String(p.label),
      style: { x: p.x === undefined ? 24 : p.x,
        y: (p.y === undefined ? 24 : p.y) - 24, width: width, height: 20,
        fontSize: 14, color: color('textDim', '#9EB3C6'), scroll: 'none' } }));
    cleanups[root] = function () { nodes.forEach(function (id) { lume.removeChild(id); }); };
    return root;
  }
  /* r342: loading indicator on ONE Canvas. No Unicode spin glyph, no emoji
   * (r64): the rotation is a native AA annulus arc advanced by a single shared
   * 16ms interval. Pure JS -- no profile build, no bridge ATTR/OP, no C change.
   * The track is one 0..360 arc (prelude.js:1776-1783 documents that a full
   * sweep draws a ring), not 24 sampled segments. */
  function Spinner(p) {
    p = p || {};
    var screen = typeof __lumeScreen === 'object' && __lumeScreen ? __lumeScreen : {w:480,h:480};
    function dim(name, value, fallback, lo, hi) {
      var n = value === undefined ? fallback : value;
      if (typeof n !== 'number' || !isFinite(n) || Math.floor(n) !== n || n < lo || n > hi)
        throw new RangeError('lume: Spinner ' + name + ' must be an integer ' + lo + '..' + hi);
      return n;
    }
    var size = dim('size', p.size, 48, 32, 160);
    var thickness = dim('thickness', p.thickness, 4, 2, 16);
    var speed = dim('speed', p.speed, 900, 300, 3000);
    function tone(name, value, fallback) {
      var v = value === undefined ? fallback : value;
      if (typeof v !== 'string' || !v)
        throw new TypeError('lume: Spinner ' + name + ' must be a colour token or #RRGGBB string');
      return /^#[0-9A-Fa-f]{6}$/.test(v) ? function () { return v; } : color(v, fallback);
    }
    var ink = tone('color', p.color, '#40D8B0');
    var track = tone('track', p.track, '#1C3449');
    var visible = p.visible === undefined ? function () { return 1; }
      : (typeof p.visible === 'function' ? p.visible : function () { return p.visible; });
    if (typeof visible !== 'function')
      throw new TypeError('lume: Spinner visible must be a number or a signal getter');
    if (p.label !== undefined && typeof p.label !== 'string' && typeof p.label !== 'function')
      throw new TypeError('lume: Spinner label must be a string or a signal getter');
    var x = p.x === undefined ? Math.floor((screen.w - size) / 2) : p.x;
    var y = p.y === undefined ? Math.floor((screen.h - size) / 2) : p.y;
    if (![x,y].every(function (n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }))
      throw new RangeError('lume: Spinner x/y must be integer pixels');
    var cx = Math.floor(size / 2), cy = Math.floor(size / 2);
    var radius = Math.max(1, cx - Math.floor(thickness / 2) - 1);
    var stepDeg = 360 * 16 / speed;
    var angle = signal(0), deg = 0, timer = 0, closed = false, lastShown = null;
    function stopSpin() { if (timer) { lume.system.clearInterval(timer); timer = 0; } }
    function tickSpin() { deg = (deg + stepDeg) % 360; angle.set(deg); }
    var nodes = [];
    var canvas = Canvas({ parent: p.parent, width: size, height: size,
      style: { position: 'absolute', x: x, y: y, scroll: 'none' },
      onDraw: function (c) {
        c.clear();
        var shown = angle();                 /* owned effect repaints on every tick */
        var vis = visible();                 /* same owned effect observes visibility */
        var on = vis !== 0;
        if (on !== lastShown) {
          lastShown = on;
          lume.setAttr(c.nodeId, 5, on ? 1 : 0);   /* ATTR_VISIBLE, prelude.js:224 */
          if (on && !timer) timer = lume.system.setInterval(tickSpin, 16);
          else if (!on && timer) stopSpin();
        }
        c.arc(cx, cy, radius, 0, 360, thickness, track());
        c.arc(cx, cy, radius, shown, shown + 270, thickness, ink());
      } });
    nodes.push(canvas);
    if (p.label !== undefined) nodes.push(Text({ parent: p.parent,
      text: typeof p.label === 'function' ? p.label : String(p.label),
      style: { x: x + cx - 80, y: y + size + 8, width: 160, height: 24,
        fontSize: 14, color: color('textDim', '#9EB3C6'), scroll: 'none' } }));
    var offPause = lume.app.onPause(function () { if (!closed) dispose(canvas); });
    cleanups[canvas] = function () {
      if (closed) return;
      closed = true; offPause(); stopSpin();
      nodes.forEach(function (id) { lume.removeChild(id); });
    };
    return canvas;
  }
  /* r193: compact mint sparkline. Like the r151 form primitives, the data
   * lives in the caller's signal: pass a getter as `data` / `series` and read
   * it inside Canvas.onDraw, so the prelude's owned effect repaints on every
   * publish. The component only normalises sequence(s) into canvas pixels and
   * registers the canvas with the shell dispose chain -- no new subscription
   * mechanism and no internal data copy.
   *
   * RGB565 Canvas colours carry no alpha (__canvasColor accepts only #RRGGBB
   * or a 24-bit number), so fillArea paints the band under the curve in the
   * theme's surfaceAlt token instead of a translucent tint: a muted area
   * band using the existing line primitive, no new drawing primitive.
   *
   * `series` wins when both `data` and `series` are supplied. `data` is a
   * number[] (single line); `series` is [{data, color?, strokeWidth?}]. */
  var SPARK_POINTS = 240; /* prelude polyline() cap */
  var SPARK_PALETTE = ['#40D8B0', '#5AA9E6', '#FFC857', '#FF6B79'];
  function sparkColor(value, fallback) {
    if (value === undefined) return fallback;
    if (typeof value === 'function' || typeof value === 'string' || typeof value === 'number') {
      return function () { return typeof value === 'function' ? value() : value; };
    }
    throw new TypeError('lume: Sparkline color must be a #RRGGBB string or a signal function');
  }
  function sparkData(name, value) {
    var list = typeof value === 'function' ? value() : value;
    if (list === undefined) return [];
    if (!Array.isArray(list))
      throw new TypeError('lume: Sparkline ' + name + ' must be an array or a signal function');
    return list;
  }
  /* Skip non-finite samples and downsample long series to the polyline cap;
   * the first and last sample always survive. */
  function sparkClean(list) {
    var clean = [], i;
    for (i = 0; i < list.length; i++) {
      if (typeof list[i] === 'number' && isFinite(list[i])) clean.push(list[i]);
    }
    if (clean.length <= SPARK_POINTS) return clean;
    var out = [];
    for (i = 0; i < SPARK_POINTS; i++)
      out.push(clean[Math.floor(i * (clean.length - 1) / (SPARK_POINTS - 1))]);
    return out;
  }
  function Sparkline(p) {
    p = p || {};
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480,h:480};
    var width = positive('Sparkline width', p.width, Math.max(40, screen.w - 48), screen.w);
    var height = positive('Sparkline height', p.height, 96, screen.h);
    var strokeWidth = p.strokeWidth === undefined ? 2 : p.strokeWidth;
    if (!isFinite(strokeWidth) || Math.floor(strokeWidth) !== strokeWidth || strokeWidth < 1 || strokeWidth > 16)
      throw new RangeError('lume: Sparkline strokeWidth must be 1..16 pixels');
    var loProp = p.min, hiProp = p.max;
    if (loProp !== undefined && (typeof loProp !== 'number' || !isFinite(loProp)))
      throw new TypeError('lume: Sparkline min must be a finite number');
    if (hiProp !== undefined && (typeof hiProp !== 'number' || !isFinite(hiProp)))
      throw new TypeError('lume: Sparkline max must be a finite number');
    if (loProp !== undefined && hiProp !== undefined && hiProp <= loProp)
      throw new RangeError('lume: Sparkline requires min < max');
    if (p.colors !== undefined && !Array.isArray(p.colors))
      throw new TypeError('lume: Sparkline colors must be an array');
    var fillArea = p.fillArea === true, showDots = p.showDots === true, showLast = p.showLast === true;
    /* series wins when both are present (documented above). */
    var useSeries = p.series !== undefined;
    if (!useSeries && p.data !== undefined && typeof p.data !== 'function' && !Array.isArray(p.data))
      throw new TypeError('lume: Sparkline data must be an array or a signal function');
    if (useSeries && typeof p.series !== 'function' && !Array.isArray(p.series))
      throw new TypeError('lume: Sparkline series must be an array or a signal function');
    var dotR = showDots || showLast ? 3 : 0;
    var insetX = Math.max(1, Math.ceil(strokeWidth / 2));
    var insetY = Math.max(insetX, dotR);
    var spanX = Math.max(0, width - 2 * insetX);
    var spanY = Math.max(0, height - 2 * insetY);
    function resolve() {
      if (!useSeries) {
        return [{ data: sparkClean(sparkData('data', p.data)),
          color: sparkColor(p.color, color('accent', '#40D8B0')), strokeWidth: strokeWidth }];
      }
      var entries = sparkData('series', p.series);
      return entries.map(function (entry, i) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry))
          throw new TypeError('lume: Sparkline series entries must be objects');
        var fallback = i === 0 ? color('accent', '#40D8B0') :
          function () { return SPARK_PALETTE[i % SPARK_PALETTE.length]; };
        if (p.colors && p.colors[i] !== undefined) fallback = sparkColor(p.colors[i], fallback);
        var sw = entry.strokeWidth === undefined ? strokeWidth : entry.strokeWidth;
        if (!isFinite(sw) || Math.floor(sw) !== sw || sw < 1 || sw > 16)
          throw new RangeError('lume: Sparkline series strokeWidth must be 1..16 pixels');
        return { data: sparkClean(sparkData('series data', entry.data)),
          color: sparkColor(entry.color, fallback), strokeWidth: sw };
      });
    }
    var canvas = Canvas({ parent: p.parent, width: width, height: height,
      style: { x: p.x === undefined ? Math.floor((screen.w - width) / 2) : p.x,
        y: p.y === undefined ? 24 : p.y, scroll: 'none' },
      onDraw: function (c) {
        c.clear();
        var all = resolve(), lo = loProp, hi = hiProp, i, j;
        if (lo === undefined || hi === undefined) {
          var seen = false;
          all.forEach(function (s) { s.data.forEach(function (v) {
            if (!seen) { lo = v; hi = v; seen = true; }
            else { if (v < lo) lo = v; if (v > hi) hi = v; }
          }); });
          if (!seen) { lo = 0; hi = 1; } /* empty: clear only, degenerate below */
        }
        /* Flat sequence (lo == hi) degenerates to the vertical centre: no
         * division by zero, the line is a harmless horizontal segment. */
        var flat = !(hi > lo), range = hi - lo;
        var bottom = height - 1;
        var area = function () { return lume.theme.get().colors.surfaceAlt || '#1C3449'; };
        all.forEach(function (s) {
          var n = s.data.length;
          if (!n) return; /* empty / all non-finite: nothing to draw */
          var pts = [];
          for (i = 0; i < n; i++) {
            var x = n === 1 ? Math.round(width / 2) : insetX + Math.round(spanX * i / (n - 1));
            var y = flat ? Math.round(height / 2) :
              insetY + Math.round(spanY * (1 - (s.data[i] - lo) / range));
            if (y < insetY) y = insetY;
            else if (y > bottom - insetY) y = bottom - insetY;
            pts.push([x, y]);
          }
          var ink = s.color();
          if (fillArea && n > 1) {
            /* One vertical stroke per integer column from the curve to the
             * bottom edge; line() batches them, no polygon primitive needed. */
            for (j = 0; j < pts.length - 1; j++) {
              var x1 = pts[j][0], y1 = pts[j][1], x2 = pts[j + 1][0], y2 = pts[j + 1][1];
              for (var sx = x1; sx <= x2; sx++) {
                var f = x2 === x1 ? 0 : (sx - x1) / (x2 - x1);
                var sy = Math.round(y1 + (y2 - y1) * f);
                c.line(sx, sy, sx, bottom, area(), 1);
              }
            }
          }
          if (n > 1) c.polyline(pts, ink, s.strokeWidth);
          if (showDots) pts.forEach(function (pt) { c.fillCircle(pt[0], pt[1], 2, ink); });
          if (showLast) {
            var last = pts[n - 1];
            c.fillCircle(last[0], last[1], dotR, ink);
          }
        });
      } });
    cleanups[canvas] = function () { lume.removeChild(canvas); };
    return canvas;
  }
  /* r364: vertical bar chart (lume.ui.shell.BarChart).
   * Pure JS: one Canvas paints every bar plus the optional 1px baseline;
   * category labels and values are Text nodes so they use the firmware font
   * (never Canvas.text). No C, no prelude and no milestone change.
   *
   * Empirical contracts used here:
   *   - prelude.js:1679-1788 Canvas ctx: fillColor/fillRect/line/polyline/
   *     fillCircle/arc/text. There is NO roundRect primitive, so `radius` is
   *     validated and clamped but bars render square (KNOWN-SIMPLIFICATIONS).
   *   - shell.js:1314-1318 / 2226: clickable hits are View({onPress}); there
   *     is no separate touch-binding API, and no onPress means zero handlers.
   *   - shell.js:768-771 / 5356-5365: dispose() runs cleanups[root]; dispatch
   *     removal releases press handlers, owned effects and Canvas PSRAM.
   *   - shell.js:9-11 theme keys: bg/primary/surface/surfaceAlt/text/textDim/
   *     accent/danger/success (no `warning`).
   *
   * Static chart: the only effect is the prelude's owned Canvas onDraw effect
   * (1 per instance), disposed with the tree. Zero timers, zero app onPause
   * subscriptions and zero user effects. Touch feel stays deferred to board. */
  var BAR_MAX_COUNT = 12;
  var BAR_PADDING = 0;        /* Stepper/Table/DescriptionList use padding 0 */
  var BAR_CAP_H = 6;          /* ghost top cap height */
  var BAR_VALUE_H = 16;       /* value Text box above a bar */
  var BAR_LABEL_GAP = 4;      /* space between plot bottom and label */
  var BAR_FALLBACK = {
    bg: '#07111D', surfaceAlt: '#1C3449', text: '#F2F7FB', textDim: '#9EB3C6',
    accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  };
  var BAR_TONES = { accent: 1, success: 1, danger: 1, textDim: 1 };
  function barHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v : fallback;
  }
  function barColor(v, fallback) {
    if (typeof v === 'string' && BAR_TONES[v]) {
      var cols = lume.theme.get().colors || {};
      return barHex(cols[v], BAR_FALLBACK[v]);
    }
    return barHex(v, fallback);
  }
  function barThemeColor(name) {
    var cols = lume.theme.get().colors || {};
    return barHex(cols[name], BAR_FALLBACK[name]);
  }
  function barNonNegNum(name, raw, fallback) {
    if (raw === undefined) return fallback;
    if (typeof raw !== 'number' || !isFinite(raw) || raw < 0)
      throw new RangeError('lume: BarChart ' + name + ' must be a finite non-negative number');
    return Math.floor(raw);
  }
  function barResolveWidth(p) {
    if (p && typeof p.width === 'number' && isFinite(p.width) && p.width > 0)
      return Math.max(1, Math.floor(p.width));
    if (p && p.parent && declared[p.parent] &&
        typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0)
      return Math.max(1, Math.floor(declared[p.parent].width));
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0)
      return Math.max(1, Math.floor(__lumeScreen.w));
    return 448;
  }
  function BarChart(props) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : null;
    var widthFallback = barResolveWidth(p);

    function emptyRoot() {
      var style = { width: widthFallback, height: 0, padding: 0, gap: 0,
        borderRadius: 0, scroll: 'none' };
      var id = View({ parent: p ? p.parent : undefined, style: style }, []);
      var done = false;
      cleanups[id] = function () {
        if (done) return;
        done = true;
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(id);
        lume.removeChild(id);
      };
      return id;
    }

    if (!p || !Array.isArray(p.data) || p.data.length === 0) return emptyRoot();
    if (p.data.length > BAR_MAX_COUNT)
      throw new RangeError('lume: BarChart data supports at most 12 bars');
    callback('BarChart onSelect', p.onSelect);

    var width = barNonNegNum('width', p.width, widthFallback);
    var height = barNonNegNum('height', p.height, 140);
    var gap = barNonNegNum('gap', p.gap, 8);
    var labelFontSize = barNonNegNum('labelFontSize', p.labelFontSize, 12);
    var fill = p.style === undefined ? 'solid' : p.style;
    if (fill !== 'solid' && fill !== 'ghost')
      throw new TypeError('lume: BarChart style must be solid or ghost');
    var maxProp = p.max;
    if (maxProp !== undefined && (typeof maxProp !== 'number' || !isFinite(maxProp)))
      throw new RangeError('lume: BarChart max must be a finite number');
    var showValues = p.showValues === true, showLabels = p.showLabels !== false;
    var baseline = p.baseline !== false;

    var defaultColor = barColor(p.color, barThemeColor('accent'));
    var bars = [], i;
    for (i = 0; i < p.data.length; i++) {
      var d = p.data[i];
      if (!d || typeof d !== 'object' || Array.isArray(d)) continue;
      var v = (typeof d.value === 'number' && isFinite(d.value) && d.value > 0) ? d.value : 0;
      bars.push({ label: typeof d.label === 'string' ? d.label : '',
        value: v, color: barColor(d.color, defaultColor) });
    }
    if (bars.length === 0) return emptyRoot();

    var maxValue = 0;
    for (i = 0; i < bars.length; i++) if (bars[i].value > maxValue) maxValue = bars[i].value;
    var domainMax = (typeof maxProp === 'number' && maxProp > 0) ? maxProp :
      (maxValue > 0 ? maxValue : 1);

    var n = bars.length;
    var plotW = Math.max(0, width - 2 * BAR_PADDING);
    var usable = plotW - gap * (n - 1);
    var barW = Math.floor(usable / n);
    if (barW < 1) return emptyRoot();
    /* Clamped for the API contract; Canvas has no roundRect, so the renderer
     * below uses square corners -- registered in KNOWN-SIMPLIFICATIONS. */
    var rawRadius = p.radius === undefined ? 4 : p.radius;
    var r = (typeof rawRadius !== 'number' || !isFinite(rawRadius) || rawRadius < 0) ?
      0 : Math.floor(rawRadius);
    var rMax = Math.floor(barW / 2);
    if (r > rMax) r = rMax;

    var plotH = height, canvasH = plotH + (baseline ? 1 : 0);
    var labelH = showLabels ? (labelFontSize + BAR_LABEL_GAP) : 0;
    var labelInk = barThemeColor('textDim'), textInk = barThemeColor('text');
    var baselineInk = labelInk, slotInk = barThemeColor('surfaceAlt');
    for (i = 0; i < n; i++) {
      bars[i].x = BAR_PADDING + i * (barW + gap);
      bars[i].w = (i === n - 1) ? (usable - barW * (n - 1)) : barW;
      bars[i].h = Math.round(bars[i].value / domainMax * plotH);
      if (bars[i].h > plotH) bars[i].h = plotH;
      if (bars[i].h < 0) bars[i].h = 0;
    }

    var root = View({ parent: p.parent, style: {
      x: p.x === undefined ? Math.floor((__lumeScreen.w - width) / 2) : p.x,
      y: p.y === undefined ? 24 : p.y,
      width: width, height: canvasH + labelH,
      padding: 0, gap: 0, borderRadius: 0, scroll: 'none' } }, []);
    var nodes = [root];
    var canvas = Canvas({ parent: root, width: width, height: canvasH,
      style: { position: 'absolute', x: 0, y: 0, scroll: 'none' },
      onDraw: function (c) {
        c.clear();
        if (baseline) {
          c.fillColor(baselineInk);
          c.fillRect(BAR_PADDING, plotH, plotW, 1);
        }
        for (var j = 0; j < n; j++) {
          var b = bars[j];
          if (fill === 'ghost') {
            c.fillColor(slotInk);
            c.fillRect(b.x, 0, b.w, plotH);
            var capH = Math.min(BAR_CAP_H, b.h);
            if (capH > 0) {
              c.fillColor(b.color);
              c.fillRect(b.x, plotH - b.h, b.w, capH);
            }
          } else if (b.h > 0) {
            c.fillColor(b.color);
            c.fillRect(b.x, plotH - b.h, b.w, b.h);
          }
        }
      } });
    nodes.push(canvas);
    if (showValues) {
      for (i = 0; i < n; i++) {
        nodes.push(Text({ parent: root, text: String(bars[i].value),
          style: { position: 'absolute', x: bars[i].x,
            y: Math.max(0, plotH - bars[i].h - BAR_VALUE_H),
            width: bars[i].w, height: BAR_VALUE_H, fontSize: 12,
            color: textInk, textAlign: 'center', longMode: 'dots', scroll: 'none' } }));
      }
    }
    if (showLabels) {
      for (i = 0; i < n; i++) {
        nodes.push(Text({ parent: root, text: bars[i].label,
          style: { position: 'absolute', x: bars[i].x, y: canvasH + 2,
            width: bars[i].w, height: labelFontSize + 2, fontSize: labelFontSize,
            color: labelInk, textAlign: 'center', longMode: 'dots', scroll: 'none' } }));
      }
    }
    /* onPress hit layers are created last so they sit above the Canvas.
     * Without onSelect no handler and no extra View is created at all. */
    if (typeof p.onSelect === 'function') {
      for (i = 0; i < n; i++) {
        (function (index) {
          nodes.push(View({ parent: root, style: {
            position: 'absolute', x: bars[index].x, y: 0,
            width: bars[index].w, height: plotH,
            padding: 0, gap: 0, scroll: 'none' },
            onPress: function () { p.onSelect(index); } }, []));
        })(i);
      }
    }
    var disposed = false;
    cleanups[root] = function () {
      if (disposed) return;
      disposed = true;
      for (var k = 0; k < nodes.length; k++) {
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(nodes[k]);
      }
      lume.removeChild(root);
    };
    return root;
  }
  /* r365: multi-series line chart (lume.ui.shell.LineChart).
   * Pure JS: one Canvas paints every series plus optional gridlines and area
   * fills; axis labels, x labels and the legend are Text nodes (firmware font).
   * No C, no prelude change, no timers, no user effects and no onPause hook.
   *
   * Empirical contracts used here:
   *   - prelude.js:1671-1688 Canvas.line()/polyline() accept any slope; a
   *     polyline takes [x,y] pairs and throws above 240 points. The maxPoints
   *     cap (<=64) keeps every run well under that native limit.
   *   - prelude.js:1666-1683 Canvas has no roundRect/moveTo/lineTo path API;
   *     gridlines and area hatching use line() (batched by flushLines).
   *   - prelude.js:1787 Canvas.text supports only the 14px font, so all small
   *     labels (11/12) are Text nodes, never Canvas.text.
   *   - shell.js:9-11 theme keys: bg/primary/surface/surfaceAlt/text/textDim/
   *     accent/danger/success (no `warning`). The palette cycles four keys.
   *   - shell.js:768-771 dispose() runs cleanups[root]; dispatch removal
   *     releases the owned Canvas effect and the whole subtree.
   *
   * lineChartGeometry(props) is a pure, node-free geometry helper exported for
   * host harness assertions (Canvas pixels are not directly observable). It is
   * deliberately non-enumerable and absent from lume.d.ts: internal test
   * anchor, not a new public API surface. */
  var LINE_MAX_SERIES = 4;
  var LINE_MAX_POINTS = 64;
  var LINE_GUTTER = 30;
  var LINE_LABEL_H = 14;
  var LINE_LEGEND_H = 18;
  var LINE_DOT_R = 3;
  var LINE_FALLBACK = {
    bg: '#07111D', surfaceAlt: '#1C3449', text: '#F2F7FB', textDim: '#9EB3C6',
    accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  };
  var LINE_TONES = { accent: 1, success: 1, danger: 1, textDim: 1 };
  function lineHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function lineColor(v, fallback) {
    if (typeof v === 'string' && LINE_TONES[v]) {
      var cols = lume.theme.get().colors || {};
      return lineHex(cols[v], LINE_FALLBACK[v]);
    }
    return lineHex(v, fallback);
  }
  function lineThemeColor(name) {
    var cols = lume.theme.get().colors || {};
    return lineHex(cols[name], LINE_FALLBACK[name]);
  }
  function lineNiceCeil(v) {
    if (!(v > 0) || !isFinite(v)) return 1;
    var exp = Math.floor(Math.log10(v));
    var scale = Math.pow(10, exp);
    var frac = v / scale;
    var steps = [1, 2, 4, 5, 10];
    for (var i = 0; i < steps.length; i++) {
      if (frac <= steps[i] + 1e-9) return steps[i] * scale;
    }
    return 10 * scale;
  }
  function lineResolveWidth(p) {
    if (p && typeof p.width === 'number' && isFinite(p.width) && p.width > 0)
      return Math.max(1, Math.floor(p.width));
    if (p && p.parent && declared[p.parent] &&
        typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0)
      return Math.max(1, Math.floor(declared[p.parent].width));
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0)
      return Math.max(1, Math.floor(__lumeScreen.w));
    return 448;
  }
  function linePositive(name, raw, fallback, max) {
    if (raw === undefined) return fallback;
    if (typeof raw !== 'number' || !isFinite(raw) || Math.floor(raw) !== raw || raw < 1 || raw > max)
      throw new RangeError('lume: LineChart ' + name + ' must be 1..' + max);
    return raw;
  }
  function lineChartGeometry(props) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : null;
    var width = lineResolveWidth(p);
    var plotH = Math.max(1, linePositive('height', p ? p.height : undefined, 140, 4096));
    var maxPoints = linePositive('maxPoints', p ? p.maxPoints : undefined, LINE_MAX_POINTS, LINE_MAX_POINTS);
    var axis = (p && p.axis && typeof p.axis === 'object' && !Array.isArray(p.axis)) ? p.axis : {};
    var rawSteps = axis.ySteps;
    var ySteps = (rawSteps === undefined) ? 3 :
      ((typeof rawSteps === 'number' && isFinite(rawSteps) && Math.floor(rawSteps) === rawSteps &&
        rawSteps >= 0 && rawSteps <= 6) ? rawSteps : 3);
    var yLabels = axis.yLabels === undefined ? ySteps > 0 : axis.yLabels === true;
    var xLabels = Array.isArray(axis.xLabels) ? axis.xLabels : [];
    var seriesIn = (p && Array.isArray(p.series)) ? p.series : [];
    if (seriesIn.length > LINE_MAX_SERIES)
      throw new RangeError('lume: LineChart supports at most 4 series');
    var series = [], i, j;
    for (i = 0; i < seriesIn.length; i++) {
      var raw = seriesIn[i];
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      var vals = Array.isArray(raw.values) ? raw.values : [];
      if (vals.length > maxPoints)
        throw new RangeError('lume: LineChart values supports at most ' + maxPoints + ' points');
      series.push({ label: typeof raw.label === 'string' ? raw.label : '',
        color: raw.color, dots: raw.dots === true, area: raw.area === true, values: vals });
    }
    var slotCount = 0;
    for (i = 0; i < series.length; i++) if (series[i].values.length > slotCount) slotCount = series[i].values.length;
    var gutter = yLabels ? LINE_GUTTER : 0;
    var plotLeft = gutter, plotTop = 0;
    var plotW = Math.max(0, width - gutter);
    var slotW = slotCount >= 2 ? plotW / (slotCount - 1) : 0;
    var min = (typeof axis.min === 'number' && isFinite(axis.min)) ? axis.min : 0;
    var peak = 0, seen = false;
    for (i = 0; i < series.length; i++) {
      var sv = series[i].values;
      for (j = 0; j < sv.length; j++) {
        var v = sv[j];
        if (typeof v !== 'number' || !isFinite(v)) continue;
        if (!seen || v > peak) { peak = v; seen = true; }
      }
    }
    var domainMax;
    if (typeof axis.max === 'number' && isFinite(axis.max) && axis.max > 0) domainMax = axis.max;
    else domainMax = min + lineNiceCeil(Math.max(0, peak - min));
    if (domainMax <= min) throw new RangeError('LineChart axis min must be less than max');
    var gridY = [], tickCount = ySteps > 0 ? ySteps : 1;
    for (i = 0; i < ySteps; i++) {
      var gy = plotTop + plotH - Math.round(i * plotH / ySteps);
      if (gy < plotTop) gy = plotTop;
      else if (gy > plotTop + plotH) gy = plotTop + plotH;
      gridY.push(gy);
    }
    var seriesPoints = [];
    for (i = 0; i < series.length; i++) {
      var values = series[i].values, row = [];
      for (j = 0; j < slotCount; j++) {
        var yv = j < values.length ? values[j] : NaN;
        if (typeof yv !== 'number' || !isFinite(yv)) { row.push(null); continue; }
        var y = plotTop + plotH - Math.round((yv - min) / (domainMax - min) * plotH);
        if (y < plotTop) y = plotTop;
        else if (y > plotTop + plotH) y = plotTop + plotH;
        row.push([plotLeft + Math.round(j * slotW), y]);
      }
      seriesPoints.push(row);
    }
    var points = seriesPoints.length ? seriesPoints[0].filter(function (q) { return !!q; }) : [];
    var anyLabel = false;
    for (i = 0; i < series.length; i++) if (series[i].label) anyLabel = true;
    var legendOn = anyLabel && (p && p.legend !== undefined ? p.legend === true : true);
    var legendRows = [];
    if (legendOn) {
      for (i = 0; i < series.length && legendRows.length < LINE_MAX_SERIES; i++) {
        if (series[i].label) legendRows.push({ label: series[i].label, index: i });
      }
    }
    return {
      points: points, seriesPoints: seriesPoints, plotLeft: plotLeft, plotTop: plotTop,
      plotW: plotW, plotH: plotH, gutter: gutter, slotW: slotW, slotCount: slotCount,
      domainMin: min, domainMax: domainMax, ySteps: ySteps, yLabels: yLabels,
      gridY: gridY, tickCount: tickCount, xLabels: xLabels,
      xLabelH: xLabels.length ? LINE_LABEL_H : 0,
      legendRows: legendRows, legendH: legendRows.length ? LINE_LEGEND_H : 0,
      width: width, series: series
    };
  }
  function LineChart(props) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : null;
    var geo = lineChartGeometry(p);
    var rootH = geo.plotH + geo.xLabelH + geo.legendH;
    function emptyRoot() {
      var style = { width: geo.width, height: 0, padding: 0, gap: 0,
        borderRadius: 0, scroll: 'none' };
      var id = View({ parent: p ? p.parent : undefined, style: style }, []);
      var done = false;
      cleanups[id] = function () {
        if (done) return;
        done = true;
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(id);
        lume.removeChild(id);
      };
      return id;
    }
    if (!geo.series.length) return emptyRoot();
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480, h:480};
    var palette = [lineThemeColor('accent'), lineThemeColor('danger'),
      lineThemeColor('success'), lineThemeColor('textDim')];
    var colors = [], i;
    for (i = 0; i < geo.series.length; i++)
      colors.push(lineColor(geo.series[i].color, palette[i % palette.length]));
    var labelInk = lineThemeColor('textDim'), textInk = lineThemeColor('text');
    var root = View({ parent: p ? p.parent : undefined, style: {
      x: p && p.x !== undefined ? p.x : Math.floor((screen.w - geo.width) / 2),
      y: p && p.y !== undefined ? p.y : 24,
      width: geo.width, height: rootH, padding: 0, gap: 0,
      borderRadius: 0, scroll: 'none' } }, []);
    var nodes = [root];
    function drawRun(cc, run, ink, dots) {
      if (run.length > 1) cc.polyline(run, ink, 1);
      /* A lone point (single slot or isolated after a gap) still gets a dot. */
      if (dots || run.length === 1) {
        for (var d = 0; d < run.length; d++) cc.fillCircle(run[d][0], run[d][1], LINE_DOT_R, ink);
      }
    }
    var canvas = Canvas({ parent: root, width: geo.width, height: geo.plotH,
      style: { position: 'absolute', x: 0, y: 0, padding: 0, gap: 0, scroll: 'none' },
      onDraw: function (ctx) {
        var cc = ctx;
        cc.clear();
        for (var gi = 0; gi < geo.gridY.length; gi++)
          cc.line(geo.plotLeft, geo.gridY[gi], geo.plotLeft + geo.plotW, geo.gridY[gi], labelInk, 1);
        for (var si = 0; si < geo.series.length; si++) {
          var row = geo.seriesPoints[si], ink = colors[si], run = [];
          if (geo.series[si].area) {
            for (var ai = 0; ai < row.length - 1; ai++) {
              var a = row[ai], b = row[ai + 1];
              if (!a || !b) continue;
              for (var sx = a[0]; sx < b[0]; sx += 3) {
                var f = b[0] === a[0] ? 0 : (sx - a[0]) / (b[0] - a[0]);
                var sy = Math.round(a[1] + (b[1] - a[1]) * f);
                cc.line(sx, sy, sx, geo.plotTop + geo.plotH, ink, 1);
              }
            }
          }
          for (var pi = 0; pi <= row.length; pi++) {
            var pt = pi < row.length ? row[pi] : null;
            if (pt) run.push(pt);
            else { if (run.length) drawRun(cc, run, ink, geo.series[si].dots); run = []; }
          }
        }
      } });
    nodes.push(canvas);
    if (geo.yLabels) {
      for (i = 0; i < geo.tickCount; i++) {
        var tick = geo.domainMin + i * (geo.domainMax - geo.domainMin) / geo.tickCount;
        var tickText = (geo.domainMax - geo.domainMin) < 5 ? tick.toFixed(1) : String(Math.round(tick));
        nodes.push(Text({ parent: root, text: tickText,
          style: { position: 'absolute', x: 0, y: Math.max(0, geo.plotTop + geo.plotH -
            Math.round(i * geo.plotH / geo.tickCount) - 6), width: Math.max(1, geo.gutter - 2),
            height: 12, fontSize: 11, color: labelInk, textAlign: 'right',
            longMode: 'dots', scroll: 'none' } }));
      }
    }
    /* r376: clamp the FIRST/LAST x label inside the plot. Centering every
     * label on its slot puts the last one's right half past the right edge
     * (slotW = plotW/(slotCount-1) => xc of last == plotLeft+plotW), so T6
     * was clipped in line_chart_demo. Edge labels align inward instead. */
    for (i = 0; i < geo.xLabels.length && i < geo.slotCount; i++) {
      var xw = Math.max(12, Math.round(geo.slotW));
      var xc = geo.plotLeft + Math.round(i * geo.slotW);
      var lx = Math.max(0, Math.round(xc - xw / 2));
      var align = 'center';
      if (i === 0) { lx = geo.plotLeft; align = 'left'; }
      else if (i === geo.slotCount - 1 || xc + xw / 2 > geo.width) {
        lx = Math.max(0, geo.width - xw); align = 'right';
      }
      nodes.push(Text({ parent: root, text: typeof geo.xLabels[i] === 'string' ? geo.xLabels[i] : '',
        style: { position: 'absolute', x: lx,
          y: geo.plotH + 1, width: xw, height: 12, fontSize: 11, color: labelInk,
          textAlign: align, longMode: 'dots', scroll: 'none' } }));
    }
    for (i = 0; i < geo.legendRows.length; i++) {
      var step = Math.max(16, Math.floor(geo.plotW / geo.legendRows.length));
      var lx = geo.plotLeft + i * step, ly = geo.plotH + geo.xLabelH + 4;
      nodes.push(View({ parent: root, style: { position: 'absolute', x: lx, y: ly,
        width: 8, height: 8, padding: 0, gap: 0, borderRadius: 0,
        background: colors[geo.legendRows[i].index], scroll: 'none' } }, []));
      nodes.push(Text({ parent: root, text: geo.legendRows[i].label,
        style: { position: 'absolute', x: lx + 12, y: ly - 2, width: Math.max(1, step - 14),
          height: 14, fontSize: 12, color: textInk, textAlign: 'left',
          longMode: 'dots', scroll: 'none' } }));
    }
    var disposed = false;
    cleanups[root] = function () {
      if (disposed) return;
      disposed = true;
      for (var k = 0; k < nodes.length; k++) {
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(nodes[k]);
      }
      lume.removeChild(root);
    };
    return root;
  }
  function Launcher(p) {
    p = p || {};
    /* r204: 'round' is opt-in. 'square' keeps every legacy default exactly. */
    var shape = p.shape === undefined ? 'square' : p.shape;
    if (shape !== 'square' && shape !== 'round')
      throw new TypeError('lume: Launcher shape must be square or round');
    var round = shape === 'round';
    /* Default source: the installed app set (lume.apps.entries()). Passing
     * `apps` still wins, so the component stays usable without the store. */
    var apps = p.apps;
    if (apps === undefined) {
      apps = lume.apps && typeof lume.apps.entries === 'function' ? lume.apps.entries() : [];
    }
    if (!Array.isArray(apps)) throw new TypeError('lume: Launcher apps must be an array');
    callback('onLaunch', p.onLaunch);
    var columns = positive('Launcher columns', p.columns, 3, 8);
    var editing = signal(false), launching = signal(null);
    /* r162: every edit-mode transition goes through this one helper so a host
     * onEditingChange observer sees exactly the two real change points (edit
     * button toggle, EdgeNavigation back-out). No effect subscription: that
     * would misreport false on the first frame and tangle dispose ordering.
     * No try/catch, matching every other shell callback (exceptions surface). */
    function setEditing(v) { editing.set(v); if (p.onEditingChange) p.onEditingChange(v); }
    var root = View({ parent: p.parent, style: { width: '100%', height: 480,
      background: '#000000', scroll: 'none' } });
    var barOpts = { parent: root, left: p.title || 'Lume',
      right: p.right === undefined ? function () { var v = lume.pmic.battPercent(); return v >= 0 && v <= 100 ? 'battery ' + v + '%' : 'battery --'; } : p.right };
    /* StatusBar's round geometry adds an 8px margin inside safeInsets(),
     * aligning with Launcher's bx+8 / side-16 grid inset. */
    if (round) { barOpts.shape = 'round'; barOpts.height = 48; }
    var bar = p.statusBar === false ? null : StatusBar(barOpts);
    /* Round defaults derive from the 466 round screen's 339x339 inscribed
     * square (safeInsets('round', 480)); square defaults are the legacy
     * byte-for-byte values. */
    var screen = typeof __lumeScreen === 'object' ? __lumeScreen : {w:480,h:480};
    var insets = round ? safeInsets('round', screen.w) : null;
    var bx = round ? insets.left : 0, by = round ? insets.top : 0;
    var side = round ? screen.w - insets.left - insets.right : 480;
    var roundTop = by + (bar === null ? 8 : 56);
    var geo = round
      ? { top: roundTop, listTop: roundTop + 64, editX: bx + side - 64,
          listX: bx + 8, listWidth: side - 16, listHeight: by + side - 8 - roundTop - 64,
          itemHeight: 70, rowHeight: 70, cellHeight: 68, icon: 44, pad: 0, gap: 2,
          titleX: bx + 8, titleY: by + 8 }
      : { top: bar === null ? 24 : 96, listTop: bar === null ? 96 : 168,
          editX: 400, listX: 24, listWidth: 432, listHeight: 456 - (bar === null ? 96 : 168),
          itemHeight: 84, rowHeight: 96, cellHeight: 94, icon: 48, pad: undefined, gap: undefined,
          titleX: 24, titleY: 40 };
    if (bar === null) Text({ parent: root, text: p.title || 'Lume',
      style: { x: geo.titleX, y: geo.titleY } });
    Button({ parent: root, title: function () { return editing() ? 'done' : 'edit'; },
      style: { x: geo.editX, y: geo.top, width: 56, height: 56 },
      onPress: function () { setEditing(!editing()); } });
    var rows = [];
    for (var i = 0; i < apps.length; i += columns) rows.push(apps.slice(i, i + columns));
    var list = List({ parent: root,
      style: { x: geo.listX, y: geo.listTop, width: geo.listWidth, height: geo.listHeight,
        background: '#000000', scrollbar: 'auto' },
      items: rows, itemHeight: geo.itemHeight, overscan: 1,
      renderItem: function (row) {
        var rowStyle = { display: 'flex', flexDirection: 'row',
          justifyContent: 'space-evenly', width: '100%', height: geo.rowHeight, scroll: 'none' };
        if (round) { rowStyle.padding = geo.pad; rowStyle.gap = geo.gap; }
        return View({ style: rowStyle }, row.map(function (app) {
          var cellStyle = { display: 'flex', flexDirection: 'column',
            alignItems: 'center', width: Math.floor(geo.listWidth / columns), height: geo.cellHeight, scroll: 'none',
            opacity: function () { return launching() === app.id ? 0.55 : 1; } };
          if (round) { cellStyle.padding = geo.pad; cellStyle.gap = geo.gap; }
          var glyph = String(app.icon || app.glyph || app.label || '').slice(0, 1);
          return View({ style: cellStyle, onPress: function () {
            if (editing()) return;
            launching.set(app.id);
            /* Default to a real runtime switch; a host callback overrides. */
            if (p.onLaunch) p.onLaunch(app.id);
            else if (lume.apps && typeof lume.apps.launch === 'function') lume.apps.launch(app.id);
          } }, [
            Canvas({ width: geo.icon, height: geo.icon,
              style: round ? { scroll: 'none' } : { borderRadius: 24 },
              onDraw: function (c) {
                c.clear();
                if (round) {
                  /* r200 launcher_grid badge: filled circle + token-colour ring
                   * + crisp centred white glyph. app.ring is a token colour. */
                  var r = geo.icon / 2;
                  c.fillCircle(r, r, r - 2, app.color || '#1F2C3D');
                  c.circle(r, r, r - 3, app.ring || '#40D8B0', 2);
                  c.text(r - 5, r - 7, glyph, '#F2F7FB');
                } else {
                  c.fillColor(app.color || '#385CA5'); c.fillRect(2, 2, 44, 44);
                  c.text(17, 18, glyph, '#FFFFFF');
                }
              } }),
            Text({ text: app.label || app.id || '', style: {} }),
          ]);
        }));
      },
    });
    var edge = EdgeNavigation({ parent: root, indicator: p.indicator,
      onBack: function () { if (editing()) { setEditing(false); return true; } return p.onBack ? p.onBack() : false; },
      onPageSwipe: p.onPageSwipe });
    cleanups[root] = function () { if (bar !== null) dispose(bar); dispose(edge); };
    return root;
  }
  /* r336: composable view layer over the prelude's virtualised List().
   * Adds sections with sticky headers, centered empty state, and debounced
   * onEndReached pagination while delegating all windowing, spacer sizing,
   * overscan clamping and removal-ack queuing to List() itself.
   *
   * Row encoding: sections are flattened into uniform-height entries
   * ({ kind: 'header', sectionIndex, title, key } or
   *  { kind: 'item', sectionIndex, item, index }) where `index` is the global
   * data index across sections (headers excluded). Because List() lays every
   * row at ATTR_Y = i * itemHeight with ATTR_HEIGHT = itemHeight, section
   * headers share itemHeight with data rows.
   *
   * Scroll interception: List() installs its scroll handler on
   * __scrollHandlers[listId] (prelude.js:1452, 1569). ListView wraps that
   * handler (same idiom as examples/inbox_swipe/app.js:146-152) and aliases
   * __scrollHandlers[root] so scroll events targeting either node drive
   * sticky header updates, onScroll and onEndReached. */
  function ListView(p) {
    p = p || {};
    if (typeof p.renderItem !== 'function') throw new TypeError('lume: ListView needs renderItem');
    callback('ListView renderHeader', p.renderHeader);
    callback('ListView onEndReached', p.onEndReached);
    callback('ListView onScroll', p.onScroll);
    var itemHeight = p.itemHeight;
    if (typeof itemHeight !== 'number' || !isFinite(itemHeight) ||
        Math.floor(itemHeight) !== itemHeight || itemHeight < 1)
      throw new RangeError('lume: ListView itemHeight must be a positive integer');
    var style = p.style || {};
    var viewport = style.height;
    if (typeof viewport !== 'number' || !isFinite(viewport) ||
        Math.floor(viewport) !== viewport || viewport < 1)
      throw new RangeError('lume: ListView needs pixel style.height');
    if (p.overscan !== undefined) {
      if (typeof p.overscan !== 'number' || !isFinite(p.overscan) ||
          Math.floor(p.overscan) !== p.overscan || p.overscan < 0 || p.overscan > 20)
        throw new RangeError('lume: ListView overscan must be 0..20');
    }
    var hasSections = p.sections !== undefined, hasItems = p.items !== undefined;
    if (!hasSections && !hasItems) throw new TypeError('lume: ListView needs sections or items');
    if (hasSections && hasItems) throw new TypeError('lume: ListView accepts either sections or items, not both');
    if (hasSections && typeof p.sections !== 'function' && !Array.isArray(p.sections))
      throw new TypeError('lume: ListView sections must be an array or a signal function');
    if (hasItems && typeof p.items !== 'function' && !Array.isArray(p.items))
      throw new TypeError('lume: ListView items must be an array or a signal function');
    var emptyProp = p.emptyText === undefined ? 'NO ITEMS' : p.emptyText;
    if (typeof emptyProp !== 'string' && typeof emptyProp !== 'function')
      throw new TypeError('lume: ListView emptyText must be a string or a signal function');
    var threshold = p.endReachedThresholdPx === undefined ? itemHeight * 3 : p.endReachedThresholdPx;
    if (typeof threshold !== 'number' || !isFinite(threshold) || threshold < 0)
      throw new RangeError('lume: ListView endReachedThresholdPx must be >= 0');

    var innerWidth = style.width !== undefined ? style.width : '100%';
    var rootStyle = {}, k;
    for (k in style) {
      if (k !== 'scrollbar') rootStyle[k] = style[k];
    }
    rootStyle.padding = 0;
    rootStyle.gap = 0;
    rootStyle.scroll = 'none';

    var listStyle = {
      x: 0, y: 0, width: innerWidth, height: viewport,
      padding: 0, gap: 0, borderWidth: 0,
      borderRadius: style.borderRadius !== undefined ? style.borderRadius : 0
    };
    if (style.background !== undefined) listStyle.background = style.background;
    if (style.scrollbar !== undefined) listStyle.scrollbar = style.scrollbar;

    function readFlat() {
      var rows = [], headers = [], itemCount = 0;
      if (hasSections) {
        var secs = typeof p.sections === 'function' ? p.sections() : p.sections;
        if (!Array.isArray(secs)) throw new TypeError('lume: ListView sections must be an array');
        var secLists = [];
        for (var s = 0; s < secs.length; s++) {
          var sec = secs[s];
          if (!sec || typeof sec !== 'object' || Array.isArray(sec))
            throw new TypeError('lume: ListView section must be an object');
          var arr = typeof sec.items === 'function' ? sec.items() : sec.items;
          if (!Array.isArray(arr)) throw new TypeError('lume: ListView section items must be an array');
          var title = sec.title === undefined ? undefined :
            String(typeof sec.title === 'function' ? sec.title() : sec.title);
          secLists.push({ key: sec.key, title: title, items: arr, sectionIndex: s });
          itemCount += arr.length;
        }
        if (itemCount > 0) {
          var globalIdx = 0;
          for (var i = 0; i < secLists.length; i++) {
            var entry = secLists[i];
            if (entry.title !== undefined) {
              var rowIdx = rows.length;
              headers.push({ rowIndex: rowIdx, y: rowIdx * itemHeight, title: entry.title, sectionIndex: entry.sectionIndex });
              rows.push({ kind: 'header', sectionIndex: entry.sectionIndex, title: entry.title, key: entry.key });
            }
            for (var j = 0; j < entry.items.length; j++) {
              rows.push({ kind: 'item', sectionIndex: entry.sectionIndex, item: entry.items[j], index: globalIdx++ });
            }
          }
        }
      } else {
        var flat = typeof p.items === 'function' ? p.items() : p.items;
        if (!Array.isArray(flat)) throw new TypeError('lume: ListView items must be an array');
        itemCount = flat.length;
        for (var idx = 0; idx < flat.length; idx++) {
          rows.push({ kind: 'item', sectionIndex: 0, item: flat[idx], index: idx });
        }
      }
      return { rows: rows, headers: headers, itemCount: itemCount, rowCount: rows.length };
    }

    var dividerY = Math.max(0, itemHeight - 1);
    var headerTextH = Math.max(16, Math.min(24, itemHeight - 4));
    var headerTextY = Math.max(0, Math.floor((dividerY - headerTextH) / 2));
    var headerTextW = typeof innerWidth === 'number' ? Math.max(16, innerWidth - 24) : '100%';

    function defaultHeader(title) {
      return View({ style: {
        width: innerWidth, height: itemHeight,
        background: color('surfaceAlt', '#1C3449'),
        padding: 0, gap: 0, borderRadius: 0
      } }, [
        Text({ text: title, style: {
          x: 12, y: headerTextY, width: headerTextW, height: headerTextH,
          fontSize: 14, color: color('accent', '#40D8B0'), scroll: 'none'
        } }),
        View({ style: {
          x: 0, y: dividerY, width: innerWidth, height: 1,
          background: color('textDim', '#2A4056'),
          padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
        } })
      ]);
    }

    var root = View({ parent: p.parent, style: rootStyle }, []);
    var listId = List({
      parent: root,
      style: listStyle,
      itemHeight: itemHeight,
      overscan: p.overscan,
      items: function () { return readFlat().rows; },
      renderItem: function (row) {
        if (row.kind === 'header') {
          return p.renderHeader ? p.renderHeader(row.title, row.sectionIndex) : defaultHeader(row.title);
        }
        return p.renderItem(row.item, row.index);
      }
    });

    var listScroll = (typeof __scrollHandlers === 'object' && typeof __scrollHandlers[listId] === 'function')
      ? __scrollHandlers[listId] : null;

    var stickyText = Text({ text: '', style: {
      x: 12, y: headerTextY, width: headerTextW, height: headerTextH,
      fontSize: 14, color: color('accent', '#40D8B0'), scroll: 'none'
    } });
    var stickyDivider = View({ style: {
      x: 0, y: dividerY, width: innerWidth, height: 1,
      background: color('textDim', '#2A4056'),
      padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
    } });
    var stickyBar = View({ parent: root, visible: false, style: {
      position: 'absolute', x: 0, y: 0, width: innerWidth, height: itemHeight,
      background: color('surfaceAlt', '#1C3449'),
      padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
    } }, [stickyText, stickyDivider]);

    var emptyH = 28;
    var emptyY = Math.max(0, Math.floor((viewport - emptyH) / 2));
    var emptyNode = Text({
      parent: root,
      visible: false,
      text: typeof emptyProp === 'function' ? emptyProp : String(emptyProp),
      style: {
        position: 'absolute', x: 0, y: emptyY, width: innerWidth, height: emptyH,
        fontSize: 16, color: color('textDim', '#9EB3C6'),
        textAlign: 'center', scroll: 'none'
      }
    });

    var state = {
      rows: [], headers: [], itemCount: 0, rowCount: 0,
      scrollY: 0, endFired: false
    };
    var stickyVisible = false, stickyTitle = '', stickyY = 0;
    var emptyVisible = false;
    var initialized = false;

    function updateSticky() {
      var headers = state.headers;
      if (!headers.length || state.itemCount === 0 || state.scrollY <= 0) {
        if (stickyVisible) {
          stickyVisible = false;
          lume.setAttr(stickyBar, 5, 0);
        }
        return;
      }
      var active = null, nextH = null;
      for (var i = 0; i < headers.length; i++) {
        if (headers[i].y <= state.scrollY) active = headers[i];
        else { nextH = headers[i]; break; }
      }
      if (!active) {
        if (stickyVisible) {
          stickyVisible = false;
          lume.setAttr(stickyBar, 5, 0);
        }
        return;
      }
      var nextY = 0;
      if (nextH && nextH.y - state.scrollY < itemHeight) {
        nextY = (nextH.y - state.scrollY) - itemHeight;
      }
      if (!stickyVisible) {
        stickyVisible = true;
        lume.setAttr(stickyBar, 5, 1);
      }
      if (active.title !== stickyTitle) {
        stickyTitle = active.title;
        lume.setAttr(stickyText, 0, stickyTitle);
      }
      if (nextY !== stickyY) {
        stickyY = nextY;
        lume.setAttr(stickyBar, 19, stickyY);
      }
    }

    function updateEmpty() {
      var isEmpty = state.itemCount === 0;
      if (isEmpty !== emptyVisible) {
        emptyVisible = isEmpty;
        lume.setAttr(emptyNode, 5, isEmpty ? 1 : 0);
      }
    }

    function checkEndReached(offset) {
      if (!p.onEndReached) return;
      if (state.itemCount === 0 || state.rowCount === 0) return;
      var contentHeight = state.rowCount * itemHeight;
      var triggerY = contentHeight - viewport - threshold;
      if (offset >= triggerY && !state.endFired) {
        state.endFired = true;
        p.onEndReached();
      }
    }

    function onListScroll(rawOffset) {
      var maxScroll = Math.max(0, state.rowCount * itemHeight - viewport);
      var y = rawOffset < 0 ? 0 : (rawOffset > maxScroll ? maxScroll : rawOffset);
      state.scrollY = y;
      if (listScroll) listScroll(y);
      updateSticky();
      if (p.onScroll) p.onScroll(y);
      checkEndReached(y);
    }

    if (typeof __scrollHandlers === 'object') {
      __scrollHandlers[listId] = onListScroll;
      __scrollHandlers[root] = onListScroll;
    }

    __ownedEffects[root] = __ownedEffects[root] || [];
    __ownedEffects[root].push(effect(function () {
      var next = readFlat();
      var lengthChanged = initialized &&
        (next.rowCount !== state.rowCount || next.itemCount !== state.itemCount);
      state.rows = next.rows;
      state.headers = next.headers;
      state.itemCount = next.itemCount;
      state.rowCount = next.rowCount;
      if (lengthChanged) {
        state.endFired = false;
        var prevY = state.scrollY;
        var maxScroll = Math.max(0, state.rowCount * itemHeight - viewport);
        var nextY = prevY > maxScroll ? maxScroll : prevY;
        state.scrollY = nextY;
        if (nextY > 0) {
          if (listScroll) listScroll(nextY);
          lume.setAttr(listId, 22, nextY);
        } else {
          lume.setAttr(listId, 22, 0);
        }
        if (p.onScroll && nextY !== prevY) p.onScroll(nextY);
      }
      initialized = true;
      updateEmpty();
      updateSticky();
    }));

    cleanups[root] = function () { lume.removeChild(root); };
    return root;
  }
  /* r349: Inline status indicators (Badge and Pill). Pure View + Text over
   * existing prelude theme tokens -- zero Canvas budget, zero module-level
   * singletons, zero firmware/bridge changes. Neither component needs
   * safeInsets (inline placement) or a cleanups[] dispose hook (prelude's
   * __ownedEffects cleans up color/text bindings on removeChild). */
  var BADGE_TONES = {
    accent:  ['accent',  '#40D8B0'],
    danger:  ['danger',  '#FF6B79'],
    success: ['success', '#40D8B0'],
    neutral: ['textDim', '#9EB3C6'],
    info:    ['text',    '#F2F7FB']
  };
  var PILL_SIZES = {
    sm: { height: 20, fontSize: 14, padX: 8,  dot: 6, gap: 5 },
    md: { height: 24, fontSize: 14, padX: 10, dot: 6, gap: 6 },
    lg: { height: 32, fontSize: 20, padX: 12, dot: 8, gap: 8 }
  };
  function badgeToneName(tone, fallback) {
    var name = typeof tone === 'function' ? tone() : tone;
    return (typeof name === 'string' && Object.prototype.hasOwnProperty.call(BADGE_TONES, name)) ? name : fallback;
  }
  function badgeToneHex(tone, fallback) {
    var entry = BADGE_TONES[badgeToneName(tone, fallback)];
    var cols = lume.theme.get().colors || {};
    return cols[entry[0]] || entry[1];
  }
  function badgeInverseHex() {
    var cols = lume.theme.get().colors || {};
    return cols.bg || '#07111D';
  }
  function badgeMixHex(fg, bg, alpha) {
    var f = parseInt(fg.slice(1), 16), b = parseInt(bg.slice(1), 16);
    var r = Math.round(((f >> 16) & 255) * alpha + ((b >> 16) & 255) * (1 - alpha));
    var g = Math.round(((f >> 8) & 255) * alpha + ((b >> 8) & 255) * (1 - alpha));
    var bl = Math.round((f & 255) * alpha + (b & 255) * (1 - alpha));
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1).toUpperCase();
  }
  function badgeSoftBgHex(tone, fallback) {
    var cols = lume.theme.get().colors || {};
    var base = cols.surfaceAlt || cols.surface || '#1C3449';
    return badgeMixHex(badgeToneHex(tone, fallback), base, 0.22);
  }
  function formatBadgeValue(v, max) {
    if (v === undefined || v === null) return '';
    if (typeof v === 'number') {
      if (!isFinite(v)) return '';
      var n = Math.floor(v);
      return n > max ? (max + '+') : String(n);
    }
    return String(v);
  }
  function truncatePillText(raw, maxChars) {
    var s = String(raw);
    return s.length > maxChars ? (s.slice(0, maxChars) + '..') : s;
  }
  function Badge(p) {
    p = (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
    var isDot = p.dot === true || p.value === undefined || p.value === null;
    var max = (typeof p.max === 'number' && isFinite(p.max) && p.max >= 0) ? Math.floor(p.max) : 99;
    var defSize = isDot ? 8 : 20;
    var size = (typeof p.size === 'number' && isFinite(p.size) && p.size >= 1 && p.size <= 480)
      ? Math.round(p.size) : defSize;
    var vis = p.visible === false ? 0 : 1;
    var bgFn = function () { return badgeToneHex(p.tone, 'accent'); };
    var fgFn = function () { return badgeInverseHex(); };
    var style = isDot ? {
      width: size, height: size, borderRadius: 999,
      padding: 0, gap: 0, background: bgFn, scroll: 'none'
    } : {
      width: 'auto', minWidth: size, height: size, borderRadius: 999,
      padding: 0, paddingLeft: 5, paddingRight: 5, gap: 0,
      display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      background: bgFn, scroll: 'none'
    };
    if (p.anchor && typeof p.anchor === 'object' && !Array.isArray(p.anchor) &&
        typeof p.anchor.x === 'number' && isFinite(p.anchor.x) &&
        typeof p.anchor.y === 'number' && isFinite(p.anchor.y)) {
      style.position = 'absolute';
      style.x = Math.max(0, Math.round(p.anchor.x));
      style.y = Math.max(0, Math.round(p.anchor.y));
    }
    Object.keys(p.style || {}).forEach(function (key) { style[key] = p.style[key]; });
    var children = [];
    if (!isDot) {
      var labelVal = typeof p.value === 'function'
        ? function () { return formatBadgeValue(p.value(), max); }
        : formatBadgeValue(p.value, max);
      children.push(Text({
        text: labelVal,
        style: { fontSize: 14, color: fgFn, textAlign: 'center', scroll: 'none' }
      }));
    }
    return View({ parent: p.parent, visible: vis, style: style }, children);
  }
  function Pill(p) {
    p = (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
    var textIsFn = typeof p.text === 'function';
    if (!textIsFn && (typeof p.text !== 'string' || !p.text.length))
      throw new TypeError('lume: Pill text must be a non-empty string');
    var fill = p.fill === 'solid' ? 'solid' : 'soft';
    var szKey = (typeof p.size === 'string' && Object.prototype.hasOwnProperty.call(PILL_SIZES, p.size))
      ? p.size : 'md';
    var sz = PILL_SIZES[szKey];
    var maxChars = (typeof p.maxChars === 'number' && isFinite(p.maxChars) && p.maxChars >= 1)
      ? Math.floor(p.maxChars) : 16;
    var hasDot = p.icon === 'dot';
    var bgFn = fill === 'solid'
      ? function () { return badgeToneHex(p.tone, 'neutral'); }
      : function () { return badgeSoftBgHex(p.tone, 'neutral'); };
    var fgFn = fill === 'solid'
      ? function () { return badgeInverseHex(); }
      : function () { return badgeToneHex(p.tone, 'neutral'); };
    var style = {
      width: 'auto', height: sz.height, borderRadius: 999,
      padding: 0, paddingLeft: sz.padX, paddingRight: sz.padX,
      gap: hasDot ? sz.gap : 0,
      display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      background: bgFn, scroll: 'none'
    };
    Object.keys(p.style || {}).forEach(function (key) { style[key] = p.style[key]; });
    var children = [];
    if (hasDot) {
      children.push(View({
        style: { width: sz.dot, height: sz.dot, borderRadius: 999,
          padding: 0, gap: 0, background: fgFn, scroll: 'none' }
      }, []));
    }
    var labelVal = textIsFn
      ? function () { return truncatePillText(p.text(), maxChars); }
      : truncatePillText(p.text, maxChars);
    children.push(Text({
      text: labelVal,
      style: { fontSize: sz.fontSize, color: fgFn, scroll: 'none' }
    }));
    return View({ parent: p.parent, style: style }, children);
  }
  /* r351: Skeleton loading placeholder. Pure View blocks with zero Canvas
   * budget, zero bridge/prelude changes, single shared interval timer per
   * instance (0 timers when shimmerMs === 0), reactive 8% textDim-over-surface
   * base color, shell.dispose(root) cleanup, and existing onPause teardown. */
  function skeletonIsHex(v) {
    return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
  }
  function skeletonMixHex(fg, bg, alpha) {
    var f = parseInt(fg.slice(1), 16), b = parseInt(bg.slice(1), 16);
    var r = Math.round(((f >> 16) & 255) * alpha + ((b >> 16) & 255) * (1 - alpha));
    var g = Math.round(((f >> 8) & 255) * alpha + ((b >> 8) & 255) * (1 - alpha));
    var bl = Math.round((f & 255) * alpha + (b & 255) * (1 - alpha));
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1).toUpperCase();
  }
  function skeletonHighlightHex(baseHex, isCustomColor) {
    if (!isCustomColor) {
      var cols = lume.theme.get().colors || {};
      var fg = skeletonIsHex(cols.textDim) ? cols.textDim : '#9EB3C6';
      var bg = skeletonIsHex(cols.surface) ? cols.surface : '#132435';
      return skeletonMixHex(fg, bg, 0.22);
    }
    var n = parseInt(baseHex.slice(1), 16);
    var lum = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
    return skeletonMixHex(lum > 200 ? '#000000' : '#FFFFFF', baseHex, 0.20);
  }
  function disposeSkeleton(entry) {
    if (!entry || entry.closed) return;
    entry.closed = true;
    var idx = skeletons.indexOf(entry);
    if (idx >= 0) skeletons.splice(idx, 1);
    if (entry.timer) {
      lume.system.clearInterval(entry.timer);
      entry.timer = 0;
    }
    if (entry.eff && !entry.eff.dead) {
      entry.eff.dead = true;
      if (Array.isArray(entry.eff._deps)) {
        for (var d = 0; d < entry.eff._deps.length; d++) {
          var subs = entry.eff._deps[d]._subs;
          if (Array.isArray(subs)) {
            var k = subs.indexOf(entry.eff);
            if (k >= 0) subs.splice(k, 1);
          }
        }
        entry.eff._deps = [];
      }
    }
    delete cleanups[entry.root];
    lume.removeChild(entry.root);
  }
  function skeletonNormalizeSpec(raw) {
    var s = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    var variant = (s.variant === 'rect' || s.variant === 'circle' || s.variant === 'text') ? s.variant : 'text';
    var w;
    if (typeof s.width === 'number' && isFinite(s.width) && s.width >= 0) {
      w = Math.round(s.width);
    } else if (typeof s.width === 'string' && /^(100|[0-9]?[0-9])%$/.test(s.width)) {
      w = s.width;
    } else {
      w = variant === 'circle' ? 48 : '100%';
    }
    var circleDim = typeof w === 'number' ? w : 48;
    var h;
    if (typeof s.height === 'number' && isFinite(s.height) && s.height >= 0) {
      h = Math.round(s.height);
    } else {
      h = variant === 'rect' ? 96 : (variant === 'circle' ? circleDim : 14);
    }
    var r;
    if (typeof s.radius === 'number' && isFinite(s.radius) && s.radius >= 0) {
      r = Math.round(s.radius);
    } else {
      r = variant === 'rect' ? 12 : (variant === 'circle' ? Math.floor(circleDim / 2) : 4);
    }
    return { variant: variant, width: w, height: h, radius: r };
  }
  function Skeleton(p) {
    p = (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
    var preset = (p.preset === 'lines' || p.preset === 'card' || p.preset === 'avatar' || p.preset === 'custom')
      ? p.preset : 'lines';
    var gap = (typeof p.gap === 'number' && isFinite(p.gap) && p.gap >= 0) ? Math.round(p.gap) : 8;
    var shimmerMs;
    if (p.shimmerMs === undefined) shimmerMs = 1200;
    else if (typeof p.shimmerMs === 'number' && isFinite(p.shimmerMs) && p.shimmerMs > 0) shimmerMs = Math.round(p.shimmerMs);
    else shimmerMs = 0;
    var shimmerCount = (typeof p.shimmerCount === 'number' && isFinite(p.shimmerCount) && p.shimmerCount > 0)
      ? Math.max(1, Math.round(p.shimmerCount)) : 0;

    var fixedHex = skeletonIsHex(p.color) ? p.color.toUpperCase() : null;
    var tokenColor = (!fixedHex && typeof p.color === 'string' && p.color.length > 0 && p.color.charAt(0) !== '#')
      ? p.color : null;

    function resolveBase() {
      if (fixedHex) return { hex: fixedHex, custom: true };
      var cols = lume.theme.get().colors || {};
      if (tokenColor && skeletonIsHex(cols[tokenColor])) {
        return { hex: cols[tokenColor].toUpperCase(), custom: true };
      }
      var fg = skeletonIsHex(cols.textDim) ? cols.textDim : '#9EB3C6';
      var bg = skeletonIsHex(cols.surface) ? cols.surface : '#132435';
      return { hex: skeletonMixHex(fg, bg, 0.08), custom: false };
    }

    var initial = resolveBase();
    var blocks = [];
    function makeBlock(spec) {
      var n = skeletonNormalizeSpec(spec);
      var id = View({
        style: {
          width: n.width,
          height: n.height,
          borderRadius: n.radius,
          background: initial.hex,
          padding: 0,
          gap: 0,
          scroll: 'none'
        }
      }, []);
      blocks.push(id);
      return id;
    }

    var defaultLines = [
      { variant: 'text', width: '100%', height: 14, radius: 4 },
      { variant: 'text', width: '100%', height: 14, radius: 4 },
      { variant: 'text', width: '60%', height: 14, radius: 4 }
    ];

    var children = [];
    var isAvatar = preset === 'avatar';
    if (preset === 'lines') {
      for (var li = 0; li < defaultLines.length; li++) children.push(makeBlock(defaultLines[li]));
    } else if (preset === 'card') {
      children.push(makeBlock({ variant: 'rect', width: '100%', height: 96, radius: 12 }));
      for (var ci = 0; ci < defaultLines.length; ci++) children.push(makeBlock(defaultLines[ci]));
    } else if (preset === 'avatar') {
      children.push(makeBlock({ variant: 'circle', width: 48, height: 48, radius: 24 }));
      var colKids = [];
      for (var ai = 0; ai < defaultLines.length; ai++) colKids.push(makeBlock(defaultLines[ai]));
      children.push(View({
        style: {
          display: 'flex',
          flexDirection: 'column',
          flexGrow: 1,
          padding: 0,
          gap: gap,
          borderRadius: 0,
          scroll: 'none'
        }
      }, colKids));
    } else {
      var list = Array.isArray(p.items) ? p.items : defaultLines;
      for (var ui = 0; ui < list.length; ui++) children.push(makeBlock(list[ui]));
    }

    var rootStyle = {
      display: 'flex',
      flexDirection: isAvatar ? 'row' : 'column',
      width: '100%',
      padding: 0,
      gap: gap,
      borderRadius: 0,
      scroll: 'none'
    };
    if (isAvatar) rootStyle.alignItems = 'center';
    if (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) {
      Object.keys(p.style).forEach(function (key) { rootStyle[key] = p.style[key]; });
    }

    var root = View({ parent: p.parent, style: rootStyle }, children);
    var phase = signal(0);
    var lastVal = parseInt(initial.hex.slice(1), 16);
    var entry = { root: root, timer: 0, eff: null, closed: false };

    if (blocks.length > 0) {
      entry.eff = effect(function () {
        var base = resolveBase();
        var t = phase();
        if (entry.closed) return;
        var hex = t > 0 ? skeletonMixHex(skeletonHighlightHex(base.hex, base.custom), base.hex, t) : base.hex;
        var val = parseInt(hex.slice(1), 16);
        if (val !== lastVal) {
          lastVal = val;
          for (var bi = 0; bi < blocks.length; bi++) {
            lume.setAttr(blocks[bi], 1, val); /* ATTR_BG_COLOR = 1 */
          }
        }
      });
      if (typeof __ownedEffects === 'object' && __ownedEffects) {
        __ownedEffects[root] = __ownedEffects[root] || [];
        __ownedEffects[root].push(entry.eff);
      }
    }

    if (shimmerMs > 0 && blocks.length > 0) {
      var nowFn = (typeof lume._nowMs === 'function') ? lume._nowMs : function () { return Date.now(); };
      var startMs = nowFn();
      var stepMs = Math.max(16, Math.min(100, Math.floor(shimmerMs / 8)));
      entry.timer = lume.system.setInterval(function () {
        if (entry.closed) return;
        var elapsed = nowFn() - startMs;
        if (elapsed < 0) elapsed = 0;
        if (shimmerCount > 0 && elapsed >= shimmerCount * shimmerMs) {
          if (entry.timer) {
            lume.system.clearInterval(entry.timer);
            entry.timer = 0;
          }
          phase.set(0);
          return;
        }
        var u = (elapsed % shimmerMs) / shimmerMs;
        var wave = 0.5 - 0.5 * Math.cos(u * 2 * Math.PI);
        phase.set(wave);
      }, stepMs);
    }

    skeletons.push(entry);
    cleanups[root] = function () { disposeSkeleton(entry); };
    return root;
  }
  var STACK_JUSTIFY = ['start', 'end', 'center', 'space-between', 'space-around', 'space-evenly'];
  var STACK_ALIGN = ['start', 'end', 'center', 'stretch'];
  var STACK_PAD_SIDES = ['top', 'right', 'bottom', 'left'];
  var STACK_PAD_KEYS = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'];
  function stackDirection(v) {
    if (v !== 'row' && v !== 'column') {
      throw new TypeError('lume: Stack direction "' + String(v) + '" is invalid; expected row or column');
    }
    return v;
  }
  function stackFlowCode(dir, wrap) {
    if (wrap === 'wrap' && dir === 'column') {
      throw new RangeError('lume: Stack wrap is only supported on row direction');
    }
    if (dir === 'row') return wrap === 'wrap' ? 2 : 0;
    return 1;
  }
  function stackThemeGap() {
    var s = lume.theme.get().spacing;
    return (typeof s === 'number' && isFinite(s) && s >= 0 && Math.floor(s) === s) ? s : 12;
  }
  function stackCollectChildren(input, out) {
    if (input === undefined || input === null || input === false) return;
    if (Array.isArray(input)) {
      for (var i = 0; i < input.length; i++) stackCollectChildren(input[i], out);
      return;
    }
    if (typeof input === 'number' && isFinite(input) && Math.floor(input) === input && input >= 0) {
      out.push(input);
      return;
    }
    throw new TypeError('lume: Stack children must be node ids, arrays, null or false; got ' + String(input));
  }
  function Stack(props, children) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : {};
    var dirFn = typeof p.direction === 'function' ? p.direction : null;
    var initDir = dirFn ? stackDirection(dirFn()) : stackDirection(p.direction === undefined ? 'column' : p.direction);
    var wrap = p.wrap === undefined ? 'nowrap' : p.wrap;
    if (wrap !== 'nowrap' && wrap !== 'wrap') {
      throw new TypeError('lume: Stack wrap "' + String(wrap) + '" is invalid; expected nowrap or wrap');
    }
    var initFlow = stackFlowCode(initDir, wrap);
    var justify = p.justify === undefined ? 'start' : p.justify;
    if (typeof justify !== 'string' || STACK_JUSTIFY.indexOf(justify) < 0) {
      throw new TypeError('lume: Stack justify "' + String(justify) + '" is invalid; expected one of ' + STACK_JUSTIFY.join(', '));
    }
    var align = p.align === undefined ? 'stretch' : p.align;
    if (typeof align !== 'string' || STACK_ALIGN.indexOf(align) < 0) {
      throw new TypeError('lume: Stack align "' + String(align) + '" is invalid; expected one of ' + STACK_ALIGN.join(', '));
    }
    var hasExplicitGap = p.gap !== undefined;
    var initGap;
    if (hasExplicitGap) {
      if (typeof p.gap !== 'number' || !isFinite(p.gap) || p.gap < 0 || Math.floor(p.gap) !== p.gap) {
        throw new RangeError('lume: Stack gap must be a nonnegative integer');
      }
      initGap = p.gap;
    } else {
      initGap = stackThemeGap();
    }
    var style = {
      display: 'flex',
      flexDirection: initDir,
      justifyContent: justify,
      alignItems: align,
      gap: initGap
    };
    if (wrap === 'wrap') style.flexWrap = 'wrap';
    if (p.padding === undefined) {
      style.padding = 0;
    } else if (typeof p.padding === 'number') {
      if (!isFinite(p.padding) || p.padding < 0 || Math.floor(p.padding) !== p.padding) {
        throw new RangeError('lume: Stack padding must be a nonnegative integer');
      }
      style.padding = p.padding;
    } else if (p.padding !== null && typeof p.padding === 'object' && !Array.isArray(p.padding)) {
      style.padding = 0;
      for (var si = 0; si < STACK_PAD_SIDES.length; si++) {
        var side = STACK_PAD_SIDES[si];
        var sv = p.padding[side] === undefined ? 0 : p.padding[side];
        if (typeof sv !== 'number' || !isFinite(sv) || sv < 0 || Math.floor(sv) !== sv) {
          throw new RangeError('lume: Stack padding.' + side + ' must be a nonnegative integer');
        }
        style[STACK_PAD_KEYS[si]] = sv;
      }
    } else {
      throw new TypeError('lume: Stack padding must be a number or { top, right, bottom, left } object');
    }
    if (p.grow !== undefined) {
      if (typeof p.grow !== 'number' || !isFinite(p.grow) || Math.floor(p.grow) !== p.grow || p.grow < 0 || p.grow > 255) {
        throw new RangeError('lume: Stack grow must be an integer 0..255');
      }
      style.flexGrow = p.grow;
    }
    var flatChildren = [];
    stackCollectChildren(children, flatChildren);
    var userStyle = (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var userOverridesDir = false;
    var userOverridesGap = false;
    if (userStyle) {
      if (Object.prototype.hasOwnProperty.call(userStyle, 'flexDirection') && userStyle.flexDirection !== undefined) {
        userOverridesDir = true;
      }
      if (Object.prototype.hasOwnProperty.call(userStyle, 'gap') && userStyle.gap !== undefined) {
        userOverridesGap = true;
      }
      if (Object.prototype.hasOwnProperty.call(userStyle, 'padding') && userStyle.padding !== undefined) {
        delete style.paddingTop;
        delete style.paddingRight;
        delete style.paddingBottom;
        delete style.paddingLeft;
      }
      Object.keys(userStyle).forEach(function (key) { style[key] = userStyle[key]; });
    }
    var id = View({ parent: p.parent, style: style }, flatChildren);
    var trackDir = !!dirFn && !userOverridesDir;
    var trackGap = !hasExplicitGap && !userOverridesGap;
    if ((trackDir || trackGap) && typeof effect === 'function') {
      var lastFlow = initFlow;
      var lastGap = initGap;
      var eff = effect(function () {
        if (trackDir) {
          var nextFlow = stackFlowCode(stackDirection(dirFn()), wrap);
          if (nextFlow !== lastFlow) {
            lastFlow = nextFlow;
            lume.setAttr(id, 7, nextFlow); /* ATTR_FLEX_FLOW = 7 */
          }
        }
        if (trackGap) {
          var nextGap = stackThemeGap();
          if (nextGap !== lastGap) {
            lastGap = nextGap;
            lume.setAttr(id, 11, nextGap); /* ATTR_GAP = 11 */
          }
        }
      });
      if (typeof __ownedEffects === 'object' && __ownedEffects) {
        __ownedEffects[id] = __ownedEffects[id] || [];
        __ownedEffects[id].push(eff);
      }
    }
    var disposed = false;
    cleanups[id] = function () {
      if (disposed) return;
      disposed = true;
      for (var ci = 0; ci < flatChildren.length; ci++) {
        var cid = flatChildren[ci];
        if (cleanups[cid]) dispose(cid);
        else if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(cid);
      }
      if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(id);
      lume.removeChild(id);
    };
    return id;
  }
  function dividerInt(name, value, fallback, min, max) {
    var n = value === undefined ? fallback : value;
    if (typeof n !== 'number' || !isFinite(n) || Math.floor(n) !== n || n < min || (max !== undefined && n > max)) {
      throw new RangeError('lume: Divider ' + name + ' must be an integer ' +
        (max !== undefined ? (min + '..' + max) : ('>= ' + min)));
    }
    return n;
  }
  function dividerIsHex(s) {
    return typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s);
  }
  function dividerResolveColor(spec) {
    if (spec && spec.charAt(0) === '#') return spec.toUpperCase();
    var cols = lume.theme.get().colors || {};
    if (spec) {
      if (dividerIsHex(cols[spec])) return cols[spec].toUpperCase();
      if (typeof lume.theme.token === 'function') {
        var comp = lume.theme.token(spec);
        if (dividerIsHex(comp)) return comp.toUpperCase();
      }
    }
    return dividerIsHex(cols.textDim) ? cols.textDim.toUpperCase() : '#9EB3C6';
  }
  function Divider(props) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : {};
    var orientation = p.orientation === undefined ? 'horizontal' : p.orientation;
    if (orientation !== 'horizontal' && orientation !== 'vertical') {
      throw new TypeError('lume: Divider orientation must be horizontal or vertical');
    }
    var variant = p.variant === undefined ? 'solid' : p.variant;
    if (variant !== 'solid' && variant !== 'dashed' && variant !== 'inset') {
      throw new TypeError('lume: Divider variant must be solid, dashed or inset');
    }
    var hasLength = p.length !== undefined;
    var length = hasLength ? dividerInt('length', p.length, 0, 0) : undefined;
    var thickness = dividerInt('thickness', p.thickness, 1, 1, 8);
    var inset = dividerInt('inset', p.inset, 12, 0);
    var margin = dividerInt('margin', p.margin, 0, 0);
    var dash = dividerInt('dash', p.dash, 4, 1, 32);
    var dashGap = dividerInt('gap', p.gap, 4, 1, 32);
    var colorSpec = null;
    var isStaticHex = false;
    if (p.color !== undefined) {
      if (typeof p.color !== 'string' || !p.color.length) {
        throw new TypeError('lume: Divider color must be a non-empty string');
      }
      if (p.color.charAt(0) === '#') {
        if (!dividerIsHex(p.color)) {
          throw new TypeError('lume: Divider color hex must be #RRGGBB');
        }
        isStaticHex = true;
      }
      colorSpec = p.color;
    }

    var isHoriz = orientation === 'horizontal';
    var initialHex = dividerResolveColor(colorSpec);
    var userStyle = (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var spanVal = hasLength ? length : '100%';
    var crossTotal = thickness + margin * 2;

    var rootStyle;
    var childNodes = [];
    var painted = [];
    var root;
    var userOverridesBg = false;

    function mergeUserStyle(target) {
      if (!userStyle) return;
      if (Object.prototype.hasOwnProperty.call(userStyle, 'padding') && userStyle.padding !== undefined) {
        delete target.paddingTop;
        delete target.paddingRight;
        delete target.paddingBottom;
        delete target.paddingLeft;
      }
      Object.keys(userStyle).forEach(function (key) { target[key] = userStyle[key]; });
    }

    if (variant === 'solid' && margin === 0) {
      rootStyle = {
        width: isHoriz ? spanVal : thickness,
        height: isHoriz ? thickness : spanVal,
        background: initialHex,
        padding: 0,
        gap: 0,
        borderRadius: 0,
        scroll: 'none'
      };
      if (userStyle && Object.prototype.hasOwnProperty.call(userStyle, 'background') && userStyle.background !== undefined) {
        userOverridesBg = true;
      }
      mergeUserStyle(rootStyle);
      root = View({ parent: p.parent, style: rootStyle }, []);
      painted.push(root);
    } else if (variant === 'solid' || variant === 'inset') {
      var padInset = variant === 'inset' ? inset : 0;
      rootStyle = {
        display: 'flex',
        flexDirection: isHoriz ? 'row' : 'column',
        alignItems: 'center',
        width: isHoriz ? spanVal : crossTotal,
        height: isHoriz ? crossTotal : spanVal,
        padding: 0,
        gap: 0,
        borderRadius: 0,
        scroll: 'none'
      };
      if (isHoriz) {
        if (margin > 0) { rootStyle.paddingTop = margin; rootStyle.paddingBottom = margin; }
        if (variant === 'inset') { rootStyle.paddingLeft = padInset; rootStyle.paddingRight = padInset; }
      } else {
        if (margin > 0) { rootStyle.paddingLeft = margin; rootStyle.paddingRight = margin; }
        if (variant === 'inset') { rootStyle.paddingTop = padInset; rootStyle.paddingBottom = padInset; }
      }
      mergeUserStyle(rootStyle);
      var lineSpan = hasLength ? Math.max(0, length - padInset * 2) : '100%';
      var lineId = View({
        style: {
          width: isHoriz ? lineSpan : thickness,
          height: isHoriz ? thickness : lineSpan,
          background: initialHex,
          padding: 0,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, []);
      childNodes.push(lineId);
      painted.push(lineId);
      root = View({ parent: p.parent, style: rootStyle }, childNodes);
    } else {
      var axisKey = isHoriz ? 'width' : 'height';
      var effLen;
      if (hasLength) {
        effLen = length;
      } else if (userStyle && typeof userStyle[axisKey] === 'number' && isFinite(userStyle[axisKey]) && userStyle[axisKey] >= 0) {
        effLen = Math.floor(userStyle[axisKey]);
      } else if (p.parent && declared[p.parent] && typeof declared[p.parent][axisKey] === 'number' &&
                 isFinite(declared[p.parent][axisKey]) && declared[p.parent][axisKey] >= 0) {
        effLen = Math.floor(declared[p.parent][axisKey]);
      } else {
        var screen = typeof __lumeScreen === 'object' && __lumeScreen ? __lumeScreen : { w: 480, h: 480 };
        var sDim = isHoriz ? screen.w : screen.h;
        effLen = (typeof sDim === 'number' && isFinite(sDim) && sDim > 0) ? Math.floor(sDim) : 480;
      }
      var count = effLen > 0 ? Math.min(512, Math.ceil(effLen / (dash + dashGap))) : 0;
      for (var di = 0; di < count; di++) {
        var segId = View({
          style: {
            width: isHoriz ? dash : thickness,
            height: isHoriz ? thickness : dash,
            background: initialHex,
            padding: 0,
            gap: 0,
            borderRadius: 0,
            scroll: 'none'
          }
        }, []);
        childNodes.push(segId);
        painted.push(segId);
      }
      rootStyle = {
        display: 'flex',
        flexDirection: isHoriz ? 'row' : 'column',
        alignItems: 'center',
        width: isHoriz ? spanVal : crossTotal,
        height: isHoriz ? crossTotal : spanVal,
        padding: 0,
        gap: dashGap,
        borderRadius: 0,
        scroll: 'none'
      };
      if (margin > 0) {
        if (isHoriz) { rootStyle.paddingTop = margin; rootStyle.paddingBottom = margin; }
        else { rootStyle.paddingLeft = margin; rootStyle.paddingRight = margin; }
      }
      mergeUserStyle(rootStyle);
      root = View({ parent: p.parent, style: rootStyle }, childNodes);
    }

    var disposed = false;
    if (!isStaticHex && !userOverridesBg && painted.length > 0 && typeof effect === 'function') {
      var lastVal = parseInt(initialHex.slice(1), 16);
      var eff = effect(function () {
        var nextHex = dividerResolveColor(colorSpec);
        if (disposed) return;
        var nextVal = parseInt(nextHex.slice(1), 16);
        if (nextVal !== lastVal) {
          lastVal = nextVal;
          for (var pi = 0; pi < painted.length; pi++) {
            lume.setAttr(painted[pi], 1, nextVal); /* ATTR_BG_COLOR = 1 */
          }
        }
      });
      if (typeof __ownedEffects === 'object' && __ownedEffects) {
        __ownedEffects[root] = __ownedEffects[root] || [];
        __ownedEffects[root].push(eff);
      }
    }

    cleanups[root] = function () {
      if (disposed) return;
      disposed = true;
      for (var ci = 0; ci < childNodes.length; ci++) {
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[ci]);
      }
      if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
      lume.removeChild(root);
    };
    return root;
  }
  var BANNER_TONES = ['info', 'success', 'warning', 'danger'];
  var BANNER_FALLBACK = {
    surface: '#132435',
    surfaceAlt: '#1C3449',
    text: '#F2F7FB',
    textDim: '#9EB3C6',
    accent: '#40D8B0',
    success: '#40D8B0',
    danger: '#FF6B79'
  };
  var BANNER_X_PTS = [
    [17, 17], [20, 20], [23, 23], [26, 26], [29, 29],
    [29, 17], [26, 20], [20, 26], [17, 29]
  ];
  function bannerHex(val, fallback) {
    return (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val)) ? val.toUpperCase() : fallback;
  }
  function bannerMixHex(fg, bg, alpha) {
    var f = parseInt(fg.slice(1), 16), b = parseInt(bg.slice(1), 16);
    var r = Math.round(((f >> 16) & 255) * alpha + ((b >> 16) & 255) * (1 - alpha));
    var g = Math.round(((f >> 8) & 255) * alpha + ((b >> 8) & 255) * (1 - alpha));
    var bl = Math.round((f & 255) * alpha + (b & 255) * (1 - alpha));
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1).toUpperCase();
  }
  function bannerResolveColors(tone, hasTitle) {
    var themeObj = lume.theme.get();
    var cols = (themeObj && themeObj.colors) || {};
    var surface = bannerHex(cols.surface, BANNER_FALLBACK.surface);
    var surfaceAlt = bannerHex(cols.surfaceAlt, BANNER_FALLBACK.surfaceAlt);
    var text = bannerHex(cols.text, BANNER_FALLBACK.text);
    var textDim = bannerHex(cols.textDim, BANNER_FALLBACK.textDim);
    var accent = bannerHex(cols.accent, BANNER_FALLBACK.accent);
    var success = bannerHex(cols.success, BANNER_FALLBACK.success);
    var danger = bannerHex(cols.danger, BANNER_FALLBACK.danger);
    var bg, fg;
    if (tone === 'success') {
      fg = success;
      bg = bannerMixHex(fg, surface, 0.16);
    } else if (tone === 'warning') {
      /* Theme has no dedicated warning key; derive from accent (known simplification). */
      fg = accent;
      bg = bannerMixHex(fg, surface, 0.22);
    } else if (tone === 'danger') {
      fg = danger;
      bg = bannerMixHex(fg, surface, 0.16);
    } else {
      fg = accent;
      bg = surfaceAlt;
    }
    var msg = hasTitle ? textDim : text;
    return {
      bg: bg,
      bgVal: parseInt(bg.slice(1), 16),
      fg: fg,
      fgVal: parseInt(fg.slice(1), 16),
      title: text,
      titleVal: parseInt(text.slice(1), 16),
      msg: msg,
      msgVal: parseInt(msg.slice(1), 16),
      dim: textDim,
      dimVal: parseInt(textDim.slice(1), 16)
    };
  }
  function Banner(props) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : {};
    var tone = p.tone === undefined ? 'info' : p.tone;
    if (typeof tone !== 'string' || BANNER_TONES.indexOf(tone) < 0) {
      throw new TypeError('lume: Banner tone must be info, success, warning or danger');
    }
    if (p.title !== undefined && typeof p.title !== 'string') {
      throw new TypeError('lume: Banner title must be a string');
    }
    if (p.message !== undefined && typeof p.message !== 'string') {
      throw new TypeError('lume: Banner message must be a string');
    }
    var hasTitle = typeof p.title === 'string' && p.title.length > 0;
    var hasMessage = typeof p.message === 'string' && p.message.length > 0;
    if (!hasTitle && !hasMessage) {
      throw new TypeError('lume: Banner requires a non-empty title or message');
    }
    var actionSpec = null;
    if (p.action !== undefined && p.action !== null) {
      if (typeof p.action !== 'object' || Array.isArray(p.action)) {
        throw new TypeError('lume: Banner action must be an object with non-empty label and onPress function');
      }
      if (typeof p.action.label !== 'string' || p.action.label.length === 0) {
        throw new TypeError('lume: Banner action.label must be a non-empty string');
      }
      if (typeof p.action.onPress !== 'function') {
        throw new TypeError('lume: Banner action.onPress must be a function');
      }
      actionSpec = { label: p.action.label, onPress: p.action.onPress };
    }
    var dismissible = p.dismissible !== false;
    var onDismissCb = typeof p.onDismiss === 'function' ? p.onDismiss : null;
    var userStyle = (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;

    var themeObj = lume.theme.get();
    var themeRadius = themeObj ? themeObj.radius : undefined;
    var defaultRadius = (typeof themeRadius === 'number' && isFinite(themeRadius) &&
      themeRadius >= 0 && Math.floor(themeRadius) === themeRadius) ? Math.min(themeRadius, 12) : 12;
    var initial = bannerResolveColors(tone, hasTitle);

    var disposed = false;
    var dismissed = false;
    var childNodes = [];
    var rootChildren = [];

    var stripeId = View({
      style: {
        width: 4,
        height: (hasTitle && hasMessage) ? 40 : 28,
        background: initial.fg,
        borderRadius: 2,
        padding: 0,
        gap: 0,
        scroll: 'none'
      }
    }, []);
    childNodes.push(stripeId);
    rootChildren.push(stripeId);

    var textChildren = [];
    var titleId = 0;
    var messageId = 0;
    if (hasTitle) {
      titleId = Text({
        text: p.title,
        style: {
          width: '100%',
          height: 20,
          fontSize: 14,
          color: initial.title,
          longMode: 'dots',
          scroll: 'none'
        }
      });
      childNodes.push(titleId);
      textChildren.push(titleId);
    }
    if (hasMessage) {
      messageId = Text({
        text: p.message,
        style: {
          width: '100%',
          height: 'auto',
          fontSize: 14,
          color: initial.msg,
          longMode: 'wrap',
          scroll: 'none'
        }
      });
      childNodes.push(messageId);
      textChildren.push(messageId);
    }
    var contentColId = View({
      style: {
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        flexGrow: 1,
        padding: 0,
        gap: 2,
        borderRadius: 0,
        scroll: 'none'
      }
    }, textChildren);
    childNodes.push(contentColId);
    rootChildren.push(contentColId);

    var actionBtnId = 0;
    var actionTextId = 0;
    if (actionSpec) {
      var actionW = Math.max(48, Math.min(112, actionSpec.label.length * 10 + 18));
      actionTextId = Text({
        text: actionSpec.label,
        style: {
          fontSize: 14,
          color: initial.fg,
          textAlign: 'center',
          scroll: 'none'
        }
      });
      actionBtnId = View({
        style: {
          display: 'flex',
          flexDirection: 'row',
          justifyContent: 'center',
          alignItems: 'center',
          width: actionW,
          height: 48,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: initial.fg,
          padding: 0,
          gap: 0,
          scroll: 'none'
        },
        onPress: function () {
          if (disposed || dismissed) return;
          actionSpec.onPress();
        }
      }, [actionTextId]);
      childNodes.push(actionTextId);
      childNodes.push(actionBtnId);
      rootChildren.push(actionBtnId);
    }

    var root = 0;
    var dismissBtnId = 0;
    var dismissStrokes = [];
    if (dismissible) {
      for (var xi = 0; xi < BANNER_X_PTS.length; xi++) {
        var pt = BANNER_X_PTS[xi];
        var strokeId = View({
          style: {
            position: 'absolute',
            x: pt[0],
            y: pt[1],
            width: 3,
            height: 3,
            background: initial.dim,
            borderRadius: 1,
            padding: 0,
            gap: 0,
            scroll: 'none'
          }
        }, []);
        dismissStrokes.push(strokeId);
        childNodes.push(strokeId);
      }
      dismissBtnId = View({
        style: {
          width: 48,
          height: 48,
          borderRadius: 8,
          padding: 0,
          gap: 0,
          scroll: 'none'
        },
        onPress: function () {
          if (disposed || dismissed) return;
          dismissed = true;
          lume.setAttr(root, 3, 0);  /* ATTR_HEIGHT = 3 */
          lume.setAttr(root, 15, 0); /* ATTR_OPACITY = 15 */
          lume.setAttr(root, 5, 0);  /* ATTR_VISIBLE = 5 (LV_OBJ_FLAG_HIDDEN / display:none) */
          if (onDismissCb) onDismissCb();
        }
      }, dismissStrokes);
      childNodes.push(dismissBtnId);
      rootChildren.push(dismissBtnId);
    }

    var rootStyle = {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      width: '100%',
      height: 'auto',
      minHeight: 56,
      background: initial.bg,
      borderRadius: defaultRadius,
      padding: 0,
      paddingTop: 8,
      paddingRight: 8,
      paddingBottom: 8,
      paddingLeft: 10,
      gap: 8,
      scroll: 'none'
    };
    var userOverridesBg = false;
    if (userStyle) {
      if (Object.prototype.hasOwnProperty.call(userStyle, 'background') && userStyle.background !== undefined) {
        userOverridesBg = true;
      }
      if (Object.prototype.hasOwnProperty.call(userStyle, 'padding') && userStyle.padding !== undefined) {
        delete rootStyle.paddingTop;
        delete rootStyle.paddingRight;
        delete rootStyle.paddingBottom;
        delete rootStyle.paddingLeft;
      }
      Object.keys(userStyle).forEach(function (key) { rootStyle[key] = userStyle[key]; });
    }

    root = View({ parent: p.parent, style: rootStyle }, rootChildren);

    if (typeof effect === 'function') {
      var lastBg = initial.bgVal;
      var lastFg = initial.fgVal;
      var lastTitle = initial.titleVal;
      var lastMsg = initial.msgVal;
      var lastDim = initial.dimVal;
      var eff = effect(function () {
        var next = bannerResolveColors(tone, hasTitle);
        if (disposed) return;
        if (!userOverridesBg && next.bgVal !== lastBg) {
          lastBg = next.bgVal;
          lume.setAttr(root, 1, lastBg); /* ATTR_BG_COLOR = 1 */
        }
        if (next.fgVal !== lastFg) {
          lastFg = next.fgVal;
          lume.setAttr(stripeId, 1, lastFg);
          if (actionTextId) lume.setAttr(actionTextId, 58, lastFg); /* ATTR_TEXT_COLOR = 58 */
          if (actionBtnId) lume.setAttr(actionBtnId, 14, lastFg);   /* ATTR_BORDER_COLOR = 14 */
        }
        if (titleId && next.titleVal !== lastTitle) {
          lastTitle = next.titleVal;
          lume.setAttr(titleId, 58, lastTitle);
        }
        if (messageId && next.msgVal !== lastMsg) {
          lastMsg = next.msgVal;
          lume.setAttr(messageId, 58, lastMsg);
        }
        if (dismissStrokes.length && next.dimVal !== lastDim) {
          lastDim = next.dimVal;
          for (var si = 0; si < dismissStrokes.length; si++) {
            lume.setAttr(dismissStrokes[si], 1, lastDim);
          }
        }
      });
      if (typeof __ownedEffects === 'object' && __ownedEffects) {
        __ownedEffects[root] = __ownedEffects[root] || [];
        __ownedEffects[root].push(eff);
      }
    }

    cleanups[root] = function () {
      if (disposed) return;
      disposed = true;
      for (var ci = 0; ci < childNodes.length; ci++) {
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[ci]);
      }
      if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
      lume.removeChild(root);
    };
    return root;
  }

  /* r359: Avatar component (image / initials / presence dot). Pure View/Text
   * (+ optional Image), zero Canvas, zero timers, zero firmware/prelude
   * changes, single root-owned theme effect, shell.dispose(root) cleanup,
   * and shared lifecycle pause teardown. */
  var AVATAR_FALLBACK = {
    bg: '#07111D',
    surface: '#132435',
    surfaceAlt: '#1C3449',
    text: '#F2F7FB',
    textDim: '#9EB3C6',
    accent: '#40D8B0',
    danger: '#FF6B79',
    success: '#40D8B0'
  };
  var AVATAR_STATUSES = ['online', 'offline', 'busy', 'away'];
  function avatarIsHex(v) {
    return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
  }
  function avatarHex(v, fallback) {
    return avatarIsHex(v) ? v.toUpperCase() : fallback;
  }
  function avatarMixHex(fg, bg, alpha) {
    var f = parseInt(fg.slice(1), 16), b = parseInt(bg.slice(1), 16);
    var r = Math.round(((f >> 16) & 255) * alpha + ((b >> 16) & 255) * (1 - alpha));
    var g = Math.round(((f >> 8) & 255) * alpha + ((b >> 8) & 255) * (1 - alpha));
    var bl = Math.round((f & 255) * alpha + (b & 255) * (1 - alpha));
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1).toUpperCase();
  }
  function avatarResolveSize(raw) {
    if (raw === 'sm') return 32;
    if (raw === 'md') return 48;
    if (raw === 'lg') return 72;
    if (typeof raw === 'number') {
      if (!isFinite(raw) || raw <= 0) return 48;
      return Math.round(Math.max(24, Math.min(96, raw)));
    }
    return 48;
  }
  function avatarFontSize(px) {
    if (px < 40) return 14;
    if (px < 64) return 20;
    return 32;
  }
  function avatarDeriveInitials(initials, label) {
    if (typeof initials === 'string') {
      var clean = initials.trim();
      if (clean.length > 0) return clean.slice(0, 2).toUpperCase();
    }
    if (typeof label === 'string') {
      var trimmed = label.trim();
      if (trimmed.length > 0) {
        var words = trimmed.split(/\s+/);
        var out = '';
        for (var i = 0; i < words.length && out.length < 2; i++) {
          if (words[i].length > 0) out += words[i].charAt(0);
        }
        return out.toUpperCase();
      }
    }
    return '';
  }
  function avatarHashBucket(initials, label) {
    var seed = '';
    if (typeof initials === 'string' && initials.trim().length > 0) {
      seed = initials.trim().toUpperCase();
    } else if (typeof label === 'string' && label.trim().length > 0) {
      seed = label.trim().toUpperCase();
    }
    var sum = 0;
    for (var i = 0; i < seed.length; i++) {
      sum += seed.charCodeAt(i);
    }
    return sum % 5;
  }
  function avatarResolveColors(bucket, explicitHex, status) {
    var themeObj = lume.theme.get();
    var cols = (themeObj && themeObj.colors) || {};
    var bgBase = avatarHex(cols.bg, AVATAR_FALLBACK.bg);
    var surface = avatarHex(cols.surface, AVATAR_FALLBACK.surface);
    var surfaceAlt = avatarHex(cols.surfaceAlt, AVATAR_FALLBACK.surfaceAlt);
    var text = avatarHex(cols.text, AVATAR_FALLBACK.text);
    var textDim = avatarHex(cols.textDim, AVATAR_FALLBACK.textDim);
    var accent = avatarHex(cols.accent, AVATAR_FALLBACK.accent);
    var danger = avatarHex(cols.danger, AVATAR_FALLBACK.danger);
    var success = avatarHex(cols.success, AVATAR_FALLBACK.success);
    var fill;
    if (explicitHex) {
      fill = explicitHex;
    } else {
      var palette = [
        avatarMixHex(accent, surface, 0.32),
        avatarMixHex(danger, surface, 0.32),
        avatarMixHex(success, surfaceAlt, 0.50),
        surfaceAlt,
        avatarMixHex(textDim, surface, 0.28)
      ];
      fill = palette[bucket % palette.length];
    }
    var fg = text;
    if (explicitHex) {
      var n = parseInt(fill.slice(1), 16);
      var lum = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
      if (lum > 170) fg = bgBase;
    }
    var dot = '';
    if (status === 'online') dot = success;
    else if (status === 'busy') dot = danger;
    else if (status === 'away') dot = accent;
    else if (status === 'offline') dot = textDim;
    return {
      bg: fill,
      bgVal: parseInt(fill.slice(1), 16),
      fg: fg,
      fgVal: parseInt(fg.slice(1), 16),
      dot: dot,
      dotVal: dot ? parseInt(dot.slice(1), 16) : 0,
      ring: bgBase,
      ringVal: parseInt(bgBase.slice(1), 16)
    };
  }
  function avatarTryReadBinary(path) {
    var st = lume.storage;
    if (!st) return null;
    var readers = [st.Sd, st.Fs];
    for (var i = 0; i < readers.length; i++) {
      var fs = readers[i];
      if (!fs || typeof fs.readBinary !== 'function') continue;
      try {
        var buf = fs.readBinary(path);
        if (typeof ArrayBuffer === 'function' && buf instanceof ArrayBuffer && buf.byteLength > 0) {
          return buf;
        }
      } catch (e) {}
    }
    return null;
  }
  function disposeAvatar(entry) {
    if (!entry || entry.disposed) return;
    entry.disposed = true;
    var idx = avatars.indexOf(entry);
    if (idx >= 0) avatars.splice(idx, 1);
    if (entry.eff && !entry.eff.dead) {
      entry.eff.dead = true;
      if (Array.isArray(entry.eff._deps)) {
        for (var d = 0; d < entry.eff._deps.length; d++) {
          var subs = entry.eff._deps[d]._subs;
          if (Array.isArray(subs)) {
            var k = subs.indexOf(entry.eff);
            if (k >= 0) subs.splice(k, 1);
          }
        }
        entry.eff._deps = [];
      }
    }
    for (var ci = 0; ci < entry.childNodes.length; ci++) {
      if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(entry.childNodes[ci]);
    }
    if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(entry.root);
    delete cleanups[entry.root];
    lume.removeChild(entry.root);
  }
  function Avatar(props) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : {};
    var px = avatarResolveSize(p.size);
    var shape = p.shape === 'rounded' ? 'rounded' : 'circle';
    var radius = shape === 'rounded' ? Math.round(px * 0.28) : Math.floor(px / 2);
    var status = (typeof p.status === 'string' && AVATAR_STATUSES.indexOf(p.status) >= 0) ? p.status : null;
    var explicitHex = avatarIsHex(p.color) ? p.color.toUpperCase() : null;
    var srcStr = (typeof p.src === 'string' && p.src.trim().length > 0) ? p.src.trim() : '';
    var initialsText = avatarDeriveInitials(p.initials, p.label);
    var bucket = avatarHashBucket(p.initials, p.label);
    var userStyle = (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var initial = avatarResolveColors(bucket, explicitHex, status);

    var childNodes = [];
    var rootChildren = [];
    var imgId = 0;
    var textId = 0;
    var dotId = 0;

    if (srcStr && typeof Image === 'function') {
      var imgInput = avatarTryReadBinary(srcStr) || srcStr;
      var rawImg = -1;
      try {
        rawImg = Image({
          src: imgInput,
          style: {
            width: px,
            height: px,
            borderRadius: radius,
            scroll: 'none'
          }
        });
      } catch (e) {
        rawImg = -1;
      }
      if (typeof rawImg === 'number' && rawImg > 0) {
        imgId = rawImg;
        childNodes.push(imgId);
        rootChildren.push(imgId);
      }
    }

    if (!imgId && initialsText.length > 0) {
      textId = Text({
        text: initialsText,
        style: {
          fontSize: avatarFontSize(px),
          color: initial.fg,
          textAlign: 'center',
          scroll: 'none'
        }
      });
      childNodes.push(textId);
      rootChildren.push(textId);
    }

    if (status) {
      var dotSize = Math.max(8, Math.round(px * 0.28));
      var dotRadius = Math.floor(dotSize / 2);
      var dotOffset = px - dotSize;
      dotId = View({
        style: {
          position: 'absolute',
          x: dotOffset,
          y: dotOffset,
          width: dotSize,
          height: dotSize,
          background: initial.dot,
          borderRadius: dotRadius,
          borderWidth: 2,
          borderColor: initial.ring,
          padding: 0,
          gap: 0,
          scroll: 'none'
        }
      }, []);
      childNodes.push(dotId);
      rootChildren.push(dotId);
    }

    var rootStyle = {
      display: 'flex',
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      width: px,
      height: px,
      background: initial.bg,
      borderRadius: radius,
      padding: 0,
      gap: 0,
      scroll: 'none'
    };
    var userOverridesBg = false;
    if (userStyle) {
      if (Object.prototype.hasOwnProperty.call(userStyle, 'background') && userStyle.background !== undefined) {
        userOverridesBg = true;
      }
      Object.keys(userStyle).forEach(function (key) { rootStyle[key] = userStyle[key]; });
    }

    var root = View({ parent: p.parent, style: rootStyle }, rootChildren);
    var entry = { root: root, childNodes: childNodes, eff: null, disposed: false };

    if (typeof effect === 'function') {
      var lastBg = initial.bgVal;
      var lastFg = initial.fgVal;
      var lastDot = initial.dotVal;
      var lastRing = initial.ringVal;
      entry.eff = effect(function () {
        var next = avatarResolveColors(bucket, explicitHex, status);
        if (entry.disposed) return;
        if (!explicitHex && !userOverridesBg && next.bgVal !== lastBg) {
          lastBg = next.bgVal;
          lume.setAttr(root, 1, lastBg); /* ATTR_BG_COLOR = 1 */
        }
        if (textId && next.fgVal !== lastFg) {
          lastFg = next.fgVal;
          lume.setAttr(textId, 58, lastFg); /* ATTR_TEXT_COLOR = 58 */
        }
        if (dotId && next.dotVal !== lastDot) {
          lastDot = next.dotVal;
          lume.setAttr(dotId, 1, lastDot);
        }
        if (dotId && next.ringVal !== lastRing) {
          lastRing = next.ringVal;
          lume.setAttr(dotId, 14, lastRing); /* ATTR_BORDER_COLOR = 14 */
        }
      });
      if (typeof __ownedEffects === 'object' && __ownedEffects) {
        __ownedEffects[root] = __ownedEffects[root] || [];
        __ownedEffects[root].push(entry.eff);
      }
    }

    avatars.push(entry);
    cleanups[root] = function () { disposeAvatar(entry); };
    return root;
  }

  /* r360: EmptyState component (empty / zero-data placeholder). Pure
   * View/Text/Button layout, zero Canvas, zero timers, zero effects, zero
   * lifecycle pause hooks, zero firmware/prelude changes, and
   * idempotent shell.dispose(root) cleanup. */
  var EMPTY_STATE_FALLBACK = {
    bg: '#07111D',
    surface: '#132435',
    surfaceAlt: '#1C3449',
    text: '#F2F7FB',
    textDim: '#9EB3C6',
    accent: '#40D8B0',
    danger: '#FF6B79'
  };
  function emptyStateIsHex(v) {
    return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
  }
  function emptyStateHex(v, fallback) {
    return emptyStateIsHex(v) ? v.toUpperCase() : fallback;
  }
  function emptyStateContrastInk(hex, darkInk, lightInk) {
    var n = parseInt(hex.slice(1), 16);
    var lum = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
    return lum >= 128 ? darkInk : lightInk;
  }
  function emptyStateResolveColors(tone) {
    var themeObj = lume.theme.get();
    var cols = (themeObj && themeObj.colors) || {};
    var bg = emptyStateHex(cols.bg, EMPTY_STATE_FALLBACK.bg);
    var surfaceAlt = emptyStateHex(cols.surfaceAlt, EMPTY_STATE_FALLBACK.surfaceAlt);
    var text = emptyStateHex(cols.text, EMPTY_STATE_FALLBACK.text);
    var textDim = emptyStateHex(cols.textDim, EMPTY_STATE_FALLBACK.textDim);
    var accent = emptyStateHex(cols.accent, EMPTY_STATE_FALLBACK.accent);
    var danger = emptyStateHex(cols.danger, EMPTY_STATE_FALLBACK.danger);
    var badgeBg;
    if (tone === 'info') {
      badgeBg = accent;
    } else if (tone === 'warning') {
      /* Default theme has no warning key; use cols.warning when supplied, else fall back to accent. */
      badgeBg = emptyStateHex(cols.warning, accent);
    } else if (tone === 'error') {
      badgeBg = danger;
    } else {
      badgeBg = surfaceAlt;
    }
    var badgeFg = emptyStateContrastInk(badgeBg, bg, text);
    return {
      bg: bg,
      surfaceAlt: surfaceAlt,
      text: text,
      textDim: textDim,
      accent: accent,
      danger: danger,
      badgeBg: badgeBg,
      badgeFg: badgeFg
    };
  }
  function emptyStatePosInt(raw, fallback) {
    if (typeof raw !== 'number' || !isFinite(raw) || raw <= 0) return fallback;
    return Math.max(1, Math.round(raw));
  }
  function EmptyState(props) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : {};
    var titleText = (typeof p.title === 'string' && p.title.length > 0) ? p.title : 'Nothing here';
    var descText = (typeof p.description === 'string' && p.description.length > 0) ? p.description : '';
    var glyphText = (typeof p.glyph === 'string' && p.glyph.trim().length > 0) ? p.glyph.trim() : '';
    var tone = (p.tone === 'info' || p.tone === 'warning' || p.tone === 'error' || p.tone === 'neutral')
      ? p.tone : 'neutral';
    var badgeSize = emptyStatePosInt(p.badgeSize, 96);
    var padding = emptyStatePosInt(p.padding, 32);
    var userStyle = (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;

    var themeObj = lume.theme.get();
    var themeRadius = themeObj ? themeObj.radius : undefined;
    var btnRadius = (typeof themeRadius === 'number' && isFinite(themeRadius) &&
      themeRadius >= 0 && Math.floor(themeRadius) === themeRadius) ? Math.min(themeRadius, 12) : 12;
    var colors = emptyStateResolveColors(tone);

    var disposed = false;
    var childNodes = [];
    var rootChildren = [];

    if (glyphText.length > 0) {
      var glyphFont = Math.max(12, Math.round(badgeSize * 0.42));
      var glyphNode = Text({
        text: glyphText,
        style: {
          fontSize: glyphFont,
          color: colors.badgeFg,
          textAlign: 'center',
          scroll: 'none'
        }
      });
      var badgeNode = View({
        style: {
          display: 'flex',
          flexDirection: 'row',
          justifyContent: 'center',
          alignItems: 'center',
          width: badgeSize,
          height: badgeSize,
          borderRadius: Math.floor(badgeSize / 2),
          background: colors.badgeBg,
          padding: 0,
          gap: 0,
          scroll: 'none'
        }
      }, [glyphNode]);
      childNodes.push(glyphNode, badgeNode);
      rootChildren.push(badgeNode);
    }

    var titleNode = Text({
      text: titleText,
      style: {
        width: '100%',
        height: 'auto',
        fontSize: 20,
        color: colors.text,
        textAlign: 'center',
        longMode: 'wrap',
        scroll: 'none'
      }
    });
    childNodes.push(titleNode);
    rootChildren.push(titleNode);

    if (descText.length > 0) {
      var descNode = Text({
        text: descText,
        style: {
          width: '100%',
          height: 'auto',
          fontSize: 14,
          color: colors.textDim,
          textAlign: 'center',
          longMode: 'wrap',
          scroll: 'none'
        }
      });
      childNodes.push(descNode);
      rootChildren.push(descNode);
    }

    if (Array.isArray(p.actions)) {
      var rendered = 0;
      for (var i = 0; i < p.actions.length && rendered < 2; i++) {
        var act = p.actions[i];
        if (!act || typeof act !== 'object' || Array.isArray(act)) continue;
        if (typeof act.label !== 'string' || act.label.trim().length === 0) continue;
        var variant = (act.variant === 'primary' || act.variant === 'secondary')
          ? act.variant : (rendered === 0 ? 'primary' : 'secondary');
        var isPrimary = variant === 'primary';
        var btnStyle = {
          width: '100%',
          height: 48,
          borderRadius: btnRadius,
          background: isPrimary ? colors.accent : colors.surfaceAlt,
          fontSize: 14,
          scroll: 'none'
        };
        if (!isPrimary) {
          btnStyle.borderWidth = 1;
          btnStyle.borderColor = colors.textDim;
        }
        var handler = (typeof act.onPress === 'function') ? (function (cb) {
          return function () {
            if (disposed) return;
            cb();
          };
        })(act.onPress) : undefined;
        var btnNode = Button({
          title: act.label,
          style: btnStyle,
          onPress: handler
        });
        childNodes.push(btnNode);
        rootChildren.push(btnNode);
        rendered++;
      }
    }

    var rootStyle = {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'center',
      alignItems: 'center',
      width: '100%',
      height: '100%',
      padding: padding,
      gap: 12,
      borderRadius: 0,
      scroll: 'none'
    };
    if (userStyle) {
      Object.keys(userStyle).forEach(function (key) { rootStyle[key] = userStyle[key]; });
    }

    var root = View({ parent: p.parent, style: rootStyle }, rootChildren);
    cleanups[root] = function () {
      if (disposed) return;
      disposed = true;
      for (var ci = 0; ci < childNodes.length; ci++) {
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[ci]);
      }
      if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
      lume.removeChild(root);
    };
    return root;
  }
  /* r361: static data table (lume.ui.shell.Table).
   * Pure View/Text layout: zero Canvas, zero timers, zero effects, zero extra
   * pause hooks, zero firmware/prelude changes. Fixed columns are
   * allocated first and the remaining width is split equally across auto
   * columns (Math.floor, last auto column absorbs the integer remainder) so
   * header and body rows align column-by-column on exact x/width metrics. */
  var TABLE_FALLBACK = {
    bg: '#07111D',
    surface: '#132435',
    surfaceAlt: '#1C3449',
    text: '#F2F7FB',
    textDim: '#9EB3C6',
    accent: '#40D8B0',
    danger: '#FF6B79',
    success: '#40D8B0'
  };
  function tableHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function tableContrastInk(hex, darkInk, lightInk) {
    var n = parseInt(hex.slice(1), 16);
    var lum = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
    return lum >= 128 ? darkInk : lightInk;
  }
  function tableResolveColors() {
    var themeObj = lume.theme.get();
    var cols = (themeObj && themeObj.colors) || {};
    return {
      bg: tableHex(cols.bg, TABLE_FALLBACK.bg),
      surface: tableHex(cols.surface, TABLE_FALLBACK.surface),
      surfaceAlt: tableHex(cols.surfaceAlt, TABLE_FALLBACK.surfaceAlt),
      text: tableHex(cols.text, TABLE_FALLBACK.text),
      textDim: tableHex(cols.textDim, TABLE_FALLBACK.textDim),
      accent: tableHex(cols.accent, TABLE_FALLBACK.accent),
      danger: tableHex(cols.danger, TABLE_FALLBACK.danger),
      success: tableHex(cols.success, TABLE_FALLBACK.success)
    };
  }
  function tablePosInt(raw, fallback) {
    if (typeof raw !== 'number' || !isFinite(raw) || raw <= 0) return fallback;
    return Math.max(1, Math.round(raw));
  }
  function tableResolveWidth(p, userStyle) {
    if (p && typeof p.width === 'number' && isFinite(p.width) && p.width > 0) {
      return Math.max(1, Math.floor(p.width));
    }
    if (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width) && userStyle.width > 0) {
      return Math.max(1, Math.floor(userStyle.width));
    }
    if (p && p.parent && declared[p.parent] &&
        typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0) {
      return Math.max(1, Math.floor(declared[p.parent].width));
    }
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0) {
      return Math.max(1, Math.floor(__lumeScreen.w));
    }
    return 448;
  }
  function tableAllocateColumns(columns, totalWidth) {
    var count = columns.length;
    var widths = [];
    var fixedSum = 0;
    var autoIndices = [];
    var i;
    for (i = 0; i < count; i++) {
      var fw = columns[i].width;
      if (fw > 0) {
        widths[i] = fw;
        fixedSum += fw;
      } else {
        widths[i] = 0;
        autoIndices.push(i);
      }
    }
    if (autoIndices.length > 0) {
      var remaining = Math.max(0, totalWidth - fixedSum);
      var base = Math.floor(remaining / autoIndices.length);
      var rem = remaining - base * autoIndices.length;
      for (i = 0; i < autoIndices.length; i++) {
        widths[autoIndices[i]] = base + (i === autoIndices.length - 1 ? rem : 0);
      }
    }
    var xs = [];
    var curX = 0;
    for (i = 0; i < count; i++) {
      xs[i] = curX;
      curX += widths[i];
    }
    return { widths: widths, xs: xs };
  }
  function Table(props) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : null;
    var userStyle = (p && p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var parentId = p ? p.parent : undefined;

    if (!p || !Array.isArray(p.columns) || p.columns.length === 0) {
      var emptyStyle = {
        width: tableResolveWidth(p, userStyle),
        height: 0,
        padding: 0,
        gap: 0,
        borderRadius: 0,
        scroll: 'none'
      };
      if (userStyle) {
        Object.keys(userStyle).forEach(function (k) { emptyStyle[k] = userStyle[k]; });
      }
      var emptyRoot = View({ parent: parentId, style: emptyStyle }, []);
      var emptyDisposed = false;
      cleanups[emptyRoot] = function () {
        if (emptyDisposed) return;
        emptyDisposed = true;
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(emptyRoot);
        lume.removeChild(emptyRoot);
      };
      return emptyRoot;
    }

    if (p.columns.length > 6) {
      throw new RangeError('lume: Table supports at most 6 columns');
    }

    var cols = [];
    var hasHeader = false;
    var ci;
    for (ci = 0; ci < p.columns.length; ci++) {
      var rawCol = p.columns[ci];
      var colObj = (rawCol && typeof rawCol === 'object' && !Array.isArray(rawCol)) ? rawCol : {};
      var label = typeof colObj.label === 'string' ? colObj.label : '';
      if (label.length > 0) hasHeader = true;
      var fixedW = (typeof colObj.width === 'number' && isFinite(colObj.width) && colObj.width > 0)
        ? Math.floor(colObj.width) : 0;
      var align = (colObj.align === 'left' || colObj.align === 'center' || colObj.align === 'right')
        ? colObj.align : 'left';
      cols.push({ label: label, width: fixedW, align: align });
    }

    var totalWidth = tableResolveWidth(p, userStyle);
    var rowHeight = tablePosInt(p.rowHeight, 44);
    var headerFontSize = tablePosInt(p.headerFontSize, 13);
    var bodyFontSize = tablePosInt(p.bodyFontSize, 15);
    var striped = p.striped === true;
    var dividers = p.dividers === undefined ? true : Boolean(p.dividers);
    var maxHeight = (typeof p.maxHeight === 'number' && isFinite(p.maxHeight) && p.maxHeight > 0)
      ? Math.floor(p.maxHeight) : 0;

    var colors = tableResolveColors();
    var alloc = tableAllocateColumns(cols, totalWidth);
    var colW = alloc.widths;
    var colX = alloc.xs;
    var rowsInput = Array.isArray(p.rows) ? p.rows : [];

    var childNodes = [];
    var flowChildren = [];
    var visualRows = 0;

    function pushDivider() {
      var divNode = View({
        style: {
          width: totalWidth,
          height: 1,
          background: colors.textDim,
          padding: 0,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, []);
      childNodes.push(divNode);
      flowChildren.push(divNode);
    }

    function pushRow(cellTexts, fontSize, textColor, rowBg) {
      if (dividers && visualRows > 0) pushDivider();
      var cellNodes = [];
      for (var c = 0; c < cols.length; c++) {
        var cw = colW[c];
        var padX = cw >= 20 ? 8 : (cw >= 8 ? 2 : 0);
        var txtNode = Text({
          text: cellTexts[c],
          style: {
            width: '100%',
            height: 'auto',
            fontSize: fontSize,
            color: textColor,
            textAlign: cols[c].align,
            longMode: 'dots',
            scroll: 'none'
          }
        });
        var cellNode = View({
          style: {
            x: colX[c],
            y: 0,
            width: cw,
            height: rowHeight,
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            padding: 0,
            paddingLeft: padX,
            paddingRight: padX,
            gap: 0,
            borderRadius: 0,
            scroll: 'none'
          }
        }, [txtNode]);
        childNodes.push(txtNode, cellNode);
        cellNodes.push(cellNode);
      }
      var rowStyle = {
        width: totalWidth,
        height: rowHeight,
        padding: 0,
        gap: 0,
        borderRadius: 0,
        scroll: 'none'
      };
      if (rowBg !== undefined) rowStyle.background = rowBg;
      var rowNode = View({ style: rowStyle }, cellNodes);
      childNodes.push(rowNode);
      flowChildren.push(rowNode);
      visualRows++;
    }

    if (hasHeader) {
      var headerCells = [];
      for (ci = 0; ci < cols.length; ci++) headerCells.push(cols[ci].label);
      pushRow(headerCells, headerFontSize, colors.textDim, undefined);
    }

    if (rowsInput.length === 0) {
      if (dividers && visualRows > 0) pushDivider();
      var noDataText = Text({
        text: 'No data',
        style: {
          width: '100%',
          height: 'auto',
          fontSize: bodyFontSize,
          color: colors.textDim,
          textAlign: 'center',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      var noDataRow = View({
        style: {
          width: totalWidth,
          height: rowHeight,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 0,
          paddingLeft: 8,
          paddingRight: 8,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, [noDataText]);
      childNodes.push(noDataText, noDataRow);
      flowChildren.push(noDataRow);
      visualRows++;
    } else {
      for (var ri = 0; ri < rowsInput.length; ri++) {
        var rawRow = rowsInput[ri];
        var isRowObj = !!(rawRow && typeof rawRow === 'object' && !Array.isArray(rawRow));
        var rawCells = (isRowObj && Array.isArray(rawRow.cells)) ? rawRow.cells : null;
        var cells = [];
        for (ci = 0; ci < cols.length; ci++) {
          var cellVal = (rawCells && ci < rawCells.length && typeof rawCells[ci] === 'string')
            ? rawCells[ci] : '';
          cells.push(cellVal);
        }
        var tone = isRowObj ? rawRow.tone : undefined;
        var rowBg = undefined;
        var rowFg = colors.text;
        if (tone === 'surface') {
          rowBg = colors.surfaceAlt;
          rowFg = tableContrastInk(rowBg, colors.bg, colors.text);
        } else if (tone === 'accent') {
          rowBg = colors.accent;
          rowFg = tableContrastInk(rowBg, colors.bg, colors.text);
        } else if (tone === 'danger') {
          rowBg = colors.danger;
          rowFg = tableContrastInk(rowBg, colors.bg, colors.text);
        } else if (tone === 'success') {
          rowBg = colors.success;
          rowFg = tableContrastInk(rowBg, colors.bg, colors.text);
        } else if (striped && (ri % 2 === 1)) {
          rowBg = colors.surfaceAlt;
          rowFg = colors.text;
        }
        pushRow(cells, bodyFontSize, rowFg, rowBg);
      }
    }

    var dividerCount = dividers ? Math.max(0, visualRows - 1) : 0;
    var contentHeight = visualRows * rowHeight + dividerCount;
    var needsScroll = maxHeight > 0 && contentHeight > maxHeight;

    var root;
    if (needsScroll) {
      var contentView = View({
        style: {
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'stretch',
          width: totalWidth,
          height: contentHeight,
          padding: 0,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, flowChildren);
      childNodes.push(contentView);
      var scrollStyle = {
        width: totalWidth,
        height: maxHeight,
        padding: 0,
        gap: 0,
        borderRadius: 0,
        scroll: 'vertical',
        scrollbar: 'auto'
      };
      if (userStyle) {
        Object.keys(userStyle).forEach(function (k) { scrollStyle[k] = userStyle[k]; });
      }
      root = View({ parent: parentId, style: scrollStyle }, [contentView]);
    } else {
      var rootStyle = {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'stretch',
        width: totalWidth,
        height: contentHeight,
        padding: 0,
        gap: 0,
        borderRadius: 0,
        scroll: 'none'
      };
      if (userStyle) {
        Object.keys(userStyle).forEach(function (k) { rootStyle[k] = userStyle[k]; });
      }
      root = View({ parent: parentId, style: rootStyle }, flowChildren);
    }

    var disposed = false;
    cleanups[root] = function () {
      if (disposed) return;
      disposed = true;
      for (var di = 0; di < childNodes.length; di++) {
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[di]);
      }
      if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
      lume.removeChild(root);
    };
    return root;
  }
  /* r366: static month-grid calendar (lume.ui.shell.Calendar).
   * Pure View/Text layout: zero Canvas, zero timers, zero effects, zero extra
   * pause hooks, zero firmware/prelude changes. The grid is always 6x7;
   * columns use Math.floor with the last column absorbing the rounding
   * remainder, so the header and every date row align on exact x/width.
   * The component never reads the clock unless BOTH year and month are
   * omitted, in which case it calls new Date() exactly once at construction.
   *
   * calendarMonthGrid() is a pure, node-free helper exported for host harness
   * assertions. It is deliberately non-enumerable and absent from lume.d.ts:
   * internal test anchor, not a new public API surface. */
  var CAL_TONES = { accent: 1, danger: 1, success: 1 };
  var CAL_FALLBACK = {
    bg: '#07111D', text: '#F2F7FB', textDim: '#9EB3C6',
    accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  };
  var CAL_MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
    'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
  var CAL_WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  function calHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function calThemeColors() {
    var cols = (lume.theme.get() || {}).colors || {};
    return {
      bg: calHex(cols.bg, CAL_FALLBACK.bg),
      text: calHex(cols.text, CAL_FALLBACK.text),
      textDim: calHex(cols.textDim, CAL_FALLBACK.textDim),
      accent: calHex(cols.accent, CAL_FALLBACK.accent),
      danger: calHex(cols.danger, CAL_FALLBACK.danger),
      success: calHex(cols.success, CAL_FALLBACK.success)
    };
  }
  function calContrastInk(hex, darkInk, lightInk) {
    var n = parseInt(hex.slice(1), 16);
    var lum = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
    return lum >= 128 ? darkInk : lightInk;
  }
  function calLeap(year) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  }
  function calDaysInMonth(year, month) {
    if (month === 2) return calLeap(year) ? 29 : 28;
    if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
    return 31;
  }
  /* Sakamoto's congruence: 0 = Sunday .. 6 = Saturday. Pure arithmetic, no
   * Date construction and no system clock access. */
  function calWeekday(year, month, day) {
    var t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
    var y = month < 3 ? year - 1 : year;
    return (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + t[month - 1] + day) % 7;
  }
  function calYear(raw, fallback) {
    var y = raw === undefined ? fallback : raw;
    if (typeof y !== 'number' || !isFinite(y) || Math.floor(y) !== y || y < 1900 || y > 2999)
      throw new RangeError('lume: Calendar year must be integer 1900..2999');
    return y;
  }
  function calMonth(raw) {
    if (typeof raw !== 'number' || !isFinite(raw) || Math.floor(raw) !== raw || raw < 1 || raw > 12)
      throw new RangeError('lume: Calendar month must be integer 1..12');
    return raw;
  }
  function calWeekStart(raw) {
    if (raw === undefined) return 0;
    if (raw !== 0 && raw !== 1) throw new RangeError('lume: Calendar weekStart must be 0 or 1');
    return raw;
  }
  function calendarMonthGrid(yearOrProps, month, weekStart) {
    var src = (yearOrProps && typeof yearOrProps === 'object' && !Array.isArray(yearOrProps)) ? yearOrProps : null;
    var y = calYear(src ? src.year : yearOrProps, 2026);
    var m = calMonth(src ? src.month : month);
    var ws = calWeekStart(src ? src.weekStart : weekStart);
    var days = calDaysInMonth(y, m);
    var first = calWeekday(y, m, 1);
    var labels = [], i;
    for (i = 0; i < 7; i++) labels.push(CAL_WEEKDAYS[(ws + i) % 7]);
    return {
      year: y, month: m, weekStart: ws,
      daysInMonth: days, firstWeekday: first, offset: (first - ws + 7) % 7,
      monthName: CAL_MONTHS[m - 1], title: CAL_MONTHS[m - 1] + ' ' + y,
      weekdays: labels,
      prevDays: calDaysInMonth(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1)
    };
  }
  function calendarResolveWidth(p, userStyle) {
    if (p && typeof p.width === 'number' && isFinite(p.width) && p.width > 0) return Math.max(1, Math.floor(p.width));
    if (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width) && userStyle.width > 0) return Math.max(1, Math.floor(userStyle.width));
    if (p && p.parent && declared[p.parent] && typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0) return Math.max(1, Math.floor(declared[p.parent].width));
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0) return Math.max(1, Math.floor(__lumeScreen.w));
    return 448;
  }
  function calPosInt(raw, fallback) {
    if (typeof raw !== 'number' || !isFinite(raw) || raw <= 0 || Math.floor(raw) !== raw) return fallback;
    return raw;
  }
  function calDay(raw) {
    if (typeof raw !== 'number' || !isFinite(raw) || Math.floor(raw) !== raw || raw < 0 || raw > 31) return 0;
    return raw;
  }
  function calMarks(raw) {
    if (!Array.isArray(raw)) return [];
    if (raw.length > 32) throw new RangeError('lume: Calendar supports at most 32 marks');
    var out = [], seen = {}, i;
    for (i = 0; i < raw.length; i++) {
      var mark = raw[i];
      if (!mark || typeof mark !== 'object' || Array.isArray(mark)) continue;
      var day = mark.day;
      if (typeof day !== 'number' || !isFinite(day) || Math.floor(day) !== day || day < 1 || day > 31) continue;
      if (seen[day]) continue;
      seen[day] = 1;
      out.push({ day: day, tone: CAL_TONES[mark.tone] ? mark.tone : 'accent' });
    }
    return out;
  }
  function Calendar(props) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : {};
    var userStyle = (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var nowYear, nowMonth;
    if (p.year === undefined && p.month === undefined) {
      var clock = new Date();
      nowYear = clock.getFullYear();
      nowMonth = clock.getMonth() + 1;
    } else if (p.year === undefined) {
      /* A month without a year is not a valid month-grid request. */
      calYear(undefined, undefined);
    }
    var grid = calendarMonthGrid(
      p.year === undefined ? nowYear : p.year,
      p.month === undefined ? nowMonth : p.month,
      p.weekStart);
    var selected = calDay(p.selected);
    var today = calDay(p.today);
    var marks = calMarks(p.marks);
    var showAdjacent = p.showAdjacent === true;
    var showHeader = p.weekHeader === undefined ? true : p.weekHeader === true;
    var showTitle = p.title === undefined ? true : p.title === true;
    var showGrid = p.grid === true;
    var cellHeight = calPosInt(p.cellHeight, 40);
    var fontSize = calPosInt(p.fontSize, 15);
    var headerFontSize = calPosInt(p.headerFontSize, 11);
    var width = calendarResolveWidth(p, userStyle);
    var baseCellW = Math.floor(width / 7);
    var colW = [], colX = [], c, r, curX = 0;
    for (c = 0; c < 7; c++) colW.push(c === 6 ? width - baseCellW * 6 : baseCellW);
    for (c = 0; c < 7; c++) { colX.push(curX); curX += colW[c]; }
    var colors = calThemeColors();
    var toneByDay = {};
    for (c = 0; c < marks.length; c++) toneByDay[marks[c].day] = marks[c].tone;

    var childNodes = [];
    var rootChildren = [];
    function pushView(style, kids, parentId) {
      var node = View({ parent: parentId, style: style }, kids || []);
      childNodes.push(node);
      return node;
    }
    function pushText(text, style, parentId) {
      var node = Text({ text: text, parent: parentId, style: style });
      childNodes.push(node);
      return node;
    }
    var titleH = showTitle ? 22 : 0;
    var headerH = showHeader ? 20 : 0;
    var gridTop = titleH + headerH;

    if (showTitle) {
      rootChildren.push(pushText(grid.title, {
        x: 0, y: 0, width: width, height: titleH,
        fontSize: fontSize, color: colors.text, textAlign: 'left',
        longMode: 'dots', scroll: 'none'
      }, undefined));
    }

    if (showHeader) {
      var headerRow = pushView({
        x: 0, y: titleH, width: width, height: headerH,
        display: 'flex', flexDirection: 'row', alignItems: 'center',
        padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
      }, [], undefined);
      rootChildren.push(headerRow);
      for (c = 0; c < 7; c++) {
        pushText(grid.weekdays[c], {
          x: colX[c], y: 0, width: colW[c], height: headerH,
          fontSize: headerFontSize, color: colors.textDim, textAlign: 'center',
          longMode: 'dots', scroll: 'none'
        }, headerRow);
      }
    }

    for (r = 0; r < 6; r++) {
      var rowView = pushView({
        x: 0, y: gridTop + r * cellHeight, width: width, height: cellHeight,
        display: 'flex', flexDirection: 'row', alignItems: 'stretch',
        padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
      }, [], undefined);
      rootChildren.push(rowView);
      for (c = 0; c < 7; c++) {
        var index = r * 7 + c;
        var dayNum = index - grid.offset + 1;
        var inMonth = dayNum >= 1 && dayNum <= grid.daysInMonth;
        var label = '', ink = colors.text;
        if (inMonth) label = String(dayNum);
        else if (showAdjacent) {
          label = String(dayNum < 1 ? grid.prevDays + dayNum : dayNum - grid.daysInMonth);
          ink = colors.textDim;
        }
        var isSelected = inMonth && selected === dayNum;
        var isToday = inMonth && today === dayNum;
        var cellStyle = {
          x: colX[c], y: 0, width: colW[c], height: cellHeight,
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          justifyContent: 'center', padding: 0, gap: 0,
          borderRadius: 0, scroll: 'none'
        };
        if (isSelected) {
          cellStyle.background = colors.accent;
          ink = calContrastInk(colors.accent, colors.bg, colors.text);
        }
        if (isToday) {
          cellStyle.borderWidth = 1;
          cellStyle.borderColor = colors.accent;
        }
        var cell = pushView(cellStyle, [], rowView);
        pushText(label, {
          x: 0, y: 0, width: '100%', height: 'auto',
          fontSize: fontSize, color: ink, textAlign: 'center',
          longMode: 'dots', scroll: 'none'
        }, cell);
        var tone = inMonth ? toneByDay[dayNum] : undefined;
        if (tone) {
          pushView({
            x: Math.floor(colW[c] / 2) - 2, y: cellHeight - 9,
            width: 4, height: 4, borderRadius: 2, background: colors[tone],
            padding: 0, gap: 0, scroll: 'none'
          }, [], cell);
        }
      }
    }

    if (showGrid) {
      for (c = 1; c < 7; c++) {
        rootChildren.push(pushView({
          x: colX[c] - 1, y: gridTop, width: 1, height: 6 * cellHeight,
          background: colors.textDim, padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
        }, [], undefined));
      }
      for (r = 1; r < 6; r++) {
        rootChildren.push(pushView({
          x: 0, y: gridTop + r * cellHeight - 1, width: width, height: 1,
          background: colors.textDim, padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
        }, [], undefined));
      }
    }

    var rootStyle = {
      display: 'flex', flexDirection: 'column', alignItems: 'stretch',
      width: width, height: gridTop + 6 * cellHeight,
      padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
    };
    if (userStyle) Object.keys(userStyle).forEach(function (k) { rootStyle[k] = userStyle[k]; });
    var root = View({ parent: p.parent, style: rootStyle }, rootChildren);
    var disposed = false;
    cleanups[root] = function () {
      if (disposed) return;
      disposed = true;
      for (var di = 0; di < childNodes.length; di++) {
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[di]);
      }
      if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
      lume.removeChild(root);
    };
    return root;
  }
  /* r362: vertical timeline (lume.ui.shell.Timeline).
   * Pure View/Text layout: zero Canvas, zero timers, zero effects, zero extra
   * pause hooks, zero firmware/prelude changes. Each event is a row
   * with a left rail column (centered dot + 1px connecting vertical segments
   * extending itemGap/2 into inter-event gaps; no line below the last event)
   * and a right flexGrow:1 text column (16px title + optional right-aligned
   * 12px time on the header line + optional 13px wrapped detail below). */
  var TIMELINE_FALLBACK = {
    bg: '#07111D',
    surface: '#132435',
    surfaceAlt: '#1C3449',
    text: '#F2F7FB',
    textDim: '#9EB3C6',
    accent: '#40D8B0',
    danger: '#FF6B79',
    success: '#40D8B0'
  };
  function timelineHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function timelineResolveColors() {
    var themeObj = lume.theme.get();
    var cols = (themeObj && themeObj.colors) || {};
    return {
      bg: timelineHex(cols.bg, TIMELINE_FALLBACK.bg),
      surface: timelineHex(cols.surface, TIMELINE_FALLBACK.surface),
      surfaceAlt: timelineHex(cols.surfaceAlt, TIMELINE_FALLBACK.surfaceAlt),
      text: timelineHex(cols.text, TIMELINE_FALLBACK.text),
      textDim: timelineHex(cols.textDim, TIMELINE_FALLBACK.textDim),
      accent: timelineHex(cols.accent, TIMELINE_FALLBACK.accent),
      danger: timelineHex(cols.danger, TIMELINE_FALLBACK.danger),
      success: timelineHex(cols.success, TIMELINE_FALLBACK.success)
    };
  }
  function timelineNonNegNum(p, name, fallback) {
    var raw = p[name];
    if (raw === undefined) return fallback;
    if (typeof raw !== 'number' || !isFinite(raw) || raw < 0) {
      throw new RangeError('lume: Timeline ' + name + ' must be a finite non-negative number');
    }
    return Math.round(raw);
  }
  function timelineResolveWidth(p, userStyle) {
    if (p && p.width !== undefined) {
      if (typeof p.width !== 'number' || !isFinite(p.width) || p.width < 0) {
        throw new RangeError('lume: Timeline width must be a finite non-negative number');
      }
      return Math.floor(p.width);
    }
    if (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width) && userStyle.width > 0) {
      return Math.floor(userStyle.width);
    }
    if (p && p.parent && declared[p.parent] &&
        typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0) {
      return Math.floor(declared[p.parent].width);
    }
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0) {
      return Math.floor(__lumeScreen.w);
    }
    return 448;
  }
  function timelineToneColor(rawTone, colors) {
    if (rawTone === undefined || rawTone === 'neutral') return colors.textDim;
    if (rawTone === 'accent') return colors.accent;
    if (rawTone === 'danger') return colors.danger;
    if (rawTone === 'success') return colors.success;
    throw new TypeError('lume: Timeline tone must be one of neutral, accent, danger, success');
  }
  function timelineDetailLines(text, textColW) {
    var charsPerLine = Math.max(1, Math.floor(Math.max(40, textColW) / 8));
    var parts = text.split('\n');
    var lines = 0;
    for (var i = 0; i < parts.length; i++) {
      lines += Math.max(1, Math.ceil(parts[i].length / charsPerLine));
    }
    return lines;
  }
  function Timeline(props) {
    if (props !== undefined && (props === null || typeof props !== 'object' || Array.isArray(props))) {
      throw new TypeError('lume: Timeline props must be a plain object or undefined');
    }
    var p = props || {};
    var userStyle = (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var parentId = p.parent;

    var railGap = timelineNonNegNum(p, 'railGap', 12);
    var railWidth = timelineNonNegNum(p, 'railWidth', 20);
    var dotSize = timelineNonNegNum(p, 'dotSize', 10);
    var itemGap = timelineNonNegNum(p, 'itemGap', 16);
    var totalWidth = timelineResolveWidth(p, userStyle);

    if (dotSize > railWidth) {
      throw new RangeError('lume: Timeline dotSize (' + dotSize + ') must not exceed railWidth (' + railWidth + ')');
    }

    var showLine = p.line === undefined ? true : Boolean(p.line);
    var colors = timelineResolveColors();

    var validEvents = [];
    if (Array.isArray(p.events)) {
      for (var ei = 0; ei < p.events.length; ei++) {
        var rawEv = p.events[ei];
        if (!rawEv || typeof rawEv !== 'object' || Array.isArray(rawEv)) continue;
        if (typeof rawEv.title !== 'string' || rawEv.title.trim().length === 0) continue;
        var dotColor = timelineToneColor(rawEv.tone, colors);
        validEvents.push({
          title: rawEv.title,
          detail: (typeof rawEv.detail === 'string' && rawEv.detail.length > 0) ? rawEv.detail : '',
          time: (typeof rawEv.time === 'string' && rawEv.time.length > 0) ? rawEv.time : '',
          dotColor: dotColor,
          outline: rawEv.outline === true
        });
      }
    }

    var childNodes = [];

    if (validEvents.length === 0) {
      var emptyText = Text({
        text: 'No events',
        style: {
          width: '100%',
          height: 'auto',
          fontSize: 13,
          color: colors.textDim,
          textAlign: 'left',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      childNodes.push(emptyText);
      var emptyStyle = {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'stretch',
        width: totalWidth,
        height: 'auto',
        padding: 0,
        gap: 0,
        borderRadius: 0,
        scroll: 'none'
      };
      if (userStyle) {
        Object.keys(userStyle).forEach(function (k) { emptyStyle[k] = userStyle[k]; });
      }
      var emptyRoot = View({ parent: parentId, style: emptyStyle }, [emptyText]);
      var emptyDisposed = false;
      cleanups[emptyRoot] = function () {
        if (emptyDisposed) return;
        emptyDisposed = true;
        for (var di = 0; di < childNodes.length; di++) {
          if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[di]);
        }
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(emptyRoot);
        lume.removeChild(emptyRoot);
      };
      return emptyRoot;
    }

    var titleH = 22;
    var detailLineH = 18;
    var detailGap = 4;
    var halfGapTop = Math.floor(itemGap / 2);
    var halfGapBot = itemGap - halfGapTop;
    var dotX = Math.round((railWidth - dotSize) / 2);
    var dotRadius = Math.floor(dotSize / 2);
    var lineX = Math.max(0, Math.round(railWidth / 2) - 1);
    var ringWidth = dotSize >= 8 ? 2 : (dotSize >= 2 ? 1 : 0);
    var textColW = Math.max(40, totalWidth - railWidth - railGap);

    var rowNodes = [];
    var totalHeight = 0;

    for (var i = 0; i < validEvents.length; i++) {
      var ev = validEvents[i];
      var isFirst = i === 0;
      var isLast = i === validEvents.length - 1;
      var extTop = isFirst ? 0 : halfGapTop;
      var extBot = isLast ? 0 : halfGapBot;
      var hasDetail = ev.detail.length > 0;
      var hasTime = ev.time.length > 0;

      var bodyH = Math.max(titleH, dotSize);
      if (hasDetail) {
        bodyH = Math.max(bodyH, titleH + detailGap + timelineDetailLines(ev.detail, textColW) * detailLineH);
      }
      var rowH = extTop + bodyH + extBot;
      totalHeight += rowH;

      var dotY = extTop + Math.max(0, Math.round((titleH - dotSize) / 2));
      var railChildren = [];

      if (showLine && !isFirst && dotY > 0) {
        var upperLine = View({
          style: {
            x: lineX,
            y: 0,
            width: 1,
            height: dotY,
            background: colors.textDim,
            padding: 0,
            gap: 0,
            borderRadius: 0,
            scroll: 'none'
          }
        }, []);
        childNodes.push(upperLine);
        railChildren.push(upperLine);
      }

      var dotStyle = {
        x: dotX,
        y: dotY,
        width: dotSize,
        height: dotSize,
        borderRadius: dotRadius,
        padding: 0,
        gap: 0,
        scroll: 'none'
      };
      if (ev.outline) {
        dotStyle.borderWidth = ringWidth;
        dotStyle.borderColor = ev.dotColor;
      } else {
        dotStyle.background = ev.dotColor;
      }
      var dotNode = View({ style: dotStyle }, []);
      childNodes.push(dotNode);
      railChildren.push(dotNode);

      var lowerY = dotY + dotSize;
      if (showLine && !isLast && rowH > lowerY) {
        var lowerLine = View({
          style: {
            x: lineX,
            y: lowerY,
            width: 1,
            height: rowH - lowerY,
            background: colors.textDim,
            padding: 0,
            gap: 0,
            borderRadius: 0,
            scroll: 'none'
          }
        }, []);
        childNodes.push(lowerLine);
        railChildren.push(lowerLine);
      }

      var railCol = View({
        style: {
          width: railWidth,
          height: rowH,
          padding: 0,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, railChildren);
      childNodes.push(railCol);

      var headerChildren = [];
      var titleNode = Text({
        text: ev.title,
        style: {
          flexGrow: 1,
          height: titleH,
          fontSize: 16,
          color: colors.text,
          textAlign: 'left',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      childNodes.push(titleNode);
      headerChildren.push(titleNode);

      if (hasTime) {
        var timeNode = Text({
          text: ev.time,
          style: {
            width: 'auto',
            height: 'auto',
            fontSize: 12,
            color: colors.textDim,
            textAlign: 'right',
            longMode: 'dots',
            scroll: 'none'
          }
        });
        childNodes.push(timeNode);
        headerChildren.push(timeNode);
      }

      var headerRow = View({
        style: {
          display: 'flex',
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          width: '100%',
          height: titleH,
          padding: 0,
          gap: hasTime ? 8 : 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, headerChildren);
      childNodes.push(headerRow);

      var textColChildren = [headerRow];
      if (hasDetail) {
        var detailNode = Text({
          text: ev.detail,
          style: {
            width: '100%',
            height: 'auto',
            fontSize: 13,
            color: colors.textDim,
            textAlign: 'left',
            longMode: 'wrap',
            scroll: 'none'
          }
        });
        childNodes.push(detailNode);
        textColChildren.push(detailNode);
      }

      var textCol = View({
        style: {
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'stretch',
          flexGrow: 1,
          height: rowH,
          padding: 0,
          paddingTop: extTop,
          paddingBottom: extBot,
          gap: hasDetail ? detailGap : 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, textColChildren);
      childNodes.push(textCol);

      var eventRow = View({
        style: {
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'stretch',
          width: totalWidth,
          height: rowH,
          padding: 0,
          gap: railGap,
          borderRadius: 0,
          scroll: 'none'
        }
      }, [railCol, textCol]);
      childNodes.push(eventRow);
      rowNodes.push(eventRow);
    }

    var rootStyle = {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'stretch',
      width: totalWidth,
      height: totalHeight,
      padding: 0,
      gap: 0,
      borderRadius: 0,
      scroll: 'none'
    };
    if (userStyle) {
      Object.keys(userStyle).forEach(function (k) { rootStyle[k] = userStyle[k]; });
    }
    var root = View({ parent: parentId, style: rootStyle }, rowNodes);

    var disposed = false;
    cleanups[root] = function () {
      if (disposed) return;
      disposed = true;
      for (var di = 0; di < childNodes.length; di++) {
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[di]);
      }
      if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
      lume.removeChild(root);
    };
    return root;
  }
  /* r363: key-value description list (lume.ui.shell.DescriptionList).
   * Pure View/Text layout: zero Canvas, zero timers, zero effects, zero extra
   * pause hooks, zero firmware/prelude changes. Each row is a View row with
   * exactly two Text children (left label, right value) at fixed x offsets;
   * optional 1px dividers and zebra striping, optional maxHeight vertical
   * scroll wrapper, and idempotent shell.dispose(root) cleanup. */
  var DESCRIPTION_FALLBACK = {
    bg: '#07111D',
    surface: '#132435',
    surfaceAlt: '#1C3449',
    text: '#F2F7FB',
    textDim: '#9EB3C6',
    accent: '#40D8B0',
    danger: '#FF6B79',
    success: '#40D8B0'
  };
  function descriptionHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function descriptionResolveColors() {
    var themeObj = lume.theme.get();
    var cols = (themeObj && themeObj.colors) || {};
    return {
      bg: descriptionHex(cols.bg, DESCRIPTION_FALLBACK.bg),
      surface: descriptionHex(cols.surface, DESCRIPTION_FALLBACK.surface),
      surfaceAlt: descriptionHex(cols.surfaceAlt, DESCRIPTION_FALLBACK.surfaceAlt),
      text: descriptionHex(cols.text, DESCRIPTION_FALLBACK.text),
      textDim: descriptionHex(cols.textDim, DESCRIPTION_FALLBACK.textDim),
      accent: descriptionHex(cols.accent, DESCRIPTION_FALLBACK.accent),
      danger: descriptionHex(cols.danger, DESCRIPTION_FALLBACK.danger),
      success: descriptionHex(cols.success, DESCRIPTION_FALLBACK.success)
    };
  }
  function descriptionPosInt(raw, fallback) {
    if (typeof raw !== 'number' || !isFinite(raw) || raw <= 0) return fallback;
    return Math.max(1, Math.round(raw));
  }
  function descriptionResolveWidth(p, userStyle) {
    if (p && typeof p.width === 'number' && isFinite(p.width) && p.width > 0) {
      return Math.max(1, Math.floor(p.width));
    }
    if (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width) && userStyle.width > 0) {
      return Math.max(1, Math.floor(userStyle.width));
    }
    if (p && p.parent && declared[p.parent] &&
        typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0) {
      return Math.max(1, Math.floor(declared[p.parent].width));
    }
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0) {
      return Math.max(1, Math.floor(__lumeScreen.w));
    }
    return 448;
  }
  function descriptionToneColor(rawTone, colors) {
    if (rawTone === undefined || rawTone === 'textDim') return colors.textDim;
    if (rawTone === 'text') return colors.text;
    if (rawTone === 'accent') return colors.accent;
    if (rawTone === 'danger') return colors.danger;
    if (rawTone === 'success') return colors.success;
    if (typeof rawTone === 'string' && /^#[0-9a-fA-F]{6}$/.test(rawTone)) return rawTone.toUpperCase();
    return colors.textDim;
  }
  function DescriptionList(props) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : {};
    var userStyle = (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var parentId = p.parent;
    var rowsInput = Array.isArray(p.items) ? p.items : [];
    if (rowsInput.length > 32) {
      throw new RangeError('lume: DescriptionList supports at most 32 items');
    }

    var totalWidth = descriptionResolveWidth(p, userStyle);
    var labelWidth = (typeof p.labelWidth === 'number' && isFinite(p.labelWidth) && p.labelWidth > 0)
      ? Math.floor(p.labelWidth) : 0;
    if (labelWidth <= 0) labelWidth = Math.floor(totalWidth * 0.4);
    if (labelWidth < 1) labelWidth = 1;
    if (labelWidth > totalWidth) labelWidth = totalWidth;
    var valueWidth = totalWidth - labelWidth;
    var rowHeight = descriptionPosInt(p.rowHeight, 36);
    var labelFontSize = descriptionPosInt(p.labelFontSize, 14);
    var valueFontSize = descriptionPosInt(p.valueFontSize, 14);
    var valueAlign = (p.valueAlign === 'left' || p.valueAlign === 'right') ? p.valueAlign : 'right';
    var striped = p.striped === true;
    var dividers = p.dividers === undefined ? true : Boolean(p.dividers);
    var maxHeight = (typeof p.maxHeight === 'number' && isFinite(p.maxHeight) && p.maxHeight > 0)
      ? Math.floor(p.maxHeight) : 0;
    var colors = descriptionResolveColors();

    var validItems = [];
    for (var ii = 0; ii < rowsInput.length; ii++) {
      var rawItem = rowsInput[ii];
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
      if (typeof rawItem.label !== 'string' || rawItem.label.trim().length === 0) continue;
      var rawValue = rawItem.value;
      var valueText = (typeof rawValue === 'number') ? String(rawValue)
        : (typeof rawValue === 'string' ? rawValue : '');
      validItems.push({
        label: rawItem.label,
        value: valueText,
        labelColor: descriptionToneColor(rawItem.tone, colors)
      });
    }

    var childNodes = [];
    var flowChildren = [];
    var visualRows = 0;

    function pushDivider() {
      var divNode = View({
        style: {
          width: totalWidth,
          height: 1,
          background: colors.textDim,
          padding: 0,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, []);
      childNodes.push(divNode);
      flowChildren.push(divNode);
    }

    function pushRow(labelText, valueText, labelColor, rowBg) {
      if (dividers && visualRows > 0) pushDivider();
      var labelNode = Text({
        text: labelText,
        style: {
          x: 0,
          y: 0,
          width: labelWidth,
          height: 'auto',
          fontSize: labelFontSize,
          color: labelColor,
          textAlign: 'left',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      var valueNode = Text({
        text: valueText,
        style: {
          x: labelWidth,
          y: 0,
          width: valueWidth,
          height: 'auto',
          fontSize: valueFontSize,
          color: colors.text,
          textAlign: valueAlign,
          longMode: 'dots',
          scroll: 'none'
        }
      });
      childNodes.push(labelNode, valueNode);
      var rowStyle = {
        width: totalWidth,
        height: rowHeight,
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'center',
        padding: 0,
        gap: 0,
        borderRadius: 0,
        scroll: 'none'
      };
      if (rowBg !== undefined) rowStyle.background = rowBg;
      var rowNode = View({ style: rowStyle }, [labelNode, valueNode]);
      childNodes.push(rowNode);
      flowChildren.push(rowNode);
      visualRows++;
    }

    if (validItems.length === 0) {
      var emptyText = Text({
        text: 'No items',
        style: {
          x: 0,
          y: 0,
          width: totalWidth,
          height: 'auto',
          fontSize: 13,
          color: colors.textDim,
          textAlign: 'left',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      childNodes.push(emptyText);
      var emptyRow = View({
        style: {
          width: totalWidth,
          height: rowHeight,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          padding: 0,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, [emptyText]);
      childNodes.push(emptyRow);
      flowChildren.push(emptyRow);
      visualRows++;
    } else {
      for (var ri = 0; ri < validItems.length; ri++) {
        var item = validItems[ri];
        pushRow(item.label, item.value, item.labelColor,
          (striped && ri % 2 === 1) ? colors.surfaceAlt : undefined);
      }
    }

    var dividerCount = dividers ? Math.max(0, visualRows - 1) : 0;
    var contentHeight = visualRows * rowHeight + dividerCount;
    var needsScroll = maxHeight > 0 && contentHeight > maxHeight;
    var root;
    if (needsScroll) {
      var contentView = View({
        style: {
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'stretch',
          width: totalWidth,
          height: contentHeight,
          padding: 0,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, flowChildren);
      childNodes.push(contentView);
      var scrollStyle = {
        width: totalWidth,
        height: maxHeight,
        padding: 0,
        gap: 0,
        borderRadius: 0,
        scroll: 'vertical',
        scrollbar: 'auto'
      };
      if (userStyle) {
        Object.keys(userStyle).forEach(function (k) { scrollStyle[k] = userStyle[k]; });
      }
      root = View({ parent: parentId, style: scrollStyle }, [contentView]);
    } else {
      var rootStyle = {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'stretch',
        width: totalWidth,
        height: contentHeight,
        padding: 0,
        gap: 0,
        borderRadius: 0,
        scroll: 'none'
      };
      if (userStyle) {
        Object.keys(userStyle).forEach(function (k) { rootStyle[k] = userStyle[k]; });
      }
      root = View({ parent: parentId, style: rootStyle }, flowChildren);
    }

    var disposed = false;
    cleanups[root] = function () {
      if (disposed) return;
      disposed = true;
      for (var di = 0; di < childNodes.length; di++) {
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[di]);
      }
      if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
      lume.removeChild(root);
    };
    return root;
  }
  /* r367: KPI / metric grid (lume.ui.shell.Stat). Pure View/Text layout:
   * zero Canvas, zero timers, zero effects, zero extra pause hooks, zero
   * firmware/prelude changes. Every row holds exactly `columns` slots; the
   * final slot absorbs the integer remainder so a given column has identical
   * width in every row. Short rows are padded with transparent placeholder
   * Views so column widths never collapse. No scroll wrapper is introduced. */
  var STAT_FALLBACK = {
    surface: '#132435', text: '#F2F7FB', textDim: '#9EB3C6',
    accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  };
  function statHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function statThemeColors() {
    var cols = (lume.theme.get() || {}).colors || {};
    return {
      surface: statHex(cols.surface, STAT_FALLBACK.surface),
      text: statHex(cols.text, STAT_FALLBACK.text),
      textDim: statHex(cols.textDim, STAT_FALLBACK.textDim),
      accent: statHex(cols.accent, STAT_FALLBACK.accent),
      danger: statHex(cols.danger, STAT_FALLBACK.danger),
      success: statHex(cols.success, STAT_FALLBACK.success)
    };
  }
  function statNonNegInt(raw, fallback) {
    if (typeof raw !== 'number' || !isFinite(raw) || raw < 0) return fallback;
    return Math.round(raw);
  }
  function statPosInt(raw, fallback) {
    if (typeof raw !== 'number' || !isFinite(raw) || raw <= 0) return fallback;
    return Math.max(1, Math.round(raw));
  }
  function statColumns(raw) {
    if (typeof raw !== 'number' || !isFinite(raw)) return 2;
    return Math.max(1, Math.min(4, Math.round(raw)));
  }
  function statResolveWidth(p, userStyle) {
    if (p && typeof p.width === 'number' && isFinite(p.width) && p.width > 0) {
      return Math.max(1, Math.floor(p.width));
    }
    if (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width) && userStyle.width > 0) {
      return Math.max(1, Math.floor(userStyle.width));
    }
    if (p && p.parent && declared[p.parent] &&
        typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0) {
      return Math.max(1, Math.floor(declared[p.parent].width));
    }
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0) {
      return Math.max(1, Math.floor(__lumeScreen.w));
    }
    return 448;
  }
  function statInk(tone, colors) {
    if (tone === 'accent') return colors.accent;
    if (tone === 'success') return colors.success;
    if (tone === 'danger') return colors.danger;
    return colors.text;
  }
  function Stat(props) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : null;
    var userStyle = (p && p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var parentId = p ? p.parent : undefined;
    var totalWidth = statResolveWidth(p, userStyle);
    var disposed = false;
    var childNodes = [];

    function finish(root) {
      cleanups[root] = function () {
        if (disposed) return;
        disposed = true;
        for (var ci = 0; ci < childNodes.length; ci++) {
          if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[ci]);
        }
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
        lume.removeChild(root);
      };
      return root;
    }

    if (!p || !Array.isArray(p.items) || p.items.length === 0) {
      var emptyStyle = {
        width: totalWidth, height: 0, padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
      };
      if (userStyle) {
        Object.keys(userStyle).forEach(function (k) { emptyStyle[k] = userStyle[k]; });
      }
      return finish(View({ parent: parentId, style: emptyStyle }, []));
    }
    if (p.items.length > 8) throw new RangeError('lume: Stat supports at most 8 items');

    var columns = statColumns(p.columns);
    var gap = statNonNegInt(p.gap, 10);
    var radius = statNonNegInt(p.radius, 12);
    var valueFontSize = statPosInt(p.valueFontSize, 26);
    var labelFontSize = statPosInt(p.labelFontSize, 12);
    var bordered = p.bordered === undefined ? true : Boolean(p.bordered);
    var cellHeight = 96;
    var inner = Math.max(0, totalWidth - gap * (columns - 1));
    var base = Math.floor(inner / columns);
    var remainder = Math.max(0, inner - base * columns);
    var colors = statThemeColors();
    var rowNodes = [];
    var i, c;

    for (i = 0; i < p.items.length; i += columns) {
      var slotNodes = [];
      for (c = 0; c < columns; c++) {
        var idx = i + c;
        var slotWidth = (c === columns - 1) ? base + remainder : base;
        if (idx >= p.items.length) {
          var hole = View({
            style: { width: slotWidth, height: cellHeight, padding: 0, gap: 0,
              borderRadius: 0, scroll: 'none' }
          }, []);
          childNodes.push(hole);
          slotNodes.push(hole);
          continue;
        }
        var rawItem = p.items[idx];
        var item = (rawItem && typeof rawItem === 'object' && !Array.isArray(rawItem)) ? rawItem : {};
        var labelText = typeof item.label === 'string' ? item.label : '';
        var valueText = typeof item.value === 'string' ? item.value : '';
        var captionText = (typeof item.caption === 'string' && item.caption.length > 0) ? item.caption : '';
        var tone = (item.tone === 'accent' || item.tone === 'success' || item.tone === 'danger')
          ? item.tone : 'neutral';
        var textNodes = [];
        var labelNode = Text({
          text: labelText,
          style: { width: '100%', height: 'auto', fontSize: labelFontSize,
            color: colors.textDim, textAlign: 'center', longMode: 'dots', scroll: 'none' }
        });
        textNodes.push(labelNode);
        var valueNode = Text({
          text: valueText,
          style: { width: '100%', height: 'auto', fontSize: valueFontSize,
            color: statInk(tone, colors), textAlign: 'center', longMode: 'dots', scroll: 'none' }
        });
        textNodes.push(valueNode);
        if (captionText.length > 0) {
          var captionNode = Text({
            text: captionText,
            style: { width: '100%', height: 'auto', fontSize: labelFontSize,
              color: colors.textDim, textAlign: 'center', longMode: 'dots', scroll: 'none' }
          });
          textNodes.push(captionNode);
        }
        var cellStyle = {
          width: slotWidth, height: cellHeight,
          display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center',
          gap: 4, padding: 0, borderRadius: radius,
          background: colors.surface, scroll: 'none'
        };
        if (bordered) {
          cellStyle.borderWidth = 1;
          cellStyle.borderColor = colors.textDim;
        }
        var cell = View({ style: cellStyle }, textNodes);
        textNodes.forEach(function (node) { childNodes.push(node); });
        childNodes.push(cell);
        slotNodes.push(cell);
      }
      var row = View({
        style: { width: totalWidth, height: cellHeight, display: 'flex', flexDirection: 'row',
          alignItems: 'center', gap: gap, padding: 0, borderRadius: 0, scroll: 'none' }
      }, slotNodes);
      childNodes.push(row);
      rowNodes.push(row);
    }

    var rootStyle = {
      width: totalWidth, height: 'auto', display: 'flex', flexDirection: 'column',
      alignItems: 'stretch', gap: gap, padding: 0, borderRadius: 0, scroll: 'none'
    };
    if (userStyle) {
      Object.keys(userStyle).forEach(function (k) { rootStyle[k] = userStyle[k]; });
    }
    var root = View({ parent: parentId, style: rootStyle }, rowNodes);
    return finish(root);
  }
  /* r368: static pagination bar (lume.ui.shell.Pagination). Pure View/Text
   * layout: zero Canvas, zero timers, zero effects, zero extra pause hooks,
   * zero firmware/prelude changes. Page buttons and prev/next arrows divide
   * the resolved width evenly (floor, last slot absorbs remainder) with
   * explicit x/width coordinates. Press handlers attach directly via
   * View({onPress}); disabled arrows, ellipsis and the active page stay
   * non-firing. paginationWindow() is a pure non-enumerable helper exposed
   * solely as a host harness anchor. */
  var PAGINATION_FALLBACK = {
    bg: '#07111D', surface: '#132435',
    text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0'
  };
  function paginationHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function paginationThemeColors() {
    var cols = (lume.theme.get() || {}).colors || {};
    return {
      bg: paginationHex(cols.bg, PAGINATION_FALLBACK.bg),
      surface: paginationHex(cols.surface, PAGINATION_FALLBACK.surface),
      text: paginationHex(cols.text, PAGINATION_FALLBACK.text),
      textDim: paginationHex(cols.textDim, PAGINATION_FALLBACK.textDim),
      accent: paginationHex(cols.accent, PAGINATION_FALLBACK.accent)
    };
  }
  function paginationContrastInk(hex, darkInk, lightInk) {
    var n = parseInt(hex.slice(1), 16);
    var lum = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
    return lum >= 128 ? darkInk : lightInk;
  }
  function paginationPageCount(raw) {
    if (raw === undefined) return 1;
    if (typeof raw !== 'number' || !isFinite(raw) || Math.floor(raw) !== raw || raw < 1) {
      throw new RangeError('lume: Pagination pageCount must be an integer >= 1');
    }
    return raw;
  }
  function paginationClampPage(raw, count) {
    if (typeof raw !== 'number' || !isFinite(raw)) return 0;
    var n = Math.floor(raw);
    if (n < 0) return 0;
    if (n >= count) return count - 1;
    return n;
  }
  function paginationMaxButtons(raw) {
    if (typeof raw !== 'number' || !isFinite(raw)) return 5;
    var n = Math.round(raw);
    if (n < 3) return 3;
    if (n > 9) return 9;
    return n;
  }
  function paginationPosInt(raw, fallback) {
    if (typeof raw !== 'number' || !isFinite(raw) || raw <= 0) return fallback;
    return Math.max(1, Math.round(raw));
  }
  function paginationResolveWidth(p, userStyle) {
    if (p && typeof p.width === 'number' && isFinite(p.width) && p.width > 0) {
      return Math.max(1, Math.floor(p.width));
    }
    if (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width) && userStyle.width > 0) {
      return Math.max(1, Math.floor(userStyle.width));
    }
    if (p && p.parent && declared[p.parent] &&
        typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0) {
      return Math.max(1, Math.floor(declared[p.parent].width));
    }
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0) {
      return Math.max(1, Math.floor(__lumeScreen.w));
    }
    return 448;
  }
  function paginationWindow(pageCount, page, maxButtons, showEdges) {
    var count = paginationPageCount(pageCount);
    var cur = paginationClampPage(page, count);
    var maxB = paginationMaxButtons(maxButtons);
    var edges = showEdges === undefined ? true : Boolean(showEdges);
    var out = [], i;
    if (count <= maxB) {
      for (i = 0; i < count; i++) out.push(i);
      return out;
    }
    if (!edges) {
      var halfNoEdge = Math.floor(maxB / 2);
      var s0 = cur - halfNoEdge;
      if (s0 < 0) s0 = 0;
      if (s0 + maxB > count) s0 = count - maxB;
      for (i = s0; i < s0 + maxB; i++) out.push(i);
      return out;
    }
    var last = count - 1;
    var inner = maxB - 2;
    var half = Math.floor(inner / 2);
    var winStart = cur - half;
    var winEnd = winStart + inner - 1;
    if (winStart < 1) {
      winStart = 1;
      winEnd = winStart + inner - 1;
    }
    if (winEnd > last - 1) {
      winEnd = last - 1;
      winStart = winEnd - inner + 1;
    }
    out.push(0);
    if (winStart > 1) out.push('...');
    for (i = winStart; i <= winEnd; i++) out.push(i);
    if (winEnd < last - 1) out.push('...');
    out.push(last);
    return out;
  }
  function paginationExplicitPages(raw, count) {
    var out = [], seen = {}, i;
    for (i = 0; i < raw.length; i++) {
      var v = raw[i];
      if (typeof v !== 'number' || !isFinite(v) || Math.floor(v) !== v) continue;
      if (v < 0 || v >= count) continue;
      if (seen[v]) continue;
      seen[v] = 1;
      out.push(v);
    }
    return out;
  }
  function Pagination(props) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : {};
    var userStyle = (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var pageCount = paginationPageCount(p.pageCount);
    var currentPage = paginationClampPage(p.page, pageCount);
    var onPageChange = typeof p.onPageChange === 'function' ? p.onPageChange : null;
    var maxButtons = paginationMaxButtons(p.maxButtons);
    var showEdges = p.showEdges === undefined ? true : Boolean(p.showEdges);
    var arrows = p.arrows === undefined ? true : Boolean(p.arrows);
    var totalWidth = paginationResolveWidth(p, userStyle);
    var height = paginationPosInt(p.height, 36);
    var fontSize = paginationPosInt(p.fontSize, 15);
    var colors = paginationThemeColors();
    var accent = paginationHex(p.accent, colors.accent);
    var activeInk = paginationContrastInk(accent, colors.bg, colors.text);
    var pillRadius = Math.min(8, Math.floor(height / 2));

    var items = Array.isArray(p.pages)
      ? paginationExplicitPages(p.pages, pageCount)
      : paginationWindow(pageCount, currentPage, maxButtons, showEdges);

    var slots = [], i;
    if (arrows) slots.push({ kind: 'prev' });
    for (i = 0; i < items.length; i++) {
      if (items[i] === '...') slots.push({ kind: 'ellipsis' });
      else slots.push({ kind: 'page', page: items[i] });
    }
    if (arrows) slots.push({ kind: 'next' });

    var disposed = false;
    var childNodes = [];
    var slotNodes = [];
    var slotCount = slots.length;
    var baseW = slotCount > 0 ? Math.floor(totalWidth / slotCount) : 0;
    var curX = 0;

    for (i = 0; i < slotCount; i++) {
      var slot = slots[i];
      var slotW = (i === slotCount - 1) ? totalWidth - baseW * (slotCount - 1) : baseW;
      var slotX = curX;
      curX += slotW;

      var label = '';
      var ink = colors.text;
      var bg = colors.surface;
      var radius = pillRadius;
      var handler = undefined;

      if (slot.kind === 'prev') {
        label = '<';
        if (currentPage <= 0) {
          ink = colors.textDim;
        } else {
          handler = (function (target) {
            return function () {
              if (disposed) return;
              if (onPageChange) onPageChange(target);
            };
          })(currentPage - 1);
        }
      } else if (slot.kind === 'next') {
        label = '>';
        if (currentPage >= pageCount - 1) {
          ink = colors.textDim;
        } else {
          handler = (function (target) {
            return function () {
              if (disposed) return;
              if (onPageChange) onPageChange(target);
            };
          })(currentPage + 1);
        }
      } else if (slot.kind === 'ellipsis') {
        label = '...';
        ink = colors.textDim;
        bg = null;
        radius = 0;
      } else {
        label = String(slot.page + 1);
        if (slot.page === currentPage) {
          bg = accent;
          ink = activeInk;
        } else {
          handler = (function (target) {
            return function () {
              if (disposed) return;
              if (onPageChange) onPageChange(target);
            };
          })(slot.page);
        }
      }

      var textNode = Text({
        text: label,
        style: {
          width: '100%', height: 'auto', fontSize: fontSize,
          color: ink, textAlign: 'center', longMode: 'dots', scroll: 'none'
        }
      });
      var slotStyle = {
        x: slotX, y: 0, width: slotW, height: height,
        display: 'flex', flexDirection: 'row',
        alignItems: 'center', justifyContent: 'center',
        padding: 0, gap: 0, borderRadius: radius, scroll: 'none'
      };
      if (bg !== null) slotStyle.background = bg;
      var slotProps = { style: slotStyle };
      if (handler) slotProps.onPress = handler;
      var slotView = View(slotProps, [textNode]);
      childNodes.push(textNode, slotView);
      slotNodes.push(slotView);
    }

    var rootStyle = {
      width: totalWidth, height: height,
      display: 'flex', flexDirection: 'row', alignItems: 'center',
      padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
    };
    if (userStyle) {
      Object.keys(userStyle).forEach(function (k) { rootStyle[k] = userStyle[k]; });
    }
    var root = View({ parent: p.parent, style: rootStyle }, slotNodes);
    cleanups[root] = function () {
      if (disposed) return;
      disposed = true;
      for (var ci = 0; ci < childNodes.length; ci++) {
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[ci]);
      }
      if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
      lume.removeChild(root);
    };
    return root;
  }
  shell.Pagination = Pagination;
  /* Internal harness anchor: node-free windowing algorithm, intentionally
   * non-enumerable so the JS <-> .d.ts contract gate sees only public APIs. */
  Object.defineProperty(shell, 'paginationWindow', { value: paginationWindow, enumerable: false });
  /* r369: static radial semicircle gauge (lume.ui.shell.Gauge).
   * Pure JS: one Canvas paints the track arc, optional multi-segment track
   * arcs, value arc and optional radial ticks; centre label/caption use Text
   * nodes (firmware font, never Canvas.text which is fixed at 14px). Zero C
   * or prelude changes, 1 Canvas-owned effect, 0 timers, 0 user effects and
   * 0 extra pause hooks.
   *
   * Empirical constraint (prelude.js:1781-1784): c.arc() validates width in
   * 1..16 via __canvasInt(w, 1, 16) and draws native AA annulus arcs with
   * round end caps. When thickness > 16 (including the default 18), concentric
   * w=16 arcs span [r - thickness/2, r + thickness/2] with overlap >= 2px.
   * gaugeGeometry() is a pure non-enumerable helper exposed solely as a host
   * harness anchor. */
  var GAUGE_FALLBACK = {
    bg: '#07111D', primary: '#07111D', surface: '#132435',
    surfaceAlt: '#1C3449', text: '#F2F7FB', textDim: '#9EB3C6',
    accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  };
  var GAUGE_ARC_MAX_W = 16;
  var GAUGE_MAX_TICKS = 24;
  function gaugeHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function gaugeThemeColors() {
    var cols = (lume.theme.get() || {}).colors || {};
    return {
      bg: gaugeHex(cols.bg, GAUGE_FALLBACK.bg),
      primary: gaugeHex(cols.primary, GAUGE_FALLBACK.primary),
      surface: gaugeHex(cols.surface, GAUGE_FALLBACK.surface),
      surfaceAlt: gaugeHex(cols.surfaceAlt, GAUGE_FALLBACK.surfaceAlt),
      text: gaugeHex(cols.text, GAUGE_FALLBACK.text),
      textDim: gaugeHex(cols.textDim, GAUGE_FALLBACK.textDim),
      accent: gaugeHex(cols.accent, GAUGE_FALLBACK.accent),
      danger: gaugeHex(cols.danger, GAUGE_FALLBACK.danger),
      success: gaugeHex(cols.success, GAUGE_FALLBACK.success)
    };
  }
  function gaugeResolveColor(raw, colors, fallback) {
    if (typeof raw !== 'string' || !raw.length) return fallback;
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toUpperCase();
    if (raw === 'neutral') return colors.textDim;
    if (Object.prototype.hasOwnProperty.call(colors, raw)) return colors[raw];
    return fallback;
  }
  function gaugeResolveSize(p, userStyle) {
    if (p && typeof p.size === 'number' && isFinite(p.size) && p.size > 0) {
      return Math.max(1, Math.floor(p.size));
    }
    if (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width) && userStyle.width > 0) {
      return Math.max(1, Math.floor(userStyle.width));
    }
    if (p && p.parent && declared[p.parent] &&
        typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0) {
      return Math.max(1, Math.floor(declared[p.parent].width));
    }
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0) {
      return Math.max(1, Math.floor(__lumeScreen.w));
    }
    return 448;
  }
  function gaugeGeometry(props) {
    var p = (props && typeof props === 'object' && !Array.isArray(props)) ? props : {};
    var userStyle = (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var min = p.min === undefined ? 0 : p.min;
    var max = p.max === undefined ? 100 : p.max;
    if (typeof min !== 'number' || !isFinite(min) || typeof max !== 'number' || !isFinite(max) || max <= min) {
      throw new RangeError('lume: Gauge max must be greater than min');
    }
    var sweep = p.sweep === undefined ? 180 : p.sweep;
    if (typeof sweep !== 'number' || !isFinite(sweep) || sweep < 30 || sweep > 270) {
      throw new RangeError('lume: Gauge sweep must be 30..270');
    }
    var size = gaugeResolveSize(p, userStyle);
    var thickness = p.thickness === undefined ? 18 : p.thickness;
    if (typeof thickness !== 'number' || !isFinite(thickness) || thickness <= 0 || thickness > size / 2) {
      throw new RangeError('lume: Gauge thickness must be > 0 and <= size/2');
    }
    var ticks = p.ticks === undefined ? 0 : p.ticks;
    if (typeof ticks !== 'number' || !isFinite(ticks) || Math.floor(ticks) !== ticks || ticks < 0 || ticks > GAUGE_MAX_TICKS) {
      throw new RangeError('lume: Gauge ticks must be an integer 0..24');
    }
    var rawValue = (typeof p.value === 'number' && isFinite(p.value)) ? p.value : min;
    var value = rawValue < min ? min : (rawValue > max ? max : rawValue);
    var t = (value - min) / (max - min);
    if (t < 0) t = 0;
    else if (t > 1) t = 1;

    var cx = size / 2;
    var cy = size / 2;
    var r = (size - thickness) / 2;
    var startDeg = 270 - sweep / 2;
    var endDeg = 270 + sweep / 2;
    var valueSweep = t * sweep;
    var valueEndDeg = startDeg + valueSweep;

    var baseHeight = Math.ceil(size * 0.62);
    var height;
    if (sweep <= 180) {
      height = baseHeight;
    } else {
      var extraRad = ((sweep - 180) / 2) * Math.PI / 180;
      var arcBottom = cy + r * Math.sin(extraRad) + thickness / 2;
      var pad = Math.ceil(size * 0.08);
      height = Math.max(baseHeight, Math.min(size, Math.ceil(arcBottom) + pad));
    }

    var segments = [];
    if (Array.isArray(p.segments) && p.segments.length > 0) {
      var used = 0;
      for (var si = 0; si < p.segments.length; si++) {
        if (used >= 1) break;
        var item = p.segments[si];
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        var rawShare = item.share;
        if (typeof rawShare !== 'number' || !isFinite(rawShare) || rawShare <= 0) continue;
        var remain = 1 - used;
        var share = rawShare > remain ? remain : rawShare;
        var segFrom = startDeg + used * sweep;
        var segTo = startDeg + (used + share) * sweep;
        used += share;
        segments.push({
          share: share,
          fromDeg: segFrom,
          toDeg: segTo,
          color: item.color,
          tone: item.tone
        });
      }
    }

    var tickMarks = [];
    if (ticks > 0) {
      var rIn = r - thickness / 2;
      var rOut = r + thickness / 2;
      for (var ti = 0; ti <= ticks; ti++) {
        var deg = startDeg + (sweep * ti) / ticks;
        var rad = deg * Math.PI / 180;
        var cosA = Math.cos(rad);
        var sinA = Math.sin(rad);
        tickMarks.push({
          deg: deg,
          x1: Math.round(cx + rIn * cosA),
          y1: Math.round(cy + rIn * sinA),
          x2: Math.round(cx + rOut * cosA),
          y2: Math.round(cy + rOut * sinA)
        });
      }
    }

    return {
      size: size,
      width: size,
      height: height,
      cx: cx,
      cy: cy,
      r: r,
      thickness: thickness,
      min: min,
      max: max,
      value: value,
      t: t,
      sweep: sweep,
      startDeg: startDeg,
      endDeg: endDeg,
      valueSweep: valueSweep,
      valueEndDeg: valueEndDeg,
      segments: segments,
      ticks: ticks,
      tickMarks: tickMarks
    };
  }
  function gaugeDrawArc(c, cx, cy, r, fromDeg, toDeg, thickness, colorHex, maxR) {
    var icx = Math.round(cx);
    var icy = Math.round(cy);
    var w = Math.max(1, Math.round(thickness));
    if (w <= GAUGE_ARC_MAX_W) {
      var ir = Math.max(0, Math.min(maxR, Math.round(r)));
      c.arc(icx, icy, ir, fromDeg, toDeg, w, colorHex);
      return;
    }
    var half = thickness / 2;
    var halfBand = GAUGE_ARC_MAX_W / 2;
    var lo = Math.max(0, Math.min(maxR, Math.round(r - half + halfBand)));
    var hi = Math.max(0, Math.min(maxR, Math.round(r + half - halfBand)));
    if (lo >= hi) {
      c.arc(icx, icy, lo, fromDeg, toDeg, GAUGE_ARC_MAX_W, colorHex);
      return;
    }
    var steps = Math.max(1, Math.ceil((hi - lo) / (GAUGE_ARC_MAX_W - 2)));
    for (var s = 0; s <= steps; s++) {
      var ri = Math.round(lo + (hi - lo) * s / steps);
      c.arc(icx, icy, ri, fromDeg, toDeg, GAUGE_ARC_MAX_W, colorHex);
    }
  }
  function Gauge(props) {
    var isObj = props && typeof props === 'object' && !Array.isArray(props);
    var p = isObj ? props : null;
    var userStyle = (p && p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var parentId = p ? p.parent : undefined;
    var disposed = false;
    var childNodes = [];

    function finish(root) {
      cleanups[root] = function () {
        if (disposed) return;
        disposed = true;
        for (var ci = 0; ci < childNodes.length; ci++) {
          if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[ci]);
        }
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
        lume.removeChild(root);
      };
      return root;
    }

    if (!p) {
      var emptyW = gaugeResolveSize(null, null);
      return finish(View({
        style: { width: emptyW, height: 0, padding: 0, gap: 0, borderRadius: 0, scroll: 'none' }
      }, []));
    }

    var geo = gaugeGeometry(p);
    var colors = gaugeThemeColors();
    var trackHex = gaugeResolveColor(p.trackColor, colors, colors.surfaceAlt);
    var valueHex = gaugeResolveColor(p.color, colors, colors.accent);
    var tickHex = colors.textDim;
    var bgHex = (userStyle && typeof userStyle.background === 'string')
      ? gaugeResolveColor(userStyle.background, colors, null) : null;

    var segDraws = [];
    for (var si = 0; si < geo.segments.length; si++) {
      var seg = geo.segments[si];
      var sc = gaugeResolveColor(seg.color, colors, null);
      if (sc === null) sc = gaugeResolveColor(seg.tone, colors, null);
      if (sc === null) sc = trackHex;
      segDraws.push({ fromDeg: seg.fromDeg, toDeg: seg.toDeg, color: sc });
    }

    var rootStyle = {
      width: geo.width,
      height: geo.height,
      padding: 0,
      gap: 0,
      borderRadius: 0,
      scroll: 'none'
    };
    var hasExplicitSize = typeof p.size === 'number' && isFinite(p.size) && p.size > 0;
    if (userStyle) {
      Object.keys(userStyle).forEach(function (k) {
        if (k === 'fontSize') return;
        if (k === 'width' && hasExplicitSize) return;
        if (k === 'background') {
          if (bgHex !== null) rootStyle.background = bgHex;
          return;
        }
        rootStyle[k] = userStyle[k];
      });
    }

    var root = View({ parent: parentId, style: rootStyle }, []);
    var screen = (typeof __lumeScreen === 'object' && __lumeScreen) ? __lumeScreen : { w: 480, h: 480 };
    var canvasW = Math.max(1, Math.min(screen.w > 0 ? Math.floor(screen.w) : 480, geo.width));
    var canvasH = Math.max(1, Math.min(screen.h > 0 ? Math.floor(screen.h) : 480, geo.height));
    var maxR = screen.w > 0 ? Math.floor(screen.w) : 480;

    var canvas = Canvas({
      parent: root,
      width: canvasW,
      height: canvasH,
      style: { position: 'absolute', x: 0, y: 0, scroll: 'none' },
      onDraw: function (c) {
        c.clear();
        if (bgHex !== null) {
          c.fillColor(bgHex);
          c.fillRect(0, 0, canvasW, canvasH);
        }
        gaugeDrawArc(c, geo.cx, geo.cy, geo.r, geo.startDeg, geo.endDeg, geo.thickness, trackHex, maxR);
        for (var j = 0; j < segDraws.length; j++) {
          gaugeDrawArc(c, geo.cx, geo.cy, geo.r, segDraws[j].fromDeg, segDraws[j].toDeg, geo.thickness, segDraws[j].color, maxR);
        }
        if (geo.t > 0) {
          gaugeDrawArc(c, geo.cx, geo.cy, geo.r, geo.startDeg, geo.valueEndDeg, geo.thickness, valueHex, maxR);
        }
        for (var ti = 0; ti < geo.tickMarks.length; ti++) {
          var tm = geo.tickMarks[ti];
          c.line(tm.x1, tm.y1, tm.x2, tm.y2, tickHex, 1);
        }
      }
    });
    childNodes.push(canvas);

    var labelStr = (typeof p.label === 'string' && p.label.length > 0) ? p.label : '';
    var captionStr = (typeof p.caption === 'string' && p.caption.length > 0) ? p.caption : '';
    if (labelStr.length > 0 || captionStr.length > 0) {
      var labelFontSize = (userStyle && typeof userStyle.fontSize === 'number' &&
        isFinite(userStyle.fontSize) && userStyle.fontSize > 0)
        ? Math.max(1, Math.round(userStyle.fontSize)) : 20;
      var captionFontSize = 13;
      var labelH = labelStr.length > 0 ? (labelFontSize + 4) : 0;
      var captionH = captionStr.length > 0 ? (captionFontSize + 3) : 0;
      var textGap = (labelStr.length > 0 && captionStr.length > 0) ? 2 : 0;
      var blockH = labelH + textGap + captionH;
      var innerW = Math.floor(geo.width - 2 * geo.thickness - 8);
      if (innerW < 16) innerW = geo.width;
      var textX = Math.floor((geo.width - innerW) / 2);
      var baseY = Math.max(0, Math.min(Math.round(geo.cy), geo.height - blockH));
      var curY = baseY;
      if (labelStr.length > 0) {
        var labelNode = Text({
          parent: root,
          text: labelStr,
          style: {
            position: 'absolute',
            x: textX,
            y: curY,
            width: innerW,
            height: labelH,
            fontSize: labelFontSize,
            color: colors.text,
            textAlign: 'center',
            longMode: 'dots',
            scroll: 'none'
          }
        });
        childNodes.push(labelNode);
        curY += labelH + textGap;
      }
      if (captionStr.length > 0) {
        var captionNode = Text({
          parent: root,
          text: captionStr,
          style: {
            position: 'absolute',
            x: textX,
            y: curY,
            width: innerW,
            height: captionH,
            fontSize: captionFontSize,
            color: colors.textDim,
            textAlign: 'center',
            longMode: 'dots',
            scroll: 'none'
          }
        });
        childNodes.push(captionNode);
      }
    }

    return finish(root);
  }
  shell.Gauge = Gauge;
  /* Internal harness anchor: node-free radial geometry, intentionally
   * non-enumerable so the JS <-> .d.ts contract gate sees only public APIs. */
  Object.defineProperty(shell, 'gaugeGeometry', { value: gaugeGeometry, enumerable: false });
  /* r370: star rating display and interactive picker (lume.ui.shell.Rating).
   * Pure View + Text implementation: zero Canvas, zero timers, zero effects,
   * zero extra pause hooks, zero C or prelude changes. Every Montserrat
   * firmware font covers ASCII 32..126 including '*' (0x2A), so rendering
   * '*' glyphs inside fixed size x size slots needs no Canvas buffer.
   * Half-stars (value - floor(value) >= 0.5) are tinted with the 50% sRGB
   * midpoint between textDim and the resolved tone colour. */
  var RATING_FALLBACK = {
    bg: '#07111D', primary: '#07111D', surface: '#132435',
    surfaceAlt: '#1C3449', text: '#F2F7FB', textDim: '#9EB3C6',
    accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  };
  function ratingHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function ratingThemeColors() {
    var cols = (lume.theme.get() || {}).colors || {};
    return {
      bg: ratingHex(cols.bg, RATING_FALLBACK.bg),
      primary: ratingHex(cols.primary, RATING_FALLBACK.primary),
      surface: ratingHex(cols.surface, RATING_FALLBACK.surface),
      surfaceAlt: ratingHex(cols.surfaceAlt, RATING_FALLBACK.surfaceAlt),
      text: ratingHex(cols.text, RATING_FALLBACK.text),
      textDim: ratingHex(cols.textDim, RATING_FALLBACK.textDim),
      accent: ratingHex(cols.accent, RATING_FALLBACK.accent),
      danger: ratingHex(cols.danger, RATING_FALLBACK.danger),
      success: ratingHex(cols.success, RATING_FALLBACK.success)
    };
  }
  function ratingResolveStyleColor(raw, colors) {
    if (typeof raw !== 'string') return null;
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toUpperCase();
    if (Object.prototype.hasOwnProperty.call(colors, raw)) return colors[raw];
    return null;
  }
  function ratingBlendHex(hexA, hexB) {
    var a = parseInt(hexA.slice(1), 16);
    var b = parseInt(hexB.slice(1), 16);
    var r = (((a >> 16) & 255) + ((b >> 16) & 255)) >> 1;
    var g = (((a >> 8) & 255) + ((b >> 8) & 255)) >> 1;
    var bl = ((a & 255) + (b & 255)) >> 1;
    var out = ((r << 16) | (g << 8) | bl).toString(16).toUpperCase();
    while (out.length < 6) out = '0' + out;
    return '#' + out;
  }
  function Rating(props) {
    var isObj = props && typeof props === 'object' && !Array.isArray(props);
    var p = isObj ? props : null;
    var userStyle = (p && p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var parentId = p ? p.parent : undefined;
    var disposed = false;
    var childNodes = [];

    function finish(root) {
      cleanups[root] = function () {
        if (disposed) return;
        disposed = true;
        for (var ci = 0; ci < childNodes.length; ci++) {
          if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[ci]);
        }
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
        lume.removeChild(root);
      };
      return root;
    }

    if (!p) {
      return finish(View({
        style: { width: 0, height: 0, padding: 0, gap: 0, borderRadius: 0, scroll: 'none' }
      }, []));
    }

    var max = 5;
    if (p.max !== undefined) {
      if (typeof p.max !== 'number' || !isFinite(p.max) || Math.floor(p.max) !== p.max || p.max < 1 || p.max > 10) {
        throw new RangeError('lume: Rating max must be an integer 1..10');
      }
      max = p.max;
    }

    var size = 24;
    if (p.size !== undefined) {
      if (typeof p.size !== 'number' || !isFinite(p.size) || p.size < 12 || p.size > 48) {
        throw new RangeError('lume: Rating size must be a finite number 12..48');
      }
      size = Math.round(p.size);
    }

    var defaultGap = Math.max(2, Math.round(size * 0.25));
    var gap = (typeof p.gap === 'number' && isFinite(p.gap) && p.gap >= 0) ? Math.round(p.gap) : defaultGap;

    var rawVal = (typeof p.value === 'number' && isFinite(p.value)) ? p.value : 0;
    var clamped = Math.max(0, Math.min(max, rawVal));
    var fullCount = Math.floor(clamped);
    var hasHalf = clamped < max && (clamped - fullCount) >= 0.5;

    var tone = (p.tone === 'accent' || p.tone === 'success' || p.tone === 'danger') ? p.tone : 'accent';
    var interactive = p.interactive === true;
    var onRate = typeof p.onRate === 'function' ? p.onRate : null;

    var colors = ratingThemeColors();
    var toneHex = colors[tone];
    var dimHex = colors.textDim;
    var halfHex = ratingBlendHex(dimHex, toneHex);
    var glyphFont = Math.max(12, Math.round(size * 0.8));

    var naturalWidth = size * max + gap * (max - 1);
    var hasExplicitWidth = typeof p.width === 'number' && isFinite(p.width) && p.width > 0;
    var totalWidth = hasExplicitWidth ? Math.floor(p.width)
      : (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width) && userStyle.width > 0)
        ? Math.floor(userStyle.width) : naturalWidth;

    var slotNodes = [];
    for (var k = 0; k < max; k++) {
      var ink = k < fullCount ? toneHex : (hasHalf && k === fullCount ? halfHex : dimHex);
      var starText = Text({
        text: '*',
        style: {
          width: '100%',
          height: 'auto',
          fontSize: glyphFont,
          color: ink,
          textAlign: 'center',
          longMode: 'clip',
          scroll: 'none'
        }
      });
      var slotStyle = {
        x: k * (size + gap),
        y: 0,
        width: size,
        height: size,
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 0,
        gap: 0,
        borderRadius: 0,
        scroll: 'none'
      };
      var slotProps = { style: slotStyle };
      if (interactive && onRate) {
        slotProps.onPress = (function (starIndex) {
          return function () {
            if (disposed) return;
            onRate(starIndex);
          };
        })(k + 1);
      }
      var slotView = View(slotProps, [starText]);
      childNodes.push(starText, slotView);
      slotNodes.push(slotView);
    }

    var rootStyle = {
      width: totalWidth,
      height: size,
      padding: 0,
      gap: 0,
      borderRadius: 0,
      scroll: 'none'
    };
    if (userStyle) {
      Object.keys(userStyle).forEach(function (key) {
        if (key === 'width' && hasExplicitWidth) return;
        if (key === 'background' || key === 'borderColor') {
          var resolved = ratingResolveStyleColor(userStyle[key], colors);
          if (resolved !== null) rootStyle[key] = resolved;
          return;
        }
        rootStyle[key] = userStyle[key];
      });
    }

    var root = View({ parent: parentId, style: rootStyle }, slotNodes);
    return finish(root);
  }
  shell.Rating = Rating;
  /* r371: top header toolbar component (lume.ui.shell.Toolbar).
   * Pure View + Text implementation: zero Canvas, zero timers, zero effects,
   * zero extra pause hooks, zero C or prelude changes. Supports optional
   * leading action slot, title + optional subtitle column, up to 3 trailing
   * action slots laid out right-to-left in array order, optional bottom status
   * summary line, and optional 1px textDim bottom divider outside bar height. */
  var TOOLBAR_FALLBACK = {
    bg: '#07111D', primary: '#07111D', surface: '#132435',
    surfaceAlt: '#1C3449', text: '#F2F7FB', textDim: '#9EB3C6',
    accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  };
  function toolbarHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function toolbarThemeColors() {
    var cols = (lume.theme.get() || {}).colors || {};
    return {
      bg: toolbarHex(cols.bg, TOOLBAR_FALLBACK.bg),
      primary: toolbarHex(cols.primary, TOOLBAR_FALLBACK.primary),
      surface: toolbarHex(cols.surface, TOOLBAR_FALLBACK.surface),
      surfaceAlt: toolbarHex(cols.surfaceAlt, TOOLBAR_FALLBACK.surfaceAlt),
      text: toolbarHex(cols.text, TOOLBAR_FALLBACK.text),
      textDim: toolbarHex(cols.textDim, TOOLBAR_FALLBACK.textDim),
      accent: toolbarHex(cols.accent, TOOLBAR_FALLBACK.accent),
      danger: toolbarHex(cols.danger, TOOLBAR_FALLBACK.danger),
      success: toolbarHex(cols.success, TOOLBAR_FALLBACK.success)
    };
  }
  function toolbarResolveStyleColor(raw, colors) {
    if (typeof raw !== 'string') return null;
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toUpperCase();
    if (Object.prototype.hasOwnProperty.call(colors, raw)) return colors[raw];
    return null;
  }
  function toolbarResolveWidth(p, userStyle) {
    if (p && typeof p.width === 'number' && isFinite(p.width) && p.width > 0) {
      return Math.max(1, Math.floor(p.width));
    }
    if (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width) && userStyle.width > 0) {
      return Math.max(1, Math.floor(userStyle.width));
    }
    if (p && p.parent && declared[p.parent] &&
        typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0) {
      return Math.max(1, Math.floor(declared[p.parent].width));
    }
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0) {
      return Math.max(1, Math.floor(__lumeScreen.w));
    }
    return 448;
  }
  function toolbarValidAction(a) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
    if (typeof a.label !== 'string' || a.label.length === 0) return null;
    var id = (typeof a.id === 'string' && a.id.length > 0) ? a.id : a.label;
    var tone = (a.tone === 'text' || a.tone === 'accent' || a.tone === 'danger' || a.tone === 'success')
      ? a.tone : 'text';
    return {
      label: a.label,
      id: id,
      disabled: a.disabled === true,
      tone: tone
    };
  }
  function Toolbar(props) {
    var isObj = props && typeof props === 'object' && !Array.isArray(props);
    var p = isObj ? props : null;
    var userStyle = (p && p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var parentId = p ? p.parent : undefined;
    var disposed = false;
    var childNodes = [];

    function finish(root) {
      cleanups[root] = function () {
        if (disposed) return;
        disposed = true;
        for (var ci = 0; ci < childNodes.length; ci++) {
          if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[ci]);
        }
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
        lume.removeChild(root);
      };
      return root;
    }

    if (!p) {
      return finish(View({
        style: { width: 0, height: 0, padding: 0, gap: 0, borderRadius: 0, scroll: 'none' }
      }, []));
    }

    var validActions = [];
    if (Array.isArray(p.actions)) {
      if (p.actions.length > 3) {
        throw new RangeError('lume: Toolbar actions accepts at most 3 items');
      }
      for (var ai = 0; ai < p.actions.length; ai++) {
        var act = toolbarValidAction(p.actions[ai]);
        if (act) validActions.push(act);
      }
    }

    var leadingRaw = Array.isArray(p.leading) ? p.leading[0] : p.leading;
    var leading = toolbarValidAction(leadingRaw);

    var titleStr = (typeof p.title === 'string' && p.title.length > 0) ? p.title : '';
    var subtitleStr = (typeof p.subtitle === 'string' && p.subtitle.length > 0) ? p.subtitle : '';
    var statusStr = (typeof p.status === 'string' && p.status.length > 0) ? p.status : '';
    var align = p.align === 'center' ? 'center' : 'left';

    var titleFontSize = (typeof p.titleFontSize === 'number' && isFinite(p.titleFontSize) && p.titleFontSize > 0)
      ? Math.max(1, Math.round(p.titleFontSize)) : 18;
    var captionFontSize = (typeof p.captionFontSize === 'number' && isFinite(p.captionFontSize) && p.captionFontSize > 0)
      ? Math.max(1, Math.round(p.captionFontSize)) : 12;
    var showDivider = p.divider !== false;
    var onAction = typeof p.onAction === 'function' ? p.onAction : null;

    var colors = toolbarThemeColors();
    var rootWidth = toolbarResolveWidth(p, userStyle);
    var hasExplicitWidth = typeof p.width === 'number' && isFinite(p.width) && p.width > 0;
    var leadingSize = (typeof p.leadingSize === 'number' && isFinite(p.leadingSize) && p.leadingSize > 0)
      ? Math.max(1, Math.round(p.leadingSize)) : 40;
    var totalSlots = (leading ? 1 : 0) + validActions.length;
    var slotW = (totalSlots > 0 && totalSlots * leadingSize > rootWidth)
      ? Math.max(1, Math.floor(rootWidth / totalSlots)) : leadingSize;

    var titleLineH = titleFontSize + 6;
    var captionLineH = captionFontSize + 6;
    var subtitleExtra = subtitleStr.length > 0 ? captionLineH : 0;
    var statusLineH = statusStr.length > 0 ? (captionFontSize + 8) : 0;
    var defaultBarH = 56 + subtitleExtra + statusLineH;
    var barHeight = (typeof p.height === 'number' && isFinite(p.height) && p.height > 0)
      ? Math.max(1, Math.round(p.height))
      : ((userStyle && typeof userStyle.height === 'number' && isFinite(userStyle.height) && userStyle.height > 0)
        ? Math.max(1, Math.round(userStyle.height)) : defaultBarH);
    var statusH = statusLineH > 0 ? Math.min(statusLineH, Math.max(1, Math.floor(barHeight / 2))) : 0;
    var topRowH = Math.max(1, barHeight - statusH);
    var rootHeight = barHeight + (showDivider ? 1 : 0);

    var leadingW = leading ? slotW : 0;
    var actionsW = validActions.length * slotW;
    var titleColX = leadingW;
    var titleColW = Math.max(0, rootWidth - leadingW - actionsW);

    function makeSlot(item, slotX) {
      var ink = item.disabled ? colors.textDim : colors[item.tone];
      var labelNode = Text({
        text: item.label,
        style: {
          width: '100%',
          height: 'auto',
          fontSize: captionFontSize,
          color: ink,
          textAlign: 'center',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      var slotProps = {
        style: {
          x: slotX,
          y: 0,
          width: slotW,
          height: topRowH,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 0,
          gap: 0,
          borderRadius: 8,
          scroll: 'none'
        }
      };
      if (!item.disabled && onAction) {
        slotProps.onPress = (function (actId) {
          return function () {
            if (disposed) return;
            onAction(actId);
          };
        })(item.id);
      }
      var slotView = View(slotProps, [labelNode]);
      childNodes.push(labelNode, slotView);
      return slotView;
    }

    var rootChildren = [];

    if (leading) {
      rootChildren.push(makeSlot(leading, 0));
    }

    var titleChildren = [];
    var innerPad = titleColW >= 24 ? 8 : 0;
    var innerW = Math.max(0, titleColW - innerPad * 2);
    var titleY = 0;
    var subtitleY = 0;
    if (titleStr.length > 0 && subtitleStr.length > 0) {
      var blockH = titleLineH + 2 + captionLineH;
      titleY = Math.max(0, Math.floor((topRowH - blockH) / 2));
      subtitleY = titleY + titleLineH + 2;
    } else if (titleStr.length > 0) {
      titleY = Math.max(0, Math.floor((topRowH - titleLineH) / 2));
    } else if (subtitleStr.length > 0) {
      subtitleY = Math.max(0, Math.floor((topRowH - captionLineH) / 2));
    }
    if (titleStr.length > 0) {
      var titleNode = Text({
        text: titleStr,
        style: {
          x: innerPad,
          y: titleY,
          width: innerW,
          height: titleLineH,
          fontSize: titleFontSize,
          color: colors.text,
          textAlign: align,
          longMode: 'dots',
          scroll: 'none'
        }
      });
      childNodes.push(titleNode);
      titleChildren.push(titleNode);
    }
    if (subtitleStr.length > 0) {
      var subtitleNode = Text({
        text: subtitleStr,
        style: {
          x: innerPad,
          y: subtitleY,
          width: innerW,
          height: captionLineH,
          fontSize: captionFontSize,
          color: colors.textDim,
          textAlign: 'left',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      childNodes.push(subtitleNode);
      titleChildren.push(subtitleNode);
    }
    var titleCol = View({
      style: {
        x: titleColX,
        y: 0,
        width: titleColW,
        height: topRowH,
        flexGrow: 1,
        padding: 0,
        gap: 0,
        borderRadius: 0,
        scroll: 'none'
      }
    }, titleChildren);
    childNodes.push(titleCol);
    rootChildren.push(titleCol);

    for (var j = 0; j < validActions.length; j++) {
      var actionX = rootWidth - (j + 1) * slotW;
      rootChildren.push(makeSlot(validActions[j], actionX));
    }

    if (statusStr.length > 0) {
      var statusPadX = rootWidth >= 24 ? 12 : 0;
      var statusW = Math.max(1, rootWidth - statusPadX * 2);
      var statusNode = Text({
        text: statusStr,
        style: {
          x: statusPadX,
          y: topRowH,
          width: statusW,
          height: statusH,
          fontSize: captionFontSize,
          color: colors.textDim,
          textAlign: 'left',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      childNodes.push(statusNode);
      rootChildren.push(statusNode);
    }

    if (showDivider) {
      var dividerNode = View({
        style: {
          x: 0,
          y: barHeight,
          width: rootWidth,
          height: 1,
          background: colors.textDim,
          padding: 0,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, []);
      childNodes.push(dividerNode);
      rootChildren.push(dividerNode);
    }

    var rootStyle = {
      width: rootWidth,
      height: rootHeight,
      background: colors.surface,
      padding: 0,
      gap: 0,
      borderRadius: 0,
      scroll: 'none'
    };
    if (userStyle) {
      Object.keys(userStyle).forEach(function (key) {
        if (key === 'width' && hasExplicitWidth) return;
        if (key === 'height') return;
        if (key === 'background' || key === 'borderColor') {
          var resolved = toolbarResolveStyleColor(userStyle[key], colors);
          if (resolved !== null) rootStyle[key] = resolved;
          return;
        }
        rootStyle[key] = userStyle[key];
      });
    }

    var root = View({ parent: parentId, style: rootStyle }, rootChildren);
    return finish(root);
  }
  shell.Toolbar = Toolbar;
  /* r372: hierarchical tree component (lume.ui.shell.Tree).
   * Pure View + Text implementation: zero Canvas, zero timers, zero effects,
   * zero extra pause hooks, zero C or prelude changes. Controlled static tree
   * flattened in depth-first pre-order using explicit expanded keys (or
   * dot-separated path keys '0.1.2'). Each row is an absolute View at
   * y = index * rowHeight with an indent-wide chevron slot at x = depth * indent
   * (omitted on leaves, which register zero press handlers) and a label slot at
   * x = (depth + 1) * indent spanning the remaining width. When maxRows > 0 and
   * flattened rows exceed maxRows, the first maxRows data rows are rendered and
   * one non-interactive '...' row is appended at index maxRows. */
  var TREE_FALLBACK = {
    bg: '#07111D', primary: '#07111D', surface: '#132435',
    surfaceAlt: '#1C3449', text: '#F2F7FB', textDim: '#9EB3C6',
    accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  };
  function treeHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function treeThemeColors() {
    var cols = (lume.theme.get() || {}).colors || {};
    return {
      bg: treeHex(cols.bg, TREE_FALLBACK.bg),
      primary: treeHex(cols.primary, TREE_FALLBACK.primary),
      surface: treeHex(cols.surface, TREE_FALLBACK.surface),
      surfaceAlt: treeHex(cols.surfaceAlt, TREE_FALLBACK.surfaceAlt),
      text: treeHex(cols.text, TREE_FALLBACK.text),
      textDim: treeHex(cols.textDim, TREE_FALLBACK.textDim),
      accent: treeHex(cols.accent, TREE_FALLBACK.accent),
      danger: treeHex(cols.danger, TREE_FALLBACK.danger),
      success: treeHex(cols.success, TREE_FALLBACK.success)
    };
  }
  function treeResolveStyleColor(raw, colors) {
    if (typeof raw !== 'string') return null;
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toUpperCase();
    if (Object.prototype.hasOwnProperty.call(colors, raw)) return colors[raw];
    return null;
  }
  function treeResolveWidth(p, userStyle) {
    if (p && typeof p.width === 'number' && isFinite(p.width) && p.width > 0) {
      return Math.max(1, Math.floor(p.width));
    }
    if (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width) && userStyle.width > 0) {
      return Math.max(1, Math.floor(userStyle.width));
    }
    if (p && p.parent && declared[p.parent] &&
        typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0) {
      return Math.max(1, Math.floor(declared[p.parent].width));
    }
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0) {
      return Math.max(1, Math.floor(__lumeScreen.w));
    }
    return 448;
  }
  function treeIsValidItem(it) {
    return !!(it && typeof it === 'object' && !Array.isArray(it) &&
      typeof it.label === 'string' && it.label.length > 0);
  }
  function treeHasValidChildren(it) {
    if (!Array.isArray(it.children) || it.children.length === 0) return false;
    for (var i = 0; i < it.children.length; i++) {
      if (treeIsValidItem(it.children[i])) return true;
    }
    return false;
  }
  function treeToneColor(tone, colors) {
    if (tone === 'text' || tone === 'textDim' || tone === 'accent' ||
        tone === 'danger' || tone === 'success') {
      return colors[tone];
    }
    return colors.text;
  }
  function Tree(props) {
    var isObj = props && typeof props === 'object' && !Array.isArray(props);
    var p = isObj ? props : null;
    var userStyle = (p && p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var parentId = p ? p.parent : undefined;
    var disposed = false;
    var childNodes = [];

    function finish(root) {
      cleanups[root] = function () {
        if (disposed) return;
        disposed = true;
        for (var ci = 0; ci < childNodes.length; ci++) {
          if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[ci]);
        }
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
        lume.removeChild(root);
      };
      return root;
    }

    if (!p || !Array.isArray(p.items) || p.items.length === 0) {
      return finish(View({
        parent: parentId,
        style: { width: 0, height: 0, padding: 0, gap: 0, borderRadius: 0, scroll: 'none' }
      }, []));
    }

    var expandedMap = Object.create(null);
    if (Array.isArray(p.expanded)) {
      for (var ei = 0; ei < p.expanded.length; ei++) {
        if (typeof p.expanded[ei] === 'string' && p.expanded[ei].length > 0) {
          expandedMap[p.expanded[ei]] = true;
        }
      }
    }

    var colors = treeThemeColors();
    var flat = [];
    function walk(list, depth, prefix, ancestors) {
      if (depth >= 32) return;
      for (var i = 0; i < list.length; i++) {
        var item = list[i];
        if (!treeIsValidItem(item)) continue;
        if (ancestors.indexOf(item) >= 0) continue;
        var pathKey = prefix ? (prefix + '.' + i) : String(i);
        var nodeKey = (typeof item.key === 'string' && item.key.length > 0) ? item.key : pathKey;
        var expandable = treeHasValidChildren(item);
        var isExpanded = expandable && (expandedMap[nodeKey] === true || expandedMap[pathKey] === true);
        var detailStr = (typeof item.detail === 'string' && item.detail.length > 0) ? item.detail : '';
        flat.push({
          key: nodeKey,
          pathKey: pathKey,
          label: item.label,
          detail: detailStr,
          depth: depth,
          expandable: expandable,
          expanded: isExpanded,
          toneColor: treeToneColor(item.tone, colors)
        });
        if (isExpanded) {
          ancestors.push(item);
          walk(item.children, depth + 1, pathKey, ancestors);
          ancestors.pop();
        }
      }
    }
    walk(p.items, 0, '', []);

    if (flat.length === 0) {
      return finish(View({
        parent: parentId,
        style: { width: 0, height: 0, padding: 0, gap: 0, borderRadius: 0, scroll: 'none' }
      }, []));
    }

    var indent = (typeof p.indent === 'number' && isFinite(p.indent) && p.indent > 0)
      ? Math.max(1, Math.round(p.indent)) : 16;
    var rowHeight = (typeof p.rowHeight === 'number' && isFinite(p.rowHeight) && p.rowHeight > 0)
      ? Math.max(1, Math.round(p.rowHeight)) : 40;
    var fontSize = (typeof p.fontSize === 'number' && isFinite(p.fontSize) && p.fontSize > 0)
      ? Math.max(1, Math.round(p.fontSize)) : 15;
    var detailFontSize = Math.max(11, fontSize - 2);
    var chevronCollapsed = (typeof p.chevronCollapsed === 'string' && p.chevronCollapsed.length > 0)
      ? p.chevronCollapsed : '+';
    var chevronExpanded = (typeof p.chevronExpanded === 'string' && p.chevronExpanded.length > 0)
      ? p.chevronExpanded : '-';
    var onToggle = typeof p.onToggle === 'function' ? p.onToggle : null;
    var maxRows = (typeof p.maxRows === 'number' && isFinite(p.maxRows) && p.maxRows > 0)
      ? Math.floor(p.maxRows) : 0;

    var rootWidth = treeResolveWidth(p, userStyle);
    var hasExplicitWidth = typeof p.width === 'number' && isFinite(p.width) && p.width > 0;

    var truncated = maxRows > 0 && flat.length > maxRows;
    var visibleCount = truncated ? maxRows : flat.length;
    var totalRows = visibleCount + (truncated ? 1 : 0);
    var rootHeight = totalRows * rowHeight;

    var labelH = Math.min(rowHeight, fontSize + 6);
    var labelY = Math.max(0, Math.floor((rowHeight - labelH) / 2));
    var detailH = Math.min(rowHeight, detailFontSize + 6);
    var detailY = Math.max(0, Math.floor((rowHeight - detailH) / 2));

    var rootChildren = [];
    for (var ri = 0; ri < visibleCount; ri++) {
      var row = flat[ri];
      var rowY = ri * rowHeight;
      var chevX = row.depth * indent;
      var labelX = chevX + indent;
      var labelW = Math.max(0, rootWidth - labelX);
      var rowChildren = [];

      if (row.expandable) {
        var chevNode = Text({
          text: row.expanded ? chevronExpanded : chevronCollapsed,
          style: {
            x: chevX,
            y: labelY,
            width: indent,
            height: labelH,
            fontSize: fontSize,
            color: row.expanded ? colors.accent : colors.textDim,
            textAlign: 'center',
            longMode: 'dots',
            scroll: 'none'
          }
        });
        childNodes.push(chevNode);
        rowChildren.push(chevNode);
      }

      if (row.detail.length > 0) {
        var detailGap = labelW >= 40 ? 8 : 0;
        var estDetailW = Math.ceil(row.detail.length * detailFontSize * 0.65) + 4;
        var maxDetailW = Math.floor(labelW * 0.45);
        var detailW = Math.max(0, Math.min(estDetailW, maxDetailW));
        var labelPartW = Math.max(0, labelW - detailW - (detailW > 0 ? detailGap : 0));
        var lblText = Text({
          text: row.label,
          style: {
            x: 0,
            y: labelY,
            width: labelPartW,
            height: labelH,
            fontSize: fontSize,
            color: row.toneColor,
            textAlign: 'left',
            longMode: 'dots',
            scroll: 'none'
          }
        });
        var detText = Text({
          text: row.detail,
          style: {
            x: labelPartW + (detailW > 0 ? detailGap : 0),
            y: detailY,
            width: detailW,
            height: detailH,
            fontSize: detailFontSize,
            color: colors.textDim,
            textAlign: 'right',
            longMode: 'dots',
            scroll: 'none'
          }
        });
        var labelSlot = View({
          style: {
            x: labelX,
            y: 0,
            width: labelW,
            height: rowHeight,
            padding: 0,
            gap: 0,
            borderRadius: 0,
            scroll: 'none'
          }
        }, [lblText, detText]);
        childNodes.push(lblText, detText, labelSlot);
        rowChildren.push(labelSlot);
      } else {
        var soloLabel = Text({
          text: row.label,
          style: {
            x: labelX,
            y: labelY,
            width: labelW,
            height: labelH,
            fontSize: fontSize,
            color: row.toneColor,
            textAlign: 'left',
            longMode: 'dots',
            scroll: 'none'
          }
        });
        childNodes.push(soloLabel);
        rowChildren.push(soloLabel);
      }

      var rowProps = {
        style: {
          x: 0,
          y: rowY,
          width: rootWidth,
          height: rowHeight,
          padding: 0,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      };
      if (row.expandable && onToggle) {
        rowProps.onPress = (function (nodeKey, nextExpanded) {
          return function () {
            if (disposed) return;
            onToggle(nodeKey, nextExpanded);
          };
        })(row.key, !row.expanded);
      }
      var rowView = View(rowProps, rowChildren);
      childNodes.push(rowView);
      rootChildren.push(rowView);
    }

    if (truncated) {
      var ellY = visibleCount * rowHeight;
      var ellText = Text({
        text: '...',
        style: {
          x: indent,
          y: labelY,
          width: Math.max(0, rootWidth - indent),
          height: labelH,
          fontSize: fontSize,
          color: colors.textDim,
          textAlign: 'left',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      var ellRow = View({
        style: {
          x: 0,
          y: ellY,
          width: rootWidth,
          height: rowHeight,
          padding: 0,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, [ellText]);
      childNodes.push(ellText, ellRow);
      rootChildren.push(ellRow);
    }

    var rootStyle = {
      width: rootWidth,
      height: rootHeight,
      background: colors.surface,
      padding: 0,
      gap: 0,
      borderRadius: 0,
      scroll: 'none'
    };
    if (userStyle) {
      Object.keys(userStyle).forEach(function (key) {
        if (key === 'width' && hasExplicitWidth) return;
        if (key === 'height') return;
        if (key === 'background' || key === 'borderColor') {
          var resolved = treeResolveStyleColor(userStyle[key], colors);
          if (resolved !== null) rootStyle[key] = resolved;
          return;
        }
        rootStyle[key] = userStyle[key];
      });
    }

    var root = View({ parent: parentId, style: rootStyle }, rootChildren);
    return finish(root);
  }
  shell.Tree = Tree;
  /* r373: horizontal path navigation breadcrumb bar (lume.ui.shell.Breadcrumb).
   * Pure View + Text implementation: zero Canvas, zero timers, zero effects,
   * zero extra pause hooks, zero C or prelude changes. Renders root-first
   * path segments as horizontal flex-row View slots (each holding a single-line
   * Text with longMode:'dots') interleaved with textDim separator Texts (none
   * after the final segment). When collapse !== false and the full trail
   * exceeds root width, keeps the first segment and the trailing keepTail
   * segments, collapsing the middle into one non-interactive '...' segment. */
  var BC_FALLBACK = {
    bg: '#07111D', primary: '#07111D', surface: '#132435',
    surfaceAlt: '#1C3449', text: '#F2F7FB', textDim: '#9EB3C6',
    accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  };
  var BC_MAX_ITEMS = 12;
  var BC_SEGMENT_GAP = 6;
  var BC_MIN_TOUCH = 48;
  function bcHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function bcThemeColors() {
    var cols = (lume.theme.get() || {}).colors || {};
    return {
      bg: bcHex(cols.bg, BC_FALLBACK.bg),
      primary: bcHex(cols.primary, BC_FALLBACK.primary),
      surface: bcHex(cols.surface, BC_FALLBACK.surface),
      surfaceAlt: bcHex(cols.surfaceAlt, BC_FALLBACK.surfaceAlt),
      text: bcHex(cols.text, BC_FALLBACK.text),
      textDim: bcHex(cols.textDim, BC_FALLBACK.textDim),
      accent: bcHex(cols.accent, BC_FALLBACK.accent),
      danger: bcHex(cols.danger, BC_FALLBACK.danger),
      success: bcHex(cols.success, BC_FALLBACK.success)
    };
  }
  function bcResolveStyleColor(raw, colors) {
    if (typeof raw !== 'string') return null;
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toUpperCase();
    if (Object.prototype.hasOwnProperty.call(colors, raw)) return colors[raw];
    return null;
  }
  function bcResolveWidth(p, userStyle) {
    if (p && typeof p.width === 'number' && isFinite(p.width) && p.width > 0) {
      return Math.max(1, Math.floor(p.width));
    }
    if (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width) && userStyle.width > 0) {
      return Math.max(1, Math.floor(userStyle.width));
    }
    if (p && p.parent && declared[p.parent] &&
        typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0) {
      return Math.max(1, Math.floor(declared[p.parent].width));
    }
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0) {
      return Math.max(1, Math.floor(__lumeScreen.w));
    }
    return 448;
  }
  function bcIsValidItem(it) {
    return !!(it && typeof it === 'object' && !Array.isArray(it) &&
      typeof it.label === 'string' && it.label.length > 0);
  }
  function bcEstimateSegmentWidth(label, fontSize) {
    return Math.max(BC_MIN_TOUCH, Math.ceil(label.length * fontSize * 0.65) + 12);
  }
  function bcEstimateEllipsisWidth(fontSize) {
    return Math.max(24, Math.ceil(3 * fontSize * 0.65) + 8);
  }
  function bcEstimateSepWidth(sep, fontSize) {
    return Math.max(10, Math.ceil(sep.length * fontSize * 0.65) + 4);
  }
  function bcFitWidths(desired, budget) {
    var count = desired.length;
    var out = new Array(count);
    var total = 0;
    var i;
    for (i = 0; i < count; i++) {
      out[i] = desired[i];
      total += desired[i];
    }
    if (total <= budget) return out;
    if (budget <= 0) {
      for (i = 0; i < count; i++) out[i] = 0;
      return out;
    }
    var order = [];
    for (i = 0; i < count; i++) order.push(i);
    order.sort(function (a, b) {
      return desired[a] !== desired[b] ? (desired[a] - desired[b]) : (a - b);
    });
    var remBudget = budget;
    for (i = 0; i < count; i++) {
      var idx = order[i];
      var rem = count - i;
      var share = Math.floor(remBudget / rem);
      if (desired[idx] <= share) {
        out[idx] = desired[idx];
        remBudget -= desired[idx];
      } else {
        var extra = remBudget - share * rem;
        for (var j = i; j < count; j++) {
          out[order[j]] = share + (j - i < extra ? 1 : 0);
        }
        break;
      }
    }
    return out;
  }
  function Breadcrumb(props) {
    var isObj = props && typeof props === 'object' && !Array.isArray(props);
    var p = isObj ? props : null;
    var userStyle = (p && p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var parentId = p ? p.parent : undefined;
    var disposed = false;
    var childNodes = [];

    function finish(root) {
      cleanups[root] = function () {
        if (disposed) return;
        disposed = true;
        for (var ci = 0; ci < childNodes.length; ci++) {
          if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[ci]);
        }
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
        lume.removeChild(root);
      };
      return root;
    }

    if (!p || !Array.isArray(p.items) || p.items.length === 0) {
      return finish(View({
        parent: parentId,
        style: { width: 0, height: 0, padding: 0, gap: 0, borderRadius: 0, scroll: 'none' }
      }, []));
    }
    if (p.items.length > BC_MAX_ITEMS) {
      throw new RangeError('lume: Breadcrumb items accepts at most ' + BC_MAX_ITEMS + ' items');
    }

    var valid = [];
    for (var vi = 0; vi < p.items.length; vi++) {
      var raw = p.items[vi];
      if (!bcIsValidItem(raw)) continue;
      var idx = valid.length;
      var itemKey = (typeof raw.key === 'string' && raw.key.length > 0) ? raw.key : String(idx);
      valid.push({
        label: raw.label,
        key: itemKey,
        disabled: raw.disabled === true,
        index: idx
      });
    }
    if (valid.length === 0) {
      return finish(View({
        parent: parentId,
        style: { width: 0, height: 0, padding: 0, gap: 0, borderRadius: 0, scroll: 'none' }
      }, []));
    }

    var colors = bcThemeColors();
    var separator = (typeof p.separator === 'string' && p.separator.length > 0) ? p.separator : '/';
    var fontSize = (typeof p.fontSize === 'number' && isFinite(p.fontSize) && p.fontSize > 0)
      ? Math.max(1, Math.round(p.fontSize)) : 14;
    var collapse = p.collapse !== false;
    var keepTail = (typeof p.keepTail === 'number' && isFinite(p.keepTail) && p.keepTail >= 1)
      ? Math.floor(p.keepTail) : 1;
    var onSelect = typeof p.onSelect === 'function' ? p.onSelect : null;
    var currentIdx = valid.length - 1;
    if (typeof p.current === 'number' && isFinite(p.current)) {
      currentIdx = Math.max(0, Math.min(valid.length - 1, Math.floor(p.current)));
    }
    var segmentGap = BC_SEGMENT_GAP;
    if (userStyle && typeof userStyle.gap === 'number' && isFinite(userStyle.gap) && userStyle.gap >= 0) {
      segmentGap = Math.floor(userStyle.gap);
    }
    var padBase = (userStyle && typeof userStyle.padding === 'number' && isFinite(userStyle.padding) && userStyle.padding >= 0)
      ? Math.floor(userStyle.padding) : 0;
    var padL = (userStyle && typeof userStyle.paddingLeft === 'number' && isFinite(userStyle.paddingLeft) && userStyle.paddingLeft >= 0)
      ? Math.floor(userStyle.paddingLeft) : padBase;
    var padR = (userStyle && typeof userStyle.paddingRight === 'number' && isFinite(userStyle.paddingRight) && userStyle.paddingRight >= 0)
      ? Math.floor(userStyle.paddingRight) : padBase;

    var rootWidth = bcResolveWidth(p, userStyle);
    var hasExplicitWidth = typeof p.width === 'number' && isFinite(p.width) && p.width > 0;
    var innerWidth = Math.max(0, rootWidth - padL - padR);
    var barHeight = (userStyle && typeof userStyle.height === 'number' && isFinite(userStyle.height) && userStyle.height > 0)
      ? Math.floor(userStyle.height) : Math.max(BC_MIN_TOUCH, fontSize + 16);
    var textH = Math.min(barHeight, fontSize + 6);

    var sepW = bcEstimateSepWidth(separator, fontSize);
    var ellW = bcEstimateEllipsisWidth(fontSize);

    var fullSegSum = 0;
    for (var fi = 0; fi < valid.length; fi++) {
      fullSegSum += bcEstimateSegmentWidth(valid[fi].label, fontSize);
    }
    var fullTotalW = fullSegSum +
      (valid.length - 1) * sepW +
      (valid.length > 1 ? (2 * valid.length - 2) * segmentGap : 0);

    var slots = [];
    if (collapse && fullTotalW > innerWidth && (1 + keepTail < valid.length)) {
      slots.push({ kind: 'item', entry: valid[0] });
      slots.push({ kind: 'ellipsis' });
      for (var ti = valid.length - keepTail; ti < valid.length; ti++) {
        slots.push({ kind: 'item', entry: valid[ti] });
      }
    } else {
      for (var ai = 0; ai < valid.length; ai++) {
        slots.push({ kind: 'item', entry: valid[ai] });
      }
    }

    var desiredW = [];
    for (var di = 0; di < slots.length; di++) {
      desiredW.push(slots[di].kind === 'ellipsis'
        ? ellW
        : bcEstimateSegmentWidth(slots[di].entry.label, fontSize));
    }
    var fixedNonSeg = (slots.length - 1) * sepW +
      (slots.length > 1 ? (2 * slots.length - 2) * segmentGap : 0);
    var availSegW = Math.max(0, innerWidth - fixedNonSeg);
    var segWidths = bcFitWidths(desiredW, availSegW);

    var rootChildren = [];
    for (var si = 0; si < slots.length; si++) {
      var slot = slots[si];
      var segW = segWidths[si];
      var segLabel = slot.kind === 'ellipsis' ? '...' : slot.entry.label;
      var segColor = colors.textDim;
      var segProps = {
        style: {
          width: segW,
          height: barHeight,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 0,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      };

      if (slot.kind === 'item') {
        var entry = slot.entry;
        var isCurrent = entry.index === currentIdx;
        if (isCurrent) {
          segColor = colors.accent;
        } else if (entry.disabled) {
          segColor = colors.textDim;
        } else {
          segColor = colors.text;
          if (onSelect) {
            segProps.onPress = (function (itemEntry) {
              return function () {
                if (disposed) return;
                onSelect({
                  label: itemEntry.label,
                  key: itemEntry.key,
                  disabled: itemEntry.disabled
                }, itemEntry.index);
              };
            })(entry);
          }
        }
      }

      var segText = Text({
        text: segLabel,
        style: {
          width: segW,
          height: textH,
          fontSize: fontSize,
          color: segColor,
          textAlign: 'center',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      var segView = View(segProps, [segText]);
      childNodes.push(segText, segView);
      rootChildren.push(segView);

      if (si < slots.length - 1) {
        var sepText = Text({
          text: separator,
          style: {
            width: sepW,
            height: textH,
            fontSize: fontSize,
            color: colors.textDim,
            textAlign: 'center',
            longMode: 'dots',
            scroll: 'none'
          }
        });
        childNodes.push(sepText);
        rootChildren.push(sepText);
      }
    }

    var rootStyle = {
      width: rootWidth,
      height: barHeight,
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      background: colors.surface,
      padding: 0,
      gap: segmentGap,
      borderRadius: 0,
      scroll: 'none'
    };
    if (userStyle) {
      Object.keys(userStyle).forEach(function (key) {
        if (key === 'width' && hasExplicitWidth) return;
        if (key === 'flexDirection' || key === 'alignItems') return;
        if (key === 'background' || key === 'borderColor') {
          var resolved = bcResolveStyleColor(userStyle[key], colors);
          if (resolved !== null) rootStyle[key] = resolved;
          return;
        }
        if (key === 'backgroundColor') {
          if (userStyle.background === undefined) {
            var resolvedBg = bcResolveStyleColor(userStyle[key], colors);
            if (resolvedBg !== null) rootStyle.background = resolvedBg;
          }
          return;
        }
        rootStyle[key] = userStyle[key];
      });
    }

    var root = View({ parent: parentId, style: rootStyle }, rootChildren);
    return finish(root);
  }
  shell.Breadcrumb = Breadcrumb;
  /* r374: dropdown/context menu panel (lume.ui.shell.Menu).
   * Pure View + Text implementation: zero Canvas, zero timers, zero effects,
   * zero extra pause hooks, zero C or prelude changes. Renders a vertical
   * flex-column panel (default width 220 clamped to [120, containerWidth],
   * borderRadius 8, 1px textDim border) with an optional 28px non-interactive
   * title row, optional 1px textDim dividerBefore lines (ignored on the first
   * valid item), and fixed-height item rows (rowHeight default 40, clamped to
   * [32, 64]) containing left-aligned label and optional right-aligned hint
   * (max 16 chars, dots-truncated, omitted when absent). Preserves original
   * items[] index in onSelect(item, index). */
  var MENU_FALLBACK = {
    bg: '#07111D', primary: '#07111D', surface: '#132435',
    surfaceAlt: '#1C3449', text: '#F2F7FB', textDim: '#9EB3C6',
    accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  };
  var MENU_MAX_ITEMS = 10;
  var MENU_MIN_WIDTH = 120;
  var MENU_DEFAULT_WIDTH = 220;
  var MENU_MIN_ROW_HEIGHT = 32;
  var MENU_MAX_ROW_HEIGHT = 64;
  var MENU_DEFAULT_ROW_HEIGHT = 40;
  var MENU_TITLE_HEIGHT = 28;
  var MENU_HINT_MAX_CHARS = 16;
  function menuHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function menuThemeColors() {
    var cols = (lume.theme.get() || {}).colors || {};
    return {
      bg: menuHex(cols.bg, MENU_FALLBACK.bg),
      primary: menuHex(cols.primary, MENU_FALLBACK.primary),
      surface: menuHex(cols.surface, MENU_FALLBACK.surface),
      surfaceAlt: menuHex(cols.surfaceAlt, MENU_FALLBACK.surfaceAlt),
      text: menuHex(cols.text, MENU_FALLBACK.text),
      textDim: menuHex(cols.textDim, MENU_FALLBACK.textDim),
      accent: menuHex(cols.accent, MENU_FALLBACK.accent),
      danger: menuHex(cols.danger, MENU_FALLBACK.danger),
      success: menuHex(cols.success, MENU_FALLBACK.success)
    };
  }
  function menuResolveStyleColor(raw, colors) {
    if (typeof raw !== 'string') return null;
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toUpperCase();
    if (Object.prototype.hasOwnProperty.call(colors, raw)) return colors[raw];
    return null;
  }
  function menuContainerWidth(p) {
    if (p && p.parent && declared[p.parent] &&
        typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0) {
      return Math.max(1, Math.floor(declared[p.parent].width));
    }
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0) {
      return Math.max(1, Math.floor(__lumeScreen.w));
    }
    return 448;
  }
  function menuResolveWidth(p, userStyle) {
    var containerW = menuContainerWidth(p);
    var maxW = Math.max(MENU_MIN_WIDTH, containerW);
    var req = MENU_DEFAULT_WIDTH;
    if (p && typeof p.width === 'number' && isFinite(p.width)) {
      req = Math.floor(p.width);
    } else if (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width)) {
      req = Math.floor(userStyle.width);
    }
    if (req < MENU_MIN_WIDTH) return MENU_MIN_WIDTH;
    if (req > maxW) return maxW;
    return req;
  }
  function menuIsValidItem(it) {
    return !!(it && typeof it === 'object' && !Array.isArray(it) &&
      typeof it.label === 'string' && it.label.length > 0);
  }
  function menuFormatHint(hint) {
    if (typeof hint !== 'string' || hint.length === 0) return '';
    if (hint.length <= MENU_HINT_MAX_CHARS) return hint;
    return hint.slice(0, MENU_HINT_MAX_CHARS - 3) + '...';
  }
  function Menu(props) {
    var isObj = props && typeof props === 'object' && !Array.isArray(props);
    var p = isObj ? props : null;
    var userStyle = (p && p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var parentId = p ? p.parent : undefined;
    var disposed = false;
    var childNodes = [];

    function finish(root) {
      cleanups[root] = function () {
        if (disposed) return;
        disposed = true;
        for (var ci = 0; ci < childNodes.length; ci++) {
          if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[ci]);
        }
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
        lume.removeChild(root);
      };
      return root;
    }

    if (!p || !Array.isArray(p.items) || p.items.length === 0) {
      return finish(View({
        parent: parentId,
        style: { width: 0, height: 0, padding: 0, gap: 0, borderRadius: 0, scroll: 'none' }
      }, []));
    }
    if (p.items.length > MENU_MAX_ITEMS) {
      throw new RangeError('lume: Menu items accepts at most ' + MENU_MAX_ITEMS + ' items');
    }

    var valid = [];
    for (var vi = 0; vi < p.items.length; vi++) {
      var raw = p.items[vi];
      if (!menuIsValidItem(raw)) continue;
      var itemKey = (typeof raw.key === 'string' && raw.key.length > 0) ? raw.key : String(vi);
      var rawHint = (typeof raw.hint === 'string' && raw.hint.length > 0) ? raw.hint : undefined;
      valid.push({
        label: raw.label,
        key: itemKey,
        hint: rawHint,
        displayHint: rawHint !== undefined ? menuFormatHint(rawHint) : '',
        disabled: raw.disabled === true,
        dividerBefore: raw.dividerBefore === true,
        origIndex: vi
      });
    }
    if (valid.length === 0) {
      return finish(View({
        parent: parentId,
        style: { width: 0, height: 0, padding: 0, gap: 0, borderRadius: 0, scroll: 'none' }
      }, []));
    }

    var colors = menuThemeColors();
    var rootWidth = menuResolveWidth(p, userStyle);
    var rowHeight = MENU_DEFAULT_ROW_HEIGHT;
    if (typeof p.rowHeight === 'number' && isFinite(p.rowHeight)) {
      rowHeight = Math.max(MENU_MIN_ROW_HEIGHT, Math.min(MENU_MAX_ROW_HEIGHT, Math.floor(p.rowHeight)));
    }
    var fontSize = (typeof p.fontSize === 'number' && isFinite(p.fontSize) && p.fontSize > 0)
      ? Math.max(1, Math.round(p.fontSize)) : 14;
    var hintFontSize = Math.max(11, fontSize - 2);
    var titleFontSize = Math.max(11, fontSize - 2);
    var onSelect = typeof p.onSelect === 'function' ? p.onSelect : null;
    var highlightIdx = -1;
    if (typeof p.highlight === 'number' && isFinite(p.highlight) &&
        Math.floor(p.highlight) === p.highlight &&
        p.highlight >= 0 && p.highlight < p.items.length) {
      highlightIdx = p.highlight;
    }
    var titleText = (typeof p.title === 'string' && p.title.length > 0) ? p.title : '';

    var borderW = 1;
    if (userStyle && typeof userStyle.borderWidth === 'number' && isFinite(userStyle.borderWidth) &&
        userStyle.borderWidth >= 0 && Math.floor(userStyle.borderWidth) === userStyle.borderWidth) {
      borderW = userStyle.borderWidth;
    }
    var padBase = (userStyle && typeof userStyle.padding === 'number' && isFinite(userStyle.padding) && userStyle.padding >= 0)
      ? Math.floor(userStyle.padding) : 0;
    var padT = (userStyle && typeof userStyle.paddingTop === 'number' && isFinite(userStyle.paddingTop) && userStyle.paddingTop >= 0)
      ? Math.floor(userStyle.paddingTop) : padBase;
    var padB = (userStyle && typeof userStyle.paddingBottom === 'number' && isFinite(userStyle.paddingBottom) && userStyle.paddingBottom >= 0)
      ? Math.floor(userStyle.paddingBottom) : padBase;
    var padL = (userStyle && typeof userStyle.paddingLeft === 'number' && isFinite(userStyle.paddingLeft) && userStyle.paddingLeft >= 0)
      ? Math.floor(userStyle.paddingLeft) : padBase;
    var padR = (userStyle && typeof userStyle.paddingRight === 'number' && isFinite(userStyle.paddingRight) && userStyle.paddingRight >= 0)
      ? Math.floor(userStyle.paddingRight) : padBase;

    var innerWidth = Math.max(0, rootWidth - padL - padR - 2 * borderW);
    var rowPadX = Math.min(12, Math.floor(innerWidth / 8));
    var contentW = Math.max(0, innerWidth - 2 * rowPadX);
    var labelH = Math.min(rowHeight, fontSize + 6);
    var hintH = Math.min(rowHeight, hintFontSize + 6);
    var titleH = Math.min(MENU_TITLE_HEIGHT, titleFontSize + 6);

    var rootChildren = [];
    var contentHeight = 0;

    if (titleText.length > 0) {
      var titleNode = Text({
        text: titleText,
        style: {
          width: contentW,
          height: titleH,
          fontSize: titleFontSize,
          color: colors.textDim,
          textAlign: 'left',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      var titleRow = View({
        style: {
          width: innerWidth,
          height: MENU_TITLE_HEIGHT,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          padding: 0,
          paddingLeft: rowPadX,
          paddingRight: rowPadX,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, [titleNode]);
      childNodes.push(titleNode, titleRow);
      rootChildren.push(titleRow);
      contentHeight += MENU_TITLE_HEIGHT;
    }

    for (var ri = 0; ri < valid.length; ri++) {
      var entry = valid[ri];
      if (ri > 0 && entry.dividerBefore) {
        var divView = View({
          style: {
            width: '100%',
            height: 1,
            background: colors.textDim,
            padding: 0,
            gap: 0,
            borderRadius: 0,
            scroll: 'none'
          }
        }, []);
        childNodes.push(divView);
        rootChildren.push(divView);
        contentHeight += 1;
      }

      var isHighlighted = entry.origIndex === highlightIdx;
      var rowBg = isHighlighted ? colors.surfaceAlt : colors.surface;
      var labelColor = entry.disabled
        ? colors.textDim
        : (isHighlighted ? colors.accent : colors.text);

      var hasHint = entry.displayHint.length > 0;
      var rowGap = 0;
      var labelW = contentW;
      var hintW = 0;
      if (hasHint) {
        rowGap = contentW >= 40 ? 8 : 0;
        var estHintW = Math.ceil(entry.displayHint.length * hintFontSize * 0.65) + 4;
        var maxHintW = Math.floor(Math.max(0, contentW - rowGap) * 0.45);
        hintW = Math.max(0, Math.min(estHintW, maxHintW));
        labelW = Math.max(0, contentW - hintW - (hintW > 0 ? rowGap : 0));
      }

      var rowKids = [];
      var labelNode = Text({
        text: entry.label,
        style: {
          width: labelW,
          height: labelH,
          fontSize: fontSize,
          color: labelColor,
          textAlign: 'left',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      childNodes.push(labelNode);
      rowKids.push(labelNode);

      if (hasHint) {
        var hintNode = Text({
          text: entry.displayHint,
          style: {
            width: hintW,
            height: hintH,
            fontSize: hintFontSize,
            color: colors.textDim,
            textAlign: 'right',
            longMode: 'dots',
            scroll: 'none'
          }
        });
        childNodes.push(hintNode);
        rowKids.push(hintNode);
      }

      var rowProps = {
        style: {
          width: innerWidth,
          height: rowHeight,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: rowBg,
          padding: 0,
          paddingLeft: rowPadX,
          paddingRight: rowPadX,
          gap: hasHint ? rowGap : 0,
          borderRadius: 0,
          scroll: 'none'
        }
      };
      if (!entry.disabled && !isHighlighted && onSelect) {
        rowProps.onPress = (function (itemEntry) {
          return function () {
            if (disposed) return;
            var payload = {
              label: itemEntry.label,
              key: itemEntry.key,
              disabled: itemEntry.disabled
            };
            if (itemEntry.hint !== undefined) payload.hint = itemEntry.hint;
            if (itemEntry.dividerBefore) payload.dividerBefore = true;
            onSelect(payload, itemEntry.origIndex);
          };
        })(entry);
      }
      var rowView = View(rowProps, rowKids);
      childNodes.push(rowView);
      rootChildren.push(rowView);
      contentHeight += rowHeight;
    }

    var totalHeight = contentHeight + padT + padB + 2 * borderW;
    var rootStyle = {
      width: rootWidth,
      height: totalHeight,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'stretch',
      background: colors.surface,
      borderWidth: borderW,
      borderColor: colors.textDim,
      borderRadius: 8,
      padding: 0,
      gap: 0,
      scroll: 'none'
    };
    if (userStyle) {
      Object.keys(userStyle).forEach(function (key) {
        if (key === 'width' || key === 'height' || key === 'borderWidth' || key === 'gap') return;
        if (key === 'flexDirection' || key === 'alignItems') return;
        if (key === 'background' || key === 'borderColor') {
          var resolved = menuResolveStyleColor(userStyle[key], colors);
          if (resolved !== null) rootStyle[key] = resolved;
          return;
        }
        if (key === 'backgroundColor') {
          if (userStyle.background === undefined) {
            var resolvedBg = menuResolveStyleColor(userStyle[key], colors);
            if (resolvedBg !== null) rootStyle.background = resolvedBg;
          }
          return;
        }
        rootStyle[key] = userStyle[key];
      });
    }

    var root = View({ parent: parentId, style: rootStyle }, rootChildren);
    return finish(root);
  }
  shell.Menu = Menu;
  /* r375: controlled numeric stepper/input row (lume.ui.shell.NumberInput).
   * Pure View + Text implementation: zero Canvas, zero timers, zero effects,
   * zero extra pause hooks, zero C or prelude changes. Renders a horizontal
   * flex-row with left '-' button, flexGrow:1 center value column (optional
   * top label, main value text, optional dimmed right unit text), and right
   * '+' button. Reuses bcResolveWidth / bcThemeColors / bcResolveStyleColor
   * from r373 so width precedence is props.width > style.width >
   * declared[parent].width > __lumeScreen.w > 448 and all colors resolve to
   * #RRGGBB literals at construction time. */
  var NI_DEFAULT_BTN_SIZE = 40;
  var NI_DEFAULT_FONT_SIZE = 18;
  var NI_DEFAULT_LABEL_FONT = 12;
  var NI_MIN_DECIMALS = 0;
  var NI_MAX_DECIMALS = 3;
  function niCleanFloat(v) {
    if (!isFinite(v)) return v;
    if (Math.abs(v) < 1e6) {
      var rounded = Math.round(v * 1e9) / 1e9;
      return rounded === 0 ? 0 : rounded;
    }
    return v === 0 ? 0 : v;
  }
  function niClampToRange(v, minVal, maxVal) {
    var out = v;
    if (minVal !== undefined && out < minVal) out = minVal;
    if (maxVal !== undefined && out > maxVal) out = maxVal;
    return niCleanFloat(out);
  }
  function niStepValue(currentVal, dir, step, minVal, maxVal, wrap) {
    var rawNext = niCleanFloat(currentVal + dir * step);
    var hasMin = minVal !== undefined;
    var hasMax = maxVal !== undefined;
    if (wrap && hasMin && hasMax && maxVal > minVal) {
      if (rawNext >= minVal && rawNext <= maxVal) return rawNext;
      var span = maxVal - minVal;
      if (dir > 0 && rawNext > maxVal) {
        if (currentVal >= maxVal && step <= span) return niCleanFloat(minVal);
        return niCleanFloat(minVal + (((rawNext - minVal) % span) + span) % span);
      }
      if (dir < 0 && rawNext < minVal) {
        if (currentVal <= minVal && step <= span) return niCleanFloat(maxVal);
        return niCleanFloat(minVal + (((rawNext - minVal) % span) + span) % span);
      }
    }
    return niClampToRange(rawNext, minVal, maxVal);
  }
  function NumberInput(props) {
    var isObj = props && typeof props === 'object' && !Array.isArray(props);
    var p = isObj ? props : null;
    var userStyle = (p && p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var parentId = p ? p.parent : undefined;
    var disposed = false;
    var childNodes = [];

    function finish(root) {
      cleanups[root] = function () {
        if (disposed) return;
        disposed = true;
        for (var ci = 0; ci < childNodes.length; ci++) {
          if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[ci]);
        }
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
        lume.removeChild(root);
      };
      return root;
    }

    if (!p) {
      return finish(View({
        parent: parentId,
        style: { width: 0, height: 0, padding: 0, gap: 0, borderRadius: 0, scroll: 'none' }
      }, []));
    }

    var step = p.step === undefined ? 1 : p.step;
    if (typeof step !== 'number' || !isFinite(step) || step <= 0) {
      throw new RangeError('lume: NumberInput step must be a positive finite number');
    }

    var hasMin = typeof p.min === 'number' && isFinite(p.min);
    var hasMax = typeof p.max === 'number' && isFinite(p.max);
    var minVal = hasMin ? p.min : undefined;
    var maxVal = hasMax ? p.max : undefined;
    if (hasMin && hasMax && minVal > maxVal) {
      throw new RangeError('lume: NumberInput min must be <= max');
    }

    var wrap = p.wrap === true;
    var isDisabled = p.disabled === true;
    var onChange = typeof p.onChange === 'function' ? p.onChange : null;

    var rawVal = (typeof p.value === 'number' && isFinite(p.value))
      ? p.value : (hasMin ? minVal : 0);
    var currentVal = niClampToRange(rawVal, minVal, maxVal);

    var decimals = 0;
    if (typeof p.decimals === 'number' && isFinite(p.decimals)) {
      var dFloor = Math.floor(p.decimals);
      decimals = Math.max(NI_MIN_DECIMALS, Math.min(NI_MAX_DECIMALS, dFloor));
    }

    var baseStr;
    if (typeof p.format === 'function') {
      baseStr = String(p.format(currentVal));
    } else {
      baseStr = (currentVal === 0 ? 0 : currentVal).toFixed(decimals);
    }
    var prefixStr = (typeof p.prefix === 'string' && p.prefix.length > 0) ? p.prefix : '';
    var suffixStr = (typeof p.suffix === 'string' && p.suffix.length > 0) ? p.suffix : '';
    var unitStr = (typeof p.unit === 'string' && p.unit.length > 0) ? p.unit : '';
    var showUnit = suffixStr.length === 0 && unitStr.length > 0;
    var displayValueText = prefixStr + baseStr + suffixStr;

    var labelStr = (typeof p.label === 'string' && p.label.length > 0) ? p.label : '';
    var hasLabel = labelStr.length > 0;

    var colors = bcThemeColors();
    var rootWidth = bcResolveWidth(p, userStyle);
    var btnSize = (typeof p.buttonSize === 'number' && isFinite(p.buttonSize) && p.buttonSize > 0)
      ? Math.max(1, Math.floor(p.buttonSize)) : NI_DEFAULT_BTN_SIZE;
    var fontSize = (typeof p.fontSize === 'number' && isFinite(p.fontSize) && p.fontSize > 0)
      ? Math.max(1, Math.round(p.fontSize)) : NI_DEFAULT_FONT_SIZE;
    var labelFontSize = (typeof p.labelFontSize === 'number' && isFinite(p.labelFontSize) && p.labelFontSize > 0)
      ? Math.max(1, Math.round(p.labelFontSize)) : NI_DEFAULT_LABEL_FONT;
    var unitFontSize = Math.max(11, fontSize - 4);

    var borderW = 1;
    if (userStyle && typeof userStyle.borderWidth === 'number' && isFinite(userStyle.borderWidth) &&
        userStyle.borderWidth >= 0 && Math.floor(userStyle.borderWidth) === userStyle.borderWidth) {
      borderW = userStyle.borderWidth;
    }
    var padBase = (userStyle && typeof userStyle.padding === 'number' && isFinite(userStyle.padding) && userStyle.padding >= 0)
      ? Math.floor(userStyle.padding) : 4;
    var padT = (userStyle && typeof userStyle.paddingTop === 'number' && isFinite(userStyle.paddingTop) && userStyle.paddingTop >= 0)
      ? Math.floor(userStyle.paddingTop) : padBase;
    var padB = (userStyle && typeof userStyle.paddingBottom === 'number' && isFinite(userStyle.paddingBottom) && userStyle.paddingBottom >= 0)
      ? Math.floor(userStyle.paddingBottom) : padBase;
    var padL = (userStyle && typeof userStyle.paddingLeft === 'number' && isFinite(userStyle.paddingLeft) && userStyle.paddingLeft >= 0)
      ? Math.floor(userStyle.paddingLeft) : padBase;
    var padR = (userStyle && typeof userStyle.paddingRight === 'number' && isFinite(userStyle.paddingRight) && userStyle.paddingRight >= 0)
      ? Math.floor(userStyle.paddingRight) : padBase;

    var innerWidth = Math.max(0, rootWidth - padL - padR - 2 * borderW);
    var rowGap = innerWidth >= 2 * btnSize + 24 ? 8 : (innerWidth >= 2 * btnSize + 8 ? 4 : 0);
    var btnW = (innerWidth > 0 && 2 * btnSize + 2 * rowGap > innerWidth)
      ? Math.max(1, Math.floor((innerWidth - 2 * rowGap) / 2)) : btnSize;
    var centerW = Math.max(0, innerWidth - 2 * btnW - 2 * rowGap);

    var labelH = hasLabel ? (labelFontSize + 4) : 0;
    var valH = fontSize + 6;
    var colContentH = hasLabel ? (labelH + 2 + valH) : valH;
    var innerHeight = Math.max(btnSize, colContentH);
    var defaultRootH = innerHeight + padT + padB + 2 * borderW;
    var rootHeight = (userStyle && typeof userStyle.height === 'number' && isFinite(userStyle.height) && userStyle.height > 0)
      ? Math.max(defaultRootH, Math.floor(userStyle.height)) : defaultRootH;

    var canWrap = wrap && hasMin && hasMax && maxVal > minVal;
    var decDisabled = isDisabled || (!canWrap && hasMin && currentVal <= minVal);
    var incDisabled = isDisabled || (!canWrap && hasMax && currentVal >= maxVal);

    function makeStepBtn(glyph, dir, btnDisabled) {
      var glyphH = Math.min(btnSize, fontSize + 6);
      var glyphNode = Text({
        text: glyph,
        style: {
          width: btnW,
          height: glyphH,
          fontSize: fontSize,
          color: btnDisabled ? colors.textDim : colors.text,
          textAlign: 'center',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      var btnProps = {
        style: {
          width: btnW,
          height: btnSize,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          background: colors.surfaceAlt,
          borderRadius: 6,
          padding: 0,
          gap: 0,
          scroll: 'none'
        }
      };
      if (!btnDisabled && onChange) {
        btnProps.onPress = function () {
          if (disposed) return;
          var nextVal = niStepValue(currentVal, dir, step, minVal, maxVal, wrap);
          onChange(nextVal);
        };
      }
      var btnView = View(btnProps, [glyphNode]);
      childNodes.push(glyphNode, btnView);
      return btnView;
    }

    var decBtn = makeStepBtn('-', -1, decDisabled);
    var incBtn = makeStepBtn('+', 1, incDisabled);

    var colKids = [];
    if (hasLabel) {
      var labelNode = Text({
        text: labelStr,
        style: {
          width: centerW,
          height: labelH,
          fontSize: labelFontSize,
          color: colors.textDim,
          textAlign: 'center',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      childNodes.push(labelNode);
      colKids.push(labelNode);
    }

    if (showUnit) {
      var unitGap = centerW >= 24 ? 4 : 0;
      var estUnitW = Math.ceil(unitStr.length * unitFontSize * 0.65) + 4;
      var maxUnitW = Math.floor(Math.max(0, centerW - unitGap) * 0.4);
      var unitW = Math.max(0, Math.min(estUnitW, maxUnitW));
      var availValW = Math.max(0, centerW - unitW - (unitW > 0 ? unitGap : 0));
      var estValW = Math.ceil(displayValueText.length * fontSize * 0.65) + 6;
      var valW = Math.max(0, Math.min(estValW, availValW));
      var unitH = Math.min(valH, unitFontSize + 6);

      var valNodeWithUnit = Text({
        text: displayValueText,
        style: {
          width: valW,
          height: valH,
          fontSize: fontSize,
          color: colors.text,
          textAlign: 'right',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      var unitNode = Text({
        text: unitStr,
        style: {
          width: unitW,
          height: unitH,
          fontSize: unitFontSize,
          color: colors.textDim,
          textAlign: 'left',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      var valueRow = View({
        style: {
          width: centerW,
          height: valH,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 0,
          gap: unitW > 0 ? unitGap : 0,
          borderRadius: 0,
          scroll: 'none'
        }
      }, [valNodeWithUnit, unitNode]);
      childNodes.push(valNodeWithUnit, unitNode, valueRow);
      colKids.push(valueRow);
    } else {
      var valNode = Text({
        text: displayValueText,
        style: {
          width: centerW,
          height: valH,
          fontSize: fontSize,
          color: colors.text,
          textAlign: 'center',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      childNodes.push(valNode);
      colKids.push(valNode);
    }

    var valueCol = View({
      style: {
        width: centerW,
        height: innerHeight,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        flexGrow: 1,
        padding: 0,
        gap: hasLabel ? 2 : 0,
        borderRadius: 0,
        scroll: 'none'
      }
    }, colKids);
    childNodes.push(valueCol);

    var rootStyle = {
      width: rootWidth,
      height: rootHeight,
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      background: colors.surface,
      borderWidth: borderW,
      borderColor: colors.textDim,
      borderRadius: 8,
      padding: padBase,
      gap: rowGap,
      scroll: 'none'
    };
    if (userStyle) {
      Object.keys(userStyle).forEach(function (key) {
        if (key === 'width' || key === 'height' || key === 'borderWidth' || key === 'gap') return;
        if (key === 'flexDirection' || key === 'alignItems' || key === 'justifyContent') return;
        if (key === 'background' || key === 'borderColor') {
          var resolved = bcResolveStyleColor(userStyle[key], colors);
          if (resolved !== null) rootStyle[key] = resolved;
          return;
        }
        if (key === 'backgroundColor') {
          if (userStyle.background === undefined) {
            var resolvedBg = bcResolveStyleColor(userStyle[key], colors);
            if (resolvedBg !== null) rootStyle.background = resolvedBg;
          }
          return;
        }
        rootStyle[key] = userStyle[key];
      });
    }

    var root = View({ parent: parentId, style: rootStyle }, [decBtn, valueCol, incBtn]);
    return finish(root);
  }
  shell.NumberInput = NumberInput;
  /* r377: controlled toggle/filter chip and flow-wrapping chip group
   * (lume.ui.shell.Chip, lume.ui.shell.ChipGroup). Pure View + Text
   * implementation: zero Canvas, zero timers, zero effects, zero extra pause
   * hooks, zero C or prelude changes. Colors resolve to #RRGGBB literals at
   * construction time via bcThemeColors / bcResolveStyleColor (r373). */
  var CHIP_SIZES = {
    sm: { height: 28, fontSize: 12, padX: 10 },
    md: { height: 36, fontSize: 14, padX: 14 }
  };
  var CHIP_MIN_TOUCH = 48;
  var CHIP_REMOVE_W = 18;    /* 4px gap + 14px 'x' slot */
  var CHIP_REMOVE_GAP = 4;
  var CHIP_REMOVE_SLOT = 14;
  var CHIP_GROUP_MAX_ITEMS = 12;
  function chipContrastColor(hex, colors) {
    var n = parseInt(hex.slice(1), 16);
    var lum = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
    return lum >= 128 ? colors.bg : colors.text;
  }
  function chipEstimateWidth(label, sizeKey, removable, minTouch, padL, padR) {
    var sz = CHIP_SIZES[sizeKey];
    var pL = padL !== undefined ? padL : sz.padX;
    var pR = padR !== undefined ? padR : sz.padX;
    var textW = Math.ceil(label.length * sz.fontSize * 0.62);
    var remW = removable ? CHIP_REMOVE_W : 0;
    var w = textW + pL + pR + remW;
    if (minTouch && w < CHIP_MIN_TOUCH) w = CHIP_MIN_TOUCH;
    return w;
  }
  function chipGroupNonNegInt(name, value, fallback) {
    var n = value === undefined ? fallback : value;
    if (typeof n !== 'number' || !isFinite(n) || n < 0 || Math.floor(n) !== n) {
      throw new RangeError('lume: ChipGroup ' + name + ' must be a non-negative integer');
    }
    return n;
  }
  function chipGroupResolveWidth(p, userStyle) {
    if (p && typeof p.maxWidth === 'number' && isFinite(p.maxWidth) && p.maxWidth > 0) {
      return Math.max(1, Math.floor(p.maxWidth));
    }
    if (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width) && userStyle.width > 0) {
      return Math.max(1, Math.floor(userStyle.width));
    }
    if (p && p.parent && declared[p.parent] &&
        typeof declared[p.parent].width === 'number' &&
        isFinite(declared[p.parent].width) && declared[p.parent].width > 0) {
      return Math.max(1, Math.floor(declared[p.parent].width));
    }
    if (typeof __lumeScreen === 'object' && __lumeScreen &&
        typeof __lumeScreen.w === 'number' && isFinite(__lumeScreen.w) && __lumeScreen.w > 0) {
      return Math.max(1, Math.floor(__lumeScreen.w));
    }
    return 448;
  }
  function Chip(props) {
    var isObj = props && typeof props === 'object' && !Array.isArray(props);
    var p = isObj ? props : null;
    var userStyle = (p && p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var parentId = p ? p.parent : undefined;
    var disposed = false;
    var childNodes = [];

    function finish(root) {
      cleanups[root] = function () {
        if (disposed) return;
        disposed = true;
        for (var ci = 0; ci < childNodes.length; ci++) {
          if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(childNodes[ci]);
        }
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
        lume.removeChild(root);
      };
      return root;
    }

    if (!p) {
      return finish(View({
        parent: parentId,
        style: { width: 0, height: 0, padding: 0, gap: 0, borderRadius: 0, scroll: 'none' }
      }, []));
    }

    if (typeof p.label !== 'string' || p.label.length === 0) {
      throw new TypeError('lume: Chip label must be a non-empty string');
    }
    var sizeKey = p.size === undefined ? 'md' : p.size;
    if (sizeKey !== 'sm' && sizeKey !== 'md') {
      throw new TypeError("lume: Chip size must be 'sm' or 'md'");
    }

    var sz = CHIP_SIZES[sizeKey];
    var selected = p.selected === true;
    var removable = p.removable === true;
    var disabled = p.disabled === true;
    var minTouch = p.minTouch === true;
    var onPress = typeof p.onPress === 'function' ? p.onPress : null;
    var onRemove = typeof p.onRemove === 'function' ? p.onRemove : null;

    var colors = bcThemeColors();
    var activeBg = colors.accent;
    if (p.color !== undefined) {
      var resolvedColor = bcResolveStyleColor(p.color, colors);
      if (resolvedColor !== null) activeBg = resolvedColor;
    }
    var bgColor = disabled ? colors.surfaceAlt : (selected ? activeBg : colors.surfaceAlt);
    var fgColor = disabled ? colors.textDim : (selected ? chipContrastColor(activeBg, colors) : colors.textDim);

    var basePad = (userStyle && typeof userStyle.padding === 'number' && isFinite(userStyle.padding) && userStyle.padding >= 0)
      ? Math.floor(userStyle.padding) : sz.padX;
    var padL = (userStyle && typeof userStyle.paddingLeft === 'number' && isFinite(userStyle.paddingLeft) && userStyle.paddingLeft >= 0)
      ? Math.floor(userStyle.paddingLeft) : basePad;
    var padR = (userStyle && typeof userStyle.paddingRight === 'number' && isFinite(userStyle.paddingRight) && userStyle.paddingRight >= 0)
      ? Math.floor(userStyle.paddingRight) : basePad;

    var defaultH = minTouch ? Math.max(sz.height, CHIP_MIN_TOUCH) : sz.height;
    var chipH = (userStyle && typeof userStyle.height === 'number' && isFinite(userStyle.height) && userStyle.height > 0)
      ? Math.floor(userStyle.height) : defaultH;
    var defaultW = chipEstimateWidth(p.label, sizeKey, removable, minTouch, padL, padR);
    var chipW = (userStyle && typeof userStyle.width === 'number' && isFinite(userStyle.width) && userStyle.width > 0)
      ? Math.floor(userStyle.width) : defaultW;

    var innerW = Math.max(0, chipW - padL - padR);
    var textH = Math.min(chipH, sz.fontSize + 6);
    var labelW = removable ? Math.max(0, innerW - CHIP_REMOVE_W) : innerW;

    var rootChildren = [];
    var labelNode = Text({
      text: p.label,
      style: {
        width: labelW,
        height: textH,
        fontSize: sz.fontSize,
        color: fgColor,
        textAlign: removable ? 'left' : 'center',
        longMode: 'dots',
        scroll: 'none'
      }
    });
    childNodes.push(labelNode);
    rootChildren.push(labelNode);

    if (removable) {
      var remText = Text({
        text: 'x',
        style: {
          width: CHIP_REMOVE_SLOT,
          height: textH,
          fontSize: sz.fontSize,
          color: fgColor,
          textAlign: 'center',
          longMode: 'dots',
          scroll: 'none'
        }
      });
      var remProps = {
        style: {
          width: CHIP_REMOVE_SLOT,
          height: chipH,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 0,
          gap: 0,
          borderRadius: 0,
          scroll: 'none'
        }
      };
      if (!disabled && onRemove) {
        remProps.onPress = function () {
          if (disposed) return;
          onRemove();
        };
      }
      var remBtn = View(remProps, [remText]);
      childNodes.push(remText, remBtn);
      rootChildren.push(remBtn);
    }

    var rootStyle = {
      width: chipW,
      height: chipH,
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      background: bgColor,
      borderRadius: 999,
      padding: 0,
      paddingLeft: padL,
      paddingRight: padR,
      gap: removable ? CHIP_REMOVE_GAP : 0,
      scroll: 'none'
    };
    if (userStyle) {
      Object.keys(userStyle).forEach(function (key) {
        if (key === 'width' || key === 'height') return;
        if (key === 'background' || key === 'borderColor') {
          var resolved = bcResolveStyleColor(userStyle[key], colors);
          if (resolved !== null) rootStyle[key] = resolved;
          return;
        }
        if (key === 'backgroundColor') {
          if (userStyle.background === undefined) {
            var resolvedBg = bcResolveStyleColor(userStyle[key], colors);
            if (resolvedBg !== null) rootStyle.background = resolvedBg;
          }
          return;
        }
        rootStyle[key] = userStyle[key];
      });
    }

    var rootProps = { parent: parentId, style: rootStyle };
    if (!disabled && onPress) {
      rootProps.onPress = function () {
        if (disposed) return;
        onPress(!selected);
      };
    }
    var root = View(rootProps, rootChildren);
    return finish(root);
  }
  shell.Chip = Chip;
  function ChipGroup(props) {
    var isObj = props && typeof props === 'object' && !Array.isArray(props);
    var p = isObj ? props : null;
    if (!p || !Array.isArray(p.items)) {
      throw new TypeError('lume: ChipGroup items must be an array');
    }
    if (p.items.length < 1 || p.items.length > CHIP_GROUP_MAX_ITEMS) {
      throw new RangeError('lume: ChipGroup items must have 1..' + CHIP_GROUP_MAX_ITEMS + ' entries');
    }
    var mode = p.mode === undefined ? 'multiple' : p.mode;
    if (mode !== 'single' && mode !== 'multiple') {
      throw new TypeError("lume: ChipGroup mode must be 'single' or 'multiple'");
    }
    var sizeKey = p.size === undefined ? 'md' : p.size;
    if (sizeKey !== 'sm' && sizeKey !== 'md') {
      throw new TypeError("lume: ChipGroup size must be 'sm' or 'md'");
    }
    var gap = chipGroupNonNegInt('gap', p.gap, 8);
    var rowGap = chipGroupNonNegInt('rowGap', p.rowGap, 8);
    var allowDeselect = p.allowDeselect !== false;
    var minTouch = p.minTouch === true;
    var onChange = typeof p.onChange === 'function' ? p.onChange : null;
    var userStyle = (p.style && typeof p.style === 'object' && !Array.isArray(p.style)) ? p.style : null;
    var parentId = p.parent;
    var disposed = false;
    var chipIds = [];
    var rowIds = [];

    function finish(root) {
      cleanups[root] = function () {
        if (disposed) return;
        disposed = true;
        for (var ci = 0; ci < chipIds.length; ci++) {
          dispose(chipIds[ci]);
        }
        for (var ri = 0; ri < rowIds.length; ri++) {
          if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(rowIds[ri]);
        }
        if (typeof __lume_dispatchRemove === 'function') __lume_dispatchRemove(root);
        lume.removeChild(root);
      };
      return root;
    }

    var seenKeys = Object.create(null);
    var valid = [];
    for (var vi = 0; vi < p.items.length; vi++) {
      var raw = p.items[vi];
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      if (typeof raw.key !== 'string' || raw.key.length === 0) continue;
      if (typeof raw.label !== 'string' || raw.label.length === 0) continue;
      if (seenKeys[raw.key]) {
        throw new TypeError('lume: ChipGroup item keys must be unique');
      }
      seenKeys[raw.key] = true;
      valid.push({
        key: raw.key,
        label: raw.label,
        disabled: raw.disabled === true
      });
    }
    if (valid.length === 0) {
      return finish(View({
        parent: parentId,
        style: { width: 0, height: 0, padding: 0, gap: 0, borderRadius: 0, scroll: 'none' }
      }, []));
    }

    var activeKeys = [];
    var activeMap = Object.create(null);
    if (Array.isArray(p.selected)) {
      for (var si = 0; si < p.selected.length; si++) {
        var sk = p.selected[si];
        if (typeof sk !== 'string' || !seenKeys[sk] || activeMap[sk]) continue;
        activeMap[sk] = true;
        activeKeys.push(sk);
        if (mode === 'single') break;
      }
    }

    var colors = bcThemeColors();
    var containerW = chipGroupResolveWidth(p, userStyle);
    var padBase = (userStyle && typeof userStyle.padding === 'number' && isFinite(userStyle.padding) && userStyle.padding >= 0)
      ? Math.floor(userStyle.padding) : 0;
    var padT = (userStyle && typeof userStyle.paddingTop === 'number' && isFinite(userStyle.paddingTop) && userStyle.paddingTop >= 0)
      ? Math.floor(userStyle.paddingTop) : padBase;
    var padB = (userStyle && typeof userStyle.paddingBottom === 'number' && isFinite(userStyle.paddingBottom) && userStyle.paddingBottom >= 0)
      ? Math.floor(userStyle.paddingBottom) : padBase;
    var padL = (userStyle && typeof userStyle.paddingLeft === 'number' && isFinite(userStyle.paddingLeft) && userStyle.paddingLeft >= 0)
      ? Math.floor(userStyle.paddingLeft) : padBase;
    var padR = (userStyle && typeof userStyle.paddingRight === 'number' && isFinite(userStyle.paddingRight) && userStyle.paddingRight >= 0)
      ? Math.floor(userStyle.paddingRight) : padBase;
    var innerW = Math.max(1, containerW - padL - padR);
    var chipH = minTouch ? Math.max(CHIP_SIZES[sizeKey].height, CHIP_MIN_TOUCH) : CHIP_SIZES[sizeKey].height;

    var rows = [];
    var curRow = [];
    var curX = 0;
    for (var i = 0; i < valid.length; i++) {
      var item = valid[i];
      var natW = chipEstimateWidth(item.label, sizeKey, false, minTouch);
      var w = Math.min(innerW, natW);
      if (curRow.length === 0) {
        curRow.push({ item: item, width: w, clipped: natW > innerW });
        curX = w;
      } else if (curX + gap + w <= innerW) {
        curRow.push({ item: item, width: w, clipped: natW > innerW });
        curX += gap + w;
      } else {
        rows.push(curRow);
        curRow = [{ item: item, width: w, clipped: natW > innerW }];
        curX = w;
      }
    }
    if (curRow.length > 0) rows.push(curRow);

    var contentH = rows.length * chipH + Math.max(0, rows.length - 1) * rowGap;
    var totalH = contentH + padT + padB;
    var rowViews = [];
    for (var r = 0; r < rows.length; r++) {
      var line = rows[r];
      var lineChips = [];
      for (var c = 0; c < line.length; c++) {
        var slot = line[c];
        var entry = slot.item;
        var isSel = activeMap[entry.key] === true;
        var chipProps = {
          label: entry.label,
          selected: isSel,
          disabled: entry.disabled,
          size: sizeKey,
          minTouch: minTouch
        };
        if (p.color !== undefined) chipProps.color = p.color;
        if (slot.clipped) chipProps.style = { width: slot.width };
        if (!entry.disabled && onChange) {
          chipProps.onPress = (function (k, wasSel) {
            return function () {
              if (disposed) return;
              var next;
              if (mode === 'single') {
                next = wasSel ? (allowDeselect ? [] : [k]) : [k];
              } else if (wasSel) {
                next = [];
                for (var ai = 0; ai < activeKeys.length; ai++) {
                  if (activeKeys[ai] !== k) next.push(activeKeys[ai]);
                }
              } else {
                next = activeKeys.slice();
                next.push(k);
              }
              onChange(next);
            };
          })(entry.key, isSel);
        }
        var chipId = Chip(chipProps);
        chipIds.push(chipId);
        lineChips.push(chipId);
      }
      var rowView = View({
        style: {
          width: innerW,
          height: chipH,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'start',
          padding: 0,
          gap: gap,
          borderRadius: 0,
          scroll: 'none'
        }
      }, lineChips);
      rowIds.push(rowView);
      rowViews.push(rowView);
    }

    var rootStyle = {
      width: containerW,
      height: totalH,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'start',
      padding: padBase,
      gap: rowGap,
      borderRadius: 0,
      scroll: 'none'
    };
    if (userStyle) {
      Object.keys(userStyle).forEach(function (key) {
        if (key === 'width' || key === 'height' || key === 'gap') return;
        if (key === 'flexDirection' || key === 'alignItems') return;
        if (key === 'background' || key === 'borderColor') {
          var resolved = bcResolveStyleColor(userStyle[key], colors);
          if (resolved !== null) rootStyle[key] = resolved;
          return;
        }
        if (key === 'backgroundColor') {
          if (userStyle.background === undefined) {
            var resolvedBg = bcResolveStyleColor(userStyle[key], colors);
            if (resolvedBg !== null) rootStyle.background = resolvedBg;
          }
          return;
        }
        rootStyle[key] = userStyle[key];
      });
    }
    var root = View({ parent: parentId, style: rootStyle }, rowViews);
    return finish(root);
  }
  shell.ChipGroup = ChipGroup;
  shell.Stat = Stat;
  shell.DescriptionList = DescriptionList;
  shell.Timeline = Timeline;
  shell.Table = Table;
  shell.Calendar = Calendar;
  /* Internal harness anchor: node-free date math, intentionally not enumerable
   * so the JS <-> .d.ts contract gate sees only the public Calendar API. */
  Object.defineProperty(shell, 'calendarMonthGrid', { value: calendarMonthGrid, enumerable: false });
  shell.EmptyState = EmptyState;
  shell.Avatar = Avatar;
  shell.Banner = Banner;
  shell.Divider = Divider;
  shell.Stack = Stack;
  shell.StatusBar = StatusBar;
  shell.Keyboard = Keyboard;
  shell.Switch = Switch;
  shell.SegmentedControl = SegmentedControl;
  shell.Stepper = Stepper;
  shell.SwipeRow = SwipeRow;
  shell.Checkbox = Checkbox;
  shell.TextField = TextField;
  shell.DatePicker = DatePicker;
  shell.Tabs = Tabs;
  shell.Accordion = Accordion;
  shell.Badge = Badge;
  shell.Pill = Pill;
  shell.Skeleton = Skeleton;
  shell.ClickWheel = ClickWheel;
  shell.ColorPicker = ColorPicker;
  shell.hsvToHex = hsvToHex;
  shell.hexToHsv = hexToHsv;
  shell.Slider = Slider;
  shell.RangeSlider = RangeSlider;
  shell.Progress = Progress;
  shell.Spinner = Spinner;
  shell.Sparkline = Sparkline;
  shell.BarChart = BarChart;
  shell.LineChart = LineChart;
  /* Internal harness anchor: node-free geometry, intentionally not enumerable
   * so the JS <-> .d.ts contract gate sees only the public LineChart API. */
  Object.defineProperty(shell, 'lineChartGeometry', { value: lineChartGeometry, enumerable: false });
  shell.SafeArea = SafeArea;
  shell.safeInsets = safeInsets;
  shell.Card = Card;
  shell.IconButton = IconButton;
  shell.EdgeNavigation = EdgeNavigation;
  shell.Launcher = Launcher;
  shell.ListView = ListView;
  shell.Dialog = Dialog;
  shell.ActionSheet = ActionSheet;
  shell.Tooltip = Tooltip;
  shell.Toast = Toast;
  shell.dispose = dispose;
  lume.ui = lume.ui || {};
  lume.ui.shell = shell;

  /* Typed preference wrapper over lume.storage.kv (r343): synchronous,
   * never throws, isolated under the 'p:' key prefix, sorted keys(). */
  var PREFS_PREFIX = 'p:';
  var PREFS_KEY_MAX = 13;   /* NVS LUME_KV_KEY_MAX(15) - 'p:'.length(2) */
  var PREFS_VAL_MAX = 4000; /* NVS LUME_KV_VALUE_MAX: payload bytes < 4000 */
  function prefsUtf8Len(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length &&
               s.charCodeAt(i + 1) >= 0xDC00 && s.charCodeAt(i + 1) <= 0xDFFF) { n += 4; i++; }
      else n += 3;
    }
    return n;
  }
  function prefsKey(key) {
    if (typeof key !== 'string' || !key.length || key.indexOf('\0') >= 0) return null;
    return prefsUtf8Len(key) > PREFS_KEY_MAX ? null : PREFS_PREFIX + key;
  }
  function prefsKv() {
    return (typeof lume !== 'undefined' && lume && lume.storage && lume.storage.kv)
      ? lume.storage.kv : null;
  }
  function prefsGetRaw(fk) {
    var kv = prefsKv();
    if (!kv || typeof kv.get !== 'function') return null;
    try { var v = kv.get(fk); return typeof v === 'string' ? v : null; }
    catch (e) { return null; }
  }
  function prefsSetRaw(fk, str) {
    if (typeof str !== 'string' || str.indexOf('\0') >= 0 || prefsUtf8Len(str) >= PREFS_VAL_MAX) return -1;
    var kv = prefsKv();
    if (!kv || typeof kv.set !== 'function') return -3;
    try { var rc = kv.set(fk, str); return typeof rc === 'number' ? rc : -2; }
    catch (e) { return -2; }
  }
  var prefs = {
    getString: function (key, fallback) {
      var fk = prefsKey(key);
      if (!fk) return fallback;
      var raw = prefsGetRaw(fk);
      return raw === null ? fallback : raw;
    },
    getNumber: function (key, fallback) {
      var fk = prefsKey(key);
      if (!fk) return fallback;
      var raw = prefsGetRaw(fk);
      if (raw === null || raw.trim() === '') return fallback;
      var n = Number(raw);
      return (typeof n === 'number' && isFinite(n)) ? n : fallback;
    },
    getBool: function (key, fallback) {
      var fk = prefsKey(key);
      if (!fk) return fallback;
      var raw = prefsGetRaw(fk);
      if (raw === '1' || raw === 'true') return true;
      if (raw === '0' || raw === 'false') return false;
      return fallback;
    },
    setString: function (key, value) {
      var fk = prefsKey(key);
      return (!fk || typeof value !== 'string') ? -1 : prefsSetRaw(fk, value);
    },
    setNumber: function (key, value) {
      var fk = prefsKey(key);
      return (!fk || typeof value !== 'number' || !isFinite(value)) ? -1 : prefsSetRaw(fk, String(value));
    },
    setBool: function (key, value) {
      var fk = prefsKey(key);
      return (!fk || typeof value !== 'boolean') ? -1 : prefsSetRaw(fk, value ? '1' : '0');
    },
    getJSON: function (key, fallback) {
      var fk = prefsKey(key);
      if (!fk) return fallback;
      var raw = prefsGetRaw(fk);
      if (raw === null) return fallback;
      var parsed;
      try { parsed = JSON.parse(raw); } catch (e) { return fallback; }
      if (Array.isArray(fallback)) return Array.isArray(parsed) ? parsed : fallback;
      if (fallback !== null && typeof fallback === 'object') {
        return (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : fallback;
      }
      if (fallback === null || fallback === undefined) {
        return (parsed !== null && typeof parsed === 'object') ? parsed : fallback;
      }
      if (typeof fallback === 'number') {
        return (typeof parsed === 'number' && isFinite(parsed)) ? parsed : fallback;
      }
      return (typeof parsed === typeof fallback) ? parsed : fallback;
    },
    setJSON: function (key, value) {
      var fk = prefsKey(key);
      if (!fk || value === undefined || typeof value === 'function' || typeof value === 'symbol') return -1;
      var str;
      try { str = JSON.stringify(value); } catch (e) { return -1; }
      return typeof str === 'string' ? prefsSetRaw(fk, str) : -1;
    },
    remove: function (key) {
      var fk = prefsKey(key);
      if (!fk) return -1;
      var kv = prefsKv();
      if (!kv || typeof kv.remove !== 'function') return -3;
      try { var rc = kv.remove(fk); return typeof rc === 'number' ? rc : -2; }
      catch (e) { return -2; }
    },
    keys: function (prefix) {
      if (prefix !== undefined && typeof prefix !== 'string') return [];
      var kv = prefsKv();
      if (!kv || typeof kv.keys !== 'function') return [];
      var raw;
      try { raw = kv.keys(); } catch (e) { return []; }
      if (!Array.isArray(raw)) return [];
      var pfx = prefix === undefined ? '' : prefix;
      var out = [];
      for (var i = 0; i < raw.length; i++) {
        var k = raw[i];
        if (typeof k !== 'string' || k.slice(0, PREFS_PREFIX.length) !== PREFS_PREFIX) continue;
        var bare = k.slice(PREFS_PREFIX.length);
        if (!bare.length) continue;
        if (pfx.length > 0 && bare.slice(0, pfx.length) !== pfx) continue;
        out.push(bare);
      }
      out.sort();
      return out;
    }
  };
  lume.storage = lume.storage || {};
  lume.storage.prefs = prefs;
})();
