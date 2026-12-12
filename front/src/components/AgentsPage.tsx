import { useEffect, useState } from "react"
import { ArrowUpRight, Bot, Loader2, MoreHorizontal, Plus, Search, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { PageHeader } from "@/components/PageHeader"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { api, type Agent, type ModelProfile } from "@/lib/api"

export function AgentsPage({ onOpenAgent }: { onOpenAgent: (agent: Agent) => void }) {
  const [agents, setAgents] = useState<Agent[]>([])
  const [models, setModels] = useState<ModelProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
  const [archiveTarget, setArchiveTarget] = useState<Agent | null>(null)
  const [name, setName] = useState("")
  const [instructions, setInstructions] = useState("")
  const [skill, setSkill] = useState("")
  const [modelId, setModelId] = useState("default")
  const [saving, setSaving] = useState(false)
  const [query, setQuery] = useState("")

  async function refresh() {
    const [agentList, modelList] = await Promise.all([api.agents(), api.models()])
    setAgents(agentList)
    setModels(modelList)
  }

  useEffect(() => {
    let cancelled = false
    Promise.all([api.agents(), api.models()])
      .then(([agentList, modelList]) => {
        if (cancelled) return
        setAgents(agentList)
        setModels(modelList)
      })
      .catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : "加载失败")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function createAgent(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      const agent = await api.createAgent({
        name: name.trim(),
        instructions,
        skill,
        model_id: modelId === "default" ? "" : modelId,
      })
      toast.success("智能体已创建")
      setCreateOpen(false)
      setName("")
      setInstructions("")
      setSkill("")
      setModelId("default")
      await refresh()
      onOpenAgent(agent)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "创建失败")
    } finally {
      setSaving(false)
    }
  }

  async function archiveAgent() {
    if (!archiveTarget) return
    try {
      await api.archiveAgent(archiveTarget.id)
      toast.success("智能体已归档")
      setArchiveTarget(null)
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "归档失败")
    }
  }

  const modelNames = new Map(models.map((model) => [model.id, model.name]))
  const keyword = query.trim().toLowerCase()
  const filteredAgents = keyword
    ? agents.filter(
        (agent) =>
          agent.name.toLowerCase().includes(keyword) ||
          agent.instructions.toLowerCase().includes(keyword),
      )
    : agents

  return (
    <div className="animate-fade-up mx-auto flex w-full max-w-7xl flex-col gap-6">
      <PageHeader
        eyebrow="Agents"
        title="智能体"
        description="每个智能体都是独立项目：拥有自己的工作目录、系统提示词、Skill 与会话。"
        icon={Bot}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" />
            新建智能体
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute inset-s-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索智能体或提示词…"
            className="bg-card ps-9"
          />
        </div>
        <Badge variant="outline" className="rounded-full px-3 py-1">
          {filteredAgents.length} 个项目
        </Badge>
      </div>

      {loading ? (
        <div className="flex h-40 items-center justify-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : agents.length === 0 ? (
        <Card>
          <CardContent className="py-12">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Bot />
                </EmptyMedia>
                <EmptyTitle>还没有智能体</EmptyTitle>
                <EmptyDescription>创建一个项目，设置名称、系统提示词和模型。</EmptyDescription>
              </EmptyHeader>
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="size-4" />
                新建智能体
              </Button>
            </Empty>
          </CardContent>
        </Card>
      ) : filteredAgents.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            没有找到匹配的智能体。
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filteredAgents.map((agent) => (
            <Card
              key={agent.id}
              className="group transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
            >
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary/15 to-primary/5 text-primary ring-1 ring-primary/10">
                    <Bot className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">{agent.name}</CardTitle>
                    <CardDescription className="mt-1 line-clamp-2 min-h-10 leading-relaxed">
                      {agent.instructions || "未设置系统提示词"}
                    </CardDescription>
                  </div>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="shrink-0 text-muted-foreground">
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => onOpenAgent(agent)}>打开工作区</DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onClick={() => setArchiveTarget(agent)}>
                      <Trash2 className="size-4" />
                      归档
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </CardHeader>
              <CardContent className="flex items-center justify-between gap-2 pt-1">
                <Badge variant="secondary" className="max-w-[70%] truncate rounded-full">
                  {modelNames.get(agent.model_id) ?? "默认模型"}
                </Badge>
                <Button variant="ghost" size="sm" onClick={() => onOpenAgent(agent)}>
                  进入
                  <ArrowUpRight className="size-3.5" />
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <form onSubmit={createAgent}>
            <DialogHeader>
              <DialogTitle>新建智能体</DialogTitle>
              <DialogDescription>创建后会自动生成独立的工作目录。</DialogDescription>
            </DialogHeader>
            <FieldGroup className="py-4">
              <Field>
                <FieldLabel htmlFor="agent-name">名称</FieldLabel>
                <Input
                  id="agent-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="例如：资料助手"
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="agent-instructions">系统提示词</FieldLabel>
                <Textarea
                  id="agent-instructions"
                  value={instructions}
                  onChange={(event) => setInstructions(event.target.value)}
                  placeholder="描述智能体的角色和工作方式"
                  rows={4}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="agent-skill">系统 Skill（SKILL.md）</FieldLabel>
                <Textarea
                  id="agent-skill"
                  value={skill}
                  onChange={(event) => setSkill(event.target.value)}
                  placeholder="可选。保存为 Agent 工作目录下的 .codex/skills/minrag-agent/SKILL.md"
                  rows={5}
                />
              </Field>
              <Field>
                <FieldLabel>模型</FieldLabel>
                <Select value={modelId} onValueChange={setModelId}>
                  <SelectTrigger>
                    <SelectValue placeholder="默认模型" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">使用全局默认模型</SelectItem>
                    {models.map((model) => (
                      <SelectItem key={model.id} value={model.id}>
                        {model.name} ({model.model})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={saving || !name.trim()}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                创建
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={archiveTarget !== null} onOpenChange={(open) => !open && setArchiveTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>归档智能体</DialogTitle>
            <DialogDescription>
              归档后该智能体不再出现在列表中，已有会话和历史仍然保留。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setArchiveTarget(null)}>
              取消
            </Button>
            <Button variant="destructive" onClick={archiveAgent}>
              归档
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
