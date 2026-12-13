import { useEffect, useState } from "react"

export type PageView = "overview" | "agents" | "knowledge" | "api-keys"

export type AppRoute =
  | { name: "overview" }
  | { name: "login" }
  | { name: "agents" }
  | { name: "agent"; agentId: string }
  | { name: "knowledge" }
  | { name: "knowledge-detail"; knowledgeBaseId: string }
  | { name: "api-keys" }
  | { name: "not-found" }

export const pathForView: Record<PageView, string> = {
  overview: "/",
  agents: "/agents",
  knowledge: "/knowledge",
  "api-keys": "/api-keys",
}

const ROUTE_EVENT = "minrag:navigate"

// 页面部署在 base_path 子路径下时，<base> 的 href 指向部署根路径。
// 未注入 <base> 的开发环境回退到站点根路径。
function basePath(): string {
  try {
    const pathname = new URL(document.baseURI).pathname
    if (!pathname || pathname === "/") return "/"
    return pathname.replace(/\/+$/, "") || "/"
  } catch {
    return "/"
  }
}

export function hrefFor(path: string): string {
  const base = basePath()
  const normalized = path.startsWith("/") ? path : `/${path}`
  return base === "/" ? normalized : `${base}${normalized}`
}

export function parseRoute(): AppRoute {
  const base = basePath()
  let pathname = window.location.pathname
  if (base !== "/") {
    if (pathname === base) {
      pathname = "/"
    } else if (pathname.startsWith(`${base}/`)) {
      pathname = pathname.slice(base.length)
    } else {
      return { name: "not-found" }
    }
  }

  const segments = pathname.split("/").filter(Boolean)
  if (segments.length === 0) return { name: "overview" }

  if (segments[0] === "login" && segments.length === 1) return { name: "login" }
  if (segments[0] === "agents") {
    if (segments.length === 1) return { name: "agents" }
    if (segments.length === 2) {
      try {
        return { name: "agent", agentId: decodeURIComponent(segments[1]) }
      } catch {
        return { name: "not-found" }
      }
    }
  }
  if (segments[0] === "knowledge") {
    if (segments.length === 1) return { name: "knowledge" }
    if (segments.length === 2) {
      try {
        return { name: "knowledge-detail", knowledgeBaseId: decodeURIComponent(segments[1]) }
      } catch {
        return { name: "not-found" }
      }
    }
  }
  if (segments[0] === "api-keys" && segments.length === 1) return { name: "api-keys" }

  return { name: "not-found" }
}

export function navigateTo(path: string, options?: { replace?: boolean }) {
  const url = hrefFor(path)
  if (window.location.pathname === url) return
  if (options?.replace) {
    window.history.replaceState(null, "", url)
  } else {
    window.history.pushState(null, "", url)
  }
  window.dispatchEvent(new Event(ROUTE_EVENT))
}

export function useRoute(): AppRoute {
  const [route, setRoute] = useState<AppRoute>(() => parseRoute())

  useEffect(() => {
    const update = () => setRoute(parseRoute())
    window.addEventListener("popstate", update)
    window.addEventListener(ROUTE_EVENT, update)
    return () => {
      window.removeEventListener("popstate", update)
      window.removeEventListener(ROUTE_EVENT, update)
    }
  }, [])

  return route
}
