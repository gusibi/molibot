# UI / 原生验证覆盖清单

状态仅使用「已实现 / 部分交付 / 待验证 / 未开始」四种（与工作/生活助理能力矩阵一致）。
每一行的「负责层」说明主要断言落在哪一层；UI 层验证界面表现。

运行方式：

- 全部浏览器 UI 测试（WebKit）：`pnpm test:ui`
- 单个项目：`node node_modules/@playwright/test/cli.js test --config tests/ui/playwright.config.ts --project=webkit|chromium`
- 本次改动需要的验证：`pnpm verify:feature`
- 原生 App 核心测试：`pnpm test:app`（尚未建设，见下）

## 会议纪要转写与回听（2026-12-10）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 模拟录音经原生收包入口进入语音模型。纪要失败时保留逐字稿，只重试失败段，行动项可回听并填入 Todo 草稿 | 已实现 | Chromium、隔离运行时和本地模型 | `miniapp-meeting.spec.ts` |
| WAV 字节跨小程序进程返回，媒体请求支持字节范围。识别无语音时跳过纪要生成 | 已实现 | 隔离子进程、HTTP 与临时 SQLite | `src/lib/server/miniapps/httpRoute.test.ts`、`src/lib/server/miniapps/meetingNotes.test.ts` |
| 实际麦克风权限、外部语音模型与 Tauri 窗口回听 | 待验证 | 原生 App 与已配置模型 | — |

## 内置小程序数据可靠性（2026-12-09）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| Todo 分开显示逾期和今天到期，完成后可撤销，新增无日期任务后可在全部待办中找到 | 已实现 | Chromium + 隔离 HTTP 服务与 SQLite | `miniapp-todo.spec.ts` |
| Note 在聊天中保存消息，再从笔记返回原消息 | 已实现 | Chromium + 模拟桌面 iframe 传输、隔离 HTTP 服务与 SQLite | `miniapp-note.spec.ts` |
| Note 新建或编辑遇到 503 后保留输入，重试成功并在服务重启后保留一条记录 | 已实现 | Chromium + 隔离 HTTP 服务与 SQLite | `miniapp-note.spec.ts` |
| Prompt Box 拉取云端数据时保留已同步提示词的本地编辑，并报告保留数量 | 已实现 | 模拟云端接口 + 临时 SQLite | `src/lib/server/miniapps/promptBox.test.ts` |
| MD Preview 保留正文仍引用的图片和已上传映射，详情返回缺失图片引用 | 已实现 | 临时 SQLite + 暂存图片与模拟上传 | `src/lib/server/miniapps/mdPreview.test.ts` |

## Agent 首页「Momo 的办公桌」（2026-11-26）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 表情随真实状态的优先级（停用 > 待拍板 > 运行中 > 出错 / 离线 > 未读成果 > 夜间休息 > 初次见面 > 空闲），每个表情都有导出素材 | 已实现 | 纯函数 | `apps/desktop/src/lib/chat/homePresence.test.ts` |
| 时段问候、初次见面问候、离开时长阈值、交代句只统计真实卡片数、中英文单复数 | 已实现 | 纯函数 | `apps/desktop/src/lib/chat/homePresence.test.ts` |
| 表情素材透明底、尺寸受限、与生成器输出逐字节一致 | 已实现 | 生成器 + 临时目录 | `scripts/generate-momo-expressions.test.py` |
| 首页结构：舞台、问候、纸条输入框、紧凑在场、房间不替换表情、桌面 token 回退、无障碍降级 | 已实现 | 源码结构守卫 | `apps/desktop/src/chat-ui.test.mjs` |
| 角色动效同时列入减少动态与低性能两份降级清单 | 已实现 | 源码结构守卫 | `apps/desktop/src/motion-system.test.mjs` |
| 首页身份、舞台与两栏布局、快捷提示、最近对话、中英明暗、390px 窄窗无横向溢出、切换 Agent 与刷新后保持 | 已实现 | 浏览器 UI + 隔离会话 | `agent-home.spec.ts`、`agent-home-cards.spec.ts`、`agent-home-link.spec.ts` |
| 切换 Agent 后计数和表情归属、首张卡片到达时保留输入焦点与草稿、打开总览时记录离开 | 已实现 | Chromium / WebKit + 隔离业务记录 | `agent-home.spec.ts` 对应回归 |
| 隔离 Tauri 冷启动、860px 窄窗、头像跳转、切换 Agent、焦点和服务断连恢复 | 已实现 | macOS 隔离原生窗口 + 本地假模型 | 独立应用标识的开发构建走查 |
| Safari 首次打开、切换 Agent 后清除旧计数、返回 Momo 后恢复动态区 | 已实现 | macOS Safari 私密窗口 + 隔离业务记录 | 手动走查 |
| 当前运行实例与完整原生自动化 | 待验证 | 原生 App | — |

`chat-ui.test.mjs` 的 82 条失败与改版前日志逐项一致。`chat.spec.ts` 的 6 条失败也在改版前的 Git 版本前端重现，使用同一个隔离后端构建和本地假模型。五条等待失败或超时反馈，一条等待切回后台回复的会话。

## Agent 对话「Momo 的办公桌」二期（2026-11-27）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 纸条、实时思考表情、仅交付回合盖章、信息行位于正文下方、纯问答不盖章且没有头部行、重开历史静态显示、低性能模式及停止状态 | 已实现 | Chromium / WebKit + 隔离模型 | `momo-desk-chat.spec.ts` |
| macOS 明暗、飞书、Brutalism、Terminal、Windows 98 和主题导入后的纸条取主题消息表面，窄窗无横向溢出 | 已实现 | Chromium / WebKit + 主题计算样式 | `momo-desk-chat.spec.ts` |
| 等待审批和自定义头像 | 已实现 | Chromium / WebKit + 隔离审批与 Agent 设置 | `chat.spec.ts`、`momo-desk-chat.spec.ts` |
| 回复至多一条头部行、信息行在正文下方且窄列换行、无已读勾、过程入口不重复运行状态、输入区无只读徽章、信息文字单级变暗 | 已实现 | 源码结构守卫 | `apps/desktop/src/chat-ui.test.mjs` |
| 仅交付回合盖章（变更文件的工具、产出文件或生成素材）；仅模型连接恢复时过程入口显示恢复状态 | 已实现 | 纯函数 | `apps/desktop/src/lib/chat/transcript.test.ts`、`processPresentation.test.ts` |

## 安装与对话反馈回归（2026-11-16）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 当前可见会话完成后已读、设置页遮挡时保持未读、返回会话已读、隔离服务冷启动及重启恢复 | 已实现 | 浏览器 UI + 本地模拟模型 + 真实通知存储 | `agent-reported-regressions.spec.ts` |
| 模型发现列表的添加/移除同行与窄窗布局、上下文轮询重启及失败恢复保留 DOM | 已实现 | 浏览器 UI + 可控接口响应 | `agent-reported-regressions.spec.ts` |
| 工具输出替换保持底部跟随，手动上滚仍可中断 | 已实现 | 滚动 action | `apps/desktop/src/lib/chat/stickToBottom.test.ts` |
| 已安装目录重载保留依赖，外部同 ID 更新，拒绝安装根、祖先及符号链接别名 | 已实现 | 安装器 + 临时目录 | `src/lib/server/miniapps/install.test.ts` |
| 当前运行实例与原生安装包 | 待验证 | 原生 App | — |

## 项目文件搜索（2026-11-02）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 冷启动后上方保持搜索结果、下方显示 Markdown，连续点击切换文件、目录延迟不阻塞预览、Enter 定位长文件、文件删除报错仍保留列表、Escape 返回文件树并保留预览、切换会话与服务恢复 | 已实现 | 浏览器 UI + 隔离项目与真实文件接口 | `project-file-search.spec.ts` |

## Agent 首页与记忆审核

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 跨平台摘要信号带、单行最近对话（宽窗两条、窄窗一条）、共享会话行键盘打开与右键菜单、全部历史入口、快捷提示填入草稿、中英明暗、窄窗与隔离服务重启 | 已实现 | 浏览器 UI + 隔离会话，文案采用可控响应 | `agent-home-cards.spec.ts` |
| 单列工作台、输入区在动态区之前、审批命令、会话定位、准确执行预览、独立撤销窗口和服务恢复 | 已实现 | 浏览器 UI + 隔离业务记录 | `agent-home.spec.ts` 对应定向用例 |
| 首页待确认数量、跳转记忆中心、比较原记忆、编辑确认并回读、返回后刷新数量并保留草稿 | 已实现 | 浏览器 UI + 原记忆存储与动作 | `agent-home.spec.ts` 的 `@home-memory` 用例 |
| 原生 Tauri 窗口及当前运行实例 | 待验证 | 原生 App | — |

## 记忆概览（2026-10-31）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 长画像预览与完整阅读、来源统计、候选展开与忽略、偏好编辑、视图切换、中英明暗、窄窗及隔离服务重启后的空记录与画像缺失降级 | 已实现 | 浏览器 UI（可控接口响应） | `memory-overview-polish.spec.ts` |
| 未收录搜索与失败恢复、单条真实向量状态及高级维护入口 | 已实现 | 浏览器 UI + 隔离数据库 | `memory-uncollected.spec.ts`、`memory-vector-status.spec.ts` |
| 原生 Tauri 窗口及当前运行实例 | 待验证 | 原生 App | — |

## Agent 与渠道目录（2026-10-31）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 首屏列表、名称/描述搜索、状态与平台筛选、编辑入口、删除确认和取消焦点、Escape、中英明暗、窄窗、隔离服务重启重入、失败重试且不自动循环 | 已实现 | 浏览器 UI（可控接口响应） | `agent-channel-directory.spec.ts` |
| 加载失败状态与重试清错、切换服务后迟到响应保护 | 已实现 | Store 与模拟 transport | `directoryLoads.test.ts` |
| 隔离重启时 WebKit 后台聊天交接请求取消 | 待验证 | 聊天交接生命周期 | 目录用例显式标记准确端点的取消通知；既有 `shared-rules.spec.ts` 仍会因此失败。 |
| 原生 Tauri 窗口及当前运行实例 | 待验证 | 原生 App | — |

## 用量活跃与频率（2026-10-31）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 年度日格、键盘明细、请求/token 切换、Agent/渠道频率排行、维度筛选、失败恢复、空记录、旧服务缺少统计的显式提示、中英明暗、窄窗与隔离服务重启重入 | 已实现 | 浏览器 UI + 源码聚合的接口响应 | `usage-activity.spec.ts` |
| 年度时区边界、闰日、连续天数、留存历史累计与峰值、零 token 请求、按次数排序、维度筛选及原有短期统计 | 已实现 | 共享统计层 | `desktopUsage.test.ts` |
| WebKit 选择 Agent 时 Floating UI 的 ResizeObserver 通知 | 待验证 | 第三方浮层布局 | 现已定位到共享 Select；用例显式标记该通知，其他页面错误仍失败。 |
| 原生窗口及当前运行实例 | 待验证 | 原生 App | — |

## 会话管理（2026-10-31）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 首屏可见列表、高级筛选、关键词提交、状态与分页、全选、键盘预览、删除取消、失败重试、策略按需加载与固定保存栏、中英明暗、860px 窄窗、隔离服务重启重入 | 已实现 | 浏览器 UI（可控接口响应） | `session-management-polish.spec.ts` |
| 筛选投影、选择快照、批量操作与提炼、预览及策略接口、旧请求覆盖守卫 | 已实现 | Store 与模拟 transport | `sessionManagement.test.ts` |
| 原生 Tauri 窗口 | 待验证 | 原生 App | — |

## 运行历史（2026-10-31）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 加载保留布局、重入合并请求、计数筛选、搜索无结果、分页和详情、刷新失败保留结果、初次失败重试、中英明暗、860px 窄窗与隔离服务重启重入 | 已实现 | 浏览器 UI（可控接口响应） | `run-history-polish.spec.ts` |
| 大批量历史仅投影返回项、每批读取一次迁移清单、让出事件循环、乱序和损坏记录、接口安全投影 | 已实现 | 临时目录与源码 HTTP handler | `reviewData.test.ts`、`run-history/server.test.ts` |
| 原生窗口与真实用户数据的端到端耗时 | 待验证 | 原生 App | — |

## 设置页布局（2026-10-31）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 当前页导航、搜索无结果与清空、主题键盘选择、选中勾选、中英明暗、860px 与 390px 布局、隔离服务重启恢复 | 已实现 | 浏览器 UI | `settings-polish.spec.ts` |
| 模型、服务商、权限、MCP 阅读列与窄窗固定保存栏、撤销变更 | 已实现 | 浏览器 UI | `settings-polish.spec.ts` |
| 原生 Tauri 窗口中的布局与焦点 | 待验证 | 原生 App | — |

## 未收录记忆（2026-10-30）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 独立 Tab，高级管理不重复展示；真实内容、原因、来源与动作；筛选数量、无结果、空记录、接口失败重试、中英主题窄窗和隔离服务重启恢复 | 已实现 | 浏览器 UI + 真实拒绝记录接口 | `memory-uncollected.spec.ts` |

## 记忆向量状态（2026-10-30）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 全部记忆逐条显示已有/未生成向量；高级管理无重复列表、保留维护操作；中英主题窄窗与隔离服务重启恢复 | 已实现 | 浏览器 UI + 真实列表接口 | `memory-vector-status.spec.ts` |
| 回填失败不误标、成功后状态和 SQLite 向量一致、重新打开数据库状态保留 | 已实现 | 临时 SQLite 集成测试 | `src/lib/server/memory/embeddingStatus.test.ts` |

## 测试接缝

- 只设一个主接缝：隔离的 Molibot 实例（`tests/ui/support/instance.ts`）。临时数据目录、临时 HOME、空闲端口、预设回复模型服务、外部渠道关闭；环境变量白名单；启动前守卫。独立应用标识属于原生构建，见「环境限制」。
- 模型是唯一的假依赖（`tests/ui/support/model-service.ts`），走真实的 OpenAI 兼容 Provider 适配器。
- 运行时细节由既有 node:test 集成测试负责。

## 工作首页 UI（2026-10-25）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 成果与待决定两栏；工作区不足 960px 时待决定在前；窄窗执行记录字段可读 | 已实现 | 浏览器 UI | `agent-home.spec.ts` 的 `@home-dashboard` |
| 原权限命令可展开；动作失败保留请求；拒绝后原业务状态移除；断连禁用、恢复可操作 | 已实现 | 浏览器 UI + 原审批接口 | `agent-home.spec.ts` 的工作首页与服务中断用例 |
| 中英即时切换、明暗、零圆角、390px 主区宽度、侧栏覆盖展开／Escape／焦点、新任务输入与键盘顺序 | 已实现 | 浏览器 UI | `agent-home.spec.ts` 的工作首页、窄窗和方向键用例 |
| 类型化交付：简报导读／重点／来源，选题推荐与候选，文档摘要；同任务只显示最新期次；投递状态与生成结果分开 | 已实现 | 浏览器 UI + 隔离租约结果 | `agent-home.spec.ts` 的 `typed deliveries`（连续 5 次通过） |
| 有内容场景的标题层级、对齐、首屏完整输入区、明暗及 390px 顶栏／背景焦点隔离 | 已实现 | 浏览器 UI + 原审批接口 | `agent-home.spec.ts` 的 `@home-craft`；隔离结果与审批存储提供数据，拒绝后核对原请求状态 |

## Agent 首页与项目活动隔离（2026-10-21）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| Project 会话不进入 Agent 活动；同 Agent 普通会话仍显示运行中 | 已实现 | 共享活动投影 | `desktopTrace.test.ts` |
| 模型加载途中返回首页可立即输入，过期响应不覆盖新会话，失败后可重试 | 已实现 | 会话状态 / UI | `sessionModelHydration.test.ts`、`session-model-hydration.spec.ts` |

## 基础设施自测

| 项目 | 状态 | 测试 |
|---|---|---|
| 隔离实例守卫（临时目录 / 回环模型 / 不落到真实数据目录 / 环境白名单） | 已实现 | `tests/ui/support/guard.test.ts` |
| 预设回复模型服务（分段工具调用拼接、多工具调用、暂停释放、未匹配记录并失败） | 已实现 | `tests/ui/support/model-service.test.ts` |
| 自动选择映射（路径 → 标签，原生路径必选原生） | 已实现 | `scripts/verify/selection.test.mjs` |

## Desktop Logo 统一（2026-10-19）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 原生选择确认、恢复、失败反馈、更新期间禁止重复提交 | 已实现 | 前端状态 | `apps/desktop/src/lib/stores/appLogo.test.ts` |
| 原始图像 RGBA 保留（不加背景/蒙版/裁切） | 已实现 | 图标资源 | `python3 scripts/generate-desktop-logo-icons.test.py`；修复前 17 项失败，修复后连续 5 次通过 |
| 临时桌面偏好整对象 round-trip、其他偏好保留、失败回滚、全部图标解码 | 已实现 | 原生逻辑 | `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --lib app_logo::tests` |
| 主题导入排在 Logo 之前、页面选择、跨窗口同步、刷新恢复、失败保留选择、中英即时切换、明暗与窄窗口 | 已实现 | 浏览器 UI（无后端预览） | `pnpm --dir apps/desktop test:logo-ui` |
| Finder 文件图标持久化、图像切换、应用包替换后恢复、写入失败回滚 | 已实现 | macOS 原生 API（临时 `.app`） | `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --lib app_logo::tests -- --test-threads=1`；检查 FinderInfo 自定义图标标志与 `iconForFile` 图像像素，Logo 原生 7 项连续 5 次通过；不替代真实窗口验收 |
| Dock / Command + Tab、菜单栏与 Applications Finder 即时变化、退出后 Finder 保留、退出重开、更新替换后启动、服务断开恢复 | 待验证 | 原生 App | 缺少隔离原生驱动构建；`pnpm test:app` 尚为占位入口，浏览器与 Rust 单元测试不替代系统界面验证 |

## 桌面外部会话刷新（2026-10-18）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 手动/自动刷新、最近对话与 Agent 排序、失败保留缓存及恢复、连接/会话切换、文件索引乱序 | 已实现 | 桌面逻辑 + 数据投影 | `agentActivityPolling.test.ts`、`externalTranscriptLoader.test.ts`、`desktopConversations.test.ts`；隔离预览走查中英/明暗/窄窗，原生包未验证 |
| 当前封装回执中的 TTS/图像/视频附件及路径校验 | 已实现 | 数据投影 + 桌面展示 | `externalSessionsFromContexts.test.ts`、`desktopExternalSessions.test.ts`；隔离预览验证本地 OGG 加载，真实渠道投递未验证 |

## Desktop 用量与 Trace（2026-10-18）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 今日总量、模型跨 API 合并、Agent/Bot 分离、完整时间范围超过 5,000 条、时区边界、模型全部结果分组 | 已实现 | 共享统计 + 临时 SQLite/账本 | `desktopUsage.test.ts`、`desktopTrace.test.ts`、`tracker.analytics.test.ts`、`traceRecorderHook.test.ts` |
| 缓存完整输入分母、无分母显示未知、成功率排除取消及未完成、紧凑数字、趋势插值不越过相邻数据范围 | 已实现 | Desktop 展示计算 | `apps/desktop/src/lib/settings/analytics.test.ts` |
| 首次打开、跨页刷新、排行筛选与完整展开、Bot/渠道/Agent 与工具技能汇总直显、诊断默认折叠、筛选同行对齐及错行故障注入、刷新失败保留数据及重试、隔离服务停止/恢复 | 已实现 | Desktop 前端 + 隔离服务 | `desktop-observatory.spec.ts`，仅执行 `@observatory` 定向场景 |
| 25 个内置主题 × 明暗 × 两页布局、中英即时切换、860px 窄窗、代表性导入配色 | 已实现 | Desktop 前端布局 | `desktop-observatory.spec.ts`；自动检查面板边界并保存代表性截图，不宣称完整无障碍合规 |
| Trace 小时/每日补零与时区边界、普通工具/MCP 分开、Agent 运行结果、费用覆盖/零费用/未知费用、缓存分母 | 已实现 | 共享统计与临时 SQLite | `desktopTrace.test.ts`、`traceRecorderHook.test.ts`、`analytics.test.ts` |
| Trace 图例隐藏恢复、键盘时间点、7 天/今天切换、Agent 联动曲线/成功率/费用/缓存 | 已实现 | Desktop 前端 + 隔离服务 | `desktop-observatory.spec.ts` |
| 原生窗口首次打开、切换 Session、HTTP 插件链路与服务恢复 | 待验证 | 原生 App | 缺少隔离原生驱动测试构建；浏览器承载的是 Desktop 组件，不是独立 Web 设置页，也不能替代原生验收 |

定向执行：`node node_modules/@playwright/test/cli.js test --config tests/ui/playwright.config.ts --project=webkit tests/ui/desktop-observatory.spec.ts`。

## 会话头部刷新与回合状态行（2026-10-19）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 刷新按钮只在会话详情显示（首页/全部对话/文件页不显示）、点击重载当前会话、运行中禁用 | 已实现 | Desktop 前端 | `agentActivityPolling.test.ts`（标记与处理器结构断言）、`chat.spec.ts`（header refresh lives in the session detail） |
| 成功回合不显示状态分隔行；失败/中断/等待/未知仍显示并保留错误详情 | 已实现 | Desktop 前端 + 状态投影 | `transcriptStatus.test.ts`、`chat-ui.test.mjs`（结构断言）、`chat.spec.ts`（header refresh lives in the session detail，含失败分隔行） |

## P0 场景

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 强制迁移（错误跳过、报告、备份、窄窗与重启） | 已实现 | 集成 + 浏览器 | `storage-migration.spec.ts` + `agentStorageMigration.test.ts` |
| 冷启动 | 已实现 | 浏览器 | `chat.spec.ts`（cold start） |
| 消息输入（Enter / Shift+Enter / 空消息 / 组合输入） | 已实现 | 浏览器 + 单元 | `chat.spec.ts`（input / composition） |
| 长文本粘贴可转附件并放回输入框、图片待发送和回复前可见、首条图片上传被拒后恢复草稿重试 | 已实现 | Chromium / WebKit + 隔离模型 | `chat.spec.ts`（long clipboard text、uploaded images display、a rejected first image upload） |
| 待发送图片与文本预览、附件大小与服务上传上限、展开输入框保留草稿和选区 | 已实现 | Chromium / WebKit + 隔离服务 | `chat.spec.ts`（draft attachments preview、expanded composer） |
| 消息回复（首发、连发、未定稿文字留在过程、最终结果提交、输入恢复、请求总数） | 已实现 | 浏览器 | `chat.spec.ts`（cold start、provisional text stays）；`chat-final-answer.spec.ts`（final answer remains visible） |
| 统一过程默认折叠、手动展开思考与执行、停止保留、重启回读、中英/明暗/窄窗口 | 已实现 | 浏览器 | `chat.spec.ts`（thinking stays in、stopping during thinking）；`chat-final-answer.spec.ts`（十次工具共用过程、审批进度不作结果）；`chat-process-timeline.spec.ts` 验证三段思考与两次真实工具交替、无嵌套思考卡、流式/历史/重启/中英明暗窄窗；共享前缀守卫见 `piRunSession.test.ts` |
| 请求失败（超时 / 错误码 / 断开 / 429） | 已实现 | 浏览器 + 单元 | `chat.spec.ts`（429 / 500 / dropped connection、idle timeout 呈现与再次发送）；`api.test.ts`（SSE 空闲看门狗拒绝） |
| 允许审批 | 已实现 | 浏览器 | `approval.spec.ts`（allow） |
| 拒绝审批 | 已实现 | 浏览器 | `approval.spec.ts`（reject） |
| 审批竞争（重复点击、提交中切换会话） | 已实现 | 集成 + 浏览器 | `approval.spec.ts`（重复点击恰好一次、待审批时切换不串、提交中切换后恰好一次）+ `conversationController.test.ts`（延迟窗口内重复提交只发一次）+ `desktopApprovals.test.ts`（延迟窗口重复决策恰好执行一次、已中止后决策不执行、跨会话决策不串） |
| Stop（生成中、工具中、待审批时） | 已实现 | 浏览器 | `chat.spec.ts`（生成中 Stop、工具运行中 Stop、待审批时 Stop，之后均可继续发送） |
| 会话切换（草稿、审批、状态不串、后台回复归属） | 已实现 | 浏览器 + 存储回读 | `chat.spec.ts`（draft switching、background reply、storage read-back：后台回复落到所属会话存储）+ `approval.spec.ts`（审批不串） |
| 队列与插话（入队、顺序、取消、清空、插话） | 已实现 | 集成 + 浏览器 | `chat.spec.ts`（queue+remove、顺序执行、清空不执行、插话投递）+ `conversationController.test.ts`（出队顺序与恰好一次、并发出队不重复发送） |
| 排队时审批 | 已实现 | 浏览器 | `chat.spec.ts`（审批与排队按顺序推进） |
| 设置保存（保存、离开返回、重启回读、不覆盖其他配置） | 已实现 | 集成 + 浏览器 | `agent-settings.spec.ts`（保存留在当前分类与文件、连续保存、失败重试、返回与重启回读、中英明暗窄窗）+ `settings.spec.ts`（默认执行模式字段级 round-trip + 不覆盖 Agents）+ `shared-rules.spec.ts`（共享规则保存与重启）+ `settings/*Roundtrip.test.ts`（整对象 round-trip） |
| 向量通道编辑器（空状态、必填校验、保存回读、删除确认） | 已实现 | 浏览器 + 隔离服务 | `settings-model-lanes.spec.ts` |
| 决策模型 Auto 选择（卡片选择、保存回读、恢复） | 已实现 | 浏览器 + 隔离服务 | `settings-model-lanes.spec.ts` |
| 应用 Logo 切换（即时生效、冷加载持久） | 已实现 | 单元 + 浏览器 | `settings.spec.ts`（选择徽章后设置页脚与聊天侧栏即时换标、reload 后持久、恢复默认）+ `appLogo.test.ts`（选择持久化、非法 id 回退默认、清单资产在盘校验） |
| 侧栏 footer 统一（共享标识 mark、状态环点、设置页 Agent 入口） | 已实现 | 单元 + 浏览器 | `chat-ui.test.mjs`（AppFooterMark 共享、聊天 footer 无状态行守卫、设置 footer 组合 mark 与 A 入口）+ `settings.spec.ts`（设置页 footer 的 Agent 控件关闭设置并落到默认 Agent 首页、footer 无常态状态文字） |
| 服务恢复（停启后无永久加载、无重复） | 部分交付 | 浏览器 + 原生 | `chat.spec.ts`（service restart）。原生中断恢复未验证 |
| 刷新接续（生成中刷新接上回复） | 已实现 | 浏览器 | `chat.spec.ts`（生成中刷新后恢复运行、恰好一次、无重复发送）。阶段 1：服务端不再断开即中止、客户端恢复结果；刷新后继续接收逐字实时增量属阶段 2，见 [session-run-reattach-spec](../../docs/requirements/session-run-reattach-spec.md) |
| 原生传输（流式、二进制下载、握手、崩溃恢复） | 环境受限 | 原生 | 需要带 Tauri 驱动的测试构建 |

## P1 待覆盖

会话管理；忙碌保护；Agent；Room；计划；导航；模型与 Provider；Prompt/Skill；附件；文件与产物；记忆；提醒与周期任务；MCP；MCP OAuth；插件与子代理；Mini App；图片与音频；Trace；中英、明暗、窄宽度与固定保存栏。随相关 feature 逐项补齐，只为已实现的界面入口写行为测试。

## 环境限制

- 刷新接续（P0）当前不可实现为测试，需先做产品决策：`reconnect()` 按设计中止孤儿运行，刷新会中止进行中的回复。详见上表。
- 原生 App 测试（`pnpm test:app`）尚未建设：需要默认关闭的 Cargo 编译开关、独立应用标识、隔离的 HOME/DATA_DIR。`verify:feature` 在涉及原生路径时输出「原生：未验证」。
- OpenAI 兼容以外的模型协议未覆盖。
- macOS 系统界面自动化（文件选择器、通知、权限弹窗、录音设备）不建设。

正文 Markdown 本地图片：`markdown-images.spec.ts` 在真实共享 transcript 组件中覆盖生成图路径到附件、异步 Blob 更新、图片解码、360px/480px 预览上限、原比例、窄宽度、点击放大和读取失败；`markdownImages.test.ts` 覆盖加载去重与同名歧义。使用临时实例和本地 PNG，组件用例模拟图片 HTTP 响应，不调用真实图片 Provider。

桌面四个功能工作区：`workspaces.spec.ts`（`@workspace`）覆盖独立导航、自动任务四类分段筛选与一次性任务空结果、切回恢复列表、任务选中与宽窗缩放固定 320px 列宽、未选中插画、真实暂停及重启回读、标题栏搜索展开/自动聚焦/Esc 清空收起还焦点与无匹配、技能启停与服务端结果、计划进度与窄窗返回、小程序管理与返回按钮原位切换、AI 图标悬浮说明与设置往返、中英明暗和窄窗，以及 macOS 明暗、Terminal、Windows 98、Brutalism、Raft、导入主题和中英即时切换。数据来自临时实例的真实 API 和临时技能文件。

工作区标题栏回归同时断言创建、管理为纯图标、刷新直接触发真实 API，技能范围通过分段按钮切换并验证空结果和恢复。

工作区顶部信息覆盖自动任务/计划说明可见，小程序管理不在标题栏且数量位于管理按钮左侧，并验证管理页往返。

MOMO 路由设置（`super-momo-routing-settings.spec.ts` · `@workspace`）覆盖推荐五个 Agent、选用即生成档案、单独刷新和失败保留旧档案、搜索替换、抽屉面板切换与关闭重开保留草稿、确认后的服务重启回读与中英明暗窄窗（390×780 下抽屉滑出覆盖对话、右侧竖条与确认按钮保持在视口内且无横向溢出）。档案由本地模拟模型生成。

MOMO 主对话（`super-momo-continuity.spec.ts` · `@workspace`）通过隔离服务与本地模拟模型验证点名分派与并行执行、原请求内的纠正和结果、轮询与分页保留阅读位置、切页恢复草稿，以及服务停启后的历史回读。

MOMO 首次使用（`super-momo-welcome.spec.ts` · `@workspace`）验证对话内欢迎消息、示例填入草稿、系统回执、历史抽屉的键盘收起和焦点归还，以及下载的 JSON 可读。

MOMO 等待反馈（`super-momo-waiting.spec.ts` · `@workspace`）使用本地模拟模型保持输出为空，再触发真实审批。验证输入区附近的状态、定向停止、打开原审批和阅读位置。

MOMO 对话与共享输入区（`super-momo-transcript.spec.ts` · `@workspace`）在隔离实例提交消息并等待回复，验证用户气泡贴阅读列右侧且使用主题强调色、AI 回复贴左侧且为区别于强调色的中性气泡，MOMO Header 保持紧凑高度、在 Raft 主题下采用与普通对话一致的 `#fffaef` 表面且 96px 头像超出 Header 悬浮；同时验证共享对话框在 MOMO 中显示附件与录音入口、隐藏模型选择，上传图片并发送后气泡展示附件标签且附件进入模型请求。

计划修订回归（`workspaces.spec.ts` @plans）覆盖编辑草稿本地保留、切页返回后续编辑、外部修订触发版本冲突提示且草稿不丢、以最新版本重览后保存、真实读回任务与步骤、中英明暗窄窗与服务重启后草稿仍在、丢弃草稿不影响已保存版本。

`plans.spec.ts`（@plans @chat @approval）：31 步生成计划在计划工作区批准后由 Durable 执行器独立执行（不占用来源/承接 Session 的普通轮次），承接 Session 同时进行普通对话不受阻塞；步骤完成进入待验收，所有者确认后整计划归档。使用临时实例、本地模型夹具与真实计划 API。

`skills-management.spec.ts`：统一 Skill Manager 的 Molibot/其他平台分组与来源筛选、内置技能删除后恢复安装、修改后覆盖更新与时间戳备份、本地目录安装预检、发现 → Copy/Link 安装、整理成规范副本并在原位置留下链接、真实文件树展开与子文件预览、Runtime 状态图标、平台扫描规则保存与重启回读、未安装内置技能占位、以及搜索配置仅在设置且单独保存回读；窄窗无横向溢出、中英与明暗走查。

技能详情（`skills-management.spec.ts`）：点击卡片就地展开详情面板、显示「已被本地修改」与安装版本、关闭后回到卡片网格并继续内置更新；`apps/desktop/src/chat-ui.test.mjs` 结构检查锁定详情为页面内面板（含路径、YAML 元信息、目录区）而非弹窗，并锁定网格 ⇄ 列表使用测量式 FLIP。技能页全宽内容区由 `workspaces.spec.ts` 的切页与无横向溢出断言覆盖。

`workspaces.spec.ts` 顶部几何回归（`@workspace @smoke`）：计划各状态数量与真实 API 列表相符，搜索无匹配归零、清空恢复；计划、技能与自动任务在 1440/1120/860 宽度、中英、macOS 明暗及 Brutalism 深色下，说明区、筛选栏和分隔线位置一致（技能筛选栏并入共享规则，右侧不再显示统计文案），技能卡片网格静默态无边框、顶距 24px，防止卡片上边框在分割线下形成第二条缩进横线，窄窗无横向溢出。

`workspaces.spec.ts` 小程序限宽回归（`@workspace @smoke`）：小程序说明、工具栏及网格 x/right/width 完全一致，管理页继承同一列；覆盖 2240/1600/1440/1120/860、中英、macOS 明暗及 Brutalism 深色，并验证内容列不超过 1240px。

`plan-connection-status.spec.ts`（@plans @workspace）：真实计划列表连接提示的左右内缩、次级文字、字号和无横向溢出；覆盖中英、明暗、1440/860/600 宽度、事件流不可用时的长提示、切页返回及隔离服务重启后的恢复与计划回读。

`chat-agent-header.spec.ts`（@chat @navigation）：长中英标题在 1120/820/720/560px 下与正文列对齐，标题、Agent/渠道标签不侵入按钮区，侧栏折叠及文件 Inspector 分栏保持按钮完整；Web 会话 Agent 名称、无刷新和 Agent 范围历史；外部会话独立 Agent 名称与渠道、底部刷新请求与消息结果、按 Agent 隔离历史、中英明暗窄窗和隔离服务重启后首次恢复。`chat.spec.ts` 的 Web 会话用例改为断言无刷新、Agent 标识与历史入口，保留成功静默和失败状态反馈断言。

当前对话更多菜单：`session-actions-menu.spec.ts` 覆盖搜索聚焦与返回、真实会话记录目录查询与剪贴板、Finder 请求参数、无效目标和缺失会话、共享删除失败与成功、中英明暗窄窗及隔离服务重启恢复。Finder 系统窗口使用模拟响应，不覆盖原生打开结果。

顶栏 Agent 首页入口：`agent-home-link.spec.ts` 覆盖 Momo 普通会话及另一 Agent 外部会话的准确导航、首页不残留入口、点击不创建 session、鼠标与 Enter/空格、中英明暗窄窗和隔离服务重启后的首次点击。原生 App 窗口拖动边界未验证。

## Skill 维护（2026-10-31）

- `skills-maintenance.spec.ts`：隔离目录与本地模拟模型覆盖首次打开、相同内容批量整理、不同版本对照与选择、实际文件链接、备份恢复与永久清理确认、断链移除、引用状态、中英即时切换、暗色窄窗、服务中断与恢复扫描。
- `src/lib/server/skills/maintenance.test.ts`：临时 SQLite 与目录覆盖内容和权限分组、辅助文件引用、备份链接引用、只读与项目范围、过期计划、写入失败回滚及重新打开 Manager 恢复待处理记录。
- 原生 App 链路未改动；未执行原生测试。

- `skills-consolidate-root-alias.spec.ts`：整个平台技能根目录已链接时，整理显示共享成功与父目录路径，确认不写文件、不备份；移除入口受共享实体保护。覆盖中英、暗色窄窗、页面切换与隔离服务恢复。

- `skills-consolidate-polish.spec.ts`：真实动效模式下覆盖预检延迟、请求乱序、失败重试、弹窗与按钮几何稳定、真实独立副本去重、成功态固定外壳、路径展开、键盘焦点与 Esc、中英明暗窄窗和减少动态效果。仅使用隔离目录、本地模型与预检网络故障注入。

## Pi 扩展管理（2026-11-04）

| 场景 | 状态 | 负责层 | 用例 |
|---|---|---|---|
| 本地仓库检查与真实安装、工具目录、保存失败开关回滚、启停重载、服务重启回读、页面重载、中英明暗、390px 窄窗及卸载确认/取消 | 已实现 | 浏览器 UI + 隔离服务与临时仓库 | `pi-extensions.spec.ts` |
| WebKit 页面重载取消后台首页交接确认 | 待验证 | 聊天交接生命周期 | 用例仅标记 `handover/ack` 的既有导航取消，其它错误仍失败 |
| 终端 ANSI、真实输入、缩放、隐藏重开、停止、人工核对、中英切换和 390px 窄窗 | 已实现 | Desktop xterm + 模拟终端传输 | `pi-extensions.spec.ts`；运行时另由真实官方 SDK 与生产 Runner 隔离测试验证 |
| 原生方式切换与服务重启回读 | 已实现 | 设置 UI + 临时数据库 | `pi-extensions.spec.ts`、`settings/store.test.ts` |
| 真实第三方扩展、复杂编辑器及原生安装包窗口 | 待验证 | 扩展运行时与原生 App | 范围见 `docs/requirements/pi-extension-compatibility-spec.md` |

Pi 扩展 CR 回归：`pi-extensions.spec.ts` 覆盖桌面运行方式保存失败回滚、服务重启回读和窄窗，以及后台终端启动不抢聊天焦点、终端记录清除后面板关闭。

## 浏览器界面退役（2026-11-28）

`desktop-web-migration.spec.ts` 覆盖桌面技能草稿编辑和发布、空草稿拦截、会话提示词预览、子代理目录、模型报错加载失败后重试、批量任务操作，以及隔离服务下旧页面返回 404、桌面握手和会话接口可用。
