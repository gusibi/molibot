import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const SYNC_STATE_FILE = "sync-state.json";
const SEEN_IDS_FILE = "seen-ids.json";
const MAX_SEEN_IDS = 2_000;
const MAX_BATCH_CONTENT_CHARS = 4_000;
const MAX_PREVIEW_ITEMS = 20;
const VALID_FILTER_MODES = new Set(["x_article", "auto", "url_only", "all"]);
const DEFAULT_FILTER_MODE = "x_article";
const DEFAULT_MIN_CONTENT_LENGTH = 500;

const X_HOSTS = new Set([
  "x.com",
  "www.x.com",
  "mobile.x.com",
  "pic.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
  "pic.twitter.com",
  "t.co"
]);

const DEFAULT_BATCH_INSTRUCTION = "请将以下 Twitter/X 点赞中的新文章整理为博客 Markdown，并按当前项目规范发布。";

const BATCH_EXECUTION_RULES = [
  "执行要求（务必遵守）：",
  "1. 逐条核对是否已在项目来源索引（如 docs/blog-source-index.md）中收录，已收录的直接跳过。",
  "2. 若条目包含文章链接，请使用 Grabby 抓取完整正文；如确认某条并非完整文章（例如短推文、截断内容、纯链接或磁力链清单），直接跳过并记录原因。",
  "3. 所有有效文章全部整理完成后，统一执行一次 git commit 与 push（不要每篇单独提交触发重复构建）。",
  "4. 在最终总结中分别列出「已收录/发布」与「已跳过（附原因）」的条目。"
].join("\n");

const DEFAULT_COMPLETION_CONDITIONS = [
  "逐条核对候选文章，跳过已收录或非完整文章的条目",
  "将所有有效文章按当前项目规范整理并保存为博客 Markdown 文件",
  "全部整理完成后统一提交并 push 一次，并在总结中列出已发布与已跳过的条目"
];

function readJsonFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeJsonFile(filePath, data) {
  if (!filePath) return;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  } catch {
    // Best-effort diagnostic/state persistence.
  }
}

function readSyncState(dataDir) {
  return dataDir ? readJsonFile(path.join(dataDir, SYNC_STATE_FILE)) : null;
}

function writeSyncState(dataDir, state) {
  if (dataDir) writeJsonFile(path.join(dataDir, SYNC_STATE_FILE), state);
}

function readSeenIds(dataDir) {
  if (!dataDir) return [];
  const parsed = readJsonFile(path.join(dataDir, SEEN_IDS_FILE));
  if (!Array.isArray(parsed?.ids)) return [];
  return parsed.ids.map((id) => String(id ?? "").trim()).filter(Boolean);
}

function appendSeenIds(dataDir, existingList, addedIds) {
  if (!dataDir || addedIds.length === 0) return;
  const seen = new Set(existingList);
  const merged = [...existingList];
  for (const rawId of addedIds) {
    const id = String(rawId ?? "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
  }
  const trimmed = merged.length > MAX_SEEN_IDS ? merged.slice(merged.length - MAX_SEEN_IDS) : merged;
  writeJsonFile(path.join(dataDir, SEEN_IDS_FILE), {
    ids: trimmed,
    updatedAt: new Date().toISOString()
  });
}

function resolveFilterMode(value) {
  return VALID_FILTER_MODES.has(value) ? value : DEFAULT_FILTER_MODE;
}

function resolveMinContentLength(value) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.round(value))
    : DEFAULT_MIN_CONTENT_LENGTH;
}

function parseToolArguments(rawJson) {
  const trimmed = typeof rawJson === "string" ? rawJson.trim() : "";
  if (!trimmed) return {};
  const parsed = JSON.parse(trimmed);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("MCP 工具参数必须是合法的 JSON 对象。");
  }
  return parsed;
}

function extractRawPayload(mcpResult) {
  if (!mcpResult) return [];
  if (Array.isArray(mcpResult)) return mcpResult;
  if (mcpResult.structuredContent !== undefined) return mcpResult.structuredContent;

  const content = Array.isArray(mcpResult.content) ? mcpResult.content : [];
  const textParts = content
    .filter((part) => part && typeof part === "object" && typeof part.text === "string")
    .map((part) => part.text.trim())
    .filter(Boolean);

  if (textParts.length > 0) {
    const joined = textParts.join("\n");
    try {
      return JSON.parse(joined);
    } catch {
      const parsedItems = [];
      for (const part of textParts) {
        try {
          parsedItems.push(JSON.parse(part));
        } catch {
          // Ignore unparseable text fragment.
        }
      }
      if (parsedItems.length > 0) return parsedItems;
    }
  }
  return mcpResult;
}

function unwrapItemList(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];
  for (const key of ["items", "data", "likes", "bookmarks", "tweets", "posts", "articles", "results", "records"]) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  if (payload.data && typeof payload.data === "object") {
    return unwrapItemList(payload.data);
  }
  return [];
}

function firstNonEmptyString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function collectCandidateUrls(raw, primaryUrl) {
  const urls = new Set();
  const add = (value) => {
    if (typeof value === "string" && value.trim()) urls.add(value.trim());
  };
  add(primaryUrl);
  add(raw.url);
  add(raw.article_url);
  add(raw.articleUrl);
  for (const list of [raw.urls, raw.links]) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      add(typeof entry === "string" ? entry : entry?.expanded_url || entry?.url);
    }
  }
  return Array.from(urls);
}

function isXArticleUrl(candidate) {
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase();
    const isXHost = host === "x.com" || host === "twitter.com" || host.endsWith(".x.com") || host.endsWith(".twitter.com");
    if (!isXHost) return false;
    return parsed.pathname.includes("/article/") || parsed.pathname.startsWith("/i/article");
  } catch {
    return false;
  }
}

function isExternalArticleUrl(candidate) {
  if (isXArticleUrl(candidate)) return true;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase();
    if (X_HOSTS.has(host) || host.endsWith(".twimg.com")) return false;
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function measureProse(text) {
  const stripped = String(text ?? "")
    .replace(/magnet:\?[^\s]+/gi, "")
    .replace(/https?:\/\/[^\s]+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return stripped.length;
}

function detectLinkDump(text, proseLength) {
  const source = String(text ?? "");
  const magnetCount = (source.match(/magnet:\?/gi) || []).length;
  if (magnetCount >= 2) return true;
  const totalNonWs = source.replace(/\s+/g, "").length;
  if (totalNonWs >= 120 && proseLength / totalNonWs < 0.35) return true;
  return false;
}

function detectLikelyTruncated(text, proseLength) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return false;
  if (/(?:\.\.\.|…)\s*https?:\/\/t\.co\/\w+$/i.test(trimmed)) return true;
  if (/https?:\/\/t\.co\/\w+$/i.test(trimmed) && proseLength < 360) return true;
  if (/(?:\.\.\.|…)$/.test(trimmed) && proseLength < 360) return true;
  return false;
}

function normalizeLikeItem(raw, index) {
  if (!raw || typeof raw !== "object") return null;
  const id = firstNonEmptyString(
    raw.id !== undefined ? String(raw.id) : "",
    raw.tweet_id !== undefined ? String(raw.tweet_id) : "",
    raw.tweetId !== undefined ? String(raw.tweetId) : "",
    raw.item_id !== undefined ? String(raw.item_id) : "",
    raw.external_id !== undefined ? String(raw.external_id) : "",
    raw.url,
    raw.source_url,
    raw.link,
    `row-${index}`
  );
  const url = firstNonEmptyString(
    raw.article_url,
    raw.articleUrl,
    raw.canonical_url,
    raw.canonicalUrl,
    raw.url,
    raw.source_url,
    raw.link,
    raw.permalink
  );
  // Grabby returns X Article body/preview under `article_text` while `text` holds the short teaser tweet.
  const content = firstNonEmptyString(
    raw.markdown,
    raw.article_content,
    raw.articleContent,
    raw.article_text,
    raw.articleText,
    raw.content,
    raw.body,
    raw.full_text,
    raw.fullText,
    raw.text,
    raw.summary,
    raw.description
  );
  const rawTitle = firstNonEmptyString(
    raw.article_title,
    raw.articleTitle,
    raw.title,
    raw.headline,
    content.split(/\r?\n/)[0]?.slice(0, 80)
  );
  const author = firstNonEmptyString(
    raw.author_handle,
    raw.authorHandle,
    raw.author_name,
    raw.authorName,
    typeof raw.author === "string" ? raw.author : raw.author?.username || raw.author?.name,
    raw.username,
    raw.user?.screen_name || raw.user?.name
  );
  const type = firstNonEmptyString(
    raw.content_type,
    raw.contentType,
    raw.type,
    raw.kind,
    raw.category
  ).toLowerCase();

  const candidateUrls = collectCandidateUrls(raw, url);
  const hasXArticleUrl = candidateUrls.some(isXArticleUrl);
  const isXArticle = Boolean(
    raw.is_article || raw.isArticle || raw.has_article || raw.hasArticle || raw.article || hasXArticleUrl
  );
  const hasExternalArticleUrl = candidateUrls.some(isExternalArticleUrl);
  const proseLength = measureProse(content);

  return {
    id,
    title: rawTitle || `Twitter Like ${id}`,
    author,
    url,
    content,
    type,
    isXArticle,
    hasArticleFlag: isXArticle,
    hasExternalArticleUrl,
    isThread: Boolean(raw.is_thread || raw.isThread || type === "thread"),
    proseLength,
    isLinkDump: detectLinkDump(content, proseLength),
    isLikelyTruncated: detectLikelyTruncated(content, proseLength)
  };
}

function isArticleItem(item, mode, minContentLength) {
  if (mode === "all") return true;
  if (mode === "x_article") return item.isXArticle;
  if (mode === "url_only") return item.isXArticle || item.hasExternalArticleUrl;
  // "auto": X Article + complete long-form prose (reject magnet/link dumps & truncated teasers).
  if (item.isXArticle) return true;
  if (item.isLinkDump || item.isLikelyTruncated) return false;
  if (["article", "blog", "essay", "longform", "long_form", "note"].includes(item.type)) return true;
  return item.proseLength >= minContentLength;
}

function formatItemExcerpt(content) {
  const trimmed = String(content ?? "").trim();
  if (!trimmed) return "（抓取结果未包含正文，请根据来源链接用 Grabby 读取全文。）";
  if (trimmed.length > MAX_BATCH_CONTENT_CHARS) {
    return `${trimmed.slice(0, MAX_BATCH_CONTENT_CHARS)}\n\n[...已截断，完整正文请用 Grabby 抓取来源链接]`;
  }
  return trimmed;
}

function renderBatchGoal(template, items) {
  const custom = typeof template === "string" ? template.trim() : "";
  const header = custom || DEFAULT_BATCH_INSTRUCTION;
  const sections = items.map((item, idx) => [
    `### ${idx + 1}. ${item.title}`,
    `- Tweet ID：${item.id}`,
    `- 作者：${item.author || "未知"}`,
    `- 链接：${item.url || "无"}`,
    `- 类型：${item.isXArticle ? "X Article" : (item.type || "推文")}`,
    "",
    "内容摘要 / 正文：",
    formatItemExcerpt(item.content)
  ].join("\n"));

  return [
    header,
    "",
    BATCH_EXECUTION_RULES,
    "",
    `本次待处理候选共 ${items.length} 条：`,
    "",
    sections.join("\n\n---\n\n")
  ].join("\n");
}

async function fetchNormalizedItems(cfg, host) {
  const serverId = typeof cfg.serverId === "string" ? cfg.serverId.trim() : "";
  const toolName = typeof cfg.toolName === "string" ? cfg.toolName.trim() : "";
  if (!serverId) throw new Error("请先选择 MCP Server（例如 grabby）。");
  if (!toolName) throw new Error("请先选择用于拉取 Twitter Like 的 MCP 工具。");

  const args = parseToolArguments(cfg.toolArgumentsJson);
  const rawResult = await host.mcp.call(serverId, toolName, args);
  const payload = extractRawPayload(rawResult);
  const list = unwrapItemList(payload);
  return list.map(normalizeLikeItem).filter(Boolean);
}

export async function getOptions(_input, ctx) {
  const [projects, agents, mcpServers] = await Promise.all([
    ctx.host.listProjects(),
    ctx.host.listAgents(),
    ctx.host.mcp.listServers()
  ]);
  return {
    projects,
    agents,
    mcpServers,
    lastSync: readSyncState(ctx.dataDir)
  };
}

export async function listMcpTools(input, ctx) {
  const serverId = typeof input?.serverId === "string" ? input.serverId.trim() : "";
  if (!serverId) return [];
  return ctx.host.mcp.listTools(serverId);
}

export async function testFetch(input, ctx) {
  const cfg = { ...ctx.config, ...(input && typeof input === "object" ? input : {}) };
  const mode = resolveFilterMode(cfg.articleFilterMode);
  const minLen = resolveMinContentLength(cfg.minContentLength);

  const items = await fetchNormalizedItems(cfg, ctx.host);
  const matched = items.filter((item) => isArticleItem(item, mode, minLen));
  const seenSet = new Set(readSeenIds(ctx.dataDir));

  let existingCount = 0;
  const preview = [];
  for (const item of matched) {
    const exists = seenSet.has(item.id);
    if (exists) existingCount += 1;
    if (preview.length < MAX_PREVIEW_ITEMS) {
      preview.push({
        id: item.id,
        title: item.title,
        url: item.url,
        author: item.author,
        type: item.isXArticle ? "x_article" : (item.type || (item.hasExternalArticleUrl ? "url" : "text")),
        alreadyExists: exists
      });
    }
  }

  const newCount = matched.length - existingCount;
  return {
    scanned: items.length,
    matched: matched.length,
    existingCount,
    newCount,
    willCreateTasks: newCount > 0 ? 1 : 0,
    preview
  };
}

export async function poll(_input, ctx) {
  const cfg = ctx.config ?? {};
  const projectId = typeof cfg.projectId === "string" ? cfg.projectId.trim() : "";
  const serverId = typeof cfg.serverId === "string" ? cfg.serverId.trim() : "";
  const toolName = typeof cfg.toolName === "string" ? cfg.toolName.trim() : "";
  const nowIso = new Date().toISOString();

  if (!serverId || !toolName || !projectId) {
    const state = {
      lastRunAt: nowIso,
      status: "skipped",
      reason: "配置不完整（需要选择 MCP Server、工具和目标项目）。",
      scanned: 0,
      matched: 0,
      newItems: 0,
      created: 0,
      skippedExisting: 0
    };
    writeSyncState(ctx.dataDir, state);
    return state;
  }

  const mode = resolveFilterMode(cfg.articleFilterMode);
  const minLen = resolveMinContentLength(cfg.minContentLength);
  const conditions = Array.isArray(cfg.completionConditions) && cfg.completionConditions.length > 0
    ? cfg.completionConditions.map((line) => String(line ?? "").trim()).filter(Boolean)
    : DEFAULT_COMPLETION_CONDITIONS;

  try {
    const items = await fetchNormalizedItems(cfg, ctx.host);
    const matched = items.filter((item) => isArticleItem(item, mode, minLen));
    const seenList = readSeenIds(ctx.dataDir);
    const seenSet = new Set(seenList);

    const newItems = [];
    const batchDedup = new Set();
    let skippedExisting = 0;
    for (const item of matched) {
      if (seenSet.has(item.id) || batchDedup.has(item.id)) {
        skippedExisting += 1;
        continue;
      }
      batchDedup.add(item.id);
      newItems.push(item);
    }

    if (newItems.length === 0) {
      const state = {
        lastRunAt: nowIso,
        status: "ok",
        scanned: items.length,
        matched: matched.length,
        newItems: 0,
        created: 0,
        skippedExisting
      };
      writeSyncState(ctx.dataDir, state);
      return state;
    }

    const sortedIds = newItems.map((item) => item.id).sort();
    const batchHash = crypto.createHash("sha1").update(sortedIds.join(",")).digest("hex").slice(0, 12);
    const batchExternalId = `batch:${batchHash}`;
    const title = newItems.length === 1
      ? `博客整理：${newItems[0].title}`
      : `博客批量整理：${newItems.length} 篇 X 文章`;

    const submission = await ctx.host.kanban.submit({
      title,
      goal: renderBatchGoal(cfg.promptTemplate, newItems),
      projectId,
      ...(typeof cfg.agentId === "string" && cfg.agentId.trim() ? { agentId: cfg.agentId.trim() } : {}),
      externalId: batchExternalId,
      ...(newItems[0].url ? { sourceUrl: newItems[0].url } : {}),
      autoStart: cfg.autoStart === true,
      humanAcceptance: cfg.humanAcceptance !== false,
      approvalPolicy: "suspend",
      completionConditions: conditions.map((description) => ({ description }))
    });

    if (submission?.created || submission?.executionId) {
      appendSeenIds(ctx.dataDir, seenList, newItems.map((item) => item.id));
    }

    const created = submission?.created ? 1 : 0;
    const state = {
      lastRunAt: nowIso,
      status: "ok",
      scanned: items.length,
      matched: matched.length,
      newItems: created ? newItems.length : 0,
      created,
      skippedExisting: created ? skippedExisting : skippedExisting + newItems.length
    };
    writeSyncState(ctx.dataDir, state);
    return state;
  } catch (error) {
    const state = {
      lastRunAt: nowIso,
      status: "error",
      error: error instanceof Error ? error.message : String(error),
      scanned: 0,
      matched: 0,
      newItems: 0,
      created: 0,
      skippedExisting: 0
    };
    writeSyncState(ctx.dataDir, state);
    throw error;
  }
}
