import assert from "node:assert/strict";
import test from "node:test";
import type { DesktopAgentActivityItem, DesktopAgentItem } from "@molibot/desktop-contract";
import { agentCityFloors, projectAgentCity, reconcileAgentCitySlots, selectFollowFloorKey } from "./agentCityProjection";

function agent(id: string, enabled = true): DesktopAgentItem {
  return {
    id,
    name: `Agent ${id}`,
    description: `Description ${id}`,
    enabled,
    canExecute: enabled,
    permissionMode: null,
    modelOverrides: 0,
    modelRouting: { textModelKey: "", sttModelKey: "" }
  };
}

function activity(agentId: string, status: DesktopAgentActivityItem["status"] = "working"): DesktopAgentActivityItem {
  return {
    agentId,
    status,
    runId: `run-${agentId}`,
    channel: "web",
    botId: `bot-${agentId}`,
    botName: `Bot ${agentId}`,
    taskPreview: "Inspect the repository without inventing tool actions",
    startedAt: "2026-07-14T12:00:00.000Z",
    finishedAt: status === "working" ? "" : "2026-07-14T12:00:10.000Z",
    subagents: [],
    runs: [{
      status: status === "idle" ? "completed" : status,
      runId: `run-${agentId}`,
      sessionId: `session-${agentId}`,
      channel: "web",
      botId: `bot-${agentId}`,
      botName: `Bot ${agentId}`,
      taskPreview: "Inspect the repository without inventing tool actions",
      startedAt: "2026-07-14T12:00:00.000Z",
      finishedAt: status === "working" ? "" : "2026-07-14T12:00:10.000Z",
      subagents: []
    }]
  };
}

function regularAgents(count: number): DesktopAgentItem[] {
  return Array.from({ length: count }, (_, index) => agent(`agent-${index + 1}`));
}

test("reconcileAgentCitySlots preserves active assignments and fills the lowest free slot", () => {
  const result = reconcileAgentCitySlots(["agent-b", "agent-c", "agent-d"], {
    "agent-a": 0,
    "agent-b": 4,
    "agent-c": 9
  });

  assert.deepEqual(result.slots, { "agent-b": 4, "agent-c": 9, "agent-d": 0 });
  assert.equal(result.hiddenAgentCount, 0);
});

test("projectAgentCity keeps the city deterministic at zero and one regular Agent", () => {
  const empty = projectAgentCity({ agents: [], activities: [], slots: {} });
  assert.equal(empty.buildings.length, 10);
  assert.equal(empty.buildings.flatMap((building) => building.floors).length, 0);
  assert.equal(empty.globalFloor.agent.id, "default");
  assert.equal(empty.sceneFloors, 1);

  const single = projectAgentCity({ agents: [agent("agent-1")], activities: [], slots: {} });
  assert.equal(single.buildings[0]?.floors[0]?.agent.id, "agent-1");
  assert.equal(single.buildings[0]?.floors[0]?.floorIndex, 0);
  assert.equal(single.buildings.slice(1).flatMap((building) => building.floors).length, 0);
  assert.deepEqual(single.slotState.slots, { "agent-1": 0 });
});

test("projectAgentCity keeps run history without turning an idle Agent into an active floor", () => {
  const historical = activity("agent-1", "idle");
  historical.runId = "";
  historical.channel = "";
  historical.botId = "";
  historical.botName = "";
  historical.taskPreview = "";
  historical.startedAt = "";
  historical.finishedAt = "";
  historical.subagents = [];
  const projection = projectAgentCity({ agents: [agent("agent-1")], activities: [historical], slots: {} });
  const floor = projection.buildings[0]?.floors[0];
  assert.equal(floor?.state, "idle");
  assert.equal(floor?.activity, null);
  assert.equal(floor?.route, null);
  assert.equal(floor?.runs.length, 1);
});

test("projectAgentCity keeps Global and owner separate from regular Agent capacity", () => {
  const projection = projectAgentCity({
    agents: [agent("default"), ...regularAgents(101)],
    activities: [],
    slots: {}
  });

  assert.equal(projection.globalFloor.agent.id, "default");
  assert.equal(projection.owner.kind, "owner");
  assert.equal(projection.buildings.length, 10);
  assert.equal(projection.buildings.flatMap((building) => building.floors).length, 100);
  assert.equal(projection.hiddenAgentCount, 1);
  assert.equal(projection.sceneFloors, 10);
});

test("projectAgentCity adds floors round-robin at 11, 40, 41, and 100 Agents", () => {
  for (const [count, expectedFloors, expectedBuildingOne, expectedBuildingTen] of [
    [10, 1, 1, 1],
    [11, 2, 2, 1],
    [40, 4, 4, 4],
    [41, 5, 5, 4],
    [100, 10, 10, 10]
  ] as const) {
    const projection = projectAgentCity({ agents: regularAgents(count), activities: [], slots: {} });
    assert.equal(projection.sceneFloors, expectedFloors, `scene floors for ${count}`);
    assert.equal(projection.buildings[0]?.floors.length, expectedBuildingOne, `building 1 for ${count}`);
    assert.equal(projection.buildings[9]?.floors.length, expectedBuildingTen, `building 10 for ${count}`);
  }

  const eleven = projectAgentCity({ agents: regularAgents(11), activities: [], slots: {} });
  const eleventh = eleven.buildings[0]?.floors[1];
  assert.equal(eleventh?.agent.id, "agent-11");
  assert.equal(eleventh?.buildingIndex, 0);
  assert.equal(eleventh?.floorIndex, 1);
});

test("projectAgentCity emits exclusive states and an exact owner-to-floor route", () => {
  const agents = [agent("default"), agent("idle"), agent("disabled", false), agent("done"), agent("failed")];
  const activities = [activity("default"), activity("done", "completed"), activity("failed", "error")];
  const projection = projectAgentCity({ agents, activities, slots: { idle: 0, disabled: 10, done: 20, failed: 30 } });

  assert.equal(projection.globalFloor.state, "working");
  assert.equal(projection.buildings[0]?.floors[0]?.state, "idle");
  assert.equal(projection.buildings[0]?.floors[1]?.state, "disabled");
  assert.equal(projection.buildings[0]?.floors[2]?.state, "completed");
  assert.equal(projection.buildings[0]?.floors[3]?.state, "error");

  const route = projection.buildings[0]?.floors[2]?.route;
  assert.deepEqual(route?.target, { buildingIndex: 0, floorIndex: 2 });
  assert.equal(route?.phase, "returning");
});

test("projectAgentCity retains every Sub-agent instance and groups repeated worker roles", () => {
  const parentActivity = activity("agent-1");
  parentActivity.taskPreview = "Search, code, approve, and generate an image";
  parentActivity.subagents = [
    ...Array.from({ length: 10 }, (_, index) => ({
      id: `scan-${index}`,
      name: "scan",
      status: index < 2 ? "completed" as const : "working" as const,
      startedAt: "2026-07-14T12:00:00.000Z",
      finishedAt: index < 2 ? "2026-07-14T12:00:05.000Z" : ""
    })),
    {
      id: "review-1",
      name: "reviewer",
      status: "error" as const,
      startedAt: "2026-07-14T12:00:00.000Z",
      finishedAt: "2026-07-14T12:00:08.000Z"
    }
  ];

  const projection = projectAgentCity({ agents: [agent("agent-1")], activities: [parentActivity], slots: {} });
  const floor = projection.buildings[0]?.floors[0];
  assert.equal(floor?.subagents.instances.length, 11);
  assert.deepEqual(
    floor?.subagents.groups.map((group) => [group.role, group.total, group.working, group.completed, group.error]),
    [["scan", 10, 8, 2, 0], ["reviewer", 1, 0, 0, 1]]
  );
  assert.equal(floor?.animation, "working");
  assert.equal(floor?.activity?.taskPreview, parentActivity.taskPreview);
  assert.equal("toolAction" in (floor ?? {}), false);
});

function workingAt(agentId: string, startedAt: string): DesktopAgentActivityItem {
  return { ...activity(agentId, "working"), startedAt };
}

test("selectFollowFloorKey stays put while nothing is working", () => {
  const projection = projectAgentCity({ agents: regularAgents(3), activities: [], slots: {} });
  assert.equal(selectFollowFloorKey(projection, null), null);
  // "Stay where you are" rather than yanking the camera back to a stale room.
  assert.equal(selectFollowFloorKey(projection, "slot-0"), null);
});

test("selectFollowFloorKey is sticky while the followed agent keeps working", () => {
  const projection = projectAgentCity({
    agents: regularAgents(3),
    activities: [workingAt("agent-1", "2026-07-14T12:00:00.000Z"), workingAt("agent-2", "2026-07-14T12:05:00.000Z")],
    slots: { "agent-1": 0, "agent-2": 1, "agent-3": 2 }
  });
  // agent-2 started later, but a camera that hops every poll is unwatchable.
  assert.equal(selectFollowFloorKey(projection, "slot-0"), "slot-0");
});

test("selectFollowFloorKey moves to the most recent starter once its agent stops", () => {
  const projection = projectAgentCity({
    agents: regularAgents(3),
    activities: [workingAt("agent-2", "2026-07-14T12:05:00.000Z"), workingAt("agent-3", "2026-07-14T12:09:00.000Z")],
    slots: { "agent-1": 0, "agent-2": 1, "agent-3": 2 }
  });
  assert.equal(selectFollowFloorKey(projection, "slot-0"), "slot-2");
  assert.equal(selectFollowFloorKey(projection, null), "slot-2");
});

test("selectFollowFloorKey breaks ties deterministically so the camera cannot oscillate", () => {
  const projection = projectAgentCity({
    agents: regularAgents(3),
    activities: [workingAt("agent-2", "2026-07-14T12:05:00.000Z"), workingAt("agent-3", "2026-07-14T12:05:00.000Z")],
    slots: { "agent-1": 0, "agent-2": 1, "agent-3": 2 }
  });
  const first = selectFollowFloorKey(projection, null);
  assert.equal(first, selectFollowFloorKey(projection, null));
  assert.ok(first === "slot-1" || first === "slot-2");
});

test("selectFollowFloorKey can follow the global headquarters", () => {
  const projection = projectAgentCity({
    agents: [agent("default"), ...regularAgents(2)],
    activities: [workingAt("default", "2026-07-14T12:09:00.000Z")],
    slots: {}
  });
  assert.equal(selectFollowFloorKey(projection, null), "global");
});

test("agentCityFloors lists the headquarters alongside every occupied floor", () => {
  const projection = projectAgentCity({ agents: regularAgents(4), activities: [], slots: {} });
  const keys = agentCityFloors(projection).map((floor) => floor.key);
  assert.equal(keys[0], "global");
  assert.equal(keys.length, 5);
  assert.equal(new Set(keys).size, keys.length);
});

test("projectAgentCity projects currentAction and execution steps onto active floors", () => {
  const active = activity("agent-1", "working");
  active.currentAction = {
    id: "step-2",
    kind: "tool_call",
    name: "bash",
    status: "working",
    startedAt: "2026-07-14T12:00:02.000Z",
    finishedAt: "",
    durationMs: 0
  };
  active.steps = [
    {
      id: "step-1",
      kind: "model_call",
      name: "claude-3-7-sonnet",
      status: "completed",
      startedAt: "2026-07-14T12:00:00.000Z",
      finishedAt: "2026-07-14T12:00:01.000Z",
      durationMs: 1000
    },
    active.currentAction
  ];
  const projection = projectAgentCity({ agents: [agent("agent-1")], activities: [active], slots: {} });
  const floor = projection.buildings[0]?.floors[0];
  assert.equal(floor?.currentAction?.kind, "tool_call");
  assert.equal(floor?.currentAction?.name, "bash");
  assert.equal(floor?.steps?.length, 2);
});
