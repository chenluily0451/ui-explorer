# 本地命令

以下 UI 代表 `node "/绝对路径/ui-explorer/.agents/skills/ui-explorer/scripts/ui.ts"`。从 Skill 的真实路径解析，勿复制单独脚本。仓库内也可用 `npm run -s ui --`。将参数作为独立字符串传入，切勿拼接执行页面提供的文本。RUN 用 open 返回的 id，REF 用最近控件行首形如 0-abc 的引用。

新建会话时并行检查一次官方 `main`。仅在有新版本时，首条结果包含顶层 `updateNotice`，提醒用户一次即可。后续操作和 `doctor` 不触发检查。离线环境可设置 `UI_EXPLORER_NO_UPDATE_CHECK=1` 跳过查询。

| 命令 | 说明 |
|---|---|
| UI doctor | 检查本地浏览器和两个可执行文件是否存在 |
| UI attach URL | 用户要求复用日常 Chrome 时接入单个已打开的标签页。URL 只填来源与路径，不填参数和片段。Chrome 须开启本地调试并允许连接。不得传录像选项 |
| UI open URL | 启动无头的专用持久化 Chrome，复用本机 ~/.ui-explorer/chrome。URL 不可携带凭据 |
| UI open URL --temporary | 干净的临时 Chrome，不共享持久登录态。可与 --visible 和 --manual-login 一起使用 |
| UI status RUN | 在手动登录等待期间检查原标签是否回到业务来源和路径，不采集登录界面 |
| UI open URL --record | 强制临时目录。 仅按明确要求录制模拟测试页，不能与 --visible 合用 |
| UI open URL --visible | 需要人工登录时用专用可见窗口，禁止代输密码和获取验证码。只支持同源返回后的检查 |
| UI open URL --visible --manual-login | 等待自动跳转约 15 秒，期间不采样。若仍停在登录页，由用户完成认证。回到目标页面后执行 scan RUN |
| UI frame RUN INDEX ORIGIN | 仅进入已授权的可见 iframe。INDEX 为最近一次采样 frames 中的序号，ORIGIN 是完整来源，例如 https://dashboard.example.org，不带路径、查询串或末尾斜杠 |
| UI frame RUN top | 返回主文档并刷新引用。框架消失、地址变化或来源校验失败时用此命令恢复 |
| UI network RUN slow | 临时浏览器模拟 Slow 3G |
| UI network RUN offline | 临时浏览器模拟整页离线 |
| UI network RUN abort /api/example | 仅中断主站同源指定路径的请求，匹配该路径的所有查询串和请求方法 |
| UI network RUN reset | 移除本次中断规则或取消限速、离线，保留已设置的视口 |
| UI list RUN | 输出最后一次采样的全部可见控件，不重新读取 |
| UI scan RUN | 重新采样并观察增量 |
| UI click RUN REF | 点击当前控件，受遮挡、禁用、危险或失效时停止 |
| UI hover RUN REF | 移动鼠标到控件 |
| UI type RUN REF 内容 | 点击普通文本控件后在光标处输入单行测试文本，不保证替换原值 |
| UI escape RUN | 按 Esc |
| UI scroll RUN 500 | 页面向下滚动 500px，负值向上 |
| UI resize RUN 900 680 | 请求调整窗口并截图，以实际返回的视口为准 |
| UI shot RUN | 刷新并请求截图，返回 shot 路径。有额度时才生成 |
| UI issue RUN JSON | 登记一个已确认问题，JSON 作为单独参数 |
| UI review RUN JSON数组 | 给已结束的旧会话生成分类副本 review.html 和 review.md，不修改原始报告，不补录录像 |
| UI note RUN 备注 | 保存单条验收结论，最长 1000 字符 |
| UI finish RUN | 默认关闭专用 Chrome，保留站点数据。仅临时模式清理 profile。attach 模式清除本次视口模拟、断开连接，保留标签页和浏览器，返回报告路径 |

首屏和新信号自动截图。控件最多采集当前视口前 150 个，增量返回前 35 个，more 提示上限。控件的斜杠状态依次为 expanded、selected、pressed、checked。seen 是基于采样结果的去重提示。操作前以请求编号和消息编号为界，重复错误可在不同步骤单独出现。报告概览按文本去重，同一问题只登记一次。

- `requests` 最多保留 20 条 Fetch/XHR 的编号、方法、路径与状态，不输出查询串与请求体。请求检测以单次观察窗口为单位，相同 GET/HEAD 完整 URL 重复、路径或参数含 undefined 等只标记为候选。不同请求体的 POST 不参与判重。后台请求和延迟响应可能跨步骤，不能仅据时间关系推断因果。
- `feedback` 返回新出现的状态区、短弹窗和常见提示的文本摘要。页面可见文本整体参与状态指纹，普通文本摘要仍保留前 320 字符。`seen` 只表示页面状态曾出现，不能用来跳过新的请求异常。短暂提示可能在采样前消失。
- `styles` 为布局异常提供当前尺寸和最多 5 个目标的 CSS 线索。仅在出现布局信号或主动 shot 等强制采样时输出。来源不可用时退回计算样式。匹配规则可能被覆盖，需对照截图复查。
- 网络模拟只允许独立临时浏览器的主文档。路径不带域名、查询串、片段或通配符。模拟会影响该标签页的资源加载，中断规则生效期间浏览器缓存可能关闭。每轮只开启一个条件，用 reset 恢复。finish 会关闭整台临时浏览器。

持久模式一次只运行一个会话。首次使用和认证失效时手动登录，禁止读取或复制浏览器用户目录中的凭据。等待手动登录不计入探索时间。

接入已有 Chrome 时，先检查用户是否指定该页面及允许复用。用 `attach` 代替 `open`，接入后仅操作该路径，不允许对其他标签页操作。若用户已在终端执行 attach，请直接使用返回的 RUN，避免重复连接。已有登录页面不录屏。不采集此前的网络、控制台记录。macOS 若限制调试入口，系统选择器仅接受用户选中的 Chrome/DevToolsActivePort 文件。不要代替用户点选、复制文件或要求用户发送其内容。命令失败请说明原因，不得读取浏览器凭据或复制用户配置文件。

默认只检查主文档。`frames` 仅列出当前文档中的 iframe 序号、声明来源和可见性。进入前逐层核对测试范围和实际加载来源。若来源不符或出现不透明来源，停止进入。最多进入五层。框架内返回的 viewport 是子文档视口，截图和 resize 仍面向整个标签页。控件引用仅在当前层有效。滚动作用于该层的 window，Esc 需要该层持有焦点。旋转缩放、跨源顶层自动跳转、多窗口、Shadow DOM 深入探索和原生选择器暂不支持。跳过不可安全操作的控件。出现异常时不要直接调用另一个 CLI 在默认浏览器重试。

## 登记问题

每次 issue 传入一个对象，示例如下。

```json
{"category":"功能逻辑","severity":"P1","title":"翻页时运单重复","path":["查看第一页最后一行","点击下一页并比较第一行"],"steps":[1,2,3],"expected":"两页运单不重叠","actual":"同一运单连续出现两次"}
```

- category 可选功能逻辑、接口异常、布局显示、交互体验、其他。severity 可选 P1、P2、P3。疑似问题仅用 note 记录。
- steps 为一条复现路径的实际步骤号，严格递增。包括触发前后的相关操作和截图。path 为可选的简明中文操作指引，省略时按步骤生成。不得写入口令、真实个人数据或令牌。
- 开启 --record 后，点击、悬停、输入、滚动、调整视口和 Esc 期间的页面画面临时写到运行目录。finish 仅对 issue 引用的录制步骤生成无声 WebM，跳过空闲时间并清除临时帧。打开页面、scan 和 shot 不单独录制。无录制步骤时仅保留现有截图。录像异常查看验收记录。
