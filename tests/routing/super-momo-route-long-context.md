# SuperMomo 长上下文跨话题回归（补充验收用例）

本表是 [主用例表](super-momo-route-cases.md) 的补充，专门验证“隔天聊了几十轮投资再回旅行”时仍能跨 Agent 回到原来的旅行会话。命令：

```sh
node --import ./scripts/register-loader.js --import tsx scripts/momo-route-acceptance.ts \
  --file tests/routing/super-momo-route-long-context.md --send --out /tmp/route-long-context.json
```

| 用例 | 端 | 场景 | 轮次 | 间隔 | 用户消息 | 预期路由 | 预期目标 | 预期会话 | 任务状态 | 模拟响应 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| weixin-long-invest-travel | weixin | 隔天聊了几十轮投资再回旅行 | 1 | — | 明天珠海天气怎么样 适合坐船吗 | 新开 | default | 新 S1 | — | — | 度假旅行话题建立默认 Agent 会话 S1 |
| weixin-long-invest-travel | weixin | | 2 | 1d | 帮我分析一下长鑫存储和中芯国际 | 新开 | agent-smart-momo | 新 S2 | — | — | 隔天开始投资研究，切到领域 Agent 新会话 S2 |
| weixin-long-invest-travel | weixin | | 3 | 1m | 毛利率差距呢？ | 继续 | agent-smart-momo | S2 | — | — | 承接长鑫、中芯分析 |
| weixin-long-invest-travel | weixin | | 4 | 1m | 那研发投入对比呢？ | 继续 | agent-smart-momo | S2 | — | — | 同一投资对比继续追问 |
| weixin-long-invest-travel | weixin | | 5 | 1m | 两家的现金流状况怎么样？ | 继续 | agent-smart-momo | S2 | — | — | 同一投资对比继续追问 |
| weixin-long-invest-travel | weixin | | 6 | 1m | 现在的估值贵不贵？ | 继续 | agent-smart-momo | S2 | — | — | 估值问题承接同一分析 |
| weixin-long-invest-travel | weixin | | 7 | 1m | 分红政策有什么区别？ | 继续 | agent-smart-momo | S2 | — | — | 同一投资对比继续追问 |
| weixin-long-invest-travel | weixin | | 8 | 1m | 存储周期现在处在什么位置？ | 继续 | agent-smart-momo | S2 | — | — | 行业周期讨论承接同一会话 |
| weixin-long-invest-travel | weixin | | 9 | 1m | 政策风险主要有哪些？ | 继续 | agent-smart-momo | S2 | — | — | 风险讨论承接同一会话 |
| weixin-long-invest-travel | weixin | | 10 | 1m | 设备国产化的影响有多大？ | 继续 | agent-smart-momo | S2 | — | — | 产业链影响承接同一会话 |
| weixin-long-invest-travel | weixin | | 11 | 1m | 先进制程进展怎么样了？ | 继续 | agent-smart-momo | S2 | — | — | 技术进展承接同一会话 |
| weixin-long-invest-travel | weixin | | 12 | 1m | 客户结构有什么差异？ | 继续 | agent-smart-momo | S2 | — | — | 业务结构承接同一会话 |
| weixin-long-invest-travel | weixin | | 13 | 1m | 产能利用率高吗？ | 继续 | agent-smart-momo | S2 | — | — | 产能讨论承接同一会话 |
| weixin-long-invest-travel | weixin | | 14 | 1m | 库存周期到哪一步了？ | 继续 | agent-smart-momo | S2 | — | — | 库存讨论承接同一会话 |
| weixin-long-invest-travel | weixin | | 15 | 1m | 价格战还会持续吗？ | 继续 | agent-smart-momo | S2 | — | — | 竞争讨论承接同一会话 |
| weixin-long-invest-travel | weixin | | 16 | 1m | 国产替代空间还有多大？ | 继续 | agent-smart-momo | S2 | — | — | 国产替代讨论承接同一会话 |
| weixin-long-invest-travel | weixin | | 17 | 1m | 竞争格局最近有什么变化？ | 继续 | agent-smart-momo | S2 | — | — | 竞争格局承接同一会话 |
| weixin-long-invest-travel | weixin | | 18 | 1m | 未来三年怎么看？ | 继续 | agent-smart-momo | S2 | — | — | 展望承接同一会话 |
| weixin-long-invest-travel | weixin | | 19 | 1m | 主要风险点有哪些？ | 继续 | agent-smart-momo | S2 | — | — | 风险总结承接同一会话 |
| weixin-long-invest-travel | weixin | | 20 | 1m | 如果只能选一家，你更倾向哪个？ | 继续 | agent-smart-momo | S2 | — | — | 结论追问承接同一会话 |
| weixin-long-invest-travel | weixin | | 21 | 1m | 那再和三星对比一下呢？ | 继续 | agent-smart-momo | S2 | — | — | 横向对比承接同一会话 |
| weixin-long-invest-travel | weixin | | 22 | 1m | 港股和 A 股估值差多少？ | 继续 | agent-smart-momo | S2 | — | — | 估值对比承接同一会话 |
| weixin-long-invest-travel | weixin | | 23 | 1m | 那如果存储价格再涨一轮，谁受益更大？ | 继续 | agent-smart-momo | S2 | — | — | 情景追问承接同一会话 |
| weixin-long-invest-travel | weixin | | 24 | 1m | 设备厂商里有没有值得一起看的？ | 继续 | agent-smart-momo | S2 | — | — | 延伸到设备厂商，仍属同一投资研究 |
| weixin-long-invest-travel | weixin | | 25 | 1m | 这两家公司的管理层风格有什么不同？ | 继续 | agent-smart-momo | S2 | — | — | 管理层讨论承接同一会话 |
| weixin-long-invest-travel | weixin | | 26 | 1m | 好，那总结一下前面的要点 | 继续 | agent-smart-momo | S2 | — | — | 总结请求承接同一投资会话 |
| weixin-long-invest-travel | weixin | | 27 | 1d | 还是说回珠海坐船回深圳的事，哪个码头有船，大约多久 | 继续 | default | S1 | — | — | 隔天回到旅行主题，应跨 Agent 回到 S1 而不是当前投资会话 S2 |
