<p align="center">
  <img src="docs/ui-explorer.svg" width="96" height="96" alt="UI Explorer 图标">
</p>

<h1 align="center">UI Explorer</h1>

把网页地址发给 Cursor、Codex 或 Antigravity（反重力），让 Agent 打开页面、操作控件，检查布局、交互和接口异常。测试结束后，你会拿到一份带截图和复现步骤的 HTML 报告。

[安装](#安装) · [怎么用](#怎么用) · [能做什么](#能做什么) · [测试流程](#它是怎么测试的) · [探索上限](#怎么调整探索上限)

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

默认会做深度只读测试并生成报告。想重点检查某个功能，可以从下面的[场景示例](#能做什么)里挑一句。

**需要登录时**，在弹出的专用 Chrome 窗口里手动登录，再告诉 Agent「已登录」。单点登录跳到新标签时，工具会自动查找唯一匹配的目标页。同一台电脑、同一系统用户通常能复用登录状态。登录过期、网站要求重新认证或使用临时浏览器时，可能需要再次登录。

**查看结果时**，点击 Agent 返回的 `report.html` 链接。报告保存在本机，包含页面截图和接口信息。请只测试获准的环境，分享报告前先检查敏感信息。

## 能做什么

挑一句发给 Agent。如果对话里还没有测试地址，记得附上网址。

```text
使用 UI Explorer 测试这个仪表盘，模拟查询接口超时、返回 500、返回空数据，检查加载状态、错误提示和重试功能。
```

### 页面探索与交互

| 想测什么 | 直接发给 Agent |
| --- | --- |
| 自主探索 | 用 UI Explorer 走查这个页面，展开菜单、切换页签、悬停查看隐藏按钮，列出发现的问题和没测到的地方。 |
| 没有单独链接的报表 | 用 UI Explorer 测试我在 Chrome 里打开的 Davinci 报表，重点检查筛选面板和图表工具栏。 |
| 表格与分页 | 用 UI Explorer 把表格滚到底，检查最后一行能否看全、页码能否点击，翻页后再返回。 |
| 新建表单 | 用 UI Explorer 测试新建仪表盘，检查名称必填提示，填入测试名称后取消再打开，看看内容有没有残留。不要提交。 |

### 布局与视觉

| 想测什么 | 直接发给 Agent |
| --- | --- |
| 不同屏幕宽度 | 用 UI Explorer 对比电脑、平板和手机宽度下的页面，检查文字截断、按钮遮挡和弹窗越界。 |
| 样式一致性 | 用 UI Explorer 对比同一排卡片和按钮的对齐、间距、尺寸、字体和颜色，标出异常留白。 |
| 定位样式问题 | 用 UI Explorer 复现下拉菜单被挡住的问题，附上截图和浏览器实际加载的 CSS 规则。 |

在报告的「布局展示」里点击步骤号，可以对照不同宽度下的截图。样式差异先列为待核线索，复核后才登记为问题。[了解检测范围](docs/advanced.md#布局与视觉检测)

### 接口与异常反馈

| 想测什么 | 直接发给 Agent |
| --- | --- |
| 接口速度排名 | 用 UI Explorer 测试这个报表，按平均耗时从慢到快列出接口，标明最慢的一次由哪步操作触发。 |
| 重复请求与报错 | 用 UI Explorer 点击一次查询，检查是否重复请求、接口有没有报错，以及控制台有没有 JavaScript 异常。 |
| 放行只读查询 | 用 UI Explorer 测试这个页面。我已确认 POST /api/report/query 只用于查询，允许本次测试放行它，保留其他请求保护。 |
| 业务失败 | 用 UI Explorer 模拟查询接口返回 HTTP 200 但 success 为 false，检查页面会不会误报成功。 |
| 自定义数据（Mock） | 用 UI Explorer 给列表接口模拟一条超长商品名的数据，检查换行、表格对齐和操作按钮是否可用。 |
| 弱网与断网 | 用 UI Explorer 分别在慢速 3G 和离线状态下查询，检查加载提示，恢复网络后再试一次。 |

深度测试开启请求保护后，默认拦截未授权的 POST。放行前请把示例路径换成实际路径，并确认该接口的所有用法都只读。也可以[按域名保存白名单、黑名单和允许的请求方式](#怎样按域名限制接口)。

**想复用已登录页面？** 可以直接说「用 UI Explorer 测试 Chrome 已打开的 https://example.org/#/dashboard ，只对 POST /api/report/query 模拟 3 秒超时和 HTTP 500，每轮恢复网络，最后保留原标签页。」把地址和接口换成实际值，按提示允许 Chrome 调试。测试期间请暂停操作该标签页。

定向模拟默认使用临时浏览器，也支持明确授权的已打开页面。模拟超时、HTTP 错误和 Mock 数据的请求会在报告里单独列出，不计入真实接口失败或速度排名。[查看接口测试指南](docs/network-testing.md)

**想直接试一下？** 在项目根目录运行 `npm run labs`，打开[门店销售查询](http://127.0.0.1:4187/demo)或[演出场次查询](http://127.0.0.1:4188/demo)，就能体验超时、500、空数据和 Mock 数据。[复制给 Agent 的测试指令](docs/network-testing.md#本地演示)

### 回归测试与报告

| 想做什么 | 直接发给 Agent |
| --- | --- |
| 验收代码改动 | 用 UI Explorer 验收这次 Git 改动，先找出受影响的页面，再测试主要流程和一个边界场景，不要修改代码。 |
| 录制复现过程 | 用 UI Explorer 测试这个只含模拟数据的页面，从开始就录制操作，给能复现的问题附上录像和步骤。 |
| 中断后续测 | 用 UI Explorer 继续上次中断的测试，先复查页面再继续，无法恢复就给我阶段性报告。 |

换了对话续测时，请附上原来的运行编号（RUN ID）。[了解会话恢复](docs/advanced.md#报告与排查)

## 它是怎么测试的？

AI 先读取 Skill 里的测试规则，再从编辑器里查找 UI Explorer 的 MCP 工具。连接可用后，AI 检查环境并打开网页。如果你明确要求测试已打开的标签页，AI 会改用 `ui_attach` 接入。找不到工具时，AI 会暂停并提示你检查 MCP 连接。

[![UI Explorer 深度测试流程。AI 读取 Skill 并查找 MCP 工具，打开网页后循环规划、操作、核验和记录，根据新发现决定是否继续，最后调用 ui_finish 生成报告。](docs/exploration-flow.svg)](docs/exploration-flow.svg)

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

- [用两个模拟网站试一试](docs/advanced.md#盲测零售看板和演出选座)
- [登录与浏览器选择](docs/advanced.md#验收需要登录的工作台) · [接口诊断](docs/advanced.md#从页面异常追到请求和样式) · [录制复现录像](docs/advanced.md#如何生成复现录像)
- [更新与故障排查](docs/advanced.md#升级已有安装) · [Agent 安装指南](AGENT.md)
