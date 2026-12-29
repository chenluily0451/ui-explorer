# 接口白名单与异常测试

用同一个「查询」按钮，可以分别验证取数速度、超时提示、服务异常和空数据展示。

## 本地演示

在项目根目录运行 `npm run labs`，打开下表中的链接，或从两个站点的首页进入「接口演示」。两个接口都是同源 GET，无需配置 POST 白名单。

| 页面 | 查询接口 | 内置 Mock 的检查重点 |
| --- | --- | --- |
| [澄川零售 · 门店销售查询](http://127.0.0.1:4187/demo) | `GET /api/demo/stores` | 长店名换行、大额销售数字、零订单 |
| [暮场 MUTO · 演出场次查询](http://127.0.0.1:4188/demo) | `GET /api/demo/shows` | 长演出标题、场馆信息、零元票价 |

**手动体验**。首次打开显示 4 条记录。点「接口超时」后，服务端延迟 8 秒，页面在 4 秒时取消请求。点「HTTP 500」会收到本地服务返回的 500。这两种情况都可以点「重试」恢复 4 条记录。「空数据」应清除旧行并提示暂无结果，「Mock 数据」应显示 1 条记录。点「正常查询」即可还原。

**验证 UI Explorer 的拦截能力**。任选一条发给 Agent。

> 用 UI Explorer 在临时浏览器测试 http://127.0.0.1:4187/demo ，用 ui_network 对 GET /api/demo/stores 依次模拟 3 秒超时、HTTP 500、空数据 {"success":true,"data":[]} 和 Mock 数据 {"success":true,"data":[{"name":"自定义门店","region":"华南","orders":0,"amount":12345678.9}]}。每轮点「正常查询」，检查加载、错误提示、旧数据清除和零值显示。每轮恢复网络后点「重试」或「正常查询」，确认恢复 4 条记录，最后生成报告。

> 用 UI Explorer 在临时浏览器测试 http://127.0.0.1:4188/demo ，用 ui_network 对 GET /api/demo/shows 依次模拟 3 秒超时、HTTP 500、空数据 {"success":true,"data":[]} 和 Mock 数据 {"success":true,"data":[{"title":"自定义演出","city":"上海","hall":"滨江剧场","price":0}]}。每轮点「正常查询」，检查加载、错误提示、空态和零元票价。每轮恢复网络后点「重试」或「正常查询」，确认恢复 4 条记录，最后生成报告。

站点预设会请求本地服务，报告按实际网络结果统计。使用 `ui_network` 时，查询会被浏览器拦截，完整跑一轮应有 4 次模拟命中。浏览器不会向页面透露具体的网络失败原因，模拟超时时页面会提示「连接失败或请求超时」。请在报告中核对 `simulated: timeout`。重试前要先 `reset`，否则同一规则会再次命中。

## 直接发给 Agent

以下以测试页 `http://localhost:3000/` 和查询接口 `POST /api/report/query` 为例。请替换成自己的测试地址、接口路径和响应结构。

**测真实查询**。确认该路径在所有请求体下都只读后，可以这样说。

> 用 UI Explorer 测试 http://localhost:3000/。我已确认 POST /api/report/query 只用于查询，允许本次深度测试放行这个路径。点击查询，检查结果展示并统计接口耗时。保留其他请求保护。

**测页面容错**。临时浏览器不复用日常登录状态，需要时手动登录。

> 用 UI Explorer 在临时浏览器测试 http://localhost:3000/。对 POST /api/report/query 分别模拟 3 秒超时、HTTP 503 和空数据 {"rows":[]}。每次点击查询，检查加载状态、错误提示、空态和重试入口，每轮结束恢复网络，给我带截图的报告。

只想模拟时无需放行真实 POST。要在同一会话里比较正常取数和异常反馈，请同时明确授权已确认只读的路径。请勿授权保存、删除、登录或按请求体区分读写的共用路径。

## 站点接口策略

策略文件由用户维护，使用个人目录下的 `~/.ui-explorer/network.json`。也可在启动 MCP 服务或 CLI 前通过 `UI_EXPLORER_NETWORK_FILE` 指定可信的绝对路径。测试页面不能提供配置。没有默认文件或没有匹配站点时沿用原有规则。配置无效会在连接浏览器前报错。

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

在报告「验收记录」查看生效规则，在「网络与性能」查看拦截原因。删除对应站点条目即可在下次测试恢复默认设置。

### 怎样匹配

1. 按启动测试时的协议、主机和端口选择唯一站点。域名 `app.example.com` 等价于 `https://app.example.com`。同一个来源不能配置两次。不写页面路径、查询参数、通配符或凭据。测试期间不重新加载策略。
2. 仅对目标标签页可路由的 Fetch/XHR 应用接口策略。每条 `allow`、`deny` 规则由大写方法、一个空格和精确路径组成，分别最多 64 条。路径区分大小写和结尾斜杠，限制同下方的只读 POST 路径。按同源路径匹配黑名单，包含带查询参数的请求。黑名单优先于模拟、白名单和临时授权。
3. 其余请求若命中已授权的模拟，在浏览器内返回结果，不放行真实请求。对真实请求，`allowOnly: true` 仅允许 `allow` 中明确列出的同源接口，其他来源的 Fetch/XHR 也会被拦截。默认的非严格模式允许 `allowedMethods` 指定的方法（GET、HEAD、OPTIONS 的任意子集，包括空数组），另加 `allow` 的同源例外和本次授权的只读 POST。
4. POST 只接受逐条放行的同源主文档只读查询，合并后最多 32 个。**真实 POST 仍不允许查询串**。`includeQuery` 只适用于模拟。PUT、PATCH、DELETE 等不能加入白名单。即使使用 GET 也可能有副作用，请按需列入黑名单。

### 何时生效

- 专用 Chrome 在首次导航前启用已配置的策略。手动登录期间不接管，登录后扫描时接入。复用已打开页面从接入开始生效，无法追溯已发出的请求。配置站点仅支持深度 CDP，普通模式和原生模式会拒绝启动。
- 为防止重定向访问受限接口，真实只读 POST、严格白名单内的接口，以及存在同方法黑名单的同源接口，仅支持主文档直接请求，由 Playwright 代发并阻止重定向。耗时含转发开销。页面导航、静态资源、其他标签页、浏览器自动预检、WebSocket、Service Worker 接管的请求等不在这套接口规则的保证范围内。
- `ui_open`、`ui_attach`、`ui_status` 返回匹配的 `sitePolicy` 和实际生效的 `readOnlyPostPaths`。通过 `metrics[].blockReason` 或报告的异常请求明细检查原因。网络模拟的 `reset` 不会清空授权和黑名单。任务结束要调用 `ui_finish` 释放连接。

## 测试已打开的标签页

> 用 UI Explorer 测试 Chrome 已打开的 https://example.org/#/dashboard ，只对 POST /api/report/query 模拟 3 秒超时和 HTTP 500。每轮点击查询，检查加载状态、错误提示和重试入口。每轮恢复网络，完成后保留原标签页。

把示例地址和接口换成实际值。先调用 `ui_doctor`，再调用一次 `ui_attach`。需要 Chrome 允许远程调试。使用默认深度模式，首次接入就指定模拟范围。

```json
{
  "url": "https://example.org/#/dashboard",
  "simulationTargets": [{"method":"POST","path":"/api/report/query"}]
}
```

- `simulationTargets` 仅允许模拟列出的查询接口，启动时指定 1 至 32 个不重复的方法和精确路径。没有提供时，已打开页面默认禁止模拟。可用 `ui_status` 核对授权。
- 模拟权限不会放行真实 POST。需要正常查询对照时，另行核实并授权只读路径，启动时传 `readOnlyPostPaths`。未放行时，恢复网络后的真实 POST 仍会被深度保护拦截。
- 接入地址不带查询串，可带简单的 `#/route`。只保留一个匹配标签页，测试时请暂停手动操作。只影响选定标签页的主文档。切离目标路径或路由会撤销模拟，返回后不会自动恢复。后台轮询也可能命中，请对照请求编号核验。
- 继续下方第 2、3 步。每轮调用 `reset`，最后用 `ui_finish` 释放拦截并保留标签页。页面渲染出的错误或 Mock 内容需要重新查询才会更新。

## MCP 调用顺序

### 1. 启动并核对范围

先用 `ui_doctor` 检查环境。以下 `ui_open` 参数适合同时做真实查询和异常对照。

```json
{
  "url": "http://localhost:3000/",
  "temporary": true,
  "readOnlyPostPaths": ["/api/report/query"]
}
```

- `readOnlyPostPaths` 只对这次深度 CDP 会话有效。也可以传给 `ui_attach` 测已打开页面的真实查询。启动结果和 `ui_status` 会回显路径。运行中不能扩大授权。
- 最多 32 个不重复的精确路径，每个最多 512 个字符。以单个斜杠开头，路径段只用英文字母、数字、下划线、点和短横线，不能包含独立的 `.` 或 `..`。不接受域名、查询串、片段、通配符或编码路径。
- 保护开启后，只有主文档发起的同源 Fetch/XHR POST 能按白名单转发。请求不能带查询串，也不跟随重定向。端口不同、iframe 请求、子路径都不会因此获得放行。转发耗时包含 Playwright 开销。
- 显式指定白名单时，专用浏览器在首次导航前安装保护。手动登录等待结束后才会接入。未指定白名单且没有匹配的站点策略时，专用浏览器沿用首次交互前启用保护的行为。接入已有标签页只覆盖接入后的请求。
- 定向模拟支持临时窗口的深度和普通模式，或上文明确授权的深度 CDP 接入。专用持久化窗口、原生模式和绑定单次创建授权的会话不支持模拟。普通模式没有深度写入保护。服务工作线程等未经过页面路由的请求可能无法拦截。

把返回的 `id` 作为后续的 `run`。先在获准的范围内跑一次正常查询，记录截图和请求编号。没有真实查询授权时，保留深度保护，注明缺少正常对照。

### 2. 用 ui_network 设置一种场景

以下每段 JSON 是一次独立调用。把 `RUN` 换成运行编号。**设置规则本身不触发查询**，只影响设置后匹配的请求。每次设置后通过页面重新查询，完成第 3 步再切换场景。

**超时**。等待指定时间后让浏览器报告网络超时。默认 3000 毫秒，范围为 100 至 30000 毫秒。若页面先取消请求，记录实际结果。

```json
{"run":"RUN","mode":"timeout","method":"POST","path":"/api/report/query","timeoutMs":3000}
```

**HTTP 异常**。支持 400 至 599，例如 403、404、500、503。返回 JSON，包含 `success: false` 和对应的 `code`。

```json
{"run":"RUN","mode":"http","method":"POST","path":"/api/report/query","status":503}
```

**Mock 数据**。返回 HTTP 200 和指定的 JSON 对象或数组，最多 64 KiB、16 层。可以构造空列表、长文案或业务失败。不要传敏感数据。工具不会把原始 Mock 响应写入会话配置和报告，网页展示的内容仍可能出现在文字摘要、截图和录像中。

```json
{"run":"RUN","mode":"mock","method":"POST","path":"/api/report/query","body":{"rows":[]}}
```

**带查询参数的 POST**。例如，仪表盘的 `getData` 可能在网址上附加查询参数。可以直接告诉 Agent：

> 用 UI Explorer 测试已打开的仪表盘，按路径对 POST /api/v3/customDashboard/widget/getData 模拟 3 秒超时和 HTTP 500，覆盖带参数的查询。逐轮刷新卡片，检查加载、报错和重试，不放行真实 POST。

接入时把上文 `simulationTargets` 的路径换成该路径。确认它只用于查询后，在每轮 `ui_network` 中传 `includeQuery: true`。例如，模拟 500 时使用下面的参数。

```json
{"run":"RUN","mode":"http","method":"POST","path":"/api/v3/customDashboard/widget/getData","includeQuery":true,"status":500}
```

三种规则都要求精确路径和方法。path 不填查询串。GET 始终覆盖所有查询参数。POST 默认只匹配无查询串的请求，启用 `includeQuery` 后同时覆盖无参数和任意参数组合，包括同路径的其他卡片与轮询。该选项只影响模拟，真实 POST 白名单仍拒绝带查询串的请求。只处理同源主文档的 Fetch/XHR。命中后优先模拟，即使在白名单内也不会发往后端。未匹配的请求仍按原策略处理。不要用模拟规则保护真实写入操作。

### 3. 核验并恢复

1. 用最新控件引用执行 `ui_click`。检查 `metrics[].simulated` 是否命中预期场景。等待超过观察窗口时用 `ui_scan` 复查，避免重复点击。同路径未命中时查看 `metrics[].simulationMiss`，不要把保护拦截当作模拟超时。
2. 对照截图、`feedback` 和请求结果。模拟出来的 503 是测试条件，页面一直加载、错误地提示成功等现象才需要复核和登记。
3. 调用 `ui_network` 恢复。该操作只清理模拟规则，深度保护与白名单保持有效。

```json
{"run":"RUN","mode":"reset"}
```

4. 核对返回的 `network` 为「正常网络」。在有真实只读授权时，再次查询验证恢复。最后调用 `ui_finish`。报告「网络与性能 → 性能概览」单列模拟命中，瀑布图可回看对应请求。模拟样本计入总请求数，排除在接口速度排名和真实失败统计之外。`performance.simulated`、`forwarded`、`blocked` 分别统计模拟命中、白名单转发和保护拦截。

### 没有命中时怎么看

在「网络与性能 → 性能概览 → 接口模拟诊断」按设置规则的步骤查看命中次数和未命中原因。MCP 返回相同的 `performance.simulationChecks`。同一轮可以既有命中又有未命中，按请求编号核对具体操作。

| 报告提示 | 怎么检查 |
| --- | --- |
| POST 带查询参数 | 核实是纯查询路径后，在下一轮模拟中启用 `includeQuery`。无需复制参数值。 |
| 方法不符、不同源、iframe 或重定向 | 对照请求方法、所在页面和发起来源。仅同源主文档直接发起的 Fetch/XHR 支持模拟。 |
| 均未匹配目标路径 | 这一轮观察到了其他接口。对照瀑布图核实接口前缀、大小写和末尾斜杠。 |
| 未观察到 Fetch/XHR 请求 | 检查是否在规则生效后触发了查询，或页面是否复用了缓存。仅凭此提示无法判断具体原因。 |

## 演示用例检查表

| 场景 | 测试条件 | 页面重点 | 请求证据 |
| --- | --- | --- | --- |
| 正常取数 | 已授权只读 POST | 加载结束，结果符合测试数据 | `forwarded: true`，核对真实状态和耗时 |
| 写入保护 | 仅在模拟站点触发未授权 POST | 能识别保护限制 | `outcome: blocked`，不算后端错误 |
| 超时 | `timeoutMs: 3000` | 加载结束，提示可理解，能否重试 | `simulated: timeout` |
| 服务异常 | `status: 503` | 避免成功提示、白屏或无限重试 | `simulated: http` 和 503 |
| 空数据 | `body: {"rows":[]}` | 空态清晰，旧数据未被误当成新结果 | `simulated: mock` 和 200 |
| 业务失败 | `body: {"success":false,"code":500}` | 页面能否识别 HTTP 成功但业务失败 | `simulated: mock`，检查业务反馈 |
| 恢复 | `reset` 后重新查询 | 用户能继续操作 | 新请求无模拟标记，未授权 POST 仍受保护 |

[返回 README](../README.md) · [慢速网络、离线和请求中断](advanced.md#接口速度排名) · [CLI 与 MCP 参数](../.agents/skills/ui-explorer/references/commands.md#性能与接口配置)
