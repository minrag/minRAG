import { useEffect, useState } from "react"
import {
  ArrowUpRight,
  Bot,
  ChevronDown,
  Loader2,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { PageHeader } from "@/components/PageHeader"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { api, type Agent, type KnowledgeBase, type ModelProfile } from "@/lib/api"

export function AgentsPage({ onOpenAgent }: { onOpenAgent: (agent: Agent) => void }) {
  const [agents, setAgents] = useState<Agent[]>([])
  const [models, setModels] = useState<ModelProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
  const [archiveTarget, setArchiveTarget] = useState<Agent | null>(null)
  const [settingsTarget, setSettingsTarget] = useState<Agent | null>(null)
  const [settingsName, setSettingsName] = useState("")
  const [settingsInstructions, setSettingsInstructions] = useState("")
  const [settingsModelId, setSettingsModelId] = useState("default")
  const [settingsKbs, setSettingsKbs] = useState<KnowledgeBase[]>([])
  const [settingsLinkedIds, setSettingsLinkedIds] = useState<string[]>([])
  const [settingsInitialLinkedIds, setSettingsInitialLinkedIds] = useState<string[]>([])
  const [settingsLoading, setSettingsLoading] = useState(false)
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [createKbs, setCreateKbs] = useState<KnowledgeBase[]>([])
  const [createKbIds, setCreateKbIds] = useState<string[]>([])
  const [createLoadingKbs, setCreateLoadingKbs] = useState(false)
  const [name, setName] = useState("")
  const [instructions, setInstructions] = useState("")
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

  async function openCreate() {
    setCreateOpen(true)
    setCreateKbIds([])
    setCreateLoadingKbs(true)
    try {
      setCreateKbs(await api.knowledgeBases())
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "加载知识库失败")
    } finally {
      setCreateLoadingKbs(false)
    }
  }

  async function createAgent(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      const agent = await api.createAgent({
        name: name.trim(),
        instructions,
        model_id: modelId === "default" ? "" : modelId,
      })
      let bindFailed = false
      for (const kbId of createKbIds) {
        try {
          await api.bindKnowledgeBase(agent.id, kbId)
        } catch {
          bindFailed = true
        }
      }
      toast.success(bindFailed ? "智能体已创建，部分知识库关联失败" : "智能体已创建")
      setCreateOpen(false)
      setName("")
      setInstructions("")
      setModelId("default")
      setCreateKbIds([])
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

  async function openSettings(agent: Agent) {
    setSettingsTarget(agent)
    setSettingsName(agent.name)
    setSettingsInstructions(agent.instructions)
    setSettingsModelId(agent.model_id || "default")
    setSettingsKbs([])
    setSettingsLinkedIds([])
    setSettingsInitialLinkedIds([])
    setSettingsLoading(true)
    try {
      const [knowledgeBases, linked] = await Promise.all([
        api.knowledgeBases(),
        api.agentKnowledgeBases(agent.id),
      ])
      const linkedIds = linked.map((kb) => kb.id)
      setSettingsKbs(knowledgeBases)
      setSettingsLinkedIds(linkedIds)
      setSettingsInitialLinkedIds(linkedIds)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "加载智能体设置失败")
    } finally {
      setSettingsLoading(false)
    }
  }

  async function saveSettings(event: React.FormEvent) {
    event.preventDefault()
    if (!settingsTarget) return
    const name = settingsName.trim()
    if (!name) return
    setSettingsSaving(true)
    try {
      await api.updateAgent(settingsTarget.id, {
        name,
        instructions: settingsInstructions,
        model_id: settingsModelId === "default" ? "" : settingsModelId,
      })
      const desired = new Set(settingsLinkedIds)
      const initial = new Set(settingsInitialLinkedIds)
      for (const id of settingsLinkedIds) {
        if (!initial.has(id)) await api.bindKnowledgeBase(settingsTarget.id, id)
      }
      for (const id of settingsInitialLinkedIds) {
        if (!desired.has(id)) await api.unbindKnowledgeBase(settingsTarget.id, id)
      }
      await refresh()
      setSettingsTarget(null)
      toast.success("智能体设置已保存")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存设置失败")
    } finally {
      setSettingsSaving(false)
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
        description="每个智能体都是独立项目：拥有自己的工作目录、系统提示词与会话。"
        icon={Bot}
        actions={
          <Button onClick={() => void openCreate()}>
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
              <Button onClick={() => void openCreate()}>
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
              className="group pb-3 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
            >
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-lg text-start outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  title={`进入 ${agent.name}`}
                  aria-label={`进入智能体 ${agent.name}`}
                  onClick={() => onOpenAgent(agent)}
                >
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary/15 to-primary/5 text-primary ring-1 ring-primary/10">
                    <Bot className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">{agent.name}</CardTitle>
                    <CardDescription className="mt-1 line-clamp-2 min-h-10 leading-relaxed">
                      {agent.instructions || "未设置系统提示词"}
                    </CardDescription>
                  </div>
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="shrink-0 text-muted-foreground">
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => onOpenAgent(agent)}>打开工作区</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void openSettings(agent)}>
                      <Settings className="size-4" />
                      智能体设置
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onClick={() => setArchiveTarget(agent)}>
                      <Trash2 className="size-4" />
                      归档
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </CardHeader>
              <CardContent className="mt-auto flex items-center justify-between gap-2 pt-1">
                <Badge variant="secondary" className="max-w-[70%] truncate rounded-full">
                  {modelNames.get(agent.model_id) ?? "默认模型"}
                </Badge>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => void openSettings(agent)}>
                    <Settings className="size-3.5" />
                    设置
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => onOpenAgent(agent)}>
                    进入
                    <ArrowUpRight className="size-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={settingsTarget !== null} onOpenChange={(open) => !open && setSettingsTarget(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <form onSubmit={saveSettings}>
            <DialogHeader>
              <DialogTitle>智能体设置</DialogTitle>
              <DialogDescription>修改名称、系统提示词、模型和知识库关联。</DialogDescription>
            </DialogHeader>
            <FieldGroup className="py-4">
              <Field>
                <FieldLabel htmlFor="agent-settings-name">名称</FieldLabel>
                <Input
                  id="agent-settings-name"
                  value={settingsName}
                  onChange={(event) => setSettingsName(event.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="agent-settings-instructions">系统提示词</FieldLabel>
                <Textarea
                  id="agent-settings-instructions"
                  value={settingsInstructions}
                  onChange={(event) => setSettingsInstructions(event.target.value)}
                  placeholder="描述智能体的角色和工作方式"
                  rows={5}
                />
              </Field>
              <Field>
                <FieldLabel>模型</FieldLabel>
                <Select value={settingsModelId} onValueChange={setSettingsModelId}>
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
              <Field>
                <FieldLabel>知识库</FieldLabel>
                <KnowledgeBasePicker
                  knowledgeBases={settingsKbs}
                  selectedIds={settingsLinkedIds}
                  onChange={setSettingsLinkedIds}
                  loading={settingsLoading}
                />
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSettingsTarget(null)}>
                取消
              </Button>
              <Button type="submit" disabled={settingsSaving || !settingsName.trim()}>
                {settingsSaving ? <Loader2 className="size-4 animate-spin" /> : null}
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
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
              <Field>
                <FieldLabel>知识库</FieldLabel>
                <KnowledgeBasePicker
                  knowledgeBases={createKbs}
                  selectedIds={createKbIds}
                  onChange={setCreateKbIds}
                  loading={createLoadingKbs}
                />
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

function KnowledgeBasePicker({
  knowledgeBases,
  selectedIds,
  onChange,
  loading,
}: {
  knowledgeBases: KnowledgeBase[]
  selectedIds: string[]
  onChange: (ids: string[]) => void
  loading: boolean
}) {
  const [open, setOpen] = useState(false)
  const selected = knowledgeBases.filter((kb) => selectedIds.includes(kb.id))
  const visibleChips = selected.slice(0, 5)
  const hiddenCount = selected.length - visibleChips.length

  function toggle(id: string) {
    onChange(
      selectedIds.includes(id)
        ? selectedIds.filter((item) => item !== id)
        : [...selectedIds, id],
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className="w-full justify-between font-normal"
            disabled={loading}
          >
            <span className={selected.length === 0 ? "truncate text-muted-foreground" : "truncate"}>
              {loading
                ? "加载知识库…"
                : selected.length === 0
                  ? "选择知识库（可多选）"
                  : `已选择 ${selected.length} 个知识库`}
            </span>
            {loading ? (
              <Loader2 className="size-4 shrink-0 animate-spin" />
            ) : (
              <ChevronDown className="size-4 shrink-0 opacity-50" />
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-(--radix-popover-trigger-width) min-w-64 gap-0 p-0"
        >
          <Command>
            <CommandInput placeholder="搜索知识库…" />
            <CommandList className="max-h-56">
              <CommandEmpty>
                {knowledgeBases.length === 0
                  ? "还没有知识库，请先在知识库页面创建。"
                  : "没有匹配的知识库。"}
              </CommandEmpty>
              <CommandGroup>
                {knowledgeBases.map((kb) => {
                  const checked = selectedIds.includes(kb.id)
                  return (
                    <CommandItem
                      key={kb.id}
                      value={`${kb.name} ${kb.id}`}
                      data-checked={checked}
                      onSelect={() => toggle(kb.id)}
                    >
                      <span className="truncate">{kb.name}</span>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            </CommandList>
          </Command>
          <div className="flex items-center justify-between border-t px-3 py-2">
            <span className="text-xs text-muted-foreground">已选 {selected.length} 个</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs"
              disabled={selected.length === 0}
              onClick={() => onChange([])}
            >
              清空
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {selected.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {visibleChips.map((kb) => (
            <Badge key={kb.id} variant="secondary" className="gap-1 rounded-full py-0.5 ps-2.5 pe-1">
              <span className="max-w-40 truncate">{kb.name}</span>
              <button
                type="button"
                aria-label={`移除 ${kb.name}`}
                className="rounded-full p-0.5 transition-colors hover:bg-foreground/10"
                onClick={() => toggle(kb.id)}
              >
                <X className="size-3" />
              </button>
            </Badge>
          ))}
          {hiddenCount > 0 ? (
            <Badge variant="outline" className="rounded-full py-0.5">
              +{hiddenCount}
            </Badge>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
