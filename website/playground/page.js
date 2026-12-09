/* Static app picker and in-process input loop for the Lume playground. */
(() => {
  const examples = [
    ['counter','＋','Counter','计数器','Tap-driven counter','点击计数','square'],
    ['clock','◷','Clock','时钟','Time and alarms','时间与闹钟','round'],
    ['clock_round','12','Round clock','圆屏时钟','Round analog clock','圆屏模拟表盘','round'],
    ['dashboard_round','N','Round dashboard','圆屏仪表','Relative heading and level','相对方位和水平仪','round'],
    ['games_snake','▦','Snake','贪吃蛇','Swipe to steer','滑动控制方向','square'],
    ['games_2048','▣','2048','2048','Merge the tiles','合并方块','square'],
    ['games_breakout','◉','Breakout','打砖块','Arcade paddle game','街机挡板游戏','square'],
    ['mario','★','Mario','马里奥','Platform demo','平台游戏演示','square'],
    ['calculator','＝','Calculator','计算器','Everyday arithmetic','日常运算','square'],
    ['weather','☁','Weather','天气','Forecast with sample data','模拟天气数据','round'],
    ['music_player','♫','Music player','音乐播放器','Playback with sample tracks','模拟曲目播放','round'],
    ['storybook','★','StoryBook','儿童绘本','Three-page sample story or TF story pack','三页示例故事或 TF 故事包','square'],
    ['ipod_music','◉','Wheel Music','转盘音乐','ClickWheel UI demo, no audio','转盘界面演示，无音频','round'],
    ['dashboard','▥','Dashboard','仪表盘','Live-style gauges','动态仪表','round'],
    ['gravity_ball','●','Gravity ball','重力球','Motion experiment','运动实验','square'],
    ['typewriter','⌨','Typewriter','打字机','Animated text','文字动画','square'],
    ['heart_curve','♥','Heart curve','心形曲线','Canvas drawing','画布绘图','round'],
    ['speedometer','⌁','Speedometer','速度表','Motion display','运动显示','round'],
    ['power_demo','⚡','Power demo','电源演示','Power state UI','电源状态界面','square'],
    ['watchface','◴','Watchface','表盘','Five faces','五种表盘','round'],
    ['games_tetris','▚','Tetris','俄罗斯方块','Pan, rotate, drop','拖动旋转降落','square'],
    ['game_of_life','◦','Game of Life','生命游戏','Cellular automata','细胞自动机','round'],
    ['pet','ᵔ','Desktop pet','桌面宠物','Feed and pet it','喂养与抚摸','square'],
    ['async_demo','↻','Async demo','异步演示','async / await','异步Await','square'],
    ['piano','♬','Piano','钢琴','Two-octave touch piano','双八度触屏钢琴','square'],
    ['compass','⊙','Heading dial','方位仪表','Inertial heading, no magnetometer','惯性方位，无磁力计','round'],
    ['skyfire','✈','Skyfire','打飞机','Vertical shooter','纵向弹幕射击','square'],
    ['skycombat','3D','SkyCombat 3D','体感空战','Tilt and fire in 3D','倾斜瞄准，点击开火','square'],
    ['luna','◐','Luna','月球','Explore the real lunar surface','浏览真实月面','round'],
    ['invaders','▴','Invaders','太空侵略者','Arcade-style shooter','街机风格射击','square'],
    ['frogger','✦','Frogger','过河青蛙','Road and river crossing','公路河道穿越','square'],
    ['abc123','A','ABC 123','字母数字卡','Tap-to-learn alphabet cards','点击学习字母数字','square'],
    ['sokoban','▣','Sokoban','推箱子','10 puzzles, swipe to push','十关推箱子','square'],
    ['lcd_dual','◫','LCD dual','双屏 LCD','Segment-LCD catch & dodge','幽灵段接面包与闪避','round'],
    ['memory','▸','Memory Match','记忆翻牌','4x4 pair-matching card game','4x4 配对翻牌','square'],
    ['minesweeper','✸','Minesweeper','扫雷','10x10 grid, tap dig + long-press flag','10x10 扫雷：点开 + 长按插旗','square'],
    ['golf','◉','Golf','迷你高尔夫','Swing golf, 10 procedural holes','体感挥杆，10 个程序化球洞','round'],
    ['scroller','▤','Scroller','横向卷轴','Retained-sprite side scroller','精灵 blit 横向卷轴','square'],
    ['raycast','◈','Raycast 3D','射线迷宫','Raycast maze shooter','第一人称射线迷宫射击','square'],
    ['fishtank','◉','Fishtank','电子鱼缸','Procedural aquarium with feeding','程序化鱼群 + 投喂互动','square'],
    ['particles','o','Fluid Particles','流体粒子','IMU gravity + touch velocity field','IMU 重力 + 触摸速度场','square'],
    ['plasma','◉','Plasma','等离子屏保','Tilt the lava; tap to change theme','倾斜熔岩，点击切换主题','round'],
    ['voice_assistant','◎','Voice Assistant','语音助手','Push-to-talk walkie-talkie demo','按住说话对讲机演示','square'],
    ['spectrum_music','♫','Spectrum Music','频谱音乐盒','Radial live and demo spectrum','麦克风与演示径向频谱','round'],
    ['ble_uart','B','BLE UART','蓝牙串口','BLE link lifecycle with stub radio','模拟蓝牙连接流程','square'],
    ['spectrum','▥','Spectrum','音频频谱','Microphone spectrum with browser stub','模拟麦克风频谱','round'],
    ['svg_icon','◇','SVG icon','SVG 图标','Vector icon rendering','矢量图标渲染','square'],
    ['gestures','↗','Gestures','手势','Tap, swipe, hold and pan','点击、滑动、长按与拖动','square'],
    ['aurora_clock','o','Aurora Clock','极光时钟','Flowing ribbons and time','流动极光与时间','round'],
    ['flapdot','b','Flapdot','拍拍鸟','One-tap arcade flyer','一键街机飞行','square'],
    ['wordring','WR','Word Ring','字母环','Wrist letter ring with large tap zones','腕上大触区字母环猜词','round'],
    ['image_gallery','IM','Image Gallery','图片画廊','TF-card photos with Fs fallback','TF 卡图片，回退到 Fs','round'],
    ['files','FS','File Manager','文件管理器','Wrist icon-grid browser with swipe paging','腕上图标格浏览，滑动翻页','round'],
    ['adc_meter','AD','ADC Meter','电压表','ADC1 pin and attenuation voltage readout','ADC1 引脚与衰减档位电压读数','round'],
    ['crypto_check','CR','Crypto Check','加密校验','SHA-256, HMAC, CRC32 and AES loopback','SHA-256、HMAC、CRC32 与 AES 回环','round'],
    ['archive_view','AR','Archive Viewer','压缩包查看','DEFLATE inflate of embedded payloads','内置 DEFLATE 数据解压展示','round'],
    ['img_view','SC','Image Scaler','图像缩放','RGB565 nearest / bilinear zoom demo','RGB565 最近邻与双线性缩放','round'],
    ['vec_demo','V2','Vector Physics','向量物理','lume.math integrate and dot particles','lume.math 积分与点积粒子','round'],
    ['settings','ST','Settings','系统设置','Grouped cards for WiFi, BLE and device settings','WiFi、蓝牙与设备设置的分组卡片','round'],
    ['hr_monitor','HR','HR Monitor','心率广播','BLE peripheral streams simulated heart rate','BLE 外设广播模拟心率','round'],
    ['keyboard_demo','KB','Keyboard Demo','键盘演示','QWERTY soft keyboard input demo','QWERTY 软键盘输入演示','square'],
    ['wordle','WD','Wordle','猜词游戏','Five letters, six tries, wrist letter wheel','5 字母 6 次机会的腕上字母轮猜词','square'],
    ['controls_demo','UI','Controls Demo','控件演示','Switch, Slider and Progress shell controls','开关、滑块与进度条控件','round'],
    ['timer_kit','TM','Timer Kit','计时工具','Countdown and stopwatch via shell controls','基于 shell 控件的倒计时与秒表','round'],
    ['control_center','CC','Control Center','控制中心','Quick settings cards in a safe area','安全区内的快捷设置卡片','round'],
    ['launcher_grid','LG','Launcher Grid','应用宫格','3x3 app grid built with shell.Launcher','shell.Launcher 的 3x3 应用宫格','round'],
    ['minigolf','GF','Mini Golf','迷你高尔夫','Drag or IMU swing putting demo','拖拽或体感挥杆推杆演示','round'],
    ['color_demo','CL','Color Studio','调色台','ColorPicker tint saved to KV','ColorPicker 调色并存入 KV','round'],
    ['mochi','MC','Mochi','吉祥物','Programmatic Canvas mascot expressions','Canvas 绘制的吉祥物表情演示','square'],
    ['shell_demo','SB','Shell Demo','外壳组件','StatusBar and EdgeNavigation demo','状态栏与边缘导航演示','round'],
    ['sparkline_demo','SP','Sparkline','迷你折线图','Canvas mini line charts with shell.Sparkline','shell.Sparkline 迷你折线图','square'],
    ['app_manager','AM','App Manager','应用管理','Wrist-native: one big app card per screen, swipe to page','小屏原生：一屏一张大号应用卡，左右滑动切换','square'],
    ['list_reorder','LR','List Reorder','列表拖动排序','Long-press a row, drag to reorder, release to drop','长按行拖动排序，松手落位','square'],
    ['list_swipe','LS','List Swipe','列表滑动动作','Swipe a row left to reveal a DELETE action','向左滑动一行露出删除动作','square'],
    ['inbox_swipe','IB','Inbox Swipe','收件箱滑动','Wrist-native inbox: one message per screen, swipe or PREV/NEXT to page, big ARCHIVE button','腕上原生收件箱：一屏一条消息，滑动或 PREV/NEXT 翻页，大按钮 ARCHIVE 归档','square'],
    ['frame_budget','FB','Frame Budget','帧预算监视器','Profile-only per-tick frame cost, jitter and heap monitor','profile-only 每拍帧耗时、抖动与堆内存监视器','square'],
    ['bezier_picker','BZ','Bezier Picker','缓动曲线','Compare four cubic-bezier easing curves side by side','同屏对比四条 cubic-bezier 自定义缓动曲线','square'],
    ['spring_tuner','SG','Spring Tuner','弹簧缓动','Tune stiffness, damping and mass for physics spring easing','调节刚度、阻尼与质量，实时预览物理弹簧缓动曲线','square'],
    ['compress_roundtrip','DF','Compress Roundtrip','压缩回环','Native DEFLATE level 1/6/9 round-trip with inflate verify','原生 DEFLATE 1/6/9 档压缩与 inflate 逐字节回环校验','square'],
    ['contacts_list','CL','Contacts List','腕上通讯录','One contact per screen: big card, swipe paging, page dots and CALL','一屏一张联系人卡：大头像盘、swipe 翻页、页点与呼叫按钮','square'],
    ['contacts_card','CC','Contacts Card','通讯录卡片','Wrist-native: one big contact per screen, swipe to page','小屏原生：一屏一张大号联系人卡，左右滑动切换','square'],
    ['actionsheet_demo','AS','Action Sheet','动作面板','Long-press cards to open anchored shell.ActionSheet with Dialog confirm','长按卡片唤起锚定放置的 shell.ActionSheet，支持 Toast 回执与 Dialog 删除确认','square'],
    ['text_field_demo','TX','Text Field','文本输入','Controlled one-line text entry through shell.TextField','通过 shell.TextField 实现受控单行文本输入','square'],
    ['date_picker_demo','DP','Date Picker','日期选择','Three-column wheel date and time picker through shell.DatePicker','通过 shell.DatePicker 实现三列滚轮日期与时间选择','square'],
    ['tabs_demo','TB','Tabs','分段页签','Three-page segmented container with tap, pan and cached content','三页分段容器：点按、横划与内容缓存','square'],
    ['range_slider_demo','RS','Range Slider','双臂区间滑块','Controlled two-arm price range through shell.RangeSlider with arm pick, minSpan, commit and an ease toggle','通过 shell.RangeSlider 实现受控双臂价格区间，支持抓臂、最小间距、提交回调与缓动对照','square'],
    ['spinner_demo','SN','Spinner','加载指示器','Configurable loading indicator with speed presets and visible-driven frame stopping','可配置加载指示器：速度档位与可见性驱动的停帧/复启','square'],
    ['prefs_demo','PF','Prefs Demo','偏好存储','Typed NVS preferences with cycle, reset and return code','基于 NVS 的类型化偏好存储：轮换写入、重置与返回码','square'],
    ['accordion_demo','AC','Accordion','折叠面板','Collapsible settings sections through shell.Accordion with single/multi mode and lazy content','基于 shell.Accordion 的可折叠设置区段，支持互斥/多开切换与惰性构造','square'],
    ['perf_jsstats','JS','JS Perf Stats','JS 性能计数器','Profile-only JS runtime counters for due timers, live timers, in-flight animations and apps','profile-only JS 运行时计数器：到期定时器、存活定时器、在飞动画与已注册应用数','square'],
    ['badge_pill_demo','BP','Badge Pill','状态徽标','Inline dot/count badges and soft/solid status pills through shell.Badge and shell.Pill','基于 shell.Badge 与 shell.Pill 的内联圆点/计数徽标与柔和/实心状态标签','square'],
    ['tooltip_demo','TT','Tooltip','提示气泡','Anchored short hint bubbles through shell.Tooltip with safe-area clamping, singleton replace and idempotent close','基于 shell.Tooltip 的锚点提示气泡：安全区夹紧、单例替换与幂等关闭','square'],
    ['skeleton_demo','SK','Skeleton','骨架屏','Loading placeholder blocks through shell.Skeleton with card/lines/avatar presets, shimmer, and swap to shell.Card','基于 shell.Skeleton 的骨架屏加载占位：card/lines/avatar 预设、微光呼吸与加载完成切换至 shell.Card','square'],
    ['icon_button_demo','IB','Icon Button','图标按钮','Media control strip through shell.IconButton with neutral/primary/danger tones, disabled toggle and size cycling','基于 shell.IconButton 的媒体控制条：neutral/primary/danger 色调、禁用切换与尺寸轮换','square'],
    ['card_demo','CD','Card Tones','卡片色调','Four shell.Card tones (surface/accent/danger/success) with disabled lock, tap counter and live theme switching','四色 shell.Card（surface/accent/danger/success）：禁用锁定、点击计数与实时主题切换','square'],
    ['stack_demo','SL','Stack Layout','响应式堆叠','Responsive flex container through shell.Stack with live direction signal, justify cycle and theme.spacing gap','基于 shell.Stack 的响应式布局容器：实时方向信号切换、主轴对齐轮换与主题 spacing 间距联动','square'],
    ['divider_demo','DV','Divider Gallery','分割线展示','Solid, inset, dashed and vertical separators through shell.Divider with variant cycling and live theme repaint','基于 shell.Divider 的实线、缩进、虚线与竖向分割线展示，支持样式轮换与实时主题重绘','square'],
    ['banner_demo','BN','Banner Demo','通知横幅','Inline info/success/warning/danger notification bars through shell.Banner with action buttons, dismiss and restore','基于 shell.Banner 的内联四色通知横幅（info/success/warning/danger），支持操作按钮、关闭与一键恢复','square'],
    ['avatar_demo','AV','Avatar Demo','头像组件','Circle and rounded avatars through shell.Avatar with sm/md/lg sizes, label initials, deterministic theme colors and presence dots','基于 shell.Avatar 的圆形与圆角头像展示：sm/md/lg 尺寸、姓名首字母推导、确定性主题底色与在线状态徽标','square'],
    ['empty_state_demo','ES','Empty State','空状态组件','Centered empty-data placeholder through shell.EmptyState with glyph badge, tone tinting, 0..2 action buttons and scene cycling','基于 shell.EmptyState 的居中空状态占位展示：圆标字符、四色色调、0..2 个操作按钮与多场景切换','square'],
    ['table_demo','TB','Table Demo','数据表格','Static data table through shell.Table with fixed/auto column allocation, right-aligned numbers, zebra striping, tone rows and width reallocation','基于 shell.Table 的静态数据表格展示：固定/自适应列宽分配、数字右对齐、斑马纹、语义色调行与宽屏/窄屏列宽重分配','square'],
    ['timeline_demo','TL','Timeline Demo','垂直时间线','Vertical timeline through shell.Timeline with filled and outline tone dots, connecting rail lines, right-aligned timestamps and live rail width switching','基于 shell.Timeline 的垂直时间线展示：实心/空心语义圆点、连续轨道竖线、右侧时间戳与轨道宽度实时重排','square'],
    ['description_list_demo','DL','Description List','键值描述列表','Key-value lists through shell.DescriptionList with device/network/about panels, right/left value alignment and zebra striping','基于 shell.DescriptionList 的键值描述列表：设备/网络/关于三张面板、左右值对齐切换与斑马纹','square'],
    ['bar_chart_demo','BC','Bar Chart','柱状图','Vertical bar chart through shell.BarChart with three datasets, solid/ghost styles, value labels and tappable bars','基于 shell.BarChart 的垂直柱状图：三组数据、实心/空心样式、数值标签与可点击柱体','square'],
    ['line_chart_demo','LC','Line Chart','折线图','Multi-series line chart through shell.LineChart with axes, gridlines, gap-broken series, dots and a legend toggle','基于 shell.LineChart 的多序列折线图：坐标轴、网格线、断点序列、点标记与图例切换','square'],
    ['calendar_demo','CD','Calendar','月历组件','Static month grid through shell.Calendar with leap-year dates, weekday headers, selected/today rings, tone marks and width reallocation','基于 shell.Calendar 的静态月历网格：闰年日期、星期表头、选中/今日圈、语义圆点与列宽重分配','square'],
    ['stat_demo','ST','Stat Grid','指标网格','KPI metric grids through shell.Stat with three panels, tone-coded values, 2/3/4-column layout and live rearrangement','基于 shell.Stat 的 KPI 指标网格：三套面板、语义色调值、2/3/4 列布局与实时重排','square'],
    ['pagination_demo','PG','Pagination','分页控件','Static pagination bar through shell.Pagination with 3/12/50 page scales, ellipsis folding, arrow states and maxButtons 5/7 toggle','基于 shell.Pagination 的静态分页控件：3/12/50 页规模、省略号折叠、箭头禁用态与 maxButtons 5/7 切换','square'],
    ['gauge_demo','GA','Gauge','径向仪表','Radial semicircle meter through shell.Gauge with battery, ticked speed and multi-segment storage dials, 180/240 sweep toggle and +10 value stepping','基于 shell.Gauge 的径向半圆仪表盘：电池、刻度速度与多分段存储三组仪表、180/240 度弧角切换与 +10 数值步进','square'],
    ['rating_demo','RT','Rating','星级评分','Star rating display and interactive picker via shell.Rating with read-only 4.5 product, interactive service RATED k/5, 10-star score, 20/32px size and tone toggles','基于 shell.Rating 的星级评分条：只读 4.5 星商品、可点击实时回显 RATED k/5 服务评分、10 星基准以及 20/32px 尺寸与色调切换','square'],
    ['toolbar_demo','TR','Toolbar','顶部工具条','Top header action bar via shell.Toolbar with INBOX subtitle/status, centered DETAIL danger action and divider-free SELECT with disabled slot','基于 shell.Toolbar 的顶部工具条：INBOX 副标题与状态行、居中 DETAIL 危险动作、无分割线 SELECT 禁用态与动作回显','square'],
    ['tree_demo','TE','Tree','层级树','Hierarchical file browser tree via shell.Tree with 3-level expand/collapse, EXPAND all toggle, 448/360 WIDE truncation and row toggle echo','基于 shell.Tree 的层级文件树：三层展开折叠、全展/全收切换、448/360 宽度缩进截断与点击回显','square'],
    ['breadcrumb_demo','BR','Breadcrumb','面包屑导航','Horizontal path navigation bar via shell.Breadcrumb with 5-level trail, disabled segment, 448/360 collapse preview and segment selection echo','基于 shell.Breadcrumb 的水平路径面包屑条：5 级路径、禁用段、448/360 宽度折叠预览与段落点击回显','square'],
    ['menu_demo','MN','Menu','下拉菜单','Dropdown and context menu panels via shell.Menu with titled FILE shortcuts, untitled CONTEXT disabled item, dividerBefore and highlight tracking','基于 shell.Menu 的下拉与上下文菜单面板：带标题 FILE 快捷键、无标题 CONTEXT 禁用项、分隔线与高亮跟随','square'],
    ['number_input_demo','NI','NumberInput','数值输入','Controlled numeric input and stepper row via shell.NumberInput with QTY/PRICE/TEMP scenarios, prefix/unit/format, boundary disable and 52/40 button size toggle','基于 shell.NumberInput 的受控数值输入与步进行：QTY/PRICE/TEMP 三场景、前缀/单位/格式化、边界禁用与 52/40 按钮尺寸切换','square'],
    ['chip_group_demo','CH','ChipGroup','标签芯片','Filter and tag chip collection via shell.Chip and shell.ChipGroup with flow wrapping, single/multiple mode toggle, disabled chip and selection readout','基于 shell.Chip 与 shell.ChipGroup 的标签过滤芯片组：流式换行、单选/多选模式切换、禁用芯片与选中项回显','square'],
    ['imu_poll','IM','IMU Poll','惯性采样','Poll raw X/Y/Z axes at 1 Hz; browser stub reports unavailable','1 Hz 轮询 X/Y/Z 原始轴；浏览器桩显示不可用','square'],
    ['fitness','◎','Fitness','运动环','Triple activity rings with IMU step estimation and simulated HR','三环运动仪表：IMU 计步近似与模拟心率','round'],
    ['simon','SM','Simon','西蒙','Four-pad colour sequence memory; best round saved to KV','四色序列记忆；最佳轮数存入 KV','round'],
    ['device_monitor','DM','Device Monitor','设备监控','PMIC rails, die temp, IMU, WiFi/BLE and storage gauges','PMIC 电压、芯片温度、IMU、WiFi/BLE 与存储仪表盘','round'],
    ['ai_chat','AI','AI Chat','AI 对话','Three-prompt chat client; browser shows a labelled demo reply','三条预设提问的对话客户端；浏览器显示标注的演示回复','square'],
    ['web_config','WC','Web Config','网页配置','LAN web form to set card mode and start letter','局域网网页表单设置卡片模式与起始字母','square'],
    ['ws_echo','WS','WebSocket Echo','WebSocket 回显','WebSocket echo via the scoped browser stub','浏览器桩上的 WebSocket 回显演示','square'],
    ['fluid_sph','FS','SPH Fluid','SPH 流体','Real SPH pressure and viscosity solver','真实 SPH 压力与粘滞求解','square'],
    ['mobile_motion','MM','Mobile Motion','手机动效','Momentum list, edge drawer, press ripple and page slide','动量列表、侧边抽屉、按压涟漪与页面滑动','square']
  ];
  // r169: LUME_SOURCES is the authoritative catalog; `examples` holds display
  // metadata only (7-tuple: id, icon, en, zh, descEn, descZh, shape). Both the
  // picker and the editor dropdown derive from the catalog, so the rendered
  // list can no longer drift from the manifest.
  // r377: separate the app list into Apps / Components / Developer so desktop-
  // paradigm component demos and dev tools do not masquerade as wrist apps in
  // the default grid. Only explicit overrides listed here move out of "Apps";
  // anything not listed stays an app.
  const CATEGORY = {
    components: ['gestures','keyboard_demo','controls_demo','color_demo','shell_demo','sparkline_demo','list_reorder','list_swipe','actionsheet_demo','text_field_demo','date_picker_demo','tabs_demo','range_slider_demo','spinner_demo','prefs_demo','accordion_demo','badge_pill_demo','tooltip_demo','skeleton_demo','icon_button_demo','card_demo','stack_demo','divider_demo','banner_demo','avatar_demo','empty_state_demo','table_demo','timeline_demo','description_list_demo','bar_chart_demo','line_chart_demo','stat_demo','pagination_demo','gauge_demo','rating_demo','toolbar_demo','tree_demo','breadcrumb_demo','menu_demo','number_input_demo','chip_group_demo'],
    developer: ['power_demo','svg_icon','adc_meter','crypto_check','archive_view','img_view','vec_demo','frame_budget','bezier_picker','spring_tuner','compress_roundtrip','perf_jsstats','imu_poll','device_monitor','web_config','ws_echo']
  };
  const CATEGORY_OF = (function () {
    const map = new Map();
    CATEGORY.components.forEach(n => map.set(n, 'components'));
    CATEGORY.developer.forEach(n => map.set(n, 'developer'));
    return map;
  })();
  const GROUP_ORDER = ['apps', 'components', 'developer'];
  const GROUP_LABELS = {
    apps:      { en: 'Apps',       zh: '应用' },
    components:{ en: 'Components', zh: '组件演示' },
    developer: { en: 'Developer',  zh: '开发者工具' }
  };
  function catalogNames() {
    const names = examples.map(entry => entry[0]).filter(name => Object.hasOwn(LUME_SOURCES, name));
    const seen = new Set(names);
    for (const name of Object.keys(LUME_SOURCES)) {
      if (!seen.has(name)) { names.push(name); seen.add(name); }
    }
    return names;
  }
  function meta(name) {
    return examples.find(entry => entry[0] === name) || [name, '?', name, name, name, name, 'square'];
  }
  const device = document.querySelector('#device');
  const wrap = document.querySelector('.device-wrap');
  const shapeButtons = [...document.querySelectorAll('[data-screen-shape]')];
  const safeToggle = document.querySelector('#safe-area-toggle');
  // r229: round mode now injects a native 466x466 __lumeScreen (r227 migrated
  // all 29 apps that cannot run at 466); square mode keeps 480x480. This is the
  // single screen state read by resize(), dispatch() and startScript().
  let logicalScreen = { w: 480, h: 480 };
  let savedShape = 'square';
  try { savedShape = localStorage.getItem('lume-screen-shape') === 'round' ? 'round' : 'square'; } catch (error) { /* storage disabled */ }
  let currentShape = savedShape;
  function appShape(name) {
    const entry = examples.find(item => item[0] === name);
    const s = entry && entry[6];
    if (s === 'round' || s === 'square') return s;
    return savedShape || 'square';
  }
  function setShape(shape, opts = {}) {
    const next = shape === 'round' ? 'round' : 'square';
    const changed = next !== currentShape;
    currentShape = next;
    const round = next === 'round';
    logicalScreen = round ? { w: 466, h: 466 } : { w: 480, h: 480 };
    wrap.classList.toggle('round', round);
    shapeButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.screenShape === next)));
    device.setAttribute('aria-label', round ? 'Lume round screen' : 'Lume rounded square screen');
    if (safeToggle) {
      safeToggle.hidden = !round;
      if (!round) {
        wrap.classList.remove('show-safe');
        safeToggle.setAttribute('aria-pressed', 'false');
      }
    }
    if (opts.persist) {
      savedShape = next;
      try { localStorage.setItem('lume-screen-shape', next); } catch (error) { /* storage disabled */ }
    }
    resize();
    if (opts.restart && changed && session) {
      if (mode === 'editor') runEditor();
      else if (Object.hasOwn(LUME_APPS, current)) startScript(LUME_APPS[current]);
    }
  }
  shapeButtons.forEach(button => button.addEventListener('click', () => setShape(button.dataset.screenShape, { persist: true, restart: true })));
  if (safeToggle) {
    safeToggle.addEventListener('click', () => {
      const on = !wrap.classList.contains('show-safe');
      wrap.classList.toggle('show-safe', on);
      safeToggle.setAttribute('aria-pressed', String(on));
    });
  }
  const list = document.querySelector('#app-list');
  const errorBox = document.querySelector('#error');
  const title = document.querySelector('#app-title');
  const renderer = new LumeRenderer(device, event => {
    try {
      if (event.type === 'press') session?.press(event.id);
      if (event.type === 'scroll') session?.scroll(event.id, event.y);
    } catch (error) { showError(error); }
  });
  let session = null, current = 'counter', generation = 0, mode = 'examples';
  const sourceCode = document.querySelector('#source-code');
  const sourcePicker = document.querySelector('#source-picker');
  const editorPanel = document.querySelector('#editor-panel');
  const examplesPanel = document.querySelector('#examples-panel');
  const firmwarePanel = document.querySelector('#firmware-panel');
  let esbuildReady;
  const shareStatus = document.querySelector('#share-status');
  const maxHashLength = 8192;
  const lessonPicker = document.querySelector('#lesson-picker');
  const lessonCard = document.querySelector('#lesson-card');
  let currentLesson = null;
  function t(en, zh) { return document.documentElement.lang === 'zh' ? zh : en; }
  function status(en, zh) { shareStatus.textContent = t(en, zh); }
  // r266: lessons are static content in lessons.js; the picker and task card
  // are rebuilt on lang changes (same MutationObserver path as renderList).
  function renderLessonPicker() {
    const keep = lessonPicker.value;
    lessonPicker.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = t('Choose a lesson...', '选择课程...');
    lessonPicker.append(placeholder);
    for (const lesson of LUME_LESSONS) {
      const option = document.createElement('option');
      option.value = lesson.id;
      option.textContent = t(lesson.title.en, lesson.title.zh);
      lessonPicker.append(option);
    }
    lessonPicker.value = keep;
  }
  function renderLessonCard() {
    lessonCard.replaceChildren();
    const lesson = LUME_LESSONS.find(item => item.id === currentLesson);
    if (!lesson) { lessonCard.hidden = true; return; }
    lessonCard.hidden = false;
    const heading = document.createElement('h3');
    heading.textContent = t(lesson.title.en, lesson.title.zh);
    const intro = document.createElement('p');
    intro.textContent = t(lesson.intro.en, lesson.intro.zh);
    const tasks = document.createElement('ol');
    for (const task of lesson.tasks) {
      const item = document.createElement('li');
      item.textContent = t(task.en, task.zh);
      tasks.append(item);
    }
    const check = document.createElement('p');
    check.className = 'lesson-check';
    const checkLabel = document.createElement('strong');
    checkLabel.textContent = t('Check yourself:', '自查：');
    check.append(checkLabel, document.createTextNode(' ' + t(lesson.check.en, lesson.check.zh)));
    const next = document.createElement('p');
    next.className = 'lesson-next';
    next.append(document.createTextNode(t('Next:', '下一步：')));
    for (const link of lesson.next) {
      const anchor = document.createElement('a');
      anchor.href = link.href; anchor.target = '_blank'; anchor.rel = 'noopener';
      anchor.textContent = t(link.en, link.zh);
      next.append(document.createTextNode(' · '), anchor);
    }
    lessonCard.append(heading, intro, tasks, check, next);
  }
  function loadLesson(id) {
    const lesson = LUME_LESSONS.find(item => item.id === id);
    if (!lesson) return;
    currentLesson = id;
    lessonPicker.value = id;
    setMode('editor');
    setShape('square', { persist: false, restart: false });
    sourceCode.value = lesson.source;
    renderLessonCard();
    runEditor();
  }
  async function encodeSource(source) {
    if (typeof CompressionStream !== 'function') return '#code0=' + encodeURIComponent(source);
    const stream = new Blob([new TextEncoder().encode(source)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
    return '#code=' + btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  }
  async function decodeSource(hash) {
    if (hash.startsWith('#code0=')) return decodeURIComponent(hash.slice(7));
    if (!hash.startsWith('#code=')) return null;
    if (typeof DecompressionStream !== 'function') throw Error('This browser cannot open compressed share links');
    const encoded = hash.slice(6).replaceAll('-', '+').replaceAll('_', '/');
    const binary = atob(encoded);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new TextDecoder().decode(await new Response(stream).arrayBuffer());
  }
  async function updateHash(source) {
    const hash = await encodeSource(source);
    if (hash.length > maxHashLength) { status('Source too large; share link unavailable.', '源码过大，分享链接不可用。'); return false; }
    history.replaceState(null, '', location.pathname + location.search + hash);
    shareStatus.textContent = '';
    return true;
  }
  function setMode(next) {
    mode = next;
    editorPanel.hidden = next !== 'editor'; examplesPanel.hidden = next !== 'examples';
    firmwarePanel.hidden = next !== 'firmware';
    document.querySelector('#editor-tab').setAttribute('aria-selected', String(next === 'editor'));
    document.querySelector('#firmware-tab').setAttribute('aria-selected', String(next === 'firmware'));
    document.querySelector('#examples-tab').setAttribute('aria-selected', String(next === 'examples'));
    if (next === 'firmware') { title.textContent = document.documentElement.lang === 'zh' ? '真机固件' : 'Real firmware'; return; }
    title.textContent = next === 'editor' ? (document.documentElement.lang === 'zh' ? '编辑器预览' : 'Editor preview') : meta(current)[document.documentElement.lang === 'zh' ? 3 : 2];
  }
  const gestures = new Set();
  function showError(error) { errorBox.hidden = false; errorBox.textContent = error?.stack || String(error); }
  function resize() {
    device.style.width = logicalScreen.w + 'px';
    device.style.height = logicalScreen.h + 'px';
    // Native viewport == native canvas in round mode (466 / 466 = 1): this is
    // only a responsive fit factor for narrower viewports, not a 466/480 map.
    device.style.transform = `scale(${wrap.clientWidth / logicalScreen.w})`;
  }
  new ResizeObserver(resize).observe(wrap); setShape(savedShape, { persist: false, restart: false });
  function startScript(script) {
    generation++;
    session?.destroy(); session = null;
    renderer.reset(); gestures.clear();
    errorBox.hidden = true; errorBox.textContent = '';
    const mine = generation;
    try {
      session = LumePlaygroundSession(script, {
        screen: { w: logicalScreen.w, h: logicalScreen.h },
        // r241: scoped demo stubs (e.g. ai_chat's prepared key + IP). Global
        // defaults stay honest so voice_assistant remains in DEMO mode.
        ...(window.LUME_DEMO_PRESETS?.[current] || {}),
        onMessage: message => {
          if (mine !== generation) return;
          if (message[0] === 'gesture') gestures.add(message[1]);
          if (message[0] === 'remove') gestures.delete(message[1]);
          renderer.apply(message);
        },
        onError: showError,
      });
      /* r316: expose the session clock so the gesture-clock Playwright check
       * can assert a real stall advances gesture time (not freezes it). */
      window.__lumeSimNow = () => session && session.simNowMs ? session.simNowMs() : 0;
    } catch (error) { showError(error); }
  }
  function select(name) {
    if (!Object.hasOwn(LUME_APPS, name)) { showError(new Error(`Missing bundle: ${name}`)); return; }
    current = name; setMode('examples');
    setShape(appShape(name), { persist: false, restart: false });
    list.querySelectorAll('button').forEach(button => button.setAttribute('aria-current', String(button.dataset.app === name)));
    startScript(LUME_APPS[name]);
  }
  /* r396: apps may import the optional runtime modules (`runtime/wrist.js`,
   * `runtime/shell.js`). They are side-effect IIFEs attached to `lume.ui.*`,
   * and the editor builds from esbuild `stdin`, which has no resolve directory
   * to read them from. Serve them from `window.LUME_MODULES`, emitted by
   * tools/playground/build.mjs; unknown modules keep failing loudly instead of
   * being silently ignored. */
  function runtimeModulePlugin() {
    return {
      name: 'lume-runtime-modules',
      setup(pluginBuild) {
        pluginBuild.onResolve({ filter: /(?:^|\/)runtime\/(?:wrist|shell)\.js$/ }, args => {
          const match = /(?:^|\/)(runtime\/(?:wrist|shell)\.js)$/.exec(args.path);
          return { path: match[1], namespace: 'lume-module' };
        });
        pluginBuild.onLoad({ filter: /.*/, namespace: 'lume-module' }, args => {
          const moduleSource = window.LUME_MODULES && window.LUME_MODULES[args.path];
          if (typeof moduleSource !== 'string') {
            return { errors: [{ text: `runtime module unavailable in the editor: ${args.path}` }] };
          }
          return { contents: moduleSource, loader: 'js' };
        });
      },
    };
  }
  async function runEditor() {
    setMode('editor');
    const source = sourceCode.value;
    try {
      await updateHash(source);
      if (!esbuildReady) esbuildReady = fetch('vendor/esbuild.wasm').then(r => { if (!r.ok) throw Error(`Wasm HTTP ${r.status}`); return r.arrayBuffer(); }).then(bytes => WebAssembly.compile(bytes)).then(wasmModule => esbuild.initialize({ wasmModule, worker: true }));
      await esbuildReady;
      const result = await esbuild.build({ stdin: { contents: source, sourcefile: 'app.js', loader: 'js' }, bundle: true, write: false, format: 'iife', platform: 'neutral', target: 'es2020', logLevel: 'silent', plugins: [runtimeModulePlugin()] });
      startScript(result.outputFiles[0].text);
    } catch (error) { showError(error); }
  }
  function renderList() {
    const zh = document.documentElement.lang === 'zh';
    list.replaceChildren();
    const names = catalogNames();
    const grouped = { apps: [], components: [], developer: [] };
    for (const name of names) grouped[CATEGORY_OF.get(name) || 'apps'].push(name);
    for (const group of GROUP_ORDER) {
      const members = grouped[group];
      if (!members.length) continue;
      const head = document.createElement('div');
      head.className = 'app-group-head';
      head.textContent = GROUP_LABELS[group][zh ? 'zh' : 'en'];
      list.append(head);
      for (const name of members) {
        const [, icon, en, cn, description, descriptionZh] = meta(name);
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'app-item'; button.dataset.app = name;
        button.setAttribute('aria-current', String(name === current));
        const symbol = document.createElement('span'); symbol.className = 'app-icon'; symbol.textContent = icon;
        const copy = document.createElement('span');
        const strong = document.createElement('strong'); strong.textContent = zh ? cn : en;
        const small = document.createElement('small'); small.textContent = zh ? descriptionZh : description;
        copy.append(strong, small); button.append(symbol, copy);
        button.addEventListener('click', () => select(name)); list.append(button);
      }
    }
    for (const option of sourcePicker.options) {
      const entry = examples.find(item => item[0] === option.value);
      if (entry) option.textContent = entry[zh ? 3 : 2];
    }
    renderLessonPicker();
    renderLessonCard();
    setMode(mode);
  }
  new MutationObserver(renderList).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  function gestureId(target, e) {
    const checkAncestors = start => {
      let element = start?.closest?.('[data-node-id]');
      while (element && device.contains(element)) {
        const id = Number(element.dataset.nodeId);
        if (gestures.has(id)) return id;
        element = element.parentElement;
      }
      return null;
    };
    const direct = checkAncestors(target);
    if (direct != null) return direct;
    // Match native LVGL / lume_render_hit pass-through: non-pressable decorative
    // overlays (e.g. mobile_motion native anim nodes) do not block gestures on
    // sibling targets underneath them.
    if (e && typeof document.elementsFromPoint === 'function') {
      for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
        if (!device.contains(el)) continue;
        const node = el.closest?.('[data-node-id]');
        if (node && node.classList.contains('pressable')) return null;
        const id = checkAncestors(el);
        if (id != null) return id;
      }
    }
    return null;
  }
  let pointer = null;
  function dispatch(kind, e, cancelled = 0) {
    if (!pointer || !session) return;
    const box = wrap.getBoundingClientRect(), scale = box.width / logicalScreen.w;
    /* r316: coalesced events may carry no clientX/clientY (only a timeStamp);
     * fall back to the dispatch target's last known position. */
    const cx = e.clientX ?? pointer.x, cy = e.clientY ?? pointer.y;
    if (e.clientX != null) { pointer.x = e.clientX; pointer.y = e.clientY; }
    const x = (cx - box.left) / scale, y = (cy - box.top) / scale;
    /* r316: prefer the browser's own sample time (same origin as
     * performance.now) when present so a replayed coalesced tail keeps its
     * real spacing; fall back to the session clock. */
    const t = (e.timeStamp > 0 && typeof e.timeStamp === 'number')
      ? e.timeStamp
      : (typeof session.simNowMs === 'function' ? session.simNowMs() : performance.now());
    try { session.gesture(pointer.id, kind, x, y, t, 0, cancelled); }
    catch (error) { showError(error); }
  }
  device.addEventListener('pointerdown', e => {
    const id = gestureId(e.target, e);
    if (id == null) return;
    pointer = { id, pointerId: e.pointerId, x: e.clientX, y: e.clientY };
    device.setPointerCapture(e.pointerId);
    dispatch(0, e);
  });
  device.addEventListener('pointermove', e => {
    if (pointer?.pointerId !== e.pointerId) return;
    /* r316: a coalesced pointermove batch (browsers merge moves under load)
     * arrives as ONE event whose timeStamp is the newest sample, so we lose
     * the intermediate positions and the gesture sees a single large jump.
     * Replay the coalesced tail through dispatch so the app follows 1:1 and
     * the swipe velocity keeps its real sample spacing. Falls back to the
     * single event on browsers without getCoalescedEvents. */
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
    if (events && events.length > 1) {
      for (const ce of events) dispatch(1, ce);
    } else {
      dispatch(1, e);
    }
  });
  device.addEventListener('pointerup', e => { if (pointer?.pointerId === e.pointerId) { dispatch(2, e); pointer = null; } });
  device.addEventListener('pointercancel', e => { if (pointer?.pointerId === e.pointerId) { dispatch(2, e, 1); pointer = null; } });
  for (const name of catalogNames()) {
    const entry = meta(name);
    const option = document.createElement('option'); option.value = name; option.textContent = document.documentElement.lang === 'zh' ? entry[3] : entry[2]; sourcePicker.append(option);
  }
  sourceCode.value = LUME_SOURCES.counter;
  sourcePicker.addEventListener('change', () => { sourceCode.value = LUME_SOURCES[sourcePicker.value]; });
  lessonPicker.addEventListener('change', () => loadLesson(lessonPicker.value));
  document.querySelector('#examples-tab').addEventListener('click', () => select(current));
  document.querySelector('#editor-tab').addEventListener('click', () => setMode('editor'));
  document.querySelector('#firmware-tab').addEventListener('click', () => setMode('firmware'));
  fetch('../wasm/fw/lume.json', { headers: { accept: 'application/json' } }).then(r => (r.ok ? r.json() : null)).then(manifest => {
    const note = document.querySelector('#firmware-version');
    const launch = document.querySelector('#firmware-launch');
    if (!manifest) { if (note) note.textContent = document.documentElement.lang === 'zh' ? '固件尚未构建，稍后再来。' : 'Firmware not built yet — check back soon.'; if (launch) launch.setAttribute('aria-disabled', 'true'); return; }
    if (note) note.textContent = (document.documentElement.lang === 'zh' ? '当前固件：' : 'Current firmware: ') + (manifest._note || 'lume');
  }).catch(() => {});
  document.querySelector('#run').addEventListener('click', runEditor);
  document.querySelector('#share').addEventListener('click', async () => {
    try {
      if (!await updateHash(sourceCode.value)) return;
      await navigator.clipboard.writeText(location.href);
      status('Link copied!', '链接已复制！');
    } catch (error) { showError(error); }
  });
  sourceCode.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); runEditor(); } });
  document.querySelector('#restart').addEventListener('click', () => mode === 'editor' ? runEditor() : startScript(LUME_APPS[current]));
  renderList(); select(current);
  if (location.hash.startsWith('#code=' ) || location.hash.startsWith('#code0=')) {
    if (location.hash.length > maxHashLength) showError(new Error('Share link is too long'));
    else decodeSource(location.hash).then(source => { sourceCode.value = source; setMode('editor'); setShape(savedShape, { persist: false, restart: false }); return runEditor(); }).catch(showError);
  }
})();
