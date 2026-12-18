# OneTab Tabletop

单页 HTML 桌游集：每个游戏一个独立 HTML 文件，零外部依赖（Three.js 已内联，场景与可见 UI 均由 Three.js 渲染，纹理用 Canvas 运行时烘焙为 CanvasTexture）。

## Project
- 入口：`games/game_index.html`（菜单）、`games/glory_&_gems.html`（《荣光宝石商》成品）、`games/spirit_stone_clash.html`（《灵石争锋》成品，规则与母本逐条对齐）、`games/catan.html`（《卡坦岛》成品，原版 Catan 基础版 3–4 人规则）、`games/bubuweiying.html`（《步步为营》成品，3D 墙棋 Quoridor 2–4 人）、`games/weiqi.html`（《围棋 3D》）、`games/wuziqi.html`（《五子棋 3D》）
- 技术栈：原生 HTML/CSS/JS + 内联 Three.js r149，无构建、无包管理器
- 界面语言：简体中文；移动端触屏优先

## Commands
- 运行：直接用浏览器打开 `games/glory_&_gems.html` 或 `games/game_index.html`（无构建步骤）
- 测试：`node --test tests/weiqi_rules.test.js tests/chinese_chess_rules.test.js tests/wuziqi_rules.test.js tests/spirit_stone_clash_rules.test.js tests/catan_rules.test.js tests/bubuweiying_rules.test.js`
- 语法验证（Node 检查所有 `<script>` 块）：
  `node -e 'const fs=require("fs");const h=fs.readFileSync("games/glory_&_gems.html","utf8");const re=/<script[^>]*>([\s\S]*?)<\/script>/gi;let m;while((m=re.exec(h))){if(m[1].trim())new Function(m[1]);}console.log("JS syntax OK")'`

## Architecture
- 单文件结构：`<style>`（仅页面容器与基础规则）+ 内联 Three.js（压缩）+ 多个 `<script>` 块（数据层 / 规则引擎 / 纹理工厂 / 世界场景 / UI 场景 / 输入层 / 流程与音频存储）
- `games/glory_&_gems.html` 关键模块：
  - 数据层：`COLORS` / `COLOR_INFO` / `CARD_DEFS` / `NOBLE_DEFS` / `PLAYER_THEMES` / `POS_THEME`
  - 规则引擎：`newGame`、动作与胜利判定
  - 席位：`panelForPlayer(n, i)` 返回 0下 / 1上 / 2左 / 3右；`POS_THEME` 固定方位→颜色（下=绿 上=红 左=紫 右=蓝）
  - 交互：`Home`（首页）、`GameScreen`（对局）、`AISetupModal`（人机配置）、`AI`（自动回合）
- `games/catan.html` 关键模块（脚本块 2 = 规则内核，脚本块 3 = 渲染 / UI / 流程 / 输入）：
  - 规则内核（纯函数，Node 可直接单测）：`buildTopology()` 生成 19 格 / 54 顶点 / 72 边 / 9 港口；`newGame`、`setupPlaceSettlement` / `setupPlaceRoad`、`rollDice` / `produceFor`、`doDiscard`、`moveRobber` / `doSteal`、`tradeBank` / `makeOffer` / `counterOffer` / `acceptTrade`、`buildRoad` / `buildSettlement` / `buildCity` / `buyDev`、`playDev` / `placeDevRoad`、`longestRoadLength` / `updateLongestRoad` / `updateLargestArmy`、`validateState` / `stripForSave`
  - 渲染：`worldScene`（地形 / 数字片 / 港口 / 强盗 / 建筑 / 高亮 / 浮字，全部 Canvas 烘焙纹理）+ `uiScene`（HUD / 抽屉 / 弹层 / 交接遮罩）+ `fxScene`（骰子动画）
  - 交互：`ui` 状态对象 + `doAction(id)` 统一派发；`onBoardTap` 负责棋盘最近合法目标命中与非法原因提示；`window.__catan` 为测试钩子
  - 存档：`catan_save_v1`（每个原子动作后写入，`validateState` 校验守恒与拓扑，`catan_settings_v1` 保存设置）
- `games/bubuweiying.html` 关键模块（脚本块：`BBWY_RULES` 规则 / 渲染 / UI / 流程）：
  - 规则内核（纯函数，Node 可直接单测）：`BBWY_RULES.createGame`、`legalPawnMoves`（step / jump / jumpAside）、`validateWall`（NO_WALLS → OUT_OF_BOUNDS → OVERLAP → CROSS → BLOCKS_PATH）、`previewWall`、`movePawn` / `placeWall`（返回 `{ok,state,events}`，事件 PAWN_MOVED / WALL_PLACED / TURN_BEGIN / GAME_OVER）、`distances`、`stateKey`、`serialize` / `deserialize`；BigInt 位集表示 128 个挡板槽位（64 H + 64 V，`bitIndex(r,c)=r*8+c`）；4 席 朱(下) / 琥(左) / 靛(上) / 松(右)，2 人局座位 [0,2] 各 10 板，4 人局各 5 板
  - 渲染：`worldScene`（透视相机：木案台 / 青毡垫 / 榫卯木盘 / 格砖 InstancedMesh / 车旋木兵 LatheGeometry / 挡板 ExtrudeGeometry / 目标线光带 y=0.168 / 落点与槽位提示 / 虚子与浮墙）+ `uiScene`（正交相机：首页 / HUD / 席位带 / 弹层，全部 CanvasTexture 缓存）；围坐视角世界全屏渲染，`applyWorldViewRemap` 把投影视锥重映射到 `sit.boardRect`（`boardIntersect` / `projectPoint` 相应走全屏 NDC）
  - 视角与朝向 UI：`computeSitLayout(L,'2p'|'4p')` 生成四边带占位（下 0 / 左 −90° / 上 180° / 右 +90°，`localCenterToGlobal` / `localRectToGlobal` / `addUIPlaneRot` / `addUIRotHit` 旋转摆放与命中）；`buildSitAroundUI` = 行动席 `buildSitDock`（本侧展开操作坞）+ 其余 `addSitStrip`（紧凑席位条）；`sitBannerPlace` 让回合横幅贴在下一席一侧并旋转；`effectiveView()`：auto 竖屏=follow、横屏=fixed；4 人竖屏 fixed 不可用（自动回退 follow，开局设置置灰）
  - 流程与交互：`dispatch(action, payload)` 统一派发；`dispatch` 内 `settings:toggle 'viewMode'` 循环 auto→fixed→follow；双击同一合法落点 = 确认（`onPointerUp` boardMove）；预演（浮子 / 浮墙 / 路径）先确认再落子；`settings.viewMode` follow 时镜头随执手旋转 `az=-90*seat`
  - 存档：`bbwy_save_v1` / `bbwy_settings_v1` / `bbwy_records_v1`（强校验，坏档静默清除）；测试钩子 `window.__bbwy`

## Rendering (mandatory · 游戏开发指导)
- **场景与可见 UI 一律使用内联 Three.js 渲染，与系列其他作品统一**：不得用纯 HTML/DOM/CSS 排版游戏场景或可见界面（HUD、托盘、按钮、弹层、结算页等），也不得用 Canvas 2D 直接绘制最终画面。
- **管线骨架**：单文件内联 Three.js r149 UMD + 全屏唯一 `<canvas>` + `WebGLRenderer`；`worldScene`（正交相机：棋盘 / 地图 / 棋子等游戏世界）与 `uiScene`（正交相机：全部 HUD / 按钮 / 托盘 / 弹层）分两遍合成：`renderer.autoClear = false; renderer.clear(); renderer.render(worldScene, worldCam); renderer.clearDepth(); renderer.render(uiScene, uiCam);`，UI 永远在最上层。
- **UI 层**：固定设计逻辑分辨率（竖屏 750×1334 / 横屏 1334×750 逻辑单位，contain + 安全区适配）；所有可见控件是 `uiScene` 中的 `PlaneGeometry` / `ShapeGeometry` 网格 + `CanvasTexture` / 材质；纹理按 `组件类型 + 状态 + 文本 + 逻辑尺寸` 缓存，禁止每帧创建纹理或上传像素；静止时停帧，仅在输入 / 动画 / resize 时渲染。
- **纹理烘焙**：棋盘、地图、纸纹、卡面、棋子、文字标签、按钮态统一在**离屏 Canvas 2D** 程序化绘制后上传为 `THREE.CanvasTexture` 缓存复用（Canvas 2D 只做离线纹理烘焙）；`<style>` 只保留全屏容器、`touch-action`、禁止滚动 / 选择 / 点击高亮等页面级规则。
- **输入**：所有点按经 `renderer.domElement` 的 Pointer Events → 相机反投影 / `Raycaster` / 逻辑矩形命中 → 统一 `dispatch(action, payload)`；热区与 Three.js 绘制共用同一套布局数据，不依赖 DOM 事件冒泡与 CSS 盒模型；全屏画布 `touch-action: none`。
- **无障碍**：读屏与键盘 Tab 可维护一份**视觉隐藏的 DOM 动作镜像**（`aria-label` 按钮 + `aria-live` 播报，1px 裁剪，不参与画面绘制 / 布局 / 命中）；不得出现可见 DOM 控件。
- **体积基线**：内联 three.js 约 +608 KB，单文件通常 700 KB~1 MB；新游戏目标 ≤ 900 KB（复杂作品可放宽，但不得移除内联 Three.js）。
- **参考实现**：`games/weiqi.html`、`games/chinese_chess.html`、`games/wuziqi.html`、`games/glory_&_gems.html`；最新全 Three.js UI（`worldScene + uiScene`、纹理烘焙、输入层、隐藏动作镜像、测试钩子）范例见 `docs/jiuzhou_yicheng/conceptual design.md` §6.1~6.2 与 `docs/blokus/conceptual design.md` §6.1~6.2。

## Conventions
- 每个游戏保持单文件，禁止外部资源与网络依赖
- 界面文案简体中文
- **场景与可见界面必须用内联 Three.js 渲染（见 Rendering）**，不得用纯 HTML/DOM 搭场景或 UI
- 玩家主题色只通过 `p.theme`（`PLAYER_THEMES[POS_THEME[panelForPlayer(...)]]`）读取，勿按玩家编号直接取色
- 规则内核与渲染 / 存储解耦：纯逻辑函数不依赖 Three.js、DOM 或 localStorage，便于 Node 单测直接复用

## Notes
- 全屏：实现集中在 `dispatchTap` 之前的「全屏」小节（`isFullscreenActive` / `requestAppFullscreen` / `toggleAppFullscreen` / `onFullscreenChanged`）。**仅首页底部有入口**（点击键 `ui:fullscreen`，圆形图标由 `fsBtnTex(d, active)` 按全屏状态画「进入 / 退出」两种图标）；对局页与结算页刻意不设全屏按钮。状态变化经 `onFullscreenChanged → resize()` 防抖重建当前屏以刷新图标。iOS Safari 无元素全屏 API，降级为 `showToast` 引导「添加到主屏幕」。
- 中国象棋 / 围棋 / 五子棋的首页右上角另有 DOM 全屏按钮 `#hm-fullscreen.hm-fs`，放在 `#home-menu` 内（随首页显隐，对局页不显示）；状态由 `syncFullscreenBtn()` 同步（`.on` 切图标、「全屏 ↔ 退出全屏」文案与 `aria-pressed`），`initFullscreenEvents()` 监听全屏事件，`fsUnavailable()` 给出浏览器降级提示。**该 DOM 按钮属于历史遗留**：新增游戏不得再仿照，改动这些页面时优先迁入 `uiScene`。
