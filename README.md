# UI Explorer

在 Cursor、Antigravity（反重力）或 Codex 里发一句话，让 Agent 打开测试页面，自己决定下一步点哪里，最后给出复现步骤和截图。

> 用 UI Explorer 检查 http://localhost:15002 的筛选器。试试展开、选择、清空和重新打开，再缩到 390px 宽，看看有没有文字被截断或按钮被挡住。只做可逆操作，不改代码，给我 HTML 报告。

Agent 使用编辑器当前的模型和额度，无需单独的 API Key 或 MCP 配置。Browser Use CLI 和 Chrome DevTools CLI 共用一个专用 Chrome，跨域 iframe 由 Playwright 通过 CDP 操作。

**默认保留专用浏览器的登录状态。** 首次访问需要登录的测试站点时，在专用窗口里完成认证。后续验收可以复用仍有效的登录状态，无需开启日常 Chrome 的远程调试。

[安装](#一条命令安装) · [升级](#升级已有安装) · [本地试跑](#第一次验收) · [登录与跨域看板](#验收需要登录的工作台) · [报告与排查](#报告与排查)

## 一条命令安装

准备好 Git、[Node.js](https://nodejs.org/)（22.18+，含 npm）、[uv](https://docs.astral.sh/uv/getting-started/installation/) 和 [Google Chrome](https://www.google.com/chrome/)。在终端执行以下命令，无需 sudo。已在 macOS 验证，Linux 支持常见安装路径，暂不支持原生 Windows。

```sh
curl -fsSL https://raw.githubusercontent.com/chenluily0451/ui-explorer/refs/heads/main/install.mjs | node --input-type=module -
```

命令会执行 [安装脚本](install.mjs)。它会检查 PATH 和常用应用目录，识别已安装的编辑器，下载一份仓库，安装项目依赖。Chrome 和两个 CLI 检查通过后才会创建全局软链接。看到「安装完成」后，新建 Agent 对话，直接试试上面的提示词。

- **先预览**。在命令末尾的 `-` 后加空格和 `--dry-run`，只查看目标编辑器、仓库和链接，不写入文件。
- **手动选择**。自定义安装路径未被识别时，在命令末尾的 `-` 后追加 `cursor`、`codex` 或 `antigravity`，可用空格分隔多个。Cursor 和 Codex 共用目录，选其中一个，两者都可发现。
- **已有仓库**。在仓库根目录运行 `node install.mjs` 即可。远程命令优先复用已有全局链接指向的原仓库，默认下载到 `~/.local/share/ui-explorer`。请保留整个仓库。
- **新增编辑器**。重新执行安装命令即可补齐链接。脚本不自动拉取更新，不覆盖同名文件、其他目录或失效链接。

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
npm run setup
npm run -s ui -- doctor
```

`npm run setup` 用 uv 创建 Python 3.12 虚拟环境并安装 Browser Use。确认 `chrome`、`bu`、`dt`、`frames` 四项都显示 `"installed": true`。只想试用时，直接在编辑器中打开这个仓库并让 Agent 读取 [SKILL.md](.agents/skills/ui-explorer/SKILL.md)。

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

安装脚本会复用已有仓库，不会自动拉取新版本。在安装时打印的 **UI Explorer 仓库目录**中执行以下命令。默认目录为 `~/.local/share/ui-explorer`，自行克隆的用户请进入自己的仓库。

```sh
git pull --ff-only
npm ci
npm run setup
npm run -s ui -- doctor
```

看到 `chrome`、`bu`、`dt`、`frames` 四项均为 `"installed": true` 后，新建 Agent 对话即可。原有全局链接继续生效。跨域 iframe 依赖 `playwright-core`，升级时请保留 `npm ci` 这一步。

## 第一次验收

在 UI Explorer 仓库根目录任选一种方式试跑。

| 想验证什么 | 运行命令 | 接下来怎么做 |
| --- | --- | --- |
| 安装和截图是否正常 | `npm run demo` | 按固定步骤检查六类预设信号，打开终端输出的 `report.html`。此演示不调用模型，503 和控制台报错是预设的。 |
| Agent 能否自主探索 | `npm run playground` | 把终端打印的提示词发给 Agent，检查布局和筛选。端口随机分配。 |
| 在完整页面上盲测 | `npm run lab` | 把终端提示词发给 Agent，要求只通过浏览器检查运单管理，不读源码和答案。拿到报告后再查看[盲测对照表](tests/lab/answers.md)。 |

后两种方式需要保持终端运行。测试完成后按 `Ctrl+C` 停止本地服务。

### 验收自己的改动

打开业务项目，启动本地服务，把下面的地址替换为实际测试页面。让 Agent 留在业务项目目录，这样它才能读取当前项目的 Git 差异。

> 使用 UI Explorer 验收本次 Git 改动，包括已暂存和未暂存的内容。打开 http://localhost:15002 进入测试页面。先找出受影响的功能，再自主探索主流程和一个边界场景。对比桌面和窄屏布局，检查弹窗、控制台和失败请求。不要保存、删除、提交数据或修改代码。列出已确认问题、疑似问题和未覆盖项，附复现步骤、截图和报告路径。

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

在日常 Chrome 打开 `chrome://inspect/#remote-debugging` 并允许远程调试。只保留一个匹配目标来源和路径的标签页，命令中省略查询参数和片段。调试权限覆盖整个浏览器，仅在可信环境中开启，完成后可关闭。

```sh
npm run -s ui -- attach https://example.org/workbench
npm run -s ui -- finish RUN
```

将 `RUN` 替换为接入时返回的 `id`，在结束前执行所需的检查。Chrome 弹窗时核对连接请求。macOS 若限制读取调试入口，工具会尝试弹出文件选择框。只选择 Chrome 的 `DevToolsActivePort` 文件，也可以取消并改用专用浏览器。请勿分享文件或其内容。网络和控制台信号从接入后开始收集。

</details>

## 按问题回放

> 使用 UI Explorer 检查我的本地模拟页面，开启问题录像。按问题分类，给出中文复现步骤、预期和实际结果，附截图和录像。

报告按功能逻辑、接口异常、布局显示、交互体验等类别组织。先看每条问题的中文操作路径、预期和实际结果，再展开原始步骤或已录制的视频。相同告警只在首次出现的步骤标记。未确认的信号单独列出。

录像默认关闭。明确要求时，Agent 用 `open URL --record` 录制隔离标签页，在 `finish` 时把每个已登记问题的相关操作合成无声 WebM，跳过步骤之间的等待。截图预算保持不变。录制和编码在本机完成，不将视频发给模型。需要支持 libvpx 的 FFmpeg，按需设置 `UI_EXPLORER_FFMPEG` 为可执行文件路径。默认会查找 PATH 和 Playwright 缓存。

只录制已授权且只含模拟数据的页面。视频可能包含输入内容，不能与手动登录模式 `--visible` 一起使用。异常中断时运行 `finish` 清理临时帧。旧报告可用 [review 命令](.agents/skills/ui-explorer/references/commands.md) 重新分类，无法还原当时未录制的画面。

## 报告与排查

报告保存在 **UI Explorer 仓库** 的 `.ui-explorer/runs/<运行 ID>/` 下。打开 `report.html` 查看截图和步骤，也可以读取 `report.md`、`summary.json` 和 `actions.jsonl`。若需分享，先检查并脱敏报告、截图和录像，只打包报告及其引用的 PNG、WebM，保持相对路径。请勿发送 `session.json` 或整个运行目录。

| 遇到的问题                | 处理方法                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 找不到 Skill              | 新建对话或重启编辑器。仍未发现时，在仓库根目录运行 `pwd`，把真实路径发给 Agent，要求它读取 `<仓库绝对路径>/.agents/skills/ui-explorer/SKILL.md` 并照此执行。 |
| 链接冲突或失效            | 用 `ls -ld ~/.agents/skills/ui-explorer` 检查指向。反重力 IDE 对应 `~/.gemini/config/skills/ui-explorer`。指向正确即可使用，勿覆盖其他安装。                 |
| `doctor` 有一项为 `false` | 在仓库根目录重新执行 `npm ci` 和 `npm run setup`。若缺少的是 Chrome，检查安装位置，按需在 Agent 的运行环境中设置 `CHROME_PATH` 指向浏览器可执行文件。        |
| 在别的项目里运行失败      | 检查 Agent 能否读取 UI Explorer 仓库、写入其 `.ui-explorer/` 目录、启动 Chrome 并访问测试地址。                                                              |
| 提示专用 Chrome 正在使用 | 等当前运行结束，或用 `--temporary` 另开一次隔离测试。不要删除正在使用的浏览器目录。 |
| 只能看到外层菜单 | 等看板加载后重新 `scan`，核对 `frames` 中的可见性和来源，再进入获准检查的框架。 |
| 测试中途被打断            | 在仓库根目录运行 `npm run -s ui -- finish RUN_ID`，把 `RUN_ID` 替换为实际目录名，结束该次运行并生成报告。                                                  |

## 使用边界

- 仅用于获准的本地或测试环境，使用合成数据。不要在生产系统运行。工具会拦截部分高风险操作，但无法防止页面自动保存或发起请求。
- 可检查横向溢出、文字裁切、控件遮挡、弹窗越界、坏图及控制台和 HTTP 错误。检测结果需要复核。Canvas 图表依赖截图判断，窄屏模拟不能替代真机验证。
- 支持单标签页中的常用控件和指定来源的同域、跨域 iframe。暂不支持旋转或缩放的框架、复杂拖拽或像素基准对比。每次运行最多 60 次观察、15 张截图、10 分钟。到达预算后仍需执行 `finish` 清理。

更多操作见 [命令手册](.agents/skills/ui-explorer/references/commands.md)。开发验证可运行 `npm run check`、`npm test` 和 `npm run e2e`，其中 `e2e` 会实际启动 Chrome。
