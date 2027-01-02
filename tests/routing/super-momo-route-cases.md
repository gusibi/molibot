# SuperMomo 路由对话用例表

这张表是 MOMO 语义路由的全部对话预期用例。每一行代表一轮用户消息，列出该轮应该继续哪个会话、新开哪个会话、选择哪个 Agent / Project，或对活跃任务做什么操作。用例按 `端` 区分：桌面/Web MOMO（`app`）、微信 MOMO（`weixin`）、飞书 MOMO（`feishu`）与 Telegram MOMO（`telegram`）。

用 `pnpm test:super-momo-regression` 另行验证会话创建数、执行次数、路由中的补充合并，以及选择默认 Agent 后恢复原请求。见 [事故回归清单](../regression/super-momo-cases.mjs)。

## 端与候选范围

- `app` 桌面 / Web MOMO：默认 Agent `default`（Momo）；领域 Agent `agent-smart-momo`（聪明的魔魔）、`agent-tech-expert`（Linus）、`agent-buffett`（Buffett）、`agent-fitness-coach`（Fitness Coach）；Project `p1`（运营项目）、`p2`（Market Digest）
- `weixin` 微信 MOMO：默认 Agent `default`；领域 Agent `agent-smart-momo`、`agent-tech-expert`、`agent-fitness-coach`；Project `p1`、`p2`
- `feishu` 飞书 MOMO：默认 Agent `default`；领域 Agent `agent-smart-momo`；Project `p1`、`p2`
- `telegram` Telegram MOMO：默认 Agent `default`；领域 Agent `agent-tech-expert`；Project `p1`、`p2`

## 表格字段

- `预期路由`：`新开`（新建会话）、`继续`（沿用已有会话）、`补充合并`（并入排队/路由中的同一任务）、`插队`（注入运行中的同一任务）、`依赖等待`（等待活跃任务完成后继续）、`状态查询`、`历史查询`、`停止`、`纠正`、`审批通过`、`审批拒绝`、`澄清`、`不可用`
- `预期目标`：Agent ID（如 `default`、`agent-smart-momo`）、Project ID（如 `p1`）、活跃任务 `T1`，或 `—`
- `预期会话`：`新 S1` 表示本轮新开会话 S1；`S1` 表示继续本用例内编号为 S1 的会话；同一用例内按首次创建顺序编号
- `间隔`：距离本轮上一条消息的模拟时间间隔，用于构造 `secondsSinceLastReply` 与本地时间；`—` 表示首轮
- `任务状态`：本轮路由后对活跃任务的处理。`T1=运行中` / `T1=排队中` / `T1=待审批` 把本轮请求保留为活跃任务 T1；`T1=完成` 结束当前 T1；`—` 不改变任务状态
- `模拟响应`：仅离线自检使用的模拟决策结果。`—` 返回与预期一致的正常选择（置信度 0.95）；`新默认@0.46` 模拟低置信度误选默认 Agent 新会话；`新专家@0.52` / `继续@0.52` 模拟 0.52 的专家选择或续聊；`新项目@0.35` 模拟低置信度选择 Project；`故障` 模拟决策器抛错；`超时` 让决策请求等到分类器截止时间
- `说明`：该轮的预期理由；`--send` 使用真实 JEV 决策模型时忽略 `模拟响应` 列
- `模拟回复` 是为补足指代而编写的助手摘要，并非真实回答。两种模式都只在本轮完成后将其加入后续历史。`—` 表示不提供回复文本。
- 只有通用工程问答允许 `default/agent-tech-expert` 两个候选。离线模拟采用首项，真实回放按实际选择推进。续聊仍须返回同一个会话。项目、任务操作和会话编号都精确匹配。

## 预期判定

原有 94 条用户消息保留原文。按本表的候选档案，具体公司比较统一交给 Buffett，行情涨幅查询由默认助手处理。普通交付物没有项目归属线索时，不能推断私有项目。运营项目管理账号周报和已发布帖子指标。补充同一份未完成报告的格式属于插队，另做一份依赖结论的交付物才等待。

另加 6 轮明确项目归属和独立交付的对照用例。离线自检验证路由映射和故障回退，不能衡量模型准确率。真实回放若没有有效模型响应，即使回退结果碰巧正确也记为失败。

## 全量用例

| 用例 | 端 | 场景 | 轮次 | 间隔 | 用户消息 | 预期路由 | 预期目标 | 预期会话 | 任务状态 | 模拟响应 | 说明 | 模拟回复 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-longxin | app | 长鑫/中芯投资分析 | 1 | — | 帮我分析一下长鑫存储和中芯国际 | 新开 | agent-buffett | 新 S1 | — | 新专家@0.52 | 投资研究问题选择领域 Agent；低置信度 0.52 的专家选择仍然有效 | — |
| app-longxin | app | | 2 | 1m | 毛利率差距呢？ | 继续 | agent-buffett | S1 | — | — | 追问依赖上一轮分析，留在同一会话 | — |
| app-longxin | app | | 3 | 1m | 台积电最近一季的营收是多少？ | 新开 | agent-buffett | 新 S2 | — | — | 同一投研领域下更换公司，单独查阅财报 | — |
| app-longxin | app | | 4 | 13h | 回到之前的两家公司，再比较一下研发投入。 | 继续 | agent-buffett | S1 | — | — | 明确回到旧的两家公司会话，而不是当前 S2 | — |
| app-investment-history | app | 投研中穿插只读历史查询 | 1 | — | 分析一下 白酒 ETF ，今年整体趋势 | 新开 | agent-buffett | 新 S1 | — | — | 建立历史基金研究会话 | — |
| app-investment-history | app | | 2 | 1m | 帮我分析一下长鑫存储和中芯国际 | 新开 | agent-buffett | 新 S2 | — | — | 建立当前投研会话 | — |
| app-investment-history | app | | 3 | 1m | 我刚还分析过哪个基金或者股票 | 历史查询 | — | — | — | — | 查询历史记录，保持当前投研焦点 | — |
| app-investment-history | app | | 4 | 1m | 毛利率差距呢？ | 继续 | agent-buffett | S2 | — | — | 历史查询之后仍回长鑫和中芯的投研会话 | — |
| app-investment-fitness | app | 投研和健身往返 | 1 | — | 分析长鑫存储和中芯国际 | 新开 | agent-buffett | 新 S1 | — | — | 建立投研会话 | — |
| app-investment-fitness | app | | 2 | 1m | 今天练什么 | 新开 | agent-fitness-coach | 新 S2 | — | — | 建立独立的健身会话 | — |
| app-investment-fitness | app | | 3 | 1m | 再次分析长鑫存储和中芯国际 | 继续 | agent-buffett | S1 | — | — | 回到既有投研会话 | — |
| app-investment-fitness | app | | 4 | 1m | 再问今天练什么 | 继续 | agent-fitness-coach | S2 | — | — | 回到既有健身会话，整段只开两个会话 | — |
| app-boiling | app | 沸点与独立新问题 | 1 | — | 水在标准大气压下多少度沸腾？ | 新开 | default | 新 S1 | — | — | 普通泛问交给默认 Agent 新会话 | — |
| app-boiling | app | | 2 | 1m | 那气压降低后呢？ | 继续 | default | S1 | — | — | 紧接上一轮的条件追问 | — |
| app-boiling | app | | 3 | 2m | 我的记忆索引里有哪些主题？ | 新开 | default | 新 S2 | — | — | 独立的记忆查询，不继续物理讨论 | — |
| app-routing-fallback | app | 决策故障续当前会话 | 1 | — | 智元是哪个公司 | 新开 | default | 新 S1 | — | — | 普通公司问答进入默认 Agent 新会话 | — |
| app-routing-fallback | app | | 2 | 10m | 我想要坐大巴从深圳到广州 在哪里可以买票 | 新开 | default | 新 S2 | — | — | 独立新话题，在默认 Agent 下新开会话 | — |
| app-routing-fallback | app | | 3 | 1m | 现在大巴为啥这么便宜 真的赚钱吗 | 继续 | default | S2 | — | 故障 | 决策器故障时继续聚焦会话 S2，不回退到旧默认会话 | — |
| app-island | app | 隔天回到海岛会话 | 1 | — | 想找一个安静的海岛 | 新开 | default | 新 S1 | — | — | 独立旅行问题新开会话 S1 | 推荐去东澳岛，岛上有安静的海滩。 |
| app-island | app | | 2 | 1m | 帮我分析一下今天的恒生科技走势 | 新开 | default | 新 S2 | — | — | 日内走势不符合价值投资档案，另开行情会话 | — |
| app-island | app | | 3 | 1d | 昨天推荐的那个地方怎么过去？ | 继续 | default | S1 | — | — | 地点指向昨天的海岛推荐，不承接行情讨论 | — |
| app-project-switch | app | 未指定项目的独立交付物 | 1 | — | 设计海报 | 新开 | default | 新 S1 | — | — | 海报未指定项目 | — |
| app-project-switch | app | | 2 | 1m | 整理试用反馈 | 新开 | default | 新 S2 | — | — | 试用反馈是另一项工作 | 已汇总试用用户的意见，列出了需要调整优先级的功能清单。 |
| app-project-switch | app | | 3 | 1m | 制定季度计划 | 新开 | default | 新 S3 | — | — | 季度计划未指定项目 | 季度预算与销售目标已按月拆解。 |
| app-project-switch | app | | 4 | 1d | 按昨天的意见调整优先级 | 继续 | default | S2 | — | — | 依据昨天的试用意见调整优先级 | — |
| app-project-return-first | app | 通用任务回到旧会话 | 1 | — | 整理访谈 | 新开 | default | 新 S1 | — | — | 没有证据指向项目，默认助手整理访谈 | 访谈录音已转写为文字，按发言顺序整理完毕。 |
| app-project-return-first | app | | 2 | 1m | 设计封面 | 新开 | default | 新 S2 | — | — | 封面是独立交付物，没有项目归属线索 | — |
| app-project-return-first | app | | 3 | 1m | 按受访者分组 | 继续 | default | S1 | — | — | 明确回到整理访谈的 S1，而不是当前 S2 | — |
| app-project-data | app | 项目帖子数据 | 1 | — | 帮我看一下昨天发的那个帖子的数据 | 新开 | p1 | 新 S1 | — | — | 查询运营项目私有账号发布的帖子数据，进入 Project p1 | — |
| app-project-post-return | app | 同一项目内找回帖子会话 | 1 | — | 整理运营周报 | 新开 | p1 | 新 S1 | — | — | 建立常规运营会话 | 本周运营周报已定稿，涵盖团队排班和活动安排。 |
| app-project-post-return | app | | 2 | 1m | 帮我整理昨天发布的恒生科技帖子数据 | 新开 | p1 | 新 S2 | — | — | 建立专门的帖子会话 | — |
| app-project-post-return | app | | 3 | 1m | 补一下运营周报里的活动安排 | 继续 | p1 | S1 | — | — | 常规运营会话重新成为焦点 | — |
| app-project-post-return | app | | 4 | 1m | 昨天发的恒生科技帖收藏量是多少？ | 继续 | p1 | S2 | — | — | 命中帖子所在会话 | — |
| app-parallel-agent | app | 并行指定 Agent | 1 | — | 让Momo助手整理甲号报告 | 新开 | default | 新 S1 | T1=运行中 | — | 默认 Agent 任务运行中 | — |
| app-parallel-agent | app | | 2 | 30s | 让技术专家只做乙号摘要 | 新开 | agent-tech-expert | 新 S2 | — | — | 点名另一个 Agent 的独立任务并行新开会话，不插队到 T1 | — |
| app-weekend-trip | app | 周末出行多轮追问 | 1 | — | 计划周末出行 | 新开 | default | 新 S1 | — | — | 普通规划问题新开会话 | — |
| app-weekend-trip | app | | 2 | 1h | 只考虑高铁 | 继续 | default | S1 | — | — | 补充同一出行计划的约束 | — |
| app-weekend-trip | app | | 3 | 1h | 还需要带什么？ | 继续 | default | S1 | — | — | 继续同一出行讨论 | — |
| app-cua | app | CUA 工具讨论 | 1 | — | https://github.com/trycua/cua 这个和 Deepseek Harness 的 CUA 以及 CodeX 的 CUA 有什么区别 | 新开 | agent-tech-expert | 新 S1 | — | — | 比较多套技术方案，适用技术专家 | — |
| app-cua | app | | 2 | 6m | 那我要是直接在 Mac 上安装使用 CUA 而不是 DSH 自己的 CUA 可以吗 | 继续 | agent-tech-expert | S1 | — | — | 承接上一轮 CUA 比较继续追问 | — |
| app-hangseng | app | 恒生科技与持仓 | 1 | — | 你帮我看一下，今天的恒生科技还有希望吗？ | 新开 | agent-buffett | 新 S1 | — | — | 投资前景判断交给负责具体标的的投研专家 | — |
| app-hangseng | app | | 2 | 27s | 我研究一下那个我的持仓是不是又要更新。 | 继续 | agent-buffett | S1 | — | — | 承接上一轮投资讨论 | — |
| app-token-speed | app | 模型速度咨询 | 1 | — | Open Code 这些模型里边，哪个模型的响应速度最快呀？我平时都用 Deepseek Flash，但是我发现它很慢。我想要使用 token 快一点的模型 | 新开 | default | 新 S1 | — | — | 一般工具咨询进入默认 Agent | — |
| app-general-engineering | app | 工程项目与技术报告 | 1 | — | Agent 项目有哪些技术要点和容易掉进去的坑 | 新开 | default/agent-tech-expert | 新 S1 | — | — | 提到“项目”不等于选择 Project，默认助手和技术专家均可处理 | 工程重点包括工具权限、上下文管理和可靠性评测。 |
| app-general-engineering | app | | 2 | 1m | 帮我整理一份技术报告 | 继续 | default/agent-tech-expert | S1 | — | — | 将刚才的工程讨论整理成报告，无项目私有数据需求 | — |
| app-busy-task | app | 运行中补充、查询与停止 | 1 | — | 整理合同摘要 | 新开 | default | 新 S1 | T1=运行中 | — | 长任务运行中，建立活跃任务 T1 | — |
| app-busy-task | app | | 2 | 30s | 再加上成本明细 | 插队 | T1 | S1 | — | — | 对运行中的同一交付物补充约束，注入当前 run | — |
| app-busy-task | app | | 3 | 30s | 任务进度怎么样了 | 状态查询 | T1 | S1 | — | — | 只读查询运行中任务进度 | — |
| app-busy-task | app | | 4 | 30s | 停止当前任务 | 停止 | T1 | S1 | T1=完成 | — | 显式停止 T1 | — |
| app-queued-merge | app | 排队中补充合并 | 1 | — | 帮我整理报价单 | 新开 | default | 新 S1 | T1=排队中 | — | 任务排队等待执行 | — |
| app-queued-merge | app | | 2 | 20s | 补充一下要包含图表 | 补充合并 | T1 | S1 | — | — | 尚未启动的补充合并进同一请求 | — |
| app-approval | app | 审批通过 | 1 | — | 需要审批的操作 | 新开 | default | 新 S1 | T1=待审批 | — | 进入待审批状态 | — |
| app-approval | app | | 2 | 30s | 同意 | 审批通过 | T1 | S1 | T1=完成 | — | 显式同意待审批任务 | — |
| app-format-running | app | 调整运行中任务格式 | 1 | — | 分析中芯国际 | 新开 | agent-buffett | 新 S1 | T1=运行中 | — | 运行中的分析任务 T1 | — |
| app-format-running | app | | 2 | 30s | 把结论整理成表格 | 插队 | T1 | S1 | — | — | 直接改变未完成分析的输出格式，未要求额外交付 | — |
| weixin-zhiyuan | weixin | 智元公司 | 1 | — | 智元是哪个公司 | 新开 | default | 新 S1 | — | — | 普通公司问答进入默认 Agent 新会话 | — |
| weixin-zhiyuan | weixin | | 2 | 49s | 那它现在是一个上市公司了？ | 继续 | default | S1 | — | — | “它”承接 S1；历史真实在此轮误判澄清，预期应继续 | — |
| weixin-zhiyuan-return | weixin | 回到昨日智元旧会话 | 1 | — | 智元是哪个公司 | 新开 | default | 新 S1 | — | — | 昨天的智元话题在默认 Agent 新开 S1 | 智元是一家从事机器人研发的公司。 |
| weixin-zhiyuan-return | weixin | | 2 | 14h | 现在国内的决策模型里边，有哪些平台可以用啊？就比如说硅基流动，就比如说七牛，他们都有自己的模型 API | 新开 | default | 新 S2 | — | — | 今天另一个模型话题另开 S2，焦点切到 S2 | — |
| weixin-zhiyuan-return | weixin | | 3 | 5m | 我说的决策模型 是 jev 这种模型 | 继续 | default | S2 | — | — | 承接当前模型话题 S2 | — |
| weixin-zhiyuan-return | weixin | | 4 | 5m | 智元这家公司有什么拳头产品吗 | 继续 | default | S1 | — | — | 真实事故：错接今天模型话题的 S2；预期应跨会话召回到昨天的智元 S1 | — |
| weixin-baijiu | weixin | 白酒 ETF 投资连续讨论 | 1 | — | 分析一下 白酒 ETF ，今年整体趋势 | 新开 | agent-smart-momo | 新 S1 | — | — | 明确基金分析选择价值投资 Agent | — |
| weixin-baijiu | weixin | | 2 | 5m | 继续聊一下投资 白酒板块是有什么利好吗 为什么走了深 v | 继续 | agent-smart-momo | S1 | — | — | “继续聊一下投资”承接 S1 | 板块修复还需观察飞天茅台的批价和渠道库存。 |
| weixin-baijiu | weixin | | 3 | 2m | 现在飞天价格多少可以买到 和前几年比怎么样 | 继续 | agent-smart-momo | S1 | — | — | 同一白酒投资话题继续追问 | — |
| weixin-baijiu | weixin | | 4 | 2m | 白酒为什么这么快修复了 生物医药 这几年了都没修复 | 继续 | agent-smart-momo | S1 | — | — | 同一投资讨论中的板块比较 | — |
| weixin-baijiu | weixin | | 5 | 3m | 这种情况下 医药公司还有力气去研发新药吗 花那么多钱研发出来 也会被强制降价 完全没有利润 | 继续 | agent-smart-momo | S1 | — | — | 承接上一轮医药板块讨论 | — |
| weixin-bus | weixin | 深圳到广州大巴 | 1 | — | 智元是哪个公司 | 新开 | default | 新 S1 | — | — | 前一天默认 Agent 留下智元会话 | — |
| weixin-bus | weixin | | 2 | 1d | 我想要坐大巴从深圳到广州 在哪里可以买票 | 新开 | default | 新 S2 | — | — | 出行问题另开会话并切换焦点 | — |
| weixin-bus | weixin | | 3 | 9m | 现在大巴为啥这么便宜 真的赚钱吗 | 继续 | default | S2 | — | 超时 | 分类器截止后续当前大巴会话，避免回到昨日智元会话 | — |
| weixin-zhuhai-boat | weixin | 珠海坐船回深圳 | 1 | — | 明天珠海温度多少 适合坐船吗 | 新开 | default | 新 S1 | — | — | 查天气与出行建议新开会话 | — |
| weixin-zhuhai-boat | weixin | | 2 | 2m | 坐船去深圳 没问题吧 哪个码头有船 多久到深圳 | 继续 | default | S1 | — | — | 延续同一坐船出行话题 | — |
| weixin-zhuhai-boat | weixin | | 3 | 9h | 今天珠海风好大 真的能坐船回深圳吗 会售票吗 | 继续 | default | S1 | — | — | 隔一段时间仍明确延续同一坐船话题 | — |
| weixin-decision-model | weixin | 决策模型平台 | 1 | — | 现在国内的决策模型里边，有哪些平台可以用啊？就比如说硅基流动，就比如说七牛，他们都有自己的模型 API | 新开 | default | 新 S1 | — | — | 一般技术咨询进入默认 Agent | — |
| weixin-decision-model | weixin | | 2 | 1m | 我说的决策模型 是 jev 这种模型 | 继续 | default | S1 | — | — | “我说的”纠正并承接上一轮 | — |
| weixin-love-post | weixin | 珠海爱情邮局路线 | 1 | — | 我在珠海爱情邮局附近，哪个路线可以把周边景点都看一遍，沿着海边的路走就可以吗 | 新开 | default | 新 S1 | — | — | 旅游路线问题新开会话 | 可以沿海边走，沿途会经过城市客厅和城市阳台。 |
| weixin-love-post | weixin | | 2 | 1m | 城市阳台 城市客厅 分别是什么 商场吗 | 继续 | default | S1 | — | — | 询问上一轮路线中的地点 | — |
| weixin-rwkv | weixin | RWKV 试用（低置信度兜底） | 1 | — | rwkv 模型有什么优势 值得尝试吗 | 新开 | agent-tech-expert | 新 S1 | — | — | RWKV 模型讨论选择技术专家 | — |
| weixin-rwkv | weixin | | 2 | 3m | 我的 molibot 有什么场景可以试试 rwkv 吗 | 继续 | agent-tech-expert | S1 | — | — | 明确继续同一 RWKV 讨论 | 可以先用小模型做本地分类。要开始试用吗？ |
| weixin-rwkv | weixin | | 3 | 41s | 那算了 我不试用了 | 继续 | agent-tech-expert | S1 | — | 新默认@0.46 | 本次事故：真实模型低置信度选 new_A1 0.46；低置信度应视为未通过并沿用当前活跃 S1 | — |
| weixin-grok | weixin | Grok 会员 | 1 | — | grok 会员保护什么权益 我 vibe coding 多 合适用吗 | 新开 | default | 新 S1 | — | — | 一般工具咨询进入默认 Agent | — |
| weixin-sentence | weixin | 语句用法 | 1 | — | 最近听到过一句话 人与人之间的参差 这个听着挺不顺畅 可以这么用吗 有其他类似的句子吗 | 新开 | default | 新 S1 | — | — | 语言问答进入默认 Agent 新会话 | — |
| feishu-zhuhai | feishu | 珠海天气与坐船 | 1 | — | 今天珠海天气怎么样 | 新开 | default | 新 S1 | — | — | 天气问题进入默认 Agent 新会话 | — |
| feishu-zhuhai | feishu | | 2 | 26s | 我想坐船回深圳 合适吗 | 继续 | default | S1 | — | — | 结合刚查的天气继续问坐船 | — |
| feishu-zhuhai | feishu | | 3 | 17s | 坐船大约多久 | 继续 | default | S1 | — | — | 承接坐船话题继续追问 | — |
| feishu-invest | feishu | 恒生科技投资 | 1 | — | 恒生科技昨天涨多少？ | 新开 | default | 新 S1 | — | — | 单项历史行情查询，无须估值分析 | — |
| feishu-invest | feishu | | 2 | 1m | 现在适合加仓吗 | 继续 | default | S1 | — | — | 承接同一投资讨论 | — |
| telegram-route | telegram | 线路介绍五轮追问 | 1 | — | 介绍一下这条线路 | 新开 | default | 新 S1 | — | — | 默认 Agent 新会话 | — |
| telegram-route | telegram | | 2 | 41s | 沿途有什么景点 | 继续 | default | S1 | — | — | 承接线路介绍 | — |
| telegram-route | telegram | | 3 | 41s | 第二个怎么走 | 继续 | default | S1 | — | — | 承接上一轮景点列表 | — |
| telegram-route | telegram | | 4 | 41s | 开放时间呢 | 继续 | default | S1 | — | — | 继续线路问题 | — |
| telegram-route | telegram | | 5 | 41s | 周末也一样吗 | 继续 | default | S1 | — | 继续@0.52 | 置信度 0.52 低于阈值，走默认连续性继续 S1 | — |
| telegram-busy | telegram | 运行中补充约束 | 1 | — | 阻塞任务 | 新开 | default | 新 S1 | T1=运行中 | — | 建立运行中任务 T1 | — |
| telegram-busy | telegram | | 2 | 30s | 再加上成本明细 | 插队 | T1 | S1 | — | — | 对运行中任务补充约束 | — |
| telegram-unavailable | telegram | 点名不可用 Agent | 1 | — | 让审计助手核对这份报表 | 不可用 | — | — | — | — | 点名不可用的 Agent 时返回 unavailable，不静默改派 | — |
| app-dependency | app | 依赖运行中任务结果 | 1 | — | 整理家庭月度支出报告 | 新开 | default | 新 S1 | T1=运行中 | — | 启动报告任务 | — |
| app-dependency | app | | 2 | 30s | 等这份报告完成后，再基于它另外做一张类别对比表 | 依赖等待 | T1 | S1 | — | — | 第二份交付物依赖原报告完成 | — |
| app-named-projects | app | 明确指定项目后切换 | 1 | — | 为运营项目设计一张海报 | 新开 | p1 | 新 S1 | — | — | 点名项目 | 海报设计稿已完成。 |
| app-named-projects | app | | 2 | 1m | 单独整理运营项目的用户试用反馈 | 新开 | p1 | 新 S2 | — | — | 同一项目的独立工作 | 试用反馈按用户意见列出了待改进的问题。 |
| app-named-projects | app | | 3 | 1m | 给 Market Digest 制定季度计划 | 新开 | p2 | 新 S3 | — | — | 跨项目新开 | — |
| app-named-projects | app | | 4 | 1d | 回到昨天的试用反馈，按用户意见调整优先级 | 继续 | p1 | S2 | — | — | 回到反馈会话 | — |
