import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowLeft,
  Bot,
  BrainCircuit,
  Copy,
  Download,
  Edit,
  FileText,
  Image as ImageIcon,
  ListTodo,
  Loader2,
  MessageSquare,
  MessagesSquare,
  MoreHorizontal,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  Settings,
  Square,
  Terminal,
  Trash2,
  Wrench,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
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
import { Message, MessageContent, MessageFooter } from "@/components/ui/message"
import { MessageResponse } from "@/components/ui/message-response"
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
import { cn } from "@/lib/utils"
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
  type ChatAttachment,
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

type RunTraceItem =
  | { id: string; type: "reasoning"; text: string }
  | { id: string; type: "step"; step: RunStep }
  | { id: string; type: "text"; text: string }

type RunView = {
  activeRun: ActiveRun | null
  draft: string
  trace: RunTraceItem[]
  streaming: boolean
  error: string
}

const emptyRunView: RunView = {
  activeRun: null,
  draft: "",
  trace: [],
  streaming: false,
  error: "",
}

const maxChatAttachments = 8
const maxChatAttachmentSize = 10 * 1024 * 1024

type PendingAttachment = ChatAttachment & { preview?: string }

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
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([])
  const [uploadingAttachments, setUploadingAttachments] = useState(false)
  const [pageError, setPageError] = useState("")
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [tab, setTab] = useState<"chat" | "files">("chat")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [newConversationOpen, setNewConversationOpen] = useState(false)
  const [newConversationTitle, setNewConversationTitle] = useState("")
  const [conversationSearch, setConversationSearch] = useState("")
  const [linkSelection, setLinkSelection] = useState<string[]>([])
  const [settingsName, setSettingsName] = useState(agent.name)
  const [settingsInstructions, setSettingsInstructions] = useState(agent.instructions)
  const [settingsSkill, setSettingsSkill] = useState(agent.skill)
  const [settingsModel, setSettingsModel] = useState(agent.model_id || "default")
  const [saving, setSaving] = useState(false)
  const revealTimersRef = useRef<Record<string, number>>({})
  const conversationIdRef = useRef("")
  const inFlightRef = useRef<Set<string>>(new Set())
  const attachmentInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const previewUrlsRef = useRef<string[]>([])

  const linkedIds = useMemo(() => new Set(linkedKbs.map((kb) => kb.id)), [linkedKbs])
  const filteredConversations = useMemo(() => {
    const keyword = conversationSearch.trim().toLowerCase()
    if (!keyword) return conversations
    return conversations.filter((item) => item.title.toLowerCase().includes(keyword))
  }, [conversations, conversationSearch])
  const messageDays = useMemo(() => {
    const days: { key: string; label: string; messages: ChatMessage[] }[] = []
    for (const message of messages) {
      const key = message.created_at ? message.created_at.split(" ")[0] ?? "" : ""
      const last = days[days.length - 1]
      if (last && last.key === key) {
        last.messages.push(message)
      } else {
        days.push({ key, label: formatDayLabel(key), messages: [message] })
      }
    }
    return days
  }, [messages])
  const currentView = conversation ? runViews[conversation.id] ?? emptyRunView : emptyRunView
  const activeRun = currentView.activeRun
  const draft = currentView.draft
  const trace = currentView.trace
  const traceHasText = trace.some((item) => item.type === "text")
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
      for (const url of previewUrlsRef.current) {
        URL.revokeObjectURL(url)
      }
      previewUrlsRef.current = []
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

  function releasePreview(url?: string) {
    if (!url) return
    URL.revokeObjectURL(url)
    previewUrlsRef.current = previewUrlsRef.current.filter((item) => item !== url)
  }

  function clearPendingAttachments(items: PendingAttachment[]) {
    for (const item of items) releasePreview(item.preview)
    setPendingAttachments([])
  }

  async function uploadAttachments(files: File[]) {
    if (files.length === 0 || uploadingAttachments || streaming) return
    if (pendingAttachments.length >= maxChatAttachments) {
      toast.error(`最多上传 ${maxChatAttachments} 个附件`)
      return
    }
    const room = maxChatAttachments - pendingAttachments.length
    const selected = files.slice(0, room)
    if (selected.length < files.length) {
      toast.error(`最多上传 ${maxChatAttachments} 个附件`)
    }
    setUploadingAttachments(true)
    const uploaded: PendingAttachment[] = []
    try {
      for (const file of selected) {
        if (file.size > maxChatAttachmentSize) {
          toast.error(`${file.name} 超过 10MB`)
          continue
        }
        try {
          const attachment = await api.uploadChatAttachment(currentAgent.id, file)
          let preview: string | undefined
          if (attachment.image) {
            preview = URL.createObjectURL(file)
            previewUrlsRef.current.push(preview)
          }
          uploaded.push({ ...attachment, preview })
        } catch (err) {
          toast.error(err instanceof Error ? err.message : `上传 ${file.name} 失败`)
        }
      }
      if (uploaded.length > 0) {
        setPendingAttachments((previous) => [...previous, ...uploaded])
      }
    } finally {
      setUploadingAttachments(false)
      if (attachmentInputRef.current) attachmentInputRef.current.value = ""
      if (imageInputRef.current) imageInputRef.current.value = ""
    }
  }

  async function removePendingAttachment(attachment: PendingAttachment) {
    setPendingAttachments((previous) => previous.filter((item) => item.id !== attachment.id))
    releasePreview(attachment.preview)
    try {
      await api.deleteChatAttachment(currentAgent.id, attachment.id)
    } catch {
      // 附件清理失败不影响继续使用
    }
  }

  async function sendMessage() {
    const content = input.trim()
    const attachments = pendingAttachments
    const attachmentIds = attachments.map((attachment) => attachment.id)
    const displayContent = messageContentWithAttachments(content, attachments)
    const selectedId = conversation?.id ?? ""
    const guardKey = selectedId || "__new__"
    if (
      (!content && attachments.length === 0) ||
      uploadingAttachments ||
      inFlightRef.current.has(guardKey) ||
      (selectedId && runViews[selectedId]?.streaming)
    ) {
      return
    }
    inFlightRef.current.add(guardKey)
    setPageError("")
    setInput("")
    let target = conversation
    let conversationId = target?.id ?? ""
    if (conversationId) {
      updateRunView(conversationId, (view) => ({
        ...view,
        draft: "",
        trace: [],
        streaming: true,
        error: "",
      }))
    }
    const optimistic: ChatMessage = {
      id: `local-${Date.now()}`,
      role: "user",
      content: displayContent,
      created_at: "",
    }
    setMessages((previous) => [...previous, optimistic])
    try {
      if (!target) {
        const title = (content || attachments[0]?.name || "新会话").slice(0, 24)
        target = await api.createConversation(currentAgent.id, title)
        conversationId = target.id
        setConversation(target)
        setConversations((previous) => [target as Conversation, ...previous])
      }
      updateRunView(conversationId, (view) => ({
        ...view,
        draft: "",
        trace: [],
        streaming: true,
        error: "",
      }))
      let draftText = ""
      let finalText = ""
      let sawDelta = false
      let sawReasoningDelta = false
      await postTurnStream(
        currentAgent.id,
        conversationId,
        content,
        attachmentIds,
        (event) => {
          if (event.state === "running" && event.delta) {
            sawDelta = true
            draftText += event.delta
            updateRunView(conversationId, (view) => ({
              ...view,
              draft: draftText,
              trace: appendTextDelta(view.trace, event.delta ?? ""),
            }))
          }
          if (event.reasoning_delta) {
            sawReasoningDelta = true
            updateRunView(conversationId, (view) => ({
              ...view,
              trace: appendReasoningDelta(view.trace, event.reasoning_delta ?? ""),
            }))
          }
          if (event.reasoning !== undefined && !sawReasoningDelta) {
            updateRunView(conversationId, (view) => ({
              ...view,
              trace: setFallbackReasoning(view.trace, event.reasoning ?? ""),
            }))
          }
          if (event.step) {
            updateRunView(conversationId, (view) => ({
              ...view,
              trace: upsertTraceStep(view.trace, event.step as RunStep),
            }))
          }
          if (event.steps) {
            updateRunView(conversationId, (view) => ({
              ...view,
              trace: syncTraceSteps(view.trace, event.steps ?? []),
            }))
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
                updateRunView(conversationId, (view) => ({
                  ...view,
                  draft: event.text ?? "",
                  trace: replaceLastText(view.trace, event.text ?? ""),
                }))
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
      clearPendingAttachments(attachments)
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
    <div className="flex h-full min-h-0 w-full flex-col">
      <section className="flex h-full min-h-0 flex-col gap-4 sm:flex-row">
        <div className="flex max-h-[45vh] w-full shrink-0 flex-col gap-2 sm:max-h-none sm:h-full sm:w-56 lg:w-72 2xl:w-80">
          <div className="flex items-center justify-between px-1 pt-1">
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="icon-sm"
                className="-ms-1 sm:hidden"
                onClick={onBack}
                title="返回智能体列表"
              >
                <ArrowLeft className="size-4" />
              </Button>
              <h1 className="text-2xl font-bold">会话</h1>
              <MessagesSquare className="size-5 text-muted-foreground" />
            </div>
            <Button
              size="icon"
              variant="ghost"
              className="rounded-lg"
              onClick={() => setNewConversationOpen(true)}
              title="新建会话"
            >
              <Edit className="size-5 text-muted-foreground" />
            </Button>
          </div>

          <label className="focus-within:ring-1 focus-within:ring-ring focus-within:outline-hidden flex h-10 w-full items-center rounded-md border border-border ps-2">
            <Search className="me-2 size-[15px] text-muted-foreground" />
            <span className="sr-only">搜索会话</span>
            <input
              type="text"
              className="w-full flex-1 bg-inherit text-sm outline-hidden placeholder:text-muted-foreground"
              placeholder="搜索会话..."
              value={conversationSearch}
              onChange={(event) => setConversationSearch(event.target.value)}
            />
          </label>

          <ScrollArea className="-mx-3 min-h-0 flex-1 p-3">
            {filteredConversations.map((item) => {
              const isActive = conversation?.id === item.id
              return (
                <Fragment key={item.id}>
                  <button
                    type="button"
                    className={cn(
                      "group flex w-full rounded-md px-2 py-2 text-start text-sm hover:bg-accent hover:text-accent-foreground",
                      isActive && "bg-muted",
                    )}
                    onClick={() => {
                      setConversation(item)
                      setTab("chat")
                    }}
                  >
                    <div className="flex min-w-0 gap-2">
                      <Avatar className="size-9 shrink-0 rounded-md">
                        <AvatarFallback
                          className={cn(
                            "rounded-md",
                            isActive
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted-foreground/10 text-muted-foreground",
                          )}
                        >
                          <MessageSquare className="size-4" />
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <span className="block truncate font-medium">{item.title}</span>
                        <span className="mt-0.5 line-clamp-1 block text-xs text-muted-foreground group-hover:text-accent-foreground/90">
                          独立 App Server 线程
                        </span>
                      </div>
                    </div>
                  </button>
                  <Separator className="my-1" />
                </Fragment>
              )
            })}
            {filteredConversations.length === 0 ? (
              <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                {conversations.length === 0 ? "还没有会话，发送消息会自动创建。" : "没有匹配的会话。"}
              </p>
            ) : null}
          </ScrollArea>
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-md border bg-card shadow-xs">
          <Tabs value={tab} onValueChange={(value) => setTab(value as "chat" | "files")} className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-none items-center justify-between gap-2 border-b bg-card p-4">
              <div className="flex min-w-0 items-center gap-2 lg:gap-4">
                <Button
                  variant="ghost"
                  size="icon"
                  className="-ms-2 sm:hidden"
                  onClick={onBack}
                  title="返回智能体列表"
                >
                  <ArrowLeft className="size-4" />
                </Button>
                <Avatar className="size-9 lg:size-11">
                  <AvatarFallback className="bg-primary/10 text-primary">
                    <Bot className="size-4 lg:size-5" />
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <span className="block truncate text-sm font-medium lg:text-base">{currentAgent.name}</span>
                  <span className="block max-w-40 truncate text-xs text-muted-foreground lg:max-w-md lg:text-sm">
                    {modelName ?? "默认模型"}
                    {currentAgent.instructions ? ` · ${currentAgent.instructions}` : ""}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1 lg:gap-2">
                {activeRun ? (
                  <Button variant="outline" size="sm" onClick={cancelActiveRun}>
                    <Square className="size-3.5" />
                    取消
                  </Button>
                ) : null}
                <TabsList className="h-8">
                  <TabsTrigger value="chat" className="px-2.5 text-xs">
                    对话
                  </TabsTrigger>
                  <TabsTrigger value="files" className="px-2.5 text-xs">
                    资料
                  </TabsTrigger>
                </TabsList>
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-full"
                  title="刷新"
                  onClick={() => conversation && void loadMessages(conversation.id)}
                >
                  <RefreshCw className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-full"
                  title="智能体设置"
                  onClick={() => setSettingsOpen(true)}
                >
                  <Settings className="size-4" />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="rounded-full text-muted-foreground">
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
            </div>

            <TabsContent value="chat" className="mt-0 flex min-h-0 flex-1 flex-col">
              <MessageScrollerProvider
                key={conversation?.id ?? "empty"}
                autoScroll
                defaultScrollPosition="end"
              >
                <MessageScroller className="min-h-0 flex-1">
                  <MessageScrollerViewport aria-label="对话消息">
                    <MessageScrollerContent className="mx-auto w-full max-w-6xl gap-5 px-4 py-6 md:px-6">
                      {loadingMessages ? (
                        <div className="flex justify-center py-6">
                          <Loader2 className="size-5 animate-spin text-muted-foreground" />
                        </div>
                      ) : messages.length === 0 && !draft && !streaming && !activeRun ? (
                        <div className="flex flex-1 flex-col items-center justify-center gap-6 py-16">
                          <div className="flex size-16 items-center justify-center rounded-full border-2 border-border">
                            <MessagesSquare className="size-8 text-muted-foreground" />
                          </div>
                          <div className="space-y-2 text-center">
                            <h1 className="text-xl font-semibold">开始对话</h1>
                            <p className="text-sm text-muted-foreground">
                              发送第一条消息，智能体会在独立线程中回复。
                            </p>
                          </div>
                          <Button onClick={() => setNewConversationOpen(true)}>发送消息</Button>
                        </div>
                      ) : (
                        messageDays.map((day) => (
                          <Fragment key={day.key || "day"}>
                            {day.label ? (
                              <div className="flex items-center justify-center">
                                <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] text-muted-foreground">
                                  {day.label}
                                </span>
                              </div>
                            ) : null}
                            {day.messages.map((message) => {
                              const isUser = message.role === "user"
                              const parsedMessage = isUser
                                ? parseMessageAttachments(message.content)
                                : { text: message.content, attachments: [] as string[] }
                              const isLastAssistant =
                                message.id === messages[messages.length - 1]?.id &&
                                message.role === "assistant" &&
                                !streaming &&
                                !activeRun
                              return (
                                <MessageScrollerItem key={message.id} messageId={message.id}>
                                  <Message align={isUser ? "end" : "start"}>
                                    {!isUser ? (
                                      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                                        <Bot className="size-4" />
                                      </div>
                                    ) : null}
                                    <MessageContent>
                                      {isLastAssistant ? (
                                        <AgentTrace trace={trace} streaming={false} />
                                      ) : null}
                                      <Bubble
                                        variant={isUser ? "default" : "ghost"}
                                        align={isUser ? "end" : "start"}
                                      >
                                        <BubbleContent
                                          className={cn(
                                            isUser &&
                                              "rounded-[16px_16px_0_16px] px-3 py-2 shadow-xs",
                                          )}
                                        >
                                          {parsedMessage.text ? (
                                            isUser ? (
                                              <div className="whitespace-pre-wrap">{parsedMessage.text}</div>
                                            ) : (
                                              <MessageResponse mode="static">
                                                {parsedMessage.text}
                                              </MessageResponse>
                                            )
                                          ) : null}
                                          {parsedMessage.attachments.length > 0 ? (
                                            <div className={cn("flex flex-wrap gap-1.5", parsedMessage.text && "mt-2")}>
                                              {parsedMessage.attachments.map((name, index) => (
                                                <span
                                                  key={`${name}-${index}`}
                                                  className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-primary-foreground/10 px-2 py-1 text-xs"
                                                >
                                                  <Paperclip className="size-3 shrink-0" />
                                                  <span className="truncate">{name}</span>
                                                </span>
                                              ))}
                                            </div>
                                          ) : null}
                                          {isUser && message.created_at ? (
                                            <span className="mt-1 block text-end text-xs font-light italic text-primary-foreground/80">
                                              {formatMessageTime(message.created_at)}
                                            </span>
                                          ) : null}
                                        </BubbleContent>
                                      </Bubble>
                                      <MessageFooter
                                        className={cn(
                                          "px-0",
                                          isUser
                                            ? "opacity-0 transition-opacity group-hover/message:opacity-100"
                                            : "-mt-1.5 gap-1.5",
                                        )}
                                      >
                                        {!isUser && message.created_at ? (
                                          <span className="text-xs font-light italic text-muted-foreground">
                                            {formatMessageTime(message.created_at)}
                                          </span>
                                        ) : null}
                                        <Button
                                          variant="ghost"
                                          size="icon-xs"
                                          title="复制"
                                          className={cn(
                                            !isUser &&
                                              "opacity-0 transition-opacity group-hover/message:opacity-100",
                                          )}
                                          onClick={() => void copyMessage(message.content)}
                                        >
                                          <Copy className="size-3" />
                                        </Button>
                                      </MessageFooter>
                                    </MessageContent>
                                  </Message>
                                </MessageScrollerItem>
                              )
                            })}
                          </Fragment>
                        ))
                      )}
                      {draft || streaming || activeRun ? (
                        <MessageScrollerItem>
                          <Message align="start">
                            <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                              <Bot className="size-4" />
                            </div>
                            <MessageContent>
                              <AgentTrace
                                trace={trace}
                                streaming={streaming || activeRun !== null}
                                includeText
                              />
                              {!traceHasText ? (
                                <Bubble variant="ghost" align="start">
                                  <BubbleContent>
                                    {draft ? (
                                      <MessageResponse
                                        mode="streaming"
                                        isAnimating={streaming}
                                        caret={streaming ? "block" : undefined}
                                      >
                                        {draft}
                                      </MessageResponse>
                                    ) : (
                                      <span className="flex items-center gap-2 text-muted-foreground">
                                        <Loader2 className="size-3.5 animate-spin" />
                                        {trace.length > 0 ? "正在执行…" : "正在生成回复…"}
                                      </span>
                                    )}
                                  </BubbleContent>
                                </Bubble>
                              ) : null}
                            </MessageContent>
                          </Message>
                        </MessageScrollerItem>
                      ) : null}
                    </MessageScrollerContent>
                  </MessageScrollerViewport>
                  <MessageScrollerButton />
                </MessageScroller>
              </MessageScrollerProvider>

              {error ? (
                <div className="mx-auto w-full max-w-6xl px-4 md:px-6">
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                </div>
              ) : null}

              <div className="flex flex-none flex-col px-4 pb-4 pt-2 md:px-6">
                <div className="mx-auto flex w-full max-w-6xl flex-col">
                  <form
                    onSubmit={(event) => {
                      event.preventDefault()
                      void sendMessage()
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault()
                      void uploadAttachments(Array.from(event.dataTransfer.files))
                    }}
                    className="flex w-full flex-none gap-2"
                  >
                  <input
                    ref={attachmentInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(event) => void uploadAttachments(Array.from(event.target.files ?? []))}
                  />
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(event) => void uploadAttachments(Array.from(event.target.files ?? []))}
                  />
                  <InputGroup className="rounded-2xl border-border bg-card shadow-sm">
                    {pendingAttachments.length > 0 || uploadingAttachments ? (
                      <InputGroupAddon
                        align="block-start"
                        className="flex-wrap gap-2 border-b border-border/60 bg-muted/30 py-2"
                      >
                        {pendingAttachments.map((attachment) => (
                          <div
                            key={attachment.id}
                            className="relative flex max-w-full items-center gap-2 rounded-lg border bg-card py-1 pe-6 ps-1 text-xs shadow-xs"
                          >
                            {attachment.preview ? (
                              <img
                                src={attachment.preview}
                                alt={attachment.name}
                                className="size-8 shrink-0 rounded object-cover"
                              />
                            ) : (
                              <span className="flex size-8 shrink-0 items-center justify-center rounded bg-muted text-muted-foreground">
                                <FileText className="size-4" />
                              </span>
                            )}
                            <span className="min-w-0">
                              <span className="block max-w-44 truncate font-medium">{attachment.name}</span>
                              <span className="block text-[10px] text-muted-foreground">
                                {formatFileSize(attachment.size)}
                              </span>
                            </span>
                            <button
                              type="button"
                              className="absolute end-1 top-1 rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                              onClick={() => void removePendingAttachment(attachment)}
                              disabled={streaming}
                              title={`移除 ${attachment.name}`}
                            >
                              <X className="size-3" />
                            </button>
                          </div>
                        ))}
                        {uploadingAttachments ? (
                          <span className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
                            <Loader2 className="size-3.5 animate-spin" />
                            上传中
                          </span>
                        ) : null}
                      </InputGroupAddon>
                    ) : null}
                    <InputGroupTextarea
                      value={input}
                      onChange={(event) => setInput(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault()
                          void sendMessage()
                        }
                      }}
                      onPaste={(event) => {
                        const files = Array.from(event.clipboardData.files).filter((file) =>
                          file.type.startsWith("image/"),
                        )
                        if (files.length > 0) {
                          event.preventDefault()
                          void uploadAttachments(files)
                        }
                      }}
                      placeholder="输入消息..."
                      rows={1}
                      disabled={streaming}
                      className="max-h-40 min-h-14 py-2 text-sm"
                    />
                    <InputGroupAddon align="block-end" className="justify-between px-2 pb-2">
                      <div className="flex items-center gap-1">
                        <InputGroupButton
                          size="icon-sm"
                          variant="ghost"
                          onClick={() => attachmentInputRef.current?.click()}
                          disabled={
                            streaming || uploadingAttachments || pendingAttachments.length >= maxChatAttachments
                          }
                          title="添加附件"
                        >
                          <Paperclip className="size-4" />
                        </InputGroupButton>
                        <InputGroupButton
                          size="icon-sm"
                          variant="ghost"
                          onClick={() => imageInputRef.current?.click()}
                          disabled={
                            streaming || uploadingAttachments || pendingAttachments.length >= maxChatAttachments
                          }
                          title="添加图片"
                        >
                          <ImageIcon className="size-4" />
                        </InputGroupButton>
                        {pendingAttachments.length > 0 ? (
                          <span className="ps-1 text-[11px] text-muted-foreground">
                            {pendingAttachments.length}/{maxChatAttachments}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1">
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
                          disabled={
                            streaming ||
                            uploadingAttachments ||
                            (!input.trim() && pendingAttachments.length === 0)
                          }
                          title="发送"
                          className="rounded-md"
                        >
                          {streaming ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <Send className="size-4" />
                          )}
                        </InputGroupButton>
                      </div>
                    </InputGroupAddon>
                  </InputGroup>
                </form>
                <p className="mt-2 text-center text-[11px] text-muted-foreground">
                  支持附件与图片 · Enter 发送 · Shift+Enter 换行
                </p>
                </div>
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
        </div>
      </section>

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

let traceSequence = 0

function nextTraceId() {
  traceSequence += 1
  return `trace-${traceSequence}`
}

function appendReasoningDelta(trace: RunTraceItem[], delta: string): RunTraceItem[] {
  if (!delta) return trace
  const last = trace[trace.length - 1]
  if (last?.type === "reasoning") {
    return [...trace.slice(0, -1), { ...last, text: last.text + delta }]
  }
  return [...trace, { id: nextTraceId(), type: "reasoning", text: delta }]
}

function appendTextDelta(trace: RunTraceItem[], delta: string): RunTraceItem[] {
  if (!delta) return trace
  const last = trace[trace.length - 1]
  if (last?.type === "text") {
    return [...trace.slice(0, -1), { ...last, text: last.text + delta }]
  }
  return [...trace, { id: nextTraceId(), type: "text", text: delta }]
}

// 部分服务只在推理项完成时返回累计摘要，没有增量事件时用整段摘要兜底
function setFallbackReasoning(trace: RunTraceItem[], text: string): RunTraceItem[] {
  if (!text) return trace
  const index = trace.findIndex((item) => item.type === "reasoning")
  if (index < 0) {
    return [{ id: nextTraceId(), type: "reasoning", text }, ...trace]
  }
  return trace.map((item, current) =>
    current === index && item.type === "reasoning" ? { ...item, text } : item,
  )
}

function upsertTraceStep(trace: RunTraceItem[], step: RunStep): RunTraceItem[] {
  const index = trace.findIndex((item) => item.type === "step" && item.step.id === step.id)
  if (index < 0) {
    return [...trace, { id: nextTraceId(), type: "step", step }]
  }
  return trace.map((item, current) => {
    if (current !== index || item.type !== "step") return item
    return { ...item, step: { ...item.step, ...step } }
  })
}

function syncTraceSteps(trace: RunTraceItem[], steps: RunStep[]): RunTraceItem[] {
  let next = trace
  for (const step of steps) {
    next = upsertTraceStep(next, step)
  }
  return next
}

function replaceLastText(trace: RunTraceItem[], text: string): RunTraceItem[] {
  const last = trace[trace.length - 1]
  if (last?.type !== "text") {
    return text ? [...trace, { id: nextTraceId(), type: "text", text }] : trace
  }
  return [...trace.slice(0, -1), { ...last, text }]
}

function traceStepIcon(step: RunStep) {
  if (step.title?.includes("命令")) return <Terminal className="size-4" />
  if (step.title?.includes("搜索")) return <Search className="size-4" />
  if (step.title?.includes("文件")) return <FileText className="size-4" />
  if (step.title?.includes("计划")) return <ListTodo className="size-4" />
  return <Wrench className="size-4" />
}

function AgentTrace({
  trace,
  streaming,
  includeText = false,
}: {
  trace: RunTraceItem[]
  streaming: boolean
  includeText?: boolean
}) {
  const visible = includeText ? trace : trace.filter((item) => item.type !== "text")
  if (visible.length === 0) {
    return null
  }
  // 相邻的思考和步骤合并到一个卡片，文本段保持原来的先后位置
  const groups: RunTraceItem[][] = []
  for (const item of visible) {
    const last = groups[groups.length - 1]
    if (item.type === "text" || !last || last[0]?.type === "text") {
      groups.push([item])
    } else {
      last.push(item)
    }
  }
  return (
    <div className="flex w-full flex-col gap-2">
      {groups.map((group, groupIndex) => {
        const head = group[0]
        if (head.type === "text") {
          const active = streaming && groupIndex === groups.length - 1
          return (
            <div key={head.id} className="w-full">
              <MessageResponse
                mode={active ? "streaming" : "static"}
                isAnimating={active}
                caret={active ? "block" : undefined}
              >
                {head.text}
              </MessageResponse>
            </div>
          )
        }
        return (
          <div
            key={head.id}
            className="w-full max-w-full rounded-xl border border-border/70 bg-muted/20 px-3 py-2"
          >
            <Trace>
              {group.map((item, itemIndex) => {
                const isLast = groupIndex === groups.length - 1 && itemIndex === group.length - 1
                if (item.type === "reasoning") {
                  return (
                    <TraceCollapsible key={item.id} defaultOpen={streaming && isLast}>
                      <TraceCollapsibleTrigger>
                        <TraceLine status={streaming && isLast ? "running" : undefined}>
                          <TraceIcon>
                            <BrainCircuit className="size-4" />
                          </TraceIcon>
                          <TraceTitle>思考过程</TraceTitle>
                          <TraceDescription>
                            {streaming && isLast ? "进行中" : "已完成"}
                          </TraceDescription>
                        </TraceLine>
                      </TraceCollapsibleTrigger>
                      <TraceCollapsibleContent>
                        <div className="whitespace-pre-wrap text-xs leading-relaxed">
                          {item.text}
                        </div>
                      </TraceCollapsibleContent>
                    </TraceCollapsible>
                  )
                }
                if (item.type === "step") {
                  return (
                    <TraceCollapsible
                      key={item.id}
                      defaultOpen={item.step.status === "running"}
                    >
                      <TraceCollapsibleTrigger>
                        <TraceLine
                          status={
                            item.step.status === "failed"
                              ? "error"
                              : item.step.status === "running"
                                ? "running"
                                : undefined
                          }
                        >
                          <TraceIcon>{traceStepIcon(item.step)}</TraceIcon>
                          <TraceTitle>{item.step.title || "执行步骤"}</TraceTitle>
                          <TraceDescription>
                            {item.step.status === "failed"
                              ? "失败"
                              : item.step.status === "running"
                                ? "进行中"
                                : "完成"}
                          </TraceDescription>
                        </TraceLine>
                      </TraceCollapsibleTrigger>
                      {item.step.detail ? (
                        <TraceCollapsibleContent>
                          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">
                            {item.step.detail}
                          </pre>
                        </TraceCollapsibleContent>
                      ) : null}
                    </TraceCollapsible>
                  )
                }
                return null
              })}
            </Trace>
          </div>
        )
      })}
    </div>
  )
}

function formatMessageTime(value: string) {
  if (!value) return ""
  const normalized = value.trim().replace("T", " ")
  const matched = normalized.match(/^(\d{4}-\d{2}-\d{2})[ ](\d{2}:\d{2}:\d{2})/)
  if (matched) return `${matched[1]} ${matched[2]}`
  const parsed = new Date(value)
  if (!Number.isNaN(parsed.getTime())) {
    const pad = (part: number) => String(part).padStart(2, "0")
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}:${pad(parsed.getSeconds())}`
  }
  return normalized.slice(0, 19)
}

function formatFileSize(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

function messageContentWithAttachments(content: string, attachments: ChatAttachment[]) {
  if (attachments.length === 0) return content
  const lines = attachments.map((attachment) => `📎 ${attachment.name}`).join("\n")
  return content ? `${content}\n\n${lines}` : lines
}

function parseMessageAttachments(content: string) {
  const attachments: string[] = []
  const textLines: string[] = []
  for (const line of content.split("\n")) {
    if (line.startsWith("📎 ")) {
      const name = line.slice(2).trim()
      if (name) attachments.push(name)
    } else {
      textLines.push(line)
    }
  }
  return { text: textLines.join("\n").trimEnd(), attachments }
}

function formatDayLabel(key: string) {
  if (!key) return ""
  const now = new Date()
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
  if (key === todayKey) return "今天"
  const [year, month, day] = key.split("-")
  if (!year || !month || !day) return key
  return `${year}年${Number(month)}月${Number(day)}日`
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
