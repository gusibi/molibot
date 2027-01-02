# Recurring Pitfalls

反复出现过的事故复盘：症状、根因、规则和机器守卫。改动相关区域或修 Bug 前，先检索下面的分类索引，再按编号或症状关键词读取完整条目。

编号是稳定 ID，代码注释里的 `pitfall #N` 指向这里。新增条目追加到末尾，不重排、不复用已有编号。

## 分类索引

**会话、状态与响应式**

- **#1** 列会话的界面都要在共享查询层过滤自动化会话，只留 `purpose === "conversation"`。
- **#2** legacy `$:` 不追踪其他模块的 runes；新组件用 runes，旧界面经 `view` store 读状态；随 props 变化的动态组件用 `$derived`。
- **#3** 列表 / 详情请求带 generation 和 owner ID，写可见状态前校验；交互操作直接消费自己请求的结果。
- **#13** 设置变更发同文档事件；刷新中的消费者保留一次待刷新；互斥设置区每次进入都刷新。
- **#29** 上下文重置只清它拥有的状态（Mini App 跨会话保留）；一个概念只能有一个宿主分支。
- **#47** 本地镜像状态由一个响应式块双向同步，不靠各调用点手动 sync。
- **#56** 会话归属从索引解析，不从调用方推导；重连恢复用户原视图。
- **#57** 未提交 final 的 assistant 条目都是过程文本，不按位置当结果。
- **#64** 导航和编辑意图一起更新时，编辑意图附着在该次加载完成路径。
- **#67** 会话身份不等于执行归属：断连 / 恢复只取消自己的 runId；历史成果按执行读取，不借用当前会话。
- **#81** 正文提交后才能标记 `contextBacked`；长任务实时输出和结果都属于原会话，断开观察流不取消执行，缓存 Runner 在普通新回合读取最新上下文。

- **#88** 刷新保留当前快照；布局滚动不代表用户上滚；通知已读同时观察当前页面与新通知，旧列表响应不得覆盖已确认的写入。
- **#91** 已绑定 Durable 的计划在 `/api/stream` 只能走观察流，绝不能因裸 `catch` 或 TDZ 异常落入普通前台 Runner 造成双跑。
- **#98** 无 user 间隔的独立续报 run 必须切分展示消息；绑定丢失的占位行不得回填其他 run 的 `finalText`，重复的 `sourceEntryId` 声明按创建时间修复。

- **#100** MOMO 按目标和会话组织问答识别追问，区分历史查询与带日期的执行请求，分类后按最新权限准入；分类失败时继续可用的焦点 Agent 会话，不落回旧默认会话。
- **#101** MOMO 历史分页、检索与流式输出不能把规模上限写进查询路径：先查最新 500 再过滤、逐组 N+1、逐 delta 全行写入都会随历史增长失真或放大写入；过滤下推 SQL、批量组装、合并写入并按命中 requestId 核对实时授权。
- **#107** 项目目录由共享 store 按端点加载，`selectProject` 返回存在性；所有项目导航入口校验项目存在后再激活面板，不能依赖 `ProjectTree` 已挂载。

**布局、样式与主题**

- **#4** 亮度看 `data-resolved-appearance`；主题族用语义 token，族级形态只挂 `data-theme-region`。
- **#5** 未定义的 `var(--x)` / keyframe 静默失效；先确认 token 存在，尺寸贴 Geist 刻度。
- **#16** 面板内禁用 `vw/vh`；网格用 `minmax` 下限，窄屏面板保持 in-flow；窗口缩放只改变面板的可用宽度；可滚动弹窗链路都要 `min-height: 0`。
- **#17** 第三方组件通过它自己的变量换主题（覆盖所有 scheme），用真实 DOM 验证。
- **#24** 字号行高用成对的 `--fs-*` / `--lh-*`，图标用 `--icon-*`；不手写 px。
- **#38** `.messages` 只纵向滚动，不换行的渲染器自己 `overflow-x: auto`。
- **#48** 玻璃材质只用 tint + blur + edge + shadow；不 filter 材质层，不在 backdrop-filter 里引用 SVG。
- **#51** 共享默认样式用 `:where()` 零特异性，让变体可以覆盖。
- **#69** 侧栏菜单和遮罩 Portal 到 `body`。
- **#76** 行级键盘操作只处理行本身的事件，不拦截子按钮与复选框。
- **#80** 搜索结果替换文件浏览区，与下方预览并存；打开文件不退出搜索。
- **#90** 新增选择器前先查遗留同名规则；氛围层用显式元素贴工作区列定位，不用负层级伪元素、不外扩出可滚动溢出。
- **#95** 隐藏类（`.is-hidden`）的规则会被后置同专用度的作用域规则覆盖；作用域里重新声明基础 `display` 时，要在同区块后置补一条对应 `.is-hidden` 规则。
- **#96** 服务端已按字节判定的文本优先于前端按扩展名猜测（`.env.example` / `go.mod` / `Makefile` 等走 CodeViewer），未知扩展只在 `binary` / `oversized` 时才落到系统卡片；行号等非内容文本用 CSS `::before` 生成，不能作为可选中文本节点进入复制结果。
- **#97** `animation-fill-mode: both` 的 `translate` 入退场动画结束后仍保留 `translate: 0 0`（非 `none`），让面板成为 `position: fixed` 后代的包含块；面板内右键菜单/浮层必须 Portal 到 `body`，并检查实际 `getBoundingClientRect` 与点击坐标一致。

**复用与渲染**

- **#7** 复用 `ConversationRow`、`ChatInputArea`、共享 transcript renderer、`ConversationController`；共享组件不写项目 / 渠道分支。
- **#8** 分词、打分、token 估算要显式处理中文（`moryTokenize.ts`，CJK ≈ 1 token / 字）。
- **#28** 静态列表的 keyed each 用 index；CSP 每类资源都要放行 loopback；dotfile 没有扩展名；源码视图复用 `CodeViewer`。
- **#39** 持久化的 `[$skill](…/SKILL.md)` 引用在共享分类边界解析，回到同一渲染器。
- **#40** Mermaid 一律 `suppressErrorRendering: true`；第三方渲染器失败后检查外部宿主节点。
- **#45** `reicon-svelte` 只用子路径导入。
- **#87** 同一实体只能有一份列表投影与作用域词表；UI 不自行拼枚举，单条状态变更发单条增量写入。
- **#92** 定时任务的 `[EVENT:…]` 信封只属于运行侧；首页状态句、标题与对话消息先解析信封，再用人类标签与卡片呈现。

**桌面端与传输**

- **#18** 窗口拖拽先查 `core:window:allow-start-dragging` 授权，再查层级。
- **#25** WebView 源集中在 `csrf-trusted-origins.mjs`；先确认服务端自身 origin。
- **#44** 跨 WebView → 原生 → 服务的能力每层都要接受同一域；新增 scope 测原生 `upstream_url`。
- **#54** 桌面经 `tauriFetch` 调的 `/api/settings/...` 必须进 Tauri HTTP scope 白名单。
- **#74** 桌面组件禁止原生 `fetch`，一律走 `apps/desktop/src/lib/api.ts`。
- **#82** 桌面进程入口设 `NO_PROXY`（reqwest 不读 macOS 例外列表），端点发布为 `localhost`；字面量与域名规则都救不了已进代理的流量。
- 原生 capability、CSP、协议改动都需要 Rust 重建 + 重启 App，WebView 热更新不生效。

**Agent 运行时**

- **#12** 带外执行用 runner 同一套 helper 解析 cwd / 项目 / 模型；Host Bash 与 Broker 存储分离，按请求 ID 匹配。
- **#14** 取消靠意图标记判断；Stop 不清队列；预算守卫收尾而不是 abort；运行时纠正用 steer。
- **#19** 调用前写出的伪工具调用可安全重试一次；调用后的禁止重试，从最后一次成功结果修复。
- **#20** `@[file](path)` 由共享 Runtime 解析校验；"已修改"需要 write / edit 回执。
- **#33** 外层重试要重放已接受的 steer，不持久化成普通消息。
- **#37** 运行时自建的 assistant 消息带 `zeroAssistantUsage()`，进入上下文前统一规范化。
- **#41** 能力是否注册不能靠解读用户消息；MCP 控件与提示词同源于 `hasConfiguredMcpServers`。
- **#43** 审批等待是挂起 / 恢复：30s 握手后挂起释放租约；挂起必须终止循环；无人值守运行直接拒绝。
- **#60** 工具检查点不授权整步重放；不可幂等操作先核对外部状态或转人工。
- **#68** 编排容器（Codemode / subagent / mcpInvoke）不持有叶子操作的执行锁。
- **#70** 日志停在 `tool_start` + 固定超时 `fetch failed`，先查待审批请求，不是服务崩溃。
- **#71** 请求级覆盖值缺失时保持 `undefined`，不伪造默认值。
- **#72** 上下文预算守在最终 Provider 边界（含 system prompt 和工具 schema）；只裁剪送模副本。
- **#75** 父 Agent 失败重试只在失败后计数；空回复续写保留工具结果并禁用工具；子任务预算和超时作为失败工具结果交回。
- **#78** Chord `Context` 用官方派生 API 保留取消、遥测与值，不用对象展开复制。
- **#79** OpenCode 会话头依赖 Pi 的 `sessionId`；分别验证连接探测与后台请求的出站头。
- **#83** 版本是唤醒的 CAS 键：任何写版本的动作都要重排触发；实时检查点必须以执行 + 轮次为键，且交付后不得回写 `running`。
- **#94** 命令自身超时是已知终态，不是“结果未知”；准备阶段必须先于 intent。长时间命令用服务端后台进程监督 + 同会话续报，不用一次性 `runtimeTask` / watched event 文件；重启接管先核对 PID 身份，无法核对则不杀。
- **#85** 单次模型请求共用瞬时错误分类，按入口应用重试上限。传输重试保留工具回执。恢复轮询以任务终态、审批卡片和持久化活动为准。
- **#93** 父级生成的瞬时传输失败在输出前原位吸收（45s 窗口 + 指数退避 + 次数上限）；模型流量用专用 dispatcher 拉长连接超时，先量真实握手耗时再判断超时。
- **#102** MOMO 终态投递不等待在途进度/摘要写入：先 seal 并记录终态文本，迟到写入返回后修复为终态答案或短指针；摘要配置/权限变化立即 revalidate。
- **#103** MOMO 入站媒体不能只挂临时 workState：submit 进入独立 pendingMedia，排队补充合并 attachments/imageContents，steer 与澄清全链路传递，终态清理。
- **#104** 入口停止命令统一由 `isEntryStop` 识别，通知只由 `stopActiveRequest` 发一次，取消任务 outcome 映射为 `aborted`。
- **#105** 渠道投递 timings 分离业务重试耗时与 outbox 排队/尝试耗时；飞书 outbox 记录重试、慢排队与终态失败遥测。
- **#106** 路由分类候选按实际模型去重，默认文本模型与已配置决策模型相同时不重复尝试。
- **#110** 同一入口和目标的并发首次默认会话准备共用在途创建，回归检查实际会话存储。
- **#111** 插队匹配原运行 ID，模型返回和附件准备完成后分别核对任务状态与运行 ID。

**输入、工具与载荷**

- **#6** 渠道 ID 合法含 `@ : + %`；同一路径字符串在所有工具里含义一致；Skill 写到 cwd 外要同步路径守卫。
- **#26** 未知入站消息类型要有带日志的 default；工具先校验参数再产生副作用；图片识别走 `read(path, prompt)`。
- **#27** 外部载荷（MCP 结果等）受共享预算约束；单条超长消息做内容级截断；单行载荷用 `sliceToBytes`。
- **#84** 文件直读校验真实目标，不能只靠目录前缀和会话引用授权符号链接。
- **#89** 本地安装先校验真实来源与目标关系，拒绝安装根及祖先，已安装应用直接校验重载。
- **#31** 定向操作看目标 id 的结果，不看总数；显式重连不继承后台吞错。
- **#32** 飞书按钮两段式：先回处理中卡片，再按 `open_message_id` 更新结果，失败发文本回执。
- **#35** transcript 存在、未来上下文、会话搜索、记忆资格是四件事，所有投影都查共享保留策略。
- **#77** 同一记忆抽取流程的多种触发共用增量进度；分批游标只覆盖实际处理的连续范围。
- **#36** 文档导出读回校验后再改名；`delivery=text` 语义统一；离线传输必须 reject。
- **#42** 复制回调先核对每个自由变量；`tsc` 看新增错误。
- **#49** scratch 产物的 `relativePath` 从 `scratchBase` 计算（含日期段）。
- **#65** 列表预览先筛选、分页，再读当前页正文。
- **#66** 批量文件与运行历史查询先建一次映射；历史扫描异步读取，只投影返回记录。

**服务生命周期、所有权与持久化**

- **#11** settings round-trip 覆盖数据库和每个手写回读投影。
- **#15** 沙箱启用后任何失败都 fail closed，不回退到宿主执行。
- **#21** 存活探针走真实运行时；supervisor 不关闭自己的控制通道；第三方 Mini App / Pi 扩展保持独立进程。
- **#23** 存活即所有权：租约带 owner_id；检查卡住记录的每个分支都落到终态；展示状态从执行记录派生；写日志不能杀进程。
- **#30** 单实例归运行时（`ensureServiceOwnership()`）；`DATA_DIR` 隔离覆盖全树；一次性实例设 `MOLIBOT_DISABLE_EXTERNAL_CHANNELS=1`。
- **#34** `<dataDir>/runtime` 与 `tooling` 永不合并；不可变代际要有回收。
- **#46** 沙箱内连不上 localhost 先查 `allowLocalBinding`；判断服务在线用宿主机 `lsof`。
- **#55** 租约冲突（exit 73）是重新发现信号：收养兼容服务，不杀外部服务。
- **#58** 测试模式（`liveServicesDisabled()`）不启动 Durable worker 和后台补投。
- **#59** 恢复审核从真实 Room HTTP 入口验证。
- **#61** 租约维护独立于业务等待；回收不抢活跃 lease。
- **#62** 强制迁移按项隔离失败记录，异常数据先备份；完成状态持久化。
- **#63** 迁移完成后数据库归新运行时，不用旧映射推翻完成状态。
- **#73** 长任务的 HTTP 传输超时 ≥ 任务超时；固定约 300s `fetch failed` 先判 Undici 超时。

**构建与发布**

- **#22** 运行时模块按 glob 打包；诊断模块可选加载，不能成为启动依赖。
- **#50** 随包内容清单与发布脚本同源；缺失要告警。
- **#52** 构建不能在 adapter 原子发布前删除活动 `build/`。

**流程类**：#9 验证、#10 冷启动走查、#53 生效验收，见 [开发与验证指南](guides/development-workflow.md#测试与验证)。


## 1. Session-list leakage

(fixed 4+ times): any surface that lists conversations (sidebar, browser dialog, external `contexts/` projection, more-conversations dialog) MUST filter out automation sessions — `origin: "automation"`, current `t-*` or legacy `task-*` session keys, legacy `[EVENT:...]` first-message sessions — and keep only `purpose === "conversation"`. Do the filtering in the shared query layer (`src/lib/server/app/desktopConversations.ts` / `externalSessionsFromContexts.ts`), never per-channel or in UI.

## 2. Svelte 5 reactivity

(fixed 3+ times): a legacy `$:` derivation does NOT subscribe to runes `$state` from another module — it runs once and goes stale (symptom: blank on first open, works after a round-trip). New components use runes (`$props`/`$state`/`$derived`); legacy surfaces read live controller state only through its `view` store (`$conversationView` pattern). Never call a no-arg helper from a template and expect its internal state reads to be tracked — pass deps explicitly. Never trigger the same async load from both `onMount` and a `$:` block (they race on init). Corollary (fixed 2+ times, symptom: the composer advertises the global default model while the runtime uses the session's own): a `$:` reading a `toStore` projection re-runs on EVERY store tick because the projection returns a fresh object — gate such loads on the value actually changing (`if (x && x !== lastX)`), and never let a refresh handler reset per-session state (model/thinking selection) to a global default unconditionally. Guarded by `apps/desktop/src/chat-ui.test.mjs`. Corollary (2026-09-15, symptom: the project folder icon never switched to folder-open): a component variable derived via legacy `$:` and mounted as a dynamic component never swaps after mount — Svelte 5 compiles it to a mutable_source whose component mount keeps the first glyph while sibling bindings (aria-expanded, class) update fine, so the bug hides from markup checks. Icon/component picks that must change with props go through runes `$derived` in a `$props()` component. Guarded by the dynamic-component assertion in `apps/desktop/src/reactive-statement-guard.test.mjs`.

## 3. Stale async responses

(fixed 2+ times): list/transcript/detail fetches must carry a request generation plus owner IDs (projectId/sessionId) and be validated before mutating visible state; a late response must never replace the currently selected session. A generation guard governs shared visible state, not the value returned to the caller: an interactive operation that awaits its own refresh must consume that request's result directly, or a simultaneous background refresh can suppress the state write and make the caller observe a false empty list. Guarded by the Artifact turn-file refresh race assertion in `apps/desktop/src/chat-ui.test.mjs`.

## 4. Theme through the resolved appearance and family attributes

(whole-surface silent failure): Desktop stores brightness (`light` / `dark` / `system`) separately from the family (`macos` / `rose-pine` / `catppuccin` / `midnight`). `App.svelte` writes `data-appearance`, the actual `data-resolved-appearance` (`light` or `dark`), and `data-theme-family`; it no longer uses a single `data-theme` value. Rules that depend on real brightness must use `data-resolved-appearance`, while family tokens belong under the family + resolved-appearance combination. Style ordinary surfaces through semantic tokens (`--card-bg`, `--label-primary/secondary/tertiary`, `--separator`, `--chrome-border`, `--fill`, `--accent`, `--online`, `--danger`, `--warning`) so every combination follows automatically. Reach for a per-family declaration only for a value no shared token can express (e.g. `--agent-city-sky`, which every family pins to `var(--header-bg)`; `AgentStudioPane` reads the computed value off the document and hands it to the WebGL scene, so the shell and the canvas clear colour share one source and cannot leave a seam). When a family must change the *form* of the existing chrome (gradients, frames, section bars), it may only target the documented `data-theme-region` hooks (`window`, `header`, `sidebar`, `session-list`, `chat`, `composer`, `file-panel`) and must not change layout; no other per-component family selector is allowed (the Windows 98 bevel is the one separate exception). Both halves are enforced by the family-selector assertion in `apps/desktop/src/chat-ui.test.mjs`. Status tints use `color: var(--danger); background: color-mix(in srgb, var(--danger) 14%, transparent)`, never a baked light hex. Sidebar glass is a shared layering contract: normal paths keep the translucent `--sidebar-material-tint` and `--sidebar-material-filter`, while reduced transparency, increased contrast, and low-performance paths alone disable the filter; dark family tints become transparent under system-dark. Guarded by the token/appearance-family and sidebar-material assertions in `apps/desktop/src/chat-ui.test.mjs`.

## 5. CSS token drift

referencing an undefined `var(--token)` or keyframe fails silently (no error, just broken styling — e.g. `--shadow-card`, `animation: spin`). Desktop app uses Geist tokens per `DESIGN.md` (dark theme: `design.dark.md`); verify a token exists before using it, and snap sizes/spacing to the Geist scale (no 13.5px, no ad-hoc shadows outside the 3 elevation tiers).

## 6. Path validation vs. external IDs

external channel identifiers legitimately contain `@ : + %` (e.g. WeChat `...@im.wechat`). Don't tighten segment/path validation without covering these; conversely, never expose absolute host paths or secrets in ordinary WebView projections — return opaque IDs and replace/clear semantics for credentials. Provider API keys may be returned only after the user explicitly clicks reveal, through a no-store request; keep the temporary value separate from the edit draft and discard it on hide, provider/page switch, or disconnect. Guarded by `tests/ui/provider-key-reveal.spec.ts` (saved-key display, draft isolation, stale-response rejection, retry, and summary redaction). Corollary (fixed 2+ times): **one path string must mean one thing in every tool.** `bash` goes through a shell and expands `~`/`$HOME`; `resolveToolPath` used `path.resolve`, so the same `~/x` became `<scratch>/~/x` and failed with a "Path not found" pointing at a path that never existed. Equally, an allowed-roots list is a *product* decision, not a security default: `miniapp-creator` scaffolds into `<dataRoot>/miniapps/apps` and then asks the agent to edit the result, so a guard that omits that root makes the whole workflow read-only through `bash cat`. Whenever a Skill or scaffolder writes outside cwd/Workspace, check the guard in the same change. Guarded by the home-expansion and Mini-App-root assertions in `src/lib/server/agent/tools/path.test.ts`.

## 7. Reuse shared modules, no forked copies

session rows use `ConversationRow`, composers use `ChatInputArea`, completed messages use the shared transcript renderer, turn logic goes through `ConversationController` with a host adapter. Generic shared components must not contain project/channel conditionals — callers inject differences.

## 8. CJK handling

any tokenizer, relevance scorer, or token estimator must handle Chinese explicitly (whitespace splitting collapses CJK to one token; chars/4 under-counts CJK ~3-4x and silently disabled compaction). Use `package/mory/src/moryTokenize.ts` for keyword scoring; weight CJK chars ≈ 1 token when estimating.

## 9. Verification convention

已并入 `AGENTS.md`「测试与验证」：按改动类型执行直接相关的最低检查，全量回归由用户在整体验收时执行；验证结果写在交付说明里，不写进 `CHANGELOG.md`。

## 10. Cold-start smoke walk

(many shipped bugs were "first open blank / first click dead / reset after restart" — tests and builds passed): after UI/desktop changes, additionally exercise the real cold path — restart the service, first-open/first-click every affected pane, switch sessions, and recover from a service interruption — before claiming done.

## 11. Settings round-trip

(fixed 3+ times): every new/changed settings field needs a save → fresh store → load round-trip regression against a temporary database; narrow serialization silently resets fields on restart. The round trip does not end at the database: every hand-written *projection* on the way back — `providerItemToUpdateRequest()` rebuilding the inline editor draft from the saved record, a page's `loadAll()` mapping into its form, that page's own save serializer — must copy the new field too. Any one of them omitting it empties the control the instant the save succeeds, and the next save writes the loss back (issue #28, the model alias). Prefer spreading the source over enumerating fields; where enumeration is required, assert the new field in that projection's unit test.

## 12. Out-of-band execution must reuse the in-run context

an approved Host Bash command can execute from two places — inside the run (`bash.ts`, which holds the agent's real `ctx.cwd`) or from an approval handler after the run ended (`/api/chat` `_handleWebHostToolsCommand`, `baseRuntime`). The out-of-band callers must resolve cwd/project/model through the same helpers the runner uses (`resolveSessionWorkingDir`, `buildRunnerProjectContext`), never re-derive them; picking the chat scratch dir made a project session's `git push` fail with "not a git repository". Guarded by `src/lib/server/agent/hostBashExecContext.test.ts`. Shared approval storage does not imply shared execution ownership: `bash:*` requests belong to HostBashStore, and Broker request lookup/listing must exclude them. Match suspended Host Bash results by approval request ID, never by a command string with potentially different arguments. Guard this boundary with both stores on the same temporary database (`hostApprovalDispatch.test.ts`). Background continuation callbacks must honor `respond(..., false)` as progress and `replaceMessage` as replacement; persist one sourced answer plus structured activities. Clients must observe run state, never assistant-row count, to detect completion (`backgroundConversation.test.ts`, `approvalContinuation.test.ts`). Corollary: when the out-of-band path fails, it must still rewrite the suspended toolResult and resume — a failure that only exists in an HTTP response body reaches neither the user nor the agent, and reads as "the button did nothing".

## 13. Desktop settings invalidation

(fixed 3+ times): Settings and Chat share one WebView, so a successful Provider/Agent/Profile/model mutation must publish the shared same-document settings event; do not rely on `BroadcastChannel` for local cache freshness. A consumer that is connecting or already refreshing must retain one pending refresh and replay it after settlement instead of dropping the event. An event only reaches mounted consumers: mutually exclusive Settings sections cannot depend on hearing each other's save event, so a section that projects another section's mutable records must refresh on every entry instead of trusting an endpoint-keyed cache. Guard both the real save → Chat selector seam and Provider save → re-enter Models seam whenever a settings mutation changes model options.

首页轮询恢复也属于数据失效：一次失败后重新读到活动状态，必须立即刷新交接投影，不能继续等待正常的 30 秒节流，否则已恢复的服务仍显示旧内容并禁用审批或记忆确认。守卫：`tests/ui/agent-home.spec.ts` 的记忆审核用例模拟中断和恢复，要求不切换页面即可重新操作。

## 14. User cancellation is not an error, and Stop is not a queue reset

(Issue #24): an aborted request's rejection shape is transport-specific — Tauri's HTTP plugin throws a plain `Error("Request cancelled")`, `fetch` throws a `DOMException("AbortError")`, and the server may emit an SSE `error` frame before the client aborts at all. Decide "was this cancelled" from the *intent* flag plus the shared `apps/desktop/src/lib/chat/turnAbort.ts` helper, never from one error class. Equally, Stop ends the current turn only: it must not silently discard queued follow-ups (drain them once the aborted turn has unwound), and a running turn must always offer a way to inject a queued message (`/api/stream/steer` → shared `RunnerPool.steer`) rather than only wait. Guarded by `apps/desktop/src/lib/chat/turnAbort.test.ts`, `src/routes/api/stream/steer/server.test.ts`, and the queue/steer structural guard in `apps/desktop/src/chat-ui.test.mjs`. Second occurrence, same family (a run killed by the tool-failure budget), so four rules are now mandatory. (a) **A guard winds a turn down; it does not kill it.** `agent.abort()` on budget exhaustion killed the in-flight request, so the run ended on a transport string (`Request aborted`) and lost the answer that turn had already produced. Withdraw the tool list and hand the model a runtime notice instead — the tool-*call* budget always did this and the two paths are now one. (b) **An abort message is a symptom; report the cause.** Whatever ended the run must own `errorMessage`, and the user-facing sentence must be written for a person (the budget's `exceededReason` is an instruction addressed to the model). (c) **Status is never content.** `conversationProjection` collapses tool-loop progress; using `content || errorMessage` per entry let a trailing content-less aborted entry overwrite the real reply. The error may stand in as the body only when the turn produced no text at all, and the transcript renders it as a separate note. (d) **One user turn has one answer container, and a corrective control is steering.** Multiple textual terminal assistants in one run must all remain visible inside that answer in emission order; non-terminal progress cannot overwrite them or manufacture another answer row. Runtime-authored corrections raised during tools use `steer`, not `followUp`, or they can arrive after completion and manufacture a redundant closing reply. Guarded by `src/lib/server/agent/core/runtimeBudget.test.ts`, the multi-terminal and aborted-turn cases in `src/lib/server/app/conversationProjection.test.ts`, the Runner notice-queue contract in `src/lib/server/agent/core/runner.test.ts`, and the interrupted-turn structural guard in `apps/desktop/src/chat-ui.test.mjs`.

## 15. Enabled sandbox must fail closed

unsupported platforms, missing dependencies, and provider initialization errors must never return the original Bash command or inherit the host environment. The shared Agent/Subagent sandbox boundary either produces a sandboxed command or a structured blocked result. Host execution is legal only after explicit sandbox disable or through the Host Bash approval path. Persisted legacy `warn-disable` values must normalize to `block`; guard provider-unavailable execution and settings round-trip behavior with machine tests.

## 16. A resizable column is not the viewport, and a flexible track needs a floor

(one root cause, three shipped symptoms: header title overlapping the action buttons, composer controls spilling past the pane edge, transcript crushed to a sliver when the file panel opened). Two rules: (a) inside any pane whose width is set by a sibling panel — Chat's transcript column, Project Chat, the file panel — never size with `vw`/`vh`. `max-width: 46vw` on the header title and `clamp(20px, 5vw, 56px)` gutters on `.messages`/`.composer-wrap` kept their full-window value after the file panel narrowed the column. Use column-relative `%` (padding and max-width percentages resolve against the containing block) and let flex do the truncating: the title block takes the slack (`flex: 1 1 auto`, `min-width: 0`) while the action row keeps its natural width. (b) a multi-panel grid needs `minmax(floor, preferred)` on the *panels* and `minmax(--chat-min-w, 1fr)` on the content, so the panels give width back first; when the floors stop fitting, drop the SIDEBAR and keep every remaining panel **in flow**. Never resolve a narrow layout by making a panel `position: fixed` over the content: the overlay needs a `z-index`, that `z-index` makes the panel a stacking context, and the panel's own head (`z-index: 31`, deliberately above the `z-index: 30` window drag mask) gets trapped under the mask — its close/refresh buttons go dead with nothing in the console — while the content pane's action row, still laid out full-width underneath, paints straight through the panel. Any absolutely positioned resize handle is driven by the *stored* width, so the stored value must be clamped to the same budget or the handle drifts off the track edge it drags. Only one media tier may own a given `with-files` split; a second full re-declaration in a lower tier fought the first and left an empty panel track. (c) **A flex item's size can silently collapse to zero, and a flex chain breaks at the first item that won't shrink** (issue #28 & Memory advanced modal, recurring symptom): `container-type: inline-size` applies inline-size *containment*, which sizes the box as if it had no contents — on a content-sized flex item that is 0 width, and with `overflow: hidden` the control's text disappears with nothing in the console (this erased the composer's model name). Only make a query container out of a box whose inline size comes from outside its contents. Conversely, a scrollable modal body needs every ancestor between the `overflow: hidden` dialog and the body to pass the height budget down (`display: flex; flex-direction: column; min-height: 0`); one plain `<form>` wrapper or `.modal-body` without `min-height: 0` retains its automatic minimum content size, refuses to shrink, and the body silently never scrolls (Project settings and Memory advanced modal clipped their tails). In WebKit (macOS WKWebView), scroll containers must also be `display: flex; flex-direction: column; overflow-y: auto;` rather than `display: grid; align-content: start;` (which swallows mouse-wheel events), and dialogs must set an explicit `height: min(...)` budget. Enforced in the shared `.modal-body` rule with `flex: 1 1 auto; min-height: 0; overflow-y: auto;`. A list-owned editor must also portal explicitly to `body`; relying on an implicit portal target lets its placement regress back to the list's scroll position. Guarded by the floor / clamp / gutter / in-flow / single-tier assertions, the no-containment pill assertion, and the project-settings/editor-dialog/modal-body scroll and portal assertions in `apps/desktop/src/chat-ui.test.mjs`. Third variant of the family (task-session modal, 2026-09-12): a **flex-column modal body plus `margin: 0 auto`** on the row defeats `align-items: stretch`, so a `width: auto` row shrink-wraps to content and a scrollable `pre` (`min-width: 0`) inside it collapses into a one-character sliver — the assistant reply read as an empty bubble with a vertical line. Rows that must fill a flex-column transcript keep `width: 100%`; only rows that genuinely shrink-wrap (the user's own) may stay `auto`. Guarded by the task-session modal assertion in `apps/desktop/src/chat-ui.test.mjs`.

窗口缩放时，网格会先按新窗口宽度布局。再把窗口增量写回 Inspector 宽度并过渡网格列，会让聊天与文件区先移动再反弹。窗口宽度只参与计算可用空间，网格列即时布局。跨窄窗断点时，聊天宽度下限连续变化。守卫见 `tests/ui/project-file-search.spec.ts` 的逐帧宽度检查。

## 17. Theme a third-party widget through its own variables, and verify against its real markup

`diff2html` (and anything like it) ships a stylesheet with its own `--d2h-*` token set and multiple colour-scheme classes. Overriding a couple of its rules (`.d2h-ins`, `.d2h-del`) recolours only what you named and silently leaves the library's default palette on everything you didn't — hunk row, `d2h-change`, borders, gutter, stat chips — which is what reads as "half-restyled". Remap the library's variables instead, and cover *every* scheme set it defines (`--d2h-*` and `--d2h-dark-*`), since the renderer picks the class (diff2html defaults to `light` regardless of app theme). Equally important: a CSS probe written from hand-authored markup proves nothing about the cascade — it omits the wrapper classes, ancestor selectors and competing rules the library actually emits. Reproduce the vendor's real DOM (or render through the library) before claiming a restyle works. Guarded by the `--d2h-*` remap assertions in `apps/desktop/src/chat-ui.test.mjs`.

## 18. Window drag is an ACL problem before it is a CSS problem

(fixed 2+ times, symptom: "the window only drags from its edges" / "the title bar is dead"): both drag paths — Tauri's built-in `data-tauri-drag-region` handler and `WindowDragMask`'s `startDragging()` — invoke `plugin:window|start_dragging`, and `core:window:default` does **not** grant it; the capability must list `core:window:allow-start-dragging` explicitly or every drag is denied at the IPC layer with no console output. Diagnose in that order: check `src-tauri/capabilities/default.json` first (a denied drag that still double-click-maximizes is the tell, since `allow-internal-toggle-maximize` *is* in the default set), and never let a `startDragging()` call swallow its rejection. Only then look at layering: the top 60px is a single `.window-drag-mask` (`z-index: 30`), and a container lifted above it so its buttons stay clickable (`.header-actions`: `flex: 1` + `z-index: 31`) turns its *empty* area into an invisible drag blocker — lift such a container with `pointer-events: none` on itself plus `pointer-events: auto` on its direct children. Note the built-in handler only fires when the element carrying a bare `data-tauri-drag-region` is the direct event target (use `deep` for a subtree), so the attribute on elements *underneath* the mask does nothing. Capability edits need a Rust rebuild, not a WebView reload. Guarded by the top-chrome drag test in `apps/desktop/src/chat-ui.test.mjs`. The shared window header inherits the parent grid tracks with `subgrid`; a second sidebar-width calculation diverges at responsive breakpoints. Keep the title flex basis at zero and secondary labels shrinkable so action buttons receive their width first. `chat-agent-header.spec.ts` measures actual alignment and button/text bounds across narrow widths, sidebar states and Inspector splits.

## 19. Tool syntax in prose is never an answer, on either side of the call

(fixed 2+ times, same root-cause class): weak models on an `@app` turn write the invocation as text. That habit produces two failures with opposite gates, and fixing only one leaves the other shipping. (a) *Before* the call — nothing ran, the reply reads like a success, the user's task was silently dropped. Retry once with an execution-only runtime instruction; the zero-tool gate (`!attemptExecutedTools`) is what makes that retry safe. (b) *After* the call — the work happened and the model closed by writing the call out again (`run tool miniapp__expense-tracker__add with amount is 20 ...`), so the user sees internal syntax and cannot tell whether anything was saved. Here retrying is forbidden: it would replay the side effect. Repair in place instead, by recovering the reply from the last successful Mini App tool result — those results are already written for a human reader, which is what lets the runtime fix this without knowing the app's domain. Detection must differ per side: after a real call, naming a tool can be legitimate, so require invocation-shaped text rather than a bare id mention. Corollary: any runtime instruction about the *shape* of a Mini App reply is shared by every installed app — never name one app's fields (amount/category/date) in it, or it silently misdirects the next app. Guarded by `src/lib/server/miniapps/toolCallIntent.test.ts` and the pseudo-call recovery / domain-agnostic-instruction structural guards in `src/lib/server/agent/core/runner.test.ts`.

## 20. A UI reference marker is not a filesystem path, and prose is not a mutation receipt

(second occurrence in the Project `@` feature): the composer may render a readable token such as `@[file](path)`, but the shared Runtime must parse it, validate it against the registered Project root, and hand tools only the canonical path value — never the leading `@`, display label, or raw Markdown. Preserve the display syntax in the transcript and keep the validated mapping transient. Equally, `git diff` written by a model proves nothing: claims that a file was created, edited, or saved require a successful machine-owned `write`/`edit` receipt from that run; a failed tool or empty real diff must remain a failure. Guarded by `src/lib/shared/projectFileReference.test.ts`, `src/lib/server/projects/fileReferences.test.ts`, and `src/lib/server/agent/core/runnerRetryState.test.ts`.

## 21. A liveness probe must exercise the real runtime, and a supervisor must never close its own control channel

(root cause of "service 503 behind a green light" + "crashed, had to restart the whole app" + "upgrade left `{workspace}/miniapps` uncreated"): (a) `/api/desktop/handshake` and `/health` are static literals — they answer 200 from a process whose `getRuntime()` throws on every request, and because `getRuntime()` caches nothing on failure the 503 is *permanent*. Any "is it alive" check the supervisor trusts must call a route that actually builds the runtime (`/api/desktop/health?deep=1`), gated behind a handshake capability so an older adopted build answering 404 is not read as unhealthy. (b) Adoption without version identity runs the *old* build's process after an upgrade, so none of the update's migrations or new directories run — compare the running version against the bundled `molibot-runtime.version` and replace on mismatch. (c) A guard *winds a run down; a supervisor must not give up*: returning after N failures drops the `Receiver`, and every later `request_restart`'s `let _ = send()` then fails silently — the "Restart service" button goes dead with nothing in any console. Report `Error` but keep retrying with capped backoff, and park on the channel (never return) after an unrecoverable setup failure. (d) Mini App / Pi 扩展必须保持进程故障域：第三方运行模块不得重新动态 `import()` 回服务进程；Mini App 维持每 App 子进程，Pi 扩展维持独立扩展进程，调用必须带 deadline、abort 与进程组清理。安装前校验也会执行扩展工厂，必须走相同的独立进程；不能只隔离正式工具执行。npm 及借用父目录依赖的 Git 子目录（包括 npm workspace）安装必须保留完整依赖布局；只移动 `node_modules/<包名>` 会在清理 staging 时丢掉提升到同级的依赖，校验必须覆盖移动后的正式发现入口。`install.test.ts` 用工厂 PID 与异常退出验证安装校验不在主进程运行。Pi 原生入口必须让首轮模型看到真实任务 schema 和已加载扩展目录；失败终止须同时阻止后续工具与模型请求，包括同批调用，不能只返回提示。原生图片须通过正式附件链路交付，不能把工具读取或文件路径当作发送完成；取消时须等待扩展 shutdown，清理报错不能写 completed。`runnerModels.integration.test.ts` 与原生终端、图片守卫覆盖这些边界。指定扩展的执行指令应在 Runner 绑定入口并保存到恢复上下文，不能仅靠模型偏好；选择不存在的 ID 要通过正常 Run 收尾路径报错，不能让预处理异常留下 busy 状态。图片观察缓存可淘汰旧帧，最终交付须另行选择；合法纯色图与目标可疑的截图分别判断。清理回调结束只确认回调，不作为操作系统共享释放的证据。LCU 主动停止要在 turnEnded／close 之前核验当前任务应用列表，并保留原始身份；停止或回合结束超时后，不能关闭重试所需连接，也不能用下一轮身份补发。回合结束请求仍在等待时，重试只能等待同一请求，不能重新生成 upstream turn。标准交互通过请求编号原子应答，过期、越界选项和重复回复均拒绝；`custom` 保留官方终端。`nativeTerminal.test.ts` 守卫无人客户端、断连与应答期限，不能用客户端在线推断有人应答；会话永久清除必须独立清理原生上下文，不依赖可能为空的 Agent Context 枚举，且必须先排除活动写入者。原生宿主模型目录必须从实际配置和凭据可用性构建，不能把官方完整目录当作可用列表；自定义模型按宿主 settings 解析并保留凭据于宿主，`configuredModels.test.ts` 与 Runner 本地 HTTP 回归锁住发现、切换和用量归属。原生 Provider 回调函数只绑定当前 callId，不写入 durable 工具参数；恢复缺少绑定时拒绝重发，守卫见 `ownedModelOperations.test.ts`。主进程 crash handler 只负责服务自身故障报告，不得再被当作第三方隔离方案。(e) Directory bootstrap is data-driven with per-dir try/catch; a test asserts every `*Dir` in `storagePaths` is in the bootstrap list. Guarded by the supervisor Rust suite (`should_replace_adopted`, health classification, backoff cap, `supports_deep_health`), `scripts/runtime/crash-report.test.mjs`, `src/lib/server/infra/db/storage.test.ts`, `src/lib/server/app/runtimeHealth.test.ts`, Mini App process-isolation tests, and Pi extension load tests.

**Mini App 安装链补充守卫（pitfall 21(d)）：**候选包的 `validate` / smoke / install 同样属于第三方进程故障域，不得通过测试 seam 把候选模块动态 `import()` 回服务进程。机器守卫必须从 Agent `miniAppManage` 入口注入 `process.exit()`；只测已安装 App Host 不算覆盖安装链。

## 22. A hand-written packaging manifest drifts from the import graph, and diagnostics must never be a boot dependency

(second occurrence: `bin/molibot-release.sh` first omitted `skills/`, then omitted `scripts/runtime/crash-report.mjs` + `file-logger.mjs`, which made v2.9.0 die at boot with `ERR_MODULE_NOT_FOUND` and restart-loop forever — issue #30). The release script copies runtime modules by **glob** (`scripts/runtime/*.mjs`, minus `*.test.mjs`), never file-by-file: adding a module next to `start-server.mjs` must not require remembering a second edit in a shell script no test exercises. Equally, a module whose only job is observability (crash reports, file logging) is loaded through `loadOptionalRuntimeModule()` and used with `?.` — a missing diagnostic degrades to one stderr line, it does not prevent the service from starting, because the supervisor's restart loop turns any startup-fatal error into a permanently dead app. Guarded by `scripts/runtime/release-bundle.test.mjs`, which resolves every relative `*.mjs` specifier reachable from `scripts/start-server.mjs` and asserts each one is inside the globbed directory.

## 23. Liveness is ownership, a lock is not a status, and a guard must never have a silent give-up branch

(root cause of "两个任务一直转圈，而且以后再也不执行了"): (a) **age is not evidence that something is alive.** `recoverStaleRunning` reclaimed only leases older than their timeout, but after a restart *no* `running` lease can still have an in-process owner — a crash inside the timeout window (38s into a 10min budget, in production) left it `running` forever, which pinned the UI *and* made `hasActiveForTask` suppress every future run of that task. Leases carry an `owner_id`; anything owned by another process identity is reclaimed as `interrupted`. (b) **a recovery must not count the thing it is recovering** — `hasActiveForTask` saw the very `retry_wait` lease being taken over and skipped it as `task_already_running`, so pass `excludeLeaseId`; equally a guard keyed on runId (`releasePeriodicRunLock`) rejects the recovery path by construction, because the file holds the *crashed* attempt's runId while the caller carries a fresh one — key on the slot. (c) **every branch that inspects a stuck record must leave it in a terminal state.** `resumeRecoveredLease` returned `false` when the latest lease was a `skipped` bookkeeping row, repairing nothing; a `skipped` row records that a *dispatch* was declined, never the fate of an attempt, so outcome lookups must exclude it and no path may quietly do nothing. (d) **a run *lock* cannot report a result**: a periodic event file's `status` is written back to `pending` on success and left at `running` after a crash, so any UI reading it shows finished and dead tasks identically. Derive the displayed state once, in the shared projection (`resolveDesktopTaskStatus`), from the execution record; "running" means an active lease, not a file field. (e) **automatic replay of a side-effecting task needs a time bound** — catch up only within a window, otherwise report the interruption and wait for the next slot. (f) **writing a log line must never be able to end the process**: a closed supervisor stdout makes `console.log` throw `EPIPE` synchronously, and a fire-and-forget render promise (`void flushQueuedRender()`) turns one network blip into an unhandled rejection — both killed a healthy runtime mid-run. Guarded by `src/lib/server/agent/eventsLeaseStore.test.ts`, `src/lib/server/agent/events.test.ts`, `src/lib/server/app/desktopTasks.test.ts`, `scripts/runtime/crash-report.test.mjs`, and the liveness/single-surface assertions in `apps/desktop/src/chat-ui.test.mjs`.

## 24. A design system that exists only in a doc is not a system, and an inline pill's two axes have different budgets

(root cause of "字体不和谐，同一个区域有的大有的小，说不出哪里不好"): (a) **a rule that says "use the tokens" needs the tokens to exist.** DESIGN.md §Typography defines a full type scale and says in as many words to apply it instead of hand-setting sizes — but `styles.css` never declared a single size or line-height variable (it had them for radii, durations, tracking and every colour), so 583 hand-written `font-size: Npx` drifted into 17 sizes and 21 line-heights with no error anywhere. Type is now `--fs-*`/`--lh-*` declared in **pairs**; setting a size without its line-height is how a rank drifts back apart. (b) **an icon size is not a text size.** Phosphor renders glyphs at `font-size`, so 51 icon rules sat inside the text scale and "13px" meant two unrelated things — icons live in `--icon-xs/sm/md/lg`. (c) **one number doing two semantic jobs is the drift.** 12px was both `label` (the model selector) and `meta` (the transcript divider), which is what makes same-rank neighbours look randomly sized; Chat carries exactly three text ranks (body 14/22, label 13/18, meta 11/16) and 12px is gone from it. The tell that a surface never had a scale: the session title was 11px while its own subtitle was 12px. (d) **an element that sets no font-size is not neutral** — with nothing declaring a document size it inherits the UA's 16px, a rank the design does not contain; anchor the surface root on a real rank. (e) **the composer pill is an overlay mirroring the textarea character for character, so no inset may change the advance — but vertical and horizontal are not symmetric.** An inline box's vertical padding never enters the line box (CSS 2.1 §10.6.1), so it is free and needs no cancelling margin; the old rule spent 1px there and 5px horizontally, exactly backwards. Horizontal must be cancelled by an equal negative margin and the real budget is the inter-word space (3.8px at 14px) — 5px was painted *under the following glyph*, which reads as "no right padding" even though it is painting. Any change here is proven by measuring glyph-advance drift in a live render, never by eye. Guarded by the type-scale, no-raw-px, and pill two-axis assertions in `apps/desktop/src/chat-ui.test.mjs`.

## 25. The desktop WebView is never same-origin with the service, and there is more than one WebView origin

(fixed 2+ times, symptom: `Cross-site POST form submissions are forbidden` when sending an attachment): any `multipart/form-data` POST from the desktop app (`/api/chat` with files) is a cross-site form submission to SvelteKit's CSRF check. The first fix trusted only the origin in front of it at the time — `tauri://localhost`, the *packaged* custom protocol — leaving `pnpm desktop:dev`'s `http://127.0.0.1:1420` (the Tauri dev server in `apps/desktop/vite.config.ts`) rejected, so the identical failure shipped again in dev. Enumerate every WebView origin in one shared place (`scripts/runtime/csrf-trusted-origins.mjs`: packaged protocol, both host spellings of the dev port, `$TAURI_DEV_HOST`) and let `svelte.config.js` only wire it in; never add origins ad hoc at the call site. **Third occurrence, and the one the first two hid** (symptom: attachment upload fails from the plain Web UI, works in the packaged app): the server's idea of *its own* origin is also a scheme. `adapter-node`'s `get_origin` defaults the protocol to `https` when neither `ORIGIN` nor `PROTOCOL_HEADER` is set, so a service listening on plain HTTP computes `https://127.0.0.1:<port>` for itself and rejects `http://localhost:3000` — a legitimate *same-origin* request — as cross-site. Adding a trusted origin cannot fix this and would be the wrong instinct twice over: the origin was never untrusted, the server was wrong about itself. `start-server.mjs` declares the real origin through `resolveServiceOrigin()` (loopback binds only; never when the operator set `ORIGIN` or `PROTOCOL_HEADER`). Diagnose in this order: curl the endpoint with `-H "origin: <the real one>"` *and* with `tauri://localhost`; if the trusted origin passes and the real one fails, the problem is the server's self-origin, not the list. Do NOT try to gate the list on `NODE_ENV` — `svelte.config.js` is loaded by the `sveltekit()` plugin factory *before* Vite resolves the mode, so the flag is unreliable there; the loopback/`tauri://` origins are unforgeable by a remote page, so trusting them unconditionally keeps the web deployment's CSRF protection intact. The config only takes effect through a server build, so a dev repro needs a restart, not a WebView reload. Guarded by `scripts/runtime/csrf-trusted-origins.test.mjs` (in `npm run test:service-bootstrap`).

## 26. An unrecognized inbound message type must never become the user's text, and a tool must validate before it produces a side effect

(root cause of "配了图片解析模型，AI 却编造了图片内容，还乱调 skill、往群里发了张不相干的图"): (a) **a `switch` over platform message types needs a labelled, logged default.** Feishu `parseFeishuContent` handled `text`/`image`/`audio|media|video`/`file` and let everything else fall through to `String(payload.text ?? message.content)` — so a `post` (rich text = image + text, the normal way a person sends a picture with a question) turned into **the raw event JSON as the user's message**, with the `image_key` nested at `content[0][0]` never downloaded. (b) **a capability gated on a populated array fails silent when the array is empty for the wrong reason.** Intake must preserve every saved image as both an attachment and normalized `imageContents`; any "no image" branch needs the intake side to warn when it drops input on the floor. (c) **one message carries N attachments, not one.** A single-`fileKey` parse shape cannot represent a multi-image post; model it as `resources[]` from the start. And when a container type mixes element kinds (`post` holds `img`, `media` and `file`), never infer the resource kind from the *message* type — only the element's own tag is evidence. (d) **a side effect before validation is worse than a crash.** `imageGenerate` declared `prompt: Type.String()` but nothing enforced it at runtime; a model with no image reached for the only image-shaped tool, passed an object, `String()` produced the truthy `"[object Object]"`, and the tool generated an unrelated image and **auto-uploaded it into the user's chat**, which the model then described as if it were the user's picture. Validate every param the schema promises *before* the first irreversible step, and make the error tell the model what the tool actually does. Guarded by the post-parsing, JSON-leak, multi-image and unsupported-type cases in `src/lib/server/channels/feishu/message-intake.test.ts` and the non-string-prompt zero-side-effect case in `src/lib/server/agent/imageGenerate/imageGenerateTool.test.ts`. **Second occurrence, Web/desktop intake** (symptom: 上传截图后模型说「没有 OCR 工具」): (e) **`File.type` is not evidence.** Classify through the shared `resolveWebInboundFileMeta()` (declared MIME, else extension) and derive image content from the saved attachment through `imageContentFromSavedAttachment()`, the same boundary used by Channel intakes. (f) **image recognition is a repeatable file read, not an intake transform or a second public tool.** Preserve original images. A vision-capable active model receives them natively; a text-only model uses `read(path, prompt)`, which invokes the ordered image-recognition engines and may be called repeatedly with different prompts. Channel code must never select providers, call recognition APIs, or splice one-time recognition text into the user message. Guarded by `runnerInputEnricher.test.ts`, `read.test.ts`, `imageRecognition.test.ts`, Channel attachment tests, and the image-read instruction guard in `runner.test.ts`.

## 27. A third-party payload's size is not the third party's decision, and compaction cannot shrink what it must keep

(root cause of a provider 400 reporting ~2.88M tokens of input against a 1M-token endpoint — ~11 MB arriving in ONE tool step, not gradual growth): (a) **every path that puts foreign bytes into the context needs the shared budget.** `read` and `bash` truncate to `DEFAULT_MAX_BYTES`/`DEFAULT_MAX_LINES` and spill the rest to disk, but MCP results were inlined verbatim — `item.text`, `resource.text` and `structuredContent` (pretty-printed, so *larger* than the wire payload). An MCP server is code we do not control; the cap goes on our side of the boundary (`capMcpToolContent`), shared across *all* text parts of one result so splitting a payload into 50 parts is bounded exactly like one blob, and image parts pass through (dropping them silently kills a vision turn). (b) **compaction always keeps the newest message, so a single oversized message is unrecoverable without content-level truncation.** `findFirstKeptIndex` seeds the kept slice with the last message unconditionally — it must, or a `toolCall`/`toolResult` pair is severed — so when one message exceeds the whole window, every compaction returns `changed: false` or stays oversized, the post-overflow retry gives up, and the session is *permanently* dead: the message is inherited by every later turn. `capOversizedMessages` rewrites it, and because `appendCompaction` persists the compacted list, the blob leaves the live context for good. Never truncate a `toolCall` block's arguments (the matching `toolResult` is validated against them) or an image block. (c) **`truncateHead`/`truncateTail` never split a line, so a one-line payload truncates to nothing at all** — minified JSON is exactly this shape, and the failure is silent: the model gets an empty result and hallucinates around it. Any cap over foreign text needs the byte-safe `sliceToBytes` fallback (step back over UTF-8 continuation bytes, or a cut character decodes to U+FFFD). (d) **a token budget converted to bytes must hold for CJK**: 2 bytes/token stays under the estimator's real cost for both a 3-byte Han character (1 token) and ASCII (4 chars/token) — see pitfall 8. (e) diagnose in this order, because the two look identical from the error: compare the reported input size against *one turn's* worth of content first; gradual growth is a threshold/`contextWindow` problem, a step change is an uncapped tool result. Note the model's `contextWindow` being unset falls back to `compaction.defaultContextWindow` (200k), and setting it to a routed gateway's *advertised* 1M makes the threshold 750k. Guarded by the oversized-single-message / no-history / tool-call-untouched / CJK-budget cases in `src/lib/server/agent/session/compaction.test.ts` and the shared-budget / single-line / image-survival / spill round-trip cases in `src/lib/server/agent/tools/mcp.test.ts`.

## 28. A keyed `{#each}` is a uniqueness assertion, a CSP directive is per-resource-type, and a dotfile is not its own extension

(root cause of the four Artifact Panel preview bugs in issue #31 - CSV blank, images blank, `.gitignore` a system card, Markdown source without line numbers): (a) **Svelte 5 throws `each_key_duplicate` in production, not only dev.** `CsvTable` keyed its rows by `row.join("\0")`, its cells by `cell`, and its headers by `header` - so a row of `yes,yes,yes,yes`, two identical rows, or a repeated column name threw during render and left the tab blank. A key is a claim that the value is unique across the iterable; for a static list (CSV, JSON tree, log lines) the only guaranteed-unique key is the index, and index keys are safe there because appending adds new indices and a reload updates each index in place. Reserve value/compound keys for lists that reorder. The dev-mode warning is not the prod failure: `svelte/src/internal/client/errors.js`'s `else` branch throws unconditionally. (b) **`<img src>` and `<video src>` answer to different CSP directives, and `tauriFetch` answers to neither.** `fetchFromDesktop` uses the Tauri HTTP plugin (Rust-level, allow-listed in `capabilities/default.json`), so JSON/blob fetches reach the service; but `<img src={httpServiceUrl}>` is a WebView resource load governed by `app.security.csp`'s `img-src`. `media-src` had `http://127.0.0.1:*` so video/audio streamed, `img-src` did not so images were blocked - and only images were reported broken. When the service streams a resource type over loopback, every CSP directive that governs that element (`img-src`, `media-src`, `frame-src`, `connect-src`) must list the loopback origin, or the silent asymmetry reads as "video works, images don't". The CSP is baked into the Tauri build, so a CSP fix needs a Rust rebuild, not a WebView reload (pitfall 18). (c) **`extensionOf(".gitignore")` returns `.gitignore`, not `""`.** `lastIndexOf(".")` finds the leading dot, so a dotfile with no real extension is treated as having the whole filename as its extension, matches no set, and `classifyFilePreview` returns `"binary"` -> `matchViewer` routes to `"system"` -> the panel shows a system-open card instead of the file (the server already read it as text via `detectTextEncoding`; the bug is purely client-side classification). Maintain an explicit `TEXT_DOTFILES` set (`.gitignore`/`.gitattributes`/`.dockerignore`/`.editorconfig`/`.npmrc`/...) rather than a heuristic - `.DS_Store` is a dotfile too and must stay binary. (d) **a "source view" that diverges from the code viewer is a consistency bug, not a styling choice.** Markdown/CSV/SVG each had a bespoke bare `<pre>` for their source/raw view with no line numbers; reusing the shared `CodeViewer` is the only way to keep them aligned with every other text file as the viewer gains features (find, wrap, load-more). Guarded by the CsvTable index-key / no-raw-NUL / source-view-CodeViewer / `name`-prop / CSP `img-src` loopback assertions in `apps/desktop/src/chat-ui.test.mjs`, `.gitignore` -> `code` in `apps/desktop/src/lib/artifacts/viewerRegistry.test.ts`, and the dotfile cases in `src/lib/shared/filePreview.test.ts`.

## 29. A context reset may only clear what belongs to the context, and one concept may have only one host branch

(root cause of "打开小程序后切换 Session 小程序没了 / 会话里切到文件面板是空的" — two symptoms, one seam): (a) **`connect()`-style resets are scoped, not total.** `ArtifactTabsStore.connect()` cleared every tab whenever endpoint/project/profile/session changed, which destroyed a running Mini App's iframe along with the file tabs that genuinely belonged to the old session. Before clearing on a context change, ask of each piece of state whether the context *owns* it; a workspace-like surface (a Mini App, a scratch draft, a pinned panel) outlives the conversation it was opened beside. Keep the `{#each}` key stable when carrying such state over, or the DOM — and an iframe's document — is torn down anyway. (b) **two mutually exclusive host branches for the same concept guarantee one of them is unreachable.** The session artifact list lived in a `ChatView` aside rendered *instead of* the Artifact Panel (`sessionFilesAsideVisible = … && !inspector?.miniApp`), so opening a Mini App made the list unreachable and the panel's own Files side was empty by construction — the empty state read as a rendering bug when it was a routing one. A surface belongs inside the component that owns its slot (pitfall 7); if a host has to choose between two components for one slot, the second is a fork. (c) **conversation ownership and artifact ownership are separate axes.** A Project conversation may produce a Session-owned scratch file; opening it must preserve the selected artifact's `scope` while project/profile/session identities continue to come from the live pane. Re-deriving file scope from `projectPaneActive` routes generated images back through the Project tree and makes their Session viewer unreachable. Visibility and the selected artifact scope must agree; only live identities should be refreshed. (d) a hard-coded identity in a shared loader (`listDesktopSessionFiles(endpoint, "personal", …)`) returns an *empty list with no error* for anything owned by another profile — indistinguishable from "no files". Take the identity from the host. (e) **a generated Session file can have two valid identities.** `imageGenerate` reports a scratch path such as `mono_color_poster.png`, while automatic upload persists an attachment path such as `attachments/<timestamp>_mono_color_poster.png` plus the authorized `fileId`. Reconcile the receipt with its attachment before filename de-duplication; discarding the attachment without copying its locator leaves a visible row that can never open. Guarded by the exact generated-image fixture in `apps/desktop/src/lib/chat/turnFiles.test.ts` and the `connect()` keeps-Mini-Apps / mode-preservation, Session artifact-list surface, Project-hosted Session artifact scope, single-inspector and collapse-selector assertions in `apps/desktop/src/chat-ui.test.mjs`.

## 30. A lease held by the launcher is not single-instance, and an isolation variable that only covers part of the tree isolates nothing

(root cause of "微信里一个问题收到 5 条回复，而且这些 Session 我在 App 里根本找不到"): five `node build/index.js` processes left over from smoke and upgrade-probe runs long-polled the production WeChat bot for twelve days — no listening port, no lease, no UI trace, visible only in `ps`. (a) **ownership belongs to the runtime, not the wrapper.** `acquireServiceLease()` lived only in `scripts/start-server.mjs`, so a process started one level below it skipped the lease, the signal handlers and the forced `process.exit(0)` all at once; its long-poll loop then kept the event loop alive forever. Assert ownership where the side effect starts (`ensureServiceOwnership()` in `applyChannelPlugins`), adopt the launcher's lease when its published `MOLIBOT_SERVICE_OWNER_ID` matches the lock, and fail closed on conflict *and* on a lock that cannot be read — an unevaluable lock is not evidence of ownership. Gate every channel through one shared list-instances call with the exemption declared by the plugin (`requiresServiceOwnership`, defaulting to required so a third-party channel cannot opt out by omission), and drive teardown by returning an empty instance list into the existing reconcile loop rather than writing a second shutdown path (pitfall 7). Acquiring once is not enough: a 30s watchdog re-reads the lock, because a `/tmp` data dir swept by the OS or a takeover silently revokes it. Same family as pitfall 23 — liveness is ownership. (b) **`DATA_DIR` isolation is a claim about the whole tree, and `dotenv` erases the layer that would falsify it.** `DB_DIR` resolved independently of `DATA_DIR`, and the repo `.env` pinned it to `~/.molibot/db`; `dotenv` merges that into `process.env` before anything resolves a path, so `DATA_DIR=/tmp/smoke` sent sessions and workspaces to `/tmp` while `settings.sqlite` — and the live bot token in it — was opened **read-write** on the owner's real data directory. The three configuration layers are not interchangeable: OS env (explicit), cwd `.env` (repository-wide, says nothing about this run), `<dataDir>/.env` (in scope by construction). An override present only in the cwd layer is dropped when `DATA_DIR` comes from the OS layer, and a non-default `DATA_DIR` whose data still escapes it refuses to boot. Snapshot `Object.keys(process.env)` *before* `dotenv.config()` — after it, the layer is unrecoverable. **And the snapshot has to be taken in the process's *first* module, not merely in the module that uses it**: `env.ts` snapshotted correctly and was still wrong, because `scripts/start-server.mjs` had already merged the repository `.env` one level up (it must — it needs `DATA_DIR` and the port before it can take the lease). A launcher that merges an env layer owns the snapshot and hands it over (`MOLIBOT_OS_ENV_KEYS`); a malformed hand-off falls back to the local snapshot, never to an empty layer-0, which would look like "everything came from the repository" and silently drop the operator's real overrides. The tell that the layering is dead: a scoped `DATA_DIR` run *refuses to start* citing an override the caller never set. Guarded by the hand-off and source-order cases in `src/lib/server/app/dataDirScope.test.ts`. (c) **ownership is the wrong question for a deliberate throwaway run**: an eval or smoke instance seeded from a real data directory carries real bot tokens *and* legitimately owns its own temp directory, so the ownership gate correctly says yes. `MOLIBOT_DISABLE_EXTERNAL_CHANNELS=1` outranks ownership for every plugin that has not declared `requiresServiceOwnership: false`, and drives teardown through the existing reconcile loop. Any harness that copies settings must set it and *assert* it, never assume it. (c) **the tell that two instances are sharing one identity is a sequence number that is continuous across supposedly isolated stores**: `queueId` ran 1248→1266 straight through three different `DATA_DIR`s. Diagnose a duplicate-reply report by asking which store issued the ids before asking which process replied. Guarded by `src/lib/server/app/dataDirScope.test.ts` and `src/lib/server/app/serviceOwnership.test.ts` (in `npm run test:service-bootstrap`).

## 31. A targeted operation cannot be judged by an aggregate health count, and an explicit retry cannot inherit background error swallowing

(second MCP lifecycle failure after Issue #25, symptom: “MCP loaded/reconnected” but the requested server is still unavailable until restart): (a) `loadMcp` added server B to the Session selection, refreshed all selected servers, then treated `connectedCount > 0` as success — healthy server A masked failed target B. Any command naming an id must inspect the result for that exact id in the same workspace/scope; totals are display data, never mutation receipts. (b) Background reconcile is intentionally failure-tolerant so saving settings does not fail because an external service is down. Explicit Reconnect is different: after forcing a new client it must require the target state to be `connected` and propagate its already-redacted error. Do not reuse a swallowed background outcome as an operator-action success. Guarded by the explicit reconnect failure case in `src/lib/server/agent/tools/mcp.test.ts` and the multi-server target failure case in `src/lib/server/agent/tools/loadMcp.test.ts`.

## 32. An interactive callback return is an acknowledgement path, not a durable user-visible receipt

(third occurrence after Feishu Host Bash approval and memory review, symptom: Stop/Steer executed but the card appeared unchanged): returning a replacement card from a Feishu HTTP/WebSocket callback can complete the runtime action while the client never applies that visual replacement. Every state-changing Feishu button follows one two-phase delivery contract: return a button-free processing card within the callback window, execute the action exactly once, then update the original message by `open_message_id` to an explicit success/stale/failure card. If that update fails, send the same human-readable result as a text receipt. Log both HTTP and WebSocket callback arrival plus the final edit/fallback outcome so “callback absent”, “action failed”, and “receipt failed” are distinguishable. Guarded by the queued-control processing/update and update-fallback cases in `src/lib/server/channels/feishu/runtime.test.ts`.

## 33. A queue accepted by a nested runtime is not durable across an outer retry

(root cause of “Steer 回执成功，但最终回答没有响应插入消息”): pi Agent drains its steering queue into the failed attempt's transcript before a model call; MomRunner then rolls that transcript back on a whole-attempt retry, but the inner queue is already empty. The next attempt therefore silently loses an action that the shared runtime already acknowledged. Any externally accepted live control must have one outer-run-owned, runtime-only replay record: on rollback clear the inner queue first, then restore the accepted controls exactly once and in order; on run completion clear both. Never repair this by persisting the injected control as an ordinary Session message. Guarded by the three-attempt timeout/Steer regression in `src/lib/server/agent/core/runner.test.ts`.

## 34. `<dataDir>/runtime` and `<dataDir>/tooling` look like the same thing and must never be merged

(a prevented bug, recorded because the merge is an appealing tidy-up that will be proposed again): they are both "machine-generated, not user data", and every other property is opposite. `runtime/` is supervisor-owned, 0700, and replaced per version (`supervisor.rs`: *"Runtime generations are immutable"*); it holds `service.lock`, the state file the supervisor reads, crash reports, and **the running service's own code**. `tooling/` is the Agent's working directory — `wrapCommandWithVenv` puts it on the Agent's `PATH` and points `TMPDIR`, `PIP_CACHE_DIR` and `UV_CACHE_DIR` at it — so a Skill may create and delete anything inside it, and it must survive upgrades (a 900 MB venv is not re-installable per release). Nesting them puts the live service one `rm -rf "$TMPDIR/../.."` away from a Skill, in the opposite direction to pitfalls 6 and 15. Guarded by the disjoint-trees assertion in `src/lib/server/infra/db/storage.test.ts`. Two corollaries from the same clean-up: (a) **an immutable-generation scheme needs a reaper**, or it is just a leak with good comments — the supervisor kept every `desktop-runtime-<version>` ever extracted (a v2.6.3 tree on a v2.9.12 install); keep current + 1, because an adopted sidecar from the previous build may still lazy-load its chunks, and always delete marker-less `desktop-runtime-<uuid>` staging leftovers. (b) **isolation that is conditional on an env var is not the default behaviour**: `GOPATH`/`GOCACHE` were only redirected when `MOLIBOT_TOOLING_DIR` was set, so the default install let `go install` write into the owner's `~/go` — the one thing the directory exists to prevent.

## 35. Transcript existence, future context, conversation search, and memory eligibility are four different facts

(second occurrence after namespace isolation, symptom: “不要记住/仅本轮”的内容换 Session 后仍被 `conversation_search` 找回): never infer one from another and never implement privacy wording as a prompt-only instruction. Persist one shared turn-retention policy on both UI metadata and Agent entries, and make every projection consult it: context rebuild, incremental/reconciled search, automatic flush, reflection, trace/skill extraction, and explicit memory writes. Stronger privacy implies weaker restrictions (`turn_only` ⇒ no future context/search/memory; `not_searchable` ⇒ no search/memory), while delete remains a target-specific operation with tombstones. Durable personal facts default to `owner:` (or `project:`), not the channel-shaped `chat:` namespace. Guarded by `retentionPolicy.test.ts`, `session.test.ts`, `store.test.ts`, `reflection.test.ts`, `memory.test.ts`, and `moryCore.plan.test.ts`.

## 36. A file write is not a document-delivery receipt, and an explicit delivery mode cannot change meaning by task type or channel

(root cause of two P1 acceptance failures): (a) DOCX/XLSX/PDF generation may only report success after reading the bytes back from disk with an independent parser and checking requested text, sheet names, and typed cells; write to a sibling temporary file and rename only after verification, so a corrupt artifact never replaces the destination or reaches the channel. (b) `delivery=text` means direct notification for one-shot, periodic, and manual triggers alike. Do not repeat type-specific conditions in Channels; the decision belongs to the shared event layer. (c) a missing/offline transport must reject so the execution lease records failure—returning from a no-bot branch silently converts “not sent” into `completed`. (d) short-missed one-shots use the stable trigger slot and catch-up window; completed file/lease state must suppress a second send. Guarded by `documentExport.test.ts`, `events.test.ts`, and the Telegram/Feishu offline cases.

## 37. A message we author into the Agent Context must satisfy the provider SDK's contract, not just ours

(root cause of "所有模型都报 `Cannot read properties of undefined (reading 'totalTokens')`"): the failure looks exactly like a provider outage — every candidate in the fallback chain fails instantly with the same `type=request_error`, across different providers and base URLs — but **no HTTP request is ever sent**. pi-ai sizes each request on a path shared by every API (`buildBaseOptions` → `clampMaxTokensToContext` → `estimateContextTokens` → `calculateContextTokens(assistant.usage)`) and dereferences `usage.totalTokens` with no null guard; pi-agent-core's copy of the *same function* does guard, so the discrepancy is invisible in review. `appendDirectEventContextMessage` persists a `delivery=text` automation (a fired reminder) as an assistant message that never came from a provider, so it had no `usage` — and because that message is re-read on every later turn, the Session is **permanently** dead, not just that turn (same shape as pitfall 27(b)). Three rules: (a) any runtime-authored assistant message carries `zeroAssistantUsage()`; (b) fixing the write site is not enough — history already on disk cannot heal itself, so `prepareMessagesForModelContext` (the single funnel into `agent.state.messages`) normalizes on the way in; (c) a guard for a vendor contract must exercise the **vendor module**, not a local re-implementation of its logic — the test imports `@earendil-works/pi-ai/api/simple-options` and asserts both the throw on the unrepaired message and the number on the prepared one, so a pi bump that changes the contract fails in the suite. Diagnose in this order: identical failures across unrelated providers with zero latency and no `serviceExit` means the throw is on our side of the dispatch boundary, not the network (contrast pitfall: a fixed ~300s `fetch failed` is an Undici transport timeout). Guarded by the pi-ai seam and normalization cases in `src/lib/server/agent/core/runnerHelpers.test.ts` and the persisted-usage assertion in `src/lib/server/channels/shared/directEventPersistence.test.ts`.

## 38. A transcript is not the horizontal-scroll owner for its children

(second message-width failure in the pitfall 16 family): `max-width: 100%` on tables and code is insufficient when one later renderer (for example KaTeX's non-wrapping display box) exposes a larger intrinsic width and `.messages` still uses `overflow: auto`; the entire Chat pane then gains a horizontal scrollbar even though the 720px message row itself looks bounded. Keep `.messages` vertical-only, carry `min-width: 0` through every message flex/grid item, wrap prose/paths/inline code, and give each intentionally non-wrapping renderer its own `max-width: 100%; overflow-x: auto`. Guarded by the shared long-message/content-owner assertions in `apps/desktop/src/chat-ui.test.mjs` and a browser measurement that compares transcript `clientWidth` with `scrollWidth`.

## 39. A persisted semantic reference must re-enter the same renderer as its input token

(second Skill-transcript regression after the full-SKILL.md leak): the Runtime intentionally rewrites `/skill-name` to `[$skill-name](.../SKILL.md)` so the Agent receives an authoritative file without inline Skill contents, but the transcript classifier recognized only the original slash token. The semantic reference then fell through to ordinary Markdown, exposed a local path, and could widen the message. Parse the canonical persisted form at the shared invocation-classification boundary, consume the whole reference before rendering remaining prose, and never infer Skill meaning from arbitrary Markdown links. Guarded by `composerSuggestionCatalog.test.ts` plus the transcript `consumedLength` structural assertion.

## 40. Catching a renderer error does not prove the renderer left the DOM unchanged

(Issue #32, symptom: clicking an answer outline near a malformed Mermaid diagram displaced the whole Desktop window until restart): Mermaid 11.16.1 renders through a temporary direct child of `document.body`; with its default error rendering, a parse failure replaces that child with a 2412×512 syntax-error SVG and throws before cleanup. Molibot's `catch` correctly showed a local source fallback and still left the foreign body child alive, so the visible failure state and the layout side effect disagreed. Every Mermaid entry point must set `suppressErrorRendering: true` and let Molibot own the user-facing fallback. For any third-party renderer that stages work outside the supplied component, the regression loop must inspect the external host before and after failure, not only assert what the component renders. Guarded across every Svelte Mermaid importer in `apps/desktop/src/chat-ui.test.mjs` and by a real-browser body-height/node probe.

## 41. Capability availability must never be gated on interpreting the user's message

(Session `s-20260817-ztfk`, symptom: 「使用 open-connector 查询…」点名了启用的 MCP server，prompt 的 `<mcp-access>` 也教模型用 `loadMcp`，但注册门控 `hasExplicitMcpInvocation` 只认字面 "mcp" token，工具从未注册，模型 `toolSearch` 落空后误报「环境缺 MCP 支持」): deciding whether a tool *exists* by guessing intent from natural language puts a fragile NLU matcher between what the prompt advertises and what the registry provides - two vocabularies that can never stay aligned, and the failure mode is "user explicitly asked, model physically cannot" (a correctness failure), not "model did something unnecessary" (a cost failure). The fix is not a bigger vocabulary (the first patch added server ids/names - same family): delete the gate. `loadMcp`/`mcpInvoke` and the `<mcp-access>` prompt section now derive from ONE predicate, `hasConfiguredMcpServers(settings)` (`src/lib/server/settings/openConnector.ts`) - configured servers (enabled or disabled) ⟹ controls always registered; zero configured ⟹ neither side appears. Whether to actually *load* a server is the model's call via `loadMcp`; prompt wording about when to bother is cost advice only, never the sole thing standing between availability and absence. Same family as pitfalls 25/31: two surfaces describing one capability must read from one source. Guarded by the prompt⟺registration invariant test (enabled/disabled/zero fixtures) plus the structural assertion in `src/lib/server/agent/prompts/prompt.test.ts` that `runner.ts` gates on `hasConfiguredMcpServers(settings)` and never references `hasExplicitMcpInvocation`.

## 42. A short-circuited `&&` chain hides an undefined name until the rare branch runs, and a noisy tsc baseline hides the error that would have caught it

(symptom: 微信里触发模型降级后只收到 "Internal error."，真实回复被吞；session 与 run-detail 都显示成功): weixin/qq `processEvent` 的 `onRunComplete` 闭包里写了未定义的 `scopeId`，但它在 `stopReason === "stop" && threadEventCount > 0 && runId &&` 之后才求值--`threadEventCount > 0` 目前唯一的来源是模型降级通知走 `respondInThread`，所以 ReferenceError 只在降级 run 的收尾抛出：runner 已正常返回、回答已生成并落盘，异常却在 channel 收尾阶段冒泡，触发 InboundTaskCoordinator 的兜底 catch 给用户补发 "Internal error."，缓冲区里的真实回复从未发出。两条教训：(a) 短路链后面的标识符、闭包里捕获的环境名，只有真实跑到那条分支才会炸--「平时能跑」对这类 bug 零证明力；跨渠道复制粘贴一段回调时，先确认每个自由变量在新作用域里真的存在（feishu/telegram 同款代码各自定义了 `scopeId`，只有 weixin/qq 漏了）。(b) `tsc` 全量其实一直在报这两个 `TS2304: Cannot find name 'scopeId'`，但项目存量 400+ tsc 噪音把新错误淹没了--触碰文件的 tsc 检查必须看「新增」错误而不是总错误数，长期目标应是清零存量噪音。修复模式：把这类「谓词 + 上下文」的回调抽成共享 helper，让 scope 作为必填参数传入（`createRunArchiveNoticeOnComplete()`，`channels/shared/runArchiveNotice.ts`），类型与单测在构造时就锁死该分支。Guarded by `src/lib/server/channels/shared/runArchiveNotice.test.ts`（降级形态 + 四个反例）。

## 43. Approval wait is a suspend/resume lifecycle, never an inline timeout budget

(Session `s-20260818-vtjv`, symptom: 「已审批通过但仍卡在 Waiting for user approval: Aggregated approval request for mcp:OpenConnector...」): (a) **`waitForDecision` blocking inline counts against enclosing tool timeouts.** When `mcpInvoke` wraps an inner MCP tool, waiting 5 minutes inline for an approval card swallowed the outer 300s tool budget; the run was killed by timeout while the card remained `pending`. An approval arriving afterwards was resolved into the DB but had no active consumer to wake up. Tool approval waiting uses a short handshake window (`BROKER_APPROVAL_INLINE_WINDOW_MS = 30s`): within the window approval proceeds inline; past it the run terminates cleanly with `waiting_for_approval` and releases its lease/connection. The out-of-band resolve (Web `/hosttools`, Desktop `resolve_approval`, Channel `/approve`) rewrites the suspended `toolResult` in the persisted transcript and resumes execution via `brokerApprovalResume.ts` - the user can take 10 minutes or 10 days. (b) **An aborted run must leave a terminal approval state.** If an in-flight wait is aborted by Stop/timeout, `expireRequest` marks the pending broker request `expired` so stale cards do not promise resurrection. (c) **Aggregated approval grants must match by capability, not batch fingerprint.** Debounce batches create an aggregate fingerprint `{fingerprints:[...]}` that never matches single future calls; `ApprovalBroker.resolveRequest` creates capability+actor+scope grants for non-write tools so session/persistent approvals actually unlock subsequent turns. Guarded by `toolRuntime.test.ts`, `approvalBroker.test.ts`, and `brokerApprovalResume.test.ts`. **Second occurrence of the family (issue #48, 2026-09-10) — three more mandatory rules.** (d) **A suspension must terminate the loop in every shape.** The Host Bash wait's timeout result omitted `terminate`, and in a mixed batch a sibling tool's normal result diluted the one suspension (`shouldTerminateToolBatch` is all-and), so the loop kept making model rounds and each round raised a fresh approval; every waiting result goes through `buildApprovalSuspensionResult` (`suspendedResult.ts`, shared window constant included) and the runner installs a before-tool barrier + `shouldStopAfterTurn` so nothing — steering included — starts while a wait is open. (e) **An empty finalText is not an empty response.** The attempt loop's rollback machinery read a suspended attempt as "empty" and re-prompted it (duplicate cards, run row never `waiting_for_approval`, resume dead on arrival); the runner now parks on `waiting_for_approval` with the attempt intact, gated by a run-scoped suspension flag tied to the persisted request id. (f) **A wait is accountable to a real request.** Subagent end events carry the child's `approvalRequestId`; rejections/expiries report their real status; broker pending lists expire on a shared TTL; a Stop expires the pending Host Bash request; the Web/Desktop handler claims execution atomically. Guarded by `approvalSuspension.test.ts` (real runner + agent loop + broker on a temp data dir), `bashApprovalWait.test.ts`, and the controller/structural suites. **Third occurrence of the family (unattended automations, 2026-09-12) — two more rules.** (g) **An unattended run must never park on a card.** A scheduled event run has no human to answer: the pending request expired unread after the shared TTL and the run sat parked forever. On event runs (`isEvent` + fresh session), Host Bash denies approval-gated commands outright (`unattendedDenials`, inherited by subagent children) and the generic broker path honors the new `"deny"` disposition from `onApprovalRequest` (durable attempts keep `defer`); the tool call fails without `terminate`, so the model finishes and reports the skipped step instead of hanging. (h) **The event lease must not translate a suspension into success.** `runLeasedEvent` recorded any resolved run as `completed`, so a parked run reported 已完成 with no output; suspensions now settle the lease as `waiting_approval` (`markWaitingApproval`) while still releasing the periodic run-lock, and the desktop renders it as 等待审批. Guarded by `bashApprovalWait.test.ts`, `toolRuntime.test.ts`, `eventsLeaseStore.test.ts`, and `events.test.ts`.

## 44. A capability that crosses WebView → native transport → service is delivered only when every layer accepts the same domain

(second HTML Artifact failure, symptom: ordinary Session HTML shows `{"error":"Invalid artifact request."}` although the service route and token codec both support Session scope): adding `session` to the server route is insufficient when `artifact_protocol.rs` still rejects every scope except `project`; copying the Project token limit is also wrong because the Session identity is a base64url JSON payload and an ordinary token already exceeds 64 bytes. Whenever an Artifact/Mini App/custom-protocol scope is added, test the exact realistic URL at the native `upstream_url` seam as well as the service resolver, including scope-specific size limits and rejection of unknown scopes. Native protocol changes require a Rust rebuild and app restart; a WebView reload cannot verify them. Guarded by the realistic Session-token mapping and rejection cases in `apps/desktop/src-tauri/src/artifact_protocol.rs`.

## 45. `reicon-svelte` 的 barrel 不能进 Rollup 构建

（被拦截的构建失败，根因在已发布的包里）：`reicon-svelte@1.0.102` 的 `index.js` 把 `Icon` 导出了两次（基类 `Icon.svelte` 与 `icons/Icon.svelte`），任何 `from "reicon-svelte"` 的 barrel 导入都会让 `vite build` 以 `Duplicate export "Icon"` 失败。规则：reicon 图标一律用子路径导入（`reicon-svelte/icons/Check`）——子路径组件只依赖 `../Icon.svelte`，永远不会碰 barrel；`reicon-react` 无此冲突（Mini Apps 经 esbuild 打包）。生产构建会大声报错，不是静默失败，守卫就是 build 本身；若未来版本修复 barrel，子路径仍是唯一允许的写法。

## 46. 沙箱内访问 localhost 的失败可能不是服务没起，而是 NO_PROXY 绕过代理 + seatbelt 默认拒绝的死锁

（Session `s-20260905-bqqq`，症状：`curl: (7) Failed to connect to localhost port 5040 after 0 ms: Couldn't connect to server`，服务实际在线）：`@anthropic-ai/sandbox-runtime` 无条件注入 `NO_PROXY=localhost,127.0.0.1,::1,10/8,172.16/12,192.168/16,…`，HTTP 客户端因此直连本机端口；而受限网络的 seatbelt profile 只放行它自己的过滤代理端口，直连一律默认拒绝。两个上游设计叠在一起，意味着 `allowedDomains` 里配 `localhost`/`127.0.0.1` 是安慰剂（那只配置代理的 Host 过滤，localhost 流量根本到不了代理），Auto 模式的网络全放行也一样救不了（放行回调也在代理层）。守卫：effective sandbox config 必须带 `allowLocalBinding: true`（`buildEffectiveSandboxConfig`，由 `sandbox.test.ts` 断言），它生成的 `(allow network-outbound (local ip "localhost:*"))` 系列规则让直连 loopback 放行。注意这个报错与服务真没启动的输出完全一致，沙箱内无法区分；判断服务是否在线要在宿主机上 `lsof -iTCP:<port>`。

## 47. 本地镜像状态不能靠各调用点「记得手动 sync」

（根因：会话切换后输入框内容丢失，2026-09-09）：桌面聊天输入草稿过去靠每条切换路径在切换前后手动调 `syncDraftOut`/`loadDraftIn`——常规点击记得调，服务连接时的默认选座（`selectDefaultSession`，含侧边栏导航触发的 `connect()`）不记得，`loadDraftIn` 直接覆盖 `messageInput`，未保存输入永久丢失。规则：本地状态是 store 的镜像时，由一个响应式块双向负责——key/身份变化时载入，其余任何变化即时写回（ChatView 草稿 `$:` 镜像块、ProjectChat `sessionThinkingOverrides` 连续镜像都是此模式）；绝不把 sync 调用散落在「碰巧会改状态」的函数里，因为被漏掉的恰恰是最少走到的路径。共享的 key/身份规则提炼为纯函数（`composerDraftKey`），镜像块与 store 共用一份，避免两边对「当前在操作哪份数据」产生分歧。守卫：`apps/desktop/src/chat-ui.test.mjs` 结构性断言（镜像块存在、全文件禁止手动 sync 回潮、key 规则只在共享层定义）。

## 48. 材质层上的滤镜会连同面板直边一起扭曲，且 WebKit 对含 SVG 引用的 backdrop-filter 丢弃整条链

（根因：顶栏底边、底部输入卡与玻璃卡片边缘呈波浪线，2026-09-12）：液态玻璃位移（`feTurbulence`+`feDisplacementMap`）经 `filter: var(--liquid-glass-distortion)` 套在材质 `::before` 上——CSS `filter` 作用于图层自身渲染的**全部内容，包括边缘**，低频噪声把每条直边推成 ±12px 波浪。标准修法「位移进 `backdrop-filter`、只扭曲透过的背景」在 WKWebView 不可用：WebKit **解析通过**（`CSS.supports('backdrop-filter','blur(2px) url(#f)')` 为 true，`@supports` 探测不出）但渲染时**丢弃整条链**，连 blur 一起失效（bugs.webkit.org/245510；离屏 WKWebView 四样张实测：组合链=完全无模糊、纯 blur=正常、元素层 filter=波浪、裸 url=无效果；Chromium 是唯一支持方）。规则：玻璃材质只由 tint+blur+edge+shadow 构成（DESIGN.md §Chat glass materials）；「给玻璃加折射/扭曲」必须走向内缩进、边缘被 mask 的独立内层（直边由未滤镜层承担），不许 filter 材质层或在 backdrop-filter 里引用 SVG。排障通用化：改材质前先在与壳同引擎的离屏 WKWebView 截对照样张实测，`CSS.supports`/`@supports` 通过不等于渲染生效。守卫：`apps/desktop/src/chat-ui.test.mjs` 的玻璃材质/密度/降级/backdrop-root/turn-process 结构断言（本次问题正是改动违反这批既有守卫所致）。

## 49. 一个「文件路径」在每个消费者眼里必须是同一把尺子——尤其是带日期的产物目录

（复发症状：聊天里出现「创建 xxx.txt」的卡片，右侧文件面板点开却报「文件当前不可用」，而文件其实已落盘）：`write`/`edit`/`documentExport` 把文件写进带日期的 artifact 目录（`<scratch>/2026/09/14/`），但 receipt 的 `relativePath` 是相对**日期目录**算的（只剩 `plan.txt`），而 `/api/web/files` 与客户端 `matchesSessionOutputPath` 都按 `<scratch>/<path>` 解析——路径少了日期段，于是永远打不开。根修：`RunOutputLayout` 增加 `scratchBase`（非项目=run cwd，项目=project.scratchDir），所有 scratch receipt 的 `relativePath` 由 `outputReportBase` 从 `scratchBase` 计算（日期段随之包含），写入与读取用同一把尺子；项目产物仍相对 projectRoot。凡新增「默认产物目录」或改动某工具的输出根，必须同时确认 receipt 路径与 Session 文件列表的解析根一致。守卫：`src/lib/server/agent/tools/outputLayout.test.ts`（dated-inclusive / project-relative / 无 scratchBase 回退）与 `write.test.ts`。

## 50. 发布包内容不允许第二份手写清单——凡是「启动时从 app 根暂存/加载」的随包内容，发布脚本必须与代码内的清单同源

（症状：内置插件 trace-viewer 本机可见、其它机器的新版本没有——`builtinBootstrap.ts` 的 `BUILTIN_PACKAGES` 与 `bin/molibot-release.sh` 的拷贝白名单各自维护，后者漏了 trace-viewer；bootstrap 对缺失源目录又静默 `continue`，于是发布包永远不带该插件且无任何日志）。规则：给 `BUILTIN_PACKAGES`（或同类随包清单）新增/删减条目时，发布脚本同步是**同一笔改动的一部分**；消费端对清单缺失必须告警而不是静默跳过。同类根因第二次出现（#30 v2.9.0 runtime 模块手写清单遗漏 → 启动崩溃），机器守卫现在是硬要求。守卫：`scripts/runtime/release-bundle.test.mjs` 的 BUILTIN_PACKAGES ↔ 发布脚本双向同步断言（回放旧清单会失败）。

## 51. 共享默认值的「同特异性 + 声明顺序」会无声反压变体，必须用零特异性默认根修，而不是让调用方逐个叠选择器

（根因：D2/Mermaid 放大弹窗、artifact lightbox、实体编辑器等一批弹窗的尺寸全被静默压回 default，2026-09-16 owner 反馈 D2 弹窗太小且无法放大）：基础规则 `.desktop-dialog-content` / `.desktop-dialog-overlay` 与 `contentClass`/`overlayClass` 变体都是单类选择器（同特异性），而基础规则声明在 styles.css 更靠后，于是所有更早声明的变体都输给 source order——不报错、不警告，`width` 退回 560px 默认，只表现为「弹窗/面板尺寸怎么调都不生效」。规则：共享默认值若要允许变体覆盖，默认值必须低于单类特异性（本仓用 `:where(.desktop-dialog-content)` 造零特异性基础），**不要**用“变体记得再叠一层 `.desktop-dialog-content`”的调用方约定——这正是同一根因被逐个打补丁三次的来源（`.entity-editor-dialog`、`.markdown-artifact-dialog` 各打一次，第三次即本 pitfall）。排障通用化：变体（弹窗 / 面板尺寸、主题覆盖）不生效时，先查基础规则与变体的**特异性 + 声明顺序**，以 `getComputedStyle` 的最终值为准，而不是先怀疑变体本身。守卫：`apps/desktop/src/chat-ui.test.mjs` 断言基础规则为 `:where(...)` 零特异性、不存在带尺寸的裸 `.desktop-dialog-content` 规则、且恢复后的变体尺寸仍在。

## 52. 生产构建不能在 adapter 原子发布前删除活动 `build/`

（复发症状：服务进程已加载旧 `server/manifest.js`，之后第一次访问延迟加载路由时报 `ERR_MODULE_NOT_FOUND`）。自定义 adapter 会在安全暂存区生成产物，先发布 hashed chunks、最后替换 manifest；顶层构建脚本若先 `rm -rf build`，就绕过这层保护并删掉旧进程仍要导入的 chunk。工作区构建必须保留活动输出，让 adapter 完成发布；若发布包要清理产物，应在独立的新目录处理。守卫：`scripts/svelte-adapter-node-sqlite.test.mjs` 覆盖旧 manifest 的真实动态导入，并检查 `package.json` 的 build 脚本没有预先删除活动输出。

## 53. 前端热更新与后端生效分别验收

开发模式的 UI 热更新不会刷新已运行 Node 进程的模块缓存。报告“当前使用中已生效”前，核对实际服务的构建来源、进程启动时间与深度运行时健康状态；隔离测试只证明该测试实例。执行路由的回归同时检查发送目标、真实 Runner 的模型输入及持久化边界，避免组件结构守卫替代端到端证据。

## 54. 桌面调用经由 `tauriFetch` 的每个 `/api/settings/...` 路由都必须在 Tauri HTTP capability scope 白名单里

（症状：图片设置页打不开、一直停在加载态，2026-10-02）：Pi 图片模型新增 `loadPiImageModels()` 请求 `/api/settings/image-generate/models`，服务端路由正常（curl 200），但 `capabilities/default.json` 只列了同族的 `.../test` 与 `.../image*`，漏了 `.../models`——Tauri 的 Rust 侧 HTTP 客户端在 URL 不在 scope 时直接拒绝，`loadImageGenerate` 的 `Promise.all` 因它 reject 而整体失败并被 catch，`imageGenerateEdit` 保持 null，组件永远走 loading 分支。capability 是第二份手写白名单（同 pitfall 50 的发布清单族）：新增桌面用的 settings 路由必须同一笔改动补白名单，capability 改动需要 Rust 重建 + 重启应用，WebView 热更新不生效。守卫：`apps/desktop/src/http-scope.test.mjs` 现在扫描 `lib/api.ts` 里所有 `/api/settings/...` 路由字面量，要求 127.0.0.1 与 localhost 两个 host 的白名单都覆盖（回放漏掉 `.../models` 会失败）。

## 55. 租约冲突是「重新发现」信号，不是崩溃；桌面托管 sidecar 不得活得比 supervisor 久

（症状：App 打开永远起不来，sidecar 日志一小时 `exit code 73` 循环，2026-10-18）：上一个桌面进程被硬杀后，其 `start-server.mjs` sidecar 成为孤儿（PPID 1），继续持有 `service.lock` 和端口；新开 App 的收养探测只有启动时一次 2 秒握手窗口，撞上服务事件循环卡顿就永久错过，之后每次重挑端口 spawn、撞租约、exit 73，被当成普通崩溃无限退避——而健康的同胞服务一直在正常服务。规则：(a) 子进程退出码 73 意味着存在活着的所有者，必须重新发现（读 `service-state.json` → 探握手）——兼容的托管服务收养（`supervise_adopted`），旧版本构建的托管服务停掉后接管，外部服务（standalone `pnpm start`）只上报状态、绝不 SIGTERM 不归本 App 管的进程；(b) 启动发现窗口只对「记录的 pid 仍存活」放宽（15s），pid 已死立即回落，冷启动不得被过期状态文件拖慢；(c) 桌面托管 sidecar 安装父进程守望（`MOLIBOT_DESKTOP_MANAGED=1` 门控 `scripts/runtime/parent-watchdog.mjs`）：被 reparent 到 ppid 1 即自发 SIGTERM 走正常 shutdown 释放租约。同 pitfall 23/30 族——活性即所有权。守卫：`apps/desktop/src-tauri/src/supervisor.rs` 单元测试（`conflicting_owner_action` 五分支、`adopt_wait` 窗口）与 `scripts/runtime/parent-watchdog.test.mjs`。

## 56. A caller's derived identity is not a conversation's owner, and a reconnect is not a reason to re-decide what the user is reading

(root cause of "点击已更新的会话却变成 new session"): the Desktop sidebar aggregates every Web owner's conversations (plan §12), so any per-conversation read/write that derives the identity from the *caller* (`web:<profile>:web-anonymous`) misses sessions created by other surfaces — the detail read 404'd into an empty "new conversation" pane, and `getOrCreateConversation`'s fallback silently continued or *created* a different session on send. Every Web conversation access must resolve the owner from the index first (`resolveWebConversationIdentity` / `resolveRunnerChatId` in `src/lib/server/web/runtimeContext.ts`); the recorded owner also keys the runner chatId, so the turn reopens the exact agent context that wrote the history. Corollary (a): a service reconnect must restore the view the user had, never re-run default selection — the disconnect teardown snapshots the live view `untrack`-ed (runtime-tracked reads would re-run after `disposeAll()` and capture null) and the next `connect()` consumes it before `selectDefaultSession` may run; sessions created by sending (never clicked) must also become restore anchors. Corollary (b): title retry eligibility includes both the default title and the provisional title derived from the first user message. `appendMessage` replaces the default with a 40-character snippet before the model request; a default-only route check prevents every later retry after a timeout or empty response. Keep the eligibility check in the shared title summarizer and compare against the persisted first user message, including after reload. Chat, stream and durable stream must all invoke it. Recheck the title before committing a generated result so an intervening manual rename survives. The title request allows 30 seconds and 2048 output tokens for reasoning models; concurrent attempts for one conversation are deduplicated. Guarded by `src/lib/server/web/runtimeContext.test.ts` (owner resolution + real-storage end-to-end: a browser-created session opens through the Desktop identity path while the old derived identity still 404s), the persisted retry/rename/timeout/concurrency tests in `src/lib/server/sessions/titleSummarizer.test.ts` and the real chat/stream/durable SSE tests in `src/routes/api/stream/sessionTitle.test.ts`, and the reconnect-restore structural assertions in `apps/desktop/src/chat-ui.test.mjs`.

## 57. Process text is never a result by position.

Persist new assistant entries as process until the runtime commits final/partial delivery; an unfinished process-only turn has no answer. SSE tokens and thread diagnostics are not a done response. The transcript must also render committed content when no steps exist. Guard both the shared projection and the real UI: a plain answer stays visible, ten tools share one collapsed process, and pending approval never promotes narration into the reply.

## 58. 后台执行器也必须遵守测试模式

`getRuntime()` 可供 API 测试读取设置与存储，但 `liveServicesDisabled()` 为真时不能启动 Durable worker、租约维护或后台补投。否则批准后的计划会被没有渠道执行器的测试运行时提前消费，后台定时器还会阻止测试退出。守卫：`plans/server.test.ts` 的启动方法调用断言及原子批准后的排队状态断言；执行验收使用显式启动的隔离服务。

## 59. 恢复审核从真实用户入口验证

重启后待审核的执行由持久化恢复记录持有，可能没有内存中的活跃 runner。审批入口须校验请求身份与恢复所有者，再交回共享恢复链；普通工具审批仍须有活跃执行器。守卫：`piRecovery.roomReview.test.ts` 通过 Room HTTP 入口验证批准、拒绝、重复点击及非活跃普通工具审批，不能以直接调用 Broker 的结果代替。

## 60. 工具检查点不授权整步重放

并行调用的完成时间不能证明另一操作已有回执；即使某操作有回执，重新执行整步仍可能再次产生副作用。当前整步恢复必须检查全部 intent，不可幂等操作先核对外部状态或转人工。守卫：`durableHardening.test.ts` 的已完成调用与无关并行读取场景。

## 61. 租约维护不等待业务完成

实例续期、过期孤儿回收和启动冲突重试独立于任务等待；认领只占实际空闲槽，单任务完成即可补位。回收不得抢走活跃 lease 或本 worker 在途认领，后台调度异常必须在所属层处理。守卫：`durableHardening.test.ts`、`wakeupWorker.test.ts`、`wakeupStore.test.ts`。

## 62. 强制迁移须隔离无法关联的运行记录

不能只放行预检错误。源项失败按项保留并跳过，数据库异常记录必须先备份再移出恢复流程；切换完成状态持久化，重启不能用已跳过的旧数据重新阻断。守卫覆盖未知表的引用歧义、孤立运行、损坏数据库、暂存冲突、无有效会话与冷启动。

## 63. 迁移完成后数据库归新运行时所有

源数据未新增或变化时，不得用旧会话映射重新校验新运行记录并推翻持久化完成状态。搜索历史不作为任务恢复依据；缺少归属时保留原 ID，待恢复任务仍严格校验。守卫覆盖同名旧会话、迁移后新建会话、搜索变更记录、独立进程重启，以及旧源目录保留和删除。

## 64. 导航与编辑意图必须一起验证

父组件同时更新目标、导航版本和编辑请求时，将编辑意图附着在该次加载完成路径，不要让两个响应式分支分别设置与清空编辑状态。回归必须复现父组件的整组属性更新；仅切换编辑布尔值会漏掉导航覆盖。守卫：`roomSettingsNavigation.test.ts`。

## 65. 列表预览必须在筛选与分页之后读取正文

复用搜索接口展示无关键词的列表时，也必须先枚举元数据、筛选归属与来源、分页，再读取当前页正文。跨渠道集合每个来源只枚举一次。回归应覆盖接口真实调用路径，检查首/次页正文投影数量和其他 Agent 不被投影；只测试普通列表接口无法守住搜索接口复用。

## 66. 批量文件查询不得逐项重建映射

Agent 共享工作区中的文件列表应先构建一次会话引用匹配器，再过滤候选文件；不要在逐文件谓词中重新读取迁移清单、扫描来源或重建别名。仅验证少量旧工作区文件不足以发现此问题；守卫应覆盖迁移后共享工作区、多文件输入、清单读取次数及会话可见性。

运行历史同样适用：先选出返回记录，再对每个工作区构建一次引用解析器。全量同步读取并逐行解析迁移清单会随历史规模阻塞服务；使用异步流式扫描与有限候选集。`reviewData.test.ts` 覆盖千条记录下的清单读取次数、事件循环让出与全局排序，`run-history/server.test.ts` 验证实际接口；旧文件列表守卫没有经过历史摘要读取路径。

## 67. 会话身份不等于执行归属

自动恢复与传输断连只能取消它们持有的前台 runId，不能按 Session 直接取消当前 Runner。后台事件和长任务由运行时持有；共享 Runner 必须检查执行归属和 runId。传输监听在运行结束时移除，取消日志记录来源。守卫：Runner 后台/过期身份拒绝取消，以及 Desktop 重连绑定身份、实际停止计数回归。

历史成果查询也必须按执行归属读取。缺少 runId 对应消息时，不能沿用运行时恢复上下文的 Session 回退；使用严格的已记录执行读取，缺失正文仅取该执行保存的结果或说明不可用。守卫：`storeDelivery.test.ts` 覆盖无标签消息、兄弟执行和临时控制消息隔离，`desktop/handover/server.test.ts` 用同一 Session 的两期结果与后来的无标签回答验证真实任务读取接口。

## 68. 编排容器不能持有叶子操作的执行锁

Codemode、subagent、mcpInvoke 等容器等待嵌套工具时，副作用由叶子调用独立记录与串行化；否则父子共用 ToolRuntime 会互相等锁。等待锁的取消必须立即返回，但跳过的队列槽只能在前一个持锁者完成后释放，避免后续操作并行越过当前操作。容器免占锁不代表可自动重放，MCP 写操作仍由叶子调用保护。守卫：ToolRuntime 嵌套、真实 mcpInvoke 分发、权限拒绝、取消顺序与 replaySafety 回归，以及 PiRunSession 原生父子实际 shell 回归。

## 69. 侧栏浮层必须脱离侧栏层级

移除祖先的 `backdrop-filter` 只能消除一种 fixed containing block；祖先的 stacking context 仍可让菜单被相邻面板覆盖。会话菜单及遮罩统一 Portal 到 `body`，验证应挂载真实组件并检查超出侧栏部分的 `elementFromPoint`，不能把测试菜单预先放到页面根部。

## 70. 审批等待伪装成服务崩溃

如果日志停在 `tool_start`、客户端在固定超时后 `fetch failed`、却没有 crash report，先查 ApprovalBroker/Host Bash 两套存储里的 pending 请求和客户端超时，不要把 eval 的清理信号当成服务自杀。统一审批卡的 list 与 resolve 必须覆盖同一组后端并按 Session 校验；eval 如需批准，必须在任务 YAML 显式声明并走正式审批 API，禁止绕过生产策略。

## 71. 请求覆盖值不得伪造缺省

request-level model/thinking/profile 字段是可选覆盖，不是第二套默认值。输入缺失或非法时必须保持 `undefined`，让共享 Runtime 按正式优先级解析；禁止在 API parser 里 sanitize 成 `off`、默认模型等有效值。主 Agent 与 Subagent 的自定义模型兼容元数据必须来自同一份模型声明。

## 72. 上下文闸门必须守最终 Provider 边界

预算必须包含最终 system prompt、序列化工具 schema、历史和当前消息，并在 role/tool/image patch 之后、网络 dispatch 之前再次 fail closed。压缩只改变模型上下文；当前超长输入只能裁剪送模副本，不能改写持久化原文。机器守卫必须证明超限时 Provider callback 未被调用。

## 73. 长任务的传输超时不得短于任务超时

eval/客户端允许任务运行数分钟时，HTTP headers/body timeout 必须显式覆盖同等或更长窗口；固定约 300 秒 `fetch failed` 且 `serviceExit=null` 首先判定为 Undici 传输超时，而不是服务崩溃。

## 74. 桌面 UI 的 API 请求必须走共享 transport（api.ts），组件层禁止原生 fetch

webview 源是 Tauri 自定义协议、sidecar API 在 `http://127.0.0.1:<port>`，原生 `fetch` 属跨源且 sidecar 不带 CORS 头——带 JSON body 的 PATCH/POST 预检直接失败，GET 响应同样不可读；curl、服务端直测、同源浏览器打开全部正常，唯独桌面 app 内必挂，`.catch(() => undefined)` 还会把加载失败静默成默认值（症状："执行与权限"保存永远失败，2026-09-12）。新增接口一律在 `apps/desktop/src/lib/api.ts` 补 load/save helper（`fetchFromDesktop` 在 Tauri 内自动切 HTTP plugin，Rust 侧发请求）。守卫：`apps/desktop/src/api-transport-guard.test.mjs`。首犯即配守卫：此类故障在浏览器/服务端测试里完全不可见。

## 75. 模型失败重试与成功轮数分开

Pi 在模型上下文以助手回复结尾时直接结束续写。空回复重试应只从模型上下文略过末尾的空助手条目，保留用户输入、工具回执和原始记录。续写准入同时禁用工具。真实 Runner 回归验证重试发出了模型请求、保留写入回执、只执行一次写入，以及用尽重试后报告失败。

父 Agent 的失败重试预算只在模型失败后计数，不能在每次生成前扣减；空回复重试与子 Agent 的失败重试预算各自独立。修改原生模型生命周期时，用真实 Runner 验证超过默认重试上限的成功工具循环，并覆盖失败重试、持久化恢复与同一失败去重。子任务预算或超时停止必须作为失败工具结果交回父任务，包含进度与原因；不得调用父任务的恢复失败通道。父模型空回复或静默时仍须给出未完成结论。守卫：真实 Runner 的子任务失败/静默收尾，以及原生子任务超过 12 轮、失败重试耗尽与已完成写入不重放回归。


## 76. 行级键盘操作不能截获子控件

会话管理的行处理器曾拦截子按钮冒泡的空格键，阻止默认按钮激活并误切换行选择。行级快捷键先核对 `event.target === event.currentTarget`，子控件保留原生键盘操作。守卫：`session-management-polish.spec.ts` 在真实页面聚焦“查看”并按空格，确认打开预览且选择不变；纯 store 选择测试没有经过 DOM 事件冒泡路径。

## 77. 多触发抽取共享进度，游标不能越过未处理范围

空闲抽取和每日反思各自维护进度时，同一段消息会被重复送模；分批只发送前 80 条却把游标推进到整段末尾，还会永久漏掉后续消息。共享入口统一筛选、抽取、写入和进度，触发器只指定范围与调度方式；提交成功后只推进到实际处理批次的末尾，失败保留已有成功游标。守卫：`memoryExtraction.test.ts` 验证单会话/全部互操作、并发、分批和旧进度迁移；`app/memoryRuntime.test.ts` 通过正式每日事件入口核对模型调用次数。


## 78. Chord 调用上下文不能用对象展开复制

Pi 1.4 的 Chord `Context.telemetry` 由原型 getter 和内部上下文链提供。`{ ...context, abortSignal }` 不保留这个属性及 `value()`，会让原生嵌套调用或 Codemode 模型请求在读取 `propagation` 时失败。局部取消统一使用 `withAbortSignal(signal, context)`；清理和遥测派生也使用相应的官方 API。旧守卫未覆盖新版运行时对遥测的真实读取；`piRunSession.test.ts` 的隐藏模型流与嵌套超时用例、`codemode.integration.test.ts` 和 `codemode.native.test.ts` 直接经过 Pi 1.4 请求与恢复路径，升级后可拦住这类丢失。

## 79. 连接探测也需要会话标识

（2026-11-02）内置 OpenCode 的设置页测试返回 `MissingSessionID`：`checkProviderConnectivity` 没有传 `sessionId`，Pi 无法生成 `x-opencode-session`；自定义模型的 `testCustomProvider` 也没有发送 `x-molibot-session`。两类测试各生成临时会话标识，自定义模型同次测试的连接、角色和视觉探测共用该标识。聊天请求已有会话头，不能证明测试入口正常。守卫：`providerConnectivity.test.ts` 经真实 Pi 入口捕获 `opencode` / `opencode-go` 出站 Header；`customProtocol.test.ts` 覆盖两种协议的多次能力探测和独立测试的身份隔离。此前 helper 测试只覆盖已传 `sessionId` 的请求，未检查连接测试调用方。

（2026-12-10）每日记忆反思也出现 `MissingSessionID`。提取任务提供的 `sessionId` 必须由 `AssistantService` 传给 Pi Agent，内置 OpenCode 服务商才会生成 `x-opencode-session`。连接探测绕过 `AssistantService`，因此原守卫未覆盖后台请求。`modelKeyOverride.test.ts` 通过 `replyWithMeta` 和真实 Pi 链路核对出站头，模拟服务对缺少会话头的请求返回 400。

## 80. 加载成功不代表预览可见

搜索结果属于文件浏览区，应与下方预览共用分隔条，不能和整个预览区互斥。打开文件只更新预览，不关闭搜索或切回文件树；加载中与失败态也须保留列表，目录展开与正文加载并行。旧守卫只检查搜索调用了 `openFile`，没有验证列表和正文同时可见。`project-file-search.spec.ts` 通过真实文件接口验证上下布局、连续切换、目录延迟、键盘定位、文件删除报错及退出搜索后保留预览。

## 81. 会话元数据不能先于正文声明持久化成功

长任务入口在普通 Runner 启动前返回，若此前已写入没有正文的 `contextBacked` 用户记录，重新加载只能显示空白时间戳。接收输入时先保留正文；只有 Agent 条目提交后才记录来源并移除元数据正文。后台 attempt 的控制输入留在内部归档，原会话复用同一条普通助手消息展示实时文本、思考、过程与结果，不新增模式通知或专用任务卡片。模型 delta 驱动当前 SSE，200ms 检查点只服务刷新恢复；断开观察流只取消订阅，不能取消执行。回答通过持久化交付队列返回原会话与模型上下文；交付失败重试不得重跑任务或重复追加回答。缓存 Runner 在普通新回合加载最新条目，原生恢复与审批续跑保留各自的恢复上下文。

长任务仅由用户显式意图触发（显式 `/durable` / `/longtask` 命令、`durableMode: "force"`、已批准的 Plan 或 Kanban 任务），普通自然语言对话不在入口或运行中途（工具 preflight）自动晋升为长任务。桌面端重连恢复运行中回合（`recoverRunningTurn`）时，必须在轮询前先加载已持久化历史，且 `recovering` 阶段不得拦截会话历史 hydration。守卫：`chat/durableConversation.test.ts`、`durable/activation.test.ts`、`apps/desktop/src/lib/chat/chatSessionStore.test.ts`、`tests/ui/durable-conversation.spec.ts`、`durable/runtime.test.ts` 与 `core/contextRefresh.test.ts`。

## 82. loopback 字面量 `127.0.0.1` 会被系统代理截走，桌面进程必须设 `NO_PROXY` 且端点发布为 `localhost`

（2026-11-07）桌面 App「偶尔卡住／无限加载」，与数据量无关：VPN 工具设置 macOS 系统级 HTTP 代理后，遵守系统代理的客户端（Tauri HTTP plugin 的 reqwest、WebKit）把发往 `http://127.0.0.1:<port>` 的请求全部交给代理进程——例外列表通常有 `localhost` 但没有 `127.0.0.1` 字面量。实测直连 26ms、经代理 640ms（约 25 倍），代理进程重载配置或切换节点时间歇黑洞；而 curl 正常（curl 不读系统代理）、服务端采样空闲，极易误判为服务端问题。

两层根因，缺一不可：(a) hyper-util 的 macOS 适配只从 System Configuration 读代理主机／端口，**完全不读例外列表**（`mac::with_system` 只取 `HTTPEnable/HTTPProxy/HTTPPort`），所以仅靠系统 bypass 或 VPN「跳过域名」设置救不了 reqwest 路径；(b) 把端点改成 `localhost` 只让遵守例外列表的客户端（WebKit）绕开，reqwest 仍进代理，而代理收到的是**域名**请求，IP-CIDR 规则（`127.0.0.1/8,DIRECT`）匹配不到，落到远端节点连它自己的 localhost → 503「服务无法启动」。VPN 规则层的 DIRECT 只在流量已进代理后生效，且需按**域名**再配一条。

修复：(1) 桌面 App 进程入口（`lib.rs run()`）设 `NO_PROXY=localhost,127.0.0.1,::1`——hyper-util `from_system()` 先读环境变量且 macOS 配置永不覆盖 `no` 字段，loopback 从此不进代理，外网流量（模型 API）照常走代理；(2) 服务端点发布为 `http://localhost:<port>`（`supervisor.rs` 托管模式与 `start-server.mjs` 独立启动，非 loopback 绑定保持原 host）。守卫：`api-transport-guard.test.mjs` 断言每个 `127.0.0.1` scope 条目都有 `localhost` 孪生。诊断手法：`lsof -p <app_pid>` 看应用连接指向（代理端口还是服务端口）、`scutil --proxy` 看例外列表、`curl --proxy http://<proxy>` 对比经代理与直连、看响应头里的 `proxy-connection`（出现即说明流量进了代理）。



## 83. 版本是唤醒的 CAS 键；实时检查点必须以执行 + 轮次为键

（2026-11-07，Session `s-20261107-bept`，看板任务「抓取 X like 文章作为blog发布」：任务整条停在「进行中」，第一轮消息一直显示「正在执行」，用户连续输入「继续」都没有反应。）

(a) **排好的唤醒绑定的是写入时的执行版本。** 看板任务在第 3 轮失败后按 60s 退避排了一个 `advance` 唤醒（version 13）；22:54:58 用户在会话里发「继续」，`answerKanbanTask` 只在 `waiting_for_user` 时重新入队，`queued` 分支只调用 `recordInput` 把版本升到 14，没有重排唤醒。22:55:10 worker 认领旧唤醒，`execute` 发现版本不一致直接 `discarded`，而新版本没有任何唤醒——任务永久停在 `queued`。规则：**任何让执行版本 +1 的写操作（记录用户输入、预算追加、条件修订等）若执行处于 `queued` / `recovery_required`，必须在同一层重新武装当前版本的唤醒**；`recordInput` 后调用 `ensureRunWakeup`，旧的 pending 行由 `enqueueWakeupInTransaction` 自动废弃。不要依赖“输入会随下一轮一起执行”——下一轮是否还存在完全取决于那个被作废的唤醒。守卫：`plans/kanbanService.test.ts` 断言排队任务收到输入后只剩一个 pending 唤醒且版本等于新版本、旧版本被 discarded。

(b) **实时检查点的内存键不能比响应行多一个可省略维度。** `updateDurableConversationOutput` 用 `execution.sourceUiSessionId` 解析会话并放进 key；`endDurableConversationOutput` 与 `deliverDurableAttempt` 却传入 `memberSessionId`（单任务/普通计划为 `undefined`），key 变成 `[..., null]`，永远命中不了同一个 state，于是 200ms 的 `persistTimer` 没有被清掉。交付先把行写成 `stop` + 完整回答，随后泄漏的定时器把 `{liveResponse: 部分文本, stopReason: "running"}` 回写并推给前端：用户看到的就是第一轮消息永久「执行中」、文本停在半句。规则：**live state 以 `executionId + round` 为唯一键**（一轮只有一个目标会话），检查点发现该 runId 已经交付（`liveResponse.runId === delivered:<runId>`）时不得重建；交付时同时标记 `finalized` 并清 timer。守卫：`routes/api/chat/durableConversation.test.ts` 在交付后等待 350ms，断言不再出现 running／截断文本，并覆盖交付后迟到 delta 不得复活检查点。

(c) **429 的退避提示要用于重试节奏，内外层预算必须区分。** 同一次故障里上游明确返回 `retry shortly (after 30 s)` / `reset_seconds: 29`，固定 1 秒重试却很快耗尽失败预算。内层只重试尚未输出内容的临时 HTTP 429，最多 5 次，按提供商提示退避；其他错误、额度耗尽和已输出内容的失败直接返回外层。内层序列属于同一次原生 generation，耗尽后外层记录失败，有备用模型时切换。原解析器单测没有覆盖两层组合；守卫由 `core/runnerModelRetry.test.ts` 覆盖错误类型、退避、恢复、耗尽与取消，`core/runner.test.ts` 经真实 Runner 核对 6 次同模型请求后切换备用模型。

## 84. 文件直读必须校验真实目标

外部会话文件读取从目录扫描改为按 ID 直读后，词法路径仍在 `scratch` / `attachments` 下，但符号链接可以指向工作区之外。会话正文引用只证明文件归属，不能授权链接的任意目标。读取前须用 `realpath` 校验真实目标仍在工作区允许目录内，并读取已校验路径。此前普通会话的链接逃逸用例没有覆盖外部会话分支；`web/files/server.test.ts` 经真实 GET 入口验证正常读取与外部链接拒绝。

## 85. 恢复过程必须保留任务身份与真实终态

模型请求失败、App 观察流断开与整轮任务失败由不同层负责。策略在入口准入时确定并随恢复记录保留；App 的单次模型请求重试不再叠加旧的整轮重试，子任务按原策略执行。此前重试守卫只验证 429 与备用模型切换，未覆盖 App 普通网络故障，也未验证重试记录的会话重载展示。流关闭但未收到完成事件时查询原任务，不能重发消息或宣称成功；提交尚未确认时保留输入并提示核对。恢复活动是运行事实，应从持久化元数据补入过程区，不能因为模型正文没有对应步骤而丢弃。守卫：`appModelRetry.test.ts`、真实 `runner.test.ts` App/旧策略用例、`piRunSession.test.ts` 父子请求归属、`conversationTurn.test.ts`、`conversationProjection.test.ts` 与 `tests/ui/app-retry.spec.ts`。

项目会话用同一 Run 的运行状态和线程记录刷新过程区。外部渠道的活跃 Run 也须可见。工具结果按调用 ID 回填，缺少回执不能判为整轮失败。工具执行后的模型网络故障须保留原请求上下文，在模型输出前重试当前生成，避免重放已执行操作。守卫见 `conversationProjection.test.ts`、`runnerModelRetry.test.ts` 与 `tests/ui/project-run-observation.spec.ts`。

渠道和 App 的单次模型请求共用瞬时错误分类。渠道此前的额外文本匹配漏掉了 `UND_ERR_CONNECT_TIMEOUT`，已有测试仅用 `ECONNRESET` 验证恢复。微信 Runner 回归在真实工具写入后注入连接超时，验证重试输入沿用工具结果、写入只执行一次、任务正常回复。

审批等待仍属于非终态。断流恢复若只等任务退出后才拉取审批，会让服务端等审批、客户端等结束。恢复轮询应识别 `waiting_for_approval` 和 `waitingApproval`，拉取卡片后交给审批流程续跑，不排空后续消息队列；卡片尚不可读时继续查询。守卫：`conversationController.test.ts` 覆盖两种等待信号、延迟可见的卡片与队列保留，`tests/ui/app-retry.spec.ts` 验证断流后的卡片展示和决策操作。

Pi 底层会话观察器可能在投影仍处理前一条更新时断开。观察器终态需等已接收的更新处理完再交给执行等待者。异常结束应传播原错误，投影失败应解除订阅。守卫：`piConversationEvents.test.ts` 用可控回调覆盖排队更新、异常断开和显式停止。

普通 Runner 的模型流掌握同一次生成的传输重试预算。原生 Harness 再发起生成会重置预算，曾把 App 的 11 次请求放大到 22 次，把渠道 429 的 6 次请求放大到 12 次。定时任务的收尾和中止按原执行的 `runId` 查找存活 Runner。聊天切换或同一会话启动新运行后，旧回调仍只能命中原执行。守卫由 `runner.test.ts` 和 `idleCompaction.test.ts` 覆盖。

## 86. Markdown 渲染器结构变更会同时污染缓存、消毒白名单与跨端排版

（2026-11-12，把聊天 AI 回复的 Markdown 排版对齐飞书文档。数值参考 `imageslr/mweb-themes` 的 `lark` 主题——679★、README 明确其灵感来自飞书文档——只复制样式思路，不引入依赖包。）

(a) **渲染器输出结构变化必须让缓存失效。** 完整渲染缓存（`apps/desktop/src/lib/markdown.ts`）与流式 sealed block 缓存（`streamingMarkdown.ts`）各自把 HTML 缓存在内存里；key 不含渲染器版本时，把 `renderer.image` 改成输出 `<figure>` 后旧缓存仍吐 `<img>`，流式与终态骨架不一致、用户选区也会错位。规则：`RENDER_SCHEMA_VERSION` 同时进入两处 key，任何影响 HTML 结构的改动都 +1，label 等会进入 HTML 的文案也要进 key。守卫：`markdown.test.ts` 比对 streamed / settled 的 tag skeleton。

(b) **`<figure>` 不能待在 `<p>` 里。** 浏览器解析 `<p><figure>…</figure></p>` 时会 foster-parent 把 figure 移出段落，留下空 `<p>` 并打乱 margin rhythm。`renderer.paragraph` 必须识别「纯图片段落」直接返回 inline 内容；同时 DOMPurify 要用 `ADD_TAGS: ["figure","figcaption"]`、`ADD_ATTR: ["loading","decoding"]` 放行，否则消毒阶段会把新结构剥掉。反过来，**图文混排段落里的图片必须退回普通 `<img>`**：只处理「纯图片段落不包 `<p>`」是不够的，若 image renderer 无条件输出 `<figure>`，带文字的段落仍会变成 `<p>文字<figure>…</figure>文字</p>`，浏览器照样 foster-parent 拆成三块。用 renderer 内一个随 paragraph 同步设置/恢复的 `figureContext` 标志决定图片形态，标题 / 列表项 / 表格单元格里的图片也就自然保持 inline。守卫：`markdown.test.ts` 断言混排段落不含 `<figure>`，且 figure 段落之后的混排段落不残留标志。**同一个判断必须贯穿到 CSS**：若 `.markdown-body img` 统一 `display: block`，即使 HTML 已是正确的单个 `<p>`，视觉上仍会被大图拆成三块。只有 `.md-figure img` 保留大图居中与 360px 上限，正文 / 列表 / 表单元格里的图片要用 `:is(p, li, td, th, h1…h6, blockquote) img` 覆盖成 inline + `max-height: 1.6em`。Desktop `styles.css` 与 Web `markdown.css` 各有一份，守卫 `src/lib/ui/markdown.test.ts` 同时断言两端。

(c) **图标按钮不能靠 `textContent` 回写成功态。** 代码块动作改成 SVG icon 后，复制成功再执行 `button.textContent = "已复制"` 会永久替换掉 SVG。改用 `data-copied` + CSS check，并同步 `aria-label`。

(d) **同一份 Markdown 消毒逻辑不能只在浏览器跑，样式也不能只挂在某个页面。** Web 旧实现在无 `document` 时直接返回原 HTML，SSR 输出未消毒、hydrate 后 DOM 结构不同；而 Svelte 组件 `<style>` 只在该页挂载时注入，把 `.markdown-body` 写在 `+page.svelte` 里，会话历史预览永远拿不到。规则：消毒用无 DOM 依赖的纯字符串 allowlist（属性一律重建、绝不转发输入属性），排版放 `src/styles/markdown.css` 由 `app.css` 全局引入。守卫：`src/lib/ui/markdown.test.ts` 同时断言 XSS、SSR 一致性与结构归属。

(e) **图片 `max-height` 要跟浏览器用例对齐。** 飞书式大图允许 `max-width: 100%`，但聊天时间线不能让竖图无限高；`tests/ui/markdown-images.spec.ts` 要求预览高度 ≤ 360px 且保持比例，所以上限取 `360px` 而不是 `none`。

(f) **「两套文档样式」不能变成第二套渲染器。** 要飞书/Notion 可切换时，直觉写法是给 `renderMarkdown()` 加 style 参数、按皮肤输出不同 HTML；这会让完整渲染缓存和流式 sealed block 缓存各多一维、流式与终态骨架分叉，双端还要维护两份实现。正确做法：皮肤只由根节点 `data-doc-style` 驱动，在 `:root[data-doc-style="notion"]` 里覆盖同一组 `--md-*` 变量和少量结构规则，渲染器与 sanitizer 完全不感知，两套共用同一份 HTML。守卫：`chat-ui.test.mjs` 断言两个 `markdown.ts` 都不含 docStyle、`.markdown-body` 基础规则只有一份、主题族文件不含皮肤；`src/lib/ui/markdown.test.ts` 断言两端 Notion 的 h1 档位一致。另外 Web 端若只在 `onMount` 写属性，刷新会先闪一下默认皮肤，必须在 `app.html` 首屏前内联初始化。

(g) **消毒白名单必须覆盖渲染器自己发出的每一种标签。** `DOMPurify` 的 `USE_PROFILES: { html: true }` 不含 SVG，代码块的复制 / 折行 / 产物预览按钮和表头查看器图标全是 `reiconSvg()` 生成的 `<svg>`，于是图标被整段剥掉：按钮还在、能点、有 hover 底色，但永远是空白方块，截图对比也看不出原因。KaTeX 的 MathML 当年同样需要显式 `mathMl`。规则：渲染器注入 `figure`、`svg` 或任何自定义标签时，同步 profile / `ADD_TAGS`，并用浏览器用例断言元素**真的渲染出来**（`toBeVisible()`），不能只断言 HTML 字符串里有。守卫：`tests/ui/markdown-showcase.spec.ts` 断言语言标签与 `.code-block-head .reicon` 可见；`chat-ui.test.mjs` 锁定 `USE_PROFILES` 含 `svg`。

## 87. 同一实体的两个界面各自维护作用域词表必然漂移

（2026-11-12，技能页从清单改成能力面板。）Web `/settings/skills` 与桌面 Skill Manager 读的是同一批技能目录，但 Web 页自己维护了一份 `SkillScope = "global" | "chat" | "bot"`：后端按 2026-10-17 的 Agent 化改造只产出 `global` / `agent`，于是 Agent 技能整类不显示，会话/Bot 两个分区恒空、Bot 计数恒 0。同一时期两个开关 API 都允许整份 `disabledSkillPaths` PUT，连点两个开关会互相覆盖。

规则：**一个实体的列表投影只能有一份服务端契约**；UI 只消费契约字段，不自行拼作用域词表或做二次枚举；单条状态变更发单条增量请求，不把整份数组当表单提交。新增/重命名作用域时，先改契约与扫描路由，再让所有界面编译失败，而不是靠人记住还有第二个页面。守卫：`manager.test.ts` 的能力投影用例锁定 `availability` 与依赖状态；Web 页只渲染 `global` / `agent` 并与 `count` 同源。

## 88. 后台刷新必须保留阅读状态，并重新判断当前可见内容

上下文轮询在运行状态变化时重新启动；先清快照会让图表回退到另一份估算，失败时还会变空。保留同一来源的快照，以来源键隔离不同会话。工具输出替换会改变容器高度并触发浏览器调整 scrollTop；滚动跟随必须区分布局变化与用户输入，不能把每次位置回退都当作上滚。完成通知的已读判断需同时观察新通知与当前可见会话，不能只放在打开会话的点击路径；写入失败保留未读，交给正常刷新重试，避免自动请求循环。原守卫只检查面板入口、底部回弹和点击跳转，未覆盖轮询重启、工具布局替换及留在原会话等回复。守卫：`stickToBottom.test.ts` 与 `tests/ui/agent-reported-regressions.spec.ts`。

首页并发标为已读时，写接口返回的整份列表可能早于另一条已读写入。客户端只采纳本次写入的 ID，并使旧刷新失效后重新读取。收起计时由聊天工作区持有，单条计时独立，切换页面不触发提早提交。守卫：`apps/desktop/src/lib/chat/homeInbox.test.ts` 与 `tests/ui/agent-home.spec.ts`。

## 89. 本地安装先判断真实来源与安装根目录的关系

在安装根目录中创建 staging 后复制来源时，来源若是安装根目录或祖先，会递归复制 staging。先解析真实路径并拒绝根目录及祖先（含文件系统根与符号链接别名）；直接选择已安装应用时校验 manifest 与目录身份，再重新激活，不能把它当外部来源复制并丢失依赖或来源记录。外部同 ID 更新仍走 staging 与替换路径。原守卫只拒绝安装根目录的子目录，遗漏根目录自身与祖先。守卫：`src/lib/server/miniapps/install.test.ts`。

## 90. 新类名会撞上遗留规则，氛围层不能用负层级伪元素

首页改版时，新的两栏容器取名 `.agent-home-hero`，与样式表里旧首页遗留的同名规则（`display: flex` 加一条上边框）撞车：布局被改回单列，顶部多出一条横线。灯光改用 `z-index: -1` 的伪元素绘制，又被同一层叠上下文里 `.chat-content` 的不透明背景盖住；换成负 inset 外扩的绝对定位元素后，`.agent-home` 在 390px 宽度下又出现 `scrollWidth > clientWidth`。

根因：新增选择器前没有检索遗留同名规则；把装饰层放在了会被同级背景盖住、又会计入滚动溢出的位置。

规则：
- 新增类名前先在 `styles.css` 里查同名规则。`styles.css` 还留有几十条已无组件使用的 `.agent-home-*` 规则，清理完成前不要复用这些名字。
- 氛围层（灯光、底纹）用显式元素绘制，并让它贴工作区列定位：宿主 `.agent-home` 保持 `position: static`，最近的定位祖先就是列，灯光层 `inset: 0` 即可覆盖含内边距的可视区。不用负层级伪元素，也不用负 inset 外扩。
- 新增或改动布局后，在 390px 与最小窗口宽度下核对 `scrollWidth <= clientWidth`。
- 收件箱异步到达时通过 CSS 切换布局，保留首页输入框和舞台按钮的 DOM 节点。首页从一个 Agent 切换到另一个 Agent 时，组件实例随 Agent ID 切换，计数和紧凑状态随旧实例释放。

守卫：`tests/ui/agent-home.spec.ts` 核对首页根节点静态定位、舞台顺序、切换 Agent 后的计数，以及首张卡片到达时输入框的焦点和草稿。`tests/ui/agent-home-cards.spec.ts` 覆盖 390px 宽度下的横向溢出。

## 91. 已绑定 Durable 的计划不得经由裸 `catch` 落入普通前台执行

`/api/stream` 在处理 `resumePlanId` 时，调用 `createDurableObservationResponse()` 创建观察流，但该函数内同步访问的 `encoder` 声明在函数调用之后的 `const encoder = new TextEncoder()`，每次恢复 Durable 计划都会触发 `ReferenceError: Cannot access 'encoder' before initialization`。外层又包了一层无区分的 `try { ... } catch {}`，本意只兜底未关联 Durable 的普通会话计划，结果把 `ReferenceError` 静默吞掉，请求落入下方普通前台计划路径：后台 Durable Worker 正在逐步执行的同时，前台 Runner 又并行跑了一遍完整计划，导致聊天区提前显示“执行完成”、计划侧栏仍在执行中，且上下文混入两套输出。

规则：
- 闭包内引用的 `const`（如 `encoder`）必须声明在闭包定义与调用点之前。
- 路由分流处的 `catch` 只能捕获明确预期的领域错误（如 `DurableExecutionNotFoundError` / `PlanDeletedError`），禁止用裸 `catch` 兜底而把运行时编程错误转化为降级执行。
- 凡携带 `durableExecutionId` 的计划一律归 Durable Worker 独占执行：查询不到或未绑定时 fail-closed 返回 404/409/410，绝不允许 fall through 到普通前台 Runner。

守卫：`src/routes/api/stream/sessionPlan.test.ts` 覆盖“恢复已批准的 Durable 绑定计划仅返回 `durable_start` 观察流且前台 `runner.run` 调用数为 0”与“恢复已删除的 Durable 绑定计划 fail-closed 返回 404 不回退前台执行”。

## 92. 定时任务的运行时信封不得作为用户可见文案

（2026-12-12，用户指出首页与对话里的定时任务只剩一段 `[EVENT:…]` 原文。）定时任务投递的 user 消息带 `[EVENT:<file>.json:<kind>:<slot>] <instruction>` 信封；`taskPreview` 直接截取消息正文，首页状态句和对话气泡都把内部指令原样显示：首页被撑成多行并截断在句子中间，对话里也看不出这是自动任务还是用户输入。

根因：摘要层把「消息正文」当成了「可展示文案」，没有区分运行侧信封与用户侧内容。

规则：
- 任何面向用户的摘要、标题、状态句或卡片先解析事件信封；命中信封时不显示信封、任务文件名与调度槽位。
- 首页运行中的任务用紧凑 A2UI 运行卡承载人类标签（触发类型统一为「后台任务」）、耗时与渠道，点击标题进入 Agent 工作室；对话中的触发消息用 A2UI 事件卡，不再渲染成 user 气泡。
- 事件卡的眉标必须照抄触发类型：一次性事件写「一次性任务」，只有周期事件才写「定时任务」。把一次性事件也叫定时任务是对用户的虚假承诺（2026-12-12 二次纠正）。
- 解析与展示标签集中在 `eventPrompt.ts` / `eventAdapters.ts`，舞台标题与无障碍标题复用同一份结果，避免只修可见文字而泄漏到 `title` 属性。

守卫：`apps/desktop/src/lib/chat/eventPrompt.test.ts`、`apps/desktop/src/lib/a2ui/homeAdapters.test.ts`、`tests/ui/chat-event-trigger.spec.ts`、`tests/ui/agent-home.spec.ts`。

## 93. 模型请求的传输抖动要在同一次生成内吞掉，连接预算要容得下真实握手

（2026-12-12，Session `s-20261031-dsvv`：该会话请求 opencode-go 总是超时，换其它 agent 客户端却稳定。）本机走本地代理访问 opencode.ai，TLS 握手常驻 3–6s，并间歇被重置。undici 默认连接超时 10s 把「慢」变成 `UND_ERR_CONNECT_TIMEOUT`；Runner 的传输重试原先只覆盖「工具执行之后」的再次生成，首轮直接失败就交给外层 1s 固定退避的整轮重试——一次几秒的网络抖动因此表现为用户可见的失败。同类客户端的做法是客户端只连本机网关，由网关在任何字节写出前重试上游，体验上「一直可用」。

规则：
- 每次父级原生生成都在**输出任何内容之前**吸收瞬时传输失败（连接超时、TLS 重置、5xx、无状态码的限流文案），保持同一份上下文重发，不重放已执行的工具。
- 吸收有总时长预算（默认 45s）与次数上限（默认 6 次）双重约束，退避按指数增长并把最后一次等待裁剪到剩余窗口，超过即交回外层失败切换，不能无限等待。
- 429 仍走原有的提供商提示退避；首 token 超时已经消耗过一整份耐心，不再原位重试。
- 连接超时属于传输策略而不是业务超时：模型流量注入专用的 dispatcher（连接 30s、keep-alive 复用），只对 provider 请求生效，渠道上传、MCP 等其它出站流量保持各自策略；Bedrock 使用 AWS SDK，不注入。
- 判断「超时」要看真实握手耗时（`curl -w '%{time_connect} %{time_appconnect}'`、`scutil --proxy`），不要凭「我的请求也慢」推断上游故障。

（同日第二次事故：自定义模型保存后所有请求报 `Connection error.: http2.connect is not a function`，开发态 `tsx` 复现不了。）两个条件同时成立才会炸：(a) `undici` 当时是 devDependency——发布适配器（`scripts/svelte-adapter-node-sqlite.js`）只把 `dependencies` 外置，其余依赖全部打进产物，打包后的 undici 拿不到 `node:http2`，回退成 `{ constants: {} }`；(b) undici 8 的 `buildConnector` 默认 `allowH2 = true`，会协商 ALPN `h2` 并走 `client-h2.js`，而全局 fetch（Node 内置 undici）默认只走 HTTP/1.1。规则：**运行时才需要的包只能放在 `dependencies`**；给 provider 换 transport 时必须显式 `allowH2: false`，与既有行为一致。排查手法：报错只在构建产物出现、`tsx` 直跑正常时，先在 `build/` 里搜被内联的第三方标记（如 `http2 = { constants: {} }`），再看导入是 `from 'undici'` 还是已内联。

守卫：`providers/modelFetch.test.ts` 断言 dispatcher 的 `allowH2 === false`，并断言 `undici` 出现在 `dependencies`、不在 `devDependencies`（防止被重新内联）。

守卫：`core/runnerModelRetry.test.ts` 覆盖窗口耗尽、首 token 超时与 429 分流；`core/runner.test.ts` 经真实 Runner 验证首轮连接重置在同一次生成内重发同一上下文并正常回复；`providers/modelFetch.test.ts` 用本地 HTTP 服务验证 dispatcher 真实生效、调用方自带 `fetch` 与 Bedrock 不被覆盖。

## 94. 命令超时不能算作持久准备“结果未知”，后台进程也不是一次性任务

（2026-12-16，用户会话中 `sh ff-install.sh` 等下载安装慢命令超时，会话直接显示失败。）根因有两层：Bash 的 `execCommand` 与 Host Bash 在超时后 reject 普通 Error；该异常发生在 `piPreparationEffects.run` 写入 `intent` 之后，被包装成 `PiPreparationRecoveryError("Preparation stage ... outcome is unknown")`。同时沙箱准备原先在 `execute()` 内进行，准备失败也会污染 intent。另一方面，用户想要的“后台慢慢跑，过会儿 AI 自己看结果”被误当成一次性定时任务问题；它实际需要一个随服务存活的进程监督器，并在完成后延续原会话。

规则：
- 命令自身的 `timeout` 是确定的终态：返回结构化 `{ code: 124, timedOut: true, timeoutSeconds, stdout, stderr }`（保留超时前输出），由工具结果告诉模型，不允许抛进意图/收据的未知恢复分支。owner Stop 才按取消传播，`ToolExecutionTimeoutError` 是独立的运行时硬上限原因。
- 无副作用准备（如沙箱可用性检查、命令包装）必须通过 `preparationEffects.run(..., { prepare })` 在写 `intent` 之前完成；准备失败直接作为已知拒绝返回，既不写 intent 也不伪造 receipt。真正的持久副作用仍在 intent 之后执行，普通失败继续保留未知恢复语义。
- 后台进程由服务端监督（SQLite 记录意图/状态、detached 进程组、日志与退出码文件），不得复用一次性 `runtimeTask` 或 watched event 文件。按调用键幂等去重，显式 kill 不通知；会话忙碌或等待审批时延后完成续报。续报控制消息用 `turn_only` 进入当前轮而不污染未来上下文，助手答复保留 `standard` 并在投递前落库以便重试不重跑模型。
- 重启协调先核对 PID 身份（进程启动时间）：匹配的宿主进程才接管，缺失/不匹配标记未知并保持进程存活；沙箱进程不能跨服务存活，必须回收。会话过期清理与显式删除都要删掉任务行与日志。

守卫：`src/lib/server/agent/tools/bashTimeout.test.ts`（结构化超时、准备先于 intent、取消传播与恢复语义）、`src/lib/server/agent/backgroundJobs/backgroundJobs.test.ts`（启动/日志/去重/终止/忙碌延后/答复重试/重启接管与身份核对/会话清理/Bash 后台工具面）、`src/lib/server/app/sessionMaintenance.test.ts`（回收站清理端口）与既有 `bash-output` / `hostBashExec` / `executionBackend` / `preparedTool` / `bashApprovalWait` / `toolRuntime` 回归。

## 95. 隐藏类规则被后置同专用度的作用域规则覆盖

（2026-12-25，用户反馈右侧小程序里的 MD Preview 只显示上半屏，下方约三成是黑块。）切换小程序时 `.artifact-file-surface` 已带上 `class:is-hidden={miniAppActive}`，但面板内联样式 `.artifact-panel .artifact-file-surface { display: flex }` 与全表共享的 `.artifact-file-surface.is-hidden { display: none }` 专用度相同（都是 0,2,0），前者在样式表里更靠后，赢了层叠：文件表面仍作为纵向 flex 项参与分配，和小程序视图（`flex: 1 1 auto`）一起瓜分 `.project-panel-body` 的高度，下方空文件表面渲染为空白黑块；小程序自身的 `position: fixed` 主题按钮也被压到 iframe 视口底部而非面板底部。

根因：给作用域区块补写基础布局规则时，没有同时检查该元素在别处已有的状态类规则（`display: none`）会被同专用度后置规则覆盖。守卫只匹配了共享 `.artifact-file-surface.is-hidden` 规则存在，没约束作用域基础规则不得覆盖它。

规则：
- 在 `.artifact-panel` 等作用域区块重新声明元素的基础 `display` 时，凡该元素还有 `.is-hidden` / `.hidden` 状态类，必须在该区块内后置补一条同专用度的 `.作用域 .元素.is-hidden { display: none }`（参照 `.artifact-panel .artifact-browser-column.is-hidden`）。
- 仅靠全局共享的隐藏规则不够：同专用度、后出现的作用域规则就会赢。
- 布局问题先量真实 DOM 盒模型（各 flex 项的 `display` 与 rect），不要只看类名已挂上。

守卫：`apps/desktop/src/chat-ui.test.mjs` 的 Mini App 面板用例新增断言 `.artifact-panel .artifact-file-surface.is-hidden { display: none }`；`tests/ui/miniapp-panel-fill.spec.ts` 验证打开 MD Preview 后文件表面 `display: none`、高度为 0，iframe 底边与面板 body 底边对齐。

## 96. 服务端字节判定的文本优先于扩展名猜测，行号不能成为可选中文本

（2026-12-25，用户反馈文件面板里 `.env.example`、`go.mod`、`go.sum`、`Makefile` 打不开，且复制代码时把行号一起复制了。）两个症状同属“已经拿到的权威信息没有被渲染层采用”：

(a) `readProjectFile` 已按首段字节把文件判为 `text` / `binary` / `oversized`，但 `matchViewer` 只看文件名扩展就返回 `system`。未知扩展的文本文件于是跳过 `CodeViewer` 分支，落入 `SystemOpenCard`；而卡片原因三元式只区分了 `binary` 与 `else`，把 `status: "text"` 误显示成「文件超过预览上限 · 485 B」。规则：Project 文件的预览状态由服务端字节判定为准，`matchViewer` 接收可选的 `preview`，只有 `binary` / `oversized` 才落到系统卡片；文本内容为空也要按 `status === "text"` 进入 `CodeViewer`（`hasActiveText`），不能用内容真值判断，否则空文本文件同样会被错标为超限。

(b) `CodeViewer` 的行号是 `<button>` 里的真实文本节点。即使写了 `user-select: none`，WebKit 选中跨行内容时仍会把行号文本纳入选区与剪贴板。规则：行号用 `::before { content: attr(data-line-number) }` 生成，按钮内不保留文本节点；复制成功态同样通过属性切换生成内容，保证选区只包含代码正文。

守卫：`apps/desktop/src/lib/artifacts/viewerRegistry.test.ts` 覆盖 `.env.example` / `go.mod` / `go.sum` / `Makefile` 的 `text` / `binary` / `oversized` / 无预览四态；`apps/desktop/src/chat-ui.test.mjs` 断言面板把 `preview` 传入 `matchViewer`、代码分支使用 `hasActiveText`、系统卡片只在 `oversized` 时显示超限，以及 `.code-line-number` 为空按钮并配合 `::before` 生成行号。

## 97. `fill-mode: both` 的 translate 动画残值成为 fixed 包含块

（2026-12-26，用户反馈文件列表右键菜单看不到。）`FileContextMenu` 渲染在 `.artifact-panel` 内并用 `position: fixed` 对齐鼠标；但面板入场动画 `motion-inspector-in` 用 `translate: 12px 0 → 0 0` 且 `animation-fill-mode: both`。动画结束后计算值仍为 `translate: 0px`（不是 `none`），按 CSS 规范非 none 的 `translate` 会让元素成为 `fixed` 后代的包含块：菜单 `left: 1182px` 实际落在页面的 `1182 + 面板左缘 1116 = 2298px`，超出视口不可见。

规则：
- 面板内任何 `position: fixed` 浮层（右键菜单、遮罩、tooltip）一律 Portal 到 `body`，不要依赖祖先没有 transform/translate；这是 pitfall #69 的另一条触发路径。
- 入退场 keyframe 使用 `translate` / `transform` 搭配 `fill-mode: both` 时，必须假设动画结束后仍留包含块与 stacking context；不要只在动画过程中排查。
- 调试这类“菜单好像没打开”现象先量实际 `getBoundingClientRect()` 与 `style.left`、点击 `clientX` 的差值，并检查祖先计算后的 `translate/scale/rotate/animationName`，不要只看 `transform`。

守卫：`apps/desktop/src/chat-ui.test.mjs` 断言 `FileContextMenu.svelte` 使用 `bits-ui` 的 `<Portal to="body">` 及 `motion-inspector-in` 残值；隔离预览在 WebKit 对文件树与改动列表真实右键，验证菜单 `x` 等于点击坐标。

## 98. 后台续报被折叠成主回答，并靠上轮 summary 回填成重复回复

（2026-12-26，用户会话 `s-20261226-qcjm`：页面上同一段主回答出现三次。）根因是两层叠加：后台任务完成触发的续报运行（`backgroundConversation.ts`）没有 user 消息，直接往同一会话追加 assistant 行；`conversationProjection.agentDisplayMessages` 把无 user 间隔的连续 assistant 条目都当作同一轮续写，结果主回答 + 两条续报被拼成一条，两条续报 metadata 行找不到自己的 Agent 条目。随后占位分支继承上一轮 user 的 `runId` 作为 `traceRunIds`，尾部又把 `runSummaries.finalText` 回填进空内容，把主回答原文复制到每个孤立行。

规则：
- 同一轮内多个标记 `final` 的条目仍合并成一个回答容器（同一 runId、审批恢复沿用挂起 runId、预算续写都在同一 runId 内）；但已提交终态后，来自新 runId 的独立运行（后台任务续报、独立尝试）必须 `flushAssistant()` 另起展示消息，各自匹配自己的 metadata 行。
- 找不到 Agent 源的占位行不得用上一轮 `runSummaries.finalText` 回填内容；summary 只能回填绑定在本 run 上的消息（状态/错误字段保留供未完成行使用）。
- 多个 metadata 行声明同一个 `sourceEntryId` 说明旧投影曾误绑定；只有创建时间不早于源条目时间的声明才有效，其余重新按顺序匹配并持久化修复绑定。

守卫：`src/lib/server/app/conversationProjection.test.ts` 的 “a separately recorded background continuation…”“a background continuation after an errored run…”“duplicate stored sourceEntryId claims repair…”“an unbound assistant row never replays the turn summary…” 用例。

## 99. 消失的项目根留下永久「文件缺失」技能卡片，顶部筛选控件右缘被裁切

（2026-12-29，用户反馈技能页「我的能力 193」里 Talkshow 项目下 88 张「不可用 · 文件缺失」卡片，且不会自动清理。）根因两层：

(a) `skill_installations` 只记录安装收据，项目目录/外置 iCloud 文件夹被移动或删除后，收据仍在；`getOverview()` 曾有意把所有磁盘上找不到的 managed 收据都渲染成 `health: "missing"` 卡片，且没有任何自动对账，于是过期收据无限累积并虚增分类/来源计数。规则：文件系统权威，但“找不到”必须区分证明删除与读取失败——在可读、未截断的根下 `lstatSync(entryDir)` 返回 `ENOENT`/`ENOTDIR` 时直接删除收据并把其 active distribution 标为 `removed`，绝不留下幽灵卡片；`EACCES`/`EPERM` / 未读全的根一律保留收据，避免瞬时卸载抹掉来源与基线。内置 Skill 的可恢复占位卡（`builtin:<id>`）不是安装收据，继续保留。

(b) 技能页右上角搜索框与筛选/排序下拉紧贴容器右缘，`.skills-filter-controls` 为 `flex: none`、`.skills-source-filter` 为固定 basis，控件在桌面 WebView 下越过内容卡片右内边距被裁掉右框与箭头；异常状态标签 `.installed-skill-state` 又一律用 `--online` 绿色，让「文件缺失」看起来像正常。规则：工作区顶部工具与筛选控件必须 `min-width: 0` / `max-width: 100%` 且允许收缩；桌面 WebView 的右侧栏会吃掉筛选栏外侧的一部分右内边距，技能页筛选栏须额外声明 `padding-right: 44px`（窄容器查询再收回 12px），确保最后一个下拉的右边框与箭头可见；状态色按 `data-health` 区分（`missing`/`broken` 用 `--danger`，`invalid` 用 `--warning`）。

守卫：`src/lib/server/skills/manager.test.ts` 覆盖单项/整项目根消失后收据与 distribution 清理、以及不可读根保留收据；桌面 `svelte-check` 与无头浏览器多宽度几何检查确认顶部与筛选控件不越界。


## 100. MOMO 选中目标后仍可能跳过派发或使用过期授权

日期词曾把行情和项目数据请求送入 MOMO 历史查询。点名不可用目标和分类失败也共用默认分派。分类等待期间的候选授权可能变化，状态查询的兜底分支还可能读到其他目标的旧回复。

规则是按查询对象识别历史查询，保留显式目标意图。分类不可用时，若无活跃请求或待选澄清且当前焦点是仍可用的 Agent 会话，就继续该焦点会话，不能落回按目标保存的旧默认会话或新建会话；没有当前 Agent 会话的普通独立请求才交给默认 Agent。点名失败、项目依赖或历史指代不明仍需单独处理。分类返回后和执行前重新核对准入权限，读取状态结果时同时核对源任务和目标。

只提供上一条用户问题会丢掉助手引入的对象。全局只取最近几轮还会让活跃目标挤掉其他目标的会话。同一项目可能有多个会话，只选中项目无法确定应该继续哪一段。决策输入按目标分别取历史，再按会话排列带时间的问答。续聊绑定具体会话，同一会话只给一个续聊选项。独立新建不能误用项目默认会话。

排查时对照路由活动中的尝试结果、原始选择、置信度和最终动作。模型全部失败时，默认分派仍可能碰巧回到正确会话，不能据此认定模型命中。共享超时必须给备用模型预留时间，测试同时覆盖首选忽略取消信号和用户主动取消。测试检查正常路径只提交一道题、运行中的任务关联对应会话、跨目标续聊后 Runner 只收到所选会话的历史。

守卫由 `superMomo/service.test.ts` 复现误判、静默改派、分类失败落回旧默认会话及撤权场景。`superMomo/router.test.ts` 断言分类失败继续焦点 Agent 会话且不新建。`superMomo/dispatch.integration.test.ts` 使用本地模拟模型检查实际分类输入、会话归属和 Runner 输出。分类期间原请求结束时，服务层必须在登记依赖后重新检查原请求状态，避免跟进请求一直排队。


「Agent 项目有哪些技术要点」中的「项目」描述主题。目录匹配只接受明确的项目选择、完整名称或别名。一般技术问题可由领域 Agent 或默认 Agent 处理。普通目标澄清提供经用户选择的默认 Agent 路径，继续原请求一次。明确指定但不可用的项目不列无关项目。守卫见 MOMO 的路由、服务及桌面连续对话测试。


## 101. MOMO 大历史下分页、检索与流式写入的隐性上限

（2026-12-30，第一性原理性能审查与临时库基准。）根因四层：

(a) `pageRequestGroups` 对每页 50 组逐组执行子请求、消息、尝试、澄清查询，且缺 `(scope_key, parent_request_id, first_send_seq)`、`entry_clarifications(request_id)`、活动按类型和请求查找的索引；历史越大单次首页越重。

(b) `nextRequestSeq` 的 `MAX+1` 与 INSERT 不在同一写事务，多个连接可能拿到同一序号；`createRequest` 现整体包在 `BEGIN IMMEDIATE` 中。

(c) 流式回调每个 token 调用 `updateRequest` 重写整行并追加携带累计 `fullText` 的 `request_delta` 事件，长回答写入随长度超线性增长；现改为 100ms 合并、单列更新与增量/替换紧凑事件，终态前取消定时器并关闭流式通道，停止结果未知时也关闭，避免后台运行继续写终态行。

(d) 检索先 `listRequests(limit:500)`、`listActivities(limit:500)` 再在内存按日期/关键词/类型过滤，超过 500 条的最新记录会遮住旧命中；服务端撤权过滤也只读最新 500 条请求，旧命中可能漏过目标授权。规则是所有可选过滤在 SQL 条数限制前下推，命中后按引用 `requestId` 批量取回请求再做实时授权；任务证据从同一请求映射读取。

MOMO 执行适配器从 Runner 的 `assistant_message_event/text_delta` 接收正文。只监听 `respond` 会漏掉正常流式回答。预览与最终回复分别处理，避免把工具前的正文或失败草稿当成最终答案。真实 Runner 集成用例在模拟模型输出首段后暂停，通过历史 API 验证正文在任务结束前可见。

守卫：`store.test.ts` 的并发句柄序号唯一、分页批量组装、流式单列更新用例；`service.test.ts` 的流式合并/替换/终态清理与路由耗时指标用例；`search.test.ts` 的超过最新 500 行检索与撤权隐藏用例；`routeClassifier.test.ts` 的 Provider failover 共享截止时间用例。未覆盖：真实 Provider 网络错误与旧库迁移后的实际查询计划（新增索引均为 `IF NOT EXISTS`，由下次打开连接幂等创建）。

## 102. MOMO 终态投递等待在途写入被拖住，迟到编辑覆盖最终答案

（2027-01-01，长任务提前反馈收口审查。）最终回答交付前等待进度/阶段摘要写入，会让一个限流或慢渠道编辑把终态拖满数秒；而在途编辑晚于终态返回时，又会把刚写好的最终答案覆盖回旧进度或摘要。

规则：
- 终态先取得所有权：seal 进度与摘要状态（设置 `terminal`、停止刷新与定时器，记录 `terminalText` 或独立消息的短指针），不等待在途 `editText`/`sendText`；`deliverNotice` 只等待平台 indicator，不等待正文写入。
- 迟到的进度或摘要编辑在每次 `await` 返回后检查终态；若终态已独占绑定消息，重新 `editText` 修复为最终文本；若终态走独立新消息，则把迟到消息改成短指针，不复制第二份完整答案。
- 关闭阶段摘要、切换摘要模型或目标撤权时立即 `revalidateLiveReplies()`，失效的进行中摘要停止生成并撤回已展示内容。

守卫：`workFeedback.test.ts` 延迟进度编辑与终态耗时断言；`liveReply.test.ts` MR-07b/MR-07c/MR-09d 迟到摘要与配置变化撤下用例。

## 103. MOMO 入站媒体只挂临时 workState 会在排队、插队与澄清后丢失

（2027-01-01，附件链路审查。）入站附件与图片原先只保存在临时 `workStates`，而合并队列补充、运行中 `steer`、澄清恢复与终态清理各有生命周期；补充请求的附件没有合并进父请求，`steer` 链路也丢弃图片，导致模型实际没有收到用户发来的文件。

规则：
- `SuperMomoService` 使用独立 `pendingMedia` 保存每个请求的 `InboundMedia`，`runAttempt` 从它读取；终态、取消、过期或澄清失效时清理，不依赖可能被清理的 `workState.media`。
- 排队补充合并时同时合并 `attachments`、`imageContents` 与 `workspaceDir`，把合并后的附件引用写回父请求 `entry_requests.attachments`。
- `steer` 从 service → executor → runner 全链路传 `media`：executor 校验并落盘附件，Runner 将图片内容与附件路径加入 user 消息；被拒绝或失败时如实告知且清理临时媒体。
- 澄清恢复沿用原请求的 `pendingMedia`。桌面 MOMO 目前没有上传入口，不伪造附件支持。

守卫：`service.test.ts` 排队补充/steer/澄清媒体用例，executor 与 Runner 的媒体输入测试。

## 104. 停止命令多套语法、重复通知与取消结果映射

（2027-01-01，超级入口停止路径审查。）Telegram 单独拦截 `/stop`，其他入口与 App 的快速停止条件不一致；`stopRequest` 与 `stopActiveRequest` 各发一次通知，同一次停止可能收到两条提示；取消的工作结果被映射为非中止状态，平台工作标记与任务语义不一致。

规则：
- 所有入口共用一个 `isEntryStop` 判断（支持 `/stop`、`停止`、`停止当前任务` 及尾部说明），带真实附件/图片的请求不走无附件快速停止。
- 通知只由 `stopActiveRequest` 发一次：排队、等待审批、运行中无 inflight、未知结果各自一条；`stopRequest` 不再追加或再次投递。
- 取消任务的交付 outcome 统一映射为 `aborted`，让平台 indicator 与状态一致。

守卫：`service.test.ts` 停止单通知与 `aborted` outcome 用例、路由入口停止空白字符用例。

## 105. 渠道投递耗时混算 outbox 排队/重试，飞书阻塞不可见

（2027-01-01，投放耗时与飞书 outbox 审查。）`timings` 只记录请求完成时间，无法区分最终渠道写入耗时、业务层限流重试与 outbox 队列阻塞；飞书 `sendText` 经持久化 outbox，`editText` 直接调用 API，两者延迟口径不同，重试和慢排队也缺少结构化日志。

规则：
- 请求 `timings` 拆分 `deliveryMs`、`channelSendMs`、`deliveryAttempts`、`deliveryRetries`、`outboxAttempts`、`outboxQueuedMs`、`outboxSendMs`，业务重试等待不算入渠道调用时间。
- `SqliteOutbox.enqueueWithMeta` 返回尝试次数、排队、发送与总耗时；`onTelemetry` 报告重试调度、成功与终态失败；飞书记录 `outbox_retry_scheduled`、`outbox_delivery_slow` 与 `outbox_delivery_failed` 日志（不记录消息正文）。
- 修改渠道耗时口径时同时核对 `sendText` 与 `editText` 两条路径，避免把 outbox 等待错误归因给模型或业务重试。

守卫：`outbox.test.ts` 重试元数据与遥测用例、`service.test.ts` 投递耗时用例、`liveReply.test.ts` 业务重试用例。

## 106. 路由分类器为同一默认文本模型重复尝试

（2027-01-01，路由候选审查。）用户把配置好的决策模型设为默认文本模型后，`resolveSuperMomoRouteProviders` 先加入配置的 `LlmDecisionProvider`，又无条件追加默认文本模型 Provider；两者实际是同一模型，失败时会用同一凭据重复请求并浪费预算。

规则：追加默认文本模型前用 `LlmDecisionProvider.matchesModel(selection.model)` 判重；相同 provider/model 不再追加，配置了其他决策模型时仍保留默认文本模型作为后备。

守卫：`routeClassifier.test.ts` 的配置模型与默认文本模型相同只返回一个候选用例。

## 107. 项目对话入口依赖 ProjectTree 挂载后的目录副作用

（2027-01-01，通知中心项目对话入口审查。）项目目录 `projectsStore.projects` 原本只由 `ProjectTree` 挂载/拉取时填充；侧栏折叠（`ProjectTree` 未挂载）或通知中心、搜索、计划续跑、会话恢复等入口直接 `selectProject` / `selectProjectSession` 时目录为空，`ProjectDetail` 落到“连接你的真实工作目录”欢迎空态；同根因还包括重连恢复项目时未设置 endpoint、项目已删除仍激活项目面板。

规则：
- 项目目录属于共享 store 状态：按 endpoint 缓存、去重请求并用 generation 守卫；`ensureProjectsLoaded` / `refreshProjects` 为唯一加载入口，`ProjectTree` 只调用 `refreshProjects`。
- `selectProject(id)` 返回 `Promise<boolean>` 表示目录中是否存在该项目；所有项目导航入口（通知中心、搜索、计划、Durable 面板、MOMO、导航恢复、重连恢复、项目区打开）await 其存在性，缺失时给出反馈或回退，不得留下挂空的 `selectedProjectId`。
- 重连恢复项目前校验 endpoint 与连接代次，项目已被删除则回退到普通会话，不恢复项目面板。

守卫：`projectsStore.test.ts` 无侧栏树挂载时选项目用例、`chat-ui.test.mjs` 恢复已删项目回退用例、`tests/ui/notification-project-open.spec.ts`。

## 108. MOMO 通用进度文案与排队状态误导

（2027-01-02，桌面 MOMO 反馈审查。）分类期间请求状态是 `queued`，界面直接映射成「排队中」，只有一条消息也像在等前序任务；Bash 进度把模型标签经窄白名单过滤后回退成「执行命令」，没有任何具体动作时还生成与请求无关的填充句，阶段摘要也缺少明确的泛化状态拦截。

规则：
- `queued` 且 `waitingReason === "routing"` 显示「正在选择助手」；等待原因只展示人类可读映射（如等待前一项任务完成），不得把 `waiting_for_request:` / `waiting_for_session:` 等内部代码直接放进界面。
- 进度动作只接受具体的公开动词短语，允许中英混合但阻断路径、参数、数字长串与凭据词；Bash 标签优先取模型描述，缺失或不安全时按命令映射到固定分类（安装依赖、运行测试、构建项目等），仍无具体动作时保持静默，不输出「正在执行命令」或通用填充句。
- App 与 Bot 的进度与摘要都不得输出泛化状态；`progressSentence` 无步骤且无已完成查询时返回空串，调用方跳过写入。
- 阶段摘要提示词与输出校验同时拒绝泛化状态文案。

守卫：`channelAdapter.test.ts` 公开动作与静默用例、`toolDisplay.test.ts` 命令分类用例、`workFeedback.test.ts` 泛化步骤静默用例、`liveReply.test.ts` 泛化摘要拒绝用例、`super-momo-composer.test.mjs` 路由状态与等待原因用例。

## 109. MOMO 路由把结构化状态再包成字符串，误新建会话后原因标签还误导

（2027-01-02，微信 MOMO 路由排查。）「那算了 我不试用了」被判定为 `new_A1`（`confidence=0.46`），路由新建了默认 Agent 会话。回放确认聚焦会话 S1 及两轮 RWKV 对话已正确传入，但 TypeSafe JEV 把整段状态 JSON 再作为字符串塞进 `state.request`（双重编码）；路由记录只保存 choice/confidence，没有概率和上下文规模，无法判断模型为何误选；模型选择新建会话的 reason 仍写成 `explicit_new_session`，容易误判为显式新会话。

规则：
- JEV provider 收到可解析为 JSON 对象的决策状态时按结构化字段发送；仅纯文本上下文包装为 `{ request }`。路由状态本身是 JSON，必须保持结构化。
- 路由分类 trace 记录 choice、confidence、probabilities 与上下文规模（estimatedTokens、serializedBytes、truncated、focusedTurns、historySessions、choices）；完整决策请求只在 `MOM_LOG_VERBOSE=1` 时输出。
- 模型选择的 new session 使用 `semantic_new_session`；`explicit_new_session` 只用于用户明确要求新会话。
- 存在聚焦 Agent 会话时，低于置信度阈值的普通 Agent 续聊与默认 Agent 新会话选择返回 `null`，交给路由默认连续性逻辑沿用当前聚焦会话；显式专家 Agent 目标、Project 路由与控制动作保留原有置信度/澄清规则，避免破坏领域路由与临时路由安全。
- 路由等待期间不发送「我在核对这条消息…」之类填充进度；无具体动作保持静默。
- 路由 state 顶层给出 `currentSession`，指令明确要求对「那算了」「不试用了」「好的」「继续」这类短回复结合最后一条助手发言、`secondsSinceLastReply` 与本地时间判断是否续聊当前会话。

守卫：`typesafe.test.ts` JSON 状态结构化用例、`routeClassifier.test.ts` Jev 请求结构与低置信度拒绝用例、`service.test.ts` 低置信度 new_A 沿用聚焦会话用例、`workFeedback.test.ts` 路由等待静默用例；`scripts/momo-route-jev.ts` 可用于手动重建和校验 JEV 请求体。

## 110. 并发首次选择默认 Agent 留下空会话

同一入口的两条请求同时选定默认 Agent 时，派发分别创建了会话，随后才让后来的请求采用已登记的默认会话。两条请求虽然用同一个会话执行，实际会话列表仍留下一个空会话。

同一入口和目标的首次隐式派发共用在途创建。显式新建及独立任务各自准备会话。回归用例同时核对两个请求的执行会话和实际存储中的会话列表。见 [派发集成测试](../src/lib/server/superMomo/dispatch.integration.test.ts)。

## 111. 迟到的插队请求可能启动新执行或注入后继运行

路由期间原任务可能已经结束。原任务成功时，同主题补充可以成为原会话的新一轮。失败、取消或结果未知时保留提示，不启动业务执行。

附件准备期间同一会话也可能切换运行。插队开始准备前和真正注入前都必须核对原运行 ID。见 [并发验收](../src/lib/server/superMomo/routingConcurrency.acceptance.test.ts) 和 [派发集成测试](../src/lib/server/superMomo/dispatch.integration.test.ts)。
