# UI Explorer

在 Cursor、Antigravity（反重力）或 Codex 里发一句话，让 Agent 打开测试页面，自主探索并生成 HTML 报告。每个已确认问题都有复现步骤，可结合截图、接口状态和 CSS 规则排查，也可以提前开启录像。

> 用 UI Explorer 检查 http://localhost:15002 的筛选器。试试展开、选择、清空和重新打开，再缩到 390px 宽，看看有没有文字被截断或按钮被挡住。只做可逆操作，不改代码，给我 HTML 报告。

Agent 使用编辑器当前的模型和额度，无需单独的 API Key 或 MCP 配置。Playwright 和 Chrome DevTools CLI 共用一个专用 Chrome，跨域 iframe 由 Playwright 通过 CDP 操作。

**默认保留专用浏览器的登录状态。** 首次访问需要登录的测试站点时，在专用窗口里完成认证。后续验收可以复用仍有效的登录状态，无需开启日常 Chrome 的远程调试。

[安装](#一条命令安装) · [升级](#升级已有安装) · [本地试跑](#第一次验收) · [登录与跨域看板](#验收需要登录的工作台) · [接口与样式诊断](#从页面异常追到请求和样式) · [截图与录像](#按问题回放) · [常见问题](#报告与排查)

## 一条命令安装

准备好 Git、[Node.js](https://nodejs.org/)（22.18+，含 npm） 和 [Google Chrome](https://www.google.com/chrome/)。在终端执行以下命令，无需 sudo。已在 macOS 验证，Linux 支持常见安装路径，暂不支持原生 Windows。

```sh
curl -fsSL https://raw.githubusercontent.com/chenluily0451/ui-explorer/refs/heads/main/install.mjs | node --input-type=module -
```

命令会执行 [安装脚本](install.mjs)。它会检查 PATH 和常用应用目录，识别已安装的编辑器，下载一份仓库，安装项目依赖。依赖检查通过后，会创建编辑器的 Skill 链接和全局命令 `~/.local/bin/ui-explorer`。看到「安装完成」后，新建 Agent 对话，直接试试上面的提示词。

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

请使用能在本机执行命令和查看截图的 Agent。编辑器没有发现 Skill 时，可参考下方的「报告与排查」。

<details>
<summary>下载地址不可用时手动安装，或只在仓库内试用</summary>

```sh
git clone https://github.com/chenluily0451/ui-explorer.git "$HOME/ui-explorer"
cd "$HOME/ui-explorer"
# 也可以在这里直接运行 node install.mjs 完成自动安装，跳过下面的手动步骤
npm ci
npm run -s ui -- doctor
```

无需 Python 或 uv。确认 `chrome`、`dt`、`frames` 三项都显示 `"installed": true`。只想试用时，直接在编辑器中打开这个仓库并让 Agent 读取 [SKILL.md](.agents/skills/ui-explorer/SKILL.md)。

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

更新会检查已有链接和仓库来源，快进到官方 `main` 分支，显示前后提交号和最近 10 条变更。依赖清单有变化或工具缺失时才重新安装对应依赖。更新后会检查 Chrome、DevTools 和 Playwright。原来的浏览器配置和本地报告会保留。完成后新建 Agent 对话即可。

- **命令找不到**。如果 `~/.local/bin/ui-explorer` 已存在，将 `export PATH="$HOME/.local/bin:$PATH"` 加入 `~/.zshrc` 或 `~/.bashrc`，重新打开终端。
- **更新停止**。若存在未提交改动、本地独有提交、分支不匹配或链接冲突，请先在提示的目录检查原因。脚本不会强制覆盖本地修改。依赖安装失败时，解决网络或环境问题后重新执行更新即可。
- **只克隆了仓库，没有全局链接**。进入自己的 UI Explorer 仓库，在干净的 `main` 分支执行 `git pull --ff-only && node install.mjs` 完成首次注册。

## 第一次验收

在 UI Explorer 仓库根目录任选一种方式试跑。

| 想验证什么 | 运行命令 | 接下来怎么做 |
| --- | --- | --- |
| 安装和截图是否正常 | `npm run demo` | 按固定步骤检查六类预设信号，打开终端输出的 `report.html`。此演示不调用模型，503 和控制台报错是预设的。 |
| Agent 能否自主探索 | `npm run playground` | 把终端打印的提示词发给 Agent，检查布局和筛选。端口随机分配。 |
| 在完整页面上盲测 | `npm run lab` | 把终端提示词发给 Agent，要求只通过浏览器检查运单管理，不读源码和答案。拿到报告后再查看[盲测对照表](tests/lab/answers.md)。 |

后两种方式需要保持终端运行。测试完成后按 `Ctrl+C` 停止本地服务。

### 试跑运单管理与录像

启动 `npm run lab` 后，可以把下面这段话发给 Agent。如果终端显示的端口不同，替换示例地址即可。录像需要支持 libvpx 的 FFmpeg。

> 用 UI Explorer 验收 http://127.0.0.1:4186/ 的运单管理。页面只有模拟数据，请从开始就开启复现录像。只通过浏览器操作，检查分页、筛选重置、详情和轨迹更新，再用 390px 宽度复查。先测正常网络，再分别模拟慢速 3G、离线和中断 /api/tracking，每次测完恢复网络。把确认的问题逐个登记，附操作步骤、截图和录像，最后给我 HTML 报告。

### 验收自己的改动

打开业务项目，启动本地服务，把下面的地址替换为实际测试页面。让 Agent 留在业务项目目录，这样它才能读取当前项目的 Git 差异。

> 使用 UI Explorer 验收本次 Git 改动，包括已暂存和未暂存的内容。打开 http://localhost:15002 进入测试页面。先找出受影响的功能，再自主探索主流程和一个边界场景。对比桌面和窄屏布局，检查弹窗、控制台和失败请求。不要保存、删除、提交数据或修改代码。列出已确认问题、疑似问题和未覆盖项，附复现步骤、截图和报告路径。

## 深度探索

在 Cursor、Antigravity 或 Codex 中直接说：

> 用 UI Explorer 深度探索这个看板，优先走查组件工具栏、更多菜单和各级配置。检查切换、滚动和弹层遮挡。只读，报告未测分支。

宿主模型依据每步结果选择后续动作。CLI 负责发现控件、记录已访问入口、提供候选和生成报告。只运行 open 不会自动点击。无需维护固定脚本。

如果团队已经在日常 Chrome 的 localhost 配好 Cookie，保留该页面，先在 Chrome 允许本机调试，然后说：

> 用 UI Explorer 深度探索日常 Chrome 里已登录的 http://localhost:3000/#/dashboard，直接接入已有标签页。

手动命令任选一种启动方式。

```sh
npm run -s ui -- attach 'http://localhost:3000/#/dashboard' --deep
# 或者使用专用浏览器
npm run -s ui -- open https://example.org/workbench --deep --visible --manual-login
```

接入模式沿用页面自己的会话，不复制 Cookie。localhost 与 127.0.0.1 请按地址栏原样填写，端口与路径也要一致。可指定简单的 `#/route` 限定标签页，省略查询参数。匹配不到或匹配多个时会停止。需要 Chrome 允许调试和系统允许读取调试入口，详见下方接入说明。

登录完成后执行 `scan RUN`，用 `plan RUN` 看候选和未覆盖项。悬停卡片用 `hover RUN REF`，在抽屉内滚动用 `pan RUN REF 400`。用 `checked RUN KEY '实际观察与步骤号'` 或 `skip RUN KEY '原因'` 标记分支。结束时执行 `finish RUN`。详见[命令手册](.agents/skills/ui-explorer/references/commands.md)。

HTML、Markdown 和 JSON 报告记录已发现的入口和验证证据。探索率按悬停、点击或局部滚动的入口去重，已核验数单列。重复控件及动态名称可能影响统计。工具拦截输入、常见开关和风险操作，无法判断所有自定义控件的副作用。请在授权测试环境使用并避开自动保存操作。

**请求保护** 在接入已有标签页后或专用浏览器首次交互前启用。深度模式会拦截目标页可路由的非 GET、HEAD、OPTIONS 请求，包括只读 POST。报告将这些拦截标为测试限制。运行期间请勿同时操作该标签页。深度模式不支持 network 模拟。保护无法覆盖所有情况，例如服务工作线程、WebSocket、GET 写入、本地存储、其他标签页和断开后的延迟操作。请避开任何可能自动保存的交互。

## 验收需要登录的工作台

把下面的示例地址换成获准测试的地址，直接发给 Agent。使用编辑器时，登录以外的操作由 Agent 执行。

> 用 UI Explorer 检查 https://example.org/workbench 的个人工作台，包括嵌入的 https://dashboard.example.org 看板。用专用 Chrome，登录时等我操作。打开表头筛选，把窗口从 1680px 缩到 1280px，检查浮层和按钮，再按 Esc 重开对比。只做可逆操作，不提交数据。给我按问题分类的 HTML 报告和截图。

1. **首次登录。** 在弹出的专用窗口完成单点登录（SSO），保留原标签页。回到工作台后告诉 Agent「已登录」。无需发送密码、验证码或浏览器文件。
2. **后续验收。** 同一台电脑、同一系统用户的三个编辑器默认共用 `~/.ui-explorer/chrome`。运行结束会关闭专用 Chrome，保留浏览器允许跨重启保存的站点数据。登录过期、仅限会话的 Cookie 或公司要求重新认证时仍需登录。
3. **跨域看板。** 在提示词里说明要检查的嵌入区域和允许访问的来源。Agent 会根据页面列出的 iframe 逐层进入，检查子页面控件并保留整个标签页的截图。

### 选择浏览器模式

| 场景 | 用法 | 状态如何处理 |
| --- | --- | --- |
| 日常验收 | `open URL`，需要登录时追加 `--visible --manual-login` | 默认无头运行，使用专用持久化目录。每份配置同时只运行一个会话。 |
| 长期分开不同项目或账号 | 在启动 Agent 的环境中设置 `UI_EXPLORER_PROFILE=project-a` | 使用独立的 `~/.ui-explorer/project-a`，可与默认配置并行。 |
| 临时账号、干净环境或并行测试 | `open URL --temporary` | 使用新目录，`finish` 后清理。可配合手动登录。 |
| 只接入已经打开的日常 Chrome | 明确要求 Agent 使用 `attach URL` | 需另行允许调试。结束时保留原标签页，禁止录像。 |

专用浏览器目录含登录信息，请勿上传或分享。使用默认模式无需配置 `chrome://inspect`，也无需选择调试文件。

<details>
<summary>手动运行登录和跨域 iframe 检查</summary>

从 UI Explorer 仓库根目录执行。将示例地址换成测试地址，后续命令中的 `RUN` 换成首条命令返回的 `id`。

```sh
npm run -s ui -- open https://example.org/workbench --visible --manual-login
npm run -s ui -- status RUN
```

工具会等候 SSO 自动跳转，最长约 15 秒。若 `waitingForLogin` 仍为 `true`，检查专用窗口，完成必要的登录后再用 `status` 复查。返回 `false` 只表示原标签页已回到目标来源和路径。用 `scan` 确认业务页面和可见的 `frames`。

```sh
npm run -s ui -- scan RUN
```

下面假设获准检查的看板序号为 `0`，来源为 `https://dashboard.example.org`。按实际结果替换两项。来源只包含协议、主机和可选端口。普通页面可跳过 `frame` 操作。

```sh
npm run -s ui -- frame RUN 0 https://dashboard.example.org
npm run -s ui -- list RUN
npm run -s ui -- shot RUN
npm run -s ui -- frame RUN top
npm run -s ui -- finish RUN
```

在子页面中用最新的控件引用操作。返回的 `viewport` 是子页面尺寸，截图和调整窗口大小针对整个标签页。手动运行时用 [`issue` 和 `note`](.agents/skills/ui-explorer/references/commands.md) 在 `finish` 前登记问题与备注。单独截图只会留下操作证据。

</details>

<details>
<summary>可选操作：接入日常 Chrome 中已打开的标签页</summary>

在日常 Chrome 打开 `chrome://inspect/#remote-debugging` 并允许远程调试。只保留一个匹配目标来源和路径的标签页，命令中省略查询参数，可保留简单的 #/route。调试权限覆盖整个浏览器，仅在可信环境中开启，完成后可关闭。

```sh
npm run -s ui -- attach https://example.org/workbench
npm run -s ui -- finish RUN
```

将 `RUN` 替换为接入时返回的 `id`，在结束前执行所需的检查。Chrome 弹窗时核对连接请求。macOS 若限制读取调试入口，工具会尝试弹出文件选择框。只选择 Chrome 的 `DevToolsActivePort` 文件，也可以取消并改用专用浏览器。请勿分享文件或其内容。网络和控制台信号从接入后开始收集。

</details>

## 从页面异常追到请求和样式

> 用 UI Explorer 检查本地模拟页面的详情抽屉。对比桌面和 390px 窄屏，定位裁切对应的 CSS。先在正常网络下点击更新，再分别模拟慢速 3G 和请求中断，每轮恢复网络。报告附上接口状态、页面提示和复现步骤。

日常探索会自动检查下列信号。网络模拟需要明确提出，并在临时浏览器的主页面执行。

| 检查内容 | 报告里能看到什么 |
| --- | --- |
| CSS 溯源 | 裁切、遮挡、弹窗越界的尺寸和匹配样式。例如 `style.css:482` 指向浏览器加载的样式，打包后可能与源文件行号不同。 |
| 接口与反馈 | 请求失败后新出现的成功提示，或未检测到错误提示。按步骤列出请求编号、状态和部分异常堆栈位置。 |
| 重复和无效请求 | 同一观察窗口内相同 GET/HEAD 地址被重复请求，或接口路径、参数出现 `undefined` 等可疑值。需排除合法重试和轮询。 |
| 状态识别 | 比较整页文本指纹，单独提取状态提示。相同操作再次失败时仍记录本次异常。 |

**网络模拟**支持 Slow 3G、离线和指定接口中断。只在获准的临时测试环境使用。下面的命令在已用 `open URL --temporary` 打开的主页面执行，将 `RUN` 替换为运行编号。每次开启模拟后执行相同操作并查看反馈，再恢复网络。指定路径匹配同源各查询参数和请求方法。

```sh
npm run -s ui -- network RUN slow
# 执行只读操作并复查
npm run -s ui -- network RUN reset
npm run -s ui -- network RUN abort /api/tracking
# 重试相同操作并复查
npm run -s ui -- network RUN reset
```

整页离线可将 `slow` 换成 `offline`。模拟条件会写入报告。相关请求和提示按观察时间关联，短暂提示、延迟响应和后台请求需要人工复核。更多细节见[命令手册](.agents/skills/ui-explorer/references/commands.md)。

## 按问题回放

打开 `report.html`，从顶部分类跳到具体问题。每张问题卡片都有复现路径、预期和实际表现。展开「查看对应的原始步骤」可核对操作。相同信号在概览中只出现一次，完整操作记录保留每次异常。

| 想做什么 | 操作 |
| --- | --- |
| 查看截图 | 点击缩略图，在当前页面打开预览。按操作顺序浏览本次验收的全部截图，同一步只显示一次。 |
| 切换或关闭 | 点击画面两侧居中的箭头、按 `←` / `→`、鼠标拖动或左右滑动。按 `Esc` 或点右上角 × 关闭。 |
| 播放录像 | 展开问题卡片的「播放复现录像」，点击播放，也可选择「保存 WebM 录像」。 |
| 回到分类导航 | 向下滚动后，点击窗口右下角的「↑ 返回顶部」。窄屏只显示 ↑。 |

### 截图与录像如何对应

在截图额度内，首屏、新异常和每次交互后自动保存 PNG。上一张截图可作为操作前的参照。普通模式上限 15 张，深度模式前 20 张自动采集；20 张后可用 `shot` 主动取证，最多 40 张。权限不足或超出额度时，报告标明缺图原因。

每个问题引用自己的步骤。至少有两张截图时，可以播放「截图回放」，在原生 Chrome 和 CDP 接入模式下也能使用。登记的红绿框会同时显示在局部放大图和截图回放里。原始 PNG 保持不变。

录制模式保留操作过程。合成时每步有截图就用该 PNG 生成 1.5 秒的停帧，共用同一组标注。动作过程中不跟踪移动元素。视频经过缩放和压缩，`summary.json` 的 `issues[].keyframes` 记录步骤号及停帧起止秒数。缺少编码器时仍使用临时浏览器，降级为截图回放。

### 如何生成复现录像

**录像默认关闭。** 开始前告诉 Agent「开启复现录像」，只录制获准且仅含模拟数据的页面。录像可能包含输入内容。录制和编码在本机完成，视频不会发给模型。

1. 用 `open URL --record` 启动临时浏览器。不能与 `--visible` 或 `attach` 合用。工具会在 PATH 和 Playwright 缓存中查找 FFmpeg，也可用 `UI_EXPLORER_FFMPEG` 指定可执行文件。
2. 用 [`issue` 命令](.agents/skills/ui-explorer/references/commands.md) 登记问题，引用点击、输入、悬停、滚动、调整视口或按 Esc 等操作。只引用打开页面、`scan` 或 `shot` 的步骤不会生成视频。
3. 执行 `finish`，按问题合成无声 WebM，跳过操作间的等待并清理临时帧。中途停止也要执行这一步。

## 报告与排查

报告保存在 **UI Explorer 仓库** 的 `.ui-explorer/runs/<运行 ID>/` 下。打开 `report.html` 查看截图和步骤，也可以读取 `report.md`、`summary.json` 和 `actions.jsonl`。若需分享，先检查并脱敏报告、截图和录像，只打包报告及其引用的 PNG、WebM，保持相对路径。请勿发送 `session.json` 或整个运行目录。

| 遇到的问题                | 处理方法                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 看不到「播放复现录像」 | 先看报告顶部的录像数量。若为 0，检查「验收记录」中的编码提示、是否开启 `--record`，以及问题是否引用了录制步骤。旧报告可用 [`review`](.agents/skills/ui-explorer/references/commands.md) 重新分类，未录制的操作需要重新跑。 |
| 找不到 Skill              | 新建对话或重启编辑器。仍未发现时，在仓库根目录运行 `pwd`，把真实路径发给 Agent，要求它读取 `<仓库绝对路径>/.agents/skills/ui-explorer/SKILL.md` 并照此执行。 |
| 链接冲突或失效            | 用 `ls -ld ~/.agents/skills/ui-explorer` 检查指向。反重力 IDE 对应 `~/.gemini/config/skills/ui-explorer`。指向正确即可使用，勿覆盖其他安装。                 |
| `doctor` 有一项为 `false` | 在仓库根目录重新执行 `npm ci`。若缺少的是 Chrome，检查安装位置，按需在 Agent 的运行环境中设置 `CHROME_PATH` 指向浏览器可执行文件。        |
| 在别的项目里运行失败      | 检查 Agent 能否读取 UI Explorer 仓库、写入其 `.ui-explorer/` 目录、启动 Chrome 并访问测试地址。                                                              |
| 提示专用 Chrome 正在使用 | 等当前运行结束，或用 `--temporary` 另开一次隔离测试。不要删除正在使用的浏览器目录。 |
| 只能看到外层菜单 | 等看板加载后重新 `scan`，核对 `frames` 中的可见性和来源，再进入获准检查的框架。 |
| 测试中途被打断            | 在仓库根目录运行 `npm run -s ui -- finish RUN_ID`，把 `RUN_ID` 替换为实际目录名，结束该次运行并生成报告。                                                  |

## 使用边界

- 仅用于获准的本地或测试环境，使用合成数据。不要在生产系统运行。工具会拦截部分高风险操作，但无法防止页面自动保存或发起请求。
- 可检查横向溢出、文字裁切、控件遮挡、弹窗越界、坏图及控制台和 HTTP 错误。检测结果需要复核。Canvas 图表依赖截图判断，窄屏模拟不能替代真机验证。
- 支持单标签页中的常用控件和指定来源的同域、跨域 iframe。暂不支持旋转或缩放的框架、复杂拖拽或像素基准对比。普通模式最多 60 次观察、15 张截图、10 分钟。深度模式最多 120 次观察、40 张截图、25 分钟。到达预算后仍需执行 `finish` 清理。

更多操作见 [命令手册](.agents/skills/ui-explorer/references/commands.md)。开发验证可运行 `npm run check`、`npm test` 和 `npm run e2e`，其中 `e2e` 会实际启动 Chrome。

### macOS 直接复用 Chrome

在日常 Google Chrome 里保留一个已登录的目标标签页。示例在仓库根目录运行。

```bash
npm run -s ui -- attach 'http://localhost:5002/#/project/239/dashboards/2888' --native --deep
npm run -s ui -- plan RUN
npm run -s ui -- scan RUN
npm run -s ui -- finish RUN
```

用首行返回的 id 替换 RUN。无需开启远程调试或复制 Cookie。系统需要允许调用方自动化 Chrome，Chrome 需要允许 Apple 事件执行 JavaScript。只对可信调用方开放此权限，用完可关闭。完整 URL 和标签页 ID 必须匹配，不能带查询参数。

支持主文档扫描、scroll、pan 和模拟 hover。模拟事件无法触发所有 CSS 悬停效果。原生模式没有网络拦截、点击、输入、录像、iframe 或接口诊断。需要观察配置时可以手动展开后 scan。需要受保护的自动点击时用常规 attach --deep。报告保存在本机，可能含页面文字，请勿公开。


原生截图需要 macOS 14+、Swift 命令行工具及录屏权限。请保持目标标签在所属窗口内选中，默认缩放，关闭侧栏和停靠的开发者工具。仅保存目标网页区域，截图失败会提示 screenshotWarning，仍可扫描。首屏、交互后、出现新信号及手动 shot 时按额度生成截图。

issue 可附加 regions 数组，以截图所在步骤的视口 CSS 像素为准。例如 `[{"step":1,"x":40,"y":80,"width":200,"height":40,"caption":"分页被裁切"}]`。step 必须在 steps 中。正常对照项加 `"reference":true`。报告中同时展示局部放大图和可点击的原图。
