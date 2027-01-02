## 2027-01-02 — 侧栏 MOMO 入口换用巴哥人格徽标

桌面侧栏的 MOMO 入口不再显示通用 `Compass` 图标，改为 `apps/desktop/src/lib/superMomo/MomoMark.svelte` 的巴哥犬人格徽标：24×24 viewBox、纯平涂色，浅褐色圆脸（`#F1C58E`）、深色折耳（`#3A2720`）、眉褶（`#9A623F`）、深色口鼻（`#79513C`）与鼻头/大黑眼（`#241814`），沿用默认 MOMO 巴哥头像的毛色与特征。徽标在展开侧栏中渲染为 18px，折叠图标栏中为 16px，展开/折叠与激活态共用同一图形；它是侧栏唯一固定配色的导航标记，其余导航图标继续通过 `currentColor` 继承主题色。

证据：桌面 `chat-ui.test.mjs` 360 项通过；桌面 `svelte-check`（4281 文件 0 错误 0 警告）通过；离屏预览核对 64/32/18/16px 及明暗/蓝色激活底色下的清晰度。边界：真实 Tauri 窗口与隔离实例冷启动视觉走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件未验证；未重启运行中的服务，桌面端需重新构建后生效。

## 2027-01-02 — 关注摘要迁入 MOMO 右侧设置与超级入口 Header 对齐

关注摘要设置从全局「设置 → 助手 → 关注摘要」移入 MOMO 超级入口右侧「设置」抽屉：抽屉顶部用共享 `SettingsTabs` 在「Agent 分流」与「关注摘要」之间切换，关注摘要页签保留原有分组行控件、来源卡片与底部固定保存栏，支持草稿、撤销、未保存提醒与保存后通知；全局设置导航移除关注摘要页（旧深链接回退通用页）。修复桌面加载关注摘要设置报 `url not allowed on the configured scope` 的根因：Tauri HTTP scope 补齐 `http://127.0.0.1:*/api/settings/attention-digest` 与 `http://localhost:*/api/settings/attention-digest`，并新增对应的 scope 守卫测试。

超级入口顶部 Header（`.super-momo-actions`）高度与右侧设置抽屉 Header（`.super-momo-drawer-head`）及普通 Agent 会话身份栏统一为 `--session-head-h`（52px），对话流顶部留白同步从 36px 调整为 48px，保持悬浮头像下缘与正文起点不变。

证据：桌面 `attention-digest-settings.test.mjs`、`http-scope.test.mjs`、`settings-navigation.test.mjs`、`super-momo-composer.test.mjs`、`api-transport-guard.test.mjs` 共 30 项与 `chat-ui.test.mjs` 359 项通过；桌面 `svelte-check`（4280 文件 0 错误 0 警告）通过。边界：Tauri 能力与前端改动需重新构建桌面端并重启后生效（本环境无法访问外部 cargo target 卷，Rust 重建未执行）；未做隔离实例浏览器走查与原生套件，未跑完整 Playwright UI 与 `pnpm verify:feature`；未重启运行中的服务。

## 2027-01-02 — 共享对话框开关化与 MOMO 图片/文件/语音输入

桌面 Chat、Project Chat、Room 与 MOMO 共用同一套 `ChatInputArea` / `ChatComposerShell` 对话框组件；模型选择、权限模式、附件、录音通过 `showModelMenu`、`showPermissionSelector`、`showFileTool`、`showRecordingTool` 开关控制，MOMO 只关闭模型选择与权限模式，附件与录音保持默认开启，不再维护独立输入框。附件选择、粘贴、拖放、长文本粘贴与图片压缩统一由共享对话框处理，待发送音频预览由 `PendingFilesBar` 自行维护；语音录制抽取到共享 `composerRecorder.ts`（Tauri 原生录制与浏览器 `MediaRecorder` 双路径），由共享对话框统一持有并清理，Chat、Project Chat 与 Room 中各自复制的录制逻辑已移除。

MOMO 现在支持添加图片与文件：`submitSuperMomo` 在有附件时以 multipart 提交，服务端 `/api/super-momo` 将上传暂存到临时目录并生成附件引用与 `InboundMedia`（图片生成 `imageContents`），执行器在 App 作用域同样携带媒体与附件进入目标会话，请求结束后清理暂存目录；发送成功后 MOMO 对话气泡展示附件名称标签。

证据：桌面对话框结构测试 `chat-ui.test.mjs` + `super-momo-composer.test.mjs` 370 项通过；SuperMomo `service.test.ts` + `store.test.ts` 75 项通过（含 multipart 附件提交、App 作用域媒体传递与暂存目录清理）；`dispatch.integration.test.ts` 3 项通过（真实执行器在 App 作用域读取附件进入模型请求）；隔离实例 WebKit `tests/ui/super-momo-transcript.spec.ts` 3 项通过（含 MOMO 上传图片、气泡附件标签、附件进入模型请求、录音入口可见与模型选择隐藏）；根 `pnpm check` 通过，桌面 `svelte-check`（4280 文件 0 错误 0 警告）通过。边界：真实 Tauri 原生录音、真实多主题/暗色视觉走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件未验证；未重启运行中的服务。

## 2027-01-02 — MOMO 路由验收夹具、早期反馈与渠道投递加固

桌面路由模拟器改按 `route_target` 结构化决策请求识别调用，桌面 6 个 MOMO 隔离 WebKit spec（独立任务并行、技术问题可跳过项目、长等待可停止、审批按需打开、首次引导后查询进度、延迟首答、转录对齐、路由设置）共 8 项在新建构建上全部通过；路由在无活跃任务时提供通用 `status` 查询，低置信 Project 歧义提供默认 Agent 继续且不显示项目按钮，普通语义澄清仍只给焦点会话选项。

长任务反馈：收到可公开的只读工具结果后即时展示简短发现，有公开动作时说明正在查什么，完全沉默时保持平台弱状态并记录 `timings.noUsefulFeedbackAt`，首次实质内容（发现、摘要或正文）记录 `timings.firstUsefulAt`；主任务工具与验证不变。微信按 2 条消息预算接收带“阶段性摘要：”的独立发现消息并另收完整“正式答案：”，飞书/Telegram 继续按请求原地编辑；并行请求互不串线。飞书 outbox 接入错误分类（限流/可重试/永久/结果未知），限流遵循 `Retry-After`，未知结果不盲目重发，分块中途失败不整条重发；请求记录生成完毕到渠道确认的分段耗时。

回复风格：`naturalReply` 清理回复开头、后续段落开头、Markdown 标题与加粗/下划线加粗形式的结论/总结标签，保留原文引用、代码块、用户明确禁止与格式要求；内置价值投资研究员模板移除“先给结论”并升版，新增内置提示词守卫。执行模型基准显示默认 DeepSeek V4.1 Flash 在 6 任务×3 模型对比中唯一全通过且完成最快，暂不按任务分配不同执行模型。真实 JEV 六场景 17 轮通过 2/6 案例、8/17 轮（智元、珠海坐船通过；投研与工程类多为预期目标过窄或低置信回退），长上下文 27 轮两次 25/27、20/27，均正确跨 Agent 回到旅行会话；决策首选故障切换、全部失败保留焦点、不可用目标不替换，以及 Agent/Project 档案生成、缓存、刷新和失败保留旧档案经真实链路验证。

证据：合并定向测试 236 项 + 飞书 30 项通过，根 `pnpm check` 与 `pnpm build`（`builtAt=2027-01-02T03:26:32Z`）通过；桌面 WebKit 8 项通过；离线路由用例 37/37 案例 100/100 轮及长上下文 27/27 通过。边界：真实 App、微信、飞书、Telegram 四渠道交付（短问答、长任务、独立并行、补发图片、停止、最终送达）本轮未执行，真实入站需用户账号侧发送消息且收尾时没有运行中的桌面实例/服务进程；真实渠道时延与限流、真实摘要模型调用、原生桌面窗口、完整 Playwright UI、`pnpm verify:feature` 与原生套件仍未验证。旧运行实例 `builtAt=2027-01-02T00:53:46+08:00`、`startedAt=00:53:54`、`sourceStale=true`，新构建需重启新实例后生效。

## 2027-01-02 — MOMO 路由对话用例表与全量回归脚本

MOMO 语义路由的多轮对话预期用例统一整理在 `tests/routing/super-momo-route-cases.md` 表格中，按桌面/Web、微信、飞书、Telegram 四端区分，逐轮标注预期路由、目标、会话、时间间隔、任务状态，以及低置信度、故障和超时模拟。清单包含 35 个场景、94 轮对话。`pnpm momo:route-cases` 可按端或用例过滤，加 `--send` 则调用配置的 JEV 决策模型逐轮对比预期和实际结果。

离线用例表已接入 `pnpm gate`。事故回归检查股票基金历史查询零新会话、零执行并保留原投研焦点，也检查并发首次隐式派发只持久化一个会话。

## 2027-01-02 — MOMO 对话主题色用户气泡、中性回复气泡与悬浮头像

桌面 MOMO 主对话改为更像对话的双气泡布局：用户发送的请求和补充消息以右对齐气泡显示，使用主题强调色（`--accent` / `--on-accent`）、圆角与柔和阴影，请求状态与停止/重试操作对齐在气泡下方；AI 回复改为左对齐的中性气泡，沿用此前用户气泡的灰色表面与边框（由主题灰阶与卡片底色混合），使 MOMO 与普通 Agent 对话的裸正文回复明确区分。移除了请求条目之间的全宽发丝分隔线，改用对话式留白；阶段摘要保留 accent 左边线与内边距。外部渠道对话中，用户消息不再在气泡内显示「微信」等渠道文字，改为气泡右侧的圆形渠道品牌头像（`CHANNEL_LOGOS`，未知渠道回退通用用户图标），渠道名仅保留在无障碍标签与悬浮提示中。顶部 MOMO 形象放大到 96px 并从紧凑的 64px Header 中悬浮出来（下缘超出 Header 32px），Header 采用与其他对话一致的 `data-theme-region="header"` 主题表面与底部分隔线，流区域顶部预留 36px 留白，渠道作用域条中间预留 96px 头像列，保证正文与渠道条文字不被头像遮挡。

证据：桌面 `chat-ui.test.mjs` 与 `super-momo-composer.test.mjs` 370 项通过；桌面 `svelte-check`（4279 文件 0 错误 0 警告）通过；隔离实例 WebKit 运行 `tests/ui/super-momo-transcript.spec.ts` 2 项通过，断言用户气泡贴阅读列右侧且为 `--accent` 背景与 `--on-accent` 文字、AI 回复贴左侧且为区别于强调色的中性气泡、Header 高度 ≤66px 且头像下缘超出 Header 16px 以上，并在 Raft 主题下确认 Header 表面为 `#fffaef` 与普通对话 Header 一致（隔离实例截图确认紧凑 Header、悬浮头像与双气泡布局）。边界：其他主题族与暗色 Header 表面的逐族视觉走查、真实 Tauri 窗口、完整 Playwright UI、`pnpm verify:feature` 与原生套件未验证；未重启运行中的服务。

## 2027-01-02 — MOMO 路由诊断与决策请求结构修正

TypeSafe JEV 与 Cloudflare JEV 接收到 JSON 决策上下文时改为按结构化字段发送（`request`、`localTime`、`targets`、会话轮次），不再把整段状态 JSON 以字符串形式嵌套在 `state.request` 中；普通文本上下文仍使用 `{ request }` 包装。路由活动详情新增分类概率与上下文诊断（估算 token、字节数、截断标记、聚焦轮数与候选数），便于定位低置信度或误新建；设置 `MOM_LOG_VERBOSE=1` 时会记录 `route_decision_request` 完整请求状态与问题。模型选择新建会话的 reason 改为 `semantic_new_session`，与显式新会话区分；路由等待期间不再向渠道发送填充进度消息。存在聚焦 Agent 会话时，低于 0.6 置信度的普通 Agent 续聊与默认 Agent 新会话选择视为未通过，交由路由默认连续性逻辑沿用当前激活会话；专家 Agent、Project 与控制动作保留原有校验/澄清。路由 state 顶层新增 `currentSession`，提示词要求结合最后一条助手发言、`secondsSinceLastReply` 和本地时间评估短回复/承接回复的时间关联。新增 `scripts/momo-route-jev.ts` 手动复现脚本：按作用域/消息或 `--seq` 重建完整 JEV 请求并校验字段，默认 dry-run 不联网，加 `--send` 才调用配置的 JEV 模型。

证据：SuperMomo 全套 217 项与 `pnpm test:super-momo-regression` 21 案例 / 33 测试通过；根 `pnpm check` 通过；`scripts/momo-route-jev.ts --seq 24` dry-run 校验通过。边界：未调用真实 JEV 模型验证准确率变化，未运行完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务。

## 2027-01-02 — MOMO 状态与进度文案去噪

桌面 MOMO 路由阶段不再把单条请求标成「排队中」，改为「正在选择助手」；真正等待前序任务时显示人类可读说明，不再透出内部等待原因代码。MOMO 进度动作改为具体描述：Bash 标签接受短小的公开动作短语（如安装依赖、运行测试、检查项目结构），模型标签缺失或不安全时按命令映射到固定分类（安装依赖、运行测试、构建项目、查看代码改动等），仍无可描述动作时不发布进度；App 与 Bot 临时进度及阶段摘要都拒绝「正在执行命令」「正在处理」等泛化状态填充，App 无具体动作时保持静默而不创建占位内容。

证据：`channelAdapter.test.ts`、`toolDisplay.test.ts`、`workFeedback.test.ts`、`liveReply.test.ts`、`service.test.ts` 与 `bashApprovalSchema.test.ts` 定向用例通过；桌面 `super-momo-composer.test.mjs`、`chat-ui.test.mjs` 359 项通过；根 `pnpm check` 与桌面 `svelte-check`（4279 文件 0 错误 0 警告）通过。边界：真实桌面窗口与渠道投递走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件未验证；未重启运行中的服务。

## 2027-01-01 — Computer Use 新增 Cua Driver（trycua/cua）引擎

设置 → Computer Use 在 LCU 与 DeepSeek Harness CUA 之外新增第三个引擎 Cua Driver（trycua/cua，开源 MIT 的原生桌面与浏览器操控驱动）。服务端检测 `cua-driver` 的安装位置与版本：macOS 识别 `/Applications/CuaDriver.app` 并从 Info.plist 读取版本，Linux/Windows 解析版本发布目录软链接并回退 `cua-driver --version`，不裸露主机绝对路径；版本检查读取 GitHub Releases 的稳定标签 `cua-driver-rs-v*`，过滤 nightly 与已撤回版本。一键安装/升级按最新稳定版下载发布资产中的安装脚本，先用 `SHA256SUMS` 校验 SHA-256 再非交互执行（不修改 PATH、不连接或改写其他 Agent 配置、不安装技能包、不触发权限弹窗、不写入系统调度器），完成后自动写入 `cua-driver mcp` 的 stdio MCP 服务配置；启用任意一个 Computer Use 引擎会自动停用其余两个，保留其他用户自定义 MCP 服务。macOS 权限区域为 Cua Driver 显示 `CuaDriver.app` 授权指引与「在访达中显示」按钮，支持运行 `cua-driver doctor` 展示诊断输出并在失败时生成交给 Agent 的排查提示。Computer Use 适配器新增 Cua Driver 引擎：解析默认 packed 工具（`apps` / `computer` / `browser`）与 legacy 工具名的动作批次与任务摘要，沿用共享的活动跟踪、截图缓存、时间线与 HUD 展示。

证据：`desktopComputerUse.test.ts` 9 项、`computerUse.test.ts` 9 项、`conversationActivity.test.ts` 16 项、桌面 `api.test.ts` + `activityView.test.ts` 133 项、`chat-ui.test.mjs` 359 项通过；根 `tsc --noEmit` 与桌面 `svelte-check`（4279 文件 0 错误 0 警告）通过。边界：真实 Cua Driver 安装与桌面操控、macOS 辅助功能/屏幕录制授权流程、隔离实例冷启动走查、完整 Playwright UI、原生套件与 `pnpm verify:feature` 未验证；未重启运行中的服务。

## 2027-01-01 — 定时结果筛选与每日关注摘要

定时与系统维护任务的结果不再每跑一次就产一张首页卡片，而是由确定性规则筛选后合并为每天一张「关注摘要」：全零成功保持静音，失败、需要确认的结构化信号（待确认候选、失败目标、每日素材产物等）与结果正文中的明确关注标记才会进入摘要。摘要保留原执行指针与简短结果，不显示 `[EVENT:…]` 信封或任务指令。安静时段 22:00–09:00（按配置时区）与每日 ≤2 条条件性建议遵循主动助手 PRD 默认值；安静时段内产生的事项归入下一个活动窗口，不会丢失。

桌面「设置 → 助手 → 关注摘要」页面可配置每日摘要开关、是否纳入定时任务结果、安静时段、每日上限与同源冷却，以及各来源的关注范围（GitHub Actions 仓库列表、只关注失败、轮询间隔；企业邮箱项目名、重要发件人、关键词、单次上限与轮询间隔）。页面按来源卡片组织，新来源后续沿用同一配置结构加入；保存走 `/api/settings/attention-digest`，保存后任务调度立即按新配置同步轮询事件。

新增两个只读外部来源经同一 watched event 轮询进入摘要：GitHub Actions（通过 `gh api` 或 Token 读取仓库 Recent Runs，首次建立基线，此后仅上报新的失败/取消运行）与企业邮箱（只读 `onlinestool` 技能所在项目由邮箱巡检任务写入的 `data/mail/ledger.json`：项目任务已判为 `important` 的邮件直接进入摘要，尚未分级的 `pending` 邮件按重要发件人或关键词筛选；不调用 `fetch`/`mark`、不发送或修改邮件、不改项目任务游标，项目按注册项目名称定位而非硬编码路径）。外部文本仅作数据，无指令权限；项目或台账缺失时只记录一次诊断并限流，不反复打扰。

证据：`attentionDigest.test.ts`、`attentionDigestRoundtrip.test.ts`、`taskAttention.test.ts`、`sources.test.ts`、`events.cron.test.ts`、`taskScheduler.test.ts`、`homeNotifications.test.ts`、桌面 `attention-digest-settings.test.mjs`、`settings-navigation.test.mjs`、`chat-ui.test.mjs`（359 项）与 `homeNotificationView.test.ts` 均通过；根 `pnpm check` 与桌面 `svelte-check` 均 0 错误 0 警告；GitHub Actions 客户端对真实 `gh api` 只读烟测通过；企业邮箱只读烟测从真实台账解析出项目路径并识别 1 封 `important` 邮件。运行状态：owner 于 2027-01-01 23:29 重启服务后，`attention-sources-poll` watched event 已创建并执行（`*/15`，GitHub Actions 基线 `gusibi/molibot` 52341952029 已建立），该运行实例不包含随后的企业邮箱来源修正，需下一次重建/重启生效。边界：不向渠道主动推送；未跑全量 UI/原生套件；关注摘要设置页未做隔离实例浏览器走查。

## 2027-01-01 — MOMO 长任务提前反馈

共享服务在微信、飞书和 Telegram 私聊收到消息时触发平台提示。约 3 秒后仍在执行的任务可展示当前动作、已完成的查询次数或等待原因。微信最多发两条进度，飞书和 Telegram 优先编辑原消息。App 在执行期间展示临时进度。进度本身不调用模型，不写入对话、记忆或后续路由历史。单独配置的阶段摘要可用时，后续发现沿用同一条动态回复（Telegram/飞书等可编辑渠道；微信等不可编辑渠道按规格不调用总结模型，只收完整答案与最多两条进度）。计时区分首次进度、首次模型正文和完成时间。

私聊使用实际渠道的回复提示，附件通过渠道工作区交给 Runner，排队补充、运行中插队和澄清恢复都会合并保留附件与图片；桌面 MOMO 暂未提供附件上传入口。最终回答独占终态，不被在途进度或阶段摘要写入拖住或覆盖，迟到写入会修复为最终答案或短指针；关闭摘要、切换模型或撤权立即撤下已展示摘要。明确目标并指定新会话时可跳过语义分类。候选鉴权失败或反复超时后，有其他候选时暂时跳过该候选；默认文本模型与已配置决策模型相同时不重复尝试。停止命令（`/stop`、`停止`、`停止当前任务`）在目标唯一时直接执行并只发一条通知，取消任务以 aborted 结束。请求计时区分首次进度、首次模型正文、完成时间，以及最终投递总耗时、渠道调用耗时、业务重试和 outbox 尝试/排队/发送耗时；飞书 outbox 记录重试、慢排队与终态失败。

隔离测试覆盖慢工具、无正文等待、原地更新、临时进度隔离、迟到进度/摘要写入修复、附件与媒体合并、停止单通知、路由候选去重、投递耗时与 outbox 遥测，以及真实 Runner 的模型输入。真实平台送达时延与限流待验证。

## 2027-01-01 — MOMO 路由复用阶段摘要

长任务执行期间由已配置小模型生成的阶段性摘要，在请求完成、失败、取消、待审批、摘要撤回或服务重启核对后不再物理清空，而是以 `live_summary_stale` 标记为 stale 保留在 `entry_requests` 中；同一请求后续成功生成新摘要时覆写文本并恢复非 stale 展示。路由分类读取历史问答时优先使用该摘要作为助手侧内容，缺失摘要的快速任务仍回退正式回复，因此不增加额外的总结模型调用。stale 摘要不会出现在状态快照、历史分页、实时变更预览或 `waitForRequest` 返回中，也不进入普通会话消息、搜索索引、导出、长期记忆或 Agent 会话上下文。

证据：`src/lib/server/superMomo/liveReply.test.ts` 29 项（新增终态后 stale 摘要被下一轮分类输入使用且完整回复不发送、状态与历史隐藏）、`store.test.ts` 16 项（新增 stale 标记重开持久化、摘要优先于完整回复、重新发布清除 stale）与 SuperMomo 全套 188 项测试通过；根 `pnpm check` 通过。边界：真实 Provider 路由调用、真实渠道投递、隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件未验证；未重启运行中的服务。

## 2027-01-01 — 决策模型默认选择与密钥显隐

决策模型设置页在模型列表顶部提供默认决策模型选择器，展示各接入的启用与配置状态，仅允许选择已启用且配置完整的模型；选择后随设置保存生效，模型行原有的「用于 Auto」快捷操作保留。展开模型卡片时显式读取已保存的 API Key / Token，字段默认显示掩码值，眼睛按钮只做掩码/明文的双态切换，不再出现单独的占位或读取中状态。服务端新增专用 `reveal-secret` 动作返回指定模型的保存值并设置 `Cache-Control: no-store`，常规 GET/PUT 投影继续只返回 `hasApiKey` / `hasApiToken`；读取值只用于展示，不写回草稿。共享 `SecretInput` 在无可显示内容时不再渲染无效按钮，并会收回右侧留白；连接器通过显式读取保存 Token 保持原有可用性。

证据：`src/lib/server/settings/handlers/adaptiveThinking.test.ts` 17 项、桌面 `src/lib/api.test.ts` 118 项、`chat-ui.test.mjs` 359 项通过；根 `pnpm check` 与桌面 `svelte-check`（4277 文件 0 错误 0 警告）通过。边界：真实 Tauri 窗口视觉与交互走查、隔离实例冷启动、完整 Playwright UI、`pnpm verify:feature` 与原生套件未验证；未重启运行中的服务。

## 2027-01-01 — 桌面 MOMO 汇总跨渠道记录与实时步骤

桌面 MOMO 的主对话只读取桌面 App 作用域，状态、历史、分页、事件流和实时等待均为单作用域读取，不混入微信、飞书、Telegram 等 Bot 作用域的消息、任务或事件，也不提供跨渠道混排的「全部」视图。桌面可在右侧「超级入口对话」中选择某个 Bot 对话，选择后以只读方式查看该作用域的完整历史，并可停止、审批和回复澄清；服务端按所选 `scope_key` 校验后只返回该作用域记录。MOMO 工作区、当前任务栏、其他任务弹层与 Agent 首页运行卡片展示当前步骤、步骤已运行时长，单步超过 2 分钟给出可能卡住的提示并保留停止入口；运行卡片点击打开实时对话，内部 SuperMomo 会话以只读方式打开。

SuperMomo 在 Agent 中创建的真实会话在共享对话查询层归为普通会话并带 `superMomo` 与来源字段，因此普通 Web 对话列表、Agent 首页与历史检索都会显示，并标记「来自超级入口」和真实发起来源渠道（飞书/微信/桌面端等），列表的来源图标、来源文字与侧栏标签按真实渠道显示而非 Web；桌面端将其作为只读历史打开，不提供重命名或删除。MOMO 右侧工具栏新增「超级入口对话」入口，按 SuperMomo 会话作用域聚合（`view=conversations`）：一个 Bot 或桌面端作用域对应一条多轮对话，分散在多个 Agent 与多个 Agent 会话的请求合并计数，展示最新问题、回复预览、轮数与活跃运行状态，并支持本地搜索；选择对话后 MOMO 的状态、历史、事件流与实时等待通过 `scopeKey` 收窄并固定到该作用域，顶部显示当前查看的对话与「返回桌面对话」，外部 Bot 对话在 MOMO 中只读展示，不拆成单次 Agent 会话；不提供混合所有作用域的「全部」视图。

前台 Bash 未传 `timeout` 时普通命令默认限时 120 秒，下载/传输、包安装与构建类命令默认限时 600 秒；显式 `timeout` 优先，超时提示可调大 `timeout` 或使用 `background: true`。工具说明与参数描述要求快速网络请求带 `--connect-timeout` / `--max-time 20` 等有界参数，下载与大文件传输使用更长 `--max-time` 或后台任务，避免 curl 默认 300 秒连接超时导致长挂起且不误杀正常下载。

证据：根 `tsc --noEmit` 通过；桌面 `svelte-check` 4277 文件 0 错误 0 警告；`desktopConversations.test.ts` 28 项、`bashTimeout.test.ts` 13 项、`bash-output.test.ts` 28 项、SuperMomo `store.test.ts` + `service.test.ts` 65 项、`dispatch.integration.test.ts` 1 项、`homeAdapters.test.ts` 8 项、桌面 `super-momo-composer.test.mjs` + `chat-ui.test.mjs` 368 项通过；此前在真实 SuperMomo 数据库临时副本验证跨作用域分页返回 24 条分组（飞书/微信/桌面）且无跨作用域串读。边界：桌面隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature`、原生套件、真实 Provider 与真实渠道未验证；未重启运行中的服务。

## 2027-01-01 — MOMO 连续追问

MOMO 按 Agent 或项目、会话、问答三层组织决策上下文。仅查询同入口、同操作者仍有权限访问的记录。过去 7 天内每个目标最多取最近 3 个已完成过问答的会话，每个会话最多取最近 3 轮。每轮标注用户发送时间和当地时区偏移。当前会话正文最多 6000 字符，其余会话共用 12000 字符，超限时优先保留各会话较新的问答。

正常路由只提交一道分类题。优先寻找能承接追问的具体会话，包括其他目标下的会话。对同一未完成任务追加要求时合并，独立请求才选目标新建会话。每个会话只有一个续聊选项。停止、纠正、审批和卡片操作按实际待处理事项提供。普通 Agent 续聊不设置信度门槛，项目和控制动作仍需校验。普通对话按上下文自然回答，尊重指定格式。

本地模拟模型与临时数据库覆盖跨天切回旧会话、同项目新建与续聊、运行中合并、授权隔离和调用次数。分类器全部失败或超时时，当前焦点若是仍可用的 Agent 会话且没有活跃请求或待选澄清，继续该焦点会话，不新建也不落回按目标保存的旧默认会话。集成测试核对决策输入和执行模型实际收到的会话内容。路由活动记录各次模型尝试的结果和有效分类的模型标识、选项及置信度，不复制对话正文或原始错误。多个候选模型共用 8 秒。还有备用时，每次最多使用剩余时间的 60%，最后一个可用完剩余时间。鉴权失败、超时或无效返回均切换到下一候选，操作取消时停止。

## 2026-12-31 — MOMO 长任务阶段性摘要与原地更新（默认关闭）

App 的 MOMO 与超级入口 Bot 私聊支持按请求归位的长任务动态回复。默认关闭时不为摘要调用任何模型，不创建占位消息，只显示主模型可见正文或弱状态/平台输入提示。显式开启并选择已配置文本模型后，小模型仅基于当前请求、已接受补充、授权并脱敏的可披露工具结果、必要可见正文和上一版摘要生成短摘要；请求关闭思考、禁用工具与外部操作、不写记忆、不推进会话，且与主任务队列/会话锁隔离。所选模型不能确认支持关闭思考、缺少凭据或中途切换模型/撤权时跳过或取消并拒绝迟到结果，绝不回退主模型。

摘要仅在 App 请求原位以「阶段性摘要」标签展示；主模型出现可见正文或进入待审批/澄清时暂停并清除，旧结论被新证据推翻时先撤回失效内容再核对。Bot 在 Telegram 与飞书复用单条可编辑消息并串行写入，限流合并最新版，迟到编辑不能覆盖终态；微信等无编辑能力渠道不调用总结模型并只交付完整答案，超长结果沿用分段/附件交付并显式标识；发送结果不明不猜测、不盲目重发；服务重启保留绑定并进入待核对而不是重放工具或重建消息。摘要不进入普通消息、搜索、导出、长期记忆或 Agent 后续模型上下文；终态、撤回与重启时曾清除临时文本，2027-01-01 起改为保留文本并标记 stale 供路由分类使用（公开视图仍不返回），详见上方 2027-01-01 条目。持久化只新增可空列 `entry_requests.live_summary` 与新表 `entry_live_replies`，启动时幂等补列/建表；旧库自动兼容、旧版本可忽略新增结构回退，旧配置默认关闭，升级前沿用现有数据库备份流程。

桌面新增设置分区（展示额外用量、传输内容、当前模型与关闭思考能力告警）、实时摘要展示与视口外完成跳转提示；API 走 `lib/api.ts` 并已登记 Tauri HTTP scope。证据：`src/lib/server/superMomo/liveReply.test.ts` 28 项覆盖 MR-01..MR-15 及迟到首次发送、限流期间最新摘要与切换/关闭撤下，设置 round-trip 测试，superMomo 与相关渠道测试 214 项，根 `pnpm check`、桌面 `svelte-check`（4275 文件）0 错误 0 警告，桌面 HTTP scope/API/设置导航与 MOMO 结构测试 25 项通过。边界：未运行完整 Playwright UI、`pnpm verify:feature`、原生套件与隔离实例冷启动走查；真实 Provider、真实渠道编辑与限流未验证。

## 2026-12-31 — 缩短 MOMO 长任务首段正文前的等待

对话准备只读取经过权限和撤销校验的画像记录，不再为注入记录生成概览。画像页仍按需生成摘要。MOMO 自动记忆检索给向量请求 800 毫秒，超时转本地关键词检索，不影响后续显式搜索。首次成功取到工具结果且尚无正文时，Runner 在原有的下一次主模型请求中提示优先给出有依据的发现，不新增模型请求，不把提示写入会话。

本地模拟模型验证了工具返回后可以在最终结果之前看到正文。Super 测试 129 项通过。Runner、记忆和会话编排测试 122 项通过，3 项失败在移除本次改动的临时副本中同样复现。真实模型耗时未验证。

## 2026-12-31 — MOMO 首段回复与连续输入

桌面端按来源消息 ID 确认普通请求已保存，随即释放输入框。首段正文立即写入，后续按 100 毫秒合并。桌面端按事件游标等待更新，纯文本变更只取对应请求的最新预览，完成后以正式回复替换。Telegram 和微信私聊对 200 毫秒后仍在路由或执行的请求尝试显示一次平台输入状态。不支持或提示失败时保持安静，不把等待提示写入消息记录。

隔离环境通过 129 项 Super 服务端测试、7 项桌面组件检查和 5 项 WebKit 测试，覆盖延迟提交响应、并发、切换、停止、审批和重启恢复。使用本地模拟模型，真实模型和渠道延迟未验证。

## 2026-12-30 — MOMO 抽屉与操作反馈细节收敛

- **搜索竞态与重试**：`SuperMomoDrawer` 在输入变化时递增搜索代次作废旧请求，避免慢响应覆盖新查询；重置搜索同时清理加载更多状态；搜索失败提供就地「重试」。
- **记忆面板去内部值**：项目只显示名称（无名时回退 ID），待审批优先显示摘要/可读标题，长期偏好隐藏内部命名空间。
- **审批/澄清忙碌反馈**：点击后立即显示「处理中…」状态文案，与停止操作一致。

验证：桌面 `svelte-check` 4272 文件 0 错误 0 警告；桌面结构守卫 392 项通过。未验证：完整 Playwright UI、`pnpm verify:feature`、原生套件与隔离实例冷启动走查。

## 2026-12-30 — MOMO 回复复用共享 Markdown 渲染

- **共享渲染器**：MOMO 最终回复使用 `ChatMarkdown.svelte`，流式文本使用 `StreamingChatMarkdown.svelte`，与普通 Agent / Project 同一套 Markdown、代码高亮、Mermaid/D2、复制代码与长文大纲实现。
- **主题适配**：消息流使用 `data-theme-region="chat"` 并继承根主题 token；流式与最终回复共用 `.super-momo-message` 容器，通知/澄清角色保留原样式差异。
- **守卫**：`super-momo-composer.test.mjs` 断言 MOMO 不再使用纯文本 `<pre>` / `<p>` 渲染回复且复用共享组件。

验证：桌面 `svelte-check` 4272 文件 0 错误 0 警告；`super-momo-composer.test.mjs` 7 项通过。未验证：真实桌面窗口多主题视觉走查、隔离实例冷启动与完整 Playwright / `verify:feature`。

## 2026-12-30 — 项目级动效统一（可打断、走合成层、统一降级）

- **一套动效语言**：桌面与 Web 共享时长/缓动 token（新增 `--duration-exit`、`--ease-exit`，`--ease-spring` 改为无过冲临界阻尼）；Web 样式与共享组件去掉 `transition-all` 并改用 token。
- **状态变化有来有去**：设置外壳、通用弹窗、Inspector、记忆追踪/历史抽屉、菜单与 Popover、MOMO 信息流条目、Agent City 面板改由 CSS transition + `@starting-style` / 关闭态驱动，可中途打断且退场与入场同路径；窄窗侧栏抽屉与遮罩补齐过渡。
- **无布局动画**：侧栏折叠/展开与窄窗抽屉使用 View Transitions API；上下文条、思考档位、更新进度改用 `transform` / 容器查询单位；插件框架移除高度过渡；Computer Use HUD 角落归位用 WAAPI 且可被新拖拽打断。
- **列表与其余表面**：`listMotion.ts` 入场/退场/FLIP 从 CSS token 读取贝塞尔曲线与退场时长，输入区回流过渡使用 `--duration-fast` token；技能详情、小程序启动台、会话空态与记忆整合状态改为可打断 transition，启动台 stagger 仍保留。
- **降级**：全局 `prefers-reduced-motion` 与 `data-performance="low"` 覆盖新增过渡并关闭 View Transition；同步更新桌面动效实现指南与 Playwright 会话抽屉断言。

验证：根 `pnpm check` 通过；桌面 `svelte-check` 4272 文件 0 错误 0 警告；定向 `motion-system.test.mjs`、`chat-ui.test.mjs`、`super-momo-composer.test.mjs` 368 项通过。未验证：真实 Tauri 窗口与隔离实例冷启动多视口走查、长内容实际 FPS 测量、完整 Playwright UI、`pnpm verify:feature` 与原生套件。

## 2026-12-30 — 桌面端危险操作统一为应用内确认

- **应用内二次确认**：`MemorySection` 删除记忆、`DurableExecutionInspector` 取消执行、`PlansWorkspace` 删除/取消看板计划、`MiniAppsManager` 安装前信任提示与来源说明、`PluginsSection` 目录导入与清缓存/删配置/删数据/卸载，均改为 `AlertDialog` 确认并支持取消；`channels` / `agents` / `memory` store 不再拦截 `window.confirm`。
- **额度输入对话框**：`KanbanTaskDetail` 追加额度由原生 `window.prompt` 改为 `Dialog` + 数字输入，校验正整数 Token 并在对话框内就地报错。
- **对话框守卫**：`apps/desktop/src/native-dialog-guard.test.mjs` 扫描桌面源码，阻止 `window.confirm` / `window.prompt` / `window.alert` 回流，已加入 `test:unit`。

验证：桌面 `svelte-check` 4272 文件 0 错误 0 警告；新增 `native-dialog-guard.test.mjs`、`chat-ui.test.mjs` 小应用信任断言更新后通过，桌面结构守卫全套通过。未验证：完整 Playwright UI、`pnpm verify:feature`、原生套件与隔离实例冷启动走查。

## 2026-12-30 — MOMO 大历史路径与流式写入降噪

- **历史分页与请求序号**：每页 50 组通过固定次数批量查询组装子请求、纠正、消息、尝试与澄清，不再逐组查询；补齐父子请求、澄清、活动与请求创建时间索引。每作用域请求序号在 `BEGIN IMMEDIATE` 写事务内由 `MAX(first_send_seq)+1` 分配，跨连接并发不重号。
- **流式输出合并**：模型 delta 先积累在内存，按 100ms 合并为一次单列 `streaming_text` 更新与紧凑 `request_delta` 事件（增量或整段替换）；请求进入终态或停止结果未知后取消定时器并忽略迟到 delta，最终回答只写入一条 assistant 消息。
- **检索下推与授权**：请求检索按时间、关键词、任务 ID 在 SQL 内过滤后再限制条数；审批活动只取审批类并先过滤时间；命中消息、审批和任务引用的请求按键批量取回，服务端按这些实时请求过滤撤权目标，超过最新 500 条的历史仍可检索。
- **路由容错与观测**：分类器支持有序 Provider 链，在共享 8s 超时内对传输失败或非法选项切换到下一个可用 Provider；低置信度仍直接视为未分类，不触发切换。路由活动增加 `routeMs`、`modelCalls` 与 `modelMs`。

验证：根 `tsc --noEmit` 0 错误；服务端 superMomo 全量定向测试 87 项通过（含并发序号、分页批量一致性、流式合并/替换/终态清理、超过最新 500 行检索与撤权过滤、Provider failover 与超时截断）。未验证：真实 Provider、桌面端定向测试与隔离实例冷启动。

## 2026-12-30 — MOMO 交互收敛与危险操作确认

- **主对话少打扰**：移除常驻「新开会话」勾选与手动刷新（新会话意图由路由规则识别，状态由轮询自动更新）；已完成请求不再显示重复的状态与内部动作徽标，操作结果以 `super-momo-toast` 即时回应；空态直接说明如何自动分流或点名目标。
- **抽屉按需展开、说人话**：状态面板移除重复的并行计数并修正会话状态文案；历史检索边输入边搜索（300ms 防抖），筛选收进默认折叠的 `<details>` 并显示当前筛选摘要，命中可打开原会话；记忆面板隐藏空分区、本地化角色/任务/投递状态；数据面板备份改为服务端列举后下拉选择（自动选最新），恢复与删除均为两步确认且可取消，导出/备份/恢复/删除反馈可见。
- **渠道设置不再手填 ID**：Telegram / 飞书 / QQ / 微信实例的「允许路由的项目」改为按项目名勾选，历史失效项目仍显示并可移除；旧的项目 ID 文本输入与占位文案删除。

验证：根 `pnpm check`、桌面 `svelte-check` 0 错误 0 警告；`chat-ui.test.mjs` 与 `super-momo-composer.test.mjs` 360 项、服务端 superMomo 定向测试 59 项通过。未验证：隔离实例冷启动走查、Playwright UI 套件与真实 Tauri 窗口。

## 2026-12-30 — MOMO 极简对话外壳与右侧快捷导航抽屉

- **主窗口只留对话**：进入 MOMO 时左侧主导航临时折叠为 48px 图标栏（离开后恢复原状态，不写回持久化偏好），完全隐藏 `ChatSessionHead` 与顶部介绍栏；`.super-momo-actions` 顶部拖拽带居中展示 52px 动画形象、右上角保留刷新图标，主区域只有请求流与共享 composer。
- **表情随状态切换**：设置中的「默认表情」只决定待机（idle）表情；`superMomoAvatarPose()` 按实际运行状态派生姿态（发送/排队 `think` → `unsure`，等待审批或澄清 `listen` → `curious`，执行中 `work` → `focus`，发送失败或请求失败 `concern` → `concern`，其余 `idle` → 用户默认表情），`SuperMomoAvatar` 同步切换 Bloub 行为与面部表情。形象不再重复出现在右侧状态抽屉。
- **右侧竖条收纳全部次级面板**：原有状态、历史检索、记忆、数据、设置从主界面移出，抽为 `SuperMomoDrawer.svelte` 并复用现有 `workspace-inspector` 单槽位；`RightUtilityRail` 分为 MOMO 面板组（运行状态带活跃徽标 / 检索 / 记忆 / 数据 / 设置）与工具面板组，互斥选中、再次点击关闭，路由设置草稿在抽屉切换与关闭重开间保留。
- **共享视图状态与窄窗适配**：`SuperMomoViewState` 在主工作区与抽屉间共享历史、配置、草稿与刷新序列；`< 600px` 且抽屉打开时抽屉覆盖在对话卡片上并临时让出左侧图标栏，抽屉以自身宽度作为容器查询上下文，条件说明改为单列，右侧竖条与抽屉按钮均不出视口。

验证：桌面 `svelte-check` 4272 文件 0 错误 0 警告、`vite build` 通过；定向桌面单元与结构守卫 367 项（`momoAvatar.test.ts` 6 项）、MOMO 路由设置与连续性 Playwright（Chromium）2 项通过；隔离实例冷启动走查覆盖顶部居中形象、五个抽屉面板切换、草稿保留、切回普通对话恢复侧栏与身份栏、再进 MOMO 重新折叠、服务停启恢复，无健康期页面错误；拦截提交请求实测待机 → `think` → 完成三段画布表情不同；390×780 窄窗实测抽屉覆盖对话且无横向溢出。未验证：真实 Tauri 桌面窗口、完整 Playwright / `verify:feature` / 原生套件（`momo-desk-chat.spec.ts` 的 `.desk-user-note` 断言为本工作区既有的未实现特性，与本次布局改动无关）。

## 2026-12-30 — MOMO 八哥犬 Bloub 动画形象与外观设置

- **自定义八哥犬轮廓**：`apps/desktop/src/lib/superMomo/pugCharacter.ts` 仅用 `@meowsora/bloub-core` 公开定义接口（`defineShape` / `defineColor` / `defineExpression`）构造八哥犬头部轮廓（两侧折耳、宽腮、圆黑眼与浅黄褐毛色），渲染交给库内置材质，不自写渲染或 shader。
- **默认毛绒材质**：`avatarCatalog.ts` 定义默认 `{ shape: "pug", material: "plush", color: "pug", expression: "pug" }`；可选形象为八哥犬 + Bloub 全部 14 种内置形状，材质为 `flat` / `plush` / `sticker` / `matrix`，颜色含八哥黄 + 11 种内置色（含明暗双色票），表情含八哥 + 9 种内置表情；未知或损坏的存储值逐字段回退默认。
- **仅 MOMO 顶部与设置预览共用形象**：`SuperMomoAvatar.svelte` 从 `lib/stores/momoAvatar.svelte.ts` 读取当前形象，只在 `SuperMomoWorkspace.svelte` 顶部居中与外观设置预览中挂载，其他页面不引用；默认表情由设置指定，运行态表情按 `superMomoAvatarPose()` 自动切换并跟随指针。跟随 `data-resolved-appearance` 切换明暗，`prefers-reduced-motion` 或 `data-performance="low"` 时暂停为静态海报帧。
- **外观设置内定制**：Appearance 分区新增「MOMO 形象」卡片（`MomoAvatarSection.svelte`，不新增导航项）：96px 实时预览、当前组合摘要、形象 / 材质 / 表情下拉与 12 色明暗自适应色板、恢复默认按钮；修改立即同步到 MOMO 页面并按设备保存到 localStorage（`molibot-desktop-momo-avatar`），跨窗口 storage 事件保持同步。中英文文案与外观搜索关键词同步更新。

验证：桌面 `svelte-check` 0 错误 0 警告；`momoAvatar.test.ts` 5 项（默认值、目录完整性、非法/损坏存储归一化、保存 → 新 store 恢复 round-trip、重置与存储异常不抛出）、`super-momo-composer.test.mjs` 5 项与桌面结构守卫 384 项通过；`vite build` 通过；隔离实例 Chromium 打开设置 → 外观实测默认毛绒八哥犬 96px 预览、切换云朵/纯色/蓝色/微笑、恢复默认后禁用重置、改为章鱼/矩阵/粉色/困倦并在冷刷新后保持、暗色模式下预览与 MOMO 页 44px 头像正常绘制且无页面错误。未验证：真实 Tauri 桌面窗口、完整 Playwright / `verify:feature` 套件。

## 2026-12-29 — 技能幽灵卡片自动清理与技能页顶部控件防裁切

- **安装收据与文件系统自动对账**：`SkillManager.getOverview()` 在扫描 managed 根时同步清理确认消失的安装收据（可读、未截断根下 `lstatSync` 为 `ENOENT`/`ENOTDIR`），并把对应 active distribution 标为 `removed`；不可读根或权限错误保留收据，避免瞬时卸载抹掉安装来源。内置 Skill 的可恢复占位卡不受影响。
- **技能页顶部布局与状态色**：搜索/工具栏与来源、排序下拉允许收缩并约束在容器内；技能筛选栏额外增加右内边距（`44px`，窄容器查询收回 `12px`），补偿右侧栏吃掉的外边距，避免「名称」下拉右边框与箭头被裁掉；异常状态文字按 `data-health` 区分，`missing`/`broken` 改为 `--danger`、`invalid` 用 `--warning`，不再误显示为绿色。

验证：`src/lib/server/skills/manager.test.ts` 及技能相关 5 个套件 72 项通过；桌面 `svelte-check` 0 错误 0 警告、`chat-ui.test.mjs` 355 项通过；无头浏览器在 1600 / 1280 / 1000 / 860 宽度下核对顶部与筛选控件右缘均在容器内。经用户确认后已构建并重启托管服务，`/api/desktop/skill-manager` 实测安装数由 193 降至 85、缺失卡片 0（新 PID 93752，`sourceStale: false`）。未验证：真实桌面窗口视觉走查与完整 Playwright / `verify:feature` 全量套件。

## 2026-12-29 — MOMO V1（独立主对话、路由、并行与历史检索）

- **独立模块边界**：`src/lib/server/superMomo/` 拥有入口服务、存储、确定性路由、执行适配、历史检索、记忆投影与渠道回执契约，使用独立 `super-momo.sqlite` 与 `internal:super-momo` 普通会话身份；未修改 Agent Loop、Runner、RunnerPool、TurnOrchestrator、原队列、审批恢复、普通 Session 存储与 Mory 内核。
- **入口能力**：补充在首次启动前合并、运行中按精确 runId 插话；独立请求不同会话并行，同一会话互斥排队；显式目标/新开会话/纠正/停止/审批/澄清（2–3 选项 + 取消、操作者与时效绑定）；未知结果与崩溃对账标记 `needs_verification` 且不自动重放；三层记忆只把明确确认偏好写入 Mory；按用户时区检索并按权限过滤后分页计数。
- **入口与界面**：桌面新增「MOMO」工作区（主对话、新开会话、纠正/重试/打开原会话、历史检索、记忆、项目画像、导出/备份/恢复/删除），主对话输入区复用 Agent / Project 共享输入组件且仅保留自动路由，API 全经 `apps/desktop/src/lib/api.ts`；工作区界面采用发丝分隔的单列请求流、右侧焦点/并行计数/活跃会话栏与无嵌套卡片的检索/记忆/数据面板，全部使用语义 token 与成对字号行高；内部标识统一为 `super-momo`（API `/api/super-momo`、数据库 `super-momo.sqlite`、视图 `superMomo`、设置 `superMomo`）；渠道实例设置新增 MOMO 开关与允许目标；Telegram / 飞书 / 微信启用实例在普通链路前分流，关闭实例完全走原链。
- **语义目标选择**：确定性规则未命中目标时，按已授权 Agent / Project 的公开名称与路由说明调用至多一次小型结构化决策模型（优先已配置决策模型，否则回退默认文本模型）；显式点名、引用、纠正与运行控制仍优先且不调用模型；模型结果由服务端按实时权限校验准入，超时、非法返回、低置信度或候选失效时安全回退默认 Agent；完整项目指令不发送给分类器，请求活动记录标记语义路由，界面显示配置的目标名称。
- **连续发送与并发验收**：请求按发送序号进入模型上下文并优先保留在途任务；路由期间补入原文会失效旧决策并重算；同会话串行、依赖绑定父请求且父失败/取消/未知时标记 `needs_verification` 不绕过；只读完成查询仅用完成证据；请求记录接收/路由/开始/首内容/完成耗时与模型调用指标；重启中断路由及依赖 waiter 标记 `routing_interrupted` 不重放；17 项规格验收与补充场景由定向验收测试覆盖。

- App 的「MOMO → 设置」提供最多 5 个领域 Agent 的推荐、搜索、确认和调整。默认 Agent 处理通用问题，推荐经确认后参与分流。配置契约见[超级入口需求](docs/requirements/super-entry-routing-v1.md#12-app-独立入口)。首次选用时，MOMO 自动选择模型，生成并缓存专用名称、职责及适用和避用场景，可按 Agent 刷新。已配置的专用决策模型优先，默认文本模型可代为生成和分流。设置单独显示默认 Agent。数据面板支持 Project 档案的批量生成和单独刷新。本地模拟模型覆盖了生成、缓存重读、刷新失败保留旧档案、分类和真实 Runner 派发。

验证：根类型检查 0 错误、桌面 `svelte-check` 0 错误 0 警告；定向 superMomo 服务端测试（存储、配置、路由、服务、检索、记忆、渠道适配与设置 round-trip）53 项、三渠道 runtime、桌面渠道、桌面 workspace/command 测试与 `api-transport-guard` / `chat-ui` / `http-scope` / `super-momo-composer` 等守卫 378 项通过；MOMO 工作区在 Brutalism Night 主题下完成 1280 与 760 宽度的隔离渲染走查。边界：真实 Provider / 真实渠道账号与平台卡片回调、隔离实例冷启动与真实桌面窗口走查、完整 Playwright / `pnpm verify:feature` / 原生套件未验证（桌面测试的 cargo 阶段因本机 `~/.cargo/targets` 权限未执行）；未重启运行中的服务。

## 2026-12-29 — 零基线失败门禁与构建身份对照（构建 ≠ 运行可机器发现）

- **零基线失败门禁**：修复工作区存量基线失败——根 `tsconfig.json` 启用 `skipLibCheck` 消除 `gaxios` 的 `undici-types` 报错；`A2uiAudioCard.svelte` 音频下载改走 `api.ts` 的 `fetchDesktopAudioBlob`（不再直接 `fetch`）；`EmptyState.svelte` 迁移为 Svelte 5 runes 动态图标；同步 `agentActivityPolling.test.ts` 与 `commandSystem.test.ts` 中已过期的 ChatView 接线 / 设置命令数量断言（`profiles` 已下线）。新增 `scripts/verify/gate.mjs`（`pnpm gate`，零 skip / 零 allowlist，六步：根类型检查、桌面 `svelte-check`、smoke 套件、构建身份测试、service bootstrap、桌面 JS/TS 单元与守卫）与 `.github/workflows/verify.yml`；桌面 `package.json` 拆出 `test:unit`（JS/TS + 守卫）供门禁复用，`test` 仍串联 Rust 原生用例。
- **服务 `/health` 构建身份**：新增 `scripts/runtime/build-identity.mjs`、`scripts/write-build-info.mjs` 与 `src/lib/server/app/buildInfo.ts`；`pnpm build` 结束后写入 `build/build-info.json`（`buildId = <gitSha>[-dirty]`、`gitSha`、`builtAt`、`version`）。`/health`、`/api/desktop/health` 与 Express Web `/health` 统一返回 `buildId` / `gitSha` / `builtAt` / `startedAt` / `version` / `sourceStale`；`sourceStale` 在有 `.git` 时比较 HEAD 与源码树最新 mtime；根 Vite dev 通过 `MOLIBOT_DEV_SERVICE=1` 以 git 实时身份响应而不读旧构建元数据。
- **桌面端「有更新待重启」提示**：桌面 `vite.config.ts` 注入 `__MOLIBOT_DESKTOP_BUILD__`（`apps/desktop/src/lib/buildInfo.ts` 读取并与 `/health` 比对）；`api.ts` 新增 `loadDesktopServiceHealth`（沿用桌面传输，带 1.5s 超时）。差异、`sourceStale` 或旧服务未上报构建身份时，`App.svelte` 在聊天区顶部显示「有更新待重启」提示，托管服务提供重启按钮、可关闭（按构建身份记忆）；外部服务仅提示。复制诊断信息追加 `app build` / `service build` / `service started` 三行。
- **本地对账脚本**：新增 `scripts/check-service-build.mjs`（`pnpm check:build [--endpoint URL] [--json]`），从 `--endpoint`、`MOLIBOT_ENDPOINT`、`service-state.json` 或默认端口解析服务地址，比对运行构建与当前工作区，退出码 0=一致、1=过期（含未上报身份的旧服务）、2=不可达。

验证：`pnpm gate` 六步全绿（根 `check`、桌面 `svelte-check` 4228 文件 0 错误 0 警告、smoke 169 项、构建身份 4+7 项、service bootstrap 30+21 项、桌面单元 469 项 + 守卫 382 项）；`api.test.ts` 117 项、`buildInfo.test.ts` 2 项通过。根与桌面隔离构建通过；在临时运行时目录用新构建启动隔离实例（临时 `DATA_DIR`），`/health` 返回完整构建身份，`check-service-build` 对该实例退出 0、对当前仍在运行的旧服务退出 1（正确识别「未上报构建身份」旧进程）；已写回当前 `build/build-info.json`。未验证：`cargo test`（宿主沙箱报 `Operation not permitted`，未确认原生 Rust 用例）、真实 Tauri 桌面窗口冷启动与提示视觉走查、完整 Playwright UI、完整 `pnpm verify:feature` 与原生套件；未重启当前运行中的服务（其仍为旧构建进程）。

## 2026-12-27 — 桌面思考态迁移 affectUI Thinking Loader 并补全 Tool Call Card

- **共享 Thinking Loader**：新增 `apps/desktop/src/lib/chat/ThinkingLoader.svelte` 与 `thinkingLoader.ts`（移植自 affectUI Thinking Loader，MIT，源文件见仓库）。八条光线交替明暗转圈；阶段文案切换时旧词上滚淡出、新词下滚淡入（`$effect.pre` 同步切换，`onanimationend` + 400ms 兜底清理退场层）；标签叠加一层仅做 `transform` 的 34% 宽扫光窗口（内层同文案反向平移保持与字形对齐，`mask-image` 柔化边缘，不碰 `background-position` 或宽度）；`done` 时转为绿色对勾（`--online`）并将标签切到 `doneLabel`（函数接收已运行秒数）。支持 `pill` / `plain` 与 `sm` / `md`，`label` 为真实阶段直控（优先级最高），`phases` / `interval` / `phase` / `loop` 保留 affectUI 的定时轮播回退。样式只消费现有语义 token 与 `--duration-*` / `--ease-*`，只动 `opacity` 与 `transform`，并在 `prefers-reduced-motion: reduce` 与 `data-performance="low"` 下冻结光线、隐藏退场标签与扫光层。
- **三处实时思考态与完成态接入**：`RunStatusBar` 非回答阶段改用 `variant="pill" size="sm"` 胶囊（回答阶段保留 `.run-status-caret` 与 `.run-status-label`），`.run-status` 最小高度 28px 以免切换相位时行高跳动；`TurnProcess` 摘要固定一个 Loader 实例，思考阶段显示阶段文案与旋转光线，回答开始或有结果后 `done` 转绿色对勾 + 「查看过程」，历史完成回合同样显示完成态，失败 / 中止回合保留无图标「查看过程」；`ConversationLiveView` 在首个过程 / 正文到达前的回合头等待态保持 `size="sm"` 胶囊。删除旧思考态波浪条 `.timeline-wave-node` / `.timeline-wave-bar`、`.run-status-wave`、`.turn-head-thinking` 样式。
- **Tool Call Card 迁移**（移植自 affectUI ToolCallCard，MIT）：新增 `apps/desktop/src/lib/chat/ToolCallCard.svelte`、`toolCallCard.ts` 与 `toolCallCard.test.ts`。工具调用改为卡片：26px 图标块、等宽工具名（最多 45%，溢出省略）、人类摘要与右侧状态簇；运行中显示环状旋转与 100ms 刷新的十分秒计时，成功显示绿色对勾与最终耗时（不足 1s 显示 ms，60s 内一位小数，之后按分 / 时 / 日阶梯），失败显示红色失败标记与「运行失败」。原生 `<details>` 展开时 Result 区提供结果统计（行数 / exit code / tokens，不含由状态簇负责的耗时）、复制结果按钮（成功后 1.4s 绿色对勾）与既有 diff2html / `CodeViewer` / 终端 / 截图渲染器，保留 32 行预览上限、「打开文件」与「展开全部」。`ProcessActivityItem` 转为 runes 组件并复用 `ToolCallCard`，重试行与分组活动共用同一个 Tool Call Card 外壳；新增 i18n `toolCallResult` / `toolCallCopyResult`。
- **清理过时工具行样式**：移除 `.run-activity-wave-node`、`.process-tool-row*`、`.process-timeline-label`、`.process-tool-title` / `.process-tool-label-text` / `.process-tool-running`、`.process-tool-detail*` 及对应关键帧；全局 reduced-motion / 低性能清单改锁新工具卡状态、卡片体与 Thinking Loader 扫光。
- **工具卡渲染、计时与视觉统一优化**：折叠态 Tool Call Card 不再挂载 `.tool-card-body`，展开时才创建 diff / 代码 / 终端 / 截图渲染器，历史会话加载不计算未展示内容；入场动画改由 `data-animate` 门控（只在挂载后的状态或展开变化时设置），历史卡片初次渲染不重放对勾与卡片体动画。新增共享 `liveActivityClock.svelte.ts`（100ms 单定时器：首个运行卡订阅启动、全部结束或卸载停止），所有运行中卡片与重试行共用同一墙钟，移除各卡独立 interval；重试行与分组活动统一复用 `ToolCallCard`——分组头显示动作名（read / change / search / command）与摘要，子卡去掉重复边框 / 圆角 / 背景并以发丝线分隔，移除旧 `.process-tool-icon` / `.process-retry-*` 样式与悬空 `pulse-wave` 动画。

验证：桌面 `svelte-check` 4225 文件 0 错误 0 警告；`chat-ui.test.mjs` 353 项、`motion-system.test.mjs` / `numeric-typography.test.mjs` / `runes-store-reactivity-guard.test.mjs` 共 10 项通过；定向 `toolCallCard.test.ts`、`activityView.test.ts`、`thinkingLoader.test.ts`、`runStatus.test.ts`、`processPresentation.test.ts` 共 37 项通过；隔离 Vite 页在 WebKit 实测浅色 / 暗色 / 减少动效 / 低性能下的计算样式，验证折叠历史卡初始不挂载卡片体且不重放动画、展开后才挂载渲染器、分组子卡惰性挂载与扁平化、重试卡统一外观、共享 100ms 时钟在多张运行卡间仅创建一个 interval 并在全部结束后清除、状态切换入场动画与截图。未验证：真实桌面窗口与 Tauri 观感走查、隔离实例冷启动走查、完整 Playwright UI（已同步更新 `chat-stream-tail.spec.ts`、`chat-process-timeline.spec.ts` 与 `app-retry.spec.ts` 选择器，未运行）、`pnpm verify:feature` 与原生套件；未重启运行中的服务。既有 `reactive-statement-guard.test.mjs` 的 `EmptyState.svelte` 失败位于本次未改动文件（本次已将转换后的 `ProcessActivityItem.svelte` 移出已知例外清单）。

## 2026-12-26 — 项目会话草稿隔离、回复链接可点击与输入法兼容加固

- **项目会话输入草稿按会话隔离**：`ProjectChat` 用单一 `$:` 镜像块接入 `projectChatStore.draftStore`，键为 `sessionDraftKey("personal", view.selectedSessionId)`，切换会话时加载该会话草稿、输入与附件变更实时写回；发送或编辑重发失败恢复时以提交时捕获的 `sessionId` 为目标，切走期间不会把内容写进新会话的输入框。`view` 取自 `$projectsViewStore` 投影，避免 legacy `$:` 追踪不到跨模块 runes state。
- **AI 回复链接可点击**：`markdown.ts` 注册自定义 `url` tokenizer，裸 URL 在首个 CJK/全角字符处截断并沿用 marked `_backpedal` 处理尾部 ASCII 标点，修复「https://…）。下一句」整段被吞进 href 导致打不开的问题（`RENDER_SCHEMA_VERSION` 升到 6）；`externalHttpUrlFromClick` 不再排除 Cmd/Ctrl/Shift/Alt 修饰键；`ConversationTranscript` 右键命中 HTTP(S) 链接时打开 `FileContextMenu`，提供「打开链接 / 复制链接」。
- **输入法 / 语音输入兼容加固**：`ChatComposerShell` 跟踪 `compositionstart/compositionend`（含 `InputEvent.isComposing`），组合输入期间跳过滚动位移 transform 动画；`ChatView.onChatShortcut` 在 `isComposing || keyCode === 229` 时直接返回，不拦截 IME 组合态按键。微信输入法语音输入停留在「识别中」的根因仍指向输入法版本与 Tauri WKWebView 第三方 IME 限制（见 Tauri #15924、微信输入法 2.2.3 composing 回归反馈），应用侧只做不干扰防护，待实机复测。

验证：桌面定向 `markdown.test.ts`、`markdownLinks.test.ts`、`sessionDraftStore.test.ts`、`composerInput.test.ts` 共 40 项通过；`chat-ui.test.mjs` 348 项通过；桌面 `svelte-check` 4218 文件 0 错误 0 警告。未验证：真实桌面窗口链接点击与右键菜单、微信输入法语音输入实机走查、隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务。

## 2026-12-26 — 文件树展示忽略文件，复制路径与右键菜单补全

- **文件树不再隐藏被忽略的普通文件**：`listProjectTree` 只对目录应用根 `.gitignore` 与共享的 `ALWAYS_SKIP_DIRECTORIES`（`.git`、`node_modules`、构建缓存等），`.env`、`.DS_Store` 等被忽略文件重新出现在树中，`bin/`、`dist/`、`node_modules/` 等目录继续隐藏；`ALWAYS_SKIP_DIRECTORIES` 移到 `inspection.ts` 供搜索与文件树共用。
- **复制绝对路径与相对路径**：预览工具栏更多菜单新增「复制绝对路径」，与「复制相对路径」并列；文件树和改动列表的右键菜单同时提供复制相对路径、复制绝对路径、在访达中显示与用默认应用打开，绝对路径由项目根拼接；菜单 Portal 到 `body`，避免 `.artifact-panel` 入场动画残留的 `translate` 令 fixed 坐标相对面板偏移。
- **隐藏目录可按项目配置**：项目设置新增「隐藏的目录」，默认使用内置依赖/构建缓存列表并隐藏根 `.gitignore` 命中的目录；勾选「自定义隐藏目录」后可逐行覆盖为指定目录名（清空则不隐藏任何目录），取消勾选即恢复默认规则（保存为 `null` 清除覆盖）。配置持久化为 `ProjectRecord.hiddenDirectories`（`projects.hidden_directories` JSON 列，含旧库 `ALTER TABLE` 迁移），`listProjectTree` 按项目配置决定隐藏集合与是否应用 `.gitignore`；默认列表与目录名清洗收敛到 `src/lib/shared/projectHiddenDirectories.ts` 供服务端与桌面共用。

验证：`inspection.test.ts`、`store.test.ts`、`search.test.ts`、`watcher.test.ts` 共 36 项通过（含隐藏目录存储 round-trip、覆盖默认与 `.gitignore` 规则、空列表不隐藏用例）；`chat-ui.test.mjs` 349 项通过（含项目设置隐藏目录控件、API 字段与 `FileContextMenu` Portal 守卫）；桌面 `svelte-check` 4218 文件 0 错误 0 警告；隔离预览在 WebKit 对文件树与改动列表实际右键，菜单坐标与点击位置一致且完整可见。未验证：Tauri 真实窗口右键交互、隐藏目录配置交互走查、隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务。

## 2026-12-25 — 文件面板文本预览与行号复制修复

- **未知扩展文本文件可直接预览**：Project 文件预览以服务端字节判定为准，`matchViewer` 接收 `preview` 状态，`.env.example`、`go.mod`、`go.sum`、`Makefile` 等被判定为 `text` 的文件直接进入 `CodeViewer`；`binary` / `oversized` 才显示系统打开卡片，且卡片原因不再把文本误标成「文件超过预览上限」。空文本文件同样按 `status === "text"` 渲染源码而非系统卡片。
- **复制代码不再夹带行号**：`CodeViewer` 行号改为 CSS `::before` 生成（`attr(data-line-number)`）并禁止选中，按钮内不再有文本节点；跨行选择复制只得到代码正文，点击行号复制 `路径:行号` 的行为保持不变。

验证：桌面 `svelte-check` 4217 文件 0 错误 0 警告；`viewerRegistry.test.ts` 21 项（含新增服务端文本覆盖未知扩展猜测的用例）与 `chat-ui.test.mjs` 344 项（含行号空按钮 / `::before` 与面板 preview 透传守卫）通过；`filePreview.test.ts` 与 `inspection.test.ts` 22 项通过。未验证：真实桌面窗口中的选择复制与文件打开视觉走查、隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务。

## 2026-12-25 — 技能、工具与 MCP 统一搜索路由（可配置决策模型搜索）

- **一套共享搜索路由**：新增 `src/lib/server/agent/tools/decisionSearch.ts`，统一 `skillSearch`、`toolSearch` 与 `mcpInvoke` 的搜索流程：`buildDecisionSearchQuestion` 按目标生成 `none` + `s0..sN` 判定问题，`searchTextCandidates` 复用 camelCase 归一化与关键词打分，`searchWithRouting` 统一执行本地优先、决策模型补充、合并去重与失败回退。三项共享 `searchRouting.decisionModelId`（空值跟随 Auto 所选决策模型）、`timeoutMs` 与 `minConfidence`，并各自拥有 `skills` / `tools` / `mcp` 的 `localEnabled` 与 `decisionEnabled` 开关；默认本地搜索开启、决策模型搜索关闭，关闭时只走本地搜索。
- **决策触发条件与安全回退**：仅当对应项的 `decisionEnabled` 开启，且本地搜索关闭、无结果或没有明确胜出项（技能 40 分阈值，工具/MCP 70 分阈值）时才调用决策模型；模型未选择、未启用、不可用、低置信度、`none`、未知 choice、超时或报错都保留诊断并回退本地结果，不猜测。
- **MCP 工具搜索**：`mcpInvoke` 新增 `action=search`（`query`、`maxResults`），在已加载的 `mcp__` 工具中按名称、描述、关键词做本地搜索，并按路由配置启用决策模型补充；返回匹配工具的描述与参数 schema，响应与 `details` 带 `source` / `diagnostics`；`loadMcp` 与提示词引导先用 `mcpInvoke(action="search")` 或 `action="listTools"` 查找再调用。
- **设置页**：桌面端「模型」设置新增「搜索」标签页（`SearchRoutingSection.svelte` + `stores/searchRouting.svelte.ts`，接口 `/api/desktop/search-routing`）：三项各自切换本地/决策模型搜索，共享选择决策模型、超时与最低置信度，开启决策搜索但没有可用模型时显示警告；技能工作区原有的重复「技能设置」弹窗及旧 `/api/desktop/skills/search` 路由移除。
- **持久化与迁移**：`RuntimeSettings.skillSearch` 收敛为 `RuntimeSettings.searchRouting`；旧 `skillSearch`（含更早的 `api` 端点配置）在加载与清洗时迁移到 `skills` 与共享决策参数并丢弃旧端点/密钥，`/api/settings/skills` 的 GET/PUT 同步返回与接收 `searchRouting`。

验证：服务端定向 91 项通过（`searchRouting.test.ts`、`store.test.ts` 含 save → 新 store load 整对象 round-trip、`skillSearch.test.ts`、`decisionSearch.test.ts`、`toolSearch.test.ts`、`mcpInvoke.test.ts`、`prompt.test.ts`、`frontmatterView.test.ts`）；桌面 `svelte-check` 4217 文件 0 错误 0 警告；`chat-ui.test.mjs` 与 `settings-navigation.test.mjs` 346 项通过；根 `tsc --noEmit` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。既有 `api-transport-guard.test.mjs`（`A2uiAudioCard.svelte`）与 `reactive-statement-guard.test.mjs`（`EmptyState.svelte`）失败位于本次未改动文件。未验证：隔离实例冷启动走查、真实桌面窗口视觉走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件；未重启运行中的服务。

## 2026-12-25 — 桌面端动效系统升级：滑动分段指示与流式跟随调校

- **分段控件滑动胶囊指示器**：`SegmentedControl` 与设置页标签使用共享 `slidingIndicator` action，通过 `clip-path: inset()` 过渡一个覆盖轨道内框的 `.segmented-indicator`（带 `--seg-radius`），支持 `.active` / `aria-selected` / `aria-checked` / `aria-pressed` 选中态，MutationObserver 监听库组件标记变化，挂载与窗口缩放时即时对齐，reduced-motion / 低性能模式下关闭过渡。
- **利落退场与浮层过渡**：新增 `--duration-exit: 130ms` 与 `--ease-exit` 退场 token（面板关闭、记忆追踪抽屉/遮罩、会话历史抽屉/遮罩、Inspector 退场）；新增 `surfaceMotion`（`dockIn/Out`、`toastIn/Out`、`statusRowIn/Out`）驱动转录浮层、Mini App toast 与运行状态条；复制成功显示绿色确认态，运行阶段标签按 phase 重挂载淡入，上下文占用环改用 `stroke-dashoffset` 平滑过渡。
- **跟随滚动与直接操控**：`stickToBottom` 改为解析解临界阻尼跟随（`RESPONSE_SECONDS = 0.2`），每帧从当前位置与速度求解，流式增长可连续重定向且无回弹，后台标签页长帧间隔被钳制；拖动中的输入框档位条与沙箱滑块禁用过渡；开关与悬停显隐按钮改用 `scale` / `opacity` 动效。
- **MCP 已加载工具列表**：`McpServerStatus` / `DesktopMcpItem` 新增 `toolNames`（仅连接成功时暴露），设置页把「已加载工具: N」改为 `<details>` 可展开工具名标签列表，样式与 reduced-motion / 低性能守卫同步。

验证：`apps/desktop/src/motion-system.test.mjs` 与 `chat-ui.test.mjs` 共 350 项通过；桌面定向 `stickToBottom.test.ts`、`mcp.test.ts` 13 项通过；服务端定向 `mcp.test.ts`、`desktopMcp.test.ts`、`mdPreview.test.ts` 42 项通过。未验证：真实桌面窗口动效与设置页展开视觉走查、隔离实例冷启动走查、完整 Playwright UI、`pnpm verify:feature` 与原生套件。

## 2026-12-25 — MD Preview 新增 6 套公众号与大胆风格主题

- **主题从 5 套扩充到 11 套**：新增 3 套适合公众号的 `wechat-green`（微信原生绿）、`editorial-red`（红刊社论）、`ocean-blue`（深蓝简报），以及 3 套更大胆的 `brutalist`（粗野黄黑）、`neon-ink`（霓虹墨夜）、`riso-pop`（孔版波普）；全部保持公众号兼容的全内联样式，不依赖 `<style>`、class 或自定义字体。
- **主题菜单分组与滚动**：主题下拉分为「公众号常用」与「大胆风格」两组，11 项超出矮窗口时在弹层内滚动，主题触发按钮同步显示对应文字标签与色板（`.momo-paper-swatch` 等 11 个 `<id>-swatch` 类）。
- **装饰规则数据化**：`themes.js` 通过可选字段 `h1Bar` / `h2Inner` / `codeWindow` 定义标题色条、章节描边与 macOS 风格代码窗口（圆点、顶部栏、标签如 CODE / TERMINAL / BRIEF / ZINE），`render.js` 按字段是否存在套用，非装饰主题保持纯排版。
- **版本**：内置小程序 `md-preview` 1.2.2 → 1.3.0。

验证：`mdPreview.test.ts` 9 项（覆盖 11 主题 settings 回读及菜单 `data-theme`/色板类名）、`uiDesignBaseline.test.ts` 9 项、`bootstrap.test.ts` 17 项、`chat-ui.test.mjs` 343 项通过；用源码独立 WebKit 渲染 harness 逐一截图核对 6 套新主题的正文/代码块/表格/列表、菜单分组与 11 个触发标签/色板，均无横向溢出与页面错误。未验证：真实桌面应用中的新版小程序——运行中的 `tauri dev` 服务使用 21:58 的旧 `build/index.js`，为避免中断用户服务未执行 `pnpm build`/重启；需重新构建并重启服务后才会加载新主题。

## 2026-12-25 — 文件面板宽屏分栏、预览路径与内联翻页

- **文件面板宽屏分栏与内联翻页**：普通面板宽度 ≥ 480px 时打开文件直接保留列表并在右侧分栏预览，窄侧栏仍为单流预览；单流头部与分栏工具栏始终显示相对路径（长路径保留尾部并用悬浮提示给出完整路径），预览工具栏内联「上一个 / 下一个」及序号，支持 ←/→ 键翻页，覆盖项目「全部」树按可见行顺序、会话附件按列表视觉顺序与改动/搜索结果；返回列表时恢复滚动位置与选中行焦点；预览容器与工具栏聚焦不绘制多余焦点环。
- **右侧工具栏切回文件**：打开小程序后点击右侧工具栏「文件」会退出小程序模式并显示项目文件/预览，不再停留在小程序页面。

验证：`apps/desktop/src/chat-ui.test.mjs` 343 项通过（含新增分栏/路径/翻页结构与样式守卫）；桌面 `svelte-check` 4216 文件 0 错误 0 警告；新增 `tests/ui/artifact-preview-navigation.spec.ts` 隔离实例 WebKit 3 项通过（宽面板分栏路径/树内翻页、窄侧栏路径/不卸载列表的滚动恢复、打开小程序后点击文件按钮切回项目文件）。未验证：`tests/ui/project-file-search.spec.ts` 2 项既有用例失败在本次未改动的逻辑/样式（卡片间距 right 44 与打开文件时既有 `store.closeSearch()` 关闭搜索），未执行完整 Playwright UI、`pnpm verify:feature`、原生重建与真实 Tauri 窗口走查。

## 2026-12-24 — CopilotKit 暗色主题导航与内容分区对比增强

- **CopilotKit 暗色主题分区更清晰**：侧栏与导航底色改为 `#0c0c0f`，内容画布为 `#1c1c23`（卡片 `#24242c`、输入区 `#26262f`、弹层 `#282831`），并联动调整 Secondary/Tertiary 文字、代码块、分组表面与主题预览色块；暗色下导航与内容区通过明确色调差直接区分。

验证：`apps/desktop/src/chat-ui.test.mjs` 342 项通过（新增导航/内容 L* 对比测试）；桌面 `svelte-check` 4216 文件 0 错误 0 警告；`tests/ui/copilotkit-theme-local-check.spec.ts` 已同步暗色 token 期望值但未运行。未验证：桌面原生窗口视觉走查、隔离实例冷启动走查、完整 `pnpm verify:feature` / Playwright UI / 原生套件。

## 2026-12-23 — 文档皮肤扩展、文件面板单流预览与渠道原生交互优化

- **AI 回复新增三套文档皮肤**：在飞书 / Notion 之外增加刊物社论（editorial：衬线长文 × 等宽章节编号 × 拉引 × 三线表）、技术蓝图（blueprint：等宽 `§` 编号 × 虚线分隔 × 批注框 × 网格表）与杂志手账（zine：荧光笔强调 × 描边徽章 H2 × 硬投影便签引用）；五套皮肤共用同一份 `renderMarkdown()` 输出、缓存与 `--md-*` 排版轴，桌面外观设置提供五项选择，Web 仅保留飞书 / Notion。
- **文件面板改为单流预览**：窄侧栏打开文件即进入整面板预览并提供返回文件列表；最大化宽屏使用列表 + 预览分栏且列表可折叠；会话文件按 web / image / doc / code / media 动态分类并支持文件名过滤（超过 5 个文件才显示筛选），缩略图仅用于 5 MB 以内图片且加载失败回退图标；Git 变更拆分为本会话与会话外改动；预览支持上一个/下一个、源码/预览切换、复制内容与自动预览开关。
- **右侧工具栏文件徽标**：文件入口置顶并只统计最近一轮助手产出，未查看时高亮、打开文件面板后转为静默，新一轮用户消息立即清空旧徽标；历史入口移到最后，计划入口使用 Tasks 图标；外部渠道只读会话从镜像消息计算最近产出。
- **Telegram 原生交互**：接入草稿流式输出（rich draft 优先、普通 draft 回退）、消息表情回应（👀 / ⏳ / 👍 / 👎 等状态映射）、富文本与可展开引用，分块在代码块围栏内自动关闭并重开；入站上下文提取回复引用、转发来源、贴纸等信息并对媒体组按 450ms 窗口合并；群组命令菜单、按钮布局优化、回调结果 toast 与 ForceReply 输入提示。
- **飞书交互卡片生命周期**：旧菜单卡与排队提示在任务开始/完成或空闲时自动删除或降级为结果卡，操作菜单附带按 scope/actor 绑定且 10 分钟过期的关闭按钮；卡片回调对同一消息去重，操作结果以 toast 返回并处理过期卡片，慢操作（如压缩会话）单独分支。

验证：渠道定向 60 项（Telegram formatting / interaction / nativeUx / runtime、Feishu runtime / interaction、共享持久任务队列）、技能搜索与设置 74 项、桌面文件助手单测 10 项、`chat-ui.test.mjs` 341 项通过；桌面 `svelte-check` 4214 文件 0 错误 0 警告；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：真实 Telegram / 飞书账号交互、桌面原生窗口视觉走查、隔离实例冷启动走查、完整 `pnpm verify:feature` / Playwright UI / 原生套件。

## 2026-12-23 — 技能搜索改走决策模型、技能设置滚动修复、主题顶栏与 Raft 重做

- **技能搜索改用决策模型**：技能搜索去掉独立 Chat Completions API 配置（provider/model/baseUrl/path/apiKey/maxTokens/temperature），改为调用 Adaptive Thinking 已配置的决策模型：`skillSearch.decision` 保存开关、可选 `decisionModelId`（空值跟随 Auto 所选模型）、超时与最低置信度；技能列表压缩为 `none` + `s0..sN` 选择项，用户意图作为状态，置信度不足、选择 none、未知 choice、超时或未选择可用模型均返回诊断而不猜测。旧持久化中的 `api` 段只迁移开关与超时/置信度，已失效的端点与密钥不再保留；设置清洗与保存拒绝未启用或不存在的决策模型。`skillSearch` 工具与 momLog 事件（`skill_search_decision_result`）、`/api/desktop/skills/search` 契约与桌面技能搜索表单同步更新。
- **技能设置弹窗可滚动**：修复 `.skills-settings-dialog` 被零特异性 base 覆盖且 `.skills-form` 高度链断裂导致矮屏裁切的问题；对话框按视口最大高度约束，表单作为收缩 flex 子项，内容区独立滚动并保留固定保存栏。
- **删除技能设置中的「技能草稿」面板**：移除设置弹窗中的 `SkillDraftsSection` 与对应桌面 API 包装；服务端技能草稿（记忆候选、自动保存与提升）保留。
- **主题正文顶栏不再全透明**：移除全部主题 family 的 `[data-theme-region="header"]::before` 透明覆盖，普通主题继承共享半透明玻璃；Material / Messenger 配方使用更明确的高不透明度模糊玻璃，Retro 与平面海报家族（brutalism / blueprint / terminal / win98 / system6 / raft）改为按 `--header-bg` 不透明绘制；新增 `chat-ui.test.mjs` 守卫禁止透明顶栏。
- **Raft 主题按 Raft Workshop 重做**：奶油底、亮黄顶栏（深色为墨色顶栏配黄色分隔线）、墨色粗边框、硬偏移阴影与方角；新增 `recipes/editorial.css`（Raft 作用域）统一主按钮粉底黑框硬阴影、次按钮白底黑框、卡片/对话框/输入框/字段标签与 hover/press 物理位移；聊天消息改为助手无气泡纯文本、用户消息白色硬边框卡片，侧栏选中行保留粉色选中态。

验证：`searchSettings.test.ts`（含旧 `api` 迁移与模型校验）、`store.test.ts` 全量 30 项（含技能搜索设置 save → 新 store load 整对象 round-trip）、`sanitize.test.ts`、`adaptiveThinking.test.ts` 与新增 `skillSearch.test.ts` 共 74 项通过；桌面 `svelte-check` 0 错误 0 警告；`chat-ui.test.mjs` 339 项通过（含新增弹窗滚动与顶栏透明度守卫）；`settings-navigation.test.mjs` 通过，`api-transport-guard.test.mjs` 仅剩既有 `A2uiAudioCard.svelte` 直接 fetch 失败；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。通过静态隔离页面用 Chrome 截图核对了 Raft 亮色聊天主界面、对话框/按钮/输入框以及 480px 高度下技能设置弹窗的滚动与固定底栏。未验证：真实桌面原生应用内全主题逐一切换与隔离服务冷启动走查（未重启运行中的服务），完整 `pnpm verify:feature` / Playwright UI / 原生套件未执行。

## 2026-12-23 — 跨渠道通知直达会话、右侧工具栏与桌面界面细节修订

- **跨渠道通知直达具体会话**：`buildCrossChannel` 按 `channel|botId|chatId|sessionId` 分组统计回复数与最新时间，按最新回复倒序最多输出 8 个会话；handover 接口通过 `resolveExternalSession` 解析外部渠道会话的桌面不透明会话 id、标题与摘要，写入 `DesktopHandoverCrossChannel.sessions` 并由通知写入器同步到 `cross-channel` 通知 payload（无会话时保持旧聚合结构）。桌面端 `crossChannelSessions` 解析 payload，首页卡片、通知中心与 A2UI 表面在单会话时显示摘要并直接「查看对话」，多会话时逐条展示会话按钮（卡片最多 4 个、通知页最多 6 个，超出提供「全部历史」），打开后跳转对应外部会话并按需标记已读。
- **右侧常驻工具栏**：新增 `RightUtilityRail.svelte`，把对话历史、任务计划、执行摘要、文件与小应用收拢为右侧 rail，顶栏后台任务入口与非会话上下文的 rail 项按上下文隐藏；`ChatView` 新增 `history` / `miniapps` 检查器类型，侧栏移除计划看板与小应用入口、输入框上方文件按钮和历史抽屉、`MiniAppsQuickMenu` 与 `ProjectDetail` 的快捷菜单/文件按钮；对话历史复用 `ConversationBrowserDialog` 的 `inspector` 模式。`MiniAppsInspector.svelte` 提供搜索、收藏、最近、全部应用分组、最近使用与收藏持久化以及启动台入口；布局宽度预算扣除右侧 rail，窄屏打开检查器时自动折叠侧栏。
- **任务计划检查器与看板视觉升级**：`SessionPlanInspector` 读取桌面看板（`doing` / `todo` / `done` 标签、数量、空态、刷新按钮与进行中计划卡），支持跳转计划板或打开所选计划；`KanbanBoard` 增加阶段色点、卡片进度条/完成态、等待原因、拖拽态、空列占位、待办列头部新增按钮与卡片标签/目标整理。
- **自动化任务、技能与设置界面细节**：任务分类计数、任务行下次运行提示、统计条分段与状态点、下一项日程卡片布局和紧凑操作按钮；技能列表启用开关移到卡片头部、来源/排序筛选并排、维护/草稿/安装/编辑对话框统一关闭按钮与紧凑按钮；补充安装名称提示文案。

验证：服务端 `desktopHandover.test.ts` / handover 路由 `server.test.ts` 35 项通过；桌面 `homeAdapters.test.ts` / `homeNotificationView.test.ts` 13 项通过；桌面 `chat-ui.test.mjs` / `settings-navigation.test.mjs` / `reactive-statement-guard.test.mjs` / `runes-store-reactivity-guard.test.mjs` / `api-transport-guard.test.mjs` 共 346 项中 344 项通过，2 项为既有基线失败（`A2uiAudioCard.svelte` 直接 fetch、`EmptyState.svelte` 动态组件），非本次改动引入；桌面 `svelte-check` 4211 文件 0 错误 0 警告；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：桌面原生窗口内右侧工具栏、看板、技能与通知卡片视觉/交互走查，隔离实例冷启动走查，完整 `pnpm verify:feature` / 完整 Playwright UI / 完整原生套件。

## 2026-12-22 — 会议纪要 P1/P2：实时字幕浮窗、系统音频、翻译、导入与导出

- **说话人区分与多句转写**：STT 返回带 `speaker` 的 `segments` 时，一个音频分块会保存多条带说话人与相对时间戳的逐字稿（不再受 `utterances.chunk_id UNIQUE` 限制）；数据库升级到 schema v3，v2 → v3 先在同目录生成带时间戳的数据库备份（含 WAL/SHM），再原地迁移保留会议、逐字稿、音频与转写，并新增 `meetings.translation_target` 与 `utterances.translation` 字段；不兼容的旧版本改为备份后重建，不静默丢弃。
- **实时字幕与桌面浮窗**：会议现场新增每 1 秒增量游标轮询（`GET /meetings/:id/live?since=`），录制期间实时显示最近字幕（说话人 / 原文 / 译文）；桌面端新增 `captionWindow` 宿主能力与置顶透明底部居中的独立字幕窗口（`caption_window_show/hide/state`，加载 `index.html?window=captions` 的 `CaptionWindow.svelte`），字幕浮窗只在桌面端可用，关闭会议、切换页面或销毁面板时隐藏。宿主协议 `molibot-miniapp-host-capability` v1 新增 `captions.show`（最多 4 行、字段有界）与 `captions.hide`。
- **双语字幕翻译**：创建会议或历史详情可选择字幕目标语言并修改；转写完成后异步、分批、限并发调用文本模型翻译并持久化，失败行可重试，目标语言切换会清理失败记录重新安排；纪要生成、转写与翻译共用有界 AI 槽位，避免相互饿死。
- **系统音频与静音跳过**：开始录音前可选麦克风或系统音频；桌面 Rust 采集支持 `source: "microphone" | "system"`，系统模式按回环设备名选择输入设备，找不到时返回可操作错误（提示安装 BlackHole 等回环驱动并路由会议输出）；原生采集按约 4 秒分块并在分块近静音时标记 `silent`，上传与音频路由转发该标记，服务端对静音块直接完成并跳过 STT；控件、宿主协议与协调器同步扩展。
- **导入本地音频**：新增「导入录音」，浏览器端 `decodeAudioData` + `OfflineAudioContext` 混合单声道并重采样到 16 kHz，按 60 秒分块上传原始二进制（`/chunks` 声明 25 MiB 上传上限），完成后调用 finish 并进入历史详情；支持最大 400 MB / 6 小时，失败清理刚创建的会议。manifest 升至 2.6.0，内置打包同步注册 `ui/export.js`。
- **打印与导出补齐**：新增无第三方依赖的 DOCX 导出（存储型 ZIP + OOXML，转义 XML、支持标题/列表/加粗、剥离证据标记、包含说话人与译文），桌面端通过原生保存对话框落盘（普通浏览器回退下载）；新增 macOS `afconvert` M4A/AAC 导出并缓存、非 macOS 返回不可用；既有打印/HTML 导出保留。
- **模型配置与 ModelScope**：设置、Provider 管理/提交、共享类型新增可选 `sttPath`（独立语音转写路径，不影响聊天路径），桌面 Provider 表单提供输入；引导预设新增 ModelScope/魔搭（`https://api-inference.modelscope.cn/v1`，默认 `Qwen/Qwen3-32B`）；修复 OpenAI 兼容 Provider 与 STT URL 在 baseUrl 已含 `/v1` 时重复拼接 `/v1/v1` 的问题，并保持设置持久化 round-trip。

验证：`meetingNotes.test.ts` / `bootstrap.test.ts` / `uiDesignBaseline.test.ts` 共 47 项通过（覆盖 schema v2→v3 备份迁移、多句/说话人、静音跳过、增量 live、翻译目标与失败重试计划、M4A、DOCX ZIP/OOXML、源守卫与内置 `export.js` 注册）；定向服务端回归（宿主能力、音频路由、Provider、STT、URL 拼接、设置 round-trip、manifest、HTTP 路由）88 项通过；桌面 `providerPresets.test.ts` / `api.test.ts` 119 项通过；桌面 `svelte-check` 4209 文件 0 错误 0 警告；Rust `caption_window` 1 项、`audio::meeting_capture_tests` 3 项、`miniapp_protocol` 11 项通过且 `cargo check --bins` 成功；在隔离临时构建上运行 WebKit Playwright `tests/ui/miniapp-meeting.spec.ts` 2 项通过（实时字幕、失败重试、导入、说话人、字幕翻译、DOCX/M4A 下载，均连真实隔离服务与脚本化模型）。未验证：真实 ModelScope/第三方 STT/文本 Provider 联网调用、真实麦克风与 BlackHole 等系统回环硬件采集、真实 Tauri 字幕浮窗与原生保存对话框的视觉/交互走查、Word 打开 DOCX 与 M4A 播放器播放、桌面原生应用重建（未打断用户运行中的实例）、完整 `pnpm verify:feature` / 完整 Playwright UI / 完整原生套件。已知既有未改文件 `apps/desktop/src/lib/a2ui/components/A2uiAudioCard.svelte` 会使 `api-transport-guard` 失败，非本次改动引入。

## 2026-12-21 — 会议纪要小程序可用性补齐（语言、手改纪要与打印导出）

- **会议语言选择**：会议纪要 UI 顶栏新增会议语言选择（自动识别 / 中文 / 英文），创建会议时作为 `language` 写入会议并进一步传入每个音频分块的转写请求；历史自动识别继续累积识别到的语言列表。
- **纪要手动编辑**：历史详情纪要区新增编辑按钮，打开内联编辑器后可保存或取消；`PATCH /meetings/:id` 支持同时或单独更新 `title` 与 `summary`（清除旧错误），录音 / 暂停 / 收尾 / 总结中的会议拒绝修改纪要并返回 409，超长（>200,000 字符）或空标题返回 400。编辑期间轮询刷新不会覆盖编辑器，保存或取消后重新加载详情。
- **打印 / 导出打印版**：历史详情操作区新增「打印 / 导出打印版」，生成自包含 A4 打印 HTML（纪要 Markdown 轻量渲染、去除证据标记、逐字稿与时长元信息、页面内打印按钮与打印样式），通过宿主机 `file.save` 能力调用原生保存对话框（manifest 声明 `fileSave`，版本 2.4.0 → 2.5.0 触发内置应用更新）；仅普通浏览器打开时退回 Blob 下载，桌面端保存失败会显示错误而不是假装成功。
- **实时纪要不再被转写队列饿死**：`scheduleLiveNotes` 不再等待转写队列完全清空，在 AI 并发池有空位时即可安排阶段性纪要，持续录音期间实时纪要也能产出；新增回归用例覆盖队列持续非空时 live notes 仍生成。

验证：`meetingNotes.test.ts` 16 项与 `uiDesignBaseline.test.ts` / `manifest.test.ts` / `bootstrap.test.ts` 共 50 项通过（覆盖语言透传、PATCH 持久化/409/400/404、实时纪要调度回归、UI 源与 manifest 守卫）。未验证：扩展后的 `tests/ui/miniapp-meeting.spec.ts` 未运行、桌面原生 `file.save` 保存对话框与打印样式实际视觉走查、隔离实例冷启动走查、`pnpm check`（本次仅改 `.js` / `.mjs` 运行时文件，未重跑）及完整 `pnpm verify:feature` / Playwright UI / 原生套件。

## 2026-12-21 — Codemode 嵌套工具结构化结果修正

- **结构化结果契约对齐**：`createCodemodeTool` 的 `executeTool` 在模型内部工具与普通工具两条返回路径上补充 `structured: true`，与 `bridge.agent()` 声明的 `structuredOutputSchema` 一致；Codemode 脚本不再只收到 `textOf(structuredOutput)` 的空字符串，`models.classify()` / `models.generateImages()` 及其他嵌套工具的结构化返回值可被脚本正常读取（修复 `gen.output[0]` 读取失败导致生成图片未展示）。
- **回归**：`codemode.integration.test.ts` 15 项通过，覆盖模型分类/生图返回值与图片展示、超大图片落盘引用、应用工具禁用、审批续跑、预算、只读重放安全标记。

验证：`codemode.integration.test.ts` 15 项通过；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：真实模型 Provider 生图调用、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-20 — 工具发现、记忆工具与会话上下文重放优化

- **延迟工具无桩加载**：`createDeferredToolEntry` 只返回 `DeferredToolEntry`，删除 `createDeferredToolStub` 与延迟占位桩；初始工具表不含未加载延迟工具，调用前必须通过 `toolSearch` 加载。`getActiveTools()` 顺序改为内置 `tools` → `featureTools` → `piExtensionTools` → 已加载 `deferredTools`，使加载新工具时只追加、不重排已有前缀，稳定 Provider 缓存前缀（`deferredToolsStability.test.ts` 覆盖）。
- **提示词与工具注册单一来源**：`src/lib/shared/agentToolNames.ts` 新增 `BUILTIN_DEFERRED_TOOL_NAMES` 与 `getBuiltInDeferredToolNames({ channel, includeFollowUp })`，同时驱动 `<available-deferred-tools>` 与 `createMomTools` 延迟工具注册：新增延迟 `conversation_search`；`followUp` 仅在 `options.project?.id || options.submitKanbanReceipt` 时注册；Web 渠道注册延迟 `render_ui` 并由 `prompt-channel.ts` 指示先 `toolSearch({ query: "select:render_ui" })`；Mini App 工具不再暴露占位桩。
- **`read` 直接处理文档**：`read` 识别 `SUPPORTED_DOCUMENT_EXTENSIONS`（`.pdf` / `.docx` / `.xlsx`）并委托 `runDocExtract` / `renderDocExtract`，新增 `ocr: "auto" | "force" | "never"` 参数与 `hostWideAccess` 路径守卫透传；`docExtract` 不再是独立延迟工具，补充提示逻辑也排除这类文档。
- **文件搜索与工具 schema 收敛**：`createFileSearchTools` 仅创建 `grep` / `find`（移除 `ls`）；`createMomTools` 通过 `exposeFileSearchTools = policy.executionTarget !== "host" || policy.readOnly || permissionMode === "plan"` 控制是否暴露，宿主完整访问时由 `bash` 承担搜索。`bash` 压缩描述并仅在 `!hostFullAccess && executionTarget !== "none"` 时将 `hostApproval` 纳入 schema；`subagent` 任务项移除冗长描述、保留并行/串行说明。
- **记忆工具合并**：`createMemoryTools` 仅重建 `memory_read`（`recall | read | list_index`，缺省根据 `path` / `id` / `query` 推断）与 `memory_write`（`save | forget`）；`MemoryWriter` 与敏感事实提议保留，写回执 `writeReceipt.ts`、引用命中 `referenced.ts`、提示词与记忆网关文案、`toolPolicy.ts`（串行执行与提醒意图拦截）、`toolClassification.ts`、`sideEffectClassification.ts`、`runSummary.ts` 与 `agentCapabilities.ts` 全部适配，`memory_read` 为只读且 `replay-safe`；`expandLegacyDisabledToolNames` 将 `memory` / `save_memory` / `forget_memory` 映射为 `memory_write`，`recall_memory` / `read_memory` / `list_memory_index` 映射为 `memory_read`。
- **模型上下文与展示文本分离**：`SessionMessageEntry` 新增 `modelContent`，`Runner` 在持久化用户消息时写入 `promptInput.modelMessage`；`BuildMessagesOptions { modelContent?: boolean }` 贯通 `buildMessagesFromSessionEntries` / `sessionEntryMessage` / `loadContext` / `loadRecordedRunContext` / `loadContextForRun`，Runner 的模型上下文重建统一传 `{ modelContent: true }`，展示读取仍返回纯 `message`，旧条目回退原内容（`session.test.ts` / `storeModelContent.test.ts` 覆盖）。
- **技能草稿元数据本地化**：`runner.ts` 的技能草稿元数据调用本地确定性 `buildSkillDraftMetadata`，删除 `skillDraftSubagent.ts` 及对应子智能体元数据/用量接线。

验证：服务端定向 303 项（302 通过、1 跳过、0 失败）：`deferredToolsStability` / `index` / `memory` / `read` / `bash-output` / `fileSearch` / `codemode.integration` / `mcp` / `prompt` / `storeModelContent` / `session` / `dreaming.eval` / `settings/store` / `settings/sanitize` / `sessions/store` / `sessions/sessionInbound` / `channels/shared/idleCompaction` / `channels/shared/projectRunnerRouter` / `app/desktopConversations` / `app/desktopTrace` / `app/externalSessionMetadata` / `routes/api/sessions` / 项目会话路由；桌面定向 188 项与 `project-sidebar.test.mjs` / `chat-ui.test.mjs` 337 项通过；桌面 `svelte-check` 4208 文件 0 错误 0 警告；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：真实 Provider 的 Prompt Cache 命中率差异、隔离实例冷启动走查、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-20 — 项目会话排序失真与空闲自动压缩边界修正

- **会话解析不写 `updatedAt`**：`SessionStore.getOrCreateConversation` 复用既有项目/Web/渠道会话时直接返回，不再写入当前时间；只有新增消息或显式会话活动才推进 `updatedAt`，项目会话列表不会再因为空闲压缩扫描等只读解析把无新内容的会话顶到最前。
- **项目会话排除空闲自动压缩**：`BaseChannelRuntime.runIdleCompactionSweep` 在 `resolveTarget` 之前跳过所有 `getChannelBinding` 命中的项目绑定会话，并在解析结果带有 `project` 时再次跳过；普通 Agent/渠道会话继续按渠道实例的 `idleCompaction` 配置运行。修复了此前仅跳过“绑定但未固定会话”的项目聊天、仍会压缩并改写已固定项目会话时间戳的问题。
- **压缩冷却与前提**：`MIN_CHANNEL_IDLE_COMPACTION_MINUTES = 5` 统一用于设置解析、清洗和运行时 `minIdleMs` 强制下限；`inspectIdleCompactionCandidate` 继续按上次 `compaction` 之后的 `messagesSinceCompaction` 判断，少于 2 条新消息不触发压缩，设置页提示同步说明“至少 5 分钟”“压缩后有新消息才再次压缩”“项目会话不参与自动压缩”。

验证：服务端 `idleCompaction.test.ts` / `projectRunnerRouter.test.ts` / `sessionInbound.test.ts` 14 项、`settings/store.test.ts` / `sanitize.test.ts` 49 项通过（覆盖解析目标不改 `updatedAt`、项目会话跳过压缩且不写时间戳、压缩后无新消息不重复、5 分钟下限钳制）；桌面 `svelte-check` 0 错误 0 警告；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：桌面设置页新文案的实际界面走查、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-20 — 项目会话列表定时兜底刷新与 MCP 断线自动重连

- **项目会话列表实时化**：`ProjectTree` 接入窗口感知的 `ActivityScheduler`（`projectSessionListActivityPolicy`：5 秒起步、最长 30 秒，隐藏窗口暂停、重新可见或窗口获得焦点立即刷新），定时刷新已展开项目的会话列表；标题区新增「刷新项目会话」按钮可强制刷新全部项目。`projects.svelte.ts` 新增 `refreshProjectSessionLists`，列表内容未变化时保留原数组，避免轮询触发无谓重排与动效。
- **MCP 断线后台重连**：`McpToolRegistry` 为已启用但断开/连接失败的服务维持指数退避重试（2 秒起步、因子 2、上限 60 秒，`unref` 定时器），连接成功后清空重试，禁用或删除服务时停止重试；配置修改同步到等待重试的连接，显式重连失败仍按原样返回错误并继续后台重试。`McpSection` 在页面可见期间轮询连接状态摘要，后台重连成功后就地更新为「已连接」，且不会触发强制重连或以迟到轮询覆盖正在进行的操作结果。

验证：服务端 `mcp.test.ts` 25 项通过（含断线自动重连、HTTP 服务后启动自动重试、禁用后停止重试 3 项新增用例）；桌面 `mcp.test.ts` / `projectsStore.test.ts` 11 项、`project-sidebar.test.mjs` / `chat-ui.test.mjs` 共 337 项通过；桌面 `svelte-check` 0 错误 0 警告；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 的 node_modules 基线错误。未验证：桌面原生窗口内项目侧栏刷新与 MCP 页面的实际视觉/交互走查、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-19 — 左侧 Agent 列表按运行中 / 未读 / 最近会话智能直达

- **点击路由规则**：新增 `resolveAgentSidebarClick`（`apps/desktop/src/lib/chat/agentSidebarClick.ts`），点击左侧 Agent 分组条目时按顺序决策：当前已在同 Agent 可见会话中 → 进该 Agent 首页；当前已在该 Agent 首页 → 保持首页；否则取最新开始运行中的会话 → 默认 Agent（Momo）首页有卡片时进首页 → 最新完成的未读会话（按 `completedAt` 倒序）→ 最近 60 分钟内（含边界）最新 AI 回复的会话 → Agent 首页。运行中/未读/最近候选均排除房间与非 conversation 用途，未读完成通知排除项目会话、其他 Agent 与已读行；最近窗口以持久化 `lastAssistantAt` 为准，用户消息和元数据修改不参与排序。总览、Agent Team 与项目入口不经过该路由。
- **桌面接线与数据核对**：`AgentNavigation` 新增 `onSelectAgent`（默认回退 `onAgent`），仅 Agent 行 toggle 使用；悬停“新对话”仍直接 `openAgentChat`。`ChatView.openAgentFromSidebar` 先判定当前可见会话/首页上下文，再并发刷新该 Agent 会话、Agent 活动、Momo handover 与非 Momo 未读通知；Momo 在无运行中会话时再读取通知与计划并用共享投影判定 `momoHasCards`。选中的会话若不在本地缓存会补入列表，未读列表同步后由 `openSession` 标记已读；请求以递增 token + endpoint/generation/connectionReady 防止快速连点与断连后的迟到响应串台。
- **首页卡片共享投影**：新增 `deriveHomeDeskCards`（`homeDeskCards.ts`），统一 `AgentHomeInbox` 与点击路由的判断：过滤 `memory-review` / `session-completed`，`action-required` 取有 live pending 或 `actionOpens` 的条目，计划排除项目、归档、取消、完成及 pending/action 引用项，记忆入口按待确认与技能草稿计数；`hasCards` 与首页渲染保持一致。
- **导航字段与索引**：`Conversation.lastAssistantAt` 随 assistant 消息写入、更新、截断与 fork 维护，旧 Web 会话从消息行回填；`SessionDisplayMetadata.lastAssistantAt` 由外部上下文日志派生并参与 sidecar 比较，旧外部会话投影回退 `updatedAt`。`DesktopConversationItem` 新增 `agentSessionId` / `lastAssistantAt`，`DesktopAgentActivityRunItem` 新增 `sessionId`；`listDesktopAgentConversations` 的 `sessionId` 过滤同时匹配原始运行时 id，使运行中/未读通知可关联外部渠道会话。

验证：桌面 `agentSidebarClick.test.ts` / `homeDeskCards.test.ts` 15 项通过（覆盖当前会话/首页、多个运行中取最新、外部原始 id 匹配、Momo 卡片优先于未读/最近但不压过运行中、未读按完成时间、未读优先于最近、AI 回复时间排序与 60 分钟边界、房间/项目排除、首页卡片过滤）；`chat-ui.test.mjs` 334 项通过；服务端 `desktopTrace.test.ts` / `desktopConversations.test.ts` / `externalSessionMetadata.test.ts` / `sessions/store.test.ts` 共 77 项通过（含 `lastAssistantAt` 重载/回复/编辑/截断/fork、外部元数据与原始 sessionId 查询）；桌面 `svelte-check` 0 错误 0 警告。未验证：桌面原生窗口与隔离实例冷启动后的真实点击走查、断连恢复与侧栏视觉联动、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-19 — 会话累计用量在回合中实时刷新

- **底部统计行实时刷新**：`SessionRuntimeRegistry` 条目在控制器进入 `sending` 时启动 1 秒轮询 `loadUsage`（主 Chat 走 `loadDesktopSessionUsage`，Project Chat 走 `loadDesktopProjectSessionUsage`），调用会话详情接口的 `usageOnly=1` 只取 `usageTracker.getSessionUsage` 汇总并写回 `entry.usage`；回合结束停止轮询并由既有 transcript reload 写入最终值，保留失败时上一次快照；`ConversationController` 新增 `onSendingChange` 宿主钩子，entry dispose 时清理定时器并丢弃迟到响应。
- **统计页复用同一用量**：`ContextWindowReport` 移除私有 `polledSessionUsage`，`sessionView` 直接来自传入的 `sessionUsage`（由运行时条目更新），与输入框底部统计行保持同一口径与刷新节奏。

验证：服务端 `sessions/server.test.ts` 与项目会话路由 `server.test.ts` 共 4 项通过；桌面 `api.test.ts` 116 项（含运行中轮询与停止、`usageOnly` 请求路径用例）、`conversationController.test.ts` / `chatSessionStore.test.ts` / `contextWindowView.test.ts` 共 32 项、`chat-ui.test.mjs` 334 项通过；桌面 `svelte-check` 0 错误 0 警告。未验证：桌面原生窗口内运行中回合的实际视觉走查、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-19 — 插件分类、本地导入、宿主桥接与通用轮询触发器

把插件契约从“设置动作”扩展为可声明触发器和宿主能力，并补上本地安装与执行历史：

- **插件分类与触发器契约**：`MolibotPluginManifest` 新增 `category`（`PLUGIN_CATEGORIES`：`trigger` / `agent` / `publishing` / `observability` / `integration` / `general`，缺省 `general`）与 `trigger`（`mode: "poll"`、`action`、`intervalConfigKey`、`defaultIntervalMinutes`、`minIntervalMinutes` / `maxIntervalMinutes`、`timeoutMs`、`timeoutConfigKey`）；`manifest.ts` 严格校验字段、取值范围和 `action` 必须出现在 `runtime.actions`。能力声明新增 `catalog:read`、`mcp:invoke`、`kanban:submit`。
- **能力门控的宿主桥接**：`createPluginHostBridge`（`src/lib/server/plugins/contract/hostBridge.ts`）通过 worker IPC（`scripts/runtime/plugin-settings-worker.mjs` 的 `context.host`）向插件暴露 `listProjects`、`listAgents`、`mcp.listServers/listTools/call`、`kanban.hasExternalId/submit`；每次调用检查 manifest 声明能力，`kanban.submit` 自动加 `<pluginId>:` 前缀并在缺少 `projectId` / `workDir`、项目或 Agent 无效时拒绝；`actionHost.ts` 把超时与中止信号接到桥接。
- **通用轮询调度与执行记录**：`taskScheduler.ts` 新增 `plugin-trigger-<pluginId>.json` 托管 owner 事件（启用插件时写入/禁用时移除，周期从 `intervalConfigKey` 配置读取并夹在 `minIntervalMinutes` / `maxIntervalMinutes` 内）；运行时内部事件 `plugin-trigger` 调用插件的 trigger `action`，按 `timeoutConfigKey`（秒）或 `trigger.timeoutMs` 设置超时；`triggerRuns.ts` 以原子写维护 `trigger-runs.json`（保留最近 50 条，错误截断 1000 字符），定时、手动同步与测试执行都会记录，供详情页展示最近 20 条。启用/保存设置/导入/卸载/删除配置路由同步注册或关闭事件。
- **本地目录导入**：新增 `POST /api/settings/plugins/contract/install` 与 `installContractPluginFromDirectory`（`install.ts`）：校验 manifest、拒绝安装根目录及其父目录和符号链接、限制 64 MB、跳过 `.git` / `node_modules` / `.DS_Store`，先写入同级 staging 再替换，替换已有插件前保留时间戳备份，内置插件由仓库提供不可覆盖，重复选择已安装目录时原位校验不复制；桌面设置页新增「从本地目录导入」（Tauri 目录选择器，非 Tauri 环境退化到手输路径）与成功/失败消息。
- **桌面插件页**：插件列表按 `core → trigger → agent → publishing → observability → integration → general` 分组展示并带分组说明；触发器插件详情页新增「执行记录」区域，显示当前调度状态与最近运行的状态、来源、时间、耗时、扫描/命中/新建/跳过统计及错误，可手动刷新；保存设置/密钥后原地刷新详情，不再重新打开页面。
- **内置 Twitter Likes Trigger 插件**：`package/twitter-likes` 0.2.0（`category: trigger`，能力 `catalog:read` / `mcp:invoke` / `kanban:submit`）通过 MCP server 的工具拉取 Twitter/X 点赞，支持 `x_article`（默认，仅 X Article）/ `auto` / `url_only` / `all` 筛选、最小正文长度、链接堆与截断推文识别、`seen-ids` 去重（保留 2000 条）与批次哈希 `externalId`，把一次新增文章合并成一张计划看板任务；带自定义 `promptTemplate`、完成条件、`autoStart`、`humanAcceptance` 配置页。内置插件清单（`builtinBootstrap.ts`、`release-bundle`、Dockerfile、`bin/molibot-release.sh`）与 `cloudflare-html` 0.1.1 / `external-subagent` 0.4.2 / `github-issues` 0.2.2 / `trace-viewer` 0.1.1 一并更新。

验证：`install.test.ts`、`triggerProtocol.test.ts`、`builtinBootstrap.test.ts`、`kanbanRuntime.test.ts`、`plans/server.test.ts` 共 57 项通过；`release-bundle.test.mjs` 5 项通过；桌面 `svelte-check` 0 错误 0 警告；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：桌面原生窗口的插件导入/执行记录视觉与交互走查、真实 MCP Grabby 与 Twitter 拉取、完整 `pnpm verify:feature` 与 Playwright/原生套件。

## 2026-12-19 — 看板排队任务留在 Todo、会话按需创建与实时上下文用量

- **排队任务投影**：`STAGE_BY_STATUS` 将 `queued` 映射到 `todo`，`boardPage` 的 Todo 状态集合改为 `planned + queued`、Doing 移除 `queued`；看板 Todo 卡片显示「排队中」标签，`allowMove` 禁止将排队任务拖入 Doing（等待执行位领取）。
- **会话按需创建**：`createKanbanTaskWithConversation` 只创建任务，不再预分配可见会话；`ensureKanbanTaskConversation` 在任务实际领取项目执行位开始运行时由 `DurableExecutionRuntime.onKanbanSessionEnsure` 调用，幂等创建主会话与 Team 成员只读子会话并补写任务 brief 与待处理输入；`KanbanStore.bindConversation` 绑定会话但不提升执行版本。
- **实时上下文用量**：Runner 在 `message_end` 携带 usage 时发出 `assistant_usage` 事件；`DurableExecutionRuntime.onAttemptUsage` → `updateDurableConversationUsage` 在轮次结算前更新进行中响应消息的 `usage` / `model`。桌面 `ContextWindowReport` 在发送中或存在 `running` 消息时视为实时并按 1 秒轮询；无当前窗口快照但有会话累计用量时展示累计总量，无数据时显示 `contextPanelEmpty` 空态，无当前快照时不渲染窗口块图。

验证：`kanbanRuntime.test.ts` 新增「运行中轮次在结算前转发 `onAttemptUsage`」用例，`plans/server.test.ts` 覆盖延迟会话创建、幂等性与排队输入回放，连同插件/内置包用例共 57 项通过；桌面 `svelte-check` 0 错误 0 警告，`contextWindowView.test.ts` 8 项通过；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：桌面原生窗口内排队标签与上下文面板的视觉走查、真实长任务运行中的用量刷新、完整 `pnpm verify:feature`、Playwright UI 与原生套件。

## 2026-12-17 — 执行摘要检查器：子智能体任务与作用域后台任务统一视图

用统一的「执行摘要」替代原先只覆盖后台任务的会话内停靠面板，补齐子智能体任务可见性：

- **摘要入口与气泡**：会话身份栏右上角由 `TerminalSquare` 改为 `ListCheck3`「执行摘要」入口，当前作用域存在子智能体调用或后台任务、或检查器已打开时显示；有运行中项时显示活动点与数量。点击弹出摘要气泡，分「子智能体」「后台任务」两块显示运行中/完成/失败统计与前 3 个子智能体名称徽标，点击任一块打开右侧执行摘要检查器，或跳转全部后台任务工作区。
- **执行摘要检查器**：`SessionActivityInspector` 作为共享右侧检查器的新模式（`session-activity`），含「子智能体」「后台任务」两个标签页；支持刷新、按当前作用域（会话 / 项目 / 房间 / Agent）请求数据、展开子智能体详情（状态、耗时、模型、任务、输出摘要、错误）、跳转所属会话，以及从「后台任务」标签页进入全部后台任务工作区。移除输入框上方的 `SessionBackgroundJobsPanel` 停靠面板及普通对话、外部渠道、项目会话、房间中的重复接入。
- **作用域解析**：`ChatView` 按当前面板计算活动作用域：项目面板取选中会话或项目，房间面板取选中会话或房间，普通对话/外部渠道取当前会话，否则取当前 Agent；`BackgroundJobsWorkspace` 打开时也按当前 Agent 过滤。
- **子智能体任务 API 与 trace 摘要**：新增 `GET /api/desktop/subagent-tasks`（支持 `sessionId` / `agentId` / `projectId` / `roomId` / `limit`），从 `subagent_task` trace fact 去重（运行中优先）、过滤回收站会话，并投影任务/结果/错误/模型预览；Subagent 工具写入 `taskPreview`、`resultPreview`、`errorMessage`、`model` trace 字段。
- **后台任务作用域过滤与清理**：`GET /api/desktop/background-jobs` 新增 `agentId` / `projectId` / `roomId` 过滤并默认排除回收站会话；会话进入回收站时立即移除其关联后台任务（含外部会话原始 id 与规范化 id），清理房间时同步移除房间内会话及房间关联后台任务。
- **Computer Use 活动上报**：主 Runner 的 `tool_execution_update` 进度文案转发给 `ComputerUseActivityTracker`（截断首行作为任务文案），Subagent 运行过程补齐 Computer Use 的启动/进度/结束/清理生命周期上报。

验证：服务端 `desktopSubagentTasks.test.ts`、`desktopBackgroundJobs.test.ts`、`computerUse.test.ts`、`sessionLifecycle.test.ts` 共 18 项，`backgroundJobs.test.ts`、`backgroundJobsAdmin.test.ts`、`backgroundConversation.test.ts` 共 18 项通过；桌面 `svelte-check` 0 错误 0 警告，`chat-ui.test.mjs` 334 项、`hudCorner.test.ts` 4 项通过；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：桌面原生窗口内执行摘要气泡/检查器的视觉与交互走查、真实子智能体与后台任务数据手测、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-17 — Computer Use HUD 改为应用内悬浮卡并支持四角吸附

将 Computer Use HUD 从独立隐藏 Tauri 窗口改为直接挂载在主窗口内的悬浮状态卡，解决 macOS WebKit 挂起隐藏 WebView、Stage Manager/全屏不可见及单窗口截图缺失问题：

- **应用内悬浮与四角吸附**：移除 `tauri.conf.json` 中的 `computer-use-hud` 独立窗口及对应 Rust 显隐/定位/轮询逻辑（保留 `computer_use_frontmost` 查询最前应用与窗口标题）；`App.svelte` 直接向 `ComputerUseHud` 传入 `endpoint` 与 `locale` 并继承主窗口主题。默认停靠主窗口右上角（避开顶部身份栏），拖动卡片头部时显示四角虚线落点提示，松手后平滑吸附到最近一角并持久化至 `localStorage`（`molibot-computer-use-hud-corner`），空闲时不渲染 DOM。
- **活动跟踪可靠性**：`ComputerUseActivityTracker` 在工具调用结束后保留 4 秒短驻留（`activeCount: 0`），避免短调用被轮询跳过或最后一步截图无法显示；补齐主 Runner `tool_execution_update` 进度文案转发及 Subagent 的 Computer Use 生命周期上报。

验证：`hudCorner.test.ts` + `computerUse.test.ts` 12/12 通过，`numeric-typography.test.mjs` 2/2 通过，`corepack pnpm --dir apps/desktop run check` 0 错误 0 警告；`tauri dev` 已自动重编并启动新版 `molibot-desktop`，实测仅存在主窗口 `Molibot`。未验证：真实 `dsh-cua` / `lcu` 任务下的肉眼显示与拖拽手感走查。

## 2026-12-16 — 后台任务管理面板

为服务端后台进程补齐用户可见、可查、可控的管理界面：

- **会话内展示**：对话输入框上方的 `SessionBackgroundJobsPanel` 仅请求并展示当前会话的后台任务（使用会话规范身份；外部渠道原始上下文 id 由服务端映射为桌面不透明会话 id）。行内展示状态、命令、执行目标（沙箱/宿主）、PID、开始时间、耗时、退出码与信号；运行中默认展开并轮询，支持折叠、查看日志尾部与二次确认终止。已接入普通对话、外部渠道会话、项目会话与 Agent 房间输入区。
- **条件式全局入口与工作区**：不再保留常驻侧栏项；存在后台任务时在会话身份栏右上角显示 `TerminalSquare` 图标入口（处于后台任务工作区或无任务时隐藏），命令面板仍提供 `workspace.backgroundJobs`。`BackgroundJobsWorkspace` 跨会话汇总任务并提供全部/运行中/已结束筛选、搜索、刷新、日志预览、二次确认终止和跳转到所属会话（Web、项目、房间、外部渠道）。
- **日志进度可读化**：`formatBackgroundJobLog` 折叠回车覆盖与 ANSI 控制序列，把 curl 类进度行解析为进度条和已传输/总量、速度、剩余时间摘要，普通日志正文保留。
- **完成通知与提示隔离**：后台任务续报投递成功后写入 `session-completed` 通知（携带规范会话身份与 `backgroundJobId`），通知中心未读提醒可定位到会话；续报的 `[Background job update]` 控制提示不持久化为用户消息，`externalSessionsFromContexts` 也过滤既有内部提示，避免在桌面端显示成聊天气泡。
- **服务与 API**：`BackgroundJobStore.listAll` 与 `BackgroundJobService.listAllJobs` 提供运行中优先的全局列表；`readJobLog` 限制在受管日志目录内读取日志尾部（默认 32 KB、UTF-8 安全截断）。`/api/desktop/background-jobs`（GET 列表含可选 `sessionId`/`limit`，POST `kill`）与 `/api/desktop/background-jobs/log`（GET 日志）均由 `desktopBackgroundJobs.ts` 投影为带会话标题、项目、房间、Agent 和渠道信息的 `DesktopBackgroundJobItem`。

验证：`backgroundJobsAdmin.test.ts` 3 项、`desktopBackgroundJobs.test.ts` 5 项、`backgroundJobs.test.ts` 12 项、`backgroundConversation.test.ts` 3 项、`externalSessionsFromContexts.test.ts` 12 项、桌面 `backgroundJobsView.test.ts` 7 项、`chat-ui.test.mjs` 334 项通过；`apps/desktop` `svelte-check` 0 错误 0 警告；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：桌面原生窗口中的实际视觉与交互走查、真实渠道任务跳转与日志/终止手测、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-16 — Bash 结构化超时、服务端后台进程与同会话续报

修复慢命令超时被当作持久执行“结果未知”的问题，并补上长时间命令的服务端后台执行与自动续报：

- **命令超时与准备边界**：`execCommand` / Host Bash / 沙箱执行把命令自身超时转为结构化终态（退出码 124、`timedOut`、`timeoutSeconds` 与部分输出），不再在 `piPreparationEffects` 写入 intent 后抛出并被包装为 `PiPreparationRecoveryError`。沙箱准备通过 `preparationEffects.run(..., { prepare })` 在 intent 之前完成；依赖缺失等准备失败直接作为已知拒绝返回且不写 intent。owner Stop 仍传播取消；`ToolRuntime` 硬超时使用独立 `ToolExecutionTimeoutError`。
- **服务端后台进程监督**（`src/lib/server/agent/backgroundJobs/`，非 `runtimeTask` / 一次性定时任务）：Bash `background: true` 启动 detached 进程组，`background-jobs.sqlite` 持久化任务意图与状态，日志与退出码文件落在数据目录 `background-jobs/`；`invocationKey` 幂等去重；`jobAction` 支持 `status` / `list` / `kill`。重启协调核对 PID 身份：仍存活的宿主任务接管并监视退出文件，身份无法核对时标记 `unknown` 且不杀进程；沙箱任务不能跨服务实例存活，退出/重启时回收；进程退出钩子清理沙箱任务；会话回收站清理（含过期自动清理）会删除对应任务与日志；活跃后台任务会阻止会话归档/删除。
- **同会话完成续报**：任务终态后经 `runBackgroundConversation` 在同一会话运行续报，控制消息以 `turn_only` 不进入后续上下文，最终助手答复以 `assistantRetention: standard` 保留。答复在投递前落库，重试不重复调用模型；会话忙碌或等待审批时持久化为 `pending` 延后；外部渠道通过 `sendInternalNotice` + `deliveryKey` 幂等投递，Web / 项目会话写回原会话；显式 kill 不触发续报。运行事件不混入普通会话上下文。

验证：`src/lib/server/agent/tools/bashTimeout.test.ts` 11 项、`src/lib/server/agent/backgroundJobs/backgroundJobs.test.ts` 12 项、`src/lib/server/app/sessionMaintenance.test.ts` 5 项、既有 P0 相关 93 项及存储/后台会话/回收站清理定向测试通过；`pnpm check` 仅剩既有 `gaxios` 缺少 `undici-types` 基线错误。未验证：真实外部渠道通知、真实 Provider 续报、完整 `pnpm verify:feature`、完整 Playwright UI 与原生套件。

## 2026-12-16 — 服务商工作台排序与独立滚动优化

服务商列表和模型分组按名称字母序展示，分组与组内模型都会排序，已启用优先模式在保持启用项靠前的同时按名称排序；模型搜索同时匹配显示别名与模型 ID。

- **独立滚动与固定保存栏**：服务商工作台在桌面端高度适配视口，左侧服务商列表独立滚动，右侧编辑区采用固定标题栏、独立滚动内容区和底部操作栏；存在未保存修改时保存栏始终留在面板底部。切换服务商时右侧内容自动回到顶部，窄屏下恢复上下堆叠布局。
- **全局选择压缩为单行工具栏**：顶部「服务商来源 / 默认服务商或内置服务商与模型」不再占用完整的标题分组与三行设置项，改为工作台上方的一条紧凑工具栏，保留全部切换能力与脏状态保存栏；模型校验入口的原始 ID 折叠详情不再重复出现在工具栏，窄屏下自动换行。

验证：`apps/desktop/src/chat-ui.test.mjs` 334 项通过；`pnpm desktop:check` 0 错误 0 警告。未验证：桌面原生窗口实际滚动与视觉走查，需要重新构建/重启桌面端。

## 2026-12-16 — 内置 OpenCode 模型列表实时拉取与手动模型支持

内置 OpenCode（Zen）与 OpenCode Go 的「拉取模型」改为实时请求官方公开模型列表接口，解析聊天模型的显示名称、视觉/工具/思考能力、上下文与输出上限，并在添加模型时直接带入别名、标签和上下文窗口；接口不可用时回退到随包目录。实时结果同时缓存到服务端，供手动模型补全能力。

- **手动添加内置模型**：内置服务商的模型校验不再以「不在目录」为由拒绝，手动输入的新模型会依据实时元数据（若已拉取）或命名规则合成 API、Base URL 与兼容参数，并继续走 Pi 内置服务商的凭据、会话头和传输链路；模型路由、`custom|` 兼容键、子代理与同服务商回退均支持这类模型。
- **依赖升级**：`@earendil-works/*` 系列升级到 1.10.0。pi-ai 1.10.0 的随包 OpenCode Go 目录未变化，因此实时拉取与手动模型是使用新模型的必要能力。
- **验证探针与展示**：内置服务商连通性探测输出预算提升至 1024 token，并能将非空思考流判定为连接可用，解决推理模型（如 DeepSeek V4.1 Flash）探测误报无内容；模型编辑弹窗中的验证结果整行换行显示，不再截断。

验证：`builtinCatalog.test.ts`、`modelRouting.test.ts`、`providerConnectivity.test.ts`、`piRuntime.sessionHeaders.test.ts`、`desktopProviders.test.ts` 37 项通过，`apps/desktop/src/lib/api.test.ts` 114 项通过；`pnpm desktop:check` 0 错误 0 警告，`tsc --noEmit --skipLibCheck` 通过；公开 OpenCode Go 模型列表实际解析出 31 个聊天模型。未验证：真实用户凭据的模型请求、桌面原生窗口交互走查与完整 `pnpm verify:feature`。

## 2026-12-15 — Computer Use 过程可见性与桌面 HUD

新增引擎无关的 Computer Use 公共层（`src/lib/server/agent/computerUse/`）：每个桌面操控引擎只实现一个适配器（工具名匹配、任务/代码摘要），注册到适配器列表后，Runner 转发的工具事件、会话活动元数据、桌面端解析、HUD 与接口全部通用；新增引擎只需补充适配器，不修改 UI 或运行时链路。当前内置 LCU（`js` / `js_reset`）与 DeepSeek Harness CUA（`cua_run_code` / `cua_reset` / `cua_get_api_reference`）适配器。

- **对话内可见性**：Computer Use 工具调用在时间线中显示引擎名称、由参数提取的任务摘要与代码预览；工具结果中的最后一张截图缓存到内存（按调用 ID、最多 8 张、10 分钟过期、单张 base64 上限 6MB），经 `GET /api/desktop/computer-use/screenshot?key=…` 提供，活动卡片在完成后可展开查看操作画面；MCP `onProgress` 进度消息也会转发到实时的工具进度文本。截图不写入会话持久化数据，服务重启后历史截图不再可用。
- **桌面 HUD 小窗**：新增隐藏的 Tauri 无边框置顶窗口 `computer-use-hud`，由服务端 `GET /api/desktop/computer-use/activity` 的内存活动快照驱动：有 Computer Use 调用时以 `orderFront` 显示且不抢焦点，结束后自动隐藏；展示当前引擎、任务、耗时、最新截图缩略图，以及通过 macOS `NSWorkspace.frontmostApplication` 与 `CGWindowListCopyWindowInfo` 实时读取的最前应用和窗口标题（窗口标题需要屏幕录制权限，无权限时仅显示应用名）。跟随桌面端主题与中英文文案，隐藏时以低频轮询等待下一次操控。
- **接口与边界**：新增 `ComputerUseActivityInfo` / `ComputerUseLiveActivity` 共享契约；活动跟踪器只记录当前调用与最近截图，不落盘。MCP 代码工具仍是调用级粒度，无法提供引擎内部的逐个点击/输入步骤；HUD 显示的是当前工具调用与系统最前应用/窗口。后续接入其他电脑操作工具时，在 `src/lib/server/agent/computerUse/adapters/` 新增适配器并注册即可。

验证：`computerUse.test.ts` 7 项、`conversationActivity.test.ts` 16 项、Desktop `api.test.ts` + `activityView.test.ts` 128 + 14 项、`chat-ui.test.mjs` 332 项通过；`pnpm --dir apps/desktop check`（0 错误 0 警告）、`tsc --noEmit --skipLibCheck` 与 Rust `cargo check` 通过。未验证：原生 Tauri 窗口的实机显示、拖动、置顶与多显示器位置走查，真实 LCU / DeepSeek Harness CUA 的端到端操控与截图；Rust 单元测试因工作区磁盘空间不足未跑完。

## 2026-12-15 — Computer Use helper 权限指引

Computer Use 设置页在 macOS 权限区域为已安装的 DeepSeek Harness CUA 增加 helper 授权指引：说明 `DSH Computer Use.app` 随安装包自带、不会出现在「应用程序」，列出定位与拖入「辅助功能」「屏幕录制」的步骤，并提供「在访达中显示」调用 Finder 定位 helper；服务端解析受管理安装中的 helper 路径，不把主机绝对路径回传 WebView。

验证：`desktopComputerUse.test.ts` 7 项通过（含 helper 定位与 Finder reveal 参数）；`apps/desktop/src/chat-ui.test.mjs` 332 项通过；`pnpm --dir apps/desktop run check` 0 错误/0 警告；`pnpm check` 通过。未验证：真实 macOS 权限弹窗与图形界面点击走查。

## 2026-12-14 — Computer Use 配置页与原生扩展修复

设置 → 能力新增 Computer Use 页：检测并一键安装/升级内置 LCU（ChatGPT Computer Use）与 DeepSeek Harness CUA，自动写入对应 MCP 服务配置；提供版本检查、macOS 辅助功能与屏幕录制权限入口、连接诊断与「交给 Agent 协助排查」。两个引擎的安装与操作状态互不阻塞，启用一个时自动停用另一个，MCP 连接失败会显示具体原因并支持原位重连。添加 MCP 服务同时支持直接粘贴 JSON 配置，条目级操作只锁定当前条目。

修复原生 Pi 扩展调用内置服务商时的鉴权缺口：扩展模型流现在会把设置中该服务商行配置的 API Key 传入内置 `Models` 流式路径，不再因只读取 Pi `auth.json` 而报 `Provider is not configured`。LCU 自动停止增强只对实际调用过 LCU 工具的回合执行宿主控制查询与 Stop，空回合直接结束，避免未建立受信任控制桥时清理超时；worker 清理失败时会同时保留原始错误。Computer Use 设置中安装、升级或重新配置 LCU 时自动刷新已有的受管理 Pi 扩展覆盖层。

验证：`scripts/runtime/lcu-auto-stop.test.mjs` 7 项、`scripts/runtime/install-lcu-auto-stop.test.mjs` 1 项通过；`desktopComputerUse.test.ts` 6 项通过；`nativeTerminal.test.ts` 的 LCU auto-stop 3 个场景通过；`runnerModels.integration.test.ts` 的 `native_builtin_key` 与 `native_custom` 通过；`pnpm check` 通过。未验证：真实 LCU 0.17.0 与 ChatGPT CUA 共享服务的端到端手工操作，需在刷新后的扩展与重启服务上验证。

## 2026-12-13 — 图片附件上传前自动压缩

桌面端输入框在选择、粘贴、拖入或小程序回传大图时，先在 WebView 内把图片缩到长边 2048px 并以 JPEG 重新编码（检测到透明通道时保持 PNG），再放入待发送附件条。2–3 MB 的 Retina 截图通常会降到几百 KB，五张截图的批量上传不再撞上 12 MB 的单次上传上限。压缩在附件出现前完成，因此待发送区的总大小与限额提示反映的是真正会上传的字节；压缩期间显示「正在压缩图片…」。

文件选择器移入共享 `ChatInputArea`，选择、粘贴、拖放与小程序附件统一走同一个压缩入口，三个宿主不再各自持有隐藏 `<input type="file">`。无法解码、体积未达阈值（512 KiB）或压缩后反而更大的文件原样保留；解码期间切换草稿/会话时结果会丢弃，不会落到新草稿。批量解码并发限制为 3，避免一次拖入大量截图时内存冲高。

验证：`imageCompression.test.ts` 3 项、`composerDrop.test.ts` 2 项通过；`chat-ui.test.mjs` 328/328；桌面 `svelte-check` 0 错误 0 警告；桌面 `vite build` 通过。既有失败（`reactive-statement-guard` 的 `EmptyState` 动态组件、`motion-system` 的 `--dur-fast` 原始值）与本次无关。未验证：真实 Tauri 窗口内的压缩观感与拖放——需要重新构建桌面二进制。

## 2026-12-13 — 输入框支持拖入图片与文件

桌面端输入框（Agent 首页、普通会话、Room、Project 共用 `ChatComposerShell`）现在可以直接从 Finder 拖入图片或文件：拖到 composer 上方显示虚线投放层，松开后文件进入与选择器、粘贴相同的待发送附件条。只接管 `Files` 类型拖拽，拖入选中文本或链接时仍保持 textarea 的原生行为；在 `sending`、模型未就绪或文件入口禁用时拒绝投放。拖到应用其他区域会被窗口级守卫吞掉，避免 WKWebView 直接导航到被拖文件。

实现上把粘贴与拖放收敛到单一入口 `onAddFiles`（原 `onPasteFiles`），新增 `composerDrop.ts` 解析拖拽负载并跳过目录/空文件；Tauri 窗口设置 `dragDropEnabled: false`，把文件拖放交还给 WebView 的 HTML5 `drop` 事件。

验证：新增 `composerDrop.test.ts` 2 项通过，`chat-ui` 拖放守卫通过；`chat-ui.test.mjs` 327/327，桌面 `svelte-check` 0 错误 0 警告，桌面 `vite build` 通过。`reactive-statement-guard.test.mjs`（`EmptyState.svelte` 的 `Icon` 动态组件）与 `motion-system.test.mjs`（`--dur-fast` 回退里的 `120ms`/`ease` 原始值）各有 1 条既有失败，均与本次改动无关。未验证：真实 Tauri 窗口内的拖放——`tauri.conf.json` 改动需要重新构建桌面二进制并重启窗口，当前运行实例仍是改动前的构建。

## 2026-12-12 — 首页称呼、GitHub 触发与模型网络恢复

**称呼成为结构化字段**：设置 → 通用新增「个人资料」，上方「怎么称呼你」通过 `GET/PUT /api/desktop/owner-profile` 读写全局 `USER.md`；保存时在文件里维护 `<!-- molibot:owner-profile:start -->` 结构化区块，只替换区块本身，不改动手写正文、frontmatter 与末尾元数据。区块存在时它就是唯一来源（留空也不再回退到旧的手写行），旧文件中的 `昵称`、`称呼`、`Preferred name` 等标注仍作为兼容回退；两步引导的称呼也改走同一区块，不再往 USER.md 写 prose 行。同一分组下方提供完整 `USER.md` 编辑器（走全局 profile-files 读写），保存后重新解析称呼，完整正文、frontmatter 与区块一一对应。

**问候与交代句**：Agent 首页的按时段问候读取该称呼，显示为「Voldemomo，早上好」；未标注或首次见面时保持原有文案。安静状态下的一句话交代不再用 Agent 的静态描述填充，只统计真实卡片、运行状态与离开时长；房间首页的成员行通过独立的静态备注保留。

**定时任务与运行状态**：自动任务触发消息在对话中渲染为 A2UI 卡片，卡片眉标按触发类型区分——一次性事件标「一次性任务」，只有周期事件才标「定时任务」；调度器信封 `[EVENT:…]`、任务文件名与内部指令不再进入正文。首页运行中的任务收成紧凑运行卡（状态、任务名、耗时、渠道），点击标题进入 Agent 工作室。事件信封解析与卡片适配集中在共享的 `eventPrompt` / `eventAdapters`，首页状态句、舞台标题与无障碍标题同样不会泄漏内部提示。首页结果卡改为各自按内容高度排列（不再拉伸到最高卡片），紧凑卡标题最多两行；跨渠道卡恢复渠道 Logo 与渠道名并列的标签。

**GitHub Issues 触发**：内置 `github-issues` 插件（`package/github-issues` + `src/lib/server/plugins/githubIssues`）按仓库与触发标签轮询 Issue，命中后经共享入口 `kanbanTrigger` 创建带会话的看板任务（单 Agent 或 Team，可选 Project、工作目录、自动开始、人工验收）。标签匹配支持 `any` / `all` 与大小写归一，空标签 fail-closed；只有被允许的操作者最新一次施加的标签才计数，缺失标签事件历史时同样 fail-closed。鉴权优先使用 Token REST，缺 Token 时回退 `gh` CLI 并解析分页标签事件；命中按 `externalId` 去重。轮询间隔（1–1440 分钟）转成 5 段 cron 写入 owner 的 watched event `github-issues-poll.json`，插件停用或无有效规则时该事件被禁用。插件自带配置页，支持鉴权检查、规则测试与立即同步。

**外部子代理引擎注册表**：外部子代理插件升级到 0.4.1 并新增 Antigravity。Codex、Claude Code、Antigravity 的别名、可执行文件解析、参数与环境探测统一由 `ExternalSubagentCliAdapter` + `BUILTIN_CLI_ADAPTERS` 注册表声明，`resolver` 只按注册表查找适配器；新增引擎只需实现 adapter 并追加到注册表。安装 runtime 时 spawn 使用 `{ ...process.env, PATH: getAugmentedPath() }`，保证 `fix-path` 的 PATH 增补能传给子进程。

**计划观察流 fail-closed**：`/api/stream` 恢复已批准的 Durable 计划只返回 `durable_start` 观察流；分流处的 `catch` 只捕获 `DurableExecutionNotFoundError` / `PlanDeletedError` 等明确的领域错误。携 `durableExecutionId` 的计划若查询不到或未绑定，返回 404/409/410 而不回落到前台 Runner，杜绝同一计划被后台 Worker 与前台同时执行。

**侧栏分组标题**：一级分组标题与二级内容在同一滚动容器内自然滚动，去掉吸顶毛玻璃遮罩；`chat-ui` 守卫断言 `.sidebar-channels .sidebar-section-head` 不再使用 `position: sticky`。

验证：`ownerProfile` 解析与读写用例、`owner-profile` 路由用例共 10 项通过，桌面 `homePresence` 用例 9 项通过，根目录 `tsc --noEmit` 通过；桌面 `svelte-check` 报告 0 错误 0 警告。本次新增验证：事件信封与运行卡适配用例 14 项通过；`github-issues` 插件用例 10 项通过（manifest 校验、标签匹配、cron、Token/`gh` 回退、去重与单/Team 目标、操作者校验、watched event 启停）；`sessionPlan` 用例 4 项通过（含 Durable 观察流不回退前台、已删除计划 fail-closed）；外部子代理 23 项通过；`chat-ui` 守卫 326/326 通过。WebKit 隔离实例定向用例 7 项通过（运行卡 2、事件卡 1、跨渠道标签 1、预览键盘展开 1、结果卡高度 1、记忆对比 1）。`agent-home` 全量套件连续多次运行仍各有 1 项间歇失败（390px 工作区横向溢出、游离模型请求），失败项单跑均通过，属共享实例的运行时序问题，未在本次处理。未执行：完整 Playwright 套件、原生重建与隔离冷启动走查。

## 2026-12-11 — A2UI 卡片扩容、CopilotKit 主题与后台可靠性

**对话卡片扩容**：`render_ui` 新增进度/仪表、对比、折叠面板、标签组、链接卡、日程、图片画廊、实体卡、追问、选项选择器、按钮组、天气、航班与商品 14 种卡片；图表新增面积图与饼/环图，指标支持迷你趋势线；新增 `kpi_dashboard`、`weather_report` 服务端宏，模型用一个节点即可展开为标准卡片。追问、选项与按钮可以直接把提示词发回对话，图片画廊支持灯箱查看；非 Web 渠道自动渲染对应的 Markdown 版本。

**CopilotKit 主题**：设置 → 外观新增 CopilotKit 主题族（浅色 / 深色），使用 Geist 字体、中性色阶、1px 发丝线与海蓝点缀。主题切换、明暗 token 与冷启动持久化有 Playwright 用例覆盖。

**服务商默认项修复**：默认自定义服务商统一按「已启用且含文本模型」筛选；禁用最后一个文本服务商时默认项清空并持久化，重启后不再残留不可用的服务商 ID。

**后台与启动可靠性**：Pi 升级至 1.9.0，后台任务恢复中断的延迟轮询时沿用原 handle；启动时的外部会话索引、归属核对与记忆同步错峰执行，避免首批请求排队；启动与运行中自动回收没有真实待审批请求的 `waiting_for_approval` 轮次，桌面端不再因孤儿记录反复重连。记忆反思可选择专用文本模型，后台提取把原会话 ID 传给 Pi，内置 OpenCode 服务商据此生成会话头。

**性能**：会话用量按会话增量索引；会话投影只对运行中消息合并实时状态；Agent 文件引用按文件指纹缓存，并对多兆字节正文做一次索引；终端面板空闲时降低轮询频率。

**设置反馈统一**：MCP 重新连接失败改为分区内的红色反馈并刷新行内错误，不再与残留的「已完成」提示并存；设置页的页面级错误改用共享 `SettingsActionMessage`，与 720px 居中内容列对齐。

验证：根目录 `tsc` 与桌面 `svelte-check` 均 0 错误；A2UI、设置、会话、用量等定向用例 132 项、桌面定向用例 156 项、`chat-ui` 守卫 325 项全部通过，MCP 反馈回归 1 项通过。完整 Playwright 套件与原生重建按约定由用户执行。

## 2026-12-10 — 内置 OpenCode Go 的每日记忆反思

后台记忆提取将原会话 ID 传给 Pi Agent。Pi 生成 OpenCode Go 所需的 `x-opencode-session`，每日记忆反思与空闲提取共用这条调用链。模拟服务验证了出站会话头，相关定向测试 53 项通过。

## 2026-12-10 — 两步引导、A2UI 结构化卡片与小程序可靠性

**首次启动引导收敛为两步**：第一步选服务商，内置 DeepSeek、阿里百炼、火山方舟、智谱、Kimi、硅基流动、OpenRouter、Ollama 八个预设，选中即填好协议、base URL、旗舰模型与上下文窗口，Ollama 不要求 API Key；第二步确认就绪后直接进入 Momo 桌面。配置不完整时从缺失的环节开始，不重放已完成的步骤。

**内置服务商扩容**：服务商页的「内置」页签在 Pi 自带目录之外新增阿里百炼、火山方舟、智谱、硅基流动与 Ollama，模型目录、协议与默认地址随包提供；Molibot 内置项允许修改 base URL，Pi 内置项仍由 Pi 传输层托管。

**A2UI 结构化卡片**：新增 `render_ui` 工具与共享 A2UI 渲染层，模型可在对话时间线直接输出柱状、折线、横向条形图、KPI 指标、对比表格、键值规格、时间线、提示框与标签页；回合内的输出文件和小程序卡片统一收敛到同一套卡片，复制消息时附上卡片的 Markdown 版本。

**内置小程序**：Todo 分开显示逾期与今天到期，完成可撤销；Note 可保存聊天消息并跳回原消息，新建或编辑遇到 503 时保留输入；会议纪要保留失败段逐字稿并支持行动项回听；Prompt Box 拉取云端数据时保留本地编辑；MD Preview 清理不再被正文引用的图片。

**运行时可靠性**：会话启动判锁改在 `BEGIN IMMEDIATE` 事务内完成，并为 `running` 会话建立唯一索引；小程序协议转发 `Range` 请求/响应头，音频支持拖拽回听；用量记录失败不再中断回复；桌面端收到 `409 SESSION_BUSY` 时提示会话仍在运行，会话运行列表查询支持中止。

验证：`pnpm check` 0 错误；`pnpm desktop:check` 0 错误 0 警告；定向 Node 测试 303 条全过（服务端 157、桌面 146）；`chat-ui.test.mjs` 与 `settings-navigation.test.mjs` 329/329；`cargo test` 83/83。未验证：真实 Tauri 窗口内的观感与麦克风权限，按约定由用户在发版前走查。

## 2026-11-27 — 对话统计独立成页，输入框下多一行账本

会话身份栏最右的 Gauge 从弹出层改为切换页面：对话是一个 type，统计是另一个 type。点击后整个内容区换成统计页（标题、会话标题与「返回对话」），完整保留上下文用量、缓存命中率、占用地图与按类别/回合展开的明细；再点一次 Gauge 或「返回对话」回到对话。统计页内不再有输入框，切换会话、进入历史/文件/通知都会自动回到对话。项目会话仍用原来的弹出层，输入框下方的环形入口也继续打开浮动详情——三处共用同一个报告组件（`ContextWindowReport`），数字不会各说各话。报告仍在打开期间轮询：发送中 1s、空闲 3s。

输入卡片里不再塞统计：卡片下方新增一行 meta 账本，整行居中排成一句——「N 轮对话 · 总共 N token（含工具调用）· 缓存命中 N%」，后面紧跟上下文环形入口与「上下文 已用 / 窗口」，例如「8 轮对话 · 549K token · 缓存命中 86% ◯ 上下文 60K / 128K」，一眼同时看到这个会话一共花了多少、当前上下文还剩多少可用；窄窗时自动折行而不是裁掉。环仍可点开详细统计。轮数按用户消息计算（一问即一轮，与运行时的模型请求数无关），token 与命中率取会话累计账本，上下文数字取最近一次请求的窗口占用，hover 给出精确 token。权限触发器只显示模式名（「全自动」），括号里的说明留在菜单中；「思考」入口补上本回合耗时（不到一分钟按秒、超过按分，如「50 秒」「1 分 20 秒」），优先使用消息记录的执行时长，没有记录时才回退到活动窗口。用户自己发的消息下方的时间与三个操作默认隐藏，悬浮整行或键盘聚焦才淡入，且隐藏时不可点击。

验证：`svelte-check` 0 错误 0 警告。`chat-ui.test.mjs` 248/329，剩余 81 条失败与本次改动前逐项一致；`presentation.test.ts` 18/18（新增 `formatTurnDuration` 0 / <1s / 秒 / 分 / 分秒 / 中英文用例）；`chat-agent-header`、`project-file-search` 在 Chromium 4/4 通过（前者断言 Gauge 的 `aria-pressed` 切换、统计页标题、返回对话与输入框隐藏），`chat.spec.ts` 21 通过、6 条失败为改动前已存在的流式/错误回放问题。截图确认悬浮信息、账本行与统计页。未验证：真实 Tauri 窗口内的观感（需要重新构建 dev 二进制），以及红绿灯新位置（同上）。

## 2026-11-27 — 桌面内容区变成一整块卡片

右侧内容区不再是一张浮在背景上的卡片：内容卡片（`.workspace-main`）跨满窗口的第一行与第二行，从窗口顶边一直到底边，只保留上、右、下 `--workspace-inset`（8px）内边距与圆角，左边继续与侧栏齐平。窗口导航带（`.chat-header`）收窄到侧栏列，只承担红绿灯旁的折叠、搜索、通知按钮簇；拖拽遮罩同步收窄，卡片自己的会话身份栏（`.chat-session-head`）声明拖拽区域，侧栏从导航带下沿（60px）开始排布。

会话标题搬进卡片，成为卡片第一行的**单行**会话身份栏：28px Agent 头像 +「Agent 名 / 会话标题」+ 次级渠道 + 页面动作（上下文窗口、历史、小程序、更多、文件），下面一条发丝分隔线，行高 `--session-head-h: 52px`。所有页面（聊天、Agent 首页、房间、项目、工作区、通知、文件与历史）共用同一身份栏，标题仍由页面通过 `ChatHeader` 发布，`agentAvatar` 字段供头像渲染。折叠侧栏与窄窗不再把卡片退回顶栏之下：导航带行高改为 `--chat-header-h = --workspace-inset + --session-head-h`，内容盒就是身份栏那一行，控制簇因此与卡片头像、名称落在同一条水平线上；身份栏用 `--session-head-lead`（展开 16 / 折叠 132 / 窄窗 180）让出控制簇宽度，三种模式都只有一行。原生红绿灯的 `trafficLightPosition` 同步下移到该行中线（y 36）。

输入区从悬浮玻璃层改为卡片内的最后一行：时间线在输入区上方结束，内容不会再滚到输入框背后或下方（截图中的「文字跑到输入框下方」即旧浮动设计的必然结果）。`is-floating`、`--composer-h` 测量、底部渐隐与浮动堆叠条的玻璃规则一并删除；时间线、跳转胶囊与提示导航改用固定内边距。右侧 Inspector 同步从 8px 顶边开始绘制自己的表面，与内容卡片共用一条顶边。

验证：Chromium 下 1280 / 720 / 折叠 / 窄窗四态的实测几何一致（身份栏 8–60px、控制簇与按钮 20–48px 同线、侧栏自 60px 起、拖拽遮罩 60px），并截取明暗两色与文件 Inspector 打开的截图确认；`chat-agent-header`（含折叠与窄窗的同线断言）、`agent-home` 与 `agent-home-link` 在 Chromium 通过（`session-actions-menu` 的失败是外部会话删除返回 `trashed` 与测试期望的 `skipped` 不符，与布局无关）。`svelte-check` 0 错误 0 警告。`chat-ui.test.mjs` 通过 247/328，剩余 81 条既有失败的首个失败断言均不引用本次改动的选择器（多为用户当前 WIP 的签名/空格漂移），重写的布局守卫、红绿灯与身份栏选择器断言通过。未验证：真实 Tauri 窗口内的拖拽，以及红绿灯的新位置——`tauri.conf.json` 改动要重新构建 dev 二进制并重启窗口才生效，当前运行实例仍是改动前的构建。

## 2026-11-27 — macOS 主题族的代码块换成 Tokyo Night

暗色代码块不再是一块近黑色（`#0d1117`）配高饱和 GitHub 红绿蓝，而是 Tokyo Night：柔和深蓝画布 `#1a1b26`、页眉 `#1f2335`、淡紫关键字、蓝色函数与类名、绿色字符串、橙色数字与常量、青色标签与类型、灰蓝注释。全部语法角色在画布上的对比度 ≥ 4.6:1，页眉文字 ≥ 4.6:1。浅色外观配同一套角色的浅色版：白色代码卡、冷灰页眉，色值压深到 ≥ 4.8:1。

同时重做 highlight.js 的角色映射：标识符、对象键与参数（hljs 的 `attr` / `property`）不再统一染成绿色——此前 TypeScript 的 `body`、`scale`、`n` 全是绿色，代码读起来像标记语言；常量（`true` / `None` / `null`）改归数字色，`console` / `self` 等语言变量用内建色，diff 删除行用与代码前景混合的 danger 红（明暗都 ≥ 4.5:1）。映射只看角色、不写死色值，因此每个主题族仍用自己的 `--syntax-code-*`。Artifact Inspector 里重复的一份角色映射已删除，改为共用同一份规则（它此前仍会把标识符染绿、把删除行染灰）。

验证：`chat-ui.test.mjs` 语法色板用例通过，全量失败数保持 79（与改动前一致）；Chromium 下的 macOS 明暗预览截图确认罩色、页眉与 diff 行。未验证：真实 Tauri 窗口内的显示。

## 2026-11-27 — AI 回复排版对齐文档阅读节奏

段落与区块的间距从 8px 提到 14px，标题后留 10px、上方按 30 / 28 / 24 / 20px 逐级递进，标题统一 600 字重并带轻微负字距——留白负责分节，颜色不参与。Notion 皮肤在同一 `--md-*` 轴上同步收紧（块间距 10px、标题留白 24 / 20 / 16 / 14px）。

代码块改为常驻头部的代码卡：顶行左侧是语言名，右侧是复制、软换行与产物预览按钮，不再依赖悬停出现；代码字号降到 13/21，代码区独占横向滚动。表格改为只用横向细线分行，去掉外框与竖线，表头降为二级文字色的标签行；行内代码改为无边框的填充胶囊；图片圆角 8px。Web 端 `src/styles/markdown.css` 镜像同一组数值与表格/行内代码表面。

修复 `DOMPurify` 的 `html` profile 把渲染器自带的内联 `<svg>` 一并剥掉的问题：代码块与表格的操作按钮此前一直是无图标的空白方块（可点击但不可辨识）。消毒档案增加 `svg`，并用 showcase 用例断言图标真实可见。

验证：`markdown-showcase` 在 Chromium 生成明暗 × 两套皮肤的截图并断言代码语言标签与图标可见；`svelte-check` 0 错误 0 警告；`markdown.test.ts` / `streamingMarkdown.test.ts` 38 条、Web 镜像 `markdown.test.ts` 14 条全过；`chat-ui.test.mjs` 79 条失败与改动前逐项一致。未验证：真实 Tauri 窗口内的滚动与悬停观感。

## 2026-11-27 — Agent 对话页收敛为「正文 + 下方一行信息」

Agent 对话的每条回复由三层装饰（发言人、过程行、页脚）收为正文加下方一行信息：时间与「已办好」章在左，复制、回复、执行、分叉和更多菜单在悬浮或聚焦时出现在右，窄列下自动换行。正文上方最多保留一条头部行（回合状态图标与「查看过程」入口），没有工具或思考过程的纯文本回答没有头部。Agent 一对一对话不再逐条重复名称，Momo 只在运行、待拍板、失败或停止、已交付的回合出现；房间、项目对话和外部渠道仍显示发言人。

只有交付了东西的最终回答才盖「已办好」章（新建或修改文件、生成素材），纯解释或问答不盖。模型与记忆信息只保留在更多菜单里。已读勾和输入区的只读字母徽章移除。

时间与过程统计从 11px 提到 13px，颜色改由主文字色推导，不再叠加 `opacity`。回合运行中的状态只在输入卡片顶部的固定运行状态行叙述一次，时间线里的运行胶囊、波浪条和文字流光移除；仅模型连接恢复时，「查看过程」入口直接显示恢复状态。输入框默认单行并随内容增高，首页的纸条输入框保持两行。

用户消息继续右对齐并保留折角，颜色改用主题自身的消息表面。macOS 主题族下对话页的颜色全部取自系统色：浅色纸条为 `#eeeeee`、暗色为 `#2c2c2e`，强调色为系统蓝，成功色为系统绿。

验证：`svelte-check` 0 错误 0 警告。`chat-ui.test.mjs` 剩余 79 条失败与改动前逐项一致，另修好 3 条原本漂移的守卫。`transcript.test.ts` 与 `processPresentation.test.ts` 新增 3 条用例。`momo-desk-chat`、`chat-process-timeline`、`chat-final-answer`、`chat-stream-tail` 在 Chromium 与 WebKit 上 20 条全过。时间与过程统计的对比度实测为浅色 5.1:1、暗色 6.3:1。同一轮 16 个相关 spec 在 Chromium 上 79 条通过，9 条失败与改动前相同。隔离实例重启服务并重载后对话完整恢复。每轮回复的固定装饰从 118px 降到 74px，输入区占位从 138px 降到 116px。未验证：真实 Tauri 窗口与动效观感。

## 2026-11-27 — Agent 对话「Momo 的办公桌」二期

Agent 的本地对话用纸条展示普通用户消息。Momo 的表情随回合内的执行、等待审批、完成、失败和停止变化。成功提交最终回答时会出现「已办好」印章。重新打开会话时，印章静态显示。使用自定义头像的 Agent 显示配置的图片。

macOS 明暗使用各自的暖色纸张。其他内置主题和导入主题沿用消息表面的颜色、边框和圆角。减弱动态效果和低性能模式下使用静态印章。验证见 [桌面 UI 覆盖清单](tests/ui/COVERAGE.md)。

## 2026-11-26 — Agent 首页「Momo 的办公桌」

Agent 首页从「居中头像 + 输入框」改为 Momo 的办公桌：角色在场、按时段问候、一句话交代，交付物是纸。

- **舞台与表情**：新增 `MomoStage.svelte` 与 `homePresence.ts`。Momo 的表情只由真实信号推导（`homeMood`）：白天首次见面时挥手、空闲微笑、运行中或空闲时聚焦输入区则托腮、有待拍板事项时敲铃、有未读成果时打勾、22–6 点空闲时打盹、停用 / 最近失败 / 离线时严肃；房间与使用自定义头像的 Agent 保留头像和状态角标。点击 Momo 进入对应 Agent 的总览。
- **问候与一句话交代**：没有对话时先介绍 Agent，其余按时段问候。交代句显示实时任务摘要，并统计当前收件箱里的待拍板事项、任务结果、已完成的计划、素材和失败任务。返回默认 Agent 首页时，离最近一次已确认的离开时间达到 3 小时，就显示离开时长。离线时沿用已同步的时间。
- **布局**：安静时两栏（舞台 + 桌面）并垂直居中，`.agent-home` 容器宽不足 760px 时 Momo 移到顶部；收件箱有内容时切换单列，角色收成 72px 徽章，输入焦点、草稿和选择区随输入框一起保留。
- **材质**：输入区是贴在桌面上的纸条，拍板事项是带书签的便签，成果是独立纸张并盖「已办好」章。暖色只经 `--desk-*` token 进入，`themes/macos.css` 定义默认主题族的取值，其他主题族回退到各自表面；`data-increased-contrast` 与 `data-reduced-transparency` 下关闭灯光与底纹。
- **素材**：`scripts/generate-momo-expressions.py` 从 `logos-src/` 导出 7 个表情的透明底 WebP 到 `public/momo/`（白底徽章从边缘泛洪抠底并羽化边缘），表情清单以 `homePresence.ts` 的 `MOMO_EXPRESSIONS` 为唯一来源。
- **文档与守卫**：`DESIGN.md` 新增「角色在场」原则、`display` / `hero` / `lead` 字号档与角色动效例外；`docs/guides/ui/desktop-pages.md` 首页条目重写；新增 `pitfall #90`。

验证见 [Agent 首页覆盖清单](tests/ui/COVERAGE.md)。隔离 Safari 私密窗口通过首次打开与切换 Agent，独立 Tauri 窗口通过冷启动、860px 窄窗、聚焦、总览跳转、切换 Agent 和服务断连恢复。当前运行实例与完整 `pnpm verify:feature` 待验证。

## 2026-11-24 — Agent 首页单列工作台改版与桌面/Web 统一动效系统

默认 Agent 首页从多栏交接简报（成果/待决定 2:1 双栏、执行记录表、静态定时预告）重构为统一居中单列工作台，并建立桌面与 Web 同源的动效 token 体系：

- **首页单列工作台**：顶部居中圆形头像状态（空闲 96px、有动态时收敛 72px），运行中在副标题展示实时任务进度；**主输入框永远置顶首屏上半区**，紧随单行最近对话（保留轻量相对时间与完整历史入口）；快捷起点仅在下方无动态时展示。首页不再渲染旧版 handover 简报、执行记录列表与静态定时预告区块（`agent-home-description|agent-home-task-hint|agent-home-executions` 已由守卫断言移除）。
- **动态区**：输入框下方按需渲染单一动态区，无任何动态时不渲染空占位。「需要你拍板」外露审批命令，计划采用「直接开始 / 每步问我 / 先看计划」自然文案并带处理中反馈；「刚为你准备好」合并任务成果、完成的计划、每日素材、跨渠道动态与进行中计划，计划状态归纳为人话四态。点击成果标题直接跳入对应对话并自动标为已读，`ChatMarkdown` 原地快速预览并提供「接着聊」；单条收起采用 4.5 秒延迟提交并支持一键撤销。
- **记忆确认收拢**：待确认记忆与技能草稿不再在首页内嵌编辑表单，统一收拢为单行入口直达记忆中心（`onOpenMemory`）；服务恢复后立即刷新首页。
- **统一动效系统**：桌面 `styles.css` 与 Web `src/app.css` 消费同一组时长/缓动 token（`--duration-instant/fast/normal/panel`、`--ease-standard/spring`），按钮统一按压 `scale` 反馈，全局响应 `prefers-reduced-motion` 降级并覆盖低性能回退。交接文案人话化：「每步问我」「直接开始」「当前离线，显示的是最近同步的内容」。页面规范同步更新 `docs/guides/ui/desktop-pages.md`。

验证：桌面 `svelte-check` 0 错误 0 警告；新增 `apps/desktop/src/motion-system.test.mjs` 4/4 通过（token 双端同源、交互过渡统一走 token、reduced-motion 与低性能回退覆盖）；`chat-ui.test.mjs` 328 项与 HEAD v2.9.76 基线逐条对照：无新增失败，且更新后的首页 composer 结构断言修复基线失败 1 项（246→245 基线通过数中该失败转为通过），其余 82 项失败为基线既有漂移。未执行：完整 Playwright 套件、隔离实例冷启动 UI 走查与原生套件（整体验收时运行）。

## 2026-11-17 — AI 回复 Markdown 正文再降一档

- Desktop `--md-fs-body` / `--md-lh-body` 与 Web `.markdown-body` 正文由 15/25 降到 14/23，Notion 皮肤同步 14/21；Web 用户消息纯文本同步 14/23。标题、代码、表格与图注阶梯保持不变。
- `DESIGN.md` 文档排版轴说明、`markdown.test.ts` 两端镜像断言同步更新。

验证：`src/lib/ui/markdown.test.ts` 13/14 通过；唯一失败为祖传 `md-figure img` 单行正则与实际换行写法不符，HEAD 基线同样失败。桌面 `chat-ui.test.mjs` 的 `--md-*` token 断言通过，该文件其余失败为工作区既有选择器正则漂移。未执行全量 UI / 原生套件。

## 2026-11-16 — 小程序安装与桌面对话修复

- 本地目录安装按 manifest ID 替换已有小程序；选择安装目录中的应用时校验并重新激活，保留依赖与来源记录。安装根目录、其祖先及名称与 manifest 不符的子目录会被拒绝。
- 上下文面板切换运行状态、请求失败及恢复刷新时保留已有快照；工具输出替换造成的滚动位置变化不再解除底部跟随，手动上滚仍可停止跟随。
- 当前可见会话收到完成通知后自动标记已读；设置页、通知中心等页面遮住会话时保留未读。模型发现列表的添加、移除按钮保持同行。

验证：40 项定向单测与 3 项 WebKit 回归通过，覆盖隔离服务冷启动、页面切换、重启恢复、失败后刷新及窄窗按钮布局。根类型检查通过，桌面 `svelte-check` 为 0 错误、0 警告。选取的旧 UI 源码正则守卫有 10 项失败，与 HEAD 基线完全相同。当前用户服务和原生安装包未更新；完整回归留待整体验收。

## 2026-11-14 — 外部会话可归档/删除（生命周期行接管，转录投影保持只读）

修复外部渠道会话（飞书/TG/QQ/微信镜像）在桌面「多选」归档/删除时报 `external sessions are read-only` 被一律跳过的问题。此前 `SessionLifecycleService.authorizedRow` 对外部会话一刀切 skip，但生命周期行本就独立于只读的 `contexts/` 投影（删除 Agent 时 `archiveAgentHistory` 已在单独改这些行），同一会话能被系统归档却不能被用户删除，语义不自洽：

- **生命周期放行**：外部会话的 archive / trash / restoreTrashed / setRetain 改为走生命周期行（`ensureRow` + `updateWithVersion`），转录投影零改动；搜索投影增删对外部会话天然跳过（本就不在索引内）。外部会话删除与 Web 会话语义一致：进回收站 30 天可恢复；`archiveAgentHistory` 简化为直接复用 `archive()`。
- **purge 闭环补全**：`SessionTrashCleanupPorts` 新增必填 `deleteExternalProjection`，`purgeOne` 新增 `external` 步骤；生产接线落到新导出的 `deleteExternalContextFromContexts()`（删除 `contexts/<sessionId>.jsonl`/`.json`/`.meta.json`，missing 即成功、幂等）。若无此步，外部会话 purge 完 `deleteRow` 后会以「缺行=active」复活。
- **验证**：定向 55 项通过（sessionServiceAssembly / sessionTrashCleanup / sessionBulkService / sessionLifecycleService / externalSessionsFromContexts，含改写后的外部会话生命周期回归、trash→purge 不复活闭环、真实文件删除与幂等）；根 `pnpm check` 0 错误。新增守卫：外部会话归档/删除/恢复/retain 走生命周期行、已消失外部 id 报 `not_found`、purge 后行删除且列表不复活。未运行全量 `pnpm verify:feature`、桌面 Playwright 套件与真实渠道；服务端改动需 `pnpm build` + 重启后生效（已构建）。

## 2026-11-14 — 通知中心全区入口、多会话完成提醒与图标化改版

围绕“通知历史回看、多会话并发完成提醒、全局左上角固定入口与图标优先视觉收敛”对通知系统与桌面外壳完成升级：

- **多会话完成提醒（`session-completed`）**：`DesktopHomeNotificationType` / `HomeNotificationType` 新增 `session-completed`，新增 `recordSessionCompletedHomeNotification()` 写入器（以 `session-completed:<sessionId>` 去重并在新一轮完成时重开未读态，附带标题、回复摘要、`agentId`、`botId`、`projectId`、`channel` 与完成时间）。已在 Web 流式对话 `/api/stream`、同步对话 `/api/chat` 与后台持久化投递 `deliverDurableAttempt()` 收尾挂载；首页交接工作区（`AgentHomeInbox`）自动过滤 `session-completed` 以保持交付聚焦，打开或跳转至对应会话（Web / 项目 / 外部镜像）时自动消除该会话的未读完成提醒。
- **左上角全局通知入口与未读红点**：将 `Bell` 双色按钮与实时未读圆点（`notification-bell-dot`）从首页右上角顶栏移至左上角固定 `.titlebar-cluster`（紧邻折叠侧栏与搜索/新建对话按钮），全应用任一工作区均可一键开关通知中心并在关闭时恢复原页面/会话快照，并随回合结束、后台轮询与状态点变化同步未读数量；`AgentHomeInbox` 标题栏保留紧凑 `Bell` 图标捷径（替代纯文字按钮）。
- **通知中心图标化界面重构**：重构 [AgentNotificationsPage.svelte](apps/desktop/src/lib/chat/AgentNotificationsPage.svelte) 与 [styles.css](apps/desktop/src/styles.css)，以图标优先工具栏（返回 `ArrowLeft`、全部已阅 `Check`、刷新 `Refresh`）、带图标的分类分段（新增「对话」分类筛选）及三列编辑式通知卡片（`36×36` 语义双色图标块 + 未读角标点、可点击定位标题 + 类型标签 + `.tnum` 时间戳 + 两行摘要、右侧 `Eye` / `ArrowUpRight` / `Check` 图标操作栏）替代原有文本堆叠排版；同步更新 [desktop-pages.md](docs/guides/ui/desktop-pages.md)。

验证：`node --import ./scripts/register-loader.js --import tsx --test src/lib/server/app/homeNotifications.test.ts src/routes/api/chat/durableConversation.test.ts src/routes/api/stream/sessionTitle.test.ts src/lib/server/app/desktopHandover.test.ts`（47/47 通过）、桌面端定向单测与静态守卫（`homeNotificationView.test.ts`、`api.test.ts`、`reactive-statement-guard.test.mjs`、`runes-store-reactivity-guard.test.mjs`、`numeric-typography.test.mjs`、`api-transport-guard.test.mjs`、`http-scope.test.mjs` 共 131/131 通过）、`--test-name-pattern="notification|handover|title-bar cluster" src/chat-ui.test.mjs`（4/4 通过）及 `pnpm check && pnpm desktop:check`（0 错误、0 警告）均已通过。未验证：运行中桌面实例冷启动 UI 走查、全量 `chat-ui.test.mjs`、完整 Playwright UI 套件、`pnpm verify:feature` 及原生 Tauri 套件。

## 2026-11-14 — 默认 Agent 首页通知记录二级页与事件直达

默认 Agent 首页近期工作区此前仅读取 `status = 'unread'` 通知，点击或已阅后即从首页消失；现基于已保留的 `home_notifications` 表补齐独立通知记录二级页与全量历史检索能力。

- **服务端历史查询与接口扩展**：`HomeNotificationStore.list({ status, type, limit })` 支持 `all`、`unread` 与 `read`（合并 `read` 与 `resolved`，按时间倒序、条数上限 clamp 至 `1..200`）；`GET/POST /api/desktop/notifications` 支持按 `status` / `type` / `limit` 拉取并在已读回执后返回同视图筛选结果，默认不传参仍保持返回 `unread`。Desktop `api.ts` 同步增加对应可选查询参数。
- **共享通知视图与历史跳转**：抽取 `apps/desktop/src/lib/chat/homeNotificationView.ts` 共用文案、载荷解析、分类映射与目标解析逻辑；`action-required` 通知在实时待处理项已消退后仍可依据载荷字段定位到关联计划或来源对话，`plan-completed` 标题支持直接点击进入计划面板。
- **入口与二级页交互**：在 `AgentHomeInbox` 标题栏新增「通知记录」文字按钮、并在默认 Agent 首页 `ChatHeader` 顶栏右侧新增 `Bell` 双色图标入口，于主内容区打开 `AgentNotificationsPage`（带「返回 Agent 首页」、刷新、全部已阅、状态分段筛选 `全部 / 未读 / 已读`、类型分段筛选 `全部类型 / 计划 / 记忆 / 任务 / 待处理 / 渠道`）。每条通知支持按类型直达计划、记忆中心、内嵌展开任务成果（`HomeTaskResult`）或打开自动任务、文件与附件、渠道历史及来源对话，并在切换会话、Room、Project、历史或文件页时自动收起通知页；同步补充桌面页面规范 [desktop-pages.md](docs/guides/ui/desktop-pages.md)。

验证：`node --import tsx --test src/lib/server/app/homeNotifications.test.ts`（13/13 通过）、桌面端定向单测与静态守卫（`homeNotificationView.test.ts`、`api.test.ts`、`reactive-statement-guard.test.mjs`、`runes-store-reactivity-guard.test.mjs`、`numeric-typography.test.mjs`、`api-transport-guard.test.mjs`、`http-scope.test.mjs` 共 130/130 通过）、`--test-name-pattern="notification|handover" src/chat-ui.test.mjs`（2/2 通过）及 `pnpm check && pnpm desktop:check`（0 错误、0 警告）均已通过。未验证：运行中桌面实例冷启动 UI 走查、全量 `chat-ui.test.mjs`、完整 Playwright UI 套件、`pnpm verify:feature` 及原生 Tauri 套件。

## 2026-11-13 — 技能维护死路与跨页试用后的空对话

**备份清理被无关目录问题卡死**：维护扫描把「配置根其实是文件」也当成扫描不完整，并把任何警告全局写进删除预检，导致清理按钮永久禁用且没有出口。现在配置根不是目录（macOS alias / 普通文件）直接跳过——它藏不了技能，平台页仍把该根标为配置问题；只有真正读不到的目录或截断扫描才标记 `scanIncomplete`，同一路径只报一次。警告改为 `{ code, path, message }`，界面用本地化原因加路径呈现，原始英文只留作提示。删除备份在扫描不完整时不再一刀切禁用：确认框列出未读目录，提供「我已核对，仍要删除」重新预检，`acknowledgeScan` 绑定进请求与 token；整理、恢复和移除断链仍然硬阻塞。确认按钮改为动作名（清理此备份 / 恢复此备份 / 移除断链 / 执行整理），并删除标题下的说明标语。

**技能「在对话中试用」后的禁用输入框**：冷启动恢复到技能页时没有选中 Agent；插入 `/skill` 后进入对话页，输入框因无可执行 Agent 而禁用，文字卡在框里。新增 `ensureChatAgent()`：插入前选择默认（或任一）可执行 Agent 的草稿，下一 tick 再插入；Mini App 的插入路径复用同一逻辑，没有可执行 Agent 时给出本地化提示。

验证：`maintenance.test.ts` 新增文件根不告警、不可读目录只告警一次且确认后可删除、非法备份名不阻塞清理三项，18 项全过；真实数据扫描警告从 2 条降为 0 条；根 `pnpm check` 0 错误、`desktop:check` 0 错误 0 警告；`chat-ui.test.mjs` 增加维护确认与可执行 Agent 守卫，新增失败 0 项（既有 13 项与本轮无关）。未验证运行中桌面实例。

## 2026-11-12 — 桌面导航排版与协作分区

桌面导航调整为 36px 行高、4px 项间距和 12px 图文间距，统一 18px 图标列与正文档位。Agent、Agent Team 和项目归入「协作」分区；三项之间保留 4px 留白，原有配色、图标和展开行为保持不变。Agent 二级列表移除额外行间距，与项目二级列表复用相同的行高、内边距和图文间距。

验证：桌面 `svelte-check` 0 错误、0 警告；8 项侧栏定向检查通过；WebKit 隔离实例验证导航对齐、860×620 窗口、折叠展开、服务重连与中文暗色显示。未验证原生桌面运行实例。扩大筛选范围时有两项无关的既有失败：字号下限检查和 Agent 导航源码断言。

## 2026-11-12 — 技能页从文件清单变成能力使用面板

技能目录此前只回答"文件在哪"：卡片有名称、描述和开关，但看不到技能是否真的被运行时加载、最近有没有用过、什么时候会被触发、缺哪个 MCP/CLI；详情页也没有启用开关。`skill_usage` trace fact 早已记录 triggered/loaded/executed 与 evidence，Trace 页也有技能排行，但技能页一个数字都没有。

- **使用数据回流**：`SkillManager.getOverview()` 聚合近 30 天 `skill_usage` fact（按入口路径优先、名称兜底），条目与详情新增 `usage`（calls / triggered / loaded / executed / runs / lastAt / evidence）。数据源为 `SqliteTraceStore.listFactsByTypeSince("skill_usage", since)`，经 `getSkillManager()` 注入，测试可替换。
- **三态与真实可用性**：新增 `availability`（`available` / `disabled` / `blocked` / `unavailable`）与原因 `loaded` / `disabled` / `duplicate_name` / `invalid` / `missing` / `broken` / `not_loaded` / `no_workspace` / `dependencies`。概览按 workspace 记忆化一次 Runtime 加载结果（不再每个技能各扫一遍），卡片直接显示状态与原因。
- **触发条件语义化**：`parseSkillTriggerInfo()` 由加载器与管理器共用，详情展示 aliases、signals（CLI/MCP/tools）、预授权工具、`disable-model-invocation`；`allowed-tools` 修正为同时接受空格与逗号分隔（此前空格分隔会被当成一个工具名）。
- **依赖诊断**：声明式 MCP 与 CLI 信号逐条给出就绪状态；MCP 对齐已配置服务器，CLI 用 PATH 可执行性检查（不启动登录 shell）。
- **一键试用**：卡片与详情把首个别名插入当前会话输入框（`/alias `），复用现成显式调用链路；`InstalledSkillsPane` 经 `ChatWorkspacePane` 接入 `ChatView`。
- **日常效率**：按名称/最近使用/健康度排序；搜索纳入别名与信号；详情页补启用开关；卡片多选后批量启用/停用（复用单条 toggle，保持 summary 真实）。
- **可视化创建与编辑**：新增「新建技能」表单（名称、描述、作用域、Agent/项目目标、Markdown 正文），服务端按作用域写进 Molibot 根并立即登记安装收据；详情内可直接编辑 SKILL.md，保存前校验 name/description frontmatter，非法内容不落盘。
- **历史备份与恢复**：详情列出该技能同级的 `*.backup-*`，可一键恢复；恢复时先把当前内容改名成新的时间戳备份，再换入旧版本，绝不直接丢弃。
- **更新 Diff 预览与批量更新**：Git 安装的技能在检查到更新后可查看上游 `commit..HEAD` 的文件清单与 unified diff（超长截断），再决定是否更新；高级维护视图可一次检查全部 Git 技能并批量执行，逐个复用预检→替换安装（保留备份），单个失败不中断其余项。
- **界面收敛**：页面只保留标题、三个带计数的分段和内容；删除顶部说明、设备条、筛选提示、平台摘要与「路径已核对」文字徽标。高级维护收敛为居中的单列文档流（平台规则 / 批量更新 / 最近操作 / 诊断），平台按需展开；根目录以服务端主目录为基准显示 `~` 相对路径，计数紧随路径，缺失目录直接标注「目录不存在」，新增平台入口归入区块标题。区块用发丝线分隔，操作行改为紧凑列表，不再用满宽卡片堆叠。新建与编辑技能共用单一表单：标题和提交按钮固定、正文滚动，新建从空内容开始，非法名称与同作用域重名在本地用当前语言提示。卡片只在异常时显示状态，正常卡片保持安静；Registry/远程目录仍属 Out of Scope。
- **操作时间线**：概览新增最近 20 条 `operations`，高级维护视图展示类型、目标、状态与时间。
- **信息层级**：桌面三视图更名为「我的能力 / 发现与安装 / 高级维护」；平台根、诊断与操作记录留在高级层。
- **发现分组**：`~/.agents/skills` 是跨工具共享树，发现视图固定归为「全局」，不再因为 OpenCode / OpenClaw 也读它而落到某个厂商；卡片仍用 `sharedWith` 列出实际读取它的工具。
- **Web 技能页对齐**：`/settings/skills` 不再硬编码 `global/chat/bot`，改为按服务端实际作用域渲染全局与 Agent（此前 Agent 技能整类不显示、会话/Bot 分区恒空、Bot 计数恒 0）。开关改为单条 `toggleSkillPath` 增量写入，不再整份 `disabledSkillPaths` PUT；成功提示 4 秒自动消失；「重置」正名为「重新加载」；错误改本地化文案。
- **技能草稿页**：补齐缺失的 `loadedMsg`（此前每次加载抛 TypeError）；删除改两步确认；全局提升不再强制要求 `chatId`（仅 chat 作用域且非 Agent 工作区时需要）。
- **技能检索配置**：桌面设置新增 Base URL、请求路径与 API Key 字段；密钥只回传「是否已设置」，留空保存不会清空已存密钥。

验证：`manager.test.ts` 新增能力投影、创建/保存、备份恢复、Git 更新预览用例（42 项全过），`skills.test.ts`、`searchSettings.test.ts`、`traceRecorderHook.test.ts`、`desktopTrace.test.ts` 一并通过；根 `pnpm check` 0 错误、`desktop:check` 0 错误 0 警告；`chat-ui.test.mjs` 新增能力视图/创建编辑/备份/更新预览守卫通过（失败集合为 12 项与本轮无关的既有漂移）。未交付：周期更新检查（规格要求经 watched event JSON 与 Runtime 事件系统落地，含缓存与频率限制）、Registry/商业技能市场（规格明确 Out of Scope）；未执行：完整 Playwright 技能套件、`pnpm verify:feature`、原生 Tauri 验收与运行中桌面实例走查。

## 2026-11-12 — AI 回复文档排版与飞书 / Notion 样式切换

**排版对齐飞书文档节奏**：Desktop 与 Web 的 Markdown 渲染统一到成对的 `--md-*` 排版 token（正文 14/23、标题阶梯、表格/代码 14/22、图注 12/18；初版 16/27 经两轮反馈降到与界面正文同字号、行高更松），标准图片带 title 时渲染为 `<figure>/<figcaption>` 题注，图文混排段落输出 inline `<img>`（只有纯图片段落成块），不再被浏览器 foster-parenting 拆成三块；`RENDER_SCHEMA_VERSION` 升到 3，完整渲染缓存与流式 sealed block 缓存同步失效。代码块操作按钮图标化，复制成功态走 `data-copied`。

**样式轴与主题族正交**：`data-doc-style="feishu|notion"` 只调 Markdown 阅读节奏（Notion：标题 600、h1 无下划线、链接下划线、行内代码红字、表格无外框、块间距收紧），主题族继续管颜色与表面；两套皮肤共用同一份 HTML、缓存与流式骨架，渲染器与消毒器不感知皮肤。桌面在外观设置新增「AI 回复样式」分段控件并跨窗口 storage 同步；Web 由 `src/app.html` 首屏前内联属性（无刷新闪烁）并监听 storage 同步。输入仍只有标准 Markdown，不解析飞书 XML 方言。

**Web 渲染与消毒**：新建 `src/styles/markdown.css` 作为唯一全局排版样式（`app.css` 引入，删除页面级副本）；`src/lib/ui/markdown.ts` 消毒改为无 DOM 依赖的纯字符串白名单重建，SSR/CSR 字节一致。已知边界：Web 端标准 Markdown 图片暂无可见图注（sanitizer 剥离 title，待与桌面行为统一）；「复制为 Markdown 格式」未做——现有「复制消息」复制的就是纯 Markdown。

**共享音频播放器**：新增 `AudioPlayer`（Desktop）与 `audio-player`（Web）组件，替换桌面 6 处与 Web 3 处原生 `<audio controls>`：真实解码波形（不可解码时降级为平线，绝不伪造）、倍速、拖动与统一主题化。音频字节经 `fetchDesktopAudioBytes` 共享 transport 加载——`blob:`/`data:` 走 webview、其余走 Tauri HTTP plugin（pitfall #74），并手动读流拼接防 1MB+ 响应截断；修复打包后波形静默失效为平线的问题。换源时取消在途解码，陈旧 blob 不会画到别的文件上。

验证：Web `markdown.test.ts` 14/14（XSS、SSR 一致性、双端 token 镜像守卫），Desktop markdown 定向 49/49（含流式缓存与 markdownImages）；根 `pnpm check` 0 错误、`desktop:check` 0 错误 0 警告；`api-transport-guard` 修复后 2/2；`chat-ui` 守卫失败集合 12 项均为 HEAD 既有漂移（本轮同步修复其分区头 36px 断言漂移）。验收样张 `tests/fixtures/markdown-showcase.md` 覆盖标题/表格/代码/图文混排/KaTeX/Mermaid；`markdown-showcase.spec.ts`（双皮肤 × 明暗截图与断言）与 `doc-style-switch.spec.ts`（真实设置页切换、持久化、reload）已随交付会话执行。未验证：运行中桌面实例冷启动走查与完整 Playwright 套件。

## 2026-11-11 — 运行状态固定到输入卡片（估算 token / tok/s）

长回合的运行状态此前挂在流式消息栈末尾：排队跟进消息、附件条一旦出现，就把这一行顶出视野或推到输入区下方，用户仍要「翻」才能确认是否还在跑。现改为输入卡片顶部的固定运行状态行——整行属于底部锚定的 composer，正文增长、排队消息、待发送附件和错误横幅都不会改变它的位置。行内显示阶段指示（吐字时光标、工具/等待时波形）+ 阶段文案 + 已用时间 + 本轮累计估算 token（`↓ N tok`）+ 滑动窗口估算速率（`≈ N tok/s`）；无运行活动且静默约 5 秒切「等待模型输出…」，其后每 6 秒与「仍在运行 · 没有卡住」交替。

token 口径：流式 SSE 只有文本增量、没有 token 计数（厂商 usage 只在每次模型调用结束时返回），因此本轮 token 与速率均为客户端估算——`estimateTokens` 按字符构成折算（CJK 约 0.75 token/字，其他脚本约 4 字符/token），`createStreamRateMeter` 做 2.5s 滑窗，停更即归零；`≈` 始终随速率出现。阶段状态机抽到 `runStatus.ts`（正文/思考谁更晚增长、工具优先、静默阈值），与过程披露共享 `activityPresentation` 的工具文案。输入卡片的 `--composer-h` 由现有 ResizeObserver 测量，状态行出现/消失会自动带动时间线底部预留高度，不另设固定值。

验证：新增 `runStatus.test.ts` 7 项（吐字/思考阶段、工具优先、静默阈值、空窗启动、替换重启、token/速率格式）与 `processPresentation` 既有 15 项定向测试通过；`chat-ui.test.mjs` 尾部状态守卫改写为「固定在 composer 卡片」结构守卫（断言流式视图不再持有状态行、shell 提供 status 槽、ChatInputArea 注入、降级清单与 i18n 存在），该用例通过，其余 12 项失败抽查均为与本轮无关文件（窗口头/聊天文案）的既有漂移；`tests/ui/chat-stream-tail.spec.ts` 改写为固定状态行，WebKit 3/3 通过（吐字阶段 Thinking → Responding + tok/s + 回合结束消失；静默 → 等待 → 安抚轮换；排队跟进消息出现后状态行 Y 坐标不变）；desktop `svelte-check` 0 错误 0 警告；`reactive-statement-guard` / `runes-store-reactivity-guard` / `numeric-typography` 通过。未运行完整 Playwright、`pnpm verify:feature` 与原生 Tauri 验收。

## 2026-11-10 — 流式回合尾部运行状态与估算吐字速率

长回合滚到底部后感知不到运行还在继续（顶部过程行已滚出视野，尾部静止文本像卡死）：流式消息栈末尾新增常驻尾部状态行，与顶部过程行分工——顶部管汇总（次数、耗时），尾部管「还活着」。正文或思考实际吐字时显示闪烁光标 + 阶段标签（正在输出 / 正在思考）+ 估算速率「≈ N tok/s」：客户端 delta 不带 token 计数，按文本字符构成折算（CJK 与其他脚本分别计权）、2.5s 滑窗平均、停更即归零，数字用等宽表格字宽防抖动。工具/子代理运行期间沿用波形条 + 工具感知状态（正在执行命令… 等，工具静默是正常的不算卡）；无运行活动且静默约 5 秒后诚实地切换为「等待模型输出…」，约 6 秒起与「仍在运行 · 没有卡住」每 6 秒交替。阶段判定按流式增量分类时间戳（正文与思考谁更晚增长）——onToken 正文在回合提交前属于过程段（kind: text），只看 result 区会永远判不到输出阶段。首字之前的空窗仍由原 beam 状态条覆盖，现在正文出现后它也会让位给尾部状态行。光标闪烁、文字流光与波形条全部纳入 prefers-reduced-motion 与 data-performance="low" 两级共享降级清单，降级定格为实色代表帧。

验证：新增 `streamingRate` 定向测试（窗口速率、停更归零、无推送过期归零、新回合重置）与 Playwright 双用例（吐字阶段 Thinking → Responding + 速率 + 回合提交后消失；静默 → 等待 → 安抚轮换 → 恢复）`--repeat-each=5` 全过；`chat-ui.test.mjs` 新增尾部状态行结构守卫并把状态条/波形降级断言更新为新结构，失败集合与 HEAD worktree 干净基线一致（11 项既有漂移，本轮 0 新增）；desktop `svelte-check` 0 错误 0 警告；隔离实例 Chromium 截图走查输出速率态与等待态。未跑全量 Playwright、`pnpm verify:feature` 与原生验收。

## 2026-11-08 — 用量与 Trace 观测校准（参考 magpie）

上下文窗口面板引入"厂商实数校准"：每次模型调用把分类估算（消息/记忆/文件/工具结果/技能/工具/系统提示词等九类）按厂商上报的完整提示规模（input + cacheRead + cacheWrite）等比缩放并精确取整到总和；有实数时徽章显示「已计数」，仅估算时显示「估算」，发送中显示「实时」。记忆块按 `<current-memory>` 标记归类，图片按 1600 token 估算归入文件类。矩形树图放弃面积放大，按真实占比渲染（保留 0.4% 最小悬停面积），≈ 前缀只在估算口径出现，缓存命中行标注请求次数。

用量页趋势图改为四层堆叠面积（缓存读取/非缓存输入/缓存写入/输出），明细表拆出缓存读/写列并新增成本列（未计价记录显示 — 而非 0）；成本格式化自适应小数位（≥$100 取整、≥$1 分、更小到万分位），精确值入悬浮提示；紧凑数字仅在缩写时带精确值提示。Trace 页模型排行改按 token 花销排序（与用量页口径一致），副行带请求数与缓存命中率；模型明细表补缓存读/写与成本列；排行占比列新增内联比例条。共享成本格式化函数收敛到 `analytics.ts` 一处。

补丁（同日）：① 树图内容占比不足窗口 30% 时等比放大到 30% 展示面积（`CONTEXT_MIN_SHARE`，剩余空间按差值缩减，标签/百分比保持真实值）；② 外部渠道会话（飞书等）此前在 `/api/sessions/:id` 永远 404（web 索引不含外部镜像），面板报「实时刷新失败」并回退显示上一个会话的 usage——现在外部转录构建器携带 assistant 行的 `usage` 与 `contextBreakdown`（legacy 快照在投影边界补零为九类），面板新增 `external` 分支轮询只读转录端点，ChatView 在 external 视图下所有上下文入参（usage/sessionUsage/messages/activities/streaming）都改源自镜像转录，杜绝跨会话串数据。

同日再补：树图每块最小展示面积 0.4%→1%（放得下紧凑标签），块标签改两档（≥10%宽且≥15%高显示名称+数值，≥5%宽且≥8%高只显示名称），轮次块不再不可读；标签与百分比仍为真实数值。

验证：`contextPreflight`/`storeContextCheckpoint`/`conversationProjection`/`contextWindowView`/`presentation`/`desktopUsage`/`desktopTrace`（新增模型排行按花销排序与成本累计用例）定向测试与 `analytics.test.ts` 通过；`pnpm check` 与 `desktop:check` 0 错误 0 警告；`chat-ui.test.mjs` 用量/Trace 观测守卫更新为新结构后通过，失败集合对比 HEAD 基线仅剩 11 项与本轮无关的既有漂移。旧会话快照（无九类分类、无上报总量）按遗留路径渲染为估算口径。隔离实例冷启动走查待执行。

## 2026-11-07 — 任务会话执行形态修订（可见会话、直播、插话、成员子会话）

看板任务绑定真实可见会话：单 Agent 任务创建即生成一条普通 Web/Project 会话（标题=任务名，origin 标记 `kanban`），每轮执行从派发简报到模型回复全量直播流式进该会话；成员回执以【成员名 回执】回流主会话。Team 成员各自拥有只读子会话（挂在主会话之下，不出现在任何平铺列表），轮次输出与派发简报落进对应子会话。会话窗口发消息即插话：进行中轮次立即注入，无轮次时落为待处理输入（下一轮开工读取）；成员子会话只读，发送一律 409。会话列表行（侧栏会话树、Agent 首页历史、Project 会话列表）为任务会话显示「任务」标记（纯视觉，其余与普通会话一致）；任务详情新增「打开会话」入口与成员会话二级入口（打开时隐藏输入框），详情回复框改走 `kanban_steer`（先注直播轮次、失败回退输入通道）。验证：kanbanStore/kanbanRuntime/plans 服务端与 stream/chat/steer 路由定向 node:test 通过（含可见会话直播、轮次投递、steer 生命周期、成员回流、子会话路由、发送路由 8 项 plans API 用例），`desktop:check` 与暂存子集 worktree svelte-check 0 错误 0 警告，桌面单测失败集合与改动前完全一致；隔离实例冷启动走查与 Playwright 套件待运行。

## 2026-11-07 — 桌面上下文窗口监控

聊天标题栏在原「Agent 全部对话」入口左侧新增 Gauge「上下文窗口」按钮，并把历史按钮改为 History Outline 图标；项目对话标题栏同样提供 Gauge 入口，并按项目 session 的专用 API 读取同一份 transcript、模型 usage 与累计用量。弹窗顶部展示已用上下文、健康状态、模型窗口、剩余 token 与提示词缓存命中率，并标明主图是最后一次模型调用的当前窗口而非会话累计；缓存卡同时显示同一服务端账本的会话累计 token。中部按面积渲染系统提示词/记忆、工具 schema、工具结果、技能、最近轮次、执行中增量与剩余空间：最近轮次逐轮展示，更早轮次自动合并，小区块获得最小可见面积但 token 与百分比仍按真实值显示。轮次行保持「第 N 轮」与简洁数字，副标题给出「当前留存 / 本轮累计」；完整口径说明在悬浮提示中展示（累计值来自模型 usage 账本，即该轮所有模型调用相加；留存值为文本结构估算），数字统一使用 K/M。下方提供内容明细、分类筛选、工具结果聚合与展开全部。弹层打开时持续刷新（执行中 1 秒、空闲 3 秒），流式增量只计一次，标题、图表与剩余量共用总量；请求失败时保留最近数据并提示。

验证：新增 `contextWindowView` 7 项回归（分类缩放、剩余空间、小区块可见面积、轮次折叠、usage 账本优先、CJK 工具结果估算）与 `presentation` K/M 格式回归通过；`chat-ui` 标题栏/Portal/实时轮询守卫通过；隔离实例 Chromium 走查覆盖标题栏打开弹层、区块/剩余空间/内容筛选、Esc 关闭、标题栏两个按钮并排布局、直接打开 Agent 历史，以及中英明暗与 560–1120px 顶栏布局；项目对话 Playwright 用例覆盖 Gauge 打开弹层与项目 session API 轮询；`desktop:check` 0 错误 0 警告。未运行真实模型长任务的持续变化走查与 Vite 构建。

## 2026-11-07 — 任务看板与 Agent／Team 自主执行（第一阶段）

计划页升级为 Todo／Doing／Done 三列看板，附默认收起的「已取消」区域；旧计划按同一状态映射无损投影到看板，卡片拖拽映射为暂停／取消／开始（取消需确认）。手动创建单 Agent 或 Team 任务：负责人、成员（负责人必须在内）、Project、完成条件、累计预算（默认 2M tokens）、审批策略与自动开始；创建后默认自动开始进 Doing。

执行为回执驱动的轮次：执行 Agent 通过回执工具汇报结论、证据、勾选清单、继续意图或提问，无回执不隐式续跑。任务级单飞（合成 chat `kanban:<executionId>`）保证同任务轮次串行；成员轮次使用任务专属上下文，不写 Room 会话记录。Team 任务由负责人按流程串行派活，交接台账与简报传入下一轮，派发前校验交接上限与成员资格。同 Project 任务经推进位串行。

护栏齐备：挂起审批释放租约与执行槽、回答后重入队；预算耗尽转 partial，追加额度（台账保留）后续跑；失败轮次 60s×4 退避自动重试最多 3 次（计数与下次重试时间持久化，重启不丢），记录过非幂等副作用意图的轮次不自动重试、挂起等用户确认；失败轮次保留待处理输入。Desktop 详情为对话式视图：回执／交接／用户输入按时间合并成信息流，进度清单、提问与审批提示卡、回答输入框。API 新增看板投影（`view=board`）、任务 bundle（`kanban=true&id=`）与 `kanban_create`／`kanban_start`／`kanban_answer`／`kanban_budget` 四个动作。

验证：durable 看板运行时／存储／回执工具／plans 服务／Desktop plans API 定向 node:test 全部通过；`desktop:check` 0 错误 0 警告；看板／详情／创建对话框 Chromium 定向 UI 用例及受影响 plans UI 用例通过；隔离实例冷启动走查（空看板 → 建任务 → 回答 → 重启后投影与输入持久化）通过。desktop contract、api.ts、i18n、本文件与 CHANGELOG 与另一并行工作流交叉修改，暂存子集在 detached worktree 复核（svelte-check 0/0 + 服务端 7 项）。全量 `pnpm verify:feature`、完整 Playwright 套件（含 WebKit）与原生 Tauri 验收未执行；trigger 来源插件（GitHub Issue／飞书／表格）为第二阶段，未开始。

双轴代码审查（规范 + Spec）后修复两处实现偏差：同 Project 推进位由按轮释放改为任务级持锁（等待／暂停／重试均持有，Done 或已取消才释放并唤醒同 Project 下一个排队任务，原测试断言的按轮交错按 Spec L169 判为错误并重写）；零完成条件的看板任务不再自动完成，verify 挂起等用户确认。同时收敛 `kanban_create` 请求体为字段白名单（identity／来源字段仅限内部调用方）、修掉 `boardPage` 清单进度重复查询与创建对话框死分支。

外部复查（另一 Agent 独立审查）确认的 5 个生命周期阻断缺陷全部修复并补定向用例：运行中暂停/取消现在会结算尝试与控制请求（不再永久停在 running）；崩溃恢复的看板任务按副作用台账审核后续跑或挂起（未知副作用进恢复审核）；轮次运行中提交的输入只在其简报呈现后才算消费；人工验收开关生效（关=执行者申请即完成，开=验收等待 owner）；`kanban_receipt` 新增 proposeConditions（无条件任务先提案再等用户），owner 经 `kanban_conditions` 动作与详情编辑器修订。同批修复：审批拒绝改为交回执行者（反馈进输入通道，不再直接 failed）、回执证据落 durable_evidence、排队任务停止 1 秒自旋改为无唤醒驻留并显示占用者、同 Project 唤醒按创建顺序每批只领取最旧一个。仍未交付（记入能力矩阵边界）：详情对话投影的模型回复与工具调用、workDir 接入执行目录、创建表单 workDir／Team 选择器等字段、交接纯调度计数、`queryable` probe。

同日看板页布局收口：看板与详情改为两个整页视图——看板铺满内容列，详情落在居中阅读列并常驻返回；删除说明标语、空态插画与统计概览，项目下拉仅在存在项目时出现，连接正常时不显示状态文字、断线才提示重连。卡片去掉次要预算／交接元信息，空列不再显示占位文案；返回后保留看板滚动位置并把焦点还给原卡片。新建入口统一为待办列末尾的 BoxAdd 添加卡，详情操作栏与任务操作统一为带双语 tooltip 的图标（编辑、暂停、取消、删除、开始/继续、会话、预算、发送）；创建任务弹窗固定页头／页脚，仅正文滚动，页头新增关闭图标，矮窗口下取消与创建按钮始终可达；Team 表单的负责人下拉从全部启用 Agent 取选项（不再要求先勾选成员），选中负责人自动加入成员；看板项目筛选与创建任务的项目下拉改为读取真实项目目录并使用项目名称，不再复用看板投影里的 projectId（旧实现会把 `project-2` 这类内部 ID 当项目名展示，且看不到用户已有项目）。无任务或筛选无结果时不再用居中占位替换整页，三列看板始终保留；待办列末尾常驻虚线 BoxAdd 添加卡（唯一新建入口，顶栏不再重复），有卡片时也保留，从筛选项目打开创建时预选该项目。验证：看板／详情／创建窗口（含 520px 矮窗口页脚可达、Team 负责人下拉、真实项目名、空项目看板与预选项目）、连接状态的 WebKit 定向用例 10 项与计划修订窄窗用例通过；本轮改动文件 `desktop:check` 0 错误 0 警告。

同日第三轮（收口外部审查中低项）：跨批并发下同 Project 推进位按创建顺序仲裁——即使推进位空闲，更早创建的排队同键任务也在场时新任务领取被拒并驻留（无唤醒），老任务结算释放时按创建序唤醒，跨批不再插队；进度清单变更从回执记录时移到轮次结算时应用，被忽略的重复回执不再改动清单；`kanban_receipt` 支持模型侧稳定幂等键（恢复重试后同键同文去重，同键不同文给出明确冲突诊断，不再伪造版本冲突）；旧计划 continue_work 不再给看板任务插入伪 plan step。看板详情对话投影落地：新增 `durable_attempt_activities` 表，每轮 runner 返回时快照工具活动与模型最终回复，bundle 暴露 `attempts` 字段，详情页按轮渲染执行记录（工具时间线 + Markdown 回复），挂起审批残留的 running 工具卡读作 info；workDir 接入执行会话工作目录（`workingDirOverride` 从任务配置贯通 ChannelInboundMessage → runner cwd，优先于 Project rootPath）；成员模型与权限按 Spec L164 改为每次派发实时解析（成员 Agent 被禁用/删除立即阻断本轮并进入失败重试，成员快照类型移除冻结授权字段）；创建表单补齐 Agent／负责人／成员选择器（来自 Agent 列表复选）、Project 下拉、workDir、交接上限与人工验收开关；`boardPage` 每卡片 ~6 查询收敛为每表一次批查询；交接计数区分负责人纯调度——协调人派发/改派不再消耗成员交接上限（结算与运行前检查两处一致），成员间交接照常计数、超限挂起等用户。验证：durable store／kanban store／kanban runtime／plans service／channel 单测定向 node:test 198 项通过（新增创建序仲裁、活动投影与交接计数用例），根 tsc 与 desktop svelte-check 0 错误 0 警告。未验证：baseRuntime 成员实时解析与 workDir cwd 的完整 runner 运行时行为（无单测 harness 覆盖，仅类型与调用链走查）、真实模型长任务端到端、全量与原生验收。`queryable` probe 保持未接线：生产工具当前不声明 queryable 副作用类，probe 基建（注入与恢复探测）已有测试覆盖，待真实外部工具接入时再配。

## 2026-11-07 — 桌面服务端点 localhost 化

桌面服务端点发布为 `http://localhost:<port>`（supervisor 托管与 start-server 独立启动两条路径同步修改），并在桌面 App 进程入口设 `NO_PROXY=localhost,127.0.0.1,::1`，绕开 macOS 系统代理对 loopback 流量的劫持：reqwest 只读系统代理主机／端口、不读例外列表，此前桌面全部 API 请求经 VPN 系统代理回连本机服务，实测延迟约 25 倍（26ms → 640ms），代理重载或切换节点时间歇黑洞（含 503），表现为 Agent 首页、项目会话无限「正在加载」。外网流量（模型 API）照常走代理；非 loopback 绑定（局域网访问）保持原 host 不受影响；Tauri HTTP scope 白名单已双 host 覆盖。根因与诊断手法见 [Pitfall #82](docs/pitfalls.md)。

验证：`cargo check` 通过；`start-server.mjs` 语法检查通过；`api-transport-guard.test.mjs` 2 项通过（含新增 scope 双 host 孪生守卫，现有 60/60 条目已覆盖）。运行中的 dev 实例与 Tauri 原生窗口涉及 Rust 重建，待用户重启后走查，未验证。

## 2026-11-06 — 调用链 Token 用量汇总

调用链报告顶部统计卡的 Tokens 改为 K/M 紧凑显示（悬停看精确值），新增「本轮 Token 用量」面板：按缓存读取 / 缓存写入 / 非缓存输入 / 输出四段堆叠条展示构成，并给出缓存命中率（缓存读取 ÷ 全部输入，≥70% 绿、<30% 橙）。下方「会话累计」行汇总该会话全部已记录轮次的调用数、各类 Token 与命中率，并列出「首轮上下文」——会话首次模型调用的完整提示规模（系统提示词 + 工具定义 + 首条消息），作为系统提示词体量的参考值。步骤详情里的 Token 字段同样紧凑显示。数据全部来自 trace store 的 model_call 记录，公开分享快照保留这些汇总（不含标识）。

验证：`traceViewer/report.test.ts` 新增 2 项（本轮/会话聚合、命中率、多轮合并、紧凑格式渲染、无用量时隐藏）共 15 项与 `desktopTrace` 定向测试通过；`tsc --noEmit` 0 错误；深色/浅色、1000px 与 420px 渲染截图走查。在用服务需 `pnpm build` 后重启才生效，真实会话数据走查未执行。

## 2026-11-05 — 插件设置页样式统一

插件设置页两个分区改用同一套行语义：Pi 扩展行复用插件目录行的图标块、mono 版本元信息、单行省略描述与右侧开关/操作布局，常态「已启用」文案不再显示（仅保留暂停/禁用/异常/受限提示）；「运行方式」行控件在长描述下顶对齐；安装输入框与搜索框改用共享控件样式（原 `.text-input` 为无定义死类），来源核对预览加内嵌面板；scoped 样式并入 `styles.css` 共享语义 CSS。插件目录行描述补 `title` 悬浮提示。

验证：desktop svelte-check 0 错误 0 警告；`tests/ui/pi-extensions.spec.ts` 3 个定向用例通过（含安装/卸载/开关持久化、重启保留、390px 窄窗无横向溢出）；桌面宽度浅色截图走查已安装与展开态。

## 2026-11-06 — Pi 扩展聊天交互

Pi 标准授权与输入在所属 Desktop 聊天弹窗，自定义终端入口只在相关会话需要处理时出现。明确指定扩展的执行指令在 Runner 绑定 `piExtensionRun`；弹窗草稿跨页面保留，侧栏定位待确认会话。中间截图只作观察，最终图片显式选定后通过附件交付；纯色图片与可疑截图分别处理，清理回调和共享释放状态分开报告。边界与验证见 [Pi 扩展说明](docs/features/pi-extensions.md)。

## 2026-11-05 — Pi 扩展交互与上下文生命周期

原生交互无 Desktop 客户端时快速失败，断连及无人应答有明确期限；Web 设置可切换运行方式，后台终端由用户主动打开。会话永久清除同步删除原生上下文与缓存；Git 子目录保留根依赖，原生会话接入已配置聊天模型。普通失败仍需核对副作用，环境继承和备份范围见 [Pi 扩展说明](docs/features/pi-extensions.md)。

验证：本地回归覆盖无客户端、断连、应答期限、模型切换、受控 `!` shell、清理与重启发现；真实 Runner 验证模型预算和归属。实际第三方包、Windows、付费模型和原生安装包仍待验证。

## 2026-11-07 — 首页通知中心降噪

- 通知中心与首页工作区按"安静、紧凑、突出内容"重做：`.agent-home-work-card` 由带边框卡片网格降为发丝分隔线平面行（单列、标题左/时间右、两行截断）；删除提示段落、类型徽章、Agent/系统任务前缀、反思统计长句、素材计数句、审批 goal/scope 行、跨渠道文字渠道名与"委托计划"徽章；"已阅收起"更名"已阅"。每日摘要（`handover-summary`）保留为一行计数，标语标题（`homePrepared`）与死代码 `windowLabel` 及对应 i18n 键、CSS 规则移除。
- 验证：`desktop:check` 无新增错误；agent-home（27 项）、agent-home-cards、memory-reflection-home Playwright 实跑全部通过，并按新交互更新断言（渠道用图标表达、标题行 clamp 2 行、已阅按钮名）。

## 2026-11-07 — 首页通知中心

- 首页工作区改为标准化通知中心（`notifications.sqlite` 的 `home_notifications` 表）：type 区分记忆整理/每日素材/任务完成/任务失败/待处理审批/计划完成/跨渠道未读七类卡片，payload 携带类型化字段，详情按 ref 指针回原系统解析；已读状态服务端存储并覆盖全部卡片（委托区不再显示已完成计划，`homeWork.ts` 的 localStorage 收据层已删除），首页只列未读，已阅/全部已阅即收起，read/resolved 保留 30 天。
- 记忆整理卡内联 AgentHomeMemory 确认面板（多条未读时只有最新一行展开面板，旧行只保留已阅）；反思失败与结果统计保留，实时计数更新不覆盖它们。memory-review 通知由反思运行、启动回填、handover reconcile 三层保证"有候选必有行"，与反思统计同 dedupe key（`memory-review:owner:<localDate>`）不重复；已读行在当日待确认数严格增长时重开一次（确认使计数下降不重开）；待确认与技能草稿全部被处理完（含在记忆中心确认）后，未读行由 handover reconcile 自动 resolve，首页不残留无数据可看的空卡（失败行保留失败标记直到已阅），服务端按 `rowid` 决断同毫秒排序。启动回填的技能草稿数按独立 skills 查询统计（原先恒为 0）。任务成功/失败行由事件调度器终态回调写入（internal 事件除外，纯文本提醒除外）；项目 watcher 的任务终态不进 owner 首页。
- 审批挂起镜像为 `action-required` 行（dedupe `pending:<item.id>`），批准/拒绝/决策选项/计划模式动作经 live `handover.pending` 匹配执行（快照不含 expectedVersion，避免版本漂移重开卡片），离开待处理由 handover reconcile 置 resolved；跨渠道未读为单行 `cross-channel:owner`，计数或最新回复变化才重新未读，且 reconcile 不因聚合短暂消失而 resolve（否则已解析行永不复活，会永久静音后续回复），只有已阅结束该行；计划完成为 `plan-completed:<planId>`，只记录 7 天内完成，通知与委托区各出现一次而非两处已阅。`record()` 对相同 payload 不写库，已阅行不会被周期 reconcile 重开；`GET /api/desktop/handover` 的 reconcile 写副作用已在端点注释说明。
- 验证：`homeNotifications`（存储 round-trip、排序稳定性、reconcile 与重开语义）10 项、`events` 终态回调（成功/失败转发、internal 跳过）18 项、`desktopMemory` 8 项、`desktopHandover` 26 项、`candidateStore` 与 `taskScheduler` 相关用例全部通过（`homeNotifications` 连续 5 次复跑无抖动）；`pnpm check` 与 `desktop:check` 无错误无警告；agent-home（27 项）、agent-home-cards、memory-reflection-home Playwright 用例实跑全部通过。原首页"等你决定"卡片区与跨渠道信号卡已撤除。`pnpm desktop:test` 存在 3 个与本切片无关文件的既有失败（agentActivityPolling、commandSystem），不在本次验证范围。

## 2026-11-07 — 首页待确认记忆覆盖项目记忆

- 首页记忆确认面板在 Agent 与 owner 命名空间之外，同样列出 owner 全部项目（`project:<owner>:` 前缀）的待确认候选，与每日反思统计口径一致；其他 owner 的项目候选不进首页。项目候选显示“项目记忆 · 待确认”标签，确认/忽略/编辑及新旧对照在首页完成；对照读取用候选所属项目的 scope 解析原记忆。历史行为（2026-11-01 起）为项目候选只在记忆中心确认，首页计数却包含它们。

## 2026-11-03 — 记忆整理统计统一

- 首页卡片、执行详情与渠道通知共用统计文案，分别显示本次新增、保存记忆和截至本次整理的待确认数量；关闭渠道通知也保留审核统计。旧执行缺少统计时提示未记录，不推断为零。
- 成功且无新增、无保存、无待确认、无技能草稿的整理记录不占首页，仍可在全部任务中查看；运行中和失败记录继续展示。
- 验证：44 项定向测试通过，WebKit 隔离实例用例覆盖统计一致、详情读取、重载及空结果隐藏。真实飞书投递和在用服务生效状态未验证。

## 2026-11-01 — 内置小程序获奖级品质基线修复

- 共享 M3 基线修正（note / todo / meeting-notes / md-preview / 模板五处同步）：浅色 `--md-on-surface-variant` 49.8%→60% 黑（11–12px 元信息在全部浅色表面 ≥5.3:1）、`--md-error` #ff383c→#cc2f36（白字与小字双向 ≥4.5:1，深色不变）；prompt-box 莫兰迪文本次级/弱化色与暗色主色加深、10px 元信息提至 11px；note Smartisan 信纸墨色 #8f7b67→#6e5a3f（信纸对比 2.96→4.81:1）。`#007aff` 品牌蓝按 macOS 惯例保留未动。
- 动效：全部六个小程序清零 `transition: all`（20 处逐处枚举实际过渡属性），补齐 `prefers-reduced-motion` 降级；meeting-notes 降级态保留 busy 按钮文字（原先文字透明 + spinner 冻结导致加载态不可见）；prompt-box 时长收敛为 `--pb-dur-fast` token。
- 交互：todo 任务删除与「清空已完成」、note 笔记删除改为二段式 arm 确认（2.5s 超时自动解除；todo 复用此前已存在但未接线的确认文案）；md-preview 文档删除接入既有 `confirmDialog`，取消键在前获得默认焦点；md-preview Esc 关闭弹层、确认弹窗聚焦安全侧并归还焦点；note 卡片与折叠输入条、prompt-box 筛选标签（span→button）与卡片详情/图片（role=button）补齐键盘可达；todo / md-preview / prompt-box 补全局 `:focus-visible` 焦点环。
- 状态：todo / note / md-preview / meeting-notes 首次加载显示骨架（慢启动不再被误读为空列表）；mini-chat 加载中不再渲染空态文案；prompt-box 新增独立错误态（原因 + 重试），不再与「暂无提示词」混淆；md-preview 文档统计去除顶栏与工具条重复 ID（`stat-words`/`stat-read-time`/`stat-images` 唯一化并接通图片计数）。
- 竞态：todo / note 列表加载补请求序号守卫；todo 新增、note 编辑保存、md-preview 上传/保存设置/测试连接、prompt-box 同前补重复提交锁。
- 机器守卫：`uiDesignBaseline.test.ts` 新增三条守卫并覆盖全部六个小程序（含 astryx 双子的 ui-src 源）——禁 `transition: all`、有动效必须带 `prefers-reduced-motion` 回退、基线对比度 token 明暗两套按 WCAG 公式实算 ≥4.5:1；守卫经负样本注入验证确实拦截。
- 验证：miniapps 模块 22 个测试文件 216 项全部通过（含六个 app 的 UI 断言与守卫）；prompt-box / mini-chat 经 `pnpm prompt-box:build` / `pnpm mini-chat:build` 重建 bundle；六个内置小程序 manifest 版本各 bump 一位（1.2.1 / 1.8.1 / 2.3.1 / 1.8.11 / 1.2.1 / 1.2.1）。隔离实例冷启动走查与桌面 Playwright 套件未执行（本次未动桌面宿主与原生层）；对比度修复后的真实渲染截图走查待用户抽查。

## 2026-11-01 — Pi 1.4 运行时适配

- 八个直接依赖统一锁定 1.4.0；适配请求遥测、Chord 上下文、文档检查点与摘要预算。暂停的恢复任务明确报错，未知副作用不自动重放。
- 正常执行与启动恢复在迁移旧执行库前保存包含 WAL 的一致备份，备份失败不迁移。切换和回滚见 [Pi 升级指南](docs/guides/pi-upgrade.md)。
- 核心定向回归 100 项及适配代码、直接调用方的定向类型检查通过；真实 Provider、当前服务与原生安装包未验证。扩展回归和仓库检查的范围外失败见升级指南。

## 2026-11-01 — Agent 首页成果与记忆审核

- 原成果区和任务卡片共用本期结果面板，以执行 ID 读取正文与文件回执；来源对话独立打开。计划卡片直达对应计划详情；记忆候选展示授权范围内的原值与本次建议，读取失败或原记录不可见时禁用确认。相关服务端与状态守卫 86 项、首页 WebKit 27 项回归及新增失败边界复测通过；执行定位字段经临时 Settings 整对象 round-trip 验证，根／桌面类型检查与生产构建通过。

- 默认首页保留助手身份、运行入口和原业务动作，成果／待决定在上，输入框、快捷起点及单行最近对话在下；共享会话行的打开、右键操作和完整历史保持可用。
- 首页逐条审核当前助手可读的个人及助手记忆候选，支持来源、确认、编辑后确认与忽略，复用原候选库；版本冲突不覆盖新候选，断连禁用写入，恢复后立即刷新。
- 主题使用共享语义 token；隔离走查覆盖 macOS 明暗、Rosé Pine、Brutalism 零圆角和 Terminal 窄窗。生产 API／临时存储 46 项、首页与关联导航 WebKit 23 项通过，记忆审核含恢复场景连续五次通过。原生安装包与当前在用服务未替换。

## 2026-11-01 — 统一会话记忆增量抽取

- 空闲与每日反思共用抽取入口、模型契约、写入规则和持久化进度；入口支持单会话筛选及全部会话遍历。每日补扫包括活动、归档和已授权渠道会话，不处理回收站或不具备记忆资格的消息。
- 同一段消息不因触发方式不同再次调用模型；每日任务等待正在运行的抽取，分批进度只覆盖实际处理的范围。读取旧成功进度后继续处理，不覆盖既有记忆或旧进度数据。
- 非敏感事实直接保存，敏感事实进入待确认；每日审核收集空闲时生成的候选，记忆维护和每日素材继续按各自职责运行。机制与首次处理范围见[记忆写入设计](docs/designs/memory/memory-write-and-recall-v2.md#41-触发)。
- 验证覆盖单会话与全会话互操作、重开进度、并发、分批、渠道、归档、分页、失败和审核；隔离运行时通过正式每日事件入口验证模型调用次数。未重启用户服务，未调用真实 Provider。

## 2026-10-31 — 工作首页按交付类型阅读、当前期次与投递状态

- 交付方可在 Runtime Task 上声明 `briefing`、`topic-proposals`、`document` 或 `generic` 阅读描述；共享完成路径把它随本次结果保存，并由运行时补投递回执。读模型再次校验标题、集合上限、集合身份与链接协议，非法结构退回本次真实文本，不牵连其他交付或审批。
- 首页主区把声明了阅读描述的交付渲染为阅读卡：简报展示导读、最多三个重点及各自来源，选题展示推荐角度、依据、大纲和其他候选，文档展示标题与用途；没有阅读描述的交付继续显示真实结果文本。多条同类交付只让一条占用阅读位，其余保持紧凑行。
- 同一任务只显示最新一期：重试与旧槽位不复制卡片，旧期次仍可通过原执行历史查看；开放决定不随新一期消失。执行概览改为“任务／本期状态／结果／下一步”，下一步只显示真实排期或“未提供”。
- 生成与投递分开表达：站内交付显示“站内交付”，外部渠道在完成时记录“已送达”，没有回执的旧结果不补造已送达。待决定显示来源计划的目标与操作范围。
- 验证：定向服务端 57 项（读模型、完成路径、任务工具、交接 API 与事件）通过；WebKit `agent-home.spec.ts` 20 项通过（含新增简报／选题／期次／投递用例连续 5 次通过）；根类型检查、Desktop Svelte 检查（0 错误 0 警告）与生产构建通过。
- 未验证：真实 Provider 生成的简报不会自动产出专用阅读描述，目前需交付方在任务上显式声明；原生 Tauri、完整浏览器套件与全量 `pnpm verify:feature` 未执行。

## 2026-10-31 — Agent 首页紧凑化与设置页状态表达

- Agent 首页把跨平台回复与下一次安排合并为单行信号带；最近对话由卡片墙改为单列紧凑行账本（渠道图标、标题、预览、来源与时间，最多四条），保留共享会话行的打开、右键菜单与全部历史入口；3 条会话只占三行、不再出现空格子；最多 4 条，约占 224px。
- 向量模型未配置时改为横向紧凑空状态（向量图、说明与主操作同排），移除空状态里无意义的刷新按钮；决策模型在候选模型不可用时显示「待配置」，摘要标题、说明与策略预览同步说明回退行为，替代只把「用于 Auto」置灰。
- 桌面类型检查 0 错误 0 警告，桌面生产构建通过；受影响的首页会话行两项守卫更新后通过（`chat-ui` 套件其余 11 项失败在改动前已存在）。新页面在 Chromium harness 中完成中英明暗与 860px 最小窗口走查；当前运行实例仍为旧构建，原生 Tauri 与 Playwright 全量套件未执行。

## 2026-10-31 — 记忆概览信息分层

- 画像默认展示 180 字预览，完整内容与选取统计按需展开；待确认队列以计数入口置于阅读面板之前，空分区不占位，近期新增与稳定偏好各预览 3 条并可进入全部记忆。
- 偏好条目可直接打开记忆编辑器；向量模型与高级管理独立于视图导航。记录、候选确认和检索维护沿用现有接口。
- Chromium / WebKit 覆盖长画像展开、候选忽略、编辑、视图切换、中英明暗、窄窗、隔离重启与画像缺失降级；原有未收录及向量维护用例通过。记忆投影 5 项测试通过，桌面类型检查无错误或警告。原生 Tauri 与当前运行实例未验证。

## 2026-10-31 — Agent 与渠道目录优化

- Agent 与渠道增加搜索、启用状态筛选与匹配计数；渠道按平台筛选，显示关联 Agent 名称和头像。共享配置并列展示，技术明细及模板按需展开，删除收进更多菜单并确认对象名称。
- 加载错误页内重试，刷新保留结果，旧服务响应不能覆盖新结果。验证涵盖筛选、编辑入口、键盘菜单与取消焦点、失败重试、中英明暗、窄窗及隔离服务重启重入；原生 Tauri 与当前运行实例未验证。

## 2026-10-31 — 用量活跃热力图与频率统计

- 用量页展示最近 365 天的请求/token 热力图，支持点击或方向键查看日期、星期、请求次数和 token 明细；提供已记录累计 token、历史单日峰值、近一年活跃天数、当前和历史最长连续天数、活跃日平均请求数。
- 频率排行按调用类型、Agent 或渠道切换，按请求次数排序。年度统计沿用模型、Agent、Bot 与渠道筛选，独立于短期时间范围；调用类型使用记录中的入口与能力，不分析会话内容。
- 统计只包含留存用量记录，请求包括重试、工具循环和后台调用，不等于用户提问、会话次数或使用时长。当前连续天数在今天尚无请求时从昨天起算；年度图补齐零记录日期，历史累计及峰值保留更早的记录。缺少新版统计数据时明确提示更新服务，不展示伪零值。
- 验证覆盖时区、闰日、连续天数、筛选、零 token、排序与空数据，以及中英明暗、窄窗、键盘操作、失败恢复和隔离服务重启重入。WebKit 选择 Agent 时存在 Floating UI ResizeObserver 通知，定向用例显式标记该通知；其他页面错误仍失败。原生 Tauri 和当前运行实例未验证。

## 2026-10-31 — 会话管理浏览与批量操作优化

- 会话管理将状态切换、关键词搜索和来源筛选放在列表上方，其他条件按需展开；首屏直接展示会话，选中后显示批量操作及其影响说明。自动归档策略展开时才加载，仅编辑策略时显示固定保存栏。
- 修复列表父行拦截子按钮空格键、跨页全选未同步复选框的问题；单项复选框按实际勾选值更新选择，并退出跨页全选。回收站明确显示“彻底删除”，删除仍需确认；筛选或切换视图清空原选择。定向验证覆盖中英明暗、窄窗、预览、搜索分页、全选、删除取消、失败重试与隔离服务重启重入。原生 Tauri 未验证。

## 2026-10-31 — 运行历史加载与页面优化

- 运行历史展示最近最多 200 条记录，提供结果计数筛选、搜索、Bot 筛选与分页；摘要优先展示，运行 ID、工具和后续建议按需展开。加载时保留工具栏，刷新保留结果，加载失败提供原位重试。
- 历史读取采用异步流式扫描，只保留返回范围内的候选记录，再解析文件引用；同一工作区每批只构建一次迁移映射。重复加载请求合并，旧服务响应不能覆盖新服务，进入页面重新刷新。
- 隔离合成用例（1,000 条历史、1,000 项迁移映射、返回 20 条）修复前约 251ms、清单读取 1,000 次，修复后约 9–14ms、读取 1 次；此结果不代表真实用户数据的端到端提速。守卫覆盖排序、损坏记录、事件循环让出、源码 HTTP handler、安全投影和请求竞态；Chromium / WebKit 覆盖中英明暗、窄窗、失败恢复与服务重启重入。原生 Tauri 与当前运行服务未验证。

## 2026-10-31 — 设置页视觉与交互打磨

- 设置表单使用 720px 阅读列与限宽说明；通用页将外观设置排在软件更新之前。主题缩略图展示简化界面结构，主题和 Logo 选中项显示勾选标记，导航提供当前页语义与键盘焦点。
- 验证：桌面类型检查无错误或警告；Chromium / WebKit 定向用例覆盖导航搜索、主题键盘操作、中英明暗、窄窗、隔离服务重启恢复，以及模型、服务商、权限、MCP 页面和固定保存栏。原生 Tauri 窗口未验证；既有 WebKit 保存用例仍会报告页面离开时聊天交接请求取消，与本次外观改动无关。

## 2026-10-31 — 开发规则与设计规范按任务分层（已交付）

- `AGENTS.md` 收敛为项目地图、角色协作与安全边界、工程边界、按任务读取入口、完成验证标准与文档事实源；实施、修复与验证细则集中到 [开发与验证指南](docs/guides/development-workflow.md)，事故索引与完整复盘集中到 [docs/pitfalls.md](docs/pitfalls.md)。
- `DESIGN.md` 收敛为跨页面共用的九类核心视觉与交互规范（视觉方向、适用范围、视觉基础、组件复用、通用布局、通用交互、主题与无障碍、动效原则、实现入口与维护边界）；主题与毛玻璃材质细节进入 [desktop-foundations.md](docs/guides/ui/desktop-foundations.md)，共享布局、组件与滚动/流式动效实现进入 [desktop-patterns.md](docs/guides/ui/desktop-patterns.md)，桌面工作区与页面规格进入 [desktop-pages.md](docs/guides/ui/desktop-pages.md)。
- 清理 Geist 旧规范与 `design.dark.md` 的口径冲突：[geist-design-reference.md](docs/reference/geist-design-reference.md) 仅保留 10 阶色板与文案参考，移除已被 macOS 产品层替代的 40px 控件、Geist 字体及旧暗色说明；记忆向量状态/未收录记忆、Agent 房间界面、Skill 维护弹窗分别归入所属功能与指南文档；`chat-ui.test.mjs` 保留全部产品行为与样式/组件契约断言，移除仅绑定文档旧英文措辞的断言。
- 验证按受影响行为选择，取消所有新用例固定重复五次的要求；原生定向验证与用户主动执行的完整套件明确区分。

## 2026-10-31 — 协作规则合并为单一来源（协作规则调整）

- `AGENTS.md` 成为唯一规则源：新增项目速览与文档地图，合并重复的测试、settings、Bug 流程规则，按架构 / UI / 持久化 / 测试 / 文档分节；新增 §10 Pitfalls 速查（每条一行）。
- `CLAUDE.md` 只保留 `@AGENTS.md` 导入。原 Recurring Pitfalls 全文移到 `docs/pitfalls.md`，编号 1–55 不变；重复的第二个 24 改为 #56，原无编号条目顺延为 #57–#75，「Mini App 安装链补充守卫」并入 #21。
- 统一了两份文件的冲突：开关一律 `IosSwitch`；新组件用 runes；验证按改动类型执行直接相关检查，全量回归由用户执行，结果不写进 `CHANGELOG.md`；文档按职责更新。代码注释、eval、Skill 中的 `CLAUDE.md pitfall` 引用改指 `docs/pitfalls.md`。

## 2026-10-31 — Skill 维护中心（已交付）

- 2026-10-31：整理弹窗固定外壳、保留预览并隔离过期请求，完善路径详情、重试、键盘焦点与减少动态效果。

- 修复（2026-10-31）：Skill 父目录链接显示为已共享，禁止误删共享实体；整目录链接已有回归守卫。

- 技能页提供按需批量查重、文件对照与保留内容选择、备份恢复与确认清理、断链与引用管理；整理和恢复保留备份，失败及进程中断可恢复可逆操作。边界和用法见 [Skill 维护](docs/features/skill-maintenance.md)。

## 2026-10-30 — 延迟加载工具后继续执行

- 已交付：工具搜索加载新工具后，Runner 继续使用同一工具集合，保留原生工具、子任务工具、审批包装与恢复加载方法。Prompt Box 可以通过工具搜索后直接调用或 Codemode 保存，句尾提及仍按普通对话发现工具。
- 根因类别：运行状态对象替换与类型约束缺失。工具刷新回调曾用普通数组替换带执行方法的集合；`MomTools` 类型约束集合及刷新回调，移除 Runner 中对应的强制类型断言和缺失包装时的降级路径。
- 守卫：真实 Runner、本地模拟模型、隔离 Mini App 子进程和临时数据覆盖搜索 → 保存 → 最终回复、下一轮重新发现工具，以及超长内容拒绝写入。用例在修复前复现相同崩溃，修复后连续 5 次通过；Codemode 相关集成测试 15 项通过。既有组装测试没有经过 Runner 的工具刷新回调，未覆盖集合替换。
- 未验证真实 Provider 或用户正在使用的服务；全量 `pnpm verify:feature` 留待整体验收。

## 2026-10-30 — 未收录记忆独立入口

- 已交付：记忆页新增“未收录”Tab，高级管理移除拒绝写入日志。按内容、未收录原因、来源、动作和时间分层展示；明确这些记录不作为长期记忆用于回答。
- 支持内容、原因、来源及标签筛选，显示匹配数；进入和手动刷新读取现有接口的最新 300 条记录，保留已保存记忆与未收录记录的边界。加载、失败重试、空列表和筛选无结果分别提示。
- 沿用共享组件与主题 token，支持即时中英、明暗主题及窄窗。专项浏览器用例使用临时数据和本地模型，覆盖真实接口、筛选、失败恢复、空态及服务重启恢复；原生 App 未验证，全量 `pnpm verify:feature` 留待整体验收。

## 2026-10-30 — 记忆列表显示向量状态

- 已交付：Desktop「全部记忆」逐条展示记忆正文和“已有向量 / 未生成向量 / 向量状态未知”。状态来自存储记录，不以模型已配置代替向量已生成；不向客户端传输向量数组，也不表示向量与当前模型版本一致。
- 高级管理只保留状态与维护操作，移除重复的记忆列表及“查看全部”按钮；回填沿用现有完成后刷新记录的流程。列表沿用当前接口的最多 200 条范围。
- 验证：临时 SQLite 测试覆盖未生成、模型失败、回填后状态及重新打开数据库，移除状态映射可使守卫失败；浏览器用例覆盖列表、接口状态、中英主题和窄窗。原生 App 未验证，全量 `pnpm verify:feature` 留待整体验收。

## 2026-10-30 — 技能管理强化：删除、查重、目录 tips、共享目录整理与 Git 更新

- 2026-10-31：共享整理支持相同内容副本去重、反向链接转为共享实体；原入口保留链接与恢复备份。目标内容变化要求重新预览。根因属于路径身份误判与预览指纹缺项；原守卫只覆盖同名内容替换，新增临时目录回归覆盖这两类情况，无需新增长期规则。
- 已交付：**其他平台技能可管理**。卡片与详情提供删除入口：链接只拆链接本身，真实目录原地备份成 `<名称>.backup-时间戳` 后移除，绝不硬删除；支持按单条入口删除或整组移除，指向被移除目录的兄弟链接会如实报告为断链。移除前 AlertDialog 确认并列出生效路径与备份说明。
- 已交付：**link/copy/共享目录/重复可视化**。发现结果携带三个新标记——全部入口均为链接（`linked`）、内容位于共享 `~/.agents/skills`（`inSharedDir`）、同名技能存在多个物理目录（`duplicate`，与"与 Molibot 已装同名"的 conflict 分开）；「其他平台」视图新增状态下拉（全部/共享目录/有重复/链接入口/独立副本，带计数），卡片以图标+悬浮提示呈现这些状态；`entryCount` 改为按唯一路径计数，不再把多平台共享根重复计数。
- 已交付：**所在目录 tips**。详情页「所在目录」气泡（bits-ui Popover，Portal 到 body）逐条列出该技能在所有工具下的入口路径、所属平台和链接/文件/断链状态；discovered 详情新增「所在目录」管理区，每条入口可单独删除。
- 已交付：**整理目标固定为公共共享目录**。`DesktopSkillConsolidateRequest` 删除 `destination` 字段（molibot-global / project 两个目标一并移除），整理唯一目标是跨工具公共的 `~/.agents/skills`；共享目录不是 Molibot 运行时根（运行时不加载，经用户决策），整理不再写 installation 记录，整理结果以「共享」标记出现在其他平台列表。三种原位置处理（保留链接/移除入口/保留副本）语义不变。
- 已交付：**Git 来源检查更新/更新**。详情页新增「更新」面板：Git 安装的技能对比安装时 pin 的 commit 子目录树与来源仓库 HEAD 子目录树（无关上游提交不误报），有更新时显示 commit 区间并复用既有预检→替换安装→备份链路一键更新；本地副本明确提示"无法检查更新"，链接安装提示"内容跟随源"。`capabilities.updates` 替换为 `gitUpdate`。
- 已交付：**卡片操作 icon 化**。「安装到 Molibot」文字按钮改为 icon 按钮（tooltip 保留全称），「已安装」改为对勾图标，「同名技能已存在」改为警告图标；重复/链接状态同样以图标+悬浮提示呈现。
- 修复：移除确认弹窗标题 `{name}` 占位符未替换（走查中发现并修复）。
- 修复（2026-10-30 追问）：整理目标已有同名副本时「开始整理」永远禁用——`replaceDestination` 此前没有任何确认入口（死状态，V1 起即如此）。现在仅剩 `replace_required` 冲突时冲突块转为注意色并附备份说明，主按钮变为「替换并整理」，点击自动以 `replaceDestination: true` 重跑预检换取新 token 后执行；替换保留双侧时间戳备份（原位置目录与被替换的共享目录旧副本）。
- 性能（2026-10-31 追问）：修掉"读一个文件扫全部技能"的三处根因。① 文件预览 `readFile` 此前走完整 `getDetail`（树 hash + readership，对 discovered 还触发全量 overview 重扫），改为仅解析 baseDir；② `getDetail(discovered)` 不再调 `getOverview()`，直接定位入口目录本地推导；③ `getOverview` 删除对每个受管技能的全树 hash（列表本就不显示 localChanges，新鲜度检测下沉到详情页）。7200 文件 / 180 技能实测：文件预览 148ms→14ms（约 10×）、discovered 详情 139ms→26ms、overview 194ms→69ms。语义取舍：列表 fileCount 为安装/收养时已知值，打开详情时刷新为真实值并显示本地改动。
- 根因类别：状态未建模（重复/链接/共享维度此前不存在于投影）、目标语义错误（整理写进 Molibot 私有目录而非公共目录）、能力缺失（删除与更新无后端动作）。
- 验证：`manager.test.ts` 31 项通过（新增共享目录整理三种模式、remove-discovered 链接/备份/断链、标记、check-update 无关提交不误报、local 不能检查更新；`entryCount` 语义修正同步更新既有用例）；`chat-ui.test.mjs` 新增 discovered 管理能力断言块，全部技能相关断言通过（文件内 9 个失败经干净基线对照确认为既有漂移，非本次引入）；根 `tsc --noEmit` 与 Desktop `svelte-check` 零错误；`pnpm build` 通过。
- 冷启动走查（隔离 HOME/DATA_DIR 实例，中英双语）：API 与 UI 双路验证整理到 `~/.agents/skills` + 原位置符号链接、按入口删除只拆链接、整组删除保留备份、状态下拉筛选、卡片徽标、目录气泡（平台+路径+文件徽标）、整理弹窗固定目标与 already_consolidated/same_root 冲突拦截、删除确认标题替换；英文 locale 文案核对通过。Git 更新面板 UI 未在浏览器走查（manager 测试已覆盖后端）；Playwright `skills-management.spec.ts` 已同步整理新语义但未执行（属预留验证）；全量 `pnpm verify:feature`、`pnpm test:ui` 未执行。


## 2026-10-29 — 顶栏 Agent 首页快捷入口

- 已有对话标题旁的 Agent 名称可点击，复用现有首页导航；支持鼠标、Enter 和空格，悬浮提示注明目标 Agent。普通会话与外部会话使用各自归属，不创建新 session。
- 使用共享文字按钮，保留次级文字、截断及中英主题适配，提供悬停和键盘焦点；未归属与已删除 Agent 仅显示文字。
- 验证：隔离 UI 用例连续 5 次通过，Desktop 类型检查零错误零警告，production build 通过。原生 App 点击与拖动边界未验证；全量 `pnpm verify:feature` 留待整体验收。

## 2026-10-29 — 当前对话更多菜单

- Agent 对话顶栏保留历史、小程序和最右侧文件产物；搜索收进 Reicon More Outline 菜单，并保留搜索框聚焦与关闭后返回按钮。
- 菜单提供复制会话记录目录、在 Finder 打开该目录和删除对话；复用现有路径接口及最近会话的共享可恢复删除处理器。成功删除当前对话后返回所属 Agent 首页，失败保留当前对话与错误提示。
- 修复外部对话搜索读取本地消息的问题，搜索范围与当前显示的会话一致，命中项沿用共享高亮与定位；共享删除处理器在失败时显示现有反馈提示，最近会话和顶栏均可看到错误。
- 验证：隔离实例定向 UI 用例连续 5 次通过，覆盖真实目录查询、剪贴板、搜索高亮、共享删除、语言主题窄窗及服务重启恢复；Desktop 类型检查零错误零警告，前后端构建通过。Finder 系统窗口和原生 App 待专项验收；未运行全量 `pnpm verify:feature`。

## 2026-10-29 — Web 向量通道编辑器语义修复

- 已交付：编辑器使用可聚焦的 `div` 承载 `dialog` 角色，消除 Svelte 的非交互元素角色警告，保留标题关联与现有关闭操作。
- 验证：新增页面编译回归，修复前复现相同警告，修复后连续 5 次通过；客户端与服务端定向编译均无警告。根因属于 HTML 元素与 ARIA 角色冲突，编译回归作为机器守卫，无需新增长期规则。
- 未验证：浏览器冷启动、语言/主题与窄屏走查；未运行全量 `pnpm verify:feature`。

## 2026-10-29 — 对话结果与过程分离、消息空白修复

- 回复区只呈现明确提交的最终结果；上方一个默认折叠的「查看过程」集中承载进度、思考和工具调用及结果，展开后保持真实顺序。十次工具调用不会生成十个独立过程入口。
- 过程展开后使用一条扁平时间线：思考、进度说明和工具节点共用轴线，按真实事件交替显示；移除过程内重复的「思考过程」折叠标题，工具参数与输出仍可单独展开。节点提供有序列表语义和思考类型的可访问名称。
- 修复无步骤消息被全部归入过程、导致回复区空白的问题；持久化结果正文是展示、复制与搜索的同一来源。流式 token 保持未定稿状态，不能按「首次工具之前」猜成答案。
- 共享 Runner 的真实系统提示要求正常工具后回复独立回答原问题，保留必要结论和追问，不以保存确认代替完整交付；不新增总结请求或重跑工具。助手记录先标为过程，运行结束再提交最终或部分结果；无结果的审批/停止回合不会将进度当成旧格式答案。
- SSE 完成回复只取显式提交内容，排除累计 token、线程说明和诊断。审批请求保持可见，拒绝后给出真实结果且不执行文件写入。
- 验证入口：真实 Runner→临时持久化→投影回读、共享展示/控制器回归与定向浏览器用例。全量回归及原生 App、真实 Provider 未执行；具体验收见 [Spec](docs/requirements/conversation-answer-visibility-spec.md)。已有历史记录不自动重写，也不因展开或重载调用模型。

## 2026-10-29 — 统一 Skill Manager（V1）

- 已交付：技能页升级为「Molibot / 其他平台 / 平台」三视图。Molibot 视图只包含 Molibot 全局、Agent 专属和 Molibot 项目（`<project>/.agents/skills`），按来源分组并可从「来源」下拉直接筛选；其他平台视图按 Claude Code、Codex、OpenCode、OpenClaw、自定义平台等分组。外部技能显示来源、共用读取关系和同名冲突，复制或链接安装到 Molibot 范围。
- 已交付：安装前必须经过服务端预检（来源、目标路径、写入清单、冲突、共用消费者、备份说明），执行时引用预检指纹并在写入前复核。独立 `skills.sqlite` 保存来源、安装基线、分发关系与操作收据；替换先做时间戳备份，失败回滚，启动时按 pending 收据恢复或如实标记；卸载只删除 Molibot 管理的入口，链接只删链接本身；仍有外部分发引用时阻止删除。
- 已交付（本轮追加）：**整理**。可把 Codex / Claude Code 等外部目录里的技能复制成 Molibot 的一份规范副本，并把原位置替换为指向该副本的链接（或移除原入口、保留副本），写入前同样预检并确认；原入口备份为时间戳同级目录，失败自动还原。这样同一技能只保留一份内容，各工具继续读到它。
- 已交付（本轮修正）：Molibot 技能目录里已有的技能（含内置技能）识别为**受管理**，不再显示「非 Molibot 安装」；只有 Molibot 目录之外的条目才保留“未记录来源”提示，并改为元信息行上的一个小图标。目标位置已有内容时改为「需确认替换 + 备份」，不再一刀切拒绝。
- 已交付（本轮改版）：详情页内容优先。YAML 元信息以两列表格随 SKILL.md 显示在文件内容上方；作用域、方式、版本、来源、共享工具、分发数和时间收成一行 tag；路径、基线、分发明细和 YAML 说明收进「详细信息」折叠区；Runtime 结论改为标题旁的状态图标，悬浮显示真实加载结论和诊断；外部技能的「安装到 Molibot」改为名字旁的强调色圆形图标（下载/收纳语义），不再占用标题栏。目录改为可展开/收起的真实文件树，不再是全展开的平铺列表。
- 接合与删除：Runtime 与管理层共用有界扫描器（深度、条目、目录、耗时、链接环、忽略目录），链接安装现在能被真实加载器发现；删除旧 `desktopSkills` 投影及旧的技能列表/详情/文件/打开位置路由，搜索配置改为独立的实体级接口。
- 根因类别：同一概念两处实现（Runtime 扫描 vs 管理扫描）。旧 Runtime 扫描不跟随目录链接，所以「安装了但 Agent 加载不到」；旧管理扫描不保留入口与真实目录的关系，所以共用目录会被重复计数。新增 `skillScan.test.ts` 与 Runtime 链接用例分别守卫这两类。
- 验证：`skillScan` 5 项、`manager` 25 项（发现、复制/链接、冲突、替换备份、共用目录、双入口聚合、禁用、Agent/项目计数、链接逃逸、Git 子目录且不执行钩子、分发阻断、平台回读、中断恢复、重复安装、链接源保留、目标断链、同名异内容、扫描根校验、已有技能受管、整理与回链）、预览 2 项、搜索设置 2 项、Runtime 16 项通过；根 `tsc --noEmit`、`pnpm --dir apps/desktop run check`（0 错误）与 Desktop `vite build` 通过。隔离实例浏览器用例 `tests/ui/skills-management.spec.ts` 覆盖分类与来源筛选、内置技能恢复、本地安装、发现 → Copy/Link 安装、整理 + 回链、真实文件树展开、Runtime 状态图标、平台规则保存与重启回读、搜索配置单独保存；WebKit 连续 3 次、Chromium 1 次通过，中英与明暗截图走查无横向溢出；技能相关源码守卫全部通过。
- 未完成：V1.1 更新管理（Git/本地来源变更检测、Diff、历史回滚、批量更新、依赖诊断）未开始，界面不显示更新入口或虚构可更新数量。Cursor / Copilot / OpenClaw 的扫描目录尚未按官方文档逐条核对，界面标记为「路径未核对」。非 macOS Server、远端 Desktop 传输、原生 App 和真实第三方平台热重载未验证。全量 `pnpm verify:feature`、`pnpm test:ui`、`pnpm test:app` 未执行。

## 2026-10-28 — 嵌套工具复用 Pi Durable 官方执行入口

- 已交付：Codemode 与扩展的共享嵌套调用使用 Pi `api.executeTool()` 和 `NestedCallDoc`；删除自维护的嵌套子会话、虚构 assistant 消息与调用去重记录。调用身份、结果复用和任务调度由 Pi 管理。
- 接合：原生父子调用关联到原始 assistant，继续使用共享权限、审批、预算、Trace、用量与媒体记录；内部模型工具通过 Pi `callers: ["tools"]` 隐藏，工具刷新后仍可调用。局部超时通过原生任务取消并等待处理器结束；启动恢复识别嵌套调用，未知外部结果进入核对。
- 删除未接入生产的 `PiDurableKernel`；工具注册保留在 `piToolRegistry.ts`，原有 23 项回归与强杀恢复 fixture 改走正式 `PiConversationRuntime`。恢复不存在的执行时直接拒绝，不创建空数据库。
- 根因类别：第三方 API 接合与调用身份投影。旧守卫主要验证自维护执行入口，没有覆盖官方 nested task 的输入和事件结构；新增正式入口守卫覆盖去重、拒绝、隐藏模型流、取消收敛及启动恢复。临时故障验证已确认守卫能拦截身份、恢复分类、流式映射及取消等待缺失；沿用现有运行时边界规则，无需增加重复 Pitfall。
- 验证与未验证范围见 [Codemode 接入验证](docs/reviews/pi-codemode-integration-validation.md)。未重启用户服务，未调用真实 Provider。

## 2026-10-28 — 桌面向量模型 / 决策模型设置页重做

- 已交付：向量模型页改为“当前召回通道 → 向量通道 → 本地服务”三层。顶部摘要显示 Active 模型、供应商、端点、统计和重新索引/新增；通道改为带状态轨、模型/Host/Key 摘要和独立探测/编辑/删除图标的平面行；空状态使用内联矢量星座插画；新增/编辑进入共享 Dialog，含 endpoint 预览、Key 显隐、必填校验和保存反馈；本地服务未检测到时只保留一行说明和可复制命令。
- 已交付：决策模型页改为“运行状态 → 模型列表 → 思考策略”。顶部摘要显示启停、Auto 模型、默认策略、上限和回退；模型行显示供应商标识、当前使用、启停与“用于 Auto”，展开后配置接入和案例自检；思考策略改为分段控件、策略效果预览和 2×2 参数；新增接入改为供应商选择面板；移除接入走确认弹窗。
- 修复：Tauri HTTP scope 漏掉 `/api/settings/embedding-models`，桌面端向量模型页所有请求被 `url not allowed on the configured scope` 拦截。已补齐 `127.0.0.1` 与 `localhost` 两条 scope，`apps/desktop/src/http-scope.test.mjs` 8 项通过。
- 根因类别：设置页层级与动作密度。原页面把页面标题、分组标题、说明和空状态层层嵌套，主操作与破坏性操作同级平铺，用户无法一眼判断当前使用哪条、下一步该做什么。
- 机器守卫：新增 `tests/ui/settings-model-lanes.spec.ts`，覆盖向量通道必填校验、保存后离开返回回读、删除确认，以及决策模型“用于 Auto”→保存→重新进入后仍保持。`pnpm --dir apps/desktop run check` 通过；中英、明暗、860px 窄窗截图走查无横向溢出。
- 设计：沿用 `SettingGroup`、`Dialog`、`AlertDialog`、`IosSwitch`、`Segmented` 和主题 token；只使用两个页面各自的 scoped CSS，无新依赖。设计规则已补入 `DESIGN.md` 的设置页阅读层级。

## 2026-10-28 — 桌面窄窗标题栏对齐

- 已交付：标题栏共享正文网格列宽，窄窗标题与内容列保持统一左边界；长标题和 Agent／渠道标签按剩余空间省略，右侧图标保持完整。
- 根因类别：响应式布局。独立列宽未跟随窄窗断点，标题与操作区按内容宽度竞争空间。
- 机器守卫：`chat-agent-header.spec.ts` 测量实际对齐与元素边界，覆盖中英明暗、四种宽度、侧栏折叠、文件面板及隔离服务重启。
- 验证：修复前测得窄窗左边界偏移 58px，操作按钮超出分配区域；修复后 WebKit 连续 5 次、Chromium 1 次通过，相关结构断言 4 项、Desktop check 和 build 通过。原生 App 实机复测未执行。

## 2026-10-27 — 服务商分类与失效内置条目清理

- 已交付：配置读取和保存共用服务商身份规则。Azure 使用当前内置 ID `azure`，保留密钥、模型及其他配置；新旧条目并存时以当前 ID 的条目为准。已移除支持的 Google Antigravity、Google Gemini CLI 从有效配置中清理，不显示为自建服务商；普通自建条目保留。
- 根因类别：配置身份未统一。已有 Azure 别名回归只覆盖全局模型选择，没有覆盖服务商配置行；`providerIdentity.test.ts` 补齐保存、列表投影、重复身份、拒绝失效服务商及临时数据库整对象回读，并纳入设置验证集。沿用现有配置 round-trip 规则，不新增重复协作规则。

## 2026-10-27 — 工作首页规格：委托进展与必要介入

更新 [Issue #68](https://github.com/gusibi/molibot/issues/68) 与[工作首页规格](docs/designs/agent-home/personal-agent-dashboard-ui-spec.md)：首页围绕已交代的事呈现成果、下一步责任、必要决定和承诺风险；补充授权边界、正常进展不催促及数日后重新接手的验收要求。保留日报／选题与原测试入口。此次仅修订规格，未实施新增行为，能力状态不变。

## 2026-10-28 — 独立 Embedding Models 页面：多通道、独立 Host/Key、可选本地

- 根因类别：配置归属错误。Embedding 曾经是 `CustomProviderConfig` 的一个可选字段，导致同一时间只能跟随一条文本 Provider；用户无法为多个远端/本地服务分别保存 Host、Key 和模型，也无法在 UI 里清楚看到“当前到底用哪条”。
- 已交付：新增 `plugins.memory.embeddingModels`（`id/name/enabled/baseUrl/apiKey/model`）与 `activeEmbeddingModelId`；旧 Provider 字段通过一次性迁移生成 lane 后删除，不再保留双写；记忆召回只使用 active lane。新增独立 Web 页面 `/settings/memory/embeddings`，支持新增/编辑/删除、每条独立 Host/Key/模型、启用、测试、设为 Active、重新索引、复制端点；Desktop 设置新增“助手 → 向量模型”原生入口，支持同样的 lane 列表、编辑、测试、Active 和本地加入；Provider 页面和 Desktop Provider 编辑器不再显示 embedding 字段；记忆页只保留状态、最近错误、重新索引和“管理 Embedding 模型”入口。
- 本地（可选）：页面检测 loopback Ollama / LM Studio，列出 embedding 模型，一键加入并激活；`local-*` lane 按模型生成独立 id，可在同一本地服务下保存多个模型；loopback 免 API Key；不安装/未启动/无模型时不创建 lane，继续远程；已选本地但服务不可用时会自动切回远程 lane。
- 机器守卫：`activeProvider.test.ts` 覆盖 endpoint、active/stale/disabled、loopback 无 Key；`embeddingResolver.test.ts` 覆盖 active 远程、active 本地健康检查、本地失效回退远程、无 active 自动探测并持久化、失败冷却、未保存本地 lane 测试；`localEmbedding.test.ts` 覆盖 Ollama/LM Studio 检测、离线/纯聊天过滤、lane 预设；settings store 覆盖旧字段迁移与新 lane round-trip；记忆页/新页面均做中英、明暗、桌面/移动走查。
- 设计：独立页面使用 editorial hero、CSS orbit、多 lane 卡片、滑入编辑器、本地服务区；不引入图片或新依赖；共享 `settings-custom.css` 语义类；支持 `prefers-reduced-motion`、焦点样式、`aria-live` 与 `aria-current`。中文明色 1440px、英文暗色 1440px、中文暗色 390px 冷启动截图检查，无 console error、无横向溢出；空状态、加载骨架、错误 toast、编辑器、快速测试均实际走查。
- 真实链路：隔离实例迁移出 `SiliconFlow / BAAI/bge-m3` lane，测试连接 1024 维 / 226ms；新增第二条远端 lane 并切换 Active；模拟 Ollama 加入 `bge-m3:latest` / `qwen3-embedding:0.6b` 两条 lane；删除、回切、空状态正常。真实本地模型尚未安装，本地质量/性能未验收。
- 全量相关测试 1147 项：1146 通过、1 跳过；一次全量并发下 `bash-output.test.ts` 的审批等待用例偶发失败，单独运行 28/28 通过，未用重试掩盖。`pnpm check`、`pnpm build`、`pnpm desktop:check` 通过；Desktop `settings-navigation.test.mjs` 覆盖新增入口并通过。

## 2026-10-27 — 记忆向量接不上真实 Provider：选择、endpoint 与记忆页操作

- 根因类别：配置归属 + URL 推导。`resolveEmbeddingTarget` 只读当前文本 Provider，非当前 Provider 上显式配置的 `embeddingModel` 被忽略；`embeddingEndpoint` 直接拼 `baseUrl + /embeddings`，对 `https://api.siliconflow.cn`、`https://cpa.eztoolab.com` 这类不带 `/v1` 的 base 必然 404。结果是用户已有可用模型，日志仍显示 `memory stays lexical`。
- 已交付：`listEmbeddingProviders` 按“当前文本 Provider 优先、其他启用 Provider 兜底”排序；`resolveEmbeddingTarget` 尊重任意 Provider 的显式 `embeddingModel`；探测逐 Provider 回退，失败冷却按 Provider 记录；`embeddingEndpoint` 从 base/path 推导 `/v1/embeddings`；`EmbeddingModelResolver.test()` 返回维度与延迟；记忆管理页新增 Embedding 服务商/模型选择、测试连接、重新索引、自动检测和最近错误；`searchAll` 在 all-scopes 搜索时走 embedding 路径，不再只做词法排序。
- 机器守卫：`activeProvider.test.ts` 覆盖 base 带/不带 `/v1`、`/api`、非当前 Provider 显式模型；`embeddingResolver.test.ts` 覆盖非当前 Provider 不探测、文本 Provider 失败后回退、`test()` 不持久化；`moryCore.embedding.test.ts` 覆盖 all-scopes 语义搜索。
- 真实 Provider 验收（隔离 `DATA_DIR`，未改真实配置）：`硅基流动 / BAAI/bge-m3` 1024 维、约 231ms；自动探测从 `cli-proxy-api` 的 404 回退到硅基流动并写回；零词面重合查询“有哪些忌口”召回“花生会让身体起疹子”；C5 255s、C8 257s、C6 507s 在向量模式下全部通过，启动日志 `embedding_ready provider=硅基流动语音 model=BAAI/bge-m3`。
- Web 冷启动走查：中文/明色/1440px 与英文/暗色/390px 均无 console error、无横向溢出；“测试连接”返回 1024 维，失败模型显示真实 400 错误，“重新索引”完成，all-scopes 搜索命中语义结果。
- 本地 Embedding（可选）：记忆页探测 loopback 上的 Ollama / LM Studio，列出已安装的 embedding 模型；用户点“使用本地模型”后创建 `local-*` 预设 Provider（只用于 embedding，不进入文本路由，loopback 免 API Key），点“改用远程模型”移除预设并恢复远程。未安装、未启动或没有 embedding 模型时不创建本地 Provider，继续使用远程；已选本地但服务不可用时，启动/设置变更会清除本地固定模型并自动回退到远程。
- 本地链路验收：用模拟 Ollama（`/api/tags` + `/v1/embeddings`）验证检测、1024 维测试、本地/远程双向切换、本地服务消失后自动回退、未安装时保持远程；真实本地模型（Ollama/LM Studio）未安装，未做质量/性能验收。
- 当时全量相关测试 1152 项：1151 通过、1 跳过、0 失败；此前偶发的 `codemode.test.ts` stop 时序用例本次未复现，单独运行的 `codemode.test.ts` + `bash-output.test.ts` 为 38/38 通过。`pnpm check`、`pnpm build`、`pnpm desktop:check`（0 errors / 0 warnings）通过。

## 2026-10-25 — 真实 Provider 验收暴露并修复后台抽取失败

- 根因类别：二次 LLM 路径缺少传输协议头。主对话走 `piRunSession`，会带 `x-molibot-session`；后台抽取、反思、画像摘要走 `AssistantService.reply → callDirectCustomProvider`，没有带。当前 `cli-proxy-api` 依赖该头（代理映射到 OpenCode 的 `x-opencode-session`），于是所有自动抽取都返回 `MissingSessionID`，`extraction sweep` 一直是 `failed=1`；C5/C8 只是因为模型主动调用 `save_memory` 才通过。
- 已交付：把 session affinity 头抽到共享的 `sessionAffinity.ts`；`AssistantService.reply` 增加 `sessionId` 并传给直连 provider；session/memory 抽取、reflection、profile summary、daily materials、legacy MessageRouter、embedding 探测与 embedding 请求全部补齐。`subject` 末尾的 `previous/current/old/new/过去/现在` 等限定词在共享 normalization 中去掉，避免同一事实留下两条 active。
- 机器守卫：`customProtocol.test.ts` 断言带 sessionId 时发送 `x-molibot-session`、不带时不发送；Writer 测试覆盖 `user.car.previous`/`user.car.current`/`user.car_previous`/`user.employer.之前` 归一化；新增 e2e 断言 previous/current 两次写入后只保留一条 active，版本链仍含旧值。
- 真实 Provider 验收（`MOLIBOT_EVAL_PROFILE_ID=default`，`cli-proxy-api`）：C5 自然陈述跨会话召回 262s 通过；C6 纠正覆盖 510s 通过（抽取日志 `committed=1 failed=0`）；C8 配偶代词/同义召回 259s 通过。C6 早先失败过一次，定位为上述 session 头缺失 + subject 限定词；修复后连续通过。
- 全量相关测试 1133 项；分组运行时全部通过。全量并发下 `bash-output.test.ts` 的审批等待用例与 `codemode.test.ts` 的 stop 用例各偶发失败一次，单独运行分别 28/28、10/10 通过；判定为时序抖动，未用重试掩盖，也未改动相关代码。`pnpm check`、`pnpm build`、`pnpm desktop:check` 通过。C5/C6/C8 的 golden 仍标记 `slow`；Web 记忆页浏览器冷启动点击走查未执行。

## 2026-10-25 — 记忆 v2 Slice 5：记忆中心、Proposal 审核与 C8

- 已交付：`/api/memory` 增加 `forget`、`list-candidates`、`confirm-candidate`、`ignore-candidate`。Web 记忆页可以确认/忽略待确认候选，删除改为“忘记”（删除 + 隐私抑制，后续抽取不会重建）。
- 已交付：Web 记忆页按 subject 分组，显示 subject/type 徽章；Desktop 全部记录显示 subject，删除同样走 forget。两端都从“记录列表”变成“我记得你什么”的可读视图。
- 已交付：C8 集成用例证明查询与记忆没有词面重合时（“伴侣的纪念日” vs “妻子生日”），稳定画像仍注入配偶事实；C8 golden 已加入，标记 slow。
- 根因类别：写入闭环完成后，读取/管理面没有跟上。Proposal 只在 Desktop 可见、删除不抑制抽取、记录不按 subject 组织，用户无法确认系统到底记住了什么。
- 机器守卫：C8 集成用例；记忆、设置、Desktop、工具、prompt 与 Session 相关共 1105 项，1104 通过、1 跳过；`pnpm check`、`pnpm build`、`pnpm desktop:check` 通过。
- 未完成：golden C5/C6/C8 仍未用真实 Provider 执行；Web 记忆页未做浏览器冷启动点击走查；content 语料没有独立管理界面。

## 2026-10-25 — 记忆 v2 Slice 4：Embedding 自动探测与回填

- 已交付：`CustomProviderConfig.embeddingModel` 成为向量模型的唯一来源，当前文本服务商优先；文本服务商没有 Embedding（如 Anthropic）时回退到其他 OpenAI 兼容服务商。2026-10-27 进一步修正为非当前 Provider 的显式模型也生效，并修复 endpoint 推导。
- 已交付：后台探测常见 Embedding 模型并写回 provider；探测失败冷却 1 小时，记忆继续使用词法检索。启动与设置变更时触发，成功后自动分批回填旧记忆。
- 已交付：mory 按 `embeddingModelVersion` 识别旧向量，模型切换后重嵌入；回填按批返回 remaining，不阻塞启动。
- 根因类别：默认值与配置归属错误。向量能力被放成记忆页的二级配置，且开启后不迁移旧数据；现在把它归到服务商并自动闭环。
- 机器守卫：Resolver 覆盖已配置不探测、探测持久化、失败冷却、Anthropic 回退、文本路由优先；mory 覆盖旧行回填、分批 remaining、模型切换重嵌入；provider settings 增加 SQLite save → load round-trip。记忆、设置、Desktop、工具与 prompt 相关共 879 项通过（1 项跳过）；`pnpm check`、`pnpm build`、`pnpm desktop:check` 通过。
- 未完成：golden C5/C6 仍需真实 Provider；探测失败没有手动重试按钮；Slice 5 的记忆中心与 C8 未开始。

## 2026-10-25 — 记忆 v2 Slice 3：工具面收敛为保存/召回/忘记

- 已交付：模型可见的 `memory` 11 动作工具拆成 `save_memory` / `recall_memory` / `forget_memory`。`save_memory` 按 subject upsert，敏感事实仍转 Proposal；`recall_memory` 返回 id、subject 和内容；`forget_memory` 删除记录并写入隐私抑制，后续抽取不会重建同一事实。
- 已交付：`flush/sync/compact` 从模型工具面移除，维护继续由后台定时任务承担；`add_content`/`search_content` 移出对话工具面，内容语料不再有“保存成功但永不召回”的入口。
- 已交付：trace 的写入回执与主动检索识别支持新工具；`save_memory`/`forget_memory` 归类为 write，`recall_memory` 归类为 read，只读/计划模式可召回但不能写；旧的 `disabledTools: ["memory"]` 在设置加载和运行时展开为三个新工具。
- 根因类别：工具面按实现结构而非调用者意图设计。11 个动作把后台维护和内容语料暴露给模型，长描述只能缓解、不能消除误选；拆成三个意图单一的工具后，模型不需要在动作枚举里做选择。
- 机器守卫：工具行为、trace 回执/引用、权限副作用分类、settings round-trip、prompt 与记忆/Session 相关共 828 项通过（1 项跳过）；`pnpm check`、`pnpm build`、`pnpm desktop:check` 通过。
- 未完成：`runner.test.ts` 300 秒内未跑完，未计入证据；golden C5/C6 仍需真实 Provider；跨 subject 语义冲突、embedding 与 Desktop/Web 记忆中心属于 Slice 4–5。

## 2026-10-25 — 记忆 v2 Slice 2：subject 纠正与读取端互斥

- 已交付：自动抽取前把 Stable profile 与 query 相关记录一起交给模型，要求纠正时复用已有 subject 并返回 `supersedesSubject`；服务端以该字段为准，覆盖模型新造的 subject。
- 已交付：`dedupeByMemoryIdentity` 接入查询选择、画像构建和注入合并，三处都只保留同一 subject 的最新版本；旧版本仍可通过版本链接找回。
- 已交付：结构化事实的短内容下限在 `gateway.add` 与 Writer 统一为 2 字，“不吃辣”这类完整事实不再被自由文本的 8 字启发式丢弃。
- 根因类别：事实身份不稳定。只按内容去重无法阻止同一事实的两个 subject 同时 active；只让模型自由生成 subject 又会让纠正落到新路径。Slice 2 用“画像上下文 + supersedesSubject + 读取端收敛”三件套闭环。
- 机器守卫：C6 集成用例先写“开宝马”，再写“换特斯拉”，断言旧记录归档、检索只返回特斯拉、画像不含宝马、版本链保留两条；`classifier` 与 `profileBuilder` 各新增同 subject 只取最新版本的测试；伪造的 `supersedesSubject` 不会覆盖无关事实。记忆域、Session 域与 prompt 输入共 358 项相关测试通过，`pnpm check` 通过。
- golden：C5/C6 已加入 `evals/golden/c-memory.yaml`，harness 新增 `wait_after_ms` 支持，两个任务标记 `slow` / `baseline: unknown`；因需要真实 Provider 与 4 分钟级等待，未在本地执行。
- 未完成：跨 subject 的语义冲突判定（embedding 相似度 + 极性）、工具面收敛（Slice 3）、embedding 探测与自动回填（Slice 4）、Desktop/Web 界面与 C8（Slice 5）。

## 2026-10-25 — 记忆 v2 Slice 1：空闲会话自动抽取与统一写入

- 已交付：`MemoryExtractionService` 复用 runtime 的 60 秒维护定时器，启动补扫一次；只有“最后一条是 assistant 回复且空闲 ≥90 秒”的本地/项目会话才进入抽取，长会话在 20 轮后每 10 分钟放行一次；单次最多 3 个会话，7 天前的历史不补抽。抽取模型复用 `modelRouting.compactionModelKey`，为空回退主文本模型。
- 已交付：`MemoryWriter` 成为唯一写入策略。非敏感事实用结构化 `domain/type/subject` 直接 active；健康、位置、身份、关系等敏感事实（模型标记或确定性词表命中）只产 Proposal；已遗忘 subject 被抑制；单个条目失败不阻塞兄弟条目，失败写入回执并指数退避。
- 根因类别：写入路径分叉。四条写入路径里只有关键词 `flush` 会直接提交，LLM 路径全部停在默认不确认的候选队列；自然陈述因此永远进不了记忆。Slice 1 把“自动抽取 + 自动提交”接到主链路，下一步才处理 subject 版本互斥与工具面收敛。
- 机器守卫：`memoryWriter.test.ts` 9 项、`memoryExtraction.test.ts` 8 项、`memoryExtraction.e2e.test.ts` 2 项；集成用例证明“养了一只叫豆豆的柯基”不说“记住”也能在另一个 Session 检索到并进入稳定画像，敏感用药陈述只产 Proposal 且不可召回。记忆域与 Session 域相关测试全部通过，`pnpm check` 通过。
- 未完成：golden C5 需要 eval harness 支持轮次间等待；subject 读取端互斥（Slice 2）、`save/recall/forget` 工具面（Slice 3）、embedding 探测与自动回填（Slice 4）、Desktop/Web 界面与 C6/C8（Slice 5）。全量 `pnpm verify:feature`、真实 Provider eval 与原生链路留作整体验收。

## 2026-10-25 — 修复微信 CDN 上传的 Content-Length 错误

- 已交付：微信音频和文件上传由 fetch 自动计算 `Content-Length`，与 SDK 的发送方式一致。应用内 Node 原生 fetch 使用 Undici 8 全局 dispatcher 时，显式长度头会触发 `UND_ERR_INVALID_ARG: invalid content-length header`，请求在本地被拒绝。
- 根因类别：HTTP 客户端集成不匹配。22:38 的两次失败日志捕获相同错误，均在请求阶段约 1 毫秒失败；本地 Node 22.19.0 配合 Undici 8.10.2 重现同一异常，去掉显式长度后成功发送完整字节。
- 机器守卫：新增测试通过项目真实上传函数、Node 原生 fetch、Undici 8 全局 dispatcher 和本地 HTTP 服务执行上传，断言收到完整密文、自动长度头和附件发送结果。修复前失败，修复后相关 19 项测试连续 5 次通过，`pnpm check`、`pnpm build` 通过。独立探针未加载应用的全局 dispatcher，不能覆盖此组合；后续传输回归保留该组合。
- 变更只调整上传请求头，运行中的服务需重启加载新构建；微信客户端实机投递仍由用户复测。

## 2026-10-25 — 工作首页阅读层级与键盘打磨

- 成果与待决定标题对齐；主成果使用清楚的标题、正文预览和来源入口，其余成果采用紧凑阅读行。耗时带中英字段说明，页眉区分核实时间，执行表使用带可访问名称的来源图标按钮。
- 首页输入区与内容同宽；1440×1024 的三份简短成果、两项审批、三条执行记录场景可在首屏看到完整新任务输入区，不缩小正文和共享控件。窄窗顶栏复用紧凑导航布局，隐藏重复身份标题并保留操作按钮。
- 窄窗导航展开时背景工作区不接收焦点；Escape 关闭后回到触发按钮。主题表面、圆角及控件沿用共享系统，阅读行反馈遵守减少动态效果和低性能偏好。
- 验证：首页 WebKit 19 项通过，新增有内容场景连续五次通过；相关源码检查 33 项、Desktop `check` 与 `build` 通过。隔离页面移除焦点隔离后守卫失败，首屏输入区边界用例在密度修正前失败、修正后通过。浏览器用例覆盖隔离冷启动、页面切换、断连后返回恢复、中英即时切换、明暗与零圆角。全量与原生测试保留为整体验收。

## 2026-10-25 — 微信上传分阶段诊断日志

- 已交付：获取上传地址、CDN 请求与读取响应体记录关联文件 ID、阶段和耗时。CDN 失败将非枚举的 Error cause、AggregateError 子错误、调用栈、错误码、errno、syscall、地址和端口转成结构化字段；循环与深层对象截断，避免日志序列化失败。
- 运行信息包含诊断版本、PID、Node 版本、SDK channel_version、运行时长、平台和代理环境变量是否存在，不记录代理值。SDK 上传路径也保留相同的错误结构。
- 上传签名、下载凭证和 AES 密钥不写入这条上传诊断链路，改记存在标志或长度；错误文本中的签名 URL、Bearer 和 JSON 凭证字段脱敏。
- 验证：网络诊断、上传及出站 18 项相关测试连续 5 次通过，`pnpm check`、`pnpm build` 通过。此次增加诊断证据，不宣称历史 CDN 故障已修复；服务重启后由用户再次触发实际场景。

## 2026-10-25 — 工作首页 UI 优化

- 默认 Agent 首页以成果为主区、待决定为侧栏，最大宽度 1152px；主区不足 960px 时待决定排在成果前，只有待决定时全宽显示。其他 Agent 的开始页保持原样。
- 成果主卡完整展示已有结果预览；权限命令可展开，断连时禁用审批操作，恢复后重新可用。下方执行表展示已有记录的标题、状态、时间和来源，窄窗保留字段标签。输入提示为“交给我一件新事…”。
- 沿用原交接数据、事件窗口、快照与审批接口，不增加日报／选题数据结构，不声明已送达、已验收或精确产物预览；完整规格的数据接线仍未交付。新增词条支持中英即时切换，表面与圆角服从主题。
- 390px 默认工作首页收起侧栏，原导航按需覆盖展开；Escape 或遮罩关闭后焦点回到触发按钮，不改写桌面侧栏偏好。
- 验证：工作首页、执行表展开与窄窗冷启动定向 WebKit 各连续五次通过；相关源码守卫 30 项、交接读模型／API／临时设置 round-trip 26 项通过；Desktop `check`、`build` 通过。隔离冷路径覆盖服务重启、首次打开、页面切换及断连后返回恢复。全量 `pnpm verify:feature`、全量浏览器与原生测试留作整体验收。

## 2026-10-25 — 微信 CDN 真实上传专项验证

经用户授权，使用既有音频和当前微信账号测试上传，不调用聊天发送接口。相同 Node 版本下，参数地址与完整地址均返回 HTTP 200 及下载凭证；去除代理环境变量后完整地址上传仍成功。通过项目 `sendWeixinFile` 运行实际上传路径，在发送接口前拦截，确认上传成功且未发送聊天消息。

源码运行与打包运行的 SDK 版本元数据不同，服务端分别返回 `upload_param` 与 `upload_full_url`；两种形式在本次测试中均可完成上传。这些证据不能还原 19:00 历史失败的底层原因，也不能证明桌面服务中的投递已经恢复；历史日志丢失了具体异常，当前独立进程未复现该失败。

## 2026-10-25 — CDN 未分类错误保留底层原因

- 已交付：网络错误分类器对未识别的异常保留底层消息和错误码，诊断中的 URL 隐去查询签名。此前 `unknown` 分支丢弃了这些信息，不能据其判断微信 CDN 故障是代理、TLS 或请求参数导致。
- 根因类别：诊断信息丢失。新增回归在修复前失败，修复后相关 2 项测试连续 5 次通过，`pnpm check`、`pnpm build` 通过；覆盖未识别的 Undici 错误码、无错误码原因及签名脱敏。
- 19:00 的三次真实请求均取得上传地址，在 CDN 请求后 2–3 毫秒失败，未取得 HTTP 响应；错误分类缺少底层信息，实际故障原因尚未确认。相同 Node 版本的本地 HTTP 测试能发送相同长度及请求头的二进制数据；这不能证明真实 CDN 投递正常。

## 2026-10-25 — 微信附件失败回执与网络诊断

- 已交付：微信二进制附件投递失败时，渠道发送失败提示并将异常传回工具；TTS 保留已生成的音频，将 `uploaded` 标为 `false`，不会再把渠道失败当成已送达。可直接发送的文本文件仍可通过文本方式投递。
- 根因类别：异常传播遗漏。渠道将异常转换成提示后正常返回，调用方据此误判上传成功。新增渠道回归在修复前失败，修复后与上传、TTS 的 33 项相关测试连续 5 次通过，`pnpm check`、`pnpm build` 通过。
- 网络诊断：CDN 请求失败保留 DNS、TCP、TLS、超时类别及底层错误码，避免只有 `fetch failed`。16:34 的真实失败已拿到完整上传地址，但 CDN 请求失败；当时日志未记录底层原因，实际投递仍待确认。

## 2026-10-25 — Agent 首页改为“有内容才交接”，按内容轻重分带

- 触发条件：只有交接为 `active` 或上一代仍可显示时才渲染新布局；安静日与首次使用直接回落到与其他 Agent 相同的首页（大身份、输入框、三个起点、最近对话），不再输出安静日结论或“接下来”一行。
- 版式：紧凑身份 + 时间窗 → 正在做的状态带 → 一句结论 → 没办成 → 等你决定 → 今天的结果（一张主卡 + 最多三行，其余展开）→ 跨渠道聚合卡 → 接下来 → 输入框 → 最近对话。待决定默认三张卡；主卡与行同一列，窄窗单列。
- 排序：失败永远最前；完成项里定时／计划交付排在临时对话之前，主卡取第一条；跨渠道临时对话仍只聚合、不计数。
- 取舍：删掉按天分组与逐行列表，结果先给一张可核对的卡，其余是可展开的紧凑行；没有为“接下来”新增数据结构，仍用现有的一件排期。
- 验证：隔离 WebKit `agent-home.spec.ts` 14 项通过（含安静日回落、主卡 + 展开、失败详情聚焦展开、卡片方向键、跨渠道来源按 id 打开）；读模型 17 项、路由 5 项、设置 round-trip 4 项；`pnpm check`、`pnpm --dir apps/desktop run check`、`pnpm build` 通过。全量 `pnpm verify:feature` 未执行。

## 2026-10-25 — 交接只统计定时/计划交付，临时对话回到最近对话

用户反馈：首页“你不在的时候完成了 4 件”其实是他在微信里问过、已经看到语音回复的对话；点进去还报“session not found”。

- 口径修正：交接的“完成”只包含任务／计划交付（lease）。所有临时对话（站内、微信、飞书等）不再成为结果条目；站内对话留在最近对话，其他渠道只保留一张“在其他平台回复了 N 条”的聚合卡，不进入计数。
- 来源修复：条目点击先查内存和 Web 历史，再按 id 询问 external-sessions；trace 记录的渠道与实际渠道不一致时，不再直接报“来源会话已不存在”。
- 删除：上一版为“站内未读”新增的 `seenSessions` 导航字段与写入路径全部移除——它无法回溯历史已读，且会把用户刚看过的对话重新算成未读。
- 根因类别：内容口径错误（把聊天回复当成主动工作）+ 来源解析只查 Web 渠道。
- 机器守卫：读模型 17 项、路由 5 项、设置 round-trip 4 项、隔离 WebKit 14 项（新增跨渠道来源按 id 打开）通过；`pnpm check`、`pnpm --dir apps/desktop run check`、`pnpm build` 通过。
- 源码守卫 317 项中 313 通过，4 项为本工作区既有失败（window header、usage、trace、polling），与本次改动无关。
- 边界：没有统一产物索引，临时对话产出的文件仍不进入结果；失败回复不进入聚合。全量 `pnpm verify:feature` 未执行。

## 2026-10-25 — 微信媒体上传支持服务端完整地址

- 已交付：微信音频附件与图片上传优先使用 `getuploadurl` 返回的 `upload_full_url`，仅返回 `upload_param` 时按协议构造上传地址。SDK 与渠道共用地址解析；完整地址中的签名参数保持原样。没有上传地址时停止发送并报错。
- 根因类别：协议字段处理遗漏。SDK 类型已包含完整地址，但两个上传实现仍强制要求 `upload_param`；原测试仅模拟该字段，未覆盖完整地址响应。
- 机器守卫：新增音频/图片 10 项回归，覆盖完整地址、两字段同时存在、参数地址、缺少地址和 CDN 拒绝上传；首批 8 项在修复前有 6 项失败，最终相关 15 项连续 5 次通过，`pnpm check` 通过。既有发送测试改用临时账号目录。
- 边界：音频仍作为 MP3 文件附件发送；原生微信语音气泡不在此次交付范围。真实账号投递尚未验证，历史失败响应缺少完整字段记录，无法确认每次线上失败的原因。

## 2026-10-24 — 交接的待决定项直达来源会话（无效数据清理）

用户反馈：点“有些事情待我决定”却落到会话列表，不知道是哪一条、也没法处理。根因是交接按 sessionId 在**当前已加载的会话列表**里找目标，跨 Agent、较早或已删除的会话找不到时就退回历史列表。

- 直达来源：条目本身可点，先查内存列表，再按 id 向服务端查询（含归档、跨 Agent），找到就打开该会话并保留审批卡；外部渠道会话仍打开只读记录。找不到才提示“来源会话已不存在”，不再跳一个不相关的列表。
- 无效数据清理：读模型在组装待决定项时校验来源 Session 是否存在；Host Bash 审批的来源被删除时不再展示，并顺手把审批置为过期（`expirePending`），避免在设置页继续留一条永远处理不了的请求；Broker 审批与等待中的运行同样跳过；读模型只报告孤儿 id，写操作仍由路由负责。
- 顺带交付：完成条目跨天时按“今天 / 昨天 / 更早”分组；方向键在交接条目间移动焦点，聚焦时展开被截断的预览。
- 放弃一项：原计划的“同类审批合并成一次允许”不做。Host Bash 存储本来就会把同一 scope 下相同命令的待审批折叠成一条（并对同类 capability 淘汰旧卡），真实重复只剩跨 scope 的罕见情况；按工具批量放行会放大授权范围，不值得。

验证：路由用例 4 项（新增：来源会话删除后条目消失且审批过期）、读模型 13 项、隔离实例 WebKit `agent-home.spec.ts` 15 项（新增：等待行直达来源会话、跨天分组、方向键与聚焦展开）通过；`pnpm check`、`pnpm --dir apps/desktop run check` 与 `pnpm build` 通过。全量 `pnpm verify:feature` 仍未执行（本机磁盘不足）。

## 2026-10-24 — Agent Handover 设计规范与多主题校正

按 DESIGN.md 的 token 与区域规则复查交接页，并用十个主题家族、明暗、中英与窄窗截图逐张核对。

- 主题一致性：交接区原来写死 14/12/999/6px 圆角，等于在所有主题里都画一套自己的卡片；改为 `--radius-panel` / `--radius-small` / `--radius-full`，Windows 98、System 6、Terminal、Brutalism 等零圆角家族现在会得到真正的方角与家族控件，macOS / Rosé Pine / Cyberpunk 保持原有层级。
- 信息层级：结论句改为次级表面上的引导句；未办成与等你决定排在已完成之前（此前待决定项被 5 条历史挤到首屏之外）；等你决定默认 3 条，已完成默认 5 条。
- 卡片降噪：三类条目共用一个带分隔线的条目组，不再每行一张卡；已完成行去掉逐行“已完成”徽标，只保留“重试后完成”；来源 Agent 只在不是当前 Agent 时显示；展开按钮改为文字式“还有 N 件 / 展开全部 N 件”，不再是独立按钮块。
- 首次绘制：读取交接时渲染同形状骨架行（复用共享 `.skeleton-rows`），不再先闪空首页。
- 文案：待决定为零时不再出现“0 件等你决定”，改用“完成了 X 件，Y 件没办成。”或“你不在的时候完成了 X 件。”。

验证：隔离实例 WebKit `agent-home.spec.ts` 12 项通过（含 busy 场景：3 条待决定 + 展开、5 条完成 + 展开、失败原因与截断）；`pnpm check`、`pnpm --dir apps/desktop run check` 与 `pnpm build` 通过；macOS/Windows 98/System 6/Terminal/Brutalism/Rosé Pine/Cyberpunk 明暗与 390px 窄窗截图人工核对。全量 `pnpm verify:feature` 仍未执行（本机磁盘不足）。

## 2026-10-24 — Agent Handover 首页可读性（错误、待决定、任务结果）

按真实用户的截图反馈重做首页信息密度：一屏先给结论与最近 5 条证据，失败不再贴整屏 provider 报文，待决定项有名字和原因，完成项带上交付内容。

- 失败条目：服务端把 `Run failed after model attempts: …` 归类为 `model_auth` / `model_missing` / `account_balance` / `run_budget` / `other`，只保留一句模板原因与截断到 220 字符的原始诊断；界面最多显示两行（`-webkit-line-clamp`），完整内容仍可进入源会话查看。
- 已完成条目：默认展示最近 5 条（此前整块折叠在“展开”后面，导致当天的定时任务结果看不见），其余用“展开全部 N 件”；会话可读时附上该次运行交付内容的两行预览。
- 待决定项：默认展示前 4 条，其余“还有 N 件”展开；等待中的运行不再显示空标题的“等待处理”，改为会话标题或最后一句内容 + “等待你批准 / 等待恢复确认”。
- 残留运行：停在等待状态超过 7 天、且进程早已不在的运行不再进入交接，避免把 9 月的旧行当成今天的待决定（审批项本身仍不受窗口影响）。
- 文案：中英同步新增原因、等待类型与展开计数；`handoverExpandItems` 改为“展开全部 N 件 / Show all N”。
- 启动落点：重新打开应用（新窗口）落在默认 Agent 的交接，刷新、服务重连与页内返回仍恢复上次页面；PA-U3 规则同步改写，原“跨重启恢复”只保留给刷新与重连。

验证：读模型 13 项（含失败归类、交付预览、等待运行标题与残留过滤）、路由与设置 round-trip 3 项、审批分派 4 项、隔离实例 WebKit `agent-home.spec.ts` 12 项（新增 busy 场景：5 条默认、展开第 6 条、失败原因与截断、4 条待决定 + 展开；新窗口进交接而刷新保持当前页）通过；`pnpm check`、`pnpm --dir apps/desktop run check`、`pnpm build` 通过。全量 `pnpm verify:feature` 仍未执行（本机磁盘不足，见上一条）。

## 2026-10-24 — Agent Handover 审批就地处理修正

审查发现交接里的 Durable/Plan 审批此前接到 Host Bash 的解析接口，且载荷缺少审批行 ID 与执行版本，导致按钮点了也不会生效；处理失败的错误状态也没有传到首页。本轮修正并补守卫。

- 审批归属分派：读模型为 Durable/Plan 审批补上 `approvalId`（审批行 ID，与共享的 `requestId` 不同）和 `expectedVersion`；分派逻辑收敛到共享函数 `handoverApproval.ts`——Durable 审批走既有工具审批桥接，同时清理 Broker/Host Bash 记录与执行状态；普通 Host Bash 审批仍按 `requestId` 解析。分派函数有独立用例，不再依赖模板字符串断言。
- 失败可见：`handoverError` 真正传到首页并显示；Host Bash 已批准但命令执行失败、或请求已失效时显示服务端原因，不再出现“卡片消失但什么也没发生”。
- 刷新与确认节流：首页交接随活动轮询刷新时限制为至少 30 秒一次（进入首页、操作完成与服务异常时仍立即刷新）；窗口隐藏与卸载同时触发的两次确认合并为一次，避免重复整页证据重扫。
- 文档同步：设计记录中 Durable/Plan 审批的处理路径改为按审批行解析，能力矩阵证据同步。

验证：读模型 10 项、审批分派 4 项、源码守卫 1 项、隔离实例 WebKit `agent-home.spec.ts` 10 项通过；`pnpm check`、`pnpm --dir apps/desktop run check` 与 `pnpm build` 通过。全量 `pnpm verify:feature` 本轮未执行：当前机器可用磁盘不足 1GB，全量用例会以 `ENOSPC` 失败（已在该环境下复现）。

## 2026-10-23 — Personal Agent 系统提示词与默认人设收口（Momo 默认）

统一默认 Agent 人设为 Momo，清理 Moli 历史遗留与模板冲突，补齐个人助理在时间解析和主动记忆方面的提示词规则。

- 默认模板切换：`IDENTITY.template.md` 与 `SOUL.template.md` 采用 Momo 人设（亲切体贴、有主见、朋友型）；全局 `AGENTS.md` 抽取为角色中立的共用协作底线，移除原硬性技术合伙人汇报格式对其他 Agent 的干扰；`USER.template.md` 移除硬编码个人信息，改为干净骨架。
- 清理冗余：移除已成为默认的 `templates/momo` 子目录，以及未使用的 `BOOTSTRAP.template.md`、`IDENTITY.linus.template.md` 与 `SOUL.linus.template.md`；`profiles.ts` 不再引导注入无用的初始化标记。
- 时间解析规则：`<env>` 注入由 `weekdayInTimeZone` 派生的 `weekday`（如 `Sunday`）；`events` 规范要求在调度前将“明天、下周三、3点”等相对时间明确换算为具体时间并在确认时复述，避免歧义。
- 记忆策略透明化：`memory-contract` 明确对用户显式“记住”的请求立即保存并简要确认，在对话中识别的长期偏好安静记录或自然提及，禁止推测盘问敏感隐私。
- 提示词预算控制：精简压缩 `events` 与 `memory-contract` 语句，确保系统基础提示词维持在稳定缓存预算内。

验证：`profiles.bootstrap.test.ts`、`promptInput.test.ts`、`prompt.test.ts`（共 39 项）通过；`pnpm check` 类型检查通过。未执行全量 `pnpm verify:feature`。

## 2026-10-23 — Agent Handover：默认 Agent 首页交接（PA-HD1–10、12、13）

默认 Agent 的首页从“开始对话”改为一份交接：紧凑身份区、一句结论、可展开的证据条目、需要用户决定的审批/计划/等待运行、输入区与最近对话三条。其他 Agent 的首页保持原样；交接是运行时证据的投影，不创建会话、不承载 Agent Context，输入并发送仍走首次发送创建 Session。

- 新增 `GET /api/desktop/handover` 单一读模型：完成条目来自 trace 的 `run` 完成事实（`runtime_notice` 提供异常说明），承诺兑现/失约来自 `event_execution_leases` 的完成时间窗口，待决定来自 Host Bash 原始待审批、Durable/Plan 等待项与等待中的 Session 运行。任务执行优先于其派生 trace 事实；计数单位是条目，重试成功的任务折叠为一条“重试后完成”，失败条目排在最前。
- 待决定项不受历史窗口约束，永远反映当前状态。Host Bash 与 Durable 审批可凭 `requestId` 在交接内就地允许/拒绝；Plan 首次批准提供“手动执行 / 接受修改后执行”；等待运行与不可就地处理的审批保留源会话入口。客户端不做乐观更新，处理完重新读取服务端状态。
- `lastAcknowledgedAt` 与单份上一代快照写入既有 Desktop 导航设置：离开首页（路由切换、窗口隐藏、页面卸载）时写入，打开时不写；上一代快照最多 20 条并丢弃正文，用于离开后立即返回时仍看到同一份内容。导航保存显式保留这两个字段，避免普通切页把它们擦掉。
- 新增 cron 下次触发计算，复用调度器同一套本地时间匹配语义；下一件已排期事项同时考虑 Runtime Task 与 Durable `next_run_at`，不新增持久化字段。
- 三态：首次使用显示身份、输入区与起点；安静日只显示结论、输入区与“接下来”一行；服务不可达时保留上次内容并标注“未更新”。
- 最近对话与交接按会话去重并补足三条；交接支持中英即时切换、明暗主题与窄窗口。

根因属于“首页缺少统一的运行时证据投影”，没有在客户端拼接计数或另建事件存储。读模型是唯一定义“什么算一件事、如何排序、如何去重”的地方，界面与测试都消费同一结果。

验证：读模型用例 8 项、`GET/POST /api/desktop/handover` 3 项（窗口切换、上一代快照、导航保存不丢字段、审批幂等与源会话同步、Plan 首批准入）、cron 下次触发 3 项、设置整对象 round-trip 与 sanitizer 4 项、隔离实例 WebKit `tests/ui/agent-home.spec.ts` 10 项（含中英、明暗、窄窗、服务中断保留内容）通过；根 `pnpm check`、`pnpm desktop:check` 与 `pnpm build` 通过。未执行全量 `pnpm verify:feature`、原生 App 与真实渠道验收。边界：`PA-HD11`（Open Loop）按方案未进入 V1；模型润色未实现（V1 默认关闭，不提供开启入口）；普通运行没有步骤级进度，条目只显示任务摘要与时长；散落产物没有统一索引。

## 2026-11-08 — 会话顶栏 Agent 标识与历史导航

已有会话标题旁显示 Agent 名称，保留渠道来源；顶栏 History（Outline）按钮以右侧浮层展开当前 Agent 的会话列表，未归属会话查询未归属历史。浮层复用调用记录详情的遮罩与滑入滑出动效，通过共享 Dialog 管理焦点，不改变聊天布局或文件 Inspector；列表复用共享会话行，支持搜索、来源筛选、分页、右键操作与当前会话高亮；切换会话后保留列表和各自草稿，点击遮罩、关闭按钮或按 Esc 收起。Agent 首页及侧栏的完整历史页保留批量管理。可输入的 Web 会话不显示刷新；外部只读会话的刷新按钮位于底部只读提示旁。外部会话顶栏依据外部会话身份显示操作，不受本地草稿状态影响。

验证：Chromium／WebKit 定向用例覆盖首次打开、连续切换、分页、来源筛选、搜索空结果与失败恢复、中英明暗、窄窗及隔离服务重启；桌面类型检查 0 错误 0 警告，相关静态守卫 13 项通过；浮层不改变聊天宽度，重复开关、遮罩关闭、焦点返回与抽屉动效通过定向 UI 验证。原生 Tauri 与当前用户实例未验证。

## 2026-10-21 — 计划页连接提示布局修复

计划列表的实时连接与更新时间提示使用独立语义样式，与列表正文对齐，采用主题次级文字和紧凑间距；断线长文案在窄窗口内换行。

## 2026-10-21 — Agent 顶栏图标

Agent 顶栏的文件与附件入口使用 Reicon Library（Filled），Agent 设置入口使用 Tuning3（Duotone）。按钮尺寸、提示和操作保持不变。

## 2026-10-21 — Project 活动隔离与 Agent 首页输入恢复

Agent 导航、首页与总览的活动按会话所属范围过滤，Project 会话即使使用 Momo，也不进入 Agent 活动状态与活动历史；同一 Agent 的普通会话仍正常显示。模型加载状态绑定具体 Session，加载期间返回首页可立即输入，旧响应不能覆盖新会话或已缓存的模型选择，失败后可重试。

根因分别是活动投影遗漏 Project 范围，以及异步加载状态未绑定会话。既有 Agent 归属守卫只验证执行者，模型守卫只检查加载期间阻止发送，未覆盖 Project 排除与中途导航。新增临时会话存储回归与真实加载函数回归；沿用现有作用域及异步响应守卫规则，无需新增协作规则。

验证：新增定向回归均连续 5 次通过，Project 用例使用临时落盘会话并重新创建 store；WebKit 导航、实际发送与服务重启恢复用例连续 5 次通过。活动投影 20 项、活动轮询 10 项及模型加载界面守卫通过；根与桌面类型检查、构建通过，桌面检查 0 错误、0 警告。未更新当前安装的原生 App，未中断用户服务；全量 `pnpm verify:feature` 留待主动执行。

## 2026-10-21 — Personal Agent 客户端身份收口与归属核对

按同批 `PA-*` 规则完成 Desktop 侧（PA-U）与启动核对（PA-I6）。

- Agent 首页的最近历史改为按 Agent 限定的服务端查询（limit 5），不再从 100 行全量列表里截取；未归属探测保持独立的轻量查询。
- `DesktopAgentItem` 新增服务端计算的 `canExecute`（启用且不在删除中），Composer 与空状态不再自己拼 `enabled` 判断；Agent 列表的默认置顶 + 最近活动排序也移到服务端，侧边栏不再重复排序。
- 草稿携带显式 `agentId`：新增 `agentDraftKey()` 与 `SessionDraft.agentId`，`ChatView` 不再用 `agent-<id>` 伪 Profile 并靠 `startsWith`/`slice` 反解身份；发送时把 Agent 作为独立参数交给会话创建接口。传输 Profile 仍是真实 Web Profile。
- 重启恢复改为打开上次停留且仍可执行的 Agent 页面，而不是一律回到默认 Agent；外部会话缺少归属时显示“未分配”，不再回退显示全局助手名。
- 新增 `sessions/agentOwnership.ts`：启动时比较 sidecar 权威字段与 `ui.conversation.agentId` 镜像，冲突只写 `session_agent_ownership_divergence` 结构化日志，不自动改写。

验证：Desktop 行为用例 536 项通过（2 项 providerLogos / CommandSystem 为既有失败，文件不在本次改动内）；源码守卫 317 项通过（3 项 TraceSection 与 onDestroy 相邻断言为既有漂移）；根 `pnpm check` 与 `pnpm desktop:check` 均 0 错误 0 警告；会话身份/生命周期/归属/记忆/外部会话定向 134 项通过。隔离实例浏览器 UI：WebKit `@navigation` 7/7、Chromium `@smoke` 6/6。UI 复核抓到并修复一处回归：首页历史改为异步 scoped 查询后切换 Agent 会先闪空历史，现先同步铺一帧内存列表再替换。未运行 `pnpm verify:feature`、原生 App、真实渠道与付费 Provider。

## 2026-10-21 — Personal Agent 规则落地：身份解析、删除三态、认领与记忆范围

按 [Personal Agent V1 规范](docs/requirements/personal-agent-experience-v1.md) 的 `PA-*` 规则实现第一批结构约束，未新增产品能力。

- 新增唯一身份解析模块 `sessions/executionIdentity.ts`：`agentOfBot` 把“已配置 Bot 空绑定 / Bot 不存在 / 绑定到已删除或缺失 Agent”分开，`resolveExecutionIdentity` 统一产出 `new | pinned | recovery` 与 `reuse | create`。渠道运行时、Web runtime、会话创建、系统提示预览、定时任务、Trace 与活动视图、历史迁移全部改调它；`configuredSessionAgent`（零调用者）与 `app/desktopAgents.ts` 里一套未被路由使用的 save/delete 影子实现已删除。根因属于“同一条规则以同一内联表达式散落在多个入口”，机器守卫 `executionIdentity.test.ts` 扫描 `src/lib/server`、`src/routes`、`src/lib/shared`，禁止在解析模块之外直接读渠道绑定并兜底。
- 删除改为持久化三态 `active → deleting → deleted`（`pendingAgentDeletions`）：先 `agentBlockers` 返回结构化的渠道/任务/运行/审批/Host Bash/未完成 Durable 对象，界面可直接列出；归档失败停在 `deleting`，重启后重试；后两步幂等。删除中的助手立即拒绝新对话与续聊（`requireEnabledAgent`）。
- 外部会话认领真正落盘：`claimExternalSessionAgent` 写入 session 元数据并在重启后保持；`listAgentSessions` 改为信任元数据归属而不是目录名，认领后的历史仍可列出，且不授予执行权限。
- 记忆范围禁止 Bot 冒充 Agent：`namespaceForDomain(agent_self)` 与 `promptMemoryNamespaces` 不再回退 `botId`，无 Agent 身份的范围不产生 `agent:` 命名空间；反思候选、Agent 自述工具与会话提炼同步改为按会话 Agent 归属，缺少身份时明确失败而不是写进 Bot 命名空间。
- 设置新增 `pendingAgentDeletions` 并纳入 sanitize、序列化、ID 复用校验与整对象 round-trip 回归。

验证：`executionIdentity` 契约与源码守卫、会话身份/关联/迁移/runtime、生命周期、设置 round-trip、记忆命名空间与 Gateway、外部会话、Trace/活动、提示词叠加、模型路由、渠道命令、恢复审批与会话提炼共 369 项定向用例通过；`pnpm test:desktop-chat` 324 项通过；`pnpm check` 通过。Trace/活动与提示词叠加用例的夹具补充了真实存在于设置中的 Agent（原先绑定到不存在的 Agent，按新规则应视为未分配），断言语义不变。未运行全量 `pnpm verify:feature`；原生 App、真实外部渠道与付费 Provider 未验收。剩余：PA-I6 启动核对、PA-U 客户端身份收口。PA-H4 已补显式断言。`agent/core/runner.test.ts` 与 `piRecovery.continuity` 为长时程集成用例，本次未执行。

## 2026-10-20 — 桌面思考实时展开，回答时折叠

Chat 与 Project Chat 将模型实际返回的思考集中展示，思考时自动展开，正文开始输出后折叠，支持手动展开；后续正文增量不重复折叠。历史与停止后的思考默认折叠，工具详情保持独立，不重复展示思考。思考区使用透明披露，支持中英、明暗主题和窄窗口；没有思考内容时不显示空区域。

共享 Pi 运行适配器同时转发整块快照与增量中的文本，避免流式思考或回答丢失前缀。根因属于事件投影遗漏，新增临时数据库回归验证实时文本与持久化内容一致；既有界面结构守卫没有覆盖真实流式内容，现补充隔离模型与 WebKit 交互用例。已有共享层与行为测试规则适用，无需新增长期协作规则。

验证：两条 WebKit 交互用例各连续 5 次通过，另有纯文本无思考用例通过，覆盖隔离服务重启、页面重开、中英、明暗与 600px 窗口。Pi 适配器 27 项回归通过，新增前缀守卫连续 5 次通过且已证明修复前失败；桌面定向单元测试 14 项、界面守卫 5 项、模型测试服务 8 项通过。根与桌面类型检查、构建通过，桌面检查 0 错误、0 警告。当前安装的原生 App 未重新构建或验收，用户服务未重启；全量 `pnpm verify:feature` 留待主动执行。

## 2026-10-19 — 调用链报告样式两处修正（重复标签与裸时间戳）

调用链报告（traceViewer 渲染器）两处展示修正：① 时间线根行此前渲染成「本轮执行 / 本轮执行」两行重复——run 节点在报告查询里保留的 name 是 sessionId，旧渲染器对 run 行强制用类型标签覆盖 name，与行首类型 kicker 撞成重复。现在 run 行固定显示单个「本轮执行」（kicker 与行名相同则不再渲染第二行），其它行（模型/工具/输入处理）的类型+名称两行结构不变；② 报告 footer「快照生成于」与展开详情里的「开始/结束」字段此前输出裸 ISO 8601（UTC 带 T/Z），现在统一格式化为本机本地时间 `YYYY-MM-DD HH:mm:ss`（报告在本机渲染，本地时间即用户时间；公开快照在发布时定格）。`report.test.ts` 新增用例钉住两条（修复前失败、修复后通过）；`plugin.test.ts` 在裸 tsx 下因 `?raw` 的 .md 模板导入无法加载，经 HEAD 基线对照为既有环境限制（打包器 runner 可跑），与本次无关。

验证：`report.test.ts` 13/13；根 `pnpm check` 通过；根 `pnpm build` 完成，修复已进预构建产物——正在运行的服务需重启后才生效（未主动重启用户服务）。

## 2026-10-19 — 调用链抽屉层级根修与 tablist 警告清理

调用链抽屉（TraceReportDrawer）打开时右上角关闭按钮与底层窗口 header 按钮重叠。根因是层级囚禁：抽屉挂在 ConversationTranscript 内部，而会话内容都在 `.workspace-main`（`position: relative; z-index: 1`，用于压过窗口拖拽层）的 stacking context 里，窗口 header（z-index 31）是其兄弟层，所以抽屉内部的 `z-index: 140` 永远画不过 header。同款样式的 MemoryTraceDrawer 挂在 `<main>` 之外所以无此问题。修法遵循既有模式（bits-ui `Portal`，同 ConversationRow/Dialog）：抽屉 Portal 到 body，与 header 的层级比较回到根上下文，`z-index: 140 > 31` 正常压过。经隔离实例浏览器探针双向证明：body 层 backdrop 在抽屉关闭按钮位置命中自身；同标记挂在 transcript 内则被底层 header 按钮命中（即用户所见 bug）。结构断言钉死 `Portal to="body"` 防回归。

顺手清理：AgentCityInspector 的 tablist 宿主从 `<nav>`（地标元素不能挂交互角色，vite build 每次报警）换成 `<div role="tablist" tabindex="-1">`（roving focus 仍在 tab 按钮上，容器不进 Tab 序），`svelte-check` 从此 0 错误 0 警告，`vite build` 无 a11y 警告。

验证：`chat-ui.test.mjs` 313/316（3 个失败为既有漂移，见上条）、`agentActivityPolling.test.ts` 10/10、`svelte-check` 0 错误 0 警告、`vite build` 通过。真实抽屉的端到端用例受 trace viewer 插件在隔离实例中未启用所限，以结构断言 + 浏览器层级探针（已删除的一次性验证）代替，如实记录。

## 2026-10-19 — 桌面会话头部刷新归位、文件入口换图标、成功回合隐藏状态行

三处桌面 UX 修正（`apps/desktop`）：① 头部「刷新对话」按钮从 Agent 首页/外部视图改为只在会话详情显示，点击除唤醒共享轮询外还会 `chatStore.reloadActive()` 真正重载当前会话内容，运行中（`sending`）禁用；② 文件与附件入口图标从 duotone FolderOpen 换成 reicon outline `Files`（两个文档，贴合「Agent 生成的一些文件」语义，与头部其余 outline 图标一致）；③ 会话时间线中成功（complete）回合不再渲染「✓ 已完成」状态分隔行，仅失败/中断/等待审批/未知显示并保留错误详情；`TurnStatus.hasAnswer` 字段随之删除，i18n 中 `sessionStatusComplete/NoReply/Recovered` 三个死键清除。注意副作用：先前「已完成但中途出错后恢复」的恢复说明随成功分隔行一并隐藏，错误细节仍可在运行记录查看。

验证：新增浏览器行为用例 `chat.spec.ts`（header refresh lives in the session detail，覆盖首页无刷新→会话详情有刷新→成功回合无状态行→失败回合出现 Run failed 分隔行）连续 5 次通过；`transcriptStatus.test.ts`、`agentActivityPolling.test.ts`（标记断言同步更新）10/15 项通过；`chat-ui.test.mjs` 313/316 通过（3 个失败经 HEAD 基线对照为用量/Trace/AgentNavigation 遗留测试漂移，与本轮无关）；`svelte-check` 0 错误（剩 1 个 AgentCityInspector 既有 warning）。覆盖清单见 `tests/ui/COVERAGE.md`「会话头部刷新与回合状态行」。

## 2026-10-18 — Issue #65：计划与 Room 原生复核、恢复审批修复

计划已在隔离 Tauri 窗口验证生成保存 31 步、编辑与草稿恢复、安全暂停、跨 Session 接续、整体验收、返工重新批准和重启回读；公共 API 删除后原生列表实时归零，旧计划读取与恢复返回 410。Room 已验证普通与 Project 房间、定向与多人回复、审批保留写入资格、跨房间独立执行、停止、成员移除/重入，以及连续两次服务中断后的人工核对恢复。中英、明暗与最小窗口走查完成。原生麦克风实录仍待授权，#65 尚未全部验收。

修复三个共享层问题：测试模式不再自动启动 Durable worker 与后台补投；Room 真实审批入口允许身份匹配的持久化恢复审核，普通非活跃工具审批仍拒绝；等待审核的恢复记录在再次重启后仍保留恢复所有权。恢复审批回归改走真实 Room HTTP 入口，覆盖批准、拒绝、重复点击与审核中再重启，避免直接调用 Broker 掩盖入口缺陷。

验证：计划/Durable/MCP/API 定向 59 项、Room/API 定向 36 项、普通/渠道恢复与候选筛选 4 项通过；两次重启恢复 3 项与计划 API 3 项各连续 5 次通过。后台启动故障注入、恢复审批真实入口和候选筛选均已证明修复前失败。根类型检查与构建通过；全量 `pnpm verify:feature` 按日常验证规则留待主动执行，自动化原生测试框架仍未建设。范围和未验收项见 [本轮证据](docs/work/progress/issue-65/validation-2026-10-18.md)。

## 2026-10-18 — 用量归属补齐：Project 与 Mini App 伪 Agent（实现完成）

症状：用量页 Agent 筛选出现「未记录 Agent」，当天请求消耗无法归属。根因是两类记账路径缺少 `agentId`：Project 模式会话在共享层三处都不携带 Agent 身份（project 池构造不传 runtimeIdentity、runner 对 `ctx.project` 不写 session origin、会话记录本身无 agentId 字段），其全部模型调用（含子代理、扩展流、图片生成 usageScope）落入未归属；Mini App AI 调用（`miniapps/aiFacade.ts` 四处）按设计只有 appId，从不带 agentId。

修法（不引入假 Agent 进语义身份）：`MomRunner` 新增 `usageAgentId` 派生 getter——`runtimeIdentity?.agentId ?? (activeProject ? "project" : undefined)`，五个记账点全部改用；`createMomTools` 新增独立的 `usageAgentId` 选项（仅进媒体 usageScope，语义 `agentId` 继续喂 disabledTools/actor 等，不泄漏伪 Agent）；Mini App 四处记账补 `agentId: "miniapp"`。用量维度里 Project 会话归到 `project`、Mini App 归到 `miniapp`；历史无归属记录维持「未记录 Agent」不变。定时任务路径经 `admitStoredAgentSession` 本就有归属，未改动；Trace 页是另一条 fact 管线（有自己的 bot→default 兜底），未在本次范围。

验证：新增 `piProjectUsage.test.ts`（project 运行记录全带 `"project"`、run 结束 activeProject 清空、非 project 会话保持无归属）与 aiFacade 归属用例，均先证修复前失败（`[null]`）、修复后通过，并连续 5 次通过；`piChildUsage` / `tracker.miniapps` / `desktopUsage` / `desktopMediaTasks` 共 11 项通过；`pnpm check` 通过。服务端改动需 `pnpm build` + 重启服务后生效。

## 2026-10-18 — 桌面服务孤儿 sidecar 自愈（实现完成）

症状与根因链：上一轮桌面进程树被硬杀，supervisor 来不及 SIGTERM 它的 sidecar，服务进程（PPID 1）成为孤儿并继续持有 `service.lock` 与 3040 端口；用户重开 App 时，supervisor 只在启动时读一次 `service-state.json` 并给 2 秒握手窗口去收养，当时孤儿服务事件循环卡顿未应答，窗口永久错过；此后 supervisor 进入 `supervise()` 拉新循环——`choose_port` 避开被占端口、子进程撞租约 exit 73、按崩溃退避重试，永不回到发现/收养路径，App 界面永远无法就绪。

三处根修（`apps/desktop/src-tauri/src/supervisor.rs` + `scripts/runtime/parent-watchdog.mjs`）：

1. 租约冲突（子进程 exit 73）触发 `rediscover_conflicting_owner`：命令感知地等待记录所有者的握手（≤15s），按 `conflicting_owner_action` 处置——兼容托管服务直接收养并移交 `supervise_adopted`（其既有深度健康探测继续兜底"收养到僵死服务"的情形）；版本旧于随包构建的托管服务先停后接管；外部服务与不兼容服务按启动路径同样的规则上报状态。决策纯函数与启动等待窗口（存活所有者 15s / 死亡 pid 立即回落 2s）均有单元测试。
2. 启动收养窗口由固定 2 秒改为按所有者存活状态分级，消除"一次慢应答永久错过收养"的触发条件。
3. 桌面托管 sidecar（`MOLIBOT_DESKTOP_MANAGED=1`）安装父进程守望：每 5 秒检查 ppid，reparent 到 1 即自发 SIGTERM 走既有 shutdown（释放租约、500ms 强退），单次信号后停止轮询；standalone/CLI 不受影响。模块经可选加载器接入，缺失时降级为一条 stderr 日志。

验证：cargo supervisor 单元测试 26 项通过（新增 5 项守卫：冲突收养/替换/外部不误杀/无应答继续拉新/收养窗口分级）；`parent-watchdog.test.mjs` 4 项通过并入 `test:service-bootstrap`；真实进程端到端——临时数据目录 + 短命父进程硬杀后 sidecar 约 1 秒自行退出且服务曾完整启动至 ready；修复后真实 App 冷启动恢复、sidecar 日志无 exit-73 事件；隔离实例 Usage/Trace 浏览器用例 2/2。运行中的服务已带新启动器重启一轮确认。

## 2026-10-18 — Trace 调用趋势与 Agent 执行表现（实现完成，原生验收待验证）

Desktop Trace 顶部优先展示运行次数、运行完成成功率、已记录模型美元估算和缓存命中率。Agent 对比表直接显示同一组指标，点击 Agent 或使用现有筛选会同步更新指标、曲线与列表。运行成功率仅使用明确成功/失败的运行记录，不混用模型请求结果，也不代表任务质量评分；取消、等待与未完成排除在分母外。

新增模型、普通工具、MCP 三条调用次数曲线：今天/昨天按本地小时，近 7/30 天按本地日期，空桶补零；按调用开始时间归桶，明细分页不截断趋势。MCP 按运行时规范的 `mcp__` 工具标识单列，普通工具曲线不含这些 MCP 调用。图例可隐藏曲线并自动调整纵轴，悬停或键盘聚焦时间点查看精确次数；线型与主题颜色共同区分系列。

模型调用事实在脱敏前提取数值费用估算，SQLite 分析投影只读取该数值，不暴露原始 usage 对象。费用只合计已记录的模型估算并显示覆盖次数；无费用记录显示未知，明确记录的零费用保留零。历史记录可能缺少估算，不包含工具/MCP 外部服务费。缓存命中率按缓存读取 ÷（普通输入 + 缓存读取 + 缓存写入）计算，无输入分母显示未知。

## 2026-10-18 — Desktop 用量与 Trace 展示及查询优化（实现完成，原生窗口验收待验证）

用量默认查看今天，用横向指标条展示 Token 总量、请求数、缓存读取和命中率；主趋势图带刻度，环图区分普通输入、缓存读取、缓存写入和输出。模型、Agent、Bot、渠道列表默认展开，以对齐的数值和占比列比较，支持点击筛选和展开完整排行；API、Session 与逐条请求保留在详情中。同一 Provider / 模型跨 API 合并排行，API 仍单独统计。缺失历史 Agent 归属明确显示未记录，不以当前 Bot 绑定推断。

Trace 首屏展示模型请求总数、成功、失败、成功率与全部结果构成，并提供模型、Agent、渠道和 Bot 来源排行；有数据时工具、技能汇总直接展示，逐条请求与诊断默认折叠。成功率只使用成功与失败请求，取消、阻止和未完成另列；重试按独立请求计数。统计覆盖完整所选日期范围，明细分页不截断汇总，不再使用最近 5,000 条作为统计来源。历史 Agent 可从该次运行已记录的身份关联，仍缺失的保持未知。

时间范围使用分段按钮，筛选标签与选择控件在同一行对齐；窄窗自动换列。两页复用语义主题 token、中英文和紧凑数字，精确数值保留在提示中；重新进入页面刷新统计，刷新失败保留已显示数据并提供重试。用量账本按文件变化复用解析结果，图片用量继续实时合并；Desktop 不计算无关周/月汇总，并复用查询内的时区日期转换。3,500 条临时记录的统计层对比为约 603ms → 31ms，总量一致；这不是原生窗口完整打开耗时。

定向集成和展示计算 46 项连续 5 次通过；Desktop 查询参数编码回归通过。界面验证覆盖两页的筛选、错误恢复、隔离服务重启，以及 25 个内置主题的明暗布局、中英即时切换、860px 窄窗和代表性导入配色。新版两项 UI 场景连续 5 次通过，筛选错行故障注入可触发守卫。趋势曲线控制点限制在相邻数据范围，修复零值附近出现负值假象；回归先失败后连续 5 次通过。原生 Tauri 窗口与 HTTP 插件链路仍需原生验收；覆盖与运行方式见 `tests/ui/COVERAGE.md`。

## 2026-10-19 — Desktop Logo 同步原生与 Finder 图标（实现完成，原生验收待验证）

通用设置的 17 个 Logo 同时用于应用内形象、运行中的 macOS 应用图标、菜单栏和 Finder 中当前 `.app` 的图标。Dock 图标保留原图的透明异形轮廓和完整构图，仅等比缩放，不添加背景、底板或蒙版，菜单栏使用独立透明小尺寸 PNG；设置网格预览 Dock 版本，聊天头像保留原图。桌面选择由原生偏好保存，应用 Ready 时恢复，不依赖设置页或本地服务连接；原生更新和持久化全部成功后页面确认选择，失败尝试恢复原图标并显示错误。Finder 图标通过 `NSWorkspace.setIcon` 写入当前应用的自定义文件图标，退出后保留，应用包更新替换后首次启动按桌面偏好重新应用；安装包保留默认打包图标。只读或不可写位置返回错误并沿用现有回滚反馈；开发模式没有 `.app` 时只更新运行中的图标。原先仅存在于 WebView localStorage 的选择不导入原生偏好，首次使用新版需重新选择；浏览器预览继续按浏览器保存。

资源清单由前端与原生构建共享，生成入口为 `python3 scripts/generate-desktop-logo-icons.py`（Pillow）；默认打包资源保持原样。针对性回归覆盖原生调用、失败反馈、并发提交、临时目录偏好整对象保存/重新加载、原生失败回滚与所有 PNG 解码。前端状态 5 项、原生 Logo 逻辑 5 项及浏览器 UI 场景均连续 5 次通过；其他桌面偏好现有 5 项回归通过，Svelte 检查 0 错误（保留既有 1 条无障碍告警），前端构建通过。真实打包 App 的 Dock / Command + Tab、菜单栏即时变化、退出重开及服务中断恢复仍待原生验收，见 `tests/ui/COVERAGE.md`。

Finder 专项使用临时 `.app` 和偏好文件，验证自定义图标标志、Finder API 返回图像的像素变化、保存后重读、应用包替换后重建图标，以及写入失败保留选择和回滚。Logo 原生定向回归共 7 项连续 5 次通过。真实安装应用的 Finder 即时刷新与完整原生冷路径仍待验收；此改动需重新构建并安装桌面应用。

通用外观区域按“主题选择 → 主题导入 → Logo”排列，主题相关操作保持相邻；页面回归断言主题导入位于 Logo 之前。

## 2026-10-18 — Web 并入渠道设置，渠道入口移入助手分组（已交付）

设置导航取消独立「渠道」分组：「渠道」页面移入「助手」分组、紧跟 Agent 之后；原「Web Profiles」独立页面删除，Web 作为渠道的一种并入渠道设置页，分组排序为 Web、Telegram、飞书、QQ、微信。Web 实例使用精简编辑器（基础信息：ID、名称、关联 Agent、权限模式、启停 + Bot Markdown 覆盖文件），不提供放行会话、显示与通知、平台凭据——Web 页面本身在 App 内直接操作，无独立显示配置（DESIGN.md 设置导航分组与渠道身份条目同步更新）。编辑弹窗行结构抽取为 Svelte snippet 复用，列表行「显示自定义」标记仅对外部渠道显示。

实现：契约 `DesktopExternalChannel` 增加 `"web"`，渠道 summary 纳入 web（排第一），`saveDesktopChannelInstance`/`deleteDesktopChannelInstance` 支持 web（无凭据字段策略）；删除 ProfilesSection.svelte、profiles.svelte.ts、无消费方的 profiles API（save/delete/loadDesktopProfileFiles/saveDesktopProfileFiles/hasEnabledWebProfile/sanitizeWebProfileName，含原生命令面板 profiles 目的地与 16 组孤儿 i18n key）；新手引导保留 GET/PATCH web profiles API（`desktopProfiles.ts` 收敛为 resolve/patch/summarize），原服务端 PUT/DELETE 路由分支删除，不留兼容层。

测试：desktopChannels.test.ts 改断言（summary 含 web 排第一）并新增 web 保存/删除用例 32/32；api.test.ts 清理死函数 111/111；desktopProfiles.test.ts 删除已删函数用例 5/5；chat-ui.test.mjs 与导航守卫同步 316/317（1 项为既有 App.svelte 失败，与本条目无关）；settings.spec 新增导航位置断言（Channels 紧跟 Agents、无「Web Profiles」入口、无独立分组标签）与 web 实例精简编辑器走查（新建→分区裁剪断言→保存→重启持久化），双浏览器 10/10、chromium 5 连跑全绿。根 `tsc` 与桌面 `svelte-check` 0 错误（保留 1 条既有告警）；`pnpm build` 完成，重启服务后生效。浏览器验证经隔离实例完成，未触碰真实数据；全量预留 `pnpm verify:feature`、`pnpm test:ui`，本次未执行。

## 2026-10-18 — 渠道 Bot 显示配置进入桌面设置页（已交付）

设置 → 渠道的实例编辑弹窗新增「显示与通知 / Display & notifications」分区：工具进度、思考过程、自动 Runlog 通知、渠道通知间隔（秒）四项均可按 Bot 单独配置，选项含「跟随全局（当前值）」；此前这四项（`ChannelInstanceSettings.display`）只能靠聊天命令 `/toolprogress`、`/showreasoning`、`/runlog status bot` 修改，页面看不到也改不了。实例列表行仅在有覆盖时追加「显示自定义」标记，默认态保持安静；表单补齐「基础信息」分区头，与凭据、Bot 文件分区结构一致。全局与 Bot 两处显示选项标签收敛到共享模块 `displaySettings.ts`，不再两处硬编码。

链路：契约（`DesktopChannelInstance.display`、`DesktopChannelSaveRequest.display`、`DesktopChannelsSummary.defaults`）→ 服务端 `saveDesktopChannelInstance` 经 `sanitizeChannelInstanceDisplaySettings` 落库、summary 携带全局默认值供继承选项显示生效值 → 桌面 store 编辑器携带 display 随保存提交。顺带修复共享层两个真实缺陷：display sanitizer 此前把 `null` 当具体值（`gatewayNotifyInterval: null` 变成 0、`runLogNotice: null` 变成 false）而非「清除覆盖」，且返回对象带 undefined 空键——现按 `sanitizeAgentModelRouting` 风格只收非空键；UI 走查发现测试 harness pageerror 收集器用 `??` 导致空 stack 错误丢失 message，改 `||` 回退。

新增回归 9 项（服务端 display 读写/清空/非法值 6 项、sanitizer null 语义 1 项、UI 结构断言 1 项、浏览器冷路径行为 1 项），其中 2 项在根修前实测失败；服务端用例连续 5 次全绿，浏览器用例 chromium 5 次全绿、webkit 通过，settings.spec 双浏览器 8/8。定向测试 31+113+16 通过；根 `tsc` 与桌面 `svelte-check` 0 错误（保留 1 条既有 AgentCityInspector 告警）；`pnpm build` 完成，重启服务后生效。既有失败说明：`chat-ui.test.mjs` 的「Agent navigation unifies…」用例在本工作区（会话开始前 App.svelte 已有未提交改动）失败，与本条目改动无关，未处理。UI 走查经隔离实例（临时 DATA_DIR/HOME）完成，未触碰真实用户数据，未重放真实渠道消息。全量预留 `pnpm verify:feature`、`pnpm test:ui`，本次未执行。

## 2026-10-18 — 渠道错误兜底不再追加在正常回复之后（已交付）

QQ 私聊中，带失败工具调用的轮次会在正常文本回复后面收到 `Error: <工具输出前 200 字>`（实例：agent 查找 tts-voice 技能时拼装的 `ls` 命令因目标目录不存在 exit 1，输出为技能目录清单，被当作错误正文发出）。桌面端不可见：该通知以 `shouldLog=false` 发出、不写入 session，仅渠道侧投递。

根因是 26f283c4 引入的「本轮已有可见回复就不补发缓冲错误」守卫只统计 `sendVisibleText` 路径：QQ 私聊流式与微信的最终主回答经 `commitMainAnswer → replaceWithoutEdit` 直接送出，文件经 `uploadFile`/`uploadWithoutHandle` 送出，均不置位 `hasVisibleNonErrorReply`，收尾判定误认为「本轮无任何正常回复」，把 `lastBufferedError` 追加进流尾——错误因此恰好出现在最终回复之后的同一气泡里。该洞在 HEAD 已存在，非本次工作区改动引入；微信 `runtime.ts` 为同一份拷贝、同病。

修复：QQ/weixin 的 `replaceWithoutEdit` 与文件投递成功处在送达非错误正文时置位该标记，共 4 处各一行；缓冲错误仅在轮次确实没有任何可见回复时按原设计补发。按流程先写复现回归（QQ 流式主回答、QQ 仅文件投递、微信主回答共 3 项，修复前全部失败且失败输出与线上症状一致），另加 2 项边界用例锁定「静默轮必须补发错误」不被误伤；修复后两文件 12/12 通过并连续 5 次全绿，`tsc --noEmit` 通过，`pnpm build` 重建后经新旧 chunk 压缩码 diff 逐点确认 4 处修复进入新构建。此类送达路径旁路由本次回归守卫，不新增长期规则。

未重启用户正在使用的服务，运行中的服务仍加载 10:11 旧构建，重启后生效；未重放真实 QQ/微信消息。全量预留 `pnpm verify:feature`，本次未执行。

## 2026-10-18 — 模型失败判定与候选切换窗口加固（已交付）

共享 Runner 的失败语义收紧：模型响应带错误时（如 401/402）本轮判定为失败并切换下一个候选模型，不再把任何残留文本（旧窗口遗留、流式部分输出）当作成功答案发送给用户；仅当终态工具已产出用户可见回执（如 Plan 提案）时保持完成语义，避免在备用模型上重复执行。attempt 消息窗口由固定下标改为以 checkpoint 尾消息为锚点读取，投影数组在执行中途被重排（恢复导入、分支投影、压缩）时不再把历史回复扫进本轮窗口。

此前的 `runner-message-boundary` 修复解决了恢复误判把消息起点清零的根因，但错误决策仍存在"finalText 非空即成功"的短路：故障注入证明在同一源码树上，窗口一旦有残留文本（steer 回复、未来任何窗口回归），候选链仍会在第一个报错候选上假成功。本轮补上这层判定防线并移除下标依赖。新增 Runner 决策、锚点窗口与结构守卫回归 7 项，修复前 7 项失败、修复后通过，连续 5 次全绿；改动文件相关测试 48/48，Runner 套件 54/54，受影响 TypeScript 检查通过，`pnpm build` 完成。

正在运行的服务仍加载旧构建，重启后本修复与 `runner-message-boundary` 修复一同生效；未重放真实渠道消息。模型失败重试预算仍为 `maxModelAttempts`（默认 6，环境变量 `MOLIBOT_MAX_MODEL_ATTEMPTS` 或设置可调 1–100），候选链长度由启用的 Provider/模型决定。全量预留 `pnpm verify:feature`，本次未执行。

## 2026-10-18 — 模型降级与恢复不再重发历史回复（已交付）

共享 Runner 将导入的会话历史与本轮执行结果分开读取。主备模型均失败时保留失败状态并输出本轮错误；备用模型成功时只发送并写入本轮新答案；重新打开已完成任务时恢复该任务的结果，不把早期会话回复当成主答案或补充消息。各渠道共用这一结果边界。

根因是恢复判定随 SQLite 文件创建而变化：正常执行创建文件后，模型降级误判为恢复，将消息起点清零。恢复状态现于执行绑定时确定，原生执行打开后消耗；结果读取同时排除原生日志标记的导入历史。原有重试与恢复回归没有会话历史，未覆盖这一组合。新增真实 Runner 的主备失败/备用成功场景和带历史的原生恢复场景，断言发送内容、运行状态、落盘答案与摘要；修复前真实 Runner 两项均因重发历史失败，移除历史保护的故障注入也使恢复用例失败。新增用例连续通过 5 次，直接相关 Runner/适配器/持久会话测试 84/84，受影响 TypeScript 检查通过。此类状态和结果归属问题由机器回归守卫，不重复增加长期规则。

所有验证使用临时数据目录和模拟模型，未重放真实 QQ 消息、未修改历史记录、未重启用户服务。未改动 UI/原生桌面代码；全量预留 `pnpm verify:feature`，本次未执行。

## 2026-10-18 — 外部会话刷新、最近对话排序与音频附件（已交付）

Agent 首页和外部只读会话的标题栏提供「刷新对话 / Refresh conversations」按钮。共享刷新任务更新最近对话、Agent 最新对话时间、当前外部消息与音频文件索引；可见时按既有退避策略自动刷新，恢复可见时立即刷新。默认 Agent 仍置顶，其余 Agent 与最近对话按最新会话时间排序。刷新不改变当前会话；请求失败保留缓存并显示错误，过期请求不能覆盖新连接或较新的文件索引。

外部会话投影复用 `decodePiToolDetails` 解析工具回执，并将 TTS 音频与图像、视频一起恢复为可查看的附件；文件引用仍受会话工作区路径校验约束。根因分别为页面仅在进入时取数、缓存刷新隐藏错误，以及投影漏解码当前回执格式且缺少 TTS 分支。原有回归覆盖重新进入与历史图像回执，未覆盖留在页面时的新消息、当前封装回执和音频。新增守卫覆盖这些场景，以及刷新失败恢复、连接/会话切换、文件索引乱序与越界文件；定向测试 58/58 连续通过 5 次，相关静态 UI 用例 10/10。定向后端 TypeScript 检查与桌面 build 通过；桌面 svelte-check 0 错误，保留 1 条既有 AgentCityInspector 无障碍告警。隔离浏览器验证手动/自动刷新、真实本地 OGG 加载、排序、切换与接口中断恢复，以及中英、明暗和 620px 宽度；不使用真实 Provider 或渠道。此类异步问题由回归测试守卫，不重复增加长期规则。

指定 QQ 会话的当天请求在文本模型阶段遇到凭据过期与余额不足，未执行 TTS；修复展示与刷新不等于恢复模型服务。未替换已安装原生 App，真实 QQ 投递与原生 App 验证留待专项验收；全量预留 `pnpm verify:feature`、`pnpm test:ui`、`pnpm test:app`。

## 2026-10-18 — 持久任务恢复、并发调度与输出交付修复

持久执行器遇到有效的其他实例租约时自动重试启动；实例心跳与过期孤儿回收独立于任务执行，长任务不会阻断续期或其他空闲执行槽。回收保留活跃尝试和当前 worker 的在途认领；数据库认领错误在 worker 内处理，存储忙等待下一轮，致命存储错误停止认领。

整步恢复检查该步骤全部副作用；工具完成检查点只用于诊断，不能授权重放不可幂等操作，已有回执也不能保证重新执行整步安全。QQ 私聊流式更新或最终提交失败时补发完整答案；技能文件预览最多读取 256 KiB，大型二进制附件不会被整文件读入内存。

回归覆盖启动冲突后重试、启动后租约过期、长任务心跳与认领保护、独立任务补位、认领错误、并行工具恢复、QQ 部分帧/最终提交失败和超过 Node 整文件读取上限的稀疏文件。验证记录见 [本轮记录](docs/work/progress/unreleased-hardening-fixes/progress.md)。能力矩阵状态与使用入口不变。

## 2026-10-18 — TTS OGG 转码路径修复（已交付）

内置 `ttsGenerate` 按供应商返回的实际扩展名保存音频字节，再生成 OGG/Opus。请求文件名为 `hello.ogg` 时，小米原始 WAV/MP3 与 OGG 输出使用不同路径，避免 ffmpeg 拒绝原地覆盖。转码失败或 ffmpeg 不可用时，保留的原始音频扩展名与实际格式一致。

根因是文件名与音频格式混用；原测试只使用 `.wav` 文件名，模拟 ffmpeg 也未拒绝同路径输入输出。共享测试 helper 现已模拟这一限制，新增 9 个组合场景覆盖 WAV/MP3/OGG 格式请求与转码成功、失败、不可用，断言工具提示、格式状态、上传路径及文件内容。新增用例修复前 9/9 失败；TTS 工具与供应商测试 25/25 连续通过 5 次。本机真实 ffmpeg 配合本地模拟音频验证 OGG 文件头与发送回调；未访问真实 Provider 或渠道。定向 TypeScript 检查未通过：依赖模块 `prompts/profiles.ts` 的 6 个 `*.template.md?raw` 导入无法解析，改动文件无诊断。此类问题由定向回归守卫，无需新增长期协作规则。全量回归预留 `pnpm verify:feature`，未执行。

## 2026-10-17 — 设置导航按单一轴线重组为 8 组

设置侧栏原来混用三条分类轴（"配的是什么对象" / "它能干什么" / "发生过什么"），于是总出现"这页放哪都说得通"的页面。现在只按一条轴分组——"这一页配置的是什么"，收敛为 8 组：通用、模型（模型 / AI 服务商 / 决策模型）、助手（Agent / 技能检索 / 记忆）、能力（搜索 / 图像 / 视频 / 语音 / MCP / 连接器 / 插件）、渠道（渠道 / Web Profile）、数据与历史（会话管理 / 运行历史 / 用量 / Trace / 服务日志）、安全与权限（执行与权限 / 审批管理）、系统（系统 / 运行环境 / 诊断）。净变化：移动 4 页（会话管理 助手→数据与历史、审批管理 活动→安全与权限、执行与权限 系统→安全与权限、插件 系统→能力）、改名 3 组（工具→能力、活动→数据与历史、总览→通用）与 1 页（技能→技能检索），并删掉只用于排序的 `additionalSections` 字段。设置里的「技能检索」只配置检索的服务商/模型/参数，技能目录仍在主侧栏工作区入口。

新增导航守卫用例 `apps/desktop/src/settings-navigation.test.mjs`：断言 `SettingsSection` 联合类型、`SETTINGS_NAV` 图标与 `SETTINGS_GROUPS` 分组三者一一对应（每页恰好属于一个组、恰好有一个图标、无空组），漏归组或多归组直接失败；已做故障注入验证（删掉一条分组条目即变红，恢复后转绿）。`chat-ui.test.mjs` 里两条把旧分组字面量写死的断言改为语义断言（"共享资源仍可在设置中到达""连接器与 MCP 同级"），分组归属交给新守卫。DESIGN.md 新增「设置导航分类」条目。

验证：`settings-navigation.test.mjs` + `chat-ui.test.mjs` 316/316 通过（含守卫故障注入）；`apps/desktop` svelte-check 0 错误（1 条既有无关告警：AgentCityInspector 的 `<nav>` tablist）；隔离 vite 实例冷路径走查（独立端口 5199、无后端、不触碰运行中的服务与真实设置）：首次打开设置 → 中英双语 + 明暗主题下分组与顺序正确 → 逐个点击迁移页（会话管理 / 审批管理 / 插件 / 技能检索 / 诊断）均正确挂载 → 侧栏滚动到底部可达最后一项、footer 不遮挡。预留未执行：`pnpm verify:feature` 全量回归与原生 App 测试——本次只改静态导航与文案，无运行时链路改动。

## 2026-10-17 — 技能目录 Agent 化：Bot 作用域更名为 Agent，工作区筛选更名全局

技能页筛选分类与数据模型对齐 Agent 中心存储（session 已按 Agent 存放，`sessions/<agentId>/` 即 Agent 工作区）：原 "Bot" 分类实际扫描 `sessions/<agentId>/skills`（Agent 专属技能，目录名即 agentId），更名为 **Agent**；原 "工作区" 分类实际扫描 `~/.molibot/skills`（对所有 Agent 生效的全局技能，与卡片上的"全局"pill 同一事物），更名为**全局**，消除"工作区/Bot/全局"三个名字指两件事的混乱。改动：

- **契约**（`src/lib/shared/desktop.ts`）：`DesktopSkillScope` 的 `"bot"` 更名 `"agent"`，`DesktopSkillItem`/`DesktopSkillDetail` 的 `botId` 更名 `agentId`（附语义注释），`DesktopSkillsSummary.counts.bot` → `counts.agent`。
- **扫描路由**（`/api/settings/skills`）：`sessions/` 扫描段按 agent 语义输出（scope `"agent"` + `agentId`）。
- **桌面映射**（`desktopSkills.ts`）：`coerceScope` 把运行时的工作区层值 `"bot"` 映射为 `"agent"`——运行时对 Agent 工作区和渠道 bot 工作区共用一个工作区层作用域值，桌面端只投影 owner 的 Agent 工作区与全局目录，因此在边界转换而不是泄漏运行时词汇；运行时 `SkillScope` 枚举不动（渠道 bot 工作场景下"workspace 层"仍属实义）。`agent-skills` 路由（定义即"单个 Agent 的技能"）同点映射；Agent 设置页"Agent 专属技能"分组的过滤值从 `"bot"` 对齐为 `"agent"`（该页文案原本就已称 Agent，数据词汇此番补齐）。
- **UI**（InstalledSkillsPane + i18n 中英）：筛选 tab "Bot"→"Agent"、"工作区"→"全局"（复用 `skillScopeGlobal`，与卡片 pill 一致）；作用域 pill 与详情"Bot"事实行显示 agentId、标签用 `skillScopeAgent`。
- **分类修正（用户反馈）**：内置 Skill 会物化到全局技能目录，既是内置也是全局——原分类是"内置优先"的互斥分区（`isWorkspace = !isBuiltin && !isAgent`），导致已安装的内置技能（如 miniapp-creator）从全局分类消失。改为按属性过滤：内置/全局/Agent 三个分类各自独立判定（全局 = `scope === "global"`），计数允许交叉（内置 1 + 全局 20 + Agent 10 > 全部 30 属预期）；内置技能在"内置"分类保留版本/更新控件，在"全局"分类按普通全局技能呈现。

验证：根 `tsc` 0 错误、desktop `svelte-check` 0 错误（1 个 AgentCityInspector 既有 warning，与本次无关）；`desktopSkills.test.ts` + `composerSuggestions.test.ts` 16/16（新增"运行时工作区层映射为 agent 作用域"守卫）、`chat-ui.test.mjs` 315/315、`settings-navigation` 守卫通过。未验证：真实桌面端渲染——后端跑预构建产物，需 `pnpm build` + 重启后在技能页确认分类计数与 Agent pill。

## 2026-10-17 — 默认主题工作区统一：软选中 + 三列表一行语言（技能/自动任务/计划）

按用户反馈两步走，全部只作用于默认 macOS 主题，其他主题（Win98/Raft/导入主题等）保持共享样式表的实色选中渲染不变：

**① 选中配色**：技能选中卡从实色 `--selection-bg` 整卡填充改为**软选中**——16% 淡染 + 同色 40% 1px 内描边，文字保持画布色阶（实色大面积铺开过艳、子元素整体重着色让选中卡像异质组件）。用户随后要求计划与自动任务同款，并明确"其他主题不要这么改"——落为 `themes/macos.css` 内经 `[data-theme-region="chat"]` 钩子（工作区页面挂在 chat 内容区内，家族文件只允许经 region 钩子改 chrome，有守卫测试）作用域的软选中块，覆盖技能卡、当前文件行、自动任务行、计划行四类表面；基础实色规则原样保留给所有其他主题。同时修复悬浮层叠 bug：`workspaces.css` 后加载且特异性更高，悬浮到选中项会把选中色洗成灰色——技能行/文件行/自动任务行/计划行悬浮规则统一加 `:not(.selected)` / `:not(.active)` 守卫（纯防洗掉，不改各主题观感）。

**② 三列表一行语言**：默认主题下自动任务（直角平面）、计划（圆角行）、技能（卡片 tile）三种风格统一为计划页的行列语言——平面行 + 发丝分隔线 + `--rounded-sm` 圆角交互形 + 软选中；技能列表模式的卡片 tile 摊平为行（`background: transparent` + 底部分隔线），卡片只保留在关闭详情的网格视图（高程在那里表达网格语义）；摊平后悬浮回到与另外两个列表一致的 `--fill`。摊平与选中规则写成互斥对（`:not(.selected)` / `.selected`、相同解剖结构），避免同块内特异性压过导致半选中状态（开发中实际出现过，已修）。DESIGN.md 选中语言小节与工作区主从布局小节落相应规范。

验证：`chat-ui.test.mjs` 315 项中 313 通过，2 项失败为 `App.svelte` 并行修改导致的既有失败（settings 导航 sections 断言，与本次无关）；更新"strong selection"守卫断言为双层语义（基础实色 + macOS 软选中经 region 钩子）并新增列表语言断言；故障注入验证新守卫能被对应故障弄失败。真实浏览器加载线上 CSS 的静态校验页走查：macOS 暗色下四类选中面计算样式均为 16% 淡染+描边、三列表行语言一致；Win98 亮色下技能卡/文件行/任务行/计划行保持海军蓝实色选中、自动任务行 0px 圆角，主题特色未受影响。

## 2026-10-17 — 协作规则调整：精简测试验证流程（定向验证 + 全量预留）

优化 `AGENTS.md` 测试用例执行规则，避免日常小需求过度验证（动辄耗时数十分钟）：
- **定向精准验证**：日常开发与代码修改后，仅执行与改动直接相关的测试（对应单测、受影响模块局部集成测试、设置字段 round-trip）和局部类型检查；未改动部分不跑验证。
- **全量回归预留**：全量核心回归（`pnpm verify:feature`、全量核心套件、Playwright UI 测试、原生 App 测试等）降级为阶段验收/发版预留命令，日常不自动执行，在交付说明中提供命令提示供用户按需主动触发。

## 2026-10-17 — 侧栏 footer 统一：共享 AppFooterMark + 设置页 Agent 入口

聊天侧栏与设置侧栏左下角的应用标识统一为一个共享组件 `AppFooterMark`（`src/lib/components/AppFooterMark.svelte`）：应用 logo + 叠在 logo 角上的服务状态环点 + 应用名文字，常态不再显示"已就绪/Online"之类的状态行（状态只由点的颜色承载，可访问名称保留）。聊天页 footer 结构不变（整行点击进设置 + 设置齿轮）；设置页 footer 换成同一 mark，尾部控件由独立状态点改为 Agent 图标按钮（users2-duotone，与侧栏 Agent 条目同形，"前往 Agent"），点击后关闭设置并落到默认 Agent（Momo）首页（`ChatView.openDefaultAgentPage` 以实例方法暴露给设置层，走既有 `openAgentChat(defaultAgentId)` 路径）。删除设置页 footer 旧实现（`settings-sidebar-footer-copy`、`settings-footer-avatar`、独立 `status-dot`）及无使用者的全局 `.status-dot` 规则。DESIGN.md 落相应条目。

验证：见交付说明（svelte-check、chat-ui 结构守卫、settings UI 用例）。

## 2026-10-17 — QQ 渠道接入富消息类型（语音/审批按钮/C2C 流式/输入中/唤醒消息，qqbot 2.0 → 2.1）

接入 `@tencent-connect/qqbot-nodejs` 已提供但未使用的消息能力。适配层（`package/qqbot` 2.1.0）新增 `sendTextWithKeyboard`/`sendTyping`/`openC2cStream`/`acknowledgeInteraction`/`resolveProactiveMode`（C2C 无 `replyToId` 推送自动走 `is_wakeup` 唤醒消息）、gateway `onInteraction` 转发、`sendMedia` 显式 `fileType` 覆盖。渠道层：

- **审批按钮卡**（`approvalButtons.ts`，新模块）：host-bash 审批以按钮卡下发（批准一次/本会话/持久 + 拒绝两行布局，`hta:` token ≤32 字节、`click_limit: 1`），点击经 `onInteraction` → 白名单校验（不过回执 code 4）→ token/会话匹配（失效回执 code 1 + 指引文本）→ 5 秒内 ACK code 0 → `SharedRuntimeCommandService` 审批 → 结果文本回执；token 一次性消耗。键盘发送失败降级 `buildNonInteractiveHostBashApprovalText` 纯文本。对齐 Telegram 渠道的 `hta:` 模式。
- **C2C 流式回复**（`runtime.ts` processEvent）：私聊且有可引用入站消息时，回合内容经 `StreamSession`（replace 语义、500ms 节流）打字机刷新，进度/错误缓冲语义不变；打开失败（如 5 分钟被动窗口过期）或中途出错自动降级为一次性合并发送；异常路径 `complete()` 定格已出内容。群聊维持合并发送。
- **输入中提示**：私聊处理期间 `sendTyping` 30 秒 + 25 秒周期续期，回合结束停止；失败仅告警。
- **语音双向**：出站（`voice.ts`，新模块）音频按 QQ 语音消息发送——原生 wav/mp3/silk 或 SILK 魔数直传，其余 ffmpeg→24kHz 单声道 s16le PCM→silk-wasm 编码（复用共享 `transcodeAudio` 与根依赖 `silk-wasm`），任一步失败显式走 FILE 通道；入站（`inboundText.ts`，新模块）优先用户文字，其次 QQ 平台转写 `asr_refer_text`（多段换行拼接），最后附件占位。
- **主动消息分路**：C2C 主动推送（提醒、事件任务、被动限流降级）改走唤醒消息（用户互动后 30 天窗口），群主动消息不变。

验证：`package/qqbot` `tsc` 0 错误、`outbound.test.ts` 7/7（新增主动路由决策、键盘凭证守卫）连续 5 次通过；渠道层新增 `inboundText.test.ts`(3)、`voice.test.ts`(3，含降级链路触达证明)、`approvalButtons.test.ts`(6，成功/拒绝/token 消耗/白名单拒绝/跨会话 token/群场景) 合计 12/12 连续 5 次通过；根 `pnpm check` 0 错误、`pnpm build` 通过；冷启动冒烟（隔离数据目录）`qq:active` 装配正常。`verify:feature`：type check、desktop check、desktop 单测、WebKit UI 45/45、Chromium 冒烟 6/6 通过；全量核心回归 2747 项中 1 项失败（`codemode.test.ts` stop 取消用例，与微信 SDK 同步时相同的既有并发 flaky，单跑 10/10 通过，与本次 QQ 改动无关）。未验证：真实 QQ 账号下语音下发、按钮点击、流式帧、唤醒消息额度行为——需真实凭证专项验收。

## 2026-10-17 — QQ Bot SDK 底座更换为腾讯官方 qqbot-nodejs（fork 1.7.1 → 2.0.0）

官方插件 `@tencent-connect/openclaw-qqbot` 已从 1.7.1 升级到 2.0.3：上游在 2.0 重构中删除了全部手写协议层（WS 网关、token 管理、富媒体上传），改由腾讯官方 SDK `@tencent-connect/qqbot-nodejs` 承载。本地 `package/qqbot`（fork 自 1.7.1、仅定制 gateway onEvent 模式等 3 处）的协议层已冻结无上游支持，据此把底座更换为官方 SDK，本包重建为薄适配层（34 个源文件 → 5 个）：

- **`gateway.ts` 重写**：`QQBot` 实例生命周期 + 会话持久化（`FileKVStore` → `~/.molibot/qqbot/<accountId>/session.json`），SDK 的 `InboundMessage` 逐字段映射为 1.x 同形的 `GatewayEvent`（含 `attachments.voice_wav_url`/`asr_refer_text`），READY/RESUMED 都触发 `onReady`，`abortSignal` 贯穿 `bot.start(signal)`；群非 @ 消息照旧投递（`GROUP_MESSAGE_CREATE` 与 `GROUP_AT_MESSAGE_CREATE` 均映射 `kind:"group"`），@/白名单过滤仍归 `QQManager`。
- **`outbound.ts` 重写**：`sendText`/`sendMedia`/`sendProactiveMessage` 走 `bot.send*`；保留目标地址解析（`qqbot:c2c:`/`c2c:`/`group:`/`channel:`/裸 openid）、被动回复限流（1 小时 4 次超限降级主动消息）、语音失败降级文件发送、`OutboundResult`（`error`/`errorCode`/`qqBizCode`/`refIdx`）与稳定用户文案；媒体路由 MIME 优先、扩展名回退，未知扩展名走文件通道。
- **`api.ts` 收缩**：bot 实例注册表（appId → `QQBot`，出站复用网关连接与 token；网关未启动时按需建仅发送实例，等价旧无状态 REST 发送）+ `initApiConfig`/`clearTokenCache`/`getAccessToken` 兼容入口。
- **删除**：fork 的全套协议层与 openclaw 插件代码 29 个文件（审批/斜杠指令/流式/STT/图床/群历史/引用索引等，onEvent 模式本就旁路）；依赖 `ws`/`silk-wasm`/`mpg123-decoder` → `@tencent-connect/qqbot-nodejs ^1.0.5`。
- **协议层修复随之获得**（qqbot-nodejs 1.0.1→1.0.5）：token 刷新竞态与获取超时、重连风暴/握手静默丢弃/误判永久错误、启动 fail-fast、断线原因上报、COS 分片上传走 https、每日额度结构化错误。
- **下游适配**：`channels/qq/index.ts` 精简为插件注册 + `toSDKAccount`；删除无调用方的向后兼容层 `channels/qq/api.ts`、`sdk-adapter.ts`（`runtime.ts` 改直连 `#qqbot/src/*`）；根 `tsconfig.json` 移除已删的 `openclaw-plugin-sdk.d.ts` 引用。`runtime.ts` 消费面零改动。
- **行为变化**：会话持久化位置从 `~/.openclaw/qqbot/` 迁到 `~/.molibot/qqbot/`；重连无硬编码次数上限（SDK 默认无限退避重试）；SDK 层群消息合并队列移除（molipibot `InboundTaskCoordinator` 本就按会话排队，原先双层排队）。

验证：`package/qqbot` `tsc` 0 错误、`outbound.test.ts` 5/5（目标解析全格式、媒体类型推断 MIME/扩展名/未知扩展走文件、凭证守卫、错误文案）连续 5 次通过；根 `pnpm check` 0 错误、`pnpm build` 通过且产物含新适配层；冷启动冒烟（隔离临时数据目录）`qq:active` 渠道装配正常、无凭证不报错、首页 200。`verify:feature`：type check、desktop check、desktop 单测、WebKit UI 45/45、Chromium 冒烟 6/6 通过；全量核心回归首跑 1 项失败，同命令重跑 2747 项 0 失败（既有并发 flaky 模式，与本次改动无关）。真实 QQ 连接（登录、收发、断线重连）未验证——需真实凭证专项验收。

## 2026-10-17 — vendored weixin-agent-sdk 同步上游 2.4.10 适用子集（fork 0.3.1 → 0.4.0）

基于官方 SDK 2.4.4 改造的 `package/weixin-agent-sdk` 与上游 2.4.10（本地官方仓库 HEAD=2.4.4、工作区=2.4.10，diff 即精确上游增量）逐 hunk 比对后移植适用改动：

- **uint64 消息 ID 无损解析**（上游 2.4.9-beta）：新增 `parseWeixinApiJson` 在 `JSON.parse` 前给 `message_id`/`msg_id`/`svr_id` 加引号，修复超出 `Number.MAX_SAFE_INTEGER` 的消息 ID（实测 `8421831295061105778` 会静默取整成 `8421831295061106000`）；`WeixinMessage.message_id` 与 `SendMessageResp.message_id` 类型改 `string`，`getUpdates`/`sendMessage` 走无损解析。
- **网络错误分类**（上游 2.4.6）：`classifyFetchError` 按 `dns`/`tcp`/`tls`/`timeout`/`unknown` 分类 fetch 级错误；三个 API fetch 封装、monitor getUpdates 异常、CDN 上传重试、`downloadRemoteImageToTemp` 失败日志全部带分类 + 脱敏 URL + cause。
- **`sendMessage` 返回 `SendMessageResp`**（上游 2.4.6）：可拿到服务端分配的 `message_id`；非零 ret/errcode 抛错行为不变（fork 先前已有等价校验）。
- **`SESSION_EXPIRED_ERRCODE` → `STALE_TOKEN_ERRCODE`**（上游 2.4.6）：更名以贴合 -14 的真实语义（token 失效）。
- **删除无调用方的 allowFrom 写入器**（上游 2.4.10）：`registerUserInAllowFromStore` 全仓库零调用方，与上游同步删除；读取侧行为不变。
- **协议类型对齐**：`RefMessage.svr_id`/`partial_text` + `PartialText`（为后续引用消息还原铺路的 wire 类型，无行为变化）。

明确不移植：引用消息还原全功能（quote-store/partial-quote/ReplyTo 上下文/出站缓存，依赖 `node:sqlite` + Node ≥22.13 + OpenClaw 消息模型，属新功能待决策）；OpenClaw 宿主兼容修复（2.4.7/2.4.9/2.4.10 的 plugin SDK 适配，fork 无宿主）；纯格式化 diff。详见 `package/weixin-agent-sdk/README.md` 同步记录。

下游适配：`channels/weixin/media.ts` 三个附件文件名构造函数接受 `number | string` ID（运行时去重键本就走 `String()`，自动变为无损）；`media.test.ts` 夹具改字符串 ID。

验证：SDK `tsc --noEmit` 0 错误；SDK 测试 11/11（新增 6 个回归用例：uint64 无损、字符串内容不误改写、非 ID 数字字段不动、错误分类 ×4 场景、sendMessage/getUpdates 无损端到端；已证实裸 `JSON.parse` 下用例必失败）；weixin channel 测试 11/11；根 `pnpm run check` 0 错误。`verify:feature`：type check、desktop check、desktop 单测、WebKit UI 45/45、Chromium 冒烟 6/6 全绿；全量核心 2747 项中 1 项（`codemode.test.ts` stop 取消用例）并发负载下失败，单跑通过，与本次微信链路改动无关，判定为既有并发 flaky。

## 2026-10-17 — 计划改为 Durable 执行器统一执行与跨 Session 接续（#65 A 项）

按所有者决策重写计划执行架构：计划不再作为来源 Session 的普通轮次执行，统一交给现有 Durable Execution 执行器；Session 只承接计划记录、执行反馈和后续要求。`DESIGN.md` 的执行约定段落已同步重写。

服务端（共享层，非 Channel 层）：

- **Durable 计划执行**（`durable/runtime.ts`、`store.ts`）：绑定的计划以隔离上下文逐尝试执行（`sessionMode: fresh` + 每步新 attempt），控制请求（暂停/取消）经 SQLite 控制表 + 100ms 轮询转成 AbortSignal，工具静默后安全停止；每计划独立认领（`bindPlan`，原子事务 + 版本 CAS + 原 Agent 独占），`claimAttempt` 拒绝未经当前版本批准的执行。并发上限放开为按计划并行，`ensureQueuedEvents` 入队全部就绪候选。
- **承接与投递**（`plans/sessionDelivery.ts`、`app/desktopPlans.ts`）：批准时原子绑定承接 Session（可选当前会话或新建），保留原 Agent/Project/输入/版本；输入附件复制到计划自有的 `.plans/<hash>/inputs/`（路径穿越防护），来源会话删除后仍可重放。每步结果以 `durable-plan:<executionId>:<runId>` 幂等投递到承接 Session（重启后 `reconcilePlanDeliveries` 补投）。
- **修订与审批**（`plans/revision.ts`、`store.editPlanContent`）：完整增删改排序（保任务/步骤身份，已完成只读不可删）、验收要求编辑、自然语言修订草稿（只产草稿不落盘）；编辑前快照整版本，旧版本可完整读回。审批、待验收确认、工具审批经共享 Durable 决策/审批链路。
- **查询与事件**（`store.queryPlans`、`plans/+server.ts`）：搜索/项目/状态筛选先于分页在服务端完成（覆盖全部可访问计划），SSE 变更通知 + 心跳，断线重连先订阅再取快照。
- **旧架构清理**：删除 `syncPlanProgress`/`mirrorFromConversationPlan` 镜像链路与 `start` 动作；`stream` 路由不再把绑定计划当 Session 轮次执行。
- Pi 运行时依赖 `@earendil-works/*` 1.0.0 → 1.3.0（新增 `DurableAttemptHooks.execution` 钩子面所需）。

桌面端：

- 计划工作区（`PlansWorkspace.svelte` + 新 `PlanEditor.svelte`）：SSE 实时刷新替代 5 秒轮询、服务端分页（上/下一页）、项目筛选、断线提示与最后更新；详情内完成批准（权限选择 + 承接会话选择：当前会话/新建）、编辑（草稿 localStorage 保留、版本冲突提示与以最新版本重览、差异预览、中英文案）、暂停/取消/继续/验收/返工/删除。`>30` 步计划不再截断（`exitPlan`/`updatePlan`/`PlanCard` 移除 30 步上限）。

验证（隔离实例、临时数据库、本地夹具）：plans/durable/mcp 相关 62 项五连跑全绿（含 MCP 多页工具发现新回归）；`claimAttempt` 批准守卫故障注入可复现失败；`plans/server.test.ts` 公共 API 2/2；`workspaces.spec.ts` 修订/草稿/冲突/重启用例与 `plans.spec.ts` 31 步计划忙碌 Session 接续用例通过；`verify:feature` 全绿（原生 App 测试环境缺失记「未验证」）；svelte-check 0 错误、根构建通过。全量核心回归 2745 项中 3 项并发负载下偶发失败，干净 HEAD 基线同负载同样出现随机失败（不同用例），单跑均通过，判定为既有并发 flaky，非本次引入。原生 App（Tauri 窗口）完整链路走查未做（`tests/pi/issue65-native-harness.ts` 已备好隔离夹具待用）。

## 2026-10-17 — 应用 Logo 抠图集与设置页切换器

用户放入 `apps/desktop/public/logos/` 的 16 张徽章式 logo（1254×1254、每张约 2MB）完成三步处理并接入应用：

1. **抠图去背景**：8 张奶油底 RGB 图通过边缘泛洪 + 抗锯齿羽化 + 颜色反混去底；8 张自带 alpha 的圆形徽章对半透明边缘做去奶油晕处理（深色背景下验证无晕边、浅色下无底色残留）。16 张全部经浅色/深色双背景拼贴视觉审查通过。
2. **压缩**：统一裁到内容包围盒、居中方形画布、512px WebP（q85），单张 47-70KB（合计约 950KB，原 32MB，压缩率 97%）。原图移至 `apps/desktop/logos-src/` 保留，满意后可删。
3. **切换功能**：新增 `lib/stores/appLogo.svelte.ts`（17 项清单含默认图标 + `$state` store + localStorage `molibot-desktop-app-logo` + `storage` 事件跨窗口同步），与外观/主题同机制：即时生效、无需保存、无服务端往返。设置 → 通用 → 外观的「应用 Logo」区块提供棋盘底缩略图网格（复用 theme-swatch 壳、token 化配色适配明暗主题、中英文案、窄窗自动换行）。原先硬编码 `/molibot-icon.png` 的 9 处（聊天侧栏 ×2、设置页脚、外部渠道空态、转录/流式助手头像、项目侧栏、AgentAvatar fallback ×2）全部改读 store。

验证：`appLogo.test.ts`（持久化、非法 id 回退默认、清单资产在盘校验；故障注入可复现失败）；`settings.spec.ts` 新增切换用例（即时换标、冷 reload 持久、恢复默认）连续 5 次通过；中/英 × 亮/暗 × 760px 窄宽截图走查通过；`chat-ui` + 反应式守卫 318/318；`svelte-check` 对本次改动文件 0 错误（工作区中另有一批 plans WIP 改动自带 2 个既有错误，非本次引入）。

## 2026-10-17 — 工作区页面切换消除垂直位移与抖动（纯平滑淡入）

用户反馈计划、任务、技能、小程序页面切换时存在页面抖动感。代码排查发现：
1. 切换容器挂载的 `motion-surface-in` 带有 `translate: 0 6px` 且持续 240ms，导致顶部已固定对齐的 Header、标题文字、Tab 分割线每次切换都整体下沉 6px 再弹回，产生抖动抽搐感；
2. 小程序页面带有单独的 `padding-top: 12px` 且未重置 `scrollbar-gutter`，导致切入/切出小程序时顶栏垂直下移 12px 且横向宽度突变。

修复措施（方案 1）：
1. 将 `motion-surface-in` 修改为纯透明度过渡（`opacity: 0 -> 1`），去除垂直 `translate`，动画时间优化为更干脆利落的 `--duration-fast`（160ms）；
2. 抹平小程序页面 `[data-workspace-pane="miniapps"]` 的 `padding: 0` 与 `scrollbar-gutter: auto`，使四大工作区页面的顶栏、描述和分割线像素级锚定固定。

验证：桌面结构检查 315/315 通过，`svelte-check` 0 error。

## 2026-10-17 — 技能卡片网格消除分割线下的"第二条横线"

用户在深色主题、有真实数据的应用里对比发现：技能页分割线下约 21px 处出现一条几乎横贯全宽、左右缩进的第二条横线，且第一行内容文字距分割线远高于计划/自动任务页——上一轮只对齐了描述区、tab 行与分割线本身（浅色空数据下已一致），未覆盖分割线下方。

根因：技能卡片默认带 `1px separator` 边框，网格顶距 20px，第一行卡片的上边框连成一条近全宽细线，视觉上成了一条没对齐的分割线；计划/自动任务的列表行紧贴分割线且只在列内画行分隔线，没有这条线。修复沿用页面家族已有模式（list-mode 静默无边框、小程序网格顶距 24px）：网格顶距改为 24px，静默态卡片边框透明（hover/选中态边框保留），卡片靠背景色块与圆角保持磁贴感。

验证：深色 1120×760 像素级线检测确认分割线与首行内容间的强横线消失（修复前 y=173、覆盖 1600px，修复后无）；视觉确认卡片磁贴感与间距良好。对齐回归新增断言（网格顶距 24px、静默卡片上边框 alpha 为 0）连续 5 次通过；`workspaces.spec.ts` 与 `skills-management.spec.ts` 共 6 项、结构检查 315/315 通过。原生 App 测试环境缺失未验证。

## 2026-10-16 — 技能页顶部与计划、自动任务对齐

技能页说明区、筛选栏与分隔线并入计划/自动任务的共享几何规则：移除筛选栏上方多出的 12px 间距，分隔线位置三页一致；筛选行右侧不再显示「总数 · 已启用」统计文案（各分类数量保留在分段按钮内），`skillsTotal` 文案键删除。顶部几何回归扩展为三页比对（中英、macOS 明暗、Brutalism 深色 × 1440/1120/860），恢复旧间距可复现失败，修复后连续 5 次通过；`verify:feature` 全部通过（类型、398 文件核心测试、桌面单元、WebKit 42 项、Chromium 冒烟），原生 App 测试环境缺失未验证。

## 2026-10-16 — Agent 设置保存后停留

Agent 设置保存成功后停留当前页，保留分类、文件选择及已保存内容，固定底栏显示保存成功；返回/取消负责离开。连续保存沿用已创建的 Agent 身份，已保存的机器人绑定清除待保存状态，保存失败保留草稿供重试。窄窗底栏为成功提示单独留一行。

根因是保存完成与编辑页退出共用清空草稿状态。`agent-settings.spec.ts` 覆盖保存留页、连续保存、失败重试、显式返回、服务重启回读，以及中文深色 390px 下非默认文件与成功反馈；3 项各连续 5 次通过，修复前可复现页面退出与窄窗反馈隐藏。根与桌面类型检查、桌面构建通过；完整 `pnpm verify:feature` 的核心测试为 2,870 通过、3 失败、1 跳过；失败为 `channelCommands`、`runner` 的 SQLite 锁冲突及 `codemode` 取消断言。桌面单元和结构检查通过，WebKit 为 41 通过、1 失败（聊天流空闲超时未显示 `.composer-error`）；本次 3 项 Agent 设置用例全部通过。原生 App 测试缺少带驱动的构建与隔离应用标识，未验证；尚未重新打包安装。

## 2026-10-16 — 技能详情就地展开与全宽内容区

点击技能卡片（或聚焦后 Enter/空格）不再只是高亮，而是就地展开详情：卡片网格 FLIP 成 320px 竖向列表，右侧按「列表 · 内容 · 目录」三区展示。中列给出标题、完整说明、SKILL.md 路径、YAML 元信息（嵌套项展开为 `metadata.openclaw.emoji` 这类点号行）、版本、文件修改时间、内置版本状态和所选文件内容；右列是技能目录树（相对路径、大小、目录优先、按层级缩进）。目录里的文本文件可在中列只读预览（Markdown 渲染并去掉已在元信息区展示的 frontmatter，其它文本用等宽只读框，超过 256 KB 截断，二进制文件明确说明无法预览）。关闭详情后卡片 FLIP 回原网格位置；窄窗折叠为单列并在详情内提供返回入口。原来的居中详情弹窗与卡片上的详情按钮移除。

技能页改用与自动任务、计划一致的全宽内容区，不再收窄到 1240px 内容列：说明、筛选栏分隔线与卡片网格边界一致地铺满可用宽度，左右各留统一页面内边距（上一版“技能与小程序内容列对齐”的规则相应收回，小程序继续使用 1240px 限宽容器）。

详情数据按需读取：新增 `GET /api/desktop/skills/detail`（路径、完整 frontmatter、SKILL.md 修改时间、目录清单、内置版本状态）与 `GET /api/desktop/skills/file`（单个文本文件内容）以及 `POST /api/desktop/skills/reveal`（在访达中显示技能目录）；列表接口继续保持无路径，所有路径都由服务端按不透明 id 反查，文件读取会校验解析后的真实路径仍在技能目录内。新增 `flattenSkillFrontmatter` / `listSkillDirectory` / `readSkillFileContent` 的单元用例（临时目录），并在界面结构检查中锁定“详情为页面内面板、无弹窗”。

验证：`desktopSkills.test.ts` 10/10、桌面结构检查 315/315、类型检查（根 `tsc --noEmit`、`svelte-check` 0 error）、桌面与服务构建通过；WebKit 专项 `skills-management.spec.ts` 与 `workspaces.spec.ts` 5 项通过（冷启动打开技能页、切换范围、勾选、进入/退出详情）。完整 UI 套件与原生 App 测试本次未运行（原生构建未更新）。

## 2026-10-16 — 小程序内容限宽容器

小程序说明、数量工具栏、横线、图标启动台和管理页放入同一个限宽容器，统一沿用 1240px 内容列上限；内部区域只填满该内容列，宽窗口不铺满页面。新增 2240/1600 宽窗口检查，断言内容宽度不超过 1240px，并与说明文字左右边界一致。最终小程序单页专项在 WebKit 连续 5 次、Chromium 同项通过，类型检查、结构检查与构建通过；完整检查未全通过，原生 App 未验证，见[验证记录](docs/reviews/workspace-redesign-verification.md)。

## 2026-10-16 — 技能与小程序内容列对齐

小程序工具栏跟随父内容列宽度，移除嵌套宽度计算造成的左右各 24px 内缩。技能与小程序的说明、分隔线、数量及网格左右边界保持一致，进入管理页后也沿用同一列。根因属于布局层级：页面边距应由顶层内容列计算一次。新增跨页几何回归同时核对两侧边界、网格和管理页，避免只检查无溢出而漏掉内缩。接入更新后的技能详情结构后，WebKit 专项连续 5 次、Chromium 同项、314 项结构检查、类型检查与构建通过；完整验证结果见[工作区验证记录](docs/reviews/workspace-redesign-verification.md)。

## 2026-10-16 — 计划筛选数量与主从工作区顶部对齐

计划各状态筛选直接显示数量，全部显示搜索结果总数，移除旁侧重复计划数量；搜索时各状态数量同步更新。自动任务移除重复定时任务总数，保留分类内数量和执行统计。两页说明区统一预留两行，筛选栏保持同高单行；窄窗分类横向滚动，执行统计收缩并提供完整悬浮说明，避免文本换行导致切页时分隔线跳动。新增顶部几何与数量用例连续 5 次通过，修复前能复现 860 宽度下 19px 的分隔线错位；工作区回归 4 项、类型检查与构建通过。完整验证的运行时失败、旧中文定位修正和原生未验证情况见[验证记录](docs/reviews/workspace-redesign-verification.md)。

## 2026-10-16 — 小程序管理导航与 AI 设置入口

小程序启动台和管理页共用数量工具栏，管理图标在原位置切换为返回启动台图标，返回入口不再移到窗口标题栏。管理页 AI 设置入口改为工具栏中的齿轮图标，悬浮说明显示本地化名称与模型路由提示；移除通栏入口及其独立样式，复用共享图标按钮。管理页不重复展示安装与启用数量。专项连续 5 次、314 项界面结构检查、类型检查、构建和浏览器回归通过；全仓运行时测试未全通过，原生 App 未验证，详见[验证记录](docs/reviews/workspace-redesign-verification.md)。

## 2026-10-16 — 自动任务分段筛选

自动任务分类改为与计划页一致的共享分段按钮，直接切换自动化任务、Project 自动任务、一次性任务和系统任务，保留分类数量、详情清空及统计行为。沿用主题 token 和中英标签，窄窗允许换行。专项连续 5 次、界面结构检查 314 项、类型检查、构建及浏览器回归通过；完整验证有 4 项运行时失败，原生 App 未验证，详见[验证记录](docs/reviews/workspace-redesign-verification.md)。

## 2026-10-16 — 技能管理入口统一

技能管理统一到外侧技能工作区，保留现有卡片、分段筛选和详情布局。内置技能可安装、更新或覆盖本地修改，版本与备份说明放在详情；设置中的 Skills 仅保留技能搜索配置和固定保存栏。内置技能以工作区副本的散列 ID 关联卡片，避免与同名 Agent 技能混淆。管理操作反馈与搜索设置反馈分离。侧栏技能入口移至计划下方。

自动生成的时间戳备份目录从管理与运行时技能扫描中排除；备份文件仍保留，避免旧副本变成重复卡片或参与技能目录渲染。迁移浏览器用例连续 5 次通过，覆盖真实文件与备份、设置保存及重启回读、中英、明暗与窄窗；22 项生命周期及身份检查、314 项界面结构检查各连续 5 轮通过。构建和类型检查通过；完整验证仍有运行时失败，见 [验证记录](docs/reviews/workspace-redesign-verification.md)。

## 2026-10-16 — 计划筛选与返工编辑

计划状态改为分段筛选，详情操作移至标题下方。返工编辑器在正文顶部打开，支持取消并清空草稿；存在未填写名称或有效步骤的任务时，禁止继续添加或保存，避免堆积空任务和保存时忽略半填内容。编辑期间的新增返工入口禁用，切换计划不沿用另一计划的草稿。桌面返工 API 明确以用户身份记录修订，修复缺少作者信息导致的保存失败。工作区 3 项用例各连续运行 5 次，共 15 项通过；类型检查、服务及桌面构建和本轮完整自动验证通过，原生 App 测试环境缺失、未验证。完整记录见 [工作区验证](docs/reviews/workspace-redesign-verification.md)。

## 2026-10-16 — 工作区说明与小程序工具栏

自动任务和计划在内容区顶部补齐中英页面说明，沿用共享说明样式。小程序的已安装/启用数量靠左，管理图标移至同一行右侧，标题栏保留展开式搜索，管理页返回仍在标题栏。固定列表和窄窗切换保持原有结构。工作区浏览器用例连续 5 轮共 10 项通过，界面结构检查、类型检查与桌面构建通过；完整验证和限制见 [验证记录](docs/reviews/workspace-redesign-verification.md)。

## 2026-10-15 — 刷新接续阶段 1（已交付；逐字实时回放属阶段 2）

生成中的回合不再因刷新或连接中断而被中止。`/api/stream` 不再把请求断开当作中止来源，服务端把回合跑到自然完成并把回复持久化到会话（用户已确认「运行到完成」策略）；`chatSessionStore.reconnect()` 改为把孤儿运行收编进对应会话并恢复结果：`ConversationController.recoverRunningTurn()` 显示「Resuming…」并轮询 `/api/desktop/session-runs` 直到运行结束，然后 reload transcript，期间用户仍可 Stop。恢复过程不重发消息，因此不重复执行、不丢失回复。顺带修复生成中刷新取消在途请求导致的未处理 Promise 拒绝（`refreshAgentSessions`）。浏览器用例覆盖「生成中刷新后接上回复、恰好一次」，连续多次通过；测试接缝新增按用例的页面错误白名单（`expected-page-error`）。刷新后继续接收逐字实时增量的运行事件日志与订阅接口属阶段 2，见 [规格](docs/requirements/session-run-reattach-spec.md)。

## 2026-10-15 — 桌面功能工作区重设计（已实现，工作区验证通过）

自动任务、技能、计划和小程序保留四个独立导航入口。四页统一使用标题栏搜索图标，点击展开并聚焦，关闭或 Esc 清空并收起；标题栏各操作仅显示单个图标并保留悬浮提示，刷新直接展示；分类、筛选与数量位于下方，技能范围使用分段按钮。任务和计划使用 320px 固定列表，窄窗切换列表与详情；未选中时右侧复用启动页 Agent City 插画。技能卡片整合短说明、范围信息与底部启停/详情；完整说明与内部 ID 留在详情。技能卡片使用中性边框和状态文字，去掉绿色侧线；主题沿用共享选中配色与控件 token。

设计规范见 `DESIGN.md` 的“功能工作区”。浏览器用例验证真实暂停及保存、技能启停、搜索展开/关闭与空结果、固定列宽、未选中插画、独立导航、主题、中英切换、窄窗及隔离服务重启。工作区两项用例各连续运行 5 次通过，313 项界面结构检查、桌面类型检查和构建通过；完整验证入口未全通过，原生 App 测试环境缺失。验证记录见 [工作区重设计验证](docs/reviews/workspace-redesign-verification.md)；原生安装包未更新。

## 2026-10-15 — Agent 数据强制迁移（已交付）

迁移弹窗提供“强制迁移（跳过异常项）”，统一跳过归属不明、引用歧义、元数据损坏、符号链接与文件冲突，正常数据继续复制和校验。会话正文或元数据失败时连同该会话的路由与索引一起跳过。跳过的源文件保留；无法关联的数据库记录在同一事务内备份到 `agent_storage_skipped_rows` 后移出恢复流程，无法处理的数据库连同 SQLite sidecar 保存在迁移目录的 `skipped-databases/`。完成页可查看跳过记录与备份位置，确认完成状态持久化，旧数据不会在重启后再次阻断启动。目标写入失败仍报错，不标记完成。

根因属于迁移错误处理粒度：已知历史表的逐类放行无法覆盖其他表与异常来源。临时目录回归覆盖引用歧义、孤立运行、损坏数据库、符号链接、暂存冲突、原数据与备份保留、无可迁移会话和重启；真实浏览器覆盖按钮、普通迁移阻断、强制成功、完成报告、窄窗、中英与冷启动。

验证：迁移相关 58 项通过；新增回归和强制迁移浏览器用例连续 5 次通过。类型检查、Desktop 检查、服务与 Desktop 构建、Desktop 单元测试、WebKit 29 项和 Chromium 冒烟 3 项通过。`verify:feature` 全核心 2,866 项中 2,859 项通过、6 项失败、1 项跳过；提示词、审批、子模型和会话派生的 5 项失败在改动前的迁移模块对照中同样复现，另有 MCP 超时在单独运行时通过。全量验证不计为通过；原生 App 测试环境缺失，未验证。

## 2026-10-14 — Feature 验证 P0 浏览器场景补齐（已交付；刷新接续待决策、原生未验证）

在隔离实例与 `verify:feature` 基础上补齐 P0 浏览器用例：连点发送不重复；队列入队、顺序执行、清空不执行、插话投递到运行中的回合；排队时审批与队列按顺序推进；允许/拒绝审批之外，重复点击审批恰好执行一次、待审批时切换会话不串、提交中切换会话后仍恰好一次；生成中、工具运行中、待审批时都能 Stop 并继续发送；设置页「默认执行模式」字段级保存、离开返回、重启回读且不覆盖 Agents 配置；SSE 空闲看门狗在单元层拒绝无事件的流（覆盖请求超时机制）。断言仍同时检查界面、模型请求总数与磁盘文件内容。

`reconnect()` 按设计中止孤儿运行（无法恢复已断开的 SSE），因此「生成中刷新接续回复」这一 P0 无法在不改动运行态架构的前提下作为测试实现：刷新会得到「Interrupted」并丢失进行中的回复。已在覆盖清单标注为阻塞，并经用户决定另立 spec 实现运行态重新订阅后再启用。原生 App 测试仍未建设。

验证：WebKit 全套 28 项通过，Chromium 冒烟通过，新增 11 项连续 5 次通过，类型检查与基础设施自测通过。

## 2026-10-14 — 聊天正文中的本地图片（已交付）

Desktop 聊天 Markdown 中的 scratch 图片引用，通过本轮成功工具记录对应到图片附件，再复用受控附件读取和 Blob URL。图片加载后正文自动更新，点击使用现有图片预览；加载失败或附件关联不明确时保留替代文字，不把磁盘路径作为 WebView 请求地址。远程图片地址保持原有加载行为。正文与过程说明中的图片预览最大宽度 480px、高度 360px，保持原比例且不放大小图；窄列内自适应，点击使用全屏预览。

根因属于资源地址解析和渲染层接线遗漏。回归覆盖原图路径到附件、异步加载、失败与同名歧义；真实浏览器覆盖正文图片加载和点击预览。此前 CSP、附件图库守卫未覆盖正文磁盘路径。原 session 回放、桌面测试、类型检查（0 错误、1 个既有警告）和构建通过；WebKit 图片加载、读取失败与尺寸/放大三项连续 5 轮通过。完整核心回归 2717 项通过，6 项失败、1 项超时取消、1 项跳过；其中取消与恢复两项单独运行通过，其余为既有 profile、审批、用量及 session fork 失败。全量不能算通过。`verify:feature` 的类型、基础冒烟、桌面测试和 Chromium 冒烟通过；WebKit 26 项通过，1 项因两轮验证共用输出目录而缺失轨迹文件，该审批用例在独立输出目录通过，汇总命令仍记为失败。原生 App 冷路径因缺少测试构建与驱动未验证。

## 2026-10-14 — 顶栏分隔线弱化（已交付）

侧栏与标题、标题与 Inspector 之间的顶栏竖线统一为文字字号高度（13px）、1px 宽、垂直居中，并降低至原边缘色的 65% 透明度。Inspector 正文分隔线保留，折叠侧栏时仍隐藏左侧顶栏分隔线。共用主题 token，适配中英、明暗主题与窄窗口。

验证：中英 × 明暗 × 1120/760px 实际页面检查、首次打开文件面板、侧栏折叠、页面切换与隔离服务停启恢复通过；类型检查、桌面构建与 327 项桌面测试通过。顶栏布局断言更新为文字高度的共享分隔线，连续 5 次通过。WebKit 自动选择的 5 项通过；Chromium 首轮预热等待 Momo 超时，独立输出目录重跑 3 项通过。完整核心回归仍有既有的 5 项失败（Agent profile、Desktop approval、Pi child usage、Session fork）；原生 App 冷路径因测试构建和驱动缺失未验证。

## 2026-10-14 — Feature 开发验证自动化（阶段 1 与阶段 2 基础设施，已交付；原生未验证）

把原型重做为隔离实例驱动的验证体系：`tests/ui/support/instance.ts` 用临时数据目录、临时 HOME、空闲端口和仅监听回环的预设回复模型服务启动真实服务，子进程只拿到白名单环境变量（PATH/HOME/TMPDIR 等必需项），启动前的守卫在非临时目录、非回环模型地址或存储路径逃出临时目录时拒绝启动并报错。`tests/ui/support/model-service.ts` 按用例登记回复脚本，支持分段文本、参数分段的工具调用、同一轮多个工具调用、暂停等待释放、中途报错、断开连接、HTTP 错误码（含 429）和非流式回复；每个请求完整记录模型名、系统提示词、消息与工具列表，未匹配请求被记录并让用例失败。共享数据准备显式声明标题生成这一后台请求。

Playwright 浏览器测试覆盖冷启动、消息输入（Enter/Shift+Enter/空消息/组合输入）、连发与流式更新、请求失败（429/500/断开）与重试、允许与拒绝审批（批准前无文件、批准后文件正确、工具恰好一次）、生成中 Stop、队列入队与删除、会话草稿隔离与后台回复归属、服务停启后回读。断言同时检查界面反馈、模型请求总数和磁盘文件内容。

`pnpm verify:feature` 按 git 改动确定性地选择逻辑/API 测试、基础冒烟和 UI 场景；涉及 Tauri 代码、桌面 API 传输层、Supervisor、启动/握手时要求原生测试；`--tags=` 只能追加。自动选择映射与守卫、模型服务一样有独立自测。覆盖清单落在 `tests/ui/COVERAGE.md`。

验证：WebKit 全套 17 项连续 5 次通过，Chromium 冒烟 2 项通过，基础设施自测 23 项通过，基础冒烟 161 项通过，类型检查通过。本次改动未命中自动选择规则，`verify:feature` 回退到完整核心回归；完整核心有 5 项与本次改动无关的既有失败（`builtInAgentPrompt.test.ts`、`desktopApprovals.test.ts`、`piChildUsage.test.ts`、`sessionFork.test.ts` 两个用例），本次不修改 `src`，未处理，已在交付说明中列明。原生 App 测试尚未建设（`pnpm test:app` 输出「原生：未验证」），交付说明照实列出。流式回复期间的首个文本增量不会出现在实时流中（最终正文完整，后续增量正常），已在覆盖清单记录，未在本次范围内修改运行时。参见[规格](docs/requirements/feature-verification-spec.md)与[覆盖清单](tests/ui/COVERAGE.md)。

## 2026-10-13 — 修复版本审查发现的五项问题（已交付）

扩展 `stream.result()` 等待模型终态，即使不消费事件也返回完整结果或失败。参考图下载按流累计限额，超限立即取消；内联参考图同样执行 10 MiB 校验。事件子调用身份包含扩展、handler、原生父任务及父工具，区分独立请求并保持恢复稳定。MCP 授权等待使用工具的实际期限与取消信号，超时后的授权不能重发原调用。桌面共享规则复用已授权的 Desktop profile API，全局保存只更新提交的文件。

五项故障的回归均在修复前失败，161 项相关回归连续 5 轮通过；核心 812 项通过、1 项缺少 fd 跳过，桌面 327 项及 Rust 70 项通过，类型与构建通过。共享规则 UI 在 Chromium/WebKit 各 5 次通过；原生 App 首次加载、保存、页面/Session 切换、托管服务重启和中断恢复完成。详细根因、守卫和边界见[审查修复记录](docs/work/progress/pi-capability-completion/review-fixes.md)。

## 2026-10-13 — Pi 能力补齐：恢复、授权、模型与扩展运行（本地已交付）

普通渠道任务在恢复核对后继续原执行，批准/拒绝通过真实启动和审批路径验证，Web 明确显示核对原因。MCP OAuth 支持部署回调、共享刷新和追加 scopes；交互式调用等待授权，安全读继续，未知外部操作不自动重放。桌面授权消息随语言即时切换，切换页面和服务重启后按实际授权状态刷新。

Codemode 与扩展的分类、图片及 chat 请求由原生子任务拥有，使用共享权限、审批、预算和稳定用量收据；图片进入共享媒体任务，保存失败仍保留已发生的费用。恢复复用已提交响应，未知收费请求不能换 call ID 重试。扩展支持原执行 signal、命令、嵌套工具的进度/取消和显式原生压缩；迟到结果不能跨运行使用。

接口范围见[扩展运行说明](docs/guides/pi-extension-runtime.md)，实际验证与限制见[验收记录](docs/work/progress/pi-capability-completion/validation.md)。真实第三方 OAuth 和付费模型验收按用户决定跳过。

## 2026-10-12 — 协作规则：测试用例的添加、更新与执行时机（规则调整）

AGENTS.md 新增「测试用例维护与执行」：新增用户可见行为、修 Bug（先写复现用例）、改持久化或运行时、改原生链路时必须添加用例；产品行为有意变化、定位失效、功能删除、出现不稳定用例时按规则更新，禁止靠放宽断言、加等待或重试让测试通过；实现单元完成后跑相关测试，交付前使用仓库已有验证入口（没有 `verify:feature` 时按 AGENTS.md 中的验证范围手动运行并列出），运行时与原生改动分别扩大到核心回归和原生测试，环境缺失标为“未验证”。规则直接写在 AGENTS.md 中，不依赖需求规格文档。

## 2026-10-12 — Codemode 大图精确制品引用 + 大结果 IPC 丢失修复（已交付）

Codemode 脚本用 `image()` 展示的超大生成图片，文本引用现在带**精确的工作区相对路径**，不再是「已保存到本运行制品」的模糊说明。修了两个根因：① 沙箱 `image()` 只保留 `data`/`mimeType`、丢弃 ModelOperations 给的 `ref`，主机侧改为按图片字节记录 `models.generateImages` 的制品路径并在结果装配时回填；② `modelOperations.generateImages` 的 `ref` 原用 `workspaceDir/name` 拼接，而文件实际写在 `artifactDir` 下，路径指向不存在的文件——改为按实际落盘位置计算，并在其中位于工作区时给出工作区相对路径（在工作区外退回绝对路径）。顺带修一个真实数据丢失：大结果经 IPC 回传时，worker 紧随其后的 `process.disconnect()` 会丢掉尚未冲刷的消息，导致整个脚本结果丢失（宿主报 “exited without a result”）；现在 `send` 在 `process.send` 回调后才 resolve，结果发送改为 await，宿主 fallback 从 `exit` 改到 `close`。

验证：`modelOperations.test.ts` 新增「工作区内→相对 ref / 工作区外→绝对 ref」；`codemode.integration.test.ts` 增至 14 项，新增「超大展示图带精确制品引用」（修复前失败：文本无路径；IPC 修复前宿主报 exited without a result），连跑 5 次全绿；`codemode.test.ts`、`piExtensions/modelRegistry.test.ts` 回归通过；根 `check` 未引入新错误、`build` 通过。

未验收：真实 Runner 中的多图/参考图/伴随文本与费用归属（需真实或更完整的模拟 classify/image Provider）。

## 2026-10-12 — Room 恢复核对运行时装线端到端 + 续跑幂等根修（已交付）

补上 A 单元最后一块运行时装线验收：新增 `piRecovery.roomReview.test.ts` 与 fixture `evals/fixtures/pi-room-review-worker.ts`。首启让真实 Room 执行打到进程内 provider 后被杀，制造 Pi `request` 阶段的活请求；重启经真实启动协调器分类为 `review`，`failPiRecoveryReview` 把 Room 执行停在 `waiting_approval` 并挂共享 Decision Request（`recovery-review:<runId>`，capability `recovery_review`），且**在人工决定前不再重发**；再经真实 Desktop 审批入口批准 → `onApprovalResolved` → `resumePiRecoveryOwner` → `resumeNativeExecution` 续跑并完成（恰好一次重发），拒绝 → run `aborted`、执行 `failed`、恢复记录清除。

过程中拦下一个真实根因：`RoomStore.recordContextRun` 用普通 `INSERT`，恢复执行以同一 execution id 重新进入 runner 时会撞 `UNIQUE constraint failed: room_context_runs.execution_id`，导致批准后续跑直接失败。改为 `INSERT OR IGNORE`（该映射幂等），在共享 store 层根修。

验证：`piRecovery.roomReview.test.ts` 2 项（approve/reject 全链路）；`rooms/service.test.ts` 31 项、`rooms/runtime.integration.test.ts`、`piRecovery.ordinary.test.ts`、`piRecovery.windows.test.ts`、`piRecovery.classification.test.ts`、`recoveryReview.test.ts`、`replaySafety.test.ts`、`piRecovery.continuity.test.ts`、`backgroundConversation.test.ts` 回归全通过；`test:service-bootstrap` 21、`test:desktop-chat` 305、`test:projects` 86、`test:decision` 50；根 `check` 未引入新错误（仅剩既有错误）、`build` 通过。

未验收：非 Room（渠道投递）的 `resumePiOwner`/`runBackgroundConversation` 续跑路径仍无运行时装线端到端（`piRecovery.ordinary.test.ts` 只覆盖分类，不覆盖续跑）。

## 2026-10-11 — 内置头像选择器改为目录派生，scifi 头像集入库（已交付）

Agent 设置页"内置头像"网格原来写死 12 个 `pattern-*.svg`，导致后来放入 `static/agent-avatars/` 的 12 个 `scifi-*.svg` 永远不出现在选择器里（且 `static/` 根目录这份拷贝在代码中零引用，真正被服务的是 `apps/desktop/public/agent-avatars/`）。根修：资产收敛到 `apps/desktop/public/agent-avatars/` 单一目录（删除根目录 `static/`），新增 `agentAvatarPresets.ts` 在构建时用 `readdirSync` 派生列表（扩展名过滤 + 自然排序 + 中英标签），经 Vite 虚拟模块 `virtual:agent-avatars` 注入 `AgentSettingsPage.svelte`——以后往目录里加图片文件即自动出现在选择器，列表不再可能与目录脱节。头像 URL 格式不变（`/agent-avatars/<文件名>`），已保存的 Agent 头像继续有效。

验证：`agentAvatarPresets.test.ts` 2 项（临时目录派生、自然排序、双语标签）、settings 组 13 项、reactive/runes 守卫通过；`desktop:check` 0 错误（仅剩 AgentCityInspector 既有警告）；`vite build` 产物含全部 24 个头像 URL 与标签；隔离 dev 实例（端口 1427）冒烟：scifi svg 200、虚拟模块导出 24 项、设置页编译 200。未执行 Tauri 原生壳冷启动走查；24 个 svg 与新代码尚未提交 git。

## 2026-10-12 — Room 恢复核对接入 Decision Request（部分交付）

Room 执行遇到「重启前结果未知需核对」时不再直接终态失败：`RoomService.parkNativeRecovery` 把执行停在 `waiting_approval` 并挂上共享 Decision Request（`recovery-review:<runId>`），Room 现有审批卡即可展示；批准经 `onApprovalResolved` → `resumeNativeExecution` 续跑（守卫已接受 `waiting_approval` 并清审批），拒绝/过期则结束执行。Room 审批请求用 agent 身份以通过身份校验；`rooms/runtime.ts` 把 `approvedRecoveryCallIds` 从恢复记录透传给 Run，保证确认过的未知调用按中断结算、不重放。

验证：`rooms/service.test.ts` 新增「park + resume once approved」；rooms 与 piRecovery 回归 51 项、根 `check`（仅剩既有会话列表错误）与 build 通过。

未验收：Room review 的真实运行时装线端到端（真实 Room + durable + 重启 + 审批续跑/拒绝/不重放）。

## 2026-10-12 — Codemode 大图不内联（部分交付）

Codemode 脚本经 `image()` 展示的生成图片，base64 超过 700k 字符时不再内联进工具结果，改为文本制品引用，避免单图灌爆模型上下文与记录；小图仍内联供视觉。逻辑抽为 `inlineOrReferenceImages` 纯函数。

验证：`codemode.integration.test.ts` 13 项（新增小图内联 / 大图转引用）；根 `check` 仅剩既有会话列表错误、build 通过。未验收：沙箱 `image()` 丢弃 `ref` 导致精确制品引用缺失，及图片经媒体任务服务的来源归属。

## 2026-10-12 — 等待核对专用审批文案（部分交付）

桌面聊天里的「等待核对」审批不再复用通用主机命令文案：`ChatView.svelte` 按 `command === "recovery_review"` 切换到专用标题与说明（说明这是服务重启前结果未知的外部操作；批准=按已中断处理并继续，不重放），中英各加 `approvalRecoveryReviewTitle` / `approvalRecoveryReviewSubtitle`。

验证：Desktop `svelte-check` 0 错误 1 既有警告；根 `check` 仅剩既有会话列表错误、build 通过。Web 端审批卡（若有）仍为通用呈现，Room review 仍为终态失败，均留待后续。

## 2026-10-12 — Pi 扩展 compact 与事件路径（部分交付）

`ctx.compact()` 现在真实触发原生压缩（经运行预算），Plan/只读下不可用。新增按 run 的扩展宿主注册表（`plugins/piExtensions/runHost.ts`，`createMomTools` 每次运行时注册）：事件处理器拿到与工具相同的真实快照、`ctx.tools` 与 host session，因此在事件里也能 `executeTool` / `stream` / 分类图片；无运行时退化为 cwd + 系统提示。

验证：`executeTool.test.ts` 9 项（含 compact 通知、事件处理器嵌套调用）、`eventBridge.test.ts` 9 项；piExtensions 与工具组 90 项、根 `check`（仅剩既有会话列表错误）与 build 通过。

未验收：`ctx.signal`、命令（slash command）路径、跨作用域（当前由快照天然限定）、真实扩展宿主端到端。

## 2026-10-12 — Pi 扩展工具目录与 abort（部分交付）

`ctx.tools` 现在给出与模型相同的**可调用工具目录**（名称/标签/描述/参数 schema，`createMomTools.toolCatalog` → worker），扩展据此知道 `executeTool` 能调什么。`ctx.abort()` 经双向 IPC 通知主机（`extensionAbort` → `PiRunSession.abort`，任何模式可用）；扩展忽略取消时 worker 被终止、fault 上报，服务其他部分不受影响。

验证：`executeTool.test.ts` 增至 7 项（新增工具目录、abort 通知、忽略取消不拖垮服务）；piExtensions 与工具组 88 项、根 `check`（仅剩既有会话列表错误）与 build 通过。

未验收：真实 `compact`/`signal`、事件/命令路径快照与嵌套调用、跨作用域（当前由快照天然限定）、真实扩展宿主端到端。

## 2026-10-12 — Pi 扩展只读 sessionManager（部分交付）

扩展现在可通过 `ctx.sessionManager` 只读地查看当前执行的原生会话：`getSessionId`/`getCwd`/`getSessionFile`/`getSessionDir`/`getSessionName`/`getHeader`/`getLeafId`/`getLeafEntry`/`getEntry`/`getEntries`/`getBranch`/`getTree`/`buildContextEntries`/`buildSessionProjection`；无标签时 `getLabel` 返回 `undefined`，线性日志的 `getTree` 为扁平。条目来自原生 durable 活跃上下文（存储已解析分支），每条携带其贡献的模型消息（同时以 pi 风格 `message` 暴露、并保留完整 `messages`），每次调用刷新（`PiRunSession.extensionSessionSource` → `PiConversationRuntime.context()`），同步返回、不伪装 Promise；快照不含凭据。注意 durable 记录与 pi SessionManager 的字段差异（无 `parentId`/`timestamp`）。

验证：`sessionSnapshot.test.ts` 1 项（身份/记录/分支/叶/树/投影/无标签）与 `runtimeSnapshot.test.ts` 增 session 断言；piExtensions 与工具组 84 项、根 `check`（仅剩既有会话列表错误）与 build 通过。

未验收：真实 `abort`/`compact`、`ctx.tools` 工具目录、事件/命令路径快照、跨作用域拒绝、扩展崩溃/忽略取消端到端、真实扩展宿主端到端。

## 2026-10-11 — Pi 扩展流式 chat（部分交付）

`ctx.modelRegistry.stream`/`streamSimple`/`complete` 现在可用：主进程用共享 `Models` 适配器（`getPiModels()`）运行 provider 流，并经新增的双向 IPC 推送通道（`hostEvent`）把有界序列化事件回传给扩展；authority、预算与用量与 Codemode 同一条路径。单个事件超过 256KB 会使流失败而不是越界；扩展侧传 `AbortSignal` 取消会通知主机（`modelRegistry.streamAbort`）并终止流。

验证：`modelStream.test.ts` 5 项（事件顺序 + 最终结果、`streamSimple` 标记、超界失败、主机失败→错误、取消通知）通过；piExtensions 与工具组 83 项、根 `check`（仅剩既有会话列表错误）与 build 通过。

未验收：只读 session 快照、真实 abort/compact、`ctx.tools` 目录、事件/命令路径快照、跨作用域拒绝、扩展崩溃/忽略取消端到端、真实 Provider/扩展宿主端到端。

## 2026-10-11 — Pi 扩展 modelRegistry：发现与分类/图片（部分交付）

扩展可通过 `ctx.modelRegistry` 做同步模型发现（`getAll`/`getAvailable`/`find`/`findOfType`/`getModelsOfType`/`getModelOfType`/`hasConfiguredAuth`），并用 `classify`/`generateImages` 调用模型；后两者经双向 IPC 走共享 `ModelOperations`，权限、预算与用量与 Codemode 同一条路径。凭据、Provider 对象、Provider/模型注册、`stream`/`streamSimple`/`complete` 明确拒绝（不再静默成功）。新增 `plugins/piExtensions/modelCatalog.ts`，仅暴露 provider/id/name/api 与「是否有凭据」，每次调用重新解析可用性、快照不含凭据；`toolBridge` 的 host session 增加 `modelRegistry.classify`/`generateImages` 分发，Plan/只读下不可用并返回错误结果。

验证：`modelRegistry.test.ts` 3 项、`modelCatalog.test.ts` 2 项，`runtimeContext.test.ts` 增发现断言；piExtensions 与工具组 78 项、根 `check`（仅剩既有会话列表错误）与 build 通过。

未验收：流式 chat 调用、只读 session 快照、真实 abort/compact、`ctx.tools` 目录、事件/命令路径快照、跨作用域拒绝、扩展崩溃/忽略取消端到端。

## 2026-10-11 — Pi 扩展 executeTool 走共享 ToolRuntime（部分交付）

扩展子进程现在能通过 `ctx.executeTool(name, args)` 嵌套调用工具，且经**共享 ToolRuntime** 运行：`createMomTools` 用与模型相同的可调用工具集解析目标，未知工具和主机端失败都返回 `isError` 结果而不是抛出。为此新增 worker→主机请求通道：`processClient.ts` 的 `registerHostSession`/`releaseHostSession` 按 token 把请求路由回发起它的那次调用，`toolBridge.ts` 每次调用注册/释放 host session 并透传 `hostToken`，从而按调用身份隔离并拒绝迟到回复；`ctx.tools` 暂为空。

验证：`executeTool.test.ts` 4 项（成功路由、无 host session 报错、主机失败→isError、已释放 session 拒绝迟到请求）通过；piExtensions 与工具组 93 项、根 `check`（仅剩既有会话列表错误）与 build 通过。

未验收：只读 `sessionManager` 快照、`modelRegistry`（发现/分类/图片/流式）、真实 `signal`/`abort`/`compact`、`ctx.tools` 工具目录、事件/命令路径的完整快照与 `executeTool`、跨作用域拒绝、扩展崩溃/忽略取消端到端、真实扩展宿主端到端验收。

## 2026-10-11 — Pi 扩展运行接口首片：真实运行状态（部分交付）

真正运行扩展的子进程（`scripts/runtime/untrusted-pi-extension-worker.mjs`）不再是占位上下文：`ExtensionContext` 的 `cwd` / `systemPrompt` / `model` / `thinkingLevel` / `scopedModels` / `isIdle()` / `hasPendingMessages()` / `getContextUsage()` / `getSystemPrompt()` 现在来自调用方传入的真实运行快照。新增 `plugins/piExtensions/runtimeSnapshot.ts`（`buildPiExtensionRuntimeSnapshot`，序列化 pi-ai `Model` 时剥离 headers，快照不含凭据）与 `types.ts` 的 `PiExtensionRuntimeSnapshot`。未接线的 `sessionManager` / `modelRegistry` 改为命名抛错代理，`abort()` / `compact()` / `shutdown()` 明确抛错——不再静默 no-op 或返回伪造成功。工具路径经 `createMomTools.piExtensionRuntime` → `createPiExtensionTools.runtime` → worker 透传；`runner.ts` 用 `PiRunSession.state` + 渲染后的系统提示 + 待处理消息数组装快照。

验证：`runtimeSnapshot.test.ts` 3 项与 `runtimeContext.test.ts`（真实子进程加载 fixture 扩展）通过；piExtensions 组 38 项、根 `check`（仅剩既有会话列表错误）与 build 通过。

未验收：只读 `sessionManager` 快照、`modelRegistry`（发现/分类/图片/流式）、`executeTool()` 走共享 ToolRuntime、真实 `signal`/`abort`/`compact`、事件/命令路径的完整快照、身份绑定与迟到回复隔离、跨作用域拒绝、扩展崩溃/忽略取消的端到端、真实扩展宿主端到端验收。

## 2026-10-11 — MCP OAuth 回调与追加授权的单元验证（部分交付）

为回调和追加授权补单元/集成验证，并明确标注不能单测的部分：
- **回调 host 契约**：`oauth.e2e.test.ts` 注入 `listenCallback`（`OAuthCallbackServer.listen({ redirectHost })`），断言授权请求的 `redirect_uri` 取自监听器上报的地址、不硬编码 loopback。**远端公网回调本身仍需「回调基址」配置与部署，尚未实现**，因此只验证了接缝，未验证公网可达。
- **追加授权（step-up）**：断言传输遇 403 `insufficient_scope` 时给出可操作的 `McpOAuthAuthorizationRequiredError`；并断言 Molibot 安装的 `adaptOAuthProvider` 在 step-up 时请求「已授予 ∪ 被要求」的并集 scope。**传输触发的自动打开浏览器/自动续跑尚未实现**，只验证了「安全暂停 + 并集 scope」这一已实现契约。
- **真实第三方账号**与**原生桌面冷启动**无法用单元测试替代：前者需要真实 OAuth MCP 服务与账号（隔离实例手工走查），后者需要运行 Tauri（手工走查）。本地 fixture 已覆盖真实账号会走的同一批代码路径（discovery / 注册 / PKCE / state / issuer / 刷新 / step-up / 退出 / 重启），但不证明外部服务本身可用。

证据：`oauth.e2e.test.ts` 13 项通过；服务端 B 组与 MCP UI 守卫通过；类型检查仅剩既有错误。

## 2026-10-11 — MCP 重新授权保留额外 scopes（已交付）

重新授权（含 step-up 后再次登录）改为请求「已授予 scope ∪ 授权服务器声明的默认 scopes」，不再用默认 scope 覆盖并丢掉此前追加授予的权限。根因：`McpOAuthManager.beginLogin` 未向 Pi 的 OAuth 流程传 scope，`runFlow` 回退到 protected-resource metadata 的 `scopes_supported`，额外 scope 被静默丢弃。授权请求与授权码交换现在都带上并集 scope。

验证：`oauth.e2e.test.ts` 新增用例先完成一次登录缓存 discovery 与客户端注册，再把已授予 scope 改为仅 `mcp.admin`，重新授权时断言授权 URL 的 scope 同时包含 `mcp.read`（声明的默认）与 `mcp.admin`（已授予）；人为移除修复后该断言失败，修复后 11 项全通过。

## 2026-10-11 — Desktop MCP OAuth 控件（已交付）

Desktop 原生 MCP 设置补齐 OAuth，与 Web 一致：编辑器可选择「请求头 / OAuth」，OAuth 下填写授权服务器元数据地址（留空自动发现）与客户端名称；列表行显示授权状态（已授权 / 未授权 / 已过期 / 等待浏览器 / 授权失败）与失败原因，并提供登录 / 重新授权 / 退出授权。登录在系统浏览器打开授权链接（Tauri `open_external_url`，非 Tauri 回退 `window.open`），随后每 3 秒轮询状态直到结算，授权成功后经共享重连发现工具。

根因是后端早已具备该能力、前端从未接线：`/api/desktop/mcp` 支持 `oauth_login` / `oauth_reauthorize` / `oauth_logout`，摘要已带 `authMode` / `authState` / `authError`，保存请求已带 `authMode` / `authServerMetadataUrl` / `clientName`，但 `McpSection.svelte`、`stores/mcp.svelte.ts`、`api.ts` 没有对应控件与调用。空白元数据/客户端名表示保留已保存值，切换为 OAuth 时后端会自动丢弃手工 `Authorization` 头。顺带修正 MCP UI 守卫里过期的 `removeMcpServer` 断言。

证据：MCP UI 守卫 4 项（含新增 Desktop OAuth 守卫）、Desktop UI 守卫 313 项、Desktop API 112 项、reactive/runes 守卫通过；`desktop:check` 0 错误、1 条既有警告。未执行原生桌面冷启动走查（需构建 Tauri 或中断服务），保留为待验证。

## 2026-10-11 — MCP OAuth 端到端（已交付验证）

使用本地 HTTP MCP 资源与本地 OAuth 授权服务器跑通真实协议链路，不再只做适配器单测：discovery、动态客户端注册、PKCE S256、`state` 校验、RFC 9207 `iss` 校验、刷新、追加授权（step-up）提示、同 URL 双账号隔离、退出/删除只清理自身、重启后凭据可用，以及登录完成后既有连接注册表重连并重新发现工具。

修复两处根因。①授权码交换没有复用配置的 `authServerMetadataUrl`，会在交换阶段重新 discovery，隐藏 discovery 或端点非默认时会指向错误授权服务器甚至失败；现在配置的元数据地址贯穿整个流程。②已结算或取消的登录尝试会滞留在内存 pending 表，导致退出或删除服务后状态回显为过期 `error` 而不是未授权；现在登录成功即移除尝试，退出/删除会丢弃尝试，迟到的尝试无法复活授权。

新增 `oauth.e2e.test.ts` 10 项覆盖上述链路；既有 oauth/oauthStore/mcpAuth/设置 round-trip 29 项、desktopMcp/openConnector 11 项、mcp 注册表 20 项、工具相关 31 项通过。类型检查仅剩既有的会话列表 API `unknown` 错误。未验收：Desktop 原生 MCP 设置页的 OAuth 控件、远端 Web 公网回调（当前 loopback）、传输触发 step-up 的自动续授权（当前安全暂停并给出可操作提示）、重新授权保留已授予的额外 scopes。

## 2026-10-11 — Agent 运行归属与侧栏图标（已交付）

运行事实保留执行上下文的 Agent 身份，状态投影使用该身份；桌面选择其他 Agent 后不再将运行状态归到 Momo，后续 Bot 改绑不改变已有运行的身份。侧栏仅显示状态图标，执行中使用 1.4 秒呼吸动画，空闲与未就绪不显示；中英说明保留在悬浮提示和无障碍名称中。减少动态效果或低性能模式下图标静态。

根因为运行身份在 trace 持久化与投影之间丢失。临时数据库回归覆盖真实 Hook → SQLite → 状态投影的开始、完成和改绑；轮询回归覆盖断连、失败与恢复。原有测试仅覆盖 Bot 配置绑定。27 项运行状态/Hook/轮询测试、313 项 Desktop UI 守卫、Desktop svelte-check（0 错误，保留既有 1 条警告）与 build 通过。组件浏览器检查覆盖首次加载、切换 Agent、中英、图标无可见文字、动画及断连状态模拟。完整服务冷启动、Session 切换与服务重连尚未执行，未重启当前执行中的用户服务。全项目类型检查仍被会话列表接口的既有 unknown 类型错误阻塞。

## 2026-10-11 — MCP 分发死锁与可配置超时（已交付）

`mcpInvoke` 将执行锁和副作用记录交给内部 MCP 工具，避免父调用持锁等待子调用的死锁；内部工具保留权限检查和串行保护，分发调用不会自动重放。每个 MCP 服务支持 `timeoutMs`（1000–3600000 毫秒，默认 120000），Desktop 编辑表单使用秒，Web JSON 配置使用毫秒。进度通知不延长绝对截止时间；超时传递取消信号并结束本地等待，远端写操作结果仍须核实后再重试。修改设置影响后续调用，不改变已在等待中的调用。

设置保存和启动读取共用 MCP 清洗逻辑，临时数据库 round-trip 覆盖完整服务配置。回归覆盖真实分发路径的父子锁、非自动重放、配置超时、取消和超时后的后续调用。

验证：117 项 MCP/运行时/设置相关测试、314 项 Desktop UI 与响应式检查、Desktop svelte-check、两端 build 通过。隔离实例验证保存、重启回读、页面切换、服务中断恢复、中英/明暗和 390px。全项目类型检查仍有既有会话列表 API 类型错误，旧 MCP 删除动作源码匹配测试与当前确认弹窗不符；真实服务已获授权重启，健康检查正常；tdx 已连接并返回 120000 毫秒超时，原 session 无活动运行记录。

## 2026-10-11 — 共享 Agent 规则真正生效（已交付）

设置导航分组使用“助手”。Agent 管理上方提供“共享配置 / 共享规则”编辑，读写真实全局 AGENTS.md，并且只保存该文件。所有 Agent 的提示词按共享协作规则、Agent 协作规则、Bot 补充规则叠加；明确的模型和身份等配置仍优先于共享默认。Momo 与全局规则共用同一文件且只注入一次。没有把 Agent 编辑变成全局编辑。

根因是同名 profile 文件的覆盖策略也用于协作规则，导致有专属 AGENTS.md 的 Agent 丢失共享规则；既有测试仅覆盖 Agent → Bot 叠加。增加真实提示词回归覆盖多个 Agent 与 Momo，验证共享只出现一次、专属仍保留及顺序；API 回归验证 scope=global 与仅写 AGENTS.md。30 项真实提示词、112 项 API、315 项 UI/响应式回归通过，Desktop check/build 与服务 build 通过。隔离实例检查保存回读、重启、服务恢复、中英明暗和 390px；没有新增 settings 字段，原生安装包未更新。

## 2026-10-11 — 设置页视觉整理（已交付）

设置导航使用清楚的选中态；标题与表单共享阅读列，分组标题、说明、行间距和分隔线统一。Agent 列表带身份头像；二级编辑保留全局导航，内部分类横向排列，身份标题与表单限定阅读宽度，头像预设按需展开。固定保存栏注明保存生效，正文留出底栏空间；分类切换返回正文顶部，草稿保留。窄窗口下拉单独一行，开关不挤压说明。沿用主题 token 和共享控件，无新依赖或持久化字段。

验证：315 项桌面 UI/响应式守卫、Desktop svelte-check 和 build 通过；隔离实例走查通用、模型、技能、记忆、渠道与两个 Agent 编辑入口，覆盖头像展开、分类草稿、保存返回、服务中断恢复、中英、明暗和 390px 无横向溢出及底栏可达。保留既有 1 条可访问性和构建体积警告，原生安装包未更新。

## 2026-10-11 — Agent 设置入口整理（已交付）

全局设置的 Agent 页面把默认 Agent 放在上方“全局设置”组，说明仅影响全局新对话。列表使用“编辑”入口，已有 Agent 位于安装模板前。Agent 编辑是右侧内容区的二级页面，最左侧始终保留设置搜索与导航；内部分类和固定保存栏限定在编辑区域，返回 Agent 列表。Agent 首页进入编辑继续保留应用导航。专属记忆与共享记忆分开，机器人默认仅显示当前绑定。

验证：315 项桌面 UI/响应式守卫、Desktop svelte-check 与 build 通过。隔离实例检查冷启动、两个编辑入口、设置导航切换保留草稿、保存/返回、服务中断恢复、中英明暗及 390px 无横向溢出和固定底栏。保留既有 1 条可访问性及构建体积警告，未更新原生安装包。导航守卫明确检查全局设置导航不因 Agent 编辑而隐藏，编辑区域保留窗口拖动栏占位。无持久化字段变化。

## 2026-10-11 — Agent 机器人绑定交互（已交付）

Agent 设置的“消息渠道”改为“绑定的机器人”。默认只列出当前 Agent 的绑定；“绑定其他机器人”显示渠道、原负责人及改绑说明。“移交给 Momo”代替解绑开关，Momo 的机器人通过目标 Agent 的绑定入口转交。所有操作先进入草稿，待保存区列出变更与撤销；固定底栏保存后生效，历史会话归属、机器人启用状态及凭证不变。

验证：6 项绑定投影/共享保存回归、315 项桌面 UI/响应式守卫通过；Desktop svelte-check 与 build 通过，保留既有 1 条可访问性及构建体积警告。隔离实例完成首次打开、分类切换、绑定/移交/撤销、保存回读、服务中断后保留草稿与恢复重试、中英明暗/390px 固定底栏走查。未更新原生安装包。

根因是作用域和操作含义混淆：把全局机器人列表与当前 Agent 绑定用启停样式开关呈现。既有守卫验证保存时不覆盖渠道配置，没有验证视图归属及草稿动作；新增投影回归覆盖仅显示当前绑定、跨渠道同 ID、移交、撤销和 Momo 非空身份。不需要新增持久化字段或长期 pitfalls。

## 2026-10-11 — 迁移完成状态在新建会话与重启后保持（已交付）

已完成迁移且源文件未新增或变化时，启动检测跳过旧会话映射的数据库校验；保留或删除旧目录都不会因新运行记录重新要求迁移。搜索历史缺少归属时保留原 ID，明确归属的记录正常转换，首次迁移仍阻止有歧义的待恢复任务。56 项迁移/运行时回归、独立进程中新建会话后再次启动及生产构建通过；全项目类型检查被会话列表接口的 `latestConversationAtByAgent: unknown` 错误阻塞。

## 2026-10-11 — Agent 首页去掉输入框 Agent 选择器并补齐会话右键菜单（已交付）

Agent 首页输入框左下角的 Agent 选择器移除：首页本来就挂在侧栏选中的 Agent 下，头像与标题也已标明身份，composer 里再放一个可点选 Agent 的下拉属于重复入口（群聊 Room 内选择发言对象的选择器不受影响，仍有真实作用）。会话内的 composer 保留只读 Bot 徽标（locked 模式），仅移除 draft 模式的 select 下拉。

Agent 首页「最近对话」、全部对话历史页与搜索浏览弹层的会话行右键菜单补齐为 3 项：复制 session 路径、从 Finder 打开、删除对话（复用侧栏同款 RowContextMenu 与既有 `copySessionPath` / `revealSessionInFinder` handler，复制与 Finder 对只读会话同样可用；项目来源会话按 `projectId` 解析路径）。新增 chat-ui 守卫：首页 composer 不再出现 select/locked 双模式，三种会话列表均接线复制/Finder/删除。

验证：313 项 chat-ui 回归、相关单测与守卫、桌面生产构建通过；svelte-check 仅剩未跟踪新文件 AgentSettingsPage.svelte 的 1 条既有错误与 AgentCityInspector 的 1 条既有 a11y 警告，均非本次改动文件。真实桌面冷启动走查未执行（需启动桌面实例，避免打断正在使用的会话），建议重启桌面应用后确认首页输入框左下角已无 Agent 头像按钮、右键行出现 3 项菜单。

## 2026-10-11 — Agent 配置范围与文件卡片（已交付）

通用设置增加“全局 Agent 的设置”目录。单 Agent 编辑标题显示身份，技能按专属和继承范围显示数量，共享技能默认收起；记忆分别显示当前 Agent 和已授权共享记录数量。Momo 角色文件作为全局默认规则的影响在角色页明确说明。

文件页按生成内容、上传附件及来源待确认分区，再按文件类型分组，组内时间倒序。卡片显示图片缩略图、渠道、完整时间和来源对话；预览保留项目及对话身份。来源从共享文件接口的消息角色、入站附件及成功工具记录判定，历史证据不足时保留待确认状态；普通文本扩展名识别在共享文件预览层修正。图片使用既有文件传输，进入可视区域后加载并释放 Blob URL。

验证：15 项文件来源/类型/分组/分页回归、315 项桌面 UI/响应式守卫通过；Desktop svelte-check 无错误（1 条既有可访问性警告），服务和桌面 build 通过。隔离实例验证首次打开、分类切换、图片预览、来源对话切换、服务停止后错误及重启重试、中英即时切换、明暗与 390px 无横向溢出。根项目 check 被未改动的 piRecovery.ordinary.test.ts 和 conversations API 类型错误阻塞；未替换原生安装包。

根因：配置作用域未在界面区分，文件接口缺少来源字段。旧文件守卫验证可见性、身份和迁移映射读取次数，没有验证来源。新增回归覆盖消息角色及同目录内的生成/上传/未知文件；既有长期规则足够，无需重复加入 pitfalls。

## 2026-10-11 — 普通任务恢复收尾：三窗口强杀矩阵 + 核对后继续原执行

- **三窗口强杀矩阵**：新增 `src/lib/server/app/piRecovery.windows.test.ts` 与 `evals/fixtures/pi-tool-window-worker.ts`，用受控 barrier 触发真实 SIGKILL，覆盖规格要求的三个窗口——intent 前（tool `call` 阶段）、外部成功未提交（tool `execute` 阶段，不可重放→核对不重跑、可安全重放→重跑一次）、结果提交未投影（第一个工具已提交、第二个未开始）。独立 ledger 统计真实执行次数，验证已提交操作不重复、未开始操作只执行一次。
- **核对后继续原执行**：未知外部操作的 `review` 现在会经共享 Decision Request（`ApprovalBroker`，capability `recovery_review`）park 原执行；批准后把 run 置回 running 并原样续跑（人工确认过的未知工具按中断结算、绝不重跑），拒绝或过期则中止并清理记录。`recovery_review` 记录在启动扫描中保留，`inspectPiRecovery` 返回 `uncertainCallIds`，`approvedRecoveryCallIds` 经记录 context → `MomContext` → 原生 binding → Pi `assertRecovery` 透传。第三窗口与新增的“核对确认后继续”场景共同证明：确认只作用于原执行，且不重放未知操作。

验证：`piRecovery.windows.test.ts`（5 场景）、`piRecovery.test.ts`、`piRecovery.classification.test.ts`、`piRecovery.ordinary.test.ts`、`piRecovery.continuity.test.ts`、`recoveryReview.test.ts`、`replaySafety.test.ts`、`backgroundConversation.test.ts` 共 27 项通过；`piRunSession.test.ts`、`rooms/service.test.ts`、`approvalBroker.test.ts`、`resolutionEvents.test.ts`、`codemode.integration.test.ts` 80 项、service-bootstrap 21、desktop-chat 303 通过；`pnpm check` 与生产构建通过。

未验收：Room 执行的 review 仍为终态失败；Desktop/Web 用通用审批卡呈现，尚无专用“等待核对”卡片文案；`failPiRecoveryReview`/`onApprovalResolved` 运行时装线无端到端测试（由批准后续跑矩阵覆盖）。

## 2026-10-11 — 普通任务恢复补全：安全读取自动恢复、等待核对状态、专项验证

动机：首片恢复把不可安全重放的中断一律停在“明确失败+事件”，安全读取也会被拦；未知外部操作没有区别于失败的独立状态；父子任务/预算/租约等缺少专项验证。

改动：

- **安全读取自动恢复**：`agent/tools/sideEffectClassification.ts` 新增 `isReplaySafeTool(toolId, declared)`，以共享副作用分类判定中断是否可重放——声明的 `pure` 或已知纯读取为可重放；写入、命令、第三方工具、`codemode`/`subagent` 与未声明工具保持不可重放。`createMomTools` 的 `wrapWithToolRuntime` 与 `toAgentTool` 据此给 `read`/`docExtract`/`webSearch`/`webFetch`/`skillSearch`/`profileFiles`/`switchModel`/`grep`/`find`/`ls`/`conversation_search` 设置 Pi 的 `replay: "safe"`，使中断的安全读取在重启后从原生断点自动继续，而不是进入核对。
- **等待核对独立状态**：新增 `turnOrchestrator.markRunForRecoveryReview`，把未知外部操作的原执行置于非终态 `recovery_review`（此前是 `failed`），并在 `abortRunningTurnsForSession` 中包含该状态，使用户显式 Stop 能清除；`DesktopSessionRunStatus` 增加该状态，Desktop 状态映射将其呈现为“等待”。结构化运行事件 `PI_RECOVERY_REVIEW` 与人类可读通知保持不变。
- **专项验证**：新增 `replaySafety.test.ts`、`recoveryReview.test.ts`、`piRecovery.continuity.test.ts`，并在 `codemode.integration.test.ts` 增加“安全读取标记 replay-safe”断言；父子任务/子会话复用、Room 撤权、预算/期限存储保持沿用既有回归。

验证：`replaySafety.test.ts`、`recoveryReview.test.ts`、`piRecovery.continuity.test.ts`（服务租约在恢复起始丢失即阻止首个 Provider 请求；预算按 `[workspace, chatId, budgetId]` 跨重启保持且不同 run 隔离）、`codemode.integration.test.ts` 全通过；`piRecovery.test.ts`、`piRecovery.classification.test.ts`、`piRecovery.ordinary.test.ts`、`piRunSession.test.ts`、`runBudgetStore.test.ts` 等 63 项相关回归、service-bootstrap 21、desktop-chat 303、projects 86、decision 50 通过；`pnpm check`、`desktop:check`（0 error）与生产构建通过。

未验收：intent 前 / 外部成功未提交 / 结果提交未投影三窗口的受控 barrier 强杀矩阵；`recovery_review` 尚未接入审批/Decision Request 的“核对后继续原执行”。

## 2026-10-11 — Codemode 模型 API（部分交付）

动机：Codemode 脚本之前只能组合工具，不能在一次受控脚本里调用分类模型或生成图片。

改动：新增共享 `agent/models/modelOperations.ts`：按类型（classifier / image）返回模型目录与凭据可用状态，`classify` 承接 Pi `models.classify`，`generateImages` 承接 `models.generateImages` 并把图片落盘为工作区制品，返回可直接交给 `image()` 的图片对象（含 `type`/`ref`/`mimeType`/`data`）。每一步都经 `authorize`（共享副作用/权限闸门）、`beforeCall`（请求前预算保留）、`onUsage`（用量与费用收据）；未知模型键给出 `models.list()` 纠错指引；参考图仅接受 https URL 或 data URL，超出 10 MiB 拒绝。`codemode.ts` 与 `codemode-worker.mjs` 注册 `models.list` / `models.classify` / `models.generateImages` 脚本全局，走与工具相同的 IPC、取消和 deadline 通道；`image()` 产出已回传到工具结果（此前被丢弃）。`createMomTools` 暴露 `modelOperationDeps`，Runner 在非只读、非 Plan 模式接入（只读/Plan 下脚本看不到 `models`），模型调用计入父执行预算并记入用量。

验证：`modelOperations.test.ts`（目录可用性、授权/预算/收据顺序、拒绝即不请求、图片落盘、未知键纠错）与 `codemode.integration.test.ts` 新增两条（脚本发现/分类/生成/`image()` 展示、无授权时 `models` 不可用）通过；codemode 与 runner 既有回归、desktop-chat 303、projects 86、decision 50 通过；`pnpm check` 与生产构建通过。

未验收：真实 Runner 端到端（真实分类/图片 Provider、多图、参考图、伴随文本、并发归属、Deferred 轮询、重启复用已提交结果、取消传播）；大图制品引用；图片经现有媒体任务/制品服务的来源归属；模型调用接入现有审批卡（当前为 authority + budget + usage）。脚本取消会中止在途模型请求，但远端取消后的说明仍沿用 Pi Provider 行为。

## 2026-10-11 — MCP OAuth 授权（部分交付）

动机：HTTP MCP 之前只支持配置 headers，需要 OAuth 的服务器缺少登录、刷新、追加授权与退出入口，用户无法使用要求授权的远端工具。

改动：`McpServerConfig` 新增显式认证方式 `auth`（`headers` | `oauth`，含 `authServerMetadataUrl` / `clientName`），三个 sanitizer（`sanitize.ts` / `store.ts` / `defaults.ts`）统一复用 `settings/mcpAuth.ts` 的解析，选择 OAuth 时丢弃手工 `Authorization`，避免令牌来源不明确。`agent/mcp/oauthStore.ts` 把 Pi 的 `McpOAuthStateStore` 落到受保护文件（`<数据目录>/mcp-oauth.json`，0600），按 serverId + URL + 授权服务器隔离：同一 URL 的不同配置各自登录，URL/认证方式/授权服务器变化后不复用不匹配 token，删除服务器只清它自己的记录。`agent/mcp/oauth.ts` 用 Pi 公共 OAuth 客户端（discovery、PKCE、state、RFC 9207 issuer 校验、刷新、step-up scopes、动态客户端注册）提供状态、发起登录（loopback 回调）、取消、重新授权、退出；`McpToolRegistry` 用 `adaptOAuthProvider` 接入 HTTP 传输，授权失败给出可操作提示；状态接口只回传授权状态，不含 token、不进入设置响应/日志/prompt。settings 与 desktop 的 MCP API 增加 `oauth_login` / `oauth_reauthorize` / `oauth_cancel` / `oauth_logout`，Web MCP 设置页新增授权状态与登录/重新授权/退出按钮。

验证：`oauthStore.test.ts`（scope 隔离、同 URL 双配置、删除只清自身、reload 保留）、`oauth.test.ts`（状态/过期/退出/删除不影响同 URL 兄弟）、`mcpAuth.test.ts`（默认 headers、OAuth 丢弃 Authorization、stdio 保持 headers）、settings store 整对象 round-trip 含 oauth 服务器、mcp/desktopMcp 既有回归通过；`pnpm check` 与生产构建通过。

未验收：真实 OAuth 授权服务器端到端（discovery/PKCE/state/issuer/刷新/追加 scopes/过期/迟到回调）回归；Desktop 原生 MCP 设置页的 OAuth 控件与系统浏览器授权入口；远端 Web 公网回调（当前为 loopback，适用于浏览器在同机的 Desktop/本地 Web）。`mcp-ui.test.mjs` 中 desktop MCP 断言为既有失败（HEAD 组件已用 `removeMcpServer(id)`，测试仍期望 `removeMcpServer(server.id)`），与本次改动无关。

## 2026-10-11 — 普通任务启动恢复按原生断点分类（部分交付）

动机：服务启动只对带 Deferred handle（`poll` checkpoint）的运行自动续查，普通任务即使存在原生 checkpoint 也被当作“无 Deferred handle”直接失败，用户需重新发起工作。

改动：`piRecovery.ts` 新增 `inspectPiRecovery`，通过 Pi 正式 storage/task 记录（不读私有 JSON 布局）把每个 running owner 分类为 `resume` / `review` / `unavailable`。live 的模型请求（generation `request` 或 compaction `summarize`）与不可安全重放的工具 intent（tool `execute` 且 `replay !== "safe"`）→ `review`；缺失或损坏的执行记录 → `unavailable`；其余原生断点（`prepare` / `retry` / `poll` / `select` / `tools` / 未开始的工具调用 / 已提交仅待 reconcile）→ `resume`。删除“只有 Deferred 才允许启动恢复”的分类限制与误导性失败文案。

`runtime.ts` 启动协调器按分类处理：`resume` 走原 `resumePiOwner`（保留原 Session、Agent、Project、Bot、渠道发送目标、模型目录与原运行预算，复用原 Pi storage/requestId，不重发原用户输入）；`review` / `unavailable` 记录结构化运行事件 `PI_RECOVERY_REVIEW`、向原渠道发送人类可读说明并按终态失败，不自动重提。`backgroundConversation.ts` 按原生 `assistantSourceEntryId` 幂等记录答案：重启后重新投影已提交答案时不再向 Session 二次追加，也不重复通知。

验证：新增分类回归（真实 `PiRunSession` + 原生 SQLite：model request→review、unsafe tool→review、safe tool→resume、已提交→resume、缺失记录→unavailable）；新增真实 Runner 强杀回归（模型请求中断后重启不重发，provider ledger 仅 1 次 submit）；Deferred 强杀回归、`backgroundConversation` 幂等回归、service-bootstrap 21 项与 desktop-chat 303 项全部通过。

未验收：父子任务、预算/期限保持、Room 授权撤销、服务租约，以及 intent 前 / 外部成功未提交 / 结果提交未投影三个窗口的强杀矩阵；`review` 由现有审批或 Decision Request 入口承载（当前为明确失败 + 结构化运行事件，尚无独立“等待核对”运行状态）。read 类工具仍按 Pi 默认保守处理（未声明 `replay: "safe"`），安全读取的自动恢复与共享副作用分类打通留待后续 slice。

## 2026-10-11 — 全局 profile 层统一迁入 agents/default（已交付）

全局 profile 目录在代码中定义为 `~/.molibot/agents/default/`（`getGlobalProfileDir()`）：Momo 即全局默认身份，她的 Agent profile 就是所有 Agent/Bot 回退共享的全局基线，数据目录根下不再放置任何 profile 文件，也不留根目录回退。动机：此前全局层文件散落在数据根（`~/.molibot/AGENTS.md` 等），Agent 设置页只显示 agent 层（`agents/<id>/`），Momo 页面因此显示为空，用户无法统一在一个目录管理全部 Agent 定义。改动：`profiles.ts` 新增 `getGlobalProfileDir()` 并切换 `ensureGlobalProfileDefaults` 与 global scope 读写；`prompt.ts` 全局 sections、identity 与 source 列表改用该目录；`tools/profileFiles.ts` 的 globalFilePath 与 `tools/path.ts` 的路径守卫（禁止文件工具直连 profile 文件）同步指向新目录，并删除 `path.ts` 里重复的文件名列表改用共享常量。新增守卫测试断言 `getGlobalProfileDir() === getAgentDir("default")`。本机一次性迁移根目录 6 个 profile 文件及 1 个历史备份到 `agents/default/`，重启后端后验证：`/api/settings/profile-files?scope=global` 与 `/api/desktop/profile-files?scope=agent&agentId=default` 均返回迁移后内容，运行时 `buildSystemPrompt` 的全局 source 全部指向 `agents/default/`。对其他 Agent 行为不变（自身 agent 层优先、缺失回退该目录）。注意：旧安装若有根目录 profile 文件需手动移入 `agents/default/`，系统不做自动迁移。106 项相关测试（prompts/tools/runner）与生产构建通过。

## 2026-10-11 — Agent 首页快捷任务脱离输入卡阴影（已交付）

Agent 首页的快捷任务按钮原先作为普通文档流元素排在输入卡下方 14px 处，被输入卡（stacking context）的 float 层环境阴影整个罩住——按钮是字面上被渲染在半透明阴影下面，亮色下发灰、暗色下接近糊白，视觉上也显得拥挤。修复：`.agent-home-tasks` 提升为 `position: relative; z-index: 1`，按钮绘制在阴影之上恢复真实底色；与输入卡的间距 14px → 28px，与上方 identity 区块节奏一致。用真实 styles.css 的静态 harness + headless Chrome 截图并经视觉评审：亮暗两主题下改前均复现罩影（暗色按钮填充被冲到灰 114–149），改后按钮恢复真实 token 底色、对比度约 7.9:1（暗色）、间距增加且与下方"最近对话"标题无碰撞，输入卡边框/圆角/阴影不变。313 项 chat-ui 回归（含读取 styles.css 的结构守卫）与生产构建通过。Project Chat 与普通空对话的快捷入口走 transcript 内嵌路径，不经过此规则，无需改动。

## 2026-10-11 — 侧栏吸顶标题去底色（已交付）

Agent、Agent Team、项目一级标题吸顶后不再绘制 `--sidebar-bg` 纯色底，仅用 backdrop blur（14px）熔掉从下方滚过的行，与侧边栏材质在任意主题下保持同一表面；修复半透明 tint 主题（壁纸透过侧边栏材质着色）中纯色底显示为突兀白卡片的问题，同时不产生透底文字碰撞。分组头上不加 `isolation`（会把 blur 的 backdrop 根截断在自己身上导致遮罩失效）。减低透明度 / 提高对比度 / 低性能模式回退为不透明 `--sidebar-bg` 底色。结构守卫升级：吸顶规则必须含 backdrop-filter、不含 background 与 isolation，降级规则必须回退不透明底色；另修正一条因 AgentNavigation 移至 ChatView 而过期的挂载点断言。313 项 UI/侧栏回归、Svelte 检查与生产构建通过；浏览器实测 google（半透明 tint）与 cartoon（不透明）两族主题及降级模式：静止时分组头与侧边栏浑然一体，滚动行在吸顶头下熔为磨砂。

## 2026-10-11 — Agent 侧栏稳定排序与默认置顶（已交付）

Agent 侧栏排序：默认 Agent（Momo）固定置顶；其余按全部渠道最新对话更新时间倒序，同一时间按名称首字母（中文按拼音）排序，无对话的按名称放在默认与有对话 Agent 之后。编辑配置不再改变顺序——排序键只取会话时间与名称，设置数组顺序（`upsertAgent` 会把被编辑项移到末尾）不再影响列表。时间在服务端分页前汇总，不受最近 100 条分页截断影响。列表行「待命中」占位状态移除（`agentActivityLabel` 空闲/未就绪返回空串，行内不渲染），仅保留工作中/已完成/失败/已停用；Agent Home 的状态 tooltip 同步过滤空段。排序函数新增 `defaultAgentId` 参数并有回归测试（置顶、数组重排不变、无时间兜底）；同批修正 `desktopConversations.test.ts` 中 `latestConversationAtByAgent` 键集合断言漏计 writer 的问题。24 项共享/会话查询测试、313 项 chat-ui 回归、svelte-check、桌面与生产构建通过。真实服务冷启动走查：重启后端后接口返回各 Agent 最新时间，真实数据下顺序为 Momo 置顶 + 按时间 + 无对话按拼音，模拟编辑任意 Agent（数组重排）顺序逐字节一致。注意：后端为构建产物（`scripts/start-server.mjs`），改服务端代码后需重新 `pnpm build` 并重启服务，否则接口缺 `latestConversationAtByAgent` 导致列表退化为纯名称序。

## 2026-10-11 — 侧栏二级层级缩进

Agent（含总览）、Agent Team 与项目二级内容统一缩进 12px，一级标题保持原字号与位置，沿用统一滚动和吸顶行为。

## 2026-10-11 — 侧栏一级菜单与统一滚动（部分交付）

Agent、Agent Team、项目共用一个滚动容器，上方快捷入口固定。一级标题点击展开/折叠，悬停或聚焦显示箭头与新增操作，仅一级标题吸顶。真实服务预览确认只有一个目录滚动容器、一级标题吸顶且上方快捷入口固定；三组标题点击展开/折叠，Team/项目新增按钮默认隐藏。314 项 UI/侧栏回归、Svelte 检查与生产构建通过；原生冷启动及断连恢复待验证。

## 2026-10-11 — Agent 文件与附件页及快捷菜单（部分交付）

Agent 首页 header 增加文件入口；左侧有效 Agent 右键菜单依次为全部对话、文件与附件、设置，均打开当前 Agent 的对应页面。文件页按对话分页展示生成文件与上传附件，复用 ArtifactPanel 预览并可返回来源对话；每批最多四个并发读取，失败项可重试，切换 Agent 丢弃旧响应。已删除及未归属历史仅提供全部对话。

312 项界面检查、3 项分页/重试/切换/并发回归、Svelte 检查及生产构建通过；真实服务预览确认三个菜单跳转、header 文件入口、生成图片预览及返回飞书来源对话。原生冷启动、隔离服务断连恢复与完整中英/明暗视觉走查未完成。当前不统计产出总数，不定位到具体消息；范围为现有 Session 文件接口可列出的可用文件，不包含 Agent 工作区全部文件或 Project 文件。外部渠道的文件时间沿用现有接口的磁盘修改时间。

## 2026-10-11 — Agent 对话列表简化（部分交付）

最近与全部对话共用两列布局：渠道图标位于标题左侧，更新时间右对齐；移除独立来源列与重复对话图标。来源与只读状态保留悬停提示和无障碍名称，窄窗口保持两列、长标题截断。311 项界面检查、Svelte 检查与生产构建通过；真实页面的中英、明暗、窄屏及隔离冷启动、切换、断连恢复尚未验证。产出统计与 Agent 产出列表未实施。

## 2026-10-11 — MCP 底层接入替换为 Pi（已交付）

生产 MCP 客户端改用 Pi 的独立实现（`@earendil-works/pi-mcp`）：`McpClient` 负责连接与协议，`StdioTransport`/`StreamableHttpTransport` 负责传输，`toLlmContent` 负责结果转换；删除 Molibot 自维护的官方 SDK 接入、transport 事件接线和逐类型内容解析。官方 `@modelcontextprotocol/sdk` 从生产依赖降为测试依赖，仅用于隔离 stdio/HTTP 测试服务器。保留设置契约、`loadMcp`/`mcpInvoke` 会话工具入口、连接注册表与状态投影（disabled/connecting/connected/disconnected/error）、8 秒连接上限与 120 秒绝对执行期限（progress 不能续期突破）、结果限额与完整输出落盘、凭据脱敏、`isError` 与 server/tool 运行身份；MCP annotations 通过工具 classification 进入现有 `third_party` 权限分类，未声明注解仍为 `undeclared`，各权限模式的既定规则不变。stdio 子进程由 Pi 按进程组托管，服务退出时统一释放。

验证：`mcp.test.ts` 20 项通过（真实隔离 stdio 生命周期/重连/禁用启用/错误/显式 reconnect、忽略取消下的绝对期限、环境与工具参数映射、HTTP 头部映射、文本/图片/内嵌资源/资源链接/音频/仅 structuredContent 转换、`isError` 抛出、大输出截断与完整落盘、注解→分类）；`mcpInvoke`、`loadMcp`、`toolClassification`、`decidePermission`、`toolPermissionGate`、`codemode.integration`、`approvalBroker`、`desktopMcp`、`prompt`、`index`、`toolRuntime`、`approvalSuspension`、`runner` 相关回归共 243 项通过；`pnpm check` 与 `pnpm build` 通过。限制：未对真实用户 MCP 服务器或返回多页工具列表的服务器单独走查（分页由 Pi `listTools` 内部完成）；未在原生 Desktop 冷路径与真实服务重启下验证。

## 2026-10-11 — 侧栏导航顺序统一

展开与折叠均按新对话、自动任务、技能、计划、小程序、Agent、Agent Team、项目 排列；折叠侧栏新增第一项新对话入口。Agent、Agent Team 与项目集中置于其他入口下方。312 项回归通过；最终顺序的真实页面、原生冷启动及断连恢复仍待验证。

## 2026-10-11 — Agent 角色文件与本地头像（已交付）

Agent 设置集中编辑 AGENTS/IDENTITY/SOUL/SONG，显示各文件用途；基础信息提供 12 个内置图案、本地头像上传与恢复默认。图片保存到 Agent workspace，内置资源随包构建。配置作用域见 [Agent 设置规格](docs/requirements/agent-settings-page.md)。

## 2026-10-11 — Agent 空闲与忙碌图标

首页空闲状态使用睡眠图标，忙碌使用奔跑图标，移除暂停与时钟表达；保持原有状态数据、主题颜色和总览入口。

## 2026-10-11 — Agent 首页头像与运行入口（部分交付）

圆形头像放大裁切方图。运行入口合并至可点击头像，右下角显示基于真实数据的待命、执行、完成、失败、未知或停用图标；悬停显示状态与任务，点击打开当前 Agent 总览。移除独立状态文字和运行情况按钮。真实服务预览已确认裁切、状态提示及点击进入当前 Agent 总览；310 项 UI/侧栏回归、Svelte 检查和生产构建通过。原生冷启动与断连恢复仍待验证。

## 2026-10-11 — 空未归属历史入口隐藏（部分交付）

Agent 侧栏仅在存在未归属对话时展示“未归属历史”。独立查询包含归档、排除回收站，不受最近 100 条列表限制；认领或删除后刷新。311 项界面检查、3 项状态与历史刷新回归、Svelte 检查和构建通过；隔离页面确认空入口隐藏。原生安装包冷启动尚未验证。

## 2026-10-11 — Agent 统一入口（部分交付）

侧栏 Agent 分组包含动画总览、各 Agent 首页入口和状态文字，移除独立“对话”分组与重复 Agent 工作区按钮。点击动画 Agent 或侧栏名称进入同一首页，首页显示运行状态和当前任务摘要，可返回总览定位该 Agent。三处共享状态轮询，断连清除过期状态，旧连接响应不能覆盖新连接。界面与响应式检查 310 项、状态轮询和城市投影回归 15 项、Svelte 检查及构建通过；隔离服务验证首页/总览首次进入、Agent 切换、动画点击、中英、明暗、560px 列表浮层和服务中断后恢复。完整原生安装包冷启动尚未验证，未替换安装包。

## 2026-10-11 — 房间设置入口与成员编辑（部分交付）

房间首页与会话顶栏新增设置图标，进入与 Agent 设置共用布局的主内容区设置页，包含房间信息、成员、协作方式和固定保存栏。侧栏编辑成员直接打开成员分类。修复导航与编辑请求同时更新时，导航清空编辑状态的问题：编辑意图随房间加载完成后应用。新增真实组件脚本回归，修复前失败、修复后通过；此前预览只改变编辑请求，未覆盖父组件同时更新导航版本的路径。308 项界面检查、导航回归、Svelte 检查和构建通过；隔离预览验证名称与成员保存、重新加载、中英、明暗及 560px 窄屏。完整原生冷启动和真实服务中断恢复尚未验证，未替换安装包。

## 2026-10-11 — Agent 列表管理与房间操作层级（部分交付）

左侧 Agent 只保留首页入口。Agent 最近与全部列表复用右键删除菜单，全部列表支持多选、选择已加载条目和批量删除。删除走共享回收站服务，成功条目移除，失败条目保留。房间首页移除重复新对话按钮；会话顶栏只提供首页和新对话图标，编辑成员与删除房间移到侧栏右键菜单。隔离组件预览已验证中英切换、暗色、560px 宽度、右键单删和批量部分失败。房间组件首次打开、会话切换和侧栏右键编辑入口已验证；初始化只在成员与项目加载完成后打开一次，避免覆盖编辑状态。308 项界面与响应式检查、2 项删除回归、Desktop 类型检查和构建通过。隔离预览服务重启后首次进入通过；完整原生冷启动、真实运行时断连恢复及房间设置保存走查尚未完成。

## 2026-10-11 — Agent 房间首页（部分交付）

房间入口展示与 Agent 共用的首页、输入区和最近三条会话行，可展开全部历史并打开会话；会话页提供返回首页，移除顶部会话下拉。新对话首次发送时创建，创建失败保留草稿，切换房间时忽略过期创建结果。真实页面中英、主题、窄窗口及冷启动和断连恢复走查未完成；当前未替换原生安装包。

## 2026-10-11 — Agent 图标操作主题适配（部分交付）

Agent 设置复用共享图标按钮主题；首页历史操作保留共享 secondary 按钮的主题外观，局部类只设置尺寸。移除覆盖背景、边框、阴影与 hover 的固定样式。Brutalism 明暗与 Minimal 即时切换已在真实服务预览验证，Agent 设置与相邻 Header 按钮的计算样式一致，历史按钮恢复主题边框与表面。304 项 UI/侧栏回归、Svelte 检查和生产构建通过；原生冷启动、断连恢复仍待验证。

## 2026-10-11 — Agent 导航与图标操作（部分交付）

- 2026-10-11：Agent 设置改为主页主内容区内的二级页面，保留应用主侧栏；通用 Settings 入口保留通用导航。两个入口复用表单，窄容器分类横向排列，返回/保存回到入口。

Agent 导航复用项目分组头与会话行，仅显示名称和小头像；新对话操作按项目规则在悬停或聚焦时出现，省略号在列表内加载下一页。移除重复搜索、管理与全部历史按钮。首页查看全部和 Header 设置采用图标按钮，会话来源使用次级单色标记与渠道名称提示。UI/侧栏回归首次 302/302 通过；并行接入 Agent 设置主区域后最终为 300/302，两项旧结构断言失败，本次新增导航检查通过。Svelte 检查零错误，生产构建通过；连接真实服务的独立前端预览验证展开、原位追加、来源提示与键盘进入首页。完整中英、主题、窄窗及服务冷启动、断连恢复仍待验证。

## 2026-10-11 — Agent 身份区与默认头像（部分交付）

新对话页采用上移的 96px 圆形头像，下方依次显示名称和简介，无简介时保留简短提示。共享 AgentAvatar 在头像缺失、空白或加载失败时使用侧栏与设置页相同的 Molibot logo，覆盖首页、导航及 Agent 设置。真实页面视觉与冷启动走查尚未完成。

## 2026-10-11 — 新对话页居中与 Header 设置（部分交付）

头像、Agent 名称与简短提示居中置于输入框上方，输入区随内容视口高度调整位置，三个推荐按钮居中紧接其下。Agent 设置移至窗口 Header，最近对话保持三条共享列表行。真实页面视觉、冷启动与断连恢复走查尚未完成。

## 2026-10-11 — 新对话页以输入为主（部分交付）

新对话页将真实输入区置于主内容列，标题与 Agent 身份缩小，推荐任务改为紧凑按钮，最近对话限定三条并复用历史行组件。简介和推荐说明不占首屏。发送后沿用正常聊天布局；新对话页不启用聊天记录自动滚底及回到最新按钮。原生冷启动、发送、Session 切换及断连恢复走查尚未完成。

## 2026-10-11 — Agent 独立设置页面（已交付）

- 2026-10-11：Agent“记忆与知识”接入现有记忆记录与独立归属检索，保留共享授权；移除 KNOWLEDGE.md 编辑与提示词注入。全局记忆后端、候选审核及维护保留在通用记忆中心。

Agent 首页提供设置入口，创建与编辑使用基础信息、模型与能力、技能与工具、记忆与知识、消息渠道、高级设置六类导航，保留原有字段、分类间草稿与固定保存栏。Agent 技能停用与全局停用共同生效，工具开关由共享执行层限制直接、延迟和 Codemode 调用；记忆记录按 Agent 归属检索，共享个人记忆可独立授权。Bot/Web Profile 绑定通过专用 API 只修改 Agent 身份，保留凭证、权限和其它配置。共享 Provider、资源安装、MCP 连接、记忆服务和渠道账号继续在通用设置管理。

临时数据库整对象回读、提示词、工具调用和绑定保留回归通过；隔离服务真实页面创建、分类切换、保存、服务中断与冷启动恢复，中英、明暗和 390px 宽度走查通过。实现边界见 [规格](docs/requirements/agent-settings-page.md)。

## 2026-10-11 — Agent 对话列表统一（部分交付）

首页最近对话与完整历史复用 AgentConversationRow，统一标题与预览、来源与只读状态、更新时间三列、细分隔线及窄窗口布局。移除首页专用圆角行样式。真实页面视觉与冷启动走查尚未完成。

## 2026-10-11 — Desktop 启动标题与会话恢复（部分交付）

启动顶栏显示服务状态，初始导航加载期间保留加载画面；恢复查询覆盖外部渠道 Session，无有效目标时进入默认 Momo 首页。界面回归覆盖状态衔接、失效 Session 和外部渠道恢复。原生冷启动、切换及断连恢复走查尚未完成。

## 2026-10-11 — Agent 历史查询性能与工具栏高度（部分交付）

搜索框、来源选择器和返回按钮统一为 40px。共享搜索先枚举元数据、筛选 Agent/来源并分页，再投影当前页预览；外部渠道元数据一次枚举，正文按候选 ID 读取，不再为每个渠道重复解析全部日志。有搜索词时只投影归属筛选后的候选，保留预览搜索及不可搜索正文排除。

真实旧接口第一页约 4.94 秒，元数据接口约 108 毫秒；隔离的 60 个 Web 与 40 个外部会话基准中，旧扫描流程中位约 109 毫秒，当前页预览流程约 21 毫秒。22 项会话查询、12 项外部会话、296 项界面回归、前后端类型检查及构建通过。回归限定首/次页投影条数及其他 Agent 不被读取。真实服务仍加载旧构建，未重启或中断用户服务；更新后的真实 HTTP、工具栏视觉及冷启动走查未完成，隔离基准不代表真实数据的最终时延。

## 2026-10-11 — Agent 首页最近对话 Logo（已交付）

最近对话每行左侧显示对应渠道的本地 Logo，与完整历史来源列共享 `CHANNEL_LOGOS` 映射；标题保持截断，时间保持右对齐。

## 2026-10-11 — Agent 历史来源 Logo（已交付）

Agent 历史来源列复用 Session 侧栏的本地渠道 Logo，Telegram 不再显示通用飞机图标。沿用共享 `CHANNEL_LOGOS` 映射，不新增资源。

## 2026-10-11 — Agent 历史三列布局（部分交付）

完整历史页采用标题与预览、来源与只读状态、最后更新时间三列，使用细分隔线与整行点击。搜索框和共享来源下拉筛选位于顶部；窄窗口每条记录改为两行。Agent 范围与最近更新时间排序保持生效。项目筛选和独立归档入口尚未提供，页面不显示无效操作。Svelte 检查与生产构建通过，真实页面的主题、语言及窄宽度走查仍受原生服务发现阻塞。

## 2026-10-11 — Agent 完整历史页面（部分交付）

Agent 首页“查看全部”在主内容区展示该 Agent 的完整 Session 列表，窗口标题显示 Agent 名称与“全部对话”。搜索、来源筛选与分页携带固定 Agent ID；来源不提供无效的项目选项。返回按钮进入该 Agent 首页，选择记录打开真实会话；全局搜索保留独立弹窗。293 项界面与响应性回归、20 项服务端会话测试和生产构建通过。真实页面及冷启动走查仍未完成：浏览器预览无法完成原生服务发现。

## 2026-10-11 — Agent 首页布局（部分交付）

Agent 草稿首页以并排头像与名称、简介、快捷任务卡片和最近对话列表展示；窗口标题使用 Agent 名称，输入区保持在底部。任务卡片只填入草稿；最近对话显示真实标题、内容预览与时间，并提供当前 Agent 历史入口。无历史显示开始提示，窄窗口卡片纵向排列，文案支持中英并沿用主题 token。292 项界面与响应性检查、Svelte 检查和生产构建通过；既有 AgentCityInspector 警告仍存在。真实主题、语言、窄窗口及冷启动走查未完成：浏览器预览停在原生服务发现阶段，无法进入首页。

## 2026-10-11 — 渠道会话切换缓存与侧栏选中（修复）

Agent 侧栏使用当前可见会话 ID，飞书、微信等只读会话点击后立即高亮对应行，滚动定位也跟随渠道会话。渠道历史按服务地址与会话 ID 缓存，重访立即展示并后台刷新；切换、关闭与断连取消旧请求，晚返回的成功或错误不会覆盖新选择，同一会话失败后可重试。新增异步回归覆盖乱序响应、缓存刷新、跨服务隔离、关闭与重试；3 项加载器回归及 292 项界面/响应性守卫通过，桌面类型检查与构建通过（既有 AgentCityInspector 警告）。原生冷启动、首次点击与断连恢复走查未完成：自动化无法绑定开发版窗口，浏览器预览缺少原生服务发现能力，停在服务检查状态。当前真实渠道历史 HTTP 请求已验证为几十毫秒返回，缓存不保证未打开过的会话无网络等待。

## 2026-10-11 — 渠道会话文件列表阻塞服务（修复）

Agent 共享工作区的外部会话文件列表在一次请求内构建路径引用匹配器，复用迁移映射与会话引用集合，不再对每个候选文件读取完整清单并重建映射。保留历史路径解析与会话文件可见性。临时目录回归覆盖迁移后 80 个文件只读清单一次、只展示被该会话引用的文件；真实服务重启加载修复后，截图对应飞书和微信历史接口分别约 42 ms、14 ms、文件列表约 139 ms、84 ms 返回 200；并发健康检查 runtimeReady=true，服务恢复响应。

## 2026-10-11 — 迁移进度重连与批量检查点（修复）

弹窗发现后台迁移运行中时自动接续进度查询；查询串行发送，服务代次变化后丢弃旧响应，完成后关闭弹窗并启用工作区。后台运行时禁用重复确认与归属调整。复制和发布每 32 个文件保存一次清单，阶段结束时保存完整进度；重试逐文件验证未记录检查点的已复制或已发布文件，不猜测归属，不覆盖不同内容。临时目录回归覆盖检查点中断后的完整续跑及清单写入次数；迁移相关 54 项、桌面界面 289 项测试通过。原生弹窗首次打开、切换页面和断连恢复的完整走查未完成：自动化工具无法绑定开发版窗口。

## 2026-10-11 — 迁移中进度查询不再重复扫描来源（修复）

迁移执行期间，进度接口读取已验证的迁移清单，不重复扫描和哈希全部来源文件。确认前、复制时和切换后的校验保留；非执行状态仍完整检测源文件变化。临时目录回归验证进度查询独立于源扫描且正常状态仍拒绝源变化，迁移相关 53 项回归、类型检查与构建通过。真实桌面服务已加载进度查询修复；6,145 项全部发布、确认接口返回 needed=false，深度健康检查 runtimeReady=true。

## 2026-10-11 — processing 媒体记录不再误拦 Session 迁移（修复）

媒体任务按 task ID 查询，Session ID 不参与恢复执行；缺少唯一来源时保留原 ID，不修改 processing 状态、远程任务信息或产物。运行与审批的非终态歧义仍阻塞，未知表保持严格检查。阻塞诊断包含数据库、表名、主键与状态。回归覆盖 processing 图片和视频记录；真实来源映射及旧 Bot 排除选择的只读持久引用校验通过，未提交真实迁移。

## 2026-10-10 — 历史 Session 引用歧义不再误拦迁移（修复）

旧数据库中缺少唯一来源的终态运行、媒体任务、已结束审批、trace 和记忆记录保留原 Session ID；来源明确的记录按迁移映射更新。可恢复任务及未知表的歧义仍阻塞，避免猜测执行归属。临时数据库覆盖同名 default、历史保留、准确改写与运行中任务阻塞；迁移、Runtime 门控及生命周期 52 项回归通过。

## 2026-10-10 — 迁移弹窗操作组对齐（修复）

目标 Agent 选择器与“不迁移”按钮放入同一个左对齐操作组，控制高度一致；窄窗口改为纵向排列并保持共同左边线。详情与资源忽略操作使用相同起点，固定底栏保留右对齐。复用 SelectControl、Button 与主题 token，不改变迁移判断或保存行为。

## 2026-10-10 — 缺失 Bot 排除资格误判（修复）

迁移引用检查先识别 SQLite 文件头，跳过其他格式的 `.db` 和空的非应用数据库占位文件；损坏或截断的应用 SQLite 仍明确阻塞。仅实际执行表与 deferred Pi 恢复记录参与可恢复任务判断，历史 trace 的成功或运行状态不再阻止排除旧 Bot。补充临时数据库回归，旧数据保留；隔离界面验证无需选择 Agent 即可排除两个旧 Bot，确认后正常进入对话页。

## 2026-10-10 — Agent City 启动画面（已实现）

Desktop 服务启动等待区域展示本地等距微缩城市，包含五栋建筑、协作站与十二个移动机器人。中英状态与恢复操作沿用启动协调器；支持主题、窄窗口及减少动态效果，错误状态暂停动画。插画为装饰场景，不表示真实 Agent 运行状态。 验证：289 项界面测试与 4 项启动协调器测试通过，Desktop build 通过，svelte-check 为 0 errors / 1 条已有 AgentCityInspector 警告；隔离浏览器检查首次加载、动态场景、延迟恢复入口及窄窗口。原生 App 冷启动、真实服务中断恢复与明暗/中英实际切换尚未验证。

## 2026-10-10 — 迁移阻塞与启动顺序明确显示（修复）

移除仅关闭弹窗的“稍后”按钮。关闭弹窗后，主会话区域显示“会话数据尚未处理”与可见的处理入口，不再误显示服务启动中。忽略选择明确说明需确认才保存并启用服务；被可恢复任务引用的资源与旧 Bot 不显示忽略按钮，详情说明原因。服务 ready 后才检查迁移，短暂请求失败留在启动恢复界面并自动重试，不弹空错误窗口；服务中断时关闭弹窗，恢复后重新检查。所有预览、确认与轮询响应都校验服务地址和请求代次，避免过期结果覆盖新服务状态。

## 2026-10-10 — 缺失 Bot 的旧数据可选择不迁移（已实现）

迁移弹窗为缺失 Bot 提供“不迁移此 Bot 的旧数据”，无需选择 Agent 或编辑文件。排除该 Bot 的全部会话（含已有归属）、资源、事件、当前路由与普通 Web 展示副本；其他 Bot 的数据继续迁移，原文件保留。选择可在确认前撤销，确认时保存，重启不重复要求处理；全部排除时可确认进入空工作区。可恢复队列、Durable 任务、事件租约与 Bash 审批仍引用该 Bot 时明确阻塞，终态历史保持原样。验证使用临时数据。

## 2026-10-10 — 迁移弹窗认领缺失 Bot 的历史归属（已实现）

旧 Bot 不在当前配置且历史数据未记录 Agent 时，可在迁移弹窗直接选择目标 Agent，无需编辑文件。选择后重新计算会话、资源、当前路由和 Web 展示；预览不保存或启动 Runtime，确认时才保存迁移归属。支持改选和撤销，已有效固定的会话归属保留；迁移开始后选项锁定，失败按原选择重试。缺失 Bot 不会重新创建，旧文件与现有 Bot 配置不变。有冲突显示“需要处理”，冲突解决后显示“等待确认”并启用迁移。

## 2026-10-10 — 迁移弹窗布局与固定操作栏（修复）

迁移弹窗采用固定标题摘要、中间正文滚动和固定底部操作栏，长冲突列表与展开诊断不会遮挡按钮。摘要数字、冲突标题、会话数量和路径按桌面主题区分层级，诊断折叠显示，资源冲突支持原有忽略/恢复操作。中英、明暗主题及窄窗口验证使用隔离实例，不操作真实数据。

## 2026-10-10 — 迁移归属提示说明缺失 Bot（修复）

历史 Bot 不在当前配置中且会话未记录 Agent 归属时，迁移弹窗明确显示渠道、Bot ID、受影响会话及无法确定目标 Agent 的原因。同一 Bot 的会话、资源、路由与 Web 展示连带报错合并，原始诊断可展开查看；已指定但不存在的 Agent 单独说明。迁移阻塞和原文件保护规则保持有效。

## 2026-10-10 — 迁移资源冲突可忽略（已实现）

scratch 中的依赖环境与缓存自动跳过，包括 `node_modules` 下的可执行符号链接。迁移弹窗提供单项“忽略此资源”、恢复选择及“迁移其余数据”，预览重新计算数量；只有确认时保存忽略策略，重启后保留。Context、身份与持久运行引用冲突仍需解决，被可恢复事件租约引用的资源不能跳过。原文件保持不变。临时数据回归覆盖损坏 Event、链接、Skill 冲突、API 预览与确认、租约约束及冷启动。

## 2026-10-10 — 迁移跳过 scratch 虚拟环境（修复）

Agent 存储迁移忽略 scratch 内的 `.venv` 临时目录，包括其中的 Python 符号链接和链接形式的 `.venv`。原目录保留，正常产物继续迁移；其他位置的符号链接仍阻止迁移。回归使用临时数据，覆盖旧源树整体扫描、Bot/Chat scratch、正常产物和原文件保留。

## 2026-10-10 — Agent 共享存储与确认迁移（已实现）

普通 Session、技能、事件、附件、scratch 和运行记录统一存入 `sessions/<agentId>`；Context 文件及元数据保存固定 Agent 和完整渠道来源。Bot 改绑定不改变历史执行身份，新对话只创建 Context 与元数据，共享资源不随单个 Session 删除。渠道配置、规则、认证和连接数据整理到 `channels/<channel>/bots/<botId>`；Project 与 Room 保持独立域。

Desktop 启动发现旧数据后阻止 Runtime、队列与事件推进，提供中英确认、稍后、重开、进度、冲突及重试入口。确认后经过稳定映射、校验复制、逐文件发布和分域持久引用切换再启动 Runtime。源文件字节、修改时间和权限保留；同名 Session、Skill 冲突、历史附件和产物引用、当前路由及事件回复目标均有回归覆盖。已完成的映射不会覆盖目标后续修改，新增源项在下一次冷启动重新请求确认。

隔离生命周期、跨渠道资源、历史正文及 Room 运行已验证；类型检查、两端构建、Desktop 测试通过。完整后端测试仍有既有基线失败，原生 Tauri 完整人工走查未执行，详见 [实施记录](docs/work/progress/agent-session-storage/progress.md)。没有迁移真实用户数据；本轮改动按用户要求保持未提交。

## 2026-10-10 — Momo 与 global 身份归一（已交付）

Momo 的稳定 Agent ID 为 `default`；global 表示共享配置与规则，不再代表空身份。已配置 Bot 的空 Agent 绑定在共享设置读写和初始化时规范化并持久化为 Momo。新对话默认 Agent 是独立偏好，不改变这些 Bot 或已固定 Session 的归属。Desktop 和独立 Web 设置页取消“无 Agent／全局兜底”选项，新建 Bot、Web Profile 默认选择 Momo；保留已有明确绑定、删除记录和全局人设文件。

实际数据中 15 个空绑定 Bot 与 161 条 Context 元数据已补齐，示例历史归属为 `default`，重复执行无修改或冲突；剩余 1 条来自配置中已不存在的 Web Bot。细粒度渠道保存只更新 channels，临时数据库回归覆盖完整对象重载和其他设置保留。46 项设置/历史回归及 52 项提示词/执行相关回归通过；完整后端 2527 通过、5 个既有基线失败、1 跳过。Desktop 9 项预检查、334 项行为测试、300 项源码守卫和 70 项 Rust 测试、两端类型检查与构建通过，保留既有 Agent City 可访问性警告。实际提示词全局人设单次渲染；隔离页面核对中英、明暗、窄窗口、默认 Momo 选择及保存/重启。详见 [验证记录](docs/work/progress/personal-agent-desktop-v1/progress.md)。

## 2026-10-10 — 恢复 Agent 侧栏 Session 右键菜单（已交付）

Agent 侧栏重新接通共享会话行的完整操作：重命名、复制 Session 路径、从 Finder 打开和删除确认。外部只读会话仍可复制路径和打开目录；重命名和删除遵守原有权限。菜单文字沿用中英文翻译和既有主题样式。

根因是新导航遗漏路径操作回调及菜单标签；原守卫只检查菜单组件，没有覆盖新调用方。新增接线守卫，Desktop 334 项行为测试、299 项源码守卫、70 项 Rust 测试及 9 项预检查通过。Desktop 类型检查 0 错误、1 项既有 Agent City 可访问性警告；构建通过。隔离预览验证首次右键展开、复制成功提示、删除确认/取消、Session 切换及服务中断后恢复；未启动原生 Finder 验证窗口。

## 2026-10-10 — 历史 Session 自动关联（已交付）

共享启动与 Bot/Agent 配置更新按 Bot 目录和有效 Agent 绑定补齐普通 Session 归属。Web 会话与 Context 固定身份优先，Bot 改绑不改写历史；Project、自动任务和缺失有效绑定的数据不参与。身份冲突保留两侧并明确报告，不移动或重写聊天正文。

17 项针对性回归、类型检查、构建及隔离进程首次列表/重启列表通过。完整后端回归 2524 通过、5 项此前已复现的基线失败、1 跳过。实际历史补齐 69 条 Web 会话与 94 条 Context 元数据，冲突为零，重复执行无修改；仍有 121 条可见历史缺失有效 Bot/Agent 绑定。见 [验证记录](docs/work/progress/personal-agent-desktop-v1/progress.md)。

## 2026-10-10 — Personal Agent Desktop V1（已交付）

Desktop 以 Agent 为普通对话入口，默认 Agent 始终置顶并标记，启用的 Agent 提供“＋”新对话按钮，全局新对话进入默认 Agent。支持头像、名称、简介、多个历史组展开、按 Agent 的完整历史与跨 Agent 搜索、独立草稿和上次页面恢复。Agent 管理支持可见性、启用状态、共享 owner 记忆和默认选择；编辑使用固定保存栏，中英文、明暗主题及窄窗口均检查。

普通 Session 固定执行 Agent，模型按 Session 覆盖 → 当前 Agent 默认 → 全局默认解析。跨渠道改绑不会改写旧 Session，旧历史按 Bot 目录及有效 Agent 绑定自动关联，缺失绑定的历史可显式认领，外部镜像仍只读。共享层约束禁用、定时跳过、删除引用与运行检查、幂等归档和删除 ID；私有记忆按稳定 Agent ID 授权，关闭 owner 共享后仍保留本 Agent 的私有知识。

后端完整回归 2519 通过、5 个已复现的基线失败、1 跳过；本次后续私有 profile 与授权改动由 29 项相关回归覆盖。Desktop 334 项行为测试、298 项源码守卫和 70 项 Rust 测试通过；类型检查、两端构建及隔离 Desktop 预览的服务重启/历史续聊通过。详见 [实施记录](docs/work/progress/personal-agent-desktop-v1/progress.md)。独立 Web 页面不新增认领入口；缺失有效 Bot 绑定的未归属会话需在 Desktop 认领后续聊。原生窗口完整人工走查未执行。

## 2026-10-09 — Personal Agent V1 会话存储基础（部分实施）

共享 Session 存储支持普通会话持久化稳定的 `agentId`。显式提供 Agent 的创建和复用按归属隔离；指定已存在会话且归属不一致时拒绝。未分配的本地 Web 历史可由所属 owner 显式认领，重复认领幂等且不改变活跃时间，不能改绑已有归属。Project 会话不保存该字段，也不参与校验和认领。

当前仅完成存储契约，生产发送入口尚未接入，不能据此认定真实执行身份、外部渠道改绑或 Desktop 导航已完成。后续范围见 [需求文档](docs/requirements/personal-agent-experience-v1.md)。临时目录的相关 Session 回归 35 项通过，类型检查和服务端构建通过；标准与规格审查发现的 Project 查询边界已修正。后端完整测试 2508 通过、5 失败、1 跳过，失败均在独立 HEAD 基线复现，完整测试并非全绿。

## 2026-10-08 — 构建与类型检查分离

已交付：`build` 执行插件构建、SvelteKit 同步与 Vite 打包，不再执行全项目 `tsc --noEmit`。桌面 runtime 准备复用同一构建命令；类型检查保留为独立的 `check` 命令。

## 2026-10-08 — 只读缓存有效性与单任务交接修复

已交付：文件读取缓存使用设备、inode、大小及纳秒级修改/状态变化时间，读取前后版本不一致的结果不进入缓存。外部写入保留大小和修改时间、替换文件时重新读取；`read` 支持 `refresh: true` 显式刷新。缓存与实际读取保留相同的文件名空白，offset / limit 不合并语义不同的请求。单任务 `{agent, task}` 与并行、链式任务使用相同的结构化交接字段。

根因：缓存身份与实际操作身份不一致、文件版本信息不足、单任务接口字段遗漏。回归守卫覆盖保留 mtime 的外部写入/替换、空白文件名、显式刷新、小数 offset、读取期间版本变化及单任务 schema/子任务请求。

验证：独立临时 DATA_DIR 中的 read / resultReuse / ToolRuntime / subagent / index / edit / write 测试 123 项通过，最终 offset 改动后的 read 测试 13 项通过；`corepack pnpm run check` 与生产构建通过。subagent 原生委派测试新增 `testDataDir` 前置模块自带临时 DATA_DIR，不再依赖外部环境变量，也不会与真实服务的租约冲突。真实模型 token / 质量基线仍未测量，运行中的用户服务未重启。

## 2026-10-08 — 子代理结构化交接与只读结果复用

已交付（子代理 token 效率，规格 `docs/requirements/subagent-token-efficiency-spec.md`）：

- **结构化委派 brief**：`subagent` 的每个任务项新增可选 `goal` / `knownSources` / `missingInfo` / `constraints` / `deliverables` / `acceptance` / `scope`。`renderDelegationBrief` 只渲染父代理实际提供的字段并附加到子任务前；无字段时任务原文不变。父代理因此把已抓取的资料、已验证约束和完成标准交给子代理，子代理只补缺失信息，而不是重复整段探索或继承父会话历史。
- **只读结果复用**：新增 `resultReuse.ts`，在共享 `ToolRuntime` 层按“工具身份 + 归一化参数（路径 / offset / limit）+ 源版本（设备 / inode / size / 纳秒级 mtime 与 ctime）”复用未变化的只读结果。命中时跳过物理读取，返回原内容并附带指明来源与刷新方式的 notice（不是裸“已读过”拒绝）。源版本变化、范围变化、缓存缺失、失败结果一律重新执行；图片读取不参与复用。
- **写入失效与副作用隔离**：`read` 声明复用描述符；`write` / `edit` 声明 `invalidatesSources`，成功执行后按源清除对应缓存。只有 `sideEffectClass === "pure"` 的调用会进入复用，写入 / 编辑 / 发布 / 审批永不缓存或跳过。`fs.stat` 加入共享 `SafeFsApi`，无法证明新鲜度时不复用。
- **测量**：复用结果带 `metadata.resultReused` 并在运行详情中记录一条“复用未变化缓存结果”的 tool_end；模型轮次、工具请求、usage 沿用既有 trace / usage 投影。

验证：新增 `resultReuse.test.ts`（5 项）、`toolRuntime.test.ts` 复用回归（6 项）、`read.test.ts` 真实文件端到端复用与编辑重读（1 项）、`subagent.test.ts` brief 渲染与子代理到达回归（3 项）。`node --test` 跑 `src/lib/server/agent/tools/*` + `core/*` 共 487 项，485 通过、1 跳过，唯一失败为既有环境相关用例（独立 Skill drafter 需要服务所有权，被当前运行的桌面服务占用）；`test:projects` 86 项、`test:desktop-chat` 300 项全绿；`tsc --noEmit` 通过。未做真实模型同批任务的优化前后 token / 质量对比（无基线，未设置节省百分比），未重启用户正在使用的服务。

## 2026-10-08 — 可读的执行进度与调用复用指引

已交付：实时对话默认显示最近两条助手正文进度说明、当前结构化步骤和实时耗时；工具链与输出折叠到「执行详情」。无正文说明时只显示真实工具状态，不把私有思考或日志生成解释。移除桌面对内部诊断的旧活动解析；子代理开始/结束更新同一个任务条目，不重复增加工具计数。

共享提示词要求阶段说明、委派前说明、复用抓取和读取结果、继续未读范围、合并独立检查，并向子代理传递已知资料。子代理使用同样的复用指引。长任务分类保留决策模型；调用数改善尚待真实任务验证。

验证：150 项活动/传输/最终提示词测试、14 项进度与转录测试、284 项 UI 结构守卫通过；类型检查及两端构建通过，桌面 Svelte 检查有一个既有 AgentCityInspector 警告。隔离真实组件首次打开、详情展开、语言/主题/窄屏切换、会话切换与预览重启后重新打开通过。子代理专项 49 项中 48 项通过，独立 Skill drafter 用例被现有服务所有权守卫拒绝，未绕过用户服务锁。未重启用户服务或替换安装包，完整桌面运行连接冷路径未验证。

## 2026-10-07 — 后台执行取消归属修复

- 已交付：桌面重连清理绑定具体 runId，由共享 Runner 拒绝取消后台事件和长任务；仅统计实际停止的前台孤立运行。
- HTTP 断连监听归属当前前台运行，结束时移除；迟到断连不能取消同会话的新运行。主动 Stop 继续支持后台任务。
- 取消日志记录来源与执行归属；回归覆盖后台保护、过期 runId 和清理计数。

## 2026-10-07 — 决策模型长任务分类与卡片换行

已交付：Web Chat、Stream 与共享渠道入口使用当前启用并选中的决策模型判断普通任务或长任务，工具前预检使用同一接入。支持 Jev、Cloudflare 与 LLM，沿用超时和置信度阈值。移除自然语言关键词和多链接自动判定；分类指引区分实际指令与待保存正文。不可用或不确定时保留普通执行，显式长任务命令及 force 仍可直接创建。启用决策模型时，普通请求增加一次入口分类调用。

桌面长任务卡片的目标、下一步和等待原因保留换行，连续字符在卡片内折行，网格不被长文本撑宽。窄屏状态标签独占一行。

验证：运行时与决策模型回归、桌面结构守卫、类型检查与前后端构建通过；实际卡片在隔离预览的中英、明暗、三种宽度共 12 组检查无横向溢出，首次打开、操作、切换内容和预览服务中断后恢复通过。模型接入使用模拟响应验证，未进行线上模型准确率评测；未重启用户服务，完整桌面冷路径尚未验证。

## 2026-10-07 — Mini App 工具发现与调用指引

已交付：`miniAppManage inspect` 在模型可见结果中列出完整 App 工具名，并说明检查安装状态不会保存业务记录；Agent 使用 `toolSearch` 获取参数后直接调用 App 工具。精确选择出现部分匹配或全部未匹配时，`toolSearch` 返回未匹配项、可用工具名和正确查询方式。系统提示词明确区分 Mini App、Skill 与 MCP 入口。

验证：临时目录中的 App 安装、检查、schema 发现与调用集成测试，精确选择部分/全部未匹配回归，以及最终渲染提示词检查。未重启当前服务，未改写用户笔记。

## 2026-10-07 — Desktop 侧栏图标网格与分区头折叠

已交付（桌面侧栏 6 项优化）：

- **分区头与主导航左对齐**：`.sidebar-section-head` 在 23 个主题家族里被额外加了 `margin: 2px 6px; padding: 0 6px`，把「对话 / 项目」整体右移 12px，与上方「自动任务 / 计划 / 小程序」的 8px 内容起点错位。现将这些主题规则的水平内缩统一去掉（改为 `margin: 2px 0; padding: 0`，保留垂直间距、圆角与 hover 背景），并在「对话 / 项目 / Agent Team」分区头里补上 16px 图标槽，使标题落到与主导航、渠道行、项目行同一条 32px 网格线（8px 行缩进 + 16px 图标 + 8px 间距）。
- **分区头再次点击折叠**：`openConversationsSection` / `openProjectsSection` / `openRoomsSection` 现在在该分区已经是当前内容且已展开时再次点击即折叠（并持久化），否则维持「切回该分区并展开」的原行为；标题旁 caret 仍可独立折叠/展开。三种分区行为统一，不再出现「只能展开、不能收起」。
- **Agent 房间更名为 Agent Team 并加图标**：`roomsCopy` 标题改为「Agent Team」/「Agent Teams」，分区头与折叠态图标栏使用 `dialog` duotone；按要求保留在「项目」下方，未上移到「对话」上方。
- **图标替换**：项目 → Filled `Package`（分区头与折叠态图标栏，替换 `feed-duotone`）；自动任务 → Filled `SendClock`（替换 `sort-time-duotone`）；计划 → Filled `Bulb2`（替换 `layers-duotone`）。`package` 与 `send-clock` 官方只有 Filled/Outline、没有 duotone，`bulb2` 按 owner 指定也用 Filled，统一走 `reicon-svelte` 组件并传 `weight="Filled"`。

验证：`node --test` 9 个桌面结构守卫套件 288 项全绿（同步更新「list-section headings」守卫以断言新的折叠分支）；`svelte-check` 0 错误（1 条既有、与本次无关的 `<nav role=tablist>` 警告）；`vite build` 通过。未在隔离预览实例做冷启动走查（未重启用户正在使用的桌面服务）。

## Archive Index / 归档索引
- [2026 Q4 Features Archive — 10 月 3–7 日历史交付](docs/archive/features-archive-2026-Q4.md)
- [2026-09-12 Features snapshot](docs/archive/2026-Q3-features-september-12.md)
- [2026 Q2 Features Archive (Apr - Jun)](docs/archive/features-archive-2026-Q2.md)
- [2026 Q1 Features Archive (Feb - Mar)](docs/archive/features-archive-2026-Q1.md)
- [2026 Q3 Features Archive (Jul - Sep)](docs/archive/features-archive-2026-Q3.md)
