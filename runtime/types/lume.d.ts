/**
 * Lume JS API types (M1 surface — grows in M2/M3).
 */

declare namespace lume.ui {
  interface Style {
    display?: 'flex';
    flexDirection?: 'row' | 'column';
    flexWrap?: 'nowrap' | 'wrap';
    justifyContent?: 'start' | 'end' | 'center' | 'space-between' | 'space-around' | 'space-evenly';
    alignItems?: 'start' | 'end' | 'center' | 'stretch';
    gap?: number;
    /** All four sides; `paddingTop`/`Right`/`Bottom`/`Left` override one edge. */
    padding?: number;
    paddingTop?: number;
    paddingRight?: number;
    paddingBottom?: number;
    paddingLeft?: number;
    /** Outer spacing, all four sides; per-side keys override one edge. */
    margin?: number;
    marginTop?: number;
    marginRight?: number;
    marginBottom?: number;
    marginLeft?: number;
    /** 0..255 LVGL flex grow factor; needs a flex parent with free main-axis space. */
    flexGrow?: number;
    borderRadius?: number;
    borderWidth?: number;
    /** #RRGGBB or a key in lume.theme.get().colors. */
    borderColor?: string | (() => string);
    opacity?: number | (() => number); // 0..1
    x?: number | (() => number);
    y?: number | (() => number);
    transition?: { property: 'bg' | 'x' | 'y' | 'width' | 'height' | 'opacity'; durationMs: number; easing?: lume.anim.NativeEasing };
    /** #RRGGBB or a key in lume.theme.get().colors; number keeps the M1 bg path. */
    background?: string | number | (() => string | number);
    /** Pixel, `'0%'`-`'100%'` of the parent content area, or `'auto'` (content size). */
    width?: number | `${number}%` | 'auto' | (() => number);
    height?: number | `${number}%` | 'auto' | (() => number);
    /** Bounds applied to the computed size; most useful together with `'auto'`. */
    minWidth?: number;
    maxWidth?: number;
    minHeight?: number;
    maxHeight?: number;
    /** `'absolute'` takes the node out of the parent's flex flow (x/y apply). */
    position?: 'relative' | 'absolute';
    /** Offsets applied after layout/alignment; also accepts a percentage of the node's own size. */
    translateX?: number | `${number}%`;
    translateY?: number | `${number}%`;
    /** Label alignment inside its own box (Text and Button captions). */
    textAlign?: 'left' | 'center' | 'right' | 'auto';
    /** Overflow behaviour of a label that is wider/taller than its box. */
    longMode?: 'wrap' | 'dots' | 'scroll' | 'scroll-circular' | 'clip';
    /** Font size in px; snapped to the nearest bundled face (14/20/32) and
     * multiplied by `lume.theme.get().fontScale` first. CJK glyphs fall back
     * to the bundled simplified-Chinese face. */
    fontSize?: number | (() => number);
    /** Horizontal letter spacing in px (may be negative). */
    letterSpacing?: number | (() => number);
    /** Vertical line spacing in px (may be negative). */
    lineHeight?: number | (() => number);
    /** Enables LVGL native scrolling on a View. */
    scroll?: 'vertical' | 'horizontal' | 'none';
    scrollbar?: 'off' | 'auto' | 'on';
  }

  /** Nodes are numeric ids returned by the embedded prelude. */
  type Node = number;
  /** LVGL alignment: an `ALIGN_*` constant (0..20) or its kebab-case name.
   * `outside-*` (and the `above`/`below`/`left-of`/`right-of` aliases) place the
   * node next to its base and therefore need `alignTo`. */
  type Align = number
    | 'center' | 'top-left' | 'top-mid' | 'top-right' | 'bottom-mid' | 'bottom-left' | 'bottom-right' | 'left-mid' | 'right-mid'
    | 'outside-top-left' | 'outside-top-mid' | 'outside-top-right'
    | 'outside-bottom-left' | 'outside-bottom-mid' | 'outside-bottom-right'
    | 'outside-left-top' | 'outside-left-mid' | 'outside-left-bottom'
    | 'outside-right-top' | 'outside-right-mid' | 'outside-right-bottom'
    | 'above' | 'below' | 'left-of' | 'right-of';
  interface ViewProps {
    style?: Style;
    parent?: Node;
    bg?: number | (() => number);
    w?: number;
    h?: number;
    /** Aligned inside `alignTo` (or the parent) with `alignOffset` applied. */
    align?: Align;
    /** Node to align against; 0 or omitted means the parent. */
    alignTo?: Node;
    alignOffset?: { x?: number; y?: number };
    visible?: boolean;
    onPress?: () => void;
    onScroll?: (offsetPx: number) => void;
  }
  interface ListProps<T> { style: Style & { height: number }; parent?: Node; items: T[] | (() => T[]); itemHeight: number; overscan?: number; renderItem(item: T, index: number): Node }
  interface TextProps extends ViewProps { text?: string | (() => string) }
  interface ButtonProps extends ViewProps { title?: string | (() => string); onPress?: () => void }
  /** PNG/JPEG or mini-SVG. SVG supports rect/circle/ellipse/line/polyline/polygon/path,
   * solid fill/stroke/opacity and viewBox; transform, gradients, filters and text are unsupported.
   * SVG intrinsic size comes from pixel width/height or viewBox. Raster targets are at most 480×480. */
  interface ImageProps { src: ArrayBuffer; style?: Style; parent?: Node }
  /** RGB565 canvas, fixed size. All coordinates use canvas-local integer pixels. */
  interface CanvasContext {
    /** Canvas node id for native renderers that write to this canvas. */
    readonly nodeId: Node;
    fillColor(color: `#${string}` | number): void;
    /** Clears to black. */
    clear(): void;
    fillRect(x: number, y: number, width: number, height: number): void;
    line(x1: number, y1: number, x2: number, y2: number, color: `#${string}` | number, width?: number): void;
    /** Up to 240 [x,y] points. */
    polyline(points: [number, number][], color: `#${string}` | number, width?: number): void;
    circle(x: number, y: number, radius: number, color: `#${string}` | number): void;
    /** Anti-aliased solid circle at canvas-local integer centre; radius is in pixels. */
    fillCircle(cx: number, cy: number, r: number, color: `#${string}` | number): void;
    /** Anti-aliased solid axis-aligned ellipse; rx/ry are pixel radii. */
    fillEllipse(cx: number, cy: number, rx: number, ry: number, color: `#${string}` | number): void;
    /** Anti-aliased axis-aligned ellipse outline. Width defaults to 1 pixel (1..16), as for line. */
    ellipse(cx: number, cy: number, rx: number, ry: number, color: `#${string}` | number, width?: number): void;
    /**
     * Native anti-aliased annulus arc (r48). Angles are degrees, clockwise from
     * +x (3 o'clock), wrapping at 360; `from == to` draws a round dot and a
     * full 360° sweep draws a ring. Rendered in C (exact annulus geometry, AA
     * edges, round end caps) — no JS polyline sampling. Fractional degrees are
     * rounded to integers (≤0.5° boundary discretisation).
     */
    arc(cx: number, cy: number, r: number, from: number, to: number, width: number, color: `#${string}` | number): void;
    /** LVGL default 14px font; UTF-8 text at most 256 bytes. */
    text(x: number, y: number, str: string, color: `#${string}` | number, size?: 14): void;
    /**
     * Uploads a polyline once and returns its path id (1..8 per canvas). The
     * geometry is kept by the runtime and replayed by drawPath(), so a static
     * picture costs no JS per frame. Up to 240 points.
     */
    retainPath(points: [number, number][], color: `#${string}` | number, width?: number): number;
    /** Same, for independent segments `[x1,y1,x2,y2]` (tick marks, grids); 1..240 entries. */
    retainSegments(segments: [number, number, number, number][], color: `#${string}` | number, width?: number): number;
    /** Replays a retained path, optionally offset by (dx, dy) pixels. */
    drawPath(pathId: number, dx?: number, dy?: number): void;
    /**
     * Uploads an RGB565 bitmap once (r81) and returns 0 on success. `pixels`
     * must be a Uint16Array of exactly `w*h` entries; slot ids are 1..8 per
     * canvas and re-defining a slot replaces the previous bitmap. Pixels equal
     * to 0x0000 (pure black) are transparent when drawn — use #000001 for
     * near-black ink. The runtime keeps a PSRAM copy (8-slot budget caps all
     * sprites of one canvas at 460,800 bytes), so per-frame redraws pay one
     * drawImage() call instead of per-pixel JS.
     */
    retainImage(slot: number, w: number, h: number, pixels: Uint16Array): number;
    /**
     * Replays a retained sprite at (dx, dy), clipping to the canvas edges.
     * `flip` mirrors the sprite horizontally (characters facing left/right).
     */
    drawImage(slot: number, dx?: number, dy?: number, flip?: boolean): void;
  }
  interface CanvasProps {
    /** 1..480 pixels; all canvases share a 921,600-byte (2 full-frame) RGB565 pool (2x image bytes by default, 1x with singleBuffer). */
    width: number;
    height: number;
    /**
     * Runs on creation and when a signal read inside changes. Return one or up
     * to eight local dirty rectangles: these are the contract for the changed
     * pixels, used both to clip the frame raster and to bound the flush window.
     * Draw calls made outside the returned rects are not published; the rects
     * do not retroactively clip drawing already issued on the work buffer, so
     * keep them in sync with what onDraw actually paints. Omit the return value
     * (`undefined`) to invalidate the whole canvas; an empty array is not a
     * valid redraw.
     */
    onDraw(ctx: CanvasContext): void | {x: number; y: number; w: number; h: number} | Array<{x: number; y: number; w: number; h: number}>;
    parent?: Node;
    /** Layout styling; width and height must be specified above. */
    style?: Omit<Style, 'width' | 'height'>;
    /** Opt into single buffering (1x PSRAM instead of 2x front+work); use only for full-frame redraw loops (games), not dirty-rect dials/rings. Default false. */
    singleBuffer?: boolean;
  }

  /** Anti-aliased LVGL arc (native `lv_arc`), for ring gauges. Unlike Canvas,
   * which writes raw pixels, the arc is drawn with coverage so it stays smooth.
   * `style.background` is the value ring colour, `track` the background ring. */
  interface ArcProps extends ViewProps {
    /** 0..100 percent of the start->end sweep, or a getter bound to signals. */
    value?: number | (() => number);
    /** Start angle in degrees (LVGL convention: clockwise, 0 = 3 o'clock). */
    start?: number;
    /** End angle in degrees. Defaults to 135 -> 45 (270-degree open ring). */
    end?: number;
    /** Ring stroke width in px. */
    thickness?: number;
    /** Track (background ring) colour: #RRGGBB or a theme colour key. */
    track?: string;
    /** Value-ring colour: #RRGGBB or a theme colour key. `style.background`
     * carries the same meaning and is accepted too, but on an arc it is never
     * treated as a box fill. */
    color?: string | (() => string);
  }
  function Arc(props: ArcProps): Node;
  function View(props: ViewProps, children?: Node[]): Node;
  function List<T>(props: ListProps<T>): Node;
  function Text(props: TextProps): Node;
  function Button(props: ButtonProps): Node;
  /** Returns a node id, or -1 invalid/oversize, -2 decode failure, -3 OOM/queue failure. */
  function Image(props: ImageProps): Node;
  function Canvas(props: CanvasProps): Node;
}

/** Optional JS bundle module: import runtime/shell.js before using these components. */
declare namespace lume.ui.shell {
  interface SafeInsets { top: number; right: number; bottom: number; left: number }
  interface SafeAreaProps {
    parent?: lume.ui.Node;
    /** Defaults to square. Round uses the largest centered inscribed square. */
    shape?: 'square' | 'round';
    /** Screen diameter/side in logical pixels; defaults to the runtime screen width. */
    size?: number;
    children?: lume.ui.Node[];
  }
  /** Insets in logical pixels; supply the screen's shape and integer diameter/side. */
  function safeInsets(shape: 'square' | 'round', size: number): SafeInsets;
  /** Parents children in a centered safe rectangle; warns once for known oversized View children. */
  function SafeArea(props?: SafeAreaProps): lume.ui.Node;
  /** Visual tone variants supported by shell.Card (r353). */
  type CardTone = 'surface' | 'accent' | 'danger' | 'success';
  /** Props for shell.Card (r353). */
  interface CardProps {
    /** Optional parent node id. */
    parent?: lume.ui.Node;
    /** Child node ids appended in order; non-array values degrade to an empty array. */
    children?: lume.ui.Node[];
    /** Optional style overrides applied after Card defaults (highest priority). */
    style?: lume.ui.Style;
    /** Press callback (replaced with a no-op while disabled is true). */
    onPress?: () => void;
    /** Visual tone resolved from lume.theme.get().colors and repainted on lume.theme.set().
     * 'surface' keeps the literal 'surface' token; unknown values throw TypeError. Default 'surface'. */
    tone?: CardTone;
    /** Inner padding in px (nonnegative integer; invalid values throw RangeError). Default 16. */
    padding?: number;
    /** Corner radius in px (nonnegative integer; invalid values throw RangeError).
     * Defaults to lume.theme.get().radius when defined, otherwise 12. */
    radius?: number;
    /** Flex child gap in px (nonnegative integer; invalid values throw RangeError). Default 12. */
    gap?: number;
    /** Disabled: dims the card (opacity 0.45) and replaces onPress with a no-op callback.
     * Note: prelude View has no native a11y disabled flag (see KNOWN-SIMPLIFICATIONS). Default false. */
    disabled?: boolean;
    /** Semantic accessibility label. An empty Card with neither children nor a11yLabel warns once
     * via console.warn and still renders. Note: prelude View has no native a11y passthrough. */
    a11yLabel?: string;
  }
  /** Flex-column card container (r353 hardened: reactive tone, padding/radius/gap knobs,
   * disabled gating, empty-card a11yLabel warning, and shell.dispose cleanup). */
  function Card(props?: CardProps): lume.ui.Node;
  /** Visual tone variants supported by shell.IconButton (r352). */
  type IconButtonTone = 'neutral' | 'primary' | 'danger';
  /** Props for shell.IconButton (r352). */
  interface IconButtonProps {
    /** Optional parent node id. */
    parent?: lume.ui.Node;
    /** Glyph text rendered centered. Must be a short ASCII string (<= 4 chars is the intended use). */
    title?: string;
    /** Touch target edge in px (integer 1..120; 56..120 recommended for standalone watch hit targets).
     * Non-finite or non-numeric values throw TypeError; out-of-range values throw RangeError. Default 56. */
    size?: number;
    /** Visual tone. neutral = surfaceAlt bg / textInk fg (current behavior),
     * primary = accent bg / surface fg, danger = danger bg / surface fg. Default 'neutral'. */
    tone?: IconButtonTone;
    /** Disabled: dimmed surfaceAlt background (opacity 0.45) and no-op onPress dispatch.
     * Note: prelude Button has no native a11y disabled flag (see KNOWN-SIMPLIFICATIONS). Default false. */
    disabled?: boolean;
    /** Screen-reader label. Defaults to `title`; an IconButton with neither warns once via console.warn
     * and still renders. Note: prelude Button has no native a11y passthrough (see KNOWN-SIMPLIFICATIONS). */
    a11yLabel?: string;
    /** Optional style overrides applied after IconButton defaults. */
    style?: lume.ui.Style;
    /** Press callback (replaced with a no-op while disabled is true). */
    onPress?: () => void;
  }
  /** Round button for compact actions (r352 hardened: tone, disabled, a11yLabel warning,
   * and shell.dispose cleanup). Default touch target is 56 px. */
  function IconButton(props?: IconButtonProps): lume.ui.Node;
  interface DialogButton {
    label: string;
    style?: 'plain' | 'primary' | 'danger';
    onPress?: () => void;
  }
  interface DialogProps {
    title: string;
    message?: string;
    buttons: DialogButton[];
    /** true (default): backdrop tap closes the top dialog; false: backdrop only intercepts touch. */
    modal?: boolean;
  }
  /** Opens above existing dialogs. Returns an idempotent close function. */
  function Dialog(props: DialogProps): () => void;
  /** One selectable action row in shell.ActionSheet (r337). */
  interface ActionSheetItem {
    /** Unique nonempty identifier returned to onSelect; empty or duplicate throws TypeError. */
    key: string;
    /** Printable ASCII label text (no Unicode icon glyphs). */
    label: string;
    /** Row emphasis: 'plain' (default) uses theme text color; 'danger' uses theme danger color. */
    style?: 'plain' | 'danger';
    /** When true the row renders muted and ignores presses without closing the sheet. */
    disabled?: boolean;
  }
  interface ActionSheetProps {
    /** Optional heading rendered at the top of the sheet. */
    title?: string;
    /** Optional wrapped description rendered below the title. */
    message?: string;
    /** 1..8 action items (non-array throws TypeError; <1 or >8 throws RangeError). */
    items: ActionSheetItem[];
    /** Placement: 'auto' (default: 'bottom' on square, 'center' on round), 'bottom',
     * 'center', or an absolute screen point { x, y } clamped inside the safe bounds. */
    anchor?: 'auto' | 'bottom' | 'center' | { x: number; y: number };
    /** Screen shape override: 'auto' (default; honors __lumeScreen.shape or 466x466 round
     * geometry), 'square', or 'round' (inscribed safe square with 8 px StatusBar inset). */
    shape?: 'auto' | 'square' | 'round';
    /** Cancel row label (ASCII); defaults to 'CANCEL'; pass null to omit the cancel row. */
    cancelLabel?: string | null;
    /** true (default): backdrop tap closes the sheet; false: backdrop only intercepts touch. */
    modal?: boolean;
    /** Called with the pressed item's key after the sheet has already closed. */
    onSelect?: (key: string) => void;
    /** Called exactly once when the sheet closes by any path (selection, cancel, backdrop,
     * replacement, close(), or lume.app PAUS). */
    onClose?: () => void;
  }
  /** Opens a singleton anchored action sheet overlay and returns an idempotent close().
   * Opening a new ActionSheet closes any active one first. Closed automatically on PAUS. */
  function ActionSheet(props: ActionSheetProps): () => void;
  /** Anchored short hint bubble overlay props (r350). */
  interface TooltipProps {
    /** Anchor point in screen logical px. Long-press and gesture handlers
     * deliver { x, y } that map 1:1 to screen coordinates. */
    anchor: { x: number; y: number };
    /** 1..2 line plain-ASCII body text (non-empty; missing or empty throws TypeError). */
    text: string;
    /** Preferred side relative to the anchor; 'auto' (default) picks the side
     * with most safe room (ties: top > bottom > right > left). Falls back to
     * the opposite side if out of bounds, or center if all four sides overflow. */
    placement?: 'auto' | 'top' | 'bottom' | 'left' | 'right';
    /** When true (default), draws a directional notch using two 8x8 View blocks
     * (zero Canvas). */
    showArrow?: boolean;
    /** Auto-dismiss delay in ms: omitted uses 1800 for <=16 chars else 2600;
     * integer 1..10000 fades out 180ms before removal; 0 keeps it open until
     * close(), replacement, or PAUS. Non-integer or out-of-range throws RangeError. */
    durationMs?: number;
    /** Screen shape override: 'auto' (default; honors __lumeScreen.shape or
     * 466x466 round geometry), 'square', or 'round' (inscribed safe square with
     * 8px margin). */
    shape?: 'auto' | 'square' | 'round';
    /** When false (default), no backdrop mask is created so touches outside the
     * bubble pass through; when true, a 0.35-opacity fullscreen backdrop closes
     * the tooltip on tap. */
    modal?: boolean;
    /** Fired exactly once when the tooltip closes by any path (tap, close(),
     * auto-dismiss timer, singleton replacement, or lume.app PAUS). */
    onClose?: () => void;
  }
  /** Opens a singleton anchored hint bubble overlay and returns an idempotent
   * close() (r350). Pure View + Text with zero Canvas budget and zero firmware
   * changes; opening a new Tooltip closes any active one first and app PAUS
   * clears it automatically. On-device touch feel, contrast, and CST9220 timing
   * remain deferred to board bring-up. */
  function Tooltip(props: TooltipProps): () => void;
  namespace Toast {
    /** Replaces the active toast and restarts its duration. Never captures touch. */
    function show(message: string, options?: {durationMs?: number; position?: 'top' | 'bottom'}): void;
  }
  interface StatusBarProps {
    parent?: lume.ui.Node; left?: string | (() => string); right?: string | (() => string);
    height?: number; background?: string; clock?: boolean; x?: number; y?: number;
    /** 'round' insets the bar 8px inside the inscribed safe square so corners stay inside R<=240 (480px: [78..401]); default 'square'. */
    shape?: 'square' | 'round';
  }
  interface EdgeNavigationProps {
    parent?: lume.ui.Node; onBack?: () => boolean;
    onPageSwipe?: (dir: 'left' | 'right') => void;
    edgeWidth?: number; indicator?: boolean; width?: number; height?: number;
  }
  /** Per-letter feedback state for shell.Keyboard key caps.
   * 'hit' = green (right letter, right slot); 'present' = yellow (right letter,
   * wrong slot); 'miss' = grey (letter absent in the answer). */
  type KeyboardKeyState = 'hit' | 'present' | 'miss';
  /** Lowercase ASCII letter (a-z) -> feedback state. Unknown letters and
   * out-of-set values are ignored; SPACE / BKSP / ENTER are never tinted. */
  type KeyboardKeyStates = { [letter: string]: KeyboardKeyState };
  interface KeyboardProps {
    parent?: lume.ui.Node;
    /** Receives one lowercase ASCII character for each letter, plus ' ' for SPACE. */
    onKey?: (char: string) => void;
    onBackspace?: () => void;
    onSubmit?: () => void;
    /** Logical width; defaults to the screen width. */
    width?: number;
    /** Gap between keys, derived from theme.spacing and clamped to fit 40 px keys. */
    gap?: number;
    /** Key width in px (40..128); defaults to the largest size that fits the
     * 10-column top row. On a 480 px round screen, 44 px is the widest integer
     * key width that keeps all four 48 px-tall rows comfortably inside R<=240
     * (10 * 48 = 480 exceeds R=240 at any non-zero height). */
    keySize?: number;
    /** BKSP / ENTER width multiplier (1..3, default 1). E.g. 1.5 makes both
     * control keys 66 px on a 44 px keySize, keeping their labels readable and
     * >=48x48 inside the tapered bottom row. Letter and SPACE widths are untouched. */
    controlKeyRatio?: number;
    /** Key height in px (48..128, default Math.max(48, keySize)). Enforces the
     * 48 px vertical touch target floor across all four rows; root height tracks
     * 4 * keyHeight + 3 * gap + 2 * pad. */
    keyHeight?: number;
    /** Optional per-key tint map, or a signal getter returning one. A getter
     * makes each letter key re-resolve its own background on publish (only that
     * key's ATTR_BG_COLOR is rewritten; no node rebuild). Undefaulted/absent
     * keeps the r148 behaviour: every key uses the theme 'surface' colour. */
    keyStates?: KeyboardKeyStates | (() => KeyboardKeyStates);
    x?: number; y?: number;
    style?: lume.ui.Style;
  }
  /** QWERTY soft keyboard (three letter rows + SPACE / BKSP / ENTER). Returns the
   * root node; dispose(id) removes its rows and keys through the shell cleanup chain.
   * Pure JS — no native input method, no on-device touch calibration on this slice. */
  function Keyboard(props?: KeyboardProps): lume.ui.Node;
  /** r151 form primitives. All three are controlled: state lives in the app's
   * signal and is passed back in via `value`; the component holds no copy. */
  interface SwitchProps {
    parent?: lume.ui.Node;
    /** Boolean state, or a signal getter returning one. Defaults to false. */
    value?: boolean | (() => boolean);
    /** Called with the negated value on a press of the whole >=40 px row. */
    onChange?: (value: boolean) => void;
    /** Optional label string or signal getter, rendered to the right. */
    label?: string | (() => string);
    /** Row / touch-target height in px (40..128, default 48). */
    height?: number;
    /** Track width in px (48..480, default 72); the knob is height-8. */
    trackWidth?: number;
    x?: number; y?: number;
  }
  /** Boolean toggle: track + knob Views with theme-token state colours.
   * A press anywhere on the root emits onChange(!value); no internal state. */
  function Switch(props?: SwitchProps): lume.ui.Node;
  /** One mutually exclusive choice from 2..6 labelled segments (r256). */
  interface SegmentedOption {
    /** Printable ASCII label rendered in the segment. */
    label: string;
    /** Optional app-side payload; onChange still receives the segment index. */
    value?: unknown;
  }
  interface SegmentedControlProps {
    parent?: lume.ui.Node;
    /** 2..6 plain ASCII labels, or {label, value?} records; other lengths throw. */
    options: Array<string | SegmentedOption>;
    /** Selected index, or a signal getter returning one; clamped to [0, options.length-1].
     * Controlled: the component holds no copy of the state. Defaults to 0. */
    value?: number | (() => number);
    /** Called with the pressed segment's index. Does not set the value itself. */
    onChange?: (index: number) => void;
    /** Total width in px (default screen width - 48); segment height in px
     * (40..128, default 48; use >=48 on board for the touch-target red line). */
    width?: number; height?: number;
    x?: number; y?: number;
    style?: lume.ui.Style;
  }
  /** Controlled N-way segmented control. Pure View/Text: the selected segment
   * uses the accent fill, others surfaceAlt, through bound background getters
   * so a signal publish rewrites only attributes (no node rebuild). No Canvas.
   * dispose(node) removes the root, segments and labels. CO5300 contrast and
   * touch feel are deferred to board bring-up. */
  function SegmentedControl(props?: SegmentedControlProps): lume.ui.Node;
  /** 数值步进器 props（r260）。与 SegmentedControl 同族：受控组件，value 由 app
   * 持有，组件不保存状态副本。 */
  interface StepperProps {
    parent?: lume.ui.Node;
    /** 当前数值，或返回数值的 signal getter；读取时 clamp 到 [min, max]。
     * 受控：组件不持状态副本。默认取 min。 */
    value?: number | (() => number);
    /** 数值下界；默认 0。必须是有限数且严格小于 max。 */
    min?: number;
    /** 数值上界；默认 100。必须是有限数且严格大于 min。 */
    max?: number;
    /** 每次 +/- 的增量；默认 1，必须为正数，且 (max-min)/step <= 4096。 */
    step?: number;
    /** 按下 +/- 时只回报 clamp 后的新值，不自行写回 value。 */
    onChange?: (value: number) => void;
    /** 总宽度 px（默认屏宽 - 48）；高度 px（40..128，默认 48；板上触控红线
     * 建议使用 >=48）。三段等宽：'-' 按钮 | 居中值 | '+' 按钮。 */
    width?: number; height?: number;
    x?: number; y?: number;
    style?: lume.ui.Style;
  }
  /** 受控数值步进器：纯 View/Text 三段一行，禁用 Canvas。按钮用 accent 底、
   * 值区用 surfaceAlt 底，文字取 bg / text 主题色；这些取色与值 Text 都是
   * bound getter，signal publish 只改 ATTR，不重建节点。中值格式化：整数
   * 直接 String(v)，非整数保留 step 决定的小数位（以整数运算消除浮点尾数）。
   * dispose(node) 移除 root、三个段与三个文本节点。CO5300 对比度、连打与
   * 误触手感 deferred to board bring-up。 */
  function Stepper(props?: StepperProps): lume.ui.Node;
  /** Swipe-to-reveal action row props (r325). Horizontal left-pan slides
   * `content` to expose the trailing action button while letting vertical
   * drags pass through to a scrollable ancestor. */
  interface SwipeRowProps {
    parent?: lume.ui.Node;
    /** Row width in px (integer 1..16384, default Math.max(40, screen.w - 88)). */
    width?: number;
    /** Row height in px (integer 1..480, default 56). */
    height?: number;
    /** Revealed action button width in px (integer 1..(width - 1), default Math.min(96, width - 1)). */
    actionWidth?: number;
    /** Revealed action button text (non-empty ASCII string, default 'DELETE'; empty or non-string throws TypeError). */
    actionLabel?: string;
    /** Action button background color (#RRGGBB or theme token, default '#B4232F'). */
    actionBackground?: string | number;
    /** Row container background color (#RRGGBB or theme token, default theme 'surfaceAlt'). */
    background?: string | number;
    /** Foreground node(s) mounted inside the sliding content layer. */
    content?: lume.ui.Node | lume.ui.Node[];
    /** Invoked with no arguments when the revealed action button is tapped; the row closes afterward. */
    onAction?: () => void;
  }
  /** Imperative handle returned by shell.SwipeRow(). */
  interface SwipeRowHandle {
    /** Outer row container node (registered with shell.dispose()). */
    row: lume.ui.Node;
    /** Foreground View node that translates horizontally during swipe. */
    content: lume.ui.Node;
    /** Underlying trailing action View node revealed on left swipe. */
    action: lume.ui.Node;
    /** Current translateX in px (0 = closed, -actionWidth = fully open). */
    offset(): number;
    /** true when the row is settled in the open state. */
    isOpen(): boolean;
    /** Animate back to closed (offset 0) without firing onAction. */
    close(): void;
    /** Unbind gestures, unregister from the one-open group, and remove nodes. */
    dispose(): void;
  }
  /** Swipe-to-reveal list row with one-open exclusivity: settling a row open
   * automatically closes any other open SwipeRow. Call `SwipeRow.closeAll()`
   * on scroll or page transitions to close all live rows. Touch feel and
   * CO5300 contrast remain deferred to board bring-up. */
  function SwipeRow(props?: SwipeRowProps): SwipeRowHandle;
  namespace SwipeRow {
    /** Close every live SwipeRow without firing onAction (call on scroll/page change). */
    function closeAll(): void;
  }
  /** 复选框 props（r261）。与 Switch/Stepper 同族：受控组件，value 由 app
   * 持有，组件不保存状态副本。 */
  interface CheckboxProps {
    parent?: lume.ui.Node;
    /** 当前勾选状态，或返回 boolean 的 signal getter。受控：组件不持状态
     * 副本。默认 false。 */
    value?: boolean | (() => boolean);
    /** 按下时只回报建议的下一个布尔值（!当前值），不自行写回 value。 */
    onChange?: (checked: boolean) => void;
    /** 勾选框右侧的可选标签；可打印 ASCII 字符串或返回字符串的 signal
     * getter（r64：固件字体无 Unicode 符号字形）。 */
    label?: string | (() => string);
    /** 正方形勾选框边长 px（24..128，默认 40）。整行触控目标高度独立于
     * boxSize：默认/下限 48px（DESIGN-TOKENS 触控红线），勾选框在行内垂直
     * 居中。 */
    boxSize?: number;
    /** 整行触控目标高度 px（48..128，默认 max(48, boxSize)）。 */
    height?: number;
    x?: number; y?: number;
  }
  /** 受控复选框：正方形 View + 可选 ASCII 标签，禁用 Canvas。勾选框用
   * accent / surfaceAlt 底，勾形是可打印 ASCII 'x'（未勾选时留空），文字取
   * bg / text 主题色；这些取色与勾形 Text 都是 bound getter，signal publish
   * 只发 ATTR（不重建节点）。整行（勾选框 + 标签）是触控目标，与 Switch
   * 同构。dispose(node) 移除 root、勾选框与标签节点。CO5300 对比度、触控
   * 手感与标签换行 deferred to board bring-up。 */
  function Checkbox(props?: CheckboxProps): lume.ui.Node;
  /** Controlled single-line text input props (r338). Like the r151 form
   * primitives, the text lives in the app's signal; the component holds no copy. */
  interface TextFieldProps {
    parent?: lume.ui.Node;
    /** Current text, or a signal getter returning it. Controlled: every input
     * reports the next string through onChange; the component never stores it.
     * When omitted the field is a non-controlled read-only display (empty text). */
    value?: string | (() => string);
    /** Called once after each accepted character, SPACE or backspace with the
     * full next text. Must be a function when supplied. */
    onChange?: (text: string) => void;
    /** Called with the current text when ENTER is pressed on the keyboard. */
    onSubmit?: (text: string) => void;
    /** Low-contrast hint shown while the text is empty (printable ASCII).
     * Defaults to 'Enter text'. */
    placeholder?: string;
    /** Maximum character count (integer 1..256, default 64). Input beyond the
     * limit is silently ignored; display left-truncates with an ASCII '...'
     * marker so the edited tail stays visible. */
    maxLength?: number;
    /** Render an ASCII 'X' clear button on the right; tapping it emits
     * onChange('') and leaves the keyboard's open/closed state unchanged.
     * Defaults to true; suppressed when readOnly or value is absent. */
    clearable?: boolean;
    /** Read-only display: taps do not open the keyboard and no callback fires.
     * Defaults to false. */
    readOnly?: boolean;
    /** Open the keyboard on mount instead of on the first tap. Defaults to false. */
    autoFocus?: boolean;
    /** Display width px (default screen width - 48); field height px
     * (40..128, default 56). */
    width?: number; height?: number;
    x?: number; y?: number;
    style?: lume.ui.Style;
  }
  /** Controlled single-line text field. Returns the display-area node.
   * shell.Keyboard is the ONLY character source: a tap on the field opens a
   * modal keyboard overlay (mask + reused keyboard); a mask tap, PAUS or
   * dispose() removes it completely. Text is a bound getter, so a signal
   * publish rewrites attributes without rebuilding nodes. The cursor and all
   * glyphs are printable ASCII (r64); no native input method is involved. */
  function TextField(props?: TextFieldProps): lume.ui.Node;
  /** DateValue is a printable-ASCII string: 'YYYY-MM-DD' in date mode,
   * 'HH:MM' in time mode. The seconds wheel is visible but not serialised. */
  type DateValue = string;
  /** Three-column wheel date/time picker props (r339). Pure JS shell overlay:
   * no Canvas, no bridge ATTR/OP and no prelude change. Every glyph is ASCII. */
  interface DatePickerProps {
    parent?: lume.ui.Node;
    /** Initial selection, or a signal getter returning one. A getter is read
     * at open() (never snapshotted at construction), so reopening picks up the
     * app's current value. Out-of-range values clamp to min/max on open. */
    value?: DateValue | (() => DateValue);
    /** Inclusive lower bound. Defaults to '1970-01-01' (date) / '00:00' (time). */
    min?: DateValue;
    /** Inclusive upper bound. Defaults to '2100-12-31' (date) / '23:59' (time). */
    max?: DateValue;
    /** 'date' (default) shows YEAR/MONTH/DAY; 'time' shows HOUR/MIN/SEC. */
    mode?: 'date' | 'time';
    /** Optional printable-ASCII heading. */
    title?: string;
    /** Screen shape override: 'auto' (default; honors __lumeScreen.shape or
     * 466x466 round geometry), 'square' or 'round'. Reuses shell.safeInsets. */
    shape?: 'auto' | 'square' | 'round';
    /** Called once on OK with the padded selection ('YYYY-MM-DD' or 'HH:MM').
     * Dragging or tapping a wheel alone never calls it. */
    onChange?: (next: DateValue) => void;
    /** Called exactly once when the picker closes by any path (OK, CANCEL,
     * backdrop tap, replacement, close(), or lume.app PAUS). On OK the order
     * is fixed: onChange(next) first, then onClose(). */
    onClose?: () => void;
  }
  /** Controlled three-column wheel picker. year/month values converge the day
   * to the real month length (including the 4/100/400 leap-year rule), and
   * min/max hide out-of-range rows so no column can step past a bound. The
   * selected row is accent-coloured and neighbouring rows fade. A stable
   * hidden `root` node is returned and registered with shell.dispose();
   * open() mounts a singleton modal overlay (mask + card + three strips),
   * close() is idempotent, and lume.app.onPause clears an active picker. */
  function DatePicker(props?: DatePickerProps): {
    open(): lume.ui.Node;
    close(): void;
    value(): DateValue;
    dispose(): void;
    root: lume.ui.Node;
  };
  /** One page of a Tabs container. `content` is invoked at most once per
   * index (on first mount) and must return a node id; keep labels printable
   * ASCII (r64: non-ASCII glyphs render as tofu in the firmware font). */
  interface TabDescriptor {
    label: string | (() => string);
    content: (() => lume.ui.Node) | lume.ui.Node;
  }
  /** Inline Tabs props (r340). 2..5 pages are the intended range; empty and
   * single-page arrays are tolerated and never throw. */
  interface TabsProps {
    parent?: lume.ui.Node;
    /** Page descriptors in bar order. Fewer than two pages hides the
     * indicator; no page means no headers and no content node is created. */
    tabs: TabDescriptor[];
    /** Initial selected index (number or signal getter). Floored and clamped
     * to [0, tabs.length - 1]; defaults to 0. */
    index?: number | (() => number);
    /** Called with the new index only when it actually changes. A throwing
     * callback is logged and swallowed so the render path continues. */
    onChange?: (index: number) => void;
    /** Tab bar + content height in px; defaults to about 70% of the safe
     * screen height (minimum 160). */
    height?: number;
    x?: number; y?: number; width?: number;
    style?: lume.ui.Style;
  }
  /** Imperative handle returned by Tabs(). */
  interface TabsInstance {
    /** View node to insert into the parent (or pass `parent` in props). */
    root: lume.ui.Node;
    /** Programmatic switch: clamps to [0, n-1], is a no-op for the current
     * index and returns 0. Returns 0 after dispose as well. */
    setIndex(index: number): 0;
    /** Currently selected index. */
    getIndex(): number;
    /** Idempotent: unbinds gestures then removes the root once, taking every
     * cached content node with it. Repeated calls do nothing. */
    dispose(): void;
  }
  /** Inline segmented page container (r340). A View/Text header row with a
   * sliding accent indicator sits above one content host. Switching happens
   * on a header tap or on a horizontal pan of the content area: a pan commits
   * once per gesture when |dx| >= 40px and |dx| >= |dy|. The indicator uses
   * lume.anim.to on ATTR_X with a 180ms ease-out (instant setAttr when anim
   * is unavailable); its width is derived from equal page division, never
   * from text measurement. Content mounts lazily on first access and is
   * cached: switching away parks the node in a hidden sibling rather than
   * calling removeChild (which would delete it and kill its bindings), and
   * switching back re-parents the SAME node so its state survives. On round
   * screens the container reuses shell.safeInsets('round') plus an 8px
   * margin, keeping the bar clear of the status area. Pure JS shell
   * component: no Canvas, no bridge ATTR/OP and no prelude change. Board
   * touch feel and CO5300 contrast remain deferred to hardware bring-up. */
  function Tabs(props?: TabsProps): TabsInstance;
  /** One collapsible section descriptor for shell.Accordion (r345). Keep
   * titles printable ASCII (r64: non-ASCII glyphs render as tofu in firmware). */
  interface AccordionItem {
    /** Plain ASCII section heading shown in the 48px header row. */
    title: string;
    /** Lazy content factory invoked once on first expand and cached across
     * subsequent collapse/expand cycles (a pre-built node id is also accepted). */
    content: (() => lume.ui.Node) | lume.ui.Node;
    /** Initial expanded state (default false). When allowMultiple is false,
     * only the first item with open:true starts expanded. */
    open?: boolean;
    /** When true, renders the heading/chevron dimmed and ignores presses. */
    disabled?: boolean;
  }
  /** Collapsible section container props (r345). */
  interface AccordionProps {
    parent?: lume.ui.Node;
    /** Section descriptors (required; non-array throws TypeError; empty array
     * renders an empty container without throwing). */
    items: AccordionItem[];
    /** true allows multiple sections open at once; false (default) enforces
     * mutually exclusive expansion. */
    allowMultiple?: boolean;
    /** Called with the sorted ascending array of open section indices on every
     * real state change (never fired during initial mount). */
    onChange?: (openIndices: number[]) => void;
    /** Container width in px (default safe screen width); height in px (omitted
     * uses auto height; numeric height enables vertical scrolling). */
    width?: number; height?: number;
    x?: number; y?: number;
    /** Theme colour token name or #RRGGBB hex string for heading text
     * (default 'text'), expanded body fill (default 'surfaceAlt'), and
     * chevron indicator (default 'accent'). */
    titleColor?: string; bodyColor?: string; chevronColor?: string;
    /** Expand/collapse height ease duration in ms (integer 0..2000, default
     * 180; 0 switches instantaneously with no interval timer). */
    animateMs?: number;
    style?: lume.ui.Style;
  }
  /** Collapsible vertical section container (r345). Pure View/Text + signal +
   * single shared 16ms ease-out cubic interval -- no Canvas, no bridge ATTR/OP
   * and no firmware change. Each section reuses Card's surface/12px radius
   * visual baseline with a 48px pressable header row and a two-state ASCII
   * chevron ('>' collapsed / '\/' expanded). Content is lazily built on first
   * expand and cached; collapsing hides the body without removeChild so child
   * bindings survive re-opening. Multiple instances may coexist (no global
   * singleton). Returns the root node for shell.dispose(node), which stops the
   * animation timer, disposes built child shell nodes and removes the subtree.
   * On-device touch feel and CO5300 contrast remain deferred to bring-up. */
  function Accordion(props?: AccordionProps): lume.ui.Node;
  /** Compact dot or count badge props (r349). All props are optional and
   * fall back to safe defaults without throwing. */
  interface BadgeProps {
    parent?: lume.ui.Node;
    /** Numeric or string label (or reactive getter). undefined or null renders
     * a dot with no Text child; 0 renders '0' (not hidden). */
    value?: number | string | null | (() => number | string | null | undefined);
    /** Numeric cap before displaying `${max}+` (default 99). */
    max?: number;
    /** Semantic tone resolved live from lume.theme.get().colors (default
     * 'accent'): accent->accent, danger->danger, success->success,
     * neutral->textDim, info->text. Accepts a reactive getter. */
    tone?: 'accent' | 'danger' | 'success' | 'neutral' | 'info' | (() => 'accent' | 'danger' | 'success' | 'neutral' | 'info');
    /** Diameter / height in px (default 20 for value badges, 8 for dot). */
    size?: number;
    /** When true, ignores value/max and renders a solid circular dot. */
    dot?: boolean;
    /** When false, node is still created and returned with visible=0 (default true). */
    visible?: boolean;
    /** Absolute overlay coordinates {x, y} in nonnegative px relative to the
     * parent container (sets position:'absolute', x and y). */
    anchor?: { x: number; y: number };
    style?: lume.ui.Style;
  }
  /** Compact circular dot or numeric count indicator (r349). Pure View + Text
   * with zero Canvas budget, no module-level singleton and no firmware change.
   * Colors resolve reactively from lume.theme.get().colors so theme.set
   * repaints live badges. Returns the badge View node id. */
  function Badge(props?: BadgeProps): lume.ui.Node;
  /** Inline status pill / tag props (r349). */
  interface PillProps {
    parent?: lume.ui.Node;
    /** Required non-empty ASCII label (or reactive getter). Missing, non-string
     * or empty string throws TypeError. */
    text: string | (() => string);
    /** Semantic tone resolved live from lume.theme.get().colors (default
     * 'neutral'): accent->accent, danger->danger, success->success,
     * neutral->textDim, info->text. Accepts a reactive getter. */
    tone?: 'accent' | 'danger' | 'success' | 'neutral' | 'info' | (() => 'accent' | 'danger' | 'success' | 'neutral' | 'info');
    /** Leading indicator: 'dot' renders a small tone-coloured dot left of the
     * label; undefined (default) renders text only. */
    icon?: 'dot';
    /** Visual fill style (default 'soft'). 'soft' computes a live 22% RGB blend
     * of the resolved tone over theme surfaceAlt/surface (avoiding ATTR_OPACITY
     * so text stays opaque) with tone-coloured text; 'solid' fills with the
     * tone colour and inverse theme bg text. */
    fill?: 'soft' | 'solid';
    /** Size tier (default 'md'): 'sm' = 20px height / 14px font / 8px padX,
     * 'md' = 24px height / 14px font / 10px padX, 'lg' = 32px height / 20px
     * font / 12px padX. Font sizes match the bridge's bundled 14/20/32 faces. */
    size?: 'sm' | 'md' | 'lg';
    /** ASCII character truncation limit (default 16). Strings longer than
     * maxChars are sliced to maxChars and suffixed with ASCII '..'. */
    maxChars?: number;
    style?: lume.ui.Style;
  }
  /** Inline rounded status pill / tag (r349). Pure View + Text with zero
   * Canvas budget, no module-level singleton and no firmware change. Soft
   * backgrounds are live 22% RGB blends over theme surfaceAlt/surface and
   * repaint on theme.set. Returns the pill View node id. */
  function Pill(props: PillProps): lume.ui.Node;
  /** Placeholder block shape variant for shell.Skeleton (r351). */
  type SkeletonVariant = 'text' | 'rect' | 'circle';
  /** Single placeholder block specification used by Skeleton preset 'custom' (r351). */
  interface SkeletonLineSpec {
    /** Block shape variant (default 'text'). */
    variant?: SkeletonVariant;
    /** Block width in nonnegative px (or '0%'..'100%' string; default text='100%',
     * rect='100%', circle=48). */
    width?: number;
    /** Block height in nonnegative px (default text=14, rect=96, circle=width). */
    height?: number;
    /** Block corner radius in nonnegative px (default text=4, rect=12,
     * circle=floor(width/2)). */
    radius?: number;
  }
  /** Skeleton loading placeholder props (r351). All props are optional and
   * malformed inputs degrade to safe defaults without throwing. */
  interface SkeletonProps {
    /** Optional parent node id to mount the skeleton root View into. */
    parent?: lume.ui.Node;
    /** Preset layout. 'lines' (default): 3 text lines with the last at 60% width.
     * 'card': a 96px rect plus 3 text lines. 'avatar': a 48px circle beside 3 lines.
     * 'custom': render exactly `items`, in order. */
    preset?: 'lines' | 'card' | 'avatar' | 'custom';
    /** Custom item list (only honored when preset === 'custom'; ignored otherwise).
     * An empty array renders zero children inside a valid empty View; non-array
     * degrades to the default 'lines' layout and null items degrade to text lines. */
    items?: SkeletonLineSpec[];
    /** Shimmer sweep period in ms. 0 (or non-finite/negative) = static with zero
     * interval timers. Default 1200. */
    shimmerMs?: number;
    /** Number of shimmer passes before auto-stop; 0 = infinite. Default 0. */
    shimmerCount?: number;
    /** Gap between stacked items in px. Default 8. */
    gap?: number;
    /** Base placeholder color (#RRGGBB hex or theme token name); defaults to a
     * live 8% RGB blend of theme `textDim` over `surface` that repaints on
     * lume.theme.set(). */
    color?: string;
    /** Optional style overrides merged onto the root View container. */
    style?: lume.ui.Style;
  }
  /** Loading placeholder container (r351). Pure View blocks with zero Canvas
   * budget and zero firmware/bridge changes; uses at most one shared interval
   * timer per instance (0 timers when shimmerMs === 0). Returns a View root
   * node id for shell.dispose(root) cleanup and joins the shared app PAUS
   * teardown. Void all props; pure layout, no interaction. */
  function Skeleton(props?: SkeletonProps): lume.ui.Node;
  /** Main-axis direction supported by shell.Stack (r354). */
  type StackDirection = 'row' | 'column';
  /** Main-axis distribution values supported by shell.Stack (r354). */
  type StackJustify = 'start' | 'end' | 'center' | 'space-between' | 'space-around' | 'space-evenly';
  /** Cross-axis alignment values supported by shell.Stack (r354). */
  type StackAlign = 'start' | 'end' | 'center' | 'stretch';
  /** Props for shell.Stack (r354). */
  interface StackProps {
    /** Main axis. Default 'column'. A dynamic getter (function) is honored and
     * re-applied via an owned effect when the underlying signal changes. */
    direction?: StackDirection | (() => StackDirection);
    /** Gap between children in px. Default: lume.theme.get().spacing ?? 12 (live
     * token repainted on lume.theme.set()). Must be a nonnegative integer;
     * RangeError otherwise. */
    gap?: number;
    /** Main-axis distribution, passthrough to prelude justifyContent. Default 'start'. */
    justify?: StackJustify;
    /** Cross-axis alignment, passthrough to prelude alignItems. Default 'stretch'. */
    align?: StackAlign;
    /** Padding in px (shorthand for all four sides) or per-side object with
     * missing sides filled as 0. Default 0. Negative/non-integer throws
     * RangeError; non-number non-object throws TypeError. */
    padding?: number | { top?: number; right?: number; bottom?: number; left?: number };
    /** Child wrapping (row axis only; 'wrap' on a column throws RangeError). Default 'nowrap'. */
    wrap?: 'nowrap' | 'wrap';
    /** Flex-grow of the container itself inside its parent, integer 0..255. Default undefined. */
    grow?: number;
    /** Extra style; applied AFTER every Stack-derived key, so it always wins. */
    style?: lume.ui.Style;
    /** Optional parent node id. */
    parent?: lume.ui.Node;
  }
  /** Responsive flex layout container (r354). Pure View node with zero Canvas
   * budget and zero firmware/prelude changes. Returns a View node id for
   * shell.dispose(root) cleanup. Children are passed as the second argument
   * (single node id, nested arrays, or conditional null/false items). */
  function Stack(props?: StackProps, children?: lume.ui.Node | false | null | undefined | any[]): lume.ui.Node;
  /** Axis orientation supported by shell.Divider (r355). */
  type DividerOrientation = 'horizontal' | 'vertical';
  /** Visual rule variant supported by shell.Divider (r355). */
  type DividerVariant = 'solid' | 'dashed' | 'inset';
  /** Props for shell.Divider (r355). */
  interface DividerProps {
    /** Orientation. 'horizontal' (default) spans full width at `thickness` px tall;
     * 'vertical' spans full height at `thickness` px wide. */
    orientation?: DividerOrientation;
    /** Visual variant. 'solid' (default) = single line in the theme divider color.
     * 'dashed' = a run of short View dash blocks (no Canvas) across the length.
     * 'inset' = solid line inset by `inset` px on both ends (start/end). */
    variant?: DividerVariant;
    /** Length in px; defaults to filling the parent (undefined = stretch).
     * Must be a nonnegative integer if provided (RangeError otherwise). */
    length?: number;
    /** Thickness in px of the solid/dashed line. Default 1, RangeError if not integer 1..8. */
    thickness?: number;
    /** Inset in px from both ends; only honored when variant === 'inset'. Default 12,
     * nonnegative integer (RangeError otherwise). */
    inset?: number;
    /** Line color; defaults to a live theme `textDim` color (repainted on theme change).
     * Accepts '#RRGGBB' or a theme token string (TypeError if non-string). */
    color?: string;
    /** Gap/space around the divider in px; supplied as View padding to create breathing
     * room. Nonnegative integer, default 0 (RangeError otherwise). */
    margin?: number;
    /** Custom dash segment length for variant 'dashed' (px). Default 4, integer 1..32. */
    dash?: number;
    /** Custom dash gap for variant 'dashed' (px). Default 4, integer 1..32. */
    gap?: number;
    /** Extra style overrides merged onto the root View. */
    style?: lume.ui.Style;
    /** Optional parent node id. */
    parent?: lume.ui.Node;
  }
  /** Decorative separator line (r355). Pure View root with zero Canvas budget,
   * zero firmware/prelude changes and zero onPause subscriptions. Returns a View
   * node id for shell.dispose(root) cleanup. Pure layout / decoration, no interaction. */
  function Divider(props?: DividerProps): lume.ui.Node;
  /** Semantic tone supported by shell.Banner (r356). */
  type BannerTone = 'info' | 'success' | 'warning' | 'danger';
  /** Trailing inline action button specification for shell.Banner (r356). */
  interface BannerActionSpec {
    /** Non-empty button label text; empty or non-string throws TypeError. */
    label: string;
    /** Press handler invoked once per tap while the banner is active; non-function throws TypeError. */
    onPress: () => void;
  }
  /** Props for shell.Banner (r356). */
  interface BannerProps {
    /** Tone selects the left accent stripe + tinted background from theme colors:
     * 'info' -> surfaceAlt bg / accent fg (fallbacks #1C3449 / #40D8B0);
     * 'success' -> 16% success-over-surface mix / success fg (fallbacks #132435 / #40D8B0);
     * 'warning' -> 22% accent-over-surface mix / accent fg (theme has no dedicated warning key);
     * 'danger' -> 16% danger-over-surface mix / danger fg (fallbacks #132435 / #FF6B79).
     * Default 'info'. Illegal value throws TypeError. */
    tone?: BannerTone;
    /** Short single-line title rendered at 14px (dots truncation; bridge has no fontWeight attr). Optional. */
    title?: string;
    /** Body text rendered at 14px with wrap longMode. Optional; if both title and message
     * are absent or empty, Banner throws TypeError. */
    message?: string;
    /** Optional inline trailing button (>=48x48); callout label and border color follow tone. */
    action?: BannerActionSpec;
    /** Renders a right-side 48x48 dismiss button with a pure View-stroke X glyph (no Unicode).
     * Default true; false omits the dismiss button and handler entirely. */
    dismissible?: boolean;
    /** Called once after user dismisses. Root hides itself (height 0, opacity 0,
     * ATTR_VISIBLE 0 / display 'none') before invoking this callback. */
    onDismiss?: () => void;
    /** Extra root style overrides merged with highest priority (same convention as Card/Stack). */
    style?: lume.ui.Style;
    /** Optional parent node id. */
    parent?: lume.ui.Node;
  }
  /** Inline notification banner (r356). Pure View/Text root with zero Canvas budget,
   * zero timers, zero firmware/prelude changes and zero onPause subscriptions.
   * Uses a single root-owned theme effect for live repaint on lume.theme.set().
   * Returns a View node id for shell.dispose(root) cleanup. */
  function Banner(props?: BannerProps): lume.ui.Node;
  /** Size preset or explicit pixel edge supported by shell.Avatar (r359).
   * 'sm' = 32px, 'md' = 48px (default), 'lg' = 72px; finite positive numbers clamp to 24..96px. */
  type AvatarSize = 'sm' | 'md' | 'lg' | number;
  /** Presence dot status supported by shell.Avatar (r359). */
  type AvatarStatus = 'online' | 'offline' | 'busy' | 'away';
  /** Props for shell.Avatar (r359). All fields are optional and malformed inputs degrade safely. */
  interface AvatarProps {
    /** Image source path (TF card / asset). Takes precedence over `initials` and `label`;
     * reads binary via lume.storage.Sd/Fs when available and falls back to initials on failure. */
    src?: string;
    /** Fallback initials drawn as uppercase text when `src` is absent (e.g. "AB"). Truncated to 2 chars. */
    initials?: string;
    /** Full name; when `initials` is absent, derives initials from words (first letter, max 2). */
    label?: string;
    /** Size preset or explicit px. Default 'md' (48). Positive numbers clamp to 24..96; non-positive or non-finite degrade to 48. */
    size?: AvatarSize;
    /** Optional presence dot drawn bottom-right (online=success, busy=danger, away=accent, offline=textDim). Omitted = no dot node. */
    status?: AvatarStatus;
    /** Circle (default, borderRadius = floor(size/2)) or rounded rectangle (borderRadius = round(size * 0.28)). */
    shape?: 'circle' | 'rounded';
    /** Explicit #RRGGBB background override; defaults to a deterministic theme-tinted color derived from initials/label. */
    color?: string;
    /** Extra root style overrides merged with highest priority. */
    style?: lume.ui.Style;
    /** Optional parent node id. */
    parent?: lume.ui.Node;
  }
  /** Avatar component (r359): image, initials placeholder, and optional presence dot.
   * Pure View/Text (+ optional Image) with zero Canvas, zero timers, zero firmware/prelude changes,
   * single root-owned theme effect, shell.dispose(root) cleanup, and shared onPause teardown. */
  function Avatar(props?: AvatarProps): lume.ui.Node;
  /** Badge tint tone supported by shell.EmptyState (r360).
   * 'neutral' uses surfaceAlt; 'info' uses accent; 'warning' uses warning (falls back to accent);
   * 'error' uses danger. */
  type EmptyStateTone = 'neutral' | 'info' | 'warning' | 'error';
  /** Action button descriptor for shell.EmptyState (r360). */
  interface EmptyStateAction {
    /** Required button text (ASCII or CJK). Items missing a non-empty label are ignored. */
    label: string;
    /** Required tap handler invoked when the action button is pressed. */
    onPress: () => void;
    /** Button visual emphasis. Defaults to 'primary' for the first rendered action and 'secondary' for the second. */
    variant?: 'primary' | 'secondary';
  }
  /** Props for shell.EmptyState (r360). All fields are optional and malformed inputs degrade safely. */
  interface EmptyStateProps {
    /** Big line, e.g. "No messages". Default "Nothing here". */
    title?: string;
    /** Optional body copy below the title. Omit to hide the line entirely. */
    description?: string;
    /** Single glyph shown in a large rounded badge above the title.
     * Pass plain text (letters/ASCII). Omit to hide the glyph badge. */
    glyph?: string;
    /** Badge tint. 'neutral' uses surfaceAlt; others use accent/warning/danger tokens. Default 'neutral'. */
    tone?: EmptyStateTone;
    /** 0..2 actions rendered as full-width buttons at the bottom. Extra items are ignored. */
    actions?: EmptyStateAction[];
    /** Badge diameter in px. Default 96. Non-finite or <= 0 values fall back to 96. */
    badgeSize?: number;
    /** Padding inside the root container in px. Default 32. Non-finite or <= 0 values fall back to 32. */
    padding?: number;
    /** Extra root style overrides merged with highest priority. */
    style?: lume.ui.Style;
    /** Optional parent node id. */
    parent?: lume.ui.Node;
  }
  /** EmptyState component (r360): full-height, vertically centered View for empty/zero-data screens.
   * Pure View/Text/Button layout with zero Canvas, zero timers, zero effects, zero extra onPause
   * subscriptions, and idempotent shell.dispose(root) cleanup. */
  function EmptyState(props?: EmptyStateProps): lume.ui.Node;
  /** Horizontal cell text alignment supported by shell.Table (r361). */
  type TableAlign = 'left' | 'center' | 'right';
  /** Column specification for shell.Table (r361). */
  interface TableColumn {
    /** Header label. Omit or '' for a headerless column. */
    label?: string;
    /** Fixed width in logical px. 0/omitted = auto: share the remaining row width
     * equally among auto columns (integer px, truncated; last auto column absorbs remainder). */
    width?: number;
    /** Horizontal text alignment for cells in this column. Default 'left'. */
    align?: TableAlign;
  }
  /** Data row descriptor for shell.Table (r361). */
  interface TableRow {
    /** Cell strings. Shorter rows are padded with '', longer rows are truncated. */
    cells: string[];
    /** Optional row tint; defaults to no tint (transparent). */
    tone?: 'surface' | 'accent' | 'danger' | 'success';
  }
  /** Props for shell.Table (r361). */
  interface TableProps {
    /** Column specs; at least 1 required, max 6 (throws RangeError beyond). */
    columns: TableColumn[];
    /** Rows; missing/empty renders header (if any) plus a single dim 'No data' line. */
    rows?: TableRow[];
    /** Total content width in px. Default: parent/screen width when measurable, else 448. */
    width?: number;
    /** Row height in px. Default 44. */
    rowHeight?: number;
    /** Header font size in px. Default 13. */
    headerFontSize?: number;
    /** Body font size in px. Default 15. */
    bodyFontSize?: number;
    /** Zebra striping on odd body rows using surfaceAlt. Default false. */
    striped?: boolean;
    /** Show a 1px textDim divider line between rows (counted in total height). Default true. */
    dividers?: boolean;
    /** Vertical scroll when all rows exceed maxHeight px. 0 = no scroll wrapper. Default 0. */
    maxHeight?: number;
    /** Extra root style overrides merged with highest priority. */
    style?: lume.ui.Style;
    /** Optional parent node id. */
    parent?: lume.ui.Node;
  }
  /** Static data table component (r361). Returns a View root. Pure layout, no interaction,
   * no timers, no effects, zero Canvas, and idempotent shell.dispose(root) cleanup. */
  function Table(props?: TableProps): lume.ui.Node;
  /** Semantic dot colour for shell.Calendar marks (r366). */
  type CalendarTone = 'accent' | 'danger' | 'success';
  /** Per-day dot marker for shell.Calendar (r366). */
  interface CalendarMark {
    /** Day-of-month (1..31). Out-of-range or non-integer is ignored. */
    day: number;
    /** Dot colour under the number. Default 'accent'. */
    tone?: CalendarTone;
  }
  /** Props for shell.Calendar (r366). All fields are optional. */
  interface CalendarProps {
    /** Year, e.g. 2026. Required unless `month`/`year` both omitted -> use "today"
     *  (host clock via `new Date()`, but the component NEVER reads the clock if
     *   both are supplied). Integer 1900..2999 else RangeError. */
    year?: number;
    /** Month, 1..12. Integer else RangeError. */
    month?: number;
    /** First day-of-week index for the header row: 0 = Sunday (default), 1 = Monday.
     *  Any other value -> RangeError. */
    weekStart?: 0 | 1;
    /** Selected day-of-month (1..31). 0/omitted = nothing selected. Drawn as a filled
     *  accent circle behind the number. */
    selected?: number;
    /** Today's day-of-month, drawn with an outline ring. 0/omitted = no ring.
     *  (Explicit prop; the component does not auto-detect today.) */
    today?: number;
    /** Per-day markers (dots). Max 32 entries else RangeError; duplicates ignored. */
    marks?: CalendarMark[];
    /** Show previous/next month days in the leading/trailing blanks, dimmed. Default false. */
    showAdjacent?: boolean;
    /** Total content width in px. Default: style.width > declared[parent].width >
     *  __lumeScreen.w > 448. */
    width?: number;
    /** Fixed cell height in px (default 40). Width is width/7 floored. */
    cellHeight?: number;
    /** Day-number font size. Default 15. */
    fontSize?: number;
    /** Weekday header font size. Default 11. */
    headerFontSize?: number;
    /** Show the 3-letter weekday header row (SUN..SAT / MON..SUN). Default true. */
    weekHeader?: boolean;
    /** Show 1px `textDim` grid lines between cells. Default false. */
    grid?: boolean;
    /** Show the header row with "MONTH YEAR" label above the weekday row. Default true. */
    title?: boolean;
    /** Extra root style overrides merged with highest priority. */
    style?: lume.ui.Style;
    /** Optional parent node id. */
    parent?: lume.ui.Node;
  }
  /** Static month-grid calendar (r366). Returns a View root: a fixed 6-row x 7-column
   *  grid of View cells with Text day numbers, pure layout (no Canvas, no timers,
   *  no effects, no extra onPause subscription). Bound with idempotent shell.dispose(root). */
  function Calendar(props?: CalendarProps): lume.ui.Node;
  /** Value text colour tone for shell.Stat (r367). Default 'neutral'. */
  type StatTone = 'neutral' | 'accent' | 'success' | 'danger';
  /** One KPI cell rendered by shell.Stat (r367). */
  interface StatItem {
    /** Metric label drawn above the value (small, dim). */
    label: string;
    /** Primary value string (e.g. '72 bpm', '4.2 GB', '98%'). */
    value: string;
    /** Optional short unit/sub-caption drawn under the value (dim). */
    caption?: string;
    /** Value text color tone. Default 'neutral' (normal text color). */
    tone?: StatTone;
  }
  /** Props for shell.Stat (r367). All fields are optional. */
  interface StatProps {
    /** Metric cells; at least 1 required, max 8 (throw RangeError beyond). */
    items: StatItem[];
    /** Columns per row. Default 2. Clamped to [1, 4]. */
    columns?: number;
    /** Overall content width in px. Default: parent/screen width when measurable, else 448. */
    width?: number;
    /** Value font size in px. Default 26. */
    valueFontSize?: number;
    /** Label font size in px. Default 12. */
    labelFontSize?: number;
    /** Draw a 1px dim border around each cell. Default true. */
    bordered?: boolean;
    /** Cell corner radius in px. Default 12. */
    radius?: number;
    /** Gap between cells in px. Default 10. */
    gap?: number;
    /** Extra root style overrides merged with highest priority. */
    style?: lume.ui.Style;
    /** Optional parent node id. */
    parent?: lume.ui.Node;
  }
  /** KPI metric grid (r367). Returns a View root. Pure layout, no interaction,
   * no timers, no effects, no Canvas and no extra onPause subscription.
   * Idempotent shell.dispose(root) cleanup. No scroll container. */
  function Stat(props?: StatProps): lume.ui.Node;
  /** Props for shell.Pagination (r368). All fields are optional. */
  interface PaginationProps {
    /** Total number of pages. Must be an integer >= 1 (RangeError otherwise). Default read from props; omitted -> 1. */
    pageCount?: number;
    /** Current page, 0-based. Clamped into [0, pageCount-1]. Default 0. */
    page?: number;
    /** Called with the target 0-based page index when a page button / prev / next is pressed. Optional; no-op when omitted. */
    onPageChange?: (page: number) => void;
    /** Max page buttons to render (before ellipsis folding). Default 5, clamp 3..9. */
    maxButtons?: number;
    /** Total width in px. Default: parent/screen width when measurable, else 448. */
    width?: number;
    /** Button height in px. Default 36. */
    height?: number;
    /** Font size for page labels. Default 15. */
    fontSize?: number;
    /** Accent colour for the active page pill. Default theme accent. */
    accent?: string;
    /** Show first/last page always with ellipsis folding. Default true. */
    showEdges?: boolean;
    /** Show the '<' and '>' arrow buttons. Default true. */
    arrows?: boolean;
    /** Optional explicit list of page numbers to render (overrides default windowing). Non-integers/out-of-range are dropped. */
    pages?: number[];
    /** Extra root style overrides merged with highest priority. */
    style?: lume.ui.Style;
    /** Optional parent node id. */
    parent?: lume.ui.Node;
  }
  /** Static pagination bar (r368). Returns a View root. Buttons are pure View+Text;
   * press handlers attach via View({onPress}), with zero timers, zero effects,
   * zero Canvas and zero extra pause subscriptions. Idempotent shell.dispose(root) cleanup. */
  function Pagination(props?: PaginationProps): lume.ui.Node;
  /** Semantic tone accepted by shell.Gauge segments and colour resolution (r369). */
  type GaugeTone = 'neutral' | 'accent' | 'success' | 'danger';
  /** One track segment for shell.Gauge (r369), drawn end-to-end beneath the value arc. */
  interface GaugeSegment {
    /** Segment share of the track 0..1; all segments should sum <= 1. Extra shares clamp. */
    share: number;
    /** Semantic theme tone key used when `color` is omitted. */
    tone?: GaugeTone;
    /** Segment colour: '#RRGGBB' or theme key. Takes precedence over `tone`. */
    color?: string;
  }
  /** Props for shell.Gauge (r369). */
  interface GaugeProps {
    /** Current value. Clamped into [min,max]. Non-finite -> treated as min. */
    value: number;
    /** Lower scale bound. Default 0. Must be finite and < max (RangeError otherwise). */
    min?: number;
    /** Upper scale bound. Default 100. Must be finite and > min (RangeError otherwise). */
    max?: number;
    /** Arc sweep in degrees, default 180 (flat side down). Range 30..270 (RangeError otherwise). */
    sweep?: number;
    /** Gauge diameter (outer) in px. Default: style.width > declared[parent].width > screen.w > 448. */
    size?: number;
    /** Track stroke thickness in px. Default 18. Must be > 0 and <= size/2 (RangeError otherwise). */
    thickness?: number;
    /** Track (unfilled) colour: '#RRGGBB' or theme key; default surfaceAlt. */
    trackColor?: string;
    /** Filled value arc colour: '#RRGGBB' or theme key; default accent. */
    color?: string;
    /** Optional multi-segment track drawn end-to-end beneath the value arc. Cumulative share clamps at 1. */
    segments?: GaugeSegment[];
    /** Major tick count around the arc (0 = none, max 24; RangeError outside 0..24). Draws ticks+1 radial marks. */
    ticks?: number;
    /** Optional centre label string rendered as a firmware-font Text node (empty -> no label). */
    label?: string;
    /** Optional secondary caption string rendered below label in 13px textDim (empty -> no caption). */
    caption?: string;
    /** Optional parent node id for mounting and width resolution. */
    parent?: lume.ui.Node;
    /** Optional root style overrides (style.fontSize overrides the centre label size). */
    style?: lume.ui.Style;
  }
  /** Radial semicircle meter (r369). Returns a View root containing one Canvas
   * (track, optional segments, value arc, optional radial ticks) and optional
   * firmware-font Text nodes for label/caption. Static snapshot: 1 Canvas-owned
   * draw effect, 0 timers, 0 user effects, 0 extra pause subscriptions.
   * Idempotent shell.dispose(root) cleanup. */
  function Gauge(props?: GaugeProps): lume.ui.Node;
  /** Semantic fill colour tone accepted by shell.Rating (r370). */
  type RatingTone = 'accent' | 'success' | 'danger';
  /** Props for shell.Rating (r370). */
  interface RatingProps {
    /** Current value, 0..max, fractional allowed (e.g. 3.5). Clamped to [0,max]; non-finite treated as 0. Default 0. */
    value?: number;
    /** Number of stars, integer 1..10, default 5. Out of range or non-integer throws RangeError. */
    max?: number;
    /** Star glyph slot size in px, 12..48, default 24. Out of range or non-finite throws RangeError. */
    size?: number;
    /** Gap between star slots in px, default Math.max(2, Math.round(size * 0.25)). */
    gap?: number;
    /** Colour tone of filled stars. Invalid values fall back to 'accent'. Default 'accent'. */
    tone?: RatingTone;
    /** When true, tapping the k-th star calls onRate(k). Default false (read-only). */
    interactive?: boolean;
    /** Called with the tapped star index (1..max). Ignored when interactive is false or non-function. */
    onRate?: (index: number) => void;
    /** Explicit width in px; default: size * max + gap * (max - 1) (natural width). */
    width?: number;
    /** Optional parent node id for mounting. */
    parent?: lume.ui.Node;
    /** Optional root style overrides (background/borderColor/borderRadius etc.). */
    style?: lume.ui.Style;
  }
  /** Star rating display and interactive picker (r370). Returns a View root of
   * fixed size x size star slots rendering ASCII '*' glyphs via firmware Text
   * nodes. Static snapshot: zero Canvas, zero timers, zero effects, zero extra
   * pause subscriptions. Idempotent shell.dispose(root) cleanup. */
  function Rating(props?: RatingProps): lume.ui.Node;
  /** Title text alignment supported by shell.Toolbar (r371). */
  type ToolbarAlign = 'left' | 'center';
  /** Single leading or trailing action slot for shell.Toolbar (r371). */
  interface ToolbarAction {
    /** Visible label rendered as Text inside the action slot. Required, non-empty. */
    label: string;
    /** Emitted through onAction(id) when tapped. Defaults to `label`. */
    id?: string;
    /** When true the slot renders dimmed and never fires. Default false. */
    disabled?: boolean;
    /** Optional tint tone for the label; defaults to `text`. */
    tone?: 'text' | 'accent' | 'danger' | 'success';
  }
  /** Props for shell.Toolbar (r371). */
  interface ToolbarProps {
    /** Title text. Missing/empty renders a headerless bar. */
    title?: string;
    /** Optional second line under the title, rendered with textDim + captionFontSize. */
    subtitle?: string;
    /** Title alignment; default 'left'. Ignored for the subtitle (always left). */
    align?: ToolbarAlign;
    /** Leading action (e.g. back). At most one; extras beyond the first are ignored. */
    leading?: ToolbarAction;
    /** Trailing actions, max 3 (RangeError beyond). Rendered right-to-left in array order. */
    actions?: ToolbarAction[];
    /** Optional summary line pinned under the title row (e.g. "3 selected" or a scroll-linked breadcrumb). Rendered only when non-empty. */
    status?: string;
    /** Total bar width in px. Default: style.width > declared[parent].width > __lumeScreen.w > 448. */
    width?: number;
    /** Bar height in px. Default 56 (+ subtitle line when subtitle set, + status line when status set). */
    height?: number;
    /** Slot width in px for leading and trailing actions. Default 40. */
    leadingSize?: number;
    /** Title font size. Default 18. */
    titleFontSize?: number;
    /** Subtitle and status font size. Default 12. */
    captionFontSize?: number;
    /** Bottom 1px divider line in textDim. Default true. */
    divider?: boolean;
    /** Fired with the action id on press (leading or trailing). */
    onAction?: (id: string) => void;
    /** Optional parent node id for mounting and default width resolution. */
    parent?: lume.ui.Node;
    /** Optional root style overrides (background/borderColor/borderRadius/width/x/y etc.). */
    style?: lume.ui.Style;
  }
  /** Top header toolbar component with title, optional subtitle, leading/trailing actions and optional bottom status summary (r371). Returns a View root. Static layout; no timers, no effects, no Canvas. Idempotent shell.dispose(root) cleanup. */
  function Toolbar(props?: ToolbarProps): lume.ui.Node;
  /** Single node in a hierarchical shell.Tree (r372). */
  interface TreeItem {
    /** Stable key. Optional; when omitted a path-derived key ('0.1.2') is used. */
    key?: string;
    /** Row label (single line, ellipsised). */
    label: string;
    /** Optional secondary text shown dimmed after the label. */
    detail?: string;
    /** Children; a non-empty array makes the node expandable. */
    children?: TreeItem[];
    /** Optional per-row tone for the label text. Default inherits 'text'. */
    tone?: 'text' | 'textDim' | 'accent' | 'danger' | 'success';
  }
  /** Props for shell.Tree (r372). */
  interface TreeProps {
    /** Root items; required, at least 1. Missing/empty -> legal empty View (no throw). */
    items: TreeItem[];
    /** Keys (or path keys) that are expanded. Uncontrolled when omitted: all collapsed. */
    expanded?: string[];
    /** Called with (key, nextExpanded: boolean) when a chevron row is pressed. The component is controlled: it does NOT mutate `expanded` itself. */
    onToggle?: (key: string, expanded: boolean) => void;
    /** Left indent per depth level in px. Default 16. */
    indent?: number;
    /** Row height in px. Default 40. */
    rowHeight?: number;
    /** Body font size. Default 15. */
    fontSize?: number;
    /** Chevron glyph for collapsed nodes. Default '+'. */
    chevronCollapsed?: string;
    /** Chevron glyph for expanded nodes. Default '-'. */
    chevronExpanded?: string;
    /** Total content width in px. Default: style.width > declared[parent].width > __lumeScreen.w > 448. */
    width?: number;
    /** Max rendered data rows before the rest are dropped with a trailing '...' row (appended outside maxRows). 0 = no cap. Default 0. */
    maxRows?: number;
    /** Optional parent node id for mounting and default width resolution. */
    parent?: lume.ui.Node;
    /** Optional root style overrides (background/borderColor/borderRadius/width/x/y etc.). */
    style?: lume.ui.Style;
  }
  /** Hierarchical expandable tree component (r372). Returns a View root. Pure layout; only press handlers, no timers, no effects, no Canvas. Idempotent shell.dispose(root) cleanup. */
  function Tree(props?: TreeProps): lume.ui.Node;
  /** Single segment in a horizontal shell.Breadcrumb path trail (r373). */
  interface BreadcrumbItem {
    /** Display label. Empty/non-string items are skipped. */
    label: string;
    /** Optional stable key echoed back by onSelect; defaults to the item index. */
    key?: string;
    /** When true the segment renders dimmed (textDim) and registers no press handler. */
    disabled?: boolean;
  }
  /** Props for shell.Breadcrumb (r373). */
  interface BreadcrumbProps {
    /** Path segments, root-first. At least 1 valid item required; max 12 (throw RangeError beyond). */
    items: BreadcrumbItem[];
    /** Total content width in px. Default: style.width > declared[parent].width > __lumeScreen.w > 448. */
    width?: number;
    /** Separator glyph drawn between segments. Default '/'. */
    separator?: string;
    /** Body font size. Default 14. */
    fontSize?: number;
    /** When the full trail exceeds width, collapse the middle into a single '...' segment, keeping the first and last N segments. Default true. */
    collapse?: boolean;
    /** How many trailing segments to keep visible when collapsing. Default 1. */
    keepTail?: number;
    /** Called with (item, index) when a non-disabled, non-current segment is pressed. */
    onSelect?: (item: BreadcrumbItem, index: number) => void;
    /** Index of the current (last-by-default) segment; rendered in accent color with no press handler. */
    current?: number;
    /** Optional root style overrides (background/borderColor/borderRadius/width/x/y/gap etc.). */
    style?: lume.ui.Style;
    /** Optional parent node id for mounting and default width resolution. */
    parent?: lume.ui.Node;
  }
  /** Horizontal path navigation breadcrumb bar (r373). Returns a View root. Pure layout; no timers, no effects, no Canvas. Idempotent shell.dispose(root) cleanup. */
  function Breadcrumb(props?: BreadcrumbProps): lume.ui.Node;
  /** Single entry in a dropdown/context shell.Menu panel (r374). */
  interface MenuItem {
    /** Display label. Empty/non-string items are skipped. */
    label: string;
    /** Optional stable key echoed back by onSelect; defaults to the item index. */
    key?: string;
    /** Optional right-aligned hint / shortcut text (16 chars max, dots-truncated). */
    hint?: string;
    /** When true the item renders dimmed (textDim) and registers no press handler. */
    disabled?: boolean;
    /** Optional separators: set true to draw a 1px textDim divider ABOVE this item. */
    dividerBefore?: boolean;
  }
  /** Props for shell.Menu (r374). */
  interface MenuProps {
    /** Menu entries, top to bottom. At least 1 valid item required; max 10 (throw RangeError beyond). */
    items: MenuItem[];
    /** Total menu width in px. Default: 220. Clamped to [120, parent/screen width]. */
    width?: number;
    /** Per-item row height in px. Default 40. Clamped to [32, 64]. */
    rowHeight?: number;
    /** Body font size. Default 14. */
    fontSize?: number;
    /** Called with (item, index) when a non-disabled, non-divider item is pressed. */
    onSelect?: (item: MenuItem, index: number) => void;
    /** Highlight index rendered with surfaceAlt background + accent text, no press handler. -1 or out-of-range => no highlight. Default -1. */
    highlight?: number;
    /** Optional title row drawn above items (small, textDim, non-interactive). */
    title?: string;
    /** Optional root style overrides (background/backgroundColor/borderColor/borderRadius/width/x/y etc.). */
    style?: lume.ui.Style;
    /** Optional parent node id for mounting and container width clamping. */
    parent?: lume.ui.Node;
  }
  /** Dropdown/context menu panel (r374). Returns a View root. Pure layout, no timers, no effects, no overlay. Idempotent shell.dispose(root) cleanup. */
  function Menu(props?: MenuProps): lume.ui.Node;
  /** Props for shell.NumberInput (r375). */
  interface NumberInputProps {
    /** Current numeric value (controlled). Non-finite values default to min ?? 0. */
    value?: number;
    /** Controlled callback invoked with the next stepped (clamped or wrapped) value. Non-function attaches zero press handlers. */
    onChange?: (nextValue: number) => void;
    /** Optional lower bound. Throws RangeError if min > max. Disables '-' at value <= min unless wrap is true. */
    min?: number;
    /** Optional upper bound. Throws RangeError if min > max. Disables '+' at value >= max unless wrap is true. */
    max?: number;
    /** Positive finite increment/decrement step. Default 1. Non-positive or non-finite values throw RangeError. */
    step?: number;
    /** When true with finite min < max, stepping past a boundary wraps to the opposite bound via modulo normalization. Default false. */
    wrap?: boolean;
    /** Fixed decimal digits (0..3) used by default toFixed formatting. Default 0; out-of-range values clamp to 0..3. */
    decimals?: number;
    /** Optional string prepended to the formatted value text. */
    prefix?: string;
    /** Optional string appended to the formatted value text; takes priority over unit when both are set. */
    suffix?: string;
    /** Optional dimmed unit text rendered to the right of valueText at Math.max(11, fontSize - 4) px when suffix is not set. */
    unit?: string;
    /** Optional caption rendered above valueText in textDim (labelFontSize, default 12, longMode:'dots'). */
    label?: string;
    /** Optional custom value formatter returning the display string for the current value. */
    format?: (value: number) => string;
    /** When true, disables both '-' and '+' buttons (textDim, zero press handlers). Default false. */
    disabled?: boolean;
    /** Square '-' and '+' button slot size in px. Default 40. */
    buttonSize?: number;
    /** Value text and button glyph font size in px. Default 18. */
    fontSize?: number;
    /** Optional label font size in px. Default 12. */
    labelFontSize?: number;
    /** Root width in px. Resolution order: props.width > style.width > declared[parent].width > __lumeScreen.w > 448. */
    width?: number;
    /** Optional root style overrides (background/backgroundColor/borderColor/borderRadius/width/height/x/y etc.). */
    style?: lume.ui.Style;
    /** Optional parent node id for mounting and container width resolution. */
    parent?: lume.ui.Node;
  }
  /** Controlled numeric stepper/input row (r375). Returns a View root. Pure View + Text; zero Canvas, zero timers, zero effects. Idempotent shell.dispose(root) cleanup. */
  function NumberInput(props?: NumberInputProps): lume.ui.Node;
  /** Size preset supported by shell.Chip and shell.ChipGroup (r377). */
  type ChipSize = 'sm' | 'md';
  /** Props for shell.Chip (r377). */
  interface ChipProps {
    /** Required non-empty chip label text. Missing or empty string throws TypeError. */
    label: string;
    /** Controlled selected state. Selected renders accent fill with luminance-contrasted text; unselected renders surfaceAlt with textDim. Default false. */
    selected?: boolean;
    /** When true, renders a right-side ASCII 'x' remove slot (+18px width) wired to onRemove. Default false. */
    removable?: boolean;
    /** When true, dims text to textDim on surfaceAlt and attaches zero press handlers. Default false. */
    disabled?: boolean;
    /** Controlled press handler invoked with the toggled target state (!selected) without mutating internal state. Non-function attaches zero press handlers. */
    onPress?: (selected: boolean) => void;
    /** Remove handler invoked when the right-side 'x' slot is pressed (only when removable is true and not disabled). */
    onRemove?: () => void;
    /** Size preset: 'sm' (28px height, 12px font, 10px padX) or 'md' (36px height, 14px font, 14px padX). Default 'md'. Invalid values throw TypeError. */
    size?: ChipSize;
    /** When true, enforces >= 48x48 touch target dimensions for wearable red-line compliance. Default false. */
    minTouch?: boolean;
    /** Optional selected-state fill override (theme color key or '#RRGGBB'), literalized at construction time with zero effects. */
    color?: string;
    /** Optional parent node id for mounting. */
    parent?: lume.ui.Node;
    /** Optional root style escape-hatch (width/height/background/borderColor/borderRadius/x/y etc.; theme color keys literalized with zero effects). */
    style?: lume.ui.Style;
  }
  /** Controlled selectable/removable filter chip pill (r377). Returns a View root (borderRadius:999, scroll:'none', longMode:'dots'). Pure View + Text; zero Canvas, zero timers, zero effects. Idempotent shell.dispose(root) cleanup. */
  function Chip(props?: ChipProps): lume.ui.Node;
  /** Selection mode supported by shell.ChipGroup (r377). */
  type ChipGroupMode = 'single' | 'multiple';
  /** Single option entry for shell.ChipGroup (r377). */
  interface ChipGroupItem {
    /** Unique non-empty option identifier. Duplicate keys throw TypeError; malformed entries with missing/empty key are skipped. */
    key: string;
    /** Non-empty display label. Malformed entries with missing/empty label are skipped. */
    label: string;
    /** When true, renders the chip dimmed in textDim with zero press handler. Default false. */
    disabled?: boolean;
  }
  /** Props for shell.ChipGroup (r377). */
  interface ChipGroupProps {
    /** 1..12 chip items. Non-array throws TypeError; empty or >12 throws RangeError; duplicate valid keys throw TypeError; malformed items are skipped (all-bad returns an empty View). */
    items: ChipGroupItem[];
    /** Selection mode: 'single' or 'multiple'. Default 'multiple'. Invalid values throw TypeError. */
    mode?: ChipGroupMode;
    /** Controlled array of selected item keys (single mode keeps the first matching key; non-array treated as []). */
    selected?: string[];
    /** Controlled change callback receiving a fresh array of next selected keys without mutating caller input. Non-function attaches zero press handlers. */
    onChange?: (nextKeys: string[]) => void;
    /** In single mode, whether pressing the currently selected chip clears selection to [] (true) or retains [key] (false). Default true. */
    allowDeselect?: boolean;
    /** Horizontal spacing between chips in a row in px (non-negative integer). Default 8. Invalid values throw RangeError. */
    gap?: number;
    /** Vertical spacing between wrapped rows in px (non-negative integer). Default 8. Invalid values throw RangeError. */
    rowGap?: number;
    /** Maximum container width in px used for flow wrapping. Resolution order: maxWidth > style.width > declared[parent].width > __lumeScreen.w > 448. */
    maxWidth?: number;
    /** Size preset forwarded to each child Chip ('sm' | 'md'). Default 'md'. */
    size?: ChipSize;
    /** Forwarded to each child Chip to enforce >= 48x48 touch targets. Default false. */
    minTouch?: boolean;
    /** Optional selected-state fill override forwarded to each child Chip (theme key or '#RRGGBB'). */
    color?: string;
    /** Optional parent node id for mounting and container width resolution. */
    parent?: lume.ui.Node;
    /** Optional root container style overrides (background/borderColor/borderRadius/padding/x/y etc.; theme colors literalized with zero effects). */
    style?: lume.ui.Style;
  }
  /** Flow-wrapping single-select or multi-select chip group (r377). Returns a flex-column View root of left-aligned flex-row lines wrapping at maxWidth. Pure View + Text; zero Canvas, zero timers, zero effects. Idempotent shell.dispose(root) cleanup. */
  function ChipGroup(props?: ChipGroupProps): lume.ui.Node;
  /** Semantic dot color tone supported by shell.Timeline (r362). */
  type TimelineTone = 'neutral' | 'accent' | 'danger' | 'success';
  /** Single vertical timeline event entry for shell.Timeline (r362). */
  interface TimelineEvent {
    /** Event title (16px text, single-line truncated). Required non-empty string; malformed items with missing/blank title are skipped. */
    title: string;
    /** Optional secondary line under the title (13px, textDim, wrapped). */
    detail?: string;
    /** Optional right-aligned timestamp label (12px, textDim), e.g. '09:41'. */
    time?: string;
    /** Dot color semantic. Default 'neutral' (textDim). Invalid values throw TypeError. */
    tone?: TimelineTone;
    /** Render the dot as a hollow ring (borderWidth + transparent bg) instead of a filled disc. Default false. */
    outline?: boolean;
  }
  /** Props for shell.Timeline (r362). */
  interface TimelineProps {
    /** Events top-to-bottom; missing/empty renders a single dim 'No events' line (13px, textDim). */
    events?: TimelineEvent[];
    /** Horizontal gap in px between the left rail and the text column. Default 12. */
    railGap?: number;
    /** Rail column width in px (dot diameter box). Default 20. */
    railWidth?: number;
    /** Dot diameter in px (must not exceed railWidth; throws RangeError otherwise). Default 10. */
    dotSize?: number;
    /** Draw the 1px connecting vertical line between consecutive dots. Default true. */
    line?: boolean;
    /** Total content width in px. Default: parent/declared/screen width when measurable, else 448. */
    width?: number;
    /** Minimum vertical gap in px between consecutive event blocks. Default 16. */
    itemGap?: number;
    /** Extra root style overrides merged with highest priority. */
    style?: lume.ui.Style;
    /** Optional parent node id. */
    parent?: lume.ui.Node;
  }
  /** Vertical timeline component (r362). Returns a View root. Pure layout, no interaction,
   * no timers, no effects, zero Canvas, and idempotent shell.dispose(root) cleanup. */
  function Timeline(props?: TimelineProps): lume.ui.Node;
  /** Horizontal value column text alignment supported by shell.DescriptionList (r363). */
  type DescriptionAlign = 'left' | 'right';
  /** Single label/value row for shell.DescriptionList (r363). */
  interface DescriptionItem {
    /** Row label (left column). Required, non-empty after trim. */
    label: string;
    /** Row value (right column). Numbers are stringified. */
    value: string | number;
    /** Optional per-row label color override ('text' | 'textDim' | 'accent' | 'danger' | 'success' | '#RRGGBB'). Bad values fall back to textDim. */
    tone?: 'text' | 'textDim' | 'accent' | 'danger' | 'success' | string;
  }
  /** Props for shell.DescriptionList (r363). */
  interface DescriptionListProps {
    /** Rows to render; 1..32 items (throw RangeError beyond 32). Missing/empty renders a single dim 'No items' line. */
    items?: DescriptionItem[];
    /** Label column width in px. Default: auto - 40% of content width, floored. */
    labelWidth?: number;
    /** Value horizontal alignment. Default 'right'. */
    valueAlign?: DescriptionAlign;
    /** Total content width in px. Default: parent/screen width when measurable, else 448. */
    width?: number;
    /** Row height in px. Default 36. */
    rowHeight?: number;
    /** Label font size. Default 14. */
    labelFontSize?: number;
    /** Value font size. Default 14. */
    valueFontSize?: number;
    /** Show a 1px divider between rows. Default true. */
    dividers?: boolean;
    /** Zebra striping on alternates. Default false. */
    striped?: boolean;
    /** Vertical scroll when all rows exceed maxHeight px. 0 = no wrapper. Default 0. */
    maxHeight?: number;
    /** Extra root style overrides merged with highest priority. */
    style?: lume.ui.Style;
    /** Optional parent node id. */
    parent?: lume.ui.Node;
  }
  /** Key-value description list component (r363). Returns a View root. Pure layout, no interaction,
   * no timers, no effects, zero Canvas, and idempotent shell.dispose(root) cleanup. */
  function DescriptionList(props?: DescriptionListProps): lume.ui.Node;
  interface ClickWheelProps {
    parent?: lume.ui.Node;
    /** Absolute screen center and radii in pixels. outerR >= 40; 1 <= innerR < outerR. */
    cx: number; cy: number; outerR: number; innerR: number;
    /** Signed 1/16-turn steps from an annular pan; clockwise is positive. */
    onRotate?: (deltaSteps: number) => void;
    /** Tap at radius <= innerR. */
    onCenterTap?: () => void;
    /** Tap in a 45-degree cardinal sector: 0 top, 1 right, 2 bottom, 3 left. */
    onOuterTap?: (quadrant: 0 | 1 | 2 | 3) => void;
  }
  /** Theme-token annulus and center button; pure gesture-to-callback translation.
   * Returns its Canvas node; dispose(node) unregisters all gesture handlers. */
  function ClickWheel(props: ClickWheelProps): lume.ui.Node;
  interface ColorPickerProps {
    parent?: lume.ui.Node;
    x?: number; y?: number;
    /** #RRGGBB; invalid values warn and use #40D8B0. */
    initialHex?: string;
    /** Default false: 300x360 Canvas. true scales all geometry and the
     * inverse hit-test by 0.7 to a 210x252 Canvas that fits a round safe
     * area; the 14px canvas font is not scaled. Default rendering and touch
     * coordinates are byte-identical to the pre-r203 component. */
    compact?: boolean;
    /** Live selection, at most once per 100 ms during a drag; final value flushes on release. */
    onChange?: (hex: string) => void;
    onConfirm?: (hex: string) => void;
    onDismiss?: () => void;
  }
  /** One 300x360 Canvas with a 24-segment hue ring, separate saturation/value
   * strips, preview and touch buttons. Returns a node for shell.dispose(node).
   * Also disposes on app pause. */
  function ColorPicker(props?: ColorPickerProps): lume.ui.Node;
  /** HSV degrees [0,360), saturation/value [0,1] to canonical #RRGGBB. */
  function hsvToHex(h: number, s: number, v: number): string;
  /** Parses #RRGGBB into HSV or returns null for invalid input. */
  function hexToHsv(hex: string): {h: number; s: number; v: number} | null;
  interface SliderProps {
    parent?: lume.ui.Node;
    min?: number; max?: number; step?: number;
    /** Numeric value, or a signal getter; clamped to [min, max]. */
    value?: number | (() => number);
    /** Called with a step-quantised number when a drag changes the value. */
    onChange?: (value: number) => void;
    /** Track width in px (default screen width - 48); height in px (40..128, default 40). */
    width?: number; height?: number;
    /** Default true (r220): draws a round Canvas.fillCircle thumb with an
     * integer radius of floor(knobDiameter/2) (diameter >= 32 px); the gesture
     * target stays the whole Canvas. Pass false for the legacy square fillRect
     * thumb (pre-r203 rendering). */
    roundThumb?: boolean;
    /** Round thumb diameter in px (32..min(height,64), default 36). Floored to
     * an even pixel diameter because Canvas.fillCircle takes an integer radius.
     * Ignored when roundThumb is false. */
    knobDiameter?: number;
    /** Ease the Canvas self-draw thumb towards the controlled value when NOT
     * dragging, in ms (integer 0..2000, default 0 = immediate follow). During a
     * pan the thumb always follows the finger with no interpolation. 0 creates
     * no timer; 60-120 is the recommended feel. Re-targeting restarts from the
     * currently shown value with ease-out cubic. */
    animateMs?: number;
    x?: number; y?: number;
  }
  /** Canvas + pan slider. dx from the press start maps back through
   * startValue + dx*(max-min)/width, rounded to `step`. onChange fires only
   * when the quantised value changes during a drag (no per-move jitter);
   * panend ends the drag without an extra emit. Gesture unsubscribers run on
   * dispose. Touch calibration is deferred to board bring-up. */
  function Slider(props?: SliderProps): lume.ui.Node;
  interface RangeSliderProps {
    parent?: lume.ui.Node;
    min?: number; max?: number; step?: number;
    /** Controlled [lo,hi] pair, or a signal getter; each arm clamped to
     * [min,max] and ordered so lo <= hi. Defaults to [min, max]. */
    value?: [number, number] | (() => [number, number]);
    /** Called with both step-quantised arms when either changes during a
     * drag (no per-move jitter). A drag still moves the drawn arms when this
     * is omitted; the next external value update realigns them. */
    onChange?: (lo: number, hi: number) => void;
    /** Called once on panend when the pair differs from its panstart value;
     * never called for a stationary press. */
    onCommit?: (lo: number, hi: number) => void;
    /** Track width in px (default screen width - 48); height in px (40..128, default 40). */
    width?: number; height?: number;
    /** Round thumb diameter in px (32..min(height,64), default 36), floored to
     * an integer radius because Canvas.fillCircle takes an integer radius. */
    knobDiameter?: number;
    /** Minimum distance between the two arms in value units (default = step);
     * a drag clamps the grabbed arm to [min, hi-minSpan] or [lo+minSpan, max]. */
    minSpan?: number;
    /** Named colour tokens: track defaults to surfaceAlt, the lo..hi fill to
     * accent, both thumbs to text. */
    trackColor?: string; fillColor?: string; thumbColor?: string;
    /** Ease both Canvas self-draw arms towards the controlled value when NOT
     * dragging, in ms (integer 0..2000, default 0 = immediate follow). During a
     * pan the arms always follow the finger. 0 creates no timer; 60-120 is the
     * recommended feel. The single 16ms interval is shared and stopped at the
     * target, on panstart and on dispose. */
    animateMs?: number;
    x?: number; y?: number;
  }
  /** One Canvas with a track, a lo..hi fill and two round thumbs. Panstart
   * picks the nearer thumb by press point (reconstructed as e.x - e.dx);
   * overlapping thumbs start as lo and the first rightward drag latches onto
   * hi so the pair splits. dx from the press start maps back through
   * startValue + dx*(max-min)/width, rounded to `step`. onChange fires only
   * when a quantised arm changes; onCommit fires once on a changed panend.
   * Returns a node for shell.dispose(node), which unsubscribes the three
   * gesture listeners, stops the ease interval and removes the node; app
   * pause disposes it too. No bridge ATTR/OP and no firmware change. */
  function RangeSlider(props?: RangeSliderProps): lume.ui.Node;
  interface ProgressProps {
    parent?: lume.ui.Node;
    /** 0..1 fraction, or a signal getter; clamped. Emits nothing. */
    value?: number | (() => number);
    /** Optional label string or signal getter, drawn above the bar. */
    label?: string | (() => string);
    /** Bar height in px (12..128, default 12) and width in px (default screen - 48). */
    height?: number; width?: number;
    /** Animate the fill View's pixel ATTR_WIDTH on value changes, in ms
     * (integer 0..2000, default 0 = immediate). Uses the prelude's declarative
     * style.transition on the same owned numeric effect (ease-out), not a
     * second JS driver on the same node/attribute. */
    transitionMs?: number;
    x?: number; y?: number;
  }
  /** Two-View determinate bar. Value changes only update the fill View's
   * ATTR_WIDTH via a bound numeric style (no Canvas, no pixel budget). */
  function Progress(props?: ProgressProps): lume.ui.Node;
  interface SpinnerProps {
    parent?: lume.ui.Node;
    /** Ring diameter in px (integer 32..160, default 48). Allocates one
     * size*size canvas; four default spinners cost 36864 bytes of the
     * SW*SH*4 PSRAM budget. */
    size?: number;
    /** Ring width in px (integer 2..16, default 4). */
    thickness?: number;
    /** Spinning-arc colour: a named theme token or a #RRGGBB string
     * (default 'accent'). Plain strings, not numeric colours. */
    color?: string;
    /** Low-contrast full-ring colour: a named theme token or a #RRGGBB
     * string (default 'surfaceAlt'). */
    track?: string;
    /** Milliseconds for one full turn (integer 300..3000, default 900);
     * rotation advances 360*16/speed degrees per 16ms frame. */
    speed?: number;
    /** Optional text below the ring: a plain string or a signal getter.
     * ASCII and Chinese labels are both accepted. Omitted means no label. */
    label?: string | (() => string);
    /** 0 hides the spinner and stops its 16ms frame loop; any non-zero value
     * shows it and resumes. A plain number or a signal getter; omitted means
     * always shown. The transition is idempotent: no timer is created or
     * cleared on every frame. */
    visible?: number | (() => number);
    /** Absolute canvas position in px (default: centred on the screen for
     * both round and square displays). */
    x?: number; y?: number;
  }
  /** One Canvas drawn as a low-contrast full arc plus a 270-degree arc that
   * rotates by 360*16/speed degrees every 16ms. Pure JS: identical in profile
   * and non-profile firmware, no lume.perf dependency, no bridge ATTR/OP and
   * no firmware change. Returns a node for shell.dispose(node), which stops
   * the interval, releases the canvas PSRAM budget and removes the node; app
   * pause disposes it too. A `visible` getter of 0 stops the frame loop. */
  function Spinner(props?: SpinnerProps): lume.ui.Node;
  interface SparklineSeries {
    /** Sample values; an array or a signal getter read on every repaint. */
    data: number[] | (() => number[]);
    /** #RRGGBB string or signal getter; defaults to a palette entry. */
    color?: string | (() => string);
    /** Stroke width in px (1..16); falls back to the component's strokeWidth. */
    strokeWidth?: number;
  }
  interface SparklineProps {
    parent?: lume.ui.Node;
    /** Single series. Ignored when `series` is also supplied. */
    data?: number[] | (() => number[]);
    /** Multiple series; takes precedence over `data`. */
    series?: SparklineSeries[] | (() => SparklineSeries[]);
    /** Default line colour for a single series (or the first series). */
    color?: string | (() => string);
    /** Per-series default colours; an explicit series.color still wins. */
    colors?: Array<string | (() => string)>;
    /** Default stroke width in px (1..16, default 2). */
    strokeWidth?: number;
    /** Fill the band under each curve to the bottom edge with theme surfaceAlt
     * (the RGB565 Canvas has no alpha); default false. */
    fillArea?: boolean;
    /** Explicit value domain. Both omitted auto-fit the data; both supplied
     * require min < max. A flat auto range draws at the vertical centre. */
    min?: number; max?: number;
    /** Draw a dot at every sample (default false). */
    showDots?: boolean;
    /** Draw a larger dot at each series' last sample (default false). */
    showLast?: boolean;
    /** Canvas size in px (width default screen - 48, height default 96). */
    width?: number; height?: number;
    x?: number; y?: number;
  }
  /** Canvas mini line chart. `data` / `series` may be signal getters: the
   * prelude's owned onDraw effect repaints when they publish. Non-finite
   * samples are skipped and >240-point series are downsampled to the Canvas
   * polyline cap. Returns a node for shell.dispose(node). Touch/pixel feel is
   * deferred to board bring-up. */
  function Sparkline(props?: SparklineProps): lume.ui.Node;
  /** Semantic colour tone accepted by BarChart `color` (theme token name). */
  type BarChartTone = 'accent' | 'success' | 'danger' | 'textDim';
  /** One vertical bar for shell.BarChart (r364). */
  interface BarChartDatum {
    /** Category label drawn under the bar (single line, ellipsized). */
    label: string;
    /** Numeric value; negative values are clamped to 0. */
    value: number;
    /** Optional per-bar colour; wins over `color`/tonal defaults. */
    color?: string;
  }
  /** Props for shell.BarChart (r364). */
  interface BarChartProps {
    /** Bars; 1..12 required (RangeError beyond 12 or non-array/empty). */
    data: BarChartDatum[];
    /** Total chart width in px. Default: parent/screen width when measurable, else 448. */
    width?: number;
    /** Height of the plot area (bars only, excluding labels/axis). Default 140. */
    height?: number;
    /** Gap between bars in px. Default 8. */
    gap?: number;
    /** Bar corner radius in px (0..barWidth/2, clamped). Default 4. Canvas has no
     * roundRect primitive, so corners render square (see KNOWN-SIMPLIFICATIONS). */
    radius?: number;
    /** Default bar colour; per-datum `color` wins. Defaults to theme accent.
     * Also accepts a BarChartTone name resolved through `lume.theme.get()`. */
    color?: string;
    /** Fill style: 'solid' (default) or 'ghost' (bars use surfaceAlt background + accent top cap). */
    style?: 'solid' | 'ghost';
    /** Explicit value domain max. Omitted = auto-fit to the largest value; 0 = auto. */
    max?: number;
    /** Draw a 1px baseline under the bars. Default true. */
    baseline?: boolean;
    /** Show the numeric value above each bar (body font 12). Default false. */
    showValues?: boolean;
    /** Show category labels under the bars. Default true. */
    showLabels?: boolean;
    /** Label font size. Default 12. */
    labelFontSize?: number;
    /** Click handler: receives the datum index; omitted = non-interactive. */
    onSelect?: (index: number) => void;
    x?: number; y?: number;
  }
  /** Vertical bar chart (r364). Returns a View root. One Canvas for bars +
   * baseline, Text nodes for labels/values (firmware font). Zero timers, zero
   * app effects, zero onPause subscriptions; idempotent shell.dispose(root).
   * Touch feel is deferred to board bring-up. */
  function BarChart(props?: BarChartProps): lume.ui.Node;
  /** Horizontal label placement used by shell.LineChart axis and legend text. */
  type LineChartAlign = 'left' | 'center' | 'right';
  /** One series in shell.LineChart (r365). */
  interface LineChartSeries {
    /** Legend label; also the default series colour derivation key. Omit or '' for no label. */
    label?: string;
    /** Y values, one per x slot. Non-finite entries (or shorter arrays) render as gaps
     * (the polyline breaks, no point/segment drawn across the gap). */
    values: number[];
    /** #RRGGBB or a theme colour key. Falls back to a built-in palette by index. */
    color?: string;
    /** Draw a 3px filled circle at each finite point. Default false. */
    dots?: boolean;
    /** Optional 1px translucent area fill below the line (uses the series colour). Default false. */
    area?: boolean;
  }
  /** Optional axis configuration for shell.LineChart (r365). */
  interface LineChartAxis {
    /** Horizontal gridlines count (1..6). Default 3. 0 = no gridlines. */
    ySteps?: number;
    /** Fixed Y domain max. 0/omitted = auto-fit across all series (nice-rounded up). */
    max?: number;
    /** Fixed Y domain min. Default 0. */
    min?: number;
    /** Show Y tick value labels on the left gutter. Default true when ySteps > 0. */
    yLabels?: boolean;
    /** X tick labels (one per slot, or fewer for sparse labelling). Omit = no x labels. */
    xLabels?: string[];
  }
  /** Props for shell.LineChart (r365). */
  interface LineChartProps {
    /** At least 1 series required, max 4 (throw RangeError beyond). */
    series: LineChartSeries[];
    /** Total content width in px. Default: parent/screen width when measurable, else 448. */
    width?: number;
    /** Plot height in px (excludes x-label band). Default 140. */
    height?: number;
    /** Y-axis config. Omit for defaults (auto domain, 3 gridlines, y labels, no x labels). */
    axis?: LineChartAxis;
    /** Render a legend row under the plot. Default true when any series has a label. */
    legend?: boolean;
    /** Points-per-series cap; >64 throws RangeError. Default 64. */
    maxPoints?: number;
    parent?: lume.ui.Node;
    x?: number; y?: number;
  }
  /** Multi-series line chart (r365). Returns a View root. Pure chart, no
   * interaction (no onSelect), no timers, no user effects and no onPause
   * subscription. One Canvas paints all series, gridlines and area hatching;
   * Text nodes carry the axis labels and legend. Idempotent shell.dispose(root).
   * Board visuals stay deferred to bring-up. */
  function LineChart(props?: LineChartProps): lume.ui.Node;
  interface LauncherApp {
    id: string; label: string;
    /** Badge fill colour; round shape defaults to bg-3 (#1F2C3D). */
    color?: string;
    /** Badge ring colour (a design token); round shape defaults to accent (#40D8B0). */
    ring?: string;
    icon?: string; glyph?: string;
  }
  interface LauncherProps {
    parent?: lume.ui.Node;
    /** Defaults to lume.apps.entries(); pass a list to render something else. */
    apps?: LauncherApp[];
    /** Defaults to 'square' (legacy 480-square layout). 'round' inscribes every
     * default in the 466 round screen's 339x339 safe square and draws circular
     * badges; square defaults are byte-for-byte unchanged. */
    shape?: 'square' | 'round';
    /** Defaults to lume.apps.launch(id) (real runtime switch). */
    onLaunch?: (id: string) => void;
    statusBar?: boolean; columns?: number; title?: string;
    right?: string | (() => string); indicator?: boolean;
    onBack?: () => boolean; onPageSwipe?: (dir: 'left' | 'right') => void;
    /** Fires when edit mode toggles (edit button or back-out-of-edit). */
    onEditingChange?: (editing: boolean) => void;
  }
  function StatusBar(props?: StatusBarProps): lume.ui.Node;
  /** Returns the left edge node; dispose(id) unregisters both edge targets. */
  function EdgeNavigation(props?: EdgeNavigationProps): lume.ui.Node;
  function Launcher(props: LauncherProps): lume.ui.Node;
  /** One titled (or untitled) section inside shell.ListView (r336). */
  interface ListViewSection<T> {
    key?: string;
    /** Optional section header title, or a signal getter; omit for no header row. */
    title?: string | (() => string);
    /** Section items, or a signal getter returning an array. */
    items: T[] | (() => T[]);
  }
  /** Props for shell.ListView: composable view layer over prelude List() (r336). */
  interface ListViewProps<T> {
    parent?: lume.ui.Node;
    /** Container style; requires a positive pixel `height` for the viewport. */
    style: lume.ui.Style & { height: number };
    /** Uniform pixel height of every row (section headers and data rows share
     * this height because prelude List() lays every row at i * itemHeight). */
    itemHeight: number;
    /** Extra rows rendered above and below the viewport; forwarded to List()
     * (default 3, max 20). */
    overscan?: number;
    /** Grouped sections, or a signal getter; mutually exclusive with `items`. */
    sections?: ListViewSection<T>[] | (() => ListViewSection<T>[]);
    /** Flat item list (equivalent to one untitled section), or a signal getter;
     * mutually exclusive with `sections`. */
    items?: T[] | (() => T[]);
    /** Renders one data row. `index` is the 0-based global item index across
     * all sections, excluding section header rows. */
    renderItem(item: T, index: number): lume.ui.Node;
    /** Optional custom section header renderer; defaults to a themed Text + 1px
     * divider row of height `itemHeight`. */
    renderHeader?(title: string, sectionIndex: number): lume.ui.Node;
    /** Centered empty-state label (or signal getter) shown when total item count
     * is 0; defaults to 'NO ITEMS'. */
    emptyText?: string | (() => string);
    /** Called once when scroll reaches `contentHeight - viewport - threshold`.
     * Deduplicated within the same data length; resets when row or item count
     * changes. Never called while empty. */
    onEndReached?: () => void;
    /** Distance from bottom in px that triggers `onEndReached` (default `itemHeight * 3`). */
    endReachedThresholdPx?: number;
    /** Optional scroll offset callback receiving clamped vertical offset in px. */
    onScroll?: (offset: number) => void;
  }
  /** Composable grouped/virtualised list over prelude List(). Flattens sections
   * into uniform-height header/item rows while delegating windowing, spacer
   * extent and overscan validation to List(). Pins the active section title as
   * a sticky top overlay while scrolled, shows centered `emptyText` when empty,
   * clamps scroll offset when data shrinks, and deduplicates `onEndReached` per
   * data length. Returns the root node for shell.dispose(node). Touch feel and
   * scrolling ergonomics are deferred to board bring-up. */
  function ListView<T>(props: ListViewProps<T>): lume.ui.Node;
  /** Idempotent cleanup for timers and gesture subscriptions before removing a component. */
  function dispose(node: lume.ui.Node): void;
}

/** Optional JS bundle module: import runtime/wrist.js before using these components.
 *  Pure IIFE mounted on lume.ui.wrist, same loading model as lume.ui.shell. */
declare namespace lume.ui.wrist {
  /** Reads __lumeScreen (480x480 fallback); round uses the inscribed safe square. */
  function geometry(): { w: number; h: number; round: boolean; pad: number; contentW: number };
  /** Clamped start of the sliding dot window; index can be a number or a signal reader. */
  function dotStart(index: number | (() => number), count: number, maxDots?: number): number;
  /** Graphical, non-clickable dot row (one active); returns the row node. */
  function dots(props: { parent?: lume.ui.Node; count: number; index: number | (() => number); maxDots?: number; size?: number; gap?: number; activeColor?: string; idleColor?: string }): lume.ui.Node;
  /** Swipe direction mapping only: dir 1/'right' -> onPrev, else -> onNext. Wrap stays in app code. */
  function pager(props: { onPrev?: () => void; onNext?: () => void }): { attach(root: lume.ui.Node): (() => void) | null };
  /** Bottom action row: 1..cap 72px buttons, width = floor((contentW - gap*(n-1))/n)
   *  unless a per-button numeric width is given; the tail past `cap` is dropped.
   *  A per-button onLongPress (getter-free function) is registered only when
   *  supplied, so a plain row adds no gesture listeners. Returns the row node
   *  plus the Button handles (r395: files / wordle / wordring use this). */
  function buttonRow(props: {
    parent?: lume.ui.Node;
    contentW?: number;
    gap?: number;
    height?: number;
    radius?: number;
    fontSize?: number;
    cap?: number;
    buttons?: {
      title?: string | (() => string);
      bg?: string | (() => string);
      color?: string | (() => string);
      width?: number;
      onPress?: () => void;
      onLongPress?: () => void;
    }[];
  }): { row: lume.ui.Node; buttons: lume.ui.Node[] };
  /** At most three 72px thumb buttons; width = floor((contentW - gap*(n-1))/n).
   *  Thin wrapper over buttonRow (cap 3, default gap 12) so per-button
   *  longpress callbacks pass through; title and bg accept a literal or a
   *  getter function (e.g. reactive danger styling). */
  function thumbBar(props: { parent?: lume.ui.Node; contentW?: number; gap?: number; buttons?: { title?: string | (() => string); bg?: string | (() => string); onPress?: () => void; onLongPress?: () => void }[] }): lume.ui.Node;
  /** '3 / 6' counter utility; out-of-range indices clamp, count<=0 degrades to '0 / 0'. */
  function counter(index: number | (() => number), count: number): string;
}

/** Embedded prelude globals used by the firmware fallback bundle. */
declare function View(props: lume.ui.ViewProps, children?: lume.ui.Node[]): lume.ui.Node;
/** View with `display:'flex'` and `flexDirection:'row'` preset (the axis is forced). */
declare function Row(props?: lume.ui.ViewProps, children?: lume.ui.Node[]): lume.ui.Node;
/** View with `display:'flex'` and `flexDirection:'column'` preset (the axis is forced). */
declare function Column(props?: lume.ui.ViewProps, children?: lume.ui.Node[]): lume.ui.Node;

/** Alignment constants for `ViewProps.align` (equivalent to the kebab-case strings). */
declare const ALIGN_CENTER: 0;
declare const ALIGN_TOP_LEFT: 1;
declare const ALIGN_TOP_MID: 2;
declare const ALIGN_TOP_RIGHT: 3;
declare const ALIGN_BOTTOM_MID: 4;
declare const ALIGN_BOTTOM_LEFT: 5;
declare const ALIGN_BOTTOM_RIGHT: 6;
declare const ALIGN_LEFT_MID: 7;
declare const ALIGN_RIGHT_MID: 8;
declare const ALIGN_OUT_TOP_LEFT: 9;
declare const ALIGN_OUT_TOP_MID: 10;
declare const ALIGN_OUT_TOP_RIGHT: 11;
declare const ALIGN_OUT_BOTTOM_LEFT: 12;
declare const ALIGN_OUT_BOTTOM_MID: 13;
declare const ALIGN_OUT_BOTTOM_RIGHT: 14;
declare const ALIGN_OUT_LEFT_TOP: 15;
declare const ALIGN_OUT_LEFT_MID: 16;
declare const ALIGN_OUT_LEFT_BOTTOM: 17;
declare const ALIGN_OUT_RIGHT_TOP: 18;
declare const ALIGN_OUT_RIGHT_MID: 19;
declare const ALIGN_OUT_RIGHT_BOTTOM: 20;
declare function List<T>(props: lume.ui.ListProps<T>): lume.ui.Node;
declare function Text(props: lume.ui.TextProps): lume.ui.Node;
declare function Button(props: lume.ui.ButtonProps): lume.ui.Node;
declare function Image(props: lume.ui.ImageProps): lume.ui.Node;

declare namespace lume.image {
  /** Reads PNG IHDR or JPEG SOF only. -1 invalid/oversize (>480x480); -2 corrupt/unsupported. */
  function sizeOf(bytes: ArrayBuffer): { width: number; height: number } | -1 | -2;
  /** Decode PNG/JPEG bytes into a JS-heap Uint16Array holding the RGB565
   * colour plane (little-endian words; PNG's A8 plane is discarded). With both
   * maxW and maxH supplied, the decoded grid is scaled in one step with
   * nearest sampling; omit both for intrinsic size. Single images keep the
   * existing 480x480 raster cap. Returns -1 for bad arguments/types, -2 for
   * corrupt/oversize data or invalid target dimensions, -3 for PSRAM OOM. */
  function decode(bytes: ArrayBuffer, maxW?: number, maxH?: number): { width: number; height: number; pixels: Uint16Array } | -1 | -2 | -3;
}
declare function Canvas(props: lume.ui.CanvasProps): lume.ui.Node;
declare function signal<T>(initial: T): (() => T) & { set(value: T): void };

declare namespace lume.anim {
  /** Native paths retain each renderer's existing curve and pixel rounding. */
  type NativeEasing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';
  /** Easing names and motion:
   * `linear`: moves at constant speed.
   * `ease-in`: accelerates on the renderer's legacy native path.
   * `ease-out`: decelerates on the renderer's legacy native path.
   * `ease-in-out`: accelerates and decelerates on the legacy native path.
   * `ease-in-out-cubic`: accelerates and decelerates with symmetric cubic halves.
   * `ease-in-circ`: slowly leaves the start along a circular arc.
   * `ease-out-circ`: gently approaches the target along a circular arc.
   * `ease-in-out-circ`: joins two circular arcs at the midpoint.
   * `ease-in-back`: briefly moves backward before accelerating forward.
   * `ease-out-back`: passes the target, then settles back.
   * `ease-in-out-back`: backs up before the midpoint and overshoots near the end.
   * `ease-in-expo`: starts very slowly, then accelerates exponentially.
   * `ease-out-expo`: starts quickly, then slows exponentially.
   * `ease-in-out-expo`: joins exponential acceleration and deceleration.
   * `ease-in-bounce`: bounces near the start before accelerating.
   * `ease-out-bounce`: bounces near the target before settling.
   * `ease-in-out-bounce`: bounces at both ends.
   * `ease-in-elastic`: oscillates near the start before accelerating.
   * `ease-out-elastic`: oscillates around the target before settling.
   * `ease-in-out-elastic`: oscillates at both ends. */
  type Easing = NativeEasing | 'ease-in-out-cubic'
    | 'ease-in-circ' | 'ease-out-circ' | 'ease-in-out-circ'
    | 'ease-in-back' | 'ease-out-back' | 'ease-in-out-back'
    | 'ease-in-expo' | 'ease-out-expo' | 'ease-in-out-expo'
    | 'ease-in-bounce' | 'ease-out-bounce' | 'ease-in-out-bounce'
    | 'ease-in-elastic' | 'ease-out-elastic' | 'ease-in-out-elastic';
  /** Custom JS easing curve mapping raw progress `t` in 0..1 to eased progress.
   * Always runs on the shared 16 ms JS-paced soft scheduler (no new timer):
   * `to()` requires explicit `from` and integer endpoints. `style.transition`
   * accepts only `NativeEasing` and rejects function easings. */
  type EasingFn = (t: number) => number;
  /** CSS `cubic-bezier(x1, y1, x2, y2)` easing factory with P0=(0,0) and P3=(1,1).
   * Returns a pure zero-allocation `EasingFn` (Newton-Raphson + bisection fallback,
   * 1e-6 x-tolerance) usable as `easing` in `to()`, `keyframes()`, `sequence()`
   * and `stagger()`. `x1` and `x2` must be finite numbers in 0..1; `y1` and `y2`
   * may be any finite number (overshoot allowed; opacity/width/height clamping is
   * enforced by the soft tick). Non-finite values or out-of-range `x1`/`x2` throw.
   * For evaluation, `t <= 0` or non-finite `t` returns 0 and `t >= 1` returns 1.
   * Follows JS-paced semantics: `to()` requires explicit `from` and integer
   * endpoints, shares the single 16 ms soft interval (no new timer), and
   * `style.transition` does not accept function easings. */
  function easingCubicBezier(x1: number, y1: number, x2: number, y2: number): EasingFn;
  /** Physical parameters for `lume.anim.easingSpring()`. All fields are optional. */
  interface SpringOptions {
    /** Spring stiffness `k` (1/s^2, typical 1..1000). Finite number > 0. Default: `170`. */
    stiffness?: number;
    /** Viscous damping `c` (1/s). Finite number >= 0 (`0` = undamped, hits 10000 ms cap). Default: `26`. */
    damping?: number;
    /** Attached mass `m`. Finite number > 0. Default: `1`. */
    mass?: number;
    /** Initial velocity in normalized full-span per second (`1.0` covers 0->1 in 1 s). Finite number. Default: `0`. */
    velocity?: number;
    /** Settling threshold on displacement and velocity; finite number in (0, 1). Default: `0.005`. */
    precision?: number;
    /** Explicit integer duration override in ms (`1..60000`); omit to auto-derive settling time (capped at 10000 ms). */
    durationMs?: number;
  }
  /** Result of `lume.anim.easingSpring()`: pure easing function plus derived or overridden duration. */
  interface SpringEasing {
    /** Pure zero-allocation `EasingFn` mapping normalized progress `t` in 0..1 to spring displacement. */
    fn: EasingFn;
    /** Settling duration in milliseconds (`1..10000` when auto-derived, or `1..60000` when overridden). */
    durationMs: number;
  }
  /** Damped harmonic oscillator easing factory solving `m*x'' + c*x' + k*(x - 1) = 0`
   * analytically across underdamped (`zeta < 1`), critically damped (`|zeta - 1| <= 1e-6`),
   * and overdamped (`zeta > 1`) branches, where `w0 = sqrt(k/m)` and `zeta = c / (2*sqrt(k*m))`.
   * Unlike `easingCubicBezier()` (which maps a caller-chosen duration onto a fixed curve and
   * returns a bare `EasingFn`), a spring's natural settling time is determined by its physics,
   * so `easingSpring()` returns `{ fn, durationMs }`: settling duration is computed once in the
   * factory (1/240 s step up to 10000 ms cap) and `fn(t)` runs pure scalar arithmetic with zero
   * per-tick allocations on the shared 16 ms JS-paced soft scheduler.
   * For evaluation, `t <= 0` or non-finite `t` returns exact `0` and `t >= 1` returns exact `1`
   * (overshoot is preserved for `0 < t < 1` on x/y/translate*; opacity/width/height clamping is
   * enforced at the attribute layer). Invalid options throw `Error('lume: easingSpring ...')`.
   * Pass `sp.fn` (not the `{ fn, durationMs }` wrapper) as `easing` to `to()`, `keyframes()`,
   * `sequence()`, or `stagger()`; `style.transition` accepts only `NativeEasing`.
   *
   * Example 1 (auto-derived duration with `to()`):
   * ```js
   * var sp = lume.anim.easingSpring({ stiffness: 180, damping: 18, mass: 1 });
   * lume.anim.to(node, { attr: 'x', from: 0, to: 200, durationMs: sp.durationMs, easing: sp.fn });
   * ```
   *
   * Example 2 (reusing `sp.fn` inside `keyframes()` or `sequence()`):
   * ```js
   * var snappy = lume.anim.easingSpring({ stiffness: 320, damping: 22, mass: 0.8 });
   * lume.anim.keyframes(node, 'translateY', [
   *   { offset: 0, value: 0 }, { offset: 1, value: -40 }
   * ], { durationMs: snappy.durationMs, easing: snappy.fn });
   * ``` */
  function easingSpring(opts?: SpringOptions): SpringEasing;
  /** `bg` uses a 24-bit `0xRRGGBB` integer; x/y/width/height/translate* use pixels; opacity uses 0..1. */
  type Attr = 'x' | 'y' | 'width' | 'height' | 'opacity' | 'bg' | 'translateX' | 'translateY';
  /** Starts a node/attribute animation and returns its completion token.
   * The four native easings with no extra options start from the rendered value when `from` is omitted.
   * New curves, delay, repeat, and alternate use one shared 16 ms JS timer and require explicit `from`.
   * `delayMs` waits 0..60000 ms before the first active tick; `repeat` adds 0..1000 whole plays.
   * `direction: 'alternate'` reverses every odd play; completion runs once after the last play.
   * A later animation on the same node and attr replaces the earlier one and suppresses its completion.
   * Every play lands exactly on its endpoint. Overshooting back/elastic values are allowed for x/y;
   * opacity is clamped to 0..1, width/height to at least zero, and RGB channels to 0..255.
   * `bg` interpolates R/G/B separately. With ON render interpolation enabled, JS-paced
   * intermediate SET_ATTR values may be interpolated again by the renderer. */
  function to(node: lume.ui.Node, options: {
    attr: Attr; from?: number; to: number; durationMs: number;
    easing?: Easing | EasingFn; delayMs?: number; repeat?: number; direction?: 'normal' | 'alternate';
    onComplete?: () => void;
  }): number;
  /** Immediately cancels one node/attribute animation; its onComplete will not run. */
  function cancel(node: lume.ui.Node, attr: Attr): void;
  /** One keyframe: `offset` in 0..1, `value` in the attribute's units. */
  interface Keyframe {
    offset: number;
    value: number;
  }
  /** Animates one attribute through 2+ keyframes in a single `durationMs`.
   * Offsets must be finite and strictly increasing within 0..1; non-arrays,
   * fewer than two frames, non-monotonic or out-of-range offsets throw.
   * `options` matches `to()`: `delayMs`, `repeat`, `direction` and `onComplete`
   * behave identically and share the same single 16 ms interval (no new timer).
   * Global progress picks the segment `frames[i].offset <= p <= frames[i+1].offset`
   * and interpolates its local `t` with `easing` (per-segment, like CSS keyframe
   * `animation-timing-function`), so repeating/alternating plays reuse one list.
   * If the first offset > 0, `from` fills the 0..first segment; without `from`
   * the first frame's value is held. If the last offset < 1 its value is held
   * to the end. `bg` interpolates R/G/B channels separately from 0xRRGGBB
   * values; opacity uses 0..1 values (out-of-range frames are allowed and
   * clamped to 0..1), width/height clamp to >= 0, x/y/translate* may overshoot.
   * `cancel()` is equivalent to `lume.anim.cancel(node, attr)` and suppresses
   * `onComplete`. The returned `token` is the same soft-animation token used by
   * `to()` (tracked until completion or cancellation); a later animation on the
   * same node/attr replaces this one and suppresses its completion. */
  function keyframes(node: lume.ui.Node, attr: Attr, frames: Keyframe[], options: {
    durationMs: number; easing?: Easing | EasingFn; from?: number; delayMs?: number;
    repeat?: number; direction?: 'normal' | 'alternate'; onComplete?: () => void;
  }): { cancel(): void; token: number };
  /** One step of a `sequence()`; same as `to()` options without `onComplete`. */
  interface Step {
    node: lume.ui.Node; attr: Attr; from?: number; to: number; durationMs: number;
    easing?: Easing | EasingFn; delayMs?: number; repeat?: number; direction?: 'normal' | 'alternate';
  }
  /** Runs steps in order; each starts when the previous one completes.
   * `onComplete` runs once after the last step; the returned `cancel()` stops the
   * running step and suppresses the remaining ones (no completion runs). If a step
   * is cancelled externally the chain stops because its completion never fires.
   * Does not create any additional interval -- each step uses `to()`. */
  function sequence(steps: Step[], options?: {
    onStep?: (index: number) => void;
    onComplete?: () => void;
  }): { cancel(): void };
  /** Launches one animation per node, each offset by `i * eachMs` (default 40 ms).
   * `makeStep(node, index)` returns the `to()` options; its `delayMs` is added on
   * top of the stagger offset. `onComplete` runs once after every node finishes;
   * `cancel()` cancels all and drops the remaining count. Keyed by node+attr like `to()`.
   * An empty array calls `onComplete` immediately. */
  function stagger(nodes: lume.ui.Node[],
    makeStep: (node: lume.ui.Node, index: number) => Omit<Step, 'node'>,
    options?: { eachMs?: number; onComplete?: () => void }): { cancel(): void };
}

/** ON renderer only. Explicit opt-in; every app reset restores 0 ms. */
declare namespace lume.render {
  /** Interpolate subsequent numeric x/y/width/height/opacity targets over ms.
   * 0 disables interpolation; 1..1000 enables 16 ms render pacing. */
  function interpolation(ms: number): void;
}

declare namespace lume.theme {
  interface Theme {
    /** Named colors used by Style.background and Style.borderColor. */
    colors?: Record<string, `#${string}`>;
    /** Optional component-level tokens: component -> token name -> `#RRGGBB` or finite number.
     * Two levels only (a token value may not be an object or array); token names may contain
     * dots, so `button: {'primary.bg': '#40D8B0'}` yields the path `button.primary.bg`.
     * These tokens share one flat lookup table with `colors` (a `colors` key wins on a path
     * collision) and can be read with `token()` or used as named style values. */
    components?: Record<string, Record<string, `#${string}` | number>>;
    /** Default borderRadius for styles without an explicit borderRadius. */
    radius?: number;
    /** With runtime/shell.js imported: default View padding and gap in px when omitted; explicit values win. */
    spacing?: number;
    /** Multiplies fontSize before selecting a bundled font face. */
    fontScale?: number;
  }
  /** Replaces the whole theme (no merge) and repaints styles that read its named colors.
   * Omitted keys are reset: `set({colors:{}})` clears all colors. Use `extend()` to derive
   * a partial variant. `options.transitionMs` must be an integer 0..2000 (default 0).
   * With 0, themed colors are set immediately (legacy hard cut). With a positive value,
   * the engine crossfades color attrs `bg`, `textColor`, `borderColor` and `arcColor`
   * (24-bit `0xRRGGBB`, per-channel easing) on the shared animation scheduler; non-color
   * tokens such as radius and fontScale still change immediately. Query the last request
   * with `transition()`. */
  function set(theme: Theme, options?: { transitionMs?: number }): void;
  /** Returns an isolated deep copy of the current theme, including `components` when set. */
  function get(): Theme;
  /** Reads the current value of a token path: `token('card.bg')` resolves
   * `components.card.bg`, `token('text')` resolves `colors.text`. Returns `undefined` when
   * the path is unknown. Calling this inside a style effect subscribes that effect to
   * theme changes, just like a named style color. */
  function token(path: string): `#${string}` | number | undefined;
  /** Pure deep merge of `base` and `patch`; neither input is mutated and `set()` is NOT
   * called. Objects merge recursively, arrays replace wholesale, and `undefined` patch
   * values are ignored. Unlike `set()` (whole-theme replacement, where `colors:{}` clears
   * all colors), `extend(base, {colors:{}})` keeps every base color. Pass the result to
   * `set()` to install it, e.g. `lume.theme.set(lume.theme.extend(get(), {colors:{text:'#FFFFFF'}}))`. */
  function extend(base: Theme, patch: Theme): Theme;
  /** Returns `{transitionMs}` for the last `set()`: 0 means an immediate hard cut,
   * a positive value is the duration used for the engine-side color crossfade. */
  function transition(): { transitionMs: number };
}

declare namespace lume.system {
  function log(msg: string): void;
  /** Emits a firmware warning log. */
  function warn(msg: string): void;
  /** 20ms engine drain tick, with skipped missed periods; callbacks run on the engine task. */
  function setInterval(cb: () => void, ms: number): number;
  function setTimeout(cb: () => void, ms: number): number;
  function clearInterval(id: number): void;
  function clearTimeout(id: number): void;
  /**
   * r177: read-only board identifier -- the compile-time board name selected
   * by Kconfig `LUME_BOARD` (for example
   * "waveshare_esp32_s3_touch_amoled_2_16"). It is read from the lume-board-hal
   * registry via lume_board_get()->board_id: the real name after lume-board
   * registers at boot, or the honest "generic" stub id before registration.
   * The value domain is exactly the compiled board-name macro. There is no
   * setter and no API to select or switch a board from JS. On the host test
   * runner this is "host-stub" (harnesses may inject another string via
   * options.board); in the browser playground stub it is "browser-stub".
   * Compile-time / host evidence only; not verified on real hardware.
   */
  const board: string;
  /**
   * r128: wall-clock Unix time in MILLISECONDS (same unit as Date.now()).
   * QuickJS's Date.now() reads gettimeofday() too, so a successful setTimeNtp()
   * corrects it without extra work. Before any sync this returns the genuine
   * value counted from 1970 (a small number near zero), NOT a fabricated
   * plausible epoch -- treat small values as "clock not set" on a cold boot.
   */
  function time(): number;
  /**
   * r128: bounded, synchronous SNTP one-shot. `server` defaults to
   * "pool.ntp.org" (pass "ntp.aliyun.com" on CN networks); max 127 chars.
   * `timeoutMs` defaults to 10000 ms and is capped at 30000 ms; 0 falls back
   * to the default and a negative value throws a RangeError. A non-string
   * server throws a TypeError.
   *
   * Returns 0 on success (settimeofday() already applied, so Date.now() and
   * time() become correct), -1 for an invalid server, -2 for an SNTP
   * init/transport/timeout failure, or -3 when WiFi has no usable IPv4.
   * Idempotent: repeated calls tear down prior SNTP state and re-sync.
   *
   * BLOCKING: holds the engine task for up to `timeoutMs` -- touch, hot
   * reload and UI refresh stall meanwhile (same contract as net.httpGet).
   * Real on-device SNTP exchange is deferred to board bring-up.
   */
  function setTimeNtp(server?: string, timeoutMs?: number): number;
  /**
   * r141: reboot the SoC through esp_restart(). NEVER RETURNS -- the JS task is
   * killed mid-call, so any JS state not already persisted is lost. Takes no
   * arguments; passing any throws a TypeError. One ASCII firmware log line
   * (`lume.system: reboot requested`) is emitted immediately before restart.
   *
   * Persistence / state semantics across the restart:
   *   - LittleFS is journaled, so committed writes survive, but an OPEN write
   *     handle is severed and its buffered bytes are NOT guaranteed flushed.
   *     Close/flushed writes before calling reboot().
   *   - WiFi / SNTP state is not preserved; it is rebuilt by the app after the
   *     next boot (call setTimeNtp() again if wall-clock sync is needed).
   *   - KV (NVS) writes are durable; see lume.storage.kv.
   *
   * The C native returns `undefined` only as an unreachable formality; the
   * type is `never` to reflect that control flow never resumes here.
   */
  function reboot(): never;
}

declare namespace lume.power {
  /** Blocks until a GPIO11 touch wake; 0 success, -1 WiFi started, -2 INT held low, -3 driver error. */
  function sleepNow(): number;
  /** Idempotent once JS is executing; external touch wakes the sleeping CPU. */
  function wake(): number;
  /** Called after panel wake and redraw scheduling; returns an unregister function. */
  function onWake(cb: () => void): () => void;
}

declare namespace lume.app {
  /** Hooks run in registration order; each returns an idempotent unregister function. */
  function onStart(cb: () => void): () => void;
  function onPause(cb: () => void): () => void;
  function onResume(cb: () => void): () => void;
  /** Returning true handles BACK; false invokes the single-app default. */
  function onBack(cb: () => boolean): () => void;
}

/**
 * GPIO + PWM (LEDC) bindings (M2).
 * Every function returns a status NUMBER: 0 = success, negative = error code
 * (lume_gpio.h: -1 invalid/out-of-range arg, -2 ESP-IDF driver failure,
 * -3 pin/channel state conflict). read() returns the 0/1 level on success.
 * Semantic failures are logged via ESP_LOGW and returned as the negative
 * status; they never abort. Calling with too few arguments throws a
 * TypeError (a QuickJS contract: JS_EXCEPTION always implies a pending
 * exception), and passing non-numeric arguments raises the JS_ToInt32
 * conversion error.
 * Channel range is 0..LEDC_TIMER_MAX-1 (0..3 on ESP32-S3); one timer per
 * channel, so each channel has an independent frequency. pwmFree releases
 * the pin + channel; re-attaching a bound channel resets the old pad.
 */
declare namespace lume.gpio {
  /** mode: 0=INPUT 1=OUTPUT 2=OUTPUT_OD; pull: 0=none 1=up 2=down.
    * rejected (-3) while the pin is PWM-attached; pwmFree first. */
  function setPin(pin: number, mode: number, pull: number): number;
  /** level: 0 or 1. */
  function write(pin: number, level: number): number;
  /** returns the pin level (0/1), or a negative error code. */
  function read(pin: number): number;
  function toggle(pin: number): number;
  /** dutyPct 0..100, 8-bit resolution, LEDC low-speed channel.
    * re-attaching a channel resets the pad it previously drove. */
  function pwmAttach(pin: number, freqHz: number, dutyPct: number, channel: number): number;
  /** change duty of an already-attached pin (usable inside signal/effect). */
  function pwmDuty(pin: number, dutyPct: number): number;
  /** release a PWM pin + channel (stops output, resets the pad). */
  function pwmFree(pin: number): number;
}

/**
 * ADC1 oneshot bindings (M2), ESP32-S3.
 * Every function returns a status NUMBER: 0 = success, negative = error code
 * (lume_adc.h: -1 invalid/out-of-range arg, -2 ESP-IDF adc driver / calibration
 * failure, -3 pin not configured or calibration unavailable). readRaw() /
 * readMv() return a NON-NEGATIVE measurement on success (12-bit raw 0..4095 /
 * calibrated mV); negative values are the error codes. Semantic failures are
 * logged via ESP_LOGW and returned as the negative status; they never abort.
 * Calling with too few arguments throws a TypeError (a QuickJS contract:
 * JS_EXCEPTION always implies a pending exception), and passing non-numeric
 * arguments raises the JS_ToInt32 conversion error.
 *
 * Valid pins are the ADC1-samplable GPIOs 1..10 (hardcoded from the ESP32-S3
 * soc map); ADC2 GPIOs and board-specific dividers are out of scope. Each pin
 * is an independent channel, so there are no cross-pin conflicts: re-running
 * config() on a configured pin is last-wins (rebuilds the channel + calibration
 * for the new atten); free() releases the pin's calibration handle.
 *
 * atten (0..3) selects the input attenuation, which sets the measurable
 * voltage range: 0 = ADC_ATTEN_DB_0, 1 = ADC_ATTEN_DB_2_5, 2 = ADC_ATTEN_DB_6,
 * 3 = ADC_ATTEN_DB_12. Higher attenuation widens the range at the cost of
 * resolution/accuracy near the low end.
 *
 * readMv() returns curve-fitting-calibrated millivolts (ESP32-S3's only
 * compiled calibration scheme), NOT a raw-to-linear estimate. Accuracy is
 * bounded by the chip's eFuse calibration data and the chosen atten; absolute
 * voltage precision is deferred to board-level verification. If eFuse
 * calibration bits are absent, config() still succeeds and readRaw() works,
 * but readMv() returns -3 (calibration unavailable) rather than an
 * uncalibrated guess.
 */
declare namespace lume.adc {
  /** configure an ADC1 pin (GPIO 1..10) with atten 0..3; last-wins on repeat. */
  function config(pin: number, atten: number): number;
  /** raw 12-bit sample (0..4095), or a negative error code. */
  function readRaw(pin: number): number;
  /** calibrated mV, or a negative error code (-3 if calibration unavailable). */
  function readMv(pin: number): number;
  /** release the pin's calibration handle (keeps the shared ADC1 unit). */
  function free(pin: number): number;
}

/**
 * AXP2101 PMIC bindings (M2): battery telemetry, USB/charge status and power
 * off. NO-ARGUMENT API. Every function returns a status NUMBER: 0 = success,
 * negative = error code (lume_pmic_hw.h: -1 reserved / unused here, -2
 * ESP-IDF i2c_master driver failure, -3 PMIC not detected or required source
 * absent). Semantic failures are logged via ESP_LOGW and returned as the
 * negative status; they never abort. All functions take no arguments, so the
 * "too few arguments -> TypeError" path used by lume.gpio/lume.adc never
 * triggers here.
 *
 * The six telemetry/status reads return a NON-NEGATIVE measurement on success;
 * negative values are the error codes. powerOff() returns the status itself
 * (0 = the shutdown bit was written).
 *
 * NO BOARD: lume_pmic_hw_init() (run from the engine's binding registrar on
 * every fresh runtime) cannot confirm AXP2101 CHIP_ID 0x4A @ reg 0x03, so the
 * device handle stays NULL and ALL of battVoltageMv / battPercent /
 * vbusVoltageMv / usbConnected / chargingStatus / dieTempRaw / powerOff return
 * -3. Init failure is non-fatal (WARN only) and retries on the next runtime
 * reset; only a successful init latches. Battery voltage/percent additionally
 * return -3 when no battery is connected (STATUS1 bit3 clear); vbusVoltageMv
 * returns -3 when VBUS is not in (STATUS1 bit5 VBUS_GOOD clear or STATUS2
 * bit3 VINDPM set).
 *
 * Register facts are verified against XPowersLib (see lume_pmic_hw.c head
 * comment for the file:line table). Note the verified correction: VBUS in is
 * STATUS1 bit5 + !STATUS2 bit3, NOT STATUS1 bit4 (which is BATFET state).
 *
 * Charging parameters (voltages, currents, target voltage, fuel-gauge config)
 * are NEVER written — only measurement-channel enables at init and the single
 * shutdown bit in powerOff(). Reboot is exposed as `lume.system.reboot()`
 * (r141); powerOff() remains the only register write in this namespace.
 */
declare namespace lume.pmic {
  /** battery voltage in mV (H5L8 of REG 34h/35h, 1 mV/LSB), or -3 / negative error. */
  function battVoltageMv(): number;
  /** fuel-gauge battery percentage (raw REG A4h byte, 0..100 in practice), or -3 / negative error. */
  function battPercent(): number;
  /** VBUS voltage in mV (H6L8 of REG 38h/39h), or -3 when VBUS not in / negative error. */
  function vbusVoltageMv(): number;
  /** 1 = VBUS in, 0 = not in, negative = error. */
  function usbConnected(): number;
  /** charger status = STATUS2[2:0]: 0 tri_charge, 1 pre_charge, 2 CC,
    * 3 CV, 4 charge done, 5 not charging, 6..7 reserved; negative = error.
    * 0 is a VALID state here, not the OK status — test < 0 for errors. */
  function chargingStatus(): number;
  /** internal die-temperature ADC raw 14-bit sample (H6L8 of REG 3Ch/3Dh),
    * or negative error. Returned RAW: degC = 22 + (7274 - raw)/20 per
    * XPowersLib XPOWERS_AXP2101_CONVERSION (AXP2101Constants.h:241) — the
    * linear fit is left to JS because absolute accuracy needs board
    * verification (see docs/KNOWN-SIMPLIFICATIONS.md). */
  function dieTempRaw(): number;
  /** HIGH-RISK: set COMMON_CONFIG (10h) bit0 = soft PWROFF. The PMIC powers
    * off shortly after; returns 0 once written, or a negative error. This is
    * the ONLY register write and no charging parameters are touched. */
  function powerOff(): number;
}

/**
 * QMI8658 accelerometer + gyroscope bindings (M2 / r9). POLLED-ONLY this
 * round: lume_pins.h defines no IMU INT pin and the Waveshare official example
 * for this board polls getDataReady(), so there is no interrupt/event path.
 *
 * read() returns an OBJECT (unlike the int-status lume.gpio/adc/pmic APIs):
 *   {ax, ay, az}  m/s^2  (linear acceleration incl. gravity: ~9.81 on +Z at
 *                         rest; g -> m/s^2 with the standard 9.80665)
 *   {gx, gy, gz}  deg/s  (angular rate, the sensor's native dps unit)
 * The raw->physical scaling is done in NATIVE C (lume-imu), not JS. Config
 * mirrors the Waveshare SensorQMI8658 GetDataExample: accel +/-4g @ the
 * ACC_ODR_1000Hz setting (896.8 Hz effective in 6DOF mode),
 * gyro +/-64dps @ 896.8Hz, both LPFs on.
 *
 * On failure (no board, QMI8658 not detected, I2C error) read() returns null;
 * the native layer logs an ESP_LOGW. Semantic failures never abort/throw.
 * read() is deliberately NOT gated on the STATUS0 "new data since last read"
 * bits, so back-to-back reads always return the latest sample.
 *
 * NO BOARD: lume_imu_hw_init() (run from the engine's binding registrar on
 * every fresh runtime) cannot confirm WHO_AM_I, so read() returns null and
 * onMotion() returns -4. Init failure is non-fatal (WARN only) and retries on
 * the next runtime reset; only a successful init latches (r8 lume-pmic policy).
 *
 * onMotion(cb) is present for API-shape completeness but UNSUPPORTED this
 * round: it ALWAYS returns -4 (LUME_IMU_ERR_NO_INT) and never fires cb. The
 * schematic routes QMI_INT1 -> GPIO17 / QMI_INT2 -> GPIO21, but lume_pins.h
 * has no board-level IMU INT definition and the INT path cannot be validated
 * without a board -- deferred to the main controller's on-board round.
 * See docs/KNOWN-SIMPLIFICATIONS.md (r9 section).
 *
 * WHO_AM_I: the bundled Waveshare QMI8658A datasheet + SensorQMI8658 driver
 * say 0x05; the QMI8658C used on other Waveshare boards says 0xFD (the value
 * in the brief). init ACCEPTS BOTH (a single 0xFD check would fail on an
 * A-die board); the two variants share this register map. The detected ID is
 * logged at init.
 */
declare namespace lume.imu {
  interface ImuSample {
    /** linear acceleration in m/s^2 (gravity included). */
    ax: number; ay: number; az: number;
    /** angular rate in deg/s. */
    gx: number; gy: number; gz: number;
  }
  /** latest 6-axis sample, or null on no board / IMU not initialised / I2C error. */
  function read(): ImuSample | null;
  /** UNSUPPORTED (polled-only): always returns -4, cb is never called. */
  function onMotion(cb: () => void): number;
}

/**
 * NVS-backed persistent key-value store (M2 / r10).
 * Natives self-register under lume.storage.kv, so the prelude is unchanged.
 *
 * Status contract (returned as a NUMBER): 0 = success, negative = error code
 * (lume_kv.h: -1 invalid key/value, -2 ESP-IDF nvs_* driver failure, -3 NVS
 * not available). Semantic failures are logged via ESP_LOGW and returned as
 * the negative status; they never abort or throw. Calling with too few
 * arguments throws a TypeError (a QuickJS contract: JS_EXCEPTION always
 * implies a pending exception).
 *
 * DEGRADATION: nvs_flash_init() failure (e.g. the partition table has no NVS
 * partition) is NON-FATAL and makes ALL five APIs return -3. Init is
 * idempotent across hot-reload runtime resets and retries on failure. No
 * board is needed: NVS lives in main flash, so unlike lume.pmic/lume.imu
 * there is no "no board" path.
 *
 * Keys: NVS keys are at most 15 characters (NVS_KEY_NAME_MAX_SIZE 16 incl.
 * the NUL); empty or longer keys return -1. A single FIXED default namespace
 * "lume" is used (NVS namespace names are also <= 15 chars); namespace is not
 * JS-specifiable this round -- see docs/KNOWN-SIMPLIFICATIONS.md (r10).
 *
 * Values: one distinct NVS type per JS type so get() can reconstruct it --
 *   string      -> nvs_set_str  -> NVS_TYPE_STR
 *   number(int) -> nvs_set_i32  -> NVS_TYPE_I32   (JS_ToInt32 truncation/wrap)
 *   boolean     -> nvs_set_u8   -> NVS_TYPE_U8
 *   ArrayBuffer -> nvs_set_blob -> NVS_TYPE_BLOB  (small binary blob)
 * set() overwriting a key with a different type is handled by NVS. get()
 * recovers the type with nvs_find_key(). Strings/values are capped at < 4000
 * bytes (a string of 3999 B + NUL = the NVS single-page string limit; a blob
 * ~one NVS page in the 24 KB partition). Zero-length blobs, embedded-NUL
 * strings and unsupported value types (e.g. null/objects) return -1.
 * remove() of a missing key is idempotent (0); every write is nvs_commit()-ed
 * so values survive a power cycle (real power-cycle persistence is verified
 * by the main controller's on-board round, not here).
 *
 * NOTE the get()/keys() return unions: on failure they return a NEGATIVE
 * NUMBER (the error code) rather than a value/array. A stored number can
 * also be negative (-1/-2/-3 are legal stored values), so a negative result
 * from get() is AMBIGUOUS when NVS is available -- it is either a stored
 * number or an error code, and callers cannot reliably tell them apart.
 * Treat this as a known tradeoff (see docs/KNOWN-SIMPLIFICATIONS.md r10);
 * do NOT use `r < 0` as an error discriminator for get(). keys() has no
 * ambiguity: use `Array.isArray(r)` to detect failure there.
 */
declare namespace lume.storage.kv {
  /** string | number(int) | boolean | ArrayBuffer (small blob). */
  type KvValue = string | number | boolean | ArrayBuffer;
  /** persist a value; 0 on success, negative error code on failure. */
  function set(key: string, value: KvValue): number;
  /** the stored value (type preserved), null if the key is absent, or a
    * negative error code (as a number) on failure. */
  function get(key: string): KvValue | null | number;
  /** erase one key (idempotent: a missing key is 0); 0 or negative error. */
  function remove(key: string): number;
  /** all keys in the namespace; string[] (empty when none) or a negative
    * error code (as a number) on failure. */
  function keys(): string[] | number;
  /** erase ALL keys in the namespace; 0 or negative error. */
  function clear(): number;
}

/**
 * Typed preference layer over lume.storage.kv (r343). Pure JS wrapper
 * bundled via runtime/shell.js (no C / firmware changes). All operations are
 * synchronous (NVS writes commit immediately via lume.storage.kv) and never
 * throw: read failures, missing keys, invalid keys, and corrupt/type-mismatched
 * payloads degrade to `fallback`; write/remove failures return a negative error
 * code (-1 invalid key/value/serialization, -2 driver/kv error, -3 kv unavailable).
 *
 * Key namespace: every key is stored under the internal prefix `p:` so prefs
 * entries never collide with raw lume.storage.kv keys. Because NVS caps full
 * keys at 15 bytes (LUME_KV_KEY_MAX), user keys must be non-empty UTF-8 strings
 * of at most 13 bytes with no embedded NUL. `keys()` strips the `p:` prefix and
 * returns a lexicographically sorted string[].
 *
 * Encoding: strings are stored verbatim, finite numbers as String(n), booleans
 * as "1"/"0" (reads also accept "true"/"false"), and JSON via JSON.stringify.
 * Do not store values >= 4000 bytes (NVS single-page value cap).
 */
declare namespace lume.storage.prefs {
  /** Synchronous string read; degrades to fallback on missing/invalid/error; keep values < 4000 bytes. */
  function getString(key: string, fallback: string): string;
  /** Synchronous finite-number read from String(n) encoding; non-finite or corrupt returns fallback. */
  function getNumber(key: string, fallback: number): number;
  /** Synchronous boolean read; accepts only "1"/"0" and "true"/"false", otherwise returns fallback. */
  function getBool(key: string, fallback: boolean): boolean;
  /** Synchronous string write under prefix "p:"; 0 or negative error; do not store values >= 4000 bytes. */
  function setString(key: string, value: string): number;
  /** Synchronous finite-number write encoded as String(n); rejects NaN/Infinity with -1; < 4000 bytes. */
  function setNumber(key: string, value: number): number;
  /** Synchronous boolean write encoded as "1"/"0" under prefix "p:"; 0 or negative error. */
  function setBool(key: string, value: boolean): number;
  /** Synchronous JSON read with type check (objects non-null, arrays Array); parse/type failure returns fallback. */
  function getJSON<T>(key: string, fallback: T): T;
  /** Synchronous JSON.stringify write under prefix "p:"; serialization failure or >= 4000 bytes returns -1. */
  function setJSON(key: string, value: unknown): number;
  /** Synchronous idempotent delete under prefix "p:"; 0 (including missing key) or negative error. */
  function remove(key: string): number;
  /** Synchronous lexicographically sorted pref keys with "p:" stripped; optional prefix filter; [] on error. */
  function keys(prefix?: string): string[];
}

/** LittleFS storage partition (M2 / r12). Paths are root-relative and may
 * start with '/'. Empty, '.', '..', repeated slash, trailing slash, embedded
 * NUL, and paths longer than 240 bytes are rejected with -1. No automatic
 * parent-directory creation; mkdir creates one level. Files are limited to
 * 64 KiB per read. write/append accept UTF-8 strings or ArrayBuffers.
 * read decodes UTF-8 text (invalid sequences use QuickJS replacement decoding);
 * readBinary returns exact bytes. Missing file on read/list is -2; remove of
 * a missing path is 0. All semantic failures return -1 invalid argument,
 * -2 filesystem/IO failure, or -3 unmounted. Too few arguments throw
 * TypeError; runtime allocation failures propagate a JS exception.
 * Mount failure is nonfatal; mounted() reports readiness. First mount may
 * format an unmountable partition, destroying any previous contents there.
 */
declare namespace lume.storage.Fs {
  function mounted(): boolean;
  function write(path: string, data: string | ArrayBuffer): number;
  function append(path: string, data: string | ArrayBuffer): number;
  function read(path: string): string | number;
  function readBinary(path: string): ArrayBuffer | number;
  function remove(path: string): number;
  function mkdir(path: string): number;
  function list(dirPath: string): string[] | number;
  function exists(path: string): boolean | number;
}

/** TF/microSD card over SPI (r125). Paths are root-relative and may
 * start with '/'. Path rules mirror lume.storage.Fs: empty, '.', '..',
 * repeated slash, embedded NUL, and paths longer than 240 bytes are
 * rejected with -1; a trailing '/' is normalized. No automatic
 * parent-directory creation; mkdir creates one level. Files are limited
 * to 64 KiB per read. write/append accept UTF-8 strings or ArrayBuffers.
 * read decodes UTF-8 text; readBinary returns exact bytes. Missing file
 * on read/list is -2; remove of a missing path is 0. All semantic
 * failures return -1 invalid argument, -2 card/IO failure, -3 card not
 * mounted (also every call when the board has no TF slot or no card is
 * inserted), or -4 detect() with no CD pin on this board. Too few
 * arguments throw TypeError; runtime allocation failures propagate a
 * JS exception.
 *
 * The mount is lazy (first Sd call), one-shot per boot, nonfatal, and
 * NEVER formats the card: a card that fails to mount leaves every API
 * returning -3 until reboot, and contents are never destroyed (opposite
 * of Fs, whose first mount may format the internal partition). No board
 * profile currently defines a CD pin, so detect() returns -4;
 * mounted() reflects the mount result.
 */
/** r173 companion file metadata returned by LUMC FLS over USB or HMAC OTA.
 * The transfer channel is separate from the JS Fs/Sd APIs and does not change
 * their 64 KiB read limit. */
interface LumeCompanionFileEntry {
  name: string;
  size: number;
  dir: boolean;
}

declare namespace lume.storage.Sd {
  /** true once the card VFS is mounted; false after a failed or not-yet
   * attempted mount. The first call triggers the mount attempt. */
  function mounted(): boolean;
  /** Card-detect pin state (1 = present, 0 = absent), or -4 when this
   * board has no CD pin. Independent of the mount state. */
  function detect(): number;
  /** Card capacity and free bytes, or a negative error code (as a
   * number) on failure. Exact integers (FAT32 max 2 TiB << 2^53). */
  function statvfs(): { total: number; free: number } | number;
  function write(path: string, data: string | ArrayBuffer): number;
  function append(path: string, data: string | ArrayBuffer): number;
  function read(path: string): string | number;
  function readBinary(path: string): ArrayBuffer | number;
  function remove(path: string): number;
  function mkdir(path: string): number;
  function list(dirPath: string): string[] | number;
  function exists(path: string): boolean | number;
}

/**
 * Multi-app store + single-live-app switching (r30).
 *
 * Layout on the LittleFS "storage" partition:
 *   /apps/<id>/app.js     bundled source (installed by `lume deploy`)
 *   /apps/<id>/meta.json  one-line JSON: {"label","icon","color"}
 *   /apps/.current        app started on the next boot ("" = built-in home)
 *
 * Ids are 1..31 chars of [A-Za-z0-9._-] and must not start with '.'.
 *
 * ONLY ONE APP IS ALIVE AT A TIME. launch()/home() do not run code in the
 * current context: they ask the engine to recycle the whole QuickJS runtime
 * and evaluate the target source in a fresh one (the hot-reload chain). The
 * call returns before that happens, so nothing after it in the caller runs.
 *
 * Return codes: 0 = success, -1 bad id / queue full / switch refused, -2
 * filesystem failure, -3 filesystem unavailable, -4 app not found, -6 refused
 * because that app is the one currently running. list() returns an array of
 * ids (ascending), meta() returns the raw JSON text. Launching is refused for
 * an id with no app.js.
 */
declare namespace lume.apps {
  function list(): string[] | number;
  function meta(id: string): string | number;
  function current(): string | number;
  /** Pin an installed app for every boot; "" clears the pin. Returns 0 or a
   * negative error. A pinned app wins over the last launched app (.current).
   * launch() still switches runtime and records .current; home() only clears
   * .current. Without a pin, boot uses .current or the built-in home grid. */
  function setBoot(id: string): number;
  function launch(id: string): number;
  function home(): number;
  function remove(id: string): number;
  function mounted(): boolean;
  /** Installed apps with meta.json merged; used by the launcher and lume_home_js. */
  function entries(): {
    id: string; label: string; icon: string; color: string;
  }[];
}

/**
 * WiFi station + basic HTTP client bindings (M2 / r11). Station-only,
 * WPA2-PSK only, http:// this round; smartconfig / softAP / BLE coexistence /
 * WPA3-Enterprise are NOT exposed. Natives self-register under lume.net and
 * lume.net.http (prelude unchanged).
 *
 * Status contract (returned as a NUMBER for the int-style APIs), mirrors
 * lume.storage.kv (r10) / lume.pmic: 0 = success, negative = error code
 * (lume_net.h: -1 invalid ssid/password/url/options, -2 ESP-IDF wifi/netif/
 * event/http_client driver failure, -3 WiFi not initialized / not connected
 * with an IP -- the UNIFORM degradation path). Semantic failures are logged
 * via ESP_LOGW and returned as the negative status; they never abort or throw.
 * Calling with too few arguments throws a TypeError (QuickJS contract).
 *
 * DEGRADATION: lume_net_init() runs from register_bindings() on every fresh
 * runtime; it is idempotent (a successful init latches for the process
 * lifetime, a failed init does NOT latch and retries on the next runtime reset)
 * and non-fatal. With a missing NVS partition / failed WiFi init, EVERY net
 * API (except init) returns -3 and never crashes. httpGet additionally needs
 * state GOT_IP (a usable IPv4), else -3.
 *
 * Credentials (password) are NEVER logged; the url is never logged either
 * (query strings may carry secrets). SSID <= 32 bytes, password 8..63 bytes
 * (WPA2-PSK), embedded NUL rejected with -1.
 *
 * THREAD NOTE (verified against ESP-IDF v5.5.5 source): WIFI_EVENT/IP_EVENT
 * handlers run on the dedicated "sys_evt" task (core 0), NOT the engine task
 * (core 1); the shared connection state is guarded by a portMUX spinlock
 * critical section. httpGet is SYNCHRONOUS and blocks the engine task for up
 * to timeoutMs (hot-reload/touch events stall meanwhile) -- an async/callback
 * version is a LATER round (docs/KNOWN-SIMPLIFICATIONS.md r11).
 *
 * Real WiFi association / HTTP transfer is NOT verified this round (compile +
 * size + ESP-IDF API self-check only); on-board acceptance is deferred to the
 * main controller's board round.
 */
declare namespace lume.net {
  namespace ws {
    interface Connection {
      /** String sends a text frame; ArrayBuffer sends a binary frame. */
      send(data: string | ArrayBuffer): number;
      close(): number;
    }
    interface Options {
      headers?: Record<string, string>;
      onOpen?: (connection: Connection) => void;
      onMessage?: (data: string | ArrayBuffer) => void;
      onClose?: () => void;
      onError?: (error: number) => void;
    }
    /** Starts a client connection. Callback receives (null, handle) on open or
     * (negative error, null) on failure; callbacks run on the engine task.
     * At most two connections and 64 KiB per incoming message. */
    function connect(url: string, options?: Options, cb?: (error: number | null, handle: Connection | null) => void): Promise<Connection> | void;
  }
  /** status().state enum values, also exposed as lume.net.DISCONNECTED etc. */
  const DISCONNECTED: 0;
  const CONNECTING: 1;
  const CONNECTED: 2;   /* associated, DHCP pending (no IP yet) */
  const GOT_IP: 3;      /* has an IPv4 address, usable for httpGet */
  type NetState = 0 | 1 | 2 | 3;

  interface NetStatus {
    state: NetState;
    /** dotted IPv4 string, or null when the station has no IP yet. */
    ip: string | null;
  }

  type HttpBody = string | ArrayBuffer;
  interface HttpGetOptions {
    /** network timeout in ms; <=0 -> 5000, clamped to 30000. */
    timeoutMs?: number;
    /** 'text' (default) -> string body; 'arraybuffer' -> ArrayBuffer body. */
    /**
     * 'text' (default) or 'arraybuffer'. Unknown string values fall back to
     * text at runtime (string-compare based coercion).
     */
    responseType?: 'text' | 'arraybuffer';
  }
  interface HttpResponse {
    /** HTTP status code (200/404/...). A 404 is a SUCCESS result, not an error. */
    status: number;
    /** response body; string by default, ArrayBuffer when requested. Capped
      * at 32 KB; if longer, `truncated` is true and body is truncated. */
    body: HttpBody;
    /** Content-Length from the server (may be -1 / larger than body). */
    contentLength: number;
    /** true when the body exceeded the 32 KB native cap. */
    truncated: boolean;
  }

  /** One-time WiFi station setup (idempotent, latches on success). 0 or -2/-3. */
  function init(): number;
  /** Tear down the station and allow a later re-init. 0 or -3 when not up. */
  function deinit(): number;
  /** Non-blocking WPA2-PSK connect. Returns 0 immediately; poll status() for
    * DISCONNECTED -> CONNECTING -> CONNECTED -> GOT_IP. 0 or negative error. */
  function connect(ssid: string, password: string): number;
  /** Disconnect (non-blocking; the DISCONNECTED event clears state/IP). */
  function disconnect(): number;
  /** Snapshot state + IP; negative error code (number) when WiFi is not up. */
  function status(): NetStatus | number;

  /** r26/r96: local snapshot of the WiFi-OTA push channel (no network probe).
   * `token` is the 32-hex HMAC key also printed on the serial log; it is never
   * sent over the WiFi channel. */
  interface OtaStatus {
    running: boolean;       /* TCP listener currently bound */
    wifiReady: boolean;      /* station has a usable IPv4 */
    tokenReady: boolean;     /* a token is available */
    hmac: boolean;           /* r96: HMAC-SHA256 challenge-response active */
    port: number;            /* configured TCP port (default 8765) */
    token: string;           /* 32 lowercase hex chars */
  }
  function otaStatus(): OtaStatus;
  /** Synchronous oneshot HTTP GET, primary shape. Object on a completed
    * transfer, negative error code (number) on failure / WiFi down. */
  function httpGet(url: string, options?: HttpGetOptions): HttpResponse | number;
  interface HttpRequestOptions {
    url: string;
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string | ArrayBuffer;
    /** Defaults to 30 seconds; capped at 120 seconds. */
    timeoutMs?: number;
    /** PEM CA certificate. Overrides the built-in trust bundle. */
    caPem?: string;
    /** Explicitly disable TLS server verification. Unsafe. Defaults to false. */
    httpsInsecure?: boolean;
  }
  /** Synchronous request. Response body is text, capped at 32 KiB.
   * -1 argument, -2 transport, -3 WiFi state, -5 timeout. */
  function httpRequest(options: HttpRequestOptions): HttpResponse | number;

  interface ScanResult {
    /** AP name, '' for a hidden AP. */
    ssid: string;
    /** signal strength in dBm (negative; closer to 0 = stronger). */
    rssi: number;
    /** wifi_auth_mode_t: 0 open, 1 WEP, 2 WPA_PSK, 3 WPA2_PSK,
      * 4 WPA/WPA2_PSK, ... only WPA2-PSK-class networks (>= 2) can be
      * joined with connect(). */
    auth: number;
  }

  /** Synchronous AP scan over all channels; BLOCKS the engine task for
    * ~1.5-3 s (same tradeoff as the synchronous httpGet). Returns an
    * array sorted by RSSI descending (possibly empty), or a negative
    * error code (number) when WiFi is not initialized or the driver
    * rejects the scan (e.g. during an ongoing association). */
  function scan(): ScanResult[] | number;

  /** Reserved `http` sub-namespace: get() is the SAME native as httpGet(). */
  namespace http {
    function get(url: string, options?: HttpGetOptions): HttpResponse | number;
  }

  /**
   * r71: tiny LAN web server. C owns HTTP + sockets; the running JS app owns
   * EVERY route and page body via on(), so the UI hot-updates with the app.
   *
   * OFF by default: start({token}) is explicit, binds only when WiFi has an
   * IPv4, and is auto-stopped on every app switch / close / failed eval.
   * A request without a matching `?key=<token>` is rejected with 403 before
   * any JS handler runs. Paths are NEVER filesystem paths. Body <= 8 KiB,
   * at most 2 concurrent connections, HTTP/1.0 short connections only.
   *
   * Handlers are SYNCHRONOUS on the engine task and must return in a few ms:
   * light string building is fine, heavy work must be pushed to state/signal
   * and fetched by a later poll. See docs/hardware-api.md and
   * docs/KNOWN-SIMPLIFICATIONS.md (r71).
   */
  namespace web {
    interface StartOptions {
      /** TCP port 1024-65535; defaults to CONFIG_LUME_WEB_PORT (8080). */
      port?: number;
      /** REQUIRED URL-safe token; appended as ?key=<token> to url(). */
      token: string;
    }
    interface Request {
      method: string;
      /** Exact raw path (no decoding, no file-system interpretation). */
      path: string;
      /** URL-decoded query parameters. */
      query: Record<string, string>;
      /** UTF-8 request body, capped at 8 KiB. */
      body: string;
    }
    interface Response {
      status: number;
      headers?: Record<string, string>;
      body?: string | ArrayBuffer;
    }
    type Handler = (req: Request) => Response;
    /** 0 on success, or a negative error code: -1 argument, -2 no WiFi IP,
      * -3 already running, -4 out of memory. */
    function start(options: StartOptions): number;
    /** Stop the listener and close all connections. Returns 0. */
    function stop(): number;
    /** Register an exact (method, path) route; returns 0 or -1 on bad args.
      * Last registration for a key wins. Unmatched requests get 404; GET /
      * with no route shows a built-in welcome page listing registered routes. */
    function on(method: string, path: string, handler: Handler): number;
    /** "http://<ip>:<port>/?key=<token>" or null when stopped / no WiFi IP. */
    function url(): string | null;
  }
}

/** r96: WiFi OTA app-push channel (HMAC-SHA256 challenge-response).
 * The listener is auto-managed by the WiFi GOT_IP gate — there is deliberately
 * no start()/stop(): status() reflects whether it is currently bound. */
declare namespace lume.ota {
  /** Same snapshot as lume.net.otaStatus(), with `hmac: true`. */
  function status(): lume.net.OtaStatus;
  /** Replace the WiFi-OTA token (32 lowercase hex chars) and persist it to NVS.
   * Returns 0 on success, a negative error code otherwise. */
  function setToken(tokenHex: string): number;
}

/** Synchronous OpenAI-compatible chat completion. Blocks UI and touch. */
declare namespace lume.ai {
  interface Message { role: 'system' | 'user' | 'assistant'; content: string; }
  interface ChatOptions {
    messages: Message[];
    model?: string;       /* defaults to deepseek-flash */
    baseUrl?: string;     /* defaults to https://api.deepseek.com */
    maxTokens?: number;
    temperature?: number;
    timeoutMs?: number;   /* defaults 30000, native cap 120000 */
    caPem?: string;
    httpsInsecure?: boolean;
  }
  interface ChatResult { content: string; usage: unknown; finishReason: string | null; }
  /** Persists plaintext key in NVS under ai_api_key. Never bundle a real key. */
  function setKey(key: string): number;
  /** -1 invalid/key absent, -2 network, -3 HTTP, -4 parse/truncated, -5 timeout. */
  function chat(options: ChatOptions): ChatResult | number;
}

/**
 * BLE peripheral (NimBLE GATT server), r25. One 128-bit Nordic UART
 * Service-shaped service: RX (write / write-no-rsp) + TX (notify). Peripheral
 * only: no central/scan, no pairing/bonding, no encryption, one connection.
 * Radio init is LAZY (first start()/init()); there is no deinit() — stop()
 * ends advertising/the connection but the stack lives for the process
 * lifetime. status()/read() return an object/value on success and a NEGATIVE
 * NUMBER on failure; init/start/stop/write return the int status directly.
 * Error codes (lume_ble.h): 0 OK, -1 bad name/data, -2 NimBLE driver,
 * -3 stack/connection state. Semantic failures never abort or throw.
 *
 * Data is a UTF-8 string of at most MAX_PAYLOAD (20) bytes: the default ATT
 * MTU 23 minus the 3-byte ATT header. No MTU negotiation / fragmentation and
 * no ArrayBuffer form. read() polls a bounded 8-packet FIFO (a full queue
 * drops the OLDEST packet); pair it with lume.system.setInterval(). A central
 * must subscribe to TX notifications to receive write().
 *
 * Firmware build + `idf.py size` are verified on ESP-IDF v5.5.5, but on-board
 * acceptance is NOT done: advertising, GATT discovery, notify throughput,
 * WiFi+BLE coexistence and sleep current remain for the board round
 * (docs/KNOWN-SIMPLIFICATIONS.md r25).
 */
declare namespace lume.ble {
  const IDLE: 0;
  const ADVERTISING: 1;
  const CONNECTED: 2;
  /** Fixed 20-byte packet cap (default ATT_MTU 23 - 3). */
  const MAX_PAYLOAD: 20;
  type BleState = 0 | 1 | 2;

  interface BleStatus {
    state: BleState;
    connected: boolean;
    /** central subscribed to TX notifications */
    subscribed: boolean;
    /** last observed ATT MTU (23 before BLE_GAP_EVENT_MTU) */
    mtu: number;
    /** unread packets waiting in the bounded FIFO */
    pending: number;
  }

  /** One-time NimBLE stack setup; idempotent, optional (start() calls it). */
  function init(): number;
  /** Set the advertised name (1..24 bytes, no embedded NUL) and start
    * undirected general-discoverable advertising. Omit for "Lume". */
  function start(name?: string): number;
  /** Stop advertising and terminate the current connection (best effort). */
  function stop(): number;
  /** Snapshot; negative error code when the stack is not initialized. */
  function status(): BleStatus | number;
  /** Notify the connected central. 1..20 UTF-8 bytes, no embedded NUL.
    * 0 or a negative error code (-3 when not connected / no TX handle). */
  function write(data: string): number;
  /** Pop one inbound packet: string, null when the FIFO is empty, or a
    * negative error code. */
  function read(): string | null | number;
}

/** M2 audio: signed little-endian 16-bit stereo PCM at 16 kHz, no WAV header.
 * play/record block the JS engine task; 64000 bytes = one second. */
declare namespace lume.audio {
  interface Options { sampleRate?: 16000; channels?: 2; bits?: 16; }
  /** 0 success; -1 bad argument, -2 driver/I2C/I2S failure, -3 board not ready. */
  function play(pcm: ArrayBuffer, opts?: Options): number;
  /** 0 < seconds <= 10; PSRAM buffer becomes the returned ArrayBuffer backing store.
   * On failure returns -1 argument, -2 driver, -3 board, -4 allocation. */
  function record(seconds: number, opts?: Options): ArrayBuffer | number;
  /** 0..100; returns 0 or negative error code. */
  function setVolume(percent: number): number;
  /** Mutes future output; cannot interrupt an active synchronous play call. */
  function stop(): number;
  interface StreamOptions { sampleRate: 16000 | 32000 | 44100 | 48000; channels: 2; bits: 16; }
  /** Copies at most 4608 bytes into a 16-chunk PSRAM queue. Returns -3 when full;
   * retry the same chunk on a later timer tick. PCM output uses the given rate. */
  function playStream(pcmChunk: ArrayBuffer, opts: StreamOptions): number;
  /** True after the queued writes finish. The final codec/DMA settling time is
   * subject to board acceptance. */
  function streamFinished(): boolean;
  function streamPause(paused: boolean): number;
  function streamReset(): number;
  interface RecordStreamOptions {
    /** 512, 1024 (default), or 2048 stereo frames at 16 kHz. */
    chunkSamples?: 512 | 1024 | 2048;
    /** PCM is signed 16-bit little-endian interleaved stereo. Return within a
     * few milliseconds: only do small FFT work or set a signal. Do not build
     * strings, decode, or redraw in this callback. Buffer is valid afterward. */
    onChunk(pcm: ArrayBuffer, samples: number): void;
    onError?(code: number): void;
  }
  /** Starts one microphone stream. 0 success; -1 arguments, -2 I2S/codec,
   * -3 board/busy (including another recording or incompatible playback rate),
   * -4 PSRAM allocation. An eight-chunk engine queue drops its oldest audio
   * chunk when full to bound live latency; use recordStreamDropped() for HUD. */
  function recordStream(opts: RecordStreamOptions): number;
  /** Stops capture and releases queued chunks; -3 if no stream is active. */
  function stopStream(): number;
  function recordStreamDropped(): number;
  namespace mp3 {
    interface Frame {
      pcm: ArrayBuffer;
      samples: number;
      sampleRate: number;
      channels: 1 | 2;
      bitrateKbps: number;
      byteOffset: number;
      fileBytes: number;
    }
    /** TF card paths, separate from LittleFS Fs. One active decoder. */
    function list(path: string): string[] | number;
    function open(path: string): number;
    function decode(): Frame | null | number;
    /** Reposition the open decoder. With byteOffset the jump is exact; without
     * it ms is estimated from the leading bitrate window and snapped to a
     * complete frame boundary. 0 success, -1 bad argument, -2 file failure,
     * -3 no open file. Opening another path invalidates the current position. */
    function seekMs(ms: number, byteOffset?: number): number;
    function close(): number;
    /** UTF-8 LRC text, maximum 32767 bytes; -1 if larger. */
    function readText(path: string): string | number;
    function id3v1(path: string): { title: string; artist: string } | null | number;
    /** v2.3/v2.4 TIT2, TPE1 and TALB as UTF-8; null without a v2 tag. */
    function id3v2(path: string): { title: string; artist: string; album: string } | null | number;
    /** First APIC cover (v2.3/v2.4, JPEG or PNG), with decoded bytes copied into
     * an ArrayBuffer. null when no cover; -1 malformed tag/path, -2 unsupported
     * MIME or no card/file, -3 picture over 256 KiB, -4 allocation failure.
     * ID3v2.2 PIC, compressed/encrypted frames and tag-level unsync of binary
     * picture data are not supported (the APIC header is unsync-aware). */
    function apic(path: string): { mime: 'image/jpeg' | 'image/png'; data: ArrayBuffer } | null | number;
  }
}

/**
 * Gesture layer (M3 / r21). Gestures attach to a specific View (a numeric node
 * id) and are delivered through the same LVGL->engine event pipeline as onPress.
 * x/y are absolute screen pixels; dx/dy are displacement from the press start;
 * `dir` is LVGL's lv_indev_get_gesture_dir() when a swipe exceeds LVGL's
 * gesture limit, else inferred from the dominant movement axis.
 */
interface GestureEvent {
  type: 'tap' | 'swipe' | 'longpress' | 'pan' | 'panstart' | 'panend';
  x: number; y: number;            // current / end point
  dx?: number; dy?: number;        // swipe delta or pan displacement
  dir?: 'left' | 'right' | 'up' | 'down';
}
declare namespace lume.gesture {
  /** Register a gesture callback on a View; returns an idempotent unregister fn.
    * `target` is the numeric node id returned by View()/Button()/etc. */
  function on(target: lume.ui.Node, type: GestureEvent['type'], cb: (e: GestureEvent) => void): () => void;
  /** Centralized, tunable thresholds (start from vendored LVGL defaults). */
  const tuning: {
    tapMovePx: number; tapMaxMs: number; longpressMs: number;
    panMinPx: number;
    /** Swipe distance threshold in px (= LV_INDEV_DEF_GESTURE_LIMIT). */
    swipeMinPx: number;
    /**
     * r317: per-frame displacement gate in px (= LV_INDEV_DEF_GESTURE_MIN_VELOCITY,
     * default 3). This is a per-frame MINIMUM, not a speed: a frame whose vector is
     * under this on BOTH axes wipes the accumulated swipe distance, so a swipe only
     * builds out of consecutive fast frames (LVGL `gesture_sum`, lv_indev.c:1714).
     */
    swipeMinVelPx: number;
    /** @deprecated r317: release-time average velocity is no longer used for swipe
     * detection; kept for reader compatibility. Use `swipeMinVelPx`. */
    swipeMinVel: number;
    tickMs: number;
  };
}

/** Float32Array operations use the view directly. vecAdd/vecScale mutate a. */
declare namespace lume.math {
  function vecAdd(a: Float32Array, b: Float32Array): Float32Array;
  function vecScale(a: Float32Array, scale: number): Float32Array;
  function dot(a: Float32Array, b: Float32Array): number;
  /** acc is interleaved [ax, ay]; vx and vy are mutated in place. */
  function integrate(acc: Float32Array, vx: Float32Array, vy: Float32Array, dt: number): void;
}

/** Forward, unnormalised real FFT over 2..4096 power-of-two Float32 samples. */
declare namespace lume.fft {
  /** Writes N packed floats into re, or out when supplied: [DC, Nyquist,
   * Re(1), Im(1), ..., Re(N/2-1), Im(N/2-1)]. Returns 0, -1 for a non-Float32Array,
   * -2 for an invalid length, or -3 if scratch allocation fails. */
  function realfft(re: Float32Array, out?: Float32Array): number;
  /** Writes N/2 magnitudes (DC through bin N/2-1; Nyquist is omitted).
   * With im omitted, re is the packed N-slot realfft output. With im supplied,
   * re and im are separate N/2-slot spectra. out must not overlap either input.
   * Returns 0, -1 for a non-Float32Array, or -2 for invalid lengths/overlap. */
  function magnitude(out: Float32Array, re: Float32Array, im?: Float32Array): number;
}

/** r244 batch numeric helpers on Float32Array views plus r245/r247/r249 biquad IIR.
 * All share the fft family's zero-copy discipline and negative return codes
 * (-1 type, -2 length/layout, -3 parameter domain, -4 cascade section-count
 * mismatch). iirFilter is a stateless biquad or cascade; iirState/iirInit/
 * iirReset/iirRun add stateful streaming through a JS-owned Float64Array state.
 * A coef of length 5*K and a state of length 8*K mean K cascaded second-order
 * sections; K=1 keeps the original single-section behavior unchanged. */
declare namespace lume.dsp {
  /** Returns sqrt(sum(x*x)/n) as a number. Returns -1 for a non-Float32Array,
   * -2 for an empty view (length 0). No value is written to the input. */
  function rms(buf: Float32Array): number;
  /** Returns a plain {peak, index} object where peak is the largest absolute
   * sample and index its position in the view. Returns -1 for a
   * non-Float32Array, -2 for an empty view (length 0). */
  function peak(buf: Float32Array): number | { peak: number; index: number };
  /** Standard Goertzel bin: omega = 2*pi*freq/sampleRate, power is the
   * unnormalised squared bin magnitude and magnitude = sqrt(power). No window
   * is applied; coherent-gain scaling stays with the caller. Returns a plain
   * {power, magnitude} object, -1 for a non-Float32Array, -2 for an empty view,
   * or -3 when freq/sampleRate is non-numeric, non-finite, <= 0 or (for freq)
   * greater than sampleRate/2. */
  function goertzel(buf: Float32Array, freq: number, sampleRate: number): number | { power: number; magnitude: number };
  /** r245/r247: RBJ cookbook biquad coefficients in the normalised five-slot
   * layout [b0, b1, b2, a1, a2] (a0 is implicitly 1 and is not stored). type
   * is 'lowpass' | 'highpass' | 'bandpass' | 'notch' | 'peaking'; q defaults to
   * 1/sqrt(2). Coefficients are evaluated in double and returned as
   * Float32Array(5). For 'peaking' (RBJ peakingEQ, A = 10^(gainDb/40)) gainDb
   * is required: missing, non-finite or zero is rejected (-3, zero gain is the
   * identity filter). Passing gainDb to any other type is also rejected (-3).
   * Returns -1 when type is not a string, or -3 for an unknown type name /
   * non-numeric, non-finite or out-of-domain cutoff/rate/q (cutoff and rate
   * must be > 0 and finite with cutoff <= rate/2; q must be > 0 and finite). */
  function iirCoef(type: 'lowpass' | 'highpass' | 'bandpass' | 'notch' | 'peaking', cutoff: number, sampleRate: number, q?: number, gainDb?: number): Float32Array | number;
  /** r245/r249: Direct Form II Transposed filtering of buf in place (the input
   * is mutated and returned via a 0 status, not copied to an out array: this
   * avoids a second sample buffer and the overlap rules an out parameter
   * would need). coef is the five-slot output of iirCoef; a Float32Array(5*K)
   * concatenates K sections into a cascade. Accumulators start at zero on
   * every call. Returns 0 on success, -1 for a non-Float32Array argument, -2
   * for a coef length that is not 5*K with 1<=K<=32 (including an explicit-a0
   * six-slot layout) or an empty buf, or -3 for non-finite coefficients. Use
   * iirState/iirInit/iirReset/iirRun for streaming across buffers. */
  function iirFilter(coef: Float32Array, buf: Float32Array): number;
  /** r247/r249: create a state handle as a JS-owned Float64Array(8*sections)
   * (default sections=1). Each section is [b0,b1,b2,a1,a2,z1,z2,magic] with
   * magic=247 repeated once per section; sections must be an integer in 1..32.
   * Holds no pointer and needs no release; a runtime reset discards it with
   * the JS realm. Pass to iirInit then iirRun. Returns -3 when sections is
   * non-numeric, non-finite, non-integer or outside 1..32. */
  function iirState(sections?: number): Float64Array;
  /** r247/r249: snapshot a Float32Array(5*K) coef into an 8*K state as doubles
   * and zero each section's z1/z2; K must equal the state's section count or
   * the call returns -4 (cascade section-count mismatch). Returns 0, -1 for a
   * non-state/non-Float32Array type, -2 for a wrong state/coef length or magic. */
  function iirInit(state: Float64Array, coef: Float32Array): number;
  /** r249: zero z1/z2 of every section without touching its coefficients. The
   * no-coef form is the increment over iirInit: it needs no retained coef
   * array, so a stream can be flushed while keeping its tuned coefficients.
   * With coef supplied it re-snapshots exactly like iirInit (shared code path,
   * including the -4 section-count mismatch). Returns 0, -1 for a
   * non-state/non-Float32Array type, -2 for a wrong state/coef length or magic. */
  function iirReset(state: Float64Array, coef?: Float32Array): number;
  /** r247/r249: streaming in-place DF2T over buf, persisting each section's
   * z1/z2 in state across calls. An 8*K state runs K cascaded sections, each
   * output feeding the next; z stays in double and only the final sample is
   * frounded. Returns 0, -1 for a non-state/non-Float32Array type, -2 for a
   * wrong state/buf length or magic, -3 for non-finite coefficients or
   * accumulators. No gain normalisation or clamping: overflow is caller-owned. */
  function iirRun(state: Float64Array, buf: Float32Array): number;
}

/** Zero-copy RGB565 scaling into a caller-owned Uint16Array. Pure per-pixel
 * sampling: 0x0000 transparency and colour keys are NOT interpreted here; the
 * retainImage / drawImage layer owns those semantics. */
declare namespace lume.imgscale {
  /** Scale the sw*sh RGB565 pixels in src into the dw*dh region in dst.
   * Both views are used directly (no backing-store copy); offsets from
   * subarray() are honoured. mode defaults to 'nearest'; 'bilinear' samples
   * R5/G6/B5 independently with 8-bit fixed-point weights and clamps to the
   * source border. dst may be the same view as src only when sw===dw and
   * sh===dh (in-place copy); partially overlapping buffers are rejected.
   * Returns 0 on success, -1 for a bad argument/type/mode, -2 for invalid
   * dimensions, too-short views or buffer overlap, -3 reserved for internal
   * failure (no reachable path in the current implementation).
   * Each dimension must be an integer in 1..16384 and each view long enough
   * for its grid; fractional dimensions are rejected with -2. */
  function scale(src: Uint16Array, sw: number, sh: number, dst: Uint16Array, dw: number, dh: number, mode?: 'nearest' | 'bilinear'): number;
}

/** Native crypto primitives backed by ESP-IDF mbedTLS (r91; md5/sha1 r332;
 * streaming digestInit/Update/Final r334).
 * Inputs are borrowed zero-copy typed arrays (subarray byteOffsets are
 * honoured) and no JS callback runs while a backing-store pointer is in use.
 * All outputs are written into a caller-owned Uint8Array. Return codes:
 * 0 success, -1 bad argument type, -2 invalid key/iv/output length,
 * -3 internal failure, -4 algorithm disabled at compile time,
 * -5 streaming digest slot pool full, -6 streaming handle closed/stale,
 * < -6 verbatim negative mbedTLS error code (streaming digest calls).
 * Browser playground / host prelude stubs return -3 (unsupported) for
 * sha256/hmacSha256/crc32/aesCtr and provide contract-equivalent md5/sha1
 * and streaming digestInit/digestUpdate/digestFinal. */
declare namespace lume.crypto {
  /** SHA-256 digest of data into out (a Uint8Array with >= 32 bytes; its
   * byteOffset is honoured). Returns 0, -1 for a non-typed-array/non-Uint8Array
   * argument, or -2 if out is shorter than 32 bytes. */
  function sha256(data: ArrayBufferView, out: Uint8Array): number;
  /** MD5 digest of data (borrowed zero-copy typed array; subarray byteOffset
   * honoured) into caller-owned out (a Uint8Array with >= 16 bytes; its
   * byteOffset is honoured). Avoid hashing large payloads on the UI tick.
   * Returns 0 on success, -1 for a non-typed-array/non-Uint8Array argument,
   * -2 if out is shorter than 16 bytes, -3 on internal mbedTLS failure, or
   * -4 if MBEDTLS_MD5_C is disabled in this firmware build. */
  function md5(data: ArrayBufferView, out: Uint8Array): number;
  /** SHA-1 digest of data (borrowed zero-copy typed array; subarray byteOffset
   * honoured) into caller-owned out (a Uint8Array with >= 20 bytes; its
   * byteOffset is honoured). Avoid hashing large payloads on the UI tick.
   * Returns 0 on success, -1 for a non-typed-array/non-Uint8Array argument,
   * -2 if out is shorter than 20 bytes, -3 on internal mbedTLS failure, or
   * -4 if MBEDTLS_SHA1_C is disabled in this firmware build. */
  function sha1(data: ArrayBufferView, out: Uint8Array): number;
  /** Initialize a streaming digest context for 'sha256', 'md5', or 'sha1'
   * (r334). Returns a JS-owned opaque Uint32Array handle (no raw pointers,
   * backed by a fixed 16-slot native pool) on success, or a negative error
   * code: -1 bad argument type or unrecognized algorithm, -3 internal failure,
   * -4 algorithm disabled at compile time, -5 slot pool full (all 16 slots
   * active), or < -6 verbatim negative mbedTLS error. Always pair with
   * digestFinal() to recycle the slot; live slots are also freed on runtime
   * reset / hot reload. */
  function digestInit(algorithm: 'sha256' | 'md5' | 'sha1'): Uint32Array | number;
  /** Feed a chunk (any typed array; borrowed zero-copy with subarray
   * byteOffset honoured, zero native malloc) into an active streaming digest
   * handle. Avoid feeding large chunks on the UI tick. Returns 0 on success,
   * -1 for a bad handle/chunk type, -6 if the handle was already finalized or
   * invalidated by a runtime reset, or < -6 verbatim negative mbedTLS error. */
  function digestUpdate(handle: Uint32Array, chunk: ArrayBufferView): number;
  /** Finalize an active streaming digest handle, write the digest into
   * caller-owned Uint8Array out (minimum length: 32 for sha256, 16 for md5,
   * 20 for sha1; byteOffset honoured, zero native malloc), invalidate handle,
   * and recycle its native slot. Returns 0 on success, -1 for a bad
   * handle/out type, -2 if out is shorter than the algorithm digest length
   * (out is untouched and handle stays active), -6 if the handle was already
   * finalized or stale (out is untouched), or < -6 verbatim negative mbedTLS
   * error (slot is freed and handle invalidated). */
  function digestFinal(handle: Uint32Array, out: Uint8Array): number;
  /** HMAC-SHA256 of data under key into out (>= 32 bytes). Returns 0, -1 for a
   * bad argument type, or -2 if out is shorter than 32 bytes. */
  function hmacSha256(key: ArrayBufferView, data: ArrayBufferView, out: Uint8Array): number;
  /** Reflected CRC-32 (polynomial 0xEDB88320), zlib-compatible: seed is the
   * previous zlib.crc32() return value (omit/0 for a fresh stream). Returns
   * the unsigned 32-bit CRC value, or -1 for a bad argument type (a valid CRC
   * of 0xFFFFFFFF is returned as 4294967295, not -1). */
  function crc32(data: ArrayBufferView, seed?: number): number;
  /** AES-CTR (key 16/24/32 bytes, iv 16 bytes). CTR is symmetric: the same
   * call encrypts and decrypts. Writes data.length bytes into out, which may
   * be the same view as data (in-place); a partially overlapping out is -2.
   * The caller's iv is copied and never modified. Returns 0, -1 for a bad
   * argument type, -2 for an invalid key/iv/out length or overlap, or -3 if
   * mbedTLS fails. */
  function aesCtr(key: ArrayBufferView, iv: ArrayBufferView, data: ArrayBufferView, out: Uint8Array): number;
}

/** Native RFC 4648 base64 encode/decode primitives (r331). Typed array inputs
 * are borrowed zero-copy (subarray byteOffsets are honoured), no native heap
 * allocation occurs, and no JS callback runs while a backing-store pointer is
 * live. Output is written into a caller-owned Uint8Array; avoid encoding or
 * decoding huge payloads on the UI tick. Host prelude_runner and browser
 * playground ship a matching pure-JS implementation with the same contract. */
declare namespace lume.base64 {
  /** Encode src (any typed array; byteOffset honoured) as standard RFC 4648
   * base64 with '=' padding. Writes ASCII bytes into out (must be a Uint8Array)
   * and returns the number of bytes written (= 4*ceil(len/3), 0 for empty).
   * Returns -1 for a bad argument type, -2 for an overlapping src/out view or
   * length overflow, or -3 if out is too small (out is not written on -3). */
  function encode(src: ArrayBufferView, out: Uint8Array): number;
  /** Decode standard RFC 4648 base64 (or URL-safe '-'/'_' in addition to
   * '+'/'/' when opts.urlSafe is true) from src (any typed array or ASCII
   * string) into out (must be a Uint8Array). ASCII whitespace (space, tab, CR,
   * LF) is skipped and '=' padding is optional. Returns decoded bytes written
   * (>= 0), -1 for a bad argument type or unknown/non-ASCII character, -2 for
   * a malformed stream (bad padding placement, length % 4 == 1, input > 8 MiB,
   * or partial src/out overlap), or -3 if out is too small. */
  function decode(src: ArrayBufferView | string, out: Uint8Array, opts?: { urlSafe?: boolean }): number;
  /** Exact encoded ASCII byte length for n source bytes: 4*ceil(n/3) (0 for 0).
   * Returns -1 if n is not a non-negative integer within the supported range. */
  function encodedLength(n: number): number;
}

/** Native DEFLATE decompression and compression via vendored miniz 3.1.0
 * tinfl (r92) and tdefl (r335). Inputs are borrowed zero-copy typed arrays
 * (subarray byteOffsets are honoured) and no JS callback runs while a
 * backing-store pointer is in use. Output is written into a caller-owned
 * Uint8Array with zero heap output allocation; deflate allocates its fixed
 * ~167 KiB compressor state transiently in PSRAM and frees it before return.
 * format is "raw" (RFC 1951, default when omitted/null) or "zlib" (RFC 1950).
 * zlib mode handles CMF/FLG and Adler-32 internally (preset dictionaries are
 * rejected on inflate), so no separate adler32 primitive is exposed.
 * Browser playground / host prelude stubs return -3 (unsupported). */
declare namespace lume.compress {
  /** Decompress src into out. Returns the number of bytes written (>= 0;
   * 0 for an empty stream), -1 for a bad argument type/format string, -2 for
   * a malformed/truncated/checksum-mismatched input stream, or -3 if out is
   * too small for the decompressed data. src may be any typed array; out must
   * be a Uint8Array. Views are used directly; bytes outside a view are never
   * written. */
  function inflate(src: ArrayBufferView, out: Uint8Array, format?: 'raw' | 'zlib'): number;
  /** Compress src into out using deterministic vendored miniz 3.1.0 tdefl
   * (32-bit aligned path, TDEFL_LESS_MEMORY=1; identical bytes for identical
   * input, level and format across host and ESP32-S3). level is an integer
   * 0..9 (default 6; 0 = stored raw blocks, 1 = fastest, 9 = best); format
   * is "raw" (RFC 1951, default) or "zlib" (RFC 1950 with CMF/FLG header and
   * Adler-32 trailer). Round-trips byte-for-byte with inflate() in the same
   * format. Returns compressed bytes written (>= 0), -1 for a bad argument
   * type / non-integer or out-of-range level / bad format string, -2 for an
   * internal compressor error (OOM or overlapping src/out views), or -3 if
   * out is too small (bytes outside out are never written; multi-block inputs
   * may leave earlier flushed blocks in out[0..written)). */
  function deflate(src: ArrayBufferView, out: Uint8Array, level?: number, format?: 'raw' | 'zlib'): number;
}

/** Native DDA renderer for a fixed-size RGB565 Canvas. */
declare namespace lume.raycast {
  /** Bind a Uint8Array map without copying its backing store.
   * 0 is empty; 1..3 select the brick, stone or door texture. The view must contain exactly w*h
   * cells and remain unchanged while a frame is queued. */
  function setMap(w: number, h: number, bytes: Uint8Array): 0;
  /** Bind three 16x16 palette-index wall textures (768 bytes total).
   * Rebind after setMap when changing levels. */
  function setTextures(bytes: Uint8Array): 0;
  /** Queue a full-frame render into the Canvas work buffer. Angle is radians.
   * Call from Canvas.onDraw; its normal invalidate publishes the frame. */
  /** sprites holds up to eight [x,y,type] triples; type 0 is guard, 1 hunter. */
  function render(id: lume.ui.Node, px: number, py: number, angle: number, hp?: number, sprites?: Float32Array): void;
}

/** Profile-only engine observability namespace (r140 + r327 + r348).
 * Present ONLY in firmware built with CONFIG_LUME_PERF_PROFILE=y; undefined on
 * default firmware builds and in the browser playground. Guard every access
 * with `if (lume.perf && typeof lume.perf.onFrame === 'function')` or
 * `if (lume.perf && typeof lume.perf.jsStats === 'function')`. */
declare namespace lume.perf {
  /** Snapshot delivered once per engine inner-loop tick to an onFrame observer.
   * The firmware reuses a single null-prototype object across ticks to avoid
   * per-tick heap allocations; copy numeric fields instead of retaining the
   * sample reference. */
  interface FrameSample {
    /** Monotonic uint32 tick sequence number (starts at 1 per runtime; wraps
     * modulo 2^32 after 4,294,967,295 ticks). */
    tick: number;
    /** Wall-clock microseconds spent inside this tick's dispatch work
     * (event handling, removals, __lume_tick timers, and Promise jobs;
     * esp_timer_get_time() delta, >= 0). */
    costUs: number;
    /** Microseconds between actual tick dispatch start and the nominal
     * scheduled start derived from the previous tick (>= 0). */
    lateUs: number;
    /** Free bytes in MALLOC_CAP_8BIT | MALLOC_CAP_SPIRAM at dispatch end. */
    heapFree: number;
    /** Largest contiguous free block in MALLOC_CAP_8BIT | MALLOC_CAP_SPIRAM. */
    heapLargest: number;
    /** Current live QuickJS PSRAM allocation count (engine s_alloc_live). */
    live: number;
  }
  /** r348: read-only snapshot of JS-side runtime counters returned by
   * `lume.perf.jsStats()`. Each call returns a fresh null-prototype snapshot;
   * treat it as a point-in-time reading and do not retain references across
   * ticks. */
  interface JsStats {
    /** Monotonic uint32 tick counter from the exact same engine source as
     * `FrameSample.tick` (`s_frame_tick`; wraps modulo 2^32). Equal to
     * `sample.tick` when sampled inside an `onFrame` callback. */
    tick: number;
    /** Count of due timers dispatched during the most recent `__lume_tick()`
     * pass (fired timers only, not table size). */
    timers: number;
    /** Current live timer entries in the prelude timer table (`__timers`). */
    timersLive: number;
    /** Current in-flight animations across native (`__animActive`) and
     * JS-paced soft (`__animSoft`) tables (distinct node:attr entries). */
    anims: number;
    /** Registered multi-app count from `lume.apps.entries().length`, or 0 when
     * `lume.apps.entries` is unavailable. */
    apps: number;
  }
  /** r140: read-only snapshot of the profile OOM fault-injection window. */
  function oomState(): { active: boolean; denials: number };
  /** r140: read-only snapshot of QuickJS PSRAM net bytes and live allocation count. */
  function allocStats(): { net: number; live: number };
  /** r327: register (or unregister with null) a per-tick frame-budget observer.
   * Profile-only: absent on non-profile builds. Invoked at most once per engine
   * tick on the engine task; pass null to unregister (idempotent). Returns 0 on
   * success, -1 on invalid argument type, or -2 on internal allocation failure.
   * Keep the callback lightweight (do not log or allocate every tick): if a
   * callback throws, the exception is cleared and subsequent ticks continue; if
   * a callback exceeds 200 ms, the next tick skips the observer callback so the
   * engine continues servicing input and timers without backlog. */
  function onFrame(cb: ((sample: FrameSample) => void) | null): number;
  /** r348: read-only snapshot of JS-side runtime counters (timers fired on the
   * latest tick, live timers, in-flight animations, registered apps, and the
   * engine tick sequence shared with `onFrame`). Profile-only: absent on
   * non-profile builds and in the browser playground. Pure snapshot with zero
   * side effects; do not hold the returned object across ticks. */
  function jsStats(): JsStats;
}

declare namespace lume {
  const math: typeof lume.math;
  const fft: typeof lume.fft;
  const imgscale: typeof lume.imgscale;
  const crypto: typeof lume.crypto;
  const base64: typeof lume.base64;
  const compress: typeof lume.compress;
  const raycast: typeof lume.raycast;
  /** Profile-only namespace; undefined on non-profile builds. */
  const perf: typeof lume.perf | undefined;
  const ui: typeof lume.ui;
  const system: typeof lume.system;
  const app: typeof lume.app;
  const theme: typeof lume.theme;
  const gpio: typeof lume.gpio;
  const adc: typeof lume.adc;
  const pmic: typeof lume.pmic;
  const imu: typeof lume.imu;
  const storage: typeof lume.storage;
  const net: typeof lume.net;
  const ai: typeof lume.ai;
  const ble: typeof lume.ble;
  const audio: typeof lume.audio;
  const gesture: typeof lume.gesture;
  function start(root: lume.ui.Node): void;
}
