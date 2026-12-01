/* r266: guided lessons for the browser playground. Plain static script:
   no imports, no build step. page.js reads window.LUME_LESSONS. */
(() => {
  'use strict';
  // Same theme shape/token names as examples/counter/app.js (verified source).
  var themeLines = `var theme = { colors: {
  bg:'#07111D', primary:'#07111D', surface:'#132435', surfaceAlt:'#1C3449',
  text:'#F2F7FB', textDim:'#9EB3C6', accent:'#40D8B0', danger:'#FF6B79', success:'#40D8B0'
}, radius:12, spacing:12, fontScale:1 };
lume.theme.set(theme);
`;

  var nextSteps = [
    { href: 'https://github.com/congduan/lume-esp#your-first-app-in-10-minutes',
      en: 'Local tutorial: your first app in 10 minutes (lume create / dev)',
      zh: '本地教程：十分钟写出第一个 app（lume create / dev）' },
    { href: 'https://github.com/congduan/lume-esp/blob/main/docs/for-react-devs.md',
      en: 'Coming from React? Read the concept mapping',
      zh: '有 React 背景？阅读概念映射' },
    { href: 'https://github.com/congduan/lume-esp/blob/main/docs/agent-prompts.md',
      en: 'Copy-ready prompts for an AI agent',
      zh: '可直接复制的 AI agent 模板' }
  ];

  window.LUME_LESSONS = [
    {
      id: 'first-change',
      title: { en: 'Lesson 1 - Change one line', zh: '第 1 课 - 改一行代码' },
      intro: {
        en: 'This is the real counter app from the playground, with no board required. Change the label, press Run, and watch the screen respond.',
        zh: '这是 playground 里真实的 counter app，不需要板子。改掉标签文字，点 Run，屏幕会立刻响应。'
      },
      tasks: [
        { en: "Find `Text({text:'TOTAL TAPS',...})` and replace `'TOTAL TAPS'` with your name in ASCII (for example `'HI LUME'`).",
          zh: "找到 `Text({text:'TOTAL TAPS',...})`，把 `'TOTAL TAPS'` 换成你的名字（用 ASCII，例如 `'HI LUME'`）。" },
        { en: 'Press Run (or Ctrl/⌘+Enter), then tap Add one on the screen.',
          zh: '点 Run（或 Ctrl/⌘+Enter），然后在屏幕上点 Add one。' }
      ],
      check: {
        en: 'Check yourself: the label above the big number now reads your text, and the number grows when you tap.',
        zh: '自查：大数字上方的标签变成了你写的文字，点按后数字会 +1。'
      },
      // Lesson 1 is the untouched playground source, read from the generated catalog.
      source: window.LUME_SOURCES.counter
    },
    {
      id: 'cap-and-max',
      title: { en: 'Lesson 2 - Signals and a limit', zh: '第 2 课 - signal 与计数上限' },
      intro: {
        en: 'A signal stores a value; a text function redraws whenever it changes. This counter stops at a limit and shows MAX.',
        zh: 'signal 负责存值，text 函数会在值变化时重绘。这个计数器到上限后停下并显示 MAX。'
      },
      tasks: [
        { en: 'Change `var limit = 5;` to `var limit = 100;` and press Run.',
          zh: '把 `var limit = 5;` 改为 `var limit = 100;`，点 Run。' },
        { en: 'To reach the top quickly, set the limit back to `2`, run, then tap Add one twice.',
          zh: '为了快速到顶，先把上限改回 `2`，运行后点两次 Add one。' }
      ],
      check: {
        en: 'Check yourself: at the limit the big text reads MAX and extra taps change nothing; with limit 100 it starts at 0 / 100.',
        zh: '自查：到顶时大字号显示 MAX，再点也不变；上限为 100 时起始显示 0 / 100。'
      },
      source: `/** Taps with a cap: what happens at the limit? */
${themeLines}var limit = 5;
var count = signal(0);
var display = function () {
  return count() >= limit ? 'MAX' : String(count()) + ' / ' + limit;
};
View({style:{width:'100%',height:'100%',background:'bg',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:18,padding:24}},[
  Text({text:'TAP COUNTER',style:{fontSize:14,color:'textDim',borderRadius:0}}),
  Text({text:display,style:{fontSize:56,color:'accent',borderRadius:0}}),
  Button({title:'Add one',style:{width:220,height:56,borderRadius:12,background:'accent'},
    onPress:function(){ if (count() < limit) count.set(count() + 1); }})
]);
`
    },
    {
      id: 'accent-color',
      title: { en: 'Lesson 3 - Repaint with a theme token', zh: '第 3 课 - 用 theme token 换色' },
      intro: {
        en: 'Styles use theme tokens such as accent and surfaceAlt instead of hardcoded colors. Change one token and every element using it repaints.',
        zh: '样式使用 accent、surfaceAlt 这类 theme token，而不是写死颜色。改一个 token，所有引用它的元素一起换色。'
      },
      tasks: [
        { en: "In `theme`, change `accent:'#40D8B0'` to `accent:'#FF6B79'` and press Run.",
          zh: "在 `theme` 里把 `accent:'#40D8B0'` 改为 `accent:'#FF6B79'`，点 Run。" },
        { en: 'Pick another six-digit hex color of your own and run again.',
          zh: '再换一个你自己的六位十六进制颜色，重新运行。' }
      ],
      check: {
        en: 'Check yourself: Accent button changed color while Surface button and the background stayed the same.',
        zh: '自查：Accent button 换了颜色，Surface button 与背景保持不变。'
      },
      source: `/** Theme tokens: change one color, repaint the screen. */
${themeLines}View({style:{width:'100%',height:'100%',background:'bg',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:18,padding:24}},[
  Text({text:'ACCENT COLOR',style:{fontSize:14,color:'textDim',borderRadius:0}}),
  Button({title:'Accent button',style:{width:240,height:56,borderRadius:12,background:'accent'},onPress:function(){}}),
  Button({title:'Surface button',style:{width:240,height:56,borderRadius:12,background:'surfaceAlt'},onPress:function(){}})
]);
`
    },
    {
      id: 'stopwatch',
      title: { en: 'Lesson 4 - A stopwatch with setInterval', zh: '第 4 课 - 用 setInterval 做秒表' },
      intro: {
        en: 'State plus a timer makes a screen come alive. lume.system.setInterval(cb, ms) calls cb every ms milliseconds; cb updates a signal here.',
        zh: '状态加上定时器，屏幕就动起来了。lume.system.setInterval(cb, ms) 每 ms 毫秒调用一次 cb；这里由 cb 更新 signal。'
      },
      tasks: [
        { en: 'Press Run and watch the number grow without any taps.',
          zh: '点 Run，不用点屏幕，观察数字自己增长。' },
        { en: 'Change `1000` to `250` in `lume.system.setInterval(...)`, run again, and watch it count faster.',
          zh: '把 `lume.system.setInterval(...)` 里的 `1000` 改成 `250`，再次运行，数字会跳得更快。' }
      ],
      check: {
        en: 'Check yourself: the number advances on its own; with 250 it ticks about four times as fast as with 1000.',
        zh: '自查：数字自己增长；改成 250 后大约比 1000 快四倍。'
      },
      source: `/** A stopwatch: signal holds state, setInterval advances it. */
${themeLines}var seconds = signal(0);
var clock = function () { return String(seconds()); };
lume.system.setInterval(function () { seconds.set(seconds() + 1); }, 1000);
View({style:{width:'100%',height:'100%',background:'bg',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:18,padding:24}},[
  Text({text:'STOPWATCH',style:{fontSize:14,color:'textDim',borderRadius:0}}),
  Text({text:clock,style:{fontSize:64,color:'accent',borderRadius:0}}),
  Text({text:'No taps needed',style:{fontSize:12,color:'textDim',borderRadius:0}})
]);
`
    }
  ];
  for (var i = 0; i < window.LUME_LESSONS.length; i++) window.LUME_LESSONS[i].next = nextSteps;
})();
