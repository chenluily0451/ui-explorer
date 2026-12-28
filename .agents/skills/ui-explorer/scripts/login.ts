import { createHash } from "node:crypto";

type LoginTarget = {
  origin: string;
  tab: string;
  loginPath?: string;
  loginRoute?: string;
  priorTabs?: string[];
};

export type TabInfo = { id: string; type: string; url: string };

// Match SPA routes without persisting fragment values, SSO tokens or queries.
export function loginRoute(url: URL) {
  const route = url.hash.startsWith("#/") ? url.hash.split("?")[0] : "";
  return createHash("sha256").update(route).digest("hex");
}

export function matchLogin(s: LoginTarget, raw: string) {
  const u = URL.parse(raw);
  return (
    !!u &&
    u.origin === s.origin &&
    u.pathname === s.loginPath &&
    !u.username &&
    !u.password &&
    (!s.loginRoute || loginRoute(u) === s.loginRoute)
  );
}

export function selectLoginTab(s: LoginTarget, pages: TabInfo[]) {
  const tabs = pages.filter((p) => p.type === "page");
  const original = tabs.find((p) => p.id === s.tab);
  if (original && matchLogin(s, original.url))
    return { id: original.id, reason: "original" } as const;
  // Old sessions without a pre-login inventory can only use the original tab.
  const candidates = tabs.filter(
    (p) => s.priorTabs && !s.priorTabs.includes(p.id) && matchLogin(s, p.url),
  );
  if (candidates.length === 1)
    return { id: candidates[0].id, reason: "replacement" } as const;
  if (candidates.length > 1) return { reason: "ambiguous" } as const;
  return { reason: original ? "waiting" : "closed" } as const;
}
