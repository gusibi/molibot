import test from "node:test";
import assert from "node:assert/strict";
import { translator } from "../i18n";
import {
  approvalToA2uiSurface,
  durableExecutionToA2uiSurface,
  durableInspectionToA2uiSurfaces,
  homePlanListItemToA2uiSurface,
  planToA2uiSurface
} from "./workflowAdapters";

const copy = translator("zh-CN");

test("approvalToA2uiSurface produces decision surface with diff, reason, and shortcut buttons", () => {
  const surface = approvalToA2uiSurface({
    cardId: "req-1",
    title: "需要审批",
    subtitle: "Momo",
    command: "rm -rf build/",
    reason: "Clean build output",
    reasonLabel: "原因",
    payload: {
      path: "src/index.ts",
      diff: "@@ -1 +1 @@\n-a\n+b"
    },
    options: [
      { id: "approve_once", label: "允许一次" },
      { id: "reject", label: "拒绝" }
    ],
    defaultOptionId: "approve_once",
    dangerOptionId: "reject"
  });

  assert.equal(surface.testId, "decision-card");
  assert.equal(surface.decisionId, "approval-req-1");
  assert.equal(surface.tone, "warning");
  assert.equal(surface.subtitle, "Momo");
  assert.equal(surface.components.command?.type, "text");

  const deduped = approvalToA2uiSurface({
    cardId: "req-2",
    title: "允许执行主机命令?",
    subtitle: "write (x1 aggregated)",
    command: "write (x1 aggregated)",
    options: [{ id: "approve_once", label: "仅此一次" }]
  });
  assert.equal(deduped.subtitle, undefined);
  assert.equal(surface.components.diff?.type, "code_diff");
  assert.equal(surface.components.reason?.type, "callout");
  assert.equal(surface.components.actions?.type, "button_group");
  if (surface.components.actions?.type === "button_group") {
    assert.equal(surface.components.actions.shortcuts, true);
    assert.equal(surface.components.actions.buttons[0]?.id, "reject");
    assert.equal(surface.components.actions.buttons[0]?.variant, "danger");
    assert.equal(surface.components.actions.buttons[1]?.id, "approve_once");
    assert.equal(surface.components.actions.buttons[1]?.variant, "primary");
    assert.equal(surface.components.actions.buttons[1]?.command, "resolve_approval");
  }
});

test("planToA2uiSurface renders proposed decision card and executing progress+timeline card", () => {
  const proposed = planToA2uiSurface({
    plan: {
      id: "plan-1",
      title: "重构首页",
      summary: "分三步推进",
      status: "proposed",
      steps: [
        { id: "s1", text: "第 1 步 升级底座：扩展协议和组件", status: "pending" },
        { id: "s2", text: "迁移卡片", status: "pending" }
      ]
    } as any,
    copy
  });

  assert.equal(proposed.testId, "decision-card");
  assert.equal(proposed.components.steps?.type, "timeline");
  if (proposed.components.steps?.type === "timeline") {
    assert.equal(proposed.components.steps.numbered, true);
    assert.equal(proposed.components.steps.items[0]?.title, "第 1 步 升级底座");
    assert.equal(proposed.components.steps.items[0]?.detail, "扩展协议和组件");
    assert.equal(proposed.components.steps.items[1]?.title, "迁移卡片");
    assert.equal(proposed.components.steps.items[1]?.detail, undefined);
  }
  assert.equal(proposed.components.actions?.type, "button_group");
  if (proposed.components.actions?.type === "button_group") {
    assert.equal(proposed.components.actions.defaultId, "accept_edits");
    assert.equal(proposed.components.actions.shortcuts, true);
  }

  const executing = planToA2uiSurface({
    plan: {
      id: "plan-1",
      title: "重构首页",
      summary: "分三步推进",
      status: "executing",
      steps: [
        { id: "s1", text: "升级底座", status: "completed" },
        { id: "s2", text: "迁移卡片", status: "in_progress" }
      ]
    } as any,
    copy
  });

  assert.equal(executing.testId, undefined);
  assert.equal(executing.badge?.dot, true);
  assert.equal(executing.components.progress?.type, "progress");
  assert.equal(executing.components.steps?.type, "timeline");

  const blocked = planToA2uiSurface({
    plan: {
      id: "plan-1",
      title: "重构首页",
      summary: "分三步推进",
      status: "blocked",
      progressSummary: "Connect Timeout Error",
      steps: [
        { id: "s1", text: "升级底座", status: "completed" },
        { id: "s2", text: "迁移卡片", status: "blocked" },
        { id: "s3", text: "验收", status: "pending" }
      ]
    } as any,
    copy
  });
  assert.equal(blocked.components.issue?.type, "callout");
  if (blocked.components.actions?.type === "button_group") {
    assert.equal(blocked.components.actions.buttons[0]?.id, "resume");
    assert.equal(blocked.components.actions.buttons[0]?.variant, "primary");
  }
});

test("durableExecutionToA2uiSurface and homePlanListItemToA2uiSurface produce progress surfaces", () => {
  const durable = durableExecutionToA2uiSurface({
    item: {
      execution: {
        id: "exec-1",
        shortHandle: "ex-1",
        goal: "生成周报",
        status: "waiting_for_approval",
        updatedAt: "2026-12-11T10:00:00.000Z"
      },
      projection: {
        progress: { completed: 2, total: 4 },
        nextStep: { title: "发送邮件" },
        waiting: { kind: "approval", reason: "需要确认收件人" }
      }
    } as any,
    copy,
    formatTime: () => "10:00"
  });

  assert.equal(durable.badge?.tone, "warning");
  assert.equal(durable.components.progress?.type, "progress");
  assert.equal(durable.components.waiting?.type, "callout");

  const homePlan = homePlanListItemToA2uiSurface({
    plan: {
      planId: "p-1",
      title: "每日简报流水线",
      status: "running",
      progress: { completed: 1, total: 3, currentStepTitle: "抓取数据源" }
    } as any,
    statusLabel: "进行中",
    zh: true
  });

  assert.equal(homePlan.compact, true);
  assert.equal(homePlan.headerAction?.kind, "command");
  assert.equal(homePlan.components.progress?.type, "progress");

  const inspectorSurfaces = durableInspectionToA2uiSurfaces({
    detail: {
      execution: {
        id: "exec-9",
        shortHandle: "#9",
        goal: "3 步计划",
        status: "running",
        currentPlanVersion: 1,
        activationReason: "plan"
      },
      projection: {
        progress: { completed: 1, total: 3 },
        requiredCriteria: { passed: 0, unproven: 1, failed: 0 }
      },
      steps: [
        { id: "s1", planVersion: 1, index: 0, title: "第 1 步 总结：汇总要点", status: "completed" },
        { id: "s2", planVersion: 1, index: 1, title: "第 2 步 对比：输出对比表", status: "running" }
      ],
      acceptanceCriteria: [
        { id: "c1", planVersion: 1, description: "Every step in the accepted plan has completed.", result: "unproven" }
      ],
      evidenceRefs: [],
      decisions: [],
      approvals: []
    } as any,
    copy
  });
  assert.equal(inspectorSurfaces.length, 3);
  assert.equal(inspectorSurfaces[0]?.components.progress?.type, "progress");
  assert.equal(inspectorSurfaces[1]?.components.steps?.type, "timeline");
  if (inspectorSurfaces[1]?.components.steps?.type === "timeline") {
    assert.equal(inspectorSurfaces[1].components.steps.numbered, true);
    assert.equal(inspectorSurfaces[1].components.steps.items[0]?.title, "第 1 步 总结");
    assert.equal(inspectorSurfaces[1].components.steps.items[0]?.detail, "汇总要点");
  }

  const stalledQueuedSurfaces = durableInspectionToA2uiSurfaces({
    detail: {
      execution: {
        id: "exec-stalled",
        shortHandle: "#10",
        goal: "超时停滞计划",
        status: "queued",
        lastError: "Request timed out.: Connect Timeout Error",
        currentPlanVersion: 1,
        activationReason: "plan"
      },
      projection: {
        progress: { completed: 1, total: 3 },
        requiredCriteria: { passed: 0, unproven: 1, failed: 0 }
      },
      steps: [
        { id: "s1", planVersion: 1, index: 0, title: "第 1 步", status: "completed" },
        { id: "s2", planVersion: 1, index: 1, title: "第 2 步", status: "uncertain" }
      ],
      acceptanceCriteria: [],
      evidenceRefs: [],
      decisions: [],
      approvals: []
    } as any,
    copy
  });
  assert.equal(stalledQueuedSurfaces[0]?.title, copy.planStatusBlocked);
  assert.equal(stalledQueuedSurfaces[0]?.tone, "danger");

  const planDecisionSurfaces = durableInspectionToA2uiSurfaces({
    detail: {
      execution: {
        id: "exec-plan-decision",
        shortHandle: "#11",
        goal: "恢复复核计划",
        status: "waiting_for_user",
        waitingKind: "recovery",
        waitingReason: "Recovery review required",
        currentPlanVersion: 1,
        activationReason: "plan"
      },
      projection: {
        progress: { completed: 1, total: 3 },
        requiredCriteria: { passed: 0, unproven: 1, failed: 0 },
        waiting: { kind: "recovery", reason: "Recovery review required" }
      },
      steps: [
        { id: "s1", planVersion: 1, index: 0, title: "第 1 步", status: "completed" },
        { id: "s2", planVersion: 1, index: 1, title: "第 2 步", status: "uncertain" }
      ],
      acceptanceCriteria: [],
      evidenceRefs: [],
      decisions: [
        { id: "dec-1", planVersion: 1, question: "Recovery review required", options: ["retry_after_recovery_review"], status: "open" }
      ],
      approvals: []
    } as any,
    copy
  });
  assert.equal(planDecisionSurfaces[1]?.surfaceId, "durable-inspector:decision:dec-1");
  assert.equal(planDecisionSurfaces[1]?.components.actions?.type, "button_group");
});

test("durableInspectionToA2uiSurfaces toggles evidence button label between view and hide, and plan card omits confirm-complete", () => {
  const baseDetail = {
    execution: {
      id: "exec-ev-1",
      shortHandle: "#12",
      goal: "核查证据",
      status: "completed",
      currentPlanVersion: 1,
      activationReason: "plan"
    },
    projection: {
      progress: { completed: 1, total: 1 },
      requiredCriteria: { passed: 1, unproven: 0, failed: 0 }
    },
    steps: [{ id: "s1", planVersion: 1, index: 0, title: "第 1 步", status: "completed" }],
    acceptanceCriteria: [],
    evidenceRefs: [{ id: "ev-1", summary: "步骤 1 执行记录", status: "available" }],
    decisions: [],
    approvals: []
  } as any;

  const collapsed = durableInspectionToA2uiSurfaces({ detail: baseDetail, copy, evidenceReads: {} });
  const collapsedEv = collapsed.find((s) => s.surfaceId === "durable-inspector:evidence:exec-ev-1");
  assert.ok(collapsedEv);
  const collapsedBtn = collapsedEv.components.ev_btn_0;
  assert.equal(collapsedBtn?.type, "button_group");
  if (collapsedBtn?.type === "button_group") {
    assert.equal(collapsedBtn.buttons[0]?.label, copy.durableReadEvidence);
  }
  assert.equal(collapsedEv.components.ev_content_0, undefined);

  const expanded = durableInspectionToA2uiSurfaces({
    detail: baseDetail,
    copy,
    evidenceReads: { "ev-1": { id: "ev-1", content: "log line 1", truncated: false } as any }
  });
  const expandedEv = expanded.find((s) => s.surfaceId === "durable-inspector:evidence:exec-ev-1");
  assert.ok(expandedEv);
  const expandedBtn = expandedEv.components.ev_btn_0;
  assert.equal(expandedBtn?.type, "button_group");
  if (expandedBtn?.type === "button_group") {
    assert.equal(expandedBtn.buttons[0]?.label, copy.durableHideEvidence);
  }
  assert.equal(expandedEv.components.ev_content_0?.type, "text");

  const finishedCard = planToA2uiSurface({
    plan: {
      id: "plan-done",
      title: "完成计划",
      summary: "全部完成",
      status: "waiting_review",
      steps: [{ id: "s1", text: "第 1 步", status: "completed" }]
    } as any,
    copy
  });
  if (finishedCard.components.actions?.type === "button_group") {
    assert.equal(finishedCard.components.actions.buttons.some((btn) => btn.id === "complete"), false);
  }
});
