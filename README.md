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

当前收录：**8 款成品**（更多游戏可在游戏菜单中浏览）。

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

### ✅ UNO 星灯牌桌 UNO · Starlight Table

> `games/uno.html`（约 885 KB，单文件 · 内联 Three.js r149）

经典 108 张 UNO 牌的真 3D 牌桌：单人可带 1~5 位星灯小灵（2~6 人对战），局域网联机支持 2~10 台设备各自入座；出牌、摸牌、宣告 UNO、质疑 +4 与多轮计分全部按实体规则实现。

- **完整经典规则**：108 张牌（四色 0–9、跳过 / 反转 / +2、万能 / 万能 +4）；按颜色或数字或万能牌接牌；无牌可出摸 1 张，摸后能出可打、也可过；剩 1 张须在 1.8 s 窗口内宣告 UNO，他人抓漏罚摸 2 张；+4 可质疑（成立则出牌者摸 4 张并继续，不成立则质疑者摸 6 张并停一回合）；出完手牌按对手手牌计分（数字面值 / 功能牌 20 / 万能牌 50），先到目标分（200 / 300 / 500）赢下整场。
- **星灯小灵 AI**：新手 / 标准 / 高手 / 大师四档（保留 +4 与抓漏策略），可自由增删 1~5 位并修改昵称与头像；AI 只读公开信息、不窥牌。
- **本地局域网联机**：接入同一局域网信令服务（游戏标记 `uno`，WebRTC DataChannel 星型直连，无需公网）；大厅房间列表 / 建房 / 申请审批 / 踢人 / 离开，房主权威指令 + 版本号防乱序，分客户端脱敏同步；成员可按真实方位认领座位（与 AI 或真人换座，房主锚定 0 号位），各端以本席第一人称视角取景，其余座位自动落入取景安全区；成员刷新 / 短暂掉线由房主代管，房主刷新从本地快照恢复房间并重新广播。
- **全 Three.js 界面**：`worldScene`（青毡星灯牌桌、立体手牌、围坐小灵、360° 环绕夜城与串灯）+ `uiScene`（首页 / 资料 / 设置 / 规则图解 / 单人配置 / 联机大厅 / 牌局 HUD / 选色星盘 / 摸牌确认 / 结算 / 各弹层，全部为 Canvas 烘焙纹理）；竖屏、横屏与桌面自适应，手牌扇可横滑、点选，可出的牌带暖金描边。
- **体验细节**：自动存档续局（离开牌局即存档，首页「继续上局」）、我的资料（10 款头像 + 中文昵称 IME 输入）、大字 / 色弱 / 减弱动效 / 俯瞰视角 / 音量设置持久化、WebAudio 合成音效、读屏动作镜像与隐藏 IME 代理输入框。
- **测试**：`node --test tests/uno_rules.test.js tests/uno_seat.test.js tests/uno_ai.test.js tests/uno_host.test.js`（68 项：规则与状态机 / 座位与相机 / AI / 房主与脱敏）；浏览器端到端见 `dev/uno_smoke.js`（单人 / 资料 / 设置 / 续局 / 横屏 / 6 人取景）与 `dev/uno_lan_probe.js`（双页面信令 + WebRTC 整场联机）。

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
games/uno.html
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
│   ├── uno.html                # 《UNO 星灯牌桌》单文件成品（单人 AI + 局域网联机）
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
│   ├── blokus/ bubuweiying/ jiuzhou_yicheng/   # 角斗士棋 / 步步为营 / 九州驿程 概念设计
│   │   └── conceptual design.md
│   ├── uno/                    # 《UNO 星灯牌桌》概念设计
│   │   └── conceptual design.md
│   └── lan_signal/             # 局域网联机信令服务接入文档（游戏联机接入标准）
│       └── 接入文档.md
├── tests/                      # Node 单测（规则内核提取自单文件）
│   ├── seat_colors.test.js
│   ├── ai_difficulty.test.js
│   ├── chinese_chess_rules.test.js
│   ├── spirit_stone_clash_rules.test.js
│   ├── catan_rules.test.js
│   ├── bubuweiying_rules.test.js
│   ├── uno_rules.test.js
│   ├── uno_seat.test.js
│   ├── uno_ai.test.js
│   ├── uno_host.test.js
│   └── weiqi_rules.test.js
├── tools/                      # 单文件辅助工具（零依赖）
│   ├── image-base64-converter.html  # 图片 ⇄ Base64 互转（拖拽批量 / JSON 批量加载）
│   ├── card-overlay-generator.html  # 卡牌质感覆盖层生成器
│   ├── gemstone-cut-generator.html  # 宝石切面生成器
│   └── lan_webrtc_lab.html          # 局域网联机实验室：WebRTC DataChannel 零服务器联机测试台
├── android/                    # 局域网信令 Android App（纯 Java，无 Gradle / AndroidX）
│   ├── app/                    # AndroidManifest / res / src（MainActivity、SignalService、core：SignalServer / MiniJson / NetUtils）
│   ├── libs/zxing-core-3.5.3.jar    # 仅 App 内生成房间二维码用（ZXing 核心包，无 Android 依赖）
│   ├── build_apk.sh            # aapt2 → javac → d8 → zipalign → apksigner 一键构建
│   └── dist/LanSignal-v1.0.0.apk    # 构建产物（adb install 或传到手机安装）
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

## 辅助工具 Tools

`tools/` 下为单文件、零外部请求的辅助工具，直接用浏览器打开即可：

- `tools/lan_webrtc_lab.html` — **局域网联机实验室**：同一 WiFi 内 WebRTC DataChannel 联机测试台（房主 ↔ 多成员星型 P2P 直连；约 365 KB，内联的第三方库只有二维码生成 qrcode-generator 1.4.4 / 识别 jsQR 1.4.0，均为 MIT）。支持两种开局方式：
  - **方式一 · 局域网信令（推荐）**：在 Android 手机上安装并启动 `android/LanSignal-v1.0.0.apk`（「局域联机信令」），其他设备用系统相机扫 App 页面上的二维码或打开 `http://手机IP:8765/`，页面同源自动发现信令服务（顶部显示「信令已连接 · 服务名 · IP:端口」），首页直接列出房间：房主点「创建房间」展示房间码 / 链接 / 二维码，成员点「申请加入」，房主在「待审批」里点「允许 / 拒绝」。信令只做房间列表与 SDP 转发（HTTP + SSE），计分与压测数据仍走 P2P DataChannel 直连。成员刷新或断线后自动恢复成员身份并重新握手；房主刷新会从本地快照恢复房间、成员、计分并重新 offer；房主离线宽限 45 s，超时自动关房。接口规范见 `docs/lan_signal/接入文档.md`（其他游戏按文档约定独立 `game` 标记接入同一服务）。
    - **游戏标记（多款游戏共用同一信令服务）**：每个房间都带 `game` 标记（首页「游戏标记」输入框可改，默认 `lan-lab`，小写字母 / 数字 / `-` / `_`，1–24 位）。房间列表、SSE 推送、申请加入全部按标记隔离：服务端 `GET /api/health?game=` 与 `/api/events?...&game=` 只返回该标记的房间（其他标记只给 `otherRooms` 隐藏计数），`POST /api/rooms/{id}/join` 跨标记返回 `409 gameMismatch`；A 游戏页面看不到也加入不了 B 游戏的房间。房间链接 / 二维码自动带 `&game=标记`，扫码打开即采用同一标记（URL 参数优先，其次本机保存，默认 `lan-lab`）；离开房间后才能切换标记。
    - **单文件 HTML（`file://`）也能用**：单独保存 / 打开 `lan_webrtc_lab.html` 时不会自动发现，在首页「服务器地址」填手机 App 上显示的地址（如 `192.168.1.2` 或 `http://192.168.1.2:8765`，只填 IP 时自动补 `http://` 与默认端口 8765）点「连接」，即可实时看到同一信令服务上的房间、创建或申请加入；地址存在 `localStorage`，刷新后自动重连并恢复房主 / 成员身份。单文件房主生成的房间链接与二维码指向「信令服务托管页」，其他设备扫码即可打开。信令服务端已开放 `Access-Control-Allow-Origin: *`（含 SSE 与 OPTIONS 预检）。注意：`https://` 页面不能连接 `http://` 信令服务（混合内容会被浏览器拦截），请用 App 托管页或本地 html 文件；未连接时首页下方仍可直接使用手机手动邀请码 / 应答码模式。
  - **方式二 · 零服务器手动模式（无 App 时的回退）**：浏览器 mDNS 只做 host 候选的 IP 混淆（`xxx.local`），并不提供「网页自动发现对端」的接口；本模式用「邀请码 / 应答码」手动交换 SDP 作为信令，不配置 STUN / TURN、不发起任何外部网络请求。默认紧凑码 `OTP2|kind|id|Base64URL`（约 130–230 字符）——只传 ufrag / pwd / SHA-256 DTLS 指纹 / 候选地址，接收端按固定模板重建极简 SDP；无法无损压缩或首页勾选「兼容模式」时自动用完整码 `OTP1|kind|id|z|...`（约 600+ 字符）。此模式刷新 / 断线后不能自动重连，需重新握手。
  - **扫码与拍照**：两种模式都可调用摄像头扫码自动填入（图像只在本机处理）；实时摄像头不可用或被拒时，可在扫码框内改用「用系统相机拍照识别 / 从相册选图识别」（`<input type="file" accept="image/*" capture>`，不依赖网页摄像头权限），也可直接粘贴，几种方式等价。摄像头失败时页面会按环境给出具体原因（iOS 设置 / 安卓站点权限 / 微信等内置浏览器 / iframe 未授权 / 非安全上下文），并提供可复制的诊断信息。
  - **前提**：同一普通 WiFi 或手机热点（未开 AP 隔离 / 客户端隔离）。信令模式下页面由手机 App 以 `http://手机IP:8765/` 托管，Chrome 在非安全上下文仍可建立 WebRTC（`isSecureContext=false` 但 `RTCPeerConnection` 可用）；但实时摄像头扫码在 `http://` 局域网地址下会被浏览器禁用，此时用系统相机扫 App 页面二维码直接打开链接即可。零服务器手动模式须经 `file://`、`https://` 或 `localhost` 打开。
  - **指标**：每成员 1 s 心跳的 RTT / 抖动 / 丢包 / 在线时长 / 断开次数，`getStats` 选中候选对路径（含 mDNS 标识）；同步计分板验证广播定序一致性；压测支持 成员→房主 / 房主→全员 / 双向、可靠有序 `ctl` 或不可靠无序 `fast` 通道、1–200 条/秒/端、64–1024 B 载荷、10/30/60 s 或持续，汇总 发送 / 接收 / 丢失 / 乱序 / 重复 / 最大间隔 / 峰值缓冲，并可一键复制测试报告与事件日志。
  - **冒烟**：`dev/lan_sig_api_test.js`（**信令接口契约测试**，纯 Node 无浏览器 135 项，按接入文档逐条校验 HTTP / SSE / 状态码 / 隔离 / 重连，需先启动桌面版内核）、`dev/lan_lab_smoke.js`（手动模式 85 项）、`dev/lan_sig_e2e.js`（信令模式三设备端到端 62 项，需先启动桌面版内核）、`dev/lan_sig_file_e2e.js`（单文件 `file://` 填地址跨源连信令 + 自动补端口 + 刷新恢复 36 项，需先启动桌面版内核）、`dev/lan_sig_game_e2e.js`（游戏标记隔离 44 项：默认 / URL 采用 / UI 切换标记、跨标记隐藏与 409 拒绝、扫码链接带 `&game=`、房内禁止切换，需先启动桌面版内核）、`dev/lan_qr_scan_test.js`（假摄像头扫码 9 项，需 ffmpeg，缺失则自动跳过）、`dev/lan_scan_fallback_test.js`（权限被拒 / iframe / 非安全上下文诊断 + 大图照片识别 18 项）。
- `tools/image-base64-converter.html` — 图片 ⇄ Base64 互转（拖拽批量 / JSON 批量加载）
- `tools/card-overlay-generator.html` — 卡牌质感覆盖层生成器
- `tools/gemstone-cut-generator.html` — 宝石切面生成器

### 局域网信令 App（`android/`）

一个装在 Android 手机上的小 App：手机开服务，其他设备打开网页即自动发现并创建 / 加入房间。

- **技术栈**：纯 Java + 原生 View 手写界面，不依赖 Gradle / AndroidX；`minSdk 24` / `targetSdk 33`；信令内核 `SignalServer` 基于 JDK 自带 `com.sun.net.httpserver`，同一套代码也能在桌面 JVM 运行用于联调。
- **界面**：服务状态与端口、访问地址 `http://手机IP:8765/` 与复制按钮、二维码（其他设备扫码即打开页面并自动发现房间）、全部本机 IP、房间数 / 在线页面数、启停服务按钮、WiFi 设置入口、最近日志；服务在前台服务 + WakeLock 中运行，切后台不中断。
- **构建**：`bash android/build_apk.sh`（需 JDK 17+、Android SDK platform 34 与 build-tools 34.0.0；脚本会自动把最新 `tools/lan_webrtc_lab.html` 同步进 `assets/`）→ 产物 `android/dist/LanSignal-v1.0.0.apk`。
- **下载 / 安装**：最新版固定地址 `https://github.com/anseyuyin/OneTab_Tabletop/releases/latest/download/LanSignal.apk`（指向最新 Release 的 `LanSignal.apk` 资产，升级版本无需改链接；版本页如 `/releases/tag/lan-signal-v1.0.0`）；或本地 `adb install -r android/LanSignal.apk`、把 APK 传到手机点击安装（允许安装未知来源应用）。游戏接入联机功能后，玩家点「开房间 / 加入房间」未探测到信令服务时，可直接跳转上面的最新版地址引导下载（详见 `docs/lan_signal/接入文档.md` §1.1）。
- **使用**：手机连上 WiFi → 打开「局域联机信令」→ 点「启动服务」→ 其他设备扫 App 上的二维码（或手动打开显示的地址）→ 在页面里创建房间 / 申请加入。
- **桌面联调**：`javac -encoding UTF-8 -d /tmp/lansig android/app/src/com/onetab/lansignal/core/*.java && java -cp /tmp/lansig com.onetab.lansignal.core.DesktopMain --port 8765 --html tools/lan_webrtc_lab.html`
- **跨源使用**：信令服务对所有接口（`/api/health`、`/api/events` SSE、`/api/rooms/*`、`/api/signal`）返回 `Access-Control-Allow-Origin: *` 并处理 `OPTIONS` 预检，所以任意来源的 `file://` 页面都能填地址接入；验证见 `dev/lan_sig_file_e2e.js`（36 项）。
- **游戏标记（多游戏共用）**：房间由 `SignalServer` 按 `game` 字段隔离（`POST /api/rooms` 的 `game`，缺省 `default`；服务端规范化小写并只留 `[a-z0-9_-]`，最长 24 位）。`/api/health?game=`、SSE `hello`/`rooms` 按订阅标记过滤并附 `otherRooms`；`join` 校验标记不一致返回 `409 + gameMismatch:true`；不带 `game` 的 `/api/health` 返回全部房间与 `games` 计数（探测 / 自检用）。后续游戏页面接入时只需约定各自的标记（如 `glory-gems`），在创建 / 申请 / SSE 订阅时带上即可。
- **接入文档（其他游戏联机接入标准）**：`docs/lan_signal/接入文档.md` —— 完整接口规范（`POST /api/rooms`、`/join`、`/cancel`、`/approve`、`/kick`、`/leave`、`/api/signal`、`GET /api/health`、SSE `/api/events`）、全部事件与字段、握手 / 刷新重连时序、`game` 标记隔离规则、最小客户端骨架与自测清单。其他游戏页面只需按文档约定独立的 `game` 标记（如 `glory-gems`、`bubuweiying`），在创建 / 申请 / SSE 订阅时带上即可接入同一服务。
- **注意**：App 已开启 `usesCleartextTraffic`（仅用于局域网明文 HTTP）；部分厂商系统会限制后台，若锁屏后掉线请在系统设置中允许后台运行；APK 使用 debug 签名，仅用于自用 / 内测。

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
- `docs/uno/conceptual design.md` — 《UNO 星灯牌桌》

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
