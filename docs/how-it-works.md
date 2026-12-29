# UI Explorer 是怎样测试一个网页的？

> 用 UI Explorer 测试我在 Chrome 里打开的仪表盘，看看滚动时有没有按钮被挡住。

这句话指定了目标页面和检查重点。AI 可以先悬停图表，等工具条出现后再滚动页面。UI Explorer 会测量按钮的位置，检查鼠标点在那里会落到哪个元素上，并保留截图供 AI 复核。

## 从一句话到一份报告

```mermaid
flowchart TD
    A[用户指定页面和测试范围] --> B[AI 读取 Skill 并查找 MCP 工具]
    B --> C[ui_doctor 检查依赖]
    C --> D{使用哪个浏览器？}
    D -->|专用 Chrome| E[ui_open]
    D -->|已有标签页| F[ui_attach]
    E --> G[采集页面、截图和请求信息]
    F --> G
    G --> H[ui_plan 提供未探索入口和复查建议]
    H --> I{AI 根据目标和证据选择下一步}
    I -->|探索| J[ui_hover / ui_click / ui_scroll]
    I -->|等待变化或复查| K[ui_scan / ui_shot]
    J --> G
    K --> G
    I -->|已复现| L[ui_issue 登记问题和证据]
    L --> H
    I -->|完成或达到上限| M[ui_finish 生成报告并释放连接]
```

编辑器里的 AI 决定下一步，Skill 提供测试方法和安全规则。AI 通过 MCP 调用本机的 UI Explorer 服务，服务执行操作、测量变化，再把结果交回 AI。这里使用编辑器当前的模型，UI Explorer 内部无需再调用一个模型。

每次测试都有一个会话编号（RUN ID）。点击、截图和复查都沿用这个编号。中断后先用 `ui_status` 查询原会话，需要时重新扫描，避免重复执行上一次结果不明的操作。

## 1. Playwright 是怎么调用的？

**UI Explorer 把 Playwright 当作 Node.js 库使用。** 代码直接导入 `playwright-core`，调用它提供的函数。下面三件事发生在不同层次。

| 层次 | 项目中的例子 | 做什么 |
| --- | --- | --- |
| AI 调用工具 | MCP 工具 `ui_hover` | 告诉本机服务要悬停哪个控件 |
| 服务调用程序库 | Playwright 的 `page.mouse.move()` | 在目标页面移动鼠标 |
| 服务发送 CDP 命令 | `Emulation.setDeviceMetricsOverride` | 改变目标页面的视口尺寸 |

AI 默认通过 MCP 调用 UI Explorer。手动运行 UI Explorer 自带的 CLI 也会进入同一套浏览器操作逻辑。两种方式都只需本机 Chrome 和项目安装的依赖，无需额外安装浏览器调试命令行工具。

### 电脑上从没装过 Playwright 怎么办？

按 [README 安装步骤](../README.md#安装)操作即可。[安装脚本](../install.mjs)发现依赖缺失或依赖清单变化时，会运行 `npm ci`，将 Playwright 核心库、MCP SDK 等依赖安装到项目的 `node_modules`。

- **缺少 Playwright 核心库**时，重新运行安装流程即可补齐。若跳过安装直接开测，环境检查会报告缺失，新会话无法启动。
- **缺少 Chrome** 时，需要先安装 Chrome，或用 `CHROME_PATH` 指向已有的浏览器可执行文件。项目使用本机浏览器，常规安装无需再下载 Playwright 配套的 Chromium。
- **缺少录像编码器**时，普通测试和截图仍可使用。录像另有要求，见下文。

## 2. CDP 是什么？接入已有标签页会保留什么？

CDP 全称 **Chrome DevTools Protocol**，即 Chrome 开发者工具协议。CLI 描述怎样在终端调用程序，CDP 规定程序与 Chrome 之间怎样发送命令、返回结果和通知事件。Chrome 自带的开发者工具也使用这套协议，详见 [Chrome 协议监视器说明](https://developer.chrome.com/docs/devtools/protocol-monitor)。

例如，UI Explorer 可以发送 `Target.getTargetInfo` 查询标签页身份。录像时可以发送 `Page.startScreencast`，随后 Chrome 会通过 `Page.screencastFrame` 事件陆续发回画面。项目中的这些消息通过本机 WebSocket 传输。大部分操作由 Playwright 封装，少数功能直接发送 CDP 命令。

### 两种常用连接方式

| | 新开专用浏览器 · `ui_open` | 接入已有页面 · `ui_attach` |
| --- | --- | --- |
| 连接方式 | 启动本机 Chrome，使用独立用户目录，通过 CDP 连接 | 默认通过 [Playwright 的 connectOverCDP](https://playwright.dev/docs/api/class-browsertype#browser-type-connect-over-cdp) 连接现有 Chrome |
| 登录状态 | 默认复用专用浏览器自己的用户目录，临时模式除外 | 沿用原标签页所在浏览器的登录状态 |
| 页面状态 | 打开指定网址，适合观察首次加载过程 | 定位唯一匹配的标签页，接入本身不刷新页面 |
| 结束测试 | 关闭本次启动的专用浏览器 | 断开连接，保留原标签页 |

接入日常 Chrome 时，浏览器可能要求你允许远程调试。这项权限与编辑器里的 MCP 工具授权分开管理。macOS 还提供可选的[原生接入方式](advanced.md#macos-直接复用-chrome)，通过 Apple 事件操作页面，功能范围较小，不支持接口拦截和录像。

### 为什么能沿用登录状态，却可能重新请求数据？

“缓存”常常指三种不同的东西。

| 你关心的内容 | 接入同一个标签页后的表现 |
| --- | --- |
| Cookie、localStorage、sessionStorage | 页面继续使用原有存储。登录仍有效时通常无需重新认证 |
| 已渲染的图表、筛选条件、滚动位置、前端内存中的数据 | 接入时通常保持原样。刷新、导航或应用自身更新可能改变它们 |
| 图片、脚本和接口响应的 HTTP 缓存 | 默认深度接入会启用请求路由保护。[Playwright 文档](https://playwright.dev/docs/api/class-page#page-route)说明，启用路由会禁用 HTTP 缓存，因此后续请求的耗时可能与平时浏览不同 |

比如仪表盘已经显示了销售额，接入后仍能看到这个数值，但工具无法补录接入前已经完成的查询。要测查询耗时，需在接入后触发一次获准的查询。要模拟超时，先设置规则，再触发查询并核对是否命中。若页面直接使用内存中的数据，没有发出新请求，模拟规则就没有机会生效。

## 3. 页面信息是怎么采集的？

以常用的 CDP 模式为例，Playwright 负责进入目标页面或获准的 iframe，UI Explorer 通过 `frame.evaluate()` 在浏览器里运行项目自己的检查代码。它会同时利用页面结构、浏览器事件和截图。

| 想知道什么 | 具体做法 |
| --- | --- |
| 页面上有哪些控件？ | 扫描 DOM，识别按钮、链接、输入框等可见元素，给它们生成引用，便于后续操作 |
| 按钮有没有被挡住？ | 用 `getBoundingClientRect()` 取得位置，在中心和边缘取点，用 `elementFromPoint()` 检查最上层可命中的元素 |
| 文字是否被截断、字号是否一致？ | 比较内容宽度和可见宽度，用 `Range` 测量文字位置，用 `getComputedStyle()` 读取实际样式，比较同组控件 |
| 操作后发生了什么？ | 多次采样页面变化、加载标记和未完成请求，等待稳定或超时，再对照操作前后的状态 |
| 为什么页面报错？ | 监听请求完成、失败、控制台消息和页面异常，按操作步骤和请求编号整理证据 |

**程序提供线索，AI 负责复核。** 例如，标题内容比容器宽，悬停后却能看到全文，这可能是预期设计。图表内部如果由 Canvas 绘制，脚本也无法像读取普通 DOM 文字那样逐个测量标签，需要结合截图判断。

在一次真实的仪表盘测试中，编辑区向下滚动 100 px 后，「格式刷」和「多选」中心的命中目标变成了浮动工具条。回到顶部后遮挡消失，再次滚动又出现。通过对照位置和命中结果，可以确认遮挡，无需真的点击可能改变编辑状态的按钮。[查看两个实测案例](../README.md#真实测试案例)

### 接口模拟与整页弱网有什么区别？

- **指定接口超时、HTTP 错误或 Mock 数据**。Playwright 用 `page.route()` 拦截请求。UI Explorer 核对来源、方法、路径和授权范围。模拟超时会等待指定时长后调用 `route.abort("timedout")`，模拟 HTTP 错误和自定义数据会调用 `route.fulfill()` 返回指定响应。命中规则的请求不会发往后端。未命中时，报告会提供排查线索。
- **整页弱网或断网**。UI Explorer 在目标标签页的 CDP 会话中设置网络条件。慢速 3G 模拟约 2 秒延迟，上下行各 50,000 字节每秒。调整视口尺寸不改变网络条件，恢复网络也不会重置视口。
- **直接中断指定路径**。按同源和完整路径匹配，忽略查询串。例如中断 `/api/a` 会影响 `/api/a?page=1`，不会影响 `/api/ab`。它直接触发网络失败，无需等待超时。

整页弱网、断网与直接中断仅限普通模式的临时浏览器。已有标签页可在深度模式下按明确授权模拟指定接口。每轮结束用 `ui_network` 的 `reset` 恢复，再开始下一轮。[查看接口测试示例](network-testing.md)

## 4. 截图、录像和圈选怎么实现？

### 截图保存当时的画面

| 模式 | 截图方式 |
| --- | --- |
| 专用 Chrome 和通过 CDP 接入的已有标签页 | Playwright 的 `page.screenshot()`，按 CSS 像素输出 |
| macOS 原生接入 | Swift 调用 ScreenCaptureKit，只保留目标网页区域 |

截图按步骤保存为 `step-001.png` 等文件。内容和画布尺寸相同的截图会复用已有文件。默认深度模式下，自动截图最多占用前 20 张额度，后续可用 `ui_shot` 主动补图。每次等待页面稳定时可能采样多次，步骤截图只保留最后的画面，短暂闪现的提示可能没被截到。

MCP 默认把步骤截图随工具结果一起返回给当前 AI，单张超过 4 MiB 时仅保留本地原图并提示。请先确认页面内容允许提供给 AI。报告里的「截图回放」会按步骤切换静态图片，即使没有开启录像也能使用。

### 圈选把问题位置叠加到截图上

AI 确认问题后，通过 `ui_issue` 登记步骤和标注范围。下面是 `regions` 数组中的一条示意标注，坐标从截图画布左上角开始计算，单位是 CSS 像素。

```json
{
  "step": 3,
  "x": 120,
  "y": 64,
  "width": 160,
  "height": 32,
  "caption": "浮动工具条遮住按钮中心"
}
```

UI Explorer 校验第 3 步是否有截图以及矩形是否越界。HTML 报告用 SVG 把原始 PNG 和矩形叠在一起，红框表示问题区域，绿框表示对照区域。缩放报告时图片和标注一起缩放。原始 PNG 保持不变，测试页面上也不会插入红框。

### 录像按问题生成短片

录像默认关闭。需要在开始时明确要求开启，使用仅含模拟数据的临时专用浏览器。已有标签页和手动登录过程不支持录像。

1. 操作开始时，通过 CDP 请求 Chrome 发送页面画面帧。
2. 工具把收到的 JPEG 帧按操作步骤保存在本机。
3. 生成报告时，按每个问题引用的步骤选取片段。在离线空白页里用 Canvas 将截图和标注合成关键帧。
4. FFmpeg 使用 libvpx 把操作画面和带框关键帧编码成无声 WebM 短片，跳过操作间的长时间等待。标注在关键帧上停留 1.5 秒，动作过程中不跟踪移动的元素。

录像适合回看操作过程。核对接口究竟等待了几秒，请以请求计时为准。缺少支持 libvpx 的 FFmpeg 时，工具会提示并保留截图回放。[查看录像用法](advanced.md#如何生成复现录像)

## 5. 什么时候结束？

每轮操作后，工具更新已访问的页面状态、待探索的入口和待核验的行为。AI 根据建议继续探索、回到上一级、复查加载中的内容，或者确认用户指定的范围已经处理完毕。遇到无权操作的分支，会记录未覆盖原因。

默认深度测试最多观察 120 次、保存 40 张不同截图、探索 25 分钟。截图用完仍可继续检查，步数或时间达到上限后收尾。[调整探索上限](../README.md#怎么调整探索上限)

`ui_finish` 汇总已确认问题、复现步骤、截图和网络记录，生成本地 `report.html`。报告可能包含业务数据，分享前请检查截图、接口信息和录像。

## 从哪里看实现？

| 关注点 | 主要源码 |
| --- | --- |
| AI 测试规范、MCP 工具入口 | [SKILL.md](../.agents/skills/ui-explorer/SKILL.md) · [mcp.ts](../.agents/skills/ui-explorer/scripts/mcp.ts) |
| 启动浏览器、接入标签页、请求保护 | [browser.ts](../.agents/skills/ui-explorer/scripts/browser.ts) · [attach.ts](../.agents/skills/ui-explorer/scripts/attach.ts) · [network.ts](../.agents/skills/ui-explorer/scripts/network.ts) |
| 页面采集、控件操作和视觉检测 | [frames.ts](../.agents/skills/ui-explorer/scripts/frames.ts) · [page.ts](../.agents/skills/ui-explorer/scripts/page.ts) · [visual.ts](../.agents/skills/ui-explorer/scripts/visual.ts) |
| 探索决策与稳定性采样 | [planner.ts](../.agents/skills/ui-explorer/scripts/planner.ts) · [stability.ts](../.agents/skills/ui-explorer/scripts/stability.ts) |
| 截图去重、录像和报告标注 | [evidence.ts](../.agents/skills/ui-explorer/scripts/evidence.ts) · [record.ts](../.agents/skills/ui-explorer/scripts/record.ts) · [report.ts](../.agents/skills/ui-explorer/scripts/report.ts) |
