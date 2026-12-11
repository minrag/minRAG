import { useEffect, useState } from "react"
import { ArrowRight, Bot, Library, Loader2, Sparkles } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { api, type Agent, type KnowledgeBase, type ModelProfile } from "@/lib/api"

export function OverviewPage({
  onOpenAgent,
  onNavigate,
}: {
  onOpenAgent: (agent: Agent) => void
  onNavigate: (view: "agents" | "knowledge" | "api-keys") => void
}) {
  const [agents, setAgents] = useState<Agent[]>([])
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([])
  const [models, setModels] = useState<ModelProfile[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    Promise.all([api.agents(), api.knowledgeBases(), api.models()])
      .then(([agentList, kbList, modelList]) => {
        if (cancelled) return
        setAgents(agentList)
        setKnowledgeBases(kbList)
        setModels(modelList)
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

  if (loading) {
    return (
      <div className="flex h-48 items-center justify-center">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold tracking-tight">欢迎使用 minRAG</h2>
        <p className="text-sm text-muted-foreground">
          每个智能体拥有独立的工作目录、会话和知识库，推理由 Codex App Server 执行。
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>智能体</CardDescription>
            <CardTitle className="text-2xl">{agents.length}</CardTitle>
          </CardHeader>
          <CardContent>
            <Button variant="ghost" size="sm" className="px-0" onClick={() => onNavigate("agents")}>
              管理智能体 <ArrowRight className="size-3.5" />
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>知识库</CardDescription>
            <CardTitle className="text-2xl">{knowledgeBases.length}</CardTitle>
          </CardHeader>
          <CardContent>
            <Button variant="ghost" size="sm" className="px-0" onClick={() => onNavigate("knowledge")}>
              管理知识库 <ArrowRight className="size-3.5" />
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>可用模型</CardDescription>
            <CardTitle className="text-2xl">{models.length}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-1">
              {models.slice(0, 2).map((model) => (
                <Badge key={model.id} variant="secondary">
                  {model.name}
                </Badge>
              ))}
              {models.length > 2 ? <Badge variant="outline">+{models.length - 2}</Badge> : null}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">最近智能体</CardTitle>
          <CardDescription>选择一个智能体进入工作区，开始对话或关联资料。</CardDescription>
        </CardHeader>
        <CardContent>
          {agents.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Bot />
                </EmptyMedia>
                <EmptyTitle>还没有智能体</EmptyTitle>
                <EmptyDescription>创建第一个智能体，为它设置指令和模型。</EmptyDescription>
              </EmptyHeader>
              <Button onClick={() => onNavigate("agents")}>
                <Sparkles className="size-4" />
                创建智能体
              </Button>
            </Empty>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {agents.slice(0, 6).map((agent) => (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => onOpenAgent(agent)}
                  className="flex flex-col gap-2 rounded-xl border bg-background p-4 text-left transition-colors hover:border-primary/40 hover:bg-accent/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">{agent.name}</span>
                    <Badge variant="outline">
                      {modelNames.get(agent.model_profile_id) ?? "默认模型"}
                    </Badge>
                  </div>
                  <p className="line-clamp-2 text-xs text-muted-foreground">
                    {agent.instructions || "未设置指令"}
                  </p>
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Library className="size-4" /> 知识库
            </CardTitle>
            <CardDescription>上传文档，Agent 在回合中读取授权资料。</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={() => onNavigate("knowledge")}>
              打开知识库
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="size-4" /> OpenAI 兼容接口
            </CardTitle>
            <CardDescription>使用应用 API Key 调用 /v1/chat/completions。</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={() => onNavigate("api-keys")}>
              管理 API 密钥
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
