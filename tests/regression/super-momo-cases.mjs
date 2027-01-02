/**
 * SuperMomo / 渠道投递历史事故回归集。
 *
 * 每条用例记录真实遇到过的问题、对应 pitfall（如适用）以及承载回归断言的测试标题。
 * 修改或删除测试标题时，必须同步更新这里的清单；runner 会校验每个标题仍然存在。
 */
export const SUPER_MOMO_REGRESSION_CASES = [
  {
    id: "steer-after-run-replaced",
    pitfall: 111,
    problem: "附件准备期间原运行结束，补充消息不能插入复用同一会话的后继运行",
    file: "src/lib/server/superMomo/dispatch.integration.test.ts",
    tests: ["steer refuses a replacement run after preparing attachments"]
  },
  {
    id: "investment-history-focus",
    problem: "查询此前分析过的股票或基金时误开默认会话，后续投研追问跟错",
    file: "src/lib/server/superMomo/routingConcurrency.acceptance.test.ts",
    tests: ["investment history lookup keeps the research focus and starts no session or execution"]
  },
  {
    id: "concurrent-first-default-session",
    pitfall: 110,
    problem: "并发首次选择默认助手时，真实会话列表多出一个空会话",
    file: "src/lib/server/superMomo/dispatch.integration.test.ts",
    tests: ["concurrent first default selections leave exactly one persisted conversation"]
  },
  {
    id: "supplement-while-routing",
    problem: "路由中的投研请求收到现金流补充时，补充抢跑并触发第二次执行",
    file: "src/lib/server/superMomo/routingConcurrency.acceptance.test.ts",
    tests: ["02 supplement during routing merges in send order, invalidates old decision, runs once with one new session"]
  },
  {
    id: "route-clarification-default",
    problem: "普通技术报告被要求选 Project，用户拒绝建议后无法执行原请求",
    file: "src/lib/server/superMomo/service.test.ts",
    tests: ["a declined target suggestion can run the same request once with the default Agent"]
  },
  {
    id: "return-to-exact-conversation",
    problem: "跨天返回旧旅行主题或查询项目旧帖时，继续了错误的会话",
    file: "src/lib/server/superMomo/service.test.ts",
    tests: [
      "one decision returns to yesterday's exact conversation after another Agent fills the recent window",
      "a project can resume its non-default session after switching projects, using local activity dates"
    ]
  },
  {
    id: "terminal-late-progress",
    pitfall: 102,
    problem: "迟到的进度编辑覆盖最终答案或阻塞终态投递",
    file: "src/lib/server/superMomo/workFeedback.test.ts",
    tests: [
      "late progress edit resolving after the terminal answer is repaired and never blocks terminal delivery"
    ]
  },
  {
    id: "terminal-live-summary",
    pitfall: 102,
    problem: "最终答案与在途/迟到阶段摘要竞争同一条消息",
    file: "src/lib/server/superMomo/liveReply.test.ts",
    tests: [
      "MR-07: final answer always wins over in-flight or late summaries",
      "MR-07b: a staged message whose first send resolves after the final answer is repaired instead of left stale",
      "MR-07c: terminal delivery is not blocked by an in-flight staged edit and repairs it on release"
    ]
  },
  {
    id: "summary-delivery-reliability",
    problem: "摘要编辑限流、消息删除与结果未知时不能乱序、覆盖或重发",
    file: "src/lib/server/superMomo/liveReply.test.ts",
    tests: [
      "MR-10b: summary edit rate limits coalesce to the latest version without extra messages",
      "MR-10e: a newer summary published while a rate-limit retry timer is pending is not dropped",
      "MR-10c: deleted staged message fails deterministically and sends one clearly labeled final answer",
      "MR-10d: uncertain sends never guess ids or blind-resend, and uncertain final edits stay recorded"
    ]
  },
  {
    id: "summary-revalidation",
    pitfall: 102,
    problem: "关闭摘要、切换模型或撤权后旧摘要仍继续展示",
    file: "src/lib/server/superMomo/liveReply.test.ts",
    tests: [
      "MR-09b: model switch and access revocation abort in-flight summaries and reject late results",
      "MR-09c: disabling or switching after a staged summary withdraws the invalid temporary content",
      "MR-09d: settings revalidation immediately withdraws a published summary without waiting for new evidence"
    ]
  },
  {
    id: "summary-recovery-boundary",
    problem: "重启、重连与保留摘要不得重放工具、泄露旧摘要或污染路由上下文",
    file: "src/lib/server/superMomo/liveReply.test.ts",
    tests: [
      "MR-11a: reconnect waits expose the latest live summary and history keeps the running group",
      "MR-11b: restart reconciliation marks staged bindings verification_needed without replaying or recreating messages",
      "MR-12: retained stale summaries stay out of public views, messages, search, export and memory",
      "MR-12b: a completed request's retained summary feeds routing instead of its full answer",
      "MR-15: overlong final answers with attachments and supplements arrive complete without staged leftovers"
    ]
  },
  {
    id: "summary-non-editable-boundary",
    problem: "无编辑能力渠道按规格不调用摘要模型，只收完整答案",
    file: "src/lib/server/superMomo/liveReply.test.ts",
    tests: [
      "MR-10a: non-editable channel never calls the summary model and still receives one final answer"
    ]
  },
  {
    id: "media-queued-supplement",
    pitfall: 103,
    problem: "排队补充消息的图片与附件在合并启动后丢失",
    file: "src/lib/server/superMomo/service.test.ts",
    tests: [
      "media and attachment refs from a queued supplement merge into the merged run"
    ]
  },
  {
    id: "media-steer",
    pitfall: 103,
    problem: "运行中插队补充消息的图片在传递到执行器前丢失",
    file: "src/lib/server/superMomo/service.test.ts",
    tests: [
      "media sent with a steer supplement is passed to the running executor"
    ]
  },
  {
    id: "media-clarification",
    pitfall: 103,
    problem: "原消息媒体在澄清恢复执行前丢失",
    file: "src/lib/server/superMomo/service.test.ts",
    tests: [
      "media from the original message survives clarification before the selected run starts"
    ]
  },
  {
    id: "media-attachment-only",
    pitfall: 103,
    problem: "纯附件消息的媒体不进入路由文本，也不写入可回放的历史记录",
    file: "src/lib/server/superMomo/workFeedback.test.ts",
    tests: [
      "attachment-only messages keep trusted media outside of routing and storage"
    ]
  },
  {
    id: "stop-single-notice",
    pitfall: 104,
    problem: "停止任务发送重复通知，或取消状态没有映射为 aborted",
    file: "src/lib/server/superMomo/service.test.ts",
    tests: [
      "stop delivers exactly one notice and marks the work feedback outcome as aborted"
    ]
  },
  {
    id: "stop-entry-syntax",
    pitfall: 104,
    problem: "停止命令在 App 入口或带空白说明时不生效",
    file: "src/lib/server/superMomo/service.test.ts",
    tests: [
      "entry stop works on app scope and accepts whitespace explanations"
    ]
  },
  {
    id: "stop-offline-model",
    pitfall: 104,
    problem: "精确停止命令仍依赖语义模型，模型离线时无法停止",
    file: "src/lib/server/superMomo/workFeedback.test.ts",
    tests: [
      "exact stop bypasses semantic decision even when the model is offline"
    ]
  },
  {
    id: "natural-reply-headings",
    problem: "日常回复被强行加上“结论”标题，或误删引用与显式格式要求",
    file: "src/lib/server/superMomo/channelAdapter.test.ts",
    tests: [
      "plain chat omits prefabricated headings while preserving quotes and requested formatting"
    ]
  },
  {
    id: "render-ui-web-only",
    problem: "外部渠道回复提示词或工具层泄露仅 Web 可用的 render_ui",
    file: "src/lib/server/agent/tools/renderUi.test.ts",
    tests: [
      "prompt channel sections expose render_ui only to web channel"
    ]
  },
  {
    id: "live-reply-settings-diagnostics",
    problem: "摘要设置缺少凭据或不支持关闭思考时未提前诊断，或校验不严",
    file: "src/lib/server/superMomo/liveReply.test.ts",
    tests: [
      "MR-13a: live reply settings handler validates model choice and supplies credential and thinking-off diagnostics",
      "MR-13b: thinking-off unsupported and missing credentials skip summaries without calling another model"
    ]
  },
  {
    id: "live-reply-save-queue",
    problem: "摘要设置连续保存时丢弃后一次意图",
    file: "apps/desktop/src/super-momo-composer.test.mjs",
    tests: [
      "MOMO staged summaries, jump hint and live-reply settings follow the live-reply contract"
    ]
  },
  {
    id: "route-provider-dedupe",
    pitfall: 106,
    problem: "默认文本模型与已配置决策模型相同时被重复尝试",
    file: "src/lib/server/superMomo/routeClassifier.test.ts",
    tests: [
      "a configured decision model matching the default text model is not tried twice"
    ]
  },
  {
    id: "outbox-retry-telemetry",
    pitfall: 105,
    problem: "outbox 重试次数与排队/发送耗时无法观测",
    file: "src/lib/server/channels/shared/outbox.test.ts",
    tests: [
      "SqliteOutbox reports delivery metadata and telemetry across retries"
    ]
  },
  {
    id: "delivery-timings-channel",
    pitfall: 105,
    problem: "请求 timings 未区分渠道发送耗时与 outbox 遥测",
    file: "src/lib/server/superMomo/service.test.ts",
    tests: [
      "delivery timings record channel send duration and outbox telemetry"
    ]
  },
  {
    id: "delivery-timings-business-retry",
    pitfall: 105,
    problem: "业务层重试耗时与渠道调用耗时混在一起",
    file: "src/lib/server/superMomo/liveReply.test.ts",
    tests: [
      "final delivery timings split business retries from channel call time"
    ]
  }
];
