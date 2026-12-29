# UI Explorer 进阶指南

[返回使用说明](../README.md) · [Agent 安装与验证](../AGENT.md) · [工具参数](../.agents/skills/ui-explorer/references/commands.md)

按需查阅 [手动安装](#手动安装)、[升级](#升级已有安装)、[本地示例](#第一次验收)、[深度探索](#深度探索)、[登录与跨域](#验收需要登录的工作台)、[接口诊断](#从页面异常追到请求和样式)、[录像](#按问题回放) 和 [故障排查](#报告与排查)。

日常使用只需把测试目标发给 Agent。下文的终端示例供手动操作或明确指定 CLI 时使用。所有相对路径均从 UI Explorer 仓库根目录算起。

## 手动安装

准备好 Git、[Node.js](https://nodejs.org/)（22.18+，含 npm） 和 [Google Chrome](https://www.google.com/chrome/)。在终端执行以下命令，无需 sudo。已在 macOS 验证，Linux 支持常见安装路径，暂不支持原生 Windows。

```sh
curl -fsSL https://raw.githubusercontent.com/chenluily0451/ui-explorer/refs/heads/main/install.mjs | node --input-type=module -
```

命令会执行 [安装脚本](../install.mjs)。它会检查 PATH 和常用应用目录，识别已安装的编辑器，下载一份仓库，安装项目依赖。依赖检查通过后，会创建编辑器的 Skill 链接和全局命令 `~/.local/bin/ui-explorer`。接着按下方说明注册 MCP，再新建 Agent 对话。

选中反重力或 Cursor 时，安装成功后终端会按编辑器显示 MCP 接入方式和[一次性授权引导](../README.md#一次性授权)。安装器保留你的权限设置，跳过授权也能使用，工具执行时可能需要确认。

- **先预览**。在命令末尾的 `-` 后加空格和 `--dry-run`，只查看目标编辑器、仓库和链接，不写入文件。
- **手动选择**。自定义安装路径未被识别时，在命令末尾的 `-` 后追加 `cursor`、`codex` 或 `antigravity`，可用空格分隔多个。Cursor 和 Codex 共用目录，选其中一个，两者都可发现。
- **已有仓库**。在仓库根目录运行 `node install.mjs` 即可。远程命令优先复用已有全局链接指向的原仓库，默认下载到 `~/.local/share/ui-explorer`。请保留整个仓库。
- **新增编辑器**。重新执行安装命令即可补齐链接。普通安装会复用当前版本。要拉取最新代码，请用下方的 [更新命令](#升级已有安装)。

## 在编辑器中使用

| 编辑器                                                                   | 全局目录                   | 如何调用                                                                                             |
| ------------------------------------------------------------------------ | -------------------------- | ---------------------------------------------------------------------------------------------------- |
| [Cursor](https://cursor.com/docs/context/skills)                         | `~/.agents/skills/`        | 在 Agent 对话框输入 `/`，搜索并选择 `ui-explorer`。                                                  |
| [Codex](https://developers.openai.com/codex/skills/)                     | `~/.agents/skills/`        | 直接说「用 UI Explorer 检查……」。CLI 和 IDE 扩展也可输入 `$ui-explorer`。                            |
| [Antigravity（反重力）](https://antigravity.google/docs/skills/?tab=ide) | `~/.gemini/config/skills/` | 在 IDE 的 Customizations 中查看，直接说「用 UI Explorer 检查……」。App 和 CLI 也可用 `/ui-explorer`。 |

编辑器没有发现 Skill 时，可参考下方的「报告与排查」。

## 接入 MCP

UI Explorer 支持本机 stdio MCP。Skill 负责指导探索，MCP 提供固定名称的工具。两种入口共用会话、控件保护、证据和报告。只安装 Skill 无法提供 MCP 工具，普通安装和升级不会改写编辑器的 MCP 配置。

### Antigravity

首次安装后运行一次。已经注册且路径未变时，重复运行会显示授权引导并保留已有配置。若使用本地开发仓库，先执行 `npm ci`，再运行 `node install.mjs mcp-config --antigravity`。

```sh
~/.local/bin/ui-explorer mcp-config --antigravity
```

此命令把 `ui-explorer` 添加到 [Antigravity 全局配置](https://antigravity.google/docs/mcp/?tab=ide) `~/.gemini/config/mcp_config.json`，保留其他服务，遇到同名不同配置会停止。它不更改审批策略。若编辑器显示的配置路径不同，可在 MCP Servers 里查看实际路径，按[其他 MCP 客户端](#其他-mcp-客户端)手动合并。

1. 在 MCP Servers 中刷新服务，确认 `ui-explorer` 已连接。按需完成[反重力一次性授权](../README.md#一次性授权)。新建对话，让 Agent「用 UI Explorer 的 MCP 工具检查环境」。应看到 `ui_doctor` 工具调用。
2. 接着说「用 UI Explorer 测试我的页面」并附网址。新测试应看到 `ui_open`，续测应看到 `ui_status`，两者都返回 `"transport":"mcp"`。若看到 `node …/ui.ts status` 或 `npm run … ui` 的终端审批，取消该命令，检查当前对话是否加载了最新 Skill 和 MCP 工具。

### 其他 MCP 客户端

运行 `ui-explorer mcp-config` 或仓库内的 `npm run -s mcp:config` 获取当前机器的启动配置。将其中的服务条目合并到客户端对应的 MCP 配置。使用绝对路径可避免 GUI 找不到 Node。切换 Node 版本或移动仓库后，重新生成配置并核对路径。

服务启动命令为 `ui-explorer mcp` 或 `npm run -s mcp`，由客户端按需启动，无需手动常驻或打开端口。首次连接后调用 `ui_doctor`。MCP 的 `ui_open`、`ui_attach` 默认深度只读，普通表单验收传 `deep: false`。详见[工具参数对照](../.agents/skills/ui-explorer/references/commands.md#mcp-调用)。

验收结束请调用 `ui_finish` 生成报告。MCP 客户端正常断开时，服务会尝试结束自己启动的会话，保留 CLI 创建的会话。测试中途不要主动重启 MCP 服务。

<details>
<summary>下载地址不可用时手动安装，或只在仓库内试用</summary>

```sh
git clone https://github.com/chenluily0451/ui-explorer.git "$HOME/ui-explorer"
cd "$HOME/ui-explorer"
# 也可以在这里直接运行 node install.mjs 完成自动安装，跳过下面的手动步骤
npm ci
npm run -s ui -- --cli doctor
```

无需 Python 或 uv。确认 `chrome`（本机浏览器）和 `frames`（Playwright 核心库）两项都显示 `"installed": true`。在编辑器中试用时，先[接入 MCP](#接入-mcp)，再让 Agent 读取 [SKILL.md](../.agents/skills/ui-explorer/SKILL.md)。

如需手动注册到其他项目，按需从仓库根目录执行以下命令。只复制 Skill 文件夹会找不到依赖。

```sh
# Cursor 和 Codex
mkdir -p "$HOME/.agents/skills" &&
  ln -s "$PWD/.agents/skills/ui-explorer" "$HOME/.agents/skills/"

# Antigravity
mkdir -p "$HOME/.gemini/config/skills" &&
  ln -s "$PWD/.agents/skills/ui-explorer" "$HOME/.gemini/config/skills/"
```

</details>

## 显式使用 CLI

只有用户在当前任务明确要求 CLI 时，Agent 才能使用下文的终端测试示例。旧脚本需在每个测试子命令前加 `--cli`，例如 `npm run -s ui -- --cli status RUN`。直接运行脚本时用 `node .agents/skills/ui-explorer/scripts/ui.ts --cli status RUN`。未加标志的测试命令会在读取会话或启动浏览器前退出。旧安装器的独立 `doctor` 依赖检查仍兼容。

CLI 的 `open` 和 `attach` 也默认深度只读。原来的 `--deep` 仍可用，填写、整页弱网、离线或请求中断需加 `--standard`。仅 CLI 能在启动时读取本地单次创建授权或自定义网络规则。未明确指定 CLI 时，Agent 应说明限制并继续其余可测项。已绑定策略的会话可通过 MCP 的 `ui_status` 接续。

## 升级已有安装

**每次新建验收会话时自动检查一次更新。** 如果有新版，Agent 会在对话中提醒你。当前验收继续使用原版本，不会自动安装或弹窗。点击、截图、复查和复用已有会话都不会重复检查。

检查与浏览器启动并行，只通过 Git 查询官方仓库的 `main` 提交号，不发送测试网址、截图或登录信息。网络查询超时（3 秒）或失败会静默跳过。需要完全离线时，在启动编辑器或 Agent 的环境中设置 `UI_EXPLORER_NO_UPDATE_CHECK=1`。

在任意目录执行一条命令。Cursor、Codex 和 Antigravity 共用一份仓库时，只需更新一次。

```sh
ui-explorer update
```

**旧版用户第一次升级**，如果还没有 `ui-explorer` 命令，复制下面这一行。脚本会通过已有的 Skill 链接找到原仓库，支持自定义安装路径。升级成功后就能使用上面的短命令。

```sh
curl -fsSL https://raw.githubusercontent.com/chenluily0451/ui-explorer/refs/heads/main/install.mjs | node --input-type=module - --update
```

| 想做什么 | 命令 |
| --- | --- |
| 查看当前提交和安装目录 | `ui-explorer --version` |
| 对比本地和远端版本，不修改文件 | `ui-explorer update --dry-run` |
| 暂时不调整 PATH，使用完整路径 | `~/.local/bin/ui-explorer update` |

更新会检查已有链接和仓库来源，快进到官方 `main` 分支，显示前后提交号和最近 10 条变更。依赖清单有变化或工具缺失时才重新安装对应依赖。更新后会检查 Chrome 和 Playwright。原来的浏览器配置和本地报告会保留。完成后刷新编辑器的 MCP 服务，再新建 Agent 对话。

- **命令找不到**。如果 `~/.local/bin/ui-explorer` 已存在，将 `export PATH="$HOME/.local/bin:$PATH"` 加入 `~/.zshrc` 或 `~/.bashrc`，重新打开终端。
- **更新停止**。若存在未提交改动、本地独有提交、分支不匹配或链接冲突，请先在提示的目录检查原因。脚本不会强制覆盖本地修改。依赖安装失败时，解决网络或环境问题后重新执行更新即可。
- **只克隆了仓库，没有全局链接**。进入自己的 UI Explorer 仓库，在干净的 `main` 分支执行 `git pull --ff-only && node install.mjs` 完成首次注册。

## 第一次验收

在 UI Explorer 仓库根目录任选一种方式试跑。

| 想验证什么 | 运行命令 | 接下来怎么做 |
| --- | --- | --- |
| 安装和截图是否正常 | `npm run demo` | 按固定步骤检查六类预设信号，打开终端输出的 `report.html`。此演示不调用模型，503 和控制台报错是预设的。 |
| Agent 能否自主探索 | `npm run playground` | 把终端打印的提示词发给 Agent，检查布局和筛选。端口随机分配。 |
| 在完整页面上盲测 | `npm run lab` | 把终端提示词发给 Agent，要求只通过浏览器检查运单管理，不读源码和答案。拿到报告后再查看[盲测对照表](../tests/lab/answers.md)。 |
| 对比两个业务站点的探索效果 | `npm run labs` | 同时启动[澄川零售](http://127.0.0.1:4187/)和[暮场演出](http://127.0.0.1:4188/)，按下方提示分别测试。 |

除 demo 外，试跑时请保持终端运行。测试完成后按 `Ctrl+C` 停止本地服务。

### 盲测零售看板和演出选座

也可用 `npm run lab:retail` 或 `npm run lab:stage` 单独启动。端口占用时可用 `RETAIL_PORT=4287 STAGE_PORT=4288 npm run labs`。两站只监听本机，全部数据为模拟数据，刷新页面即可重置。

建议在新对话里一次测一个站点，第二次替换为 `http://127.0.0.1:4188/`。

> 用 UI Explorer 测试 http://127.0.0.1:4187/ ，只通过浏览器操作，不读源码、测试脚本或答案。

拿到报告后再打开[两站问题对照表](../tests/sites/answers.md)。开发者可用 `npm run labs:check` 在临时端口运行独立的 Chrome 冒烟测试，验证预设场景是否可复现。

### 试跑运单管理与录像

启动 `npm run lab` 后，可以把下面这段话发给 Agent。如果终端显示的端口不同，替换示例地址即可。录像需要支持 libvpx 的 FFmpeg。

> 用 UI Explorer 验收 http://127.0.0.1:4186/ 的运单管理。页面只有模拟数据，请从开始就开启复现录像。只通过浏览器操作，检查分页、筛选重置、详情和轨迹更新，再用 390px 宽度复查。先测正常网络，再分别模拟慢速 3G、离线和中断 /api/tracking，每次测完恢复网络。把确认的问题逐个登记，附操作步骤、截图和录像，最后给我 HTML 报告。

### 验收自己的改动

打开业务项目，启动本地服务，把下面的地址替换为实际测试页面。让 Agent 留在业务项目目录，这样它才能读取当前项目的 Git 差异。

> 使用 UI Explorer 验收本次 Git 改动，包括已暂存和未暂存的内容。打开 http://localhost:15002 进入测试页面。先找出受影响的功能，再自主探索主流程和一个边界场景。对比桌面和窄屏布局，检查弹窗、控制台和失败请求。不要保存、删除、提交数据或修改代码。列出已确认问题、疑似问题和未覆盖项，附复现步骤、截图和报告路径。

## 布局与视觉检测

普通和深度模式都会检查当前可见区域。除了遮挡、裁切和越界，还会寻找以下差异。

| 检查项 | 典型线索 |
| --- | --- |
| 裁切与遮挡 | 检查多行文字和嵌套标签的溢出、菜单与提示浮层的边界。按钮中心能命中，但同一边缘两个采样点都被同一个外部定位元素挡住时，提示局部遮挡。省略文字缺少包含全文的 title 或关联描述时，建议悬停复核。 |
| 对齐 | 同一行按钮中有一个上下错位，或者错误说明偏离居中的标题和重试按钮。 |
| 间距与留白 | 相邻按钮的常见间距为 10 px，其中一处变成 30 px。特别大的间隔和没有内容的大卡片单独提示。 |
| 尺寸 | 同组按钮高度不同，或同组卡片、输入框、选择框宽度不同。按钮文案不同造成的宽度差异会被忽略。 |
| 字体与颜色 | 同类元素的字号、字重、字体、文字颜色或背景色不同。对按钮、菜单项、页签和标签，还会测量单行文字相对控件中心的位置，垂直偏差达到 4 px 时提示复核。比较时跳过常见的选中、禁用、悬停和主按钮样式。 |
| 极端数据 | 检查长文本和大数值超出容器的距离，标出直接显示的 `undefined`、`NaN`、`null`、`[object Object]` 等异常占位值。零值单独计数，不当作错误。 |

同组比较要求至少 3 个同一父元素下的同类元素，至少三分之二形成基准。间距比较需要至少 4 个同行或同列元素。每次最多采样前 900 个匹配元素，每组最多比较 48 个，最多输出 15 条视觉线索。达到采样上限时查看 `visual.truncated`。刻意强调的按钮、不同内容高度和响应式换行都可能产生差异，需结合截图判断。Canvas 内部文字和图形仍需看截图。

**请求与界面状态**　在报告「功能与交互」里，按步骤对照本次操作触发的慢请求、失败请求和命中的模拟请求。MCP 和 CLI 返回的 `uiReview` 给出网络条件、请求编号、界面观察和待核查线索。保护拦截不计入这项检查。

- 等待期间会统计加载标记出现的采样次数。请求耗时至少 1 秒且采到至少两次等待画面，均未发现标记时才提示复核。若某项新视觉差异在等待中至少出现两次，最终采样时消失，`stability.transientLayout` 最多保留三条。步骤截图记录末次画面，不包含每次轮询的画面。
- 末次采样会检查加载标记、行内错误、空状态和重试入口。重试按钮中心命中只代表位置可达，是否能恢复需要另行验证。请求仍在等待时用 `ui_scan` 复查。
- Mock 命中后，报告还会显示当前视口内识别出的零值、大数值（至少 8 位数字）、长文本（至少 30 个字符）和异常占位值数量。内容采样检查前 2,500 个候选元素，边缘命中检查前 400 个候选控件。多个区域同时变化时，请按目标卡片复核，不能用页面总数判断某个字段是否正确。

**跨尺寸复核**　在专用浏览器的深度测试中，Agent 走完主要路径后，可从 `ui_plan.viewportPlan` 获取尚未覆盖的建议尺寸，依次调用 `ui_resize`，最后恢复初始尺寸。默认检查手机宽度 390、平板宽度 768 和桌面宽度 1366 像素。建议会考虑剩余步骤、时间和截图额度。已接入的日常标签页、原生模式、iframe 内、浮层打开或页面加载期间不提供自动调整建议。模拟宽度不能代替真机验收。

**查看证据**　`visual.findings` 提供类型、目标、测量差异及相对当前文档视口的矩形坐标。调整尺寸时，`layoutChange` 对比同一路径、路由和弹窗数量下相邻两次观察的布局信号。切换宽度可能将元素移出可见区，所以「未再观察到」不能证明问题已修复。报告的「布局展示」提供前后步骤链接，`ui_finish` 和 `summary.json` 的 `layout` 按视口汇总待核线索。已确认问题单独统计。

## 组件交互检测

默认深度 CDP 模式下，`ui_plan` 和操作结果的 `explore` 提供 `strategies`，按当前可用引用给出组件、建议动作和核验重点。普通按钮按组抽样，弹出菜单优先悬停，表格优先抽查同名操作的首末项，页签、折叠面板、卡片和滚动区结合新入口与已有分支继续探索。出现浮层后参考 `layerCheck`。Agent 每步都要检查副作用并使用最新引用，建议不会额外执行点击、输入或关闭操作。

**移动路径**　在主文档从一个成功悬停的控件连续 `ui_hover` 到另一个控件时，按距离最多拆成 18 段。目标消失即停止并记录段号。第一次悬停、起点失效和 iframe 使用直接移动。原生模式不提供分段移动和帧采样。

**浮层**　观察可见弹窗、菜单、提示和常见遮罩。遮罩需覆盖至少 40% 的视口宽和高，且在九个采样点中至少命中一点。Esc 后检查浮层数量变化，遇到加载未稳定或请求被拦截时不据此判断关闭结果。自定义浮层、嵌套结构和有意禁止 Esc 的场景需要人工复核。

**状态与动态布局**　CDP 模式在悬停、点击和 Esc 前开始采样，到本步观察结束、滚动位置或视口变化、4 秒或 240 次采样时停止，以先到者为准。优先跟踪目标及页面前 120 个候选中的可见元素，合计最多 24 个。目标只记录实际出现的最多 12 次状态及尺寸、字号，不主动触发禁用或加载。对比初始可见状态，宽高变化至少 4 px 或字号变化时提示复查。元素消失 16–600 ms 后重现，或单次位移至少 8 px 且在 1.2 秒内回到初始位置附近时记录线索，最多保留 5 条。位置相对当前文档视口。节点被替换、后台标签页限帧、Canvas 内部绘制及采样间隙都可能漏检。

**证据**　查看本步 `interaction.path`、`interaction.motion`、`interaction.warnings` 和报告的「功能与交互」。测量值不占用截图额度，逐帧采样不会生成视频。请核对触发步骤，区分预期动效与妨碍操作的异常，复现后再登记问题。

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

## 深度探索

在 Cursor、Antigravity 或 Codex 中直接说：

> 用 UI Explorer 测试这个看板，优先走查组件工具栏、更多菜单和各级配置。检查切换、滚动和弹层遮挡。只读，报告未测分支。

编辑器里的模型会根据每步结果决定接下来检查哪里。你只需指定页面、范围和哪些操作不能做。单独运行 `open` 或 `attach` 只会启动会话和观察页面。

以看板筛选器为例，Agent 可以先打开面板，检查第一个筛选项的「其他设置」，再滚动面板查看日期筛选项。收起后回到表格，对比文本列和数值列的筛选弹窗。工具会优先推荐弹层里的控件和刚出现的分支，把重复的同类入口往后排。具体路径取决于页面实际提供的控件。

如果已经在日常 Chrome 里登录了 localhost，可以选用以下两种方式。

- **macOS 原生接入**适合直接复用当前标签页做只读检查。无需远程调试，支持受限点击和截图回放。详见[权限和操作示例](#macos-直接复用-chrome)。
- **CDP 接入**适合需要检查 iframe、接口或启用请求保护的场景。需先允许 Chrome 远程调试。

从仓库根目录选择一条命令启动。把网址换成你的测试地址。

```sh
# macOS 已打开的 Chrome 标签页
npm run -s ui -- --cli attach 'http://localhost:3000/#/dashboard' --native
# 通过 CDP 接入已打开的标签页
npm run -s ui -- --cli attach 'http://localhost:3000/#/dashboard'
# 使用专用浏览器，首次手动登录
npm run -s ui -- --cli open https://example.org/workbench --visible --manual-login
```

`attach` 沿用原标签页的会话，无需复制 Cookie。按地址栏填写协议、主机、端口和路径，`localhost` 与 `127.0.0.1` 不能混用。只保留一个匹配的标签页。

登录完成后执行 `scan RUN`，用 `plan RUN` 看候选和未覆盖项。悬停卡片用 `hover RUN REF`，在抽屉内滚动用 `pan RUN REF 400`。用 `checked RUN KEY '实际观察与步骤号'` 或 `skip RUN KEY '原因'` 标记分支。结束时执行 `finish RUN`。详见[命令手册](../.agents/skills/ui-explorer/references/commands.md)。

### 如何补测遗漏的分支

假设检查「更多 → 高级配置」时提前关掉了菜单，里面的「图例」还没测。深度模式会记住首次发现图例的路径。再次执行 `plan RUN`，可查看 `recovery.path` 和当前能执行的第一步 `recovery.action`。Agent 需要核对操作范围和副作用，再用当前控件引用逐步返回。每一步都会对比预期状态，路径偏离时暂停推荐并提示复查。没有安全路径时会保留未测入口。

每次操作后，工具会等待界面稳定，再检查页签、展开状态、滚动位置等变化。若操作没有响应、请求被拦截或页面加载超时，先复查截图和请求。工具不会自动重试点击，也不会自动判定业务缺陷。

HTML 和 Markdown 报告列出首次探索路径、待测分支及操作结果。`summary.json` 另存结构状态图和操作记录。探索率按已发现入口中悬停、点击或局部滚动的入口去重，已核验数单列。候选为空时仍需查看待测路径和已操作但未核验的入口。重复控件及动态名称可能影响统计。工具拦截输入、常见开关和风险操作，无法判断所有自定义控件的副作用。请在授权测试环境使用并避开自动保存操作。

**请求保护** 仅适用于非原生模式，在接入已有标签页后或专用浏览器首次交互前启用。深度模式默认拦截目标页可路由的非 GET、HEAD、OPTIONS 请求，包括只读 POST。报告将这些拦截标为测试限制。运行期间请勿同时操作该标签页。指定只读 POST 白名单时，专用浏览器会将保护提前至首次导航前，手动登录在登录后接入。深度模式可在临时会话或已授权的接入标签页中定向模拟超时、HTTP 异常和 Mock 数据。保护无法覆盖所有情况，例如服务工作线程、WebSocket、GET 写入、本地存储、其他标签页和断开后的延迟操作。请避开任何可能自动保存的交互。

## 验收需要登录的工作台

把下面的示例地址换成获准测试的地址，直接发给 Agent。使用编辑器时，登录以外的操作由 Agent 执行。

> 用 UI Explorer 检查 https://example.org/workbench 的个人工作台，包括嵌入的 https://dashboard.example.org 看板。用专用 Chrome，登录时等我操作。打开表头筛选，把窗口从 1680px 缩到 1280px，检查浮层和按钮，再按 Esc 重开对比。只做可逆操作，不提交数据。给我按问题分类的 HTML 报告和截图。

1. **首次登录。** 在弹出的专用窗口完成单点登录（SSO），保留原标签页。回到工作台后告诉 Agent「已登录」。无需发送密码、验证码或浏览器文件。
2. **后续验收。** 同一台电脑、同一系统用户的三个编辑器默认共用 `~/.ui-explorer/chrome`。运行结束会关闭专用 Chrome，保留浏览器允许跨重启保存的站点数据。登录过期、仅限会话的 Cookie 或公司要求重新认证时仍需登录。
3. **跨域看板。** 在提示词里说明要检查的嵌入区域和允许访问的来源。Agent 会根据页面列出的 iframe 逐层进入，检查子页面控件并保留整个标签页的截图。

### 新建仪表盘验收

> 用 UI Explorer 测试 UAT 个人空间的新建仪表盘功能，先测名称必填、长度、外链切换和取消重开，不实际创建。

需要测试真实保存时，明确指定 CLI 启动并允许创建一个普通测试仪表盘，指定唯一名称和目标页面。Agent 使用普通 CDP 会话，按[单次新建命令](../.agents/skills/ui-explorer/references/commands.md#表单与单次新建)配置精确页面和名称。用 `preflight` 校验后才能执行 `submit-create`，再用 `verify-created` 检查侧栏。每个会话只允许一次授权提交点击，不发布、不分享、不删除。结果不明时停止重试。

普通模式支持表单填写和选中状态核对，单次创建授权由 CLI 在启动时绑定，后续可用 MCP 操作同一会话，无需编辑器专属浏览器扩展。通用命令包括 `fill`、`clear`、`choose` 和 `expect`。专用新建命令要求 Davinci 的菜单和弹窗测试标记。原生模式和深度探索保持只读。

### 选择浏览器模式

| 场景 | 用法 | 状态如何处理 |
| --- | --- | --- |
| 日常验收 | `open URL`，需要登录时追加 `--visible --manual-login` | 默认无头运行，使用专用持久化目录。每份配置同时只运行一个会话。 |
| 长期分开不同项目或账号 | 在启动 Agent 的环境中设置 `UI_EXPLORER_PROFILE=project-a` | 使用独立的 `~/.ui-explorer/project-a`，可与默认配置并行。 |
| 临时账号、干净环境或并行测试 | `open URL --temporary` | 使用新目录，`finish` 后清理。可配合手动登录。 |
| macOS 上直接探索已登录的页面 | [`attach URL --native`](#macos-直接复用-chrome) | 通过 Apple 事件操作主文档，保留原标签页。可截图，无录像和网络拦截。 |
| 在已登录的页面上检查接口或 iframe | `attach URL` | 通过 CDP 接入，需允许远程调试。保留原标签页，禁止录像。 |

专用浏览器目录含登录信息，请勿上传或分享。使用默认模式无需配置 `chrome://inspect`，也无需选择调试文件。

<details>
<summary>手动运行登录和跨域 iframe 检查</summary>

从 UI Explorer 仓库根目录执行。将示例地址换成测试地址，后续命令中的 `RUN` 换成首条命令返回的 `id`。

```sh
npm run -s ui -- --cli open https://example.org/workbench --visible --manual-login
npm run -s ui -- --cli status RUN
```

工具会等候 SSO 自动跳转，最长约 15 秒。若 `waitingForLogin` 仍为 `true`，检查专用窗口，完成必要的登录后再用 `status` 复查。返回 `false` 表示已匹配目标来源、路径和 `#/route`，实际登录结果仍需核实。用 `scan` 确认业务页面和可见的 `frames`。

`loginState` 为 `ready` 时继续使用原标签，`recovered` 表示已绑定唯一匹配的新标签。若仍在等待，`waiting` 表示目标尚未返回，`closed` 表示原标签已关闭且没找到匹配页，`ambiguous` 表示无法唯一定位。保留一个与目标地址匹配的业务页，再用原 RUN 复查即可。

```sh
npm run -s ui -- --cli scan RUN
```

下面假设获准检查的看板序号为 `0`，来源为 `https://dashboard.example.org`。按实际结果替换两项。来源只包含协议、主机和可选端口。普通页面可跳过 `frame` 操作。

```sh
npm run -s ui -- --cli frame RUN 0 https://dashboard.example.org
npm run -s ui -- --cli list RUN
npm run -s ui -- --cli shot RUN
npm run -s ui -- --cli frame RUN top
npm run -s ui -- --cli finish RUN
```

在子页面中用最新的控件引用操作。返回的 `viewport` 是子页面尺寸，截图和调整窗口大小针对整个标签页。手动运行时用 [`issue` 和 `note`](../.agents/skills/ui-explorer/references/commands.md) 在 `finish` 前登记问题与备注。单独截图只会留下操作证据。

</details>

<details>
<summary>可选操作：通过 CDP 接入日常 Chrome 中已打开的标签页</summary>

在日常 Chrome 打开 `chrome://inspect/#remote-debugging` 并允许远程调试。只保留一个匹配目标来源和路径的标签页，命令中省略查询参数，可保留简单的 #/route。调试权限覆盖整个浏览器，仅在可信环境中开启，完成后可关闭。

```sh
npm run -s ui -- --cli attach https://example.org/workbench
npm run -s ui -- --cli finish RUN
```

将 `RUN` 替换为接入时返回的 `id`，在结束前执行所需的检查。Chrome 弹窗时核对连接请求。macOS 若限制读取调试入口，工具会尝试弹出文件选择框。只选择 Chrome 的 `DevToolsActivePort` 文件，也可以取消并改用专用浏览器。请勿分享文件或其内容。网络和控制台信号从接入后开始收集。

</details>

### macOS 直接复用 Chrome

在 Chrome 里打开并选中已登录的测试页。把示例网址换成地址栏中的实际网址，然后在编辑器里说：

> 用 UI Explorer 原生模式连接当前 Chrome 的 http://localhost:3000/#/dashboard，深度探索筛选器和表格。自行选择安全的展开入口，查看二级设置、列筛选和分页。不要选值、保存或发布。结束时收起弹窗、恢复滚动位置，给我带标注的 HTML 报告和未测项。

**首次使用**，在 macOS「系统设置 → 隐私与安全性 → 自动化」允许调用方控制 Google Chrome，并在 Chrome「视图 → 开发者」允许来自 Apple 事件的 JavaScript。只授权可信的调用方，用完可关闭。无需开启远程调试。原生模式要求完整 URL 和原标签页 ID 一致，网址不能带查询参数。支持简单的 `#/route`。

**截图**需要 macOS 14+、Swift 命令行工具和录屏权限。保持目标标签页选中，使用默认缩放，关闭侧栏和停靠的开发者工具。工具仅保存目标网页区域。若返回 `screenshotWarning`，仍可查看控件列表，视觉结果需补图确认。

**点击范围**限于原生深度模式下标记「可展开」的部分按钮、页签和折叠项。点击前会重新检查控件引用、遮挡和禁用状态，点击后再次观察页面。原生模式使用 DOM 点击和模拟悬停，部分依赖真实鼠标或 CSS `:hover` 的交互可能无响应。它无法拦截网络请求，也无法判断自定义控件是否自动保存。遇到风险不明的入口请跳过。原生模式不支持输入、iframe、接口诊断或录像。

<details>
<summary>手动检查候选、点击和局部滚动</summary>

在仓库根目录逐条执行。第一条命令返回的 `id` 对应 `RUN`。每次操作后查看 `explore.next`，也可以用 `plan RUN` 查看完整候选列表。只选已确认安全的入口。

```sh
npm run -s ui -- --cli attach 'http://localhost:3000/#/dashboard' --native
npm run -s ui -- --cli plan RUN
# REF 换成当前「可展开」控件的引用
npm run -s ui -- --cli click RUN REF
# 面板出现后，找到面板内的 scrollbox，用它的最新引用替换 BOX
npm run -s ui -- --cli pan RUN BOX 400
# 用最新引用向上滚动，按实际滚动距离恢复
npm run -s ui -- --cli pan RUN BOX -400
npm run -s ui -- --cli list RUN
# 核对最新引用后，用同一入口收起面板
npm run -s ui -- --cli click RUN NEW_REF
npm run -s ui -- --cli finish RUN
```

控件引用会随页面变化。操作失败时先运行 `npm run -s ui -- --cli scan RUN`，检查上次操作是否已经生效，再决定下一步。结束前可用 [`checked`、`skip`、`issue` 和 `note`](../.agents/skills/ui-explorer/references/commands.md) 记录核验结果、跳过原因和问题。报告与截图可能包含业务信息，请留在本地。

</details>

## 从页面异常追到请求和样式

> 用 UI Explorer 检查本地模拟页面的详情抽屉。对比桌面和 390px 窄屏，定位裁切对应的 CSS。先在正常网络下点击更新，再分别模拟慢速 3G 和请求中断，每轮恢复网络。报告附上接口状态、页面提示和复现步骤。

日常探索会自动检查下列信号。网络模拟需要明确提出。定向模拟还可用于已授权接入的页面。

| 检查内容 | 报告里能看到什么 |
| --- | --- |
| CSS 溯源 | 裁切、遮挡、弹窗越界的尺寸和匹配样式。例如 `style.css:482` 指向浏览器加载的样式，打包后可能与源文件行号不同。 |
| 接口与反馈 | 请求失败后新出现的成功提示，或未检测到错误提示。按步骤列出请求编号、状态、耗时和可用的首字节时间。 |
| 重复和无效请求 | 同一步骤内相同 GET/HEAD 地址或相同地址和请求体的 POST 重复出现，或接口路径、参数出现 `undefined` 等可疑值。需排除合法重试和轮询。 |
| 状态识别 | 比较整页文本指纹，单独提取状态提示。相同操作再次失败时仍记录本次异常。 |

### 接口速度排名

> 用 UI Explorer 测试这个报表，按平均耗时列出所有接口的速度排名，标出慢查询、重复请求和业务报错。

CDP 模式默认采集。HTML 和 Markdown 报告的「网络与性能」按方法、路径和网络条件分组，列出有效样本数、最快、平均、最慢耗时及最慢步骤，按平均耗时从慢到快排列。默认 ≥1 秒为慢请求。计时仅采用有耗时的 2xx，排除已识别的业务失败和疑似异常。失败、拦截和未完成的请求单列。HTML 可切换到请求瀑布图，完整数据见 `summary.json` 的 `performance`。

专用浏览器直接打开页面会采集首屏加载。接入已有标签页只采集后续请求，手动登录从登录后第一次扫描开始。原生模式无网络诊断。操作耗时包含轮询和等待稳定的时间，不能直接认定为前端渲染耗时。

工具检查小型同源 JSON 的顶层 `success` 和 `code`。明确使用 CLI 时可用 `--network-config FILE` 指定慢查询阈值、成功码及经授权的只读 POST 精确路径。工具不会按名称自动放行查询。[配置示例与采集边界](../.agents/skills/ui-explorer/references/commands.md#性能与接口配置)

**只读查询与定向模拟**　MCP 在 `ui_open` 和 `ui_attach` 支持 `readOnlyPostPaths`，仅用于已授权的同源只读 POST。临时窗口或启动时声明 `simulationTargets` 的深度 CDP 接入都可以通过 `ui_network` 模拟 `timeout`、`http` 和 `mock`，命中记录单独展示。详见[接口测试指南与演示检查表](network-testing.md)。

**普通模式网络模拟**还支持 Slow 3G、离线和指定接口中断。只在获准的临时测试环境使用。下面的命令在普通临时会话（MCP 传 `deep: false, temporary: true`，CLI 用 `open URL --standard --temporary`）的主页面执行，将 `RUN` 替换为运行编号。每次开启模拟后执行相同操作并查看反馈，再恢复网络。指定路径匹配同源各查询参数和请求方法。

```sh
npm run -s ui -- --cli network RUN slow
# 执行只读操作并复查
npm run -s ui -- --cli network RUN reset
npm run -s ui -- --cli network RUN abort /api/tracking
# 重试相同操作并复查
npm run -s ui -- --cli network RUN reset
```

整页离线可将 `slow` 换成 `offline`。模拟条件会写入报告。相关请求和提示按观察时间关联，短暂提示、延迟响应和后台请求需要人工复核。更多细节见[命令手册](../.agents/skills/ui-explorer/references/commands.md)。

## 按问题回放

打开本地 `report.html`，在顶部切换五个主标签页。窄屏可左右滑动标签栏。键盘聚焦标签时，按左右方向键切换，Home 和 End 跳至首尾。刷新后保留当前标签或定位到的步骤。

| 标签 | 内容 |
| --- | --- |
| 测试概览 | 问题优先级、接口耗时分布和重点问题。按优先级筛选，点击标题进入详情。 |
| 布局展示 | 按视口对照布局与样式差异、遮挡和裁切，点击步骤号复核截图。 |
| 功能与交互 | 复查操作响应、页面反馈和超时。只有明确业务预期和验证证据才登记功能问题，不能仅凭页面变化判断筛选生效。 |
| 网络与性能 | 切换性能概览、接口排名、异常请求、重复请求、运行时异常和请求瀑布图。概览中可展开操作耗时，点击排名中的接口查看请求明细。 |
| 探索轨迹 | 查看截图、探索路径、已核验和跳过的入口、其他问题、备注与完整操作记录。 |

主标签旁的数字只统计已确认问题。网络二级标签分别显示接口数、异常请求数、重复候选数或运行时信号条数。每张问题卡片包含复现路径、预期与实际表现。展开「查看对应的原始步骤」可核对操作。

「运行时异常」单独展示待核查的控制台报错、未捕获异常和资源加载失败。新采集的日志按类型、脱敏摘要和可用的脚本位置合并。点击步骤或请求编号查看证据。同一步骤的报错与失败请求可能无关。旧报告数据无法补回未保存的错误详情。

| 想做什么 | 操作 |
| --- | --- |
| 查看截图 | 点击缩略图，在当前页面打开预览。按操作顺序浏览本次验收的全部截图，同一步只显示一次。 |
| 切换或关闭 | 点击画面两侧居中的箭头、按 `←` / `→`、鼠标拖动或左右滑动。按 `Esc` 或点右上角 × 关闭。 |
| 播放录像 | 展开问题卡片的「播放复现录像」，点击播放。 |
| 回到分类导航 | 向下滚动后，点击窗口右下角的「↑ 返回顶部」。窄屏只显示 ↑。 |

### 截图与录像如何对应

首屏、新异常和交互后会自动截图。相同尺寸、内容完全相同的 PNG 只保存一份，重复画面不占新额度。普通模式默认最多保存 15 张。深度模式在额度内自动保存前 20 张，之后可用 `shot RUN` 主动取证，默认总计最多 40 张。权限不足或超出额度时，报告会标明缺图原因。

MCP 会把本步生成的截图直接发给当前 Agent，包括点击、悬停、滚动和调整窗口后的画面。请只在允许将页面内容提供给 Agent 的环境中使用。每张图片上限为 4 MiB，超出时返回 `screenshotWarning`，原图仍保存在本地报告中。返回结果保留原有的 `shot` 文件路径。若 `imageAttached` 为 `true`，请直接查看同一次返回的 `content` 中的 `image`，无需再读取该路径。CLI 的截图路径和本地报告保持不变。

操作记录保留每一步，重复画面会注明复用了哪一步的截图。登记问题时仍引用实际操作的步骤号。回放会合并相邻重复画面，保留带标注的步骤。合并后至少有两帧时，问题卡片会出现「截图回放」，原生 Chrome 和 CDP 接入也能使用。红绿框同时出现在局部放大图和回放里。

用 `issue` 登记标注时，`regions` 里的 `step` 必须在问题的 `steps` 中。坐标和尺寸以该步骤截图的 CSS 像素为准。下面的红框标出异常，绿框标出正常对照，请按实际截图调整。

```json
[
  {"step":1,"x":40,"y":80,"width":200,"height":40,"caption":"分页被裁切"},
  {"step":1,"x":40,"y":380,"width":200,"height":40,"caption":"另一张表的分页完整","reference":true}
]
```

录制模式保留操作过程。合成时每步有截图就用该 PNG 生成 1.5 秒的停帧，共用同一组标注。动作过程中不跟踪移动元素。视频经过缩放和压缩，`summary.json` 的 `issues[].keyframes` 记录步骤号及停帧起止秒数。缺少编码器时仍使用临时浏览器，降级为截图回放。

### 如何生成复现录像

**录像默认关闭。** 开始前告诉 Agent「开启复现录像」，只录制获准且仅含模拟数据的页面。录像可能包含输入内容。录制和编码在本机完成，视频不会发给模型。

1. 用 `open URL --record` 启动临时浏览器。不能与 `--visible` 或 `attach` 合用。工具会在 PATH 和 Playwright 缓存中查找 FFmpeg，也可用 `UI_EXPLORER_FFMPEG` 指定可执行文件。
2. 用 [`issue` 命令](../.agents/skills/ui-explorer/references/commands.md) 登记问题，引用点击、输入、悬停、滚动、调整视口或按 Esc 等操作。只引用打开页面、`scan` 或 `shot` 的步骤不会生成视频。
3. 执行 `finish`，按问题合成无声 WebM，跳过操作间的等待并清理临时帧。中途停止也要执行这一步。

## 报告与排查

报告保存在 **UI Explorer 仓库** 的 `.ui-explorer/runs/<运行 ID>/` 下。打开 `report.html` 查看截图和步骤，也可以读取 `report.md`、`summary.json` 和 `actions.jsonl`。若需分享，先检查并脱敏报告、截图和录像，只打包报告及其引用的 PNG、WebM，保持相对路径。请勿发送 `session.json` 或整个运行目录。

| 遇到的问题                | 处理方法                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 看不到「播放复现录像」 | 检查「探索轨迹」中验收记录的编码提示、是否开启 `--record`，以及问题是否引用了录制步骤。旧报告可用 [`review`](../.agents/skills/ui-explorer/references/commands.md) 重新分类，未录制的操作需要重新跑。 |
| 找不到 Skill              | 新建对话或重启编辑器。仍未发现时，在仓库根目录运行 `pwd`，把真实路径发给 Agent，要求它读取 `<仓库绝对路径>/.agents/skills/ui-explorer/SKILL.md` 并照此执行。 |
| 链接冲突或失效            | 用 `ls -ld ~/.agents/skills/ui-explorer` 检查指向。反重力 IDE 对应 `~/.gemini/config/skills/ui-explorer`。指向正确即可使用，勿覆盖其他安装。                 |
| `doctor` 有一项为 `false` | 在仓库根目录重新执行 `npm ci`。若缺少的是 Chrome，检查安装位置，按需在 Agent 的运行环境中设置 `CHROME_PATH` 指向浏览器可执行文件。        |
| 在别的项目里运行失败      | 检查 Agent 能否读取 UI Explorer 仓库、写入其 `.ui-explorer/` 目录、启动 Chrome 并访问测试地址。                                                              |
| 提示专用 Chrome 正在使用 | 等当前运行结束，或用 `--temporary` 另开一次隔离测试。不要删除正在使用的浏览器目录。 |
| macOS 提示找不到用于储存 Chrome 的钥匙串 | 先取消，检查编辑器或测试脚本是否把 `HOME` 指向了临时目录。要隔离探索配置，可以单独设置 `UI_EXPLORER_LIMITS_FILE` 指向测试用的 JSON 文件，保留正常的 `HOME`。请勿为运行测试重置系统钥匙串，参见 [Apple 说明](https://support.apple.com/zh-cn/guide/keychain-access/kyca2429/mac)。 |
| 只能看到外层菜单 | 等看板加载后重新 `scan`，核对 `frames` 中的可见性和来源，再进入获准检查的框架。 |
| 测试中途被打断 | 恢复 MCP 连接后用原 RUN 调用 `ui_status`。若 `closed: true`，直接查看报告。若 `needsRescan: true`，先用 `ui_scan` 核对页面，再根据最新控件继续。不要重放结果不确定的点击或提交。 |
| 浏览器已断开或无法复查 | 用 `ui_finish` 保存已有证据。`ending.code` 为 `interrupted` 时仅交付阶段性报告，查看 `ending.reason` 了解遗漏内容或清理警告。不会自动重新连接浏览器。 |
| 提示会话正忙 | 同一服务按 RUN 排队。其他进程占用时最多等待 5 秒，随后可再查 `ui_status`。只有确认持锁进程已退出才自动回收，无法确认时保留锁。不要手动删锁。 |

每一步都会保存进度。进程异常退出后，下一次访问原 RUN 时才会检测残留锁，恢复到最后一次保存的状态，原有时间和步数上限仍然生效。运行目录的 `session-events.jsonl` 记录异常时间、进程号、操作名、错误类型和回收事件，不记录工具参数。进程被强制终止时可能无法获知具体退出原因。

## 使用边界

- 仅用于获准的本地或测试环境，使用合成数据。不要在生产系统运行。工具会拦截部分高风险操作，但无法防止页面自动保存或发起请求。
- 可检查横向溢出、文字裁切、控件遮挡、弹窗越界和坏图。深度模式还会检查分页控件是否被外层容器裁切。遇到提示时，对比相邻卡片的页码和每页条数，滚动后复查。Canvas 图表依赖截图判断，窄屏模拟不能替代真机验证。
- 支持单标签页中的常用控件和指定来源的同域、跨域 iframe。暂不支持旋转或缩放的框架、复杂拖拽或像素基准对比。普通模式默认 60 次观察、15 张截图、10 分钟。深度模式默认 120 次观察、40 张截图、25 分钟。达到观察或时间上限仍需执行 `finish` 清理。
- 可为单次测试或所有新会话[设置探索上限](#怎么调整探索上限)。MCP 启动参数支持 maxSteps、maxScreenshots、maxMinutes，显式 CLI 示例为 `npm run -s ui -- --cli open http://localhost:3000/ --max-steps 300 --max-screenshots 100 --max-minutes 60`。attach 同样支持。深度测试复查稳定且所有已发现的可探索分支都处理后会提示提前结束。报告记录实际上限及结束原因。

更多操作见 [命令手册](../.agents/skills/ui-explorer/references/commands.md)。开发验证可运行 `npm run check`、`npm test` 和 `npm run e2e`，其中 `e2e` 会实际启动 Chrome。
