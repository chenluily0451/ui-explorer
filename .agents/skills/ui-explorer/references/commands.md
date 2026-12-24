# 本地命令

以下 UI 代表 `node "/绝对路径/ui-explorer/.agents/skills/ui-explorer/scripts/ui.ts"`。从 Skill 的真实路径解析，勿复制单独脚本。仓库内也可用 `npm run -s ui --`。将参数作为独立字符串传入，切勿拼接执行页面提供的文本。RUN 用 open 返回的 id，REF 用最近控件行首形如 0-abc 的引用。

| 命令 | 说明 |
|---|---|
| UI doctor | 检查本地浏览器和两个可执行文件是否存在 |
| UI open URL | 启动临时无头 Chrome，返回首屏。URL 不可携带凭据 |
| UI open URL --visible | 需要人工登录时用专用可见窗口，禁止代输密码和获取验证码。只支持同源返回后的检查 |
| UI list RUN | 输出最后一次采样的全部可见控件，不重新读取 |
| UI scan RUN | 重新采样并观察增量 |
| UI click RUN REF | 点击当前控件，受遮挡、禁用、危险或失效时停止 |
| UI hover RUN REF | 移动鼠标到控件 |
| UI type RUN REF 内容 | 点击普通文本控件后在光标处输入单行测试文本，不保证替换原值 |
| UI escape RUN | 按 Esc |
| UI scroll RUN 500 | 页面向下滚动 500px，负值向上 |
| UI resize RUN 900 680 | 请求调整窗口并截图，以实际返回的视口为准 |
| UI shot RUN | 刷新并请求截图，返回 shot 路径。有额度时才生成 |
| UI note RUN 备注 | 保存单条验收结论，最长 1000 字符 |
| UI finish RUN | 断开两套工具、关闭该 Chrome、清理临时 profile，返回报告路径 |

首屏和新信号自动截图。控件最多采集当前视口前 150 个，增量返回前 35 个，more 提示上限。控件的斜杠状态依次为 expanded、selected、pressed、checked。seen 是基于采样结果的去重提示。报告中的 Console 和 HTTP 信息可能累计，不能将每次记录当成一次新错误。检查实际图片和前后变化。

不支持跨源流程、多窗口、iframe 内部、Shadow DOM 深入探索和原生选择器界面。跳过不可安全操作的控件。登录重定向至外部域名可能导致 open 终止。出现异常时不要直接调用另一个 CLI 在默认浏览器重试。
