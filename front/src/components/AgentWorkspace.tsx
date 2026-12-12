import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowLeft,
  Bot,
  BrainCircuit,
  Copy,
  Download,
  FileText,
  ListTodo,
  Loader2,
  MessageSquarePlus,
  MoreHorizontal,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  Settings,
  Square,
  Terminal,
  Trash2,
  User,
  Wrench,
} from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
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
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { Message, MessageAvatar, MessageContent, MessageFooter, MessageHeader } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import {
  api,
  postTurnStream,
  type ActiveRun,
  type Agent,
  type Conversation,
  type KnowledgeBase,
  type KnowledgeFileMeta,
  type Message as ChatMessage,
  type ModelProfile,
  type RunStep,
} from "@/lib/api"

function isTerminal(state: string) {
  return state === "completed" || state === "failed" || state === "cancelled"
}

type RunView = {
  activeRun: ActiveRun | null
  draft: string
  reasoning: string
  steps: RunStep[]
  streaming: boolean
  error: string
}

const emptyRunView: RunView = {
  activeRun: null,
  draft: "",
  reasoning: "",
  steps: [],
  streaming: false,
  error: "",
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
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [linkedKbs, setLinkedKbs] = useState<{ id: string; name: string }[]>([])
  const [allKbs, setAllKbs] = useState<KnowledgeBase[]>([])
  const [runViews, setRunViews] = useState<Record<string, RunView>>({})
  const [input, setInput] = useState("")
  const [pageError, setPageError] = useState("")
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
  const [settingsSkill, setSettingsSkill] = useState(agent.skill)
  const [settingsModel, setSettingsModel] = useState(agent.model_id || "default")
  const [saving, setSaving] = useState(false)
  const revealTimersRef = useRef<Record<string, number>>({})
  const conversationIdRef = useRef("")
  const inFlightRef = useRef<Set<string>>(new Set())

  const linkedIds = useMemo(() => new Set(linkedKbs.map((kb) => kb.id)), [linkedKbs])
  const currentView = conversation ? runViews[conversation.id] ?? emptyRunView : emptyRunView
  const activeRun = currentView.activeRun
  const draft = currentView.draft
  const reasoning = currentView.reasoning
  const steps = currentView.steps
  const streaming = currentView.streaming
  const error = pageError || currentView.error

  useEffect(() => {
    conversationIdRef.current = conversation?.id ?? ""
    setPageError("")
  }, [conversation])

  const updateRunView = useCallback((conversationId: string, updater: (view: RunView) => RunView) => {
    setRunViews((previous) => ({
      ...previous,
      [conversationId]: updater(previous[conversationId] ?? emptyRunView),
    }))
  }, [])

  const loadMessages = useCallback(
    async (conversationId: string) => {
      const selected = conversationIdRef.current === conversationId
      if (selected) setLoadingMessages(true)
      try {
        const list = await api.messages(currentAgent.id, conversationId)
        if (conversationIdRef.current === conversationId) {
          setMessages(list)
        }
      } catch (err) {
        if (conversationIdRef.current === conversationId) {
          updateRunView(conversationId, (view) => ({
            ...view,
            error: err instanceof Error ? err.message : "加载消息失败",
          }))
        }
      } finally {
        if (conversationIdRef.current === conversationId) {
          setLoadingMessages(false)
        }
      }
    },
    [currentAgent.id, updateRunView],
  )

  const refreshActiveRun = useCallback(
    async (conversationId: string): Promise<ActiveRun | null> => {
      try {
        const runs = await api.activeTurns(currentAgent.id, conversationId)
        const run = runs[0] ?? null
        updateRunView(conversationId, (view) => ({ ...view, activeRun: run }))
        return run
      } catch {
        updateRunView(conversationId, (view) => ({ ...view, activeRun: null }))
        return null
      }
    },
    [currentAgent.id, updateRunView],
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
      setLoadingMessages(false)
      return
    }
    void loadMessages(conversation.id)
    void refreshActiveRun(conversation.id)
  }, [conversation, loadMessages, refreshActiveRun])

  useEffect(() => {
    return () => {
      for (const timer of Object.values(revealTimersRef.current)) {
        window.clearTimeout(timer)
      }
      revealTimersRef.current = {}
    }
  }, [])

  useEffect(() => {
    if (!activeRun || !conversation) return
    const conversationId = conversation.id
    const timer = window.setInterval(() => {
      void refreshActiveRun(conversationId).then((run) => {
        if (!run) void loadMessages(conversationId)
      })
    }, 3000)
    return () => window.clearInterval(timer)
  }, [activeRun, conversation, refreshActiveRun, loadMessages])

  // 部分 Responses 服务不产生增量事件,拿到终态文本时逐段展示,避免整段突然出现
  function revealText(conversationId: string, text: string): Promise<void> {
    return new Promise((resolve) => {
      const existing = revealTimersRef.current[conversationId]
      if (existing !== undefined) window.clearTimeout(existing)
      let index = 0
      const step = Math.max(1, Math.ceil(text.length / 120))
      const tick = () => {
        index = Math.min(text.length, index + step)
        updateRunView(conversationId, (view) => ({ ...view, draft: text.slice(0, index) }))
        if (index < text.length) {
          revealTimersRef.current[conversationId] = window.setTimeout(tick, 16)
        } else {
          delete revealTimersRef.current[conversationId]
          resolve()
        }
      }
      tick()
    })
  }

  async function copyMessage(content: string) {
    try {
      await navigator.clipboard.writeText(content)
      toast.success("已复制")
    } catch {
      toast.error("复制失败")
    }
  }

  async function sendMessage() {
    const content = input.trim()
    const selectedId = conversation?.id ?? ""
    const guardKey = selectedId || "__new__"
    if (!content || inFlightRef.current.has(guardKey) || (selectedId && runViews[selectedId]?.streaming)) return
    inFlightRef.current.add(guardKey)
    setPageError("")
    setInput("")
    let target = conversation
    let conversationId = target?.id ?? ""
    if (conversationId) {
      updateRunView(conversationId, (view) => ({
        ...view,
        draft: "",
        reasoning: "",
        steps: [],
        streaming: true,
        error: "",
      }))
    }
    const optimistic: ChatMessage = {
      id: `local-${Date.now()}`,
      role: "user",
      content,
      created_at: "",
    }
    setMessages((previous) => [...previous, optimistic])
    try {
      if (!target) {
        target = await api.createConversation(currentAgent.id, content.slice(0, 24))
        conversationId = target.id
        setConversation(target)
        setConversations((previous) => [target as Conversation, ...previous])
      }
      updateRunView(conversationId, (view) => ({
        ...view,
        draft: "",
        reasoning: "",
        steps: [],
        streaming: true,
        error: "",
      }))
      let draftText = ""
      let finalText = ""
      let sawDelta = false
      await postTurnStream(
        currentAgent.id,
        conversationId,
        content,
        (event) => {
          if (event.state === "running" && event.delta) {
            sawDelta = true
            draftText += event.delta
            updateRunView(conversationId, (view) => ({ ...view, draft: draftText }))
          }
          if (event.reasoning_delta) {
            updateRunView(conversationId, (view) => ({
              ...view,
              reasoning: view.reasoning + (event.reasoning_delta ?? ""),
            }))
          }
          if (event.reasoning !== undefined) {
            updateRunView(conversationId, (view) => ({ ...view, reasoning: event.reasoning ?? "" }))
          }
          if (event.step) {
            updateRunView(conversationId, (view) => ({
              ...view,
              steps: upsertRunStep(view.steps, event.step as RunStep),
            }))
          }
          if (event.steps) {
            updateRunView(conversationId, (view) => ({ ...view, steps: event.steps ?? [] }))
          }
          if (event.state === "queued" || event.state === "running") {
            updateRunView(conversationId, (view) => ({
              ...view,
              activeRun: { id: event.id, state: event.state },
            }))
          }
          if (isTerminal(event.state)) {
            updateRunView(conversationId, (view) => ({
              ...view,
              activeRun: null,
              error: event.state === "completed" ? view.error : event.error || "回合执行失败",
            }))
            if (event.text) {
              if (sawDelta) {
                updateRunView(conversationId, (view) => ({ ...view, draft: event.text ?? "" }))
              } else {
                finalText = event.text
              }
            }
          }
        },
      )
      if (finalText) {
        await revealText(conversationId, finalText)
      }
      await loadMessages(conversationId)
      updateRunView(conversationId, (view) => ({ ...view, draft: "" }))
    } catch (err) {
      const message = err instanceof Error ? err.message : "发送失败"
      if (conversationId) {
        updateRunView(conversationId, (view) => ({ ...view, error: message, streaming: false }))
      } else {
        setPageError(message)
      }
      if (conversationIdRef.current === conversationId) {
        setInput((previous) => previous || content)
      }
    } finally {
      inFlightRef.current.delete(guardKey)
      if (conversationId) {
        updateRunView(conversationId, (view) => ({ ...view, streaming: false }))
        void refreshActiveRun(conversationId)
      }
    }
  }

  async function cancelActiveRun() {
    if (!activeRun || !conversation) return
    const conversationId = conversation.id
    try {
      await api.cancelRun(currentAgent.id, activeRun.id)
      toast.success("已请求取消任务")
      updateRunView(conversationId, (view) => ({ ...view, activeRun: null }))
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
        skill: settingsSkill,
        model_id: settingsModel === "default" ? "" : settingsModel,
      })
      const updated: Agent = {
        ...currentAgent,
        name: settingsName.trim(),
        instructions: settingsInstructions,
        skill: settingsSkill,
        model_id: settingsModel === "default" ? "" : settingsModel,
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

  const modelName = models.find((model) => model.id === currentAgent.model_id)?.name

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
                  <Button
                    key={item.id}
                    type="button"
                    variant={conversation?.id === item.id ? "secondary" : "ghost"}
                    className="h-auto w-full justify-start whitespace-normal px-3 py-2 text-left text-sm"
                    onClick={() => setConversation(item)}
                  >
                    <span className="line-clamp-2">{item.title}</span>
                  </Button>
                ))}
                {conversations.length === 0 ? (
                  <p className="px-2 py-4 text-xs text-muted-foreground">还没有会话，发送消息会自动创建。</p>
                ) : null}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>

        <Card className="flex h-[calc(100dvh-12rem)] min-h-[520px] min-w-0 flex-col lg:h-[calc(100vh-10rem)]">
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
              <MessageScrollerProvider>
                <MessageScroller className="min-h-0 flex-1">
                  <MessageScrollerViewport aria-label="对话消息">
                    <MessageScrollerContent className="gap-4 p-4">
                      {loadingMessages ? (
                        <div className="flex justify-center py-6">
                          <Loader2 className="size-5 animate-spin text-muted-foreground" />
                        </div>
                      ) : messages.length === 0 && !draft && !streaming && !activeRun ? (
                        <div className="flex min-h-[40vh] items-center justify-center">
                          <Empty>
                            <EmptyHeader>
                              <EmptyMedia variant="icon">
                                <Send />
                              </EmptyMedia>
                              <EmptyTitle>开始对话</EmptyTitle>
                              <EmptyDescription>发送第一条消息，智能体会在独立线程中回复。</EmptyDescription>
                            </EmptyHeader>
                          </Empty>
                        </div>
                      ) : (
                        messages.map((message, index) => (
                          <MessageScrollerItem key={message.id} messageId={message.id}>
                            <Message align={message.role === "user" ? "end" : "start"}>
                              <MessageAvatar>
                                {message.role === "user" ? (
                                  <User className="size-4" />
                                ) : (
                                  <Bot className="size-4" />
                                )}
                              </MessageAvatar>
                              <MessageContent>
                                <MessageHeader>
                                  {message.role === "user" ? "我" : currentAgent.name}
                                </MessageHeader>
                                {index === messages.length - 1 &&
                                message.role === "assistant" &&
                                !streaming &&
                                !activeRun ? (
                                  <AgentTrace reasoning={reasoning} steps={steps} streaming={false} />
                                ) : null}
                                <Bubble
                                  variant={message.role === "user" ? "default" : "muted"}
                                  align={message.role === "user" ? "end" : "start"}
                                >
                                  <BubbleContent className="whitespace-pre-wrap">
                                    {message.content}
                                  </BubbleContent>
                                </Bubble>
                                <MessageFooter>
                                  <span>{formatMessageTime(message.created_at)}</span>
                                  <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    title="复制"
                                    onClick={() => void copyMessage(message.content)}
                                  >
                                    <Copy className="size-3" />
                                  </Button>
                                </MessageFooter>
                              </MessageContent>
                            </Message>
                          </MessageScrollerItem>
                        ))
                      )}
                      {draft || streaming || activeRun ? (
                        <MessageScrollerItem>
                          <Message align="start">
                            <MessageAvatar>
                              <Bot className="size-4" />
                            </MessageAvatar>
                            <MessageContent>
                              <MessageHeader>{currentAgent.name}</MessageHeader>
                              <AgentTrace
                                reasoning={reasoning}
                                steps={steps}
                                streaming={streaming || activeRun !== null}
                              />
                              {draft ? (
                                <Bubble variant="muted">
                                  <BubbleContent className="whitespace-pre-wrap">
                                    {draft}
                                    {streaming ? (
                                      <span className="ml-1 inline-block animate-pulse">▍</span>
                                    ) : null}
                                  </BubbleContent>
                                </Bubble>
                              ) : (
                                <Bubble variant="muted">
                                  <BubbleContent className="flex items-center gap-2 text-muted-foreground">
                                    <Loader2 className="size-3.5 animate-spin" />
                                    正在生成回复…
                                  </BubbleContent>
                                </Bubble>
                              )}
                            </MessageContent>
                          </Message>
                        </MessageScrollerItem>
                      ) : null}
                      <MessageScrollerItem scrollAnchor />
                    </MessageScrollerContent>
                  </MessageScrollerViewport>
                  <MessageScrollerButton />
                </MessageScroller>
              </MessageScrollerProvider>

              {error ? (
                <div className="px-4">
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                </div>
              ) : null}

              <div className="border-t p-3">
                <form
                  onSubmit={(event) => {
                    event.preventDefault()
                    void sendMessage()
                  }}
                >
                  <InputGroup>
                    <InputGroupTextarea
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
                      className="min-h-16"
                    />
                    <InputGroupAddon align="inline-end" className="self-end pb-1.5">
                      {activeRun ? (
                        <InputGroupButton
                          size="icon-sm"
                          variant="ghost"
                          onClick={cancelActiveRun}
                          title="取消任务"
                        >
                          <Square className="size-3.5" />
                        </InputGroupButton>
                      ) : null}
                      <InputGroupButton
                        type="submit"
                        size="icon-sm"
                        variant="default"
                        disabled={streaming || !input.trim()}
                        title="发送"
                      >
                        {streaming ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <Send className="size-4" />
                        )}
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                </form>
              </div>
            </TabsContent>

            <TabsContent value="files" className="mt-0 min-h-0 flex-1">
              <ScrollArea className="h-full">
                <div className="flex flex-col gap-4 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-medium">关联资料</h3>
                      <p className="text-xs text-muted-foreground">已关联到当前 Agent 的知识库。</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => {
                      setLinkSelection(linkedKbs.map((kb) => kb.id))
                      setLinkOpen(true)
                    }}>
                      <Paperclip className="size-4" />
                      关联知识库
                    </Button>
                  </div>
                  {linkedKbs.length === 0 ? (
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
                      {linkedKbs.map((kb) => (
                        <KnowledgeBasePreview key={kb.id} kb={kb} label="知识库" />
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
                <FieldLabel htmlFor="ws-instructions">系统提示词</FieldLabel>
                <Textarea
                  id="ws-instructions"
                  value={settingsInstructions}
                  onChange={(event) => setSettingsInstructions(event.target.value)}
                  rows={5}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="ws-skill">系统 Skill（SKILL.md）</FieldLabel>
                <Textarea
                  id="ws-skill"
                  value={settingsSkill}
                  onChange={(event) => setSettingsSkill(event.target.value)}
                  placeholder="可选。保存为 Agent 工作目录下的 .codex/skills/minrag-agent/SKILL.md"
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
            <DialogTitle>关联知识库</DialogTitle>
            <DialogDescription>选择当前用户拥有的知识库关联到该 Agent。</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 py-4">
            {allKbs.length === 0 ? (
              <p className="text-sm text-muted-foreground">还没有知识库。</p>
            ) : (
              allKbs.map((kb) => (
                <label
                  key={kb.id}
                  className="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm"
                >
                  <Checkbox
                    checked={linkSelection.includes(kb.id)}
                    onCheckedChange={(checked) => {
                      setLinkSelection((previous) =>
                        checked === true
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

function upsertRunStep(steps: RunStep[], next: RunStep): RunStep[] {
  const index = steps.findIndex((step) => step.id === next.id)
  if (index < 0) {
    return [...steps, next]
  }
  const merged = { ...steps[index], ...next }
  return steps.map((step, current) => (current === index ? merged : step))
}

function traceStepIcon(step: RunStep) {
  if (step.title?.includes("命令")) return <Terminal className="size-4" />
  if (step.title?.includes("搜索")) return <Search className="size-4" />
  if (step.title?.includes("文件")) return <FileText className="size-4" />
  if (step.title?.includes("计划")) return <ListTodo className="size-4" />
  return <Wrench className="size-4" />
}

function AgentTrace({
  reasoning,
  steps,
  streaming,
}: {
  reasoning: string
  steps: RunStep[]
  streaming: boolean
}) {
  if (!reasoning && steps.length === 0) {
    return null
  }
  return (
    <div className="w-full max-w-full rounded-xl border border-border/70 bg-muted/20 px-3 py-2">
      <Trace>
        {reasoning ? (
          <TraceCollapsible defaultOpen={streaming}>
            <TraceCollapsibleTrigger>
              <TraceLine status={streaming ? "running" : undefined}>
                <TraceIcon>
                  <BrainCircuit className="size-4" />
                </TraceIcon>
                <TraceTitle>思考过程</TraceTitle>
                <TraceDescription>{streaming ? "进行中" : "已完成"}</TraceDescription>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent>
              <div className="whitespace-pre-wrap text-xs leading-relaxed">{reasoning}</div>
            </TraceCollapsibleContent>
          </TraceCollapsible>
        ) : null}
        {steps.map((step) => (
          <TraceCollapsible key={step.id} defaultOpen={step.status === "running"}>
            <TraceCollapsibleTrigger>
              <TraceLine
                status={
                  step.status === "failed"
                    ? "error"
                    : step.status === "running"
                      ? "running"
                      : undefined
                }
              >
                <TraceIcon>{traceStepIcon(step)}</TraceIcon>
                <TraceTitle>{step.title || "执行步骤"}</TraceTitle>
                <TraceDescription>
                  {step.status === "failed" ? "失败" : step.status === "running" ? "进行中" : "完成"}
                </TraceDescription>
              </TraceLine>
            </TraceCollapsibleTrigger>
            {step.detail ? (
              <TraceCollapsibleContent>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">
                  {step.detail}
                </pre>
              </TraceCollapsibleContent>
            ) : null}
          </TraceCollapsible>
        ))}
      </Trace>
    </div>
  )
}

function formatMessageTime(value: string) {
  if (!value) return ""
  const parts = value.split(" ")
  return parts.length > 1 ? parts[1].slice(0, 5) : value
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
