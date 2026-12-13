import { useEffect, useState } from "react"
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  KeyRound,
  Library,
  Plus,
  Sparkles,
  WandSparkles,
} from "lucide-react"
import { PageHeader } from "@/components/PageHeader"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { api, type Agent, type ModelProfile } from "@/lib/api"

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
  onClick,
}: {
  label: string
  value: number
  hint: string
  icon: typeof Bot
  tone: string
  onClick?: () => void
}) {
  const body = (
    <>
      <CardHeader className="flex flex-row items-start justify-between gap-3 pb-1">
        <div>
          <CardDescription className="text-xs font-medium tracking-wide uppercase">{label}</CardDescription>
          <CardTitle className="mt-2 text-3xl tabular-nums">{value}</CardTitle>
        </div>
        <div className={`flex size-10 items-center justify-center rounded-xl ${tone}`}>
          <Icon className="size-5" />
        </div>
      </CardHeader>
      <CardContent className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{hint}</p>
        {onClick ? (
          <ArrowRight className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" />
        ) : null}
      </CardContent>
    </>
  )

  if (!onClick) {
    return <Card className="relative overflow-hidden">{body}</Card>
  }

  return (
    <Card className="relative overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
      <button
        type="button"
        onClick={onClick}
        className="block w-full cursor-pointer text-start outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        aria-label={`打开${label}`}
      >
        {body}
      </button>
    </Card>
  )
}

export function OverviewPage({
  onOpenAgent,
  onNavigate,
}: {
  onOpenAgent: (agent: Agent) => void
  onNavigate: (view: "agents" | "knowledge" | "api-keys") => void
}) {
  const [agents, setAgents] = useState<Agent[]>([])
  const [agentTotal, setAgentTotal] = useState(0)
  const [knowledgeBaseTotal, setKnowledgeBaseTotal] = useState(0)
  const [models, setModels] = useState<ModelProfile[]>([])
  const [apiKeyTotal, setApiKeyTotal] = useState(0)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      api.agents({ limit: 6 }),
      api.knowledgeBases({ limit: 1 }),
      api.models(),
      api.apiKeys({ limit: 1 }),
    ])
      .then(([agentPage, kbPage, modelList, keyPage]) => {
        if (cancelled) return
        setAgents(agentPage.items)
        setAgentTotal(agentPage.total)
        setKnowledgeBaseTotal(kbPage.total)
        setModels(modelList)
        setApiKeyTotal(keyPage.active_total)
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const modelNames = new Map(models.map((model) => [model.id, model.name]))
  const activeKeys = apiKeyTotal

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
        <div className="space-y-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-56" />
        </div>
        <Skeleton className="h-56 w-full rounded-2xl" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-36 rounded-xl" />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="animate-fade-up mx-auto flex w-full max-w-7xl flex-col gap-6">
      <PageHeader
        eyebrow="Workspace"
        title="工作台"
        description="管理智能体、知识库与开放接口，所有推理由本机 Codex App Server 执行。"
        icon={WandSparkles}
        actions={
          <>
            <Button variant="outline" onClick={() => onNavigate("knowledge")}>
              <Library className="size-4" />
              知识库
            </Button>
            <Button onClick={() => onNavigate("agents")}>
              <Plus className="size-4" />
              新建智能体
            </Button>
          </>
        }
      />

      <section className="relative overflow-hidden rounded-2xl bg-primary p-6 text-primary-foreground shadow-lg shadow-primary/10 md:p-8">
        <div className="app-grid pointer-events-none absolute inset-0 opacity-20" />
        <div className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full border border-white/15" />
        <div className="pointer-events-none absolute -right-4 -top-12 size-48 rounded-full border border-white/15" />
        <div className="relative z-10 grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-center">
          <div>
            <Badge className="mb-4 border-white/15 bg-white/10 text-white" variant="outline">
              <Sparkles className="size-3" />
              多智能体 · 多会话 · 本地工作区
            </Badge>
            <h2 className="max-w-xl text-2xl font-semibold tracking-tight md:text-3xl">
              让每个智能体成为一个专注的项目。
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/70">
              独立的项目目录、会话与知识库。不同会话并行执行，同一会话保持顺序。
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              <Button
                className="bg-background text-foreground hover:bg-background/90"
                onClick={() => onNavigate("agents")}
              >
                进入智能体
                <ArrowRight className="size-4" />
              </Button>
              <Button
                variant="outline"
                className="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                onClick={() => onNavigate("api-keys")}
              >
                <KeyRound className="size-4" />
                开放接口
              </Button>
            </div>
          </div>
          <div className="hidden rounded-xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm sm:block">
            <div className="flex items-center justify-between text-xs text-white/70">
              <span>运行时概览</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-emerald-300" />
                正常
              </span>
            </div>
            <div className="mt-4 grid gap-3">
              <button
                type="button"
                onClick={() => onNavigate("agents")}
                aria-label="进入智能体列表"
                className="flex w-full cursor-pointer items-center justify-between rounded-lg bg-white/10 px-3 py-2.5 transition-colors hover:bg-white/20"
              >
                <span className="text-sm text-white/80">智能体</span>
                <span className="flex items-center gap-2 text-lg font-semibold tabular-nums">
                  {agentTotal}
                  <ArrowRight className="size-3.5 text-white/60" aria-hidden="true" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate("knowledge")}
                aria-label="进入知识库列表"
                className="flex w-full cursor-pointer items-center justify-between rounded-lg bg-white/10 px-3 py-2.5 transition-colors hover:bg-white/20"
              >
                <span className="text-sm text-white/80">知识库</span>
                <span className="flex items-center gap-2 text-lg font-semibold tabular-nums">
                  {knowledgeBaseTotal}
                  <ArrowRight className="size-3.5 text-white/60" aria-hidden="true" />
                </span>
              </button>
              <div className="flex items-center justify-between rounded-lg bg-white/10 px-3 py-2.5">
                <span className="text-sm text-white/80">可用模型</span>
                <span className="text-lg font-semibold tabular-nums">{models.length}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="智能体"
          value={agentTotal}
          hint="独立项目与工作目录"
          icon={Bot}
          tone="bg-primary/10 text-primary"
          onClick={() => onNavigate("agents")}
        />
        <StatCard
          label="知识库"
          value={knowledgeBaseTotal}
          hint="本地文件与转换结果"
          icon={Library}
          tone="bg-emerald-500/10 text-emerald-700"
          onClick={() => onNavigate("knowledge")}
        />
        <StatCard
          label="可用模型"
          value={models.length}
          hint="由 Codex 运行时选择"
          icon={Sparkles}
          tone="bg-amber-500/10 text-amber-700"
        />
        <StatCard
          label="API 密钥"
          value={activeKeys}
          hint="OpenAI 兼容接口"
          icon={KeyRound}
          tone="bg-sky-500/10 text-sky-700"
          onClick={() => onNavigate("api-keys")}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>最近智能体</CardTitle>
              <CardDescription className="mt-1">选择项目进入工作区，继续最近的对话。</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onNavigate("agents")}>
              全部
              <ArrowUpRight className="size-3.5" />
            </Button>
          </CardHeader>
          <CardContent>
            {agentTotal === 0 ? (
              <Empty className="py-10">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Bot />
                  </EmptyMedia>
                  <EmptyTitle>还没有智能体</EmptyTitle>
                  <EmptyDescription>创建第一个项目，设置名称与系统提示词。</EmptyDescription>
                </EmptyHeader>
                <Button onClick={() => onNavigate("agents")}>
                  <Plus className="size-4" />
                  新建智能体
                </Button>
              </Empty>
            ) : (
              <div className="flex flex-col">
                {agents.slice(0, 6).map((agent, index) => (
                  <div key={agent.id}>
                    {index > 0 ? <Separator /> : null}
                    <button
                      type="button"
                      onClick={() => onOpenAgent(agent)}
                      className="group flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-muted/40"
                    >
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <Bot className="size-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium">{agent.name}</span>
                          <Badge variant="secondary" className="hidden rounded-full sm:inline-flex">
                            {modelNames.get(agent.model_id) ?? "默认模型"}
                          </Badge>
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                          {agent.instructions || "未设置系统提示词"}
                        </p>
                      </div>
                      <ArrowUpRight className="size-4 shrink-0 text-muted-foreground/50 transition-all group-hover:-translate-y-0.5 group-hover:text-primary" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="size-4 text-primary" />
                模型
              </CardTitle>
              <CardDescription>启用中的模型预设。</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {models.length === 0 ? (
                <p className="py-3 text-sm text-muted-foreground">暂未配置模型。</p>
              ) : (
                models.slice(0, 5).map((model) => (
                  <div
                    key={model.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{model.name}</div>
                      <div className="truncate text-[11px] text-muted-foreground">{model.model}</div>
                    </div>
                    <span className="size-2 shrink-0 rounded-full bg-emerald-500" />
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>快捷操作</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Button variant="outline" className="justify-between" onClick={() => onNavigate("knowledge")}>
                <span className="flex items-center gap-2">
                  <Library className="size-4" />
                  管理知识库
                </span>
                <ArrowRight className="size-4 text-muted-foreground" />
              </Button>
              <Button variant="outline" className="justify-between" onClick={() => onNavigate("api-keys")}>
                <span className="flex items-center gap-2">
                  <KeyRound className="size-4" />
                  OpenAI 兼容接口
                </span>
                <ArrowRight className="size-4 text-muted-foreground" />
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
