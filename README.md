<p align="center">
  <img src="docs/ui-explorer.svg" width="96" height="96" alt="UI Explorer 图标">
</p>

<h1 align="center">UI Explorer</h1>

<p align="center"><strong>发现那些你没有想到要测试的问题。</strong></p>

<p align="center">
  <a href="#为什么需要-ui-explorer">为什么用它</a> · <a href="#安装">安装</a> · <a href="#怎么用">第一次测试</a> · <a href="#能做什么">测试场景</a> · <a href="#报告预览">在线报告</a> · <a href="#常见问题">常见问题</a>
</p>

**UI Explorer 让你的 AI Agent 在浏览器里做探索式 UI 测试。** 把网址和目标发给 Cursor、Codex 或 Antigravity（反重力）。Agent 会根据页面变化选择下一步，最后交付一份带复现步骤、标注截图和相关请求的 HTML 报告。无需提供网站源码，也不用先写测试脚本。

> 用 UI Explorer 走查我在 Chrome 里打开的仪表盘，看看图表工具栏会不会妨碍操作。不要改配置。

## 为什么需要 UI Explorer？

**如果只问「格式刷能不能点」，在首屏验证一次就能得到答案。滚动之后呢？**

在 [Davinci 仪表盘测试](https://chenluily0451.github.io/ui-explorer/davinci/#issue-1)中，Agent 悬停图表后发现了浮动工具栏。向下滚动 100 px，工具栏挡住了「格式刷」和「多选」。往回滚动 40 px，按钮露出来了，三个筛选项又被挡住了。回到顶部，遮挡消失。

[![Davinci 滚动前后对比，浮动工具栏先挡住格式刷和多选，再挡住筛选项](docs/previews/davinci-toolbar.png)](https://chenluily0451.github.io/ui-explorer/davinci/#issue-1)

首屏和回到顶部后的截图看起来都正常。**UI Explorer 在操作后检查可见控件，Agent 顺着异常线索回头验证。** 这次，工具检测到点击按钮中心会点到浮动工具栏，无需实际触发「格式刷」。Agent 重新滚动确认问题能复现，报告保留了出问题的位置和操作顺序。

## 和直接用 Agent 有什么区别？

能操作浏览器的 Agent 也能探索页面、写脚本和分析截图。**UI Explorer 让每次走查都用同一套方法检查控件、跟踪遗漏、记录证据。** 即使换了页面或换了模型，你也不用重新列出每一项检查。

| 关心的问题 | 直接用 Agent | Agent + UI Explorer |
| --- | --- | --- |
| 还有哪里没测？ | Agent 根据页面和对话记录规划。 | 跟踪新入口、待核验操作和回到上一级的路径。 |
| 悬停后出现的菜单能用吗？ | Agent 可以移入菜单、查看选项。 | 在主页面连续悬停时分段移动鼠标，记录子菜单在哪一段消失。 |
| 按钮看得见，能点到吗？ | 看截图、尝试点击或写脚本检查。 | 在控件中心和边缘取样，检查点击会落在哪个元素上。 |
| 查询失败时，页面显示了什么？ | 按需配置模拟，查找对应请求和截图。 | 可指定接口模拟超时、500 或空数据，按步骤对照命中记录、提示和重试入口。 |
| 怎么让同事复现？ | 按要求整理操作、截图和日志。 | 自动生成 HTML 报告，分开列出已确认问题、待核线索和未测项。 |

**怎么选？** 临时确认一个操作，可以直接问 Agent。想发现操作过程中容易漏掉的问题，用 UI Explorer 走查。找到稳定的复现步骤后，再写进回归脚本，以后每次发版都检查。

## 安装

**1. 复制这句话，发给编辑器里的 Agent。**

```text
请读取 https://raw.githubusercontent.com/chenluily0451/ui-explorer/main/AGENT.md 并按说明为当前编辑器安装 UI Explorer、接入 MCP 并验证连接，保留我已有的配置和权限。
```

支持 macOS 和 Linux。需要 Git、Node.js 22.18 或更高版本、npm 和 Google Chrome。Agent 会先检查这些依赖。

**2. 验证工具能调用。** 按提示刷新编辑器的 MCP 服务，新建对话并发送下面这句。

```text
用 UI Explorer 检查测试环境。
```

看到 `ui_doctor` 返回 Chrome 和 Playwright 检查结果，且两项均已安装，就可以开始了。[找不到工具](docs/faq.md#安装与连接) · [减少重复授权](#一次性授权)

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

[更多安装选项](docs/advanced.md#手动安装) · [排查安装问题](docs/advanced.md#报告与排查)

</details>

## 怎么用

**3. 选一个页面，告诉 Agent 想测什么。** 请使用获准测试的环境和账号，替换示例网址。

**有网址，想从打开页面开始测**

```text
用 UI Explorer 测试 http://localhost:3000/
```

默认用专用 Chrome 深度只读探索。需要登录时提前告诉 Agent，在弹出的窗口中手动登录，再回复「已登录」。专用浏览器通常能保留登录状态。

**已经登录，想继续测眼前的页面**

```text
用 UI Explorer 测试 Chrome 已打开的 https://example.org/#/dashboard
重点检查柱状图悬停后出现的菜单和配置面板。不要改配置，测完保留标签页。
```

只保留一个匹配的标签页，测试时暂停手动操作。接入后才开始记录请求。[登录与浏览器选择](docs/faq.md#浏览器与登录)

**4. 打开 Agent 返回的 `report.html`。** 先看已确认的问题和对应步骤，再看哪些入口没测、为什么没测。报告保存在本机，分享前请检查截图和请求信息。[如何分享或续测](docs/faq.md#报告与升级)

没有现成的测试页面？在仓库根目录运行 `npm run labs`，让 Agent [试测两个演示站](docs/advanced.md#盲测零售看板和演出选座)。测完再看[预设问题对照表](tests/sites/answers.md)。

## 能做什么

给 Agent 一个检查目标即可。点击场景名可复制完整指令。

| 场景 | 可以这样问 | 复核时看什么 |
| --- | --- | --- |
| [布局与视觉](docs/scenarios.md#布局与视觉) | 最后一行的菜单能看全吗？同排按钮的字对齐了吗？ | 首末行的截图、文字位置和遮挡范围 |
| [悬停与面板](docs/scenarios.md#悬停与面板) | 鼠标移向子菜单时会消失吗？从另一个页签切回来停在哪？ | 新出现的入口、选中状态和滚动位置 |
| [极端数据](docs/scenarios.md#极端数据) | 长标题会挤掉按钮吗？金额为 0 会显示成空白吗？ | 正常值与模拟值在同一张卡片上的对照 |
| [网络与重试](docs/scenarios.md#网络与重试) | 查询超时或返回 500 后，重试能恢复吗？ | 模拟是否命中、重试请求和最新结果 |
| [边界与状态](docs/scenarios.md#边界与状态) | 限购 4 张还能加第 5 张吗？取消新建后再打开会残留内容吗？ | 页面规则、操作前后的值和按钮状态 |

遇到卡片时，Agent 可以先悬停找隐藏操作。遇到表格时，可以对照首行和末行的菜单。UI Explorer 会按组件类型建议下一步，并记录操作中短暂的位移或尺寸变化。[了解组件交互检测](docs/scenarios.md#ai-会根据组件决定下一步)

### 试试让 Agent 多走一步

**找出隐藏操作**

```text
用 UI Explorer 测试这个仪表盘。悬停不同类型的图表，检查新出现的入口。
展开「更多」，滚动配置面板，再关闭并复查。不要修改配置。
把能复现的问题和没能验证的入口分开列出。
```

**模拟一次失败，再验证恢复**

```text
用 UI Explorer 在临时浏览器测试 http://127.0.0.1:4187/demo
只对 GET /api/demo/stores 分别模拟 3 秒超时和 HTTP 500。
每轮点「正常查询」，检查加载状态和错误提示。清除模拟后点「重试」，
核对是否重新显示 4 条记录，附上对应请求和截图。
```

这个例子需要先启动 `npm run labs`。在自己的页面上，换成实际的请求方法和路径。模拟自定义数据时请提供脱敏响应示例。[接口模拟与空数据示例](docs/network-testing.md#本地演示)

**验收前端改动**

```text
用 UI Explorer 验收这次 Git 改动。先找出受影响的页面，再测一遍主要流程和一个边界场景。
告诉我哪些检查通过了、哪些还没验证。不要修改代码。
```

[更多场景与示例指令](docs/scenarios.md) · [复现录像与中断续测](docs/scenarios.md#验收与续测)

## 报告预览

### 哪些是工具发现的，哪些要靠 Agent 判断？

| 怎么发现 | 报告里的例子 |
| --- | --- |
| 工具测量，Agent 复现 | [浮动工具栏挡住按钮](https://chenluily0451.github.io/ui-explorer/davinci/#issue-1)。工具检测到按钮中心被挡，Agent 回滚后再次验证。 |
| Agent 对照页面规则 | [页面写着每人限 4 张，却能选到 5 张](https://chenluily0451.github.io/ui-explorer/stage/#issue-4)。总价计算正确，选票数量却超过了上限。测试止于选票。 |
| 请求与画面一起核对 | [巡检接口返回 500，页面却显示全部合格](https://chenluily0451.github.io/ui-explorer/retail/#issue-1)。只有把接口结果和同一步的画面对上，才能看出矛盾。 |

**模型仍然影响探索深度和判断。** 比如，工具能检测到标题被截断。Agent 可以继续悬停，看用户能否读到全文，再判断这是否符合设计。要验证筛选结果，请提供预期保留的门店或数据范围。仅凭图表刷新，无法确认筛选正确。

**[Davinci 仪表盘 · 53 步，4 个问题](https://chenluily0451.github.io/ui-explorer/davinci/)**

[工具栏遮挡](https://chenluily0451.github.io/ui-explorer/davinci/#issue-1) · [提示挡住日期](https://chenluily0451.github.io/ui-explorer/davinci/#issue-2) · [模拟超时、500 和重试恢复](https://chenluily0451.github.io/ui-explorer/davinci/#issue-3) · [错误文案未对齐](https://chenluily0451.github.io/ui-explorer/davinci/#issue-4)

[![Davinci 同一张卡片的三次查询结果，依次为超时误报 0 毫秒、显示 HTTP 500 错误、重试后显示 0](docs/previews/davinci.png)](https://chenluily0451.github.io/ui-explorer/davinci/#issue-3)

Davinci 公开报告包含 9 张脱敏局部截图，支持放大和回放。已遮盖敏感名称、过滤身份水印，并移除内部地址和业务数据。下面两份演示站报告使用模拟数据，可查看完整截图和问题标注。

| [澄川零售 · 47 步，15 个问题](https://chenluily0451.github.io/ui-explorer/retail/) | [暮场演出 · 54 步，13 个问题](https://chenluily0451.github.io/ui-explorer/stage/) |
| --- | --- |
| [![巡检接口返回 500，页面仍显示本月全部巡检合格](docs/previews/retail.png)](https://chenluily0451.github.io/ui-explorer/retail/#issue-1) | [![演出标题被截断，末尾没有省略号](docs/previews/stage.png)](https://chenluily0451.github.io/ui-explorer/stage/#issue-11) |

[浏览全部在线报告](https://chenluily0451.github.io/ui-explorer/) · 示例托管在 GitHub Pages，需能访问 `github.io`。

## 它是怎么测试的？

Agent 读取 Skill 里的测试规则，查找编辑器中的 MCP 工具，检查环境后打开页面或接入已有标签页。接下来，Agent 根据每次操作的结果决定下一步。

1. **选入口。** 根据目标、未检查的控件和刚出现的菜单，决定下一步。
2. **操作并观察。** 悬停、点击或滚动，对照控件变化、截图、请求和页面异常。
3. **复核并记录。** 有疑点就换个位置或回到原状态再试。确认后记录证据，遇到受限操作则说明未测原因。
4. **决定是否继续。** 发现新入口就继续探索，完成目标或达到上限后生成报告。

[![UI Explorer 深度测试流程。AI 读取 Skill、查找 MCP 工具，启动专用 Chrome 或接入已有标签页，再循环规划、操作、复查和记录，最后生成报告。](docs/exploration-flow.svg)](docs/exploration-flow.svg?raw=1)

[查看大图](docs/exploration-flow.svg?raw=1) · [了解工作原理](docs/how-it-works.md)

## 常见问题

### 一次性授权

编辑器调用 MCP 工具、Chrome 允许远程调试、读取本地截图分别管理。可以只授权常用工具，也可以保留逐次确认。[区分弹窗](docs/faq.md#为什么还在弹窗确认) · [反重力和 Cursor 的授权设置](docs/faq.md#一次性授权)

### 怎样按域名限制接口？

深度模式默认拦截未授权的真实 POST。确认接口只用于查询后，可逐条放行。经常测试同一站点时，可以将下面这句话发给有文件编辑权限的 Agent。

> 帮我更新 UI Explorer 的 ~/.ui-explorer/network.json。对 reports.example.com 只允许 GET 接口，禁止 GET /api/logout，保留其他站点配置。

黑名单优先。模拟接口无需授权发送真实 POST。[配置示例、白名单和生效范围](docs/network-testing.md#站点接口策略)

### 怎么调整探索上限？

```text
用 UI Explorer 测试 http://localhost:3000/，最多 300 步、100 张截图、60 分钟。
```

深度测试默认最多观察 120 次，保留 40 张截图，最长 25 分钟。目标完成时可以提前结束。[为什么每次步数不同](docs/faq.md#测试范围) · [设置默认上限](docs/advanced.md#怎么调整探索上限)

### 自动检查更新与升级

每次新建测试会话时，UI Explorer 会自动检查一次更新。发现新版后，Agent 会在对话中提醒你，**不会自动安装**。继续已有会话时不会重复检查。

测试结束后，直接告诉 Agent「帮我把 UI Explorer 升级到最新版」，也可以在终端运行以下命令。

```sh
ui-explorer update
```

升级完成后，刷新编辑器里的 MCP 服务。如果终端提示找不到命令，请查看[旧版升级说明](docs/advanced.md#升级已有安装)。

[常见问题](docs/faq.md) · [进阶指南](docs/advanced.md) · [Agent 安装指南](AGENT.md)
