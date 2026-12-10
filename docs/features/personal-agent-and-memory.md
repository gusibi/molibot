# Personal Agent and Memory

Molibot is built for an Agent that works with you over time, not a chat that starts from zero every session.

## What it helps with

- Keep conversations and session state available across Web, Desktop, and supported chat channels.
- Retain governed memories about preferences, projects, and working context.
- Show which memories entered a completed turn and let you review or suppress future use.
- Keep Agent, project, and ordinary conversation contexts separate so one role does not silently inherit another role's work.

## Start here

1. Configure a provider and create an Agent in Settings.
2. In Desktop, the default Agent appears first. Global New chat uses it; each enabled Agent’s + button starts that Agent’s draft. Select an Agent to open its home, then send the first message to create a Session. Expand its history independently, or open Full history for archived sessions and source filters. Web continues to use configured Web Profiles.
3. Review saved and pending memories from the Memory settings area.

In Desktop, enable **Developer mode** in Settings and open **Extensions → Plugins → Memory Backend → Memory reflection** to choose the text model for daily reflection and idle extraction. The default follows the compaction model when configured, then the global text model.

## Desktop Agent overview

The Overview opens in Atelier by default. Each group shows up to 10 Agents in the room. Momo appears as a pug. The cast also includes robots and aliens, and Agents retain their character across activity changes. Working Agents appear at one of ten desks in the foreground. Idle Agents use the lounge at the back of the same room. They relax on seats, play with a ball, play table tennis in pairs, or ride the exercise bike. Their activities change as Agents leave for work or return. Each active task shows its summary and current action when the activity feed provides them. Waiting approvals have a count above the scene. Select an Agent to inspect its activity or open its chat.

With more than 10 members, turn the page to see the next group. Working Agents appear first. All Agents opens the full roster. The activity feed reports active and recent runs. It has no queue count.

## Ordinary Session identity

The first message fixes the Session’s Agent. Session model overrides take precedence over the current Agent’s default and then the global default. Each Agent keeps its own new-chat draft. Restarting restores the last selected page or Session.

Settings → Agents controls the default Agent, avatar, description, sidebar visibility, enabled state and owner memory sharing. A disabled Agent retains readable history but cannot start new turns or scheduled attempts. Deletion requires resolving channel/task references and pending work; ordinary history is archived and the deleted ID cannot be reused. Private memories remain stored but are excluded from other Agents.

Unknown historical ownership is never guessed. Use Desktop’s explicit claim action before continuing an unassigned local Session. External mirrors can be classified by Agent while remaining read-only. The standalone Web page has no claim control; an unknown old Web Session must first be claimed from Desktop.

## Desktop Agent composer

When the composer can accept attachments, pastes of 4,000 or more characters or at least 40 lines become `.txt` attachments. Use **Move text into message** to append the original text to the draft. Short pastes stay inline. Sending pasted text with an empty message asks the Agent to read the attachment and respond.

Image thumbnails appear in the draft and in the outgoing message while the Agent is working. Saved images remain available when the conversation is reopened.

Before sending, select a draft image or text attachment to preview it. Large text previews show the first 256 KB. The outgoing attachment contains the full file. The composer shows each file's size and warns when the attachments alone reach the request body limit reported by the connected service.

When a draft fills the compact composer, expand it to see more lines. Expanding and collapsing keeps the text, selection, and composer controls.

## Boundaries

Memory is configurable and reviewable. It is not a claim that every conversation will be remembered forever, and it should not replace source documents or project history.

- **Memory navigation and uncollected records**: Desktop Memory is organized into four views: Overview, Topics, All Memories, and Uncollected (`概览、主题、全部记忆、未收录`). Uncollected (`未收录`) lists inputs that did not pass write checks (ordered by content, rejection reason, source, write action, and timestamp, with search across content/reason/source and matched/loaded counts) and states explicitly that they do not participate in recall; Advanced Management holds status and maintenance actions only, without duplicating the memory or uncollected lists.
- **Overview reading and review**: The profile initially shows a 180-character preview; expand it to read the full returned profile and its selection metadata. Pending candidates have a counted disclosure above the reading panels. Empty focus, attention, recent and preference panels are omitted. Recent memories and stable preferences show three entries each with a path to All Memories; preference entries open their memory editor. Maintenance and vector-model navigation stay separate from the view tabs.
- **Per-record vector status**: Desktop All Memories displays the database-backed embedding presence per record (`已有向量 / 未生成向量 / 向量状态未知`) using the shared status badge rather than inferring vector presence from model configuration or service availability. Running backfill from Advanced Management refreshes All Memories on completion.

## Related documentation

- [Memory usage, trace, and feedback design](../designs/memory/memory-usage-trace-and-feedback.md) (delivered)
- [ADR 0001: memory namespace and turn-retention semantics](../adr/0001-memory-namespace-and-turn-retention.md)
- [Memory improvement plan v3 (archived)](../archive/requirements/memory-improvement-plan-v3.md)
- [Project session provenance (archived)](../archive/requirements/project-session-provenance-and-inspection.md)
- [Personal Agent V1 requirements and acceptance](../requirements/personal-agent-experience-v1.md)
- [Delivered changes](../../features.md)
