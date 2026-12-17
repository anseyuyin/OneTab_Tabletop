# 《中国象棋 3D》全面优化方案

> 对象：`games/chinese_chess.html`（体检时 3719 行 / 762 KB，现 4379 行 / ~793 KB，Three.js r149 内联）
> 方法：通读全部业务代码（数据层 / 规则 / AI / UI / 场景 / 画质 / PadNav / 主入口）+ Node 单测 + 无头浏览器（Edge CDP）实测复现
> 状态：**P0 规则/状态机缺陷与 P2 AI 重做待确认、尚未实施；§4 视觉与 §5 中的视觉相关项已按「墨漆 · 暖木 · 鎏金」方向落地（见 §9 实施记录）**

---

## 0. 体检结论

底层工程规范是合格的：单文件零外链、规则内核纯逻辑可单测（17 项全绿）、3D 棋盘/车削棋子观感不错、存档/记谱/回放/手柄导航都有。但存在 **1 个规则正确性错误、3 个状态机竞态 bug、AI 实际战力与标称严重不符**，以及首页/移动端/标记可读性等体验问题。

| 维度 | 现状 | 目标 |
|---|---|---|
| 规则正确性 | 马腿攻击判定错误（随机对拍 2.27% 不一致） | 与走法生成 100% 一致 + 属性测试 |
| AI 实际搜索深度 | 困难/大师都停在 **3 层**（与普通几乎无差别） | 普通 4 层 / 困难 6 层 / 大师 7~9 层限时 |
| AI 内存 | 置换表从不清理，24 次搜索 +40.9 MB | 恒定上限（定长表） |
| 对局状态机 | 认输判错方、旧 AI 落子污染新局、结算盖首页 | 单令牌 + 单状态源，全部可复现用例通过 |
| 移动端 | 首页按钮盖住棋盘、弹窗内容滑不动 | 竖屏专用布局、可滚动、按钮 ≥44px |
| 渲染性能 | 默认强制走后处理（MSAA 4× + 超采样 1.6× + Bloom） | 按设备分档默认值 + 帧率自适应降级 |

---

## 1. 已复现的缺陷（P0，必须修）

| # | 现象 | 位置 | 根因 | 实测证据 |
|---|---|---|---|---|
| B1 | **马腿攻击判定错误**：马将军漏判/误判 | `isAttacked` `:504-511`（错在 `:510`） | 检查的是「目标格 − 腿偏移」：`board[r-NH3][c-NH2]`，应为「马位 + 腿偏移」：`board[nr+NH3][nc+NH2]` | 全量单马对拍 44,704 组 → 508 误报 + 508 漏报（2.27%）。漏判：黑马 (3,7)、真马腿 (3,8) 空、错格 (4,8) 有子 → `inCheck(r)` 返回 `false`，红方可走无关车着（非法着被放行）。误判：真马腿 (3,8) 被塞、错格空 → `inCheck(r)` 返回 `true`，红方所有无关着法被吞（可能造成假将死/困毙，AI 评估同步受污染） |
| B2 | **AI 回合点「认输」判 AI 负，玩家白捡一胜** | `GameScreen.resign` `:2804-2812`（`:2806`） | 用 `G.game.side` 作为认输方；AI 思考时该值就是 AI | 玩家执红走一步 → AI 思考中 → 点认输 → `result = {winner:'r', reason:'认输'}`（复现通过） |
| B3 | **重开/暂停期间旧 AI 搜索的回调把着法打进新局** | `AI.takeTurn` `:1111-1135`、`AI.cancel` `:1136-1140`、`decideAsync` `:1009-1039` | `AI.cancel()` 只清外层 timer，`decideAsync` 内部 `setTimeout(step)` 链与 `onDone` 无取消机制；回调只校验 `G.screen==='game'`，不校验局面身份 | 玩家走子后等到搜索真正开始（约 2.3s）立刻「重开」→ 2s 后新局 `history = [bC:7,2→7,3]`，轮到黑方且 AI 重新进入思考（复现通过）。同理，暂停期间也会落子 |
| B4 | **结算弹窗盖到首页上** | `endFlow` `:2751`、`EndScreen.open` `:2964` | `setTimeout(EndScreen.open, 900)` 不可取消；`open()` 只判 `G.game.over` 不判屏幕 | 认输后 120ms 内「暂停 → 返回首页」→ 1.3s 后 `screen=home` 但结算 overlay 仍弹出（复现通过） |
| B5 | **方向键/手柄导航失效 + 光标丢失** | `PadNav.engage/move` `:3044-3082`、`showGridCursor` `:3115-3123` | ① `engaged` 在首页按过方向键后永久为 true，进对局后 `engage()` 不再调用 `enterGrid()` → 方向键无反应；② `resetSceneGroups()` 清空 markGroup 后 `gcMesh` 仍指向脱离场景的旧网格，被 `disposeGroup` 释放后不再重建 | 首页按 ↓ → 点「双人对战」→ 按 →：`gridMode=false, gc 未动`；对局中重开：`gcMesh.parent=null`，光标不可见（均复现通过） |
| B6 | **AI 思考时「悔棋/提示」按钮状态滞后** | `updateActionBar` `:2755-2760` vs `maybeRun` `:1099` | `afterMove` 先 `updateActionBar` 再 `maybeRun`，按钮停留在可点状态；点了又被 `AI.running` 静默 return | 代码路径确定 |
| B7 | **移动端弹窗/记谱列表可能无法手指滚动** | CSS `:18` `html, body { touch-action:none }` | 未给 `.p-body` / `#score-list` 设 `touch-action: pan-y`（对照：《荣光宝石商》`:111` 有显式设置） | 规则说明内容长度超过 88vh，触屏下滚不动（CSS 规范 + 项目内既有修法佐证） |
| B8 | **暂停/切后台仍计时；`GameScreen.leave()` 从未被调用** | `:2413`、`:2299`、`:2433-2435` | `startedAt` 不受暂停影响；切后台计时继续；时钟 interval 泄漏 | 代码路径确定 |
| B9 | **场景重建后 `markers / lastMarks / hintMarks / selRing` 仍持旧引用** | `enter` `:2414-2432`、`clearMarkers` `:2487-2494` | `resetSceneGroups` 已 dispose，之后 `clearMarkers` 再次 remove/dispose（对缓存纹理重复 dispose） | 代码路径确定 |
| B10 | 读档未校验 `history` 结构；`rebuildPosCount` 用初始盘重放而非存档盘 `:811` | `:2380-2406`、`:808-826` | 坏档可能抛异常/算错重复计数 | 代码路径确定 |

> B1 的修正公式已用同一套全量对拍验证：修正后马攻击 45,212 组 **0 不一致**。

---

## 2. AI 引擎（最大体验短板）

### 2.1 实测数据

| 指标 | 现值 |
|---|---|
| `evalBoard` 单次耗时 | **0.050 ms**（每次评估都完整生成双方伪着法算「机动性」） |
| `legalMoves` 单次 | 0.085 ms |
| 冷 TT 完整 depth 2 / depth 3 | 51 ms / **113 ms** |
| 困难（maxDepth 5 / 1000ms）实际耗时 | **113~116 ms 即结束** |
| 大师（maxDepth 8 / 1300ms）实际耗时 | **112~114 ms 即结束** |
| 24 次搜索后堆内存增长 | **+40.9 MB**（≈1.7 MB/次，置换表从不清理） |

### 2.2 根因（按影响排序）

1. **根节点没有 alpha-beta**（`:988` 传 `-Infinity, Infinity`，算了 `alpha` 却不用）→ 每个根着法都是全窗口搜索，慢数倍。
2. **单片 110ms 即整层作废并终止搜索**（`:1027` / `:1054`，ABORT 后 `finish()` / `break`）→ 任何超过 110ms 的层永远搜不完。深度 4 正好卡在 110ms 关口，所以 **困难/大师永远停在 3 层**，与「普通」只差静态搜索和 noise 大小（`AI_LEVELS` 的「五层」「大师」文案名不副实）。
3. **静态搜索**（`:908-932`）：被将军时仍做 stand-pat；`qDepth=0` 时「普通」档完全没有静态搜索；只按 MVV-LVA 排序、无 SEE/差值剪枝；每个节点调用含机动性的昂贵评估。
4. **置换表**（`:853`、`:939-946`、`:972`）：键是 181 字符字符串（每节点分配）；无 ply 修正的将杀分；无上限、跨局不清理；覆盖不看深度。
5. **评估函数**（`:862-890`）：子力 + PST + 机动性 + 25 分被将惩罚，仅此而已。且 **兵的位置价值异常**：PST 底线 120 + 过河奖励 20 + 基础 100 = **240 分 > 士/象 223 分**，AI 会拿仕相换底兵；无将帅安全、无阵型、无炮架/车路概念。
6. **搜索无和棋/重复感知**：不检测三次重复与 120 步限着，优势局可能来回将军被判长将负，或重复成和。
7. **无被将延伸、无空着剪枝、无迭代加深的根排序复用（仅靠 TT 残值）**。
8. **难度配置散落**：`AI_LEVELS.depth` 与 `takeTurn` 里的 `maxDepth/budget/noise/randomRate/qDepth` 两处维护且互相矛盾（`:427-432` vs `:1118-1125`）。

### 2.3 改造目标（保持 `CC_AI` 导出 API 与现有单测兼容）

- **评估**：预计算红/黑双份 PST 平表（`Int16Array(90)`）+ 子力 + 将帅安全（宫区受攻、缺仕相、裸将）+ 兵结构与过河（重调 PST：过河兵 140~180，底兵弱化）+ 车路/炮架轻量项 + 行棋方 tempo；**移除每节点机动性全量生成**。目标单次 `< 0.005 ms`（≥10×）。
- **哈希与置换表**：Zobrist（两组 32 位）按需/增量计算；定长 `Int32Array` 表（如 2^18 项，key/depth/flag/score/packed move + 代际标记），将杀分做 ply 修正，覆盖看深度/代际；内存恒定 < 4MB。
- **搜索**：根节点/内部节点完整 alpha-beta + PVS；杀手 + 历史 + MVV-LVA/SEE-lite 排序；被将延伸 +1；空着剪枝（非被将、深度≥2、子力足够）；路径重复检测判和；120 步限着感知；将杀分带距离偏好。
- **静态搜索**：被将时只搜应将着（不 stand-pat）；否则 stand-pat + 吃子 + 差值剪枝 + SEE-lite 过滤；深度上限 4~6；复用轻量评估。
- **时间分片（generator 化）**：搜索写成生成器，每 ~10ms `yield` 一次；驱动层 `setTimeout(0)` 续跑，**同一层可跨多个分片完成**，只在全局 deadline 到点才停；主线程单片仍 ≤16ms。附带 `isCancelled()` 钩子（异常展开，`finally` 还盘）。
- **难度单一数据源**（写入 `AI_LEVELS`）：

| 档 | 配置 | 预期 |
|---|---|---|
| 简单 | depth 2 + 静态搜索，noise 70，randomRate 0.2 | 会丢子但不白给，新手可赢 |
| 普通 | depth 4，约 250ms，noise 25 | 有基本战术 |
| 困难 | depth 6，约 700ms，noise 6 | 稳定压制业余 |
| 大师 | 限时 1200ms，迭代加深到 7~9 层，noise 0~4 | 最强 |

- **提示**：改走同一套异步分片（预算 ~350ms，不阻塞 UI，可取消），替换现在主线程同步 `decideSync` 450ms 造成的卡顿（`:2789`）。
- **调度**：`AI.gen` 令牌贯穿 `maybeRun/takeTurn/decideAsync`；落子前校验 `gen`、`G.game === 捕获的 g`、`history.length`、`side`、`G.screen`、无弹窗、未结束；`AI.cancel()` 同时让令牌失效。去掉「先等 1.0~3.0s 再开始想」的冷场（`:1103`），改为开始即搜 + 最少展示 400ms。

### 2.4 验收

- 基准表复测：eval µs、各档 compeletedDepth / 用时 / 节点数、24 次搜索内存增量（应 < 0.1 MB）。
- 战术单测集：一步杀 / 两步杀 / 白吃车 / 避免送子 / 长将回避 / 限着和棋；四档均能给出合法着且不超时。
- 现有 17 项单测全部继续通过（`decideSync`、`rootSearch`、`evalBoard`、`MATE` 导出保留）。

---

## 3. 对局交互与状态机重构

- **统一「局面身份」校验**：`AI` 回调、`EndScreen` 定时器、`hint` 回调、`setTimeout` 落子动画都带令牌（`gen` + `G.game` 引用 + `history.length`）。
- **暂停真暂停**：`clockPause()`/`clockResume()`；`PauseModal.open` 停表，关闭/继续恢复；`visibilitychange` 隐藏时自动停表并（对局中）弹出暂停；`leave()` 在去首页/回放/结算时调用，清 interval。
- **认输**：人机模式固定 `G.playerSide`；双人用当前行棋方；确认框文案标明哪方认输。
- **按钮状态单一函数**：`updateActionBar()` 在 `AI.running` 变化、选子、暂停关闭后都调用；AI 回合禁用悔棋/提示/认输；`undo()` 自校验 `!AI.running && !AI.isAiSide(side)`。
- **悔棋语义**：保持人机退 2 着、双人退 1 着；玩家执黑且只有 AI 首着时退 1 着后不再立刻重走同一 AI 回合（可接受，明确提示）。
- **重开/返回首页**：先 `AI.cancel()` 再确认；`EndScreen` 定时器在 `enter/Home.enter/enterReplay/showScreen` 清理。
- **读档**：逐着重放校验（合法性/棋子存在/回合交替），失败即丢弃；`rebuildPosCount` 改为基于存档盘重放或直接以校验重放结果为准。
- **PadNav**：对局中方向键一律进入/恢复棋盘光标（不依赖 `engaged` 一次性开关）；`enter/enterReplay/resetSceneGroups` 时 `exitGrid()` 并置空 `gcMesh`；`showGridCursor` 校验 `gcMesh.parent`；手柄 Start/Select 映射到暂停。
- **落子时序**：`playMove` 改为**先 `execMove` 更新模型**，再做移动/吃子动画（动画期间 `Busy` 锁输入），避免动画中途暂停/重开导致模型与画面不一致；吃子托盘并入与 `pieceMeshes` 同步清理。
- **场景引用清理**：`enter/enterReplay` 重置 `markers/lastMarks/hintMarks/selRing` 数组；`clearMarkers` 不 dispose 共享标记素材（见 §5）。

---

## 4. 视觉与移动端体验

| 问题（截图实测） | 建议 |
|---|---|
| 首页（1280×800 与 390×844）：6 个大按钮直接盖在棋盘与标题上，竖屏棋盘只剩一小块露出；ghost 按钮叠在亮木纹上文字几乎看不清 | 首页改为「标题 / 棋盘 / 菜单」三段式：`camFreeRect` 为首页预留菜单高度把棋盘上移缩小；主按钮 2 个（金色实底），次入口收成一行 3 个带 `rgba(20,16,12,.72)` 底 + `backdrop-filter` 的小按钮；竖屏去掉装饰性副标题占位 |
| 对局移动端：棋盘只能按宽度铺满，上下大块空桌面；6 个按钮 12px 字挤在一行 | 竖屏收紧 `padX/padY` 再放大棋盘（约 +6~8%）、允许顶部/底部留白更贴边；底部保留 4 个主操作（悔棋/提示/记谱/暂停），「认输/重开」移入暂停面板；按钮最小 44px、字号 ≥13px |
| 窄屏被吃子托盘在取景外，看不到战果 | 窄屏改用顶部 HUD 的小字/图标统计（`红 车马 3 · 黑 炮 1`），宽屏保留 3D 托盘 |
| 选中光晕被棋子本体盖住，落点绿点偏小偏淡，**吃子标记完全藏在目标棋子下面**（截图几乎看不到） | 选中：棋子抬升 + 外圈高亮环（半径 0.62）+ 呼吸光；落点：实心圆角点，尺寸 0.34→0.42、提高对比；吃子：改为包住目标棋子的红色环/四角框 + 脉冲；上一步：加粗框线；提示：虚线/流动框 |
| 暂停面板没有「认输 / 重开」；回放条只有 4 个按钮无进度条 | 暂停面板补「认输」「重开」；回放加进度条/拖拽与自动播放（1×/2×）可选 |
| 规则说明/记录/记谱面板触屏滑不动（B7） | `.p-body, #score-list { touch-action: pan-y; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }` |
| 记谱自动滚到底，回看历史时被打断 | 仅当滚动条在底部附近时才自动滚动；当前着高亮保留 |
| 无 a11y 状态播报；按钮缺少 `aria-label` 细节 | `#toast` 加 `aria-live="polite"`；画布加 `aria-label`；暂停/关闭按钮补 `aria-label` |
| 移动端无震动反馈 | 可选：落子/吃子/将军时 `navigator.vibrate` 轻震（可关） |

---

## 5. 渲染 / 资源 / 性能

1. **画质默认值按设备分档**（`:2033`）：现在默认 `aa:true + fx:true` → 所有设备（含中低端手机）都走离屏管线：MSAA 4× + 超采样最高 1.6× + Bloom 两次模糊。建议检测 `hardwareConcurrency` / `deviceMemory` / `(pointer: coarse)` / 屏幕面积，低端默认 `{aa:false, ssao:false, fx:false}`，中端 `{aa:true, fx:false}`，桌面维持现状；用户手动改过则持久化为显式选择。
2. **`ssFor` 预算**（`:3455-3460`）：3.2M 像素上限下调到 ~2.4M、倍率上限 1.6→1.35，避免高 DPR 机型 8M+ 像素。
3. **帧率看门狗**（可选）：连续 90 帧均值 > 24ms 自动降一档并 toast 提示，只降不升。
4. **`fitCamera` 每帧重算**（`:2009`）：双人「视角跟随」转镜头时每帧 5 轮 × 24 次二分 × 32 点投影。改为只对起止两个方位角预求机位并插值，或仅在方位变化 > 0.1 rad 时重算。
5. **纹理/材质生命周期**：
   - 标记（选中/落点/吃子/上一步/提示/光标）当前每次 `select/clear` 新建材质并 `disposeGroup` → 把 `TEX` 里缓存的纹理 dispose 掉，下次又得重新上传。改为**共享几何 + 共享材质常驻**，`clearMarkers` 只从场景移除。
   - `TEX` 缓存键不含 DPR（`:1159`），DPR 变化后纹理是旧的 → 键加入 DPR；DPR 变化时整体 dispose+clear。
   - 每次 `Home ↔ Game` 都 `resetSceneGroups()` + `TEX.clear()` + `disposeMats()`，整张 832×936 棋盘纹理（含 ~8600 次噪点绘制）与 14 张棋子纹理全部重生成 → 按「屏幕类型」缓存，只在 DPR/画质变化时释放。
6. **死代码/无效设置**：`renderer.outputColorSpace = THREE.SRGBColorSpace`（`:1446`）在 r149 是无效属性（应为 `outputEncoding`；当前全链路默认线性，改与不改都会造成视觉变化，建议**保持现状仅删该行**，不要顺手改色彩管线）。

---

## 6. 代码质量 / 测试 / 文档

- **清理**：`/*__NEXT__*/`（`:441`）、未使用的 `mkTextMesh/updateTextMesh`（`:1191-1213`）、`safeHex`（`:1186`）、`curR`（`:2854`）、`mobCache` 形参、`GameScreen.leave` 死代码（补调用）。
- **配置收敛**：难度配置只留 `AI_LEVELS` 一处；画质项文案、默认值、预算集中；`AI_LEVELS.depth` 不再与调度层重复。
- **命名/注释**：`isAttacked` 补充马腿坐标推导注释；`judgeEnd` 长将注释与实现对齐；删除 `.leave()` 之类的空钩子或补齐。
- **单测扩展**（`tests/chinese_chess_rules.test.js`）：
  - 回归：马腿漏判/误判两例（B1 的 A/B 局面）；
  - 属性测试：固定种子的随机盘 `isAttacked(王格)` ↔ `伪着法能吃到王` 双向一致（覆盖 K/N/R/C/P）；
  - 记谱：三兵同线 前/中/后；四兵（可选）；
  - AI：一步杀、两步杀、白吃车、不送王、长将循环不误判；`lastSearchInfo` 暴露完成深度供断言；内存增长上限；
  - 存档：损坏 history 被拒。
- **文档**：
  - `docs/chinese_chess/conceptual design.md`：更新 AI 档位说明、删除/补齐不存在的 `dev/*.js` 引用、追加优化版本日志；
  - `AGENTS.md`：入口列表补 `games/chinese_chess.html`，测试命令说明补充。
- **验证工具**：本次体检用的 CDP 冒烟脚本（重开竞态 / 认输归属 / 结算盖首页 / PadNav / 截图）可在实施后逐项复跑，作为每阶段验收门槛。

---

## 7. 分阶段实施路线

| 阶段 | 内容 | 预计改动量 | 验收 |
|---|---|---|---|
| **P1 正确性修复** | B1 马腿（+属性测试）、B2 认输、B3 AI 令牌、B4 结算竞态、B5 PadNav、B6 按钮状态、B7 touch-action、B8 暂停停表、B9 残留引用、B10 读档校验 | 规则/调度/场景层 ~150 行 | 17+ 新单测全绿；4 个 CDP 复现脚本全部转为「不再复现」；语法校验通过 |
| **P2 AI 重做** | 评估重写、Zobrist+定长 TT、根 alpha-beta、静态搜索、生成器时间分片、难度重构、提示异步化、搜索层单测 | AI 层重写 ~450 行 | 基准表：eval ≤5µs、普通≥4 层、困难≥6 层、大师限时 1.2s 达 7 层+；内存增量 <0.1MB；战术集全过；旧 API 兼容 |
| **P3 体验与视觉** | 首页三段式（含竖屏）、移动端操作栏/吃子 HUD、选中/落点/吃子标记重做、暂停面板补入口、回放进度条、帮助文案、a11y | CSS+UI ~250 行 | 1280×800 / 390×844 / 360×740 三档截图复核；触屏可滚动（CDP 触摸滑动验证） |
| **P4 渲染性能与收尾** | 画质默认分档 + ssFor + 帧率降级、fitCamera 降频、标记材质/纹理缓存常驻、DPR 键、死代码清理、文档更新 | 场景/画质层 ~150 行 | 三档画质截图对比；进入对局重建耗时下降；文档与实际一致 |

> 阶段间互不阻塞；P1 可先单独合入，P2 是体感提升最大的一块。

---

## 8. 附：本次体检的复现手段

- Node：提取 `<script>` 块执行（与 `tests/chinese_chess_rules.test.js` 同款），对 `isAttacked` 做全量/随机对拍；基准 `evalBoard/legalMoves/rootSearch/decideSync`；`--expose-gc` 测置换表内存增长。
- 无头 Edge（`--headless=new --remote-debugging-port`）+ 原生 WebSocket CDP：点击、注入键盘事件、抓截图、读 `G/PadNav/AI` 状态，复现 B2~B5 与首页/移动端视觉问题。

---

## 9. 视觉重做实施记录（2026-12-17，对应第二轮需求「优化视觉美感 / 质感」）

> 仅改 `games/chinese_chess.html` 的样式、场景与视觉相关逻辑（+ 少量顺手修的场景引用/生命周期问题）；**§1 P0 缺陷与 §2 AI 重做未动**。

### 9.1 方向与样式层
- 视觉主题「墨漆 · 暖木 · 鎏金」：CSS 变量 `--ink #0b0907 / --gold #e6c07a / --gold-hi #f7e3b0 / --cream #f4ead6 / --jade / --crimson`；字体 `--serif`（Noto Serif SC / Songti）用于标题与按钮、`--kai`（KaiTi / STKaiti）用于品牌副标与棋盘字、`--sans` 用于操作文案。
- `<style>` 整块重写：`#topbar` 悬浮玻璃胶囊（居中 `min(760px, 100vw-20px)`）；`#botbar` 改 6 键图标 Dock（`.dock-btn` + svg 图标，保留 `#bb-undo/#bb-hint/#bb-score/#bb-resign/#bb-restart/#bb-pause`）；`#replay-bar` 玻璃条（去掉 inline style，按钮 `white-space: nowrap` 防竖屏折行）；`.panel` 玻璃拟态 + 顶部金线 + `panelIn` 动画；`#score-panel` CSS 化；结算 `.end-crest` 印章；`.p-body/#score-list` 补 `touch-action: pan-y`（修 B7）。
- 首页 `#home-menu` 重排：桌面（`W≥820 且 W/H≥1.05`）左品牌 + 左→右渐隐遮罩，右棋盘；≤819.5px 或竖屏改「品牌 / 棋盘 / 菜单」三段式（`.hm-actions{margin-top:auto}`）。主按钮 `.hm-btn`（衬线粗体 + 副文案，`#hm-ai` 金底 / `#hm-pvp` 暗底 / `#hm-continue` 续局），次入口 `.hm-links` 三枚毛玻璃图标按钮（`#hm-help/#hm-records/#hm-quality`）。
- 窄屏吃子战果胶囊 `#tray-hud`（≤900px 显示）；横屏矮视口 `@media (max-height: 470px)` 收紧顶栏 / Dock / 首页留白。

### 9.2 3D 场景与质感
- 程序化纹理段重写：`drawWood`（宽色带 + 波纹年轮 + 细丝 + 颗粒，可平铺）、`boardTopTex`（1280×1419，暖蜜木 `#b18a5c/#7d5932/#dcc191` + 墨线双框 + 九宫斜线 + 炮/兵位标记 + 楷体阴刻楚河汉界）、`pieceTopTex`（256px 漆面 + 双金线圈 + 楷体阴刻字 + 弧形高光）、`pieceSideTex`、`tableTex`、`frameTex`、`feltTex`、`lightPoolTex`、`vignetteTex`、`ringMarkTex`、`dotMarkTex`、`bracketMarkTex`。
- 棋盘重做：底座 + 倒角红木外框（`ExtrudeGeometry` 圆角环 + 黄铜嵌线 `roundRectRingGeo`）+ 嵌入式盘面 + 墨绿毛毡桌垫（`#2f443b` 毛毡 + 黄铜细边）+ 深胡桃木桌面 + 暖光池（Additive）+ 桌面暗角（92×92 铺大防矩形边缘）。
- 棋子：新剖面（`PIECE_R 0.44 / PIECE_H 0.252 / PIECE_TOP_R 0.358`，底收边→鼓腹→圆肩→顶台阶），红漆 `#cc5043→#5b0f0b`、黑漆 `#6d6359→#110f0d`。
- 灯光：`HemisphereLight(0xfff1dc,0x2a1d12,0.38)` + 主光 `DirectionalLight(0xffe6c2,0.98)` `(-5.5,11,3.5)`（bias -0.0005 / normalBias 0.018）+ 冷补光 0.16 + 暖轮廓 0.14；删除无效的 `renderer.outputColorSpace` 行。
- 纹理生命周期：`makeTex` 给纹理 `userData.keep=true`，`disposeGroup` 跳过 keep 贴图（防清理标记时销毁缓存纹理导致重复上传/发糊）；WebGL2 下 Canvas 小纹理开 mipmap + anisotropy 8；`resetSceneGroups` 统一 dispose `TEX`。

### 9.3 相机、标记与交互场景
- `fitCamera` 升级：非环绕（对局）先迭代求机位距离，再沿相机 right/up 平移视点（`orbitShift`）使棋盘落在 `camFreeRect` 正中；首页环绕视点锁棋盘中心，`fillRatio` 取 8 方位角最坏占用；首页俯角桌面 0.66 / 竖屏 0.84。`camFreeRect` 顶/底边距改为 `min(26/24, H*0.045)`，横屏矮视口自动放宽；`homeFreeRect` 按 `.hm-brand/.hm-actions` DOM 实测占位。
- 标记：选中 = 金环（size 1.36，呼吸 0.78±0.22）+ 棋子抬起 0.075；吃子 = 红环（1.32，呼吸 0.74±0.26）；落点 = 翠绿圆点（0.82）；上一步 / 提示 = 四角括号（1.10 / 1.12，提示带淡绿底并呼吸）；`renderOrder=3`。
- 吃子托盘：宽屏毛毡两侧 3D 托盘；窄屏（`tray3dOn()` = `innerWidth>900`，与 CSS 断点一致）不生成托盘，被吃子直接回收，吃子战果由 `#tray-hud` 呈现；`rebuildTrays()` 在 `rebuildScreen()` 时按断点重建。
- 顺手修：`GameScreen.enter/enterReplay` 重置 `markers/lastMarks/hintMarks/selRing/selMesh/capMarks`；`clearMarkers` 落下 `selMesh`；`PadNav.showGridCursor` 重建脱离场景的光标；`PadNav.focusables` 首页改 `#home-menu button`；删除旧 `mkSquareMark/mkDiscMarker/glowDiscTex` 等死代码。

### 9.4 后处理与画质分档
- Bloom 阈值 0.9 / 软边 0.16；mix 校准为 `uBloom 0.13 / uVig 0.34 / uSat 1.03 / uCurve 0.2 / uWarm 0.012 / uAo 0.95`；`ssFor` 预算 2.6M、倍率上限 1.5。
- `defaultSSAO()`：`min(w,h)<600` 或 `pointer` 非 fine 时默认关闭；`loadSettings` 对旧存档缺 `quality.ssao` 字段回退 `defaultSSAO()`（不再读成 false）。

### 9.5 已做验收（CDP 无头 Edge + Node）
- 分辨率：1440×900、1280×800、900×700、844×390（横屏）、390×844（DPR2）、360×740（DPR2）——首页 / 对局 / 选中 / 吃子后 / 暂停 / 画质 / 人机配置 / 帮助 / 记录 / 结算 / 记谱 / 回放全部截图复核，`consoleErrors` 均为空。
- 流程：炮八平五→马8进7→炮五进四（吃卒，托盘/胶囊出现）→马7进5（吃回）；悔棋回滚后托盘与棋盘一致；认输→结算→记录→回放前进/退出→首页；人机开局 AI 约 2.5~3.5s 回着。
- 语法校验 11 个 `<script>` 块通过；`node --test tests/chinese_chess_rules.test.js` 17/17 通过。

### 9.6 尚未做（待确认）
- §1 P0 正确性缺陷（B1 马腿判定、B2 认输归属、B3 AI 令牌、B4 结算竞态、B5 PadNav engaged、B8 暂停计时、B10 读档校验等）与 §2 AI 引擎重做、§3 状态机重构均未动。
- §4 中尚未落地的交互项：暂停面板补「认输 / 重开」入口、回放进度条/自动播放、a11y 播报与 `aria-label` 细节、震动反馈。
- §5 中尚未落地的性能项：帧率看门狗、`fitCamera` 降频、按屏缓存纹理、`AI` 性能。
