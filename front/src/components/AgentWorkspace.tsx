import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import {
  ArrowLeft,
  ArrowUp,
  Bot,
  BrainCircuit,
  Copy,
  Edit,
  FileText,
  Image as ImageIcon,
  ListTodo,
  Loader2,
  MessageSquare,
  MessagesSquare,
  Paperclip,
  Pencil,
  RefreshCw,
  Search,
  Send,
  Square,
  Terminal,
  Trash2,
  Wrench,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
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
import { Separator } from "@/components/ui/separator"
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
  type Message as ChatMessage,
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
const messagePageSize = 20

function prependMessages(older: ChatMessage[], current: ChatMessage[]): ChatMessage[] {
  const known = new Set(current.map((message) => message.id))
  return [...older.filter((message) => !known.has(message.id)), ...current]
}

function mergeLatestMessages(current: ChatMessage[], latest: ChatMessage[]): ChatMessage[] {
  const combined = new Map<string, ChatMessage>()
  for (const message of [...current, ...latest]) {
    if (message.id.startsWith("local-")) continue
    combined.set(message.id, message)
  }
  return Array.from(combined.values()).sort((left, right) => {
    if (left.created_at === right.created_at) return left.id.localeCompare(right.id)
    return left.created_at < right.created_at ? -1 : 1
  })
}

type PendingAttachment = ChatAttachment & { preview?: string }

export function AgentWorkspace({
  agent,
  onBack,
}: {
  agent: Agent
  onBack: () => void
}) {
  const currentAgent = agent
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [runViews, setRunViews] = useState<Record<string, RunView>>({})
  const [input, setInput] = useState("")
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([])
  const [uploadingAttachments, setUploadingAttachments] = useState(false)
  const [pageError, setPageError] = useState("")
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [hasMoreMessages, setHasMoreMessages] = useState(false)
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false)
  const [newConversationOpen, setNewConversationOpen] = useState(false)
  const [newConversationTitle, setNewConversationTitle] = useState("")
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null)
  const [deletingConversation, setDeletingConversation] = useState(false)
  const [renameTarget, setRenameTarget] = useState<Conversation | null>(null)
  const [renameTitle, setRenameTitle] = useState("")
  const [renamingConversation, setRenamingConversation] = useState(false)
  const [conversationSearch, setConversationSearch] = useState("")
  const revealTimersRef = useRef<Record<string, number>>({})
  const conversationIdRef = useRef("")
  const messageViewportRef = useRef<HTMLDivElement | null>(null)
  const prependScrollHeightRef = useRef<number | null>(null)
  const hasMoreMessagesRef = useRef(false)
  const nextMessageCursorRef = useRef("")
  const loadingOlderMessagesRef = useRef(false)
  const inFlightRef = useRef<Set<string>>(new Set())
  const attachmentInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const previewUrlsRef = useRef<string[]>([])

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
    async (conversationId: string, options?: { merge?: boolean }) => {
      const selected = conversationIdRef.current === conversationId
      if (selected && !options?.merge) {
        setLoadingMessages(true)
        setMessages([])
        hasMoreMessagesRef.current = false
        setHasMoreMessages(false)
        nextMessageCursorRef.current = ""
        loadingOlderMessagesRef.current = false
        setLoadingOlderMessages(false)
        prependScrollHeightRef.current = null
      }
      try {
        const page = await api.messages(currentAgent.id, conversationId, { limit: messagePageSize })
        if (conversationIdRef.current === conversationId) {
          if (options?.merge) {
            setMessages((previous) => mergeLatestMessages(previous, page.messages))
          } else {
            setMessages(page.messages)
            hasMoreMessagesRef.current = page.has_more
            setHasMoreMessages(page.has_more)
            nextMessageCursorRef.current = page.next_cursor
          }
        }
      } catch (err) {
        if (conversationIdRef.current === conversationId) {
          updateRunView(conversationId, (view) => ({
            ...view,
            error: err instanceof Error ? err.message : "加载消息失败",
          }))
        }
      } finally {
        if (selected && !options?.merge) {
          setLoadingMessages(false)
        }
      }
    },
    [currentAgent.id, updateRunView],
  )

  const loadOlderMessages = useCallback(async () => {
    const conversationId = conversationIdRef.current
    const cursor = nextMessageCursorRef.current
    if (
      !conversationId ||
      !cursor ||
      !hasMoreMessagesRef.current ||
      loadingOlderMessagesRef.current
    ) {
      return
    }
    loadingOlderMessagesRef.current = true
    setLoadingOlderMessages(true)
    try {
      const page = await api.messages(currentAgent.id, conversationId, {
        limit: messagePageSize,
        before: cursor,
      })
      if (conversationIdRef.current !== conversationId) return
      const viewport = messageViewportRef.current
      prependScrollHeightRef.current = viewport ? viewport.scrollHeight : null
      setMessages((previous) => prependMessages(page.messages, previous))
      hasMoreMessagesRef.current = page.has_more
      setHasMoreMessages(page.has_more)
      nextMessageCursorRef.current = page.next_cursor
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载更早消息失败")
    } finally {
      loadingOlderMessagesRef.current = false
      setLoadingOlderMessages(false)
    }
  }, [currentAgent.id])

  useLayoutEffect(() => {
    const previousHeight = prependScrollHeightRef.current
    if (previousHeight === null) return
    prependScrollHeightRef.current = null
    const viewport = messageViewportRef.current
    if (!viewport) return
    viewport.scrollTop += viewport.scrollHeight - previousHeight
  }, [messages])

  function handleMessageViewportScroll(event: React.UIEvent<HTMLDivElement>) {
    if (event.currentTarget.scrollTop <= 80) {
      void loadOlderMessages()
    }
  }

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
    api
      .conversations(currentAgent.id)
      .then((conversationList) => {
        if (cancelled) return
        setConversations(conversationList)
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
      hasMoreMessagesRef.current = false
      setHasMoreMessages(false)
      nextMessageCursorRef.current = ""
      loadingOlderMessagesRef.current = false
      setLoadingOlderMessages(false)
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
        if (!run) void loadMessages(conversationId, { merge: true })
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
      await loadMessages(conversationId, { merge: true })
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
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "创建会话失败")
    }
  }

  async function renameConversation(event: React.FormEvent) {
    event.preventDefault()
    if (!renameTarget) return
    const title = renameTitle.trim()
    if (!title) return
    setRenamingConversation(true)
    try {
      await api.updateConversation(currentAgent.id, renameTarget.id, title)
      setConversations((previous) =>
        previous.map((item) => (item.id === renameTarget.id ? { ...item, title } : item)),
      )
      setConversation((previous) =>
        previous && previous.id === renameTarget.id ? { ...previous, title } : previous,
      )
      setRenameTarget(null)
      toast.success("会话标题已更新")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "修改会话标题失败")
    } finally {
      setRenamingConversation(false)
    }
  }

  async function deleteConversation() {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeletingConversation(true)
    try {
      await api.deleteConversation(currentAgent.id, target.id)
      const remaining = conversations.filter((item) => item.id !== target.id)
      setConversations(remaining)
      if (conversation?.id === target.id) {
        setConversation(remaining[0] ?? null)
      }
      setRunViews((previous) => {
        const next = { ...previous }
        delete next[target.id]
        return next
      })
      setDeleteTarget(null)
      toast.success("会话已删除")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除会话失败")
    } finally {
      setDeletingConversation(false)
    }
  }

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
                  <div
                    className={cn(
                      "group/conversation rounded-md transition-colors hover:bg-accent",
                      isActive && "bg-muted",
                    )}
                  >
                    <button
                      type="button"
                      className="flex w-full min-w-0 items-center gap-2 px-2 py-2 text-start text-sm"
                      onClick={() => {
                        setConversation(item)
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
                          <span className="mt-0.5 line-clamp-1 block text-xs text-muted-foreground group-hover/conversation:text-accent-foreground/90">
                            独立 App Server 线程
                          </span>
                        </div>
                      </div>
                    </button>
                  </div>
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
          <div className="flex min-h-0 flex-1 flex-col">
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
                  <span className="block truncate text-sm font-medium lg:text-base">
                    {conversation?.title || "新对话"}
                  </span>
                  <span className="block max-w-40 truncate text-xs text-muted-foreground lg:max-w-md lg:text-sm">
                    {currentAgent.name}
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
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-full"
                  title="重命名会话"
                  aria-label="重命名会话"
                  disabled={!conversation}
                  onClick={() => {
                    if (!conversation) return
                    setRenameTarget(conversation)
                    setRenameTitle(conversation.title)
                  }}
                >
                  <Pencil className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  title="删除会话"
                  aria-label="删除会话"
                  disabled={!conversation}
                  onClick={() => {
                    if (conversation) setDeleteTarget(conversation)
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-full"
                  title="刷新"
                  onClick={() => conversation && void loadMessages(conversation.id)}
                >
                  <RefreshCw className="size-4" />
                </Button>
              </div>
            </div>

            <div className="mt-0 flex min-h-0 flex-1 flex-col">
              <MessageScrollerProvider
                key={conversation?.id ?? "empty"}
                autoScroll
                defaultScrollPosition="end"
              >
                <MessageScroller className="min-h-0 flex-1">
                  <MessageScrollerViewport
                    ref={messageViewportRef}
                    aria-label="对话消息"
                    onScroll={handleMessageViewportScroll}
                  >
                    <MessageScrollerContent className="mx-auto w-full max-w-6xl gap-5 px-4 py-6 md:px-6">
                      {messages.length > 0 && (hasMoreMessages || messages.length > messagePageSize) ? (
                        <div className="flex justify-center">
                          {hasMoreMessages ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={loadingOlderMessages}
                              onClick={() => void loadOlderMessages()}
                            >
                              {loadingOlderMessages ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                <ArrowUp className="size-3.5" />
                              )}
                              {loadingOlderMessages ? "正在加载…" : "加载更早的消息"}
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">没有更早的消息了</span>
                          )}
                        </div>
                      ) : null}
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
            </div>
          </div>
        </div>
      </section>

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

      <Dialog open={renameTarget !== null} onOpenChange={(open) => !open && setRenameTarget(null)}>
        <DialogContent>
          <form onSubmit={renameConversation}>
            <DialogHeader>
              <DialogTitle>重命名会话</DialogTitle>
              <DialogDescription>修改会话在列表和对话区显示的标题。</DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <Field>
                <FieldLabel htmlFor="conversation-rename-title">标题</FieldLabel>
                <Input
                  id="conversation-rename-title"
                  value={renameTitle}
                  onChange={(event) => setRenameTitle(event.target.value)}
                  required
                />
              </Field>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenameTarget(null)}>
                取消
              </Button>
              <Button type="submit" disabled={renamingConversation || !renameTitle.trim()}>
                {renamingConversation ? <Loader2 className="size-4 animate-spin" /> : null}
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除会话</DialogTitle>
            <DialogDescription>
              将删除“{deleteTarget?.title || "未命名会话"}”及其全部消息记录，操作无法恢复。正在执行或排队的会话需要先取消或等待结束。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={deletingConversation}
              onClick={() => void deleteConversation()}
            >
              {deletingConversation ? <Loader2 className="size-4 animate-spin" /> : null}
              删除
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
