# Molibot Docs

This directory is organized by document purpose first, then by topic. Start with [the feature overview](features/) when you want to understand what Molibot can do today.

`docs/agent-dev-series/` and `docs/superpowers/` are maintained as standalone collections and keep their existing internal structure.

Archived material lives under `archive/`: quarterly root-record archives (`prd-archive-YYYY-QN.md`, `features-archive-YYYY-QN.md`, `changelog-YYYY-QN.md`) plus subdirectories for superseded/delivered standalone documents (`archive/requirements/`, `archive/designs/`, `archive/guides/`). Archived content is frozen history, not authority for current behavior.

## Directory map

| Directory | Use for |
| --- | --- |
| `features/` | User-facing capability explanations, starting points, and current boundaries. |
| `guides/` | Operator and developer guides for using, configuring, deploying, and extending Molibot. |
| `requirements/` | Planned product scope, MVP boundaries, and acceptance-oriented requirements. |
| `adr/` | Accepted architecture decisions and the reasoning behind them, for decisions that outlive any one feature. |
| `designs/` | Durable architecture, technical designs, and system proposals. |
| `research/` | External research, market notes, competitor analysis, and background investigation. |
| `reviews/` | Durable technical review conclusions and post-analysis reports. |
| `work/` | Time-bound implementation plans, handoffs, progress trackers, implementation-linked reviews, and audit evidence. Not a stable product-documentation entrypoint. |
| `reference/` | Raw provider documentation, prompt captures, API examples, and other source material. |
| `articles/` | Long-form publishable articles and drafts. |
| `images/` | Shared diagrams and image assets. |
| `archive/` | Historical changelog, feature, and PRD records. |
| `agent-dev-series/` | Agent development article series. |
| `superpowers/` | Superpowers planning, specification, and review documents. |

## 开发与界面规范

- [开发与验证指南](guides/development-workflow.md)：实现、修复、持久化、定向验证与记录维护。
- [设计规范](../DESIGN.md)：视觉与交互核心约定，含主题、布局、动效和页面专项入口。
- [Pitfalls](pitfalls.md)：按模块分类的事故索引与完整复盘。

## Common entrypoints

### Features

- [Personal Agent and Memory](features/personal-agent-and-memory.md)
- [Channels and Surfaces](features/channels-and-surfaces.md)
- [Tools, Skills, and MCP](features/tools-skills-and-mcp.md)
- [Pi 扩展](features/pi-extensions.md) — 对话安装、设置管理、原生终端与兼容边界
- [Automation, Approvals, and Sandbox](features/automation-approvals-and-sandbox.md)
- [Scheduled Task Execution and Recovery](features/scheduled-task-execution-and-recovery.md)
- [Desktop Project Workspace](features/desktop-project-workspace.md)

### Planned and requirements

- [Assistant Capability Matrix](requirements/personal-assistant-capability-matrix.md) — the single four-state current-status source
- [Personal Agent 工作首页 UI](designs/agent-home/personal-agent-dashboard-ui-spec.md) — 已确认的日报、选题、审批与执行概览布局；包含参考图、数据接线与定向验收，待实施
- [Personal Agent：授权事项的持续跟进与交付](requirements/proactive-assistant-v1-spec.md) — 三阶段 PRD，Phase One 已批准实施；[Phase One 实施 Spec](designs/agent-runtime/personal-agent-follow-up-spec.md)（看板任务的跟进运行模式）
- [任务看板与 Agent／Team 自主执行 Spec](requirements/autonomous-loop-and-trigger-sources-spec.md) — 已确认产品方案，尚未实施；升级计划页，手动创建 Todo，单 Agent／串行 Team 自主执行，保留旧计划语义；trigger 插件后续单独实施。
- [Automatic Durable Execution PRD](requirements/automatic-durable-execution-prd.md) — long-task foundation, partially delivered
- [Pi capabilities integration spec](requirements/pi-capabilities-integration-spec.md) — phased Durable kernel replacement, Deferred responses, Codemode and optional image backend
- [Pi capability completion spec](requirements/pi-capability-completion-spec.md) — approved ordinary-task recovery, MCP OAuth, Codemode model API and extension runtime interfaces; [Issue #64](https://github.com/gusibi/molibot/issues/64)
- [Pi 扩展安装、管理与运行兼容](requirements/pi-extension-compatibility-spec.md) — 已确认的官方 Pi 终端宿主、执行归属与兼容验收范围
- [Durable wakeup queue and executor hardening](requirements/durable-wakeup-queue-and-executor-hardening.md) — SQLite 唤醒队列、事务内入队、租约与错误分级；[technical design](designs/agent-runtime/durable-wakeup-queue-and-runtime-hardening-spec.md)
- [Permission Modes PRD](requirements/permission-modes-prd.md) — Plan/Manual/Accept/Auto session scope
- [Feature verification automation](requirements/feature-verification-spec.md) — isolated instance, scripted model, `verify:feature`, and the [UI/native coverage manifest](../tests/ui/COVERAGE.md)
- [Project Automations PRD](requirements/project-automations-prd.md) — Project-scoped periodic Runtime Tasks
- [Artifact Panel PRD](requirements/artifact-panel-prd.md) — shared artifact registry and inspection
- [Plugin-owned Settings PRD](requirements/plugin-owned-settings-prd.md) — plugin contract reference migration
- [Mini App Platform Roadmap](requirements/miniapp-platform-extension-roadmap.md) — platform extension direction
- [Multi-Agent Room Spec](requirements/multi-agent-room-spec.md) — long-lived Desktop conversations with configured Agent participants
- [超级入口的主对话、历史检索与 Agent / Project 路由 V1](requirements/super-entry-routing-v1.md) — 草案：独立模块使用 SQLite 保存主对话和历史活动，复用现有运行时，支持全文检索、三层记忆和并行回复，待评审
- [MOMO 连续发送、语义路由与会话复用](requirements/momo-routing-concurrency-spec.md) — 入库顺序、消息关联和 17 项并发验收。
- [MOMO 长任务的原地更新与阶段性摘要](requirements/momo-live-reply-spec.md) — 一问一条动态回复、可选小模型摘要、并行隔离和终态保护。
- [OpenConnector plan](requirements/openconnector-cloudflare-and-molibot-plan.md) — third-party integration gateway
- [Realtime avatar conversation plan](requirements/realtime-avatar-conversation-plan.md) — draft proposal, not scheduled

### Architecture and operation

- [会议纪要小程序使用与配置指南](guides/miniapps/meeting-notes.md) — 模型/ModelScope 配置、系统音频回环、实时字幕浮窗、导入、翻译与打印导出
- [编写 Mini App](guides/miniapps/authoring.md) — manifest、工具、HTTP、宿主设备能力与数据升级契约
- [Architecture decisions (ADR)](adr/)
- [Pi runtime upgrade and rollback](guides/pi-upgrade.md) — 1.4 compatibility, execution database backups and service cutover
- [Pi Codemode integration validation](reviews/pi-codemode-integration-validation.md) — shared authorization, approval continuation, execution isolation and input measurement
- [pi-mono upgrade assessment](reviews/pi-mono-upgrade-assessment.md)
- [Market positioning research](research/market-positioning.md)
- [V1 architecture (archived)](archive/designs/v1-architecture.md)
- [Agent redesign](designs/architecture/agent-redesign-v2.2.md) (earlier revisions archived: [v2.0](archive/designs/agent-redesign-v2.0.md), [v2.1](archive/designs/agent-redesign-v2.1.md))
- [Agent runtime designs](designs/agent-runtime/) — execution flow, event timeout/retry, approval convergence
- [Durable wakeup queue and runtime hardening spec](designs/agent-runtime/durable-wakeup-queue-and-runtime-hardening-spec.md) — SQLite 唤醒队列、事务内入队、heartbeat/CAS 硬化与 pi-durable 对照
- [Memory design](designs/memory/memory-usage-trace-and-feedback.md)
- [Channel message architecture](designs/channels/message-architecture-and-presentation.md)
- [Prompt designs](designs/prompt/)
- [Sandbox research](research/sandbox/) — subagent sandbox, sandbox approval optimization
- [Research](research/) — memory systems, market positioning, Hermes/OpenClaw notes
- [Sandbox designs](designs/sandbox/)
- [Plugin guides](guides/plugins/) — [manifest design](designs/plugins/plugin-manifest.md), [plugin contract](guides/plugins/authoring.md), [plugin authoring](guides/plugins/plugin-authoring.md)
- [Pi extension server runtime](guides/pi-extension-runtime.md) — supported methods, ownership, cancellation and model-call limits
- [Subagent execution and failure recovery](guides/subagent-execution.md)
- [Deferred tool guide](guides/tools/deferred-tool-authoring.md)
- [Permission modes × sandbox policy](guides/permission-and-sandbox-modes.md)
- [Call trace guide](guides/trace/call-trace.md) · [Trace design](designs/trace/)
- [Operations / remote control](designs/operations/control-daemon.md)

## Filing rules

- Put new stable documentation in the directory that matches its current purpose, not only its feature area.
- Put explanations of shipped, user-visible behavior in `features/`; link from those pages to relevant guides and durable designs.
- Put time-bound execution plans, handoffs, progress trackers, screenshot audits, and implementation-linked review material in `work/`.
- If a process document becomes a durable decision, extract or move the durable conclusion to `requirements/`, `designs/`, `reviews/`, or `features.md`; do not make `work/` a dependency for normal use.
- If a document changes purpose, move it instead of duplicating it.
- Keep raw API examples and copied prompt/provider material under `reference/`.
- Keep publishable prose under `articles/`.
- Keep the repository's domain glossary under [`reference/CONTEXT.md`](reference/CONTEXT.md).
- Keep the current capability status only in [`requirements/personal-assistant-capability-matrix.md`](requirements/personal-assistant-capability-matrix.md); plan/PRD/design documents under `requirements/` and `designs/` must stay current with shipped reality or be archived via the doc-lifecycle rules.
