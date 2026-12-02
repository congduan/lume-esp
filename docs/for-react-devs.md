# React 开发者上手 Lume：概念映射指南

> 如果你会写 React，你已经掌握了 Lume 80% 的心智模型——只是渲染目标从浏览器 DOM 换成了 ESP32-S3 + LVGL，而响应式更新从「整组件 re-render + VDOM diff」换成了更轻量的「细粒度 `signal` 直写原生属性」。

本文基于仓库真实实现（[`firmware/components/lume-engine/prelude/prelude.js`](../firmware/components/lume-engine/prelude/prelude.js)、[`runtime/types/lume.d.ts`](../runtime/types/lume.d.ts) 与 [`runtime/shell.js`](../runtime/shell.js)）编写，每个 Lume 代码示例均经宿主 `prelude_runner` 实跑验证。

> **验证边界说明**：本文示例与 `lume check --no-emu` 验证仅覆盖宿主 JS 运行时与打包链路；真机显示效果、CO5300 色彩对比度、触摸手感、推包延迟、射频与功耗等板级指标仍处于 **deferred to board bring-up** 状态（详见 [`docs/KNOWN-SIMPLIFICATIONS.md`](KNOWN-SIMPLIFICATIONS.md)）。

---

## 一、10 分钟心智模型总览

Lume 把 ESP32-S3 AMOLED 屏幕上的 LVGL 控件包装成一组全局声明式工厂函数和 `lume.*` 硬件命名空间。你不需要写 C、不需要搭 ESP-IDF 固件工具链；用熟悉的 JavaScript 写 `app.js`，再通过 `lume dev` 推送到设备或本地模拟器即可。

| React / Web 概念 | Lume 对应机制 | 核心差异一句话 |
|---|---|---|
| `useState(init)` | `signal(init)` | 读用 `s()`、写用 `s.set(v)`；细粒度直写 LVGL 属性，**无组件 re-render**（更接近 SolidJS） |
| `useMemo` / 派生值 | 普通 getter 函数 `function () { return ... }` | prelude 无内置 `computed`，把派生逻辑包进属性 getter 即可自动追踪依赖 |
| JSX `<div>` + CSS Flexbox | `View` / `Row` / `Column` / `Text` / `Button` + 内联 `style` | 无 DOM、无 CSS 文件，函数调用直接返回整数 `Node` ID |
| `useEffect`（定时器 / 订阅 / 清理） | `lume.system.setInterval` + `lume.app.onPause` + `effect(fn)` | 无依赖数组；属性 getter 自动绑定节点生命周期，定时器走 20 ms 引擎 tick |
| Controlled `<input>` / `<select>` | `lume.ui.shell` 受控家族（`Switch` / `Slider` / `Stepper` / `SegmentedControl`） | 传 `value: mySignal`（getter 本身）+ `onChange`，组件不持状态副本 |
| 函数组件 + `props` | 普通工厂函数 + 参数对象 + `runtime/shell.js` | 工厂函数只在建树时执行一次，动态 prop 必须传 signal 或 getter 函数 |
| `{cond && <A />}` 条件渲染 | 预建节点 + `lume.setAttr(id, 5, 0 \| 1)`（`ATTR_VISIBLE`）或 `lume.removeChild` | `ViewProps.visible` 是静态初始布尔值，**不支持传 getter** |
| `items.map(...)` 列表渲染 | 静态小列表直接 `items.map(...)` 传 `children`；动态长列表用 `List<T>` | `List` 是固定行高的视口虚拟化滚动列表，避免长列表撑爆内存 |
| Theme Context | `lume.theme.set({ colors, radius, spacing, fontScale })` | 内部基于全局 signal，切主题只重绘使用命名色 token 的节点属性 |
| `react-router` | `lume.apps.launch(id)` / `home()` + `Launcher` / `EdgeNavigation` | 设备单活应用模型，无常驻多页路由栈；页内少量切换靠 `ATTR_VISIBLE` |
| `fetch()`（异步 Promise） | `lume.net.httpGet` / `httpRequest`（同步）或 `lume.net.ws.connect`（异步） | HTTP/SNTP/扫描等原生调用会**同步阻塞**单线程引擎，所有硬件 API 返回 `0`/值或负错误码 |

---

## 二、逐条深入对照

### 2.1 状态管理：`useState` → `signal(initial)`

签名的唯一事实源在 [`runtime/types/lume.d.ts`](../runtime/types/lume.d.ts)（第 558 行）：

```ts
declare function signal<T>(initial: T): (() => T) & { set(value: T): void };
```

#### React 写法

```jsx
import { useState } from 'react';

function CounterCard() {
  const [count, setCount] = useState(0);
  const dim = count % 2 === 1;

  return (
    <div style={{ opacity: dim ? 0.7 : 1 }}>
      <span>TOTAL TAPS</span>
      <strong>{count}</strong>
      <button onClick={() => setCount((c) => c + 1)}>Add one</button>
    </div>
  );
}
```

#### Lume 写法

可直接运行（简化自 [`examples/counter/app.js`](../examples/counter/app.js)）：

```js
lume.theme.set({
  colors: {
    surface: '#132435', textDim: '#9EB3C6', text: '#F2F7FB', accent: '#40D8B0'
  },
  radius: 12
});

var count = signal(0);
var dim = signal(false);

var card = View({
  style: {
    width: '100%', height: 224, background: 'surface', borderRadius: 12,
    display: 'flex', flexDirection: 'column', alignItems: 'center',
    justifyContent: 'center', gap: 6,
    opacity: function () { return dim() ? 0.7 : 1; }
  }
}, [
  Text({ text: 'TOTAL TAPS', style: { fontSize: 13, color: 'textDim' } }),
  Text({ text: function () { return String(count()); }, style: { fontSize: 48, color: 'text' } }),
  Button({
    title: 'Add one',
    style: { width: 160, height: 48, borderRadius: 12, background: 'accent' },
    onPress: function () {
      count.set(count() + 1);
      dim.set(count() % 2 === 1);
    }
  })
]);
```

#### 本质异同

- **没有组件 re-render——更像 SolidJS / Preact Signals**：React 调用 `setCount` 后会重新执行整个 `CounterCard()` 并对 VDOM 做 diff；Lume 的建树代码只执行**一次**。当你把函数 `function () { return String(count()); }` 传给 `Text.text` 或 `style.opacity` 时，prelude 会为该节点注册一个 owned effect，自动记录执行期间读过的 signal。
- **实证消息流**：在宿主 `prelude_runner` 中运行完整版 [`examples/counter/app.js`](../examples/counter/app.js)，启动时一次性创建 15 个原生节点；之后每次点击 `Add one`，桥接层只发出 **2 条**属性更新消息：
  - 第 1 次点击（`0 -> 1`，`dim: false -> true`）：`["attr", 2, 0, "1"]`（`ATTR_TEXT`）与 `["attr", 4, 15, 179]`（`ATTR_OPACITY`）
  - 第 2 次点击（`1 -> 2`，`dim: true -> false`）：`["attr", 2, 0, "2"]` 与 `["attr", 4, 15, 255]`
  - **零节点重建、零 VDOM diff**。
- **同步批量排空与相等短路**：`signal.set(v)` 先做 `===` 比较（值相同直接返回，不通知订阅者），否则同步把订阅者加入 `__batch` 并执行一次 `__drain()`（带 1024 次循环保护，不依赖 Promise 微任务队列）。
- **无内置 `computed` / `batch`**：早期设计稿 [`docs/reactivity-design.md`](reactivity-design.md) 讨论过 `computed` 和 `batch`，但当前 [`prelude.js`](../firmware/components/lume-engine/prelude/prelude.js) 实际只实现了 `signal` 和 `effect`。派生值直接写成在 getter 里读取多个 signal 的函数即可（例如 `function () { return count() * 2; }`）。
- **常见误区**：把 `Text({ text: String(count()) })` 写成值而不是函数，只会拍一张初始快照，后续 `count.set(...)` 不会更新文字。

---

### 2.2 界面与布局：JSX + CSS Flexbox → 声明式工厂 + 内联 `style`

核心工厂函数声明在 [`runtime/types/lume.d.ts`](../runtime/types/lume.d.ts)（`Style` 第 6–65 行，`ViewProps`/`TextProps`/`ButtonProps` 第 79–96 行，`View`/`Row`/`Column`/`Text`/`Button` 第 513–544 行）。

#### React 写法

```jsx
function DashboardHeader() {
  return (
    <div style={{
      width: '100%', height: '100%', background: '#07111D',
      display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
      padding: 44, gap: 12
    }}>
      <div style={{
        width: '100%', height: 52,
        display: 'flex', flexDirection: 'row', justifyContent: 'space-between',
        alignItems: 'center', gap: 8
      }}>
        <span style={{ fontSize: 20, color: '#F2F7FB' }}>Dashboard</span>
        <span style={{ fontSize: 14, color: '#40D8B0' }}>READY</span>
      </div>
      <div style={{ width: '100%', height: 56, display: 'flex', flexDirection: 'row', gap: 12 }}>
        <button style={{ flexGrow: 1, height: 48, borderRadius: 12, background: '#40D8B0' }}>
          Start
        </button>
        <button style={{ width: 110, height: 48, borderRadius: 12, background: '#FF6B79' }}>
          Reset
        </button>
      </div>
    </div>
  );
}
```

#### Lume 写法

```js
var root = Column({
  style: {
    width: '100%', height: '100%', background: '#07111D',
    justifyContent: 'space-between', padding: 44, gap: 12, scroll: 'none'
  }
}, [
  Row({ style: { width: '100%', height: 52, justifyContent: 'space-between', alignItems: 'center', gap: 8 } }, [
    Text({ text: 'Dashboard', style: { fontSize: 20, color: '#F2F7FB' } }),
    Text({ text: 'READY', style: { fontSize: 14, color: '#40D8B0' } })
  ]),
  Row({ style: { width: '100%', height: 56, gap: 12 } }, [
    Button({ title: 'Start', style: { flexGrow: 1, height: 48, borderRadius: 12, background: '#40D8B0' }, onPress: function () {} }),
    Button({ title: 'Reset', style: { width: 110, height: 48, borderRadius: 12, background: '#FF6B79' }, onPress: function () {} })
  ])
]);
```

#### 本质异同

- **`Row` / `Column` 语法糖**：`Row(props, children)` 和 `Column(props, children)` 是内置全局函数，会自动预填 `display: 'flex'` 与 `flexDirection: 'row' | 'column'`（且主轴方向不可被 `style.flexDirection` 覆盖）。直接写 `View({ style: { display: 'flex', flexDirection: 'row', ... } }, [...])` 效果等价。
- **建树方式有两种**：既可以把子节点数组作为 `View(props, children)` 的第二个参数传入，也可以在子节点 `props` 中指定 `parent: parentId`（两者最终都通过 `ATTR_PARENT` 挂载到 LVGL 父对象）。
- **按钮与文字的 prop 命名**：
  - `Button` 使用 `title`（`string | (() => string)`）和 `onPress`（而不是 React 的 `children` 和 `onClick`）。
  - `Text` 使用 `text`（`string | (() => string)`，UTF-8 上限 256 字节）；文字前景色通过 `style.color` 指定（r257 新增 `ATTR_TEXT_COLOR`，支持 `#RRGGBB`、主题色键名或 getter，见 [`prelude.js`](../firmware/components/lume-engine/prelude/prelude.js) 第 762–771 行）。
- **返回值是数字 ID**：`View(...)` / `Text(...)` / `Button(...)` 立即在底层创建节点并返回整数 `Node` ID（`type Node = number`），而非可反复丢弃的虚拟元素。
- **Flex 属性支持范围**：`display` 仅支持 `'flex'`；支持 `flexDirection`（`'row' | 'column'`）、`flexWrap`（`'nowrap' | 'wrap'`）、`justifyContent`（`'start' | 'end' | 'center' | 'space-between' | 'space-around' | 'space-evenly'`）、`alignItems`（`'start' | 'end' | 'center' | 'stretch'`）、`gap`、`flexGrow`（0..255）、`padding`（及四边单设）、`margin`（及四边单设）、`position: 'absolute'`（脱离 flex 流，使用 `x`/`y`）。注意是 `'start'`/`'end'`，不是 CSS 的 `'flex-start'`/`'flex-end'`。

---

### 2.3 副作用与生命周期：`useEffect` → `lume.system.setInterval` / `lume.app.*` / `effect`

签名事实源在 [`runtime/types/lume.d.ts`](../runtime/types/lume.d.ts)（`lume.system` 定时器第 594–597 行，`lume.app` 生命周期第 665–672 行），独立 `effect(fn)` 在 [`prelude.js`](../firmware/components/lume-engine/prelude/prelude.js) 第 386–391 行。

#### React 写法

```jsx
import { useEffect, useState } from 'react';

function TimerView({ active }) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      if (active) setSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [active]);

  useEffect(() => {
    console.log('seconds=' + seconds);
  }, [seconds]);

  return <span>Elapsed: {seconds}s</span>;
}
```

#### Lume 写法

```js
var seconds = signal(0);
var active = signal(true);

Text({
  text: function () { return 'Elapsed: ' + seconds() + 's'; },
  style: { fontSize: 20, color: '#F2F7FB' }
});

var timerId = lume.system.setInterval(function () {
  if (active()) seconds.set(seconds() + 1);
}, 1000);

var offPause = lume.app.onPause(function () {
  lume.system.clearInterval(timerId);
});

/* Standalone effect (prelude.js): re-runs whenever read signals change */
effect(function () {
  lume.system.log('seconds=' + seconds());
});
```

#### 本质异同

- **定时器的真实语义**：`lume.system.setInterval(cb, ms)` 与 `setTimeout(cb, ms)` 由引擎任务每 **20 ms** 的排空循环驱动（`__lume_tick`），所有回调都在单线程 JS 引擎任务执行，**不会**在硬件中断或 LVGL 渲染线程里并发执行。若前一次任务耗时导致错过了周期，会跳过错过的节拍（不追帧爆发）；应用暂停（`__appPaused`）期间自动暂停触发；热更新或切换应用时 `__lume_shutdown()` 会自动清空所有定时器。
- **生命周期清理**：使用 `lume.app.onStart(cb)`、`onPause(cb)`、`onResume(cb)`、`onBack(cb)` 注册应用级钩子，每个都返回幂等的注销函数 `() => void`（参考 [`examples/controls_demo/app.js`](../examples/controls_demo/app.js) 第 67 行在 `onPause` 中 `clearInterval`）。
- **signal 订阅时机与自动清理**：
  - 传给 UI 节点属性的 getter（如 `Text.text`、`Button.title`、`style.background`、`style.opacity`、`style.width`、`Arc.value`、`Canvas.onDraw`、`List.items`）会立即同步执行一次，自动追踪执行分支内读到的所有 signal（若 `if/else` 分支切换，上次未读到的旧依赖会自动退订）；节点被 `lume.removeChild` 移除时，prelude 自动通过 `__dispose(nodeId)` 注销该节点名下的全部 owned effects。
  - 独立调用 `effect(fn)`（例如 [`examples/timer_kit/app.js`](../examples/timer_kit/app.js) 第 718 行）会在 `effect` 调用当下立即同步执行一次，并在应用关闭时统一清理。注意：截至本文编写时，`effect` 在 `prelude.js` 中全局可用但尚未写入 `runtime/types/lume.d.ts`。
- **与 React `useEffect` 的核心不同**：没有依赖数组（不需手动维护 `[a, b]`，也不会出现 stale closure 过期闭包问题），也没有 React 18 StrictMode 的开发环境双执行；但因为没有自动返回 cleanup 函数，凡是主动创建的定时器、手势监听（`lume.gesture.on`）或 shell 复杂控件（`lume.ui.shell.dispose(node)`），都应显式在 `onPause` 或销毁路径中清理。

---

### 2.4 受控组件：Controlled Input → `lume.ui.shell` 受控家族

Lume 的可选组件库 [`runtime/shell.js`](../runtime/shell.js) 提供了一组严格受控的表单与调节控件：`Switch`、`Slider`、`Stepper`、`SegmentedControl`（以及只读展示型的 `Progress`）。它们的签名全部定义在 [`runtime/types/lume.d.ts`](../runtime/types/lume.d.ts) 第 289–439 行：

- `lume.ui.shell.Switch(props?: SwitchProps): lume.ui.Node`（第 291–307 行）
  - `value?: boolean | (() => boolean)`、`onChange?: (value: boolean) => void`、`label?: string | (() => string)`、`height?: number`（40..128，默认 48）、`trackWidth?: number`（48..480，默认 72）、`parent?`、`x?`、`y?`
- `lume.ui.shell.Slider(props?: SliderProps): lume.ui.Node`（第 401–426 行）
  - `min?: number`、`max?: number`、`step?: number`、`value?: number | (() => number)`、`onChange?: (value: number) => void`、`width?: number`、`height?: number`（40..128，默认 40）、`roundThumb?: boolean`（默认 true）、`knobDiameter?: number`、`parent?`、`x?`、`y?`
- `lume.ui.shell.Stepper(props?: StepperProps): lume.ui.Node`（第 338–363 行）
  - `value?: number | (() => number)`、`min?: number`（默认 0）、`max?: number`（默认 100）、`step?: number`（默认 1）、`onChange?: (value: number) => void`、`width?: number`、`height?: number`（40..128，默认 48）、`parent?`、`x?`、`y?`、`style?`
- `lume.ui.shell.SegmentedControl(props?: SegmentedControlProps): lume.ui.Node`（第 315–335 行）
  - `options: Array<string | SegmentedOption>`（2..6 项 ASCII 标签）、`value?: number | (() => number)`、`onChange?: (index: number) => void`、`width?: number`、`height?: number`（40..128，默认 48）、`parent?`、`x?`、`y?`、`style?`

#### React 写法

```jsx
import { useState } from 'react';

function SettingsForm() {
  const [soundOn, setSoundOn] = useState(true);
  const [brightness, setBrightness] = useState(50);
  const [stepCount, setStepCount] = useState(5);
  const [modeIndex, setModeIndex] = useState(0);
  const modes = ['Auto', 'Quiet', 'Boost'];

  return (
    <div>
      <label>
        <input type="checkbox" checked={soundOn} onChange={(e) => setSoundOn(e.target.checked)} />
        Sound FX
      </label>
      <input type="range" min={0} max={100} step={5} value={brightness}
        onChange={(e) => setBrightness(Number(e.target.value))} />
      <input type="number" min={1} max={60} step={1} value={stepCount}
        onChange={(e) => setStepCount(Number(e.target.value))} />
      <div>
        {modes.map((label, idx) => (
          <button key={label} aria-pressed={modeIndex === idx} onClick={() => setModeIndex(idx)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
```

#### Lume 写法

使用 `lume` CLI（esbuild 打包为 IIFE）时，通过相对路径导入 `runtime/shell.js`（参考 [`examples/controls_demo/app.js`](../examples/controls_demo/app.js) 与 [`examples/shell_demo/app.js`](../examples/shell_demo/app.js)）：

```js
/* Bundled by lume CLI (esbuild -> IIFE) */
import '../../runtime/shell.js';

var soundOn = signal(true);
var brightness = signal(50);
var stepCount = signal(5);
var modeIndex = signal(0);

var root = View({
  style: { x: 0, y: 0, width: 480, height: 480, background: '#0D1420', padding: 0, gap: 0, scroll: 'none' }
});

var sw = lume.ui.shell.Switch({
  parent: root, x: 44, y: 44, height: 48, trackWidth: 72,
  label: 'Sound FX', value: soundOn,
  onChange: function (v) { soundOn.set(v); }
});

var sl = lume.ui.shell.Slider({
  parent: root, x: 44, y: 112, width: 392, height: 48,
  min: 0, max: 100, step: 5, value: brightness,
  onChange: function (v) { brightness.set(v); }
});

var st = lume.ui.shell.Stepper({
  parent: root, x: 44, y: 180, width: 392, height: 48,
  min: 1, max: 60, step: 1, value: stepCount,
  onChange: function (v) { stepCount.set(v); }
});

var seg = lume.ui.shell.SegmentedControl({
  parent: root, x: 44, y: 248, width: 392, height: 48,
  options: ['Auto', 'Quiet', 'Boost'], value: modeIndex,
  onChange: function (idx) { modeIndex.set(idx); }
});

lume.app.onPause(function () {
  lume.ui.shell.dispose(sw);
  lume.ui.shell.dispose(sl);
  lume.ui.shell.dispose(st);
  lume.ui.shell.dispose(seg);
});
```

#### 本质异同

- **纯受控语义与 React 完全一致**：这四个控件都不保存内部状态副本。点击/拖动时它们只调用 `onChange(nextValue)`；只有你的回调把新值写回 `signal.set(nextValue)`，界面才会更新。
- **关键传参区别**：React 写 `value={soundOn}` 传的是当前渲染快照；Lume 必须写 `value: soundOn`（把 signal 函数本身传进去，**不要**加括号写成 `soundOn()`），这样组件内部的轨道色、滑块位置或文字才能绑定到该 signal 上，后续更新只改 LVGL 属性、零节点重建。
- **实现底层与资源意识**：`Switch`、`Stepper`、`SegmentedControl` 与 `Progress` 都是纯 `View` + `Text` 构成，不消耗 Canvas PSRAM 预算；`Slider` 使用 `Canvas` + 手势拖动并在松手/量化变化时回调 `onChange`（无每像素抖动）。不需要某控件时调用 `lume.ui.shell.dispose(node)` 统一注销其子节点与手势监听。真机触摸手感与 CO5300 对比度均 deferred to board bring-up。

---

### 2.5 组件组合与现成组件库：函数组件 + `props` → 工厂函数 + `runtime/shell.js`

#### React 写法

```jsx
function StatCard({ label, value, accent = '#40D8B0' }) {
  return (
    <div style={{ width: 188, height: 112, background: '#132435', borderRadius: 12, padding: 16 }}>
      <div style={{ fontSize: 14, color: '#9EB3C6' }}>{label}</div>
      <div style={{ fontSize: 32, color: accent }}>{value}</div>
    </div>
  );
}

function VitalsScreen({ bpm }) {
  return (
    <div>
      <header>Vitals</header>
      <div style={{ display: 'flex', gap: 16 }}>
        <StatCard label="HEART RATE" value={bpm + ' bpm'} />
        <StatCard label="STATUS" value="NORMAL" accent="#F2F7FB" />
      </div>
    </div>
  );
}
```

#### Lume 写法

```js
import '../../runtime/shell.js';

function StatCard(props) {
  return lume.ui.shell.Card({
    parent: props.parent,
    style: { width: 188, height: 112, justifyContent: 'center', gap: 6 },
    children: [
      Text({ text: props.label, style: { fontSize: 14, color: '#9EB3C6' } }),
      /* Pass a signal or getter -- NOT a one-time snapshot */
      Text({ text: props.value, style: { fontSize: 32, color: props.accent || '#40D8B0' } })
    ]
  });
}

var bpm = signal(72);
var root = View({
  style: { x: 0, y: 0, width: 480, height: 480, background: '#07111D', padding: 0, gap: 0, scroll: 'none' }
});
var bar = lume.ui.shell.StatusBar({ parent: root, left: 'Vitals', clock: true });
var grid = Row({ parent: root, style: { x: 44, y: 100, width: 392, height: 120, gap: 16, padding: 0 } }, [
  StatCard({ label: 'HEART RATE', value: function () { return bpm() + ' bpm'; } }),
  StatCard({ label: 'STATUS', value: 'NORMAL', accent: '#F2F7FB' })
]);
```

#### 本质异同

- **透传响应性靠传函数**：`StatCard` 只会在启动时执行一次。传静态字符串 `'NORMAL'` 没问题，但动态值必须写成 `value: function () { return bpm() + ' bpm'; }`（或直接传 signal），否则 `bpm.set(84)` 不会反映到卡片里。
- **`children` 传参位置注意**：prelude 原生容器 `View(props, children)`、`Row(props, children)`、`Column(props, children)` 把子节点作为**第二个参数**传入；而 `shell.js` 中的 `Card({ parent, style, children })` 和 `SafeArea({ shape, size, children })` 把 `children` 放在 **`props` 对象里**（见 [`lume.d.ts`](../runtime/types/lume.d.ts) 第 200–214 行）。
- **现成的 `runtime/shell.js` 组件库**：不需要从零造轮子，导入 `runtime/shell.js` 即可在 `lume.ui.shell` 下直接使用：
  - 布局与导航：`SafeArea`（圆屏内切安全区）、`StatusBar`（顶部状态栏与可选时钟）、`EdgeNavigation`（边缘返回/切页手势）、`Launcher`（多应用启动器网格）
  - 容器与反馈：`Card`、`IconButton`、`Dialog`（模态弹窗，返回幂等关闭函数）、`Toast.show`（自动淡出提示）
  - 表单与输入：`Switch`、`Slider`、`Stepper`、`SegmentedControl`、`Keyboard`（软键盘）、`ClickWheel`（环形转盘）、`ColorPicker`（HSV 取色器）
  - 数据展示：`Progress`（进度条）、`Sparkline`（迷你折线图）
- **导入 `shell.js` 的一个重要细节**：`runtime/shell.js`（第 34–60 行）会包装全局 `View`，让未显式写 `padding` / `gap` 的 `View` 默认继承 `lume.theme.get().spacing`（未设主题时默认 `12`）。如果你想要紧贴边缘的根容器，像上面那样显式写 `padding: 0, gap: 0` 即可。

---

### 2.6 条件渲染与列表渲染：`cond ? <A/> : <B/>` / `.map()` → `ATTR_VISIBLE` 与 `List<T>`

#### 条件渲染：React 写法 vs Lume 真实写法

React 写法：

```jsx
function TabView() {
  const [tab, setTab] = useState('info');
  return (
    <div>
      {tab === 'info' ? <div>Device Info Panel</div> : <div>Network Settings Panel</div>}
      <button onClick={() => setTab(tab === 'info' ? 'net' : 'info')}>Switch Tab</button>
    </div>
  );
}
```

Lume 真实写法（预建面板 + 切换 `ATTR_VISIBLE`，与 [`examples/settings/app.js`](../examples/settings/app.js) 第 399 行、[`examples/timer_kit/app.js`](../examples/timer_kit/app.js) 第 718–738 行一致）：

```js
var tab = signal('info');

var infoPanel = View({
  visible: true,
  style: { width: 392, height: 180, background: '#132435', borderRadius: 12, padding: 16 }
}, [
  Text({ text: 'Device Info Panel', style: { fontSize: 20, color: '#F2F7FB' } })
]);

var netPanel = View({
  visible: false,
  style: { width: 392, height: 180, background: '#132435', borderRadius: 12, padding: 16 }
}, [
  Text({ text: 'Network Settings Panel', style: { fontSize: 20, color: '#F2F7FB' } })
]);

/* ATTR_VISIBLE is 5 (lume_ui_bridge.h / prelude.js) */
effect(function () {
  var cur = tab();
  lume.setAttr(infoPanel, 5, cur === 'info' ? 1 : 0);
  lume.setAttr(netPanel, 5, cur === 'net' ? 1 : 0);
});

Button({
  title: 'Switch Tab',
  style: { width: 160, height: 48, borderRadius: 12, background: '#40D8B0' },
  onPress: function () { tab.set(tab() === 'info' ? 'net' : 'info'); }
});
```

#### 列表渲染：React 写法 vs Lume 真实写法

React 写法：

```jsx
function AppList({ items, selectedId, onSelect }) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item.id} onClick={() => onSelect(item.id)}
          style={{ background: selectedId === item.id ? '#1C3449' : '#132435' }}>
          {item.label}
        </li>
      ))}
    </ul>
  );
}
```

Lume 真实写法（静态小列表用 `.map()`；动态/长滚动列表用虚拟化 `List<T>`，参考 [`examples/app_manager/app.js`](../examples/app_manager/app.js) 第 53–67 行与 [`examples/files/app.js`](../examples/files/app.js)）：

```js
/* 1. Small static list: plain Node[] returned by .map() */
var tags = ['WiFi', 'BLE', 'IMU'];
var tagRow = Row({ style: { width: 392, height: 48, gap: 8 } },
  tags.map(function (name) {
    return View({
      style: {
        width: 96, height: 40, background: '#1C3449', borderRadius: 8,
        display: 'flex', justifyContent: 'center', alignItems: 'center'
      }
    }, [
      Text({ text: name, style: { fontSize: 14, color: '#F2F7FB' } })
    ]);
  })
);

/* 2. Dynamic / scrollable list: built-in virtualized List<T> */
var items = signal([
  { id: '1', label: 'Counter' },
  { id: '2', label: 'Dashboard' },
  { id: '3', label: 'Settings' }
]);
var selectedId = signal('');

var listNode = List({
  style: { width: 392, height: 240, background: '#132435', borderRadius: 12, scrollbar: 'auto' },
  items: items,
  itemHeight: 48,
  overscan: 1,
  renderItem: function (item) {
    return Row({
      style: {
        width: '100%', height: 48, alignItems: 'center', paddingLeft: 12,
        background: function () { return selectedId() === item.id ? '#1C3449' : '#132435'; }
      },
      onPress: function () { selectedId.set(item.id); }
    }, [
      Text({ text: item.label, style: { fontSize: 16, color: '#F2F7FB' } })
    ]);
  }
});
```

#### 本质异同（实证要点）

- **最容易踩的坑：`ViewProps.visible` 不是响应式的**。在 [`lume.d.ts`](../runtime/types/lume.d.ts) 第 90 行它是 `visible?: boolean`，[`prelude.js`](../firmware/components/lume-engine/prelude/prelude.js) 第 874 行直接执行 `lume.setAttr(id, ATTR_VISIBLE, p.visible ? 1 : 0)`。如果你凭直觉写 `visible: function () { return show(); }`，函数对象在 JS 中恒为 truthy，节点会永远显示！
- **动态条件显隐的三种实证模式**（更复杂场景以仓库现有 `examples/` 为准）：
  1. **预建节点 + `lume.setAttr(nodeId, 5, 0 | 1)`**：零重建开销，最适合页签、状态机按钮、弹出浮层（见 [`examples/settings/app.js`](../examples/settings/app.js)、[`examples/timer_kit/app.js`](../examples/timer_kit/app.js)、[`examples/watchface/app.js`](../examples/watchface/app.js)）。
  2. **按需创建与 `lume.removeChild(nodeId)`**：适合偶尔出现的大对象（如封面图、对话框），见 [`examples/music_player/app.js`](../examples/music_player/app.js) 第 224 行与 [`runtime/shell.js`](../runtime/shell.js) 的 `Dialog`。
  3. **仅视觉淡出**：用响应式 `style.opacity: function () { return show() ? 1 : 0; }`（注意透明节点在 LVGL 中仍占位并可响应点击）。
- **虚拟化 `List<T>` 约束**（[`lume.d.ts`](../runtime/types/lume.d.ts) 第 94 行、[`prelude.js`](../firmware/components/lume-engine/prelude/prelude.js) 第 979–1044 行）：必须提供正整数 `style.height` 与固定 `itemHeight`；`items` 传 signal 后，数组变更会触发清空旧行并只渲染可视窗口 + `overscan`（默认 3，上限 20）范围内的行节点；行内高亮（如 `selectedId()`）写成 bound getter 即可避免整列表重建。不需要 React 的 `key` prop。

---

## 三、差异与陷阱清单（React 开发者必读）

### 1. 无 DOM、无浏览器全局对象
- 没有 `window`、`document`、`HTMLElement`、`localStorage` 或 `requestAnimationFrame`。
- 节点是整数 ID；持久化用 `lume.storage.kv`（NVS，key <= 15 字符）或 `lume.storage.Fs` / `lume.storage.Sd`（LittleFS / TF 卡，单次读上限 **64 KiB**）；触摸手势用 `lume.gesture.on(nodeId, 'tap' | 'swipe' | 'longpress' | 'pan' | 'panstart' | 'panend', cb)`。

### 2. 无 CSS 文件、无选择器、无级联继承
- 所有样式内联在 `style` 对象中，没有 `className`、没有伪类（`:hover` / `:active`）、没有 CSS Grid。
- 跨组件配色与圆角通过 `lume.theme.set({ colors, radius, spacing, fontScale })` 管理；使用命名色字符串（如 `background: 'surface'`、`color: 'textDim'`）会自动订阅主题信号，调用 `lume.theme.set(...)` 即可全屏热切换深浅色主题（见 [`examples/counter/app.js`](../examples/counter/app.js)）。

### 3. 单位全是整数 `px`，文本和字号有硬边界
- 宽高接受非负整数像素、`'0%'`–`'100%'` 或 `'auto'`，不支持 `rem` / `em` / `vh` / `vw` / `calc()`；`x` / `y` / `padding` / `gap` / `borderRadius` 均要求非负整数像素（传小数会抛错）。
- `fontSize` 传入正整数像素，乘以 `theme.fontScale` 后会对齐到固件内置字号（**14 / 20 / 32 px**，见 [`lume.d.ts`](../runtime/types/lume.d.ts) 第 54–57 行）。
- `Text` 与 `Canvas.text` 的字符串上限为 **256 UTF-8 字节**，超长会直接抛错（[`prelude.js`](../firmware/components/lume-engine/prelude/prelude.js) 第 251、604 行）。
- 目标屏是 480×480 AMOLED（方屏页面边距 44 px、圆屏内切安全区 329×329 px，可交互触控目标建议 **>= 48×48 px**，详见 [`docs/DESIGN-TOKENS.md`](DESIGN-TOKENS.md)）。

### 4. 单线程同步阻塞与「负错误码」契约（最容易和 Web 直觉冲突）
- **没有异步 `fetch()`**：以下原生调用在设备上都是**同步阻塞**引擎任务的，期间 UI、触摸和定时器会停住：
  - `lume.net.httpGet` / `lume.net.httpRequest`（响应体上限 32 KiB）
  - `lume.net.scan`（全信道扫描约 1.5–3 s）
  - `lume.system.setTimeNtp`
  - `lume.ai.chat`
  - `lume.audio.play` / `lume.audio.record`
- 非阻塞长连接和持续音频采集请改用 `lume.net.ws.connect` 与 `lume.audio.recordStream`（回调仍在单线程引擎任务上派发，保持简短）。
- **错误码而非 Promise reject**：几乎所有 `lume.*` 硬件 API 遵循统一契约——成功返回 `0`（或非负测量值/对象），语义失败返回**负整数错误码**（常见 `-1` 参数非法、`-2` 驱动/传输失败、`-3` 未就绪/未连接），不会 abort：

```js
/* Hardware APIs return 0 / value on success, negative number on failure */
var batt = lume.pmic.battPercent();
var battLabel = batt >= 0 ? (batt + '%') : 'N/A';

/* Synchronous HTTP GET (blocks engine task up to timeoutMs) */
var res = lume.net.httpGet('http://example.com/status', { timeoutMs: 3000 });
if (typeof res === 'number') {
  lume.system.log('httpGet failed: ' + res);
} else {
  lume.system.log('HTTP ' + res.status + ', bytes=' + res.body.length);
}
```

### 5. 内存红线 & 为什么没有 `react-router` 式自由导航
- 目标硬件（Waveshare ESP32-S3-Touch-AMOLED-2.16）拥有 **16 MB Flash / 8 MB PSRAM**，并非 GB 级浏览器环境。关键硬限制包括：
  - 单个推送包（bundle）上限 **256 KiB**（CLI 在开串口前即拦截超限包）；
  - 全应用所有 `Canvas` 共享 **921,600 字节**（2 帧 480×480 RGB565）PSRAM 池：默认双缓冲占 `w * h * 4` 字节，全帧重绘类游戏可传 `singleBuffer: true` 降为 `w * h * 2` 字节（[`lume.d.ts`](../runtime/types/lume.d.ts) 第 156、165 行）；
  - 单个 `Canvas` 最多 8 个 retained path、8 个 retained sprite（单画布精灵总预算 460,800 字节）。
- **为什么没有 `react-router`**：在嵌入式上把十几个页面组件和路由历史栈全留在 QuickJS 堆里，很快会触发 OOM 和 GC 抖动。Lume 采用**单活应用模型**（Single-Live-App，见 [`docs/hardware-api.md`](hardware-api.md)）：
  - **跨应用导航**：调用 `lume.apps.launch(id)` 或 `lume.apps.home()` 会向引擎投递切换请求，整机 teardown 当前 QuickJS 运行时并在干净的新运行时里启动目标应用（`launch()` 之后的旧代码不会继续执行）；配合 `lume.ui.shell.Launcher`（应用网格，见 [`examples/launcher/app.js`](../examples/launcher/app.js)）、`lume.ui.shell.EdgeNavigation`（左右边缘手势）以及 prelude 内置的**全局上滑回桌面**手势（[`prelude.js`](../firmware/components/lume-engine/prelude/prelude.js) 第 1383–1390 行）与 `lume.app.onBack` 完成导航闭环。
  - **应用内少量多视图**（如设置页子菜单、表盘切换）：预建有限几个页面节点，通过 `lume.setAttr(pageNode, 5, 0 | 1)` 切换可见性（见 [`examples/settings/app.js`](../examples/settings/app.js)）。

### 6. 帧率预算与动画姿势
- 引擎定时器节拍为 **20 ms**；ESP32-S3 上的 QuickJS 解释执行速度约 ~0.5 Mops/s，不能照搬浏览器里每帧跑大量 JS 循环的写法。
- **优先走原生路径**：
  - 位置/尺寸/透明度补间交给 `lume.anim.to(node, { attr, to, durationMs, easing })` 或 `style.transition`（由 LVGL 原生插值，不消耗 JS 每帧开销）。
  - 常规 UI 文本/颜色/数值变化交给 `signal` getter（每次变更只发 1 条 `setAttr` 消息）。
  - 仪表盘、图表和游戏画布用 `Canvas` 的 `retainPath` / `retainSegments` / `retainImage`（一次上传几何/位图到 C 层，每帧一次 `drawPath` / `drawImage` 回放），并在 `onDraw` 中返回局部脏矩形 `{ x, y, w, h }`（最多 8 个）避免整屏刷新。

### 7. 模块语法边界
- 设备固件通过 `JS_Eval(..., JS_EVAL_TYPE_GLOBAL)` 执行全局脚本，**不支持原生 ESM `export`**。
- 使用 `lume dev` / `lume deploy` / `lume check` 时，CLI 会先用 esbuild 将入口打包为 `iife + es2020`，因此可以在开发源码中使用 `import '../../runtime/shell.js'` 以及本地模块拆分；若直接编写免打包脚本，请遵循仓库示例的普通全局脚本写法。

---

## 四、下一步

从下面四步开始把你的第一个 Lume 应用跑起来（无需先买开发板）：

```bash
# 1. Install CLI dependencies (once, from repo root)
npm ci --prefix tools/lume

# 2. Scaffold a new app (generates app.ts + tsconfig.json + package.json)
node tools/lume/lume.js create my-app

# 3. Fast host-side verification (bundle check, no board needed)
node tools/lume/lume.js check my-app --no-emu

# 4. Preview in the browser simulator (opens http://localhost:8765)
node tools/simulator/sim.js my-app/app.ts
```

打开 `http://localhost:8765`，应看到 `Taps: 0` 和 `Doubled: 0`。
在线 Playground 的 Editor tab 只接受 JavaScript；若粘贴脚手架的
`app.ts`，先把 `signal<number>(0)` 改成 `signal(0)`、
`(): number =>` 改成 `() =>`，再点 Run。CLI 和本地模拟器直接使用 `app.ts`。

接上已烧录 Lume 固件的 ESP32-S3 开发板后，执行 `node tools/lume/lume.js dev my-app` 即可开启保存即推送的热更新循环（快捷键 `p`/`r`/`b` 对应暂停/恢复/返回）。

### 推荐继续阅读

- **最小响应式起点**：[`examples/counter/app.js`](../examples/counter/app.js)（41 行完整演示 `signal`、主题切换、flex 布局与响应式 `opacity`）
- **受控表单组件实战**：[`examples/controls_demo/app.js`](../examples/controls_demo/app.js)（`Switch` / `Slider` / `Progress` + `SafeArea` + `onPause` 清理）与 [`examples/shell_demo/app.js`](../examples/shell_demo/app.js)（`SegmentedControl` / `Stepper` / `Dialog` / `Toast` / `StatusBar` / `EdgeNavigation`）
- **虚拟化列表与多应用切换**：[`examples/app_manager/app.js`](../examples/app_manager/app.js)
- **在线体验 Playground**：仓库本地 [`website/playground/index.html`](../website/playground/index.html) · 线上 [Lume Playground](https://congduan.github.io/lume-esp/playground/)
- **完整硬件接口与类型契约**：[`docs/hardware-api.md`](hardware-api.md) · [`runtime/types/lume.d.ts`](../runtime/types/lume.d.ts)
- **构建、热更新协议与一键校验**：[`docs/build.md`](build.md) · [`docs/DESIGN-TOKENS.md`](DESIGN-TOKENS.md)
