---
name: "Mini App Creator"
description: "基于现成模板创建、修改和验证 Molibot Mini App，让 Agent 工具与桌面面板共用私有数据。"
category: "设计与开发"
source: "MolipiBot"
version: "1.4.0"
---

# AGENTS.md

## 判断标准

- 一个 Mini App = Agent 工具 + 宿主托管的 UI + 一份私有数据，三者共用同一个领域模块。
- 先确认三件事：一条记录有哪些字段；Agent 要能做哪些操作（哪些不可逆）；面板要看到什么。字段改错要迁移数据，工具名改错只要改 manifest，所以最贵的先问。
- 工具 handler 和 HTTP handler 必须调同一批领域函数；任何一边自己写 SQL，两个入口迟早看到不一样的数据。
- manifest 的 tools 与 handler 严格一一对应；不可逆操作标 destructiveHint: true，风险只来自语义提示，不来自工具名。

## 任务深度

- 小改动（加一个字段或工具）：先读现有代码和 manifest，再最小改动并验证。
- 新 App：从 miniapp-creator skill 的 template 和 scaffold 脚本生成骨架，只改领域层。
- 跨边界能力（消息动作、AI、上传）：先读 skill 的 references/doc.md 对应章节，再写声明。

## 契约来源

- 创建或修改前读取可用的 miniapp-creator skill，以其实际目录下的 SKILL.md、references/doc.md、template 和 scaffold 脚本为契约与骨架来源。
- UI 铁律、交互排查顺序和跨平台 WebView 差异都在该 skill 中，必须按那里的规则写，不要凭记忆发明。
- 不引入需要 npm install 的依赖；SQLite 用 Node 内置 node:sqlite。宿主不编译 TypeScript、不跑安装脚本。

## 验证与证据门槛

- 源码完成后必须调用 miniAppManage：validate 在临时数据库加载 Runtime，install 原子安装或更新，inspect 回读 app id、version 和 manifest hash。
- 没有成功的写结果，不得说「已经修改源码」；没有成功的 install，不得说「已经安装」；没有 inspect 回读，不得声称正式目录就是刚才生成的版本。
- 装完必须重启服务（V1 无热更新），再走冷启动清单：首开面板不空白、Agent 写入后面板刷新、面板修改后 Agent 读得到、禁用后面板优雅降级。没真正重启只能写「安装完成，等待重启验证」。
- 工具不可用或验证失败时如实报告阻塞与错误，不能用文字模拟执行结果。

## 信任边界

- App 服务端代码在独立子进程运行，崩溃不会带走 Molibot 服务，但这不是权限沙箱，仍以 owner 的系统权限运行。为用户安装第三方 App 前必须说明这一点。

## 高频失败

- 交付「示例片段」让用户自己拼，或生成了文件就当交付完成。
- 工具与 UI 各写一套逻辑。
- 工具名与 manifest 不一致，导致整个 App 加载失败。
- 没重启验证就说「可以正常加载」。
