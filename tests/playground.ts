import { fixture } from "../.agents/skills/ui-explorer/scripts/fixture.ts";
const { url } = await fixture();
console.log(
  "仅本机可见，按 Ctrl+C 关闭。\n使用 UI Explorer 探索 " +
    url +
    " ，检查布局和筛选交互，输出验收报告。",
);
