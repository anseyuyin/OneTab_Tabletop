# 单页桌游集 OneTab Tabletop

✨ 轻量级 HTML 桌游集。坚持「一游戏一文件」原则，所有样式与逻辑零依赖内联。专为移动端多人场景设计，强调快速开局与亲密互动，让数字桌游回归线下面对面的温度。

✨ A lightweight collection of HTML board games built on a "one game, one file" philosophy — zero external dependencies, fully self-contained, and mobile-first. Designed for local multiplayer on a single tablet or phone, it puts the warmth of face-to-face tabletop gaming back into your browser.

> **一台设备，三五好友，无限欢乐。**
> **One Device. Many Players. Infinite Fun.**

---

## 在线试玩 Play Online

<a href="https://anseyuyin.github.io/OneTab_Tabletop/games/game_index.html"><img src="https://img.shields.io/badge/🎲_启动游戏菜单-点击试玩-brightgreen?style=for-the-badge" alt="启动游戏菜单"></a>

通过 GitHub Pages 托管，无需下载安装，打开浏览器即可游玩。

---

## 特性 Features

- **一游戏一文件**：每个游戏都是独立的单文件 HTML，双击即玩，无需安装、无需联网、无需构建。
- **零外部依赖**：引擎与素材全部内嵌（Three.js 已打包进文件，纹理均为 Canvas 运行时绘制）。
- **移动端优先**：为手机 / 平板触屏交互深度优化，横竖屏与桌面窗口自动重排。
- **同屏多人**：所有玩家共用一台设备轮流操作，四边坐席布局让每位玩家都有正对自己的界面。
- **即开即玩**：无账号、无房间、无联机配置，打开就能开局。

---

## 游戏目录 Games

当前收录：**7 款成品**（更多游戏可在游戏菜单中浏览）。

### 📋 游戏菜单 Game Menu

> `games/game_index.html`

所有游戏的统一入口：卡片式展示全部已实现游戏，支持搜索与筛选，移动端友好。

### ✅ 荣光宝石商 Glory & Gems

> `games/glory_&_gems.html`（约 800 KiB / 819 KB，单文件）

一款 2~4 人同设备轮流的宝石商人桌面游戏。收集宝石、购买发展卡、吸引贵族，率先获得 15 分并完成本轮者获胜。

- **核心玩法**：五种宝石（钻石 / 蓝宝石 / 祖母绿 / 红宝石 / 黑曜石）+ 万能黄金；三级发展卡 90 张提供永久折扣；贵族卡按玩家人数随机登场。
- **四边坐席**：上 / 下 / 左 / 右四个玩家面板，文字分别朝向各坐席玩家（下方正立、上方倒置、左右侧转）。
- **触屏交互**：点击 + 文本提示 + 按钮执行，可选目标边缘发光（绿 = 可选，蓝 = 已选中）。
- **附加功能**：人机对战（AI 对手）、对局记录回看、音效与动画表现、内置玩法说明。

### ✅ 中国象棋 3D Chinese Chess

> `games/chinese_chess.html`（约 710 KiB，单文件）

1~2 人同设备的真 3D 中国象棋：透视相机、实时光照阴影、PBR 木质棋盘与车削立体棋子，支持人机四档难度与同机双人对弈。

- **完整规则**：蹩马腿 / 塞象眼 / 炮架 / 将帅照面 / 送将拦截；将死、困毙判负；三次重复与长将判负、60 回合自然限着。
- **真 3D 场景**：`LatheGeometry` 立体棋子 + PCF 软阴影 + 程序化木纹纹理，竖屏自动放大 FOV 占满高度。
- **四档 AI**：手写 Alpha-Beta + 静态搜索 + 置换表 + 迭代加深限时，逐层让帧不卡顿（简单 / 普通 / 困难 / 大师）。
- **对局体验**：中文纵线记谱面板、选中高亮与合法落点、吃子动画、悔棋 / 提示 / 认输 / 暂停、断点续局、50 条对局记录与逐步回放、手柄键盘导航。

### ✅ 围棋 3D Weiqi / Go

> `games/weiqi.html`（约 720 KiB，单文件）

1~2 人同设备的真 3D 围棋：中式竹林庭院里青石石桌承托木盘，蛤贝白子与那智黑石正俯视角对弈，9 / 13 / 19 路任选，支持让子、贴目与人机四档难度。

- **完整规则**：气与连通块提子、禁入点（自杀）、打劫（Zobrist 全局同形禁着 superko）、停一手、中国规则数子法结算（死子标记双方确认、公气中立、贴目参与胜负）。
- **真 3D 场景**：`LatheGeometry` 双凸透镜棋子（InstancedMesh 实例化渲染 361 子）+ 程序化青石石桌 / 木盘 / 棋笥 / 石板地面 / 实例化竹林 + PCF 软阴影，正俯视角下双指捏合（或滚轮）缩放、双击复位，取景按 UI 留白自适应。
- **四档 AI**：手写候选点启发 + 真眼检测 + 轻量 MCTS（UCB1 + 分片让帧，单着 ≤ 1.3 s 不卡顿），自动停一手与认输，开局书与微随机避免千局一面；9 路中坚档可稳定战胜初学者。
- **对局体验**：幽灵子预览与合法提示、最后一手朱红标记、打劫脉冲提示、提子飞子动画、形势判断估算、手数数字片（最近 80 手）、棋谱面板与逐步回放、数子面板实时目数、断点续局、50 条对局记录、手柄键盘导航。
- **画质三档**：低（渲染倍率 1.25× / 1024 硬阴影 / 精简远景，省电流畅）、中（1.6× / 2048 软阴影，默认均衡）、高（2× / 软阴影 / 完整细节），首次运行按设备自动选档，对局中切换不丢子。

### ✅ 灵石争锋 Spirit Stone Clash

> `games/spirit_stone_clash.html`（约 1.5 MB，单文件 · 内联 Three.js r149 + 10 张内嵌仙侠立绘）

《荣光宝石商》的修仙主题姊妹作，规则与数值逐条对齐：2~4 人同设备轮流问道，采五行灵石、修 90 张道法卡、结仙缘，道行先达 15 引动飞升天劫。

- **五行灵石**：庚金（菱形）/ 癸水（水滴）/ 甲木（叶）/ 离火（焰）/ 玄土（方印）+ 混沌元石；令牌带汉字、形状、纹样，不必只靠颜色辨识。
- **90 张道法卡**：凡阶功法 40 / 玄阶法宝 30 / 天阶神通 20（《诛仙剑阵》《太阿神剑》《玄黄息壤》…）；每张含品阶卡框、道行、提供灵脉与费用点。
- **10 位仙门尊使**：复用母本立绘并新增名号铭牌（丹枫元君、春霆真君、金阙道主…），每位 +3 道行。
- **完整数字版体验**：四边道席、费用明细预览、盲拓查看、尊使择一、飞升榜结算、封存续局、对局记录、内置五卷规则卷宗、WebAudio 合成音效。
- **演道傀儡**：四档人机（简单 / 普通 / 困难 / 噩梦），可任意席位混搭真人；可选变体「五行夺灵」默认关闭。
- **测试**：`node --test tests/spirit_stone_clash_rules.test.js`（数据 / 文档 parity、规则内核、单文件校验）。

### ✅ 卡卡颂 Carcassonne

> `games/carcassonne.html`（约 730 KiB，单文件 · 内联 Three.js r149）

经典拼板桌游：72 张标准板块拼接城堡、道路与田野，随从争夺区域；2~5 人同屏或人机对战，完整终局计分。

### ✅ 卡坦岛 Catan

> `games/catan.html`（约 870 KB，单文件 · 内联 Three.js r149）

3~4 人同设备轮流的经典拓荒建设桌游：严格参照原版 Catan 基础版规则，在 19 块六边形组成的卡坦岛上建定居点、修道路、升级城市，用资源交易与发展卡争夺 10 分。

- **完整规则**：官方新手固定布局 + 官方随机布局（地形洗混、数字沿螺旋跳过沙漠、港口随机）；蛇形两轮起始放置与起始资源；掷骰产出（定居点 1 / 城市 2，强盗地块不产）；7 的弃牌（>7 张弃半向下取整）→ 移强盗（不能原地）→ 偷 1 张；银行 4:1、港口 3:1 / 2:1、玩家间报价—交接—回应—还价交易；道路 / 定居点 / 城市 / 发展卡建造；骑士、胜利点、道路建设、丰年、垄断全部效果；最长道路 / 最大军队动态判定；10 分胜利与结算揭示。
- **同屏隐私与交接**：全屏交接遮罩 + 私有手牌托架，手牌 / 发展卡仅在本人视角显示；玩家条只展示公开信息，结算时揭示所有胜利点卡。
- **全 Three.js 界面**：六边形岛（地形 / 数字片 / 港口 / 强盗 / 建筑 / 高亮与浮字）由 `worldScene` 渲染，顶栏、玩家条、阶段条、手牌托架、操作栏、交易 / 建造 / 发展卡抽屉、弹层、交接遮罩与结算页全部为 `uiScene` 中的 Three.js 网格与 CanvasTexture；支持竖屏 / 横屏 / 桌面自适应、双指捏合缩放与拖动平移。
- **细节体验**：两段式确认、合法目标脉冲高亮、顶点收益预览、骰子动画与产出浮字、骰子历史、行动日志（宽屏）、自动存档续局、WebAudio 合成音效、键盘快捷键、读屏播报镜像。
- **测试**：`node --test tests/catan_rules.test.js`（25 项：拓扑与官方地图、起始放置、产出与银行不足、7 的结算、建造、发展卡、交易、特殊卡、胜利时机、存档校验）。

### ✅ 步步为营 Quoridor 3D

> `games/bubuweiying.html`（约 880 KB，单文件 · 内联 Three.js r149）

2~4 人同设备的真 3D 墙棋（Quoridor 数字版）：胡桃木案台与青毡垫上摆着榫卯木盘、象牙格砖与车旋木兵，每回合走一格（可跳子）或放一块挡板，抢先把棋子走到对面底线。

- **完整规则**：9×9 棋格、64+64 挡板槽位位集；直走 / 正面跳 / 斜跳、三子一线不可跳；挡板不重叠、不交叉、不可把任何一席封死（BFS 保留通路校验，违规即时标出受阻席位）；三次重复与连续 60 手无新墙和棋（可关）；2 人各 10 板 / 4 人各 5 板。
- **真 3D 场景**：透视相机 + PCF 软阴影 + ACES 色调映射；实时光照下的车旋木兵、木纹挡板（按落板者配端帽色）、目标线呼吸光带、合法落点标记与浮墙预演；槽位淡影、落点提示与路径虚子让"先预演、再确认"一目了然；围坐模式世界全屏渲染（镜头视锥重映射到棋盘占位区），木案与青毡垫铺满整屏并加画面暗角。
- **双视角 · 各席朝向 UI**：`围坐`（棋盘不转，下 0° / 左 −90° / 上 180° / 右 +90° 四边带各自朝向本席；行动席的带子在本人一侧展开为操作坞，其余席为紧凑席位条，落点提示/放墙影响同步显示；回合横幅贴在下一席一侧并旋转到其方向）与 `轮流执手`（棋盘/镜头转向当前执手玩家，底部正向操作坞）；2 人仅启用上/下两条带，4 人竖屏自动回退轮流执手、横屏手机用紧凑档。自动按设备与人数选择，开局设置与对局内设置均可随时切换。
- **全 Three.js 界面**：`worldScene` + `uiScene` 双场景合成，首页 / 设置 / 规则 4 页图解 / 引导 / 暂停 / 结算弹层全部为 Three.js 网格 + 离屏 Canvas 烘焙纹理；竖屏、横屏与桌面自适应，旋转设备即时重排；终局最小化后提供终局只读条与「返回结算」。
- **体验细节**：双击同一落点即可确认（也可点「确认移动」）、拖拽预演不误提交、非法落点给出原因；自动存档续局、20 局对局记录、WebAudio 合成音效与震动、色弱纹样与大字模式、读屏镜像与键盘操作。
- **测试**：`node --test tests/bubuweiying_rules.test.js`（26 项：走子 / 跳跃 / 挡板合法性 / 保留通路 / 胜负 / 和棋 / 序列化校验 / 随机自对弈）。

---

## 快速开始 Quick Start

```bash
# 克隆仓库
git clone https://github.com/anseyuyin/OneTab_Tabletop.git

# 用浏览器打开游戏菜单，浏览并启动所有游戏
games/game_index.html

# 或直接双击任意单文件游戏游玩
games/glory_&_gems.html
games/spirit_stone_clash.html
games/carcassonne.html
games/catan.html
games/bubuweiying.html
games/chinese_chess.html
games/weiqi.html
```

无需任何依赖与配置，浏览器打开即可。

---

## 目录结构 Structure

```
OneTab_Tabletop/
├── games/                      # 已实现的单文件游戏
│   ├── game_index.html         # 游戏菜单（所有游戏的统一入口）
│   ├── glory_&_gems.html       # 《荣光宝石商》单文件成品
│   ├── chinese_chess.html      # 《中国象棋 3D》单文件成品
│   ├── spirit_stone_clash.html  # 《灵石争锋》单文件成品
│   ├── carcassonne.html        # 《卡卡颂》单文件成品
│   ├── catan.html              # 《卡坦岛》单文件成品
│   ├── bubuweiying.html        # 《步步为营》单文件成品（3D 墙棋）
│   └── weiqi.html              # 《围棋 3D》单文件成品
├── docs/                       # 设计文档
│   ├── glory_&_gems/           # 《荣光宝石商》概念设计与规则说明
│   │   ├── conceptual design.md
│   │   ├── advanced_strategy.md        # 进阶对弈策略（含四档难度说明）
│   │   └── ai_lookahead_design.md      # AI 前瞻设计文档（含 MCTS 原型记录）
│   ├── chinese_chess/          # 《中国象棋 3D》概念设计与实现提示词
│   │   ├── conceptual design.md
│   │   └── implementation_prompt.md
│   ├── weiqi/                  # 《围棋 3D》概念设计与实现提示词
│   │   ├── conceptual design.md
│   │   └── implementation_prompt.md
│   ├── spirit_stone_clash/     # 《灵石争锋》概念设计
│   │   └── conceptual design.md
│   ├── catan/                  # 《卡坦岛》概念设计
│   │   └── conceptual design.md
│   └── blokus/ bubuweiying/ jiuzhou_yicheng/   # 角斗士棋 / 步步为营 / 九州驿程 概念设计
│       └── conceptual design.md
├── tests/                      # Node 单测（规则内核提取自单文件）
│   ├── seat_colors.test.js
│   ├── ai_difficulty.test.js
│   ├── chinese_chess_rules.test.js
│   ├── spirit_stone_clash_rules.test.js
│   ├── catan_rules.test.js
│   ├── bubuweiying_rules.test.js
│   └── weiqi_rules.test.js
├── tools/                      # 单文件辅助工具（零依赖）
│   ├── image-base64-converter.html  # 图片 ⇄ Base64 互转（拖拽批量 / JSON 批量加载）
│   ├── card-overlay-generator.html  # 卡牌质感覆盖层生成器
│   └── gemstone-cut-generator.html  # 宝石切面生成器
├── dev/                        # 开发工具与实验原型
│   ├── mcts_splendor.js        # MCTS 独立原型（Node 脚本，复用主游戏规则引擎）
│   ├── check_single_file.js    # 单文件校验（语法 / 外链负面清单 / 体积）
│   ├── smoke_chinese_chess.js  # 《中国象棋 3D》端到端冒烟（playwright-core + 本机 Chrome）
│   ├── smoke_weiqi.js          # 《围棋 3D》端到端冒烟（playwright-core + 本机 Chrome）
│   ├── quality_weiqi.js        # 《围棋 3D》画质档位校验（三档参数与对局中切换不丢子）
│   └── ai_weiqi_check.js       # 《围棋 3D》AI 校验（MCTS 耗时 / 合法性 / 自对弈终局）
├── LICENSE                     # MIT License
└── README.md
```

---

## 设计文档 Design Docs

新游戏遵循「先设计、后实现」的流程，概念文档统一存放于 `docs/<game_name>/conceptual design.md`，包含世界观设定、核心机制映射、卡牌与数值细化等。

已收录的设计文档：

- `docs/glory_&_gems/conceptual design.md` — 《荣光宝石商》
- `docs/glory_&_gems/advanced_strategy.md` — 进阶对弈策略（含四档难度说明）
- `docs/glory_&_gems/ai_lookahead_design.md` — AI 前瞻设计文档（贪心调优 / 1步前瞻 / MCTS 原型的完整实验记录）
- `docs/chinese_chess/conceptual design.md` — 《中国象棋 3D》
- `docs/weiqi/conceptual design.md` — 《围棋 3D》
- `docs/spirit_stone_clash/conceptual design.md` — 《灵石争锋》
- `docs/catan/conceptual design.md` — 《卡坦岛》
- `docs/bubuweiying/conceptual design.md` — 《步步为营》

### 实验原型（不阻塞主游戏）

- `dev/mcts_splendor.js` — MCTS 独立原型，复用主游戏规则引擎：
  `node dev/mcts_splendor.js --games 10 --iter 800 --time 400 --opponent hard --policy hard`

---

## 贡献 Contributing

欢迎提交新的单文件桌游或改进现有游戏，请遵循项目核心约定：

1. 每个游戏保持**单文件 HTML**，禁止引入外部资源与网络依赖；
2. 界面语言为简体中文，触屏优先、适配移动端；
3. 新游戏请先在 `docs/` 下补充概念设计文档。

---

## License

[MIT](LICENSE) © 2026 anse
