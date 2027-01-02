# SuperMomo 事故回归集

记录这次 MOMO 长任务反馈、附件、停止、路由与渠道投递问题中被修复的事故，更新后可以一键复跑确认没有回归。

## 运行

```bash
pnpm test:super-momo-regression
```

`pnpm gate` 也会执行这套回归集。

## 组成

- `super-momo-cases.mjs`：事故清单。每条包含 `id`、对应的 `pitfall`（如有）、问题描述、测试文件和一个或多个测试标题。
- `run-super-momo-regression.mjs`：先校验清单里的测试标题仍存在于对应文件，再按标题精确运行这些测试；测试缺失、数量不符、失败或被跳过都会返回非零退出码。

所有测试只使用临时数据库、隔离目录与本地模拟模型，不访问真实 Provider、真实渠道账号或用户运行中的服务。

## 新增事故用例

1. 在对应模块的测试文件中补一个能复现问题的回归测试（修复前失败、修复后通过）。
2. 在 `super-momo-cases.mjs` 中登记一条用例，问题描述写清真实症状，并关联 `docs/pitfalls.md` 的编号（如有）。
3. 运行 `pnpm test:super-momo-regression` 确认全绿。

如果行为变更确实导致旧测试改名或删除，必须同步修改清单并说明原因，不能留下失效条目。

## 路由对话用例表

语义路由的多轮对话预期用例单独维护在 [`tests/routing/super-momo-route-cases.md`](../routing/super-momo-route-cases.md) 表格中，按桌面/微信/飞书/Telegram 区分，每轮标注继续、新开、选择 Agent/Project、澄清或任务操作。`pnpm test:super-momo-route-cases` 运行离线校验；`pnpm momo:route-cases` 可离线复跑或加 `--send` 走生产决策 Provider 链全量对比。
