import { useState } from "react"
import { Bot, KeyRound, LayoutDashboard, Library, LogOut, Menu } from "lucide-react"
import { AgentsPage } from "@/components/AgentsPage"
import { AgentWorkspace } from "@/components/AgentWorkspace"
import { ApiKeysPage } from "@/components/ApiKeysPage"
import { KnowledgeBasesPage } from "@/components/KnowledgeBasesPage"
import { OverviewPage } from "@/components/OverviewPage"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { cn } from "@/lib/utils"
import type { Agent, Me } from "@/lib/api"

type View = "overview" | "agents" | "knowledge" | "api-keys"

const navItems: { key: View; label: string; icon: typeof Bot }[] = [
  { key: "overview", label: "总览", icon: LayoutDashboard },
  { key: "agents", label: "智能体", icon: Bot },
  { key: "knowledge", label: "知识库", icon: Library },
  { key: "api-keys", label: "API 密钥", icon: KeyRound },
]

export function AppShell({ user, onLogout }: { user: Me; onLogout: () => void }) {
  const [view, setView] = useState<View>("overview")
  const [agent, setAgent] = useState<Agent | null>(null)
  const [mobileOpen, setMobileOpen] = useState(false)

  const title = navItems.find((item) => item.key === view)?.label ?? "总览"

  function navigate(next: View) {
    setView(next)
    if (next !== "agents") setAgent(null)
    setMobileOpen(false)
  }

  function openAgent(next: Agent) {
    setAgent(next)
    setView("agents")
  }

  const sidebar = (
    <div className="flex h-full flex-col gap-4 p-4">
      <div className="flex items-center gap-2 px-2 py-1">
        <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Bot className="size-4" />
        </div>
        <div className="leading-tight">
          <div className="text-sm font-semibold">minRAG</div>
          <div className="text-xs text-muted-foreground">智能体工作区</div>
        </div>
      </div>
      <Separator />
      <nav className="flex flex-1 flex-col gap-1">
        {navItems.map((item) => {
          const Icon = item.icon
          const active = view === item.key
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigate(item.key)}
              className={cn(
                "flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                active
                  ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                  : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
              )}
            >
              <Icon className="size-4" />
              {item.label}
            </button>
          )
        })}
      </nav>
      <Separator />
      <div className="flex items-center gap-2 rounded-lg px-2 py-1">
        <Avatar className="size-8">
          <AvatarFallback className="bg-primary/10 text-xs text-primary">
            {(user.email.slice(0, 2) || "MR").toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium">{user.email}</div>
          <div className="text-[11px] text-muted-foreground">{user.system_role}</div>
        </div>
        <Button variant="ghost" size="icon" onClick={onLogout} title="退出登录">
          <LogOut className="size-4" />
        </Button>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-full bg-background">
      <aside className="hidden w-60 shrink-0 border-r border-sidebar-border bg-sidebar md:block">
        {sidebar}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b bg-card px-4 md:px-6">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden">
                <Menu className="size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 bg-sidebar p-0">
              <SheetTitle className="sr-only">导航</SheetTitle>
              {sidebar}
            </SheetContent>
          </Sheet>
          <h1 className="text-sm font-semibold">{title}</h1>
          <div className="flex-1" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="gap-2">
                <Avatar className="size-6">
                  <AvatarFallback className="bg-primary/10 text-[10px] text-primary">
                    {(user.email.slice(0, 2) || "MR").toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <span className="hidden text-xs text-muted-foreground sm:inline">{user.email}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>{user.email}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onLogout}>
                <LogOut className="size-4" />
                退出登录
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
          {view === "overview" ? (
            <OverviewPage onOpenAgent={openAgent} onNavigate={navigate} />
          ) : null}
          {view === "agents" ? (
            agent ? (
              <AgentWorkspace
                agent={agent}
                onBack={() => setAgent(null)}
                onUpdated={setAgent}
              />
            ) : (
              <AgentsPage onOpenAgent={openAgent} />
            )
          ) : null}
          {view === "knowledge" ? <KnowledgeBasesPage /> : null}
          {view === "api-keys" ? <ApiKeysPage /> : null}
        </main>
      </div>
    </div>
  )
}
