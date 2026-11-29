import assert from "node:assert/strict";
import test from "node:test";
import { collectTurnMiniAppCards } from "./turnMiniAppCards";

test("collectTurnMiniAppCards collects successful Mini App cards from activities and skips errors", () => {
  const cards = collectTurnMiniAppCards({
    activities: [
      {
        key: "call-1",
        kind: "tool",
        tool: "miniapp__md-preview__preview",
        label: "Preview Markdown Document",
        state: "success",
        miniAppCard: {
          title: "Antigravity 最佳实践拆解",
          subtitle: "Opened in MD Preview",
          icon: "eye",
          fields: [],
          link: "molibot://miniapp/md-preview/doc/doc-1"
        }
      },
      {
        key: "call-2",
        kind: "tool",
        tool: "miniapp__todo__add",
        label: "Add Todo",
        state: "error",
        miniAppCard: {
          title: "Should be skipped",
          fields: [],
          link: "molibot://miniapp/todo/item/1"
        }
      }
    ]
  });

  assert.deepEqual(cards, [
    {
      title: "Antigravity 最佳实践拆解",
      subtitle: "Opened in MD Preview",
      icon: "eye",
      fields: [],
      link: "molibot://miniapp/md-preview/doc/doc-1"
    }
  ]);
});

test("collectTurnMiniAppCards deduplicates repeated calls to the same link keeping the latest card", () => {
  const cards = collectTurnMiniAppCards({
    steps: [
      {
        kind: "activity",
        activity: {
          key: "call-1",
          kind: "tool",
          tool: "miniapp__md-preview__preview",
          label: "Preview",
          state: "success",
          miniAppCard: {
            title: "First pass",
            subtitle: "Unresolved image",
            fields: [],
            link: "molibot://miniapp/md-preview/doc/doc-1"
          }
        }
      },
      {
        kind: "activity",
        activity: {
          key: "call-2",
          kind: "tool",
          tool: "miniapp__note__create",
          label: "Create Note",
          state: "success",
          miniAppCard: {
            title: "Meeting note",
            fields: [],
            link: "molibot://miniapp/note/note/n-1"
          }
        }
      },
      {
        kind: "activity",
        activity: {
          key: "call-3",
          kind: "tool",
          tool: "miniapp__md-preview__preview",
          label: "Preview",
          state: "success",
          miniAppCard: {
            title: "Updated pass",
            subtitle: "Opened in MD Preview",
            fields: [],
            link: "molibot://miniapp/md-preview/doc/doc-1"
          }
        }
      }
    ]
  });

  assert.deepEqual(cards.map((card) => ({ title: card.title, link: card.link })), [
    { title: "Meeting note", link: "molibot://miniapp/note/note/n-1" },
    { title: "Updated pass", link: "molibot://miniapp/md-preview/doc/doc-1" }
  ]);
});
