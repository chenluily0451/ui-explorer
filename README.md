<p align="center">
  <img src="docs/ui-explorer.svg" width="96" height="96" alt="UI Explorer 图标">
</p>

<h1 align="center">UI Explorer</h1>

<p align="center"><strong>发现那些你没有想到要测试的问题。</strong></p>

<p align="center">
  <a href="#报告预览">报告预览</a> · <a href="#安装">安装</a> · <a href="#怎么用">怎么用</a> · <a href="#能做什么">场景示例</a> · <a href="#它是怎么测试的">测试流程</a> · <a href="#怎么调整探索上限">探索上限</a>
</p>

**UI Explorer 是一款让 AI 自主探索网页的 UI 测试工具。** 把网址和测试范围发给 Cursor、Codex 或 Antigravity（反重力），无需提前写好每一步操作。

> 用 UI Explorer 测试我在 Chrome 里打开的仪表盘，重点检查筛选栏和图表工具栏。

AI 根据页面变化决定下一步，UI Explorer 把测试经验变成可以重复执行的检查。滚动后，按钮还能点到吗？查询失败时，提示里的超时时长和实际等待时间对得上吗？

测试结束，你会拿到一份 HTML 报告，开发者可以对照**复现步骤、标注截图和相关请求**定位问题。

## 报告预览

点击截图直达问题详情，也可以[浏览全部在线报告](https://chenluily0451.github.io/ui-explorer/)。

**[Davinci 仪表盘 · 53 步，4 个问题](https://chenluily0451.github.io/ui-explorer/davinci/)**

[工具栏遮挡](https://chenluily0451.github.io/ui-explorer/davinci/#issue-1) · [提示挡住日期](https://chenluily0451.github.io/ui-explorer/davinci/#issue-2) · [模拟超时、500 和重试恢复](https://chenluily0451.github.io/ui-explorer/davinci/#issue-3) · [错误文案未对齐](https://chenluily0451.github.io/ui-explorer/davinci/#issue-4)

[![Davinci 同一张卡片的三次查询结果，依次为超时误报 0 毫秒、显示 HTTP 500 错误、重试后显示 0](docs/previews/davinci.png)](https://chenluily0451.github.io/ui-explorer/davinci/#issue-3)

<details>
<summary>展开对比滚动前后的工具栏位置</summary>

[![Davinci 滚动前后对比，浮动工具栏先挡住格式刷和多选，再挡住筛选项](docs/previews/davinci-toolbar.png)](https://chenluily0451.github.io/ui-explorer/davinci/#issue-1)

</details>

Davinci 公开报告包含 9 张脱敏局部截图，支持放大和回放。已遮盖敏感名称、过滤身份水印，并移除内部地址和业务数据。下面两份演示站报告使用模拟数据，可查看完整截图和问题标注。

| [澄川零售 · 47 步，15 个问题](https://chenluily0451.github.io/ui-explorer/retail/) | [暮场演出 · 54 步，13 个问题](https://chenluily0451.github.io/ui-explorer/stage/) |
| --- | --- |
| [![巡检接口返回 500，页面仍显示本月全部巡检合格](docs/previews/retail.png)](https://chenluily0451.github.io/ui-explorer/retail/#issue-1) | [![演出标题被截断，末尾没有省略号](docs/previews/stage.png)](https://chenluily0451.github.io/ui-explorer/stage/#issue-11) |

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

### 自动检查更新与升级

每次新建测试会话时，UI Explorer 会自动检查一次更新。发现新版后，Agent 会在对话中提醒你，**不会自动安装**。继续已有会话时不会重复检查。

测试结束后，直接告诉 Agent「帮我把 UI Explorer 升级到最新版」，也可以在终端运行以下命令。

```sh
ui-explorer update
```

升级完成后，刷新编辑器里的 MCP 服务。如果终端提示找不到命令，请查看[旧版升级说明](docs/advanced.md#升级已有安装)。

## 怎么用

把下面的网址换成你自己的测试地址，直接发给 Agent。

```text
用 UI Explorer 测试 http://localhost:3000/
```

默认使用专用 Chrome 做深度只读测试。想直接检查已经登录的页面，可以这样说。

```text
用 UI Explorer 测试我在 Chrome 里已经打开的 https://example.org/#/dashboard
重点检查滚动时浮动工具栏是否挡住按钮，测完保留标签页。
```

接入已有标签页后才开始记录请求。测试期间请暂停操作该标签页。要模拟接口异常，请明确指定允许模拟的接口和场景，见[场景示例](#能做什么)。

**需要登录时**，在弹出的专用 Chrome 窗口里手动登录，再告诉 Agent「已登录」。单点登录跳到新标签时，工具会自动查找唯一匹配的目标页。同一台电脑、同一系统用户通常能复用登录状态。登录过期、网站要求重新认证或使用临时浏览器时，可能需要再次登录。

**查看结果时**，点击 Agent 返回的 `report.html` 链接。先看已确认的问题和复现步骤，再看待核查的提示和未覆盖的操作。报告保存在本机，包含页面截图和接口信息。请只测试获准的环境，分享报告前先检查敏感信息。

## 能做什么

**给 AI 一个测试目标，让它根据页面变化决定下一步。** 下面这句话就能开始一次走查。

```text
用 UI Explorer 走查我已打开的仪表盘，看看哪些地方会妨碍操作。
不要修改配置。发现问题后，试着复现，附上前后截图。
```

常规回归脚本擅长反复验证写好的步骤。探索性测试会顺着现场线索多走几步。比如悬停后多出一条工具栏，AI 可以接着滚动、回滚，再检查原来的按钮还能不能点到。UI Explorer 记录每一步的控件变化、截图和相关请求，方便回头核对。

### AI 会根据组件决定下一步

遇到卡片，先悬停找隐藏操作。遇到菜单，再把鼠标移向新出现的子项。遇到表格，对比首行和末行的操作入口。AI 还会根据页签、折叠面板、滚动区和弹窗的特点选择检查方式。你只需给出范围和限制。

```text
用 UI Explorer 测试这个页面的菜单、弹窗和按钮。
重点找出看得见却点不到、打开后关不掉、操作时突然跳动的地方。
只读走查，不提交表单。
```

| 交互场景 | UI Explorer 怎么检查 |
| --- | --- |
| 鼠标还没移到子菜单，菜单就消失了 | 在主页面连续悬停两个控件时，把移动路径分成小段，记录目标在哪一段消失。 |
| 关闭弹窗后，页面还是点不动 | 比较弹窗、菜单和遮罩的开关变化，检查是否有遮罩继续拦截点击，或一次 Esc 关掉了多层。 |
| 按钮进入加载状态后挤动旁边的控件 | 对比同一控件在悬停、按下、获得焦点、加载、禁用和恢复等实际出现的状态下的尺寸与字号。 |
| 截图看起来正常，操作时页面却闪了一下 | 在悬停、点击和按 Esc 期间逐帧观察一组可见元素，记录短暂消失、重现或移动后复位的时间和位置。 |

在 HTML 报告的 **功能与交互 → 悬停路径、浮层与控件状态** 里可以按步骤复查。正常动画也可能产生差异，工具会把这些线索列为待核。逐帧观察只保留测量值，末次截图可能看不到瞬间变化。[查看采样范围和限制](docs/advanced.md#组件交互检测)

下面是三次测试中的实际发现。Davinci 使用脱敏截图，两个演示站使用模拟数据。点击截图可查看复现步骤。

### 1. 首屏看得见的按钮，滚动后还能点到吗？

**Davinci 仪表盘** · 第 47–53 步

选中第一张卡片，悬停图表，浮动工具栏出现了。它会跟着图表一起滚动，经过固定在顶部的筛选栏时会怎样？

- **向下滚动 100 px**，浮动工具栏盖住了「格式刷」和「多选」的点击位置。
- **往回滚动 40 px**，按钮露出来了，三个筛选项却被挡住了。
- **回到顶部**，遮挡消失。重新滚动，问题再次出现。

只在首屏检查按钮是否可见，或滚到底再截图，都容易错过中间这两个位置。

[![Davinci 滚动前后对比，绿色标出原按钮，红色标出下滚和回滚后被遮挡的位置](docs/previews/davinci-toolbar.png)](https://chenluily0451.github.io/ui-explorer/davinci/#issue-1)

### 2. 页面写着「每人限 4 张」，第 5 张能选上吗？

**暮场演出（演示站）** · 第 38 步

打开演出详情，选中 280 元的票档。张数旁写着「每人限 4 张」。选到 4 张时，加号仍然可用。再点一次，张数变成了 **5**，总价也跟着变成了 **1,400 元**。

如果脚本只检查「点加号后张数增加、总价正确」，两项都会通过。把旁边的限购说明和控件状态放在一起看，才发现页面允许超选。这里验证到选票为止，未提交订单。

[![暮场演出第 38 步，同一行左侧写着每人限 4 张，右侧数量为 5，下方总价为 1400 元](https://chenluily0451.github.io/ui-explorer/stage/step-038.png)](https://chenluily0451.github.io/ui-explorer/stage/#issue-4)

### 3. 页面说「全部合格」，巡检结果真的查到了吗？

**澄川零售（演示站）** · 第 14–16 步，第 41 步复现

从门店排行点进详情，里面还有「查看巡检记录」入口。打开后，抽屉显示「本月全部巡检合格」。核对这次点击触发的请求，发现 `GET /api/store/audit` 返回了 **HTTP 500**。换到窄屏再试，仍然显示合格。

只检查抽屉能打开、结果有文字，脚本就会通过。把请求和同一步的截图对照起来，就能发现页面把**查询失败显示成了巡检通过**。

[![澄川零售巡检记录，接口返回 HTTP 500，抽屉仍显示本月全部巡检合格](docs/previews/retail.png)](https://chenluily0451.github.io/ui-explorer/retail/#issue-1)

### 还有哪些地方值得多看一步？

| 如果脚本只检查这些 | 继续探索发现了什么 |
| --- | --- |
| 翻页后列表已更新 | [第 1 页末行和第 2 页首行是同一家店，12 个名次只有 11 家店](https://chenluily0451.github.io/ui-explorer/retail/#issue-6) |
| 点击后弹出了指标说明 | [说明层盖住了自己的开关，按 Esc 也关不掉](https://chenluily0451.github.io/ui-explorer/retail/#issue-11) |
| 详情弹窗里有「费用预览」按钮 | [屏幕宽度缩到 390 px 后，按钮只露出一个「费」字](https://chenluily0451.github.io/ui-explorer/stage/#issue-10) |
| 模拟超时后显示了错误提示 | [实际等了 3,045 ms，卡片却提示超时 0 ms](https://chenluily0451.github.io/ui-explorer/davinci/#issue-3) |

发现稳定复现的问题后，可以把触发步骤和预期结果补进回归脚本，持续检查同类问题。

**模拟数据时**，请附一份脱敏的响应示例。整页慢速 3G 和断网需要临时浏览器的普通模式，下面「查询结果不对」里有可复制的指令。

**验证业务结果时**，请告诉 Agent 预期值。比如筛选后应该只剩哪些门店。页面发出了请求、图表刷新了，都不足以证明筛选结果正确。

**想先用本地页面试试？** 在项目根目录运行 `npm run labs`，打开[门店销售查询](http://127.0.0.1:4187/demo)或[演出场次查询](http://127.0.0.1:4188/demo)。[复制演示指令](docs/network-testing.md#本地演示)

### 更多场景，展开复制

<details>
<summary><strong>怎么检查文字截断、菜单遮挡和按钮对齐？</strong></summary>

同组按钮可以互相对照。没有设计稿时，也能比较字号、字重、间距和文字在按钮里的位置。

```text
用 UI Explorer 对比表格首行和末行的「更多」菜单，检查最后一项能不能看全。
遇到省略号，试试悬停能否看到全文。把被遮挡的位置标在截图上。
```

```text
用 UI Explorer 检查筛选栏里同一排按钮，比较外框、文字对齐、字号和间距。
标出和同组明显不同的地方，给出像素差异，排除选中或禁用时的样式。
```

</details>

<details>
<summary><strong>怎么测试超时、重试和极端数据下的布局？</strong></summary>

请补充允许模拟的请求方法和路径。报告的「功能与交互 → 请求与界面状态」可以对照等待期间的采样、最终提示和重试入口。

```text
用 UI Explorer 测试这个仪表盘，分别模拟查询接口 3 秒超时和返回 500。
检查加载提示、错误文案和重试按钮。每轮清除故障模拟后，用获准的只读查询或成功的 Mock 响应验证重试。
```

```text
用 UI Explorer 给商品列表模拟超长名称，价格分别返回 0、123456789.99 和 null，最后返回空列表。
在桌面和手机宽度下检查名称有没有挤到价格、金额是否完整、空列表是否清掉旧数据。
```

</details>

<details>
<summary><strong>没写好操作步骤，怎么测到第三层菜单？</strong></summary>

```text
用 UI Explorer 探索这个仪表盘里不容易发现的操作入口，遇到新菜单就继续往里看。不要改配置。
列出问题的触发步骤，以及发现了但没能验证的入口。
```

</details>

<details>
<summary><strong>报表没有单独链接，怎么测？</strong></summary>

**从菜单进入报表**

```text
用 UI Explorer 测试这个工作台里的「销售日报」。从「报表中心」进入，检查筛选面板和图表工具栏。
```

**复用已打开的标签页**

```text
用 UI Explorer 测试 Chrome 已打开的页面 https://example.org/#/dashboard
只对 POST /api/report/query 模拟 3 秒超时和 HTTP 500，逐轮刷新同一张卡片。
核对每轮是否命中、卡片显示什么，测完恢复网络并保留标签页。
```

把网址和接口换成实际值。接入后才开始记录请求，测试期间请暂停操作该标签页。

</details>

<details>
<summary><strong>嵌入工作台的报表，单独打开正常，嵌进去就被遮挡</strong></summary>

```text
用 UI Explorer 测试 https://work.example.org/ 中嵌入的 https://reports.example.org 报表。
检查报表内的筛选按钮和底部分页，区分报表内部裁切和工作台外层遮挡。
用包含外层页面的截图标出问题位置。
```

把两个地址换成已获准测试的工作台和内嵌报表地址。

</details>

<details>
<summary><strong>长标题、零值和窄屏同时出现，操作按钮还在吗？</strong></summary>

```text
用 UI Explorer 给商品列表模拟一条名字长到需要换行、价格为 0 的记录。
在桌面和手机宽度下对照，检查价格是否变成空白、标题是否挤掉操作按钮，
再展开末行菜单，确认最下面一项没有被裁切。
```

```text
用 UI Explorer 在桌面、平板和手机宽度下分别打开筛选面板。
检查文字是否截断、底部按钮能否点到、弹窗是否超出屏幕，附上对比截图。
```

在专用浏览器中模拟不同宽度，真机表现需单独验证。报告的「布局展示」可以按步骤查看截图。[查看检测范围](docs/advanced.md#布局与视觉检测)

</details>

<details>
<summary><strong>翻页再返回、取消再新建，页面状态对吗？</strong></summary>

**表格与分页**

```text
用 UI Explorer 把表格滚到底，检查最后一行是否完整、分页按钮能否点到。
翻到下一页再返回，记录页码、首行内容和滚动位置的变化。
```

**新建表单**

```text
用 UI Explorer 测试「新建仪表盘」。填入测试名称再清空，检查必填提示。
重新填写后取消，再打开看看名称是否残留。不要提交。
```

</details>

<details>
<summary><strong>查询结果不对，怎么查重复请求、模拟数据和弱网？</strong></summary>

**首屏和点击查询，哪一步更慢？**

```text
用 UI Explorer 从打开报表开始记录请求，等首屏加载完再点一次「查询」。
分别列出首屏和查询触发的接口，按平均耗时从慢到快排序，标出最慢的那次请求。
```

**超时后重试，旧金额会被误当成新结果吗？**

```text
用 UI Explorer 测试同一张金额卡片。先模拟返回 1,234.56，再模拟 3 秒超时。
检查旧金额是否仍在、有没有提示数据更新失败。随后模拟返回 9,876.54，点「重试」核对新金额。
最后模拟空列表，确认旧金额已经清空。每轮核对请求和截图，测完清除模拟规则。
```

**排查重复请求和报错**

```text
用 UI Explorer 先观察页面有没有自动刷新，再点一次「查询」。
区分后台轮询和这次点击触发的请求，列出疑似重复请求、接口报错和 JavaScript 异常。
```

**放行真实的只读查询**

深度测试默认拦截未授权的 POST。仅在确认该路径的所有请求都只读后使用，并替换示例路径。

```text
用 UI Explorer 测试这个页面。我已确认 POST /api/report/query 只用于查询，
允许本次测试放行它，保留其他请求保护。
```

经常测试同一个网站，可以[按域名保存白名单、黑名单和允许的请求方式](#怎样按域名限制接口)。

**接口返回 200，但业务失败**

```text
用 UI Explorer 模拟查询接口返回 HTTP 200，响应为 {"success":false,"message":"查询失败"}。
检查页面是否提示失败，有没有误报成功或一直显示加载中。
```

**弱网和断网**

```text
用 UI Explorer 在临时浏览器里分别模拟慢速 3G 和断网，观察查询时的加载提示和错误提示。
恢复网络后点「重试」，检查列表能否重新显示。
```

定向模拟默认使用临时浏览器。报告会单列模拟命中的请求，排除在真实失败统计和速度排名之外。[查看接口测试指南](docs/network-testing.md)

</details>

<details>
<summary><strong>怎么验收代码改动、录制复现过程或继续上次测试？</strong></summary>

**验收代码改动**

```text
用 UI Explorer 验收这次 Git 改动。先找出受影响的页面，再测一遍主要流程和一个边界场景。
告诉我哪些检查通过了、哪些还没验证。不要修改代码。
```

**录制复现过程**

```text
用 UI Explorer 测试这个只含模拟数据、无需登录的页面。
从开始就录制操作，把能复现的问题和对应录像放进报告。
```

**继续中断的测试**

```text
用 UI Explorer 继续上次中断的测试，先复查当前页面再继续。无法恢复时，给我已完成部分的报告。
```

换了对话时请附上原运行编号（RUN ID）。[了解会话恢复](docs/advanced.md#报告与排查)

</details>

## 它是怎么测试的？

AI 先读取 Skill 里的测试规则，再从编辑器里查找 UI Explorer 的 MCP 工具。连接可用后，AI 检查环境并打开网页。如果你明确要求测试已打开的标签页，AI 会改用 `ui_attach` 接入。找不到工具时，AI 会暂停并提示你检查 MCP 连接。

[![UI Explorer 深度测试流程。AI 读取 Skill、查找 MCP 工具，启动专用 Chrome 或接入已有标签页，再循环规划、操作、复查和记录，最后生成报告。](docs/exploration-flow.svg)](docs/exploration-flow.svg?raw=1)

[查看大图](docs/exploration-flow.svg?raw=1) · [了解工作原理](docs/how-it-works.md)

**每次操作的结果都会影响下一步。** 比如 AI 用 `ui_click` 打开筛选菜单后，如果发现新的子菜单，就会结合 `ui_plan` 的建议继续检查。如果页面还在加载，就先用 `ui_scan` 复查。确认页面稳定、没有待测项后，AI 调用 `ui_finish` 生成报告。

图中列出了深度测试的常用工具，AI 会按需选择。检查不同屏幕宽度时可用 `ui_resize`。填写表单（`ui_fill`、`ui_choose`）需要普通模式，模拟弱网（`ui_network`）还需要获准的临时会话。

## 怎样按域名限制接口？

在用户主目录创建 `~/.ui-explorer/network.json`，MCP 和 CLI 下次启动测试时都会自动读取，当前测试保持原规则。也可以把这句话发给有文件编辑权限的 Agent。

> 帮我更新 UI Explorer 的 ~/.ui-explorer/network.json。对 reports.example.com 只允许 GET 接口，禁止 GET /api/logout，保留其他站点配置。

以下是三个独立站点的例子。把域名和路径换成自己的，只保留需要的站点。

```json
{
  "sites": {
    "reports.example.com": {
      "allowedMethods": ["GET"],
      "deny": ["GET /api/logout"]
    },
    "dashboard.example.com": {
      "allow": ["POST /api/report/query"],
      "deny": ["POST /api/report/save"]
    },
    "http://localhost:3000": {
      "allowOnly": true,
      "allow": ["GET /api/list", "GET /api/detail"]
    }
  }
}
```

| 想实现的效果 | 配置方法 |
| --- | --- |
| 只允许 GET | `allowedMethods` 填 `["GET"]`，不再额外放行其他接口。省略时默认允许 GET、HEAD、OPTIONS。 |
| 禁止某个接口 | 加入 `deny` 黑名单。**黑名单优先**，临时授权和 Mock 都不能覆盖。 |
| 额外放行只读查询 | 加入 `allow` 白名单。POST 只能逐条授权，请先确认该路径的所有请求都只读。 |
| 只允许指定接口 | 开启 `allowOnly`，真实接口只放行 `allow` 中的条目，临时白名单也无法扩大范围。 |

裸域名只匹配该域名的 HTTPS 默认端口，不含子域名。HTTP 或自定义端口请写完整来源。规则针对深度 CDP 模式下可拦截的 Fetch/XHR 接口，不限制页面加载所需的脚本和样式。命中配置后，普通模式和原生模式会在启动前提示不支持。

在报告「验收记录」查看生效规则，在「网络与性能」查看拦截原因。删除对应站点条目即可在下次测试恢复默认设置。[查看匹配规则、登录时机和保护范围](docs/network-testing.md#站点接口策略)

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

- [工作原理与技术架构](docs/how-it-works.md)
- [用两个模拟网站试一试](docs/advanced.md#盲测零售看板和演出选座)
- [登录与浏览器选择](docs/advanced.md#验收需要登录的工作台) · [接口诊断](docs/advanced.md#从页面异常追到请求和样式) · [录制复现录像](docs/advanced.md#如何生成复现录像)
- [更新与故障排查](docs/advanced.md#升级已有安装) · [Agent 安装指南](AGENT.md)
