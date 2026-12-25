# UI Explorer

在 Cursor、Antigravity（反重力）或 Codex 里发一句话，让 Agent 打开测试页面，自己决定下一步点哪里，最后给出复现步骤和截图。

> 用 UI Explorer 检查 http://localhost:15002 的筛选器。试试展开、选择、清空和重新打开，再缩到 390px 宽，看看有没有文字被截断或按钮被挡住。只做可逆操作，不改代码，给我 HTML 报告。

使用编辑器当前的模型和额度，无需额外的 API Key，也不用配置 MCP。Browser Use CLI 负责操作页面，Chrome DevTools CLI 在同一个临时 Chrome 标签页里检查布局、收集报错和截图。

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

`npm run setup` 用 uv 创建 Python 3.12 虚拟环境并安装 Browser Use。确认 `chrome`、`bu`、`dt` 三项都显示 `"installed": true`。只想试用时，直接在编辑器中打开这个仓库并让 Agent 读取 [SKILL.md](.agents/skills/ui-explorer/SKILL.md)。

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

## 第一次验收

下方命令在安装器打印的仓库目录执行。想先看报告，可以运行 `npm run demo`。它会启动本地示例页，按固定步骤验证六类预设问题，最后打印 `report.html` 路径。示例中的 HTTP 503 和控制台报错是故意设置的。这一步不消耗模型额度。

### 在练习页上试用

在 UI Explorer 仓库根目录运行以下命令，保持终端运行。

```sh
npm run playground
```

把终端打印的整句提示词贴到编辑器的 Agent 对话框。端口每次随机分配，请使用这次输出的地址。Agent 会根据页面反馈自行探索。收到报告后，回到终端按 `Ctrl+C` 关闭练习页。

### 验收自己的改动

打开业务项目，启动本地服务，把下面的地址替换为实际测试页面。让 Agent 留在业务项目目录，这样它才能读取当前项目的 Git 差异。

> 使用 UI Explorer 验收本次 Git 改动，包括已暂存和未暂存的内容。打开 http://localhost:15002 进入测试页面。先找出受影响的功能，再自主探索主流程和一个边界场景。对比桌面和窄屏布局，检查弹窗、控制台和失败请求。不要保存、删除、提交数据或修改代码。列出已确认问题、疑似问题和未覆盖项，附复现步骤、截图和报告路径。

**需要登录时**，请让 Agent 用 `open URL --visible` 打开独立 Chrome 窗口，等你手动登录后再继续。临时窗口不共享常用浏览器的登录态。当前版本不支持跨域 SSO。

## 报告与排查

报告保存在 **UI Explorer 仓库** 的 `.ui-explorer/runs/<运行 ID>/` 下。打开 `report.html` 查看截图和步骤，也可以读取 `report.md`、`summary.json` 和 `actions.jsonl`。分享前先脱敏，并把引用的 PNG 和报告放在同一目录。

| 遇到的问题                | 处理方法                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 找不到 Skill              | 新建对话或重启编辑器。仍未发现时，在仓库根目录运行 `pwd`，把真实路径发给 Agent，要求它读取 `<仓库绝对路径>/.agents/skills/ui-explorer/SKILL.md` 并照此执行。 |
| 链接冲突或失效            | 用 `ls -ld ~/.agents/skills/ui-explorer` 检查指向。反重力 IDE 对应 `~/.gemini/config/skills/ui-explorer`。指向正确即可使用，勿覆盖其他安装。                 |
| `doctor` 有一项为 `false` | 在仓库根目录重新执行 `npm ci` 和 `npm run setup`。若缺少的是 Chrome，检查安装位置，按需在 Agent 的运行环境中设置 `CHROME_PATH` 指向浏览器可执行文件。        |
| 在别的项目里运行失败      | 检查 Agent 能否读取 UI Explorer 仓库、写入其 `.ui-explorer/` 目录、启动 Chrome 并访问测试地址。                                                              |
| 测试中途被打断            | 在仓库根目录运行 `npm run -s ui -- finish RUN_ID`，把 `RUN_ID` 替换为实际目录名，关闭临时浏览器并生成报告。                                                  |

## 使用边界

- 仅用于获准的本地或测试环境，使用合成数据。不要在生产系统运行。工具会拦截部分高风险操作，但无法防止页面自动保存或发起请求。
- 可检查横向溢出、文字裁切、控件遮挡、弹窗越界、坏图及控制台和 HTTP 错误。检测结果需要复核。Canvas 图表依赖截图判断，窄屏模拟不能替代真机验证。
- 当前支持单标签页、同源主文档中的常用控件，不支持 iframe 内部操作、复杂拖拽或像素基准对比。每次运行最多 60 次观察、15 张截图、10 分钟。到达预算后仍需执行 `finish` 清理。

更多操作见 [命令手册](.agents/skills/ui-explorer/references/commands.md)。开发验证可运行 `npm run check`、`npm test` 和 `npm run e2e`，其中 `e2e` 会实际启动 Chrome。
