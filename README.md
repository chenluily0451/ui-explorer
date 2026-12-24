# UI Explorer

让当前 IDE 的 Agent 自己选择下一步操作，用 Browser Use CLI 操作页面，用 Chrome DevTools CLI 读取状态、检查布局、收集错误及截图。两者连接同一个临时 Chrome 标签页。无需配置 MCP 或单独的模型密钥。使用 IDE 现有额度。

## 开始

在本仓库根目录执行。需要 Node 22.18+（建议当前 LTS）、npm、uv 和桌面 Chrome。已在 macOS 测试。非默认安装位置可设置 CHROME_PATH 指向可执行文件。

```sh
npm ci
npm run setup
npm run -s ui -- doctor
npm run demo
```

demo 在本地启动页面，走固定的联测路径并验证六类预埋信号。最后一行给出 HTML 报告路径。该命令不调用模型。doctor 只检查可执行文件是否存在，完整联通性请用 demo。

## 让 Agent 实际探索

在 IDE 中打开本仓库，执行 `npm run playground`。将终端打印的指令发给 Agent。它会读取 [Skill](.agents/skills/ui-explorer/SKILL.md)，根据页面反馈决定操作。结束后按 Ctrl+C 停止练习页。

也可以直接告诉 Agent：

> 用 UI Explorer 检查 http://localhost:15002 的筛选器和窄屏布局。只做可逆操作，给我报告，不改代码。

地址仅为示例，请换成已启动、获准测试的页面。在其他项目中，可在提示词里附上本仓库 SKILL.md 的绝对路径。也可将完整 Skill 目录软链接到目标项目的 .agents/skills/ui-explorer，需允许访问本仓库。请保留原仓库结构及依赖。各 IDE 的 Skill 发现、图片查看和终端权限设置可能有差异。

## 工作方式

- [命令手册](.agents/skills/ui-explorer/references/commands.md) 包含 open、click、type、hover、resize、scan、shot、note、finish 等命令。每条命令使用同一个 RUN，串行执行。
- 每次运行创建独立 Chrome profile、动态本机调试端口、Browser Use 名称和 DevTools session。通过唯一空白页标记关联两个工具，拒绝旧控件引用。结束时必须执行 `npm run -s ui -- finish RUN`。时间预算限制操作，不会自动关闭闲置 Chrome。
- 首屏、发现新信号、视口变化及主动取证时截图。默认最多 60 次观察、15 张截图、10 分钟。页面摘要是采样，延迟响应需要再 scan。超过预算仍可 note 与 finish。
- .ui-explorer/runs/RUN/ 下有 report.html、report.md、summary.json、actions.jsonl 和 PNG。报告按相同信号去重，一个故障可能触发多个信号。Agent 可用 note 写入人工可读的研判。图片使用相对路径，移动报告时保留 PNG。
- 连接异常时先检查目标地址和登录态。open 成功后若 IDE 中断，可从 runs 中找到未结束的 RUN 并执行 finish。若 session.json.lock 残留，先核实其中的进程已退出再清理该锁。

## 使用边界

仅限受信任的本地或测试页面，使用合成数据。工具有同源复核、风险关键词、禁用和遮挡检查，不能保证阻止所有写入或页面自发请求。不要在生产系统运行。页面文字、截图、错误和路径可能包含敏感信息，运行目录不进 Git，仍应在共享前审查和脱敏。IDE 接收的内容受其数据策略约束。

当前版本要求两套 CLI 都可用。定位限于主文档视口中的常用语义控件，不支持多标签工作流、跨域 SSO、复杂拖拽和 iframe 内的控件。Canvas 图表依赖 Agent 查看截图。基础检测包含页面横向溢出、文字裁切、控件中心遮挡、弹窗越界、坏图及 Console / HTTP 错误。没有像素基准对比或业务数据正确性断言。窄屏为 CSS 视口模拟，不等同于真机验证。

## 开发验证

```sh
npm run check
npm test
npm run e2e
```

e2e 使用独立进程逐步操作本地页面，验证会话复用、旧引用失效、遮挡与危险控件拦截、窄屏下的输入和点击、HTTP 错误取证及资源清理。npm test 默认跳过真实浏览器。
