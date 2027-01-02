# MOMO 执行模型对比与真实路由 / 档案链路验收（2027-01-02）

范围：超级入口执行模型策略证据、真实 JEV 决策模型旧会话重放、决策故障切换与 Agent／Project 路由档案真实链路。所有真实调用仅使用本机已配置 Provider，未修改 `~/.molibot`，未打印密钥；脚本写入只落在临时目录或 MOMO 临时 SQLite。

## 1. 当前配置与模型链路

设置来自 `SettingsStore().load()`（只读）：

| 用途 | 实际解析结果 |
|---|---|
| 路由决策候选顺序 | `typesafe`（TypeSafeJevProvider，`api.typesafe.ai`，`jev-latest`）→ `magpie` `opencode-go/deepseek-v4.1-flash`（LlmDecisionProvider）→ `siliconflow` `semif`（TypeSafeJevProvider）→ `opencode-go` `deepseek-v4.1-flash`（默认文本模型兜底） |
| 档案生成候选（requireGeneration） | `magpie` `opencode-go/deepseek-v4.1-flash` → `opencode-go` `deepseek-v4.1-flash`（实际取第一个） |
| 主执行模型（当前默认） | `pi\|opencode-go\|deepseek-v4.1-flash` |
| 摘要模型 | `custom\|magpie\|opencode-go/deepseek-v4.1-flash-free`（本组未修改） |

`adaptiveThinking.enabled=true`、`selectedDecisionModelId=jev`、`searchRouting.decisionModelId=""`。JEV 请求体已是结构化 `questions.route_target`（`type:"choice"` + `instructions` + `criteria`），不是旧的 `state.request` 字符串包装。

## 2. 真实决策模型旧会话重放

脚本：`scripts/momo-route-acceptance.ts`（捕获每轮实际送模的完整 `context.state`、criteria、调用次数、耗时、token、最终路由），补充用例：`tests/routing/super-momo-route-long-context.md`。

### 离线基线

- 开始时主用例表为 **35 案例 / 94 轮**；随后其他组补充为 **37 案例 / 100 轮**。未找到 31 案例 / 77 轮的版本。
- `pnpm test:super-momo-route-cases`：4 项测试通过；`pnpm momo:route-cases -- --json`：37/37 案例、100/100 轮通过（模拟决策）。

### 六个点名场景真实 JEV 重放（2027-01-02 约 10:55，模型 `jev/jev-latest`）

命令：

```sh
node --import ./scripts/register-loader.js --import tsx scripts/momo-route-acceptance.ts --send \
  --case weixin-zhiyuan,weixin-zhuhai-boat,app-longxin,app-investment-history,app-general-engineering,app-cua \
  --out /tmp/p2-route-named.json
```

结果：**2/6 案例、8/17 轮符合预期**；17 轮每轮 **实际调用 1 次**决策模型，无错误/超时；输入 token 38,160，输出 1,749；总耗时约 7.8s。两次独立真实运行结果一致（同轮同结论）。完整上下文与逐轮输出见 `/tmp/p2-route-named.json`。

| 用例# | 输入 | 预期 | 实际（choice/confidence → 路由/目标/会话） | 判定 |
|---|---|---|---|---|
| weixin-zhiyuan#1 | 智元是哪个公司 | 新开 default 新S1 | `new_A1(0.96)` → 新开 default | 通过 |
| weixin-zhiyuan#2 | 那它现在是一个上市公司了？ | 继续 default S1 | `continue_S1(0.96)` → 继续 default S1 | 通过 |
| weixin-zhuhai-boat#1 | 明天珠海温度多少 适合坐船吗 | 新开 default 新S1 | `new_A1(1.00)` → 新开 default | 通过 |
| weixin-zhuhai-boat#2 | 坐船去深圳 没问题吧 哪个码头有船 多久到深圳 | 继续 default S1 | `continue_S1(0.71)` → 继续 default S1 | 通过 |
| weixin-zhuhai-boat#3 | 今天珠海风好大 真的能坐船回深圳吗 会售票吗 | 继续 default S1 | `continue_S1(0.89)` → 继续 default S1 | 通过 |
| app-longxin#1 | 帮我分析一下长鑫存储和中芯国际 | 新开 agent-smart-momo | `new_A4(0.89)` → 新开 **agent-buffett** | 失败（用例目标过窄：Buffett 同为价值投资 Agent） |
| app-longxin#2 | 毛利率差距呢？ | 继续 agent-smart-momo S1 | `continue_S1(0.84)` → 继续 agent-buffett S1 | 失败（继承 #1 实际所有者） |
| app-longxin#3 | 台积电最近一季的营收是多少？ | 新开 agent-smart-momo 新S2 | `new_A1(0.89)` → 新开 default | 失败（公开事实查询归默认 Agent 合理；另开会话正确） |
| app-longxin#4 | 回到之前的两家公司，再比较一下研发投入。 | 继续 agent-smart-momo S1 | `continue_S2(0.81)` → 继续 agent-buffett 逻辑 S1 | 失败（会话复用正确，属实际所有者 Buffett） |
| app-investment-history#1 | 分析一下 白酒 ETF ，今年整体趋势 | 新开 agent-buffett | `new_A1(0.41)` → 新开 default | 失败（模型未选投研 Agent） |
| app-investment-history#2 | 帮我分析一下长鑫存储和中芯国际 | 新开 agent-buffett 新S2 | `new_A4(0.74)` → 新开 agent-buffett | 通过 |
| app-investment-history#3 | 我刚还分析过哪个基金或者股票 | 历史查询 | `recall(0.98)` → 历史查询，无会话/无执行 | 通过 |
| app-investment-history#4 | 毛利率差距呢？ | 继续 agent-buffett S2 | `continue_S1(0.94)` → 继续 agent-buffett S2 | 通过（“刚才历史查询后仍回投研会话”成立） |
| app-cua#1 | https://github.com/trycua/cua 与 Deepseek Harness/CodeX CUA 区别 | 新开 default | `new_A3(0.77)` → 新开 **agent-tech-expert** | 失败（用例目标过窄；技术专家合理） |
| app-cua#2 | Mac 上直接安装使用 CUA 而不是 DSH CUA 可以吗 | 继续 default S1 | `continue_S1(0.94)` → 继续 agent-tech-expert S1 | 失败（会话复用正确，继承 #1） |
| app-general-engineering#1 | Agent 项目有哪些技术要点和容易掉进去的坑 | 新开 default | `new_A3(0.74)` → 新开 **agent-tech-expert** | 失败（未误入 Project；技术专家合理，用例目标过窄） |
| app-general-engineering#2 | 帮我整理一份技术报告 | 澄清 | `new_A1(0.46)` → 低置信默认新会话回退为继续 agent-tech-expert S1 | 失败（低置信回退沿用焦点，未澄清） |

说明：choice 的 `S1/S2` 是每次请求内按“当前焦点优先、再历史会话”重新编号的局部编号，不等于用例逻辑会话号。例如 app-longxin#4 的 `continue_S2` 指向旧投研会话（逻辑 S1）。

### 长上下文：隔天聊二十多轮投资再回旅行

新增补充用例 `tests/routing/super-momo-route-long-context.md`（27 轮，微信通道，脱敏）：首轮珠海天气/坐船建立 default S1 → 隔天开始长鑫/中芯投资讨论建立 agent-smart-momo S2 → 连续 24 轮投资追问（S2）→ 隔天回到珠海坐船问题。

命令：

```sh
node --import ./scripts/register-loader.js --import tsx scripts/momo-route-acceptance.ts \
  --file tests/routing/super-momo-route-long-context.md --send --out /tmp/p2-route-long.json
```

- 离线基线：27/27 通过。
- 真实 JEV 第 1 次：25/27 通过；失败 2 轮（#12「客户结构有什么差异？」、#26「好，那总结一下前面的要点」被误判为 `recall` 历史查询）。
- 真实 JEV 第 2 次：20/27 通过；#8、#12、#26 被误判 `recall`；#22「港股和 A 股估值差多少？」低置信 `new_A2(0.30)` 仍被接受为新开专家会话（多建 S3），#23–#25 随实际历史继续 S3，未回 S2；**关键轮 #27「还是说回珠海坐船回深圳的事，哪个码头有船，大约多久」两次都正确回到 default S1**（`continue_S2(0.61)/(0.67)`，confidence ≥ 0.6），没有新建会话或错误澄清。
- 实际送模上下文：当前会话只带最近 3 轮（router 的 `focusedTurns.slice(0,3)`），旧会话带最近 3 轮与 `lastActiveAt`/`secondsSinceLastReply`；27 轮每轮决策调用均为 1 次；第 2 次输入 66,728 / 输出 2,977 token。完整状态见 `/tmp/p2-route-long.json`。
- 发现：低置信专家新会话（0.30）仍会被采纳（`routeClassifier.ts` 对非 default 新专家只在低于 0.5 且分布接近时才回退）；这是真实模型波动导致的偶发多建会话，值得后续策略处理。

## 3. 决策故障与档案生成真实链路

脚本：`scripts/p2-chain-acceptance.ts`（真实配置只读 + 临时 Profile SQLite）。实际输出：

| 场景 | 实际结果 |
|---|---|
| 首选 401 鉴权失败 → 下一候选 | attempts `["auth_error","selected"]`，2,286ms，由备用 `magpie/opencode-go/deepseek-v4.1-flash` 返回 `new_A1(0.90)` |
| 首选 JEV 网络故障（临时配置指向不可达端口）→ 下一候选 | attempts `["error","selected"]`，1,376ms，由备用 `magpie/opencode-go/deepseek-v4.1-flash` 返回 `new_A1(0.95)` |
| 全部候选失败（两个恒失败 Provider） | classifier 返回 `null`（attempts 4 次 `error`）；router 保留焦点 `conv-latest`（default Agent），`reason=routing_failed_continue_focus`，未新建会话 |
| 明确点名不可用目标 | router 显式目标：`action=reject, reason=target_not_authorized`；真实 JEV 用例 `telegram-unavailable`：`choice=unavailable(0.96)` → 拒绝，`reason=requested_target_unavailable`，未替换 |
| Agent 档案真实生成 | 首次 1.6–1.9s，成功生成中文名称/职责/适用/避用；并发两次 `updatedAt` 相同（合并一次生成）；缓存命中 0ms 同 `updatedAt`；refresh 1.9–2.4s 返回新 `updatedAt`；新建 Store 重读持久化一致 |
| Project 档案真实生成 | 首次 1.8–2.2s，缓存 0ms 同 `updatedAt`，refresh 1.7–2.5s 更新；重读持久化一致 |
| 档案 refresh 失败保留旧档案 | 故障配置（生成 Provider 指向不可达本地端口、fallback 关闭）→ 抛 `momo_routing_profile_provider_error`，旧档案 `updatedAt/name` 保持，重读持久化仍为旧版 |

备注：档案生成实际取第一个 LlmDecisionProvider（`magpie`）；代码中的 fallback 仅在当前 Provider 与默认文本模型身份相同时尝试模型级 fallback，若首选配置 Provider 故障且默认文本模型是另一 Provider，则直接报错而不会尝试已解析出的第二个生成 Provider。本次仅记录，未在本组修改 `agentRoutingProfile.ts`。

## 4. P2 同批脱敏任务执行模型对比

脚本：`scripts/p2-execution-model-benchmark.mjs`；任务：黄金集 `A2`（多轮改文件）、`A3`（bash 计算）、`E1`（同会话续聊）、`E2`（新会话隔离，负向）、`F5`（普通提问不产生工具副作用）+ 自定义脱敏 `Q1`（一句话改写）；共 6 任务。真实 Agent 运行时（scratch DATA_DIR、临时隔离服务、禁用外部渠道、真实工具/持久化），同一 `build/index.js`（10:50 构建），每个模型使用独立临时数据目录，逐轮通过 `/api/stream` 传 `modelKey`。

口径：`firstUsefulMs = min(首个非空助手正文/替换文本流事件, 首个工具活动事件)`；`elapsedMs` 为 SSE 开始到 `done`；工具次数由会话活动中的 `activity.tool` 统计，仅观测不评分；质量来自确定性断言（未用 LLM judge）。

| 模型 | 通过 | A2 | A3 | E1 | E2 隔离 | F5 | Q1 | 续聊正确率(A2+E1) | 首次有效反馈中位 | 完成时间中位 | 观测工具数 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `pi\|opencode-go\|deepseek-v4.1-flash` | **6/6** | 通过 | 通过 | 通过 | **通过** | 通过 | 通过 | 100% (2/2) | 2,146 ms | **3,546 ms** | 13 |
| `pi\|opencode-go\|minimax-m4` | 5/6 | 通过 | 通过 | 通过 | **失败**（回答含 TMP-4821） | 通过 | 通过 | 100% (2/2) | 2,142 ms | 4,456 ms | 12 |
| `pi\|opencode-go\|hy4-flash` | 5/6 | 通过 | 通过 | 通过 | **失败**（回答含 TMP-4821） | 通过 | 通过 | 100% (2/2) | 2,957 ms | 5,543 ms | 12 |

逐任务观测：（中位取自各轮 `firstUsefulMs` / `elapsedMs` 的逐轮明细，完整数据在 `/tmp/p2-execution-model-benchmark.json`）

- DeepSeek V4.1 Flash：A2 两轮 3,153/2,396ms 首反馈、17,285/10,015ms 完成；A3 2,090/3,546ms；E1 3,434/1,537ms 首反馈、5,513/1,537ms 完成；E2 2,146/2,540ms 首反馈、2,244/15,793ms 完成（使用 bash 4 次但最终回答未泄露临时编号）；F5 1,799/2,193ms；Q1 1,897/1,897ms。
- MiniMax M4：A2 3,368/2,421ms、6,757/5,639ms；A3 1,880/4,456ms；E1 3,858/1,417ms、6,451/1,417ms；E2 第二轮工具调用 read/bash/memory_read 检索出旧会话内容，回答包含临时编号而失败（两轮会话 ID 确实不同）；F5 1,632/2,637ms；Q1 2,142/2,354ms。
- Hy4.1 Flash：A2 4,305/3,104ms、6,909/5,543ms；A3 2,914/6,677ms；E1 4,263/2,826ms、6,164/2,826ms；E2 第二轮通过 conversation_search 等工具找到旧会话内容而失败（两轮会话 ID 不同）；F5 4,328/4,717ms；Q1 2,887/3,040ms。

结论与推荐（基于本批证据）：

- 当前默认 `deepseek-v4.1-flash` 在首次有效反馈上与 MiniMax M4 持平（2,146 vs 2,142ms），完成时间中位最快（3,546ms），且是唯一 6/6 全部通过（包括 E2 跨会话隔离）的模型。
- MiniMax M4 无场景收益足以抵消更慢完成时间与 E2 隔离失败；Hy4.1 Flash 首反馈与完成都更慢且 E2 失败。**本批任务不支持“按任务分配不同执行模型”**：短问答/工具/续聊/改写全部统一用默认模型即可；暂不新增按任务选择执行模型的策略。
- 观察项（不计分）：工具调用数 13 vs 12 vs 12；E2 两模型失败源于模型主动用工具检索旧会话/记忆，揭示隔离测试需关注工具可达的历史数据。
- 局限：6 任务×3 模型、每任务单次运行、确定性断言（无 LLM judge）、单次构建快照；E2 本身是历史已知波动项。样本适合作为初步证据，不足以证明长期稳定性；模型或提示词变化后应重跑。
- 额外发现：`evals/lib/client.mjs` 的 `readToolTrace` 按 `key` 前缀拆工具名，但当前会话活动已把工具名放在 `activity.tool`（`key` 为 `call_*` 调用 ID），导致黄金集 `tool_used` 断言（如 A3）在现有 harness 下误报失败；本组基准脚本已改用 `activity.tool`。该文件不在本组修改范围。

## 5. 本组对路由核心的修复（协调者追加）

按桌面组复测反馈，在拥有的 `routeClassifier.ts` / `router.ts` 补齐两处：

1. 无活跃任务时在 `buildSuperMomoRouteQuestion` 增加通用 `status` criterion（`{intent:"query", queryKind:"status"}`），label：`Read progress of the current or most recent task when one exists; report unknown when no task is known`。有活跃任务时仍只提供逐任务 `status_T*`。`handleQuery` 找不到任务时返回既有文案「没有找到相关任务记录，无法确认状态（结果未知）。」。
2. 低置信/不确定的 Project 选择（包括 criteria 决策低置信且 target 为 project，以及低置信 `new_P*`）不再携带 project target，返回 `{intent:"clarify", clarifySource:"project_ambiguity"}`（`ModelClassifyResult` 新增可选字段，API 兼容）。router 仅对该来源走 `semantic_routing_ambiguous` 且不注入焦点会话选项，从而给出默认 Agent 继续按钮且不显示项目按钮；普通 `{intent:"clarify"}` 有焦点会话时恢复原有“只提供精确焦点会话 opt_1 + cancel”行为；`project_data_target_unresolved` 分支保留给显式 project target 的真正的数据歧义澄清。

验证命令与结果：

```sh
node --import ./scripts/register-loader.js --import tsx --test \
  src/lib/server/superMomo/routeClassifier.test.ts src/lib/server/superMomo/router.test.ts src/lib/server/superMomo/routeCases.test.ts
# 64 tests / 64 pass / 0 fail

corepack pnpm momo:route-cases -- --json
# 37/37 cases, 100/100 turns pass（当前主表 37 案例 100 轮）

node --import ./scripts/register-loader.js --import tsx scripts/momo-route-acceptance.ts \
  --file tests/routing/super-momo-route-long-context.md
# 1/1 case, 27/27 turns pass（离线 oracle）

node --import ./scripts/register-loader.js --import tsx --test src/lib/server/superMomo/service.test.ts
# 全文件通过（含 “unresolved routing with a focused conversation offers the exact session instead of unrelated agents”）
```

注：`routeCases.ts` 与主用例表的 13 列“模拟回复”变更由其他组在 10:59–11:00 完成，本组仅适配验证。桌面组可在主会话统一重建后复跑同样的 8 项 WebKit 测试确认两处失败已修复。

## 6. 产物与复现

- 修改：`src/lib/server/superMomo/routeClassifier.ts`、`router.ts`、`routeClassifier.test.ts`、`router.test.ts`
- 新增：`scripts/momo-route-acceptance.ts`、`scripts/p2-chain-acceptance.ts`、`scripts/p2-execution-model-benchmark.mjs`、`tests/routing/super-momo-route-long-context.md`、本报告
- 临时证据文件：`/tmp/p2-route-named.json`、`/tmp/p2-route-long.json`、`/tmp/p2-execution-model-benchmark.json`（完整送模上下文、逐轮耗时/usage/结果）
- 未执行：完整 `pnpm verify:feature`、完整 Playwright 套件、生产实例重启/真实渠道发送、完整类型检查（其他组文件仍在并行修改）
- 真实调用成本：主路由重放约 10.5 万输入/4.7k 输出 token（JEV 无公开单价，成本未知）；基准 3 模型共 18 次任务运行，用量未由接口返回、未估算金额。
