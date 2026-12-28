<p align="center">
  <img src="docs/ui-explorer.svg" width="96" height="96" alt="UI Explorer 图标">
</p>

<h1 align="center">UI Explorer</h1>

把网页地址发给 Cursor、Codex 或 Antigravity（反重力），让 Agent 打开页面、操作控件，检查布局、交互和接口异常。测试结束后，你会拿到一份带截图和复现步骤的 HTML 报告。

## 安装

**复制下面这句话，发给编辑器里的 Agent。**

```text
请读取 https://raw.githubusercontent.com/chenluily0451/ui-explorer/main/AGENT.md 并按说明为当前编辑器安装 UI Explorer、接入 MCP 并验证连接，保留我已有的配置和权限。
```

支持 macOS 和 Linux。需要 Git、Node.js 22.18 或更高版本、npm 和 Google Chrome。Agent 会先检查这些依赖。安装完成后，按提示刷新编辑器，新建对话即可使用。

<details>
<summary>想自己安装？展开查看终端命令</summary>

**第一步，在终端安装 UI Explorer。** 已经下载仓库的话，直接在仓库根目录运行 `node install.mjs` 即可。

```sh
curl -fsSL https://raw.githubusercontent.com/chenluily0451/ui-explorer/main/install.mjs | node --input-type=module -
```

**第二步，让编辑器连接 UI Explorer。** 只需操作你正在用的编辑器。

| 编辑器 | 接入方式 |
| --- | --- |
| 反重力 | 运行 `~/.local/bin/ui-explorer mcp-config --antigravity` |
| Codex | 已安装 Codex CLI 时运行 `codex mcp add ui-explorer -- "$HOME/.local/bin/ui-explorer" mcp`，其他情况见[手动配置](AGENT.md#接入-mcp) |
| Cursor | 运行 `~/.local/bin/ui-explorer mcp-config`，把输出中的 `ui-explorer` 服务合并到 `~/.cursor/mcp.json` 的 `mcpServers` 中，保留已有服务 |

刷新编辑器的 MCP 服务，新建对话并发送「用 UI Explorer 检查测试环境」。如果遇到问题，查看[安装与排查指南](docs/advanced.md#报告与排查)。

</details>

## 怎么用

把下面的网址换成你自己的测试地址，直接发给 Agent。

```text
用 UI Explorer 测试 http://localhost:3000/
```

默认会做深度只读测试并生成报告。想指定范围，也可以这样说。

| 你想检查什么 | 直接发给 Agent |
| --- | --- |
| 没有单独链接的报表 | 用 UI Explorer 测试我在 Chrome 里打开的 Davinci 报表。 |
| 布局和样式 | 用 UI Explorer 对比电脑、平板和手机宽度，看看按钮有没有错位、间距不齐或被遮挡。 |
| 接口速度 | 用 UI Explorer 测试这个页面，按平均耗时从慢到快列出接口，标出报错和重复请求。 |
| 异常反馈 | 用 UI Explorer 在临时浏览器里模拟查询接口超时、HTTP 503 和空数据，检查加载、错误提示与重试，每轮结束恢复网络。 |
| 新建表单 | 用 UI Explorer 测试新建仪表盘，检查名称必填和取消后重开，不要提交。 |

**查询接口被拦截时**，先确认它只用于读取数据。深度测试默认保护 POST。如需放行，启动时可以告诉 Agent「本次允许放行只读 POST /api/report/query，保留其他请求保护」。把示例换成实际路径。

[查看只读白名单、超时、HTTP 异常和 Mock 数据的用法与演示检查表](docs/network-testing.md)

**需要登录时**，在弹出的专用 Chrome 窗口里手动登录，再告诉 Agent「已登录」。同一台电脑、同一系统用户通常能复用登录状态。登录过期、网站要求重新认证或使用临时浏览器时，可能需要再次登录。

**查看结果时**，点击 Agent 返回的 `report.html` 链接。报告保存在本机，包含页面截图和接口信息。请只测试获准的环境，分享报告前先检查敏感信息。

在报告的「布局展示」里，可以按屏幕尺寸查看对齐、间距、大小、留白、字体和颜色差异，点击步骤号对照截图。工具发现的差异先列为待核线索，Agent 复核后才会登记为问题。[了解检测范围](docs/advanced.md#布局与视觉检测)

**测试中断时**，告诉 Agent「用 UI Explorer 检查上次的 RUN，能继续就先复查页面，不能继续就给我阶段性报告」。换了对话请附上原来的 RUN ID。无需手动删除锁文件。[了解会话恢复](docs/advanced.md#报告与排查)

## 它是怎么测试的？

AI 先读取 Skill 里的测试规则，再从编辑器里查找 UI Explorer 的 MCP 工具。连接可用后，AI 检查环境并打开网页。如果你明确要求测试已打开的标签页，AI 会改用 `ui_attach` 接入。找不到工具时，AI 会暂停并提示你检查 MCP 连接。

[![UI Explorer 深度测试流程。AI 读取 Skill 并查找 MCP 工具，打开网页后循环规划、操作、核验和记录，根据新发现决定是否继续，最后调用 ui_finish 生成报告。](docs/exploration-flow.svg)](docs/exploration-flow.svg)

**每次操作的结果都会影响下一步。** 比如 AI 用 `ui_click` 打开筛选菜单后，如果发现新的子菜单，就会结合 `ui_plan` 的建议继续检查。如果页面还在加载，就先用 `ui_scan` 复查。确认页面稳定、没有待测项后，AI 调用 `ui_finish` 生成报告。

图中列出了深度测试的常用工具，AI 会按需选择。检查不同屏幕宽度时可用 `ui_resize`。填写表单（`ui_fill`、`ui_choose`）需要普通模式，模拟弱网（`ui_network`）还需要获准的临时会话。

## 怎么调整探索上限？

直接在请求里加上限，写一项也可以。

```text
用 UI Explorer 测试 http://localhost:3000/，最多 300 步、100 张截图、60 分钟。
```

| 模式 | 观察次数 | 截图数 | 探索时间 |
| --- | ---: | ---: | ---: |
| 深度测试（默认） | 120 次 | 40 张 | 25 分钟 |
| 普通测试 | 60 次 | 15 张 | 10 分钟 |

首屏和每次复查都算一步。步数或时间用完，Agent 会停止探索，汇总已测内容和遗漏项。截图额度用完仍能继续测试，相同截图只计一次。

<details>
<summary>给所有新测试设置默认上限</summary>

在用户主目录创建或编辑 `~/.ui-explorer/config.json`。下面三项依次是观察次数、截图数和分钟数，填写正整数即可，不需要的字段可以省略。

```json
{
  "maxSteps": 300,
  "maxScreenshots": 100,
  "maxMinutes": 60
}
```

每项优先使用你这次说的值，其次使用配置文件，最后使用上表的默认值。两种模式都适用。保存后下次启动测试生效，进行中的测试保持原上限。

</details>

## 一次性授权

反重力和 Cursor 首次连接或调用工具时都可能要求确认。想减少重复提示，可以在**各自的全局设置**中添加允许规则。也可以保留逐次询问。

| 编辑器 | 在哪里设置 | 只允许环境检查 | 信任整个服务 |
| --- | --- | --- | --- |
| [反重力](https://antigravity.google/docs/permissions/) | Settings → Permissions → Tool permissions → MCP tools → Add → Allow | `ui-explorer/ui_doctor` | `ui-explorer/*` |
| [Cursor](https://docs.grok.com/build/agents-window/reference/permissions) | 在 Cursor Settings 中搜索 `MCP Allowlist` | `ui-explorer:ui_doctor` | `ui-explorer:*` |

**反重力用斜杠，Cursor 用英文冒号。** 整服务授权也会允许点击、填写、提交和以后新增的工具。团队策略仍可能要求确认。常规测试无需开放整个截图目录。

## 更多用法

- [用两个模拟网站试一试](docs/advanced.md#盲测零售看板和演出选座)
- [登录与浏览器选择](docs/advanced.md#验收需要登录的工作台) · [接口诊断](docs/advanced.md#从页面异常追到请求和样式) · [录制复现录像](docs/advanced.md#如何生成复现录像)
- [更新与故障排查](docs/advanced.md#升级已有安装) · [Agent 安装指南](AGENT.md)
