import { useEffect, useState } from "react"
import {
  Bot,
  ChevronsUpDown,
  KeyRound,
  LayoutDashboard,
  Library,
  Loader2,
  LogOut,
  Sparkles,
} from "lucide-react"
import { AgentsPage } from "@/components/AgentsPage"
import { AgentWorkspace } from "@/components/AgentWorkspace"
import { ApiKeysPage } from "@/components/ApiKeysPage"
import { KnowledgeBasesPage } from "@/components/KnowledgeBasesPage"
import { KnowledgeBaseDetailPage } from "@/components/KnowledgeBaseDetailPage"
import { OverviewPage } from "@/components/OverviewPage"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { cn } from "@/lib/utils"
import { api, type Agent, type KnowledgeBase, type Me } from "@/lib/api"
import { navigateTo, pathForView, useRoute, type PageView } from "@/lib/router"

const navItems: {
  key: PageView
  label: string
  description: string
  icon: typeof Bot
}[] = [
  { key: "overview", label: "总览", description: "工作区概览", icon: LayoutDashboard },
  { key: "agents", label: "智能体", description: "项目与对话", icon: Bot },
  { key: "knowledge", label: "知识库", description: "文件与资料", icon: Library },
  { key: "api-keys", label: "API 密钥", description: "开放接口", icon: KeyRound },
]

function initials(value: string) {
  return (value.slice(0, 2) || "MR").toUpperCase()
}

export function AppShell({ user, onLogout }: { user: Me; onLogout: () => void }) {
  const route = useRoute()
  const [loadedAgent, setLoadedAgent] = useState<Agent | null>(null)
  const [agentError, setAgentError] = useState<{ id: string; message: string } | null>(null)
  const [loadedKnowledgeBase, setLoadedKnowledgeBase] = useState<KnowledgeBase | null>(null)
  const [knowledgeBaseError, setKnowledgeBaseError] = useState<{
    id: string
    message: string
  } | null>(null)

  const view: PageView =
    route.name === "agents" || route.name === "agent"
      ? "agents"
      : route.name === "knowledge" || route.name === "knowledge-detail"
        ? "knowledge"
        : route.name === "api-keys"
          ? "api-keys"
          : "overview"
  const currentNav = navItems.find((item) => item.key === view) ?? navItems[0]
  const routeAgentId = route.name === "agent" ? route.agentId : ""
  const agent = loadedAgent && loadedAgent.id === routeAgentId ? loadedAgent : null
  const agentLoading =
    Boolean(routeAgentId) && !agent && agentError?.id !== routeAgentId
  const routeKnowledgeBaseId = route.name === "knowledge-detail" ? route.knowledgeBaseId : ""
  const knowledgeBase =
    loadedKnowledgeBase && loadedKnowledgeBase.id === routeKnowledgeBaseId
      ? loadedKnowledgeBase
      : null
  const knowledgeBaseLoading =
    Boolean(routeKnowledgeBaseId) &&
    !knowledgeBase &&
    knowledgeBaseError?.id !== routeKnowledgeBaseId

  useEffect(() => {
    if (route.name === "login") {
      navigateTo(pathForView.overview, { replace: true })
    }
  }, [route.name])

  useEffect(() => {
    if (!routeAgentId || loadedAgent?.id === routeAgentId) return
    let cancelled = false
    api
      .agent(routeAgentId)
      .then((found) => {
        if (cancelled) return
        setLoadedAgent(found)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setAgentError({
          id: routeAgentId,
          message: err instanceof Error ? err.message : "加载智能体失败",
        })
      })
    return () => {
      cancelled = true
    }
  }, [routeAgentId, loadedAgent])

  useEffect(() => {
    if (!routeKnowledgeBaseId || loadedKnowledgeBase?.id === routeKnowledgeBaseId) return
    let cancelled = false
    api
      .knowledgeBase(routeKnowledgeBaseId)
      .then((found) => {
        if (cancelled) return
        setLoadedKnowledgeBase(found)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setKnowledgeBaseError({
          id: routeKnowledgeBaseId,
          message: err instanceof Error ? err.message : "加载知识库失败",
        })
      })
    return () => {
      cancelled = true
    }
  }, [routeKnowledgeBaseId, loadedKnowledgeBase])

  function navigate(next: PageView) {
    navigateTo(pathForView[next])
  }

  function openAgent(next: Agent) {
    setLoadedAgent(next)
    navigateTo(`/agents/${encodeURIComponent(next.id)}`)
  }

  function openKnowledgeBase(next: KnowledgeBase) {
    setLoadedKnowledgeBase(next)
    navigateTo(`/knowledge/${encodeURIComponent(next.id)}`)
  }

  function closeAgent() {
    navigateTo(pathForView.agents)
  }

  const userMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton
          size="lg"
          className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
        >
          <Avatar className="size-8 rounded-lg">
            <AvatarFallback className="rounded-lg bg-primary/10 text-xs font-semibold text-primary">
              {initials(user.email)}
            </AvatarFallback>
          </Avatar>
          <div className="grid flex-1 text-start text-sm leading-tight">
            <span className="truncate font-semibold">{user.email.split("@")[0]}</span>
            <span className="truncate text-xs text-muted-foreground">{user.email}</span>
          </div>
          <ChevronsUpDown className="ms-auto size-4" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56" side="right" align="end" sideOffset={8}>
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">{user.email.split("@")[0]}</span>
            <span className="text-xs text-muted-foreground">{user.email}</span>
            <span className="mt-1 w-fit rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
              {user.system_role}
            </span>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => navigate("api-keys")}>
            <KeyRound className="size-4" />
            API 密钥
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onLogout}>
          <LogOut className="size-4" />
          退出登录
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <SidebarProvider defaultOpen>
      <Sidebar collapsible="icon" variant="sidebar">
        <SidebarHeader className="h-16 shrink-0 justify-center border-b border-sidebar-border/80 px-2 py-0">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" className="gap-3" asChild>
                <button type="button" onClick={() => navigate("overview")} className="text-start">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/70 text-primary-foreground shadow-sm">
                    <Sparkles className="size-4" />
                  </div>
                  <div className="grid flex-1 leading-tight">
                    <span className="truncate text-sm font-semibold tracking-tight">minRAG</span>
                    <span className="truncate text-[11px] text-muted-foreground">Agent workspace</span>
                  </div>
                </button>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>工作区</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {navItems.map((item) => {
                  const Icon = item.icon
                  return (
                    <SidebarMenuItem key={item.key}>
                      <SidebarMenuButton
                        isActive={view === item.key}
                        tooltip={item.label}
                        onClick={() => navigate(item.key)}
                      >
                        <Icon />
                        <span>{item.label}</span>
                        {view === item.key ? (
                          <span className="ms-auto size-1.5 rounded-full bg-primary" />
                        ) : null}
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          <SidebarGroup className="mt-auto">
            <SidebarGroupLabel>提示</SidebarGroupLabel>
            <SidebarGroupContent>
              <div className="rounded-xl border border-sidebar-border/80 bg-sidebar-accent/50 p-3 text-xs leading-relaxed text-muted-foreground group-data-[collapsible=icon]:hidden">
                <div className="mb-1 flex items-center gap-1.5 font-medium text-sidebar-foreground">
                  <Sparkles className="size-3.5 text-primary" />
                  Codex App Server
                </div>
                每个智能体拥有独立项目目录，支持多会话并行。
              </div>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="pb-3">
          <SidebarMenu>
            <SidebarMenuItem>{userMenu}</SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>

      <SidebarInset className="h-svh min-w-0 overflow-hidden">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-border/80 bg-background/85 px-4 backdrop-blur-xl md:px-6">
          <SidebarTrigger className="-ms-1" />
          <Breadcrumb className="min-w-0">
            <BreadcrumbList>
              <BreadcrumbItem className="hidden sm:block">
                <BreadcrumbLink asChild className="cursor-pointer text-xs font-medium">
                  <button type="button" onClick={() => navigate("overview")}>
                    minRAG
                  </button>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="hidden sm:block" />
              <BreadcrumbItem>
                {agent || route.name === "knowledge-detail" ? (
                  <BreadcrumbLink asChild className="cursor-pointer text-sm font-medium">
                    <button
                      type="button"
                      onClick={() => navigate(agent ? "agents" : "knowledge")}
                    >
                      {currentNav.label}
                    </button>
                  </BreadcrumbLink>
                ) : (
                  <BreadcrumbPage className="truncate text-sm font-medium">{currentNav.label}</BreadcrumbPage>
                )}
              </BreadcrumbItem>
              {agent ? (
                <>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem className="min-w-0">
                    <BreadcrumbPage className="truncate text-sm font-medium">{agent.name}</BreadcrumbPage>
                  </BreadcrumbItem>
                </>
              ) : null}
              {route.name === "knowledge-detail" ? (
                <>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem className="min-w-0">
                    <BreadcrumbPage className="truncate text-sm font-medium">
                      {knowledgeBase?.name ?? "知识库详情"}
                    </BreadcrumbPage>
                  </BreadcrumbItem>
                </>
              ) : null}
            </BreadcrumbList>
          </Breadcrumb>
          <div className="flex-1" />
          <Button
            variant="outline"
            size="sm"
            className="hidden gap-2 rounded-full sm:inline-flex"
            onClick={() => navigate("api-keys")}
          >
            <KeyRound className="size-3.5" />
            OpenAI API
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="rounded-full">
                <Avatar className="size-8">
                  <AvatarFallback className="bg-primary/10 text-[11px] font-semibold text-primary">
                    {initials(user.email)}
                  </AvatarFallback>
                </Avatar>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-medium">{user.email.split("@")[0]}</span>
                  <span className="text-xs text-muted-foreground">{user.email}</span>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onLogout}>
                <LogOut className="size-4" />
                退出登录
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        <main
          className={cn(
            "min-h-0 flex-1",
            agent || knowledgeBase
              ? "overflow-hidden p-3 md:p-4"
              : "overflow-y-auto p-4 md:p-6 lg:p-8",
          )}
        >
          {view === "overview" ? (
            <OverviewPage onOpenAgent={openAgent} onNavigate={navigate} />
          ) : null}
          {view === "agents" ? (
            routeAgentId ? (
              agent && agent.id === routeAgentId ? (
                <AgentWorkspace key={agent.id} agent={agent} onBack={closeAgent} />
              ) : agentLoading ? (
                <div className="flex h-full items-center justify-center">
                  <Loader2 className="size-6 animate-spin text-muted-foreground" />
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
                  <p>{agentError?.message || "智能体不存在或已被归档"}</p>
                  <Button variant="outline" onClick={() => navigate("agents")}>
                    返回智能体列表
                  </Button>
                </div>
              )
            ) : (
              <AgentsPage onOpenAgent={openAgent} />
            )
          ) : null}
          {view === "knowledge" ? (
            routeKnowledgeBaseId ? (
              knowledgeBase && knowledgeBase.id === routeKnowledgeBaseId ? (
                <KnowledgeBaseDetailPage
                  key={knowledgeBase.id}
                  kb={knowledgeBase}
                  onBack={() => navigate("knowledge")}
                />
              ) : knowledgeBaseLoading ? (
                <div className="flex h-full items-center justify-center">
                  <Loader2 className="size-6 animate-spin text-muted-foreground" />
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
                  <p>{knowledgeBaseError?.message || "知识库不存在或已被归档"}</p>
                  <Button variant="outline" onClick={() => navigate("knowledge")}>
                    返回知识库列表
                  </Button>
                </div>
              )
            ) : (
              <KnowledgeBasesPage onOpenKnowledgeBase={openKnowledgeBase} />
            )
          ) : null}
          {view === "api-keys" ? <ApiKeysPage /> : null}
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}
