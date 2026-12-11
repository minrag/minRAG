import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowLeft,
  Download,
  FileText,
  Loader2,
  MessageSquarePlus,
  MoreHorizontal,
  Paperclip,
  RefreshCw,
  Send,
  Settings,
  Square,
  Trash2,
} from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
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
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import {
  api,
  postTurnStream,
  type ActiveRun,
  type Agent,
  type Conversation,
  type KnowledgeBase,
  type KnowledgeFileMeta,
  type Message,
  type ModelProfile,
} from "@/lib/api"

function isTerminal(state: string) {
  return state === "completed" || state === "failed" || state === "cancelled"
}

export function AgentWorkspace({
  agent,
  onBack,
  onUpdated,
}: {
  agent: Agent
  onBack: () => void
  onUpdated: (agent: Agent) => void
}) {
  const [currentAgent, setCurrentAgent] = useState(agent)
  const [models, setModels] = useState<ModelProfile[]>([])
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [linkedKbs, setLinkedKbs] = useState<{ id: string; name: string }[]>([])
  const [allKbs, setAllKbs] = useState<KnowledgeBase[]>([])
  const [conversationKbs, setConversationKbs] = useState<{ id: string; name: string }[]>([])
  const [activeRun, setActiveRun] = useState<ActiveRun | null>(null)
  const [input, setInput] = useState("")
  const [draft, setDraft] = useState("")
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState("")
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [tab, setTab] = useState<"chat" | "files">("chat")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [newConversationOpen, setNewConversationOpen] = useState(false)
  const [newConversationTitle, setNewConversationTitle] = useState("")
  const [linkSelection, setLinkSelection] = useState<string[]>([])
  const [settingsName, setSettingsName] = useState(agent.name)
  const [settingsInstructions, setSettingsInstructions] = useState(agent.instructions)
  const [settingsModel, setSettingsModel] = useState(agent.model_profile_id || "default")
  const [saving, setSaving] = useState(false)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  const linkedIds = useMemo(() => new Set(linkedKbs.map((kb) => kb.id)), [linkedKbs])
  const sharedKbs = useMemo(() => allKbs.filter((kb) => kb.type === "shared"), [allKbs])

  const loadMessages = useCallback(
    async (conversationId: string) => {
      setLoadingMessages(true)
      try {
        const list = await api.messages(currentAgent.id, conversationId)
        setMessages(list)
      } catch (err) {
        setError(err instanceof Error ? err.message : "加载消息失败")
      } finally {
        setLoadingMessages(false)
      }
    },
    [currentAgent.id],
  )

  const refreshActiveRun = useCallback(
    async (conversationId: string): Promise<ActiveRun | null> => {
      try {
        const runs = await api.activeTurns(currentAgent.id, conversationId)
        setActiveRun(runs[0] ?? null)
        return runs[0] ?? null
      } catch {
        setActiveRun(null)
        return null
      }
    },
    [currentAgent.id],
  )

  useEffect(() => {
    let cancelled = false
    Promise.all([api.models(), api.conversations(currentAgent.id), api.agentKnowledgeBases(currentAgent.id), api.knowledgeBases()])
      .then(([modelList, conversationList, linkedList, kbList]) => {
        if (cancelled) return
        setModels(modelList)
        setConversations(conversationList)
        setLinkedKbs(linkedList)
        setAllKbs(kbList)
        setConversation((previous) => previous ?? conversationList[0] ?? null)
      })
      .catch((err: unknown) => {
        toast.error(err instanceof Error ? err.message : "加载工作区失败")
      })
    return () => {
      cancelled = true
    }
  }, [currentAgent.id])

  useEffect(() => {
    if (!conversation) {
      setMessages([])
      setConversationKbs([])
      setActiveRun(null)
      return
    }
    void loadMessages(conversation.id)
    void refreshActiveRun(conversation.id)
    api
      .conversationKnowledgeBases(currentAgent.id, conversation.id)
      .then(setConversationKbs)
      .catch(() => setConversationKbs([]))
  }, [conversation, currentAgent.id, loadMessages, refreshActiveRun])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
  }, [messages, draft])

  useEffect(() => {
    if (!activeRun || !conversation) return
    const timer = window.setInterval(() => {
      void refreshActiveRun(conversation.id).then((run) => {
        if (!run) void loadMessages(conversation.id)
      })
    }, 3000)
    return () => window.clearInterval(timer)
  }, [activeRun, conversation, refreshActiveRun, loadMessages])

  async function sendMessage() {
    const content = input.trim()
    if (!content || streaming) return
    setError("")
    setStreaming(true)
    setInput("")
    const optimistic: Message = {
      id: `local-${Date.now()}`,
      role: "user",
      content,
      created_at: "",
    }
    setMessages((previous) => [...previous, optimistic])
    try {
      let target = conversation
      if (!target) {
        target = await api.createConversation(currentAgent.id, content.slice(0, 24))
        setConversation(target)
        setConversations((previous) => [target as Conversation, ...previous])
      }
      const conversationId = target.id
      let draftText = ""
      await postTurnStream(
        currentAgent.id,
        conversationId,
        content,
        (event) => {
          if (event.state === "running" && event.delta) {
            draftText += event.delta
            setDraft(draftText)
          }
          if (event.state === "queued") {
            setActiveRun({ id: event.id, state: event.state })
          }
          if (event.state === "running") {
            setActiveRun({ id: event.id, state: event.state })
          }
          if (isTerminal(event.state)) {
            setActiveRun(null)
            if (event.text) setDraft(event.text)
            if (event.state !== "completed") {
              setError(event.error || "回合执行失败")
            }
          }
        },
      )
      setDraft("")
      await loadMessages(conversationId)
    } catch (err) {
      setError(err instanceof Error ? err.message : "发送失败")
    } finally {
      setStreaming(false)
      if (conversation) void refreshActiveRun(conversation.id)
      setDraft("")
    }
  }

  async function cancelActiveRun() {
    if (!activeRun) return
    try {
      await api.cancelRun(currentAgent.id, activeRun.id)
      toast.success("已请求取消任务")
      setActiveRun(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "取消失败")
    }
  }

  async function createConversation(event: React.FormEvent) {
    event.preventDefault()
    const title = newConversationTitle.trim()
    if (!title) return
    try {
      const created = await api.createConversation(currentAgent.id, title)
      setConversations((previous) => [created, ...previous])
      setConversation(created)
      setNewConversationOpen(false)
      setNewConversationTitle("")
      setTab("chat")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "创建会话失败")
    }
  }

  async function saveSettings(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      await api.updateAgent(currentAgent.id, {
        name: settingsName.trim(),
        instructions: settingsInstructions,
        model_profile_id: settingsModel === "default" ? "" : settingsModel,
      })
      const updated: Agent = {
        ...currentAgent,
        name: settingsName.trim(),
        instructions: settingsInstructions,
        model_profile_id: settingsModel === "default" ? "" : settingsModel,
      }
      setCurrentAgent(updated)
      onUpdated(updated)
      setSettingsOpen(false)
      toast.success("已保存")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存失败")
    } finally {
      setSaving(false)
    }
  }

  async function saveLinks() {
    const desired = new Set(linkSelection)
    const added = linkSelection.filter((id) => !linkedIds.has(id))
    const removed = linkedKbs.filter((kb) => !desired.has(kb.id)).map((kb) => kb.id)
    setSaving(true)
    try {
      for (const id of added) await api.bindKnowledgeBase(currentAgent.id, id)
      for (const id of removed) await api.unbindKnowledgeBase(currentAgent.id, id)
      const refreshed = await api.agentKnowledgeBases(currentAgent.id)
      setLinkedKbs(refreshed)
      setLinkOpen(false)
      toast.success("资料关联已更新")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "更新关联失败")
    } finally {
      setSaving(false)
    }
  }

  async function archiveAgent() {
    try {
      await api.archiveAgent(currentAgent.id)
      toast.success("智能体已归档")
      setArchiveOpen(false)
      onBack()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "归档失败")
    }
  }

  const modelName = models.find((model) => model.id === currentAgent.model_profile_id)?.name

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="icon" onClick={onBack}>
          <ArrowLeft className="size-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold">{currentAgent.name}</h2>
          <p className="line-clamp-1 text-xs text-muted-foreground">
            {currentAgent.instructions || "未设置指令"}
          </p>
        </div>
        <Badge variant="outline">{modelName ?? "默认模型"}</Badge>
        <Button variant="outline" size="sm" onClick={() => setSettingsOpen(true)}>
          <Settings className="size-4" />
          设置
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem variant="destructive" onClick={() => setArchiveOpen(true)}>
              <Trash2 className="size-4" />
              归档智能体
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        <Card className="flex max-h-[70vh] min-h-0 flex-col">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="text-sm">会话</CardTitle>
            <Button variant="ghost" size="icon" onClick={() => setNewConversationOpen(true)} title="新建会话">
              <MessageSquarePlus className="size-4" />
            </Button>
          </CardHeader>
          <CardContent className="min-h-0 flex-1 p-2">
            <ScrollArea className="h-[52vh] pr-2">
              <div className="flex flex-col gap-1">
                {conversations.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setConversation(item)}
                    className={
                      conversation?.id === item.id
                        ? "rounded-lg bg-accent px-3 py-2 text-left text-sm font-medium"
                        : "rounded-lg px-3 py-2 text-left text-sm text-muted-foreground hover:bg-accent/60"
                    }
                  >
                    <span className="line-clamp-2">{item.title}</span>
                  </button>
                ))}
                {conversations.length === 0 ? (
                  <p className="px-2 py-4 text-xs text-muted-foreground">还没有会话，发送消息会自动创建。</p>
                ) : null}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>

        <Card className="flex min-h-[70vh] min-w-0 flex-col">
          <Tabs value={tab} onValueChange={(value) => setTab(value as "chat" | "files")} className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
              <TabsList>
                <TabsTrigger value="chat">对话</TabsTrigger>
                <TabsTrigger value="files">资料</TabsTrigger>
              </TabsList>
              <div className="flex items-center gap-2">
                {activeRun ? (
                  <Button variant="outline" size="sm" onClick={cancelActiveRun}>
                    <Square className="size-3.5" />
                    取消任务
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="icon"
                  title="刷新"
                  onClick={() => conversation && void loadMessages(conversation.id)}
                >
                  <RefreshCw className="size-4" />
                </Button>
              </div>
            </div>

            <TabsContent value="chat" className="mt-0 flex min-h-0 flex-1 flex-col">
              <ScrollArea className="min-h-0 flex-1">
                <div className="flex flex-col gap-3 p-4">
                  {loadingMessages ? (
                    <div className="flex justify-center py-6">
                      <Loader2 className="size-5 animate-spin text-muted-foreground" />
                    </div>
                  ) : messages.length === 0 && !draft ? (
                    <Empty>
                      <EmptyHeader>
                        <EmptyMedia variant="icon">
                          <Send />
                        </EmptyMedia>
                        <EmptyTitle>开始对话</EmptyTitle>
                        <EmptyDescription>发送第一条消息，智能体会在独立线程中回复。</EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ) : (
                    messages.map((message) => (
                      <div
                        key={message.id}
                        className={
                          message.role === "user"
                            ? "ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-4 py-2 text-sm text-primary-foreground"
                            : "mr-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-bl-sm bg-muted px-4 py-2 text-sm"
                        }
                      >
                        {message.content}
                      </div>
                    ))
                  )}
                  {draft ? (
                    <div className="mr-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-bl-sm bg-muted px-4 py-2 text-sm">
                      {draft}
                      {streaming ? <span className="ml-1 animate-pulse">▍</span> : null}
                    </div>
                  ) : null}
                  <div ref={bottomRef} />
                </div>
              </ScrollArea>

              {error ? (
                <div className="px-4">
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                </div>
              ) : null}

              <div className="border-t p-3">
                <div className="flex items-end gap-2">
                  <Textarea
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault()
                        void sendMessage()
                      }
                    }}
                    placeholder="输入消息，Enter 发送，Shift+Enter 换行"
                    rows={2}
                    disabled={streaming}
                    className="min-h-11 resize-none"
                  />
                  <Button onClick={sendMessage} disabled={streaming || !input.trim()}>
                    {streaming ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                    发送
                  </Button>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="files" className="mt-0 min-h-0 flex-1">
              <ScrollArea className="h-full">
                <div className="flex flex-col gap-4 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-medium">关联资料</h3>
                      <p className="text-xs text-muted-foreground">Agent 专属、会话专属及已绑定的共享知识库。</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => {
                      setLinkSelection(linkedKbs.map((kb) => kb.id))
                      setLinkOpen(true)
                    }}>
                      <Paperclip className="size-4" />
                      关联共享知识库
                    </Button>
                  </div>
                  {[...conversationKbs, ...linkedKbs].length === 0 ? (
                    <Empty>
                      <EmptyHeader>
                        <EmptyMedia variant="icon">
                          <FileText />
                        </EmptyMedia>
                        <EmptyTitle>暂无关联资料</EmptyTitle>
                        <EmptyDescription>在知识库页面创建资料，然后关联到当前 Agent。</EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {conversationKbs.map((kb) => (
                        <KnowledgeBasePreview key={`conv-${kb.id}`} kb={kb} label="会话专属" />
                      ))}
                      {linkedKbs.map((kb) => (
                        <KnowledgeBasePreview key={`linked-${kb.id}`} kb={kb} label="共享" />
                      ))}
                    </div>
                  )}
                </div>
              </ScrollArea>
            </TabsContent>
          </Tabs>
        </Card>
      </div>

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent>
          <form onSubmit={saveSettings}>
            <DialogHeader>
              <DialogTitle>智能体设置</DialogTitle>
              <DialogDescription>修改名称、指令和使用的模型。</DialogDescription>
            </DialogHeader>
            <FieldGroup className="py-4">
              <Field>
                <FieldLabel htmlFor="ws-name">名称</FieldLabel>
                <Input
                  id="ws-name"
                  value={settingsName}
                  onChange={(event) => setSettingsName(event.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="ws-instructions">指令</FieldLabel>
                <Textarea
                  id="ws-instructions"
                  value={settingsInstructions}
                  onChange={(event) => setSettingsInstructions(event.target.value)}
                  rows={5}
                />
              </Field>
              <Field>
                <FieldLabel>模型</FieldLabel>
                <Select value={settingsModel} onValueChange={setSettingsModel}>
                  <SelectTrigger>
                    <SelectValue />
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
              <Button type="button" variant="outline" onClick={() => setSettingsOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={saving || !settingsName.trim()}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={linkOpen} onOpenChange={setLinkOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>关联共享知识库</DialogTitle>
            <DialogDescription>只能绑定当前用户拥有的共享知识库。</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 py-4">
            {sharedKbs.length === 0 ? (
              <p className="text-sm text-muted-foreground">还没有共享知识库。</p>
            ) : (
              sharedKbs.map((kb) => (
                <label
                  key={kb.id}
                  className="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={linkSelection.includes(kb.id)}
                    onChange={(event) => {
                      setLinkSelection((previous) =>
                        event.target.checked
                          ? [...previous, kb.id]
                          : previous.filter((id) => id !== kb.id),
                      )
                    }}
                  />
                  {kb.name}
                </label>
              ))
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLinkOpen(false)}>
              取消
            </Button>
            <Button onClick={saveLinks} disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              保存关联
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={newConversationOpen} onOpenChange={setNewConversationOpen}>
        <DialogContent>
          <form onSubmit={createConversation}>
            <DialogHeader>
              <DialogTitle>新建会话</DialogTitle>
              <DialogDescription>每个会话对应一个独立的 App Server 线程。</DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <Field>
                <FieldLabel htmlFor="conversation-title">标题</FieldLabel>
                <Input
                  id="conversation-title"
                  value={newConversationTitle}
                  onChange={(event) => setNewConversationTitle(event.target.value)}
                  required
                />
              </Field>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNewConversationOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={!newConversationTitle.trim()}>
                创建
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>归档智能体</DialogTitle>
            <DialogDescription>归档后不再出现在列表中，历史会话和文件仍保留。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setArchiveOpen(false)}>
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

function KnowledgeBasePreview({ kb, label }: { kb: { id: string; name: string }; label: string }) {
  const [files, setFiles] = useState<KnowledgeFileMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    let cancelled = false
    api
      .knowledgeFiles(kb.id)
      .then((list) => {
        if (!cancelled) setFiles(list)
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [kb.id])

  return (
    <div className="rounded-xl border">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
        onClick={() => setExpanded((value) => !value)}
      >
        <span className="flex min-w-0 items-center gap-2">
          <FileText className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate text-sm font-medium">{kb.name}</span>
        </span>
        <span className="flex items-center gap-2">
          <Badge variant="secondary">{label}</Badge>
          <Badge variant="outline">{files.length} 个文件</Badge>
        </span>
      </button>
      {expanded ? (
        <div className="border-t px-4 py-3">
          <Separator className="mb-3" />
          {loading ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          ) : files.length === 0 ? (
            <p className="text-xs text-muted-foreground">暂无文件</p>
          ) : (
            <div className="flex flex-col gap-2">
              {files.map((file) => (
                <div key={file.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate">{file.name}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="下载"
                    onClick={() =>
                      void api.downloadKnowledgeFile(kb.id, file).catch(() => toast.error("下载失败"))
                    }
                  >
                    <Download className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}
