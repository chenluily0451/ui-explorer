# UI Explorer

在 Cursor、Antigravity（反重力）或 Codex 里发一句话，让 Agent 打开测试页面，自己决定下一步点哪里，最后给出复现步骤和截图。

> 用 UI Explorer 检查 http://localhost:15002 的筛选器。试试展开、选择、清空和重新打开，再缩到 390px 宽，看看有没有文字被截断或按钮被挡住。只做可逆操作，不改代码，给我 HTML 报告。

使用编辑器当前的模型和额度，无需额外的 API Key，也不用配置 MCP。Browser Use CLI 负责操作页面，Chrome DevTools CLI 在同一个临时 Chrome 标签页里检查布局、收集报错和截图。

## 1. 安装依赖

以下命令已在 **macOS 本地开发环境** 验证。先装好 Git、[Node.js](https://nodejs.org/)（22.18+，含 npm）、[uv](https://docs.astral.sh/uv/getting-started/installation/) 和 [Google Chrome](https://www.google.com/chrome/)。请使用能在本机执行命令、查看截图的 Agent。脚本依赖 `.venv/bin/`，暂不支持原生 Windows 环境。

```sh
git clone https://github.com/chenluily0451/ui-explorer.git "$HOME/ui-explorer"
cd "$HOME/ui-explorer"
npm ci
npm run setup
npm run -s ui -- doctor
```

`npm run setup` 用 uv 创建 Python 3.12 虚拟环境并安装 Browser Use。看到 `chrome`、`bu`、`dt` 三项都显示 `"installed": true`，说明找到了所需的程序。

想先看报告，可以运行 `npm run demo`。它会启动本地示例页，按固定步骤验证六类预设问题，最后打印 `report.html` 路径。示例中的 HTTP 503 和控制台报错是故意设置的。这一步不消耗模型额度。

## 2. 让编辑器找到 Skill

**只想先试一次？** 用编辑器打开刚克隆的 `ui-explorer` 仓库。仓库已包含 [SKILL.md](.agents/skills/ui-explorer/SKILL.md)，可以直接跳到第 3 步。

**想在自己的项目里使用？** 按下面的说明创建全局软链接。三个编辑器可以共用一份仓库和依赖。已有本地副本时，把命令中的 `$HOME/ui-explorer` 换成实际目录。请保留整个仓库，单独复制 Skill 会找不到 `.venv` 和 `node_modules`。

### Cursor 和 Codex

两者共用一个全局目录，下面的命令只需执行一次。

```sh
cd "$HOME/ui-explorer" &&
  mkdir -p "$HOME/.agents/skills" &&
  ln -s "$PWD/.agents/skills/ui-explorer" "$HOME/.agents/skills/"
```

- **[Cursor](https://cursor.com/docs/context/skills)** 在 Agent 对话框输入 `/`，搜索并选择 `ui-explorer`，然后输入测试要求。
- **[Codex](https://developers.openai.com/codex/skills/)** 在对话中直接说「用 UI Explorer 检查……」。CLI 和 IDE 扩展也可以输入 `$ui-explorer`，或用 `/skills` 查找。

### Antigravity IDE（反重力）

独立版 IDE 使用下面的全局目录。即使已经给 Cursor 或 Codex 安装过，也要执行这一步。

```sh
cd "$HOME/ui-explorer" &&
  mkdir -p "$HOME/.gemini/config/skills" &&
  ln -s "$PWD/.agents/skills/ui-explorer" "$HOME/.gemini/config/skills/"
```

在 Agent 侧栏的 **Customizations** 中确认能看到 `ui-explorer`，然后直接输入「使用 UI Explorer 检查……」。如果用的是 Antigravity App 或 CLI，可以复用上面的 `~/.agents/skills`，用 `/ui-explorer` 调用。详见 [Antigravity 官方说明](https://antigravity.google/docs/skills/?tab=ide)。

## 3. 让 Agent 跑一次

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

| 遇到的问题                 | 处理方法                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 找不到 Skill               | 新建对话或重启编辑器。仍未发现时，在仓库根目录运行 `pwd`，把真实路径发给 Agent，要求它读取 `<仓库绝对路径>/.agents/skills/ui-explorer/SKILL.md` 并照此执行。 |
| 创建链接提示 `File exists` | 用 `ls -ld ~/.agents/skills/ui-explorer` 检查指向。反重力 IDE 对应 `~/.gemini/config/skills/ui-explorer`。指向正确即可使用，勿覆盖其他安装。                 |
| `doctor` 有一项为 `false`  | 在仓库根目录重新执行 `npm ci` 和 `npm run setup`。若缺少的是 Chrome，检查安装位置，按需在 Agent 的运行环境中设置 `CHROME_PATH` 指向浏览器可执行文件。        |
| 在别的项目里运行失败       | 检查 Agent 能否读取 UI Explorer 仓库、写入其 `.ui-explorer/` 目录、启动 Chrome 并访问测试地址。                                                              |
| 测试中途被打断             | 在仓库根目录运行 `npm run -s ui -- finish RUN_ID`，把 `RUN_ID` 替换为实际目录名，关闭临时浏览器并生成报告。                                                  |

## 使用边界

- 仅用于获准的本地或测试环境，使用合成数据。不要在生产系统运行。工具会拦截部分高风险操作，但无法防止页面自动保存或发起请求。
- 可检查横向溢出、文字裁切、控件遮挡、弹窗越界、坏图及控制台和 HTTP 错误。检测结果需要复核。Canvas 图表依赖截图判断，窄屏模拟不能替代真机验证。
- 当前支持单标签页、同源主文档中的常用控件，不支持 iframe 内部操作、复杂拖拽或像素基准对比。每次运行最多 60 次观察、15 张截图、10 分钟。到达预算后仍需执行 `finish` 清理。

更多操作见 [命令手册](.agents/skills/ui-explorer/references/commands.md)。开发验证可运行 `npm run check`、`npm test` 和 `npm run e2e`，其中 `e2e` 会实际启动 Chrome。
