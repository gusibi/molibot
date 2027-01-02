## 2027-01-02 — 侧栏 MOMO 入口换用巴哥人格徽标

- **MOMO 人格徽标**：桌面侧栏 MOMO 入口不再使用通用 `Compass` 图标，改为 `lib/superMomo/MomoMark.svelte` 内置的巴哥犬头像（`24×24` viewBox，展开侧栏 18px、折叠图标栏 16px）：浅褐毛色 `#F1C58E`、深色折耳、眉褶、深色口鼻与鼻头，沿用默认巴哥头像的配色与特征；其余侧栏图标保持 duotone / Filled 与 `currentColor` 着色不变。

验证：桌面 `chat-ui.test.mjs` 360 项通过（含 MOMO 入口使用 `MomoMark`、不再引用 `Compass`、徽标固定配色与无障碍隐藏断言）；桌面 `svelte-check`（4281 文件 0 错误 0 警告）通过；离线预览核对 64/32/18/16px 与明暗、激活底色下的可读性。未验证：真实 Tauri 窗口与隔离实例冷启动视觉走查、完整 Playwright UI、`pnpm verify:feature`、原生套件；未重启运行中的服务，桌面端需重新构建后生效。

## 2027-01-02 — 关注摘要移入 MOMO 右侧设置与超级入口 Header 对齐

- **关注摘要设置迁入超级入口**：桌面不再在全局设置提供「关注摘要」页，改为放在 MOMO 超级入口右侧「设置」抽屉，与「Agent 分流」以分段标签并列；关注摘要页签保留原有配置项、来源卡片、草稿与底部固定保存栏。
- **修复关注摘要设置加载失败**：补齐 Tauri HTTP scope 的 `/api/settings/attention-digest` 规则（`127.0.0.1` 与 `localhost`），消除 `url not allowed on the configured scope` 报错；HTTP scope 守卫测试同步覆盖该路由。
- **超级入口 Header 高度对齐**：MOMO 顶部 Header 与右侧设置抽屉 Header、普通 Agent 会话身份栏统一为 52px，对话流顶部留白顺延调整以保持悬浮头像与正文的间距。

验证：桌面 `attention-digest-settings.test.mjs`、`http-scope.test.mjs`、`settings-navigation.test.mjs`、`super-momo-composer.test.mjs`、`api-transport-guard.test.mjs` 共 30 项与 `chat-ui.test.mjs` 359 项通过；桌面 `svelte-check`（4280 文件 0 错误 0 警告）通过。未验证：需重新构建桌面端（含 Tauri 能力变更）并重启后生效（本环境无法访问外部 cargo target 卷，Rust 重建未执行）；隔离实例浏览器走查、真实桌面窗口视觉走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件未执行；未重启运行中的服务。

## 2027-01-02 — 共享对话框开关化与 MOMO 图片/文件/语音输入

- **共享对话框与开关**：模型选择、权限模式、附件与录音统一收在共享 `ChatInputArea` 中，通过 `showModelMenu`、`showPermissionSelector`、`showFileTool`、`showRecordingTool` 开关按场景显示；MOMO 关闭模型与权限选择，继续复用同一对话框并默认开启附件与录音。
- **共享语音录制**：录制逻辑抽到 `composerRecorder.ts`（Tauri 原生与浏览器 `MediaRecorder`），由共享对话框持有；Chat、Project Chat、Room 中重复的录音实现与托管状态全部移除，待发送音频预览也由附件栏统一管理。
- **MOMO 支持图片与文件附件**：有附件时提交走 multipart；服务端暂存上传、生成附件引用与媒体数据（图片含 `imageContents`），执行器在 App 作用域同样将附件带入目标会话，并在请求结束后清理暂存目录。MOMO 用户气泡显示附件名称标签，纯附件消息也可发送。
- **MOMO 对话对齐与悬浮头像**（同期）：用户消息使用主题强调色右对齐气泡，AI 回复使用中性左对齐气泡；顶部 96px MOMO 形象从紧凑的 64px Header 中悬浮出来，Header 采用与普通对话一致的 `data-theme-region="header"` 主题表面。

验证：桌面 `chat-ui.test.mjs` + `super-momo-composer.test.mjs` 370 项、SuperMomo `service.test.ts` + `store.test.ts` 75 项、`dispatch.integration.test.ts` 3 项、隔离实例 WebKit `tests/ui/super-momo-transcript.spec.ts` 3 项通过；根 `pnpm check` 与桌面 `svelte-check`（4280 文件 0 错误 0 警告）通过。未验证：真实 Tauri 原生录音、真实多主题/暗色视觉走查、真实外部渠道头像视觉走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务，桌面端需重新构建后生效。

## 2027-01-02 — MOMO 路由验收夹具、早期反馈与渠道投递加固

- **桌面路由模拟器对齐当前契约**：`tests/ui/support/super-momo-routing.ts` 按 `route_target` 结构化决策请求（无工具、决策 JSON 形状、state JSON）识别路由调用，按当前 criteria 键选择目标、澄清或进度查询。补齐无活跃任务时的通用 `status` 查询；低置信 Project 歧义使用 `clarifySource: "project_ambiguity"` 走默认 Agent 继续、不显示项目按钮；普通语义澄清仍只提供焦点会话选项。调度与执行模型在主用例表中补充到 37 案例 / 100 轮，另增长上下文 27 轮用例。
- **长任务早期有用内容**：MOMO 收到脱敏、可公开的只读工具结果后即时展示简短发现（“查到：…”），有具体动作时说明正在查什么；完全无公开内容时保持平台弱状态并记录 `timings.noUsefulFeedbackAt`；有实质发现、摘要或正文时记录 `timings.firstUsefulAt`。默认不增加模型调用，主任务工具与验证不变。
- **微信有证据的阶段摘要**：微信等不具备原地编辑能力的渠道，在原有 2 条进度消息预算内按请求发送带“阶段性摘要：”标识的简短发现，正式答案另发并带“正式答案：”标识；飞书、Telegram 继续原地编辑；并行两问各自绑定来源消息不串线，迟到或在途摘要不会覆盖终态。
- **飞书 outbox 错误分类与分段耗时**：新增飞书 outbox 错误分类，区分限流（遵循 `Retry-After`）、可重试错误、永久错误与发送结果未知；未知结果不盲目重发，分块中途失败标记 `uncertain`。请求 `timings` 新增 `deliveryStartedAt`、`deliveredAt`、`generationToDeliveryMs`，与 outbox 尝试/排队/发送耗时共同组成生成完毕到渠道确认的分段耗时。
- **回复冗余标题清理**：`naturalReply` 清理回复开头、后续段落开头、Markdown 标题及加粗/下划线加粗形式的“结论/总结”标签，保留原文引用、代码块、用户明确禁止与明确要求的报告格式；内置价值投资研究员模板移除无条件的“先给结论”要求并升至 2.0.1，新增内置 Agent 提示词守卫。
- **执行模型与决策模型验收**：同批 6 个脱敏任务 ×3 模型实测，默认 DeepSeek V4.1 Flash 唯一 6/6 且完成时间中位最快，当前证据不支持按任务分配不同执行模型。真实 JEV 路由六场景 17 轮中 2/6 案例、8/17 轮符合预期（智元、珠海坐船通过；其余多为用例目标过窄或低置信回退，长鑫/中芯选 Buffett），长上下文 27 轮两次 25/27、20/27 且均正确跨 Agent 回到旅行会话；故障注入与真实链路验证首选失败切换备用、全部失败保留焦点、明确不可用目标不被替换、Agent/Project 档案生成/缓存/刷新及失败保留旧档案均通过。

验证：合并后定向测试 `channelAdapter`、`builtInAgentPrompt`、`builtInAgentTemplates`、`workFeedback`、`service`、`liveReply`、`outbox`、`routeClassifier`、`router`、`routeCases`、`dispatch.integration`、`routingConcurrency.acceptance` 共 236 项通过，飞书 `messaging` / `runtime` 30 项通过；根 `pnpm check` 与 `pnpm build` 通过（`builtAt=2027-01-02T03:26:32Z`）；隔离 WebKit 6 个 MOMO spec 8 项全部通过（独立并行、技术问题跳过项目、长等待停止、审批按需打开、首次引导进度、延迟首答、转录对齐、路由设置）。离线路由用例 37/37 案例、100/100 轮及长上下文 27/27 通过。未验证：真实 App / 微信 / 飞书 / Telegram 四渠道本轮未执行（真实入站需用户账号侧发送消息，且收尾时运行中的桌面实例/服务进程已不存在；此前运行实例 `builtAt=2027-01-02T00:53:46+08:00`、`startedAt=00:53:54`、`sourceStale=true`）；真实渠道限流/结果未知网络链路、真实摘要模型调用、真实桌面窗口与原生套件、`pnpm verify:feature` 未执行。真实渠道验收需在统一重建并启动新实例后，由用户从各渠道发送测试消息并记录首次状态、首次有效内容与最终送达时间。

## 2027-01-02 — MOMO 路由对话用例表与全量回归脚本

- MOMO 优先识别对话历史的只读查询，保留原会话焦点。运行中补充用任务时间和状态辅助判断，实际插队前再次核对原运行。
- 修复并发首次选用默认 Agent 时留下空会话的问题。新增股票基金历史查询、投研和健身往返、Project 内帖子会话恢复和微信真实计时超时的回归。
- **统一路由用例清单**：新增 `tests/routing/super-momo-route-cases.md` 表格，把桌面/Web、微信、飞书、Telegram 四端的多轮路由对话预期汇总到一张表；每条用例逐轮标注「新开 / 继续 / 澄清 / 不可用 / 补充合并 / 插队 / 依赖等待 / 状态查询 / 停止 / 纠正 / 审批」及预期目标、会话编号、时间间隔、任务状态与低置信度/故障模拟。
- **按清单全量运行**：新增 `src/lib/server/superMomo/routeCases.ts` 解析清单并用真实 classifier + router 重放每轮状态；`pnpm test:super-momo-route-cases` 跑离线自检，`pnpm momo:route-cases` 可按 `--channel` / `--case` 过滤，`--send` 使用配置的 JEV 决策模型对清单全量实测并输出逐轮预期/实际对比。`resolveJevConfig` 只读本机设置，不输出凭据。
- **覆盖既有与新增场景**：包含 32 个对话用例 / 81 轮消息，覆盖长鑫中芯、恒生科技、沸点、CUA、低置信度兜底（RWKV「那算了 我不试用了」）、旧会话回归（含跨 Agent/跨日回到智元旧会话）、微信大巴分类器超时回落当前会话、Project 切换与恢复、并行指定 Agent、运行中补充/查询/停止/审批/依赖等待以及微信/飞书/Telegram 真实多轮对话。

验证：`pnpm test:super-momo-route-cases` 4 项通过，离线 `pnpm momo:route-cases` 32 案例 / 81 轮全部通过；已加入 `pnpm gate` 作为 `super-momo-route-cases` 步骤；根 `pnpm check` 通过。未验证：真实 JEV 模型的 `--send` 全量实测、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务。

## 2027-01-02 — 桌面 MOMO 对话改为主题色用户气泡、中性回复气泡与悬浮头像

- **主题色用户气泡**：桌面 MOMO 主对话中用户发送的请求与补充消息改为右对齐气泡，填充主题强调色（`--accent` / `--on-accent`）并带圆角与柔和阴影；运行状态与停止/重试操作对齐在气泡下方，不再以灰色气泡或与正文混在一起的左侧纯文本显示。
- **中性 AI 回复气泡**：AI 回复改为左对齐气泡，沿用此前用户气泡的灰色表面、边框与阴影，而不是普通 Agent 对话的裸正文或主题族回复气泡，让 MOMO 更像一段独立对话而非任务列表。
- **渠道头像替代文字标签**：查看外部渠道对话时，用户气泡内不再写「微信」等来源文字，改为气泡右侧显示渠道品牌圆形头像（`CHANNEL_LOGOS`，未知渠道显示通用用户图标），渠道名仅保留在无障碍标签与悬浮提示中。
- **紧凑 Header 与悬浮形象**：MOMO Header 恢复 64px 紧凑高度并接入 `data-theme-region="header"` 主题表面，与普通对话 Header 使用同一背景色（如 Raft 主题的 `#fffaef`）和底部分隔线；96px 形象头像从 Header 中悬浮出来，下缘超出 Header 32px，正文顶部与渠道条中列预留空间避免遮挡。
- **对话式分隔**：移除请求条目之间的全宽发丝分隔线，改用对话式留白；阶段摘要保留 accent 左边线与内边距。

验证：桌面 `chat-ui.test.mjs` 与 `super-momo-composer.test.mjs` 370 项、隔离实例 WebKit `tests/ui/super-momo-transcript.spec.ts` 2 项通过（断言用户气泡为 `--accent` 背景与 `--on-accent` 文字、回复为不同的中性气泡并保持左右对齐，Header 高度 ≤66px、Raft 主题表面为 `#fffaef` 且头像下缘超出 Header）；桌面 `svelte-check` 4279 文件 0 错误 0 警告；隔离实例截图确认紧凑 Header、悬浮头像与双气泡布局。未验证：其他主题族与暗色 Header 表面的逐族视觉走查、外部渠道头像的真实视觉走查、真实 Tauri 窗口、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务，桌面端需重新构建后生效。

## 2027-01-02 — 桌面 MOMO 按作用域隔离对话

- **取消跨渠道混排**：桌面 MOMO 主对话恢复只读取桌面 App 作用域，不再把微信、飞书、Telegram 等 Bot 作用域的请求与消息混入桌面消息记录，也不提供跨渠道混排的「全部」视图。数据库本就按 `scope_key` 隔离存储，本次修正的是桌面默认读取与展示层。
- **按对话查看渠道记录**：右侧「超级入口对话」仍按作用域列出桌面端与各 Bot 对话；选择外部渠道对话后在顶部显示当前查看的对话与「返回桌面对话」，以只读方式查看该作用域的完整历史，并可停止、审批或回复澄清。「查看全部对话」入口移除，选择桌面端对话即回到默认桌面主对话。
- **服务端单作用域读取**：`GET /api/super-momo` 的 state、history、changes 与 events 每次只读取一个作用域；未传 `scopeKey` 时固定为桌面 App 作用域，传入时先校验该作用域可访问再读取。移除不再使用的跨作用域混排查询、全局事件游标与全局变更等待器。

验证：`store.test.ts` + `service.test.ts` 73 项（含桌面 API 默认只返回桌面作用域、传 `scopeKey` 才返回所选 Bot 作用域的回归用例）、桌面 `chat-ui.test.mjs` + `super-momo-composer.test.mjs` 369 项通过；根 `pnpm check` 通过、桌面 `svelte-check` 4279 文件 0 错误 0 警告。未验证：隔离实例冷启动走查、真实 Tauri 窗口观察、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务，桌面端需重新构建后生效。

## 2027-01-02 — MOMO 路由诊断与决策请求结构修正

- **路由请求结构**：TypeSafe JEV / Cloudflare JEV 收到 JSON 决策上下文时按结构化字段发送，不再把整段状态 JSON 再包成字符串（`state.request`）；普通文本上下文仍沿用 `{ request: ... }` 包装。这样决策模型能直接读取 `request`、`localTime`、`targets` 与各会话轮次。
- **路由记录可诊断**：`request_routed` 活动详情除 `choice` / `confidence` / 模型外，补充 `probabilities` 与上下文规模（估算 token、字节数、是否截断、聚焦轮数与候选数）；设置 `MOM_LOG_VERBOSE=1` 时额外输出 `route_decision_request` 完整状态与问题。
- **路由原因与等待文案**：模型选择新建会话不再误标为 `explicit_new_session`，改为 `semantic_new_session`；路由等待期间不再向渠道发送「我在核对这条消息和之前对话的关联…」填充消息，仅保留平台输入状态。
- **低置信度默认回落到当前会话**：存在聚焦 Agent 会话时，低于 0.6 的普通 Agent 续聊、默认 Agent 新会话选择视为未通过，进入路由默认连续性逻辑沿用当前激活会话；显式专家 Agent 目标、Project 与审批/停止等控制动作仍按既有规则校验/澄清，避免破坏领域路由与安全边界。
- **路由提示词强化时间关联**：顶层 state 新增 `currentSession` 指向当前激活会话；指令要求决策模型结合 `secondsSinceLastReply`、本地时间与最后一条助手发言判断短回复/承接回复（如「那算了」「不试用了」「好的」「继续」），即使没有关键词重合也应优先续聊当前会话。
- **手动复现脚本**：新增 `scripts/momo-route-jev.ts`，可按作用域和消息（或历史 `--seq`）重建完整 JEV 决策请求并做结构校验；默认 dry-run 走真实 provider 组包路径但不联网，加 `--send` 才调用配置的 JEV 模型。

验证：SuperMomo 全套 217 项（含 `dispatch.integration.test.ts` 真实分类器+Runner、`routeClassifier.test.ts`、`router.test.ts`、`service.test.ts`、`workFeedback.test.ts`、`liveReply.test.ts`）通过；`pnpm test:super-momo-regression` 21 案例 / 33 测试通过；根 `pnpm check` 通过；`scripts/momo-route-jev.ts --seq 24` dry-run 校验确认发给 JEV 的 state 为结构化对象、`currentSession=S1`、聚焦会话 current=true 且带 2 轮对话。未验证：真实 JEV 路由调用效果、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务。

## 2027-01-02 — MOMO 状态与进度文案去噪

- **路由阶段不再显示排队**：桌面 MOMO 在只选择处理助手时显示「正在选择助手」而非「排队中」；真正等待前一项任务时显示人类可读说明，内部 `waiting_for_request` / `waiting_for_session` 等代码不再出现在界面。
- **进度只讲具体动作**：Bash 工具标签允许具体进度描述（如安装依赖、运行测试、检查项目结构），模型标签缺失或不安全时按命令推导固定分类；仍没有具体动作时不发布进度，不再输出「正在执行命令」或请求无关的填充句。阶段性摘要校验与提示词同步拒绝泛化状态输出。

验证：`channelAdapter.test.ts`、`toolDisplay.test.ts`、`workFeedback.test.ts`、`liveReply.test.ts`、`service.test.ts`、`bashApprovalSchema.test.ts` 定向用例通过；桌面 `super-momo-composer.test.mjs` 10 项与 `chat-ui.test.mjs` 359 项通过；根 `pnpm check` 与桌面 `svelte-check`（4279 文件 0 错误 0 警告）通过。未验证：真实桌面窗口走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务。

## 2027-01-01 — Computer Use 新增 Cua Driver（trycua/cua）引擎

设置 → Computer Use 新增第三个桌面操控引擎「Cua Driver」：检测 `cua-driver` 安装位置与版本（macOS 读取 `/Applications/CuaDriver.app` 的 Info.plist，Linux/Windows 读取版本目录并回退 `--version`），检查 GitHub 稳定版 `cua-driver-rs-v*`（忽略 nightly 与撤回版本），一键安装/升级时按固定版本下载发布包中的安装脚本并用 `SHA256SUMS` 校验后非交互执行（不修改 PATH、不改写本机其他 Agent 配置、不写系统调度器），随后自动配置 `cua-driver mcp` 的 stdio MCP 服务；启用任一引擎时统一停用其余 Computer Use 引擎。macOS 权限区域新增 `CuaDriver.app` 授权指引与「在访达中显示」，支持运行 `cua-driver doctor` 查看环境诊断。活动适配器覆盖默认 packed 工具（`apps` / `computer` / `browser`）与 legacy 工具名，在对话时间线与 HUD 中显示引擎名与动作批次摘要。

验证：`desktopComputerUse.test.ts` 9 项、`computerUse.test.ts` 9 项、`conversationActivity.test.ts` 16 项、桌面 `api.test.ts` + `activityView.test.ts` 133 项、`chat-ui.test.mjs` 359 项通过；根 `tsc --noEmit` 与桌面 `svelte-check`（4279 文件 0 错误 0 警告）通过。未验证：真实 Cua Driver 安装与桌面操控、macOS 辅助功能/屏幕录制授权流程、隔离实例冷启动走查、完整 Playwright UI、原生套件与 `pnpm verify:feature`；未重启运行中的服务。

## 2027-01-01 — 定时结果筛选与每日关注摘要

定时任务结果改为静音优先、按天合并：只有失败、待确认结构化信号或结果正文中的明确关注标记才进入首页「关注摘要」，遵循 22:00–09:00 安静时段与每日 ≤2 条条件性建议，安静时段的事项顺延到下一个活动窗口。GitHub Actions 失败运行与企业邮箱重点邮件作为只读来源并入同一摘要：企业邮箱读取 `onlinestool` 项目邮箱巡检台账（项目任务判为重要的邮件直接进入，未分级邮件按发件人/关键词筛选），不调用拉取/标记命令、不改项目任务状态；项目或台账缺失时限流提示一次。新增桌面「设置 → 助手 → 关注摘要」页面，可选择是否纳入定时任务结果、安静时段与上限，以及逐来源启停和关注范围（GitHub Actions 仓库、失败筛选与间隔；企业邮箱项目、重要发件人、关键词与上限）。

验证：服务端与桌面定向测试通过（含新增设置页守卫、导航守卫与 359 项 UI 守卫），根类型检查与桌面 `svelte-check` 通过，GitHub Actions 与真实邮箱台账只读烟测通过。未验证：渠道主动推送、关注摘要设置页的隔离实例浏览器走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件；本轮改动尚未重建并重启到运行实例。

## 2027-01-01 — MOMO 长任务提前反馈

微信、飞书和 Telegram 私聊收到请求后立即显示平台工作状态。如果任务持续约 3 秒，MOMO 会简短说明当前步骤或等待原因。飞书和 Telegram 尽量在同一条消息里更新进展和答案，微信最多发送两条进度。任务继续完整执行。

超级入口减少固定开场标题，按实际渠道组织回复，支持把私聊附件交给执行模型。只有一个可停止任务时，明确的停止命令直接生效，无需等待模型选择任务。

- **终态投递可靠性**：最终回答不再等待在途进度或阶段摘要写入完成；迟到写入发现终态已独占消息后自动修复回最终答案，独立最终消息则改为短指针。关闭阶段摘要、切换模型或撤权会立即撤下已展示摘要。
- **附件连续性**：入站附件与图片在排队补充、运行中插队和澄清恢复后都会保留给执行模型；桌面 MOMO 暂未提供附件上传入口。
- **停止与路由一致性**：各入口统一识别 `/stop`、`停止`、`停止当前任务`，停止只发送一条通知并以 aborted 收尾；同一模型不会因同时是默认文本模型和已配置决策模型而重复分类。
- **投递耗时观测**：请求 `timings` 新增最终投递总耗时、渠道调用耗时、业务重试次数与 outbox 尝试/排队/发送耗时；飞书 outbox 记录重试、慢排队和终态失败日志；阶段摘要设置串行保存并按最新意图落盘，缺少凭据时提前诊断。

验证：`service.test.ts` 56 项、`liveReply.test.ts` 34 项、`outbox.test.ts` 10 项、`routeClassifier.test.ts` + `router.test.ts` 48 项、`workFeedback.test.ts`、`channelAdapter.test.ts` 与飞书 runtime 定向测试通过；根 `tsc --noEmit` 与桌面 `svelte-check` 0 错误。未验证：真实 Provider 路由与摘要调用、真实飞书/Telegram/微信投递时延与限流、隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务。

## 2027-01-01 — MOMO 路由复用阶段摘要

- **保留阶段摘要作为路由摘要**：长任务产生的阶段性摘要不再在进入终态、待审批、撤回或服务重启核对时物理清空；`entry_requests.live_summary` 保留文本，并新增 `live_summary_stale` 标记。终态、撤回、待审批与重启核对将摘要标为 stale；同一请求发布新摘要时自动恢复为非 stale 展示。不新增任何摘要模型调用，也不重写已生成的摘要内容。
- **路由优先读取保留摘要**：`listRoutingTurns` 为历史问答的助手侧优先返回已保留的阶段摘要，没有摘要时继续回退原正式回复；路由上下文的 7 天窗口、会话/轮次数量与字符预算保持不变。
- **公开视图不暴露 stale 摘要**：状态快照、历史分组、实时变更预览与 `waitForRequest` 均隐藏 stale 摘要；摘要仍不写入普通会话消息、搜索索引、导出或长期记忆。数据库仅增量增加 `entry_requests.live_summary_stale INTEGER NOT NULL DEFAULT 0`，已有带摘要的非运行请求幂等标记为 stale；旧版本可忽略新列运行，升级前沿用现有数据库备份流程。

验证：根 `pnpm check` 通过；SuperMomo 全套 188 项测试通过（含新增保留摘要持久化、路由优先使用摘要及回退、撤回/重启后标记 stale 与公开视图隐藏断言）。未验证：真实 Provider 路由调用、真实渠道投递、隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务。

## 2027-01-01 — 决策模型默认选择与密钥显隐

- **默认决策模型可直接选择**：决策模型页的「已配置的决策模型」顶部新增默认决策模型下拉框，列出各接入及启用/配置状态；未启用或配置未完成的模型不可选，切换仍需保存生效。原模型行的「用于 Auto」快捷入口保留。
- **已保存密钥按普通密码框显示与切换**：展开决策模型卡片时通过专用 `POST /api/settings/adaptive-thinking`（`action: "reveal-secret"`）按模型 ID 读取保存的 API Key / Token，默认以掩码值显示；眼睛按钮只在掩码与明文两种状态间切换，不再显示「已保存；留空保留」占位文案或额外读取中状态。接口响应 `Cache-Control: no-store`，常规设置读取和保存投影仍只返回 `hasApiKey` / `hasApiToken`，不回传密钥；保存值只用于展示，不会写回草稿或随保存重发。
- **共享密钥输入框收敛**：`SecretInput` 仅在有可显示内容（已输入值，或调用方声明可读取保存值）时显示眼睛按钮；空字段不再出现无响应的按钮，隐藏按钮时同步收回输入框右侧留白。连接器沿用显式拉取保存 Token 的路径。

验证：`adaptiveThinking.test.ts` 17 项、桌面 `api.test.ts` 118 项、`chat-ui.test.mjs` 359 项通过；根 `pnpm check` 通过，桌面 `svelte-check` 4277 文件 0 错误 0 警告。未验证：真实桌面窗口视觉与交互走查、隔离实例冷启动、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启正在运行的服务。

## 2027-01-01 — 桌面 MOMO 汇总飞书/微信历史与实时步骤，Bash 默认限时

- **跨渠道历史**：桌面 MOMO 的状态、历史、分页、事件流与实时等待改为同时读取桌面 App 与各 Bot（飞书/微信等）作用域，按请求创建时间倒序混排并用不透明全局游标翻页，不再只显示桌面作用域。列表与当前任务栏显示来源渠道标签；桌面可直接对 Bot 作用域内的请求执行停止、审批与澄清回复。
- **运行状态与卡住提示**：MOMO 工作区、当前任务栏与其他任务弹层接入 Agent 活动记录，展示当前步骤（如执行命令/模型思考/等待审批）、已运行时长，单步超过 2 分钟显示可能卡住的提示并保留停止入口。
- **Agent 首页运行卡片**：运行中卡片新增当前步骤、该步骤已运行时长与卡住提示；点击运行卡片打开对应实时对话而非概览页，内部 SuperMomo 会话回退到只读会话视图。
- **超级入口对话进入普通列表**：SuperMomo 在 Agent 中创建的真实会话不再被归为内部诊断记录，统一出现在普通 Web 对话列表、Agent 首页与历史检索中，并标记「来自超级入口」及来源（桌面端/飞书/微信等），列表的来源图标、来源文字与侧栏标签按真实发起渠道显示而非 Web；桌面端将其按只读历史打开，不改动或删除原会话。右侧工具栏新增「超级入口对话」入口，按 SuperMomo 会话作用域聚合展示：一个 Bot（或桌面端）对应一条多轮对话，即使请求分散在多个 Agent 与多个 Agent 会话也合并为一条，显示对话轮数、最新问题、回复预览与运行状态并支持搜索；选择某条对话后 MOMO 视图收窄到该对话并显示返回全部入口，外部 Bot 对话在 MOMO 中按只读历史查看，不再拆成单次 Agent 会话。
- **Bash 分级超时与网络请求约束**：前台 Bash 未指定 `timeout` 时普通命令默认限时 120 秒，下载/传输、包安装与构建类命令默认限时 600 秒（显式 `timeout` 优先，仍可改用 `background: true`）；工具说明与 `command` 参数描述要求快速 API 请求用 `--connect-timeout` / `--max-time 20` 等有界参数，下载与大文件传输使用更长 `--max-time` 或后台任务（curl 默认连接超时 300 秒）。

验证：`desktopConversations.test.ts` 28 项、`bashTimeout.test.ts` 13 项、`bash-output.test.ts` 28 项、SuperMomo `store.test.ts` + `service.test.ts` 65 项、`dispatch.integration.test.ts` 1 项、桌面 `homeAdapters.test.ts` 8 项、`super-momo-composer.test.mjs` 与 `chat-ui.test.mjs` 368 项通过；根 `tsc --noEmit` 与桌面 `svelte-check`（4277 文件 0 错误 0 警告）通过；此前已在真实 SuperMomo 数据库临时副本核对跨作用域返回 24 条分组记录（飞书/微信/桌面）且最新事件游标生效。未验证：桌面隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature`、原生套件、真实 Provider 与渠道；未重启用户正在运行的服务，改动需重新构建/启动后生效。

## 2027-01-01 — MOMO 连续追问

MOMO 优先从近 7 天各个助手和项目的会话中识别追问。即使中间聊过其他话题，也能选回原会话。正常情况下，一次决策就能确定继续哪段会话、合并哪项任务或交给谁新建会话。分类器超时或全部失败时，若当前焦点是仍可用的 Agent 会话且没有活跃请求或待选澄清，就继续该会话，不再新建或落回旧默认会话。普通追问不再因续聊置信度偏低弹出助手菜单，日常回复避免固定用「结论」开头。首选决策模型超时时会为备用模型预留时间，路由记录可查看各次尝试结果。

## 2026-12-31 — MOMO 长任务阶段性摘要与原地更新

- **默认不增加模型调用**：App 的 MOMO 与超级入口 Bot 私聊继续直接展示主模型可见正文；无有效证据时不生成摘要、不创建占位消息，只有弱状态或平台输入提示。
- **可选小模型摘要**：设置中显式开启并选择文本模型后才调用，展示额外用量、传输范围与当前模型；总结请求关闭思考、禁用工具与记忆写入，与主任务队列/会话锁隔离，不具备路由、审批或宣告完成的能力。所选模型无法确认支持关闭思考时提示配置者并跳过，不静默回退主模型。
- **受控生成**：默认执行开始 5 秒后首次检查、后续生成至少间隔 15 秒、单次最长 5 秒、每请求最多 6 次（失败计数）；仅消费当前请求、已接受补充、授权并脱敏的新增可披露证据、必要可见正文与上一版摘要。空白、重复、计划腔、审批/路由越权或宣称任务完成的输出不展示；旧结论失效时先撤下再核对。
- **原地交付与终态**：App 在请求原位显示带「阶段性」标签的摘要，主模型正文出现或待审批/澄清时暂停摘要，正式答案在同一位置替换并清除临时内容；Bot 在可编辑渠道复用单条消息（Telegram / 飞书编辑消息），同一回复写操作串行、限流合并最新版、迟到编辑不得覆盖或残留为临时摘要；关闭/切换/撤权会撤下已失效的阶段摘要；无编辑能力的渠道不调用总结模型，只交付完整答案，超长答案分段附明确标识；发送结果不明不猜测、不盲目重发；服务重启后核对运行与消息绑定，无法确认时停止摘要并提示待核对，不重放工具或重建消息。
- **临时内容边界**：摘要只作临时展示，不写入消息、搜索、导出、长期记忆或模型后续上下文；仅保留恢复所需的绑定、版本、计数与脱敏时序。持久化采用增量兼容结构：`entry_requests.live_summary` 可空列与 `entry_live_replies` 新表在启动时按需 `ALTER TABLE` / `CREATE TABLE IF NOT EXISTS` 添加，既有数据库自动升级且无需迁移旧数据；旧版本忽略新增列/表即可回退，升级前仍可按现有数据库备份流程保留回滚副本，旧配置默认关闭。
- **设置与桌面**：新增设置分区与 `GET/PUT /api/settings/super-momo-live-reply`，桌面通过 `lib/api.ts` 访问并已加入 Tauri HTTP scope；旧配置/非法值默认关闭。

验证：根 `pnpm check`、桌面 `svelte-check`（4275 文件 0 错误 0 警告）、`liveReply.test.ts` 28 项（含迟到首次发送修复、限流期间新摘要保留与切换/关闭撤下）、设置整对象 round-trip、superMomo 与相关渠道测试 214 项、桌面 HTTP scope / API 守卫 / 设置导航与 MOMO 结构测试 25 项通过。未验证：真实 Provider、真实渠道账号编辑与限流、隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件。

## 2026-12-31 — MOMO 更早显示回复

MOMO 减少了回复前的记忆准备时间，并在工具返回后优先给出已有依据的结论。桌面端保存消息后即可继续发送，首段正文生成后随即显示。MOMO 私聊不再发送占位消息，Telegram 和微信可显示临时输入状态。

## 2026-12-30 — MOMO 抽屉与操作反馈细节收敛

- **搜索不再被旧结果覆盖**：输入变化立即作废在途搜索请求，慢响应不会回写已过时的查询；重置搜索时同步清理「加载更多」状态，搜索失败可就地重试。
- **记忆面板去内部字段**：项目项只显示项目名（无名时回退 ID），待审批项优先显示摘要/可读标题，长期偏好不再展示内部命名空间。
- **审批与澄清即时回应**：点击同意/拒绝或澄清选项后立即显示「处理中…」，与停止按钮的「停止中…」反馈一致。

验证：桌面 `svelte-check` 4272 文件 0 错误 0 警告；桌面结构守卫 392 项通过（含新增抽屉搜索与反馈断言）。未验证：完整 Playwright UI、`pnpm verify:feature`、原生套件与隔离实例冷启动走查。

## 2026-12-30 — MOMO 回复复用 Agent / Project 的共享 Markdown 渲染

- **统一渲染入口**：MOMO 已完成的回复改用 `ChatMarkdown.svelte`（与普通 Agent、Project 共用代码块、表格、列表、链接、任务列表、Mermaid/D2 图表、长文大纲与复制代码等能力），流式输出改用 `StreamingChatMarkdown.svelte` 按块增量渲染并保留文本选区。
- **主题与样式一致**：MOMO 消息流标记 `data-theme-region="chat"`，流式与最终回复共用 `.super-momo-message` 容器，Markdown 样式继承根主题 token，随应用主题族与深浅色切换；通知角色保留紧凑字号与次要文字色。
- **清理旧路径**：移除 `<pre class="super-momo-streaming">` 与消息内 `<p>{message.content}</p>` 纯文本渲染及对应样式。

验证：桌面 `svelte-check` 4272 文件 0 错误 0 警告；`super-momo-composer.test.mjs` 新增复用断言后 7 项通过。未验证：真实桌面窗口中的 Markdown 排版与多主题切换视觉走查、隔离实例冷启动、完整 Playwright UI 与 `pnpm verify:feature`。

## 2026-12-30 — 桌面与 Web 动效统一为可打断的表面过渡

- **统一曲线与节奏**：桌面与 Web 共用时效 token（新增 `--duration-exit: 130ms` 与 `--ease-exit`），`--ease-spring` 改为无过冲的临界阻尼曲线；Web Tailwind 默认过渡时长/缓动与按钮、开关、标签页过渡改为语义 token，移除 `transition-all`。
- **可打断的进出场**：设置外壳、通用弹窗、右侧 Inspector、记忆追踪与对话历史抽屉、弹出菜单、MOMO 条目与 Agent City Inspector 从一次性关键帧改为 `@starting-style` / `data-state` / `.closing` 驱动的 CSS transition，退场反走同一路径并保留节点到过渡结束；窄窗侧栏抽屉与遮罩补齐滑入滑出与点击穿透控制。
- **布局变化不再逐帧改布局属性**：侧栏折叠/展开通过 View Transitions API 快照补间（不支持或降级时瞬时切换）；输入区上下文条、思考档位滑杆、更新下载进度改为 `transform` / 容器查询单位，插件嵌入框移除高度过渡，Computer Use HUD 归位改用 Web Animations API 且拖拽可从当前位置打断。
- **列表与其余表面**：`listMotion.ts` 的入场、退场与 FLIP 重排改为解析 CSS `--ease-*` token 并与 `--duration-exit` 对齐，输入区换行回流直接引用 `--duration-fast` token；技能详情、小程序启动台、会话空态与记忆整合状态从关键帧改为可打断 transition。
- **降级与文档**：`prefers-reduced-motion` 全覆盖（含 View Transition 名称关闭），低性能模式关闭新增表面过渡与位移；同步 `docs/guides/ui/desktop-patterns.md` 与 `tests/ui/chat-agent-header.spec.ts` 的会话抽屉断言。

验证：桌面 `svelte-check` 4272 文件 0 错误 0 警告；根 `pnpm check` 通过；定向 `motion-system.test.mjs`、`chat-ui.test.mjs`、`super-momo-composer.test.mjs` 368 项通过，后续补充改动复跑 `motion-system.test.mjs` + `chat-ui.test.mjs` 362 项通过。未验证：真实桌面窗口与窄窗/宽屏/深浅色观的隔离冷启动走查、长内容下的实际帧率测量、完整 Playwright UI、`pnpm verify:feature` 与原生套件。

## 2026-12-30 — 桌面端危险操作统一为应用内确认

- **原生对话框清零**：收藏记忆删除、持久执行取消、看板计划删除/取消、小应用安装信任提示、插件目录导入与生命周期（清缓存/删配置/删数据/卸载）全部从 `window.confirm` 改为应用内 `AlertDialog` 或行内二次确认，取消不产生副作用；对应 store 不再自行弹确认，确认动作交给界面。
- **看板追加额度改为表单对话框**：去掉 `window.prompt`，改用数字输入对话框并校验大于 0 的整数 Token，非法输入就地提示且不关闭。
- **机器守卫**：新增 `native-dialog-guard.test.mjs`，扫描桌面源码禁止再次出现 `window.confirm` / `window.prompt` / `window.alert`，并纳入 `test:unit`。

验证：桌面 `svelte-check` 0 错误 0 警告；新增 `native-dialog-guard.test.mjs`、更新后的 `chat-ui.test.mjs` 小应用信任断言与 `super-momo-composer.test.mjs` 通过，桌面结构守卫全套通过。未验证：完整 Playwright UI、`pnpm verify:feature`、原生套件与隔离实例冷启动走查。

## 2026-12-30 — MOMO 大历史路径与流式写入降噪

MOMO 历史分页改为批量加载（每页固定数量查询，不再逐组 N+1），补齐父子请求、澄清与活动索引；请求序号在写事务内分配，避免并发共享序号。流式输出按 100ms 合并快照写入并只发紧凑增量事件，终态后丢弃迟到片段。检索的历史请求、审批活动、日期与关键词过滤下推到 SQL，并按键取回命中请求的实时授权目标，撤销目标后旧消息不再可见。路由分类器在单个 Provider 请求失败或返回畸形结果时在同一超时预算内顺序切换下一个可用 Provider，路由活动记录 `routeMs` 与模型调用耗时。

验证：`tsc --noEmit` 0 错误；服务端 superMomo 全量定向测试 87 项通过（含并发序号、分页批量一致性、流式合并/替换/终态清理、超过最新 500 行检索与撤权过滤、Provider failover 与超时截断）。未验证：真实 Provider、桌面端定向测试与隔离实例冷启动。

## 2026-12-30 — MOMO 交互收敛：少让用户做决定，危险操作分两步

MOMO 主对话去掉常驻「新开会话」勾选与手动刷新（系统按话术判断新会话并自动轮询），已完成请求不再重复状态与内部路由动作徽标，操作结果以提示条即时回应；空态直接说明如何点名 Agent 或项目。右侧抽屉：状态面板去掉重复计数并修正会话状态文案；历史检索改为边输入边搜索，时间/类型/来源筛选收进默认折叠的「筛选」，命中可打开原会话；记忆面板隐藏空分区并本地化角色与状态；数据面板把备份改为下拉选择并自动选最新，恢复与删除都要二次确认且可取消，导出/备份/恢复/删除结果可见。渠道实例设置里「允许路由的项目」改为按项目名勾选，不再手填项目 ID。

验证：根 `pnpm check`、桌面 `svelte-check` 0 错误 0 警告；桌面结构守卫 `chat-ui.test.mjs` 与 `super-momo-composer.test.mjs` 360 项、服务端 superMomo 定向测试 59 项通过。未验证：隔离实例冷启动走查、Playwright UI 套件与真实 Tauri 窗口。

## 2026-12-30 — MOMO 界面收敛为极简对话与右侧抽屉

进入 MOMO 后主窗口只保留对话：左侧导航默认临时折叠为图标栏，身份栏与介绍卡片全部隐藏，顶部居中显示动画形象、右上角仅留刷新小图标。形象的表情按运行态自动切换（待机用设置中的默认表情，等待、思考、执行与失败各有独立表情）。运行状态、历史检索、记忆、数据与 Agent 分流设置统一收进右侧快捷导航竖条对应的滑出抽屉，窄窗下抽屉覆盖对话而不挤压布局。

## 2026-12-30 — MOMO 点名分派与主对话连续性

点名新目标时，MOMO 将请求与其他助手的在途工作分开。存在多个可能的历史来源时，澄清列出对应会话。简单单位换算和独立的概念定义问答在分类模型不可用时由默认助手处理。桌面可在原请求内纠正并查看结果，切页后保留草稿、已加载历史和阅读位置。服务更新提示移到窗口内容区下方。

## 2026-12-30 — MOMO 入口新增八哥犬动画形象并支持在外观设置定制

MOMO 工作区顶部介绍栏新增动画八哥犬形象，默认使用 Bloub 毛绒（plush）材质，仅出现在该入口与设置预览；基于 `@meowsora/bloub-core` 的公开定义接口构造八哥犬轮廓、配色与表情，随会话状态在待机 / 聆听 / 思考 / 工作间切换并跟随指针，跟随应用明暗主题，低性能或减少动态时保持静态帧。设置 → 外观新增「MOMO 形象」卡片，可实时预览并选择形象（八哥犬 + 内置形状）、材质（纯色 / 毛绒 / 贴纸 / 矩阵）、颜色（八哥黄 + 内置 12 色）与表情，支持恢复默认，按设备保存并在 MOMO 页面即时生效。

验证：桌面 `svelte-check` 0 错误 0 警告；`momoAvatar.test.ts` 5 项、`super-momo-composer.test.mjs` 5 项与桌面结构守卫 384 项通过；`vite build` 通过；隔离实例实测默认毛绒预览、切换与重置、跨刷新持久化、暗色模式与 MOMO 页 44px 头像渲染，无页面错误。未验证：真实 Tauri 桌面窗口、完整 Playwright / `verify:feature` 全套件。

## 2026-12-29 — 自动清理失效技能收据并修复技能页顶部控件越界

技能页按文件系统事实自动清理已删除项目/目录留下的安装收据与关联分发记录，不再累积「文件缺失」幽灵卡片；读取失败或权限不足时保留收据。右上搜索与来源/排序控件改为可收缩并受容器约束，技能筛选栏追加右内边距避免下拉右边框被裁切，异常状态文字按状态着色。

验证：技能管理定向测试 72 项、桌面 `svelte-check` 与多宽度几何检查通过；已构建并重启托管服务，实测失效收据清理完成（193 → 85，缺失卡片 0）。

## 2026-12-29 — MOMO V1：独立主对话、路由、并行执行与历史检索

- **独立入口服务与数据库**：新增 `src/lib/server/superMomo/*` 与共享契约 `src/lib/shared/superMomo.ts`，独占 `super-momo.sqlite`（WAL / 备份恢复 / 导出删除 / FTS5 与词项表回退）；普通会话以 `internal:super-momo` 身份隔离并继续过滤内部来源；普通模式不初始化新库，关闭实例不读取入口库。设置新增实例级 `superMomo`（默认关闭、fail-closed），桌面渠道表单支持开关、允许 Agent 与项目 ID，临时库整对象保存 → 新建 store → 加载回归通过。
- **命名统一为 super-momo**：代码中的 `superEntry` / `super-entry` 标识、文件、CSS 类、设置键、数据库文件名与 API 路径统一改为 `super-momo`（`/api/super-momo`、`super-momo.sqlite`、`internal:super-momo`、`superMomo`）；面向用户的名称保持 `MOMO`。
- **确定性路由与并行执行**：补充合并/插话（运行中精确 runId steer）、独立任务不同会话并行、同一会话互斥排队、显式目标/新开会话/纠正（副作用或未知结果不自动重放）、澄清绑定操作者与有效期（过期/迟到编号拒绝）、停止精确 runId、审批经原审批桥接续跑、崩溃或未知结果标记 `needs_verification` 且不重放；运行、交付与退回原聊天回执记录在入口库，交付幂等并区分失败与不确定。
- **MOMO 语义目标选择**：确定性规则未命中目标时为每条新消息至多调用一次结构化路由分类器，仅在已授权 Agent / Project 与公开路由说明中选择；显式目标、引用、纠正与运行控制仍优先，模型超时 / 非法返回 / 低置信度回退默认 Agent，并由服务端校验准入；界面路由元数据显示真实目标名称。
- **连续发送、语义路由与会话复用**：模型上下文按发送顺序排序并优先保留在途请求；补充按序合并并失效旧决策，运行中 steer 拒绝或未知不重放；依赖请求与同会话请求串行，父任务失败、取消或失联时阻止等待者另开会话；完成类查询仅使用完成证据；请求级记录接收、路由、开始、首段内容与完成时间，重启后路由中断不重放。
- **历史检索与三层记忆**：本地时区自然日 UTC 左闭右开、仅按真实完成时间判定“昨天完成”、任务进展证据与未知明确标注；短期 20 轮、工作记忆（焦点/10 话题/在办事项/待审批/最近投递）与 Mory 显式确认长期偏好；权限过滤与撤权即时隐藏先于计数与分页。
- **桌面与渠道接线**：新增独立主对话工作区（历史分页、状态/来源/停止/审批/澄清、仅自动路由的共享输入区与新开会话选项、纠正/重试/打开原会话、检索、记忆、项目画像与数据备份/恢复），输入区复用 Agent / Project 共享 composer，全部经 `apps/desktop/src/lib/api.ts` 且 Tauri HTTP scope 覆盖 `/api/super-momo*`；工作区界面重做为发丝分隔的请求流（状态点、类型/目标/时间、内联澄清与审批区）、焦点与活跃会话侧栏，以及统一留白的检索/记忆/数据面板；Telegram / 飞书 / 微信在鉴权、去重与事件构建后、普通会话/队列写入前独占分流，失败只记录不回投普通聊天；飞书、微信、Telegram 群聊仍走原路径。

验证：根 `tsc --noEmit` 0 错误；桌面 `svelte-check` 0 错误 0 警告；定向服务端（superMomo 存储/配置/路由/服务/检索/记忆/渠道适配 + 设置 round-trip + 桌面渠道 + 三渠道 runtime）53 项、桌面源码守卫与 composer 守卫 378 项通过；MOMO 工作区在 Brutalism Night 下完成 1280 与 760 宽度的隔离渲染走查。未验证：真实 Provider / 真实渠道账号与卡片按钮回调、隔离实例冷启动与真实窗口走查、完整 Playwright / `pnpm verify:feature` / 原生套件（桌面测试的 cargo 阶段因本机 `~/.cargo/targets` 权限未执行）；未重启运行中的服务。

## 2026-12-29 — 测试门禁归零与「有更新待重启」构建身份检测

- **测试门禁**：新增 `pnpm gate` 与 `.github/workflows/verify.yml`，零失败容忍地串联根类型检查、桌面 `svelte-check`、smoke、构建身份、service bootstrap 与桌面 JS/TS 单元/守卫；清理本次发现的基线失败（根 `tsconfig` 三方类型、`A2uiAudioCard` 直接 `fetch`、`EmptyState` 旧响应式图标、过期的桌面测试断言），恢复「红=有问题」的信号。
- **构建身份与重启提示**：服务 `/health`（及桌面健康检查）新增 `buildId` / `gitSha` / `builtAt` / `startedAt` / `version` / `sourceStale`，构建时写入 `build/build-info.json`；桌面端比对自身构建与运行服务，不一致或旧服务未上报时顶部提示「有更新待重启」并可一键重启托管服务（外部服务仅提示），诊断复制包含两端构建信息。
- **对账脚本**：新增 `pnpm check:build`，自动读取本地服务地址并比对运行构建与当前工作区，返回 0（一致）/ 1（过期）/ 2（不可达）。

验证：`pnpm gate` 六步全绿；根/桌面类型检查与隔离构建通过；临时隔离实例验证 `/health` 新字段与 `check:build` 新鲜/过期判定。未验证：`cargo test`（宿主沙箱限制）、真实 Tauri 窗口冷启动走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启当前运行中的服务。

## 2026-12-27 — 桌面思考态迁移 affectUI Thinking Loader 并补全 Tool Call Card

- **Thinking Loader 全量落地**：新增 `ThinkingLoader` 组件（移植自 affectUI，MIT）：八线旋转、阶段文案上滚切换、仅 `transform` 的遮罩文字扫光、完成态绿色对勾与 `doneLabel`；`RunStatusBar` 非回答阶段改用小胶囊，`TurnProcess` 摘要接入完成态并在思考→回答时同一实例转为对勾 + 「查看过程」，历史完成回合与失败回合分别呈现完成态 / 普通入口。
- **Tool Call Card 迁移**：工具调用改为卡片（移植自 affectUI，MIT）：图标块、等宽工具名、人类摘要与状态簇（运行中旋转环 + 实时十分秒计时，成功对勾 + 最终耗时，失败标记 + 「运行失败」）；展开后 Result 区提供统计（行数 / exit code / tokens）、复制结果按钮与既有 diff / 代码 / 终端 / 截图渲染器，保留预览折叠、打开文件与重试胶囊；`ProcessActivityItem` 转为 runes 组件，移除旧波浪节点与旧工具行样式，接入 reduced-motion 与低性能降级。
- **工具卡性能与视觉统一**：折叠历史卡不再预先挂载卡片体（展开才构建 diff / 代码 / 终端 / 截图内容），入场动画只在挂载后的状态或展开变化时触发，打开长会话不再重放历史动画；新增共享 100ms `liveActivityClock` 单定时器供所有运行中 Tool Call Card 与重试卡共用；重试行与分组活动统一改用 Tool Call Card 外壳（分组子卡扁平化并以发丝线分隔，分组头显示动作名与摘要），移除旧重试 / 分组样式和悬空动画。

验证：桌面 `svelte-check` 4225 文件 0 错误 0 警告；`chat-ui.test.mjs` 353 项、`motion-system.test.mjs` / `numeric-typography.test.mjs` / `runes-store-reactivity-guard.test.mjs` 共 10 项、定向 `toolCallCard.test.ts` / `activityView.test.ts` / `thinkingLoader.test.ts` / `runStatus.test.ts` / `processPresentation.test.ts` 37 项通过；隔离 Vite 页在 WebKit 实测浅色 / 暗色 / 减少动效 / 低性能，校验卡片体惰性挂载、历史无动画重放、共享时钟单一 interval 与结束释放、重试 / 分组卡统一布局与展开并截图。未验证：真实桌面窗口与 Tauri 观感走查、隔离实例冷启动走查、完整 Playwright UI（已同步更新 `app-retry.spec.ts` 等选择器，未运行）、`pnpm verify:feature` 与原生套件；未重启运行中的服务。既有 `reactive-statement-guard.test.mjs` 的 `EmptyState.svelte` 失败位于本次未改动文件。

## 2026-12-26 — 项目会话草稿隔离、对话链接可点击与输入法兼容加固

- **项目会话输入草稿按会话隔离**：ProjectChat 接入 `SessionDraftStore`（`sessionDraftKey("personal", selectedSessionId)`），切换项目会话时分别保存/恢复输入文本与待发附件，空会话不再共用上一会话的输入；发送与编辑重发失败回写都锁定提交时的会话，避免切换期间写入新会话。
- **AI 回复链接可点击**：裸 URL 在中文标点/全角字符处截断，不再把后续标点与整句中文吞进 href；普通点击与 Command/Ctrl+点击都走系统浏览器打开；右键链接提供「打开链接 / 复制链接」菜单。
- **输入法 / 语音输入兼容**：输入框组合输入期间不触发滚动位移动画，全局快捷键在 IME 组合态下不再 `preventDefault` 按键，减少第三方语音输入法收尾时被应用按键处理或布局变化打断的机会。
- **说明**：微信输入法语音输入停留在「识别中」主要受输入法自身版本与 Tauri WebView 第三方 IME 限制影响，本次只做应用侧防护，真实语音链路仍待实机验证。

验证：桌面定向 `markdown.test.ts`、`markdownLinks.test.ts`、`sessionDraftStore.test.ts`、`composerInput.test.ts` 共 40 项通过；`chat-ui.test.mjs` 348 项通过；桌面 `svelte-check` 4218 文件 0 错误 0 警告。未验证：真实桌面窗口中的链接点击 / 右键菜单交互、微信输入法语音输入实机走查、隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务。

## 2026-12-26 — 文件树展示忽略文件，新增复制绝对路径与右键菜单操作

- **文件树展示被忽略文件**：不再隐藏 `.env` 等被 `.gitignore` 忽略的普通文件，仍跳过 `.git`、`node_modules` 与构建缓存目录。
- **复制绝对路径与右键菜单**：预览菜单新增「复制绝对路径」，并将原「复制路径」明确为「复制相对路径」；文件树与改动列表右键菜单提供复制相对路径、复制绝对路径、在访达中显示、用默认应用打开。菜单经 Portal 挂到 `body`，修复面板入场动画的 `translate` 残值把 fixed 菜单偏移出视口导致右键看不到的问题。
- **隐藏目录可配置**：项目设置新增「隐藏的目录」。默认隐藏依赖/构建缓存目录及 `.gitignore` 命中的目录；开启「自定义隐藏目录」后可按行覆盖（清空则不隐藏任何目录），取消自定义即恢复默认。

验证：项目检查 / 存储 / 搜索 / 监听 36 项、桌面 `chat-ui.test.mjs` 349 项通过；桌面 `svelte-check` 4218 文件 0 错误 0 警告；隔离预览在 WebKit 实际右键文件树与改动列表，菜单坐标与点击位置一致且完整可见。未验证：Tauri 真实窗口右键交互、隐藏目录设置交互与视觉走查、隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务。

## 2026-12-25 — 文件面板支持未知扩展文本预览，复制代码不再带行号

- **未知扩展文本文件可正常打开**：文件面板信任服务端按字节判定的文本结果，`.env.example`、`go.mod`、`go.sum`、`Makefile` 等不再被当作二进制落到系统打开卡片，也不会误显示「文件超过预览上限」；空文本文件同样进入源码查看器。
- **复制代码只复制正文**：源码查看器的行号改为 CSS 生成内容且不可选中，跨行复制不再夹带行号；点击行号复制 `路径:行号` 仍可用。

验证：桌面 `svelte-check` 4217 文件 0 错误 0 警告；`viewerRegistry.test.ts` 21 项、`chat-ui.test.mjs` 344 项、`filePreview.test.ts` 与 `inspection.test.ts` 22 项通过。未验证：真实桌面窗口视觉与选择复制走查、隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件。

## 2026-12-25 — 技能、工具与 MCP 统一搜索路由，支持按项开启决策模型

- **统一搜索路由**：`searchWithRouting` 统一技能（`skillSearch`）、延迟加载工具（`toolSearch`）与已加载 MCP 工具（`mcpInvoke action=search`）的本地与决策模型搜索；三项共享同一个决策模型选择、超时与最低置信度，并各自拥有「本地搜索」「决策模型搜索」开关（默认本地开、决策模型关）。只有打开对应项的决策模型开关，且本地关闭、无结果或没有明确胜出项时才调用决策模型；失败、超时或模型不可用回退本地结果并保留诊断。
- **MCP 搜索动作**：`mcpInvoke` 新增 `action=search`（`query`、`maxResults`），按名称、描述与关键词在已加载 MCP 工具中查找，返回匹配工具的完整参数 schema、来源与诊断；`loadMcp` 与 `mcpInvoke` 的模型提示同步更新。
- **设置页与迁移**：设置「模型」分组新增「搜索」标签页（`/api/desktop/search-routing`），按技能 / 延迟加载工具 / MCP 工具分别配置本地与决策模型搜索；旧 `skillSearch` 持久化（含更早的 `api` 端点配置）自动迁移到 `searchRouting` 并丢弃旧端点与密钥；技能工作区内重复的搜索设置弹窗移除。

验证：服务端定向 91 项通过（`searchRouting.test.ts`、`store.test.ts`、`skillSearch.test.ts`、`decisionSearch.test.ts`、`toolSearch.test.ts`、`mcpInvoke.test.ts`、`prompt.test.ts`、`frontmatterView.test.ts`）；桌面 `svelte-check` 4217 文件 0 错误 0 警告；`chat-ui.test.mjs` 与 `settings-navigation.test.mjs` 346 项通过；根 `tsc --noEmit` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：隔离实例冷启动走查、真实桌面窗口视觉走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务。

## 2026-12-25 — 桌面端动效系统升级：滑动分段指示、利落退场与流式跟随调校

- **分段控件滑动胶囊指示器**：共享分段控件与设置页标签新增由 `slidingIndicator` 驱动的 GPU 合成胶囊（`clip-path: inset()` 过渡），通过 action 与 MutationObserver 跟随选中项，首次布局与尺寸变化即时对齐，拖动或点击中途换项不跳动。
- **利落退场与浮层过渡**：新增 `--duration-exit` / `--ease-exit` 退场 token 并统一用于面板、记忆追踪与会话历史抽屉/遮罩关闭；「跳到最新/需要注意力」浮层、Mini App 操作 toast 与运行状态条接入 `surfaceMotion` 入场/退场过渡，复制成功动作着色、运行阶段标签切换与上下文占用环改为平滑过渡。
- **流式回复底部跟随重调**：底部跟随改为解析解的临界阻尼跟随（约 200ms 响应），流式增长过程中连续重定向且不重置速度、无回弹，后台标签页长帧间隔被钳制；拖动中的滑块与输入框档位条禁用过渡以保持直接操控响应；reduced-motion 与低性能模式覆盖全部新增动效。

验证：`apps/desktop/src/motion-system.test.mjs` 与 `chat-ui.test.mjs` 共 350 项通过；桌面定向 `stickToBottom.test.ts`、`mcp.test.ts` 13 项通过。未验证：真实桌面窗口动效走查、隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件。

## 2026-12-25 — MCP 设置页可展开查看已加载工具名称

- **已加载工具列表**：已连接的 MCP 服务在设置页把「已加载工具: N」变为可展开摘要，展开后列出该服务向模型暴露的工具名；服务状态新增 `toolNames`，仅连接成功时附带，断开、失败或禁用时清空，设置页以等宽标签流式展示并提供 reduced-motion / 低性能降级。

验证：服务端定向 `mcp.test.ts`、`desktopMcp.test.ts`、`mdPreview.test.ts` 共 42 项通过（含新增 `toolNames` 断言）；桌面 `chat-ui.test.mjs` 与定向 `mcp.test.ts` 通过。未验证：真实 MCP 服务在设置页的展开交互视觉走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件。

## 2026-12-25 — MD Preview 新增公众号与大胆风格主题（11 套）

- **新增 6 套排版主题**：适合公众号的「微信原生绿」「红刊社论」「深蓝简报」，以及更大胆的「粗野黄黑」「霓虹墨夜」「孔版波普」；与原有 5 套合计 11 套，全部保持公众号可直接粘贴的全内联样式。
- **主题菜单按用途分组**：分为「公众号常用」与「大胆风格」，菜单支持内部滚动；标题色条、章节描边与带圆点/标签的代码窗口由主题字段驱动。

验证：`mdPreview.test.ts`、`uiDesignBaseline.test.ts`、`bootstrap.test.ts`、`chat-ui.test.mjs` 定向用例通过；独立 WebKit 源码渲染逐主题截图核对。未验证：真实桌面应用内加载（运行中服务仍为旧构建，需重新构建并重启服务）。

## 2026-12-25 — 修复小程序面板下方留黑

- **MD Preview 等 Mini App 在小程序面板中铺满整栏**：修复文件表面隐藏规则被后置同专用度的 `.artifact-panel .artifact-file-surface` 基础规则覆盖的问题。此前隐藏的文件表面仍参与纵向 flex 分配，与小应用视图各占一部分高度，小应用下方约三成面板显示为空白黑块。

验证：隔离 WebKit 实例复现面板测量（修复前 iframe 585/804 高、文件表面占 219px；修复后 iframe 804/804、文件表面 `display:none`），新增 `tests/ui/miniapp-panel-fill.spec.ts` 通过，`chat-ui.test.mjs` 样式守卫新增断言通过。未验证：真实桌面窗口走查；桌面应用需重新构建或热更新以加载新样式。

## 2026-12-25 — 文件面板宽屏分栏与预览翻页优化

- **文件面板预览交互优化**：普通面板宽度足够（≥ 480px）时自动左右分栏保留文件列表，窄侧栏单流预览头部显示相对路径；所有文件来源共享预览工具栏内联上一个/下一个（含序号，支持 ←/→），不再需要先退出预览；返回列表恢复滚动位置与焦点，并移除预览容器/工具栏的意外焦点描边。
- **修复小程序打开时文件按钮不切换**：右侧工具栏的文件按钮在面板处于小程序模式时会切回文件视图，不再只是改变高亮而内容仍停留在小程序。

验证：`chat-ui.test.mjs` 343 项通过、桌面 `svelte-check` 0 错误 0 警告、新增 WebKit 隔离实例 `artifact-preview-navigation.spec.ts` 3 项通过。既有 `project-file-search.spec.ts` 2 项失败位于本次未改动逻辑/样式（与本次无关）。未验证：完整 Playwright UI、`pnpm verify:feature`、原生重建与真实 Tauri 窗口走查。

## 2026-12-24 — CopilotKit 暗色主题导航与内容分区对比增强

- **CopilotKit 暗色主题分区更清晰**：把侧栏与导航底色压深至 `#0c0c0f`、内容画布抬升至 `#1c1c23`（卡片 `#24242c`、输入区 `#26262f`、弹层 `#282831`），同步调整 Secondary/Tertiary 文字、代码块、分组表面与主题预览色块，并加强内容卡片边缘；导航栏与内容区在暗色下可由色调直接区分，不再依赖几乎不可见的阴影。

验证：`apps/desktop/src/chat-ui.test.mjs` 342 项通过（含新增导航/内容 L* 对比守卫）；桌面 `svelte-check` 4216 文件 0 错误 0 警告；`tests/ui/copilotkit-theme-local-check.spec.ts` 期望已同步。未验证：真实桌面窗口视觉走查、Playwright UI 用例、完整 `pnpm verify:feature`。

## 2026-12-23 — 文档皮肤扩展、文件面板单流预览与渠道原生交互优化

- **新增三套 Markdown 文档皮肤**：在飞书 / Notion 之外增加刊物社论（editorial）、技术蓝图（blueprint）与杂志手账（zine）；五套皮肤共用同一份渲染输出与 `--md-*` 排版轴，外观设置的分段控件扩展为五项（Web 维持飞书 / Notion 两套）。
- **文件面板改为单流预览与可筛选列表**：窄侧栏打开文件即进入整面板预览并可返回文件列表；最大化宽屏保留列表 + 预览分栏且可折叠列表；会话附件按类型动态筛选并支持文件名过滤，Git 变更区分本会话与其他改动，预览补齐上一个/下一个、源码/预览切换、复制内容与自动预览开关；文件列表支持缩略图并在加载失败时回退图标。
- **右侧工具栏文件徽标与顺序**：文件入口移到最前，按最近一轮产出显示数量并在未查看时高亮、打开后转为静默；历史入口移至最后，计划入口改用 Tasks 图标，外部渠道只读会话同步读取镜像消息。
- **Telegram 原生交互补齐**：接入流式草稿、消息表情回应、富文本与可展开引用，分块保留代码块围栏边界；提取回复引用、转发来源与表情贴纸上下文，并对媒体组更新合并处理；补齐群组命令菜单、按钮行布局、回调 toast 与 ForceReply 输入提示。
- **飞书交互卡片生命周期收敛**：旧菜单卡与排队提示在任务开始、完成或空闲后自动删除或降级为结果卡；操作菜单带按会话与操作者限时的关闭按钮，卡片回调增加去重、toast 反馈与过期卡片处理，避免多张交互卡片堆积。

验证：渠道定向测试 60 项、技能搜索与会话设置 74 项、桌面新增文件助手单测 10 项与 `chat-ui.test.mjs` 341 项通过；桌面 `svelte-check` 0 错误 0 警告；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：真实 Telegram / 飞书账号交互、桌面原生窗口视觉走查与隔离实例冷启动走查，完整 `pnpm verify:feature` / Playwright UI / 原生套件未执行。

## 2026-12-23 — 技能搜索改用决策模型、技能设置与主题顶栏修正、Raft 主题重做

- **技能搜索改为决策模型路由**：不再单独配置外部 API 端点与密钥，直接使用「决策模型」设置中已配置的模型（可指定或跟随 Auto）。旧配置只迁移开关与超时/置信度，失效凭据不再保留；技能搜索返回可解释的诊断（无匹配、低置信度、超时、模型未配置）。
- **技能设置体验修复**：删除无用的「技能草稿」面板；弹窗在矮屏下内容区正常滚动，保存栏保持可达。
- **主题顶栏与 Raft 视觉重做**：全部主题的正文顶栏不再是全透明，按主题分别使用半透明毛玻璃或不透明顶栏；Raft 主题按 Raft Workshop 的奶油纸面、亮黄顶栏、粗黑边、硬阴影和粉色主按钮语言重做，补齐按钮、卡片、表单、对话框与消息样式。

验证：后端定向 74 项通过；桌面 `svelte-check` 0 错误 0 警告；`chat-ui.test.mjs` 339 项通过；Raft 与技能设置弹窗经静态页面截图核对；未执行完整 `pnpm verify:feature`、桌面原生视觉走查、Playwright UI 与原生套件。

## 2026-12-23 — 跨渠道通知直达会话、右侧工具栏与桌面界面细节修订

- **跨渠道通知直达具体会话**：首页与通知中心的跨渠道聚合通知按会话分组，携带各外部渠道会话的标题或摘要；单会话直接「查看对话」，多会话逐条列出并可直接打开对应会话（超出上限提供全部历史），不再只能跳转到历史页。服务端 handover 解析外部会话为桌面不透明会话 id 与标题，通知 payload 同步保存会话列表并保留旧聚合回退。
- **右侧常驻工具栏**：桌面端新增右侧工具栏，统一收纳对话历史、任务计划、执行摘要（子智能体/后台任务）、文件与小应用面板；侧栏不再保留计划看板与小应用入口，Mini Apps 快捷菜单改为右侧小应用面板（搜索、收藏、最近、全部与启动台），对话历史以侧栏检查器打开，窄屏打开面板时自动折叠侧栏。
- **看板、任务计划与设置界面升级**：任务计划检查器展示进行中/待办/已完成看板条目，支持刷新与打开完整计划板；看板与自动化任务页补齐阶段指示、进度条、等待原因、分组计数、下次运行提示与统一紧凑按钮；技能列表启用开关上移、筛选控件并排、安装/维护/草稿对话框操作与样式统一。

验证：服务端 handover 定向 35 项、桌面通知与首页适配 13 项、桌面 UI/设置守卫与 `chat-ui.test.mjs` 共 344 项通过（2 项既有基线失败：`A2uiAudioCard.svelte` 直接 fetch、`EmptyState.svelte` 动态组件）；桌面 `svelte-check` 4211 文件 0 错误 0 警告；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：桌面原生窗口视觉/交互走查、隔离实例冷启动走查、完整 `pnpm verify:feature` / Playwright UI / 原生套件。

## 2026-12-22 — 会议纪要：实时字幕浮窗、系统音频、双语翻译、导入与 DOCX/M4A 导出

- **会议纪要小程序补齐对外可用能力**：新增实时字幕（桌面置顶浮窗 + 页内增量字幕）、系统音频回环输入、静音分块跳过、STT 说话人分段多句转写、双语字幕目标与失败重试、本地音频导入（16 kHz 单声道分块上传），以及 DOCX 与 macOS M4A 导出；数据库 schema 升至 v3 并在升级前自动备份，旧会议、逐字稿与音频保留。
- **模型配置扩展**：Provider 新增独立 `sttPath` 语音转写路径与 ModelScope（魔搭）预设，修复 baseUrl 与路径同时含 `/v1` 时的重复拼接；其余纪要可用性（语言、手改纪要、打印）已在 2026-12-21 交付。

验证：会议纪要与内置小程序相关 47 项、定向服务端 88 项、桌面定向 119 项通过；`svelte-check` 0 错误 0 警告；Rust 字幕/音频/协议定向 15 项与 `cargo check --bins` 通过；隔离构建上的 WebKit Playwright 会议纪要 2 项通过（实时字幕、导入、说话人、翻译、DOCX/M4A 下载）。未验证：真实 ModelScope/第三方 Provider、真实系统回环硬件、桌面原生字幕浮窗与保存对话框实际视觉走查、Word/M4A 实际播放、桌面原生重建，以及完整 `pnpm verify:feature` / 完整 Playwright UI / 完整原生套件。

## 2026-12-21 — 会议纪要小程序：会议语言、手动编辑纪要与打印导出

- **会议纪要更接近可直接使用的产品**：开始录音前可选择会议语言（中文 / 英文 / 自动识别）并传入语音转写；历史会议纪要支持内联编辑保存（处理中的会议会被拒绝修改）；详情页新增「打印 / 导出打印版」，生成带打印按钮与 A4 打印样式的自包含 HTML，桌面端通过原生保存对话框落盘（manifest 升至 2.5.0 并新增 `fileSave` 能力，普通浏览器退回文件下载）；同时修复持续录音时实时阶段纪要被转写队列长期阻塞的问题。

验证：`meetingNotes.test.ts` 16 项与 `uiDesignBaseline.test.ts` / `manifest.test.ts` / `bootstrap.test.ts` 共 50 项通过。未验证：扩展后的 Playwright UI 用例、桌面原生保存对话框与打印视觉走查、隔离实例冷启动走查、`pnpm check` 及完整 `pnpm verify:feature` / UI / 原生套件。

## 2026-12-21 — Codemode 嵌套工具结构化结果修正

- **脚本取回真实工具返回值**：按 pi-durable 当前工具结果契约，在 `codemode.ts` 为携带结构化结果的嵌套调用补充 `structured: true` 标记，Codemode 脚本现在会拿到工具的结构化返回值而不是空文本；修复 `models.classify()` / `models.generateImages()` 返回值缺少 `output` 导致生图展示失败，以及普通嵌套工具调用结果丢失的问题。

验证：`codemode.integration.test.ts` 15 项全部通过（含模型分类与生图展示、超大图片持久化引用、只读工具重放安全标记）；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：真实模型 Provider 的生图调用、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-20 — 工具发现、记忆工具与会话上下文重放优化

- **延迟工具无桩加载与缓存稳定排序**：移除延迟工具的宽松占位桩，未加载工具不出现在本轮工具表中，模型需先经 `toolSearch` 加载后再调用；已加载的延迟工具始终追加在内置、功能与扩展工具之后，工具加载不再重排已有前缀，有利于 Provider Prompt Cache 命中。`<available-deferred-tools>` 与注册表共用 `getBuiltInDeferredToolNames` 单一来源：`conversation_search` 改为延迟工具，`followUp` 仅在项目会话或看板回执场景声明，Web 端 `render_ui` 改为延迟工具并在渠道提示词中要求先 `toolSearch({ query: "select:render_ui" })`，Mini App 工具不再暴露占位桩；移除独立 `docExtract` 工具，`read` 直接读取 PDF / DOCX / XLSX（新增 `ocr: auto | force | never`）。
- **文件搜索与工具 schema 收敛**：`createFileSearchTools` 只保留 `grep` / `find`（移除 `ls`），且仅在非宿主执行目标、只读或 Plan 模式下暴露；宿主完整访问时搜索交由 `bash`。`bash` 描述与参数说明压缩，并仅在可能触发宿主审批的模式下把 `hostApproval` 放入 schema；`subagent` 任务字段移除冗长逐项说明。
- **记忆工具合并为读写两个**：`save_memory` / `recall_memory` / `read_memory` / `list_memory_index` / `forget_memory` 合并为 `memory_read`（`action: recall | read | list_index`）与 `memory_write`（`action: save | forget`）；旧 Agent 禁用工具名自动映射到新工具，写回执、引用命中、风险与只读分类、串行执行与提醒拦截同步适配，`memory_read` 标记为可重放安全读取。
- **用户消息模型上下文原样重放**：会话消息条目在展示文本旁保存 `modelContent`（含时间/环境信封的模型可见文本）；Runner 重建模型上下文时使用 `modelContent`，展示与导出仍读取纯用户文本，避免时间等易变信封内容改写历史消息导致每轮缓存前缀失效；旧消息无该字段时回退原内容。
- **技能草稿元数据本地生成**：技能草稿的 frontmatter 元数据改由既有的本地 `buildSkillDraftMetadata` 确定性生成，不再为命名草稿启动完整子智能体会话，删除 `skillDraftSubagent.ts`。

验证：服务端定向 303 项（302 通过、1 跳过、0 失败）：`deferredToolsStability` / `index` / `memory` / `read` / `bash-output` / `fileSearch` / `codemode.integration` / `mcp` / `prompt` / `storeModelContent` / `session` / `dreaming.eval` / `settings` / `sessions` / `channels` / `app` / 会话路由测试；桌面定向 188 项与 `project-sidebar.test.mjs` / `chat-ui.test.mjs` 337 项通过；桌面 `svelte-check` 0 错误 0 警告；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：真实 Provider 的 Prompt Cache 命中率差异、隔离实例端到端走查、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-20 — 项目会话排序失真与空闲自动压缩边界修正

- **会话解析只读化**：`SessionStore.getOrCreateConversation` 复用既有会话（含项目会话与 Web/渠道会话）时不再改写 `updatedAt`；会话排序时间只由真实消息写入等显式活动推进，空闲压缩扫描、目标解析等查询不会再让没有新内容的项目会话跳到列表首位。
- **项目会话不参与空闲自动压缩**：渠道空闲压缩扫描在解析目标前跳过所有绑定项目的会话（并额外防御性跳过解析到项目的目标）；飞书、微信等渠道新实例仍默认开启的自动压缩只作用于普通 Agent/渠道会话，设置页文案同步说明。
- **压缩前提与冷却下限**：仅当上次压缩后产生了新消息且上下文达到阈值才会再次压缩；空闲冷却统一强制至少 5 分钟（新增 `MIN_CHANNEL_IDLE_COMPACTION_MINUTES` 常量，设置解析、清洗与运行时扫描共用），避免过短时间触发。

验证：服务端 `idleCompaction.test.ts` / `projectRunnerRouter.test.ts` / `sessionInbound.test.ts` 14 项、`settings/store.test.ts` / `sanitize.test.ts` 49 项通过（含项目会话跳过、无新内容不重复压缩、5 分钟下限、解析目标不改写 `updatedAt` 回归）；桌面 `svelte-check` 0 错误 0 警告；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：隔离实例中设置页文案与实际空闲扫描的界面走查、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-20 — 项目会话列表定时兜底刷新与 MCP 断线自动重连

- **项目会话列表定时刷新**：左侧「项目」下的会话列表在应用可见时每 5～30 秒自动刷新已展开项目，窗口重新可见或切回应用时立即刷新一次；项目标题栏新增「刷新项目会话」按钮可手动刷新全部项目。列表内容不变时不触发布局重排。
- **MCP 断开后自动重连**：已启用的 MCP 服务在连接断开或连接失败后由服务端按 2 秒 → 4 秒 → … → 60 秒上限的指数退避持续重试，直到连上；禁用或删除服务会停止重试，修改配置后按新配置重试，手动「重新连接」仍即时反馈结果。MCP 设置页在可见期间自动轮询连接状态，后台重连成功后直接更新为「已连接」，无需手动刷新或重新打开页面。

验证：服务端 `mcp.test.ts` 25 项通过（含 3 项新增自动重连用例）；桌面 `mcp.test.ts` / `projectsStore.test.ts` 11 项、`project-sidebar.test.mjs` / `chat-ui.test.mjs` 337 项通过；桌面 `svelte-check` 0 错误 0 警告；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 的基线错误。未验证：桌面原生窗口内项目侧栏与 MCP 设置页的实际视觉/交互走查、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-19 — 左侧 Agent 列表按运行中 / 未读 / 最近会话智能直达

- **Agent 条目点击直达有效会话**：左侧 Agent 分组点击不再一律回首页；若当前已在该 Agent 的会话中则回到其首页，否则依次优先打开最新运行中的会话、Momo 有首页卡片时的首页、最新完成的未读会话、最近 60 分钟内有过 AI 回复的会话，最后才进入 Agent 首页。多个运行中或未读会话按最新执行/完成时间选择，最近会话以 AI 最新回复时间为准，不受用户消息或改名等元数据修改影响；仅影响左侧 Agent 分组条目，总览、Agent Team 与项目入口不变。
- **导航依据持久化与索引补齐**：会话记录新增 `lastAssistantAt`（随 AI 回复更新，截断与 fork 时重算，旧记录从消息行回填）；外部会话元数据同步记录最新 assistant 时间；桌面会话项补充原始运行时会话 id（`agentSessionId`）与最新 AI 回复时间，Agent 活动运行项补充 `sessionId`，使外部渠道会话也能匹配运行中状态与未读完成通知。Momo 首页卡片判断提取为共享投影 `deriveHomeDeskCards`，与首页渲染同源。

验证：桌面新增 `agentSidebarClick.test.ts` / `homeDeskCards.test.ts` 15 项、`chat-ui.test.mjs` 334 项通过；服务端 `desktopTrace.test.ts` / `desktopConversations.test.ts` / `externalSessionMetadata.test.ts` / `sessions/store.test.ts` 共 77 项通过；桌面 `svelte-check` 0 错误 0 警告。未验证：隔离实例中左侧 Agent 点击与断连恢复的真实界面走查、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-19 — 会话累计用量在回合中实时刷新

- **输入框底部用量实时更新**：回合运行期间，共享会话运行时每秒轻量轮询会话用量汇总（会话详情接口新增 `usageOnly=1`，只读账本汇总不返回消息），主 Chat 与 Project Chat 的「N 轮对话 · token / 缓存命中」统计行随模型调用实时更新；回合结束后仍由 transcript reload 写入最终值，后台会话按自身条目独立刷新且不会串会话。
- **统计页与底部统计行共用一份用量**：`ContextWindowReport` 不再自行轮询并覆盖 sessionUsage，直接读取运行时条目更新的累计用量，避免两处口径与刷新时机不一致。

验证：服务端 `sessions/server.test.ts` 与项目会话路由 `server.test.ts` 共 4 项通过；桌面 `api.test.ts` 116 项、`conversationController.test.ts` / `chatSessionStore.test.ts` / `contextWindowView.test.ts` 共 32 项、`chat-ui.test.mjs` 334 项通过；桌面 `svelte-check` 0 错误 0 警告；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：桌面原生窗口内运行中回合的实际视觉走查、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-19 — 插件分类、本地导入与通用轮询触发器（内置 Twitter Likes 插件）

- **插件契约扩展**：manifest 新增受控 `category`（`trigger` / `agent` / `publishing` / `observability` / `integration` / `general`，缺省归为 `general`）与 `trigger` 轮询声明（`mode: poll`、`action`、`intervalConfigKey`、`defaultIntervalMinutes`、`minIntervalMinutes` / `maxIntervalMinutes`、`timeoutMs` / `timeoutConfigKey`）；新增 `catalog:read`、`mcp:invoke`、`kanban:submit` 能力声明。
- **宿主桥接**：插件 worker 通过 `context.host` 获取按能力校验的宿主调用：项目与 Agent 列表、MCP server/tool 列表与工具调用、看板任务按 `externalId` 查重与提交（`externalId` 自动加 `<pluginId>:` 前缀）；每次调用带超时与中止信号，未声明的能力会被拒绝。
- **通用轮询调度与执行记录**：启用、保存设置、导入插件或卸载时同步 owner 的 `plugin-trigger-<pluginId>.json` 托管事件（周期读配置并限制在 manifest 范围内）；定时触发执行插件 `trigger.action`，与手动同步/测试一样记录到 `trigger-runs.json`（保留最近 50 条），详情页展示最近 20 条执行历史与当前调度状态。
- **本地目录导入插件**：设置 → 扩展 → 插件支持「从本地目录导入」（Tauri 目录选择器，非 Tauri 环境可手输路径），服务端校验 manifest、阻止安装根目录及父目录、限制 64 MB、跳过 `.git` / `node_modules` / 符号链接，替换旧版本前先备份，禁止覆盖内置插件；插件列表按分类分组展示。
- **内置 Twitter Likes Trigger 插件**：新增内置插件 `twitter-likes` 0.2.0，通过 MCP 工具（如 Grabby）轮询 Twitter/X 点赞，默认只筛选 X Article（可选 `auto` / `url_only` / `all`），识别链接堆与截断推文，将一次新增文章合并为一张计划看板任务，以 `seen-ids` 去重并按 `externalId` 幂等提交；自带配置页面。其余内置插件（`cloudflare-html` 0.1.1、`external-subagent` 0.4.2、`github-issues` 0.2.2、`trace-viewer` 0.1.1）补充分类声明并更新版本；Dockerfile 与发布脚本纳入 `twitter-likes`。

## 2026-12-19 — 看板排队任务留在 Todo、会话按需创建与实时上下文用量

- **排队任务投影**：排队中的任务（`queued`）显示在 Todo 列并带「排队中」标签，不能拖入 Doing；任务实际领取执行位开始运行后才进入 Doing；看板计数与 `boardPage` 查询同步调整。
- **会话按需创建**：创建看板任务不再立即在侧栏分配可见会话；任务开始执行时才幂等创建可见会话与 Team 成员只读子会话，并补写任务说明与排队期间的待处理输入，未开始的计划任务不会占满会话列表。
- **实时上下文用量**：Runner 在每轮模型调用结束时上报 `assistant_usage`，运行时在轮次结算前把 usage/model 写入进行中的响应消息；上下文面板在运行中实时更新（有运行中的回复时按 1 秒轮询），无当前窗口快照时展示会话累计用量，未产生用量时显示空态提示。

验证：服务端 `install.test.ts`、`triggerProtocol.test.ts`、`builtinBootstrap.test.ts`、`kanbanRuntime.test.ts`、`plans/server.test.ts` 共 57 项通过；`release-bundle.test.mjs` 5 项通过；桌面 `svelte-check` 0 错误 0 警告，`contextWindowView.test.ts` 8 项通过；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：桌面原生窗口内插件导入、触发执行历史与上下文面板的视觉/交互走查，真实 MCP Grabby 与 Twitter 账号拉取，完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-17 — 执行摘要检查器：子智能体任务与作用域后台任务统一视图

- **执行摘要入口**：会话身份栏右上角的入口升级为「执行摘要」（`ListCheck3`），当前作用域存在子智能体调用或后台任务、或检查器已打开时显示，存在运行中项时带活动点与数量。点击弹出摘要气泡，分「子智能体」与「后台任务」展示运行中/完成/失败数量及最多 3 个子智能体名称徽标，点击可打开右侧执行摘要检查器。
- **执行摘要检查器**：右侧新增「子智能体」「后台任务」双标签页检查器，按当前会话、项目、房间或 Agent 作用域加载数据；支持刷新、展开子智能体查看状态、耗时、模型、任务提示、输出摘要与错误、跳转到所属会话，以及进入全部后台任务工作区。移除输入框上方的会话内后台任务停靠面板（`SessionBackgroundJobsPanel`）。
- **子智能体任务接口**：新增 `GET /api/desktop/subagent-tasks`，基于 `subagent_task` trace 记录去重并投影任务/结果/错误/模型预览，按会话、项目、房间、Agent 过滤并排除回收站会话；Subagent 工具写入对应 trace 字段。
- **后台任务作用域与清理**：`GET /api/desktop/background-jobs` 新增 `agentId` / `projectId` / `roomId` 过滤并默认排除回收站会话；会话进入回收站时立即移除其关联后台任务（含外部渠道会话原始 id），清理房间时同步清理房间内会话与房间关联后台任务。
- **Computer Use 活动上报**：主 Runner 与 Subagent 的工具进度文案转发到 Computer Use 活动跟踪器，Subagent 运行过程补齐 Computer Use 生命周期上报。

验证：服务端 `desktopSubagentTasks.test.ts`、`desktopBackgroundJobs.test.ts`、`computerUse.test.ts`、`sessionLifecycle.test.ts` 共 18 项，`backgroundJobs.test.ts`、`backgroundJobsAdmin.test.ts`、`backgroundConversation.test.ts` 共 18 项通过；桌面 `svelte-check` 0 错误 0 警告，`chat-ui.test.mjs` 334 项、`hudCorner.test.ts` 4 项通过；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 的 node_modules 基线错误。未验证：桌面原生窗口内的实际视觉与交互走查、真实子智能体与后台任务数据手测、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-17 — Computer Use HUD 改为应用内悬浮卡并支持四角吸附

- **应用内悬浮与四角吸附**：移除 `computer-use-hud` 独立 Tauri 窗口及对应 Rust 显隐/定位命令与 capability，HUD 直接挂载在主窗口内并继承主窗口主题；默认停靠右上角，拖动卡片头部时显示四角虚线落点提示，松手后平滑吸附到最近一角并持久化角位，空闲时不渲染 DOM。保留 `computer_use_frontmost` 查询最前应用与窗口标题。
- **活动跟踪可靠性**：`ComputerUseActivityTracker` 在工具调用结束后保留 4 秒短驻留（`activeCount: 0`），避免短调用被轮询跳过或最后一步截图无法显示；任务文案更新裁剪为首行并限制长度，详情截断上限 600 字符。补齐主 Runner 与 Subagent 的 Computer Use 进度及生命周期上报。

验证：`hudCorner.test.ts` 4 项、`computerUse.test.ts` 8 项、`numeric-typography.test.mjs` 2 项通过；`apps/desktop` `svelte-check` 0 错误 0 警告；`tauri dev` 已重编并启动新版 `molibot-desktop`，实测仅存在主窗口 `Molibot`。未验证：真实 `dsh-cua` / `lcu` 任务下的肉眼显示与拖拽手感走查、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-16 — 后台任务管理面板：会话内可见、条件式全局入口与完成通知

- **会话内后台任务**：对话窗口输入框上方新增后台任务停靠面板，仅展示当前会话关联的后台进程（外部渠道会话同样按规范身份归属），显示状态、命令、执行目标、PID、开始时间、耗时、退出码/信号与错误；运行中默认展开并自动轮询，可手动折叠、展开日志尾部与二次确认停止进程。项目会话与 Agent 房间输入区同步接入；不再提供「查看全部」按钮。
- **条件式全局入口**：全局后台任务不再占用常驻侧栏项，改为会话身份栏右上角的图标入口（`TerminalSquare`，命令面板仍保留 `workspace.backgroundJobs`），仅当存在任务且未处在该工作区时显示；无任务时完全隐藏。打开后跨会话列出全部任务（运行中优先、其余按创建时间倒序），支持全部/运行中/已结束筛选、按命令/目录/会话标题/PID 搜索、刷新、查看日志、二次确认停止，以及按会话标题跳回所属会话（Web、项目、房间与外部渠道）。
- **日志可读化**：日志预览把 curl 类终端进度表解析为清晰的进度条与已传输/总量、速度、剩余时间摘要，同时折叠回车覆盖序列、移除 ANSI 控制序列并保留普通日志正文。
- **完成通知与内部提示隔离**：后台任务续报投递成功后写入 `session-completed` 首页通知（含规范会话身份与 `backgroundJobId`），通知中心可收到未读提醒并直达会话；续报的内部 `[Background job update]` 控制提示不再作为用户消息持久化到会话上下文，外部会话投影也过滤既有内部提示，不再在桌面端显示成聊天气泡。
- **管理 API 与日志**：新增 `GET/POST /api/desktop/background-jobs` 与 `GET /api/desktop/background-jobs/log`，服务端统一投影桌面会话身份（外部渠道原始上下文 id → 桌面不透明会话 id），终止任务复用后台进程服务；日志接口仅返回受管日志目录内的有界尾部（默认 32 KB），按 UTF-8 边界截断并标注是否截断。

验证：服务端 `backgroundJobsAdmin.test.ts` 3 项、`desktopBackgroundJobs.test.ts` 5 项、`backgroundJobs.test.ts` 12 项、`backgroundConversation.test.ts` 3 项、`externalSessionsFromContexts.test.ts` 12 项与桌面 `backgroundJobsView.test.ts` 7 项通过；`apps/desktop` `svelte-check` 0 错误 0 警告；`chat-ui.test.mjs` 334 项通过；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 的 node_modules 基线错误。未验证：桌面原生窗口/浏览器中的实际面板视觉与交互走查、跨渠道真实后台任务的日志与终止手测、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-16 — Bash 超时不再误判为未知恢复，新增服务端后台进程与同会话续报

- 修复慢命令（如长时间下载/安装脚本）超时后被 Pi 持久准备层包装成 `PiPreparationRecoveryError` 的问题：命令自身超时现在返回结构化终态（`code: 124`、`timedOut`、`timeoutSeconds`，保留已产生的部分输出）；主动 Stop 仍按取消传播。沙箱可用性/包装准备移到写入执行意图之前，准备失败直接返回已知拒绝而不留下未知意图；工具运行时硬上限使用独立的超时原因。
- Bash 工具新增 `background: true`、`jobAction`（status/list/kill）与 `jobId`：后台命令作为服务端独立进程组运行，记录到独立的 `background-jobs.sqlite`，日志和退出状态落盘；按调用键幂等去重，支持查询、终止与重启协调（宿主进程经 PID 身份核对后接管，沙箱进程随服务退出/重启回收），会话删除时同步清理任务与日志，运行中的后台任务会让会话保持忙碌。
- 后台任务结束后自动在同一会话续跑并汇报：控制消息不进入后续上下文（`turn_only`），助手的最终答复正常保留；答复在投递前持久化，会话忙碌或等待审批时暂缓重试，投递失败按上限重试且不重复调用模型；Web/项目会话写回原会话，外部渠道经统一通知出口按 `deliveryKey` 幂等发送；显式 kill 不触发通知。

验证：`bashTimeout.test.ts` 11 项、`backgroundJobs.test.ts` 12 项、`sessionMaintenance.test.ts` 5 项、既有相关回归 93 项与存储/后台会话/回收站清理测试通过；`pnpm check` 未引入新错误（仅剩既有 `gaxios` 缺少 `undici-types` 类型声明的基线错误）。未验证：真实外部渠道通知投递、真实 Provider 续聊、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-16 — 服务商工作台排序与独立滚动优化

- 服务商列表与模型分组改为按名称字母排序（分组与组内模型均排序，支持数字自然顺序）；「已启用优先」模式仍先展示已启用项，再按名称排序；模型搜索同时匹配别名与模型 ID。
- 服务商工作台限定在视口内：左侧服务商列表独立滚动，右侧编辑区标题、内容与底部操作栏分离，保存按钮固定在面板底部，不再需要把整页滚到最底；切换服务商时右侧内容自动回到顶部。窄屏下恢复纵向布局。
- 顶部「全局选择」压缩为工作台上方的一条紧凑工具栏，服务商来源与内置/默认服务商选择保留在单行内，不再占用完整分组标题和三行设置项，给服务商列表留出更多空间。

验证：`apps/desktop/src/chat-ui.test.mjs` 334 项通过；`pnpm desktop:check` 0 错误 0 警告。未验证：桌面原生窗口内的实际滚动与视觉走查（需重新构建/重启桌面端）。

## 2026-12-16 — 内置 OpenCode 模型列表实时拉取与手动模型支持

- 内置 OpenCode / OpenCode Go 点击「拉取模型」时直接请求官方公开模型列表（`/inference/v1/models` 与 `/inference/go/v1/models`），按实时返回展示聊天模型名称、视觉/工具/思考能力与上下文窗口；请求失败时回退到随包目录。拉取后点击添加会把实时元数据一并带入模型配置。
- 不再因模型不在随包目录而拒绝内置服务商的手动模型：模型校验会按实时元数据或命名规则合成模型定义，沿用 Pi 内置服务商的凭据与传输路径；模型路由、自定义模式兼容键、子代理和回退链均可解析手动添加的模型。
- 升级 `@earendil-works/*` 依赖至 1.10.0（含 pi-ai）；该版本随包 OpenCode Go 目录未新增模型，因此实时目录与手动模型支持是获取新模型的必要路径。
- 修复推理模型连通性探测误报「返回空内容」：探测输出预算从 16 提升到 1024，并把非空思考流视为连接可用；模型编辑弹窗的验证结果改为整行可换行展示，不再被省略号截断。

验证：`builtinCatalog.test.ts`、`modelRouting.test.ts`、`providerConnectivity.test.ts`、`piRuntime.sessionHeaders.test.ts`、`desktopProviders.test.ts` 共 37 项通过；`apps/desktop/src/lib/api.test.ts` 114 项通过；`pnpm desktop:check` 0 错误 0 警告；`tsc --noEmit --skipLibCheck` 通过；公开的 OpenCode Go 模型列表接口实际解析出 31 个聊天模型。未验证：使用用户凭据的真实模型请求、桌面原生窗口内的交互走查，以及完整 `pnpm verify:feature` / 浏览器套件。

## 2026-12-15 — Computer Use 过程可见性与桌面 HUD

- 新增 Computer Use 公共适配层，内置 LCU 与 DeepSeek Harness CUA 适配器：对话时间线展示所用引擎、任务摘要与代码预览，并保留工具结果截图供展开查看；以后接入新的电脑操作引擎只需补充适配器。
- 新增桌面 Computer Use HUD 小窗：操控进行时置顶出现且不抢焦点，显示当前引擎、任务、耗时、最前应用与窗口标题以及最新截图，结束后自动隐藏；支持中英文与桌面主题。
- 窗口标题读取在缺少屏幕录制权限时降级为应用名；截图只保存在服务端内存，重启后历史截图不可用。

## 2026-12-15 — Computer Use helper 权限指引

- Computer Use 设置页的 macOS 权限区域新增 DeepSeek Harness CUA 内置 helper 说明：明确权限应授予随安装自带的 `DSH Computer Use.app`（而非 Molibot 或 ChatGPT），提供三步授权说明与「在访达中显示」按钮，方便新用户定位并拖入系统设置。

## 2026-12-14 — Computer Use 配置页与原生扩展修复

- 设置 → 能力新增独立的 Computer Use 页面：支持内置 LCU（ChatGPT Computer Use）与 DeepSeek Harness CUA 的检测、一键安装与升级、版本检查、macOS 辅助功能/屏幕录制权限入口，并在安装后自动配置对应 MCP 服务；两个引擎可独立操作，启用其中一个时自动停用另一个，连接失败时展示具体原因并支持原位重连。
- 修复原生 Pi 扩展调用由设置配置的内置服务商（如 OpenCode Go）时没有传入 API Key，导致 `Provider is not configured` 且被后续清理错误覆盖的问题。从未调用 LCU 工具的空回合不再等待宿主控制查询；清理失败时保留原始错误信息。
- 在设置中安装、升级或重新配置 LCU 时自动刷新已有的受管理 Pi 扩展覆盖层。

## 2026-12-13 — 输入框拖入附件

- 桌面端输入框在选择、粘贴或拖入大图时会先压缩再进入待发送区：长边不超过 2048px，彩色截图转 JPEG，带透明通道的图保持 PNG；一批截图不再轻易超过单次上传上限，压缩期间显示「正在压缩图片…」。
- 桌面端输入框支持从 Finder 拖入图片或文件：悬浮时显示投放层，松开即加入待发送附件，与选择文件、粘贴共用同一条附件链路。拖到应用其他位置不会再让窗口跳转到该文件。

## 2026-12-12 — 首页称呼、GitHub 触发与模型网络恢复

- 设置 → 通用新增「个人资料」：上方的「怎么称呼你」写入全局 `USER.md` 的结构化区块，下方可以直接编辑整个 `USER.md`。保存后首页按时段问候会先叫这个称呼（如「Voldemomo，早上好」）；旧文件里手写的 `昵称` / `Preferred name` 仍能读取，留空则回到原来的问候。
- 安静时的交代句不再显示 Agent 的静态描述，只保留真实运行状态、收件箱统计与离开时长；房间首页安静时仍显示成员名单。
- **定时任务与运行状态呈现**：自动任务触发时，内部 `[EVENT:…]` 指令不再作为聊天正文或首页状态句出现。对话中按触发类型渲染卡片：一次性事件标「一次性任务」，周期事件才标「定时任务」；首页运行中的任务收成紧凑运行卡，显示任务名、耗时与渠道，点击标题进入 Agent 工作室。
- 侧栏「Agent Teams」无房间时不再显示说明文案，只保留分组标题与新建入口。
- **模型请求网络恢复**：首轮生成遇到连接超时、TLS 重置或网关 5xx 时，在写出任何内容之前原位重发同一份上下文（45 秒内指数退避、最多 6 次），不再把几秒的抖动变成一次失败回合；模型请求连接超时放宽到 30 秒并复用连接，网关慢握手不再被当作断线。
- **GitHub Issues 触发**：设置 → 扩展 → 插件新增内置 `github-issues` 插件，按仓库与触发标签轮询 Issue，只有被允许的操作者施加标签才计数（`any` / `all` 匹配、可限定操作者名单），按 `externalId` 去重后自动创建看板任务：可选单 Agent 或 Team、Project、工作目录、自动开始与人工验收。轮询间隔可配置并落到 owner 的 watched event；鉴权优先用 Token，缺失时回退 `gh` CLI 读取分页标签事件；插件自带规则配置页，可鉴权检查、测试规则与立即同步。
- **外部子代理扩容**：外部子代理插件升级到 0.4.1，新增 Antigravity 引擎。Codex、Claude Code 与 Antigravity 统一由一份 CLI 适配器声明别名、可执行文件、参数与环境探测，新增引擎只需实现一个 adapter 并注册。
- **计划观察流不再双跑**：`/api/stream` 恢复已批准的 Durable 计划时只返回观察流，路由里的 `catch` 只接住明确的领域错误；携 `durableExecutionId` 的计划查询不到或未绑定时 fail-closed 返回 404/409/410，不再回落到前台 Runner 把同一份计划跑第二遍。
- **侧栏分组标题**：一级分组标题与二级内容在同一滚动容器内自然随列表滚动，去掉吸顶遮罩。
- **设置反馈统一**：MCP 重新连接失败不再同时显示「已完成」；操作结果统一为设置内容列内的单条反馈（失败显示为红色），页面级错误也回到 720px 居中内容列，不再贴左侧边缘。

## 2026-12-11 — 对话卡片扩容、CopilotKit 主题与后台可靠性

- **对话卡片扩容**：`render_ui` 新增进度/仪表、对比、折叠面板、标签组、链接卡、日程、图片画廊、实体卡、追问、选项选择器、按钮组、天气、航班与商品卡片；图表新增面积图与饼/环图，KPI 支持迷你趋势线。追问、选项和按钮可以直接把内容发回对话，图片画廊可点开大图；飞书、Telegram 等渠道自动显示对应的 Markdown 版本。
- **CopilotKit 主题**：设置 → 外观新增 CopilotKit 明暗主题，采用 Geist 字体、中性色阶、发丝线边框与海蓝点缀。
- **服务商默认项**：禁用最后一个文本服务商后，默认服务商会清空并在重启后保持为空，不再残留不可用的服务商 ID。
- **记忆反思模型**：设置 → 扩展 → 插件 → 记忆后端可单独选择每日反思与静默提取使用的模型，默认跟随压缩专用模型或全局文本模型。
- **后台可靠性**：Pi 升级至 1.9.0；启动扫描错峰执行，孤儿审批等待记录自动回收，桌面端不再因过期记录反复重连；会话用量与会话投影改为增量读取，终端面板空闲时降低轮询频率。

## 2026-12-10 — 两步引导、A2UI 卡片与小程序可靠性

- **首次启动两步完成**：先选服务商（DeepSeek、通义千问、豆包、智谱、Kimi、硅基流动、OpenRouter、Ollama 八个预设，Ollama 免 API Key），再确认就绪，直接进入 Momo 桌面；配置不完整时从缺失环节继续，不重放已完成的步骤。
- **内置服务商扩容**：内置页签新增阿里百炼、火山方舟、智谱、硅基流动与 Ollama，协议、地址与模型随包提供，可直接启用或覆盖地址。
- **对话结构化卡片**：模型可通过 `render_ui` 直接输出图表、KPI、对比表格、时间线、提示框与标签页；回合内的输出文件和小程序卡片统一为同一套卡片，复制消息时附带卡片的 Markdown 版本。
- **小程序更新**：Todo 区分逾期与今天到期并可撤销完成；Note 可保存聊天消息、跳回原消息，新建或编辑失败时保留输入；会议纪要保留失败段逐字稿并支持行动项回听；Prompt Box、MD Preview 修复云端同步和图片引用清理。
- **运行时可靠性**：会话启动在 `BEGIN IMMEDIATE` 事务内原子判锁并清理重复运行记录；小程序音频支持 `Range` 回听；用量记录失败不再打断回复；桌面端明确处理会话忙碌（409 `SESSION_BUSY`），会话运行状态查询支持中止。

## 2026-12-09 — 内置 Agent 模板升级至 v2

- 16 个内置 Agent 模板重写：`IDENTITY.md`、`SOUL.md`、`AGENTS.md` 三份文件不再重复同一条规则；`AGENTS.md` 统一为「判断标准、任务深度自适应、工具与证据门槛、高频失败」四段，删除固定五步流程和与全局安全规则重复的内容，并接入 `webSearch`、`bash`、`documentExport`、`runtimeTask`、`memory` 等实际工具链。
- 重型模板瘦身：价值投资研究员从 398 行压缩到约 50 行；Mini App Creator 的 UI 铁律和跨平台 WebView 细节统一由内置 skill 承载，模板只保留硬约束与指针。
- 工作英语教练移除与 `/skill` 调用冲突的斜杠命令，改用自然语言触发，避免同一输入被解释成两种意图。
- 树洞发帖模板补全 `AGENTS.md`，成为可安装的内置 Agent 模板，不再是无入口的残留文件。
- 新增模板守卫测试：体量上限、frontmatter 必填字段、禁止声明斜杠命令。

## 2026-12-06 — 项目会话实时刷新与统计页统一

- 桌面项目会话会跟进飞书等渠道发起的任务。工具进度和最终回复会自动刷新，切换会话或重新连接后可继续查看。
- Project 和 Agent 共用统计页与工具时间线布局。展开过程时，发言者名称不会挤占时间线空间。返回项目对话时保留草稿。
- 工具执行后，模型如果在开始输出前遇到暂时性网络故障，会保留已有工具结果并重试一次生成。网关超时会明确提示，工具失败会保留在过程记录里。

## 2026-12-03 — 设置弹窗居中与媒体引擎卡片整理

- **共享弹窗回到窗口中央**：修复设置页的添加/删除引擎、图片与视频任务详情等弹窗出现在窗口右下角的问题。此前弹窗自带的入场动画在结束时把居中偏移一并覆盖，现在统一由共享弹窗动效负责入场，所有弹窗都在窗口正中打开。
- **识别引擎卡片收敛**：卡片里重复的引擎 ID 标题与「API · 序号」改为一行「引擎 ID + 等宽字体」的次要信息；删除按钮收进与表单对齐的卡片底部操作区，图片生成引擎同步。
- **自定义引擎入口不再留空线**：设置页不再渲染一条只有 1px 边线的空卡片，改为说明加「添加引擎」按钮的整行设置项。
- **竖屏视频预览**：视频任务详情按视频自身比例居中展示，不再在两侧留出大片灰色底板。

## 2026-12-02 — 对话视觉细节、代码块图标与面板最大化顶栏整合

- **代码块语言图标与画布层次**：Markdown 代码块标题栏在语言名左侧新增对应语言的矢量图标（覆盖 Python、Go、TypeScript、JavaScript、CSS、Rust、Shell、JSON、Docker、SQL 等常见语言与别名）；浅色 macOS 主题下对话主内容区与顶栏调整为纯白画布，配合代码块微灰底与柔和阴影，层次更清晰。
- **对话顶栏轻透毛玻璃**：滚动对话记录时，会话顶栏呈现柔和的半透明模糊效果，让滚动内容自然过渡；减弱透明、高对比度或低性能模式下自动回退为实底。
- **回复底部操作与本轮用量**：助手回复底部的操作按钮默认常显并靠左对齐，悬停或聚焦时展示时间与本轮 token 用量（悬停可查看输入、输出与缓存明细）；调用链与分支图标换为更直观的矢量样式，行菜单里的模型信息精简去掉服务商前缀并保留完整悬停提示。
- **右侧面板最大化单顶栏**：文件/小程序面板最大化后，顶栏自动预留 macOS 窗口按钮区域并支持直接拖拽窗口，打开多个小程序时标签页收进顶栏与模式切换同排，去掉双层标题栏。

## 2026-11-30 — 内置插件可指定通知目标，向量模型一键直达

- 设置 → 扩展 → 插件里，「记忆后端」和「每日素材 / 回顾」可以直接选择定时结果发送到哪个飞书 / Telegram 会话（只列出已启用且授权的会话），两个插件共用这一通知目标；还没配置可用渠道时，页面提供前往渠道设置的入口。
- 「记忆后端」的向量模型状态展示更紧凑，并新增「管理向量模型」按钮，点击直达向量模型设置页。

## 2026-11-30 — 记忆审核支持保持现有记忆

- 审核候选记忆的新旧对照窗口里，除了确认保存新内容，现在可以选「保持现有记忆」：直接结束这次审核、保留记忆库现状，候选内容不会被误标为不准确。
- 旧版本记忆已归档、删除或不在当前可见范围时，对照弹窗改为只读说明，仍能一键完成清理，不再卡在无法提交的状态；保存或核对失败的原因会直接显示在弹窗里。

## 2026-11-30 — 修复历史图片丢失与中断提示

- 修复带图片的会话在重新加载或恢复上下文后，历史图片传不到模型的问题。
- 历史里的图片文件损坏或读不到时，回复会直接说明原因，并建议在新会话里重新附图发送。
- 会话因断连、超时或报错中断时，回复更简短：先说原因，去掉重复套话；只有确实还有没返回结果的步骤时，才提醒继续前先核对实际结果。

## 2026-11-30 — 主内容区图标统一为线性风格

- 按更新后的设计规范，消息操作、输入区、顶栏、工具面板、技能卡片、图片预览和各类空状态的图标统一切换为清晰的线性轮廓风格；侧栏主导航与分组标题保留双色图标区分层级。
- Agent 首页动态、通知中心、文件页、任务结果、历史对话浏览、Agent 工作室和设置页里的纯文字按钮补齐了语义化图标，旧的文字箭头换成统一矢量图标。

## 2026-11-30 — Agent 工作室入口修复

- 修复工作室顶部「打开 Agent 设置」点击无响应的问题，现在会正确打开对应 Agent 的设置页。
- 修复侧栏收起或窗口较窄时，Agent 设置页顶部「返回」按钮与窗口顶部对齐异常的问题。

## 2026-11-30 — 会话列表与底层性能

- 历史会话很多时，会话列表和搜索更快：预览与摘要改用缓存的元数据，不再整份解析对话日志；桌面端枚举会话改为一次扫描，去掉逐条查询。
- 向量模型请求增加 15 秒超时，向量服务无响应时不再无限等待；任务编排数据库启用 WAL 与忙等待超时，减少并发锁冲突。

## 2026-11-29 — 图片按模型预算自动压缩

- 设置 → 搜索与媒体 → 图片 → 视觉里可以设置单张图片发给模型的大小上限，默认 2.5 MiB。原图保留，聊天与图片识别使用单独准备的压缩副本。
- 超限的 PNG 和 JPEG 先尝试无损 WebP，再视情况转高质量 JPEG，画面像素尺寸不变。仍超限时建议裁剪到相关区域或改发识别出的文字。
- 一次请求里的多张图片共享同一份预算；Base64 编码、对话上下文与工具定义都计入 4 MiB 的模型请求上限。

## 2026-11-29 — 记忆自动整理与更自然的用户画像

- 新增后台记忆整理：定期翻检长期记忆，带着原始对话证据逐批重整——保留、改写、合并或归档，并维护记忆主题页；整理之间有冷却间隔。
- 记忆提取只保留无法从屏幕、文件或工具输出重新读到的高价值信息，排障流水等临时内容不再写入长期记忆。
- 用户画像摘要改为 2-3 段自然短文：先概括协作与输出偏好，再概括工作方向与常驻背景，不再把多件事硬拼成一句长话。

## 2026-11-29 — 设置页统一重排

- 全部设置分区改用同一套字段、分组与底部操作栏组件，间距、加载态和保存提示保持一致。
- 图像生成、图像识别、语音合成、视频生成、网页搜索等工具设置统一为引擎卡片布局，并内置连通性测试卡片。

## 2026-11-29 — 对话页细节打磨

- 同一回合里重复打开同一个小程序时，回复中只保留最新的一张快捷卡片，不再堆叠一排旧入口。
- 打开右侧文件/小程序面板时，聊天与面板各成一张留缝的圆角卡片；缩放窗口时聊天列随之伸缩，空间不足时面板临时收窄。

## 2026-11-28 — Agent 输入框支持长文本附件和图片即时预览

- 粘贴长文本会生成可移除的 `.txt` 附件，也可将原文放回输入框。
- 待发送图片显示缩略图。发送后，图片立即出现在自己的消息中。
- 发送前可预览图片和文本附件，查看每个文件的大小与服务的上传上限。长草稿可展开编辑，保留选区和输入工具。
- 长回复的目录默认收起，展开后可跳到对应章节。

## 2026-11-28 — Agent 会话稳定性修复

- App 单次模型生成最多发出 11 次请求。定时任务的超时收尾和取消按执行 ID 定位。
- 对话回复显示简短的失败说明。上游响应和工具错误详情保存在运行记录中。
- 模型请求优先移除历史图片，本轮图片保留。序列化请求超限时提示减小图片或附件。
- 更新模型凭据或地址后可立即重新尝试。熔断调整候选顺序后，运行摘要仍记录备用模型接管。

## 2026-11-28 — 桌面 App 成为唯一的聊天与设置界面

- 桌面 App 新增技能草稿审核与发布、系统提示词预览、模型报错记录、内置子代理清单和自动任务批量操作。
- 退役浏览器聊天与设置页。桌面 App 继续使用原有的本地服务、会话和附件。

## 2026-11-27 — 对话统计独立成页，输入框下多一行账本

- 会话右上角的统计按钮不再弹窗，而是把内容区切换成统计页：上下文用量、缓存命中率、占用地图与明细都在这一页，顶部「返回对话」回来，再点一次按钮也可以。
- 输入框下方新增一行居中的小字：这个会话几轮对话、一共用了多少 token（含工具调用）、缓存命中多少，圆环右侧再显示当前上下文用了多少、总窗口多大，一眼看出还有多少可用；圆环仍可打开详细统计。
- 「思考」入口会显示这一回合花了多久，例如「50 秒」「1 分 20 秒」。
- 自己发的消息下方，时间和操作默认隐藏，鼠标移上去才出现。
- 权限按钮只显示「全自动」这样的模式名，解释说明收进菜单里。

## 2026-11-27 — 内容区变成一整块卡片，标题搬进卡片

- 右侧内容区从窗口顶部一直到底部，是一整块圆角卡片；窗口顶部只保留侧栏按钮，不再有横跨内容的标题栏。
- 卡片顶部新增单行会话身份栏：Agent 头像、「Agent 名 / 会话标题」与渠道，右侧是上下文窗口、历史、更多等按钮；折叠侧栏或窄窗时这一行同样从窗口最上方开始，窗口按钮与卡片头像排在同一条水平线上。
- 窗口左上角红绿灯下移，与侧栏按钮、卡片头像对齐成一行。
- 输入框回到卡片自己的底部：消息只在输入框上方滚动，不会再跑到输入框背后或下方，也不再随输入框高度变化出现错位。

## 2026-11-27 — 代码块换成更耐看的暗色配色

- 暗色下代码块不再是近黑色底板，改为柔和的深蓝色代码卡（Tokyo Night）：关键字、函数、字符串、数字和注释各有清晰的颜色。
- 对象字段、参数和变量不再被统一染成绿色，长代码更好扫读；对比度不足的说明文字一并提亮。

## 2026-11-27 — AI 回复排版更接近正式文档

- 段落、列表与区块之间留白加大，标题更醒目并按小节自然分段，长回答不再像一整块密集文字。
- 代码块顶部常驻语言名与复制 / 换行 / 预览按钮，不用再把鼠标移上去才看得见；代码字号略微收小，阅读时不再压过正文。
- 表格去掉外框和竖线，只保留横向分隔线；行内代码去掉边框，图片圆角更柔和。同时修复代码块与表格的操作按钮不显示图标的问题。

## 2026-11-27 — Agent 对话页更安静

- 每条回复只在正文下方保留一行信息（时间、印章、悬浮出现的复制等操作）；上方最多一条「查看过程」，不再逐条重复 Agent 名称和模型名。
- 「已办好」章只盖交付了文件或素材的回复；运行中的状态只在输入框上方显示一次；输入框默认单行。
- 用户消息继续靠右并保留折角，颜色改用主题自身的消息表面；时间等信息文字更大更清楚。

## 2026-11-27 — Momo 的办公桌进入 Agent 对话

- 普通用户消息以纸条呈现。Momo 的表情跟随回合状态，成功保存的最终回答带「已办好」印章。纸条和印章随桌面主题变化。

## 2026-11-27 — Pi 运行时升级至 1.6.1

- 升级时备份旧执行库。此前等待审批或远端任务结果的 Pi 1.4 执行可继续恢复，无需重复提交任务。
- Pi 扩展工具参数使用 JSON Schema 校验，仍可用 TypeBox 生成 JSON Schema。

## 2026-11-26 — Agent 首页「Momo 的办公桌」

- 首页不再是居中的头像加输入框：Momo 坐在台灯下，表情跟着真实状态走（空闲、办事、等你拍板、办好、深夜休息），右侧是按时段的问候和一句交代（例如「我办完了 3 件事，有 2 件事等你拍板」）；有事要处理时 Momo 收成一枚小徽章，把位置让给内容。
- 交给 Momo 的话写在一张贴在桌面上的纸条里；等你拍板的事项是带书签的便签，办好的成果是盖着「已办好」章的纸张。
- 默认主题点亮暖色纸张与台灯光，其他主题保持各自的外观；「增强对比度」「减少透明度」与系统「减弱动态效果」下自动收敛。

## 2026-11-24 — Agent 首页单列工作台改版与统一动效系统

- 默认 Agent 首页重构为统一居中单列工作台：主输入框永远置顶首屏，其下按需展示单一动态区，分为「需要你拍板」（审批命令默认外露，计划用「直接开始 / 每步问我 / 先看计划」自然文案并带处理中反馈）与「刚为你准备好」（合并任务成果、完成的计划、每日素材与跨渠道动态，计划状态归纳为人话四态），不再叠加旧版多栏交接简报、执行记录表与静态定时预告。点击成果标题直接跳入对应对话并自动已读，支持原地快速预览与「接着聊」；单条收起带延迟提交可一键撤销；待确认记忆与技能草稿收拢为单行入口直达记忆中心。
- 建立桌面与 Web 同源的统一动效系统：共享时长与缓动 token、按钮统一按压反馈，全局支持系统「减弱动态效果」降级；交接文案同步人话化（「每步问我」「直接开始」「当前离线，显示的是最近同步的内容」）。

## 2026-11-22 — Agent 工作室升级、计划看板与跟进执行

- Agent 总览页重构为「团队工作台」与「3D 工作室」双视图：默认展示清晰的 Agent 能力卡片网格（职责、模型、权限、最近任务与一键开始对话/配置），下方新增全员 24 小时近期运行记录面板与快捷派活入口。
- 修复 3D 工作室缩放/旋转/平移时浮动标签不动的问题，新增屏幕空间防重叠与悬浮卡片边界钳位；优化巴哥犬微绒毛发、高光眼神等材质表现，收敛工位动作并消除跨广场滑步漂移。
- 推进计划看板任务执行链路、跟进（follow-up）运行时与证据记录、渠道与桌面端通知/追踪优化。

## 2026-11-16 — 安装与对话界面修复

- 选择已安装的小程序目录可直接重新加载，安装目录外的同 ID 应用继续直接更新。
- 修复上下文面板刷新闪动、工具输出变化后自动滚动停止、当前可见对话完成后仍提示未读，以及模型列表移除按钮换行错位。

## 2026-11-14 — 外部会话可归档与删除

- 外部渠道会话（飞书 / Telegram / QQ / 微信镜像）此前在桌面多选归档、删除时被一律拒绝并提示 `external sessions are read-only`；现在生命周期操作放行到独立的会话生命周期行，删除与普通会话一致进回收站、30 天内可恢复，转录投影保持只读。
- 彻底清除时同步删除该会话的上下文投影文件，修复「清除后缺行复活」的隐患；Agent 对该渠道会话的记忆随之删除，工作区产物与已存记忆不受影响。

## 2026-11-14 — 渠道会话闲置自动压缩

- 渠道会话闲置超过阈值（默认飞书 / 微信开启）且上下文超过最小 token 时，后台每分钟扫描并自动压缩最活跃的闲置会话，降低长期渠道对话的上下文占用；运行中、排队或绑定项目的会话跳过。各渠道实例可配置开关、闲置分钟数与最小上下文 token。

## 2026-11-14 — 通知中心升级：全局入口、多会话完成提醒与图标化界面

- 新增「多会话完成提醒」：Web 流式 / 同步对话与后台任务收尾统一写入 `session-completed` 通知，多会话并发运行时完成即提醒，打开对应会话自动消除未读。
- 通知入口移到左上角全局固定按钮（带实时未读红点），全应用任一工作区一键开关通知中心，关闭后恢复原页面快照；首页保留紧凑图标捷径。
- 通知中心页面重构为图标优先界面：分类分段筛选（含新增「对话」分类）、三列编辑式通知卡片、全部已阅与刷新工具栏；通知历史支持按状态（全部 / 未读 / 已读）与类型筛选，每条通知按类型直达计划、记忆、任务成果、渠道历史或来源对话。
## 2026-11-13 — 技能维护死路修复与跨页试用兜底

- 配置根不是目录（macOS alias / 普通文件）不再把维护扫描误判为不完整、卡死备份清理：只有读不到的目录或截断扫描才标记 `scanIncomplete`，同一路径只报一次，警告本地化并带路径。
- 扫描不完整时备份删除不再一刀切禁用：确认框列出未读目录，提供「我已核对，仍要删除」重新预检（确认绑定进请求与 token）；整理、恢复和移除断链仍然硬阻塞。确认按钮改为动作名。
- 技能「在对话中试用」冷启动恢复时不再把文字卡在禁用输入框：插入前自动选择默认可执行 Agent，无可执行 Agent 时给出本地化提示。

## 2026-11-12 — 桌面导航排版与协作分区

- 侧栏导航统一 36px 行高、18px 图标列与正文档位；Agent、Agent Team 和项目归入「协作」分区，二级列表复用相同的行高、内边距与图文间距；配色、图标和展开行为不变。

## 2026-11-12 — 技能页升级为能力使用面板

- 技能目录从文件清单升级为能力面板：显示真实可用性状态与原因、近 30 天使用统计、语义化触发条件（别名、CLI/MCP 信号、预授权工具）与依赖就绪诊断；支持按名称/最近使用/健康度排序，搜索纳入别名与信号。
- 新增可视化新建与编辑、历史备份一键恢复（恢复前自动再备份）、Git 技能更新 diff 预览与批量更新、操作时间线；一键试用把技能别名插入当前会话；详情页补启用开关与批量启停。桌面三视图更名「我的能力 / 发现与安装 / 高级维护」。
- Web 技能页按服务端实际作用域渲染（此前 Agent 技能整类不显示、Bot 计数恒 0）；技能草稿页修复加载报错、删除两步确认与提升路径；技能检索配置新增 Base URL / 请求路径 / API Key（密钥只回传是否已设置）。
- 未交付：周期更新检查（按 watched event 事件系统另行落地）；Registry/商业技能市场明确不做。

## 2026-11-12 — AI 回复文档排版与飞书 / Notion 样式

- AI 回复 Markdown 对齐飞书文档排版节奏：统一标题/正文/表格/代码/图注的成对字号行高，图片题注（figure/figcaption）与图文混排修复（不再被拆成三块），渲染缓存同步升版。
- 新增「AI 回复样式」切换（飞书文档 / Notion）：只调排版节奏不改主题配色，两套皮肤共用同一份渲染结果与缓存；设置即时生效、跨窗口同步、Web 首屏无闪烁。
- 新增共享 AudioPlayer 替换桌面 6 处与 Web 3 处原生 `<audio controls>`：真实波形（不可解码降级平线）、倍速与拖动；音频字节统一走桌面共享 transport，修复打包后波形静默失效。
- Web 端 Markdown 消毒改为无 DOM 依赖的纯字符串白名单重建，SSR/CSR 字节一致。

## 2026-11-11 — 运行状态固定到输入卡片

- 回合运行状态从流式消息末尾移到输入卡片顶部的固定一行：显示阶段（输出 / 思考 / 工具 / 等待）、已用时间、本轮估算 token 与「≈ N tok/s」。排队跟进消息、附件条和正文增长都不再把它顶走或推到输入框下方。
- token 与速率为客户端按文本字符构成估算（流式增量不含 token 计数），`≈` 标明估算口径；工具运行与静默等待复用过程披露的状态文案与「仍在运行」安抚轮换。

## 2026-11-11 — 会话自动标题失败恢复

- 会话标题总结失败后，后续消息会重新尝试总结首条消息，已有原文截断标题也可恢复；普通聊天、流式聊天和流式长任务使用同一判断。
- 标题请求等待上限调整为 30 秒，推理模型输出额度调整为 2048 token；生成期间的手动改名不会被覆盖，同一会话不重复发起并行标题请求。

## 2026-11-11 — App 普通对话独立重试

- App 普通对话遇到临时连接故障时保留当前模型，在尚未输出内容的单次生成内最多追加重试 10 次，显示可展开的次数与倒计时，支持主动停止。飞书等渠道及后台任务保留原重试策略。
- 断流后查询原任务，缺少完成事件不视为成功；未确认提交时保留输入并提示核对会话。失败原因简短展示，技术详情默认折叠，重试记录在会话重新加载后仍可查看。

## 2026-11-10 — 聊天流式尾部运行状态

- 流式回复的消息栈末尾新增实时状态行：吐字时显示闪烁光标与估算速率「≈ N tok/s」，工具运行显示波形与具体动作，静默约 5 秒显示「等待模型输出…」并每 6 秒交替「仍在运行 · 没有卡住」——长回合滚到底部也能一眼看出没有卡死。光标 / 流光 / 波形动效在减弱动态与低性能模式下自动定格为静态帧。

## 2026-11-08 — 用量与 Trace 观测校准

- 上下文窗口面板按厂商上报的提示实数校准分类估算，徽章区分「已计数 / 估算 / 实时」；矩形树图按真实占比渲染，缓存与剩余量口径统一。
- 用量页新增四层堆叠趋势图、缓存读/写拆列与成本列（未计价显示 —）；Trace 页模型排行按花销排序并补成本列，排行占比新增比例条。紧凑数字与成本格式在两页统一。
- 修复：上下文树图在小会话下内容挤成左侧细条——内容不足窗口 30% 时等比放大到 30% 展示面积（剩余空间吸收差值），标签与百分比仍为真实数值。
- 修复：切换到外部渠道（飞书等）只读会话时上下文窗口面板报「实时刷新失败」并残留上一个会话的数据——外部转录现在携带 usage 与上下文快照，面板改走只读转录端点，回退数据也取当前会话的转录。
- 上下文树图块最小展示面积提高到 1%，标签改两档适配：面积足够时显示名称+数值，紧凑时只显示名称——轮次块（第 N 轮）即使占比极小也能在图上读出。

## 2026-11-08 — 会话历史浮层

- 会话顶栏的历史入口以调用记录详情同款遮罩抽屉从右侧展开，聊天布局保持不变；列表支持搜索、来源筛选和分页，切换会话时保留列表、当前项标记和未发送草稿。完整历史页继续提供批量管理。

## 2026-11-08 — 任务看板重试与流式收尾修复

- 看板任务在"已排队等待自动重试"时收到会话输入，不再让任务卡死：输入会提升执行版本，原先按旧版本排好的唤醒在触发时被判为过期丢弃；现在记录输入后会按新版本重新武装唤醒（保留原定重试时间），`recovery_required` 状态同样处理。
- 长任务每轮回复交付后，200ms 的实时检查点不会再把它覆盖回「执行中」+ 截断文本：实时状态改用执行 + 轮次作为唯一键（原先收尾与交付用空会话 ID 查不到同一个状态，定时器泄漏到交付之后），并拒绝已交付轮次的迟到 delta 重建检查点。
- 模型内层仅对尚未输出内容的临时 HTTP 429 原地重试，最多 5 次，遵守 `reset_seconds` / `Retry-After` 退避；耗尽后由外层切换备用模型。其他错误沿用外层策略，额度耗尽不进入内层重试。
- 外部会话文件直读校验符号链接的真实目标，拒绝读取工作区允许目录之外的文件。
- 上下文弹窗的标题、图表和剩余量共用包含实时增量的总量；首页记忆通知更新候选计数时保留反思失败与结果统计。
- 需重启桌面服务后生效；已卡住的 queued 任务会在服务重启时由启动扫描补排唤醒并继续。

## 2026-11-07 — 任务会话执行形态修订

- 看板任务绑定真实可见会话并按轮直播：轮次输出流式写入任务会话，回执以【成员名】回流；会话窗口或详情页回复框发消息即插话（进行中轮次立即注入，否则落为待处理输入），Team 成员各有一个挂在主会话下的只读子会话。会话列表对任务会话显示「任务」标记；任务详情新增「打开会话」与成员会话入口。
- 需重启桌面服务后生效。

## 2026-11-07 — 任务看板与 Agent／Team 自主执行（第一阶段）

- 计划页升级为任务看板：Todo／Doing／Done 三列加默认收起的「已取消」区域，旧计划原样出现在看板上；支持手动创建单 Agent 或 Agent Team 任务，可设置完成条件、累计预算、审批策略并自动开始。
- 任务以回执驱动轮次自主推进：Team 由负责人串行派活，成员在任务独立上下文中执行；详情页为对话视图，可直接回答任务提问、查看进度清单。挂起审批释放资源、预算耗尽追加额度续跑、失败自动重试（60s×4 退避，最多 3 次）与同 Project 串行等护栏齐备。
- 需重启桌面服务后生效。trigger 来源插件（GitHub Issue／飞书／表格）为第二阶段，未包含。

## 2026-11-07 — 首页通知中心降噪

- 通知中心从卡片墙改为 Linear／苹果备忘录式平面列表：发丝分隔线行、标题左时间右（等宽表格数字）、标题两行截断；砍掉标语（"你离开之后，准备好了这些"）、提示文字、类型徽章、Agent 名与"系统任务"前缀、反思统计长句、素材计数句、审批 goal/scope 次要行、跨渠道文字渠道名（保留渠道图标）。"已阅收起"改为"已阅"。
- 待办仅保留数据与动作：每日摘要压缩为一行计数（安静日不显示），审批保留 批准/拒绝 与命令披露，失败行标题标危险色。区头动作按钮右对齐。死代码与无用 i18n 键、CSS 规则同步清理。

## 2026-11-07 — 首页通知中心

- 首页"为你准备的成果"区改为标准化通知中心：需要在首页查看/审阅的内容统一落为一条通知（`~/.molibot/db/notifications.sqlite` 的 `home_notifications` 表），按 type 区分样式（记忆整理 / 每日素材 / 任务完成 / 任务失败 / 待处理审批与决策 / 计划完成 / 跨渠道未读）。已阅状态存服务端，跨浏览器一致；首页只显示未读，已阅即收起，历史 30 天后清理。
- 记忆整理通知内联展开待确认记忆确认面板，确认/忽略/编辑无需跳转记忆中心；"有候选必有通知"由三层兜底：反思运行写入、服务启动回填、handover 读取时 reconcile。每日反思失败同样生成通知。
- 通知行是纯指针：候选与任务详情仍由原系统（mory、任务执行记录）提供，确认动作走原流程；写入按 dedupe key 幂等，任务与反思重跑不产生重复行。纯文本提醒（已投递渠道）不再生成通知。
- 审批挂起（含审批/决策/计划/等待运行四类）、计划完成、跨渠道未读全部接入通知中心，原首页"等你决定"卡片区与跨渠道信号卡撤除。handover 每次读取时 reconcile：待处理项镜像为 `action-required` 行（payload 为去掉 expectedVersion 的稳定快照，动作实时匹配 live pending 项），离开待处理即 resolved；跨渠道聚合计数或最新时间变化才重新未读；计划完成只记录 7 天内的新完成，且只在通知中心出现一次（委托区不再重复列出已完成计划）。内容相同的 reconcile 不重写行，已阅不会被周期读取重新打开；已读的每日记忆整理在同日待确认数增加时重新提醒一次；待确认内容全部处理完后，未读的记忆整理卡自动消失，不再留下没有数据可看的空卡片。
- 修复：同毫秒写入的通知排序抖动、启动回填技能草稿计数恒为 0、每日反思失败与成功卡片不可区分、多条未读记忆整理堆叠相同确认面板；项目任务终态不再误入 owner 首页。

## 2026-11-07 — 首页待确认记忆覆盖项目记忆

- 首页记忆确认面板与反思统计对齐：每日反思汇报的待确认数量此前包含项目（project）候选，首页确认面板却只查 Agent 与 owner 命名空间，导致出现“计数说有待确认、首页却无处确认”。现在面板与新旧对照同样纳入 owner 的项目候选（其他 owner 的项目仍排除），候选带项目来源标签；确认、忽略、编辑在首页即可完成。
- 需重启桌面服务后生效。

## 2026-11-07 — 桌面服务端点改用 localhost

- 桌面服务端点由 `http://127.0.0.1:<port>` 改为 `http://localhost:<port>`，并在桌面 App 进程入口设置 `NO_PROXY=localhost,127.0.0.1,::1`：macOS 系统代理例外列表不含 `127.0.0.1` 字面量，且 Tauri HTTP 插件的 reqwest 只读系统代理主机／端口、不读例外列表，桌面全部 API 请求会被 VPN 系统代理截走（实测延迟约 25 倍，代理切换节点时间歇黑洞，表现为页面无限加载）。托管（supervisor）与独立启动（start-server）两条路径同步修改，非 loopback 绑定保持原 host；scope 白名单已双 host 覆盖并新增守卫防止新路由只登记 `127.0.0.1`。需重启桌面 App（Rust 重建）后生效，详见 docs/pitfalls.md #82。

## 2026-11-06 — 长任务会话完整性

- 后台长任务沿用普通对话：保留用户消息，模型输出实时进入同一条助手消息；过程和结果不新增创建回执或专用任务卡片。刷新后从检查点恢复，断开页面不取消执行，后台回答可在交付中断后幂等补回，后续追问能读取结果。
- 长任务识别明确区分流程咨询与执行授权；讨论多阶段流程的可行性仍按普通问答处理。

## 2026-11-06 — LCU 用后停止共享

- LCU 适配增强按原始任务身份停止应用共享，查询确认后再结束回合；下次使用可重新打开。停止未确认时保留清理连接，聊天界面可重试，不调用模型或重跑任务。
- 官方 LCU 文件保持不变，覆盖层有版本校验和入口备份；系统长期权限不受影响。

## 2026-11-06 — Pi 扩展授权与图片交付

- Pi 标准授权与输入改为所属 Desktop 聊天弹窗；自定义界面保留终端，入口不再跨页面常驻。
- 明确指定已启用 Pi 扩展的执行指令直接绑定 `piExtensionRun`，失败后停止本轮；弹窗草稿跨页面保留，侧栏提示后台待确认。
- 中间截图作为观察缓存，最终图片经显式选择后通过附件交付；纯色图片与可疑截图分别处理。清理状态独立记录，超时不会宣称共享已停止。

## 2026-11-05 — Pi 扩展交互与会话清理

- 原生终端交互在没有 Desktop 客户端、断连或应答超时时结束等待；后台任务不抢焦点。Web 设置支持切换运行方式。
- 永久清除会话同步删除原生上下文；修复 Git 子目录依赖丢失，并接入其他已配置聊天模型。原生失败保留副作用核对。

## 2026-11-04 — Pi 扩展管理与原生终端

- 桌面设置的插件页增加独立 Pi 扩展模块，支持检查来源、安装、搜索、启停、重载和确认卸载。
- 对话及设置安装支持 `npm:`、`git:` 来源字符串；npm 安装保留运行依赖，校验移入隔离子进程，扩展工厂异常退出不会退出主服务。新增官方 Pi 原生运行方式与桌面终端，保留自定义 UI、命令和动态工具；模型与基础工具复用当前任务控制。中断后保留记录，核对副作用后允许新上下文。第三方扩展仍需按版本与平台验收。

## 2026-11-02 — 项目文件搜索

- 修复搜索结果点击后预览不可见的问题；点击或按 Enter 在下方预览文件，上方保留搜索词与结果列表，可连续切换查看，目录展开不阻塞正文加载。

## 2026-11-02 — 服务商设置

- 自定义模型的连接与能力探测携带 `x-molibot-session`；内置 OpenCode / OpenCode Go 测试提供临时会话标识，由 Pi 发送 `x-opencode-session`，避免测试请求因缺少会话头而返回 `MissingSessionID`。
- API Key 的“显示”按钮可按需读取已保存的密钥；隐藏、切换服务商、离开页面或服务断连时清除临时明文，显示操作不会将密钥加入编辑草稿。
- 服务商验证结果显示在 API Key 检测按钮下方，成功与失败信息无需滚动至模型列表底部查看。

## 2026-11-01 — 内置小程序质量修复

- 六个内置小程序统一过一遍获奖级品质基线：共享基线的弱色文本与危险红提升到 WCAG AA 对比度（浅色 3.5→5.6:1），清零全部 `transition: all` 并补齐 `prefers-reduced-motion` 降级；prompt-box 莫兰迪色系同步修正。
- 删除类操作改为二段式确认（todo 任务与清空、note 笔记、md-preview 文档），卡片、筛选标签与折叠输入条补齐键盘可达与焦点环，md-preview 支持 Esc 关闭弹层并修复文档统计重复 ID 导致的死数据。
- 首次加载新增骨架提示，与空列表区分；补齐重复提交锁与请求序号守卫；设计基线机器守卫扩展至动效规范与对比度，覆盖全部六个小程序。

## 2026-11-01 — Pi 1.4

- 升级 Pi 运行时至 1.4.0，适配模型追踪、Codemode 和任务恢复；旧执行库迁移前自动备份，保留现有摘要输出预算。

## 2026-11-01

- 优化 Agent 工作首页：成果与必要决定优先展示，输入区位于下方，最近对话收为一行；新增首页记忆候选确认、编辑与忽略，并适配现有多主题。
- 首页成果面板收尾：成果区与任务卡片共用按执行 ID 读取的结果面板，正文与文件回执一并展开，来源对话和计划详情可直达；记忆候选审核展示授权范围内的原值对照，读取失败或记录不可用时禁用确认，不再误报成功。

## 2026-11-01 — 统一会话记忆抽取

- 空闲抽取与每日反思共用增量流程及处理进度，支持单会话或全部会话筛选，避免重复分析。
- 渠道会话接入同一流程；每日补扫包括归档会话，保留敏感信息审核与记忆维护，并修复分批抽取跳过未处理消息的问题。

## 2026-10-31 — 工作首页按交付类型阅读

- 交付可在任务上声明简报、选题、文档或通用阅读描述，首页据此展示重点与来源、推荐选题和文档摘要；非法结构退回真实结果文本。
- 同一任务只显示最新一期，重试不复制；生成与投递状态分开，执行概览显示结果与真实下一步，待决定补充目标与操作范围。

## 2026-10-31 — Agent 首页布局优化

- 跨平台摘要与下一次安排改为单行信号带；最近对话由卡片墙改为单列紧凑行，最多显示四条，摘要与输入框层级同步收紧。
- 向量模型空状态改为横向紧凑布局；决策模型在候选模型不可用时显示「待配置」，摘要与策略预览同步说明回退。

## 2026-10-31 — 记忆页阅读体验优化

- 收起长画像和待确认队列，减少首屏信息密度；突出近期记忆与偏好，隐藏空分区，整理维护入口。

## 2026-10-31 — Agent 与渠道设置优化

- 增加搜索、启用状态和渠道平台筛选，突出名称与关联 Agent；收起配置明细和删除操作，完善加载失败后的重试。

## 2026-10-31 — 用量活跃与频率统计

- 新增 365 天请求/token 热力图、活跃天数、连续使用与单日峰值统计；按调用类型、Agent、渠道查看请求频率排行，支持筛选联动和每日明细。

## 2026-10-31 — Skill 整理交互优化

- 整理弹窗保持布局与底栏稳定，切换时保留路径预览；完善选项过渡、路径详情、失败重试及键盘焦点，防止较慢的旧请求覆盖新选择。

## 2026-10-31 — 共享 Skill 状态修复

- 父目录已链接到共享目录时显示“已共享一份内容”，不再报整理冲突；阻止通过该入口移除共享实体。

## 2026-10-31 — Skill 维护中心

- 新增批量查重、文件差异对照和保留版本选择；整理后共享一份实体，其余入口保留链接。
- 新增备份恢复与确认清理、断链移除及平台引用查看；仍有引用的备份禁止清理，文件变化会使旧操作计划失效。

## 2026-10-31 — Skill 共享整理去重

- 相同内容的独立副本可直接整理为共享目录加原位置链接；共享入口反向指向外部目录时，可将实体搬入共享目录。不同内容仍需确认替换，预览后目标变化会阻止执行。

## 2026-10-30 — 修复对话保存到 Prompt Box 失败

- 修复工具搜索加载后运行时抛出 `getNativeTools is not a function`、导致保存中断的问题；共享工具集合刷新时保留执行方法，适用于所有延迟加载工具。

## 2026-10-30 — 技能管理强化

- 「其他平台」技能可以管理了：可删除任意入口（链接只拆链接，真实目录原地保留时间戳备份），新增状态下拉快速找出「在共享目录 / 有重复 / 链接入口 / 独立副本」的技能。
- 详情页新增「所在目录」：点击共享标记即可看到技能在所有工具下的真实路径，逐条标注是链接还是文件，并可单独移除某个入口。
- 「整理」目标改为跨工具公共的 `~/.agents/skills`（唯一目标），整理结果带「共享」标记；不再写入 Molibot 私有目录。
- Git 安装的技能支持「检查更新 / 更新到最新」：对比安装时固定提交与来源仓库，无关提交不误报；本地副本明确提示无法检查更新。
- 卡片操作全部 icon 化：安装、删除、已安装、重复警告与链接状态都是图标加悬浮提示，中英文案核对通过。
- 修复整理目标已有同名副本时按钮永远禁用的问题：现在显示「替换并整理」，替换前双侧内容都保留时间戳备份。
- 修复技能加载慢的问题：读文件预览不再触发全量技能库重扫与全树 hash，打开列表约快 3 倍、打开详情约快 5 倍、预览文件约快 10 倍。

## 2026-10-29 — 从对话快速返回 Agent 首页

- 点击对话顶栏的 Agent 名称即可返回对应首页，支持键盘操作。

## 2026-10-29 — 对话更多操作

- 对话顶栏增加更多菜单，集中搜索、复制会话记录目录、在 Finder 打开目录和删除对话；历史、小程序与文件产物保持快捷入口。

## 2026-10-29 — 聊天最终结果与过程分离

- 修复部分回答明明有内容、回复区却为空的问题。
- 思考、进度和工具记录统一收进上方默认折叠的过程区，回复区显示最终结果；多次工具调用不再打断阅读。展开后按思考与工具交替的真实顺序显示为一条时间线，不再嵌套重复的思考标题。
- 工具后回答需要完整交付，等待审批或停止时不将进度说明冒充结果；切换会话与重载保留相同内容。

## 2026-10-29 — 统一 Skill Manager

- 技能页拆成「Molibot」和「其他平台」：Molibot 全局、Agent 专属和 Molibot 项目按来源分组并可直接筛选；Claude Code、Codex、OpenCode 等外部平台单独成组。
- 新增「整理」：把外部工具里的技能复制成 Molibot 的一份规范副本，并在原位置留下链接（或移除原入口），写入前预检、失败可还原；同一技能不再需要多份拷贝。
- 安装前先看目标路径、写入清单与冲突；替换自动备份，被外部分发引用的技能不能直接删除；链接安装能被 Agent 真实加载。
- 详情页以内容为主：YAML 元信息随 SKILL.md 一起显示，其余信息收成一行 tag 和「详细信息」，Runtime 结论变成标题旁的状态图标；目录改为可展开的真实文件树。
- 保留未安装内置技能的可恢复入口，修正“Molibot 目录里的技能被标成非 Molibot 安装”的归属错误。

## 2026-10-28 — 嵌套工具执行统一复用 Pi Durable

- Codemode 和扩展的嵌套工具调用使用 Pi 官方任务、结果复用与恢复机制，移除重复执行器。
- 补齐嵌套调用的审批、预算、进度、停止与未知结果恢复检查；内部模型操作在工具刷新后继续可用。

## 2026-10-28 — 重做桌面向量模型与决策模型设置页

- 向量模型与决策模型页改为“状态摘要 → 通道/模型列表 → 策略”的阅读层级；Active/当前使用状态、主操作与危险操作分开，新增和编辑进入共享弹窗。
- 向量模型补上空状态引导、通道探测结果和本地服务命令复制；决策模型补上 Auto 模型卡片选择、策略效果预览和供应商选择面板。
- 修复桌面端向量模型请求被 Tauri HTTP scope 拦截（`url not allowed on the configured scope`），补齐本地 scope 后页面可以正常读取和保存通道。

## 2026-10-28 — 修复桌面窄窗标题栏

- 修复窄窗标题偏离正文列、长标题及 Agent／渠道标签与右侧图标重叠的问题；侧栏折叠和文件面板打开时保持布局一致。

## 2026-10-28 — Codemode 复用 Pi 官方工具

- Codemode 使用 Pi 官方工具搜索、会话内存储、执行日志和恢复，删除本地脚本 worker；继续遵循 Molibot 的审批、预算和媒体记账规则。
- 脚本模型接口统一为 Pi 官方格式，审批或中断恢复复用已完成操作。

## 2026-10-27 — 修复内置服务商误归为自建

- Azure 旧配置归入当前内置服务商，保留已有配置。
- 清理已停止支持的 Google Antigravity、Google Gemini CLI 旧条目，避免它们显示为自建服务商。

## 2026-10-28 — 独立的 Embedding Models 页面

- Embedding 从文本 Provider 中解耦：可以保存多条 lane，每条有自己的 Host、API Key、模型和启用状态；记忆只使用当前 Active 的一条。
- 新增 Web `/settings/memory/embeddings` 与 Desktop「助手 → 向量模型」入口，支持新增/编辑/删除、测试连接、快速测试、设为 Active、重新索引和本地服务一键加入。
- 本地 Ollama / LM Studio 作为可选安装：检测到才显示，不安装继续使用远程；本地 lane 失效时自动回退远程。
- 旧 Provider 上的 embedding 配置会一次性迁移为 lane；Provider 页面不再承载向量配置。

## 2026-10-27 — 记忆向量真正可用

- 不再只认当前文本服务商：任意启用的 OpenAI 兼容 Provider 都可以配置 Embedding 模型；文本服务商没有 Embedding 时会自动回退到其他 Provider 并写回探测结果。
- 修复 `/v1/embeddings` 地址推导，兼容 base URL 带或不带 `/v1`、带 `/api` 前缀的 Provider。
- 记忆管理页新增 Embedding 服务商/模型选择、测试连接、重新索引、自动检测和最近错误；全作用域搜索也会使用向量召回。
- 本地 Embedding 作为可选安装：自动检测 Ollama / LM Studio，用户可一键使用本地模型；未安装时继续远程，本地服务不可用时自动回退远程。
- 真实硅基流动 `BAAI/bge-m3` 验收通过；C5/C6/C8 在向量模式下全部通过。

## 2026-10-25 — 修复代理 Provider 下后台记忆抽取失败

- 后台抽取、反思、画像摘要等直连模型调用补齐 session affinity 头；依赖 `x-opencode-session` 的代理 Provider 不再拒绝后台请求。
- `subject` 的 previous/current 等限定词归一化，避免同一事实留下两条 active；旧值仍可从版本链找回。
- 真实 Provider 验收：自然陈述跨会话召回、纠正覆盖、配偶代词召回三条 golden 均通过。

## 2026-10-25 — 记忆中心补上待确认与“忘记”

- Web 记忆页可以确认或忽略对话抽取的候选，并按 subject 分组查看；删除改为“忘记”，后续抽取不会重建同一事实。
- Desktop 记录列表显示 subject，删除同样改为忘记；配偶/代词类事实在无词面重合时仍可通过稳定画像召回。

## 2026-10-25 — 记忆向量改为自动探测

- 记忆向量模型跟随当前文本服务商，无需在记忆设置里单独选择；为空时后台探测常见 Embedding 模型并写回。
- 开启或切换模型后，旧记忆在后台自动回填；探测失败时明确保留词法检索。服务商页可手动覆盖向量模型。

## 2026-10-25 — 记忆工具改为保存 / 召回 / 忘记

- 模型不再面对 11 个记忆动作：保存、召回、忘记拆成三个独立工具，维护动作和内容语料移出对话工具面。
- 保存仍按 subject 覆盖旧值，敏感事实进入待确认；忘记会删除记录并抑制后续抽取，旧的“禁用记忆工具”设置在加载时映射到三个新工具，不会静默恢复写入权限。

## 2026-10-25 — 记忆 v2：自然陈述自动记住，纠正覆盖旧值

- 空闲会话自动抽取并直接提交非敏感事实，不再依赖“记住/记一下”；健康、位置、身份等敏感信息仍只进待确认。
- 同一 subject 只保留最新版本；纠正时复用已有事实槽位，读取端在画像、检索和注入三处收敛，旧值可从版本链找回。
- 新增无需关键词的跨会话召回与纠正覆盖测试；golden C5/C6 已加入但标记为慢速、需真实模型执行。

## 2026-10-25 — 修复微信音频附件上传失败

- 移除手动设置的 `Content-Length`，修复应用内 HTTP 客户端组合导致的 `invalid content-length header`；上传长度由客户端自动计算。
- 新增包含真实全局 dispatcher 的本地上传回归，覆盖普通独立脚本未能复现的应用环境。

## 2026-10-25 — 首页成果阅读与窄窗交互打磨

- 统一成果、决定与执行记录的阅读层级，优化首屏密度和新任务输入区。
- 窄窗顶栏保留完整操作，侧栏展开时隔离背景焦点；中英耗时与核实时间说明更清楚。

## 2026-10-25 — 微信上传错误诊断

- 微信媒体上传日志补充失败阶段、耗时、运行版本和嵌套网络异常，便于区分获取地址、连接及读取响应失败；上传诊断隐藏签名、下载凭证和加密密钥。

## 2026-10-25 — 工作首页突出成果与决定

- 默认 Agent 首页在宽屏并排展示成果与待决定项，窄窗优先显示决定并收起侧栏；增加紧凑执行记录，保留来源入口。
- 权限命令按需展开，服务断连时禁用审批按钮；页面支持中英即时切换和主题适配。

## 2026-10-25 — 微信附件失败不再误报上传成功

- 微信附件发送失败会向工具返回失败状态，避免语音已生成却被误报为已发送；CDN 网络错误包含类别及底层错误码。

## 2026-10-25 — 修复微信媒体上传地址处理

- 微信返回完整上传地址时，音频附件和图片上传不再误报缺少 `upload_param`；SDK 与渠道统一使用服务端签名地址。
- 音频以 MP3 文件附件发送，原生语音气泡支持情况不变。

## 2026-10-24 — 首页交接更可读，打开应用先看交接

- 失败条目改成一句原因（模型鉴权、模型不可用、余额不足、预算耗尽）加最多两行的原始诊断，不再整屏贴 provider 报文。
- 已完成条目默认展示最近 5 条并附交付内容预览，待决定项默认展示前 4 条；停止空标题的“等待处理”，改为会话标题或最后一句加等待类型。
- 重新打开应用落在默认 Agent 的交接；刷新与服务重连仍恢复上次页面。

## 2026-10-23 — 默认 Agent 首页交接

- 默认 Agent 的首页改为交接：先说明你不在时完成了什么、有几件等你决定、接下来会自动做什么，再给出可展开的条目与输入框；其他 Agent 保持开始对话。
- 审批、计划与等待中的运行可以直接在交接里处理，处理完与源会话同步消失；打开首页不会消费事件，离开时才推进窗口；安静日只保留一句结论与输入框。
- 交接只保留最新与上一份；服务不可达时保留上次内容并标注未更新；支持中英、明暗与窄窗口。

## 2026-10-22 — 会话顶栏 Agent 标识与历史入口

- 已有会话标题旁显示所属 Agent 名称并保留渠道来源；顶栏新增历史入口，打开当前 Agent 的全部对话，未归属会话打开未归属历史。可输入的 Web 会话不再显示刷新按钮，外部只读会话的刷新移到底部只读提示旁，外部会话顶栏操作依据外部身份展示，不受本地草稿影响。
- 计划页的实时连接与更新时间提示改用独立语义样式，与列表正文对齐，断线长文案在窄窗口内换行；Agent 顶栏文件与附件入口改用 Reicon Library（Filled），设置入口改用 Tuning3（Duotone），按钮尺寸与操作不变。

## 2026-10-21 — 修复项目活动串入 Agent 与首页输入锁定

- Project 会话不再点亮 Agent 导航、首页或总览的运行状态，也不进入 Agent 活动历史。
- 修复读取会话模型配置期间返回 Agent 首页后无法输入的问题；过期响应不会覆盖当前模型选择。

## 2026-10-21 — Personal Agent 身份解析与删除约束收紧

- 执行身份收敛到一个解析入口：空绑定仍归 Momo，未知 Bot 不再算作默认助手，绑定到已删除助手时直接拒绝；渠道、桌面、定时任务与追溯视图共用同一判断。
- 删除助手改为可恢复的三步：先列出挡路的渠道、定时任务、运行、审批与未完成执行；归档失败时停在“删除中”，重启后可继续重试，不再出现已删除但历史未归档的中间态。
- 外部渠道历史一旦认领就写入归属，重启后保持；认领仍不授予续聊权限。
- 记忆范围不再允许用渠道 Bot 冒充助手身份：没有助手身份的范围不会读写该助手的私有知识。
- 桌面不再从“agent-”开头的伪配置标识反解助手身份，草稿直接携带助手 ID；重启后回到上次停留且仍可执行的助手页面。外部历史没有归属时显示“未分配”。
- 启动时会核对每个会话记录的助手归属是否一致，冲突只记录诊断、不自动改写。

## 2026-10-20 — 桌面思考展示

- 思考时实时展开模型返回的内容，输出回答时自动折叠，可手动展开查看；历史记录沿用相同的思考入口，工具详情单独折叠。
- 修复流式思考及回答在整块事件中丢失开头内容的问题。

## 2026-10-19 — Logo 选择同步 Applications 图标

- 桌面 Logo 选择同步 Finder 中当前应用的图标，退出后保留，应用更新替换后首次启动重新应用已保存的选择。
- 文件图标写入失败时反馈错误并尝试恢复原选择；安装包保留默认品牌图标。需重新构建并安装桌面应用；真实 Finder 窗口验收待完成。

## 2026-10-18 — Room 重启恢复审核可在原房间完成

- 修复 Room 重启后的恢复审核卡片误报审批失效，以及审核期间再次重启丢失恢复资格。人工批准或拒绝均回到原执行；未经批准不重发结果未知的请求。
- 修复测试模式自动启动 Durable 后台执行器导致计划被提前消费、测试无法退出的问题。
- 补充计划与 Room 的隔离原生窗口验收；真实恢复 HTTP 回归连续 5 次通过，根类型检查与构建通过。麦克风实录仍未验收，详见 [#65 复核记录](docs/work/progress/issue-65/validation-2026-10-18.md)。

## 2026-10-18 — 用量归属补齐：Project 与 Mini App 不再落入「未记录 Agent」

- 修复用量页「未记录 Agent」的主要来源：Project 模式会话的全部模型调用（含子代理、扩展流与图片生成）现归属到 `project`，Mini App 的 AI 调用归属到 `miniapp`，Agent 筛选与排行可直接按这两类查看；历史无归属记录保持原样。
- 归属只进用量台账，不影响 Agent 语义身份（记忆、技能路由、工具门禁不变）；定时任务路径本就有归属，未改动。需重启服务加载新构建后生效。

## 2026-10-18 — 桌面服务对孤儿 sidecar 自愈，修复「App 打不开」

- 修复桌面 App 无法打开的根因：上一轮桌面进程被强制结束后，其服务进程成为孤儿并继续持有数据目录租约；新开 App 只在启动时给一次 2 秒握手窗口去收养已有服务，撞上服务卡顿就永久错过，之后每次重挑端口拉新进程、撞租约退出（exit 73），被当作普通崩溃无限重试超过一小时。现在租约冲突会触发重新发现：收养兼容的托管服务，停掉旧版本构建的托管服务后接管，外部服务只上报不触碰；启动收养窗口对仍存活的记录所有者放宽到 15 秒。
- 桌面托管的服务进程新增父进程守望：supervisor 被硬杀后，sidecar 在一个轮询周期内自发优雅退出并释放租约，不再产生长期孤儿（此前同类孤儿曾无人察觉地长期运行）。
- 验证：supervisor 单元测试 26 项（含新增 5 项冲突处置与收养窗口守卫）、守望模块测试 4 项、真实进程端到端（临时数据目录硬杀父进程后 sidecar 约 1 秒自行退出）通过；修复后桌面 App 冷启动恢复、无重启循环，隔离实例下 Usage/Trace 浏览器用例 2/2。

## 2026-10-18 — Trace 调用趋势与 Agent 表现

- Trace 新增模型、普通工具、MCP 调用曲线，支持小时/每日趋势、图例切换和 Agent 筛选联动。
- 优先展示 Agent 运行完成成功率、模型估算费用与缓存命中率，并提供 Agent 对比表。费用显示记录覆盖率，历史缺失保持未知；模型请求结果继续单独展示。

## 2026-10-18 — Desktop 用量与 Trace 更清晰、更快

- 两页改为紧凑指标条、独立主图与对齐列表；模型、Agent、Bot、渠道汇总默认展开，逐条请求与诊断折叠。用量用环图展示缓存构成，Trace 展示请求结果分布；筛选标签与控件同行对齐。
- Trace 按完整日期范围统计，修复最近记录读取上限造成的漏计；模型跨 API 合并排行，Agent 与 Bot 分开统计。
- 减少用量历史文件重复解析和时区汇总开销；刷新失败保留已有数据。两页沿用全部主题的语义 token，支持中英和窄窗。原生窗口专项验收待完成。

## 2026-10-18 — Logo 选择接入桌面原生图标

- Logo 选择同步应用内形象、macOS 运行中的应用图标与菜单栏图标；增加桌面偏好保存、启动恢复及失败反馈。
- 为全部 17 个形象提供系统图标版本，保留原图的透明异形轮廓和完整构图，不添加背景或蒙版，仅做等比缩放；Finder / 安装包图标仍使用默认形象。首次使用需重新选择一次，之后按设备保存。原生系统界面验收待完成。

## 2026-10-18 — Web 并入渠道设置，渠道入口移至助手分组

- 设置导航不再有独立「渠道」分组：「渠道」移入「助手」分组、Agent 下方；「Web Profiles」独立页面删除，Web 作为渠道的一种并入渠道设置页（分组排序 Web 第一），实例编辑器为精简形态（基础信息 + Bot Markdown 文件，无凭据/放行会话/显示通知）。新手引导的 Web Profile 选择与绑定不受影响。需重启服务加载新构建后生效。
- 验证：新增 web 渠道保存/删除回归与浏览器走查（导航位置、精简编辑器裁剪、重启持久化），settings 套件双浏览器 10/10，定向测试与 TypeScript 检查全部通过。

## 2026-10-18 — 渠道 Bot 的显示配置可以在设置页修改

- 设置 → 渠道的实例编辑弹窗新增「显示与通知」分区：工具进度、思考过程、自动 Runlog 通知、渠道通知间隔可按 Bot 单独配置，支持「跟随全局」并显示全局当前值；此前只能通过聊天命令修改。实例列表行在有自定义覆盖时显示标记。顺带修复显示配置清除（null）被误存为具体值的问题。需重启服务加载新构建后生效。
- 验证：新增 9 项回归（含浏览器真实冷路径：新建→覆盖→回读→清除→重启持久化），服务端与浏览器用例连续 5 次通过，settings 套件双浏览器 8/8；TypeScript 检查通过。

## 2026-10-18 — QQ/微信不再在正常回复后追加工具错误详情

- 修复渠道出站守卫漏计主回答送达路径的问题：本轮存在失败工具调用且最终回复经流式主答案或文件投递送出时，缓冲的错误兜底通知（工具输出前 200 字）仍会被追加到回复末尾——QQ 私聊气泡尾部出现「Error: 技能目录清单」即此症状。微信同一套代码同病，一并修复；纯失败无回复的轮次仍按设计补发错误通知。
- 验证：新增 QQ/微信共 5 项渠道出站回归（3 项复现用例修复前失败、2 项边界用例锁定静默轮兜底行为），修复后 12/12 连续 5 次通过；TypeScript 检查与 `pnpm build` 通过，4 处修复点已确认进入新构建 chunk。需重启服务生效。

## 2026-10-18 — 模型报错后继续切换候选，不再把残留文本当答案

- 模型响应报错（401/402 等）时本轮一律按失败处理并切换下一个候选模型；错误不再被非空文本短路成"成功"，执行中途数组重排也不会把历史回复扫进本轮窗口。主备均失败时如实报告失败。
- 验证：新增 7 项回归，修复前全部失败、修复后连续 5 次通过；相关 48 项、Runner 套件 54 项全部通过，TypeScript 检查与 `pnpm build` 通过。需重启服务加载新构建后生效。

## 2026-10-18 — 修复模型失败后重发历史消息

- 修复切换备用模型或恢复执行时，将旧会话回复误当作本轮答案及补充消息发送的问题；主备均失败时报告失败，备用成功时只发送本轮新答案。
- 恢复判定固定于执行绑定，结果读取排除导入历史。验证：84 项直接相关测试通过，三个新增回归连续通过 5 次，受影响 TypeScript 检查通过；包含修复前复现与历史保护故障注入。
- 未重放真实渠道消息或重启当前服务；全量预留 `pnpm verify:feature`。

## 2026-10-18 — 外部会话刷新与语音附件展示

- Agent 首页和外部会话增加刷新按钮；自动更新消息、音频文件索引、最近对话与 Agent 排序，刷新失败时保留内容并显示错误。
- 外部会话正确读取当前工具回执中的语音、图像和视频附件；文件索引过期响应不会覆盖新数据。
- 验证：58 项定向回归连续通过 5 次，10 项相关 UI 守卫通过，定向后端类型检查与桌面 build 通过；桌面检查 0 错误、1 条既有无障碍告警。隔离页面验证刷新、排序、本地音频加载与断线恢复、中英、明暗和窄窗。未更新已安装原生包，真实渠道投递未验证；全量预留 `pnpm verify:feature`。

## 2026-10-18 — 修复持久任务恢复与回复丢失

- 持久任务在租约过期后自动恢复；长任务持续续期，有空闲执行槽时继续处理其他任务，数据库锁竞争不再产生未处理异常。
- 恢复时保留不可幂等外部操作的人工核对，避免并行工具检查点误放行重复操作。
- QQ 流式发送中断后补发完整回复；技能附件预览限制实际读取量，避免大型文件占满内存。

## 2026-10-18 — 修复小米语音 OGG 转码失败

- 修复指定 `.ogg` 文件名时原始音频与转码输出路径相同，导致 ffmpeg 拒绝原地覆盖的问题；转码失败时原始文件也按实际 WAV/MP3 格式命名。
- 验证：TTS 定向测试 25/25 连续通过 5 次；真实 ffmpeg + 本地模拟音频验证通过。定向 TypeScript 检查被 `prompts/profiles.ts` 的 6 个 Markdown 模板导入解析错误阻断，改动文件无诊断。未调用真实 Provider 或渠道；全量回归预留 `pnpm verify:feature`。

## 2026-10-17 — 设置导航重组为 8 个分组

- 设置侧栏不再混用"配的对象 / 能干什么 / 发生过什么"三条分类轴，改为只按"这一页配置的是什么"分组：通用、模型、助手、能力、渠道、数据与历史、安全与权限、系统。
- 会话管理移入「数据与历史」，审批管理与执行与权限合并为「安全与权限」，插件移入「能力」；「工具」改称「能力」、「活动」改称「数据与历史」、「总览」改称「通用」，设置里的「技能」改称「技能检索」（技能目录仍在主侧栏工作区）。
- 新增设置导航守卫用例：每个设置页必须恰好属于一个分组且拥有图标，新增页面漏归组会直接失败。

## 2026-10-17 — QQ 渠道接入富消息类型：语音、审批按钮、C2C 流式、输入中、唤醒消息

- 接入 `@tencent-connect/qqbot-nodejs` 已提供但未使用的消息能力（`package/qqbot` 2.0 → 2.1）：按钮键盘发送 + 交互事件回调（5 秒内 ACK）、C2C 流式消息（打字机）、输入中提示、主动/唤醒消息分路。
- host-bash 审批从纯文本指引升级为内联按钮卡（批准一次/本会话/持久 + 拒绝），点击直接执行审批，链路与 Telegram 渠道对齐（token 校验、会话匹配、失效提示）；键盘发送失败自动降级纯文本。
- 私聊回合回复改为流式打字机（失败如 5 分钟窗口过期自动降级合并发送）；私聊处理期间显示"输入中"；提醒/定时任务等 C2C 主动推送改走唤醒消息（用户互动后 30 天窗口，额度远高于普通主动消息）。
- 语音双向：出站音频文件按 QQ 语音消息发送（原生 wav/mp3/silk 直传，其余 ffmpeg→PCM→silk-wasm 编码，失败降级文件）；入站语音直接使用 QQ 平台转写文本（`asr_refer_text`），不再只显示 "(voice message)" 占位。

## 2026-10-17 — QQ Bot SDK 底座更换为腾讯官方 qqbot-nodejs

- `package/qqbot` 由 fork 官方插件 1.7.1（手写 WS 网关 / token / 富媒体上传协议层）重建为基于 `@tencent-connect/qqbot-nodejs` 1.0.5 的薄适配层（34 个源文件 → 5 个），对齐官方插件 2.0.x 的架构方向；获得上游协议层修复（token 刷新竞态、重连风暴、COS 分片上传、断线原因上报）。
- molipibot 消费面保持不变：`startGateway` onEvent 事件形状、`sendText`/`sendMedia` 签名、被动回复限流降级、目标地址格式全部保留；`channels/qq` 删除无调用方的向后兼容层（`api.ts`、`sdk-adapter.ts`）。
- 会话持久化移至 `~/.molibot/qqbot/<accountId>/session.json`；真实 QQ 连接验收待专项进行。

## 2026-10-17 — Telegram grammY 升级到 1.46.0

- `grammy` 由 1.44.0 升到 1.46.0（`package.json` 范围更新为 `^1.46.0`）：修复长轮询常驻进程 abort handler 随 API 调用缓慢累积导致的内存增长（1.46.0），并跟进 Bot API 10.2/10.3 类型。
- Telegram 渠道 24 个测试全过，`tsc` 与 `vite build` 通过。

## 2026-10-17 — 飞书官方 SDK 升级到 1.76.0

- `@larksuiteoapi/node-sdk` 由 1.68.0 升到 1.76.0（semver 范围内升级，`package.json` 不变）：包含 WS 长连接入站帧错误不再静默丢事件（1.73.3）、中止连接中 socket 的迟到错误处理（1.73.1）与 `EventDispatcher.unregister`（1.74.0）。
- 飞书渠道 69 个测试全过，`tsc` 与 `vite build` 通过；后端已重启并确认 8 个飞书 bot 长连接恢复。

## 2026-10-17 — Pi 运行时升级到 1.3.0

- `@earendil-works/pi-ai`、`pi-agent-core`、`pi-coding-agent`、`pi-durable`、`pi-mcp`、`pi-codemode`、`pi-telemetry` 与 `chord` 由 1.0.0 升到 1.3.0，版本改为精确锁定，`pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 同步更新。
- 适配 pi-durable 1.3 工具结果契约：`ToolExecutionResult.content` 改名 `output`（工具输出与 `afterTool` 覆写两处都改，否则模型看不到工具结果），`ToolTask` 输入补 `kind: "model"`。
- 适配 pi 1.0.3 的 Azure 服务商改名 `azure-openai-responses` → `azure`：历史设置、路由键与环境变量在读取时自动迁移，设置页 Azure 指引与判断同步改名。
- pi 1.2 起 `before_agent_start` 是 `messageType` 联合类型，扩展事件补齐 `messageType: "user"`，避免按官方写法判断的扩展静默失效。

## 2026-10-17 — 计划统一由 Durable 执行器运行，支持跨 Session 接续

- 计划批准后由共享 Durable Execution 执行器以每计划隔离上下文执行，目标 Session 只承接展示与反馈：Session 忙碌不再阻塞计划执行，普通对话也不会串用计划上下文。
- 跨 Session 接续保留原 Agent、Project、输入、版本与已完成结果，原子认领承接 Session；来源 Session 消失后计划仍可读取，输入附件归计划所有。
- 计划工作区新增首次批准（含权限选择与承接会话选择）、完整修订编辑（保身份、已完成只读、返工追加）、自然语言修订草稿、本地草稿保护与版本冲突提示、暂停/取消（区分请求与真实停止）、验收归档；进度改为事件推送 + 快照重读，列表筛选/搜索/分页全部在服务端完成。
- MCP 多页工具发现回归补齐（#63 遗留证据缺口）。

## 2026-10-17 — 应用 Logo 可切换

- 内置 16 张去背景徽章式 logo（512px WebP，单张 <70KB），设置 → 通用 → 外观新增「应用 Logo」棋盘网格切换器，即时生效。
- 侧栏、对话助手头像、设置页脚与 Agent 默认头像统一跟随所选 logo；选择按设备持久保存，冷启动保留。

## 2026-10-16 — Agent 设置保存后停留

- 保存 Agent 设置后保留当前页面与分类，并显示成功提示；点击返回时再离开设置页。

## 2026-10-16 — 技能详情就地展开

- 点击技能卡片就地展开详情：卡片网格展开成竖向列表，右侧同时显示技能内容与完整目录。
- 详情包含 SKILL.md 路径、YAML 元信息、版本与修改时间；目录里的文本文件可直接预览。
- 技能页改为全宽内容区，与自动任务、计划一致。
- 移除原有的居中详情弹窗。

## 2026-10-16 — 技能管理入口合并

- 技能管理统一到外侧技能页面，沿用现有卡片；设置里的 Skills 只保留搜索配置。
- 修正内置技能关联，支持安装、更新和保留备份后覆盖修改；自动备份不再作为技能加载。
- 侧栏技能入口移至计划下方。

## 2026-10-16 — 计划操作与返工

- 计划状态直接点击筛选，详情操作移到上方。返工可取消，未填写完整的任务会阻止继续新增和保存；修复返工保存缺少作者信息导致的失败。

## 2026-10-16 — 工作区顶部信息

- 自动任务和计划补齐顶部说明。小程序数量靠左、管理入口位于同一行右侧。

## 2026-10-15 — 桌面工作区布局统一

- 自动任务和计划采用 320px 固定列表与详情，未选中时显示启动页风格插画；窄窗可返回列表。
- 四页保持独立导航；标题栏操作统一为图标，搜索点击展开、刷新直接显示；分类和数量位于下方，技能筛选直接点击分段按钮。
- 选中态、文字层级和控件适配现有主题，任务启停与最近运行结果分别展示。

## 2026-10-15 — 强制迁移 Agent 数据

- 迁移弹窗新增“强制迁移（跳过异常项）”，统一跳过异常数据并迁移其余内容，避免逐项排错才能启动。
- 异常源文件与运行记录保留备份，完成后可查看跳过原因和备份位置；跳过的任务不再自动恢复，重启后不再重复拦截。

## 2026-10-14 — Feature 验证自动化

- 新增隔离的 Molibot 实例与预设回复模型服务：临时数据目录/HOME、回环模型、环境变量白名单和启动前守卫，测试不碰真实数据与凭据。
- 浏览器 UI 覆盖聊天、审批（含重复点击与切换会话）、Stop（生成/工具/待审批）、请求失败、队列与插话、排队时审批、设置字段 round-trip、会话切换与服务恢复；断言同时看界面、API 状态和磁盘结果。
- `pnpm verify:feature` 按改动自动选择并运行验证，失败保留截图、操作轨迹、日志与模型请求记录；原生 App 测试尚未建设，明确记为未验证。
- P0「生成中刷新接续回复」暂不可用：现有 `reconnect()` 按设计中止孤儿运行，需先做运行态重新订阅的产品决策。

## 2026-10-14

### Fixed: 聊天正文中的本地图片

- Desktop 聊天正文中的生成图片通过受控附件加载，不再把磁盘路径当作页面 URL。加载完成后自动显示。正文图片使用保持原比例的有限尺寸预览，点击可放大查看。

## 2026-10-13 — 修复模型与扩展调用可靠性

- 修复扩展直接等待流结果时提前返回空值的问题。
- 参考图超限时停止下载，并校验内联图片大小。
- 修复不同扩展事件误用同一调用身份导致的结果复用和费用漏记。
- MCP 调用超时后，追加授权不再重发已结束请求。
- 修复原生桌面的共享规则加载和保存，服务重启后保留内容。

## 2026-10-13 — 补齐 Pi 运行能力

- 渠道任务恢复核对可继续原执行，Web 显示专用核对说明。
- MCP OAuth 支持 Web 部署回调及追加授权，桌面授权状态在语言切换和重启后正确刷新。
- Codemode 与扩展模型调用接入原生任务、审批、预算、媒体记录和持久结果，避免恢复时重复请求及用量漏记。
- 扩展命令、取消、嵌套工具进度和显式压缩绑定原会话；拒绝已结束调用的迟到结果。

## 2026-10-12 — Codemode 大图引用可定位；修复大结果丢失

- Codemode 脚本展示超大生成图片时，引用带上可直接打开的工作区相对路径，不再只是「已保存到制品」。
- 修复生成图制品路径指向不存在文件的问题，以及大结果经子进程回传时可能整体丢失的问题。

## 2026-10-12 — 修复 Room 恢复核对续跑

- 修复 Room 执行在「等待核对」批准后续跑失败的问题：恢复执行以同一 id 重新进入 runner 时，执行到运行映射的写入不再撞唯一约束，改为幂等写入。
- 补上恢复核对运行时装线端到端回归：真实 Room + 重启 + 审批，覆盖批准续跑（恰好重发一次、不重复）与拒绝结束两种情况，并验证人工决定前不会自动重发。

## 2026-10-12 — Room 核对接入审批

- Room 执行遇到「重启前结果未知」时的核对改为走统一的审批卡：批准后继续原执行（未知调用按中断结算、不重放），拒绝或过期则结束该执行。

## 2026-10-12 — Codemode 大图不再灌爆上下文

- Codemode 脚本展示生成的图片时，过大的图片不再内联 base64，改为工作区制品引用，避免一次脚本把模型上下文撑爆。

## 2026-10-12 — 等待核对审批文案

- 桌面「等待核对」审批使用专用标题与说明，讲清这是重启前结果未知的外部操作，批准即按已中断处理并继续剩余工作（不重放）。

## 2026-10-11 — Pi 扩展可读真实运行状态并调用嵌套工具

- 通过真实扩展子进程加载的扩展现在能读到真实的当前模型、思考等级、可用模型范围、上下文用量、系统提示与是否空闲/有待处理消息。
- 扩展可通过 `ctx.executeTool()` 嵌套调用工具，且与模型走同一套权限、审批与预算；未知工具或失败以错误结果返回，不会静默成功。
- 扩展可通过 `ctx.modelRegistry` 发现模型并调用分类与图片生成，同样计入权限、预算与用量；凭据与 Provider 注册不对外暴露。
- 扩展可流式调用 chat 模型（`stream`/`streamSimple`/`complete`），事件按序回传、支持取消，超大分片会终止该流。
- 扩展可只读查看当前执行的会话（身份、记录、分支、上下文投影），来自原生日志、只读且不含凭据。
- 扩展可列出可调用的工具（`ctx.tools`）并中止当前运行（`ctx.abort()`）；扩展忽略取消时会被安全终止，不影响服务。
- 扩展可触发压缩（`ctx.compact()`）；事件处理器也能读到真实运行上下文并调用嵌套工具。
- 尚未接线的会话快照、模型注册表、中止/压缩等接口会明确报错，不再静默返回空值或伪造成功。

## 2026-10-11 — MCP OAuth 端到端打通

- 用本地授权服务器与本地 HTTP MCP 服务验证完整 OAuth 链路：登录、PKCE、state/issuer 校验、刷新、追加授权提示、退出与重启。
- 修复授权码交换丢失配置的元数据地址、以及已结束的登录尝试挡住退出/删除的根因；登录成功后当前会话可重新发现工具。
- 桌面设置补齐 OAuth：可选择认证方式并配置元数据地址，查看授权状态并在系统浏览器完成登录、重新授权与退出。
- 重新授权会保留此前已授予的额外权限，不再回退到只请求默认范围。

## 2026-10-11 — 修复 Agent 运行状态归属

- 运行状态跟随实际执行的 Agent，避免其他 Agent 工作时误标 Momo。
- 侧栏状态改为图标；执行中有轻微呼吸动画，支持减少动态效果。

## 2026-10-11 — MCP 执行恢复与超时设置

- 修复 `mcpInvoke` 与内部工具互相等待执行锁，导致会话长时间卡住的问题。
- MCP 可按服务设置单次工具超时，默认 120 秒；Desktop 表单使用秒，Web JSON 使用 `timeoutMs` 毫秒。设置重启后保留，进度通知不会延长超时。

## 2026-10-11 — 修复共享 Agent 规则作用域

- 设置提供真正的共享规则编辑，所有 Agent 都读取，专属规则继续叠加。
- 模型和身份等明确配置优先于共享默认；Momo 的共享规则避免重复注入。

## 2026-10-11 — 设置页布局与阅读层级优化

- 统一导航选中态、标题与表单对齐、设置组间距和说明排版。
- Agent 编辑改用横向分类，头像预设按需展开；窄窗口下拉和开关布局更清楚，保存栏保持固定。

## 2026-10-11 — 整理 Agent 设置入口

- Agent 页面将全局选项放在列表上方；编辑作为设置二级页面，保留最左侧设置导航和明确的返回入口。
- 专属记忆与已授权共享记忆分开展示，机器人列表只显示当前 Agent 的绑定。

## 2026-10-11 — 明确 Agent 机器人绑定

- “消息渠道”改为“绑定的机器人”，仅展示当前 Agent 的绑定，使用明确的绑定与移交操作代替开关。
- 改绑显示原负责人和待保存变更，支持撤销，避免与机器人启用状态混淆。

## 2026-10-11 — Agent 首页输入框精简与会话右键菜单补齐

- Agent 首页输入框不再显示 Agent 选择器：切换 Agent 统一走侧栏列表；会话内仅保留只读 Bot 徽标。
- Agent 首页最近对话、全部对话与搜索浏览的会话行右键菜单恢复为三项：复制 session 路径、从 Finder 打开、删除对话。

## 2026-10-11 — Agent 专属配置与文件卡片

- 全局 Agent 设置与单 Agent 专属技能、记忆范围明确区分，继承技能默认收起。
- 文件与附件采用带缩略图的卡片，按来源和类型分组，组内最新在前，展示渠道和完整时间。

## 2026-10-11 — 普通任务恢复收尾

- 恢复矩阵补齐三个窗口的真实强杀验证：中断在“尚未开始外部操作”“外部操作已发生但结果未提交”“结果已提交但未展示”。已提交的操作重启后只执行一次；结果未知的操作不会自动重跑。
- 结果未知的外部操作现在可在审批卡片中核对：批准后原任务继续（已确认的未知操作按中断处理、不重跑），拒绝则放弃原任务。

## 2026-10-11 — 普通任务恢复补全

- 重启后，被中断的安全读取（读文件、搜索、网页读取等）会自动从原生断点继续，不再一律要求人工核对；写入、命令和外部操作仍会保守地停下。
- 遇到结果未知的外部操作时，原任务会显示为「等待核对」这一独立状态，而不是直接失败，用户可通过停止来清除。

## 2026-10-11 — Codemode 模型 API（部分交付）

- Codemode 脚本可在一次受控执行里发现可用分类与图片模型、调用分类、生成图片并用 `image()` 直接展示，组合工具与模型工作。
- 脚本中的模型调用使用用户已有 Provider 凭据，受权限、预算与用量合计约束；Plan 或只读下不可用。

## 2026-10-11 — MCP OAuth 授权（部分交付）

- MCP 服务器可显式选择手动 headers 或 OAuth；选择 OAuth 后在设置页完成登录、重新授权与退出，过期令牌自动刷新，追加授权保留已授予的权限。
- OAuth 凭据按服务器身份隔离存入本机受保护文件，同一 URL 的不同配置可使用不同账号；退出与删除服务器只影响该服务器自身的授权。

## 2026-10-11 — 普通任务重启后按原生断点恢复（部分交付）

- 服务重启不再只恢复带 Deferred handle 的任务：普通任务、内部子任务在原生 `prepare`/`retry`/`poll`/`tools` 等安全断点会继续，保留原 Session、Agent、Project、渠道发送目标与原预算，不重发原用户输入。
- 中断的模型请求和不可安全重放的外部写操作不再被笼统重发：检查到未提交的远端请求或外部操作时明确暂停并说明原因，避免重复发送或重复扣费。
- 重启后重新投影已提交答案时不再向对话二次追加，同一结果只显示一次。

## 2026-10-11 — 全局配置文件迁入 agents/default

- 全局 profile 层（AGENTS.md、SOUL.md、IDENTITY.md、USER.md、TOOLS.md、BOOTSTRAP.md）统一存放于 `~/.molibot/agents/default/`，数据目录根下不再散落 profile 文件；Momo 作为全局默认身份，其 Agent 目录即全局基线，所有 Agent 缺省回退到这里。
- Agent 设置页编辑 Momo 的角色与规则即编辑全局共享规则，所见即所得；旧安装若在数据根有这些文件，需手动移入 `agents/default/`。

## 2026-10-11 — Agent 侧栏排序

- Agent 按最新对话时间排序，时间相同时按名称排序，修复编辑配置后列表顺序改变；默认 Agent（Momo）固定置顶，不参与时间排序。
- Agent 列表行不再显示「待命中」占位状态，仅保留工作中/已完成/失败/已停用等需要关注的状态。

## 2026-10-11 — 侧栏目录统一

- Agent、Agent Team、项目统一展开交互和滚动区域，一级标题支持吸顶，上方快捷入口保持固定。
- 吸顶标题不再绘制纯色底，改用背景模糊遮罩滚动内容，在半透明侧边栏材质的主题下不再出现突兀的底色卡片。

## 2026-10-11 — Agent 文件入口与右键菜单

- Agent 首页 header 新增文件入口，集中预览生成文件与上传附件，并返回来源对话。
- 左侧 Agent 右键菜单新增全部对话、文件与附件、设置。

## 2026-10-11 — Agent 对话列表

最近与全部对话移除独立来源列，渠道图标放在标题左侧，时间统一右对齐。

## 未发布 — MCP 底层改用 Pi 客户端（2026-10-11）

- MCP 连接与结果转换改用 Pi 的独立 MCP 实现，删除自维护的官方 SDK 接入与重复内容解析；MCP 设置、会话工具入口、权限审批、撤销、停止与恢复行为不变。
- MCP 服务器声明的注解进入权限分类，未声明注解不会被当作只读。

## 2026-10-11 — Agent 头像选择与角色配置

- 头像改为内置图案选择或本地上传，无需填写地址；图片保存在 workspace。
- 角色文件集中到“角色与规则”，说明身份、表达风格与协作规则的区别。

## 2026-10-11 — Agent 首页状态头像

- 圆形头像填满裁切；运行状态合并为头像角标，点击头像进入总览。

## 2026-10-11 — 隐藏空历史入口

未归属对话为空时，Desktop Agent 侧栏隐藏“未归属历史”；认领或删除后同步更新。

## 2026-10-11 — Desktop Agent 入口统一

Agent 与对话入口合并为一个分组，包含动画总览和各 Agent 首页。列表与首页显示共享运行状态，动画点击可直接开始对话，服务断连时清除过期状态。

## 未发布 — 房间设置（2026-10-11）

- 房间新增设置图标与独立设置页，可编辑名称、成员和协作方式。
- 修复侧栏“编辑成员”被房间导航覆盖而无法打开的问题。

## 未发布 — Agent 列表管理（2026-10-11）

- Agent 侧栏只显示身份入口；主区域的最近与全部列表支持右键删除，全部列表支持多选批量删除到回收站。
- 房间首页移除重复新对话按钮，会话顶栏使用图标；房间编辑与删除移至侧栏右键菜单。

## 未发布 — Agent 房间首页（2026-10-11）

- 房间与 Agent 复用首页、输入区和历史列表行；首页提供最近对话、新对话和全部历史入口，替代顶部会话下拉。

## 2026-10-11 — Agent 图标按钮主题适配

- Agent 设置与首页历史按钮随主题切换控件外观。

## 2026-10-11 — Agent settings

- 2026-10-11：Agent 设置改为主页主内容区内的二级页面，保留应用主侧栏；通用 Settings 入口保留通用导航。两个入口复用表单，窄容器分类横向排列，返回/保存回到入口。

- 2026-10-11：Agent“记忆与知识”接入现有记忆记录与独立归属检索，保留共享授权；移除 KNOWLEDGE.md 编辑与提示词注入。全局记忆后端、候选审核及维护保留在通用记忆中心。

- Added a dedicated six-section Agent settings page with a fixed save bar and an entry from the Agent homepage.
- Agents can independently select skills and direct tools, use shared personal memory, maintain knowledge, and bind existing bots or Web Profiles. Shared providers, connections and accounts remain in general settings.
- Agent settings survive restart; binding edits preserve credentials and channel policies.

## 未发布（2026-10-11）

- Agent 首页放大并上移头像，名称与简介居中排列；所有 Agent 未设置头像时统一使用 Molibot logo。

- 新对话页居中呈现头像、Agent 名称、提示与输入区，推荐紧接输入框下方，Agent 设置移至窗口 Header。

- 新对话页突出居中的输入框，推荐与最近对话缩为辅助内容，已有会话保持原聊天布局。

- Agent 首页最近对话与完整历史复用同一列表行组件，统一布局、来源信息和交互。

- Desktop 启动顶栏显示服务加载状态，等待初始页面恢复；失效恢复目标回到默认 Momo 首页。

- Agent 历史页先筛选和分页再生成预览，避免重复解析全部会话；统一顶部控件高度。

- Agent 历史来源列恢复使用 Session 侧栏的渠道 Logo。

- Agent 历史页采用标题、来源、更新时间三列布局与来源下拉筛选，窄窗口自动改为两行。

- Agent 的“查看全部”进入独立历史页面，搜索与分页限定当前 Agent，支持返回首页。

- Agent 首页增加集中身份介绍、快捷任务卡片和带预览的最近对话列表；顶部显示 Agent 名称，输入区保留在底部。

- 修复渠道会话切换时侧栏高亮停在旧会话的问题；已打开的历史即时展示缓存，连续切换不会被旧请求覆盖。

- 修复已完成迁移后，新建会话并重启又要求迁移的问题；搜索历史记录不再误拦迁移，旧目录可继续保留。

- 修复迁移后打开渠道会话时，文件列表重复解析迁移清单而阻塞服务、导致加载缓慢的问题。

- 迁移弹窗在服务重连后接续真实进度，禁止重复提交；批量保存迁移检查点，减少大量文件迁移时的重复清单写入。

- 修复大量历史文件迁移时，进度轮询反复全量扫描导致复制进度停滞。

- 修复旧 processing 媒体记录误拦会话迁移；引用冲突现在显示具体数据库、表名和状态。

## 未发布（2026-10-10）

- 修复同名 `default` 的旧历史记录误拦会话迁移；缺少归属的历史保留原值，可恢复任务仍需解决引用歧义。

- 修复迁移弹窗中 Agent 选择器与排除按钮错位，统一操作组对齐并适配窄窗口。

- 修复缺失 Bot 无法选择不迁移：其他格式数据库和历史执行日志不再被误判为未完成任务。

- Desktop 启动等待画面改为动态 Agent City 微缩城市，保留服务状态与故障恢复入口。

- 修复迁移弹窗关闭后误显示服务启动中，提供可见处理入口；服务就绪后才检查迁移，不可忽略的数据不显示忽略按钮。

- 缺失 Bot 的旧数据可选择不迁移，再迁移其余数据；无需修改文件，原文件保留，确认后记住选择。

- 迁移弹窗支持直接为缺失 Bot 的历史数据选择目标 Agent，解决归属后可确认迁移，无需手工编辑文件。
- 修复迁移弹窗长内容遮挡操作按钮，统一桌面主题与信息层级，操作底栏保持可见。
- 迁移弹窗明确说明旧 Bot 已不在当前配置中导致归属无法解析，并合并相关文件报错。
- 会话迁移自动跳过 scratch 中可重建的依赖与缓存，并支持忽略单项资源冲突后迁移其余数据；选择在确认时保存，原文件保留。

- 普通会话与资源统一按 Agent 存储，历史会话固定执行身份；Desktop 提供启动检测、确认迁移、冲突与重试。迁移保留原文件，完成前暂停运行与自动任务。

- 渠道与 Web Profile 的全局执行身份统一为 Momo（`default`），历史空绑定自动补齐，设置页默认选择明确的 Agent。
- 恢复 Agent 侧栏 Session 的右键菜单，保留复制路径、Finder 打开、重命名和删除确认。
- Desktop 普通对话改为 Agent 导航，提供首页、完整历史、独立草稿和页面恢复。
- 普通会话固定执行 Agent，统一模型优先级、私有记忆授权、启用与删除约束，外部历史保持只读。
- 历史普通会话在确认迁移时按原来源和已有归属关联，保留聊天记录。
- Agent 管理新增头像、可见性、默认 Agent 和 owner 记忆共享选项。

## v2.9.63（2026-10-08）

桌面端版本：0.9.63。

- 构建流程移除全项目 TypeScript 检查，避免桌面发布在该步骤耗尽 Node.js 堆内存；类型检查仍可通过 `check` 单独运行。
- 子代理支持结构化交接（目标、已知资料、缺失信息、约束、交付物、完成标准），减少重复探索；单任务委派同样生效。
- 共享运行时按“工具身份 + 参数 + 源版本”复用未变化的只读结果并跳过重复读取；写入/编辑自动失效，失败与读取期间版本变化不缓存，支持显式刷新。
- 对话运行时优先显示简短阶段说明、当前步骤与耗时，工具日志默认折叠；修复中断运行的进度报告，并用运行摘要校正历史回合错位。
- 模型输出上限可配置，截断的生成可恢复续写；明确多目标任务不再静默降级为普通单任务运行。
- Durable 恢复逐项验证工作项后再接受；运行异常结束时保留进度与已返回结果，说明停止位置。
- 桌面窗口合并为单一全局 Header 与三栏布局，内容浮层共享同一悬浮阴影；侧栏统一为图标网格并支持折叠。
- 子代理改用失败重试预算，正常轮次不再被轮数截断；MCP 单次工具请求两分钟超时，新增“停止当前任务”并保留排队消息。
- 修复桌面自动重连误停后台长任务、旧请求断连误停同会话后续运行；飞书与 Telegram 新建会话只展示常用菜单入口。
- Agent 与子代理增加资料复用及阶段说明指引；Agent 工具测试改用临时数据目录，不再与真实服务租约冲突。

验证边界：真实外部 Provider 与渠道验收仍待完成；桌面端检查本轮未执行。已通过的类型检查与 Agent 工具回归不代表这些项目已完成验证。

## 2026-10-08

- 修复只读缓存对外部文件修改及空白文件名的判断，支持显式刷新；单任务委派也能传递结构化交接。

- 修复原生委派测试与真实服务租约冲突：测试改用临时数据目录，不再读写真实数据目录。

- 子代理支持结构化交接（目标、已知资料、缺失信息、约束、交付物、完成标准），减少重复探索。
- 共享运行时按“工具身份 + 参数 + 源版本”复用未变化的只读结果并跳过重复读取；写入/编辑自动失效，失败不缓存。
- 对话运行时优先显示简短阶段说明、当前步骤与耗时，工具日志默认折叠；移除内部诊断进度，稳定更新子代理任务状态。
- Agent 与子代理增加资料复用及阶段说明指引，减少重复读取和抓取。

## 2026-10-07

- 修复桌面自动重连误停后台长任务，以及旧请求断连误停同会话后续运行；取消日志记录来源。

- 自动长任务判断改用所选决策模型，移除正文关键词误判；修复桌面长任务卡片单行溢出，保留换行并适配窄屏。

- 强化 Mini App 工具发现：应用检查返回可用工具及调用指引，精确工具搜索明确报告未匹配项，减少反复检查应用却未保存记录的情况。

- 桌面侧栏统一为一条图标网格：「对话 / 项目 / Agent Team」分区头带上与主导航同列的图标并与上方项左对齐（并移除主题对分区头的额外水平缩进）；分区头再次点击即折叠；Agent 房间更名为 Agent Team 并补上图标；项目改为 Filled `Package`、自动任务改为 Filled `SendClock`、计划改为 Filled `Bulb2`。

- 修复无最终答复的历史回合导致后续输入、回答和时间错位；保留纯工具过程，并用运行摘要校正异常状态和结果显示。

- Agent 监控或执行异常结束时保留进度和已返回结果，说明停止位置及待确认事项；长等待前先报告成果，避免把本地监控超时误报为远端任务失败。

- 桌面 Chat 顶部与侧栏共用窗口材质，统一主题配色与透明度；聊天、项目、房间和工作区使用内嵌内容容器，右侧面板与它拼接，容器圆角跟随主题。

- 桌面窗口改为单一全局 Header：原生红绿灯、侧栏切换、会话搜索／新对话与当前页面／会话标题及操作合并到同一顶部栏；聊天、项目、房间和全部工作区页面共用这条 Header，正文不再重复标题栏。

- 桌面窗口按三栏收紧：全局 Header 覆盖「侧栏 + 对话」两列，侧栏展开时标题左缘对齐对话内容左缘；打开的文件／小程序 Inspector 是独立全高第三列、其 header 与全局 Header 同处一条透明背景带；对话与 Inspector 内容通过一个等尺寸 frame overlay 共享同一悬浮阴影，读起来是一整块浮在「Header + 侧栏」之上的整体，只有面板自己的浅色左分割线。所有主题下 header 与侧栏统一材质：删除主题给窗口 header 区（27 个文件）和文件／小程序面板 header（26 个文件）的独立背景／边框／阴影。

- 子 Agent 改用模型失败重试预算，正常轮次不再在第 12 轮停止。子任务失败交回主 Agent 并显示真实失败状态；主模型无结论时输出进度、停止原因和未完成说明。

- 飞书与 Telegram 新建会话后只展示常用菜单入口，历史会话按需查看；运行中的菜单和状态卡直接提供“停止并继续队列”与“停止并清空”。

- MCP 单次工具请求两分钟超时；新增 `/stop current` 和“停止并继续队列”，取消当前任务后保留并继续排队消息。`/stop` 仍停止并清空队列。

- 修复 Agnes 视频已完成却因结果地址解析错误显示失败的问题。视频状态查询异常不再标记为生成失败，后续查询可以重试。

## v2.9.62（2026-10-05）

桌面端版本：0.9.62。

- Agent 房间支持新建和切换多次会话，聊天、成员上下文、草稿与模型选择按会话隔离；旧房间升级前备份，保留原聊天和上下文。会话事件只同步对应记录。
- 共享 Agent 执行接入 Pi 原生持久化任务和 Codemode；审批继续原任务，子任务共享取消与执行保护。修复父子工具争用执行锁的死锁，并加强停止、权限校验与 Durable 恢复保护。
- 主 Agent 失败重试与子任务模型轮次分别计数和持久化；正常模型轮次不消耗失败重试预算。原生工具在审批前校验参数。
- 桌面设置增加系统页，支持运行时区、Agent 预算、浏览器超时与跨渠道显示配置，保存仅更新修改字段。
- 增加可选 Pi 图片生成，复用 Provider 凭证，支持多图与伴随文本；Pi 图片用量纳入统一统计，删除历史仍保留计费事实。
- 桌面侧栏支持折叠图标栏与列表浮层，房间入口移入侧栏；欢迎页、项目运行状态、主题按钮及设置图标统一更新。

验证边界：真实外部 Provider 与渠道验收仍待完成；Web Svelte 检查仍存在页面与依赖声明错误。已通过的服务端构建与 Desktop 检查不代表这些项目已完成验证。

### Fixed: Validate native tool arguments before approval（2026-10-04）

- Agent 房间支持新建和切换多次会话，保留团队配置并隔离聊天、成员上下文和草稿；旧聊天先备份，再保留为第一条会话。

- 项目会话列表显示与对话列表一致的运行动画及状态标识。

原生工具准备恢复参数校验，避免无效输入先弹出审批、批准后才失败。权限限制保持不变。

### Fixed: Bash optional approval parameters（2026-10-04）

普通 Bash 可显式省略审批（null）；空审批理由在工具输入校验阶段拒绝，避免普通脚本因空审批对象而阻塞。

## 2026-10-04

- 模型失败重试与子任务模型轮次分别计数、持久化并报告耗尽原因；房间会话事件仅同步对应会话记录，恢复时保留全量同步。

- 修复 subagent 与子工具争用同一执行锁的死锁；等待锁的任务可及时取消，实际操作仍保留权限校验和串行保护。

- 桌面设置新增系统页，可调整运行时区、Agent 预算、浏览器超时和跨渠道显示；保存只更新修改字段。

- 修复主 Agent 将正常模型轮次计入失败重试预算的问题；默认允许失败后最多重试 6 次，正常多步任务不再在第 6 次请求后被截断。

- Agent 房间在成员停用或删除后仍可打开，文本提及只解析当前房间成员；只读讨论可正常使用 Codemode。
- 图片用量查询减少数据库读取；图片格式与扩展名保持一致，多图发送失败会报告已上传数量。Pi 图片配置明确复用 Provider 凭证。
- 录音结束时使用当前会话接收文件；房间导航统一处理浏览器与外部记录。Durable 恢复不再因同一操作的重复 intent 额外转人工核对。

- 修复共享 Button 的 variant 未映射到 `.primary-button`/`.secondary-button`，项目设置等对话框的按钮恢复应用主题；设置入口图标改为 Filled `Settings2`，小程序图标改为 `Widget2` duotone；设置导航按入口定制字形（审批管理/系统 Filled，服务日志/运行环境/Trace duotone）。
- Agent 房间列表移入左侧栏（折叠态为图标栏浮层），点击「对话 / 项目 / 房间」分区标题会把右侧内容切回上一次的对话、项目会话或房间。
- 本地 Chat 与项目新会话欢迎页统一为同一套快速开始卡片（拆解目标 / 分析问题 / 整理材料），卡片重设计为强调色图标卡片；侧栏自动任务图标更新。
- 折叠侧栏保留 48px 图标栏，对话/项目在图标栏旁按需展开列表浮层（复用展开态同一列表组件）；自动任务、技能、Agent、Agent 房间、计划、小程序点击后直接打开现有面板。
- 共享 Agent 执行接入 Pi 原生持久化任务，审批继续原任务，子任务共享预算与取消。异步模型响应重启后查询原请求，避免重复提交；未知提交、权限撤销和已停止任务拒绝自动恢复。真实外部 Provider 与渠道验收仍待验证。

### Fixed: Durable step budgets and usage receipts（2026-10-03）


Step tool and model-attempt budgets persist across retries and approval resume without changing their original limits. Usage records carrying a response identity are counted once across reopen and reject conflicting facts. Pi production kernel replacement remains in progress.

### Fixed: Stop while posting an approval（2026-10-03）

Stopping during approval notification or authorization consumption expires the unexecuted decision instead of leaving the task resumable.

### Fixed: Stop before approved process startup（2026-10-03）

Stopping an approved Host Bash operation during environment preparation prevents the process from starting.

### Fixed: Host Bash approval identity and cancellation（2026-10-03）

Approval by ID validates its scope and Session. Stable tool calls reuse their original approval; cancelled prepared operations expire without starting a process. Explicit approvals are prepared before execution and claimed only when execution begins.

### Fixed: Stop queued tool operations（2026-10-03）

Tools recheck cancellation and authority after acquiring their execution slot and before starting their handler. Stopping a queued write prevents it from running even when its handler ignores cancellation.

### Added: Pi Codemode（2026-10-03）

Agents can combine existing tools in isolated scripts and return selected results. Each nested operation retains permissions, approvals, budgets and audit receipts. Cancellation preserves partial output; approval continuation plans remaining operations without replaying completed writes.

### Added: Optional Pi image generation（2026-10-03）

Image settings use Pi image models and existing Provider credentials. Multiple outputs and companion text remain available for preview, download and channel delivery. Image estimates enter unified usage reporting; unknown prices stay explicit, and cancellation or history deletion preserves billing facts. Native Desktop cold startup and service recovery are verified; live Provider acceptance remains pending.

### Fixed: Multi-agent discussion execution（2026-10-03）

Mentioning multiple Room members now requests independent read-only answers instead of automatically proposing plans. Model previews follow backend routing, and persisted failed or interrupted replies display their actual execution state and useful error notices.


### Fixed: Room mention delivery and model context（2026-10-02）

Room requests carry the members selected by typed mentions. Each recipient receives its own author identity and the resolved recipient list as temporary runtime context, so mentions are understood as Room routing. Cold startup and reconnect preserve Room navigation.

### Fixed: Room mentions and shared Chat presentation（2026-10-02）

Agent Room messages now route `@name` and `@id` to the named members, including multi-member discussions. Rooms reuse Chat headers, transcript, live tool process, attachment rendering, composer and approval cards. Management actions use the shared overflow menu. Initial load failures and missed event heartbeats reconnect automatically.

### Fixed: Durable recovery checks every operation（2026-10-02）

An earlier non-idempotent operation now blocks automatic whole-step replay even when the last operation is safe. A single external-state probe cannot mark a multi-operation step completed; these cases require an explicit recovery review.

### Improved: Shared Agent Room composer（2026-10-02）

Agent Rooms now use the ordinary chat input component, including model/Thinking controls, attachment previews and recording controls. Member selection and reply context sit inside the composer. Explicit model and Thinking choices reach the execution request and persist for retries; the default keeps each member’s configured model.

### Improved: Agent Room setup（2026-10-02）

Room creation and member editing now group room details, an avatar-based team picker and collaboration settings. Selected members and save progress appear in a fixed footer; content scrolls inside the panel. Room headers support native window dragging, and the sidebar entry now follows Agent with a conversation icon. The layout supports Chinese/English, light/dark themes and a single-column picker at narrow widths.

### Fixed: Strict TypeScript checking（2026-10-02）

Root TypeScript checking passes after correcting SDK declarations, runtime dependencies, stale routes and test fixtures. Shared UI variants retain their existing styles and markup. Media test endpoints reject invalid engine/provider selections before generation. Run `corepack pnpm check` for the root check; production builds also run it before bundling.

Related regressions and production build pass. Web's full Svelte check still reports existing page and dependency declaration errors; Desktop's check has no errors and one existing warning.

### Fixed: Room quotes and recovery submissions（2026-10-02）

Room submissions reject explicit quotes that cannot fit the shared context budget instead of silently omitting them. Recovery and retry submission IDs persist across restarts; repeated requests return the original result, and conflicting requests are rejected.

### Added: Desktop Agent Rooms（2026-10-02）

Desktop can create regular or Project rooms with independent Agent identities and contexts, a shared attributed transcript, directed replies and restricted parallel discussion. Room-local write scheduling, approvals, cancellation and explicit restart recovery preserve execution evidence. See the [Room guide](docs/guides/agent-rooms.md); native Desktop acceptance remains pending.

### Changed: Pi runtime 1.0（2026-10-02）

Upgraded the three Pi runtime packages to 1.0.0. Requests retain system instructions and tool declarations under the new transcript API; approval suspension uses the new turn hook. ChatGPT OAuth receives a persistent installation identity, and Jev Auto decisions use Pi's classifier API. Existing model and OAuth catalogs pick up upstream additions.

Focused regressions, production build, Desktop typecheck and isolated runtime initialization pass. Live account authorization and paid model calls remain unverified; root TypeScript checking passes after the same-day follow-up fixes. See [integration assessment](docs/reviews/pi-1.0-upgrade-assessment.md) for feature coverage and exclusions.

### Fixed: Adaptive Thinking admission, cancellation and credential handling（2026-10-01）

Auto snapshots policy and decision destinations before queued execution. Stop and the decision deadline settle promptly even when a provider ignores cancellation; explicit retries receive a new decision while internal recovery reuses the existing one. Invalid confidence and missing follow-up context fall back safely. Jev errors no longer expose upstream payloads, and Web settings save credentials through the current per-connection API.

Decision records retain original rubric/context metadata and available usage/cost. A versioned paired outcome evaluator is available; live quality and savings remain unproven, so Auto stays opt-in. Related regressions, Desktop tests and server build pass. The full backend suite has six failures outside these regressions; existing global typecheck errors and one Desktop accessibility warning remain, detailed in `prd.md`.

## Archive Index / 归档索引
- [2026 Q2 Archive (Apr - Jun)](docs/archive/changelog-2026-Q2.md)
- [2026 Q1 Archive (Feb - Mar)](docs/archive/changelog-2026-Q1.md)
- [2026 Q3 Archive (Jul - Sep)](docs/archive/changelog-2026-Q3.md)

### Improved: 长命令实时进度（2026-10-07）

桌面聊天在命令执行期间显示最近输出和耗时，方便查看 GitHub Actions 等监控任务的当前步骤。长命令完成后保留独立条目，避免被普通命令摘要隐藏。
